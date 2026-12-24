import { router } from 'expo-router';

import { Button } from '@/components/ui/button';
import { ScreenPlaceholder } from '@/components/ui/screen-placeholder';

/** The game page (hi-fi D3). Discover's tiles open it; P3-APP-09 (#47) builds it. */
export default function GameScreen() {
  return (
    <ScreenPlaceholder
      title="Game page"
      description="This game's live streams will be here soon. For now, find them in Discover's Live now row."
      phase="Phase 3 (P3-APP-09)">
      <Button
        label="Back to Discover"
        variant="secondary"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/discover'))}
      />
    </ScreenPlaceholder>
  );
}
