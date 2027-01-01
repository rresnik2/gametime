/**
 * Host connection (P2-GAME-06): signs the streamer in, finds their Ringward stream, makes sure its
 * `game_sessions` row exists and joins the private channel `ringward:<stream_id>`.
 *
 * No DOM and no Supabase here: the network sits behind `HostBackend` (supabase.ts), so the state
 * machine is unit tested with a fake. Nothing in here touches the game: a dropped connection
 * retries in the background and never ends a round, and signed out or offline, solo and local duo
 * play exactly as before.
 */

export interface HostUser {
  id: string;
  email: string | null;
}

export interface HostStream {
  id: string;
  title: string;
  status: 'live' | 'pending';
}

export type ChannelStatus = 'joined' | 'error' | 'closed';

export interface ChannelHandle {
  leave(): void;
  /** Broadcasts on the channel; a no-op until it's joined. */
  send(event: string, payload: Record<string, unknown>): void;
}

export type MessageHandler = (event: string, payload: unknown) => void;

/** Everything the host needs from Supabase. */
export interface HostBackend {
  /**
   * The signed-in user from a kept session (this tab only), or null when there is none (never
   * signed in, signed out, or the session was revoked or expired). Throws when it can't tell,
   * for example offline with a token that needs refreshing.
   */
  currentUser(): Promise<HostUser | null>;
  /**
   * Calls `onSignedOut` when the session ends outside the panel: revoked, expired, or signed out
   * in another tab. Returns a function that stops listening.
   */
  onSignedOut(onSignedOut: () => void): () => void;
  /** Throws an Error with a message fit to show the streamer. */
  signIn(email: string, password: string): Promise<HostUser>;
  signOut(): Promise<void>;
  /** The user's live Ringward stream, else their pending one, else null. */
  findStream(userId: string): Promise<HostStream | null>;
  /** Creates the stream's `game_sessions` row if it doesn't exist yet; returns its settings. */
  ensureSession(streamId: string, userId: string): Promise<{ raidsEnabled: boolean }>;
  /** Saves the host panel's raids switch to `game_sessions.raids_enabled`. */
  setRaidsEnabled(streamId: string, enabled: boolean): Promise<void>;
  joinChannel(
    streamId: string,
    onStatus: (status: ChannelStatus, detail?: string) => void,
    onMessage: MessageHandler,
  ): ChannelHandle;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export type HostState =
  | { kind: 'unconfigured' }
  | { kind: 'signed-out'; error?: string }
  | { kind: 'signing-in' }
  | { kind: 'finding-stream'; user: HostUser }
  | { kind: 'no-stream'; user: HostUser }
  | { kind: 'joining'; user: HostUser; stream: HostStream }
  | { kind: 'connected'; user: HostUser; stream: HostStream }
  | { kind: 'reconnecting'; user: HostUser; stream: HostStream | null; attempt: number; error: string };

/** How often to look again for a stream when the streamer hasn't created one yet. */
export const NO_STREAM_RECHECK_MS = 15_000;

/**
 * How often a connected host checks that its stream is still the one to use: it may have ended,
 * or a newer one may have gone live. A different answer moves the host to that stream.
 */
export const STREAM_RECHECK_MS = 30_000;

/** Shown when the session ends without the streamer pressing Sign out. */
export const SESSION_ENDED = 'Your sign-in ended (signed out elsewhere or expired). Sign in again to keep hosting.';

/** Backoff between reconnect attempts: 1 s, 2 s, 4 s … capped at 30 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt - 1));
}

function message(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Something went wrong';
}

export class HostConnection {
  state: HostState = { kind: 'unconfigured' };
  private backend: HostBackend | null = null;
  private readonly onChange: (state: HostState) => void;
  private readonly timers: Timers;
  private channel: ChannelHandle | null = null;
  private timer: unknown = null;
  private online = true;
  /** `game_sessions.raids_enabled` for the current stream (true until the row says otherwise). */
  raidsEnabled = true;
  /** Messages from the stream channel (P2-GAME-07 handles `launch`). */
  onMessage: MessageHandler = () => {};
  /** Called when the raids switch changes, from the host or from the saved row. */
  onRaidsChanged: (enabled: boolean) => void = () => {};
  /**
   * Called each time the channel is joined (first join and every rejoin). Anything sent while
   * not connected was dropped, so this is when to send the current state again.
   */
  onConnected: () => void = () => {};
  /** The raids value last confirmed in `game_sessions` (loaded on connect, or saved). */
  private savedRaids = true;
  /** The save in flight, if any; it keeps saving until the database matches the switch. */
  private savingRaids: Promise<void> | null = null;
  /** Bumped whenever a flow is abandoned, so late async results from it are ignored. */
  private generation = 0;
  private stopAuthListener: (() => void) | null = null;

  constructor(onChange: (state: HostState) => void, timers: Timers = globalThis) {
    this.onChange = onChange;
    this.timers = timers;
  }

  /** `null` when the build has no Supabase settings: host features stay off. */
  async start(backend: HostBackend | null): Promise<void> {
    this.backend = backend;
    if (!backend) return this.set({ kind: 'unconfigured' });
    this.stopAuthListener?.();
    this.stopAuthListener = backend.onSignedOut(() => this.sessionEnded());
    const gen = this.generation;
    let user: HostUser | null = null;
    try {
      user = await backend.currentUser();
    } catch {
      user = null;
    }
    if (gen !== this.generation) return;
    if (user) await this.connect(user);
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
      await this.connect(user);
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
      // Signed out here either way; the session was only kept in this tab.
    }
  }

  /** The session ended outside the panel: stop everything and offer sign-in again. */
  private sessionEnded(): void {
    if (!('user' in this.state)) return; // Already signed out (or never signed in).
    this.reset();
    this.set({ kind: 'signed-out', error: SESSION_ENDED });
  }

  /** From the window's online/offline events. */
  setOnline(online: boolean): void {
    if (online === this.online) return;
    this.online = online;
    const user = 'user' in this.state ? this.state.user : null;
    if (!user) return;
    if (!online) {
      const stream = 'stream' in this.state ? this.state.stream : null;
      this.reset();
      this.set({ kind: 'reconnecting', user, stream, attempt: 0, error: 'Offline' });
    } else {
      this.reset();
      void this.connect(user);
    }
  }

  private async connect(user: HostUser): Promise<void> {
    const backend = this.backend;
    if (!backend) return;
    this.reset();
    const gen = this.generation;
    const attempt = this.state.kind === 'reconnecting' ? this.state.attempt : 0;
    this.set({ kind: 'finding-stream', user });
    let stream: HostStream | null;
    try {
      // A revoked or expired session still finds the stream (streams are public) but fails RLS
      // on game_sessions, so check the session first instead of retrying forever.
      const current = await backend.currentUser();
      if (gen !== this.generation) return;
      if (!current) return this.sessionEnded();
      stream = await backend.findStream(user.id);
      if (gen !== this.generation) return;
      if (!stream) {
        this.set({ kind: 'no-stream', user });
        this.timer = this.timers.setTimeout(() => void this.connect(user), NO_STREAM_RECHECK_MS);
        return;
      }
      const session = await backend.ensureSession(stream.id, user.id);
      if (gen !== this.generation) return;
      this.savedRaids = session.raidsEnabled;
      this.applyRaids(session.raidsEnabled);
    } catch (err) {
      if (gen !== this.generation) return;
      return this.retry(user, null, attempt + 1, message(err));
    }
    this.set({ kind: 'joining', user, stream });
    const found = stream;
    let tries = attempt;
    this.channel = backend.joinChannel(
      found.id,
      (status, detail) => {
        if (gen !== this.generation) return;
        if (status === 'joined') {
          tries = 0; // A later drop starts the backoff from 1 s again.
          this.set({ kind: 'connected', user, stream: found });
          this.scheduleRecheck(user, found, gen);
          this.onConnected();
        } else {
          this.retry(user, found, tries + 1, detail ?? (status === 'closed' ? 'Channel closed' : 'Channel error'));
        }
      },
      (event, payload) => {
        if (gen === this.generation) this.onMessage(event, payload);
      },
    );
  }

  /** Broadcasts on the stream channel. False (and nothing sent) unless connected. */
  send(event: string, payload: Record<string, unknown>): boolean {
    if (this.state.kind !== 'connected' || !this.channel) return false;
    this.channel.send(event, payload);
    return true;
  }

  /**
   * The host panel's raids switch: takes effect at once, then saves to `game_sessions`. Saves run
   * one at a time and always write the switch's latest value, so quick on/off/on clicks can't
   * land out of order. If a save fails, the switch goes back to what the database last
   * confirmed, so the two never disagree, and this throws so the panel can say so.
   */
  async setRaidsEnabled(enabled: boolean): Promise<void> {
    const backend = this.backend;
    const stream = 'stream' in this.state ? this.state.stream : null;
    if (!backend || !stream || enabled === this.raidsEnabled) return;
    this.applyRaids(enabled);
    if (!this.savingRaids) {
      this.savingRaids = (async () => {
        try {
          while (this.savedRaids !== this.raidsEnabled) {
            const target = this.raidsEnabled;
            await backend.setRaidsEnabled(stream.id, target);
            this.savedRaids = target;
          }
        } catch (err) {
          this.applyRaids(this.savedRaids);
          throw new Error(`Couldn't save the raids switch: ${message(err)}`);
        } finally {
          this.savingRaids = null;
        }
      })();
    }
    return this.savingRaids;
  }

  private applyRaids(enabled: boolean): void {
    if (enabled === this.raidsEnabled) return;
    this.raidsEnabled = enabled;
    this.onRaidsChanged(enabled);
  }

  /** While connected, looks again now and then for the stream the host should be on. */
  private scheduleRecheck(user: HostUser, stream: HostStream, gen: number): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = this.timers.setTimeout(() => void this.recheck(user, stream, gen), STREAM_RECHECK_MS);
  }

  private async recheck(user: HostUser, stream: HostStream, gen: number): Promise<void> {
    const backend = this.backend;
    if (!backend || gen !== this.generation) return;
    this.timer = null;
    let now: HostStream | null;
    try {
      now = await backend.findStream(user.id);
    } catch {
      // A network blip: the channel's own status handles a real drop. Try again later.
      if (gen === this.generation) this.scheduleRecheck(user, stream, gen);
      return;
    }
    if (gen !== this.generation) return;
    if (!now || now.id !== stream.id) {
      // The stream ended, or a newer one went live: leave this channel and join the right one.
      return void this.connect(user);
    }
    if (now.status !== stream.status || now.title !== stream.title) {
      this.set({ kind: 'connected', user, stream: now });
    }
    this.scheduleRecheck(user, now, gen);
  }

  /** Drops the channel and tries the whole flow again later: the stream may have ended or changed. */
  private retry(user: HostUser, stream: HostStream | null, attempt: number, error: string): void {
    this.reset();
    this.set({ kind: 'reconnecting', user, stream, attempt, error });
    if (!this.online) return; // The 'online' event reconnects.
    this.timer = this.timers.setTimeout(() => void this.connect(user), retryDelayMs(attempt));
  }

  /** Abandons whatever is in flight: timers, the channel and any pending async step. */
  private reset(): void {
    this.generation += 1;
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
    const channel = this.channel;
    this.channel = null;
    channel?.leave();
  }

  private set(state: HostState): void {
    this.state = state;
    this.onChange(state);
  }
}

/** One status line and a detail line for the host panel. */
export function describeState(state: HostState): { label: string; detail: string; tone: 'off' | 'busy' | 'ok' | 'warn' } {
  switch (state.kind) {
    case 'unconfigured':
      return {
        label: 'Host sign-in not set up',
        detail: 'This build has no Supabase settings (VITE_SUPABASE_URL). Solo and local duo still work.',
        tone: 'off',
      };
    case 'signed-out':
      return {
        label: 'Signed out',
        detail: state.error ?? 'Sign in with your GameTime account to host raids. Solo and local duo work without it.',
        tone: state.error ? 'warn' : 'off',
      };
    case 'signing-in':
      return { label: 'Signing in…', detail: '', tone: 'busy' };
    case 'finding-stream':
      return { label: 'Looking for your stream…', detail: '', tone: 'busy' };
    case 'no-stream':
      return {
        label: 'No stream yet',
        detail: `Start a stream in GameTime with Ringward as its game. Checking again every ${NO_STREAM_RECHECK_MS / 1000} s.`,
        tone: 'warn',
      };
    case 'joining':
      return { label: 'Joining the channel…', detail: streamLine(state.stream), tone: 'busy' };
    case 'connected':
      return { label: 'Connected', detail: streamLine(state.stream), tone: 'ok' };
    case 'reconnecting':
      return {
        label: state.attempt > 0 ? `Reconnecting (try ${state.attempt})…` : 'Reconnecting…',
        detail: `${state.error}. The round keeps going.`,
        tone: 'warn',
      };
  }
}

function streamLine(stream: HostStream): string {
  return `${stream.title} (${stream.status}) · ringward:${stream.id.slice(0, 8)}…`;
}
