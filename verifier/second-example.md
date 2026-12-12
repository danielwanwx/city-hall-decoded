# Second live demo sentence

Both examples below were run end-to-end through `pipeline/run.js` on 2026-12-12 (≈10:49 PT), then independently re-checked with `verifier/verify.js`. Neither touches food trucks, so judges see that the pipeline isn't a one-trick demo.

## Primary: block party (live, ~30 s)

> **"I want to throw a block party on my street in Irvine"**

```bash
node pipeline/run.js "I want to throw a block party on my street in Irvine"
node verifier/verify.js            # re-fetches every source, rewrites shared/verification-report.md
```

What came back (live run, 6/6 steps verified; 16 official docs from cityofirvine.gov, ochealthinfo.com, ocfa.org, abc.ca.gov):

| # | Step | Source | Fee |
|---|---|---|---|
| 1 | Submit your special event permit application (≥ 30 days before) | cityofirvine.gov special-event-permit-application | not listed* |
| 2 | Get insurance for the event ($1,000,000, City as additional insured) | cityofirvine.gov 80-10 PDF | — |
| 3 | Get a road closure encroachment permit and traffic plan | cityofirvine.gov 80-10 PDF | — |
| 4 | Post closure signs 14 days ahead and notify OCFA, OCTA, neighbors | cityofirvine.gov 80-10 PDF | — |
| 5 | Get a county food permit if you serve food | ochealthinfo.com temporary food facilities | **$147** |
| 6 | Meet the Special Events Coordinator for final approval (≥ 30 days before) | cityofirvine.gov 80-10 PDF | — |

Summary shown: "Listed fees total $147, plus fees not listed."

Independent check: `verify.js` PASS 6/6. The city page was fetched directly; the PDF went through Tavily extract. Every quote was found verbatim.

**\* The talking point.** The model proposed a **$300** permit fee for step 1. That number *is* on the city page ("Special Event Permit Application Processing Fee - $300.00"), but it wasn't inside the quote the model cited. The pipeline logged `FLAG … fee $300 not in quote -> null`, and the card shows "not listed" with a link instead. **We would rather show no number than a number we can't point at.** (Say this on stage. It's the clearest 10 seconds of "we don't hallucinate.")

Why this sentence works on stage: it's relatable, it spans 3 levels of government (city / county / fire), it has one hard fee and several deadlines, and it shows the "plus fees not listed" honesty.

## Backup: same sentence, cached (instant, works offline)

```bash
node pipeline/run.js --cached irvine-host-a-block-party-on-my-street
```

The cache file is `pipeline/cache/irvine-host-a-block-party-on-my-street.json`, written by `run.js` from that live run, and passes `node verifier/validate.js` (mode `cached`). A frozen copy of the live output is kept at `verifier/second-example-live-2.json`.

## Alternate: dog license (live, ~29 s, all steps verified, no fees)

> **"I just adopted a dog in Irvine. How do I get a dog license?"**

5/5 verified steps (cityofirvine.gov Irvine Animal Care Center licensing, animalcare.oc.gov): you must license within 15 days, bring a current rabies certificate, apply online or at the center, and choose a license of up to 3 years, capped by the rabies expiry. Its fee step was **dropped** because the model's quote was too short to verify, so the card says "No fees are listed in the official sources — check each agency." It's a good honesty example but less punchy, so use the block party first.

- Cached: `node pipeline/run.js --cached irvine-dog-license`
- Frozen copy: `verifier/second-example-live.json`

## If live fails on stage

`run.js` automatically falls back to the closest cache (exit code 10, reason printed), so the deck still gets a valid card. If you want certainty, run the `--cached` command above before the demo and press **R** in the deck to reload.
