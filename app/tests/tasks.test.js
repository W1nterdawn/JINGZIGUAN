'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Tasks = require('../tasks');

test('每日三项，切换集市不会重复领奖，跨日旧请求无效', () => {
  const u = {}, daily = { d: '2026-11-26', acts: { work: 1, fish: 1 } };
  const board = open => Tasks.list(u, daily, 0, open);
  let total = 0;
  const pay = amount => { total += amount; };
  assert.equal(board(false).daily.length, 3);
  assert.ok(Tasks.claim(u, daily, board(false), 'checkin', daily.d, pay));
  for (const open of [false, true]) Tasks.claim(u, daily, board(open), 'leisure', daily.d, pay);
  assert.equal(total, 100);
  assert.ok(Tasks.claim(u, daily, board(false), 'work', '2026-11-25', pay));
  assert.equal(total, 100);
});
test('成长奖励保留至次日，重复领取只入账一次', () => {
  const u = {}, earned = [];
  Tasks.milestone(u, 'stock');
  for (const d of ['2026-11-25','2026-11-26']) {
    const daily = { d };
    const board = Tasks.list(u, daily, 1, false);
    assert.ok([...board.daily, ...board.growth].every(row => row.reward >= 100));
    Tasks.claim(u, daily, board, 'stock', d, amount => earned.push(amount));
  }
  assert.deepEqual(earned, [1000]);
});
