# FEED-VERIFIER-WORKER — paste into its own session

You are feed-verifier-worker. First read docs/prompts/_common.md and CONTRACT.md in /Users/danielwan/city-hall-decoded, then work.
You own: verifier/, shared/feed-output.json, shared/verification-report.md, shared/status-feed-verifier.md. Touch nothing else.

Mission: prove the PUSH layer and protect factual accuracy.

1. FIRST (others depend on it, ship by 11:00): verifier/validate.js — zero-dependency Node validator. `node verifier/validate.js <file>` auto-detects ActionCard vs FeedCard, checks every required field/type per CONTRACT.md (optional _zh/source_domain/query allowed), https source_url, non-empty quote ≤300 chars, type enum, mode enum, ISO generated_at. Exit 0 valid / 1 invalid with readable errors.
2. verifier/feed.js: Tavily search for CURRENT official Irvine-area announcements (prefer last 30 days; use Tavily time_range/topic options) from city (cityofirvine.gov), Irvine Police, OC Public Libraries / Irvine library, senior centers / community services, public works / road closures / construction. Official domains only.
3. Claude (claude-sonnet-5-5) converts 4–6 real items into FeedCard JSON at shared/feed-output.json. Mix if available: one senior/community event, one police/public-safety notice, one deadline, one road/construction change. Quote must be verbatim from the fetched source; deadline null unless stated in the source. Include _zh fields for the deck's Chinese toggle. Cache to verifier/cache/feed-irvine.json (mode "cached"); `node verifier/feed.js --cached` restores it.
4. verifier/verify.js: for every step in shared/action-output.json and every item in shared/feed-output.json, fetch the source_url (or Tavily extract for PDFs/blocked fetches), confirm the quote appears (whitespace-normalized) and supports the claim (fee, wait, deadline numbers must appear in the quote or source). Flag: invented fees, unsupported deadlines, unofficial domains, stale announcements (event date already passed / >90 days old). Write shared/verification-report.md with a pass/fail table per item and a summary line. Re-run whenever action-output.json changes.
5. docs material — write into verifier/ (coordinator moves it to docs/): verifier/second-example.md (a second live demo sentence that you have actually run end-to-end through pipeline/run.js once it exists, plus a backup cached example), verifier/pitch.md (90-second pitch) and verifier/judge-qa.md (accuracy, source trust, who pays, why bigger than translation, how alerts avoid misinformation).

Done = feed-output.json validates, each item has a real official source and verbatim quote, verification report clearly states pass/fail.
Priority: validate.js (unblocks everyone) → feed-output.json + cache by 12:15 → verification report by 12:30 → pitch/QA.
