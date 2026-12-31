#!/usr/bin/env bash
# P3-OPS-02 (#71), step 1 of 3. A PERSON runs this, signed in to the `gametime-streaming` AWS
# account (decision 019). Never run it from CI or an agent. Runbook: docs/streaming-setup.md.
#
# Creates (or updates) the IAM user the Edge Functions use to call IVS, with only the actions in
# supabase/functions/_shared/ivs.ts (ivs-function-policy.json), and gives it one access key.
# The key is written to a file only you can read; nothing secret is printed.
#
#   AWS_PROFILE=gametime scripts/streaming-setup/create-iam-user.sh
set -euo pipefail

USER_NAME=gametime-edge-functions
POLICY_NAME=gametime-edge-functions-ivs
KEY_FILE="${KEY_FILE:-$HOME/.gametime/ivs-function-key.env}"
HERE="$(cd "$(dirname "$0")" && pwd)"

account=$(aws sts get-caller-identity --query Account --output text)
echo "Signed in to account $account as $(aws sts get-caller-identity --query Arn --output text)."
read -r -p "Is this the gametime-streaming account? Type yes to continue: " answer
[ "$answer" = yes ] || { echo "Stopped."; exit 1; }

policy_doc=$(sed "s/ACCOUNT_ID/$account/g" "$HERE/ivs-function-policy.json")
policy_arn="arn:aws:iam::$account:policy/$POLICY_NAME"

if aws iam get-policy --policy-arn "$policy_arn" >/dev/null 2>&1; then
  # IAM keeps at most 5 versions: drop the oldest non-default one first.
  count=$(aws iam list-policy-versions --policy-arn "$policy_arn" --query 'length(Versions)' --output text)
  if [ "$count" -ge 5 ]; then
    oldest=$(aws iam list-policy-versions --policy-arn "$policy_arn" \
      --query 'Versions[?IsDefaultVersion==`false`] | sort_by(@, &CreateDate)[0].VersionId' --output text)
    aws iam delete-policy-version --policy-arn "$policy_arn" --version-id "$oldest"
  fi
  aws iam create-policy-version --policy-arn "$policy_arn" --policy-document "$policy_doc" --set-as-default >/dev/null
  echo "Updated policy $POLICY_NAME."
else
  aws iam create-policy --policy-name "$POLICY_NAME" --policy-document "$policy_doc" \
    --description "GameTime Edge Functions: the IVS calls in supabase/functions/_shared/ivs.ts, us-west-2" >/dev/null
  echo "Created policy $POLICY_NAME."
fi

if aws iam get-user --user-name "$USER_NAME" >/dev/null 2>&1; then
  echo "User $USER_NAME exists."
else
  aws iam create-user --user-name "$USER_NAME" --tags Key=app,Value=gametime >/dev/null
  echo "Created user $USER_NAME (no console password)."
fi
aws iam attach-user-policy --user-name "$USER_NAME" --policy-arn "$policy_arn"

keys=$(aws iam list-access-keys --user-name "$USER_NAME" --query 'length(AccessKeyMetadata)' --output text)
if [ "$keys" -ge 1 ] && [ "${ROTATE:-}" != 1 ]; then
  echo "$USER_NAME already has $keys access key(s), so no new one was made. To rotate: rerun with"
  echo "ROTATE=1, set the new key in Supabase (step 2), then delete the old key:"
  echo "  aws iam delete-access-key --user-name $USER_NAME --access-key-id <old key id>"
  exit 0
fi
if [ "$keys" -ge 2 ]; then
  echo "IAM allows 2 keys per user: delete the old one first."
  exit 1
fi

mkdir -p "$(dirname "$KEY_FILE")"
umask 077
aws iam create-access-key --user-name "$USER_NAME" \
  --query '[AccessKey.AccessKeyId, AccessKey.SecretAccessKey]' --output text |
  awk '{ printf "IVS_AWS_ACCESS_KEY_ID=%s\nIVS_AWS_SECRET_ACCESS_KEY=%s\n", $1, $2 }' > "$KEY_FILE"
echo "Wrote the new access key to $KEY_FILE (readable by you only)."
echo "Next: save it in your password manager, share it with whoever runs set-function-secrets.sh"
echo "through the password manager (never chat or email), then delete $KEY_FILE."
