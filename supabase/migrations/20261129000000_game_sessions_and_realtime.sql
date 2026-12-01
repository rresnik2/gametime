-- Game sessions and Realtime channel policies for Ringward (P2-DATA-08, decision 010).
--
-- The streamer's browser hosts the game and Supabase Realtime carries its messages
-- (docs/game/hosting-and-interaction.md), so the database decides who may use each private
-- broadcast channel:
--
--   ringward:<stream_id>      raids. Signed-in users receive; only the stream's owner sends
--                             raid events. Viewer launches are sent by the `ringward-launch`
--                             Edge Function (P3-DATA-07) with the service role, which bypasses
--                             these policies.
--   ringward-duo:<stream_id>  host <-> partner. Only the stream's owner and the session's
--                             partner send or receive.

-- ---------------------------------------------------------------------------
-- game_sessions: one row per stream that runs the original game
-- ---------------------------------------------------------------------------

create table public.game_sessions (
  stream_id uuid primary key references public.streams (id) on delete cascade,
  host_id uuid not null references public.profiles (id) on delete cascade,
  -- The online duo partner (P2-GAME-08); the host sets and clears it.
  partner_id uuid references public.profiles (id) on delete set null,
  -- The app reads this to show or hide the Raid button; the host panel toggles it.
  raids_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  constraint game_sessions_partner_is_not_host check (partner_id is null or partner_id <> host_id)
);

create index game_sessions_by_partner on public.game_sessions (partner_id) where partner_id is not null;

alter table public.game_sessions enable row level security;

-- Anyone can read the session of a live stream (the app needs raids_enabled); the host and the
-- partner can always read their own.
create policy "Sessions of live streams are public" on public.game_sessions
  for select to anon, authenticated
  using (
    exists (select 1 from public.streams s where s.id = stream_id and s.status = 'live')
    or (select auth.uid()) in (host_id, partner_id)
  );

-- The streamer creates the session for their own pending or live stream of the original game.
create policy "Streamers create sessions for their own streams" on public.game_sessions
  for insert to authenticated
  with check (
    (select auth.uid()) = host_id
    and exists (
      select 1
      from public.streams s
      join public.games g on g.id = s.game_id
      where s.id = stream_id
        and s.user_id = (select auth.uid())
        and s.status in ('pending', 'live')
        and g.is_original
    )
  );

-- The streamer updates their own session: the partner and raids on/off (column grants below).
create policy "Streamers update their own sessions" on public.game_sessions
  for update to authenticated
  using ((select auth.uid()) = host_id)
  with check ((select auth.uid()) = host_id);

-- Column privileges: the stream and host never change after insert.
revoke insert, update, delete on public.game_sessions from anon, authenticated;
grant insert (stream_id, host_id, partner_id, raids_enabled) on public.game_sessions to authenticated;
grant update (partner_id, raids_enabled) on public.game_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime Authorization (private broadcast channels)
-- ---------------------------------------------------------------------------

-- The stream id in a Ringward topic ('ringward:<uuid>' or 'ringward-duo:<uuid>'), or null for
-- any other topic or a malformed id.
create function public.ringward_topic_stream_id(topic text, prefix text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when topic ~* ('^' || prefix || ':[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      then split_part(topic, ':', 2)::uuid
  end;
$$;

-- Whether a user may use a Ringward channel. Reads streams and game_sessions with elevated rights
-- so the answer doesn't depend on those tables' read policies; it only ever answers yes/no.
--   action 'receive' or 'send'; topic is realtime.topic().
create function public.can_use_ringward_channel(uid uuid, topic text, action text)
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

revoke execute on function public.can_use_ringward_channel(uuid, text, text) from public, anon;
grant execute on function public.can_use_ringward_channel(uuid, text, text) to authenticated;

create policy "Ringward channels: receive" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.can_use_ringward_channel((select auth.uid()), (select realtime.topic()), 'receive')
  );

create policy "Ringward channels: send" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.can_use_ringward_channel((select auth.uid()), (select realtime.topic()), 'send')
  );
