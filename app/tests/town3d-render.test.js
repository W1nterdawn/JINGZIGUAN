const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const test = require('node:test');
const world = require('../world.js');
const three = require('../public/vendor/three.min.js');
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
    setTimeout: fn => timers.push(fn), setInterval: noop, requestAnimationFrame: fn => { raf.push(fn); return raf.length; }, cancelAnimationFrame: noop, performance };
  ctx.window = ctx;
  ctx.atob = atob;
  vm.createContext(ctx);
  for (const name of ['econ-model-data.js', 'map-models.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3', name), 'utf8'), ctx);
  }
  for (const name of ['map-lighting.js', 'terrain.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', name), 'utf8'), ctx);
  }
  let source=fs.readFileSync(path.join(__dirname,'../public/town3d.js'),'utf8');
  source=source.replace('window.Town3D = Town3D;', 'window.__state = S; window.Town3D = Town3D;');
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
  const nextLandscapeFrame = raf[raf.length - 1];
  nextLandscapeFrame(); raf[raf.length - 1]();
  while (timers.length) timers.shift()();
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
