import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { lastLiveLabel, type FeedItem } from './feed-list';
import type { UsuallyLiveRow } from './usually-live';

/**
 * Cold-start pieces (P2-APP-08, wireframes C0–C2, decision 023): "Usually live" streamers and
 * the Go Live call to action, instead of a blank feed or a loop.
 */

export function UsuallyLive({
  rows,
  onFollow,
}: {
  rows: UsuallyLiveRow[];
  onFollow: (row: UsuallyLiveRow) => void;
}) {
  if (rows.length === 0) return null;
  const now = new Date();
  return (
    <View style={styles.section}>
      <AppText variant="heading" accessibilityRole="header">
        Usually live
      </AppText>
      {rows.map((row) => (
        <View key={row.streamer_id} style={styles.row}>
          <Avatar username={row.streamer_username} uri={row.streamer_avatar_url} size={36} />
          <View style={styles.flex}>
            <AppText variant="bodyStrong" numberOfLines={1}>
              {row.streamer_username}
            </AppText>
            <AppText variant="caption" color="textSecondary" numberOfLines={1}>
              {lastLiveLabel(row.last_live_at, now)} · {row.game_name}
            </AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={row.is_followed ? `Following ${row.streamer_username}` : `Follow ${row.streamer_username}`}
            accessibilityState={{ selected: row.is_followed }}
            onPress={() => onFollow(row)}
            style={[styles.followPill, row.is_followed && styles.followingPill]}>
            <AppText variant="caption">{row.is_followed ? 'Following' : 'Follow'}</AppText>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

export function GoLiveCard({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.goLive}>
      <AppText variant="heading">{title}</AppText>
      <AppText color="textSecondary">{body}</AppText>
      <Button label="Go live" variant="live" onPress={() => router.navigate('/go-live')} />
    </View>
  );
}

/** C0: nobody is live. */
export function NobodyLive({
  rows,
  onFollow,
  topInset,
}: {
  rows: UsuallyLiveRow[];
  onFollow: (row: UsuallyLiveRow) => void;
  topInset: number;
}) {
  return (
    <View style={[styles.page, { paddingTop: topInset }]}>
      <AppText variant="title" accessibilityRole="header">
        Nobody&apos;s live right now
      </AppText>
      {rows.length > 0 ? <AppText color="textSecondary">Most streams start in the evening.</AppText> : null}
      <UsuallyLive rows={rows} onFollow={onFollow} />
      <GoLiveCard title="Be the first one live" body="Your stream goes to the top of everyone's feed." />
    </View>
  );
}

/** C2: the end of a short feed (1–2 live), instead of looping back to the start. */
export function EndCard({
  height,
  live,
  rows,
  onFollow,
  onJump,
  topInset,
}: {
  height: number;
  live: FeedItem[];
  rows: UsuallyLiveRow[];
  onFollow: (row: UsuallyLiveRow) => void;
  onJump: (index: number) => void;
  topInset: number;
}) {
  return (
    // minHeight: on web, the page's `flex: 1` overrides a height, and the card was too short to scroll to.
    <View testID="end-card" style={[styles.page, { minHeight: height, paddingTop: topInset }]}>
      <AppText variant="title" accessibilityRole="header">
        You&apos;ve seen everyone live
      </AppText>
      <AppText color="textSecondary">
        {live.length === 1 ? '1 stream live right now' : `${live.length} streams live right now`}
      </AppText>
      <View style={styles.section}>
        {live.map((item, index) => (
          <Pressable
            key={item.stream_id}
            accessibilityRole="button"
            accessibilityLabel={`Watch ${item.streamer_username}, ${item.game_name}`}
            onPress={() => onJump(index)}
            style={styles.liveRow}>
            <View style={styles.liveTag}>
              <AppText variant="stat">LIVE</AppText>
            </View>
            <AppText numberOfLines={1} style={styles.flex}>
              {item.streamer_username} · {item.game_name}
            </AppText>
          </Pressable>
        ))}
      </View>
      <UsuallyLive rows={rows} onFollow={onFollow} />
      <GoLiveCard title="Go live and fill the feed" body="Your stream goes to the top of everyone's feed." />
      <Pressable accessibilityRole="button" onPress={() => onJump(0)} style={styles.back}>
        <AppText variant="bodyStrong" color="primary">
          ↑ Back to the first stream
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
    gap: spacing.lg,
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  section: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  followPill: {
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    justifyContent: 'center',
  },
  followingPill: { backgroundColor: colors.surfaceRaised },
  goLive: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  liveTag: { backgroundColor: colors.live, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm },
  back: { minHeight: minTouchTarget, justifyContent: 'center', alignSelf: 'center' },
});
