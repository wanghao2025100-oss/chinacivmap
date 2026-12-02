// 数据年份短标签（统计口径年份，不是下载日期）：格子面板的字段行、图例标题、顶栏芯片共用。
// 规则：字段名本身已写年份的（如「GDP 2025」「人口（2025）」）不再加标签；
// 表里查不到的字段不猜，留空（图层整体年份仍写在面板「来源」行与百科「数据来源」里）。
// 依据：web/data/manifest.json 各字段说明（desc）与 sources/*.md。
const Y = {
  census: [[/^(cluster|devZones)/, null], [/./, '2020']],
  population: [[/^(pop|density)$/, '2025'], [/^wpPop$/, '2020'], [/./, '2020']],
  economy: [[/./, '2025']],
  livelihood: [
    [/^income(Urban|Rural)$/, '2025'], [/^(consumption|avgWage|doctorsPer1k|bedsPer1k)$/, '2024–2025'],
    [/^sanjia$/, '2020'], [/^income$/, (i, L) => (L?.hex?.incomeYear?.[i] ? String(L.hex.incomeYear[i]) : '2022–2025')],
  ],
  energy: [[/^cap/, '~2020'], [/^(osmPlantsNoCap|windTurbines|oilWells)$/, 'OSM 2026']],
  agriculture: [
    [/^(grain|rice|wheat|maize|soy|tuber|cotton|tea|sugarcane|oilcrops)$/, '2025'],
    [/^(rapeseed|peanut|tobacco|fruitValue|vegValue|banana|harvestedHa|cropValue)$/, '2010'],
    [/^(cattle|sheep|goats|pigs|chickens|ducks|horses|livestockUnits)$/, '2015'],
  ],
  hazards: [[/^eq/, '1900–2026'], [/^tc/, '1980–2025'], [/^(t[A-Z]|precip|aridity|dryMonths)/, '1970–2000']],
  terrain: [[/^lc/, '2021'], [/^(tAnn|tWarmQ|tColdQ|precip)$/, '1970–2000']],
  transport: [[/Km$/, 'OSM 2026']],
  science: [[/^(rd|inventionGrants)/, '2025'], [/^univ/, '2026']],
  religion: [[/^(sites|n_)/, 'OSM 2026'], [/Est$/, '2009–2016']],
  mining: [[/^res2016_/, '2016']],
};
const HAS_YEAR = /(?:19|20)\d{2}|七普/;

// 字段 → 短年份（无法确定时返回 ''）；i、L 只给「每格年份不同」的字段用（如收入）
export function fieldYear(layerId, f, i, L) {
  if (!f || HAS_YEAR.test(f.label || '')) return '';
  const rules = Y[layerId]; if (!rules) return '';
  for (const [re, y] of rules) if (re.test(f.key)) return typeof y === 'function' ? y(i, L) : y || '';
  return '';
}

// 长年份说明 → 短标签：取前两个年份或年份区间（如「发电量 2025；电厂装机 ~2020」→「2025 / ~2020」）
export function shortYear(s) {
  if (!s) return '';
  const toks = [...new Set(String(s).match(/~?(?:19|20)\d{2}(?:\s*[–-]\s*(?:19|20)?\d{2,4})?/g) || [])].map((x) => x.replace(/\s+/g, '').replace('-', '–'));
  if (!toks.length) return '';
  return toks.slice(0, 2).join(' / ') + (toks.length > 2 ? ' …' : '');
}
