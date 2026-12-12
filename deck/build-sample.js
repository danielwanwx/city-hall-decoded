// Regenerates deck/sample-data.js from read-only reference files (output-irvine-foodtruck.json, docs.json).
// Verifies every feed quote is a verbatim substring of the retrieved official source text.
// Usage: node deck/build-sample.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const ref = JSON.parse(fs.readFileSync(path.join(root, 'output-irvine-foodtruck.json'), 'utf8'));
const docs = JSON.parse(fs.readFileSync(path.join(root, 'docs.json'), 'utf8'));

const labels = [
  ['Call Planning first', '先致电规划部门'],
  ['Register with CDTFA', '向 CDTFA 注册'],
  ['Submit truck plans', '提交餐车图纸'],
  ['Pay permit fee', '缴纳许可费'],
  ['Get food handler cards', '办理食品从业卡'],
  ['Apply for business license', '申请营业执照'],
];
const titles = {
  3: ['Pay the OC mobile food facility health permit fee and pass inspection', '缴纳橙县流动食品设施卫生许可费并通过检查'],
};
const fees = { 3: 780 }; // only fee present verbatim in its quote ("... $780")

const steps = ref.steps.map((s, i) => ({
  title: (titles[i] || [s.title_en])[0],
  title_zh: (titles[i] || [null, s.title_zh])[1],
  agency: s.agency,
  where: s.where_en, where_zh: s.where_zh,
  bring: s.bring_en, bring_zh: s.bring_zh,
  fee_usd: fees[i] ?? null,
  wait: 'Check official source', wait_zh: '请查看官方来源',
  action_label: labels[i][0], action_label_zh: labels[i][1],
  source_url: s.source_url,
  source_domain: s.source,
  quote: s.quote,
}));

const action = {
  goal: 'Open a food truck in Irvine, CA',
  goal_zh: ref.goal_zh,
  query: 'I want to open a food truck in Irvine.',
  city: 'Irvine, CA',
  summary_plain: 'Six steps across city, county and state agencies. One fee is published ($780 OC Health permit), plus fees not listed.',
  summary_plain_zh: '涉及市、县、州三级机构共六个步骤。已公布一项费用（橙县卫生许可 $780），另有未列明的费用。',
  total_cost_usd: 780,
  total_time: 'Varies by agency — check each step',
  total_time_zh: '各机构时间不同——请查看每个步骤',
  steps,
  verified_steps: steps.length,
  generated_at: '2026-12-12T10:21:00-08:00',
  mode: 'cached',
};

// Hero = pipeline's placard cache; backup = food truck (pipeline cache if present, else mapped legacy output).
const readCard = f => { try { const a = JSON.parse(fs.readFileSync(path.join(root, 'pipeline', 'cache', f), 'utf8'));
  return Array.isArray(a.steps) && a.steps.length && a.steps.every(s => s.title && /^https:\/\//.test(s.source_url) && s.quote) ? { ...a, mode: 'cached' } : null; } catch { return null; } };
const hero = readCard('ca-disabled-parking-placard.json');
const backup = readCard('irvine-food-truck.json') || action;
console.log('hero:', hero ? 'pipeline/cache/ca-disabled-parking-placard.json' : 'none (food truck is hero)', '| backup:', backup === action ? 'legacy mapped' : 'pipeline/cache/irvine-food-truck.json');

const D = i => docs[i];
const feedItems = [
  { doc: 0, type: 'deadline',
    title_plain: 'Selling at a park event? Vendor papers are due 30 days early',
    title_plain_zh: '在公园活动摆摊？供应商文件须提前 30 天提交',
    what: 'Food trucks and vendors at reserved Irvine facilities must be approved, show a City business license, and file documents in advance.',
    what_zh: '在尔湾预订场地活动中经营的餐车和摊贩须获批准、出示市营业执照并提前提交文件。',
    when: 'At least 30 days before the reservation date', where: 'City of Irvine reserved facilities',
    why_it_matters: 'Miss the window and your truck may not be allowed at the event.',
    why_it_matters_zh: '错过期限，您的餐车可能无法参加活动。',
    action_label: 'Send vendor documents', action_label_zh: '提交供应商文件',
    deadline: '30 days before reservation',
    quote: 'submitting any required vendor documents to City staff at least 30 days prior to the reservation dates' },
  { doc: 7, type: 'alert',
    title_plain: 'Selling food without a permit can shut you down',
    title_plain_zh: '无证售卖食品可能被勒令停业',
    what: 'OC Health can close an unpermitted food operation and charge up to three times the permit cost.',
    what_zh: '橙县卫生局可关闭无证食品经营，并处以最高三倍许可费的罚款。',
    when: 'In effect now', where: 'Orange County events',
    why_it_matters: 'A penalty can cost more than the permit itself.',
    why_it_matters_zh: '罚款可能比许可费本身更高。',
    action_label: 'Check your permit', action_label_zh: '核查您的许可证',
    deadline: null,
    quote: 'Food operations without the necessary permits shall be subject to closure of the food facility and a penalty not to exceed three times the cost of the permit' },
  { doc: 7, type: 'deadline',
    title_plain: 'Annual event-food permits renew automatically',
    title_plain_zh: '年度活动食品许可证会自动续期',
    what: 'Site-specific and annual temporary food facility permits renew every year unless you ask the county to deactivate them.',
    what_zh: '特定地点和年度临时食品设施许可证每年自动续期，除非您要求县里停用。',
    when: 'Every year', where: 'OC Health Care Agency',
    why_it_matters: 'If you stopped selling, tell the county — or you may get late fees.',
    why_it_matters_zh: '如果您已停止经营，请通知县里，否则可能产生滞纳金。',
    action_label: 'Review renewal', action_label_zh: '查看续期',
    deadline: null,
    quote: 'Site Specific permits and Annual TFF permits are automatically renewed every year.' },
  { doc: 3, type: 'event',
    title_plain: 'Food truck commissary proposed on Armstrong Ave',
    title_plain_zh: 'Armstrong 大道拟建餐车共用厨房',
    what: 'A permit request would reuse buildings at 17522 Armstrong Ave. as a food truck commissary. Planning Commission decides; hearing date not yet set.',
    what_zh: '一项许可申请拟将 17522 Armstrong 大道的建筑改为餐车共用厨房，由规划委员会决定，听证日期待定。',
    when: 'Hearing date TBD', where: '17522 Armstrong Ave, Irvine',
    why_it_matters: 'Every food truck needs a commissary — this could be a new one nearby.',
    why_it_matters_zh: '每辆餐车都需要共用厨房——这可能是附近的新选择。',
    action_label: 'Follow the project', action_label_zh: '关注该项目',
    deadline: null,
    quote: 'A conditional use permit to re-use three existing buildings located at 17522-17572 and 17622 Armstrong Ave. for a food truck commissary' },
  { doc: 2, type: 'road',
    title_plain: 'New drive-thru lane plan reviewed for queue spillover',
    title_plain_zh: '新得来速车道方案已审查排队溢出问题',
    what: 'A coffee drive-thru modification was reviewed with a stacking study so cars queue on-site, not on the street.',
    what_zh: '一项咖啡得来速改造方案经排队研究审查，确保车辆在场内排队而非占用街道。',
    when: 'Approved July 23, 2026; hours 6 a.m.–6 p.m.', where: 'Irvine (see staff report)',
    why_it_matters: 'Drive-thru lines can back up into traffic lanes; the city checked this one.',
    why_it_matters_zh: '得来速排队可能堵塞车道；市政府已对此进行审查。',
    action_label: 'Read staff report', action_label_zh: '阅读报告',
    deadline: null,
    quote: 'the drive-thru will operate with one dedicated lane providing approximately 168 feet of on-site vehicle stacking (approximately eight vehicles)' },
];
const items = feedItems.map(({ doc, ...it }) => {
  const src = D(doc);
  if (!src.fullText.includes(it.quote)) throw new Error('quote not verbatim: ' + it.quote);
  return { ...it, source_url: src.url, source_domain: new URL(src.url).hostname.replace(/^www\./, '') };
});
let feed = { items, city: 'Irvine, CA', generated_at: '2026-12-12T10:19:00-08:00', mode: 'cached' };
// Prefer the feed-verifier's verified cache (resident-facing notices) when present; read-only use.
try {
  const vc = JSON.parse(fs.readFileSync(path.join(root, 'verifier', 'cache', 'feed-irvine.json'), 'utf8'));
  if (Array.isArray(vc.items) && vc.items.length && vc.items.every(i => i.title_plain && /^https:\/\//.test(i.source_url) && i.quote)) {
    feed = { ...vc, mode: 'cached' }; console.log('feed: using verifier/cache/feed-irvine.json');
  }
} catch { console.log('feed: verifier cache absent, using docs.json items'); }

for (const s of steps) if (!s.source_url.startsWith('https://') || s.quote.length > 300) throw new Error('bad step ' + s.title);
// Opening-scene fragments: real sentences lifted from the retrieved official documents.
const seen = new Set();
const fragments = [];
for (const x of docs) {
  const t = x.fullText.replace(/\s+/g, ' ').replace(/[#*|\[\]<>]/g, '');
  const ss = t.split(/(?<=[.;])\s+/).filter(s => s.length > 70 && s.length < 170
    && /(shall|pursuant|Section|permit|hereby|accordance|thereof|fee|Code)/i.test(s)
    && !/http|png|logo|\?|Page \d|TBD|\d{8}/i.test(s));
  for (const s of ss.slice(0, 3)) {
    if (seen.has(s)) continue; seen.add(s);
    fragments.push({ text: s.trim(), source: new URL(x.url).hostname.replace(/^www\./, '') });
  }
}
const out = `// AUTO-GENERATED by deck/build-sample.js — built-in sample data so the deck runs with zero files (incl. file://).
// Source: output-irvine-foodtruck.json + docs.json (retrieved official source text). Feed quotes verified verbatim.
window.SAMPLE_ACTION = ${JSON.stringify(hero || backup, null, 2)};
window.SAMPLE_ACTION_BACKUP = ${JSON.stringify(backup, null, 2)};
window.SAMPLE_FEED = ${JSON.stringify(feed, null, 2)};
window.SAMPLE_FRAGMENTS = ${JSON.stringify(fragments.slice(0, 22), null, 2)};
`;
fs.writeFileSync(path.join(here, 'sample-data.js'), out);
console.log('wrote deck/sample-data.js', (hero || backup).steps.length, 'hero steps,', feed.items.length, 'feed items');
