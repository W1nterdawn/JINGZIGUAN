'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Tasks = require('../tasks');

test('六项玩法每天固定，同一天分别领奖，跨日旧请求无效', () => {
  const u = {}, daily = { d: '2026-11-26', acts: { work: 1, letter: 1, fish: 1, cards: 1 }, marketTrade: true };
  const board = () => Tasks.list(u, daily);
  let total = 0;
  const pay = amount => { total += amount; };
  assert.deepEqual(board().daily.map(row => row.id), ['checkin', 'work', 'letter', 'sign', 'market', 'pastime']);
  assert.ok(Tasks.claim(u, daily, board(), 'checkin', daily.d, pay));
  assert.ok(Tasks.claim(u, daily, board(), 'work', '2026-11-25', pay));
  for (const id of ['work', 'letter', 'market', 'pastime', 'pastime', 'market']) {
    assert.equal(Tasks.claim(u, daily, board(), id, daily.d, pay), null);
  }
  assert.equal(total, 400);
});

test('旧节日集市领奖只抵扣集市任务，钓鱼和茶馆仍共享一次奖励', () => {
  const daily = { d: '2026-11-26', acts: { fair: 1, fish: 1 }, taskClaims: { leisure: true } };
  const u = { bookLog: [{ at: Date.parse('2026-11-26T10:00:00+08:00'), cat: 'reward', note: '到集市摆摊或买货 · 任务奖励' }] };
  const paid = [];
  const claim = id => Tasks.claim(u, daily, Tasks.list(u, daily), id, daily.d, amount => paid.push(amount));
  assert.equal(claim('market'), null);
  assert.deepEqual(paid, []);
  assert.deepEqual(Tasks.list(u, daily).daily.find(row => row.id === 'pastime').choices.map(choice => choice.go), ['fish', 'cards']);
  assert.equal(claim('pastime'), null);
  daily.acts.cards = 1;
  assert.equal(claim('pastime'), null);
  assert.deepEqual(paid, [100]);
});

test('没有旧账本且两种活动都做过时，普通集市操作可以独立领奖', () => {
  const daily = { d: '2026-11-26', acts: { fair: 1, cards: 1 }, taskClaims: { leisure: true } };
  const market = () => Tasks.list({}, daily).daily.find(row => row.id === 'market');
  assert.equal(market().done, false);
  daily.marketTrade = true;
  assert.equal(market().done, true);
  assert.equal(market().claimed, false);
});
test('成长奖励保留至次日，重复领取只入账一次', () => {
  const u = {}, earned = [];
  Tasks.milestone(u, 'stock');
  for (const d of ['2026-11-25','2026-11-26']) {
    const daily = { d };
    const board = Tasks.list(u, daily);
    assert.ok([...board.daily, ...board.growth].every(row => row.reward >= 100));
    Tasks.claim(u, daily, board, 'stock', d, amount => earned.push(amount));
  }
  assert.deepEqual(earned, [1000]);
});
