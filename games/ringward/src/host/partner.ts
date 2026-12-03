/**
 * The duo partner's connection (P2-GAME-08): opened from the host's invite link
 * (`?join=<stream_id>&code=<code>`). Signs in with the same GameTime sign-in as the host panel,
 * claims the seat (`claim_ringward_partner`, which saves the partner as `game_sessions.partner_id`),
 * then joins `ringward-duo:<stream_id>` and keeps it joined.
 *
 * No DOM and no Supabase here: the network sits behind `PartnerBackend`, so it's unit tested.
 */
import { DuoLink, type DuoTransport, type LinkState } from './duo-link.ts';
import type { DuoMessage } from './duo-protocol.ts';
import { retryDelayMs, type HostUser, type Timers } from './host.ts';

/** Thrown by `claim` when the database says no (bad or used code, ended stream, the host). */
export class ClaimRefused extends Error {}

export interface PartnerBackend extends DuoTransport {
  currentUser(): Promise<HostUser | null>;
  signIn(email: string, password: string): Promise<HostUser>;
  signOut(): Promise<void>;
  /** Becomes the session's partner. Throws ClaimRefused if refused, another Error if unreachable. */
  claim(streamId: string, code: string): Promise<void>;
}

export type PartnerState =
  | { kind: 'unconfigured' }
  | { kind: 'signed-out'; error?: string }
  | { kind: 'signing-in' }
  | { kind: 'claiming'; user: HostUser }
  | { kind: 'refused'; user: HostUser; error: string }
  | { kind: 'joining'; user: HostUser }
  | { kind: 'connected'; user: HostUser }
  | { kind: 'reconnecting'; user: HostUser; attempt: number; error: string };

function message(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Something went wrong';
}

export class PartnerConnection {
  state: PartnerState = { kind: 'unconfigured' };
  private backend: PartnerBackend | null = null;
  private link: DuoLink | null = null;
  private timer: unknown = null;
  private generation = 0;
  private readonly streamId: string;
  private readonly code: string;
  private readonly onChange: (state: PartnerState) => void;
  private readonly onMessage: (msg: unknown) => void;
  private readonly timers: Timers;

  constructor(
    invite: { streamId: string; code: string },
    onChange: (state: PartnerState) => void,
    onMessage: (msg: unknown) => void,
    timers: Timers = globalThis,
  ) {
    this.streamId = invite.streamId;
    this.code = invite.code;
    this.onChange = onChange;
    this.onMessage = onMessage;
    this.timers = timers;
  }

  async start(backend: PartnerBackend | null): Promise<void> {
    this.backend = backend;
    if (!backend) return this.set({ kind: 'unconfigured' });
    this.link = new DuoLink(backend, (msg) => this.onMessage(msg), (s) => this.onLink(s), this.timers);
    const gen = this.generation;
    let user: HostUser | null = null;
    try {
      user = await backend.currentUser();
    } catch {
      user = null;
    }
    if (gen !== this.generation) return;
    if (user) await this.claim(user, 0);
    else this.set({ kind: 'signed-out' });
  }

  async signIn(email: string, password: string): Promise<void> {
    const backend = this.backend;
    if (!backend || this.state.kind !== 'signed-out') return;
    if (!email.trim() || !password) {
      return this.set({ kind: 'signed-out', error: 'Enter your GameTime email and password.' });
    }
    const gen = ++this.generation;
    this.set({ kind: 'signing-in' });
    try {
      const user = await backend.signIn(email.trim(), password);
      if (gen !== this.generation) return;
      await this.claim(user, 0);
    } catch (err) {
      if (gen !== this.generation) return;
      this.set({ kind: 'signed-out', error: message(err) });
    }
  }

  async signOut(): Promise<void> {
    if (!this.backend) return;
    this.reset();
    this.set({ kind: 'signed-out' });
    try {
      await this.backend.signOut();
    } catch {
      // Signed out of this tab either way.
    }
  }

  /** Sends on the duo channel if it's joined; otherwise drops the message (input is sent again soon). */
  send(msg: DuoMessage): void {
    this.link?.send(msg);
  }

  /** Says hello to the host (the host looks the partner up if it doesn't know them yet). */
  hello(): void {
    const user = 'user' in this.state ? this.state.user : null;
    if (user && this.state.kind === 'connected') this.send({ t: 'h', u: user.id });
  }

  private async claim(user: HostUser, attempt: number): Promise<void> {
    const backend = this.backend;
    if (!backend) return;
    this.reset();
    const gen = this.generation;
    this.set({ kind: 'claiming', user });
    try {
      await backend.claim(this.streamId, this.code);
    } catch (err) {
      if (gen !== this.generation) return;
      if (err instanceof ClaimRefused) return this.set({ kind: 'refused', user, error: message(err) });
      const next = attempt + 1;
      this.set({ kind: 'reconnecting', user, attempt: next, error: message(err) });
      this.timer = this.timers.setTimeout(() => void this.claim(user, next), retryDelayMs(next));
      return;
    }
    if (gen !== this.generation) return;
    this.set({ kind: 'joining', user });
    this.link?.open(this.streamId);
  }

  private onLink(link: LinkState): void {
    const user = 'user' in this.state ? this.state.user : null;
    if (!user || this.state.kind === 'claiming' || this.state.kind === 'refused') return;
    if (link.kind === 'joined') {
      this.set({ kind: 'connected', user });
      this.hello();
    } else if (link.kind === 'joining') {
      if (this.state.kind !== 'reconnecting' && this.state.kind !== 'joining') this.set({ kind: 'joining', user });
    } else if (link.kind === 'retrying') {
      this.set({ kind: 'reconnecting', user, attempt: link.attempt, error: link.error });
    }
  }

  private reset(): void {
    this.generation += 1;
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
    this.link?.close();
  }

  private set(state: PartnerState): void {
    this.state = state;
    this.onChange(state);
  }
}

/** One status line and a detail line for the partner panel. */
export function describePartner(state: PartnerState): { label: string; detail: string; tone: 'off' | 'busy' | 'ok' | 'warn' } {
  switch (state.kind) {
    case 'unconfigured':
      return { label: 'Online duo not set up', detail: 'This build has no Supabase settings (VITE_SUPABASE_URL).', tone: 'off' };
    case 'signed-out':
      return {
        label: 'Join as P2',
        detail: state.error ?? 'Sign in with your GameTime account to play P2 on the host\'s stream.',
        tone: state.error ? 'warn' : 'off',
      };
    case 'signing-in':
      return { label: 'Signing in…', detail: '', tone: 'busy' };
    case 'claiming':
      return { label: 'Taking the P2 seat…', detail: '', tone: 'busy' };
    case 'refused':
      return { label: 'Can\'t join', detail: `${state.error}. Ask the host for a new link.`, tone: 'warn' };
    case 'joining':
      return { label: 'Joining the host…', detail: '', tone: 'busy' };
    case 'connected':
      return { label: 'Connected as P2', detail: 'Mouse, A/D or ← / → swing your shield. The host starts rounds.', tone: 'ok' };
    case 'reconnecting':
      return {
        label: state.attempt > 0 ? `Reconnecting (try ${state.attempt})…` : 'Reconnecting…',
        detail: `${state.error}. The host's round keeps going.`,
        tone: 'warn',
      };
  }
}
