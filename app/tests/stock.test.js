'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const day = (at) => new Date(at + 8 * 3600000).toISOString().slice(0, 10);

function fixture() {
  const now = Date.now();
  const users = ['a', 'b', 'c', 'admin'].map((id) => ({ id, name: id, gold: 20000, bank: 0, bag: {}, isAdmin: id === 'admin' }));
  const [founder, buyer, challenger, admin] = users;
  const spot = { x: 0, y: 0, kind: 'shop', shopType: 'diner', bld: 'store', owner: founder.id, size: 1,
    builtAt: now - 3 * 86400000, today: { d: day(now), rev: 300 }, shelf: { radish: 4 }, pending: 0 };
  const db = { users, world: { plots: [spot] }, gov: { treasury: 20100, ledger: [] }, estate: [], takeovers: [],
    chambers: [], contracts: [], jobs: [], reports: [] };
  const w = {
    index: (x) => x, anchorAt: (_, x) => db.world.plots[x], parcelPrice: (_, i) => db.world.plots[i].testPrice || 100,
    shopRate: () => 1, canBuild: () => true,
    plotsOf: (_, id) => db.world.plots.filter((p) => p.owner === id),
    setParcelOwner: (_, i, id) => { db.world.plots[i].owner = id; },
    parcelCells: (_, i) => db.world.parcels?.[i] || [i]
  };
  let i = 0, G, B, S;
  const D = {
    getDb: () => db, world: w, dateKey: day, uid: (prefix) => prefix + (++i),
    CROPS: {}, clean: (s) => String(s || ''),
    G2: () => G, Biz: () => B, Stock: () => S,
    Econ: () => ({ cpi: () => 1, price: () => 10, run: () => false }),
    withBody: (req, res, fn) => fn(req.body),
    json: (res, status, data) => Object.assign(res, { status, data }),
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
  function biz(me, url, body) {
    const res = {};
    B.route({ body }, res, url, 'POST', me);
    return res;
  }
  function legacy() {
    spot.stock = { id: 'st_legacy', holders: { a: 100 }, orders: [], trades: [{ price: 5, n: 1, at: now }], dividends: [] };
  }
  function order(me, body, id = spot.stock.id) { return call(me, { id, ...body }); }
  function offer(me, n, price, id = spot.stock.id) {
    assert.equal(order(me, { op: 'offer', n, price }, id).status, 200);
    return (id === spot.stock?.id ? spot : db.stockCompanies[0]).stock.orders.find((o) => o.by === me.id && !o.ipo);
  }
  function buy(me, o, n, fiscal = false, id = spot.stock?.id) {
    return order(me, { op: 'buy', n, price: o.price, order: o.id, fiscal }, id);
  }
  function take(me, path, body) { const res = {}; G.route({ body }, res, '/api/g2/takeover' + path, 'POST', me); return res; }
  return { db, founder, buyer, challenger, admin, spot, S, G, B, now, call, biz, legacy, order, offer, buy, take };
}

test('估值达标后总股本为 1,000 股，默认按固定发行价挂牌 499 股', () => {
  const f = fixture();
  f.founder.gold = 1000000;
  f.spot.shelf.radish = 100000;
  f.spot.stock = { id: 'old_empty', holders: { a: 100 }, orders: [], trades: [], dividends: [] };
  f.S.tick(f.now);
  const preview = () => f.call(f.founder, null, 'GET').data.listing;
  assert.equal(preview().qualified, false, '仓库货和现金不得计入估值');
  assert.equal(f.spot.stock, undefined, '没有任何交易的旧占位挂牌退出');
  f.spot.testPrice = 99999 - f.B.buildValue({ ...f.spot, shelf: {} });
  const home = { x: 1, y: 0, kind: 'shop', shopType: 'home', owner: 'a', testPrice: 500000 };
  f.db.world.plots.push(home);
  const below = preview();
  assert.equal(below.estimate, 99999);
  assert.equal(below.qualified, false);
  assert.equal(f.call(f.founder, { op: 'list', draft: below.draft }).status, 400);
  f.spot.testPrice++;
  const d = preview();
  assert.equal(d.estimate, 100000);
  assert.equal(d.price, 100);
  assert.equal(d.qualified, true);
  assert.equal(d.assets.length, 1, '私宅不计入估值');
  assert.equal(f.call(f.founder, { op: 'list', draft: d.draft, total: 500, price: d.price }).status, 400, '不可修改总股本');
  assert.equal(f.call(f.founder, { op: 'list', draft: d.draft, price: 999 }).status, 400, '不可修改发行价');
  f.founder.gold = 499999;
  assert.equal(f.call(f.founder, { op: 'list', draft: d.draft, price: d.price }).status, 400);
  f.founder.gold = 500000;
  const r = f.call(f.founder, { op: 'list', draft: d.draft, total: 1000, price: d.price });
  assert.equal(r.status, 200);
  assert.equal(f.founder.gold, 0);
  assert.equal(f.db.gov.treasury, 520100);
  assert.equal(r.data.shop.total, 1000);
  assert.equal(r.data.rule.ipoShares, 499);
  assert.equal(r.data.shop.orders[0].n, 499, '首批挂牌 499 股');
  assert.equal(r.data.shop.orders[0].ipo, true);
  assert.equal(r.data.shop.orders[0].price, 100);
  assert.equal(r.data.shop.held, 1000);
  assert.equal(r.data.shop.free, 501);
  assert.equal(r.data.shop.band.low, 80);
  assert.equal(r.data.shop.band.high, 120);
  // 发行单不可撤，自由股也不能挂出价格带
  const ipo = r.data.shop.orders[0];
  assert.equal(f.buy(f.buyer, ipo, 500, false, r.data.shop.id).status, 400);
  assert.equal(f.call(f.founder, { op: 'cancel', id: r.data.shop.id, order: ipo.id }).status, 400);
  assert.equal(f.call(f.founder, { op: 'offer', id: r.data.shop.id, n: 10, price: 200 }).status, 400);
  assert.equal(f.call(f.founder, { op: 'offer', id: r.data.shop.id, n: 10, price: 79 }).status, 400);
});

test('发行股买回要付钱，收账分红，501 股的股东到退市才接收资产', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.buyer.gold = 200000;
  f.spot.testPrice = 50000 - f.B.buildValue({ ...f.spot, shelf: {} });
  const farm = { x: 1, y: 0, kind: 'farm', owner: 'a', testPrice: 50000 };
  f.db.world.plots.push(farm);
  const d = f.call(f.founder, null, 'GET').data.listing;
  const opened = f.call(f.founder, { op: 'list', draft: d.draft });
  assert.equal(opened.status, 200);
  const shop = opened.data.shop;
  const co = f.db.stockCompanies[0];
  const ipo = shop.orders[0];
  assert.equal(ipo.price, 100);
  assert.equal(ipo.n, 499);
  const listedGold = f.founder.gold, listedTreasury = f.db.gov.treasury;
  // 买回自己的发行股：钱付给卖家（自己），金库只收 5% 税
  const buyback = f.call(f.founder, { id: shop.id, op: 'buy', order: ipo.id, n: 40, price: ipo.price });
  assert.equal(buyback.status, 200);
  assert.equal(f.founder.gold, listedGold - 200);
  assert.equal(f.db.gov.treasury, listedTreasury + 200);
  assert.equal(buyback.data.shop.free, 541);
  assert.equal(buyback.data.shop.held, 1000);
  assert.equal(f.call(f.founder, { id: shop.id, op: 'offer', n: 40, price: 121 }).status, 400);
  // 买家从发行单和掌柜自行挂出的卖单合计买入 500 股，钱进原持有人账（扣 5% 税）。
  const ipoLeft = co.stock.orders.find((o) => o.ipo);
  assert.equal(f.buy(f.buyer, ipoLeft, 459, false, shop.id).status, 200);
  const extra = f.offer(f.founder, 41, 100, shop.id);
  assert.equal(f.buy(f.buyer, extra, 41, false, shop.id).status, 200);
  assert.equal(co.stock.holders.b, 500);
  assert.equal(co.owner, 'a');
  assert.equal(f.spot.owner, 'a');
  assert.equal(f.buyer.gold, 200000 - 500 * 100);
  assert.equal(f.founder.gold, listedGold - 200 + Math.round(500 * 100 * 0.95));
  assert.equal(f.founder.book.in.stock, Math.round(40 * 100 * 0.95) + Math.round(500 * 100 * 0.95));
  assert.equal(co.owner, 'a');
  f.spot.pending = 1000;
  f.B.collect(f.founder, f.spot);
  assert.equal(f.buyer.book.in.dividend, 470);
  assert.equal(f.founder.book.in.shop, 470);
  assert.equal(f.take(f.challenger, '', { x: 0, y: 0, offer: 20000 }).status, 400);
  assert.ok(f.S.blockRestructure(f.spot));
  // 再买 1 股（共 501 股）：成为控股股东，掌柜继续经营。
  assert.equal(f.call(f.founder, { id: shop.id, op: 'offer', n: 1, price: 120 }).status, 200);
  const last = co.stock.orders.find((o) => !o.ipo);
  const controlBuy = f.call(f.buyer, { id: shop.id, op: 'buy', order: last.id, n: 1, price: 120 });
  assert.equal(controlBuy.status, 200);
  assert.equal(controlBuy.data.shop.holders.find((h) => h.me).majority, true);
  assert.equal(controlBuy.data.shop.holders.find((h) => h.me).controls, false);
  f.S.tick(f.now + 60000);
  assert.equal(co.owner, 'a');
  assert.equal(f.spot.owner, 'a');
  assert.equal(farm.owner, 'a');
  assert.equal(f.spot.stockCompany, shop.id);
  assert.equal(f.spot.shelf.radish, 4);
  assert.match(f.call(f.founder, { id: shop.id, op: 'withdraw' }).data.error, /由控股股东/);
  const { due, per } = f.call(f.buyer, null, 'GET', '/api/stock?id=' + shop.id).data.shop.buyout;
  assert.equal(f.call(f.buyer, { id: shop.id, op: 'withdraw', due, per }).status, 200);
  assert.equal(f.spot.owner, 'b');
  assert.equal(farm.owner, 'b');
  assert.equal(f.founder.bag.radish, 4, '退市交接退还原掌柜的商品库存');
  assert.equal(farm.stockCompany, undefined);
  assert.equal(f.spot.stockCompany, undefined);
  assert.equal(f.db.stockCompanies.length, 0);
});

test('管理员个人采购与财政采购均不受限制，并支持 NPC 散户流通', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.admin.gold = 600000;
  f.buyer.gold = 200000;
  f.db.gov.treasury = 500000;
  f.spot.testPrice = 100000;
  const d = f.call(f.founder, null, 'GET').data.listing;
  const opened = f.call(f.founder, { op: 'list', draft: d.draft });
  const id = opened.data.shop.id;
  const ipo = opened.data.shop.orders[0];
  // 普通用户无权用财政采购
  assert.equal(f.call(f.buyer, { id, op: 'buy', order: ipo.id, n: 1, price: ipo.price, fiscal: true }).status, 403);
  // 管理员先以个人账户买 200 股，并挂出一张个人卖单
  assert.equal(f.call(f.admin, { id, op: 'buy', order: ipo.id, n: 40, price: ipo.price }).status, 200);
  const adminOffer = f.call(f.admin, { id, op: 'offer', n: 20, price: 110 }).data.shop.orders.find((o) => o.mine && !o.ipo);
  // 管理员可以用镇财政采购自己个人的卖单（解除原有限制）
  const fiscBuyOwn = f.call(f.admin, { id, op: 'buy', order: adminOffer.id, n: 20, price: 110, fiscal: true });
  assert.equal(fiscBuyOwn.status, 200);
  assert.equal(fiscBuyOwn.data.shop.fiscal, 20);
  // 管理员挂出财政卖单后，也可以用自己的个人账户买回
  const fiscOfferRes = f.call(f.admin, { id, op: 'offer', n: 10, price: 115, fiscal: true });
  assert.equal(fiscOfferRes.status, 200);
  const fiscOrder = fiscOfferRes.data.shop.orders.find((o) => o.fiscal);
  const personalBuyFiscal = f.call(f.admin, { id, op: 'buy', order: fiscOrder.id, n: 5, price: 115 });
  assert.equal(personalBuyFiscal.status, 200);
  assert.equal(personalBuyFiscal.data.shop.fiscal, 15);
  // NPC 散户每小时从盘口买入低估挂单，并在估值上方挂单流通
  f.S.tick(f.now + 3600000);
  const co = f.db.stockCompanies[0];
  assert.ok((co.stock.holders['@npc'] || 0) > 0, 'NPC 应当自动采购低估发行股');
  const npcOrder = co.stock.orders.find((o) => o.by === '@npc');
  assert.ok(npcOrder && npcOrder.price > co.stock.issuePrice, 'NPC 应当把买到的股份挂牌流通');
  // 玩家也可以直接买入 NPC 挂单
  const buyNpc = f.call(f.buyer, { id, op: 'buy', order: npcOrder.id, n: 2, price: npcOrder.price });
  assert.equal(buyNpc.status, 200);
});

test('上市后资产仍可盖房改造、注入新地，且动态估值随之变化', () => {
  const f = fixture();
  f.founder.gold = 1000000;
  f.spot.testPrice = 60000;
  const lot = { x: 1, y: 0, kind: 'farm', owner: 'a', testPrice: 50000 };
  const extra = { x: 2, y: 0, kind: 'farm', owner: 'a', testPrice: 40000 };
  f.db.world.plots.push(lot);
  const d = f.call(f.founder, null, 'GET').data.listing;
  const listed = f.call(f.founder, { op: 'list', draft: d.draft });
  const id = listed.data.shop.id;
  const valBefore = listed.data.shop.value;
  // 上市后在商号空地上盖房：允许盖房
  assert.equal(f.biz(f.founder, '/api/biz/build', { x: 1, y: 0, bld: 'store', use: 'grocery', name: '分店' }).status, 200);
  assert.equal(lot.kind, 'shop');
  // 上市后改造铺子：允许改造
  assert.equal(f.biz(f.founder, '/api/biz/convert', { x: 1, y: 0, bld: 'store', use: 'flower' }).status, 200);
  assert.equal(lot.shopType, 'flower');
  // 注入新地：估值上升
  f.db.world.plots.push(extra);
  const afterBuild = f.call(f.founder, null, 'GET', '/api/stock?id=' + id).data.shop;
  assert.ok(afterBuild.value > valBefore, '盖房后商号估值上升');
  const afterInject = f.call(f.founder, { id, op: 'inject', x: 2, y: 0 });
  assert.equal(afterInject.status, 200);
  assert.ok(afterInject.data.shop.value > afterBuild.value, '注入资产后商号估值上升');
  // 新分店收账同样触发股份分红
  const ipo = afterInject.data.shop.orders.find((o) => o.ipo);
  f.call(f.buyer, { id, op: 'buy', order: ipo.id, n: 100, price: ipo.price });
  lot.pending = 1000;
  f.B.collect(f.founder, lot);
  assert.equal(f.buyer.book.in.dividend, 94);
  const afterProfit = f.call(f.founder, null, 'GET', '/api/stock?id=' + id).data.shop;
  assert.ok(afterProfit.value > afterInject.data.shop.value, '经营盈利提高商号动态估值');
});

const DAY = 86400000;
function openCompany(f) {
  f.founder.gold = 600000;
  f.spot.testPrice = 100000 - f.B.buildValue({ ...f.spot, shelf: {} });
  const { draft } = f.call(f.founder, null, 'GET').data.listing;
  assert.equal(f.call(f.founder, { op: 'list', draft }).status, 200);
  return f.db.stockCompanies[0];
}
function tickDays(f, count, first = 1) {
  for (let i = first; i < first + count; i++) f.S.tick(f.now + i * DAY);
}

test('亏损与空盘只提示，哪怕价格历史极低也不强退', () => {
  const f = fixture(), co = openCompany(f);
  f.spot.testPrice += 50000;
  co.stock.orders = [];
  co.stock.marketPrice = 1;
  for (let i = 0; i < 8; i++) {
    co.stock.dividends.unshift({ day: day(f.now + i * DAY), amount: 0, loss: 100 });
    tickDays(f, 1, i + 1);
  }
  assert.equal(f.db.stockCompanies.length, 1);
  assert.equal(co.stock.lossDays, 8);
  assert.equal(co.stock.lowDays, 0);
});

test('低估值须连续七次日检，回升后重计，股权分散时原掌柜足额回购', () => {
  const f = fixture(), co = openCompany(f);
  const id = co.stock.id, ipo = co.stock.orders[0];
  f.buyer.gold = f.challenger.gold = 80000;
  assert.equal(f.buy(f.buyer, ipo, 350, false, id).status, 200);
  assert.equal(f.buy(f.challenger, f.offer(f.founder, 350, 100, id), 350, false, id).status, 200);
  f.spot.testPrice = 20000;
  tickDays(f, 6);
  assert.equal(co.stock.lowDays, 6);
  f.spot.testPrice = 100000;
  tickDays(f, 1, 7);
  assert.equal(co.stock.lowDays, 0);
  f.spot.testPrice = 20000;
  const founderShares = co.stock.holders.a;
  const goldBefore = f.founder.gold, buyerBefore = f.buyer.gold;
  const per = Math.ceil(f.S.assetValue(co) / 1000);
  tickDays(f, 7, 8);
  assert.equal(f.db.stockCompanies.length, 0);
  assert.equal(f.spot.owner, f.founder.id);
  assert.equal(f.spot.stockCompany, undefined);
  assert.equal(f.founder.gold, goldBefore - (1000 - founderShares) * per);
  assert.equal(f.buyer.gold, buyerBefore + 350 * per);
});

test('强制退市时控股股东可用地块补足差价，剩余资产只交割一次', () => {
  const f = fixture(), co = openCompany(f);
  const id = co.stock.id;
  f.buyer.gold = 60000;
  assert.equal(f.buy(f.buyer, f.offer(f.founder, 501, 100, id), 501, false, id).status, 200);
  const before = f.S.assetValue(co);
  assert.equal(f.biz(f.buyer, '/api/biz/convert', { x: 0, y: 0, bld: 'house', use: 'home' }).status, 400);
  assert.equal(f.biz(f.founder, '/api/biz/convert', { x: 0, y: 0, bld: 'house', use: 'home' }).status, 200);
  assert.ok(f.S.assetValue(co) < before);
  f.spot.testPrice = 20001;
  const farm = { x: 2, y: 0, owner: f.founder.id, kind: 'farm', testPrice: 3000, stockCompany: id };
  f.db.world.plots.push({ x: 1, y: 0, owner: f.founder.id, kind: null }, farm);
  f.db.world.parcels = { 0: [0, 1] };
  f.buyer.gold = 0;
  const fiscalBefore = f.db.gov.treasury;
  const founderBefore = f.founder.gold;
  const due = Math.ceil(f.S.assetValue(co) / 1000) * 499;
  const land = f.S.assetValue(co) - farm.testPrice;
  tickDays(f, 6);
  assert.equal(f.db.stockCompanies.length, 1);
  tickDays(f, 2, 7);
  assert.equal(f.db.stockCompanies.length, 0);
  assert.equal(f.db.gov.treasury, fiscalBefore - land);
  assert.equal(f.founder.gold, founderBefore + due);
  assert.equal(f.buyer.gold, land - due);
  assert.deepEqual(f.db.world.plots.map((plot) => plot.owner), [null, null, f.buyer.id]);
  assert.equal(farm.stockCompany, undefined);
  assert.equal(f.db.world.plots[0].bld, undefined);
  assert.equal(f.db.stockDelisted.length, 1);
  assert.equal(f.db.gov.ledger.filter((entry) => entry.text.includes('按估值回收地产')).length, 1);
});

test('无人控股时原掌柜可主动退市，现金不足只回收确认过的地块', () => {
  const f = fixture(), co = openCompany(f);
  const id = co.stock.id, ipo = co.stock.orders[0];
  f.buyer.gold = f.challenger.gold = 80000;
  assert.equal(f.buy(f.buyer, ipo, 350, false, id).status, 200);
  assert.equal(f.buy(f.challenger, f.offer(f.founder, 350, 100, id), 350, false, id).status, 200);
  f.spot.testPrice -= 30000;
  f.db.world.plots.push({ x: 1, y: 0, owner: f.founder.id, kind: 'farm', testPrice: 30000, stockCompany: id });
  f.founder.gold = 50000;
  assert.equal(f.call(f.buyer, null, 'GET', '/api/stock?id=' + id).data.shop.buyout, undefined);
  const quote = f.call(f.founder, null, 'GET', '/api/stock?id=' + id).data.shop.buyout;
  assert.deepEqual([quote.due, quote.cash, quote.land, quote.change], [70000, 50000, 30000, 10000]);
  assert.equal(f.order(f.founder, { op: 'withdraw', due: quote.due, per: quote.per }, id).status, 400);
  assert.equal(f.db.world.plots[1].owner, f.founder.id);
  assert.equal(f.order(f.founder, { op: 'withdraw', due: quote.due, per: quote.per, settlement: quote.settlement }, id).status, 200);
  assert.equal(f.founder.gold, 10000);
  assert.equal(f.buyer.gold, 80000);
  assert.equal(f.challenger.gold, 80000);
  assert.equal(f.spot.owner, f.founder.id);
  assert.equal(f.spot.stockCompany, undefined);
  assert.equal(f.db.world.plots[1].owner, null);
});

test('发行单及存量卖单保持原价，存量股东与记录不重置', () => {
  const f = fixture(), co = openCompany(f);
  const id = co.stock.id, ipo = co.stock.orders[0];
  ipo.n = 1000; // 旧规则下已经挂出的发行单
  const price = ipo.price;
  assert.equal(f.buy(f.buyer, ipo, 5, false, id).status, 200);
  const previousTrade = co.stock.trades[0];
  const order = f.offer(f.buyer, 2, 115, id);
  f.spot.testPrice += 200000;
  f.S.tick(f.now + 60000);
  const view = f.call(f.buyer, null, 'GET', '/api/stock?id=' + id).data.shop;
  assert.ok(view.band.low > 115);
  assert.equal(ipo.price, price);
  assert.ok(ipo.n > 499, '存量发行单不会被缩减为新上市商号的默认数量');
  assert.equal(order.price, 115);
  assert.equal(co.stock.holders.b, 5);
  assert.ok(co.stock.trades.includes(previousTrade));
  assert.equal(f.call(f.buyer, { id, op: 'offer', n: 2, price: 115 }).status, 400);
  assert.equal(f.buy(f.challenger, order, 1, false, id).status, 200);
});

test('主动退市按资产底价并足额回购，买方的两家商号各自独立', () => {
  const f = fixture(), co = openCompany(f);
  const id = co.stock.id;
  f.buyer.gold = 900000;
  f.db.world.plots.push({ x: 1, y: 0, kind: 'farm', owner: 'b', testPrice: 100000 });
  const { draft } = f.call(f.buyer, null, 'GET').data.listing;
  assert.equal(f.call(f.buyer, { op: 'list', draft }).status, 200);
  const home = f.db.stockCompanies[1];
  assert.equal(f.buy(f.buyer, f.offer(f.founder, 501, 100, id), 501, false, id).status, 200);
  assert.equal(co.owner, 'a');
  assert.equal(f.S.assetsOf(home).length, 1);
  co.stock.dividends = [{ day: day(f.now), amount: 0, loss: 11000 }];
  const { per, due } = f.call(f.buyer, null, 'GET', '/api/stock?id=' + id).data.shop.buyout;
  assert.equal(per, 100);
  assert.equal(due, 49900);
  const initial = f.buyer.gold;
  assert.equal(f.order(f.buyer, { op: 'withdraw', per: per - 1, due }, id).status, 400);
  assert.equal(f.buyer.gold, initial);
  f.buyer.gold = due - 1;
  assert.equal(f.order(f.buyer, { op: 'withdraw', per, due }, id).status, 400);
  assert.equal(f.db.stockCompanies.length, 2);
  f.buyer.gold = due;
  const sellerBefore = f.founder.gold;
  assert.equal(f.order(f.buyer, { op: 'withdraw', per, due }, id).status, 200);
  assert.equal(f.founder.gold, sellerBefore + due);
  assert.equal(f.buyer.gold, 0);
  assert.equal(f.spot.owner, 'b');
  assert.equal(f.spot.stockCompany, undefined);
  assert.deepEqual(f.db.stockCompanies, [home]);
});

test('兼容旧版商铺股：公示阻止交易与掌柜重开按原股保留权益', () => {
  const f = fixture();
  f.legacy();
  const o = f.offer(f.founder, 40, 10);
  assert.equal(f.buy(f.buyer, o, 30).status, 200);
  assert.equal(f.take(f.challenger, '', { x: 0, y: 0, offer: 2000 }).status, 200);
  const t = f.db.takeovers[0];
  assert.equal(f.buy(f.buyer, o, 1).status, 400);
  f.G.tick(t.endsAt + 1);
  assert.equal(t.state, 'done');
  assert.equal(f.spot.owner, 'c');
  assert.deepEqual(f.spot.stock.holders, { c: 100 });
  // 重开没收
  const f2 = fixture();
  f2.legacy();
  const o2 = f2.offer(f2.founder, 30, 10);
  f2.buy(f2.buyer, o2, 20);
  f2.spot.pending = 1000;
  f2.S.onReset(f2.founder);
  assert.equal(f2.spot.owner, 'b');
  assert.equal(f2.buyer.book.in.dividend, 188);
  assert.deepEqual(f2.spot.stock.holders, { b: 20, '@fiscal': 80 });
});
