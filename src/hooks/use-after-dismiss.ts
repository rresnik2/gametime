import { useCallback, useRef } from 'react';
import { Platform } from 'react-native';

/** Longer than iOS's modal closing animation. */
const DISMISS_FALLBACK_MS = 700;

/**
 * Opening a modal from another one: iOS can refuse to present a modal while another is closing.
 * Close the first, pass what comes next to `afterDismiss`, and give the first `onDismiss`.
 */
export function useAfterDismiss() {
  const next = useRef<(() => void) | null>(null);
  const onDismiss = useCallback(() => {
    const run = next.current;
    next.current = null;
    run?.();
  }, []);
  const afterDismiss = useCallback(
    (run: () => void) => {
      if (Platform.OS !== 'ios') {
        run();
        return;
      }
      next.current = run;
      // In case iOS never reports the dismissal.
      setTimeout(onDismiss, DISMISS_FALLBACK_MS);
    },
    [onDismiss],
  );
  return { onDismiss, afterDismiss };
}
