// Background ElevenLabs narration for a freshly finished live answer (used by deck/serve.js).
// startLiveVoice(action) returns immediately; clips for every step are generated in EN, 中文, Español and
// cached as deck/audio/live/<hash>.mp3. Lines are short plain speech (Claude rephrases verified title/fee/place;
// template fallback). Each clip also reports the deck's narration key for that step so auto-narration uses it.
// liveVoiceStatus() → { id, ms, done, steps: [{ en: {key, file}|null, zh: …, es: … }], errors }.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AUDIO = path.join(HERE, 'audio');
const LIVE = path.join(AUDIO, 'live');
const VOICES = { en: 'TWutjvRaJqAX89preB4e', zh: 'W8lBaQb9YIoddhxfQNLP', es: 'TWutjvRaJqAX89preB4e' }; // es: multilingual flash model, EN voice
const MODEL = 'eleven_flash_v2_5';
const LANGS = ['en', 'zh', 'es'];

await import('./narration-script.js');
const { buildNarration, fnv, money } = globalThis.CHD;

let job = null;
export function liveVoiceStatus() { return job ? { id: job.id, ms: (job.end || Date.now()) - job.t0, rewrite_ms: job.rewrite_ms, done: job.done, steps: job.steps, errors: job.errors } : null; }

// Spoken lines: short, plain, how a neighbour would say it (one sentence per step, no URLs/domains).
// Claude only rephrases the verified title/fee/place; a fee number must survive unchanged or we use the template.
const NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ZHN = '一二三四五六七八九十';
const ESN = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'];
function templateLine(s, i, lg) {
  const fee = typeof s.fee_usd === 'number' ? s.fee_usd : null;
  if (lg === 'zh') return `第${ZHN[i] || i + 1}步，${s.title_zh || s.title}。${fee == null ? '' : fee === 0 ? '免费。' : '要' + fee + '美元。'}`;
  if (lg === 'es') return `Paso ${ESN[i] || i + 1}: ${s.title}. ${fee == null ? '' : fee === 0 ? 'Es gratis.' : 'Cuesta ' + fee + ' dólares.'}`;
  return `Step ${NUM[i] || i + 1}: ${s.title}. ${fee == null ? '' : fee === 0 ? "It's free." : 'It costs ' + money(fee) + '.'}`;
}
export async function spokenLines(steps) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const facts = steps.map((s, i) => ({ step: i + 1, title: s.title, title_zh: s.title_zh, fee_usd: typeof s.fee_usd === 'number' ? s.fee_usd : null, where: s.where || null }));
  const r = await new Anthropic().messages.create({
    model: process.env.VOICE_MODEL || 'claude-haiku-5-5', max_tokens: 8000, thinking: { type: 'disabled' },
    system: `You write voice-over lines for an older resident listening to city instructions. For each step write ONE short spoken sentence in English, Simplified Chinese and Latin American Spanish: start with the step number in words ("Step two", "第二步", "Paso dos"), say what to do in plain everyday words, then the cost only if fee_usd is a number (say the exact number; 0 = free). If fee_usd is null, do not mention cost at all. Max ~16 English words / 30 Chinese characters. Use ONLY the facts given: no new requirements, no dates, no websites, no domain names, no filler like "please note". Keep proper names and form numbers. Reply with only JSON: [{"en":"…","zh":"…","es":"…"}, …] same length and order.`,
    messages: [{ role: 'user', content: JSON.stringify(facts) }],
  });
  if (r.stop_reason === 'max_tokens') throw new Error('response cut off');
  const txt = r.content.map(c => c.text || '').join('');
  const arr = JSON.parse(txt.slice(txt.indexOf('['), txt.lastIndexOf(']') + 1));
  if (!Array.isArray(arr) || arr.length !== steps.length) throw new Error('bad shape');
  return arr.map((o, i) => Object.fromEntries(LANGS.map(lg => {
    const t = String((o && o[lg]) || '').trim(), fee = steps[i].fee_usd;
    const ok = t && t.length <= 220 && !/https?:|www\.|\.gov|\.com/i.test(t) && (typeof fee !== 'number' || fee === 0 || t.replace(/,/g, '').includes(String(fee)));
    return [lg, ok ? t : templateLine(steps[i], i, lg)];
  })));
}
const mkLine = (lg, text) => ({ lang: lg, text, key: fnv('live|' + lg + '|' + text) });

async function tts(line, key) {
  const file = line.key + '.mp3';
  for (const [dir, rel] of [[AUDIO, file], [LIVE, 'live/' + file]]) { // reuse the hero's pre-generated clip or an earlier live clip
    const p = path.join(dir, file); if (fs.existsSync(p) && fs.statSync(p).size > 1000) return { file: rel, cached: true };
  }
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICES[line.lang]}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: line.text, model_id: MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 160).split(key).join('[REDACTED]')}`);
  const tmp = path.join(LIVE, file + '.part');
  fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer())); fs.renameSync(tmp, path.join(LIVE, file));
  return { file: 'live/' + file, cached: false };
}

export function startLiveVoice(action) {
  const key = process.env.ELEVENLABS_API_KEY;
  const steps = (action && action.steps) || [];
  const id = fnv(JSON.stringify(steps.map(s => [s.title, s.title_zh, s.fee_usd, s.source_domain])));
  if (job && job.id === id) return job.id;      // same answer: keep the running / finished job
  const j = job = { id, t0: Date.now(), end: 0, done: false, errors: [], steps: steps.map(() => ({ en: null, zh: null, es: null })) };
  if (!key || !steps.length) { j.done = true; j.end = Date.now(); j.errors.push(key ? 'no steps' : 'ELEVENLABS_API_KEY missing'); return id; }
  fs.mkdirSync(LIVE, { recursive: true });
  if (!fs.existsSync(path.join(LIVE, '.gitignore'))) fs.writeFileSync(path.join(LIVE, '.gitignore'), '*\n');
  // deck narration keys (narration-script.js) for each step, so auto-narration plays the live clip too
  const deckKeys = {};
  for (const lg of ['en', 'zh']) { const all = buildNarration(action, { items: [] }, lg); steps.forEach((_, i) => { const l = all.find(x => x.id === 'step-' + i); if (l) (deckKeys[i] = deckKeys[i] || {})[lg] = l.key; }); }
  const one = async (lg, i, line) => {
    try { const r = await tts(line, key); if (job === j) j.steps[i][lg] = { key: line.key, deck_key: (deckKeys[i] || {})[lg] || null, text: line.text, file: r.file, cached: r.cached, at: Date.now() - j.t0 }; }
    catch (e) { j.errors.push(`${lg} step ${i + 1}: ${e.message}`); }
  };
  (async () => {
    const t = Date.now();
    const spoken = await spokenLines(steps).catch(e => { j.errors.push('spoken lines (template used): ' + e.message); return steps.map((s, i) => Object.fromEntries(LANGS.map(lg => [lg, templateLine(s, i, lg)]))); });
    j.rewrite_ms = Date.now() - t;
    // EN first (default language), then 中文, then Español; 4 requests at a time.
    const queue = [];
    for (const lg of LANGS) steps.forEach((_, i) => queue.push(() => one(lg, i, mkLine(lg, spoken[i][lg]))));
    await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length && job === j) await queue.shift()(); }));
    j.done = true; j.end = Date.now();
    const n = j.steps.reduce((a, s) => a + LANGS.filter(l => s[l]).length, 0);
    console.log(`[voice] ${id} ${n}/${steps.length * 3} clips in ${j.end - j.t0}ms${j.errors.length ? ' errors: ' + j.errors.join('; ').slice(0, 200) : ''}`);
  })();
  return id;
}
