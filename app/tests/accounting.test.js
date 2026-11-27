'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);

function fixture() {
  const owner = { id: 'a', name: '甲', gold: 10000, bank: 0, bag: {}, hunger: 0 };
  const buyer = { id: 'b', name: '乙', gold: 10000, bank: 0, bag: {}, hunger: 0 };
  const plot = { x: 0, y: 0, owner: 'a', kind: 'shop', shopType: 'farmshop', bld: 'store', size: 1, shelf: { fert: 10 }, fertPrice: 10, pending: 0 };
  const db = { users: [owner, buyer], world: { plots: [plot] }, gov: { treasury: 10000, ledger: [] }, estate: [], takeovers: [], chambers: [], contracts: [], notices: [], jobs: [] };
  let serial = 0;
  const W = { index: () => 0, anchorAt: () => plot, plotsOf: (_, id) => db.world.plots.filter(p => p.owner === id), parcelPrice: () => 100, setParcelOwner: (_, i, id) => { plot.owner = id; }, shopRate: () => 1, canBuild: () => true };
  const E = { cpi: () => 1, run: () => {}, flowAdd: () => {}, price: () => 12, ITEMS: { radish: { food: 30, serv: 6, name: '白萝卜' } }, servLeft: (p, k) => (p.shelf[k] || 0) * 6, takeServ: (p, k, n) => { p.shelf[k] -= n / 6; } };
  let G, B;
  const D = { getDb: () => db, world: W, dateKey, clean: s => String(s || ''), uid: () => 'id' + ++serial, CROPS: {}, Econ: () => E, Biz: () => B, G2: () => G, save: () => {}, townNote: () => {}, withBody: (req, res, fn) => fn(req.body), json: (res, status, data) => Object.assign(res, { status, data }), worldPayload: () => ({}), statePayload: () => ({}) };
  G = require('../game2')(D); B = require('../biz')(D);
  function call(mod, url, user, body = {}) { const res = {}; mod.route({ body }, res, url, 'POST', user); assert.notEqual(res.status, 500); return res; }
  return { owner, buyer, plot, db, G, B, W, E, call, D, CROPS: D.CROPS };
}

test('跨北京时间零点不合并流水，同日仍累计次数', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = Date.parse('2026-11-07T23:59:00+08:00'); Date.now = () => now;
    f.G.book(f.owner, 'out', 'fert', 100);
    now += 120000; f.G.book(f.owner, 'out', 'fert', 20); f.G.book(f.owner, 'out', 'fert', 30);
    assert.equal(f.owner.book.out.fert, 50); assert.equal(f.owner.bookPrev.out.fert, 100);
    assert.deepEqual(f.owner.bookLog.map(x => [x.n, x.c || 1]), [[100, 1], [50, 2]]);
    assert.equal(f.owner.gold, 10000);
  } finally { Date.now = realNow; }
});

test('拆成小笔收税与整笔一致，重建模块后零头保留', () => {
  const f = fixture(); let split = 0;
  for (let i = 0; i < 100; i++) split += f.G.tax('shop', 0.06, '', f.owner);
  assert.equal(split, f.G.tax('shop', 6, '', f.buyer));
  assert.equal(f.db.gov.treasury, 10012);
  f.G.tax('shop', 0.4, '', f.owner);
  const G2 = require('../game2')({ getDb: () => f.db, world: f.W, Econ: () => f.E, dateKey });
  assert.equal(G2.tax('shop', 0.6, '', f.owner), 1);
});

test('收账按税后金额分成，重复收账不重复发钱', () => {
  const f = fixture(); f.plot.pending = 100; f.plot.partners = [{ uid: 'b', pct: 0.2 }];
  assert.equal(f.B.collect(f.owner, f.plot), 76);
  assert.equal(f.owner.gold, 10076); assert.equal(f.buyer.gold, 10018);
  assert.equal(f.db.gov.treasury, 10006);
  assert.equal(f.owner.book.in.shop, 76); assert.equal(f.buyer.book.in.shop, 18);
  assert.equal(f.B.collect(f.owner, f.plot), 0);
});

test('自家化肥可零现金取用，不产生虚假支出', () => {
  const f = fixture(); f.owner.gold = 0;
  assert.equal(f.call(f.B, '/api/biz/fert', f.owner, { qty: 3 }).status, 200);
  assert.equal(f.owner.gold, 0); assert.equal(f.owner.book, undefined);
  assert.equal(f.owner.bag.fert, 3); assert.equal(f.plot.shelf.fert, 7); assert.equal(f.plot.pending, 0);
});

test('买别人化肥只扣一次，货款进入卖家待收；余额不足不动钱货', () => {
  const f = fixture();
  assert.equal(f.call(f.B, '/api/biz/fert', f.buyer, { qty: 3 }).status, 200);
  assert.equal(f.buyer.gold, 9970); assert.equal(f.buyer.book.out.fert, 30); assert.equal(f.plot.pending, 30);
  f.buyer.gold = 0;
  assert.equal(f.call(f.B, '/api/biz/fert', f.buyer, { qty: 1 }).status, 400);
  assert.equal(f.plot.shelf.fert, 7); assert.equal(f.plot.pending, 30);
});

test('自家饭馆吃饭只消耗食材，不消失金币', () => {
  const f = fixture(); f.plot.shopType = 'diner'; f.plot.shelf = { radish: 10 }; f.owner.gold = 0;
  assert.equal(f.call(f.B, '/api/biz/eat', f.owner).status, 200);
  assert.equal(f.owner.gold, 0); assert.equal(f.owner.book, undefined); assert.equal(f.plot.pending, 0);
  assert.ok(f.owner.hunger > 0); assert.ok(f.plot.shelf.radish < 10);
});

test('别人饭馆吃饭：扣款等于店铺进账与个人账本', () => {
  const f = fixture(); f.plot.shopType = 'diner'; f.plot.shelf = { radish: 10 };
  assert.equal(f.call(f.B, '/api/biz/eat', f.buyer).status, 200);
  assert.equal(10000 - f.buyer.gold, f.plot.pending);
  assert.equal(f.buyer.book.out.food, f.plot.pending);
});

test('收购撤回：本金退回一次，手续费不退，账本完整', () => {
  const f = fixture();
  assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }).status, 200);
  const t = f.db.takeovers[0]; assert.equal(f.buyer.gold, 6850);
  assert.equal(f.buyer.book.out.freeze, 3000); assert.equal(f.buyer.book.out.fee, 150);
  assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/cancel', f.buyer).status, 200);
  assert.equal(f.buyer.gold, 9850); assert.equal(f.buyer.book.in.unfreeze, 3000);
  assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/cancel', f.buyer).status, 404);
  assert.equal(f.buyer.gold, 9850);
});

test('守地现金加存款冻结与解冻总额一致', () => {
  const f = fixture(); f.owner.gold = 100; f.owner.bank = 2000;
  f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }); const t = f.db.takeovers[0];
  assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/defend', f.owner, { bank: true }).status, 200);
  assert.equal(f.owner.gold + f.owner.bank, 600); assert.equal(f.owner.book.out.freeze, 1500);
  f.call(f.G, '/api/g2/takeover/' + t.id + '/cancel', f.buyer);
  assert.equal(f.owner.gold + f.owner.bank, 2100); assert.equal(f.owner.book.in.unfreeze, 1500);
  assert.equal(f.plot.protectUntil, undefined);
});

test('强制收购取消保护期：守地撤回、旧 protectUntil 与成交过户后都可立即再次收购', () => {
  const f = fixture();
  f.plot.protectUntil = Date.now() + 86400000;
  f.plot.kind = 'farm';
  assert.equal(f.G.plotExtra({ x: 0, y: 0, owner: 'a' }, f.plot, 'b').protectUntil, undefined);
  assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }).status, 200);
  const t = f.db.takeovers[0];
  assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/accept', f.owner).status, 200);
  assert.equal(f.plot.owner, 'b');
  assert.equal(f.plot.protectUntil, undefined);
  assert.equal(f.call(f.G, '/api/g2/takeover', f.owner, { offer: 3000 }).status, 200);
});

test('收购方可自己追加出价：只补差额冻结与服务费，并解冻地主原守地要求按新价重守', () => {
  const f = fixture();
  f.owner.gold = 2200; f.owner.bank = 0;
  f.buyer.gold = 4500;
  // 发起 3000 收购（冻结 3000 + 服务费 150，余 1350）
  assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }).status, 200);
  const t = f.db.takeovers[0];
  assert.equal(f.buyer.gold, 1350);
  assert.equal(f.db.gov.treasury, 10150);

  // 地主冻结 1500 守地（余 700）
  assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/defend', f.owner).status, 200);
  assert.equal(f.owner.gold, 700);
  assert.equal(t.defend.amount, 1500);

  // 收购方自己追加出价到 4000：只需补冻 1000 + 补交服务费 50（1050 <= 1350），余 300
  t.endsAt = Date.now() + 10 * 60000;
  const beforeExtend = Date.now();
  const rRaise = f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 4000 });
  assert.equal(rRaise.status, 200);
  assert.equal(t.offer, 4000);
  assert.equal(t.fee, 200);
  assert.equal(t.bids, 2);
  assert.equal(f.buyer.gold, 300);
  assert.equal(f.buyer.book.out.freeze, 4000);
  assert.equal(f.buyer.book.out.fee, 200);
  assert.equal(f.db.gov.treasury, 10200);
  assert.ok(t.endsAt >= beforeExtend + 3590000, '离结束不足 1 小时应顺延');

  // 原守地已解冻退回地主，地主必须按新价 50%（2000）重新守地
  assert.equal(t.defend, null);
  assert.equal(f.owner.gold, 2200);
  assert.equal(f.owner.book.in.unfreeze, 1500);

  // 地主按新价 2000 守地成功（余 200）
  assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/defend', f.owner).status, 200);
  assert.equal(t.defend.amount, 2000);
  assert.equal(f.owner.gold, 200);

  // 再让买家尝试用不够差额的钱继续加价（到 5000 需补 1050，只有 300）：拦截且不动账
  assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 5000 }).status, 400);
  assert.equal(t.offer, 4000);
  assert.equal(t.defend.amount, 2000);

  // 撤回收购：退回累计冻结 4000、退回地主新守地 2000，200 手续费留金库
  assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/cancel', f.buyer).status, 200);
  assert.equal(f.buyer.gold, 4300);
  assert.equal(f.buyer.book.in.unfreeze, 4000);
  assert.equal(f.owner.gold, 2200);
  assert.equal(f.db.gov.treasury, 10200);
});

test('收购博弈详情记录多方竞价、自己追价击穿守地、商会守地与旧单兜底', () => {
  const f = fixture();
  const c = { id: 'c', name: '丙', gold: 20000, bank: 0, book: { in: {}, out: {} }, bookLog: [] };
  f.db.users.push(c);
  f.owner.gold = 10000; f.buyer.gold = 20000;
  f.db.chambers.push({ id: 'ch1', name: '丹江商会', leader: 'a', members: ['a'], fund: 8000, log: [] });
  f.owner.chamber = 'ch1';
  f.plot.kind = 'farm';

  // 1) 乙发起收购 3000，地主用商会公款冻结 1500 守地
  assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }).status, 200);
  const t = f.db.takeovers[0];
  assert.equal(f.call(f.G, '/api/g2/chamber', f.owner, { op: 'defend', tid: t.id }).status, 200);

  // 2) 丙竞价压过乙，出价 4000 并击穿商会 1500 原守地；随后丙自己追价到 5000
  assert.equal(f.call(f.G, '/api/g2/takeover', c, { offer: 4000 }).status, 200);
  assert.equal(f.call(f.G, '/api/g2/takeover', c, { offer: 5000 }).status, 200);
  assert.equal(f.call(f.G, '/api/g2/chamber', f.owner, { op: 'defend', tid: t.id }).status, 200);

  const view = f.G.payload(c).takeovers[0];
  assert.equal(view.initOffer, 3000);
  assert.equal(view.offer, 5000);
  assert.equal(view.fee, 250);
  assert.equal(view.nextMin, 5500);
  assert.equal(view.nextFreeze, 2750);
  assert.equal(view.defendChamber, '丹江商会');
  assert.equal(view.defendAmt, 2500);
  assert.equal(view.parties.length, 3);
  assert.deepEqual(view.parties.map((p) => [p.role, p.name, p.frozen, !!p.refunded]), [
    ['lead', '丙', 5000, false],
    ['owner', '甲', 2500, false],
    ['out', '乙', 0, true]
  ]);
  assert.equal(view.parties[2].maxOffer, 3000);
  assert.equal(view.log.length, 5);
  assert.equal(view.log[0].kind, 'defend');
  assert.equal(view.log[1].kind, 'self');
  assert.equal(view.log[2].kind, 'bid');
  assert.equal(view.log[2].broke, 1500);

  // 3) 兼容线上旧收购单（无 t.log）：仍可兜底拼出双方筹码与时间线
  delete t.log;
  const fallback = f.G.payload(f.owner).takeovers[0];
  assert.equal(fallback.parties.length, 2);
  assert.equal(fallback.log.length, 2);
  assert.equal(fallback.log[0].kind, 'defend');
  assert.equal(fallback.log[1].kind, 'open');

  // 4) 旧单在升级后只记到最新一次 self/bid（如 prevOffer+broke），展示时自动补回紧邻前一轮及原守地
  t.log = [{ kind: 'self', at: Date.now(), uid: 'c', name: '丙', offer: 6000, prevOffer: 5000, addOffer: 1000, addFee: 50, fee: 300, broke: 2500 }];
  t.offer = 6000; t.bids = 4; t.defend = null;
  const recovered = f.G.payload(f.owner).takeovers[0];
  assert.equal(recovered.log.length, 3);
  assert.equal(recovered.log[0].kind, 'self');
  assert.equal(recovered.log[0].offer, 6000);
  assert.equal(recovered.log[1].kind, 'defend');
  assert.equal(recovered.log[1].amount, 2500);
  assert.equal(recovered.log[2].kind, 'open');
  assert.equal(recovered.log[2].offer, 5000);

  // 5) 旧单无 t.log 时再加价，会先种子化旧轮次再追加新轮次
  delete t.log;
  t.defend = { by: 'a', amount: 3000, at: Date.now() - 1000 };
  assert.equal(f.call(f.G, '/api/g2/takeover', c, { x: 0, y: 0, offer: 7000 }).status, 200);
  assert.equal(t.log.length, 3);
  assert.deepEqual(t.log.map((e) => e.kind), ['open', 'defend', 'self']);
});

test('追加同一合伙人的股份，回购返还累计入伙价', () => {
  const f = fixture(); f.plot.partners = [{ uid: 'b', pct: 0.1, price: 100 }];
  f.plot.offers = [{ id: 'offer', to: 'b', pct: 0.1, price: 200 }];
  assert.equal(f.call(f.B, '/api/biz/partner', f.buyer, { op: 'accept', id: 'offer' }).status, 200);
  assert.equal(f.plot.partners[0].price, 300);
  assert.equal(f.call(f.B, '/api/biz/partner', f.owner, { op: 'buyback', uid: 'b' }).status, 200);
  assert.equal(f.buyer.book.in.partner, 300); assert.equal(f.buyer.book.out.partner, 200);
});

// Execute the real server route blocks with in-memory dependencies; no server, credentials or live requests.
function serverBlock(start, end, context) {
  const source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from);
  return vm.runInNewContext('(function(){' + source.slice(from, to) + '})()', context);
}
function landFixture(marked) {
  const f = fixture(); f.plot.kind = 'farm'; f.plot.owner = null; f.owner.freeUsed = true;
  Object.assign(f.W, { MAX_PLOTS: 999, canBuy: () => true, terrainAt: () => 'field', parcelCells: () => [0], clearParcel: () => { f.plot.owner = null; f.plot.price = 0; delete f.plot.landTreasury; } });
  const c = { req: {}, res: {}, p: '/api/world/buy', method: 'POST', me: f.owner, db: f.db, world: f.W, G2: f.G, Biz: f.B, Stock: { blockRestructure: () => '' }, SHOPS: {}, Date, withBody: (_, __, fn) => fn({ x: 0, y: 0 }), json: (_, status, data) => ({ status, data }), townNote: () => {}, save: () => {}, worldPayload: () => ({}), statePayload: () => ({}) };
  if (marked !== undefined) Object.assign(f.plot, { owner: 'a', price: 100, landTreasury: marked });
  return { ...f, c };
}
const buy = f => serverBlock("  if (p === '/api/world/buy'", '  /* 种', f.c);
const refund = f => { f.c.p = '/api/world/demolish'; return serverBlock("  if (p === '/api/world/demolish'", "  if (p === '/api/food/eat'", f.c); };

test('新购系统土地款入库，退地按原比例从财政退且不可重复', () => {
  const f = landFixture(); assert.equal(buy(f).status, 200);
  assert.equal(f.owner.gold, 9900); assert.equal(f.db.gov.treasury, 10100); assert.equal(f.plot.landTreasury, true);
  assert.equal(refund(f).status, 200); assert.equal(f.owner.gold, 9950); assert.equal(f.db.gov.treasury, 10050);
  assert.equal(f.owner.book.in.refund, 50); assert.equal(refund(f).status, 400);
  assert.equal(f.db.gov.treasury, 10050);
});

test('历史土地退款不追溯财政；新土地退款财政不足也照退（金库可以为负）', () => {
  const old = landFixture(false); assert.equal(refund(old).status, 200); assert.equal(old.db.gov.treasury, 10000);
  const fresh = landFixture(true); fresh.db.gov.treasury = 0;
  assert.equal(refund(fresh).status, 200); assert.ok(fresh.db.gov.treasury < 0, '金库欠着'); assert.equal(fresh.plot.owner, null);
});

test('买地余额不足不扣款、不入库、不转移土地', () => {
  const f = landFixture(); f.owner.gold = 99;
  assert.equal(buy(f).status, 400); assert.equal(f.owner.gold, 99); assert.equal(f.db.gov.treasury, 10000); assert.equal(f.plot.owner, null);
});

test('罚款只扣现有资金：负现金不转嫁成额外存款扣款', () => {
  const f = fixture(); f.owner.isAdmin = true; f.buyer.gold = -100; f.buyer.bank = 500;
  assert.equal(f.call(f.G, '/api/g2/fine', f.owner, { to: 'b', amount: 200, reason: '测试' }).status, 200);
  assert.equal(f.buyer.gold, -100); assert.equal(f.buyer.bank, 300);
  assert.equal(f.buyer.book.out.fine, 200); assert.equal(f.db.gov.treasury, 10200);
});

test('奖励和出口只记实际入账，余额不足的扣款只记实扣', () => {
  const f = fixture(), source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const code = source.slice(source.indexOf('function addGold('), source.indexOf('function goldLog('));
  const addGold = vm.runInNewContext(code + ';addGold', { G2: f.G, dayRoll: () => ({}), townNote: () => {} });
  f.owner.gold = 10; addGold(f.owner, -200, '罚款');
  assert.equal(f.owner.gold, 0); assert.equal(f.owner.book.out.fine, 10);
  addGold(f.owner, 30, '打卡'); addGold(f.owner, 97, '出口', 'station');
  assert.equal(f.owner.book.in.reward, 30); assert.equal(f.owner.book.in.station, 97); assert.equal(f.owner.gold, 127);
});

test('无计划时 runStaff 不收菜、不施肥、不喂、不收账', () => {
  const f = fixture(); const now = Date.now();
  f.owner.staff = [{ role: 'farm' }, { role: 'shop' }];
  f.owner.staffPaid = dateKey(now);
  f.owner.staffPrefs = { fert: true, fertBuy: true, restock: true, collect: true, feed: true };
  f.owner.bag = { fert: 5, corn: 5 };
  const field = { owner: 'a', kind: 'farm', crop: 'radish', size: 1, readyAt: now - 60000, pfert: 'have' };
  const coop = { owner: 'a', kind: 'shop', shopType: 'coop', bld: 'coop', size: 1, readyAt: now - 60000, shelf: {} };
  const shop = { owner: 'a', kind: 'shop', shopType: 'grocery', bld: 'store', size: 1, shelf: {}, pending: 100 };
  f.db.world.plots.push(field, coop, shop);
  f.B.runStaff(now, 0);
  assert.equal(field.crop, 'radish'); assert.equal(field.fert, undefined); assert.equal(field.readyAt, now - 60000);
  assert.equal(coop.readyAt, now - 60000);
  assert.equal(shop.pending, 100);
  assert.equal(f.owner.bag.fert, 5); assert.equal(f.owner.bag.corn, 5);
});

test('住处不够的伙计先走人，不再付当天工钱', () => {
  const f = fixture(); const now = Date.now();
  f.db.world.plots.length = 0;
  f.db.world.plots.push({ owner: 'a', kind: 'shop', shopType: 'home', bld: 'house', size: 2, shelf: {} });   // 住 2 人
  f.owner.gold = 1000; f.owner.staffPaid = '';
  f.owner.staff = [1, 2, 3, 4, 5].map(i => ({ id: 's' + i, role: 'farm' }));
  f.B.runStaff(now, 0);
  assert.equal(f.owner.staff.length, 2);
  assert.equal(f.owner.gold, 1000 - 2 * 30, '只付留下的 2 个');
});

test('猪饲料按格扣整批，西瓜和草莓余料供下一茬，缺料不扣钱货', () => {
  const f = fixture(), route = '/api/biz/ranch';
  Object.assign(f.plot, { shopType: 'pigpen', bld: 'pigpen', size: 2 });
  f.E.importPrice = () => 72;
  f.owner.bag = { melon: 1, berry: 1, tomato: 4, radish: 10, corn: 4 };
  const feed = (feedItem) => f.call(f.B, route, f.owner, { op: 'feed', feedItem });
  assert.equal(feed('melon').status, 200);
  assert.equal(f.owner.bag.melon, undefined);
  assert.equal(f.owner.pigFeed, 8);
  assert.equal(feed('berry').status, 400);
  assert.equal(f.owner.bag.berry, 1);
  f.plot.readyAt = 0;
  assert.equal(feed().status, 200);
  assert.equal(f.owner.pigFeed, 6);
  assert.equal(f.owner.bag.tomato, 4);
  f.owner.pigFeed = 0;
  for (const item of ['radish', 'corn', 'berry']) {
    f.plot.readyAt = 0;
    assert.equal(feed(item).status, 200);
    assert.equal(f.owner.bag[item], undefined);
  }
  assert.equal(f.owner.pigFeed, 1);
  f.plot.readyAt = 0;
  assert.equal(feed('melon').status, 400);
  assert.equal(f.owner.pigFeed, 1);
  assert.equal(f.owner.gold, 10000);
  assert.equal(f.plot.readyAt, 0);
  f.G.onReset(f.owner);
  assert.equal(f.owner.pigFeed, undefined);
});

test('批量喂猪只用库存与余料，缺料不自动补购', () => {
  const f = fixture(), now = Date.now();
  const a = { ...f.plot, shopType: 'pigpen', bld: 'pigpen', size: 2 }, b = { ...f.plot, x: 1, shopType: 'pigpen', bld: 'pigpen', size: 3 };
  f.db.world.plots = [a,b]; f.W.anchorAt=(_,x)=>f.db.world.plots[x]; f.owner.staff=[{role:'farm'}];
  f.owner.pigFeed=3; f.owner.bag={tomato:1};
  f.E.importPrice=()=>{throw Error('不得询价补购');};
  const result=f.call(f.B,'/api/biz/ranchAll',f.owner,{op:'feed',plots:[{x:0,y:0},{x:1,y:0}]});
  assert.equal(result.status,200); assert.ok(a.readyAt); assert.ok(!b.readyAt);
  assert.equal(f.owner.pigFeed,1); assert.deepEqual(f.owner.bag,{tomato:1}); assert.equal(f.owner.gold,10000);
});

test('鸡猪鱼缺饲料均不扣钱货；鱼塘只收明示鱼苗费', () => {
 const f=fixture(); f.E.importPrice=()=>{throw Error('不得补购');};
 for(const [shopType,bld,item,qty] of [['coop','coop','corn',2],['pigpen','pigpen','tomato',2],['pond','pond','radish',4]]) {
  Object.assign(f.plot,{shopType,bld,size:2,readyAt:0}); f.owner.bag={[item]:qty-1};
  const result=f.call(f.B,'/api/biz/ranch',f.owner,{op:'feed'});
  assert.equal(result.status,400); assert.match(JSON.stringify(result),/不足/);
  assert.deepEqual(f.owner.bag,{[item]:qty-1}); assert.equal(f.owner.gold,10000);
 }
 f.owner.bag={radish:4}; f.owner.gold=9;
 assert.equal(f.call(f.B,'/api/biz/ranch',f.owner,{op:'feed'}).status,400);assert.equal(f.owner.bag.radish,4);
 f.owner.gold=10;assert.equal(f.call(f.B,'/api/biz/ranch',f.owner,{op:'feed'}).status,200);
 assert.equal(f.owner.gold,0);assert.equal(f.owner.bag.radish,undefined);assert.equal(f.owner.book.out.feed,10);
});

function realMarket(f, elapsed) {
  Object.assign(f.W, { frontOf: () => '', priceAt: () => 350, landmarkList: () => [] });
  const engine = require('../econ')({
    CROPS: {}, getDb: () => f.db, world: f.W, Biz: () => f.B,
    dateKey, book: f.G.book, townNote: () => {}
  });
  Object.assign(f.E, engine);
  engine.state().last = Date.now() - elapsed;
}

test('空铺和货栈没有新销售，开封余货与民宿房费例外，养殖不直接进账', () => {
  const f = fixture(), realNow = Date.now;
  Date.now = () => Date.parse('2026-11-08T13:00:00+08:00');
  try {
    const building = (shopType, bld, x, extras) => ({ ...f.plot, x, shopType, bld, shelf: {}, pending: 0, ...extras });
    const store = building('grocery', 'store', 0), depot = building('depot', 'depot', 1);
    const loose = building('grocery', 'store', 2, { open: { radish: 1 } });
    const inn = building('inn', 'yard', 3), pond = building('pond', 'pond', 4, { readyAt: Date.now() - 1000 });
    f.db.world.plots = [store, depot, loose, inn, pond];
    realMarket(f, 2 * 3600000);
    const visible = f.B.view({}, loose, f.owner.id);
    assert.equal(visible.shelfN, 0);
    assert.equal(visible.hasStock, true);
    f.E.run(Date.now(), true);
    for (const p of [store, depot, pond]) assert.equal(p.today?.rev || 0, 0);
    assert.ok(loose.today.rev > 0);
    assert.ok(inn.today.rev > 0);
    f.W.anchorAt = (_, x) => f.db.world.plots[x];
    const before = f.owner.gold;
    assert.equal(f.call(f.B, '/api/biz/ranch', f.owner, { x: 4, y: 0, op: 'collect' }).status, 200);
    assert.equal(f.owner.gold, before);
    assert.equal(f.owner.bag.fish, 3);
  } finally { Date.now = realNow; }
});

test('NPC 买光后，玩家买不到同一批货，批量下架也拿不到', () => {
  const realNow = Date.now;
  Date.now = () => Date.parse('2026-11-08T13:00:00+08:00');
  try {
    for (const url of ['/api/biz/buy', '/api/biz/shopsBatch']) {
      const f = fixture();
      Object.assign(f.plot, { shopType: 'diner', shelf: { radish: 1 }, builtAt: Date.now() - 86400000 });
      realMarket(f, 3600000);
      const buyer = url.endsWith('/buy');
      const res = f.call(f.B, url, buyer ? f.buyer : f.owner, { op: 'off', item: 'radish', qty: 1, plots: [{ x: 0, y: 0 }] });
      assert.equal(res.status, 400);
      assert.equal(f.buyer.gold, 10000);
      assert.equal(f.buyer.bag.radish, undefined);
      assert.equal(f.owner.bag.radish, undefined);
      assert.equal(f.plot.shelf.radish, undefined);
      assert.equal(f.plot.sales.reduce((sum, sale) => sum + sale.n, 0), 6);
      assert.ok(f.plot.sales.every(sale => !sale.b));
    }
  } finally { Date.now = realNow; }
});

test('跨日上架只转移损耗后剩余的货', () => {
  const realNow = Date.now;
  Date.now = () => Date.parse('2026-11-08T00:00:10+08:00');
  try {
    const f = fixture();
    f.owner.bag.radish = 100;
    Object.assign(f.plot, { shopType: 'diner', bld: 'tower', size: 2, shelf: {} });
    realMarket(f, 60000);
    f.E.state().stat = { d: '2026-11-07', items: {} };
    assert.equal(f.call(f.B, '/api/biz/shelf', f.owner, { op: 'on', item: 'radish', qty: 100 }).status, 200);
    assert.equal(f.plot.shelf.radish, 99);
    assert.equal(f.owner.bag.radish, undefined);
  } finally { Date.now = realNow; }
});

test('地块的 pfert 不再被 runStaff 执行施肥、买肥', () => {
  for (const mode of ['have', 'buy']) {
    const f = fixture(), now = Date.now();
    f.owner.staff = [{ role: 'farm' }];
    f.owner.staffPaid = dateKey(now);
    f.owner.bag = { fert: 1 };
    const other = { owner: 'b', kind: 'shop', shopType: 'farmshop', fertPrice: 10, shelf: { fert: 10 } };
    const field = { owner: 'a', kind: 'farm', crop: 'radish', size: 1, pfert: mode, readyAt: now + 60000 };
    f.db.world.plots.push(other, field);
    f.B.runStaff(now, 0);
    assert.equal(field.fert, undefined);
    assert.equal(field.readyAt, now + 60000);
    assert.equal(f.owner.bag.fert, 1);
    assert.equal(other.shelf.fert, 10);
    assert.equal(f.owner.gold, 10000);
  }
});

test('order、bplan、wplan 计划仍由 runStaff 执行', () => {
  const f = fixture(); const now = Date.now();
  f.CROPS.radish = { seed: 1, grow: 3600000, name: '白萝卜' };
  f.owner.staff = [{ role: 'farm' }, { role: 'shop' }, { role: 'shop' }];
  f.owner.staffPaid = dateKey(now);
  f.owner.bag = { radish: 10, melon: 3 };
  const field = { owner: 'a', kind: 'farm', size: 1, order: 'radish' };
  const shop = { owner: 'a', kind: 'shop', shopType: 'grocery', bld: 'store', size: 1, shelf: {}, bplan: { items: { radish: 5 }, market: 0, import: false, price: 'fixed' } };
  const ws = { owner: 'a', kind: 'shop', shopType: 'workshop', bld: 'workshop', size: 1, work: [], wplan: { recipe: 'juice', qty: 1, stopGlut: false } };
  f.db.world.plots.push(field, shop, ws);
  f.B.runStaff(now, 0);
  assert.equal(field.crop, 'radish'); assert.equal(field.order, 'radish'); assert.equal(field.orderLeft, 0); assert.equal(field.orderGrowing, true);
  assert.equal(shop.shelf.radish, 5);
  assert.equal(ws.work.length, 1); assert.equal(f.owner.bag.melon, 2);
});

test('批量超过工人容量提示「工人不足」，不悄悄处理剩余', () => {
  const f = fixture();
  f.CROPS.radish = { seed: 1, grow: 3600000, name: '白萝卜', hidden: false };
  f.owner.staff = [{ id: 's1', role: 'farm' }];
  const plots = [];
  for (let i = 0; i < 12; i++) plots.push({ x: i, y: 0, owner: 'a', kind: 'farm', size: 1 });
  f.db.world.plots = plots;
  f.W.anchorAt = (_, x) => plots[x];
  f.W.plotsOf = (_, id) => plots.filter((p) => p.owner === id);
  const res = f.call(f.B, '/api/biz/order', f.owner, { crop: 'radish', plots: plots.map((p) => ({ x: p.x, y: p.y })) });
  assert.equal(res.status, 200);
  assert.match(res.data.msg, /工人不足/);
  assert.equal(plots.filter((p) => p.order === 'radish').length, 8);
});

test('店伙计按占地格数：size=2 的店要 2 个店伙计才执行计划', () => {
  const now = Date.now();
  // 1 个店伙计（容量 1 格）：size=2 的店不执行
  {
    const f = fixture();
    f.owner.staff = [{ role: 'shop' }];
    f.owner.staffPaid = dateKey(now);
    f.owner.bag = { radish: 10 };
    const shop = { owner: 'a', kind: 'shop', shopType: 'grocery', bld: 'store', size: 2, shelf: {}, bplan: { items: { radish: 5 }, market: 0, import: false, price: 'fixed' } };
    f.db.world.plots.push(shop);
    f.B.runStaff(now, 0);
    assert.equal(shop.shelf.radish, undefined);
  }
  // 2 个店伙计（容量 2 格）：size=2 的店执行
  {
    const f = fixture();
    f.owner.staff = [{ role: 'shop' }, { role: 'shop' }];
    f.owner.staffPaid = dateKey(now);
    f.owner.bag = { radish: 10 };
    const shop = { owner: 'a', kind: 'shop', shopType: 'grocery', bld: 'store', size: 2, shelf: {}, bplan: { items: { radish: 5 }, market: 0, import: false, price: 'fixed' } };
    f.db.world.plots.push(shop);
    f.B.runStaff(now, 0);
    assert.equal(shop.shelf.radish, 5);
  }
});

test('批量管理按 size 计占用，超容量提示「工人不足」', () => {
  const f = fixture();
  f.owner.staff = [{ id: 's1', role: 'shop' }];
  const small = { x: 0, y: 0, owner: 'a', kind: 'shop', shopType: 'grocery', bld: 'store', size: 1, shelf: {}, pending: 100 };
  const big = { x: 1, y: 0, owner: 'a', kind: 'shop', shopType: 'grocery', bld: 'store', size: 2, shelf: {}, pending: 100 };
  const plots = [small, big];
  f.db.world.plots = plots;
  f.W.anchorAt = (_, x) => plots[x];
  f.W.plotsOf = (_, id) => plots.filter((p) => p.owner === id);
  const res = f.call(f.B, '/api/biz/shopsBatch', f.owner, { op: 'collect', plots: [{ x: 0, y: 0 }, { x: 1, y: 0 }] });
  assert.equal(res.status, 200);
  assert.match(res.data.msg, /工人不足/);
  assert.equal(small.pending, 0);   // size=1 被收了
  assert.equal(big.pending, 100);   // size=2 没动
});

test('财政收支只给今日', () => {
  const f = fixture(); const now = Date.now();
  f.db.gov.ledger = [
    { at: now, kind: 'tax', amount: 10, text: '今天的税' },
    { at: now - 86400000, kind: 'tax', amount: 99, text: '昨天的税' }
  ];
  const p = f.G.payload(f.owner);
  assert.equal(p.ledger.length, 1);
  assert.equal(p.ledger[0].amount, 10);
});

test('今日笔数与收支按全量统计，列表仍只发最近 40 笔', () => {
  const f = fixture(); const now = Date.now();
  f.db.gov.ledger = [];
  for (let i = 1; i <= 45; i++) f.db.gov.ledger.push({ at: now, kind: 'tax', amount: i, text: 't' + i });
  f.db.gov.ledger.push({ at: now, kind: 'fee', amount: -5, text: '一笔支出' });
  f.db.gov.ledger.push({ at: now - 86400000, kind: 'tax', amount: 99, text: '昨天的税' });
  const p = f.G.payload(f.owner);
  assert.deepEqual(p.ledgerToday, { n: 46, in: 1035, out: 5 });
  assert.equal(p.ledger.length, 40);
  assert.ok(p.ledger.every((x) => dateKey(x.at) === dateKey(now)));
});

test('挂牌过户从原主的卖价、存款和负余额扣完旧欠费，合伙分款仍对应', () => {
  const f = fixture();
  f.owner.gold = 0; f.owner.bank = 20;
  f.plot.pending = -200;
  f.plot.partners = [{ uid: 'b', pct: 0.2 }];
  f.db.estate.push({ id: 'e', seller: 'a', a: 0, price: 100 });
  assert.equal(f.call(f.G, '/api/g2/estate/e/buy', f.buyer).status, 200);
  assert.equal(f.owner.gold, -105);
  assert.equal(f.owner.bank, 0);
  assert.equal(f.owner.book.in.land, 95);
  assert.equal(f.owner.book.out.upkeep, 200);
  assert.equal(f.buyer.gold, 9920);
  assert.equal(f.buyer.book.out.upkeep, undefined);
  assert.equal(f.plot.owner, f.buyer.id);
  assert.equal(f.plot.pending, 0);
});

test('主动接受收购和到期收购都由原主结清维护欠费', () => {
  for (const accept of [true, false]) {
    const f = fixture();
    f.owner.gold = 0;
    f.plot.pending = -3500;
    f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 });
    const t = f.db.takeovers[0];
    if (accept) assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/accept', f.owner).status, 200);
    else f.G.tick(t.endsAt);
    assert.equal(f.owner.gold, -500);
    assert.equal(f.owner.book.out.upkeep, 3500);
    assert.equal(f.buyer.gold, 6850);
    assert.equal(f.plot.pending, 0);
    assert.equal(f.plot.owner, f.buyer.id);
  }
});


test('农工三轮种收完整闭环，重复结算不重复收，手种田不自动收', () => {
 const f=fixture(), now=Date.now(); f.CROPS.radish={seed:2,grow:1000,name:'白萝卜'};
 Object.assign(f.plot,{kind:'farm',shopType:undefined,crop:null});
 f.owner.staff=[{role:'farm'}];f.owner.staffPaid=dateKey(now);
 const other={owner:'a',kind:'farm',crop:'radish',readyAt:now-1,size:1};f.db.world.plots.push(other);
 assert.equal(f.call(f.B,'/api/biz/order',f.owner,{plots:[{x:0,y:0}],crop:'radish',rounds:3}).status,200);
 f.B.runStaff(now,0); assert.equal(f.plot.orderLeft,2);
 for(let i=1;i<=3;i++){f.B.runStaff(now+i*1001,0); f.B.runStaff(now+i*1001,0);assert.equal(f.owner.bag.radish,i);}
 assert.equal(f.plot.order,undefined); assert.equal(f.plot.crop,null);assert.equal(f.owner.gold,9994);assert.equal(other.crop,'radish');
 f.B.runStaff(now+10000,0);assert.equal(f.owner.bag.radish,3);
});

test('手动提前收计划作物不加轮，取消后不自动收，缺钱保留计划', () => {
 const f=fixture(),now=Date.now();f.CROPS.radish={seed:2,grow:1000,name:'白萝卜'};
 Object.assign(f.plot,{kind:'farm',shopType:undefined,crop:null});f.owner.staff=[{role:'farm'}];f.owner.staffPaid=dateKey(now);
 const order=rounds=>f.call(f.B,'/api/biz/order',f.owner,{plots:[{x:0,y:0}],crop:'radish',rounds});
 assert.equal(order(1).status,200);f.B.runStaff(now,0);f.G.harvestOne(f.owner,f.plot);f.B.runStaff(now+2000,0);assert.equal(f.plot.order,undefined);assert.equal(f.owner.bag.radish,1);
 f.owner.gold=0;order(3);f.B.runStaff(now+3000,0);assert.equal(f.plot.orderLeft,3);assert.equal(f.plot.crop,null);
 f.owner.gold=10000;f.B.runStaff(now+4000,0);
 f.call(f.B,'/api/biz/order',f.owner,{plots:[{x:0,y:0}],crop:null});f.B.runStaff(now+6000,0);assert.equal(f.plot.crop,'radish');assert.equal(f.owner.bag.radish,1);
 assert.equal(order(0).status,400);assert.equal(order(1.5).status,400);assert.equal(order(11).status,400);
});

test('养殖出口成本按默认饲料读取，旧经营计划也不能系统补货', () => {
 const f=fixture();realMarket(f,0);
 assert.equal(f.E.seedCost('egg'),10);assert.equal(f.E.seedCost('pork'),30);assert.equal(f.E.seedCost('fish'),29/3);
 Object.assign(f.plot,{kind:'shop',shopType:'grocery',bld:'store',shelf:{},bplan:{items:{radish:5},market:0,import:true,price:'fixed'}});
 f.owner.staff=[{role:'shop'}];f.owner.staffPaid=dateKey(Date.now()); f.E.importPrice=()=>{throw Error('不许后台系统补购');};
 f.B.runStaff(Date.now(),0);assert.equal(f.owner.gold,10000);assert.equal(f.plot.imports,undefined);assert.deepEqual(f.plot.shelf,{});
});

test('在长计划占名额；收完已有作物后才开始所选轮次', () => {
 const f=fixture(),now=Date.now();f.CROPS.radish={seed:2,grow:1000,name:'白萝卜'};
 f.owner.staff=[{role:'farm'}];f.owner.staffPaid=dateKey(now);
 const plots=Array.from({length:9},(_,x)=>({x,y:0,owner:'a',kind:'farm',size:1,crop:x<8?'radish':null,readyAt:now+10000}));
 f.db.world.plots=plots;f.W.anchorAt=(_,x)=>plots[x];
 f.call(f.B,'/api/biz/order',f.owner,{plots:plots.map(p=>({x:p.x,y:0})),crop:'radish',rounds:1});
 assert.equal(plots[8].order,undefined);
 f.B.runStaff(now,0);assert.equal(plots[8].crop,null);assert.equal(f.owner.gold,10000);
 f.B.runStaff(now+10001,0);assert.equal(f.owner.bag.radish,8);assert.equal(f.owner.gold,9984);
 f.B.runStaff(now+11002,0);assert.equal(f.owner.bag.radish,16);assert.equal(plots[0].order,undefined);
 f.B.runStaff(now+12003,0);assert.equal(plots[8].crop,null);assert.equal(f.owner.bag.radish,16);
});

test('批量选择西瓜喂猪，缺料大圈跳过，小圈仍能喂；混选鸡鱼各用本身饲料', () => {
 const f=fixture(); const mk=(x,type,size)=>({...f.plot,x,shopType:type,bld:type,size,readyAt:0});
 const large=mk(0,'pigpen',12),small=mk(1,'pigpen',2),coop=mk(2,'coop',1),pond=mk(3,'pond',1);
 f.db.world.plots=[large,small,coop,pond];f.W.anchorAt=(_,x)=>f.db.world.plots[x];f.owner.staff=[{role:'farm'}];
 f.owner.bag={melon:1,corn:1,radish:2};f.E.importPrice=()=>{throw Error('不许补购');};
 const r=f.call(f.B,'/api/biz/ranchAll',f.owner,{op:'feed',pigFeed:'melon',plots:f.db.world.plots.map(p=>({x:p.x,y:0}))});
 assert.equal(r.status,200);assert.match(JSON.stringify(r),/喂了 3 座/);assert.match(JSON.stringify(r),/跳过 1 座/);
 assert.equal(large.readyAt,0);assert.ok(small.readyAt&&coop.readyAt&&pond.readyAt);
 assert.deepEqual(f.owner.bag,{});assert.equal(f.owner.pigFeed,8);assert.equal(f.owner.gold,9995);
});

test('批量五座只够两座，其他不扣料；非法饲料整次拒绝', () => {
 const f=fixture();f.db.world.plots=Array.from({length:5},(_,x)=>({...f.plot,x,shopType:'pigpen',bld:'pigpen',size:2,readyAt:0}));
 f.W.anchorAt=(_,x)=>f.db.world.plots[x];f.owner.staff=[{role:'farm'}];f.owner.bag={corn:8,tomato:1};
 const data={op:'feed',pigFeed:'smokes',plots:f.db.world.plots.map(p=>({x:p.x,y:0}))};
 assert.equal(f.call(f.B,'/api/biz/ranchAll',f.owner,data).status,400);assert.equal(f.owner.bag.corn,8);
 data.pigFeed='corn';const r=f.call(f.B,'/api/biz/ranchAll',f.owner,data);
 assert.equal(r.status,200);assert.equal(f.db.world.plots.filter(p=>p.readyAt).length,2);assert.match(JSON.stringify(r),/跳过 3 座/);assert.match(JSON.stringify(r),/还差 12/);
 assert.deepEqual(f.owner.bag,{tomato:1});assert.equal(f.owner.gold,10000);
});

function exportFixture() {
  const f = fixture();
  const now = Date.parse('2026-11-09T10:00:00+08:00');
  const CROPS = { radish: { seed: 3 }, melon: { seed: 70 } };
  f.db.econ = { N: 600, cpi: 1, p0v: 2, popJump1107: 1, stat: { d: dateKey(now), items: {} } };
  const engine = require('../econ')({
    CROPS, RECIPES: () => f.G.RECIPES, Biz: () => f.B, getDb: () => f.db, world: f.W, dateKey
  });
  Object.assign(f.E, engine);
  return { ...f, now, CROPS };
}

test('出口保底额度按玩家、按天累计：额度内不低于 7 成，拆单不重置，用完落到全镇价', () => {
  const { E, owner, buyer, now } = exportFixture();
  E.state().exp = { pickle: { v: 1e6, at: now } };   // 全镇卖爆，曲线压到最低
  const prot = E.P0('pickle') * E.ECON.expProt, town = E.stationQuote('pickle', 1, now).raw;
  assert.ok(Math.abs(E.stationQuote('pickle', 1, now, owner.id).raw - prot) < 1e-9);
  assert.ok(town < prot, '不带人（行情牌）按最低一档报价');
  // 拆成很多小单卖，额度照样累计
  let n = 0;
  while (E.guardGold(owner.id, now) < E.quota() * E.ECON.expMidN && n++ < 2000) E.stationSell('pickle', 1, now, owner.id);
  assert.ok(Math.abs(E.stationQuote('pickle', 1, now, owner.id).raw - town) < 1e-9, '两档额度用完，和全镇价一样');
  assert.ok(Math.abs(E.stationQuote('pickle', 1, now, buyer.id).raw - prot) < 1e-9, '别人的额度不受影响');
  assert.ok(Math.abs(E.stationQuote('pickle', 1, now + 86400000, owner.id).raw - prot) < 1e-9, '第二天重新给');
});

test('出口预估和结算同价（逐批、跨档、零头和税），余货阈值按同一套价', () => {
  const { db, E, G, owner, now, CROPS } = exportFixture();
  const realNow = Date.now;
  Date.now = () => now;
  try {
    db.econ.P = { pickle: 30 };
    db.econ.exp = { pickle: { v: 12.4, at: now } };
    // 今天已经卖到快用完第一档：这一单会跨档
    db.econ.guard = { d: dateKey(now), u: { [owner.id]: { pickle: 22, $g: E.quota() - 40 } } };
    owner.expCarry = 0.75;
    owner.taxCarry = { market: 0.6 };
    const q = E.stationQuote('pickle', 10, now, owner.id);
    assert.ok(q.over > 0 && q.first > q.last, '跨进第二档');
    assert.equal(E.stationQtyAt('pickle', 50, 0, now, owner.id), 50);
    assert.equal(E.stationQtyAt('pickle', 50, q.first + 1, now, owner.id), 0);
    const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const quoteJs = html.slice(html.indexOf('  function stationOf('), html.indexOf('  // 一批的量词'))
      + html.slice(html.indexOf('  function exportQuotaLeft('), html.indexOf('  function openSellForm('));
    const ctx = { townData: { cfg: { crops: CROPS, goods: G.GOODS }, econ: E.board(),
      g2: { tax: G.TAX, me: { expGold: E.guardGold(owner.id, now), expCarry: owner.expCarry, marketTaxCarry: owner.taxCarry.market } } } };
    const preview = vm.runInNewContext(quoteJs + "\nexpQuote('pickle', 10)", ctx);
    const settled = E.stationSell('pickle', 10, now, owner.id);
    const rate = G.TAX.goods, tax = G.tax('market', settled.gold * rate + settled.over * Math.max(0, E.ECON.expTaxOut - rate), '', owner);
    assert.deepEqual([preview.gold, preview.tax, preview.net, preview.first, preview.last],
      [settled.gold, tax, settled.gold - tax, settled.first, settled.last]);
  } finally { Date.now = realNow; }
});

test('供货合同下线只退未用押金，重复加载不重复退', () => {
  const { owner, buyer, db, B, call } = fixture();
  const goldBefore = buyer.gold;
  owner.bag.radish = 3;
  db.contracts = [
    { buyer: buyer.id, escrow: 80, state: 'active' },
    { buyer: buyer.id, escrow: 20, state: 'open' },
    { buyer: buyer.id, escrow: 50, state: 'done' }
  ];
  B.migrate(db);
  B.migrate(db);
  assert.equal(buyer.gold, goldBefore + 100);
  assert.equal(owner.bag.radish, 3);
  assert.equal(db.contracts, undefined);
  assert.equal(call(B, '/api/biz/contract', buyer).status, 404);
  assert.equal(B.payload(buyer).contracts, undefined);
});

test('新版农工计划只回传实际变动地块，旧面板不会再保存无效计划', () => {
  const { owner, plot, D, B, call } = fixture();
  Object.assign(plot, { kind: 'farm', crop: 'radish', readyAt: Date.now() + 3600000 });
  D.CROPS.radish = { name: '白萝卜', seed: 2, grow: 1000 };
  owner.staff = [{ role: 'farm' }];
  D.worldPayload = D.statePayload = () => { throw new Error('轻量计划不应生成全镇或广场数据'); };
  const plots = [{ x: plot.x, y: plot.y }];
  const old = call(B, '/api/biz/plan', owner, { plots, plan: 'radish' });
  assert.equal(old.status, 410);
  assert.equal(plot.plan, undefined);
  const placed = call(B, '/api/biz/order', owner, { plots, crop: 'radish', rounds: 3, light: true });
  assert.equal(placed.status, 200);
  assert.deepEqual(placed.data.orders, [{ x: plot.x, y: plot.y, order: 'radish', orderRounds: 3 }]);
  const canceled = call(B, '/api/biz/order', owner, { plots, crop: null, light: true });
  assert.equal(canceled.status, 200);
  assert.deepEqual(canceled.data.orders, [{ x: plot.x, y: plot.y, order: null, orderRounds: 0 }]);
  assert.equal(plot.order, undefined);
});

test('精简响应跳过无用状态生成，旧客户端仍收到完整状态', () => {
  for (const light of [false, true]) {
    const f = fixture(); let states = 0;
    f.D.statePayload = () => { states++; return { retained: true }; };
    const res = {};
    f.B.route({ body: { qty: 3 }, headers: light ? { 'x-town-only': '1' } : {} }, res, '/api/biz/fert', 'POST', f.owner);
    assert.equal(res.status, 200); assert.equal(states, light ? 0 : 1);
    assert.equal(f.owner.bag.fert, 3); assert.equal(f.plot.shelf.fert, 7);
    assert.ok(res.data.town); assert.equal(!!res.data.state, !light);
  }
});

test('批量撤单只退自己的剩余货，重复 ID 和重试不重复退', () => {
  const f = fixture(); f.db.market = [
    { id: 'a1', sellerId: 'a', crop: 'corn', qty: 3 },
    { id: 'a2', sellerId: 'a', crop: 'corn', qty: 5 },
    { id: 'b1', sellerId: 'b', crop: 'corn', qty: 99 }
  ];
  let saves = 0, payloads = 0;
  const c = { req: {}, res: {}, p: '/api/town/market/cancelMany', method: 'POST', me: f.owner, db: f.db,
    withBody: (_, __, fn) => fn({ ids: ['a1', 'a1', 'b1', 'gone', 'a2'] }),
    json: (_, status, data) => ({ status, data }), save: () => saves++, worldPayload: () => { payloads++; return {}; } };
  const run = () => serverBlock("  if (p === '/api/town/market/cancelMany'", '  /* 买下市场里的单子', c);
  const first = run(); assert.equal(first.data.count, 2); assert.equal(f.owner.bag.corn, 8);
  assert.equal(f.db.market.length, 1); assert.equal(f.db.market[0].id, 'b1');
  assert.equal(saves, 1); assert.equal(payloads, 1);
  assert.equal(run().data.count, 0); assert.equal(f.owner.bag.corn, 8); assert.equal(saves, 1);
  assert.equal(f.owner.gold, 10000); assert.equal(f.buyer.bag.corn, undefined);
});

test('操作锁覆盖响应体下载和解析，成功及失败均释放', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  // api() 依赖紧挨在它前面的 TownDelta（小镇差量拼装），一起截出来
  const code = html.slice(html.indexOf('  /*TOWNDELTA-BEGIN*/'), html.indexOf('  function applyState('));
  let finish, sent;
  const c = { actEpoch: 0, actBusy: 0, noteVer: () => {}, maintReloaded: false, setTimeout, clearTimeout, AbortController, navigator: { onLine: true },
    document: { addEventListener: () => {}, contains: () => true }, window: { addEventListener: () => {}, removeEventListener: () => {} }, toast: () => {}, bgRefresh: () => {},
    fetch: (_, opts) => { sent = opts; return Promise.resolve({ ok: true, status: 200, headers: { get: () => '' }, json: () => new Promise(r => { finish = r; }) }); } };
  vm.runInNewContext(code, c);
  const task = c.api('/api/biz/fert', { qty: 1 }, 'POST', { townOnly: true });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(c.actBusy, 1); assert.equal(sent.headers['X-Town-Only'], '1');
  finish({ ok: true }); await task; assert.equal(c.actBusy, 0);
  c.fetch = () => Promise.reject(new Error('offline'));
  await assert.rejects(c.api('/api/biz/fert', {})); assert.equal(c.actBusy, 0);
  c.fetch = () => Promise.resolve({ ok: false, status: 400, headers: { get: () => '' }, json: () => Promise.resolve({ error: '不足' }) });
  await assert.rejects(c.api('/api/biz/fert', {}), /不足/); assert.equal(c.actBusy, 0);
  // 断网自动重发：同一个请求号，第二次成功就算成功；锁照样释放
  const ids = []; let n = 0;
  c.fetch = (_, o) => { ids.push(o.headers['X-Req-Id']); return ++n === 1 ? Promise.reject(new TypeError('Load failed')) : Promise.resolve({ ok: true, status: 200, headers: { get: () => '' }, json: () => Promise.resolve({ ok: true, v: 7 }) }); };
  assert.equal((await c.api('/api/biz/fert', { qty: 1 })).v, 7);
  assert.equal(ids.length, 2); assert.ok(ids[0] && ids[0] === ids[1]); assert.equal(c.actBusy, 0);
  // 读请求不带请求号；网关 502 也会重发
  ids.length = 0; n = 0;
  c.fetch = (_, o) => { ids.push(o.headers['X-Req-Id']); return Promise.resolve(++n === 1 ? { ok: false, status: 502, headers: { get: () => 'text/html' }, json: () => Promise.reject(new Error('x')) } : { ok: true, status: 200, headers: { get: () => '' }, json: () => Promise.resolve({ ok: 1 }) }); };
  assert.equal((await c.api('/api/state')).ok, 1); assert.deepEqual(ids, [undefined, undefined]);
});

test('巡检刚跑完也能当次开工，只收种所选田，下一次巡检不重复扣种子钱', () => {
  const f = fixture(), now = Date.now();
  f.CROPS.radish = { seed: 2, grow: 3600000, name: '白萝卜' };
  f.owner.staff = [{ role: 'farm' }];
  f.owner.staffPaid = dateKey(now);
  const empty = { x: 0, y: 0, owner: 'a', kind: 'farm', size: 1 };
  const ripe = { ...empty, x: 1, crop: 'radish', readyAt: now - 1 };
  const sealed = { ...empty, x: 2, sealedUntil: now + 3600000 };
  f.db.world.plots = [empty, ripe, sealed];
  f.W.anchorAt = (_, x) => f.db.world.plots[x];
  f.D.worldPayload = () => ({ gold: f.owner.gold, bag: { ...f.owner.bag } });
  f.D.statePayload = () => { throw new Error('新版开工不应生成广场数据'); };
  f.B.runStaff(now, 60000);
  const other = { ...empty, x: 3, order: 'radish', orderLeft: 1 };
  f.db.world.plots.push(other);

  const order = (plots) => f.call(f.B, '/api/biz/order', f.owner, { plots, crop: 'radish', rounds: 2, light: true });
  const res = order([empty, ripe, sealed, empty]);
  assert.equal(res.data.planted, 2);
  assert.deepEqual(res.data.town, { gold: 9996, bag: { radish: 1 } });
  assert.equal(empty.orderLeft, 1);
  assert.equal(ripe.orderGrowing, true);
  assert.equal(sealed.crop, undefined);
  assert.equal(other.crop, undefined);
  assert.equal(f.owner.book.out.seed, 4);

  f.owner.gold = 1;
  const poor = { ...empty, x: 4, crop: null, order: null };
  f.db.world.plots.push(poor);
  const pending = order([poor]);
  assert.match(pending.data.msg, /等种子钱/);
  assert.equal(poor.crop, null);
  assert.equal(poor.orderLeft, 2);
  assert.equal(f.owner.gold, 1);
  f.B.runStaff(now + 60001, 60000);
  assert.equal(f.owner.book.out.seed, 4);
  assert.equal(f.owner.bag.radish, 1);
});

test('财政超过 300 笔仍累计全日，重载不丢，跨北京时间零点清零', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = Date.parse('2026-11-09T23:59:00+08:00'); Date.now = () => now;
    f.G.ledger('grant', -200, '早先支出');
    for (let i = 0; i < 350; i++) f.G.ledger('tax', 1, '税');
    const reload = require('../game2')(f.D);
    assert.equal(f.db.gov.ledger.length, 300);
    assert.deepEqual(reload.payload(f.owner).ledgerToday, { n: 351, in: 350, out: 200 });
    now += 120000;
    reload.ledger('tax', 5, '次日');
    const p = reload.payload(f.owner);
    assert.deepEqual(p.ledgerToday, { n: 1, in: 5, out: 0 });
    assert.equal(p.ledgerDate, '2026-11-10');
    assert.equal(p.ledgerPartial, false);
  } finally { Date.now = realNow; }
});

test('旧财政记录已截断时不冒充完整合计', () => {
  const f = fixture();
  f.db.gov.ledger = Array.from({ length: 300 }, () => ({ at: Date.now(), amount: 1 }));
  assert.equal(f.G.payload(f.owner).ledgerPartial, true);
  f.G.ledger('tax', 5, '税');
  assert.deepEqual(f.G.payload(f.owner).ledgerToday, { n: 301, in: 305, out: 0 });
});

test('各种改建清理旧计划，不能改回后复活；不支持的货退仓', () => {
  for (const use of ['depot', 'workshop', 'home', 'coop', 'pigpen', 'pond', 'grocery', 'inn', 'diner', 'cafe', 'flower']) {
    const f = fixture();
    f.plot.size = 8; f.owner.gold = 100000;
    f.plot.bplan = { items: { fert: 3 }, market: 100, price: 'auto' };
    f.plot.wplan = { recipe: 'pickle' }; f.plot.priceAt = Date.now();
    const bld = Object.keys(f.B.BUILDINGS).find(k => f.B.BUILDINGS[k].uses.includes(use));
    const r = f.call(f.B, '/api/biz/convert', f.owner, { x: 0, y: 0, bld, use });
    assert.equal(r.status, 200, use + ': ' + JSON.stringify(r.data));
    assert.equal(f.plot.shopType, use);
    assert.equal(f.plot.bplan, undefined, use); assert.equal(f.plot.wplan, undefined, use);
    assert.equal(f.owner.bag.fert, 10, use);
    assert.equal(f.plot.pending, 0);
  }
});

test('货栈无论旧档位都按统一批发倍率，普通铺子仍可选档位', () => {
  const f = fixture();
  f.plot.shopType = 'depot';
  for (const level of [1, 2, 3, 99]) {
    f.plot.price2 = level;
    assert.equal(f.B.priceLevel(f.plot).m, 1.1);
    f.plot.shelf = { radish: 1 }; f.E.playerSale = () => {};
    const before = f.buyer.gold;
    assert.equal(f.call(f.B, '/api/biz/buy', f.buyer, { x: 0, y: 0, item: 'radish', qty: 1 }).status, 200);
    assert.equal(before - f.buyer.gold, 13);
    assert.equal(f.call(f.B, '/api/biz/price', f.owner, { x: 0, y: 0, level: 3 }).status, 400);
  }
  f.plot.shopType = 'grocery'; f.plot.price2 = 3;
  assert.equal(f.B.priceLevel(f.plot).k, 3);
  assert.notEqual(f.B.priceLevel(f.plot).m, 1.1);
});

test('实际 NPC 结算与估值不受货栈旧档位影响，展示同一倍率', () => {
  const realNow = Date.now; Date.now = () => Date.parse('2026-11-09T13:00:00+08:00');
  try {
    const results = [1, 2, 3].map(level => {
      const f = fixture(); Object.assign(f.plot, { shopType: 'depot', bld: 'depot', size: 2, price2: level, shelf: { radish: 1000 } });
      realMarket(f, 3600000);
      const estimate = f.E.estimate(f.plot);
      f.E.run(Date.now(), true);
      const v = f.B.view({}, f.plot, f.owner.id);
      assert.equal(v.priceMul, 1.1);
      return { estimate, revenue: f.plot.today.rev, stock: f.plot.shelf.radish, open: f.plot.open };
    });
    assert.deepEqual(results[0], results[1]); assert.deepEqual(results[1], results[2]);
    assert.ok(results[0].revenue > 0);
  } finally { Date.now = realNow; }
});

test('农资店货栈不接受自动调档，普通商铺仍接受', () => {
  for (const [use, item, expected] of [['depot','radish','fixed'], ['farmshop','fert','fixed'], ['grocery','radish','auto']]) {
    const f = fixture(); f.plot.shopType = use;
    assert.equal(f.call(f.B, '/api/biz/bplan', f.owner, { plots: [{ x:0,y:0 }], plan: { items: { [item]: 10 }, price:'auto' } }).status, 200);
    assert.equal(f.plot.bplan.price, expected);
  }
});

test('旧批量入口混选货栈不占调价名额，只选货栈明确提示', () => {
  const f = fixture();
  Object.assign(f.plot, { shopType:'depot', bld:'depot', size:2 });
  const shop = { ...f.plot, x:1, shopType:'grocery', bld:'store', size:1, price2:2 };
  f.db.world.plots.push(shop); f.W.anchorAt = (_,x) => f.db.world.plots[x];
  assert.equal(f.call(f.B, '/api/biz/shopsBatch', f.owner, { op:'price', level:3, plots:[{x:0,y:0},{x:1,y:0}] }).status, 200);
  assert.equal(shop.price2, 3);
  const r = f.call(f.B, '/api/biz/shopsBatch', f.owner, { op:'price', level:3, plots:[{x:0,y:0}] });
  assert.equal(r.status, 400); assert.match(r.data.error,/固定批发价/);
});


test('批量喂猪白萝卜不够时改用玉米，只扣喂成的饲料', () => {
  const f = fixture();
  const pens = Array.from({ length: 3 }, (_, x) => ({ ...f.plot, x, shopType: 'pigpen', bld: 'pigpen', size: 1, readyAt: 0 }));
  f.db.world.plots = pens; f.W.anchorAt = (_, x) => pens[x];
  f.owner.staff = [{ role: 'farm' }]; f.owner.bag = { radish: 6, corn: 3 };
  const r = f.call(f.B, '/api/biz/ranchAll', f.owner, { op: 'feed', pigFeed: 'radish', plots: pens.map(p => ({ x: p.x, y: 0 })) });
  assert.equal(r.status, 200);
  assert.match(r.data.msg, /喂了 2 座/);
  assert.deepEqual(pens.map(p => !!p.readyAt), [true, true, false]);
  assert.deepEqual(f.owner.bag, { radish: 1, corn: 1 });
  assert.equal(f.owner.gold, 10000);
});

function chamberDefense(f, leader = f.owner) {
  const c = { id: 'guild', name: '商会', leader: leader.id, members: [...new Set([leader.id, f.owner.id])], fund: 2000 };
  f.db.chambers.push(c);
  leader.chamber = f.owner.chamber = c.id;
  assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }).status, 200);
  const t = f.db.takeovers[0];
  assert.equal(f.call(f.G, '/api/g2/chamber', leader, { op: 'defend', tid: t.id }).status, 200);
  assert.equal(c.fund, 500);
  return { c, t };
}

test('商会冻结期间不能解散或由最后一人退出，解冻只记一次再按全额分款', () => {
  const f = fixture(), { c, t } = chamberDefense(f);
  for (const op of ['disband', 'leave']) {
    const r = f.call(f.G, '/api/g2/chamber', f.owner, { op });
    assert.equal(r.status, 400); assert.match(r.data.error, /守地公款冻结/);
  }
  const cancel = '/api/g2/takeover/' + t.id + '/cancel';
  assert.equal(f.call(f.G, cancel, f.buyer).status, 200);
  assert.equal(f.call(f.G, cancel, f.buyer).status, 404);
  assert.equal(c.fund, 2000);
  assert.deepEqual(c.log.map(l => l.amount), [1500, -1500]);
  assert.match(c.log[0].text, /守地解冻/);
  assert.equal(f.call(f.G, '/api/g2/chamber', f.owner, { op: 'disband' }).status, 200);
  assert.equal(f.owner.gold, 12000);
  assert.equal(f.owner.book.in.chamber, 2000);
});

test('最后一名商会会员被清档，未结算守地款到期归公且继续守地', () => {
  const f = fixture(), leader = { id: 'c', name: '丙', gold: 10000, bag: {} };
  f.db.users.push(leader);
  const { t } = chamberDefense(f, leader);
  assert.equal(f.call(f.G, '/api/g2/chamber', f.owner, { op: 'leave' }).status, 200);
  f.G.onReset(leader);
  assert.equal(f.db.chambers.length, 0);
  assert.equal(t.defend.amount, 1500);
  const before = f.db.gov.treasury;
  f.G.tick(t.endsAt); f.G.tick(t.endsAt + 1);
  assert.equal(t.state, 'defended');
  assert.equal(f.plot.owner, f.owner.id);
  assert.equal(f.db.gov.treasury, before + 1500 - 90);
  assert.equal(f.db.gov.ledger.filter(l => l.text.includes('守地冻结款归公')).length, 1);
});

test('地图迁移用待加载存档退款并记账，重复迁移不会再退', () => {
  for (const guild of [false, true]) {
    const f = fixture();
    let c, t;
    if (guild) ({ c, t } = chamberDefense(f));
    else {
      assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }).status, 200);
      t = f.db.takeovers[0];
      assert.equal(f.call(f.G, '/api/g2/takeover/' + t.id + '/defend', f.owner).status, 200);
    }
    const G = require('../game2')({ ...f.D, getDb() { throw Error('启动时存档尚未挂载'); } });
    G.remap(f.db, {}, 1); G.remap(f.db, {}, 1);
    assert.equal(t.state, 'void'); assert.equal(t.defend, null);
    assert.equal(f.buyer.gold, 9850); assert.equal(f.buyer.book.in.unfreeze, 3000);
    if (guild) { assert.equal(c.fund, 2000); assert.deepEqual(c.log.map(l => l.amount), [1500, -1500]); }
    else { assert.equal(f.owner.gold, 10000); assert.equal(f.owner.book.in.unfreeze, 1500); }
  }
});

test('守地跨北京时间零点，冻结与退款分日，昨天不展示更早账目', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = Date.parse('2026-11-09T23:59:00+08:00'); Date.now = () => now;
    assert.equal(f.call(f.G, '/api/g2/takeover', f.buyer, { offer: 3000 }).status, 200);
    const t = f.db.takeovers[0], url = '/api/g2/takeover/' + t.id;
    assert.equal(f.call(f.G, url + '/defend', f.owner).status, 200);
    now += 120000;
    assert.equal(f.G.payload(f.owner).me.bookPrev.out.freeze, 1500);
    assert.equal(f.call(f.G, url + '/cancel', f.buyer).status, 200);
    let me = f.G.payload(f.owner).me;
    assert.equal(me.book.in.unfreeze, 1500); assert.equal(me.bookPrev.out.freeze, 1500);
    now += 2 * 86400000;
    me = f.G.payload(f.owner).me;
    assert.equal(me.book, null); assert.equal(me.bookPrev, null);
  } finally { Date.now = realNow; }
});

test('奖励从金库出、金库可以为负；外销不走金库', () => {
  const f = fixture(), source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const code = source.slice(source.indexOf('function addGold('), source.indexOf('function goldLog('));
  const addGold = vm.runInNewContext(code + ';addGold', { G2: f.G, dayRoll: () => ({}), townNote: () => {} });
  f.db.gov.treasury = 100;
  addGold(f.owner, 600, '打卡');
  assert.equal(f.db.gov.treasury, -500, '金库欠着');
  addGold(f.owner, 97, '出口', 'station');
  assert.equal(f.db.gov.treasury, -500, '外销是外面的钱，不动金库');
});

test('荒废回收满七天才清整块地，半数购地价入账且只退一次', () => {
  const f = fixture(), now = Date.now(), sevenDays = 7 * 86400000;
  Object.assign(f.plot, { shelf: {}, price: 201, landTreasury: true, pending: -3, builtAt: now - 30 * 86400000 });
  f.db.world.part = [0, 0];
  f.db.world.plots.push({ x: 1, y: 0, owner: f.owner.id, kind: 'shop', old: true });
  f.W.parcelCells = (w, i) => w.part.flatMap((a, j) => a === i ? [j] : []);
  assert.equal(f.G.reclaimIdle(now), true);
  assert.equal(f.plot.reclaimAt, now + sevenDays);
  assert.equal(f.G.reclaimIdle(now + sevenDays - 1), false);
  assert.equal(f.G.reclaimIdle(now + sevenDays), true);
  assert.deepEqual(f.db.world.plots, [
    { x: 0, y: 0, owner: null, kind: null },
    { x: 1, y: 0, owner: null, kind: null }
  ]);
  assert.equal(f.owner.gold, 10098);
  assert.equal(f.owner.book.in.refund, 101);
  assert.equal(f.owner.book.out.upkeep, 3);
  assert.equal(f.db.gov.treasury, 9899);
  assert.equal(f.G.reclaimIdle(now + sevenDays + 1), false);
  assert.equal(f.owner.book.in.refund, 101);
});

test('荒废回收保护在用资产；两次巡检之间上架再下架会重计', () => {
  const f = fixture(), now = Date.now(), sevenDays = 7 * 86400000;
  const slots = [
    { kind: 'farm', crop: 'radish' }, { kind: 'farm', starter: true }, { kind: 'farm', order: 'radish' },
    { shopType: 'inn' }, { shopType: 'home' }, { shopType: 'coop', readyAt: now - 1000 },
    { shopType: 'grocery', open: { radish: 2 } }, { shopType: 'grocery', pending: 12 },
    { shopType: 'workshop', work: [{ readyAt: now - 1000 }] },
    { kind: 'farm', sealedUntil: now + 2 * sevenDays },
    {}, {}, {}, {}, {}
  ];
  const plots = slots.map((extra, x) => ({ ...f.plot, x, shelf: {}, ...extra }));
  f.db.world.plots = plots;
  f.db.estate.push({ a: 10 });
  f.db.takeovers.push({ a: 11, state: 'open' });
  plots[12].stockCompany = 'company';
  f.db.chambers.push({ hall: 13 });
  const shop = plots[14];
  f.G.reclaimIdle(now);
  assert.ok(plots.slice(0, 14).every(p => !p.reclaimAt));
  assert.equal(shop.reclaimAt, now + sevenDays);
  f.owner.bag.fert = 1;
  assert.equal(f.B.stockFrom(f.owner, shop, 'fert', 1), 1);
  f.B.unshelf(shop, f.owner);
  f.G.reclaimIdle(now + sevenDays);
  assert.equal(shop.reclaimAt, now + 2 * sevenDays);
  assert.ok(plots.every(p => p.owner === f.owner.id));
});

test('街区重划按旧地块估值补偿一次，撤销交易并保留界线相同的产权', () => {
  const f = fixture(), town = require('../world');
  const w = f.db.world = { w: town.W, h: town.H, partVersion: 9, plots: town.blankPlots() };
  w.part = town.buildParcels(w);
  const street = [...new Set(w.part)].filter(a => a >= 0 && town.parcelCells(w, a).length >= 4 &&
    town.parcelCells(w, a).some(i => town.terrainAt(i % town.W, Math.floor(i / town.W)) === 'lot'));
  const [changed, kept] = street;
  // Split the old block into a single owned shop and free single cells.
  const part = w.part.slice();
  for (const i of town.parcelCells(w, changed)) part[i] = i;
  w.part = part;
  const shop = w.plots[changed];
  Object.assign(shop, f.plot, { x: changed % town.W, y: Math.floor(changed / town.W) });
  town.setParcelOwner(w, kept, f.buyer.id);
  Object.assign(f.W, { index: town.index, parcelPrice: town.parcelPrice });
  f.D.Stock = () => ({ marketFor: () => null });
  f.db.estate.push({ a: changed });
  f.db.takeovers.push({ a: changed, by: f.buyer.id, offer: 370, state: 'open' });
  f.db.chambers.push({ hall: changed });
  const expected = f.G.valueOf(shop);
  const deps = { dateKey, compensateStreets(anchors) {
    assert.deepEqual(anchors, [changed]); f.G.compensateStreets(anchors);
  } };
  town.initWorld(f.db, {}, deps);
  town.initWorld(f.db, {}, deps);
  assert.equal(f.owner.gold, 10000 + expected);
  assert.equal(f.db.gov.treasury, 10000 - expected, '拆迁补偿从镇财政扣除');
  assert.equal(f.buyer.gold, 10370);
  assert.equal(f.db.takeovers[0].state, 'void');
  assert.equal(f.db.chambers[0].hall, null);
  assert.equal(f.db.estate.length, 0);
  assert.equal(w.plots[changed].owner, null);
  assert.equal(w.plots[kept].owner, f.buyer.id);
  assert.ok(town.parcelCells(w, changed).length >= 4);
  assert.ok(!('shelf' in w.plots[changed]));
  assert.ok(w.part.some((a, i) => a === town.STREET_VERGE && !town.canBuy(i % town.W, Math.floor(i / town.W), w)));
});

test('地标扩建占到玩家地块时走完整估值拆迁补偿（含地价与铺子货架估值）', () => {
  const f = fixture(), town = require('../world');
  const lm = town.landmarkList().find(l => l.id === 'pinglang');
  assert.ok(lm && lm.w === 2 && lm.h === 2);
  const a = town.index(lm.x, lm.y);
  const w = f.db.world = { w: town.W, h: town.H, version: town.MAP_VERSION, partVersion: 10, plots: town.blankPlots() };
  w.part = town.buildParcels(w);
  // 模拟旧版存档里这块地原属于玩家且建有带货铺子
  w.part[a] = a;
  Object.assign(w.plots[a], { owner: f.owner.id, kind: 'shop', shopType: 'grocery', bld: 'store', size: 1, price: 800, shelf: { radish: 5 }, pending: 0 });
  Object.assign(f.W, { W: town.W, H: town.H, index: town.index, parcelPrice: town.parcelPrice, parcelCells: town.parcelCells, canBuy: town.canBuy });
  f.D.Stock = () => ({ marketFor: () => null });
  const expectedBuild = f.B.buildValue(w.plots[a]);
  const deps = { dateKey, compensateStreets(anchors) { f.G.compensateStreets(anchors); } };
  town.initWorld(f.db, {}, deps);
  assert.equal(w.plots[a].owner, null);
  assert.equal(f.owner.gold, 10000 + 800 + expectedBuild, '按原地价 + 建筑与货架估值全额现金补偿');
  assert.equal(f.db.gov.treasury, 10000 - (800 + expectedBuild), '地标扩建拆迁补偿同步扣减镇财政');
});

test('一次性补扣 11/27 拆迁补偿只扣一次，且不重复扣已入账记录', () => {
  const f = fixture();
  const src = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const code = src.slice(src.indexOf('function deductDemolish1127('), src.indexOf('// V2 上市时按创办人命名'));
  const deduct = vm.runInNewContext(code + ';deductDemolish1127', { G2: f.G, dateKey });
  const at = Date.parse('2026-11-27T17:09:00+08:00');
  const samples = [
    ['先知', '124,140', 2835], ['百万', '63,38', 7837], ['先知', '64,36', 630],
    ['百万', '61,31', 20220], ['百万', '58,32', 21717], ['先知', '67,31', 1260],
    ['先知', '64,30', 8478], ['先知', '61,28', 18763], ['先知', '61,26', 690],
    ['先知', '61,24', 650], ['百万', '56,22', 11817], ['先知', '61,22', 1750],
    ['百万', '59,14', 2320]
  ];
  f.db.gov.treasury = 200000;
  f.db.townLog = samples.map(([name, xy, amt]) => ({ at, text: `${name} 的地产沿街拆迁（${xy}），按估值补偿 ${amt} 金币` }));
  deduct(f.db, true);
  assert.equal(f.db.gov.demolishTreasury1127.count, 13);
  assert.equal(f.db.gov.demolishTreasury1127.total, 98967);
  assert.equal(f.db.gov.treasury, 200000 - 98967);
  // 幂等：再次执行不再扣款
  deduct(f.db, true);
  assert.equal(f.db.gov.treasury, 200000 - 98967);
});
