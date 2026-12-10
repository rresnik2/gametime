import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthApiError } from '@supabase/supabase-js';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';

import SignUpScreen from '@/app/auth/sign-up';
import { mockRouter } from '@/test/expo-router';
import { birthDateForAge } from '@/test/fixtures';
import { fakeSession, fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
jest.mock('@/components/ui/birth-date-input', () => jest.requireActual('@/test/birth-date-input'));

// The username check waits 400 ms after typing stops.
const CHECK = { timeout: 2000 };

async function fillForm(
  user: ReturnType<typeof userEvent.setup>,
  { birthDate = birthDateForAge(20), agree = true } = {},
) {
  await user.type(screen.getByLabelText('Email'), 'new@gametime.test');
  await user.type(screen.getByLabelText('Password'), 'long-enough-pw');
  await user.type(screen.getByLabelText('Username'), 'NewViewer');
  await user.type(screen.getByLabelText('Birth date'), birthDate);
  if (agree) await user.press(screen.getByRole('checkbox', { name: /I agree/ }));
}

const createAccount = () => screen.getByRole('button', { name: 'Create account' });

describe('sign-up (A2)', () => {
  beforeEach(() => {
    fakeSupabase.onRpc('is_username_available', { data: true });
  });

  it('shows what is wrong with a field once the user leaves it', async () => {
    const user = userEvent.setup();
    await render(<SignUpScreen />);

    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.type(screen.getByLabelText('Password'), 'short');

    expect(screen.getByText('Enter a valid email address.')).toBeOnTheScreen();
    expect(screen.getByText('At least 8 characters.')).toBeOnTheScreen();
    expect(createAccount()).toBeDisabled();
  });

  it('checks the username as it is typed, in lower case', async () => {
    fakeSupabase.onRpc('is_username_available', ({ name } = {}) => ({ data: name !== 'taken_name' }));
    const user = userEvent.setup();
    await render(<SignUpScreen />);

    await user.type(screen.getByLabelText('Username'), 'Taken_Name');
    expect(await screen.findByText('That username is taken.', {}, CHECK)).toBeOnTheScreen();
    expect(fakeSupabase.calls.rpc).toContainEqual({ name: 'is_username_available', args: { name: 'taken_name' } });

    await user.clear(screen.getByLabelText('Username'));
    await user.type(screen.getByLabelText('Username'), 'free_name');
    expect(await screen.findByText('✓ Available', {}, CHECK)).toBeOnTheScreen();
  });

  it('needs the terms ticked before it can create the account', async () => {
    const user = userEvent.setup();
    await render(<SignUpScreen />);

    await fillForm(user, { agree: false });
    await screen.findByText('✓ Available', {}, CHECK);
    expect(createAccount()).toBeDisabled();

    await user.press(screen.getByRole('checkbox', { name: /I agree/ }));
    expect(createAccount()).toBeEnabled();
  });

  it('sends an under-13 to the 13+ screen without creating an account, and remembers it', async () => {
    const user = userEvent.setup();
    await render(<SignUpScreen />);

    await fillForm(user, { birthDate: birthDateForAge(12) });
    await screen.findByText('✓ Available', {}, CHECK);
    await user.press(createAccount());

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/auth/too-young'));
    expect(fakeSupabase.client.auth.signUp).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('gametime.failedAgeCheck')).not.toBeNull();
  });

  it('goes straight to the 13+ screen on a device that already failed the check', async () => {
    await AsyncStorage.setItem('gametime.failedAgeCheck', '2999-01-01');
    await render(<SignUpScreen />);

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/auth/too-young'));
  });

  it('creates the account with the username and birth date, then leaves the auth screens', async () => {
    const birthDate = birthDateForAge(20);
    fakeSupabase.client.auth.signUp.mockResolvedValueOnce({
      data: { user: fakeSession('new-user').user, session: fakeSession('new-user') },
      error: null,
    });
    const user = userEvent.setup();
    await render(<SignUpScreen />);

    await fillForm(user, { birthDate });
    await screen.findByText('✓ Available', {}, CHECK);
    await user.press(createAccount());

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    expect(fakeSupabase.client.auth.signUp).toHaveBeenCalledWith({
      email: 'new@gametime.test',
      password: 'long-enough-pw',
      options: { data: { username: 'newviewer', birth_date: birthDate } },
    });
  });

  it('asks the user to confirm their email when sign-up returns no session', async () => {
    fakeSupabase.client.auth.signUp.mockResolvedValueOnce({
      data: { user: fakeSession('new-user').user, session: null },
      error: null,
    });
    const user = userEvent.setup();
    await render(<SignUpScreen />);

    await fillForm(user);
    await screen.findByText('✓ Available', {}, CHECK);
    await user.press(createAccount());

    expect(await screen.findByText('Check your email')).toBeOnTheScreen();
    // Decision 004: the device's picks wait for this account's first sign-in.
    expect(await AsyncStorage.getItem('gametime.favoritesPendingFor')).toBe('new-user');
  });

  it('puts an error from Supabase Auth under the field it is about', async () => {
    fakeSupabase.client.auth.signUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: new AuthApiError('User already registered', 422, 'user_already_exists'),
    });
    const user = userEvent.setup();
    await render(<SignUpScreen />);

    await fillForm(user);
    await screen.findByText('✓ Available', {}, CHECK);
    await user.press(createAccount());

    expect(await screen.findByText('An account with this email already exists. Log in instead.')).toBeOnTheScreen();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
