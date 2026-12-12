#!/usr/bin/env node
// City Hall Decoded — one flow:
//   sentence (+ city) -> Claude plans queries & official domains -> Tavily live search on gov sites
//   -> Claude restructures into the deck DATA contract (EN + ZH, one call)
//   -> verifier: every quote must appear verbatim in retrieved text, else the step is dropped
//   -> print JSON + save output.json
//
// Usage: node pipeline.js "I want to open a food truck" "Irvine, CA"
//        node pipeline.js "keep chickens in my backyard in Tustin"
import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import { tavily } from '@tavily/core';
import { writeFileSync } from 'node:fs';

const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const OUT = process.env.OUT || 'output.json';
const BLOCKED = ['cityofirvine.org']; // stale PDFs; city moved to cityofirvine.gov
const REMAP = { 'cityofirvine.org': 'cityofirvine.gov' };
const MAX_DOCS = 16, RAW_CHARS = 7000;

for (const k of ['ANTHROPIC_API_KEY', 'TAVILY_API_KEY']) {
  if (!process.env[k]) { console.error(`Missing ${k} in .env`); process.exit(1); }
}
const [sentence, cityArg] = process.argv.slice(2);
if (!sentence) { console.error('Usage: node pipeline.js "<what you want to do>" ["City, ST"]'); process.exit(1); }

const claude = new Anthropic();
const tv = tavily({ apiKey: process.env.TAVILY_API_KEY });
const t0 = Date.now();
const log = (m) => console.error(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isBlocked = (u) => BLOCKED.some((b) => host(u) === b || host(u).endsWith('.' + b));

// Structured outputs: JSON guaranteed to match the schema.
const strict = (x) => {
  if (Array.isArray(x)) return x.map(strict);
  if (!x || typeof x !== 'object') return x;
  const o = {};
  for (const [k, v] of Object.entries(x)) if (!['minItems', 'maxItems', 'description'].includes(k) || typeof v !== 'number' && k !== 'description' || k === 'description' && typeof v === 'string') o[k] = strict(v);
  delete o.minItems; delete o.maxItems;
  if (o.type === 'object') o.additionalProperties = false;
  return o;
};
async function callTool(name, description, schema, system, user, maxTokens, effort) {
  const res = await claude.messages.create({
    model: MODEL, max_tokens: maxTokens, system,
    output_config: { format: { type: 'json_schema', schema: strict(schema) }, ...(effort ? { effort } : {}) },
    messages: [{ role: 'user', content: user }],
  });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return JSON.parse(text); }
  catch { throw new Error(`Claude ${name}: unparseable output (stop_reason=${res.stop_reason}): ${text.slice(0, 300)}`); }
}

// ---------- 1. Plan: where to look ----------
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    city: { type: 'string', description: 'City, ST e.g. "Irvine, CA"' },
    county: { type: 'string' },
    state: { type: 'string' },
    state_abbr: { type: 'string', description: 'Two-letter lowercase, e.g. ca' },
    goal_en: { type: 'string', description: 'Short goal, e.g. "Open a food truck"' },
    domains: {
      type: 'object',
      properties: {
        city: { type: 'array', items: { type: 'string' } },
        county: { type: 'array', items: { type: 'string' } },
        state: { type: 'array', items: { type: 'string' } },
      },
      required: ['city', 'county', 'state'],
    },
    queries: {
      type: 'array', minItems: 3, maxItems: 6,
      items: {
        type: 'object',
        properties: { q: { type: 'string' }, level: { enum: ['city', 'county', 'state'] } },
        required: ['q', 'level'],
      },
    },
  },
  required: ['city', 'county', 'state', 'state_abbr', 'goal_en', 'domains', 'queries'],
};

async function plan() {
  return callTool('search_plan', 'Plan government web searches', PLAN_SCHEMA,
    `You plan live web searches of OFFICIAL government websites for a resident's goal.
Identify the city, its county and state. List the official website domains (bare hostnames, no https, no paths) for:
the city government, the county agencies relevant to the goal (e.g. environmental health, animal services), and the state agencies relevant to the goal.
Only official government-operated domains. Note: Irvine, CA uses cityofirvine.gov (never cityofirvine.org).
Then write 4-7 SHORT search queries (3-7 words, the way a resident would type into the agency's own site search, e.g. "business license application", "mobile food facility permit"), each tagged with the government level it targets, covering every permit, license, registration, inspection or rule the resident would need (zoning/municipal code, business license, health permit, state registration, etc. — whatever applies to THIS goal). Include one query for the FEE SCHEDULE of the main county/city permit, since fees are usually on a separate page or PDF.`,
    `Resident says: "${sentence}"${cityArg ? `\nCity: ${cityArg}` : ''}`, 1500, 'low');
}

// ---------- 2. Search ----------
async function search(q, domains, depth = 'advanced') {
  try {
    const r = await tv.search(q, {
      searchDepth: depth, maxResults: 5, chunksPerSource: 3,
      includeRawContent: 'markdown', ...(domains?.length ? { includeDomains: domains } : {}),
    });
    return r.results.filter((x) => !isBlocked(x.url));
  } catch (e) { log(`search failed "${q}": ${e.message}`); return []; }
}

const clean = (d) => d.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');

// Find the city's real official domain live (don't trust model memory — e.g. Irvine moved .org -> .gov).
async function discoverCityDomain(p, st) {
  const name = p.city.split(',')[0].trim().toLowerCase().replace(/\s+/g, '');
  const res = await search(`City of ${p.city} official city government website`, null, 'basic');
  const hit = res.map((r) => host(r.url)).find((h) => h.replace(/[-.]/g, '').includes(name) && /\.(gov|us|org)$/.test(h));
  return hit || null;
}

async function gather(p) {
  const st = (p.state_abbr || '').toLowerCase();
  for (const lvl of ['city', 'county', 'state']) p.domains[lvl] = p.domains[lvl].map(clean).map((d) => REMAP[d] || d).filter((d) => !BLOCKED.includes(d));
  const found = await discoverCityDomain(p, st);
  if (found && !p.domains.city.includes(found)) p.domains.city.unshift(found);
  log(`city domain(s): ${p.domains.city.join(', ') || 'NONE'}${found ? ` (live-discovered: ${found})` : ''}`);
  const official = new Set([...p.domains.city, ...p.domains.county, ...p.domains.state]);
  // Strict allowlist: planned/discovered official domains, or this state's .gov / .us hosts. No third parties, no other cities.
  const isOfficial = (u) => { const h = host(u); return !isBlocked(u) && ([...official].some((d) => h === d || h.endsWith('.' + d)) || (st && (h.endsWith(`.${st}.gov`) || h.endsWith(`.${st}.us`)))); };
  const rejected = new Set();

  const runs = p.queries.map(async ({ q, level }) => {
    let res = (await search(q, p.domains[level])).filter((x) => isOfficial(x.url));
    let mode = 'targeted';
    if (res.length < 2) { // fallback: search all official domains, then open search filtered to the allowlist
      const wide = await search(q, [...official]);
      const open = await search(`${q} ${p.city}`, null);
      for (const x of open) if (!isOfficial(x.url)) rejected.add(host(x.url));
      res = res.concat(wide.filter((x) => isOfficial(x.url)), open.filter((x) => isOfficial(x.url)));
      mode = 'fallback';
    }
    log(`"${q}" [${level}, ${mode}] -> ${res.length} gov results`);
    return res;
  });
  const byUrl = new Map();
  const all = (await Promise.all(runs)).flat();
  if (rejected.size) log(`rejected non-official domains: ${[...rejected].join(', ')}`);
  for (const r of all) {
    const prev = byUrl.get(r.url);
    if (!prev || r.score > prev.score) byUrl.set(r.url, r);
  }
  // Coverage first: the top 2 of EVERY query (so city/county/state all survive), then fill by score.
  const perQuery = await Promise.all(runs);
  const picked = new Map();
  for (const res of perQuery) for (const r of [...res].sort((a, b) => b.score - a.score).filter((r) => !picked.has(r.url)).slice(0, 2)) picked.set(r.url, byUrl.get(r.url));
  for (const r of [...byUrl.values()].sort((a, b) => b.score - a.score)) { if (picked.size >= MAX_DOCS) break; picked.set(r.url, r); }
  return [...picked.values()]
    .map((r, i) => ({
      id: `D${i + 1}`, url: r.url, domain: host(r.url), title: r.title,
      fullText: `${r.content || ''}\n\n${r.rawContent || ''}`,
      shown: `${r.content || ''}\n---\n${(r.rawContent || '').slice(0, RAW_CHARS)}`,
      hasRaw: !!r.rawContent,
    }));
}

// ---------- 3. Restructure (EN + ZH in one call) ----------
const STEP = {
  type: 'object',
  properties: {
    doc_id: { type: 'string', description: 'ID of the source document the quote is copied from, e.g. D3' },
    title_en: { type: 'string' }, title_zh: { type: 'string' },
    agency: { type: 'string' },
    where_en: { type: 'string' }, where_zh: { type: 'string' },
    bring_en: { type: 'array', items: { type: 'string' } }, bring_zh: { type: 'array', items: { type: 'string' } },
    cost: { type: 'string', description: 'Fee exactly as the source states it, e.g. "$410". Empty string if the sources do not state it.' },
    wait_en: { type: 'string', description: 'Processing time as the source states it. Empty string if not stated.' },
    wait_zh: { type: 'string' },
    quote: { type: 'string', description: 'VERBATIM sentence(s) copied character-for-character from the document text, supporting this step. 1-3 sentences.' },
  },
  required: ['doc_id', 'title_en', 'title_zh', 'agency', 'where_en', 'where_zh', 'bring_en', 'bring_zh', 'cost', 'wait_en', 'wait_zh', 'quote'],
};
const CARDS_SCHEMA = {
  type: 'object',
  properties: {
    goal_en: { type: 'string' }, goal_zh: { type: 'string' }, city: { type: 'string' },
    total_time_en: { type: 'string' }, total_time_zh: { type: 'string' },
    steps: { type: 'array', items: STEP },
  },
  required: ['goal_en', 'goal_zh', 'city', 'total_time_en', 'total_time_zh', 'steps'],
};

async function restructure(p, docs) {
  const corpus = docs.map((d) => `<document id="${d.id}" domain="${d.domain}" url="${d.url}" title="${d.title}">\n${d.shown}\n</document>`).join('\n\n');
  return callTool('action_cards', 'Emit the ordered action steps', CARDS_SCHEMA,
    `You turn official government web pages into an ordered checklist of action steps for a resident.
HARD RULES:
- Use ONLY the documents provided. Never use outside knowledge for fees, timelines, requirements, addresses or agencies.
- Every step needs a "quote" copied VERBATIM (character-for-character, no paraphrase, no ellipses, no added words) from ONE document, and that document's id in "doc_id". If you cannot quote a document supporting a step, omit the step.
- cost / wait_en: only if the document states it; copy the figure exactly. Otherwise use "" (empty string). Never estimate.
- bring_en: documents/items the source says to bring or submit; [] if not stated.
- Fee TABLES often have several columns for different fiscal years/effective dates. Today is ${new Date().toISOString().slice(0, 10)}. Use the column whose effective period covers today; if none does, use the most recent column whose period has started. Quote the whole table row (category text + figures) and write cost as the figure plus its period, e.g. "$780 (effective until 6/30/2027)". Pick the category that best matches the resident's goal and name it in the step.
- total_time_en: summarize only from waits stated in sources; if they don't add up to a clear total, say "Varies by agency — see each step".
- Order steps in the sequence a resident would actually do them (typically zoning/eligibility -> state/county permits -> city license -> inspection).
- The quote must itself state the fact the step relies on (the requirement, fee, or wait). Never use a heading, a lead-in like "submit the following:", or a sentence that only mentions the topic.
- 3 to 7 steps. Prefer the most specific page for each step.
- _zh fields: natural Simplified Chinese translations of the matching _en fields. Keep agency names, the quote, and dollar figures in English.`,
    `Resident's goal: "${sentence}"\nCity: ${p.city} (county: ${p.county}, state: ${p.state})\n\n${corpus}`, 12000);
}

// ---------- 4. Verify ----------
const norm = (s) => (s || '').toLowerCase()
  .replace(/[‘’‛′`]/g, "'").replace(/[“”‟″]/g, '"')
  .replace(/[‐-―−]/g, '-').replace(/ /g, ' ')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')          // markdown links -> text
  .replace(/[*_#>|`]/g, ' ').replace(/\\(.)/g, '$1')  // markdown formatting
  .replace(/\s+/g, ' ').trim();
const money = (s) => (s.match(/\$\s?[\d,]+(?:\.\d{2})?/g) || []).map((m) => m.replace(/\s|,/g, ''));
const numsIn = (s) => (s.match(/\d+(?:[.,]\d+)?/g) || []);

function verify(cards, docs) {
  const kept = [], dropped = [], flags = [];
  for (const s of cards.steps) {
    const doc = docs.find((d) => d.id === s.doc_id);
    const q = norm(s.quote);
    const hit = q.length >= 20 && (doc && norm(doc.fullText).includes(q) ? doc : docs.find((d) => norm(d.fullText).includes(q)));
    if (hit && /:\s*$/.test(s.quote.trim())) { dropped.push({ title: s.title_en, reason: 'quote is a lead-in, not a supporting statement', quote: s.quote }); continue; }
    if (!hit) { dropped.push({ title: s.title_en, reason: q.length < 20 ? 'quote too short' : 'quote not found verbatim in retrieved text', quote: s.quote }); continue; }
    const qn = norm(s.quote).replace(/,/g, '');
    const src = norm(s.quote + ' ' + hit.fullText);
    // A fee/wait is kept only if its text appears verbatim in the source, or every figure in it appears in the quote.
    const backed = (v) => {
      if (src.includes(norm(v))) return true;
      const m = money(v);  // fees: every dollar figure must be in the quote (dates/periods are labels)
      if (m.length) return m.every((x) => qn.includes(x.toLowerCase()));
      const n = numsIn(v);  // waits: every number must be in the quote
      return n.length > 0 && n.every((x) => qn.includes(x.replace(/,/g, '')));
    };
    if (s.cost && !backed(s.cost)) { flags.push(`"${s.title_en}": cost "${s.cost}" not supported by source -> marked not listed`); s.cost = ''; }
    if (s.wait_en && !backed(s.wait_en)) { flags.push(`"${s.title_en}": wait "${s.wait_en}" not supported by source -> marked not listed`); s.wait_en = ''; s.wait_zh = ''; }
    if (!s.cost) s.cost = `Not listed — confirm with ${s.agency}`;
    if (!s.wait_en) { s.wait_en = `Not listed — confirm with ${s.agency}`; s.wait_zh = `未列明 — 请向 ${s.agency} 确认`; }
    kept.push({
      title_en: s.title_en, title_zh: s.title_zh, agency: s.agency,
      where_en: s.where_en, where_zh: s.where_zh, bring_en: s.bring_en, bring_zh: s.bring_zh,
      cost: s.cost, wait_en: s.wait_en, wait_zh: s.wait_zh,
      quote: s.quote, source: hit.domain, source_url: hit.url,
    });
  }
  return { kept, dropped, flags };
}

function totals(steps) {
  let sum = 0, unlisted = 0;
  for (const s of steps) {
    const m = money(s.cost);
    if (m.length) sum += Math.max(...m.map((x) => parseFloat(x.slice(1))));
    else if (!/^(no charge|free|no fee)\b/i.test(s.cost.trim())) unlisted++;
  }
  const fmt = `$${sum.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return {
    total_cost: unlisted ? `${fmt}+` : fmt,
    total_cost_label_en: unlisted ? `Listed fees; ${unlisted} step(s) have unlisted fees` : 'Total of listed fees',
    total_cost_label_zh: unlisted ? `已列明费用；另有 ${unlisted} 个步骤费用未列明` : '已列明费用合计',
  };
}

// ---------- run ----------
const p = await plan();
log(`plan: ${p.city} / ${p.county} / ${p.state}; domains ${JSON.stringify(p.domains)}`);
const docs = await gather(p);
if (process.env.DEBUG_DOCS) writeFileSync("docs.json", JSON.stringify(docs, null, 2));
log(`retrieved ${docs.length} government documents (${docs.filter((d) => !d.hasRaw).length} snippet-only) from ${[...new Set(docs.map((d) => d.domain))].join(', ')}`);
if (!docs.length) { console.error('No government sources found — refusing to answer without sources.'); process.exit(2); }
const cards = await restructure(p, docs);
log(`Claude drafted ${cards.steps.length} steps`);
const { kept, dropped, flags } = verify(cards, docs);
for (const d of dropped) log(`DROPPED "${d.title}": ${d.reason}`);
for (const f of flags) log(`FLAG ${f}`);

const out = {
  goal_en: cards.goal_en, goal_zh: cards.goal_zh, city: cards.city,
  ...totals(kept),
  total_time_en: cards.total_time_en, total_time_zh: cards.total_time_zh,
  steps: kept,
  verified: `${kept.length} / ${cards.steps.length}`,
};
writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
log(`done — verified ${out.verified}, saved ${OUT}`);
