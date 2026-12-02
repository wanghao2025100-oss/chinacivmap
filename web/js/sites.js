// 能源与矿产站点目录：全国电厂、煤矿、油气田、金属 / 非金属矿、冶炼加工厂、盐场的可搜索列表。
//
// 数据：直接复用「能源」「矿产」图层的点位（data/layers/energy.json、mining.json 的 points），不另造数字：
//   电厂   —— WRI 全球电厂数据库 GPPD v1.3（装机约 2019–2021 年口径）+ Wikidata / OpenStreetMap 补充；
//             「估算年发电量」是 Ember 2025 分省分燃料发电量按省内同燃料装机份额摊到电厂的估算值；
//   煤矿   —— USGS OFR 00-047（只有规模档）、Wikidata、OSM（只有位置）；
//   油气田 —— 只有位置，没有分田产量（见百科「已知缺口」）；
//   矿山 / 冶炼厂 —— USGS OFR 2026-1018 表 5（年产能估算）、OFR 2010-1254（2007 年资料）、MRDS、OFR 2005-1294、Wikidata、OSM。
// 不收录：铀矿点（两用敏感）、名称明显不是生产设施的 OSM 点（「生活区」「游泳馆」「小学」之类），以及未标矿种的采石场。
// 入口：顾问团选择条「⚡ 站点」、图层面板底部按钮、城市视图「资源」页「本市站点」。
// 点一行：地图飞到所在格并高亮，面板顶部显示详情（名称、类型、容量 / 产能、年份、来源与许可）。
// 地址：si=类型~最小装机~城市~检索词~选中站点（只在目录打开时写入）。
import { t, pn, dn, isZh, LOCALE } from './i18n.js';
import { fmt } from './scales.js';

let APP, STORE, root = null, ALL = null, BYID = null, loading = null;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (v, d = 0) => (v == null ? '—' : v.toLocaleString(LOCALE, { maximumFractionDigits: d }));
const S = { open: false, type: 'all', min: 0, city: 0, q: '', sel: '', shown: 150, prevHL: undefined };

// 类型：键、名称、图标、颜色（电厂按燃料）
const TYPES = [
  ['coal', t('煤电'), '🏭', '#9a9a9a'], ['gas', t('气电'), '🔥', '#f08a4b'], ['oil', t('油电'), '🛢️', '#b5651d'], ['hydro', t('水电'), '💧', '#4fa3e0'],
  ['nuclear', t('核电'), '⚛️', '#c77dff'], ['wind', t('风电'), '🌀', '#7ed0c0'], ['solar', t('光伏 / 光热'), '☀️', '#f2c94c'], ['other', t('其他电源'), '⚡', '#a3b18a'],
  ['coal_mine', t('煤矿'), '⛏️', '#7a7468'], ['oilgas', t('油气田'), '🛢️', '#c08552'], ['mine', t('金属 / 非金属矿'), '⛰️', '#c9a45c'],
  ['mineral_plant', t('冶炼 / 加工厂'), '🏗️', '#d9823b'], ['saltworks', t('盐场'), '🧂', '#dfe6ee'],
];
const TY = Object.fromEntries(TYPES.map(([k, l, ic, c]) => [k, { l, ic, c }]));
const POWER = new Set(['coal', 'gas', 'oil', 'hydro', 'nuclear', 'wind', 'solar', 'other']);
const MINS = [0, 100, 500, 1000, 3000];

// 来源代码 → 名称、许可、数据年份（与百科「数据来源」同一批记录，检索日期取图层登记的 retrieved）
const SRC = {
  GPPD: [t('WRI 全球电厂数据库 GPPD v1.3.0'), 'CC BY 4.0', t('装机约 2019–2021 年口径')],
  OSM: ['OpenStreetMap', 'ODbL 1.0', t('2026-11 快照')], osm: ['OpenStreetMap', 'ODbL 1.0', t('2026-11 快照')],
  Wikidata: ['Wikidata', 'CC0', t('2026-11 快照')], wikidata: ['Wikidata', 'CC0', t('2026-11 快照')],
  USGS: [t('USGS OFR 00-047 中国含煤区与主要煤矿'), t('公有领域'), t('2000 年发布')],
  USGS2007: [t('USGS OFR 2010-1254 亚太矿产设施'), t('公有领域'), t('2007 年资料')], usgsAsia2007: [t('USGS OFR 2010-1254 亚太矿产设施'), t('公有领域'), t('2007 年资料')],
  usgs2026: [t('USGS OFR 2026-1018 表 5（年产能估算）'), t('公有领域'), t('2026 年发布')],
  mrds: [t('USGS 矿产资源数据系统 MRDS'), t('公有领域'), t('2011 年起停止更新')],
  usgsMajor2005: [t('USGS OFR 2005-1294 世界主要矿床'), t('公有领域'), t('2005 年发布')],
  curatedStone: [t('中文维基百科名石条目'), 'CC BY-SA 4.0', t('2026-11 检索')],
};
const srcOf = (code) => SRC[code] || (/^usgs_/.test(code) ? [t('USGS 全球矿床类型数据库'), t('公有领域'), ''] : [code, '', '']);
// 名称是机构或配套设施（不是生产点）的 OSM / Wikidata 点：生活区、学校、监察局、博物馆、工会委员会等
const NOT_SITE = /生活区|小区|游泳|宿舍|学校|医院|宾馆|酒店|公园|社区|家属|办公|招待所|俱乐部|广场|中学|小学|幼儿园|食堂|大厦|监察局|监察分局|博物馆|展览馆|工会|委员会/;
// 含铀：铀矿点，或名称 / 英文名 / 别名 / 矿种字段提到铀（如金铀矿、多金属矿含铀）；核电站是民用电厂，保留
const URANIUM = /uranium|铀/i;
const hasUranium = (p) => p.kind === 'uranium' || URANIUM.test([p.name, p.props?.nameEn, p.props?.commodity, p.props?.commodityZh, ...(p.props?.alt || []), ...(p.props?.groups || [])].filter(Boolean).join(' '));

// ---------- 数据 ----------
function build() {
  const E = STORE.layers.energy?.points || [], M = STORE.layers.mining?.points || [];
  const out = []; let dropped = 0, droppedU = 0;
  const place = (hex, county) => {
    const c = (county && STORE.countyByAd.get(+county)) || STORE.countyOfHex(hex);
    return c ? { county: c.adcode, city: c.city, prov: c.prov } : { county: 0, city: 0, prov: 0 };
  };
  const push = (p, cat, extra) => {
    if (hasUranium(p)) { droppedU++; return; }
    if (NOT_SITE.test(p.name || '')) { dropped++; return; }
    const pr = p.props || {};
    const src = String(pr.src || '').split('+').filter(Boolean).concat(pr.sources || []);
    const id = String(pr.id || pr.wikidata || pr.osm || `${cat}-${p.lon},${p.lat}`).replace(/[~&#=\s]/g, '_');
    out.push({ id, cat, kind: p.kind, name: p.name || '', nameEn: pr.nameEn || '', hex: p.hex ?? -1, lon: p.lon, lat: p.lat, src: [...new Set(src)], pr, ...place(p.hex, pr.county), ...extra });
  };
  for (const p of E) {
    if (p.kind === 'power_plant') push(p, POWER.has(p.props.fuel) ? p.props.fuel : 'other', { mw: p.props.capacityMW ?? null, gwh: p.props.genEstGWh ?? null });
    else if (p.kind === 'coal_mine') push(p, 'coal_mine', {});
    else if (p.kind === 'oil_field' || p.kind === 'gas_field') push(p, 'oilgas', {});
    else if (p.kind === 'uranium') push(p, 'uranium', {}); // push 内按 hasUranium 排除，只计数
  }
  for (const p of M) {
    if (p.kind === 'mine' || p.kind === 'mineral_plant' || p.kind === 'saltworks') push(p, p.kind, { score: p.props.score ?? 0 });
    // quarry：OSM 未标矿种的采石场，不收录
  }
  // 电厂按装机，其他按得分，再按名称
  out.sort((a, b) => (POWER.has(b.cat) - POWER.has(a.cat)) || ((b.mw ?? -1) - (a.mw ?? -1)) || ((b.score ?? 0) - (a.score ?? 0)) || a.name.localeCompare(b.name, 'zh'));
  ALL = out; ALL.dropped = dropped; ALL.droppedU = droppedU;
  BYID = new Map(out.map((e) => [e.id, e]));
  return out;
}
function ensure() {
  if (ALL) return Promise.resolve(ALL);
  if (!loading) loading = Promise.all([STORE.layer('energy'), STORE.layer('mining')]).then(build).catch((e) => { loading = null; throw e; });
  return loading;
}

// 没有名称标签的 Wikidata 条目（名称就是 Q 号）：写「未命名（Q…）」
const nameOf = (e) => (/^Q\d+$/.test(e.name) && !e.nameEn ? t('未命名（{id}）', { id: e.name }) : isZh ? e.name : e.nameEn || dn(e.name));
// 电厂装机的口径年份：GPPD 为底的约 2019–2021；只来自 Wikidata / OSM 的是 2026-11 快照
const capVintage = (e) => (e.src.includes('GPPD') ? t('装机约 2019–2021 年口径') : t('2026-11 快照'));
const placeOf = (e) => [e.city && e.city !== e.prov ? pn(STORE.cityName(e.city)) : '', e.prov ? pn(STORE.provName(e.prov)) : ''].filter(Boolean).join(t('，'));
const capTxt = (e) => {
  if (e.mw != null) return `${num(e.mw)} MW`;
  const pr = e.pr;
  if (pr.capacity != null) return `${num(pr.capacity)} ${pr.capacityUnit || ''}`.trim();
  if (pr.size) return pr.size;
  return '';
};
const commodity = (e) => (isZh ? e.pr.commodityZh || '' : e.pr.commodity || t(e.pr.commodityZh || ''));
function match(e, q) {
  if (!q) return true;
  const hay = [e.name, e.nameEn, ...(e.pr.alt || []), e.pr.company, e.pr.commodityZh, e.pr.commodity, STORE.cityName(e.city), STORE.provName(e.prov), STORE.countyByAd.get(e.county)?.name,
    isZh ? '' : pn(STORE.cityName(e.city)), isZh ? '' : pn(STORE.provName(e.prov)), TY[e.cat]?.l].filter(Boolean).join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}
function filtered() {
  return ALL.filter((e) => (S.type === 'all' || (S.type === 'power' ? POWER.has(e.cat) : S.type === 'resource' ? !POWER.has(e.cat) : e.cat === S.type))
    && (!S.min || (e.mw != null && e.mw >= S.min)) && (!S.city || e.city === S.city) && match(e, S.q.trim()));
}

// ---------- 详情 ----------
function srcHtml(e) {
  const ret = STORE.meta(POWER.has(e.cat) || e.cat === 'coal_mine' || e.cat === 'oilgas' ? 'energy' : 'mining')?.sources?.[0]?.retrieved || '';
  return e.src.map((c) => { const [n, lic, yr] = srcOf(c); return `<li>${esc(n)}${yr ? ` · ${esc(yr)}` : ''}${lic ? ` · ${t('许可：{v}', { v: esc(lic) })}` : ''}</li>`; }).join('')
    + (ret ? `<li class="st-ret">${t('检索日期 {d}', { d: esc(ret) })}</li>` : '');
}
function detailHtml(e) {
  const ty = TY[e.cat], pr = e.pr, rows = [];
  rows.push([t('类型'), `${ty.ic} ${esc(ty.l)}${e.cat === 'mine' || e.cat === 'mineral_plant' ? (commodity(e) ? ` · ${esc(commodity(e))}` : '') : ''}`]);
  if (e.mw != null) rows.push([t('装机容量'), `<b>${esc(num(e.mw))} MW</b> <small>${e.src.includes('GPPD') ? t('GPPD / Wikidata / OSM 登记值；GPPD 约 2019–2021 年口径') : t('Wikidata / OSM 登记值（2026-11 快照）')}</small>`]);
  if (e.gwh != null) rows.push([t('估算年发电量（2025）'), `${esc(num(e.gwh))} GWh <small>${t('Ember 2025 分省分燃料发电量按装机份额摊分的估算，不是电厂实报')}</small>`]);
  if (pr.capacity != null) rows.push([t('年产能'), `<b>${esc(num(pr.capacity))} ${esc(pr.capacityUnit || '')}</b>${pr.capacityNote ? ` <small>${esc(t(pr.capacityNote))}</small>` : ''}`]);
  if (pr.size) rows.push([t('规模'), `${esc(pr.size)} <small>${t('USGS OFR 00-047（2000 年发布）的规模档')}</small>`]);
  if (pr.oreMt != null) rows.push([t('矿石量'), `${esc(num(pr.oreMt, 1))} Mt`]);
  if (e.mw == null && pr.capacity == null && !pr.size && pr.oreMt == null) rows.push([t('容量 / 产量'), `<span class="st-na">${e.cat === 'oilgas' ? t('无分油气田产量公开数据，只标位置') : t('公开资料没有容量或产量，只标位置')}</span>`]);
  if (POWER.has(e.cat) && pr.year) rows.push([t('投运年份'), esc(pr.year)]);
  if (pr.status) rows.push([t('状态'), `${esc(pr.status)}${pr.year && !POWER.has(e.cat) ? ` <small>${t('{y} 年资料', { y: pr.year })}</small>` : ''}`]);
  if (pr.company) rows.push([t('企业'), esc(pr.company)]);
  const cname = STORE.countyByAd.get(e.county)?.name;
  rows.push([t('位置'), `${esc([cname ? pn(cname) : '', placeOf(e)].filter(Boolean).join(t('，')))} <small>${e.lat.toFixed(2)}°N, ${e.lon.toFixed(2)}°E</small>`]);
  const osmOnly = e.src.length && e.src.every((c) => /^osm$/i.test(c));
  return `<div class="st-det" style="--sc:${ty.c}">
    <div class="st-dh"><span class="st-dic">${ty.ic}</span><div><b>${esc(nameOf(e))}</b>${isZh && e.nameEn ? `<small>${esc(e.nameEn)}</small>` : !isZh && e.nameEn && e.name !== e.nameEn ? `<small>${esc(e.name)}</small>` : ''}</div><button class="icon-btn st-dx" data-st-unsel aria-label="${t('关闭详情')}">✕</button></div>
    <dl class="st-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    ${osmOnly ? `<div class="st-warn">⚠ ${t('仅 OpenStreetMap 点位：名称与性质未经第二来源核对')}</div>` : ''}
    <div class="st-dsrc"><b>${t('来源')}</b><ul>${srcHtml(e)}</ul></div>
    <div class="st-dact"><button class="btn" data-st-fly>📍 ${t('在地图上显示')}</button>${e.city && APP.openCity ? `<button class="btn" data-st-city="${e.city}">🏙 ${t('打开{city}', { city: esc(pn(STORE.cityName(e.city))) })}</button>` : ''}</div>
  </div>`;
}

// ---------- 面板 ----------
function shell() {
  root = document.createElement('section'); root.id = 'sites'; root.className = 'hidden'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', t('能源与矿产站点'));
  const opt = (v, l) => `<option value="${v}">${esc(l)}</option>`;
  root.innerHTML = `<div class="st-head"><span class="st-title">⚡ ${t('能源与矿产站点')}</span><span class="st-cnt"></span><span class="st-sp"></span><button class="icon-btn st-x" aria-label="${t('关闭')}">✕</button></div>
    <div class="st-tools">
      <input type="search" class="st-q" placeholder="${esc(t('搜索名称、矿种、企业、城市…'))}" aria-label="${esc(t('搜索站点'))}">
      <select class="st-type" aria-label="${esc(t('类型'))}">${opt('all', t('全部类型'))}<optgroup label="${esc(t('电厂'))}">${opt('power', t('全部电厂'))}${TYPES.filter(([k]) => POWER.has(k)).map(([k, l]) => opt(k, l)).join('')}</optgroup><optgroup label="${esc(t('资源'))}">${opt('resource', t('全部资源点'))}${TYPES.filter(([k]) => !POWER.has(k)).map(([k, l]) => opt(k, l)).join('')}</optgroup></select>
      <select class="st-min" aria-label="${esc(t('最小装机容量'))}">${MINS.map((m) => opt(m, m ? t('装机 ≥ {v}', { v: fmt(m, 'MW') }) : t('任意装机'))).join('')}</select>
      <button class="st-cityf" hidden></button>
    </div>
    <div class="st-body"><div class="st-detail"></div><div class="st-list" role="list"></div><div class="st-more"></div>
      <div class="st-foot"></div></div>`;
  document.body.appendChild(root);
  const q = $('.st-q', root);
  let qT = 0;
  q.addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => { S.q = q.value; S.shown = 150; render(); writeUrl(); }, 160); });
  $('.st-type', root).addEventListener('change', (e) => { S.type = e.target.value; S.shown = 150; render(); writeUrl(); });
  $('.st-min', root).addEventListener('change', (e) => { S.min = +e.target.value; S.shown = 150; render(); writeUrl(); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('st-x')) return close();
    if (b.classList.contains('st-cityf')) { S.city = 0; S.shown = 150; render(); writeUrl(); return; }
    if (b.dataset.stI) return select(b.dataset.stI, true);
    if (b.hasAttribute('data-st-unsel')) { select('', false); return; }
    if (b.hasAttribute('data-st-fly')) { const s = BYID.get(S.sel); if (s) fly(s); return; }
    if (b.dataset.stCity) { APP.openCity?.(+b.dataset.stCity); return; }
    if (b.classList.contains('st-morebtn')) { S.shown += 150; renderList(); return; }
    if (b.dataset.stHelp) { APP.openHelp?.(b.dataset.stHelp); }
  });
}
function renderList() {
  const list = filtered(), box = $('.st-list', root);
  box.innerHTML = list.slice(0, S.shown).map((e) => {
    const ty = TY[e.cat], cap = capTxt(e);
    return `<button class="st-row${e.id === S.sel ? ' on' : ''}" role="listitem" data-st-i="${esc(e.id)}" style="--sc:${ty.c}"><span class="st-ic">${ty.ic}</span><span class="st-n"><b>${esc(nameOf(e))}</b><small>${esc(ty.l)}${commodity(e) && !POWER.has(e.cat) ? ' · ' + esc(commodity(e)) : ''} · ${esc(placeOf(e))}</small></span><span class="st-v">${esc(cap)}</span></button>`;
  }).join('') || `<p class="st-none">${t('没有符合条件的站点。')}</p>`;
  const more = list.length - Math.min(S.shown, list.length);
  $('.st-more', root).innerHTML = more > 0 ? `<button class="btn st-morebtn">${t('再显示 {n} 条（还有 {m} 条）', { n: Math.min(150, more), m: more })}</button>` : '';
  const mw = list.reduce((s, e) => s + (e.mw || 0), 0), np = list.filter((e) => POWER.has(e.cat)).length;
  $('.st-cnt', root).textContent = t('{n} 处', { n: list.length.toLocaleString(LOCALE) }) + (np ? ' · ' + t('电厂 {n} 座，登记装机 {v}', { n: np.toLocaleString(LOCALE), v: fmt(mw / 1000, 'GW') }) : '');
}
function render() {
  if (!root || !ALL) return;
  $('.st-q', root).value = S.q; $('.st-type', root).value = S.type; $('.st-min', root).value = String(S.min);
  const cf = $('.st-cityf', root); cf.hidden = !S.city; if (S.city) cf.textContent = t('仅：{city} ✕', { city: pn(STORE.cityName(S.city)) });
  const sel = BYID.get(S.sel);
  $('.st-detail', root).innerHTML = sel ? detailHtml(sel) : '';
  renderList();
  const m = (id) => STORE.meta(id);
  const srcs = ['energy', 'mining'].map(m).filter(Boolean).flatMap((x) => x.sources).filter((s) => /Global Power Plant|OpenStreetMap|Wikidata|OFR|MRDS|deposit|00-047/.test(s.name));
  $('.st-foot', root).innerHTML = `<details><summary>${t('数据来源、年份与许可（{n} 条）', { n: srcs.length })}</summary><ul>${srcs.map((s) => `<li>${/^https?:/.test(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(t(s.name))}</a>` : esc(t(s.name))} · ${esc(t(s.publisher || ''))} · ${t('许可：{v}', { v: esc(t(s.license || '')) })} · ${t('检索日期 {d}', { d: esc(s.retrieved || '') })}</li>`).join('')}</ul></details>
    <p>${t('电厂装机以 WRI GPPD（约 2019–2021 年口径）为底，风电、光伏明显少收；煤矿、油气田多数只有位置。已排除 {u} 个含铀矿点（核电站作为民用电厂保留）、{n} 个名称是机构或配套设施（生活区、监察局、博物馆、工会委员会等）的点，以及未标矿种的采石场；不收录军事或两用设施。', { u: ALL.droppedU, n: ALL.dropped })} <span class="link" data-st-help="gaps" role="button" tabindex="0">${t('已知缺口 ›')}</span></p>`;
  $('.st-foot .link', root).onclick = () => APP.openHelp?.('gaps');
}
function setHL(hex) {
  const m = APP.map; if (!m) return;
  if (S.prevHL === undefined) S.prevHL = m.highlight ?? null;
  m.highlight = hex >= 0 ? new Set([hex]) : S.prevHL; m.redraw();
}
function fly(e) {
  const m = APP.map; if (!m || !(e.hex >= 0)) return;
  m.flyToHexes([e.hex], 46);
  // 手机：目录是底部抽屉，把所选格挪到抽屉上方可见区的中间
  if (window.innerWidth <= 720 && root) {
    const top = root.getBoundingClientRect().top, st = $('#stage')?.getBoundingClientRect();
    if (st) { const visH = Math.max(80, top - st.top); const [, y] = m.w2s(m.cx[e.hex], m.cy[e.hex]); m.oy += (y - visH / 2) / m.k; m.requestFrame(); }
  }
  setHL(e.hex);
}
function select(id, doFly) {
  S.sel = id || '';
  const e = BYID.get(S.sel);
  $('.st-detail', root).innerHTML = e ? detailHtml(e) : '';
  root.querySelectorAll('.st-row').forEach((r) => r.classList.toggle('on', r.dataset.stI === S.sel));
  if (e) { if (doFly) fly(e); else setHL(e.hex); $('.st-body', root).scrollTop = 0; APP.announce?.(t('{name}：{type}', { name: nameOf(e), type: TY[e.cat].l })); }
  else setHL(-1);
  writeUrl();
}

export async function open(o = {}) {
  if (!root) shell();
  Object.assign(S, o); S.shown = 150;
  S.open = true; root.classList.remove('hidden'); document.body.classList.add('st-open');
  APP.claimDrawer?.('sites', close);
  $('.st-list', root).innerHTML = `<p class="st-none">${t('正在载入能源与矿产图层…')}</p>`;
  try { await ensure(); } catch (err) { $('.st-list', root).innerHTML = `<p class="st-none">${t('载入失败：{msg}', { msg: esc(err.message) })}</p>`; return; }
  if (!S.open) return;
  if (S.sel && !BYID.has(S.sel)) S.sel = '';
  render();
  const e = BYID.get(S.sel); if (e) fly(e);
  writeUrl();
}
function close() {
  if (!S.open) return;
  S.open = false; root?.classList.add('hidden'); document.body.classList.remove('st-open'); APP.releaseDrawer?.('sites');
  if (S.prevHL !== undefined && APP.map) { APP.map.highlight = S.prevHL; APP.map.redraw(); }
  S.prevHL = undefined; S.sel = '';
  writeUrl();
}
const writeUrl = () => APP.urlState?.schedule?.('state');

// ---------- 城市视图「资源」页：本市站点 ----------
// 占位元素 <div data-cv-sites="adcode">；行用 data-cv-ring，由城市视图自己的点击逻辑飞到地图并画圈
export async function fillCity(el, adcode) {
  if (!el) return;
  el.innerHTML = `<div class="cv-small">${t('正在载入本市能源与矿产站点…')}</div>`;
  try { await ensure(); } catch { el.innerHTML = ''; return; }
  if (!el.isConnected) return;
  const list = ALL.filter((e) => e.city === adcode);
  if (!list.length) { el.innerHTML = `<div class="cv-card2"><div class="cv-pt">${t('本市能源与矿产站点')}</div><div class="cv-small">${t('公开名录里没有落在本市的电厂、矿山或油气田点位（不代表没有）。')}</div></div>`; return; }
  const np = list.filter((e) => POWER.has(e.cat)), mw = np.reduce((s, e) => s + (e.mw || 0), 0);
  const N = 12;
  el.innerHTML = `<div class="cv-card2"><div class="cv-pt">${t('本市能源与矿产站点')} <small>${t('{n} 处', { n: list.length })}${np.length ? ' · ' + t('电厂 {n} 座，登记装机 {v}', { n: np.length, v: fmt(mw / 1000, 'GW') }) : ''}</small></div>
    <div class="cv-rlist">${list.slice(0, N).map((e) => {
      const ty = TY[e.cat], cap = capTxt(e), yr = POWER.has(e.cat) ? (e.pr.year ? t('投运 {y}', { y: e.pr.year }) + ' · ' + capVintage(e) : capVintage(e)) : e.pr.year ? t('{y} 年资料', { y: e.pr.year }) : '';
      const src = e.src.map((c) => srcOf(c)[0]).join(' / ');
      return `<button class="cv-rrow" data-cv-ring="${e.hex}" data-cv-site title="${esc(t('来源：{src}', { src }))}"><span class="cv-rmed" style="background:${ty.c}">${ty.ic}</span><span class="cv-rn"><b>${esc(nameOf(e))}</b><small>${esc(ty.l)}${commodity(e) && !POWER.has(e.cat) ? ' · ' + esc(commodity(e)) : ''}${yr ? ' · ' + esc(yr) : ''} · ${esc(src)}</small></span><span class="cv-rv">${esc(cap || '—')}</span></button>`;
    }).join('')}</div>
    <div class="cv-small">${list.length > N ? t('只列前 {n} 处（电厂按装机）。', { n: N }) : ''}${t('点一行飞到所在格。电厂装机为 GPPD 等名录登记值（约 2019–2021 年口径），不是 2025 年实况。')} <a href="#" data-cv-sites-all="${adcode}">${t('在站点目录中查看全部 ›')}</a></div></div>`;
  el.querySelector('[data-cv-sites-all]')?.addEventListener('click', (ev) => { ev.preventDefault(); open({ city: adcode, type: 'all', min: 0, q: '', sel: '' }); });
}

export function install(app) {
  APP = app; STORE = app.store;
  if (!document.querySelector('link[href="css/sites.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/sites.css'; document.head.appendChild(l); }
  app.sites = { open, close, fillCity, isOpen: () => S.open };
  const label = t('站点'), title = t('能源与矿产站点目录：电厂、煤矿、油气田、矿山，可搜索、按类型和装机筛选');
  const btn = document.createElement('button'); btn.className = 'topbtn'; btn.title = title; btn.setAttribute('aria-label', label); btn.onclick = () => (S.open ? close() : open());
  btn.innerHTML = `<span class="tb-ic" aria-hidden="true">⚡</span><span class="tb-l">${esc(label)}</span>`;
  app.councilExtras.push({ label, title, icon: '⚡', onclick: () => (S.open ? close() : open()), btn });
  app.urlExtras.push({
    serialize: () => (S.open ? `si=${[S.type, S.min || '', S.city || '', encodeURIComponent(S.q.trim().replace(/~/g, ' ')), encodeURIComponent(S.sel)].join('~').replace(/~+$/, '')}` : null),
    apply: async (s) => {
      if (s.si == null) { if (S.open) close(); return; }
      const [ty, mn, city, q, sel] = String(s.si).split('~');
      const okType = ty === 'all' || ty === 'power' || ty === 'resource' || !!TY[ty];
      await open({ type: okType ? ty : 'all', min: MINS.includes(+mn) ? +mn : 0, city: +city || 0, q: q || '', sel: sel || '' }); // parse() 已解码一次
    },
  });
}
