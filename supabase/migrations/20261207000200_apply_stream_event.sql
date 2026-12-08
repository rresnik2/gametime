-- P3-VID-02 (#60): the stream lifecycle the `video-webhook` Edge Function drives.
--
-- One function applies one provider event, so the rules live in one place, run in one
-- transaction and are tested in supabase/tests/stream_events.test.sql. Only the service role can
-- call it (the webhook); it's security invoker, so it can't do anything its caller couldn't.
--
-- Events are idempotent and may arrive out of order. The provider's session id (IVS stream_id,
-- stored in streams.playback_id) ties a stream to one broadcast:
--   start  pending → live, sets started_at, playback_id, playback_url. A repeat is a no-op.
--   end    live → ended, sets ended_at. A repeat is a no-op. An end that arrives before its
--          start ends the pending stream and records the session, so the late start is a no-op.
-- A start or end from before the stream was created (a delayed event from an older broadcast)
-- doesn't touch it. Returns what it did, for the function's log.

create function public.apply_stream_event(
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
    return case when found then 'live' else 'no_pending_stream' end;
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

revoke execute on function public.apply_stream_event(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_stream_event(text, text, text, timestamptz) to service_role;
