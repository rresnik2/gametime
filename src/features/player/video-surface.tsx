import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect } from 'react';

import { aspectRatioOf } from './player-state';
import type { VideoSurfaceProps } from './types';
import { useLatest } from './use-latest';

// Outside the component: the React Compiler won't let a component mutate a hook's return value.
const setMuted = (player: VideoPlayer, muted: boolean) => {
  player.muted = muted;
};

/**
 * iOS and Android: expo-video. The hook releases the player when the component unmounts.
 * expo-video has no "buffering" status: `loading` after the first frame means buffering.
 */
export function VideoSurface({
  uri,
  active,
  muted,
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
    if (active) p.play();
  });

  useEffect(() => {
    setMuted(player, muted);
  }, [player, muted]);

  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [player, active]);

  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (status === 'loading') onEventRef.current({ type: 'waiting' });
    else if (status === 'error') onEventRef.current({ type: 'error', detail: error?.message });
    else if (status === 'readyToPlay' && activeRef.current && !player.playing) player.play();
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
