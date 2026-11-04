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
function json(code, obj) {
  return new Response(JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
function typeOf(name) {
  const ext = name.split('.').pop().toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }[ext] || 'application/octet-stream';
}

// 头像、封面、帖子图片、视频：先看边缘缓存，再看 R2，最后从 Town 的存储里补（顺手写进 R2）
async function serveMedia(request, env, ctx, kind, name) {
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
    try { buf = await town(env).media(key); } catch (e) { return town(env).fetch(request); }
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

// 视频直传：验身份 -> 原样存进 R2 -> 在 Town 登记。不转码，手机拍的 mp4 / mov 直接播
async function uploadVideo(request, env) {
  let me;
  try { me = await town(env).who(request.headers.get('cookie') || ''); } catch (e) { return json(503, { error: '小镇刚更新，过一分钟再传' }); }
  if (!me) return json(401, { error: '请先登录' });
  if (me.muted) return json(403, { error: '你正在禁言中，暂时不能发视频' });
  const len = Number(request.headers.get('content-length') || 0);
  if (!len) return json(411, { error: '上传失败，请重试' });
  if (len > MAX_VIDEO) return json(413, { error: '视频超过 60MB，剪短一点' });
  if (len < 2048) return json(400, { error: '这个文件没有内容' });
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, '0')).join('');
  const id = 'v_' + hex;
  await env.MEDIA.put('videos/' + id + '.mp4', request.body, { httpMetadata: { contentType: request.headers.get('content-type') || 'video/mp4' } });
  await town(env).videoAdd(id, me.id, len);
  return json(200, { ok: true, id: id, needPoster: true });
}

// 视频封面：手机浏览器截第一帧传上来
async function uploadPoster(request, env, id) {
  let me;
  try { me = await town(env).who(request.headers.get('cookie') || ''); } catch (e) { return json(503, { error: '小镇刚更新，过一分钟再传' }); }
  if (!me) return json(401, { error: '请先登录' });
  const len = Number(request.headers.get('content-length') || 0);
  if (!len || len > 2 * 1024 * 1024) return json(400, { error: '封面太大' });
  if (!(await town(env).videoPoster(id, me.id))) return json(404, { error: '视频不在了，请重新上传' });
  await env.MEDIA.put('videos/' + id + '.jpg', request.body, { httpMetadata: { contentType: 'image/jpeg' } });
  return json(200, { ok: true });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (request.method === 'POST' && p === '/api/upload/video' && env.MEDIA) return uploadVideo(request, env);
    const pm = /^\/api\/upload\/video\/(v_[a-f0-9]{16})\/poster$/.exec(p);
    if (pm && request.method === 'POST' && env.MEDIA) return uploadPoster(request, env, pm[1]);
    const mm = /^\/(avatar|cover|img|video)\/([^/]+)$/.exec(p);
    if (mm && (request.method === 'GET' || request.method === 'HEAD')) return serveMedia(request, env, ctx, mm[1], decodeURIComponent(mm[2]));
    if (!DYNAMIC.test(p) && (request.method === 'GET' || request.method === 'HEAD')) {
      const r = await env.ASSETS.fetch(request);
      if (r.status !== 404) return r;
    }
    return town(env).fetch(request);
  },
  // 定时备份：叫 Town 把数据写到 R2
  async scheduled(event, env, ctx) {
    ctx.waitUntil(town(env).backup());
  }
};
