// Shared by deck/inbox.html (classic <script>) and deck/narrate-inbox.js (Node, side-effect import).
// One spoken line per notice (headline + when + where), keyed by hash so pre-generated mp3s match the page.
// Requires deck/narration-script.js loaded first (CHD.fnv, CHD.pick).
(function (g) {
  const SENDERS = {
    'cityofirvine.gov': { en: 'City of Irvine', zh: '尔湾市政府' },
    'irvinepd.gov': { en: 'Irvine Police Department', zh: '尔湾警察局' },
    'octa.net': { en: 'OCTA (Orange County Transportation)', zh: '橙县交通局 (OCTA)' },
    'ocgov.com': { en: 'County of Orange', zh: '橙县政府' },
    'ochealthinfo.com': { en: 'OC Health Care Agency', zh: '橙县卫生局' },
  };
  function domainOf(it) {
    try { return it.source_domain || new URL(it.source_url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }
  function sender(it, lang) {
    const d = domainOf(it);
    const k = Object.keys(SENDERS).find((s) => d === s || d.endsWith('.' + s));
    return k ? SENDERS[k][lang === 'zh' ? 'zh' : 'en'] : d;
  }
  function inboxLine(it, lang) {
    if (lang === 'es') {
      const t = (g.CHD_ES || {})[it.title_plain];
      if (!t) return { text: '', lang, key: null, missing: true };
      const d = (x) => String(x || '').replace(/[.。]\s*$/, '');
      const text = (d(t.title_plain) + '. ' + (t.when ? 'Cuándo: ' + d(t.when) + '. ' : '') + (t.where ? 'Dónde: ' + d(t.where) + '. ' : '') + (t.why_it_matters ? d(t.why_it_matters) + '.' : '')).trim();
      return { text, lang, key: 'inbox-' + g.CHD.fnv('inbox|es|' + text) };
    }
    const P = (k) => g.CHD.pick(it, k, lang) || '';
    const title = P('title_plain'), when = P('when'), where = P('where'), why = P('why_it_matters');
    const dot = (x) => x.replace(/[.。]\s*$/, '');
    const text = lang === 'zh'
      ? dot(title) + '。' + (when ? '时间：' + dot(when) + '。' : '') + (where ? '地点：' + dot(where) + '。' : '') + (why ? dot(why) + '。' : '')
      : dot(title) + '. ' + (when ? 'When: ' + dot(when) + '. ' : '') + (where ? 'Where: ' + dot(where) + '. ' : '') + (why ? dot(why) + '.' : '');
    return { text: text.trim(), lang, key: 'inbox-' + g.CHD.fnv('inbox|' + lang + '|' + text.trim()) };
  }
  g.CHD_INBOX = { inboxLine, sender, domainOf };
})(typeof window !== 'undefined' ? window : globalThis);
