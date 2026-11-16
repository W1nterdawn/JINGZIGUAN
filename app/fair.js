/* 集市事件：隔一两天镇上办一场（逢集、花会、美食节、丰收集、渔获节），北京时间 9 点到 21 点。
 * - 摆摊：从仓库拿货、自己定价摆出来（每人一个摊，最多 4 样）；收市没卖完的退回仓库
 * - 逛摊：街坊的摊上直接买；成交抽 5% 摊位费进金库（防两个人来回倒腾刷榜）
 * - 游客：每 5 分钟有游客来逛，按价买摊上的货（主题货出价到行情 1.3 倍，别的 1.1 倍；逢集什么都 1.15 倍）。
 *   游客的钱是外面来的，每场有总预算（摊越多预算越多，有上限）
 * - 排行：摊主榜（卖了多少钱）、逛摊榜（在街坊摊上买了多少钱）；收市按榜从金库发奖、发福签券
 * 存在 db.fair：{ cur: 当前这一场, last: 上一场的结果 }
 */
const RULE = {
  open: 9, close: 21, chance: 0.45, lines: 4, tax: 0.05, maxMark: 2,
  slot: 5 * 60000, npcPerSlot: 4, npcSpend: 400,                  // 游客：每 5 分钟最多买 4 单，每单 400 金币上下
  budget: { base: 8000, perStall: 4000, max: 80000 },              // 游客全天的钱，按开市时间均匀放出（到几点只能花到几点的份），不会一开市就被抢光
  pairCap: 3000,                                                   // 榜上：同一对买家、摊主之间最多算 3000，防两人互买刷榜
  prize: { seller: [{ gold: 2500, tk: 2 }, { gold: 1500, tk: 1 }, { gold: 800, tk: 1 }], buyer: [{ gold: 6000, tk: 3 }, { gold: 4000, tk: 2 }, { gold: 2500, tk: 1 }], minSell: 100, minBuy: 50, join: 600 }   // join：上榜以外、卖出或买过的人都有参与奖（再乘活跃倍数）
};
const TYPES = {
  fair: { name: '逢集', text: '四里八乡的人都来赶集，摆什么都有人看', items: null, mark: 1.15 },
  flower: { name: '月季花会', text: '丹江边办花会，游客专找菊花、草莓', items: ['chrys', 'berry'], mark: 1.3 },
  food: { name: '美食节', text: '镇上办美食节，腌菜、酱、腊味、鲜肉鲜鱼最好卖', items: ['pickle', 'ketchup', 'jam', 'juice', 'lafish', 'lapork', 'egg', 'pork', 'fish'], mark: 1.3 },
  harvest: { name: '丰收集', text: '秋收办丰收集，新鲜蔬果最抢手', items: ['radish', 'tomato', 'corn', 'melon', 'berry'], mark: 1.3 },
  fishday: { name: '渔获节', text: '丹江开渔，鲜鱼腊鱼最好卖', items: ['fish', 'lafish'], mark: 1.3 }
};
const TYPE_IDS = Object.keys(TYPES);

module.exports = function (D) {
  // D: getDb, save, json, withBody, dateKey, price(k), itemName(k), bu(k), items(), ledger, book, treasury(), addTickets(u, n), townNote(t), worldPayload(me)
  const DAY = 864e5;
  const dayNo = (t) => Math.floor((t + 8 * 3600000) / DAY);
  const at = (n, h) => n * DAY - 8 * 3600000 + h * 3600000;          // 第 n 天北京时间 h 点
  const db = () => D.getDb();
  function rnd(seed) { let s = (seed * 2654435761) % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; }
  // 哪天办：按日期定（大家看到的一样）；连着两天没办，第三天一定办
  const base = (n) => rnd(n * 7 + 3)() < RULE.chance;
  // 本机调试：FAIR_FORCE=flower 天天办这一种（Cloudflare 上不认）
  const FORCE = typeof process !== 'undefined' && process.env && !process.env.CF_DEPLOY && TYPES[process.env.FAIR_FORCE] ? process.env.FAIR_FORCE : '';
  const isDay = (n) => !!FORCE || base(n) || (!base(n - 1) && !base(n - 2));
  const typeOf = (n) => FORCE || TYPE_IDS[Math.floor(rnd(n * 13 + 5)() * TYPE_IDS.length)];
  function nextDay(n) { for (let i = 0; i < 4; i++) if (isDay(n + i)) return n + i; return n + 3; }

  function store() {
    const d = db();
    if (!d.fair || typeof d.fair !== 'object') d.fair = { cur: null, last: null };
    return d.fair;
  }
  // 当前这一场：今天办就建好（还没开市也建，好预告）；过了收市就结算
  function cur(now) {
    const f = store(), n = dayNo(now);
    if (f.cur && f.cur.day !== n && !f.cur.settled) settle(f.cur, now);
    if (f.cur && f.cur.day !== n) f.cur = null;
    if (!f.cur && isDay(n)) {
      const k = typeOf(n);
      f.cur = { id: 'F' + n, day: n, type: k, start: at(n, RULE.open), end: at(n, RULE.close), stalls: {}, sales: {}, buys: {}, npcSpent: 0, npcAt: at(n, RULE.open), deals: 0, settled: false, announced: false };
    }
    const c = f.cur;
    if (c && !c.announced && now >= c.start && now < c.end) {
      c.announced = true;
      if (D.townNote) D.townNote('【' + TYPES[c.type].name + '】今天 ' + RULE.open + ' 点到 ' + RULE.close + ' 点在集市办，' + TYPES[c.type].text + '。去集市摆个摊吧');
    }
    if (c && !c.settled && now >= c.end) settle(c, now);
    return c;
  }
  const live = (c, now) => c && !c.settled && now >= c.start && now < c.end;
  function budget(c) {
    const n = Object.keys(c.stalls).filter((id) => (c.stalls[id] || []).length).length;
    c.peak = Math.max(c.peak || 0, n);   // 摊卖空了也按今天最多时的摊数算
    return Math.min(RULE.budget.max, RULE.budget.base + RULE.budget.perStall * c.peak);
  }
  // 到这个时刻游客最多能花多少：全天预算按开市时间均匀放出
  function paced(c, t) { return budget(c) * Math.max(0, Math.min(1, (t - c.start) / Math.max(1, c.end - c.start))); }
  function npcCap(c, k) { const t = TYPES[c.type]; return t.items ? (t.items.indexOf(k) >= 0 ? t.mark : 1.1) : t.mark; }
  const userOf = (id) => db().users.find((u) => u.id === id);

  // 游客逛摊：从上次到现在每 5 分钟补一轮
  function npcRun(c, now) {
    if (!c || c.settled) return false;
    const until = Math.min(now, c.end);
    let ch = false, guard = 0;
    while (c.npcAt + RULE.slot <= until && guard++ < 200) {
      c.npcAt += RULE.slot;
      if (c.npcAt < c.start) continue;
      const r = rnd(Math.floor(c.npcAt / RULE.slot));
      for (let j = 0; j < RULE.npcPerSlot; j++) {
        const left = paced(c, c.npcAt) - c.npcSpent;
        if (left < 10) break;
        // 能卖给游客的：价不超过游客愿出的；主题货多看两眼
        const pool = [];
        Object.keys(c.stalls).forEach((uid) => (c.stalls[uid] || []).forEach((l) => {
          if (l.n <= 0) return;
          const p = Math.max(1, D.price(l.k) || 1);
          if (l.price > p * npcCap(c, l.k)) return;
          // 游客货比三家：价越低于行情越容易被挑中（按 出价上限 ÷ 要价 的三次方加权），主题货多看几眼
          const theme = TYPES[c.type].items && TYPES[c.type].items.indexOf(l.k) >= 0 ? 3 : 1;
          pool.push([uid, l, theme * Math.pow(npcCap(c, l.k) / (l.price / p), 3)]);
        }));
        if (!pool.length) break;
        let rw = r() * pool.reduce((a, x) => a + x[2], 0), pick = pool[0];
        for (const x of pool) { if ((rw -= x[2]) < 0) { pick = x; break; } }
        const uid = pick[0], l = pick[1];
        const want = Math.max(1, Math.round((RULE.npcSpend * (0.5 + r())) / l.price));
        const n = Math.min(l.n, want, Math.floor(left / l.price));
        if (n <= 0) continue;
        const u = userOf(uid); if (!u) continue;
        const g = n * l.price;
        l.n -= n; c.npcSpent += g; c.deals++;
        u.gold = (u.gold || 0) + g; D.book(u, 'in', 'shop', g, TYPES[c.type].name + '摊位');
        c.sales[uid] = (c.sales[uid] || 0) + g;
        ch = true;
      }
      Object.keys(c.stalls).forEach((uid) => { c.stalls[uid] = c.stalls[uid].filter((l) => l.n > 0); });
    }
    if (c.npcAt < until) c.npcAt = until - ((until - c.npcAt) % RULE.slot);
    return ch;
  }

  // 收市：没卖完的退回仓库；按榜发奖；记下这一场的结果
  function settle(c, now) {
    if (c.settled) return;
    npcRun(c, Math.max(now, c.end));
    Object.keys(c.stalls).forEach((uid) => {
      const u = userOf(uid); if (!u) return;
      u.bag = u.bag || {};
      (c.stalls[uid] || []).forEach((l) => { if (l.n > 0) u.bag[l.k] = (u.bag[l.k] || 0) + l.n; });
    });
    c.stalls = {};
    const rank = (m, min) => Object.keys(m).filter((id) => m[id] >= min && userOf(id)).sort((a, b) => m[b] - m[a]);
    const award = (ids, prizes, why) => ids.slice(0, prizes.length).map((id, i) => {
      const u = userOf(id), pz = prizes[i];
      let gold = 0;
      if (pz.gold) { D.ledger('grant', -pz.gold, TYPES[c.type].name + why + '奖'); u.gold = (u.gold || 0) + pz.gold; D.book(u, 'in', 'reward', pz.gold, TYPES[c.type].name + why + '第 ' + (i + 1) + ' 名'); gold = pz.gold; }
      if (pz.tk && D.addTickets) D.addTickets(u, pz.tk);
      return { uid: id, name: u.name, v: (why === '摊主榜' ? c.sales : c.buys)[id], gold: gold, tk: pz.tk };
    });
    const sellers = award(rank(c.sales, RULE.prize.minSell), RULE.prize.seller, '摊主榜');
    const buyers = award(rank(c.buys, RULE.prize.minBuy), RULE.prize.buyer, '逛摊榜');
    // 参与奖：没上榜、但卖出过或买过东西的人，都发一份（再乘活跃倍数），金库出
    const ranked = new Set(sellers.map((x) => x.uid).concat(buyers.map((x) => x.uid)));
    Object.keys(Object.assign({}, c.sales, c.buys)).forEach((id) => {
      const u = userOf(id); if (!u || ranked.has(id) || !((c.sales[id] || 0) > 0 || (c.buys[id] || 0) > 0)) return;
      const g = Math.round(RULE.prize.join * (D.boost ? D.boost(u) : 1));
      D.ledger('grant', -g, TYPES[c.type].name + '参与奖'); u.gold = (u.gold || 0) + g; D.book(u, 'in', 'reward', g, TYPES[c.type].name + '参与奖');
    });
    const total = Object.keys(c.sales).reduce((a, k) => a + c.sales[k], 0);
    c.settled = true;
    store().last = { id: c.id, day: c.day, type: c.type, name: TYPES[c.type].name, total: total, deals: c.deals, stalls: Object.keys(c.sales).length, sellers: sellers, buyers: buyers, sales: c.sales, buys: c.buys };
    if (D.townNote && (total || c.deals)) D.townNote('【' + TYPES[c.type].name + '】收市了：' + Object.keys(c.sales).length + ' 个摊成交 ' + c.deals + ' 单、共 ' + total + ' 金币，排行榜前几名的奖已经发了');
  }

  function tick(now) {
    const c = cur(now);
    return npcRun(c, now) || false;
  }

  // 给地图横幅：今天有没有、开没开、还剩多久、几个摊（不含名字，游客也能看）
  function info(now) {
    now = now || Date.now();
    const c = cur(now), n = dayNo(now);
    if (c && !c.settled) {
      const t = TYPES[c.type];
      return { on: live(c, now), soon: now < c.start, name: t.name, text: t.text, start: c.start, end: c.end, items: t.items, stalls: Object.keys(c.stalls).filter((id) => (c.stalls[id] || []).length).length };
    }
    const nd = nextDay(n + 1), k = typeOf(nd);
    return { on: false, next: { name: TYPES[k].name, start: at(nd, RULE.open), days: nd - n } };
  }

  function view(c, me, now) {
    const t = TYPES[c.type], rank = (m) => Object.keys(m).filter((id) => userOf(id)).sort((a, b) => m[b] - m[a]).map((id, i) => ({ i: i + 1, name: userOf(id).name, v: m[id], me: id === me.id }));
    return {
      id: c.id, type: c.type, name: t.name, text: t.text, items: t.items, start: c.start, end: c.end, on: live(c, now), soon: now < c.start, settled: c.settled,
      stalls: Object.keys(c.stalls).filter((id) => (c.stalls[id] || []).length).map((id) => ({ uid: id, name: (userOf(id) || {}).name || '', me: id === me.id,
        lines: c.stalls[id].map((l) => ({ id: l.id, k: l.k, n: l.n, price: l.price, ref: Math.round(D.price(l.k) || 0), theme: !!(t.items && t.items.indexOf(l.k) >= 0) })) })),
      mine: { sold: c.sales[me.id] || 0, bought: c.buys[me.id] || 0 },
      sellers: rank(c.sales), buyers: rank(c.buys), deals: c.deals, npcLeft: Math.max(0, budget(c) - c.npcSpent)
    };
  }

  function route(req, res, p, method, me) {
    const json = D.json, now = Date.now();
    const bad = (m, code) => json(res, code || 400, { error: m });
    const c = cur(now);
    if (npcRun(c, now)) D.save();
    if (p === '/api/fair' && method === 'GET') {
      const f = store(), last = f.last;
      return json(res, 200, { ok: true, cur: c && !c.settled ? view(c, me, now) : null, info: info(now), rule: RULE,
        last: last ? { name: last.name, day: last.day, total: last.total, deals: last.deals, stalls: last.stalls, sellers: last.sellers.map((x) => ({ name: x.name, v: x.v, gold: x.gold, tk: x.tk, me: x.uid === me.id })), buyers: last.buyers.map((x) => ({ name: x.name, v: x.v, gold: x.gold, tk: x.tk, me: x.uid === me.id })) } : null });
    }
    if (p !== '/api/fair' || method !== 'POST') return bad('not found', 404);
    return D.withBody(req, res, (b) => {
      if (!live(c, now)) return bad(c && now < c.start ? '还没开市，' + RULE.open + ' 点开' : '今天没有集市');
      const op = String(b.op || ''), bag = me.bag = me.bag || {};
      const mine = c.stalls[me.id] = c.stalls[me.id] || [];
      const done = (msg) => { D.save(); json(res, 200, { ok: true, msg: msg, cur: view(c, me, now), town: D.worldPayload(me) }); };
      if (op === 'put') {
        const k = String(b.k || ''), n = Math.floor(Number(b.n) || 0), price = Math.floor(Number(b.price) || 0);
        if ((D.items ? D.items() : []).indexOf(k) < 0) return bad('这样东西不能摆');
        if (n <= 0) return bad('至少摆 1 份');
        if ((bag[k] || 0) < n) return bad('仓库里不够');
        const ref = Math.max(1, Math.round(D.price(k) || 1));
        if (price < 1 || price > ref * RULE.maxMark) return bad('价格在 1 到 ' + ref * RULE.maxMark + ' 之间（行情 ' + ref + '）');
        let l = mine.find((x) => x.k === k);
        if (!l && mine.length >= RULE.lines) return bad('一个摊最多摆 ' + RULE.lines + ' 样');
        bag[k] -= n; if (!bag[k]) delete bag[k];
        if (l) { l.n += n; l.price = price; } else mine.push(l = { id: 'S' + now.toString(36) + Math.random().toString(36).slice(2, 5), k: k, n: n, price: price });
        if (D.act) D.act(me, 'fair');
        return done('摆上了：' + D.itemName(k) + ' ' + l.n + ' ' + D.bu(k) + '，每' + D.bu(k) + ' ' + price);
      }
      if (op === 'take') {
        const i = mine.findIndex((x) => x.id === String(b.id || ''));
        if (i < 0) return bad('摊上没有这样了');
        const l = mine[i]; mine.splice(i, 1);
        bag[l.k] = (bag[l.k] || 0) + l.n;
        return done('收回仓库了');
      }
      if (op === 'buy') {
        const uid = String(b.uid || ''), st = c.stalls[uid] || [], l = st.find((x) => x.id === String(b.id || ''));
        if (uid === me.id) return bad('自己的摊不用买');
        if (!l || l.n <= 0) return bad('这样卖完了');
        const n = Math.min(l.n, Math.max(1, Math.floor(Number(b.n) || 1))), g = n * l.price;
        if ((me.gold || 0) < g) return bad('金币不够');
        const seller = userOf(uid); if (!seller) return bad('摊主不在了');
        const tax = Math.round(g * RULE.tax), get = g - tax;
        me.gold -= g; D.book(me, 'out', 'other', g, TYPES[c.type].name + '逛摊');
        seller.gold = (seller.gold || 0) + get; D.book(seller, 'in', 'shop', get, TYPES[c.type].name + '摊位');
        if (tax) D.ledger('fee', tax, TYPES[c.type].name + '摊位费');
        bag[l.k] = (bag[l.k] || 0) + n;
        l.n -= n; c.stalls[uid] = st.filter((x) => x.n > 0);
        // 榜上按行情 1.2 倍封顶算，免得高价互刷
        const cap = Math.round(n * Math.max(1, D.price(l.k) || 1) * 1.2);
        // 同一对买家、摊主之间，榜上最多算 pairCap（防两人互买刷榜；想冲榜就多逛几家）
        c.pair = c.pair || {}; const pk = me.id + '>' + uid, used = c.pair[pk] || 0, v = Math.max(0, Math.min(g, cap, RULE.pairCap - used));
        c.pair[pk] = used + v;
        c.sales[uid] = (c.sales[uid] || 0) + v; c.buys[me.id] = (c.buys[me.id] || 0) + v; c.deals++;
        if (D.act) D.act(me, 'fair');
        return done('买到了 ' + n + ' ' + D.bu(l.k) + D.itemName(l.k) + '，花了 ' + g);
      }
      return bad('不认识的操作');
    });
  }
  return { route, tick, info, RULE, TYPES, _t: { isDay, typeOf, dayNo, at, cur, settle, npcRun, store } };
};
