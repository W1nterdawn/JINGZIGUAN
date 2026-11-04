'use strict';

// 把线上最新的数据拉到本地，用来本地调试（Windows、Mac、Linux 都能用，只要装了 git 和 node）。
//   cd app
//   node scripts/pull-data.js                       # 用 data 分支（每天 04:30 的备份）
//   IMPORT_KEY=导入密钥 node scripts/pull-data.js --live   # 直接从线上拉此刻的数据
// 会覆盖本地的 data.json（旧的先挪到 backups/），图片只补本地没有的。
// 本地改的数据只在本地，不会传回线上；线上数据永远以 Cloudflare 上的为准。

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');
function git(args, opt) { return execFileSync('git', args, Object.assign({ cwd: APP, maxBuffer: 64 * 1024 * 1024 }, opt || {})); }

const LIVE = process.argv.includes('--live');
const SITE = process.env.SITE || 'https://jingziguan.vip';

function saveOld() {
  const f = path.join(APP, 'data.json');
  if (!fs.existsSync(f)) return;
  const bak = path.join(APP, 'backups', 'local-before-pull-' + Date.now() + '.json');
  fs.mkdirSync(path.dirname(bak), { recursive: true });
  fs.copyFileSync(f, bak);
  console.log('本地旧数据已备份到 ' + path.relative(APP, bak));
}
function finish(n) {
  const cfg = path.join(APP, 'site-config.json');
  if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, JSON.stringify({ origin: '' }, null, 2));
  const d = JSON.parse(fs.readFileSync(path.join(APP, 'data.json'), 'utf8'));
  console.log('拉好了：' + d.users.length + ' 人、' + d.posts.length + ' 条帖子，新图片 ' + n + ' 张。现在可以 node server.js');
}

if (LIVE) {
  const key = process.env.IMPORT_KEY;
  if (!key) { console.error('要带导入密钥：IMPORT_KEY=… node scripts/pull-data.js --live'); process.exit(1); }
  (async () => {
    const r = await fetch(SITE + '/__export', { headers: { 'x-import-key': key } });
    if (!r.ok) { console.error('线上返回 ' + r.status + '（密钥不对？）'); process.exit(1); }
    const e = await r.json();
    JSON.parse(e.data);
    saveOld();
    fs.writeFileSync(path.join(APP, 'data.json'), e.data);
    const URLP = { avatars: 'avatar', covers: 'cover', uploads: 'img' };
    let n = 0;
    for (const f of e.media) {
      const dir = f.split('/')[0], name = f.slice(dir.length + 1);
      const dst = path.join(APP, f);
      if (!URLP[dir] || fs.existsSync(dst)) continue;
      const m = await fetch(SITE + '/' + URLP[dir] + '/' + name, { headers: { 'x-import-key': key } });
      if (!m.ok) { console.log('图片取不到：' + f + '（' + m.status + '）'); continue; }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, Buffer.from(await m.arrayBuffer()));
      n++;
    }
    finish(n);
  })().catch((err) => { console.error(err.message); process.exit(1); });
  return;
}

try {
  git(['fetch', '-q', 'origin', 'data'], { stdio: 'inherit' });
} catch (e) {
  console.error('拉不到 data 分支：确认已经 git clone 了仓库，并且 GitHub 上「数据备份」工作流跑过至少一次');
  process.exit(1);
}

saveOld();
const dataFile = path.join(APP, 'data.json');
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

finish(n);
