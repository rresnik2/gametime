import { act, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { useFeed } from '@/features/feed/use-feed';
import { blockUser } from '@/features/safety/api';
import { feedRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);

function Harness() {
  const feed = useFeed('for_you');
  return <Text testID="items">{feed.items.map((i) => i.streamer_username).join(',')}</Text>;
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
