'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const createWar = require('../war-v3');
const createRoads = require('../war-v3-roads');
const { defRows, total, zero } = require('../war-v3-battle');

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

test('白浪桥两端在原桥位连通，修复格仍保留原始水面', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/war-v3/war-base-map.js'), 'utf8'), context);
  const base = context.window.WAR_BASE_MAP;
  const snapshot = require('../public/war-v3/town-map.snapshot.json');
  const repairs = [[20, 11], [77, 93], [79, 95]];
  assert.equal(JSON.stringify(base.bridgeCells), JSON.stringify(repairs));
  for (const [x, y] of repairs) {
    assert.equal(snapshot.map[y][x], '~');
    assert.equal(base.map[y][x], '~');
  }
  const network = createRoads(base);
  const crossing = network.options({ x: 17, y: 10 }, { x: 21, y: 11 })[0];
  assert.ok(crossing.path.some(([x, y]) => x === 20 && y === 11));
  assert.ok(network.options({ x: 77, y: 92 }, { x: 79, y: 98 }).length);
  for (const road of base.roads) {
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
      for (let j = 0; j <= steps; j++) {
        const x = Math.floor(ax + (bx - ax) * j / steps);
        const y = Math.floor(ay + (by - ay) * j / steps);
        if (base.map[y][x] === '~') assert.ok(repairs.some(([px, py]) => x === px && y === py), x + ',' + y);
      }
    }
  }
});

function setup(base = map) {
  let now = Date.UTC(2026, 10, 23, 0, 0);
  const a = { id: 'a', claimed: true, chamber: 'alpha', gold: 30_000, bag: { chrys: 50 } };
  const b = { id: 'b', claimed: true, chamber: 'alpha', gold: 20_000 };
  const c = { id: 'c', claimed: true, chamber: 'beta', gold: 20_000 };
  const alpha = { id: 'alpha', name: '丹江', leader: 'a', members: ['a', 'b'], fund: 0 };
  const beta = { id: 'beta', name: '河东', leader: 'c', members: ['c'], fund: 0 };
  const db = { chambers: [alpha, beta] };
  const war = createWar({ getDb: () => db, save() {}, book() {}, map: base, makeSeed: () => 5,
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
  ok(a, 'grain', { crop: 'chrys', amount: 10 });
  return { war, db, a, b, c, alpha, run, ok, advance };
}

test('关隘按路上外门封锁，旁路与占领方可通行', () => {
  const gate = { ...map.landmarks[0], kind: 'pass', y: 2, checkpoint: { x: 15.5, y: 9.5 } };
  const { war, db, a } = setup({ ...map, landmarks: [gate] });
  const routes = () => war.routes(a, from, store).routes;
  assert.equal(routes()[0].blocked.id, 'l-gate');
  assert.ok(routes().some(route => !route.blocked));
  db.warV3.sites['l-gate'].owner = 'c-alpha';
  assert.equal(routes()[0].blocked, null);
});

test('服务器提供绕行路线，封锁路线发兵不会扣部队', () => {
  const { war, db, a, run, ok } = setup();
  const camp = db.warV3.sites[from];
  camp.reserve = { ...zero(), spear: 25 };
  const { routes } = war.routes(a, from, store);
  assert.equal(routes[0].blocked.name, '中路城池');
  const alternate = routes.find((route) => !route.blocked);
  assert.ok(alternate);
  assert.ok(alternate.distance > routes[0].distance);
  assert.match(run(a, 'march', { from, site: store, troops: { spear: 25 }, route: '0' }).error, /封锁/);
  assert.equal(camp.reserve.spear, 25);
  const army = ok(a, 'march', { from, site: store, troops: { spear: 25 }, route: alternate.id }).armies[0];
  assert.ok(army.path.some((point) => point[1] === 2));
  assert.equal(army.at - army.departed, alternate.time);
});

test('同会个人战金独立，可继续排队募兵，赛季奖励只给商会一次', () => {
  const { war, db, a, b, alpha, run, ok, advance } = setup();
  assert.equal(war.state(b).me.side.personalGold, 0);
  assert.match(run(b, 'build', { pid: pid(2, 2) }).error, /战金/);
  ok(b, 'gold', { amount: 2000 });
  ok(b, 'build', { pid: pid(2, 2) });
  const donated = ok(a, 'grain', { crop: 'chrys', amount: 20 });
  assert.ok(donated.me.side.grain > 0);
  const first = ok(a, 'recruit', { site: from, troops: { spear: 8 } }).sites.find((site) => site.id === from);
  const second = ok(a, 'recruit', { site: from, troops: { spear: 2 } }).sites.find((site) => site.id === from);
  assert.equal(second.queued, 10);
  assert.equal(second.training.at, first.training.at);
  assert.equal(second.trainingEnds - first.training.at, 18_000);
  advance(first.training.at);
  assert.equal(db.warV3.sites[from].reserve.spear, 8);
  advance(second.trainingEnds);
  assert.equal(db.warV3.sites[from].reserve.spear, 10);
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
  camp.reserve = { spear: 25, cav: 0, arch: 25, siege: 0 };
  const granary = db.warV3.sites[store];
  Object.assign(granary, { owner: 'c-beta', controller: c.id, troops: zero(), wall: 0 });
  db.warV3.sides['c-beta'].grain = 1800;
  const stored = war.state(c).sites.find((site) => site.id === store).grainStored;
  const supplies = war.state(a).me.side.grain;
  const route = war.routes(a, from, store).routes.find((choice) => !choice.blocked);
  const army = ok(a, 'march', { from, site: store, troops: camp.reserve, route: route.id }).armies[0];
  advance(army.at);
  const won = ok(a, 'fight', { army: army.id, rows: defRows() });
  assert.equal(won.reports[0].win, 'a');
  assert.equal(war.state(c).me.side.grain, 1800 - stored);
  assert.equal(won.me.side.grain, supplies - army.grainSpent + stored);
  const stationed = ok(a, 'station', { army: army.id });
  assert.equal(total(granary.reserve), 24);
  const remaining = stationed.armies.find((order) => order.id === army.id);
  assert.equal(remaining.status, 'reserve');
  assert.equal(total(remaining.troops), 26);
  const back = war.routes(a, remaining.id, from).routes.find((choice) => !choice.blocked);
  const order = ok(a, 'transfer', { army: remaining.id, site: from, troops: remaining.troops, route: back.id }).armies[0];
  assert.ok(order.path.some(([, y]) => y === 2));
  const home = advance(order.at).sites.find((site) => site.id === from);
  assert.equal(total(home.reserve), 26);
});

test('同会易手延续已占时长，原管辖者离会后由在任会长接管', () => {
  const { war, db, a, b, alpha, ok, advance } = setup();
  const to = 'p-' + pid(2, 2);
  ok(b, 'gold', { amount: 500 });
  ok(b, 'build', { pid: pid(2, 2) });
  const camp = db.warV3.sites[to];
  camp.wall = 0;
  db.warV3.sites[from].reserve = { ...zero(), spear: 10 };
  const since = camp.since;
  const route = war.routes(a, from, to).routes.find((item) => !item.blocked);
  const army = ok(a, 'march', { from, site: to, troops: { spear: 10 }, route: route.id }).armies[0];
  advance(army.at);
  assert.equal(ok(a, 'fight', { army: army.id, rows: defRows() }).reports[0].win, 'a');
  assert.equal(camp.since, since);
  assert.equal(db.warV3.sides['c-alpha'].merit.a, undefined);
  camp.controller = b.id;
  alpha.members = [a.id];
  assert.equal(war.state(a).sites.find((site) => site.id === to).canManage, true);
});

test('多处调兵同时运行，容量按在途预留，出征仍可并行', () => {
  const { war, db, a, run, ok, advance } = setup();
  const second = 'p-' + pid(2, 2);
  const market = 'p-' + pid(25, 2);
  ok(a, 'build', { pid: pid(2, 2) });
  db.warV3.sites[from].reserve = { ...zero(), spear: 30 };
  db.warV3.sites[second].reserve = { ...zero(), spear: 30 };
  Object.assign(db.warV3.sites[store], { owner: 'c-alpha', controller: a.id, troops: { ...zero(), spear: 4 } });
  Object.assign(db.warV3.sites[market], { owner: 'c-alpha', controller: a.id, troops: zero() });
  const path = war.routes(a, from, 'l-gate').routes.find((item) => !item.blocked);
  ok(a, 'march', { from, site: 'l-gate', troops: { spear: 5 }, route: path.id });
  const transfer = (source, to, count) => {
    const route = war.routes(a, source, to).routes.find((item) => !item.blocked);
    return [a, 'transfer', { from: source, site: to, troops: { spear: count }, route: route.id }];
  };
  ok(...transfer(from, store, 9));
  ok(...transfer(second, store, 10));
  assert.match(run(...transfer(second, store, 2)).error, /兵位不足/);
  const orders = ok(...transfer(from, market, 3));
  assert.equal(orders.armies.filter((army) => army.status === 'transferring').length, 3);
  assert.equal(orders.sites.find((site) => site.id === store).space.inbound, 19);
  assert.equal(orders.sites.find((site) => site.id === from).space.deployed, 5);
  advance(Math.max(...orders.armies.map((army) => army.at)));
  assert.equal(db.warV3.sites[store].troops.spear, 4);
  assert.equal(db.warV3.sites[store].reserve.spear, 19);
  assert.equal(db.warV3.sites[market].reserve.spear, 3);
});

test('集结一次核对各处部队、路线和汇总兵位，失败不扣兵，重试只发一次', () => {
  const { war, db, a, run, ok, advance } = setup();
  const second = 'p-' + pid(2, 2);
  ok(a, 'build', { pid: pid(2, 2) });
  db.warV3.sites[from].reserve = { ...zero(), spear: 30 };
  db.warV3.sites[second].reserve = { ...zero(), arch: 30 };
  Object.assign(db.warV3.sites[store], { owner: 'c-alpha', controller: a.id, troops: { ...zero(), spear: 4 } });
  const sources = [from, second].map((id, i) => ({
    from: id,
    troops: i ? { arch: 10 } : { spear: 9 },
    route: war.routes(a, id, store).routes.find((route) => !route.blocked).id
  }));
  const getSnapshot = () => ({
    grain: db.warV3.sides['c-alpha'].grain,
    first: db.warV3.sites[from].reserve.spear,
    second: db.warV3.sites[second].reserve.arch,
    orders: Object.keys(db.warV3.armies).length
  });
  const before = getSnapshot();
  assert.match(run(a, 'rally', { site: store, sources: [sources[0], sources[0]] }).error, /重复/);
  assert.match(run(a, 'rally', { site: store, sources: [sources[0], { ...sources[1], route: 'closed' }] }).error, /路线/);
  assert.match(run(a, 'rally', { site: store, sources: [sources[0], { ...sources[1], troops: { arch: 12 } }] }).error, /兵位/);
  assert.deepEqual(getSnapshot(), before);

  const command = { site: store, sources, requestId: 'rallybatch01' };
  const sent = ok(a, 'rally', command);
  assert.equal(sent.armies.length, 2);
  assert.equal(new Set(sent.armies.map((army) => army.rally)).size, 1);
  assert.ok(sent.armies.every((army) => army.rally && army.status === 'transferring'));
  assert.equal(sent.sites.find((site) => site.id === store).space.inbound, 19);
  const after = getSnapshot();
  assert.equal(after.first, 21);
  assert.equal(after.second, 20);
  assert.equal(before.grain - after.grain, sent.armies.reduce((sum, army) => sum + army.grainSpent, 0));
  ok(a, 'rally', command);
  assert.deepEqual(getSnapshot(), after);
  advance(Math.max(...sent.armies.map((army) => army.at)));
  assert.deepEqual(db.warV3.sites[store].reserve, { ...zero(), spear: 9, arch: 10 });
  const attack = war.routes(a, store, 'l-gate').routes.find((route) => !route.blocked);
  const finished = ok(a, 'march', { site: 'l-gate', from: store, troops: { spear: 5, arch: 5 }, route: attack.id });
  assert.ok(finished.armies.some((army) => army.from === store && army.status === 'marching'));
});

test('同一玩家可并行出征，先夺取目标后友军可以进驻', () => {
  const { war, db, a, run, ok, advance } = setup();
  const second = 'p-' + pid(2, 2);
  const market = 'p-' + pid(25, 2);
  ok(a, 'build', { pid: pid(2, 2) });
  db.warV3.sites[from].reserve = { ...zero(), spear: 30 };
  db.warV3.sites[second].reserve = { ...zero(), spear: 30 };
  Object.assign(db.warV3.sites[store], { troops: zero(), wall: 0 });
  function march(source, to, count) {
    const route = war.routes(a, source, to).routes.find((item) => !item.blocked);
    return ok(a, 'march', { from: source, site: to, troops: { spear: count }, route: route.id }).armies.at(-1);
  }
  const first = march(from, store, 12);
  const relief = march(from, store, 8);
  const east = march(second, market, 10);
  assert.equal(war.state(a).sites.find((site) => site.id === from).space.deployed, 20);
  assert.equal(db.warV3.sites[from].reserve.spear, 10);
  assert.match(run(a, 'march', { from, site: market, troops: { spear: 11 } }).error, /可调兵力不足/);
  assert.equal(db.warV3.sites[from].reserve.spear, 10);
  advance(Math.max(first.at, relief.at, east.at));
  assert.equal(db.warV3.armies[east.id].status, 'ready');
  const result = ok(a, 'fight', { army: first.id, rows: defRows() });
  assert.equal(result.reports[0].win, 'a');
  assert.match(run(a, 'fight', { army: relief.id, rows: defRows() }).error, /已易主/);
  ok(a, 'station', { army: relief.id });
  assert.equal(db.warV3.sites[store].reserve.spear, 8);
  assert.equal(db.warV3.armies[east.id].status, 'ready');
});

test('旧存档超编保留在原址，仅由玩家调度，已有守军不参与调兵', () => {
  const { war, db, a, ok, advance } = setup();
  const second = 'p-' + pid(2, 2);
  ok(a, 'build', { pid: pid(2, 2) });
  db.warV3.sites[from].troops.spear = 100;
  db.warV3.sites[second].troops.spear = 64;
  Object.assign(db.warV3.sites[store], { owner: 'c-alpha', controller: a.id, troops: zero() });
  const state = war.state(a);
  const source = state.sites.find((site) => site.id === from);
  assert.equal(source.space.over, 25);
  assert.equal(source.guards.spear, 75);
  assert.equal(source.reserve.spear, 25);
  assert.equal(state.armies.length, 0);
  assert.equal(db.warV3.sites[from].troops.spear, 75);
  assert.equal(war.state(a).sites.find((site) => site.id === from).reserve.spear, 25);
  const transfer = (site, size) => {
    const route = war.routes(a, from, site).routes.find((choice) => !choice.blocked);
    return ok(a, 'transfer', { from, site, troops: { spear: size }, route: route.id });
  };
  transfer(second, 11);
  const orders = transfer(store, 14).armies;
  const settled = advance(Math.max(...orders.map((army) => army.at)));
  assert.equal(settled.armies.length, 0);
  assert.equal(db.warV3.sites[second].troops.spear, 64);
  assert.equal(db.warV3.sites[second].reserve.spear, 11);
  assert.equal(db.warV3.sites[store].reserve.spear, 14);
});

test('抵达待战与胜后待驻各两小时，超时自动撤回或进驻', () => {
  const { war, db, a, ok, advance } = setup();
  const hold = 2 * 3600_000;
  const camp = db.warV3.sites[from];
  const target = db.warV3.sites[store];
  Object.assign(target, { troops: zero(), wall: 0 });
  camp.reserve = { ...zero(), spear: 32 };
  const route = war.routes(a, from, store).routes.find((choice) => !choice.blocked);
  const march = () => ok(a, 'march', { from, site: store, troops: { spear: 32 }, route: route.id }).armies.at(-1);
  const first = march();
  advance(first.at);
  assert.equal(db.warV3.armies[first.id].at, first.at + hold);
  advance(first.at + hold - 1);
  assert.equal(db.warV3.armies[first.id].status, 'ready');
  advance(first.at + hold);
  assert.equal(db.warV3.armies[first.id].status, 'returning');
  advance(db.warV3.armies[first.id].at);
  assert.equal(target.owner, null);
  assert.equal(camp.reserve.spear, 32);

  const second = march();
  advance(second.at);
  ok(a, 'fight', { army: second.id, rows: defRows() });
  assert.equal(db.warV3.armies[second.id].at, second.at + hold);
  advance(second.at + hold - 1);
  assert.equal(total(target.troops), 0);
  advance(second.at + hold);
  assert.equal(total(target.reserve), 24);
  assert.equal(db.warV3.armies[second.id].status, 'reserve');
  assert.equal(db.warV3.armies[second.id].troops.spear, 8);
});

test('调兵途中易主则撤回，兵位已满时保留待安置部队', () => {
  const { war, db, a, ok, advance } = setup();
  const to = 'p-' + pid(2, 2);
  ok(a, 'build', { pid: pid(2, 2) });
  const home = db.warV3.sites[from], enemy = db.warV3.sites[to];
  home.troops.spear = 70;
  home.reserve = { ...zero(), spear: 5 };
  const initial = war.routes(a, from, to).routes.find((item) => !item.blocked);
  const transfer = ok(a, 'transfer', { from, site: to, troops: { spear: 5 }, route: initial.id }).armies[0];
  const training = ok(a, 'recruit', { site: from, troops: { spear: 5 } }).sites.find((site) => site.id === from);
  Object.assign(enemy, { owner: 'c-beta', controller: 'c' });
  const parked = advance(transfer.at).armies.find((army) => army.id === transfer.id);
  assert.equal(parked.status, 'reserve');
  assert.ok(JSON.parse(JSON.stringify(parked)).at > training.trainingEnds);
  assert.equal(enemy.troops.spear, 0);
  assert.equal(parked.troops.spear, 5);
  advance(training.trainingEnds);
  assert.equal(home.reserve.spear, 5);
  home.troops.spear -= 5;
  assert.equal(war.state(a).sites.find((site) => site.id === from).space.free, 5);
  assert.equal(advance(training.trainingEnds + 300_000).armies.find((army) => army.id === transfer.id).status, 'reserve');
  const route = war.routes(a, parked.id, from).routes.find((item) => !item.blocked);
  const order = ok(a, 'transfer', { army: parked.id, site: from, troops: parked.troops, route: route.id }).armies[0];
  advance(order.at);
  assert.equal(home.reserve.spear, 10);
});

test('旧地图缺少起讫据点时用保存的道路坐标重新安置部队', () => {
  const { war, db, a, ok, advance } = setup();
  const to = 'p-' + pid(2, 2);
  ok(a, 'build', { pid: pid(2, 2) });
  db.warV3.sites[from].reserve = { ...zero(), spear: 7 };
  Object.assign(db.warV3.sites[store], { owner: 'c-alpha', controller: a.id, troops: zero() });
  const route = war.routes(a, from, to).routes.find((choice) => !choice.blocked);
  const order = ok(a, 'transfer', { from, site: to, troops: { spear: 7 }, route: route.id }).armies[0];
  delete db.warV3.sites[from];
  delete db.warV3.sites[to];
  const waiting = advance(order.at).armies.find((army) => army.id === order.id);
  assert.equal(waiting.status, 'reserve');
  const recovery = war.routes(a, waiting.id, store).routes.find((item) => !item.blocked);
  const redirected = ok(a, 'transfer', { army: waiting.id, site: store, troops: waiting.troops, route: recovery.id }).armies[0];
  assert.equal(redirected.status, 'transferring');
  assert.equal(redirected.to, store);
  assert.ok(redirected.path.some(([, y]) => y === 2));
  advance(redirected.at);
  assert.equal(total(db.warV3.sites[store].reserve), 7);
});

test('短程沿用原耗时，远程按最慢兵种计速并只扣一次军粮', () => {
  const w = 120, home = 1, near = 31, far = 91;
  const newMap = { w, h: 2, roads: [{ pts: [[1.1, 0.1], [100.1, 0.1]] }],
    playerPlots: [{ pid: home, area: 3 }], presetPlots: [
      { pid: near, name: '近城', shop: 'camp' }, { pid: far, name: '远城', shop: 'camp' }
    ], landmarks: [], npcPlots: [] };
  const a = { id: 'a', claimed: true, chamber: 'alpha', gold: 10_000, bag: { corn: 20 } };
  const db = { chambers: [{ id: 'alpha', name: '丹江', leader: a.id, members: [a.id] }] };
  let now = Date.UTC(2026, 10, 23, 0, 0);
  const war = createWar({ getDb: () => db, save() {}, book() {}, map: newMap,
    crops: { corn: { name: '玉米', food: 30 } }, clock: () => now, makeSeed: () => 17 });
  const send = (action, opts) => {
    const res = war.command(a, { season: war.state(a).start, action, ...opts });
    assert.equal(res.error, undefined, res.error);
    return res;
  };
  send('join'); send('gold', { amount: 3000 }); send('build', { pid: home }); send('grain', { crop: 'corn', amount: 20 });
  db.warV3.sites['p-' + home].reserve = { ...zero(), cav: 24, siege: 8 };
  const shortRoute = war.routes(a, 'p-' + home, 'p-' + near).routes[0];
  assert.equal(shortRoute.time, Math.round(12_000 + 1400 * shortRoute.distance));
  const route = war.routes(a, 'p-' + home, 'p-' + far).routes[0];
  assert.ok(route.extraTime > 0);
  const before = war.state(a).me.side.grain;
  const options = { from: 'p-' + home, site: 'p-' + far, route: route.id, troops: { cav: 10 }, requestId: 'aabbccddeeff' };
  const first = send('march', options);
  const army = first.armies[0];
  assert.equal(army.at - now, route.baseTime + Math.round(route.extraTime / 1.4));
  assert.equal(route.grainPerSoldier[0], route.grainPerSoldier[1]);
  assert.equal(army.grainSpent, Math.ceil(route.grainPerSoldier[0] * 10));
  assert.equal(first.me.side.grain, before - army.grainSpent);
  assert.equal(send('march', options).me.side.grain, first.me.side.grain);
  now = army.at;
  send('withdraw', { army: army.id });
  const slower = send('march', { ...options, requestId: 'eeff11223344', troops: { cav: 5, siege: 1 } });
  assert.ok(slower.armies.some((order) => order.status === 'marching' && order.at - now === route.baseTime + Math.round(route.extraTime / 0.7)));
});
