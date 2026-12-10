# 024. No email confirmation at sign-up

- **Status:** Superseded by [026](026-email-confirmation-on.md) (Dec 8, 2026)
- **Date:** Dec 8, 2026
- **Decided by:** Reece (app owner)

## Context
The wireframes' sign-up flow assumes a new account is signed in at once. The hosted Supabase
project had `enable_confirmations = true` (`[remotes.production.auth.email]` in
`supabase/config.toml`), so a real sign-up got "Check your email" and had to click a link before
it could use the app. Local development already had it off. Sign-up handles both.

## Decision
Email confirmation is off on the hosted project, as it is locally: sign-up returns a session and
the user goes straight in.

## Why
- It matches the wireframes and the demo: a classmate can sign up and watch in one go, with no
  trip to their inbox and no dependence on Supabase's rate-limited default email sender.
- The app has no feature yet that needs a verified address (no password reset, no email
  notifications).

## Consequences
- Anyone can sign up with an address they don't own. Acceptable for a class project; revisit
  before strangers use the app, and before "Forgot password?" is built (it needs a real address).
- Accounts that signed up on the hosted project while confirmation was on and never clicked the
  link may still be unconfirmed; confirm or delete them in the Supabase dashboard if one can't
  sign in.
- The "Check your email" path in sign-up and the first-sign-in favorites migration in
  `AuthProvider` stay, so turning confirmation back on needs only the config change.
