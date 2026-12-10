/**
 * The host panel: sign-in and connection state, toggled with H. It sits at the right edge,
 * outside the centred 9:16 column, so a portrait OBS crop (decision 011) leaves it out of the
 * stream; if the window is too narrow for that, it says so. Hidden at start.
 */
import { computeLayout } from '../render.ts';
import { HostConnection, describeState, type HostState, type MessageHandler } from './host.ts';

const PANEL_WIDTH = 280;
const MARGIN = 12;

const CSS = `
#host-panel{position:fixed;top:${MARGIN}px;right:${MARGIN}px;width:${PANEL_WIDTH}px;box-sizing:border-box;
  padding:12px 14px;border-radius:8px;background:rgba(23,17,13,.94);border:1px solid #6b5640;color:#f4e7c8;
  font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;z-index:10;box-shadow:0 6px 20px rgba(0,0,0,.5)}
#host-panel[hidden],#host-panel [hidden]{display:none!important}
#host-panel h2{margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;
  display:flex;justify-content:space-between;color:#c8b48f}
#host-panel h2 span{font-weight:500;letter-spacing:0;text-transform:none}
#host-panel .status{display:flex;align-items:center;gap:8px;font-weight:600}
#host-panel .dot{width:9px;height:9px;border-radius:50%;flex:none;background:#8a7a62}
#host-panel .dot.ok{background:#8cc7a8}#host-panel .dot.warn{background:#e98a3c}
#host-panel .dot.busy{background:#e8cea0;animation:hostpulse 1s infinite alternate}
@keyframes hostpulse{to{opacity:.3}}
#host-panel .detail{margin:4px 0 0;color:#c8b48f;overflow-wrap:anywhere}
#host-panel .who{margin:8px 0 0;color:#c8b48f}
#host-panel form{display:grid;gap:6px;margin-top:10px}
#host-panel input{font:inherit;padding:6px 8px;border-radius:5px;border:1px solid #6b5640;background:#0f0b08;color:#f4e7c8}
#host-panel button{font:inherit;font-weight:600;padding:6px 10px;border-radius:5px;border:0;cursor:pointer;
  background:#e98a3c;color:#17110d}
#host-panel button.secondary{background:transparent;color:#c8b48f;border:1px solid #6b5640;margin-top:10px}
#host-panel button:disabled{opacity:.5;cursor:default}
#host-panel .raids{display:flex;align-items:center;gap:8px;margin-top:10px;cursor:pointer}
#host-panel .raids input{accent-color:#e98a3c;width:16px;height:16px;margin:0}
#host-panel .last{margin:4px 0 0;color:#c8b48f;font-size:12px}
#host-panel .error{margin:4px 0 0;color:#ffb4a6;font-size:12px}
#host-panel .overlap{margin:10px 0 0;padding:6px 8px;border-radius:5px;background:#5a1f17;color:#ffd9cf}
`;

export interface HostPanel {
  toggle(): void;
  /** For extra sections (online duo, duo-panel.ts): the panel, its state, and the backend once loaded. */
  element: HTMLElement;
  /** Calls the listener now and on every change. */
  onState(listener: (state: HostState) => void): void;
  backend: Promise<SupabaseHostBackend | null>;
  /** Broadcasts on the stream channel; false unless connected. */
  send(event: string, payload: Record<string, unknown>): boolean;
  raidsEnabled(): boolean;
  /** A line under the raids switch, e.g. the last launch and its result. */
  showRaid(text: string): void;
}

export interface HostOptions {
  /** Messages from the stream channel (`launch`). */
  onMessage?: MessageHandler;
  /** The raids switch changed (by the host, or from the saved session row). */
  onRaidsChanged?: (enabled: boolean) => void;
  /** The stream channel was joined or rejoined: resend the current state. */
  onConnected?: () => void;
}

type SupabaseHostBackend = ReturnType<typeof import('./supabase.ts').createSupabaseBackend>;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

/**
 * Builds the panel and starts the connection. With no `VITE_SUPABASE_*` settings it still
 * appears (H) to say host features are off.
 */
export function setupHost(options: HostOptions = {}): HostPanel {
  const style = el('style', { textContent: CSS });
  document.head.append(style);

  const panel = el('aside', { id: 'host-panel', hidden: true });
  panel.setAttribute('aria-label', 'Host panel');
  const title = el('h2', { textContent: 'Host' });
  title.append(el('span', { textContent: 'H to hide' }));
  const status = el('div', { className: 'status' });
  const dot = el('span', { className: 'dot' });
  const label = el('span');
  status.append(dot, label);
  const detail = el('p', { className: 'detail' });
  const who = el('p', { className: 'who' });

  const form = el('form');
  const email = el('input', { type: 'email', placeholder: 'GameTime email', autocomplete: 'username', required: true });
  const password = el('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', required: true });
  const signIn = el('button', { type: 'submit', textContent: 'Sign in' });
  form.append(email, password, signIn);

  const raidsLabel = el('label', { className: 'raids' });
  const raidsBox = el('input', { type: 'checkbox', checked: true });
  raidsLabel.append(raidsBox, el('span', { textContent: 'Viewer raids' }));
  const raidsError = el('p', { className: 'error', hidden: true });
  const lastRaid = el('p', { className: 'last', hidden: true });

  const signOut = el('button', { type: 'button', className: 'secondary', textContent: 'Sign out' });
  const overlap = el('p', {
    className: 'overlap',
    textContent: 'This panel is inside the 9:16 stream area. Widen the window, or press H to hide it before going live.',
  });
  panel.append(title, status, detail, who, form, raidsLabel, raidsError, lastRaid, signOut, overlap);
  document.body.append(panel);

  const listeners: ((state: HostState) => void)[] = [];
  let resolveBackend: (backend: SupabaseHostBackend | null) => void = () => {};
  const backend = new Promise<SupabaseHostBackend | null>((resolve) => (resolveBackend = resolve));
  const connection = new HostConnection((state) => {
    render(state);
    listeners.forEach((l) => l(state));
  });
  connection.onMessage = (event, payload) => options.onMessage?.(event, payload);
  connection.onConnected = () => options.onConnected?.();
  connection.onRaidsChanged = (enabled) => {
    raidsBox.checked = enabled;
    options.onRaidsChanged?.(enabled);
  };
  raidsBox.addEventListener('change', () => {
    raidsError.hidden = true;
    connection.setRaidsEnabled(raidsBox.checked).catch((err: unknown) => {
      raidsError.textContent = err instanceof Error ? err.message : "Couldn't save the raids switch";
      raidsError.hidden = false;
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pass = password.value;
    password.value = '';
    void connection.signIn(email.value, pass);
  });
  signOut.addEventListener('click', () => void connection.signOut());
  window.addEventListener('online', () => connection.setOnline(true));
  window.addEventListener('offline', () => connection.setOnline(false));
  window.addEventListener('resize', checkOverlap);

  function render(state: HostState): void {
    const d = describeState(state);
    dot.className = `dot ${d.tone}`;
    label.textContent = d.label;
    detail.textContent = d.detail;
    detail.hidden = !d.detail;
    const user = 'user' in state ? state.user : null;
    who.textContent = user ? `Signed in as ${user.email ?? 'your account'}` : '';
    who.hidden = !user;
    form.hidden = state.kind !== 'signed-out' && state.kind !== 'signing-in';
    signIn.disabled = state.kind === 'signing-in';
    signOut.hidden = !user;
    raidsLabel.hidden = !('stream' in state && state.stream);
    raidsBox.disabled = state.kind !== 'connected';
    if (raidsLabel.hidden) {
      raidsError.hidden = true;
      lastRaid.hidden = true;
    }
  }

  function checkOverlap(): void {
    const l = computeLayout(window.innerWidth, window.innerHeight);
    const columnRight = l.cx + l.column / 2;
    overlap.hidden = window.innerWidth - MARGIN - PANEL_WIDTH >= columnRight;
  }

  render(connection.state);
  checkOverlap();

  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (url && key) {
    import('./supabase.ts')
      .then((m) => {
        const b = m.createSupabaseBackend(url, key);
        resolveBackend(b);
        return connection.start(b);
      })
      .catch(() => {
        resolveBackend(null);
        return connection.start(null);
      });
  } else {
    resolveBackend(null);
    void connection.start(null);
  }

  return {
    element: panel,
    onState(listener) {
      listeners.push(listener);
      listener(connection.state);
    },
    backend,
    toggle() {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) checkOverlap();
    },
    send: (event, payload) => connection.send(event, payload),
    raidsEnabled: () => connection.raidsEnabled,
    showRaid(text) {
      lastRaid.textContent = text;
      lastRaid.hidden = raidsLabel.hidden;
    },
  };
}

/** True while the host is typing in the panel, so game keys don't fire. */
export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}
