import { Platform } from 'react-native';

import { getSupabase } from '@/lib/supabase';

/**
 * The streamer's ingest from `create-live-stream` (P3-VID-01): the OBS server URL and stream key.
 * The key is a secret: never log it, put it in an error message or send it anywhere but OBS.
 */
export type Ingest = { ingestUrl: string; streamKey: string };

export type IngestError = 'not-old-enough' | 'failed';

async function callIngest(body: Record<string, string>): Promise<Ingest> {
  const { data, error } = await getSupabase().functions.invoke('create-live-stream', { body });
  if (error) {
    // Only the status goes into the error; the response body never holds the key on failure,
    // but nothing from it is kept either.
    const status = (error as { context?: { status?: number } }).context?.status;
    throw new IngestRequestError(status === 403 ? 'not-old-enough' : 'failed');
  }
  const row = data as { ingest_url?: string | null; stream_key?: string } | null;
  if (!row?.ingest_url || !row.stream_key) throw new IngestRequestError('failed');
  return { ingestUrl: row.ingest_url, streamKey: row.stream_key };
}

export class IngestRequestError extends Error {
  constructor(readonly kind: IngestError) {
    super(`create-live-stream: ${kind}`);
  }
}

/** The caller's server and key, created with the provider on first use. */
export function fetchIngest(): Promise<Ingest> {
  return callIngest({});
}

/** Rotates the key (the old one stops working, and a broadcast on it is cut off). */
export function resetStreamKey(): Promise<Ingest> {
  return callIngest({ action: 'reset' });
}

/**
 * Copies text on web, where OBS runs on the same computer. The native apps have no clipboard
 * module yet (expo-clipboard needs a new dev build), so they show the values as selectable text
 * instead; this returns false there.
 */
export async function copyText(text: string): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.clipboard) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export const canCopy = Platform.OS === 'web';
