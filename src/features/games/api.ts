import { getSupabase } from '@/lib/supabase';

export type Game = {
  id: string;
  slug: string;
  name: string;
  color: string;
  cover_art_url: string | null;
  is_original: boolean;
};

/** Every game, GameTime's own games first, then by name. */
export async function fetchGames(): Promise<Game[]> {
  const { data, error } = await getSupabase()
    .from('games')
    .select('id, slug, name, color, cover_art_url, is_original')
    .order('is_original', { ascending: false })
    .order('name');
  if (error) throw error;
  return data;
}
