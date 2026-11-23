'use strict';
// 茶馆牌桌：牌型判断、比大小、整局推进不卡死、筹码进出对得上
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);

function fixture(nUsers) {
  const users = [];
  for (let i = 0; i < (nUsers || 3); i++) users.push({ id: 'u' + i, name: '人' + i, gold: 10000, bag: { radish: 1000 } });
  const db = { users: users, gov: { treasury: 10000000, ledger: [] } };
  const D = { getDb: () => db, save: () => {}, json: (res, s, d) => Object.assign(res, { status: s, data: d }), withBody: (req, res, fn) => fn(req.body),
    book: () => {}, ledger: (k, n) => { db.gov.treasury += n; }, treasury: () => db.gov.treasury, dateKey: dateKey,
    itemName: (k) => k, price: (k) => (k === 'radish' ? 12 : 0), contraband: () => false };
  const C = require('../cards.js')(D);
  const call = (u, body, method, url) => { const res = {}; C.route({ body: body || {}, url: url || '/api/cards' }, res, '/api/cards', method || 'POST', u); return res; };
  return { db, users, C, call };
}
const R = (r, s) => { const base = (r - 3) * 4 + (s || 0); return r === 16 ? 52 : r === 17 ? 53 : base; };

test('斗地主牌型', () => {
  const { C } = fixture(), T = C._t;
  const ty = (rs) => T.ddzType(rs.map((r, i) => R(r, i % 4)));
  assert.equal(ty([5]).t, 'single');
  assert.equal(ty([7, 7]).t, 'pair');
  assert.equal(ty([9, 9, 9, 4]).t, 'triple1');
  assert.equal(ty([9, 9, 9, 4, 4]).t, 'triple2');
  assert.equal(ty([3, 4, 5, 6, 7]).t, 'straight');
  assert.equal(ty([10, 11, 12, 13, 14]).t, 'straight');
  assert.equal(ty([11, 12, 13, 14, 15]), null, '2 不能连');
  assert.equal(ty([5, 5, 6, 6, 7, 7]).t, 'pairs');
  assert.equal(ty([8, 8, 8, 9, 9, 9]).t, 'plane');
  assert.equal(ty([8, 8, 8, 9, 9, 9, 3, 4]).t, 'plane1');
  assert.equal(ty([6, 6, 6, 6]).t, 'bomb');
  assert.equal(T.ddzType([52, 53]).t, 'rocket');
  assert.equal(ty([6, 6, 6, 6, 3, 4]).t, 'four2');
  assert.equal(ty([3, 5]), null);
  // 大小
  assert.ok(T.ddzBeats(ty([6, 6, 6, 6]), ty([14, 14])));
  assert.ok(T.ddzBeats(T.ddzType([52, 53]), ty([15, 15, 15, 15])));
  assert.ok(!T.ddzBeats(ty([4, 5, 6, 7, 8]), ty([5, 6, 7, 8, 9])));
  assert.ok(!T.ddzBeats(ty([4, 5, 6, 7, 8, 9]), ty([3, 4, 5, 6, 7])), '长度不同不能压');
});

test('炸金花大小：豹子 > 顺金 > 金花 > 顺子 > 对子 > 单张；顺子 AKQ > A23 > KQJ > … > 234', () => {
  const { C } = fixture(), T = C._t;
  const h = (cs) => cs.map(([r, s]) => R(r, s));
  const bao = h([[5, 0], [5, 1], [5, 2]]), ths = h([[9, 1], [10, 1], [11, 1]]), jh = h([[3, 2], [8, 2], [13, 2]]);
  const sz = h([[9, 0], [10, 1], [11, 2]]), dz = h([[14, 0], [14, 1], [3, 2]]), sp = h([[14, 0], [13, 1], [11, 2]]);
  [[bao, ths], [ths, jh], [jh, sz], [sz, dz], [dz, sp]].forEach(([a, b]) => assert.ok(T.zjhCmp(a, b) > 0));
  const a23 = h([[14, 0], [15, 1], [3, 2]]), s234 = h([[15, 0], [3, 1], [4, 2]]);
  assert.equal(T.zjhClass(a23), 3);
  const akq = h([[14, 0], [13, 1], [12, 2]]), kqj = h([[13, 0], [12, 1], [11, 2]]);
  assert.ok(T.zjhCmp(akq, a23) > 0); assert.ok(T.zjhCmp(a23, kqj) > 0); assert.ok(T.zjhCmp(kqj, s234) > 0); assert.ok(T.zjhCmp(a23, s234) > 0);
  // 顺金同样排：A23 顺金大过 KQJ 顺金，小过 AKQ 顺金；任何顺金都大过金花
  const fa23 = h([[14, 3], [15, 3], [3, 3]]), fkqj = h([[13, 3], [12, 3], [11, 3]]), fakq = h([[14, 2], [13, 2], [12, 2]]);
  assert.ok(T.zjhCmp(fa23, fkqj) > 0); assert.ok(T.zjhCmp(fakq, fa23) > 0); assert.ok(T.zjhCmp(fa23, jh) > 0);
});

test('斗地主：一真人托管 + 两 NPC 打 200 局，每局都能打完，萝卜只在三家之间流动', () => {
  const f = fixture(1), me = f.users[0], realNow = Date.now;
  try {
    let now = realNow(); Date.now = () => now;
    assert.equal(f.call(me, { op: 'create', game: 'ddz', item: 'radish', stake: 2 }).status, 200);
    const id = f.db.cards.tables[0].id;
    assert.equal(f.call(me, { op: 'fill', id: id }).status, 200);
    f.db.cards.tables[0].seats[0].auto = true;
    let hands = 0, guard = 0;
    while (hands < 200 && guard++ < 200000) {
      now += 1500; f.call(me, null, 'GET', '/api/cards?id=' + id); f.C.tick(now);   // 像真人一样隔一会儿看一眼
      const t = f.db.cards.tables[0];
      if (t.state === 'done' && t.result && !t._seen) { t._seen = true; hands++; assert.ok(t.result.rows.length === 3); t.seats[0].auto = true; }
      if (t.state === 'play') { t._seen = false; t.seats[0].auto = true; }
      if (me.bag.radish < 20) me.bag.radish = 1000;
    }
    assert.equal(hands, 200, '每局都打完了');
  } finally { Date.now = realNow; }
});

test('炸金花：三个真人轮流行动、比牌、结算；赢家拿走底池', () => {
  const f = fixture(3), [a, b, c] = f.users, realNow = Date.now;
  try {
    let now = realNow(); Date.now = () => now;
    f.call(a, { op: 'create', game: 'zjh', item: 'radish', stake: 3 });
    const id = f.db.cards.tables[0].id;
    const before = a.bag.radish + b.bag.radish + c.bag.radish;
    f.call(b, { op: 'join', id: id }); f.call(c, { op: 'join', id: id });   // 3 人桌坐满自动开局
    assert.equal(f.call(a, { op: 'start', id: id }).status, 200, '已经开了再点开局：提示一下，不重开');
    const t = f.db.cards.tables[0];
    assert.equal(t.pot, 9);
    assert.equal(f.call(f.users[(t.turn + 1) % 3], { op: 'call', id: id }).status, 400, '没轮到不能动');
    let g = 0;
    while (t.state === 'play' && g++ < 50) {
      const u = f.users[t.turn];
      const r = g === 1 ? f.call(u, { op: 'raise', id: id }) : g < 4 ? f.call(u, { op: 'call', id: id }) : f.call(u, { op: 'compare', id: id, with: t.seats.findIndex((s, i) => i !== t.turn && !t.out[i]) });
      assert.equal(r.status, 200, JSON.stringify(r.data));
    }
    assert.equal(t.state, 'done');
    assert.equal(a.bag.radish + b.bag.radish + c.bag.radish, before, '萝卜总数不变');
    assert.equal(t.result.rows.reduce((x, r) => x + r.d, 0), 0, '结算显示的输赢加起来是 0');
    t.result.rows.forEach((r) => { const u = f.users[r.i]; assert.equal(u.bag.radish - 1000, r.d, '显示的输赢就是仓库实际变化'); });
    // 看自己的视图：别人的牌看不到（没比过的）
    const v = f.call(a, null, 'GET', '/api/cards?id=' + id).data.table;
    assert.ok(v.reveal, '结束后亮牌');
  } finally { Date.now = realNow; }
});

test('入座要有 6 倍底注；只用白萝卜；底注不设上限', () => {
  const f = fixture(1), me = f.users[0];
  me.bag.radish = 5;
  assert.equal(f.call(me, { op: 'create', game: 'ddz', item: 'radish', stake: 1 }).status, 400);
  me.bag.radish = 600; me.bag.tomato = 600;
  assert.equal(f.call(me, { op: 'create', game: 'ddz', item: 'tomato', stake: 100 }).status, 200, '底注 100 也能开');
  assert.equal(f.db.cards.tables[0].item, 'radish', '传别的作物也只用白萝卜');
});

test('炸金花：一真人托管 + NPC 打 200 局，每局都能打完', () => {
  const f = fixture(1), me = f.users[0], realNow = Date.now;
  try {
    let now = realNow(); Date.now = () => now;
    f.call(me, { op: 'create', game: 'zjh', item: 'radish', stake: 2 });
    const id = f.db.cards.tables[0].id;
    assert.equal(f.call(me, { op: 'fill', id: id }).status, 200);
    let hands = 0, guard = 0;
    while (hands < 200 && guard++ < 200000) {
      now += 1500; f.call(me, null, 'GET', '/api/cards?id=' + id); f.C.tick(now);
      const t = f.db.cards.tables[0];
      t.seats[0].auto = true;
      if (t.state === 'done' && !t._seen) { t._seen = true; hands++; }
      if (t.state === 'play') t._seen = false;
      if (me.bag.radish < 50) me.bag.radish = 1000;
    }
    assert.equal(hands, 200);
  } finally { Date.now = realNow; }
});

test('炸金花：手牌 2 最小排在后面，牌型说明带点数', () => {
  const T = require('../cards')({ getDb: () => ({}), save() {}, json() {}, withBody() {}, itemName: () => '' })._t;
  const c = (r, s) => (r === 2 ? 15 : r) * 4 - 12 + s;   // 点数 → 牌号（2 记作 15）
  assert.deepEqual(T.zjhSort([c(2, 0), c(14, 1), c(5, 2)]).map(T.rankOf), [14, 5, 15]);
  assert.equal(T.zjhLabel([c(13, 0), c(13, 1), c(5, 2)]), '对子 · 对K');
  assert.equal(T.zjhLabel([c(14, 0), c(9, 1), c(5, 2)]), '单张 · A 大');
  assert.equal(T.zjhLabel([c(14, 0), c(2, 1), c(3, 2)]), '顺子 · A 2 3');
  assert.equal(T.zjhLabel([c(7, 0), c(7, 1), c(7, 2)]), '豹子 · 三个7');
  assert.equal(T.zjhLabel([c(12, 1), c(13, 1), c(14, 1)]), '顺金 · Q K A');
  // 对 2 是最小的对子
  assert.ok(T.zjhCmp([c(3, 0), c(3, 1), c(4, 2)], [c(2, 0), c(2, 1), c(14, 2)]) > 0);
});

test('炸金花：对子先比对子再比单张；单张逐张比；完全一样主动比牌的输', () => {
  const T = require('../cards')({ getDb: () => ({}), save() {}, json() {}, withBody() {}, itemName: () => '' })._t;
  const c = (r, s) => (r === 2 ? 15 : r) * 4 - 12 + s;
  assert.ok(T.zjhCmp([c(9, 0), c(9, 1), c(3, 2)], [c(8, 0), c(8, 1), c(14, 2)]) > 0);   // 对9 > 对8带A
  assert.ok(T.zjhCmp([c(9, 2), c(9, 3), c(5, 0)], [c(9, 0), c(9, 1), c(4, 2)]) > 0);    // 对子一样比单张
  assert.ok(T.zjhCmp([c(14, 0), c(9, 1), c(3, 2)], [c(14, 1), c(8, 2), c(7, 0)]) > 0);   // A 一样，比第二张 9 > 8
  assert.ok(T.zjhCmp([c(13, 0), c(9, 1), c(4, 2)], [c(13, 1), c(9, 2), c(3, 0)]) > 0);   // 前两张一样比第三张
  assert.equal(T.zjhCmp([c(13, 0), c(9, 1), c(4, 2)], [c(13, 1), c(9, 2), c(4, 0)]), 0); // 点数完全一样 = 平（比牌时算发起人输）
});

test('炸金花孤注一掷：萝卜不够跟，全押后和大家比，大就赢底池、小就出局（不再白交后判弃牌）', () => {
  for (const strong of [true, false]) {
    const f = fixture(1), me = f.users[0];
    f.call(me, { op: 'create', game: 'zjh', item: 'radish', stake: 20 });
    const id = f.db.cards.tables[0].id;
    f.call(me, { op: 'fill', id: id });
    const t = f.db.cards.tables[0];
    // 我：金花 7 4 3；NPC：单张 K / 单张 10（strong=false 时 NPC 拿豹子）
    t.hands[0] = [R(7, 0), R(4, 0), R(3, 0)];
    for (let k = 1; k < t.seats.length; k++) t.hands[k] = strong ? [R(13, 1), R(4, 2), R(15, 3)].map((c, n) => c + 0 * n) : [R(9, 1), R(9, 2), R(9, 3)];
    if (strong && t.seats.length > 2) t.hands[2] = [R(10, 1), R(9, 2), R(15, 2)];
    t.turn = 0; t.seen[0] = true; t.cur = 40;
    me.bag.radish = 30;                        // 跟注要 80，只有 30
    const pot0 = t.pot;
    const res = f.call(me, { op: 'call', id: id });
    assert.equal(res.status, 200);
    assert.equal(me.bag.radish || 0, strong ? pot0 + 30 : 0, strong ? '比赢了拿走整个底池' : '比输了押上的就没了');
    assert.ok(t.log.some((l) => /孤注一掷/.test(l.text)));
    assert.equal(t.state, strong ? 'done' : t.state);
    if (!strong) assert.equal(t.out[0], true);
  }
});

test('炸金花可以选人数：开 4 人桌，补 NPC 补到 4 人；斗地主固定 3 人', () => {
  const f = fixture(1), me = f.users[0];
  f.call(me, { op: 'create', game: 'zjh', item: 'radish', stake: 2, n: 4 });
  const t = f.db.cards.tables[0];
  assert.equal(t.max, 4);
  f.call(me, { op: 'fill', id: t.id });
  assert.equal(t.seats.length, 4); assert.equal(t.state, 'play');
  const g = fixture(1), u = g.users[0];
  g.call(u, { op: 'create', game: 'ddz', item: 'radish', stake: 2, n: 5 });
  assert.equal(g.db.cards.tables[0].max, 3);
});

test('斗地主 NPC：出头挑出完最快的组合；能一手走完就走；对手剩一张不出单张', () => {
  const { C } = fixture(), T = C._t;
  const h = (rs) => rs.map((r, i) => R(r, i % 4));
  // 顺子 3-7 加一对 9：先出顺子（剩一手）
  const lead = T.ddzSmart(h([3, 4, 5, 6, 7, 9, 9]), { last: null, enemyMin: 10 }).map((c) => Math.floor(c / 4) + 3).sort((a, b) => a - b);
  assert.deepEqual(lead, [3, 4, 5, 6, 7]);
  // 一对能走完
  assert.equal(T.ddzSmart(h([8, 8]), { last: null, enemyMin: 10 }).length, 2);
  // 对手剩 1 张：手里有对子就不出单张
  const m = T.ddzSmart(h([3, 5, 5, 9]), { last: null, enemyMin: 1 });
  assert.notEqual(m.length, 1);
  // 跟牌：对手快走完（剩 2 张）能炸就炸
  const bomb = h([6, 6, 6, 6, 3]);
  const last = T.ddzType([R(14, 0), R(14, 1)]);
  assert.equal(T.ddzSmart(bomb, { last: last, enemyMin: 2 }).length, 4);
});

test('炸金花 NPC：牌力百分位合理；斗地主 NPC 叫分看牌好坏', () => {
  const { C } = fixture(), T = C._t;
  assert.ok(T.zjhPct([R(14, 0), R(14, 1), R(14, 2)]) > 0.999);
  assert.ok(T.zjhPct([R(5, 0), R(3, 1), R(15, 2)]) < 0.01);
  const good = [52, 53, R(15, 0), R(15, 1), R(15, 2), R(14, 0), R(14, 1), R(13, 0), R(13, 1), R(3, 0), R(4, 1), R(5, 2), R(6, 3), R(7, 0), R(9, 1), R(10, 2), R(11, 3)];
  const bad = [R(3, 0), R(4, 1), R(6, 2), R(8, 3), R(9, 0), R(10, 1), R(12, 2), R(3, 3), R(5, 0), R(7, 1), R(9, 2), R(11, 3), R(4, 0), R(6, 1), R(8, 2), R(10, 3), R(12, 0)];
  assert.ok(T.ddzBidSmart(good) >= 2); assert.equal(T.ddzBidSmart(bad), 0);
});

test('NPC 桌可以大底注，只看金库撑不撑得住最坏一局；炸金花赢 NPC 多了，NPC 拿好牌的概率变高（赢了照付）', () => {
  const f = fixture(1), me = f.users[0];
  me.bag.radish = 100000;
  f.call(me, { op: 'create', game: 'zjh', item: 'radish', stake: 1000, n: 3 });
  const t = f.db.cards.tables[0];
  assert.equal(f.call(me, { op: 'fill', id: t.id }).status, 200, '金库够，大底注照样补 NPC');
  assert.equal(t.stake, 1000);
  const h = fixture(1), v = h.users[0];
  v.bag.radish = 100000; h.db.gov.treasury = 100000; h.C.RULE.npcGuard = true;
  h.call(v, { op: 'create', game: 'zjh', item: 'radish', stake: 1000, n: 3 });
  const r = h.call(v, { op: 'fill', id: h.db.cards.tables[0].id });
  assert.equal(r.status, 400); assert.match(r.data.error || r.data.msg || '', /最多 208 筐/);
  // 真人拿到全桌最好那手的比例：没赢过 ≈ 1/3；今天已从 NPC 赢了 1500 筐 → 很少
  const g = fixture(1), u = g.users[0];
  g.call(u, { op: 'create', game: 'zjh', item: 'radish', stake: 1, n: 3 });
  const t2 = g.db.cards.tables[0];
  t2.seats.push({ npc: true, name: '王掌柜' }, { npc: true, name: '刘船工' });
  const T = g.C._t, rate = (won) => {
    u.cardDay = { d: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), npcWin: won, npcNet: won, net: won };
    let best = 0;
    for (let k = 0; k < 600; k++) {
      u.bag.radish = 1000; T.startHand(t2, Date.now());
      if (T.zjhCmp(t2.hands[0], t2.hands[1]) > 0 && T.zjhCmp(t2.hands[0], t2.hands[2]) > 0) best++;
    }
    return best / 600;
  };
  const fair = rate(0), mid = rate(1000), tilted = rate(50000);
  assert.ok(fair > 0.25 && fair < 0.42, '小底注公平，约 1/3：' + fair);
  assert.ok(mid > 0.25, '净赢 1000 以内不压：' + mid);
  assert.ok(tilted < 0.12, '净赢很多时强制回收，好牌基本拿不到：' + tilted);
});

test('防刷：斗地主赢 NPC 多了，NPC 拿好牌的概率变高（赢了照付、不提示上限）', () => {
  const g = fixture(1), u = g.users[0], T = g.C._t;
  g.call(u, { op: 'create', game: 'ddz', item: 'radish', stake: 1 });
  const t = g.db.cards.tables[0];
  t.seats.push({ npc: true, name: '王掌柜' }, { npc: true, name: '刘船工' });
  const rate = (won) => {
    u.cardDay = { d: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), npcWin: won, npcNet: won, net: won };
    let best = 0;
    for (let k = 0; k < 400; k++) {
      u.bag.radish = 1000; T.startHand(t, Date.now());
      const pw = t.hands.map(T.ddzPower);
      if (pw[0] > pw[1] && pw[0] > pw[2]) best++;
    }
    return best / 400;
  };
  const fair = rate(0), tilted = rate(50000);
  assert.ok(fair > 0.22 && fair < 0.45, '小底注公平，约 1/3：' + fair);
  assert.ok(tilted < 0.08, '净赢很多时强制回收，好牌基本拿不到：' + tilted);
});

test('NPC 输赢走金库：真人净赢多少筐，金库按行情付多少；金库紧张 NPC 不陪打', () => {
  for (const game of ['ddz', 'zjh']) {
    const f = fixture(1), me = f.users[0], T = f.C._t;
    f.call(me, { op: 'create', game: game, item: 'radish', stake: 10, n: 3 });
    const t = f.db.cards.tables[0], t0 = f.db.gov.treasury;
    let r0 = me.bag.radish, g0 = me.gold, now = Date.now();
    assert.equal(f.call(me, { op: 'fill', id: t.id }).status, 200);
    let hands = 0;
    for (let k = 0; k < 4000 && hands < 5; k++) {
      t.seats[0].auto = true; now += 2000; T.step(t, now);
      if (t.state === 'done' && t.doneAt === now) hands++;
    }
    assert.ok(hands >= 3, game + ' 打了几局：' + hands);
    // 停在一局打完：之后不再开新局
    while (t.state !== 'done') { t.seats[0].auto = true; now += 2000; T.step(t, now); }
    f.C.npcFlush(now, true);
    const won = (me.bag.radish || 0) - r0;
    assert.equal(Math.round(me.cardDay.npcNet), won, game + ' 今天对 NPC 净赢记对了');
    assert.equal(t0 - f.db.gov.treasury + (g0 - me.gold), won * 12, game + ' 真人净赢 ' + won + ' 筐，金库应付 ' + won * 12);
  }
  const g = fixture(1), u = g.users[0];
  g.db.gov.treasury = 5000; g.C.RULE.npcGuard = true;
  g.call(u, { op: 'create', game: 'ddz', item: 'radish', stake: 10 });
  assert.equal(g.call(u, { op: 'fill', id: g.db.cards.tables[0].id }).status, 400, '金库不够不补 NPC');
});

test('底注超过 500 的 NPC 桌一开始就压胜率；500 及以下照旧', () => {
  const f = fixture(1), u = f.users[0], T = f.C._t;
  assert.equal(T.tiltOdds(u, 'ddz', 500), 0);
  assert.equal(T.tiltOdds(u, 'zjh', 20), 0);
  assert.equal(T.tiltOdds(u, 'ddz', 501), 0.2);
  assert.equal(T.tiltOdds(u, 'zjh', 1000), 0.1);
});

test('越赢越难按净赢算：赢进很多但净输的人不压；净赢多了最多压一半', () => {
  const f = fixture(1), u = f.users[0], T = f.C._t, dk = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  u.cardDay = { d: dk, npcWin: 5000, npcNet: -2800, net: -2800 };
  assert.equal(T.tiltOdds(u, 'zjh', 10), 0, '赢进 5000 但净输，不压');
  u.cardDay.npcNet = 3500;
  assert.ok(Math.abs(T.tiltOdds(u, 'zjh', 10) - 0.1) < 1e-9, '净赢 3500 → 0.1');
  u.cardDay.npcNet = 1e6;
  assert.equal(T.tiltOdds(u, 'ddz', 1000), 0.5, '斗地主封顶一半');
  assert.equal(T.tiltOdds(u, 'zjh', 1000), 0.3, '炸金花封顶 0.3');
});

test('炸金花 NPC 不怕「一直闷着加注」：两人桌这么打占不到大便宜（原来每局能赢 6 倍多底注）', () => {
  const realRandom = Math.random; let seed = 12345; Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };   // 固定随机数，结果每次一样
  try {
  const f = fixture(1), u = f.users[0], T = f.C._t;
  f.C.RULE.tiltStake = 1e9; f.C.RULE.tiltFrom = 1e12;   // 关掉「手气」，只看 NPC 本身打得怎么样
  u.bag.radish = 1e7;
  f.call(u, { op: 'create', game: 'zjh', item: 'radish', stake: 20, n: 2 });
  const t = f.db.cards.tables[0];
  f.call(u, { op: 'fill', id: t.id });
  let now = Date.now(), hands = 0, net = 0, guard = 0, counted = false;
  while (hands < 600 && guard++ < 300000) {
    u.bag.radish = 1e6; u.gold = 1e9;
    if (t.state === 'play' && t.turn === 0 && !t.out[0]) { if (f.call(u, { op: 'raise', id: t.id }).status !== 200) f.call(u, { op: 'call', id: t.id }); }
    else { now += 2000; T.step(t, now); }
    if (t.state === 'done' && !counted) { counted = true; hands++; net += t.result.rows.filter((x) => x.i === 0).reduce((a, x) => a + x.d, 0); }
    if (t.state !== 'done') counted = false;
  }
  assert.ok(hands >= 500, '打了 ' + hands + ' 局');
  assert.ok(net / hands / 20 < 2, '一直闷着加注平均每局 ' + (net / hands / 20).toFixed(2) + ' 倍底注');
  } finally { Math.random = realRandom; }
});

test('赢多了强制回收：超过 1000 筐才启动，越赢越狠，掉回 1000 以内恢复公平；只看当天对 NPC 的净赢', () => {
  const f = fixture(1), u = f.users[0], T = f.C._t, dk = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  u.cardDay = { d: dk, npcWin: 0, npcNet: 0, net: 0 };
  assert.equal(T.rigOdds(u), 0, '没赢不回收');
  u.cardDay.npcNet = 1000;
  assert.equal(T.rigOdds(u), 0, '正好 1000 筐不回收');
  u.cardDay.npcNet = 900;
  assert.equal(T.rigOdds(u), 0, '900 筐不回收');
  u.cardDay.npcNet = 1001;
  assert.ok(T.rigOdds(u) >= 0.5, '刚过 1000 就开始回收：' + T.rigOdds(u));
  u.cardDay.npcNet = 2000;
  assert.equal(T.rigOdds(u), 0.9, '超过 2000 筐封顶 0.9');
  u.cardDay.npcNet = 50000;
  assert.equal(T.rigOdds(u), 0.9, '赢再多也不超过 0.9，还留一成公平');
  u.cardDay = { d: dk, npcWin: 5000, npcNet: -2800, net: -2800 };
  assert.equal(T.rigOdds(u), 0, '当天净输不回收');
  u.cardDay = { d: '2000-01-01', npcNet: 50000, net: 50000 };
  assert.equal(T.rigOdds(u), 0, '昨天赢的不算，只看当天');
});

test('茶位费：每局固定交，底注越大越贵（底注 × 1 金币，最少 5），不抽水', () => {
  for (const [stake, fee] of [[1, 5], [20, 20], [500, 500]]) {
    const f = fixture(1), u = f.users[0], T = f.C._t;
    u.bag.radish = 1e6; u.gold = 100000;
    f.call(u, { op: 'create', game: 'ddz', item: 'radish', stake: stake });
    const t = f.db.cards.tables[0];
    t.seats.push({ npc: true, name: '王掌柜' }, { npc: true, name: '刘船工' });
    const g0 = u.gold, tr0 = f.db.gov.treasury;
    T.startHand(t, Date.now());
    assert.equal(g0 - u.gold, fee, '底注 ' + stake + ' 茶位费 ' + fee);
    assert.equal(f.db.gov.treasury - tr0, fee);
  }
  const g = fixture(1), v = g.users[0];
  v.bag.radish = 1e6; v.gold = 100;
  assert.equal(g.call(v, { op: 'create', game: 'ddz', item: 'radish', stake: 500 }).status, 400, '金币不够交茶位费不让开');
});

test('金库为负时 NPC 照样陪打（输赢从金库出）', () => {
  const f = fixture(1), u = f.users[0];
  f.db.gov.treasury = -50000; u.bag.radish = 1e5; f.C.RULE.npcGuard = false;
  f.call(u, { op: 'create', game: 'ddz', item: 'radish', stake: 600 });
  assert.equal(f.call(u, { op: 'fill', id: f.db.cards.tables[0].id }).status, 200);
});
