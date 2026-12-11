-- end_my_stream() (P3-APP-03, #41). Run with `npm run db:test`.
-- Uses supabase/seed.sql: pixelpilot ...b001 is live; scroller ...b006 has no active stream.
begin;
select plan(9);

-- Signed out: not callable.
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$ select public.end_my_stream() $$, '42501', null, 'anon cannot call end_my_stream');

reset role;

-- scroller has nothing to end.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select is(public.end_my_stream(), null::uuid, 'returns null when the caller has no pending or live stream');

-- pixelpilot ends their live stream, and only theirs.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select isnt(public.end_my_stream(), null::uuid, 'ends the caller''s live stream and returns its id');

reset role;

select is(
  (select count(*)::int from public.streams
    where user_id = '00000000-0000-4000-b000-000000000001' and status in ('pending', 'live')),
  0,
  'the caller has no active stream afterwards'
);
select ok(
  (select ended_at is not null and ended_at <= now() from public.streams
    where user_id = '00000000-0000-4000-b000-000000000001' and title = 'Ranked grind to Diamond, come hang'),
  'ended_at is set'
);
select is(
  (select count(*)::int from public.streams where status = 'live'),
  4,
  'the other four seed streams stay live'
);

-- A pending stream ends too (cancel before OBS connects), and a second call is a no-op.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
insert into public.streams (user_id, title, game_id)
values ('00000000-0000-4000-b000-000000000001', 'Try again', '00000000-0000-4000-a000-000000000002');
select isnt(public.end_my_stream(), null::uuid, 'ends a pending stream');
select is(public.end_my_stream(), null::uuid, 'a second call finds nothing to end');

-- After ending, a new stream can be created (the one-active-stream index is free again).
select lives_ok(
  $$ insert into public.streams (user_id, title, game_id)
     values ('00000000-0000-4000-b000-000000000001', 'Round three', '00000000-0000-4000-a000-000000000002') $$,
  'a new pending stream can be created after ending'
);

select * from finish();
rollback;
