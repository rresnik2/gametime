import { getSupabase } from '@/lib/supabase';

/**
 * A streamer's chat filters (P3-DATA-02, decision 034). The database applies them to every
 * message on insert, so a change counts from the next message, even mid-stream.
 */
export type ChatFilters = { useBuiltinList: boolean; blockLinks: boolean };

/** What a streamer with no `chat_filters` row gets (the migration's defaults, hi-fi P6). */
export const DEFAULT_CHAT_FILTERS: ChatFilters = { useBuiltinList: true, blockLinks: false };

export async function fetchChatFilters(userId: string): Promise<ChatFilters> {
  const { data, error } = await getSupabase()
    .from('chat_filters')
    .select('use_builtin_list, block_links')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return DEFAULT_CHAT_FILTERS;
  const row = data as { use_builtin_list: boolean; block_links: boolean };
  return { useBuiltinList: row.use_builtin_list, blockLinks: row.block_links };
}

/** Saves both switches (an upsert: the first save creates the row). */
export async function saveChatFilters(userId: string, filters: ChatFilters): Promise<void> {
  const { error } = await getSupabase()
    .from('chat_filters')
    .upsert(
      { user_id: userId, use_builtin_list: filters.useBuiltinList, block_links: filters.blockLinks },
      { onConflict: 'user_id' },
    );
  if (error) throw new Error(error.message);
}
