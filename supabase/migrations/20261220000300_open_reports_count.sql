-- Open reports (P3-DATA-04, #56), follow-up to #207's review.
--
-- `open_reports_against_user` counted reports per reported user, and every report whose user can't
-- be found (a deleted message, stream or account, or a malformed id) shares the same null user, so
-- three unrelated ones each showed 3. It is now null when the user is unknown. Everything else is
-- unchanged from 20261214000100; grants and the comment carry over (create or replace).

create or replace view private.open_reports
with (security_invoker = true)
as
select
  r.id as report_id,
  r.created_at as reported_at,
  r.target_type,
  r.target_id,
  r.reason,
  reporter.username as reporter,
  u.id as reported_user_id,
  u.username as reported_username,
  -- What was reported, as it is now: the message, the stream's title, or the profile's bio.
  case r.target_type
    when 'chat_message' then m.text
    when 'stream' then s.title
    when 'user' then u.bio
  end as content,
  -- The stream the report is about (a reported stream, or the stream a message was sent in).
  s.id as stream_id,
  s.status as stream_status,
  -- True when the reported message, stream or account no longer exists.
  case r.target_type
    when 'chat_message' then m.id is null
    when 'stream' then s.id is null
    when 'user' then u.id is null
  end as content_gone,
  -- Open reports against the same person, this one included: repeated reports weigh more.
  -- Null when we no longer know who was reported.
  case when u.id is not null then count(*) over (partition by u.id) end as open_reports_against_user
from public.reports r
left join public.profiles reporter on reporter.id = r.reporter_id
left join public.chat_messages m
  on r.target_type = 'chat_message' and m.id::text = r.target_id
left join public.streams s
  on s.id::text = case r.target_type
    when 'stream' then r.target_id
    when 'chat_message' then m.stream_id::text
  end
left join public.profiles u
  on u.id::text = case r.target_type
    when 'user' then r.target_id
    when 'stream' then s.user_id::text
    when 'chat_message' then m.user_id::text
  end
where r.status = 'open';
