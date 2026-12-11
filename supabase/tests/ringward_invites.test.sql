-- Ringward duo invites (P2-GAME-08, decision 020): create_ringward_invite,
-- claim_ringward_partner and remove_ringward_partner. Run with `npm run db:test`.
-- Uses the users and games from supabase/seed.sql.
--
--   scroller     ...b006  host of a live Ringward stream (made below)
--   pixelpilot   ...b001  the first partner
--   kartqueen    ...b002  a stranger, later the replacement partner
--   squadseeker  ...b007  host of a stream that ends mid-test
begin;
select plan(29);

-- Fixtures, as the database owner. Everything here is rolled back at the end.
create schema tst;
grant usage on schema tst to anon, authenticated;
create table tst.fx (name text primary key, id uuid, code text);
grant select, insert, update on tst.fx to authenticated;

with s as (
  insert into public.streams (user_id, title, game_id, status, started_at)
  values ('00000000-0000-4000-b000-000000000006', 'Fish in a barrel', '00000000-0000-4000-a000-000000000001', 'live', now())
  returning id
)
insert into tst.fx (name, id) select 'live', id from s;

with s as (
  insert into public.streams (user_id, title, game_id)
  values ('00000000-0000-4000-b000-000000000007', 'Soon over', '00000000-0000-4000-a000-000000000001')
  returning id
)
insert into tst.fx (name, id) select 'ending', id from s;

insert into public.game_sessions (stream_id, host_id)
select id, '00000000-0000-4000-b000-000000000006' from tst.fx where name = 'live';
insert into public.game_sessions (stream_id, host_id)
select id, '00000000-0000-4000-b000-000000000007' from tst.fx where name = 'ending';

create function tst.partner(name text) returns uuid language sql security definer as $$
  select gs.partner_id from public.game_sessions gs join tst.fx f on f.id = gs.stream_id where f.name = $1;
$$;
grant execute on function tst.partner(text) to authenticated;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Making an invite
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select public.create_ringward_invite((select id from tst.fx where name = 'live')) $$,
  '42501', 'Only the host of a pending or live stream can invite a partner',
  'a stranger cannot make an invite for someone else''s stream'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
insert into tst.fx (name, code)
values ('code1', public.create_ringward_invite((select id from tst.fx where name = 'live')));
select is(char_length((select code from tst.fx where name = 'code1')), 64, 'the host gets a 64-character code');
select throws_ok(
  $$ select * from public.ringward_invites $$,
  '42501', null, 'clients cannot read the invite codes, not even the host'
);
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code1')) $$,
  '42501', 'You are the host of this stream; open the link in your partner''s browser',
  'the host cannot claim their own invite'
);

-- ---------------------------------------------------------------------------
-- Claiming it
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), 'wrong-code') $$,
  '42501', 'This invite link is not valid or was already used',
  'a wrong code is refused'
);
select is(tst.partner('live'), null, 'a wrong code leaves the seat empty');
select throws_ok(
  $$ select public.claim_ringward_partner(gen_random_uuid(), (select code from tst.fx where name = 'code1')) $$,
  '42501', 'This invite link is not valid',
  'a stream with no session is refused'
);
select lives_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code1')) $$,
  'a signed-in friend with the code claims the seat'
);
select is(tst.partner('live'), '00000000-0000-4000-b000-000000000001'::uuid, 'the friend is now the partner');
select lives_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code1')) $$,
  'the partner opening the same link again (a reload) is fine'
);
select throws_ok(
  $$ select public.create_ringward_invite((select id from tst.fx where name = 'live')) $$,
  '42501', 'Only the host of a pending or live stream can invite a partner',
  'the partner cannot make invites'
);
select throws_ok(
  $$ select public.remove_ringward_partner((select id from tst.fx where name = 'live')) $$,
  '42501', 'Only the host can remove the partner',
  'the partner cannot remove themselves through the host''s function'
);

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code1')) $$,
  '42501', 'This invite link is not valid or was already used',
  'a code works only once'
);
select is(tst.partner('live'), '00000000-0000-4000-b000-000000000001'::uuid, 'a used code cannot take the seat');

-- ---------------------------------------------------------------------------
-- A new link replaces the partner; making a new one cancels the old one
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
insert into tst.fx (name, code)
values ('code2', public.create_ringward_invite((select id from tst.fx where name = 'live')));
insert into tst.fx (name, code)
values ('code3', public.create_ringward_invite((select id from tst.fx where name = 'live')));

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code2')) $$,
  '42501', 'This invite link is not valid or was already used',
  'a newer invite cancels the older code'
);
select lives_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code3')) $$,
  'a friend claims the newest code'
);
select is(tst.partner('live'), '00000000-0000-4000-b000-000000000002'::uuid, 'the new friend replaces the old partner');

-- ---------------------------------------------------------------------------
-- Removing the partner
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
insert into tst.fx (name, code)
values ('code4', public.create_ringward_invite((select id from tst.fx where name = 'live')));
select lives_ok(
  $$ select public.remove_ringward_partner((select id from tst.fx where name = 'live')) $$,
  'the host removes the partner'
);
select is(tst.partner('live'), null, 'the seat is empty again');

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code4')) $$,
  '42501', 'This invite link is not valid or was already used',
  'removing the partner also cancels an unused invite'
);

-- An anonymous session (if D4 ever turns them on) has no profile to be a partner.
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000003", "role": "authenticated", "is_anonymous": true}';
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), 'whatever') $$,
  '42501', 'Sign in with a GameTime account first',
  'anonymous sessions cannot claim a seat'
);

-- ---------------------------------------------------------------------------
-- Codes expire after 24 hours
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
insert into tst.fx (name, code)
values ('code6', public.create_ringward_invite((select id from tst.fx where name = 'live')));

reset role;
update public.ringward_invites set created_at = now() - interval '25 hours'
where stream_id = (select id from tst.fx where name = 'live');
set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'live'), (select code from tst.fx where name = 'code6')) $$,
  '42501', 'This invite link has expired; ask the host for a new one',
  'a code older than 24 hours cannot be claimed'
);
select is(tst.partner('live'), null, 'an expired code leaves the seat empty');

-- ---------------------------------------------------------------------------
-- An ended stream
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
insert into tst.fx (name, code)
values ('code5', public.create_ringward_invite((select id from tst.fx where name = 'ending')));

reset role;
update public.streams set status = 'ended', ended_at = now() where id = (select id from tst.fx where name = 'ending');
set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$ select public.claim_ringward_partner((select id from tst.fx where name = 'ending'), (select code from tst.fx where name = 'code5')) $$,
  '42501', 'This stream has ended',
  'an ended stream''s invite cannot be claimed'
);
select is(tst.partner('ending'), null, 'the ended stream has no partner');

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000007", "role": "authenticated"}';
select throws_ok(
  $$ select public.create_ringward_invite((select id from tst.fx where name = 'ending')) $$,
  '42501', 'Only the host of a pending or live stream can invite a partner',
  'no new invites once the stream has ended'
);

-- ---------------------------------------------------------------------------
-- Signed-out callers
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select public.claim_ringward_partner('00000000-0000-4000-b000-000000000000', 'x') $$,
  '42501', null, 'signed-out viewers cannot claim a seat'
);
select throws_ok(
  $$ select public.create_ringward_invite('00000000-0000-4000-b000-000000000000') $$,
  '42501', null, 'signed-out viewers cannot make invites'
);
select throws_ok(
  $$ select public.remove_ringward_partner('00000000-0000-4000-b000-000000000000') $$,
  '42501', null, 'signed-out viewers cannot remove partners'
);

select * from finish();
rollback;
