// Shared-secret checks for functions called by machines (EventBridge, pg_cron), not the app.

const encoder = new TextEncoder();

/** Compares secrets without leaking where they differ (hashing first evens out lengths). */
export async function secretsMatch(given: string | null, expected: string): Promise<boolean> {
  if (!given || !expected) return false;
  const [a, b] = await Promise.all(
    [given, expected].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(s)))),
  );
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
