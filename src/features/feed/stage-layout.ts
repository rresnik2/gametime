import { minTouchTarget, spacing } from '@/theme/tokens';

/**
 * The desktop layout (hi-fi X1): the feed's header on top, the video under it, and the stream's
 * details and actions in a row under the video. Narrower or shorter than this, the row would squeeze
 * the video or itself, and the card keeps its details over the video.
 */
const MIN_WIDTH = 560;
const MIN_HEIGHT = 600;

/** The details: streamer, two lines of title, game. */
const ROW_HEIGHT = 124;

/** The header's height, without the safe area. */
const HEADER = spacing.sm + minTouchTarget + spacing.lg;

export const stageFits = (width: number, height: number) => width >= MIN_WIDTH && height >= MIN_HEIGHT;

/** Where the video goes in a card: as large as fits in the stream's shape, centered, under the header. */
export function videoBox(card: { width: number; height: number }, topInset: number, landscape: boolean) {
  const ratio = landscape ? 16 / 9 : 9 / 16;
  const top = topInset + HEADER;
  const maxWidth = card.width - 2 * spacing.xxl;
  const maxHeight = card.height - top - ROW_HEIGHT - 2 * spacing.lg;
  const height = Math.round(Math.min(maxHeight, maxWidth / ratio));
  const width = Math.round(height * ratio);
  return { top, left: Math.round((card.width - width) / 2), width, height };
}
