-- P2-APP-06 (#14): the profile screens say "This profile isn't available" when its owner has blocked
-- the viewer (decision 005). Block lists are private to the blocker (#158), so this answers one
-- question and only for the caller: has `other` blocked me (auth.uid())? It can't be asked about any
-- other pair. Someone who blocked you is already missing from your feed, so it tells you nothing new.
-- The other direction (have I blocked them?) is the caller's own rows, readable under RLS.

create function public.has_blocked_me(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks where blocker_id = other and blocked_id = (select auth.uid())
  );
$$;

revoke execute on function public.has_blocked_me(uuid) from public, anon;
grant execute on function public.has_blocked_me(uuid) to authenticated;
