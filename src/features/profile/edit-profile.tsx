import { router, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { normalizeUsername, usernameError } from '@/features/auth/validation';
import { fetchGames, type Game } from '@/features/games/api';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { fetchProfile, type ProfileGame } from './api';
import {
  bioError,
  deleteAvatar,
  gamesError,
  MAX_BIO_LENGTH,
  ProfileSaveError,
  saveProfile,
  showProfileEdit,
  uploadAvatar,
  type ProfileEdit,
} from './edit-api';
import { pickAvatar } from './pick-avatar';

const MAX_WIDTH = 640;

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; saved: ProfileEdit; games: Game[] };

/** "Discard changes?" on iOS and Android; the browser's own confirm on web. */
function confirmDiscard(): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm('Discard changes?'));
  return new Promise((resolve) =>
    Alert.alert('Discard changes?', undefined, [
      { text: 'Keep editing', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Discard', style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

const sameGames = (a: ProfileGame[], b: ProfileGame[]) =>
  a.length === b.length && a.every((g) => b.some((x) => x.id === g.id));

/**
 * Edit profile (P2-APP-07, wireframe P3): photo, username, bio and favorite games. Save shows the
 * change on every profile on screen at once and goes back once it's saved; if saving fails, the
 * profiles go back to what was saved and the message shows here, with the edits kept.
 */
export function EditProfile({ userId }: { userId: string }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [games, setGames] = useState<ProfileGame[]>([]);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [serverError, setServerError] = useState<{ field: string | null; message: string } | null>(null);
  // Set once saved, so leaving isn't asked about; the effect below then goes back.
  const [done, setDone] = useState(false);

  const loadAll = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const [profile, allGames] = await Promise.all([fetchProfile({ id: userId }, userId), fetchGames()]);
      if (!profile) throw new Error('No profile');
      const saved: ProfileEdit = {
        username: profile.username,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        games: profile.games,
      };
      setUsername(saved.username);
      setBio(saved.bio ?? '');
      setAvatarUrl(saved.avatarUrl);
      setGames(saved.games);
      setLoad({ status: 'ready', saved, games: allGames });
    } catch (error) {
      console.warn('Loading edit profile failed', error);
      setLoad({ status: 'error' });
    }
  }, [userId]);

  useEffect(() => {
    // Loading is the point of this effect; the state updates arrive after the requests.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadAll();
  }, [loadAll]);

  const saved = load.status === 'ready' ? load.saved : null;
  const edit: ProfileEdit = useMemo(
    () => ({
      username: normalizeUsername(username),
      bio: bio.trim() ? bio : null,
      avatarUrl,
      // In the order profiles list them.
      games: [...games].sort((a, b) => a.name.localeCompare(b.name)),
    }),
    [username, bio, avatarUrl, games],
  );
  const dirty =
    !!saved &&
    (edit.username !== saved.username ||
      edit.bio !== saved.bio ||
      edit.avatarUrl !== saved.avatarUrl ||
      !sameGames(edit.games, saved.games));

  const errors = {
    username: usernameError(edit.username) ?? (serverError?.field === 'username' ? serverError.message : null),
    bio: bioError(bio),
    games: gamesError(games.map((g) => g.id)),
  };

  // A photo whose save got no answer: the live profile may already point to it.
  const maybeLivePhoto = useRef<string | null>(null);
  /** A photo uploaded here but not saved: nothing will use it, so it goes. */
  const dropUnsavedPhoto = useCallback(() => {
    if (saved && avatarUrl !== saved.avatarUrl && avatarUrl !== maybeLivePhoto.current) deleteAvatar(avatarUrl, userId);
  }, [saved, avatarUrl, userId]);

  // While saving, leaving waits: the save goes back by itself, or fails and says so.
  usePreventRemove((dirty || saving) && !done, ({ repeat }) => {
    if (saving) return;
    confirmDiscard().then((discard) => {
      if (!discard) return;
      dropUnsavedPhoto();
      repeat();
    });
  });

  const back = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/profile')), []);
  useEffect(() => {
    if (done) back();
  }, [done, back]);

  async function changePhoto() {
    setMessage(null);
    let picked;
    try {
      picked = await pickAvatar();
    } catch (error) {
      console.warn('Picking a photo failed', error);
      setMessage("Couldn't open that photo. Try another.");
      return;
    }
    if (!picked) return;
    setUploading(true);
    try {
      const url = await uploadAvatar(userId, picked.jpeg);
      // The photo picked before this one, if it was never saved, is no longer needed.
      dropUnsavedPhoto();
      setAvatarUrl(url);
    } catch (error) {
      setMessage(error instanceof ProfileSaveError ? error.message : "Couldn't upload the photo. Try again.");
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    if (!saved || !dirty || saving || uploading) return;
    setShowErrors(true);
    setServerError(null);
    setMessage(null);
    if (usernameError(edit.username) || errors.bio || errors.games) return;
    setSaving(true);
    showProfileEdit(userId, edit);
    // What the database holds, kept up to date as each part is saved.
    let current = saved;
    try {
      await saveProfile(userId, saved, edit, (now) => {
        // The new photo is live, so the old one can go; from here on Discard must not delete it.
        if (now.avatarUrl !== current.avatarUrl) deleteAvatar(current.avatarUrl, userId);
        current = now;
        setLoad((l) => (l.status === 'ready' ? { ...l, saved: now } : l));
      });
    } catch (error) {
      showProfileEdit(userId, current);
      const failure =
        error instanceof ProfileSaveError ? error : new ProfileSaveError("Couldn't save your profile. Try again.");
      if (failure.maybeSaved) maybeLivePhoto.current = edit.avatarUrl;
      setServerError({ field: failure.field, message: failure.message });
      if (failure.field !== 'username') setMessage(failure.message);
      setSaving(false);
      return;
    }
    setSaving(false);
    setDone(true);
  }

  let body;
  if (load.status === 'loading') {
    body = <ActivityIndicator color={colors.primary} style={styles.center} accessibilityLabel="Loading your profile" />;
  } else if (load.status === 'error') {
    body = (
      <View style={styles.message}>
        <AppText variant="heading">Couldn&apos;t load your profile</AppText>
        <AppText color="textSecondary">Check your connection and try again.</AppText>
        <Button label="Try again" onPress={loadAll} />
      </View>
    );
  } else {
    const others = load.games.filter((g) => !games.some((x) => x.id === g.id));
    body = (
      <View style={styles.form}>
        <View style={styles.photo}>
          <View>
            <Avatar username={edit.username || saved?.username || '?'} uri={avatarUrl} size={96} />
            {uploading ? (
              <View style={styles.uploading} accessibilityLabel="Uploading photo">
                <ActivityIndicator color={colors.text} />
              </View>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={changePhoto}
            disabled={uploading || saving}
            hitSlop={spacing.sm}
            style={styles.linkButton}>
            <AppText variant="bodyStrong" color="primary">
              {uploading ? 'Uploading…' : 'Change photo'}
            </AppText>
          </Pressable>
        </View>

        <TextField
          label="Username"
          prefix="@"
          value={username}
          onChangeText={(text) => {
            setUsername(text.replace(/^@/, '').toLowerCase());
            if (serverError?.field === 'username') setServerError(null);
          }}
          autoCapitalize="none"
          maxLength={20}
          error={showErrors ? errors.username : serverError?.field === 'username' ? serverError.message : null}
          hint="3–20 characters: a–z, 0–9 and _"
        />

        <TextField
          label="Bio"
          value={bio}
          onChangeText={setBio}
          multiline
          maxLength={MAX_BIO_LENGTH}
          error={showErrors ? errors.bio : null}
          hint={`${bio.length} / ${MAX_BIO_LENGTH}`}
          style={styles.bio}
        />

        <View style={styles.section}>
          <AppText variant="heading">My games</AppText>
          <View style={styles.chips}>
            {games.map((g) => (
              <Pressable
                key={g.id}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${g.name}`}
                onPress={() => setGames((list) => list.filter((x) => x.id !== g.id))}
                style={[styles.chip, { borderColor: g.color, backgroundColor: `${g.color}33` }]}>
                <AppText variant="caption">{g.name} ✕</AppText>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: adding }}
              onPress={() => setAdding((a) => !a)}
              style={[styles.chip, styles.addChip]}>
              <AppText variant="caption">{adding ? 'Done' : '＋ Add'}</AppText>
            </Pressable>
          </View>
          {showErrors && errors.games ? (
            <AppText variant="caption" color="live">
              {errors.games}
            </AppText>
          ) : null}
          {adding ? (
            <View style={styles.chips}>
              {others.map((g) => (
                <Pressable
                  key={g.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${g.name}`}
                  onPress={() => setGames((list) => [...list, { id: g.id, name: g.name, color: g.color }])}
                  style={[styles.chip, { borderColor: g.color }]}>
                  <AppText variant="caption">{g.name}</AppText>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        {message ? (
          <AppText color="live" accessibilityLiveRegion="polite">
            {message}
          </AppText>
        ) : null}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: saving }}
          disabled={saving}
          onPress={back}
          hitSlop={spacing.sm}
          style={styles.barButton}>
          <AppText color="textSecondary">Cancel</AppText>
        </Pressable>
        <AppText variant="heading" accessibilityRole="header" style={styles.barTitle}>
          Edit profile
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saving ? 'Saving' : 'Save'}
          accessibilityState={{ disabled: !dirty || saving || uploading }}
          disabled={!dirty || saving || uploading}
          onPress={save}
          hitSlop={spacing.sm}
          style={[styles.barButton, styles.saveButton]}>
          <AppText variant="bodyStrong" color={dirty && !saving && !uploading ? 'primary' : 'textSecondary'}>
            {saving ? 'Saving…' : 'Save'}
          </AppText>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>{body}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: minTouchTarget, paddingHorizontal: spacing.md },
  barButton: { minWidth: minTouchTarget, minHeight: minTouchTarget, justifyContent: 'center' },
  barTitle: { flex: 1, textAlign: 'center' },
  saveButton: { alignItems: 'flex-end' },
  scroll: { alignItems: 'center', paddingBottom: spacing.xxxl },
  column: { width: '100%', maxWidth: MAX_WIDTH, paddingHorizontal: spacing.xl, paddingTop: spacing.md },
  form: { gap: spacing.xl },
  photo: { alignItems: 'center', gap: spacing.sm },
  uploading: {
    ...StyleSheet.absoluteFill,
    borderRadius: 48,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkButton: { minHeight: minTouchTarget, justifyContent: 'center' },
  bio: { minHeight: 72, textAlignVertical: 'top' },
  section: { gap: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    minHeight: minTouchTarget,
    justifyContent: 'center',
  },
  addChip: { borderColor: colors.border, borderStyle: 'dashed' },
  center: { marginTop: spacing.xxxl },
  message: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xxxl },
});
