import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import type { Refused } from './use-host-request';

export type IconName = keyof typeof Ionicons.glyphMap;

const TICK_MS = 250;
const DOTS = 12;
const DOT_RADIUS = 18;

/** Where item `index` of `count` sits on a circle: the first at 12 o'clock, then clockwise. */
export function onRing(index: number, count: number, r: number) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  return { left: Math.cos(angle) * r, top: Math.sin(angle) * r };
}

/** The time, refreshed four times a second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The filled button at the top of the rail (hi-fi RD1, OM1). */
export function ActionRailButton({ title, icon, label, hint, onPress }: { title: string; icon: IconName; label: string; hint: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} style={styles.railButton}>
      <View style={styles.bubble}>
        <Ionicons name={icon} size={26} color={colors.text} />
      </View>
      <AppText variant="caption">{title}</AppText>
    </Pressable>
  );
}

export function ActionSheet({ visible, label, onClose, children }: { visible: boolean; label: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  return (
    <Modal aria-label={label} visible={visible} transparent animationType={reducedMotion ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal aria-label={label}>
        <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

export function SheetHeader({ title, subtitle, closeLabel, onClose }: { title?: string; subtitle?: string; closeLabel: string; onClose: () => void }) {
  return (
    <View style={styles.header}>
      <View style={styles.flex}>
        {title ? (
          <AppText variant="title" accessibilityRole="header">
            {title}
          </AppText>
        ) : null}
        {subtitle ? (
          <AppText variant="caption" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={styles.close}>
        <Ionicons name="close" size={24} color={colors.text} />
      </Pressable>
    </View>
  );
}

type StoppedProps = {
  icon: IconName;
  closeLabel: string;
  /** Null when the host has the action switched off. */
  refused: Refused;
  off: { title: string; body: string };
  blockedTitle: string;
  noProfile: { title: string; body: string };
  onClose: () => void;
};

/** Instead of the sheet's choices when there's nothing to choose (hi-fi RD6, OM4). */
export function StoppedContents({ icon, closeLabel, refused, off, blockedTitle, noProfile, onClose }: StoppedProps) {
  const { title, body } = refused === 'blocked' ? { title: blockedTitle, body: 'You can still watch.' } : refused === 'no-profile' ? noProfile : off;
  return (
    <>
      <SheetHeader closeLabel={closeLabel} onClose={onClose} />
      <View style={styles.stopped}>
        <View style={styles.stoppedIcon}>
          <Ionicons name={icon} size={28} color={colors.textSecondary} />
        </View>
        <AppText variant="title" accessibilityRole="header" style={styles.center}>
          {title}
        </AppText>
        <AppText color="textSecondary" style={styles.center}>
          {body}
        </AppText>
      </View>
      {refused === 'no-profile' ? (
        <Button
          label="Go to your profile"
          onPress={() => {
            onClose();
            router.push('/profile');
          }}
        />
      ) : null}
      <Button label="OK" variant="secondary" onPress={onClose} />
    </>
  );
}

/**
 * The card with the host's answer. Its text is read out when it changes; the countdown is beside
 * it, not in it, so it isn't read every second.
 */
export function StatusCard({ icon, title, detail, countdown }: { icon: IconName; title: string; detail?: string; countdown?: ReactNode }) {
  return (
    <View style={styles.status}>
      {countdown ?? <Ionicons name={icon} size={24} color={colors.primaryText} />}
      <View style={styles.flex} accessibilityLiveRegion="polite">
        <AppText variant="bodyStrong">{title}</AppText>
        {detail ? (
          <AppText variant="caption" color="textSecondary">
            {detail}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Seconds until the next one, in a ring of dots that go out. Reduced motion: only the number.
 * Without a `label` it's hidden from screen readers, for sheets that already say it elsewhere.
 */
export function Countdown({ ms, totalSeconds, label, reducedMotion }: { ms: number; totalSeconds: number; label?: string; reducedMotion: boolean }) {
  const seconds = Math.ceil(ms / 1000);
  const lit = Math.ceil((ms / (totalSeconds * 1000)) * DOTS);
  return (
    <View style={styles.countdown} accessible={!!label} accessibilityLabel={label ? `${label} in ${seconds} s` : undefined} aria-hidden={!label}>
      {reducedMotion
        ? null
        : Array.from({ length: DOTS }, (_, i) => {
            const { left, top } = onRing(i, DOTS, DOT_RADIUS);
            return (
              <View key={i} testID="countdown-dot" style={[styles.dot, { left: DOT_RADIUS + left, top: DOT_RADIUS + top }, i >= lit && styles.dotOut]} />
            );
          })}
      <AppText variant="bodyStrong">{seconds}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  railButton: { minWidth: minTouchTarget, minHeight: minTouchTarget, alignItems: 'center', justifyContent: 'center', gap: spacing.xxs },
  bubble: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryFill },
  // The game stays in view behind it, so this is lighter than other sheets' (hi-fi RD2).
  backdrop: { flex: 1, minHeight: spacing.xxxl, backgroundColor: 'rgba(0, 0, 0, 0.35)' },
  sheet: {
    flexShrink: 1,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
  },
  content: { gap: spacing.md, paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: minTouchTarget },
  close: { width: minTouchTarget, height: minTouchTarget, alignItems: 'flex-end', justifyContent: 'center' },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    // Room for a two-line answer, so what's above stays put when one arrives.
    minHeight: 80,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
  countdown: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: colors.primaryText },
  dotOut: { opacity: 0.2 },
  stopped: { alignItems: 'center', gap: spacing.md },
  stoppedIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
});
