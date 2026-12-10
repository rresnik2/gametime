/**
 * Online duo on the host's page (P2-GAME-08): the "Duo partner" section of the host panel and the
 * glue between the duo channel and the game. main.ts calls `beforeUpdate`, `p2Input` and
 * `afterFrame` each frame; everything else happens here.
 *
 * - "Invite a partner" makes a one-time link (`?join=<stream_id>&code=…`). A signed-in friend who
 *   opens it becomes `game_sessions.partner_id` and joins `ringward-duo:<stream_id>`.
 * - While the seat is open the game is a duo game from the next round, and shield 2 follows the
 *   partner's input; a silent partner (over 1 s) leaves shield 2 idle and the round goes on.
 * - "Remove partner" clears the partner and cancels an unused link.
 * - `?duolab=<room>` (dev) uses the same-browser loopback instead of Supabase (duo-loopback.ts).
 */
import type { Game, Input } from '../game.ts';
import { DuoHost, type Partner } from './duo-host.ts';
import { DuoLink, type LinkState } from './duo-link.ts';
import { LAB_STREAM, labHostBackend, labOptions } from './duo-loopback.ts';
import { setShieldCount } from './duo-protocol.ts';
import type { DuoHostBackend } from './duo-supabase.ts';
import type { HostPanel } from './panel.ts';

const CSS = `
#host-panel .duo{margin-top:12px;padding-top:10px;border-top:1px solid #6b5640}
#host-panel .duo h3{margin:0 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#c8b48f}
#host-panel .duo .row{display:flex;gap:6px;margin-top:8px}
#host-panel .duo .row input{flex:1;min-width:0;font-size:12px}
#host-panel .duo .row button{margin:0}
#host-panel .duo > button{display:block;width:100%;margin-top:8px}
`;

export interface DuoControls {
  /** Switches the game to duo or back between rounds, as the seat opens or closes. */
  beforeUpdate(game: Game): void;
  /** Shield 2's input from the online partner, or null when there's no seat (use the local keys). */
  p2Input(now: number): Input | null;
  /** Sends the 20 Hz snapshot while a partner is set. */
  afterFrame(game: Game, now: number, best: number, newBest: boolean): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

export function setupDuoHost(host: HostPanel, localDuo: boolean, params: URLSearchParams): DuoControls {
  document.head.append(el('style', { textContent: CSS }));
  const section = el('section', { className: 'duo', hidden: true });
  const heading = el('h3', { textContent: 'Duo partner' });
  const status = el('p', { className: 'detail' });
  const invite = el('button', { type: 'button', textContent: 'Invite a partner' });
  const linkRow = el('div', { className: 'row', hidden: true });
  const linkBox = el('input', { readOnly: true });
  linkBox.setAttribute('aria-label', 'Invite link');
  const copy = el('button', { type: 'button', textContent: 'Copy' });
  linkRow.append(linkBox, copy);
  const remove = el('button', { type: 'button', className: 'secondary', textContent: 'Remove partner' });
  section.append(heading, status, invite, linkRow, remove);
  // Before the sign-out button and the overlap warning, if they're there.
  const anchor = host.element.querySelector('button.secondary');
  if (anchor) host.element.insertBefore(section, anchor);
  else host.element.append(section);

  let backend: DuoHostBackend | null = null;
  let streamId: string | null = null;
  let busy = false;
  let error = '';
  let lookingUp = 0;
  let linkState: LinkState = { kind: 'closed' };
  /** Show the link: true from "Invite" / "New invite link" until someone takes the seat with it. */
  let showLink = false;
  /** Bumped by every partner lookup and change, so a late lookup can't undo a newer one. */
  let partnerGen = 0;
  /** The last stream connected to, so a reconnect to it keeps the link on show. */
  let lastStream: string | null = null;

  const link = new DuoLink(
    // The transport is fixed per page: Supabase or the lab loopback, set below before opening.
    { joinDuo: (id, onStatus, onMessage) => backend!.joinDuo(id, onStatus, onMessage) },
    (msg) => duo.receive(msg, performance.now()),
    (s) => {
      linkState = s;
      render();
    },
  );
  const duo = new DuoHost(
    (msg) => link.send(msg),
    () => {
      // Someone new said hello: if they claimed the seat, the session now names them.
      const now = performance.now();
      if (!backend || !streamId || now - lookingUp < 1000) return;
      lookingUp = now;
      void refreshPartner();
    },
  );

  function setPartner(partner: Partner | null): void {
    // Whoever took the seat used the link on show, so it's spent.
    if (partner && partner.id !== duo.partner?.id) showLink = false;
    duo.setPartner(partner);
  }

  async function refreshPartner(): Promise<void> {
    if (!backend || !streamId) return;
    const gen = ++partnerGen;
    const id = streamId;
    try {
      const partner: Partner | null = await backend.readPartner(id);
      // A removal, a newer lookup or another stream since then wins over this answer.
      if (gen !== partnerGen || id !== streamId) return;
      setPartner(partner); // null clears a partner the database no longer has.
      render();
    } catch {
      // Tried again on the partner's next hello.
    }
  }

  function connectTo(id: string | null): void {
    if (id === streamId) return;
    streamId = id;
    partnerGen += 1;
    if (id && id !== lastStream) {
      // A different stream (not a reconnect to the same one): its seat starts from the database.
      lastStream = id;
      showLink = false;
      linkBox.value = '';
      duo.setPartner(null);
      duo.invited = false;
    }
    if (!id) {
      link.close();
    } else {
      link.open(id);
      void refreshPartner();
    }
    render();
  }

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    render();
    try {
      await action();
    } catch (err) {
      error = err instanceof Error ? err.message : 'Something went wrong';
    }
    busy = false;
    render();
  }

  invite.addEventListener('click', () =>
    void run(async () => {
      if (!backend || !streamId) return;
      const code = await backend.createInvite(streamId);
      const url = new URL(location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('join', streamId);
      url.searchParams.set('code', code);
      linkBox.value = url.toString();
      showLink = true;
      duo.invited = true;
    }),
  );
  copy.addEventListener('click', () => {
    linkBox.select();
    void navigator.clipboard?.writeText(linkBox.value).catch(() => {});
  });
  remove.addEventListener('click', () =>
    void run(async () => {
      if (!backend || !streamId) return;
      partnerGen += 1; // A lookup still in flight must not bring the partner back.
      await backend.removePartner(streamId);
      partnerGen += 1;
      duo.setPartner(null);
      duo.invited = false;
      showLink = false;
      linkBox.value = '';
    }),
  );

  function describe(now: number): string {
    if (error) return error;
    if (linkState.kind === 'retrying') return `Duo channel: ${linkState.error}. Retrying…`;
    const seat = duo.status(now);
    switch (seat.kind) {
      case 'closed':
        return localDuo ? 'Local duo on one keyboard. Invite a friend to play P2 from their own browser.' : 'Invite a friend to play P2 from their own browser. Duo starts with the next round.';
      case 'invited':
        return 'Send this link to your partner. It works once; they sign in with their GameTime account.';
      case 'waiting':
        return `${seat.partner.username} has the P2 seat. Waiting for them to connect…${newLinkNote(seat.partner)}`;
      case 'playing':
        return `${seat.partner.username} is playing P2.${newLinkNote(seat.partner)}`;
      case 'silent':
        return `${seat.partner.username} dropped out. P2 stands still until they're back.`;
    }
  }

  function newLinkNote(partner: Partner): string {
    return showLink ? ` Whoever opens the new link first takes the seat from ${partner.username}.` : '';
  }

  function render(): void {
    section.hidden = !streamId;
    status.textContent = describe(performance.now());
    invite.disabled = busy;
    invite.textContent = duo.seatOpen ? 'New invite link' : 'Invite a partner';
    linkRow.hidden = !linkBox.value || !showLink;
    remove.hidden = !duo.seatOpen;
    remove.disabled = busy;
  }
  setInterval(render, 500);

  const lab = labOptions(params);
  if (lab) {
    backend = labHostBackend(lab);
    duo.invited = true;
    connectTo(LAB_STREAM);
  } else {
    void host.backend.then(async (b) => {
      if (!b) return;
      const m = await import('./duo-supabase.ts');
      backend = m.createDuoHostBackend(b.client);
      host.onState((state) => connectTo(state.kind === 'connected' ? state.stream.id : null));
    });
  }

  return {
    beforeUpdate(game) {
      setShieldCount(game, localDuo || duo.seatOpen);
    },
    p2Input(now) {
      return duo.p2Input(now);
    },
    afterFrame(game, now, best, newBest) {
      duo.afterFrame(game, now, best, newBest);
    },
  };
}
