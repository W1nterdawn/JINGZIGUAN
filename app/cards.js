/* 茶馆牌桌：斗地主、炸金花。拿仓库里的作物当筹码，真人组局，缺人可以补 NPC。
 *
 * 规则全在服务器算：发牌、叫分、出牌合不合法、比牌大小、结算。前端只拿自己的手牌和公开信息。
 * 牌桌状态存在 db.cards（很小），每次有人请求时顺手推进：NPC 出牌、超时托管、开下一局、清理空桌。
 *
 * 筹码：开桌时选一样作物和底注（几筐）。输赢直接在两边仓库里加减；输家不够就有多少给多少。
 * 保险：筹码只用白萝卜；底注不设上限，入座要有 6 倍底注（输了付得起）；
 *       每局每个真人交茶位费进金库：底注越大越贵（底注 × 1 金币，最少 5），不抽水。
 */
const RULE = {
  item: 'radish', seatMul: 6, fee: 5, feePer: 1, npcFloor: 20000, npcGuard: false,   // 茶位费：每局每人 底注 × feePer 金币，最少 fee；不抽水
    // 金库低于 npcFloor 金币时 NPC 不陪打
  // 和 NPC 打的「手气」：真人拿到全桌最好那手时，有一定概率和 NPC 换牌（只换牌、不动钱）。
  // 底注超过 tiltStake 才有 tiltBase；今天对 NPC 净赢超过 tiltFrom 筐，每多 tiltPer 筐再加 0.1；最多 tiltMax。
  // 按「净赢」算：输回去了就松下来，有赢有输
  tiltBase: { ddz: 0.2, zjh: 0.1 }, tiltStake: 500, tiltFrom: 1000, tiltPer: 2500, tiltMax: { ddz: 0.5, zjh: 0.3 },   // 封顶时：斗地主胜率约 37%，炸金花两人约 35%
  // 赢多了强制回收：当天对 NPC 净赢超过 rigFrom 筐，就按概率把该赢的好牌换给 NPC，赢回 rigFrom 以内后自动恢复公平
  rigFrom: 1000, rigBase: 0.5, rigGain: 0.4, rigSpan: 1000, rigMax: 0.9,
  turnMs: 25000, bidMs: 15000, npcMs: 1200, showMs: 6000, idleMs: 120000,
  ddz: { seats: 3, multCap: 4 },
  zjh: { min: 2, max: 5, capMul: 4, rounds: 8 }
};
const NPC_NAMES = ['王掌柜', '刘船工', '赵货郎', '孙大娘', '周先生', '吴老汉', '郑铁匠', '冯婶'];

/* ---------------- 牌 ---------------- */
// 0..51：点数 3..15（A=14，2=15），花色 i%4；52 小王(16)，53 大王(17)
const rankOf = (c) => (c >= 52 ? 16 + (c - 52) : 3 + Math.floor(c / 4));
function deck(n) { const d = []; for (let i = 0; i < n; i++) d.push(i); for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; }
const byRank = (a, b) => rankOf(a) - rankOf(b) || a - b;

/* ---------------- 斗地主牌型 ---------------- */
// 返回 { t: 类型, r: 主点数, n: 张数, k: 连的长度 } 或 null
function ddzType(cards) {
  const n = cards.length;
  if (!n) return null;
  const rs = cards.map(rankOf).sort((a, b) => a - b), cnt = {};
  rs.forEach((r) => { cnt[r] = (cnt[r] || 0) + 1; });
  const keys = Object.keys(cnt).map(Number).sort((a, b) => a - b);
  const consecutive = (arr) => arr.every((v, i) => i === 0 || v === arr[i - 1] + 1) && arr[arr.length - 1] <= 14;
  if (n === 2 && cnt[16] && cnt[17]) return { t: 'rocket', r: 17, n: 2 };
  if (n === 1) return { t: 'single', r: rs[0], n: 1 };
  if (n === 2 && keys.length === 1) return { t: 'pair', r: rs[0], n: 2 };
  if (n === 3 && keys.length === 1) return { t: 'triple', r: rs[0], n: 3 };
  if (n === 4 && keys.length === 1) return { t: 'bomb', r: rs[0], n: 4 };
  if (n === 4 && keys.length === 2) { const tr = keys.find((k) => cnt[k] === 3); if (tr) return { t: 'triple1', r: tr, n: 4 }; }
  if (n === 5 && keys.length === 2) { const tr = keys.find((k) => cnt[k] === 3), pr = keys.find((k) => cnt[k] === 2); if (tr && pr) return { t: 'triple2', r: tr, n: 5 }; }
  if (n >= 5 && keys.length === n && consecutive(keys)) return { t: 'straight', r: keys[n - 1], n: n, k: n };
  if (n >= 6 && n % 2 === 0 && keys.length === n / 2 && keys.every((k) => cnt[k] === 2) && consecutive(keys)) return { t: 'pairs', r: keys[keys.length - 1], n: n, k: n / 2 };
  if (n === 6) { const f = keys.find((k) => cnt[k] === 4); if (f) return { t: 'four2', r: f, n: 6 }; }
  if (n === 8) { const f = keys.find((k) => cnt[k] === 4); if (f && keys.filter((k) => k !== f).every((k) => cnt[k] === 2 && k < 16) && keys.length === 3) return { t: 'four22', r: f, n: 8 }; }
  // 飞机：连着的三张（2 和王不能连），可以带同样多的单张或对子
  const tri = keys.filter((k) => cnt[k] >= 3 && k <= 14);
  for (let len = tri.length; len >= 2; len--) {
    for (let s = tri.length - len; s >= 0; s--) {
      const run = tri.slice(s, s + len);
      if (!consecutive(run)) continue;
      const rest = {}; Object.keys(cnt).forEach((k) => { rest[k] = cnt[k]; }); run.forEach((k) => { rest[k] -= 3; });
      const left = Object.keys(rest).filter((k) => rest[k] > 0).map(Number);
      const leftN = left.reduce((a, k) => a + rest[k], 0);
      if (n === len * 3) return { t: 'plane', r: run[len - 1], n: n, k: len };
      if (n === len * 4 && leftN === len) return { t: 'plane1', r: run[len - 1], n: n, k: len };
      if (n === len * 5 && leftN === len * 2 && left.every((k) => rest[k] === 2 && k < 16)) return { t: 'plane2', r: run[len - 1], n: n, k: len };
    }
  }
  return null;
}
// a 能不能压 b（b 为空表示自己出头）
function ddzBeats(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.t === 'rocket') return true;
  if (b.t === 'rocket') return false;
  if (a.t === 'bomb' && b.t !== 'bomb') return true;
  if (a.t !== b.t || a.n !== b.n) return false;
  return a.r > b.r;
}
// 手牌里所有能出的组合（给 NPC 和托管用；只列常用的，够打）
function ddzMoves(hand) {
  const by = {}; hand.forEach((c) => { const r = rankOf(c); (by[r] = by[r] || []).push(c); });
  const ranks = Object.keys(by).map(Number).sort((a, b) => a - b), out = [];
  const take = (r, k) => by[r].slice(0, k);
  ranks.forEach((r) => {
    out.push(take(r, 1));
    if (by[r].length >= 2) out.push(take(r, 2));
    if (by[r].length >= 3) {
      out.push(take(r, 3));
      ranks.forEach((o) => { if (o !== r) { out.push(take(r, 3).concat(take(o, 1))); if (by[o].length >= 2 && o < 16) out.push(take(r, 3).concat(take(o, 2))); } });
    }
    if (by[r].length === 4) out.push(take(r, 4));
  });
  if (by[16] && by[17]) out.push([by[16][0], by[17][0]]);
  // 顺子、连对
  const seq = ranks.filter((r) => r <= 14);
  for (let i = 0; i < seq.length; i++) {
    for (let j = i; j < seq.length && seq[j] === seq[i] + (j - i); j++) {
      const len = j - i + 1, run = seq.slice(i, j + 1);
      if (len >= 5) out.push(run.map((r) => by[r][0]));
      if (len >= 3 && run.every((r) => by[r].length >= 2)) out.push([].concat(...run.map((r) => take(r, 2))));
      if (len >= 2 && run.every((r) => by[r].length >= 3)) out.push([].concat(...run.map((r) => take(r, 3))));
    }
  }
  return out.map((cs) => ({ cs: cs, ty: ddzType(cs) })).filter((m) => m.ty);
}
// NPC / 托管：出头时出最小的非炸弹组合（优先多张）；跟牌时用最小能压的，队友出的牌不压
function ddzAI(hand, last, lastIsMate) {
  const ms = ddzMoves(hand);
  if (!last) {
    const nb = ms.filter((m) => m.ty.t !== 'bomb' && m.ty.t !== 'rocket');
    const pool = nb.length ? nb : ms;
    pool.sort((a, b) => a.ty.r - b.ty.r || b.cs.length - a.cs.length);
    // 剩一手能走完就直接走
    const all = ms.find((m) => m.cs.length === hand.length);
    return (all || pool[0]).cs;
  }
  if (lastIsMate) return null;
  const ok = ms.filter((m) => ddzBeats(m.ty, last));
  if (!ok.length) return null;
  const nb = ok.filter((m) => m.ty.t !== 'bomb' && m.ty.t !== 'rocket');
  if (nb.length) { nb.sort((a, b) => a.ty.r - b.ty.r); return nb[0].cs; }
  // 只有炸弹能压：对方手牌少才炸
  return hand.length <= 6 || last.r >= 14 ? ok.sort((a, b) => a.ty.r - b.ty.r)[0].cs : null;
}
/* ---------- 加强版 NPC（斗地主）----------
 * 手牌拆成组合，估「还要几手出完」（越少越好）；出头时挑出完后手数最少的组合，跟牌时挑压得住又不拆好牌的；
 * 炸弹、王炸、2 留着关键时刻用；对手快出完了就什么都上；队友在赢就让。 */
function ddzTurns(hand) {
  const cnt = {}; hand.forEach((c) => { const r = rankOf(c); cnt[r] = (cnt[r] || 0) + 1; });
  let turns = 0;
  if (cnt[16] && cnt[17]) { turns++; delete cnt[16]; delete cnt[17]; }
  Object.keys(cnt).forEach((r) => { if (cnt[r] === 4) { turns++; delete cnt[r]; } });
  // 顺子：从 3 往上找连着的单张，够 5 张就拆出来（尽量长）
  for (let guard = 0; guard < 4; guard++) {
    let best = null;
    for (let st = 3; st <= 10; st++) {
      let e = st; while (e <= 14 && cnt[e] >= 1) e++;
      if (e - st >= 5 && (!best || e - st > best[1] - best[0])) best = [st, e];
    }
    if (!best) break;
    // 拆了顺子会多出来散牌的不拆（三张、对子留着）
    let breaks = 0; for (let r = best[0]; r < best[1]; r++) if (cnt[r] >= 2) breaks++;
    if (breaks > 2) break;
    for (let r = best[0]; r < best[1]; r++) { cnt[r]--; if (!cnt[r]) delete cnt[r]; }
    turns++;
  }
  let tri = 0, pair = 0, single = 0;
  Object.keys(cnt).forEach((r) => { if (cnt[r] === 3) tri++; else if (cnt[r] === 2) pair++; else if (cnt[r] === 1) single++; });
  // 三张可以带一张或一对，带走的不再单独算一手
  let carry = tri;
  const s1 = Math.min(single, carry); single -= s1; carry -= s1;
  const p1 = Math.min(pair, carry); pair -= p1;
  return turns + tri + pair + single;
}
function without(hand, cs) { const out = hand.slice(); cs.forEach((c) => { const i = out.indexOf(c); if (i >= 0) out.splice(i, 1); }); return out; }
// ctx: { last, mate: 上一手是队友出的, enemyMin: 对手里最少还剩几张, lord: 我是不是地主 }
function ddzSmart(hand, ctx) {
  const ms = ddzMoves(hand);
  const isBomb = (m) => m.ty.t === 'bomb' || m.ty.t === 'rocket';
  const all = ms.find((m) => m.cs.length === hand.length);
  const enemyMin = ctx.enemyMin == null ? 17 : ctx.enemyMin, danger = enemyMin <= 2;
  // 用了大牌（2、王）或炸弹要扣分：留着收尾
  const cost = (m) => { const left = without(hand, m.cs); let c = ddzTurns(left) * 10; if (isBomb(m)) c += danger ? 0 : 25; m.cs.forEach((x) => { if (rankOf(x) >= 15) c += danger ? 0 : 4; }); return c + m.ty.r * 0.1; };
  // 记牌：外面（对手手里）还有没有能压住这一手的
  const rest = ctx.rest;
  const restBomb = rest ? (Object.keys(rest).some((r) => rest[r] === 4) || (rest[16] && rest[17])) : true;
  const isTop = (m) => {
    if (!rest || isBomb(m) || restBomb) return false;
    const need = { single: 1, pair: 2, triple: 3, triple1: 3, triple2: 3 }[m.ty.t];
    if (!need) return false;
    return !Object.keys(rest).some((r) => +r > m.ty.r && rest[r] >= need);
  };
  if (!ctx.last) {
    if (all) return all.cs;
    let pool = ms.filter((m) => !isBomb(m));
    // 一锤定音：出一手外面压不住的，剩下的正好一手出完 → 先出它，下一轮直接走
    const tops = pool.filter((m) => isTop(m) && ddzTurns(without(hand, m.cs)) <= 1);
    if (tops.length) return tops.sort((a, b) => cost(a) - cost(b))[0].cs;
    if (!pool.length) pool = ms;
    // 对手只剩一张：别出单张（除非是最大的单张），先出对子、连的
    if (enemyMin === 1) { const ns = pool.filter((m) => m.ty.t !== 'single'); if (ns.length) pool = ns; else pool = pool.slice().sort((a, b) => b.ty.r - a.ty.r).slice(0, 1); }
    if (enemyMin === 2) { const np = pool.filter((m) => m.ty.t !== 'pair'); if (np.length) pool = np; }
    pool.sort((a, b) => cost(a) - cost(b) || b.cs.length - a.cs.length);
    return pool[0].cs;
  }
  // 跟牌
  const ok = ms.filter((m) => ddzBeats(m.ty, ctx.last));
  if (!ok.length) return null;
  if (all && ok.indexOf(all) >= 0) return all.cs;
  if (ctx.mate) {
    // 队友出的：一般让；队友出得很小、自己能顺手走掉一大块才接
    return null;
  }
  const base = ddzTurns(hand) * 10;
  let pick = ok.filter((m) => !isBomb(m)).sort((a, b) => cost(a) - cost(b))[0];
  // 压这一手用外面压不住的、压完剩下一手就能走完 → 用它（下一轮直接出完）
  const fin = ok.filter((m) => !isBomb(m) && isTop(m) && ddzTurns(without(hand, m.cs)) <= 1)[0];
  if (fin) return fin.cs;
  if (pick) {
    // 不急的时候，压这一手会把好牌拆散（多出 2 手以上）就先不要
    if (!danger && enemyMin > 6 && cost(pick) - base > 20 && Math.random() < 0.7) return null;
    return pick.cs;
  }
  // 只剩炸弹能压：对手快走完、或炸完自己也快走完、或对方出的是大牌才炸
  const bomb = ok.slice().sort((a, b) => a.ty.r - b.ty.r)[0];
  if (enemyMin <= 5 || ddzTurns(without(hand, bomb.cs)) <= 2 || ctx.last.r >= 15) return bomb.cs;
  return null;
}
// 斗地主一手牌有多好（越大越好）：大牌、炸弹、王炸、能几手出完
function ddzPower(hand) {
  const rs = hand.map(rankOf), twos = rs.filter((r) => r === 15).length, jokers = rs.filter((r) => r >= 16).length;
  const bombs = Object.values(rs.reduce((m, r) => (m[r] = (m[r] || 0) + 1, m), {})).filter((v) => v === 4).length;
  return twos * 1.2 + jokers * 1.5 + bombs * 2.5 + (rs.includes(16) && rs.includes(17) ? 1.5 : 0) + Math.max(0, 9 - ddzTurns(hand)) * 0.8;
}
function ddzBidSmart(hand) {
  const score = ddzPower(hand);
  return score >= 8 ? 3 : score >= 6 ? 2 : score >= 4.5 ? 1 : 0;
}
/* ---------- 加强版 NPC（炸金花）：按「这手牌能赢一副随机牌的概率」决定 ---------- */
let ZJH_PCT = null;
function zjhPct(cards) {
  if (!ZJH_PCT) {
    const all = [];
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) all.push(zjhScore([a, b, c]) + zjhClass([a, b, c]) * 1e9);
    ZJH_PCT = Float64Array.from(all).sort();
  }
  const v = zjhScore(cards) + zjhClass(cards) * 1e9;
  let lo = 0, hi = ZJH_PCT.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ZJH_PCT[m] < v) lo = m + 1; else hi = m; }
  return lo / ZJH_PCT.length;
}
function ddzBidAI(hand) {
  const rs = hand.map(rankOf), big = rs.filter((r) => r >= 15).length, bombs = Object.values(rs.reduce((m, r) => (m[r] = (m[r] || 0) + 1, m), {})).filter((v) => v === 4).length;
  const score = big + bombs * 2 + (rs.includes(16) && rs.includes(17) ? 2 : 0);
  return score >= 6 ? 3 : score >= 4 ? 2 : score >= 3 ? 1 : 0;
}

/* ---------------- 炸金花牌型 ---------------- */
// 52 张，点数 A > K > … > 3 > 2。顺子（含顺金）：AKQ 最大，A23 第二，再 KQJ、QJ10 … 234 最小。返回可比较的分数（越大越大）
function zjhScore(cards) {
  const rs = cards.map(rankOf).map((r) => (r === 15 ? 2 : r)).sort((a, b) => b - a), su = cards.map((c) => c % 4);
  const flush = su[0] === su[1] && su[1] === su[2];
  let straight = rs[0] - rs[1] === 1 && rs[1] - rs[2] === 1, top = rs[0];
  if (top === 14) top = 15;                                                          // AKQ 记 15，最大
  if (!straight && rs[0] === 14 && rs[1] === 3 && rs[2] === 2) { straight = true; top = 14; }   // A23 记 14，排第二
  let cls, key;
  if (rs[0] === rs[1] && rs[1] === rs[2]) { cls = 6; key = [rs[0]]; }
  else if (straight && flush) { cls = 5; key = [top]; }
  else if (flush) { cls = 4; key = rs; }
  else if (straight) { cls = 3; key = [top]; }
  else if (rs[0] === rs[1] || rs[1] === rs[2]) { const pr = rs[1], k = rs[0] === rs[1] ? rs[2] : rs[0]; cls = 2; key = [pr, k]; }
  else { cls = 1; key = rs; }
  return key.reduce((a, v) => a * 16 + v, cls * 4096) * (key.length === 1 ? 256 : key.length === 2 ? 16 : 1);
}
const ZJH_NAME = { 6: '豹子', 5: '顺金', 4: '金花', 3: '顺子', 2: '对子', 1: '单张' };
function zjhClass(cards) {
  const rs = cards.map(rankOf).map((r) => (r === 15 ? 2 : r)).sort((a, b) => b - a), su = cards.map((c) => c % 4);
  const flush = su[0] === su[1] && su[1] === su[2];
  const straight = (rs[0] - rs[1] === 1 && rs[1] - rs[2] === 1) || (rs[0] === 14 && rs[1] === 3 && rs[2] === 2);
  if (rs[0] === rs[1] && rs[1] === rs[2]) return 6;
  if (straight && flush) return 5; if (flush) return 4; if (straight) return 3;
  if (rs[0] === rs[1] || rs[1] === rs[2]) return 2; return 1;
}
// 炸金花里 2 最小、A 最大：手牌按这个从大到小排（对子挨在一起），免得 2 排在最右像最大的牌
const zr = (c) => { const r = rankOf(c); return r === 15 ? 2 : r; };
const zjhSort = (cs) => cs.slice().sort((a, b) => zr(b) - zr(a) || a - b);
const ZF = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const zf = (r) => ZF[r] || String(r);
// 牌型说明：对子说对几，散牌/金花说几大，顺子说哪三张
function zjhLabel(cards) {
  const c = zjhClass(cards), rs = cards.map(zr).sort((a, b) => b - a);
  if (c === 6) return '豹子 · 三个' + zf(rs[0]);
  if (c === 5 || c === 3) { const seq = rs.join() === '14,3,2' ? 'A 2 3' : rs.slice().reverse().map(zf).join(' '); return ZJH_NAME[c] + ' · ' + seq; }
  if (c === 2) return '对子 · 对' + zf(rs[1]);
  return ZJH_NAME[c] + ' · ' + zf(rs[0]) + ' 大';
}
function zjhCmp(a, b) { const ca = zjhClass(a), cb = zjhClass(b); return ca !== cb ? ca - cb : zjhScore(a) - zjhScore(b); }

module.exports = function (D) {
  // D: getDb, save, json, withBody, book, ledger, treasury(), dateKey, itemName(k), price(k), contraband(k)
  const db = () => D.getDb();
  function store() { const d = db(); if (!d.cards || typeof d.cards !== 'object') d.cards = { tables: [] }; if (!Array.isArray(d.cards.tables)) d.cards.tables = []; return d.cards; }
  const userOf = (id) => db().users.find((u) => u.id === id);
  const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function today(u) { const dk = D.dateKey(Date.now()); if (!u.cardDay || u.cardDay.d !== dk) u.cardDay = { d: dk, npcWin: 0, npcNet: 0, net: 0 }; return u.cardDay; }
  // 总输赢（排行用）：第一次记的时候把今天已有的输赢带上，之前的没记录
  function addAll(u, v) { if (u.cardAll == null) u.cardAll = (today(u).net || 0) - v; u.cardAll += v; }
  // 赢萝卜排行：今日 / 总榜，按净赢多少排；前 10 名 + 我自己
  function rankOf2(me) {
    const dk = D.dateKey(Date.now()), us = db().users.filter((u) => !u.tourist);
    const mk = (val) => {
      const all = us.map((u) => ({ u: u, v: val(u) })).filter((x) => x.v).sort((a, b) => b.v - a.v);
      // 榜上只排赢了的；我输了也给我看自己那一行
      const out = all.filter((x) => x.v > 0).slice(0, 10).map((x, i) => ({ i: i + 1, name: x.u.name, v: x.v, me: x.u.id === me.id }));
      const mi = all.findIndex((x) => x.u.id === me.id);
      if (mi >= 0 && !out.some((x) => x.me)) out.push({ i: mi + 1, name: me.name, v: all[mi].v, me: true });
      return out;
    };
    return { today: mk((u) => (u.cardDay && u.cardDay.d === dk ? u.cardDay.net : 0)), all: mk((u) => u.cardAll || 0) };
  }
  const have = (u, k) => ((u && u.bag) || {})[k] || 0;
  const feeOf = (stake) => Math.max(RULE.fee, Math.round((stake || 0) * RULE.feePer));

  /* 筹码进出：真人从仓库扣/加；NPC 有无限筹码，但真人赢 NPC 的每天有上限 */
  function payOut(t, seat, n) {   // 从这个座位拿走 n，返回实际拿到的
    const s = t.seats[seat];
    if (s.npc) return n;
    const u = userOf(s.uid); if (!u) return 0;
    const got = Math.min(n, have(u, t.item));
    u.bag[t.item] = have(u, t.item) - got; if (!u.bag[t.item]) delete u.bag[t.item];
    today(u).net -= got; addAll(u, -got);
    t.hn = (t.hn || 0) - got; if (t.hd) t.hd[seat] = (t.hd[seat] || 0) - got;
    return got;
  }
  function payIn(t, seat, n, fromNpc) {   // 给这个座位 n（fromNpc：其中有多少来自 NPC）
    const s = t.seats[seat];
    if (s.npc) return;
    const u = userOf(s.uid); if (!u) return;
    const dd = today(u);
    // NPC 的筹码是凭空来的：赢了照付，记下今天从 NPC 赢了多少（发牌那边据此变难，见 tiltOdds）
    const give = n;
    if (fromNpc > 0) dd.npcWin = (dd.npcWin || 0) + Math.min(fromNpc, n);
    u.bag = u.bag || {}; u.bag[t.item] = have(u, t.item) + give;
    dd.net += give; addAll(u, give);
    t.hn = (t.hn || 0) + give; if (t.hd) t.hd[seat] = (t.hd[seat] || 0) + give;
  }
  /* NPC 的输赢走金库：一局打完，真人之间是零和的，真人合起来净赢多少就是 NPC 输了多少。
   * 按当时行情折成金币，先记在账上，每 10 分钟并成一笔进出金库（不然一局一条，账本会刷屏） */
  function npcSettle(t) {
    const n = t.hn || 0, hd = t.hd || []; t.hn = 0; t.hd = null;
    if (!n || !t.seats.some((s) => s.npc)) return;
    // 记到人头上：这局对 NPC 净赢/净输多少（一桌几个真人时，按各自这局的输赢比例分）
    const side = t.seats.map((s, i) => (!s.npc && (n > 0 ? hd[i] > 0 : hd[i] < 0) ? Math.abs(hd[i]) : 0)), sum = side.reduce((x, y) => x + y, 0);
    if (sum > 0) t.seats.forEach((s, i) => { if (!side[i]) return; const u = userOf(s.uid); if (!u) return; const dd = today(u); dd.npcNet = (dd.npcNet != null ? dd.npcNet : (dd.net || 0)) + n * side[i] / sum; });
    const st = store(), a = st.npcAcc || (st.npcAcc = { n: 0, gold: 0, hands: 0 });
    let pr = 0; try { pr = D.price(t.item) || 0; } catch (e) {}
    a.n += n; a.gold += n * pr; a.hands++;
  }
  function npcFlush(now, force) {
    const st = store(), a = st.npcAcc;
    if (!a || !a.hands || (!force && now - (st.npcFlushAt || 0) < 10 * 60000)) return false;
    st.npcFlushAt = now;
    const g = Math.round(a.gold);
    if (g) D.ledger('cards', -g, '茶馆 NPC ' + a.hands + ' 局' + (a.n > 0 ? '输给街坊 ' + a.n : '赢了街坊 ' + (-a.n)) + ' 筐' + D.itemName(RULE.item) + '（按行情）');
    st.npcAcc = { n: 0, gold: 0, hands: 0 };
    return true;
  }
  // 金库扣掉还没并账的，够不够让 NPC 陪打
  // 一局里 NPC 最多可能输多少筐：斗地主真人当地主、3 分、翻到 4 倍，两家 NPC 各付 12 倍底注；
  // 炸金花每家 NPC 理论上最多跟 8 轮、每轮 4 倍底注（32 倍），实际很少过一半，按 16 倍算
  function npcWorst(game, stake, nNpc) { return game === 'ddz' ? 24 * stake : 16 * stake * nNpc; }
  // 金库扣掉还没并账的、留够 npcFloor 以后，还够不够赔这一桌最坏的一局
  function npcRoom() { const a = store().npcAcc || {}; return D.treasury() - Math.max(0, a.gold || 0) - RULE.npcFloor; }
  function npcOk(game, stake, nNpc) {
    if (!RULE.npcGuard) return true;   // 金库可以为负：NPC 输了照样从金库付，不再因为金库紧张停打
    let pr = 0; try { pr = D.price(RULE.item) || 0; } catch (e) {}
    return npcRoom() >= (game ? npcWorst(game, stake, nNpc) * pr : 0);
  }
  // 现在金库最多撑得住多大底注的 NPC 桌
  function npcMaxStake(game, nNpc) {
    let pr = 0; try { pr = D.price(RULE.item) || 0; } catch (e) {}
    const room = npcRoom(); if (room <= 0) return 0;
    return pr > 0 ? Math.floor(room / (npcWorst(game, 1, nNpc) * pr)) : Infinity;
  }

  /* ---------------- 开局 ---------------- */
  function startHand(t, now, redeal) {
    // 有 NPC 的桌底注不能太大（NPC 的萝卜是凭空来的）：已经开着的桌也降下来
    const human = t.seats.filter((s) => !s.npc);
    const fee = feeOf(t.stake);
    if (!redeal) human.forEach((s) => { const u = userOf(s.uid); if (u && (u.gold || 0) >= fee) { u.gold -= fee; D.book(u, 'out', 'other', fee, '茶馆茶位费'); D.ledger('fee', fee, '茶馆茶位费'); } });
    t.hn = 0; t.hd = t.seats.map(() => 0);
    t.hand = (t.hand || 0) + 1; t.log = []; t.result = null; t.seats.forEach((s) => { s.auto = false; });
    if (t.game === 'ddz') {
      const d = deck(54);
      t.hands = [0, 1, 2].map((i) => d.slice(i * 17, i * 17 + 17).sort(byRank));
      ddzTilt(t);
      t.bottom = d.slice(51).sort(byRank);
      t.phase = 'bid'; t.bid = 0; t.bidder = -1; t.bids = 0; t.turn = Math.floor(Math.random() * 3); t.lord = -1;
      t.last = null; t.lastBy = -1; t.passes = 0; t.mult = 1; t.played = [0, 0, 0]; t.gone = [];
    } else {
      const n = t.seats.length, d = deck(52);
      t.hands = t.seats.map((_, i) => zjhSort(d.slice(i * 3, i * 3 + 3)));
      zjhTilt(t);
      t.phase = 'bet'; t.sc = []; t.sr = []; t.pot = 0; t.npcPot = 0; t.put = t.seats.map(() => 0); t.cur = t.stake; t.seen = t.seats.map(() => false); t.out = t.seats.map(() => false); t.acted = 0;
      t.seats.forEach((s, i) => { zjhBet(t, i, t.stake); });
      t.turn = (t.dealer = ((t.dealer == null ? -1 : t.dealer) + 1) % n, (t.dealer + 1) % n);
    }
    t.state = 'play'; t.turnAt = now; t.deadline = now + (t.phase === 'bid' ? RULE.bidMs : RULE.turnMs);
  }
  // 今天对 NPC 净赢了多少 + 底注大小 → NPC 拿好牌的概率（见 RULE.tilt*）
  function tiltOdds(u, game, stake) {
    const dd = u && u.cardDay && u.cardDay.d === D.dateKey(Date.now()) ? u.cardDay : null;
    const net = dd ? (dd.npcNet != null ? dd.npcNet : (dd.net || 0)) : 0;   // 改规则前没记净赢的，先拿今天总输赢顶上
    const tb = RULE.tiltBase || {}, b = stake > RULE.tiltStake ? ((typeof tb === 'number' ? tb : tb[game]) || 0) : 0;
    const extra = net > RULE.tiltFrom ? 0.1 * (net - RULE.tiltFrom) / RULE.tiltPer : 0;
    const tm = RULE.tiltMax, mx = typeof tm === 'number' ? tm : (tm[game] || 0.5);
    return Math.min(mx, b + extra);
  }
  // 赢多了的「回收费」：只看当天对 NPC 的净赢。超过 rigFrom 筐后，越赢越可能被换走好牌；
  // 净赢掉回 rigFrom 以内就归零，恢复公平。和 tiltOdds 取大的那个生效。
  function rigOdds(u) {
    const dd = u && u.cardDay && u.cardDay.d === D.dateKey(Date.now()) ? u.cardDay : null;
    const net = dd ? (dd.npcNet != null ? dd.npcNet : (dd.net || 0)) : 0;
    if (!(net > RULE.rigFrom)) return 0;
    const over = Math.min(1, (net - RULE.rigFrom) / RULE.rigSpan);
    return Math.min(RULE.rigMax, RULE.rigBase + RULE.rigGain * over);
  }
  // 斗地主：最好的一手在真人手里，就按概率和一个 NPC 换（底牌不动；叫地主照常按手里的牌叫）
  function ddzTilt(t) {
    const npcs = [0, 1, 2].filter((i) => t.seats[i] && t.seats[i].npc);
    if (!npcs.length) return;
    const pw = t.hands.map(ddzPower);
    let best = 0; for (let i = 1; i < 3; i++) if (pw[i] > pw[best]) best = i;
    const s0 = t.seats[best]; if (s0.npc) return;
    const u = userOf(s0.uid), p = Math.max(tiltOdds(u, 'ddz', t.stake), rigOdds(u));
    if (p > 0 && Math.random() < p) {
      const j = npcs.sort((a, b) => pw[b] - pw[a])[0], tmp = t.hands[best];
      t.hands[best] = t.hands[j]; t.hands[j] = tmp;
    }
  }
  // 炸金花对 NPC 的「手气」：概率见 tiltOdds。只换牌、不动钱：赢了照付
  function zjhTilt(t) {
    const npcs = t.seats.map((x, i) => (x.npc ? i : -1)).filter((i) => i >= 0);
    if (!npcs.length) return;
    let best = 0;
    for (let i = 1; i < t.hands.length; i++) if (zjhCmp(t.hands[i], t.hands[best]) > 0) best = i;
    const s0 = t.seats[best];
    if (s0.npc) return;
    const u = userOf(s0.uid); if (!u) return;
    const p = Math.max(tiltOdds(u, 'zjh', t.stake), rigOdds(u));
    if (p > 0 && Math.random() < p) {
      const j = npcs[Math.floor(Math.random() * npcs.length)], tmp = t.hands[best];
      t.hands[best] = t.hands[j]; t.hands[j] = tmp;
    }
  }
  const say = (t, text) => { t.log.push({ at: Date.now(), text: text }); if (t.log.length > 30) t.log.shift(); };
  const nameAt = (t, i) => t.seats[i].name;
  function nextTurn(t, now) { t.turnAt = now; t.deadline = now + (t.phase === 'bid' ? RULE.bidMs : RULE.turnMs); }

  /* ---------------- 斗地主动作 ---------------- */
  function ddzBid(t, i, v, now) {
    v = Math.max(0, Math.min(3, Math.floor(v)));
    if (v && v <= t.bid) v = 0;
    say(t, nameAt(t, i) + (v ? ' 叫 ' + v + ' 分' : ' 不叫'));
    if (v) { t.bid = v; t.bidder = i; }
    t.bids++;
    if (v === 3 || t.bids >= 3) {
      if (t.bidder < 0) {   // 都不叫：重发
        t.redeals = (t.redeals || 0) + 1;
        if (t.redeals >= 2) { t.bid = 1; t.bidder = t.turn; } else { say(t, '都不叫，重新发牌'); const keep = t.redeals; t.hand--; startHand(t, now, true); t.redeals = keep; return; }
      }
      t.redeals = 0; t.lord = t.bidder; t.hands[t.lord] = t.hands[t.lord].concat(t.bottom).sort(byRank);
      t.phase = 'play'; t.turn = t.lord; t.last = null; t.lastBy = -1; t.passes = 0;
      say(t, nameAt(t, t.lord) + ' 当地主（' + t.bid + ' 分）');
    } else t.turn = (t.turn + 1) % 3;
    nextTurn(t, now);
  }
  function ddzPlay(t, i, cs, now) {
    if (!cs || !cs.length) {   // 不要
      if (!t.last || t.lastBy === i) return '该你出牌，不能不要';
      say(t, nameAt(t, i) + ' 不要');
      t.passes++;
      if (t.passes >= 2) { t.last = null; t.passes = 0; }
      t.turn = (t.turn + 1) % 3; nextTurn(t, now); return null;
    }
    const hand = t.hands[i];
    if (!cs.every((c) => hand.indexOf(c) > -1) || new Set(cs).size !== cs.length) return '手里没有这些牌';
    const ty = ddzType(cs);
    if (!ty) return '这样出不成牌型';
    const lead = !t.last || t.lastBy === i;
    if (!lead && !ddzBeats(ty, t.last)) return '压不过上家';
    t.hands[i] = hand.filter((c) => cs.indexOf(c) < 0);
    t.gone = (t.gone || []).concat(cs);   // 出过的牌（NPC 记牌用）
    t.last = ty; t.lastCards = cs.slice().sort(byRank); t.lastBy = i; t.passes = 0; t.played[i]++;
    if (ty.t === 'bomb' || ty.t === 'rocket') t.mult = Math.min(RULE.ddz.multCap, t.mult * 2);
    say(t, nameAt(t, i) + ' 出 ' + cardsText(cs));
    if (!t.hands[i].length) return ddzEnd(t, i, now);
    t.turn = (t.turn + 1) % 3; nextTurn(t, now); return null;
  }
  function ddzEnd(t, winner, now) {
    const lordWin = winner === t.lord, farmers = [0, 1, 2].filter((k) => k !== t.lord);
    // 春天：地主一路走完农民没出过牌，或者农民赢、地主只出了一手
    let mult = t.mult;
    if ((lordWin && farmers.every((k) => !t.played[k])) || (!lordWin && t.played[t.lord] <= 1)) mult = Math.min(RULE.ddz.multCap, mult * 2);
    const unit = t.stake * t.bid * mult, rows = [];
    if (lordWin) {
      let got = 0, npcGot = 0;
      farmers.forEach((f) => { const g = payOut(t, f, unit); got += g; if (t.seats[f].npc) npcGot += g; rows.push({ i: f, d: -g }); });
      payIn(t, t.lord, got, npcGot); rows.push({ i: t.lord, d: got });
    } else {
      const g = payOut(t, t.lord, unit * 2), each = Math.floor(g / 2), npcLord = t.seats[t.lord].npc;
      rows.push({ i: t.lord, d: -g });
      farmers.forEach((f, k) => { const v = k === 0 ? g - each : each; payIn(t, f, v, npcLord ? v : 0); rows.push({ i: f, d: v }); });
    }
    say(t, (lordWin ? '地主 ' + nameAt(t, t.lord) : '农民') + ' 赢了，' + t.bid + ' 分 ×' + mult);
    finish(t, rows, now, { lord: t.lord, lordWin: lordWin, mult: mult, bid: t.bid });
    return null;
  }

  /* ---------------- 炸金花动作 ---------------- */
  const zjhActive = (t) => t.seats.map((_, i) => i).filter((i) => !t.out[i]);
  function zjhNext(t, now) {
    const act = zjhActive(t);
    if (act.length <= 1) return zjhEnd(t, act[0], now);
    if (t.acted >= RULE.zjh.rounds * t.seats.length) {   // 轮数到了：剩下的人一起开牌
      // 按出手顺序依次开牌，后开的跟当前最大的比，一样大后开的输（同「主动比牌者负」）
      const n = t.seats.length, order = act.slice().sort((a, b) => ((a - t.turn - 1 + n) % n) - ((b - t.turn - 1 + n) % n));
      let best = order[0];
      order.slice(1).forEach((k) => { if (zjhCmp(t.hands[k], t.hands[best]) > 0) best = k; });
      say(t, '轮数到了，一起开牌');
      return zjhEnd(t, best, now, true);
    }
    let k = t.turn;
    do { k = (k + 1) % t.seats.length; } while (t.out[k]);
    t.turn = k; nextTurn(t, now); return null;
  }
  function zjhBet(t, i, amt) { const g = payOut(t, i, amt); t.pot += g; if (t.put) t.put[i] += g; if (t.seats[i].npc) t.npcPot += g; return g >= amt; }
  // 孤注一掷：萝卜不够跟/比，就把剩下的全押上，马上和还在的每一家比牌；全都比赢就赢下整个底池，有一家没比过就出局
  // （以前是钱扣走了还直接判弃牌，等于白交）
  function zjhAllIn(t, i, now) {
    const others = zjhActive(t).filter((k) => k !== i);
    t.shown = t.shown || {}; t.shown[i] = t.shown[i] || [];
    let lostTo = -1;
    others.forEach((k) => { t.shown[i].push(k); t.shown[k] = t.shown[k] || []; t.shown[k].push(i); if (lostTo < 0 && zjhCmp(t.hands[i], t.hands[k]) <= 0) lostTo = k; });
    if (lostTo < 0) {
      others.forEach((k) => { t.out[k] = true; });
      say(t, nameAt(t, i) + ' 萝卜不够，孤注一掷，和大家比牌：全比赢了');
    } else {
      t.out[i] = true;
      say(t, nameAt(t, i) + ' 萝卜不够，孤注一掷，比牌输给了 ' + nameAt(t, lostTo));
    }
    return zjhNext(t, now);
  }
  function zjhAct(t, i, b, now) {
    const op = b.op, mul = t.seen[i] ? 2 : 1;
    if (op === 'look') { if (t.seen[i]) return '已经看过了'; t.seen[i] = true; say(t, nameAt(t, i) + ' 看了牌'); return null; }
    t.acted++;
    if (op === 'fold') { t.out[i] = true; say(t, nameAt(t, i) + ' 弃牌'); return zjhNext(t, now); }
    if (op === 'call' || op === 'raise') {
      if (op === 'raise') t.cur = Math.min(t.stake * RULE.zjh.capMul, t.cur * 2);
      if (t.seen[i]) { t.sc = t.sc || []; t.sr = t.sr || []; if (op === 'raise') t.sr[i] = (t.sr[i] || 0) + 1; else t.sc[i] = (t.sc[i] || 0) + 1; }
      const need = t.cur * mul;
      if (!zjhBet(t, i, need)) return zjhAllIn(t, i, now);
      say(t, nameAt(t, i) + (op === 'raise' ? ' 加到 ' : ' 跟 ') + need);
      return zjhNext(t, now);
    }
    if (op === 'compare') {
      const j = Math.floor(Number(b.with));
      if (!(j >= 0 && j < t.seats.length) || j === i || t.out[j]) return '选一个还在的人比';
      const need = t.cur * mul * 2;
      if (!zjhBet(t, i, need)) return zjhAllIn(t, i, now);
      const d = zjhCmp(t.hands[i], t.hands[j]), win = d > 0;
      t.out[win ? j : i] = true;
      t.shown = t.shown || {}; t.shown[i] = t.shown[i] || []; t.shown[i].push(j); t.shown[j] = t.shown[j] || []; t.shown[j].push(i);
      // 一样大：主动比牌的人输（炸金花通行规矩），写明白免得以为判错
      say(t, nameAt(t, i) + ' 和 ' + nameAt(t, j) + ' 比牌，' + (d === 0 ? '一样大，' + nameAt(t, i) + ' 先开口算输' : nameAt(t, win ? i : j) + ' 大'));
      return zjhNext(t, now);
    }
    t.acted--; return '不认识的操作';
  }
  function zjhEnd(t, w, now, showAll) {
    // 输赢按净额显示：输家是自己下进去的，赢家是底池减自己下的
    const humanPut = t.pot - t.npcPot, put = t.put || [], rows = t.seats.map((s, i) => ({ i: i, d: -(put[i] || 0) }));
    payIn(t, w, t.pot, t.npcPot);
    rows[w].d = t.pot - (put[w] || 0);
    say(t, nameAt(t, w) + ' 赢了 ' + t.pot + ' ' + D.itemName(t.item));
    finish(t, rows, now, { winner: w, showAll: !!showAll, humanPut: humanPut });
    return null;
  }

  function finish(t, rows, now, extra) {
    t.state = 'done'; t.phase = 'done'; t.doneAt = now; t.result = Object.assign({ rows: rows }, extra);
    npcSettle(t);
    if (D.act) t.seats.forEach((s) => { if (!s.npc) { const u = userOf(s.uid); if (u) D.act(u, 'cards'); } });
    t.reveal = t.hands.map((h) => h.slice());
    D.save();
  }

  /* ---------------- 推进：NPC、超时托管、下一局、清理 ---------------- */
  function aiMove(t, i, now) {
    if (t.game === 'ddz') {
      if (t.phase === 'bid') { const bv = ddzBidSmart(t.hands[i]); return ddzBid(t, i, bv > t.bid ? bv : 0, now); }
      const lead = !t.last || t.lastBy === i;
      const mate = !lead && t.lord !== i && t.lastBy !== t.lord;
      // 对手是谁：我是地主就是两个农民，我是农民就是地主
      const enemies = t.seats.map((_, k) => k).filter((k) => k !== i && (i === t.lord || k === t.lord));
      const enemyMin = Math.min.apply(null, enemies.map((k) => t.hands[k].length));
      const seen = new Set((t.gone || []).concat(t.hands[i])), rest = {};
      for (let c = 0; c < 54; c++) if (!seen.has(c)) { const r = rankOf(c); rest[r] = (rest[r] || 0) + 1; }
      const cs = ddzSmart(t.hands[i], { last: lead ? null : t.last, mate: mate, enemyMin: enemyMin, lord: i === t.lord, rest: rest });
      const err = ddzPlay(t, i, cs || [], now);
      if (err) ddzPlay(t, i, [t.hands[i][0]], now);   // 兜底：出头时规则不让过，就出最小一张
      return;
    }
    // 炸金花 NPC：按「赢的概率 × 底池」算该加、该比、该跟还是该弃（防得住一直闷着加注、一直跟这类打法）
    const act = zjhActive(t), others = act.filter((k) => k !== i), n = act.length, cap = t.stake * RULE.zjh.capMul;
    const late = t.acted > t.seats.length * (RULE.zjh.rounds - 2), r = Math.random();
    // 不看牌「闷着跟」（跟注只要一半）：前一两圈偶尔闷；别人都闷着打时也闷着陪（不然看了牌每轮多付一倍，会被耗走）
    if (!t.seen[i]) {
      const allBlind = others.every((k) => !t.seen[k]);
      // 别人都闷着：只在第一圈有三成会看牌（看了牌好就比、差就弃，只亏底注）；底池大了再看牌每轮要多付一倍，就一直闷着陪到开牌
      const look = allBlind ? (t.acted < t.seats.length && r >= 0.7) : !(t.acted < t.seats.length * 2 && r < 0.3);
      if (!look) return zjhAct(t, i, { op: r < 0.1 && t.cur < cap ? 'raise' : 'call' }, now);
    }
    if (!t.seen[i]) { t.seen[i] = true; say(t, nameAt(t, i) + ' 看了牌'); }
    const p = zjhPct(t.hands[i]);
    // 对每一家赢的概率：没看牌的是一副随机牌，就是 p；看了牌还一直跟、加的，牌多半不差，往下打折
    const q = (k) => (t.seen[k] ? Math.pow(p, 1 + Math.min(3, 0.25 * ((t.sc || [])[k] || 0) + 0.6 * ((t.sr || [])[k] || 0))) : p);
    const win = others.reduce((a, k) => a * q(k), 1);
    const callCost = t.cur * 2, cmpCost = t.cur * 4, pot = t.pot;
    const bluff = Math.random() < 0.08;
    if (n === 2) {
      const j = others[0], qj = q(j), cmpEV = qj * (pot + cmpCost) - cmpCost;
      if (qj >= 0.8) return zjhAct(t, i, { op: t.cur < cap && r < 0.75 ? 'raise' : 'compare', with: j }, now);
      if (cmpEV > 0 && (qj >= 0.55 || late || t.cur >= cap)) return zjhAct(t, i, { op: 'compare', with: j }, now);
      if (!late && (qj >= 0.35 && callCost <= pot * 0.6 || bluff)) return zjhAct(t, i, { op: 'call' }, now);
      if (cmpEV > 0) return zjhAct(t, i, { op: 'compare', with: j }, now);
      return zjhAct(t, i, { op: 'fold' }, now);
    }
    // 人多：要赢过所有人才行
    if (win >= 0.5 && t.cur < cap && r < 0.8) return zjhAct(t, i, { op: 'raise' }, now);
    // 牌不错，先找一家没看牌的（随机牌）比掉，减少人
    const blind = others.filter((k) => !t.seen[k]);
    if (p >= 0.62 && blind.length && (late || r < 0.5)) return zjhAct(t, i, { op: 'compare', with: blind[Math.floor(r * 2 * blind.length) % blind.length] }, now);
    if (late && p >= 0.7) { const k = others.slice().sort((a, b) => q(b) - q(a))[0]; return zjhAct(t, i, { op: 'compare', with: k }, now); }
    if (win >= 0.15 || (p >= 0.45 && callCost <= pot * 0.2) || bluff) return zjhAct(t, i, { op: 'call' }, now);
    return zjhAct(t, i, { op: 'fold' }, now);
  }
  function step(t, now) {
    let moved = false;
    for (let guard = 0; guard < 60; guard++) {
      if (t.state === 'done') {
        const humans = t.seats.filter((s) => !s.npc && s.ready !== false);
        if (now - t.doneAt >= RULE.showMs && t.seats.some((s) => s.npc) && !npcOk(t.game, t.stake, t.seats.filter((s) => s.npc).length)) {
          t.seats = t.seats.filter((s) => !s.npc); t.state = 'wait'; t.phase = null; t.touched = now; say(t, '金库紧张，NPC 先散了'); moved = true; break;
        }
        if (now - t.doneAt >= RULE.showMs && humans.length && t.seats.every((s) => s.npc || okSeat(t, s))) { startHand(t, now); moved = true; continue; }
        break;
      }
      if (t.state !== 'play') break;
      const s = t.seats[t.turn];
      if (s.npc && now - t.turnAt >= RULE.npcMs) { aiMove(t, t.turn, now); moved = true; continue; }
      if (!s.npc && (now >= t.deadline || s.auto)) { if (!s.auto) say(t, s.name + ' 超时，系统托管'); s.auto = true; aiMove(t, t.turn, now); moved = true; continue; }
      break;
    }
    return moved;
  }
  function okSeat(t, s) { const u = userOf(s.uid); return u && have(u, t.item) >= t.stake * RULE.seatMul && (u.gold || 0) >= feeOf(t.stake); }
  function tick(now) {
    const st = store(); let ch = false;
    if (npcFlush(now)) ch = true;
    st.tables = st.tables.filter((t) => {
      if (step(t, now)) ch = true;
      const humans = t.seats.filter((s) => !s.npc);
      if (!humans.length || (t.state !== 'play' && now - (t.touched || t.at) > RULE.idleMs)) { ch = true; return false; }
      return true;
    });
    return ch;
  }

  /* ---------------- 给前端看的 ---------------- */
  function cardsText(cs) { return cs.slice().sort(byRank).map((c) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王' })[rankOf(c)] || String(rankOf(c))).join(' '); }
  function view(t, me) {
    const mine = t.seats.findIndex((s) => s.uid === me.id), done = t.state === 'done';
    const v = { id: t.id, game: t.game, item: t.item, itemName: D.itemName(t.item), stake: t.stake, state: t.state, phase: t.phase, hand: t.hand || 0, host: t.host === me.id,
      seats: t.seats.map((s, i) => ({ name: s.name, npc: !!s.npc, me: i === mine, auto: !!s.auto, n: t.hands ? (t.hands[i] || []).length : 0, have: s.npc ? null : have(userOf(s.uid), t.item) })),
      me: mine, turn: t.turn, deadline: t.deadline, now: Date.now(), log: (t.log || []).slice(-8).map((l) => l.text), result: t.result || null, rule: { fee: feeOf(t.stake), seatMul: RULE.seatMul } };
    if (t.state !== 'wait') {
      v.mine = mine >= 0 && (t.game === 'ddz' || t.seen[mine] || done) ? t.hands[mine] : null;
      if (done) v.reveal = t.reveal;
      if (t.game === 'ddz') Object.assign(v, { bid: t.bid, lord: t.lord, bottom: t.lord >= 0 ? t.bottom : null, last: t.last ? { cards: t.lastCards, by: t.lastBy, t: t.last.t } : null, mult: t.mult, lead: !t.last || t.lastBy === t.turn });
      else Object.assign(v, { pot: t.pot, cur: t.cur, seen: t.seen, out: t.out, cap: t.stake * RULE.zjh.capMul,
        shown: mine >= 0 && t.shown && t.shown[mine] ? Object.fromEntries(t.shown[mine].map((j) => [j, t.hands[j]])) : null,
        kind: mine >= 0 && (t.seen[mine] || done) ? zjhLabel(t.hands[mine]) : null });
    }
    if (done && t.game === 'zjh') v.kinds = t.reveal.map((h) => zjhLabel(h));
    return v;
  }
  function lobby(me) {
    return store().tables.map((t) => ({ id: t.id, game: t.game, item: t.item, itemName: D.itemName(t.item), stake: t.stake, state: t.state, seats: t.seats.length, max: t.max, host: (userOf(t.host) || {}).name || '', in: t.seats.some((s) => s.uid === me.id) }));
  }

  /* ---------------- 接口 ---------------- */
  function route(req, res, p, method, me) {
    const json = D.json, now = Date.now(), st = store();
    const bad = (m, c) => json(res, c || 400, { error: m });
    st.tables.forEach((t) => step(t, now));
    if (p === '/api/cards' && method === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams.get('id');
      if (q) { const t = st.tables.find((x) => x.id === q); if (!t) return bad('这桌散了', 404); t.touched = now; return json(res, 200, { ok: true, table: view(t, me) }); }
      const mineT = st.tables.find((t) => t.seats.some((s) => s.uid === me.id));
      return json(res, 200, { ok: true, tables: lobby(me), at: mineT ? mineT.id : null, rule: RULE, day: today(me), bag: me.bag || {}, rank: rankOf2(me) });
    }
    if (p !== '/api/cards' || method !== 'POST') return bad('not found', 404);
    return D.withBody(req, res, (b) => {
      const op = String(b.op || ''), t = b.id ? st.tables.find((x) => x.id === String(b.id)) : null;
      const seat = t ? t.seats.findIndex((s) => s.uid === me.id) : -1;
      const done = (msg) => { if (t) t.touched = now; D.save(); json(res, 200, { ok: true, msg: msg || '', table: t ? view(t, me) : null }); };
      if (op === 'create') {
        if (st.tables.some((x) => x.seats.some((s) => s.uid === me.id))) return bad('你已经在一张桌上了');
        // 只用白萝卜当筹码，大家都看得懂；底注不设上限，但入座要有 6 倍底注（输了付得起）
        const game = b.game === 'zjh' ? 'zjh' : 'ddz', item = RULE.item, stake = Math.floor(Number(b.stake) || 0);
        if (!(stake >= 1)) return bad('底注至少 1 筐');
        if (have(me, item) < stake * RULE.seatMul) return bad('入座要有 ' + stake * RULE.seatMul + ' ' + D.itemName(item));
        if ((me.gold || 0) < feeOf(stake)) return bad('茶位费 ' + feeOf(stake) + ' 金币/局，金币不够');
        // 炸金花可以选几个人（2~5），斗地主固定 3 人
        const seatsN = game === 'ddz' ? 3 : Math.max(RULE.zjh.min, Math.min(RULE.zjh.max, Math.floor(Number(b.n) || 3)));
        const nt = { id: rid('c'), game: game, item: item, stake: stake, host: me.id, at: now, touched: now, state: 'wait', max: seatsN, seats: [{ uid: me.id, name: me.name }] };
        st.tables.push(nt);
        D.save(); return json(res, 200, { ok: true, msg: '开好桌了，等人入座', table: view(nt, me) });
      }
      if (!t) return bad('这桌散了', 404);
      if (op === 'join') {
        if (seat >= 0) return done();
        if (st.tables.some((x) => x !== t && x.seats.some((s) => s.uid === me.id))) return bad('你已经在别的桌上了');
        if (t.state !== 'wait') return bad('这桌已经开打了，等这局完');
        if (t.seats.length >= t.max) return bad('满座了');
        if (have(me, t.item) < t.stake * RULE.seatMul) return bad('入座要有 ' + t.stake * RULE.seatMul + ' ' + D.itemName(t.item));
        if ((me.gold || 0) < feeOf(t.stake)) return bad('茶位费 ' + feeOf(t.stake) + ' 金币/局，金币不够');
        t.seats.push({ uid: me.id, name: me.name });
        if (t.seats.length >= t.max) { startHand(t, now); step(t, now); return done('坐满了，开局'); }   // 坐满自动开
        return done('入座了');
      }
      if (seat < 0) return bad('你不在这桌');
      if (op === 'leave') {
        if (t.state === 'play') return bad('这局打完才能走（托管也行）');
        t.seats.splice(seat, 1);
        if (!t.seats.some((s) => !s.npc)) st.tables.splice(st.tables.indexOf(t), 1);
        else { if (t.host === me.id) t.host = t.seats.find((s) => !s.npc).uid; t.state = 'wait'; }
        D.save(); return json(res, 200, { ok: true, msg: '离桌了', table: null });
      }
      if (op === 'fill') {   // 缺人补 NPC，马上开
        if (t.host !== me.id) return bad('桌主才能补人');
        if (t.state === 'play') return bad('正在打');
        const want = t.game === 'ddz' ? 3 : Math.max(RULE.zjh.min, t.max || 3);   // 炸金花补到开桌时选的人数
        const nNpc = Math.max(0, want - t.seats.length) + t.seats.filter((s) => s.npc).length;
        if (!npcOk(t.game, t.stake, nNpc)) {
          const mx = npcMaxStake(t.game, nNpc);
          return bad(mx >= 1 ? '金库紧张，NPC 陪不了这么大的底注（现在最多 ' + mx + ' 筐）' : '金库紧张，NPC 暂时不陪打了，等街坊真人入座');
        }
        const used = new Set(t.seats.map((s) => s.name));
        while (t.seats.length < want) { const free = NPC_NAMES.filter((x) => !used.has(x)), nm = free[Math.floor(Math.random() * free.length)] || ('伙计' + t.seats.length); used.add(nm); t.seats.push({ npc: true, name: nm }); }
        startHand(t, now); step(t, now);
        return done('开局');
      }
      if (op === 'start') {
        if (t.game !== 'zjh') return bad('斗地主坐满三人自动开');
        if (t.host !== me.id) return bad('桌主才能开局');
        if (t.state === 'play') return done('已经开局了');   // 坐满时已经自动开了，不能再开一次（会重复扣底注）
        if (t.seats.length < RULE.zjh.min) return bad('至少两个人');
        startHand(t, now); step(t, now); return done('开局');
      }
      if (op === 'auto') { t.seats[seat].auto = !t.seats[seat].auto; step(t, now); return done(t.seats[seat].auto ? '托管了' : '取消托管'); }
      if (t.state !== 'play') return bad('还没开局');
      if (t.turn !== seat && op !== 'look') return bad('还没轮到你');
      t.seats[seat].auto = false;
      let err = null;
      if (t.game === 'ddz') {
        if (op === 'bid') { if (t.phase !== 'bid') return bad('已经叫完了'); ddzBid(t, seat, Number(b.v) || 0, now); }
        else if (op === 'play' || op === 'pass') { if (t.phase !== 'play') return bad('还在叫分'); err = ddzPlay(t, seat, op === 'pass' ? [] : (Array.isArray(b.cards) ? b.cards.map(Number) : []), now); }
        else return bad('不认识的操作');
      } else {
        if (t.out[seat]) return bad('你已经出局了');
        err = zjhAct(t, seat, b, now);
      }
      if (err) return bad(err);
      step(t, now);
      return done();
    });
  }
  function onDelete(uid) { const st = store(); st.tables = st.tables.filter((t) => { t.seats = t.seats.filter((s) => s.uid !== uid); return t.seats.some((s) => !s.npc); }); }
  return { route, tick, onDelete, RULE, npcFlush, _t: { tiltOdds, rigOdds, npcMaxStake, ddzType, ddzBeats, ddzMoves, ddzAI, ddzSmart, ddzTurns, ddzBidSmart, ddzPower, zjhPct, zjhCmp, zjhClass, zjhLabel, zjhSort, rankOf, step, startHand } };
};
