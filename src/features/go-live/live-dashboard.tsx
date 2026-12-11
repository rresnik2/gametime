import { useEffect, useId, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { GameChip } from '@/components/ui/game-chip';
import { formatViewerCount, LivePill } from '@/components/ui/live-pill';
import { getSupabase } from '@/lib/supabase';
import { colors, radius, spacing } from '@/theme/tokens';

import { endMyStream, type ActiveStream } from './api';
import { ConnectObs } from './connect-obs';

const MAX_WIDTH = 560;

type StreamUpdate = { id: string; status?: string; started_at?: string | null; viewer_count?: number };

/**
 * The stream as it changes: the video webhook turns it `live` (P3-VID-02), the viewer-count job
 * updates `viewer_count`, and housekeeping or OBS stopping can end it. Realtime on this one row.
 */
export function useStreamRow(initial: ActiveStream): [ActiveStream, (s: ActiveStream) => void] {
  const [stream, setStream] = useState(initial);
  const instance = useId();
  useEffect(() => {
    const supabase = getSupabase();
    const channel = supabase
      .channel(`own-stream-${initial.id}-${instance}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'streams', filter: `id=eq.${initial.id}` },
        (payload: { new: unknown }) => {
          const row = payload.new as StreamUpdate;
          if (row.id !== initial.id) return;
          setStream((s) => ({
            ...s,
            status: row.status === 'live' || row.status === 'ended' ? row.status : row.status === 'pending' ? 'pending' : s.status,
            startedAt: row.started_at ?? s.startedAt,
            viewerCount: row.viewer_count ?? s.viewerCount,
          }));
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [initial.id, instance]);
  return [stream, setStream];
}

/** "1:02:03" or "4:05": time since the stream went live. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * Everything after setup (wireframes G2–G4, P3-APP-02/03): "Waiting for OBS…" with the OBS steps
 * until the webhook marks the stream live, then the live dashboard, then "Stream ended".
 * `onDone` goes back to setup for a new stream (the summary, G5, is P3-APP-04).
 */
export function StreamDashboard({ initial, resumed, onDone }: { initial: ActiveStream; resumed: boolean; onDone: () => void }) {
  const [stream, setStream] = useStreamRow(initial);
  const ended = () => setStream({ ...stream, status: 'ended' });

  if (stream.status === 'ended') return <EndedView stream={stream} onDone={onDone} />;
  if (stream.status === 'live') return <LiveView stream={stream} onEnded={ended} />;
  return <WaitingView stream={stream} resumed={resumed} onEnded={ended} />;
}

function Page({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.column}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StreamCard({ stream, children }: { stream: ActiveStream; children?: ReactNode }) {
  return (
    <View style={styles.card}>
      {children}
      <AppText variant="heading">{stream.title}</AppText>
      <GameChip name={stream.gameName} color={stream.gameColor} />
    </View>
  );
}

function WaitingView({ stream, resumed, onEnded }: { stream: ActiveStream; resumed: boolean; onEnded: () => void }) {
  return (
    <Page>
      <AppText variant="display" accessibilityRole="header">
        {resumed ? 'Your stream is waiting' : 'Stream created'}
      </AppText>
      <AppText color="textSecondary">
        {resumed
          ? 'You already have a stream set up, so we picked it back up. It goes live when OBS connects.'
          : 'It goes live in the feed as soon as OBS connects.'}
      </AppText>
      <StreamCard stream={stream}>
        <View style={styles.status} accessibilityLiveRegion="polite">
          <View style={[styles.dot, { backgroundColor: colors.textSecondary }]} />
          <AppText variant="caption" color="textSecondary">
            Waiting for OBS…
          </AppText>
        </View>
        <AppText variant="caption" color="textSecondary">
          {stream.orientation === 'portrait' ? 'Portrait: Phone' : 'Landscape: PC, console, browser'}
        </AppText>
      </StreamCard>
      <ConnectObs stream={stream} />
      <EndControl
        buttonLabel="Cancel this stream"
        question="Cancel this stream?"
        body="You can set up a new one right away."
        confirmLabel="Cancel stream"
        keepLabel="Keep it"
        onEnded={onEnded}
      />
    </Page>
  );
}

function LiveView({ stream, onEnded }: { stream: ActiveStream; onEnded: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = stream.startedAt ? (now - Date.parse(stream.startedAt)) / 1000 : 0;
  const viewers = formatViewerCount(stream.viewerCount);

  return (
    <Page>
      <View style={styles.liveHeader}>
        <LivePill />
        <AppText variant="heading" accessibilityLabel={`Live for ${formatDuration(seconds)}`}>
          {formatDuration(seconds)}
        </AppText>
      </View>
      <AppText variant="display" accessibilityRole="header">
        You&apos;re live
      </AppText>
      <View style={styles.stats}>
        <View style={styles.stat}>
          <AppText variant="title">{viewers}</AppText>
          <AppText variant="caption" color="textSecondary">
            watching
          </AppText>
        </View>
      </View>
      <StreamCard stream={stream} />
      {/* Chat with the streamer's own send box comes with P3-APP-05 (#43). */}
      <View style={[styles.card, styles.chat]}>
        <AppText variant="heading">Chat</AppText>
        <AppText color="textSecondary">Chat is coming soon.</AppText>
      </View>
      <EndControl
        buttonLabel="End stream"
        question="End your stream?"
        body={`Your ${viewers} ${stream.viewerCount === 1 ? 'viewer moves' : 'viewers move'} on to the next stream. Stop OBS too, or it keeps sending video.`}
        confirmLabel="End stream"
        keepLabel="Keep streaming"
        onEnded={onEnded}
      />
    </Page>
  );
}

/** G4: ending asks first, and "keep" comes first so a stray tap doesn't end it. */
function EndControl({
  buttonLabel,
  question,
  body,
  confirmLabel,
  keepLabel,
  onEnded,
}: {
  buttonLabel: string;
  question: string;
  body: string;
  confirmLabel: string;
  keepLabel: string;
  onEnded: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [ending, setEnding] = useState(false);
  const [failed, setFailed] = useState(false);

  async function end() {
    setEnding(true);
    setFailed(false);
    try {
      await endMyStream();
      onEnded();
    } catch (error) {
      console.warn('Ending the stream failed', error);
      setFailed(true);
      setEnding(false);
    }
  }

  if (!confirming) return <Button label={buttonLabel} variant="secondary" onPress={() => setConfirming(true)} />;
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <AppText variant="heading" accessibilityRole="header">
        {question}
      </AppText>
      <AppText color="textSecondary">{body}</AppText>
      {failed ? <AppText color="live">Couldn&apos;t end the stream. Try again.</AppText> : null}
      <Button label={keepLabel} variant="secondary" disabled={ending} onPress={() => setConfirming(false)} />
      <Button label={ending ? 'Ending…' : confirmLabel} variant="live" disabled={ending} onPress={end} />
    </View>
  );
}

function EndedView({ stream, onDone }: { stream: ActiveStream; onDone: () => void }) {
  return (
    <Page>
      <AppText variant="display" accessibilityRole="header">
        Stream ended
      </AppText>
      <AppText color="textSecondary">Click Stop Streaming in OBS too, or it keeps sending video.</AppText>
      <StreamCard stream={stream} />
      <Button label="Go live again" onPress={onDone} />
    </Page>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, alignItems: 'center', paddingVertical: spacing.xl },
  column: { width: '100%', maxWidth: MAX_WIDTH, paddingHorizontal: spacing.xl, gap: spacing.lg },
  card: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surface },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  liveHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  stats: { flexDirection: 'row', gap: spacing.xl },
  stat: { gap: spacing.xxs },
  chat: { minHeight: 160 },
});
