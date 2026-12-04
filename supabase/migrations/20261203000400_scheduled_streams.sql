-- P2-DATA-05 (#22): scheduled streams power the "coming up next" cards when few streams are
-- live (P2-APP-08), and later the team's streaming schedule. Public read; streamers 16+ manage
-- their own.

create table public.scheduled_streams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  game_id uuid not null references public.games (id),
  title text not null check (char_length(title) between 1 and 140),
  starts_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index scheduled_streams_by_start on public.scheduled_streams (starts_at);
create index scheduled_streams_by_user on public.scheduled_streams (user_id, starts_at);

alter table public.scheduled_streams enable row level security;

create policy "Scheduled streams are public" on public.scheduled_streams
  for select to anon, authenticated using (true);
create policy "Streamers 16+ schedule their own streams" on public.scheduled_streams
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_stream((select auth.uid())));
create policy "Streamers 16+ edit their own scheduled streams" on public.scheduled_streams
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.can_stream((select auth.uid())));
create policy "Streamers delete their own scheduled streams" on public.scheduled_streams
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Owners never move a row to someone else.
revoke insert, update on public.scheduled_streams from anon, authenticated;
grant insert (user_id, game_id, title, starts_at) on public.scheduled_streams to authenticated;
grant update (game_id, title, starts_at) on public.scheduled_streams to authenticated;

-- Future scheduled streams, soonest first, with streamer and game info. Hides streamers the
-- caller blocked or who blocked the caller.
create function public.get_upcoming_streams(max_rows integer default 10)
returns table (
  scheduled_stream_id uuid,
  title text,
  starts_at timestamptz,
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
    ss.id, ss.title, ss.starts_at,
    p.id, p.username, p.avatar_url,
    g.id, g.name, g.color
  from public.scheduled_streams ss
  join public.profiles p on p.id = ss.user_id
  join public.games g on g.id = ss.game_id
  where ss.starts_at > now()
    and (
      (select auth.uid()) is null
      or (
        not public.is_blocked_by((select auth.uid()), ss.user_id)
        and not public.is_blocked_by(ss.user_id, (select auth.uid()))
      )
    )
  order by ss.starts_at, ss.id
  limit least(greatest(max_rows, 1), 50);
$$;
