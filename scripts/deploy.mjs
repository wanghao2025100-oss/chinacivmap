// 一键部署：自动生成版本号 → 构建 dist/site → 部署到 Vercel 与 Cloudflare Pages（同一个版本号）
//
// 用法：node scripts/deploy.mjs            （= npm run deploy）
//   --only=vercel | --only=cloudflare      只部署其中一个
//   --dry                                  只构建，不部署
//
// 需要：已登录的 vercel 与 wrangler（npx 自动下载）；Vercel 项目信息取自 web/.vercel/project.json（本地，不进仓库）。
// 发布目录里不含点文件（.vercel、.env.local 等），所以项目 ID 通过环境变量 VERCEL_ORG_ID / VERCEL_PROJECT_ID 传给 vercel。
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from './build-web.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const only = (args.find((a) => a.startsWith('--only=')) || '').split('=')[1] || '';
const dry = args.includes('--dry');

const { VER, OUT } = build();
if (dry) process.exit(0);
const run = (cmd, opts = {}) => { console.log('\n$ ' + cmd); execSync(cmd, { stdio: 'inherit', cwd: ROOT, ...opts }); };

if (!only || only === 'vercel') {
  const pj = path.join(ROOT, 'web/.vercel/project.json');
  if (!fs.existsSync(pj)) { console.error('缺少 web/.vercel/project.json：先在 web/ 里运行一次 npx vercel link'); process.exit(1); }
  const { orgId, projectId } = JSON.parse(fs.readFileSync(pj, 'utf8'));
  run(`npx --yes vercel@latest deploy "${OUT}" --prod --yes`, { env: { ...process.env, VERCEL_ORG_ID: orgId, VERCEL_PROJECT_ID: projectId } });
}
if (!only || only === 'cloudflare') {
  for (const branch of ['main', 'preview']) run(`npx --yes wrangler@latest pages deploy "${OUT}" --project-name chinaciv --branch ${branch} --commit-dirty=true`);
}
console.log(`\n部署完成：版本 ${VER}。验证：curl -s https://www.chinacivmap.com/version.txt`);
