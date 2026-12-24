import { useCallback, useEffect, useState } from 'react';

import { joinHostChannel, type GameSession } from '@/features/viewer-actions/api';
import { useHostRequest, type Refused, type RequestStatus } from '@/features/viewer-actions/use-host-request';

import { RAID_COOLDOWN_SECONDS, type LaunchResult, type RaidsMessage, type RoundMessage } from './api';

/** A round this long past its end has no host telling us about it any more. */
const ROUND_GRACE_MS = 10_000;

/** The host repeats the round's time left in whole seconds; smaller differences are only rounding. */
const ROUND_DRIFT_MS = 2_000;

/**
 * `unknown` until the host says something: it repeats the round every 10 s, so that's a viewer's
 * first seconds here, or a host that went quiet. They may throw, and the host's answer tells.
 */
export type Round = { state: 'unknown' } | { state: 'playing'; round: number; endsAt: number } | { state: 'over'; round?: number };

type HostAnswer = { kind: 'queued'; target: number; place: number } | { kind: 'full' };
/** The target is the slot. */
export type ThrowStatus = RequestStatus<number> | HostAnswer;

export type Raid = {
  round: Round;
  status: ThrowStatus;
  cooldownUntil: number;
  refused: Refused;
  throwFrom: (slot: number) => void;
};

/**
 * One Ringward stream's raids (P3-APP-15) for the viewer watching it: throws through the
 * `ringward-launch` Edge Function, and the host's answers, rounds and raids switch over the
 * stream's private channel. Mount it for one stream only: its state is that stream's.
 */
export function useRaid(
  streamId: string,
  viewerId: string | undefined,
  patchSession: (changes: Partial<GameSession>) => void,
  onSignedOut: () => void,
): Raid {
  const [round, setRound] = useState<Round>({ state: 'unknown' });

  const settle = useCallback(
    (answer: LaunchResult, target: number, coolFor: (seconds: number) => void): ThrowStatus => {
      switch (answer.result) {
        case 'queued':
          return { kind: 'queued', target, place: answer.place ?? 1 };
        case 'full':
          return { kind: 'full' };
        case 'cooldown':
          coolFor(answer.retry_in ?? RAID_COOLDOWN_SECONDS);
          return { kind: 'cooldown' };
        case 'not-playing':
          setRound((r) => ({ state: 'over', round: r.state === 'unknown' ? undefined : r.round }));
          return { kind: 'idle' };
        case 'raids-off':
          patchSession({ raidsEnabled: false });
          return { kind: 'idle' };
        default:
          return { kind: 'failed' };
      }
    },
    [patchSession],
  );
  const onRefusal = useCallback(
    (result: string) => {
      if (result !== 'raids-off') return false;
      patchSession({ raidsEnabled: false });
      return true;
    },
    [patchSession],
  );
  const { status, cooldownUntil, refused, submit, receive, clear } = useHostRequest<number, LaunchResult, HostAnswer>(viewerId, {
    functionName: 'ringward-launch',
    cooldownSeconds: RAID_COOLDOWN_SECONDS,
    settle,
    onRefusal,
    onSignedOut,
  });

  useEffect(() => {
    if (!viewerId) return;
    return joinHostChannel(
      `ringward:${streamId}`,
      {
        launch_result: (payload) => receive(payload as LaunchResult),
        round: (payload) => {
          const message = payload as RoundMessage;
          if (message.state === 'started') {
            setRound((r) => {
              const endsAt = Date.now() + message.ends_in * 1000;
              // A repeat keeps the first end time, so the clock doesn't jitter, unless the game fell behind.
              const same = r.state === 'playing' && r.round === message.round && Math.abs(r.endsAt - endsAt) < ROUND_DRIFT_MS;
              return same ? r : { state: 'playing', round: message.round, endsAt };
            });
          } else {
            setRound({ state: 'over', round: message.round });
            // The host clears its queue with the round, so an old place in line means nothing.
            clear();
          }
        },
        raids: (payload) => patchSession({ raidsEnabled: (payload as RaidsMessage).enabled }),
      },
      () => setRound({ state: 'unknown' }),
    );
  }, [viewerId, streamId, receive, clear, patchSession]);

  const endsAt = round.state === 'playing' ? round.endsAt : undefined;
  useEffect(() => {
    if (endsAt === undefined) return;
    const timer = setTimeout(() => setRound({ state: 'unknown' }), endsAt - Date.now() + ROUND_GRACE_MS);
    return () => clearTimeout(timer);
  }, [endsAt]);

  const roundOver = round.state === 'over';
  const throwFrom = useCallback(
    (slot: number) => {
      if (!roundOver) submit(slot, { stream_id: streamId, slot });
    },
    [streamId, roundOver, submit],
  );

  return { round, status, cooldownUntil, refused, throwFrom };
}
