import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { BackHandler, FlatList, Platform } from 'react-native';

import type { ChatMessage } from '@/features/chat/chat-list';
import { CHAT_KEEP, OVERLAY_SHOW_MS } from '@/features/chat/chat-list';
import { ChatOverlay } from '@/features/chat/chat-overlay';
import { ChatPanel, type ChatState } from '@/features/chat/chat-panel';
import { expoRouterModule, mockRouter } from '@/test/expo-router';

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

  it('opens the panel when the messages are tapped', async () => {
    const onOpen = jest.fn();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(
      <ChatOverlay
        messages={[msg(1)]}
        arrivedAt={new Map([[1, Date.now()]])}
        streamerId="streamer"
        reducedMotion
        onOpen={onOpen}
      />,
    );
    await user.press(screen.getByRole('button', { name: 'Open chat' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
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

  it('sends with Enter on web, but not Shift+Enter or while an input method is open', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    const chat = chatState();
    await render(<ChatPanel chat={chat} streamerId="streamer" readOnly={false} variant="docked" />);
    const box = screen.getByLabelText('Message');
    await fireEvent.changeText(box, 'gg');
    const press = async (more = {}) => {
      const preventDefault = jest.fn();
      await fireEvent(box, 'keyPress', { nativeEvent: { key: 'Enter', ...more }, preventDefault });
      return preventDefault;
    };
    expect(await press({ shiftKey: true })).not.toHaveBeenCalled();
    expect(await press({ isComposing: true })).not.toHaveBeenCalled();
    expect(chat.send).not.toHaveBeenCalled();
    expect(await press()).toHaveBeenCalled();
    expect(chat.send).toHaveBeenCalledWith('gg');
    os.restore();
  });

  it("shows every message inside the feed's list, not only the first ten", async () => {
    const messages = Array.from({ length: 40 }, (_, i) => msg(i + 1));
    const sheet = <ChatPanel chat={chatState({ messages })} streamerId="streamer" readOnly={false} variant="sheet" onClose={jest.fn()} />;
    await render(<FlatList data={['card']} renderItem={() => sheet} />);
    expect(screen.getByLabelText('viewer40: message 40')).toBeOnTheScreen();
  });

  const scrollTo = (y: number, height = 5000) =>
    fireEvent.scroll(screen.getByLabelText('viewer1: message 1'), {
      nativeEvent: { contentOffset: { y }, contentSize: { height }, layoutMeasurement: { height: 400 } },
    });

  it('keeps following the newest message when the list grows while it scrolls there', async () => {
    const props = { streamerId: 'streamer', readOnly: false, variant: 'docked' as const };
    const view = await render(<ChatPanel chat={chatState({ messages: [msg(1), msg(2)] })} {...props} />);
    await scrollTo(100, 600);
    await scrollTo(200, 1300);
    await view.rerender(<ChatPanel chat={chatState({ messages: [msg(1), msg(2), msg(3)] })} {...props} />);
    expect(screen.queryByRole('button', { name: '1 new message, show them' })).not.toBeOnTheScreen();
  });

  it('keeps counting new messages for the pill once the list is full', async () => {
    const full = Array.from({ length: CHAT_KEEP }, (_, i) => msg(i + 1));
    const props = { streamerId: 'streamer', readOnly: false, variant: 'docked' as const };
    const view = await render(<ChatPanel chat={chatState({ messages: full })} {...props} />);
    await scrollTo(4600);
    // Scrolled up, away from the newest message.
    await scrollTo(0);
    const next = [...full.slice(2), msg(CHAT_KEEP + 1), msg(CHAT_KEEP + 2)];
    await view.rerender(<ChatPanel chat={chatState({ messages: next })} {...props} />);
    expect(screen.getByRole('button', { name: '2 new messages, show them' })).toBeOnTheScreen();
  });

  it("Android's back closes the sheet only while its screen is in front", async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    const focus = jest.spyOn(expoRouterModule, 'useIsFocused').mockReturnValue(false);
    const props = { chat: chatState(), streamerId: 'streamer', readOnly: false, variant: 'sheet' as const, onClose: jest.fn() };
    const view = await render(<ChatPanel {...props} />);
    expect(add).not.toHaveBeenCalled();
    focus.mockReturnValue(true);
    await view.rerender(<ChatPanel {...props} />);
    expect(add).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    focus.mockRestore();
    add.mockRestore();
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
