import { router } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { OmenControl } from '@/features/omens/omen-control';
import { RaidControl } from '@/features/raids/raid-control';

import type { GameSession } from './api';
import { useGameSession } from './use-game-session';

/** What an original game's rail button and sheet get. */
export type GameControlProps = {
  streamId: string;
  streamerName: string;
  reducedMotion: boolean;
  session: GameSession;
  /** Applies a switch the host changed, before the session is read again. */
  patchSession: (changes: Partial<GameSession>) => void;
  viewerId: string | undefined;
  /** Whether the sheet is up; opening it signed out goes to sign-up instead. */
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSignedOut: () => void;
};

type Props = Pick<GameControlProps, 'streamId' | 'streamerName' | 'reducedMotion'>;

/** The rail's button for the original game on screen: Raid for Ringward, Omen for The Biosphere Realm. */
export function GameActions(props: Props) {
  const { session: auth } = useAuth();
  const { session, patch } = useGameSession(props.streamId);
  const [open, setOpen] = useState(false);
  const onClose = useCallback(() => setOpen(false), []);
  const onSignedOut = useCallback(() => {
    setOpen(false);
    router.push('/auth/sign-up');
  }, []);

  const Control = session?.slug === 'ringward' ? RaidControl : session?.slug === 'the-biosphere-realm' ? OmenControl : null;
  if (!session || !Control) return null;
  return (
    <Control
      {...props}
      session={session}
      patchSession={patch}
      viewerId={auth?.user.id}
      open={open && !!auth}
      onOpen={() => (auth ? setOpen(true) : onSignedOut())}
      onClose={onClose}
      onSignedOut={onSignedOut}
    />
  );
}
