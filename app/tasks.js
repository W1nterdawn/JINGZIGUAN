'use strict';

const errands = [
  ['work', '在客车站做一次零工'], ['letter', '办一封街坊来信'], ['sign', '到界碑打卡']
];
const leisure = [['fish', '在码头钓上一条鱼'], ['cards', '在茶馆完成一局']];
const growth = [
  ['build', '建成第一座建筑', 300], ['war', '参与一次商会战争', 500], ['stock', '让商号上市', 1000]
];

function milestone(user, id) {
  (user.taskProgress ||= {})[id] = true;
}

function migrateProgress(db) {
  if (db.gov.taskProgress1126) return;
  const owners = new Set(db.world.plots.filter(p => p?.kind === 'shop').map(p => p.owner));
  const issuers = new Set((db.stockCompanies || []).map(c => c.owner));
  const sides = Object.values(db.warV3?.sides || {});
  for (const user of db.users) {
    if (owners.has(user.id) || [user.book, user.bookPrev].some(b => b?.out?.build)) milestone(user, 'build');
    if (issuers.has(user.id)) milestone(user, 'stock');
    if (sides.some(s => s.merit?.[user.id] || s.balances?.[user.id])) milestone(user, 'war');
  }
  db.gov.taskProgress1126 = true;
}

function list(user, daily, dayIndex, fairOpen) {
  const acts = daily.acts || {};
  const [errand, title] = errands[dayIndex % errands.length];
  const [play, playTitle] = leisure[dayIndex % leisure.length];
  const useFair = !acts[play] && (fairOpen || acts.fair);
  const dailyRows = [
    ['checkin', '小马顶点店里打卡', 'checkin', daily.checkin || acts.checkin],
    [errand, title, errand, acts[errand]],
    ['leisure', useFair ? '到集市摆摊或买货' : playTitle, useFair ? 'fair' : play, acts[play] || acts.fair]
  ];
  return { day: daily.d, daily: dailyRows.map(([id, title, go, done]) => ({
    id, title, go, reward: 100, done: !!done, claimed: !!daily.taskClaims?.[id]
  })), growth: growth.map(([id, title, reward]) => ({
    id, title, reward, go: id, done: !!user.taskProgress?.[id], claimed: !!user.taskClaims?.[id]
  })) };
}

function claim(user, daily, board, id, day, pay) {
  const task = board.daily.concat(board.growth).find(row => row.id === id);
  if (!task || !task.done) return '任务尚未完成';
  const recurring = board.daily.includes(task);
  if (recurring && daily.d !== day) return '任务已刷新';
  const wallet = recurring ? daily : user;
  const claims = wallet.taskClaims ||= {};
  if (!claims[id]) {
    claims[id] = true;
    pay(task.reward, task.title);
  }
  return null;
}
module.exports = { milestone, migrateProgress, list, claim };
