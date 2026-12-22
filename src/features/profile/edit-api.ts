import { getSupabase } from '@/lib/supabase';

import type { ProfileGame } from './api';

/** The database's `profiles.bio` check (schema v1). */
export const MAX_BIO_LENGTH = 160;
/** Edit profile keeps at least one favorite game (decision 023, question 2). */
export const MIN_EDIT_FAVORITES = 1;
/** Avatars are stored as square JPEGs this many pixels wide. */
export const AVATAR_SIZE = 512;

const AVATARS = 'avatars';
const PUBLIC_PATH = `/storage/v1/object/public/${AVATARS}/`;

export function bioError(bio: string): string | null {
  return bio.length > MAX_BIO_LENGTH ? `At most ${MAX_BIO_LENGTH} characters.` : null;
}

export function gamesError(gameIds: string[]): string | null {
  return gameIds.length < MIN_EDIT_FAVORITES ? 'Pick at least one game.' : null;
}

/** What edit profile changes, in the profile's own shape. */
export type ProfileEdit = {
  username: string;
  bio: string | null;
  avatarUrl: string | null;
  games: ProfileGame[];
};

type ProfileListener = (profileId: string, edit: ProfileEdit) => void;
const profileListeners = new Set<ProfileListener>();

/**
 * Calls `listener` when a profile edit is shown (at once, before it's saved) and again if it's
 * rolled back, so every profile on screen shows the same thing. Returns the unsubscribe.
 */
export function onProfileEdited(listener: ProfileListener): () => void {
  profileListeners.add(listener);
  return () => {
    profileListeners.delete(listener);
  };
}

export function showProfileEdit(profileId: string, edit: ProfileEdit): void {
  for (const listener of profileListeners) listener(profileId, edit);
}

/** A save that failed, with words for the person. */
export class ProfileSaveError extends Error {
  constructor(
    message: string,
    readonly field: 'username' | 'bio' | 'games' | null = null,
    /**
     * The profile row may have been saved even so: the request failed without an answer from the
     * database (a dropped connection), so the new photo may already be the live one.
     */
    readonly maybeSaved = false,
  ) {
    super(message);
    this.name = 'ProfileSaveError';
  }
}

/**
 * Saves the edit: the profile row, then the favorite games that were added or removed. The
 * database's checks have the final say (username format and uniqueness, bio length).
 *
 * These are separate requests, so one can fail after another was saved. `onSaved` is called after
 * each with what the database holds now; the caller must treat that as the saved profile, even if
 * this then throws.
 */
export async function saveProfile(
  userId: string,
  before: ProfileEdit,
  after: ProfileEdit,
  onSaved: (now: ProfileEdit) => void = () => undefined,
): Promise<void> {
  const supabase = getSupabase();
  if (before.username !== after.username || before.bio !== after.bio || before.avatarUrl !== after.avatarUrl) {
    const { error } = await supabase
      .from('profiles')
      .update({ username: after.username, bio: after.bio, avatar_url: after.avatarUrl })
      .eq('id', userId);
    if (error) {
      if (error.code === '23505') throw new ProfileSaveError('That username is taken.', 'username');
      if (error.code === '23514') throw new ProfileSaveError('Check your username and bio.', null);
      throw new ProfileSaveError("Couldn't save your profile. Check your connection and try again.", null, !error.code);
    }
    onSaved({ ...after, games: before.games });
  }

  const beforeIds = new Set(before.games.map((g) => g.id));
  const afterIds = new Set(after.games.map((g) => g.id));
  const added = [...afterIds].filter((id) => !beforeIds.has(id));
  const removed = [...beforeIds].filter((id) => !afterIds.has(id));
  // Add first: if the removal then fails, the profile still has its games.
  if (added.length > 0) {
    const { error } = await supabase
      .from('favorite_games')
      .upsert(
        added.map((gameId) => ({ user_id: userId, game_id: gameId })),
        { onConflict: 'user_id,game_id', ignoreDuplicates: true },
      );
    if (error) throw new ProfileSaveError("Couldn't save your games. Try again.", 'games');
    onSaved({ ...after, games: [...before.games, ...after.games.filter((g) => !beforeIds.has(g.id))] });
  }
  if (removed.length > 0) {
    const { error } = await supabase.from('favorite_games').delete().eq('user_id', userId).in('game_id', removed);
    if (error) throw new ProfileSaveError("Couldn't save your games. Try again.", 'games');
  }
}

/**
 * Uploads a square JPEG to `avatars/<user id>/<time>.jpg` and returns its public URL. A new name
 * each time, so no cache anywhere keeps showing the old picture under the same URL.
 */
export async function uploadAvatar(userId: string, jpeg: ArrayBuffer, now = Date.now()): Promise<string> {
  const storage = getSupabase().storage.from(AVATARS);
  const path = `${userId}/${now}.jpg`;
  const { error } = await storage.upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) {
    throw new ProfileSaveError(
      /exceed|too large|size/i.test(error.message) ? 'That photo is too big. Try another.' : "Couldn't upload the photo. Try again.",
    );
  }
  return storage.getPublicUrl(path).data.publicUrl;
}

/** The storage path of one of `userId`'s avatars, or null for any other URL. */
export function avatarPath(url: string | null, userId: string): string | null {
  if (!url) return null;
  const at = url.indexOf(PUBLIC_PATH);
  if (at < 0) return null;
  const path = decodeURIComponent(url.slice(at + PUBLIC_PATH.length).split('?')[0]);
  return path.startsWith(`${userId}/`) && !path.slice(userId.length + 1).includes('/') ? path : null;
}

/** Deletes an avatar file no profile uses any more. Best effort: a leftover file is harmless. */
export async function deleteAvatar(url: string | null, userId: string): Promise<void> {
  const path = avatarPath(url, userId);
  if (!path) return;
  const { error } = await getSupabase().storage.from(AVATARS).remove([path]);
  if (error) console.warn('Deleting an old avatar failed', error);
}
