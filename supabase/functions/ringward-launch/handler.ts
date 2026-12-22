// `ringward-launch` (P3-DATA-07): a viewer fires a cannonball from one of the ring's 12 slots
// into a live Ringward stream (decision 010, docs/game/hosting-and-interaction.md).
//
// POST { "stream_id": "<uuid>", "slot": 0-11 } with the viewer's session.
//
// After the shared checks in ../_shared/viewer-action.ts (signed in, not anonymous, stream live,
// not blocked, 4 s cooldown), it refuses `bad-slot` (400) and `raids-off` (409, also when the
// stream has no game session), then sends event `launch` on `ringward:<stream_id>`:
//   { request_id, viewer_id, username, slot }
// which is what the host reads (games/ringward/src/host/raids.ts, `parseLaunch`). `username` is
// the viewer's from `profiles`. The host answers on the same channel with `launch_result` and the
// same `request_id`, which the app can match with this function's response.

import { handleViewerAction, Refusal, type ViewerAction, type ViewerDeps } from '../_shared/viewer-action.ts';

/** The ring has 12 slots, 0–11 (games/ringward/src/game.ts). */
export const SLOTS = 12;
/** Seconds between one viewer's launches: the game's VIEWER_COOLDOWN_SECONDS. */
export const COOLDOWN_SECONDS = 4;

export const ringwardLaunch: ViewerAction<{ slot: number }> = {
  name: 'ringward-launch',
  parse(body) {
    const slot = body.slot;
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= SLOTS) {
      return new Refusal(400, 'bad-slot');
    }
    return { slot };
  },
  allowed(session) {
    return session?.raids_enabled ? null : new Refusal(409, 'raids-off');
  },
  cooldown: { key: 'ringward-launch', seconds: COOLDOWN_SECONDS },
  channel: 'ringward',
  event: 'launch',
  payload: ({ slot }, { requestId, viewerId, username }) => ({
    request_id: requestId,
    viewer_id: viewerId,
    username,
    slot,
  }),
};

export function handle(request: Request, deps: ViewerDeps): Promise<Response> {
  return handleViewerAction(request, deps, ringwardLaunch);
}
