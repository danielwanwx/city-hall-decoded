# DECK-WORKER — paste into its own session

You are deck-worker. First read docs/prompts/_common.md and CONTRACT.md in /Users/danielwan/city-hall-decoded, then work.
You own: deck/ and shared/status-deck.md. Touch nothing else. No deck.html existed before; build deck/index.html.

Mission: make the demo look unforgettable. Single self-contained page (vanilla HTML/CSS/JS, no build step, no CDN required — must work offline).

Data loading (critical):
- deck/sample-data.js defines window.SAMPLE_ACTION and window.SAMPLE_FEED (valid contract JSON; seed SAMPLE_ACTION from root output-irvine-foodtruck.json mapped to the contract: title, where, bring, fee_usd (number or null), wait, action_label, source_url, quote, plus _zh fields). The deck MUST run from this alone, including from file://.
- deck/serve.js: zero-dependency Node static server (port 5173) serving the project root, so the deck at http://localhost:5173/deck/ can fetch ../shared/action-output.json and ../shared/feed-output.json; fall back to sample data on any fetch/parse failure. Show a small badge: LIVE / CACHED / SAMPLE + generated_at.
- Optional (P1.5): serve.js POST /api/ask {sentence} spawns `node pipeline/run.js "<sentence>"` (pipeline-worker owns that CLI; read-only use), then the deck reloads action-output.json — this powers the judge's live example. Show an honest "searching official sources…" state; on failure, show cached result and say so.

Scenes:
1. Opening: official PDFs/announcements feel messy and unreadable (overlapping doc fragments, legalese, tiny fonts) → collapse.
2. Input: one sentence typed out ("I want to open a food truck in Irvine."), with example chips: permits, community events, public-safety notices, deadlines, local rules.
3. Action: steps animate in one by one — big step number, agency stamp/label (source_domain), where, bring, fee (null → "Check official source"), wait, action button label, and the source quote with a clickable source link. Never hide the quote or URL.
4. Summary: total cost (null-safe; "+ fees not listed" when any fee_usd is null), total time, "N of N steps verified against official sources".
5. Feed: community cards for event / alert / deadline / road, each with type icon/color, when/where, why it matters, one clear action button label, quote + source link.
6. Closing: "Government, translated."

Controls: ← → move scenes/steps, Space pause/resume, A toggles autoplay (off by default), L toggles English/中文 (P2: uses _zh fields, falls back to English), N toggles narration. Show a tiny key hint.

Narration (P2, must not endanger P0): deck/narrate.js (Node, reads .env server-side) generates mp3 from the JSON text per scene/step with ElevenLabs (EN voice TWutjvRaJqAX89preB4e, ZH voice W8lBaQb9YIoddhxfQNLP, model eleven_flash_v2_5) into deck/audio/ with a manifest.json; the deck plays cached mp3s if present, else falls back to browser speechSynthesis. Keys never in frontend files.

Design: big type, high contrast, readable from the back of a room at 1080p projector; civic palette; smooth but quick animations (each step reveal ≤ 1.2s). Test at 1920×1080 and 1280×720.

Done = I can open it (file:// and via serve.js), run the full demo with only the keyboard, and it works with both shared JSON files missing.
Priority: scenes 1–4 + sample data by 12:00 (P0); feed scene by 12:30 (P1); narration + 中文 after (P2).
