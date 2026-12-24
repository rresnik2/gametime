import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { formatViewerCount } from '@/components/ui/live-pill';
import { colors, radius, spacing } from '@/theme/tokens';

import { fetchStreamSummary, type StreamSummary } from './api';
import { formatDuration } from './format-duration';

/** The duration cap, `private.max_stream_duration()` in the database (decision 028). */
const MAX_STREAM_HOURS = 4;

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; summary: StreamSummary };

function useStreamSummary(streamId: string): [Load, () => void] {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  // Only the latest request may set the state, and none after leaving the screen.
  const latest = useRef(0);
  const fetchSummary = useCallback(() => {
    const request = ++latest.current;
    setLoad({ status: 'loading' });
    fetchStreamSummary(streamId).then(
      (summary) => {
        if (request === latest.current) setLoad({ status: 'ready', summary });
      },
      (error) => {
        if (request !== latest.current) return;
        console.warn('Loading the stream summary failed', error);
        setLoad({ status: 'error' });
      },
    );
  }, [streamId]);
  useEffect(() => {
    // Fetching is the point of this effect; the state updates arrive after the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchSummary();
    return () => {
      latest.current += 1;
    };
  }, [fetchSummary]);
  return [load, fetchSummary];
}

/** The heading and advice for how the stream ended (mockups G5 and G5b). */
function endingCopy({ wentLive, endedHere, capped }: { wentLive: boolean; endedHere: boolean; capped: boolean }) {
  if (!wentLive) {
    return { title: 'Stream ended', body: "It didn't go live. If OBS is running, click Stop Streaming there too." };
  }
  if (endedHere) return { title: 'Nice stream!', body: 'Click Stop Streaming in OBS too, or it keeps sending video.' };
  if (capped) {
    return {
      title: 'Stream ended: time limit',
      body: `Streams can last up to ${MAX_STREAM_HOURS} hours, so we ended this one. Click Stop Streaming in OBS, then go live again to keep going.`,
    };
  }
  // Stop Streaming in OBS, a dropped connection and End stream on another device all look the same here.
  return {
    title: 'Stream ended',
    body: "If you didn't stop it yourself, OBS may have lost its connection. Check it, then go live again.",
  };
}

/**
 * The end-of-stream summary (P3-APP-04, mockup G5): how the stream ended and its numbers from
 * `get_stream_summary`. The buttons work while the numbers load, and if they can't load.
 */
export function StreamSummaryDetails({
  streamId,
  startedAt,
  endedHere,
  children,
}: {
  streamId: string;
  /** What the dashboard last saw; the summary's own answer replaces it. */
  startedAt: string | null;
  /** The streamer pressed End stream on this dashboard. */
  endedHere: boolean;
  /** The stream's card, between the heading and the numbers. */
  children?: ReactNode;
}) {
  const [load, retry] = useStreamSummary(streamId);
  const summary = load.status === 'ready' ? load.summary : null;
  const wentLive = summary ? summary.durationSeconds !== null : !!startedAt;
  const capped = (summary?.durationSeconds ?? 0) >= MAX_STREAM_HOURS * 3600;
  const copy = endingCopy({ wentLive, endedHere, capped });

  return (
    <>
      <AppText variant="display" accessibilityRole="header">
        {copy.title}
      </AppText>
      <AppText color="textSecondary">{copy.body}</AppText>
      {children}
      {!wentLive ? null : load.status === 'error' ? (
        <View style={styles.error} accessibilityLiveRegion="polite">
          <AppText>Couldn&apos;t load your stats.</AppText>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </View>
      ) : (
        <View style={styles.stats}>
          <Stat value={summary && formatDuration(summary.durationSeconds ?? 0)} label="streamed" />
          <Stat value={summary && formatViewerCount(summary.peakViewers)} label={plural(summary?.peakViewers, 'peak viewer')} />
          <Stat
            value={summary && `${summary.newFollowers > 0 ? '+' : ''}${formatViewerCount(summary.newFollowers)}`}
            label={plural(summary?.newFollowers, 'new follower')}
          />
          <Stat value={summary && formatViewerCount(summary.chatMessages)} label={plural(summary?.chatMessages, 'chat message')} />
          <Stat value={summary && formatViewerCount(summary.reactions)} label={plural(summary?.reactions, 'reaction')} />
        </View>
      )}
    </>
  );
}

function plural(count: number | undefined, noun: string): string {
  return count === 1 ? noun : `${noun}s`;
}

/** One number and what it counts, read together by a screen reader. "–" while it loads. */
function Stat({ value, label }: { value: string | null; label: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={value === null ? `${label}: loading` : `${value} ${label}`}>
      <AppText variant="title">{value ?? '–'}</AppText>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 96,
    gap: spacing.xxs,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  error: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surface },
});
