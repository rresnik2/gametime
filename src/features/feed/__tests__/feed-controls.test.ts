import { createFlick, FLICK_GAP_MS, keyShortcut, keyStep } from '@/features/feed/feed-controls';

const wheel = (deltaY: number, more: Partial<WheelEvent> = {}) => ({ deltaX: 0, deltaY, deltaMode: 0, ...more });
const key = (name: string, more: Partial<KeyboardEvent> = {}) => ({
  key: name,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  defaultPrevented: false,
  ...more,
});

describe('wheel flicks (P2-APP-09)', () => {
  it('moves one stream per mouse wheel notch', () => {
    const flick = createFlick();
    expect(flick(wheel(100), 0)).toBe(1);
    expect(flick(wheel(100), 500)).toBe(1);
    expect(flick(wheel(-100), 1000)).toBe(-1);
  });

  it("moves one stream per trackpad flick, however long its momentum runs", () => {
    const flick = createFlick();
    const deltas = [4, 12, 40, 90, 120, ...Array.from({ length: 80 }, (_, i) => 80 - i)];
    expect(deltas.map((d, i) => flick(wheel(d), i * 16)).filter(Boolean)).toEqual([1]);
    expect(flick(wheel(60), deltas.length * 16 + FLICK_GAP_MS + 1)).toBe(1);
  });

  it('ignores a resting finger and sideways scrolling', () => {
    const flick = createFlick();
    expect([1, -1, 2, 1].map((d, i) => flick(wheel(d), i * 16)).filter(Boolean)).toEqual([]);
    expect(flick(wheel(50, { deltaX: 200 }), 1000)).toBeUndefined();
  });

  it('understands wheels that count in lines (Firefox)', () => {
    expect(createFlick()(wheel(3, { deltaMode: 1 }), 0)).toBe(1);
  });
});

describe('arrow keys (P2-APP-09)', () => {
  it('steps with ↑ and ↓ only', () => {
    expect(keyStep(key('ArrowDown'))).toBe(1);
    expect(keyStep(key('ArrowUp'))).toBe(-1);
    expect(keyStep(key('ArrowRight'))).toBeUndefined();
  });

  it.each([{ defaultPrevented: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }])(
    'leaves %p alone',
    (more) => expect(keyStep(key('ArrowDown', more))).toBeUndefined(),
  );
});

describe('letter keys (hi-fi X1)', () => {
  it('M is sound and C is chat, with Caps Lock on too', () => {
    expect(['m', 'M', 'c', 'C', 'x'].map((k) => keyShortcut(key(k)))).toEqual(['sound', 'sound', 'chat', 'chat', undefined]);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { defaultPrevented: true }])(
    'leaves copying and other shortcuts alone: %o',
    (more) => {
      expect(keyShortcut(key('c', more))).toBeUndefined();
    },
  );
});
