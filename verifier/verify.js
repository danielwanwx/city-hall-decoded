#!/usr/bin/env node
// Independent fact-check of everything the product shows (CONTRACT.md "We never invent facts").
// For every step in shared/action-output.json and every item in shared/feed-output.json:
//   1. official domain (https, allowlist, cityofirvine.org blocked)
//   2. re-fetch source_url live (direct fetch; Tavily extract for PDFs / blocked / JS pages)
//   3. quote appears verbatim (whitespace/markdown-normalized) in the fetched text
//   4. claims are backed: fee_usd, wait, deadline, dates must appear in the quote or the source
//   5. feed freshness: event/deadline already passed, or announcement > 90 days old -> stale
// Writes shared/verification-report.md. Exit 0 = all PASS (WARN allowed), 1 = any FAIL.
// Usage: node verifier/verify.js [--action file] [--feed file] [--out file] [--watch]
import 'dotenv/config';
import { readFileSync, writeFileSync, existsSync, watch } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate, isOfficialHost } from './validate.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : def; };
const ACTION = arg('--action', join(ROOT, 'shared', 'action-output.json'));
const FEED = arg('--feed', join(ROOT, 'shared', 'feed-output.json'));
const OUT = arg('--out', join(ROOT, 'shared', 'verification-report.md'));
const STALE_DAYS = 90;
const log = (m) => console.error(`[verify] ${m}`);

const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); // YYYY-MM-DD
const todayDate = new Date(TODAY + 'T12:00:00Z');
const daysAgo = (d) => Math.round((todayDate - d) / 86400000);
const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

// ---------- text normalization ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', eacute: 'é' };
function htmlToText(html) {
  return html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d|section|article|td|th)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
const norm = (s) => (s || '').toLowerCase()
  .replace(/[‘’‛′`]/g, "'").replace(/[“”‟″]/g, '"')
  .replace(/[‐-―−]/g, '-').replace(/[   ​]/g, ' ')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[*_#>|`]/g, ' ').replace(/\\(.)/g, '$1')
  .replace(/\s+/g, ' ').trim();
// Looser form for fuzzy fallback (punctuation-insensitive), reported as a WARN not a PASS.
const loose = (s) => norm(s).replace(/[^a-z0-9$%]+/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- fetching ----------
let tv = null;
async function tavilyClient() {
  if (tv !== null) return tv;
  if (!process.env.TAVILY_API_KEY) return (tv = false);
  const { tavily } = await import('@tavily/core');
  return (tv = tavily({ apiKey: process.env.TAVILY_API_KEY }));
}
async function directFetch(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CityHallDecodedVerifier/1.0)', Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8' } });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok) return { ok: false, why: `HTTP ${r.status}` };
    if (/pdf/i.test(ct) || /\.pdf($|\?)/i.test(url)) return { ok: false, why: 'PDF', pdf: true };
    const html = await r.text();
    if (/page you are looking for was either removed|page not found/i.test(html.slice(0, 20000)) && html.length < 400000) return { ok: false, why: 'soft 404' };
    return { ok: true, text: htmlToText(html), finalUrl: r.url };
  } catch (e) { return { ok: false, why: e.name === 'AbortError' ? 'timeout' : e.message }; }
  finally { clearTimeout(t); }
}
async function tavilyExtract(url) {
  const c = await tavilyClient();
  if (!c) return { ok: false, why: 'no TAVILY_API_KEY' };
  for (const depth of ['basic', 'advanced']) {
    try {
      const r = await c.extract([url], { format: 'markdown', extractDepth: depth, timeout: 45 });
      const x = r.results?.[0];
      if (x?.rawContent) return { ok: true, text: x.rawContent };
    } catch (e) { if (depth === 'advanced') return { ok: false, why: e.message }; }
  }
  return { ok: false, why: 'extract returned nothing' };
}
const pageCache = new Map();
// Returns { texts: [{method, text}], notes } — direct fetch first, Tavily extract added when needed.
function getSource(url, needle) {
  const key = url + '\u0000' + needle;
  if (!pageCache.has(key)) pageCache.set(key, (async () => {
    const texts = [], notes = [];
    const d = await directFetch(url);
    if (d.ok) texts.push({ method: 'fetch', text: d.text });
    else notes.push(`direct fetch: ${d.why}`);
    if (!d.ok || !norm(d.text).includes(needle)) {
      const x = await tavilyExtract(url);
      if (x.ok) texts.push({ method: 'tavily-extract', text: x.text });
      else notes.push(`tavily extract: ${x.why}`);
    }
    return { texts, notes };
  })());
  return pageCache.get(key);
}

// ---------- claim helpers ----------
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const monIdx = (m) => MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().replace('.', '').slice(0, 3)));
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// Dates written in text. Year-less dates take the year that makes them closest to today (within +/- 6 months).
function datesIn(s) {
  const out = [];
  const t = norm(s);
  for (const m of t.matchAll(new RegExp(`\\b${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, 'g'))) {
    const mi = monIdx(m[1]); const day = +m[2];
    if (mi < 0 || day < 1 || day > 31) continue;
    let y = m[3] ? +m[3] : null;
    if (!y) {
      const cy = todayDate.getUTCFullYear();
      const cands = [cy - 1, cy, cy + 1].map((yy) => new Date(Date.UTC(yy, mi, day, 12)));
      out.push({ date: cands.sort((a, b) => Math.abs(a - todayDate) - Math.abs(b - todayDate))[0], explicitYear: false, text: m[0] });
    } else out.push({ date: new Date(Date.UTC(y, mi, day, 12)), explicitYear: true, text: m[0] });
  }
  return out;
}
// Announcement date: /YYYY/MM/DD/ in URL, "(Month D, YYYY)" dateline, or "Weekday, Month D" whose weekday fixes the year.
function announcementDate(url, text) {
  const u = url.match(/\/(20\d{2})\/(\d{2})\/(\d{2})\//);
  if (u) return { date: new Date(Date.UTC(+u[1], +u[2] - 1, +u[3], 12)), how: 'URL date' };
  const t = norm(text);
  const dl = t.match(new RegExp(`\\(\\s*${MON_RE}\\s+(\\d{1,2}),\\s+(\\d{4})\\s*\\)`));
  if (dl) return { date: new Date(Date.UTC(+dl[3], monIdx(dl[1]), +dl[2], 12)), how: `dateline "${dl[0]}"` };
  for (const m of t.matchAll(new RegExp(`\\b(${WEEKDAYS.join('|')}),?\\s+${MON_RE}\\s+(\\d{1,2})\\b(?!,?\\s*\\d{4})`, 'g'))) {
    const wd = WEEKDAYS.indexOf(m[1]); const mi = monIdx(m[2]); const day = +m[3];
    for (const yy of [todayDate.getUTCFullYear(), todayDate.getUTCFullYear() - 1, todayDate.getUTCFullYear() + 1]) {
      const d = new Date(Date.UTC(yy, mi, day, 12));
      if (d.getUTCDay() === wd) return { date: d, how: `"${m[0]}" (weekday fixes year ${yy})` };
    }
  }
  return null;
}
const moneyForms = (n) => {
  const fixed = n.toFixed(2);
  const forms = new Set([`$${fixed}`, `$${Number(fixed).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]);
  if (Number.isInteger(n)) { forms.add(`$${n}`); forms.add(`$${n.toLocaleString('en-US')}`); }
  return [...forms].map((f) => f.toLowerCase());
};
const hasMoney = (text, n) => { const t = norm(text).replace(/\$\s+/g, '$'); return moneyForms(n).some((f) => new RegExp(`${f.replace(/[$.]/g, '\\$&')}(?![\\d])`).test(t)); };
const FREE_RE = /\b(no charge|no fee|free of charge|free|no cost|\$0(\.00)?)\b/;
const numbersIn = (s) => (norm(s).match(/\d+(?:\.\d+)?/g) || []);

// ---------- per-entry check ----------
async function checkEntry(kind, idx, e) {
  const r = { card: kind, idx, label: kind === 'action' ? e.title : e.title_plain, type: kind === 'action' ? 'step' : e.type, url: e.source_url, domain: host(e.source_url), checks: [], fails: [], warns: [] };
  const fail = (m) => r.fails.push(m), warn = (m) => r.warns.push(m), ok = (m) => r.checks.push(m);

  // 1. domain
  let https = false; try { https = new URL(e.source_url).protocol === 'https:'; } catch {}
  if (!https) fail('source_url is not https');
  if (!isOfficialHost(r.domain)) fail(`unofficial domain: ${r.domain || '(none)'}`); else ok('official domain');

  // 2-3. fetch + quote
  const q = norm(e.quote || '');
  if (q.length < 15) fail('quote missing or too short');
  if ((e.quote || '').length > 300) fail(`quote > 300 chars (${e.quote.length})`);
  const src = await getSource(e.source_url, q);
  r.method = src.texts.map((t) => t.method).join(' + ') || 'none';
  const all = src.texts.map((t) => t.text).join('\n\n');
  r.sourceText = all;
  if (!src.texts.length) { fail(`source could not be fetched (${src.notes.join('; ')})`); r.quote = 'n/a'; }
  else {
    const exact = src.texts.find((t) => norm(t.text).includes(q));
    if (exact) { r.quote = `yes (${exact.method})`; ok('quote verbatim'); }
    else if (q && loose(all).includes(loose(e.quote))) { r.quote = 'punctuation diff'; warn('quote matches only after ignoring punctuation'); }
    else { r.quote = 'NOT FOUND'; fail('quote not found in live source text'); }
  }
  const qa = norm(e.quote || ''), sa = all;

  // 4. claims
  const claimNotes = [];
  if (kind === 'action') {
    if (typeof e.fee_usd === 'number') {
      if (e.fee_usd === 0) {
        if (FREE_RE.test(qa)) claimNotes.push('fee $0 in quote');
        else if (FREE_RE.test(norm(sa))) { claimNotes.push('fee $0 in source'); warn('$0 fee supported by source but not by the quote'); }
        else fail('INVENTED FEE: $0 / free not stated in quote or source');
      } else if (hasMoney(qa, e.fee_usd)) claimNotes.push(`fee $${e.fee_usd} in quote`);
      else if (hasMoney(sa, e.fee_usd)) { claimNotes.push(`fee $${e.fee_usd} in source`); warn(`fee $${e.fee_usd} is on the source page but not in the quote`); }
      else fail(`INVENTED FEE: $${e.fee_usd} not found in quote or source`);
    } else claimNotes.push('fee null');
    if (e.wait && !/check official source/i.test(e.wait)) {
      const w = norm(e.wait); const nums = numbersIn(e.wait);
      if (qa.includes(w) || norm(sa).includes(w)) claimNotes.push('wait verbatim');
      else {
        // each number must sit next to the same time unit on the page (e.g. "5 ... business days"), not just appear somewhere
        const unit = (w.match(/\b(minute|hour|day|week|month|year)s?\b/) || [])[1];
        const near = (n) => unit && [qa, norm(sa)].some((t) => new RegExp(`\\b${n.replace('.', '\\.')}\\b[^.;]{0,30}\\b${unit}s?\\b`).test(t));
        if (nums.length && nums.every(near)) claimNotes.push(`wait numbers next to "${unit}" in source`);
        else fail(`UNSUPPORTED WAIT: "${e.wait}"`);
      }
    } else claimNotes.push('wait not claimed');
  } else {
    if (e.deadline) {
      const s = norm(sa) + ' ' + qa;
      const dd = datesIn(e.deadline);
      const onPage = (d) => new RegExp(`${MONTHS[d.date.getUTCMonth()].slice(0, 3)}[a-z]*\\.?\\s+${d.date.getUTCDate()}\\b`).test(s);
      if (s.includes(norm(e.deadline))) claimNotes.push('deadline verbatim in source');
      else if (dd.length && dd.every(onPage)) claimNotes.push('deadline date in source');
      else fail(`UNSUPPORTED DEADLINE: "${e.deadline}"`);
    } else claimNotes.push('no deadline');
    // every date stated in "when" must be on the source page
    const wd = datesIn(e.when || '');
    const missing = wd.filter((d) => { const day = String(d.date.getUTCDate()); const mon = MONTHS[d.date.getUTCMonth()].slice(0, 3); return !new RegExp(`${mon}[a-z]*\\.?\\s+${day}\\b`).test(norm(sa) + ' ' + qa); });
    if (missing.length) fail(`UNSUPPORTED DATE in "when": ${missing.map((d) => d.text).join(', ')}`);
    else if (wd.length) claimNotes.push('dates in source');
    if (wd.length && !wd.some((d) => qa.includes(MONTHS[d.date.getUTCMonth()].slice(0, 3)))) warn('date is on the source page but not in the quote');

    // 5. freshness
    const cardDates = [...wd, ...datesIn(e.deadline || '')];
    const futureYear = (e.when || '').match(/\b(20\d{2})\b/g)?.some((y) => +y > todayDate.getUTCFullYear());
    const latest = cardDates.length ? new Date(Math.max(...cardDates.map((d) => d.date))) : null;
    if (latest && latest < todayDate && daysAgo(latest) >= 1) { r.fresh = `PASSED (${latest.toISOString().slice(0, 10)})`; fail(`STALE: date already passed (${latest.toISOString().slice(0, 10)})`); }
    else if (latest) r.fresh = `${latest.toISOString().slice(0, 10) === TODAY ? 'today' : 'upcoming'} (${latest.toISOString().slice(0, 10)})`;
    else if (futureYear) r.fresh = 'ongoing (runs into future year)';
    else {
      const ad = announcementDate(e.source_url, sa);
      if (!ad) { r.fresh = 'undated'; warn('could not establish announcement date (ongoing item)'); }
      else if (daysAgo(ad.date) > STALE_DAYS) { r.fresh = `old (${daysAgo(ad.date)}d)`; fail(`STALE: announced ${daysAgo(ad.date)} days ago via ${ad.how}`); }
      else r.fresh = `announced ${daysAgo(ad.date)}d ago`;
    }
    if (!r.fresh.startsWith('PASSED') && !r.fresh.startsWith('old')) ok('fresh');
  }
  r.claims = claimNotes.join('; ');
  r.result = r.fails.length ? 'FAIL' : r.warns.length ? 'PASS*' : 'PASS';
  return r;
}

// ---------- report ----------
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const short = (u) => { try { const x = new URL(u); const p = x.pathname.length > 48 ? x.pathname.slice(0, 45) + '…' : x.pathname; return `${x.hostname.replace(/^www\./, '')}${p}`; } catch { return u; } };

async function run() {
  const t0 = Date.now();
  const sections = [];
  const rows = [];
  const header = [];
  for (const [kind, file] of [['action', ACTION], ['feed', FEED]]) {
    const rel = relative(ROOT, file);
    if (!existsSync(file)) { header.push(`- \`${rel}\`: **missing** — not checked`); continue; }
    let obj; try { obj = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { header.push(`- \`${rel}\`: **FAIL** unparseable JSON (${e.message})`); rows.push({ result: 'FAIL' }); continue; }
    const v = validate(obj, kind);
    const entries = kind === 'action' ? obj.steps || [] : obj.items || [];
    header.push(`- \`${rel}\` — ${kind === 'action' ? `ActionCard "${esc(obj.goal)}"${obj.query ? ` (query: "${esc(obj.query)}")` : ''}` : `FeedCard ${esc(obj.city)}`}, mode=${obj.mode}, generated ${obj.generated_at}; contract validation: ${v.errors.length ? `**FAIL** (${v.errors.join('; ')})` : 'PASS'}`);
    if (v.errors.length) rows.push({ result: 'FAIL', card: kind, idx: '-', label: 'contract validation', fails: v.errors, warns: [] });
    const res = await Promise.all(entries.map((e, i) => checkEntry(kind, i + 1, e)));
    rows.push(...res);
    if (kind === 'action' && Array.isArray(obj.steps)) {
      const fees = obj.steps.filter((s) => typeof s.fee_usd === 'number').map((s) => s.fee_usd);
      const sum = fees.length ? Math.round(fees.reduce((a, b) => a + b, 0) * 100) / 100 : null;
      const totOk = sum === obj.total_cost_usd || (sum !== null && Math.abs(sum - obj.total_cost_usd) < 0.005);
      const verifiedOk = obj.verified_steps === res.filter((r) => !r.fails.some((f) => /quote/.test(f))).length;
      header.push(`  - total_cost_usd ${obj.total_cost_usd} vs sum of fee_usd ${sum}: ${totOk ? 'PASS' : '**FAIL**'}; verified_steps ${obj.verified_steps} vs quotes re-found live ${res.filter((r) => !r.fails.some((f) => /quote/.test(f))).length}: ${verifiedOk ? 'PASS' : 'WARN'}`);
      if (!totOk) rows.push({ result: 'FAIL', card: 'action', idx: '-', label: 'total_cost_usd', fails: ['total_cost_usd ≠ sum of fee_usd'], warns: [] });
    }
    sections.push({ kind, res });
  }
  const checked = rows.filter((r) => r.url);
  const nFail = rows.filter((r) => r.result === 'FAIL').length;
  const nWarn = checked.filter((r) => r.result === 'PASS*').length;
  const nPass = checked.filter((r) => r.result !== 'FAIL').length;
  const now = new Date();
  const stamp = now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' }) + ' PT';
  const summary = nFail ? `**FAIL — ${nPass}/${checked.length} items pass; ${nFail} failure(s) listed below.**` : `**PASS — ${nPass}/${checked.length} items verified against live official sources${nWarn ? ` (${nWarn} with warnings)` : ''}; 0 invented fees, 0 unsupported deadlines, 0 unofficial domains, 0 stale items.**`;
  let md = `# Verification report\n\nGenerated ${stamp} by \`node verifier/verify.js\` (${((Date.now() - t0) / 1000).toFixed(0)}s). Every source URL was re-fetched live just now; nothing here trusts the generator's own claims.\n\n${summary}\n\n${header.join('\n')}\n\n`;
  md += `Checks per item: official domain + https · quote re-found verbatim in the live page (whitespace/markdown-normalized; PDFs and blocked pages via Tavily extract) · fee / wait / deadline / dates appear in the quote or source · feed items not stale (date passed, or announced > ${STALE_DAYS} days ago).\n\n`;
  for (const { kind, res } of sections) {
    md += `## ${kind === 'action' ? 'ActionCard steps' : 'FeedCard items'}\n\n`;
    if (kind === 'action') md += `| # | Step | Source | Fetched via | Quote found | Claims | Result |\n|---|---|---|---|---|---|---|\n`;
    else md += `| # | Type | Item | Source | Fetched via | Quote found | Claims | Freshness | Result |\n|---|---|---|---|---|---|---|---|---|\n`;
    for (const r of res) {
      const result = r.result === 'FAIL' ? '❌ FAIL' : r.result === 'PASS*' ? '✅ PASS (warn)' : '✅ PASS';
      if (kind === 'action') md += `| ${r.idx} | ${esc(r.label)} | [${esc(short(r.url))}](${r.url}) | ${r.method} | ${r.quote} | ${esc(r.claims)} | ${result} |\n`;
      else md += `| ${r.idx} | ${r.type} | ${esc(r.label)} | [${esc(short(r.url))}](${r.url}) | ${r.method} | ${r.quote} | ${esc(r.claims)} | ${esc(r.fresh)} | ${result} |\n`;
    }
    const notes = res.filter((r) => r.fails.length || r.warns.length);
    if (notes.length) {
      md += `\n**Notes**\n\n`;
      for (const r of notes) md += `- ${kind} #${r.idx} "${esc(r.label)}": ${[...r.fails.map((f) => `FAIL — ${f}`), ...r.warns.map((w) => `warn — ${w}`)].join('; ')}\n`;
    }
    md += '\n';
  }
  const extra = rows.filter((r) => !r.url && r.result === 'FAIL');
  if (extra.length) md += `## Other failures\n\n${extra.map((r) => `- ${r.card || ''} ${r.label || ''}: ${(r.fails || []).join('; ')}`).join('\n')}\n\n`;
  md += `Legend: ✅ PASS = all checks passed · ✅ PASS (warn) = passed, with a note (e.g. a figure is on the source page but not inside the short quote) · ❌ FAIL = must not ship.\n`;
  writeFileSync(OUT, md);
  const line = md.split('\n').find((l) => l.startsWith('**')).replace(/\*\*/g, '');
  console.log(line);
  for (const r of rows.filter((x) => x.result === 'FAIL')) console.log(`  FAIL ${r.card} #${r.idx} ${r.label}: ${(r.fails || []).join('; ')}`);
  log(`wrote ${relative(ROOT, OUT)}`);
  return nFail === 0;
}

if (process.argv.includes('--watch')) {
  // Re-run whenever the action/feed JSON changes (debounced).
  let timer = null, running = false, again = false;
  const go = async () => { if (running) { again = true; return; } running = true; try { await run(); } catch (e) { log(`error: ${e.message}`); } running = false; pageCache.clear(); if (again) { again = false; go(); } };
  await go();
  watch(dirname(ACTION), (_, f) => { if (f && /^(action|feed)-output\.json$/.test(f)) { clearTimeout(timer); timer = setTimeout(() => { log(`${f} changed — re-verifying`); go(); }, 1500); } });
  log('watching shared/ for action-output.json / feed-output.json changes (Ctrl+C to stop)');
} else {
  const ok = await run();
  process.exit(ok ? 0 : 1);
}
