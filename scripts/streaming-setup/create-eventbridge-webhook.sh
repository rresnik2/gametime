#!/usr/bin/env bash
# P3-OPS-02 (#71), step 3 of 3. A PERSON runs this, signed in to the `gametime-streaming` AWS
# account (decision 019). Never run it from CI or an agent. Runbook: docs/streaming-setup.md.
#
# Sends IVS "Stream State Change" events in us-west-2 to the hosted `video-webhook` Edge Function:
#   connection       gametime-video-webhook              API-key auth, header x-gametime-webhook-secret
#   API destination  gametime-video-webhook              POST .../functions/v1/video-webhook
#   IAM role         gametime-eventbridge-video-webhook  may invoke that destination only
#   rule             gametime-ivs-stream-state           ivs-stream-state-pattern.json -> the destination
# The secret comes from VIDEO_WEBHOOK_SECRET (the same value as the Supabase secret) and reaches AWS
# through a temporary file, never the command line or the screen. Safe to rerun.
#
# Paste the secret from the password manager at the prompt (bash or zsh), then run the script:
#   printf 'Webhook secret: '; read -rs VIDEO_WEBHOOK_SECRET; echo; export VIDEO_WEBHOOK_SECRET
#   AWS_PROFILE=gametime scripts/streaming-setup/create-eventbridge-webhook.sh
set -euo pipefail

export AWS_REGION=us-west-2
PROJECT_REF=ptswfeemhjkbmhgrjdqj
ENDPOINT="https://$PROJECT_REF.supabase.co/functions/v1/video-webhook"
NAME=gametime-video-webhook
ROLE_NAME=gametime-eventbridge-video-webhook
RULE_NAME=gametime-ivs-stream-state
HERE="$(cd "$(dirname "$0")" && pwd)"

if [ -z "${VIDEO_WEBHOOK_SECRET:-}" ]; then
  echo "Missing VIDEO_WEBHOOK_SECRET in the environment."
  exit 1
fi

account=$(aws sts get-caller-identity --query Account --output text)
echo "Signed in to account $account as $(aws sts get-caller-identity --query Arn --output text), region $AWS_REGION."
read -r -p "Is this the gametime-streaming account? Type yes to continue: " answer
[ "$answer" = yes ] || { echo "Stopped."; exit 1; }

umask 077
auth=$(mktemp)
trap 'rm -f "$auth"' EXIT
node -e '
  const fs = require("node:fs");
  if (!process.env.VIDEO_WEBHOOK_SECRET) { console.error("export VIDEO_WEBHOOK_SECRET first"); process.exit(1); }
  fs.writeFileSync(process.argv[1], JSON.stringify({
    AuthorizationType: "API_KEY",
    AuthParameters: { ApiKeyAuthParameters: {
      ApiKeyName: "x-gametime-webhook-secret",
      ApiKeyValue: process.env.VIDEO_WEBHOOK_SECRET,
    } },
  }));
' "$auth"

# 1. Connection. EventBridge stores the secret in Secrets Manager and adds the header to each call.
if aws events describe-connection --name "$NAME" > /dev/null 2>&1; then
  aws events update-connection --name "$NAME" --cli-input-json "file://$auth" > /dev/null
  echo "Updated connection $NAME (secret replaced)."
else
  aws events create-connection --name "$NAME" --description "GameTime video-webhook shared secret" \
    --cli-input-json "file://$auth" > /dev/null
  echo "Created connection $NAME."
fi
rm -f "$auth"
state=unknown
for _ in 1 2 3 4 5 6; do
  state=$(aws events describe-connection --name "$NAME" --query ConnectionState --output text)
  [ "$state" = AUTHORIZED ] && break
  sleep 5
done
echo "Connection state: $state (want AUTHORIZED)."
connection_arn=$(aws events describe-connection --name "$NAME" --query ConnectionArn --output text)

# 2. API destination.
destination_args=(--name "$NAME" --connection-arn "$connection_arn" --invocation-endpoint "$ENDPOINT"
  --http-method POST --invocation-rate-limit-per-second 10)
if aws events describe-api-destination --name "$NAME" > /dev/null 2>&1; then
  aws events update-api-destination "${destination_args[@]}" > /dev/null
  echo "Updated API destination $NAME -> $ENDPOINT."
else
  aws events create-api-destination "${destination_args[@]}" > /dev/null
  echo "Created API destination $NAME -> $ENDPOINT."
fi
destination_arn=$(aws events describe-api-destination --name "$NAME" --query ApiDestinationArn --output text)

# 3. The role EventBridge assumes to call the destination, and nothing else.
trust="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"events.amazonaws.com\"},\"Action\":\"sts:AssumeRole\",\"Condition\":{\"StringEquals\":{\"aws:SourceAccount\":\"$account\"}}}]}"
invoke="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"events:InvokeApiDestination\",\"Resource\":\"$destination_arn\"}]}"
if ! aws iam get-role --role-name "$ROLE_NAME" > /dev/null 2>&1; then
  aws iam create-role --role-name "$ROLE_NAME" --assume-role-policy-document "$trust" \
    --description "EventBridge to the GameTime video-webhook API destination" --tags Key=app,Value=gametime > /dev/null
  echo "Created role $ROLE_NAME."
fi
aws iam put-role-policy --role-name "$ROLE_NAME" --policy-name invoke-video-webhook --policy-document "$invoke"
role_arn=$(aws iam get-role --role-name "$ROLE_NAME" --query Role.Arn --output text)

# 4. Rule and target. A new IAM role can take a few seconds to be usable by EventBridge.
sleep 10
aws events put-rule --name "$RULE_NAME" --event-pattern "file://$HERE/ivs-stream-state-pattern.json" \
  --description "IVS stream start/end to the GameTime video-webhook (P3-OPS-02)" --state ENABLED > /dev/null
aws events put-targets --rule "$RULE_NAME" --targets \
  "Id=video-webhook,Arn=$destination_arn,RoleArn=$role_arn,RetryPolicy={MaximumRetryAttempts=10,MaximumEventAgeInSeconds=3600}" > /dev/null
echo "Rule $RULE_NAME sends IVS Stream Start and Stream End to $ENDPOINT."
aws events list-targets-by-rule --rule "$RULE_NAME" --query 'Targets[].{Id:Id,Arn:Arn}' --output table
