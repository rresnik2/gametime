-- claim_viewer_cooldown and private.viewer_cooldowns (P3-DATA-07, #107): the per-viewer cooldown
-- behind the `ringward-launch` Edge Function. Run with `npm run db:test` (needs the local stack).
-- Uses scroller (...b006) and kartqueen (...b003) from supabase/seed.sql. now() is fixed for the
-- whole transaction, so "later" is made by moving last_at back.
begin;
select plan(13);

-- ---------------------------------------------------------------------------
-- Only the service role may use it
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select throws_ok(
  $$ select public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'ringward-launch', 4) $$,
  '42501', null, 'a signed-in user cannot claim (or reset) a cooldown'
);
select throws_ok(
  $$ select * from private.viewer_cooldowns $$,
  '42501', null, 'a signed-in user cannot read the cooldowns table'
);
reset role;

set local role anon;
select throws_ok(
  $$ select public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'ringward-launch', 4) $$,
  '42501', null, 'anon cannot claim a cooldown'
);
reset role;

-- ---------------------------------------------------------------------------
-- The service role claims and is refused
-- ---------------------------------------------------------------------------
set local role service_role;

select is(
  public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'ringward-launch', 4),
  0::double precision,
  'the first claim goes through'
);
select ok(
  public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'ringward-launch', 4) between 3.9 and 4,
  'a second claim straight away is refused with the seconds left'
);
select is(
  public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'biosphere-omen', 5),
  0::double precision,
  'another kind of cooldown is separate'
);
select is(
  public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000003', 'ringward-launch', 4),
  0::double precision,
  'another viewer is separate'
);

-- 3 s later: still cooling down, 1 s left.
update private.viewer_cooldowns set last_at = now() - interval '3 seconds'
where viewer_id = '00000000-0000-4000-b000-000000000006' and kind = 'ringward-launch';
select ok(
  public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'ringward-launch', 4) between 0.9 and 1,
  'after 3 of 4 seconds, about 1 s is left'
);
select is(
  (select last_at from private.viewer_cooldowns
   where viewer_id = '00000000-0000-4000-b000-000000000006' and kind = 'ringward-launch'),
  now() - interval '3 seconds',
  'a refused claim does not restart the cooldown'
);

-- 4 s later: it has run out.
update private.viewer_cooldowns set last_at = now() - interval '4 seconds'
where viewer_id = '00000000-0000-4000-b000-000000000006' and kind = 'ringward-launch';
select is(
  public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'ringward-launch', 4),
  0::double precision,
  'after the cooldown a claim goes through again'
);
select is(
  (select last_at from private.viewer_cooldowns
   where viewer_id = '00000000-0000-4000-b000-000000000006' and kind = 'ringward-launch'),
  now(),
  'and restarts the cooldown'
);

select throws_ok(
  $$ select public.claim_viewer_cooldown('00000000-0000-4000-b000-000000000006', 'ringward-launch', 0) $$,
  '22023', null, 'a cooldown of 0 s is a mistake, not a free pass'
);
select throws_ok(
  $$ select public.claim_viewer_cooldown(null, 'ringward-launch', 4) $$,
  '22023', null, 'a missing viewer is refused'
);
reset role;

select * from finish();
rollback;
