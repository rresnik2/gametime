-- Avatars storage bucket (P2-DATA-03, #20), for edit profile (P2-APP-07, #15).
--
-- A public bucket: anyone can load an avatar by its public URL
-- (`/storage/v1/object/public/avatars/<user id>/<file>`), which is what profiles.avatar_url holds.
-- Storage serves public files without checking these policies, so there is no read-all policy:
-- that would only let anyone list every user's files.
--
-- Signed-in users can write only under a folder named after their own id. Storage needs SELECT on
-- a file to overwrite it (upsert), so owners can also see their own folder. Size and type limits
-- are on the bucket, so Storage refuses anything else before it reaches the database.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "Avatar owners see their own folder" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users upload avatars to their own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users replace their own avatars" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users delete their own avatars" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
