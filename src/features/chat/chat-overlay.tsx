import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { OVERLAY_SHOW_MS, overlayMessages, type ChatMessage } from './chat-list';

/** The last second of a message's time on the overlay is its fade. */
const FADE_MS = 1_000;
const TICK_MS = 250;

type Props = {
  messages: ChatMessage[];
  arrivedAt: ReadonlyMap<number, number>;
  streamerId: string;
  reducedMotion: boolean;
  /** The stream ended: chat is read-only, so there's no "Say something…" field. */
  readOnly: boolean;
  onOpen: () => void;
};

/**
 * Chat, collapsed (wireframe W1, P3-APP-05): the newest few messages over the lower third of the
 * card, each fading out after a few seconds, and a "Say something…" field. Tapping either opens
 * the panel (W2). With reduced motion messages disappear instead of fading.
 */
export function ChatOverlay({ messages, arrivedAt, streamerId, reducedMotion, readOnly, onOpen }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const shown = overlayMessages(messages, arrivedAt, now);
  const ticking = shown.length > 0;

  // A new message restarts the clock; while any is on screen, tick so they fade and go.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
  }, [messages]);
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [ticking]);

  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      {shown.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open chat"
          accessibilityHint="Shows every message and the message box"
          onPress={onOpen}
          style={styles.lines}>
          {shown.map((m) => {
            const left = OVERLAY_SHOW_MS - (now - (arrivedAt.get(m.id) ?? now));
            const opacity = reducedMotion ? 1 : Math.max(0, Math.min(1, left / FADE_MS));
            return (
              <View key={m.id} style={[styles.line, { opacity }]}>
                <AppText variant="caption" numberOfLines={2}>
                  <AppText variant="caption" style={m.user_id === streamerId ? styles.streamer : styles.name}>
                    {m.username}
                  </AppText>
                  {'  '}
                  {m.text}
                </AppText>
              </View>
            );
          })}
        </Pressable>
      ) : null}
      {readOnly ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Say something in chat"
          onPress={onOpen}
          style={styles.field}>
          <AppText color="textSecondary">Say something…</AppText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, alignItems: 'flex-start' },
  lines: { gap: spacing.xs, alignItems: 'flex-start', maxWidth: '100%' },
  line: {
    backgroundColor: colors.scrim,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    maxWidth: '100%',
  },
  name: { color: colors.mint },
  streamer: { color: colors.primaryText },
  field: {
    minHeight: minTouchTarget,
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.scrim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
