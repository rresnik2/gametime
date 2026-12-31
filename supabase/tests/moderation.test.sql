-- Moderation (P3-DATA-04, #56): one run of docs/moderation.md on the seed data. Viewers file
-- reports from the app, the team reads private.open_reports, removes a message, ends a stream and
-- closes each report. The statements in the "Team" steps are the runbook's, word for word.
-- Run with `npm run db:test`.
begin;
select plan(21);

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

select ok(not has_table_privilege('anon', 'private.open_reports', 'select'), 'anon may not read open reports');
select ok(not has_table_privilege('authenticated', 'private.open_reports', 'select'), 'signed-in users may not read open reports');
select ok(has_table_privilege('service_role', 'private.open_reports', 'select'), 'the service role may read open reports');

create temp table ids as
select
  (select id from public.streams where user_id = '00000000-0000-4000-b000-000000000001' and status = 'live') as stream,
  (select m.id from public.chat_messages m join public.streams s on s.id = m.stream_id
   where s.user_id = '00000000-0000-4000-b000-000000000001' and m.text = 'gg') as message;
grant select on ids to authenticated;

-- ---------------------------------------------------------------------------
-- Viewers report, as the app's report flow (#202) does
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

insert into public.reports (target_type, target_id, reason) values
  ('chat_message', (select message::text from ids), 'Harassment or hate: keeps saying gg at me'),
  ('stream', (select stream::text from ids), 'Violence or danger'),
  ('user', '00000000-0000-4000-b000-000000000007', 'Spam or scams: links in every chat'),
  ('user', 'not-an-id', 'Something else');

select throws_ok(
  $$ select * from private.open_reports $$,
  '42501', null,
  'the reporter can''t read the review list'
);

reset role;

-- ---------------------------------------------------------------------------
-- Team: review
-- ---------------------------------------------------------------------------

select is((select count(*)::int from private.open_reports), 4, 'all four reports are open');

select results_eq(
  $$ select reporter, reported_username, content, content_gone
     from private.open_reports where target_type = 'chat_message' $$,
  $$ values ('scroller', 'squadseeker', 'gg', false) $$,
  'a reported message shows its text, its author and who reported it'
);
select results_eq(
  $$ select reported_username, content, stream_id, stream_status::text
     from private.open_reports where target_type = 'stream' $$,
  $$ values ('pixelpilot', (select title from public.streams where id = (select stream from ids)), (select stream from ids), 'live') $$,
  'a reported stream shows its streamer, title and that it is live'
);
select is(
  (select stream_id from private.open_reports where target_type = 'chat_message'),
  (select stream from ids),
  'a reported message points at the stream it was sent in'
);
select is(
  (select open_reports_against_user::int from private.open_reports where target_type = 'user' and target_id <> 'not-an-id'),
  2,
  'two open reports against squadseeker (the message and the account)'
);
select results_eq(
  $$ select reported_user_id, content, content_gone from private.open_reports where target_id = 'not-an-id' $$,
  $$ values (null::uuid, null::text, true) $$,
  'a malformed target id shows as gone instead of breaking the view'
);

-- ---------------------------------------------------------------------------
-- Team: act
-- ---------------------------------------------------------------------------

-- Remove a message.
delete from public.chat_messages where id = (select message from ids);
select is(
  (select content_gone from private.open_reports where target_type = 'chat_message'),
  true,
  'the removed message shows as gone'
);
-- Two reports now have no known user (the removed message and the malformed id).
select is(
  (select count(*)::int from private.open_reports where reported_user_id is null and open_reports_against_user is null),
  2,
  'reports whose user is unknown are not counted together'
);
select is(
  (select open_reports_against_user::int from private.open_reports where target_type = 'user' and target_id <> 'not-an-id'),
  1,
  'and known users keep their own count'
);

-- End a stream.
update public.streams set status = 'ended', ended_at = now()
where id = (select stream from ids) and status in ('pending', 'live');
select is(
  (select stream_status::text from private.open_reports where target_type = 'stream'),
  'ended',
  'the ended stream shows as ended'
);
select ok(
  (select id from public.streams where id = (select stream from ids)) not in (select stream_id from public.get_live_feed()),
  'the ended stream has left the live feed'
);

-- Close each report.
update public.reports set status = 'actioned'
where id = (select report_id from private.open_reports where target_type = 'chat_message');
update public.reports set status = 'actioned'
where id = (select report_id from private.open_reports where target_type = 'stream');
update public.reports set status = 'reviewed'
where id = (select report_id from private.open_reports where target_type = 'user' and target_id <> 'not-an-id');
update public.reports set status = 'dismissed'
where id = (select report_id from private.open_reports where target_id = 'not-an-id');

select is((select count(*)::int from private.open_reports), 0, 'no open reports are left');
select results_eq(
  $$ select r.target_type::text, r.target_id <> 'not-an-id', r.status::text
     from public.reports r order by r.target_type, r.target_id = 'not-an-id' $$,
  $$ values ('user', true, 'reviewed'), ('user', false, 'dismissed'), ('stream', true, 'actioned'), ('chat_message', true, 'actioned') $$,
  'the message and the stream are actioned, the account reviewed, the malformed report dismissed'
);

-- ---------------------------------------------------------------------------
-- Users still can't change or read reports
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000006", "role": "authenticated"}';

select is((select count(*)::int from public.reports), 0, 'the reporter still sees no reports');
update public.reports set status = 'open';
delete from public.reports;

reset role;

select is((select count(*)::int from public.reports where status = 'open'), 0, 'a user''s update reopens nothing');
select is((select count(*)::int from public.reports), 4, 'a user''s delete removes nothing');

-- A new report after the review shows up again.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-b000-000000000002", "role": "authenticated"}';
insert into public.reports (target_type, target_id, reason)
values ('user', '00000000-0000-4000-b000-000000000007', 'Spam or scams');
reset role;

select is(
  (select reported_username from private.open_reports),
  'squadseeker',
  'a new report is open again'
);

select * from finish();
rollback;
