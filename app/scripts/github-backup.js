'use strict';

// 把 data.json、avatars、uploads、covers 打包成一个 zip，提交到你的 GitHub 私有仓库。
//
// 配置：在项目根目录建 backup-config.json
//   {
//     "repo": "你的用户名/仓库名",
//     "token": "github_pat_xxx",
//     "branch": "main",
//     "everyDays": 7,   // 每几天备份一次
//     "keep": 8         // 仓库里保留几份
//   }
//
// 手动执行：node scripts/github-backup.js        （强制立即备份）
//           node scripts/github-backup.js --test  （只看配置与连通性，不写入）
// 自动执行：服务里每小时检查一次，到了间隔就跑一次

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CONF_FILE = path.join(ROOT, 'backup-config.json');
const MARK_FILE = path.join(ROOT, 'backups', '.last-github');
const TOKEN_FILE = path.join(ROOT, 'backups', '.token-expiry');
const API = 'https://api.github.com';

// GitHub 返回的过期时间长这样：2026-12-03 04:47:18 UTC
function parseGhDate(s) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*UTC$/i.exec(String(s || '').trim());
  if (m) return m[1] + 'T' + m[2] + 'Z';
  return String(s || '').trim();
}

let expiryCache = null;
function noteExpiry(iso) {
  if (!iso || iso === expiryCache) return;
  expiryCache = iso;
  try {
    fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
    fs.writeFileSync(TOKEN_FILE, iso);
  } catch (e) {}
}

// 返回 token 到期信息：{ at, daysLeft }，无限期 token 为 { at: null }
function tokenExpiry() {
  let iso = expiryCache;
  if (!iso) {
    try { iso = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch (e) { iso = ''; }
  }
  if (!iso) return { at: null, daysLeft: null };
  const t = Date.parse(iso);
  if (!isFinite(t)) return { at: null, daysLeft: null };
  return { at: iso, daysLeft: Math.floor((t - Date.now()) / 86400000) };
}

function loadConf() {
  try {
    const c = JSON.parse(fs.readFileSync(CONF_FILE, 'utf8'));
    if (!c || !c.repo || !c.token) return null;
    if (String(c.repo).indexOf('/') < 0) return null;
    return c;
  } catch (e) {
    return null;
  }
}

function today() {
  const d = new Date();
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

async function gh(token, method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'salon-backup',
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  const exp = res.headers.get('github-authentication-token-expiration');
  if (exp) noteExpiry(parseGhDate(exp));
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  if (!res.ok) {
    const msg = data && data.message ? data.message : text.slice(0, 200);
    const err = new Error(method + ' ' + url + ' -> ' + res.status + ' ' + msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function pack() {
  const tmp = path.join('/tmp', 'salon-backup.zip');
  // GitHub 单文件 100MB 上限，base64 后还会膨胀，这里保守卡 60MB
  const LIMIT = 60 * 1024 * 1024;
  function build(dirs) {
    try { fs.unlinkSync(tmp); } catch (e) {}
    const targets = ['data.json'];
    dirs.forEach((d) => {
      if (fs.existsSync(path.join(ROOT, d))) targets.push(d);
    });
    execFileSync('zip', ['-qr', tmp].concat(targets).concat(['-x', 'videos/.tmp/*']), { cwd: ROOT });
    return fs.statSync(tmp).size;
  }
  let size = build(['avatars', 'uploads', 'covers', 'videos']);
  if (size > LIMIT) {
    console.warn('[backup] 含视频 ' + (size / 1048576).toFixed(0) + 'MB 太大，本次跳过视频');
    size = build(['avatars', 'uploads', 'covers']);
  }
  if (size > LIMIT) {
    console.warn('[backup] 图片太多，只备份资料和头像');
    size = build(['avatars']);
  }
  const buf = fs.readFileSync(tmp);
  fs.unlinkSync(tmp);
  return buf;
}

function lastBackup() {
  try { return fs.readFileSync(MARK_FILE, 'utf8').trim(); } catch (e) { return ''; }
}

// 距上次备份过了几天；从没备份过返回 Infinity
function daysSinceLast(day) {
  const last = lastBackup();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last)) return Infinity;
  return Math.floor((Date.parse(day) - Date.parse(last)) / 86400000);
}

async function run(opts) {
  const force = opts && opts.force;
  const conf = loadConf();
  if (!conf) {
    return { ok: false, skipped: true, reason: '未配置 backup-config.json' };
  }

  const day = today();
  const every = Math.max(1, Number(conf.everyDays) || 1);
  if (!force) {
    const gap = daysSinceLast(day);
    if (gap < every) {
      return {
        ok: true,
        skipped: true,
        reason: '距上次备份 ' + gap + ' 天，每 ' + every + ' 天一次'
      };
    }
  }

  const parts = String(conf.repo).split('/');
  const owner = parts[0];
  const repo = parts[1];
  const branch = conf.branch || 'main';
  const keep = Math.max(1, Number(conf.keep) || 7);
  const name = 'salon-' + day + '.zip';
  const token = conf.token;

  const buf = pack();

  // 0. 先确认仓库存在，避免报出难懂的 404
  try {
    await gh(token, 'GET', `/repos/${owner}/${repo}`);
  } catch (e) {
    if (e.status === 404) {
      throw new Error(`访问不到 ${owner}/${repo}：仓库还没创建，或这个 token 没有被授权访问它。请到 GitHub 的 token 设置里把该仓库加进授权范围（Contents 需为 Read and write）。`);
    }
    throw e;
  }

  // 1. 取当前分支的最新提交
  let headSha = null;
  let baseTree = null;
  try {
    const ref = await gh(token, 'GET', `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    headSha = ref.object.sha;
    const commit = await gh(token, 'GET', `/repos/${owner}/${repo}/git/commits/${headSha}`);
    baseTree = commit.tree.sha;
  } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e;
    // 仓库还没有任何提交，走初始化流程
  }

  // 2. 上传 zip 为一个 blob
  const blob = await gh(token, 'POST', `/repos/${owner}/${repo}/git/blobs`, {
    content: buf.toString('base64'),
    encoding: 'base64'
  });

  // 3. 列出已有备份，决定要删哪些
  const treeEntries = [{ path: `backups/${name}`, mode: '100644', type: 'blob', sha: blob.sha }];
  if (baseTree) {
    try {
      const tree = await gh(token, 'GET',
        `/repos/${owner}/${repo}/git/trees/${baseTree}?recursive=1`);
      const olds = (tree.tree || [])
        .filter((t) => /^backups\/salon-\d{4}-\d{2}-\d{2}\.zip$/.test(t.path))
        .map((t) => t.path.slice(8))
        .sort();
      const keepList = olds.filter((f) => f !== name).slice(-(keep - 1));
      const drop = olds.filter((f) => f !== name && keepList.indexOf(f) < 0);
      drop.forEach((f) => {
        treeEntries.push({ path: 'backups/' + f, mode: '100644', type: 'blob', sha: null });
      });
    } catch (e) {}
  }

  // 4. 新 tree
  const treeBody = { tree: treeEntries };
  if (baseTree) treeBody.base_tree = baseTree;
  const newTree = await gh(token, 'POST', `/repos/${owner}/${repo}/git/trees`, treeBody);

  // 5. 新 commit
  const commitBody = {
    message: 'backup ' + day + ' (' + (buf.length / 1024).toFixed(1) + ' KB)',
    tree: newTree.sha
  };
  if (headSha) commitBody.parents = [headSha];
  const newCommit = await gh(token, 'POST', `/repos/${owner}/${repo}/git/commits`, commitBody);

  // 6. 移动分支指针
  if (headSha) {
    await gh(token, 'PATCH', `/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      sha: newCommit.sha,
      force: false
    });
  } else {
    await gh(token, 'POST', `/repos/${owner}/${repo}/git/refs`, {
      ref: 'refs/heads/' + branch,
      sha: newCommit.sha
    });
  }

  try {
    fs.mkdirSync(path.dirname(MARK_FILE), { recursive: true });
    fs.writeFileSync(MARK_FILE, day);
  } catch (e) {}

  return {
    ok: true,
    day: day,
    size: buf.length,
    commit: newCommit.sha.slice(0, 7),
    next: '每 ' + every + ' 天一次',
    token: tokenExpiry()
  };
}

// 轻量探一次，只为了拿到 token 到期时间的响应头
async function probeToken() {
  const conf = loadConf();
  if (!conf) throw new Error('未配置');
  const [owner, repo] = String(conf.repo).split('/');
  try {
    await gh(conf.token, 'GET', `/repos/${owner}/${repo}`);
  } catch (e) {
    if (!expiryCache) throw e;
  }
  return tokenExpiry();
}

// 只检查配置与连通性，不写仓库
async function check() {
  const conf = loadConf();
  if (!conf) throw new Error('未配置 backup-config.json');
  const parts = String(conf.repo).split('/');
  const owner = parts[0];
  const repo = parts[1];
  const branch = conf.branch || 'main';
  let info;
  try {
    info = await gh(conf.token, 'GET', `/repos/${owner}/${repo}`);
  } catch (e) {
    if (e.status === 404) {
      throw new Error(`访问不到 ${owner}/${repo}：仓库还没创建，或这个 token 没有被授权访问它`);
    }
    throw e;
  }
  let files = [];
  try {
    const ref = await gh(conf.token, 'GET', `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    const tree = await gh(conf.token, 'GET',
      `/repos/${owner}/${repo}/git/trees/${ref.object.sha}?recursive=1`);
    files = (tree.tree || [])
      .filter((t) => /^backups\/salon-\d{4}-\d{2}-\d{2}\.zip$/.test(t.path))
      .map((t) => t.path.slice(8))
      .sort();
  } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e;
  }
  return {
    repo: info.full_name,
    priv: !!info.private,
    branch: branch,
    days: Math.max(1, Number(conf.everyDays) || 1),
    keep: Math.max(1, Number(conf.keep) || 8),
    last: lastBackup() || '(无)',
    files: files,
    token: tokenExpiry()
  };
}

module.exports = { run, check, loadConf, today, daysSinceLast, tokenExpiry, probeToken };

if (require.main === module) {
  const test = process.argv.indexOf('--test') > -1;
  const task = test ? check() : run({ force: true });
  task
    .then((r) => {
      if (test) {
        console.log('仓库：' + r.repo + (r.priv ? '（私有）' : '（公开！建议改为私有）'));
        console.log('分支：' + r.branch + ' · 每 ' + r.days + ' 天备份 · 保留 ' + r.keep + ' 份');
        console.log('上次备份：' + r.last);
        console.log('仓库内已有 ' + r.files.length + ' 份：' + (r.files.join(', ') || '无'));
        if (r.token && r.token.daysLeft !== null) {
          console.log('token 有效期至 ' + r.token.at.slice(0, 10) + '，还剩 ' + r.token.daysLeft + ' 天' +
            (r.token.daysLeft <= 7 ? '  ← 快到期了' : ''));
        }
        return;
      }
      if (r.skipped) console.log('跳过：' + r.reason);
      else console.log(`已备份 ${r.day} · ${(r.size / 1024).toFixed(1)} KB · commit ${r.commit}`);
    })
    .catch((e) => {
      console.error('备份失败：' + e.message);
      process.exit(1);
    });
}
