import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { RAID_COOLDOWN_SECONDS, RAID_SLOTS } from './api';
import type { Raid } from './use-raid';

/** From the middle of the ring to the middle of a slot: 44 pt slots with a gap between them. */
const RING_RADIUS = 104;
const SLOT = minTouchTarget;
const RING = (RING_RADIUS + SLOT / 2) * 2;
const TICK_MS = 250;
const DOTS = 12;

type Props = { visible: boolean; raid: Raid; streamerName: string; reducedMotion: boolean; onClose: () => void };

/** Where a slot sits, as the game draws it: slot 0 at 12 o'clock, then clockwise. */
function onRing(index: number, count: number, r: number) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  return { left: Math.cos(angle) * r, top: Math.sin(angle) * r };
}

const clockHour = (slot: number) => (slot === 0 ? 12 : slot);

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function RaidSheet({ visible, onClose, ...rest }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal aria-label="Raid">
        <ScrollView contentContainerStyle={styles.content}>
          <Contents onClose={onClose} {...rest} />
        </ScrollView>
      </View>
    </Modal>
  );
}

function Contents({ raid, streamerName, reducedMotion, onClose }: Omit<Props, 'visible'>) {
  const { round, status, cooldownUntil, refused, raidsEnabled, throwFrom } = raid;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  // RD6: nothing to pick from.
  if (raidsEnabled === false || refused) {
    const [title, body] = !raidsEnabled
      ? ['Raids are off', `${streamerName} turned raids off for now. You can still watch and chat.`]
      : refused === 'blocked'
        ? ["You can't raid this stream", 'You can still watch.']
        : ['Pick a username to raid', "It's the name on your cannonball."];
    return (
      <>
        <Header title="" onClose={onClose} />
        <View style={styles.stopped}>
          <View style={styles.stoppedIcon}>
            <Ionicons name="locate" size={28} color={colors.textSecondary} />
          </View>
          <AppText variant="title" accessibilityRole="header" style={styles.center}>
            {title}
          </AppText>
          <AppText color="textSecondary" style={styles.center}>
            {body}
          </AppText>
        </View>
        {raidsEnabled && refused === 'no-profile' ? (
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

  // Never more than the whole cooldown: `now` can be up to a tick behind the throw.
  const left = Math.min(RAID_COOLDOWN_SECONDS * 1000, Math.max(0, cooldownUntil - now));
  const busy = status.kind === 'sending' || status.kind === 'sent';
  const locked = round.state === 'over' || busy || left > 0;
  const picked = 'slot' in status ? status.slot : undefined;
  const subtitle =
    round.state === 'playing'
      ? `Round ${round.round} · ${clock(round.endsAt - now)} left`
      : round.state === 'over' && round.round !== undefined
        ? `Round ${round.round} over`
        : undefined;

  return (
    <>
      <Header title="Raid" subtitle={subtitle} onClose={onClose} />
      <AppText color="textSecondary">Pick a spot on the barrel. Your cannonball flies in from there with your name on it.</AppText>
      <View style={styles.ring}>
        <View style={styles.barrel}>
          <Ionicons name="locate" size={40} color={colors.textSecondary} />
        </View>
        {Array.from({ length: RAID_SLOTS }, (_, slot) => {
          const { left: x, top: y } = onRing(slot, RAID_SLOTS, RING_RADIUS);
          return (
            <Pressable
              key={slot}
              accessibilityRole="button"
              accessibilityLabel={`Throw from ${clockHour(slot)} o'clock`}
              accessibilityState={{ disabled: locked, selected: picked === slot }}
              disabled={locked}
              onPress={() => throwFrom(slot)}
              style={({ pressed }) => [
                styles.slot,
                { left: RING_RADIUS + x, top: RING_RADIUS + y },
                (pressed || picked === slot) && styles.slotPicked,
                locked && picked !== slot && styles.slotLocked,
              ]}>
              <AppText variant="bodyStrong">{clockHour(slot)}</AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.status}>
        {left > 0 && round.state !== 'over' ? (
          <Countdown ms={left} reducedMotion={reducedMotion} />
        ) : (
          <Ionicons
            name={round.state === 'over' ? 'time-outline' : status.kind === 'full' || status.kind === 'failed' ? 'warning-outline' : 'locate'}
            size={24}
            color={colors.primaryText}
          />
        )}
        <StatusText raid={raid} streamerName={streamerName} />
      </View>
    </>
  );
}

function Header({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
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
      <Pressable accessibilityRole="button" accessibilityLabel="Close raid" onPress={onClose} style={styles.close}>
        <Ionicons name="close" size={24} color={colors.text} />
      </Pressable>
    </View>
  );
}

/** Read out when it changes. The countdown is beside it, not in it, so it isn't read every second. */
function StatusText({ raid: { round, status }, streamerName }: { raid: Raid; streamerName: string }) {
  let title: string;
  let detail: string | undefined;
  if (round.state === 'over') {
    title = 'Waiting for the next round';
    detail = `Raids open when ${streamerName} starts it.`;
  } else {
    switch (status.kind) {
      case 'idle':
        title = 'Tap a slot to throw.';
        break;
      case 'sending':
      case 'sent':
        title = 'Sent…';
        detail = 'Waiting for your place in line.';
        break;
      case 'queued':
        title = status.place === 1 ? 'Your cannonball is next' : `Your cannonball is ${ordinal(status.place)} in line`;
        detail = 'Watch the stream: it lands in a few seconds.';
        break;
      case 'full':
        title = 'Raid full';
        detail = '8 cannonballs are already waiting. Try again in a moment.';
        break;
      case 'cooldown':
        title = 'Not so fast';
        detail = 'One throw every 4 seconds.';
        break;
      case 'no-answer':
        title = "The game didn't answer";
        detail = 'Watch the stream, or try again.';
        break;
      case 'failed':
        title = "That didn't go through";
        detail = 'Try again.';
        break;
    }
  }
  return (
    <View style={styles.flex} accessibilityLiveRegion="polite">
      <AppText variant="bodyStrong">{title}</AppText>
      {detail ? (
        <AppText variant="caption" color="textSecondary">
          {detail}
        </AppText>
      ) : null}
    </View>
  );
}

/** Seconds until the next throw, in a ring of dots that go out. Reduced motion: only the number. */
function Countdown({ ms, reducedMotion }: { ms: number; reducedMotion: boolean }) {
  const seconds = Math.ceil(ms / 1000);
  const lit = Math.ceil((ms / (RAID_COOLDOWN_SECONDS * 1000)) * DOTS);
  return (
    <View style={styles.countdown} accessible accessibilityLabel={`Next throw in ${seconds} s`}>
      {reducedMotion
        ? null
        : Array.from({ length: DOTS }, (_, i) => {
            const { left, top } = onRing(i, DOTS, 18);
            return (
              <View key={i} testID="countdown-dot" style={[styles.dot, { left: 18 + left, top: 18 + top }, i >= lit && styles.dotOut]} />
            );
          })}
      <AppText variant="bodyStrong">{seconds}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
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
  ring: { width: RING, height: RING, alignSelf: 'center' },
  barrel: {
    position: 'absolute',
    left: RING / 2 - 60,
    top: RING / 2 - 60,
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slot: {
    position: 'absolute',
    width: SLOT,
    height: SLOT,
    borderRadius: SLOT / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotPicked: { backgroundColor: colors.primary, borderColor: colors.primary },
  slotLocked: { opacity: 0.4 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    // Room for a two-line answer, so the ring stays put when one arrives.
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
