-- "End stream" in the app also cuts off the broadcast at IVS (decision 028, amended Dec 21, 2026;
-- follow-up to P3-APP-03, #41).
--
-- end_my_stream only ended our row. If OBS was left running, IVS kept ingesting (and billing) a
-- broadcast nobody could watch: the housekeeping job stopped channels only at the duration cap,
-- and the webhook stops an unclaimed broadcast only when it starts.
--
-- Now end_my_stream records that the streamer ended the broadcast and asks `stop-streams` to cut
-- it off right away. The housekeeping job repeats the request every minute for the stop window,
-- which covers a failed call. After that, OBS reconnecting is a new, unclaimed broadcast, which
-- video-webhook stops. A new Go Live is never cut off by the old stream (channels_to_stop).

-- Streams whose streamer pressed End stream while a broadcast was running. Private rather than a
-- column on public.streams, which everyone can read.
create table private.stream_stop_requests (
  stream_id uuid primary key references public.streams (id) on delete cascade,
  requested_at timestamptz not null default now()
);
revoke all on private.stream_stop_requests from public, anon, authenticated;

-- IVS channels to cut off: streams ended within the stop window, either at the cap or by the
-- streamer, whose streamer has no pending or live stream now.
create or replace function private.channels_to_stop()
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
    and s.ended_at >= now() - private.provider_stop_window()
    and (
      s.ended_at - s.started_at >= private.max_stream_duration()
      or exists (select 1 from private.stream_stop_requests r where r.stream_id = s.id)
    )
    and k.provider = 'ivs'
    and not exists (
      select 1 from public.streams o
      where o.user_id = s.user_id and o.status in ('pending', 'live')
    );
$$;

-- Asks the stop-streams function to cut off these channels. Returns the pg_net request id, or
-- null when nothing was sent (no channels, or the Vault secrets aren't set). pg_net sends it
-- after the transaction commits.
create function private.request_channel_stop(arns text[])
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text;
  secret text;
begin
  if coalesce(cardinality(arns), 0) = 0 then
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
revoke execute on function private.request_channel_stop(text[]) from public, anon, authenticated;

-- One run, as before, with the request itself moved to request_channel_stop.
create or replace function private.run_stream_housekeeping()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  arns text[];
begin
  perform private.end_stale_streams();
  select array_agg(c.channel_arn order by c.channel_arn) into arns from private.channels_to_stop() c;
  return private.request_channel_stop(arns);
end;
$$;

-- Same rules and result as 20261210000100, plus the stop. Grants carry over (create or replace).
create or replace function public.end_my_stream(target uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  ended_id uuid;
  session_id text;
begin
  if uid is null then
    raise exception 'sign in to end a stream' using errcode = '42501';
  end if;

  update public.streams
     set status = 'ended',
         ended_at = now()
   where id = target
     and user_id = uid
     and status in ('pending', 'live')
  returning id, playback_id into ended_id, session_id;

  -- Only a stream with a provider session has a broadcast to stop. One ended while pending has
  -- none yet; if OBS connects afterwards, the webhook stops it as unclaimed.
  if session_id is not null then
    insert into private.stream_stop_requests (stream_id) values (ended_id) on conflict do nothing;
    begin
      perform private.request_channel_stop(array(
        select k.provider_stream_id from public.stream_keys k
        where k.user_id = uid and k.provider = 'ivs' and k.provider_stream_id is not null
      ));
    exception when others then
      -- The stream must end even if the request can't be queued; housekeeping asks again.
      raise warning 'end_my_stream could not request the stop for %: %', ended_id, sqlerrm;
    end;
  end if;

  return ended_id;
end;
$$;

comment on function public.end_my_stream(uuid) is
  'Ends the given stream if it is the caller''s and pending or live (the dashboard''s End stream, P3-APP-03), and asks IVS to cut off its broadcast. Returns its id, or null if nothing was ended.';
