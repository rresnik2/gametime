-- `public.can_stream(uid)` is `security definer` and lived in the API-exposed `public` schema with
-- the default execute grant to PUBLIC, so anyone, signed out included, could call
-- `/rest/v1/rpc/can_stream` with any user's id (profiles are public) and learn whether they are
-- 16+. Birth dates are private to their owner (decision 005). Same leak as #158.
--
-- The check moves to `private`, which the Data API doesn't expose. The streams policy calls it
-- there. `public.can_stream` stays for the `create-live-stream` Edge Function, which can only reach
-- `public` over the Data API, and only the service role may run it.

create function private.can_stream(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.account_details
    where user_id = uid
      and birth_date <= (current_date - interval '16 years')
  );
$$;

-- `authenticated` keeps execute because a policy's functions run with the caller's rights.
revoke execute on function private.can_stream(uuid) from public, anon;
grant execute on function private.can_stream(uuid) to authenticated, service_role;

-- Unchanged apart from the helper's schema (initial schema).
alter policy "Streamers 16+ create their own streams" on public.streams
  with check (
    (select auth.uid()) = user_id
    and status = 'pending'
    and private.can_stream((select auth.uid()))
  );

create or replace function public.can_stream(uid uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.can_stream(uid);
$$;

revoke execute on function public.can_stream(uuid) from public, anon, authenticated;
grant execute on function public.can_stream(uuid) to service_role;
