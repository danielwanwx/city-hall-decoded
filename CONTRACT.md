# CONTRACT.md — FROZEN (coordinator-owned)

Version: 1.0 · frozen 2026-12-12 10:35 PT · Only the coordinator edits this file.

## ActionCard JSON  → `shared/action-output.json` (written only by pipeline-worker)
```json
{
  "goal": "string",
  "city": "string",
  "summary_plain": "string",
  "total_cost_usd": "number or null",
  "total_time": "string",
  "steps": [
    {
      "title": "string",
      "agency": "string",
      "where": "string",
      "bring": ["string"],
      "fee_usd": "number or null",
      "wait": "string",
      "action_label": "string",
      "source_url": "string",
      "quote": "short exact supporting quote"
    }
  ],
  "verified_steps": "number",
  "generated_at": "ISO timestamp",
  "mode": "live or cached"
}
```

## FeedCard JSON  → `shared/feed-output.json` (written only by feed-verifier-worker)
```json
{
  "items": [
    {
      "type": "event | alert | deadline | road",
      "title_plain": "string",
      "what": "string",
      "when": "string",
      "where": "string",
      "why_it_matters": "string",
      "action_label": "string",
      "deadline": "string or null",
      "source_url": "string",
      "quote": "short exact supporting quote"
    }
  ],
  "city": "string",
  "generated_at": "ISO timestamp",
  "mode": "live or cached"
}
```

## Rules
- No worker may rename or remove contract fields. New fields only via the coordinator, in this file.
- Unknown fee → `null`. Unknown wait → `"Check official source"`. Never invent.
- `total_cost_usd` = sum of known `fee_usd`; `null` if no fee is known. If some fees are unknown, `summary_plain` must say "plus fees not listed".
- Every step / feed item needs `source_url` (full https URL) and `quote` (verbatim substring of the retrieved source text, ≤ 300 chars).
- `verified_steps` = number of steps whose quote was found verbatim in retrieved source text. Steps that fail that check are dropped, not shipped.
- Official domains only: city, county, state, police, library, school district, health department (`*.gov`, `*.ca.gov`, `*.ca.us`, `ocgov.com`, `ochealthinfo.com`, `ocpl.org`, etc.). No lookalikes, content farms, Yelp, blogs, news aggregators.
- `cityofirvine.org` is stale → blocked; use `cityofirvine.gov`.
- Every successful live result is also cached (see below). `mode` = `"cached"` whenever the file came from cache.

## Coordinator-approved OPTIONAL extensions (consumers must tolerate absence)
- Chinese toggle: any string field `X` may have a sibling `X_zh` (e.g. `goal_zh`, `summary_plain_zh`, step `title_zh`, `where_zh`, `wait_zh`, `action_label_zh`, `bring_zh` (array), feed `title_plain_zh`, `what_zh`, `why_it_matters_zh`, `action_label_zh`). Deck falls back to English.
- `source_domain` (string) on steps and feed items — hostname for the agency stamp.
- `query` (string) on ActionCard — the resident's original sentence.

## Cache locations
- `pipeline/cache/<slug>.json` (e.g. `irvine-food-truck.json`), each a full valid ActionCard with `mode: "cached"`.
- `verifier/cache/feed-irvine.json` — full valid FeedCard.
- `deck/sample-data.js` — built-in sample data so the deck runs with zero files.

## Validation
- `node verifier/validate.js shared/action-output.json` and `node verifier/validate.js shared/feed-output.json` (owned by feed-verifier-worker; zero dependencies; exit 0 = valid). pipeline-worker keeps its own in-code validator too.

## Ownership
| Owner | Files |
|---|---|
| coordinator | CONTRACT.md, README.md, docs/, integration, demo script |
| pipeline-worker | pipeline/, shared/action-output.json, shared/status-pipeline.md |
| deck-worker | deck/, shared/status-deck.md |
| feed-verifier-worker | verifier/, shared/feed-output.json, shared/verification-report.md, shared/status-feed-verifier.md |

Root-level legacy files (`pipeline.js`, `output*.json`, `docs.json`) are read-only reference. Do not delete them.
