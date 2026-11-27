// 整个小镇（打卡、广场、小镇、账号）跑在一个 Durable Object 里：
// 单实例、请求串行处理，和原来「一台机器一个 Node 进程」完全一样，server.js 不用改逻辑。
import { DurableObject } from 'cloudflare:workers';
import fs from './shim-fs.js';
import http from './shim-http.js';

const AI_MODEL_MAIN = '@cf/google/gemma-4-26b-a4b-it';
const AI_MODEL_FAST_FALLBACK = '@cf/meta/llama-4-scout-17b-16e-instruct';
const AI_MODEL_ZH_FALLBACK = '@cf/zai-org/glm-4.7-flash';

function aiText(r) {
  if (!r) return '';
  if (typeof r.response === 'string') return r.response;
  if (r.response != null && typeof r.response === 'object') return JSON.stringify(r.response);
  const msg = r.choices && r.choices[0] && r.choices[0].message;
  return msg && typeof msg.content === 'string' ? msg.content : '';
}
function aiOpts(model, opts) {
  return model === AI_MODEL_MAIN || model === AI_MODEL_ZH_FALLBACK
    ? Object.assign({ chat_template_kwargs: { enable_thinking: false } }, opts)
    : opts;
}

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
      if (String(env.WAR_V3_BETA) === '1') {
        process.env.WAR_V3_BETA = '1';
        if (env.WAR_V3_BETA_ACCOUNTS) process.env.WAR_V3_BETA_ACCOUNTS = env.WAR_V3_BETA_ACCOUNTS;
        const map = await env.ASSETS.fetch(new Request('https://assets.local/war-v3/war-base-map.js'));
        if (!map.ok) throw new Error('V3 地图资源不可用');
        fs.__putMemory('/app/public/war-v3/war-base-map.js', new Uint8Array(await map.arrayBuffer()));
      }
      // 一人付 API Key：Worker 机密 opcpay_api_key，只在服务端用
      if (env.opcpay_api_key) process.env.opcpay_api_key = env.opcpay_api_key;
      if (env.PAYMENT) globalThis.__salonPaymentRequest = (path, body) => env.PAYMENT.request(path, body);
      // Resend 发信：Worker 机密 RESEND_API_KEY + 变量 EMAIL_FROM（发件人），两个都有才开邮箱验证
      if (env.RESEND_API_KEY) process.env.RESEND_API_KEY = env.RESEND_API_KEY;
      if (env.EMAIL_FROM) process.env.EMAIL_FROM = env.EMAIL_FROM;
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
      // 原生 clearTimeout/clearInterval 必须以 globalThis 调用，否则 Workers 报 Illegal invocation
      globalThis.clearInterval = function (t) { return clr.clearInterval.call(globalThis, t && t.id != null ? t.id : t); };
      globalThis.clearTimeout = function (t) { return clr.clearTimeout.call(globalThis, t && t.id != null ? t.id : t); };
      require('../app/server.js');
      http.__started();
      // 后台时钟：保证一直有一个 5 分钟后的唤醒
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 5 * 60000);
    });
  }

  // 定时唤醒：没人上线也结算（伙计、合同、收购、铺子），然后约好下一次
  async alarm() {
    await this.ready;
    try { if (globalThis.__salonTick) globalThis.__salonTick(); } catch (e) { console.log('[tick] ' + e.message); }
    try { await this.marketEvent(); } catch (e) { console.log('[event] ' + e.message); }
    // 一人付：还没确认的积分兑换，后台补查
    try { if (globalThis.__salonPayRecover) await globalThis.__salonPayRecover(); } catch (e) { console.log('[pay] ' + e.message); }
    await this.ctx.storage.setAlarm(Date.now() + 5 * 60000);
    try { await this.developWarNpc(); } catch (e) { console.log('[war-npc] ' + e.message); }
    try { await this.fiscalStock(); } catch (e) { console.log('[stock] ' + e.message); }
    try { await this.shopReview(); } catch (e) { console.log('[review] ' + e.message); }
  }

  // 店铺大众点评：后台定时随机挑一家商铺，让古镇 NPC 写搞笑好评、中评或毒舌差评
  async shopReview() {
    if (!globalThis.__salonShopReviewTick) return;
    const askAi = this.env.AI && (async (info) => {
      const moodHint = info && info.mood === 'bad'
        ? '这次请写一条犀利搞笑的差评或毒舌吐槽（1到2星），像真实顾客挑刺（比如太贵、空架缺货、掌柜抠门、环境离谱、分量少等），幽默不低俗。'
        : info && info.mood === 'mid'
          ? '这次请写一条先扬后抑或又夸又损的搞笑中评（3星），带点反转或冷幽默。'
          : '这次请写一条好玩、接地气、带幽默梗的好评（4到5星），可以夸张夸赞或编个小趣事。';
      const messages = [
        {
          role: 'system',
          content: '你是丹江边古镇荆紫关「大众点评」里的随机街坊/过客 NPC，给镇上店铺写简短搞笑的点评。'
            + moodHint
            + '结合店名、铺型、掌柜、定价档位、货架商品或空架情况来写，不要和已有评论雷同。'
            + '只输出严格 JSON：{"npc":"2到6字古镇NPC昵称","stars":1到5整数,"tag":"2到4字短标签","text":"20到70字有趣中文点评"}'
        },
        { role: 'user', content: JSON.stringify(info || {}) }
      ];
      for (const model of [AI_MODEL_MAIN, AI_MODEL_ZH_FALLBACK, AI_MODEL_FAST_FALLBACK]) {
        try {
          const r = await this.env.AI.run(model, aiOpts(model, { messages, max_tokens: 180, temperature: 0.95 }));
          const raw = aiText(r);
          const m = raw.match(/\{[\s\S]*?\}/);
          if (m) {
            const j = JSON.parse(m[0]);
            if (j && typeof j.text === 'string' && j.text.trim()) return j;
          }
        } catch (e) { console.log('[review] ' + model + ' ' + e.message); }
      }
      return null;
    });
    await globalThis.__salonShopReviewTick(askAi);
  }

  async developWarNpc() {
    if (!globalThis.__salonWarNpc) return;
    const choose = this.env.AI && (async (choices) => {
      const keys = Object.keys(choices);
      const result = await this.env.AI.run(AI_MODEL_MAIN, aiOpts(AI_MODEL_MAIN, {
        messages: [
          { role: 'system', content: '为游戏中的三个 NPC 阵营各选一项独立发展行动。优先补充受损城防和缺员守军，防务稳定时建设营地、粮仓或要塞。amount 是实际恢复量或兵数，missing 是缺口，gold 和 grain 是开销。每个阵营返回其候选 pick 整数，空列表返回 -1。只输出 JSON。' },
          { role: 'user', content: JSON.stringify(Object.fromEntries(keys.map((id) => [id, choices[id].map((option, pick) => ({ pick, ...option }))]))) }
        ],
        response_format: { type: 'json_schema', json_schema: { type: 'object', required: keys,
          properties: Object.fromEntries(keys.map((id) => [id, { type: 'integer', minimum: -1, maximum: 5 }])) } },
        max_tokens: 96,
        temperature: 0.2
      }));
      const raw = aiText(result);
      const m = raw.match(/\{[\s\S]*?\}/);
      return m ? JSON.parse(m[0]) : null;
    });
    await globalThis.__salonWarNpc(choose);
  }

  async fiscalStock() {
    if (!this.env.AI || !globalThis.__salonStockReview) return;
    await globalThis.__salonStockReview(async (choices) => {
      const r = await this.env.AI.run(AI_MODEL_MAIN, aiOpts(AI_MODEL_MAIN, {
        messages: [
          { role: 'system', content: '你负责游戏中的镇财政投资。只能从候选中选一项，或观望。优先买入挂价相对估值便宜、已有分红的股份；可把收益较弱的持股按估值挂牌。last 和 previous 是最近两笔成交价，0 表示无记录。dividends 是近七日每股分红。不要为了让股价上涨或下跌而交易。没有好机会时观望。只回 JSON 如 {"pick":0}，观望回 {"pick":-1}。' },
          { role: 'user', content: JSON.stringify(choices.map((q, pick) => ({ pick, ...q }))) }
        ], max_tokens: 32, temperature: 0.4
      }));
      const answer = aiText(r).match(/\{[^{}]*\}/);
      return answer ? JSON.parse(answer[0]).pick : -1;
    });
  }

  // 市场随机事件：规则出了候选，请 Workers AI 挑一个、写一句镇上的话。
  // AI 只决定挑哪个、怎么说，效果在 econ.js 里写死、有上限；AI 不可用或答得不像样就随机挑、用模板
  async marketEvent() {
    if (!this.env.AI || !globalThis.__salonEventAsk) return;
    const q = globalThis.__salonEventAsk();
    if (!q) return;
    const list = q.cands.map((t, i) => i + '. ' + t).join('\n');
    const messages = [
      { role: 'system', content: '你是豫西南丹江边古镇荆紫关的说书人。从候选里挑一件今天最可能发生、最有意思的事，用一句不超过 30 个字的口语中文写成镇上的消息。不要写数字。只回 JSON：{"pick":序号,"text":"一句话"}' },
      { role: 'user', content: '小镇 ' + q.N + ' 人，今天游客 ' + q.T + '。候选：\n' + list }
    ];
    let out = null;
    for (const model of [AI_MODEL_MAIN, AI_MODEL_ZH_FALLBACK, AI_MODEL_FAST_FALLBACK]) {
      try {
        const r = await this.env.AI.run(model, aiOpts(model, { messages: messages, max_tokens: 120, temperature: 0.9 }));
        const m = aiText(r).match(/\{[\s\S]*?\}/);
        if (m) { out = JSON.parse(m[0]); break; }
      } catch (e) { console.log('[event] ' + model + ' ' + e.message); }
    }
    if (out) globalThis.__salonEventSet(out.pick, out.text);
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
    console.log('[backup] ' + day + '，新图片 ' + media + ' 张');
    return { ok: true, day: day, media: media };
  }

  // Worker 调用：看 cookie 是谁（视频直传、看图片前验身份）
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
  // Worker 把背景音乐存进 R2 后来登记（只认管理员）
  async musicAdd(id, scene, name, uid) {
    await this.ready;
    return globalThis.__salonMusicAdd ? globalThis.__salonMusicAdd(id, scene, name, uid) : false;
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

  // 导出数据给 GitHub 工作流备份：data.json + 媒体文件清单（文件本身工作流从公开地址下载）
  async exportData() {
    await this.ready;
    const media = [];
    for (const dir of ['avatars', 'covers', 'uploads']) {
      for (const name of fs.readdirSync('/app/' + dir)) media.push(dir + '/' + name);
    }
    return { data: new TextDecoder().decode(fs.readFileSync('/app/data.json')), media: media };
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
    // 入口比自己新（刚部署完，这个实例还是旧代码）：自己退出，下一个请求会用新代码起来
    const ts = request.headers.get('x-worker-ts');
    const mine = this.env.VERSION && this.env.VERSION.timestamp;
    if (ts && mine && Date.parse(ts) > Date.parse(mine)) this.ctx.abort('新版本已部署');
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
