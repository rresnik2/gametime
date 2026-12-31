import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { ActionSheet, Countdown, SheetHeader, StatusCard, StoppedContents, useNow } from '@/features/viewer-actions/action-sheet';
import { pressOnSpace } from '@/lib/press-on-space';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { OMEN_COOLDOWN_SECONDS, OMENS, type OmenKind } from './api';
import type { Omens } from './use-omens';

type Props = {
  visible: boolean;
  omens: Omens;
  omensEnabled: boolean;
  chaosEnabled: boolean;
  streamerName: string;
  reducedMotion: boolean;
  onClose: () => void;
};

export function OmenSheet({ visible, onClose, ...rest }: Props) {
  return (
    <ActionSheet visible={visible} label="Send an omen" onClose={onClose}>
      <Contents onClose={onClose} {...rest} />
    </ActionSheet>
  );
}

function Contents({ omens, omensEnabled, chaosEnabled, streamerName, reducedMotion, onClose }: Omit<Props, 'visible'>) {
  const { world, status, cooldownUntil, refused, send } = omens;
  const now = useNow();
  const [kingdom, setKingdom] = useState<string | null>(null);
  const [kind, setKind] = useState<OmenKind | null>(null);

  // OM4: nothing to pick from.
  if (!omensEnabled || refused) {
    return (
      <StoppedContents
        icon="sparkles"
        closeLabel="Close omens"
        refused={omensEnabled ? refused : null}
        off={{ title: 'Omens are off', body: `${streamerName} turned omens off for now. You can still watch and chat.` }}
        blockedTitle="You can't send omens on this stream"
        noProfile={{ title: 'Pick a username to send omens', body: "It's the name the stream shows with your omen." }}
        onClose={onClose}
      />
    );
  }

  if (!world) {
    return (
      <>
        <SheetHeader title="Send an omen" closeLabel="Close omens" onClose={onClose} />
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.primary} />
          <AppText color="textSecondary" style={styles.center}>
            Waiting for the kingdoms. This can take a few seconds.
          </AppText>
        </View>
      </>
    );
  }

  // Never more than the whole cooldown: `now` can be up to a tick behind the omen.
  const left = Math.min(OMEN_COOLDOWN_SECONDS * 1000, Math.max(0, cooldownUntil - now));
  const busy = status.kind === 'sending' || status.kind === 'sent';
  const allowed = (k: OmenKind) => world.omens.includes(k) && (k !== 'lightning' || chaosEnabled);
  const omen = OMENS.find((o) => o.kind === kind && allowed(o.kind));
  const alive = world.kingdoms.some((k) => k.name === kingdom);
  const fallen = kingdom !== null && !alive;
  const ready = alive && omen !== undefined && !world.paused && !busy && left <= 0;
  const kingdoms = world.kingdoms.length;

  const sendLabel =
    left > 0
      ? `Next omen in ${Math.ceil(left / 1000)} s`
      : busy
        ? 'Sending…'
        : !kingdom || fallen
          ? 'Pick a kingdom'
          : !omen
            ? 'Pick an omen'
            : `Send ${omen.name.toLowerCase()} to ${kingdom}`;

  return (
    <>
      <SheetHeader
        title="Send an omen"
        subtitle={`${kingdoms} ${kingdoms === 1 ? 'kingdom' : 'kingdoms'}`}
        closeLabel="Close omens"
        onClose={onClose}
      />
      <AppText variant="bodyStrong">Kingdom</AppText>
      {kingdoms === 0 ? <AppText color="textSecondary">No kingdoms yet. The world is waiting for its first people.</AppText> : null}
      {/* A world can have many kingdoms: past three rows they scroll, so Send stays in reach. */}
      <ScrollView style={styles.kingdomArea} contentContainerStyle={styles.wrap} nestedScrollEnabled accessibilityRole="radiogroup" accessibilityLabel="Kingdom">
        {world.kingdoms.map((k) => (
          <Pressable
            key={k.name}
            accessibilityRole="radio"
            accessibilityLabel={k.people ? `${k.name}, ${k.people}` : k.name}
            aria-checked={kingdom === k.name}
            onPress={() => setKingdom(k.name)}
            {...pressOnSpace(() => setKingdom(k.name))}
            style={[styles.kingdom, kingdom === k.name && styles.picked]}>
            <AppText numberOfLines={1}>{k.name}</AppText>
          </Pressable>
        ))}
      </ScrollView>
      <AppText variant="bodyStrong">Omen</AppText>
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Omen">
        {OMENS.map((o) => {
          const locked = !allowed(o.kind);
          return (
            <Pressable
              key={o.kind}
              accessibilityRole="radio"
              accessibilityLabel={`${o.name}, ${o.effect}`}
              aria-checked={omen === o}
              aria-disabled={locked}
              disabled={locked}
              onPress={() => setKind(o.kind)}
              {...pressOnSpace(() => !locked && setKind(o.kind))}
              style={[styles.omen, omen === o && styles.picked, locked && styles.locked]}>
              <Ionicons name={o.icon} size={28} color={colors.text} />
              <View style={styles.omenName}>
                <AppText variant="caption">{o.name}</AppText>
                {locked ? <Ionicons name="lock-closed" size={12} color={colors.text} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {allowed('lightning') ? null : (
        <AppText variant="caption" color="textSecondary">
          Lightning needs chaos, which {streamerName} has off.
        </AppText>
      )}
      <StatusCard
        icon={world.paused ? 'pause' : fallen || status.kind === 'refused' || status.kind === 'failed' ? 'warning-outline' : 'sparkles'}
        {...statusText()}
        // The Send button says the time left.
        countdown={
          left > 0 ? <Countdown ms={left} totalSeconds={OMEN_COOLDOWN_SECONDS} reducedMotion={reducedMotion} /> : undefined
        }
      />
      <Button label={sendLabel} disabled={!ready} onPress={() => omen && kingdom && send({ omen, kingdom })} />
    </>
  );

  function statusText(): { title: string; detail?: string } {
    if (status.kind === 'sending' || status.kind === 'sent') return { title: 'Sending…' };
    if (left <= 0) {
      if (world?.paused) return { title: 'The world is paused', detail: `You can send omens when ${streamerName} starts it again.` };
      if (fallen) return { title: 'That kingdom has fallen', detail: 'Pick another.' };
    }
    switch (status.kind) {
      case 'queued': {
        const { omen: sent, kingdom: to } = status.target;
        return { title: `${sent.name} sent`, detail: `It reaches ${to} on the stream in a few seconds.` };
      }
      case 'refused':
        return { title: 'The gods are busy', detail: 'Try again soon.' };
      case 'cooldown':
        return { title: 'Not so fast', detail: 'One omen every 5 seconds.' };
      case 'no-answer':
        return { title: "The game didn't answer", detail: 'Watch the stream, or try again.' };
      case 'failed':
        return { title: "That didn't go through", detail: 'Try again.' };
      default:
        return omen ? { title: omen.name, detail: omen.effect } : { title: 'Pick a kingdom and an omen.' };
    }
  }
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  loading: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl },
  // Three rows of kingdoms and a bit of the next, to show there are more.
  kingdomArea: { flexGrow: 0, maxHeight: 3 * (minTouchTarget + spacing.sm) + 20 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  kingdom: {
    maxWidth: '100%',
    minHeight: minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  omen: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 76,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  omenName: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  picked: { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill },
  locked: { opacity: 0.4 },
});
