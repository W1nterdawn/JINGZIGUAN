'use strict';
// 招街坊：老板贴招工单，街坊抢单；接下就是自动干活的伙计，住自己家不占住处；工钱每天结，上过线才拿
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

test('贴单、抢单先到先得；接单当天老板付、街坊拿；不占住处', () => {
  const f = fixture();
  assert.equal(f.B.lodging(f.boss), 0, '老板没有住宅');
  assert.equal(f.call(f.boss, '/api/g2/jobs', { role: 'farm', wage: 10, days: 3 }).status, 400, '日薪不能低于系统伙计');
  assert.equal(f.call(f.boss, '/api/g2/jobs', { role: 'farm', wage: 999, days: 3 }).status, 400, '日薪不能超过 3 倍');
  assert.equal(f.call(f.boss, '/api/g2/jobs', { role: 'farm', wage: 40, days: 3 }).status, 200);
  const id = f.db.jobs[0].id;
  assert.equal(f.call(f.boss, '/api/g2/jobs/' + id + '/take').status, 400, '不能接自己的单');
  assert.equal(f.call(f.w1, '/api/g2/jobs/' + id + '/take').status, 200);
  assert.equal(f.call(f.w2, '/api/g2/jobs/' + id + '/take').status, 404, '被抢走了');
  assert.equal(f.db.jobs.length, 0);
  assert.equal(f.boss.gold, 960); assert.equal(f.w1.gold, 40);
  assert.equal(f.boss.staff.length, 1); assert.equal(f.boss.staff[0].who, 'b');
  // 没有住宅也能有街坊伙计；系统伙计照样要住处
  assert.equal(f.B.batchCap(f.boss, 'farm'), 8, '街坊农工也管 8 块地');
});

test('每天结工钱：上过线的街坊拿钱，没上线的归系统；天数到了自动散', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = Date.parse('2026-11-13T15:00:00+08:00'); Date.now = () => now;
    f.call(f.boss, '/api/g2/jobs', { role: 'shop', wage: 60, days: 3 });
    f.call(f.w1, '/api/g2/jobs/' + f.db.jobs[0].id + '/take');
    assert.equal(f.w1.gold, 60);
    // 第二天：街坊前一天上过线 → 拿钱
    now = Date.parse('2026-11-14T00:05:00+08:00'); f.w1.activeDay = '2026-11-13';
    f.B.runStaff(now, 0);
    assert.equal(f.w1.gold, 120); assert.equal(f.boss.gold, 1000 - 120);
    // 第三天：两天没上线 → 老板照付，钱不进街坊口袋
    now = Date.parse('2026-11-15T00:05:00+08:00');
    f.B.runStaff(now, 0);
    assert.equal(f.w1.gold, 120); assert.equal(f.boss.gold, 1000 - 180);
    assert.equal(f.boss.staff[0].missed, 1);
    // 第四天：3 天干满，走人，不再扣钱
    now = Date.parse('2026-11-16T00:05:00+08:00');
    f.B.runStaff(now, 0);
    assert.equal(f.boss.staff.length, 0); assert.equal(f.boss.gold, 1000 - 180);
  } finally { Date.now = realNow; }
});

test('干 1 天的单：接单当天付过，第二天就散，不多扣', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = Date.parse('2026-11-13T20:00:00+08:00'); Date.now = () => now;
    f.call(f.boss, '/api/g2/jobs', { role: 'farm', wage: 30, days: 1 });
    f.call(f.w1, '/api/g2/jobs/' + f.db.jobs[0].id + '/take');
    now = Date.parse('2026-11-14T00:05:00+08:00'); f.w1.activeDay = '2026-11-14';
    f.B.runStaff(now, 0);
    assert.equal(f.boss.staff.length, 0); assert.equal(f.boss.gold, 970); assert.equal(f.w1.gold, 30);
  } finally { Date.now = realNow; }
});

test('每人最多给 2 家帮工；街坊可以自己不干；老板撤单', () => {
  const f = fixture();
  const boss2 = { id: 'd', name: '丁', gold: 1000, bag: {} }, boss3 = { id: 'e', name: '戊', gold: 1000, bag: {} };
  f.db.users.push(boss2, boss3);
  [f.boss, boss2, boss3].forEach((b) => f.call(b, '/api/g2/jobs', { role: 'farm', wage: 30, days: 3 }));
  const ids = f.db.jobs.map((j) => j.id);
  assert.equal(f.call(f.w1, '/api/g2/jobs/' + ids[0] + '/take').status, 200);
  assert.equal(f.call(f.w1, '/api/g2/jobs/' + ids[1] + '/take').status, 200);
  assert.equal(f.call(f.w1, '/api/g2/jobs/' + ids[2] + '/take').status, 400, '第三家接不了');
  const sid = f.boss.staff[0].id;
  assert.equal(f.call(f.w1, '/api/g2/jobs/quit', { id: sid }).status, 200);
  assert.equal(f.boss.staff.length, 0);
  assert.equal(f.call(f.w2, '/api/g2/jobs/' + ids[2], null, 'DELETE').status, 403, '不能撤别人的单');
  assert.equal(f.call(boss3, '/api/g2/jobs/' + ids[2], null, 'DELETE').status, 200);
});

test('老板钱不够：抢单时作废；结工钱时付不起就散', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = Date.parse('2026-11-13T12:00:00+08:00'); Date.now = () => now;
    f.call(f.boss, '/api/g2/jobs', { role: 'farm', wage: 30, days: 7 });
    f.boss.gold = 10;
    assert.equal(f.call(f.w1, '/api/g2/jobs/' + f.db.jobs[0].id + '/take').status, 400);
    assert.equal(f.db.jobs.length, 0);
    f.boss.gold = 1000;
    f.call(f.boss, '/api/g2/jobs', { role: 'farm', wage: 30, days: 7 });
    f.call(f.w1, '/api/g2/jobs/' + f.db.jobs[0].id + '/take');
    f.boss.gold = 5;
    now = Date.parse('2026-11-14T00:05:00+08:00');
    f.B.runStaff(now, 0);
    assert.equal(f.boss.staff.length, 0); assert.equal(f.boss.gold, 5);
  } finally { Date.now = realNow; }
});

test('旧版按次给钱的招工单载入时作废；游客看不到招工单', () => {
  const f = fixture();
  f.db.jobs = [{ id: 'old', employer: 'a', kind: 'farm', wage: 5000, worker: 'b', done: 0 }, { id: 'new', employer: 'a', role: 'farm', wage: 30, days: 3 }];
  f.G.migrate(f.db);
  assert.deepEqual(f.db.jobs.map((j) => j.id), ['new']);
  assert.deepEqual(f.G.payload(null).jobs, [], '游客看不到');
  assert.equal(f.G.payload(f.w1).jobs.length, 1);
  assert.equal(f.G.payload(f.w1).jobRule.farm, 30);
});
