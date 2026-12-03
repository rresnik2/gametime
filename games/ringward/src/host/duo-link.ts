/**
 * The duo channel `ringward-duo:<stream_id>`, kept open with retries, for both host and partner.
 * The transport sits behind `DuoTransport`: Supabase Realtime in production (duo-supabase.ts),
 * a same-browser loopback with artificial lag for testing (duo-loopback.ts).
 */
import { retryDelayMs, type ChannelStatus, type Timers } from './host.ts';
import type { DuoMessage } from './duo-protocol.ts';

export interface DuoChannel {
  send(msg: DuoMessage): void;
  leave(): void;
}

export interface DuoTransport {
  joinDuo(
    streamId: string,
    onStatus: (status: ChannelStatus, detail?: string) => void,
    onMessage: (msg: unknown) => void,
  ): DuoChannel;
}

export type LinkState =
  | { kind: 'closed' }
  | { kind: 'joining' }
  | { kind: 'joined' }
  | { kind: 'retrying'; attempt: number; error: string };

/** Joins the duo channel and rejoins after a drop (1 s doubling to 30 s), until closed. */
export class DuoLink {
  state: LinkState = { kind: 'closed' };
  private channel: DuoChannel | null = null;
  private timer: unknown = null;
  private streamId: string | null = null;
  private attempt = 0;
  private generation = 0;
  private readonly transport: DuoTransport;
  private readonly onMessage: (msg: unknown) => void;
  private readonly onChange: (state: LinkState) => void;
  private readonly timers: Timers;

  constructor(
    transport: DuoTransport,
    onMessage: (msg: unknown) => void,
    onChange: (state: LinkState) => void = () => {},
    timers: Timers = globalThis,
  ) {
    this.transport = transport;
    this.onMessage = onMessage;
    this.onChange = onChange;
    this.timers = timers;
  }

  get streamOpen(): string | null {
    return this.streamId;
  }

  open(streamId: string): void {
    if (this.streamId === streamId && this.state.kind !== 'closed') return;
    this.close();
    this.streamId = streamId;
    this.attempt = 0;
    this.join();
  }

  close(): void {
    this.drop();
    this.streamId = null;
    this.set({ kind: 'closed' });
  }

  /** Rejoins now (for example after the partner was let in, so the policy now allows it). */
  rejoin(): void {
    if (!this.streamId) return;
    this.drop();
    this.join();
  }

  send(msg: DuoMessage): void {
    if (this.state.kind === 'joined') this.channel?.send(msg);
  }

  private join(): void {
    const streamId = this.streamId;
    if (!streamId) return;
    const gen = ++this.generation;
    this.set({ kind: 'joining' });
    this.channel = this.transport.joinDuo(
      streamId,
      (status, detail) => {
        if (gen !== this.generation) return;
        if (status === 'joined') {
          this.attempt = 0;
          this.set({ kind: 'joined' });
          return;
        }
        this.drop();
        this.attempt += 1;
        this.set({ kind: 'retrying', attempt: this.attempt, error: detail ?? (status === 'closed' ? 'Channel closed' : 'Channel error') });
        this.timer = this.timers.setTimeout(() => this.join(), retryDelayMs(this.attempt));
      },
      (msg) => {
        if (gen === this.generation) this.onMessage(msg);
      },
    );
  }

  private drop(): void {
    this.generation += 1;
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
    const channel = this.channel;
    this.channel = null;
    channel?.leave();
  }

  private set(state: LinkState): void {
    this.state = state;
    this.onChange(state);
  }
}
