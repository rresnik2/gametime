-- Ringward online duo invites (P2-GAME-08, decision 020).
--
-- The host's panel makes an invite link; a signed-in friend who opens it becomes the session's
-- partner (game_sessions.partner_id), which lets them use `ringward-duo:<stream_id>`.
--
-- Only the host may update game_sessions, and the partner can't reach the host on the duo
-- channel before they are the partner, so the claim goes through a `security definer` function
-- that checks a one-time code. The codes live in their own table, not in game_sessions: anyone
-- may read the sessions of live streams, which would leak the code. Clients have no privileges
-- on the table at all; only the three functions below touch it.
--
--   create_ringward_invite(stream_id)        host: a fresh code (the old one stops working);
--                                            a code expires 24 hours after it was made
--   claim_ringward_partner(stream_id, code)  friend: becomes the partner; the code is used up
--   remove_ringward_partner(stream_id)       host: clears the partner and any unused code

create table public.ringward_invites (
  stream_id uuid primary key references public.game_sessions (stream_id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now()
);

alter table public.ringward_invites enable row level security;
revoke all on public.ringward_invites from anon, authenticated;

-- The host makes (or replaces) the invite for their own pending or live stream and gets the code.
create function public.create_ringward_invite(p_stream_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  new_code text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.game_sessions gs
    join public.streams s on s.id = gs.stream_id
    where gs.stream_id = p_stream_id and gs.host_id = uid and s.status in ('pending', 'live')
  ) then
    raise exception 'Only the host of a pending or live stream can invite a partner' using errcode = '42501';
  end if;

  insert into public.ringward_invites (stream_id, code)
  values (p_stream_id, new_code)
  on conflict (stream_id) do update set code = excluded.code, created_at = now();
  return new_code;
end;
$$;

-- A signed-in friend with the code becomes the partner, replacing any earlier partner (the host
-- made a new link on purpose). The code works once; the partner opening the link again (a reload)
-- is fine, since they already are the partner.
create function public.claim_ringward_partner(p_stream_id uuid, p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  session_host uuid;
  current_partner uuid;
  stream_status public.stream_status;
  invite_made timestamptz;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with a GameTime account first' using errcode = '42501';
  end if;

  select gs.host_id, gs.partner_id, s.status
  into session_host, current_partner, stream_status
  from public.game_sessions gs
  join public.streams s on s.id = gs.stream_id
  where gs.stream_id = p_stream_id
  for update of gs;

  if session_host is null then
    raise exception 'This invite link is not valid' using errcode = '42501';
  end if;
  if stream_status not in ('pending', 'live') then
    raise exception 'This stream has ended' using errcode = '42501';
  end if;
  if session_host = uid then
    raise exception 'You are the host of this stream; open the link in your partner''s browser' using errcode = '42501';
  end if;
  if current_partner = uid then
    return;
  end if;

  delete from public.ringward_invites i
  where i.stream_id = p_stream_id and i.code = p_code
  returning i.created_at into invite_made;
  if not found then
    raise exception 'This invite link is not valid or was already used' using errcode = '42501';
  end if;
  -- Raising rolls the delete back; an expired code stays expired until the host makes a new one.
  if invite_made < now() - interval '24 hours' then
    raise exception 'This invite link has expired; ask the host for a new one' using errcode = '42501';
  end if;

  update public.game_sessions set partner_id = uid where stream_id = p_stream_id;
end;
$$;

-- The host removes the partner and cancels any unused invite.
create function public.remove_ringward_partner(p_stream_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not exists (
    select 1 from public.game_sessions gs where gs.stream_id = p_stream_id and gs.host_id = uid
  ) then
    raise exception 'Only the host can remove the partner' using errcode = '42501';
  end if;
  delete from public.ringward_invites i where i.stream_id = p_stream_id;
  update public.game_sessions set partner_id = null where stream_id = p_stream_id;
end;
$$;

revoke execute on function public.create_ringward_invite(uuid) from public, anon;
revoke execute on function public.claim_ringward_partner(uuid, text) from public, anon;
revoke execute on function public.remove_ringward_partner(uuid) from public, anon;
grant execute on function public.create_ringward_invite(uuid) to authenticated;
grant execute on function public.claim_ringward_partner(uuid, text) to authenticated;
grant execute on function public.remove_ringward_partner(uuid) to authenticated;
