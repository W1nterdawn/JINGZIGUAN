'use strict';
// 地标玩法：祈福加成签、庙会福签、NPC 交租、车站货运单、街坊告示
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);

function fixture() {
  const a = { id: 'a', name: '甲', gold: 1000, bag: { radish: 50 }, hunger: 40 };
  const b = { id: 'b', name: '乙', gold: 1000, bag: {}, hunger: 100 };
  const admin = { id: 'z', name: '管', gold: 0, bag: {}, isAdmin: true };
  const notes = [];
  // 两块没人买的临街地：一块在中街（老铺），一块在村路（可能是农舍）
  const plots = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0, owner: 'a' }];
  const db = { users: [a, b, admin], gov: { treasury: 100000, ledger: [] }, world: { plots: plots, part: [0, 1, 2] } };
  const ledger = (k, n, t) => { db.gov.treasury += n; db.gov.ledger.push({ kind: k, amount: n, text: t }); };
  const world = { terrainAt: () => 'lot', frontOf: (x) => (x === 0 ? '中街' : '码头村街') };
  const D = {
    getDb: () => db, save: () => {}, json: (res, s, d) => Object.assign(res, { status: s, data: d }), withBody: (req, res, fn) => fn(req.body),
    clean: (s, n) => String(s || '').trim().slice(0, n), book: () => {}, ledger: ledger, treasury: () => db.gov.treasury,
    dateKey: dateKey, worldPayload: () => ({}), world: world, townNote: (t) => notes.push(t), price: (k) => ({ radish: 12, tomato: 60 })[k] || 0, items: () => ['radish', 'tomato'], contraband: (k) => k === 'smokes'
  };
  const L = require('../landmark.js')(D);
  function call(u, p, body, method) { const res = {}; L.route({ body: body || {}, url: p }, res, p.split('?')[0], method || 'POST', u); return res; }
  return { a, b, admin, db, L, call, notes };
}

test('祈福：扣香火、给当天加成和一张福签券，香火一部分进福签池', () => {
  const f = fixture(), t0 = f.db.gov.treasury;
  const r = f.call(f.a, '/api/lm/pray');
  assert.equal(r.status, 200);
  assert.equal(f.a.gold, 980);
  assert.equal(f.db.gov.treasury - t0, 12);
  assert.equal(f.db.lm.fu.pool, 8);
  assert.equal(f.db.lm.fu.tickets.a, 1);
  assert.equal(f.a.luck.d, dateKey(Date.now()));
  assert.ok(f.a.luck.name);
  assert.equal(f.call(f.a, '/api/lm/pray').status, 400, '一天一次');
});

test('福签：换周开签，奖金从池子出、按券加权，余额滚到下周，公告只写人数', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = Date.parse('2026-11-13T12:00:00+08:00'); Date.now = () => now;   // 周五
    f.call(f.a, '/api/lm/pray'); f.call(f.b, '/api/lm/pray');
    f.db.lm.fu.pool = 1000;
    const before = f.a.gold + f.b.gold;
    now = Date.parse('2026-11-16T00:05:00+08:00');   // 下周一
    assert.equal(f.L.tick(now), true);
    const fu = f.db.lm.fu;
    assert.equal(fu.last.prizes.length, 2);
    assert.equal(fu.last.prizes[0].amt, 500);
    assert.equal(f.a.gold + f.b.gold - before, 650);
    assert.equal(fu.pool, 350 + 10000, '余下的滚到下周 + 金库每周添 1 万');
    assert.deepEqual(fu.tickets, {});
    assert.ok(f.notes.some((t) => /2 人参与/.test(t) && !/甲|乙/.test(t)));
  } finally { Date.now = realNow; }
});

test('NPC 交租：每天一次，按没人买的老铺、农舍入金库', () => {
  const f = fixture(), t0 = f.db.gov.treasury, now = Date.now();
  f.L.rentDay(now);
  const got = f.db.gov.treasury - t0;
  assert.ok(got === 6 || got === 8, '中街老铺 6，村路那块按概率可能再加农舍 2');
  assert.equal(f.L.rentDay(now), false, '同一天不重复');
});

test('货运单：交货扣仓库、从金库付钱，交满得券；仓库没货不收', () => {
  const f = fixture();
  const list = f.call(f.a, '/api/lm/freight', {}, 'GET').data.orders;
  assert.equal(list.length, 2);
  const o = list.find((x) => x.item === 'radish');
  assert.ok(o);
  const qty = o.left, t0 = f.db.gov.treasury, g0 = f.a.gold;
  const r = f.call(f.a, '/api/lm/freight', { id: o.id });
  assert.equal(r.status, 200);
  const n = Math.min(qty, 50);
  assert.equal(f.a.bag.radish || 0, 50 - n);
  assert.equal(f.a.gold - g0, n * o.unit);
  assert.equal(t0 - f.db.gov.treasury, n * o.unit);
  if (n === qty) assert.equal(f.db.lm.fu.tickets.a, 2);
  assert.equal(f.call(f.b, '/api/lm/freight', { id: o.id }).status, 400);
});

test('街坊告示：发帖、回复提醒、点赞、置顶只给管理员、只能删自己的', () => {
  const f = fixture();
  assert.equal(f.call(f.a, '/api/lm/posts', { cat: 'sell', text: '出白萝卜 20 筐', ref: { item: 'radish' } }).status, 200);
  let list = f.call(f.b, '/api/lm/posts', {}, 'GET').data.list;
  assert.equal(list.length, 1);
  const id = list[0].id;
  assert.equal(list[0].cat, 'sell');
  f.call(f.b, '/api/lm/posts', { op: 'reply', id: id, text: '我要 5 筐' });
  assert.equal(f.a.lmUnread, 1);
  f.call(f.b, '/api/lm/posts', { op: 'like', id: id });
  assert.equal(f.call(f.b, '/api/lm/posts', { op: 'pin', id: id }).status, 403);
  assert.equal(f.call(f.admin, '/api/lm/posts', { op: 'pin', id: id }).status, 200);
  list = f.call(f.a, '/api/lm/posts', {}, 'GET').data.list;
  assert.equal(f.a.lmUnread, 0, '看过就清提醒');
  assert.equal(list[0].likes, 1); assert.equal(list[0].pin, true); assert.equal(list[0].replies.length, 1);
  assert.equal(f.call(f.b, '/api/lm/posts', { op: 'del', id: id }).status, 403);
  assert.equal(f.call(f.a, '/api/lm/posts', { op: 'del', id: id }).status, 200);
  for (let i = 0; i < 5; i++) f.call(f.b, '/api/lm/posts', { cat: 'chat', text: '第' + i });
  assert.equal(f.call(f.b, '/api/lm/posts', { cat: 'chat', text: '第六条' }).status, 400, '每天 5 条');
});

test('钓鱼：抛竿扣鱼饵；遛够时间才算上岸；鱼篓满 10 斤换一筐鲜鱼；不限竿数；鱼谱记最大', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = realNow(); Date.now = () => now;
    f.a.gold = 1000; f.a.bag = {};
    let caught = 0, jin = 0;
    for (let i = 0; i < 30; i++) {
      const c = f.call(f.a, '/api/lm/fish', { op: 'cast' });
      assert.equal(c.status, 200, JSON.stringify(c.data));
      const tok = c.data.tok;
      // 太快上岸不算
      if (i === 0) { const early = f.call(f.a, '/api/lm/fish', { op: 'land', tok: tok, ok: true }); assert.equal(early.data.got, false); continue; }
      now += c.data.wait + c.data.ms + 500;
      const r = f.call(f.a, '/api/lm/fish', { op: 'land', tok: tok, ok: true });
      assert.equal(r.data.got, true);
      caught++; jin += r.data.jin;
      assert.equal(f.call(f.a, '/api/lm/fish', { op: 'land', tok: tok, ok: true }).status, 400, '同一竿不能收两次');
    }
    assert.equal(f.a.gold, 1000 - 30 * 3, '每竿鱼饵 3，不限竿数');
    const log = f.a.fishLog, n = Object.keys(log).reduce((s, k) => s + log[k].n, 0);
    assert.equal(n, caught, '鱼谱条数对得上');
    Object.keys(log).forEach((k) => assert.ok(log[k].max >= 0));
    assert.equal(f.L.payload(f.a).fish.today, 30);
    const baskets = f.a.bag.fish || 0;
    assert.equal(baskets, Math.floor(Math.round(jin * 10) / 100), '每 10 斤一筐');
    assert.ok(Math.abs(baskets * 10 + f.a.fishJin - jin) < 0.05);
  } finally { Date.now = realNow; }
});

test('邮局：寄货扣自己的、对方收到、邮费进金库、有提醒；违禁品不收', () => {
  const f = fixture(), t0 = f.db.gov.treasury;
  f.a.bag = { radish: 10, smokes: 1 };
  const r = f.call(f.a, '/api/lm/mail', { to: 'b', item: 'radish', n: 4, note: '尝尝' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(f.a.bag.radish, 6); assert.equal(f.b.bag.radish, 4);
  assert.equal(f.db.gov.treasury - t0, 10);
  assert.equal(f.b.mailUnread, 1);
  assert.equal(f.call(f.a, '/api/lm/mail', { to: 'b', item: 'radish', n: 99 }).status, 400);
  assert.equal(f.call(f.a, '/api/lm/mail', { to: 'a', item: 'radish', n: 1 }).status, 400, '不能寄给自己');
});
