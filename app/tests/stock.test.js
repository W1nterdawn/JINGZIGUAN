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
    index: (x) => x, anchorAt: (_, x) => db.world.plots[x], parcelPrice: (_, i) => db.world.plots[i].testPrice || 100, shopRate: () => 1,
    plotsOf: (_, id) => db.world.plots.filter((p) => p.owner === id),
    setParcelOwner: (_, i, id) => { db.world.plots[i].owner = id; }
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
  function call(me, body, method = 'POST', url = '/api/stock') {
    const res = {};
    S.route({ body, url }, res, method, me);
    return res;
  }
  function legacy() {
    // A legacy listing with actual history must remain tradable after the new rule starts.
    spot.stock = { id: 'st_legacy', holders: { a: 100 }, orders: [], trades: [{ price: 5, n: 1, at: now }], dividends: [] };
  }
  function order(me, body) { return call(me, { id: spot.stock.id, ...body }); }
  function offer(me, n, price, fiscal = false) {
    assert.equal(order(me, { op: 'offer', n, price, fiscal }).status, 200);
    return spot.stock.orders.find((o) => o.by === (fiscal ? '@fiscal' : me.id));
  }
  function buy(me, o, n, fiscal = false) { return order(me, { op: 'buy', n, price: o.price, order: o.id, fiscal }); }
  function take(me, path, body) { const res = {}; G.route({ body }, res, '/api/g2/takeover' + path, 'POST', me); return res; }
  return { db, founder, buyer, challenger, admin, spot, S, G, B, now, call, legacy, order, offer, buy, take };
}

test('估值达标只开放筹备，确认清单和金币后收费一次并挂牌', () => {
  const f = fixture();
  f.founder.gold = 1000000;
  f.spot.shelf.radish = 100000;
  f.spot.stock = { id: 'old_empty', holders: { a: 100 }, orders: [], trades: [], dividends: [] };
  const preview = () => f.call(f.founder, null, 'GET').data.listing;
  assert.equal(preview().qualified, false, '仓库货和现金不得计入估值');
  assert.equal(f.spot.stock, undefined, '没有任何交易的旧占位挂牌退出');
  f.spot.testPrice = 99999 - f.B.buildValue({ ...f.spot, shelf: {} });
  const home = { x: 1, y: 0, kind: 'shop', shopType: 'home', owner: 'a', testPrice: 500000 };
  f.db.world.plots.push(home);
  const attempt = (draft) => f.call(f.founder, { op: 'list', total: 500, price: 20, draft });
  const below = preview();
  assert.equal(below.estimate, 99999);
  assert.equal(below.qualified, false);
  const rejected = attempt(below.draft);
  assert.equal(rejected.status, 400);
  assert.equal(rejected.data.error, '可上市资产估值不足 100,000 金币');
  f.spot.testPrice++;
  const d = preview();
  assert.equal(d.estimate, 100000);
  assert.equal(d.qualified, true);
  assert.equal(d.assets.length, 1, '私宅不计入估值');
  assert.equal(f.db.stockCompanies, undefined);
  assert.equal(f.founder.gold, 1000000);
  assert.equal(attempt('stale').status, 400);
  f.founder.gold = 499999;
  assert.equal(attempt(d.draft).status, 400);
  f.founder.gold = 500000;
  const r = attempt(d.draft);
  assert.equal(r.status, 200);
  assert.equal(f.founder.gold, 0);
  assert.equal(f.db.gov.treasury, 520100);
  assert.equal(r.data.shop.total, 500);
  assert.equal(r.data.shop.orders[0].n, 300);
  assert.equal(r.data.shop.held, 500);
  assert.equal(attempt(d.draft).status, 400);
  assert.equal(f.db.gov.treasury, 520100);
});

test('商号股份按总股数分红，禁止拆分收购，收齐股份后统一过户并可以退出上市', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.spot.testPrice = 50000;
  const farm = { x: 1, y: 0, kind: 'farm', owner: 'a', testPrice: 50000 };
  f.db.world.plots.push(farm);
  const d = f.call(f.founder, null, 'GET').data.listing;
  const opened = f.call(f.founder, { op: 'list', total: 1000, price: 10, draft: d.draft });
  assert.equal(opened.status, 200);
  const shop = opened.data.shop;
  assert.equal(shop.assets.length, 2);
  const trade = (who, body) => f.call(who, { id: shop.id, ...body });
  assert.equal(trade(f.buyer, { op: 'buy', n: 600, price: 10, order: shop.orders[0].id }).status, 200);
  assert.equal(f.spot.owner, 'a', '普通增持不强行迁移经营权');
  f.spot.pending = 1000;
  f.B.collect(f.founder, f.spot);
  assert.equal(f.buyer.book.in.dividend, 564);
  assert.equal(f.founder.book.in.shop, 376);
  assert.equal(f.take(f.challenger, '', { x: 0, y: 0, offer: 20000 }).status, 400);
  assert.equal(trade(f.founder, { op: 'withdraw' }).status, 400);
  const o = trade(f.founder, { op: 'offer', n: 400, price: 11 });
  assert.equal(trade(f.buyer, { op: 'buy', n: 400, price: 11, order: o.data.shop.orders[0].id }).status, 200);
  assert.equal(f.spot.owner, 'b');
  assert.equal(farm.owner, 'b');
  assert.equal(trade(f.buyer, { op: 'withdraw' }).status, 200);
  assert.equal(farm.stockCompany, undefined);
  assert.equal(f.spot.stockCompany, undefined);
  assert.equal(f.db.stockCompanies.length, 0);
});

test('分批买到 51 股取得经营权，买齐取得整铺；旧收益按旧持股结清', () => {
  const f = fixture();
  f.legacy();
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
  f.legacy();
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
  f.legacy();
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
  f.legacy();
  const o = f.offer(f.founder, 30, 10);
  f.buy(f.buyer, o, 20);
  f.spot.pending = 1000;
  f.S.onReset(f.founder);
  assert.equal(f.spot.owner, 'b');
  assert.equal(f.buyer.book.in.dividend, 188);
  assert.deepEqual(f.spot.stock.holders, { b: 20, '@fiscal': 80 });
  assert.equal(f.spot.stock.orders.length, 0);
});
