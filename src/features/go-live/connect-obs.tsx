import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { colors, fonts, minTouchTarget, radius, spacing } from '@/theme/tokens';

import type { ActiveStream } from './api';
import { canCopy, copyText, fetchIngest, IngestRequestError, resetStreamKey, type Ingest } from './ingest';
import { CAPS_LINE, GUIDE_INTRO, GUIDE_TITLE, KEY_WARNING, obsGuideSteps, ORDER_LINE, RESET_QUESTION } from './obs-guide';

type Load = { status: 'loading' } | { status: 'error'; tooYoung: boolean } | { status: 'ready'; ingest: Ingest };

/**
 * G2, "Connect OBS" (P3-APP-02): the server URL and stream key from `create-live-stream`, the key
 * hidden until revealed, copy buttons (web), key reset with a confirmation, and the OBS steps for
 * the stream's orientation. The key is never logged.
 */
export function ConnectObs({ stream }: { stream: ActiveStream }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  const reload = useCallback(() => {
    setLoad({ status: 'loading' });
    fetchIngest()
      .then((ingest) => setLoad({ status: 'ready', ingest }))
      .catch((error: unknown) => {
        // Log the kind only: an error object here never needs to carry a response body.
        const tooYoung = error instanceof IngestRequestError && error.kind === 'not-old-enough';
        console.warn('Loading the stream key failed:', error instanceof IngestRequestError ? error.kind : 'unexpected');
        setLoad({ status: 'error', tooYoung });
      });
  }, []);

  useEffect(() => {
    // Fetching is the point of this effect; the state update arrives after the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
  }, [reload]);

  const steps = obsGuideSteps({
    orientation: stream.orientation,
    gameName: stream.gameName,
    isOriginalGame: stream.gameIsOriginal,
  });

  return (
    <View style={styles.wrap}>
      <AppText variant="title" accessibilityRole="header">
        {GUIDE_TITLE}
      </AppText>
      <AppText color="textSecondary">{GUIDE_INTRO}</AppText>
      <View style={styles.order}>
        <AppText variant="bodyStrong">{ORDER_LINE}</AppText>
      </View>

      {load.status === 'loading' ? (
        <ActivityIndicator color={colors.text} accessibilityLabel="Loading your stream key" />
      ) : load.status === 'error' ? (
        <View style={styles.card}>
          <AppText>
            {load.tooYoung ? 'Streaming is for 16+.' : "Couldn't load your server and stream key. Check your connection and try again."}
          </AppText>
          {load.tooYoung ? null : <Button label="Try again" variant="secondary" onPress={reload} />}
        </View>
      ) : (
        <KeyCard ingest={load.ingest} onReset={(ingest) => setLoad({ status: 'ready', ingest })} />
      )}

      <View style={styles.steps}>
        {steps.map((step, i) => (
          <View key={step.title} style={styles.step}>
            <View style={styles.number}>
              <AppText variant="stat">{i + 1}</AppText>
            </View>
            <View style={styles.stepText}>
              <AppText>
                <AppText variant="bodyStrong">{step.title}</AppText> {step.body}
              </AppText>
              {step.note ? (
                <AppText variant="caption" color="textSecondary">
                  {step.note}
                </AppText>
              ) : null}
            </View>
          </View>
        ))}
      </View>
      <AppText variant="caption" color="textSecondary">
        {CAPS_LINE}
      </AppText>
    </View>
  );
}

function KeyCard({ ingest, onReset }: { ingest: Ingest; onReset: (ingest: Ingest) => void }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<'server' | 'key' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy(which: 'server' | 'key') {
    if (await copyText(which === 'server' ? ingest.ingestUrl : ingest.streamKey)) setCopied(which);
  }

  async function reset() {
    setResetting(true);
    setResetFailed(false);
    try {
      onReset(await resetStreamKey());
      setConfirming(false);
      setShown(false);
    } catch {
      setResetFailed(true);
    } finally {
      setResetting(false);
    }
  }

  return (
    <View style={styles.card}>
      <Field
        label="Server"
        value={ingest.ingestUrl}
        copied={copied === 'server'}
        onCopy={() => copy('server')}
      />
      <Field
        label="Stream key"
        value={shown ? ingest.streamKey : '•'.repeat(16)}
        selectable={shown}
        copied={copied === 'key'}
        onCopy={() => copy('key')}
        extra={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Hide stream key' : 'Show stream key'}
            onPress={() => setShown((s) => !s)}
            style={styles.link}>
            <AppText variant="bodyStrong" color="primaryText">
              {shown ? 'Hide' : 'Show'}
            </AppText>
          </Pressable>
        }
      />
      <AppText variant="caption" color="textSecondary">
        {KEY_WARNING}
      </AppText>

      {confirming ? (
        <View style={styles.confirm} accessibilityLiveRegion="polite">
          <AppText>{RESET_QUESTION}</AppText>
          {resetFailed ? (
            <AppText color="live">Couldn&apos;t reset your key. Try again.</AppText>
          ) : null}
          <Button label={resetting ? 'Resetting…' : 'Reset key'} variant="live" disabled={resetting} onPress={reset} />
          <Button label="Cancel" variant="secondary" disabled={resetting} onPress={() => setConfirming(false)} />
        </View>
      ) : (
        <Button label="Reset stream key" variant="secondary" onPress={() => setConfirming(true)} />
      )}
    </View>
  );
}

function Field({
  label,
  value,
  selectable = true,
  copied,
  onCopy,
  extra,
}: {
  label: string;
  value: string;
  selectable?: boolean;
  copied: boolean;
  onCopy: () => void;
  extra?: ReactNode;
}) {
  return (
    <View style={styles.field}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <View style={styles.valueRow}>
        <AppText selectable={selectable} accessibilityLabel={label} style={styles.value}>
          {value}
        </AppText>
        {extra}
        {canCopy ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copied ? `${label} copied` : `Copy ${label.toLowerCase()}`}
            onPress={onCopy}
            style={styles.link}>
            <AppText variant="bodyStrong" color="primaryText">
              {copied ? 'Copied' : 'Copy'}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  order: { padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary },
  card: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surface },
  field: { gap: spacing.xs },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  value: { flex: 1, fontFamily: fonts.bodyMedium },
  link: { minHeight: minTouchTarget, minWidth: minTouchTarget, alignItems: 'center', justifyContent: 'center' },
  confirm: { gap: spacing.sm },
  steps: { gap: spacing.md },
  step: { flexDirection: 'row', gap: spacing.md },
  number: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  stepText: { flex: 1, gap: spacing.xs },
});
