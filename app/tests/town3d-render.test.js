const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const test = require('node:test');
const world = require('../world.js');
const three = require('../public/vendor/three.min.js');
const parcelStyleSource = fs.readFileSync(path.join(__dirname, '../public/map-parcel-style.js'), 'utf8');
const w = world.OLD_W, h = world.OLD_H;
const inRegion = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
const part = world.buildParcels({plots: world.blankPlots()});
const db = { users: [], world: { plots: world.blankPlots(), part } };
for (const p of db.world.plots.filter(p => inRegion(p.x, p.y) && world.canBuy(p.x, p.y)).slice(0, 12)) {
  let a = world.anchorAt(db.world, p.x, p.y);
  a.kind = 'farm'; a.owner = 'test';
}
const plots = [];
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  plots.push(world.plotView(db, db.world.plots[world.index(x, y)], Date.now(), {}, {}));
}
const data = { plots, cfg: { w, h, roads: world.ROADS.filter(r => r.pts.every(([x,y]) => x >= -1 && y >= -1 && x <= w + 1 && y <= h + 1)), landmarks: world.landmarkList().filter(l => inRegion(l.x,l.y)) }};
const noop = () => {};
test('共享地块配色保留经济地图的田块与临街样式', () => {
  const window = {};
  vm.runInNewContext(parcelStyleSource, { window });
  const style = window.JZGParcelStyle;
  for (const [x, y] of [[0, 0], [12, 47], [63, 19], [91, 86], [138, 127]]) {
    const seed = Math.sin((x * 1.7) * 127.1 + (y * 2.3) * 311.7) * 43758.5453;
    const expected = Math.floor((seed - Math.floor(seed)) * style.fieldTones.length);
    assert.equal(style.fieldTone(x, y), style.fieldTones[expected]);
  }
  assert.equal(style.roadsideGround, 0xd9c9a2);
  assert.equal(style.builtFill, 0xd9ccb0);
  assert.equal(style.roadsideFill(true), 0xf0e4c4);
  assert.equal(style.roadsideFill(false), 0xdfd2a6);
  assert.equal(style.boundary(true), 0x8d7a55);
  assert.equal(style.boundary(false), 0xc2ad84);
  const face = [[0, 0.2, 0], [0.9, 0.3, 0.1], [1, 0.4, 1], [0.1, 0.27, 1]];
  const emitted = [];
  const plot = { pid: 5, terrain: 'field', height: 0.2 };
  style.drawTile(face, plot, style.fieldTone(2, 5)[0], (dx, dy) =>
    dy === 0 ? { ...plot, pid: dx === 1 ? 6 : 5 } : null, (...quad) => emitted.push(quad));
  assert.equal(emitted.length, 2, 'only the seam to a different economic plot is drawn');
  assert.equal(emitted[0][0], face[0]);
  assert.ok(emitted[1].slice(0, 4).every(([x, h, z]) => Math.abs(h - style.surfaceHeight(face, x, z) - 0.002) < 0.002));
});

function node(width, height) {
  const events = {};
  return { events, children: [], style: { setProperty: noop }, classList: { toggle: noop, add: noop, remove: noop },
    appendChild(ch) { this.children.push(ch); ch.parentNode = this; }, querySelector: () => null,
    addEventListener(key, fn) { events[key] = fn; }, setAttribute: noop, remove: noop,
    getBoundingClientRect: () => ({ width, height, top: 0, left: 0, bottom: height }),
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: noop }), fillRect: noop }) };
}
for (const mobile of [true,false]) test(mobile ? '3D 手机：分组剔除、更新与错误恢复提示' : '3D 桌面：同场景与更新兼容', () => {
  let renders = 0, ready = 0, errors = 0, firstVerts = 0, scene;
  const raf = [];
  const timers = []; const el = node(mobile ? 390 : 1440, mobile ? 844 : 900);
  class WebGLRenderer {
    constructor() { this.shadowMap = {}; this.debug = {}; }
    setSize() {} setPixelRatio() {}
    render(s) {
      scene = s;
      renders++;
      if (renders === 1) { s.updateMatrixWorld(true); arguments[1].updateMatrixWorld(true); }
      if (renders === 1) scene.traverse(o => {
        if (o.isMesh && o.geometry) firstVerts += o.geometry.attributes.position.count;
      });
    }
  }
  const ctx = { console, THREE: { ...three, TextureLoader: class { load() { return new three.Texture(); } }, WebGLRenderer }, navigator: { userAgent: mobile ? 'iPhone' : 'Desktop' }, location: { search: '' },
    localStorage: { getItem: () => '1', setItem: noop }, matchMedia: () => ({ matches: mobile }),
    document: { createElement: () => node(0,0), querySelector: () => null }, window: null,
    setTimeout: fn => timers.push(fn), clearTimeout: noop, setInterval: noop, requestAnimationFrame: fn => { raf.push(fn); return raf.length; }, cancelAnimationFrame: noop, performance };
  ctx.window = ctx;
  ctx.atob = atob;
  vm.createContext(ctx);
  for (const name of ['econ-model-data.js', 'map-models.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3', name), 'utf8'), ctx);
  }
  for (const name of ['map-lighting.js', 'terrain.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', name), 'utf8'), ctx);
  }
  vm.runInContext(parcelStyleSource, ctx);
  let source=fs.readFileSync(path.join(__dirname,'../public/town3d.js'),'utf8');
  source=source.replace('window.Town3D = Town3D;',
    'window.__state = S; window.__parcelBox = pbox; window.__pickCell = gridCellAt; window.__placeOnGround = placeOnGround; ' +
    'window.__pickPlotAt = pickPlotAt; window.__vacantHouse = vacantHouse; ' +
    'window.__frontEdge = frontEdge; window.__frameFor = frameFor; window.__roadGap = roadGap; ' +
    'window.__plotSurface = plate; window.__cellQuad = cellQ; window.__groundY = groundY; window.__groundFace = groundFace; ' +
    'window.__selectLandmark = selectLm; window.__landmarkFrame = lmFrame; window.Town3D = Town3D;');
  vm.runInContext(source,ctx);
  const app = ctx.Town3D;
  const initialWeather = mobile ? 'rain' : 'sun';
  assert.equal(app.init({
    el, onPick: noop, onLandmark: noop, onError: () => errors++,
    onReady() {
      app.setWeather(initialWeather);
      ready++;
    }
  }), true);
  app.setWorld(data, 'test');
  app.setWorld(data, 'test');  // 数据轮询在初次建模中到了
  assert.equal(ready, 0); assert.equal(renders, 0);
  let batches = 0;
  while (timers.length) { assert.ok(batches++ < 1000, '建模批次应结束'); timers.shift()(); }
  assert.equal(ready, 1); assert.equal(errors, 0); assert.equal(renders, 1);
  assert.equal(ctx.__state.wx, initialWeather);
  assert.equal(ctx.__state.wxObj?.userData.kind, mobile ? 'rain' : undefined);
  const streetLots = plots.filter(c => c.anchor && c.terrain === 'lot');
  assert.ok(streetLots.every(lot => lot.n >= 2));
  let straight = 0;
  for (const lot of streetLots) {
    const box = ctx.__parcelBox(lot);
    if (!box.street) continue;
    straight++;
    const [a, b, c] = box.q;
    const tangent = [b[0] - a[0], b[1] - a[1]];
    const side = [c[0] - b[0], c[1] - b[1]];
    assert.ok(Math.abs(tangent[0] * side[0] + tangent[1] * side[1]) < 1e-8);
    const picked = ctx.__pickCell(box.X, box.Z);
    assert.equal(plots[picked.y * w + picked.x]?.pid, lot.pid);
  }
  assert.ok(straight >= streetLots.length * 0.95, '路口外的临街地块应按矩形排列');
  const transition = streetLots.find(lot => !lot.owner && ctx.__parcelBox(lot).street && plots.some(c =>
    c.terrain === 'field' && !c.owner && Math.abs(c.x - lot.x) + Math.abs(c.y - lot.y) === 1));
  assert.ok(transition, 'fixture includes a street plot next to the fields');
  const surfaces = [];
  ctx.__plotSurface({ tri: (a, b, c) => surfaces.push([a, b, c]) }, transition,
    transition.x, transition.y, ctx.__groundY(transition.x, transition.y), 0xdfd2a6);
  const flatArea = (polygon, zIndex) => Math.abs(polygon.reduce((sum, p, i) => {
    const next = polygon[(i + 1) % polygon.length];
    return sum + p[0] * next[zIndex] - p[zIndex] * next[0];
  }, 0)) / 2;
  const painted = surfaces.reduce((sum, triangle) => sum + flatArea(triangle, 2), 0);
  assert.ok(painted > surfaces.slice(0, 2).reduce((sum, triangle) => sum + flatArea(triangle, 2), 0),
    'the frontage has an inset plot surface and a separate earthen edge');
  assert.ok(Math.abs(painted - flatArea(ctx.__cellQuad(transition.x, transition.y), 1)) < 1e-8,
    'frontage fill reaches the surveyed boundary beyond the fitted building rectangle');
  app.select(transition.x, transition.y);
  const selected = plots.filter(c => c.pid === transition.pid);
  const [outline, highlight] = ctx.__state.sel.children;
  const fill = highlight.geometry.attributes.position;
  assert.equal(fill.count, 6 * selected.length, 'highlight covers the same deed cells as the surface');
  assert.ok(outline.material.depthTest && highlight.material.depthTest, 'buildings and roads occlude selection');
  assert.ok(outline.material.opacity < 0.8 && highlight.material.opacity <= 0.06, 'selections leave terrain readable');
  for (const [i, c] of selected.entries()) {
    assert.ok(Math.abs(fill.getY(i * 6) - ctx.__groundFace(c.x, c.y, 0.015)[0][1]) < 1e-6, 'fill is draped onto the parcel');
  }
  const landmark = data.cfg.landmarks.find(site => site.w > 1 && site.h > 1);
  assert.ok(landmark);
  ctx.__selectLandmark(landmark);
  assert.equal(ctx.__state.sel.children[1].geometry.attributes.position.count, 6 * landmark.w * landmark.h,
    'landmark highlights use individual ground cells instead of a raised plate');
  app.select(-1, -1);

  if (!mobile) {
    const distances = [];
    let shoulderPoints = 0;
    for (const lot of streetLots.filter(c => !c.owner)) {
      const edge = ctx.__frontEdge(ctx.__parcelBox(lot));
      if (edge?.road?.rd.kind !== 'old') continue;
      const batch = { tri: noop };
      ctx.__vacantHouse(batch, lot);
      const pose = batch.models?.get('streetfront')?.[0];
      if (!pose) continue;
      const [width, , depth] = ctx.JZGMapModels.size('streetfront');
      const sample = (u, v) => new three.Vector3(u * width, 0, v * depth).applyMatrix4(pose);
      const front = sample(0, 0.5);
      distances.push(ctx.__roadGap([front.x + w / 2, front.z + h / 2]));
      for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0, 0.5], [-0.5, 0.5], [0.5, 0.5]]) {
        const p = sample(u, v), hit = ctx.__pickPlotAt(p.x, p.z), raw = ctx.__pickCell(p.x, p.z);
        assert.ok(ctx.__roadGap([p.x + w / 2, p.z + h / 2]) >= 0.045, `streetfront ${lot.pid} clears the road`);
        assert.equal(plots[hit.y * w + hit.x]?.pid, lot.pid, `streetfront ${lot.pid} picks its own parcel`);
        if (plots[raw.y * w + raw.x]?.terrain === 'road') shoulderPoints++;
      }
    }
    assert.ok(distances.length >= 16 && distances.filter(gap => gap <= 0.19).length / distances.length >= 0.75,
      'rendered buildings follow the common curb line on the old street');
    assert.ok(shoulderPoints > 0, 'fixture exercises picking buildings on the dry verge');

    // 宫庙会馆等主要地标占 2×2，不再被压成微缩模型
    for (const id of ['shanshan', 'yuwang', 'wanshou', 'pinglang', 'henan', 'chenghuang']) {
      const lm = data.cfg.landmarks.find(site => site.id === id);
      const pose = ctx.__state.landmarkFrames[id];
      assert.ok(lm && lm.w === 2 && lm.h === 2 && pose && Math.min(pose.sx, pose.sz) >= 1.3, id);
    }

    const enlarged = [];
    for (const site of data.cfg.landmarks) {
      const size = ctx.JZGMapModels.size(ctx.JZGMapModels.landmark(site.id));
      if (!size) continue;
      const original = ctx.__landmarkFrame(site), pose = ctx.__state.landmarkFrames[site.id];
      const scale = Math.min(pose.sx / size[0], pose.sz / size[2]);
      const initial = Math.min(original.sx / size[0], original.sz / size[2]);
      assert.ok(scale >= initial - 1e-7);
      if (scale < initial * 1.03) continue;
      enlarged.push([site.id, +((scale / initial) ** 2).toFixed(2)]);
      for (const [u, v] of [[-0.5, -0.5], [-0.5, 0.5], [0.5, -0.5], [0.5, 0.5], [0, 0.5]]) {
        const x = pose.x + Math.cos(pose.r) * u * size[0] * scale + Math.sin(pose.r) * v * size[2] * scale;
        const z = pose.z - Math.sin(pose.r) * u * size[0] * scale + Math.cos(pose.r) * v * size[2] * scale;
        const picked = ctx.__pickCell(x, z);
        assert.ok(picked.x >= site.x && picked.y >= site.y && picked.x < site.x + site.w &&
          picked.y < site.y + site.h && ctx.__roadGap([x + w / 2, z + h / 2]) > 0.045, site.id);
      }
    }
    assert.ok(enlarged.length >= 3);
    if (process.env.WAR_LAYOUT_AUDIT === '1') console.log('Economic NPC enlargement', JSON.stringify(enlarged));
  }

  const village = streetLots.map(lot => {
    const box = ctx.__parcelBox(lot);
    return { box, edge: ctx.__frontEdge(box) };
  }).filter(({ edge }) => edge?.road?.rd.name === '魏村巷');
  const toCurb = village.map(({ box, edge }) => {
    const f = ctx.__frameFor(box, edge, 0.05);
    if (!f) return Infinity;
    return ctx.__roadGap([f.x + w / 2 + Math.sin(f.r) * f.d / 2, f.z + h / 2 + Math.cos(f.r) * f.d / 2]);
  });
  assert.ok(village.length > 0 && toCurb.filter(gap => gap >= 0 && gap <= 0.20).length >= village.length * 0.8,
    '魏村巷沿街门面贴近同一条路缘');
  const dryFrontage = streetLots.flatMap(lot => [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([dx, dy], side) => ({
    lot, side, road: plots[(lot.y + dy) * w + lot.x + dx]
  }))).filter(({ lot, road }) => road?.terrain === 'road' &&
    ctx.__groundY(lot.x, lot.y) !== ctx.__groundY(road.x, road.y));
  assert.ok(dryFrontage.some(({ lot, road, side }) => {
    const A = ctx.__groundFace(lot.x, lot.y, 0), B = ctx.__groundFace(road.x, road.y, 0);
    return Math.abs(A[side][1] - B[(side + 3) % 4][1]) < 1e-7 &&
      Math.abs(A[(side + 1) % 4][1] - B[(side + 2) % 4][1]) < 1e-7;
  }), 'sloping dry frontage shares road-edge heights instead of raising a grid-cell wall');

  const frontage = streetLots.map(c => ctx.__parcelBox(c)).find(box => box.street?.d > 0.5);
  const size = ctx.JZGMapModels.size('streetfront');
  const face = { x: frontage.X, y: frontage.top, z: frontage.Z, r: frontage.street.r, sx: size[0] * 0.23 / size[2], sz: 0.42 };
  const direction = [Math.sin(face.r), Math.cos(face.r)];
  const front = [face.x + direction[0] * face.sz / 2, face.z + direction[1] * face.sz / 2];
  const depth = size[2] * Math.min(face.sx / size[0], face.sz / size[2]);
  const foundation = [];
  assert.ok(depth < face.sz, '场景应覆盖等比缩放后进深不足的模型');
  assert.ok(ctx.__placeOnGround({ tri: (a, b, c) => foundation.push(a, b, c) }, 'streetfront', face, 0.019, true));
  assert.ok(Math.hypot(face.x + direction[0] * depth / 2 - front[0], face.z + direction[1] * depth / 2 - front[1]) < 1e-8);
  for (const p of foundation) {
    const along = (p[0] - face.x) * direction[0] + (p[2] - face.z) * direction[1];
    assert.ok(Math.abs(along) <= depth / 2 + 1e-8, '石基留在建筑脚下');
  }
  const nextLandscapeFrame = raf[raf.length - 1];
  nextLandscapeFrame(); raf[raf.length - 1]();
  while (timers.length) timers.shift()();
  if (!mobile) {
    const sites = streetLots.filter(c => !c.owner).map(lot => {
      const box = ctx.__parcelBox(lot), edge = ctx.__frontEdge(box);
      return { lot, road: edge?.road?.rd,
        layout: box.frontage && ctx.__frameFor(box, edge, 0.05, { fullDepth: true }) };
    }).filter(site => site.layout);
    const adjoiningLarge = small => sites.find(large => {
      return large.road === small.road && large.lot.n > small.lot.n && large.layout.w * large.layout.d > small.layout.w * small.layout.d * 1.45 && large.layout.w > 1.2 && large.layout.d > 0.75 &&
        Math.cos(large.layout.r - small.layout.r) > 0.98 &&
        Math.hypot(large.layout.x - small.layout.x, large.layout.z - small.layout.z) < 4;
    });
    const small = sites.find(site => site.lot.n >= 2 && adjoiningLarge(site));
    assert.ok(small, 'fixture has a small and a large building site along the same side of a road');
    const large = adjoiningLarge(small);
    const buildings = [
      { site: small, shop: 'home', bld: 'house', look: 0 },
      { site: large, shop: 'workshop', bld: 'workshop', look: 4 }
    ];
    const getFrame = ({ x, y }) => ctx.__state.bframes[x + ',' + y];
    const frontageError = (pose, layout) => {
      const advance = (pose.x - layout.x) * Math.sin(layout.r) + (pose.z - layout.z) * Math.cos(layout.r);
      return Math.abs(advance + (pose.d - layout.d) / 2);
    };
    const previewed = buildings.map(({ site, ...shape }) => {
      app.preview(site.lot.x, site.lot.y, shape);
      const pose = getFrame(site.lot);
      assert.ok(pose && pose.r === site.layout.r && frontageError(pose, site.layout) < 1e-8,
        'each asset lines up its actual footprint with the shared street frontage');
      return { ...pose };
    });
    assert.ok(previewed[1].w * previewed[1].d > previewed[0].w * previewed[0].d * 1.25, 'the wider parcel can carry a larger building');
    app.preview(0, 0, null);
    while (timers.length) timers.shift()();
    const built = { ...data, plots: plots.map(c => {
      const candidate = buildings.find(({ site }) => c.pid === site.lot.pid);
      if (!candidate) return c;
      const { shop, bld, look } = candidate;
      return { ...c, owner: 'test', kind: 'shop', shop, bld, look };
    }) };
    app.setWorld(built, 'test');
    for (const [i, { site }] of buildings.entries()) assert.deepEqual({ ...getFrame(site.lot) }, previewed[i]);
    app.preview(small.lot.x, small.lot.y, { shop: 'home', bld: 'house', look: 5 });
    assert.ok(frontageError(getFrame(small.lot), small.layout) < 1e-8, 'changing the model keeps the same frontage');
    // 扭曲边缘的多格腹地地块（如 58,36）按最大内切矩形布楼，不得退化成 0.48 碎屋
    const warpedField = plots.find(c => c.anchor && c.x === 58 && c.y === 36);
    assert.ok(warpedField && warpedField.n >= 4);
    app.preview(58, 36, { shop: 'yard', bld: 'yard', look: 4, n: warpedField.n });
    const warpedPose = getFrame(warpedField);
    assert.ok(warpedPose && Math.min(warpedPose.w, warpedPose.d) >= 1.4, 'warped multi-cell field keeps full building size');
    app.preview(0, 0, null);
    while (timers.length) timers.shift()();
    app.setWorld(data, 'test');
  }
  let meshes = 0, verts = 0;
  scene.traverse(o => { if (o.isMesh && o.geometry) { meshes++; verts += o.geometry.attributes.position.count; }});
  assert.ok(verts > 90000); assert.ok(meshes > 20); assert.ok(verts > firstVerts);
  assert.doesNotThrow(() => app.setWorld(data, 'test'));
  const cam=ctx.__state.cam; cam.updateMatrixWorld(true); scene.updateMatrixWorld(true);
  const fr=new three.Frustum().setFromProjectionMatrix(new three.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)); let submitted=0,instances=0; scene.traverse(o=>{if(o.isMesh){if(o.isInstancedMesh) instances+=o.count;if(!o.frustumCulled || fr.intersectsObject(o))submitted+=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)*(o.isInstancedMesh?o.count:1);}});
  // 近景不应仍提交全镇；树木实例仍保留，不靠删除模型过关。
  assert.ok(submitted < 700000, '近景应剔除镜头外的大部分模型');
  assert.ok(instances > 2000, '保留远山树林');
  const chunks = ctx.__state.chunks;
  const meshesBefore = Object.fromEntries(Object.entries(chunks).map(([key,ch]) => [key,ch.mesh]));
  app.setWorld(data, 'test');
  for (const key of Object.keys(chunks)) assert.equal(chunks[key].mesh, meshesBefore[key], '无变化不重建');
  const changed = plots.find(p => p.owner === 'test');
  changed.title = '更新后的田地';
  app.setWorld(data, 'test');
  const changedKey = Math.floor(changed.x / 8) * 8 + ',' + Math.floor(changed.y / 8) * 8;
  assert.notEqual(chunks[changedKey].mesh, meshesBefore[changedKey], '变动地块及时重建');
  for (const key of Object.keys(chunks)) if (key !== changedKey) assert.equal(chunks[key].mesh, meshesBefore[key], '无关地块不重建');
  delete changed.title;
  app.setWeather('snow');
  assert.equal(ctx.__state.wxObj?.userData.kind, 'snow');
  app.setWeather('unknown');
  assert.equal(ctx.__state.wx, 'snow');
  app.setWeather('cloud');
  assert.equal(ctx.__state.wx, 'cloud');
  assert.equal(ctx.__state.wxObj, null);
  el.children[0].events.webglcontextlost();
  assert.equal(errors, 1);
});
