-- "End stream" on the live dashboard (P3-APP-03, #41; wireframe G4).
--
-- Clients may not write `streams.status` (only the video webhook and housekeeping do, as the
-- service role), so a streamer ends their own stream through this function. It ends the stream it
-- is given, only if it is the caller's and still pending or live, and returns its id (null
-- otherwise, so a double tap or a stream the webhook already ended is not an error).
--
-- It takes the stream's id rather than ending "whatever is active": a dashboard left open on a
-- phone, still showing stream A, must not end stream B started since from the laptop.
--
-- It does not stop the broadcast at the provider: the app tells the streamer to stop OBS too
-- (docs/obs-setup.md, step 7), and an ended stream no longer shows in the feed either way.

create function public.end_my_stream(target uuid)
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
   where id = target
     and user_id = uid
     and status in ('pending', 'live')
  returning id into ended_id;

  return ended_id;
end;
$$;

revoke execute on function public.end_my_stream(uuid) from public;
grant execute on function public.end_my_stream(uuid) to authenticated;

comment on function public.end_my_stream(uuid) is
  'Ends the given stream if it is the caller''s and pending or live (the dashboard''s End stream, P3-APP-03). Returns its id, or null if nothing was ended.';
