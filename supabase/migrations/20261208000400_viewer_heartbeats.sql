-- Viewer counts from heartbeats (P2-DATA-06, #23; decision 027, which supersedes 003).
--
-- The player on screen calls public.heartbeat_stream() every 20 seconds. A pg_cron job runs
-- private.snapshot_viewer_counts() every 30 seconds: it counts each live stream's viewers seen in
-- the last 45 seconds into streams.viewer_count (the feed ranking and the card read it; the feed
-- already gets the change over Realtime) and keeps the peak for the end-of-stream summary
-- (P3-APP-04). Realtime Presence can't be read from the server without joining every stream's
-- channel, which is why this isn't Presence (decision 027).

-- ---------------------------------------------------------------------------
-- Heartbeats
-- ---------------------------------------------------------------------------

-- One row per viewer and stream: the last time that viewer's player said it was watching.
-- viewer_key is the user's id when signed in, else a random id the device keeps.
create table public.stream_viewers (
  stream_id uuid not null references public.streams (id) on delete cascade,
  viewer_key uuid not null,
  seen_at timestamptz not null default now(),
  primary key (stream_id, viewer_key)
);

create index stream_viewers_by_key on public.stream_viewers (viewer_key);

-- No policies and no grants: clients only write through heartbeat_stream(), and nobody reads it.
alter table public.stream_viewers enable row level security;
revoke all on public.stream_viewers from anon, authenticated;

-- The most viewers a stream had at one snapshot. Service role only, like viewer_count.
alter table public.streams
  add column peak_viewer_count integer not null default 0 check (peak_viewer_count >= 0);

-- "Watching this stream now." Signed in, the viewer is the user and anon_key is ignored; signed
-- out, anon_key (a random id the device keeps) is the viewer. A viewer watches one stream at a
-- time, so this drops their other streams. Ignored unless the stream is live, and a streamer
-- watching their own stream doesn't count.
create function public.heartbeat_stream(target_stream uuid, anon_key uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  key uuid := coalesce(uid, anon_key);
begin
  if key is null or target_stream is null then
    return;
  end if;

  delete from public.stream_viewers v
  where v.viewer_key = key and v.stream_id <> target_stream;

  insert into public.stream_viewers (stream_id, viewer_key)
  select s.id, key
  from public.streams s
  where s.id = target_stream
    and s.status = 'live'
    and s.user_id is distinct from uid
  on conflict (stream_id, viewer_key) do update set seen_at = now();
end;
$$;

revoke execute on function public.heartbeat_stream(uuid, uuid) from public;
grant execute on function public.heartbeat_stream(uuid, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Snapshot
-- ---------------------------------------------------------------------------

-- Writes viewer_count (and the peak) for every live stream from heartbeats in the last 45
-- seconds, and forgets older heartbeats. A stream nobody has ever watched keeps its count (only
-- the local seed has non-zero counts like that), so local test data isn't zeroed every 30 s. Only
-- changed rows are updated, so Realtime sends nothing when nothing changed.
create function private.snapshot_viewer_counts()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.stream_viewers where seen_at < now() - interval '45 seconds';

  update public.streams s
  set viewer_count = c.viewers,
      peak_viewer_count = greatest(s.peak_viewer_count, c.viewers)
  from (
    select l.id, count(v.viewer_key)::integer as viewers
    from public.streams l
    left join public.stream_viewers v on v.stream_id = l.id
    where l.status = 'live'
    group by l.id
  ) c
  where s.id = c.id
    and (c.viewers > 0 or s.peak_viewer_count > 0)
    and (s.viewer_count <> c.viewers or s.peak_viewer_count < c.viewers);
$$;

revoke execute on function private.snapshot_viewer_counts() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule('snapshot-viewer-counts', '30 seconds', 'select private.snapshot_viewer_counts()');
