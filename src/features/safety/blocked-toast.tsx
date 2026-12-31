import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { undoBlock, type SafetyUser } from './api';

export const BLOCKED_TOAST_MS = 5000;

/** Phones only: react-native-web always answers yes. */
function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let mounted = true;
    AccessibilityInfo.isScreenReaderEnabled().then((value) => {
      if (mounted) setOn(value);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return on;
}

/**
 * "Blocked nova · Undo" (hi-fi B1). It goes after 5 s, or waits to be dismissed with reduced motion
 * or a screen reader on, when 5 s can be too short to reach Undo.
 */
export function BlockedToast({ user, viewerId, onClose }: { user: SafetyUser; viewerId: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const screenReader = useScreenReader();
  const waits = reducedMotion || screenReader;
  const [undoing, setUndoing] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = failed ? `Couldn't unblock ${user.username}.` : `Blocked ${user.username}`;

  // Not while Undo is on its way: a slow request that fails must still be able to say so.
  useEffect(() => {
    if (waits || undoing) return;
    const timer = setTimeout(onClose, BLOCKED_TOAST_MS);
    return () => clearTimeout(timer);
  }, [waits, undoing, onClose]);

  // iOS has no live regions.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);

  const undo = async () => {
    setUndoing(true);
    try {
      await undoBlock(viewerId, user.id);
      onClose();
    } catch (e) {
      console.warn('Undoing a block failed', e);
      setFailed(true);
      setUndoing(false);
    }
  };

  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom: insets.bottom + ABOVE_TABS }]}>
      <View style={styles.toast}>
        <AppText style={styles.text} numberOfLines={2} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {text}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={failed ? 'Try again' : `Undo, unblock ${user.username}`}
          aria-disabled={undoing}
          disabled={undoing}
          onPress={undo}
          style={[styles.button, undoing && styles.undoing]}>
          <AppText variant="bodyStrong" color="primaryText">
            {failed ? 'Try again' : 'Undo'}
          </AppText>
        </Pressable>
        {waits ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onClose} style={styles.button}>
            <Ionicons name="close" size={20} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** Clear of the bottom tab bar. */
const ABOVE_TABS = 72;

const styles = StyleSheet.create({
  place: { position: 'absolute', left: spacing.lg, right: spacing.lg, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    width: '100%',
    maxWidth: 420,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  text: { flex: 1 },
  button: { minWidth: minTouchTarget, minHeight: minTouchTarget, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  undoing: { opacity: 0.4 },
});
