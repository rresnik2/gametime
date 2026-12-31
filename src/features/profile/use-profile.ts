import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { followMark, onFollowSaved, withFollowsSince } from '@/features/feed/api';
import { toggleFollow as saveFollow } from '@/features/feed/follow';

import { fetchProfile, type Profile } from './api';
import { onProfileEdited } from './edit-api';

type State =
  | { status: 'loading' }
  | { status: 'ready'; profile: Profile }
  | { status: 'not-found' }
  | { status: 'error' };

/** A state and the profile key it belongs to. */
type Keyed = State & { key: string | null };

/**
 * Loads a profile by username or id, and follows or unfollows it optimistically: the button and the
 * follower count change at once and go back if the write fails (wireframe W4).
 */
export function useProfile(
  who: { username: string } | { id: string } | null,
  options: { onFollowChange?: (profileId: string, followed: boolean) => void } = {},
) {
  // Read in the follow handler, so the caller's callback never goes stale.
  const onFollowChange = useRef(options.onFollowChange);
  useEffect(() => {
    onFollowChange.current = options.onFollowChange;
  });
  const { session, loading: authLoading } = useAuth();
  const viewerId = session?.user.id;
  const key = who ? ('id' in who ? `id:${who.id}` : `u:${who.username}`) : null;
  const [keyed, setKeyed] = useState<Keyed>({ key, status: 'loading' });
  // A state for another profile (the sheet reopened for someone else, another account signed in)
  // reads as loading, so the previous person never shows for a frame under the new name.
  const state = useMemo<State>(() => (keyed.key === key ? keyed : { status: 'loading' }), [keyed, key]);
  // Only the latest request may set the state: on a slow network an older response (streamer A's,
  // after the sheet moved on to B) can arrive last.
  const latest = useRef(0);

  /** Loads the profile. `quiet` keeps what's on screen until the new data arrives (a refresh). */
  const load = useCallback(
    async ({ quiet = false }: { quiet?: boolean } = {}) => {
      const request = ++latest.current;
      if (!key || authLoading) return;
      if (!quiet) setKeyed({ key, status: 'loading' });
      try {
        const lookup = key.startsWith('id:') ? { id: key.slice(3) } : { username: key.slice(2) };
        const mark = followMark();
        const profile = await fetchProfile(lookup, viewerId);
        if (request !== latest.current) return;
        if (!profile) {
          setKeyed({ key, status: 'not-found' });
          return;
        }
        const [{ is_followed: followed }] = withFollowsSince([{ streamer_id: profile.id, is_followed: profile.isFollowed }], mark);
        setKeyed(withFollowed({ key, status: 'ready', profile }, profile.id, followed));
      } catch (error) {
        if (request !== latest.current) return;
        console.warn('Loading the profile failed', error);
        // A failed refresh leaves the profile that's on screen.
        if (!quiet) setKeyed({ key, status: 'error' });
      }
    },
    [key, viewerId, authLoading],
  );

  useEffect(() => {
    // Loading is the point of this effect; the state updates arrive after the requests.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const toggleFollow = useCallback(async () => {
    if (state.status !== 'ready' || !viewerId) return;
    const { profile } = state;
    await saveFollow(viewerId, profile.id, !profile.isFollowed, (followed) => {
      onFollowChange.current?.(profile.id, followed);
      setKeyed((s) => withFollowed(s, profile.id, followed));
    });
  }, [state, viewerId]);

  // A follow saved anywhere else (a feed card, the mini-profile) shows here too: the button and
  // the follower count.
  useEffect(() => onFollowSaved((followeeId, followed) => setKeyed((s) => withFollowed(s, followeeId, followed))), []);

  // An edit to this profile (edit profile, P2-APP-07) shows at once, and goes back if it fails.
  useEffect(
    () =>
      onProfileEdited((profileId, edit) =>
        setKeyed((s) =>
          s.status === 'ready' && s.profile.id === profileId
            ? {
                ...s,
                profile: { ...s.profile, username: edit.username, bio: edit.bio, avatarUrl: edit.avatarUrl, games: edit.games },
              }
            : s,
        ),
      ),
    [],
  );

  const reload = useCallback(() => load(), [load]);
  const refresh = useCallback(() => load({ quiet: true }), [load]);

  return { state, reload, refresh, toggleFollow, viewerId, isOwn: state.status === 'ready' && state.profile.id === viewerId };
}

/** `s` with `profileId` followed or not, its follower count moved by one if that changed. */
function withFollowed(s: Keyed, profileId: string, followed: boolean): Keyed {
  if (s.status !== 'ready' || s.profile.id !== profileId || s.profile.isFollowed === followed) return s;
  return {
    key: s.key,
    status: 'ready',
    profile: {
      ...s.profile,
      isFollowed: followed,
      followerCount: Math.max(0, s.profile.followerCount + (followed ? 1 : -1)),
    },
  };
}
