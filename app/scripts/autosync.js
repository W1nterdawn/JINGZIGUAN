'use strict';

// 源码自动同步：改完代码 90 秒内推到 GitHub，项目断掉也能随时续上。
// 由 server.js 启动时挂上，环境变量 AUTOSYNC=0 可关闭。
// 只在源码真的变了才推，两次推送至少间隔 2 分钟，避免打爆 GitHub 限流。

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WATCH = ['server.js', 'world.js', 'package.json', 'README.md', 'public', 'scripts'];
const TICK_MS = 90 * 1000;
const MIN_GAP = 120 * 1000;

let pushSource = null;
try { pushSource = require('./push-source'); } catch (e) { pushSource = null; }

function walk(abs, out) {
  let st;
  try { st = fs.statSync(abs); } catch (e) { return; }
  if (st.isDirectory()) {
    let names = [];
    try { names = fs.readdirSync(abs); } catch (e) { return; }
    names.forEach(function (n) {
      if (n === 'node_modules' || n === '.git' || /\.(zip|log)$/.test(n)) return;
      walk(path.join(abs, n), out);
    });
    return;
  }
  out.push(abs + ':' + st.size + ':' + Math.round(st.mtimeMs));
}

function fingerprint() {
  const out = [];
  WATCH.forEach(function (w) { walk(path.join(ROOT, w), out); });
  out.sort();
  return require('crypto').createHash('md5').update(out.join('|')).digest('hex');
}

function start(opts) {
  // 现在代码走 git：本地改完 git push main，Cloudflare 自动部署。自动推源码默认关掉，要用设 AUTOSYNC=1
  if (process.env.AUTOSYNC !== '1') {
    console.log('[autosync] 已关闭（要开设 AUTOSYNC=1）');
    return;
  }
  if (!pushSource || typeof pushSource.run !== 'function') return;

  let last = fingerprint();
  let lastPush = 0;
  let busy = false;
  let fails = 0;
  let retry = 0;

  console.log('[autosync] 已启动，源码变更后自动推送到 GitHub');

  function sync() {
    busy = true;
    const snap = fingerprint();
    pushSource.run().then(function (r) {
      last = snap;
      lastPush = Date.now();
      fails = 0;
      retry = 0;
      if (r && r.ok) {
        console.log('[autosync] 已同步 ' + r.files + ' 个文件 · ' + String(r.commit).slice(0, 7));
      }
    }).catch(function (e) {
      const msg = String((e && e.message) || '');
      // 和手动 push-source 撞车了：HEAD 已经往前走，隔几秒拿新 HEAD 再推一次
      if (/not a fast forward|fast forward/i.test(msg) && retry < 2) {
        retry++;
        console.log('[autosync] 与手动推送撞车，' + (4 * retry) + ' 秒后重试');
        setTimeout(function () { busy = false; sync(); }, 4000 * retry);
        return;
      }
      fails++;
      retry = 0;
      console.log('[autosync] 同步失败（第 ' + fails + ' 次）：' + msg);
    }).then(function () {
      if (!retry) busy = false;
    });
  }

  setInterval(function () {
    if (busy) return;
    const now = fingerprint();
    if (now === last) return;
    if (Date.now() - lastPush < MIN_GAP) return;
    sync();
  }, TICK_MS).unref();
}

module.exports = { start, fingerprint };
