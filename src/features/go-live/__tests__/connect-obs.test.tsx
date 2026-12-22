import { screen, userEvent, waitFor } from '@testing-library/react-native';

import type { ActiveStream } from '@/features/go-live/api';
import { ConnectObs } from '@/features/go-live/connect-obs';
import { obsGuideSteps } from '@/features/go-live/obs-guide';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const SERVER = 'rtmps://abc123.global-contribute.live-video.net:443/app/';
const KEY = 'sk_us-west-2_testkey0001';
const NEW_KEY = 'sk_us-west-2_testkey0002';

const stream: ActiveStream = {
  id: 's-1',
  title: 'Ranked grind',
  status: 'pending',
  orientation: 'portrait',
  gameId: 'g-ringward',
  gameName: 'Ringward',
  gameColor: '#FFB020',
  gameIsOriginal: true,
  startedAt: null,
  viewerCount: 0,
};

function answerIngest() {
  fakeSupabase.onFunction('create-live-stream', (body) =>
    (body as { action?: string }).action === 'reset'
      ? { data: { ingest_url: SERVER, stream_key: NEW_KEY, playback_url: 'https://x/y.m3u8' } }
      : { data: { ingest_url: SERVER, stream_key: KEY, playback_url: 'https://x/y.m3u8' } },
  );
}

const renderConnect = (s: ActiveStream = stream) => renderWithApp(<ConnectObs stream={s} />, { session: fakeSession() });

describe('Connect OBS (G2, P3-APP-02)', () => {
  it('shows the server and keeps the key hidden until revealed', async () => {
    answerIngest();
    const user = userEvent.setup();
    await renderConnect();

    expect(await screen.findByText(SERVER)).toBeOnTheScreen();
    expect(screen.queryByText(KEY)).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Show stream key' }));
    expect(screen.getByText(KEY)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Hide stream key' }));
    expect(screen.queryByText(KEY)).not.toBeOnTheScreen();
  });

  it('asks before resetting the key, then shows the new one hidden', async () => {
    answerIngest();
    const user = userEvent.setup();
    await renderConnect();

    await user.press(await screen.findByRole('button', { name: 'Reset stream key' }));
    expect(screen.getByText(/Your old key stops working/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(fakeSupabase.calls.functions).toHaveLength(1);

    await user.press(screen.getByRole('button', { name: 'Reset stream key' }));
    await user.press(screen.getByRole('button', { name: 'Reset key' }));
    await waitFor(() => expect(fakeSupabase.calls.functions[1].body).toEqual({ action: 'reset' }));
    await user.press(await screen.findByRole('button', { name: 'Show stream key' }));
    expect(screen.getByText(NEW_KEY)).toBeOnTheScreen();
  });

  it('never logs the key, even when loading fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    fakeSupabase.onFunction('create-live-stream', { error: { message: `boom ${KEY}` } });
    await renderConnect();

    expect(await screen.findByText(/Couldn.t load your server and stream key/)).toBeOnTheScreen();
    const logged = JSON.stringify([...warn.mock.calls, ...log.mock.calls]);
    expect(logged).not.toContain(KEY);
    warn.mockRestore();
    log.mockRestore();
  });

  it('sizes the canvas for the orientation picked in setup', async () => {
    answerIngest();
    await renderConnect();
    expect(await screen.findByText(/Set Base \(Canvas\) to 1080x1920 and Output \(Scaled\) to 720x1280/)).toBeOnTheScreen();

    const landscape = obsGuideSteps({ orientation: 'landscape', gameName: 'Kart Racing', isOriginalGame: false });
    expect(landscape[1].body).toContain('1920x1080');
    expect(landscape[1].body).toContain('1280x720');
    expect(landscape[2].body).toContain('2500 Kbps');
    expect(landscape[4].note).toBeUndefined();
  });

  it('adds the tall-window tip for GameTime’s own games', async () => {
    answerIngest();
    await renderConnect();
    expect(await screen.findByText('Playing Ringward? Use a tall browser window. Press G to see what fits on a phone.')).toBeOnTheScreen();
  });

  it('tells Go Live first, then OBS', async () => {
    answerIngest();
    await renderConnect();
    expect(await screen.findByText(/Go Live here first, then OBS/)).toBeOnTheScreen();
  });
});
