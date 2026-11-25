'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const T = require('../public/vendor/three.min.js');
const source = fs.readFileSync(path.join(__dirname, '../public/war-v3/war-scene.js'), 'utf8');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

test('最终路面及转角圆盘按水格裁切，路宽不能伸入河道', () => {
  const triangles = [];
  const context = {
    W: 8, H: 8,
    terr: (x) => x === 3 ? 'water' : 'field',
    rv: (x, y, height) => [x, height, y]
  };
  vm.createContext(context);
  vm.runInContext(between('    function quad(', '    function prism(') +
    between('    function roadSurface(', '    function strip(') +
    between('    function pad(', '    function buildRoads('), context);
  const batch = { tri(a, b, c) { triangles.push([a, b, c]); } };
  context.roadSurface(batch, [[2.5, 1], [4.5, 1], [4.5, 5], [2.5, 5]], 0, 0);
  context.pad(batch, 2.9, 2, 0.6, 0, 0);
  assert.ok(triangles.length);
  for (const triangle of triangles) {
    const min = Math.min(...triangle.map((p) => p[0]));
    const max = Math.max(...triangle.map((p) => p[0]));
    assert.ok(max <= 3 || min >= 4, 'road surface overlaps the water cell');
    const [a, b, c] = triangle;
    const normal = (c[2] - b[2]) * (a[0] - b[0]) - (c[0] - b[0]) * (a[2] - b[2]);
    assert.ok(normal >= 0, 'road surface must face upward');
  }
});

test('补回的桥面经过道路平滑与裁切后仍覆盖三处断点', () => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3/war-base-map.js'), 'utf8'), context);
  const base = context.window.WAR_BASE_MAP;
  const deck = new Set(base.bridgeCells.map(([x, y]) => x + ',' + y));
  const covered = new Set();
  Object.assign(context, {
    BASE: base, W: base.w, H: base.h, S: {},
    ROADW: { old: 0.50, main: 0.56, vmain: 0.44, lane: 0.32, track: 0.30 },
    terr: (x, y) => deck.has(x + ',' + y) || base.map[y]?.[x] === 'H' ? 'bridge'
      : base.map[y]?.[x] === '~' ? 'water' : 'land',
    roadH: () => 0, wx: (x) => x, wz: (y) => y
  });
  vm.runInContext(between('    function quad(', '    function prism(') +
    between('    function dehairpin(', '    function nearestRoad(') +
    between('    function isWet(', '    function skirt('), context);
  const batch = { tri(a, b, c) {
    const x = Math.floor((a[0] + b[0] + c[0]) / 3), y = Math.floor((a[2] + b[2] + c[2]) / 3);
    assert.notEqual(context.terr(x, y), 'water');
    if (deck.has(x + ',' + y)) covered.add(x + ',' + y);
  } };
  for (const road of context.prepRoads()) {
    context.strip(batch, context.resample(road.pts, 0.25), road.w, 0, () => 1, 0);
  }
  assert.deepEqual(covered, deck);
});

test('远景底座跨越两格采样时，也不能覆盖较窄的河道', () => {
  const terrain = { cols: 12, rows: 12, pad: 2, cellM: 1, base: 0, data: new Float32Array(169).fill(2) };
  const context = {
    T, W: 8, H: 8, VZ: 1, activeRegion: 'guzhen',
    terrainWin: () => terrain,
    terr: (x, y) => x >= 0 && y >= 0 && x < 8 && y < 8 && x === 3 ? 'water' : 'field',
    groundY: () => 2, hash: () => 0.5,
    P: new Proxy({}, { get: () => 0x888888 }),
    _c1: new T.Color(), _c2: new T.Color(),
    S: { backdropMat: new T.MeshLambertMaterial() }
  };
  vm.createContext(context);
  vm.runInContext(between('    function buildTerrain(', '    function riverside('), context);
  const mesh = context.buildTerrain({ minX: 0, maxX: 8, minY: 0, maxY: 8 }, true);
  const positions = mesh.geometry.attributes.position;
  assert.ok(positions.count);
  for (let i = 0; i < positions.count; i += 3) {
    const xs = [0, 1, 2].map((offset) => positions.getX(i + offset) + 4);
    const ys = [0, 1, 2].map((offset) => positions.getZ(i + offset) + 4);
    if (Math.max(...ys) <= 0 || Math.min(...ys) >= 8) continue;
    assert.ok(Math.max(...xs) <= 3 || Math.min(...xs) >= 4, 'backdrop covers the river');
  }
  mesh.geometry.dispose();
  context.S.backdropMat.dispose();
});

test('关门可在绘制路网前读取路面高度', () => {
  const context = { terr: () => 'road', groundY: () => 0.3 };
  vm.createContext(context);
  vm.runInContext(between('    /* ---------------- 共用路面高度场', '    function baseH('), context);
  assert.ok(Math.abs(context.roadH(47.54, 48.74) - 0.3) < 1e-9);
});

test('坡地主城底座的世界尺寸小于城墙外廓，旋转后也不侵占邻地', () => {
  const solids = [];
  const frame = { x: 7, y: 1, z: -3, r: 0.53 };
  const context = {
    T, window: { JZGMapModels: { landmark: () => 'city', size: () => [12, 4, 10], place: () => true } },
    lmStreet: () => ({ f: frame, w: 4, d: 3.5 }), groundY: () => 0.4,
    P: { stoneDark: 0x777777 }, _e: new T.Euler(), _m: new T.Matrix4(),
    _q: new T.Quaternion(), _v: new T.Vector3(), _s: new T.Vector3()
  };
  vm.createContext(context);
  vm.runInContext(between('  function mat(', '  function cyl(') +
    between('    function buildLandmark(', '    function buildLandmarks('), context);
  context.buildLandmark({ add(geo, pose) { solids.push(pose); } },
    { id: 'city', x: 0, y: 0, w: 4, h: 4, kind: 'capital' });
  assert.equal(solids.length, 1);
  const span = new T.Vector3().setFromMatrixScale(solids[0]);
  const modelScale = Math.min(4 * 0.94 / 12, 3.5 * 0.94 / 10);
  assert.ok(Math.abs(span.x - 12 * modelScale * 0.94) < 1e-6);
  assert.ok(Math.abs(span.z - 10 * modelScale * 0.94) < 1e-6);
  assert.ok(Math.abs(solids[0].elements[13] + span.y / 2 - frame.y) < 1e-6);
});

test('关门两侧的城墙沿同一轴线衔接并留出道路', () => {
  const placed = [];
  const sizes = { CityGate_01_LOD1: [14.1,14.01,7.7], CityWall_8m_LOD1: [8,6.17,4.6] };
  const context = {
    window: { JZGMapModels: { size: (id) => sizes[id], place: (_, id, frame) => placed.push({id, ...frame}) } },
    nearestRoad: () => ({ p: [10, 12], t: [1, 0], rd: { w: 0.62, name: '省道' }, d: 0.09 }),
    roadH: () => 0.3, groundY: () => 0.3, P: { stoneDark: 0x777777 }, box() {}, terr: () => 'road',
    wx: (x) => x, wz: (z) => z
  };
  vm.createContext(context);
  vm.runInContext(between('    function buildCheckpoint(', '    function buildLandmark('), context);
  context.buildCheckpoint({}, { x: 10, y: 12.09, angle: Math.PI / 2, road: '省道' });
  const [gate, left, right] = placed;
  assert.equal(placed.length, 3);
  assert.equal(gate.id, 'CityGate_01_LOD1');
  assert.equal(left.id, 'CityWall_8m_LOD1');
  assert.equal(right.id, left.id);
  assert.equal(gate.r, Math.PI / 2);
  assert.equal(left.r, gate.r);
  assert.equal(right.r, gate.r);
  assert.ok(Math.abs(left.z + right.z - 2 * gate.z) < 1e-9);
  assert.ok(Math.abs(left.z - gate.z) > gate.sx / 2);
  assert.ok(Math.abs(left.z - gate.z) < (gate.sx + left.sx) / 2);
});
