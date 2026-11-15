/* 商会战争：淅川各镇的大区域，一周一个赛季，占城越久分越高。见仓库根目录 WAR.md
 * - 报名：每季交 1000 金币进奖池。在商会里的跟商会一队；不在商会的，身家满 3 万可以自己一队
 * - 兵营：花金币募兵（每天有上限、训练 2 小时），带兵上限按出勤天数涨——拼人和时间，不单拼钱
 * - 军粮：从仓库运吃的进军粮仓（萝卜、西瓜……按行情折成粮），每个兵每天吃 2；断粮会逃兵
 * - 出征：从相邻的自家城出发（一座城都没有时哪都能打），走真实时间；到了跟守军打一场
 * - 驻守：兵派进自家城守着；每天巡城一次补城墙；没人管的城墙慢慢塌
 * - NPC 山寨：开季时占着全部城，每天会去打相邻的玩家城
 * - 战斗：兰彻斯特（伤害跟人数成正比）× 兵种相克 × 前中后三排 × 城墙；每场一个固定种子，战报能原样重算
 * - 记分：占城时长（大城 3 倍、县城和荆紫关 2 倍）；个人战功：出勤、巡城、驻守、杀敌、攻城、守城
 * - 结算：周日 21 点收兵，奖池按占城时长分给各队，队里按战功分档（梯度），出勤满 3 天的人都有参与奖
 * 存在 db.war
 */
const MAP = require('./public/warmap.json');
const DAY = 864e5, HOUR = 3600000;
const RULE = {
  fee: 1000, soloWealth: 30000,
  recruitDay: 60, recruitCheap: 30, cheapMul: 1.5, trainMs: 2 * HOUR,
  capBase: 80, capPerDay: 20, capMax: 300,
  eat: 6,                          // 每个兵每天吃多少粮（粮按行情折成金币算；满编 300 人一天约吃 120 筐萝卜）
  hungryLoss: 0.3,                 // 一天全断粮跑掉三成
  marchBase: 40, marchPerKm: 3, marchMax: 180, firstMarch: 120, moveMin: 30,   // 分钟
  wallDecay: 0.1, patrol: 0.15,    // 玩家城墙每天塌 10%；巡城一次补满城墙的 15%
  npcRaidChance: 0.35,
  poolShare: 0.6,                  // 募兵费 60% 进奖池，其余进金库
  govMatch: 0.3, govMatchMax: 20000,   // 结算时金库按奖池的 30% 再添一笔，最多 2 万
  partShare: 0.2, minDays: 3, capShare: 0.3, capMin: 2000,
  rounds: 8, breakAt: 0.6
};
const UNITS = {
  spear: { name: '枪兵', cost: 20, atk: 3, hp: 12, wall: 0.3, row: 0 },
  cav: { name: '骑兵', cost: 40, atk: 4.5, hp: 14, wall: 0.2, row: 0 },
  arch: { name: '弓兵', cost: 25, atk: 3.5, hp: 8, wall: 0.3, row: 2 },
  siege: { name: '攻城车', cost: 80, atk: 1, hp: 15, wall: 8, row: 1 }
};
const KINDS = Object.keys(UNITS);
const BEATS = { spear: 'cav', cav: 'arch', arch: 'spear' };
const ROWS = ['前排', '中排', '后排'];
// 城的分量（地图里的 w）：十堰张湾、淅川县城 3；各县城和荆紫关 2（荆紫关是关隘，守城还多一成五减伤）；其余 1
const TOWN = {}; MAP.towns.forEach((t) => { TOWN[t.id] = t; });
const weightOf = (id) => (TOWN[id] && TOWN[id].w) || 1;
const kmBetween = (a, b) => Math.hypot(TOWN[a].at[0] - TOWN[b].at[0], TOWN[a].at[1] - TOWN[b].at[1]);   // 地图单位就是公里
const zero = () => ({ spear: 0, cav: 0, arch: 0, siege: 0 });
const total = (o) => KINDS.reduce((s, k) => s + ((o && o[k]) || 0), 0);
const addTo = (a, b, m) => { KINDS.forEach((k) => { a[k] = (a[k] || 0) + ((b && b[k]) || 0) * (m == null ? 1 : m); }); return a; };

/* ---------------- 战斗（纯函数，同样的输入和种子永远同样的结果） ---------------- */
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function mult(a, t) { if (a === 'siege') return 0.5; if (t === 'siege') return 1.2; return BEATS[a] === t ? 1.6 : BEATS[t] === a ? 0.7 : 1; }
// 每排的出手力度：前排全力；中排六成；后排只有弓兵全力，别的三成
const rowPow = (k, r) => (r === 0 ? 1 : r === 1 ? (k === 'siege' ? 1 : 0.6) : (k === 'arch' ? 1 : 0.3));
/**
 * a / d：{ troops: {spear,cav,arch,siege}, rows: {spear:0|1|2,…} }；d 另有 wall（城墙）、def（守城减伤，1=没有）
 * 返回 { win: 'a'|'d', rounds: [...], lossA, lossD, left: {a, d}, wallLeft }
 */
function battle(a, d, seed) {
  const R = mulberry32(seed >>> 0);
  const A = { t: addTo(zero(), a.troops), rows: Object.assign({}, defRows(), a.rows || {}) };
  const Dd = { t: addTo(zero(), d.troops), rows: Object.assign({}, defRows(), d.rows || {}) };
  const a0 = total(A.t), d0 = total(Dd.t);
  let wall = Math.max(0, d.wall || 0);
  const def = d.def || 1, rounds = [];
  const front = (S) => { for (let r = 0; r < 3; r++) if (KINDS.some((k) => S.rows[k] === r && S.t[k] >= 0.5)) return r; return -1; };
  function hit(S, T, onWall) {   // S 打 T：返回 T 每个兵种掉多少血（按人头算），以及打城墙多少
    const dmg = zero(); let wallDmg = 0;
    const tf = front(T); if (tf < 0) return { dmg, wallDmg };
    KINDS.forEach((k) => {
      const n = S.t[k]; if (n < 0.5) return;
      const r = S.rows[k], f = n * UNITS[k].atk * rowPow(k, r) * (0.85 + 0.3 * R());
      if (onWall && wall > 0) wallDmg += n * UNITS[k].wall * (0.85 + 0.3 * R());
      // 骑兵三成绕过前排去冲后面一排
      const split = k === 'cav' ? [[tf, 0.7], [nextRow(T, tf), 0.3]] : [[tf, 1]];
      split.forEach(([row, part]) => {
        if (row < 0) row = tf;
        const inRow = KINDS.filter((x) => T.rows[x] === row && T.t[x] >= 0.5), sum = inRow.reduce((s, x) => s + T.t[x], 0);
        inRow.forEach((x) => { dmg[x] += f * part * (T.t[x] / sum) * mult(k, x) / UNITS[x].hp; });
      });
    });
    return { dmg, wallDmg };
  }
  function nextRow(T, r) { for (let q = r + 1; q < 3; q++) if (KINDS.some((k) => T.rows[k] === q && T.t[k] >= 0.5)) return q; return -1; }
  let win = 'd';
  for (let i = 0; i < RULE.rounds; i++) {
    const ha = hit(A, Dd, true), hd = hit(Dd, A, false);
    const shield = (wall > 0 ? 0.5 : 1) * def;
    // 城墙上的弓兵多一成五
    if (wall > 0 && Dd.t.arch >= 0.5) KINDS.forEach((k) => { hd.dmg[k] *= 1 + 0.15 * Math.min(1, Dd.t.arch / Math.max(1, total(Dd.t))) * 2; });
    const la = zero(), ld = zero();
    KINDS.forEach((k) => { ld[k] = Math.min(Dd.t[k], ha.dmg[k] * shield); la[k] = Math.min(A.t[k], hd.dmg[k]); });
    KINDS.forEach((k) => { Dd.t[k] -= ld[k]; A.t[k] -= la[k]; });
    wall = Math.max(0, wall - ha.wallDmg);
    rounds.push({ la: Math.round(total(la)), ld: Math.round(total(ld)), a: Math.round(total(A.t)), d: Math.round(total(Dd.t)), wall: Math.round(wall) });
    const aBroke = total(A.t) < 0.5 || a0 - total(A.t) > a0 * RULE.breakAt;
    const dBroke = total(Dd.t) < 0.5 || (d0 > 0 && d0 - total(Dd.t) > d0 * RULE.breakAt);
    if (d0 === 0 || (dBroke && !aBroke)) { win = 'a'; break; }
    if (aBroke) { win = 'd'; break; }
    if (dBroke) { win = 'a'; break; }
  }
  // 守军一个没有：城墙也挡不住（打一轮就进城）
  if (d0 === 0) win = 'a';
  const round = (o) => { const r = zero(); KINDS.forEach((k) => { r[k] = Math.max(0, Math.round(o[k])); }); return r; };
  const left = { a: round(A.t), d: round(Dd.t) };
  return { win, rounds, lossA: a0 - total(left.a), lossD: d0 - total(left.d), left, wallLeft: Math.round(wall) };
}
function defRows() { const r = {}; KINDS.forEach((k) => { r[k] = UNITS[k].row; }); return r; }

/* ---------------- 赛季时间：北京时间周一 0 点开，周日 21 点收兵 ---------------- */
const BJ = 8 * HOUR;
function weekOf(t) { const d = Math.floor((t + BJ) / DAY); return Math.floor((d + 3) / 7); }   // 1970-01-01 是周四，+3 让周一开头
function weekStart(w) { return (w * 7 - 3) * DAY - BJ; }
const seasonEnd = (w) => weekStart(w) + 6 * DAY + 21 * HOUR;

module.exports = function (D) {
  // D: getDb, save, json, withBody, dateKey, price(k), itemName(k), food(k), ledger, book, treasury(), townNote(t), wealth(u), isAdmin(u)
  const db = () => D.getDb();
  const userOf = (id) => db().users.find((u) => u.id === id);
  const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function npcBase(id) { const w = weightOf(id); const n = 40 + 30 * w; return { spear: Math.round(n * 0.4), cav: Math.round(n * 0.2), arch: Math.round(n * 0.3), siege: 0, wall: 100 + 80 * w }; }
  function freshTowns() {
    const o = {};
    MAP.towns.forEach((t) => { const b = npcBase(t.id); o[t.id] = { owner: null, npc: { spear: b.spear, cav: b.cav, arch: b.arch, siege: 0 }, wall: b.wall, wallMax: b.wall, gar: {}, since: 0 }; });
    return o;
  }
  function store(now) {
    const d = db();
    if (!d.war || typeof d.war !== 'object') d.war = { pool: 0, hist: [] };
    const W = d.war;
    now = now || Date.now();
    const wk = weekOf(now);
    if (!W.season || W.season.week !== wk) {
      if (W.season && !W.season.settled) settle(W, now);
      const carry = W.pool || 0;
      Object.assign(W, { season: { week: wk, no: (W.season ? W.season.no || 0 : 0) + 1, start: weekStart(wk), end: seasonEnd(wk), settled: false },
        towns: freshTowns(), sides: {}, players: {}, marches: [], reports: [], pool: carry, fees: 0, tick: now, raidDay: '' });
    }
    if (!W.towns) W.towns = freshTowns();
    return W;
  }
  const live = (W, now) => !W.season.settled && now < W.season.end;

  /* ---------------- 人 ---------------- */
  function sideIdOf(u) { return u.chamber && (db().chambers || []).some((c) => c.id === u.chamber) ? 'c:' + u.chamber : 'u:' + u.id; }
  function sideName(W, sid) {
    const s = W.sides[sid]; if (!s) return '山寨';
    if (s.kind === 'chamber') { const c = (db().chambers || []).find((x) => x.id === s.cid); return c ? c.name : s.name; }
    const u = userOf(s.uid); return u ? u.name + ' 一队' : s.name;
  }
  function cap(P) { return Math.min(RULE.capMax, RULE.capBase + RULE.capPerDay * (P.days || []).length); }
  function owned(W, uid) {   // 这个人名下所有兵：营里 + 训练中 + 驻守 + 路上
    const P = W.players[uid], o = zero(); if (!P) return o;
    addTo(o, P.camp); (P.train || []).forEach((x) => { o[x.k] += x.n; });
    Object.values(W.towns).forEach((t) => addTo(o, t.gar[uid]));
    W.marches.forEach((m) => { if (m.uid === uid) addTo(o, m.troops); });
    return o;
  }
  function sideTowns(W, sid) { return Object.keys(W.towns).filter((id) => W.towns[id].owner === sid); }
  function garTotal(t) { const o = zero(); Object.values(t.gar || {}).forEach((g) => addTo(o, g)); return o; }
  function report(W, r) { W.reports.unshift(r); if (W.reports.length > 80) W.reports.length = 80; }
  function merit(P, k, v) { P.merit = P.merit || {}; P.merit[k] = (P.merit[k] || 0) + v; }
  const meritSum = (P) => Math.round(Object.values(P.merit || {}).reduce((s, v) => s + v, 0));

  /* ---------------- 打一场：进攻方到了城下 ---------------- */
  function fight(W, m, now) {
    const t = W.towns[m.to], tid = m.to;
    if (t.owner === m.side) { t.gar[m.uid] = addTo(t.gar[m.uid] || zero(), m.troops); return; }   // 路上被队友拿下了：直接进城驻守
    const npc = !t.owner, defT = npc ? t.npc : garTotal(t);
    const seed = (Math.floor(now / 1000) ^ (m.id.length * 2654435761)) >>> 0;
    const res = battle({ troops: m.troops, rows: m.rows }, { troops: defT, wall: t.wall, def: tid === 'jzg' ? 0.85 : 1 }, seed);
    const P = W.players[m.uid];
    t.wall = res.wallLeft;
    // 守军伤亡按各家出的兵摊回去
    const defUids = npc ? [] : Object.keys(t.gar);
    if (npc) t.npc = res.left.d;
    else {
      const before = garTotal(t);
      defUids.forEach((uid) => { const g = t.gar[uid]; KINDS.forEach((k) => { g[k] = before[k] ? Math.round(g[k] * res.left.d[k] / before[k]) : 0; }); });
    }
    if (P) merit(P, 'dmg', res.lossD * 0.2);
    defUids.forEach((uid) => { const Q = W.players[uid]; if (Q) merit(Q, 'dmg', res.lossA * 0.2 / Math.max(1, defUids.length)); });
    const prevOwner = t.owner;
    if (res.win === 'a') {
      // 守军剩下的撤回各自兵营
      defUids.forEach((uid) => { const Q = W.players[uid]; if (Q) Q.camp = addTo(Q.camp || zero(), t.gar[uid]); });
      t.gar = {}; t.npc = zero(); t.owner = m.side; t.since = now;
      t.gar[m.uid] = res.left.a;
      if (!npc || t.wall < t.wallMax * 0.3) t.wall = Math.max(t.wall, Math.round(t.wallMax * 0.3));
      if (P) merit(P, 'cap', 40 * weightOf(tid));
    } else {
      if (P) P.camp = addTo(P.camp || zero(), res.left.a);   // 败兵回营
      defUids.forEach((uid) => { const Q = W.players[uid]; if (Q) merit(Q, 'def', 20 / defUids.length); });
    }
    report(W, { id: rid('b'), at: now, town: tid, a: { side: m.side, uid: m.uid, troops: m.troops, rows: m.rows }, d: { side: prevOwner, troops: defT, wall: m.wallBefore != null ? m.wallBefore : null }, seed, win: res.win, lossA: res.lossA, lossD: res.lossD, rounds: res.rounds });
  }
  // NPC 山寨每天找相邻的玩家城打一回
  function npcRaid(W, now) {
    const dk = D.dateKey(now); if (W.raidDay === dk) return false;
    // 每天北京时间 10 点以后才来（大家醒着能看到）
    if (new Date(now + BJ).getUTCHours() < 10) return false;
    W.raidDay = dk;
    const R = mulberry32(weekOf(now) * 97 + Math.floor((now + BJ) / DAY));
    Object.keys(W.towns).forEach((tid) => {
      const t = W.towns[tid]; if (!t.owner) return;
      const from = (TOWN[tid].adj || []).filter((x) => !W.towns[x].owner);
      if (!from.length || R() > RULE.npcRaidChance) return;
      const src = from[Math.floor(R() * from.length)], b = npcBase(src), k = 0.5 + 0.3 * R();
      const troops = { spear: Math.round(b.spear * k), cav: Math.round(b.cav * k), arch: Math.round(b.arch * k), siege: Math.round(4 * k) };
      const seed = Math.floor(R() * 4294967296), defT = garTotal(t), wb = t.wall;
      const res = battle({ troops }, { troops: defT, wall: t.wall, def: tid === 'jzg' ? 0.85 : 1 }, seed);
      t.wall = res.wallLeft;
      const before = garTotal(t), uids = Object.keys(t.gar);
      uids.forEach((uid) => { const g = t.gar[uid]; KINDS.forEach((k2) => { g[k2] = before[k2] ? Math.round(g[k2] * res.left.d[k2] / before[k2]) : 0; }); });
      const prev = t.owner;
      if (res.win === 'a') {
        uids.forEach((uid) => { const Q = W.players[uid]; if (Q) Q.camp = addTo(Q.camp || zero(), t.gar[uid]); });
        t.gar = {}; t.owner = null; t.npc = res.left.a; t.since = now; t.wall = Math.max(t.wall, Math.round(t.wallMax * 0.5));
      } else uids.forEach((uid) => { const Q = W.players[uid]; if (Q) merit(Q, 'def', 20 / uids.length); });
      report(W, { id: rid('b'), at: now, town: tid, npc: true, a: { side: null, troops }, d: { side: prev, troops: defT, wall: wb }, seed, win: res.win, lossA: res.lossA, lossD: res.lossD, rounds: res.rounds });
    });
    return true;
  }

  /* ---------------- 定时：每 5 分钟 ---------------- */
  function tick(now) {
    const W = store(now); let ch = false;
    if (!live(W, now)) { if (!W.season.settled && now >= W.season.end) { settle(W, now); ch = true; } return ch; }
    const dt = Math.min(now - (W.tick || now), 2 * HOUR); W.tick = now;
    const days = dt / DAY, hours = dt / HOUR;
    // 训练好的兵进营
    Object.values(W.players).forEach((P) => {
      const done = (P.train || []).filter((x) => x.ready <= now);
      if (done.length) { done.forEach((x) => { P.camp[x.k] = (P.camp[x.k] || 0) + x.n; }); P.train = P.train.filter((x) => x.ready > now); ch = true; }
    });
    // 到了的队伍：进城或开打（按到达先后）
    const arrived = W.marches.filter((m) => m.arrive <= now).sort((a, b) => a.arrive - b.arrive);
    if (arrived.length) {
      W.marches = W.marches.filter((m) => m.arrive > now);
      arrived.forEach((m) => {
        const t = W.towns[m.to];
        if (m.kind === 'move') { if (t.owner === m.side) t.gar[m.uid] = addTo(t.gar[m.uid] || zero(), m.troops); else { const P = W.players[m.uid]; if (P) P.camp = addTo(P.camp || zero(), m.troops); } }
        else { m.wallBefore = t.wall; fight(W, m, m.arrive); }
      });
      ch = true;
    }
    if (dt > 0) {
      // 吃粮：不够就按缺的比例跑兵
      Object.keys(W.players).forEach((uid) => {
        const P = W.players[uid], n = total(owned(W, uid)); if (!n) return;
        const need = n * RULE.eat * days;
        if ((P.food || 0) >= need) { P.food -= need; return; }
        const short = need - (P.food || 0); P.food = 0;
        const lose = RULE.hungryLoss * short / (n * RULE.eat);   // 缺的部分折成「断粮天数」
        const cut = (o) => { if (o) KINDS.forEach((k) => { o[k] = Math.max(0, Math.round((o[k] || 0) * (1 - lose) * 1000) / 1000); }); };
        cut(P.camp); Object.values(W.towns).forEach((t) => cut(t.gar[uid]));
        P.hungry = now;
      });
      // 玩家城墙慢慢塌；山寨城慢慢补兵补墙；记占城时长、驻守战功
      Object.keys(W.towns).forEach((tid) => {
        const t = W.towns[tid];
        if (t.owner) {
          t.wall = Math.max(0, t.wall - t.wallMax * RULE.wallDecay * days);
          const s = W.sides[t.owner]; if (s) s.score = (s.score || 0) + weightOf(tid) * hours;
          Object.keys(t.gar).forEach((uid) => { const P = W.players[uid]; if (P) merit(P, 'gar', total(t.gar[uid]) * hours / 50); });
        } else {
          const b = npcBase(tid), g = 0.25 * days;   // 一天补回四分之一
          ['spear', 'cav', 'arch'].forEach((k) => { t.npc[k] = Math.min(b[k], (t.npc[k] || 0) + b[k] * g); });
          t.wall = Math.min(t.wallMax, t.wall + t.wallMax * g);
        }
      });
      ch = true;
    }
    if (npcRaid(W, now)) ch = true;
    return ch;
  }

  /* ---------------- 结算：奖池按占城时长、战功分档发 ---------------- */
  function settle(W, now) {
    if (W.season.settled) return;
    W.season.settled = true;
    // 收兵：路上的、训练中的都不算了
    const players = Object.keys(W.players).map((uid) => ({ uid, P: W.players[uid], u: userOf(uid) })).filter((x) => x.u);
    const ok = players.filter((x) => (x.P.days || []).length >= RULE.minDays);
    let pool = W.pool || 0;
    const match = Math.min(RULE.govMatchMax, Math.round(pool * RULE.govMatch), Math.max(0, D.treasury() - 20000));
    if (ok.length && match > 0) { D.ledger('war', -match, '商会战争第 ' + W.season.no + ' 季 金库添奖'); pool += match; }
    const pay = {};
    if (ok.length && pool > 0) {
      const part = Math.floor(pool * RULE.partShare / ok.length);
      ok.forEach((x) => { pay[x.uid] = part; });
      const sides = Object.values(W.sides).filter((s) => (s.score || 0) > 0 && ok.some((x) => x.P.side === s.id));
      const scoreSum = sides.reduce((a, s) => a + s.score, 0), big = pool * (1 - RULE.partShare);
      sides.forEach((s) => {
        const share = big * s.score / scoreSum;
        // 队里按战功排：前两成 3 份、再三成 2 份、其余 1 份，再乘各自战功占比的一半（梯度）
        const mem = ok.filter((x) => x.P.side === s.id).sort((a, b) => meritSum(b.P) - meritSum(a.P));
        const n = mem.length, wts = mem.map((x, i) => (i < Math.ceil(n * 0.2) ? 3 : i < Math.ceil(n * 0.5) ? 2 : 1) * (0.5 + 0.5 * meritSum(x.P) / Math.max(1, meritSum(mem[0].P))));
        const ws = wts.reduce((a, b) => a + b, 0);
        mem.forEach((x, i) => { pay[x.uid] += Math.floor(share * wts[i] / ws); });
      });
      const capOne = Math.max(RULE.capMin, Math.floor(pool * RULE.capShare));
      let paid = 0;
      Object.keys(pay).forEach((uid) => {
        const g = Math.min(capOne, pay[uid]); pay[uid] = g; if (g <= 0) return;
        const u = userOf(uid); u.gold = (u.gold || 0) + g; paid += g;
        D.book(u, 'in', 'reward', g, '商会战争第 ' + W.season.no + ' 季奖励');
      });
      pool -= paid;
    }
    W.pool = Math.max(0, Math.round(pool));   // 没发完的留到下一季
    const rank = Object.values(W.sides).sort((a, b) => (b.score || 0) - (a.score || 0)).map((s) => ({ id: s.id, name: sideName(W, s.id), score: Math.round(s.score || 0), towns: sideTowns(W, s.id).length }));
    W.hist = [{ no: W.season.no, week: W.season.week, at: now, rank: rank.slice(0, 10), pay: pay, players: players.length }].concat(W.hist || []).slice(0, 8);
    const got = Object.keys(pay).filter((k) => pay[k] > 0).length;
    if (D.townNote) D.townNote('【商会战争】第 ' + W.season.no + ' 季收兵：' + Object.keys(W.sides).length + ' 支队伍参战，' + got + ' 人领到奖励。下周一 0 点开新一季');
  }

  /* ---------------- 给前端看的 ---------------- */
  function view(me, now) {
    const W = store(now), P = me ? W.players[me.id] : null, mySide = P ? P.side : null;
    const towns = {};
    Object.keys(W.towns).forEach((tid) => {
      const t = W.towns[tid], g = t.owner ? garTotal(t) : t.npc, n = total(g);
      const mine = t.owner && t.owner === mySide;
      towns[tid] = { owner: t.owner, ownerName: t.owner ? sideName(W, t.owner) : '山寨', since: t.since, wall: Math.round(t.wall), wallMax: t.wallMax, w: weightOf(tid),
        // 别人的城只给个大概（打之前看不到布阵）
        n: mine ? n : null, about: mine ? null : (n < 30 ? '空虚' : n < 80 ? '少' : n < 160 ? '中' : '多'),
        gar: mine ? g : null, myGar: P && t.gar[me.id] ? t.gar[me.id] : null, patrolled: !!(P && P.patrol === D.dateKey(now) + ':' + tid) };
    });
    const sides = Object.values(W.sides).map((s) => ({ id: s.id, name: sideName(W, s.id), score: Math.round(s.score || 0), towns: sideTowns(W, s.id).length, n: s.members.length, me: s.id === mySide }))
      .sort((a, b) => b.score - a.score);
    const out = { ok: true, now, season: W.season, pool: Math.round(W.pool || 0), rule: RULE, units: UNITS, rows: ROWS, towns, sides, live: live(W, now),
      reports: W.reports.slice(0, 30).map((r) => ({ id: r.id, at: r.at, town: r.town, npc: !!r.npc, win: r.win, a: r.a.side ? sideName(W, r.a.side) : '山寨', d: r.d.side ? sideName(W, r.d.side) : '山寨',
        mine: !!(mySide && (r.a.side === mySide || r.d.side === mySide)), lossA: Math.round(r.lossA), lossD: Math.round(r.lossD) })),
      hist: (W.hist || []).slice(0, 3).map((h) => ({ no: h.no, at: h.at, rank: h.rank.slice(0, 5), mine: me && h.pay ? h.pay[me.id] || 0 : 0 })) };
    if (me && !me.tourist) {
      const sid = sideIdOf(me);
      out.can = { side: sid, sideName: sid.startsWith('c:') ? ((db().chambers || []).find((c) => 'c:' + c.id === sid) || {}).name : '自己一队',
        solo: !sid.startsWith('c:'), wealth: D.wealth(me), gold: me.gold || 0 };
    }
    if (P) {
      const own = owned(W, me.id), dk = D.dateKey(now), rd = P.rd && P.rd.d === dk ? P.rd.n : 0;
      out.me = { side: P.side, camp: P.camp, train: P.train, food: Math.round(P.food || 0), eat: Math.round(total(own) * RULE.eat), days: (P.days || []).length, rollToday: (P.days || []).indexOf(dk) > -1,
        cap: cap(P), own: own, ownN: total(own), recruitLeft: Math.max(0, RULE.recruitDay - rd), cheapLeft: Math.max(0, RULE.recruitCheap - rd), merit: meritSum(P), meritBy: P.merit || {},
        march: W.marches.filter((m) => m.uid === me.id).map((m) => ({ id: m.id, kind: m.kind, to: m.to, troops: m.troops, arrive: m.arrive, start: m.start })), hungry: !!(P.hungry && now - P.hungry < 6 * HOUR && (P.food || 0) < total(own) * RULE.eat) };
      out.reachable = reachable(W, P.side);
      out.foodItems = Object.keys(me.bag || {}).filter((k) => (me.bag[k] || 0) > 0 && D.food(k) > 0).map((k) => ({ k, name: D.itemName(k), n: me.bag[k], per: Math.round(D.price(k) * 100) / 100 }));
    }
    return out;
  }
  // 能打哪些城：跟自家城相邻的；一座都没有时哪都能打
  function reachable(W, sid) {
    const mine = sideTowns(W, sid); if (!mine.length) return Object.keys(W.towns).filter((x) => W.towns[x].owner !== sid);
    const s = new Set(); mine.forEach((x) => (TOWN[x].adj || []).forEach((y) => { if (W.towns[y].owner !== sid) s.add(y); }));
    return Array.from(s);
  }
  function marchMin(W, sid, to) {
    const mine = sideTowns(W, sid).filter((x) => (TOWN[x].adj || []).indexOf(to) > -1);
    if (!mine.length) return RULE.firstMarch;
    const km = Math.min.apply(null, mine.map((x) => kmBetween(x, to)));
    return Math.min(RULE.marchMax, Math.round(RULE.marchBase + km * RULE.marchPerKm));
  }
  function report1(W, id) {
    const r = W.reports.find((x) => x.id === id); if (!r) return null;
    return Object.assign({}, r, { aName: r.a.side ? sideName(W, r.a.side) : '山寨', dName: r.d.side ? sideName(W, r.d.side) : '山寨', townName: TOWN[r.town].name,
      // 布阵和兵力打完才公开
      a: { troops: r.a.troops, rows: r.a.rows || defRows() }, d: { troops: r.d.troops, wall: r.d.wall } });
  }

  /* ---------------- 接口 ---------------- */
  function route(req, res, p, method, me) {
    const bad = (m, s) => D.json(res, s || 400, { error: m });
    if (!me || me.tourist) return bad('登录后才能参加商会战争', 401);
    const now = Date.now();
    if (method === 'GET') {
      const u = new URL(req.url || p, 'http://x'), rep = u.searchParams.get('report');
      if (rep) { const r = report1(store(now), rep); return r ? D.json(res, 200, { ok: true, report: r }) : bad('战报找不到了', 404); }
      return D.json(res, 200, view(me, now));
    }
    return D.withBody(req, res, (b) => {
      b = b || {};
      const W = store(now), op = b.op, dk = D.dateKey(now);
      const done = (msg) => { D.save(); return D.json(res, 200, Object.assign(view(me, now), { msg: msg || '' })); };
      if (op === 'admin') {
        if (!D.isAdmin(me)) return bad('只有管理员能操作', 403);
        if (b.do === 'settle') { settle(W, now); return done('已结算'); }
        return bad('不认识的操作');
      }
      if (!live(W, now)) return bad('这一季已经收兵，下周一 0 点开新一季');
      let P = W.players[me.id];
      if (op === 'join') {
        if (P) return bad('这一季已经报过名了');
        const sid = sideIdOf(me);
        if (!sid.startsWith('c:') && D.wealth(me) < RULE.soloWealth) return bad('不在商会的，身家要满 ' + RULE.soloWealth + ' 才能自己一队（或者先进个商会）');
        if ((me.gold || 0) < RULE.fee) return bad('报名费 ' + RULE.fee + ' 金币，金币不够');
        me.gold -= RULE.fee; D.book(me, 'out', 'other', RULE.fee, '商会战争报名费');
        W.pool = (W.pool || 0) + RULE.fee; W.fees = (W.fees || 0) + RULE.fee;
        if (!W.sides[sid]) W.sides[sid] = sid.startsWith('c:') ? { id: sid, kind: 'chamber', cid: sid.slice(2), name: '', members: [], score: 0 } : { id: sid, kind: 'solo', uid: me.id, name: me.name, members: [], score: 0 };
        W.sides[sid].members.push(me.id);
        W.players[me.id] = { side: sid, at: now, camp: zero(), train: [], food: 0, days: [dk], merit: { att: 10 } };
        return done('报名了，今天已点卯。先去兵营募兵、运粮');
      }
      if (!P) return bad('先报名');
      if (op === 'roll') {   // 点卯：一天一次，出勤天数 +1（带兵上限跟着涨）
        P.days = P.days || [];
        if (P.days.indexOf(dk) > -1) return bad('今天点过卯了');
        P.days.push(dk); merit(P, 'att', 10);
        return done('点卯了，出勤 ' + P.days.length + ' 天，带兵上限 ' + cap(P));
      }
      if (op === 'recruit') {
        const k = b.k, n = Math.floor(Number(b.n) || 0);
        if (!UNITS[k]) return bad('选一个兵种');
        if (n < 1) return bad('至少募 1 个');
        const rd = P.rd && P.rd.d === dk ? P.rd.n : 0;
        if (rd + n > RULE.recruitDay) return bad('今天还能募 ' + Math.max(0, RULE.recruitDay - rd) + ' 个');
        if (total(owned(W, me.id)) + n > cap(P)) return bad('带兵上限 ' + cap(P) + '（每天点卯 +' + RULE.capPerDay + '）');
        const cheap = Math.max(0, Math.min(n, RULE.recruitCheap - rd)), cost = Math.round(UNITS[k].cost * (cheap + (n - cheap) * RULE.cheapMul));
        if ((me.gold || 0) < cost) return bad('要 ' + cost + ' 金币');
        me.gold -= cost; D.book(me, 'out', 'other', cost, '募兵 ' + UNITS[k].name + ' ' + n);
        const toPool = Math.round(cost * RULE.poolShare); W.pool = (W.pool || 0) + toPool;
        D.ledger('war', cost - toPool, '商会战争募兵费');
        P.rd = { d: dk, n: rd + n };
        P.train = P.train || []; P.train.push({ k, n, ready: now + RULE.trainMs });
        return done('募了 ' + n + ' 个' + UNITS[k].name + '，花了 ' + cost + ' 金币，2 小时后练好');
      }
      if (op === 'food') {   // 运粮：仓库里吃的按行情折成粮
        const list = Array.isArray(b.items) ? b.items : [{ k: b.k, n: b.n }];
        let got = 0; const parts = [];
        for (const it of list) {
          const k = it && it.k, n = Math.floor(Number(it && it.n) || 0);
          if (!k || n < 1 || !(D.food(k) > 0)) continue;
          const have = (me.bag || {})[k] || 0, m = Math.min(have, n); if (m < 1) continue;
          me.bag[k] = have - m; if (!me.bag[k]) delete me.bag[k];
          const v = m * D.price(k); got += v; parts.push(D.itemName(k) + ' ' + m);
        }
        if (!got) return bad('选要运的吃的');
        P.food = (P.food || 0) + got; P.hungry = 0;
        return done('运了 ' + parts.join('、') + '，折成 ' + Math.round(got) + ' 粮');
      }
      if (op === 'attack' || op === 'move') {
        const to = b.to, t = W.towns[to];
        if (!t) return bad('选一座城');
        const troops = zero(); KINDS.forEach((k) => { troops[k] = Math.max(0, Math.floor(Number((b.troops || {})[k]) || 0)); });
        if (!total(troops)) return bad('至少派 1 个兵');
        // 兵从哪来：兵营（默认），或从某座自家城抽调
        const from = b.from && W.towns[b.from] && W.towns[b.from].owner === P.side ? b.from : null;
        const src = from ? W.towns[from].gar[me.id] || zero() : P.camp;
        if (KINDS.some((k) => troops[k] > (src[k] || 0))) return bad((from ? TOWN[from].name + '驻军' : '兵营') + '里没这么多兵');
        if (op === 'move') {
          if (t.owner !== P.side) return bad('只能派兵去自家的城驻守');
          if (from === to) return bad('已经在这座城了');
        } else {
          if (t.owner === P.side) return bad('这是自家的城');
          if (reachable(W, P.side).indexOf(to) < 0) return bad('只能打跟自家城相邻的城');
          if (W.marches.some((m) => m.uid === me.id && m.kind === 'attack')) return bad('你已经有一支队伍在路上了（一人同时带一队）');
        }
        KINDS.forEach((k) => { src[k] -= troops[k]; });
        const rows = {}; KINDS.forEach((k) => { const r = Math.floor(Number((b.rows || {})[k])); rows[k] = r >= 0 && r <= 2 ? r : UNITS[k].row; });
        const min = op === 'move' ? RULE.moveMin : marchMin(W, P.side, to);
        W.marches.push({ id: rid('m'), uid: me.id, side: P.side, kind: op, from: from, to, troops, rows, start: now, arrive: now + min * 60000 });
        return done((op === 'move' ? '派去' + TOWN[to].name + '驻守' : '出征' + TOWN[to].name) + '，' + (min >= 60 ? Math.floor(min / 60) + ' 小时' + (min % 60 ? min % 60 + ' 分' : '') : min + ' 分钟') + '后到');
      }
      if (op === 'back') {   // 把某座城的驻军撤回兵营（马上）
        const t = W.towns[b.from]; if (!t || !t.gar[me.id]) return bad('那里没有你的兵');
        P.camp = addTo(P.camp || zero(), t.gar[me.id]); delete t.gar[me.id];
        return done('撤回兵营了');
      }
      if (op === 'patrol') {   // 巡城：每天一次，补城墙
        const t = W.towns[b.to]; if (!t || t.owner !== P.side) return bad('只能巡自家的城');
        if (P.patrolDay === dk) return bad('今天巡过城了');
        P.patrolDay = dk; P.patrol = dk + ':' + b.to;
        t.wall = Math.min(t.wallMax, t.wall + t.wallMax * RULE.patrol); merit(P, 'patrol', 5);
        return done('巡了' + TOWN[b.to].name + '，城墙补到 ' + Math.round(t.wall) + '/' + t.wallMax);
      }
      return bad('不认识的操作');
    });
  }
  function info(me) {   // 首页小提示：有没有在打
    const W = store(); const P = me && W.players[me.id];
    return { live: live(W, Date.now()), no: W.season.no, in: !!P, roll: P ? (P.days || []).indexOf(D.dateKey(Date.now())) < 0 : false };
  }
  return { route, tick, info, RULE, UNITS, _t: { battle, mulberry32, weekOf, weekStart, seasonEnd, store, settle, reachable, marchMin, owned, TOWN } };
};
module.exports.battle = battle;
module.exports.UNITS = UNITS;
