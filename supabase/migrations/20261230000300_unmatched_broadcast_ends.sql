-- The end of an unclaimed broadcast no longer ends a new Go Live (follow-up to 20261209000500,
-- decision 028).
--
-- OBS started before Go Live: its start event finds no stream, so the webhook stops the broadcast
-- at IVS. The end event follows a few seconds later. If the streamer tapped Go Live in between,
-- that end matched no stream's session, and apply_stream_event took it for "the end arrived before
-- its start" and ended the new pending stream: the app said the stream had ended before OBS's
-- reconnect could make it live. The end of a delayed start (`no_pending_stream`) did the same.
--
-- Now a start that no stream takes is remembered, and its end changes nothing. A repeated start is
-- judged again as before, so a failed stop is still retried and can still go live.

create table private.unmatched_broadcasts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- The provider's session id (IVS stream_id), as in streams.playback_id.
  session_id text not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, session_id)
);

alter table private.unmatched_broadcasts enable row level security;
-- No policies: only the service role (the webhook), which bypasses RLS, reads or writes it.
revoke all on private.unmatched_broadcasts from public, anon, authenticated;
grant select, insert, delete on private.unmatched_broadcasts to service_role;

-- As in 20261209000500 apart from the steps on private.unmatched_broadcasts. Grants carry over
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
    insert into private.unmatched_broadcasts (user_id, session_id)
    values (owner_id, apply_stream_event.session_id)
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

  -- The end of a broadcast whose start no stream took: a stream waiting now isn't waiting for it.
  if exists (
    select 1 from private.unmatched_broadcasts u
    where u.user_id = owner_id and u.session_id = apply_stream_event.session_id
  ) then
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
