'use strict';
// 版图分区：服务器把小镇数据裁成一个区、坐标换成区内的；请求里的坐标加回区的偏移
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const world = require('../world.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
function grab(from, to) { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); }
const fns = new Function('world', 'markTown', grab('function clipLine', '// 小镇的固定配置')
  + '; return { clipLine: clipLine, shiftOut: shiftOut, shiftIn: shiftIn, regionTown: regionTown };')(world, (o) => o);

test('三个区都在整张图里、互相叠一点，每个区都有家', () => {
  assert.deepStrictEqual(world.REGIONS.map((r) => r.id).sort(), ['guzhen', 'hedong', 'hexi']);
  world.REGIONS.forEach((r) => {
    assert.ok(r.x0 >= 0 && r.y0 >= 0 && r.x0 + r.w <= world.W && r.y0 + r.h <= world.H, r.id);
    assert.ok(world.inRegionOf(r, r.home[0], r.home[1]), r.id + ' home');
  });
  assert.strictEqual(world.regionById('nope').id, 'guzhen');   // 没说哪个区：古镇区
  assert.ok(world.opened(10, 10) && world.opened(120, 120));
  assert.ok(!world.opened(145, 5));                            // 东北角的山不在任何区
});

test('折线裁到矩形：出界断开、端点落在边上', () => {
  const out = fns.clipLine([[-5, 5], [5, 5], [5, 15], [5, 25]], 0, 0, 10, 20);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0][0], [0, 5]);
  assert.deepStrictEqual(out[0][out[0].length - 1], [5, 20]);
  assert.strictEqual(fns.clipLine([[20, 20], [30, 30]], 0, 0, 10, 10).length, 0);
});

test('坐标出口减偏移（不改原件）、入口加偏移（字符串也认）', () => {
  const orig = { estate: [{ x: 70, y: 80, price: 5 }], hall: { x: 61, y: 66, name: 'a' }, n: 3 };
  const out = fns.shiftOut(orig, 60, 66);
  assert.deepStrictEqual(out, { estate: [{ x: 10, y: 14, price: 5 }], hall: { x: 1, y: 0, name: 'a' }, n: 3 });
  assert.strictEqual(orig.estate[0].x, 70);
  const body = { x: '3', y: 4, plots: [{ x: 1, y: 2 }], ref: { x: 0, y: 0 }, qty: 9 };
  fns.shiftIn(body, 60, 66);
  assert.deepStrictEqual(body, { x: 63, y: 70, plots: [{ x: 61, y: 68 }], ref: { x: 60, y: 66 }, qty: 9 });
});

test('小镇数据裁成区：格子按区内坐标排、锚格和编号换算，缓存的原件不动', () => {
  const W = world.W, H = world.H, plots = [];
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = Math.floor(i / W);
    plots.push({ x: x, y: y, terrain: 'field', owner: null, kind: null, ax: x, ay: y, pid: i, pw: 1, ph: 1, n: 1, anchor: true });
  }
  const town = { plots: plots, cfg: { w: W, h: H }, mine: [66 * W + 60, 0], g2: { estate: [{ x: 61, y: 67 }] } };
  const R = world.regionById('hedong');
  const t = fns.regionTown(town, R);
  assert.strictEqual(t.plots.length, R.w * R.h);
  assert.strictEqual(t.cfg.w, R.w); assert.strictEqual(t.cfg.ox, R.x0); assert.strictEqual(t.cfg.regionId, 'hedong');
  t.plots.forEach((p, i) => {
    assert.strictEqual(p.x, i % R.w); assert.strictEqual(p.y, Math.floor(i / R.w));
    assert.strictEqual(p.ax, p.x); assert.strictEqual(p.pid, i);
  });
  assert.deepStrictEqual(t.mine, [0]);                      // 区外的地不发
  assert.deepStrictEqual(t.g2.estate[0], { x: 1, y: 1 });
  assert.strictEqual(plots[66 * W + 60].x, 60);             // 原件没被改
  // 第一个区（原点在 0,0 的河西区）不换算，格子还是同一个对象
  const hx = fns.regionTown(town, world.regionById('hexi'));
  assert.strictEqual(hx.plots[0], plots[0]);
  // 路裁好、平移成区内坐标
  t.cfg.roads.forEach((rd) => rd.pts.forEach((p) => assert.ok(p[0] >= -0.01 && p[1] >= -0.01 && p[0] <= R.w + 0.01 && p[1] <= R.h + 0.01)));
  t.cfg.landmarks.forEach((l) => assert.ok(l.x >= 0 && l.y >= 0 && l.x < R.w && l.y < R.h));
});
