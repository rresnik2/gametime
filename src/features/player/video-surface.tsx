import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView, type BufferOptions, type VideoPlayer } from 'expo-video';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { aspectRatioOf } from './player-state';
import type { VideoSurfaceProps } from './types';
import { useLatest } from './use-latest';

// Outside the component: the React Compiler won't let a component mutate a hook's return value.
const setMuted = (player: VideoPlayer, muted: boolean) => {
  player.muted = muted;
};

// Android (ExoPlayer) buffers 50 s ahead by default, paused or not, so each preloading neighbour
// in the feed fetched and parsed most of a minute of video while the card on screen was starting.
// A paused player only needs enough to show its first frame and start at once (#25); the playing
// one gets 20 s, the default expo-video documents. iOS decides for itself and is left alone.
const PRELOAD_BUFFER: BufferOptions = { preferredForwardBufferDuration: 4 };
const PLAYING_BUFFER: BufferOptions = { preferredForwardBufferDuration: 20 };
const setBuffer = (player: VideoPlayer, active: boolean) => {
  if (Platform.OS === 'android') player.bufferOptions = active ? PLAYING_BUFFER : PRELOAD_BUFFER;
};

/**
 * iOS and Android: expo-video. The hook releases the player when the component unmounts.
 * expo-video has no "buffering" status: `loading` after the first frame means buffering.
 */
export function VideoSurface({
  uri,
  active,
  muted,
  playRequest,
  contentFit,
  onEvent,
  onAspectRatio,
  style,
}: VideoSurfaceProps) {
  // Event handlers read the latest props through refs, so listeners never go stale.
  const activeRef = useLatest(active);
  const onEventRef = useLatest(onEvent);
  const onAspectRef = useLatest(onAspectRatio);

  const player = useVideoPlayer({ uri, contentType: 'hls' }, (p) => {
    p.muted = muted;
    setBuffer(p, active);
    if (active) p.play();
  });

  // A new surface (one per URL) starts the player state over. Child effects run before the
  // parent's, so this comes before anything the player reports.
  useEffect(() => {
    onEventRef.current({ type: 'load' });
  }, [onEventRef]);

  useEffect(() => {
    setMuted(player, muted);
  }, [player, muted]);

  useEffect(() => {
    setBuffer(player, active);
    if (active) player.play();
    else player.pause();
  }, [player, active]);

  useEffect(() => {
    if (playRequest > 0) player.play();
  }, [player, playRequest]);

  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (status === 'loading') onEventRef.current({ type: 'waiting' });
    else if (status === 'error') onEventRef.current({ type: 'error', detail: error?.message });
    else if (status === 'readyToPlay') {
      // After a stall iOS may keep `playing` true without a new playingChange, so report it here
      // too; otherwise the overlay would stay on "buffering".
      if (player.playing) onEventRef.current({ type: 'playing' });
      else if (activeRef.current) player.play();
    }
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (isPlaying) onEventRef.current({ type: 'playing' });
    else if (player.status !== 'loading') onEventRef.current({ type: 'paused' });
  });
  useEventListener(player, 'playToEnd', () => onEventRef.current({ type: 'ended' }));
  useEventListener(player, 'sourceLoad', ({ availableVideoTracks }) => {
    const size = availableVideoTracks.find((t) => t.size.width > 0)?.size;
    const ratio = aspectRatioOf(size?.width, size?.height);
    if (ratio) onAspectRef.current(ratio);
  });
  useEventListener(player, 'videoTrackChange', ({ videoTrack }) => {
    const ratio = aspectRatioOf(videoTrack?.size.width, videoTrack?.size.height);
    if (ratio) onAspectRef.current(ratio);
  });

  return (
    <VideoView
      player={player}
      style={style}
      contentFit={contentFit}
      nativeControls={false}
      allowsPictureInPicture={false}
      onFirstFrameRender={() => onEventRef.current({ type: 'firstFrame' })}
    />
  );
}
