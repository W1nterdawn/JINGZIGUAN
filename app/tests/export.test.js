'use strict';
// 出口三档：每人每天前 3000 金币不低于基准价 7 成；到 6000 底价 max(基准价×0.4, 种子×1.5)；再往上回到老底价 种子×1.15；额度外出口税至少 5%
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);
const CROPS = { radish: { seed: 3 }, tomato: { seed: 10 }, melon: { seed: 70 } };

function fixture() {
  const db = { users: [{ id: 'a', claimed: true, gold: 0 }, { id: 'b', claimed: true, gold: 0 }], world: { plots: [] }, gov: { treasury: 0, ledger: [] } };
  const D = { getDb: () => db, dateKey, CROPS, world: { plotsOf: () => [] }, Biz: () => ({ USES: {}, useOf: () => null }), RECIPES: () => ({}), save: () => {} };
  const E = require('../econ.js')(D);
  return { db, E };
}

test('额度内：全镇卖得再多，每批也不低于基准价 7 成', () => {
  const { E } = fixture();
  E.state().exp = { melon: { v: 5000, at: Date.now() } };   // 全镇刚倒了 5000 车西瓜
  const r = E.stationQuote('melon', 1, Date.now(), 'a');
  assert.equal(r.first, Math.round(E.P0('melon') * 0.7));
  const town = E.stationPrice('melon');   // 不看个人额度：第二档底价
  assert.equal(town, Math.round(Math.max(E.P0('melon') * 0.4, 70 * 1.5)));
});

test('额度边卖边用：用完 3000 落到第二档，超过 6000 落到第三档；额度按人、按天', () => {
  const { E } = fixture(), now = Date.now();
  E.state().exp = { tomato: { v: 1e6, at: now } };   // 曲线压到最低，只看底价
  const p0 = E.P0('tomato');
  const q = E.stationQuote('tomato', 400, now, 'a');
  // 前 3000 金币按 0.7×P0，之后到 6000 按 max(0.4×P0, 15)，再往后按种子×1.15 = 11.5
  const t1 = 0.7 * p0, t2 = Math.max(0.4 * p0, 15), t3 = 11.5;
  let used = 0, expect = 0, over = 0;
  for (let i = 0; i < 400; i++) { const u = used < 3000 ? t1 : used < 6000 ? t2 : t3; if (used >= 3000) over += u; used += u; expect += u; }
  assert.ok(Math.abs(q.raw - expect) < 1e-6);
  assert.ok(Math.abs(q.over - over) < 1e-6);
  assert.equal(q.last, Math.round(t3));
  // 真卖：额度记到这个人身上；另一个人不受影响
  E.stationSell('tomato', 400, now, 'a');
  assert.ok(E.guardGold('a', now) > 6000);
  assert.equal(E.stationQuote('tomato', 1, now, 'a').first, Math.round(t3));
  assert.equal(E.stationQuote('tomato', 1, now, 'b').first, Math.round(t1));
  // 第二天额度清零
  assert.equal(E.stationQuote('tomato', 1, now + 86400000, 'a').first, Math.round(t1));
});

test('降价变慢：同样卖量价格比改前高；卖量 24 小时减半', () => {
  const { E } = fixture(), now = Date.now();
  E.state().exp = { radish: { v: 800, at: now } };
  const t = E.stationQuote('radish', 1, now, null);
  assert.ok(Math.abs(E.expVol('radish', now + 24 * 3600000) - 400) < 1e-6, '24 小时减半');
  // 改前（深度系数 1.2）同样卖量的曲线价
  const oldDepth = E.expDepth('radish') / 2;
  const oldCurve = E.P0('radish') * 0.8 / (1 + 800 / oldDepth);
  assert.ok(t.first >= Math.round(oldCurve));
});

test('余货计划：按设定的最低价卖到停', () => {
  const { E } = fixture(), now = Date.now();
  E.state().exp = { tomato: { v: 1e6, at: now } };
  const p0 = E.P0('tomato');
  const n = E.stationQtyAt('tomato', 1000, 0.5 * p0, now, 'a');
  assert.equal(n, Math.ceil(3000 / (0.7 * p0)), '只卖额度内那些（第二档 0.4 低于 0.5）');
});

test('出口价不超过进口价 9 成：本地行情跌到底，也没法低价进口再保底出口', () => {
  const { E } = fixture(), now = Date.now();
  E.state().P = { tomato: E.P0('tomato') * 0.3 };   // 本地行情跌到下限
  const imp = E.importPrice('tomato');
  const q = E.stationQuote('tomato', 1, now, 'a');   // 额度内第一批
  assert.ok(q.raw <= E.price('tomato') * E.ECON.importRate * 0.9 + 1e-9);
  assert.ok(q.raw < imp, '出口到手比进口花的少');
  assert.ok(q.raw > 10 * 1.5, '种地的仍然赚：比种子 ×1.5 高');
});
