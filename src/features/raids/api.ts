/** The ring's slots, clockwise from 12 o'clock (`RAID_SLOTS` and `slotAngle()` in games/ringward/src/game.ts). */
export const RAID_SLOTS = 12;
/** Seconds between one viewer's throws (`ringward-launch`, decision 030). */
export const RAID_COOLDOWN_SECONDS = 4;

/** What the host broadcasts on `ringward:<stream_id>` (games/ringward/src/host/raids.ts). */
export type LaunchResult = {
  request_id: string;
  viewer_id: string;
  result: 'queued' | 'cooldown' | 'full' | 'not-playing' | 'bad-slot' | 'raids-off';
  place?: number;
  retry_in?: number;
};
export type RoundMessage =
  | { state: 'started'; round: number; ends_in: number }
  | { state: 'ended'; round: number }
  /** Repeated between rounds; `round` is the last one played, if any. */
  | { state: 'waiting'; round?: number };
export type RaidsMessage = { enabled: boolean };
