import { screen, userEvent, waitFor } from '@testing-library/react-native';

import { titleError } from '@/features/go-live/api';
import { StreamSetup } from '@/features/go-live/stream-setup';
import { mockRouter, setSearchParams } from '@/test/expo-router';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type TableQuery } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const USER = 'user-1';
const RINGWARD = { id: 'g-ringward', slug: 'ringward', name: 'Ringward', color: '#FFB020', cover_art_url: null, is_original: true };
const KART = { id: 'g-kart', slug: 'kart-racing', name: 'Kart Racing', color: '#3DA9FC', cover_art_url: null, is_original: false };
const PUZZLE = { id: 'g-puzzle', slug: 'puzzle', name: 'Puzzle', color: '#2EF2C3', cover_art_url: null, is_original: false };

function streamRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 's-1',
    title: 'Ranked grind',
    status: 'pending',
    orientation: 'landscape',
    game_id: KART.id,
    games: { name: KART.name, color: KART.color },
    ...overrides,
  };
}

/**
 * Answers the setup screen's queries. `active` is the user's pending/live stream (null: none);
 * `insert` answers the create call.
 */
function answer({
  active = null,
  insert = () => ({ data: streamRow() }),
  favorites = [] as string[],
}: {
  active?: unknown;
  insert?: (q: TableQuery) => { data?: unknown; error?: { message: string; code?: string } };
  favorites?: string[];
} = {}) {
  fakeSupabase.onTable('games', { data: [RINGWARD, KART, PUZZLE] });
  fakeSupabase.onTable('favorite_games', { data: favorites.map((game_id) => ({ game_id })) });
  fakeSupabase.onTable('streams', (q) => (q.action === 'insert' ? insert(q) : { data: active }));
}

const renderSetup = () => renderWithApp(<StreamSetup />, { session: fakeSession(USER) });
const inserts = () => fakeSupabase.calls.from.filter((q) => q.table === 'streams' && q.action === 'insert');

describe('Go Live setup (G1, P3-APP-01)', () => {
  it('creates a pending stream with the title, game and orientation', async () => {
    answer();
    const user = userEvent.setup();
    await renderSetup();

    const next = await screen.findByRole('button', { name: 'Next: connect OBS' });
    expect(next).toBeDisabled();

    await user.type(screen.getByLabelText('Stream title'), '  Ranked grind  ');
    await user.press(screen.getByRole('radio', { name: 'Kart Racing' }));
    await user.press(screen.getByRole('radio', { name: 'Portrait: Phone' }));
    await user.press(next);

    expect(await screen.findByRole('header', { name: 'Stream created' })).toBeOnTheScreen();
    expect(inserts()[0].values).toEqual({ user_id: USER, title: 'Ranked grind', game_id: KART.id, orientation: 'portrait' });
    expect(screen.getByText('Waiting for OBS…')).toBeOnTheScreen();
  });

  it('defaults to landscape', async () => {
    answer();
    await renderSetup();
    expect(await screen.findByRole('radio', { name: 'Landscape: PC, console, browser' })).toBeChecked();
  });

  describe('after a stream (G5, P3-APP-04)', () => {
    /** Resumes a live stream, ends it, and leaves the summary on screen. */
    async function endStream() {
      let active: unknown = streamRow({ status: 'live', started_at: new Date().toISOString() });
      answer();
      fakeSupabase.onTable('streams', () => ({ data: active }));
      fakeSupabase.onRpc('end_my_stream', () => {
        active = null;
        return { data: 's-1' };
      });
      fakeSupabase.onRpc('get_stream_summary', {
        data: [{ duration_seconds: 60, peak_viewer_count: 2, new_follower_count: 0, chat_message_count: 0, reaction_count: 0 }],
      });
      const user = userEvent.setup();
      await renderSetup();
      await user.press(await screen.findByRole('button', { name: 'End stream' }));
      const confirm = screen.getAllByRole('button', { name: 'End stream' });
      await user.press(confirm[confirm.length - 1]);
      await screen.findByRole('header', { name: 'Nice stream!' });
      return user;
    }

    it('Go live again opens setup with the same game picked', async () => {
      const user = await endStream();
      await user.press(screen.getByRole('button', { name: 'Go live again' }));
      expect(await screen.findByRole('radio', { name: 'Kart Racing' })).toBeChecked();
      expect(mockRouter.navigate).not.toHaveBeenCalled();
    });

    it('Done opens the streamer\'s own profile and puts this tab back to setup', async () => {
      const user = await endStream();
      await user.press(screen.getByRole('button', { name: 'Done' }));
      expect(mockRouter.navigate).toHaveBeenCalledWith('/profile');
      expect(await screen.findByRole('radio', { name: 'Kart Racing' })).not.toBeChecked();
    });
  });

  it('resumes the stream the user already has instead of making another', async () => {
    answer({ active: streamRow({ title: 'Still setting up' }) });
    await renderSetup();

    expect(await screen.findByRole('header', { name: 'Your stream is waiting' })).toBeOnTheScreen();
    expect(screen.getByText('Still setting up')).toBeOnTheScreen();
    expect(inserts()).toHaveLength(0);
  });

  it('shows a live stream as live', async () => {
    answer({ active: streamRow({ status: 'live' }) });
    await renderSetup();
    expect(await screen.findByRole('header', { name: "You're live" })).toBeOnTheScreen();
  });

  it('picks up the existing stream when the insert hits the one-active-stream index', async () => {
    let created = false;
    fakeSupabase.onTable('games', { data: [KART] });
    fakeSupabase.onTable('favorite_games', { data: [] });
    // Nothing active when the screen loads (another device creates one meanwhile), then a conflict.
    fakeSupabase.onTable('streams', (q) => {
      if (q.action === 'insert') {
        created = true;
        return { error: { message: 'duplicate key', code: '23505' } };
      }
      return { data: created ? streamRow({ title: 'From my laptop' }) : null };
    });
    const user = userEvent.setup();
    await renderSetup();

    await user.type(await screen.findByLabelText('Stream title'), 'Ranked grind');
    await user.press(screen.getByRole('radio', { name: 'Kart Racing' }));
    await user.press(screen.getByRole('button', { name: 'Next: connect OBS' }));

    expect(await screen.findByRole('header', { name: 'Your stream is waiting' })).toBeOnTheScreen();
    expect(screen.getByText('From my laptop')).toBeOnTheScreen();
  });

  it('lists favorite games first and pre-fills a game from the link', async () => {
    setSearchParams({ game: PUZZLE.id });
    answer({ favorites: [KART.id] });
    await renderSetup();

    const radios = await screen.findAllByRole('radio');
    expect(radios[0]).toHaveAccessibleName('Kart Racing');
    expect(screen.getByRole('radio', { name: 'Puzzle' })).toBeChecked();
  });

  it('picks the game asked for while the form is already open, and keeps the title', async () => {
    answer();
    const user = userEvent.setup();
    const view = await renderSetup();
    await user.type(await screen.findByLabelText('Stream title'), 'Ranked grind');
    await user.press(screen.getByRole('radio', { name: 'Ringward' }));

    setSearchParams({ game: PUZZLE.id });
    await view.rerender(<StreamSetup />);
    expect(await screen.findByRole('radio', { name: 'Puzzle' })).toBeChecked();
    expect(screen.getByLabelText('Stream title')).toHaveDisplayValue('Ranked grind');
    // Cleared, so asking for the same game again works.
    expect(mockRouter.setParams).toHaveBeenCalledWith({ game: undefined });
  });

  it('says so when creating fails, and keeps the form', async () => {
    answer({ insert: () => ({ error: { message: 'network' } }) });
    const user = userEvent.setup();
    await renderSetup();

    await user.type(await screen.findByLabelText('Stream title'), 'Ranked grind');
    await user.press(screen.getByRole('radio', { name: 'Ringward' }));
    await user.press(screen.getByRole('button', { name: 'Next: connect OBS' }));

    await waitFor(() => expect(screen.getByText(/Couldn.t create your stream/)).toBeOnTheScreen());
    expect(screen.getByRole('button', { name: 'Next: connect OBS' })).toBeEnabled();
  });

  it('checks the title: required, at most 140 characters, spaces trimmed', () => {
    expect(titleError('   ')).toBe('Give your stream a title.');
    expect(titleError('x'.repeat(140))).toBeNull();
    expect(titleError(` ${'x'.repeat(140)} `)).toBeNull();
    expect(titleError('x'.repeat(141))).toBe('Keep it to 140 characters.');
  });
});
