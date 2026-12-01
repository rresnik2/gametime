# 004. Watching without an account

- **Status:** Decided
- **Date:** Nov 15, 2026 (opened); Nov 30, 2026 (decided)
- **Decided by:** Reece (project lead)

## Context
The product plan's first-open flow lands viewers in a live stream with sign-up optional until
they chat or follow, but onboarding also collects favorite games.

## Options
1. **Supabase anonymous sign-in:** every viewer gets a session; favorites are stored in the
   database and carry over when they create an account.
2. **Local storage:** keep favorite games on the device and copy them to the profile on sign-up.

## Decision
**Local storage.** Signed-out viewers' favorite games stay on the device (AsyncStorage on native,
local storage on web) and are copied into `favorite_games` when they sign up. Anonymous sign-ins
stay **off** (`enable_anonymous_sign_ins = false` in `supabase/config.toml`).

## Why
- Signed-out viewers can already read streams, profiles and chat (RLS), so watching needs no
  session.
- No schema, RLS or auth-config change, and no anonymous users in the database to protect with a
  CAPTCHA or clean up later.
- Rejected: anonymous sign-in, which would keep favorites across reinstalls but adds a user row per
  visitor and new RLS cases for the age gate (decision 005) and the game's raids (decision 010).

## Consequences
- P2-DATA-01 (#18) is a small favorites store with `migrateToProfile()` called after sign-up;
  onboarding (#11) and the signed-out prompts (#52) build on it. Their `blocked:D4` label is off.
- The feed ranking for signed-out viewers needs their favorite games passed in, since the database
  doesn't have them (P2-DATA-02, #19).
- Favorites picked before sign-up don't follow the viewer to another device until they sign up.
