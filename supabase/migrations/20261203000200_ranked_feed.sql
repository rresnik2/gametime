-- P2-DATA-02 (#19): the MVP feed ranking from the product plan. Live streams only, scored by
-- followed streamer, matching favorite game, viewer count, and a boost for small streamers.
--
-- Signed-out callers have no follows; their favorite games live on the device (decision 004)
-- and come in as `favorite_game_ids`. Signed-in callers' favorites come from favorite_games
-- (plus any ids passed in).
--
-- Pagination is keyset on (score, stream_id): pass the last row's `next_cursor` to get the
-- next page. Scores move when viewer counts change (decision 003 snapshots them about once a
-- minute), so a stream can rarely show up on two pages; the client drops duplicates by id.

create function public.get_feed(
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
        or (not public.is_blocked_by(caller, s.user_id) and not public.is_blocked_by(s.user_id, caller))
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
