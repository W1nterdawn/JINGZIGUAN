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
  if (process.env.AUTOSYNC === '0') {
    console.log('[autosync] 已关闭（AUTOSYNC=0）');
    return;
  }
  if (!pushSource || typeof pushSource.run !== 'function') return;

  let last = fingerprint();
  let lastPush = 0;
  let busy = false;
  let fails = 0;

  console.log('[autosync] 已启动，源码变更后自动推送到 GitHub');

  setInterval(function () {
    if (busy) return;
    const now = fingerprint();
    if (now === last) return;
    if (Date.now() - lastPush < MIN_GAP) return;

    busy = true;
    pushSource.run().then(function (r) {
      last = now;
      lastPush = Date.now();
      fails = 0;
      if (r && r.ok) {
        console.log('[autosync] 已同步 ' + r.files + ' 个文件 · ' + String(r.commit).slice(0, 7));
      }
    }).catch(function (e) {
      fails++;
      console.log('[autosync] 同步失败（第 ' + fails + ' 次）：' + e.message);
    }).then(function () {
      busy = false;
    });
  }, TICK_MS).unref();
}

module.exports = { start, fingerprint };
