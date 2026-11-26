'use strict';

const dailyTasks = [
  ['checkin', '小马顶点理发店', '进店打卡一次'],
  ['work', '客车站零工', '到车站打一次零工'],
  ['letter', '邮局来信', '打开街坊来信，按信里的要求办完一封'],
  ['sign', '界碑打卡', '到三省界碑打卡一次'],
  ['market', '集市买卖', '挂一单或买一次。开市时摆摊、逛摊买货也算'],
  ['pastime', '钓鱼或茶馆', '钓上一条鱼，或在茶馆打完一局']
];
const growth = [
  ['build', '建成第一座建筑', '在自己的空地上盖一座房', 300],
  ['war', '参与一次商会战争', '加入商会后，进入战争地图参战', 500],
  ['stock', '让商号上市', '进股市查看条件，提交商号上市', 1000]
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

function carryLeisureClaim(user, daily) {
  const claims = daily.taskClaims;
  if (!claims?.leisure) return;
  const start = Date.parse(daily.d + 'T00:00:00+08:00');
  const entries = (user.bookLog || []).filter(entry => entry.at >= start && entry.at < start + 86400000 && entry.cat === 'reward');
  const fromFair = entries.some(entry => entry.note === '到集市摆摊或买货 · 任务奖励');
  const fromPlay = entries.some(entry => entry.note === '在码头钓上一条鱼 · 任务奖励' || entry.note === '在茶馆完成一局 · 任务奖励');
  const played = daily.acts?.fish || daily.acts?.cards;
  if (fromFair || (!fromPlay && daily.acts?.fair && !played)) claims.market = true;
  else {
    claims.pastime = true;
    // 旧账本明细可能已被清理。两边都有记录时，普通集市操作仍可独立完成新任务。
    if (!fromPlay && daily.acts?.fair) daily.marketNeedsTrade = true;
  }
  delete claims.leisure;
}

function list(user, daily) {
  carryLeisureClaim(user, daily);
  const acts = daily.acts || {};
  const completed = {
    ...acts,
    checkin: daily.checkin || acts.checkin,
    market: daily.marketTrade || (acts.fair && !daily.marketNeedsTrade),
    pastime: acts.fish || acts.cards
  };
  const choices = [{ go: 'fish', label: '钓鱼' }, { go: 'cards', label: '去茶馆' }];
  return {
    day: daily.d,
    daily: dailyTasks.map(([id, title, detail]) => ({
      id, title, detail, go: id, reward: 100, done: !!completed[id], claimed: !!daily.taskClaims?.[id],
      ...(id === 'pastime' ? { choices } : {})
    })),
    growth: growth.map(([id, title, detail, reward]) => ({
      id, title, detail, reward, go: id, done: !!user.taskProgress?.[id], claimed: !!user.taskClaims?.[id]
    }))
  };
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
