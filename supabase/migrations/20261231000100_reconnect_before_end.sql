-- A broadcast OBS reconnected with before the old one's end event arrived is stopped (follow-up to
-- 20261230000300, decision 028).
--
-- OBS drops and reconnects, and the new broadcast's start event overtakes the old one's end. The
-- old stream is still live, so the start is `no_pending_stream` and nothing is stopped. Then the
-- old end arrives and ends the stream, and the new broadcast ran on, billed, with no stream.
-- In the usual order (end, then start) the same reconnect is an `unclaimed_broadcast`, which the
-- webhook stops. Now an end that leaves a newer broadcast running returns that outcome too.

alter table private.unmatched_broadcasts
  -- The provider's event times. `ended_at` is null while the broadcast may still be on air.
  add column started_at timestamptz,
  add column ended_at timestamptz;
update private.unmatched_broadcasts set started_at = seen_at;
alter table private.unmatched_broadcasts alter column started_at set not null;
grant update on private.unmatched_broadcasts to service_role;

-- As in 20261230000300 apart from the steps on started_at and ended_at. Grants carry over
-- (create or replace).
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
  outcome text;
  was_unmatched boolean;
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
    -- Remember it for its end event, and forget ones too old to still be on air.
    delete from private.unmatched_broadcasts u
    where u.user_id = owner_id and u.seen_at < now() - interval '7 days';
    insert into private.unmatched_broadcasts (user_id, session_id, started_at)
    values (owner_id, apply_stream_event.session_id, event_at)
    on conflict do nothing;
    -- Nothing to start. If the streamer has no pending or live stream, nobody tapped Go Live for
    -- this broadcast: the webhook stops it at IVS (decision 028). If they do have one, this is a
    -- delayed start from an older broadcast and must not cut off the current one.
    if exists (select 1 from public.streams s where s.user_id = owner_id and s.status in ('pending', 'live')) then
      return 'no_pending_stream';
    end if;
    return 'unclaimed_broadcast';
  end if;

  -- event = 'end'
  update private.unmatched_broadcasts u
  set ended_at = coalesce(u.ended_at, event_at)
  where u.user_id = owner_id and u.session_id = apply_stream_event.session_id;
  was_unmatched := found;

  update public.streams s
  set status = 'ended', ended_at = event_at
  where s.user_id = owner_id and s.playback_id = session_id and s.status = 'live';
  if found then
    outcome := 'ended';
  elsif exists (
    select 1 from public.streams s
    where s.user_id = owner_id and s.playback_id = session_id and s.status = 'ended'
  ) then
    outcome := 'duplicate';
  end if;

  if outcome is not null then
    -- OBS reconnected before this end arrived: the newer broadcast is still on air and no stream
    -- has it. The webhook stops it, unless the streamer has a stream it mustn't cut off. Repeats
    -- are judged again, so a failed stop is retried.
    if not exists (
      select 1 from public.streams s where s.user_id = owner_id and s.status in ('pending', 'live')
    ) and exists (
      select 1
      from private.unmatched_broadcasts u
      join public.streams s on s.user_id = u.user_id and s.playback_id = apply_stream_event.session_id
      where u.user_id = owner_id and u.ended_at is null and u.started_at > s.started_at
    ) then
      return 'unclaimed_broadcast';
    end if;
    return outcome;
  end if;

  -- The end of a broadcast whose start no stream took: a stream waiting now isn't waiting for it.
  if was_unmatched then
    return 'no_matching_stream';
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
