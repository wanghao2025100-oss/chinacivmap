// 多语言文件：web/data/i18n/<语言>.json = { ui, names, chars }
//   ui：界面词条。键 = 中文原文，来自
//       ① web/js/*.js 里的 t('…') / t("…") 字面量；② web/index.html、404.html 的 data-i18n* 属性；
//       ③ 数据里会显示在界面上的标签（图层标题、字段名 / 单位 / 说明、指标名…，见 DATA_KEYS）。
//     译文源文件：i18n/<语言>.json（人工 / 模型翻译后提交到仓库）；繁体中文由 OpenCC 自动转换，不需要源文件。
//   names：省 / 地级 / 县级地名（pipeline/i18n-names.mjs 生成，不需要人工翻译）。
//   chars：繁体 / 日文的逐字转换表，用于数据里没有整句译文的专有名词（景点、学校…）。
// 用法：node pipeline/96-i18n.mjs          生成 web/data/i18n/*.json，并写出 i18n/_keys.json（全部待译词条）
//       node pipeline/96-i18n.mjs --check  只报告各语言缺译 / 多余词条
import fs from 'node:fs';
import path from 'node:path';
import OpenCC from 'opencc-js';
import { ROOT } from '../lib/grid.mjs';
import { buildNames } from './i18n-names.mjs';

const WEB = path.join(ROOT, 'web');
const SRC = path.join(ROOT, 'i18n');
const OUT = path.join(WEB, 'data/i18n');
const LANGS = ['zh-Hant', 'en', 'ja', 'ko', 'es', 'fr', 'ru'];
const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const hasHan = (s) => /[　-〿㐀-鿿＀-￯]/.test(s); // 含全角标点的分隔符键（「、」「；」）也要译

// ---------- ① 源码里的 t('…') ----------
const keys = new Map(); // key → 出处
const add = (k, where) => { if (k == null) return; k = String(k); if (!k.trim() || !hasHan(k)) return; if (!keys.has(k)) keys.set(k, where); };
const unq = (body, q) => body.replace(/\\(.)/g, (m, c) => (c === 'n' ? '\n' : c === q || c === '\\' ? c : c === 'u' ? m : m));
const T_RE = /(?<![\w$.])t\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g;
for (const f of fs.readdirSync(path.join(WEB, 'js')).filter((x) => x.endsWith('.js'))) {
  const s = fs.readFileSync(path.join(WEB, 'js', f), 'utf8');
  for (const m of s.matchAll(T_RE)) add(m[1] != null ? unq(m[1], "'") : unq(m[2], '"'), 'js/' + f);
}
// ---------- ② HTML 属性 ----------
const unEnt = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
for (const f of ['index.html', '404.html']) {
  const p = path.join(WEB, f); if (!fs.existsSync(p)) continue;
  const s = fs.readFileSync(p, 'utf8');
  for (const m of s.matchAll(/data-i18n(?:-html|-title|-aria|-ph)?="([^"]*)"/g)) {
    if (!m[1]) console.warn(`${f}: 空的 ${m[0]}（请把中文写进属性值）`);
    add(unEnt(m[1]), f);
  }
}
// ---------- ③ 数据标签 ----------
function DATA_KEYS() {
  const man = readJSON(path.join(WEB, 'data/manifest.json'));
  for (const l of man.layers) {
    add(l.title, 'manifest'); add(l.desc, 'manifest');
    for (const f of l.fields || []) { add(f.label, 'manifest'); add(f.unit, 'manifest'); add(f.desc, 'manifest'); for (const c of f.categories || []) add(typeof c === 'string' ? c : c?.label, 'manifest'); }
  }
  const tab = readJSON(path.join(WEB, 'data/table.json'));
  for (const lv of Object.values(tab)) for (const col of Object.values(lv)) { add(col.label, 'table'); add(col.unit, 'table'); add(col.desc, 'table'); }
  for (const f of EXTRA_DATA) { try { f(add); } catch (e) { console.warn('data keys', e.message); } }
}
// 其他模块报告的「数据里来的界面文字」（按需补充）
const EXTRA_DATA = [
  // rankings / explorer / timeline 以变量传给 t() 的单位
  (add) => { for (const u of ['人', '亿元', '元', '人/10万人', '年', '岁', '点', '人/km²', '万元/km²', '万人']) add(u, 'units'); },
  // civ.json：等级名、称号、区划、产出含义、真实总量说明、资源与奇观规则、产出公式分量
  (add) => {
    const L = (n) => readJSON(path.join(WEB, 'data/layers', n + '.json'));
    const civ = L('civ'), N = civ.nation || {};
    add(N.scope, 'civ'); for (const v of Object.values(N.pointMeaning || {})) add(v, 'civ');
    for (const r of Object.values(N.real || {})) { for (const k of ['label', 'src', 'nbsNote', 'unit', 'scope']) add(r?.[k], 'civ'); add(r?.also?.label, 'civ'); add(r?.also?.unit, 'civ'); }
    add(N.gdp?.unit, 'civ'); add(N.rdTotal?.unit, 'civ'); add(N.pop?.src, 'civ');
    for (const y of Object.values(civ.civ?.yieldFormulas || {})) for (const p of y.parts || []) add(p.label, 'civ');
    for (const c of civ.cities || []) { add(c.tierName, 'civ'); add(c.specialty?.title, 'civ'); add(c.pop?.scope, 'civ'); for (const d of c.districts || []) add(d.label, 'civ'); }
    for (const w of civ.wonders || []) { add(w.rule, 'civ'); add(w.metric, 'civ'); add(w.unit, 'civ'); }
    for (const r of Object.values(civ.resources || {})) { add(r.label, 'civ'); add(r.rule, 'civ'); }
    for (const p of civ.provinces || []) for (const r of p.resources || []) add(r.label, 'civ');
    for (const x of civ.civ?.cropCodes || []) add(typeof x === 'string' ? x : x?.label ?? x?.name, 'civ');
    const census = L('census'); for (const x of census.civ?.ethnicList || []) add(typeof x === 'string' ? x : x?.name, 'census');
    for (const x of civ.civ?.ethnicList || []) add(typeof x === 'string' ? x : x?.name, 'civ');
    const adv = L('advisors'); for (const a of adv.advisors || []) { add(a.name, 'advisors'); add(a.domain, 'advisors'); }
    for (const i of adv.insights || []) { for (const e of i.evidence || []) add(e.label, 'advisors'); for (const x of i.sources || []) add(typeof x === 'string' ? x : x?.name, 'advisors'); }
    const mining = L('mining'); for (const p of mining.points || []) add(p.props?.commodityZh, 'mining');
    const cv = L('cityview').cv || {};
    for (const [k, fd] of Object.entries(cv.fields || {})) { const lb = fd?.label || ''; if (/^ind/.test(k)) add(lb.replace(/^行业[A-Z] /, '').replace(/^行业大类：/, '').replace(/ ?就业占比$/, ''), 'cityview'); else if (/^occ_/.test(k)) add(lb.replace(/^职业(中类)?：/, '').replace(/ 占比$/, ''), 'cityview'); }
    for (const c of [...Object.values(cv.cities || {}), ...Object.values(cv.provinces || {})]) add(c?.eth?.topMinority, 'cityview');
    for (const l of L('southsea').labels || []) add(l.name, 'southsea');
    const man = readJSON(path.join(WEB, 'data/manifest.json'));
    for (const l of man.layers) { add(String(l.title || '').replace(/（.*$/, ''), 'manifest'); add(l.year != null ? String(l.year) : null, 'manifest'); add(String(l.year || '').split('（')[0], 'manifest'); for (const tb of l.tables || []) add(tb.label, 'manifest'); }
    const tab = readJSON(path.join(WEB, 'data/table.json'));
    for (const v of Object.values(tab.city?.['cities.capital']?.values || {})) add(v, 'table');
  },
  (add) => { for (const u of ['吨', '处', '座', '人次', '万吨', '小时', 'TEU', '万', '亿']) add(u, 'units'); },
  // help.js：百科里显示的数据说明
  (add) => {
    const civ = readJSON(path.join(WEB, 'data/layers/civ.json')).civ || {};
    add(civ.yieldFormulas?.food?.formula?.replace(/食物/g, '产出'), 'civ');
    for (const x of civ.yieldNotes || []) add(x, 'civ');
    for (const k of ['priority', 'precision', 'nonStats']) { const v = civ.resourceRules?.[k]; for (const x of [].concat(v ?? [])) add(x, 'civ'); }
    for (const x of civ.wonderRules || []) add(typeof x === 'string' ? x : x?.text, 'civ');
    const src = readJSON(path.join(WEB, 'data/sources.json'));
    for (const l of src.layers || []) add(l.title, 'sources');
    for (const d of src.docs || []) add(d.layerTitle, 'sources');
    const man = readJSON(path.join(WEB, 'data/manifest.json'));
    for (const l of man.layers) add(String(l.title || '').replace(/（.*?）/g, ''), 'manifest');
  },
  // 第二轮（2026-11-28 修复清单）：顾问简报模板、数据来源机构名、运行时收集的缺译句子
  (add) => {
    const adv = readJSON(path.join(WEB, 'data/layers/advisors.json'));
    for (const k of adv.i18nKeys || []) add(k, 'advisors');
    const src = readJSON(path.join(WEB, 'data/sources.json'));
    for (const p of src.publishers || []) { add(p.name, 'sources'); for (const s of p.sources || []) { for (const x of [].concat(s.publisher ?? [])) add(x, 'sources'); for (const x of [].concat(s.license ?? [])) add(x, 'sources'); } }
    for (const d of src.docs || []) for (const g of d.gaps || []) add(g.heading, 'sources');
    for (const p of src.publishers || []) for (const x of p.sources || []) { for (const n of x.names || []) add(n, 'sources'); for (const n of x.notes || []) add(n, 'sources'); for (const n of x.retrieved || []) add(n, 'sources'); }
    const man = readJSON(path.join(WEB, 'data/manifest.json'));
    for (const l of man.layers) for (const s of l.sources || []) { add(s.publisher, 'manifest'); add(s.name, 'manifest'); }
    const civ = readJSON(path.join(WEB, 'data/layers/civ.json'));
    const m = /（([^（）]+)）\s*$/.exec(civ.nation?.pop?.src || ''); if (m) add(m[1], 'civ');
    const rt = path.join(SRC, '_runtime_keys.json');
    if (fs.existsSync(rt)) for (const k of readJSON(rt)) add(k, 'runtime');
  },
];
DATA_KEYS();

// ---------- 地名 ----------
const grid = readJSON(path.join(WEB, 'data/grid.json'));
const placeList = [];
for (const p of Object.values(grid.provinces)) placeList.push({ name: p.name, level: 'prov' });
for (const c of Object.values(grid.cities)) placeList.push({ name: c.name, level: 'city' });
for (const c of grid.counties) placeList.push({ name: c[1], level: 'county' });
try { for (const n of readJSON(path.join(WEB, 'data/layers/advisors.json')).i18nPlaces || []) placeList.push({ name: n, level: /省$|自治区$|特别行政区$/.test(n) ? 'prov' : 'county' }); } catch { /* */ }
// 省名简称（横幅等用「浙江」而不是「浙江省」时）
for (const p of Object.values(grid.provinces)) { const short = p.name.replace(/(省|市|壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区)$/, ''); if (short !== p.name) placeList.push({ name: short, level: 'prov' }); }
const { names } = buildNames(placeList);

// ---------- 逐字转换表 ----------
const t2 = OpenCC.Converter({ from: 'cn', to: 'tw' });
const jp = OpenCC.Converter({ from: 'cn', to: 'jp' });
const allChars = new Set();
const scan = (s) => { for (const ch of s) if (/[㐀-鿿]/.test(ch)) allChars.add(ch); };
for (const f of fs.readdirSync(path.join(WEB, 'data/layers'))) scan(fs.readFileSync(path.join(WEB, 'data/layers', f), 'utf8'));
for (const k of keys.keys()) scan(k);
const charMap = (conv) => { let s = ''; for (const ch of allChars) { const v = conv(ch); if (v !== ch && [...v].length === 1) s += ch + v; } return s; };

// ---------- 输出 ----------
const keyList = [...keys.keys()].sort();
fs.mkdirSync(SRC, { recursive: true });
fs.writeFileSync(path.join(SRC, '_keys.json'), JSON.stringify(Object.fromEntries(keyList.map((k) => [k, keys.get(k)])), null, 1) + '\n');
const check = process.argv.includes('--check');
fs.mkdirSync(OUT, { recursive: true });
for (const L of LANGS) {
  let ui = {};
  if (L === 'zh-Hant') for (const k of keyList) ui[k] = t2(k);
  else {
    const f = path.join(SRC, L + '.json');
    const src = fs.existsSync(f) ? readJSON(f) : {};
    const miss = keyList.filter((k) => !(k in src)), extra = Object.keys(src).filter((k) => !keys.has(k));
    console.log(`${L}: ${keyList.length - miss.length}/${keyList.length} 已译${miss.length ? `，缺 ${miss.length}` : ''}${extra.length ? `，多余 ${extra.length}` : ''}`);
    for (const k of keyList) if (k in src) ui[k] = src[k];
    // 占位符必须一致
    for (const k of keyList) if (k in src) { const a = (k.match(/\{\w+\}/g) || []).sort().join(), b = (String(src[k]).match(/\{\w+\}/g) || []).sort().join(); if (a !== b) console.warn(`  ${L} 占位符不一致：${k} → ${src[k]}`); }
  }
  if (check) continue;
  const out = { ui, names: names[L] };
  if (L === 'zh-Hant') out.chars = charMap(t2);
  if (L === 'ja') out.chars = charMap(jp);
  fs.writeFileSync(path.join(OUT, L + '.json'), JSON.stringify(out));
  console.log(`  → web/data/i18n/${L}.json ${(fs.statSync(path.join(OUT, L + '.json')).size / 1024).toFixed(0)} KB`);
}
console.log(`词条 ${keyList.length}，地名 ${Object.keys(names.en).length}`);
