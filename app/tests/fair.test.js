'use strict';
// 集市事件：哪天办、摆摊收回、逛摊抽成和刷榜封顶、游客按预算买、收市退货发奖
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);
const PRICE = { radish: 12, tomato: 60, chrys: 110, berry: 200, pickle: 72, fish: 90, egg: 36 };

function fixture() {
  const a = { id: 'a', name: '甲', gold: 5000, bag: { chrys: 20, tomato: 30, radish: 100 } };
  const b = { id: 'b', name: '乙', gold: 5000, bag: {} };
  const db = { users: [a, b], gov: { treasury: 100000 } };
  const tickets = {}, news = [];
  const D = { getDb: () => db, save: () => {}, json: (res, s, d) => Object.assign(res, { status: s, data: d }), withBody: (req, res, fn) => fn(req.body),
    dateKey, price: (k) => PRICE[k] || 50, itemName: (k) => k, bu: () => '筐', items: () => Object.keys(PRICE),
    ledger: (k, n) => { db.gov.treasury += n; }, book: () => {}, treasury: () => db.gov.treasury,
    addTickets: (u, n) => { tickets[u.id] = (tickets[u.id] || 0) + n; }, townNote: (t) => news.push(t), worldPayload: () => ({}) };
  const F = require('../fair.js')(D);
  const call = (u, body, method) => { const res = {}; F.route({ body: body || {} }, res, '/api/fair', method || 'POST', u); return res; };
  return { a, b, db, F, call, tickets, news };
}
// 找一个办集市的日子，返回那天北京时间 h 点
function fairAt(F, h, type) {
  for (let n = 20400; n < 21000; n++) if (F._t.isDay(n) && (!type || F._t.typeOf(n) === type)) return F._t.at(n, h);
  throw new Error('no day');
}

test('哪天办：按日期固定，最多连着两天不办', () => {
  const { F } = fixture();
  let gap = 0, days = 0;
  for (let n = 20400; n < 20800; n++) { if (F._t.isDay(n)) { gap = 0; days++; } else { gap++; assert.ok(gap <= 2, '第 ' + n + ' 天连着 ' + gap + ' 天没办'); } }
  assert.ok(days > 120 && days < 300, '400 天办了 ' + days + ' 场');
});

test('摆摊、逛摊：扣货扣钱、抽 5% 摊位费；刷高价只按行情 1.2 倍上榜', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = fairAt(f.F, 10, 'flower'); Date.now = () => now;
    assert.equal(f.call(f.a, { op: 'put', k: 'chrys', n: 5, price: 500 }).status, 400, '超过行情 2 倍');
    const r = f.call(f.a, { op: 'put', k: 'chrys', n: 5, price: 200 });
    assert.equal(r.status, 200); assert.equal(f.a.bag.chrys, 15);
    const id = r.data.cur.stalls[0].lines[0].id, t0 = f.db.gov.treasury;
    assert.equal(f.call(f.a, { op: 'buy', uid: 'a', id }).status, 400, '自己的摊不能买');
    const buy = f.call(f.b, { op: 'buy', uid: 'a', id, n: 2 });
    assert.equal(buy.status, 200);
    assert.equal(f.b.gold, 5000 - 400); assert.equal(f.a.gold, 5000 + 380); assert.equal(f.db.gov.treasury - t0, 20);
    assert.equal(f.b.bag.chrys, 2);
    const c = f.F._t.store().cur;
    assert.equal(c.sales.a, Math.round(2 * 110 * 1.2)); assert.equal(c.buys.b, Math.round(2 * 110 * 1.2));
  } finally { Date.now = realNow; }
});

test('游客：主题货按价买，总花销不超过预算；价太高不买', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = fairAt(f.F, 9.5, 'flower'); Date.now = () => now;
    f.call(f.a, { op: 'put', k: 'chrys', n: 20, price: 140 });            // 行情 110 × 1.3 = 143，游客肯买
    f.call(f.a, { op: 'put', k: 'tomato', n: 30, price: 120 });           // 番茄不是主题，1.1 倍 = 66，太贵
    now += 3 * 3600000; f.F.tick(now);
    const c = f.F._t.store().cur;
    assert.ok(c.sales.a > 0, '卖出去了');
    assert.ok(c.npcSpent <= (8000 + 4000) * 3.5 / 12 + 1, '只花到这个时刻该放出的预算 ' + c.npcSpent);
    const left = (c.stalls.a || []).find((l) => l.k === 'tomato');
    assert.equal(left && left.n, 30, '番茄太贵一筐没卖');
  } finally { Date.now = realNow; }
});

test('收市：没卖完的退回仓库，按榜发奖和福签券，记下结果', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = fairAt(f.F, 10); Date.now = () => now;
    const r = f.call(f.a, { op: 'put', k: 'radish', n: 50, price: 13 });
    const id = r.data.cur.stalls[0].lines[0].id;
    f.call(f.b, { op: 'buy', uid: 'a', id, n: 10 });
    now = fairAt(f.F, 21.5); f.F.tick(now);
    const last = f.F._t.store().last;
    assert.ok(last, '有结果');
    assert.equal(last.sellers[0].uid, 'a'); assert.equal(f.tickets.a, 2);
    assert.equal(f.b.bag.radish, 10);
    assert.ok(f.a.bag.radish >= 50 && f.a.bag.radish + 10 <= 100, '没卖完的退回仓库：' + f.a.bag.radish);
    assert.deepEqual(f.F._t.store().cur.stalls, {}, '摊收干净了');
    assert.equal(f.call(f.a, { op: 'put', k: 'radish', n: 1, price: 12 }).status, 400, '收市了不能再摆');
    assert.ok(f.news.some((t) => /收市/.test(t)));
  } finally { Date.now = realNow; }
});

test('游客全天都来、挑便宜的买；同一对买家摊主之间榜上最多算 3000', () => {
  const f = fixture(), realNow = Date.now;
  f.b.bag = { chrys: 400 }; f.a.bag.chrys = 400; f.a.gold = 1e6;
  try {
    let now = fairAt(f.F, 9.1, 'flower'); Date.now = () => now;
    f.call(f.a, { op: 'put', k: 'chrys', n: 300, price: 100 });   // 比行情 110 便宜
    f.call(f.b, { op: 'put', k: 'chrys', n: 300, price: 140 });   // 贵
    const c = f.F._t.store().cur;
    f.F.tick(fairAt(f.F, 11, 'flower')); const morning = c.npcSpent;
    f.F.tick(fairAt(f.F, 20.9, 'flower'));
    assert.ok(c.npcSpent > morning * 2, '傍晚还在买：上午 ' + morning + '，到收市前 ' + c.npcSpent);
    assert.ok((c.sales.a || 0) > (c.sales.b || 0) * 1.5, '便宜的卖得多：' + c.sales.a + ' vs ' + c.sales.b);
    // 甲在乙的摊上大买：榜上只算 3000
    const id = c.stalls.b[0].id; now = fairAt(f.F, 20.95, 'flower');
    f.call(f.a, { op: 'buy', uid: 'b', id, n: 100 });
    assert.equal(c.buys.a, 3000);
  } finally { Date.now = realNow; }
});
