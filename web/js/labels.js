// 随缩放显示的地名：全国看省名（banners 模块画）→ 放大后补上地级市名 → 再放大逐步显示全部区县名。
//
// - 每帧只处理视口内的地名，按优先级（地级市按人口，区县按面积）依次放置，屏幕空间网格做碰撞检测：
//   先放入城市旗标（banners.boxes()）、叠加层已排好的标签（奇观、高校、港口等，overlays 导出）和省名的占位，
//   地名与它们以及彼此都不重叠；放不下的就不画。
// - 文字栅格化成小精灵缓存（按文字、字号、设备像素比），每帧只做 drawImage，不反复 fillText。
// - 「图层」里的「地名（随缩放）」开关控制（默认打开，URL layers= 一并记录）。
import { pn, LANG } from './i18n.js';
let APP, STORE, MAP, project;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const SERIF = '"Noto Serif SC",Georgia,"Palatino Linotype","Songti SC","SimSun",serif';
const SANS = '"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif';

// 地级市显示名（与城市旗标同一规则）
export function shortCity(n) {
  let s = n.replace(/特别行政区$/, '');
  if (s.length > 2) s = s.replace(/(市|地区|盟)$/, '');
  if (s.length > 4) s = s.replace(/(蒙古族|藏族|回族|彝族|苗族|侗族|土家族|布依族|哈尼族|傣族|景颇族|傈僳族|白族|壮族|朝鲜族|哈萨克|柯尔克孜|羌族)+.*自治州$/, '');
  return s;
}
// 当前语言的地级市显示名：中文 / 繁体 / 汉字译名仍按上面的规则去掉「市」等后缀；拉丁、西里尔、韩文译名原样
export function cityLabel(n) {
  if (LANG === 'zh-Hant') return pn(shortCity(n)); // 繁体：先按简体规则缩短再转换
  const p = pn(n);
  return p === n || /\p{Script=Han}/u.test(p) ? shortCity(p) : p;
}
// 文字宽度估算（px）：汉字 / 假名 / 韩文约 1 个字号，拉丁 / 西里尔等约 0.6 个字号
export function textEm(s) {
  let w = 0; for (const ch of String(s)) w += /[⺀-鿿가-힯豈-﫿＀-￯]/.test(ch) ? 1 : 0.6;
  return w;
}

// 缩放门槛（Rpx = 六边形外接半径，CSS 像素；全国视图约 3）
export const LEVELS = { city: 4, county: 9, countyAll: 18 };

const SPR = new Map(); // key → {cv, w, h}
function sprite(text, size, kind, dpr) {
  const key = kind + '|' + size + '|' + dpr + '|' + text;
  let s = SPR.get(key);
  if (s) { SPR.delete(key); SPR.set(key, s); return s; }
  const font = kind === 'city' ? `700 ${size}px ${SERIF}` : `500 ${size}px ${SANS}`;
  const m = sprite.ctx || (sprite.ctx = document.createElement('canvas').getContext('2d'));
  m.font = font;
  const halo = kind === 'city' ? 3.2 : 2.6;
  const w = Math.ceil(m.measureText(text).width + halo * 2 + 2), h = Math.ceil(size * 1.3 + halo * 2);
  const cv = document.createElement('canvas'); cv.width = Math.ceil(w * dpr); cv.height = Math.ceil(h * dpr);
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = halo; g.strokeStyle = kind === 'city' ? 'rgba(18,12,4,0.9)' : 'rgba(14,18,22,0.82)'; g.strokeText(text, w / 2, h / 2 + 0.5);
  g.fillStyle = kind === 'city' ? '#f6e7bd' : '#e6e1d3'; g.fillText(text, w / 2, h / 2 + 0.5);
  s = { cv, w, h };
  SPR.set(key, s);
  if (SPR.size > 5000) for (const k of SPR.keys()) { SPR.delete(k); if (SPR.size <= 4000) break; }
  return s;
}

// 屏幕空间网格碰撞
function makeGrid(cell) {
  const grid = new Map();
  const cells = (b, f) => { const x0 = Math.floor(b[0] / cell), x1 = Math.floor(b[2] / cell), y0 = Math.floor(b[1] / cell), y1 = Math.floor(b[3] / cell); for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) if (f(gx * 4096 + gy) === true) return true; return false; };
  return {
    hit: (b) => cells(b, (k) => { const a = grid.get(k); if (a) for (const o of a) if (!(b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3])) return true; return false; }),
    add: (b) => { cells(b, (k) => { let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(b); }); },
  };
}

let ITEMS = [];
let lastPlaced = [];
function build() {
  const out = [];
  // 地级市（含直辖市、港澳、省直辖县级单位）：位置 = 城市驻地（civ.cities 的经纬度），优先级按人口
  for (const c of STORE.layers.civ?.cities || []) {
    if (c.kind === 'province' || c.lon == null) continue;
    const [x, y] = project(c.lon, c.lat);
    out.push({ kind: 'city', ad: c.adcode, text: cityLabel(c.name), full: c.name, x, y, pri: 1e12 + (c.pop?.value || 0), hex: c.hex ?? -1 });
  }
  // 区县：位置 = 县表经纬度；优先级按面积（大县先放，标签铺得更均匀）
  const cityAds = new Set(out.map((o) => o.ad));
  for (const c of STORE.counties) {
    if (c.lon == null || cityAds.has(c.adcode)) continue; // 省直辖县已作为「市」画过
    const [x, y] = project(c.lon, c.lat);
    const hexes = STORE.hexesOfCounty.get(c.adcode);
    out.push({ kind: 'county', ad: c.adcode, text: pn(c.name), x, y, pri: c.areaKm2 || 0, hex: hexes?.[0] ?? -1 });
  }
  out.sort((a, b) => b.pri - a.pri);
  ITEMS = out;
}

// 视图、旗标、叠加层标签都没变时（悬停等每帧重画）直接复用上次的布局，只重新贴精灵
let lastSig = '', lastDraws = [], lastHl = null;
function draw(ctx, map) {
  if (!APP.mapLayers?.get?.('placeNames')) { lastPlaced = []; lastSig = ''; return; }
  const R = map.s * map.k;
  if (R < LEVELS.city) { lastPlaced = []; lastSig = ''; return; }
  const W = map.W, H = map.H, k = map.k, ox = map.ox, oy = map.oy, dpr = map.dpr || 1;
  const bb = APP.banners?.boxes?.() || [];
  const C = map._cache, ob = APP.overlayLabels?.();
  const hl0 = map.highlight;
  const sig = [k, ox, oy, W, H, dpr, hl0?.size || 0, APP.state?.cityView ?? '', ob?.k, ob?.ox, ob?.oy, ob?.boxes.length, bb.map((b) => (b.x0 | 0) + ',' + (b.y0 | 0) + ',' + (b.x1 | 0)).join(';')].join('|');
  if (sig === lastSig && hl0 === lastHl) { paint(ctx, lastDraws); return; }
  lastSig = sig; lastHl = hl0; lastPlaced = [];
  const draws = [];
  const G = makeGrid(56);
  // 1) 已有的占位：城市旗标（每帧布局，屏幕坐标）
  for (const b of bb) G.add([b.x0 - 2, b.y0 - 2, b.x1 + 2, b.y1 + 2]);
  // 2) 叠加层（离屏缓存里）已排好的标签与点要素：缓存坐标 → 世界 → 屏幕
  if (C && ob && ob.k) {
    const f = k / ob.k, dx = (ob.ox - ox) * k, dy = (ob.oy - oy) * k;
    for (const b of ob.boxes) G.add([b[0] * f + dx, b[1] * f + dy, b[2] * f + dx, b[3] * f + dy]);
  }
  // 3) 省名（淡出前）：世界坐标的有向框 → 屏幕外接框
  for (const h of APP.banners?._provHits?.() || []) {
    if (h.a < 0.15) continue;
    const sx = (h.wx - ox) * k, sy = (h.wy - oy) * k, hw = (Math.abs(h.ux) * h.hl + Math.abs(h.uy) * h.hh) * k, hh = (Math.abs(h.uy) * h.hl + Math.abs(h.ux) * h.hh) * k;
    G.add([sx - hw, sy - hh, sx + hw, sy + hh]);
  }
  const hl = map.highlight, dim = hl && hl.size ? hl : null;
  const cvOpen = APP.state?.cityView != null;
  const showCounty = R >= LEVELS.county;
  const citySize = R < 8 ? 12 : R < 20 ? 13 : 14;
  const countySize = R < 14 ? 10.5 : R < 30 ? 11.5 : 12.5;
  // 区县在 county ~ countyAll 之间按面积门槛渐进加入（先大县），之后全部参与碰撞放置
  const areaFloor = R >= LEVELS.countyAll ? 0 : 3000 * (LEVELS.countyAll - R) ** 1.6 / (LEVELS.countyAll - LEVELS.county) ** 1.6;
  const pad = 40;
  let n = 0;
  for (const it of ITEMS) {
    if (it.kind === 'county' && (!showCounty || it.pri < areaFloor)) continue;
    const sx = (it.x - ox) * k, sy = (it.y - oy) * k;
    if (sx < -pad || sy < -pad || sx > W + pad || sy > H + pad) continue;
    const isCity = it.kind === 'city';
    // 先按字数估算文字框做碰撞（汉字约 1 个字号宽，拉丁等约 0.6），放得下才栅格化精灵
    const size = isCity ? citySize : countySize, halo = isCity ? 3.2 : 2.6;
    const ew = (it.em ??= textEm(it.text)) * size + halo * 2 + 2, eh = Math.ceil(size * 1.3 + halo * 2);
    // 地级市：驻地小菱形 + 名字在上方；区县：名字居中在驻地
    const ty = isCity ? sy - eh / 2 - 2 : sy;
    const b = [sx - ew / 2 + 2, ty - eh / 2 + 3, sx + ew / 2 - 2, ty + eh / 2 - 3];
    if (b[2] < 0 || b[0] > W || b[3] < 0 || b[1] > H) continue;
    if (G.hit(b)) continue;
    G.add(b);
    const s = sprite(it.text, size, it.kind, dpr);
    const a = (dim && it.hex >= 0 && !dim.has(it.hex) ? 0.3 : 1) * (cvOpen ? 0.6 : 1);
    draws.push([s, sx, sy, ty, a, isCity]);
    lastPlaced.push({ kind: it.kind, ad: it.ad, text: it.text, b });
    if (++n > 900) break;
  }
  lastDraws = draws;
  paint(ctx, draws);
}
function paint(ctx, draws) {
  for (const [s, sx, sy, ty, a, isCity] of draws) {
    ctx.globalAlpha = a;
    if (isCity) {
      ctx.beginPath(); ctx.moveTo(sx, sy - 3); ctx.lineTo(sx + 3, sy); ctx.lineTo(sx, sy + 3); ctx.lineTo(sx - 3, sy); ctx.closePath();
      ctx.fillStyle = '#f6e7bd'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(18,12,4,0.9)'; ctx.stroke();
    }
    ctx.drawImage(s.cv, sx - s.w / 2, ty - s.h / 2, s.w, s.h);
  }
  ctx.globalAlpha = 1;
}

export async function install(app) {
  APP = app; STORE = app.store; MAP = app.map;
  ({ project } = await import('./proj.js'));
  if (!STORE.layers.civ && STORE.has('civ')) await STORE.layer('civ');
  build();
  MAP.staticOverlays.push({ mod: 'labels', draw });
  // 字体到位后清掉精灵重画
  if (document.fonts?.ready) document.fonts.ready.then(() => { SPR.clear(); lastSig = ''; MAP.requestFrame(); });
  app.placeLabels = {
    placed: () => lastPlaced.slice(), // 当前帧画出的地名 [{kind, ad, text, b:[x0,y0,x1,y1]}]（自测与调试用）
    levels: LEVELS, count: () => ITEMS.length,
  };
}
