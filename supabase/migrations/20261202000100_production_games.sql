-- Production games list and the original games' rows (P3-DATA-06, #58).
--
-- The hosted project has no games, and supabase/seed.sql is local-only, so the launch list
-- lives here. Both original games ship in the MVP (decision 017): Ringward and The Biosphere
-- Realm, with is_original = true.
--
-- The ids are the same fixed ids supabase/seed.sql uses, so the seed's favorites, streams and
-- the pgTAP tests keep pointing at the same rows, and the seed's own games insert (which
-- upserts on id) stays valid after this migration.
--
-- The non-original rows are the seed's placeholder list; Sudip and Reece sign off on the real
-- launch list before this is pushed to the hosted project.
--
-- Cover art: games.cover_art_url holds a URL. No cover art exists yet (P3-GAME-01 for
-- Ringward); it stays null until it does, and a follow-up migration sets it.

-- ---------------------------------------------------------------------------
-- play_url: the original game's web build, for the game page's "Play it" link (P3-APP-09)
-- ---------------------------------------------------------------------------

alter table public.games
  add column play_url text check (play_url ~ '^https://');

comment on column public.games.play_url is
  'Public web build of an original game, linked from its game page ("Play it", P3-APP-09). Null for other games.';

-- ---------------------------------------------------------------------------
-- The games list. Safe to run on a database that already has these rows (for example a local
-- stack seeded before this migration): an existing slug is updated, not duplicated.
-- ---------------------------------------------------------------------------

insert into public.games (id, slug, name, color, is_original, play_url) values
  -- Original games (decisions 009 and 017).
  ('00000000-0000-4000-a000-000000000001', 'ringward',            'Ringward',            '#E98A3C', true,
   'https://ringward-umber.vercel.app'),
  -- No production URL yet (P3-GAME-06, #130); a follow-up sets play_url.
  ('00000000-0000-4000-a000-00000000000b', 'the-biosphere-realm', 'The Biosphere Realm', '#2EF2C3', true,
   null),
  -- Streamed through OBS like any game. Placeholder list: needs sign-off (see above).
  ('00000000-0000-4000-a000-000000000002', 'arena-shooter',       'Arena Shooter',       '#FF3B5C', false, null),
  ('00000000-0000-4000-a000-000000000003', 'battle-royale',       'Battle Royale',       '#FF9F1C', false, null),
  ('00000000-0000-4000-a000-000000000004', 'kart-racing',         'Kart Racing',         '#2EF2C3', false, null),
  ('00000000-0000-4000-a000-000000000005', 'block-builder',       'Block Builder',       '#4CAF50', false, null),
  ('00000000-0000-4000-a000-000000000006', 'moba',                'MOBA',                '#3D8BFF', false, null),
  ('00000000-0000-4000-a000-000000000007', 'fighting',            'Fighting',            '#E040FB', false, null),
  ('00000000-0000-4000-a000-000000000008', 'puzzle',              'Puzzle',              '#FFD60A', false, null),
  ('00000000-0000-4000-a000-000000000009', 'mobile-strategy',     'Mobile Strategy',     '#00BCD4', false, null),
  ('00000000-0000-4000-a000-00000000000a', 'just-chatting',       'Just Chatting',       '#A1A1B5', false, null)
on conflict (slug) do update set
  name = excluded.name,
  color = excluded.color,
  is_original = excluded.is_original,
  play_url = coalesce(excluded.play_url, public.games.play_url);
