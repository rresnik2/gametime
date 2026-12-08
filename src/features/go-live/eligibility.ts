import { ageOn, STREAMING_AGE } from '@/features/auth/validation';

/**
 * Who may open Go Live (P2-APP-02, decision 005). The database's `can_stream()` enforces the
 * same rule when a stream is created; this only decides which screen to show.
 */
export type StreamEligibility = 'signed-out' | 'needs-birth-date' | 'too-young' | 'eligible';

export function streamEligibility(signedIn: boolean, birthDate: string | null, today: Date): StreamEligibility {
  if (!signedIn) return 'signed-out';
  if (!birthDate) return 'needs-birth-date';
  return ageOn(birthDate, today) < STREAMING_AGE ? 'too-young' : 'eligible';
}
