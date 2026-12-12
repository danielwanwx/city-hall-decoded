#!/usr/bin/env node
// PUSH layer: current official Irvine announcements -> plain-language FeedCards (CONTRACT.md v1.0).
//   Tavily (official domains, last month first) -> Claude structures 4-6 items (EN + _zh)
//   -> code checks: quote verbatim in fetched text, deadline backed by source, not stale, official domain
//   -> shared/feed-output.json (mode "live") + verifier/cache/feed-irvine.json (mode "cached")
// Usage: node verifier/feed.js            live run (falls back to cache on failure)
//        node verifier/feed.js --cached   restore cached feed into shared/feed-output.json
import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate, isOfficialHost } from './validate.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'shared', 'feed-output.json');
const CACHE = join(ROOT, 'verifier', 'cache', 'feed-irvine.json');
const DOCS_DUMP = join(ROOT, 'verifier', 'cache', 'feed-irvine-docs.json'); // retrieved text, for audit/verify
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const CITY = 'Irvine, CA';
const t0 = Date.now();
const log = (m) => console.error(`[feed ${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);

function writeOut(obj) { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, JSON.stringify(obj, null, 2) + '\n'); }
function restoreCache(reason) {
  if (!existsSync(CACHE)) { console.error(`No cache at ${CACHE}${reason ? ` (${reason})` : ''}`); process.exit(1); }
  const c = JSON.parse(readFileSync(CACHE, 'utf8'));
  c.mode = 'cached';
  const { errors } = validate(c, 'feed');
  if (errors.length) { console.error('Cached feed is invalid:\n' + errors.join('\n')); process.exit(1); }
  writeOut(c);
  log(`restored cached feed (${c.items.length} items, generated ${c.generated_at})${reason ? ` — ${reason}` : ''} -> shared/feed-output.json`);
  process.exit(0);
}
if (process.argv.includes('--cached')) restoreCache();

for (const k of ['ANTHROPIC_API_KEY', 'TAVILY_API_KEY']) if (!process.env[k]) restoreCache(`missing ${k}`);
const { default: Anthropic } = await import('@anthropic-ai/sdk');
const { tavily } = await import('@tavily/core');
const claude = new Anthropic();
const tv = tavily({ apiKey: process.env.TAVILY_API_KEY });

const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const norm = (s) => (s || '').toLowerCase()
  .replace(/[‘’‛′`]/g, "'").replace(/[“”‟″]/g, '"')
  .replace(/[‐-―−]/g, '-').replace(/ /g, ' ')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[*_#>|`]/g, ' ').replace(/\\(.)/g, '$1')
  .replace(/\s+/g, ' ').trim();

// ---------- 1. Search official sources ----------
const OFFICIAL = ['cityofirvine.gov', 'irvinepd.gov', 'ocpl.org', 'ocgov.com', 'ochealthinfo.com', 'ocsheriff.gov', 'octa.net', 'ocfa.org'];
const QUERIES = [
  { q: 'Irvine senior center older adults holiday event', hint: 'event' },
  { q: 'Irvine community event December register', hint: 'event' },
  { q: 'Irvine Police Department DUI checkpoint news release', hint: 'alert', domains: ['irvinepd.gov'] },
  { q: 'Irvine Police news release December', hint: 'alert', domains: ['irvinepd.gov'] },
  { q: 'free paper shredding event Lakeview Senior Center', hint: 'event' },
  { q: 'Irvine sustainability events free compost residents', hint: 'event' },
  { q: 'Irvine rain storm sandbags emergency alerts', hint: 'alert' },
  { q: 'City of Irvine accepting applications deadline', hint: 'deadline' },
  { q: 'Irvine applications due December January', hint: 'deadline' },
  { q: 'Irvine road construction lane closure traffic', hint: 'road' },
  { q: 'Irvine street improvement project construction begins', hint: 'road' },
  { q: 'Irvine library holiday hours closure', hint: 'event' },
];
// Standing official listing pages that carry current announcements (always fetched via Tavily extract).
const SEED_URLS = [
  { url: 'https://cityofirvine.gov/sustainability/events', hint: 'event' },
  { url: 'https://cityofirvine.gov/older-adult-services/special-events', hint: 'event' },
  { url: 'https://irvinepd.gov/news-and-information', hint: 'alert' },
];
// Listing/landing pages are not announcements.
const SKIP_PATH = /^\/?(index\.php)?\/?$|\/(press-release|calendar-of-events)\/?$|\/news-media\/?$/;

async function search(q, timeRange, domains = OFFICIAL) {
  try {
    const r = await tv.search(q, {
      searchDepth: 'advanced', maxResults: 6, chunksPerSource: 3, includeRawContent: 'markdown',
      includeDomains: domains, ...(timeRange ? { timeRange } : {}),
    });
    return r.results;
  } catch (e) { log(`search failed "${q}": ${e.message}`); return []; }
}

function trimNav(md) {
  // City pages start with ~3k chars of navigation; keep from the page title/breadcrumb onward.
  const i = md.indexOf('## Breadcrumb');
  return i > 0 ? md.slice(Math.max(0, i - 300)) : md;
}

async function gather() {
  const byUrl = new Map();
  const rejected = new Set();
  await Promise.all(QUERIES.map(async ({ q, hint, domains }) => {
    let res = await search(q, 'month', domains);
    if (res.length < 2) res = res.concat(await search(q, 'year', domains));
    let n = 0;
    for (const r of res) {
      const h = host(r.url);
      if (!isOfficialHost(h)) { rejected.add(h); continue; }
      let path = ''; try { path = new URL(r.url).pathname; } catch {}
      if (SKIP_PATH.test(path)) continue;
      const key = r.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/index\.php/, '').replace(/\/$/, '');
      const prev = byUrl.get(key);
      if (!prev || r.score > prev.score) byUrl.set(key, { ...r, hint }); n++;
    }
    log(`"${q}" -> ${n} official results`);
  }));
  if (rejected.size) log(`rejected non-official domains: ${[...rejected].join(', ')}`);
  for (const sd of SEED_URLS) { const key = sd.url.replace(/^https?:\/\/(www\.)?/, ''); if (!byUrl.has(key)) byUrl.set(key, { url: sd.url, title: '', content: '', score: 0.99, hint: sd.hint }); }
  // Enrich results that came back without page text (search snippet only) using Tavily extract.
  const ranked = [...byUrl.values()].sort((a, b) => b.score - a.score).slice(0, 24);
  const thin = ranked.filter((r) => ((r.rawContent || '').length + (r.content || '').length) < 800).map((r) => r.url);
  const batches = []; for (let i = 0; i < thin.length; i += 5) batches.push(thin.slice(i, i + 5));
  await Promise.all(batches.map(async (b) => {
    try {
      const ex = await tv.extract(b, { format: 'markdown', extractDepth: 'basic', timeout: 45 });
      for (const x of ex.results) { const r = ranked.find((y) => y.url === x.url); if (r) { r.rawContent = x.rawContent; r.title = r.title || x.title || ''; } }
      log(`extracted ${ex.results.length}/${b.length} thin pages`);
    } catch (e) { log(`extract failed (${b.length} pages): ${e.message}`); }
  }));
  const docs = ranked.filter((r) => /page you are looking for was either removed/i.test(r.rawContent || '') === false && ((r.rawContent || '').length + (r.content || '').length) >= 200).slice(0, 22).map((r, i) => {
    const raw = r.rawContent || '';
    return {
      id: `D${i + 1}`, url: r.url.replace('/index.php/', '/'), domain: host(r.url), title: r.title, hint: r.hint,
      published: r.publishedDate || '',
      fullText: `${r.content || ''}\n\n${raw}`,
      shown: `${r.content || ''}\n---\n${trimNav(raw).slice(0, 5000)}`,
    };
  });
  return docs;
}

// ---------- 2. Claude structures ----------
const strict = (x) => {
  if (Array.isArray(x)) return x.map(strict);
  if (!x || typeof x !== 'object') return x;
  const o = {};
  for (const [k, v] of Object.entries(x)) if (k !== 'minItems' && k !== 'maxItems') o[k] = strict(v);
  if (o.type === 'object') o.additionalProperties = false;
  return o;
};
const ITEM = {
  type: 'object',
  properties: {
    doc_id: { type: 'string', description: 'Document id the quote is copied from, e.g. D4' },
    type: { enum: ['event', 'alert', 'deadline', 'road'] },
    title_plain: { type: 'string', description: 'Plain-language headline, <= 70 chars, 6th-grade reading level' },
    what: { type: 'string', description: '1-2 plain sentences: what is happening' },
    when: { type: 'string', description: 'Date/time exactly as the source gives it; "Ongoing" or "See official source" if not stated' },
    where: { type: 'string', description: 'Place as the source gives it; "Citywide" or "See official source" if not stated' },
    why_it_matters: { type: 'string', description: '1 sentence: why a resident (especially older or immigrant residents) should care' },
    action_label: { type: 'string', description: 'Short button text, e.g. "RSVP", "Get sandbags", "Apply by Jan 9", "Plan a detour"' },
    deadline: { type: 'string', description: 'Deadline exactly as stated in the source (e.g. "January 9, 2027"). Empty string if the source states no deadline.' },
    event_start_iso: { type: 'string', description: 'YYYY-MM-DD start date if the source states one, else ""' },
    event_end_iso: { type: 'string', description: 'YYYY-MM-DD last day this is relevant (event day, deadline, end of closure) if stated, else "". If a time window crosses midnight (e.g. 7 p.m. to 2 a.m.), use the NEXT day.' },
    event_end_time: { type: 'string', description: 'HH:MM (24h, Pacific) when it ends on event_end_iso, if the source states an end time; else ""' },
    quote: { type: 'string', description: 'VERBATIM 1-2 sentences copied character-for-character from the document body that state the key fact (date/deadline/closure). <= 250 chars. No ellipses.' },
    title_plain_zh: { type: 'string' }, what_zh: { type: 'string' }, when_zh: { type: 'string' }, where_zh: { type: 'string' },
    why_it_matters_zh: { type: 'string' }, action_label_zh: { type: 'string' },
  },
  required: ['doc_id', 'type', 'title_plain', 'what', 'when', 'where', 'why_it_matters', 'action_label', 'deadline', 'event_start_iso', 'event_end_iso', 'event_end_time', 'quote',
    'title_plain_zh', 'what_zh', 'when_zh', 'where_zh', 'why_it_matters_zh', 'action_label_zh'],
};
const SCHEMA = { type: 'object', properties: { items: { type: 'array', items: ITEM } }, required: ['items'] };

async function structure(docs, today) {
  const corpus = docs.map((d) => `<document id="${d.id}" url="${d.url}" title="${(d.title || '').replace(/"/g, "'")}" search_hint="${d.hint}"${d.published ? ` published="${d.published}"` : ''}>\n${d.shown}\n</document>`).join('\n\n');
  const res = await claude.messages.create({
    model: MODEL, max_tokens: 9000,
    system: `You are the PUSH feed editor for "City Hall Decoded", which turns official City of Irvine announcements into plain-language alert cards for residents (many are older adults or limited-English speakers).
Today is ${today}. Choose 8-9 candidate announcements, best first, from the documents (the code will verify them and keep the best 4-6). Aim for a mix:
- event: a senior / older-adult or community event that is still upcoming (if any document lists an upcoming event at a senior center or for older adults, include it as a candidate)
- alert: a police / public-safety or weather-safety notice
- deadline: something residents must do by a stated date (application, registration, comment period)
- road: a road / construction / traffic change
HARD RULES:
- Use ONLY the documents. Never use outside knowledge. Never invent dates, fees, deadlines, places or alerts.
- Prefer items that are still upcoming or ongoing (today or later) and genuinely useful this week; a police/public-safety item should be a current notice (e.g. a checkpoint, closure, safety warning), not an old arrest report.
- Skip anything whose date has already passed before ${today}, and skip old news (e.g. arrests from past years, COVID-era notices, staff appointments, awards).
- "quote": copy 1-2 sentences VERBATIM from the document body (character-for-character, same punctuation, no ellipses, no added words), <= 250 characters, and it must itself state the key fact of the card (the date, deadline, closure or instruction). Not a heading or a navigation link.
- "deadline": only if the document states one; copy its wording. Otherwise "".
- Plain language: short sentences, no jargon. Do not exaggerate urgency.
- _zh fields: natural Simplified Chinese translations of the matching English fields (keep proper names like street names / "Great Park" in English if natural).`,
    output_config: { format: { type: 'json_schema', schema: strict(SCHEMA) } },
    messages: [{ role: 'user', content: `City: ${CITY}\n\n${corpus}` }],
  });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return JSON.parse(text).items; } catch { throw new Error(`Claude output unparseable (stop_reason=${res.stop_reason}): ${text.slice(0, 200)}`); }
}

// ---------- 3. Check every candidate ----------
const numsIn = (s) => (s.match(/\d+/g) || []);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function check(c, docs, today) {
  const doc = docs.find((d) => d.id === c.doc_id);
  const q = norm(c.quote);
  if (q.length < 20) return 'quote too short';
  if (c.quote.length > 300) return 'quote > 300 chars';
  const hit = doc && norm(doc.fullText).includes(q) ? doc : docs.find((d) => norm(d.fullText).includes(q));
  if (!hit) return 'quote not found verbatim in fetched source';
  if (!isOfficialHost(hit.domain)) return `unofficial domain ${hit.domain}`;
  c._doc = hit;
  if (c.deadline) {
    const src = norm(hit.fullText);
    const nums = numsIn(c.deadline).filter((n) => n.length <= 4);
    const months = MONTHS.filter((m) => norm(c.deadline).includes(m.slice(0, 3)));
    const ok = (src.includes(norm(c.deadline))) || (nums.every((n) => src.includes(n)) && months.every((m) => src.includes(m) || src.includes(m.slice(0, 3) + '.')));
    if (!ok) return `deadline "${c.deadline}" not supported by source`;
  }
  const end = c.event_end_iso || c.event_start_iso;
  if (/^\d{4}-\d{2}-\d{2}$/.test(end) && end < today) return `stale: ended ${end}`;
  // Same-day item whose stated end time has passed (or will pass before the 14:00 demo window ends).
  if (end === today && /^\d{2}:\d{2}$/.test(c.event_end_time || '') && c.event_end_time < nowHHMM()) return `stale: ended today at ${c.event_end_time}`;
  return null;
}

function nowHHMM() {
  const t = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hour12: false });
  const demo = process.env.FEED_MIN_TIME || '15:00'; // keep cards valid through the demo; override with FEED_MIN_TIME
  return t > demo ? t : demo;
}

function pick(cands) {
  const order = ['event', 'alert', 'deadline', 'road'];
  const out = [];
  const senior = (c) => /senior|older adult/i.test(`${c.where} ${c.what} ${c.title_plain}`);
  // One of each type first (a senior-center event preferred), then fill to 6 with at most 2 per type, one card per source page.
  const ev = cands.find((x) => x.type === 'event' && senior(x));
  if (ev) out.push(ev);
  for (const t of order) { if (out.some((o) => o.type === t)) continue; const c = cands.find((x) => x.type === t && !out.some((o) => o._doc.url === x._doc.url)); if (c) out.push(c); }
  for (const c of cands) {
    if (out.length >= 6) break;
    if (out.includes(c) || out.some((o) => o._doc.url === c._doc.url) || out.filter((o) => o.type === c.type).length >= 2) continue;
    out.push(c);
  }
  out.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  return out.slice(0, 6);
}

function toFeedItem(c) {
  return {
    type: c.type, title_plain: c.title_plain, what: c.what, when: c.when, where: c.where,
    why_it_matters: c.why_it_matters, action_label: c.action_label,
    deadline: c.deadline ? c.deadline : null,
    source_url: c._doc.url, quote: c.quote,
    source_domain: c._doc.domain,
    title_plain_zh: c.title_plain_zh, what_zh: c.what_zh, when_zh: c.when_zh, where_zh: c.where_zh,
    why_it_matters_zh: c.why_it_matters_zh, action_label_zh: c.action_label_zh,
  };
}

// ---------- run ----------
try {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const docs = await gather();
  log(`retrieved ${docs.length} official documents from ${[...new Set(docs.map((d) => d.domain))].join(', ')}`);
  if (docs.length < 3) throw new Error('too few official documents');
  const cands = await structure(docs, today);
  log(`Claude proposed ${cands.length} candidates`);
  const ok = [];
  for (const c of cands) {
    const why = check(c, docs, today);
    if (why) log(`DROPPED [${c.type}] "${c.title_plain}": ${why}`); else ok.push(c);
  }
  const chosen = pick(ok);
  log(`kept ${chosen.length}: ${chosen.map((c) => c.type).join(', ')}`);
  if (chosen.length < 3) throw new Error(`only ${chosen.length} verified items`);
  const feed = { items: chosen.map(toFeedItem), city: CITY, generated_at: new Date().toISOString(), mode: 'live' };
  const { errors } = validate(feed, 'feed');
  if (errors.length) throw new Error('generated feed failed validation:\n' + errors.join('\n'));
  writeOut(feed);
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify({ ...feed, mode: 'cached' }, null, 2) + '\n');
  writeFileSync(DOCS_DUMP, JSON.stringify(docs.map(({ id, url, domain, title, published, fullText }) => ({ id, url, domain, title, published, fullText })), null, 2));
  console.log(JSON.stringify(feed, null, 2));
  log('done -> shared/feed-output.json (live) + verifier/cache/feed-irvine.json (cached)');
} catch (e) {
  log(`live run failed: ${e.message}`);
  restoreCache('live run failed');
}
