-- `public.can_use_ringward_channel()` (20261129000000) is `security definer` and lived in the
-- API-exposed `public` schema, so any signed-in user could call
-- `/rest/v1/rpc/can_use_ringward_channel` with someone else's id and learn, for example, whether
-- that user is the invited partner of a duo session. Same fix as #158 (`private.is_blocked_by`)
-- and #141 (`private.can_use_biosphere_channel`): the check moves to `private`, which the Data
-- API doesn't expose, and the Realtime policies call it there. Its logic is unchanged.
-- `public.ringward_topic_stream_id()` stays: it only parses a topic string and has no elevated
-- rights.

-- Whether a user may use a Ringward channel. Reads streams and game_sessions with elevated rights
-- so the answer doesn't depend on those tables' read policies; it only ever answers yes/no.
--   action 'receive' or 'send'; topic is realtime.topic().
create function private.can_use_ringward_channel(uid uuid, topic text, action text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raid_stream uuid := public.ringward_topic_stream_id(topic, 'ringward');
  duo_stream uuid := public.ringward_topic_stream_id(topic, 'ringward-duo');
begin
  if uid is null then
    return false;
  end if;

  if raid_stream is not null then
    if action = 'send' then
      -- Raid events come only from the host, while the stream is pending or live.
      return exists (
        select 1 from public.streams s
        where s.id = raid_stream and s.user_id = uid and s.status in ('pending', 'live')
      );
    end if;
    -- Any signed-in user can follow a live stream's raids; the host also before going live.
    return exists (
      select 1 from public.streams s
      where s.id = raid_stream and (s.status = 'live' or (s.user_id = uid and s.status = 'pending'))
    );
  end if;

  if duo_stream is not null then
    -- Only the host and their invited partner, on a stream that hasn't ended.
    return exists (
      select 1
      from public.game_sessions gs
      join public.streams s on s.id = gs.stream_id
      where gs.stream_id = duo_stream
        and uid in (gs.host_id, gs.partner_id)
        and s.status in ('pending', 'live')
    );
  end if;

  return false;
end;
$$;

revoke execute on function private.can_use_ringward_channel(uuid, text, text) from public, anon;
grant execute on function private.can_use_ringward_channel(uuid, text, text) to authenticated;

drop policy "Ringward channels: receive" on realtime.messages;
create policy "Ringward channels: receive" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and private.can_use_ringward_channel((select auth.uid()), (select realtime.topic()), 'receive')
  );

drop policy "Ringward channels: send" on realtime.messages;
create policy "Ringward channels: send" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and private.can_use_ringward_channel((select auth.uid()), (select realtime.topic()), 'send')
  );

drop function public.can_use_ringward_channel(uuid, text, text);
