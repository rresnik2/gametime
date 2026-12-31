import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ActionSheet, Countdown, onRing, SheetHeader, StatusCard, StoppedContents, useNow } from '@/features/viewer-actions/action-sheet';
import { colors, minTouchTarget } from '@/theme/tokens';

import { RAID_COOLDOWN_SECONDS, RAID_SLOTS } from './api';
import type { Raid } from './use-raid';

/** From the middle of the ring to the middle of a slot: 44 pt slots with a gap between them. */
const RING_RADIUS = 104;
const SLOT = minTouchTarget;
const RING = (RING_RADIUS + SLOT / 2) * 2;

type Props = {
  visible: boolean;
  raid: Raid;
  raidsEnabled: boolean;
  streamerName: string;
  reducedMotion: boolean;
  onClose: () => void;
};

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
  return (
    <ActionSheet visible={visible} label="Raid" onClose={onClose}>
      <Contents onClose={onClose} {...rest} />
    </ActionSheet>
  );
}

function Contents({ raid, raidsEnabled, streamerName, reducedMotion, onClose }: Omit<Props, 'visible'>) {
  const { round, status, cooldownUntil, refused, throwFrom } = raid;
  const now = useNow();

  // RD6: nothing to pick from.
  if (!raidsEnabled || refused) {
    return (
      <StoppedContents
        icon="locate"
        closeLabel="Close raid"
        refused={raidsEnabled ? refused : null}
        off={{ title: 'Raids are off', body: `${streamerName} turned raids off for now. You can still watch and chat.` }}
        blockedTitle="You can't raid this stream"
        noProfile={{ title: 'Pick a username to raid', body: "It's the name on your cannonball." }}
        onClose={onClose}
      />
    );
  }

  // Never more than the whole cooldown: `now` can be up to a tick behind the throw.
  const left = Math.min(RAID_COOLDOWN_SECONDS * 1000, Math.max(0, cooldownUntil - now));
  const busy = status.kind === 'sending' || status.kind === 'sent';
  const locked = round.state === 'over' || busy || left > 0;
  const picked = 'target' in status ? status.target : undefined;
  const subtitle =
    round.state === 'playing'
      ? `Round ${round.round} · ${clock(round.endsAt - now)} left`
      : round.state === 'over' && round.round !== undefined
        ? `Round ${round.round} over`
        : undefined;

  return (
    <>
      <SheetHeader title="Raid" subtitle={subtitle} closeLabel="Close raid" onClose={onClose} />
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
      <StatusCard
        icon={round.state === 'over' ? 'time-outline' : status.kind === 'full' || status.kind === 'failed' ? 'warning-outline' : 'locate'}
        {...statusText(raid, streamerName)}
        countdown={
          left > 0 && round.state !== 'over' ? (
            <Countdown ms={left} totalSeconds={RAID_COOLDOWN_SECONDS} label="Next throw" reducedMotion={reducedMotion} />
          ) : undefined
        }
      />
    </>
  );
}

function statusText({ round, status }: Raid, streamerName: string): { title: string; detail?: string } {
  if (round.state === 'over') return { title: 'Waiting for the next round', detail: `Raids open when ${streamerName} starts it.` };
  switch (status.kind) {
    case 'idle':
      return { title: 'Tap a slot to throw.' };
    case 'sending':
    case 'sent':
      return { title: 'Sent…', detail: 'Waiting for your place in line.' };
    case 'queued':
      return {
        title: status.place === 1 ? 'Your cannonball is next' : `Your cannonball is ${ordinal(status.place)} in line`,
        detail: 'Watch the stream: it lands in a few seconds.',
      };
    case 'full':
      return { title: 'Raid full', detail: '8 cannonballs are already waiting. Try again in a moment.' };
    case 'cooldown':
      return { title: 'Not so fast', detail: 'One throw every 4 seconds.' };
    case 'no-answer':
      return { title: "The game didn't answer", detail: 'Watch the stream, or try again.' };
    case 'failed':
      return { title: "That didn't go through", detail: 'Try again.' };
  }
}

const styles = StyleSheet.create({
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
  slotPicked: { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill },
  slotLocked: { opacity: 0.4 },
});
