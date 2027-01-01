import { createContext, useContext } from 'react';
import { StyleSheet } from 'react-native';

import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

const styles = StyleSheet.create({
  rail: { minWidth: minTouchTarget, minHeight: minTouchTarget, alignItems: 'center', justifyContent: 'center', gap: spacing.xxs },
  row: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
  },
});

const LOOKS = {
  /** Over the video: the icon with its label under it. */
  rail: { button: styles.rail, iconSize: 28, label: 'caption' },
  /** Under the video on desktop (hi-fi X1): pills. */
  row: { button: styles.row, iconSize: 20, label: 'bodyStrong' },
} as const;

const ActionPlacement = createContext<keyof typeof LOOKS>('rail');

/** Says where a stream card's actions are, so each feature's own button fits in. */
export const ActionPlacementProvider = ActionPlacement.Provider;

export const useActionStyle = () => LOOKS[useContext(ActionPlacement)];
