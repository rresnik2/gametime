# 034. How the built-in chat filter matches

- **Status:** Decided (proposed by Sudip; accepted by Reece in the review of #201, Dec 22, 2026)
- **Date:** Dec 13, 2026
- **Decided by:** Sudip, while building #54 (Reece's ticket)

## Context
Decision 023 kept chat filters to two switches per streamer, the built-in word list and "hide
links", enforced in the database, with the sender seeing "Not sent". The ticket (P3-DATA-02, #54)
and the hi-fi mockup (P6, #35) leave open what the list holds, how it matches, what counts as a
link, what the switches default to and whether the streamer's own messages are filtered.

## Decision
- **Defaults** follow the mockup: built-in list on, links allowed. A streamer with no
  `chat_filters` row gets the defaults; deleting the row resets them.
- **The list** is a short one in `private.chat_filter_terms`: slurs, the harshest insults and
  telling someone to hurt themselves (34 terms). Clients can't read it. New terms go in a new
  migration.
- **Matching** is on whole words, ignoring case, after undoing common swaps (0→o, 1→i, 3→e, 4→a,
  5→s, 7→t, @→a, $→s) and turning other punctuation into spaces. Each letter in a term matches
  one or more times (retaaard), a trailing "s" is allowed, and words in a phrase can be split by
  any spaces or punctuation. So "Scunthorpe", "therapist" and "retardant" pass.
- **A link** is a scheme (`http://`, `https://`), `www.`, or a name ending in one of about 30
  common top-level domains (`discord.gg/abc`, `example.com`). "e.g." and "gg.wp" pass.
- **Everyone is filtered,** the streamer included: the switches describe the chat, not the
  viewers.
- **The sender sees one message** for both switches, "Not sent: blocked by the streamer's chat
  filters" (the mockup's copy), so it doesn't say which word was caught.

## Why
- Whole words with letter runs catch the common dodges without the Scunthorpe problem, and need
  no extension or external service.
- A private list can't be paged through to find what gets past it.
- One message keeps the list private and matches the mockup.
- Rejected: matching inside words (blocks too much ordinary chat); squeezing repeated letters
  to one (turns "Niger" into a slur match); a third-party moderation API (cost, latency, and
  chat text leaving Supabase).

## Consequences
- Spaced-out letters ("r e t a r d") and look-alike Unicode characters get through. The report
  and block tools (P3-APP-11) and the moderation runbook (P3-DATA-04) cover what the list misses.
- A link with an uncommon top-level domain gets through; add it to `private.chat_text_has_link`
  in a new migration if it shows up.
- The streamer's settings screen is P3-APP-13 (#51); it upserts `chat_filters`.
