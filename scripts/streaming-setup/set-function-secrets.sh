#!/usr/bin/env bash
# P3-OPS-02 (#71), step 2 of 3. A PERSON with access to the hosted Supabase project runs this
# (Reece: he's in the GameTime org). Never run it from CI or an agent.
# Runbook: docs/streaming-setup.md.
#
# Sets the Edge Function secrets on the hosted project from your environment. The values are never
# printed or put on a command line: they go through a temporary file only you can read.
#
# Load the IVS key from step 1's file, paste each secret from the password manager at its prompt
# (bash or zsh; step 3 puts the same webhook secret in AWS), then run the script:
#   set -a; . ~/.gametime/ivs-function-key.env; set +a
#   printf 'Webhook secret: '; read -rs VIDEO_WEBHOOK_SECRET; echo; export VIDEO_WEBHOOK_SECRET
#   printf 'Housekeeping secret: '; read -rs STREAM_HOUSEKEEPING_SECRET; echo; export STREAM_HOUSEKEEPING_SECRET
#   scripts/streaming-setup/set-function-secrets.sh
set -euo pipefail

PROJECT_REF=ptswfeemhjkbmhgrjdqj

missing=0
for name in IVS_AWS_ACCESS_KEY_ID IVS_AWS_SECRET_ACCESS_KEY VIDEO_WEBHOOK_SECRET; do
  if [ -z "${!name:-}" ]; then
    echo "Missing $name in the environment."
    missing=1
  fi
done
[ "$missing" = 0 ] || exit 1
if [ "${#VIDEO_WEBHOOK_SECRET}" -lt 32 ]; then
  echo "VIDEO_WEBHOOK_SECRET is shorter than 32 characters. Make one with: openssl rand -hex 32"
  exit 1
fi

umask 077
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
{
  printf 'IVS_AWS_ACCESS_KEY_ID=%s\n' "$IVS_AWS_ACCESS_KEY_ID"
  printf 'IVS_AWS_SECRET_ACCESS_KEY=%s\n' "$IVS_AWS_SECRET_ACCESS_KEY"
  printf 'IVS_AWS_REGION=%s\n' "${IVS_AWS_REGION:-us-west-2}"
  printf 'VIDEO_WEBHOOK_SECRET=%s\n' "$VIDEO_WEBHOOK_SECRET"
  # stop-streams uses the same IVS key plus its own secret. Optional here, so another secret can be
  # rotated without it, but stop-streams doesn't start until it's set.
  if [ -n "${STREAM_HOUSEKEEPING_SECRET:-}" ]; then
    printf 'STREAM_HOUSEKEEPING_SECRET=%s\n' "$STREAM_HOUSEKEEPING_SECRET"
  fi
} > "$tmp"

npx supabase secrets set --project-ref "$PROJECT_REF" --env-file "$tmp" > /dev/null
echo "Set IVS_AWS_ACCESS_KEY_ID, IVS_AWS_SECRET_ACCESS_KEY, IVS_AWS_REGION, VIDEO_WEBHOOK_SECRET${STREAM_HOUSEKEEPING_SECRET:+ and STREAM_HOUSEKEEPING_SECRET} on $PROJECT_REF."
echo "Secrets on the project now (values show only as digests):"
npx supabase secrets list --project-ref "$PROJECT_REF"
