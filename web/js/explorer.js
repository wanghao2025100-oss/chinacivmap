// 数据探索器：任意县 / 地级 / 省级 / 地块（25 km 格）列 → 可排序筛选的表格 + 散点图，与主地图联动。
// 数据：县 / 市 / 省来自 data/table.json（由 pipeline/90-bundle.mjs 从 data/layers/*.json 的 county/city/province 列打包）；
//       地块来自各图层的 hex 字段（data/layers/<id>.json，按所选列按需载入）。不新增数据源。
// 联动：
//   散点 → 地图  悬停 / 点击高亮该单位；在散点图上拖出矩形「框选」，框中的单位在地图上高亮（其余压暗），
//                表格与 CSV 只剩框选结果；Esc 或「清除」取消框选。触屏：单指拖动 = 框选，轻点 = 选中。
//   地图 → 散点  点地图上的格 → 当前层级里对应的单位在散点图上画圈并标名、表格滚到该行。
// 着色：可按省份着色（省份「玩家色」，同地图省界色带），图例点一下 = 只看该省。
// 预设：「人均收入 × 教育水平」等常用组合（当前层级没有这两列时按钮置灰）。
// 地址：#…&ex=<层级>~<X 列>~<Y 列>（探索器打开时写入；打开链接即恢复）。
import { fmt, makeScale } from './scales.js';
import { t, pn, dn, LOCALE } from './i18n.js';

const ROW_H = 26, HEAD_H = 34;
const LEVELS = {
  county: { label: t('县级'), word: '县', kind: 'county', res: t('县级数值：每个区县一行；上图时该县所有格涂同一颜色（不是 25 km 格点分辨率）。') },
  city: { label: t('地级'), word: '市', kind: 'city', res: t('地级数值：每个地级单位（含直辖市整体、自治州、盟、省直辖县）一行；上图时该市所有格同色。') },
  province: { label: t('省级'), word: '省', kind: 'province', res: t('省级数值：每个省级单位一行；上图时整省同色，省内差异不可见。') },
  hex: { label: t('地块'), word: '格', kind: 'hex', res: t('地块数值：每个 25 km 六边形格（中国境内）一行。不少字段由县 / 市 / 省的值摊到格上（例如收入、教育），同一单位内的格数值相同，散点会叠成竖条或横条——看列说明里的分辨率字段。') },
};
const DEF = { x: ['population.pop2020', 'civ.gold', 'population.pop'], y: ['economy.gdp2025', 'civ.yieldTotal', 'economy.gdp'] };
// 常用组合：每个轴给候选列（按层级取第一个存在的）
const PRESETS = () => [
  { id: 'inc-edu', label: t('人均收入 × 教育水平'), x: ['livelihood.income', 'livelihood.income2025'], y: ['census.collegePer100k'], logX: false, logY: false },
  { id: 'pop-gdp', label: t('人口 × GDP'), x: ['population.pop2025', 'population.pop'], y: ['economy.gdp2025', 'economy.gdp'], logX: true, logY: true },
  { id: 'elev-temp', label: t('海拔 × 年均气温'), x: ['terrain.elevMean'], y: ['terrain.tAnn'], logX: false, logY: false },
];
const RELIGION_LAYERS = new Set(['religion', 'religion_sites']);
const LS_KEY = 'chinaciv.explorer.v1';

let app, store, T = null, root = null, els = {};
const S = {
  open: false, min: false, level: 'county',
  x: {}, y: {}, extra: { county: [], city: [], province: [], hex: [] },
  logX: false, logY: false, sort: { key: '@x', dir: -1 },
  q: '', prov: '', onlyBoth: false, xmin: '', xmax: '',
  hover: -1, sel: -1,
  byProv: false,          // 按省份着色
  brush: null,            // 框选结果：Set<单位下标> | null
  brushRect: null,        // 拖动中的矩形 [x0, y0, x1, y1]（画布坐标）
  place: '',              // 点省名 / 城市旗标选中的地名（框选结果来自地图时显示在收起条上）
  metaOpen: false,        // 手机：X / Y 说明卡是否展开
  autoMin: false,         // 手机：因城市 / 省抽屉弹出而自动收起
};
let view = [];           // 当前筛选 + 排序后的单位下标（散点图）
let tview = [];          // 表格 / CSV 的行：有框选时只含框选结果
const unitsCache = {}, catCache = {}, valCache = new Map();

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = (v) => typeof v === 'number' && isFinite(v);

// ---------- 安装 ----------
export async function install(a) {
  app = a; store = a.store;
  const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = 'css/explorer.css'; document.head.appendChild(link);
  loadPrefs();
  app.topButtons(t('探索'), t('数据探索器：任意县 / 市 / 省数据列 → 表格 + 散点图，联动地图'), () => toggle());
  // 放在最前面：城市中心格会被城市视图接走（返回 true），探索器也要先收到；本处理器总是返回 false，不挡后面的
  app.onHexClick.unshift((i) => { if (S.open && T) selectFromHex(i); return false; });
  // 省名水印 / 城市旗标的点击不走 onHexClick（banners.js 先 hitTest 并直接打开省 / 城视图）：单独接一下
  (app.onPlaceClick = app.onPlaceClick || []).push((kind, ad) => { if (S.open && T) selectFromPlace(kind, ad); });
  // 手机：城市 / 省底部抽屉弹出时自动收起，收起条贴在抽屉上方
  let sheetRaf = 0; const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => syncSheet()) : null; const watched = new Set();
  new MutationObserver(() => { cancelAnimationFrame(sheetRaf); sheetRaf = requestAnimationFrame(() => { for (const el of document.querySelectorAll('.cv-dock, #pv-panel')) if (ro && !watched.has(el)) { watched.add(el); ro.observe(el); } syncSheet(); }); }).observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true });
  window.addEventListener('resize', () => { syncSheet(); if (S.open && T) { renderHead(); drawScatter(); renderRows(); } });
  app.addEscLayer?.(26, () => S.open && !!S.brush, () => clearBrush());
  app.openExplorer = (o) => toggle(true, o);
  // 只读快照（其他模块 / 测试用）
  app.explorer = { state: () => ({ open: S.open, level: S.level, x: S.x[S.level], y: S.y[S.level], sel: S.sel >= 0 ? units()[S.sel]?.dname : null, selInPlot: S.sel >= 0 && !!plot && plot.ks.indexOf(S.sel) >= 0, brush: S.brush ? S.brush.size : 0 }) };
  // 地址：ex=<层级>~<X>~<Y>
  app.urlExtras.push({
    serialize: () => (S.open && root && !root.classList.contains('hidden') ? `ex=${S.level}~${S.x[S.level] || ''}~${S.y[S.level] || ''}` : null),
    apply: async (s, { initial }) => {
      if (s.ex == null) { if (!initial && S.open) close(); return; }
      const [lv, x, y] = String(s.ex).split('~');
      await toggle(true, { level: LEVELS[lv] ? lv : null, x, y });
    },
  });
}
const writeUrl = () => app.urlState?.schedule?.('state');

function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (p) for (const k of ['level', 'x', 'y', 'extra', 'logX', 'logY', 'sort', 'onlyBoth', 'byProv']) if (p[k] !== undefined) S[k] = p[k];
    if (!LEVELS[S.level]) S.level = 'county';
    for (const l of Object.keys(LEVELS)) if (!Array.isArray(S.extra[l])) S.extra[l] = [];
  } catch (e) { /* 无痕模式等：忽略 */ }
}
function savePrefs() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ level: S.level, x: S.x, y: S.y, extra: S.extra, logX: S.logX, logY: S.logY, sort: S.sort, onlyBoth: S.onlyBoth, byProv: S.byProv })); } catch (e) { /* ignore */ }
  writeUrl();
}

// o：{ level, x, y }（来自地址 / 其他模块），只覆盖给出的部分
async function toggle(force, o = null) {
  const want = force ?? !S.open;
  if (!want) { close(); return; }
  if (!root) build();
  const wasOpen = S.open && !root.classList.contains('hidden');
  S.open = true; root.classList.remove('hidden'); document.querySelector('#app')?.classList.add('ex-open'); app.claimDrawer?.('explorer', close);
  if (!wasOpen) insetMap();
  if (!T) {
    els.body.classList.add('loading');
    els.status.textContent = t('正在载入表格数据…');
    try { T = await store.loadTable(); } catch (e) { els.status.textContent = t('表格载入失败：{msg}', { msg: e.message }); return; }
    els.body.classList.remove('loading');
  }
  if (o?.level) S.level = o.level;
  if (o?.x) S.x[S.level] = o.x;
  if (o?.y) S.y[S.level] = o.y;
  setLevel(S.level, true);
  if (!wasOpen) writeUrl();
}
// 桌面：抽屉盖住地图左侧，若用户还没动过地图，把全国视图缩进右侧可见区
function insetMap() {
  const m = app.map; if (!m || m._touched || window.innerWidth <= 720) return;
  const w = root.getBoundingClientRect().width + 20, st = document.querySelector('#stage')?.getBoundingClientRect();
  if (!st || w >= st.width * 0.8) return;
  m.home(); m.zoomAt(m.W, m.H / 2, (m.W - w) / m.W); m.redraw();
}
function close() {
  S.open = false; root?.classList.add('hidden'); document.querySelector('#app')?.classList.remove('ex-open'); app.releaseDrawer?.('explorer');
  S.sel = -1; S.hover = -1; S.brush = null; S.brushRect = null; S.place = ''; setMapHighlight(-1);
  if (root) { root.classList.remove('ex-above'); root.style.bottom = ''; }
  if (S.autoMin) { S.autoMin = false; S.min = false; root?.classList.remove('min'); }
  writeUrl();
}

// ---------- 骨架 ----------
function build() {
  root = document.createElement('section');
  root.id = 'explorer'; root.className = 'hidden';
  root.innerHTML = `
  <div class="ex-head">
    <b class="ex-title">${t('数据探索器')}</b>
    <div class="ex-tabs">${Object.entries(LEVELS).map(([k, L]) => `<button data-lv="${k}">${L.label}<small></small></button>`).join('')}</div>
    <span class="ex-sp"></span>
    <button class="ex-selchip" hidden></button>
    <button class="ex-ic ex-min" title="${t('收起 / 展开')}">▾</button>
    <button class="ex-ic ex-close" title="${t('关闭')}">×</button>
  </div>
  <div class="ex-body">
    <div class="ex-axes">
      <div class="ex-axis"><span class="ex-ax">X</span><button class="ex-pick" data-ax="x"></button><label class="ex-chk"><input type="checkbox" data-log="x">${t('对数')}</label><button class="ex-btn gold" data-map="x" title="${t('按 X 列给主地图着色')}">${t('在地图上显示')}</button></div>
      <div class="ex-axis"><span class="ex-ax">Y</span><button class="ex-pick" data-ax="y"></button><label class="ex-chk"><input type="checkbox" data-log="y">${t('对数')}</label><button class="ex-btn" data-map="y" title="${t('按 Y 列给主地图着色')}">${t('上图')}</button></div>
      <div class="ex-axis ex-tools"><button class="ex-btn" data-act="swap" title="${t('交换 X / Y')}">⇄ ${t('交换')}</button><button class="ex-btn" data-act="add" title="${t('向表格添加列（含文本列）')}">＋ ${t('添加列')}</button><button class="ex-btn" data-act="csv" title="${t('下载当前筛选与排序后的表格（有框选时只含框选结果）')}">${t('CSV 下载')}</button><label class="ex-chk" title="${t('散点按所属省份的颜色画（同地图省界色带）')}"><input type="checkbox" class="ex-byprov">${t('按省份着色')}</label></div>
    </div>
    <div class="ex-presets"></div>
    <div class="ex-meta"></div>
    <div class="ex-plot"><canvas></canvas><div class="ex-stat"></div><div class="ex-tip hidden"></div><div class="ex-hint">${t('拖动框选 → 地图高亮')}</div></div>
    <div class="ex-plegend hidden"></div>
    <div class="ex-filter">
      <input type="search" class="ex-q" placeholder="${t('筛选名称 / 上级…')}">
      <select class="ex-prov"><option value="">${t('全部省份')}</option></select>
      <span class="ex-rng">X ≥ <input class="ex-xmin" inputmode="decimal"> ≤ <input class="ex-xmax" inputmode="decimal"></span>
      <label class="ex-chk"><input type="checkbox" class="ex-both">${t('仅 X、Y 都有值')}</label>
    </div>
    <div class="ex-status"></div>
    <div class="ex-table"><div class="ex-thead"></div><div class="ex-tbody"></div></div>
  </div>
  <div class="ex-picker hidden"></div>`;
  document.querySelector('#app').appendChild(root);
  const $ = (s) => root.querySelector(s);
  els = {
    body: $('.ex-body'), meta: $('.ex-meta'), plot: $('.ex-plot'), cv: $('.ex-plot canvas'), stat: $('.ex-stat'), tip: $('.ex-tip'),
    presets: $('.ex-presets'), plegend: $('.ex-plegend'), byprov: $('.ex-byprov'), hint: $('.ex-hint'),
    q: $('.ex-q'), prov: $('.ex-prov'), xmin: $('.ex-xmin'), xmax: $('.ex-xmax'), both: $('.ex-both'), status: $('.ex-status'),
    table: $('.ex-table'), thead: $('.ex-thead'), tbody: $('.ex-tbody'), picker: $('.ex-picker'),
  };
  $('.ex-close').onclick = () => close();
  $('.ex-min').onclick = () => setMin(!S.min);
  // 收起条上的「已选中：…」：点它展开回到散点
  $('.ex-selchip').onclick = () => setMin(false);
  // 手机：X / Y 说明卡默认折叠，点标题展开
  els.meta.addEventListener('click', (e) => { if (e.target.closest('a, summary, details')) return; const h = e.target.closest('.ex-ct'); if (!h || window.innerWidth > 720) return; S.metaOpen = !S.metaOpen; els.meta.classList.toggle('open', S.metaOpen); });
  root.querySelectorAll('[data-lv]').forEach((b) => b.onclick = () => setLevel(b.dataset.lv));
  root.querySelectorAll('.ex-pick').forEach((b) => b.onclick = () => openPicker({ title: t('选择 {ax} 轴列（仅数值列）', { ax: b.dataset.ax.toUpperCase() }), numericOnly: true, current: S[b.dataset.ax][S.level], onPick: (k) => { S[b.dataset.ax][S.level] = k; savePrefs(); refreshAll(); } }));
  root.querySelectorAll('[data-log]').forEach((c) => c.onchange = () => { S[c.dataset.log === 'x' ? 'logX' : 'logY'] = c.checked; savePrefs(); drawScatter(); });
  root.querySelectorAll('[data-map]').forEach((b) => b.onclick = () => showOnMap(S[b.dataset.map][S.level], b.dataset.map === 'x' ? S.logX : S.logY));
  $('[data-act="swap"]').onclick = () => { const l = S.level; [S.x[l], S.y[l]] = [S.y[l], S.x[l]]; [S.logX, S.logY] = [S.logY, S.logX]; savePrefs(); refreshAll(); };
  $('[data-act="add"]').onclick = () => openPicker({ title: t('向表格添加列'), numericOnly: false, onPick: (k) => { const a = S.extra[S.level]; if (!a.includes(k)) a.push(k); savePrefs(); refreshAll(); } });
  $('[data-act="csv"]').onclick = downloadCSV;
  els.q.oninput = () => { S.q = els.q.value.trim(); recompute(); };
  els.prov.onchange = () => { S.prov = els.prov.value; recompute(); };
  els.xmin.oninput = els.xmax.oninput = () => { S.xmin = els.xmin.value.trim(); S.xmax = els.xmax.value.trim(); recompute(); };
  els.both.onchange = () => { S.onlyBoth = els.both.checked; savePrefs(); recompute(); };
  // 表格：虚拟滚动 + 事件委托
  let raf = 0;
  els.table.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderRows(); }); });
  els.tbody.addEventListener('pointerover', (e) => { const r = e.target.closest('.ex-row'); if (r) setHover(+r.dataset.u, 'table'); });
  els.table.addEventListener('pointerleave', () => setHover(-1, 'table'));
  els.tbody.addEventListener('click', (e) => { const r = e.target.closest('.ex-row'); if (r) selectUnit(+r.dataset.u, true); });
  els.thead.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]'); if (rm) { e.stopPropagation(); S.extra[S.level] = S.extra[S.level].filter((k) => k !== rm.dataset.rm); savePrefs(); refreshAll(); return; }
    const mp = e.target.closest('[data-mapk]'); if (mp) { e.stopPropagation(); showOnMap(mp.dataset.mapk, false); return; }
    const h = e.target.closest('[data-sort]'); if (!h) return;
    const k = h.dataset.sort; S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : (k === '@name' || k === '@parent' ? 1 : -1) };
    savePrefs(); recompute();
  });
  // 按省份着色 / 图例（点省份 = 只看该省，再点取消）
  els.byprov.onchange = () => { S.byProv = els.byprov.checked; savePrefs(); drawScatter(); };
  els.plegend.addEventListener('click', (e) => { const b = e.target.closest('[data-pv]'); if (!b || S.level === 'province') return; S.prov = S.prov === b.dataset.pv ? '' : b.dataset.pv; els.prov.value = S.prov; recompute(); });
  // 预设组合
  els.presets.addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    const p = PRESETS().find((x) => x.id === b.dataset.preset);
    // 当前层级没有这两列：切到第一个两列都有的层级再套用
    const l = presetLevel(p); if (!l) return;
    const cat = catalog(l), pick = (ks) => ks.find((k) => cat.byKey.get(k)?.numeric);
    S.x[l] = pick(p.x); S.y[l] = pick(p.y); S.logX = p.logX; S.logY = p.logY; S.brush = null; S.place = '';
    savePrefs();
    if (l !== S.level) { setLevel(l); writeUrl(); } else refreshAll();
  });
  // 框选条（散点下方状态行里的按钮）
  els.hint.addEventListener('click', (e) => {
    const b = e.target.closest('[data-brush]'); if (!b) return;
    if (b.dataset.brush === 'clear') clearBrush();
    else if (b.dataset.brush === 'fly') { const U = units(), hs = []; for (const k of S.brush || []) hs.push(...U[k].hexes); if (hs.length) app.map.flyToHexes(hs); }
  });
  // 散点：悬停提示；轻点 = 选中并飞往；拖动 = 框选（鼠标与触屏同一套指针事件；画布 touch-action:none）
  let drag = null, dragRaf = 0;
  // 画布坐标：用 clientX − 画布左上角（offsetX 在缩放 / 变换下不可靠）
  const P = (e) => { const r = els.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  els.cv.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const [x, y] = P(e); drag = { x0: x, y0: y, x1: x, y1: y, on: false };
    try { els.cv.setPointerCapture(e.pointerId); } catch { /* 合成事件没有活动指针 */ }
  });
  els.cv.addEventListener('pointermove', (e) => {
    if (drag) {
      [drag.x1, drag.y1] = P(e);
      if (!drag.on && Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 6) { drag.on = true; showTip(-1); setHover(-1, 'plot'); }
      if (drag.on) { S.brushRect = [drag.x0, drag.y0, drag.x1, drag.y1]; if (!dragRaf) dragRaf = requestAnimationFrame(() => { dragRaf = 0; drawScatter(); }); }
      return;
    }
    if (e.pointerType === 'touch') return;
    const [x, y] = P(e), u = nearestPoint(x, y); setHover(u, 'plot'); showTip(u, x, y);
  });
  const endDrag = (e, cancel) => {
    const d = drag; drag = null; if (!d) return;
    if (d.on) { S.brushRect = null; if (!cancel) finishBrush(d); else drawScatter(); return; }
    if (cancel) return;
    const u = nearestPoint(...P(e));
    if (u >= 0) { selectUnit(u, true); scrollToUnit(u); }
    else if (S.brush) clearBrush();
  };
  els.cv.addEventListener('pointerup', (e) => endDrag(e, false));
  els.cv.addEventListener('pointercancel', (e) => endDrag(e, true));
  els.cv.addEventListener('pointerleave', (e) => { if (!drag) { setHover(-1, 'plot'); showTip(-1); } });
}

// ---------- 框选 ----------
function finishBrush(d) {
  if (!plot) return;
  const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
  const set = new Set();
  for (let j = 0; j < plot.px.length; j++) { const x = plot.px[j], y = plot.py[j]; if (x >= x0 && x <= x1 && y >= y0 && y <= y1) set.add(plot.ks[j]); }
  S.brush = set.size ? set : null; S.sel = -1; S.hover = -1; S.place = '';
  setMapHighlight(-1);
  applyTableView(); renderHead(); renderRows(); drawScatter(); renderStatus();
  if (set.size) app.announce?.(t('已框选 {n} 个单位，地图已高亮', { n: set.size }));
}
function clearBrush() {
  if (!S.brush && !S.brushRect) return;
  S.brush = null; S.brushRect = null; S.place = '';
  setMapHighlight(S.sel); renderChip();
  applyTableView(); renderHead(); renderRows(); drawScatter(); renderStatus();
}
function applyTableView() { tview = S.brush ? view.filter((k) => S.brush.has(k)) : view; }

// ---------- 数据模型 ----------
function units(level = S.level) {
  if (unitsCache[level]) return unitsCache[level];
  const g = store.grid; let list;
  const H = (m, ad) => m.get(ad) || [];
  if (level === 'county') {
    list = store.counties.map((c) => {
      const cn = store.cityName(c.city), pv = store.provName(c.prov);
      const own = H(store.hexesOfCounty, c.adcode);
      // 面积小于一格的市辖区没有自己的格子：用县政府驻地附近的格子做定位（只用于高亮 / 飞往，不参与上图着色）
      let hexes = own, approx = false;
      if (!own.length && app.map && isFinite(c.lon)) { const [x, y] = app.map.lonlat2s(c.lon, c.lat), i = app.map.hexAt(x, y); if (i >= 0) { hexes = [i]; approx = true; } }
      return { ad: String(c.adcode), num: c.adcode, name: c.name, dname: pn(c.name), parent: cn && cn !== pv ? `${pn(pv)} · ${pn(cn)}` : pn(pv), prov: c.prov, hexes, own, approx };
    });
  } else if (level === 'city') {
    list = Object.values(g.cities).sort((a, b) => a.adcode - b.adcode).map((c) => ({ ad: String(c.adcode), num: c.adcode, name: c.name, dname: pn(c.name), parent: pn(c.provName || store.provName(c.prov)), prov: c.prov, hexes: H(store.hexesOfCity, c.adcode) }));
  } else if (level === 'hex') {
    // 地块：中国境内每格一行（ad = 格下标）
    list = [];
    for (let i = 0; i < g.count; i++) {
      const ci = g.county[i]; if (ci < 0) continue;
      const c = store.counties[ci], cn = store.cityName(c.city), pv = store.provName(c.prov);
      list.push({ ad: String(i), num: i, name: c.name, dname: t('{name} · 格 {i}', { name: pn(c.name), i }), parent: cn && cn !== pv ? `${pn(pv)} · ${pn(cn)}` : pn(pv), prov: c.prov, hexes: [i], own: [i] });
    }
  } else {
    list = Object.values(g.provinces).sort((a, b) => a.adcode - b.adcode).map((p) => ({ ad: String(p.adcode), num: p.adcode, name: p.name, dname: pn(p.name), parent: '', prov: p.adcode, hexes: H(store.hexesOfProv, p.adcode) }));
  }
  return (unitsCache[level] = list);
}
// 宗教相关列跟随「显示宗教 / 信仰内容」偏好（默认隐藏）
const hiddenLayer = (id) => RELIGION_LAYERS.has(id) && !app.prefs?.religion;
function catalog(level = S.level) {
  if (catCache[level]) return catCache[level];
  const order = new Map(store.manifest.layers.map((m, k) => [m.id, k]));
  if (level === 'hex') {
    // 地块列：清单里各图层的数值型 hex 字段
    const cols = store.manifest.layers.filter((m) => !hiddenLayer(m.id)).flatMap((m) => (m.fields || []).filter((f) => f.type === 'number').map((f) => ({
      key: `${m.id}.${f.key}`, label: t(f.label || f.key), zl: f.label || f.key, unit: f.unit || '', desc: f.desc ? t(f.desc) : '', zd: f.desc || '',
      layer: m.id, numeric: true, n: f.stats?.n ?? 0, layerTitle: t(m.title || m.id),
    })));
    return (catCache[level] = { cols, byKey: new Map(cols.map((c) => [c.key, c])) });
  }
  const cols = Object.entries(T[level] || {}).filter(([, c]) => !hiddenLayer(c.layer)).map(([key, c]) => {
    const vs = Object.values(c.values || {});
    let nNum = 0, nAny = 0; for (const v of vs) { if (v == null || v === '') continue; nAny++; if (isNum(v)) nNum++; }
    // label / desc / layerTitle：显示用译文；zl / zd：中文原文（判断「模型 / 估算」、搜索中文）
    return { key, label: c.label ? t(c.label) : key, zl: c.label || key, unit: c.unit || '', desc: c.desc ? t(c.desc) : '', zd: c.desc || '', layer: c.layer, numeric: nNum > 0 && nNum >= nAny * 0.9, n: nAny, layerTitle: store.meta(c.layer)?.title ? t(store.meta(c.layer).title) : c.layer };
  }).sort((a, b) => (order.get(a.layer) ?? 99) - (order.get(b.layer) ?? 99));
  const byKey = new Map(cols.map((c) => [c.key, c]));
  return (catCache[level] = { cols, byKey });
}
const col = (key, level = S.level) => catalog(level).byKey.get(key);
function vals(key, level = S.level) {
  const ck = level + '|' + key;
  if (valCache.has(ck)) return valCache.get(ck);
  if (level === 'hex') {
    // 地块：图层 hex 数组；图层还没载入时返回全空、不缓存（hexData() 载入后再取）
    const dot = key.indexOf('.'), arr = store.layers[key.slice(0, dot)]?.hex?.[key.slice(dot + 1)];
    const out = units(level).map((u) => { const v = arr?.[u.num]; return isNum(v) ? v : null; });
    if (arr) valCache.set(ck, out);
    return out;
  }
  const c = col(key, level), src = T[level]?.[key]?.values || {};
  const out = units(level).map((u) => { const v = src[u.ad]; return v == null || v === '' ? null : (c?.numeric ? (isNum(v) ? v : null) : v); });
  valCache.set(ck, out); return out;
}
// 地块层级：载入 X / Y / 额外列所在的图层
async function hexData() {
  const l = 'hex', keys = [S.x[l], S.y[l], ...(S.extra[l] || [])].filter(Boolean);
  const ids = [...new Set(keys.map((k) => k.slice(0, k.indexOf('.'))))].filter((id) => store.has(id) && !store.layers[id]);
  if (ids.length) await Promise.all(ids.map((id) => store.layer(id)));
}
function ensureAxes() {
  const l = S.level, cat = catalog(l);
  const firstNum = (skip) => cat.cols.find((c) => c.numeric && c.key !== skip)?.key;
  for (const ax of ['x', 'y']) {
    if (!cat.byKey.get(S[ax][l])?.numeric) S[ax][l] = DEF[ax].find((k) => cat.byKey.get(k)?.numeric) || firstNum(ax === 'y' ? S.x[l] : null);
  }
  S.extra[l] = (S.extra[l] || []).filter((k) => cat.byKey.has(k));
}
// 表格列：@x、@y、额外列
function tableCols() {
  const l = S.level, list = [{ id: '@x', key: S.x[l], tag: 'X' }, { id: '@y', key: S.y[l], tag: 'Y' }];
  for (const k of S.extra[l]) if (k !== S.x[l] && k !== S.y[l]) list.push({ id: k, key: k, extra: true });
  return list.filter((c) => c.key);
}

// ---------- 层级切换 / 刷新 ----------
// 预设可用的层级：当前层级两列都有就用当前层级，否则按 县 → 市 → 省 → 地块 取第一个两列都有的
function presetLevel(p) {
  const has = (l, ks) => { const cat = catalog(l); return ks.some((k) => cat.byKey.get(k)?.numeric); };
  const ok = (l) => has(l, p.x) && has(l, p.y);
  return ok(S.level) ? S.level : Object.keys(LEVELS).find(ok) || null;
}
// ---------- 收起 / 手机底部抽屉 ----------
function setMin(v) {
  // 手机：展开时先收起盖在下面的城市 / 省抽屉（两者都是底部弹层，不能同时展开）
  if (!v && sheet()) { if (app.state?.cityView != null) app.closeCity?.({ restore: false }); else app.closeProvince?.(); }
  S.min = v; S.autoMin = false; root.classList.toggle('min', v);
  syncSheet(); renderChip();
  if (!v) { drawScatter(); renderRows(); }
}
// 手机上可见的城市 / 省底部抽屉
function sheet() {
  if (window.innerWidth > 720) return null;
  return [...document.querySelectorAll('.cv-dock, #pv-panel')].find((el) => !el.classList.contains('hidden') && el.offsetHeight > 0) || null;
}
function syncSheet() {
  if (!root || !S.open) return;
  const sh = sheet();
  if (sh) {
    if (!S.min && !root.classList.contains('ex-above')) { S.min = true; S.autoMin = true; root.classList.add('min'); }
    if (S.min) { root.classList.add('ex-above'); root.style.bottom = Math.max(0, window.innerHeight - sh.getBoundingClientRect().top) + 'px'; }
    else { root.classList.remove('ex-above'); root.style.bottom = ''; }
  } else {
    root.classList.remove('ex-above'); root.style.bottom = '';
    if (S.autoMin) { S.autoMin = false; S.min = false; root.classList.remove('min'); if (T) { drawScatter(); renderRows(); } }
  }
  renderChip();
}
function renderChip() {
  const b = root?.querySelector('.ex-selchip'); if (!b) return;
  const U = T ? units() : [];
  const name = S.sel >= 0 && U[S.sel] ? U[S.sel].dname : S.brush && S.place ? S.place : '';
  b.hidden = !(S.min && name);
  if (name) { b.textContent = t('已选中：{name}', { name }); b.title = t('展开数据探索器，回到散点图'); }
}
function setLevel(level, first) {
  if (!first && level === S.level) return;
  S.level = level; S.sel = -1; S.hover = -1; S.brush = null; S.brushRect = null; S.place = ''; setMapHighlight(-1);
  ensureAxes(); savePrefs();
  root.querySelectorAll('[data-lv]').forEach((b) => { b.classList.toggle('on', b.dataset.lv === level); b.querySelector('small').textContent = units(b.dataset.lv).length.toLocaleString(LOCALE); });
  // 省份筛选
  const provs = Object.values(store.grid.provinces).sort((a, b) => a.adcode - b.adcode);
  els.prov.innerHTML = `<option value="">${t('全部省份')}</option>` + provs.map((p) => `<option value="${p.adcode}">${esc(pn(p.name))}</option>`).join('');
  els.prov.value = S.prov; els.prov.disabled = level === 'province';
  refreshAll();
}
async function refreshAll() {
  ensureAxes();
  const l = S.level;
  if (l === 'hex') {
    els.status.textContent = t('正在载入图层…');
    try { await hexData(); } catch (e) { els.status.textContent = t('图层载入失败：{msg}', { msg: e.message }); return; }
    if (S.level !== l) return;
  }
  const cx = col(S.x[l]), cy = col(S.y[l]);
  // 预设按钮：当前层级两列都在才可点
  els.presets.innerHTML = `<span class="ex-pl">${t('常用组合')}</span>` + PRESETS().map((p) => { const pl = presetLevel(p); if (!pl) return ''; const on = pl === l && p.x.includes(S.x[l]) && p.y.includes(S.y[l]); return `<button class="ex-btn ex-preset${on ? ' on' : ''}" data-preset="${p.id}"${pl === l ? '' : ` title="${esc(t('当前层级没有这两列，将切换到{level}', { level: LEVELS[pl].label }))}"`}>${esc(p.label)}</button>`; }).join('');
  els.byprov.checked = S.byProv;
  root.querySelector('[data-ax="x"]').innerHTML = cx ? `${esc(cx.label)}${cx.unit ? `<small>${esc(t(cx.unit))}</small>` : ''}` : t('（无数值列）');
  root.querySelector('[data-ax="y"]').innerHTML = cy ? `${esc(cy.label)}${cy.unit ? `<small>${esc(t(cy.unit))}</small>` : ''}` : t('（无数值列）');
  root.querySelector('[data-log="x"]').checked = S.logX; root.querySelector('[data-log="y"]').checked = S.logY;
  els.both.checked = S.onlyBoth; els.q.value = S.q; els.xmin.value = S.xmin; els.xmax.value = S.xmax;
  renderMeta();
  recompute();
}
function recompute() {
  const l = S.level, U = units(l), X = vals(S.x[l]), Y = vals(S.y[l]);
  const q = S.q.toLowerCase(), prov = S.prov && l !== 'province' ? +S.prov : 0;
  const lo = S.xmin !== '' && isFinite(+S.xmin) ? +S.xmin : -Infinity, hi = S.xmax !== '' && isFinite(+S.xmax) ? +S.xmax : Infinity;
  const out = [];
  for (let k = 0; k < U.length; k++) {
    const u = U[k];
    if (prov && u.prov !== prov) continue;
    if (q && !(u.name.toLowerCase().includes(q) || u.dname.toLowerCase().includes(q) || u.parent.toLowerCase().includes(q) || u.ad.startsWith(q))) continue;
    if ((lo > -Infinity || hi < Infinity) && !(X[k] != null && X[k] >= lo && X[k] <= hi)) continue;
    if (S.onlyBoth && (X[k] == null || Y[k] == null)) continue;
    out.push(k);
  }
  // 排序（空值总在最后）
  const { key, dir } = S.sort;
  const tc = tableCols();
  let get;
  if (key === '@name') get = (k) => U[k].dname; else if (key === '@parent') get = (k) => U[k].parent;
  else { const c = tc.find((c) => c.id === key) || tc[0]; const V = vals(c.key); get = (k) => V[k]; }
  out.sort((a, b) => {
    const va = get(a), vb = get(b);
    if (va == null) return vb == null ? a - b : 1; if (vb == null) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir || a - b;
    return String(va).localeCompare(String(vb), LOCALE) * dir || a - b;
  });
  view = out;
  applyTableView();
  renderHead(); renderRows(); drawScatter(); renderStatus();
  if (S.brush) setMapHighlight(-1);
}
function renderStatus() {
  const l = S.level, U = units(l), X = vals(S.x[l]);
  const nx = X.filter((v) => v != null).length;
  const sv = { shown: `<b>${tview.length.toLocaleString(LOCALE)}</b>`, total: U.length.toLocaleString(LOCALE), nx: nx.toLocaleString(LOCALE) };
  els.status.innerHTML = l === 'county' ? t('显示 {shown} / {total} 个县级单位 · X 列有值 {nx} 个 · 悬停高亮地图，点击飞往', sv)
    : l === 'city' ? t('显示 {shown} / {total} 个市级单位 · X 列有值 {nx} 个 · 悬停高亮地图，点击飞往', sv)
      : l === 'hex' ? t('显示 {shown} / {total} 个地块 · X 列有值 {nx} 个 · 悬停高亮地图，点击飞往', sv)
        : t('显示 {shown} / {total} 个省级单位 · X 列有值 {nx} 个 · 悬停高亮地图，点击飞往', sv);
}

// ---------- 列说明 ----------
function srcHtml(layerId) {
  const m = store.meta(layerId); if (!m) return '';
  const ss = m.sources || [];
  const one = (s) => (s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(dn(s.name))}</a>` : esc(dn(s.name))) + (s.publisher ? `<small>（${esc(dn(s.publisher))}）</small>` : '');
  const head = ss.slice(0, 2).map(one).join('；');
  const nsrc = t('{n} 条来源', { n: ss.length });
  return `<details class="ex-src"><summary>${t('来源：图层「{title}」', { title: esc(t(m.title)) })}${m.year ? ` · ${esc(t(String(m.year)))}` : ''} · ${head ? t('{n}：{list}', { n: nsrc, list: ss.length > 2 ? t('{list} 等', { list: head }) : head }) : nsrc}</summary><ol>${ss.map((s) => `<li>${one(s)}${s.license ? ` · ${esc(s.license)}` : ''}${s.retrieved ? ` · ${t('获取 {d}', { d: esc(s.retrieved) })}` : ''}</li>`).join('')}</ol><div class="ex-note">${t('方法与缺口说明见仓库 sources/{id}.md', { id: esc(layerId) })}</div></details>`;
}
function metaCard(tag, c) {
  if (!c) return '';
  const total = units().length;
  const flag = /模型|估算|推导|摊分|分摊|折算|合成/.test(c.zl + c.zd) ? `<span class="ex-flag" title="${t('该列含模型或估算成分，见说明')}">${t('含模型 / 估算')}</span>` : '';
  return `<div class="ex-card"><div class="ex-ct"><span class="ex-ax">${tag}</span><b>${esc(c.label)}</b>${c.unit ? `<span class="ex-unit">${esc(t(c.unit))}</span>` : ''}${flag}<span class="ex-n">${t('{n} / {total} 有值', { n: c.n.toLocaleString(LOCALE), total: total.toLocaleString(LOCALE) })}</span></div>
    <div class="ex-desc">${c.desc ? esc(c.desc) : `<i>${t('（该列无额外说明）')}</i>`} <code>${esc(c.key)}</code></div>${srcHtml(c.layer)}</div>`;
}
function renderMeta() {
  const l = S.level;
  const noHex = l === 'county' ? units().filter((u) => u.own && !u.own.length).length : 0;
  const extra = noHex ? ' ' + t('另有 {n} 个面积小于一格（约 541 km²）的区县在网格上没有独立格子，上图时看不到它们的值，点击时只定位到驻地附近的格子。', { n: noHex.toLocaleString(LOCALE) }) : '';
  els.meta.classList.toggle('open', S.metaOpen);
  els.meta.innerHTML = metaCard('X', col(S.x[l])) + metaCard('Y', col(S.y[l])) + `<div class="ex-res">${LEVELS[l].res}${extra}</div>`;
}

// ---------- 表格（虚拟化）----------
const colW = () => (window.innerWidth <= 720 ? [34, 92, 84, 92] : [46, 132, 128, 108]);
function gridTpl() { const [a, b, c, d] = colW(); return `${a}px ${b}px ${c}px ${tableCols().map(() => d + 'px').join(' ')}`; }
function renderHead() {
  const tc = tableCols(), s = S.sort;
  const arrow = (id) => (s.key === id ? (s.dir > 0 ? ' ▲' : ' ▼') : '');
  const tpl = gridTpl();
  els.thead.style.gridTemplateColumns = tpl;
  els.thead.innerHTML = `<div class="ex-th num">#</div><div class="ex-th" data-sort="@name">${t('名称')}${arrow('@name')}</div><div class="ex-th" data-sort="@parent">${t('上级')}${arrow('@parent')}</div>` +
    tc.map((tk) => { const c = col(tk.key); return `<div class="ex-th num${tk.tag ? ' ax' : ''}" data-sort="${esc(tk.id)}" title="${esc(c?.label)}${c?.unit ? '（' + esc(t(c.unit)) + '）' : ''} — ${t('点击排序')}">${tk.tag ? `<i>${tk.tag}</i>` : ''}<span>${esc(c?.label)}${arrow(tk.id)}</span><em>${esc(c?.unit ? t(c.unit) : '')}${c?.numeric ? ` <b data-mapk="${esc(tk.key)}" title="${t('在地图上显示此列')}">${t('上图')}</b>` : ''}${tk.extra ? ` <b data-rm="${esc(tk.key)}" title="${t('移除此列')}">×</b>` : ''}</em></div>`; }).join('');
  const cw = colW(), w = cw[0] + cw[1] + cw[2] + tc.length * cw[3];
  els.thead.style.width = els.tbody.style.width = w + 'px';
  els.tbody.style.height = tview.length * ROW_H + 'px';
}
function cell(v) { return v == null ? '<span class="na">—</span>' : typeof v === 'number' ? fmt(v) : esc(v); }
function renderRows() {
  if (!root || S.min) return;
  const sc = els.table.scrollTop, h = els.table.clientHeight || 400;
  const a = Math.max(0, Math.floor((sc - HEAD_H) / ROW_H) - 6), b = Math.min(tview.length, a + Math.ceil(h / ROW_H) + 14);
  const U = units(), tc = tableCols(), V = tc.map((tk) => vals(tk.key)), tpl = gridTpl();
  let html = '';
  for (let r = a; r < b; r++) {
    const k = tview[r], u = U[k];
    html += `<div class="ex-row${k === S.sel ? ' sel' : ''}${k === S.hover ? ' hov' : ''}" data-u="${k}" style="top:${r * ROW_H}px;grid-template-columns:${tpl}"><div class="num rk">${r + 1}</div><div class="nm" title="${esc(u.dname)} · ${u.ad}">${esc(u.dname)}</div><div class="pa" title="${esc(u.parent)}">${esc(u.parent)}</div>${V.map((vs) => `<div class="num">${cell(vs[k])}</div>`).join('')}</div>`;
  }
  els.tbody.innerHTML = html || `<div class="ex-empty">${t('没有符合筛选条件的单位')}</div>`;
}
function scrollToUnit(k) {
  const r = tview.indexOf(k); if (r < 0) return;
  const top = HEAD_H + r * ROW_H, h = els.table.clientHeight;
  if (top < els.table.scrollTop + HEAD_H || top + ROW_H > els.table.scrollTop + h) els.table.scrollTop = Math.max(0, top - h / 2);
  renderRows();
}

// ---------- 散点图 ----------
let plot = null; // {px:Float32Array, py, ks:Int32Array}
function niceTicks(lo, hi, n = 5) {
  if (!(hi > lo)) return [lo];
  const step0 = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(step0)), r = step0 / mag;
  const step = (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag;
  const tk = []; for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) tk.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return tk;
}
function axisInfo(raw, log) {
  const tv = raw.map((v) => (v == null ? NaN : log ? (v > 0 ? Math.log10(v) : NaN) : v));
  let lo = Infinity, hi = -Infinity; for (const v of tv) if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo === hi) { lo -= 0.5; hi += 0.5; }
  const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
  let ticks;
  if (log) { ticks = []; for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) ticks.push(e); if (ticks.length < 2) ticks = niceTicks(lo, hi, 4); }
  else ticks = niceTicks(lo, hi, 5);
  return { tv, lo, hi, ticks, lab: (v) => fmt(log ? 10 ** v : v) };
}
function drawScatter() {
  if (!root || S.min || !T) return;
  const cv = els.cv, W = els.plot.clientWidth, H = els.plot.clientHeight;
  if (!W || !H) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const l = S.level, cx = col(S.x[l]), cy = col(S.y[l]);
  if (!cx || !cy) { plot = null; els.stat.textContent = ''; return; }
  const X = vals(cx.key), Y = vals(cy.key);
  const sub = (arr) => view.map((k) => arr[k]);
  const ax = axisInfo(sub(X), S.logX), ay = axisInfo(sub(Y), S.logY);
  const L = 54, R = 12, Tp = 10, B = 34, pw = W - L - R, ph = H - Tp - B;
  const sx = (v) => L + (v - ax.lo) / (ax.hi - ax.lo) * pw, sy = (v) => Tp + ph - (v - ay.lo) / (ay.hi - ay.lo) * ph;
  // 网格与坐标轴
  ctx.font = '11px ' + getComputedStyle(document.body).fontFamily; ctx.lineWidth = 1;
  ctx.strokeStyle = '#22384f'; ctx.fillStyle = '#9aa8b8';
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (const tv of ax.ticks) { const x = Math.round(sx(tv)) + 0.5; if (x < L - 1 || x > W - R + 1) continue; ctx.beginPath(); ctx.moveTo(x, Tp); ctx.lineTo(x, Tp + ph); ctx.stroke(); ctx.fillText(ax.lab(tv), x, Tp + ph + 4); }
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const tv of ay.ticks) { const y = Math.round(sy(tv)) + 0.5; if (y < Tp - 1 || y > Tp + ph + 1) continue; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(ay.lab(tv), L - 5, y); }
  ctx.strokeStyle = '#3a5470'; ctx.strokeRect(L + 0.5, Tp + 0.5, pw, ph);
  ctx.fillStyle = '#c9b98f'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  ctx.fillText(`X：${cx.label}${cx.unit ? '（' + t(cx.unit) + '）' : ''}${S.logX ? ' · ' + t('对数') : ''}`, W - R, H - 1);
  ctx.save(); ctx.translate(11, Tp); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText(`Y：${cy.label}${cy.unit ? '（' + t(cy.unit) + '）' : ''}${S.logY ? ' · ' + t('对数') : ''}`, 0, 0); ctx.restore();
  // 点 + 统计：按颜色分批画（按省份着色时每省一批）；有框选时框外的点淡化、框内的点画在最上层
  const n0 = view.length, px = new Float32Array(n0), py = new Float32Array(n0), ks = new Int32Array(n0);
  let n = 0, sxv = 0, syv = 0, sxx = 0, syy = 0, sxy = 0;
  const rad = n0 > 8000 ? 1.4 : n0 > 1500 ? 1.9 : n0 > 300 ? 2.6 : 3.6;
  const U = units(), BR = S.brush;
  const GOLD = '#e8b64c', colorOf = S.byProv ? (k) => provColor(U[k].prov) : () => GOLD;
  const batches = new Map(); // color → [[x,y], …]（框外 / 框内分开）
  const provCount = new Map();
  for (let r = 0; r < n0; r++) {
    const a = ax.tv[r], b = ay.tv[r]; if (!isFinite(a) || !isFinite(b)) continue;
    const k = view[r], x = sx(a), y = sy(b); px[n] = x; py[n] = y; ks[n] = k; n++;
    const c = colorOf(k), key = (BR && !BR.has(k) ? '0' : '1') + c;
    let arr = batches.get(key); if (!arr) batches.set(key, (arr = [])); arr.push(x, y);
    if (S.byProv) provCount.set(U[k].prov, (provCount.get(U[k].prov) || 0) + 1);
    sxv += a; syv += b; sxx += a * a; syy += b * b; sxy += a * b;
  }
  for (const pass of ['0', '1']) for (const [key, arr] of batches) {
    if (key[0] !== pass) continue;
    ctx.fillStyle = key.slice(1); ctx.globalAlpha = pass === '0' && BR ? 0.14 : S.byProv ? 0.8 : 0.62;
    ctx.beginPath(); for (let q = 0; q < arr.length; q += 2) { ctx.moveTo(arr[q] + rad, arr[q + 1]); ctx.arc(arr[q], arr[q + 1], rad, 0, Math.PI * 2); } ctx.fill();
  }
  ctx.globalAlpha = 1;
  plot = { px: px.subarray(0, n), py: py.subarray(0, n), ks: ks.subarray(0, n), sx, sy, ax, ay };
  renderLegend(provCount);
  let r = NaN;
  if (n >= 3) {
    const cov = sxy - sxv * syv / n, vx = sxx - sxv * sxv / n, vy = syy - syv * syv / n;
    r = cov / Math.sqrt(vx * vy);
    if (isFinite(r) && vx > 0) { // 最小二乘拟合线（在当前坐标变换空间）
      const slope = cov / vx, icpt = (syv - slope * sxv) / n;
      ctx.save(); ctx.beginPath(); ctx.rect(L, Tp, pw, ph); ctx.clip();
      ctx.strokeStyle = 'rgba(95,179,217,0.85)'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(sx(ax.lo), sy(icpt + slope * ax.lo)); ctx.lineTo(sx(ax.hi), sy(icpt + slope * ax.hi)); ctx.stroke(); ctx.restore();
    }
  }
  // 拖动中的框选矩形
  if (S.brushRect) {
    const [a0, b0, a1, b1] = S.brushRect;
    ctx.fillStyle = 'rgba(245,210,122,0.12)'; ctx.strokeStyle = '#f5d27a'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    ctx.fillRect(Math.min(a0, a1), Math.min(b0, b1), Math.abs(a1 - a0), Math.abs(b1 - b0));
    ctx.strokeRect(Math.min(a0, a1) + 0.5, Math.min(b0, b1) + 0.5, Math.abs(a1 - a0), Math.abs(b1 - b0)); ctx.setLineDash([]);
  }
  // 高亮点（选中的点加名字：地图上点格子时在这里找得到）
  for (const [k, color, rr, label] of [[S.sel, '#ffffff', 6, true], [S.hover, '#f5d27a', 7, false]]) {
    if (k < 0) continue; const j = plot.ks.indexOf(k); if (j < 0) continue;
    const x = plot.px[j], y = plot.py[j];
    ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.strokeStyle = '#000a'; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
    if (label) {
      const s = U[k].dname; ctx.font = '600 12px ' + getComputedStyle(document.body).fontFamily;
      const tw = ctx.measureText(s).width, lx = Math.min(Math.max(L + 2, x + 9), W - R - tw - 2), ly = Math.max(Tp + 12, y - 9);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.strokeStyle = '#0a1420'; ctx.strokeText(s, lx, ly); ctx.fillStyle = '#fff'; ctx.fillText(s, lx, ly);
    }
  }
  const sp = (S.logX || S.logY) ? t('（{axes} 空间）', { axes: [S.logX && 'log X', S.logY && 'log Y'].filter(Boolean).join('、') }) : '';
  const dropped = view.filter((k) => X[k] != null && Y[k] != null).length - n;
  const brushHtml = BR ? ` · <span class="ex-bsel">${t('已框选 <b>{n}</b>', { n: BR.size.toLocaleString(LOCALE) })}</span> <button type="button" data-brush="fly">${t('地图定位')}</button><button type="button" data-brush="clear">${t('清除框选')}</button>` : '';
  els.stat.innerHTML = `Pearson <b>r = ${isFinite(r) ? r.toFixed(3) : '—'}</b>${sp} · <b>n = ${n.toLocaleString(LOCALE)}</b>${dropped > 0 ? ` <small>${t('（{n} 个 ≤0 值不能取对数，已略去）', { n: dropped })}</small>` : ''}`;
  els.hint.innerHTML = BR ? brushHtml.replace(/^ · /, '') : esc(t('拖动框选 → 地图高亮'));
  els.plot.classList.toggle('brushed', !!BR);
}
// 省份颜色：地图省界色带的「玩家色」（tiles 模块）；没有时按 adcode 取固定色
const FALLBACK = ['#d8483f', '#3b7dd8', '#e2b23a', '#3aa865', '#9a58d0', '#e57c32', '#2fb3b0', '#d9549b', '#8cb83a', '#5b6fd8', '#b8653a', '#56c1e6'];
const provColor = (ad) => app.tiles?.provColor?.(ad) || FALLBACK[Math.floor(ad / 10000) % FALLBACK.length];
function renderLegend(cnt) {
  const el = els.plegend; if (!el) return;
  el.classList.toggle('hidden', !S.byProv || !cnt.size);
  if (!S.byProv || !cnt.size) return;
  const provs = [...cnt.entries()].sort((a, b) => b[1] - a[1]);
  el.innerHTML = provs.map(([ad, c]) => `<button type="button" data-pv="${ad}" class="${String(ad) === S.prov ? 'on' : ''}" title="${esc(t('只看{name}（再点取消）', { name: pn(store.provName(ad)) }))}"><i style="background:${provColor(ad)}"></i>${esc(pn(store.provName(ad)).replace(/(省|市|自治区|壮族|回族|维吾尔|特别行政区)+$/u, ''))}<small>${c}</small></button>`).join('');
}
function nearestPoint(x, y) {
  if (!plot) return -1;
  let best = -1, bd = 12 * 12;
  for (let j = 0; j < plot.px.length; j++) { const dx = plot.px[j] - x, dy = plot.py[j] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = plot.ks[j]; } }
  return best;
}
function showTip(k, x, y) {
  const tip = els.tip;
  if (k < 0) { tip.classList.add('hidden'); return; }
  const l = S.level, u = units()[k], cx = col(S.x[l]), cy = col(S.y[l]);
  tip.innerHTML = `<b>${esc(u.dname)}</b>${u.parent ? `<small>${esc(u.parent)}</small>` : ''}<div>X ${esc(cx.label)}：${fmt(vals(cx.key)[k], cx.unit)}</div><div>Y ${esc(cy.label)}：${fmt(vals(cy.key)[k], cy.unit)}</div>`;
  tip.classList.remove('hidden');
  const W = els.plot.clientWidth;
  tip.style.left = Math.min(x + 12, W - 210) + 'px'; tip.style.top = Math.max(0, y - 64) + 'px';
}

// ---------- 地图联动 ----------
// 地图高亮 = 框选结果（若有）∪ 单位 k（悬停 / 选中）；其余格由地图压暗
function setMapHighlight(k) {
  const m = app.map; if (!m) return;
  const U = units(); let hs = null;
  if (S.brush) { hs = new Set(); for (const j of S.brush) for (const h of U[j].hexes) hs.add(h); }
  const u = k >= 0 ? U[k] : null;
  if (u && u.hexes.length) { hs = hs || new Set(); for (const h of u.hexes) hs.add(h); }
  m.highlight = hs && hs.size ? hs : null;
  m.redraw();
}
let hlTimer = 0;
function setHover(k, from) {
  if (k === S.hover) return;
  S.hover = k;
  // 地图高亮会重建离屏画布（约 15 ms）：表格里快速划过时合并成一次
  clearTimeout(hlTimer); hlTimer = setTimeout(() => setMapHighlight(S.hover >= 0 ? S.hover : S.sel), from === 'table' ? 90 : 0);
  if (from !== 'table') renderRows(); else els.tbody.querySelectorAll('.ex-row').forEach((r) => r.classList.toggle('hov', +r.dataset.u === k));
  drawScatter();
}
function selectUnit(k, fly) {
  S.sel = S.sel === k && !fly ? -1 : k;
  setMapHighlight(S.sel);
  renderRows(); drawScatter();
  if (fly && k >= 0) flyTo(units()[k]);
}
function flyTo(u) {
  const m = app.map; if (!m || !u.hexes.length) return;
  const narrow = window.innerWidth <= 720;
  if (!narrow && !u.approx && (S.level === 'county' || S.level === 'city')) app.focusPlace({ kind: S.level, ad: u.num, noCityView: true });
  else { m.flyToHexes(u.hexes); }
  // 让目标落在未被探索器 / 信息面板遮住的区域中央
  const cvR = m.cv.getBoundingClientRect(), exR = root.getBoundingClientRect();
  const pan = document.querySelector('#panel'), panR = pan && !pan.classList.contains('hidden') ? pan.getBoundingClientRect() : null;
  if (!narrow) {
    const left = Math.max(cvR.left, exR.right) - cvR.left, right = (panR ? Math.min(cvR.right, panR.left) : cvR.right) - cvR.left;
    if (right - left > 120) m.ox -= ((left + right) / 2 - m.W / 2) / m.k;
  } else {
    const bottom = Math.min(cvR.bottom, exR.top) - cvR.top;
    if (bottom > 80) m.oy -= (bottom / 2 - m.H / 2) / m.k;
  }
  setMapHighlight(S.sel);
  m.redraw();
}
// 地图 → 散点：点省名水印 / 城市旗标。同级（或更粗的层级）直接选中那个单位；更细的层级把属于它的单位全部框选
function selectFromPlace(kind, ad) {
  const l = S.level, U = units(), g = store.grid;
  const prov = kind === 'province' ? ad : g.cities[ad]?.prov;
  const name = pn(kind === 'province' ? store.provName(ad) : store.cityName(ad));
  if (l === 'province' || (l === 'city' && kind === 'city')) {
    const k = U.findIndex((u) => u.ad === String(l === 'province' ? prov : ad)); if (k < 0) return;
    if (S.brush) { S.brush = null; applyTableView(); renderHead(); renderStatus(); }
    S.sel = k; S.place = ''; setMapHighlight(k); scrollToUnit(k); drawScatter(); renderChip();
    app.announce?.(t('散点图已标出：{name}', { name: U[k].dname }));
    return;
  }
  const inside = (u, k) => kind === 'province' ? u.prov === ad : l === 'county' ? store.counties[k]?.city === ad : store.countyOfHex(u.num)?.city === ad;
  const set = new Set(); U.forEach((u, k) => { if (inside(u, k)) set.add(k); });
  if (!set.size) return;
  S.brush = set; S.sel = -1; S.hover = -1; S.place = name;
  setMapHighlight(-1);
  applyTableView(); renderHead(); renderRows(); drawScatter(); renderStatus(); renderChip();
  app.announce?.(t('已选中{name}的 {n} 个单位，散点图已高亮', { name, n: set.size }));
}
// 地图 → 散点：点格子后，当前层级里对应的单位在散点图上画圈标名，表格滚到该行
function selectFromHex(i) {
  const c = store.countyOfHex(i); if (!c) return;
  const ad = String(S.level === 'hex' ? i : S.level === 'county' ? c.adcode : S.level === 'city' ? c.city : c.prov);
  const k = units().findIndex((u) => u.ad === ad); if (k < 0) return;
  S.sel = k; S.place = ''; setMapHighlight(k); scrollToUnit(k); drawScatter(); renderChip();
  const inPlot = plot && plot.ks.indexOf(k) >= 0;
  app.announce?.(inPlot ? t('散点图已标出：{name}', { name: units()[k].dname }) : t('{name} 在当前 X / Y 列没有数值，散点图里没有这个点', { name: units()[k].dname }));
  if (!inPlot) { els.tip.innerHTML = `<b>${esc(units()[k].dname)}</b><div>${t('X 或 Y 列没有数值，散点图里没有这个点')}</div>`; els.tip.classList.remove('hidden'); els.tip.style.left = '60px'; els.tip.style.top = '8px'; }
}
async function showOnMap(key, log) {
  const l = S.level, c = col(key); if (!c || !c.numeric) return;
  const U = units(l), V = vals(key, l), N = store.grid.count;
  if (store.has('terrain')) { try { await store.layer('terrain'); } catch (e) { /* 底色退化为海色 */ } }
  const hv = new Array(N).fill(null), uo = new Int32Array(N).fill(-1);
  U.forEach((u, k) => { for (const h of (u.own || u.hexes)) { uo[h] = k; hv[h] = V[k]; } });
  const uv = V.filter(isNum);
  const opts = { palette: 'gold', scale: log ? 'log' : 'auto' };
  if (uv.some((v) => v < 0) && uv.some((v) => v > 0)) { // 正负都有：发散色，0 居中
    const s = uv.slice().sort((a, b) => a - b), p = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
    const m = Math.max(Math.abs(p(0.02)), Math.abs(p(0.98))) || 1;
    Object.assign(opts, { palette: 'diverge', scale: 'linear', domain: [-m, m] });
  }
  const lv = LEVELS[l];
  const L = {
    id: `explorer:${l}:${key}`, group: t('探索器'), label: t('{label}（{lv}）', { label: c.label, lv: lv.label }), explorer: true,
    desc: t('探索器 · {res}', { res: lv.res }) + (c.desc ? ' ' + c.desc : ''),
    layers: [c.layer], available: () => true,
    compute(st) {
      const sc = makeScale(uv, opts), g = st.grid, out = st.layers.terrain?.hex?.outside;
      return {
        color: (i) => (g.county[i] < 0 ? (out?.[i] === 'foreign' ? '#23272b' : '#16324c') : sc.color(hv[i]) || '#2a2f36'),
        legend: { type: 'scale', scale: sc, unit: t(c.unit) },
        tooltip: (i) => (uo[i] >= 0 ? `${esc(c.label)}：<b>${fmt(hv[i], c.unit)}</b><br><small>${t('{lv}整体值 · {name}', { lv: lv.label, name: esc(U[uo[i]].dname) })}</small>` : ''),
      };
    },
  };
  await app.setLens(L);
  setMapHighlight(S.sel);
}

// ---------- 列选择器 ----------
function openPicker({ title, numericOnly, current, onPick }) {
  const pk = els.picker, cat = catalog();
  pk.innerHTML = `<div class="ex-pk-head"><b>${esc(title)}</b><input type="search" placeholder="${t('搜索列名 / 图层 / 说明 / 字段名…')}"><button class="ex-ic" title="${t('关闭')}">×</button></div><div class="ex-pk-list"></div>`;
  pk.classList.remove('hidden');
  const inp = pk.querySelector('input'), list = pk.querySelector('.ex-pk-list');
  const total = units().length;
  const render = () => {
    const q = inp.value.trim().toLowerCase();
    const groups = new Map();
    for (const c of cat.cols) {
      if (numericOnly && !c.numeric) continue;
      if (q && !(c.label + ' ' + c.zl + ' ' + c.key + ' ' + c.layerTitle + ' ' + c.desc + ' ' + c.unit).toLowerCase().includes(q)) continue;
      if (!groups.has(c.layer)) groups.set(c.layer, []); groups.get(c.layer).push(c);
    }
    let html = '', cnt = 0;
    for (const [lid, cs] of groups) {
      cnt += cs.length;
      html += `<details${q || groups.size <= 2 || cs.some((c) => c.key === current) ? ' open' : ''}><summary>${esc(cs[0].layerTitle)} <small>${cs.length}</small></summary>` +
        cs.map((c) => `<div class="ex-item${c.key === current ? ' on' : ''}" data-k="${esc(c.key)}" title="${esc(c.desc)}"><span>${esc(c.label)}${c.numeric ? '' : ` <i>${t('文本')}</i>`}</span><small>${esc(c.unit ? t(c.unit) : '')}${c.unit ? ' · ' : ''}${c.n}/${total}</small></div>`).join('') + '</details>';
    }
    list.innerHTML = html || `<div class="ex-empty">${t('没有匹配的列')}</div>`;
    list.dataset.count = cnt;
  };
  render();
  inp.oninput = render;
  inp.onkeydown = (e) => { if (e.key === 'Escape') pk.classList.add('hidden'); if (e.key === 'Enter') list.querySelector('.ex-item')?.click(); };
  pk.querySelector('.ex-pk-head .ex-ic').onclick = () => pk.classList.add('hidden');
  list.onclick = (e) => { const it = e.target.closest('.ex-item'); if (!it) return; pk.classList.add('hidden'); onPick(it.dataset.k); };
  setTimeout(() => inp.focus(), 0);
}

// ---------- CSV ----------
function downloadCSV() {
  const l = S.level, U = units(), tc = tableCols();
  const q = (s) => { s = s == null ? '' : String(s); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = [l === 'hex' ? 'hex' : 'adcode', t('名称'), t('上级'), ...tc.map((tk) => { const c = col(tk.key); return `${c.label}${c.unit ? '（' + t(c.unit) + '）' : ''} [${c.key}]`; })];
  const V = tc.map((tk) => vals(tk.key));
  const lines = [head.map(q).join(',')];
  for (const k of tview) lines.push([U[k].ad, U[k].dname, U[k].parent, ...V.map((vs) => vs[k])].map(q).join(','));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `chinaciv-${l}-${tc.map((tk) => tk.key.split('.').pop()).slice(0, 3).join('-')}${S.brush ? '-selection' : ''}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
