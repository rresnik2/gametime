import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { callViewerFunction, type FunctionAnswer } from './api';

/** How long to wait for the host's answer. */
export const ANSWER_TIMEOUT_MS = 8_000;

/** Where the viewer's last request stands; a game adds the host's answers it shows. `target` is what they picked. */
export type RequestStatus<Target> =
  | { kind: 'idle' }
  | { kind: 'sending' | 'sent'; target: Target }
  | { kind: 'cooldown' }
  | { kind: 'no-answer' }
  | { kind: 'failed' };

const IDLE = { kind: 'idle' } as const;

/** Why this viewer can't act on this stream at all. */
export type Refused = 'blocked' | 'no-profile' | null;

type Options<Target, Answer, Shown> = {
  /** The Edge Function, and its cooldown (decision 030). */
  functionName: string;
  cooldownSeconds: number;
  /** What the host's answer shows as; may update the game's own state. Memoize it. */
  settle: (answer: Answer, target: Target, coolFor: (seconds: number) => void) => RequestStatus<Target> | Shown;
  /** The game's own refusals (raids off, say): true when handled. Memoize it. */
  onRefusal: (result: string) => boolean;
  onSignedOut: () => void;
};

/**
 * One viewer's requests to a game's host: they go through an Edge Function, and the host answers
 * over its channel with the same request id. One at a time, with the function's cooldown.
 */
export function useHostRequest<Target, Answer extends { request_id?: string; viewer_id?: string }, Shown extends { kind: string }>(
  viewerId: string | undefined,
  { functionName, cooldownSeconds, settle, onRefusal, onSignedOut }: Options<Target, Answer, Shown>,
) {
  const [status, setStatus] = useState<RequestStatus<Target> | Shown>(IDLE);
  /** When the viewer may act again (ms since 1970); 0 when they never did. */
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [refused, setRefused] = useState<Refused>(null);
  const coolFor = useCallback((seconds: number) => setCooldownUntil(Date.now() + seconds * 1000), []);

  // The request being waited on. The host's answer can arrive before the function's, so answers are
  // kept until their request id is known.
  const waiting = useRef<{ target: Target; requestId?: string } | null>(null);
  const early = useRef<Answer[]>([]);
  const answerTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(answerTimer.current);
    };
  }, []);

  const finish = useCallback(
    (answer: Answer, target: Target) => {
      waiting.current = null;
      clearTimeout(answerTimer.current);
      setStatus(settle(answer, target, coolFor));
    },
    [settle, coolFor],
  );

  /** For every answer on the channel: other viewers' are ignored. */
  const receive = useCallback(
    (answer: Answer) => {
      const mine = waiting.current;
      if (!mine || !viewerId || answer.viewer_id !== viewerId) return;
      if (mine.requestId === undefined) early.current.push(answer);
      else if (mine.requestId === answer.request_id) finish(answer, mine.target);
    },
    [viewerId, finish],
  );

  const onAnswer = useCallback(
    (answer: FunctionAnswer, target: Target) => {
      if (answer.result === 'sent' && answer.request_id) {
        const requestId = answer.request_id;
        coolFor(cooldownSeconds);
        waiting.current = { target, requestId };
        const already = early.current.find((a) => a.request_id === requestId);
        if (already) {
          finish(already, target);
          return;
        }
        setStatus({ kind: 'sent', target });
        answerTimer.current = setTimeout(() => {
          waiting.current = null;
          setStatus({ kind: 'no-answer' });
        }, ANSWER_TIMEOUT_MS);
        return;
      }
      waiting.current = null;
      setStatus(IDLE);
      if (answer.result === 'cooldown') {
        coolFor(answer.retry_in ?? cooldownSeconds);
        setStatus({ kind: 'cooldown' });
      } else if (answer.result === 'blocked' || answer.result === 'no-profile') setRefused(answer.result);
      else if (answer.result === 'signed-out' || answer.result === 'anonymous') onSignedOut();
      // `not-live` fails too: the feed is about to say that the stream ended.
      else if (!onRefusal(answer.result)) setStatus({ kind: 'failed' });
    },
    [cooldownSeconds, coolFor, finish, onRefusal, onSignedOut],
  );

  const submit = useCallback(
    (target: Target, body: Record<string, unknown>) => {
      if (waiting.current || Date.now() < cooldownUntil) return;
      waiting.current = { target };
      early.current = [];
      setStatus({ kind: 'sending', target });
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      callViewerFunction(functionName, body).then((answer) => {
        if (mounted.current) onAnswer(answer, target);
      });
    },
    [functionName, cooldownUntil, onAnswer],
  );

  /** Forgets the last answer, unless one is still on its way. */
  const clear = useCallback(() => {
    if (!waiting.current) setStatus(IDLE);
  }, []);

  return { status, cooldownUntil, refused, submit, receive, clear };
}
