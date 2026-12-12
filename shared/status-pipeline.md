# Status: pipeline-worker   (updated 11:07)
- Current task: DONE: new hero (disabled parking placard) cached, deck-worker notified; black-box test complete
- Files changed: pipeline/run.js (expired-FY fee fix, $0 summary wording, topic-based cache fallback), pipeline/cache/ca-disabled-parking-placard.json (NEW HERO), README.md, docs/demo-runbook.md
- Command to run or open: node pipeline/run.js --cached ca-disabled-parking-placard (hero) | --cached irvine-food-truck (backup) | node deck/serve.js → http://localhost:5173/deck/
- Test result: placard 3 live runs (20–22s): 4/5, 6/6, 6/6 verified; the cached 6/6 run re-checked against live DMV pages: 6/6 quotes found. Food truck 4/4 live runs now $858.37 (expired FY 25-26 $765 schedule rejected). Block party 26s 6/7. Chickens 23s 3/3 (thin). /api/ask 23s ok. Deck renders, ElevenLabs narration plays.
- Blocker: none. Hero swap verified in browser (deck-worker did it 11:02): placard 14/14 beats EN+ZH play ElevenLabs mp3, no browser TTS; food-truck backup (B) 15/15.
- Next step: idle
