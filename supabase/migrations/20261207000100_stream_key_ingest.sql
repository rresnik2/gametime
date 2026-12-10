-- P3-VID-01 (#59): what the `create-live-stream` Edge Function stores alongside a stream key.
-- The OBS server URL and the HLS playback URL come from the provider's channel (IVS gives each
-- channel its own ingest endpoint), so they live with the key instead of being rebuilt by clients.
-- Still owner-read, service-role-write only (decision 006): no policy changes.

alter table public.stream_keys
  add column ingest_url text,
  add column playback_url text;

comment on column public.stream_keys.provider_stream_id is
  'Provider id of the streamer''s persistent ingest (IVS: the channel ARN).';
comment on column public.stream_keys.ingest_url is
  'OBS "Server" for this key, e.g. rtmps://<endpoint>:443/app/.';
comment on column public.stream_keys.playback_url is
  'Full HLS URL of the channel; the video webhook copies it to streams.playback_url when live.';
