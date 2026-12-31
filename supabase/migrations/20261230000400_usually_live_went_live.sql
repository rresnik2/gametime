-- "Usually live" leaves out streams that never went live (follow-up to 20261206000100).
--
-- A Go Live that is cancelled, or times out after 30 minutes with no video, is an `ended` stream
-- with no started_at. get_usually_live counted it as having streamed: someone who had never been
-- live showed up as "Usually live" with today as their last time, and a real streamer's cancelled
-- Go Live replaced their last real stream's time and game. Everything else is unchanged; grants
-- carry over (create or replace).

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
  -- Each streamer's most recent stream that was live and ended in the last 7 days.
  latest as (
    select distinct on (s.user_id) s.user_id, s.game_id, coalesce(s.ended_at, s.started_at) as last_live_at
    from public.streams s
    where s.status = 'ended' and s.started_at is not null
      and coalesce(s.ended_at, s.started_at) > now() - interval '7 days'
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
