-- The Biosphere Realm's game_sessions switches and Realtime channel policies (P3-DATA-08,
-- decisions 017 and 018). Run with `npm run db:test` (needs the local stack). Uses the users and
-- games from supabase/seed.sql.
--
--   scroller     ...b006  host: a live Biosphere stream (made below)
--   squadseeker  ...b007  host of a pending Biosphere stream
--   nova         ...b002  a stranger to both
begin;
select plan(25);

-- Fixtures, as the database owner (the service role writes stream status). Everything here is
-- rolled back at the end.
create schema tst;
grant usage on schema tst to anon, authenticated;
create table tst.fx (name text primary key, id uuid);
grant select on tst.fx to anon, authenticated;

-- P3-DATA-06 (#58) makes The Biosphere Realm an original game; the seed may not yet.
update public.games set is_original = true where slug = 'the-biosphere-realm';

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
  values ('00000000-0000-4000-b000-000000000006', 'Raining frogs', '00000000-0000-4000-a000-00000000000b', 'live', now())
  returning id
)
insert into tst.fx select 'live', id from s;

with s as (
  insert into public.streams (user_id, title, game_id, status, started_at, ended_at)
  values ('00000000-0000-4000-b000-000000000006', 'Yesterday''s world', '00000000-0000-4000-a000-00000000000b', 'ended', now() - interval '1 day', now() - interval '23 hours')
  returning id
)
insert into tst.fx select 'ended', id from s;

with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000007', 'Seeding the world', '00000000-0000-4000-a000-00000000000b')
  returning id
)
insert into tst.fx select 'pending', id from s;

-- A message left on the ended stream's channel (as the owner, past the policies), so "nobody
-- receives it" is a real check rather than an empty channel.
insert into realtime.messages (topic, extension, event, payload, private)
select 'biosphere:' || id, 'broadcast', 'test', '{}'::jsonb, true from tst.fx where name = 'ended';

-- Sends a broadcast on a topic as the current role; Realtime sets realtime.topic per message.
create function tst.send(topic text, ext text default 'broadcast') returns void language sql as $$
  select set_config('realtime.topic', topic, true);
  insert into realtime.messages (topic, extension, event, payload, private)
  values (topic, ext, 'test', '{}'::jsonb, true);
$$;
grant execute on function tst.send(text, text) to anon, authenticated;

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

-- The live session's switches as 'omens,chaos', as the current role.
create function tst.switches() returns text language sql as $$
  select omens_enabled::text || ',' || chaos_enabled::text
  from public.game_sessions where stream_id = (select id from tst.fx where name = 'live');
$$;
grant execute on function tst.switches() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- game_sessions as scroller (the host)
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select lives_ok(
  $$ insert into public.game_sessions (stream_id, host_id)
     select id, '00000000-0000-4000-b000-000000000006' from tst.fx where name = 'live' $$,
  'a streamer creates a session for their own live Biosphere stream'
);
select is(tst.switches(), 'true,false', 'omens are on and chaos is off by default');
select lives_ok(
  $$ update public.game_sessions set omens_enabled = false, chaos_enabled = true
     where stream_id = (select id from tst.fx where name = 'live') $$,
  'the host turns omens off and chaos on'
);
select is(tst.switches(), 'false,true', 'the host''s switches are saved');

-- squadseeker opens a session for their pending stream with chaos already on.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
select lives_ok(
  $$ insert into public.game_sessions (stream_id, host_id, omens_enabled, chaos_enabled)
     select id, '00000000-0000-4000-b000-000000000007', true, true from tst.fx where name = 'pending' $$,
  'a streamer sets the switches when creating the session'
);
select is(
  (select chaos_enabled from public.game_sessions where stream_id = (select id from tst.fx where name = 'pending')),
  true, 'the switches set at insert are kept'
);

-- A stranger can read the live session but not change it.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select lives_ok(
  $$ update public.game_sessions set omens_enabled = true, chaos_enabled = false
     where stream_id = (select id from tst.fx where name = 'live') $$,
  'a stranger''s update runs but matches no rows'
);
select is(tst.switches(), 'false,true', 'a stranger cannot change someone else''s switches');
select is(
  (select count(*)::int from public.game_sessions where stream_id = (select id from tst.fx where name = 'pending')),
  0, 'a stranger cannot read the session of a stream that isn''t live'
);

-- ---------------------------------------------------------------------------
-- Signed-out viewers
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select is(tst.switches(), 'false,true', 'anyone can read a live session''s switches');
select throws_ok(
  $$ update public.game_sessions set omens_enabled = true
     where stream_id = (select id from tst.fx where name = 'live') $$,
  '42501', null, 'signed-out viewers cannot change the switches'
);

-- ---------------------------------------------------------------------------
-- Realtime: biosphere:<stream_id>
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select lives_ok(
  $$ select tst.send('biosphere:' || (select id from tst.fx where name = 'live')) $$,
  'the host sends on their live stream''s channel'
);
select throws_ok(
  $$ select tst.send('biosphere:' || (select id from tst.fx where name = 'ended')) $$,
  '42501', null, 'the host cannot send on an ended stream''s channel'
);
select throws_ok(
  $$ select tst.send('biosphere:not-a-stream') $$,
  '42501', null, 'malformed topics are refused'
);
select throws_ok(
  $$ select tst.send('biosphere:' || (select id from tst.fx where name = 'pending')) $$,
  '42501', null, 'a host cannot send on another streamer''s channel'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
select lives_ok(
  $$ select tst.send('biosphere:' || (select id from tst.fx where name = 'pending')) $$,
  'the host sends on their pending stream''s channel'
);
select is(
  tst.received('biosphere:' || (select id from tst.fx where name = 'pending')),
  1, 'the host receives their pending stream''s channel'
);

-- nova, a stranger.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select tst.send('biosphere:' || (select id from tst.fx where name = 'live')) $$,
  '42501', null, 'a stranger cannot send on someone else''s channel'
);
select is(
  tst.received('biosphere:' || (select id from tst.fx where name = 'live')),
  1, 'any signed-in user receives a live stream''s channel'
);
select is(
  tst.received('biosphere:' || (select id from tst.fx where name = 'pending')),
  0, 'a stranger cannot receive a stream''s channel before it goes live'
);
select is(
  tst.received('biosphere:' || (select id from tst.fx where name = 'ended')),
  0, 'nobody receives an ended stream''s channel'
);
select throws_ok(
  $$ select tst.send('ringward:' || (select id from tst.fx where name = 'live')) $$,
  '42501', null, 'a stranger cannot send on the stream''s Ringward topic either'
);

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  tst.received('biosphere:' || (select id from tst.fx where name = 'live')),
  0, 'signed-out viewers receive nothing'
);
select throws_ok(
  $$ select tst.send('biosphere:' || (select id from tst.fx where name = 'live')) $$,
  '42501', null, 'signed-out viewers cannot send'
);

-- The policies are for broadcast only: the host cannot write presence on their channel.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select throws_ok(
  $$ select tst.send('biosphere:' || (select id from tst.fx where name = 'live'), 'presence') $$,
  '42501', null, 'only broadcast messages pass the Biosphere policies'
);

select * from finish();
rollback;
