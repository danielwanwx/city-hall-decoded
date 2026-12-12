#!/usr/bin/env node
// City Hall Decoded — PULL pipeline (CONTRACT.md v1.0 ActionCard).
//   sentence -> Claude plan (city/county/state, official domains, agency queries)
//   -> Tavily: one broad discovery search, then targeted searches in parallel (official domains only)
//   -> Claude -> ActionCard JSON (+ optional _zh, source_domain, query)
//   -> validate in code (retry once on invalid JSON), verify quotes verbatim, drop failures
//   -> shared/action-output.json (mode live) + pipeline/cache/<slug>.json (mode cached)
// Fallback: --cached <slug>, or automatically on Tavily/Claude failure or timeout.
//
// Usage: node pipeline/run.js "I want to open a food truck in Irvine" ["Irvine, CA"]
//        node pipeline/run.js --cached irvine-food-truck
import 'dotenv/config';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateActionCard, norm, decodeEntities, hostOf, isBlockedUrl, isOfficialHost, UNKNOWN_WAIT } from './validate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const OUT = join(ROOT, 'shared', 'action-output.json');
const CACHE_DIR = join(HERE, 'cache');
const DEFAULT_CACHE = 'irvine-food-truck';
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const TIMEOUT_MS = Number(process.env.PIPELINE_TIMEOUT_MS || 90000);
const MAX_DOCS = 14, RAW_CHARS = 6000;
const REMAP = { 'cityofirvine.org': 'cityofirvine.gov' };

const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(1);
const log = (m) => console.error(`[${secs()}s] ${m}`);
const slugify = (s) => String(s).toLowerCase().replace(/,?\s+[a-z]{2}$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
// Never let a key value reach stdout/stderr.
const redact = (s) => { let t = String(s ?? ''); for (const k of ['ANTHROPIC_API_KEY', 'TAVILY_API_KEY', 'ELEVENLABS_API_KEY']) if (process.env[k]) t = t.split(process.env[k]).join('[REDACTED]'); return t.replace(/(sk-ant-|tvly-)[A-Za-z0-9_-]+/g, '$1[REDACTED]'); };

// ---------------- summary + fallback ----------------
function summarize(card, extra = {}) {
  const agencies = [...new Set(card.steps.map((s) => s.agency))];
  const sources = [...new Set(card.steps.map((s) => s.source_url))];
  console.log(`\n=== City Hall Decoded — ${card.mode.toUpperCase()} ===`);
  console.log(`Goal:      ${card.goal} (${card.city})`);
  console.log(`Steps:     ${card.steps.length} verified${extra.drafted ? ` (of ${extra.drafted} drafted)` : ''}`);
  card.steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.title} — ${s.agency} — ${s.fee_usd === null ? 'fee not listed' : '$' + s.fee_usd} — ${s.source_domain || hostOf(s.source_url)}`));
  console.log(`Agencies:  ${agencies.length} — ${agencies.join('; ')}`);
  console.log(`Total:     ${card.total_cost_usd === null ? 'no fees listed' : '$' + card.total_cost_usd}${card.steps.some((s) => s.fee_usd === null) && card.total_cost_usd !== null ? ' plus fees not listed' : ''}`);
  console.log(`Sources:   ${sources.length}`); sources.forEach((u) => console.log(`  - ${u}`));
  console.log(`Mode:      ${card.mode}${extra.cacheFile ? ` (cache: ${extra.cacheFile})` : ''}`);
  console.log(`Output:    shared/action-output.json`);
  console.log(`Elapsed:   ${secs()}s`);
}

function useCache(slug, reason) {
  const want = join(CACHE_DIR, `${slug}.json`);
  const file = existsSync(want) ? want : join(CACHE_DIR, `${DEFAULT_CACHE}.json`);
  if (reason) console.error(`\n!! LIVE PIPELINE FAILED: ${redact(reason)}\n!! Falling back to cache: ${file.replace(ROOT + '/', '')}${file !== want ? ` (no cache for "${slug}")` : ''}`);
  if (!existsSync(file)) { console.error(`No cache file ${file}. Available: ${existsSync(CACHE_DIR) ? readdirSync(CACHE_DIR).join(', ') : 'none'}`); process.exit(3); }
  const card = JSON.parse(readFileSync(file, 'utf8'));
  card.mode = 'cached';
  const errs = validateActionCard(card);
  if (errs.length) { console.error(`Cache file invalid:\n- ${errs.join('\n- ')}`); process.exit(4); }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(card, null, 2));
  summarize(card, { cacheFile: file.replace(ROOT + '/', '') });
  process.exit(reason ? 10 : 0); // nonzero when it was an automatic fallback, so scripts can tell
}

// ---------------- args ----------------
const argv = process.argv.slice(2);
if (argv[0] === '--cached') useCache(argv[1] || DEFAULT_CACHE);
const [sentence, cityArg] = argv;
if (!sentence) { console.error('Usage: node pipeline/run.js "<what you want to do>" ["City, ST"]\n       node pipeline/run.js --cached <slug>'); process.exit(1); }
const guessSlug = () => {
  const s = sentence.toLowerCase();
  const ins = [...s.matchAll(/\bin ([a-z]+(?: [a-z]+)?)\s*(?:,|\.|$|\bca\b)/g)];
  const city = (cityArg || (ins.length ? ins[ins.length - 1][1] : 'irvine')).split(',')[0].trim();
  const topic = s.replace(/^i (want|need|would like) to /, '').replace(/\bin [a-z ]+$/, '').replace(/\b(open|start|keep|get|a|an|my|in|the|run|have)\b/g, ' ');
  // Prefer an existing cache file for this city that shares a topic word (e.g. tustin-backyard-chickens).
  const words = topic.split(/[^a-z]+/).filter((w) => w.length > 3 && !city.includes(w)).map((w) => w.replace(/s$/, ''));
  const cslug = slugify(city);
  try {
    const hit = readdirSync(CACHE_DIR).map((f) => f.replace(/\.json$/, '')).find((f) => f.startsWith(cslug) && words.some((w) => f.includes(w)));
    if (hit) return hit;
    const any = readdirSync(CACHE_DIR).map((f) => f.replace(/\.json$/, '')).find((f) => words.filter((w) => f.includes(w)).length >= 2);
    if (any) return any;
  } catch {}
  return slugify(`${city} ${topic}`);
};

for (const k of ['ANTHROPIC_API_KEY', 'TAVILY_API_KEY']) if (!process.env[k]) useCache(guessSlug(), `missing ${k} in .env`);

const { default: Anthropic } = await import('@anthropic-ai/sdk');
const { tavily } = await import('@tavily/core');
const claude = new Anthropic({ timeout: 75000, maxRetries: 1 });
const tv = tavily({ apiKey: process.env.TAVILY_API_KEY });

// ---------------- Claude structured output ----------------
const strict = (x) => {
  if (Array.isArray(x)) return x.map(strict);
  if (!x || typeof x !== 'object') return x;
  const o = {};
  for (const [k, v] of Object.entries(x)) if (!['minItems', 'maxItems'].includes(k)) o[k] = strict(v);
  if (o.type === 'object') o.additionalProperties = false;
  return o;
};
async function callJSON(name, schema, system, messages, maxTokens, effort) {
  const res = await claude.messages.create({
    model: MODEL, max_tokens: maxTokens, system,
    output_config: { format: { type: 'json_schema', schema: strict(schema) }, ...(effort ? { effort } : {}) },
    messages,
  });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return { json: JSON.parse(text), text }; }
  catch { return { json: null, text, error: `unparseable JSON (stop_reason=${res.stop_reason})` }; }
}

// ---------------- 1. plan ----------------
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    city: { type: 'string', description: 'City, ST e.g. "Irvine, CA"' },
    county: { type: 'string' }, state: { type: 'string' },
    state_abbr: { type: 'string', description: 'two-letter lowercase, e.g. ca' },
    goal: { type: 'string', description: 'Short goal, e.g. "Open a food truck"' },
    domains: { type: 'array', items: { type: 'string' }, description: 'Official government hostnames (city, county agencies, state agencies) relevant to the goal' },
    searches: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          agency: { type: 'string', description: 'e.g. "City of Irvine Business License", "OC Health Care Agency Environmental Health", "CDTFA"' },
          requirement: { type: 'string', description: 'e.g. business license, mobile food facility permit, fee schedule' },
          q: { type: 'string', description: '3-8 word query a resident would type' },
          domains: { type: 'array', items: { type: 'string' }, description: '1-3 official hostnames for this agency' },
        },
        required: ['agency', 'requirement', 'q', 'domains'],
      },
    },
  },
  required: ['city', 'county', 'state', 'state_abbr', 'goal', 'domains', 'searches'],
};

async function plan() {
  const { json, error } = await callJSON('plan', PLAN_SCHEMA,
    `You plan live searches of OFFICIAL government websites for a resident's goal.
Identify the city (default Irvine, CA if none given), its county and state.
Write 5-7 targeted searches, ONE PER AGENCY + REQUIREMENT the resident actually needs for THIS goal, e.g. for a food business:
city zoning/planning + city business license; county environmental health permit (e.g. "mobile food facility permit"); county health FEE SCHEDULE; fire department permit if relevant; state seller's permit (CDTFA) / state registration; food handler card.
For animals: city municipal code limits, permits, county animal services. Only include agencies that apply.
Domains: bare official hostnames only (no https, no paths). Irvine, CA = cityofirvine.gov (NEVER cityofirvine.org). Orange County health = ochealthinfo.com; OC government = ocgov.com; CA tax = cdtfa.ca.gov.`,
    [{ role: 'user', content: `Resident says: "${sentence}"${cityArg ? `\nCity: ${cityArg}` : ''}` }], 2000, 'low');
  if (!json) throw new Error(`Claude plan: ${error}`);
  return json;
}

// ---------------- 2. search ----------------
let tavilyErrors = 0, tavilyCalls = 0;
async function search(q, domains, depth = 'advanced', max = 5) {
  tavilyCalls++;
  try {
    const r = await tv.search(q, {
      searchDepth: depth, maxResults: max, chunksPerSource: 3, includeRawContent: 'markdown',
      ...(domains?.length ? { includeDomains: domains } : {}), excludeDomains: ['cityofirvine.org'],
    });
    return r.results.filter((x) => !isBlockedUrl(x.url));
  } catch (e) { tavilyErrors++; log(`Tavily search failed "${q}": ${redact(e.message)}`); return []; }
}
const clean = (d) => { const h = String(d).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, ''); return REMAP[h] || h; };

async function gather(p) {
  const st = (p.state_abbr || 'ca').toLowerCase();
  const cityName = p.city.split(',')[0].trim();
  const planned = new Set(p.domains.concat(p.searches.flatMap((s) => s.domains)).map(clean).filter(Boolean));
  const allowed = new Set([...planned]);
  const isOfficial = (u) => {
    const h = hostOf(u);
    if (!h || isBlockedUrl(u)) return false;
    if ([...allowed].some((d) => h === d || h.endsWith('.' + d))) return isOfficialHost(h) || h.endsWith('.gov') || h.endsWith('.us') || /^cityof|^city|^ci\./.test(h) || h.endsWith('.org') && h.replace(/[-.]/g, '').includes(cityName.toLowerCase().replace(/\s+/g, ''));
    return isOfficialHost(h) && (h.endsWith(`.${st}.gov`) || h.endsWith(`.${st}.us`) || h.endsWith('.gov'));
  };

  // Broad discovery: find the live official city domain (model memory can be stale) + any strong official hits.
  const broad = await search(`City of ${p.city} official website ${p.goal}`, null, 'basic', 8);
  const cityKey = cityName.toLowerCase().replace(/\s+/g, '');
  const cityHost = broad.map((r) => hostOf(r.url)).find((h) => h.replace(/[-.]/g, '').includes(cityKey) && /\.(gov|us|org)$/.test(h) && !isBlockedUrl('https://' + h));
  if (cityHost) { allowed.add(cityHost); log(`discovery: city domain ${cityHost}`); }
  const rejected = new Set(broad.filter((r) => !isOfficial(r.url)).map((r) => hostOf(r.url)));
  log(`discovery: ${broad.length} results, ${broad.filter((r) => isOfficial(r.url)).length} official`);

  // Targeted searches, in parallel, one per agency/requirement.
  const perSearch = await Promise.all(p.searches.map(async (s) => {
    let doms = s.domains.map(clean).filter((d) => d && !isBlockedUrl('https://' + d));
    if (cityHost && /city|municipal|planning|zoning|business license|code/i.test(s.agency + ' ' + s.requirement) && !doms.includes(cityHost)) doms = [cityHost, ...doms];
    let res = (await search(s.q, doms)).filter((x) => isOfficial(x.url));
    if (res.length < 2) {
      const open = await search(`${s.q} ${p.city}`, null);
      for (const x of open) if (!isOfficial(x.url)) rejected.add(hostOf(x.url));
      res = res.concat(open.filter((x) => isOfficial(x.url)));
    }
    log(`"${s.q}" [${s.agency} / ${s.requirement}] -> ${res.length} official results`);
    return res;
  }));
  if (rejected.size) log(`rejected non-official: ${[...rejected].filter(Boolean).slice(0, 12).join(', ')}`);
  if (tavilyCalls && tavilyErrors === tavilyCalls) throw new Error('Tavily: every search failed');

  const byUrl = new Map();
  for (const r of [...broad.filter((r) => isOfficial(r.url)), ...perSearch.flat()]) {
    const u = r.url.replace(/^http:\/\//, 'https://');
    const prev = byUrl.get(u);
    if (!prev || r.score > prev.score) byUrl.set(u, { ...r, url: u });
  }
  // Coverage first: top 2 of every targeted search, then fill by score.
  const picked = new Map();
  for (const res of perSearch) for (const r of [...res].sort((a, b) => b.score - a.score).map((r) => byUrl.get(r.url.replace(/^http:\/\//, 'https://'))).filter((r) => r && !picked.has(r.url)).slice(0, 2)) picked.set(r.url, r);
  for (const r of [...byUrl.values()].sort((a, b) => b.score - a.score)) { if (picked.size >= MAX_DOCS) break; picked.set(r.url, r); }
  return [...picked.values()].slice(0, MAX_DOCS + 2).map((r, i) => ({
    id: `D${i + 1}`, url: r.url, domain: hostOf(r.url), title: r.title || '',
    fullText: `${r.title || ''}\n\n${r.content || ''}\n\n${r.rawContent || ''}`,
    shown: `${r.content || ''}\n---\n${(r.rawContent || '').slice(0, RAW_CHARS)}`,
  }));
}

// ---------------- 3. Claude -> ActionCard ----------------
const STEP = {
  type: 'object',
  properties: {
    doc_id: { type: 'string', description: 'Source document id, e.g. D3' },
    title: { type: 'string', description: 'Imperative, plain English, e.g. "Get a seller\'s permit"' }, title_zh: { type: 'string' },
    agency: { type: 'string' },
    where: { type: 'string', description: 'Where/how to do it (online portal, office, phone) per the source' }, where_zh: { type: 'string' },
    bring: { type: 'array', items: { type: 'string' } }, bring_zh: { type: 'array', items: { type: 'string' } },
    fee_usd: { type: ['number', 'null'], description: 'Fee in USD only if the quote itself states it; else null' },
    wait: { type: 'string', description: `Processing time as stated in the source, else exactly "${UNKNOWN_WAIT}"` }, wait_zh: { type: 'string' },
    action_label: { type: 'string', description: 'Short button label, 2-5 words, e.g. "Apply online"' }, action_label_zh: { type: 'string' },
    quote: { type: 'string', description: 'VERBATIM 1-2 sentences (<=300 chars) copied from the document, stating the requirement/fee' },
  },
  required: ['doc_id', 'title', 'title_zh', 'agency', 'where', 'where_zh', 'bring', 'bring_zh', 'fee_usd', 'wait', 'wait_zh', 'action_label', 'action_label_zh', 'quote'],
};
const CARD_SCHEMA = {
  type: 'object',
  properties: {
    goal: { type: 'string' }, goal_zh: { type: 'string' }, city: { type: 'string', description: 'City, ST' },
    summary_plain: { type: 'string', description: '1-2 plain sentences, 8th-grade reading level' }, summary_plain_zh: { type: 'string' },
    total_time: { type: 'string' }, total_time_zh: { type: 'string' },
    steps: { type: 'array', items: STEP },
  },
  required: ['goal', 'goal_zh', 'city', 'summary_plain', 'summary_plain_zh', 'total_time', 'total_time_zh', 'steps'],
};
const SYSTEM = () => `You turn official government web pages into an ordered checklist of action steps (an "ActionCard") for a resident.
HARD RULES:
- Use ONLY the provided documents. Never use outside knowledge for fees, timelines, requirements, addresses or agencies.
- Each step's "quote" is copied VERBATIM (character-for-character; no paraphrase, no ellipses, no added words, no markdown) from ONE document whose id goes in doc_id. Max 300 characters. It must itself state the fact the step relies on (requirement, fee, or wait) — never a heading or a lead-in ending in ":". If you cannot quote support, omit the step.
- fee_usd: a number only if your quote states that dollar figure for this step; otherwise null. Never estimate.
- Fee tables often have columns for several fiscal years. Today is ${new Date().toISOString().slice(0, 10)}: use the column whose effective period covers today. Quote the table row text containing the figure.
- wait: only if the source states a processing time; else exactly "${UNKNOWN_WAIT}" (wait_zh "请查看官方来源").
- bring: items the source says to bring/submit; [] if not stated.
- Cover every government level that applies (city, county health, state) — 5 to 7 steps, ordered as a resident would do them (zoning/eligibility -> state/county permits -> city license -> inspection).
- total_time: only from stated waits; otherwise "Varies by agency — check each step".
- summary_plain: 1-2 plain-English sentences on what the resident must do. Do NOT mention fees or totals (code adds the fee sentence).
- If the source says there is no charge, fee_usd = 0.
- FEES MATTER: when a fee schedule/table in the documents lists the fee for a step's permit or license, quote THAT row (category text + figures) for the step so fee_usd is supported. A permit step without a fee is acceptable only if no document states it.
- _zh fields: natural Simplified Chinese; keep agency names, quotes and dollar figures in English.`;

const docText = (docs) => docs.map((d) => `<document id="${d.id}" domain="${d.domain}" url="${d.url}" title="${d.title.replace(/"/g, "'")}">\n${d.shown}\n</document>`).join('\n\n');

function shapeErrors(j) {
  const e = [];
  if (!j || typeof j !== 'object') return ['not a JSON object'];
  for (const k of ['goal', 'city', 'summary_plain', 'total_time']) if (typeof j[k] !== 'string' || !j[k].trim()) e.push(`${k} must be non-empty string`);
  if (!Array.isArray(j.steps) || !j.steps.length) { e.push('steps must be a non-empty array'); return e; }
  j.steps.forEach((s, i) => {
    for (const k of ['doc_id', 'title', 'agency', 'where', 'wait', 'action_label', 'quote']) if (typeof s?.[k] !== 'string' || !s[k].trim()) e.push(`steps[${i}].${k} must be non-empty string`);
    if (!Array.isArray(s?.bring)) e.push(`steps[${i}].bring must be array`);
    if (!(s?.fee_usd === null || typeof s?.fee_usd === 'number')) e.push(`steps[${i}].fee_usd must be number or null`);
  });
  return e;
}

async function draft(p, docs) {
  const messages = [{ role: 'user', content: `Resident's sentence: "${sentence}"\nGoal: ${p.goal}\nCity: ${p.city} (county: ${p.county}, state: ${p.state})\n\n${docText(docs)}` }];
  let r = await callJSON('action_card', CARD_SCHEMA, SYSTEM(), messages, 10000, 'medium');
  let errs = r.json ? shapeErrors(r.json) : [r.error];
  if (errs.length) {
    log(`Claude JSON invalid (${errs.slice(0, 3).join('; ')}) — retrying once with errors`);
    messages.push({ role: 'assistant', content: r.text || '{}' }, { role: 'user', content: `Your JSON failed validation:\n- ${errs.join('\n- ')}\nReturn the corrected full JSON.` });
    r = await callJSON('action_card', CARD_SCHEMA, SYSTEM(), messages, 10000, 'medium');
    errs = r.json ? shapeErrors(r.json) : [r.error];
    if (errs.length) throw new Error(`Claude JSON still invalid after retry: ${errs.slice(0, 3).join('; ')}`);
  }
  return r.json;
}

// ---------------- 4. verify ----------------
const dollars = (s) => (String(s).match(/\$\s?[\d,]+(?:\.\d{1,2})?/g) || []).map((m) => Number(m.replace(/[$,\s]/g, '')));
function trimQuote(q) {
  q = q.trim();
  if (q.length <= 300) return q;
  const cut = q.slice(0, 300); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.'));
  return end > 40 ? cut.slice(0, end + 1) : cut.trim();
}
function verify(j, docs) {
  const kept = [], dropped = [];
  for (const s of j.steps) {
    let quote = trimQuote(decodeEntities(s.quote));
    const own = docs.find((d) => d.id === s.doc_id);
    const find = (qq) => { const q = norm(qq); return q.length < 20 ? null : (own && norm(own.fullText).includes(q) ? own : docs.find((d) => norm(d.fullText).includes(q))); };
    let hit = find(quote);
    if (!hit) { // salvage: keep the longest sentence/segment of the quote that IS verbatim in a source (still exact text)
      const parts = decodeEntities(s.quote).split(/(?<=[.!?])\s+|\s+[—–]\s+|\s*\|\s*/).map((x) => x.trim()).filter((x) => x.length >= 40).sort((a, b) => b.length - a.length);
      for (const part of parts) { const h = find(trimQuote(part)); if (h) { log(`SALVAGED "${s.title}": kept verbatim segment of quote`); hit = h; quote = trimQuote(part); break; } }
    }
    const q = norm(quote);
    if (!hit) { dropped.push(`"${s.title}": ${q.length < 20 ? 'quote too short' : 'quote not found verbatim'}`); continue; }
    if (/:\s*$/.test(quote)) { dropped.push(`"${s.title}": quote is a lead-in`); continue; }
    let fee = typeof s.fee_usd === 'number' && Number.isFinite(s.fee_usd) && s.fee_usd >= 0 ? s.fee_usd : null;
    // Expired fiscal-year schedule (e.g. "FY 25-26 FEE SCHEDULE" quoted in FY 26-27): switch to the same row in a
    // retrieved multi-year table ("Effective until" columns) if there is one; otherwise the fee is not shown (stale).
    const fy = decodeEntities(hit.fullText).slice(0, 3000).match(/\bFY\s*(\d{2})\s*[-–\/]\s*(\d{2})\b/i);
    if (fee !== null && fy && new Date(2000 + +fy[2], 5, 30, 23, 59) < new Date()) {
      const cat = quote.replace(/\$\s?[\d,]+(?:\.\d{1,2})?\*?/g, '').replace(/[|\s]+$/, '').trim();
      const esc = cat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      let alt = null;
      if (cat.length >= 15) for (const d of docs) {
        if (d === hit) continue;
        const txt = decodeEntities(d.fullText);
        const m = /effective\s+until/i.test(txt) && txt.match(new RegExp(esc + '(?:\\s*\\|?\\s*\\$\\s?[\\d,]+(?:\\.\\d{1,2})?\\*?){2,}', 'i'));
        if (m) { alt = { d, q: trimQuote(m[0].trim()) }; break; }
      }
      if (alt) { log(`FIX "${s.title}": FY ${fy[1]}-${fy[2]} schedule has expired -> using multi-year table ${alt.d.url}`); hit = alt.d; quote = alt.q; }
      else { log(`FLAG "${s.title}": fee $${fee} is from an expired FY ${fy[1]}-${fy[2]} schedule -> null`); fee = null; }
    }
    // Multi-year fee table: if the doc's "Effective until <date>" headers line up with the figures in the quoted row,
    // pick the column whose period covers today (deterministic; overrides the model's choice).
    const figs = dollars(quote);
    if (figs.length >= 2) {
      const dates = [...decodeEntities(hit.fullText).matchAll(/effective\s+until\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/gi)].map((m) => new Date(+m[3], +m[1] - 1, +m[2], 23, 59));
      const uniq = dates.filter((d, i) => i === 0 || d > dates[i - 1]).slice(0, figs.length);
      if (uniq.length === figs.length) {
        const idx = uniq.findIndex((d) => d >= new Date());
        const pick = figs[idx === -1 ? figs.length - 1 : idx];
        if (pick !== fee) log(`FIX "${s.title}": fee column for today -> $${pick} (model said ${fee === null ? 'null' : '$' + fee})`);
        fee = pick;
      }
    }
    if (fee === 0 && /no (charge|fee|cost)|exempt from (fee|charge)|free of charge|\bfree\b/i.test(quote)) { /* explicit no-fee */ }
    else if (fee !== null && !dollars(quote).some((d) => Math.abs(d - fee) < 0.005)) { log(`FLAG "${s.title}": fee $${fee} not in quote -> null`); fee = null; }
    let wait = (s.wait || '').trim(), wait_zh = s.wait_zh;
    const nums = wait.match(/\d+/g) || [];
    if (!wait || /not (listed|stated)|unknown|check official|varies/i.test(wait) || (nums.length && !nums.every((n) => norm(quote + ' ' + hit.fullText).includes(n)))) {
      if (wait && wait !== UNKNOWN_WAIT) log(`FLAG "${s.title}": wait "${wait}" -> "${UNKNOWN_WAIT}"`);
      wait = UNKNOWN_WAIT; wait_zh = '请查看官方来源';
    }
    kept.push({
      title: s.title, title_zh: s.title_zh, agency: s.agency, where: s.where, where_zh: s.where_zh,
      bring: s.bring.filter((x) => typeof x === 'string'), bring_zh: (s.bring_zh || []).filter((x) => typeof x === 'string'),
      fee_usd: fee, wait, wait_zh, action_label: s.action_label, action_label_zh: s.action_label_zh,
      source_url: hit.url, source_domain: hit.domain, quote,
    });
  }
  return { kept, dropped };
}

// ---------------- run ----------------
async function live() {
  const p = await plan();
  p.domains = p.domains.map(clean); p.searches = p.searches.slice(0, 8);
  if (!p.searches.some((x) => /fee/i.test(x.q))) { const h = p.searches.find((x) => /health|permit/i.test(x.agency + x.requirement)) || p.searches[0]; p.searches.push({ agency: h.agency, requirement: 'fee schedule', q: `${p.county} ${h.requirement} fee schedule`, domains: h.domains }); }
  log(`plan: ${p.city} / ${p.county} / ${p.state} — ${p.searches.length} targeted searches`);
  const docs = await gather(p);
  log(`retrieved ${docs.length} official docs from ${[...new Set(docs.map((d) => d.domain))].join(', ')}`);
  if (!docs.length) throw new Error('no official government sources found');
  const j = await draft(p, docs);
  log(`Claude drafted ${j.steps.length} steps`);
  const { kept, dropped } = verify(j, docs);
  for (const d of dropped) log(`DROPPED ${d}`);
  if (!kept.length) throw new Error('no step survived quote verification');

  const known = kept.filter((s) => s.fee_usd !== null);
  const total = known.length ? Math.round(known.reduce((a, s) => a + s.fee_usd, 0) * 100) / 100 : null;
  let summary = j.summary_plain.trim().replace(/\.?$/, '.'), summary_zh = (j.summary_plain_zh || '').trim();
  const fmt = total === null ? '' : `$${total.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (total === null) { summary += ' No fees are listed in the official sources — check each agency.'; summary_zh += ' 官方来源未列明费用——请向各机构确认。'; }
  else if (total === 0 && known.length < kept.length) { summary += ' Listed fees: $0 (no charge), plus fees not listed.'; summary_zh += ' 已列明费用：$0（免费），另有未列明费用。'; }
  else if (known.length < kept.length) { summary += ` Listed fees total ${fmt}, plus fees not listed.`; summary_zh += ` 已列明费用合计 ${fmt}，另有未列明费用。`; }
  else { summary += ` Listed fees total ${fmt}.`; summary_zh += ` 已列明费用合计 ${fmt}。`; }
  const card = {
    query: sentence, goal: j.goal, goal_zh: j.goal_zh, city: j.city || p.city,
    summary_plain: summary, summary_plain_zh: summary_zh,
    total_cost_usd: total, total_time: j.total_time, total_time_zh: j.total_time_zh,
    steps: kept, verified_steps: kept.length, generated_at: new Date().toISOString(), mode: 'live',
  };
  const errs = validateActionCard(card, { corpus: docs.map((d) => d.fullText) });
  if (errs.length) throw new Error(`final ActionCard failed validation: ${errs.join('; ')}`);
  return { card, drafted: j.steps.length, p };
}

let timer;
try {
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`timed out after ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS); });
  const { card, drafted, p } = await Promise.race([live(), timeout]);
  clearTimeout(timer);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(card, null, 2));
  const slug = slugify(`${p.city.split(',')[0]} ${p.goal.replace(/^(open|start|get|keep|run|have|raise|operate)( an?| my)?\s+/i, '').replace(/\bin\b.*$/i, '')}`);
  mkdirSync(CACHE_DIR, { recursive: true });
  // Keep the better result in cache (demo fallback must not regress): score = verified steps + steps with a known fee.
  const cfile = join(CACHE_DIR, `${slug}.json`);
  const score = (c) => c.steps.length + c.steps.filter((s) => s.fee_usd !== null).length;
  let prev = null; try { prev = JSON.parse(readFileSync(cfile, 'utf8')); } catch {}
  const better = !prev || validateActionCard(prev).length || score(card) >= score(prev) || process.env.FORCE_CACHE;
  if (better) writeFileSync(cfile, JSON.stringify({ ...card, mode: 'cached' }, null, 2));
  summarize(card, { drafted });
  console.log(`Cached:    pipeline/cache/${slug}.json${better ? '' : ' (kept existing — it scored higher)'}`);
  process.exit(0);
} catch (e) {
  clearTimeout(timer);
  useCache(guessSlug(), e?.message || String(e));
}
