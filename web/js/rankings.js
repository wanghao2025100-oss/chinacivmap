// 排行榜（🏆，与「探索」并列，收在顾问团选择条里）：省级 31 个省区市 / 城市（城市视图里的全部城市单位）
//   · 指标全部取现有数据列（civ.json 的人口 / GDP / 人均 GDP / 六项产出，table.json 的收入、教育、城镇化、医疗…），
//     不改口径、不编数据；缺值显示「暂无」并排在最后。
//   · 点表头升降序；点一行 → 地图定位到该省 / 城市；「按此指标给地图上色」→ 生成视角 rank:<级别>:<指标>（五档分位，图例显示分档）。
//   · 每个指标显示年份与来源（沿用百科 / 来源信息：civ 规则、manifest 与 table.json 的字段说明）。
//   · 地址：rank=<prov|city>:<指标>:<asc|desc>（排行榜打开时）；上色视角走 lens=rank:…，分享链接可直接复原。
// 本模块给 app 增加：app.openRankings(level?, key?, dir?)。
import { fmt } from './scales.js';
import { t, pn, dn, isZh, bigNum, LOCALE, CJK } from './i18n.js';
import { noFaith } from './prefs.js';

let APP = null, STORE = null, EL = null;
let state = { level: 'prov', key: 'gdp', dir: 'desc' };
let T = null; // table.json（打开排行榜时才载入）
const NOSTATS = new Set([710000, 810000, 820000]);
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isN = (v) => typeof v === 'number' && isFinite(v);

// ---------- 指标 ----------
// get(row) → { v, est?, year? } | number | null；fmtV(v) → 显示文本；year / src：表头说明
const YK = [['food', t('食物')], ['production', t('生产力')], ['gold', t('金币')], ['science', t('科技')], ['culture', t('文化')], ['faith', t('信仰')]];
const tv = (level, col, ad) => { const c = T?.[level]?.[col]; return c ? c.values?.[ad] ?? c.values?.[String(ad)] ?? null : null; };
const tMeta = (level, col) => T?.[level]?.[col] || null;
const layerSrc = (id) => { const m = STORE.meta(id); if (!m) return ''; const pubs = [...new Set((m.sources || []).map((s) => s.publisher || s.name).filter(Boolean))]; const s = pubs.slice(0, 2).map((v) => t(v)).join(isZh ? '、' : ', '); return pubs.length > 2 ? t('{list} 等', { list: s }) : s; };
// 简体中文保持原样（万 / 亿）；其他语言走 bigNum（汉字圈 萬 / 億，其余 K / M / B）
const wan = (v) => !isZh ? bigNum(v).s : (v >= 1e8 ? (v / 1e8).toFixed(2) + ' 亿' : (v / 1e4).toLocaleString(LOCALE, { maximumFractionDigits: v >= 1e7 ? 0 : 1 }) + ' 万');
const yuanYi = (v) => !isZh ? bigNum(v * 1e8).s : (v >= 1e4 ? (v / 1e4).toFixed(2) + ' 万亿' : v.toLocaleString(LOCALE, { maximumFractionDigits: v >= 1000 ? 0 : 1 }) + ' 亿');
const int = (v) => Math.round(v).toLocaleString(LOCALE);
// 显示用单位：「亿元」列在非简体中文下已换算成元；「万人」等前缀单位交给 bigNum（非汉字圈乘回去）
// 非中文：千瓦时 → kWh、立方米 → m³ 等换成国际符号，「亿千瓦时」「万立方米」的 万 / 亿 乘进数值（bigNum：K / M / B 或 萬 / 億）
const SI_UNIT = { 千瓦时: 'kWh', 立方米: 'm³', 千瓦: 'kW', 平方米: 'm²', 平方公里: 'km²', 公里: 'km', 千米: 'km', 公斤: 'kg', 千克: 'kg' };
const siParts = (u) => { if (SI_UNIT[u]) return { mul: 1, si: SI_UNIT[u] }; const m = /^(百万|万|亿)(.+)$/.exec(u || ''); return m && SI_UNIT[m[2]] ? { mul: { 万: 1e4, 亿: 1e8, 百万: 1e6 }[m[1]], si: SI_UNIT[m[2]] } : null; };
const dispUnit = (u) => (isZh || !u ? u || '' : u === '亿元' ? t('元') : siParts(u)?.si || bigNum(1, u).unit);
const dec = (d) => (v) => v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });

function provMetrics() {
  const M = [
    { key: 'pop', label: t('人口'), unit: '人', fmtV: wan, year: t('2025 年末'), src: t('各省 2025 年统计公报'), get: (p) => p.pop?.value ?? null },
    { key: 'gdp', label: t('GDP'), unit: '亿元', fmtV: yuanYi, year: '2025', src: t('各省 2025 年统计公报（经聚汇数据汇编）'), get: (p) => p.gdp?.value ?? null },
    { key: 'gdppc', label: t('人均 GDP'), unit: '元', fmtV: int, col: 'economy.gdpPerCapita2025', layer: 'economy', get: (p) => tv('province', 'economy.gdpPerCapita2025', p.adcode) },
    { key: 'income', label: t('居民人均可支配收入'), unit: '元', fmtV: int, col: 'livelihood.income2025', layer: 'livelihood', yearNote: t('2025（缺 2025 的省用 2024）'),
      get: (p) => { const v = tv('province', 'livelihood.income2025', p.adcode); if (v != null) return { v, year: 2025 }; const w = tv('province', 'livelihood.income2024', p.adcode); return w != null ? { v: w, year: 2024 } : null; } },
    { key: 'college', label: t('大学文化程度'), unit: '人/10万人', fmtV: int, col: 'census.collegePer100k', layer: 'census', year: t('2020（七普）'), get: (p) => tv('province', 'census.collegePer100k', p.adcode) },
    { key: 'eduyears', label: t('平均受教育年限'), unit: '年', fmtV: dec(2), col: 'census.avgYears15', layer: 'census', year: t('2020（七普）'), get: (p) => tv('province', 'census.avgYears15', p.adcode) },
    { key: 'urban', label: t('城镇化率'), unit: '%', fmtV: dec(1), col: 'livelihood.urbanRate2025', layer: 'livelihood', yearNote: t('2025（缺 2025 的省用 2020 七普）'),
      get: (p) => { const v = tv('province', 'livelihood.urbanRate2025', p.adcode); if (v != null) return { v, year: 2025 }; const w = tv('province', 'population.urbanRate2020', p.adcode); return w != null ? { v: w, year: 2020 } : null; } },
    { key: 'doctors', label: t('每千人医师'), unit: '人', fmtV: dec(2), col: 'livelihood.doctorsPer1k2025', layer: 'livelihood', yearNote: t('2025（缺 2025 的省用 2024）'),
      get: (p) => { const v = tv('province', 'livelihood.doctorsPer1k2025', p.adcode); if (v != null) return { v, year: 2025 }; const w = tv('province', 'livelihood.doctorsPer1k2024', p.adcode); return w != null ? { v: w, year: 2024 } : null; } },
    { key: 'lifeexp', label: t('出生预期寿命'), unit: '岁', fmtV: dec(1), col: 'livelihood.lifeExp2019', layer: 'livelihood', year: '2019', get: (p) => tv('province', 'livelihood.lifeExp2019', p.adcode) },
  ];
  for (const [k, n] of YK) M.push({ key: 'y_' + k, label: n, unit: '点', fmtV: int, yield: k, year: t('随分量（本图合成）'), src: t('本图合成，全国合计 100,000 点（见百科「产出」）'), get: (p) => p.yields?.[k] ?? null });
  return M;
}
function cityMetrics() {
  const M = [
    { key: 'pop', label: t('人口（全市常住）'), unit: '人', fmtV: wan, year: t('2025 年末（港澳 2021）'), src: t('各市 2025 年统计公报；54 市为估算（标 ≈）'), get: (c) => (c.pop ? { v: c.pop.value, est: !!c.pop.est, year: c.pop.year } : null) },
    { key: 'gdp', label: t('GDP'), unit: '亿元', fmtV: yuanYi, year: '2025', src: t('各市 2025 年统计公报（多经聚汇数据汇编）；推算值标 ≈'), get: (c) => (c.gdp ? { v: c.gdp.value, est: !!(c.gdp.method && !/^reported|official/.test(c.gdp.method)), year: c.gdp.year } : null) },
    { key: 'gdppc', label: t('人均 GDP'), unit: '元', fmtV: int, year: '2025', src: t('官方人均 GDP，或 GDP ÷ 常住人口（标 ≈）'), get: (c) => (c.gdpPerCap ? { v: c.gdpPerCap.value, est: !!c.gdpPerCap.est } : null) },
    { key: 'income', label: t('居民人均可支配收入'), unit: '元', fmtV: int, col: 'livelihood.income', layer: 'livelihood', yearNote: t('最新公报年份（2022–2025，见单元格）'),
      get: (c) => { const v = tv('city', 'livelihood.income', c.adcode), e = tv('city', 'livelihood.incomeEst', c.adcode), y = tv('city', 'livelihood.incomeYear', c.adcode); if (v != null) return { v, year: y }; return e != null ? { v: e, est: true, year: y } : null; } },
    { key: 'college', label: t('大学文化程度'), unit: '人/10万人', fmtV: int, col: 'census.collegePer100k', layer: 'census', year: t('2020（七普）'), get: (c) => tv('city', 'census.collegePer100k', c.adcode) },
    { key: 'eduyears', label: t('平均受教育年限'), unit: '年', fmtV: dec(2), col: 'census.avgYears15', layer: 'census', year: t('2020（七普）'), get: (c) => tv('city', 'census.avgYears15', c.adcode) },
    { key: 'urban', label: t('城镇化率'), unit: '%', fmtV: dec(1), col: 'livelihood.urbanRate', layer: 'livelihood', year: t('最新公报'), get: (c) => tv('city', 'livelihood.urbanRate', c.adcode) },
    { key: 'doctors', label: t('每千人医师'), unit: '人', fmtV: dec(2), col: 'livelihood.doctorsPer1k', layer: 'livelihood', year: t('最新公报 / 2024 年鉴'), get: (c) => tv('city', 'livelihood.doctorsPer1k', c.adcode) },
  ];
  for (const [k, n] of YK) M.push({ key: 'y_' + k, label: n, unit: '点', fmtV: int, yield: k, year: t('随分量（本图合成）'), src: t('本图合成，全国合计 100,000 点（见百科「产出」）'), get: (c) => c.yields?.[k] ?? null });
  return M;
}
// 其余全部数值列（table.json 的省 / 市表，按图层分组）：可在「指标」下拉里选，也能排序、上色
// 单位括号：汉字圈用全角（），其他语言用半角 ( ) 加空格
const unitPar = (u) => (CJK ? `（${u}）` : ` (${u})`);
const EXTRA = {};
// 不进排行榜「指标」下拉的列：内部辅助字段（数据年份、抽样人数、标志位、核对用比值、游戏内城区打分 / 市民分类），
// 以及已有官方值的低置信度估算 / 模型摊分重复项
const RANK_HIDE = new Set([
  'census.empSample', 'census.sexRatio', 'census.occSample', 'census.autonomous', 'census.sciOneIn', 'census.gb_avgYears3p',
  'culture.historicCityFlag', 'economy.cityGdpSumRatio', 'economy.cityGdpSumRatio2025', 'energy.capMappedMW',
  'cities.tier2025', 'cities.tierRank2025', 'cities.districtCount', 'civ.districtCount',
  'population.popLatest', 'livelihood.incomeEst', 'livelihood.consumptionEst', 'science.rdModel2025',
]);
const rankHidden = (level, col) => RANK_HIDE.has(col)
  || /(?<!Per)Year$/.test(col) // economy.sectorYear、livelihood.incomeYear… 是「数据年份」，不是指标（tcPerYear 除外）
  || /^cities\.d_|^census\.cit_/.test(col) // 城区选址打分、市民分类：游戏内部量
  || (level === 'prov' && /^agriculture\.\w+Model$/.test(col)); // 省级已有统计局产量，格网汇总的模型值不再单列
// 难懂的字段名换成说明性名称（只改显示）
const RANK_LABEL = {
  'economy.gdpGrowthNominal': t('GDP 名义增速 2024'), 'economy.gdpGrowthNominal2025': t('GDP 名义增速 2025'),
  'hazards.aridity': t('干燥度指数（De Martonne，越小越干）'), 'census.minorityDiversity': t('少数民族多样性指数（Simpson，0–1，越大越多样）'),
  'science.natureIndexShare': t('Nature Index 科研产出份额'),
  'hazards.landslideSusc': t('滑坡易发性（1–5 级）'), 'hazards.riskTotal': t('综合灾害指数（0–1）'),
  'energy.elecSelfSufficiency2024': t('电力自给率（发电量 ÷ 用电量，2024）'), 'mining.osmQuarries': t('采石场 / 矿井（OSM，未标矿种）'),
};
const autoFmt = (unit) => (unit === '人' ? wan : unit === '亿元' ? yuanYi : isZh ? (v) => fmt(v) : siParts(unit) ? (v) => bigNum(v * siParts(unit).mul).s : (v) => bigNum(v, unit).s);
// 图层名（manifest layers[].title）去掉括号里的说明，作下拉分组名
const groupName = (title) => (isZh ? title.replace(/（.*?）/g, '') : t(title).replace(/（.*?）|\s*\([^)]*\)/g, '').trim());
function extraMetrics(level) {
  if (!T) return [];
  if (EXTRA[level]) return EXTRA[level];
  const lv = level === 'prov' ? 'province' : 'city';
  const curated = new Set((level === 'prov' ? provMetrics() : cityMetrics()).map((m) => m.col).filter(Boolean));
  const out = [];
  for (const [col, c] of Object.entries(T[lv] || {})) {
    if (curated.has(col) || rankHidden(level, col)) continue;
    const vs = Object.values(c.values || {}).filter((x) => x != null);
    if (vs.length < 5 || vs.filter(isN).length / vs.length < 0.9) continue; // 文字列（来源、方法说明等）不排
    const layer = c.layer || col.split('.')[0];
    const ym = /(?:19|20)\d\d/.exec(col.split('.').slice(1).join('.') + ' ' + (c.label || ''));
    out.push({ key: 'c_' + col, label: RANK_LABEL[col] || (c.label ? t(c.label) : col), unit: c.unit || '', fmtV: autoFmt(c.unit), col, layer, extra: true, group: groupName(STORE.meta(layer)?.title || layer), year: ym ? ym[0] : undefined, get: (r) => tv(lv, col, r.adcode) });
  }
  return (EXTRA[level] = out);
}
const religionOn = () => !!APP?.prefs?.religion;
const metricsOf = (level) => (level === 'prov' ? provMetrics() : cityMetrics()).filter((m) => !m.yield || noFaith(m.yield))
  .concat(extraMetrics(level).filter((m) => religionOn() || !/^religion/.test(m.layer)));
// 字段说明里的内部引用（meta.xxx、表号、URL 提示）不对外显示
const cleanDesc = (d) => {
  if (!d) return '';
  if (!isZh) { const tr = t(String(d)); if (tr !== String(d)) return tr.length > 140 ? tr.slice(0, 140) + '…' : tr; }
  const h = STORE.humanize(String(d))
    .replace(/[；;，,]?[^；;，,（(]*(meta\.[\w.]+|URL 见)[^；;，,）)]*/g, '') // 「每省原文 URL 见 meta.xxx」之类
    .replace(/（\s*）|\(\s*\)/g, '').replace(/[；;，,\s]+$/, '').trim();
  return h.length > 70 ? h.slice(0, 70) + '…' : h;
};
// 年份与来源：显式给出的优先；否则取 table.json 字段说明 + 图层来源（与百科「数据来源」同源）
function metaOf(level, m) {
  const tm = m.col ? tMeta(level === 'prov' ? 'province' : 'city', m.col) : null;
  const year = m.yearNote || m.year || (STORE.meta(m.layer)?.year ? t(String(STORE.meta(m.layer).year).split('（')[0]) : '');
  const src = m.src || [layerSrc(m.layer), cleanDesc(tm?.desc)].filter(Boolean).join(isZh ? '；' : '; ');
  return { year, src, title: tm ? t('{label}：{desc}', { label: t(tm.label), desc: tm.desc ? t(tm.desc) : '' }) : '' };
}
const norm = (x) => (x == null ? null : typeof x === 'object' ? (isN(x.v) ? x : null) : isN(x) ? { v: x } : null);

function rowsOf(level) {
  const civ = STORE.layers.civ;
  if (level === 'prov') return (civ.provinces || []).filter((p) => !NOSTATS.has(p.adcode)).map((p) => ({ ad: p.adcode, name: p.name, sub: '', raw: p }));
  return (civ.cities || []).map((c) => ({ ad: c.adcode, name: c.name, sub: c.provName && c.provName !== c.name ? (isZh ? c.provName.replace(/(省|市|自治区|壮族|回族|维吾尔|特别行政区)+$/, '') : pn(c.provName)) : '', raw: c }));
}

// ---------- 渲染 ----------
function pickOptions(all, cur) {
  const opt = (x) => `<option value="${esc(x.key)}"${x.key === cur ? ' selected' : ''}>${esc(x.label)}${x.unit ? unitPar(esc(dispUnit(x.unit))) : ''}</option>`;
  const groups = new Map([[t('常用'), all.filter((x) => !x.extra)]]);
  for (const x of all) if (x.extra) { if (!groups.has(x.group)) groups.set(x.group, []); groups.get(x.group).push(x); }
  return [...groups].map(([g, list]) => `<optgroup label="${esc(g)} · ${list.length}">${list.map(opt).join('')}</optgroup>`).join('');
}
function render() {
  if (!EL) return;
  const { level, key, dir } = state;
  const all = metricsOf(level); const m = all.find((x) => x.key === key) || all[0]; state.key = m.key;
  // 表格列：常用指标 + 当前选中的其他指标
  const ms = all.filter((x) => !x.extra || x.key === m.key);
  const rows = rowsOf(level).map((r) => ({ ...r, cells: Object.fromEntries(ms.map((x) => [x.key, norm(x.get(r.raw))])) }));
  const val = (r) => r.cells[m.key]?.v;
  rows.sort((a, b) => { const x = val(a), y = val(b); if (x == null && y == null) return a.name.localeCompare(b.name, 'zh'); if (x == null) return 1; if (y == null) return -1; return dir === 'asc' ? x - y : y - x; });
  let k = 0; for (const r of rows) r.rank = val(r) == null ? null : ++k;
  const missing = rows.length - k;
  const mm = metaOf(level, m);
  const cell = (x, c) => {
    const o = r0(c); if (!o) return `<td class="n nd">${t('暂无')}</td>`;
    const yr = o.year && !/^20(25)$/.test(String(o.year)) && x.yearNote ? `<small class="yr">${esc(o.year)}</small>` : '';
    return `<td class="n${x.key === m.key ? ' on' : ''}" title="${esc(o.est ? t('估算值') : '')}">${o.est ? '≈' : ''}${esc(x.fmtV(o.v))}${yr}</td>`;
  };
  const r0 = (c) => c;
  EL.querySelector('.rk-body').innerHTML = `
    <div class="rk-metric">
      <label class="rk-pick"><span>${t('指标')}</span><select aria-label="${t('选择排行指标')}">${pickOptions(all, m.key)}</select></label>
      <div class="rk-mname"><b>${esc(m.label)}</b> <small>${esc(dispUnit(m.unit))}</small> · ${dir === 'desc' ? t('从高到低') : t('从低到高')}</div>
      <div class="rk-msrc"><span>${esc(t('年份：{v}', { v: mm.year || '—' }))}</span><span title="${esc(mm.title)}">${esc(t('来源：{v}', { v: mm.src || '—' }))}</span>${missing ? `<span class="warn">${level === 'prov' ? t('{n} 个省暂无此项，排在最后', { n: missing }) : t('{n} 个城市暂无此项，排在最后', { n: missing })}</span>` : ''}</div>
      <button class="btn rk-paint" type="button">🎨 ${t('按此指标给地图上色')}</button>
    </div>
    <div class="rk-scroll" tabindex="0" aria-label="${t('排行表，可横向滚动')}">
      <table class="rk-t">
        <thead><tr><th class="rk-rk">${t('名次')}</th><th class="rk-nm">${level === 'prov' ? t('省区市') : t('城市')}</th>${ms.map((x) => { const xm = metaOf(level, x); return `<th class="n${x.key === m.key ? ' on' : ''}" data-key="${x.key}" aria-sort="${x.key === m.key ? (dir === 'desc' ? 'descending' : 'ascending') : 'none'}" title="${esc(`${x.label}${unitPar(dispUnit(x.unit))}\n${t('年份：{v}', { v: xm.year })}\n${t('来源：{v}', { v: xm.src })}`)}"><button type="button">${esc(x.label)}${x.key === m.key ? (dir === 'desc' ? ' ▼' : ' ▲') : ''}</button><small>${esc(dispUnit(x.unit))}</small></th>`; }).join('')}</tr></thead>
        <tbody>${rows.map((r) => `<tr data-ad="${r.ad}" tabindex="0"><td class="rk-rk">${r.rank ?? '—'}</td><td class="rk-nm"><span>${esc(pn(r.name))}</span>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</td>${ms.map((x) => cell(x, r.cells[x.key])).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    <div class="rk-foot">${t('「指标」下拉里可选全部 {n} 个数值指标；点表头切换升 / 降序；点一行在地图上定位并选中。≈ = 估算 / 推算值；「暂无」= 现有数据里没有这一项，不是零。年份不是 2025 的数值在单元格右下角注明。', { n: all.length })}</div>`;
  EL.querySelectorAll('.rk-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.level === level));
}

// ---------- 按指标上色：视角 rank:<level>:<key> ----------
const CLASS_PAL = ['#4a3a1a', '#7a5a1c', '#b0801f', '#e0ab3c', '#f7dc8f']; // 5 档，暗 → 亮（金色系，与金币色阶一致）
async function rankLens(level, key) {
  if (!T) T = await STORE.loadTable();
  const m = metricsOf(level).find((x) => x.key === key); if (!m) return null;
  const CL = APP.mods.civlenses;
  const id = `rank:${level}:${key}`;
  return {
    id, group: t('排行'), label: level === 'prov' ? t('{m}（省级排行）', { m: m.label }) : t('{m}（城市排行）', { m: m.label }), desc: level === 'prov' ? t('按省的「{m}」分五档上色（每档单位数相同）', { m: m.label }) : t('按城市的「{m}」分五档上色（每档单位数相同）', { m: m.label }), layers: ['civ'], rank: true,
    available: () => true,
    compute(store) {
      const units = new Map(rowsOf(level).map((r) => [r.ad, norm(m.get(r.raw))?.v ?? null]));
      const vals = [...units.values()].filter(isN).sort((a, b) => a - b);
      const q = (p) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))];
      const br = [q(0.2), q(0.4), q(0.6), q(0.8)];
      const cls = (v) => (v == null ? -1 : v < br[0] ? 0 : v < br[1] ? 1 : v < br[2] ? 2 : v < br[3] ? 3 : 4);
      const g = store.grid, ctys = store.counties;
      const unitOf = (i) => { const ci = g.county[i]; if (ci < 0) return null; const c = ctys[ci]; return level === 'prov' ? c.prov : c.city; };
      const f = m.fmtV;
      const lab = [`< ${f(br[0])}`, `${f(br[0])} – ${f(br[1])}`, `${f(br[1])} – ${f(br[2])}`, `${f(br[2])} – ${f(br[3])}`, `≥ ${f(br[3])}`];
      return {
        color: (i) => { const o = CL?.outsideFill?.(i); if (o) return o; const v = units.get(unitOf(i)); const c = cls(v); return c < 0 ? (CL?.nd ? CL.nd(i) : '#2a2f36') : CLASS_PAL[c]; },
        legend: { type: 'cats', unit: dispUnit(m.unit), items: CLASS_PAL.map((c, k) => [c, lab[k]]).reverse() },
        legendExtra: `<div class="lx-meta"><div><b>${t('年份')}</b>${esc(metaOf(level, m).year)}</div><div><b>${t('来源')}</b>${esc(metaOf(level, m).src)}</div><div><b>${t('分档')}</b>${level === 'prov' ? t('按省数五等分（每档约 {n} 个），格子取所在省的值；暂无数据的为深灰', { n: Math.round(vals.length / 5) }) : t('按城市数五等分（每档约 {n} 个），格子取所在城市的值；暂无数据的为深灰', { n: Math.round(vals.length / 5) })}</div></div>`,
        tooltip: (i) => { const u = unitOf(i); if (u == null) return ''; const v = units.get(u); const name = level === 'prov' ? store.provName(u) : store.cityName(u); return `${esc(pn(name))} · ${esc(m.label)}：<b>${v == null ? t('暂无') : esc(f(v)) + ' ' + esc(dispUnit(m.unit))}</b>`; },
      };
    },
  };
}
async function paint() {
  const L = await rankLens(state.level, state.key); if (!L) return;
  await APP.setLens(L);
  if (window.innerWidth <= 720) close();
}

// ---------- 打开 / 关闭 ----------
async function open(level, key, dir) {
  if (level) state.level = level === 'city' ? 'city' : 'prov';
  if (key) state.key = key;
  if (dir) state.dir = dir === 'asc' ? 'asc' : 'desc';
  if (!EL) build();
  EL.hidden = false; document.body.classList.add('rk-open');
  if (!T) { EL.querySelector('.rk-body').innerHTML = `<div class="rk-loading">${t('正在载入统计表…')}</div>`; try { T = await STORE.loadTable(); } catch (e) { EL.querySelector('.rk-body').innerHTML = `<div class="rk-loading">${t('统计表载入失败：{msg}', { msg: esc(e.message) })}</div>`; return; } }
  render();
  APP.urlState?.schedule?.('state');
}
function close() { if (!EL || EL.hidden) return; EL.hidden = true; document.body.classList.remove('rk-open'); APP.urlState?.schedule?.('state'); }
const isOpen = () => !!EL && !EL.hidden;
function build() {
  EL = document.createElement('section'); EL.id = 'rankings'; EL.className = 'panel'; EL.hidden = true;
  EL.setAttribute('role', 'dialog'); EL.setAttribute('aria-label', t('排行榜'));
  EL.innerHTML = `<header class="rk-head"><span class="rk-title">🏆 ${t('排行榜')}</span><span class="rk-tabs" role="tablist"><button type="button" role="tab" data-level="prov">${t('省级 · 31')}</button><button type="button" role="tab" data-level="city">${t('城市')}</button></span><button class="icon-btn rk-x" type="button" aria-label="${t('关闭排行榜')}">✕</button></header><div class="rk-body"></div>`;
  document.getElementById('stage').appendChild(EL);
  EL.addEventListener('click', (e) => {
    if (e.target.closest('.rk-x')) { close(); return; }
    const tab = e.target.closest('.rk-tabs button'); if (tab) { state.level = tab.dataset.level; render(); APP.urlState?.schedule?.('state'); return; }
    const th = e.target.closest('th[data-key]');
    if (th) { const k = th.dataset.key; state.dir = state.key === k && state.dir === 'desc' ? 'asc' : 'desc'; state.key = k; render(); APP.urlState?.schedule?.('state'); return; }
    if (e.target.closest('.rk-paint')) { paint(); return; }
    const tr = e.target.closest('tr[data-ad]'); if (tr) locate(+tr.dataset.ad);
  });
  EL.addEventListener('change', (e) => { const sel = e.target.closest('.rk-pick select'); if (!sel) return; state.key = sel.value; state.dir = 'desc'; render(); APP.urlState?.schedule?.('state'); });
  EL.addEventListener('keydown', (e) => { const tr = e.target.closest?.('tr[data-ad]'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); locate(+tr.dataset.ad); } });
}
function locate(ad) {
  const name = state.level === 'prov' ? STORE.provName(ad) : STORE.cityName(ad);
  if (window.innerWidth <= 720) close(); // 手机：先收起排行榜，露出地图
  APP.focusPlace({ kind: state.level === 'prov' ? 'province' : 'city', ad, name });
  APP.announce?.(t('已定位到{name}', { name: pn(name) }));
}

export async function install(app) {
  APP = app; STORE = app.store;
  if (!STORE.has('civ')) return;
  if (!document.querySelector('link[data-mod="rankings"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/rankings.css'; l.dataset.mod = 'rankings'; document.head.appendChild(l); }
  app.topButtons(t('排行'), t('排行榜：省级与城市，按人口、GDP、收入、教育、六项产出等排序，可按指标给地图上色'), () => (isOpen() ? close() : open()), '🏆');
  app.openRankings = open;
  if (typeof app.addEscLayer === 'function') app.addEscLayer(35, isOpen, close);
  // 分享链接里的 lens=rank:<level>:<key>
  app.lensFactories.push((id) => { const m = /^rank:(prov|city):([\w.]+)$/.exec(id); return m ? rankLens(m[1], m[2]) : null; });
  // 地址：rank=<level>:<key>:<dir>
  app.urlExtras.push({
    serialize: () => (isOpen() ? `rank=${state.level}:${state.key}:${state.dir}` : null),
    apply: async (s, { initial }) => {
      if (s.rank) { const [lv, k, d] = String(s.rank).split(':'); await open(lv, k, d); }
      else if (!initial && isOpen()) close();
    },
  });
}
