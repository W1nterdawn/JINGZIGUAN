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
    setParcelOwner: (_, i, id) => { db.world.plots[i].owner = id; }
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

test('估值达标开放筹备，固定1000股按发行价全额挂牌且不可改价', () => {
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
  assert.equal(f.call(f.founder, { op: 'list', draft: d.draft, total: 500, price: d.price }).status, 400, '不可修改发行股数');
  assert.equal(f.call(f.founder, { op: 'list', draft: d.draft, price: 999 }).status, 400, '不可修改发行价');
  f.founder.gold = 499999;
  assert.equal(f.call(f.founder, { op: 'list', draft: d.draft, price: d.price }).status, 400);
  f.founder.gold = 500000;
  const r = f.call(f.founder, { op: 'list', draft: d.draft, total: 1000, price: d.price });
  assert.equal(r.status, 200);
  assert.equal(f.founder.gold, 0);
  assert.equal(f.db.gov.treasury, 520100);
  assert.equal(r.data.shop.total, 1000);
  assert.equal(r.data.shop.orders[0].n, 1000, '1000 股全部按基准价挂出');
  assert.equal(r.data.shop.orders[0].ipo, true);
  assert.equal(r.data.shop.orders[0].price, 100);
  assert.equal(r.data.shop.held, 1000);
  assert.equal(r.data.shop.free, 0);
  assert.equal(r.data.shop.band.low, 80);
  assert.equal(r.data.shop.band.high, 120);
  // 发行单不可撤，自由股也不能挂出价格带
  const ipo = r.data.shop.orders[0];
  assert.equal(f.call(f.founder, { op: 'cancel', id: r.data.shop.id, order: ipo.id }).status, 400);
  assert.equal(f.call(f.founder, { op: 'offer', id: r.data.shop.id, n: 10, price: 200 }).status, 400);
  assert.equal(f.call(f.founder, { op: 'offer', id: r.data.shop.id, n: 10, price: 79 }).status, 400);
});

test('发行股买回要付钱，价格带内改挂，收账分红，超过60%经营者易主', () => {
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
  assert.equal(ipo.n, 1000);
  const listedGold = f.founder.gold, listedTreasury = f.db.gov.treasury;
  // 买回自己的发行股：钱付给卖家（自己），金库只收 5% 税
  const buyback = f.call(f.founder, { id: shop.id, op: 'buy', order: ipo.id, n: 40, price: ipo.price });
  assert.equal(buyback.status, 200);
  assert.equal(f.founder.gold, listedGold - 200);
  assert.equal(f.db.gov.treasury, listedTreasury + 200);
  assert.equal(buyback.data.shop.free, 40);
  assert.equal(buyback.data.shop.held, 1000);
  assert.equal(f.call(f.founder, { id: shop.id, op: 'offer', n: 40, price: 121 }).status, 400);
  // 买家从发行单买 600 股：正好 60%，尚未易主；钱进原持有人账（扣 5% 税）
  const ipoLeft = co.stock.orders.find((o) => o.ipo);
  assert.equal(f.call(f.buyer, { id: shop.id, op: 'buy', order: ipoLeft.id, n: 600, price: 100 }).status, 200);
  assert.equal(co.stock.holders.b, 600);
  assert.equal(co.owner, 'a');
  assert.equal(f.spot.owner, 'a');
  assert.equal(f.buyer.gold, 200000 - 600 * 100);
  assert.equal(f.founder.gold, listedGold - 200 + Math.round(600 * 100 * 0.95));
  assert.equal(f.founder.book.in.stock, Math.round(40 * 100 * 0.95) + Math.round(600 * 100 * 0.95));
  assert.equal(co.owner, 'a');
  f.spot.pending = 1000;
  f.B.collect(f.founder, f.spot);
  assert.equal(f.buyer.book.in.dividend, 564);
  assert.equal(f.founder.book.in.shop, 376);
  assert.equal(f.take(f.challenger, '', { x: 0, y: 0, offer: 20000 }).status, 400);
  assert.ok(f.S.blockRestructure(f.spot));
  // 再买 1 股（共 601 股 > 60%）：没退市前资产仍是原掌柜的
  assert.equal(f.call(f.founder, { id: shop.id, op: 'offer', n: 1, price: 120 }).status, 200);
  const last = co.stock.orders.find((o) => !o.ipo);
  const controlBuy = f.call(f.buyer, { id: shop.id, op: 'buy', order: last.id, n: 1, price: 120 });
  assert.equal(controlBuy.status, 200);
  assert.equal(co.owner, 'a');
  assert.equal(f.spot.owner, 'a');
  assert.equal(farm.owner, 'a');
  assert.equal(f.spot.shelf.radish, 4, '没退市前货架还在原掌柜手里');
  assert.equal(f.call(f.founder, { id: shop.id, op: 'withdraw', due: 1 }).status, 400);
  const due = f.call(f.buyer, null, 'GET', '/api/stock?id=' + shop.id).data.shop.buyout.due;
  assert.equal(f.call(f.buyer, { id: shop.id, op: 'withdraw', due }).status, 200);
  assert.equal(f.spot.owner, 'b');
  assert.equal(farm.owner, 'b');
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

test('亏损风险警示与强制退市机制：连续亏损7天或估值跌破5万清算退市', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.buyer.gold = 100000;
  f.spot.testPrice = 100000;
  const d = f.call(f.founder, null, 'GET').data.listing;
  const opened = f.call(f.founder, { op: 'list', draft: d.draft });
  const co = f.db.stockCompanies[0];
  const ipo = opened.data.shop.orders[0];
  assert.equal(f.call(f.buyer, { id: co.stock.id, op: 'buy', order: ipo.id, n: 100, price: ipo.price }).status, 200);
  // 模拟连续亏损：通过 dividends 记入亏损并推进日期
  let t = f.now;
  for (let k = 1; k <= 3; k++) {
    co.stock.dividends.unshift({ day: day(t), amount: 0, loss: 500 });
    t += 86400000;
    f.S.tick(t);
  }
  assert.equal(f.db.stockCompanies.length, 1);
  const warned = f.call(f.founder, null, 'GET', '/api/stock?id=' + co.stock.id).data.shop;
  assert.match(warned.risk, /连续亏损 3 天/);
  // 再亏损 4 天（累计 7 天）：强制退市并按每股资产净值清算给外部股东
  const buyerGoldBefore = f.buyer.gold;
  for (let k = 4; k <= 7; k++) {
    co.stock.dividends.unshift({ day: day(t), amount: 0, loss: 500 });
    t += 86400000;
    f.S.tick(t);
  }
  assert.equal(f.db.stockCompanies.length, 0, '连续亏损 7 天应强制退市');
  assert.equal(f.spot.stockCompany, undefined);
  assert.ok(f.buyer.gold > buyerGoldBefore, '退市清算应赔偿外部股东');
  assert.match(f.db.stockDelisted[0].why, /连续亏损 7 天/);
});

test('估值跌破5万触发强制退市', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.spot.testPrice = 100000;
  const d = f.call(f.founder, null, 'GET').data.listing;
  f.call(f.founder, { op: 'list', draft: d.draft });
  assert.equal(f.db.stockCompanies.length, 1);
  f.spot.testPrice = 20000;
  f.S.tick(f.now + 86400000);
  assert.equal(f.db.stockCompanies.length, 0, '估值跌破 50000 强制退市');
  assert.match(f.db.stockDelisted[0].why, /估值跌破/);
});

test('成交把市值锚逐步推高，下一档挂单跟着放宽', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.buyer.gold = 200000;
  f.spot.testPrice = 100000 - f.B.buildValue({ ...f.spot, shelf: {} });
  const d = f.call(f.founder, null, 'GET').data.listing;
  const opened = f.call(f.founder, { op: 'list', draft: d.draft });
  const id = opened.data.shop.id;
  assert.equal(opened.data.shop.band.mid, 100);
  const ipo = opened.data.shop.orders[0];
  assert.equal(f.call(f.founder, { id, op: 'buy', order: ipo.id, n: 10, price: ipo.price }).status, 200);
  assert.equal(f.call(f.founder, { id, op: 'offer', n: 10, price: 120 }).status, 200);
  const ask = f.db.stockCompanies[0].stock.orders.find((o) => !o.ipo);
  assert.equal(f.call(f.buyer, { id, op: 'buy', order: ask.id, n: 10, price: 120 }).status, 200);
  const again = f.call(f.founder, null, 'GET', '/api/stock?id=' + id).data.shop;
  assert.equal(again.band.market, 120);
  assert.equal(again.band.mid, 120);
  assert.equal(again.band.high, 144);
  const ipo2 = again.orders.find((o) => o.ipo);
  const treasury = f.db.gov.treasury;
  assert.equal(f.call(f.founder, { id, op: 'buy', order: ipo2.id, n: 10, price: ipo2.price }).status, 200);
  assert.equal(f.db.gov.treasury, treasury + Math.round(10 * ipo2.price * 0.05));
  assert.equal(f.call(f.founder, { id, op: 'offer', n: 10, price: 145 }).status, 400);
  assert.equal(f.call(f.founder, { id, op: 'offer', n: 10, price: 144 }).status, 200);
});

test('估值冲出价格带后，市值锚每小时最多靠拢两成', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.spot.testPrice = 100000 - f.B.buildValue({ ...f.spot, shelf: {} });
  const d = f.call(f.founder, null, 'GET').data.listing;
  const opened = f.call(f.founder, { op: 'list', draft: d.draft });
  const co = f.db.stockCompanies[0];
  co.stock.marketPrice = 100;
  co.stock.marketSet = true;
  co.stock.anchorHour = Math.floor(f.now / 3600000);
  co.stock.npcHour = Math.floor((f.now + 3600000) / 3600000);
  co.stock.crowdHour = co.stock.npcHour;
  f.spot.testPrice += 200000;
  f.S.tick(f.now + 3600000);
  assert.equal(Math.ceil(f.S.valuation(co) / 1000), 300);
  assert.equal(co.stock.marketPrice, 120);
});

test('已上市商号按估值退回股份后自动重挂，不再收上市费', () => {
  const f = fixture();
  f.founder.gold = 100000;
  f.buyer.gold = 0;
  f.spot.testPrice = 100000;
  const id = 'co_old';
  f.spot.stockCompany = id;
  f.db.stockCompanies = [{
    company: true, title: '旧商号', owner: 'a',
    stock: {
      id, total: 1000, holders: { a: 700, b: 300 },
      orders: [{ id: 'so_old', by: 'b', n: 50, price: 999999, at: f.now }],
      trades: [{ price: 50, n: 1, at: f.now }], dividends: [],
      issuePrice: 80, issueValue: 80000
    }
  }];
  f.S.tick(f.now);
  const co = f.db.stockCompanies[0];
  assert.equal(co.stock.rules, 3);
  assert.equal(co.stock.holders.b, undefined);
  assert.equal(Object.values(co.stock.holders).reduce((n, k) => n + k, 0), 1000);
  const ipo = co.stock.orders.find((o) => o.ipo);
  assert.ok(ipo && ipo.by === 'a' && ipo.n >= 900 && ipo.n <= 1000 && ipo.price < 999999);
  assert.equal(f.buyer.gold, 30000);
  assert.equal(f.buyer.book.in.stock, 30000);
  assert.ok(f.db.gov.treasury < 20100 + 500000, '重新上市不收 50 万上市费');
  const buyerGold = f.buyer.gold;
  f.S.tick(f.now + 120000);
  assert.equal(f.buyer.gold, buyerGold);
  assert.equal(f.db.stockCompanies.length, 1);
});

test('散户人群会互相买卖，把股价抬离发行价', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.spot.testPrice = 100000 - f.B.buildValue({ ...f.spot, shelf: {} });
  const d = f.call(f.founder, null, 'GET').data.listing;
  assert.equal(f.call(f.founder, { op: 'list', draft: d.draft }).status, 200);
  const co = f.db.stockCompanies[0];
  const hour = Math.floor((f.now + 3600000) / 3600000);
  f.db.gov.stockMood = { hour, bias: 2, note: '散户在追高' };
  f.S.tick(f.now + 3600000);
  assert.ok(Object.keys(co.stock.holders).some((id) => id.startsWith('@n')), '应当有多名镇外散户买到股份');
  assert.ok(co.stock.marketPrice > co.stock.issuePrice, '追高的散户应当把市值锚抬上去');
});

test('易主后仍按股份分红，退市才并入新掌柜已有商号', () => {
  const f = fixture();
  f.founder.gold = 1600000;
  f.buyer.gold = 1600000;
  f.spot.testPrice = 100000 - f.B.buildValue({ ...f.spot, shelf: {} });
  const buyerShop = { x: 1, y: 0, kind: 'shop', shopType: 'grocery', bld: 'store', owner: 'b', size: 1, shelf: {}, pending: 0, testPrice: 100000 };
  f.db.world.plots.push(buyerShop);
  const bList = f.call(f.buyer, null, 'GET').data.listing;
  assert.equal(f.call(f.buyer, { op: 'list', draft: bList.draft, price: bList.price }).status, 200);
  const home = f.db.stockCompanies.find((c) => c.owner === 'b');
  const before = f.S.valuation(home);
  const aList = f.call(f.founder, null, 'GET').data.listing;
  assert.equal(f.call(f.founder, { op: 'list', draft: aList.draft, price: aList.price }).status, 200);
  const taken = f.db.stockCompanies.find((c) => c.owner === 'a');
  const ipo = taken.stock.orders[0];
  assert.equal(f.call(f.buyer, { id: taken.stock.id, op: 'buy', order: ipo.id, n: 601, price: ipo.price }).status, 200);
  assert.equal(f.db.stockCompanies.length, 2, '未退市前两家商号都还在');
  assert.equal(taken.owner, 'a');
  assert.equal(f.spot.owner, 'a');
  assert.equal(f.spot.stockCompany, taken.stock.id);
  assert.equal(f.S.valuation(home), before, '未退市前不并入、不改另一家估值');
  f.spot.pending = 1000;
  f.B.collect(f.founder, f.spot);
  assert.equal((f.founder.book.in.shop || 0) + (f.buyer.book.in.dividend || 0), 940);
  assert.ok(f.buyer.book.in.dividend > f.founder.book.in.shop);
  assert.equal(f.call(f.founder, { id: taken.stock.id, op: 'withdraw', due: 1 }).status, 400);
  const due = f.call(f.buyer, null, 'GET', '/api/stock?id=' + taken.stock.id).data.shop.buyout.due;
  assert.equal(f.call(f.buyer, { id: taken.stock.id, op: 'withdraw', due }).status, 200);
  assert.equal(f.spot.owner, 'b');
  assert.equal(f.db.stockCompanies.length, 1);
  assert.equal(f.db.stockCompanies[0], home);
  assert.equal(f.spot.stockCompany, home.stock.id);
  assert.ok(f.S.valuation(home) > before);
});

test('盘口无卖单时每 6 小时基准价降一档，跌破退市线按资产价清算', () => {
  const f = fixture();
  f.founder.gold = 600000;
  f.buyer.gold = 200000;
  f.spot.testPrice = 100000 - f.B.buildValue({ ...f.spot, shelf: {} });
  const d = f.call(f.founder, null, 'GET').data.listing;
  const opened = f.call(f.founder, { op: 'list', draft: d.draft });
  const co = f.db.stockCompanies[0];
  const ipo = opened.data.shop.orders[0];
  assert.equal(f.call(f.buyer, { id: co.stock.id, op: 'buy', order: ipo.id, n: 100, price: ipo.price }).status, 200);
  co.stock.orders = [];
  co.stock.idleSince = f.now;
  co.stock.npcHour = Math.floor((f.now + 6 * 3600000) / 3600000);
  co.stock.crowdHour = co.stock.npcHour;
  f.S.tick(f.now + 6 * 3600000);
  assert.equal(co.stock.marketPrice, 80);
  assert.equal(f.db.stockCompanies.length, 1);
  co.stock.orders = [{ id: 'so_keep', by: 'a', n: 1, price: 80, at: f.now }];
  const kept = co.stock.marketPrice;
  co.stock.npcHour = Math.floor((f.now + 12 * 3600000) / 3600000);
  co.stock.crowdHour = co.stock.npcHour;
  f.S.tick(f.now + 12 * 3600000);
  assert.equal(co.stock.marketPrice, kept, '有卖单就停止下降');
  co.stock.orders = [];
  co.stock.idleSince = f.now + 12 * 3600000;
  const buyerGold = f.buyer.gold;
  f.S.tick(f.now + 36 * 3600000);
  assert.equal(f.db.stockCompanies.length, 0);
  assert.match(f.db.stockDelisted[0].why, /无人挂牌/);
  assert.equal(f.buyer.gold - buyerGold, 100 * 100, '外部股东按资产价清算');
  assert.equal(f.spot.stockCompany, undefined);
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
