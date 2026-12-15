-- Stream lifecycle housekeeping (P3-DATA-01, #53; caps from P3-VID-03, #61; decision 028):
-- stale pending streams and over-cap live streams are ended, IVS is asked to cut off over-cap
-- channels, and a second run changes nothing. Run with `npm run db:test`.
begin;
select plan(24);

-- ---------------------------------------------------------------------------
-- Access and setup
-- ---------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'private.run_stream_housekeeping()', 'execute'), 'anon may not run housekeeping');
select ok(not has_function_privilege('authenticated', 'private.run_stream_housekeeping()', 'execute'), 'signed-in users may not run housekeeping');
select ok(not has_function_privilege('authenticated', 'private.end_stale_streams()', 'execute'), 'signed-in users may not end streams');
select ok(not has_function_privilege('authenticated', 'private.channels_to_stop()', 'execute'), 'signed-in users may not list channels to stop');
select is((select count(*)::int from cron.job where jobname = 'stream-housekeeping' and schedule = '* * * * *'), 1,
  'housekeeping runs every minute');
select is(private.max_stream_duration(), interval '4 hours', 'the duration cap is 4 hours');
select is(private.pending_stream_timeout(), interval '30 minutes', 'pending streams wait 30 minutes');

-- Ingests for three streamers, as create-live-stream stores them.
insert into public.stream_keys (user_id, provider, provider_stream_id, stream_key) values
  ('00000000-0000-4000-b000-000000000001', 'ivs', 'arn:test:channel/pixelpilot', 'sk_test_1'),
  ('00000000-0000-4000-b000-000000000003', 'ivs', 'arn:test:channel/kartqueen', 'sk_test_3'),
  ('00000000-0000-4000-b000-000000000006', 'ivs', 'arn:test:channel/scroller', 'sk_test_6');

-- Seed live streams. pixelpilot's real broadcast is a minute over the cap; kartqueen's is a
-- minute under. combo_king's has no provider session (seed data) and is ten hours old.
update public.streams set playback_id = 'st-over', started_at = now() - interval '4 hours 1 minute'
where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live';
update public.streams set playback_id = 'st-under', started_at = now() - interval '3 hours 59 minutes'
where user_id = '00000000-0000-4000-b000-000000000003' and status = 'live';
update public.streams set started_at = now() - interval '10 hours'
where user_id = '00000000-0000-4000-b000-000000000005' and status = 'live';

-- Go Live with no video: scroller's 31 minutes ago, squadseeker's 29 minutes ago.
insert into public.streams (user_id, title, game_id, created_at) values
  ('00000000-0000-4000-b000-000000000006', 'Never connected', '00000000-0000-4000-a000-000000000001', now() - interval '31 minutes'),
  ('00000000-0000-4000-b000-000000000007', 'Still connecting', '00000000-0000-4000-a000-000000000001', now() - interval '29 minutes');

create temp table ids as
select
  (select id from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and playback_id = 'st-over') as over_cap,
  (select id from public.streams where user_id = '00000000-0000-4000-b000-000000000003' and playback_id = 'st-under') as under_cap,
  (select id from public.streams where user_id = '00000000-0000-4000-b000-000000000005' and status = 'live') as seed_live,
  (select id from public.streams where title = 'Never connected') as stale_pending,
  (select id from public.streams where title = 'Still connecting') as fresh_pending;

-- ---------------------------------------------------------------------------
-- Ending rows
-- ---------------------------------------------------------------------------

create temp table run1 as select * from private.end_stale_streams();

select results_eq(
  $$ select stream_id, reason from run1 order by reason $$,
  $$ values ((select over_cap from ids), 'duration_cap'), ((select stale_pending from ids), 'pending_timeout') $$,
  'the first run ends the over-cap live stream and the stale pending stream, nothing else'
);
select results_eq(
  $$ select status::text, ended_at = now() from public.streams where id = (select over_cap from ids) $$,
  $$ values ('ended', true) $$,
  'the over-cap stream is ended now'
);
select results_eq(
  $$ select status::text, ended_at = now() from public.streams where id = (select stale_pending from ids) $$,
  $$ values ('ended', true) $$,
  'the stale pending stream is ended now'
);
select is((select status::text from public.streams where id = (select under_cap from ids)), 'live', 'a stream under the cap stays live');
select is((select status::text from public.streams where id = (select fresh_pending from ids)), 'pending', 'a pending stream under 30 minutes stays pending');
select is((select status::text from public.streams where id = (select seed_live from ids)), 'live',
  'a live stream with no provider session (seed data) is never capped');
select is((select count(*)::int from private.end_stale_streams()), 0, 'a second run ends nothing');
select is((select ended_at from public.streams where id = (select over_cap from ids)), now(), 'and leaves ended_at as it was');

-- ---------------------------------------------------------------------------
-- Cutting off the broadcast at IVS
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select channel_arn from private.channels_to_stop() $$,
  $$ values ('arn:test:channel/pixelpilot') $$,
  'only the over-cap channel is stopped (a pending timeout had no broadcast)'
);

-- Without the Vault secrets (the local stack, CI) nothing is sent.
create temp table queued_before as select count(*)::int as n from net.http_request_queue;
select is(private.run_stream_housekeeping(), null, 'without the Vault secrets the job sends nothing');
select is((select count(*)::int from net.http_request_queue), (select n from queued_before), 'no request was queued');

-- With them, one request to stop-streams with the channel and the shared secret.
select vault.create_secret('https://example.supabase.test/', 'project_url');
select vault.create_secret('test-housekeeping-secret', 'stream_housekeeping_secret');
create temp table sent as select private.run_stream_housekeeping() as request_id;
select isnt((select request_id from sent), null, 'with the Vault secrets the job sends a request');
select results_eq(
  $$ select url, headers ->> 'x-gametime-housekeeping-secret', convert_from(body, 'utf8')::jsonb
     from net.http_request_queue where id = (select request_id from sent) $$,
  $$ values ('https://example.supabase.test/functions/v1/stop-streams', 'test-housekeeping-secret',
             '{"channel_arns": ["arn:test:channel/pixelpilot"]}'::jsonb) $$,
  'the request goes to stop-streams with the secret header and the channel'
);

-- pixelpilot taps Go Live again within the window: the new stream must not be cut off.
insert into public.streams (user_id, title, game_id)
values ('00000000-0000-4000-b000-000000000001', 'Back again', '00000000-0000-4000-a000-000000000001');
select is((select count(*)::int from private.channels_to_stop()), 0, 'a streamer with a new stream is not cut off');
select is(private.run_stream_housekeeping(), null, 'and nothing is sent');
delete from public.streams where title = 'Back again';

-- After the stop window, the job stops asking.
update public.streams set ended_at = now() - interval '11 minutes' where id = (select over_cap from ids);
select is((select count(*)::int from private.channels_to_stop()), 0, 'channels are only stopped within 10 minutes of the cap');

-- A stream that ended early (the end webhook) is never stopped by the cap.
update public.streams set started_at = now() - interval '1 hour', ended_at = now() where id = (select over_cap from ids);
select is((select count(*)::int from private.channels_to_stop()), 0, 'a stream that ended before the cap is not stopped');

select * from finish();
rollback;
