import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { useAuth } from '@/features/auth/session';
import { colors, minTouchTarget, spacing } from '@/theme/tokens';

import { RaidSheet } from './raid-sheet';
import { useRaid } from './use-raid';

/**
 * The rail's Raid button and its sheet (P3-APP-15, hi-fi RD1 to RD6), for the stream on screen.
 * Shows nothing on streams that aren't Ringward's, or while the streamer has raids off.
 */
export function RaidControl({ streamId, streamerName, reducedMotion }: { streamId: string; streamerName: string; reducedMotion: boolean }) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const signUp = useCallback(() => {
    setOpen(false);
    router.push('/auth/sign-up');
  }, []);
  const raid = useRaid(streamId, session?.user.id, signUp);

  const label =
    raid.round.state === 'playing' ? 'Raid Ringward, round on' : raid.round.state === 'over' ? 'Raid, next round soon' : 'Raid Ringward';
  return (
    <>
      {raid.raidsEnabled ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Throws a cannonball into the game"
          onPress={() => (session ? setOpen(true) : signUp())}
          style={styles.button}>
          <View style={styles.bubble}>
            <Ionicons name="locate" size={26} color={colors.text} />
          </View>
          <AppText variant="caption">Raid</AppText>
        </Pressable>
      ) : null}
      {/* Stays open when raids go off under it, to say so. */}
      <RaidSheet visible={open && !!session} raid={raid} streamerName={streamerName} reducedMotion={reducedMotion} onClose={close} />
    </>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: minTouchTarget, minHeight: minTouchTarget, alignItems: 'center', justifyContent: 'center', gap: spacing.xxs },
  bubble: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
});
