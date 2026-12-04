-- Feed, profile and scheduling RPCs (P2-DATA-02, -04, -05, -07). Run with `npm run db:test`.
-- Uses supabase/seed.sql:
--   pixelpilot ...b001 live, 1,243 viewers, Arena Shooter     scroller    ...b006 adult viewer;
--   nova       ...b002 live,    87 viewers, Battle Royale                 follows pixelpilot and
--   kartqueen  ...b003 live,     6 viewers, Kart Racing (portrait)        kartqueen; favorites
--   blockhead  ...b004 live,     3 viewers, Block Builder                 Arena Shooter, Kart
--   combo_king ...b005 live,   412 viewers, Fighting                      Racing, Puzzle
--   minor13    ...b008 14 years old
begin;
select plan(27);

-- ---------------------------------------------------------------------------
-- Signed out
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select is((select count(*)::int from public.get_feed()), 5, 'anon gets every live stream');
select is(
  (select array_agg(streamer_username) from public.get_feed()),
  array['pixelpilot', 'combo_king', 'kartqueen', 'nova', 'blockhead'],
  'anon ranking: viewers on a log scale, with the small-streamer boost lifting kartqueen (6) over nova (87)'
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
  array['pixelpilot', 'combo_king', 'kartqueen', 'nova', 'blockhead'],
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

select is(
  (select array_agg(streamer_username) from public.get_upcoming_streams()),
  array['scroller', 'squadseeker', 'nova'],
  'upcoming streams: future ones only, soonest first'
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
-- squadseeker blocks nova; nova then can't see squadseeker's scheduled stream, and vice versa.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-4000-b000-000000000007', '00000000-0000-4000-b000-000000000002');
select ok(
  not exists (select 1 from public.get_feed() where streamer_username = 'nova'),
  'squadseeker no longer sees nova, whom they blocked'
);
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select ok(
  not exists (select 1 from public.get_upcoming_streams() where streamer_username = 'squadseeker'),
  'users who blocked the caller are hidden from upcoming streams'
);

-- ---------------------------------------------------------------------------
-- Column privileges: orientation is editable like title; scheduled streams are 16+
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$ update public.streams set orientation = 'portrait'
     where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live' $$,
  'streamers can change their stream''s orientation'
);
select lives_ok(
  $$ insert into public.scheduled_streams (user_id, game_id, title, starts_at)
     values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000002', 'Tomorrow', now() + interval '1 day') $$,
  'adults can schedule a stream'
);
select throws_ok(
  $$ insert into public.scheduled_streams (user_id, game_id, title, starts_at)
     values ('00000000-0000-4000-b000-000000000006', '00000000-0000-4000-a000-000000000002', 'As scroller', now() + interval '1 day') $$,
  '42501', null, 'users cannot schedule as someone else'
);
update public.scheduled_streams set title = 'hijacked'
where user_id = '00000000-0000-4000-b000-000000000006';
select is(
  (select count(*)::int from public.scheduled_streams where title = 'hijacked'),
  0, 'users cannot edit someone else''s scheduled stream'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000008", "role": "authenticated"}';
select throws_ok(
  $$ insert into public.scheduled_streams (user_id, game_id, title, starts_at)
     values ('00000000-0000-4000-b000-000000000008', '00000000-0000-4000-a000-000000000002', 'too young', now() + interval '1 day') $$,
  '42501', null, 'under-16s cannot schedule a stream'
);

select * from finish();
rollback;
