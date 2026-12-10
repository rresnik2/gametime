-- Viewer counts from heartbeats (P2-DATA-06, #23, decision 027): who can send a heartbeat, what
-- it counts, and the snapshot that writes viewer_count and the peak. Run with `npm run db:test`.
begin;
select plan(19);

-- Seed streams: pixelpilot's (b…01, 1,243 viewers) and kartqueen's (b…03, 6) are live; one of
-- pixelpilot's is ended. scroller (b…06) isn't streaming.
create temp table ids as
select
  (select id from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live') as live_a,
  (select id from public.streams where user_id = '00000000-0000-4000-b000-000000000003' and status = 'live') as live_b,
  (select id from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and status = 'ended' limit 1) as ended;
grant select on ids to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

select ok(has_function_privilege('anon', 'public.heartbeat_stream(uuid, uuid)', 'execute'), 'anon may send heartbeats');
select ok(has_function_privilege('authenticated', 'public.heartbeat_stream(uuid, uuid)', 'execute'), 'signed-in users may send heartbeats');
select ok(not has_function_privilege('anon', 'private.snapshot_viewer_counts()', 'execute'), 'anon may not run the snapshot');
select ok(not has_function_privilege('authenticated', 'private.snapshot_viewer_counts()', 'execute'), 'signed-in users may not run the snapshot');
select ok(not has_table_privilege('anon', 'public.stream_viewers', 'select'), 'anon cannot read heartbeats');
select ok(not has_table_privilege('authenticated', 'public.stream_viewers', 'insert'), 'signed-in users cannot write heartbeats directly');
select ok(not has_column_privilege('authenticated', 'public.streams', 'peak_viewer_count', 'update'), 'clients cannot set the peak');
select is((select count(*)::int from cron.job where jobname = 'snapshot-viewer-counts' and schedule = '30 seconds'), 1,
  'the snapshot runs every 30 seconds');

-- ---------------------------------------------------------------------------
-- Heartbeats
-- ---------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.heartbeat_stream((select live_a from ids), '11111111-1111-4111-8111-111111111111');
select public.heartbeat_stream((select live_a from ids), '22222222-2222-4222-8222-222222222222');
select public.heartbeat_stream((select live_a from ids), null);  -- no key: ignored
select public.heartbeat_stream((select ended from ids), '33333333-3333-4333-8333-333333333333');  -- not live: ignored

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
-- Signed in, the user is the viewer whatever key is sent.
select public.heartbeat_stream((select live_a from ids), '22222222-2222-4222-8222-222222222222');
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select public.heartbeat_stream((select live_a from ids));  -- the streamer watching their own stream: ignored

reset role;
select is((select count(*)::int from public.stream_viewers where stream_id = (select live_a from ids)), 3,
  'two anonymous viewers and one signed-in viewer on stream A');
select is((select count(*)::int from public.stream_viewers where viewer_key = '00000000-0000-4000-b000-000000000006'), 1,
  'a signed-in viewer is keyed by their user id');
select is((select count(*)::int from public.stream_viewers where stream_id = (select ended from ids)), 0,
  'heartbeats for an ended stream are ignored');

-- Swiping on: the same anonymous viewer is now on stream B, and no longer on A.
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select public.heartbeat_stream((select live_b from ids), '11111111-1111-4111-8111-111111111111');
reset role;
select is(
  (select array_agg(stream_id = (select live_b from ids)) from public.stream_viewers where viewer_key = '11111111-1111-4111-8111-111111111111'),
  array[true], 'a viewer counts on one stream at a time');

-- ---------------------------------------------------------------------------
-- Snapshot
-- ---------------------------------------------------------------------------

-- Another seed stream nobody watches keeps its seed count.
select private.snapshot_viewer_counts();
select is((select viewer_count from public.streams where id = (select live_a from ids)), 2, 'stream A: 2 viewers');
select is((select viewer_count from public.streams where id = (select live_b from ids)), 1, 'stream B: 1 viewer');
select is((select peak_viewer_count from public.streams where id = (select live_a from ids)), 2, 'stream A peak: 2');
select is(
  (select viewer_count from public.streams where user_id = '00000000-0000-4000-b000-000000000005' and status = 'live'), 412,
  'a stream nobody has watched keeps its count');

-- 50 seconds later, nobody has sent another heartbeat for A: it drops to 0, and the peak stays.
update public.stream_viewers set seen_at = now() - interval '50 seconds' where stream_id = (select live_a from ids);
select private.snapshot_viewer_counts();
select is((select viewer_count from public.streams where id = (select live_a from ids)), 0, 'stream A drops to 0 once heartbeats stop');
select is((select peak_viewer_count from public.streams where id = (select live_a from ids)), 2, 'the peak stays at 2');
select is((select count(*)::int from public.stream_viewers where stream_id = (select live_a from ids)), 0, 'stale heartbeats are deleted');

select * from finish();
rollback;
