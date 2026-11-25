'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const scene = fs.readFileSync(path.join(__dirname, '../public/war-v3/war-scene.js'), 'utf8');
const drape = scene.slice(scene.indexOf('    function parcelBoundary('), scene.indexOf('    var parcelGround ='));

async function loadLayout() {
  const T = require('../public/vendor/three.min.js');
  const ctx = vm.createContext({ THREE: { ...T, TextureLoader: class {} }, navigator: { userAgent: '' },
    URLSearchParams, location: { search: '' }, localStorage: { getItem: () => null }, atob });
  ctx.window = ctx;
  const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
  for (const file of ['terrain.js', 'map-parcel-style.js', 'war-v3/war-base-map.js', 'war-v3/war-data.js',
    'war-v3/war-model-data.js', 'war-v3/map-models.js']) vm.runInContext(read(file), ctx);
  // Use the same placement and road geometry the map renders, without creating a WebGL context.
  const marker = '    var activeRegion =';
  assert.ok(scene.includes(marker));
  vm.runInContext(scene.replace(marker, `    buildWarp();
    return { cell, pbox, plotBuilding, building, buildLandmark, roadGap, nearestRoad, parcelBoundary, foundationPoint,
      insideConvexPolygon, pickParcelAt, footprintsOverlap, economicParcelTile, eachParcelCell,
      renderParcels() { S.staticGroup = new T.Group(); addParcelGround(); } };
${marker}`), ctx);
  const canvas = { dataset: {} };
  return { ctx, canvas, layout: await ctx.WAR_SCENE.createApp({ canvas }) };
}

const polygonArea = q => Math.abs(q.reduce((area, p, i) => {
  const next = q[(i + 1) % q.length];
  return area + p[0] * next[1] - p[1] * next[0];
}, 0)) / 2;

test('全图逐栋核对实际模型占地、建筑边线和临街净距', async () => {
  const { ctx, layout } = await loadLayout();
  const base = ctx.WAR_BASE_MAP;
  const assets = ctx.JZGMapModels, place = assets.place;
  const summary = [];
  const streetBuildings = Object.entries(base.streetBuildings).map(([pid, shop]) => ({ pid: Number(pid), shop, scenery: true }));
  assert.ok(streetBuildings.length > 0);
  for (const plot of base.presetPlots.concat(base.npcPlots, streetBuildings)) {
    const models = [];
    assets.place = (batch, id, frame, pickTarget) => {
      const size = assets.size(id);
      const scale = Math.min(frame.sx / size[0], frame.sz / size[2]);
      models.push({ id, ...frame, width: frame.fitWidth ? frame.sx : size[0] * scale,
        depth: frame.fitWidth ? frame.sz : size[2] * scale, pickTarget });
      return place(batch, id, frame, pickTarget);
    };
    const cell = layout.cell(plot.pid % base.w, Math.floor(plot.pid / base.w));
    const c = layout.plotBuilding(cell);
    if (plot.scenery) {
      assert.ok(cell.buildable && !cell.owner && c.npc && c.shop === plot.shop && base.streetAxes[plot.pid]);
      const built = { ...cell, owner: 'player', shop: 'camp' };
      assert.equal(layout.plotBuilding(built), built, 'the player building replaces the street scenery');
    }
    const bx = layout.pbox(c), boundary = layout.parcelBoundary(bx);
    const batch = { tri() {}, add() {} };
    layout.building(batch, c, bx);
    assert.ok(models.length, `${plot.name} (${plot.pid}) is rendered`);
    const area = models.reduce((sum, item) => sum + item.width * item.depth, 0);
    let minGap = Infinity, outside = 0;
    for (const model of models) {
      assert.deepEqual([model.pickTarget.x, model.pickTarget.y], [c.x, c.y]);
      for (const [mx, mz] of [[-0.5, -0.5], [0, -0.5], [0.5, -0.5], [0.5, 0], [0.5, 0.5], [0, 0.5], [-0.5, 0.5], [-0.5, 0]]) {
        const [x, z] = layout.foundationPoint(model, mx * model.width, mz * model.depth);
        const px = x + base.w / 2, pz = z + base.h / 2;
        if (!layout.insideConvexPolygon(px, pz, boundary)) outside++;
        minGap = Math.min(minGap, layout.roadGap([px, pz]));
      }
    }
    const primary = models[0];
    const front = layout.foundationPoint(primary, 0, primary.depth / 2);
    const gap = layout.roadGap([front[0] + base.w / 2, front[1] + base.h / 2]);
    summary.push({ name: plot.name, kind: plot.shop, x: c.x, y: c.y, pid: plot.pid, count: models.length,
      width: +primary.width.toFixed(3), depth: +primary.depth.toFixed(3), gap: +gap.toFixed(3),
      area: +polygonArea(boundary).toFixed(3), fill: +(area / polygonArea(boundary)).toFixed(3),
      minGap: +minGap.toFixed(3), outside });
  }
  if (process.env.WAR_LAYOUT_AUDIT === '1') {
    console.log(JSON.stringify(summary));
  }
  assert.deepEqual(summary.filter(item => item.outside || item.minGap < 0.045), [],
    'all asset footprints fit inside the visible lot and clear the prepared roads');
  const fills = summary.map(item => item.fill).sort((a, b) => a - b);
  assert.ok(fills[Math.floor(fills.length / 2)] >= 0.30);
  assert.ok(fills.filter(fill => fill < 0.20).length < summary.length * 0.16);
  const tower = summary.find(item => item.name === '中街望楼');
  const granary = summary.find(item => item.name === '中街常平仓');
  const patrol = summary.find(item => item.name === '中街巡防营');
  assert.ok(patrol.fill >= 0.31);
  assert.equal(summary.filter(item => Math.min(item.width, item.depth) < 0.42).length, 0,
    'no street building collapses into a microscopic sliver');
  assert.ok(summary.filter(item => Math.min(item.width, item.depth) < 0.50).length <= summary.length * 0.03);
  assert.ok(tower.width >= 0.68 && tower.depth >= 0.61 && tower.count === 2);
  assert.ok(granary.width >= 0.78 && granary.depth >= 0.62);
  const bridge = base.landmarks.find(lm => lm.id === 'qiaotou_fort').checkpoint;
  assert.ok(summary.filter(item => Math.hypot(item.x - bridge.x, item.y - bridge.y) < 5).length >= 3);
});

test('玩家营建按路缘定门面，狭窄路口按实际净距收进', async () => {
  const { ctx, layout } = await loadLayout();
  const base = ctx.WAR_BASE_MAP, assets = ctx.JZGMapModels;
  const models = [];
  assets.place = (_, id, frame) => {
    const size = assets.size(id);
    const scale = Math.min(frame.sx / size[0], frame.sz / size[2]);
    models.push({ ...frame, width: size[0] * scale, depth: size[2] * scale });
    return true;
  };
  const buildableStreet = base.playerPlots
    .filter(p => base.streetAxes[p.pid] && base.parcelFrames[p.pid])
    .map(p => {
      const c = layout.cell(p.pid % base.w, Math.floor(p.pid / base.w));
      const bx = layout.pbox(c);
      const [ox, oz, tx, tz, side, half] = bx.streetAxis;
      const frame = base.parcelFrames[p.pid];
      const fIdx = base.fronts[p.pid];
      const a = frame[fIdx], b = frame[(fIdx + 1) % 4];
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const curbGap = side * (tx * (mz - oz) - tz * (mx - ox)) - half;
      const frontLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return { pid: p.pid, axisKey: JSON.stringify(base.streetAxes[p.pid]), curbGap, frontLen, c, bx };
    });
  const byAxis = new Map();
  for (const item of buildableStreet) {
    if (Math.abs(item.curbGap - 0.115) > 0.002 || item.frontLen < 0.85) continue;
    if (!byAxis.has(item.axisKey)) byAxis.set(item.axisKey, []);
    byAxis.get(item.axisKey).push(item);
  }
  let neighboring = null;
  for (const group of byAxis.values()) {
    for (let i = 0; i < group.length && !neighboring; i++) {
      for (let j = i + 1; j < group.length && !neighboring; j++) {
        const d = Math.hypot(group[i].c.x - group[j].c.x, group[i].c.y - group[j].c.y);
        if (d <= 3.5) neighboring = [group[i].pid, group[j].pid];
      }
    }
    if (neighboring) break;
  }
  assert.ok(neighboring, 'found two neighboring curb-aligned buildable street parcels on the same axis');
  assert.deepEqual(base.streetAxes[neighboring[0]], base.streetAxes[neighboring[1]]);
  const tightCorner = buildableStreet.find(item => !neighboring.includes(item.pid) && item.curbGap > 0.20)
    || buildableStreet.find(item => !neighboring.includes(item.pid));
  assert.ok(tightCorner, 'found a setback corner buildable street parcel');
  const choices = ctx.WAR_DATA.BUILD_CATALOG.filter(item => !item.cityOnly);
  for (const pid of [...neighboring, tightCorner.pid]) {
    const c = layout.cell(pid % base.w, Math.floor(pid / base.w));
    assert.ok(c.buildable);
    const bx = layout.pbox(c), outline = layout.parcelBoundary(bx);
    const [ox, oz, tx, tz, side, half] = bx.streetAxis;
    const widths = [];
    for (const { id } of choices) {
      models.length = 0;
      layout.building({ tri() {}, add() {} }, { ...c, npc: false, shop: id }, bx);
      const main = models[0];
      assert.ok(main, id);
      widths.push(main.width);
      if (neighboring.includes(pid)) {
        const [x, z] = layout.foundationPoint(main, 0, main.depth / 2);
        const gap = side * (tx * (z + base.h / 2 - oz) - tz * (x + base.w / 2 - ox)) - half;
        assert.ok(Math.abs(gap - 0.115) < 0.002, `${id} follows the shared curb line on ${pid}`);
      }
      for (const model of models) {
        for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
          const [x, z] = layout.foundationPoint(model, u * model.width, v * model.depth);
          const px = x + base.w / 2, pz = z + base.h / 2;
          assert.ok(layout.insideConvexPolygon(px, pz, outline) && layout.roadGap([px, pz]) >= 0.045, `${id} fits ${pid}`);
        }
      }
    }
    if (neighboring.includes(pid)) assert.ok(Math.max(...widths) - Math.min(...widths) > 0.02);
  }
});

test('全图按显示地界命中锚格，路面与地块缝隙不抢选', async () => {
  const { ctx, layout, canvas } = await loadLayout();
  const base = ctx.WAR_BASE_MAP;
  const all = () => true;
  layout.renderParcels();
  const pids = [...new Set(base.part)].filter(pid => pid >= 0);
  assert.equal(+canvas.dataset.parcelCount, pids.length);
  const outlines = [];
  for (const pid of pids) {
    const c = layout.cell(pid % base.w, Math.floor(pid / base.w));
    const tile = layout.economicParcelTile(c);
    assert.equal(tile.pid, pid);
    assert.equal(tile.fieldId, base.economyParcelIds[pid] ?? pid);
    layout.eachParcelCell(c, (_, boundary) => outlines.push([c, boundary]));
  }
  for (const [c, boundary] of outlines) {
    const mid = boundary.reduce((p, q) => [p[0] + q[0] / boundary.length, p[1] + q[1] / boundary.length], [0, 0]);
    if (layout.roadGap(mid) < 0) {
      assert.equal(layout.pickParcelAt(...mid, all), null);
    } else {
      assert.equal(layout.pickParcelAt(...mid, all)?.pid, c.pid, 'visible parcel ' + c.pid);
      for (const corner of boundary) {
        const near = corner.map((v, i) => v * 0.95 + mid[i] * 0.05);
        if (layout.roadGap(near) >= 0) assert.equal(layout.pickParcelAt(...near, all)?.pid, c.pid);
      }
    }
  }
  const warehouse = base.presetPlots.find(p => p.name === '中街常平仓');
  const road = layout.nearestRoad(warehouse.ax + 0.5, warehouse.ay + 0.5);
  assert.equal(layout.pickParcelAt(...road.p, all), null);

  const face = [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]];
  const plot = { pid: 1, fieldId: 1, terrain: 'field', height: 0 };
  const seamWith = other => {
    const quads = [];
    ctx.JZGParcelStyle.drawTile(face, plot, 0xc3cf8e, (dx, dz) => dx === 1 && dz === 0 ? other : null,
      (a, b, c, d, color) => quads.push({ inset: 1 - c[0], color }));
    return quads[1];
  };
  const subdivision = seamWith({ ...plot, pid: 2 });
  const field = seamWith({ ...plot, pid: 2, fieldId: 2 });
  assert.ok(subdivision.inset > 0 && field.inset > subdivision.inset * 2);
  assert.equal(field.color, ctx.JZGParcelStyle.boundary(true));
});

test('桥头关的门洞沿通行道路，实际关楼与桥头建筑不重叠', async () => {
  const { ctx, layout } = await loadLayout();
  const base = ctx.WAR_BASE_MAP, assets = ctx.JZGMapModels;
  const sizeOf = (id, frame) => {
    const [w, , d] = assets.size(id);
    const scale = Math.min(frame.sx / w, frame.sz / d);
    return { ...frame, sx: frame.fitWidth ? frame.sx : w * scale, sz: frame.fitWidth ? frame.sz : d * scale };
  };
  const placements = [];
  assets.place = (_, id, frame, target) => { placements.push({ id, frame: sizeOf(id, frame), target }); return true; };
  for (const lm of base.landmarks.filter(item => item.checkpoint)) {
    placements.length = 0;
    layout.buildLandmark({ tri() {}, add() {} }, lm);
    const gate = placements.find(item => item.id === 'CityGate_01_OpenRoad');
    assert.ok(gate, lm.name);
    assert.deepEqual([gate.target.x, gate.target.y], [lm.x, lm.y]);
    const road = layout.nearestRoad(gate.frame.x + base.w / 2, gate.frame.z + base.h / 2);
    assert.equal(road.rd.name, lm.checkpoint.road);
    assert.ok(road.d < 0.05);
    assert.ok(gate.frame.sx * 3.6 / assets.size(gate.id)[0] >= road.rd.w + 0.12);
    const compound = placements.find(item => item.id !== gate.id && item.id !== 'CityWall_8m_LOD1');
    if (compound) assert.ok(!placements.slice(0, -1).some(item => layout.footprintsOverlap(item.frame, compound.frame)));
  }
});

test('临街地表覆盖地块后缘并在路肩处收边', () => {
  const ctx = vm.createContext({ insetQ: q => q });
  vm.runInContext(drape, ctx);
  const tx = 1 / Math.hypot(1, 0.4);
  const tz = 0.4 * tx;
  const box = {
    ax: 1, ay: 1, pw: 2, ph: 2,
    q: [[1.28, 1.96], [1.93, 1.96], [1.93, 2.52], [1.28, 2.52]],
    streetAxis: [0, 0.35, tx, tz, 1, 0.16]
  };
  const outline = Array.from(ctx.parcelBoundary(box), point => [...point]);
  assert.equal(outline.length, 5, '斜路跨过一个角，不会将整块地压缩到建筑摆放区');
  assert.ok(outline.some(([x, z]) => x === 1 && z === 3));
  assert.ok(outline.some(([x, z]) => x === 3 && z === 3));
  assert.ok(outline.every(([x, z]) => x >= 1 && x <= 3 && z >= 1 && z <= 3 &&
    tx * (z - 0.35) - tz * x >= 0.225 - 1e-8));
  const area = outline.reduce((sum, [x, z], i) => {
    const next = outline[(i + 1) % outline.length];
    return sum + x * next[1] - z * next[0];
  }, 0) / 2;
  assert.ok(area > 3.15 && area < 4);
});

test('全图临街地界覆盖各自的建筑区，高亮转角不越界', () => {
  const ctx = vm.createContext({ window: {}, insetQ: q => q });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3/war-base-map.js'), 'utf8'), ctx);
  vm.runInContext(drape, ctx);
  const base = ctx.window.WAR_BASE_MAP;
  const boxes = new Map();
  for (const [i, pid] of base.part.entries()) {
    if (pid < 0) continue;
    const x = i % base.w, y = Math.floor(i / base.w);
    const b = boxes.get(pid) || [x, y, x, y];
    boxes.set(pid, [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]);
  }
  const contains = (polygon, [x, z]) => polygon.every(([ax, az], i) => {
    const [bx, bz] = polygon[(i + 1) % polygon.length];
    return (bx - ax) * (z - az) - (bz - az) * (x - ax) >= -1e-6;
  });
  for (const [pid, streetAxis] of Object.entries(base.streetAxes)) {
    const [ax, ay, x, y] = boxes.get(Number(pid));
    const q = base.parcelFrames[pid];
    const outline = ctx.parcelBoundary({ ax, ay, pw: x - ax + 1, ph: y - ay + 1, q, streetAxis });
    assert.ok(outline.length >= 3 && q.every(p => contains(outline, p)), `plot ${pid} contains its building frame`);
    const inset = ctx.joinedParcelInset(outline, 0.032);
    assert.ok(inset.every(p => contains(outline, p)), `plot ${pid} selection is inset`);
  }
});

test('地界跟随真实路侧地形并从河道中裁掉', () => {
  const ctx = {
    W: 3, H: 1,
    terr: x => x === 1 ? 'water' : 'lot',
    cellQ: (x, z) => [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]],
    landCorner: (x, z) => x * 0.3 + z * 0.5,
    wx: x => x,
    wz: z => z
  };
  vm.createContext(ctx);
  vm.runInContext(drape, ctx);
  const triangles = [];
  ctx.drapeParcel({ tri: (a, b, c) => triangles.push([a, b, c]) },
    [[0.19, 0.13], [2.87, 0.15], [2.83, 0.78], [0.22, 0.87]], 0xa79d60, 0.016);
  const onLeftBank = triangle => triangle.every(p => p[0] <= 1 + 1e-8);
  const onRightBank = triangle => triangle.every(p => p[0] >= 2 - 1e-8);
  assert.ok(triangles.some(onLeftBank), 'left bank is drawn');
  assert.ok(triangles.some(onRightBank), 'right bank is drawn');
  for (const [a, b, c] of triangles) {
    assert.ok(onLeftBank([a, b, c]) || onRightBank([a, b, c]));
    for (const [x, y, z] of [a, b, c]) assert.ok(Math.abs(y - (0.3 * x + 0.5 * z + 0.016)) < 1e-8);
    assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) >= -1e-8,
      'parcel surface faces upward');
  }
});
