-- Moderation (P3-DATA-04, #56): the view the team reviews reports with. The steps around it (who
-- checks, ending a stream, suspending an account, closing a report) are in docs/moderation.md.
--
-- Reports stay insert-only for users (initial schema). Only the team reads this view, from the
-- dashboard's SQL editor or `supabase db query --linked` as the postgres role; nobody signed in to
-- the app can.
--
-- A report's target_id is free text written by the reporter's client, so it is matched as text
-- (`id::text = target_id`) rather than cast: a malformed id shows up as "content gone" instead of
-- breaking the view for every other report.

create view private.open_reports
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
  count(*) over (partition by u.id) as open_reports_against_user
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

comment on view private.open_reports is
  'Open reports with the reported content, oldest first when ordered by reported_at. Team only: docs/moderation.md.';

revoke all on private.open_reports from public, anon, authenticated;
grant select on private.open_reports to service_role;
