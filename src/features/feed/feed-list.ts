import type { Database } from '@/lib/database.types';

export type FeedMode = 'for_you' | 'following';

export type FeedRow = Database['public']['Functions']['get_feed']['Returns'][number];

/** A feed row plus what the app learns while it's on screen. */
export type FeedItem = FeedRow & {
  /** The stream ended while it was in the list (P2-VID-03). */
  ended?: boolean;
};

/**
 * Appends a page, dropping streams already in the list. `get_feed` pages by score, and scores
 * move with viewer counts, so a stream can rarely come back on a later page.
 */
export function appendPage(items: FeedItem[], page: FeedRow[]): FeedItem[] {
  const seen = new Set(items.map((i) => i.stream_id));
  return [...items, ...page.filter((row) => !seen.has(row.stream_id))];
}

/** Applies a `streams` row change from Realtime: ended streams are marked, counts updated. */
export function applyStreamUpdate(
  items: FeedItem[],
  update: { id: string; status: string; viewer_count?: number },
): FeedItem[] {
  let changed = false;
  const next = items.map((item) => {
    if (item.stream_id !== update.id) return item;
    changed = true;
    return {
      ...item,
      ended: item.ended || update.status !== 'live',
      viewer_count: update.viewer_count ?? item.viewer_count,
    };
  });
  return changed ? next : items;
}

/** Ended streams drop out of the list, except the one on screen (it shows "Stream ended"). */
export function dropEnded(items: FeedItem[], onScreenId: string | undefined): FeedItem[] {
  const next = items.filter((i) => !i.ended || i.stream_id === onScreenId);
  return next.length === items.length ? items : next;
}

/** True when the landscape layout applies: the video's real ratio wins over the streamer's pick. */
export function isLandscape(orientation: string, videoAspectRatio: number | undefined): boolean {
  if (videoAspectRatio !== undefined) return videoAspectRatio > 1;
  return orientation !== 'portrait';
}

/** "Live 2 h ago", "Live yesterday", "Live 3 days ago". */
export function lastLiveLabel(lastLiveAt: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(lastLiveAt).getTime()) / 60000));
  if (minutes < 60) return `Live ${Math.max(1, minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Live ${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'Live yesterday' : `Live ${days} days ago`;
}
