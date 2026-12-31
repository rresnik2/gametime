-- end_my_stream(target) (P3-APP-03, #41). Run with `npm run db:test`.
-- Uses supabase/seed.sql: pixelpilot ...b001 is live; scroller ...b006 has no active stream.
begin;
select plan(12);

create temp table ids as
select (select id from public.streams
        where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live') as pixel_live,
       (select id from public.streams
        where user_id = '00000000-0000-4000-b000-000000000005' and status = 'live') as other_live;
grant select on ids to anon, authenticated;

-- Signed out: not callable.
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$ select public.end_my_stream((select pixel_live from ids)) $$, '42501', null, 'anon cannot call end_my_stream');

reset role;

-- scroller can't end someone else's stream.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select is(public.end_my_stream((select other_live from ids)), null::uuid, 'someone else''s stream is not ended');
select is(public.end_my_stream(gen_random_uuid()), null::uuid, 'an unknown id ends nothing');

-- pixelpilot ends their live stream, and only that one.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select is(public.end_my_stream((select pixel_live from ids)), (select pixel_live from ids), 'ends the caller''s live stream and returns its id');

reset role;

select is((select status::text from public.streams where id = (select other_live from ids)), 'live', 'the other streamer''s stream is still live');
select ok(
  (select ended_at is not null and ended_at <= now() from public.streams where id = (select pixel_live from ids)),
  'ended_at is set'
);
select is(
  (select count(*)::int from public.streams where status = 'live'),
  4,
  'the other four seed streams stay live'
);

-- A dashboard left open on stream A (now ended) can't end stream B, started since from another device.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
insert into public.streams (user_id, title, game_id)
values ('00000000-0000-4000-b000-000000000001', 'Try again', '00000000-0000-4000-a000-000000000002');
select is(public.end_my_stream((select pixel_live from ids)), null::uuid, 'ending the old stream again finds nothing');
select is(
  (select status::text from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and title = 'Try again'),
  'pending',
  'the newer stream is untouched'
);

-- The newer one ends by its own id (cancel before OBS connects), and a second call is a no-op.
select isnt(
  public.end_my_stream((select id from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and title = 'Try again')),
  null::uuid,
  'ends a pending stream'
);
select is(
  public.end_my_stream((select id from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and title = 'Try again')),
  null::uuid,
  'a second call finds nothing to end'
);

-- After ending, a new stream can be created (the one-active-stream index is free again).
select lives_ok(
  $$ insert into public.streams (user_id, title, game_id)
     values ('00000000-0000-4000-b000-000000000001', 'Round three', '00000000-0000-4000-a000-000000000002') $$,
  'a new pending stream can be created after ending'
);

select * from finish();
rollback;
