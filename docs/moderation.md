# Moderation runbook

How the GameTime team reviews reports and acts on them (P3-DATA-04, #56). The rules people are held
to are the [community guidelines](legal/community-guidelines.md); this page is how we enforce them.

People report a stream (the "…" menu), a user (their profile) or a chat message (press and hold)
from the app (P3-APP-11, #49). Reports are insert-only for users: nobody can read, change or delete
a report from the app, including their own. The team reads and closes them with the steps below, as
the database owner, so they work no matter what row-level security allows.

## Who checks, and how often

- **Reece and Sudip** both review. Whoever checks first handles what's open; there's no rota.
- **Once a day**, usually in the evening (Pacific). GameTime is a small student project, so reviews
  aren't around the clock, which the guidelines already say.
- **While a playtest or demo is running, every hour.** That's when strangers are chatting.
- Anything about **a minor in sexual content, or someone in danger**, goes first, the moment it's
  seen: end the stream, suspend the account, then tell the other person. Reporting to the
  authorities is described in the guidelines; we don't investigate it ourselves.
- When the team contact address exists (P3-APP-17, #185), check it on the same schedule. Until then,
  appeals ("take another look") come to whoever the person can reach.

## Where to run things

Everything below is SQL. Run it in the Supabase dashboard (**SQL Editor**, project `gametime`) or
from a linked checkout:

```sh
npx supabase db query --remote "select * from private.open_reports order by reported_at"
```

Both run as the `postgres` role, which owns the tables. Nothing here is possible with the app's
anon key or a user's session.

## 1. Review open reports

```sql
select * from private.open_reports order by reported_at;
```

One row per open report:

| Column | What it is |
|---|---|
| `report_id`, `reported_at` | The report, and when it came in |
| `target_type`, `target_id` | What was reported: `chat_message` (a message id), `stream` (a stream id) or `user` (a user id) |
| `reason` | The reason the reporter picked, then their own words if they added any |
| `reporter` | The reporter's username. **Never tell the reported person who it was** |
| `reported_user_id`, `reported_username` | Whose message, stream or account it is |
| `content` | The message text, the stream title, or the profile bio, as it is now |
| `stream_id`, `stream_status` | The reported stream, or the stream the message was sent in, and whether it's still live |
| `content_gone` | True when the message, stream or account no longer exists (or the id was malformed) |
| `open_reports_against_user` | Open reports against the same person, this one included. Empty when we no longer know who was reported (the content or account is gone) |

Look at the **live** ones first (`stream_status = 'live'`), then oldest first. To see the
person's history, including closed reports:

```sql
select r.created_at, r.target_type, r.reason, r.status
from public.reports r
where r.target_id = '<reported_user_id>'
   or r.target_id in (select id::text from public.streams where user_id = '<reported_user_id>')
   or r.target_id in (select id::text from public.chat_messages where user_id = '<reported_user_id>')
order by r.created_at desc;
```

The video itself isn't saved anywhere (no recordings in v1), so a stream report about something
that's already over can only be judged from the reason, the title and the chat.

## 2. Decide

Go by the guidelines. Roughly:

| What happened | Do |
|---|---|
| Not against the guidelines, or can't tell | Nothing; mark it **dismissed** |
| One rude or spammy message | Remove the message; mark it **actioned** |
| A stream breaking the rules right now | End the stream; mark it **actioned** |
| Repeated breaks, harassment, scams, or a second warning's worth | Suspend the account for 7 days |
| Anything sexual involving a minor, threats, doxxing, or a third suspension | Close the account |

When both of us are around, talk it over before suspending or closing an account. When only one of
us is, act on anything serious and tell the other afterwards.

## 3. Act

### Remove a chat message

```sql
delete from public.chat_messages where id = <target_id>;
```

It's gone from the database at once. Whether viewers who already have it on screen see it vanish
depends on the chat panel (P3-APP-05, #43), so assume they keep it until they reload. The report
keeps its `reason`, and `content_gone` turns true.

### End a stream

```sql
update public.streams set status = 'ended', ended_at = now()
where id = '<stream_id>' and status in ('pending', 'live');
```

The stream leaves the feed for everyone (the feed listens for stream updates). **That doesn't stop
the video**: OBS keeps sending, IVS keeps billing, and anyone already watching keeps seeing it until
the channel is stopped too (decision 028). The player shows "Stream ended" once it is. Stop it:

```sql
select provider_stream_id from public.stream_keys where user_id = '<reported_user_id>';
```

```sh
aws ivs stop-stream --channel-arn <provider_stream_id> --profile gametime
```

If OBS reconnects, the webhook stops it again, because the streamer has no pending or live stream
(the unclaimed-broadcast rule). A streamer who should not go straight back live also needs a
suspension.

Demo streams (decision 033) have no IVS channel: ending the row is enough.

### Suspend an account

In the dashboard: **Authentication → Users**, find the user by id, **⋯ → Ban user**, and pick the
length (7 days for a first suspension). Or with the service role:

```js
await supabase.auth.admin.updateUserById('<reported_user_id>', { ban_duration: '168h' });
```

A banned user can't sign in or refresh their session. A session that's already open keeps working
until its access token expires, **up to an hour** (`jwt_expiry` is 3600), so end their stream
first. Lift a ban early with `ban_duration: 'none'`.

### Close an account

Dashboard: **Authentication → Users → ⋯ → Delete user**. This is permanent: it deletes their
profile, streams, chat, follows and stream key (all `on delete cascade`). Reports *about* them stay,
with `content_gone` true; reports *they* filed are deleted with them. Stop their IVS channel first
if they're live, because their stream key row goes with the account.

## 4. Close the report

Every report gets a status once it's looked at, so the open list only shows what's left:

```sql
update public.reports set status = 'actioned' where id = '<report_id>';
```

| Status | Means |
|---|---|
| `open` | Not looked at yet (what users create) |
| `reviewed` | Looked at; nothing to do yet, or waiting on the other person |
| `actioned` | We removed, ended, suspended or closed something |
| `dismissed` | Not against the guidelines |

Close every report about the same thing together (the view shows them next to each other with the
same `target_id`). We don't tell the reporter or the reported person what we did in v1; there's no
notification for it.

## Testing the process

`supabase/tests/moderation.test.sql` runs the whole thing on the seed data with `npm run db:test`:
viewers report a message, a stream and an account (plus one malformed report), the team reads the
open list, removes the message, ends the stream and closes each report as actioned, reviewed or
dismissed. It also checks that users still can't read, reopen or delete reports, and can't read the
review list. Suspending and closing an account are Supabase Auth actions, so the test doesn't run
them; try them on a local account before the first real one.
