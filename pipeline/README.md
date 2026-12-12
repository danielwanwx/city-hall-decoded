# pipeline/ — PULL flow (sentence → official sources → ActionCard JSON)

No npm scripts needed. Run from the project root (keys are read from `.env`; never printed).

```bash
# Live: Claude plan → Tavily discovery + parallel agency searches (official domains only)
#       → Claude ActionCard (+ _zh) → verbatim-quote verification → shared/action-output.json
node pipeline/run.js "I want to open a food truck in Irvine"
node pipeline/run.js "I want to keep chickens in my backyard in Tustin"
node pipeline/run.js "I want to start a home bakery in Irvine"
node pipeline/run.js "open a food truck" "Irvine, CA"          # city as 2nd arg

# Offline / demo-safe: copy a cache file into shared/action-output.json (mode "cached")
node pipeline/run.js --cached irvine-food-truck
node pipeline/run.js --cached tustin-backyard-chickens
node pipeline/run.js --cached irvine-home-bakery
node pipeline/run.js --cached costa-mesa-build-an-adu

# Validate (zero deps, exit 0 = valid)
node pipeline/validate.js shared/action-output.json
node verifier/validate.js shared/action-output.json
```

Behavior
- Output: `shared/action-output.json` per CONTRACT.md (plus optional `query`, `*_zh`, `source_domain`).
- Every live success is cached to `pipeline/cache/<slug>.json` (`mode: "cached"`). An existing cache is only
  replaced if the new result scores ≥ (steps + steps with known fee). Force with `FORCE_CACHE=1`.
- Automatic fallback to cache (matching city/topic, else `irvine-food-truck`) when Tavily/Claude fail, keys are
  missing, nothing verifies, or the run exceeds 90 s (`PIPELINE_TIMEOUT_MS`). The reason is printed; exit code 10.
- Verification: each quote must appear verbatim (whitespace/markup-normalized) in retrieved official text, ≤300
  chars, else the step is dropped. `fee_usd` must be a dollar figure in the quote (or 0 when the quote says no
  charge/exempt), else `null`. Multi-year fee tables: the column whose "Effective until" date covers today is
  picked in code. Unstated waits → `"Check official source"`. `cityofirvine.org` is blocked.
- Env: `MODEL` (default `claude-sonnet-5-5`), `PIPELINE_TIMEOUT_MS` (default 90000).
