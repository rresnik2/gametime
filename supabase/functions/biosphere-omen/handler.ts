// `biosphere-omen` (P3-DATA-09): a viewer sends an omen to a kingdom in a live stream of The
// Biosphere Realm (decisions 017 and 018, docs/game/hosting-and-interaction.md).
//
// POST { "stream_id": "<uuid>", "kind": "rain", "kingdom": "<kingdom name>" } with the viewer's
// session.
//
// After the shared checks in ../_shared/viewer-action.ts (signed in, not anonymous, stream live,
// not blocked, 5 s cooldown), it refuses `bad-omen` / `bad-kingdom` (400), `omens-off` (409,
// also when the stream has no game session) and `chaos-off` (409: lightning while the host's
// chaos switch is off), then sends event `omen` on `biosphere:<stream_id>`:
//   { request_id, viewer_id, kind, kingdom, by }
// where `by` is the viewer's username from `profiles`. The kinds and the event name are the
// session adapter's `omen` action (games/the-biosphere-realm/src/session.js). The kingdom is only
// checked for shape here; the host checks it against its own list of living kingdoms.

import { handleViewerAction, Refusal, type ViewerAction, type ViewerDeps } from '../_shared/viewer-action.ts';

/** The adapter's OMENS (session.js); lightning is the chaos omen. */
export const OMEN_KINDS = ['rain', 'harvest', 'festival', 'herd', 'lightning'] as const;
export type OmenKind = (typeof OMEN_KINDS)[number];
/** Seconds between one viewer's omens: the adapter's `viewerCooldownMs` (5000). */
export const COOLDOWN_SECONDS = 5;
/** Kingdom names are titles like "Dwarven Kingdom of Khazrum"; anything longer is not one. */
export const MAX_KINGDOM = 64;

// Control, format and direction characters: never part of a kingdom's name.
// deno-lint-ignore no-control-regex
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;

function isOmenKind(value: unknown): value is OmenKind {
  return typeof value === 'string' && (OMEN_KINDS as readonly string[]).includes(value);
}

export const biosphereOmen: ViewerAction<{ kind: OmenKind; kingdom: string }> = {
  name: 'biosphere-omen',
  parse(body) {
    if (!isOmenKind(body.kind)) return new Refusal(400, 'bad-omen');
    const kingdom = typeof body.kingdom === 'string' ? body.kingdom.trim() : '';
    if (!kingdom || [...kingdom].length > MAX_KINGDOM || INVISIBLE.test(kingdom)) {
      return new Refusal(400, 'bad-kingdom');
    }
    return { kind: body.kind, kingdom };
  },
  allowed(session, { kind }) {
    if (!session?.omens_enabled) return new Refusal(409, 'omens-off');
    if (kind === 'lightning' && !session.chaos_enabled) return new Refusal(409, 'chaos-off');
    return null;
  },
  cooldown: { key: 'biosphere-omen', seconds: COOLDOWN_SECONDS },
  channel: 'biosphere',
  event: 'omen',
  payload: ({ kind, kingdom }, { requestId, viewerId, username }) => ({
    request_id: requestId,
    viewer_id: viewerId,
    kind,
    kingdom,
    by: username,
  }),
};

export function handle(request: Request, deps: ViewerDeps): Promise<Response> {
  return handleViewerAction(request, deps, biosphereOmen);
}
