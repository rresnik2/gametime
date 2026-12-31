-- Discover RPCs (P3-DATA-03, #55). Run with `npm run db:test`.
-- Uses supabase/seed.sql's five live streams:
--   pixelpilot ...b001 Arena Shooter 1,243 viewers    combo_king ...b005 Fighting      412
--   nova       ...b002 Battle Royale    87            kartqueen  ...b003 Kart Racing     6
--   blockhead  ...b004 Block Builder     3            scroller   ...b006 follows pixelpilot and kartqueen
begin;
select plan(20);

-- A pending stream in Arena Shooter: not live, so it's in no count and no list.
insert into public.streams (user_id, title, game_id, status)
values ('00000000-0000-4000-b000-000000000007', 'Warming up', '00000000-0000-4000-a000-000000000002', 'pending');

-- ---------------------------------------------------------------------------
-- Signed out
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select is(
  (select count(*)::int from public.get_discover_games()),
  (select count(*)::int from public.games),
  'every game gets a tile, live or not'
);
select is(
  (select array_agg(slug) from (select slug from public.get_discover_games() limit 5) x),
  array['arena-shooter', 'fighting', 'battle-royale', 'kart-racing', 'block-builder'],
  'games with live streams come first, the most viewers first'
);
select results_eq(
  $$ select live_count, viewer_count from public.get_discover_games() where slug = 'arena-shooter' $$,
  $$ values (1, 1243) $$,
  'a tile counts live streams only (not the pending one) and adds up their viewers'
);
select is(
  (select array_agg(name) from (select name from public.get_discover_games() offset 5) x),
  (select array_agg(name order by name) from public.games
     where slug not in ('arena-shooter', 'fighting', 'battle-royale', 'kart-racing', 'block-builder')),
  'games with nothing live follow, by name'
);
select ok(
  (select bool_and(live_count = 0 and viewer_count = 0) from (select * from public.get_discover_games() offset 5) x),
  'games with nothing live show 0 and 0'
);
select results_eq(
  $$ select is_original, play_url, cover_art_url from public.get_discover_games() where slug = 'ringward' $$,
  $$ values (true, 'https://ringward-umber.vercel.app', 'https://ringward-umber.vercel.app/cover.png') $$,
  'a tile has what the game page needs: original, Play it link, cover'
);

select is(
  (select array_agg(streamer_username) from public.get_live_streams()),
  array['pixelpilot', 'combo_king', 'nova', 'kartqueen', 'blockhead'],
  'live now: every live stream, the most viewers first'
);
select is(
  (select array_agg(streamer_username) from public.get_live_streams('00000000-0000-4000-a000-000000000002')),
  array['pixelpilot'],
  'one game: only its live streams'
);
select is(
  (select count(*)::int from public.get_live_streams('00000000-0000-4000-a000-000000000001')),
  0, 'a game with nothing live gives no rows'
);
select ok(
  (select bool_and(not is_followed) from public.get_live_streams()),
  'nothing is followed when signed out'
);
select results_eq(
  $$ select orientation::text, game_name from public.get_live_streams() where streamer_username = 'kartqueen' $$,
  $$ values ('portrait', 'Kart Racing') $$,
  'rows carry what the feed card needs, like get_feed'
);
select throws_ok(
  $$ select * from public.get_live_streams(null, 'garbage') $$, '22023', null, 'bad cursors are rejected'
);
select is(
  (with p1 as (select * from public.get_live_streams(null, null, 2)),
        p2 as (select * from public.get_live_streams(null, (select next_cursor from p1 order by viewer_count limit 1), 2)),
        p3 as (select * from public.get_live_streams(null, (select next_cursor from p2 order by viewer_count limit 1), 2))
   select array_agg(streamer_username) from (
     select streamer_username, 1 as pg, viewer_count from p1 union all
     select streamer_username, 2, viewer_count from p2 union all
     select streamer_username, 3, viewer_count from p3 order by pg, viewer_count desc) x),
  array['pixelpilot', 'combo_king', 'nova', 'kartqueen', 'blockhead'],
  'pages of 2 return every stream once, in order'
);

-- ---------------------------------------------------------------------------
-- Signed in as scroller
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select is(
  (select array_agg(streamer_username order by streamer_username) from public.get_live_streams() where is_followed),
  array['kartqueen', 'pixelpilot'],
  'is_followed marks the streamers the caller follows'
);

-- scroller blocks combo_king: gone from the list and from Fighting's tile.
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-4000-b000-000000000006', '00000000-0000-4000-b000-000000000005');
select ok(
  not exists (select 1 from public.get_live_streams() where streamer_username = 'combo_king'),
  'streams by people the caller blocked are hidden'
);
select results_eq(
  $$ select live_count, viewer_count from public.get_discover_games() where slug = 'fighting' $$,
  $$ values (0, 0) $$,
  'and left out of their game''s counts'
);

-- pixelpilot blocks scroller: scroller no longer sees pixelpilot's stream either.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-b000-000000000006');
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select is(
  (select count(*)::int from public.get_live_streams('00000000-0000-4000-a000-000000000002')),
  0, 'streams by people who blocked the caller are hidden'
);
select results_eq(
  $$ select live_count, viewer_count from public.get_discover_games() where slug = 'arena-shooter' $$,
  $$ values (0, 0) $$,
  'and left out of the counts too'
);
select is(
  (select array_agg(slug) from (select slug from public.get_discover_games() limit 3) x),
  array['battle-royale', 'kart-racing', 'block-builder'],
  'the tile order follows what the caller can see'
);

-- Someone else still sees both.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
select is(
  (select count(*)::int from public.get_live_streams()), 5,
  'one person''s blocks hide nothing from anyone else'
);

select * from finish();
rollback;
