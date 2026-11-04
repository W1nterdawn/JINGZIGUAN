// 整个小镇（打卡、广场、小镇、账号）跑在一个 Durable Object 里：
// 单实例、请求串行处理，和原来「一台机器一个 Node 进程」完全一样，server.js 不用改逻辑。
import { DurableObject } from 'cloudflare:workers';
import fs from './shim-fs.js';
import http from './shim-http.js';

export class Town extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ready = ctx.blockConcurrencyWhile(async () => {
      fs.__attach(ctx.storage.kv);
      // 头像、图片写进存储的同时同步到 R2，网页取图不再经过这里
      if (env.MEDIA) fs.__mirror(function (op, key, data) {
        const job = op === 'put' ? env.MEDIA.put(key, data) : env.MEDIA.delete(key);
        job.catch(function (e) { console.log('[media] ' + op + ' ' + key + ' 失败：' + e.message); });
      });
      process.env.AUTOSYNC = '0';           // 不往 GitHub 推源码
      process.env.NO_VIDEO = '1';           // 没有 ffmpeg，视频上传先关掉
      process.env.CF_DEPLOY = '1';
      // 首页模板要给 server.js 读（注入分享码、分享页 meta）
      for (const f of ['index.html', 'manifest.webmanifest']) {
        try {
          const r = await env.ASSETS.fetch(new Request('https://assets.local/' + f));
          if (r.ok) fs.__putMemory('/app/public/' + f, new Uint8Array(await r.arrayBuffer()));
        } catch (e) {}
      }
      // 站点域名：绑了自定义域名就按正式入口处理
      if (env.SITE_ORIGIN && !fs.existsSync('/app/site-config.json')) {
        fs.writeFileSync('/app/site-config.json', JSON.stringify({ origin: env.SITE_ORIGIN }));
      }
      // Node 的定时器有 unref()，Workers 没有：包一层，server.js 里的 .unref() 才不报错
      for (const k of ['setInterval', 'setTimeout']) {
        const orig = globalThis[k];
        if (orig.__wrapped) continue;
        const w = function () {
          const id = orig.apply(globalThis, arguments);
          return (id && typeof id === 'object') ? Object.assign(id, { unref() { return id; }, ref() { return id; } })
            : { id: id, unref() { return this; }, ref() { return this; }, [Symbol.toPrimitive]() { return id; } };
        };
        w.__wrapped = true;
        globalThis[k] = w;
      }
      const clr = { clearInterval: globalThis.clearInterval, clearTimeout: globalThis.clearTimeout };
      globalThis.clearInterval = function (t) { return clr.clearInterval(t && t.id != null ? t.id : t); };
      globalThis.clearTimeout = function (t) { return clr.clearTimeout(t && t.id != null ? t.id : t); };
      require('../app/server.js');
      http.__started();
    });
  }

  // 每日备份到 R2：data/日期.json 一份，图片只传还没备份过的；数据留 30 天
  async backup() {
    await this.ready;
    const bucket = this.env.BACKUP;
    if (!bucket) return { ok: false, reason: '没绑 R2' };
    const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    await bucket.put('data/' + day + '.json', fs.readFileSync('/app/data.json'), { httpMetadata: { contentType: 'application/json' } });
    let media = 0;
    for (const dir of ['avatars', 'covers', 'uploads']) {
      for (const name of fs.readdirSync('/app/' + dir)) {
        const key = 'media/' + dir + '/' + name;
        if (await bucket.head(key)) continue;
        await bucket.put(key, fs.readFileSync('/app/' + dir + '/' + name));
        media++;
      }
    }
    const old = await bucket.list({ prefix: 'data/' });
    const keys = old.objects.map((o) => o.key).sort();
    while (keys.length > 30) await bucket.delete(keys.shift());
    const gh = await this.backupGitHub(day).catch((e) => ({ ok: false, error: e.message }));
    console.log('[backup] ' + day + '，新图片 ' + media + ' 张，GitHub ' + (gh.ok ? '已存' : (gh.skipped ? '未配置' : '失败：' + gh.error)));
    return { ok: true, day: day, media: media, github: gh };
  }

  // 数据同时存一份到 GitHub：单独的 data 分支（不进 main，不会触发正式部署），backups/data/日期.json
  // 需要 Worker 机密 GITHUB_TOKEN（GitHub 细粒度令牌，只给这个仓库的 Contents 读写）
  async backupGitHub(day) {
    const token = this.env.GITHUB_TOKEN;
    if (!token) return { ok: false, skipped: true };
    const repo = this.env.GITHUB_REPO || 'Gnep-AiJ/JINGZIGUAN';
    const branch = this.env.GITHUB_BRANCH || 'data';
    const api = 'https://api.github.com/repos/' + repo;
    const h = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'jingziguan-backup', 'Content-Type': 'application/json' };
    async function gh(method, path, body) {
      const r = await fetch(api + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, body: j };
    }
    // 没有 data 分支就从 main 拉一个
    let ref = await gh('GET', '/git/ref/heads/' + branch);
    if (ref.status === 404) {
      const main = await gh('GET', '/git/ref/heads/main');
      if (main.status !== 200) throw new Error('读不到 main：' + main.status);
      const mk = await gh('POST', '/git/refs', { ref: 'refs/heads/' + branch, sha: main.body.object.sha });
      if (mk.status !== 201) throw new Error('建分支失败：' + mk.status);
    } else if (ref.status !== 200) throw new Error('读分支失败：' + ref.status);
    const path = 'backups/data/' + day + '.json';
    const cur = await gh('GET', '/contents/' + path + '?ref=' + branch);
    const body = {
      message: 'data backup ' + day,
      content: Buffer.from(fs.readFileSync('/app/data.json')).toString('base64'),
      branch: branch
    };
    if (cur.status === 200 && cur.body.sha) body.sha = cur.body.sha;
    const put = await gh('PUT', '/contents/' + path, body);
    if (put.status !== 200 && put.status !== 201) throw new Error('写入失败：' + put.status + ' ' + (put.body.message || ''));
    return { ok: true, path: path, branch: branch };
  }

  // Worker 调用：看 cookie 是谁（视频直传前验身份）
  async who(cookie) {
    await this.ready;
    return globalThis.__salonWho ? globalThis.__salonWho(cookie) : null;
  }
  // Worker 把视频存进 R2 后来登记，发帖时据此核对
  async videoAdd(id, uid, size) {
    await this.ready;
    globalThis.__salonVideoAdd(id, uid, size);
    return true;
  }
  async videoPoster(id, uid) {
    await this.ready;
    return globalThis.__salonVideoPoster(id, uid);
  }
  // R2 里还没有的老图片：从存储里取一份给 Worker（顺手补进 R2）
  async media(key) {
    await this.ready;
    try { return new Uint8Array(fs.readFileSync('/app/' + key)); } catch (e) { return null; }
  }

  // 首页、分享页用的模板：部署后静态资源先更新，这里 30 秒内跟上
  async refreshPages() {
    if (Date.now() - (this.pagesAt || 0) < 30000) return;
    this.pagesAt = Date.now();
    for (const f of ['index.html', 'manifest.webmanifest']) {
      try {
        const r = await this.env.ASSETS.fetch(new Request('https://assets.local/' + f));
        if (r.ok) fs.__putMemory('/app/public/' + f, new Uint8Array(await r.arrayBuffer()));
      } catch (e) {}
    }
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) await this.refreshPages();
    // 手动备份一次（要带导入密钥）
    if (url.pathname === '/__backup' && request.method === 'POST') {
      if (!this.env.IMPORT_KEY || request.headers.get('x-import-key') !== this.env.IMPORT_KEY) {
        return new Response('forbidden', { status: 403 });
      }
      return Response.json(await this.backup());
    }
    // 导数据：把主站的 data.json、头像、图片一次性搬进来（要带导入密钥）
    if (url.pathname === '/__import' && request.method === 'POST') {
      if (!this.env.IMPORT_KEY || request.headers.get('x-import-key') !== this.env.IMPORT_KEY) {
        return new Response('forbidden', { status: 403 });
      }
      const body = await request.json();
      let n = 0;
      for (const [rel, b64] of Object.entries(body.files || {})) {
        if (rel.indexOf('..') >= 0) continue;
        fs.writeFileSync('/app/' + rel, Buffer.from(b64, 'base64'));
        n++;
      }
      // 让 server.js 从新的 data.json 重新加载
      const now = body.restart && globalThis.__salonReload ? globalThis.__salonReload() : null;
      return Response.json({ ok: true, files: n, now: now });
    }
    return http.dispatch(request);
  }
}
