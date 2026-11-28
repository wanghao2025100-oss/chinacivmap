// 构建发布目录：web/ → dist/site/，给所有静态资源引用加上同一个缓存版本号 ?v=<版本>
//
// 用法：node scripts/build-web.mjs        （deploy.mjs 会先调用它）
//
// 版本号自动生成，不要手改：git 短哈希（如 bf48795）；工作区有未提交改动时再加构建时间（如 bf48795-20261128T1130）。
//
// 改写范围（整条依赖链用同一个版本号，同一模块只会有一个 URL，不会被加载成两份）：
//   index.html / 404.html：js/main.js（script 与 modulepreload）、style.css、css/*.css、data/*.json 的 preload
//   js/*.js：静态 import（from './x.js'）、动态 import('./x.js') 与 import(`./${name}.js`)、
//            动态插入的样式表 'css/x.css'、数据请求 'data/….json' 与 `data/layers/${id}.json`
//   style.css / css/*.css：url("fonts/…")
// 改写后逐个文件检查：还有没带版本号的引用就报错退出（否则长缓存会让这个文件一直是旧的）。
//
// 缓存策略（dist/site/_headers 给 Cloudflare Pages，dist/site/vercel.json 给 Vercel）：
//   index.html、404.html、/ → no-cache, must-revalidate（每次都向服务器确认，部署后立刻拿到新版本号）
//   js/、css/、data/、fonts/、style.css → 一年 + immutable（URL 带版本号，版本一变就是新地址）
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'web');
const OUT = path.join(ROOT, 'dist', 'site');
// 不发布：点文件（.vercel、.env.local 等）、不再使用的字体
const SKIP = (name) => name.startsWith('.') || name === 'noto-serif-sc-600.woff2';

export function makeVersion() {
  const git = (c) => execSync(c, { cwd: ROOT, encoding: 'utf8' }).trim();
  let v = git('git rev-parse --short HEAD');
  if (git('git status --porcelain -- web')) { // web/ 有未提交改动：加构建时间，避免同一哈希对应不同内容
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    v += `-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}`;
  }
  return v;
}

export function build(VER = makeVersion()) {
  const q = `?v=${VER}`;
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = [];
  const copy = (a, b) => {
    fs.mkdirSync(b, { recursive: true });
    for (const e of fs.readdirSync(a, { withFileTypes: true })) {
      if (SKIP(e.name)) continue;
      const s = path.join(a, e.name), d = path.join(b, e.name);
      if (e.isDirectory()) copy(s, d); else { fs.copyFileSync(s, d); files.push(d); }
    }
  };
  copy(SRC, OUT);
  const rel = (f) => path.relative(OUT, f).split(path.sep).join('/');
  const edit = (f, fn) => { const s = fs.readFileSync(f, 'utf8'); const t = fn(s); if (t !== s) fs.writeFileSync(f, t); };

  // ---- HTML ----
  for (const f of files.filter((x) => x.endsWith('.html'))) edit(f, (s) => s
    .replace(/((?:href|src)=")((?:js\/[\w-]+\.js)|(?:style\.css)|(?:css\/[\w-]+\.css)|(?:data\/[\w/.-]+\.json))(")/g, `$1$2${q}$3`)
    .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="chinaciv-version" content="${VER}">`));

  // ---- JS ----
  for (const f of files.filter((x) => x.endsWith('.js'))) edit(f, (s) => s
    // './x.js' 与 "./x.js"（静态 / 动态 import，含注释里的同名字符串，无害）
    .replace(/(['"])(\.\/[\w-]+\.js)\1/g, `$1$2${q}$1`)
    // import(`./${name}.js`)
    .replace(/`(\.\/\$\{[\w.]+\}\.js)`/g, `\`$1${q}\``)
    // 'css/x.css'（动态插入的样式表、按 href 查重的选择器）
    .replace(/(['"`])(css\/[\w-]+\.css)\1/g, `$1$2${q}$1`)
    .replace(/(href=")(css\/[\w-]+\.css)(")/g, `$1$2${q}$3`)
    // 'data/….json' 与 `data/layers/${id}.json`
    .replace(/(['"`])(data\/[\w/${}.-]+\.json)\1/g, `$1$2${q}$1`));

  // ---- CSS：字体 ----
  for (const f of files.filter((x) => x.endsWith('.css'))) edit(f, (s) => s.replace(/url\("(fonts\/[\w.-]+\.woff2)"\)/g, `url("$1${q}")`));

  // ---- 检查：不允许残留没带版本号的引用 ----
  const bad = [];
  const RULES = [
    [/(['"`])\.\/[\w-]+\.js\1/g, '.js'], [/`\.\/\$\{[\w.]+\}\.js`/g, '动态 import'],
    [/(['"`])css\/[\w-]+\.css\1/g, '.css'], [/(['"`])data\/[\w/${}.-]+\.json\1/g, '数据'],
    [/(?:href|src)="(?:js\/[\w-]+\.js|style\.css|css\/[\w-]+\.css|data\/[\w/.-]+\.json)"/g, 'HTML 引用'],
    [/url\("fonts\/[\w.-]+\.woff2"\)/g, '字体'],
  ];
  for (const f of files.filter((x) => /\.(js|html|css)$/.test(x))) {
    const s = fs.readFileSync(f, 'utf8');
    for (const [re, what] of RULES) for (const m of s.matchAll(re)) bad.push(`${rel(f)}：${what} ${m[0]}`);
  }
  // 版本号确实写进去了
  const idx = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8'), main = fs.readFileSync(path.join(OUT, 'js/main.js'), 'utf8');
  if (!idx.includes(`js/main.js${q}`)) bad.push('index.html：js/main.js 没有版本号');
  if (!main.includes(`./\${name}.js${q}`)) bad.push('js/main.js：动态 import 没有版本号');
  if (bad.length) { console.error('构建失败：以下引用没有版本号\n' + bad.join('\n')); process.exit(1); }

  // ---- 缓存头 ----
  const LONG = 'public, max-age=31536000, immutable', REVAL = 'no-cache, must-revalidate';
  fs.writeFileSync(path.join(OUT, '_headers'), [
    '# 由 scripts/build-web.mjs 生成：页面每次向服务器确认；带 ?v=版本号 的静态资源长缓存', '',
    ...['/', '/index.html', '/404.html'].flatMap((p) => [p, `  Cache-Control: ${REVAL}`]),
    ...['/js/*', '/css/*', '/data/*', '/fonts/*', '/style.css'].flatMap((p) => [p, `  Cache-Control: ${LONG}`]), '',
  ].join('\n'));
  fs.writeFileSync(path.join(OUT, 'vercel.json'), JSON.stringify({
    headers: [
      ...['/', '/index.html', '/404.html'].map((source) => ({ source, headers: [{ key: 'Cache-Control', value: REVAL }] })),
      ...['/js/(.*)', '/css/(.*)', '/data/(.*)', '/fonts/(.*)', '/style.css'].map((source) => ({ source, headers: [{ key: 'Cache-Control', value: LONG }] })),
    ],
  }, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, 'version.txt'), VER + '\n');
  console.log(`dist/site 构建完成：版本 ${VER}，${files.length} 个文件`);
  return { VER, OUT };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) build();
