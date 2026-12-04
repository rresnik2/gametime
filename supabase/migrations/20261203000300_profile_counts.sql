-- P2-DATA-04 (#21): follower and following counts for a profile, and a username check that
-- works before sign-up. Follows are public, so both run with the caller's rights.
-- follows' primary key (follower_id, followee_id) serves "following"; follows_by_followee
-- serves "followers".

create function public.get_profile_counts(profile_id uuid)
returns table (follower_count integer, following_count integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    (select count(*)::int from public.follows where followee_id = profile_id),
    (select count(*)::int from public.follows where follower_id = profile_id);
$$;

-- True if nobody has this username (false for null). Usernames are stored lower-case. Answers only
-- yes or no.
create function public.is_username_available(name text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select name is not null and not exists (select 1 from public.profiles where username = lower(name));
$$;
