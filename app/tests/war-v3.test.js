'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const createWar = require('../war-v3');
const town = require('../world');
const { battle, defRows, groupSlots, gridRows, GRID, SQUAD_SIZE, total, zero } = require('../war-v3-battle');

const HOUR = 3600000;
const START = Date.UTC(2026, 10, 22, 16);
const map = {
  w: 30, playerPlots: [{ pid: 33 }, { pid: 35 }, { pid: 20 }],
  npcPlots: [{ pid: 20 }], presetPlots: [{ pid: 4, name: '粮庄', shop: 'village', faction: 'chushui' },
    { pid: 36, name: '西岭冶坊', shop: 'workshop', faction: 'chushui' }],
  landmarks: [{ id: 'town', name: '白浪主城', kind: 'capital', x: 7, y: 5, faction: 'qinchuan' }]
};

function game() {
  let now = START + 1000;
  const a = { id: 'a', claimed: true, chamber: 'alpha', gold: 6000, bag: { corn: 150 }, privatePlots: ['farm'] };
  const b = { id: 'b', claimed: true, chamber: 'beta', gold: 6000, bag: { corn: 150 } };
  const db = { chambers: [{ id: 'alpha', name: '丹江', leader: 'a', members: ['a'] },
    { id: 'beta', name: '白浪', leader: 'b', members: ['b'] }] };
  const ledger = [];
  const war = createWar({ getDb: () => db, save() {}, book: (...line) => ledger.push(line),
    crops: { corn: { name: '玉米', food: 25 }, radish: { name: '白萝卜', sell: 12, food: 30 } },
    demo: true, map, clock: () => now, makeSeed: () => 42 });
  const run = (me, action, fields) => war.command(me, { season: war.state(me).start, action, ...fields });
  const ok = (...args) => {
    const result = run(...args);
    assert.equal(result.error, undefined, result.error);
    return result;
  };
  const wait = (delta) => { now += delta; return war.state(a); };
  const boot = (user, pid) => {
    ok(user, 'join');
    ok(user, 'gold', { amount: 4500 });
    ok(user, 'build', { pid });
    ok(user, 'grain', { crop: 'corn', amount: 50 });
  };
  return { war, db, a, b, run, ok, wait, boot, ledger };
}

test('报名没有免费营地，金币与粮草扣除实数，非法重建和募兵不扣资源', () => {
  const { war, a, b, db, run, ok, wait, ledger } = game();
  assert.equal(run(null, 'join').status, 401);
  assert.equal(run({ ...a, id: 'non-member' }, 'join').status, 400);
  assert.equal(ok(a, 'join').me.side.gold, 0);
  assert.ok(war.state(a).sites.every((site) => !site.owner));
  assert.equal(run(a, 'build', { pid: 33 }).status, 400);
  assert.equal(run(a, 'gold', { amount: 6001 }).status, 400);
  assert.equal(ok(a, 'gold', { amount: 3000 }).me.side.gold, 3000);
  assert.equal(a.gold, 3000);
  assert.deepEqual(ledger[0].slice(1), ['out', 'warV3', 3000, '商会战争捐献']);
  assert.equal(run(a, 'build', { pid: 20 }).status, 400);
  const camp = ok(a, 'build', { pid: 33 }).sites.find((s) => s.id === 'p-33');
  assert.equal(total(camp.troops), 0);
  assert.equal(war.state(a).me.side.gold, 2780);
  assert.equal(run(a, 'build', { pid: 33 }).status, 400);
  assert.equal(run(a, 'grain', { crop: 'corn', amount: 65 }).status, 400);
  assert.equal(ok(a, 'grain', { crop: 'corn', amount: 40 }).me.side.grain, 1000);
  assert.equal(a.bag.corn, 110);
  assert.equal(run(b, 'recruit', { site: 'p-33', troops: { spear: 5 } }).status, 400);
  assert.equal(run(a, 'recruit', { site: 'p-33', troops: { spear: '50' } }).status, 400);
  assert.equal(run(a, 'recruit', { site: 'p-33', troops: { spear: 76 } }).status, 400);
  assert.equal(db.warV3.sites['p-33'].training, null);
  const after = ok(a, 'recruit', { site: 'p-33', troops: { spear: 50, arch: 20, siege: 5 } });
  assert.equal(after.me.side.gold, 390);
  assert.equal(after.me.side.grain, 600);
  assert.equal(run(a, 'recruit', { site: 'p-33', troops: { spear: 1 } }).status, 400);
  assert.equal(total(db.warV3.sites['p-33'].troops), 0);
  wait(3000);
  assert.equal(total(db.warV3.sites['p-33'].troops), 0);
  assert.equal(total(db.warV3.sites['p-33'].reserve), 75);
  assert.match(run(a, 'defend', { site: 'p-33', slots: [
    { kind: 'spear', count: 50, row: 0, col: 0 },
    { kind: 'arch', count: 20, row: 2, col: 0 },
    { kind: 'siege', count: 5, row: 1, col: 0 }
  ] }).error, /阵位/);
  assert.equal(run(a, 'recruit', { site: 'p-33', troops: { spear: 1 } }).status, 400);
});

test('守军只有管辖者可重新分配，过期表单和直接调守军均被拒绝', () => {
  const { a, b, db, war, run, ok, boot, wait } = game();
  boot(a, 33);
  boot(b, 35);
  const site = 'p-33';
  const camp = db.warV3.sites[site];
  camp.troops.spear = 8;
  const request = { from: site, site: 'p-4', troops: { spear: 3 } };
  assert.match(run(a, 'march', request).error, /可调兵力不足/);
  const assign = { site, previous: { spear: 8 }, troops: { spear: 5 }, requestId: 'garrison123' };
  assert.equal(run(b, 'garrison', assign).status, 400);
  assert.equal(run(a, 'garrison', { ...assign, troops: { spear: 9 } }).status, 400);
  ok(a, 'garrison', assign);
  ok(a, 'garrison', assign);
  assert.equal(run(a, 'garrison', { ...assign, requestId: 'garrison124' }).status, 400);
  assert.deepEqual([camp.troops.spear, camp.reserve.spear], [5, 3]);
  const order = ok(a, 'march', request).armies[0];
  assert.equal(camp.troops.spear, 5);
  wait(4500);
  ok(a, 'withdraw', { army: order.id });
  wait(4500);
  const home = war.state(a).sites.find((item) => item.id === site);
  assert.deepEqual([home.guards.spear, home.reserve.spear], [5, 3]);
});

test('仓库作物可批量兑换，保留零头库容且重试只扣一次', () => {
  const { a, db, run, ok, boot } = game();
  boot(a, 33);
  const side = db.warV3.sides['c-alpha'];
  side.grain = 13;
  const before = a.bag.corn;
  const batch = { crop: 'corn', amount: 63, requestId: 'batchgrain01' };
  assert.equal(ok(a, 'grain', batch).me.side.grain, 1588);
  assert.equal(ok(a, 'grain', batch).me.side.grain, 1588);
  assert.equal(a.bag.corn, before - 63);
  assert.match(run(a, 'grain', { crop: 'corn', amount: 1 }).error, /库容/);
  assert.equal(a.bag.corn, before - 63);
  assert.equal(side.grain, 1588);
  side.grain = 0;
  a.bag.radish = 14;
  a.bagRot = { radish: 0.4 };
  assert.match(run(a, 'grain', { crop: 'radish', amount: 15 }).error, /库存/);
  assert.equal(ok(a, 'grain', { crop: 'radish', amount: 14 }).me.side.grain, 238);
  assert.equal(Object.hasOwn(a.bag, 'radish'), false);
  assert.equal(Object.hasOwn(a.bagRot, 'radish'), false);
});

test('一键修满城墙，旧经济建筑的工事退出修缮', () => {
  const { a, b, db, war, run, ok, boot } = game();
  boot(a, 33);
  boot(b, 35);
  const city = db.warV3.sites['l-town'];
  const farm = db.warV3.sites['p-4'];
  Object.assign(city, { owner: 'c-alpha', wall: 75 });
  Object.assign(farm, { owner: 'c-alpha', wall: 11 });
  const before = war.state(a);
  assert.deepEqual(before.sites.find((site) => site.id === city.id).repair, { points: 165, gold: 220 });
  assert.equal(before.sites.find((site) => site.id === farm.id).repair, undefined);
  const order = { site: city.id, requestId: 'fullrepair01' };
  assert.equal(run(b, 'repair', order).status, 400);
  assert.equal(ok(a, 'repair', order).me.side.personalGold, before.me.side.personalGold - 220);
  assert.equal(ok(a, 'repair', order).me.side.personalGold, before.me.side.personalGold - 220);
  assert.equal(city.wall, 240);
  assert.match(run(a, 'repair', { site: city.id }).error, /完好/);
  assert.match(run(a, 'repair', { site: farm.id }).error, /没有可修缮/);
  assert.equal(farm.wall, 0);
});

test('维修按实际恢复扣战金，满库产粮先抵军粮消耗，断粮全会只取整一次', () => {
  const { a, db, war, ok, boot, wait } = game();
  boot(a, 33);
  const camp = db.warV3.sites['p-33'];
  const site = () => war.state(a).sites.find((item) => item.id === camp.id);
  camp.wall = 49;
  assert.deepEqual(site().repair, { points: 1, gold: 2 });
  const gold = war.state(a).me.side.personalGold;
  const command = { site: camp.id, requestId: 'repair123456' };
  assert.equal(ok(a, 'repair', command).me.side.personalGold, gold - 2);
  assert.equal(ok(a, 'repair', command).me.side.personalGold, gold - 2);
  assert.equal(camp.wall, 50);

  const side = db.warV3.sides['c-alpha'];
  const farm = db.warV3.sites['p-4'];
  Object.assign(farm, { owner: side.id, troops: zero() });
  camp.troops = { ...zero(), spear: 12, arch: 12 };
  camp.reserve = { ...zero(), cav: 12 };
  const column = db.warV3.armies.waiting = { id: 'waiting', uid: a.id, side: side.id,
    status: 'reserve', at: null, troops: { ...zero(), siege: 12 } };
  const me = war.state(a).me.side;
  assert.equal(me.grainIncome, 48);
  assert.equal(me.grainUpkeep, 4);
  side.grain = me.storage;
  assert.equal(wait(HOUR).me.side.grain, me.storage);
  farm.owner = null;
  side.grain = 3;
  assert.equal(wait(HOUR).me.side.hungry, true);
  assert.equal(side.grain, 0);
  assert.equal(total(camp.troops) + total(camp.reserve) + total(column.troops), 47);
  wait(0);
  assert.equal(total(camp.troops) + total(camp.reserve) + total(column.troops), 47);
});

test('NPC 满员部署及安全迁移，AI 建设、规则补员、重复运行和占地冲突均受服务端限制', async () => {
  let now = START + 1000;
  const db = {};
  const fixture = { ...map, playerPlots: [{ pid: 33, district: 'hexi' }, { pid: 35, district: 'hexi' }] };
  const create = () => createWar({ getDb: () => db, save() {}, book() {}, crops: {}, map: fixture, clock: () => now });
  const war = create();
  const state = war.state(null);
  for (const site of [...state.sites, ...state.locations]) assert.equal(total(site.troops), state.rules.types[site.type].cap);
  const old = db.warV3;
  delete old.npcCapacityRules;
  old.sites['l-town'].troops = { spear: 15, cav: 6, arch: 9, siege: 0 };
  old.sites['p-4'].troops = { spear: 2, cav: 0, arch: 1, siege: 0 };
  old.sites['p-4'].wall--;
  create().state(null);
  assert.equal(total(old.sites['l-town'].troops), state.rules.types.city.cap);
  assert.equal(total(old.sites['p-4'].troops), 3);

  await war.developNpc(async (choices) => {
    const pick = choices.qinchuan.findIndex((action) => action.type === 'granary');
    assert.ok(pick >= 0);
    return { qinchuan: pick };
  });
  assert.equal(war.state(null).npcDevelopment.aiPicks, 1);
  const built = Object.values(old.sites).filter((site) => site.built);
  assert.equal(built.length, 1);
  assert.equal(built[0].type, 'granary');
  assert.equal(built[0].npc, 'qinchuan');
  assert.equal(await create().developNpc(() => assert.fail('同一周期不应重新推理')), false);

  now += 2 * HOUR;
  old.sites['l-town'].troops.spear -= 3;
  await war.developNpc(() => { throw new Error('AI timeout'); });
  assert.equal(war.state(null).npcDevelopment.aiPicks, 0);
  assert.equal(total(old.sites['l-town'].training.troops), 3);
  now = old.sites['l-town'].training.at;
  assert.equal(total(war.state(null).sites.find((site) => site.id === 'l-town').troops), state.rules.types.city.cap);

  now += 12 * HOUR;
  await war.developNpc(async (choices) => {
    const pick = choices.qinchuan.findIndex((action) => action.action === '建造');
    assert.ok(pick >= 0);
    const occupied = [33, 35].find((pid) => !old.sites['p-' + pid]);
    old.sites['p-' + occupied] = { ...built[0], id: 'p-' + occupied, pid: occupied, owner: 'c-player', npc: null };
    return { qinchuan: pick };
  });
  assert.equal(war.state(null).npcDevelopment.aiPicks, 0);
  assert.equal(Object.values(old.sites).filter((site) => site.built && site.npc === 'qinchuan').length, 1);
  assert.equal(Object.values(old.sites).filter((site) => site.owner === 'c-player').length, 1);
});

test('攻占 NPC 城池后守军归零，幸存者手动驻守，城池可再募兵并向营地调兵', () => {
  const { a, b, war, db, run, ok, wait, boot } = game();
  boot(a, 33);
  const town = db.warV3.sites['l-town'];
  assert.equal(total(town.troops), war.state(a).rules.types.city.cap);
  town.troops = { spear: 15, cav: 6, arch: 9, siege: 0 };
  const troops = { spear: 40, arch: 25, siege: 10 };
  ok(a, 'recruit', { site: 'p-33', troops });
  wait(3000);
  const order = ok(a, 'march', { from: 'p-33', site: 'l-town', troops }).armies[0];
  assert.equal(total(db.warV3.sites['p-33'].troops), 0);
  assert.equal(order.seed, undefined);
  assert.equal(order.uid, undefined);
  assert.equal(run(a, 'fight', { army: order.id, rows: defRows() }).status, 400);
  wait(4500);
  assert.equal(run(b, 'fight', { army: order.id, rows: defRows() }).status, 400);
  const after = ok(a, 'fight', { army: order.id, rows: defRows() });
  const report = after.reports[0];
  assert.equal(report.win, 'a');
  assert.equal(report.seed, 42);
  assert.deepEqual(report.rounds, battle(report.inputs.a, report.inputs.d, report.seed).rounds);
  assert.equal(db.warV3.sites['l-town'].owner, 'c-alpha');
  assert.equal(db.warV3.sites['l-town'].npc, null);
  assert.equal(total(db.warV3.sites['l-town'].troops), 0);
  assert.equal(run(a, 'fight', { army: order.id, rows: defRows() }).status, 400);
  ok(a, 'station', { army: order.id });
  assert.equal(total(db.warV3.sites['l-town'].reserve), total(report.left.a));
  assert.equal(total(db.warV3.sites['l-town'].troops), 0);
  ok(a, 'recruit', { site: 'l-town', troops: { spear: 5 } });
  wait(3000);
  assert.equal(total(db.warV3.sites['l-town'].reserve), total(report.left.a) + 5);
  ok(a, 'transfer', { from: 'l-town', site: 'p-33', troops: { spear: 3 } });
  wait(4500);
  assert.equal(db.warV3.sites['p-33'].reserve.spear, 3);
  assert.equal(total(war.state(a).reports[0].left.a), total(report.left.a));
  const globalReport = war.state(null).reports[0];
  assert.equal(globalReport.id, report.id);
  assert.equal(globalReport.attackerName, '丹江');
  assert.equal(globalReport.defenderName, '秦川商会');
  assert.deepEqual(war.state(b).reports, [globalReport]);
  assert.equal(globalReport.rounds, undefined);
  assert.equal(globalReport.inputs, undefined);
  const detail = war.report(report.id).report;
  assert.deepEqual(detail.rounds, report.rounds);
  assert.equal(detail.outcome, report.outcome);
  assert.equal(detail.seed, undefined);
  assert.equal(war.report('missing').status, 404);
  assert.equal(war.state(null).sites.find((s) => s.id === 'l-town').rows, undefined);
});

test('敌对商会收到来袭，守备阵型参与结算，败军幸存者撤回', () => {
  const { war, a, b, db, ok, wait, boot } = game();
  boot(a, 33);
  boot(b, 35);
  ok(a, 'recruit', { site: 'p-33', troops: { spear: 4 } });
  ok(b, 'recruit', { site: 'p-35', troops: { spear: 24, arch: 15 } });
  wait(3000);
  ok(b, 'garrison', { site: 'p-35', previous: zero(), troops: { spear: 24, arch: 10 } });
  ok(b, 'defend', { site: 'p-35', rows: { ...defRows(), arch: 1 } });
  const order = ok(a, 'march', { site: 'p-35', from: 'p-33', troops: { spear: 4 } }).armies[0];
  assert.equal(war.state(b).armies[0].canOrder, false);
  wait(4500);
  const report = ok(a, 'fight', { army: order.id, rows: defRows() }).reports[0];
  assert.equal(report.win, 'd');
  assert.equal(report.inputs.d.rows.arch, 1);
  assert.equal(report.inputs.d.troops.arch, 10);
  assert.equal(db.warV3.sites['p-35'].reserve.arch, 5);
  assert.equal(db.warV3.sites['p-35'].owner, 'c-beta');
  assert.equal(war.state(b).reports[0].id, report.id);
  wait(4500);
  assert.equal(db.warV3.sites['p-33'].reserve.spear, report.left.a.spear);
});

test('重复捐款在服务重启后仍只扣一次，公款和个人账本保持一致', () => {
  const { war, a, db, ok, ledger } = game();
  ok(a, 'join');
  const request = { season: START, action: 'gold', amount: 150, requestId: 'goldreceipt150' };
  assert.equal(war.command(a, request).me.side.gold, 150);
  const restored = JSON.parse(JSON.stringify(db));
  const resident = structuredClone(a);
  const restarted = createWar({ getDb: () => restored, save() {}, book: (...line) => ledger.push(line),
    map, crops: {}, clock: () => START + 2000 });
  assert.equal(restarted.command(resident, request).me.side.gold, 150);
  assert.equal(resident.gold, 5850);
  assert.equal(ledger.length, 1);
});

test('三大战区布局包含分级建设用地，初始阵营据点名称、坐标与建设空地互不冲突', () => {
  const db = {};
  const state = createWar({ getDb: () => db, save() {}, book() {}, crops: {}, clock: () => START + 1000 }).state(null);
  assert.deepEqual(state.districts.map((area) => area.name), ['河西区', '古镇区', '河东区']);
  assert.equal(new Set(state.plots.map((plot) => plot.neighborhood)).size, 21);
  assert.equal(new Set(state.sites.map((site) => site.name)).size, state.sites.length);
  assert.ok(state.sites.every((site) => ['qinchuan', 'chushui', 'shangluo'].includes(site.npc) && !site.name.includes('屯田')));
  assert.ok([...state.sites, ...state.locations].every((site) => total(site.troops) === state.rules.types[site.type].cap));
  const generated = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/war-v3/war-base-map.js'), 'utf8'), generated);
  const baseMap = generated.window.WAR_BASE_MAP;
  assert.equal(baseMap.w, 150);
  assert.equal(baseMap.h, 146);
  assert.ok(baseMap.landmarks.filter((lm) => lm.faction).every((lm) => lm.faction !== 'neutral'));
  assert.ok(baseMap.presetPlots.length >= 93 && baseMap.npcPlots.length >= 246, '恢复沿街建筑密度');
  assert.equal(state.sites.length, baseMap.presetPlots.length + 6);
  assert.equal(state.plots.length, baseMap.playerPlots.length);
  const decorations = baseMap.npcPlots;
  assert.ok(decorations.every(({ pid }) => Object.hasOwn(baseMap.streetAxes, pid)));
  const usedPlots = state.sites.filter((site) => site.pid != null)
    .concat(Array.from(decorations), state.plots).map((record) => record.pid);
  assert.equal(new Set(usedPlots).size, usedPlots.length);
  const cellCounts = new Map();
  for (const pid of baseMap.part) if (pid >= 0) cellCounts.set(pid, (cellCounts.get(pid) || 0) + 1);
  assert.equal(cellCounts.size, usedPlots.length);
  const economy = town.buildParcels({ plots: town.blankPlots() });
  assert.ok(baseMap.roads.every(road => !Object.hasOwn(road, 'accessFor')));
  const roadSegments = baseMap.roads.flatMap(({ pts, kind }) =>
    pts.slice(1).map((b, i) => [pts[i], b, kind]));
  const verges = new Set(baseMap.streetVerges);
  const gates = baseMap.landmarks.flatMap(({ checkpoint }) => checkpoint ? [checkpoint] : []);
  const nearRoad = (x, y, maxDistance = () => 1.05) => roadSegments.some(([a, b, kind]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) < maxDistance(kind);
  });
  const sourceCells = new Map(), restored = new Set(), bounds = new Map();
  for (let i = 0; i < economy.length; i++) {
    const x = i % baseMap.w, y = Math.floor(i / baseMap.w);
    const available = economy[i] >= 0 && town.opened(x, y) && /^[.^]$/.test(baseMap.map[y][x]);
    if (economy[i] >= 0 && town.opened(x, y)) {
      if (!sourceCells.has(economy[i])) sourceCells.set(economy[i], []);
      sourceCells.get(economy[i]).push([x, y]);
    }
    const pid = baseMap.part[i];
    if (pid >= 0) {
      assert.ok(available, `Invalid parcel cell ${x},${y}`);
      assert.equal(economy[i], economy[pid], `Mixed original parcels at ${x},${y}`);
      restored.add(economy[i]);
      const box = bounds.get(pid) || [x, y, x + 1, y + 1];
      box[2] = Math.max(box[2], x + 1);
      box[3] = Math.max(box[3], y + 1);
      bounds.set(pid, box);
    }
    else if (available) assert.ok(verges.has(i) || nearRoad(x + 0.5, y + 0.5) ||
      gates.some(gate => Math.hypot(x + 0.5 - gate.x, y + 0.5 - gate.y) < 3.5), `Missing parcel cell ${x},${y}`);
  }
  for (const [pid, cells] of sourceCells) {
    if (restored.has(pid)) continue;
    for (const [x, y] of cells) {
      const inGate = gates.some(({ x: gx, y: gy, angle }) => {
        const dx = x + 0.5 - gx, dy = y + 0.5 - gy;
        return Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) < 3.05 &&
          Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) < 1.16;
      });
      assert.ok(verges.has(y * baseMap.w + x) || /[1-6]/.test(baseMap.map[y][x]) || inGate || nearRoad(x + 0.5, y + 0.5, () => 0.48),
        `Entire source parcel ${pid} omitted on dry ground at ${x},${y}`);
    }
  }
  assert.deepEqual(Object.keys(baseMap.parcelFrames), Object.keys(baseMap.streetAxes));
  const roadHalfWidths = { old: 0.275, main: 0.31, vmain: 0.24, lane: 0.15, track: 0.115 };
  for (const [pid, frame] of Object.entries(baseMap.parcelFrames)) {
    const [minX, minY, maxX, maxY] = bounds.get(Number(pid));
    assert.equal(frame.length, 4);
    const [a0, a1, a2] = frame;
    const frontageWidth = Math.hypot(a0[0] - a1[0], a0[1] - a1[1]);
    const frontageDepth = Math.hypot(a1[0] - a2[0], a1[1] - a2[1]);
    assert.ok(Math.min(frontageWidth, frontageDepth) >= 0.75998 && frontageWidth * frontageDepth >= 0.79997);
    for (const [x, y] of frame) {
      assert.ok(x >= minX && x <= maxX && y >= minY && y <= maxY, `Frontage left parcel ${pid}`);
      assert.ok(!nearRoad(x, y, kind => roadHalfWidths[kind] || 0.22),
        `Frontage touched the road at ${x},${y}`);
    }
    const [, , tx, ty] = baseMap.streetAxes[pid];
    const side = baseMap.fronts[pid], a = frame[side], b = frame[(side + 1) % 4], c = frame[(side + 2) % 4];
    const frontX = b[0] - a[0], frontY = b[1] - a[1];
    const edgeX = c[0] - b[0], edgeY = c[1] - b[1];
    assert.ok(Math.abs(frontX * ty - frontY * tx) < 1e-4, `Front edge of ${pid} does not follow the road`);
    assert.ok(Math.abs(frontX * edgeX + frontY * edgeY) < 1e-4 &&
      frontX * edgeY - frontY * edgeX > 0.08, `Parcel ${pid} is not a rectangle`);
  }
  for (const { pid, name } of baseMap.presetPlots.concat(baseMap.npcPlots)) {
    const frame = baseMap.parcelFrames[pid], front = baseMap.fronts[pid];
    assert.ok(frame, `Missing roadside footprint for ${name}`);
    const [a, b] = [frame[front], frame[(front + 1) % 4]];
    for (const t of [0.20, 0.50, 0.80]) {
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      assert.ok(nearRoad(x, y, kind => (roadHalfWidths[kind] || 0.22) + 0.42),
        `${name} is behind the street frontage at ${x},${y}`);
    }
  }
  for (const [name, minSide, minArea] of [['丹阳外堡', 0.80, 1.0], ['吴村太仓', 1.10, 2.0], ['古镇校军场', 0.88, 1.05]]) {
    const site = baseMap.presetPlots.find(plot => plot.name === name);
    assert.ok(site, name);
    const frame = baseMap.parcelFrames[site.pid];
    const [a, b, c] = frame;
    const width = Math.hypot(a[0] - b[0], a[1] - b[1]), depth = Math.hypot(b[0] - c[0], b[1] - c[1]);
    assert.ok(Math.min(width, depth) >= minSide && width * depth >= minArea, `${name} 需要更大的实用地面`);
  }
  for (const plot of state.plots) {
    assert.equal(cellCounts.get(plot.pid), plot.pw * plot.ph);
    assert.equal(plot.city, plot.area >= 9);
    for (let y = plot.y; y < plot.y + plot.ph; y++) for (let x = plot.x; x < plot.x + plot.pw; x++) {
      assert.equal(baseMap.part[y * baseMap.w + x], plot.pid);
      assert.match(baseMap.map[y][x], /^[.^]$/);
    }
  }
  for (const district of state.districts) {
    const plots = state.plots.filter((plot) => plot.district === district.id);
    assert.ok(state.sites.filter((site) => site.district === district.id).length >= 20);
    assert.ok(plots.some((plot) => plot.city && plot.area >= 6));
  }
  for (const uiFile of ['index.html', 'war-play.js', 'war-field.js', 'war-ui.js', 'war-data.js', 'war-scene.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../public/war-v3', uiFile), 'utf8');
    assert.equal(/['"]NPC['"]|·\s*NPC/.test(src), false, `禁止在界面文案出现 NPC (${uiFile})`);
  }
  const pins = state.sites.filter((site) => site.landmark).map(({ id, x, y }) => [id, x, y]);
  assert.deepEqual(pins, [
    ['l-bailang_city', 32, 16], ['l-jzg_city', 64, 28], ['l-danyang_city', 124, 122],
    ['l-sansheng_pass', 15, 8], ['l-hexi_pass', 46, 46], ['l-qiaotou_fort', 76, 85]
  ]);
  assert.ok(baseMap.landmarks.filter(lm => lm.kind === 'capital').every(lm => lm.w === 4 && lm.h === 4));
  for (const name of ['白浪老街商栈', '北街望楼', '吴村太仓']) assert.ok(state.sites.some(site => site.name === name));
});

test('更新 V3 地图时保留已攻占据点、当前驻军和个人经济资源', () => {
  const { war, a, db, boot, ok, wait } = game();
  boot(a, 33);
  ok(a, 'recruit', { site: 'p-33', troops: { spear: 20, arch: 15, siege: 4 } });
  wait(3000);
  const order = ok(a, 'march', { from: 'p-33', site: 'p-4', troops: { spear: 20, arch: 15, siege: 4 } }).armies[0];
  wait(4500);
  assert.equal(ok(a, 'fight', { army: order.id, rows: defRows() }).reports[0].win, 'a');
  ok(a, 'station', { army: order.id });
  const old = war.state(a).sites.find((site) => site.id === 'p-4');
  const privateAssets = structuredClone(a);
  const upgraded = { ...map, layout: 'districts-test', presetPlots: [
    { pid: 4, name: '村口粮仓', shop: 'granary', faction: 'chushui', district: 'guzhen' },
    { pid: 33, name: '村口哨塔', shop: 'watchtower', faction: 'chushui', district: 'guzhen' },
    ...map.presetPlots.slice(1), { pid: 38, name: '古镇哨塔', shop: 'watchtower', faction: 'chushui', district: 'guzhen' }
  ] };
  const state = createWar({ getDb: () => db, save() {}, book() {}, crops: {}, map: upgraded, clock: () => START + 10000 }).state(a);
  const depot = state.sites.find((site) => site.id === old.id);
  assert.equal(depot.name, '村口粮仓');
  assert.equal(depot.type, 'granary');
  assert.equal(depot.owner, old.owner);
  assert.deepEqual(depot.troops, old.troops);
  assert.equal(state.sites.find((site) => site.id === 'p-33').type, 'camp');
  assert.equal(total(state.sites.find((site) => site.id === 'p-38').troops), state.rules.types.outpost.cap);
  assert.deepEqual(a, privateAssets);
});

test('战场地块重新划分后，玩家营地和占领据点迁到新址并更新驻军引用', () => {
  const { war, a, db, boot, ok, wait } = game();
  boot(a, 33);
  ok(a, 'recruit', { site: 'p-33', troops: { spear: 20, arch: 15, siege: 4 } });
  wait(3000);
  const order = ok(a, 'march', { from: 'p-33', site: 'p-4', troops: { spear: 20, arch: 15, siege: 4 } }).armies[0];
  wait(4500);
  assert.equal(ok(a, 'fight', { army: order.id, rows: defRows() }).reports[0].win, 'a');
  const before = war.state(a), camp = before.sites.find(site => site.id === 'p-33'), farm = before.sites.find(site => site.id === 'p-4');
  const updated = {
    ...map,
    layout: 'districts-7', part: [], fronts: {},
    playerPlots: [{ pid: 37, area: 3 }],
    presetPlots: [{ ...map.presetPlots[0], pid: 5 }, ...map.presetPlots.slice(1)]
  };
  const state = createWar({ getDb: () => db, save() {}, book() {}, crops: {}, demo: true, map: updated, clock: () => before.now }).state(a);
  assert.equal(state.sites.find(site => site.id === 'p-37').owner, camp.owner);
  assert.deepEqual(state.sites.find(site => site.id === 'p-37').troops, camp.troops);
  assert.equal(state.sites.find(site => site.id === 'p-5').owner, farm.owner);
  assert.deepEqual(state.armies.map(army => [army.home, army.from, army.to, army.anchor]), [['p-37', 'p-37', 'p-5', [5, 0]]]);
  assert.equal(state.me.side.grain, before.me.side.grain);
  assert.equal(state.me.side.personalGold, before.me.side.personalGold);
});

test('本地试玩角色带初始营地，正常扣费和计时，重启后继续原存档', () => {
  let now = START + 1000;
  const player = {
    id: 'test-player', name: '试玩掌柜', claimed: true, chamber: 'fixture', gold: 9000, bag: { corn: 40 }
  };
  const db = {
    users: [player],
    chambers: [{ id: 'fixture', name: '荆关商会', leader: player.id, members: [player.id] }]
  };
  const pristine = structuredClone(db);
  const options = { getDb: () => db, save() {}, book() {}, crops: {}, clock: () => now };
  const normal = createWar({ ...options, getDb: () => pristine }).state(pristine.users[0]);
  assert.equal(normal.playtest, false);
  assert.equal(normal.me.side, null);
  assert.ok(normal.sites.every((site) => !site.built));

  const war = createWar({ ...options, demo: true, testUserId: player.id });
  const state = war.state(player);
  assert.equal(state.playtest, true);
  assert.equal(state.me.name, player.name);
  const { id: ownId, gold, grain } = state.me.side;
  assert.deepEqual([gold, grain], [4200, 720]);
  assert.equal(Object.hasOwn(state.me.side, 'ore'), false);
  const camp = state.sites.find((site) => site.owner === ownId);
  assert.equal(camp.district, 'guzhen');
  assert.equal(camp.type, 'camp');
  assert.deepEqual(camp.troops, { spear: 28, cav: 10, arch: 15, siege: 5 });
  assert.equal(total(camp.guards), 18);
  assert.equal(total(camp.reserve), 40);
  assert.deepEqual(state.armies, []);

  const training = war.command(player, { season: state.start, action: 'recruit', site: camp.id, troops: { spear: 1 } });
  assert.equal(training.error, undefined, training.error);
  assert.equal(training.me.side.gold, gold - state.rules.units.spear.cost);
  assert.equal(training.me.side.grain, grain - state.rules.foodCost.spear);
  assert.equal(training.sites.find((site) => site.id === camp.id).troops.spear, 28);
  const free = state.plots.find((plot) => plot.district === 'hexi');
  const built = war.command(player, { season: state.start, action: 'build', pid: free.pid, type: 'granary' });
  assert.equal(built.error, undefined, built.error);
  assert.equal(built.me.side.gold, training.me.side.gold - state.rules.build.granary.gold);
  assert.deepEqual(player, pristine.users[0]);

  now += 3000;
  const restored = JSON.parse(JSON.stringify(db));
  const afterRestart = createWar({ ...options, demo: true, testUserId: player.id, getDb: () => restored }).state(restored.users[0]);
  assert.equal(afterRestart.sites.find((site) => site.id === camp.id).troops.spear, 29);
  assert.equal(afterRestart.sites.find((site) => site.id === 'p-' + free.pid).owner, ownId);
  assert.deepEqual(afterRestart.me.side, built.me.side);
  assert.equal(afterRestart.sites.filter((site) => site.owner === ownId && site.type === 'camp').length, 1);
});

test('旧矿场转据点且保留占领，农庄产粮、断粮逃兵，换季保留经济资产和荣誉', () => {
  const { war, a, db, ok, wait, boot } = game();
  boot(a, 33);
  ok(a, 'recruit', { site: 'p-33', troops: { spear: 20, arch: 15, siege: 4 } });
  wait(3000);
  const assault = (site) => {
    const troops = { ...db.warV3.sites['p-33'].reserve };
    const { id } = ok(a, 'march', { site, from: 'p-33', troops }).armies[0];
    wait(4500);
    assert.equal(ok(a, 'fight', { army: id, rows: defRows() }).reports[0].win, 'a');
    ok(a, 'withdraw', { army: id });
    wait(4500);
  };
  assault('p-36');
  db.warV3.sites['p-36'].type = 'mine';
  db.warV3.sides['c-alpha'].ore = 55;
  const migrated = war.state(a);
  assert.equal(Object.hasOwn(migrated.me.side, 'ore'), false);
  assert.equal(Object.hasOwn(db.warV3.sides['c-alpha'], 'ore'), false);
  const formerMine = migrated.sites.find((site) => site.id === 'p-36');
  assert.equal(formerMine.type, 'outpost');
  assert.equal(formerMine.owner, 'c-alpha');
  ok(a, 'recruit', { site: 'p-33', troops: { spear: 16, arch: 8 } });
  wait(3000);
  assault('p-4');
  const grainBefore = db.warV3.sides['c-alpha'].grain;
  wait(HOUR);
  assert.ok(db.warV3.sides['c-alpha'].grain > grainBefore);
  wait(HOUR);
  ok(a, 'build', { pid: 35 });
  db.warV3.sites['p-4'].owner = null;
  db.warV3.sides['c-alpha'].grain = 0;
  const soldiers = total(db.warV3.sites['p-33'].reserve);
  wait(HOUR);
  assert.equal(db.warV3.sides['c-alpha'].hungry, true);
  assert.ok(total(db.warV3.sites['p-33'].reserve) < soldiers);
  const before = structuredClone(a);
  const next = wait(7 * 24 * HOUR);
  assert.deepEqual(a, before);
  assert.equal(next.me.side, null);
  assert.equal(next.sites.some((s) => s.id === 'p-33'), false);
  assert.equal(next.sites.find((s) => s.id === 'p-36').npc, 'chushui');
  assert.equal(next.history[0].ranking[0].name, '丹江');
  assert.ok(next.history[0].ranking[0].points > 0);
  assert.equal(war.command(a, { season: START, action: 'join' }).status, 409);
});

test('三千组随机种子下回放一致，损失有界，攻城和克制方向符合规则', () => {
  const c = (troops, wall = 0) => ({ troops: { ...zero(), ...troops }, rows: defRows(), wall });
  const totals = { spear: 0, cav: 0, arch: 0, cavMirror: 0, archMirror: 0, spearMirror: 0,
    siege: 0, noSiege: 0, properlyPlaced: 0, misplaced: 0 };
  const castle = c({ spear: 13, arch: 8, cav: 5 }, 110);
  for (let seed = 0; seed < 3000; seed++) {
    const spears = c({ spear: 30 });
    const archers = c({ arch: 30 });
    const cavalry = c({ cav: 30 });
    const infantry = c({ spear: 32, arch: 17 });
    const engines = c({ spear: 25, arch: 17, siege: 7 });
    const weakRows = { ...engines, rows: { spear: 2, cav: 2, arch: 0, siege: 2 } };
    totals.spear += battle(spears, cavalry, seed).lossD;
    totals.cav += battle(cavalry, archers, seed).lossD;
    totals.arch += battle(archers, spears, seed).lossD;
    totals.cavMirror += battle(cavalry, cavalry, seed).lossD;
    totals.archMirror += battle(archers, archers, seed).lossD;
    totals.spearMirror += battle(spears, spears, seed).lossD;
    totals.siege += Number(battle(engines, castle, seed).win === 'a');
    totals.noSiege += Number(battle(infantry, castle, seed).win === 'a');
    totals.properlyPlaced += battle(engines, castle, seed).lossD;
    totals.misplaced += battle(weakRows, castle, seed).lossD;
    const out = battle(engines, castle, seed);
    assert.deepEqual(out, battle(engines, castle, seed));
    assert.ok(out.lossA >= 0 && out.lossA <= total(engines.troops));
    assert.ok(out.lossD >= 0 && out.lossD <= total(castle.troops));
    assert.ok(out.rounds.every((round) => round.la >= 0 && round.ld >= 0));
  }
  assert.ok(totals.spear > totals.cavMirror && totals.cav > totals.archMirror && totals.arch > totals.spearMirror,
    JSON.stringify(totals));
  assert.ok(totals.siege > totals.noSiege, JSON.stringify(totals));
  assert.ok(totals.properlyPlaced > totals.misplaced, JSON.stringify(totals));
});

test('4×5 手动格子布阵校验拦截非法篡改，两翼突袭与随机事件在同种子下完全复现', () => {
  const { war, a, b, ok, wait, boot, run } = game();
  boot(a, 33);
  boot(b, 35);
  const troopsA = { spear: 20, cav: 14, arch: 12, siege: 4 };
  const troopsB = { spear: 18, cav: 10, arch: 12, siege: 0 };
  ok(a, 'recruit', { site: 'p-33', troops: troopsA });
  ok(b, 'recruit', { site: 'p-35', troops: troopsB });
  wait(3000);
  ok(b, 'garrison', { site: 'p-35', troops: troopsB, previous: zero() });

  // 校验守备布阵非法输入：重叠格位、越界坐标、虚报兵力均被拒绝
  assert.equal(run(b, 'defend', {
    site: 'p-35',
    slots: [
      { kind: 'spear', count: 18, row: 0, col: 2 },
      { kind: 'cav', count: 10, row: 0, col: 2 },
      { kind: 'arch', count: 12, row: 2, col: 2 }
    ]
  }).status, 400);
  assert.equal(run(b, 'defend', {
    site: 'p-35',
    slots: [
      { kind: 'spear', count: 18, row: 0, col: 5 },
      { kind: 'cav', count: 10, row: 0, col: 0 },
      { kind: 'arch', count: 12, row: 2, col: 2 }
    ]
  }).status, 400);
  assert.equal(run(b, 'defend', {
    site: 'p-35',
    slots: [
      { kind: 'spear', count: 99, row: 0, col: 2 },
      { kind: 'cav', count: 10, row: 0, col: 0 },
      { kind: 'arch', count: 12, row: 2, col: 2 }
    ]
  }).status, 400);

  // 合法手动 4×5 守备布阵（拆分为左右两翼骑兵）
  const defendSlots = [
    { kind: 'spear', count: 18, row: 0, col: 2 },
    { kind: 'cav', count: 5, row: 0, col: 0 },
    { kind: 'cav', count: 5, row: 3, col: 4 },
    { kind: 'arch', count: 12, row: 2, col: 2 }
  ];
  const afterDefend = ok(b, 'defend', { site: 'p-35', slots: defendSlots });
  assert.deepEqual(afterDefend.sites.find((s) => s.id === 'p-35').slots, defendSlots);

  // 攻方出征并手动摆放 4×5 格子
  const order = ok(a, 'march', { from: 'p-33', site: 'p-35', troops: troopsA }).armies[0];
  wait(4500);
  const atkSlots = [
    { kind: 'spear', count: 20, row: 0, col: 2 },
    { kind: 'cav', count: 7, row: 0, col: 0 },
    { kind: 'cav', count: 7, row: 0, col: 4 },
    { kind: 'siege', count: 4, row: 1, col: 2 },
    { kind: 'arch', count: 12, row: 2, col: 2 }
  ];
  // 虚报出征兵力必须被拒
  assert.equal(run(a, 'fight', {
    army: order.id,
    slots: [{ kind: 'spear', count: 21, row: 0, col: 2 }]
  }).status, 400);

  const report = ok(a, 'fight', { army: order.id, slots: atkSlots }).reports[0];
  assert.ok(report.env && report.env.id);
  assert.ok(report.rounds.length >= 1);
  assert.ok(report.rounds.every((r) => typeof r.moraleA === 'number' && typeof r.moraleD === 'number' && Array.isArray(r.slotsA)));
  assert.deepEqual(report.rounds, battle(report.inputs.a, report.inputs.d, report.seed).rounds);

  // 1000 组随机种子验证随机天时、士气、暴击/侧翼/格挡不出现负兵力或越界
  let sawCritOrFlank = false;
  let sawEnvVariety = new Set();
  for (let s = 1; s <= 1000; s++) {
    const out = battle({ troops: troopsA, slots: atkSlots }, { troops: troopsB, slots: defendSlots, wall: 50 }, s);
    sawEnvVariety.add(out.env.id);
    assert.ok(out.lossA >= 0 && out.lossA <= total(troopsA));
    assert.ok(out.lossD >= 0 && out.lossD <= total(troopsB));
    for (const r of out.rounds) {
      assert.ok(r.la >= 0 && r.ld >= 0);
      assert.ok(r.moraleA >= 40 && r.moraleA <= 120);
      assert.ok(r.moraleD >= 40 && r.moraleD <= 120);
      if (r.events.length) sawCritOrFlank = true;
    }
  }
  assert.ok(sawCritOrFlank);
  assert.ok(sawEnvVariety.size >= 3);
});

test('分级建造面积限制、营地野战与城池攻防差异、试玩即时开战与常规行军隔离', () => {
  let now = START + 1000;
  const gradedMap = {
    w: 20,
    playerPlots: [
      { pid: 10, pw: 1, ph: 1, area: 1, district: 'guzhen' },
      { pid: 11, pw: 2, ph: 1, area: 2, district: 'guzhen' },
      { pid: 12, pw: 2, ph: 2, area: 4, district: 'guzhen' },
      { pid: 13, pw: 3, ph: 3, area: 9, city: true, district: 'guzhen' },
      { pid: 16, pw: 3, ph: 2, area: 6, district: 'guzhen' }
    ],
    npcPlots: [],
    presetPlots: [{ pid: 4, name: '关外营地', shop: 'camp', faction: 'qinchuan', district: 'hexi' }],
    landmarks: [{ id: 'gate', name: '古关城', kind: 'capital', x: 5, y: 5, sector: 'guzhen', faction: 'chushui' }]
  };
  const a = { id: 'a', claimed: true, chamber: 'alpha', gold: 9000, bag: { corn: 200 } };
  const db = { chambers: [{ id: 'alpha', name: '丹江盟', leader: 'a', members: ['a'] }] };
  const demoWar = createWar({
    getDb: () => db, save() {}, book() {}, crops: { corn: { name: '玉米', food: 25 } },
    demo: true, map: gradedMap, clock: () => now, makeSeed: () => 77
  });
  const ok = (action, fields) => {
    const res = demoWar.command(a, { season: START, action, ...fields });
    assert.equal(res.error, undefined, res.error);
    return res;
  };
  const failStatus = (action, fields) => demoWar.command(a, { season: START, action, ...fields }).status;

  ok('join');
  ok('gold', { amount: 5000 });
  ok('grain', { crop: 'corn', amount: 15 });
  assert.equal(failStatus('build', { pid: 10, type: 'camp' }), 400);
  ok('build', { pid: 11, type: 'camp' });
  assert.equal(failStatus('build', { pid: 11, type: 'fort' }), 400);
  assert.equal(failStatus('build', { pid: 12, type: 'city' }), 400);
  assert.equal(failStatus('build', { pid: 16, type: 'city' }), 400);
  ok('build', { pid: 10, type: 'outpost' });
  const fortBuilt = ok('build', { pid: 12, type: 'fort' });
  assert.equal(fortBuilt.sites.find((s) => s.id === 'p-12').wall, 145);
  ok('grain', { crop: 'corn', amount: 25 });
  const cityBuilt = ok('build', { pid: 13, type: 'city' });
  const playerCity = cityBuilt.sites.find((s) => s.id === 'p-13');
  assert.equal(playerCity.type, 'city');
  assert.equal(playerCity.wall, 240);
  assert.equal(cityBuilt.rules.types.city.cap, 160);
  db.warV3.sites['p-13'].troops.spear = 8;
  const wallCell = { kind: 'spear', count: 8, row: 3, col: 2 };
  assert.equal(failStatus('defend', { site: 'p-13', slots: [wallCell] }), 400);
  assert.deepEqual(ok('defend', { site: 'p-13', slots: [{ ...wallCell, row: 2 }] })
    .sites.find((site) => site.id === 'p-13').slots, [{ ...wallCell, row: 2 }]);

  ok('recruit', { site: 'p-11', troops: { spear: 30, arch: 15, siege: 3 } });
  now += 3000;
  const inst = ok('march', { from: 'p-11', site: 'p-4', troops: { spear: 30, arch: 15, siege: 3 }, instant: true });
  assert.equal(inst.armies[0].status, 'ready');
  const fightReport = ok('fight', { army: inst.armies[0].id, rows: defRows() }).reports[0];
  assert.equal(fightReport.battleMode, 'camp');

  // 非 demo 模式下忽略 instant，必须按常规行军等待
  const nonDemoDb = { chambers: [{ id: 'alpha', name: '丹江盟', leader: 'a', members: ['a'] }] };
  const prodWar = createWar({
    getDb: () => nonDemoDb, save() {}, book() {}, crops: { corn: { name: '玉米', food: 25 } },
    demo: false, map: gradedMap, clock: () => now, makeSeed: () => 77
  });
  const pOk = (action, fields) => prodWar.command(a, { season: START, action, ...fields });
  pOk('join');
  pOk('gold', { amount: 2000 });
  pOk('grain', { crop: 'corn', amount: 15 });
  pOk('build', { pid: 11, type: 'camp' });
  nonDemoDb.warV3.sites['p-11'].reserve = { ...zero(), spear: 20 };
  const regOrder = pOk('march', { from: 'p-11', site: 'p-4', troops: { spear: 20 }, instant: true }).armies[0];
  assert.equal(regOrder.status, 'marching');

  // 营地野战 vs 城池攻防减伤对比
  const atk = { troops: { spear: 30, cav: 10, arch: 15, siege: 0 }, rows: defRows() };
  const def = { troops: { spear: 20, cav: 8, arch: 14, siege: 0 }, rows: defRows(), wall: 90 };
  const campRes = battle(atk, { ...def, mode: 'camp' }, 123);
  const siegeRes = battle(atk, { ...def, mode: 'siege', slots: groupSlots(def.troops, { mode: 'inner' }) }, 123);
  assert.equal(campRes.battleMode, 'camp');
  assert.equal(siegeRes.battleMode, 'siege');
  assert.ok(siegeRes.rounds[0].ld < campRes.rounds[0].ld);
});

test('一组 8 个编组排布、攻城战城内城外自由布阵与城墙血量摧毁判定', () => {
  assert.equal(SQUAD_SIZE, 8);
  assert.deepEqual(GRID, { rows: 4, cols: 5, maxSquad: 24 });
  const full = { spear: 47, cav: 44, arch: 46, siege: 43 };
  for (const [side, mode, count] of [['a', 'siege', 20], ['d', 'camp', 20], ['d', 'siege', 15]]) {
    const rowCount = gridRows(side, mode);
    assert.equal(rowCount * GRID.cols, count);
    const slots = groupSlots(full, { rowCount, mode: 'random', seed: 12 });
    assert.ok(slots.length <= count);
    assert.ok(slots.every((slot) => slot.row < rowCount && slot.col < GRID.cols));
    assert.equal(new Set(slots.map((slot) => slot.row + ':' + slot.col)).size, slots.length);
    for (const [kind, n] of Object.entries(full)) {
      assert.equal(slots.filter((slot) => slot.kind === kind).reduce((sum, slot) => sum + slot.count, 0), n);
    }
  }
  const sample = { spear: 24, arch: 16, cav: 12, siege: 4 };
  const grouped = groupSlots(sample);
  assert.equal(grouped.filter((s) => s.kind === 'spear').length, 3);
  assert.ok(grouped.filter((s) => s.kind === 'spear').every((s) => s.count === 8));
  assert.equal(grouped.reduce((n, s) => n + s.count, 0), 56);

  // 攻城战：即便城内无守军，若攻击火力不足以在回合内将城墙血量归零，城池依然固守不失
  const lightScout = { troops: { spear: 4, cav: 0, arch: 0, siege: 0 }, slots: [{ kind: 'spear', count: 4, row: 0, col: 2 }] };
  const intactCity = { troops: zero(), slots: [], wall: 125, mode: 'siege' };
  const unbreached = battle(lightScout, intactCity, 99);
  assert.ok(unbreached.wallLeft > 0);
  assert.equal(unbreached.win, 'd');

  // 带攻城车摧毁城池血量后成功攻克
  const siegeForce = { troops: { spear: 16, cav: 0, arch: 8, siege: 6 }, slots: groupSlots({ spear: 16, arch: 8, siege: 6 }) };
  const breached = battle(siegeForce, intactCity, 99);
  assert.equal(breached.wallLeft, 0);
  assert.equal(breached.win, 'a');

  // 守军自由选择城外迎敌 (row 0) vs 城内固守 (row 1, 2)：城墙完好时城内固守战损更低
  const defPool = { spear: 16, arch: 16, cav: 8, siege: 0 };
  const outerSlots = groupSlots(defPool, { mode: 'outer' });
  const innerSlots = groupSlots(defPool, { mode: 'inner' });
  assert.ok(outerSlots.some((s) => s.row === 0));
  assert.ok(innerSlots.every((s) => s.row >= 1));
  const atk = { troops: { spear: 24, cav: 8, arch: 16, siege: 0 }, slots: groupSlots({ spear: 24, cav: 8, arch: 16 }) };
  const resOuter = battle(atk, { troops: defPool, slots: outerSlots, wall: 110, mode: 'siege' }, 2026);
  const resInner = battle(atk, { troops: defPool, slots: innerSlots, wall: 110, mode: 'siege' }, 2026);
  assert.ok(resInner.lossD < resOuter.lossD);
});

test('无工事的均势野战结果接近均势，工事与攻城兵的作用可重复', () => {
  const troops = { spear: 24, cav: 16, arch: 24, siege: 0 };
  const line = { troops, slots: groupSlots(troops) };
  const guards = { spear: 24, cav: 12, arch: 16, siege: 0 };
  const keep = { troops: guards, slots: groupSlots(guards, { mode: 'inner' }), wall: 125, mode: 'siege' };
  const assault = { spear: 34, cav: 13, arch: 25, siege: 8 };
  const noSiege = { ...assault, arch: 33, siege: 0 };
  let neutralWins = 0, breaches = 0, infantryBreaches = 0;
  for (let seed = 1; seed <= 400; seed++) {
    neutralWins += battle(line, { ...line, mode: 'camp', wall: 0 }, seed).win === 'a';
    const withEngines = battle({ troops: assault, slots: groupSlots(assault) }, keep, seed);
    const withoutEngines = battle({ troops: noSiege, slots: groupSlots(noSiege) }, keep, seed);
    breaches += withEngines.rounds[1]?.wall === 0;
    infantryBreaches += withoutEngines.rounds[1]?.wall === 0;
  }
  assert.ok(neutralWins >= 150 && neutralWins <= 250, `均势野战攻方胜 ${neutralWins}/400`);
  assert.ok(breaches >= 320);
  assert.ok(infantryBreaches <= 40);
});

test('守方后阵还能接战时继续打到对方覆没', () => {
  const attackers = { troops: { siege: 80 }, slots: groupSlots({ siege: 80 }) };
  const defenders = { troops: { spear: 2, arch: 1 }, wall: 10, mode: 'camp' };
  const result = battle(attackers, defenders, 0);
  assert.equal(result.win, 'a');
  assert.equal(result.outcome, 'defender-defeated');
  assert.ok(result.rounds.length > 1);
  assert.equal(result.rounds[0].d, 1);
  assert.equal(result.left.d.arch, 0);
  assert.equal(result.lossD, 3);
});

test('野战超过旧回合上限后继续交战，直到一方无兵或完成撤军', () => {
  const force = { troops: { siege: 1 }, slots: groupSlots({ siege: 1 }) };
  const report = battle(force, { ...force, wall: 10, mode: 'camp' }, 0);
  assert.ok(report.rounds.length > 8);
  const last = report.rounds.at(-1);
  assert.equal(last.a, total(report.left.a));
  assert.equal(last.d, total(report.left.d));
  assert.ok(!last.a || !last.d || report.outcome === 'attacker-withdrew');
});

test('未破城墙增加射程，越墙命中只记录能够射到的编队', () => {
  const attackers = { troops: { spear: 8, arch: 16 }, slots: [
    { kind: 'spear', count: 8, row: 0, col: 2 },
    { kind: 'arch', count: 8, row: 2, col: 0 },
    { kind: 'arch', count: 8, row: 3, col: 4 }
  ] };
  const defenders = { troops: { spear: 8 }, slots: [{ kind: 'spear', count: 8, row: 1, col: 2 }], wall: 120, mode: 'siege' };
  const firstRound = battle(attackers, defenders, 25).rounds[0];
  assert.ok(firstRound.wall > 0);
  assert.equal(firstRound.la, 0);
  assert.deepEqual(firstRound.shots, [['a', 2, 0, 1, 2], ['a', 3, 4, -1, 4]]);
  assert.deepEqual(firstRound.contacts, [['a', 0, 2, -1, 2]]);

  const field = battle({ troops: { spear: 8 }, slots: [{ kind: 'spear', count: 8, row: 0, col: 3 }] },
    { troops: { spear: 8 }, slots: [{ kind: 'spear', count: 8, row: 0, col: 2 }], wall: 0 }, 25).rounds[0];
  assert.deepEqual(field.contacts, [['a', 0, 3, 0, 2], ['d', 0, 2, 0, 3]]);
});

test('攻城撞车只在空出的进路上撞墙，同一进路一轮只容一队', () => {
  const rams = { troops: { siege: 16 }, slots: [
    { kind: 'siege', count: 8, row: 2, col: 2 },
    { kind: 'siege', count: 8, row: 1, col: 2 }
  ] };
  const city = { troops: { spear: 8 }, slots: [{ kind: 'spear', count: 8, row: 1, col: 2 }], wall: 140, mode: 'siege' };
  const open = battle(rams, city, 41).rounds[0];
  assert.ok(open.wall < city.wall);
  assert.equal(open.ld, 0);
  assert.deepEqual(open.shots, []);
  assert.deepEqual(open.contacts, [['a', 1, 2, -1, 2]]);

  const guard = { ...city, slots: [{ ...city.slots[0], row: 0 }] };
  const blocked = battle(rams, guard, 41).rounds[0];
  assert.equal(blocked.wall, city.wall);
  assert.deepEqual(blocked.shots, []);
  assert.ok(blocked.contacts.some((trace) => trace[0] === 'a' && trace[3] === 0));
});

test('前排溃散时仍能接战的后排补位，同轮双向出手并记入战报', () => {
  const attackers = { troops: { siege: 80 }, slots: groupSlots({ siege: 80 }) };
  const defenders = { troops: { spear: 3 }, slots: [
    { kind: 'spear', count: 2, row: 0, col: 2 },
    { kind: 'spear', count: 1, row: 3, col: 2 }
  ], wall: 10, mode: 'camp' };
  const report = battle(attackers, defenders, 0);
  const [first, second] = report.rounds;
  assert.equal(report.rulesVersion, 8);
  assert.equal(first.d, 1);
  assert.equal(first.contacts.some((trace) => trace[0] === 'd' && trace[1] === 3), false);
  assert.deepEqual(second.ranks, [['d', 3, 2, 0]]);
  assert.ok(second.contacts.some((trace) => trace[0] === 'd' && trace[1] === 3));
  assert.ok(second.contacts.some((trace) => trace[0] === 'a' && trace[3] === 3));
  assert.deepEqual(second.shots, []);
  assert.equal(report.win, 'a');
});

test('远程编队较多时仍记录双方每组有效齐射', () => {
  const archers = { troops: { arch: 64 }, slots: groupSlots({ arch: 64 }) };
  const round = battle(archers, { ...archers, mode: 'camp' }, 45).rounds[0];
  for (const side of ['a', 'd']) {
    const shooters = round.shots.filter((trace) => trace[0] === side);
    assert.equal(shooters.length, archers.slots.length);
    assert.equal(new Set(shooters.map(([, r, c]) => `${r}:${c}`)).size, shooters.length);
  }
});

test('同列正面交战、错列接战及骑兵绕过空列打击后排', () => {
  const force = slots => ({
    slots: slots.map(([kind, row, col]) => ({ kind, row, col, count: 8 })),
    troops: slots.reduce((troops, [kind]) => ({ ...troops, [kind]: (troops[kind] || 0) + 8 }), {})
  });
  const line = force([['spear', 0, 2]]);
  const front = battle(line, line, 91).rounds[0];
  assert.deepEqual(front.contacts, [['a', 0, 2, 0, 2], ['d', 0, 2, 0, 2]]);
  const diagonal = battle(force([['spear', 0, 1]]), line, 91).rounds[0];
  assert.deepEqual(diagonal.contacts, [['a', 0, 1, 0, 2], ['d', 0, 2, 0, 1]]);

  const riders = force([['cav', 0, 0], ['spear', 0, 2]]);
  const enemy = force([['spear', 0, 2], ['arch', 1, 1]]);
  const open = battle(riders, enemy, 91).rounds[0];
  assert.deepEqual(open.contacts.find(trace => trace[0] === 'a' && trace[2] === 0), ['a', 0, 0, 1, 1, 0]);
  assert.ok((open.slotsD.find(slot => slot.kind === 'arch')?.count ?? 0) < 8);
  const guarded = battle(riders, force([['spear', 0, 0], ['arch', 1, 1]]), 91).rounds[0];
  assert.deepEqual(guarded.contacts.find(trace => trace[0] === 'a' && trace[2] === 0), ['a', 0, 0, 0, 0]);
  assert.equal(guarded.slotsD.find(slot => slot.kind === 'arch').count, 8);
  const wall = battle(riders, { ...enemy, mode: 'siege', wall: 145 }, 91).rounds[0];
  assert.ok(wall.contacts.filter(trace => trace[0] === 'a').every(trace => trace[3] <= 0));
});

test('大城满耐久至少承受三轮轰击，已有城防维持受损比例', () => {
  const { war, db, a } = game();
  war.state(a);
  const city = db.warV3.sites['l-town'];
  delete db.warV3.fortificationRules;
  city.wall = 65;
  war.state(a);
  assert.equal(city.wall, 125);
  war.state(a);
  assert.equal(city.wall, 125);
  const rules = war.state(a).rules.types.city;
  const result = battle({ troops: { siege: 80 } }, {
    troops: zero(), wall: rules.wall, breachLimit: rules.breachLimit, mode: 'siege'
  }, 3);
  assert.equal(result.rounds.findIndex((round) => !round.wall), 2);
});

test('沿街拆除营地按造价退到玩家金币账户，保留训练队列兵员且重载不重付', () => {
  const { war, a, db, boot, ok } = game();
  db.users = [a];
  boot(a, 33);
  ok(a, 'recruit', { site: 'p-33', troops: { spear: 4 } });
  const before = war.state(a), coins = a.gold, entries = [];
  const updated = { ...map, layout: 'districts-14', part: [], fronts: {}, streetVerges: [33],
    playerPlots: [{ pid: 37, area: 3 }] };
  const next = createWar({ getDb: () => db, save() {}, book: (...args) => entries.push(args),
    crops: {}, demo: true, map: updated, clock: () => before.now });
  next.state(a); next.state(a);
  assert.equal(a.gold, coins + before.rules.build.camp.gold);
  assert.equal(entries.length, 1);
  assert.equal(db.warV3.streetRefunds[0].wallet, 'town');
  assert.equal(db.warV3.sites['p-37'], undefined);
  assert.equal(Object.values(db.warV3.armies).reduce((n, army) => n + army.troops.spear, 0), 4);
});
