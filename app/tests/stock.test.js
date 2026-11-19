'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const day = (at) => new Date(at + 8 * 3600000).toISOString().slice(0, 10);

function fixture() {
  const now = Date.now();
  const users = ['a', 'b', 'c', 'admin'].map((id) => ({ id, name: id, gold: 20000, bag: {}, isAdmin: id === 'admin' }));
  const [founder, buyer, challenger, admin] = users;
  const spot = { x: 0, y: 0, kind: 'shop', shopType: 'diner', bld: 'store', owner: founder.id, size: 1,
    builtAt: now - 3 * 86400000, today: { d: day(now), rev: 300 }, shelf: { radish: 4 }, pending: 0 };
  const db = { users, world: { plots: [spot] }, gov: { treasury: 20100, ledger: [] }, estate: [], takeovers: [],
    chambers: [], contracts: [], jobs: [], reports: [] };
  const w = {
    index: () => 0, anchorAt: () => spot, parcelPrice: () => 100, shopRate: () => 1,
    plotsOf: (_, id) => spot.owner === id ? [spot] : [], setParcelOwner: (_, i, id) => { spot.owner = id; }
  };
  let i = 0, G, B, S;
  const D = {
    getDb: () => db, world: w, dateKey: day, uid: (prefix) => prefix + (++i),
    G2: () => G, Biz: () => B, Stock: () => S, Econ: () => ({ cpi: () => 1, price: () => 10, run: () => false }),
    withBody: (req, res, fn) => fn(req.body), json: (res, status, data) => Object.assign(res, { status, data }),
    save: () => {}, townNote: () => {}, worldPayload: () => ({}), statePayload: () => ({})
  };
  G = require('../game2')(D);
  B = require('../biz')(D);
  S = require('../stock')(D);
  function order(me, body) { const res = {}; S.route({ body: { ...body, id: spot.stock.id } }, res, 'POST', me); return res; }
  function offer(me, n, price, fiscal = false) {
    assert.equal(order(me, { op: 'offer', n, price, fiscal }).status, 200);
    return spot.stock.orders.find((o) => o.by === (fiscal ? '@fiscal' : me.id));
  }
  function buy(me, o, n, fiscal = false) { return order(me, { op: 'buy', n, price: o.price, order: o.id, fiscal }); }
  function take(me, path, body) { const res = {}; G.route({ body }, res, '/api/g2/takeover' + path, 'POST', me); return res; }
  return { db, founder, buyer, challenger, admin, spot, S, G, B, now, order, offer, buy, take };
}

test('商铺自动上市只建立原主的股份；未达标、旧合伙、售地中保持原样', () => {
  const f = fixture();
  f.spot.today.ply = 250;
  assert.equal(f.S.tick(f.now), false);
  f.spot.today.ply = 0;
  f.db.estate.push({ a: 0 });
  assert.equal(f.S.tick(f.now + 60000), false);
  f.db.estate = [];
  f.spot.partners = [{ uid: f.buyer.id, pct: 0.2 }];
  assert.equal(f.S.tick(f.now + 120000), false);
  delete f.spot.partners;
  assert.equal(f.S.tick(f.now + 180000), true);
  assert.deepEqual(f.spot.stock.holders, { a: 100 });
  assert.equal(f.spot.stock.orders.length, 0);
  assert.equal(f.founder.gold, 20000);
});

test('分批买到 51 股取得经营权，买齐取得整铺；旧收益按旧持股结清', () => {
  const f = fixture();
  assert.equal(f.S.tick(f.now), true);
  const o = f.offer(f.founder, 100, 10);
  f.spot.pending = 1000;
  assert.equal(f.buy(f.buyer, o, 50).status, 200);
  assert.equal(f.spot.owner, 'a');
  assert.equal(f.founder.gold, 21440);
  f.spot.pending = 1000;
  assert.equal(f.buy(f.buyer, o, 1).status, 200);
  assert.equal(f.spot.owner, 'b');
  assert.equal(f.buyer.book.in.dividend, 470);
  assert.equal(f.spot.stock.holders.a, 49);
  assert.equal(f.spot.stock.holders.b, 51);
  assert.equal(f.founder.bag.radish, 4);
  assert.ok(f.spot.protectUntil > f.now);
  assert.ok(f.S.blockRestructure(f.spot));
  assert.equal(f.buy(f.buyer, o, 49).status, 200);
  assert.deepEqual(f.spot.stock.holders, { b: 100 });
  assert.equal(f.S.blockRestructure(f.spot), '');
  assert.equal(f.buy(f.buyer, o, 1).status, 400);
  assert.equal(f.founder.gold + f.buyer.gold + f.db.gov.treasury, 62100);
});

test('财政交易独立记账，只可用预算，拒绝自成交和超估值买入', () => {
  const f = fixture();
  f.S.tick(f.now);
  let o = f.offer(f.founder, 30, 999);
  assert.equal(f.buy(f.admin, o, 1, true).status, 400);
  o = f.offer(f.founder, 30, 5);
  assert.equal(f.buy(f.buyer, o, 1, true).status, 403);
  assert.equal(f.buy(f.admin, o, 21, true).status, 400);
  assert.equal(f.buy(f.admin, o, 20, true).status, 200);
  assert.equal(f.admin.gold, 20000);
  assert.equal(f.db.gov.treasury, 20000);
  assert.equal(f.founder.gold, 20100);
  assert.equal(f.spot.stock.holders['@fiscal'], 20);
  const fiscalOffer = f.offer(f.admin, 10, 6, true);
  assert.equal(f.buy(f.admin, fiscalOffer, 1).status, 400);
  assert.equal(f.buy(f.buyer, fiscalOffer, 10).status, 200);
  assert.equal(f.db.gov.treasury, 20060);
  assert.equal(f.spot.stock.holders['@fiscal'], 10);
});

test('公示阻止股份交易及掌柜提前接受，收购到期把全价按股分给股东', () => {
  const f = fixture();
  f.S.tick(f.now);
  const o = f.offer(f.founder, 40, 10);
  assert.equal(f.buy(f.buyer, o, 30).status, 200);
  assert.equal(f.take(f.challenger, '', { x: 0, y: 0, offer: 2000 }).status, 200);
  const t = f.db.takeovers[0];
  assert.equal(f.buy(f.buyer, o, 1).status, 400);
  assert.equal(f.take(f.founder, '/' + t.id + '/accept', {}).status, 400);
  f.G.tick(t.endsAt + 1);
  assert.equal(t.state, 'done');
  assert.equal(f.spot.owner, 'c');
  assert.equal(f.founder.gold, 21700);
  assert.equal(f.buyer.gold, 20300);
  assert.equal(f.challenger.gold, 17900);
  assert.equal(f.db.gov.treasury, 20200);
  assert.deepEqual(f.spot.stock.holders, { c: 100 });
  assert.equal(f.spot.stock.orders.length, 0);
  f.G.tick(t.endsAt + 2);
  assert.equal(f.buyer.gold, 20300, '同一收购只结算一次');
});

test('掌柜重开仍保留其他股东权益；经营收入按原股份结清', () => {
  const f = fixture();
  f.S.tick(f.now);
  const o = f.offer(f.founder, 30, 10);
  f.buy(f.buyer, o, 20);
  f.spot.pending = 1000;
  f.S.onReset(f.founder);
  assert.equal(f.spot.owner, 'b');
  assert.equal(f.buyer.book.in.dividend, 188);
  assert.deepEqual(f.spot.stock.holders, { b: 20, '@fiscal': 80 });
  assert.equal(f.spot.stock.orders.length, 0);
});
