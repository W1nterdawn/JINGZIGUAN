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

test('桥面使用整幅路宽跨过水格，干地路段仍按水格裁切', () => {
  const context = {
    W: 8, H: 8, terr: (x, y) => y === 4 ? 'water' : 'land',
    rv: (x, y, height) => [x, height, y]
  };
  vm.createContext(context);
  vm.runInContext(between('    function quad(', '    function prism(') +
    between('    function offsetLine(', '    function skirt('), context);
  const points = [[2, 3.85], [3, 4.15], [4, 4.45]].map(([x, y]) => ({ x, y, nx: -0.28735, ny: 0.957826 }));
  const segments = [];
  const batch = { tri(a, b, c) { segments.push([a, b, c]); } };
  context.strip(batch, points, 0.62, 0.31, i => i === 1 ? 1 : null, 0, context.rv);
  assert.equal(segments.length, 2);
  assert.ok(segments.flat().some(p => p[2] > 4 && p[2] < 5));
  assert.ok(segments.flat().every(p => p[1] === 0.31));
  segments.length = 0;
  context.strip(batch, points, 0.62, 0.31, () => 1, 0);
  assert.ok(segments.flat().every(p => p[2] <= 4 || p[2] >= 5));
});

test('干地路面按变形地形的实际三角面取高', () => {
  const context = {
    W: 5, H: 5, terr: (x) => x === 3 ? 'water' : 'land',
    wx: (x) => x, wz: (y) => y, roadH: () => 0.58,
    cellQ: (x, y) => [[x + 0.25, y], [x + 1.25, y], [x + 1.25, y + 1], [x + 0.25, y + 1]],
    landCorner: (x, y) => 0.5 + 0.2 * x - 0.1 * y
  };
  vm.createContext(context);
  vm.runInContext(between('    function isWet(', '    function offsetLine('), context);
  const lift = 0.027;
  for (const [x, y, land] of [[2.1, 1.35, 0.735], [2.1, 1.95, 0.675]]) {
    const [, road] = context.rv(x, y, lift);
    assert.ok(Math.abs(road - land - lift) < 1e-9);
  }
  assert.equal(context.rv(3.1, 1.35, lift)[1], 0.58 + lift);
});

test('连续桥跨连接两端道路坡度，内部高度不随落到水底的格子下陷', () => {
  const context = { window: { THREE: { TextureLoader: class {} }, JZG_MAP_DATA: {} } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3/map-models.js'), 'utf8'), context);
  const points = [
    { x: 0, y: 0, h: 0.52 }, { x: 1, y: 0, h: 0.50 }, { x: 2, y: 0, h: 0.11 },
    { x: 4, y: 0, h: 0.65 }, { x: 5, y: 0, h: 0.71 }
  ];
  const offsets = context.window.JZGMapModels.bridgeGradeOffsets(points, [false, true, true, false]);
  assert.equal(offsets[1], 0);
  assert.equal(offsets[3], 0);
  assert.ok(Math.abs(offsets[2] + points[2].h - 0.55) < 1e-6);
  assert.equal(offsets[0], 0);
  assert.equal(offsets[4], 0);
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
    terr: (x, y) => deck.has(x + ',' + y) || base.map[y]?.[x] === 'H' ? 'bridge'
      : base.map[y]?.[x] === '~' ? 'water' : 'land',
    roadH: () => 0, wx: (x) => x, wz: (y) => y,
    cellQ: (x, y) => [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]],
    landCorner: () => 0
  });
  vm.runInContext(between('    function quad(', '    function prism(') +
    between('    var ROADW', '    function nearestRoad(') +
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

test('中街常平仓旁和荆关大桥桥头的省道只有一条连续中线', () => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3/war-base-map.js'), 'utf8'), context);
  const base = context.window.WAR_BASE_MAP;
  Object.assign(context, {
    BASE: base, S: {},
    terr: (x, y) => base.map[y]?.[x] === '~' ? 'water' : 'land'
  });
  vm.runInContext(between('    var ROADW', '    function nearestRoad(') +
    between('    function dryRoadJoin(', '    function resample('), context);
  const roads = context.prepRoads().filter(road => road.kind === 'main');
  for (const [name, left, right, rows] of [
    ['330省道', 62.5, 63.6, [20.5, 20.9, 21.3]],
    ['荆关大桥', 74.8, 75.8, [83.7, 84.0, 84.3]]
  ]) {
    for (const y of rows) {
      const crossing = [];
      for (const road of roads) for (let i = 1; i < road.pts.length; i++) {
        const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i];
        if (y < Math.min(ay, by) || y >= Math.max(ay, by)) continue;
        const x = ax + (bx - ax) * (y - ay) / (by - ay);
        if (x > left && x < right) crossing.push(road);
      }
      assert.equal(crossing.length, 1, `${name} y=${y}`);
      assert.equal(crossing[0].name, name);
    }
  }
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

test('坡地主城以模型实际外廓支撑并跟随地面取高', () => {
  const supports = [];
  const frame = { x: 7, y: 1, z: -3, r: 0.53 };
  const placed = [];
  const context = {
    W: 32, H: 32, window: { JZGMapModels: { landmark: () => 'city', size: () => [12, 4, 10], place: (_, id, f) => placed.push(f) } },
    lmStreet: () => ({ f: frame, w: 4, d: 3.5 }), surfaceHeight: x => x * 0.04, cell: () => null
  };
  vm.createContext(context);
  vm.runInContext(between('    function foundationPoint(', '    function buildLandmarks('), context);
  context.stoneFooting = (_, pose, w, d) => supports.push({ pose, w, d });
  context.buildLandmark({},
    { id: 'city', x: 0, y: 0, w: 4, h: 4, kind: 'capital' });
  assert.equal(supports.length, 1);
  const modelScale = Math.min(placed[0].sx / 12, placed[0].sz / 10);
  assert.ok(Math.abs(supports[0].w - 12 * modelScale * 0.985) < 1e-6);
  assert.ok(Math.abs(supports[0].d - 10 * modelScale * 0.985) < 1e-6);
  assert.equal(supports[0].pose.y, placed[0].y);
  assert.ok(placed[0].y > 0.98 && placed[0].y < 1.08);
});

test('关门两侧的城墙沿同一轴线衔接并留出道路', () => {
  const placed = [];
  const sizes = { CityGate_01_OpenRoad: [14.1,14.01,7.7], CityWall_8m_LOD1: [8,6.17,4.6] };
  const context = {
    window: { JZGMapModels: { size: (id) => sizes[id], place: (_, id, frame) => placed.push({id, ...frame}) } },
    nearestRoad: () => ({ p: [10, 12], t: [1, 0], rd: { w: 0.62, name: '省道' }, d: 0.09 }),
    rv: (x, z, lift) => [x, 0.3 + lift, z], P: { stoneDark: 0x777777 }, box() {}, terr: () => 'road',
    wx: (x) => x, wz: (z) => z
  };
  vm.createContext(context);
  vm.runInContext(between('    function buildCheckpoint(', '    function buildLandmark('), context);
  context.stoneFooting = () => {};
  context.buildCheckpoint({}, { x: 10, y: 12.09, angle: Math.PI / 2, road: '省道' });
  const [gate, left, right] = placed;
  assert.equal(placed.length, 3);
  assert.equal(gate.id, 'CityGate_01_OpenRoad');
  assert.ok(gate.sx * 3.60 / sizes[gate.id][0] > 0.62);
  assert.ok(Math.abs(gate.y + 0.37 * gate.sz / sizes[gate.id][2] - 0.343) < 1e-8);
  assert.equal(left.id, 'CityWall_8m_LOD1');
  assert.equal(right.id, left.id);
  assert.equal(gate.r, Math.PI / 2);
  assert.equal(left.r, gate.r);
  assert.equal(right.r, gate.r);
  assert.ok(Math.abs(left.z + right.z - 2 * gate.z) < 1e-9);
  assert.ok(Math.abs(left.z - gate.z) > gate.sx / 2);
  assert.ok(Math.abs(left.z - gate.z) < (gate.sx + left.sx) / 2);
  placed.length = 0;
  const building = { x: left.x, z: left.z, sx: 1.1, sz: 1.1, r: 0.4 };
  context.buildCheckpoint({}, { x: 10, y: 12.09, angle: Math.PI / 2, road: '省道' }, building);
  assert.equal(placed.length, 2);
  assert.equal(placed[1].z, right.z);
});
