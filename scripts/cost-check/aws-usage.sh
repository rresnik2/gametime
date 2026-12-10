#!/usr/bin/env bash
# P4-OPS-04 (#88): IVS usage and cost to date, read-only. A PERSON runs this, signed in to the
# `gametime-streaming` AWS account (decision 019). It creates and changes nothing.
# Runbook and the report template: docs/cost-usage-check.md.
#
#   AWS_PROFILE=gametime scripts/cost-check/aws-usage.sh [START] [END]
#   START defaults to 2026-11-29 (the account's creation), END to tomorrow (exclusive), UTC dates.
#
# Two sources:
#   - CloudWatch AWS/IVS LiveInputTime and LiveDeliveredTime (account-level, seconds): the hours
#     IVS bills on. Free to read.
#   - Cost Explorer: what AWS actually charged for IVS, by usage type, after the free tier and
#     before credits. Each Cost Explorer API request costs $0.01; this script makes 2 or 3.
#     If it's refused, the management account hasn't given member accounts Cost Explorer access:
#     skip it (SKIP_CE=1) and read Billing → Bills in the console instead.
set -euo pipefail

export AWS_REGION=us-west-2
START="${1:-2026-11-29}"
END="${2:-$(date -u -d tomorrow +%F 2>/dev/null || date -u -v+1d +%F)}"

echo "Account $(aws sts get-caller-identity --query Account --output text), $START to $END (UTC, end exclusive)"
echo

hours() { # metric name -> total hours in the range, from daily sums
  aws cloudwatch get-metric-statistics --namespace AWS/IVS --metric-name "$1" \
    --start-time "${START}T00:00:00Z" --end-time "${END}T00:00:00Z" --period 86400 --statistics Sum \
    --query 'sum(Datapoints[].Sum)' --output text | awk '{ printf "%.2f", ($1 == "None" ? 0 : $1) / 3600 }'
}

echo "== IVS usage (CloudWatch, account-level)"
echo "Broadcast (input) hours:    $(hours LiveInputTime)"
echo "Viewer (delivered) hours:   $(hours LiveDeliveredTime)"
echo "Per day:"
aws cloudwatch get-metric-statistics --namespace AWS/IVS --metric-name LiveInputTime \
  --start-time "${START}T00:00:00Z" --end-time "${END}T00:00:00Z" --period 86400 --statistics Sum \
  --query 'sort_by(Datapoints, &Timestamp)[].[Timestamp, Sum]' --output text |
  awk '{ printf "  %s input %.2f h\n", substr($1, 1, 10), $2 / 3600 }'
echo

if [ "${SKIP_CE:-}" = 1 ]; then
  echo "== Cost Explorer skipped (SKIP_CE=1)"
  exit 0
fi

echo "== IVS cost (Cost Explorer, unblended, USD)"
service=$(aws ce get-dimension-values --time-period "Start=$START,End=$END" --dimension SERVICE \
  --search-string "Interactive Video" --query 'DimensionValues[0].Value' --output text)
if [ -z "$service" ] || [ "$service" = None ]; then
  echo "No IVS charges in this range (no SERVICE value matching \"Interactive Video\")."
  exit 0
fi
echo "Service: $service"
filter="{\"Dimensions\":{\"Key\":\"SERVICE\",\"Values\":[\"$service\"]}}"
aws ce get-cost-and-usage --time-period "Start=$START,End=$END" --granularity MONTHLY \
  --metrics UnblendedCost UsageQuantity --filter "$filter" --group-by Type=DIMENSION,Key=USAGE_TYPE \
  --query 'ResultsByTime[].Groups[].[Keys[0], Metrics.UsageQuantity.Amount, Metrics.UsageQuantity.Unit, Metrics.UnblendedCost.Amount]' \
  --output text | awk '{ printf "  %-45s %10.2f %-6s $%.2f\n", $1, $2, $3, $4; total += $4 } END { printf "  Total: $%.2f\n", total }'
echo
echo "Credits applied, if any, show in Billing → Bills (Credits) in the management account."
