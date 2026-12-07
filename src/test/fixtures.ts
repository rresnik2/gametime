import type { FeedItem } from '@/features/feed/feed-list';
import type { UsuallyLiveRow } from '@/features/feed/usually-live';

/** A `get_feed` row (P2-DATA-02). Override what the test is about. */
export function feedRow(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    stream_id: 'stream-1',
    streamer_id: 'streamer-1',
    streamer_username: 'pixelpilot',
    streamer_avatar_url: '',
    title: 'Ringward speedruns',
    game_id: 'game-1',
    game_name: 'Ringward',
    game_color: '#7C5CFF',
    orientation: 'portrait',
    playback_id: 'playback-1',
    playback_url: 'https://example.test/stream-1.m3u8',
    viewer_count: 1243,
    started_at: '2026-12-06T18:00:00Z',
    is_followed: false,
    score: 1,
    next_cursor: 'cursor-1',
    ...overrides,
  };
}

/** A `get_usually_live` row (P2-DATA-05). */
export function usuallyLiveRow(overrides: Partial<UsuallyLiveRow> = {}): UsuallyLiveRow {
  return {
    streamer_id: 'streamer-9',
    streamer_username: 'nightowl',
    streamer_avatar_url: '',
    game_id: 'game-1',
    game_name: 'Ringward',
    game_color: '#7C5CFF',
    is_followed: false,
    last_live_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

/**
 * A birth date (`YYYY-MM-DD`) for someone `years` old today, a month past their birthday, so the
 * age is the same in every time zone and on every day the test runs.
 */
export function birthDateForAge(years: number): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}
