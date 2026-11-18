'use strict';

// 本地冒烟测试：把 app/ 复制到临时目录（带上 data.json），在随机端口起一份，
// 打几个关键接口确认能跑，然后关掉、删掉临时目录。
// 你正在用的 app/data.json 一个字都不会改，线上更是碰不到。
//
//   cd app
//   node scripts/smoke.js          # 跑一遍
//   node scripts/smoke.js --keep   # 出问题时保留临时目录，方便进去看日志
//
// 只覆盖"能起来、主要页面能打开"。业务规则用 npm test，Cloudflare 适配层见 MAINTAIN.md。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
const DATA = path.join(APP, 'data.json');
const KEEP = process.argv.includes('--keep');
const SKIP = new Set(['node_modules', 'tests', 'backups', 'logs', 'videos', 'node_modules']);
const SKIP_FILES = /^(README|data-migrated|migrate-report)/i;

if (!fs.existsSync(DATA)) {
  console.error('没有 app/data.json：先跑 node scripts/pull-data.js 拉一份数据再来');
  process.exit(1);
}

const PORT = 3300 + Math.floor(Math.random() * 500);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jzg-smoke-'));

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (SKIP.has(name)) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d);
    else if (!SKIP_FILES.test(name)) fs.copyFileSync(s, d);
  }
}

const checks = [];
function ok(name, extra) { checks.push({ name, pass: true, extra }); console.log('  ok   ' + name + (extra ? ' · ' + extra : '')); }
function bad(name, why) { checks.push({ name, pass: false, why }); console.log('  FAIL ' + name + ' · ' + why); }

async function get(pathname) {
  const r = await fetch('http://127.0.0.1:' + PORT + pathname, { headers: { accept: '*/*' } });
  return { status: r.status, text: await r.text() };
}

async function main() {
  console.log('复制源码到 ' + tmp);
  copyDir(APP, tmp);

  const child = spawn(process.execPath, ['server.js'], {
    cwd: tmp,
    env: Object.assign({}, process.env, { PORT: String(PORT), AUTOSYNC: '0' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (b) => { output += b.toString(); });
  child.stderr.on('data', (b) => { output += b.toString(); });

  const stop = () => { try { child.kill(); } catch (e) {} };
  process.on('exit', stop);

  let up = false;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) break;
    try {
      const r = await get('/api/health');
      if (r.status === 200) { up = true; break; }
    } catch (e) {}
    await new Promise((res) => setTimeout(res, 500));
  }
  if (!up) {
    console.log('服务没起来，进程输出：\n' + output.slice(-2000));
    bad('启动', '端口 ' + PORT + ' 上没有 /api/health');
    return 1;
  }

  try {
    const health = await get('/api/health');
    let j = null;
    try { j = JSON.parse(health.text); } catch (e) {}
    j && j.ok ? ok('/api/health', j.users + ' 人 / ' + j.posts + ' 帖') : bad('/api/health', health.status + ' ' + health.text.slice(0, 120));

    const index = await get('/');
    index.status === 200 && index.text.includes('荆紫关')
      ? ok('/ 首页', (index.text.length / 1024).toFixed(0) + 'KB')
      : bad('/ 首页', index.status + '，' + (index.text.includes('荆紫关') ? '内容不对' : '没看到站点名'));

    const town = await get('/api/town');
    town.status === 200 && town.text.length > 1000 ? ok('/api/town 小镇快照', (town.text.length / 1024 / 1024).toFixed(1) + 'MB') : bad('/api/town', town.status + '');

    const posts = await get('/api/posts');
    posts.status === 401 ? ok('/api/posts 未登录要 401', '正常') : bad('/api/posts', '期望 401，实际 ' + posts.status);

    const manifest = await get('/manifest.webmanifest');
    manifest.status === 200 ? ok('/manifest.webmanifest') : bad('/manifest.webmanifest', manifest.status + '');

    const setup = await get('/api/setup');
    setup.status === 200 ? ok('/api/setup 站点配置') : bad('/api/setup', setup.status + '');
  } finally {
    stop();
    process.removeListener('exit', stop);
    // Windows 上进程刚接到 kill 时文件还锁着，等它真的退出、再重试删
    await new Promise((res) => {
      if (child.exitCode !== null) return res();
      child.once('exit', res);
      setTimeout(res, 3000);
    });
    if (KEEP) console.log('临时目录留着：' + tmp);
    else {
      for (let i = 0; i < 5; i++) {
        try { fs.rmSync(tmp, { recursive: true, force: true }); break; }
        catch (e) { await new Promise((res) => setTimeout(res, 400)); }
      }
    }
  }

  const failed = checks.filter((c) => !c.pass);
  console.log(failed.length ? '\n' + failed.length + ' 项没过' : '\n全部通过（' + checks.length + ' 项）');
  return failed.length ? 1 : 0;
}

main().then((code) => { process.exitCode = code; }).catch((e) => {
  console.error(e && e.stack || e);
  process.exitCode = 1;
});
