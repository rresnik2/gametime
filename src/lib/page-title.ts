const TITLES: Record<string, string> = {
  '/': 'Live',
  '/discover': 'Discover',
  '/go-live': 'Go live',
  '/profile': 'Profile',
  '/profile/edit': 'Edit profile',
  '/onboarding': 'Pick your games',
  '/auth/sign-up': 'Create account',
  '/auth/log-in': 'Log in',
  '/auth/too-young': "You can't use GameTime yet",
  '/settings': 'Settings',
  '/settings/blocked': 'Blocked accounts',
  '/settings/chat-filters': 'Chat filters',
  '/legal/terms': 'Terms',
  '/legal/community-guidelines': 'Community Guidelines',
};

/** The browser tab's title, which screen readers say first on a new page (WCAG 2.4.2). */
export function pageTitle(pathname: string): string {
  const [, area, name] = pathname.split('/');
  const title = TITLES[pathname] ?? (area === 'u' && name ? `@${name}` : area === 'game' ? 'Game' : undefined);
  return title ? `${title} · GameTime` : 'GameTime';
}
