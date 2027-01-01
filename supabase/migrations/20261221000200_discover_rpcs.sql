-- Discover RPCs (P3-DATA-03, #55). Search is cut to v2 (decision 032), so this is the two reads
-- the Discover tab (P3-APP-08) and the game page (P3-APP-09) need:
--
--   get_discover_games()  every game with how many streams are live in it and their viewers, for
--                         the game tiles
--   get_live_streams()    live streams ordered by viewers, all games or one, in pages, for the
--                         "live now" row and the game page; the same row shape as get_feed, so
--                         the feed can open on them (P3-APP-09's filtered feed)
--
-- Both hide streams the same way get_feed does: a signed-in caller doesn't see streams by people
-- they blocked or who blocked them, and the live counts leave those out too, so a tile never says
-- "3 live" over a page with 2. Security invoker: streams, profiles, games and follows are public,
-- and block checks go through private.is_blocked_by (20261206000100).

create function public.get_discover_games()
returns table (
  game_id uuid,
  slug text,
  name text,
  color text,
  cover_art_url text,
  is_original boolean,
  play_url text,
  live_count integer,
  viewer_count integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with caller as (select (select auth.uid()) as id),
  visible as (
    select s.game_id, s.viewer_count
    from public.streams s, caller c
    where s.status = 'live'
      and (
        c.id is null
        or (not private.is_blocked_by(c.id, s.user_id) and not private.is_blocked_by(s.user_id, c.id))
      )
  )
  select
    g.id, g.slug, g.name, g.color, g.cover_art_url, g.is_original, g.play_url,
    count(v.game_id)::integer,
    coalesce(sum(v.viewer_count), 0)::integer
  from public.games g
  left join visible v on v.game_id = g.id
  group by g.id
  -- Games with streams first, the busiest first; then the rest by name.
  order by count(v.game_id) desc, coalesce(sum(v.viewer_count), 0) desc, g.name, g.id;
$$;

comment on function public.get_discover_games() is
  'Discover game tiles (P3-DATA-03): every game with its live stream count and total viewers, '
  'leaving out streams hidden from the caller by blocks.';

create function public.get_live_streams(
  game uuid default null,
  cursor text default null,
  page_size integer default 20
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
  next_cursor text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  after_viewers integer;
  after_id uuid;
begin
  -- The cursor is the last row's "viewer_count|stream_id": viewers can change between pages, so a
  -- stream may move, but no page repeats the one before it.
  if cursor is not null then
    begin
      after_viewers := split_part(cursor, '|', 1)::integer;
      after_id := split_part(cursor, '|', 2)::uuid;
    exception when others then
      raise exception 'invalid cursor' using errcode = 'invalid_parameter_value';
    end;
  end if;

  return query
  select
    s.id, s.title, s.playback_id, s.playback_url, s.orientation, s.viewer_count, s.started_at,
    p.id, p.username, p.avatar_url,
    g.id, g.name, g.color,
    (caller is not null and exists (
      select 1 from public.follows fo where fo.follower_id = caller and fo.followee_id = s.user_id
    )),
    s.viewer_count::text || '|' || s.id::text
  from public.streams s
  join public.profiles p on p.id = s.user_id
  join public.games g on g.id = s.game_id
  where s.status = 'live'
    and (game is null or s.game_id = game)
    and (
      caller is null
      or (not private.is_blocked_by(caller, s.user_id) and not private.is_blocked_by(s.user_id, caller))
    )
    and (cursor is null or (s.viewer_count, s.id) < (after_viewers, after_id))
  order by s.viewer_count desc, s.id desc
  limit least(greatest(page_size, 1), 50);
end;
$$;

comment on function public.get_live_streams(uuid, text, integer) is
  'Live streams by viewers, all games or one (P3-DATA-03): the Discover "live now" row and the game '
  'page. Same columns as get_feed without the score; streams hidden from the caller by blocks are left out.';
