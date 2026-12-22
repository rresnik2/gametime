import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';

/**
 * A stand-in for `expo-router` in component tests (P2-OPS-03): no navigator, just `router` methods
 * to assert on. Swap it in per test file:
 *
 *   jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
 *
 * `mockRouter`'s functions are cleared before every test (see `src/test/setup.ts`). Set the route's
 * params with `setSearchParams()`.
 */

let searchParams: Record<string, string | undefined> = {};

export const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  dismissTo: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
  setParams: jest.fn(),
};

export function setSearchParams(params: Record<string, string | undefined>) {
  searchParams = params;
}

type PreventRemoveCallback = (options: { data: { action: unknown }; repeat: () => void }) => void;
let preventRemove: { prevent: boolean; callback?: PreventRemoveCallback } = { prevent: false };

/** What `usePreventRemove` last asked for: whether leaving is blocked now. */
export function isLeavingPrevented() {
  return preventRemove.prevent;
}

/**
 * Tries to leave the screen (a back gesture, or `router.back()`), as the navigator would: if the
 * screen prevents it, its callback runs, and `repeat` is the returned mock. Otherwise the screen
 * just goes back.
 */
export function leaveScreen(): jest.Mock {
  const repeat = jest.fn();
  if (preventRemove.prevent && preventRemove.callback) preventRemove.callback({ data: { action: { type: 'GO_BACK' } }, repeat });
  else mockRouter.back();
  return repeat;
}

export function resetMockRouter() {
  searchParams = {};
  preventRemove = { prevent: false };
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  mockRouter.canGoBack.mockImplementation(() => false);
}

/** `<Link href asChild>`: pressing the child pushes (or replaces) the href. */
function Link({ href, replace, asChild, children }: { href: unknown; replace?: boolean; asChild?: boolean; children: ReactNode }) {
  const go = () => (replace ? mockRouter.replace(href) : mockRouter.push(href));
  if (asChild && isValidElement(children)) return cloneElement(children as ReactElement<{ onPress?: () => void }>, { onPress: go });
  return <>{children}</>;
}

function Redirect({ href }: { href: unknown }) {
  mockRouter.replace(href);
  return null;
}

export const expoRouterModule = {
  router: mockRouter,
  useRouter: () => mockRouter,
  useLocalSearchParams: () => searchParams,
  useIsFocused: () => true,
  usePreventRemove: (prevent: boolean, callback?: PreventRemoveCallback) => {
    preventRemove = { prevent, callback };
    return () => undefined;
  },
  Link,
  Redirect,
};
