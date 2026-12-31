import {
  CHAT_HISTORY,
  CHAT_KEEP,
  charCount,
  countNewer,
  draftProblem,
  mergeMessages,
  OVERLAY_MAX,
  OVERLAY_SHOW_MS,
  overlayMessages,
  removeMessage,
  withoutBlocked,
  withoutDeleted,
  type ChatMessage,
} from '../chat-list';

function msg(id: number, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    stream_id: 'stream-1',
    user_id: `user-${id}`,
    username: `viewer${id}`,
    avatar_url: '',
    text: `message ${id}`,
    created_at: new Date(Date.UTC(2026, 11, 12, 20, 0, id)).toISOString(),
    ...overrides,
  };
}

describe('drafts (300 characters, as Postgres counts them)', () => {
  it('counts an emoji as one character', () => {
    expect(charCount('gg 🔥')).toBe(4);
    expect('gg 🔥'.length).toBe(5);
  });

  it('refuses empty and whitespace-only drafts', () => {
    expect(draftProblem('')).toBe('empty');
    expect(draftProblem('   \n ')).toBe('empty');
  });

  it('allows exactly 300 characters, not 301, and ignores surrounding spaces', () => {
    expect(draftProblem('a'.repeat(300))).toBeNull();
    expect(draftProblem('a'.repeat(301))).toBe('too-long');
    expect(draftProblem(`  ${'a'.repeat(300)}  `)).toBeNull();
    expect(draftProblem('🔥'.repeat(300))).toBeNull();
  });
});

describe('mergeMessages', () => {
  it('keeps one copy of a message delivered twice and sorts oldest first', () => {
    const merged = mergeMessages([msg(2), msg(1)], [msg(3), msg(2)]);
    expect(merged.map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('breaks a timestamp tie by id', () => {
    const at = '2026-12-12T20:00:00.000Z';
    const merged = mergeMessages([msg(5, { created_at: at })], [msg(4, { created_at: at })]);
    expect(merged.map((m) => m.id)).toEqual([4, 5]);
  });

  it(`keeps only the newest ${CHAT_KEEP}`, () => {
    const many = Array.from({ length: CHAT_KEEP + 5 }, (_, i) => msg(i + 1));
    const merged = mergeMessages([], many);
    expect(merged).toHaveLength(CHAT_KEEP);
    expect(merged[0].id).toBe(6);
  });

  it('returns the same list when nothing is added', () => {
    const current = [msg(1)];
    expect(mergeMessages(current, [])).toBe(current);
  });
});

describe('countNewer', () => {
  it('counts by message, so a full list still counts', () => {
    const full = Array.from({ length: CHAT_KEEP }, (_, i) => msg(i + 1));
    const seen = full[CHAT_KEEP - 1];
    const after = mergeMessages(full, [msg(CHAT_KEEP + 1), msg(CHAT_KEEP + 2)]);
    expect(after).toHaveLength(CHAT_KEEP);
    expect(countNewer(after, seen)).toBe(2);
  });
});

describe('removeMessage and withoutBlocked', () => {
  it('removes a deleted message and leaves the list alone for an unknown id', () => {
    const current = [msg(1), msg(2)];
    expect(removeMessage(current, 1).map((m) => m.id)).toEqual([2]);
    expect(removeMessage(current, 9)).toBe(current);
  });

  it("hides blocked accounts' messages", () => {
    const shown = withoutBlocked([msg(1), msg(2), msg(3)], new Set(['user-2']));
    expect(shown.map((m) => m.id)).toEqual([1, 3]);
  });
});

describe('overlayMessages (collapsed chat)', () => {
  it(`shows the newest ${OVERLAY_MAX} that arrived in the last ${OVERLAY_SHOW_MS / 1000} s; history never shows`, () => {
    const now = 100_000;
    const messages = [msg(1), msg(2), msg(3), msg(4), msg(5), msg(6), msg(7)];
    const arrivedAt = new Map<number, number>([
      // 1 is history (no arrival time); 2 arrived too long ago.
      [2, now - OVERLAY_SHOW_MS - 1],
      [3, now - 5_500],
      [4, now - 4_000],
      [5, now - 3_000],
      [6, now - 2_000],
      [7, now - 1_000],
    ]);
    expect(overlayMessages(messages, arrivedAt, now).map((m) => m.id)).toEqual([4, 5, 6, 7]);
  });

  it('is empty when nothing new arrived', () => {
    expect(overlayMessages([msg(1)], new Map(), 0)).toEqual([]);
  });
});

describe('withoutDeleted', () => {
  it('keeps messages older than a full history read, which it says nothing about', () => {
    const history = Array.from({ length: CHAT_HISTORY }, (_, i) => msg(i + 5));
    const current = [msg(1), ...history.slice(0, 2), msg(200)];
    expect(withoutDeleted(current, history, () => false).map((m) => m.id)).toEqual([1, 5, 6]);
  });

  it('drops everything not in a short read, which is the whole chat, except newer messages', () => {
    expect(withoutDeleted([msg(1), msg(2), msg(3)], [msg(2)], (m) => m.id === 3).map((m) => m.id)).toEqual([2, 3]);
    expect(withoutDeleted([msg(1)], [], () => false)).toEqual([]);
  });
});
