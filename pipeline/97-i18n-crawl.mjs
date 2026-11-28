// 运行时缺译词条收集：有些界面句子由数据按规则拼出（城市证据行、规则说明…），静态提取看不到。
// 本脚本用无头 Chrome 以英文打开本地站点，逐个打开全部城市视图、省视图、顾问、百科各页、排行榜、游戏，
// 读取 i18n.js 记录的缺译键（globalThis.__i18nMiss），写入 i18n/_runtime_keys.json；
// 随后 node pipeline/96-i18n.mjs 会把它们并入待译词条。
// 用法：先 node serve.mjs 5197，再 node pipeline/97-i18n-crawl.mjs [http://localhost:5197/]
//       Chrome 路径可用环境变量 CHROME 指定。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../lib/grid.mjs';

const BASE = process.argv[2] || 'http://localhost:5197/';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9600 + Math.floor(Math.random() * 90);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'chinaciv-crawl-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let list; for (let i = 0; i < 80; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (list.length) break; } catch { } await sleep(200); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: BASE + '?lang=en' }); await sleep(8000);
const out = await ev(`(async () => {
  const a = window.__app, w = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  document.querySelector('#help-splash .hs-go')?.click();
  const civ = await a.store.layer('civ');
  const cities = (civ.cities || []).map((c) => c.adcode ?? c.ad ?? c.id).filter(Boolean);
  for (const ad of cities) { try { await a.openCity(ad, { fly: false }); await w(60); for (const tb of $$('.cv-tabs button')) { tb.click(); await w(15); } } catch { } }
  a.closeCity?.({ restore: false });
  for (const ad of Object.keys(a.store.grid.provinces)) { try { a.openProvince(+ad, { fly: false }); await w(120); } catch { } }
  a.closeProvince?.();
  try { a.openAdvisors?.(); await w(1500); for (const b of $$('#advisors [data-seat], #advisors .adv-seat, #advisors button')) { b.click(); await w(40); } } catch { }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  try { $('#btn-almanac').click(); await w(1500); for (const tab of $$('#modal [data-tab], #modal nav button, #modal .alm-nav button')) { tab.click(); await w(400); } a.closeModal(); } catch { }
  for (const lv of ['prov', 'city']) { try { a.openRankings(lv, 'pop', 'desc'); await w(800); } catch { } }
  for (const L of a.LENSES.filter((L) => L.available())) { try { await a.setLens(L); } catch { } }
  return [...(globalThis.__i18nMiss || [])];
})()`);
chrome.kill();
// 与已有清单合并（已译的键不会再出现在缺译集合里，覆盖会把它们丢掉）
const file = path.join(ROOT, 'i18n/_runtime_keys.json');
const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
const keys = [...new Set([...prev, ...(out || [])])].sort();
fs.writeFileSync(path.join(ROOT, 'i18n/_runtime_keys.json'), JSON.stringify(keys, null, 1) + '\n');
console.log('本次缺译', (out || []).length, '；清单共', keys.length, '→ i18n/_runtime_keys.json');
process.exit(0);
