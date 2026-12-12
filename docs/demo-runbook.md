# Live demo runbook — City Hall Decoded

Rule: **the audience never waits more than ~60 s.** If a live run is still going at 60 s, switch to the cache and say so. The badge in the deck shows LIVE or CACHED, so this is never hidden.

All commands run from `/Users/danielwan/city-hall-decoded`.

---

## T-15 min: preflight (terminal 1)

```bash
cd /Users/danielwan/city-hall-decoded
node -v                                             # v20+
ls .env                                             # must exist (never cat it on screen)
ls pipeline/cache                                   # ca-disabled-parking-placard (HERO), irvine-food-truck (backup), tustin-backyard-chickens, irvine-home-bakery, costa-mesa-build-an-adu
node pipeline/run.js --cached ca-disabled-parking-placard   # load the hero into the deck

# Warm-up live run (checks both keys + network). Expect ~20–60 s and "Mode: live".
node pipeline/run.js "I want to open a food truck in Irvine"
node pipeline/validate.js shared/action-output.json   # → VALID ... mode=live

node verifier/feed.js                                 # ~50 s; falls back to its cache by itself
node verifier/validate.js shared/feed-output.json
```

If the warm-up printed `!! LIVE PIPELINE FAILED`, it has already loaded the cache. Plan to present from cache and do live questions in the terminal only.

## T-5 min: start the deck (terminal 2, leave running)

```bash
node deck/serve.js            # → http://localhost:5173/deck/
```
Open it in the browser, go full screen, press `R`. The toast should read `Data: LIVE / feed LIVE` (or CACHED).
Keep terminal 1 visible in a second window or a split screen for the judge case.

---

## Main story (no waiting)

Hero = **"Help my 78-year-old mother get a disabled parking placard in California"**: 6 verified CA DMV steps, permanent placard free ($0).
Load it with `node pipeline/run.js --cached ca-disabled-parking-placard`, then press `R`. A live run of the same sentence takes ~20–22 s.
Backup example: food truck (`--cached irvine-food-truck`, 7 steps, $858.37 plus fees not listed).
`→` moves through the slides: story → sentence → step cards (each with a source quote and link) → summary → city feed → close.
`L` switches to 中文 at any point. `N` turns on narration if you want it.

---

## Judge-picked case

Ask the judge for **one sentence with a city**: *"I want to ___ in <city>"*. It works best for Orange County cities (Irvine, Tustin, Costa Mesa, Santa Ana, Anaheim…).

### Option A: inside the deck (looks best)
1. Press `/`. Type the sentence and press `Enter`.
2. A live timer runs on the "searching" slide.
3. **Expected wait: 20–45 s** (measured: 21–46 s; the first run of a session can take ~60 s).
4. On success the deck jumps to the new step cards with a **LIVE** badge.

### Option B: terminal (shows the machinery)
```bash
node pipeline/run.js "I want to <judge's sentence> in <City>"
```
Point out the stderr log while it runs: the plan, the discovered official domain, the parallel agency searches, rejected non-official sites (Yelp, blogs), then `Claude drafted N steps` and any `DROPPED` / `FIX` / `FLAG` lines (the verifier at work).
The summary prints steps, agencies, total, sources, `Mode: live`, and elapsed time. Then press `R` in the deck to show it.

### While it runs, say:
> "It's searching only official .gov and county sites right now. Every step it returns has to quote the government page word for word. If the quote isn't on the page, the step gets thrown out."

---

## Fallbacks (in order)

| Situation | What to do | What the audience sees |
|---|---|---|
| Live run passes **60 s** | Terminal: `Ctrl-C`, then `node pipeline/run.js --cached ca-disabled-parking-placard` (or `irvine-food-truck`), then press `R` in the deck. (Ctrl-C writes nothing, so the old file stays valid.) | CACHED badge. Say: "Here's a run we cached earlier today." |
| Run errors or exceeds **90 s** | Nothing: run.js **falls back by itself**. It prints `!! LIVE PIPELINE FAILED: <reason>`, loads the closest cache (same city + topic, else Irvine food truck) and exits with code 10. In the deck, `/` shows "failed" and then the cached cards. | CACHED badge. Say what the reason was. |
| Judge's topic matches a cache | `node pipeline/run.js --cached ca-disabled-parking-placard` / `irvine-food-truck` / `tustin-backyard-chickens` (or `irvine-home-bakery`, `costa-mesa-build-an-adu`) → `R` | CACHED |
| Result looks thin (e.g. every step from one agency) | Say so honestly ("search didn't find the city page; here's what it does with good coverage") → `--cached irvine-food-truck` → `R` | CACHED |
| No network / keys dead | `node pipeline/run.js --cached irvine-food-truck` and `node verifier/feed.js --cached` → `R` | CACHED |
| Deck server won't start / port taken | `PORT=5174 node deck/serve.js`, or open `deck/index.html` directly from disk | file:// reads the shared JSON if present, otherwise SAMPLE |
| Everything broken | Open `deck/index.html`. It has built-in sample data. | SAMPLE badge |

Reset to the main story after a judge case:
```bash
node pipeline/run.js --cached ca-disabled-parking-placard     # then R in the deck
```

## Don'ts
- Never `cat .env`, and never show the env or the terminal history scrolled back to key setup.
- Don't run two live asks at once. The server returns "a search is already running".
- Don't present a CACHED result as live. Point at the badge.

---

## Recording checklist (screen recording, ~3 min)

Before you hit record:
- [ ] `node deck/serve.js` is running (`lsof -iTCP:5173 -sTCP:LISTEN` shows node), otherwise start it.
- [ ] `node pipeline/run.js --cached ca-disabled-parking-placard`, so the hero is loaded.
- [ ] Open **http://localhost:5173/deck/** in Chrome, full screen (⌃⌘F), system audio on and recording audio captured.
- [ ] Press `R`. The top-right badge should say CACHED · generated … (placard). Press `Home`.

Key order while recording:
1. `N`: narration ON (ElevenLabs voice).
2. `→` through: title → Meet Rose → "What if you could just ask?" → sentence + official search → 6 placard steps → summary. Let each clip finish.
3. `L`: switch to 中文 on a step card, let one clip play, then `L` back to English.
4. `→` to "Notices that find Rose": 6 live feed cards. Then `→` to the close.
5. `B`: backup example (food truck, 7 steps, $858.37 plus fees not listed). Step through 2–3 cards. Press `B` again to return to the placard.
6. `/`: type a live question, e.g. `Help my 78-year-old mother get a disabled parking placard in California`, then `Enter`. The timer runs ~20–40 s, then the step cards show a LIVE badge.
7. `R`: reload data, if anything looks stale.

If data gets overwritten (wrong example, or a failed live ask):
```bash
node pipeline/run.js --cached ca-disabled-parking-placard   # hero
node verifier/feed.js --cached                              # feed
```
Then press `R` in the deck.
