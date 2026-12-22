-- Avatars bucket (P2-DATA-03, #20). Run with `npm run db:test`.
-- Seed users: pixelpilot ...b001 and nova ...b002. Storage serves the files; these tests check the
-- bucket's settings and the storage.objects policies it relies on.
begin;
select plan(17);

select results_eq(
  $$ select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars' $$,
  $$ values (true, 2097152::bigint, array['image/jpeg', 'image/png', 'image/webp']) $$,
  'a public avatars bucket, at most 2 MB, images only'
);

-- Storage blocks deletes run straight on its tables unless this is set; the tests need them to
-- check the delete policy.
set local storage.allow_delete_query = 'true';

-- ---------------------------------------------------------------------------
-- pixelpilot uploads an avatar
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata)
     values ('avatars', '00000000-0000-4000-b000-000000000001/avatar.png', '{"v": 1}') $$,
  'a user can upload to their own folder'
);

-- ---------------------------------------------------------------------------
-- nova tries to touch it
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('avatars', '00000000-0000-4000-b000-000000000001/avatar.png') $$,
  '42501', null, 'a user can''t upload into someone else''s folder'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('avatars', '00000000-0000-4000-b000-000000000001/other.png') $$,
  '42501', null, 'not even under a new file name'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('avatars', 'avatar.png') $$,
  '42501', null, 'or at the top of the bucket'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'avatars'), 0,
  'a user can''t list other people''s avatars'
);

-- Overwrite and delete pixelpilot's file: RLS hides it, so nothing happens.
update storage.objects set metadata = '{"v": 2}'
  where bucket_id = 'avatars' and name = '00000000-0000-4000-b000-000000000001/avatar.png';
delete from storage.objects
  where bucket_id = 'avatars' and name = '00000000-0000-4000-b000-000000000001/avatar.png';

-- nova's own avatar: upload, see, replace.
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata)
     values ('avatars', '00000000-0000-4000-b000-000000000002/avatar.png', '{"v": 1}') $$,
  'nova uploads her own'
);
select is(
  (select array_agg(name) from storage.objects where bucket_id = 'avatars'),
  array['00000000-0000-4000-b000-000000000002/avatar.png'],
  'and sees only her own folder'
);
update storage.objects set metadata = '{"v": 2}'
  where bucket_id = 'avatars' and name = '00000000-0000-4000-b000-000000000002/avatar.png';
select is(
  (select metadata ->> 'v' from storage.objects where name = '00000000-0000-4000-b000-000000000002/avatar.png'),
  '2', 'a user can replace their own avatar'
);
select throws_ok(
  $$ update storage.objects set name = '00000000-0000-4000-b000-000000000001/stolen.png'
     where bucket_id = 'avatars' and name = '00000000-0000-4000-b000-000000000002/avatar.png' $$,
  '42501', null, 'but can''t move it into someone else''s folder'
);

-- ---------------------------------------------------------------------------
-- Signed out
-- ---------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('avatars', '00000000-0000-4000-b000-000000000001/anon.png') $$,
  '42501', null, 'signed out, nobody can upload'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'avatars'), 0,
  'or list avatars (the public URL still serves them)'
);
update storage.objects set metadata = '{"v": 3}' where bucket_id = 'avatars';
delete from storage.objects where bucket_id = 'avatars';

-- ---------------------------------------------------------------------------
-- What's left
-- ---------------------------------------------------------------------------
reset role;
select is(
  (select metadata ->> 'v' from storage.objects where name = '00000000-0000-4000-b000-000000000001/avatar.png'),
  '1', 'pixelpilot''s avatar was neither overwritten by nova nor signed out'
);
select is(
  (select metadata ->> 'v' from storage.objects where name = '00000000-0000-4000-b000-000000000002/avatar.png'),
  '2', 'nova''s survived the signed-out update too'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'avatars'), 2,
  'neither delete removed anything'
);

-- nova deletes her own; pixelpilot's stays.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
delete from storage.objects where bucket_id = 'avatars';
reset role;
select is(
  (select array_agg(name) from storage.objects where bucket_id = 'avatars'),
  array['00000000-0000-4000-b000-000000000001/avatar.png'],
  'a user can delete their own avatar and only theirs'
);
select is(
  (select count(*)::int from storage.objects where bucket_id <> 'avatars'
     and name like '00000000-0000-4000-b000-00000000000_/%'), 0,
  'nothing landed in another bucket'
);

select * from finish();
rollback;
