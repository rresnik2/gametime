import { act, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { clearAuthorCache } from '@/features/chat/api';
import { useChat, type SendResult } from '@/features/chat/use-chat';
import { showProfileEdit } from '@/features/profile/edit-api';
import { blockUser, unblockUser } from '@/features/safety/api';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult, type TableQuery } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);

type Chat = ReturnType<typeof useChat>;
let latest: Chat;

function Harness({ streamId, active }: { streamId: string; active: boolean }) {
  const chat = useChat(streamId, active);
  useEffect(() => {
    latest = chat;
  });
  return (
    <>
      <Text testID="status">{chat.status}</Text>
      <Text testID="messages">{chat.messages.map((m) => `${m.username}: ${m.text}`).join(' | ')}</Text>
    </>
  );
}

const historyRows = [
  // Newest first, as the query asks for.
  { id: 2, stream_id: 's1', user_id: 'u2', text: 'nice block', created_at: '2026-12-12T20:00:02Z', profiles: { username: 'kartqueen', avatar_url: null } },
  { id: 1, stream_id: 's1', user_id: 'u1', text: 'hi', created_at: '2026-12-12T20:00:01Z', profiles: { username: 'nightowl', avatar_url: null } },
];

function answerProfiles() {
  fakeSupabase.onTable('profiles', (q: TableQuery) => {
    const id = q.filters.find((f) => f.column === 'id')?.value;
    return { data: { username: id === 'me' ? 'sudip' : `user_${id}`, avatar_url: null } };
  });
}

beforeEach(() => {
  clearAuthorCache();
});

it('loads the history oldest first, then adds live messages for this stream only', async () => {
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />);

  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
  expect(screen.getByTestId('messages')).toHaveTextContent('nightowl: hi | kartqueen: nice block', { exact: false });
  expect(fakeSupabase.unanswered).toEqual([]);

  await act(async () => {
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 3, stream_id: 's1', user_id: 'u3', text: 'gg', created_at: '2026-12-12T20:00:03Z' });
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 4, stream_id: 'other', user_id: 'u4', text: 'wrong stream', created_at: '2026-12-12T20:00:04Z' });
  });
  await waitFor(() => expect(screen.getByTestId('messages')).toHaveTextContent('user_u3: gg', { exact: false }));
  expect(screen.getByTestId('messages')).not.toHaveTextContent('wrong stream', { exact: false });
  // A live message counts as new for the collapsed overlay; history doesn't.
  expect(latest.arrivedAt.has(3)).toBe(true);
  expect(latest.arrivedAt.has(1)).toBe(false);

  await act(async () => {
    fakeSupabase.realtime('chat_messages', 'DELETE', { id: 1 });
  });
  expect(screen.getByTestId('messages')).not.toHaveTextContent('nightowl: hi', { exact: false });
});

it('hides messages from accounts the viewer blocked, in history and live', async () => {
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  fakeSupabase.onTable('blocks', { data: [{ blocked_id: 'u2' }] });
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });

  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
  expect(screen.getByTestId('messages')).toHaveTextContent('nightowl: hi', { exact: false });
  expect(screen.getByTestId('messages')).not.toHaveTextContent('nice block', { exact: false });

  await act(async () => {
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 5, stream_id: 's1', user_id: 'u2', text: 'still blocked', created_at: '2026-12-12T20:00:05Z' });
  });
  expect(screen.getByTestId('messages')).not.toHaveTextContent('still blocked', { exact: false });
});

it('holds live messages until the block list has loaded, then leaves out blocked people', async () => {
  let blocksLoaded!: (r: FakeResult) => void;
  fakeSupabase.onTable('chat_messages', { data: [] });
  fakeSupabase.onTable('blocks', () => new Promise<FakeResult>((resolve) => (blocksLoaded = resolve)));
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
  await waitFor(() => expect(fakeSupabase.calls.from.some((q) => q.table === 'blocks')).toBe(true));

  await act(async () => {
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 5, stream_id: 's1', user_id: 'u2', text: 'from a blocked person', created_at: '2026-12-12T20:00:05Z' });
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 6, stream_id: 's1', user_id: 'u3', text: 'gg', created_at: '2026-12-12T20:00:06Z' });
  });
  expect(latest.messages).toEqual([]);

  await act(async () => blocksLoaded({ data: [{ blocked_id: 'u2' }] }));
  await waitFor(() => expect(latest.messages.map((m) => m.text)).toEqual(['gg']));
  expect(latest.arrivedAt.has(6)).toBe(true);
});

it('shows nobody while the block list fails to load', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  fakeSupabase.onTable('blocks', { error: { message: 'offline' } });
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('error'));
  await act(async () => {
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 5, stream_id: 's1', user_id: 'u2', text: 'hello', created_at: '2026-12-12T20:00:05Z' });
  });
  expect(latest.messages).toEqual([]);
  warn.mockRestore();
});

it('reads the history again when the channel reconnects, and keeps the chat if that fails', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />);
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));

  const missed = { id: 3, stream_id: 's1', user_id: 'u3', text: 'sent while offline', created_at: '2026-12-12T20:00:03Z', profiles: { username: 'nova', avatar_url: null } };
  fakeSupabase.onTable('chat_messages', { data: [missed, ...historyRows] });
  await act(async () => fakeSupabase.channelStatus('SUBSCRIBED'));
  await waitFor(() => expect(latest.messages.map((m) => m.id)).toEqual([1, 2, 3]));

  fakeSupabase.onTable('chat_messages', { error: { message: 'offline' } });
  await act(async () => fakeSupabase.channelStatus('SUBSCRIBED'));
  expect(screen.getByTestId('status')).toHaveTextContent('ready');
  expect(latest.messages).toHaveLength(3);
  warn.mockRestore();
});

it('drops a message that was deleted while the channel was down, and keeps the rest', async () => {
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />);
  await waitFor(() => expect(latest.messages.map((m) => m.id)).toEqual([1, 2]));

  // A moderator deleted message 1. A live message arrives after the new read is sent, before it answers.
  let answer!: (r: FakeResult) => void;
  fakeSupabase.onTable('chat_messages', () => new Promise<FakeResult>((resolve) => (answer = resolve)));
  await act(async () => fakeSupabase.channelStatus('SUBSCRIBED'));
  await act(async () => {
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 3, stream_id: 's1', user_id: 'u3', text: 'gg', created_at: '2026-12-12T20:00:03Z' });
  });
  await waitFor(() => expect(latest.messages.map((m) => m.id)).toEqual([1, 2, 3]));
  await act(async () => answer({ data: [historyRows[0]] }));
  expect(latest.messages.map((m) => m.id)).toEqual([2, 3]);
});

it("doesn't bring back a message deleted while the history was loading", async () => {
  let answer!: (r: FakeResult) => void;
  fakeSupabase.onTable('chat_messages', () => new Promise<FakeResult>((resolve) => (answer = resolve)));
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />);
  await waitFor(() => expect(answer).toBeDefined());
  await act(async () => fakeSupabase.realtime('chat_messages', 'DELETE', { id: 1 }));
  await act(async () => answer({ data: historyRows }));
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
  expect(latest.messages.map((m) => m.id)).toEqual([2]);
});

it('only listens while active: the channel closes when the card leaves the screen', async () => {
  fakeSupabase.onTable('chat_messages', { data: [] });
  const view = await renderWithApp(<Harness streamId="s1" active={false} />);
  expect(fakeSupabase.openChannels).toEqual([]);
  expect(screen.getByTestId('status')).toHaveTextContent('idle');

  await view.rerender(<Harness streamId="s1" active />);
  await waitFor(() => expect(fakeSupabase.openChannels).toHaveLength(1));
  expect(fakeSupabase.openChannels[0]).toMatch(/^chat-s1-/);

  await view.rerender(<Harness streamId="s1" active={false} />);
  expect(fakeSupabase.openChannels).toEqual([]);
});

it('shows the error state when the history fails, and retries', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeSupabase.onTable('chat_messages', { error: { message: 'offline' } });
  await renderWithApp(<Harness streamId="s1" active />);
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('error'));

  fakeSupabase.onTable('chat_messages', { data: historyRows });
  await act(async () => latest.retry());
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
});

describe('send', () => {
  it('asks a signed-out viewer to sign in, without calling the server', async () => {
    fakeSupabase.onTable('chat_messages', { data: [] });
    await renderWithApp(<Harness streamId="s1" active />);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));

    let result: SendResult | undefined;
    await act(async () => {
      result = await latest.send('hello');
    });
    expect(result).toEqual({ ok: false, reason: 'signed-out' });
    expect(fakeSupabase.calls.from.filter((q) => q.action === 'insert')).toEqual([]);
  });

  it('posts the trimmed text as the viewer and shows it straight away', async () => {
    fakeSupabase.onTable('chat_messages', (q: TableQuery) =>
      q.action === 'insert'
        ? { data: { id: 9, stream_id: 's1', user_id: 'me', text: 'hello 🔥', created_at: '2026-12-12T20:01:00Z' } }
        : { data: [] },
    );
    fakeSupabase.onTable('blocks', { data: [] });
    answerProfiles();
    await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));

    let result: SendResult | undefined;
    await act(async () => {
      result = await latest.send('  hello 🔥  ');
    });
    expect(result).toEqual({ ok: true });
    const insert = fakeSupabase.calls.from.find((q) => q.action === 'insert');
    expect(insert?.values).toEqual({ stream_id: 's1', user_id: 'me', text: 'hello 🔥' });
    expect(screen.getByTestId('messages')).toHaveTextContent('sudip: hello 🔥', { exact: false });

    // Realtime delivers the same message again: it shows once.
    await act(async () => {
      fakeSupabase.realtime('chat_messages', 'INSERT', { id: 9, stream_id: 's1', user_id: 'me', text: 'hello 🔥', created_at: '2026-12-12T20:01:00Z' });
    });
    expect(latest.messages.filter((m) => m.id === 9)).toHaveLength(1);
  });

  it('sends under your new username after you change it', async () => {
    let id = 0;
    fakeSupabase.onTable('chat_messages', (q: TableQuery) =>
      q.action === 'insert'
        ? { data: { id: ++id, stream_id: 's1', user_id: 'me', text: 'hello', created_at: `2026-12-12T20:01:0${id}Z` } }
        : { data: [] },
    );
    fakeSupabase.onTable('blocks', { data: [] });
    answerProfiles();
    await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    await act(async () => void (await latest.send('hello')));
    await act(async () => showProfileEdit('me', { username: 'new_me', bio: null, avatarUrl: null, games: [] }));
    await act(async () => void (await latest.send('hello')));
    expect(latest.messages.map((m) => m.username)).toEqual(['sudip', 'new_me']);
  });

  it("doesn't add a message to the next stream's chat when the viewer moved on while it was sending", async () => {
    let sent!: (r: FakeResult) => void;
    fakeSupabase.onTable('chat_messages', (q: TableQuery) =>
      q.action === 'insert' ? new Promise<FakeResult>((resolve) => (sent = resolve)) : { data: [] },
    );
    fakeSupabase.onTable('blocks', { data: [] });
    answerProfiles();
    const view = await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));

    let sending!: Promise<SendResult>;
    await act(async () => {
      sending = latest.send('for stream one');
    });
    await view.rerender(<Harness streamId="s2" active />);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    await act(async () => {
      sent({ data: { id: 9, stream_id: 's1', user_id: 'me', text: 'for stream one', created_at: '2026-12-12T20:01:00Z' } });
      await sending;
    });
    expect(await sending).toEqual({ ok: true });
    expect(latest.messages).toEqual([]);
    expect(latest.arrivedAt.has(9)).toBe(false);
  });

  it.each([
    [{ code: 'P0001', message: 'That word is filtered in this chat.' }, 'That word is filtered in this chat.'],
    [{ code: '42501', message: 'new row violates row-level security policy' }, "You can't chat in this stream."],
    [{ message: 'Failed to fetch' }, "Your message didn't send. Check your connection and try again."],
  ])('explains a refused send (%o)', async (error, text) => {
    fakeSupabase.onTable('chat_messages', (q: TableQuery) => (q.action === 'insert' ? { error } : { data: [] }));
    fakeSupabase.onTable('blocks', { data: [] });
    answerProfiles();
    await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));

    let result: SendResult | undefined;
    await act(async () => {
      result = await latest.send('hello');
    });
    expect(result).toEqual({ ok: false, reason: 'error', message: text });
  });
});

it('keeps someone hidden who was blocked while an older block list was loading (P3-APP-11)', async () => {
  let blocksLoaded!: (r: FakeResult) => void;
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  fakeSupabase.onTable('blocks', (q: TableQuery) =>
    q.action === 'select' ? new Promise<FakeResult>((resolve) => (blocksLoaded = resolve)) : { error: null },
  );
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
  await waitFor(() => expect(fakeSupabase.calls.from.some((q) => q.table === 'blocks')).toBe(true));
  await act(async () => {
    await blockUser('me', 'u1');
  });
  await act(async () => blocksLoaded({ data: [] }));
  await waitFor(() => expect(latest.messages.map((m) => m.user_id)).toEqual(['u2']));
});

it('hides someone blocked while the chat is open, now and from then on (P3-APP-11)', async () => {
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  fakeSupabase.onTable('blocks', (q: TableQuery) => (q.action === 'select' ? { data: [] } : { error: null }));
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('me') });
  await waitFor(() => expect(screen.getByTestId('messages')).toHaveTextContent('nightowl: hi', { exact: false }));

  await act(async () => {
    await blockUser('me', 'u1');
  });
  expect(screen.getByTestId('messages')).not.toHaveTextContent('nightowl', { exact: false });
  expect(screen.getByTestId('messages')).toHaveTextContent('kartqueen: nice block', { exact: false });

  await act(async () => {
    fakeSupabase.realtime('chat_messages', 'INSERT', { id: 5, stream_id: 's1', user_id: 'u1', text: 'still here', created_at: '2026-12-12T20:00:05Z' });
  });
  expect(screen.getByTestId('messages')).not.toHaveTextContent('still here', { exact: false });
});

it("doesn't carry one account's blocks and unblocks over to the next account (P3-APP-11)", async () => {
  // A has nobody blocked; B has u2 blocked.
  fakeSupabase.onTable('chat_messages', { data: historyRows });
  fakeSupabase.onTable('blocks', (q: TableQuery) => {
    if (q.action !== 'select') return { error: null };
    return { data: q.filters.some((f) => f.value === 'account-b') ? [{ blocked_id: 'u2' }] : [] };
  });
  answerProfiles();
  await renderWithApp(<Harness streamId="s1" active />, { session: fakeSession('account-a') });
  await waitFor(() => expect(latest.messages.map((m) => m.user_id)).toEqual(['u1', 'u2']));

  // A blocks u1 and unblocks u2, then logs out, and B logs in on the same device.
  await act(async () => {
    await blockUser('account-a', 'u1');
    await unblockUser('account-a', 'u2');
  });
  await act(async () => {
    await fakeSupabase.client.auth.signOut();
  });
  await waitFor(() => expect(latest.messages.map((m) => m.user_id)).toEqual(['u1', 'u2']));
  await act(async () => fakeSupabase.signIn(fakeSession('account-b')));
  await waitFor(() => expect(latest.messages.map((m) => m.user_id)).toEqual(['u1']));
  expect(latest.viewerId).toBe('account-b');
});
