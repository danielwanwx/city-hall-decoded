#!/usr/bin/env node
// Zero-dependency ActionCard validator (CONTRACT.md v1.0).
// Usage: node pipeline/validate.js shared/action-output.json   (exit 0 = valid)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BLOCKED_HOSTS = ['cityofirvine.org'];
export const UNKNOWN_WAIT = 'Check official source';

export const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
export const isBlockedUrl = (u) => { const h = hostOf(u); return BLOCKED_HOSTS.some((b) => h === b || h.endsWith('.' + b)); };

// Official-domain check (gov/state/county patterns + known OC official non-.gov hosts).
const OFFICIAL_EXTRA = ['ocgov.com', 'ochealthinfo.com', 'ocpl.org', 'ocsd.org', 'ocfa.org', 'ocsheriff.gov', 'ocpw.ocgov.com', 'ocfood.ochealthinfo.com', 'tustinca.org', 'ocvector.org', 'ocsan.gov'];
export function isOfficialHost(h) {
  if (!h || BLOCKED_HOSTS.some((b) => h === b || h.endsWith('.' + b))) return false;
  if (/\.gov$/.test(h) || /\.[a-z]{2}\.us$/.test(h) || /\.ca\.gov$/.test(h)) return true;
  if (OFFICIAL_EXTRA.some((d) => h === d || h.endsWith('.' + d))) return true;
  if (/^(www\.)?(city|cityof|ci\.|county|countyof)[a-z-]*\.(org|net|com)$/.test(h)) return true; // cityofX.org-style official sites
  return false;
}

// Whitespace/markup-normalized text for verbatim checks.
export const decodeEntities = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
export const norm = (s) => decodeEntities(s).toLowerCase()
  .replace(/[‘’‛′`]/g, "'").replace(/[“”‟″]/g, '"')
  .replace(/[‐-―−]/g, '-').replace(/ /g, ' ')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[*_#>|`]/g, ' ').replace(/\\(.)/g, '$1')
  .replace(/\s+/g, ' ').trim();

const isStr = (v) => typeof v === 'string';
const nonEmpty = (v) => isStr(v) && v.trim().length > 0;

/**
 * Validate an ActionCard. opts.corpus: array of source texts (or one string) — if given,
 * every quote must appear verbatim (normalized) in it. Returns array of error strings.
 */
export function validateActionCard(card, opts = {}) {
  const errs = [];
  if (!card || typeof card !== 'object' || Array.isArray(card)) return ['root: not an object'];
  for (const k of ['goal', 'city', 'summary_plain', 'total_time', 'generated_at', 'mode']) if (!nonEmpty(card[k])) errs.push(`${k}: required non-empty string`);
  if (!(card.total_cost_usd === null || (typeof card.total_cost_usd === 'number' && Number.isFinite(card.total_cost_usd)))) errs.push('total_cost_usd: must be number or null');
  if (!['live', 'cached'].includes(card.mode)) errs.push('mode: must be "live" or "cached"');
  if (isStr(card.generated_at) && Number.isNaN(Date.parse(card.generated_at))) errs.push('generated_at: not an ISO timestamp');
  if (typeof card.verified_steps !== 'number' || !Number.isInteger(card.verified_steps)) errs.push('verified_steps: must be integer');
  if (!Array.isArray(card.steps)) { errs.push('steps: must be array'); return errs; }
  if (card.steps.length === 0) errs.push('steps: empty');
  if (typeof card.verified_steps === 'number' && card.verified_steps !== card.steps.length) errs.push(`verified_steps (${card.verified_steps}) != steps.length (${card.steps.length})`);

  const corpus = opts.corpus ? norm(Array.isArray(opts.corpus) ? opts.corpus.join('\n\n') : opts.corpus) : null;
  let known = 0, sum = 0, unknown = 0;
  card.steps.forEach((s, i) => {
    const p = `steps[${i}]`;
    if (!s || typeof s !== 'object') { errs.push(`${p}: not an object`); return; }
    for (const k of ['title', 'agency', 'where', 'wait', 'action_label', 'source_url', 'quote']) if (!nonEmpty(s[k])) errs.push(`${p}.${k}: required non-empty string`);
    if (!Array.isArray(s.bring) || !s.bring.every(isStr)) errs.push(`${p}.bring: must be array of strings`);
    if (!(s.fee_usd === null || (typeof s.fee_usd === 'number' && Number.isFinite(s.fee_usd) && s.fee_usd >= 0))) errs.push(`${p}.fee_usd: must be non-negative number or null`);
    if (isStr(s.source_url)) {
      if (!/^https:\/\//.test(s.source_url)) errs.push(`${p}.source_url: must be full https URL`);
      else if (isBlockedUrl(s.source_url)) errs.push(`${p}.source_url: blocked domain`);
      else if (!isOfficialHost(hostOf(s.source_url))) errs.push(`${p}.source_url: not an official domain (${hostOf(s.source_url)})`);
    }
    if (isStr(s.quote) && s.quote.length > 300) errs.push(`${p}.quote: longer than 300 chars`);
    if (corpus && nonEmpty(s.quote) && !corpus.includes(norm(s.quote))) errs.push(`${p}.quote: not found verbatim in retrieved source text`);
    if (/not listed|unknown|n\/a/i.test(s.wait || '') && s.wait !== UNKNOWN_WAIT) errs.push(`${p}.wait: unknown wait must be "${UNKNOWN_WAIT}"`);
    for (const [k, v] of Object.entries(s)) if (k.endsWith('_zh') && !(isStr(v) || (Array.isArray(v) && v.every(isStr)))) errs.push(`${p}.${k}: must be string or string[]`);
    if (typeof s.fee_usd === 'number') { known++; sum += s.fee_usd; } else unknown++;
  });
  const expect = known ? Math.round(sum * 100) / 100 : null;
  if (card.total_cost_usd !== expect && !(typeof card.total_cost_usd === 'number' && expect !== null && Math.abs(card.total_cost_usd - expect) < 0.01)) errs.push(`total_cost_usd: expected ${expect} (sum of known fee_usd), got ${card.total_cost_usd}`);
  if (known && unknown && isStr(card.summary_plain) && !/plus fees not listed/i.test(card.summary_plain)) errs.push('summary_plain: must say "plus fees not listed" when some fees are unknown');
  return errs;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const f = process.argv[2] || 'shared/action-output.json';
  let card;
  try { card = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { console.error(`INVALID ${f}: ${e.message}`); process.exit(1); }
  const errs = validateActionCard(card);
  if (errs.length) { console.error(`INVALID ${f}:\n- ${errs.join('\n- ')}`); process.exit(1); }
  console.log(`VALID ${f}: ${card.steps.length} steps, mode=${card.mode}, total_cost_usd=${card.total_cost_usd}`);
}
