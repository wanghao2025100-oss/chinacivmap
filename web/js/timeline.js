// 时间对比视角：同一指标有多个年份时，用时间滑块在年份间切换 / 播放，并可切到「变化量」「变化率」视图。
//
// 数据：data/table.json 的县 / 地级市 / 省表（按需载入，不改动首屏）。
//   人口：七普 2020 → 2025 年末常住人口（地级、省为统计公报值；分县 2025 为估算）
//   GDP：2023（省）/ 2024 / 2025（各级；分县 2024、2025 多数为估算，见图例说明）
// 某一层级上覆盖率不足最多年份 90% 的年份不列出（如分县 GDP 2023 只有广东）。
// 视角标题按当前层级实际可用的年份生成（如 GDP：区县 / 地级市 2024–2025，省 2023–2025），与滑块范围一致。
// 上色：
//   数值   → 密度（人/km²、万元/km²），对数色阶，色阶区间由该层级全部年份合并计算，切换年份时颜色可直接比较；
//   变化量 → 密度之差（B − A），发散色阶，区间对称（|x| 的 95% 分位）；
//   变化率 → B / A − 1，发散色阶，区间对称。
// 格子取所在区县 / 地级市 / 省的值；暂无数据的为深灰。
// 地址：tl=层级.模式.基期.年份（如 tl=county.rate.2010.2020）。
import { makeScale, fmt } from './scales.js';
import { t, pn, isZh } from './i18n.js';

let APP, STORE, T = null;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isN = (v) => typeof v === 'number' && isFinite(v);
const SEA = '#16324c', FOREIGN = '#23272b', NA = '#2f343b';
const LEVELS = [['county', t('区县')], ['city', t('地级市')], ['province', t('省')]];
const MODES = [['value', t('数值')], ['delta', t('变化量')], ['rate', t('变化率')]];
const wan = (v) => (Math.abs(v) >= 1e8 ? (v / 1e8).toFixed(2) + ' 亿' : Math.abs(v) >= 1e4 ? (v / 1e4).toLocaleString('zh-CN', { maximumFractionDigits: Math.abs(v) >= 1e7 ? 0 : 1 }) + ' 万' : Math.round(v).toLocaleString('zh-CN'));
const yi = (v) => (Math.abs(v) >= 1e4 ? (v / 1e4).toFixed(2) + ' 万亿' : v.toLocaleString('zh-CN', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 1 }) + ' 亿');
const sign = (v, f) => (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v));

export const INDICATORS = [
  {
    key: 'pop', id: 'time:pop', name: t('人口变化'), valName: t('人口密度'), listName: t('人口 · 时间对比'), short: t('人口历年'), col: 'population.pop', years: [2020, 2025], defaultYears: [2020, 2025],
    yearName: { 2020: t('七普'), 2025: t('2025 年末') },
    perArea: 1, dUnit: '人/km²', total: (v) => (isZh ? wan(v) + '人' : fmt(v, '人')), palette: 'magma',
    desc: t('常住人口密度：2020 七普与 2025 年末，可切换 / 播放，看变化量与变化率'),
  },
  {
    key: 'gdp', id: 'time:gdp', name: t('GDP 变化'), valName: t('GDP 密度（名义）'), listName: t('GDP · 时间对比'), short: t('GDP 历年'), col: 'economy.gdp', years: [2023, 2024, 2025], defaultYears: [2024, 2025],
    yearName: {}, perArea: 1e4, dUnit: '万元/km²', total: (v) => (isZh ? yi(v) + '元' : fmt(v * 1e8, '元')), palette: 'gold',
    desc: t('地区生产总值（名义）按面积的密度：区县 / 地级市 2024–2025，省 2023–2025；可切换 / 播放，看变化量与变化率'),
  },
];
const S = { level: 'county', mode: 'value', a: null, b: null, ind: null, playing: 0 };

// ---------- 数据 ----------
const AREA = { county: new Map(), city: new Map(), province: new Map() };
function areas() {
  if (AREA.county.size) return;
  for (const c of STORE.counties) {
    const a = c.areaKm2 || 0; if (!a) continue;
    AREA.county.set(c.adcode, a);
    AREA.city.set(c.city, (AREA.city.get(c.city) || 0) + a);
    AREA.province.set(c.prov, (AREA.province.get(c.prov) || 0) + a);
  }
}
const colOf = (ind, level, y) => T?.[level]?.[ind.col + y] || null;
const valOf = (ind, level, y, ad) => { const c = colOf(ind, level, y); const v = c ? c.values?.[ad] ?? c.values?.[String(ad)] : null; return isN(v) ? v : null; };
// 该层级可用的年份（覆盖率 ≥ 最多年份的 90%）
function yearsOf(ind, level) {
  const n = ind.years.map((y) => { const c = colOf(ind, level, y); return c ? Object.values(c.values || {}).filter(isN).length : 0; });
  const mx = Math.max(...n);
  return ind.years.filter((y, k) => n[k] > 0 && n[k] >= mx * 0.9);
}
const unitOfHex = (level, i) => { const ci = STORE.grid.county[i]; if (ci < 0) return null; const c = STORE.counties[ci]; return level === 'county' ? c.adcode : level === 'city' ? c.city : c.prov; };
const nameOf = (level, ad) => pn((level === 'county' ? STORE.countyByAd.get(ad)?.name : level === 'city' ? STORE.cityName(ad) : STORE.provName(ad)) || String(ad));
const dens = (ind, level, y, ad) => { const v = valOf(ind, level, y, ad), a = AREA[level].get(ad); return v == null || !a ? null : (v * ind.perArea) / a; };
// table.json 字段说明：有整句译文时用译文，否则按原样清理（中文）
const cleanDesc = (d) => (!isZh && d && t(String(d)) !== String(d) ? t(String(d)).slice(0, 240) : STORE.humanize(String(d || '').replace(/（见 [^）]*）/g, '').replace(/\s+/g, ' ')).slice(0, 160));

function clampState(ind) {
  const ys = yearsOf(ind, S.level);
  if (!ys.length) return ys;
  if (!ys.includes(S.b)) S.b = ys[ys.length - 1];
  if (!ys.includes(S.a) || S.a >= S.b) S.a = ys.find((y) => y < S.b) ?? ys[0];
  return ys;
}

function compute(ind) {
  areas();
  const level = S.level, ys = clampState(ind), N = STORE.grid.count, g = STORE.grid;
  const units = new Set(); for (let i = 0; i < N; i++) { const u = unitOfHex(level, i); if (u != null) units.add(u); }
  const per = new Map(); // 单元 → 该模式下的数值
  let sc, unit, pal;
  if (S.mode === 'value') {
    const pooled = []; for (const u of units) for (const y of ys) { const d = dens(ind, level, y, u); if (d != null && d > 0) pooled.push(d); }
    sc = makeScale(pooled, { scale: 'log', palette: ind.palette, lowQ: 0.03, highQ: 0.98 });
    for (const u of units) per.set(u, dens(ind, level, S.b, u));
    unit = t(ind.dUnit);
  } else {
    for (const u of units) {
      const da = dens(ind, level, S.a, u), db = dens(ind, level, S.b, u);
      per.set(u, da == null || db == null ? null : S.mode === 'delta' ? db - da : da > 0 ? (db / da - 1) * 100 : null);
    }
    const abs = [...per.values()].filter(isN).map(Math.abs).sort((x, y) => x - y);
    const m = abs.length ? abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.95))] || 1 : 1;
    pal = ['#2b5fa8', '#5d8fc9', '#9bbde0', '#e9e4da', '#f3c9a8', '#e8a27a', '#d2643f', '#a52a1a'];
    sc = makeScale([-m, m], { scale: 'linear', palette: pal, domain: [-m, m] });
    unit = S.mode === 'delta' ? t(ind.dUnit) : '%';
  }
  const vals = new Array(N).fill(null);
  for (let i = 0; i < N; i++) { const u = unitOfHex(level, i); if (u != null) vals[i] = per.get(u) ?? null; }
  const lvName = LEVELS.find((l) => l[0] === level)[1];
  const yn = (y) => `${y}${ind.yearName[y] ? '（' + ind.yearName[y] + '）' : ''}`;
  const srcRows = ys.map((y) => { const c = colOf(ind, level, y); return c ? `<div><b>${esc(yn(y))}</b>${esc(cleanDesc(c.desc))}</div>` : ''; }).join('');
  const modeNote = S.mode === 'value' ? (ind.key === 'pop' ? t('{lv}常住人口 ÷ 面积；色阶由全部年份合并计算，切换年份颜色可直接比较', { lv: lvName }) : t('{lv} GDP ÷ 面积；色阶由全部年份合并计算，切换年份颜色可直接比较', { lv: lvName }))
    : S.mode === 'delta' ? t('{b} 减 {a} 的密度差（{u}）；蓝 = 减少，红 = 增加', { b: yn(S.b), a: yn(S.a), u: t(ind.dUnit) })
      : t('{b} ÷ {a} − 1；蓝 = 下降，红 = 上升', { b: yn(S.b), a: yn(S.a) });
  return {
    values: vals,
    color: (i) => {
      if (g.county[i] < 0) return STORE.layers.terrain?.hex?.outside?.[i] === 'foreign' ? FOREIGN : SEA;
      const v = vals[i]; return v == null ? NA : sc.color(v) || NA;
    },
    legend: { type: 'scale', scale: sc, unit, year: S.mode === 'value' ? String(S.b) : `${S.a}→${S.b}` },
    legendExtra: `<div class="lx-meta"><div><b>${t('当前')}</b>${esc(S.mode === 'value' ? yn(S.b) : yn(S.a) + ' → ' + yn(S.b))} · ${esc(t('按{lv}', { lv: lvName }))}</div><div><b>${t('口径')}</b>${esc(modeNote)}</div>${srcRows}<div><b>${t('说明')}</b>${esc(t('格子取所在{lv}的值；暂无数据的为深灰。分县 2025 人口、分县 GDP 多为按上级比例推算的估算值，不是官方分县数', { lv: lvName }))}</div></div>`,
    tooltip: (i) => {
      const u = unitOfHex(level, i); if (u == null) return '';
      const rows = ys.map((y) => { const v = valOf(ind, level, y, u); return `<div class="tl-tr${y === S.b ? ' on' : y === S.a && S.mode !== 'value' ? ' base' : ''}"><span>${esc(yn(y))}</span><b>${v == null ? t('暂无') : esc(ind.total(v))}</b></div>`; }).join('');
      const va = valOf(ind, level, S.a, u), vb = valOf(ind, level, S.b, u);
      const ch = va != null && vb != null ? `<div class="tl-ch">${esc(S.a)} → ${esc(S.b)}：<b>${esc(sign(vb - va, ind.total))}</b>${va > 0 ? `（${esc(sign((vb / va - 1) * 100, (x) => x.toFixed(1) + '%'))}）` : ''}</div>` : '';
      const d = vals[i];
      const cur = d == null ? t('暂无') : S.mode === 'rate' ? sign(d, (x) => x.toFixed(1) + '%') : S.mode === 'delta' ? (isZh ? sign(d, (x) => fmt(x)) + ' ' + ind.dUnit : sign(d, (x) => fmt(x, ind.dUnit))) : fmt(d, ind.dUnit);
      return `<div>${esc(nameOf(level, u))}：<b>${esc(cur)}</b></div><div class="tl-tt">${rows}</div>${ch}`;
    },
  };
}

// ---------- 视角 ----------
function makeLens(ind) {
  return {
    id: ind.id, group: t('时间对比'), desc: ind.desc,
    // 标题年份 = 当前层级滑块上的年份范围（统计表未载入前用默认层级「区县」的年份）
    // 当前视角：数值模式写「GDP 密度（名义） 2025」，变化 / 变化率模式才写「GDP 变化 2024→2025」；年份已在图例标签里，这里只写名称
    // 未选中时（视角列表）：「GDP · 时间对比（2024–2025）」，年份 = 当前层级滑块上的范围
    get label() {
      if (APP?.state?.lens?.id === ind.id && T && S.b != null) return S.mode === 'value' ? ind.valName : ind.name;
      const ys = T ? yearsOf(ind, S.level) : ind.defaultYears; return t('{name}（{years}）', { name: ind.listName, years: ys.length ? ys[0] + '–' + ys[ys.length - 1] : t('暂无') });
    }, layers: [], curated: true, timeline: true,
    available: () => !!STORE?.has('population'),
    prepare: async () => { if (!T) T = await STORE.loadTable(); },
    compute: () => { S.ind = ind; return compute(ind); },
  };
}
const curInd = () => { const L = APP.state.lens; return L?.timeline ? INDICATORS.find((x) => x.id === L.id) : null; };
function reapply() { const L = APP.state.lens; if (L?.timeline) APP.setLens(L).then(() => { syncBar(); APP.urlState?.schedule?.('state'); }); }

// ---------- 时间条 ----------
let BAR = null;
function buildBar() {
  BAR = document.createElement('div'); BAR.id = 'tl-bar'; BAR.className = 'panel'; BAR.hidden = true;
  BAR.setAttribute('role', 'group'); BAR.setAttribute('aria-label', t('时间对比'));
  BAR.innerHTML = `<button class="tl-play" type="button" aria-label="${t('播放')}">▶</button>
    <div class="tl-years"><input type="range" class="tl-range" min="0" max="1" step="1" aria-label="${t('年份')}"><div class="tl-ticks"></div></div>
    <div class="tl-seg tl-mode" role="radiogroup" aria-label="${t('视图')}">${MODES.map(([k, n]) => `<button type="button" data-mode="${k}" role="radio">${n}</button>`).join('')}</div>
    <label class="tl-base">${t('基期')} <select aria-label="${t('对比基期')}"></select></label>
    <div class="tl-seg tl-level" role="radiogroup" aria-label="${t('层级')}">${LEVELS.map(([k, n]) => `<button type="button" data-level="${k}" role="radio">${n}</button>`).join('')}</div>`;
  ($('#stage') || document.body).appendChild(BAR);
  const range = $('.tl-range', BAR);
  range.addEventListener('input', () => { const ind = curInd(); if (!ind) return; const ys = yearsOf(ind, S.level); S.b = ys[+range.value]; if (S.mode !== 'value' && S.a >= S.b) S.a = ys.find((y) => y < S.b) ?? S.a; stop(); reapply(); });
  BAR.addEventListener('click', (e) => {
    const m = e.target.closest('[data-mode]'), l = e.target.closest('[data-level]'), tk = e.target.closest('.tl-ticks button');
    if (m) { S.mode = m.dataset.mode; const ind = curInd(); if (ind && S.mode !== 'value') { const ys = yearsOf(ind, S.level); if (S.b === ys[0]) S.b = ys[ys.length - 1]; } reapply(); }
    else if (l) { S.level = l.dataset.level; reapply(); }
    else if (tk) { S.b = +tk.dataset.y; stop(); reapply(); }
  });
  $('.tl-base select', BAR).addEventListener('change', (e) => { S.a = +e.target.value; reapply(); });
  $('.tl-play', BAR).addEventListener('click', () => (S.playing ? stop() : play()));
}
function syncBar() {
  const ind = curInd();
  if (!ind) { BAR.hidden = true; document.body.classList.remove('tl-on'); stop(); return; }
  BAR.hidden = false; document.body.classList.add('tl-on');
  const ys = yearsOf(ind, S.level);
  const range = $('.tl-range', BAR); range.max = String(Math.max(0, ys.length - 1)); range.value = String(Math.max(0, ys.indexOf(S.b)));
  $('.tl-ticks', BAR).innerHTML = ys.map((y) => `<button type="button" data-y="${y}" class="${y === S.b ? 'on' : y === S.a && S.mode !== 'value' ? 'base' : ''}" title="${esc(ind.yearName[y] || y)}">${y}</button>`).join('');
  for (const b of BAR.querySelectorAll('[data-mode]')) { const on = b.dataset.mode === S.mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  for (const b of BAR.querySelectorAll('[data-level]')) { const on = b.dataset.level === S.level; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  const base = $('.tl-base', BAR); base.hidden = S.mode === 'value';
  $('select', base).innerHTML = ys.filter((y) => y < S.b).map((y) => `<option value="${y}"${y === S.a ? ' selected' : ''}>${y}${ind.yearName[y] ? ' ' + ind.yearName[y] : ''}</option>`).join('');
  $('.tl-play', BAR).textContent = S.playing ? '⏸' : '▶'; $('.tl-play', BAR).setAttribute('aria-label', S.playing ? t('暂停') : t('播放'));
}
// 播放：数值视图从最早一年走到最新；变化视图固定基期，当前年份从基期后一年走到最新
function play() {
  const ind = curInd(); if (!ind) return;
  const ys = yearsOf(ind, S.level); if (ys.length < 2) return;
  const first = S.mode === 'value' ? ys[0] : ys.find((y) => y > S.a);
  if (S.b === ys[ys.length - 1]) S.b = first;
  S.playing = setInterval(() => {
    const k = ys.indexOf(S.b);
    if (k >= ys.length - 1) { stop(); return; }
    S.b = ys[k + 1]; reapply();
  }, 1400);
  reapply();
}
function stop() { if (S.playing) { clearInterval(S.playing); S.playing = 0; } if (BAR) { const p = $('.tl-play', BAR); p.textContent = '▶'; p.setAttribute('aria-label', t('播放')); } }

export async function install(app) {
  APP = app; STORE = app.store;
  if (!document.querySelector('link[href="css/timeline.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/timeline.css'; document.head.appendChild(l); }
  for (const ind of INDICATORS) { const L = makeLens(ind); L._store = STORE; app.LENSES.push(L); }
  buildBar();
  app.onLensChange.push(() => syncBar());
  app.urlExtras.push({
    // 数值模式只记当前年份（tl=province.value.2025），变化模式记基期与年份（tl=county.rate.2024.2025），与标题 / 滑块一致
    serialize: () => (curInd() ? (S.mode === 'value' ? `tl=${S.level}.value.${S.b ?? ''}` : `tl=${S.level}.${S.mode}.${S.a ?? ''}.${S.b ?? ''}`) : null),
    apply: async (s) => {
      if (!s.tl) return;
      const parts = String(s.tl).split('.'); const [lv, md] = parts;
      const [a, b] = md === 'value' && parts.length === 3 ? ['', parts[2]] : [parts[2], parts[3]];
      if (LEVELS.some((l) => l[0] === lv)) S.level = lv;
      if (MODES.some((m) => m[0] === md)) S.mode = md;
      if (a) S.a = +a; if (b) S.b = +b;
      if (curInd()) reapply();
    },
  });
  app.timeline = { state: S, play, stop, set(o) { Object.assign(S, o); reapply(); }, yearsOf: (k, lv) => { const ind = INDICATORS.find((x) => x.key === k); return ind ? yearsOf(ind, lv || S.level) : []; } };
}
