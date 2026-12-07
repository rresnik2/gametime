import { AuthApiError, AuthRetryableFetchError, AuthWeakPasswordError } from '@supabase/supabase-js';

import { logInProblem, NETWORK_MESSAGE, signUpProblem } from '../errors';

const apiError = (message: string, status: number, code?: string) => new AuthApiError(message, status, code);

describe('sign-up errors', () => {
  it('puts each known error under the right field', () => {
    expect(signUpProblem(apiError('User already registered', 422, 'user_already_exists')).field).toBe('email');
    expect(signUpProblem(new AuthWeakPasswordError('weak', 422, ['length'])).field).toBe('password');
    // Not necessarily the username (the age check can fail too): sign-up re-checks it.
    expect(signUpProblem(apiError('Database error saving new user', 500, 'unexpected_failure'))).toEqual({
      field: 'form',
      message: "Couldn't create your account. Try again.",
      profileRejected: true,
    });
  });

  it('reports network failures plainly', () => {
    expect(signUpProblem(new AuthRetryableFetchError('Failed to fetch', 0)).message).toBe(NETWORK_MESSAGE);
    expect(signUpProblem(new TypeError('Network request failed')).message).toBe(NETWORK_MESSAGE);
  });

  it('falls back to a general message', () => {
    expect(signUpProblem(new Error('boom'))).toEqual({ field: 'form', message: "Couldn't create your account. Try again." });
  });
});

describe('log-in errors', () => {
  it('uses one message for a wrong email or password', () => {
    expect(logInProblem(apiError('Invalid login credentials', 400, 'invalid_credentials')).message).toBe(
      'Email or password is wrong.',
    );
  });

  it('asks to confirm the email when that is the problem', () => {
    expect(logInProblem(apiError('Email not confirmed', 400, 'email_not_confirmed')).message).toMatch(/Confirm your email/);
  });

  it('reports network failures plainly', () => {
    expect(logInProblem(new AuthRetryableFetchError('Failed to fetch', 0)).message).toBe(NETWORK_MESSAGE);
  });
});
