import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import TooYoungScreen from '@/app/auth/too-young';
import { GoLiveGate } from '@/features/go-live/go-live-gate';
import { mockRouter } from '@/test/expo-router';
import { birthDateForAge } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type TableQuery } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
jest.mock('@/components/ui/birth-date-input', () => jest.requireActual('@/test/birth-date-input'));

const USER = 'user-1';

/** `account_details` with this birth date (null: the account has none yet). */
function accountDetails(birthDate: string | null) {
  fakeSupabase.onTable('account_details', (q: TableQuery) =>
    q.action === 'select' ? { data: birthDate ? { birth_date: birthDate } : null } : { error: null },
  );
}

const renderGate = (signedIn = true) =>
  renderWithApp(
    <GoLiveGate>
      <Text>Go Live setup</Text>
    </GoLiveGate>,
    { session: signedIn ? fakeSession(USER) : null },
  );

describe('13+ screen (A3)', () => {
  it('explains the age limit and goes back to the feed', async () => {
    const user = userEvent.setup();
    await render(<TooYoungScreen />);

    expect(screen.getByRole('header', { name: "You can't use GameTime yet" })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'OK' }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
  });
});

describe('Go Live gate (G0, P2-APP-02)', () => {
  it('asks a signed-out visitor to sign up', async () => {
    const user = userEvent.setup();
    await renderGate(false);

    expect(await screen.findByRole('header', { name: 'Sign up to go live' })).toBeOnTheScreen();
    expect(screen.queryByText('Go Live setup')).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Sign up' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/sign-up');
  });

  it('opens Go Live for a streamer aged 16 or over', async () => {
    accountDetails(birthDateForAge(16));
    await renderGate();

    expect(await screen.findByText('Go Live setup')).toBeOnTheScreen();
    // Only the viewer's own row is read.
    expect(fakeSupabase.calls.from[0].filters).toEqual([{ op: 'eq', column: 'user_id', value: USER }]);
  });

  it('keeps 13–15-year-olds out without showing their birth date', async () => {
    const birthDate = birthDateForAge(15);
    accountDetails(birthDate);
    await renderGate();

    expect(await screen.findByRole('header', { name: 'Streaming is for 16+' })).toBeOnTheScreen();
    expect(screen.queryByText('Go Live setup')).not.toBeOnTheScreen();
    expect(screen.queryByText(new RegExp(birthDate.slice(0, 4)))).not.toBeOnTheScreen();
  });

  it('offers to try again when the birth date fails to load', async () => {
    fakeSupabase.onTable('account_details', { error: { message: 'offline' } });
    const user = userEvent.setup();
    await renderGate();

    expect(await screen.findByRole('header', { name: "Couldn't load Go Live" })).toBeOnTheScreen();
    accountDetails(birthDateForAge(30));
    await user.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Go Live setup')).toBeOnTheScreen();
  });

  describe('an account with no birth date', () => {
    it('saves the birth date once, then opens Go Live', async () => {
      let saved: string | null = null;
      fakeSupabase.onTable('account_details', (q) => {
        if (q.action === 'insert') {
          saved = (q.values as { birth_date: string }).birth_date;
          return { error: null };
        }
        return { data: saved ? { birth_date: saved } : null };
      });
      const birthDate = birthDateForAge(18);
      const user = userEvent.setup();
      await renderGate();

      expect(await screen.findByRole('header', { name: 'Add your birth date' })).toBeOnTheScreen();
      await user.type(screen.getByLabelText('Birth date'), birthDate);
      await user.press(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Go Live setup')).toBeOnTheScreen();
      expect(fakeSupabase.calls.from.find((q) => q.action === 'insert')?.values).toEqual({
        user_id: USER,
        birth_date: birthDate,
      });
    });

    it('refuses an under-13 date, remembers it and saves nothing', async () => {
      accountDetails(null);
      const user = userEvent.setup();
      await renderGate();

      await screen.findByRole('header', { name: 'Add your birth date' });
      await user.type(screen.getByLabelText('Birth date'), birthDateForAge(12));
      await user.press(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('GameTime is for ages 13 and up.')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
      expect(fakeSupabase.calls.from.some((q) => q.action === 'insert')).toBe(false);
      expect(await AsyncStorage.getItem('gametime.failedAgeCheck')).not.toBeNull();
    });

    it('treats the database refusing the age (check_violation) as under 13', async () => {
      fakeSupabase.onTable('account_details', (q) =>
        q.action === 'insert' ? { error: { message: 'too young', code: '23514' } } : { data: null },
      );
      const user = userEvent.setup();
      await renderGate();

      await screen.findByRole('header', { name: 'Add your birth date' });
      await user.type(screen.getByLabelText('Birth date'), birthDateForAge(14));
      await user.press(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('GameTime is for ages 13 and up.')).toBeOnTheScreen();
      await waitFor(async () => expect(await AsyncStorage.getItem('gametime.failedAgeCheck')).not.toBeNull());
    });

    it('stays locked on a device that already failed the check', async () => {
      await AsyncStorage.setItem('gametime.failedAgeCheck', '2999-01-01');
      accountDetails(null);
      await renderGate();

      expect(await screen.findByText('GameTime is for ages 13 and up.')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });
  });
});
