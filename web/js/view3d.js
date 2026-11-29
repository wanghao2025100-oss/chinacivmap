// 3D 视角：把 25 km 六边形网格按海拔挤出成柱体，城市格按 GDP 与人口叠加楼群；可随时切回 2D。
//
// 数据（全部是现有图层，不新增数据）：
//   柱高  = terrain.hex.elevMean（格内平均海拔，米）× EXAG 竖向夸张；海洋格为薄片
//   楼群  = economy.hex.gdp（亿元，2025）与 population.hex.pop（人）：score = 0.6·√(GDP/全国最大格) + 0.4·√(人口/全国最大格)
//           只给 GDP ≥ 150 亿元、或 tiles 城镇图章等级 ≥ 3 的格画楼（且 score ≥ 0.08）；楼数 1–9 栋，最高楼 ∝ score
//   配色  = 与 2D 同一套：地形视角用 tiles.groundColor；数据视角先去饱和再叠视角色（同 tiles.js 的 drawBase）；资源视角压暗后叠色
// 合规：国界、省界画在柱顶；断续线、南海诸岛岛礁、钓鱼岛及附属岛屿按真实位置画出并标注；右下角「南海诸岛」附图在 3D 下常显；
//       页角声明不变。
//
// 渲染：three.js（web/js/three.js，r160 单文件 ES 模块，MIT；web/js/orbit.js 为其 OrbitControls，import 改成相对路径），
//       首次切到 3D 时才下载。地形 1 个 InstancedMesh（约 2 万格，一次绘制），楼群 1 个 InstancedMesh；
//       只在镜头变化时重画（无常驻动画循环），手机像素比上限 1.5。
// 操作：拖动平移 · 右键 / Ctrl+拖动旋转 · 滚轮缩放；触屏单指平移、双指缩放旋转；键盘 ←→ 旋转、↑↓ 俯仰、+ − 缩放、0 回到全国。
// 地址：#…&3d=<方位角°>,<俯角°>,<距离 km>,<目标 x km>,<目标 y km>（世界坐标同 at=，Albers km）
//
// 本模块给 app 增加：
//   app.view3d = { active, toggle(on?), enable(cam?), disable(), stats }
// 会读取：app.tiles（groundColor / isWater / urbanLevel）、app.store、app.state.lensRes、app.southsea（附图）。
import { t, pn } from './i18n.js';

const EXAG = 15;          // 海拔竖向夸张倍数（1 km 海拔 → 15 km 柱高；格宽 25 km）
const LAND_BASE = 1.2;    // 陆地柱最低高度（km），海平面附近也能和海面分开
const SEA_H = 0.25;       // 海洋格厚度（km）
const FOV = 40;
const DEFAULT_POLAR = 52, DEFAULT_AZ = 0;
const MOBILE = () => innerWidth <= 720;
const MAXD = 20000;     // 竖屏手机全国视图需要较远的镜头（横向视场窄）

let APP = null, T = null, Orbit = null;
let st = null;            // 3D 场景状态（首次启用时建立）
let active = false, loading = null;
let btnSync = () => {};
const stats = { fps: 0, frames: 0, lastMs: 0, instances: 0, towers: 0, pixelRatio: 0 };

// ---------- 颜色 ----------
const cvx = document.createElement('canvas').getContext('2d');
const colCache = new Map();
function rgbOf(c) {
  if (!c) return null;
  let v = colCache.get(c); if (v !== undefined) return v;
  let s = String(c).trim(), m;
  if ((m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s))) v = [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16), m[2] ? parseInt(m[2], 16) / 255 : 1];
  else if ((m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s))) v = [parseInt(m[1] + m[1], 16), parseInt(m[2] + m[2], 16), parseInt(m[3] + m[3], 16), 1];
  else if ((m = /^rgba?\(([^)]+)\)$/i.exec(s))) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); v = [p[0], p[1], p[2], p[3] ?? 1]; }
  else { cvx.fillStyle = '#000'; cvx.fillStyle = s; const n = cvx.fillStyle; v = n !== s ? rgbOf(n) : null; }
  colCache.set(c, v); return v;
}
const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
const desat = (a, f) => { const l = 0.3 * a[0] + 0.59 * a[1] + 0.11 * a[2]; return mix(a, [l, l, l], f); };

// 与 tiles.js drawBase 的视角着色一致
function hexColor(i) {
  const tiles = APP.tiles, g = APP.store.grid, map = APP.map;
  const res = APP.state.lensRes || APP.state.lensShownRes;
  const mode = res ? res.tiles || { mode: 'tint' } : { mode: 'full' };
  let base = rgbOf(tiles?.groundColor(i)) || rgbOf(map.fill[i]) || [30, 60, 90, 1];
  const china = g.county[i] >= 0, water = tiles?.isWater?.(i);
  if (!china || water || mode.mode === 'full') return base;
  if (mode.mode === 'dim') {
    let c = mix(base, [8, 14, 22], mode.dim ?? 0.5);
    const tc = mode.tint ? rgbOf(mode.tint(i)) : null;
    if (tc) c = mix(c, tc, (mode.alpha ?? 0.6) * tc[3]);
    return c;
  }
  const f = rgbOf(map.fill[i]);
  if (!f) return base;
  return mix(desat(base, 0.9), f, (mode.alpha ?? 0.8) * f[3]);
}

// ---------- 小工具 ----------
function hashInt(i) { let x = (i + 0x9e3779b9) >>> 0; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return (x ^ (x >>> 16)) >>> 0; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let q = a; q = Math.imul(q ^ (q >>> 15), q | 1); q ^= q + Math.imul(q ^ (q >>> 7), q | 61); return ((q ^ (q >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const DEG = Math.PI / 180;

// ---------- 场景 ----------
async function build() {
  [T, Orbit] = await Promise.all([import('./three.js'), import('./orbit.js').then((m) => m.OrbitControls)]);
  const store = APP.store, map = APP.map, g = store.grid, N = g.count;
  const [terrain, econ, pop] = await Promise.all([store.layer('terrain'), store.layer('economy').catch(() => null), store.layer('population').catch(() => null)]);
  const elev = terrain?.hex?.elevMean || [];
  const stage = document.getElementById('stage');

  // 世界坐标：km，原点在中国陆地外接矩形中心；x 向东，z 向南（与 2D 的 y 同向），y 向上
  const [bx0, by0, bx1, by1] = map.bounds;
  const OX = (bx0 + bx1) / 2000, OZ = (by0 + by1) / 2000;
  const wx = (mx) => mx / 1000 - OX, wz = (my) => my / 1000 - OZ;
  const R = map.s / 1000; // 六边形外接半径 km

  // 渲染器
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: !MOBILE(), powerPreference: 'high-performance' }); }
  catch (e) { throw new Error('webgl'); }
  const cv = renderer.domElement; cv.id = 'map3d'; cv.style.display = ''; // three 会写行内 display:block，盖掉样式表里的开关
  cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', t('3D 地形：柱高为平均海拔，城市楼群高度按 GDP 与人口。拖动平移、右键拖动旋转、滚轮缩放；方向键旋转与俯仰。'));
  cv.tabIndex = 0;
  stage.insertBefore(cv, document.getElementById('sr-live'));
  renderer.setClearColor(0x0b1724, 1);
  const scene = new T.Scene();
  scene.fog = new T.Fog(0x0b1724, 6000, 14000); // near / far 随镜头距离调（frame）
  const camera = new T.PerspectiveCamera(FOV, 1, 5, 90000);

  // 光照：西北方向主光（同 2D 地块的坡向阴影）+ 半球环境光
  scene.add(new T.HemisphereLight(0xfff4de, 0x1a2633, 1.9));
  const sun = new T.DirectionalLight(0xfff1d6, 2.4); sun.position.set(-0.6, 1, -0.45).multiplyScalar(1000); scene.add(sun);

  // 海面底板（网格以外的海域，断续线南段就在这里）
  const seaPlane = new T.Mesh(new T.PlaneGeometry(120000, 120000), new T.MeshBasicMaterial({ color: 0x0e2a45 }));
  seaPlane.rotation.x = -Math.PI / 2; seaPlane.position.y = -0.05; scene.add(seaPlane);

  // ---- 地形柱：一个 InstancedMesh ----
  // CylinderGeometry 6 段：第一个顶点在 +z，正好是尖顶六边形；转成非索引几何，侧面法线不插值（棱角分明）
  let hexGeo = new T.CylinderGeometry(R * 1.001, R * 1.001, 1, 6, 1, false).toNonIndexed();
  { // 去掉底面（柱体立在海面底板上，底面永远看不见）：三角形少 1/4
    const p = hexGeo.attributes.position.array, keep = [];
    for (let k = 0; k < p.length; k += 9) if (!(p[k + 1] < -0.49 && p[k + 4] < -0.49 && p[k + 7] < -0.49)) keep.push(...p.subarray(k, k + 9));
    hexGeo = new T.BufferGeometry(); hexGeo.setAttribute('position', new T.Float32BufferAttribute(keep, 3));
  }
  hexGeo.translate(0, 0.5, 0); hexGeo.computeVertexNormals();
  const terrMat = new T.MeshLambertMaterial({ color: 0xffffff });
  const terr = new T.InstancedMesh(hexGeo, terrMat, N);
  const H = new Float32Array(N); // 每格柱顶高度 km
  const m4 = new T.Matrix4(), q0 = new T.Quaternion(), v3 = new T.Vector3(), s3 = new T.Vector3();
  for (let i = 0; i < N; i++) {
    const e = elev[i], sea = !(g.land[i] > 0) || e == null;
    const h = sea ? SEA_H : LAND_BASE + Math.max(0, e) / 1000 * EXAG;
    H[i] = h;
    m4.compose(v3.set(wx(map.cx[i]), 0, wz(map.cy[i])), q0, s3.set(1, h, 1));
    terr.setMatrixAt(i, m4);
  }
  terr.instanceMatrix.needsUpdate = true;
  terr.setColorAt(0, new T.Color()); // 先建颜色缓冲
  terr.computeBoundingSphere();
  scene.add(terr);
  stats.instances = N;

  // ---- 楼群 ----
  const gdp = econ?.hex?.gdp || [], ppl = pop?.hex?.pop || [];
  let gmax = 0, pmax = 0;
  for (let i = 0; i < N; i++) { if (g.county[i] < 0) continue; if (gdp[i] > gmax) gmax = gdp[i]; if (ppl[i] > pmax) pmax = ppl[i]; }
  const blds = []; // [x, z, w, base, h, tone, hex]
  const towerTop = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (g.county[i] < 0 || !(gmax > 0)) continue;
    const gv = gdp[i] || 0, pv = ppl[i] || 0, ul = APP.tiles?.urbanLevel?.(i) || 0;
    if (gv < 150 && ul < 3) continue;
    const score = 0.6 * Math.sqrt(gv / gmax) + 0.4 * Math.sqrt(pmax > 0 ? pv / pmax : 0);
    if (score < 0.08) continue;
    const n = clamp(Math.round(1 + score * 10), 1, 9);
    const hmax = 3 + score * 95; // km（与海拔同一套夸张后的单位）
    const r = rng(hashInt(i)), cx = wx(map.cx[i]), cz = wz(map.cy[i]);
    for (let b = 0; b < n; b++) {
      // 中心最高：第 0 栋在中心附近，其余绕圈
      const ang = r() * Math.PI * 2, rad = b === 0 ? r() * 0.12 * R : (0.28 + r() * 0.36) * R;
      const w = R * (b === 0 ? 0.3 : 0.17 + r() * 0.12);
      const h = b === 0 ? hmax : hmax * (0.25 + r() * 0.55);
      blds.push([cx + Math.cos(ang) * rad, cz + Math.sin(ang) * rad, w, H[i], h, Math.min(1, score * 1.6) * (0.75 + r() * 0.25), i]);
      if (H[i] + h > towerTop[i]) towerTop[i] = H[i] + h;
    }
  }
  let towers = null;
  if (blds.length) {
    const boxGeo = new T.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
    towers = new T.InstancedMesh(boxGeo, new T.MeshLambertMaterial({ color: 0xffffff, emissive: 0x2a2410 }), blds.length);
    const c = new T.Color(), glass = [176, 196, 214], gold = [244, 214, 140];
    blds.forEach(([x, z, w, y, h, tone], k) => {
      m4.compose(v3.set(x, y, z), q0, s3.set(w, h, w)); towers.setMatrixAt(k, m4);
      const rgb = mix(glass, gold, tone); c.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, T.SRGBColorSpace); towers.setColorAt(k, c);
    });
    towers.instanceMatrix.needsUpdate = true; towers.instanceColor.needsUpdate = true; towers.computeBoundingSphere();
    scene.add(towers);
  }
  stats.towers = blds.length;

  // ---- 国界 / 省界（柱顶边线） ----
  const CX = [0, 1, 2, 3, 4, 5].map((k) => Math.sin(k * Math.PI / 3) * R), CZ = [0, 1, 2, 3, 4, 5].map((k) => Math.cos(k * Math.PI / 3) * R);
  // 六边形邻居方向 d（map.nb，DIRS 顺序）→ 共享边在 CylinderGeometry 顶点序（从 +z 起逆时针看 x=sin）里的两个角
  // 用几何关系现算：取离邻居中心最近的两个角
  const provOf = (i) => (i < 0 || g.county[i] < 0 ? -1 : store.counties[g.county[i]].prov);
  const nat = [], prv = [];
  for (let i = 0; i < N; i++) {
    const pi = provOf(i);
    for (let d = 0; d < 6; d++) {
      const j = map.nb[i * 6 + d];
      if (j >= 0 && j < i) continue; // 每条边只画一次
      const pj = provOf(j);
      if (pi < 0 && pj < 0) continue;
      const isNat = (pi < 0) !== (pj < 0);
      if (!isNat && pi === pj) continue;
      const ix = wx(map.cx[i]), iz = wz(map.cy[i]);
      const dx = j >= 0 ? wx(map.cx[j]) - ix : 0, dz = j >= 0 ? wz(map.cy[j]) - iz : 0;
      let ea = -1, eb = -1;
      if (j >= 0) {
        const ds = CX.map((x, k) => (x - dx / 2) ** 2 + (CZ[k] - dz / 2) ** 2);
        const ord = [0, 1, 2, 3, 4, 5].sort((a, b) => ds[a] - ds[b]); ea = ord[0]; eb = ord[1];
      } else continue; // 网格最外圈：外面没有格（不会是中国格）
      const y = Math.max(H[i], H[j]) + 0.15;
      const arr = isNat ? nat : prv;
      arr.push(ix + CX[ea], y, iz + CZ[ea], ix + CX[eb], y, iz + CZ[eb]);
    }
  }
  const lineMesh = (arr, color, opacity) => {
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(arr, 3));
    const m = new T.LineSegments(geo, new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: true }));
    scene.add(m); return m;
  };
  lineMesh(prv, 0xffecbe, 0.55);
  lineMesh(nat, 0xffe8a0, 1);
  // 国界加一道发光带：竖直窄墙（线宽在 WebGL 里固定 1 px，靠这道墙在远景下也看得清）
  {
    const pos = [];
    for (let k = 0; k < nat.length; k += 6) {
      const [ax, ay, az, bx, by, bz] = nat.slice(k, k + 6);
      pos.push(ax, ay - 0.1, az, bx, by - 0.1, bz, bx, by + 1.6, bz, ax, ay - 0.1, az, bx, by + 1.6, bz, ax, ay + 1.6, az);
    }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    scene.add(new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0xffd066, transparent: true, opacity: 0.45, side: T.DoubleSide, depthWrite: false })));
  }

  // ---- 断续线、岛礁（南海诸岛、钓鱼岛及附属岛屿） ----
  const labels = []; // {el, pos: Vector3, pri}
  const ss = store.has('southsea') ? await store.layer('southsea').catch(() => null) : null;
  if (ss) {
    const U = ss.unit || 100;
    const dashGeo = new T.BoxGeometry(1, 1, 1); dashGeo.translate(0, 0.5, 0);
    const dashMat = new T.MeshBasicMaterial({ color: 0xd2352b });
    const dm = new T.InstancedMesh(dashGeo, dashMat, ss.dashes.length);
    ss.dashes.forEach((r, k) => {
      let a = 0, b = 0, best = -1;
      for (let p = 0; p < r.length; p += 2) for (let q = p + 2; q < r.length; q += 2) { const d = (r[p] - r[q]) ** 2 + (r[p + 1] - r[q + 1]) ** 2; if (d > best) { best = d; a = p; b = q; } }
      const ax = wx(r[a] * U), az = wz(r[a + 1] * U), bx = wx(r[b] * U), bz = wz(r[b + 1] * U);
      const len = Math.hypot(bx - ax, bz - az);
      const qy = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -Math.atan2(bz - az, bx - ax));
      m4.compose(v3.set((ax + bx) / 2, 0.3, (az + bz) / 2), qy, s3.set(len, 0.8, 7)); dm.setMatrixAt(k, m4);
    });
    dm.instanceMatrix.needsUpdate = true; dm.computeBoundingSphere(); scene.add(dm);
    const isl = new T.InstancedMesh(new T.CylinderGeometry(2.6, 2.6, 1, 10).translate(0, 0.5, 0), new T.MeshLambertMaterial({ color: 0xf0dc9a, emissive: 0x403010 }), ss.islands.length);
    ss.islands.forEach((r, k) => {
      let x = 0, z = 0; const n = r.length / 2; for (let p = 0; p < r.length; p += 2) { x += r[p]; z += r[p + 1]; }
      m4.compose(v3.set(wx(x / n * U), 0, wz(z / n * U)), q0, s3.set(1, 1.2, 1)); isl.setMatrixAt(k, m4);
    });
    isl.instanceMatrix.needsUpdate = true; isl.computeBoundingSphere(); scene.add(isl);
    for (const lb of ss.labels) labels.push({ text: t(lb.name), pos: new T.Vector3(wx(lb.x * U), 3, wz(lb.y * U)), cls: 'l3-sea', pri: lb.name === '钓鱼岛' ? 5 : 3 });
  }

  // ---- 城市标注：各城市 GDP 最高的格，按城市 GDP 合计取前若干个 ----
  {
    const byCity = new Map();
    for (let i = 0; i < N; i++) {
      if (g.county[i] < 0 || !(gdp[i] > 0)) continue;
      const ad = store.counties[g.county[i]].city;
      let c = byCity.get(ad); if (!c) byCity.set(ad, (c = { sum: 0, best: -1, bv: -1 }));
      c.sum += gdp[i]; if (gdp[i] > c.bv) { c.bv = gdp[i]; c.best = i; }
    }
    const top = [...byCity.entries()].sort((a, b) => b[1].sum - a[1].sum).slice(0, 30);
    top.forEach(([ad, c], k) => {
      const i = c.best; const nm = pn(store.cityName(ad) || '');
      if (!nm) return;
      labels.push({ text: nm, pos: new T.Vector3(wx(map.cx[i]), Math.max(H[i], towerTop[i]) + 2, wz(map.cy[i])), cls: 'l3-city', pri: k < 3 ? 4 : k < 12 ? 2 : 1, rank: k });
    });
  }
  const labelBox = document.createElement('div'); labelBox.id = 'v3d-labels'; labelBox.setAttribute('aria-hidden', 'true');
  stage.insertBefore(labelBox, document.getElementById('sr-live'));
  for (const L of labels) { L.el = document.createElement('span'); L.el.className = 'l3 ' + L.cls; L.el.textContent = L.text; labelBox.appendChild(L.el); }

  // ---- 选中框 ----
  const selGeo = new T.BufferGeometry(); selGeo.setAttribute('position', new T.Float32BufferAttribute([0, 1, 2, 3, 4, 5, 0].flatMap((k) => [CX[k] * 0.96, 0, CZ[k] * 0.96]), 3));
  const sel = new T.Line(selGeo, new T.LineBasicMaterial({ color: 0xffe08a, depthTest: false }));
  sel.renderOrder = 10; sel.visible = false; scene.add(sel);

  // ---- 镜头 ----
  const controls = new Orbit(camera, cv);
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.screenSpacePanning = false;
  controls.mouseButtons = { LEFT: T.MOUSE.PAN, MIDDLE: T.MOUSE.DOLLY, RIGHT: T.MOUSE.ROTATE };
  controls.touches = { ONE: T.TOUCH.PAN, TWO: T.TOUCH.DOLLY_ROTATE };
  controls.minDistance = 25; controls.maxDistance = MAXD;
  controls.minPolarAngle = 0; controls.maxPolarAngle = 80 * DEG;
  controls.zoomSpeed = 1.2; controls.rotateSpeed = 0.6;
  controls.zoomToCursor = true;
  // 平移范围：不出中国外接矩形外扩 1500 km
  const lim = [(bx0 / 1000 - OX) - 1500, (by0 / 1000 - OZ) - 1500, (bx1 / 1000 - OX) + 1500, (by1 / 1000 - OZ) + 1500];

  // 取景用的抽样点：中国境内格每 5 格取 1（柱顶 / 楼顶）
  const samples = [];
  for (let i = 0, n = 0; i < N; i++) if (g.county[i] >= 0 && n++ % 5 === 0) samples.push(new T.Vector3(wx(map.cx[i]), Math.max(H[i], towerTop[i]), wz(map.cy[i])));
  st = { renderer, scene, camera, controls, cv, terr, towers, H, towerTop, labels, labelBox, sel, wx, wz, OX, OZ, R, lim, samples, raf: 0, moving: false, need: true, ftimes: [] };

  controls.addEventListener('change', () => { clampTarget(); request(); });
  controls.addEventListener('start', () => { st.moving = true; hideTip(); });
  controls.addEventListener('end', () => { st.moving = false; scheduleUrl(); });

  // 尺寸
  const ro = new ResizeObserver(() => { if (active) { resize(); request(); } });
  ro.observe(stage);

  // 点击 / 悬停：与 2D 共用 main.js 的处理（格子面板、tooltip）
  const ray = new T.Raycaster(), ndc = new T.Vector2();
  const pick = (e) => {
    const r = cv.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(terr, false)[0];
    return hit ? hit.instanceId : -1;
  };
  let down = null, hoverT = 0;
  cv.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  cv.addEventListener('pointerup', (e) => {
    if (!down) return; const d = Math.hypot(e.clientX - down.x, e.clientY - down.y); const quick = performance.now() - down.t < 500; down = null;
    if (d > 6 || !quick || e.button !== 0) return;
    const i = pick(e); select(i);
    if (i >= 0 && APP.store.countyOfHex(i)) APP.showHexPanel(i); else APP.closePanel();
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || st.moving || e.buttons) return;
    if (performance.now() - hoverT < 60) return; hoverT = performance.now();
    const i = pick(e); APP.map.onHover?.(i, e);
  });
  cv.addEventListener('pointerleave', hideTip);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('dblclick', (e) => { e.preventDefault(); dolly(0.5); });

  recolor();
}

function hideTip() { document.getElementById('tooltip')?.classList.add('hidden'); }
function select(i) {
  if (!st) return;
  if (i < 0) { st.sel.visible = false; request(); return; }
  const m = APP.map; st.sel.visible = true;
  st.sel.position.set(st.wx(m.cx[i]), st.H[i] + 0.3, st.wz(m.cy[i])); request();
}

function recolor() {
  if (!st) return;
  const N = APP.store.grid.count, c = new T.Color(), arr = st.terr.instanceColor;
  for (let i = 0; i < N; i++) { const v = hexColor(i); c.setRGB(v[0] / 255, v[1] / 255, v[2] / 255, T.SRGBColorSpace); st.terr.setColorAt(i, c); }
  arr.needsUpdate = true;
  request();
}

function clampTarget() {
  const tg = st.controls.target, [x0, z0, x1, z1] = st.lim;
  const cx = clamp(tg.x, x0, x1), cz = clamp(tg.z, z0, z1);
  if (cx !== tg.x || cz !== tg.z) { const dx = cx - tg.x, dz = cz - tg.z; tg.x = cx; tg.z = cz; st.camera.position.x += dx; st.camera.position.z += dz; }
}

function resize() {
  const r = st.cv.parentElement.getBoundingClientRect();
  st.pr = Math.min(st.prCap ?? 9, devicePixelRatio || 1, MOBILE() ? 1.5 : 2);
  st.renderer.setPixelRatio(st.pr); stats.pixelRatio = st.pr;
  st.renderer.setSize(r.width, r.height, false);
  st.cv.style.width = '100%'; st.cv.style.height = '100%';
  st.camera.aspect = r.width / Math.max(1, r.height); st.camera.updateProjectionMatrix();
}

// 按需渲染：镜头在动（含阻尼惯性）时逐帧，停下后不再画
function request() { if (!st || !active) return; st.need = true; if (!st.raf) st.raf = requestAnimationFrame(frame); }
let lastF = 0;
function frame(ts) {
  st.raf = 0; if (!active) return;
  const moved = st.controls.update();
  { const d = st.camera.position.distanceTo(st.controls.target); st.scene.fog.near = d * 1.2; st.scene.fog.far = d * 3.5; }
  const t0 = performance.now();
  st.renderer.render(st.scene, st.camera);
  placeLabels();
  stats.lastMs = performance.now() - t0; stats.frames++;
  // 连续帧（间隔 < 250 ms，即拖动 / 惯性 / 按键 / 动画中）才计入帧率
  if (lastF && ts - lastF < 250) {
    st.ftimes.push(ts - lastF); if (st.ftimes.length > 60) st.ftimes.shift();
    const avg = st.ftimes.reduce((a, b) => a + b, 0) / st.ftimes.length; stats.fps = Math.round(1000 / avg);
    // 自适应分辨率：交互中连续 30 帧平均 > 26 ms（< 38 fps）就降一档像素比（最低 0.75），换流畅
    if (st.ftimes.length >= 30 && avg > 26 && st.pr > 0.75) { st.prCap = Math.max(0.75, st.pr - 0.25); st.ftimes = []; resize(); }
  }
  lastF = ts; st.need = false;
  if (moved || st.moving || st.anim) st.raf = requestAnimationFrame(frame);
}

// 标注：投影到屏幕；按优先级排，互相压住的低优先级不显示
const pv = { x: 0, y: 0, z: 0 };
function placeLabels() {
  const W = st.cv.clientWidth, Hh = st.cv.clientHeight, cam = st.camera;
  const dist = cam.position.distanceTo(st.controls.target);
  const maxCity = MOBILE() ? (dist > 3000 ? 6 : 14) : dist > 3500 ? 12 : 30;
  const boxes = [];
  const order = st.labels.slice().sort((a, b) => b.pri - a.pri || (a.rank ?? 0) - (b.rank ?? 0));
  for (const L of order) {
    const p = L._v || (L._v = L.pos.clone()); p.copy(L.pos).project(cam);
    let show = p.z < 1 && p.x > -1.1 && p.x < 1.1 && p.y > -1.1 && p.y < 1.1;
    if (show && L.cls === 'l3-city' && L.rank >= maxCity) show = false;
    if (show && L.cls === 'l3-sea' && L.pri < 5 && dist > 4500) show = false;
    if (show) {
      const x = (p.x + 1) / 2 * W, y = (1 - p.y) / 2 * Hh;
      const w = L.w || (L.w = L.el.offsetWidth || L.text.length * 13), h = 18;
      const b = [x - w / 2 - 2, y - h - 2, x + w / 2 + 2, y + 2];
      if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) show = false;
      else {
        boxes.push(b);
        // 贴右缘 / 左缘时改成文字在点的左侧 / 右侧，不被裁掉
        const ax = x + w / 2 > W - 4 ? '-100%' : x - w / 2 < 4 ? '0%' : '-50%';
        L.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(${ax}, -100%)`;
      }
    }
    if (L.el.hidden === show) L.el.hidden = !show;
  }
}

// ---------- 镜头 ↔ 2D 视图 / 地址 ----------
const tanH = Math.tan((FOV / 2) * DEG);
// 让俯视角 pol 下的镜头框住世界矩形（km，2D 坐标）：倾斜后南北向被压缩，按 cos 近似
// 先按矩形粗估，再把矩形内的中国格（抽样，取柱顶）投影到屏幕，迭代调整距离与目标点，
// 让它们落在界面留出的安全区里（避开顶部声明、底部工具条、桌面右下角的南海诸岛附图）
function safeArea() {
  const sr = st.cv.parentElement.getBoundingClientRect(), W = sr.width, H = sr.height;
  const rect = (id) => { const e = document.getElementById(id); const b = e && e.offsetWidth ? e.getBoundingClientRect() : null; return b && b.width ? b : null; };
  const disc = rect('disclaimer'), dock = rect('dock'), inset = rect('southsea-inset');
  const t = clamp((disc ? disc.bottom - sr.top : 0) + 8, 12, H * 0.3);
  const b = clamp((dock ? sr.bottom - dock.top : 0) + 8, 12, H * 0.3);
  const r = W > 720 && inset ? clamp(sr.right - inset.left + 10, 12, W * 0.25) : 8;
  return { W, H, l: W > 720 ? 24 : 8, r, t, b };
}
function fitCam(x0, z0, x1, z1, pol = DEFAULT_POLAR) {
  const A = safeArea(); const aspect = (A.W - A.l - A.r) / Math.max(1, A.H - A.t - A.b);
  const w = x1 - x0, h = (z1 - z0) * (0.35 + 0.65 * Math.cos(pol * DEG));
  const cam = { az: DEFAULT_AZ, pol, dist: clamp(Math.max(h / 2 / tanH, w / 2 / tanH / aspect) * 1.04, 40, MAXD), tx: (x0 + x1) / 2 - st.OX, tz: (z0 + z1) / 2 - st.OZ };
  const pts = st.samples.filter((p) => p.x + st.OX >= x0 && p.x + st.OX <= x1 && p.z + st.OZ >= z0 && p.z + st.OZ <= z1);
  if (pts.length < 8) return cam;
  const c = st.camera, v = new T.Vector3(), sw = A.W - A.l - A.r, sh = A.H - A.t - A.b;
  for (let it = 0; it < 10; it++) {
    placeCam(cam); c.updateMatrixWorld(); c.updateProjectionMatrix();
    let mx0 = Infinity, my0 = Infinity, mx1 = -Infinity, my1 = -Infinity;
    for (const p of pts) { v.copy(p).project(c); if (v.z > 1) continue; const px = (v.x + 1) / 2 * A.W, py = (1 - v.y) / 2 * A.H; if (px < mx0) mx0 = px; if (px > mx1) mx1 = px; if (py < my0) my0 = py; if (py > my1) my1 = py; }
    if (!isFinite(mx0)) break;
    const k = Math.max((mx1 - mx0) / sw, (my1 - my0) / sh);
    const wpp = 2 * cam.dist * tanH / A.H; // 目标点处每像素的世界 km
    cam.tx += ((mx0 + mx1) / 2 - (A.l + sw / 2)) * wpp;
    cam.tz += ((my0 + my1) / 2 - (A.t + sh / 2)) * wpp / Math.max(0.3, Math.cos(pol * DEG));
    cam.dist = clamp(cam.dist * (k > 0 ? 0.5 + 0.5 * k : 1) , 40, MAXD); // 阻尼：每次只走一半
    if (Math.abs(k - 1) < 0.01) break;
  }
  return cam;
}
// 进入 3D：框住 2D 视口与中国外接矩形的交集（竖屏全国视图上下大片海面不算）
function camFrom2D() {
  const m = APP.map, [bx0, by0, bx1, by1] = m.bounds;
  const vx0 = m.ox, vy0 = m.oy, vx1 = m.ox + m.W / m.k, vy1 = m.oy + m.H / m.k;
  const x0 = Math.max(vx0, bx0), x1 = Math.min(vx1, bx1), y0 = Math.max(vy0, by0), y1 = Math.min(vy1, by1);
  if (!(x1 > x0 && y1 > y0)) return fitCam(vx0 / 1000, vy0 / 1000, vx1 / 1000, vy1 / 1000);
  return fitCam(x0 / 1000, y0 / 1000, x1 / 1000, y1 / 1000);
}
function placeCam({ az, pol, dist, tx, tz }) {
  const c = st.controls; c.target.set(tx, 0, tz);
  const p = clamp(pol, 0, 80) * DEG, a = az * DEG, d = clamp(dist, c.minDistance, c.maxDistance);
  st.camera.position.set(tx + d * Math.sin(p) * Math.sin(a), d * Math.cos(p), tz + d * Math.sin(p) * Math.cos(a));
  st.camera.lookAt(c.target);
}
function setCam(cam) { placeCam(cam); st.controls.update(); clampTarget(); request(); }
function getCam() {
  const c = st.controls, off = st.camera.position.clone().sub(c.target), d = off.length();
  return { az: Math.atan2(off.x, off.z) / DEG, pol: Math.acos(clamp(off.y / d, -1, 1)) / DEG, dist: d, tx: c.target.x, tz: c.target.z };
}
function to2D() {
  const m = APP.map, cam = getCam();
  const viewH = cam.dist * 2 * tanH; const k = clamp(m.H / (viewH * 1000), 1e-6, 0.0065);
  const cx = (cam.tx + st.OX) * 1000, cy = (cam.tz + st.OZ) * 1000;
  m._touched = true; m.k = k; m.ox = cx - m.W / 2 / k; m.oy = cy - m.H / 2 / k; m.redraw();
}
function serializeCam() {
  const c = getCam();
  return [Math.round(((c.az % 360) + 540) % 360 - 180), Math.round(c.pol), Math.round(c.dist), Math.round(c.tx + st.OX), Math.round(c.tz + st.OZ)].join(',');
}
function parseCam(s) {
  const a = String(s || '').split(',').map(Number);
  if (a.length < 5 || !a.every(isFinite)) return null;
  return { az: a[0], pol: a[1], dist: a[2], tx: a[3] - st.OX, tz: a[4] - st.OZ };
}
let urlT = 0;
function scheduleUrl(push) { clearTimeout(urlT); urlT = setTimeout(() => APP.urlState?.write?.(push), push ? 30 : 400); }

// 平滑动画（缩放按钮、回到全国）
function animateTo(target, ms = 450) {
  const from = getCam(); const t0 = performance.now(); st.anim = true;
  let daz = target.az - from.az; daz = ((daz + 540) % 360) - 180;
  const step = () => {
    const f = Math.min(1, (performance.now() - t0) / ms), e = 1 - (1 - f) ** 3;
    setCam({ az: from.az + daz * e, pol: from.pol + (target.pol - from.pol) * e, dist: from.dist * Math.pow(target.dist / from.dist, e), tx: from.tx + (target.tx - from.tx) * e, tz: from.tz + (target.tz - from.tz) * e });
    if (f < 1 && active) requestAnimationFrame(step); else { st.anim = false; scheduleUrl(); }
  };
  requestAnimationFrame(step);
}
function dolly(f) { const c = getCam(); animateTo({ ...c, dist: clamp(c.dist * f, 25, MAXD) }, 300); }
function home() { const [x0, y0, x1, y1] = APP.map.bounds; animateTo(fitCam(x0 / 1000, y0 / 1000, x1 / 1000, y1 / 1000)); }

// ---------- 开 / 关 ----------
async function enable(camStr) {
  if (active && !camStr) return;
  if (!st) {
    if (!loading) loading = build().catch((e) => { loading = null; throw e; });
    document.body.classList.add('v3d-loading'); btnSync();
    try { await loading; }
    catch (e) {
      console.warn('view3d', e); document.body.classList.remove('v3d-loading'); btnSync();
      toast(e?.message === 'webgl' ? t('这台设备的浏览器不支持 WebGL，无法显示 3D 视角') : t('3D 视角载入失败（网络错误），请重试'));
      return;
    }
    document.body.classList.remove('v3d-loading');
  }
  const wasActive = active;
  active = true; document.body.classList.add('v3d');
  resize();
  const cam = camStr ? parseCam(camStr) : null;
  if (cam) setCam(cam); else if (!wasActive) setCam(camFrom2D());
  APP.map.selected >= 0 ? select(APP.map.selected) : select(-1);
  recolor();
  btnSync();
  if (!wasActive) APP.announce?.(t('已切换到 3D 视角'));
  scheduleUrl(!wasActive);
}
function disable({ silent = false } = {}) {
  if (!active) return;
  to2D();
  active = false; document.body.classList.remove('v3d'); hideTip();
  if (st?.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
  btnSync();
  if (!silent) { APP.announce?.(t('已切换到 2D 地图')); scheduleUrl(true); }
}
function toggle(on = !active) { return on ? enable() : disable(); }
function toast(msg) {
  let el = document.getElementById('toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3200);
}

// 键盘：3D 下接管方向键 / WASD（旋转、俯仰）、+ − 缩放、0 回到全国（2D 的同名快捷键此时不动隐藏的 2D 地图）
function onKey(e) {
  if (!active || !st || e.ctrlKey || e.metaKey || e.altKey) return;
  const tg = e.target; if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
  if (!document.getElementById('modal')?.classList.contains('hidden')) return;
  const k = e.key; let used = true; const c = getCam();
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') setCam({ ...c, az: c.az - 6 });
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') setCam({ ...c, az: c.az + 6 });
  else if (k === 'ArrowUp' || k === 'w' || k === 'W') setCam({ ...c, pol: clamp(c.pol + 4, 0, 80) });
  else if (k === 'ArrowDown' || k === 's' || k === 'S') setCam({ ...c, pol: clamp(c.pol - 4, 0, 80) });
  else if (k === '+' || k === '=') dolly(1 / 1.5);
  else if (k === '-' || k === '_') dolly(1.5);
  else if (k === '0') home();
  else used = false;
  if (used) { e.preventDefault(); e.stopImmediatePropagation(); if (!/^[+=_0-]$/.test(k)) scheduleUrl(); }
}

export async function install(app) {
  APP = app;
  if (!app.map || !app.store.has('terrain')) return;
  if (!document.querySelector('link[href="css/view3d.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/view3d.css'; document.head.appendChild(l); }
  app.view3d = { get active() { return active; }, get loading() { return document.body.classList.contains('v3d-loading'); }, toggle, enable, disable, stats, get cam() { return st && active ? getCam() : null; },
    // 某格的柱顶 / 楼顶高度（km，含竖向夸张；未建场景时为 null）
    heightOf: (i) => (st ? st.H[i] : null), towerTopOf: (i) => (st ? st.towerTop[i] : null) };
  btnSync = () => app.syncToolbar?.();
  // 视角切换：3D 柱体重新着色
  app.onLensChange.push(() => { if (st) recolor(); });
  // 选中格（2D 侧关面板等）
  // 进入城市 / 省视图、搜索定位：这些视图画在 2D 地图上，先切回 2D
  for (const k of ['focusPlace', 'openCity', 'openProvince']) {
    const f = app[k]; if (typeof f !== 'function') continue;
    app[k] = function (...a) { if (active) disable({ silent: true }); return f.apply(this, a); };
  }
  window.addEventListener('keydown', onKey, true);
  // 缩放按钮（触屏平板上显示）：3D 下改为控制 3D 镜头
  document.getElementById('zoomctl')?.addEventListener('click', (e) => {
    if (!active) return; const b = e.target.closest('button[data-z]'); if (!b) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (b.dataset.z === 'home') home(); else dolly(b.dataset.z === 'in' ? 1 / 1.5 : 1.5);
  }, true);
  // 分享链接：3d=<方位角>,<俯角>,<距离 km>,<目标 x km>,<目标 y km>
  app.urlExtras.push({
    serialize: () => (active && st ? '3d=' + serializeCam() : null),
    apply: async (s, { initial }) => {
      if (s['3d'] != null) await enable(s['3d'] || null);
      else if (!initial && active) disable({ silent: true });
    },
  });
  btnSync();
}
