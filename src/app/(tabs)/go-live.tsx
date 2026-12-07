import { ScreenPlaceholder } from '@/components/ui/screen-placeholder';
import { GoLiveGate } from '@/features/go-live/go-live-gate';

export default function GoLiveScreen() {
  return (
    <GoLiveGate>
      <ScreenPlaceholder
        title="Go Live"
        description="Name your stream, pick a game, copy your stream key into OBS, then watch your live dashboard."
        phase="Phase 3 (weeks 6–8)"
      />
    </GoLiveGate>
  );
}
