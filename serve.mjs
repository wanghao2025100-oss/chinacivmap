// 本地静态服务器：node serve.mjs [port]  → http://localhost:5178/
// 与线上（Cloudflare Pages）一致：文本类文件按 Accept-Encoding 用 brotli / gzip 压缩（压缩结果按文件修改时间缓存）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

// SITE_ROOT=dist/site 可预览构建产物（带版本号）；缺省为 web/
const ROOT = process.env.SITE_ROOT ? path.resolve(process.env.SITE_ROOT) : path.join(path.dirname(fileURLToPath(import.meta.url)), 'web');
const PORT = +(process.argv[2] || process.env.PORT || 5178);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

const ZCACHE = new Map();
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const ae = String(req.headers['accept-encoding'] || ''), enc = !/^(image|font)\//.test(type) && buf.length > 1024 ? (/\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : null) : null;
    const head = { 'Content-Type': type, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
    if (!enc) { res.writeHead(200, head); return res.end(buf); }
    const mt = fs.statSync(file).mtimeMs, ck = file + '|' + enc, hit = ZCACHE.get(ck);
    let body = hit && hit.mt === mt ? hit.body : null;
    if (!body) { body = enc === 'br' ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.gzipSync(buf); ZCACHE.set(ck, { mt, body }); }
    res.writeHead(200, { ...head, 'Content-Encoding': enc }); res.end(body);
  });
}).listen(PORT, () => console.log(`chinaciv on http://localhost:${PORT}/`));
