-- P2-DATA-07 (#94): each stream's orientation, so the feed can lay out a card before the first
-- frame (decision 011). The streamer picks it in Go Live setup; the player's real aspect ratio
-- wins once video plays.

create type public.stream_orientation as enum ('landscape', 'portrait');

alter table public.streams
  add column orientation public.stream_orientation not null default 'landscape';

-- Clients may set it on insert and edit it, like title and game_id.
grant insert (orientation) on public.streams to authenticated;
grant update (orientation) on public.streams to authenticated;

-- get_live_feed returns it too. Its return type changes, so drop and recreate.
drop function public.get_live_feed(integer);

create function public.get_live_feed(page_size integer default 20)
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
  game_color text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    s.id, s.title, s.playback_id, s.playback_url, s.orientation, s.viewer_count, s.started_at,
    p.id, p.username, p.avatar_url,
    g.id, g.name, g.color
  from public.streams s
  join public.profiles p on p.id = s.user_id
  join public.games g on g.id = s.game_id
  where s.status = 'live'
  order by s.started_at desc
  limit least(greatest(page_size, 1), 50);
$$;
