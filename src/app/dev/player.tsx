import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import type { PlayerPhase } from '@/features/player/player-state';
import { StreamPlayer } from '@/features/player/stream-player';
import { getSupabase } from '@/lib/supabase';
import { colors, radius, spacing } from '@/theme/tokens';

type Source = { id: string; label: string; uri: string };

/** A URL that always fails, to check the error state. */
const BROKEN: Source = {
  id: 'broken',
  label: 'Broken URL (error state)',
  uri: 'https://example.invalid/missing.m3u8',
};

/**
 * Dev screen for the StreamPlayer (P2-VID-01, #24): open /dev/player to play every live stream
 * from `get_live_feed` (seeded locally) one at a time, plus a broken URL. Not linked from the app.
 */
export default function PlayerDevScreen() {
  const [sources, setSources] = useState<Source[]>([BROKEN]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [active, setActive] = useState(true);
  const [muted, setMuted] = useState(true);
  const [phase, setPhase] = useState<PlayerPhase>('loading');
  const [ratio, setRatio] = useState<number | null>(null);

  useEffect(() => {
    getSupabase()
      .rpc('get_live_feed', { page_size: 50 })
      .then(({ data, error }) => {
        if (error) return setLoadError(error.message);
        const live = (data ?? [])
          .filter((s) => s.playback_url)
          .map((s) => ({ id: s.stream_id, label: `${s.title} (@${s.streamer_username})`, uri: s.playback_url! }));
        setSources([...live, BROKEN]);
      });
  }, []);

  const source = sources[index % sources.length];
  const step = (by: number) => {
    setRatio(null);
    setIndex((i) => (i + by + sources.length) % sources.length);
  };
  const onAspectRatio = useCallback((r: number) => setRatio(r), []);

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <AppText variant="heading">StreamPlayer</AppText>
        <AppText color="textSecondary" variant="caption">
          {Platform.OS} · {index + 1} of {sources.length} · {source.label}
        </AppText>
        <AppText variant="caption" testID="player-status">
          phase: {phase} · aspect: {ratio ? ratio.toFixed(3) : '?'} · {muted ? 'muted' : 'sound on'}
        </AppText>
        {loadError ? <AppText color="live" variant="caption">get_live_feed: {loadError}</AppText> : null}
      </View>

      <StreamPlayer
        key={index} // seeds reuse URLs: remount so every step is a fresh load
        uri={source.uri}
        active={active}
        muted={muted}
        onMutedChange={setMuted}
        onPhaseChange={setPhase}
        onAspectRatio={onAspectRatio}
        style={styles.player}
      />

      <View style={styles.row}>
        <Button label="Previous" onPress={() => step(-1)} />
        <Button label={active ? 'Pause' : 'Play'} onPress={() => setActive((a) => !a)} />
        <Button label="Next" onPress={() => step(1)} />
      </View>
    </SafeAreaView>
  );
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.button}>
      <AppText variant="bodyStrong">{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { padding: spacing.md, gap: spacing.xs },
  player: { flex: 1 },
  row: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md },
  button: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },
});
