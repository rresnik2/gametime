import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { askToSignUp } from '@/features/auth/sign-up-prompt';
import { followAfterSignUp } from '@/features/feed/follow';
import { onBlockChange } from '@/features/safety/api';
import { useSafety } from '@/features/safety/safety-provider';
import { colors, minTouchTarget, spacing } from '@/theme/tokens';

import { ProfileGames, ProfileHeader, RecentStreams, watchLive } from './profile-parts';
import { useProfile } from './use-profile';

const MAX_WIDTH = 640;

type Props = {
  who: { username: string } | { id: string };
  /** Shows a back button (another user's profile, P2). */
  showBack?: boolean;
  /**
   * Shown under the profile whatever its state, loading and errors included: the Profile tab's
   * Log out and terms, which must never depend on the profile loading.
   */
  footer?: ReactNode;
};

/** P1 (your own profile) and P2 (someone else's), from one loader. */
export function FullProfile({ who, showBack = false, footer }: Props) {
  const { state, reload, refresh, toggleFollow, viewerId, isOwn } = useProfile(who);

  // Coming back to the screen (another tab, or back from a stream) refreshes the counts and the
  // LIVE badge without a spinner.
  const focused = useIsFocused();
  const wasFocused = useRef(focused);
  useEffect(() => {
    if (focused && !wasFocused.current) refresh();
    wasFocused.current = focused;
  }, [focused, refresh]);

  // Blocked or unblocked from the ⋯ menu here or in Settings: show the new state.
  const shownId = state.status === 'ready' ? state.profile.id : null;
  useEffect(
    () =>
      onBlockChange((userId) => {
        if (userId === shownId) refresh();
      }),
    [shownId, refresh],
  );
  const safety = useSafety();
  let barAction: ReactNode = null;

  let content: ReactNode;
  let title = 'Profile';
  if (state.status === 'loading') {
    content = <ActivityIndicator color={colors.primary} style={styles.center} accessibilityLabel="Loading profile" />;
  } else if (state.status === 'error') {
    content = (
      <View style={styles.message}>
        <AppText variant="heading">Couldn&apos;t load this profile</AppText>
        <AppText color="textSecondary">Check your connection and try again.</AppText>
        <Button label="Try again" onPress={reload} />
      </View>
    );
  } else if (state.status === 'not-found') {
    content = (
      <View style={styles.message}>
        <AppText variant="heading">No one here</AppText>
        <AppText color="textSecondary">This account doesn&apos;t exist, or it was deleted.</AppText>
      </View>
    );
  } else {
    const { profile } = state;
    // Someone who blocked the viewer shows nothing of theirs, not even the name in the bar.
    if (!profile.blockedViewer) title = `@${profile.username}`;
    if (profile.blockedViewer) {
      // They blocked the viewer: show nothing of theirs (decision 005's blocking rules).
      content = (
        <View style={styles.message}>
          <AppText variant="heading">This profile isn&apos;t available</AppText>
        </View>
      );
    } else if (profile.blockedByViewer) {
      // Wireframe P2: avatar and name only. Unblocking is in Settings → Blocked accounts (P3-APP-11).
      content = (
        <View style={styles.message}>
          <Avatar username={profile.username} uri={profile.avatarUrl} size={72} />
          <AppText variant="title">{profile.username}</AppText>
          <AppText color="textSecondary">You blocked @{profile.username}. Their streams don&apos;t appear in your feed.</AppText>
          {viewerId ? (
            <Button label="Blocked accounts" variant="secondary" onPress={() => router.push('/settings/blocked')} />
          ) : null}
        </View>
      );
    } else {
      const live = profile.live;
      // Report or block someone else (P3-APP-11); signed-out viewers are asked to sign up.
      if (!isOwn) {
        const user = { id: profile.id, username: profile.username };
        barAction = (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More"
            accessibilityHint={`Report or block ${profile.username}`}
            onPress={() => safety.openActions({ type: 'user', user })}
            hitSlop={spacing.sm}
            style={styles.barButton}>
            <Ionicons name="ellipsis-horizontal" size={24} color={colors.text} />
          </Pressable>
        );
      }
      content = (
        <View style={styles.body}>
          <ProfileHeader profile={profile} />
          {isOwn ? (
            <Button label="Edit profile" variant="secondary" onPress={() => router.push('/profile/edit')} />
          ) : (
            <View style={styles.actions}>
              {live ? (
                <Button label="Watch live" variant="live" style={styles.action} onPress={() => watchLive(live.id)} />
              ) : null}
              <Button
                label={profile.isFollowed ? 'Following' : 'Follow'}
                variant={profile.isFollowed ? 'secondary' : 'primary'}
                accessibilityState={{ selected: profile.isFollowed }}
                style={styles.action}
                onPress={() =>
                  viewerId
                    ? toggleFollow()
                    : askToSignUp({ title: `Sign up to follow ${profile.username}`, run: (id) => followAfterSignUp(id, profile.id) })
                }
              />
            </View>
          )}
          <ProfileGames title={isOwn ? 'My games' : 'Plays'} games={profile.games} />
          <RecentStreams
            streams={profile.recent}
            emptyText={isOwn ? "You haven't gone live yet." : `${profile.username} hasn't gone live yet.`}
          />
        </View>
      );
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.bar}>
        {showBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            hitSlop={spacing.sm}
            style={styles.barButton}>
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </Pressable>
        ) : null}
        <AppText variant="heading" numberOfLines={1} style={styles.barTitle}>
          {title}
        </AppText>
        {isOwn && viewerId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => router.push('/settings')}
            hitSlop={spacing.sm}
            style={styles.barButton}>
            <Ionicons name="settings-outline" size={24} color={colors.text} />
          </Pressable>
        ) : (
          barAction
        )}
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.column}>
          {content}
          {footer}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  barButton: { minWidth: minTouchTarget, minHeight: minTouchTarget, justifyContent: 'center' },
  barTitle: { flex: 1, paddingHorizontal: spacing.sm },
  scroll: { alignItems: 'center', paddingBottom: spacing.xxxl },
  column: { width: '100%', maxWidth: MAX_WIDTH, paddingHorizontal: spacing.xl, paddingTop: spacing.md },
  body: { gap: spacing.xl },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
  center: { marginTop: spacing.xxxl },
  message: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xxxl },
});
