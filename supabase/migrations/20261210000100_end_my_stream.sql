-- "End stream" on the live dashboard (P3-APP-03, #41; wireframe G4).
--
-- Clients may not write `streams.status` (only the video webhook and housekeeping do, as the
-- service role), so a streamer ends their own stream through this function. It ends the caller's
-- pending or live stream, if any, and returns its id (null when there was none, so a double tap
-- or a stream the webhook already ended is not an error).
--
-- It does not stop the broadcast at the provider: the app tells the streamer to stop OBS too
-- (docs/obs-setup.md, step 7), and an ended stream no longer shows in the feed either way.

create function public.end_my_stream()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  ended_id uuid;
begin
  if uid is null then
    raise exception 'sign in to end a stream' using errcode = '42501';
  end if;

  update public.streams
     set status = 'ended',
         ended_at = now()
   where user_id = uid
     and status in ('pending', 'live')
  returning id into ended_id;

  return ended_id;
end;
$$;

revoke execute on function public.end_my_stream() from public;
grant execute on function public.end_my_stream() to authenticated;

comment on function public.end_my_stream() is
  'Ends the caller''s pending or live stream (the dashboard''s End stream, P3-APP-03). Returns its id, or null if there was none.';
