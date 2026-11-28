// 共享网格工具。所有数据管线都通过这里把数据落到六边形上。
// 网格: Albers 等积圆锥投影 (标准纬线 25°N/47°N, 中央经线 105°E)，
// 尖顶六边形，相邻中心距 25 km（对边距 25 km）。hex id 为 grid.json 中 hexes 数组下标。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoConicEqualArea } from 'd3-geo';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HEX_SPACING_M = 25000;               // 中心距
export const HEX_SIZE_M = HEX_SPACING_M / Math.sqrt(3); // 外接圆半径 ≈14434 m
export const HEX_AREA_KM2 = (3 * Math.sqrt(3) / 2) * (HEX_SIZE_M / 1000) ** 2; // ≈541 km²

export const projection = geoConicEqualArea()
  .parallels([25, 47]).rotate([-105, 0]).center([0, 0]).scale(6371008.8).translate([0, 0]);
// d3 的 y 轴向下；这里统一用 [x, y]（米，y 向下），只在本模块内部转换。

export function project(lon, lat) { return projection([lon, lat]); }
export function unproject(x, y) { return projection.invert([x, y]); }

// 轴坐标 (q, r) ↔ 平面坐标（尖顶）
export function axialToXY(q, r) {
  return [HEX_SIZE_M * Math.sqrt(3) * (q + r / 2), HEX_SIZE_M * 1.5 * r];
}
export function xyToAxial(x, y) {
  const qf = (Math.sqrt(3) / 3 * x - y / 3) / HEX_SIZE_M;
  const rf = (2 / 3 * y) / HEX_SIZE_M;
  // cube round
  let xc = qf, zc = rf, yc = -xc - zc;
  let rx = Math.round(xc), ry = Math.round(yc), rz = Math.round(zc);
  const dx = Math.abs(rx - xc), dy = Math.abs(ry - yc), dz = Math.abs(rz - zc);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
  return [rx, rz];
}
export const NEIGHBOR_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

let _grid = null, _index = null;
export function loadGrid() {
  if (_grid) return _grid;
  _grid = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/grid.json'), 'utf8'));
  _index = new Map();
  _grid.hexes.forEach((h, i) => _index.set(h.q + ',' + h.r, i));
  return _grid;
}
export function loadCounties() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/counties.json'), 'utf8'));
}

// 经纬度 → hex 下标（不在网格内返回 -1）
export function hexOfLonLat(lon, lat) {
  loadGrid();
  const [x, y] = project(lon, lat);
  const [q, r] = xyToAxial(x, y);
  const i = _index.get(q + ',' + r);
  return i === undefined ? -1 : i;
}
// 经纬度 → 最近的陆地 hex（海上点如港口、海上风电，向内找 3 圈）
export function landHexOfLonLat(lon, lat, maxRing = 3) {
  const g = loadGrid();
  const [x, y] = project(lon, lat);
  const [q0, r0] = xyToAxial(x, y);
  let best = -1, bestD = Infinity;
  for (let dq = -maxRing; dq <= maxRing; dq++) for (let dr = -maxRing; dr <= maxRing; dr++) {
    if (Math.abs(dq + dr) > maxRing) continue;
    const i = _index.get((q0 + dq) + ',' + (r0 + dr));
    if (i === undefined || !g.hexes[i].land) continue;
    const [hx, hy] = axialToXY(q0 + dq, r0 + dr);
    const d = (hx - x) ** 2 + (hy - y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}
// ---- 点 → 县（DataV 县界多边形，首次调用时懒加载 raw/boundaries）与点 → 落格 ----
// 背景：hex 的 county/city/prov 是"格内面积最大的县"。边界附近的点用 hexOfLonLat 直接落格，
// 常落进邻县/邻省主导的格（如岳阳楼→湖北监利格、四平市中心→辽宁昌图格），按 hex 汇总或显示归属时错位。
// 各点要素管线统一用 countyOfLonLat 判县、snapHexToCounty 落格。
let _polys = null, _hexCounties = null;
function loadCountyPolys() {
  if (_polys) return;
  const g = loadGrid(), C = loadCounties();
  _hexCounties = Array.from({ length: g.hexes.length }, () => []);
  for (const [ad, u] of Object.entries(C.byAdcode)) for (const { hex } of u.hexes) _hexCounties[hex].push(ad);
  _polys = new Map();
  const add = (ft) => {
    const a = String(ft.properties.adcode);
    if (!C.byAdcode[a] || _polys.has(a) || !ft.geometry) return;
    const rings = [];
    const gm = ft.geometry;
    const ps = gm.type === 'Polygon' ? [gm.coordinates] : gm.coordinates;
    let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
    for (const p of ps) for (const ring of p) { rings.push(ring); for (const [x, y] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    _polys.set(a, { bbox: [x0, y0, x1, y1], rings });
  };
  const dir = path.join(ROOT, 'raw/boundaries');
  for (const f of fs.readdirSync(dir)) if (f !== '100000_full.json') JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).features.forEach(add);
  JSON.parse(fs.readFileSync(path.join(dir, '100000_full.json'), 'utf8')).features.forEach(add); // 台湾省整体
}
export function inCountyPoly(ad, lon, lat) {
  loadCountyPolys();
  const p = _polys.get(String(ad)); if (!p) return false;
  const [x0, y0, x1, y1] = p.bbox; if (lon < x0 || lon > x1 || lat < y0 || lat > y1) return false;
  let inside = false;
  for (const ring of p.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// 点 → 县 adcode（字符串）。严格在县界内返回该县；否则 loose 时取最近陆地格（1 圈内）的主县；再否则 null
export function countyOfLonLat(lon, lat, hex = hexOfLonLat(lon, lat), loose = true) {
  loadCountyPolys();
  const g = loadGrid();
  if (hex >= 0) {
    const cands = _hexCounties[hex];
    if (cands.length === 1 && g.hexes[hex].land >= 0.999) return cands[0];
    for (const a of cands) if (inCountyPoly(a, lon, lat)) return a;
    for (const j of neighbors(hex)) for (const a of _hexCounties[j]) if (inCountyPoly(a, lon, lat)) return a;
  }
  if (!loose) return null;
  const lh = landHexOfLonLat(lon, lat, 1);
  return lh >= 0 ? String(g.hexes[lh].county) : null;
}
// 点 → 落格：优先选该点所属县（ad）自己主导的格，避免被吸到邻县/邻省主导的格里。
// 顺序：原格(若格主县=ad) → 县 hexes 列表中格主县=ad 的最近格 → 原格周边两圈 + 县格列表里同地级市的最近陆地格
//       → 县格列表中同省最近格 → 县格列表中最近格 → 原格
export function snapHexToCounty(lon, lat, ad, hex0) {
  const g = loadGrid(), C = loadCounties();
  const u = ad && C.byAdcode[ad];
  if (!u || !u.hexes || !u.hexes.length) return hex0;
  if (hex0 >= 0 && String(g.hexes[hex0].county) === String(ad)) return hex0;
  const [x, y] = project(lon, lat);
  const d2 = (j) => { const [hx, hy] = project(g.hexes[j].lon, g.hexes[j].lat); return (hx - x) ** 2 + (hy - y) ** 2; };
  const near = (arr) => arr.reduce((b, j) => (b < 0 || d2(j) < d2(b) ? j : b), -1);
  const hs = u.hexes.map((h) => h.hex);
  let j = near(hs.filter((h) => String(g.hexes[h].county) === String(ad)));
  // 本县主导格只在 30 km 内才采用（带海岛的县，如北海海城区→涠洲岛格，不要跳过去）；否则原格已在本市时留在原格
  if (j >= 0 && d2(j) <= 30000 ** 2) return j;
  if (hex0 >= 0 && g.hexes[hex0].land > 0 && String(g.hexes[hex0].city) === String(u.city)) return hex0;
  if (j >= 0) return j;
  // 小市辖区常没有自己主导的格 → 在县格列表 + 周边两圈里找同地级市的最近格
  const ring = new Set(hs);
  if (hex0 >= 0) for (const a of neighbors(hex0)) { ring.add(a); for (const b of neighbors(a)) ring.add(b); }
  j = near([...ring].filter((h) => g.hexes[h].land > 0 && String(g.hexes[h].city) === String(u.city))); if (j >= 0) return j;
  j = near(hs.filter((h) => String(g.hexes[h].prov) === String(u.prov))); if (j >= 0) return j;
  j = near(hs); return j >= 0 ? j : hex0;
}
// 便捷：点 → {hex, county}。原格（海上点退回最近陆地格）+ 县界判县 + 按县吸附
export function placeLonLat(lon, lat) {
  const h = hexOfLonLat(lon, lat);
  let hex0 = h;
  if (hex0 < 0 || !loadGrid().hexes[hex0].land) { const l = landHexOfLonLat(lon, lat); if (l >= 0) hex0 = l; }
  const county = countyOfLonLat(lon, lat, h >= 0 ? h : hex0);
  return { hex: snapHexToCounty(lon, lat, county, hex0), county };
}
export function neighbors(i) {
  const g = loadGrid();
  const h = g.hexes[i];
  const out = [];
  for (const [dq, dr] of NEIGHBOR_DIRS) {
    const j = _index.get((h.q + dq) + ',' + (h.r + dr));
    if (j !== undefined) out.push(j);
  }
  return out;
}

// 县级单位 → 它覆盖的 hex 列表 [{hex, w}]，w 为面积份额（和为 1）。
export function countyHexWeights(adcode) {
  const c = loadCounties();
  const u = c.byAdcode[adcode];
  if (!u) return [];
  return u.hexes;
}

// 把县级数值按面积（或给定权重 layer）摊到 hex 上。values: {adcode: number}
// weightsByHex: 可选 Float64Array（如人口）用于按人口而不是面积摊分。
export function allocateCountyValues(values, weightsByHex = null) {
  const g = loadGrid();
  const out = new Float64Array(g.hexes.length);
  for (const [ad, v] of Object.entries(values)) {
    if (v == null || Number.isNaN(v)) continue;
    const hw = countyHexWeights(ad);
    if (!hw.length) continue;
    let tot = 0;
    const ws = hw.map(({ hex, w }) => { const x = weightsByHex ? weightsByHex[hex] * w : w; tot += x; return x; });
    if (tot <= 0) { hw.forEach(({ hex, w }) => { out[hex] += v * w; }); continue; }
    hw.forEach(({ hex }, k) => { out[hex] += v * ws[k] / tot; });
  }
  return out;
}

// 写出一个图层文件 data/layers/<name>.json
// 约定格式见 SCHEMA.md
export function writeLayer(name, obj) {
  const file = path.join(ROOT, 'data/layers', name + '.json');
  fs.writeFileSync(file, JSON.stringify(obj));
  return file;
}
// 数值数组压缩：保留 sig 位有效数字
export function roundArr(arr, digits = 3) {
  return Array.from(arr, (v) => (v == null || Number.isNaN(v) ? null : +Number(v).toPrecision(digits)));
}
