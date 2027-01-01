import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { initialPlayerState, phaseMessage, playerReducer, type PlayerPhase } from './player-state';
import { VideoSurface } from './video-surface';

export type StreamPlayerProps = {
  /** HLS URL (`streams.playback_url`). */
  uri: string;
  /** Play when true, pause when false. Default true. */
  active?: boolean;
  /**
   * Muted state, controlled by the caller so one tap unmutes the whole feed. Leave it out to let
   * the player keep its own. Playback always starts muted: browsers block autoplay with sound.
   */
  muted?: boolean;
  onMutedChange?: (muted: boolean) => void;
  /** 'contain' (default) letterboxes; 'cover' fills and crops. */
  contentFit?: 'contain' | 'cover';
  /** Width over height of the video itself, once known (P2-APP-10 compares it with `streams.orientation`). */
  onAspectRatio?: (ratio: number) => void;
  onPhaseChange?: (phase: PlayerPhase) => void;
  /** Show the built-in "Tap to unmute" ("Click for sound" on web) pill. Off when the caller has its own sound control (the feed's rail). */
  showMuteControl?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Plays one live stream on iOS, Android and web (P2-VID-01), with loading, buffering, error and
 * ended states and a tap-to-unmute control. Provider-agnostic: it only needs an HLS URL.
 */
export function StreamPlayer({
  uri,
  active = true,
  muted: mutedProp,
  onMutedChange,
  contentFit = 'contain',
  onAspectRatio,
  onPhaseChange,
  showMuteControl = true,
  style,
}: StreamPlayerProps) {
  const [state, dispatch] = useReducer(playerReducer, initialPlayerState);
  const [ownMuted, setOwnMuted] = useState(true);
  const muted = mutedProp ?? ownMuted;
  const setMuted = useCallback(
    (next: boolean) => {
      if (mutedProp === undefined) setOwnMuted(next);
      onMutedChange?.(next);
    },
    [mutedProp, onMutedChange],
  );

  // Taps on the play control after a refused autoplay; each one makes the surface call play().
  const [playRequest, setPlayRequest] = useState(0);

  // A new URL starts over: the surface below is keyed by it and emits 'load' when it mounts.
  useEffect(() => onPhaseChange?.(state.phase), [state.phase, onPhaseChange]);
  useEffect(() => {
    if (state.phase === 'error' && state.errorDetail) console.warn(`[StreamPlayer] ${state.errorDetail}`);
  }, [state.phase, state.errorDetail]);

  const onAspect = useCallback((ratio: number) => onAspectRatio?.(ratio), [onAspectRatio]);
  const message = phaseMessage(state.phase);
  const spinning = state.phase === 'loading' || state.phase === 'buffering';
  const showPlay = active && state.blocked && !message;
  const showMute = showMuteControl && !showPlay && (state.phase === 'playing' || state.phase === 'buffering');

  return (
    <View style={[styles.root, style]}>
      <VideoSurface
        key={uri}
        uri={uri}
        active={active}
        muted={muted}
        playRequest={playRequest}
        contentFit={contentFit}
        onEvent={dispatch}
        onAutoplayBlocked={() => setMuted(true)}
        onAspectRatio={onAspect}
        style={StyleSheet.absoluteFill}
      />

      {state.phase === 'loading' ? <View style={[StyleSheet.absoluteFill, styles.cover]} /> : null}

      {spinning ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator
            size="large"
            color={colors.text}
            accessibilityLabel={state.phase === 'loading' ? 'Loading stream' : 'Buffering'}
          />
        </View>
      ) : null}

      {message ? (
        <View style={[styles.center, styles.cover]} accessibilityLiveRegion="polite">
          <Ionicons
            name={state.phase === 'error' ? 'cloud-offline-outline' : 'radio-outline'}
            size={40}
            color={colors.textSecondary}
          />
          <AppText color="textSecondary" style={styles.message}>
            {message}
          </AppText>
        </View>
      ) : null}

      {showPlay ? (
        <Pressable
          onPress={() => setPlayRequest((n) => n + 1)}
          accessibilityRole="button"
          accessibilityLabel="Play stream"
          style={styles.center}>
          <View style={styles.play}>
            <Ionicons name="play" size={36} color={colors.text} />
          </View>
        </Pressable>
      ) : null}

      {showMute ? (
        <Pressable
          onPress={() => setMuted(!muted)}
          accessibilityRole="button"
          accessibilityLabel={!muted ? 'Mute' : Platform.OS === 'web' ? 'Click for sound' : 'Unmute'}
          hitSlop={spacing.sm}
          style={styles.mute}>
          <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={20} color={colors.text} />
          {muted ? <AppText variant="caption">{Platform.OS === 'web' ? 'Click for sound' : 'Tap to unmute'}</AppText> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: '#000', overflow: 'hidden' },
  cover: { backgroundColor: colors.surface },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  message: { textAlign: 'center' },
  play: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.scrim,
  },
  mute: {
    position: 'absolute',
    right: spacing.md,
    bottom: spacing.md,
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.scrim,
    borderRadius: radius.pill,
  },
});
