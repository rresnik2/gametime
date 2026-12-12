-- Per-viewer cooldowns for the viewer Edge Functions: `ringward-launch` (P3-DATA-07, 4 s between
-- launches) and later `biosphere-omen` (P3-DATA-09). An Edge Function instance can start cold for
-- any request, so the cooldown can't live in its memory; it lives here.
--
-- Only the service role (the functions) touches it: the table is in `private`, which the Data
-- API doesn't serve, and `claim_viewer_cooldown` is executable by `service_role` only. It is
-- `security invoker` (like `apply_stream_event`), so it can't do anything its caller couldn't.

create table private.viewer_cooldowns (
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  -- Which cooldown: one per function, e.g. 'ringward-launch'.
  kind text not null check (char_length(kind) between 1 and 40),
  last_at timestamptz not null,
  primary key (viewer_id, kind)
);

alter table private.viewer_cooldowns enable row level security;
-- No policies: only the service role, which bypasses RLS, reads or writes it.
revoke all on private.viewer_cooldowns from public, anon, authenticated;
grant select, insert, update on private.viewer_cooldowns to service_role;

-- Starts `viewer`'s `cooldown` (a `kind` above) if it has run out. Returns 0 when claimed (the
-- action may go ahead), otherwise the seconds left. Atomic: of two requests at once, only one
-- claims it.
create function public.claim_viewer_cooldown(viewer uuid, cooldown text, seconds double precision)
returns double precision
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  claimed timestamptz;
  previous timestamptz;
begin
  if viewer is null or cooldown is null or seconds is null or seconds <= 0 then
    raise exception 'claim_viewer_cooldown needs a viewer, a cooldown and a positive number of seconds'
      using errcode = '22023';
  end if;

  insert into private.viewer_cooldowns as c (viewer_id, kind, last_at)
  values (viewer, cooldown, now())
  on conflict (viewer_id, kind) do update
    set last_at = excluded.last_at
    where c.last_at <= excluded.last_at - make_interval(secs => seconds)
  returning c.last_at into claimed;

  if claimed is not null then
    return 0;
  end if;

  select c.last_at into previous
  from private.viewer_cooldowns c
  where c.viewer_id = viewer and c.kind = cooldown;

  return greatest(
    extract(epoch from (previous + make_interval(secs => seconds) - now()))::double precision,
    0.001
  );
end;
$$;

revoke execute on function public.claim_viewer_cooldown(uuid, text, double precision) from public, anon, authenticated;
grant execute on function public.claim_viewer_cooldown(uuid, text, double precision) to service_role;
