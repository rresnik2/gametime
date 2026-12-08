# 026. Email confirmation is back on

- **Status:** Decided
- **Date:** Dec 8, 2026
- **Decided by:** Reece (app owner). Replaces [024](024-no-email-confirmation.md), from earlier the same day

## Context
Decision 024 turned email confirmation off on the hosted project so a sign-up went straight in.
Reece reversed it the same day: he doesn't want bots creating accounts on the public site.

## Decision
Email confirmation is on for the hosted project (`[remotes.production.auth.email]
enable_confirmations = true` in `supabase/config.toml`). Local development keeps it off.

## Why
- Each account needs a working inbox, which slows scripted sign-ups.
- Sign-up already handles it: no session comes back, so it shows "Check your email"; logging in
  before confirming says "Confirm your email first"; the link lands on the Site URL
  (https://gametime-gold.vercel.app), where the web app picks up the session from the URL.

## Consequences
- **Supabase's built-in email sender only delivers to the Supabase organization's team members'
  addresses and is heavily rate-limited (about 2 emails an hour).** Until the hosted project has a
  custom SMTP provider, other people can't finish signing up. Setting one up (a provider account,
  its credentials in the Supabase dashboard, never in the repo) is a follow-up for Reece.
- Confirmation only slows bots. Supabase Auth's CAPTCHA (Cloudflare Turnstile or hCaptcha) is the
  real block, and would need the widget on the sign-up and log-in forms: a possible follow-up.
- On native, the link opens the website, not the app; the user then logs in in the app.
