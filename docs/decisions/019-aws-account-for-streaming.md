# 019. AWS account for the streaming spike: `gametime-streaming`, us-west-2

- **Status:** Decided
- **Date:** Nov 30, 2026
- **Decided by:** Reece (project lead)

## Context
The streaming spike (decision [001](001-streaming-provider.md)) needs a provider account, and its
cost estimate favours Amazon IVS. The project lead's AWS organization already had a management
account, an account that administers IAM Identity Center ("gametime Identity Delegated Admin"),
and an unrelated project's account.

## Decision
- GameTime's AWS work runs in its own member account, **`gametime-streaming`**, created Nov 29,
  2026 in the organization. Nothing runs in the management account, which keeps billing and the
  organization only.
- People sign in through **IAM Identity Center** (administered from "gametime Identity Delegated
  Admin") with a permission set assigned on `gametime-streaming` only. Sudip has access as of
  Nov 30, 2026. Nobody uses root credentials or long-lived access keys.
- Region **us-west-2 (Oregon)** for IVS, the closest region offering it to the database in
  us-west-1. Check the IVS region list when creating the channel.
- A monthly **AWS Budgets** alert is set in the management account.

## Why
- Keeping work out of the management account is AWS's guidance: its permissions can't be limited
  by the organization's policies, and access to it is access to everything.
- One account for GameTime limits what a mistake or a leaked credential can reach, and keeps its
  costs separate from the other project's.
- Rejected: using the management account or the Identity Center account directly.

## Consequences
- The spike's IAM role for IVS start/end events (EventBridge → our webhook Edge Function) is
  created in `gametime-streaming`.
- Stream keys and any AWS credentials the Edge Functions need go in Supabase secrets, never in the
  repo or in `EXPO_PUBLIC_` variables (decision [006](006-stream-key-security.md)).
- Credits and billing stay with the organization's management account.
- The organization also holds an account for an unrelated project (Dec 4, 2026). GameTime people get
  access to `gametime-streaming` only, assigned to that account in Identity Center.
- Identity Center's multi-account permissions were enabled on Dec 4, 2026; Sudip has the
  `AdministratorAccess` permission set on `gametime-streaming` only.
- The organization's Root SCP `AdvancedModeRegionRestrictionSecurityControlPolicy` limits member
  accounts to us-east-1, us-east-2 and us-west-2, and in us-west-2 to a list of services. IVS,
  EventBridge and CloudWatch Logs were added to that list on Dec 6, 2026.
  Secrets Manager and CloudWatch (metrics) are not on it (refused on Dec 14, 2026); the IVS
  webhook needs both, see [docs/streaming-setup.md](../streaming-setup.md).
