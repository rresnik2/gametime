-- Stream lifecycle housekeeping (P3-DATA-01, #53) and the duration cap (P3-VID-03, #61),
-- decision 028.
--
-- The video webhook (apply_stream_event) moves streams pending → live → ended when IVS reports a
-- broadcast. This job catches what it can't:
--   * a pending stream whose broadcast never started is ended 30 minutes after Go Live;
--   * a live stream past the duration cap is ended, and IVS is asked to cut off the broadcast,
--     because IVS keeps ingesting (and billing) whatever OBS sends whatever our database says.
-- Both steps only touch rows that still match, so running the job twice changes nothing.
--
-- The provider call goes out through pg_net to the `stop-streams` Edge Function, which calls IVS
-- StopStream. Its URL and shared secret are Vault secrets (`project_url`,
-- `stream_housekeeping_secret`); until both are set the job still ends rows but sends nothing
-- (the local stack and CI never send). Setup steps: decision 028.

create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- The caps (one place each; decision 028)
-- ---------------------------------------------------------------------------

-- Longest a broadcast may stay live. Change it with a new migration that replaces this function.
create function private.max_stream_duration()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '4 hours' $$;

-- How long a stream may wait in `pending` (Go Live tapped, no video yet).
create function private.pending_stream_timeout()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '30 minutes' $$;

-- How long after a cap cut-off the job keeps asking IVS to stop the channel. Covers a failed
-- request and OBS's automatic reconnect (a new IVS session that the webhook can't match to any
-- stream), unless the streamer has started a new stream in the app in the meantime.
create function private.provider_stop_window()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '10 minutes' $$;

-- ---------------------------------------------------------------------------
-- Ending rows
-- ---------------------------------------------------------------------------

-- Ends stale streams and returns what it ended. Only live streams with a provider session
-- (playback_id, set by the webhook) are capped, so the local seed's live streams, which have
-- none, stay live however long the local stack runs.
create function private.end_stale_streams()
returns table (stream_id uuid, reason text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with ended as (
    update public.streams s
    set status = 'ended', ended_at = now()
    where s.status = 'pending'
      and s.created_at < now() - private.pending_stream_timeout()
    returning s.id
  )
  select e.id, 'pending_timeout'::text from ended e;

  return query
  with ended as (
    update public.streams s
    set status = 'ended', ended_at = now()
    where s.status = 'live'
      and s.playback_id is not null
      and s.started_at < now() - private.max_stream_duration()
    returning s.id
  )
  select e.id, 'duration_cap'::text from ended e;
end;
$$;

-- IVS channels to cut off: streams ended at the cap within the stop window, whose streamer has
-- no pending or live stream now (a new Go Live must not be cut off by the old stream's cap).
create function private.channels_to_stop()
returns table (channel_arn text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct k.provider_stream_id
  from public.streams s
  join public.stream_keys k on k.user_id = s.user_id
  where s.status = 'ended'
    and s.playback_id is not null
    and s.started_at is not null
    and s.ended_at >= now() - private.provider_stop_window()
    and s.ended_at - s.started_at >= private.max_stream_duration()
    and k.provider = 'ivs'
    and not exists (
      select 1 from public.streams o
      where o.user_id = s.user_id and o.status in ('pending', 'live')
    );
$$;

-- ---------------------------------------------------------------------------
-- The job
-- ---------------------------------------------------------------------------

-- One run: end stale rows, then ask the stop-streams function to cut off over-cap channels.
-- Returns the pg_net request id, or null when nothing was sent (nothing to stop, or the Vault
-- secrets aren't set).
create function private.run_stream_housekeeping()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  arns text[];
  base_url text;
  secret text;
begin
  perform private.end_stale_streams();

  select array_agg(c.channel_arn order by c.channel_arn) into arns from private.channels_to_stop() c;
  if arns is null then
    return null;
  end if;

  select ds.decrypted_secret into base_url from vault.decrypted_secrets ds where ds.name = 'project_url';
  select ds.decrypted_secret into secret from vault.decrypted_secrets ds where ds.name = 'stream_housekeeping_secret';
  if base_url is null or secret is null then
    return null;
  end if;

  return net.http_post(
    url := rtrim(base_url, '/') || '/functions/v1/stop-streams',
    body := jsonb_build_object('channel_arns', to_jsonb(arns)),
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-gametime-housekeeping-secret', secret
    ),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke execute on function private.max_stream_duration() from public, anon, authenticated;
revoke execute on function private.pending_stream_timeout() from public, anon, authenticated;
revoke execute on function private.provider_stop_window() from public, anon, authenticated;
revoke execute on function private.end_stale_streams() from public, anon, authenticated;
revoke execute on function private.channels_to_stop() from public, anon, authenticated;
revoke execute on function private.run_stream_housekeeping() from public, anon, authenticated;

select cron.schedule('stream-housekeeping', '* * * * *', 'select private.run_stream_housekeeping()');
