-- Chat filters (P3-DATA-02, #54): the built-in list and "block links", enforced on insert, and
-- each streamer's switches private to them. Run with `npm run db:test`.
-- Seed users: pixelpilot ...b001 (adult, has a live stream), scroller ...b006 (adult viewer).
begin;
select plan(26);

create temp table ids as
select (select id from public.streams
        where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live' limit 1) as live;
grant select on ids to anon, authenticated;

-- Chat in pixelpilot's live stream as scroller.
create function pg_temp.say(msg text) returns void language sql as $$
  insert into public.chat_messages (stream_id, user_id, text)
  values ((select live from ids), '00000000-0000-4000-b000-000000000006', msg);
$$;

-- ---------------------------------------------------------------------------
-- No settings row: built-in list on, links allowed
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select throws_ok($$ select pg_temp.say('you retard') $$,
  'P0001', 'Not sent: blocked by the streamer''s chat filters', 'a listed word is refused with the text the sender sees');
select throws_ok($$ select pg_temp.say('YOU RETARD') $$, 'P0001', null, 'matching ignores case');
select throws_ok($$ select pg_temp.say('r3t4rd lol') $$, 'P0001', null, 'number swaps are undone');
select throws_ok($$ select pg_temp.say('retards everywhere') $$, 'P0001', null, 'a plural matches');
select throws_ok($$ select pg_temp.say('retard!') $$, 'P0001', null, 'punctuation after a word still matches');
select throws_ok($$ select pg_temp.say('just kill   yourself') $$, 'P0001', null, 'a phrase matches across extra spaces');
select throws_ok($$ select pg_temp.say('kill-yourself') $$, 'P0001', null, 'a phrase matches across punctuation');
select throws_ok($$ select pg_temp.say('retaaaard') $$, 'P0001', null, 'a stretched letter matches');
select throws_ok($$ select pg_temp.say('kys') $$, 'P0001', null, 'a short term matches on its own');

select lives_ok($$ select pg_temp.say('Scunthorpe won on penalties') $$, 'a listed word inside another word passes');
select lives_ok($$ select pg_temp.say('my therapist plays this, grape flavour') $$, 'therapist and grape pass');
select lives_ok($$ select pg_temp.say('flame retardant armor is broken') $$, 'retardant passes');
select lives_ok($$ select pg_temp.say('clip it: example.com/gg') $$, 'links are allowed by default');

-- ---------------------------------------------------------------------------
-- The switches are the streamer's alone
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.chat_filters (user_id, block_links) values ('00000000-0000-4000-b000-000000000001', true) $$,
  '42501', null, 'nobody can set another streamer''s filters');

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select lives_ok($$ insert into public.chat_filters (block_links) values (true) $$, 'a streamer turns on "block links"');
select is((select count(*)::int from public.chat_filters), 1, 'the streamer sees their own row');

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select is((select count(*)::int from public.chat_filters), 0, 'others can''t read a streamer''s filters');
update public.chat_filters set block_links = false;
select throws_ok($$ select pg_temp.say('https://cheats.example') $$, 'P0001', null,
  'others can''t switch a streamer''s filters off');
select throws_ok($$ select * from private.chat_filter_terms $$, '42501', null, 'clients can''t read the built-in list');

-- ---------------------------------------------------------------------------
-- "Block links" on
-- ---------------------------------------------------------------------------
select throws_ok($$ select pg_temp.say('free skins at www.example.net') $$, 'P0001', null, 'www. is a link');
select throws_ok($$ select pg_temp.say('join DISCORD.GG/abc') $$, 'P0001', null, 'a bare domain is a link, in any case');
select lives_ok($$ select pg_temp.say('gg.wp, e.g. that last round') $$, 'dots that aren''t addresses pass');

-- ---------------------------------------------------------------------------
-- Built-in list off
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
update public.chat_filters set use_builtin_list = false, block_links = false;

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select lives_ok($$ select pg_temp.say('retard') $$, 'with the list off, listed words pass');
select lives_ok($$ select pg_temp.say('https://example.com') $$, 'with links allowed again, links pass');

-- ---------------------------------------------------------------------------
-- Signed out
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$ select count(*) from public.chat_filters $$, '42501', null, 'signed-out visitors can''t read filters');

-- The streamer's own row can go back to the defaults.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
delete from public.chat_filters;
select is((select count(*)::int from public.chat_filters), 0, 'a streamer can reset to the defaults');

select * from finish();
rollback;
