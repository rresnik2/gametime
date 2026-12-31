import { StyleSheet, View } from 'react-native';

import { radius, spacing } from '@/theme/tokens';

import { AppText } from './app-text';

export type GameChipProps = {
  name: string;
  /** The game's color from the `games` table. */
  color: string;
};

/** Rounded chip tinted with the game's color. */
export function GameChip({ name, color }: GameChipProps) {
  return (
    <View
      accessible
      accessibilityLabel={`Game: ${name}`}
      style={[styles.chip, { borderColor: color, backgroundColor: `${color}33` }]}>
      <AppText variant="caption" color="text">
        {name}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
});
