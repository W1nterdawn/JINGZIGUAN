'use strict';

// 从 GitHub 仓库 app/ 把源码拉回本地（本地改完 → 云端上线 的那一步）。
// 只覆盖源码，绝不碰 data.json、uploads/、avatars/、covers/、backup-config.json。
// 拉之前会自动把当前源码快照到 backups/src-时间戳/。
//
// 用法：
//   node scripts/pull-source.js          拉回来并覆盖
//   node scripts/pull-source.js --dry    只看有哪些文件不一样

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONF_FILE = path.join(ROOT, 'backup-config.json');
const API = 'https://api.github.com';
const PREFIX = 'app/';
const DRY = process.argv.indexOf('--dry') >= 0;

// 这些永远不从远端覆盖：数据、配置、用户上传
const GUARD = [
  'data.json', 'backup-config.json', 'site-config.json',
  'site-config.example.json', 'README.md'
];
const GUARD_DIR = ['backups/', 'uploads/', 'videos/', 'avatars/', 'covers/', 'node_modules/'];

function loadConf() {
  try { return JSON.parse(fs.readFileSync(CONF_FILE, 'utf8')); } catch (e) { return null; }
}

function stamp() {
  const d = new Date(Date.now() + 8 * 3600000);
  // 2026-11-04T05:26:12Z -> 2026-11-04-0526
  return d.toISOString().slice(0, 16).replace('T', '-').replace(':', '');
}

async function gh(token, method, url) {
  const res = await fetch(API + url, {
    method: method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'salon-pull-source'
    }
  });
  const text = await res.text();
  if (!res.ok) throw new Error(method + ' ' + url + ' -> ' + res.status + ' ' + text.slice(0, 160));
  return JSON.parse(text);
}

function md5(buf) {
  return require('crypto').createHash('md5').update(buf).digest('hex');
}

function allowed(rel) {
  if (rel.indexOf('..') >= 0) return false;
  if (GUARD.indexOf(rel) >= 0) return false;
  for (const d of GUARD_DIR) if (rel.indexOf(d) === 0) return false;
  return /\.(js|json|html|css|svg|png|jpg|jpeg|webp|webmanifest|md|txt|ico)$/i.test(rel);
}

function backupSrc() {
  const dir = path.join(ROOT, 'backups', 'src-' + stamp());
  fs.mkdirSync(dir, { recursive: true });
  ['server.js', 'world.js', 'public', 'scripts'].forEach(function (t) {
    const abs = path.join(ROOT, t);
    if (!fs.existsSync(abs)) return;
    fs.cpSync(abs, path.join(dir, t), { recursive: true });
  });
  return dir;
}

async function run() {
  const conf = loadConf();
  if (!conf) return { ok: false, skipped: true, reason: '未配置 backup-config.json' };

  const parts = String(conf.repo).split('/');
  const owner = parts[0];
  const repo = parts[1];
  const branch = conf.branch || 'main';
  const token = conf.token;

  const refData = await gh(token, 'GET', `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
  const headSha = refData.object.sha;
  const commit = await gh(token, 'GET', `/repos/${owner}/${repo}/git/commits/${headSha}`);
  const tree = await gh(token, 'GET', `/repos/${owner}/${repo}/git/trees/${commit.tree.sha}?recursive=1`);

  const files = (tree.tree || []).filter(function (t) {
    return t.type === 'blob' && t.path.indexOf(PREFIX) === 0 && allowed(t.path.slice(PREFIX.length));
  });

  const changed = [];
  const added = [];
  const same = [];
  const skip = [];

  // 先把要覆盖的文件全下载下来比对，有变化才动手；动手之前先快照旧源码，出问题能回滚
  const todo = [];
  for (const f of files) {
    const rel = f.path.slice(PREFIX.length);
    const abs = path.join(ROOT, rel);
    if (!allowed(rel)) { skip.push(rel); continue; }
    const blob = await gh(token, 'GET', `/repos/${owner}/${repo}/git/blobs/${f.sha}`);
    const buf = Buffer.from(blob.content || '', blob.encoding === 'base64' ? 'base64' : 'utf8');
    const old = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
    if (old && md5(old) === md5(buf)) { same.push(rel); continue; }
    (old ? changed : added).push(rel);
    todo.push({ abs: abs, buf: buf });
  }

  let snap = null;
  if (!DRY && todo.length) {
    snap = backupSrc();
    todo.forEach(function (t) {
      fs.mkdirSync(path.dirname(t.abs), { recursive: true });
      fs.writeFileSync(t.abs, t.buf);
    });
  }

  return {
    ok: true, dry: DRY, commit: headSha.slice(0, 7),
    changed: changed, added: added, same: same.length, snapshot: snap
  };
}

module.exports = { run };

if (require.main === module) {
  run()
    .then(function (r) {
      if (r.skipped) return console.log('跳过：' + r.reason);
      const head = r.dry ? '【预览，未写入】' : '【已写入】';
      console.log(head + ' 远端 commit ' + r.commit);
      console.log('  更新 ' + r.changed.length + ' 个：' + (r.changed.join(', ') || '无'));
      console.log('  新增 ' + r.added.length + ' 个：' + (r.added.join(', ') || '无'));
      console.log('  相同 ' + r.same + ' 个');
      if (r.snapshot) console.log('  改动前快照：' + r.snapshot);
      if (!r.dry && (r.changed.length || r.added.length)) {
        console.log('\n下一步：重启服务 node server.js（或重启当前进程）');
      }
    })
    .catch(function (e) {
      console.error('拉取失败：' + e.message);
      process.exit(1);
    });
}
