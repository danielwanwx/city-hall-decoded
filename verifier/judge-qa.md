# Judge Q&A: prepared answers

Short answers first, then the evidence. Every claim here is true of the code in this repo as of 2026-12-12.

---

### 1. "How do you know it's accurate? LLMs hallucinate."
**Short:** The model is never the source of truth; the government page is. The model only reorganizes text we retrieved, and code checks its work three times.

1. **Retrieval only from official domains.** We use Tavily with `include_domains` restricted to the city, county and state agencies. Non-official hits (Yelp, blogs, PETA, lookalike "orangecountyanimalservicesfl.net") are rejected and logged.
2. **Verbatim quote or it's dropped.** Every step and every alert must carry a quote that appears character-for-character in the retrieved text (whitespace and markdown normalized). If it doesn't, the step is deleted before the resident sees it.
3. **Numbers must be in the quote.** A fee is shown only if that dollar figure is inside the quote. In our block-party run the model proposed $300. The number was on the page but not in its quote, so we showed "not listed" with a link. Unknown wait → "Check official source".
4. **An independent verifier** (`verifier/verify.js`) re-fetches every URL live and re-checks quote, fee, wait, deadline, dates, domain and freshness. Current report: 12/12 PASS. In a tamper test we planted 8 errors (invented fee, wrong total, fake quote, invented wait, fake deadline, Yelp URL, expired event, 2-year-old police release) and it caught all 8 with exit code 1.

### 2. "Why should a resident trust your sources?"
**Short:** We only ever show what the agency itself published, and we show *which* agency and the exact sentence, one tap from the original page.
- An allowlist of `*.gov`, `*.ca.gov`, `*.ca.us` and named county domains (ochealthinfo.com, ocpl.org, octa.net, …). `cityofirvine.org` is explicitly blocked because it's stale; the city moved to `.gov`. The pipeline discovers the city's live domain instead of trusting model memory.
- Every card has an agency stamp (`source_domain`), the quote, and the `source_url`.
- Fee tables with several fiscal-year columns: code picks the column whose effective date covers today (for example, $780 effective until 6/30/2027), not the model.

### 3. "Who pays for this?"
**Short:** Cities and counties, because every question we answer is a phone call or counter visit they don't have to handle.
- **B2G SaaS:** a city licenses it as a "digital caseworker" on its site and 311 line, priced per resident or per seat, as a cheaper replacement for multilingual call-center hours. Irvine's own site already pushes residents to self-serve.
- **Channel partners:** immigrant-serving nonprofits, senior centers, libraries and small-business development centers want this for clients and often have grant money for it (digital equity, language access).
- **Later:** a premium tier for small businesses that tracks renewals and deadlines across agencies.
- Unit cost per question is cents: one Tavily search batch plus one or two Claude calls, cached for repeat questions.

### 4. "Isn't this just translation? Google Translate exists."
**Short:** Translation turns one page into another language. Our problem is that the answer is spread over 4 agencies and 12 documents in bureaucratic English. We **find, assemble, order, price and cite** it, *then* translate.
- The food truck answer joins City of Irvine zoning, OC Health plan check, the OC Health fee schedule PDF, OCFA and the state CDTFA seller's permit, in the order a person actually does them.
- "Plain" matters as much as "Chinese": a native English speaker also can't find the $780 row in a 3-column fiscal-year fee table.
- The PUSH feed is not translation at all. It decides *which* of hundreds of announcements matter to you this week (a DUI checkpoint tonight, a senior-center event, a deadline) and drops stale ones.

### 5. "How do alerts avoid spreading misinformation?"
**Short:** We never write an alert. We only rephrase an official announcement that we can quote, and we drop anything we can't date or anything that's expired.
- Feed items come only from official sites (cityofirvine.gov, irvinepd.gov, octa.net, …) and each carries a verbatim quote of the key fact plus a link.
- `deadline` is null unless the source states it, and the verifier fails any deadline whose date isn't on the page.
- **Staleness:** an item fails if its date has passed, if it ends earlier today (a toy drive that closed at noon was auto-dropped this morning), or if the announcement is more than 90 days old. Without that rule, a 2024 homicide report would surface as "news".
- Tone: plain language without hype. We say "DUI checkpoint tonight near Bake Parkway", not "DANGER".
- Next step for production: subscribe to agency RSS and GovDelivery feeds, and add a human-in-the-loop "publish" button for city staff.

---

### Quick follow-ups
- **"What if the government site is down?"** Each live success is cached (`mode: "cached"`) and the deck shows a CACHED badge, so we never pretend stale data is live.
- **"What if the model picks the wrong agency?"** The quote must come from that agency's page, and the agency stamp shows the domain. A wrong agency shows up as a mismatched quote or domain and is dropped.
- **"Liability?"** We position it as navigation, not legal advice. Every card links to the authoritative page, and we never state a fact that we can't quote.
- **"Other cities?"** Nothing is Irvine-specific except the default. The Tustin chickens and Costa Mesa ADU runs use the same code: the planner discovers each city's official domain live.
