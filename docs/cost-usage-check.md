# Cost and usage check (P4-OPS-04, #88)

- **Status:** runbook and template, not run yet (Dec 9, 2026). IVS hasn't streamed anything: the
  `gametime-streaming` account is still pending AWS verification.
- **Who runs it:** people. The AWS part needs access to `gametime-streaming` (Sudip or Reece);
  AWS Budgets in the management account and everything in Supabase need Reece. Nothing here is
  run from CI or by an agent.
- **When:** once IVS has real usage, then weekly through demo day, and once more after it. Copy
  the [report template](#report-template) into a comment on #88 (or a dated section below) each time.

## The budget (decision 001)

[Decision 001](decisions/001-streaming-provider.md) costed IVS Basic for the quarter (list prices
checked Nov 17, 2026):

| | Assumed | Price | Cost |
|---|---|---|---|
| Broadcast (input) | ~125 h: 4 streamers × 3 h a week × 10 weeks, plus a 5-hour demo day | $0.20/h (Basic) | ~$25 |
| Delivery (viewer-hours) | ~750 h: about 5 viewers per testing hour, 50 on demo day | $0.036/h SD, $0.072/h HD | ~$27–54 |
| Free tier (first 12 months) | 5 h input and 100 h SD output a month | | − |
| **Quarter** | | | **~$40 at 480p, ~$75 at 720p after the free tier; likely $0 with AWS credits** |

The stream caps (P3-VID-03, #61) are planned at 720p (`docs/obs-setup.md`), so the **$75 line is the budget** for this check.
Re-check the prices on the IVS pricing page when you run it and note any change in the report.

Supabase: the hosted project must stay inside its plan (quotas on the dashboard), with no
overage charges.

## 1. IVS usage and cost (AWS, read-only)

```bash
aws sso login --profile gametime
AWS_PROFILE=gametime scripts/cost-check/aws-usage.sh              # from 2026-11-29 to today
AWS_PROFILE=gametime scripts/cost-check/aws-usage.sh 2026-12-01 2027-01-01   # one month
```

- **CloudWatch** (`AWS/IVS`, account-level `LiveInputTime` and `LiveDeliveredTime`, in seconds):
  broadcast hours and viewer-hours, the two things IVS bills, plus broadcast hours per day.
  Free to read. Metrics keep 1-hour points for 455 days, so the whole quarter is there.
- **Cost Explorer**: what was charged for IVS by usage type, before credits. Each request costs
  $0.01 (the script makes 2–3). If it's refused, member accounts don't have Cost Explorer access:
  rerun with `SKIP_CE=1` and read Billing → Bills in the management account (Reece), which also
  shows credits.
- The fallback loop (P4-VID-01, #79) is part of these numbers; its own hours are in its log.

## 2. Supabase usage (Reece)

```bash
export SUPABASE_ACCESS_TOKEN=...      # personal access token, from your password manager
scripts/cost-check/supabase-usage.sh
```

It prints the project and 7 days of API request counts (REST, Auth, Storage, Realtime) from the
Management API. Then:

- Dashboard → **Organization → Usage**: database size, egress, Edge Function invocations, Realtime
  messages and peak connections, monthly active users, each against the plan's quota.
- Dashboard → **SQL editor** (read-only queries):

  ```sql
  select pg_size_pretty(pg_database_size(current_database())) as database_size;
  select count(*) filter (where status = 'live') as live_now,
         count(*) as streams_total,
         round(sum(extract(epoch from (coalesce(ended_at, now()) - started_at))) / 3600, 1) as stream_hours
  from public.streams where started_at is not null;
  ```

  `stream_hours` should roughly match IVS's broadcast hours; a large gap means streams that never
  ended in our database (P3-DATA-01) or broadcasts with no stream row (OBS started before Go Live).

## 3. Projection through demo day

Demo day is in Phase 4 (weeks 9–10); fill in its date from the plan when it's set.

```
days_left        = demo_day - today
input_rate       = broadcast hours over the last 7 days / 7         (h per day)
delivery_rate    = viewer-hours over the last 7 days / 7
projected_input  = input_to_date + days_left × input_rate + demo_day_input (5 h, plus the loop's hours)
projected_views  = views_to_date + days_left × delivery_rate + demo_day_views (50 viewers × 5 h = 250 h)
projected_cost   = 0.20 × projected_input + 0.072 × projected_views − free tier, before credits
```

Use HD ($0.072) for delivery: the caps are 720p and Basic channels don't transcode. If the
projection passes the $75 budget, or 80% of the monthly AWS Budget below, say so on #88 and cut
first: the fallback loop's hours, then testing streams' length.

## 4. Alerts and caps

Nothing here has been created by this PR. The commands are for the person named.

### AWS Budgets (Reece, management account)

Decision 019 says a monthly AWS Budgets alert is already set in the management account. Check it
covers GameTime:

```bash
aws budgets describe-budgets --account-id <management account id> \
  --query 'Budgets[].{Name:BudgetName,Limit:BudgetLimit.Amount,Filters:CostFilters}'
```

If no budget is limited to `gametime-streaming`, add one (the organization's other project would
otherwise hide GameTime's spend). Templates are in `scripts/cost-check/`: a $25-a-month cost budget
for the linked account (about a third of the quarter's $75, so a full month of testing trips it
early), with email alerts at 50% and 80% of actual spend and 100% of forecast. Credits are left
out so the alerts see real usage even while credits cover it.

```bash
# Replace GAMETIME_STREAMING_ACCOUNT_ID in budget.json and TEAM_EMAIL in budget-notifications.json
# first (in a copy outside the repo: account ids and emails don't go in the repo).
aws budgets create-budget --account-id <management account id> \
  --budget file://budget.json --notifications-with-subscribers file://budget-notifications.json
```

Or in the console: Billing and Cost Management → Budgets → Create budget → Customize → Cost
budget, monthly, $25, scope "Linked account = gametime-streaming", the same three alerts.

### IVS caps (Sudip or Reece, `gametime-streaming`)

- The stream caps (720p input, maximum length) are P3-VID-03's (#61); this check only confirms
  they hold: the longest stream in the SQL above stays under the cap, and the per-day input in step
  1 has no day far above the team's schedule.
- Service quotas, read-only: `aws service-quotas list-service-quotas --service-code ivs --region
  us-west-2 --query 'Quotas[].[QuotaName,Value]' --output table`. Note the concurrent streams and
  concurrent views limits in the report; demo day needs more than 50 concurrent views.

### Supabase (Reece)

- Organization → Billing: note the plan. On a paid plan, keep **Spend Cap** on so usage can't
  bill beyond the plan; on the free plan there are no overage charges, but the project is
  restricted once it passes a quota, so watch the Usage page.
- Usage emails go to the org's owners by default; check the owner's address is one Reece reads.

## Report template

Copy into a comment on #88 and fill in. Use absolute dates.

```markdown
### Cost and usage check, <date>

Range: 2026-11-29 → <date>. Prices checked on the IVS pricing page <date>: input $__/h, HD $__/h (changed? y/n)

| IVS | To date | Last 7 days | Projected to demo day (<date>) | Budget (decision 001) |
|---|---|---|---|---|
| Broadcast hours | | | | ~125 h |
| Viewer-hours | | | | ~750 h |
| Charged before credits (Cost Explorer) | $ | $ | $ | $75 |
| Credits applied (Billing) | $ | | | |

Longest stream: __ h (cap: __). Busiest day: __ h input on <date>.
IVS quotas: concurrent streams __, concurrent views __.

| Supabase (plan: __) | Used | Quota | % |
|---|---|---|---|
| Database size | | | |
| Egress | | | |
| Edge Function invocations | | | |
| Realtime peak connections | | | |
| Realtime messages | | | |
| Monthly active users | | | |

API requests, last 7 days: REST __, Auth __, Storage __, Realtime __.
Stream hours in `streams` vs IVS broadcast hours: __ vs __.

Alerts: AWS budget `<name>` covers gametime-streaming at $__ (50/80% actual, 100% forecast): y/n.
Supabase spend cap on (paid plans): y/n.

On track: y/n. If not, what we cut: __
```
