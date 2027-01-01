-- apply_stream_event (P3-VID-02, #60): the stream lifecycle the video webhook drives.
-- Run with `npm run db:test` (needs the local stack). Uses scroller (...b006, adult, not live).
begin;
select plan(54);

-- scroller's ingest, as create-live-stream stores it.
insert into public.stream_keys (user_id, provider, provider_stream_id, stream_key, ingest_url, playback_url)
values (
  '00000000-0000-4000-b000-000000000006', 'ivs', 'arn:test:channel/scroller', 'sk_test_scroller',
  'rtmps://test.global-contribute.live-video.net:443/app/', 'https://test.playback.live-video.net/scroller.m3u8'
);

create temporary table current_stream as select null::uuid as id;
grant all on current_stream to authenticated, anon, service_role;

-- Go Live: a pending stream.
with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000006', 'Webhook test', '00000000-0000-4000-a000-000000000001')
  returning id
)
update current_stream set id = (select id from s);

-- ---------------------------------------------------------------------------
-- Only the service role may call it
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select throws_ok(
  $$ select public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-A', now()) $$,
  '42501', null, 'a signed-in user cannot drive their own stream state'
);
reset role;
set local role anon;
select throws_ok(
  $$ select public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-A', now()) $$,
  '42501', null, 'anon cannot drive stream state'
);
reset role;
set local role service_role;

-- ---------------------------------------------------------------------------
-- In order: start, repeat, end, repeat
-- ---------------------------------------------------------------------------
select is(public.apply_stream_event('arn:test:channel/nobody', 'start', 'st-A', now()), 'unknown_channel',
  'events for a channel we did not create are ignored');
select throws_ok(
  $$ select public.apply_stream_event('arn:test:channel/scroller', 'pause', 'st-A', now()) $$,
  '22023', null, 'unknown event names are refused'
);

select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-A', now()), 'live', 'start makes the pending stream live');
select results_eq(
  $$ select status::text, playback_id, playback_url, started_at = now() from public.streams where id = (select id from current_stream) $$,
  $$ values ('live', 'st-A', 'https://test.playback.live-video.net/scroller.m3u8', true) $$,
  'start sets status, playback_id, playback_url and started_at'
);
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-A', now()), 'duplicate', 'a repeated start is a no-op');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-OLD', now()), 'no_matching_stream',
  'an end for another broadcast does not end this stream');
select is((select status::text from public.streams where id = (select id from current_stream)), 'live', 'still live');

select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-A', now() + interval '1 hour'), 'ended', 'end ends the live stream');
select results_eq(
  $$ select status::text, ended_at = now() + interval '1 hour' from public.streams where id = (select id from current_stream) $$,
  $$ values ('ended', true) $$,
  'end sets status and ended_at'
);
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-A', now() + interval '1 hour'), 'duplicate', 'a repeated end is a no-op');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-A', now()), 'duplicate', 'a late repeated start does not reopen it');
select is((select status::text from public.streams where id = (select id from current_stream)), 'ended', 'still ended');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-NEW', now()), 'unclaimed_broadcast',
  'a broadcast with no pending or live stream is unclaimed (the webhook stops it at IVS, decision 028)');

-- ---------------------------------------------------------------------------
-- Out of order: end arrives before start
-- ---------------------------------------------------------------------------
reset role;
with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000006', 'Webhook test 2', '00000000-0000-4000-a000-000000000001')
  returning id
)
update current_stream set id = (select id from s);
set local role service_role;

select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-B', now() + interval '10 minutes'), 'ended_before_start',
  'an end before its start ends the pending stream');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-B', now() + interval '1 minute'), 'duplicate',
  'the late start is a no-op');
select results_eq(
  $$ select status::text, playback_id from public.streams where id = (select id from current_stream) $$,
  $$ values ('ended', 'st-B') $$,
  'the stream stays ended with the broadcast recorded'
);

-- ---------------------------------------------------------------------------
-- Stale events from before this Go Live
-- ---------------------------------------------------------------------------
reset role;
with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000006', 'Webhook test 3', '00000000-0000-4000-a000-000000000001')
  returning id
)
update current_stream set id = (select id from s);
set local role service_role;

select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-C', now() - interval '1 hour'), 'no_pending_stream',
  'a delayed start from an hour before Go Live is ignored, and not unclaimed: a stream is pending');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-C', now() - interval '30 minutes'), 'no_matching_stream',
  'and so is its delayed end');
select is((select status::text from public.streams where id = (select id from current_stream)), 'pending', 'the stream still waits for OBS');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-D', now() + interval '30 seconds'), 'live',
  'the real start then makes it live');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-E', now() - interval '20 minutes'), 'no_pending_stream',
  'a delayed start from another broadcast while live is not unclaimed, so the live broadcast is not stopped');
select results_eq(
  $$ select status::text, playback_id from public.streams where id = (select id from current_stream) $$,
  $$ values ('live', 'st-D') $$,
  'the live stream keeps its broadcast'
);
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-B', now()), 'duplicate',
  'a late repeat of an earlier recorded broadcast is still a duplicate, not unclaimed');

-- ---------------------------------------------------------------------------
-- OBS started before Go Live: the unclaimed broadcast's end comes after Go Live
-- ---------------------------------------------------------------------------
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-D', now() + interval '1 minute'), 'ended', 'the live stream ends');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-F', now()), 'unclaimed_broadcast',
  'OBS starts with no Go Live, and the webhook stops it');
reset role;
with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000006', 'Webhook test 4', '00000000-0000-4000-a000-000000000001')
  returning id
)
update current_stream set id = (select id from s);
set local role service_role;
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-F', now() + interval '5 seconds'), 'no_matching_stream',
  'the stopped broadcast''s end does not match the stream made since');
select is((select status::text from public.streams where id = (select id from current_stream)), 'pending', 'which still waits for OBS');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-G', now() + interval '10 seconds'), 'live',
  'and OBS reconnecting makes it live');

-- A repeated start whose stop failed can still go live, and then its end counts.
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-G', now() + interval '1 minute'), 'ended', 'that stream ends too');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-H', now()), 'unclaimed_broadcast', 'another unclaimed start');
reset role;
insert into public.streams (user_id, title, game_id)
values ('00000000-0000-4000-b000-000000000006', 'Webhook test 5', '00000000-0000-4000-a000-000000000001');
set local role service_role;
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-H', now()), 'live', 'its retry finds the new stream');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-H', now() + interval '1 minute'), 'ended', 'and its end ends it');

-- ---------------------------------------------------------------------------
-- OBS reconnects, and the new start arrives before the old end
-- ---------------------------------------------------------------------------
reset role;
with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000006', 'Webhook test 6', '00000000-0000-4000-a000-000000000001')
  returning id
)
update current_stream set id = (select id from s);
set local role service_role;
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-I', now() + interval '10 minutes'), 'live',
  'a stream goes live');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-J', now() + interval '20 minutes'), 'no_pending_stream',
  'OBS reconnects: the new start comes first, while the old broadcast is still live');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-I', now() + interval '19 minutes'), 'unclaimed_broadcast',
  'the old end leaves the new broadcast with no stream, so the webhook stops it');
select results_eq(
  $$ select status::text, playback_id, ended_at = now() + interval '19 minutes' from public.streams where id = (select id from current_stream) $$,
  $$ values ('ended', 'st-I', true) $$,
  'and the stream has ended, at its own end time'
);
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-I', now() + interval '19 minutes'), 'unclaimed_broadcast',
  'a repeat asks for the stop again, in case it failed');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-J', now() + interval '21 minutes'), 'no_matching_stream',
  'the stopped broadcast ends');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-I', now() + interval '19 minutes'), 'duplicate',
  'and then there is nothing left to stop');

-- A new Go Live is never cut off by the old broadcast's repeated end.
reset role;
with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000006', 'Webhook test 7', '00000000-0000-4000-a000-000000000001')
  returning id
)
update current_stream set id = (select id from s);
set local role service_role;
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-K', now() + interval '30 minutes'), 'live',
  'another stream goes live');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-L', now() + interval '40 minutes'), 'no_pending_stream',
  'and OBS reconnects early again');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-K', now() + interval '39 minutes'), 'unclaimed_broadcast',
  'its end asks for the stop');
reset role;
with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000006', 'Webhook test 8', '00000000-0000-4000-a000-000000000001')
  returning id
)
update current_stream set id = (select id from s);
set local role service_role;
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-K', now() + interval '39 minutes'), 'duplicate',
  'the streamer tapped Go Live since, so a repeat stops nothing');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-L', now() + interval '41 minutes'), 'no_matching_stream',
  'the left-over broadcast ends');
select is((select status::text from public.streams where id = (select id from current_stream)), 'pending', 'and the new stream still waits for OBS');
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-M', now() + interval '42 minutes'), 'live',
  'until its own start');

-- A start from before this broadcast is a late delivery, not a reconnect.
select is(public.apply_stream_event('arn:test:channel/scroller', 'start', 'st-N', now() + interval '25 minutes'), 'no_pending_stream',
  'an older broadcasts delayed start');
select is(public.apply_stream_event('arn:test:channel/scroller', 'end', 'st-M', now() + interval '50 minutes'), 'ended',
  'does not make this end ask for a stop');
select is((select count(*)::int from private.unmatched_broadcasts where session_id in ('st-J', 'st-L') and ended_at is not null), 2,
  'both left-over broadcasts are recorded as ended');
select is((select started_at from private.unmatched_broadcasts where session_id = 'st-J'), now() + interval '20 minutes',
  'with the time the provider gave');

-- Other streamers' streams are untouched.
select is(
  (select count(*)::int from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live'),
  1, 'pixelpilot''s live stream is untouched'
);
select is(
  (select count(*)::int from public.streams where user_id = '00000000-0000-4000-b000-000000000006' and status = 'ended'),
  9, 'scroller has the seeded ended stream plus the eight ended here'
);

select * from finish();
rollback;
