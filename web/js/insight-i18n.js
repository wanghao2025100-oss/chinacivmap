// 顾问简报（data/layers/advisors.json）的多语言文字。
//   每条洞见带 tpl: { title, text, resolution }（把地名、数字换成 {p1} {n1} 等占位符的中文句子 = 翻译键）
//   和 vars（占位符的值），由 pipeline/85-advisors.mjs 生成。简体中文直接用原句（与以前逐字相同）。
//   vars 类型：place {zh, parts?} → pn()；num {v, d, unit?, sign?} → 万 / 亿 或 K / M / B；pct {v, d} → 本地百分数；
//   text {zh} → t()；name {zh}（电站、机场、奇观等专有名词）→ dn()；list {sep, items: [{tpl, vars}]} → 每项按模板翻译后用 t(sep) 连接。
import { t, pn, dn, isZh, CJK, LANG, LOCALE, bigNum } from './i18n.js';

const NF = new Map();
const nf = (o) => { const k = JSON.stringify(o); if (!NF.has(k)) NF.set(k, new Intl.NumberFormat(LOCALE, o)); return NF.get(k); };
// 「省 + 市 + 县」组合地名：汉字圈直接相连（韩文用空格），其他语言由小到大用逗号隔开（Xihu, Hangzhou, Zhejiang）
function place(v) {
  if (!v.parts) return pn(v.zh);
  const p = v.parts.map(pn);
  if (LANG === 'zh-Hant' || LANG === 'ja') return p.join('');
  if (LANG === 'ko') return p.join(' ');
  return p.reverse().join(', ');
}
function num(v) {
  if (v.v == null) return '—';
  const u = v.unit || '';
  if (Math.abs(v.v) >= 1e4 || /^(万|亿|千|百万)/.test(u)) {
    const b = bigNum(v.v, u);
    return b.unit && b.s !== '—' ? b.s + (CJK ? '' : ' ') + b.unit : b.s;
  }
  const d = v.d || 0;
  const s = nf({ minimumFractionDigits: d, maximumFractionDigits: d }).format(v.sign ? Math.abs(v.v) : v.v);
  const signed = v.sign ? (v.v >= 0 ? '+' : '−') + s : s;
  return u ? signed + (CJK ? '' : ' ') + t(u) : signed;
}
function pctS(v) {
  if (v.v == null) return '—';
  const d = v.d || 0;
  return nf({ style: 'percent', minimumFractionDigits: d, maximumFractionDigits: d }).format(v.v);
}
function value(v) {
  switch (v?.type) {
    case 'place': return place(v);
    case 'num': return num(v);
    case 'pct': return pctS(v);
    case 'text': return t(v.zh);
    case 'name': return dn(v.zh);
    case 'year': return String(v.v);
    case 'list': return (v.items || []).map((it) => render(it.tpl, it.vars)).join(t(v.sep || '、'));
    default: return v?.zh ?? '';
  }
}
function render(tpl, vars) {
  const m = {};
  for (const [k, v] of Object.entries(vars || {})) m[k] = value(v);
  return t(tpl, m);
}

// 洞见的 title / text / resolution（纯文本，调用方自己转义）
export function insightText(ins, field) {
  if (!ins) return '';
  const zh = ins[field] ?? '';
  if (isZh || !ins.tpl || ins.tpl[field] == null) return zh;
  if (ins.tpl[field] === '') return '';
  return render(ins.tpl[field], ins.vars);
}

// 整份 advisors.json 里要经 t() 翻译的全部中文（85-advisors.mjs 已把同样的清单写在 i18nKeys 里）
export function insightKeys(json) {
  if (json?.i18nKeys) return json.i18nKeys;
  const keys = new Set();
  const k = (s) => { if (s) keys.add(s); };
  const walk = (vars) => {
    for (const v of Object.values(vars || {})) {
      if (v.type === 'text') k(v.zh);
      else if (v.type === 'num' && v.unit) { k(v.unit); const m = /^(万|亿|千|百万)(.*)$/.exec(v.unit); if (m) k(m[2].trim()); }
      else if (v.type === 'list') { k(v.sep); for (const it of v.items || []) { k(it.tpl); walk(it.vars); } }
    }
  };
  for (const x of json?.insights || []) { for (const f of ['title', 'text', 'resolution']) k(x.tpl?.[f]); walk(x.vars); }
  return [...keys];
}
