'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function source(name) {
  return fs.readFileSync(path.join(__dirname, '../public', name), 'utf8');
}

function between(code, start, end) {
  const a = code.indexOf(start), b = code.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a);
  return code.slice(a, b);
}

test('地图静止时复用标签位置，镜头变化和地块更新后仍重新排位', () => {
  const code = source('town3d.js');
  let projections = 0, writes = 0;
  class Vector3 {
    copy(p) { Object.assign(this, p); return this; }
    project() { projections++; return this; }
  }
  const labels = Array.from({ length: 300 }, (_, i) => ({
    el: { className: 'home', style: new Proxy({}, { set(o, k, v) { writes++; o[k] = v; return true; } }), offsetWidth: 40, offsetHeight: 16 },
    p: { x: (i % 20) / 10 - 0.95, y: Math.floor(i / 20) / 8 - 0.9, z: 0 }, min: 0, on: false
  }));
  const S = { labels, homeLabels: [], cam: {}, dist: 18, vw: 390, vh: 844, hudTop: 0, hudBottom: 0, dirty: true };
  const c = { T: { Vector3 }, S };
  vm.runInNewContext(between(code, '  var _p = new T.Vector3();', '  /* ---------------- 选中框'), c);
  c.placeLabels();
  const snapshot = labels.map(l => JSON.stringify(l.el.style));
  const firstWrites = writes;
  for (let i = 0; i < 60; i++) c.placeLabels();
  assert.equal(projections, 300);
  assert.equal(writes, firstWrites);
  assert.deepEqual(labels.map(l => JSON.stringify(l.el.style)), snapshot);

  c.clamp = () => {};
  Object.assign(S, { target: { x: 0, y: 0, z: 0 }, pitch: 0.95, yaw: 0 });
  S.cam = { position: { set() {} }, lookAt() {} };
  vm.runInNewContext(between(code, '  function placeCam() {', '  function fitDist()'), c);
  c.placeCam(); c.placeLabels();
  assert.equal(projections, 600);

  // 真实 setWorld 在数据更新后设置 dirty；地块分片重建自己比对，这里替换掉，避免模拟 Three.js 建模。
  Object.assign(c, { rebuildPlots() {}, kick() {}, buildMarkers() {} });
  Object.assign(S, { renderer: {}, built: true, sig: 'same' });
  vm.runInNewContext('var updateWorld = ({' + between(code, '    setWorld: function (d, me) {', '    tick: function () {') + '}).setWorld;', c);
  c.updateWorld({ plots: [], cfg: { w: 100, h: 100 }, now: Date.now() }, 'owner');
  c.placeLabels();
  assert.equal(projections, 900);
});

function button(attrs) {
  const classes = new Set();
  return {
    style: {}, textContent: '', disabled: false,
    getAttribute: key => attrs[key],
    classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) },
    addEventListener(type, fn) { this[type] = fn; }
  };
}

function selectionFixture(capacity, growing = false) {
  const plots = Array.from({ length: 300 }, (_, x) => ({ x, y: 0, n: x === 0 ? 3 : 1, fert: x === 1, order: x === 0 ? 'radish' : null }));
  const rows = plots.map(p => button({ 'data-pk': p.x + ',0' }));
  const summary = button({}), all = button({}), fertCount = button({});
  const actions = (growing ? ['fert', 'staff', 'cancelPlan'] : ['me', 'staff', 'cancelPlan']).map(action => button({ 'data-pact': action }));
  const pane = {
    querySelectorAll: selector => ({ '[data-pk]': rows, '[data-pall]': [all], '[data-pact]': actions })[selector] || [],
    querySelector: selector => ({ '[data-farm-summary]': summary, '[data-pall]': all, '[data-fert-count]': fertCount })[selector]
  };
  const MP = { sel: {}, selTab: growing ? 'grow' : 'idle' }, messages = [];
  const c = { pane, MP, farmCap: capacity, grow: growing ? plots : [], idle: growing ? [] : plots,
    cells: list => list.reduce((n, p) => n + p.n, 0),
    selectedRows: list => list.filter(p => MP.sel[p.x + ',' + p.y]),
    UI: { toast: msg => messages.push(msg), rerender() { throw new Error('勾选不应重建面板'); } } };
  vm.runInNewContext(between(source('town2.js'), '    function updateFarmSelection()', "    pane.querySelectorAll('[data-pact]').forEach(function (b)"), c);
  return { rows, actions, summary, all, fertCount, MP, messages };
}

test('长田地列表局部更新勾选、全选和工人上限', () => {
  const f = selectionFixture(8);
  f.all.click();
  assert.equal(Object.keys(f.MP.sel).length, 8);
  assert.equal(f.summary.textContent, '选了 8 块 · 10 格');
  assert.equal(f.actions[0].disabled, false);
  assert.equal(f.actions[2].style.display, '');
  f.rows[8].click();
  assert.equal(Object.keys(f.MP.sel).length, 8);
  assert.match(f.messages[0], /一次最多 8/);
  f.all.click();
  assert.equal(Object.keys(f.MP.sel).length, 0);
  assert.equal(f.actions[0].disabled, true);
  assert.equal(f.actions[2].style.display, 'none');
});

test('局部勾选保留单块手动操作，施肥只统计未施肥的格数', () => {
  const single = selectionFixture(0);
  single.rows[0].click(); single.rows[1].click();
  assert.deepEqual(Object.keys(single.MP.sel), ['1,0']);
  assert.equal(single.rows[0].classList.contains('on'), false);
  assert.equal(single.rows[1].classList.contains('on'), true);
  const grow = selectionFixture(8, true);
  grow.rows[0].click(); grow.rows[1].click();
  assert.equal(grow.fertCount.textContent, ' · 3 袋');
  assert.equal(grow.actions[0].disabled, false);
  grow.rows[0].click();
  assert.equal(grow.fertCount.textContent, '');
  assert.equal(grow.actions[0].disabled, true);
});

test('批量收取只重画一次面板，仍更新金币地图，失败也解锁', async () => {
  let panes = 0, maps = 0, gold = 0;
  const MP = { collecting: false }, sheet = { scrollTop: 50 };
  const c = { MP, sheet, window: {}, townPane: 'mine', view: 'town',
    modal: { classList: { contains: () => true } },
    document: { activeElement: null }, $: () => ({}),
    renderGold: () => gold++, renderTownHead() {}, ensureMap: () => maps++,
    renderPane: () => panes++, startTownTick() {}, keep: () => panes++ };
  c.Town2 = c.window.Town2 = { collecting: () => MP.collecting, after() {} };
  vm.runInNewContext(between(source('index.html'), '  function renderTown(d) {', '  var townPane = null'), c);
  vm.runInNewContext(between(source('town2.js'), '    function collectOnce(b, run) {', "    pane.querySelectorAll('[data-itab]')"), c);
  let resolve;
  const b = {}, pending = c.collectOnce(b, () => new Promise(r => { resolve = r; }));
  assert.equal(c.collectOnce({}, () => { throw Error('不应重发'); }), undefined);
  c.renderTown({ gold: 1 });
  assert.equal(panes, 0); assert.equal(maps, 1); assert.equal(gold, 1);
  resolve(); await pending;
  assert.equal(panes, 1); assert.equal(MP.collecting, false);
  c.renderTown({ gold: 2 }); assert.equal(panes, 2);
  await assert.rejects(c.collectOnce({}, () => Promise.reject(Error('断网'))));
  assert.equal(MP.collecting, false); assert.equal(panes, 3);
});

test('所有货栈和农资店退出批量档位定价，普通商铺保留', () => {
  const c = {};
  vm.runInNewContext(between(source('town2.js'), '  function canPrice(p)', '  function num(id)'), c);
  for (const shop of ['depot', 'farmshop', 'workshop', 'home', 'coop']) assert.equal(c.canPrice({shop}), false);
  for (const shop of ['grocery', 'diner', 'cafe', 'flower', 'inn']) assert.equal(c.canPrice({shop}), true);
  assert.equal(c.canPrice({shop:'depot',canPrice:false,priceLv:3}), false);
});
