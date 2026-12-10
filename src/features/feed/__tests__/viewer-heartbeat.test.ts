import { randomViewerKey } from '../viewer-heartbeat';

describe('randomViewerKey', () => {
  it('makes a version 4 UUID', () => {
    for (let i = 0; i < 50; i++) {
      expect(randomViewerKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });

  it('uses the random source it is given', () => {
    expect(randomViewerKey(() => 0)).toBe('00000000-0000-4000-8000-000000000000');
    expect(randomViewerKey(() => 0.999)).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });
});
