import { useCallback, useEffect, useState } from 'react';

import { joinHostChannel, type GameSession } from '@/features/viewer-actions/api';
import { useHostRequest, type Refused, type RequestStatus } from '@/features/viewer-actions/use-host-request';

import { OMEN_COOLDOWN_SECONDS, parseWorld, type OmenResult, type OmenTarget, type World } from './api';

/**
 * The host sends its state every 15 s. A browser slows that to once a minute while the game's tab is
 * hidden, so only a host quiet for longer than this is taken to be gone.
 */
export const WORLD_STALE_MS = 75_000;

type HostAnswer = { kind: 'queued'; target: OmenTarget } | { kind: 'refused' };
export type OmenStatus = RequestStatus<OmenTarget> | HostAnswer;

export type Omens = {
  /** Null until the host has sent it, or when the host went quiet. */
  world: World | null;
  status: OmenStatus;
  cooldownUntil: number;
  refused: Refused;
  send: (target: OmenTarget) => void;
};

/**
 * One Biosphere Realm stream's omens (P3-APP-16) for the viewer watching it: sent through the
 * `biosphere-omen` Edge Function, with the kingdoms, the allowed omens and the host's answers coming
 * over the stream's private channel. Mount it for one stream only: its state is that stream's.
 */
export function useOmens(
  streamId: string,
  viewerId: string | undefined,
  patchSession: (changes: Partial<GameSession>) => void,
  onSignedOut: () => void,
): Omens {
  const [world, setWorld] = useState<World | null>(null);

  const settle = useCallback(
    (answer: OmenResult, target: OmenTarget): OmenStatus => (answer.result === 'queued' ? { kind: 'queued', target } : { kind: 'refused' }),
    [],
  );
  const onRefusal = useCallback(
    (result: string) => {
      if (result === 'omens-off') patchSession({ omensEnabled: false });
      else if (result === 'chaos-off') patchSession({ chaosEnabled: false });
      else return false;
      return true;
    },
    [patchSession],
  );
  const { status, cooldownUntil, refused, submit, receive } = useHostRequest<OmenTarget, OmenResult, HostAnswer>(viewerId, {
    functionName: 'biosphere-omen',
    cooldownSeconds: OMEN_COOLDOWN_SECONDS,
    settle,
    onRefusal,
    onSignedOut,
  });

  useEffect(() => {
    if (!viewerId) return;
    return joinHostChannel(
      `biosphere:${streamId}`,
      {
        omen_result: (payload) => receive(payload as OmenResult),
        state: (payload) => {
          const next = parseWorld(payload);
          if (!next) return;
          setWorld(next);
          patchSession({ omensEnabled: next.omensEnabled, chaosEnabled: next.chaosEnabled });
        },
      },
      // A short drop keeps the last state: it's still the best guess, and the host checks every omen.
      () => undefined,
    );
  }, [viewerId, streamId, receive, patchSession]);

  // Every message is a new object, so each one starts this over.
  useEffect(() => {
    if (!world) return;
    const timer = setTimeout(() => setWorld(null), WORLD_STALE_MS);
    return () => clearTimeout(timer);
  }, [world]);

  const send = useCallback(
    (target: OmenTarget) => submit(target, { stream_id: streamId, kind: target.omen.kind, kingdom: target.kingdom }),
    [streamId, submit],
  );

  return { world, status, cooldownUntil, refused, send };
}
