// Zero-dependency static server for the deck. Serves the project root on http://localhost:5173
// so the deck (/deck/) can read ../shared/*.json. Dotfiles (.env) and node_modules are never served.
// POST /api/ask {sentence} → runs `node pipeline/run.js "<sentence>"` (owned by pipeline-worker).
// Usage: node deck/serve.js   [PORT=5173]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +process.env.PORT || 5173;
const HOST = process.env.HOST || '127.0.0.1';
const ASK_TIMEOUT_MS = 140000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };

let running = null;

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
      if (code === 0) send(res, 200, { ok: true, ms });
      else send(res, 502, { ok: false, ms, error: signal ? 'timed out' : 'pipeline exit ' + code, tail: tail.split('\n').slice(-5).join('\n') });
    });
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/ask' && req.method === 'POST') return ask(req, res);
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, running: !!running });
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
