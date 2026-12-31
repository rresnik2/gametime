-- Feed and profile RPCs (P2-DATA-02, -04, -05, -07). Run with `npm run db:test`.
-- Uses supabase/seed.sql:
--   pixelpilot ...b001 live, 1,243 viewers, Arena Shooter     scroller    ...b006 adult viewer;
--   nova       ...b002 live,    87 viewers, Battle Royale                 follows pixelpilot and
--   kartqueen  ...b003 live,     6 viewers, Kart Racing (portrait)        kartqueen; favorites
--   blockhead  ...b004 live,     3 viewers, Block Builder                 Arena Shooter, Kart
--   combo_king ...b005 live,   412 viewers, Fighting                      Racing, Puzzle
--   minor13    ...b008 14 years old
begin;
select plan(30);

-- ---------------------------------------------------------------------------
-- Signed out
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select is((select count(*)::int from public.get_feed()), 5, 'anon gets every live stream');
select is(
  (select array_agg(streamer_username) from public.get_feed()),
  array['pixelpilot', 'combo_king', 'nova', 'blockhead', 'kartqueen'],
  'anon ranking: viewers on a log scale; the tapered small-streamer boost lifts blockhead (3) over kartqueen (6)'
);
select ok(
  (select bool_and(not is_followed) from public.get_feed()),
  'nothing is followed when signed out'
);
select is(
  (select streamer_username from public.get_feed('for_you', null, 20,
    array['00000000-0000-4000-a000-000000000005'::uuid]) limit 1),
  'blockhead',
  'a device favorite game (Block Builder) puts that stream first for a signed-out caller'
);
select is((select count(*)::int from public.get_feed('following')), 0, 'following is empty when signed out');
select throws_ok($$ select * from public.get_feed('trending') $$, '22023', null, 'unknown modes are rejected');
select throws_ok($$ select * from public.get_feed('for_you', 'garbage') $$, '22023', null, 'bad cursors are rejected');

-- Pagination: two pages of 2 plus one of 1 cover the five streams once each.
select is(
  (with p1 as (select * from public.get_feed('for_you', null, 2)),
        p2 as (select * from public.get_feed('for_you', (select next_cursor from p1 order by score limit 1), 2)),
        p3 as (select * from public.get_feed('for_you', (select next_cursor from p2 order by score limit 1), 2))
   select array_agg(streamer_username) from (
     select streamer_username, 1 as pg, score from p1 union all
     select streamer_username, 2, score from p2 union all
     select streamer_username, 3, score from p3 order by pg, score desc) x),
  array['pixelpilot', 'combo_king', 'nova', 'blockhead', 'kartqueen'],
  'keyset pagination returns every stream once, in order'
);

select is(
  (select orientation::text from public.get_feed() where streamer_username = 'kartqueen'),
  'portrait', 'get_feed returns orientation'
);
select is(
  (select orientation::text from public.get_live_feed() where streamer_username = 'kartqueen'),
  'portrait', 'get_live_feed returns orientation'
);

select results_eq(
  $$ select follower_count, following_count from public.get_profile_counts('00000000-0000-4000-b000-000000000001') $$,
  $$ values (1, 0) $$, 'profile counts for pixelpilot'
);
select results_eq(
  $$ select follower_count, following_count from public.get_profile_counts('00000000-0000-4000-b000-000000000006') $$,
  $$ values (0, 2) $$, 'profile counts for scroller'
);
select is(public.is_username_available('Nova'), false, 'taken usernames are unavailable, ignoring case');
select is(public.is_username_available('fresh_name'), true, 'free usernames are available');
select is(public.is_username_available(null), false, 'a null username is never available');

select is(
  (select array_agg(streamer_username) from public.get_usually_live()),
  array['scroller', 'squadseeker'],
  'usually live: streamed in the last 7 days and not live now, most recent first'
);
select is(
  (select game_name from public.get_usually_live() where streamer_username = 'squadseeker'),
  'MOBA', 'usually live shows the streamer''s latest stream this week'
);
select is(
  (select array_agg(streamer_username) from public.get_usually_live(5,
    array['00000000-0000-4000-a000-000000000006'::uuid])),
  array['squadseeker', 'scroller'],
  'a device favorite game moves its streamer up'
);

-- Go Lives that never got video: ended, with no started_at (cancelled, or timed out).
reset role;
insert into public.streams (user_id, title, game_id, status, ended_at) values
  ('00000000-0000-4000-b000-000000000008', 'Cancelled first Go Live', '00000000-0000-4000-a000-000000000001', 'ended', now()),
  ('00000000-0000-4000-b000-000000000007', 'Cancelled Go Live',       '00000000-0000-4000-a000-000000000001', 'ended', now());
set local role anon;
select results_eq(
  $$ select streamer_username, game_name from public.get_usually_live() $$,
  $$ values ('scroller', 'Puzzle'), ('squadseeker', 'MOBA') $$,
  'a stream that never went live doesn''t count'
);

-- ---------------------------------------------------------------------------
-- Signed in as scroller
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select is(
  (select array_agg(streamer_username) from public.get_feed()),
  array['pixelpilot', 'kartqueen', 'combo_king', 'nova', 'blockhead'],
  'followed streamers playing favorite games come first'
);
select is(
  (select array_agg(streamer_username order by streamer_username) from public.get_feed() where is_followed),
  array['kartqueen', 'pixelpilot'], 'is_followed marks followed streamers'
);
select is(
  (select array_agg(streamer_username) from public.get_feed('following')),
  array['pixelpilot', 'kartqueen'], 'following mode returns only followed streamers'
);

select is(
  (select array_agg(streamer_username) from public.get_usually_live()),
  array['squadseeker'], 'usually live leaves out the caller'
);
-- scroller blocks squadseeker: the caller's own blocks hide streamers from usually live too.
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-4000-b000-000000000006', '00000000-0000-4000-b000-000000000007');
select is(
  (select count(*)::int from public.get_usually_live()), 0,
  'users the caller blocked are hidden from usually live'
);

-- Blocks hide streams both ways.
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-4000-b000-000000000006', '00000000-0000-4000-b000-000000000005');
select ok(
  not exists (select 1 from public.get_feed() where streamer_username = 'combo_king'),
  'streams by users the caller blocked are hidden'
);

-- pixelpilot blocks nova; nova then no longer sees pixelpilot's stream.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-b000-000000000002');
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select ok(
  not exists (select 1 from public.get_feed() where streamer_username = 'pixelpilot'),
  'streams by users who blocked the caller are hidden'
);
-- squadseeker blocks nova; then neither sees the other.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-4000-b000-000000000007', '00000000-0000-4000-b000-000000000002');
select ok(
  not exists (select 1 from public.get_feed() where streamer_username = 'nova'),
  'squadseeker no longer sees nova, whom they blocked'
);
select ok(
  not exists (select 1 from public.get_usually_live() where streamer_username = 'squadseeker'),
  'a streamer''s own ended streams aren''t in their usually live'
);
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select ok(
  not exists (select 1 from public.get_usually_live() where streamer_username = 'squadseeker'),
  'users who blocked the caller are hidden from usually live'
);

-- ---------------------------------------------------------------------------
-- Column privileges: orientation is editable like title
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$ update public.streams set orientation = 'portrait'
     where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live' $$,
  'streamers can change their stream''s orientation'
);
select * from finish();
rollback;
