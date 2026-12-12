import { GoLiveGate } from '@/features/go-live/go-live-gate';
import { StreamSetup } from '@/features/go-live/stream-setup';

/** Go Live (wireframes G0–G1): the 16+ gate, then stream setup (P3-APP-01). */
export default function GoLiveScreen() {
  return (
    <GoLiveGate>
      <StreamSetup />
    </GoLiveGate>
  );
}
