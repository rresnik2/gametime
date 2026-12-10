import { useEffect, useState } from 'react';

import { hasCompletedOnboarding } from '@/features/favorites/store';

/** 'loading' until the device's onboarding flag is read. */
export function useOnboardingStatus(): 'loading' | 'needed' | 'done' {
  const [status, setStatus] = useState<'loading' | 'needed' | 'done'>('loading');
  useEffect(() => {
    let current = true;
    hasCompletedOnboarding()
      .then((done) => current && setStatus(done ? 'done' : 'needed'))
      .catch(() => current && setStatus('done'));
    return () => {
      current = false;
    };
  }, []);
  return status;
}
