import { act, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { FEED_PAGE_SIZE } from '@/features/feed/api';
import { useFeed } from '@/features/feed/use-feed';
import { useUsuallyLive } from '@/features/feed/usually-live';
import { blockUser, undoBlock } from '@/features/safety/api';
import { feedRow, usuallyLiveRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);

let feed: ReturnType<typeof useFeed>;

function Harness({ gameId }: { gameId?: string }) {
  const value = useFeed('for_you', true, gameId);
  useEffect(() => {
    feed = value;
  });
  return <Text testID="items">{value.items.map((i) => i.streamer_username).join(',')}</Text>;
}

function UsuallyLiveHarness() {
  const { rows } = useUsuallyLive(true);
  return <Text testID="rows">{rows.map((r) => r.streamer_id).join(',')}</Text>;
}

it("takes a blocked streamer's streams out of the feed at once (P3-APP-11)", async () => {
  fakeSupabase.onRpc('get_feed', {
    data: [
      feedRow({ stream_id: 's1', streamer_id: 'nova-id', streamer_username: 'nova' }),
      feedRow({ stream_id: 's2', streamer_id: 'kq-id', streamer_username: 'kartqueen' }),
    ],
  });
  fakeSupabase.onTable('blocks', { error: null });
  await renderWithApp(<Harness />, { session: fakeSession('me') });
  await waitFor(() => expect(screen.getByTestId('items')).toHaveTextContent('nova,kartqueen'));

  await act(async () => {
    await blockUser('me', 'nova-id');
  });
  expect(screen.getByTestId('items')).toHaveTextContent('kartqueen');
});

it.each([
  ['the main feed', 'get_feed', undefined],
  ["a game's feed (P3-APP-09)", 'get_live_streams', 'game-1'],
])("doesn't bring a streamer back from a page that was requested before the block (P3-APP-11): %s", async (_, rpc, gameId) => {
  const first = Array.from({ length: FEED_PAGE_SIZE }, (_, i) =>
    feedRow({ stream_id: `s${i}`, streamer_id: `id-${i}`, streamer_username: `user${i}`, next_cursor: `c${i}` }),
  );
  let answer!: (r: FakeResult) => void;
  fakeSupabase.onRpc(rpc, () =>
    fakeSupabase.calls.rpc.filter((c) => c.name === rpc).length === 1
      ? { data: first }
      : new Promise<FakeResult>((resolve) => (answer = resolve)),
  );
  fakeSupabase.onTable('blocks', { error: null });
  await renderWithApp(<Harness gameId={gameId} />, { session: fakeSession('me') });
  await waitFor(() => expect(feed.items).toHaveLength(FEED_PAGE_SIZE));

  await act(async () => {
    feed.loadMore();
  });
  await act(async () => {
    await blockUser('me', 'nova-id');
  });
  await act(async () =>
    answer({
      data: [
        feedRow({ stream_id: 'late-1', streamer_id: 'nova-id', streamer_username: 'nova' }),
        feedRow({ stream_id: 'late-2', streamer_id: 'kq-id', streamer_username: 'kartqueen' }),
      ],
    }),
  );
  await waitFor(() => expect(feed.items.at(-1)?.streamer_username).toBe('kartqueen'));
  expect(feed.items.some((i) => i.streamer_id === 'nova-id')).toBe(false);
});

it('takes a blocked streamer out of "Usually live" (P3-APP-11)', async () => {
  fakeSupabase.onRpc('get_usually_live', {
    data: [usuallyLiveRow({ streamer_id: 'nova-id' }), usuallyLiveRow({ streamer_id: 'kq-id' })],
  });
  fakeSupabase.onTable('blocks', { error: null });
  await renderWithApp(<UsuallyLiveHarness />, { session: fakeSession('me') });
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('nova-id,kq-id'));
  await act(async () => {
    await blockUser('me', 'nova-id');
  });
  expect(screen.getByTestId('rows')).toHaveTextContent('kq-id');
  await act(async () => {
    await undoBlock('me', 'nova-id');
  });
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('nova-id,kq-id'));
});
