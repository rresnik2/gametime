#!/usr/bin/env bash
# P4-OPS-04 (#88): Supabase usage for the hosted project, read-only. A PERSON in the GameTime
# Supabase org runs this (Reece). It creates and changes nothing.
# Runbook and the report template: docs/cost-usage-check.md.
#
#   export SUPABASE_ACCESS_TOKEN=...   # a personal access token (Account → Access Tokens);
#                                      # from your password manager, never pasted in chat
#   scripts/cost-check/supabase-usage.sh
#
# The Management API gives request counts; the plan's quotas (database size, egress, Edge Function
# invocations, Realtime) are on the dashboard: Organization → Usage. The database's own size comes
# from the SQL in the runbook.
set -euo pipefail

PROJECT_REF=ptswfeemhjkbmhgrjdqj
API=https://api.supabase.com/v1

if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo "Export SUPABASE_ACCESS_TOKEN first (see the header of this script)."
  exit 1
fi

umask 077
hdr=$(mktemp)
trap 'rm -f "$hdr"' EXIT
printf 'Authorization: Bearer %s\n' "$SUPABASE_ACCESS_TOKEN" > "$hdr" # keeps the token off the command line

get() { curl -fsS -H @"$hdr" "$API$1"; }

echo "== Project"
get "/projects/$PROJECT_REF" | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const p = JSON.parse(s);
    console.log(`${p.name} (${p.id}), region ${p.region}, status ${p.status}, org ${p.organization_id}`);
  });'

echo
echo "== API requests, last 7 days (REST, Auth, Storage, Realtime)"
get "/projects/$PROJECT_REF/analytics/endpoints/usage.api-counts?interval=7day" | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const rows = JSON.parse(s).result ?? [];
    const keys = ["total_rest_requests", "total_auth_requests", "total_storage_requests", "total_realtime_requests"];
    const total = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const r of rows) for (const k of keys) total[k] += Number(r[k] ?? 0);
    for (const k of keys) console.log(`  ${k.replace("total_", "").padEnd(20)} ${total[k]}`);
    if (!rows.length) console.log("  (no rows: the endpoint may have changed; read Project → Reports → API instead)");
  });'

echo
echo "Next: Organization → Usage on the dashboard for the plan quotas, and the SQL in"
echo "docs/cost-usage-check.md for the database size. Fill both into the report template."
