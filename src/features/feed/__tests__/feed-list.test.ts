import { appendPage, applyStreamUpdate, dropEnded, isLandscape, lastLiveLabel, type FeedItem } from '../feed-list';

const row = (id: string, extra: Partial<FeedItem> = {}): FeedItem =>
  ({
    stream_id: id,
    title: id,
    playback_id: null,
    playback_url: `https://example.test/${id}.m3u8`,
    orientation: 'landscape',
    viewer_count: 10,
    started_at: '2026-12-03T00:00:00Z',
    streamer_id: `u-${id}`,
    streamer_username: id,
    streamer_avatar_url: null,
    game_id: 'g',
    game_name: 'Game',
    game_color: '#FFFFFF',
    is_followed: false,
    score: 1,
    next_cursor: `1|${id}`,
    ...extra,
  }) as FeedItem;

describe('feed list', () => {
  it('appends pages without repeating a stream', () => {
    const list = appendPage([row('a'), row('b')], [row('b'), row('c')]);
    expect(list.map((i) => i.stream_id)).toEqual(['a', 'b', 'c']);
  });

  it('marks a stream ended and updates viewer counts from Realtime', () => {
    const list = [row('a'), row('b')];
    const counted = applyStreamUpdate(list, { id: 'a', status: 'live', viewer_count: 99 });
    expect(counted[0]).toMatchObject({ viewer_count: 99, ended: false });
    const ended = applyStreamUpdate(counted, { id: 'b', status: 'ended' });
    expect(ended[1].ended).toBe(true);
    expect(applyStreamUpdate(list, { id: 'zzz', status: 'ended' })).toBe(list);
  });

  it('drops ended streams except the one on screen', () => {
    const list = [row('a', { ended: true }), row('b', { ended: true }), row('c')];
    expect(dropEnded(list, 'b').map((i) => i.stream_id)).toEqual(['b', 'c']);
  });

  it("lets the video's real shape win over the streamer's pick", () => {
    expect(isLandscape('landscape', undefined)).toBe(true);
    expect(isLandscape('portrait', undefined)).toBe(false);
    expect(isLandscape('portrait', 16 / 9)).toBe(true);
    expect(isLandscape('landscape', 9 / 16)).toBe(false);
  });
});

describe('lastLiveLabel', () => {
  const now = new Date('2026-12-03T20:00:00Z');
  it('says how long ago a streamer was live', () => {
    expect(lastLiveLabel('2026-12-03T19:30:00Z', now)).toBe('Live 30 min ago');
    expect(lastLiveLabel('2026-12-03T18:00:00Z', now)).toBe('Live 2 h ago');
    expect(lastLiveLabel('2026-12-02T18:00:00Z', now)).toBe('Live yesterday');
    expect(lastLiveLabel('2026-11-30T20:00:00Z', now)).toBe('Live 3 days ago');
  });
});
