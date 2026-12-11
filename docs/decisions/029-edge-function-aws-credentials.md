# 029. AWS credentials for the Edge Functions: one least-privilege IAM user

- **Status:** Proposed (Sudip, Dec 9, 2026); decided when Reece approves the P3-OPS-02 PR (#71)
- **Date:** Dec 9, 2026
- **Decided by:** Sudip (owner of the streaming backend, decision 015); Reece approves

## Context
`create-live-stream` calls IVS with SigV4 from inside a Supabase Edge Function (P3-VID-01). Those
functions run on Supabase's infrastructure, not in AWS, so they can't assume an IAM role the way a
Lambda can, and Supabase doesn't offer a web identity AWS could trust. Decision 019 says nobody uses
long-lived access keys; that was about people signing in.

## Decision
- The functions use the access key of one IAM user, **`gametime-edge-functions`**, in
  `gametime-streaming`, with no console password and a single managed policy,
  `gametime-edge-functions-ivs` (`scripts/streaming-setup/ivs-function-policy.json`).
- The policy allows only the IVS calls in `supabase/functions/_shared/ivs.ts`, on channels and
  stream keys in us-west-2 of that account. A new call in `ivs.ts` means a new action in the JSON in
  the same PR.
- The key lives only in Supabase function secrets (`IVS_AWS_ACCESS_KEY_ID`,
  `IVS_AWS_SECRET_ACCESS_KEY`) and the password manager of whoever made it. People keep signing in
  through Identity Center (decision 019).
- EventBridge reaches `video-webhook` through an API destination whose connection sends a shared
  secret header; it uses its own role, `gametime-eventbridge-video-webhook`, limited to that
  destination. Runbook: `docs/streaming-setup.md`.

## Why
- An access key is the only credential an Edge Function can hold for AWS today. IAM Roles
  Anywhere would need a certificate authority and the signing helper, which Edge Functions can't
  run.
- Limiting the key to seven IVS actions in one region means a leaked key can make or remove
  channels and keys, but can't read billing, touch IAM or reach other services or the other
  project's account.
- Rejected: an AWS Lambda in front of IVS that the functions call (another service to deploy and
  secure, for the same shared-secret problem); a key for an admin user (far too much reach).

## Consequences
- Rotate the key with `ROTATE=1 scripts/streaming-setup/create-iam-user.sh`, update the Supabase
  secrets, then delete the old key. Rotate at once if it may have leaked, and delete the user when
  the class project ends.
- Decision 019's "no long-lived access keys" holds for people; this record is the one exception.
