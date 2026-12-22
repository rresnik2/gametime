-- P3-DATA-02 (#54): streamer chat filters, enforced in the database so no client can skip them
-- (decision 023: the built-in word list and "hide links" only; a streamer's own blocked words
-- and followers-only chat are v2). Decision 034 has the details.
--
-- - `public.chat_filters`: one row per streamer, theirs alone to read and edit. No row means
--   the defaults, the same as the hi-fi mockup (P6): built-in list on, links allowed.
-- - `private.chat_filter_terms`: the built-in list. It lives outside the Data API and no client
--   role can read it, so nobody can page through the list to find what gets past it.
-- - A `before insert` trigger on `public.chat_messages` rejects a message that the stream
--   owner's switches filter, with `raise exception` (P0001) and the text the sender sees. The
--   app shows a P0001 message as it is (src/features/chat/api.ts, #198).

-- ---------------------------------------------------------------------------
-- A streamer's switches
-- ---------------------------------------------------------------------------

create table public.chat_filters (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  use_builtin_list boolean not null default true,
  block_links boolean not null default false
);

alter table public.chat_filters enable row level security;

create policy "Streamers read their own chat filters" on public.chat_filters
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Streamers create their own chat filters" on public.chat_filters
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Streamers change their own chat filters" on public.chat_filters
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Streamers reset their own chat filters" on public.chat_filters
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.chat_filters from anon;

-- ---------------------------------------------------------------------------
-- The built-in list
-- ---------------------------------------------------------------------------

-- Terms are lowercase words separated by single spaces, so they can go into a regular
-- expression as they are. A term also matches with an "s" on the end.
create table private.chat_filter_terms (
  term text primary key check (term ~ '^[a-z]+( [a-z]+)*$')
);

revoke all on private.chat_filter_terms from public, anon, authenticated;

-- Slurs, the harshest insults, and telling someone to hurt themselves. Kept short on purpose:
-- whole words only, so "Scunthorpe", "therapist" and "grape" pass. Add terms in a new
-- migration.
insert into private.chat_filter_terms (term) values
  ('nigger'), ('nigga'), ('chink'), ('gook'), ('spic'), ('wetback'), ('beaner'), ('kike'),
  ('coon'), ('raghead'), ('towelhead'), ('paki'), ('jigaboo'), ('porch monkey'),
  ('faggot'), ('fag'), ('dyke'), ('tranny'),
  ('retard'), ('retarded'), ('spaz'),
  ('cunt'), ('twat'), ('whore'), ('slut'), ('rape'), ('rapist'),
  ('kys'), ('kill yourself'), ('kill urself'), ('kill yourselves'), ('neck yourself'),
  ('hang yourself'), ('slit your wrists');

-- Lowercase; common number and symbol swaps back to letters (n1gg3r → nigger, @ → a, $ → s);
-- other punctuation to spaces (kill-yourself → kill yourself).
create function private.normalize_chat_text(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(translate(lower(t), '013457@$', 'oieastas'), '[^a-z0-9\s]', ' ', 'g');
$$;

-- A term as a pattern: each letter one or more times (retaaard matches retard, but niger
-- doesn't match nigger), any run of spaces between words, an optional plural, whole words.
create function private.chat_term_pattern(term text)
returns text
language sql
immutable
set search_path = ''
as $$
  select '\m' || replace(regexp_replace(term, '([a-z])', '\1+', 'g'), ' ', '\s+') || 's*\M';
$$;

create function private.chat_text_has_filtered_term(t text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.chat_filter_terms ft
    where private.normalize_chat_text(t) ~ private.chat_term_pattern(ft.term)
  );
$$;

-- A web address: a scheme, "www.", or a name ending in a common top-level domain
-- (discord.gg/abc, example.com). Plain dots like "e.g." or "gg.wp" pass.
create function private.chat_text_has_link(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(t) ~ ('(https?://|www\.|\m[a-z0-9][a-z0-9-]*\.'
    || '(com|net|org|io|gg|tv|co|me|ly|app|dev|xyz|link|ru|info|biz|us|uk|ca|de|to|sh|cc|ai|so'
    || '|site|online|store|shop|live|stream|club|fun|top)\M)');
$$;

revoke execute on function private.normalize_chat_text(text) from public;
revoke execute on function private.chat_term_pattern(text) from public;
revoke execute on function private.chat_text_has_filtered_term(text) from public;
revoke execute on function private.chat_text_has_link(text) from public;

-- ---------------------------------------------------------------------------
-- The check on every chat message
-- ---------------------------------------------------------------------------

-- Security definer: it reads the stream owner's switches (theirs alone under RLS) and the
-- private list. It applies to everyone in the chat, the streamer included.
create function private.enforce_chat_filters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  use_list boolean := true;
  links_off boolean := false;
begin
  select cf.use_builtin_list, cf.block_links into use_list, links_off
  from public.streams s
  join public.chat_filters cf on cf.user_id = s.user_id
  where s.id = new.stream_id;

  -- No row: the defaults.
  if not found then
    use_list := true;
    links_off := false;
  end if;

  if (use_list and private.chat_text_has_filtered_term(new.text))
     or (links_off and private.chat_text_has_link(new.text)) then
    raise exception 'Not sent: blocked by the streamer''s chat filters'
      using errcode = 'P0001', hint = 'chat_filter';
  end if;

  return new;
end;
$$;

revoke execute on function private.enforce_chat_filters() from public;

create trigger chat_messages_filter
  before insert on public.chat_messages
  for each row execute function private.enforce_chat_filters();
