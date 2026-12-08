-- The Biosphere Realm's session settings and Realtime channel policy (P3-DATA-08, decisions 017
-- and 018).
--
-- The same model as Ringward's (20261129000000_game_sessions_and_realtime.sql): the streamer's
-- browser hosts the game, Supabase Realtime carries its messages, and the database decides who
-- may use the private broadcast channel:
--
--   biosphere:<stream_id>  signed-in users receive; only the stream's owner sends (the host's
--                          state: kingdoms, allowed omens, omens on/off). Viewer omens are sent
--                          by the `biosphere-omen` Edge Function (P3-DATA-09) with the service
--                          role, which bypasses these policies.
--
-- A Biosphere stream's session is a `game_sessions` row like Ringward's: the existing policies
-- already let a streamer create one for their own pending or live stream of an original game
-- (`games.is_original`, set for The Biosphere Realm by P3-DATA-06).

-- ---------------------------------------------------------------------------
-- game_sessions: Biosphere's host switches
-- ---------------------------------------------------------------------------

-- Only Biosphere reads these; on a Ringward session they are unused.
alter table public.game_sessions
  -- The app reads this to show or hide the Omen button; the host panel toggles it.
  add column omens_enabled boolean not null default true,
  -- Lightning omens are allowed only with chaos on (P3-DATA-09 checks it).
  add column chaos_enabled boolean not null default false;

-- The streamer sets both, at insert and later. The existing update policy limits updates to the
-- host's own row.
grant insert (omens_enabled, chaos_enabled) on public.game_sessions to authenticated;
grant update (omens_enabled, chaos_enabled) on public.game_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime Authorization: biosphere:<stream_id>
-- ---------------------------------------------------------------------------

-- Whether a user may use a Biosphere channel. Reads streams with elevated rights so the answer
-- doesn't depend on that table's read policies; it only ever answers yes/no.
-- In `private` (not served by the Data API), like `private.is_blocked_by()` (#158): a definer
-- helper in `public` would be callable over HTTP with any uid. The policies below still call it.
--   action 'receive' or 'send'; topic is realtime.topic().
-- public.ringward_topic_stream_id() parses '<prefix>:<uuid>' for any prefix.
create function private.can_use_biosphere_channel(uid uuid, topic text, action text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  stream uuid := public.ringward_topic_stream_id(topic, 'biosphere');
begin
  if uid is null or stream is null then
    return false;
  end if;

  if action = 'send' then
    -- Host messages come only from the stream's owner, while the stream is pending or live.
    return exists (
      select 1 from public.streams s
      where s.id = stream and s.user_id = uid and s.status in ('pending', 'live')
    );
  end if;

  -- Any signed-in user can follow a live stream's channel; the host also before going live.
  return exists (
    select 1 from public.streams s
    where s.id = stream and (s.status = 'live' or (s.user_id = uid and s.status = 'pending'))
  );
end;
$$;

revoke execute on function private.can_use_biosphere_channel(uuid, text, text) from public, anon;
grant execute on function private.can_use_biosphere_channel(uuid, text, text) to authenticated;

create policy "Biosphere channels: receive" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and private.can_use_biosphere_channel((select auth.uid()), (select realtime.topic()), 'receive')
  );

create policy "Biosphere channels: send" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and private.can_use_biosphere_channel((select auth.uid()), (select realtime.topic()), 'send')
  );
