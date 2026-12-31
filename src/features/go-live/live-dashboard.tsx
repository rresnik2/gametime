import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { GameChip } from '@/components/ui/game-chip';
import { formatViewerCount, LivePill } from '@/components/ui/live-pill';
import { getSupabase } from '@/lib/supabase';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { endMyStream, fetchStream, type ActiveStream } from './api';
import { ConnectObs } from './connect-obs';
import { formatDuration } from './format-duration';
import { StreamSummaryDetails } from './stream-summary';

const MAX_WIDTH = 560;

type StreamUpdate = { id: string; status?: string; started_at?: string | null; viewer_count?: number };

const ORDER = { pending: 0, live: 1, ended: 2 };

/** A stream only moves forward, so an answer that says otherwise was read before the change. */
function forward(current: ActiveStream, status: ActiveStream['status'], changes: Partial<ActiveStream>): ActiveStream {
  return ORDER[status] < ORDER[current.status] ? current : { ...current, ...changes, status };
}

/**
 * The stream as it changes: the video webhook turns it `live` (P3-VID-02), the viewer-count job
 * updates `viewer_count`, and housekeeping or OBS stopping can end it. Realtime on this one row.
 *
 * Realtime only sends changes while the channel is connected, so the row is also read again each
 * time the channel (re)subscribes and when the app comes back to the foreground (or the browser tab
 * is shown again). Otherwise a dashboard left in the background could stay on "Waiting for OBS…"
 * after the stream went live, or show LIVE after it ended.
 */
export function useStreamRow(initial: ActiveStream): [ActiveStream, (s: ActiveStream) => void] {
  const [stream, setStream] = useState(initial);
  const instance = useId();
  useEffect(() => {
    let current = true;
    const refetch = () => {
      fetchStream(initial.id).then(
        (row) => {
          if (current && row) setStream((s) => forward(s, row.status, { startedAt: row.startedAt, viewerCount: row.viewerCount }));
        },
        (error) => console.warn('Refreshing the stream failed', error),
      );
    };
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') refetch();
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') refetch();
    };
    const web = Platform.OS === 'web' && typeof document !== 'undefined';
    if (web) document.addEventListener('visibilitychange', onVisible);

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
            status: s.status === 'ended' ? 'ended' : row.status === 'live' || row.status === 'ended' ? row.status : row.status === 'pending' ? 'pending' : s.status,
            startedAt: row.started_at ?? s.startedAt,
            viewerCount: row.viewer_count ?? s.viewerCount,
          }));
        },
      )
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') refetch();
      });
    return () => {
      current = false;
      appState.remove();
      if (web) document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [initial.id, instance]);
  return [stream, setStream];
}

/**
 * Everything after setup (wireframes G2–G5, P3-APP-02/03/04): "Waiting for OBS…" with the OBS steps
 * until the webhook marks the stream live, then the live dashboard, then the end-of-stream summary.
 * `onGoLiveAgain` goes back to setup for a new stream; `onDone` leaves Go Live.
 */
export function StreamDashboard({
  initial,
  resumed,
  onDone,
  onGoLiveAgain,
}: {
  initial: ActiveStream;
  resumed: boolean;
  onDone: () => void;
  onGoLiveAgain: () => void;
}) {
  const [stream, setStream] = useStreamRow(initial);
  const [endedHere, setEndedHere] = useState(false);
  const ended = () => {
    setEndedHere(true);
    setStream({ ...stream, status: 'ended' });
  };
  const justLive = useJustWentLive(stream.status);

  if (stream.status === 'ended') return <EndedView stream={stream} endedHere={endedHere} onDone={onDone} onGoLiveAgain={onGoLiveAgain} />;
  if (stream.status === 'live') return <LiveView stream={stream} justLive={justLive} onEnded={ended} />;
  return <WaitingView stream={stream} resumed={resumed} onEnded={ended} />;
}

const LIVE_TOAST_MS = 4000;

/**
 * True for a few seconds after the stream goes live while this dashboard is open (wireframe G2 → G3:
 * "You're live!" toast and haptic). Not when the dashboard opens on a stream that's already live.
 */
function useJustWentLive(status: ActiveStream['status']): boolean {
  const previous = useRef(status);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const was = previous.current;
    previous.current = status;
    if (was !== 'pending' || status !== 'live') return;
    setShown(true);
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    const timer = setTimeout(() => setShown(false), LIVE_TOAST_MS);
    return () => clearTimeout(timer);
  }, [status]);
  return shown;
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

function StreamCard({ stream, children, footer }: { stream: ActiveStream; children?: ReactNode; footer?: ReactNode }) {
  return (
    <View style={styles.card}>
      {children}
      <AppText variant="heading">{stream.title}</AppText>
      <GameChip name={stream.gameName} color={stream.gameColor} />
      {footer}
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
        streamId={stream.id}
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

function LiveView({ stream, justLive, onEnded }: { stream: ActiveStream; justLive: boolean; onEnded: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = stream.startedAt ? (now - Date.parse(stream.startedAt)) / 1000 : 0;
  const viewers = formatViewerCount(stream.viewerCount);

  return (
    <Page>
      {justLive ? (
        <View style={styles.toast} accessibilityLiveRegion="assertive" accessibilityRole="alert">
          <AppText variant="bodyStrong">You&apos;re live!</AppText>
        </View>
      ) : null}
      {/* G3: End stream sits in the header, beside the timer; its confirm (G4) opens below it. */}
      <View style={styles.liveHeader}>
        <LivePill />
        <AppText variant="heading" accessibilityLabel={`Live for ${formatDuration(seconds)}`}>
          {formatDuration(seconds)}
        </AppText>
        <View style={styles.headerEnd}>
          {confirming ? null : <Button label="End stream" variant="secondary" onPress={() => setConfirming(true)} />}
        </View>
      </View>
      {confirming ? (
        <EndControl
          streamId={stream.id}
          buttonLabel="End stream"
          question="End your stream?"
          body={`Your ${viewers} ${stream.viewerCount === 1 ? 'viewer moves' : 'viewers move'} on to the next stream. Stop OBS too, or it keeps sending video.`}
          confirmLabel="End stream"
          keepLabel="Keep streaming"
          confirming
          onConfirmingChange={setConfirming}
          onEnded={onEnded}
        />
      ) : null}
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
      <StreamCard
        stream={stream}
        footer={
          // X4: the two switches (P3-APP-13). They count from the next message, so no restart.
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Chat filters"
            onPress={() => router.push('/settings/chat-filters')}
            style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
            <AppText variant="bodyStrong" color="primary">
              Chat filters
            </AppText>
          </Pressable>
        }
      />
      {/* Chat with the streamer's own send box comes with P3-APP-05 (#43). */}
      <View style={[styles.card, styles.chat]}>
        <AppText variant="heading">Chat</AppText>
        <AppText color="textSecondary">Chat is coming soon.</AppText>
      </View>
    </Page>
  );
}

/** G4: ending asks first, and "keep" comes first so a stray tap doesn't end it. */
function EndControl({
  streamId,
  buttonLabel,
  question,
  body,
  confirmLabel,
  keepLabel,
  confirming: confirmingProp,
  onConfirmingChange,
  onEnded,
}: {
  /** The stream this dashboard shows: only it is ended, never a newer one started elsewhere. */
  streamId: string;
  buttonLabel: string;
  question: string;
  body: string;
  confirmLabel: string;
  keepLabel: string;
  /** Set by a parent that shows its own End button elsewhere (G3's header). */
  confirming?: boolean;
  onConfirmingChange?: (confirming: boolean) => void;
  onEnded: () => void;
}) {
  const [ownConfirming, setOwnConfirming] = useState(false);
  const confirming = confirmingProp ?? ownConfirming;
  const setConfirming = onConfirmingChange ?? setOwnConfirming;
  const [ending, setEnding] = useState(false);
  const [failed, setFailed] = useState(false);

  async function end() {
    setEnding(true);
    setFailed(false);
    try {
      await endMyStream(streamId);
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

/** G5: the summary, then a new stream or the streamer's own profile, which lists this one. */
function EndedView({
  stream,
  endedHere,
  onDone,
  onGoLiveAgain,
}: {
  stream: ActiveStream;
  endedHere: boolean;
  onDone: () => void;
  onGoLiveAgain: () => void;
}) {
  return (
    <Page>
      <StreamSummaryDetails streamId={stream.id} startedAt={stream.startedAt} endedHere={endedHere}>
        <StreamCard stream={stream} />
      </StreamSummaryDetails>
      <Button label="Go live again" onPress={onGoLiveAgain} />
      <Button label="Done" variant="secondary" onPress={onDone} />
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
  headerEnd: { marginLeft: 'auto' },
  toast: { alignSelf: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.live },
  stats: { flexDirection: 'row', gap: spacing.xl },
  stat: { gap: spacing.xxs },
  chat: { minHeight: 160 },
  link: { minHeight: minTouchTarget, justifyContent: 'center', alignSelf: 'flex-start' },
  pressed: { opacity: 0.8 },
});
