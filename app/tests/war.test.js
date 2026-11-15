'use strict';
// 商会战争：战斗算法（确定、相克、兰彻斯特、城墙）、赛季时间、报名门槛、募兵上限、军粮、出征攻城、记分、结算发奖
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);
const PRICE = { radish: 10, melon: 600, chrys: 110 };
const FOOD = { radish: 30, melon: 85, chrys: 0 };

function fixture() {
  const users = [];
  for (let i = 0; i < 4; i++) users.push({ id: 'u' + i, name: '人' + i, gold: 50000, bag: { radish: 500, melon: 3, chrys: 5 } });
  users[3].chamber = 'c1';
  const db = { users, chambers: [{ id: 'c1', name: '丹江商会', members: ['u3'] }], gov: { treasury: 200000 } };
  const notes = [];
  const D = { getDb: () => db, save: () => {}, json: (res, s, d) => Object.assign(res, { status: s, data: d }), withBody: (req, res, fn) => fn(req.body),
    book: () => {}, ledger: (k, n) => { db.gov.treasury += n; }, treasury: () => db.gov.treasury, dateKey, itemName: (k) => k,
    price: (k) => PRICE[k] || 0, food: (k) => FOOD[k] || 0, townNote: (t) => notes.push(t), wealth: (u) => (u.gold || 0), isAdmin: (u) => !!u.isAdmin };
  const W = require('../war.js')(D);
  const call = (u, body) => { const res = {}; W.route({ body, url: '/api/war' }, res, '/api/war', 'POST', u); return res; };
  return { db, users, W, call, notes };
}
// 本周一上午 9 点（北京时间）
function monday9(W) { const wk = W._t.weekOf(Date.now()); return W._t.weekStart(wk) + 9 * 3600000; }
function at(t, fn) { const real = Date.now; Date.now = () => t; try { return fn(); } finally { Date.now = real; } }

test('战斗：同一个种子结果一样；兵种相克；人多打人少赢得轻松；攻城车破墙', () => {
  const { battle } = require('../war.js');
  const a = { troops: { spear: 80, arch: 30, siege: 10 } }, d = { troops: { spear: 40, cav: 20, arch: 30 }, wall: 260 };
  assert.deepEqual(battle(a, d, 7), battle(a, d, 7));
  const rate = (x, y, wall) => { let w = 0; for (let s = 1; s <= 200; s++) if (battle({ troops: x }, { troops: y, wall: wall || 0 }, s).win === 'a') w++; return w / 200; };
  assert.ok(rate({ spear: 100 }, { cav: 100 }) > 0.8, '枪克骑');
  assert.ok(rate({ cav: 100 }, { spear: 100 }) < 0.1, '骑打枪吃亏');
  assert.ok(rate({ cav: 100 }, { arch: 100 }) > 0.8, '骑克弓');
  assert.ok(rate({ spear: 140 }, { spear: 100 }) > 0.9, '人多四成稳赢');
  const npc = { spear: 28, cav: 14, arch: 21 };
  assert.ok(rate({ spear: 100 }, npc, 180) < 0.1, '没攻城车啃不动城墙');
  assert.ok(rate({ spear: 50, cav: 15, arch: 25, siege: 10 }, npc, 180) > 0.7, '带上攻城车能打下来');
});

test('赛季：北京时间周一 0 点开，周日 21 点收兵', () => {
  const { W } = fixture(), T = W._t;
  const t = Date.parse('2026-11-18T12:00:00+08:00');   // 周三
  const wk = T.weekOf(t);
  assert.equal(new Date(T.weekStart(wk) + 8 * 3600000).toISOString().slice(0, 16), '2026-11-16T00:00');
  assert.equal(new Date(T.seasonEnd(wk) + 8 * 3600000).toISOString().slice(0, 16), '2026-11-22T21:00');
  assert.equal(T.weekOf(Date.parse('2026-11-22T23:59:00+08:00')), wk);
  assert.equal(T.weekOf(Date.parse('2026-11-23T00:00:00+08:00')), wk + 1);
});

test('报名：交 1000 进奖池；不在商会的要身家 3 万；商会的人跟商会一队', () => {
  const f = fixture(), now = monday9(f.W);
  at(now, () => {
    f.users[0].gold = 20000;
    assert.equal(f.call(f.users[0], { op: 'join' }).status, 400, '身家不够 3 万');
    f.users[0].gold = 50000;
    const r = f.call(f.users[0], { op: 'join' });
    assert.equal(r.status, 200); assert.equal(f.users[0].gold, 49000); assert.equal(r.data.pool, 1000);
    assert.equal(f.call(f.users[0], { op: 'join' }).status, 400, '不能报两次');
    f.users[3].gold = 1500;
    const c = f.call(f.users[3], { op: 'join' });
    assert.equal(c.status, 200, '商会的人不看身家'); assert.equal(c.data.me.side, 'c:c1');
  });
});

test('募兵：每天上限、带兵上限按出勤涨、超过 30 个加价；一半多进奖池', () => {
  const f = fixture(), now = monday9(f.W), u = f.users[0];
  at(now, () => {
    f.call(u, { op: 'join' });
    const g0 = u.gold, p0 = f.db.war.pool;
    const r = f.call(u, { op: 'recruit', k: 'spear', n: 40 });
    assert.equal(r.status, 200);
    assert.equal(g0 - u.gold, 20 * 30 + 20 * 10 * 1.5, '前 30 个原价，再往上 1.5 倍');
    assert.equal(f.db.war.pool - p0, Math.round((g0 - u.gold) * 0.6));
    assert.equal(f.call(u, { op: 'recruit', k: 'arch', n: 30 }).status, 400, '一天最多 60');
    assert.equal(f.call(u, { op: 'recruit', k: 'arch', n: 20 }).status, 200);
    assert.equal(r.data.me.cap, 100, '第一天带兵上限 100');
  });
});

test('军粮：吃的按行情折成粮，菊花不能吃；断粮会跑兵', () => {
  const f = fixture(), now = monday9(f.W), u = f.users[0];
  at(now, () => {
    f.call(u, { op: 'join' });
    assert.equal(f.call(u, { op: 'food', items: [{ k: 'chrys', n: 5 }] }).status, 400);
    const r = f.call(u, { op: 'food', items: [{ k: 'radish', n: 100 }, { k: 'melon', n: 1 }] });
    assert.equal(r.status, 200); assert.equal(r.data.me.food, 100 * 10 + 600);
    assert.equal(u.bag.radish, 400);
    f.call(u, { op: 'recruit', k: 'spear', n: 50 });
  });
  // 练好以后，把粮清空，过一天
  at(now + 3 * 3600000, () => { f.W.tick(now + 3 * 3600000); });
  const P = f.db.war.players.u0; assert.equal(P.camp.spear, 50); P.food = 0;
  let t = now + 3 * 3600000;
  for (let i = 0; i < 12; i++) { t += 2 * 3600000; at(t, () => f.W.tick(t)); }
  assert.ok(P.camp.spear < 40 && P.camp.spear > 30, '断粮一天跑了三成左右：' + P.camp.spear);
});

test('出征：两小时到，打下山寨城，开始记占城时长；不相邻的打不了；一人同时一队', () => {
  const f = fixture(), now = monday9(f.W), u = f.users[0], T = f.W._t;
  at(now, () => { f.call(u, { op: 'join' }); f.call(u, { op: 'food', items: [{ k: 'radish', n: 400 }] }); f.call(u, { op: 'recruit', k: 'spear', n: 30 }); f.call(u, { op: 'recruit', k: 'arch', n: 20 }); f.call(u, { op: 'recruit', k: 'siege', n: 10 }); });
  let t = now + 2.5 * 3600000;
  at(t, () => f.W.tick(t));
  // 第二天再募一些（点卯涨上限）
  t = now + 24 * 3600000;
  at(t, () => { f.W.tick(t); assert.equal(f.call(u, { op: 'roll' }).status, 200); f.call(u, { op: 'recruit', k: 'spear', n: 30 }); f.call(u, { op: 'recruit', k: 'cav', n: 20 }); });
  t += 2.5 * 3600000; at(t, () => f.W.tick(t));
  const P = f.db.war.players.u0;
  assert.deepEqual(P.camp, { spear: 60, cav: 20, arch: 20, siege: 10 });
  at(t, () => {
    const r = f.call(u, { op: 'attack', to: 'th', troops: P.camp });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(f.call(u, { op: 'attack', to: 'dsq', troops: { spear: 0 } }).status, 400);
  });
  const m = f.db.war.marches[0]; assert.equal(m.arrive - m.start, 120 * 60000, '一座城都没有时走两小时');
  t = m.arrive + 1000; at(t, () => f.W.tick(t));
  const town = f.db.war.towns.th, rep = f.db.war.reports[0];
  assert.ok(rep && rep.town === 'th');
  if (rep.win === 'a') {
    assert.equal(town.owner, 'u:u0');
    const t2 = t + 3 * 3600000; at(t2, () => f.W.tick(t2));
    assert.ok(f.db.war.sides['u:u0'].score > 1.9, '占城时长在涨');
    // 只能打相邻的
    const far = Object.keys(f.db.war.towns).find((x) => T.reachable(f.db.war, 'u:u0').indexOf(x) < 0 && f.db.war.towns[x].owner !== 'u:u0');
    at(t2, () => { P.camp = { spear: 10, cav: 0, arch: 0, siege: 0 }; assert.equal(f.call(u, { op: 'attack', to: far, troops: { spear: 5 } }).status, 400); });
  } else assert.equal(town.owner, null);
});

test('结算：出勤满 3 天的人分奖池，占城多的队拿得多；发的不超过奖池 + 金库添的', () => {
  const f = fixture(), now = monday9(f.W), T = f.W._t;
  at(now, () => { f.users.forEach((u) => f.call(u, { op: 'join' })); });
  const W = f.db.war;
  // 手动摆个局面：u0 占两座城很久、u1 占一座、u2 只出勤两天、u3 出勤 3 天没占城
  W.players.u0.days = ['a', 'b', 'c', 'd']; W.players.u0.merit = { att: 40, cap: 80 };
  W.players.u1.days = ['a', 'b', 'c']; W.players.u1.merit = { att: 30 };
  W.players.u2.days = ['a', 'b']; W.players.u3.days = ['a', 'b', 'c'];
  W.sides['u:u0'].score = 200; W.sides['u:u1'].score = 50;
  W.pool = 20000;
  const g = f.users.map((u) => u.gold), tr = f.db.gov.treasury;
  at(now, () => T.settle(W, now));
  const got = f.users.map((u, i) => u.gold - g[i]);
  assert.equal(got[2], 0, '出勤不满 3 天不发');
  assert.ok(got[0] > got[1] && got[1] > got[3] && got[3] > 0, '占城多的拿得多，出勤满 3 天都有参与奖：' + got);
  const match = tr - f.db.gov.treasury;
  assert.ok(match > 0 && match <= 20000);
  assert.ok(got.reduce((a, b) => a + b, 0) <= 20000 + match);
  assert.ok(f.notes.some((x) => /收兵/.test(x)) && !f.notes.some((x) => /人0|人1/.test(x)), '公告不写名字');
});

test('有钱不能单靠砸钱：一个人一天最多 60 个兵，带兵上限按出勤天数', () => {
  const f = fixture(), now = monday9(f.W), u = f.users[0];
  u.gold = 1e7;
  at(now, () => {
    f.call(u, { op: 'join' });
    assert.equal(f.call(u, { op: 'recruit', k: 'spear', n: 61 }).status, 400);
    assert.equal(f.call(u, { op: 'recruit', k: 'spear', n: 60 }).status, 200);
  });
  const t = now + 86400000;
  at(t, () => {
    f.W.tick(t);
    assert.equal(f.call(u, { op: 'recruit', k: 'spear', n: 60 }).status, 400, '没点卯，上限还是 100');
    f.call(u, { op: 'roll' });
    assert.equal(f.call(u, { op: 'recruit', k: 'spear', n: 60 }).status, 200, '点卯后上限 120');
  });
});
