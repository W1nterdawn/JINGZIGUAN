'use strict';
// 闲置荒废回收：满 7 天荒废收归镇里、退半价地价；活跃地、保底地、查封地、有伙计经营的铺子都不动。
const test = require('node:test');
const assert = require('node:assert/strict');
const world = require('../world');

const DAY = 86400000;
const W = world.W;

function makeDb(plots, users, gov) {
  return { world: { plots: plots }, users: users || [], gov: gov || {} };
}
// 造一块有主人的地（x/y 决定数组下标）
function plot(x, y, o) {
  return Object.assign({ x: x, y: y, owner: 'a', kind: 'farm', crop: null, price: 100 }, o || {});
}

test('闲置满 7 天：回收并退半价地价', () => {
  const now = Date.now();
  const owner = { id: 'a', name: '甲', gold: 0 };
  const p = plot(0, 0, { touchAt: now - 8 * DAY, price: 100, landTreasury: true });
  const db = makeDb([p], [owner]);
  const notes = [];
  let refund = 0;
  const changed = world.settleDerelict(db, now, {
    shops: {}, book: (u, d, c, n) => { if (c === 'refund') refund += n; }, note: (t) => notes.push(t)
  });
  assert.equal(changed, true);
  assert.equal(p.owner, null, '地应被收归镇里');
  assert.equal(p.kind, null);
  assert.equal(owner.gold, 50, '退半价地价');
  assert.equal(refund, 50);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /荒废/);
});

test('活跃地（最近经营过）不回收', () => {
  const now = Date.now();
  const owner = { id: 'a', name: '甲', gold: 0 };
  const p = plot(0, 0, { touchAt: now - 1 * DAY });
  const db = makeDb([p], [owner]);
  assert.equal(world.settleDerelict(db, now, {}), false);
  assert.equal(p.owner, 'a');
  assert.equal(owner.gold, 0);
});

test('保底地（starter）不回收', () => {
  const now = Date.now();
  const owner = { id: 'a', name: '甲', gold: 0 };
  const p = plot(0, 0, { touchAt: now - 30 * DAY, starter: true, price: 0 });
  const db = makeDb([p], [owner]);
  assert.equal(world.settleDerelict(db, now, {}), false);
  assert.equal(p.owner, 'a');
});

test('被查封的地不回收', () => {
  const now = Date.now();
  const owner = { id: 'a', name: '甲', gold: 0 };
  const p = plot(0, 0, { touchAt: now - 30 * DAY, sealedUntil: now + DAY });
  const db = makeDb([p], [owner]);
  assert.equal(world.settleDerelict(db, now, {}), false);
  assert.equal(p.owner, 'a');
});

test('存量地块（无 touchAt）从玩法生效时刻起算，上线不立即回收', () => {
  const now = Date.now();
  const owner = { id: 'a', name: '甲', gold: 0 };
  const p = plot(0, 0, { price: 100 });   // 无 touchAt
  const db = makeDb([p], [owner]);
  // 首次巡检：gov.derelictFrom 设为 now，存量地从 now 起算，未满 7 天
  assert.equal(world.settleDerelict(db, now, {}), false);
  assert.equal(p.owner, 'a');
  assert.equal(db.gov.derelictFrom, now);
  // 8 天后：存量地满 7 天，回收
  assert.equal(world.settleDerelict(db, now + 8 * DAY, {}), true);
  assert.equal(p.owner, null);
  assert.equal(owner.gold, 50);
});

test('店铺最近有自动结算（lastSettle）不算闲置', () => {
  const now = Date.now();
  const owner = { id: 'a', name: '甲', gold: 0 };
  const p = plot(0, 0, { kind: 'shop', shopType: 'grocery', touchAt: now - 30 * DAY, lastSettle: now - 1 * DAY, price: 200 });
  const db = makeDb([p], [owner]);
  assert.equal(world.settleDerelict(db, now, { shops: { grocery: { name: '杂货铺' } } }), false);
  assert.equal(p.owner, 'a');
});

test('一块地只回收一次：非锚格跳过', () => {
  const now = Date.now();
  const owner = { id: 'a', name: '甲', gold: 0 };
  // 锚格在 0，1 号格同属一块（part[1] = 0）
  const p0 = plot(0, 0, { touchAt: now - 8 * DAY, price: 100 });
  const p1 = plot(1, 0, { touchAt: now - 8 * DAY, price: 100 });
  const plots = [p0, p1];
  const db = { world: { plots: plots, part: [0, 0] }, users: [owner], gov: {} };
  const changed = world.settleDerelict(db, now, {});
  assert.equal(changed, true);
  assert.equal(owner.gold, 50, '只退一次');
  assert.equal(p0.owner, null);
  assert.equal(p1.owner, null, '整块地一起清空');
});

test('无主地、未开放地不动', () => {
  const now = Date.now();
  const p = plot(0, 0, { owner: null, touchAt: now - 30 * DAY });
  const db = makeDb([p], []);
  assert.equal(world.settleDerelict(db, now, {}), false);
  assert.equal(p.owner, null);
});
