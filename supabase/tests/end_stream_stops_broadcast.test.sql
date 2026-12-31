-- End stream cuts off the broadcast at IVS (decision 028, amended Dec 21, 2026).
-- Run with `npm run db:test`. Uses supabase/seed.sql: pixelpilot ...b001 is live.
begin;
select plan(20);

select ok(not has_function_privilege('authenticated', 'private.request_channel_stop(text[])', 'execute'), 'signed-in users may not stop channels');
select ok(not has_table_privilege('authenticated', 'private.stream_stop_requests', 'select, insert, update, delete'), 'signed-in users may not touch stop requests');
select ok(not has_table_privilege('anon', 'private.stream_stop_requests', 'select, insert, update, delete'), 'nor may anon');

insert into public.stream_keys (user_id, provider, provider_stream_id, stream_key) values
  ('00000000-0000-4000-b000-000000000001', 'ivs', 'arn:test:channel/pixelpilot', 'sk_test_1'),
  ('00000000-0000-4000-b000-000000000003', 'ivs', 'arn:test:channel/kartqueen', 'sk_test_3');
update public.streams set playback_id = 'st-pixel', started_at = now() - interval '1 hour'
where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live';
update public.streams set playback_id = 'st-kart', started_at = now() - interval '1 hour'
where user_id = '00000000-0000-4000-b000-000000000003' and status = 'live';

create temp table ids as select
  (select id from public.streams where playback_id = 'st-pixel') as pixel,
  (select id from public.streams where playback_id = 'st-kart') as kart;
create temp table before as select coalesce(max(id), 0) as id from net.http_request_queue;
grant select on ids to authenticated;

-- The Vault secrets aren't set (the local stack, CI): the stream still ends, nothing is sent.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000003", "role": "authenticated"}';
select is(public.end_my_stream((select pixel from ids)), null::uuid, 'someone else''s stream is not ended');
select is(public.end_my_stream((select kart from ids)), (select kart from ids), 'without the Vault secrets the stream still ends');
reset role;
select is((select count(*)::int from net.http_request_queue where id > (select id from before)), 0, 'and nothing is sent');
select results_eq($$ select channel_arn from private.channels_to_stop() $$, $$ values ('arn:test:channel/kartqueen') $$,
  'housekeeping will ask for that channel, and not the one still live');

-- With them, End stream sends the stop at once.
select vault.create_secret('https://example.supabase.test/', 'project_url');
select vault.create_secret('test-housekeeping-secret', 'stream_housekeeping_secret');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select is(public.end_my_stream((select pixel from ids)), (select pixel from ids), 'the caller''s live stream ends');
reset role;
select results_eq(
  $$ select url, headers ->> 'x-gametime-housekeeping-secret', convert_from(body, 'utf8')::jsonb
     from net.http_request_queue where id > (select id from before) $$,
  $$ values ('https://example.supabase.test/functions/v1/stop-streams', 'test-housekeeping-secret',
             '{"channel_arns": ["arn:test:channel/pixelpilot"]}'::jsonb) $$,
  'one request goes to stop-streams, for the caller''s channel only'
);

-- A second tap ends nothing and sends nothing.
set local role authenticated;
select is(public.end_my_stream((select pixel from ids)), null::uuid, 'a second call finds nothing to end');
reset role;
select is((select count(*)::int from net.http_request_queue where id > (select id from before)), 1, 'and sends no second request');

-- The job repeats the request while the stop window lasts.
select isnt(private.run_stream_housekeeping(), null, 'housekeeping asks again');
select is((select count(*)::int from private.channels_to_stop()), 2, 'for both ended streams');

-- Going live again: the new stream is not cut off by the old one.
insert into public.streams (id, user_id, title, game_id)
values ('00000000-0000-4000-c000-0000000000ff', '00000000-0000-4000-b000-000000000001', 'Back again', '00000000-0000-4000-a000-000000000001');
select results_eq($$ select channel_arn from private.channels_to_stop() $$, $$ values ('arn:test:channel/kartqueen') $$,
  'a streamer with a new stream is not cut off');

-- Ending a pending stream has no broadcast to stop.
update public.streams set ended_at = now() - interval '11 minutes' where id = (select pixel from ids);
create temp table before_pending as select max(id) as id from net.http_request_queue;
set local role authenticated;
select isnt(public.end_my_stream('00000000-0000-4000-c000-0000000000ff'), null::uuid, 'a pending stream ends');
reset role;
select is((select count(*)::int from net.http_request_queue where id > (select id from before_pending)), 0, 'and nothing is sent');

-- pixelpilot's stop window is over; a stream the webhook ended is never stopped.
select results_eq($$ select channel_arn from private.channels_to_stop() $$, $$ values ('arn:test:channel/kartqueen') $$,
  'after 10 minutes the job stops asking');
delete from private.stream_stop_requests;
select is((select count(*)::int from private.channels_to_stop()), 0, 'a stream the streamer did not end is left alone');

-- More channels than stop-streams takes in one request (20) go out in several.
create temp table before_batches as select coalesce(max(id), 0) as id from net.http_request_queue;
select isnt(
  private.request_channel_stop((select array_agg('arn:test:channel/' || lpad(n::text, 2, '0') order by n) from generate_series(1, 45) n)),
  null, 'many channels are sent'
);
select results_eq(
  $$ select jsonb_array_length(b.arns), b.arns ->> 0, b.arns ->> -1
     from (select id, convert_from(body, 'utf8')::jsonb -> 'channel_arns' as arns from net.http_request_queue) b
     where b.id > (select id from before_batches) order by b.id $$,
  $$ values (20, 'arn:test:channel/01', 'arn:test:channel/20'),
            (20, 'arn:test:channel/21', 'arn:test:channel/40'),
            (5, 'arn:test:channel/41', 'arn:test:channel/45') $$,
  'at most 20 to a request, every channel once'
);

select * from finish();
rollback;
