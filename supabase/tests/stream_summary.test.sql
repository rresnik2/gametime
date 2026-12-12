-- get_stream_summary (P3-DATA-05, #57): only the streamer gets it, and the numbers are right.
-- Run with `npm run db:test`. Uses scroller (...b006, adult, not live in the seed).
begin;
select plan(10);

-- scroller's stream ran from 2 hours ago until 30 minutes ago, with a peak of 7 viewers.
insert into public.streams (user_id, title, game_id, status, playback_id, started_at, ended_at, peak_viewer_count)
values ('00000000-0000-4000-b000-000000000006', 'Summary test', '00000000-0000-4000-a000-000000000001', 'ended', 'st-sum',
        now() - interval '2 hours', now() - interval '30 minutes', 7);
-- And one live now, started 10 minutes ago.
insert into public.streams (user_id, title, game_id, status, playback_id, started_at)
values ('00000000-0000-4000-b000-000000000006', 'Summary live', '00000000-0000-4000-a000-000000000001', 'live', 'st-live',
        now() - interval '10 minutes');
-- squadseeker tapped Go Live and never connected.
insert into public.streams (user_id, title, game_id)
values ('00000000-0000-4000-b000-000000000007', 'Summary pending', '00000000-0000-4000-a000-000000000001');

create temp table ids as
select
  (select id from public.streams where title = 'Summary test') as ended,
  (select id from public.streams where title = 'Summary live') as live,
  (select id from public.streams where title = 'Summary pending') as pending;
grant select on ids to anon, authenticated;

-- Follows of scroller: two during the ended stream (one exactly at its start), one before it,
-- one after it ended (during the live one).
insert into public.follows (follower_id, followee_id, created_at) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-b000-000000000006', now() - interval '1 hour'),
  ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-b000-000000000006', now() - interval '2 hours'),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-b000-000000000006', now() - interval '3 hours'),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-b000-000000000006', now() - interval '5 minutes');

-- Three chat messages and two reactions on the ended stream; one of each on the live one.
insert into public.chat_messages (stream_id, user_id, text)
select (select ended from ids), u, 'gg'
from unnest(array['00000000-0000-4000-b000-000000000001', '00000000-0000-4000-b000-000000000002',
                  '00000000-0000-4000-b000-000000000001']::uuid[]) u;
insert into public.chat_messages (stream_id, user_id, text)
values ((select live from ids), '00000000-0000-4000-b000-000000000001', 'hi');
insert into public.reactions (stream_id, user_id)
values ((select ended from ids), '00000000-0000-4000-b000-000000000001'),
       ((select ended from ids), '00000000-0000-4000-b000-000000000002'),
       ((select live from ids), '00000000-0000-4000-b000-000000000002');

-- ---------------------------------------------------------------------------
-- Who may call it
-- ---------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'public.get_stream_summary(uuid)', 'execute'), 'anon may not call it');

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select * from public.get_stream_summary((select ended from ids)) $$,
  '42501', null, 'signed out: refused'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$ select * from public.get_stream_summary((select ended from ids)) $$,
  '42501', 'only the streamer can see this stream''s summary', 'another user (who chatted in it) is refused'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select throws_ok(
  $$ select * from public.get_stream_summary('00000000-0000-4000-9000-000000000000') $$,
  '42501', 'only the streamer can see this stream''s summary', 'a stream that does not exist is refused the same way'
);
select throws_ok(
  $$ select * from public.get_stream_summary((select pending from ids)) $$,
  '42501', 'only the streamer can see this stream''s summary', 'someone else''s pending stream is refused'
);

-- ---------------------------------------------------------------------------
-- The numbers, as the streamer
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select status::text, duration_seconds, peak_viewer_count, new_follower_count, chat_message_count, reaction_count
     from public.get_stream_summary((select ended from ids)) $$,
  $$ values ('ended', 5400, 7, 2, 3, 2) $$,
  'ended stream: 90 minutes, peak 7, 2 new followers during it, 3 messages, 2 reactions'
);
select results_eq(
  $$ select started_at, ended_at from public.get_stream_summary((select ended from ids)) $$,
  $$ values (now() - interval '2 hours', now() - interval '30 minutes') $$,
  'it returns the start and end times'
);
select results_eq(
  $$ select status::text, duration_seconds, ended_at is null, new_follower_count, chat_message_count, reaction_count
     from public.get_stream_summary((select live from ids)) $$,
  $$ values ('live', 600, true, 1, 1, 1) $$,
  'live stream: duration so far, the follow during it, its own chat and reactions'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
select results_eq(
  $$ select status::text, duration_seconds, new_follower_count, chat_message_count, reaction_count
     from public.get_stream_summary((select pending from ids)) $$,
  $$ values ('pending', null::integer, 0, 0, 0) $$,
  'a stream that never went live has no duration and no new followers'
);

-- An unfollow removes the follow, so it no longer counts.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
delete from public.follows where follower_id = '00000000-0000-4000-b000-000000000001' and followee_id = '00000000-0000-4000-b000-000000000006';
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select is(
  (select new_follower_count from public.get_stream_summary((select ended from ids))), 1,
  'a follow that was undone does not count'
);

reset role;
select * from finish();
rollback;
