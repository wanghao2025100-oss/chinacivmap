// 顶栏语言切换：🌐 按钮 + 下拉菜单（选中后记住并重新载入页面，地址栏里的视图状态保留）
import { LANGS, LANG, setLang, t } from './i18n.js';

export function install(app) {
  const cur = LANGS.find((L) => L.code === LANG);
  const b = document.createElement('button');
  b.id = 'btn-lang'; b.className = 'topbtn'; b.type = 'button';
  b.title = cur.label + ' · ' + t('切换语言') + ' / Language'; // 窄屏只显示 🌐 图标时，语言名在 title 里 b.setAttribute('aria-label', 'Language / ' + t('语言'));
  b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
  b.innerHTML = `<span class="tb-ic" aria-hidden="true">🌐</span><span class="tb-l">${cur.label}</span>`;
  const menu = document.createElement('div');
  menu.id = 'lang-menu'; menu.className = 'lang-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
  menu.innerHTML = LANGS.map((L) => `<button type="button" role="menuitemradio" lang="${L.html}" aria-checked="${L.code === LANG}" data-code="${L.code}">${L.label}</button>`).join('');
  const style = document.createElement('style');
  style.textContent = `.lang-menu{position:fixed;z-index:60;display:flex;flex-direction:column;min-width:140px;padding:4px;border:1px solid var(--gold);border-radius:6px;background:linear-gradient(#24344a,#151f2c);box-shadow:0 6px 20px rgba(0,0,0,.5)}
.lang-menu button{all:unset;cursor:pointer;padding:6px 12px;border-radius:4px;color:var(--gold-bright,#f5d68a);font:14px var(--font,sans-serif)}
.lang-menu button:hover,.lang-menu button:focus-visible{background:rgba(245,210,122,.14)}
.lang-menu button[aria-checked="true"]{background:rgba(245,210,122,.22);font-weight:700}
.lang-menu button[aria-checked="true"]::before{content:"✓ "}`;
  document.head.appendChild(style);
  document.body.appendChild(menu);
  const close = () => { menu.hidden = true; b.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    const r = b.getBoundingClientRect();
    menu.hidden = false; b.setAttribute('aria-expanded', 'true');
    const w = menu.offsetWidth;
    menu.style.top = r.bottom + 4 + 'px';
    menu.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.right - w)) + 'px';
    menu.querySelector('[aria-checked="true"]')?.focus();
  };
  b.onclick = (e) => { e.stopPropagation(); menu.hidden ? open() : close(); };
  menu.onclick = (e) => { const x = e.target.closest('button[data-code]'); if (!x) return; close(); if (x.dataset.code !== LANG) setLang(x.dataset.code); };
  menu.onkeydown = (e) => {
    const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  };
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) close(); });
  // Esc 先关语言菜单：在捕获阶段处理，抢在城市 / 省视图自己的 Esc 监听之前
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); b.focus(); } }, true);
  const share = document.querySelector('#btn-share');
  document.querySelector('.top-actions').insertBefore(b, share);
}
