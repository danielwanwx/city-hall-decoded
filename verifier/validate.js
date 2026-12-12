#!/usr/bin/env node
// Zero-dependency validator for City Hall Decoded contract JSON (CONTRACT.md v1.0).
// Usage: node verifier/validate.js <file.json> [--type action|feed]
// Auto-detects ActionCard (has "steps") vs FeedCard (has "items"). Exit 0 = valid, 1 = invalid.
// Also importable: import { validate, detectType } from './validate.js'
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAX_QUOTE = 300;
const FEED_TYPES = ['event', 'alert', 'deadline', 'road'];
const MODES = ['live', 'cached'];
const BLOCKED_HOSTS = ['cityofirvine.org'];
// Official-domain heuristic (CONTRACT.md "Official domains only"). Shared with verify.js.
export const OFFICIAL_SUFFIXES = ['.gov', '.ca.us', '.us', '.edu'];
export const OFFICIAL_HOSTS = ['tustinca.org', 'yourirvine.org', 'iusd.org', 'tusd.org', 'ivc.edu', 'ocgov.com', 'ochealthinfo.com', 'ocpl.org', 'ocsheriff.gov', 'iusd.org', 'ocfa.org', 'octa.net', 'ocsd.org', 'ocparks.com', 'oc.ca.gov', 'ocvote.gov', 'ocpublicworks.com', 'ocwaste.com', 'irvineranch.water', 'irwd.com', 'mwdoc.com', 'ocsan.gov'];
export function isOfficialHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^www\./, '');
  if (!h || BLOCKED_HOSTS.some((b) => h === b || h.endsWith('.' + b))) return false;
  return OFFICIAL_SUFFIXES.some((s) => h.endsWith(s)) || OFFICIAL_HOSTS.some((d) => h === d || h.endsWith('.' + d));
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

export function detectType(obj) {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    if (Array.isArray(obj.steps) || 'steps' in obj || 'goal' in obj) return 'action';
    if (Array.isArray(obj.items) || 'items' in obj) return 'feed';
  }
  return null;
}

function kind(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

export function validate(obj, forcedType) {
  const errors = [];
  const warnings = [];
  const type = forcedType || detectType(obj);
  const err = (path, msg) => errors.push(`${path}: ${msg}`);

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { type, errors: ['root: must be a JSON object'], warnings };
  }
  if (!type) return { type, errors: ['root: cannot detect type — expected "steps" (ActionCard) or "items" (FeedCard)'], warnings };

  const str = (o, k, path, { nonEmpty = true } = {}) => {
    if (!(k in o)) return err(`${path}.${k}`, 'missing required string');
    if (typeof o[k] !== 'string') return err(`${path}.${k}`, `must be string, got ${kind(o[k])}`);
    if (nonEmpty && !o[k].trim()) err(`${path}.${k}`, 'must not be empty');
  };
  const strOrNull = (o, k, path) => {
    if (!(k in o)) return err(`${path}.${k}`, 'missing required field (string or null)');
    if (o[k] !== null && typeof o[k] !== 'string') err(`${path}.${k}`, `must be string or null, got ${kind(o[k])}`);
  };
  const numOrNull = (o, k, path) => {
    if (!(k in o)) return err(`${path}.${k}`, 'missing required field (number or null)');
    if (o[k] !== null && (typeof o[k] !== 'number' || !Number.isFinite(o[k]))) err(`${path}.${k}`, `must be number or null, got ${kind(o[k])}${typeof o[k] === 'string' ? ` ("${o[k]}") — use a number, not a string` : ''}`);
    else if (typeof o[k] === 'number' && o[k] < 0) err(`${path}.${k}`, 'must not be negative');
  };
  const sourceUrl = (o, path) => {
    str(o, 'source_url', path);
    if (typeof o.source_url !== 'string' || !o.source_url) return;
    let u;
    try { u = new URL(o.source_url); } catch { return err(`${path}.source_url`, `not a valid URL: "${o.source_url}"`); }
    if (u.protocol !== 'https:') err(`${path}.source_url`, `must be https, got "${u.protocol}"`);
    const h = u.hostname.replace(/^www\./, '');
    if (BLOCKED_HOSTS.some((b) => h === b || h.endsWith('.' + b))) err(`${path}.source_url`, `blocked stale domain ${h} (use cityofirvine.gov)`);
    else if (!isOfficialHost(h)) warnings.push(`${path}.source_url: ${h} is not on the official-domain allowlist — verify.js will flag it`);
  };
  const quote = (o, path) => {
    str(o, 'quote', path);
    if (typeof o.quote === 'string' && o.quote.length > MAX_QUOTE) err(`${path}.quote`, `too long: ${o.quote.length} chars (max ${MAX_QUOTE})`);
  };
  const optionalExtras = (o, path, allowedBase) => {
    for (const k of Object.keys(o)) {
      if (allowedBase.includes(k)) continue;
      if (k === 'source_domain' || k === 'query') { if (typeof o[k] !== 'string') err(`${path}.${k}`, 'optional field must be string'); continue; }
      if (k.endsWith('_zh')) {
        const base = k.slice(0, -3);
        if (base === 'bring') { if (!Array.isArray(o[k]) || o[k].some((x) => typeof x !== 'string')) err(`${path}.${k}`, 'must be array of strings'); }
        else if (typeof o[k] !== 'string' && o[k] !== null) err(`${path}.${k}`, `must be string, got ${kind(o[k])}`);
        if (!allowedBase.includes(base)) warnings.push(`${path}.${k}: _zh sibling of unknown field "${base}"`);
        continue;
      }
      warnings.push(`${path}.${k}: unknown field (not in CONTRACT.md) — consumers will ignore it`);
    }
  };
  const top = (o) => {
    str(o, 'generated_at', 'root');
    if (typeof o.generated_at === 'string' && (!ISO_RE.test(o.generated_at) || Number.isNaN(Date.parse(o.generated_at)))) err('root.generated_at', `not an ISO-8601 timestamp: "${o.generated_at}"`);
    if (!('mode' in o)) err('root.mode', 'missing required field');
    else if (!MODES.includes(o.mode)) err('root.mode', `must be one of ${MODES.join('|')}, got ${JSON.stringify(o.mode)}`);
  };

  if (type === 'action') {
    str(obj, 'goal', 'root'); str(obj, 'city', 'root'); str(obj, 'summary_plain', 'root');
    numOrNull(obj, 'total_cost_usd', 'root'); str(obj, 'total_time', 'root');
    if (!Array.isArray(obj.steps)) err('root.steps', `must be array, got ${kind(obj.steps)}`);
    else {
      if (!obj.steps.length) err('root.steps', 'must contain at least one step');
      obj.steps.forEach((s, i) => {
        const p = `steps[${i}]`;
        if (!s || typeof s !== 'object' || Array.isArray(s)) return err(p, 'must be object');
        for (const k of ['title', 'agency', 'where', 'wait', 'action_label']) str(s, k, p);
        if (!Array.isArray(s.bring)) err(`${p}.bring`, `must be array of strings, got ${kind(s.bring)}`);
        else s.bring.forEach((b, j) => { if (typeof b !== 'string') err(`${p}.bring[${j}]`, 'must be string'); });
        numOrNull(s, 'fee_usd', p);
        sourceUrl(s, p); quote(s, p);
        optionalExtras(s, p, ['title', 'agency', 'where', 'bring', 'fee_usd', 'wait', 'action_label', 'source_url', 'quote']);
      });
      // Contract rules
      if (typeof obj.total_cost_usd === 'number' || obj.total_cost_usd === null) {
        const fees = obj.steps.filter((s) => s && typeof s.fee_usd === 'number').map((s) => s.fee_usd);
        if (!fees.length && obj.total_cost_usd !== null) err('root.total_cost_usd', 'must be null when no step has a known fee');
        if (fees.length) {
          const sum = Math.round(fees.reduce((a, b) => a + b, 0) * 100) / 100;
          if (typeof obj.total_cost_usd === 'number' && Math.abs(sum - obj.total_cost_usd) > 0.005) err('root.total_cost_usd', `must equal sum of known fee_usd (${sum}), got ${obj.total_cost_usd}`);
          if (obj.total_cost_usd === null) err('root.total_cost_usd', `must be ${sum} (sum of known fees), got null`);
        }
        const unknown = obj.steps.some((s) => s && s.fee_usd === null);
        if (fees.length && unknown && typeof obj.summary_plain === 'string' && !/plus fees not listed/i.test(obj.summary_plain)) err('root.summary_plain', 'some fees unknown → must say "plus fees not listed"');
      }
    }
    if (!('verified_steps' in obj)) err('root.verified_steps', 'missing required number');
    else if (!Number.isInteger(obj.verified_steps) || obj.verified_steps < 0) err('root.verified_steps', `must be non-negative integer, got ${JSON.stringify(obj.verified_steps)}`);
    else if (Array.isArray(obj.steps) && obj.verified_steps > obj.steps.length) err('root.verified_steps', `(${obj.verified_steps}) exceeds number of steps (${obj.steps.length})`);
    top(obj);
    optionalExtras(obj, 'root', ['goal', 'city', 'summary_plain', 'total_cost_usd', 'total_time', 'steps', 'verified_steps', 'generated_at', 'mode']);
  } else {
    str(obj, 'city', 'root');
    if (!Array.isArray(obj.items)) err('root.items', `must be array, got ${kind(obj.items)}`);
    else {
      if (!obj.items.length) err('root.items', 'must contain at least one item');
      obj.items.forEach((it, i) => {
        const p = `items[${i}]`;
        if (!it || typeof it !== 'object' || Array.isArray(it)) return err(p, 'must be object');
        if (!FEED_TYPES.includes(it.type)) err(`${p}.type`, `must be one of ${FEED_TYPES.join('|')}, got ${JSON.stringify(it.type)}`);
        for (const k of ['title_plain', 'what', 'when', 'where', 'why_it_matters', 'action_label']) str(it, k, p);
        strOrNull(it, 'deadline', p);
        sourceUrl(it, p); quote(it, p);
        optionalExtras(it, p, ['type', 'title_plain', 'what', 'when', 'where', 'why_it_matters', 'action_label', 'deadline', 'source_url', 'quote']);
      });
    }
    top(obj);
    optionalExtras(obj, 'root', ['items', 'city', 'generated_at', 'mode']);
  }
  return { type, errors, warnings };
}

// ---------- CLI ----------
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const ti = args.indexOf('--type');
  const forced = ti >= 0 ? args.splice(ti, 2)[1] : undefined;
  const file = args[0];
  if (!file) { console.error('Usage: node verifier/validate.js <file.json> [--type action|feed]'); process.exit(1); }
  let obj;
  try { obj = JSON.parse(readFileSync(file, 'utf8')); }
  catch (e) { console.error(`✗ ${file}: cannot read/parse JSON — ${e.message}`); process.exit(1); }
  const { type, errors, warnings } = validate(obj, forced);
  const label = type === 'action' ? 'ActionCard' : type === 'feed' ? 'FeedCard' : 'unknown';
  for (const w of warnings) console.error(`  warn  ${w}`);
  if (errors.length) {
    console.error(`✗ ${file} is NOT a valid ${label} (${errors.length} error${errors.length > 1 ? 's' : ''}):`);
    for (const e of errors) console.error(`  error ${e}`);
    process.exit(1);
  }
  const n = type === 'action' ? `${obj.steps.length} steps, verified_steps=${obj.verified_steps}` : `${obj.items.length} items`;
  console.log(`✓ ${file} is a valid ${label} (${n}, mode=${obj.mode})`);
  process.exit(0);
}
