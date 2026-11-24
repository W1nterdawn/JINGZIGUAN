'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const createWar = require('../war-v3');
const createRoads = require('../war-v3-roads');
const { defRows, zero } = require('../war-v3-battle');

const WIDTH = 32;
const pid = (x, y) => y * WIDTH + x;
const map = {
  w: WIDTH, h: 16,
  roads: [
    { pts: [[1.1, 9.1], [28.1, 9.1]] },
    { pts: [[1.1, 9.1], [1.1, 2.1], [28.1, 2.1], [28.1, 9.1]] }
  ],
  playerPlots: [
    { pid: pid(1, 9), area: 3 },
    { pid: pid(2, 2), area: 3 }
  ],
  npcPlots: [{ pid: pid(25, 2), name: '古街商坊', shop: 'streetfront', faction: 'neutral' }],
  presetPlots: [{ pid: pid(28, 9), name: '丹江粮仓', shop: 'granary', faction: 'qinchuan' }],
  landmarks: [{ id: 'gate', name: '中路城池', kind: 'capital', x: 14, y: 9, w: 2, h: 2, faction: 'qinchuan' }]
};
const from = 'p-' + pid(1, 9);
const store = 'p-' + pid(28, 9);

test('河道拦截道路，只有原地图的桥格允许跨河', () => {
  const terrain = {
    w: 11, h: 7,
    map: Array.from({ length: 7 }, () => '.....~.....'),
    roads: [{ pts: [[1.5, 3.5], [9.5, 3.5]] }]
  };
  const from = { x: 1, y: 3 }, to = { x: 9, y: 3 };
  assert.equal(createRoads(terrain).options(from, to).length, 0);
  terrain.map[3] = '.....H.....';
  assert.ok(createRoads(terrain).options(from, to).length);
  terrain.map[3] = '.....~.....';
  terrain.roads = [{ pts: [[5.2, 2.2], [5.8, 4.8]] }];
  assert.equal(createRoads(terrain).options(from, to).length, 0);
});

function setup() {
  let now = Date.UTC(2026, 10, 23, 0, 0);
  const a = { id: 'a', claimed: true, chamber: 'alpha', gold: 30_000, bag: { chrys: 50 } };
  const b = { id: 'b', claimed: true, chamber: 'alpha', gold: 20_000 };
  const c = { id: 'c', claimed: true, chamber: 'beta', gold: 20_000 };
  const alpha = { id: 'alpha', name: '丹江', leader: 'a', members: ['a', 'b'], fund: 0 };
  const beta = { id: 'beta', name: '河东', leader: 'c', members: ['c'], fund: 0 };
  const db = { chambers: [alpha, beta] };
  const war = createWar({ getDb: () => db, save() {}, book() {}, map, makeSeed: () => 5,
    crops: { chrys: { name: '菊花', food: 0, sell: 110 } }, clock: () => now });
  const run = (user, action, options) => war.command(user, { season: war.state(user).start, action, ...options });
  const ok = (...args) => {
    const result = run(...args);
    assert.equal(result.error, undefined, result.error);
    return result;
  };
  const advance = (to) => { now = to; return war.state(a); };
  ok(a, 'join'); ok(c, 'join');
  ok(a, 'gold', { amount: 5000 });
  ok(a, 'build', { pid: pid(1, 9) });
  return { war, db, a, b, c, alpha, run, ok, advance };
}

test('服务器提供绕行路线，封锁路线发兵不会扣部队', () => {
  const { war, db, a, run, ok } = setup();
  const camp = db.warV3.sites[from];
  camp.troops.spear = 25;
  const { routes } = war.routes(a, from, store);
  assert.equal(routes[0].blocked.name, '中路城池');
  const alternate = routes.find((route) => !route.blocked);
  assert.ok(alternate);
  assert.ok(alternate.distance > routes[0].distance);
  assert.match(run(a, 'march', { from, site: store, troops: { spear: 25 }, route: '0' }).error, /封锁/);
  assert.equal(camp.troops.spear, 25);
  const army = ok(a, 'march', { from, site: store, troops: { spear: 25 }, route: alternate.id }).armies[0];
  assert.ok(army.path.some((point) => point[1] === 2));
  assert.equal(army.at - army.departed, alternate.time);
});

test('同会个人战金独立，可继续排队募兵，赛季奖励只给商会一次', () => {
  const { war, db, a, b, alpha, run, ok, advance } = setup();
  assert.equal(war.state(b).me.side.personalGold, 0);
  assert.match(run(b, 'build', { pid: pid(2, 2) }).error, /金币/);
  ok(b, 'gold', { amount: 2000 });
  ok(b, 'build', { pid: pid(2, 2) });
  const donated = ok(a, 'grain', { crop: 'chrys', amount: 20 });
  assert.ok(donated.me.side.grain > 0);
  const first = ok(a, 'recruit', { site: from, troops: { spear: 8 } }).sites.find((site) => site.id === from);
  const second = ok(a, 'recruit', { site: from, troops: { spear: 2 } }).sites.find((site) => site.id === from);
  assert.equal(second.queued, 10);
  assert.ok(second.training.at < first.training.at);
  advance(second.training.at);
  assert.equal(db.warV3.sites[from].troops.spear, 2);
  advance(first.training.at);
  const target = 'p-' + pid(2, 2);
  const own = war.state(a).sites.find((site) => site.id === target);
  assert.equal(own.canAttack, true);
  const route = war.routes(a, from, target).routes.find((choice) => !choice.blocked);
  assert.ok(route);
  const army = ok(a, 'march', { from, site: target, troops: { spear: 10 }, route: route.id }).armies[0];
  advance(army.at);
  assert.match(run(a, 'station', { army: army.id }).error, /先夺取/);
  db.warV3.sides['c-alpha'].merit.a = 500;
  const end = db.warV3.ends;
  advance(end);
  assert.equal(alpha.fund, 500_000);
  advance(end + 1000);
  assert.equal(alpha.fund, 500_000);
});

test('粮仓被俘时扣除原持有方在该仓的粮食', () => {
  const { war, db, a, c, ok, advance } = setup();
  const camp = db.warV3.sites[from];
  camp.troops = { spear: 25, cav: 0, arch: 25, siege: 0 };
  const granary = db.warV3.sites[store];
  Object.assign(granary, { owner: 'c-beta', controller: c.id, troops: zero(), wall: 0 });
  db.warV3.sides['c-beta'].grain = 1800;
  const stored = war.state(c).sites.find((site) => site.id === store).grainStored;
  const route = war.routes(a, from, store).routes.find((choice) => !choice.blocked);
  const army = ok(a, 'march', { from, site: store, troops: camp.troops, route: route.id }).armies[0];
  advance(army.at);
  const won = ok(a, 'fight', { army: army.id, rows: defRows() });
  assert.equal(won.reports[0].win, 'a');
  assert.equal(war.state(c).me.side.grain, 1800 - stored);
  assert.equal(won.me.side.grain, stored);
});
