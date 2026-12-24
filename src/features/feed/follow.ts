import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { setFollowing } from './api';

/** Follows being saved right now, as `follower:followee`. Shared by every screen. */
const pending = new Set<string>();

/** A light tap on iOS and Android when the viewer follows or unfollows (P3-APP-07); nothing on web. */
export function followHaptic(): void {
  if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/**
 * Follows or unfollows optimistically, the same way on a feed card, the mini-profile and a profile
 * page: `apply(next)` and a haptic at once, then the write, then `apply(!next)` if it fails.
 *
 * While a write for this pair is in flight, another tap (a double tap, or the feed card and the
 * mini-profile both pressed) is ignored, so an insert and a delete never race and the button can't
 * end up showing the opposite of what was saved. Resolves to false when the tap was ignored.
 */
export async function toggleFollow(
  followerId: string,
  followeeId: string,
  next: boolean,
  apply: (followed: boolean) => void,
): Promise<boolean> {
  const key = `${followerId}:${followeeId}`;
  if (pending.has(key)) return false;
  pending.add(key);
  apply(next);
  followHaptic();
  try {
    await setFollowing(followerId, followeeId, next);
  } catch (error) {
    console.warn('Follow failed', error);
    apply(!next);
  } finally {
    pending.delete(key);
  }
  return true;
}
