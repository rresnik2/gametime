import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import type { Game } from '@/features/games/api';
import { pressOnSpace } from '@/lib/press-on-space';
import { colors, radius, spacing } from '@/theme/tokens';

type Props = { game: Game; selected: boolean; size: number; onPress: () => void };

/** O2's game tile: the game's color (or cover art), a check when picked. */
export function GameTile({ game, selected, size, onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={selected}
      accessibilityLabel={game.is_original ? `${game.name}, made for GameTime` : game.name}
      onPress={onPress}
      {...pressOnSpace(onPress)}
      style={({ pressed }) => [
        styles.tile,
        { width: size, height: size, backgroundColor: `${game.color}33`, borderColor: selected ? colors.primary : `${game.color}66` },
        selected && styles.selected,
        pressed && styles.pressed,
      ]}>
      {game.cover_art_url ? (
        <Image source={{ uri: game.cover_art_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : null}
      {game.is_original ? (
        <View style={[styles.tag, !!game.cover_art_url && styles.onArt]}>
          <AppText variant="caption" color="mint">
            Made for GameTime
          </AppText>
        </View>
      ) : null}
      <AppText variant="bodyStrong" numberOfLines={2} style={[styles.name, !!game.cover_art_url && styles.onArt]}>
        {game.name}
      </AppText>
      {selected ? (
        <View style={styles.check}>
          <Ionicons name="checkmark" size={16} color={colors.text} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: radius.md,
    borderWidth: 2,
    padding: spacing.sm,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  selected: { borderWidth: 3 },
  pressed: { opacity: 0.8 },
  name: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 },
  // Leaves room for the check badge on the right.
  tag: { position: 'absolute', top: spacing.sm, left: spacing.sm, right: spacing.sm + 24 },
  // Cover art can be any color, so the text brings its own background.
  onArt: { alignSelf: 'flex-start', paddingHorizontal: spacing.xs, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.scrim },
  check: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primaryFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
