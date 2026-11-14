'use strict';
// 天气：同一时刻谁算都一样；夏天不下雪；每段 4 小时；冬天会下雪
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../weather.js');

test('同一时刻结果固定，一段 4 小时内不变', () => {
  const t = Date.parse('2026-11-15T10:30:00+08:00');
  assert.equal(W.kindAt(t), W.kindAt(t));
  assert.equal(W.kindAt(Date.parse('2026-11-15T08:00:00+08:00')), W.kindAt(Date.parse('2026-11-15T11:59:00+08:00')));
  const a = W.at(t); assert.ok(a.until > t && a.until - t <= W.BLOCK); assert.ok(a.name && a.icon);
});

test('夏天不下雪，冬天会下雪，晴天最多', () => {
  const cnt = (from, days) => { const c = {}; for (let i = 0; i < days * 6; i++) { const k = W.kindAt(from + i * W.BLOCK); c[k] = (c[k] || 0) + 1; } return c; };
  const summer = cnt(Date.parse('2026-07-01T00:00:00+08:00'), 60), winter = cnt(Date.parse('2026-12-05T00:00:00+08:00'), 60);
  assert.ok(!summer.snow, '夏天下雪了');
  assert.ok(summer.rain > 0 && winter.snow > 0);
  assert.ok(winter.sun + winter.cloud > winter.snow + winter.rain, '冬天也是晴、多云居多');
});
