import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { setFollowing } from '@/features/feed/api';

import { fetchProfile, type Profile } from './api';

type State =
  | { status: 'loading' }
  | { status: 'ready'; profile: Profile }
  | { status: 'not-found' }
  | { status: 'error' };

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
  const [state, setState] = useState<State>({ status: 'loading' });
  const [following, setFollowingBusy] = useState(false);

  const load = useCallback(async () => {
    if (!key || authLoading) return;
    setState({ status: 'loading' });
    try {
      const lookup = key.startsWith('id:') ? { id: key.slice(3) } : { username: key.slice(2) };
      const profile = await fetchProfile(lookup, viewerId);
      setState(profile ? { status: 'ready', profile } : { status: 'not-found' });
    } catch (error) {
      console.warn('Loading the profile failed', error);
      setState({ status: 'error' });
    }
  }, [key, viewerId, authLoading]);

  useEffect(() => {
    // Loading is the point of this effect; the state updates arrive after the requests.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const toggleFollow = useCallback(async () => {
    if (state.status !== 'ready' || !viewerId || following) return;
    const { profile } = state;
    const next = !profile.isFollowed;
    const apply = (followed: boolean) => {
      onFollowChange.current?.(profile.id, followed);
      setState((s) =>
        s.status === 'ready' && s.profile.id === profile.id
          ? {
              status: 'ready',
              profile: {
                ...s.profile,
                isFollowed: followed,
                followerCount: s.profile.followerCount + (followed === s.profile.isFollowed ? 0 : followed ? 1 : -1),
              },
            }
          : s,
      );
    };
    apply(next);
    setFollowingBusy(true);
    try {
      await setFollowing(viewerId, profile.id, next);
    } catch (error) {
      console.warn('Follow failed', error);
      apply(!next);
    } finally {
      setFollowingBusy(false);
    }
  }, [state, viewerId, following]);

  return { state, reload: load, toggleFollow, viewerId, isOwn: state.status === 'ready' && state.profile.id === viewerId };
}
