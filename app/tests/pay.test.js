'use strict';
// 充值：付完一次还能再买（购买入口只在 1 分钟内复用，防连点）
const test = require('node:test');
const assert = require('node:assert/strict');

function fixture() {
  process.env.opcpay_api_key = 'test-key';
  const me = { id: 'u1', name: '甲', gold: 0 };
  const db = { users: [me] };
  const calls = [];
  // 假的一人付：每个下单编号给一条不同的支付链接
  globalThis.fetch = async (url, opt) => {
    const path = String(url).replace(/^.*\/v1/, ''), body = opt && opt.body ? JSON.parse(opt.body) : {};
    calls.push(path);
    const ok = (j) => ({ ok: true, status: 200, headers: { get: () => '' }, json: async () => j });
    if (path === '/product') return ok({ capability_status: 'ENABLED', charging_options: [{ billing_mode: 'QUANTITY', quota_unit: 'POINT', sku_id: 'S1', price: '9.90', quota_amount: 10000 }] });
    if (path === '/purchase') return ok({ status: 'READY', purchase_url: 'alipays://pay?k=' + body.idempotency_key, purchase_qr_code: 'https://qr.example/' + body.idempotency_key, expire_time: '2099-01-01 00:00:00' });
    return ok({});
  };
  const D = { getDb: () => db, save: () => {}, json: (res, s, d) => { res.status = s; res.data = d; res.done(); }, withBody: (req, res, fn) => fn(req.body), book: () => {}, origin: () => 'https://jingziguan.vip' };
  const Pay = require('../pay.js')(D);
  const buy = () => new Promise((resolve) => { const res = { done: () => resolve(res) }; Pay.route({ body: { sku: 'S1' } }, res, '/api/pay/buy', 'POST', me); });
  return { buy, calls };
}

test('1 分钟内重复点购买：复用同一条链接，不重复下单', async () => {
  const f = fixture();
  const a = await f.buy(), b = await f.buy();
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.equal(a.data.url, b.data.url);
  assert.equal(f.calls.filter((c) => c === '/purchase').length, 1);
});

test('超过 1 分钟再买：开新单、给新链接（上一条可能已经付过、作废了）', async () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = realNow(); Date.now = () => now;
    const a = await f.buy();
    now += 61000;
    const b = await f.buy();
    assert.notEqual(a.data.url, b.data.url);
    assert.equal(f.calls.filter((c) => c === '/purchase').length, 2);
  } finally { Date.now = realNow; }
});
