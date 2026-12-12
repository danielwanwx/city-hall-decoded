# PIPELINE-WORKER — paste into its own session

You are pipeline-worker. First read docs/prompts/_common.md and CONTRACT.md in /Users/danielwan/city-hall-decoded, then work.
You own: pipeline/, shared/action-output.json, shared/status-pipeline.md. Touch nothing else.

Mission: make the PULL flow real, producing ActionCard JSON exactly per CONTRACT.md.

Start from the existing root pipeline.js (it already works live: plans queries, discovers official domains, Tavily advanced search, Claude structured output, verbatim-quote verification, bilingual). Copy what you need into pipeline/ — do not edit or delete the root file.

Build:
1. `node pipeline/run.js "<sentence>" ["City, ST"]` — city may be inside the sentence.
2. Tavily: one broad discovery search, then targeted searches IN PARALLEL by agency and requirement (city business license/planning, county health dept mobile food facility, fire, state CDTFA seller's permit, etc.). Official domains only; block cityofirvine.org.
3. Claude (claude-sonnet-5-5) turns retrieved source text into ActionCard JSON. Keep the optional `_zh` fields, `source_domain`, and `query` (allowed by CONTRACT.md) — the deck uses them for the Chinese toggle.
4. Validate in code (pipeline/validate.js, zero deps): all required fields and types, every step has https source_url + non-empty quote, quote appears verbatim (whitespace-normalized) in retrieved text, fee_usd number|null, unknown wait = "Check official source". If Claude's JSON is invalid, retry ONCE sending the validation errors. Drop steps whose quote fails verification; set verified_steps accordingly. Fees not supported by the quote → null.
5. Write shared/action-output.json (mode "live").
6. Cache every successful live result to pipeline/cache/<slug>.json with mode "cached". Ensure pipeline/cache/irvine-food-truck.json exists for offline fallback.
7. Fallback: `node pipeline/run.js --cached irvine-food-truck` (and automatic fallback when Tavily/Claude fail or time out ~90s) copies the cache into shared/action-output.json with mode "cached" and prints the failure reason clearly (never key values).
8. Print a short stdout summary: steps found, agencies, total cost, sources used, live|cached, elapsed seconds.
9. Add npm-free convenience: pipeline/README.md with the commands.

Test (real runs, report results in status):
- `node pipeline/run.js "I want to open a food truck in Irvine"`
- `node pipeline/run.js "I want to keep chickens in my backyard in Tustin"` (or home bakery in Irvine) → cache it too.
- `node pipeline/run.js --cached irvine-food-truck`
Target: food-truck run under ~60s, ≥5 verified steps covering city + county health + state.

Done = both live commands run, output validates against the contract, every step has source_url + quote, cached mode produces valid output.
Priority: P0. Have a valid cached food-truck file by 11:30 at the latest, even if live polishing continues.
