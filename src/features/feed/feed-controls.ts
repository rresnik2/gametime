import { useEffect, useRef, type RefObject } from 'react';
import { Platform, type FlatList } from 'react-native';

/** One stream back or forward. */
export type FeedStep = -1 | 1;

/** A pause this long between wheel events ends a flick. A trackpad's momentum keeps them closer. */
export const FLICK_GAP_MS = 150;
/** Less than this is a resting finger, not a flick. A mouse wheel's notch is about 100. */
const FLICK_MIN_PX = 30;
const PX_PER_LINE = 16;
const PX_PER_PAGE = 800;

type Wheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>;

/** Turns wheel events into steps: one per flick, however long its momentum runs. */
export function createFlick() {
  let last = -Infinity;
  let moved = 0;
  let stepped = false;
  return (e: Wheel, now: number): FeedStep | undefined => {
    if (now - last > FLICK_GAP_MS) {
      moved = 0;
      stepped = false;
    }
    last = now;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return undefined;
    moved += e.deltaY * (e.deltaMode === 1 ? PX_PER_LINE : e.deltaMode === 2 ? PX_PER_PAGE : 1);
    if (stepped || Math.abs(moved) < FLICK_MIN_PX) return undefined;
    stepped = true;
    return moved > 0 ? 1 : -1;
  };
}

type Key = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'defaultPrevented'>;

/** The step an arrow key asks for. */
export function keyStep(e: Key): FeedStep | undefined {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return undefined;
  return e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : undefined;
}

/** The card's test id, which is also how the keyboard's focus finds it on the web. */
export const cardTestId = (streamId: string) => `feed-card-${streamId}`;

/** Something between `el` and the feed (or the page) that scrolls by itself: the docked chat, say. */
function inOwnScroller(el: Element, feed: Element): boolean {
  for (let at: Element | null = el; at && at !== feed && at !== document.body; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return true;
  }
  return false;
}

/** A sheet or dialog is up. It may still be sliding in, with the feed under the pointer. */
const sheetOpen = () => !!document.querySelector('[aria-modal="true"]');

/**
 * Web only (P2-APP-09): the ↑ ↓ keys and a wheel or trackpad flick move the feed one stream. The
 * browser's own scrolling can't: a wheel notch is too short to leave a snapped card, and the keys
 * only work while the list has focus.
 *
 * `onStep` moves the feed and returns the stream it goes to.
 */
export function useFeedControls(
  listRef: RefObject<FlatList | null>,
  enabled: boolean,
  onStep: (step: FeedStep) => string | undefined,
): void {
  const onStepRef = useRef(onStep);
  useEffect(() => {
    onStepRef.current = onStep;
  }, [onStep]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled) return;
    const feedNode = () => listRef.current?.getScrollableNode() as HTMLElement | undefined;
    const flick = createFlick();

    const onWheel = (e: WheelEvent) => {
      const feed = feedNode();
      const target = e.target as Element;
      // Ctrl + wheel zooms the page.
      if (!feed?.contains(target) || e.ctrlKey || sheetOpen() || inOwnScroller(target, feed)) return;
      e.preventDefault();
      const step = flick(e, e.timeStamp);
      if (step) onStepRef.current(step);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const step = keyStep(e);
      const feed = feedNode();
      const target = e.target as Element;
      if (!step || !feed || inOwnScroller(target, feed)) return;
      // Typing, and controls that use the arrows themselves.
      if (target.closest('input, textarea, select, [contenteditable="true"], [role="radiogroup"]')) return;
      if (sheetOpen() && !feed.contains(target)) return;
      // Taken even when it does nothing, or the browser scrolls the feed by itself.
      e.preventDefault();
      // A held key moves one stream.
      if (e.repeat || sheetOpen()) return;
      const streamId = onStepRef.current(step);
      // Focus moves along, or Enter would still press a button on the stream that left.
      if (streamId && feed.contains(document.activeElement) && feed !== document.activeElement) {
        feed.querySelector<HTMLElement>(`[data-testid="${cardTestId(streamId)}"]`)?.focus({ preventScroll: true });
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [listRef, enabled]);
}
