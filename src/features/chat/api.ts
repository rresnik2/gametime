import { onProfileEdited } from '@/features/profile/edit-api';
import { getSupabase } from '@/lib/supabase';

import { CHAT_HISTORY, type ChatMessage } from './chat-list';

type Author = { username: string; avatar_url: string };

type MessageRow = {
  id: number;
  stream_id: string;
  user_id: string;
  text: string;
  created_at: string;
  profiles?: { username: string; avatar_url: string | null } | null;
};

const MESSAGE_COLUMNS = 'id, stream_id, user_id, text, created_at, profiles(username, avatar_url)';

function toMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    stream_id: row.stream_id,
    user_id: row.user_id,
    text: row.text,
    created_at: row.created_at,
    username: row.profiles?.username ?? '',
    avatar_url: row.profiles?.avatar_url ?? '',
  };
}

/** The stream's newest CHAT_HISTORY messages, oldest first. Chat is public to read. */
export async function fetchRecentMessages(streamId: string): Promise<ChatMessage[]> {
  const { data, error } = await getSupabase()
    .from('chat_messages')
    .select(MESSAGE_COLUMNS)
    .eq('stream_id', streamId)
    .order('created_at', { ascending: false })
    .limit(CHAT_HISTORY);
  if (error) throw error;
  return ((data ?? []) as MessageRow[]).map(toMessage).reverse();
}

/** Usernames for messages that arrive over Realtime (its rows carry only `user_id`). */
const authors = new Map<string, Promise<Author>>();

export function fetchAuthor(userId: string): Promise<Author> {
  let author = authors.get(userId);
  if (!author) {
    author = (async () => {
      const { data, error } = await getSupabase()
        .from('profiles')
        .select('username, avatar_url')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw error;
      return { username: data?.username ?? '', avatar_url: data?.avatar_url ?? '' };
    })();
    // A failed lookup is retried next time rather than remembered.
    author.catch(() => authors.delete(userId));
    authors.set(userId, author);
  }
  return author;
}

// Your own name and photo, changed in edit profile (and back, if saving it fails).
onProfileEdited((id, edit) => {
  authors.set(id, Promise.resolve({ username: edit.username, avatar_url: edit.avatarUrl ?? '' }));
});

/** For tests: forget the cached usernames. */
export function clearAuthorCache() {
  authors.clear();
}

/** Accounts the viewer has blocked; their messages are hidden. */
export async function fetchBlockedIds(viewerId: string): Promise<Set<string>> {
  const { data, error } = await getSupabase().from('blocks').select('blocked_id').eq('blocker_id', viewerId);
  if (error) throw error;
  return new Set(((data ?? []) as { blocked_id: string }[]).map((b) => b.blocked_id));
}

/** Posts a message as the signed-in viewer and returns it as saved. */
export async function sendMessage(
  streamId: string,
  viewerId: string,
  text: string,
  author: Author,
): Promise<ChatMessage> {
  const { data, error } = await getSupabase()
    .from('chat_messages')
    .insert({ stream_id: streamId, user_id: viewerId, text })
    .select('id, stream_id, user_id, text, created_at')
    .single();
  if (error) throw error;
  return { ...(data as MessageRow), ...author };
}

/**
 * What to tell the viewer when a send fails. RLS refuses a send to a stream that isn't live, or
 * from someone the streamer blocked (42501). A streamer's chat filter (P3-DATA-02) rejects with
 * its own message (a `raise exception`, P0001), which is shown as it is.
 */
export function sendErrorText(error: unknown): string {
  const e = (error ?? {}) as { code?: string; message?: string };
  if (e.code === 'P0001' && e.message) return e.message;
  if (e.code === '42501') return "You can't chat in this stream.";
  return "Your message didn't send. Check your connection and try again.";
}
