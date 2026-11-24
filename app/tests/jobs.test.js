'use strict';
// 招工下线迁移和既有帮工结算。
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);

function fixture() {
  const boss = { id: 'a', name: '甲', gold: 1000, bank: 0, bag: {}, hunger: 0 };
  const w1 = { id: 'b', name: '乙', gold: 0, bank: 0, bag: {}, hunger: 0 };
  const w2 = { id: 'c', name: '丙', gold: 0, bank: 0, bag: {}, hunger: 0 };
  const plot = { x: 0, y: 0, owner: 'a', kind: 'shop', shopType: 'farmshop', bld: 'store', size: 1, shelf: {}, pending: 0 };
  const db = { users: [boss, w1, w2], world: { plots: [plot] }, gov: { treasury: 10000, ledger: [] }, estate: [], takeovers: [], chambers: [], contracts: [], notices: [], jobs: [] };
  let serial = 0;
  const W = { index: () => 0, anchorAt: () => plot, plotsOf: (_, id) => db.world.plots.filter((p) => p.owner === id), parcelPrice: () => 100, setParcelOwner: () => {}, shopRate: () => 1, canBuild: () => true, W: 100 };
  const E = { cpi: () => 1, run: () => {}, flowAdd: () => {}, price: () => 12, ITEMS: {} };
  let G, B;
  const notes = [];
  const D = { getDb: () => db, world: W, dateKey, clean: (s) => String(s || ''), uid: (p) => (p || 'id') + ++serial, CROPS: {}, Econ: () => E, Biz: () => B, G2: () => G, save: () => {}, townNote: (t) => notes.push(t), withBody: (req, res, fn) => fn(req.body), json: (res, status, data) => Object.assign(res, { status, data }), worldPayload: () => ({}), statePayload: () => ({}) };
  G = require('../game2')(D); B = require('../biz')(D);
  const call = (user, url, body, method) => { const res = {}; G.route({ body: body || {} }, res, url, method || 'POST', user); assert.notEqual(res.status, 500, JSON.stringify(res.data)); return res; };
  return { boss, w1, w2, plot, db, G, B, call, notes };
}

test('招工已下线，未接单清除且不能新发', () => {
  const f = fixture();
  f.db.jobs.push({ id: 'retired', employer: 'a', role: 'farm', wage: 30, days: 3 });
  f.G.migrate(f.db);
  assert.equal(f.db.jobs, undefined);
  assert.equal(f.G.payload(f.boss).jobs, undefined);
  assert.equal(f.call(f.boss, '/api/g2/jobs', { role: 'farm', wage: 30 }).status, 404);
  assert.equal(f.call(f.w1, '/api/g2/jobs/retired/take').status, 404);
});

test('旧存档已接单继续按原约定结薪、到期离开', () => {
  const f = fixture();
  const day = 86400000, start = Date.now();
  f.boss.staff = [{ id: 'existing', role: 'shop', since: start, who: f.w1.id, wage: 60, left: 1, paidDay: dateKey(start), got: 60 }];
  f.boss.gold = 940;
  f.w1.gold = 60;
  f.w1.activeDay = dateKey(start);
  f.G.migrate(f.db);
  f.B.runStaff(start + day, 0);
  assert.equal(f.w1.gold, 120);
  assert.equal(f.boss.gold, 880);
  f.B.runStaff(start + day * 2, 0);
  assert.equal(f.boss.staff.length, 0);
  assert.equal(f.boss.gold, 880);
});
