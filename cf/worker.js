// 入口：网页静态文件走 Cloudflare 静态资源；头像、图片、视频直接从 R2 发（带边缘缓存）；
// 接口、首页、分享页交给 Town。大文件不经过 Town，页面接口不会被拖慢。
import { Town } from './town.js';
export { Town };

// 这些路径要经过 server.js：接口、首页（注入分享码）、分享页
const DYNAMIC = /^\/(api\/|u\/|p\/|__import$|__backup$|manifest\.webmanifest$|index\.html$|$)/;
// 媒体：网址前缀 -> R2 里的目录
const MEDIA = { avatar: 'avatars', cover: 'covers', img: 'uploads', video: 'videos' };
const MAX_VIDEO = 60 * 1024 * 1024;

function town(env) { return env.TOWN.get(env.TOWN.idFromName('jingziguan')); }
// 刚部署完，Town 可能还是旧实例（旧代码没有新加的方法）。带上本版本的部署时间去敲一下，
// 旧实例看到比自己新就退出；再调一次就是新代码了
function verHeaders(env, h) {
  const out = new Headers(h || undefined);
  if (env.VERSION && env.VERSION.timestamp) out.set('x-worker-ts', env.VERSION.timestamp);
  return out;
}
async function kick(env) {
  try { await town(env).fetch(new Request('https://town.local/api/health', { headers: verHeaders(env) })); } catch (e) {}
}
async function rpc(env, fn) {
  try { return await fn(town(env)); } catch (e) {
    // 只有「旧实例没这个方法 / 实例刚重启」才重试，别的错误照常抛出去
    if (!/not implement|abort|新版本|reset|connection lost|Durable Object/i.test(String(e && e.message))) throw e;
    await kick(env);
    return fn(town(env));
  }
}
// 当前部署版本：每次部署自动变。页面和脚本地址都带上它，脚本就能长期缓存
function appVer(env) { return (env.VERSION && env.VERSION.id) ? String(env.VERSION.id).slice(0, 12) : ''; }
// 网页：首页加载的两个脚本带上版本号，并告诉页面自己是哪一版（进小镇前用来比对线上版本，降低新旧混用的风险）
async function stampPage(res, env) {
  const v = appVer(env), type = res.headers.get('Content-Type') || '';
  if (!v || type.indexOf('text/html') !== 0) return res;
  let html = await res.text();
  html = html.replace(/(src="\/(?:townicons|townmusic)\.js)"/g, '$1?v=' + v + '"')
    .replace('</head>', '<script>window.__APPV=' + JSON.stringify(v) + '</script>\n</head>');
  const h = new Headers(res.headers); h.delete('Content-Length'); h.set('X-App-Version', v);
  return new Response(html, { status: res.status, statusText: res.statusText, headers: h });
}
// 接口响应带上线上版本，页面据此判断自己是不是旧页面
function stampVer(res, env) {
  const v = appVer(env);
  if (!v) return res;
  const out = new Response(res.body, res);
  out.headers.set('X-App-Version', v);
  return out;
}
async function toTown(request, env) {
  const req = new Request(request, { headers: verHeaders(env, request.headers) });
  let res;
  try { res = await town(env).fetch(req); } catch (e) {
    // 旧实例刚退出：读请求重试一次；写请求的内容已经发出去了，让页面重试
    if (request.method === 'GET' || request.method === 'HEAD') res = await town(env).fetch(new Request(request, { headers: verHeaders(env, request.headers) }));
    else return json(503, { error: '小镇刚更新，请再试一次' });
  }
  if (res.status === 101 || res.webSocket) return res;
  return (res.headers.get('Content-Type') || '').indexOf('text/html') === 0 ? stampPage(res, env) : stampVer(res, env);
}
function json(code, obj) {
  return new Response(JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
function typeOf(name) {
  const ext = name.split('.').pop().toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }[ext] || 'application/octet-stream';
}

// 头像、封面、帖子图片、视频是群里的内容：登录的人才能看（GitHub 备份工作流带身份令牌也行）。
// 同一个 cookie 一分钟内只问 Town 一次
const seen = new Map();
async function mediaAllowed(request, env) {
  const cookie = request.headers.get('cookie') || '';
  if (/salon_session=/.test(cookie)) {
    const hit = seen.get(cookie);
    if (hit && hit.at > Date.now() - 60000) return hit.ok;
    let ok = false;
    try { ok = !!(await rpc(env, (t) => t.who(cookie))); } catch (e) { ok = false; }
    if (seen.size > 500) seen.clear();
    seen.set(cookie, { ok: ok, at: Date.now() });
    if (ok) return true;
  }
  if (env.IMPORT_KEY && request.headers.get('x-import-key') === env.IMPORT_KEY) return true;   // 维护时拉线上数据
  const auth = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return !!(auth && await githubOk(auth).catch(() => false));
}

// 先看边缘缓存，再看 R2，最后从 Town 的存储里补（顺手写进 R2）
async function serveMedia(request, env, ctx, kind, name) {
  if (!(await mediaAllowed(request, env))) {
    return new Response('login required', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const res = await serveMediaRaw(request, env, ctx, kind, name);
  // 浏览器自己可以长期缓存，但别让中间的公共缓存存下来
  const out = new Response(res.body, res);
  if (out.headers.has('Cache-Control')) out.headers.set('Cache-Control', 'private, max-age=31536000, immutable');
  return out;
}
async function serveMediaRaw(request, env, ctx, kind, name) {
  if (!/^[A-Za-z0-9_-]{1,40}\.(png|jpe?g|webp|gif|mp4|jpg)$/.test(name)) return new Response('not found', { status: 404 });
  const key = MEDIA[kind] + '/' + name;
  const isVideo = kind === 'video' && /\.mp4$/.test(name);
  const cache = caches.default;
  const ranged = request.headers.has('range');
  if (!ranged) {
    const hit = await cache.match(request);
    if (hit) return hit;
  }
  const headers = new Headers({ 'Content-Type': typeOf(name), 'Cache-Control': 'public, max-age=31536000, immutable', 'Accept-Ranges': 'bytes' });
  let obj = env.MEDIA ? await env.MEDIA.get(key, ranged ? { range: request.headers } : undefined) : null;
  if (!obj && !isVideo) {
    // 老图片还没进 R2：从 Town 拿，补进去。刚部署完旧实例还没换新代码时，退回让 Town 自己发
    let buf;
    try { buf = await rpc(env, (t) => t.media(key)); } catch (e) { return toTown(request, env); }
    if (!buf) return new Response('not found', { status: 404 });
    if (env.MEDIA) ctx.waitUntil(env.MEDIA.put(key, buf, { httpMetadata: { contentType: typeOf(name) } }));
    const res = new Response(buf, { headers: headers });
    ctx.waitUntil(cache.put(request, res.clone()));
    return res;
  }
  if (!obj) return new Response('not found', { status: 404 });
  if (obj.range && ranged) {
    const r = obj.range, start = r.offset || 0, end = (r.length != null ? start + r.length : obj.size) - 1;
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + obj.size);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(obj.body, { status: 206, headers: headers });
  }
  headers.set('Content-Length', String(obj.size));
  const res = new Response(obj.body, { headers: headers });
  if (!isVideo) ctx.waitUntil(cache.put(request, res.clone()));
  return res;
}

// 背景音乐（公有领域录音，放在 R2 的 music/ 下）：谁都能听，支持拖动（Range），浏览器长期缓存
async function serveMusic(request, env, ctx, name) {
  if (!env.MEDIA) return new Response('not found', { status: 404 });
  const ranged = request.headers.has('range');
  const obj = await env.MEDIA.get('music/' + name, ranged ? { range: request.headers } : undefined);
  if (!obj) return new Response('not found', { status: 404 });
  const headers = new Headers({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'Accept-Ranges': 'bytes' });
  if (obj.range && ranged) {
    const r = obj.range, start = r.offset || 0, end = (r.length != null ? start + r.length : obj.size) - 1;
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + obj.size);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(request.method === 'HEAD' ? null : obj.body, { status: 206, headers: headers });
  }
  headers.set('Content-Length', String(obj.size));
  return new Response(request.method === 'HEAD' ? null : obj.body, { headers: headers });
}

// 视频直传：验身份 -> 原样存进 R2 -> 在 Town 登记。不转码，手机拍的 mp4 / mov 直接播
async function uploadVideo(request, env) {
  let me;
  try { me = await rpc(env, (t) => t.who(request.headers.get('cookie') || '')); } catch (e) { return json(503, { error: '小镇刚更新，过一分钟再传' }); }
  if (!me) return json(401, { error: '请先登录' });
  if (me.muted) return json(403, { error: '你正在禁言中，暂时不能发视频' });
  const len = Number(request.headers.get('content-length') || 0);
  if (!len) return json(411, { error: '上传失败，请重试' });
  if (len > MAX_VIDEO) return json(413, { error: '视频超过 60MB，剪短一点' });
  if (len < 2048) return json(400, { error: '这个文件没有内容' });
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, '0')).join('');
  const id = 'v_' + hex;
  await env.MEDIA.put('videos/' + id + '.mp4', request.body, { httpMetadata: { contentType: request.headers.get('content-type') || 'video/mp4' } });
  await rpc(env, (t) => t.videoAdd(id, me.id, len));
  return json(200, { ok: true, id: id, needPoster: true });
}

// 背景音乐上传（只有管理员）：mp3 原样存进 R2 的 music/，再到 Town 登记场景和名字
async function uploadMusic(request, env, url) {
  let me;
  try { me = await rpc(env, (t) => t.who(request.headers.get('cookie') || '')); } catch (e) { return json(503, { error: '小镇刚更新，过一分钟再传' }); }
  if (!me) return json(401, { error: '请先登录' });
  if (!me.admin) return json(403, { error: '只有管理员能传背景音乐' });
  const len = Number(request.headers.get('content-length') || 0);
  if (!len) return json(411, { error: '上传失败，请重试' });
  if (len > 15 * 1024 * 1024) return json(413, { error: '曲子超过 15MB' });
  if (len < 2048) return json(400, { error: '这个文件没有内容' });
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, '0')).join('');
  const id = 'u-' + hex;
  await env.MEDIA.put('music/' + id + '.mp3', request.body, { httpMetadata: { contentType: 'audio/mpeg' } });
  const ok = await rpc(env, (t) => t.musicAdd(id, url.searchParams.get('scene') || '', url.searchParams.get('name') || '', me.id));
  if (!ok) { await env.MEDIA.delete('music/' + id + '.mp3'); return json(403, { error: '登记失败' }); }
  return json(200, { ok: true, id: id });
}

// 视频封面：手机浏览器截第一帧传上来
async function uploadPoster(request, env, id) {
  let me;
  try { me = await rpc(env, (t) => t.who(request.headers.get('cookie') || '')); } catch (e) { return json(503, { error: '小镇刚更新，过一分钟再传' }); }
  if (!me) return json(401, { error: '请先登录' });
  const len = Number(request.headers.get('content-length') || 0);
  if (!len || len > 2 * 1024 * 1024) return json(400, { error: '封面太大' });
  if (!(await rpc(env, (t) => t.videoPoster(id, me.id)))) return json(404, { error: '视频不在了，请重新上传' });
  await env.MEDIA.put('videos/' + id + '.jpg', request.body, { httpMetadata: { contentType: 'image/jpeg' } });
  return json(200, { ok: true });
}

/* ---------------- 数据导出（给 GitHub 工作流每天备份） ----------------
 * 不存任何密钥：工作流向 GitHub 要一张身份令牌（OIDC），这里用 GitHub 的公钥验签，
 * 确认是 JINGZIGUAN 这个仓库发来的才给数据。认仓库的数字 ID，不认名字：改用户名、改仓库名都不影响，
 * 旧名字被别人注册走也冒充不了。手动导出也可以带导入密钥。
 */
const OIDC_ISS = 'https://token.actions.githubusercontent.com';
const OIDC_AUD = 'jingziguan-export';
const REPO_ID = '1443825329'; // gh api repos/<用户名>/JINGZIGUAN --jq .id
let jwks = null, jwksAt = 0;
function b64u(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
async function githubOk(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return false;
  const head = JSON.parse(new TextDecoder().decode(b64u(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(b64u(parts[1])));
  if (claims.iss !== OIDC_ISS || claims.aud !== OIDC_AUD || String(claims.repository_id) !== REPO_ID) return false;
  if (!(claims.exp * 1000 > Date.now())) return false;
  if (!jwks || Date.now() - jwksAt > 3600000) {
    jwks = (await (await fetch(OIDC_ISS + '/.well-known/jwks')).json()).keys;
    jwksAt = Date.now();
  }
  const jwk = jwks.find((k) => k.kid === head.kid);
  if (!jwk || head.alg !== 'RS256') return false;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
}
// 高德 Web 服务转发（只给维护用：要带导入密钥）。高德的 key 不写在代码里：
// 维护会话的网络代理在发往本站的请求里带上 X-Amap-Key，这里拼到高德的网址上转发。只放行查地点、地址、路线、行政区这类只读接口
const AMAP_OK = /^\/(v3\/(place\/(text|around|detail)|geocode\/(geo|regeo)|direction\/(walking|driving)|config\/district)|v5\/place\/(text|around))$/;
async function amapProxy(request, env, url) {
  const key = request.headers.get('x-import-key');
  if (!(env.IMPORT_KEY && key === env.IMPORT_KEY)) return new Response('forbidden', { status: 403 });
  const ak = request.headers.get('x-amap-key') || '';
  if (!ak) return json(400, { error: '没有高德 key' });
  const sub = url.pathname.slice('/__amap'.length);
  if (!AMAP_OK.test(sub)) return json(400, { error: '这个高德接口不放行' });
  const q = new URLSearchParams(url.search); q.set('key', ak);
  const r = await fetch('https://restapi.amap.com' + sub + '?' + q.toString());
  return new Response(await r.text(), { status: r.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function exportData(request, env) {
  const auth = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const key = request.headers.get('x-import-key');
  const ok = (env.IMPORT_KEY && key === env.IMPORT_KEY) || (auth && await githubOk(auth).catch(() => false));
  if (!ok) return new Response('forbidden', { status: 403 });
  return json(200, await rpc(env, (t) => t.exportData()));
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    // 让缓存了旧上市规则的页面走既有的整页刷新流程。
    if (p === '/api/stock' && url.searchParams.get('ui') !== '6') {
      return stampVer(new Response('<p>商号股已更新，请刷新页面。</p>', {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
      }), env);
    }
    if (p === '/__export' && request.method === 'GET') return exportData(request, env);
    if (p.startsWith('/__amap/') && request.method === 'GET') return amapProxy(request, env, url);
    if (request.method === 'POST' && p === '/api/upload/video' && env.MEDIA) return uploadVideo(request, env);
    if (request.method === 'POST' && p === '/api/upload/music' && env.MEDIA) return uploadMusic(request, env, url);
    const pm = /^\/api\/upload\/video\/(v_[a-f0-9]{16})\/poster$/.exec(p);
    if (pm && request.method === 'POST' && env.MEDIA) return uploadPoster(request, env, pm[1]);
    const mu = /^\/music\/([a-z0-9-]{1,40}\.mp3)$/.exec(p);
    if (mu && (request.method === 'GET' || request.method === 'HEAD')) return serveMusic(request, env, ctx, mu[1]);
    const mm = /^\/(avatar|cover|img|video)\/([^/]+)$/.exec(p);
    if (mm && (request.method === 'GET' || request.method === 'HEAD')) return serveMedia(request, env, ctx, mm[1], decodeURIComponent(mm[2]));
    if (!DYNAMIC.test(p) && (request.method === 'GET' || request.method === 'HEAD')) {
      const r = await env.ASSETS.fetch(request);
      if (r.status !== 404) {
        // 脚本带的是当前版本号：内容和这个版本号一一对应，浏览器缓存一年不用再问；
        // 版本号不对（开着的旧页面在新部署后来要）的照常每次确认，免得新内容被当成旧版本缓存一年
        const v = appVer(env);
        if (v && r.status === 200 && /\.js$/.test(p) && url.searchParams.get('v') === v) {
          const out = new Response(r.body, r);
          out.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
          return out;
        }
        if ((p.startsWith('/war-v3/') && /\.(?:html|js|css)$/.test(p)) || p === '/war-v3/') {
          const out = new Response(r.body, r);
          out.headers.set('Cache-Control', 'no-cache');
          return stampVer(out, env);
        }
        if (r.status === 200 && (/^\/war-v3\/(?:pbr-textures|assets)\//.test(p) || /^\/assets\/.+\.(?:png|svg|webp|jpg|jpeg)$/.test(p))) {
          const out = new Response(r.body, r);
          out.headers.set('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
          return out;
        }
        return r;
      }
    }
    return toTown(request, env);
  },
  // 定时备份：叫 Town 把数据写到 R2
  async scheduled(event, env, ctx) {
    ctx.waitUntil(rpc(env, (t) => t.backup()));
  }
};
