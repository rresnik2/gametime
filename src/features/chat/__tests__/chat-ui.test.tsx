import { act, render, screen, userEvent } from '@testing-library/react-native';

import type { ChatMessage } from '@/features/chat/chat-list';
import { OVERLAY_SHOW_MS } from '@/features/chat/chat-list';
import { ChatOverlay } from '@/features/chat/chat-overlay';
import { ChatPanel, type ChatState } from '@/features/chat/chat-panel';
import { mockRouter } from '@/test/expo-router';

jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

function msg(id: number, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    stream_id: 's1',
    user_id: `u${id}`,
    username: `viewer${id}`,
    avatar_url: '',
    text: `message ${id}`,
    created_at: new Date(Date.UTC(2026, 11, 12, 20, 0, id)).toISOString(),
    ...overrides,
  };
}

function chatState(overrides: Partial<ChatState> = {}): ChatState {
  return {
    messages: [msg(1), msg(2, { user_id: 'streamer', username: 'pixelpilot', text: 'thanks for watching' })],
    status: 'ready',
    signedIn: true,
    send: jest.fn(async () => ({ ok: true as const })),
    retry: jest.fn(),
    ...overrides,
  };
}

describe('collapsed chat (W1)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows messages that just arrived, then lets them go; history never shows', async () => {
    const now = Date.now();
    const arrivedAt = new Map([[2, now]]);
    await render(
      <ChatOverlay
        messages={[msg(1), msg(2)]}
        arrivedAt={arrivedAt}
        streamerId="streamer"
        reducedMotion={false}
        readOnly={false}
        onOpen={jest.fn()}
      />,
    );
    expect(screen.getByText('message 2', { exact: false })).toBeOnTheScreen();
    expect(screen.queryByText('message 1', { exact: false })).not.toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(OVERLAY_SHOW_MS + 500);
    });
    expect(screen.queryByText('message 2', { exact: false })).not.toBeOnTheScreen();
  });

  it('opens the panel from the messages or the field; no field once the stream ended', async () => {
    const onOpen = jest.fn();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const props = {
      messages: [msg(1)],
      arrivedAt: new Map([[1, Date.now()]]),
      streamerId: 'streamer',
      reducedMotion: true,
      readOnly: false,
      onOpen,
    };
    const view = await render(<ChatOverlay {...props} />);

    await user.press(screen.getByRole('button', { name: 'Open chat' }));
    await user.press(screen.getByRole('button', { name: 'Say something in chat' }));
    expect(onOpen).toHaveBeenCalledTimes(2);

    await view.rerender(<ChatOverlay {...props} readOnly />);
    expect(screen.queryByRole('button', { name: 'Say something in chat' })).not.toBeOnTheScreen();
  });
});

describe('chat panel (W2)', () => {
  it("lists messages and marks the streamer's", async () => {
    await render(<ChatPanel chat={chatState()} streamerId="streamer" readOnly={false} variant="sheet" onClose={jest.fn()} />);
    expect(screen.getByRole('header', { name: 'Chat' })).toBeOnTheScreen();
    expect(screen.getByLabelText('viewer1: message 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('pixelpilot, streamer: thanks for watching')).toBeOnTheScreen();
  });

  it('sends the draft, clears it, and closes with the chevron', async () => {
    const chat = chatState();
    const onClose = jest.fn();
    const user = userEvent.setup();
    await render(<ChatPanel chat={chat} streamerId="streamer" readOnly={false} variant="sheet" onClose={onClose} />);

    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText('Message'), 'gg');
    await user.press(screen.getByRole('button', { name: 'Send' }));
    expect(chat.send).toHaveBeenCalledWith('gg');
    expect(screen.getByLabelText('Message')).toHaveDisplayValue('');

    await user.press(screen.getByRole('button', { name: 'Close chat' }));
    expect(onClose).toHaveBeenCalled();
  });

  it("shows why a send was refused (a streamer's filter) and keeps the draft", async () => {
    const chat = chatState({
      send: jest.fn(async () => ({ ok: false as const, reason: 'error' as const, message: 'That word is filtered in this chat.' })),
    });
    const user = userEvent.setup();
    await render(<ChatPanel chat={chat} streamerId="streamer" readOnly={false} variant="sheet" onClose={jest.fn()} />);

    await user.type(screen.getByLabelText('Message'), 'bad word');
    await user.press(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('That word is filtered in this chat.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Message')).toHaveDisplayValue('bad word');
  });

  it('counts down near the 300-character limit and refuses a longer draft', async () => {
    await render(<ChatPanel chat={chatState()} streamerId="streamer" readOnly={false} variant="docked" />);
    const input = screen.getByLabelText('Message');

    await act(async () => input.props.onChangeText('a'.repeat(260)));
    expect(screen.getByText('40 left')).toBeOnTheScreen();
    await act(async () => input.props.onChangeText('a'.repeat(303)));
    expect(screen.getByText('3 over the limit')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    // Docked: no close button.
    expect(screen.queryByRole('button', { name: 'Close chat' })).not.toBeOnTheScreen();
  });

  it('signed out: no message box, a Sign up button instead', async () => {
    const user = userEvent.setup();
    await render(<ChatPanel chat={chatState({ signedIn: false })} streamerId="streamer" readOnly={false} variant="docked" />);
    expect(screen.queryByLabelText('Message')).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Sign up' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/sign-up');
  });

  it('ended stream: read-only', async () => {
    await render(<ChatPanel chat={chatState()} streamerId="streamer" readOnly variant="docked" />);
    expect(screen.getByText('This stream has ended. Chat is closed.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Message')).not.toBeOnTheScreen();
  });

  it('loading, error with retry, and empty states', async () => {
    const user = userEvent.setup();
    const view = await render(<ChatPanel chat={chatState({ status: 'loading' })} streamerId="s" readOnly={false} variant="docked" />);
    expect(screen.getByLabelText('Loading chat')).toBeOnTheScreen();

    const chat = chatState({ status: 'error' });
    await view.rerender(<ChatPanel chat={chat} streamerId="s" readOnly={false} variant="docked" />);
    await user.press(screen.getByRole('button', { name: 'Try again' }));
    expect(chat.retry).toHaveBeenCalled();

    await view.rerender(<ChatPanel chat={chatState({ messages: [] })} streamerId="s" readOnly={false} variant="docked" />);
    expect(screen.getByText('No messages yet. Say hi!')).toBeOnTheScreen();
  });
});
