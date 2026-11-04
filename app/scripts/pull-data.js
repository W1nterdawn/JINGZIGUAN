'use strict';

// 把线上最新的数据拉到本地，用来本地调试（Windows、Mac、Linux 都能用，只要装了 git 和 node）。
//   cd app
//   node scripts/pull-data.js
// 数据来自仓库的 data 分支（GitHub 工作流每天从线上备份过去）。会覆盖本地的 data.json 和图片，旧的先挪到 backups/。
// 本地改的数据只在本地，不会传回线上；线上数据永远以 Cloudflare 上的为准。

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');
function git(args, opt) { return execFileSync('git', args, Object.assign({ cwd: APP, maxBuffer: 64 * 1024 * 1024 }, opt || {})); }

try {
  git(['fetch', '-q', 'origin', 'data'], { stdio: 'inherit' });
} catch (e) {
  console.error('拉不到 data 分支：确认已经 git clone 了仓库，并且 GitHub 上「数据备份」工作流跑过至少一次');
  process.exit(1);
}

// 先把本地原来的数据挪开，别直接覆盖
const dataFile = path.join(APP, 'data.json');
if (fs.existsSync(dataFile)) {
  const bak = path.join(APP, 'backups', 'local-before-pull-' + Date.now() + '.json');
  fs.mkdirSync(path.dirname(bak), { recursive: true });
  fs.copyFileSync(dataFile, bak);
  console.log('本地旧数据已备份到 ' + path.relative(APP, bak));
}
fs.writeFileSync(dataFile, git(['show', 'origin/data:latest.json']));

// 图片：media/avatars → avatars/，media/covers → covers/，media/uploads → uploads/
let n = 0;
const list = git(['ls-tree', '-r', '--name-only', '--full-tree', 'origin/data', 'media']).toString().split('\n').filter(Boolean);
for (const f of list) {
  const rel = f.replace(/^media\//, '');
  const dst = path.join(APP, rel);
  if (fs.existsSync(dst)) continue;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, git(['show', 'origin/data:' + f]));
  n++;
}

// 本地跑不要按正式域名处理
const cfg = path.join(APP, 'site-config.json');
if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, JSON.stringify({ origin: '' }, null, 2));

const d = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
console.log('拉好了：' + d.users.length + ' 人、' + d.posts.length + ' 条帖子，新图片 ' + n + ' 张。现在可以 node server.js');
