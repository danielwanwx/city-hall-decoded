// Zero-dependency notice mailer for deck/serve.js.
// - buildNoticeEmail(feed, reg): picks tonight's / most urgent notice, renders a poster-style HTML email
//   (+ plain text), attaches the ElevenLabs voice clip when one exists, returns a full RFC 5322 message.
// - sendMail(msg): SMTP over implicit TLS (465) or STARTTLS (587) with AUTH LOGIN, using .env:
//   SMTP_HOST, SMTP_PORT (465|587), SMTP_USER, SMTP_PASS, SMTP_FROM (optional). Never logs credentials.
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import vm from 'node:vm';
import crypto from 'node:crypto';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = { event: '#2E7BEA', alert: '#D63D3D', deadline: '#D9820F', road: '#7A5AF0' };
const TYPES = { en: { event: 'Event', alert: 'Alert', deadline: 'Deadline', road: 'Road' }, zh: { event: '活动', alert: '警示', deadline: '截止', road: '道路' } };

function loadVoiceHelpers(deckDir) {
  const g = { window: {} }; g.globalThis = g;
  for (const f of ['narration-script.js', 'inbox-voice.js', 'audio/inbox-manifest.js']) {
    try { vm.runInNewContext(fs.readFileSync(path.join(deckDir, f), 'utf8'), g); } catch {}
  }
  return g.window;
}

export function pickNotice(feed, topics) {
  const ty = it => (COLORS[it.type] ? it.type : 'event');
  const rank = it => (/tonight|today|今晚|今天/i.test((it.title_plain || '') + ' ' + (it.when || '')) ? 0 : 1) * 10 + ({ alert: 0, deadline: 1, event: 2, road: 3 }[ty(it)] ?? 4);
  const want = new Set((topics && topics.length ? topics : ['event', 'alert', 'deadline', 'road']));
  const items = (feed.items || []).filter(it => want.has(ty(it)));
  const pool = items.length ? items : (feed.items || []);
  return [...pool].sort((a, b) => rank(a) - rank(b))[0];
}

export function buildNoticeEmail({ feed, reg, deckDir, from }) {
  const W = loadVoiceHelpers(deckDir);
  const lang = reg.lang === 'zh' ? 'zh' : 'en';
  const P = (it, k) => (lang === 'zh' && it[k + '_zh']) || it[k] || '';
  const it = pickNotice(feed, reg.topics);
  if (!it) throw new Error('no notice in feed');
  const type = COLORS[it.type] ? it.type : 'event', c = COLORS[type];
  const title = P(it, 'title_plain'), when = P(it, 'when'), where = P(it, 'where'), why = P(it, 'why_it_matters');
  let domain = ''; try { domain = new URL(it.source_url).hostname.replace(/^www\./, ''); } catch {}
  const T = lang === 'zh'
    ? { listen: '🔊 收听这条通知（附件语音）', src: '官方来源', quote: '原文', foot: `您订阅了 City Hall Decoded 通知（邮编 ${reg.zip}）。我们只转述官方来源，绝不编造。` }
    : { listen: '🔊 Listen to this notice (voice clip attached)', src: 'Official source', quote: 'Exact quote', foot: `You signed up for City Hall Decoded notices (ZIP ${reg.zip}). We only translate official sources — never invent.` };
  // voice attachment (same clip as the deck's Listen button)
  let voice = null;
  try {
    const line = W.CHD_INBOX.inboxLine(it, lang), file = (W.INBOX_AUDIO || {})[line.key];
    if (file) voice = { name: 'notice-' + lang + '.mp3', data: fs.readFileSync(path.join(deckDir, 'audio', file)) };
  } catch {}
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f6f8fc;font-family:-apple-system,Segoe UI,Helvetica,Arial,'PingFang SC',sans-serif;color:#0E1B2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8fc;padding:24px 0"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#F7F3E8;border-radius:18px;border-top:12px solid ${c}">
<tr><td style="padding:32px 36px 8px;font-size:15px;font-weight:800;letter-spacing:2px;color:${c};text-transform:uppercase">${esc(TYPES[lang][type])}</td></tr>
<tr><td style="padding:0 36px;font-size:40px;line-height:1.1;font-weight:900">${esc(title)}</td></tr>
${when ? `<tr><td style="padding:18px 36px 0;font-size:24px;font-weight:700;color:#1f2f45">🕒 ${esc(when)}</td></tr>` : ''}
${where ? `<tr><td style="padding:8px 36px 0;font-size:24px;font-weight:700;color:#1f2f45">📍 ${esc(where)}</td></tr>` : ''}
${why ? `<tr><td style="padding:18px 36px 0;font-size:22px;line-height:1.4">${esc(why)}</td></tr>` : ''}
<tr><td style="padding:26px 36px 0"><a href="${esc(it.source_url)}" style="display:inline-block;background:#2E7BEA;color:#fff;text-decoration:none;font-size:22px;font-weight:800;padding:16px 26px;border-radius:12px">${esc(P(it, 'action_label') || T.src)} →</a></td></tr>
${voice ? `<tr><td style="padding:16px 36px 0;font-size:18px;font-weight:700;color:#2E7BEA">${esc(T.listen)}</td></tr>` : ''}
<tr><td style="padding:24px 36px 0"><div style="background:#fff;border-left:6px solid #F2B705;border-radius:8px;padding:14px 18px;font-family:Georgia,serif;font-style:italic;font-size:16px;line-height:1.45;color:#24303f">“${esc(it.quote)}”</div></td></tr>
<tr><td style="padding:14px 36px 30px;font-size:14px;color:#5b6b80">${esc(T.src)}: <a href="${esc(it.source_url)}" style="color:#5b6b80">${esc(domain)}</a></td></tr>
</table>
<p style="max-width:640px;font-size:13px;color:#8a96a8;padding:14px 20px">${esc(T.foot)}</p>
</td></tr></table></body></html>`;
  const text = [title, when && (lang === 'zh' ? '时间：' : 'When: ') + when, where && (lang === 'zh' ? '地点：' : 'Where: ') + where, why, '', `${T.src}: ${it.source_url}`, `"${it.quote}"`].filter(x => x !== undefined && x !== '').join('\n');
  const subject = (type === 'alert' ? '⚠ ' : '') + title;
  const fromAddr = from || 'City Hall Decoded <notices@localhost>';
  const b = 'chd-' + crypto.randomBytes(8).toString('hex'), b2 = b + '-alt';
  const enc = s => '=?UTF-8?B?' + Buffer.from(s).toString('base64') + '?=';
  const b64 = buf => Buffer.from(buf).toString('base64').replace(/.{76}/g, '$&\r\n');
  const host = (fromAddr.match(/@([^>\s]+)/) || [, 'localhost'])[1];
  const lines = [
    `From: ${fromAddr.replace(/^([^<]+)</, (m, n) => enc(n.trim()) + ' <')}`, `To: <${reg.email}>`, `Subject: ${enc(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@${host}>`, 'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${b}"`, '', `--${b}`, `Content-Type: multipart/alternative; boundary="${b2}"`, '',
    `--${b2}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text), '',
    `--${b2}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(html), '', `--${b2}--`, '',
  ];
  if (voice) lines.push(`--${b}`, `Content-Type: audio/mpeg; name="${voice.name}"`, `Content-Disposition: attachment; filename="${voice.name}"`, 'Content-Transfer-Encoding: base64', '', b64(voice.data), '');
  lines.push(`--${b}--`, '');
  return { subject, html, text, raw: lines.join('\r\n'), notice: { title, type, source_url: it.source_url }, voice: !!voice };
}

export function smtpConfigured() { return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS); }

export function sendMail({ to, raw }) {
  // Implicit TLS (port 465, e.g. smtp.gmail.com with an app password). AUTH LOGIN.
  const host = process.env.SMTP_HOST, port = +(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER, pass = process.env.SMTP_PASS;
  const from = (process.env.SMTP_FROM || user).replace(/.*<([^>]+)>.*/, '$1');
  return new Promise((resolve, reject) => {
    let buf = '', step = 0, done = false;
    const sock = tls.connect({ host, port, servername: host });
    const fail = e => { if (done) return; done = true; clearTimeout(timer); sock.destroy(); reject(new Error(String(e.message || e).split(pass).join('[REDACTED]'))); };
    const timer = setTimeout(() => fail(new Error('SMTP timeout')), 30000);
    const write = s => sock.write(s + '\r\n');
    const data = raw.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const seq = [
      [220, () => write('EHLO city-hall-decoded')],
      [250, () => write('AUTH LOGIN')],
      [334, () => write(Buffer.from(user).toString('base64'))],
      [334, () => write(Buffer.from(pass).toString('base64'))],
      [235, () => write(`MAIL FROM:<${from}>`)],
      [250, () => write(`RCPT TO:<${to}>`)],
      [250, () => write('DATA')],
      [354, () => write(data + '\r\n.')],
      [250, () => { write('QUIT'); done = true; clearTimeout(timer); resolve({ ok: true, transport: `SMTP ${host}:${port}` }); }],
    ];
    sock.setEncoding('utf8');
    sock.on('error', fail);
    sock.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (done || /^\d{3}-/.test(line)) continue;
        const code = +line.slice(0, 3), cur = seq[step];
        if (!cur || code !== cur[0]) return fail(new Error(`SMTP ${code}: ${line.slice(4, 140)}`));
        step++; cur[1]();
      }
    });
  });
}
