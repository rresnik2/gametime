import { ActionRailButton } from '@/features/viewer-actions/action-sheet';
import type { GameControlProps } from '@/features/viewer-actions/game-actions';

import { RaidSheet } from './raid-sheet';
import { useRaid } from './use-raid';

/** Ringward's Raid button and sheet (P3-APP-15, hi-fi RD1 to RD6). No button while the streamer has raids off. */
export function RaidControl(props: GameControlProps) {
  const { streamId, streamerName, reducedMotion, session, patchSession, viewerId, open, onOpen, onClose, onSignedOut } = props;
  const raid = useRaid(streamId, viewerId, patchSession, onSignedOut);

  const label =
    raid.round.state === 'playing' ? 'Raid Ringward, round on' : raid.round.state === 'over' ? 'Raid, next round soon' : 'Raid Ringward';
  return (
    <>
      {session.raidsEnabled ? (
        <ActionRailButton title="Raid" icon="locate" label={label} hint="Throws a cannonball into the game" onPress={onOpen} />
      ) : null}
      {/* Stays open when raids go off under it, to say so. */}
      <RaidSheet
        visible={open}
        raid={raid}
        raidsEnabled={session.raidsEnabled}
        streamerName={streamerName}
        reducedMotion={reducedMotion}
        onClose={onClose}
      />
    </>
  );
}
