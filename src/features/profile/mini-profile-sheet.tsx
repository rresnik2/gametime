import { router } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Modal, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { askToSignUp } from '@/features/auth/sign-up-prompt';
import { followAfterSignUp } from '@/features/feed/follow';
import { useAfterDismiss } from '@/hooks/use-after-dismiss';
import { colors, radius, spacing } from '@/theme/tokens';

import { ProfileGames, ProfileHeader } from './profile-parts';
import { useProfile } from './use-profile';

type Props = {
  /** The streamer to show; null closes the sheet. */
  streamerId: string | null;
  /** The stream it's open over: signing up to follow comes back to it. */
  streamId?: string;
  onClose: () => void;
  /** Keeps the feed card's Follow button in step with the sheet's. */
  onFollowChange: (streamerId: string, followed: boolean) => void;
};

/**
 * Wireframe W4: a half-height sheet over the feed. The stream keeps playing above it; swipe down,
 * tap outside or press back to close. Follow updates at once; View profile opens P2.
 */
export function MiniProfileSheet({ streamerId, streamId, onClose, onFollowChange }: Props) {
  const insets = useSafeAreaInsets();
  const { onDismiss, afterDismiss } = useAfterDismiss();
  // Follow changes made here (and a rollback after a failed write) reach the feed card too.
  const { state, reload, toggleFollow, viewerId, isOwn } = useProfile(streamerId ? { id: streamerId } : null, {
    onFollowChange,
  });

  // Swipe down on the sheet to close it. `onClose` should be stable (useCallback). The capture
  // phase lets the sheet take a downward drag even when it starts on a button or the avatar, which
  // would otherwise keep the touch.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 60 || g.vy > 0.8) onClose();
        },
      }),
    [onClose],
  );

  const profile = state.status === 'ready' ? state.profile : null;
  const hidden = profile && (profile.blockedByViewer || profile.blockedViewer);

  return (
    <Modal visible={!!streamerId} transparent animationType="slide" onRequestClose={onClose} onDismiss={onDismiss} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close profile" accessibilityRole="button" />
      <View
        style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}
        accessibilityViewIsModal
        {...pan.panHandlers}>
        <View style={styles.handle} />
        {state.status === 'loading' ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} accessibilityLabel="Loading profile" />
        ) : state.status === 'error' || state.status === 'not-found' ? (
          <View style={styles.body}>
            <AppText color="textSecondary">Couldn&apos;t load this profile.</AppText>
            {state.status === 'error' ? <Button label="Try again" variant="secondary" onPress={reload} /> : null}
          </View>
        ) : profile && !hidden ? (
          <View style={styles.body}>
            <ProfileHeader profile={profile} showStreamCount={false} avatarSize={56} />
            <ProfileGames title="Plays" games={profile.games} />
            <View style={styles.actions}>
              {isOwn ? null : (
                <Button
                  label={profile.isFollowed ? 'Following' : 'Follow'}
                  variant={profile.isFollowed ? 'secondary' : 'primary'}
                  accessibilityState={{ selected: profile.isFollowed }}
                  style={styles.action}
                  onPress={() => {
                    if (viewerId) {
                      toggleFollow();
                      return;
                    }
                    onClose();
                    afterDismiss(() =>
                      askToSignUp({
                        title: `Sign up to follow ${profile.username}`,
                        streamId,
                        run: (id) => followAfterSignUp(id, profile.id),
                      }),
                    );
                  }}
                />
              )}
              <Button
                label="View profile"
                variant="secondary"
                style={styles.action}
                onPress={() => {
                  onClose();
                  router.push(isOwn ? '/profile' : { pathname: '/u/[username]', params: { username: profile.username } });
                }}
              />
            </View>
          </View>
        ) : (
          <View style={styles.body}>
            <AppText color="textSecondary">This profile isn&apos;t available.</AppText>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  sheet: {
    minHeight: '45%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.lg },
  loading: { marginTop: spacing.xxl },
  body: { gap: spacing.lg },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
});
