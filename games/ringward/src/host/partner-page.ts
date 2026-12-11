/**
 * The duo partner's page (P2-GAME-08), opened from the host's invite link
 * (`?join=<stream_id>&code=…`). The partner signs in, takes the P2 seat and plays shield 2 from
 * their own browser. The host runs the rules; this page only sends input (30 Hz) and draws the
 * host's snapshots (20 Hz): shards interpolated about 100 ms behind, its own shield predicted so it
 * answers keys and the mouse at once (duo-protocol.ts).
 *
 * Options: `?duolab=<room>&lag=75` (dev) uses the same-browser loopback instead of Supabase;
 * `?autopilot` lets shield 2 play itself; `?guides` / G shows the 9:16 crop guides.
 */
import { autopilotInputs, createGame, type Input } from '../game.ts';
import { computeLayout, render, type Layout } from '../render.ts';
import { labOptions, labPartnerBackend } from './duo-loopback.ts';
import {
  InputHistory,
  SnapshotBuffer,
  decodeState,
  encodeInput,
  shouldSendInput,
  predictShield,
  snapshotToGame,
} from './duo-protocol.ts';
import { PartnerConnection, describePartner, type PartnerState } from './partner.ts';

/** Without a snapshot for this long the partner says hello again and the panel says so. */
const HOST_QUIET_MS = 2000;
const MAX_STEP = 1 / 30;

const CSS = `
#partner-panel{position:fixed;top:12px;right:12px;width:280px;box-sizing:border-box;padding:12px 14px;border-radius:8px;
  background:rgba(23,17,13,.94);border:1px solid #6b5640;color:#f4e7c8;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;
  z-index:10;box-shadow:0 6px 20px rgba(0,0,0,.5)}
#partner-panel[hidden],#partner-panel [hidden]{display:none!important}
#partner-panel h2{margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;
  display:flex;justify-content:space-between;color:#c8b48f}
#partner-panel h2 span{font-weight:500;letter-spacing:0;text-transform:none}
#partner-panel .status{display:flex;align-items:center;gap:8px;font-weight:600}
#partner-panel .dot{width:9px;height:9px;border-radius:50%;flex:none;background:#8a7a62}
#partner-panel .dot.ok{background:#8cc7a8}#partner-panel .dot.warn{background:#e98a3c}
#partner-panel .dot.busy{background:#e8cea0;animation:partnerpulse 1s infinite alternate}
@keyframes partnerpulse{to{opacity:.3}}
#partner-panel p{margin:4px 0 0;color:#c8b48f;overflow-wrap:anywhere}
#partner-panel form{display:grid;gap:6px;margin-top:10px}
#partner-panel input{font:inherit;padding:6px 8px;border-radius:5px;border:1px solid #6b5640;background:#0f0b08;color:#f4e7c8}
#partner-panel button{font:inherit;font-weight:600;padding:6px 10px;border-radius:5px;border:0;cursor:pointer;background:#e98a3c;color:#17110d}
#partner-panel button.secondary{background:transparent;color:#c8b48f;border:1px solid #6b5640;margin-top:10px}
#partner-panel button:disabled{opacity:.5;cursor:default}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

const params = new URLSearchParams(location.search);
const invite = { streamId: params.get('join') ?? '', code: params.get('code') ?? '' };
const lab = labOptions(params);
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const ctx = canvas.getContext('2d')!;
let layout: Layout = computeLayout(window.innerWidth, window.innerHeight);
let pointerAngle: number | null = null;
let showGuides = params.has('guides');
const autopilot = params.has('autopilot');
const keys = new Set<string>();

const buffer = new SnapshotBuffer();
const history = new InputHistory();
let seq = 0;
let lastSend = -Infinity;
/** The input last sent: it drives the predicted shield, so the prediction runs on the host's timeline. */
let sent: Input = { targetAngle: null, turn: 0 };
let lastHello = -Infinity;
let lastTime = performance.now();
/** A stand-in to draw until the first snapshot arrives. */
const idle = createGame(Math.random, { duo: true });

// --- Panel ---------------------------------------------------------------------------------
document.head.append(el('style', { textContent: CSS }));
const panel = el('aside', { id: 'partner-panel' });
panel.setAttribute('aria-label', 'Duo partner panel');
const title = el('h2', { textContent: 'Duo partner' });
title.append(el('span', { textContent: 'H to hide' }));
const status = el('div', { className: 'status' });
const dot = el('span', { className: 'dot' });
const label = el('span');
status.append(dot, label);
const detail = el('p');
const hostLine = el('p');
const form = el('form');
const email = el('input', { type: 'email', placeholder: 'GameTime email', autocomplete: 'username', required: true });
const password = el('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', required: true });
const signIn = el('button', { type: 'submit', textContent: 'Sign in' });
form.append(email, password, signIn);
const signOut = el('button', { type: 'button', className: 'secondary', textContent: 'Sign out' });
panel.append(title, status, detail, hostLine, form, signOut);
document.body.append(panel);

const connection = new PartnerConnection(invite, renderPanel, (raw) => {
  const snap = decodeState(raw);
  if (!snap) return;
  buffer.push(snap, performance.now());
  history.acknowledge(snap.ack, snap.ackAgeMs);
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const pass = password.value;
  password.value = '';
  void connection.signIn(email.value, pass);
});
signOut.addEventListener('click', () => void connection.signOut());

function renderPanel(state: PartnerState): void {
  const d = describePartner(state);
  dot.className = `dot ${d.tone}`;
  label.textContent = d.label;
  detail.textContent = d.detail;
  detail.hidden = !d.detail;
  form.hidden = state.kind !== 'signed-out' && state.kind !== 'signing-in';
  signIn.disabled = state.kind === 'signing-in';
  signOut.hidden = !('user' in state) || lab !== null;
}

function renderHostLine(now: number): void {
  const latest = buffer.latest;
  let text = '';
  if (connection.state.kind === 'connected') {
    if (!latest || now - buffer.lastArrival > HOST_QUIET_MS) text = "Waiting for the host's game…";
    else if (latest.shields.length < 2) text = 'The host is playing solo; you join from the next round.';
  }
  hostLine.textContent = text;
  hostLine.hidden = !text;
}

renderPanel(connection.state);
if (!invite.streamId || (!lab && !invite.code)) {
  dot.className = 'dot warn';
  label.textContent = "Can't join";
  detail.textContent = 'This invite link is incomplete. Ask the host to copy it again.';
  form.hidden = true;
} else if (lab) {
  void connection.start(labPartnerBackend(lab));
} else {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (url && key) {
    Promise.all([import('./supabase.ts'), import('./duo-supabase.ts')])
      .then(([s, d]): Promise<void> => connection.start(d.createPartnerBackend(s.createSupabaseBackend(url, key))))
      .catch(() => connection.start(null));
  } else {
    void connection.start(null);
  }
}

// --- Input ---------------------------------------------------------------------------------
function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout = computeLayout(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
canvas.addEventListener('pointermove', (e) => {
  pointerAngle = Math.atan2(e.clientY - layout.cy, e.clientX - layout.cx);
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === 'h' && !e.repeat) panel.hidden = !panel.hidden;
  else if (k === 'g') showGuides = !showGuides;
  else if (['a', 'd', 'arrowleft', 'arrowright'].includes(k)) pointerAngle = null;
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function localInput(): Input {
  const right = keys.has('d') || keys.has('arrowright') ? 1 : 0;
  const left = keys.has('a') || keys.has('arrowleft') ? 1 : 0;
  return { targetAngle: pointerAngle, turn: right - left };
}

// --- Frame loop ----------------------------------------------------------------------------
function frame(now: number): void {
  const dt = Math.min(MAX_STEP, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  const view = buffer.sample(now);
  const latest = buffer.latest;
  const game = view ? snapshotToGame(view) : idle;
  const duo = game.shields.length > 1;

  const input = autopilot ? (autopilotInputs(game)[1] ?? localInput()) : localInput();
  if (connection.state.kind === 'connected') {
    if (shouldSendInput(seq > 0 ? sent : null, input, now - lastSend)) {
      seq += 1;
      lastSend = now;
      sent = input;
      connection.send(encodeInput(seq, connection.state.user.id, input));
    }
    if (now - buffer.lastArrival > HOST_QUIET_MS && now - lastHello > HOST_QUIET_MS) {
      lastHello = now;
      connection.hello();
    }
    history.add(seq, sent, dt);
  }
  // Your own shield: where the host will have it once your latest input arrives.
  if (duo && latest && latest.shields.length > 1) game.shields[1] = predictShield(latest.shields.map((a, i) => (i === 0 ? game.shields[0] : a)), 1, history.pending);

  render(ctx, layout, game, {
    showGuides,
    best: view?.best ?? 0,
    newBest: view?.newBest ?? false,
    autopilot: false,
    soundNote: null,
    now: now / 1000,
  });
  renderHostLine(now);
  requestAnimationFrame(frame);
}

resize();
if (import.meta.env.DEV) {
  Object.assign(window, { ringwardPartner: { buffer, history, connection } });
}
requestAnimationFrame(frame);
