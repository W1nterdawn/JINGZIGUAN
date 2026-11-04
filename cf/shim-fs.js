// Cloudflare 上的「文件系统」：server.js 照常用 fs 读写 data.json、头像、图片，
// 这里把这些读写落到 Durable Object 的同步存储（SQLite KV）里。
// public/ 下的网页文件只放内存（每次启动从静态资源里取），不进存储。
// 只实现了 server.js 和 scripts 里真正用到的那几个函数。

const mem = new Map();          // 路径 -> Uint8Array（内存缓存 + 只读的网页文件）
let kv = null;                  // ctx.storage.kv，Town 启动时注入

let mirror = null;             // 媒体文件（头像、图片、视频）同步一份到 R2，Worker 直接从 R2 发
export function __attach(storageKv) { kv = storageKv; }
export function __mirror(fn) { mirror = fn; }
const MEDIA = /^\/app\/(avatars|covers|uploads|videos)\/[^/]+$/;
export function __putMemory(p, buf) { mem.set(norm(p), toU8(buf)); }

function norm(p) { return String(p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, ''); }
function isMemOnly(p) { return p.indexOf('/app/public/') === 0; }
function toU8(v) {
  if (v instanceof Uint8Array) return v;
  if (typeof v === 'string') return new TextEncoder().encode(v);
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return new Uint8Array(v);
}
function enoent(p) {
  const e = new Error("ENOENT: no such file or directory, '" + p + "'");
  e.code = 'ENOENT';
  return e;
}

function get(p) {
  p = norm(p);
  if (mem.has(p)) return mem.get(p);
  if (!kv || isMemOnly(p)) return undefined;
  const v = kv.get('f:' + p);
  if (v === undefined) return undefined;
  const u = toU8(v);
  mem.set(p, u);
  return u;
}
function put(p, data) {
  p = norm(p);
  const u = toU8(data);
  mem.set(p, u);
  if (kv && !isMemOnly(p)) kv.put('f:' + p, u);
  if (mirror && MEDIA.test(p)) mirror('put', p.slice(5), u);
}
function del(p) {
  p = norm(p);
  mem.delete(p);
  if (kv) kv.delete('f:' + p);
  if (mirror && MEDIA.test(p)) mirror('del', p.slice(5));
}
function list(dir) {
  dir = norm(dir) + '/';
  const names = new Set();
  function add(full) {
    if (full.indexOf(dir) !== 0) return;
    const rest = full.slice(dir.length);
    if (rest && rest.indexOf('/') < 0) names.add(rest);
  }
  mem.forEach(function (_, k) { add(k); });
  if (kv) for (const [k] of kv.list({ prefix: 'f:' + dir })) add(k.slice(2));
  return Array.from(names);
}
function asOut(u, enc) {
  const b = Buffer.from(u.buffer, u.byteOffset, u.byteLength);
  return enc ? b.toString(typeof enc === 'string' ? enc : enc.encoding || 'utf8') : b;
}

export function readFileSync(p, enc) {
  const u = get(p);
  if (u === undefined) throw enoent(p);
  return asOut(u, enc);
}
export function writeFileSync(p, data) { put(p, data); }
export function appendFileSync(p, data) {
  const old = get(p) || new Uint8Array(0);
  const add = toU8(data);
  const u = new Uint8Array(old.length + add.length);
  u.set(old); u.set(add, old.length);
  put(p, u);
}
export function existsSync(p) { return get(p) !== undefined || list(p).length > 0; }
export function mkdirSync() {}
export function renameSync(a, b) {
  const u = get(a);
  if (u === undefined) throw enoent(a);
  put(b, u); del(a);
}
export function copyFileSync(a, b) {
  const u = get(a);
  if (u === undefined) throw enoent(a);
  put(b, u);
}
export function unlinkSync(p) { del(p); }
export function rmSync(p) { del(p); }
export function readdirSync(p) { return list(p); }
export function statSync(p) {
  const u = get(p);
  if (u !== undefined) return { size: u.length, isFile: () => true, isDirectory: () => false, mtimeMs: 0, mtime: new Date(0) };
  if (list(p).length) return { size: 0, isFile: () => false, isDirectory: () => true, mtimeMs: 0, mtime: new Date(0) };
  throw enoent(p);
}
export function cpSync() {}

function later(fn) { setTimeout(fn, 0); }
export function readFile(p, enc, cb) {
  if (typeof enc === 'function') { cb = enc; enc = null; }
  later(function () {
    try { cb(null, readFileSync(p, enc)); } catch (e) { cb(e); }
  });
}
export function writeFile(p, data, enc, cb) {
  if (typeof enc === 'function') cb = enc;
  later(function () { try { put(p, data); cb && cb(null); } catch (e) { cb && cb(e); } });
}
export function unlink(p, cb) { later(function () { del(p); cb && cb(null); }); }
export function stat(p, cb) { later(function () { try { cb(null, statSync(p)); } catch (e) { cb(e); } }); }

// 流：只够 serveVideo / 视频上传用（Cloudflare 上视频关着，这里只是别崩）
export function createReadStream(p, opt) {
  return {
    pipe: function (res) {
      try {
        let b = readFileSync(p);
        if (opt && opt.start != null) b = b.subarray(opt.start, (opt.end == null ? b.length - 1 : opt.end) + 1);
        res.end(b);
      } catch (e) { res.end(); }
      return res;
    },
    on: function () { return this; }
  };
}
export function createWriteStream(p) {
  const parts = [];
  return {
    write: function (c) { parts.push(toU8(c)); return true; },
    end: function () { put(p, Buffer.concat(parts.map(function (u) { return Buffer.from(u); }))); },
    on: function () { return this; },
    once: function () { return this; },
    destroy: function () {}
  };
}

export const promises = {
  readFile: async function (p, enc) { return readFileSync(p, enc); },
  writeFile: async function (p, d) { put(p, d); }
};

export default {
  __attach, __mirror, __putMemory, readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, renameSync, copyFileSync,
  unlinkSync, rmSync, readdirSync, statSync, cpSync, readFile, writeFile, unlink, stat, createReadStream, createWriteStream, promises
};
