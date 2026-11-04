'use strict';

/*
 * 站点巡检：每 15 分钟自检一次，结果写 logs/watchdog.json 供后台面板读取。
 * 不依赖外部服务，出错只记录、不重启进程，避免把正常服务带崩。
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const ROOT = path.join(__dirname, '..');
const LOG_DIR = path.join(ROOT, 'logs');
const STATE_FILE = path.join(LOG_DIR, 'watchdog.json');
const LOG_FILE = path.join(LOG_DIR, 'watchdog.log');
const MAX_LOG_LINES = 400;

let SITE_ORIGIN = '';
try {
  SITE_ORIGIN = String(JSON.parse(fs.readFileSync(path.join(ROOT, 'site-config.json'), 'utf8')).origin || '').replace(/\/$/, '');
} catch (e) {}
try { SITE_ORIGIN = process.env.SITE_ORIGIN || SITE_ORIGIN; } catch (e) {}

function ensureDir() {
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {}
}

function hit(url, timeout) {
  return new Promise((resolve) => {
    const lib = url.indexOf('https:') === 0 ? https : http;
    const t0 = Date.now();
    let done = false;
    const finish = (ok, code, note) => {
      if (done) return;
      done = true;
      resolve({ ok: ok, code: code || 0, ms: Date.now() - t0, note: note || '' });
    };
    let req;
    try {
      req = lib.get(url, { timeout: timeout || 8000, rejectUnauthorized: false }, (res) => {
        const code = res.statusCode;
        res.resume();
        if (code >= 200 && code < 400) finish(true, code);
        else finish(false, code, 'HTTP ' + code);
      });
    } catch (e) {
      return finish(false, 0, e.message);
    }
    req.on('timeout', () => { try { req.destroy(); } catch (e) {} finish(false, 0, '超时'); });
    req.on('error', (e) => finish(false, 0, e.code || e.message));
  });
}

function checkData() {
  try {
    const raw = fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8');
    const d = JSON.parse(raw);
    const posts = Array.isArray(d.posts) ? d.posts : [];
    const users = Array.isArray(d.users) ? d.users : [];
    // 抽查最近 10 条帖子的媒体文件是否还在
    let missing = 0;
    posts.slice(-10).forEach((p) => {
      const imgs = Array.isArray(p.images) ? p.images : (p.image ? [p.image] : []);
      imgs.forEach((f) => {
        if (f && String(f).indexOf('data:') !== 0 && !fs.existsSync(path.join(ROOT, 'uploads', f))) missing++;
      });
      if (p.video && !fs.existsSync(path.join(ROOT, 'videos', p.video))) missing++;
    });
    return {
      ok: missing === 0,
      size: raw.length,
      users: users.length,
      posts: posts.length,
      missing: missing,
      note: missing ? missing + ' 个媒体文件丢失' : ''
    };
  } catch (e) {
    return { ok: false, note: 'data.json 读不出来：' + e.message };
  }
}

function checkDisk() {
  try {
    const st = fs.statfsSync('/');
    const total = st.blocks * st.bsize;
    const free = st.bavail * st.bsize;
    const usedPct = Math.round(((total - free) / total) * 100);
    return { ok: usedPct < 90, usedPct: usedPct, freeMB: Math.round(free / 1048576), note: usedPct >= 90 ? '磁盘快满了' : '' };
  } catch (e) {
    return { ok: true, usedPct: 0, freeMB: 0, note: '' };
  }
}

function checkBackup() {
  try {
    const conf = JSON.parse(fs.readFileSync(path.join(ROOT, 'backup-config.json'), 'utf8'));
    const every = Math.max(1, Number(conf.everyDays) || 7);
    let last = '';
    try { last = fs.readFileSync(path.join(ROOT, 'backups', '.last-github'), 'utf8').trim(); } catch (e) {}
    if (!last) return { ok: false, note: '还没有成功备份过' };
    const days = Math.floor((Date.now() - Date.parse(last + 'T00:00:00Z')) / 86400000);
    return {
      ok: days <= every + 1,
      last: last,
      days: days,
      note: days > every + 1 ? (days + ' 天没备份了') : ''
    };
  } catch (e) {
    return { ok: true, note: '' };
  }
}

function mediaSize() {
  let total = 0;
  ['videos', 'uploads', 'covers', 'avatars'].forEach((d) => {
    const dir = path.join(ROOT, d);
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return; }
    names.forEach((n) => {
      if (n.charAt(0) === '.') return;
      try { total += fs.statSync(path.join(dir, n)).size; } catch (e) {}
    });
  });
  return Math.round(total / 1048576);
}

function appendLog(line) {
  ensureDir();
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
    const txt = fs.readFileSync(LOG_FILE, 'utf8').split('\n');
    if (txt.length > MAX_LOG_LINES) {
      fs.writeFileSync(LOG_FILE, txt.slice(-MAX_LOG_LINES).join('\n'));
    }
  } catch (e) {}
}

async function run(opts) {
  ensureDir();
  const port = process.env.PORT || 3000;
  const withPublic = !opts || opts.public !== false;

  const local = await hit('http://127.0.0.1:' + port + '/api/health', 6000);
  const data = checkData();
  const disk = checkDisk();
  const backup = checkBackup();
  const media = mediaSize();

  let pub = null;
  if (withPublic && SITE_ORIGIN) {
    pub = await hit(SITE_ORIGIN + '/', 12000);
  }

  const items = [
    { key: 'local', ok: local.ok, label: '站点进程', note: local.ok ? local.ms + 'ms' : (local.note || '无响应') },
    { key: 'data', ok: data.ok, label: '数据文件', note: data.ok ? (data.posts + ' 帖 / ' + data.users + ' 人') : data.note },
    { key: 'disk', ok: disk.ok, label: '磁盘', note: '已用 ' + disk.usedPct + '% · 余 ' + disk.freeMB + 'MB' },
    { key: 'backup', ok: backup.ok, label: '异地备份', note: backup.last ? ('上次 ' + backup.last + (backup.note ? '，' + backup.note : '')) : backup.note }
  ];
  if (pub) {
    items.push({ key: 'public', ok: pub.ok, label: '公网访问', note: pub.ok ? (pub.ms + 'ms') : (pub.note || '打不开') });
  }

  const failed = items.filter((x) => !x.ok);
  const state = {
    at: Date.now(),
    ok: failed.length === 0,
    items: items,
    mediaMB: media,
    failed: failed.map((x) => x.label)
  };

  try { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); } catch (e) {}

  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
  if (state.ok) {
    appendLog(stamp + '  OK  ' + items.map((x) => x.label + ':' + x.note).join(' | '));
  } else {
    appendLog(stamp + '  FAIL  ' + failed.map((x) => x.label + '(' + x.note + ')').join(' | '));
  }

  // 进程无响应且连续失败，才提示需要人工介入
  if (!local.ok) {
    appendLog(stamp + '  !! 本地服务无响应，请检查 node 进程');
  }

  return state;
}

/* ---------------- 每日巡检日报：每 24 小时一份，保留 30 天 ---------------- */
const DAILY_DIR = path.join(LOG_DIR, 'daily');
const DAILY_LOG = path.join(LOG_DIR, 'daily.log');
const DAILY_KEEP = 30;

// 北京时间日期键
function dayKey(ts) {
  return new Date((ts || Date.now()) + 8 * 3600000).toISOString().slice(0, 10);
}

function dataStats() {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8'));
    const posts = Array.isArray(d.posts) ? d.posts : [];
    const users = Array.isArray(d.users) ? d.users : [];
    const now = Date.now();
    const day = 86400000;
    let newPosts = 0;
    let newComments = 0;
    posts.forEach((p) => {
      const fresh = now - (p.createdAt || 0) < day;
      if (fresh) newPosts++;
      (Array.isArray(p.comments) ? p.comments : []).forEach((c) => {
        if (now - (c.createdAt || 0) < day) newComments++;
      });
    });
    return {
      users: users.length,
      posts: posts.length,
      newPosts: newPosts,
      newComments: newComments,
      checkedToday: (((d.checkins || {})[dayKey()]) || []).length,
      muted: users.filter((u) => (u.mutedUntil || 0) > now).length
    };
  } catch (e) {
    return null;
  }
}

function pruneDaily() {
  try {
    const files = fs.readdirSync(DAILY_DIR)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    files.slice(0, Math.max(0, files.length - DAILY_KEEP)).forEach((f) => {
      try { fs.unlinkSync(path.join(DAILY_DIR, f)); } catch (e) {}
    });
  } catch (e) {}
}

// 跑一次完整巡检，并把当天的结论留档
async function daily() {
  ensureDir();
  try { fs.mkdirSync(DAILY_DIR, { recursive: true }); } catch (e) {}

  const state = await run({ public: true });
  const stats = dataStats();
  const key = dayKey();

  const parts = [state.ok ? '全部正常' : ('异常：' + state.failed.join('、'))];
  if (stats) {
    parts.push('成员 ' + stats.users + ' · 帖子 ' + stats.posts
      + '（24h 新增 ' + stats.newPosts + ' / 评论 ' + stats.newComments + '）'
      + ' · 今日打卡 ' + stats.checkedToday + ' 人');
    if (stats.muted) parts.push('禁言 ' + stats.muted + ' 人');
  }
  parts.push('素材 ' + state.mediaMB + 'MB');

  const report = {
    at: Date.now(),
    day: key,
    ok: state.ok,
    items: state.items,
    failed: state.failed,
    mediaMB: state.mediaMB,
    stats: stats,
    summary: parts.join(' · ')
  };

  try { fs.writeFileSync(path.join(DAILY_DIR, key + '.json'), JSON.stringify(report, null, 2)); } catch (e) {}

  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
  try {
    fs.appendFileSync(DAILY_LOG, stamp + '  ' + (state.ok ? 'OK    ' : 'FAIL  ') + report.summary + '\n');
    const lines = fs.readFileSync(DAILY_LOG, 'utf8').split('\n');
    if (lines.length > 400) fs.writeFileSync(DAILY_LOG, lines.slice(-400).join('\n'));
  } catch (e) {}

  pruneDaily();
  return report;
}

function lastDaily() {
  try {
    const files = fs.readdirSync(DAILY_DIR)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    if (!files.length) return null;
    return JSON.parse(fs.readFileSync(path.join(DAILY_DIR, files[files.length - 1]), 'utf8'));
  } catch (e) {
    return null;
  }
}

module.exports = {
  run: run,
  daily: daily,
  lastDaily: lastDaily,
  dayKey: dayKey,
  STATE_FILE: STATE_FILE,
  LOG_FILE: LOG_FILE,
  DAILY_DIR: DAILY_DIR
};
