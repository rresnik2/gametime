-- stream_keys (decision 006, P3-VID-01): only the owner reads their key and ingest; nobody but
-- the service role writes. Run with `npm run db:test` (needs the local stack).
begin;
select plan(5);

-- As the service role (the create-live-stream Edge Function), store pixelpilot's ingest.
insert into public.stream_keys (user_id, provider, provider_stream_id, stream_key, ingest_url, playback_url)
values (
  '00000000-0000-4000-b000-000000000001', 'ivs', 'arn:test:channel/pixelpilot', 'sk_test_pixelpilot',
  'rtmps://test.global-contribute.live-video.net:443/app/', 'https://test.playback.live-video.net/x.m3u8'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000001", "role": "authenticated"}';

select is(
  (select ingest_url from public.stream_keys),
  'rtmps://test.global-contribute.live-video.net:443/app/',
  'the owner reads their own ingest URL'
);
select is((select stream_key from public.stream_keys), 'sk_test_pixelpilot', 'the owner reads their own key');

-- The owner can't change it: no update policy, so the update touches nothing.
update public.stream_keys set ingest_url = 'rtmps://evil/app/';
select is((select ingest_url from public.stream_keys), 'rtmps://test.global-contribute.live-video.net:443/app/',
  'the owner cannot rewrite their ingest');

set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';
select is((select count(*)::int from public.stream_keys), 0, 'another user cannot read the key');

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is((select count(*)::int from public.stream_keys), 0, 'anon cannot read the key');

select * from finish();
rollback;
