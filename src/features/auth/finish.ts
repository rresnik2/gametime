import { router } from 'expo-router';

import { finishSigningIn } from './sign-up-prompt';

/**
 * After signing in, return to where the user came from. The auth screens replace each other
 * (sign-up ⇄ log-in), so the auth stack is always one screen deep and one "back" leaves it.
 * What a signed-out tap asked for (`askToSignUp`) can be finished from here on.
 */
export function leaveAuth() {
  finishSigningIn();
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
