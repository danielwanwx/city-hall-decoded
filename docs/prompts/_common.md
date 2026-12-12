# Common rules for every worker (City Hall Decoded hackathon)

Project root: /Users/danielwan/city-hall-decoded
Deadlines (PT, today 2026-12-12): integration checkpoint 12:30 · feature freeze 13:15 · demo 14:00.
Read CONTRACT.md first. It is frozen. Do not rename/remove fields, do not redesign the product.
Need a contract change? Write it under "Blocker" in your status file; the coordinator decides.

Product: "Government, translated. A caseworker in every resident's pocket."
PULL (P0): one sentence → Tavily on official sources → Claude → ActionCard JSON → animated deck.
PUSH (P1): official announcements → filtered, plain-language FeedCards (event/alert/deadline/road).
We translate and explain official sources. We never invent facts, fees, deadlines, or alerts.

Verified environment (coordinator, 10:30):
- Node v20.18.3. package.json is `"type": "module"`. Installed: @anthropic-ai/sdk, @tavily/core, dotenv.
- .env has ANTHROPIC_API_KEY, TAVILY_API_KEY, ELEVENLABS_API_KEY — all verified with live calls.
  NEVER print, log, commit, screenshot, or paste key values. Load via `import 'dotenv/config'`. Never put keys in frontend files.
- Claude model that works: `claude-sonnet-5-5` (existing pipeline.js uses structured outputs via output_config.format json_schema).
- Tavily search works; `cityofirvine.gov` is the live official Irvine domain (`cityofirvine.org` is stale, blocked).
- ElevenLabs: TTS works; key lacks `user_read` (cannot read subscription). Voices: EN `TWutjvRaJqAX89preB4e` (Evan), ZH `W8lBaQb9YIoddhxfQNLP` (Siqi Liu). Model `eleven_flash_v2_5`.
- Existing reference work at root (read-only, do not delete): pipeline.js (working live pipeline with verbatim-quote verifier, bilingual, different schema), output-irvine-foodtruck.json, output-tustin-chickens.json, docs.json (retrieved source text).

Work fast. Verify with real runs. Do not ask the user routine questions — decide and move.
Edit only files you own (see CONTRACT.md ownership table).

Status file: update yours after every meaningful step (at least every 20 minutes) with exactly:
```
# Status: <worker>   (updated HH:MM)
- Current task:
- Files changed:
- Command to run or open:
- Test result:
- Blocker: none | <exact blocker>
- Next step:
```
