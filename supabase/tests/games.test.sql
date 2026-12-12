-- The games list, play_url and cover art (P3-DATA-06, P3-GAME-01). Run with `npm run db:test` (needs the local stack).
begin;
select plan(7);

select results_eq(
  $$ select slug from public.games where is_original order by slug $$,
  $$ values ('ringward'::text), ('the-biosphere-realm'::text) $$,
  'Ringward and The Biosphere Realm are the original games (decision 017)'
);
select is(
  (select play_url from public.games where slug = 'ringward'),
  'https://ringward-umber.vercel.app',
  'Ringward links to its production web build'
);
select is(
  (select count(*)::int from public.games where play_url is not null and not is_original),
  0,
  'only original games have a play_url'
);
select throws_ok(
  $$ update public.games set play_url = 'http://example.com' where slug = 'ringward' $$,
  '23514', null, 'play_url must be https'
);

select is(
  (select cover_art_url from public.games where slug = 'ringward'),
  'https://ringward-umber.vercel.app/cover.png',
  'Ringward has cover art from its own deployment (P3-GAME-01)'
);

-- Clients read games but never change them (service role only).
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is(
  (select play_url from public.games where slug = 'ringward'),
  'https://ringward-umber.vercel.app',
  'anon can read play_url'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
update public.games set play_url = 'https://evil.example' where slug = 'ringward';
reset role;
select is(
  (select play_url from public.games where slug = 'ringward'),
  'https://ringward-umber.vercel.app',
  'a signed-in user cannot change play_url'
);

select * from finish();
rollback;
