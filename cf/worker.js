// 入口：网页静态文件直接走 Cloudflare 静态资源；接口、头像图片、首页、分享页交给 Town
import { Town } from './town.js';
export { Town };

// 这些路径要经过 server.js：接口、头像图片、首页（注入分享码）、分享页
const DYNAMIC = /^\/(api\/|avatar\/|img\/|cover\/|video\/|u\/|p\/|__import$|__backup$|manifest\.webmanifest$|index\.html$|$)/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!DYNAMIC.test(url.pathname) && (request.method === 'GET' || request.method === 'HEAD')) {
      const r = await env.ASSETS.fetch(request);
      if (r.status !== 404) return r;
    }
    const stub = env.TOWN.get(env.TOWN.idFromName('jingziguan'));
    return stub.fetch(request);
  },
  // 定时备份：叫 Town 把数据写到 R2
  async scheduled(event, env, ctx) {
    const stub = env.TOWN.get(env.TOWN.idFromName('jingziguan'));
    ctx.waitUntil(stub.backup());
  }
};
