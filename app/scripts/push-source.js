'use strict';

// 把「源码目录」推到 GitHub 仓库的 app/ 下，让本地能直接 git clone 出可运行目录。
// 和 code-backup.js（往 code/ 丢 zip）互补：那个是存档，这个是可编辑的工作副本。
//
// 手动执行：node scripts/push-source.js
// 只推源码，绝不包含 token、data.json、上传的图片视频。

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONF_FILE = path.join(ROOT, 'backup-config.json');
const API = 'https://api.github.com';
const PREFIX = 'app/';

const TARGETS = ['server.js', 'world.js', 'package.json', 'package-lock.json', 'README.md', 'public', 'scripts'];
const SKIP = [
  'backup-config.json', 'data.json', 'site-config.json',
  'node_modules', 'backups', 'uploads', 'videos', 'avatars', 'covers'
];

function loadConf() {
  try { return JSON.parse(fs.readFileSync(CONF_FILE, 'utf8')); } catch (e) { return null; }
}

async function gh(token, method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'salon-push-source',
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

// 收集要推的文件，返回 [{ path: 'app/public/index.html', abs: '/…' }]
function collect() {
  const out = [];
  function walk(abs, rel) {
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      fs.readdirSync(abs).forEach(function (name) {
        if (SKIP.indexOf(name) >= 0) return;
        if (/\.zip$|\.log$|\.DS_Store$/.test(name)) return;
        walk(path.join(abs, name), rel ? rel + '/' + name : name);
      });
      return;
    }
    if (!st.size || st.size > 20 * 1024 * 1024) return;
    out.push({ path: PREFIX + rel, abs: abs });
  }
  TARGETS.forEach(function (t) {
    const abs = path.join(ROOT, t);
    if (!fs.existsSync(abs)) return;
    if (SKIP.indexOf(t) >= 0) return;
    walk(abs, t);
  });
  return out;
}

async function run() {
  const conf = loadConf();
  if (!conf) return { ok: false, skipped: true, reason: '未配置 backup-config.json' };

  const parts = String(conf.repo).split('/');
  const owner = parts[0];
  const repo = parts[1];
  const branch = conf.branch || 'main';
  const token = conf.token;

  const files = collect();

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

  // 真实 site-config.json 不推（含线上域名），给一份本地用示例
  files.push({ path: PREFIX + 'site-config.example.json', text: '{\n  "origin": ""\n}\n' });

  // 逐个上传 blob
  const entries = [];
  for (const f of files) {
    if (f.text) {
      const blob = await gh(token, 'POST', `/repos/${owner}/${repo}/git/blobs`, {
        content: Buffer.from(f.text).toString('base64'),
        encoding: 'base64'
      });
      entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
      continue;
    }
    const buf = fs.readFileSync(f.abs);
    const blob = await gh(token, 'POST', `/repos/${owner}/${repo}/git/blobs`, {
      content: buf.toString('base64'),
      encoding: 'base64'
    });
    entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  // 清掉 app/ 下这次不再存在的旧文件
  if (baseTree) {
    try {
      const tree = await gh(token, 'GET', `/repos/${owner}/${repo}/git/trees/${baseTree}?recursive=1`);
      const now = new Set(entries.map((e) => e.path));
      (tree.tree || []).forEach(function (t) {
        if (t.type !== 'blob') return;
        if (t.path.indexOf(PREFIX) !== 0) return;
        if (now.has(t.path)) return;
        entries.push({ path: t.path, mode: '100644', type: 'blob', sha: null });
      });
    } catch (e) {}
  }

  const treeBody = { tree: entries };
  if (baseTree) treeBody.base_tree = baseTree;
  const newTree = await gh(token, 'POST', `/repos/${owner}/${repo}/git/trees`, treeBody);

  const commitBody = {
    message: 'source sync: ' + files.length + ' files',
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

  return { ok: true, files: files.length, commit: newCommit.sha };
}

module.exports = { run };

if (require.main === module) {
  run()
    .then(function (r) {
      if (r.skipped) console.log('跳过：' + r.reason);
      else console.log(`源码已推送到 ${PREFIX} · ${r.files} 个文件 · commit ${r.commit.slice(0, 7)}`);
    })
    .catch(function (e) {
      console.error('推送失败：' + e.message);
      process.exit(1);
    });
}
