import { countLabel, streamDay, streamLength } from '../format';

describe('profile formatting', () => {
  it('pluralises counts and groups thousands', () => {
    expect(countLabel(1204, 'follower')).toBe('1,204 followers');
    expect(countLabel(1, 'follower')).toBe('1 follower');
    expect(countLabel(0, 'stream')).toBe('0 streams');
    expect(countLabel(38, 'following', 'following')).toBe('38 following');
  });

  it('gives a stream length in hours and minutes', () => {
    expect(streamLength('2026-12-03T18:00:00Z', '2026-12-03T19:12:30Z', new Date())).toBe('1 h 12 m');
    expect(streamLength('2026-12-03T18:00:00Z', '2026-12-03T18:48:00Z', new Date())).toBe('48 m');
    expect(streamLength('2026-12-03T18:00:00Z', '2026-12-03T18:00:20Z', new Date())).toBe('under 1 m');
    expect(streamLength('2026-12-03T18:00:00Z', null, new Date('2026-12-03T18:30:00Z'))).toBe('30 m');
    expect(streamLength(null, null, new Date())).toBeNull();
  });

  it('names the day of a stream', () => {
    const now = new Date(2026, 11, 4, 15, 0);
    expect(streamDay(new Date(2026, 11, 4, 9, 0).toISOString(), now)).toBe('today');
    expect(streamDay(new Date(2026, 11, 3, 23, 0).toISOString(), now)).toBe('yesterday');
    expect(streamDay(new Date(2026, 10, 13, 20, 0).toISOString(), now)).toBe('Nov 13');
    expect(streamDay(new Date(2025, 10, 13, 20, 0).toISOString(), now)).toBe('Nov 13, 2025');
  });
});
