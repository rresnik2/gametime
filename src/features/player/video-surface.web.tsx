import HlsPlayer, { ErrorTypes, Events } from 'hls.js';
import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { aspectRatioOf } from './player-state';
import type { VideoSurfaceProps } from './types';
import { useLatest } from './use-latest';

/**
 * Web: a plain <video>. hls.js plays HLS wherever the browser has Media Source Extensions
 * (Chrome, Firefox, Edge, desktop Safari, iOS Safari 17.1+); the browser's own HLS is the fallback
 * (older iOS Safari). Chrome's own HLS is not used even though it has one: in Chrome 156 one
 * failed load left every later load failing with DEMUXER_ERROR_COULD_NOT_PARSE (Dec 3, 2026).
 * `?nativehls` in the page URL forces the browser's own HLS, to test that path.
 */
export function VideoSurface({
  uri,
  active,
  muted,
  playRequest,
  contentFit,
  onEvent,
  onAutoplayBlocked,
  onAspectRatio,
  style,
}: VideoSurfaceProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const activeRef = useLatest(active);
  const cb = useLatest({ onEvent, onAutoplayBlocked, onAspectRatio });

  const play = useCallback(() => {
    const video = ref.current;
    if (!video) return;
    video.play().catch((e: unknown) => {
      // AbortError: a pause() or a new source interrupted play(); nothing to report.
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) return;
      if (video.muted) {
        // Refused even muted (iOS Low Power Mode): only a tap can start it.
        cb.current.onEvent({ type: 'blocked' });
        return;
      }
      // Refused with sound: mute and try once more.
      video.muted = true;
      cb.current.onAutoplayBlocked();
      video.play().catch((again: unknown) => {
        if (again instanceof DOMException && again.name === 'NotAllowedError') cb.current.onEvent({ type: 'blocked' });
      });
    });
  }, [cb]);

  // Load the source. Everything else (play state, mute) has its own effect.
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const emit = (e: Parameters<typeof onEvent>[0]) => cb.current.onEvent(e);
    const reportSize = () => {
      const ratio = aspectRatioOf(video.videoWidth, video.videoHeight);
      if (ratio) cb.current.onAspectRatio(ratio);
    };
    const handlers: [keyof HTMLVideoElementEventMap, () => void][] = [
      ['loadeddata', () => emit({ type: 'firstFrame' })],
      ['playing', () => emit({ type: 'playing' })],
      ['waiting', () => emit({ type: 'waiting' })],
      ['pause', () => emit({ type: 'paused' })],
      ['ended', () => emit({ type: 'ended' })],
      ['error', () => emit({ type: 'error', detail: video.error?.message || `media error ${video.error?.code}` })],
      ['loadedmetadata', reportSize],
      ['resize', reportSize],
    ];
    for (const [name, fn] of handlers) video.addEventListener(name, fn);

    const forceNative = new URLSearchParams(window.location.search).has('nativehls');
    const canPlayNative = video.canPlayType('application/vnd.apple.mpegurl') !== '';
    let hls: HlsPlayer | null = null;
    let recovered = false;
    emit({ type: 'load' });
    // hls.js's types only expose isSupported as a static method.
    // eslint-disable-next-line import/no-named-as-default-member
    if (!forceNative && HlsPlayer.isSupported()) {
      hls = new HlsPlayer({ lowLatencyMode: true });
      // The feed shows its own overlay at the bottom; a stream's captions would sit under it.
      hls.subtitleDisplay = false;
      hls.on(Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        // One recovery attempt for a decoding error; anything else ends playback.
        if (data.type === ErrorTypes.MEDIA_ERROR && !recovered) {
          recovered = true;
          hls?.recoverMediaError();
          return;
        }
        emit({ type: 'error', detail: `hls.js: ${data.details}` });
      });
      hls.loadSource(uri);
      hls.attachMedia(video);
    } else if (canPlayNative) {
      video.src = uri;
    } else {
      emit({ type: 'error', detail: 'This browser cannot play HLS' });
    }
    if (activeRef.current) play();

    return () => {
      for (const [name, fn] of handlers) video.removeEventListener(name, fn);
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    };
  }, [uri, activeRef, cb, play]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = muted;
    if (activeRef.current && video.paused) play();
  }, [muted, activeRef, play]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (active) play();
    else video.pause();
  }, [active, play]);

  // The viewer tapped play after a refused autoplay.
  useEffect(() => {
    if (playRequest > 0) play();
  }, [playRequest, play]);

  return (
    <View style={[styles.box, style]}>
      <video
        ref={ref}
        playsInline
        muted={muted}
        style={{ width: '100%', height: '100%', objectFit: contentFit, background: 'transparent', display: 'block' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
});
