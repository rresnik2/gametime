import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { askToSignUp, type StreamAction } from '@/features/auth/sign-up-prompt';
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
  /** Whether the sheet is up; opening it signed out asks to sign up instead. */
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** The server says this viewer's session is over. */
  onSignedOut: () => void;
};

type Props = Pick<GameControlProps, 'streamId' | 'streamerName' | 'reducedMotion'> & {
  /** Asked for before signing up (P3-APP-14): the sheet opens by itself once the game is known. */
  resume?: StreamAction;
  onResumed?: () => void;
};

const GAMES = {
  ringward: { Control: RaidControl, action: 'raid', title: 'Sign up to raid' },
  'the-biosphere-realm': { Control: OmenControl, action: 'omen', title: 'Sign up to send omens' },
} as const;

/** The rail's button for the original game on screen: Raid for Ringward, Omen for The Biosphere Realm. */
export function GameActions({ resume, onResumed, ...props }: Props) {
  const { session: auth } = useAuth();
  const { session, patch } = useGameSession(props.streamId);
  const [open, setOpen] = useState(false);
  const onClose = useCallback(() => setOpen(false), []);
  const onSignedOut = useCallback(() => {
    setOpen(false);
    router.push('/auth/sign-up');
  }, []);

  const slug = session?.slug;
  const game = slug === 'ringward' || slug === 'the-biosphere-realm' ? GAMES[slug] : null;
  const resumed = !!auth && !!game && resume === game.action;
  useEffect(() => {
    if (!resumed) return;
    // Once: `onResumed` clears `resume`.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(true);
    onResumed?.();
  }, [resumed, onResumed]);

  if (!session || !game) return null;
  return (
    <game.Control
      {...props}
      session={session}
      patchSession={patch}
      viewerId={auth?.user.id}
      open={open && !!auth}
      onOpen={() => (auth ? setOpen(true) : askToSignUp({ title: game.title, streamId: props.streamId, resume: game.action }))}
      onClose={onClose}
      onSignedOut={onSignedOut}
    />
  );
}
