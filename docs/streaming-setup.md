# Streaming setup: provider secrets and webhook URL (P3-OPS-02, #71)

- **Status:** not run yet. Written Dec 9, 2026, while the `gametime-streaming` account is still
  pending AWS verification (IVS refuses to create channels until it's done; checked Dec 9, 2026).
- **Who runs it:** people, never CI or an agent. Steps 1 and 3 need AWS access to
  `gametime-streaming` (Sudip or Reece, decision 019). Step 2 needs the hosted Supabase project
  (Reece, who is in the GameTime org).
- **Scripts:** `scripts/streaming-setup/`. The two AWS scripts (steps 1 and 3) ask you to confirm the
  account before they change anything, and none prints a secret.
- **Before step 3: the organization's region policy must allow Secrets Manager and CloudWatch in
  us-west-2.** Decision 019's SCP added IVS, EventBridge and CloudWatch Logs only. An EventBridge
  connection keeps its API key in Secrets Manager, and step 3's check reads CloudWatch metrics. On
  Dec 14, 2026 both were refused with an explicit SCP deny (`secretsmanager:ListSecrets` and
  `cloudwatch:ListMetrics` as AdministratorAccess on `gametime-streaming`, us-west-2), while
  `events:ListConnections` worked. Reece (organization admin) adds `secretsmanager` and `cloudwatch`
  to the policy's us-west-2 service list; check with
  `aws secretsmanager list-secrets --max-results 1 --region us-west-2 --profile gametime`, which
  should return a list, not `AccessDeniedException`. Step 1 (IAM, a global service) isn't affected.

Three Edge Functions need the secrets below on the hosted project, and AWS needs to know where to
send stream start/end events:

| Secret | Used by | Where it lives |
|---|---|---|
| `IVS_AWS_ACCESS_KEY_ID`, `IVS_AWS_SECRET_ACCESS_KEY` | `create-live-stream`, `video-webhook` and `stop-streams` (IVS calls); none of them starts without both | Supabase function secrets on `ptswfeemhjkbmhgrjdqj`; a copy in the password manager of whoever made the key. The key belongs to IAM user `gametime-edge-functions` in `gametime-streaming` ([decision 029](decisions/029-edge-function-aws-credentials.md)) |
| `IVS_AWS_REGION` (optional) | The same three | Supabase function secret, `us-west-2` |
| `VIDEO_WEBHOOK_SECRET` | `video-webhook` | Supabase function secret, **and** the EventBridge connection `gametime-video-webhook` in `gametime-streaming` (kept by EventBridge in Secrets Manager). The two must match. A copy in the password manager |
| `STREAM_HOUSEKEEPING_SECRET` | `stop-streams`, which cuts off over-cap broadcasts with `ivs:StopStream` (already in this key's policy) | Supabase function secret, **and** the Vault secret `stream_housekeeping_secret` on the same project ([decision 028](decisions/028-stream-caps-and-housekeeping.md#consequences)). The two must match. A copy in the password manager |
| Local values | `npx supabase functions serve` | `supabase/functions/.env` (git-ignored), from `supabase/functions/.env.example` |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by the platform, locally and hosted.

## Before you start

- The AWS account is verified: `aws ivs create-channel` no longer fails with `PendingVerification`.
- AWS CLI v2 signed in to `gametime-streaming` through the access portal (AGENTS.md "Where things
  live"): `aws sso login --profile gametime`, then `export AWS_PROFILE=gametime`.
- Run the commands in bash or zsh (Git Bash on Windows, Terminal on macOS or Linux), at the repo
  root. The scripts need `node` (step 3) and `npx supabase` (step 2, signed in with
  `npx supabase login`).

## 1. IAM user for the Edge Functions (AWS)

```bash
AWS_PROFILE=gametime scripts/streaming-setup/create-iam-user.sh
```

Creates policy `gametime-edge-functions-ivs` from
[`ivs-function-policy.json`](../scripts/streaming-setup/ivs-function-policy.json) (the account id is
filled in when it runs), user `gametime-edge-functions` with no console password, and one access key,
written to `~/.gametime/ivs-function-key.env` (only you can read it). The policy allows exactly the
calls in `supabase/functions/_shared/ivs.ts`, on channels and stream keys in us-west-2 of this
account only:

| IAM action | Why |
|---|---|
| `ivs:CreateChannel`, `ivs:TagResource` | A streamer's first Go Live; the channel is created with tags `app` and `user_id`, which needs `TagResource` |
| `ivs:ListStreamKeys`, `ivs:DeleteStreamKey`, `ivs:CreateStreamKey` | Reset stream key |
| `ivs:StopStream` | Reset stream key cuts off a live broadcast first; `video-webhook` stops unclaimed broadcasts and `stop-streams` over-cap ones |
| `ivs:DeleteChannel` | Cleanup when saving a new channel loses a race |

If `ivs.ts` gains a call, add its action to the JSON and rerun the script: it adds a new policy
version. Save the key in your password manager and delete the file. To rotate: `ROTATE=1`, step
2 again, then delete the old key (the script prints the command).

## 2. Function secrets (Supabase)

Make two secrets, one for `VIDEO_WEBHOOK_SECRET` (step 3 needs the same value) and one for
`STREAM_HOUSEKEEPING_SECRET` (Vault needs the same value). Run this once for each and copy the
output into the password manager, never into chat:

```bash
openssl rand -hex 32
```

Then load the IVS key from step 1's file (or `read` its two values from the password manager the
same way as the secrets below):

```bash
set -a; . ~/.gametime/ivs-function-key.env; set +a
```

Run each prompt on its own and paste the value from the password manager. `read -s` takes the
secret without echoing it, so it never lands in your shell history (an `export NAME=value` line
would):

```bash
printf 'Webhook secret: '; read -rs VIDEO_WEBHOOK_SECRET; echo; export VIDEO_WEBHOOK_SECRET
```

```bash
printf 'Housekeeping secret: '; read -rs STREAM_HOUSEKEEPING_SECRET; echo; export STREAM_HOUSEKEEPING_SECRET
```

In the same shell:

```bash
scripts/streaming-setup/set-function-secrets.sh
```

It runs `supabase secrets set --project-ref ptswfeemhjkbmhgrjdqj` with a temporary env file (so no
value is on a command line), sets `IVS_AWS_REGION=us-west-2` too, and lists the secret names. It
leaves out `STREAM_HOUSEKEEPING_SECRET` if that isn't in your environment, which is fine when you
only rotate another secret.

**Deploy the functions** (P3-OPS-01, #70; Reece) once their secrets are set, from an up-to-date `main`
(README → "Edge Functions"):

```bash
npx supabase functions deploy create-live-stream video-webhook stop-streams --project-ref ptswfeemhjkbmhgrjdqj
```

`video-webhook` and `stop-streams` must keep `verify_jwt = false` (`supabase/config.toml`), or calls
from EventBridge and the database are refused before the function sees them. Then store the
housekeeping secret and the project URL in Vault (decision 028, setup step 5); until then the
housekeeping job never calls `stop-streams`.

**Check** `video-webhook`: the first `curl` sends no secret and should print `401`; the second sends a
sample event with the secret and should print `200` and `{"outcome":...}`. `mktemp` under `umask 077`
makes a file only you can read, which keeps the secret off the command line:

```bash
h=$(umask 077; mktemp)
printf 'x-gametime-webhook-secret: %s\n' "$VIDEO_WEBHOOK_SECRET" > "$h"
URL=https://ptswfeemhjkbmhgrjdqj.supabase.co/functions/v1/video-webhook
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$URL" -d '{}'
curl -s -w '\n%{http_code}\n' -X POST "$URL" -H @"$h" -H 'content-type: application/json' \
  --data @supabase/functions/video-webhook/fixtures/stream-start.json
rm -f "$h"
```

The fixture's channel has no `stream_keys` row, so the outcome is `unknown_channel` and nothing changes.

## 3. EventBridge webhook (AWS)

Paste the same `VIDEO_WEBHOOK_SECRET` as in step 2 at the prompt, then run the script in the same
shell:

```bash
printf 'Webhook secret: '; read -rs VIDEO_WEBHOOK_SECRET; echo; export VIDEO_WEBHOOK_SECRET
```

```bash
AWS_PROFILE=gametime scripts/streaming-setup/create-eventbridge-webhook.sh
```

In us-west-2 it creates (or updates; safe to rerun):

- **Connection** `gametime-video-webhook`: API-key authorization, header
  `x-gametime-webhook-secret`, value `VIDEO_WEBHOOK_SECRET`. It should reach `AUTHORIZED`.
- **API destination** `gametime-video-webhook`: `POST
  https://ptswfeemhjkbmhgrjdqj.supabase.co/functions/v1/video-webhook`, at most 10 calls a second.
- **IAM role** `gametime-eventbridge-video-webhook`: trusted by `events.amazonaws.com` from this
  account only, allowed `events:InvokeApiDestination` on that destination only.
- **Rule** `gametime-ivs-stream-state` on the default bus, pattern
  [`ivs-stream-state-pattern.json`](../scripts/streaming-setup/ivs-stream-state-pattern.json)
  (`aws.ivs`, "IVS Stream State Change", Stream Start and Stream End), target the API destination
  with up to 10 retries within an hour.

**The spike's rule `gametime-d1-spike-stream-state`: don't reuse it.** It sends every IVS stream
state change to the log group `/aws/events/gametime-d1-spike` (7-day retention) so the spike can
record real payloads for `video-webhook`'s fixtures. Keep it until those are recorded (P3-VID-02's
"recorded payloads" item), then delete the rule, its log group and the logs resource policy
`gametime-d1-spike-events`. A separate production rule keeps the webhook working when the spike is
cleaned up, and `put-rule` on the spike's rule would replace its pattern. Two rules matching the same
IVS events cost nothing extra: AWS service events on the default bus are free; only the API
destination's calls are billed.

**Check:** stream to any channel from OBS for a minute (the D1 spike channel or your own Go Live),
then:

- CloudWatch → Metrics → Events → Rule `gametime-ivs-stream-state`: `Invocations` goes up,
  `FailedInvocations` stays 0.
- Supabase dashboard → Edge Functions → `video-webhook` → Logs: `start st-…` and `end st-…`
  lines with an outcome. A broadcast with no pending stream (OBS started before Go Live) logs an
  outcome but doesn't change any row; that's expected (PR #164).

If `FailedInvocations` rises: the connection isn't `AUTHORIZED`, the secret differs from the
Supabase one (the function answers 401), or the function isn't deployed (404).

## Local development

```bash
cp supabase/functions/.env.example supabase/functions/.env
```

Fill in `supabase/functions/.env` (git-ignored), then start the functions, which load it:

```bash
npx supabase functions serve
```

`VIDEO_WEBHOOK_SECRET` and `STREAM_HOUSEKEEPING_SECRET` can be any long random values locally. With the
IVS keys empty, the three functions above fail with "missing function secret". If you need real IVS
calls from a local function, use a key for the same least-privilege policy, never production's from
the password manager. Unit tests need none of these: `npm run
test:functions` injects fakes.

## Undo

- Rule: `aws events remove-targets --rule gametime-ivs-stream-state --ids video-webhook`, then
  `aws events delete-rule --name gametime-ivs-stream-state`.
- `aws events delete-api-destination --name gametime-video-webhook`, `aws events
  delete-connection --name gametime-video-webhook`, and the role (delete its inline policy first).
- IAM user: delete its access keys, detach the policy, delete the user and the policy.
- Supabase: `npx supabase secrets unset --project-ref ptswfeemhjkbmhgrjdqj <NAME>`.
