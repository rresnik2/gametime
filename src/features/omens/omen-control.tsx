import { ActionRailButton } from '@/features/viewer-actions/action-sheet';
import type { GameControlProps } from '@/features/viewer-actions/game-actions';

import { OmenSheet } from './omen-sheet';
import { useOmens } from './use-omens';

/** The Biosphere Realm's Omen button and sheet (P3-APP-16, hi-fi OM1 to OM4). No button while omens are off. */
export function OmenControl(props: GameControlProps) {
  const { streamId, streamerName, reducedMotion, session, patchSession, viewerId, open, onOpen, onClose, onSignedOut } = props;
  const omens = useOmens(streamId, viewerId, patchSession, onSignedOut);
  return (
    <>
      {session.omensEnabled ? (
        <ActionRailButton title="Omen" icon="sparkles" label="Send an omen" hint="Changes a kingdom's fortune in the game" onPress={onOpen} />
      ) : null}
      {/* Stays open when omens go off under it, to say so. */}
      <OmenSheet
        visible={open}
        omens={omens}
        omensEnabled={session.omensEnabled}
        chaosEnabled={session.chaosEnabled}
        streamerName={streamerName}
        reducedMotion={reducedMotion}
        onClose={onClose}
      />
    </>
  );
}
