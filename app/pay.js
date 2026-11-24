/* 一人付（opcpay）：支付宝买积分，游戏里把积分换成金币（1 积分 = 1 金币）。
 *
 * 和 npm 包 opcpay 的接口、请求方式一致（同一个服务端 API：Bearer Key、60 秒内超时、不跟随跳转）。
 * 没直接 require 那个包：它是 ESM 且文件里有顶层 await（命令行入口），打进 Cloudflare 的 CommonJS 包会报错；
 * 线上部署也没有 npm install 这一步。这里用十几行 fetch 按同一份接口文档实现，零依赖。
 *
 * 规则（照一人付接入要求）：
 * - API Key 从服务端环境变量读取，也可通过 Cloudflare 内部支付绑定复用原 Worker 的密钥
 * - 用户 ID 只用服务端登录态里的账号 ID，不接受前端传的用户、价格、套餐以外的东西
 * - 购买：先把购买意图（编号、用户、套餐、回跳地址）存盘再调接口；重复点用同一编号和同样参数。
 *   购买链接、跳回页面都不代表付了钱，回来以后查余额
 * - 兑换：先把核销编号和数量存盘（立刻写盘）再调 /consume；只有 SUCCEEDED + confirmed=true、
 *   编号/数量/单位都对上才加金币，加金币和标记完成在同一步里写进 data.json。
 *   超时、UNKNOWN、PROCESSING、进程重启：留着这一笔，之后先查 /consumption，查不到再用同一编号原参数补调，
 *   绝不换编号再扣。明确失败才允许开新的一笔。退款、撤销核销接口没开放，不做
 */
module.exports = function (D) {
  // D: getDb, save, flush, json, withBody, book(u, dir, cat, n, note), origin(), worldPayload(me)
  const BASE = (function () {
    const t = process.env.OPCPAY_TEST_BASE;   // 只给本地测试接模拟服务用；线上不设
    if (t && !process.env.CF_DEPLOY) return t.replace(/\/$/, '');
    return 'https://ai6666.com/opcpay/api/pay/v1';
  })();
  const TIMEOUT = Number(process.env.OPCPAY_TIMEOUT_MS) || 20000;
  const MAX_AMOUNT = 99999999;
  const REUSE_MS = 60000;   // 购买入口复用窗口
  const key = () => process.env.opcpay_api_key || '';
  const enabled = () => !!key() || typeof globalThis.__salonPaymentRequest === 'function';

  /* ---------------- 接口 ---------------- */
  async function request(path, body) {
    let r, j;
    try {
      r = typeof globalThis.__salonPaymentRequest === 'function'
        ? await globalThis.__salonPaymentRequest(path, body)
        : await fetch(BASE + path, {
        // 不跟随跳转：Cloudflare 不支持 redirect:'error'（会直接抛错），用 manual 再把 3xx 当失败
        method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
        headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT)
      });
    } catch (e) {
      console.log('[opcpay] fetch ' + path + ' 失败：' + (e && e.name) + ' ' + (e && e.message));
      const err = new Error('支付服务暂不可用，请稍后重试'); err.network = true; err.retryable = true; throw err;
    }
    if (r.status >= 300 && r.status < 400) { const err = new Error('支付服务响应异常'); err.status = r.status; err.retryable = false; throw err; }
    try { j = await r.json(); if (!j || typeof j !== 'object' || Array.isArray(j)) throw 0; }
    catch (e) { const err = new Error('支付服务响应异常'); err.status = r.status; err.retryable = r.status === 429 || r.status >= 500; throw err; }
    if (!r.ok) {
      const err = new Error(j.error || '支付服务请求失败'); err.status = r.status; err.code = j.error_code;
      err.retryable = j.retryable === true || r.status === 429 || r.status >= 500; err.requestId = r.headers.get('x-request-id'); throw err;
    }
    return j;
  }
  const api = {
    product: () => request('/product'),
    access: (uid, amount) => request('/access', { user_id: uid, amount: amount || 1 }),
    purchase: (b) => request('/purchase', { user_id: b.uid, idempotency_key: b.k, sku_id: b.sku, ...(b.cb ? { callback_url: b.cb } : {}) }),
    consume: (r) => request('/consume', { user_id: r.uid, idempotency_key: r.k, amount: r.amount, reason: r.reason }),
    consumption: (r) => request('/consumption', { user_id: r.uid, idempotency_key: r.k })
  };

  /* ---------------- 套餐（缓存 5 分钟） ---------------- */
  let prodCache = null, prodAt = 0;
  async function product(fresh) {
    if (!fresh && prodCache && Date.now() - prodAt < 5 * 60000) return prodCache;
    const p = await api.product();
    prodCache = {
      name: p.product_name || '', icon: /^https:\/\//.test(p.product_icon_url || '') ? p.product_icon_url : '',
      status: p.capability_status || '', unit: p.quota_unit || '',
      // 只要积分档：游戏里 1 积分 = 1 金币
      options: (p.charging_options || []).filter((o) => o.billing_mode === 'QUANTITY' && o.quota_unit === 'POINT' && o.sku_id)
        .map((o) => ({ sku: o.sku_id, name: o.display_name || '', price: o.price, currency: o.currency || 'CNY', qty: o.quota_amount }))
    };
    prodAt = Date.now();
    return prodCache;
  }

  /* ---------------- 记录 ---------------- */
  function store() {
    const d = D.getDb();
    if (!d.pay || typeof d.pay !== 'object') d.pay = {};
    if (!Array.isArray(d.pay.buys)) d.pay.buys = [];
    if (!Array.isArray(d.pay.redeems)) d.pay.redeems = [];
    return d.pay;
  }
  function trim() {
    const s = store();
    if (s.buys.length > 300) s.buys = s.buys.slice(-300);
    if (s.redeems.length > 500) s.redeems = s.redeems.filter((r) => r.st === 'pending' || r.st === 'paid').concat(s.redeems.filter((r) => r.st !== 'pending' && r.st !== 'paid').slice(-400));
  }
  function persistNow() { D.save(); if (D.flush) D.flush(); }
  const userOf = (id) => D.getDb().users.find((u) => u.id === id);
  // 北京时间 "yyyy-MM-dd HH:mm:ss" → 时间戳
  function bj(s) { const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(String(s || '')); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4] - 8, +m[5], +m[6]) : 0; }
  function newKey(prefix, uid) { return prefix + uid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* ---------------- 兑换：核销积分 → 加金币 ---------------- */
  const busy = new Set();   // 同一笔不并发调接口（同一实例里）
  // 确认扣减后加金币；和标记完成在同一步，一起写盘
  function deliver(r) {
    const u = userOf(r.uid);
    if (!u) { r.st = 'paid'; r.last = '账号不存在，待处理'; return false; }
    u.gold = (u.gold || 0) + r.amount;
    if (D.book) D.book(u, 'in', 'topup', r.amount, '支付宝积分换金币');
    r.st = 'done'; r.doneAt = Date.now(); delete r.last;
    return true;
  }
  function apply(r, res) {
    const ok = res.status === 'SUCCEEDED' && res.confirmed === true && res.idempotency_key === r.k
      && Number(res.consumed) === r.amount && (!res.quota_unit || res.quota_unit === 'POINT');
    if (ok) { r.orderId = res.consume_order_id || ''; deliver(r); return 'done'; }
    if (res.status === 'SUCCEEDED' && res.confirmed === true) { r.last = '核销结果不一致，待人工核对'; r.mismatch = { consumed: res.consumed, unit: res.quota_unit, key: res.idempotency_key }; return 'pending'; }
    if (res.status === 'FAILED') { r.st = 'failed'; r.last = res.message || '积分不足或扣减失败'; r.doneAt = Date.now(); return 'failed'; }
    r.last = res.message || '确认中';
    return 'pending';
  }
  async function settle(r) {
    if (r.st === 'paid') { deliver(r); persistNow(); return r.st; }
    if (r.st !== 'pending' || busy.has(r.k)) return r.st;
    busy.add(r.k);
    try {
      let res = null;
      if (r.tries) {
        // 之前调过：先查原来那一笔；查不到（404）再用同一编号、原参数补调
        try { res = await api.consumption(r); }
        catch (e) { if (e.status !== 404) throw e; }
      }
      if (!res) { r.tries = (r.tries || 0) + 1; r.at2 = Date.now(); persistNow(); res = await api.consume(r); }
      apply(r, res);
    } catch (e) {
      // 参数被拒（400）：请求没被受理、没扣；其余（超时、5xx、409 冲突）留着等下次查
      if (e.status === 400) { r.st = 'failed'; r.last = e.message; r.doneAt = Date.now(); }
      else r.last = e.network ? '网络超时，确认中' : (e.message || '确认中');
      console.log('[opcpay] ' + r.k + ' ' + (e.status || '') + ' ' + (e.code || '') + ' ' + (e.requestId || ''));
    } finally {
      busy.delete(r.k);
      persistNow();
    }
    return r.st;
  }
  // 后台补查：还没确认的兑换（每 5 分钟随定时唤醒跑一次，也在用户打开充值页时跑）
  async function recover(uid) {
    if (!enabled()) return 0;
    const list = store().redeems.filter((r) => (r.st === 'pending' || r.st === 'paid') && (!uid || r.uid === uid) && Date.now() - (r.at2 || r.at) > 3000).slice(0, 10);
    for (const r of list) { try { await settle(r); } catch (e) {} }
    return list.length;
  }

  function view(r) { return { k: r.k, amount: r.amount, st: r.st, at: r.at, msg: r.last || '' }; }

  /* ---------------- 路由 ---------------- */
  function route(req, res, p, method, me) {
    const json = D.json;
    const fail = (e) => { console.log('[opcpay] ' + (e && e.message)); json(res, e && e.status === 400 ? 400 : 502, { error: (e && e.message) || '支付服务暂不可用，请稍后重试' }); };
    if (!enabled()) return json(res, 404, { error: '充值暂未开通' });

    // 充值页：套餐、支付宝积分余额、还没确认的兑换
    if (p === '/api/pay/info' && method === 'GET') {
      (async () => {
        await recover(me.id);
        const [prod, acc] = await Promise.all([product(), api.access(me.id, 1)]);
        const mine = store().redeems.filter((r) => r.uid === me.id);
        json(res, 200, {
          ok: true, product: prod, rate: 1,
          balance: Math.max(0, Number(acc.remaining) || 0), asOf: acc.as_of_time || '',
          pending: mine.filter((r) => r.st === 'pending' || r.st === 'paid').map(view),
          recent: mine.filter((r) => r.st === 'done' || r.st === 'failed').slice(-5).reverse().map(view),
          gold: Math.floor(me.gold || 0)
        });
      })().catch(fail);
      return;
    }

    // 买积分：返回支付宝购买入口。付没付以余额为准
    if (p === '/api/pay/buy' && method === 'POST') return D.withBody(req, res, (b) => {
      (async () => {
        const prod = await product();
        const opt = prod.options.find((o) => o.sku === String(b.sku || ''));
        if (!opt) { const fresh = await product(true); if (!fresh.options.some((o) => o.sku === String(b.sku || ''))) return json(res, 400, { error: '套餐已更新，请刷新后重试' }); }
        const origin = D.origin ? D.origin() : '';
        const cb = /^https:\/\//.test(origin) ? origin + '/?pay=back' : '';
        const s = store(), now = Date.now();
        // 同一个人、同一套餐，1 分钟内的入口直接复用（防连点、防网络重试重复下单）；上次没拿到结果的用原编号原参数再要一次。
        // 支付链接是一次性的：付过就作废，而这里不知道付没付，所以超过 1 分钟一律开新单，付完马上能再买
        let x = s.buys.slice().reverse().find((q) => q.uid === me.id && q.sku === b.sku && q.cb === cb && now - q.at < REUSE_MS && q.status !== 'FAILED' && !(q.exp && bj(q.exp) && bj(q.exp) < now + 60000));
        const outOf = (q) => ({ ok: true, url: q.url, qr: q.qr || '', exp: q.exp || '', price: (prod.options.find((o) => o.sku === q.sku) || {}).price || '', qty: (prod.options.find((o) => o.sku === q.sku) || {}).qty || 0 });
        if (x && x.status === 'READY' && x.url && x.qr !== undefined) return json(res, 200, outOf(x));
        if (!x) { x = { k: newKey('pb_', me.id), uid: me.id, sku: String(b.sku), cb: cb, at: now, status: 'NEW' }; s.buys.push(x); trim(); persistNow(); }
        let r;
        try { r = await api.purchase(x); }
        catch (e) { x.status = 'UNKNOWN'; persistNow(); throw e; }
        x.status = r.status || 'UNKNOWN';
        if (r.status === 'READY' && r.purchase_url) {
          x.url = r.purchase_url; x.exp = r.expire_time || '';
          x.qr = /^https:\/\//.test(r.purchase_qr_code || '') ? r.purchase_qr_code : '';
          persistNow(); return json(res, 200, outOf(x));
        }
        persistNow();
        json(res, 502, { error: r.message || '未获取到支付链接，请重试' });
      })().catch(fail);
    });

    // 积分换金币。op 是前端这一次操作的随机号：网络重试用同一个 op，不会扣两次
    if (p === '/api/pay/redeem' && method === 'POST') return D.withBody(req, res, (b) => {
      const op = String(b.op || '');
      if (!/^[A-Za-z0-9_-]{8,40}$/.test(op)) return json(res, 400, { error: '请求无效，请刷新后重试' });
      const s = store();
      let r = s.redeems.find((q) => q.uid === me.id && q.op === op);
      if (!r) {
        const open = s.redeems.find((q) => q.uid === me.id && (q.st === 'pending' || q.st === 'paid'));
        if (open) r = open;   // 上一笔还没确认：先把它办完，不开新的
        else {
          const amount = Math.floor(Number(b.amount));
          if (!(amount >= 1 && amount <= MAX_AMOUNT) || amount !== Number(b.amount)) return json(res, 400, { error: '兑换数量须为正整数' });
          r = { k: newKey('rd_', me.id), uid: me.id, op: op, amount: amount, reason: '兑换 ' + amount + ' 金币', at: Date.now(), st: 'pending', tries: 0 };
          s.redeems.push(r); trim();
          persistNow();   // 先写盘再调接口
        }
      }
      (async () => {
        const st = await settle(r);
        const u = userOf(me.id);
        const out = { ok: st === 'done', st: st, amount: r.amount, gold: Math.floor((u && u.gold) || 0), same: r.op === op };
        if (st === 'done') { out.msg = (r.op === op ? '' : '上一笔兑换已确认，') + '已到账 ' + r.amount + ' 金币'; if (D.worldPayload && u) out.town = D.worldPayload(u); }
        else if (st === 'failed') out.error = '兑换失败：' + (r.last || '积分未扣减');
        else out.msg = (r.op === op ? '' : '上一笔兑换') + '确认中，确认后自动到账';
        json(res, st === 'failed' ? 400 : 200, out);
      })().catch(fail);
    });

    return json(res, 404, { error: 'not found' });
  }

  return { route, recover, enabled, _api: api };
};
