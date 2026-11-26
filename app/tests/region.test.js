'use strict';
// 地图分区：数据是整张图（全镇通用），只有 3D 地图一次画一个区。
// index.html 的 RegionView 把整张数据切成当前区（区内坐标）交给 3D，3D 的接口进出都换回整张图坐标
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const world = require('../world.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*REGIONVIEW-BEGIN*/'), html.indexOf('/*REGIONVIEW-END*/'));
function load(regionId, townData, teleport) {
  const store = { 'jzg-region': regionId || '' };
  const localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
  const env = { townData: townData };
  const RV = new Function('localStorage', 'env', 'teleport', 'var townData = env.townData;' + code + '; return RegionView;')(localStorage, env, teleport);
  return RV;
}
function worldData() {
  const W = world.W, H = world.H, plots = [];
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = Math.floor(i / W);
    plots.push({ x: x, y: y, terrain: 'field', owner: i === 120 * W + 70 ? 'me' : null, kind: null, ax: x, ay: y, pid: i, pw: 1, ph: 1, n: 1, anchor: true });
  }
  return {
    plots: plots, gold: 5, mine: [120 * W + 70],
    cfg: { w: W, h: H, mapVersion: 8, roads: world.ROADS, landmarks: world.landmarkList(), places: world.PLACES,
      regions: world.REGIONS.map((r) => ({ id: r.id, name: r.name, x0: r.x0, y0: r.y0, w: r.w, h: r.h, home: r.home })) }
  };
}

test('三个区都在整张图里，每个区的开场镜头在区内', () => {
  assert.deepStrictEqual(world.REGIONS.map((r) => r.id).sort(), ['guzhen', 'hedong', 'hexi']);
  world.REGIONS.forEach((r) => {
    assert.ok(r.x0 >= 0 && r.y0 >= 0 && r.x0 + r.w <= world.W && r.y0 + r.h <= world.H, r.id);
    assert.ok(world.inRegionOf(r, r.home[0], r.home[1]), r.id + ' home');
  });
  assert.ok(world.opened(10, 10) && world.opened(120, 120));
  assert.ok(!world.opened(145, 5));
});

test('切出当前区：格子换成区内坐标，其他数据原样共用，整张数据不被改', () => {
  const d = worldData(), RV = load('hedong', d), R = world.regionById('hedong');
  const v = RV.view(d);
  assert.strictEqual(v.plots.length, R.w * R.h);
  assert.strictEqual(v.cfg.w, R.w); assert.strictEqual(v.cfg.ox, R.x0); assert.strictEqual(v.cfg.regionId, 'hedong');
  v.plots.forEach((p, i) => { assert.strictEqual(p.x, i % R.w); assert.strictEqual(p.y, Math.floor(i / R.w)); assert.strictEqual(p.pid, i); assert.strictEqual(p.ax, p.x); });
  assert.strictEqual(v.plots[(120 - R.y0) * R.w + (70 - R.x0)].owner, 'me');
  assert.strictEqual(v.gold, 5); assert.strictEqual(v.mine, d.mine);            // 金币、我的地编号这些通用数据不动
  assert.strictEqual(d.plots[120 * world.W + 70].x, 70);                        // 整张数据没被改
  v.cfg.roads.forEach((rd) => rd.pts.forEach((p) => assert.ok(p[0] >= -1e-6 && p[1] >= -1e-6 && p[0] <= R.w + 1e-6 && p[1] <= R.h + 1e-6)));
  assert.deepStrictEqual(v.cfg.landmarks.map((l) => l.name).sort(), ['会沟完全小学', '全庄村委会', '冯营广场', '武当山', '第四中心小学'].sort());
  assert.deepStrictEqual(v.cfg.home, [R.home[0] - R.x0, R.home[1] - R.y0]);
  // 没选过区：古镇区
  assert.strictEqual(load('', d).view(d).cfg.regionId, 'guzhen');
});

test('3D 接口进出都用整张图坐标', () => {
  const d = worldData(), RV = load('hedong', d), calls = [];
  const V = {
    focus: (x, y, k) => { calls.push(['focus', x, y, k]); },
    preview: (x, y, as) => { calls.push(['preview', x, y, as]); return 'ok'; },
    focusMine: () => ({ x: 10, y: 54, ax: 10, ay: 54 }),
    setWorld: (v) => { calls.push(['setWorld', v.cfg.w, v.plots.length]); }
  };
  let picked = null, lm = null;
  const opts = { onPick: (h) => { picked = h; }, onLandmark: (l) => { lm = l; } };
  RV.wrap(V, opts);
  V.focus(70, 120, 9);
  assert.deepStrictEqual(calls[0], ['focus', 10, 54, 9]);
  assert.strictEqual(V.preview(61, 67, 'x'), 'ok');
  assert.deepStrictEqual(calls[1], ['preview', 1, 1, 'x']);
  assert.deepStrictEqual(V.focusMine(), { x: 70, y: 120, ax: 70, ay: 120 });
  V.setWorld(d, 'me');
  assert.deepStrictEqual(calls[2], ['setWorld', 90, 90 * 80]);
  opts.onPick({ x: 1, y: 2, info: false });
  assert.deepStrictEqual(picked, { x: 61, y: 68, info: false });
  opts.onLandmark({ id: 'fengying', x: 63, y: 73 });
  assert.strictEqual(lm.x, world.landmarkList().find((l) => l.id === 'fengying').x);   // 回调给的是整张图坐标的地标
});

test('跨区定位把打开操作卡的回调交给新区，镜头开始定位后才执行', () => {
  const d = worldData(), calls = [];
  const target = d.cfg.landmarks.find(l => l.id === 'post');
  let destination;
  const camera = () => ({
    setWorld: () => {},
    focus: (x, y, dist) => calls.push(['focus', x, y, dist])
  });
  const from = load('hexi', d, (id, name, focusAt) => { destination = { id, focusAt }; }).wrap(camera());
  from.focus(target.x, target.y, 10, () => calls.push(['card', target.id]));
  assert.strictEqual(destination.id, 'guzhen');
  assert.deepStrictEqual(calls, []);
  const into = load(destination.id, d).wrap(camera());
  into.focus(...destination.focusAt);
  const r = world.regionById(destination.id);
  assert.deepStrictEqual(calls, [['focus', target.x - r.x0, target.y - r.y0, 10], ['card', 'post']]);
});

test('折线裁到矩形：出界断开、端点落在边上', () => {
  const RV = load('', worldData());
  const out = RV.clipLine([[-5, 5], [5, 5], [5, 15], [5, 25]], 0, 0, 10, 20);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0][0], [0, 5]);
  assert.deepStrictEqual(out[0][out[0].length - 1], [5, 20]);
  assert.strictEqual(RV.clipLine([[20, 20], [30, 30]], 0, 0, 10, 10).length, 0);
});

test('town3d 里面自己移镜头不走 Town3D.focus（外面包了一层按整张图坐标算，区内坐标进去会被当成去别的区）', () => {
  const t3 = fs.readFileSync(path.join(__dirname, '..', 'public', 'town3d.js'), 'utf8');
  ['focus', 'select', 'snapshot', 'preview', 'vacantAt', 'screenOf', 'burst'].forEach((k) => {
    assert.ok(!new RegExp('Town3D\\.' + k + '\\(').test(t3), 'town3d.js 里不该调用 Town3D.' + k + '(');
  });
});
