import { Platform, Share } from 'react-native';

import { getSupabase } from '@/lib/supabase';

/** The production web app. Links shared from the iOS and Android apps point here. */
export const WEB_ORIGIN = 'https://gametime-gold.vercel.app';

/**
 * The web link for a stream, `/stream/<id>` (P3-APP-12). On web it uses the site the viewer is on
 * (production, a preview or localhost); the native apps use the production site.
 */
export function streamLink(streamId: string, origin: string = currentOrigin()): string {
  return `${origin}/stream/${encodeURIComponent(streamId)}`;
}

function currentOrigin(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return WEB_ORIGIN;
}

type Shareable = { stream_id: string; streamer_username: string; title: string };

/** What happened: the share sheet sent it, the link was copied (web without a share sheet), or neither. */
export type ShareOutcome = 'shared' | 'copied' | 'dismissed' | 'failed';

/**
 * The action rail's share button. Native: the system share sheet. Web: the browser's share sheet
 * where there is one (phones), otherwise the link is copied to the clipboard.
 */
export async function shareStream(item: Shareable): Promise<ShareOutcome> {
  const url = streamLink(item.stream_id);
  const text = `${item.streamer_username} is live on GameTime: ${item.title}`;

  if (Platform.OS === 'web') {
    const nav = typeof navigator === 'undefined' ? undefined : navigator;
    if (nav?.share) {
      try {
        await nav.share({ title: 'GameTime', text, url });
        return 'shared';
      } catch (error) {
        // The viewer closed the sheet.
        if (error instanceof Error && error.name === 'AbortError') return 'dismissed';
      }
    }
    try {
      await nav?.clipboard?.writeText(url);
      return nav?.clipboard ? 'copied' : 'failed';
    } catch {
      return 'failed';
    }
  }

  try {
    // iOS shows `url` as a link preview; Android only sends `message`, so it carries the link too.
    const result = await Share.share(
      Platform.OS === 'ios' ? { message: text, url } : { message: `${text}\n${url}` },
      { dialogTitle: 'Share stream' },
    );
    return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
  } catch {
    return 'failed';
  }
}

/** Where a shared link goes: the stream while it's live, otherwise its streamer's profile. */
export type StreamLinkTarget =
  | { kind: 'live'; streamId: string }
  | { kind: 'profile'; username: string }
  | { kind: 'missing' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveStreamLink(streamId: string): Promise<StreamLinkTarget> {
  // A mangled link would make Postgres reject the id as "invalid input syntax for type uuid".
  if (!UUID.test(streamId)) return { kind: 'missing' };
  const { data, error } = await getSupabase()
    .from('streams')
    .select('id, status, playback_url, profiles(username)')
    .eq('id', streamId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { kind: 'missing' };
  if (data.status === 'live' && data.playback_url) return { kind: 'live', streamId: data.id };
  const username = data.profiles?.username;
  return username ? { kind: 'profile', username } : { kind: 'missing' };
}
