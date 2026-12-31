import { act, fireEvent, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform, Pressable, Text } from 'react-native';

import { ChatPanel } from '@/features/chat/chat-panel';
import type { ChatMessage } from '@/features/chat/chat-list';
import { onBlockChange, onBlockUndone, reportReasonText, reportTitle, type ReportTarget } from '@/features/safety/api';
import { BLOCKED_TOAST_MS } from '@/features/safety/blocked-toast';
import { useSafety } from '@/features/safety/safety-provider';
import { BlockedAccountsScreen, ChatFiltersScreen, SettingsScreen } from '@/features/safety/settings-screens';
import { mockRouter } from '@/test/expo-router';
import { birthDateForAge } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const VIEWER = 'viewer-1';
const TROLL = { id: 'troll-id', username: 'troll_42' };
const MESSAGE: ReportTarget = { type: 'chat_message', messageId: 42, user: TROLL };

/** A button that opens the safety UI the way a screen does. */
function Opener({
  action,
  target = MESSAGE,
  onViewProfile,
}: {
  action: 'actions' | 'report' | 'block';
  target?: ReportTarget;
  onViewProfile?: () => void;
}) {
  const safety = useSafety();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        action === 'actions' ? safety.openActions(target, { onViewProfile }) : action === 'report' ? safety.report(target) : safety.block(target.user)
      }>
      <Text>Open</Text>
    </Pressable>
  );
}

describe('report text', () => {
  it('names the target in the title', () => {
    expect(reportTitle({ type: 'stream', streamId: 's', user: TROLL })).toBe('Report stream');
    expect(reportTitle({ type: 'user', user: TROLL })).toBe('Report @troll_42');
    expect(reportTitle(MESSAGE)).toBe('Report message');
  });

  it('puts the reason first and keeps the details inside the 500-character column', () => {
    expect(reportReasonText('Spam or scam', '  ')).toBe('Spam or scam');
    expect(reportReasonText('Spam or scam', ' free skins ')).toBe('Spam or scam: free skins');
    const long = reportReasonText('Something else', 'x'.repeat(600));
    expect(long.length).toBeLessThanOrEqual(500);
  });
});

describe('report flow (R1–R3)', () => {
  it('sends the report with the reason and details, blocks when asked, and says thanks', async () => {
    fakeSupabase.onTable('reports', { error: null });
    fakeSupabase.onTable('blocks', { error: null });
    const heard = jest.fn();
    const off = onBlockChange(heard);
    const user = userEvent.setup();
    await renderWithApp(<Opener action="report" />, { session: fakeSession(VIEWER) });

    await user.press(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText('Report message')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.press(screen.getByRole('radio', { name: 'Harassment or hate' }));
    await user.press(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText('Details (optional)'), 'rude every stream');
    await user.press(screen.getByRole('checkbox', { name: 'Also block troll_42' }));
    await user.press(screen.getByRole('button', { name: 'Submit report' }));

    expect(await screen.findByText('Thanks for telling us')).toBeOnTheScreen();
    const report = fakeSupabase.calls.from.find((q) => q.table === 'reports');
    expect(report?.values).toEqual({ target_type: 'chat_message', target_id: '42', reason: 'Harassment or hate: rude every stream' });
    const block = fakeSupabase.calls.from.find((q) => q.table === 'blocks');
    expect(block?.values).toEqual({ blocker_id: VIEWER, blocked_id: TROLL.id });
    expect(heard).toHaveBeenCalledWith(TROLL.id, true);
    off();
  });

  it('shows the self-harm note', async () => {
    const user = userEvent.setup();
    await renderWithApp(<Opener action="report" />, { session: fakeSession(VIEWER) });
    await user.press(screen.getByRole('button', { name: 'Open' }));
    await user.press(screen.getByRole('radio', { name: 'Self-harm' }));
    expect(screen.getByText('If someone is in danger, contact local emergency services.')).toBeOnTheScreen();
  });

  it('keeps the details and shows an error when sending fails, and does not block', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeSupabase.onTable('reports', { error: { message: 'offline' } });
    const user = userEvent.setup();
    await renderWithApp(<Opener action="report" />, { session: fakeSession(VIEWER) });
    await user.press(screen.getByRole('button', { name: 'Open' }));
    await user.press(screen.getByRole('radio', { name: 'Spam or scam' }));
    await user.press(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText('Details (optional)'), 'link spam');
    await user.press(screen.getByRole('checkbox', { name: 'Also block troll_42' }));
    await user.press(screen.getByRole('button', { name: 'Submit report' }));

    expect(await screen.findByText("Couldn't send. Try again.")).toBeOnTheScreen();
    expect(screen.getByDisplayValue('link spam')).toBeOnTheScreen();
    expect(fakeSupabase.calls.from.some((q) => q.table === 'blocks')).toBe(false);
    warn.mockRestore();
  });
});

describe('menu and block (W4, R0, B1)', () => {
  it('sends signed-out viewers to sign up', async () => {
    const user = userEvent.setup();
    await renderWithApp(<Opener action="actions" />);
    await user.press(screen.getByRole('button', { name: 'Open' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/sign-up');
    expect(screen.queryByText('Report message')).toBeNull();
  });

  it('goes from the menu to "Block troll_42?" and blocks', async () => {
    fakeSupabase.onTable('blocks', { error: null });
    const heard = jest.fn();
    const off = onBlockChange(heard);
    const user = userEvent.setup();
    await renderWithApp(<Opener action="actions" />, { session: fakeSession(VIEWER) });

    await user.press(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText('Message from troll_42')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Block troll_42' }));
    expect(screen.getByText('Block troll_42?')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Block' }));

    await waitFor(() => expect(heard).toHaveBeenCalledWith(TROLL.id, true));
    expect(screen.queryByText('Block troll_42?')).toBeNull();
    off();
  });

  describe('"Blocked troll_42 · Undo"', () => {
    const block = async () => {
      const user = userEvent.setup();
      await renderWithApp(<Opener action="block" />, { session: fakeSession(VIEWER) });
      await user.press(screen.getByRole('button', { name: 'Open' }));
      await user.press(screen.getByRole('button', { name: 'Block' }));
      expect(await screen.findByText('Blocked troll_42')).toBeOnTheScreen();
      return user;
    };
    const undoButton = () => screen.getByRole('button', { name: 'Undo, unblock troll_42' });
    const deletes = () => fakeSupabase.calls.from.filter((q) => q.table === 'blocks' && q.action === 'delete');

    beforeEach(() => fakeSupabase.onTable('blocks', { error: null }));
    afterEach(() => jest.useRealTimers());

    it('takes the block back and tells the screens', async () => {
      const undone = jest.fn();
      const off = onBlockUndone(undone);
      const user = await block();
      await user.press(undoButton());
      await waitFor(() => expect(screen.queryByText('Blocked troll_42')).toBeNull());
      expect(deletes()[0].filters).toEqual([
        { op: 'eq', column: 'blocker_id', value: VIEWER },
        { op: 'eq', column: 'blocked_id', value: TROLL.id },
      ]);
      expect(undone.mock.calls).toEqual([[TROLL.id]]);
      off();
    });

    it('goes after 5 s, and the block stays', async () => {
      jest.useFakeTimers();
      await block();
      expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
      await act(async () => jest.advanceTimersByTime(BLOCKED_TOAST_MS));
      expect(screen.queryByText('Blocked troll_42')).toBeNull();
      expect(deletes()).toHaveLength(0);
    });

    it.each(['isReduceMotionEnabled', 'isScreenReaderEnabled'] as const)('waits to be dismissed when %s', async (setting) => {
      // Set back below by hand: restoring would leave React Native's own mock answering nothing.
      jest.mocked(AccessibilityInfo[setting]).mockResolvedValue(true);
      jest.useFakeTimers();
      const user = await block();
      await act(async () => jest.advanceTimersByTime(BLOCKED_TOAST_MS * 10));
      expect(screen.getByText('Blocked troll_42')).toBeOnTheScreen();
      await user.press(screen.getByRole('button', { name: 'Dismiss' }));
      expect(screen.queryByText('Blocked troll_42')).toBeNull();
      jest.mocked(AccessibilityInfo[setting]).mockResolvedValue(false);
    });

    it('says so when Undo fails, and tries again', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const undone = jest.fn();
      const off = onBlockUndone(undone);
      const user = await block();
      fakeSupabase.onTable('blocks', { error: { message: 'offline' } });
      await user.press(undoButton());
      expect(await screen.findByText("Couldn't unblock troll_42.")).toBeOnTheScreen();
      expect(undone).not.toHaveBeenCalled();
      fakeSupabase.onTable('blocks', { error: null });
      await user.press(screen.getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(undone).toHaveBeenCalledWith(TROLL.id));
      expect(screen.queryByText("Couldn't unblock troll_42.")).toBeNull();
      off();
      warn.mockRestore();
    });

    it('comes after the thank-you when a report also blocks', async () => {
      fakeSupabase.onTable('reports', { error: null });
      const user = userEvent.setup();
      await renderWithApp(<Opener action="report" />, { session: fakeSession(VIEWER) });
      await user.press(screen.getByRole('button', { name: 'Open' }));
      await user.press(screen.getByRole('radio', { name: 'Spam or scam' }));
      await user.press(screen.getByRole('button', { name: 'Next' }));
      await user.press(screen.getByRole('checkbox', { name: 'Also block troll_42' }));
      await user.press(screen.getByRole('button', { name: 'Submit report' }));
      expect(await screen.findByText('Thanks for telling us')).toBeOnTheScreen();
      expect(screen.queryByText('Blocked troll_42')).toBeNull();
      await user.press(screen.getByRole('button', { name: 'Done' }));
      expect(screen.getByText('Blocked troll_42')).toBeOnTheScreen();
    });
  });

  it('swaps the contents of one Modal, so iOS never presents one while another closes', async () => {
    const user = userEvent.setup();
    await renderWithApp(<Opener action="actions" />, { session: fakeSession(VIEWER) });
    await user.press(screen.getByRole('button', { name: 'Open' }));
    const menu = screen.getByTestId('safety-modal');
    await user.press(screen.getByRole('button', { name: 'Report message' }));
    expect(screen.getByText('Why are you reporting this?')).toBeOnTheScreen();
    // The same instance, not a second modal.
    expect(screen.getByTestId('safety-modal')).toBe(menu);
  });

  it('opens the profile only after the menu has closed (iOS)', async () => {
    const onViewProfile = jest.fn();
    const user = userEvent.setup();
    await renderWithApp(<Opener action="actions" onViewProfile={onViewProfile} />, { session: fakeSession(VIEWER) });
    await user.press(screen.getByRole('button', { name: 'Open' }));
    await user.press(screen.getByRole('button', { name: 'View profile' }));
    expect(screen.queryByText('Message from troll_42')).toBeNull();
    expect(onViewProfile).not.toHaveBeenCalled();
    await waitFor(() => expect(onViewProfile).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });

  it('treats "already blocked" as done', async () => {
    fakeSupabase.onTable('blocks', { error: { message: 'duplicate key', code: '23505' } });
    const user = userEvent.setup();
    await renderWithApp(<Opener action="block" />, { session: fakeSession(VIEWER) });
    await user.press(screen.getByRole('button', { name: 'Open' }));
    await user.press(screen.getByRole('button', { name: 'Block' }));
    await waitFor(() => expect(screen.queryByText('Block troll_42?')).toBeNull());
  });

  it('keeps the dialog open with an error when blocking fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeSupabase.onTable('blocks', { error: { message: 'offline' } });
    const user = userEvent.setup();
    await renderWithApp(<Opener action="block" />, { session: fakeSession(VIEWER) });
    await user.press(screen.getByRole('button', { name: 'Open' }));
    await user.press(screen.getByRole('button', { name: 'Block' }));
    expect(await screen.findByText("Couldn't block. Try again.")).toBeOnTheScreen();
    warn.mockRestore();
  });
});

describe('chat message actions (R0)', () => {
  const messages: ChatMessage[] = [
    { id: 1, stream_id: 's', user_id: TROLL.id, username: TROLL.username, avatar_url: '', text: 'rude', created_at: '2026-12-13T10:00:00Z' },
    { id: 2, stream_id: 's', user_id: VIEWER, username: 'me', avatar_url: '', text: 'mine', created_at: '2026-12-13T10:00:01Z' },
  ];
  const chat = {
    messages,
    status: 'ready' as const,
    signedIn: true,
    viewerId: VIEWER,
    send: jest.fn(),
    retry: jest.fn(),
  };

  it("opens the menu on a long-press of someone else's message, not your own", async () => {
    const onMessageActions = jest.fn();
    await render(<ChatPanel chat={chat} streamerId="s" readOnly={false} variant="docked" onMessageActions={onMessageActions} />);

    fireEvent(screen.getByLabelText('troll_42: rude'), 'longPress');
    expect(onMessageActions).toHaveBeenCalledWith(messages[0]);
    expect(screen.getByLabelText('troll_42: rude')).toHaveProp('accessibilityActions');
    expect(screen.getByLabelText('me: mine')).not.toHaveProp('onLongPress');
  });

  it('has a button on web, for the keyboard', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    const onMessageActions = jest.fn();
    const user = userEvent.setup();
    await render(<ChatPanel chat={chat} streamerId="s" readOnly={false} variant="docked" onMessageActions={onMessageActions} />);
    await user.press(screen.getByRole('button', { name: 'Report or block troll_42' }));
    expect(onMessageActions).toHaveBeenCalledWith(messages[0]);
    expect(screen.queryByRole('button', { name: 'Report or block me' })).toBeNull();
    os.restore();
  });
});

describe('Settings (P4) and Blocked accounts (P5)', () => {
  it('shows only About when signed out', async () => {
    await renderWithApp(<SettingsScreen />);
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Blocked accounts' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull();
  });

  it('links to the block list and logs out when signed in', async () => {
    const user = userEvent.setup();
    await renderWithApp(<SettingsScreen />, { session: fakeSession(VIEWER) });
    await user.press(screen.getByRole('link', { name: 'Blocked accounts' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/settings/blocked');
    await user.press(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(fakeSupabase.client.auth.signOut).toHaveBeenCalled());
    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith('/profile'));
  });

  it('lists blocked accounts, unblocks with Undo, and blocks again', async () => {
    fakeSupabase.onTable('blocks', (q) =>
      q.action === 'select'
        ? {
            data: [
              {
                blocked_id: TROLL.id,
                created_at: '2026-12-10T18:00:00Z',
                profile: { username: TROLL.username, avatar_url: null },
              },
            ],
          }
        : { error: null },
    );
    const heard = jest.fn();
    const off = onBlockChange(heard);
    const user = userEvent.setup();
    await renderWithApp(<BlockedAccountsScreen />, { session: fakeSession(VIEWER) });

    expect(await screen.findByText('troll_42')).toBeOnTheScreen();
    expect(screen.getByText('Blocked Dec 10')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Unblock troll_42' }));
    expect(await screen.findByText('Unblocked troll_42')).toBeOnTheScreen();
    const del = fakeSupabase.calls.from.find((q) => q.table === 'blocks' && q.action === 'delete');
    expect(del?.filters).toEqual([
      { op: 'eq', column: 'blocker_id', value: VIEWER },
      { op: 'eq', column: 'blocked_id', value: TROLL.id },
    ]);
    expect(heard).toHaveBeenCalledWith(TROLL.id, false);

    await user.press(screen.getByRole('button', { name: 'Block troll_42 again' }));
    expect(await screen.findByText('troll_42')).toBeOnTheScreen();
    expect(heard).toHaveBeenLastCalledWith(TROLL.id, true);
    off();
  });

  it('says so when nobody is blocked', async () => {
    fakeSupabase.onTable('blocks', { data: [] });
    await renderWithApp(<BlockedAccountsScreen />, { session: fakeSession(VIEWER) });
    expect(await screen.findByText("You haven't blocked anyone.")).toBeOnTheScreen();
  });
});

describe('chat filters (P6, P3-APP-13)', () => {
  it('shows the row in Settings for accounts that can stream', async () => {
    fakeSupabase.onTable('account_details', { data: { birth_date: birthDateForAge(20) } });
    await renderWithApp(<SettingsScreen />, { session: fakeSession(VIEWER) });
    expect(await screen.findByRole('link', { name: 'Chat filters for my streams' })).toBeOnTheScreen();
  });

  it('leaves the row out for 13–15-year-olds', async () => {
    fakeSupabase.onTable('account_details', { data: { birth_date: birthDateForAge(15) } });
    await renderWithApp(<SettingsScreen />, { session: fakeSession(VIEWER) });
    await waitFor(() => expect(fakeSupabase.calls.from.some((q) => q.table === 'account_details')).toBe(true));
    expect(screen.getByRole('link', { name: 'Blocked accounts' })).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Chat filters for my streams' })).toBeNull();
  });

  it('starts from the defaults when there is no row, and saves a switch at once', async () => {
    fakeSupabase.onTable('chat_filters', (q) => (q.action === 'select' ? { data: null } : { error: null }));
    await renderWithApp(<ChatFiltersScreen />, { session: fakeSession(VIEWER) });

    const list = await screen.findByTestId('Hide slurs and insults');
    expect(list).toHaveProp('value', true);
    const links = screen.getByTestId('Hide messages with links');
    expect(links).toHaveProp('value', false);

    fireEvent(links, 'valueChange', true);
    await waitFor(() => expect(screen.getByTestId('Hide messages with links')).toHaveProp('value', true));
    const save = fakeSupabase.calls.from.find((q) => q.table === 'chat_filters' && q.action === 'upsert');
    expect(save?.values).toEqual({ user_id: VIEWER, use_builtin_list: true, block_links: true });
    expect(screen.getByText(/Changes apply to the next message/)).toBeOnTheScreen();
  });

  it('shows the saved values and flips back when saving fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeSupabase.onTable('chat_filters', (q) =>
      q.action === 'select' ? { data: { use_builtin_list: false, block_links: true } } : { error: { message: 'offline' } },
    );
    await renderWithApp(<ChatFiltersScreen />, { session: fakeSession(VIEWER) });

    const list = await screen.findByTestId('Hide slurs and insults');
    expect(list).toHaveProp('value', false);
    fireEvent(list, 'valueChange', true);

    expect(await screen.findByText("Couldn't save. Try again.")).toBeOnTheScreen();
    expect(screen.getByTestId('Hide slurs and insults')).toHaveProp('value', false);
    warn.mockRestore();
  });
});
