# Scope challenge (coordinator, grill-me style, 5-min cap) — 10:40 PT

Q: What single thing must work at 14:00? → Food-truck sentence → animated, sourced steps. Everything else is cuttable.
Q: What kills the demo? → Live API latency/failure on stage. Mitigation: cached Irvine result + deck sample data; the presenter presses one key and never waits >60s.
Q: Is the existing bilingual pipeline.js wasted? → No. pipeline-worker ports it to the frozen contract; _zh kept as optional extension.
Q: Can a judge's live example fail embarrassingly? → Run it from the terminal (or /api/ask) while showing the feed scene; if >60s or invalid, say "here is a cached run" and show backup.
Q: Biggest accuracy risk? → Invented fees/deadlines. Mitigation: verbatim quote check in pipeline + independent verify.js + fees null unless in quote.
Decision: no new scope. P2 (narration, 中文, judge live) only after P0+P1 green at 12:30.
