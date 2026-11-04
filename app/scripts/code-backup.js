'use strict';

// 把「代码」打包推到 GitHub（和数据备份 salon-*.zip 分开存）。
// 只打包源码，绝不包含 token、data.json、上传的图片视频。
//
// 手动执行：node scripts/code-backup.js
// 自动执行：服务每天凌晨检查一次（见 server.js 的定时任务）

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CONF_FILE = path.join(ROOT, 'backup-config.json');
const API = 'https://api.github.com';
const KEEP = 6;

function loadConf() {
  try { return JSON.parse(fs.readFileSync(CONF_FILE, 'utf8')); } catch (e) { return null; }
}

function today() {
  const d = new Date(Date.now() + 8 * 3600000);
  return d.toISOString().slice(0, 10);
}

async function gh(token, method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'salon-code-backup',
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) {}
  if (!res.ok) {
    const msg = data && data.message ? data.message : text.slice(0, 200);
    const err = new Error(method + ' ' + url + ' -> ' + res.status + ' ' + msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function pack() {
  const tmp = path.join('/tmp', 'salon-code.zip');
  try { fs.unlinkSync(tmp); } catch (e) {}
  const targets = ['server.js', 'package.json', 'package-lock.json', 'site-config.json', 'public', 'scripts'];
  const exclude = [
    'backup-config.json', 'data.json', 'backups/*', 'uploads/*', 'videos/*',
    'avatars/*', 'covers/*', 'node_modules/*', '*.log', '*.zip'
  ];
  const args = ['-qr', tmp].concat(targets);
  exclude.forEach((x) => args.push('-x', x));
  execFileSync('zip', args, { cwd: ROOT });
  const buf = fs.readFileSync(tmp);
  fs.unlinkSync(tmp);
  return buf;
}

async function run() {
  const conf = loadConf();
  if (!conf) return { ok: false, skipped: true, reason: '未配置 backup-config.json' };

  const parts = String(conf.repo).split('/');
  const owner = parts[0];
  const repo = parts[1];
  const branch = conf.branch || 'main';
  const token = conf.token;
  const day = today();
  const name = 'salon-code-' + day + '.zip';
  const buf = pack();

  let headSha = null;
  let baseTree = null;
  try {
    const ref = await gh(token, 'GET', `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    headSha = ref.object.sha;
    const commit = await gh(token, 'GET', `/repos/${owner}/${repo}/git/commits/${headSha}`);
    baseTree = commit.tree.sha;
  } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e;
  }

  const blob = await gh(token, 'POST', `/repos/${owner}/${repo}/git/blobs`, {
    content: buf.toString('base64'),
    encoding: 'base64'
  });

  const entries = [{ path: `code/${name}`, mode: '100644', type: 'blob', sha: blob.sha }];
  if (baseTree) {
    try {
      const tree = await gh(token, 'GET', `/repos/${owner}/${repo}/git/trees/${baseTree}?recursive=1`);
      const olds = (tree.tree || [])
        .filter((t) => /^code\/salon-code-\d{4}-\d{2}-\d{2}\.zip$/.test(t.path))
        .map((t) => t.path.slice(5))
        .sort();
      const keepList = olds.filter((f) => f !== name).slice(-(KEEP - 1));
      olds.filter((f) => f !== name && keepList.indexOf(f) < 0).forEach((f) => {
        entries.push({ path: 'code/' + f, mode: '100644', type: 'blob', sha: null });
      });
    } catch (e) {}
  }

  const treeBody = { tree: entries };
  if (baseTree) treeBody.base_tree = baseTree;
  const newTree = await gh(token, 'POST', `/repos/${owner}/${repo}/git/trees`, treeBody);

  const commitBody = {
    message: 'code ' + day + ' (' + (buf.length / 1024).toFixed(1) + ' KB)',
    tree: newTree.sha
  };
  if (headSha) commitBody.parents = [headSha];
  const newCommit = await gh(token, 'POST', `/repos/${owner}/${repo}/git/commits`, commitBody);

  if (headSha) {
    await gh(token, 'PATCH', `/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      sha: newCommit.sha, force: false
    });
  } else {
    await gh(token, 'POST', `/repos/${owner}/${repo}/git/refs`, {
      ref: 'refs/heads/' + branch, sha: newCommit.sha
    });
  }

  return { ok: true, day: day, size: buf.length, commit: newCommit.sha.slice(0, 7), file: name };
}

module.exports = { run };

if (require.main === module) {
  run()
    .then((r) => {
      if (r.skipped) console.log('跳过：' + r.reason);
      else console.log(`代码已备份 ${r.day} · ${(r.size / 1024).toFixed(1)} KB · ${r.file} · commit ${r.commit}`);
    })
    .catch((e) => {
      console.error('代码备份失败：' + e.message);
      process.exit(1);
    });
}
