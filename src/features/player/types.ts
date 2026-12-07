import type { StyleProp, ViewStyle } from 'react-native';

import type { PlayerEvent } from './player-state';

/** Props shared by the platform video surfaces (`video-surface.tsx` and `video-surface.web.tsx`). */
export type VideoSurfaceProps = {
  /** HLS URL (`streams.playback_url`). */
  uri: string;
  /** Play when true, pause when false. The feed passes true only for the card on screen. */
  active: boolean;
  muted: boolean;
  /** Bumped when the viewer taps play after autoplay was blocked; each change calls play(). */
  playRequest: number;
  contentFit: 'contain' | 'cover';
  onEvent: (event: PlayerEvent) => void;
  /** The browser refused to play with sound; the surface mutes and tries again (web only). */
  onAutoplayBlocked: () => void;
  /** Width over height of the video itself, once known. */
  onAspectRatio: (ratio: number) => void;
  style?: StyleProp<ViewStyle>;
};
