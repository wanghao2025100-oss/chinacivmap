// 孪生城市：在城市面板里找出 9 项指标最相似的 3 座城市，显示相似度与逐项对比；一键生成分享卡片（PNG）。
//
// 方法（全部用已载入的数据，不新增数据）：
//   指标  常住人口 2025、人均 GDP、居民人均可支配收入（缺公报值时用估算值）、第二 / 第三产业占比 2025、城镇化率（七普）、
//         大学文化程度 / 10 万人（七普分市长表，只有约 226 个城市）、普通高校数、平均海拔（本市各格平均海拔的均值）
//   变换  人口、人均 GDP、收入取对数；高校数取 log(1+x)；其余原值
//   标准化 全国地级单位（不含台港澳、三沙）z 分数，截断在 ±3
//   距离  两市都有数据的指标上算均方根距离（至少 6 项，否则不比）——即按指标数归一的欧氏距离
//   相似度 0.5^(距离 ÷ 全国两两距离中位数)：与「全国随便两座城市」一样远时为 50%，完全相同为 100%
// 数据来源：cityview 图层（各图层分市字段汇总）、civ 图层（人均 GDP）、terrain 图层（格平均海拔）、grid（格 → 区县 → 城市）。
//
// 与「城市对决」互通：每个孪生城市都有「⚔ 对决」（打开游戏的城市对决，题目就是这两座城市）；
//   对决答题后两张城市卡下方有「🪞 孪生城市」，打开该城市视图并滚到本节。
// 地址：#city=<adcode>&view=city&twins —— 打开城市视图并滚到「孪生城市」（分享卡片上的链接）。
//
// 本模块给 app 增加：
//   app.twins = { of(adcode, n = 3) → [{ad, name, prov, sim, dist, shared}] | null, dims, card(adcode) → Promise<Blob>, model() }
//   app.openTwins(adcode)   打开城市视图并滚到「孪生城市」
// 依赖 cityview 提供的 app.cityTabs（标签数组）与 app.citySections（附加小节）。
import { t, pn, isZh, LANG, LOCALE, bigNum } from './i18n.js';
import { fmt } from './scales.js';

let APP = null, S = null, M = null; // M：模型（指标值、z 分数、中位距离）
const NOSTATS = new Set([710000, 810000, 820000]);
const SKIP = new Set([460300]); // 三沙市：人口太少，指标多缺
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isN = (v) => typeof v === 'number' && isFinite(v);
const num = (x, d = 0) => (isN(x) ? x.toLocaleString(LOCALE, { maximumFractionDigits: d }) : '—');
const MIN_SHARED = 6;

// ---------- 显示格式 ----------
const fPop = (v) => (!isN(v) ? '—' : !isZh ? bigNum(v).s : v >= 1e8 ? num(v / 1e8, 2) + '亿' : num(v / 1e4, v >= 1e6 ? 0 : 1) + '万');
const fYuan = (v) => (!isN(v) ? '—' : !isZh ? fmt(v, '元') : num(v / 1e4, 1) + '万元');
const fPct = (v) => (isN(v) ? v.toFixed(1) + '%' : '—');

// [key, 标签, 取值(c, x, o, ad), 变换, 显示, 简称]
const DIMS = () => [
  { key: 'pop', label: t('常住人口'), sub: '2025', get: (c, x) => x['population.pop2025'], tf: Math.log, show: fPop },
  { key: 'gpc', label: t('人均 GDP'), sub: '2025', get: (c) => c.gdpPerCap?.value, tf: Math.log, show: fYuan },
  { key: 'inc', label: t('居民人均可支配收入'), sub: '', get: (c, x) => x['livelihood.income'] ?? x['livelihood.incomeEst'], est: (c, x) => x['livelihood.income'] == null && x['livelihood.incomeEst'] != null, tf: Math.log, show: fYuan },
  { key: 'sec', label: t('第二产业占比'), sub: '2025', get: (c, x) => x['economy.secondaryShare2025'], show: fPct },
  { key: 'ter', label: t('第三产业占比'), sub: '2025', get: (c, x) => x['economy.tertiaryShare2025'], show: fPct },
  { key: 'urb', label: t('城镇化率'), sub: t('七普'), get: (c, x) => x['population.urbanRate2020'], show: fPct },
  { key: 'col', label: t('每 10 万人大学文化程度'), sub: t('七普'), get: (c, x, o) => (o?.res?.edu === 'city' ? o.edu?.collegePer100k : null), show: (v) => num(v) },
  { key: 'uni', label: t('普通高校数'), sub: '', get: (c, x) => x['science.univCount'], tf: Math.log1p, show: (v) => num(v) },
  { key: 'elev', label: t('平均海拔'), sub: '', get: (c, x, o, ad) => M.elev.get(ad), show: (v) => (isN(v) ? num(Math.round(v)) + ' m' : '—') },
];

// ---------- 模型 ----------
async function ensure() {
  if (M) return M;
  const [civ, cvL, ter] = await Promise.all([S.layer('civ'), S.layer('cityview'), S.layer('terrain')]);
  const CV = cvL?.cv; if (!civ || !CV || !ter) return null;
  build(civ, CV, ter); return M;
}
// 同步版：城市面板渲染时三个图层通常都已载入
function ensureSync() {
  if (M) return M;
  const civ = S.layers.civ, CV = S.layers.cityview?.cv, ter = S.layers.terrain;
  if (!civ || !CV || !ter) return null;
  build(civ, CV, ter); return M;
}
function build(civ, CV, ter) {
  const g = S.grid, elev = ter.hex.elevMean, eS = new Map();
  for (let i = 0; i < g.count; i++) {
    const ci = g.county[i]; if (ci < 0 || elev[i] == null) continue;
    const ad = S.counties[ci].city; const a = eS.get(ad) || [0, 0]; a[0] += elev[i]; a[1]++; eS.set(ad, a);
  }
  M = { elev: new Map([...eS].map(([ad, [s, n]]) => [ad, s / n])) };
  const dims = DIMS(); const D = dims.length;
  const rows = [];
  for (const c of civ.cities) {
    if (NOSTATS.has(c.prov) || NOSTATS.has(c.adcode) || SKIP.has(c.adcode)) continue;
    const o = CV.cities?.[c.adcode]; const x = o?.x || {};
    const raw = dims.map((d) => { const v = d.get(c, x, o, c.adcode); return isN(v) ? v : null; });
    const est = dims.map((d) => !!d.est?.(c, x));
    rows.push({ ad: c.adcode, c, raw, est, tv: raw.map((v, k) => (v == null ? null : dims[k].tf ? dims[k].tf(v) : v)) });
  }
  const mu = [], sd = [];
  for (let k = 0; k < D; k++) {
    const a = rows.map((r) => r.tv[k]).filter((v) => v != null);
    const m = a.reduce((s, v) => s + v, 0) / a.length; mu[k] = m;
    sd[k] = Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length) || 1;
  }
  for (const r of rows) r.z = r.tv.map((v, k) => (v == null ? null : Math.max(-3, Math.min(3, (v - mu[k]) / sd[k]))));
  const ds = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) { const d = dist(rows[i], rows[j], D); if (d) ds.push(d.d); }
  ds.sort((a, b) => a - b);
  Object.assign(M, { dims, rows, byAd: new Map(rows.map((r) => [r.ad, r])), median: ds[ds.length >> 1] || 1, n: rows.length });
}
function dist(a, b, D) {
  let s = 0, n = 0;
  for (let k = 0; k < D; k++) if (a.z[k] != null && b.z[k] != null) { s += (a.z[k] - b.z[k]) ** 2; n++; }
  return n >= MIN_SHARED ? { d: Math.sqrt(s / n), n } : null;
}
const simOf = (d) => 100 * Math.pow(0.5, d / M.median);
function twinsOf(ad, n = 3) {
  if (!M) return null;
  const me = M.byAd.get(+ad); if (!me) return null;
  if (me.z.filter((v) => v != null).length < MIN_SHARED) return [];
  const D = M.dims.length;
  return M.rows.filter((r) => r !== me).map((r) => ({ r, x: dist(me, r, D) })).filter((o) => o.x)
    .sort((a, b) => a.x.d - b.x.d).slice(0, n)
    .map(({ r, x }) => ({ ad: r.ad, name: r.c.name, prov: r.c.provName, sim: simOf(x.d), dist: x.d, shared: x.n, row: r }));
}

// ---------- 城市面板小节 ----------
const provShort = (p) => (isZh ? String(p || '').replace(/(省|市|自治区|壮族|回族|维吾尔|特别行政区)+$/g, '') : pn(p || ''));
function sectionHtml(c) {
  const head = `<h3 id="cv-s-twins" class="cv-h3"><span class="cv-h3i">🪞</span>${t('孪生城市')} <small>${t('9 项指标最相似的 3 座城市')}</small></h3>`;
  if (!ensureSync()) return head + `<div class="cv-note">${t('数据还在载入，稍后重新打开本城市即可看到。')}</div>`;
  const me = M.byAd.get(c.adcode);
  if (!me) return head + `<div class="cv-note">${t('台湾省、香港、澳门、三沙市暂无可比的分市统计数据，不计算孪生城市。')}</div>`;
  const tw = twinsOf(c.adcode);
  if (!tw?.length) return head + `<div class="cv-note">${t('本市可比指标不足 {n} 项，不计算孪生城市。', { n: MIN_SHARED })}</div>`;
  const cards = tw.map((x, k) => `<div class="tw-card">
      <div class="tw-rank">${k + 1}</div>
      <button class="tw-name" data-cv-open="${x.ad}" title="${esc(t('打开城市视图'))}"><b>${esc(pn(x.name))}</b><small>${esc(provShort(x.prov))}</small></button>
      <div class="tw-sim" title="${esc(t('相似度 {p}%（{n} 项指标参与比较）', { p: x.sim.toFixed(0), n: x.shared }))}"><b>${x.sim.toFixed(0)}<small>%</small></b><i style="width:${x.sim.toFixed(0)}%"></i></div>
      <button class="cv-btn tw-duel" data-tw-duel="${c.adcode},${x.ad}" title="${esc(t('在「城市对决」里比一比这两座城市'))}">⚔ ${t('对决')}</button>
    </div>`).join('');
  // 逐项对比：每格颜色 = 与本市的 z 分数差（越绿越接近）
  const cell = (r, k) => {
    const v = r.raw[k]; if (v == null) return '<td class="n tw-na">—</td>';
    const dz = r === me || me.z[k] == null ? null : Math.abs(r.z[k] - me.z[k]);
    const cls = dz == null ? '' : dz < 0.35 ? ' tw-near' : dz > 1.2 ? ' tw-far' : '';
    return `<td class="n${cls}"${dz != null ? ` title="${esc(t('与本市相差 {z} 个标准差', { z: dz.toFixed(2) }))}"` : ''}>${(r.est[k] ? '≈' : '') + esc(M.dims[k].show(v))}</td>`;
  };
  const cols = [me, ...tw.map((x) => x.row)];
  const table = `<div class="cv-card2 tw-tablewrap"><table class="cv-t tw-t"><thead><tr><th>${t('指标')}</th>${cols.map((r, k) => `<th class="${k ? '' : 'me'}">${esc(pn(r.c.name))}</th>`).join('')}</tr></thead>
    <tbody>${M.dims.map((d, k) => `<tr><td>${esc(d.label)}${d.sub ? `<small>${esc(d.sub)}</small>` : ''}</td>${cols.map((r) => cell(r, k)).join('')}</tr>`).join('')}
    <tr class="tw-simrow"><td>${t('相似度')}</td><td class="n">—</td>${tw.map((x) => `<td class="n"><b>${x.sim.toFixed(0)}%</b></td>`).join('')}</tr></tbody></table>
    <div class="tw-legend"><span class="tw-near">${t('接近（相差 < 0.35 个标准差）')}</span><span class="tw-far">${t('差别大（> 1.2 个标准差）')}</span>${me.est.some(Boolean) || tw.some((x) => x.row.est.some(Boolean)) ? `<span>${t('≈ 估算值')}</span>` : ''}</div></div>`;
  const note = `<div class="cv-small">${t('方法：9 项指标（人口、人均 GDP、收入、高校数先取对数）按全国 {n} 个地级单位标准化（z 分数，截断在 ±3），在两市都有数据的指标上算欧氏距离（按指标数取均方根，至少 {m} 项）。相似度 = 0.5 ^（距离 ÷ 全国两两距离的中位数）：与全国随便两座城市一样远时为 50%。大学文化程度只有约 226 个城市有分市七普数据，缺失时该项不参与。', { n: M.n, m: MIN_SHARED })}</div>`;
  return head + `<div class="tw-cards">${cards}</div>` + table
    + `<div class="tw-acts"><button class="cv-btn primary" data-tw-card="${c.adcode}">🖼 ${t('生成分享卡片')}</button><button class="cv-btn" data-tw-game>⚔ ${t('城市对决')}</button></div>` + note;
}

// ---------- 分享卡片 ----------
const SITE = () => (document.querySelector('link[rel="canonical"]')?.href || location.origin + location.pathname).replace(/\/?$/, '/');
const twinsUrl = (ad) => `${SITE()}#city=${ad}&view=city&twins${isZh ? '' : `&lang=${LANG}`}`;
const SERIF = '"Noto Serif SC", "Songti SC", "SimSun", Georgia, "Palatino Linotype", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
function fitText(g, s, maxW, size, weight = 700, fam = SERIF) {
  let z = size; do { g.font = `${weight} ${z}px ${fam}`; if (g.measureText(s).width <= maxW) break; z -= 2; } while (z > 14);
  return z;
}
// 按宽度折行（汉字逐字、其他语言按词），最多 maxLines 行，超出加省略号
function wrapLines(g, s, maxW, maxLines) {
  const toks = /[　-鿿]/.test(s) ? [...s] : s.split(/(?<=\s)/);
  const out = []; let line = '';
  for (const tk of toks) {
    if (g.measureText(line + tk).width <= maxW || !line) { line += tk; continue; }
    out.push(line.trimEnd()); line = tk.trimStart();
    if (out.length === maxLines) break;
  }
  if (out.length < maxLines && line) out.push(line);
  else if (out.length === maxLines && line) { let l = out[maxLines - 1]; while (l && g.measureText(l + '…').width > maxW) l = l.slice(0, -1); out[maxLines - 1] = l + '…'; }
  return out;
}
async function makeCard(ad) {
  await ensure();
  const civ = S.layers.civ, c = civ.cities.find((x) => x.adcode === +ad); if (!c) throw new Error('city');
  const tw = twinsOf(ad) || [];
  const me = M.byAd.get(+ad);
  try { await document.fonts?.load?.(`700 40px "Noto Serif SC"`); } catch { /* 字体载入失败用后备字体 */ }
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  // 底：深蓝渐变 + 金边
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#1d2d40'); bg.addColorStop(1, '#0c1520');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(201,164,92,0.85)'; g.lineWidth = 4; g.strokeRect(28, 28, W - 56, H - 56);
  g.strokeStyle = 'rgba(201,164,92,0.35)'; g.lineWidth = 1.5; g.strokeRect(40, 40, W - 80, H - 80);
  // 六边形水印
  g.save(); g.globalAlpha = 0.06; g.strokeStyle = '#ecd08e'; g.lineWidth = 2;
  for (let y = 120, row = 0; y < H; y += 78, row++) for (let x = (row % 2) * 45; x < W + 90; x += 90) {
    g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k + Math.PI / 6; g.lineTo(x + 44 * Math.cos(a), y + 44 * Math.sin(a)); } g.closePath(); g.stroke();
  }
  g.restore();
  const L = 90, R = W - 90;
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = '#c9a45c'; g.font = `600 30px ${SERIF}`; g.fillText(t('中华文明地图') + ' · ' + t('孪生城市'), L, 120);
  // 城市名
  const name = pn(c.name), prov = pn(c.provName || '');
  const nz = fitText(g, name, R - L, 104);
  g.fillStyle = '#f6e3a8'; g.fillText(name, L, 120 + 30 + nz);
  g.fillStyle = '#9fb0c2'; g.font = `400 34px ${SERIF}`; g.fillText(prov, L, 120 + 30 + nz + 52);
  // 三项核心数据
  const y0 = 120 + 30 + nz + 52 + 48;
  const kv = [
    [t('常住人口'), c.pop?.value != null ? (isZh ? num(c.pop.value / 1e4, 0) + ' 万' : bigNum(c.pop.value).s) : '—', c.pop?.year || ''],
    ['GDP', c.gdp?.value != null ? (isZh ? (c.gdp.value >= 1e4 ? num(c.gdp.value / 1e4, 2) + ' 万亿元' : num(c.gdp.value, 0) + ' 亿元') : fmt(c.gdp.value * 1e8, '元')) : '—', c.gdp?.year || ''],
    [t('人均可支配收入'), me?.raw[2] != null ? (me.est[2] ? '≈' : '') + fYuan(me.raw[2]) : '—', ''],
  ];
  const bw = (R - L - 2 * 24) / 3;
  kv.forEach(([k, v, yr], i) => {
    const x = L + i * (bw + 24);
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.strokeStyle = 'rgba(201,164,92,0.45)'; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect ? g.roundRect(x, y0, bw, 150, 12) : g.rect(x, y0, bw, 150); g.fill(); g.stroke();
    g.fillStyle = '#9fb0c2'; fitText(g, k + (yr ? ` · ${yr}` : ''), bw - 36, 26, 400, SANS); g.fillText(k + (yr ? ` · ${yr}` : ''), x + 18, y0 + 46);
    g.fillStyle = '#f3ead2'; fitText(g, v, bw - 36, 46, 700, SANS); g.fillText(v, x + 18, y0 + 112);
  });
  // 孪生城市
  let y = y0 + 150 + 80;
  g.fillStyle = '#c9a45c'; g.font = `700 36px ${SERIF}`; g.fillText('🪞 ' + t('最相似的 3 座城市'), L, y);
  y += 30;
  if (!tw.length) { g.fillStyle = '#9fb0c2'; g.font = `400 30px ${SANS}`; g.fillText(t('暂无可比数据'), L, y + 60); }
  tw.forEach((x, i) => {
    const top = y + 22 + i * 150;
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.strokeStyle = 'rgba(201,164,92,0.35)'; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect ? g.roundRect(L, top, R - L, 128, 12) : g.rect(L, top, R - L, 128); g.fill(); g.stroke();
    g.fillStyle = '#c9a45c'; g.font = `700 44px ${SERIF}`; g.fillText(String(i + 1), L + 26, top + 80);
    const nm = pn(x.name); g.fillStyle = '#f6e3a8'; const z = fitText(g, nm, 470, 50); g.fillText(nm, L + 86, top + 66);
    g.fillStyle = '#9fb0c2'; g.font = `400 26px ${SERIF}`; g.fillText(provShort(x.prov), L + 86, top + 106);
    // 相似度条
    const bx = L + 600, bww = R - L - 600 - 30;
    g.textAlign = 'right'; g.fillStyle = '#f3ead2'; g.font = `700 50px ${SANS}`; g.fillText(x.sim.toFixed(0) + '%', R - 30, top + 66); g.textAlign = 'left';
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(bx, top + 88, bww, 12);
    g.fillStyle = '#e2b23a'; g.fillRect(bx, top + 88, bww * x.sim / 100, 12);
    void z;
  });
  // 页脚：链接 + 方法
  const fy = H - 170;
  g.strokeStyle = 'rgba(201,164,92,0.4)'; g.lineWidth = 1; g.beginPath(); g.moveTo(L, fy); g.lineTo(R, fy); g.stroke();
  g.fillStyle = '#9fb0c2'; g.font = `400 22px ${SANS}`;
  const meth = t('相似度：人口、人均 GDP、收入、产业结构、城镇化、教育、海拔等 9 项指标标准化后的欧氏距离');
  g.font = `400 22px ${SANS}`; wrapLines(g, meth, R - L, 2).forEach((s, k) => g.fillText(s, L, fy + 34 + k * 30));
  const url = twinsUrl(ad);
  g.fillStyle = '#ecd08e'; fitText(g, url, R - L, 28, 600, SANS); g.fillText(url, L, fy + 112);
  return await new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png'));
}
async function openCard(ad) {
  const c = S.layers.civ?.cities.find((x) => x.adcode === +ad);
  const body = APP.openModal(`<div class="tw-cardpop"><h2>🖼 ${t('分享卡片')} · ${esc(pn(c?.name || ''))}</h2><div class="tw-prev">${t('正在生成…')}</div></div>`);
  let blob;
  try { blob = await makeCard(ad); }
  catch (e) { console.warn('twins card', e); body.querySelector('.tw-prev').textContent = t('生成失败：{msg}', { msg: e.message }); return; }
  const url = URL.createObjectURL(blob), file = `${t('孪生城市')}-${pn(c?.name || ad)}.png`.replace(/[\\/:*?"<>|\s]+/g, '');
  const link = twinsUrl(ad);
  const canShare = (() => { try { return !!navigator.canShare?.({ files: [new File([blob], file, { type: 'image/png' })] }); } catch { return false; } })();
  body.querySelector('.tw-prev').innerHTML = `<img src="${url}" alt="${esc(t('孪生城市分享卡片'))}" width="1080" height="1350">`;
  body.querySelector('.tw-cardpop').insertAdjacentHTML('beforeend', `<div class="tw-acts">
    <a class="cv-btn primary" href="${url}" download="${esc(file)}">⬇ ${t('下载 PNG')}</a>
    ${canShare ? `<button class="cv-btn" data-tw-share>📤 ${t('分享…')}</button>` : ''}
    <button class="cv-btn" data-tw-copy>🔗 ${t('复制链接')}</button></div>
    <input class="tw-link" readonly value="${esc(link)}" aria-label="${esc(t('链接'))}">`);
  body.querySelector('[data-tw-share]')?.addEventListener('click', async () => { try { await navigator.share({ files: [new File([blob], file, { type: 'image/png' })], title: t('孪生城市'), url: link }); } catch { /* 用户取消 */ } });
  body.querySelector('[data-tw-copy]').addEventListener('click', async (e) => {
    const inp = body.querySelector('.tw-link');
    try { await navigator.clipboard.writeText(link); e.target.textContent = t('✅ 已复制'); } catch { inp.select(); }
  });
  // 弹窗关闭时释放图片
  const modal = document.getElementById('modal');
  const mo = new MutationObserver(() => { if (modal.classList.contains('hidden')) { URL.revokeObjectURL(url); mo.disconnect(); } });
  mo.observe(modal, { attributes: true, attributeFilter: ['class'] });
}

// ---------- 打开 / 滚动 ----------
let pendingAd = null;
function scrollToTwins() {
  const b = document.querySelector('.cv-tabs [data-cv-tab="twins"]'); if (b) b.click();
}
async function openTwins(ad) {
  ad = +ad;
  if (!document.getElementById('modal')?.classList.contains('hidden')) APP.closeModal();
  if (APP.cityView?.open === ad) { scrollToTwins(); return; }
  pendingAd = ad;
  await APP.openCity(ad);
}

export async function install(app) {
  APP = app; S = app.store;
  if (!S.has('civ') || !S.has('cityview') || !Array.isArray(app.cityTabs) || !Array.isArray(app.citySections)) return;
  if (!document.querySelector('link[href="css/twins.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/twins.css'; document.head.appendChild(l); }
  app.cityTabs.push(['twins', t('孪生'), '🪞']);
  app.citySections.push((c) => sectionHtml(c));
  app.twins = { of: (ad, n) => twinsOf(ad, n), card: (ad) => makeCard(ad), model: () => ensure(), get dims() { return M?.dims || null; } };
  app.openTwins = openTwins;
  app.onCityChange.push((ad) => { if (ad != null && ad === pendingAd) { pendingAd = null; requestAnimationFrame(() => scrollToTwins()); } });
  document.addEventListener('click', (e) => {
    const card = e.target.closest('[data-tw-card]');
    if (card) { e.preventDefault(); openCard(+card.dataset.twCard); return; }
    const duel = e.target.closest('[data-tw-duel]');
    if (duel) { e.preventDefault(); const [a, b] = duel.dataset.twDuel.split(',').map(Number); APP.openGame?.('duel', { pair: [a, b] }); return; }
    if (e.target.closest('[data-tw-game]')) { e.preventDefault(); APP.openGame?.('duel'); return; }
    const op = e.target.closest('[data-tw-open]');
    if (op) { e.preventDefault(); openTwins(+op.dataset.twOpen); }
  });
  // 地址 …&city=<ad>&view=city&twins：城市视图打开后滚到本节（urlstate 先应用扩展参数，再打开视图）
  app.urlExtras.push({ serialize: () => null, apply: (s) => { if (s.twins != null && s.city) pendingAd = +s.city; } });
}
