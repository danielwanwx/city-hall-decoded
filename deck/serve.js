// Zero-dependency static server for the deck. Serves the project root on http://localhost:5173
// so the deck (/deck/) can read ../shared/*.json. Dotfiles (.env) and node_modules are never served.
// POST /api/ask {sentence} → runs `node pipeline/run.js "<sentence>"` (owned by pipeline-worker), then starts background
//   step narration (deck/live-voice.js); GET /api/live-voice reports which clips are ready.
// Usage: node deck/serve.js   [PORT=5173]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { buildDigestEmail, sendMail, smtpConfigured } from './mailer.js';
import { startLiveVoice, liveVoiceStatus } from './live-voice.js';
import QRCode from 'qrcode';
try { await import('dotenv/config'); } catch { /* optional: SMTP_* may also come from the environment */ }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +process.env.PORT || 5173;
const HOST = process.env.HOST || '127.0.0.1';
const ASK_TIMEOUT_MS = 140000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };

let running = null;
const DATA = path.join(ROOT, 'deck', '.data');           // registrations + generated emails (never served statically, git-ignored)
fs.mkdirSync(path.join(DATA, 'outbox'), { recursive: true });
if (!fs.existsSync(path.join(DATA, '.gitignore'))) fs.writeFileSync(path.join(DATA, '.gitignore'), '*\n');
const readJSON = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
function currentFeed() {
  for (const p of ['shared/feed-output.json', 'verifier/cache/feed-irvine.json']) { const f = readJSON(path.join(ROOT, p)); if (f && Array.isArray(f.items) && f.items.length) return f; }
  return null;
}
function register(req, res) {
  let raw = '';
  req.on('data', c => { raw += c; if (raw.length > 4096) req.destroy(); });
  req.on('end', async () => {
    let b; try { b = JSON.parse(raw); } catch { return send(res, 400, { ok: false, error: 'bad json' }); }
    const email = String(b.email || '').trim(), zip = String(b.zip || '').trim();
    const lang = b.lang === 'zh' ? 'zh' : 'en';
    const topics = (Array.isArray(b.topics) ? b.topics : []).filter(t => ['event', 'alert', 'deadline', 'road'].includes(t));
    if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(email) || email.length > 120) return send(res, 400, { ok: false, error: 'Please enter a valid email address.' });
    if (!/^\d{5}$/.test(zip)) return send(res, 400, { ok: false, error: 'Please enter a 5-digit ZIP code.' });
    const feed = currentFeed(); if (!feed) return send(res, 503, { ok: false, error: 'no notice feed available' });
    const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    const reg = { id, email, zip, lang, topics: topics.length ? topics : ['event', 'alert', 'deadline', 'road'], created_at: new Date().toISOString() };
    fs.appendFileSync(path.join(DATA, 'registrations.jsonl'), JSON.stringify(reg) + '\n');
    let mail;
    try { mail = buildDigestEmail({ feed, reg, deckDir: path.join(ROOT, 'deck'), from: process.env.SMTP_FROM || (process.env.SMTP_USER ? `City Hall Decoded <${process.env.SMTP_USER}>` : undefined) }); }
    catch (e) { return send(res, 500, { ok: false, error: 'email generation failed: ' + e.message }); }
    fs.writeFileSync(path.join(DATA, 'outbox', id + '.eml'), mail.raw);
    fs.writeFileSync(path.join(DATA, 'outbox', id + '.html'), mail.html);
    let sent = false, transport = 'none', reason = '';
    if (smtpConfigured()) {
      try { const r = await sendMail({ to: email, raw: mail.raw }); sent = true; transport = r.transport; }
      catch (e) { reason = e.message; transport = 'SMTP ' + process.env.SMTP_HOST; }
    } else reason = 'No mail transport configured on this machine (set SMTP_HOST, SMTP_PORT=465, SMTP_USER, SMTP_PASS in .env).';
    console.log(`[register] ${id} zip=${zip} lang=${lang} → ${sent ? 'SENT via ' + transport : 'saved only (' + reason.slice(0, 80) + ')'}`);
    send(res, 200, { ok: true, id, sent, transport, reason, subject: mail.subject, notice: mail.notice, voice_attached: mail.voice, notices: mail.notices, preview: `/api/outbox/${id}.html` });
  });
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function ask(req, res) {
  let raw = '';
  req.on('data', c => { raw += c; if (raw.length > 4096) req.destroy(); });
  req.on('end', () => {
    let sentence = '';
    try { sentence = String(JSON.parse(raw).sentence || '').trim(); } catch { return send(res, 400, { ok: false, error: 'bad json' }); }
    if (sentence.length < 8 || sentence.length > 240) return send(res, 400, { ok: false, error: 'sentence must be 8–240 chars' });
    const script = path.join(ROOT, 'pipeline', 'run.js');
    if (!fs.existsSync(script)) return send(res, 503, { ok: false, error: 'pipeline/run.js not available' });
    if (running) return send(res, 409, { ok: false, error: 'a search is already running' });
    const t0 = Date.now();
    console.log(`[ask] ${sentence}`);
    const child = spawn(process.execPath, [script, sentence], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    running = child;
    let tail = '';
    const keep = d => { tail = (tail + d).slice(-2000); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    const timer = setTimeout(() => { child.kill('SIGTERM'); }, ASK_TIMEOUT_MS);
    child.on('close', (code, signal) => {
      clearTimeout(timer); running = null;
      const ms = Date.now() - t0;
      console.log(`[ask] exit ${code}${signal ? ' ' + signal : ''} in ${ms}ms`);
      if (code === 0) {
        // card first: respond now, narrate the new steps in the background (EN + 中文 + Español)
        let voice = null; try { voice = startLiveVoice(readJSON(path.join(ROOT, 'shared', 'action-output.json'))); } catch (e) { console.log('[voice] not started: ' + e.message); }
        send(res, 200, { ok: true, ms, voice });
      }
      else send(res, 502, { ok: false, ms, error: signal ? 'timed out' : 'pipeline exit ' + code, tail: tail.split('\n').slice(-5).join('\n') });
    });
  });
}

// Audience QR: the public tunnel URL lives in deck/.data/public-url.txt (or PUBLIC_URL) so it can change without a restart.
function publicUrl() {
  let u = process.env.PUBLIC_URL || '';
  try { u = fs.readFileSync(path.join(DATA, 'public-url.txt'), 'utf8').trim() || u; } catch {}
  return u.replace(/\/+$/, '');
}
// Requests arriving through the tunnel carry proxy headers; they may only browse + register, never run the pipeline.
const viaTunnel = req => !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']);
const regHits = new Map();
function rateLimited(req) {
  const ip = req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  const now = Date.now(), hits = (regHits.get(ip) || []).filter(t => now - t < 10 * 60000);
  hits.push(now); regHits.set(ip, hits);
  return hits.length > 5;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (viaTunnel(req) && url.pathname.startsWith('/api/') && !['/api/register', '/api/health'].includes(url.pathname) && !url.pathname.startsWith('/api/outbox/'))
    return send(res, 403, { ok: false, error: 'not available remotely' });
  if (url.pathname === '/api/register' && req.method === 'POST' && viaTunnel(req) && rateLimited(req))
    return send(res, 429, { ok: false, error: 'Too many sign-ups from this device — try again in a few minutes.' });
  if (url.pathname === '/api/public-url') { const u = publicUrl(); return send(res, 200, { ok: !!u, url: u, register: u ? u + '/deck/#register' : '' }); }
  if (url.pathname === '/api/qr.svg') {
    const u = publicUrl(); if (!u) return send(res, 404, 'no public url', 'text/plain');
    const svg = await QRCode.toString(u + '/deck/#register', { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0A1C36', light: '#ffffff' } });
    return send(res, 200, svg, 'image/svg+xml');
  }
  if (url.pathname === '/api/ask' && req.method === 'POST') return ask(req, res);
  if (url.pathname === '/api/register' && req.method === 'POST') return register(req, res);
  const ob = url.pathname.match(/^\/api\/outbox\/([a-z0-9]{6,30})\.html$/);
  if (ob) { const f = path.join(DATA, 'outbox', ob[1] + '.html'); return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f), 'text/html; charset=utf-8') : send(res, 404, 'not found', 'text/plain'); }
  if (url.pathname === '/api/live-voice') return send(res, 200, { ok: true, job: liveVoiceStatus() });
  // prepared question: start step narration for the verified placard answer (fixed file; no user input reaches the filesystem)
  if (url.pathname === '/api/prepared' && req.method === 'POST') {
    const a = readJSON(path.join(ROOT, 'pipeline', 'cache', 'ca-disabled-parking-placard.json'));
    if (!a || !Array.isArray(a.steps)) return send(res, 404, { ok: false, error: 'prepared answer missing' });
    let voice = null; try { voice = startLiveVoice(a); } catch (e) { console.log('[voice] not started: ' + e.message); }
    console.log('[ask] prepared placard answer');
    return send(res, 200, { ok: true, voice });
  }
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, running: !!running, smtp: smtpConfigured() });
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' });
  if (url.pathname === '/') { res.writeHead(302, { Location: '/deck/' }); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'bad path', 'text/plain'); }
  const segs = rel.split('/').filter(Boolean);
  if (segs.some(s => s.startsWith('.') || s === 'node_modules')) return send(res, 403, 'forbidden', 'text/plain');
  let file = path.join(ROOT, ...segs);
  if (!file.startsWith(ROOT)) return send(res, 403, 'forbidden', 'text/plain');
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      if (!rel.endsWith('/')) { res.writeHead(301, { Location: rel + '/' }); return res.end(); }
      file = path.join(file, 'index.html');
    }
    fs.readFile(file, (e, buf) => {
      if (e) return send(res, 404, 'not found', 'text/plain');
      send(res, 200, req.method === 'HEAD' ? '' : buf, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    });
  });
});
server.listen(PORT, HOST, () => console.log(`City Hall Decoded deck → http://localhost:${PORT}/deck/`));
