-- Stream summary stats (P3-DATA-05, #57) for the end-of-stream summary (P3-APP-04).
--
-- get_stream_summary(stream_id) answers only the stream's owner; anyone else (or signed out) gets
-- an error. It's security invoker: every table it reads (streams, follows, chat_messages,
-- reactions) is already public under RLS, so it needs no extra rights and goes in `public`
-- (AGENTS.md: only security definer helpers must live in `private`).
--
--   duration_seconds    started_at to ended_at (to now while live); null if it never went live
--   peak_viewer_count   streams.peak_viewer_count (decision 027)
--   new_follower_count  follows of the streamer made while the stream was live; an unfollow
--                       deletes the row, so someone who followed and unfollowed doesn't count
--   chat_message_count  messages in the stream's chat (deleted messages don't count)
--   reaction_count      reactions on the stream

create function public.get_stream_summary(stream_id uuid)
returns table (
  status public.stream_status,
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  peak_viewer_count integer,
  new_follower_count integer,
  chat_message_count integer,
  reaction_count integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := (select auth.uid());
  s public.streams%rowtype;
  stream_end timestamptz;
begin
  select * into s from public.streams st where st.id = get_stream_summary.stream_id;
  if uid is null or not found or s.user_id <> uid then
    raise exception 'only the streamer can see this stream''s summary' using errcode = '42501';
  end if;

  stream_end := coalesce(s.ended_at, now());

  return query
  select
    s.status,
    s.started_at,
    s.ended_at,
    case when s.started_at is null then null
         else greatest(0, floor(extract(epoch from stream_end - s.started_at)))::integer end,
    s.peak_viewer_count,
    case when s.started_at is null then 0 else (
      select count(*)::integer from public.follows f
      where f.followee_id = s.user_id and f.created_at >= s.started_at and f.created_at <= stream_end
    ) end,
    (select count(*)::integer from public.chat_messages c where c.stream_id = s.id),
    (select count(*)::integer from public.reactions r where r.stream_id = s.id);
end;
$$;

revoke execute on function public.get_stream_summary(uuid) from public, anon;
grant execute on function public.get_stream_summary(uuid) to authenticated;
