# Verification report

Generated Dec 12, 2026, 11:11 AM PT by `node verifier/verify.js` (2s). Every source URL was re-fetched live just now; nothing here trusts the generator's own claims.

**PASS — 12/12 items verified against live official sources (1 with warnings); 0 invented fees, 0 unsupported deadlines, 0 unofficial domains, 0 stale items.**

- `shared/action-output.json` — ActionCard "Get a disabled parking placard for a 78-year-old" (query: "Help my 78-year-old mother get a disabled parking placard in California"), mode=cached, generated 2026-12-12T18:59:58.452Z; contract validation: PASS
  - total_cost_usd 0 vs sum of fee_usd 0: PASS; verified_steps 6 vs quotes re-found live 6: PASS
- `shared/feed-output.json` — FeedCard Irvine, CA, mode=live, generated 2026-12-12T18:45:17.959Z; contract validation: PASS

Checks per item: official domain + https · quote re-found verbatim in the live page (whitespace/markdown-normalized; PDFs and blocked pages via Tavily extract) · fee / wait / deadline / dates appear in the quote or source · feed items not stale (date passed, or announced > 90 days ago).

## ActionCard steps

| # | Step | Source | Fetched via | Quote found | Claims | Result |
|---|---|---|---|---|---|---|
| 1 | Check that she qualifies for a placard | [dmv.ca.gov/portal/vehicle-registration/license-plates-d…](https://www.dmv.ca.gov/portal/vehicle-registration/license-plates-decals-and-placards/disabled-person-parking-placards-plates) | fetch | yes (fetch) | fee null; wait not claimed | ✅ PASS |
| 2 | Get her medical provider to certify the disability | [dmv.ca.gov/portal/vehicle-registration/license-plates-d…](https://www.dmv.ca.gov/portal/vehicle-registration/license-plates-decals-and-placards/disabled-person-parking-placards-plates) | fetch + tavily-extract | yes (tavily-extract) | fee null; wait not claimed | ✅ PASS |
| 3 | Gather proof of her legal name and birth date | [dmv.ca.gov/portal/uploads/2024/07/REG-195-R11-2023-AS-W…](https://www.dmv.ca.gov/portal/uploads/2024/07/REG-195-R11-2023-AS-WWW-002.pdf) | tavily-extract | yes (tavily-extract) | fee null; wait not claimed | ✅ PASS |
| 4 | Apply online for the permanent placard | [dmv.ca.gov/portal/dmv-virtual-office/dpp-application](https://www.dmv.ca.gov/portal/dmv-virtual-office/dpp-application) | fetch + tavily-extract | yes (tavily-extract) | fee null; wait not claimed | ✅ PASS |
| 5 | Choose the permanent placard (no fee) | [dmv.ca.gov/portal/uploads/2020/12/reg195.pdf](https://www.dmv.ca.gov/portal/uploads/2020/12/reg195.pdf) | tavily-extract | yes (tavily-extract) | fee $0 in quote; wait not claimed | ✅ PASS |
| 6 | Keep the ID card with her and use the placard correctly | [dmv.ca.gov/portal/uploads/2024/07/REG-195-R11-2023-AS-W…](https://www.dmv.ca.gov/portal/uploads/2024/07/REG-195-R11-2023-AS-WWW-002.pdf) | tavily-extract | yes (tavily-extract) | fee null; wait not claimed | ✅ PASS |

## FeedCard items

| # | Type | Item | Source | Fetched via | Quote found | Claims | Freshness | Result |
|---|---|---|---|---|---|---|---|---|
| 1 | event | Free paper shredding at Lakeview Senior Center | [cityofirvine.gov/sustainability/events](https://cityofirvine.gov/sustainability/events) | fetch | yes (fetch) | no deadline; dates in source | upcoming (2027-01-30) | ✅ PASS (warn) |
| 2 | event | Holiday lights at the Great Park until January 3 | [cityofirvine.gov/news-media/news-article/illuminate-irvine-br…](https://cityofirvine.gov/news-media/news-article/illuminate-irvine-brings-season-celebration-great-park-saturday-december-5) | fetch | yes (fetch) | no deadline; dates in source | upcoming (2027-01-03) | ✅ PASS |
| 3 | alert | DUI checkpoint tonight near Bake Parkway | [irvinepd.gov/2026/12/08/irvine-police-department-to-condu…](https://irvinepd.gov/2026/12/08/irvine-police-department-to-conduct-dui-checkpoint-7) | fetch | yes (fetch) | no deadline; dates in source | today (2026-12-12) | ✅ PASS |
| 4 | alert | Get free sandbags before the rain | [cityofirvine.gov/news-media/news-article/be-rain-ready](https://cityofirvine.gov/news-media/news-article/be-rain-ready) | fetch | yes (fetch) | no deadline | announced 47d ago | ✅ PASS |
| 5 | deadline | Last day to send letters to Santa is December 12 | [cityofirvine.gov/news-media/news-article/city-irvine-acceptin…](https://cityofirvine.gov/news-media/news-article/city-irvine-accepting-letters-santa-through-december-12) | fetch | yes (fetch) | deadline verbatim in source; dates in source | today (2026-12-12) | ✅ PASS |
| 6 | road | SR-55 construction shifts traffic to new lanes | [octa.net/news/news-releases/major-transportation-impr…](https://www.octa.net/news/news-releases/major-transportation-improvements-orange-county-2026) | fetch | yes (fetch) | no deadline | ongoing (runs into future year) | ✅ PASS |

**Notes**

- feed #1 "Free paper shredding at Lakeview Senior Center": warn — date is on the source page but not in the quote

Legend: ✅ PASS = all checks passed · ✅ PASS (warn) = passed, with a note (e.g. a figure is on the source page but not inside the short quote) · ❌ FAIL = must not ship.
