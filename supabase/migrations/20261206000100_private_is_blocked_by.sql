-- #158: `public.is_blocked_by()` is `security definer` and lived in the API-exposed `public`
-- schema with the default execute grant to PUBLIC, so anyone could call
-- `/rest/v1/rpc/is_blocked_by` and learn whether any user had blocked any other. Block lists are
-- private to the blocker.
--
-- The helper moves to a `private` schema that the Data API doesn't expose (config.toml
-- `api.schemas` lists only `public` and `graphql_public`). Policies and `security invoker`
-- functions still call it with the caller's rights, so `anon` and `authenticated` keep usage on
-- the schema and execute on the function; they just can't reach it over HTTP.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- Block lists are private to the blocker, so policies that check "has X blocked me?" must
-- read them with elevated rights. This only ever answers yes/no for one pair.
create function private.is_blocked_by(blocker uuid, blocked uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks where blocker_id = blocker and blocked_id = blocked
  );
$$;

revoke execute on function private.is_blocked_by(uuid, uuid) from public;
grant execute on function private.is_blocked_by(uuid, uuid) to anon, authenticated, service_role;

-- Chat: unchanged apart from the helper's schema (initial schema).
drop policy "Users chat as themselves in live streams" on public.chat_messages;
create policy "Users chat as themselves in live streams" on public.chat_messages
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.streams s
      where s.id = stream_id
        and s.status = 'live'
        and not private.is_blocked_by(s.user_id, (select auth.uid()))
    )
  );

-- get_feed and get_usually_live: unchanged apart from the helper's schema (20261203000200 and
-- 20261203000400).
create or replace function public.get_feed(
  mode text default 'for_you',
  cursor text default null,
  page_size integer default 20,
  favorite_game_ids uuid[] default null
)
returns table (
  stream_id uuid,
  title text,
  playback_id text,
  playback_url text,
  orientation public.stream_orientation,
  viewer_count integer,
  started_at timestamptz,
  streamer_id uuid,
  streamer_username text,
  streamer_avatar_url text,
  game_id uuid,
  game_name text,
  game_color text,
  is_followed boolean,
  score numeric,
  next_cursor text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  -- Score weights. A followed streamer outranks everything else; a favorite game outranks
  -- raw popularity; popularity grows with the log of viewers so one huge stream can't bury
  -- the rest; streams with fewer than SMALL_STREAMER_LIMIT viewers get a boost so new streamers
  -- get seen (the product plan's cold-start rule). The boost tapers from SMALL_STREAMER_BOOST at
  -- 0 viewers to nothing at the limit, so crossing it never drops a stream's score.
  FOLLOWED_WEIGHT constant numeric := 100;
  FAVORITE_GAME_WEIGHT constant numeric := 40;
  VIEWERS_WEIGHT constant numeric := 5;     -- times ln(1 + viewer_count): 10 → 12, 1,000 → 35
  SMALL_STREAMER_BOOST constant numeric := 15;
  SMALL_STREAMER_LIMIT constant integer := 10;

  caller uuid := (select auth.uid());
  after_score numeric;
  after_id uuid;
begin
  if mode not in ('for_you', 'following') then
    raise exception 'mode must be for_you or following' using errcode = 'invalid_parameter_value';
  end if;

  if cursor is not null then
    begin
      after_score := split_part(cursor, '|', 1)::numeric;
      after_id := split_part(cursor, '|', 2)::uuid;
    exception when others then
      raise exception 'invalid cursor' using errcode = 'invalid_parameter_value';
    end;
  end if;

  return query
  with favorites as (
    select unnest(coalesce(favorite_game_ids, '{}'::uuid[])) as game_id
    union
    select f.game_id from public.favorite_games f where caller is not null and f.user_id = caller
  ),
  scored as (
    select
      s.*,
      (caller is not null and exists (
        select 1 from public.follows fo where fo.follower_id = caller and fo.followee_id = s.user_id
      )) as followed,
      exists (select 1 from favorites fav where fav.game_id = s.game_id) as favorite_game
    from public.streams s
    where s.status = 'live'
      and (
        caller is null
        or (not private.is_blocked_by(caller, s.user_id) and not private.is_blocked_by(s.user_id, caller))
      )
  ),
  ranked as (
    select
      sc.*,
      round(
        (case when sc.followed then FOLLOWED_WEIGHT else 0 end)
        + (case when sc.favorite_game then FAVORITE_GAME_WEIGHT else 0 end)
        + VIEWERS_WEIGHT * ln((1 + sc.viewer_count)::numeric)
        + SMALL_STREAMER_BOOST * greatest(0, 1 - sc.viewer_count::numeric / SMALL_STREAMER_LIMIT),
        4
      ) as stream_score
    from scored sc
    where mode = 'for_you' or sc.followed
  )
  select
    r.id, r.title, r.playback_id, r.playback_url, r.orientation, r.viewer_count, r.started_at,
    p.id, p.username, p.avatar_url,
    g.id, g.name, g.color,
    r.followed,
    r.stream_score,
    r.stream_score::text || '|' || r.id::text
  from ranked r
  join public.profiles p on p.id = r.user_id
  join public.games g on g.id = r.game_id
  where cursor is null or (r.stream_score, r.id) < (after_score, after_id)
  order by r.stream_score desc, r.id desc
  limit least(greatest(page_size, 1), 50);
end;
$$;

create or replace function public.get_usually_live(
  max_rows integer default 5,
  favorite_game_ids uuid[] default null
)
returns table (
  streamer_id uuid,
  streamer_username text,
  streamer_avatar_url text,
  last_live_at timestamptz,
  game_id uuid,
  game_name text,
  game_color text,
  is_followed boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with caller as (select (select auth.uid()) as id),
  favorites as (
    select unnest(coalesce(favorite_game_ids, '{}'::uuid[])) as game_id
    union
    select f.game_id from public.favorite_games f, caller c where f.user_id = c.id
  ),
  -- Each streamer's most recent stream that ended in the last 7 days.
  latest as (
    select distinct on (s.user_id) s.user_id, s.game_id, coalesce(s.ended_at, s.started_at) as last_live_at
    from public.streams s
    where s.status = 'ended' and coalesce(s.ended_at, s.started_at) > now() - interval '7 days'
    order by s.user_id, coalesce(s.ended_at, s.started_at) desc
  )
  select
    p.id, p.username, p.avatar_url, l.last_live_at,
    g.id, g.name, g.color,
    f.followed
  from latest l
  cross join caller c
  join public.profiles p on p.id = l.user_id
  join public.games g on g.id = l.game_id
  cross join lateral (
    select exists (
      select 1 from public.follows fo where fo.follower_id = c.id and fo.followee_id = l.user_id
    ) as followed
  ) f
  where not exists (select 1 from public.streams live where live.user_id = l.user_id and live.status = 'live')
    and l.user_id is distinct from c.id
    and (
      c.id is null
      or (not private.is_blocked_by(c.id, l.user_id) and not private.is_blocked_by(l.user_id, c.id))
    )
  order by
    f.followed desc,
    exists (select 1 from favorites fav where fav.game_id = l.game_id) desc,
    l.last_live_at desc,
    p.id
  limit least(greatest(max_rows, 1), 20);
$$;

drop function public.is_blocked_by(uuid, uuid);
