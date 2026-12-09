-- game_sessions and Ringward Realtime channel policies (P2-DATA-08, decision 010).
-- Run with `npm run db:test` (needs the local stack). Uses the users and games from supabase/seed.sql.
--
--   scroller     ...b006  host: a live Ringward stream (made below)
--   pixelpilot   ...b001  invited as scroller's duo partner; their own live stream is another game
--   kartqueen    ...b002  a stranger to scroller's session
--   squadseeker  ...b007  host of a pending Ringward stream with no partner
begin;
select plan(29);

-- Fixtures, as the database owner (the service role writes stream status). Everything here is
-- rolled back at the end.
create schema tst;
grant usage on schema tst to anon, authenticated;
create table tst.fx (name text primary key, id uuid);
grant select on tst.fx to anon, authenticated;

-- realtime.messages is partitioned by day and the Realtime service creates the partitions; make
-- sure one covers today, in case the local stack hasn't yet.
do $$
begin
  insert into realtime.messages (topic, extension, event, payload, private)
  values ('pgtap-probe', 'broadcast', 'probe', '{}'::jsonb, true);
  delete from realtime.messages where topic = 'pgtap-probe';
exception when others then
  execute format(
    'create table realtime.messages_pgtap partition of realtime.messages for values from (%L) to (%L)',
    current_date - 1, current_date + 2
  );
end;
$$;

with s as (
  insert into public.streams (user_id, title, game_id, status, started_at)
  values ('00000000-0000-4000-b000-000000000006', 'Fish in a barrel', '00000000-0000-4000-a000-000000000001', 'live', now())
  returning id
)
insert into tst.fx select 'live', id from s;

with s as (
  insert into public.streams (user_id, title, game_id, status, started_at, ended_at)
  values ('00000000-0000-4000-b000-000000000006', 'Yesterday', '00000000-0000-4000-a000-000000000001', 'ended', now() - interval '1 day', now() - interval '23 hours')
  returning id
)
insert into tst.fx select 'ended', id from s;

with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000007', 'Warming up', '00000000-0000-4000-a000-000000000001')
  returning id
)
insert into tst.fx select 'pending', id from s;

insert into tst.fx
select 'other_game', id from public.streams
where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live';

-- Sends a broadcast on a topic as the current role; Realtime sets realtime.topic per message.
create function tst.send(topic text) returns void language sql as $$
  select set_config('realtime.topic', topic, true);
  insert into realtime.messages (topic, extension, event, payload, private)
  values (topic, 'broadcast', 'test', '{}'::jsonb, true);
$$;

grant execute on function tst.send(text) to anon, authenticated;

-- How many broadcasts on a topic the current role can receive.
-- A role with no privilege on the table at all also receives nothing.
create function tst.received(t text) returns integer language plpgsql as $$
declare
  n integer;
begin
  perform set_config('realtime.topic', t, true);
  select count(*)::int into n from realtime.messages m where m.topic = t;
  return n;
exception when insufficient_privilege then
  return 0;
end;
$$;
grant execute on function tst.received(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- game_sessions as scroller (the host)
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select lives_ok(
  $$ insert into public.game_sessions (stream_id, host_id)
     select id, '00000000-0000-4000-b000-000000000006' from tst.fx where name = 'live' $$,
  'a streamer creates a session for their own live Ringward stream'
);
select is(
  (select raids_enabled from public.game_sessions where stream_id = (select id from tst.fx where name = 'live')),
  true, 'raids are on by default'
);
select throws_ok(
  $$ insert into public.game_sessions (stream_id, host_id)
     select id, '00000000-0000-4000-b000-000000000006' from tst.fx where name = 'ended' $$,
  '42501', null, 'no session for an ended stream'
);
select throws_ok(
  $$ insert into public.game_sessions (stream_id, host_id)
     select id, '00000000-0000-4000-b000-000000000006' from tst.fx where name = 'pending' $$,
  '42501', null, 'no session for someone else''s stream'
);
select lives_ok(
  $$ update public.game_sessions
     set partner_id = '00000000-0000-4000-b000-000000000001', raids_enabled = false
     where stream_id = (select id from tst.fx where name = 'live') $$,
  'the host sets the partner and turns raids off'
);
select throws_ok(
  $$ update public.game_sessions set host_id = '00000000-0000-4000-b000-000000000002'
     where stream_id = (select id from tst.fx where name = 'live') $$,
  '42501', null, 'the host cannot hand the session to someone else'
);
select throws_ok(
  $$ update public.game_sessions set partner_id = host_id
     where stream_id = (select id from tst.fx where name = 'live') $$,
  '23514', null, 'the host cannot be their own partner'
);

-- pixelpilot's live stream is another game, so it can't have a session.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$ insert into public.game_sessions (stream_id, host_id)
     select id, '00000000-0000-4000-b000-000000000001' from tst.fx where name = 'other_game' $$,
  '42501', null, 'no session for a stream of a game other than the original'
);

-- squadseeker opens a session for their pending stream.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
select lives_ok(
  $$ insert into public.game_sessions (stream_id, host_id)
     select id, '00000000-0000-4000-b000-000000000007' from tst.fx where name = 'pending' $$,
  'a streamer creates a session for their own pending stream'
);

-- A stranger can read the live session but not change it.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select lives_ok(
  $$ update public.game_sessions set raids_enabled = true, partner_id = null
     where stream_id = (select id from tst.fx where name = 'live') $$,
  'a stranger''s update runs but matches no rows'
);
select is(
  (select raids_enabled from public.game_sessions where stream_id = (select id from tst.fx where name = 'live')),
  false, 'a stranger cannot change someone else''s session'
);
select is(
  (select count(*)::int from public.game_sessions where stream_id = (select id from tst.fx where name = 'pending')),
  0, 'a stranger cannot read the session of a stream that isn''t live'
);

-- ---------------------------------------------------------------------------
-- Signed-out viewers
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select is(
  (select count(*)::int from public.game_sessions where stream_id = (select id from tst.fx where name = 'live')),
  1, 'anyone can read the session of a live stream'
);
select throws_ok(
  $$ insert into public.game_sessions (stream_id, host_id)
     select id, '00000000-0000-4000-b000-000000000006' from tst.fx where name = 'ended' $$,
  '42501', null, 'signed-out viewers cannot create sessions'
);

-- ---------------------------------------------------------------------------
-- Realtime: the raids channel ringward:<stream_id>
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select lives_ok(
  $$ select tst.send('ringward:' || (select id from tst.fx where name = 'live')) $$,
  'the host sends raid events on their stream''s channel'
);
select throws_ok(
  $$ select tst.send('ringward:' || (select id from tst.fx where name = 'ended')) $$,
  '42501', null, 'the host cannot send on an ended stream''s channel'
);
select throws_ok(
  $$ select tst.send('ringward:not-a-stream') $$,
  '42501', null, 'malformed topics are refused'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select tst.send('ringward:' || (select id from tst.fx where name = 'live')) $$,
  '42501', null, 'a stranger cannot send on someone else''s raids channel'
);
select is(
  tst.received('ringward:' || (select id from tst.fx where name = 'live')),
  1, 'any signed-in user receives a live stream''s raid events'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  tst.received('ringward:' || (select id from tst.fx where name = 'live')),
  0, 'signed-out viewers receive nothing'
);

-- ---------------------------------------------------------------------------
-- Realtime: the duo channel ringward-duo:<stream_id>
-- ---------------------------------------------------------------------------
set local role authenticated;

-- squadseeker sends on their own duo channel, which has no partner.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
do $$ begin perform tst.send('ringward-duo:' || (select id from tst.fx where name = 'pending')); end $$;

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select lives_ok(
  $$ select tst.send('ringward-duo:' || (select id from tst.fx where name = 'live')) $$,
  'the host sends on the duo channel'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$ select tst.send('ringward-duo:' || (select id from tst.fx where name = 'live')) $$,
  'the partner sends on the duo channel'
);
select is(
  tst.received('ringward-duo:' || (select id from tst.fx where name = 'live')),
  2, 'the partner receives the duo channel'
);
select is(
  tst.received('ringward-duo:' || (select id from tst.fx where name = 'pending')),
  0, 'a partner cannot read another stream''s duo channel'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select tst.send('ringward-duo:' || (select id from tst.fx where name = 'live')) $$,
  '42501', null, 'a stranger cannot send on the duo channel'
);
select is(
  tst.received('ringward-duo:' || (select id from tst.fx where name = 'live')),
  0, 'a stranger cannot read the duo channel'
);

-- The channel check is in `private`, not the API-exposed `public` schema (20261208000500).
select hasnt_function('public', 'can_use_ringward_channel', array['uuid', 'text', 'text'],
  'can_use_ringward_channel is not in the API-exposed public schema');
select is_definer('private', 'can_use_ringward_channel', array['uuid', 'text', 'text'],
  'private.can_use_ringward_channel reads streams and sessions with elevated rights');
select ok(not has_function_privilege('anon', 'private.can_use_ringward_channel(uuid, text, text)', 'execute'),
  'anon may not call the channel check');

select * from finish();
rollback;
