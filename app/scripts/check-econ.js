'use strict';
/* 配置自检：每种铺子能上架的东西，NPC 都得有人买（不然货压在货架上卖不掉）。
 *   node scripts/check-econ.js
 */
const W = require('../world.js');
const db = { users: [], world: { plots: [] }, market: [] };
let B = null;
const E = require('../econ.js')({ getDb: () => db, world: W, Biz: () => B, dateKey: () => 'x' });
B = require('../biz.js')({ getDb: () => db, world: W, CROPS: {}, G2: () => ({}), Econ: () => E, uid: () => '', townNote: () => {}, dateKey: () => 'x', save: () => {} });
const pools = {};
Object.keys(E.POOLS).forEach((k) => { pools[E.POOLS[k].use] = E.POOLS[k]; });
let bad = 0;
Object.keys(B.USES).forEach((k) => {
  const u = B.USES[k], pool = pools[k];
  if (!pool || !pool.w) return;
  (u.sells || []).forEach((s) => { if (!pool.w[s]) { bad++; console.log('能上架但没有 NPC 买：' + u.name + ' 的 ' + s); } });
});
console.log(bad ? bad + ' 处要改' : '好的：能上架的东西都有 NPC 买');
process.exit(bad ? 1 : 0);
