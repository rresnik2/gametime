import type { IconName } from '@/features/viewer-actions/action-sheet';

/** Seconds between one viewer's omens (`biosphere-omen`; the adapter's `viewerCooldownMs`). */
export const OMEN_COOLDOWN_SECONDS = 5;

/** The game's omens and what they do (`OMENS` in games/the-biosphere-realm/src/session.js), in the sheet's order. */
export const OMENS = [
  { kind: 'rain', name: 'Rain', icon: 'rainy', effect: 'Rain falls on the kingdom: more food.' },
  { kind: 'harvest', name: 'Harvest', icon: 'leaf', effect: 'A bountiful harvest fills the stores.' },
  { kind: 'festival', name: 'Festival', icon: 'balloon', effect: 'The kingdom celebrates its god.' },
  { kind: 'herd', name: 'Herd', icon: 'paw', effect: 'A herd of animals wanders in near the capital.' },
  { kind: 'lightning', name: 'Lightning', icon: 'flash', effect: 'Lightning strikes the wilds near the kingdom.' },
] as const satisfies readonly { kind: string; name: string; icon: IconName; effect: string }[];
export type Omen = (typeof OMENS)[number];
export type OmenKind = Omen['kind'];

export type OmenTarget = { omen: Omen; kingdom: string };

/** What the host broadcasts on `biosphere:<stream_id>` (games/the-biosphere-realm/src/host.js). */
export type OmenResult = { request_id?: string; viewer_id?: string; result: 'queued' | 'refused'; reason?: string };
export type World = {
  kingdoms: { name: string; people: string }[];
  /** The kinds the host takes now. */
  omens: string[];
  omensEnabled: boolean;
  chaosEnabled: boolean;
  paused: boolean;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The host's `state` message, or null when it isn't one. */
export function parseWorld(payload: unknown): World | null {
  if (!isRecord(payload) || !Array.isArray(payload.kingdoms) || !Array.isArray(payload.omens)) return null;
  const kingdoms = new Map<string, World['kingdoms'][number]>();
  for (const k of payload.kingdoms as unknown[]) {
    if (isRecord(k) && typeof k.name === 'string' && k.name) {
      kingdoms.set(k.name, { name: k.name, people: typeof k.people === 'string' ? k.people : '' });
    }
  }
  return {
    kingdoms: [...kingdoms.values()],
    omens: (payload.omens as unknown[]).filter((o) => typeof o === 'string'),
    omensEnabled: payload.omens_enabled !== false,
    chaosEnabled: payload.chaos_enabled === true,
    paused: payload.paused === true,
  };
}
