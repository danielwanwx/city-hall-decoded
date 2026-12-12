// Shared by the deck (classic <script>) and deck/narrate.js (Node, via side-effect import).
// Builds the narration line for every beat from contract JSON, so cached mp3s and the live deck agree.
(function (g) {
  function pick(o, k, lang) {
    if (!o) return '';
    if (lang === 'zh' && o[k + '_zh'] != null && o[k + '_zh'] !== '') return o[k + '_zh'];
    return o[k];
  }
  function fnv(str) { // FNV-1a 32-bit, hex — identical in browser and Node
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function money(n) { return '$' + Number(n).toLocaleString('en-US'); }
  function domains(action) {
    const s = new Set();
    (action.steps || []).forEach(st => { try { s.add(st.source_domain || new URL(st.source_url).hostname.replace(/^www\./, '')); } catch (e) {} });
    return [...s];
  }
  function totals(action) {
    const steps = action.steps || [];
    const known = steps.filter(s => typeof s.fee_usd === 'number');
    const anyNull = steps.some(s => typeof s.fee_usd !== 'number');
    let total = typeof action.total_cost_usd === 'number' ? action.total_cost_usd
      : (known.length ? known.reduce((a, s) => a + s.fee_usd, 0) : null);
    return { total, anyNull };
  }

  function buildNarration(action, feed, lang) {
    const zh = lang === 'zh';
    const steps = action.steps || [];
    const q = action.query || pick(action, 'goal', 'en');
    const out = [];
    out.push({ id: 'open-0', text: zh ? '市政府公开了一切信息。但它们埋在没人读得懂的PDF、法规和收费表里。'
      : 'Your city offers you benefits. Why do you miss them? City Hall Decoded delivers government notices where people actually look: their email.' });
    out.push({ id: 'story', text: zh ? '这是罗丝。她78岁，在尔湾住了30年。长者中心活动、警方警示、福利截止日期——市政府都发布了，却发布在她从来看不到的地方。'
      : "Meet Rose. She's 78, and she's lived in Irvine for thirty years. Senior center events, police alerts, benefit deadlines: the city posts them all, in places she never sees." });
    out.push({ id: 'open-1', text: zh ? '如果你只需要问一句话呢？' : 'What if you could just ask?' });
    out.push({ id: 'input-0', text: zh ? '居民只需输入一句话：' + (action.query_zh || pick(action, 'goal', 'zh') || q)
      : 'A resident types one sentence: ' + q });
    out.push({ id: 'input-1', text: zh ? '我们只搜索官方来源，并逐字核对每一句引文。'
      : 'We search only official sources, ' + domains(action).join(', ') + ', and check every quote word for word.' });
    steps.forEach((s, i) => {
      const fee = typeof s.fee_usd === 'number'
        ? (zh ? '费用：' + money(s.fee_usd) + '。' : 'Fee: ' + money(s.fee_usd) + '.')
        : (zh ? '费用未列明，请查看官方来源。' : 'Fee not listed. Check the official source.');
      out.push({ id: 'step-' + i, text: zh
        ? '第' + (i + 1) + '步：' + pick(s, 'title', 'zh') + '。' + fee
        : 'Step ' + (i + 1) + '. ' + pick(s, 'title', 'en') + '. ' + fee + ' Quoted from ' + (s.source_domain || 'the official source') + '.' });
    });
    const t = totals(action);
    const n = action.verified_steps != null ? action.verified_steps : steps.length;
    let cost;
    if (t.total == null) cost = zh ? '官方来源未列出费用。' : 'No fees are listed in the official sources.';
    else if (t.total === 0) cost = zh ? '已列明的费用为零，免费' + (t.anyNull ? '，另有未列明的费用。' : '。')
      : 'Listed fees: none, no charge' + (t.anyNull ? ', plus fees not listed.' : '.');
    else cost = zh ? '已列明费用共 ' + money(t.total) + (t.anyNull ? '，另有未列明的费用。' : '。')
      : 'Listed fees total ' + money(t.total) + (t.anyNull ? ', plus fees not listed.' : '.');
    out.push({ id: 'summary', text: cost + (zh ? '共 ' + steps.length + ' 个步骤，其中 ' + n + ' 个已与官方来源核实。'
      : ' ' + n + ' of ' + steps.length + ' steps verified against official sources.') });
    const items = (feed && feed.items) || [];
    out.push({ id: 'feed', text: zh
      ? '现在，通知会主动找到罗丝，用白话读给她听。这里有 ' + items.length + ' 条本地更新：' + items.slice(0, 4).map(it => pick(it, 'title_plain', 'zh')).join('；') + '。'
      : 'Now the notices find Rose, in plain words, read aloud. ' + items.length + ' updates: ' + items.slice(0, 4).map(it => it.title_plain).join('. ') + '.' });
    out.push({ id: 'register', text: zh ? '罗丝只需登记一次：邮箱、邮编、语言。第一条通知马上就到。'
      : 'Rose signs up once: her email, her ZIP code, her language. Her first notice is on its way.' });
    out.push({ id: 'inbox', text: zh ? '罗丝打开她的邮箱。最紧急的通知排在最上面。她点开一封，按下按钮，就能听到。'
      : 'Rose opens her email. The most urgent notice is on top. She taps it, presses one button, and hears it.' });
    out.push({ id: 'close', text: zh ? '政府，翻译成你听得懂的话。' : 'Government, translated.' });
    return out.map(o => Object.assign(o, { lang: lang, key: fnv(lang + '|' + o.text) }));
  }

  g.CHD = Object.assign(g.CHD || {}, { buildNarration, pick, fnv, totals, domains, money });
})(typeof window !== 'undefined' ? window : globalThis);
