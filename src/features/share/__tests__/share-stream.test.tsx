import { render, screen, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';

import StreamLinkScreen from '@/app/stream/[id]';
import { resolveStreamLink, shareStream, streamLink, WEB_ORIGIN } from '@/features/share/share-stream';
import { mockRouter, setSearchParams } from '@/test/expo-router';
import { fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const STREAM_ID = '0b8f3c1e-2d4a-4e6b-9c1d-3f5a7b9d1e2f';
const item = { stream_id: STREAM_ID, streamer_username: 'pixelpilot', title: 'Ringward speedruns' };

function answerStream(row: unknown) {
  fakeSupabase.onTable('streams', () => ({ data: row }));
}

describe('stream links (P3-APP-12)', () => {
  it('builds /stream/<id> on the production site from the apps', () => {
    expect(streamLink(STREAM_ID)).toBe(`${WEB_ORIGIN}/stream/${STREAM_ID}`);
    expect(streamLink('a b', 'http://localhost:8081')).toBe('http://localhost:8081/stream/a%20b');
  });

  it('shares the link through the system share sheet', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await expect(shareStream(item)).resolves.toBe('shared');
    const [content] = spy.mock.calls[0];
    expect(JSON.stringify(content)).toContain(`/stream/${STREAM_ID}`);
    spy.mockRestore();
  });

  it('reports a closed share sheet as dismissed', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    await expect(shareStream(item)).resolves.toBe('dismissed');
    spy.mockRestore();
  });

  it('resolves a live stream, an ended one and a missing one', async () => {
    answerStream({ id: STREAM_ID, status: 'live', playback_url: 'https://x/y.m3u8', profiles: { username: 'pixelpilot' } });
    await expect(resolveStreamLink(STREAM_ID)).resolves.toEqual({ kind: 'live', streamId: STREAM_ID });

    answerStream({ id: STREAM_ID, status: 'ended', playback_url: null, profiles: { username: 'pixelpilot' } });
    await expect(resolveStreamLink(STREAM_ID)).resolves.toEqual({ kind: 'profile', username: 'pixelpilot' });

    answerStream(null);
    await expect(resolveStreamLink(STREAM_ID)).resolves.toEqual({ kind: 'missing' });
  });

  it('never queries for an id that is not a uuid', async () => {
    await expect(resolveStreamLink('not-a-stream')).resolves.toEqual({ kind: 'missing' });
    expect(fakeSupabase.calls.from).toHaveLength(0);
  });
});

describe('the /stream/<id> screen (P3-APP-12)', () => {
  it('opens a live stream in the Live tab', async () => {
    setSearchParams({ id: STREAM_ID });
    answerStream({ id: STREAM_ID, status: 'live', playback_url: 'https://x/y.m3u8', profiles: { username: 'pixelpilot' } });
    await render(<StreamLinkScreen />);
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/', params: { stream: STREAM_ID } }),
    );
  });

  it("opens the streamer's profile when the stream has ended", async () => {
    setSearchParams({ id: STREAM_ID });
    answerStream({ id: STREAM_ID, status: 'ended', playback_url: null, profiles: { username: 'pixelpilot' } });
    await render(<StreamLinkScreen />);
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/u/[username]', params: { username: 'pixelpilot' } }),
    );
  });

  it('says so when the link matches no stream', async () => {
    setSearchParams({ id: 'nope' });
    await render(<StreamLinkScreen />);
    expect(await screen.findByText('Stream not found')).toBeOnTheScreen();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
