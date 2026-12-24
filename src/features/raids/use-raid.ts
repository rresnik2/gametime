import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import {
  fetchRaidSession,
  joinRaidChannel,
  launchRaid,
  RAID_COOLDOWN_SECONDS,
  type LaunchAnswer,
  type LaunchResult,
} from './api';

/** The session is read again this often: the host may connect the game, or switch raids, after the viewer arrives. */
export const SESSION_POLL_MS = 30_000;
/** How long to wait for the host's answer to a throw. */
export const ANSWER_TIMEOUT_MS = 8_000;
/** A round this long past its end has no host telling us about it any more. */
const ROUND_GRACE_MS = 10_000;

/** The host repeats the round's time left in whole seconds; smaller differences are only rounding. */
const ROUND_DRIFT_MS = 2_000;

/**
 * `unknown` until the host says something: it repeats the round every 10 s, so that's a viewer's
 * first seconds here, or a host that went quiet. They may throw, and the host's answer tells.
 */
export type Round = { state: 'unknown' } | { state: 'playing'; round: number; endsAt: number } | { state: 'over'; round?: number };

export type ThrowStatus =
  | { kind: 'idle' }
  | { kind: 'sending'; slot: number }
  | { kind: 'sent'; slot: number; requestId: string }
  | { kind: 'queued'; slot: number; place: number }
  | { kind: 'full' }
  | { kind: 'cooldown' }
  | { kind: 'no-answer' }
  | { kind: 'failed' };

const IDLE: ThrowStatus = { kind: 'idle' };

export type Raid = {
  /** Undefined while loading, and null on streams that aren't Ringward's. */
  raidsEnabled: boolean | null | undefined;
  round: Round;
  status: ThrowStatus;
  /** When the viewer may throw again (ms since 1970); 0 when they never threw. */
  cooldownUntil: number;
  /** Why this viewer can't raid here at all. */
  refused: 'blocked' | 'no-profile' | null;
  throwFrom: (slot: number) => void;
};

/**
 * One Ringward stream's raids (P3-APP-15) for the viewer watching it. Throws go through the
 * `ringward-launch` Edge Function; the host's answers, rounds and raids switch come back over the
 * stream's private channel. Mount it for one stream only: its state is that stream's.
 */
export function useRaid(streamId: string, viewerId: string | undefined, onSignedOut: () => void): Raid {
  const [raidsEnabled, setRaidsEnabled] = useState<boolean | null>();
  const [round, setRound] = useState<Round>({ state: 'unknown' });
  const [status, setStatus] = useState<ThrowStatus>(IDLE);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [refused, setRefused] = useState<Raid['refused']>(null);

  useEffect(() => {
    let current = true;
    const load = () =>
      fetchRaidSession(streamId)
        .then((session) => current && setRaidsEnabled(session ? session.raidsEnabled : null))
        .catch((error) => console.warn('Loading the raid session failed', error));
    load();
    const timer = setInterval(load, SESSION_POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [streamId]);

  const coolFor = useCallback((seconds: number) => setCooldownUntil(Date.now() + seconds * 1000), []);

  // The throw being waited on. The host's answer can arrive before the function's, so answers are
  // kept until their request id is known.
  const waiting = useRef<{ slot: number; requestId?: string } | null>(null);
  const early = useRef<LaunchResult[]>([]);
  const answerTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(answerTimer.current);
    };
  }, []);

  const settle = useCallback(
    (answer: LaunchResult, slot: number) => {
      waiting.current = null;
      clearTimeout(answerTimer.current);
      switch (answer.result) {
        case 'queued':
          setStatus({ kind: 'queued', slot, place: answer.place ?? 1 });
          break;
        case 'full':
          setStatus({ kind: 'full' });
          break;
        case 'cooldown':
          coolFor(answer.retry_in ?? RAID_COOLDOWN_SECONDS);
          setStatus({ kind: 'cooldown' });
          break;
        case 'not-playing':
          setRound((r) => ({ state: 'over', round: r.state === 'unknown' ? undefined : r.round }));
          setStatus(IDLE);
          break;
        case 'raids-off':
          setRaidsEnabled(false);
          setStatus(IDLE);
          break;
        default:
          setStatus({ kind: 'failed' });
      }
    },
    [coolFor],
  );

  const isRingward = typeof raidsEnabled === 'boolean';
  useEffect(() => {
    if (!isRingward || !viewerId) return;
    return joinRaidChannel(streamId, {
      onLaunchResult: (answer) => {
        const mine = waiting.current;
        if (answer.viewer_id !== viewerId || !mine) return;
        if (mine.requestId === undefined) early.current.push(answer);
        else if (mine.requestId === answer.request_id) settle(answer, mine.slot);
      },
      onRound: (message) => {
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
          if (!waiting.current) setStatus(IDLE);
        }
      },
      onRaids: (message) => setRaidsEnabled(message.enabled),
      onDrop: () => setRound({ state: 'unknown' }),
    });
  }, [isRingward, viewerId, streamId, settle]);

  const endsAt = round.state === 'playing' ? round.endsAt : undefined;
  useEffect(() => {
    if (endsAt === undefined) return;
    const timer = setTimeout(() => setRound({ state: 'unknown' }), endsAt - Date.now() + ROUND_GRACE_MS);
    return () => clearTimeout(timer);
  }, [endsAt]);

  const onAnswer = useCallback(
    (answer: LaunchAnswer, slot: number) => {
      if (answer.result === 'sent') {
        coolFor(RAID_COOLDOWN_SECONDS);
        waiting.current = { slot, requestId: answer.request_id };
        const already = early.current.find((r) => r.request_id === answer.request_id);
        if (already) {
          settle(already, slot);
          return;
        }
        setStatus({ kind: 'sent', slot, requestId: answer.request_id });
        answerTimer.current = setTimeout(() => {
          waiting.current = null;
          setStatus({ kind: 'no-answer' });
        }, ANSWER_TIMEOUT_MS);
        return;
      }
      waiting.current = null;
      setStatus(IDLE);
      if (answer.result === 'cooldown') {
        coolFor(answer.retry_in ?? RAID_COOLDOWN_SECONDS);
        setStatus({ kind: 'cooldown' });
      } else if (answer.result === 'raids-off') setRaidsEnabled(false);
      else if (answer.result === 'blocked' || answer.result === 'no-profile') setRefused(answer.result);
      else if (answer.result === 'signed-out' || answer.result === 'anonymous') onSignedOut();
      // `not-live` too: the feed is about to say that the stream ended.
      else setStatus({ kind: 'failed' });
    },
    [coolFor, settle, onSignedOut],
  );

  const roundOver = round.state === 'over';
  const throwFrom = useCallback(
    (slot: number) => {
      if (waiting.current || roundOver || Date.now() < cooldownUntil) return;
      waiting.current = { slot };
      early.current = [];
      setStatus({ kind: 'sending', slot });
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      launchRaid(streamId, slot).then((answer) => {
        if (mounted.current) onAnswer(answer, slot);
      });
    },
    [streamId, roundOver, cooldownUntil, onAnswer],
  );

  return { raidsEnabled, round, status, cooldownUntil, refused, throwFrom };
}
