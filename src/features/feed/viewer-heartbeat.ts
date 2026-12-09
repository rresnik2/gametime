import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';

import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

/**
 * Viewer counts (P2-DATA-06, #23, decision 027): while a stream is on screen and playing, the feed
 * tells the server every 20 seconds. A job on the server counts the last 45 seconds of these into
 * `streams.viewer_count` every 30 seconds, and the card gets the new count over Realtime.
 */
export const HEARTBEAT_SECONDS = 20;

const VIEWER_KEY = 'gametime.viewerKey';

/** A random version 4 UUID. Not a secret: it only tells one signed-out viewer from another. */
export function randomViewerKey(random: () => number = Math.random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16));
  hex[12] = 4;
  hex[16] = 8 + (hex[16] % 4);
  const s = hex.map((n) => n.toString(16)).join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

let cachedKey: Promise<string> | undefined;

/** This device's signed-out viewer id, made once and kept. Signed in, the server uses the user's id. */
export function viewerKey(): Promise<string> {
  cachedKey ??= AsyncStorage.getItem(VIEWER_KEY)
    .then(async (stored) => {
      if (stored) return stored;
      const key = randomViewerKey();
      await AsyncStorage.setItem(VIEWER_KEY, key);
      return key;
    })
    .catch(() => randomViewerKey());
  return cachedKey;
}

/** Sends heartbeats for `streamId` while it's set; pass undefined when nothing is playing. */
export function useViewerHeartbeat(streamId: string | undefined) {
  useEffect(() => {
    if (!isSupabaseConfigured || !streamId) return;
    let stopped = false;
    const beat = async () => {
      const key = await viewerKey();
      if (stopped) return;
      const { error } = await getSupabase().rpc('heartbeat_stream', { target_stream: streamId, anon_key: key });
      if (error && __DEV__) console.warn('[feed] heartbeat failed', error.message);
    };
    beat().catch(() => undefined);
    const timer = setInterval(() => beat().catch(() => undefined), HEARTBEAT_SECONDS * 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [streamId]);
}
