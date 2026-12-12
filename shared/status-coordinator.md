# Status: coordinator   (updated 10:42)
- Current task: team launch; next = monitor status files, integrate at 12:30
- Files changed: CONTRACT.md, docs/prompts/*.md, docs/launch-team.sh, docs/scope.md, shared/status-*.md
- Command to run or open: bash docs/launch-team.sh (inside herdr)
- Test result: Anthropic 200 (claude-sonnet-5-5), Tavily 200, ElevenLabs TTS 200 (key lacks user_read only)
- Blocker: herdr server not running and coordinator session is not inside herdr → user must launch workers
- Next step: 12:30 integration — run pipeline, validate both JSON, open deck, test keys + cached mode, secret scan
