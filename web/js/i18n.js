// 多语言（界面文字 + 省市县名）。
//   键就是中文原文：t('排行') → 当前语言的译文，缺译时原样返回中文。占位符写成 {name}：t('共 {n} 个城市', { n })。
//   地名：pn('杭州市') → 当前语言的省 / 市 / 县名（拼音、韩文、俄文转写或日文汉字），无译名时原样返回。
//   译文文件：web/data/i18n/<语言>.json = { ui: {中文: 译文}, names: {中文地名: 译名}, chars: '简繁对照串' }
//   由 pipeline/96-i18n.mjs 生成（界面词条从源码里的 t('…') 与 data-i18n 属性提取）。
//   切换语言 = 记到 localStorage 后重新载入页面（地址栏里的视角、镜头等状态会保留）。
export const LANGS = [
  { code: 'zh', label: '简体中文', html: 'zh-CN' },
  { code: 'zh-Hant', label: '繁體中文', html: 'zh-Hant' },
  { code: 'en', label: 'English', html: 'en' },
  { code: 'ja', label: '日本語', html: 'ja' },
  { code: 'ko', label: '한국어', html: 'ko' },
  { code: 'es', label: 'Español', html: 'es' },
  { code: 'fr', label: 'Français', html: 'fr' },
  { code: 'ru', label: 'Русский', html: 'ru' },
];
const KEY = 'chinaciv:lang';
const ls = (fn) => { try { return fn(); } catch { return null; } };
const known = (c) => LANGS.find((L) => L.code.toLowerCase() === String(c || '').toLowerCase())?.code || null;
function fromBrowser() {
  for (const raw of (navigator.languages || [navigator.language || ''])) {
    const l = String(raw).toLowerCase();
    if (/^zh-(tw|hk|mo)|^zh-hant/.test(l)) return 'zh-Hant';
    if (l.startsWith('zh')) return 'zh';
    const c = known(l.split('-')[0]);
    if (c) return c;
  }
  return 'en'; // 不在 8 种之内的浏览器语言（de、pt…）回退英文
}
const urlLang = known(/[?&#]lang=([\w-]+)/.exec(location.search + location.hash)?.[1]);
if (urlLang) ls(() => localStorage.setItem(KEY, urlLang));
export const LANG = urlLang || known(ls(() => localStorage.getItem(KEY))) || fromBrowser();
export const isZh = LANG === 'zh';
// 汉字圈：大数用 万 / 亿（億 / 억），其他语言用 K / M / B
export const CJK = LANG === 'zh' || LANG === 'zh-Hant' || LANG === 'ja' || LANG === 'ko';
export const LOCALE = LANGS.find((L) => L.code === LANG).html;

let UI = {}, NAMES = {}, S2T = null;
// 在 main.js 启动时最先等待；简体中文不需要下载任何东西
export async function loadLang() {
  document.documentElement.lang = LOCALE;
  if (isZh) return;
  try {
    const r = await fetch(`data/i18n/${LANG}.json`);
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    UI = d.ui || {}; NAMES = d.names || {};
    if (d.chars) { S2T = new Map(); const s = [...d.chars]; for (let i = 0; i + 1 < s.length; i += 2) S2T.set(s[i], s[i + 1]); }
  } catch (e) { console.warn('i18n', LANG, e); }
}
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? '') : m)) : s);
// 繁体：没有整句译文的数据文字（景点名等）逐字转换
const s2t = (s) => { if (!S2T || !s) return s; let o = ''; for (const ch of String(s)) o += S2T.get(ch) || ch; return o; };
export function t(s, vars) {
  if (s == null) return '';
  const k = String(s);
  if (!isZh && !(k in UI) && /[㐀-鿿]/.test(k)) MISS.add(k);
  const v = isZh ? k : UI[k] ?? (S2T ? s2t(k) : k);
  return fill(v, vars);
}
// 缺译词条（调试 / pipeline/97-i18n-crawl.mjs 用）：非中文界面下 t() 查不到译文、且含汉字的键
const MISS = new Set();
globalThis.__i18nMiss = MISS;
// 地名（省 / 地级 / 县级）；去掉首尾空白再查
export function pn(name) {
  if (isZh || name == null) return name ?? '';
  const k = String(name).trim();
  return NAMES[k] ?? UI[k] ?? (S2T ? s2t(k) : k);
}
// 数据里的专有名词（景点、学校、站点…）：繁体逐字转换，其他语言保留中文
export const dn = (s) => (S2T ? s2t(s) : s ?? '');
// 当前语言的 HTML：把 [data-i18n] 等属性的元素换成译文（index.html 的静态文字）
export function applyDom(root = document) {
  if (isZh) return;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.getAttribute('data-i18n') || el.textContent.trim());
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.getAttribute('data-i18n-html') || el.innerHTML.trim());
  for (const [attr, name] of [['data-i18n-title', 'title'], ['data-i18n-aria', 'aria-label'], ['data-i18n-ph', 'placeholder']])
    for (const el of root.querySelectorAll(`[${attr}]`)) el.setAttribute(name, t(el.getAttribute(attr) || el.getAttribute(name)));
}
export function setLang(code) {
  code = known(code) || 'zh';
  ls(() => localStorage.setItem(KEY, code));
  // 去掉地址里的 lang= 参数，避免它覆盖刚选的语言
  const u = new URL(location.href);
  u.searchParams.delete('lang');
  u.hash = u.hash.replace(/([#&])lang=[\w-]+&?/, '$1').replace(/[#&]$/, '');
  location.replace(u.toString());
  if (u.toString() === location.href) location.reload();
}
// 大数：汉字圈用 万 / 亿，其他语言 K / M / B；unit 若以 万 / 亿 / 千 开头（「万人」「亿元」），非汉字圈先乘回去
const BIG = { zh: ['万', '亿'], 'zh-Hant': ['萬', '億'], ja: ['万', '億'], ko: ['만', '억'] };
// 西 / 法 / 俄等用小数逗号（1,5 M），英文与汉字圈保持小数点
const DEC_COMMA = ['es', 'fr', 'ru'].includes(LANG);
const fx = (v, d) => { const r = v.toFixed(d); return DEC_COMMA ? r.replace('.', ',') : r; };
export function bigNum(x, unit = '') {
  if (x == null || !isFinite(x)) return { s: '—', unit: t(unit) };
  let u = unit || '';
  if (!CJK) { const m = /^(万|亿|千|百万)(.*)$/.exec(u); if (m) { x *= { 万: 1e4, 亿: 1e8, 千: 1e3, 百万: 1e6 }[m[1]]; u = m[2].trim(); } }
  const a = Math.abs(x);
  let s;
  if (CJK) {
    const [w, y] = BIG[LANG];
    if (a >= 1e8) s = fx(x / 1e8, a >= 1e9 ? 1 : 2) + y;
    else if (a >= 1e4) s = fx(x / 1e4, a >= 1e5 ? 0 : 1) + w;
  } else {
    if (a >= 1e12) s = fx(x / 1e12, a >= 1e13 ? 1 : 2) + 'T';
    else if (a >= 1e9) s = fx(x / 1e9, a >= 1e10 ? 1 : 2) + 'B';
    else if (a >= 1e6) s = fx(x / 1e6, a >= 1e7 ? 1 : 2) + 'M';
    else if (a >= 1e4) s = fx(x / 1e3, a >= 1e5 ? 0 : 1) + 'K';
  }
  if (!s) {
    if (a >= 100) s = Math.round(x).toLocaleString(LOCALE);
    else if (a >= 1) s = fx(x, 1).replace(/[.,]0$/, '');
    else if (a === 0) s = '0';
    else s = DEC_COMMA ? String(+x.toPrecision(2)).replace('.', ',') : x.toPrecision(2);
  }
  return { s, unit: u ? t(u) : '' };
}

// 顶层等待：任何 import 本模块的代码（包括在模块顶层定义视角名的 lenses.js 等）都在译文载入后才执行
await loadLang();
applyDom();
