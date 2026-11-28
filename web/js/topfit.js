// 顶栏自适应：右侧按钮组（🌐 ♛ 🏆 🎯 🔗 ? GitHub 📖）必须完整可见，放不下时先牺牲产出芯片区。
// 按真实可用空间逐级加 class（不按固定视口宽度，因为各语言文字长度不同）：
//   fit-1 隐藏回合 → fit-2 隐藏芯片文字 → fit-3 按钮只留图标（分享 / 百科除外）→ fit-4 全部只留图标、隐藏国名
//   → fit-5 搜索框收成图标。仍放不下时 #yields 横向滚动（右缘渐隐，style.css）。
const LEVELS = 5;

export function install(app) {
  const bar = document.getElementById('topbar');
  const row = bar?.querySelector('.tb-scroll');
  const yields = document.getElementById('yields');
  const actions = bar?.querySelector('.top-actions');
  if (!bar || !row || !yields || !actions) return;
  const setLevel = (n) => { for (let k = 1; k <= LEVELS; k++) bar.classList.toggle('fit-' + k, k <= n); };
  // 芯片区被压缩（内容比盒子宽）或整行溢出，都算放不下
  const tight = () => yields.scrollWidth > yields.clientWidth + 1 || row.scrollWidth > row.clientWidth + 1
    || actions.getBoundingClientRect().right > innerWidth + 0.5;
  const overflow = () => row.scrollWidth > row.clientWidth + 1 || actions.getBoundingClientRect().right > innerWidth + 0.5;
  let busy = false;
  const fit = () => {
    if (busy) return; busy = true;
    try {
      let n = 0; setLevel(0);
      while (n < LEVELS - 1 && tight()) setLevel(++n);
      // 搜索框收成图标只在按钮组本身放不下时才用（手机）；否则让芯片区横向滚动
      if (overflow()) setLevel(n = LEVELS);
      yields.classList.toggle('clip', yields.scrollWidth > yields.clientWidth + 1);
      bar.dataset.fit = String(n);
    } finally { busy = false; }
  };
  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
  new ResizeObserver(schedule).observe(row);
  // 芯片数值、回合文字、按钮（顾问等模块晚装）变化时重算
  new MutationObserver(schedule).observe(row, { childList: true, subtree: true, characterData: true });
  document.fonts?.ready?.then(schedule);
  schedule();
  app.fitTopbar = fit;
}
