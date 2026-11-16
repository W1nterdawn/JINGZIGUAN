'use strict';
// 小镇地块瘦身：server.js 的 packCell 和 index.html 的 unpackCell 必须互为反操作，渲染拿到的格子和不瘦身时一模一样
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const world = require('../world.js');

const root = path.join(__dirname, '..');
function grab(file, from, to) {
  const s = fs.readFileSync(path.join(root, file), 'utf8');
  const a = s.indexOf(from), b = s.indexOf(to, a);
  assert.ok(a >= 0 && b > a, file + ' 里找不到 ' + from);
  return s.slice(a, b);
}
const packCell = new Function(grab('server.js', 'function packCell', 'function packTown') + '; return packCell;')();
const unpack = new Function(grab('public/index.html', 'function unpackCell', 'var TownDelta') + '; return { unpackCell: unpackCell, unpackPlots: unpackPlots };')();

function views() {
  const db = { users: [{ id: 'u1', name: '甲', fg: '#123' }] };
  world.initWorld(db, {}, { dateKey: () => '2026-11-16', SHOPS: {}, refund: () => {} });
  // 几块有主的地：老镇区、吴村一带各一块
  [[60, 30], [128, 132]].forEach(function (xy) {
    for (let y = xy[1]; y < xy[1] + 6; y++) for (let x = xy[0]; x < xy[0] + 6; x++) {
      if (!world.canBuy(x, y)) continue;
      const p = db.world.plots[world.index(x, y)];
      p.owner = 'u1'; p.kind = 'farm'; p.price = 100; return;
    }
  });
  return db.world.plots.map((p) => world.plotView(db, p, Date.now(), {}, {}));
}

test('每一格瘦身后都能原样还原', () => {
  const v = views(), W = world.W;
  const packed = v.map((c, i) => packCell(JSON.parse(JSON.stringify(c)), i, W));
  const back = unpack.unpackPlots(JSON.parse(JSON.stringify(packed)), W);
  for (let i = 0; i < v.length; i++) assert.deepStrictEqual(back[i], JSON.parse(JSON.stringify(v[i])), '第 ' + i + ' 格');
  // 真的瘦了：山、江、路这类只剩字符串
  assert.ok(packed.filter((c) => typeof c === 'string').length > 5000);
  assert.ok(JSON.stringify(packed).length < JSON.stringify(v).length * 0.6);
});

test('不认识的格子原样放过', () => {
  assert.strictEqual(packCell(null, 0, 10), null);
  const odd = { x: 3, y: 0, terrain: 'hill', owner: null, kind: null };   // 坐标和编号对不上：不动
  assert.strictEqual(packCell(odd, 0, 10), odd);
  const full = { x: 0, y: 0, terrain: 'road', owner: null, kind: null, road: '泰安街' };
  assert.deepStrictEqual(unpack.unpackCell(full, 0, 10), full);   // 没瘦身的格子（旧服务器）原样
  assert.deepStrictEqual(unpack.unpackCell('road|泰安街', 12, 10), { x: 2, y: 1, terrain: 'road', owner: null, kind: null, road: '泰安街' });
});
