import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useAuth } from '@/features/auth/session';
import { getLocalFavorites } from '@/features/favorites/store';
import { fetchGames, type Game } from '@/features/games/api';
import { pressOnSpace } from '@/lib/press-on-space';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import {
  createStream,
  fetchActiveStream,
  fetchFavoriteGameIds,
  titleError,
  TITLE_MAX,
  type ActiveStream,
  type StreamOrientation,
} from './api';
import { StreamDashboard } from './live-dashboard';

const MAX_WIDTH = 560;

export const ORIENTATIONS: { value: StreamOrientation; label: string; detail: string }[] = [
  { value: 'landscape', label: 'Landscape', detail: 'PC, console, browser' },
  { value: 'portrait', label: 'Portrait', detail: 'Phone' },
];

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; games: Game[]; favorites: string[]; active: ActiveStream | null };

/**
 * Go Live setup (P3-APP-01, wireframe G1): name the stream, pick one game and the orientation, and
 * create it as `pending`. A user who already has a pending or live stream gets that one back.
 * Shown inside `GoLiveGate`, so the user is signed in and 16+.
 */
export function StreamSetup() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const { game: gameParam } = useLocalSearchParams<{ game?: string }>();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [stream, setStream] = useState<{ stream: ActiveStream; resumed: boolean } | null>(null);
  /** The game just streamed: "Go live again" starts with it picked (mockup G5). */
  const [lastGameId, setLastGameId] = useState<string>();

  const reload = useCallback(() => {
    setLoad({ status: 'loading' });
    Promise.all([
      fetchGames(),
      fetchFavoriteGameIds(userId).catch(() => [] as string[]),
      getLocalFavorites().catch(() => [] as string[]),
      fetchActiveStream(userId),
    ])
      .then(([games, account, device, active]) =>
        setLoad({ status: 'ready', games, favorites: [...new Set([...account, ...device])], active }),
      )
      .catch((error) => {
        console.warn('Loading Go Live failed', error);
        setLoad({ status: 'error' });
      });
  }, [userId]);

  useEffect(() => {
    // Fetching is the point of this effect; the state updates arrive after the requests.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
  }, [reload]);

  if (load.status === 'loading') {
    return (
      <Centered>
        <ActivityIndicator color={colors.text} accessibilityLabel="Loading" />
      </Centered>
    );
  }
  if (load.status === 'error') {
    return (
      <Centered>
        <AppText variant="title" accessibilityRole="header">
          Couldn&apos;t load Go Live
        </AppText>
        <AppText color="textSecondary">Check your connection and try again.</AppText>
        <Button label="Try again" onPress={reload} />
      </Centered>
    );
  }

  const current = stream ?? (load.active ? { stream: load.active, resumed: true } : null);
  if (current) {
    return (
      <StreamDashboard
        key={current.stream.id}
        initial={current.stream}
        resumed={current.resumed}
        onGoLiveAgain={() => {
          setLastGameId(current.stream.gameId);
          setStream(null);
          reload();
        }}
        onDone={() => {
          // Own profile, where the stream is now under Recent streams; this tab goes back to setup.
          setLastGameId(undefined);
          setStream(null);
          reload();
          router.navigate('/profile');
        }}
      />
    );
  }

  const preselected = lastGameId ?? gameParam;
  return (
    <SetupForm
      userId={userId}
      games={load.games}
      favorites={load.favorites}
      initialGameId={load.games.some((g) => g.id === preselected) ? preselected : undefined}
      onCreated={setStream}
    />
  );
}

function SetupForm({
  userId,
  games,
  favorites,
  initialGameId,
  onCreated,
}: {
  userId: string;
  games: Game[];
  favorites: string[];
  initialGameId?: string;
  onCreated: (result: { stream: ActiveStream; resumed: boolean }) => void;
}) {
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [gameId, setGameId] = useState<string | undefined>(initialGameId);
  const [query, setQuery] = useState('');
  const [orientation, setOrientation] = useState<StreamOrientation>('landscape');
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  // "Go live with <game>" (the game page, P3-APP-09) can come while this form is already open in its
  // tab. The param is cleared once used, so asking for the same game again works too.
  const { game: asked } = useLocalSearchParams<{ game?: string }>();
  useEffect(() => {
    if (!asked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (games.some((g) => g.id === asked)) setGameId(asked);
    router.setParams({ game: undefined });
  }, [asked, games]);

  // Favorites first (account and device picks), then the rest in the list's own order.
  const ordered = useMemo(() => {
    const fav = new Set(favorites);
    return [...games.filter((g) => fav.has(g.id)), ...games.filter((g) => !fav.has(g.id))];
  }, [games, favorites]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? ordered.filter((g) => g.name.toLowerCase().includes(q)) : ordered;
  }, [ordered, query]);

  const error = titleError(title);
  const ready = !error && !!gameId && !saving;

  async function submit() {
    if (!gameId || error) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      onCreated(await createStream({ userId, title, gameId, orientation }));
    } catch (e) {
      console.warn('Creating the stream failed', e);
      setSaveFailed(true);
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <AppText variant="display" accessibilityRole="header">
            Go live
          </AppText>
          {Platform.OS !== 'web' ? (
            <AppText color="textSecondary">
              You&apos;ll stream from OBS on a computer. You can set up here or at gametime-gold.vercel.app/go-live.
            </AppText>
          ) : null}

          <TextField
            label="Stream title"
            value={title}
            onChangeText={setTitle}
            onBlur={() => setTitleTouched(true)}
            placeholder="Ranked grind to diamond"
            maxLength={TITLE_MAX}
            error={titleTouched ? error : null}
            hint={`${title.trim().length} / ${TITLE_MAX}`}
          />

          <View style={styles.section}>
            <AppText variant="heading" accessibilityRole="header">Game</AppText>
            <TextField label="Search games" value={query} onChangeText={setQuery} placeholder="Search games" autoCapitalize="none" />
            <View style={styles.games} accessibilityRole="radiogroup" accessibilityLabel="Game">
              {shown.map((g) => {
                const selected = g.id === gameId;
                return (
                  <Pressable
                    key={g.id}
                    accessibilityRole="radio"
                    aria-checked={selected}
                    accessibilityLabel={g.name}
                    onPress={() => setGameId(g.id)}
                    {...pressOnSpace(() => setGameId(g.id))}
                    style={[
                      styles.game,
                      { borderColor: selected ? colors.primary : `${g.color}88`, backgroundColor: `${g.color}${selected ? '55' : '22'}` },
                    ]}>
                    {selected ? <Ionicons name="checkmark" size={16} color={colors.text} /> : null}
                    <AppText variant="bodyStrong">{g.name}</AppText>
                  </Pressable>
                );
              })}
              {shown.length === 0 ? <AppText color="textSecondary">No games match &quot;{query}&quot;.</AppText> : null}
            </View>
          </View>

          <View style={styles.section}>
            <AppText variant="heading" accessibilityRole="header">Orientation</AppText>
            <View style={styles.orientations} accessibilityRole="radiogroup" accessibilityLabel="Orientation">
              {ORIENTATIONS.map((o) => {
                const selected = o.value === orientation;
                return (
                  <Pressable
                    key={o.value}
                    accessibilityRole="radio"
                    aria-checked={selected}
                    accessibilityLabel={`${o.label}: ${o.detail}`}
                    onPress={() => setOrientation(o.value)}
                    {...pressOnSpace(() => setOrientation(o.value))}
                    style={[styles.orientation, selected && styles.orientationSelected]}>
                    <Ionicons
                      name={o.value === 'landscape' ? 'desktop-outline' : 'phone-portrait-outline'}
                      size={24}
                      color={selected ? colors.text : colors.textSecondary}
                    />
                    <AppText variant="bodyStrong">{o.label}</AppText>
                    <AppText variant="caption" color="textSecondary">
                      {o.detail}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {saveFailed ? (
            <AppText color="live" accessibilityLiveRegion="assertive">
              Couldn&apos;t create your stream. Check your connection and try again.
            </AppText>
          ) : null}
          <Button label={saving ? 'Setting up…' : 'Next: connect OBS'} disabled={!ready} onPress={submit} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={[styles.safe, styles.centered]} edges={['top']}>
      <View style={styles.centeredColumn}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, alignItems: 'center', paddingVertical: spacing.xl },
  column: { width: '100%', maxWidth: MAX_WIDTH, paddingHorizontal: spacing.xl, gap: spacing.lg },
  centered: { alignItems: 'center', justifyContent: 'center' },
  centeredColumn: { gap: spacing.md, padding: spacing.xl, maxWidth: 400, width: '100%' },
  section: { gap: spacing.sm },
  games: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  game: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderRadius: radius.pill,
  },
  orientations: { flexDirection: 'row', gap: spacing.sm },
  orientation: {
    flex: 1,
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  orientationSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceRaised },
});
