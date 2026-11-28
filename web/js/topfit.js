// 顶栏自适应：右侧按钮组（🌐 ♛ 🏆 🎯 🔗 ? GitHub 📖）必须完整可见，放不下时先牺牲产出芯片区。
// 按真实可用空间逐级加 class（不按固定视口宽度，因为各语言文字长度不同）：
//   fit-1 隐藏回合 → fit-2 隐藏芯片文字 → fit-3 按钮只留图标（分享 / 百科除外）→ fit-4 全部只留图标、隐藏国名
//   → fit-5（只在按钮组本身放不下时，即手机）搜索框收成放大镜、芯片收成一颗「产出」按钮。
//   fit-1…4 仍放不下时 #yields 横向滚动（右缘渐隐，style.css）。
// 搜索框最小宽度按当前语言占位符的实际宽度定，避免占位符被截断。
import { t } from './i18n.js';

const LEVELS = 5;

export function install(app) {
  const bar = document.getElementById('topbar');
  const row = bar?.querySelector('.tb-scroll');
  const yields = document.getElementById('yields');
  const actions = bar?.querySelector('.top-actions');
  const wrap = bar?.querySelector('.search-wrap');
  const inp = document.getElementById('search');
  if (!bar || !row || !yields || !actions || !wrap || !inp) return;

  // ---- 产出入口按钮（只在 fit-5 显示）----
  const yb = document.createElement('button');
  yb.id = 'btn-yields'; yb.type = 'button'; yb.className = 'topbtn';
  yb.title = t('全国产出'); yb.setAttribute('aria-label', t('全国产出')); yb.setAttribute('aria-expanded', 'false'); yb.setAttribute('aria-controls', 'yields');
  yb.innerHTML = '<span class="tb-ic" aria-hidden="true">📊</span>';
  row.insertBefore(yb, yields);
  const setYields = (on) => { bar.classList.toggle('yields-open', on); yb.setAttribute('aria-expanded', String(on)); };
  yb.addEventListener('click', (e) => { e.stopPropagation(); setYields(!bar.classList.contains('yields-open')); });
  document.addEventListener('pointerdown', (e) => {
    // 点芯片会弹出产出报告（挂在 body 上）；点报告、芯片或按钮本身都不收起
    if (bar.classList.contains('yields-open') && !e.target.closest('#yields, #btn-yields, .tb-report')) setYields(false);
  });

  // ---- 收起的搜索框：点放大镜 / 搜索槽 → 聚焦输入框并展开；失焦后收起 ----
  wrap.addEventListener('click', (e) => { if (e.target !== inp) inp.focus(); });
  inp.addEventListener('focus', () => { wrap.classList.add('open'); setYields(false); });
  inp.addEventListener('blur', () => {
    // 点搜索结果时先失焦再点到结果：留一点时间，让结果点击先生效
    setTimeout(() => { if (document.activeElement !== inp) wrap.classList.remove('open'); }, 150);
  });

  // ---- 搜索框最小宽度 = 占位符全文宽度 + 图标与「/」提示 ----
  const measurePh = () => {
    const c = measurePh.c || (measurePh.c = document.createElement('canvas').getContext('2d'));
    const cs = getComputedStyle(inp);
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return c.measureText(inp.placeholder || '').width;
  };
  let phW = 0;

  const setLevel = (n) => { for (let k = 1; k <= LEVELS; k++) bar.classList.toggle('fit-' + k, k <= n); };
  // 芯片区被压缩（内容比盒子宽）或整行溢出，都算放不下
  const tight = () => yields.scrollWidth > yields.clientWidth + 1 || overflow();
  const overflow = () => row.scrollWidth > row.clientWidth + 1 || actions.getBoundingClientRect().right > innerWidth + 0.5;
  let busy = false;
  const fit = () => {
    // 搜索框展开或产出条打开时不重排，避免输入中途闪动或丢焦点
    if (busy || wrap.classList.contains('open') || bar.classList.contains('yields-open')) return;
    busy = true;
    try {
      if (!phW) phW = measurePh();
      wrap.style.minWidth = Math.round(Math.min(300, Math.max(120, phW + 66))) + 'px';
      let n = 0; setLevel(0);
      while (n < LEVELS - 1 && tight()) setLevel(++n);
      // 搜索框收成图标只在按钮组本身放不下时才用（手机）；否则让芯片区横向滚动
      if (overflow()) setLevel(n = LEVELS);
      bar.classList.remove('fit-6');
      if (n === LEVELS && overflow()) { bar.classList.add('fit-6'); n = 6; }
      yields.classList.toggle('clip', n < LEVELS && yields.scrollWidth > yields.clientWidth + 1);
      bar.dataset.fit = String(n);
    } finally { busy = false; }
  };
  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
  new ResizeObserver(schedule).observe(row);
  // 芯片数值、回合文字、按钮（顾问等模块晚装）变化时重算
  new MutationObserver(schedule).observe(row, { childList: true, subtree: true, characterData: true });
  document.fonts?.ready?.then(() => { phW = 0; schedule(); });
  // 收起搜索框 / 关闭产出条之后补一次重排（期间跳过了）
  inp.addEventListener('blur', () => setTimeout(schedule, 200));
  yb.addEventListener('click', () => setTimeout(schedule, 0));
  app.addEscLayer?.(15, () => bar.classList.contains('yields-open'), () => { setYields(false); yb.focus(); });
  schedule();
  app.fitTopbar = fit;
}
