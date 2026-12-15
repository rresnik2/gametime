-- Unclaimed broadcasts (decision 028, follow-up to P3-VID-02 #60 and P3-DATA-01 #53).
--
-- Replaces apply_stream_event with one change: a start that matches no stream now says whether
-- the streamer has any pending or live stream.
--   unclaimed_broadcast  no pending or live stream: OBS is broadcasting without a Go Live in the
--                        app (started before Go Live, or reconnecting after the duration cap cut
--                        it off). video-webhook calls IVS StopStream on the channel, so it isn't
--                        billed for video nobody can watch.
--   no_pending_stream    the streamer has a pending or live stream, so this is a delayed start
--                        from an older broadcast (or a start too long before Go Live). Nothing is
--                        stopped: it could be the broadcast that is live now.
-- Everything else is unchanged from 20261207000200. Grants carry over (create or replace).

create or replace function public.apply_stream_event(
  channel_id text,
  event text,
  session_id text,
  event_at timestamptz
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid;
  owner_playback_url text;
begin
  if event not in ('start', 'end') then
    raise exception 'unknown stream event %', event using errcode = '22023';
  end if;

  -- Lock the streamer's key row so two events for one streamer apply one after the other.
  select k.user_id, k.playback_url into owner_id, owner_playback_url
  from public.stream_keys k
  where k.provider_stream_id = channel_id
  for update;
  if not found then
    return 'unknown_channel';
  end if;

  if event = 'start' then
    -- This broadcast was already recorded on a stream (a repeat, or its end came first).
    if exists (select 1 from public.streams s where s.user_id = owner_id and s.playback_id = session_id) then
      return 'duplicate';
    end if;
    update public.streams s
    set status = 'live', started_at = event_at, playback_id = session_id, playback_url = owner_playback_url
    where s.user_id = owner_id
      and s.status = 'pending'
      and s.playback_id is null
      and s.created_at <= event_at + interval '2 minutes';
    if found then
      return 'live';
    end if;
    -- Nothing to start. If the streamer has no pending or live stream, nobody tapped Go Live for
    -- this broadcast: the webhook stops it at IVS (decision 028). If they do have one, this is a
    -- delayed start from an older broadcast and must not cut off the current one.
    if exists (select 1 from public.streams s where s.user_id = owner_id and s.status in ('pending', 'live')) then
      return 'no_pending_stream';
    end if;
    return 'unclaimed_broadcast';
  end if;

  -- event = 'end'
  update public.streams s
  set status = 'ended', ended_at = event_at
  where s.user_id = owner_id and s.playback_id = session_id and s.status = 'live';
  if found then
    return 'ended';
  end if;

  if exists (
    select 1 from public.streams s
    where s.user_id = owner_id and s.playback_id = session_id and s.status = 'ended'
  ) then
    return 'duplicate';
  end if;

  -- End before start: the broadcast came and went while this stream waited for its start event.
  update public.streams s
  set status = 'ended', ended_at = event_at, playback_id = session_id
  where s.user_id = owner_id
    and s.status = 'pending'
    and s.playback_id is null
    and s.created_at <= event_at + interval '2 minutes';
  return case when found then 'ended_before_start' else 'no_matching_stream' end;
end;
$$;
