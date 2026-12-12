# City Hall Decoded

**Government, translated. A caseworker in every resident's pocket.**

A resident (or their family) types one sentence, like *"Help my 78-year-old mother get a disabled parking placard in California"*. City Hall Decoded searches **official** city, county and state government websites live and gives back an ordered checklist. Each step says which agency, where to go, what to bring, the fee and the wait. Every step also carries a **verbatim quote and a link to the government page it came from**. The app translates and explains official sources. It does not invent fees, deadlines or requirements: if a source doesn't state a fee, the step says the fee isn't listed. English and Simplified Chinese.

There are two flows:
- **PULL (core):** sentence → ActionCard → animated deck.
- **PUSH (secondary):** official city announcements → plain-language feed cards (events, alerts, deadlines, road work).

**Demo:** the deck opens on the **disabled-parking-placard** example (hero; 6 verified CA DMV steps). **Food truck in Irvine** is the backup example (press `B`; 7 verified steps across city, county, fire and state, $858.37 plus fees not listed).

Live demo steps, timings and fallbacks: **[docs/demo-runbook.md](docs/demo-runbook.md)**.

---

## Quick start

Requires Node 20+.

```bash
npm install
cp .env.example .env        # fill ANTHROPIC_API_KEY, TAVILY_API_KEY (ELEVENLABS_API_KEY optional: narration)

node pipeline/run.js "Help my 78-year-old mother get a disabled parking placard in California"   # live, ~20–40 s
node pipeline/run.js "I want to open a food truck in Irvine"     # live, ~20–40 s → shared/action-output.json
node verifier/feed.js                                             # live city feed → shared/feed-output.json
node deck/serve.js                                                # open http://localhost:5173/deck/
```

Offline / no keys:
```bash
node pipeline/run.js --cached ca-disabled-parking-placard   # hero; also: irvine-food-truck, tustin-backyard-chickens, irvine-home-bakery, costa-mesa-build-an-adu
node verifier/feed.js --cached
node deck/serve.js                                  # the deck also runs with zero files (built-in SAMPLE data)
```

Validate what will be shown (zero dependencies, exit 0 = valid):
```bash
node pipeline/validate.js shared/action-output.json
node verifier/validate.js shared/action-output.json
node verifier/validate.js shared/feed-output.json
```

Deck keys: `→`/`←` move between slides · `Space` pause · `A` autoplay · `L` English/中文 · `N` narration · `/` ask a new question live · `R` reload data · `B` switch hero ↔ food-truck backup.

---

## Architecture

```
 "I want to open a food truck in Irvine"
          │
          ▼
 1. PLAN      Claude (claude-sonnet-5-5, low effort, JSON schema)
              → city / county / state, official hostnames, 5–8 searches (one per agency + requirement,
                plus a fee-schedule search)
          │
          ▼
 2. RETRIEVE  Tavily: 1 broad discovery search (finds the city's live official domain,
              e.g. cityofirvine.gov rather than the stale cityofirvine.org)
              → targeted "advanced" searches IN PARALLEL, restricted to official domains
              → allowlist filter (.gov, .ca.gov, .ca.us, ochealthinfo.com, ocgov.com, ocfa.org, …);
                blocks lookalikes, Yelp, blogs, and cityofirvine.org
              → ≤14 documents, top 2 per search guaranteed so every agency is represented
          │
          ▼
 3. DRAFT     Claude → ActionCard JSON (EN + _zh) via structured output.
              Rules: use only the documents; each step quotes ONE document verbatim; fee only if the quote
              states it; unknown wait = "Check official source".
              Invalid JSON → retried once with the validation errors.
          │
          ▼
 4. VERIFY    in code, not by the model (pipeline/run.js + pipeline/validate.js):
              • quote must appear verbatim (whitespace/markup-normalized) in retrieved text, ≤300 chars,
                else the longest exact sentence is kept, else the step is DROPPED
              • fee_usd must appear as a $ figure in the quote (or quote says "no charge"/"exempt") else null
              • multi-year fee tables: picks the column whose "Effective until" date covers today
              • total_cost_usd = sum of known fees; summary says "plus fees not listed" when some are unknown
          │
          ▼
 5. OUTPUT    shared/action-output.json (mode "live") + pipeline/cache/<slug>.json (mode "cached")
              Any failure or a run over 90 s → automatic fallback to the closest cache (reason printed)
          │
          ▼
 6. PRESENT   deck/ (static HTML, zero-dep server) — animated step cards, agency stamps, source links,
              LIVE / CACHED / SAMPLE badge, 中文 toggle, optional ElevenLabs narration,
              live "ask" (POST /api/ask runs the pipeline)
```

PUSH flow: `verifier/feed.js` gets recent official announcements (city, police, transit), uses Claude to rewrite them as FeedCards (`event | alert | deadline | road`), and runs the same verbatim-quote check.

Data contracts (frozen): **[CONTRACT.md](CONTRACT.md)**. ActionCard → `shared/action-output.json`, FeedCard → `shared/feed-output.json`.

| Path | What |
|---|---|
| `pipeline/run.js`, `pipeline/validate.js`, `pipeline/cache/` | PULL pipeline, validator, cached results |
| `verifier/feed.js`, `verifier/validate.js` | PUSH feed + contract validator for both JSON files |
| `deck/` | presentation UI (`serve.js`, `index.html`, `sample-data.js`, narration) |
| `shared/` | the two output JSON files + per-worker status |
| `pipeline.js`, `output*.json`, `docs.json` | earlier prototype (different schema), kept for reference |

---

## Measured results (2026-12-12, real live runs)

| Sentence | Time | Verified steps | Fees found |
|---|---|---|---|
| **Help my 78-year-old mother get a disabled parking placard in California** (hero) | 20–22 s | 4–6 per run, all CA DMV; the cached hero is a 6/6 run, and all 6 quotes were re-checked against live pages | permanent placard $0 (no charge), other fees not listed |
| open a food truck in Irvine | 21–35 s (58 s on the first, higher-effort run) | 5–7 of 6–7 drafted: City of Irvine (zoning, business license), OC Health (plan check, permit), OC Fire Authority, CA CDTFA | $780 health permit, $78.37 license, $0 seller's permit → **$858.37 plus fees not listed** |
| keep chickens in my backyard in Tustin | 23–39 s | 3–5 (thin: weak city sources, one quote copied from a scanned PDF with a typo) | none listed |
| throw a block party on my street in Irvine | 26 s | 6 / 7 (city special-event permit, encroachment permit, OCFA, OC Health) | $297 plus fees not listed |
| start a home bakery in Irvine | 22 s | 6 / 6 | $303.37 plus fees not listed |
| build an ADU in my backyard in Costa Mesa (unscripted) | 29 s | 6 / 6 (city, state HCD, OCFA) | none listed |
| host a yard sale in Anaheim (unscripted) | 46 s | 6 / 6, **but all from the state CDTFA site**: see limitations | $0 |

---

## Honest limitations

- **Verbatim ≠ correct.** We prove a quote *exists* on an official page. We don't prove that page is current or that it's the right rule for this resident. Some sources are PDFs from past years. Judgment calls (which fee category fits your truck) are still the model's.
- **Coverage depends on search.** If Tavily doesn't return the right city page, the checklist leans on whatever was found. Example: "yard sale in Anaheim" came back entirely from the state sales-tax site and missed any City of Anaheim rule. Missing steps are not flagged: **a step not shown does not mean the step isn't required.**
- **Results vary between runs.** The same sentence gives 5–7 steps, and fees can appear or disappear depending on which pages were retrieved. The cache keeps the best-scoring run for the demo.
- **Fee sources can conflict.** OC Health publishes an FY 25-26 schedule ($765) and a multi-year schedule whose FY 26-27 column ($780) is labeled *proposed*. The code rejects fees from expired fiscal-year schedules and uses the column covering today, so food truck consistently shows $780. Whether that proposed figure was adopted is not something we can verify.
- **Fees are partial by design.** Unknown fees are `null`, never estimated. The total covers listed fees only. Fee-table year selection works only when the document has "Effective until <date>" headers; otherwise the model picks the column.
- **Waits are rarely stated** on official pages, so most steps read "Check official source".
- **Official-domain detection is a heuristic.** It uses an allowlist plus the hostname of the live-discovered city site, tuned for Orange County, CA. Other regions may need allowlist entries; official non-.gov domains like `tustinca.org` may be flagged for review.
- **Chinese is machine translation** by the same model. Quotes, agency names and dollar figures stay in English on purpose, so they can be checked against the source.
- **Latency:** live runs take 20–60 s. The demo relies on caches and a 90 s automatic fallback.
- **Not legal advice.** It's a starting checklist with sources. Residents should confirm with each agency.

## Secrets

Keys live only in `.env` (git-ignored) and are loaded server-side via `dotenv`. They are never sent to the browser. Pipeline error messages are redacted before printing.
