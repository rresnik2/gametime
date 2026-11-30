import { router } from 'expo-router';

/**
 * After signing in, return to where the user came from. The auth screens replace each other
 * (sign-up ⇄ log-in), so the auth stack is always one screen deep and one "back" leaves it.
 */
export function leaveAuth() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
