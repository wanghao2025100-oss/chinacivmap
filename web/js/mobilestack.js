// 手机（≤720px）上城市 / 省视图是占满下半屏的底部弹层，和排行榜、顾问团、百科、游戏、分享这些面板不在同一个层叠上下文里，
// 调 z-index 无法可靠地盖过它。做法：这些面板一打开，就先收起城市 / 省视图；面板全部关掉后再把原来的视图打开（不移动镜头）。
const MOBILE = () => innerWidth <= 720;

export function install(app) {
  // 各面板是否可见（元素可能还没创建，按需查找）
  const visible = {
    rankings: () => { const el = document.getElementById('rankings'); return !!el && !el.hidden; },
    advisors: () => { const el = document.getElementById('advisors'); return !!el && !el.classList.contains('hidden') && !el.hidden; },
    modal: () => { const el = document.getElementById('modal'); return !!el && !el.classList.contains('hidden'); },
    share: () => !!document.getElementById('us-share'),
    keys: () => !!document.getElementById('us-keys'),
  };
  const anyOpen = () => Object.values(visible).some((f) => f());
  let parked = null; // { kind: 'city' | 'prov', ad }
  const check = () => {
    if (!MOBILE()) return;
    if (anyOpen()) {
      if (parked) return;
      const city = app.state?.cityView, prov = app.provView?.current;
      if (city) { parked = { kind: 'city', ad: city }; app.closeCity?.({ restore: false }); }
      else if (prov) { parked = { kind: 'prov', ad: prov }; app.closeProvince?.(); }
    } else if (parked) {
      const p = parked; parked = null;
      // 城市视图从百科里的链接切到了别的城市等情况：用户已经打开了新视图，就不再恢复
      if (app.state?.cityView || app.provView?.current) return;
      if (p.kind === 'city') app.openCity?.(p.ad, { fly: false });
      else app.openProvince?.(p.ad, { fly: false });
    }
  };
  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(check); };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
}
