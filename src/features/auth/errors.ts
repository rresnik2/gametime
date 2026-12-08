import { isAuthApiError, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

export type AuthField = 'email' | 'password' | 'username' | 'form';
export type AuthProblem = {
  field: AuthField;
  message: string;
  /**
   * The database refused the new profile: a username taken since the check, or an age the
   * database rejects. The caller re-checks the username to tell which.
   */
  profileRejected?: boolean;
};

export const NETWORK_MESSAGE = "Can't reach GameTime. Check your connection and try again.";

function looksLikeNetworkFailure(error: unknown): boolean {
  if (isAuthRetryableFetchError(error)) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /network request failed|failed to fetch|load failed|networkerror/i.test(message);
}

/** Turn a Supabase Auth error from sign-up into a message for the right field. */
export function signUpProblem(error: unknown): AuthProblem {
  if (looksLikeNetworkFailure(error)) return { field: 'form', message: NETWORK_MESSAGE };
  if (isAuthError(error)) {
    switch (error.code) {
      case 'user_already_exists':
      case 'email_exists':
        return { field: 'email', message: 'An account with this email already exists. Log in instead.' };
      case 'email_address_invalid':
        return { field: 'email', message: 'Enter a valid email address.' };
      case 'weak_password':
        return { field: 'password', message: 'Choose a stronger password: at least 8 characters, harder to guess.' };
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return { field: 'form', message: 'Too many attempts. Wait a minute and try again.' };
      case 'signup_disabled':
        return { field: 'form', message: 'Sign-up is turned off right now.' };
    }
    // The profile trigger failed: a username taken since the check, or an age the database refuses.
    if (isAuthApiError(error) && /database error saving new user/i.test(error.message)) {
      return { field: 'form', message: "Couldn't create your account. Try again.", profileRejected: true };
    }
  }
  return { field: 'form', message: "Couldn't create your account. Try again." };
}

/** Log-in errors. Wrong email and wrong password share one message, so accounts stay private. */
export function logInProblem(error: unknown): AuthProblem {
  if (looksLikeNetworkFailure(error)) return { field: 'form', message: NETWORK_MESSAGE };
  if (isAuthError(error)) {
    switch (error.code) {
      case 'invalid_credentials':
        return { field: 'form', message: 'Email or password is wrong.' };
      case 'email_not_confirmed':
        return { field: 'form', message: 'Confirm your email first: open the link we sent you.' };
      case 'over_request_rate_limit':
        return { field: 'form', message: 'Too many attempts. Wait a minute and try again.' };
    }
  }
  return { field: 'form', message: "Couldn't log you in. Try again." };
}
