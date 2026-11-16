/* 地标互动：每个地标都能点进去做一件事。
 * 城隍庙祈福（求签得当天加成）、庙会福签（每周开一次，签券只能靠玩得到，不能用金币买）、
 * 卫生院看诊、小学捐资（功德榜）、客车站打零工 + 货运单、街坊告示（会馆留言合并）、界碑打卡。
 * 古街没人买的老铺、镇外的农舍住着 NPC，每天交租进金库。
 * 钱的去向：玩家付的进镇政府金库；发给玩家的从金库出，金库没钱就不发。每日次数按北京时间换天。
 */
const HALLS = { shanshan: 1, yuwang: 1, wanshou: 1, pinglang: 1, henan: 1 };
const RULE = {
  pray: { cost: 20, toPool: 8 },                   // 祈福：每天 1 次；香火 20，其中 8 进庙会福签池
  clinic: { per: 2, min: 10 },                     // 看诊：每点饱食 2 金币，至少 10
  donate: { min: 10, max: 1000000 },               // 捐资
  work: { pay: 300, perDay: 5, gap: 20 * 60000 },   // 打零工：每天 5 次，间隔 20 分钟；工钱再乘活跃倍数
  board: { len: 40, keep: 30 },                    // 留言：40 字，每馆留最近 30 条，每人每天每馆 1 条
  sign: { pay: 200 },                              // 界碑打卡：每天 1 次；再乘活跃倍数
  fu: { cap: 60, seed: 10000, split: [0.5, 0.15, 0.15] },   // 福签：每人每周最多 60 张券；金库每周添 1 万；头签 50%、二签两个各 15%，余下滚到下周
  rent: { shop: 6, farm: 2 },                      // NPC 每天交租：古街老铺 6、镇外农舍 2（每块地）
  post: { len: 80, reply: 60, perDay: 5, replyDay: 30, keep: 200, cats: { buy: '求购', sell: '出售', job: '招人', chat: '闲聊' } },
  freight: { orders: 6, mark: 1.6, tickets: 2 },   // 货运单：每天 6 张，按行情 1.6 倍收；交满一单得 2 张福签券
  fish: { bait: 3, basket: 10, easeJin: 300 },                   // 钓鱼：鱼饵 3 金币（进金库），不限竿数；鱼篓攒满 10 斤换一筐鲜鱼进仓库
  mail: { fee: 10, perDay: 20, note: 30, keep: 30 }   // 邮局：每件邮费 10（进金库），每人每天寄 20 件，附言 30 字，收件箱留 30 条
};
// 丹江的鱼：w 权重，jin 斤数范围，pull 挣扎力度（0~1），ms 至少要遛多久
const FISH = [
  { k: 'ji', name: '鲫鱼', w: 30, jin: [0.4, 1.0], pull: 0.25, ms: 2500 },
  { k: 'huang', name: '黄颡鱼', w: 18, jin: [0.3, 0.8], pull: 0.35, ms: 2500 },
  { k: 'qiao', name: '翘嘴', w: 18, jin: [1, 3], pull: 0.55, ms: 4000 },
  { k: 'li', name: '鲤鱼', w: 16, jin: [2, 4.5], pull: 0.6, ms: 5000 },
  { k: 'lian', name: '鲢鱼', w: 12, jin: [3, 6], pull: 0.7, ms: 6000 },
  { k: 'big', name: '丹江大青鱼', w: 3, jin: [12, 25], pull: 0.92, ms: 9000 },
  { k: 'shoe', name: '旧草鞋', w: 3, jin: [0, 0], pull: 0.1, ms: 1500 }
];
// 祈福签：抽的不是钱，是今天的运气（当天有效，北京时间换天）
const SIGNS = [
  { k: 'gold', w: 30, name: '财运签', text: '今天铺子客流 +15%', fx: { shop: 1.15 } },
  { k: 'grow', w: 25, name: '丰收签', text: '今天种下的庄稼快熟 20%', fx: { grow: 0.8 } },
  { k: 'safe', w: 20, name: '平安签', text: '今天地里的菜没人摘得走', fx: { safe: 1 } },
  { k: 'food', w: 20, name: '口福签', text: '饱食回满', fx: {} },
  { k: 'big', w: 5, name: '上上签', text: '客流 +20%、庄稼快熟 20%、平安、饱食回满', fx: { shop: 1.2, grow: 0.8, safe: 1 } }
];

module.exports = function (D) {
  // D: getDb, save, json, withBody, book, ledger, treasury(), dateKey, worldPayload, world, price(k), items(), townNote
  const db = () => D.getDb();
  function store() {
    const d = db();
    if (!d.lm || typeof d.lm !== 'object') d.lm = {};
    if (!d.lm.donate || typeof d.lm.donate !== 'object') d.lm.donate = {};
    if (!d.lm.boards || typeof d.lm.boards !== 'object') d.lm.boards = {};
    if (!Array.isArray(d.lm.posts)) d.lm.posts = [];
    if (!d.lm.fu || typeof d.lm.fu !== 'object') d.lm.fu = { wk: weekKey(Date.now()), pool: 0, tickets: {}, last: null };
    return d.lm;
  }
  // 周序号（北京时间周一 0 点换周）
  function weekKey(t) {
    const day = Math.floor((t + 8 * 3600000) / 864e5), dow = (day + 4) % 7;   // 1970-01-01 是周四；0=周日
    return day - ((dow + 6) % 7);
  }
  function rid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- 庙会福签：每周一 0 点开上一周的签 ---------- */
  function addTickets(u, n) {
    const f = store().fu, t = f.tickets;
    t[u.id] = Math.min(RULE.fu.cap, (t[u.id] || 0) + n);
  }
  function drawFu(now) {
    const s = store(), f = s.fu, wk = weekKey(now);
    if (f.wk === wk) return false;
    const holders = Object.keys(f.tickets).filter((id) => f.tickets[id] > 0 && db().users.some((u) => u.id === id));
    const prizes = [];
    let pool = f.pool || 0;
    if (holders.length && pool > 0) {
      const left = holders.slice(), weight = (id) => f.tickets[id];
      RULE.fu.split.forEach((share, rank) => {
        if (!left.length) return;
        let r = Math.random() * left.reduce((a, id) => a + weight(id), 0), pick = left[0];
        for (const id of left) { if ((r -= weight(id)) < 0) { pick = id; break; } }
        left.splice(left.indexOf(pick), 1);
        const amt = Math.floor((f.pool || 0) * share);
        if (amt <= 0) return;
        const u = db().users.find((x) => x.id === pick);
        u.gold = (u.gold || 0) + amt; D.book(u, 'in', 'reward', amt, '庙会福签 · ' + (rank ? '二签' : '头签'));
        pool -= amt;
        prizes.push({ uid: pick, amt: amt, rank: rank ? 2 : 1 });
      });
    }
    s.fu = { wk: wk, pool: pool, tickets: {}, last: { wk: f.wk, prizes: prizes, players: holders.length, total: (f.pool || 0) - pool } };
    if (prizes.length && D.townNote) D.townNote('庙会福签开了：' + holders.length + ' 人参与，' + prizes.length + ' 人得签，头签 ' + prizes[0].amt + ' 金币');
    // 金库给新一周的签池添点底
    D.ledger('reward', -RULE.fu.seed, '庙会福签池'); s.fu.pool += RULE.fu.seed;
    return true;
  }

  /* ---------- NPC 交租：每天一次 ---------- */
  function rentDay(now) {
    const s = store(), dk = D.dateKey(now);
    if (s.rentDay === dk || !D.world) return false;
    s.rentDay = dk;
    const w = db().world, W = D.world;
    let shop = 0, farm = 0;
    (w.plots || []).forEach(function (p, i) {
      if (!p || p.owner || (w.part && w.part[i] >= 0 && w.part[i] !== i)) return;
      if (W.terrainAt(p.x, p.y) !== 'lot') return;
      const f = W.frontOf(p.x, p.y);
      if (/^(北|中|南)街$/.test(f)) shop++;
      else if ((Math.sin(p.x * 12.9898 + p.y * 78.233) * 43758.5453 % 1 + 1) % 1 < 0.45) farm++;
    });
    const n = shop * RULE.rent.shop + farm * RULE.rent.farm;
    if (n > 0) D.ledger('rent', n, 'NPC 租金：古街老铺 ' + shop + ' 间、农舍 ' + farm + ' 户');
    s.rentInfo = { d: dk, shop: shop, farm: farm, n: n };
    return true;
  }

  /* ---------- 车站货运单：每天换一批 ---------- */
  function freight(now) {
    const s = store(), dk = D.dateKey(now);
    if (s.fr && s.fr.d === dk) return s.fr;
    const items = (D.items ? D.items() : []).filter((k) => D.price(k) > 0);
    const pick = [];
    let seed = Math.floor(now / 864e5);
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    // 一半是好弄的（行情 100 以下：萝卜、番茄、玉米、蛋……），一半随便
    const easy = items.filter((k) => D.price(k) <= 100);
    let guard = 0;
    while (pick.length < Math.min(RULE.freight.orders, items.length) && guard++ < 200) {
      const src = pick.length < Math.ceil(RULE.freight.orders / 2) && easy.length > pick.length ? easy : items, k = src[Math.floor(rnd() * src.length)];
      if (pick.indexOf(k) < 0) pick.push(k);
    }
    s.fr = { d: dk, orders: pick.map(function (k) {
      const p = D.price(k), qty = Math.max(2, Math.round((300 + rnd() * 500) / Math.max(1, p)));
      return { id: rid('f'), item: k, qty: qty, left: qty, unit: Math.max(1, Math.round(p * RULE.freight.mark)), by: {} };
    }) };
    return s.fr;
  }
  function tick(now) {
    let ch = false;
    if (drawFu(now)) ch = true;
    if (rentDay(now)) ch = true;
    return ch;
  }
  // 今天的次数
  function day(u) {
    const dk = D.dateKey(Date.now());
    if (!u.lm || u.lm.d !== dk) u.lm = { d: dk, signDays: (u.lm && u.lm.signDays) || 0 };
    return u.lm;
  }
  const nameOf = (id) => { if (id === 'gov') return '镇金库'; const u = db().users.find((x) => x.id === id); return u ? u.name : '已注销'; };
  // 从金库发钱：不够就不发
  function payFromTreasury(u, n, cat, note) {
    D.ledger(cat, -n, note);   // 金库可以为负
    u.gold = (u.gold || 0) + n; D.book(u, 'in', 'reward', n, note);
    return true;
  }
  function charge(u, n, cat, note) {
    u.gold -= n; D.book(u, 'out', 'other', n, note); D.ledger(cat, n, note);
  }

  // 给前端：我今天做过什么、规则
  function payload(me) {
    if (!me) return { rule: RULE };
    const t = day(me), s = store(), f = s.fu, lk = me.luck && me.luck.d === D.dateKey(Date.now()) ? me.luck : null;
    const last = f.last ? { players: f.last.players, total: f.last.total, n: f.last.prizes.length, mine: (f.last.prizes.find((x) => x.uid === me.id) || {}).amt || 0 } : null;
    return { rule: RULE, pray: !!t.pray, luck: lk ? { k: lk.k, name: lk.name, text: lk.text } : null, work: t.work || 0, workAt: t.workAt || 0, sign: !!t.sign, signDays: t.signDays || 0,
      donated: s.donate[me.id] || 0, notes: t.notes || {},
      fu: { pool: f.pool || 0, mine: f.tickets[me.id] || 0, players: Object.keys(f.tickets).length, last: last },
      unread: me.lmUnread || 0, mail: me.mailUnread || 0, fish: { today: t.fish || 0, basket: me.fishJin || 0, log: me.fishLog || {}, kinds: FISH.map((x) => ({ k: x.k, name: x.name })) }, fr: (s.fr && s.fr.d === D.dateKey(Date.now()) ? s.fr.orders.filter((o) => o.left > 0).length : RULE.freight.orders) };
  }

  function route(req, res, p, method, me) {
    const json = D.json, now = Date.now();
    const bad = (msg, code) => json(res, code || 400, { error: msg });
    const ok = (msg, extra) => json(res, 200, Object.assign({ ok: true, msg: msg, town: D.worldPayload(me) }, extra || {}));
    const t = day(me);

    /* 城隍庙：祈福 */
    if (p === '/api/lm/pray' && method === 'POST') {
      if (t.pray) return bad('今天已祈福');
      if ((me.gold || 0) < RULE.pray.cost) return bad('香火钱 ' + RULE.pray.cost + '，金币不够');
      // 香火：一部分进金库，一部分进庙会福签池
      me.gold -= RULE.pray.cost; D.book(me, 'out', 'other', RULE.pray.cost, '城隍庙香火');
      D.ledger('fee', RULE.pray.cost - RULE.pray.toPool, '城隍庙香火');
      store().fu.pool = (store().fu.pool || 0) + RULE.pray.toPool;
      t.pray = 1;
      if (D.act) D.act(me, 'pray');
      let r = Math.random() * SIGNS.reduce((a, s) => a + s.w, 0), sign = SIGNS[0];
      for (const s of SIGNS) { if ((r -= s.w) < 0) { sign = s; break; } }
      me.luck = Object.assign({ d: D.dateKey(now), k: sign.k, name: sign.name, text: sign.text }, sign.fx);
      if (sign.k === 'food' || sign.k === 'big') me.hunger = 100;
      addTickets(me, 1);
      if (sign.k === 'big' && D.townNote) D.townNote('城隍庙今天又出了一支上上签');
      D.save();
      return ok(sign.name + '：' + sign.text, { sign: { k: sign.k, name: sign.name, text: sign.text } });
    }

    /* 卫生院：看诊，把饱食补满 */
    if (p === '/api/lm/clinic' && method === 'POST') {
      const h = Math.round(me.hunger == null ? 100 : me.hunger);
      if (h >= 100) return bad('身体很好，不用看');
      const cost = Math.max(RULE.clinic.min, (100 - h) * RULE.clinic.per);
      if ((me.gold || 0) < cost) return bad('诊费 ' + cost + '，金币不够');
      charge(me, cost, 'fee', '卫生院诊费');
      me.hunger = 100;
      D.save();
      return ok('看好了，饱食回满，诊费 ' + cost);
    }

    /* 第一小学：捐资助学，累计上功德榜 */
    if (p === '/api/lm/donate' && method === 'POST') return D.withBody(req, res, (b) => {
      const n = Math.floor(Number(b.amount));
      if (!(n >= RULE.donate.min && n <= RULE.donate.max)) return bad('至少捐 ' + RULE.donate.min);
      if ((me.gold || 0) < n) return bad('金币不够');
      charge(me, n, 'donate', '捐资助学');
      const s = store(); s.donate[me.id] = (s.donate[me.id] || 0) + n;
      // 每捐 100 得 1 张福签券，一天最多 5 张
      const tk = Math.min(5 - (t.donTk || 0), Math.floor(n / 100));
      if (tk > 0) { addTickets(me, tk); t.donTk = (t.donTk || 0) + tk; }
      D.save();
      ok('捐了 ' + n + '，累计 ' + s.donate[me.id]);
    });
    if (p === '/api/lm/donors' && method === 'GET') {
      const dn = store().donate;
      const top = Object.keys(dn).map((id) => ({ name: nameOf(id), total: dn[id], me: id === me.id })).sort((a, b) => b.total - a.total).slice(0, 20);
      return json(res, 200, { ok: true, top: top, mine: dn[me.id] || 0 });
    }

    /* 客车站：打零工 */
    if (p === '/api/lm/work' && method === 'POST') {
      if ((t.work || 0) >= RULE.work.perDay) return bad('今天的活干完了');
      const wait = (t.workAt || 0) + RULE.work.gap - now;
      if (wait > 0) return bad('歇 ' + Math.ceil(wait / 60000) + ' 分钟再来');
      if (D.act) D.act(me, 'work');
      const wpay = Math.round(RULE.work.pay * (D.boost ? D.boost(me) : 1));
      payFromTreasury(me, wpay, 'wage', '车站零工');
      t.work = (t.work || 0) + 1; t.workAt = now;
      addTickets(me, 1);
      D.save();
      return ok('搬了一趟行李，+' + wpay + ' 金币');
    }

    /* 界碑：打卡 */
    if (p === '/api/lm/sign' && method === 'POST') {
      if (t.sign) return bad('今天已打卡');
      t.sign = 1; t.signDays = (t.signDays || 0) + 1;
      if (D.act) D.act(me, 'sign');
      const spay = Math.round(RULE.sign.pay * (D.boost ? D.boost(me) : 1));
      payFromTreasury(me, spay, 'reward', '界碑打卡');
      addTickets(me, 1);
      D.save();
      return ok('一脚踏三省，第 ' + t.signDays + ' 天，+' + spay + ' 金币');
    }

    /* 会馆：留言墙 */
    if (p === '/api/lm/board' && method === 'GET') {
      const id = String(new URL(req.url, 'http://x').searchParams.get('id') || '');
      if (!HALLS[id]) return bad('这里没有留言墙', 404);
      const list = (store().boards[id] || []).slice().reverse().map((n) => ({ id: n.id, name: nameOf(n.uid), text: n.text, at: n.at, mine: n.uid === me.id }));
      return json(res, 200, { ok: true, list: list, wrote: !!(t.notes && t.notes[id]), admin: !!me.isAdmin });
    }
    if (p === '/api/lm/board' && method === 'POST') return D.withBody(req, res, (b) => {
      const id = String(b.id || '');
      if (!HALLS[id]) return bad('这里没有留言墙', 404);
      const s = store(), list = s.boards[id] = s.boards[id] || [];
      if (b.del) {
        const i = list.findIndex((n) => n.id === String(b.del));
        if (i < 0) return bad('已经没了', 404);
        if (list[i].uid !== me.id && !me.isAdmin) return bad('只能删自己的', 403);
        list.splice(i, 1); D.save();
        return json(res, 200, { ok: true, msg: '删了' });
      }
      const text = D.clean(b.text, RULE.board.len);
      if (!text) return bad('写点什么');
      t.notes = t.notes || {};
      if (t.notes[id]) return bad('今天在这里留过言了');
      t.notes[id] = 1;
      list.push({ id: 'b' + now.toString(36) + Math.random().toString(36).slice(2, 6), uid: me.id, text: text, at: now });
      if (list.length > RULE.board.keep) list.splice(0, list.length - RULE.board.keep);
      D.save();
      json(res, 200, { ok: true, msg: '留言了' });
    });

    // 钓鱼排行：今日 / 总榜，按斤数排；前 10 名 + 我自己
    if (p === '/api/lm/fishrank' && method === 'GET') {
      const dk = D.dateKey(now), us = db().users.filter((u) => !u.tourist);
      const mk = (val) => {
        const all = us.map((u) => { const x = val(u); return { u: u, v: x ? x.jin : 0, n: x ? x.n : 0 }; }).filter((x) => x.v > 0).sort((a, b) => b.v - a.v || b.n - a.n);
        const out = all.slice(0, 10).map((x, i) => ({ i: i + 1, name: x.u.name, v: x.v, n: x.n, me: x.u.id === me.id }));
        const mi = all.findIndex((x) => x.u.id === me.id);
        if (mi >= 10) out.push({ i: mi + 1, name: me.name, v: all[mi].v, n: all[mi].n, me: true });
        return out;
      };
      return json(res, 200, { ok: true, today: mk((u) => (u.fishDay && u.fishDay.d === dk ? u.fishDay : null)), all: mk((u) => u.fishAll) });
    }
    /* 丹江钓鱼：抛竿 → 等浮漂下沉 → 提竿 → 遛鱼（拉力别过线）→ 上岸。鱼进鱼篓，攒满 10 斤换一筐鲜鱼 */
    if (p === '/api/lm/fish' && method === 'POST') return D.withBody(req, res, (b) => {
      const R = RULE.fish;
      if (b.op === 'cast') {
        if ((me.gold || 0) < R.bait) return bad('鱼饵 ' + R.bait + ' 金币，金币不够');
        charge(me, R.bait, 'fee', '鱼饵');
        t.fish = (t.fish || 0) + 1;
        let r = Math.random() * FISH.reduce((a, f) => a + f.w, 0), f = FISH[0];
        for (const x of FISH) { if ((r -= x.w) < 0) { f = x; break; } }
        const jin = Math.round((f.jin[0] + Math.random() * (f.jin[1] - f.jin[0])) * 10) / 10;
        const wait = 1800 + Math.floor(Math.random() * 4500);
        me.fishing = { tok: rid('f'), k: f.k, jin: jin, at: now, wait: wait };
        D.save();
        return json(res, 200, { ok: true, tok: me.fishing.tok, wait: wait, window: 1600, pull: f.pull, ms: f.ms, today: t.fish, basket: me.fishJin || 0 });
      }
      if (b.op === 'land') {
        const fx = me.fishing;
        if (!fx || fx.tok !== String(b.tok || '')) return bad('这一竿已经收了');
        delete me.fishing;
        const f = FISH.find((x) => x.k === fx.k), spent = now - fx.at;
        if (!b.ok) { D.save(); return json(res, 200, { ok: true, got: false, msg: b.why === 'snap' ? '线断了，' + f.name + '跑了' : '鱼脱钩了' }); }
        if (spent < fx.wait + f.ms * 0.8 || spent > fx.wait + 120000) { D.save(); return json(res, 200, { ok: true, got: false, msg: '鱼脱钩了' }); }
        // 防脚本刷鱼：今天钓得越多，鱼越容易脱钩（300 斤以内不影响，到 900 斤时脱钩八成五）。不提示上限
        const fd = me.fishDay && me.fishDay.d === D.dateKey(now) ? me.fishDay.jin : 0;
        if (fx.jin && fd > RULE.fish.easeJin && Math.random() < Math.min(0.85, (fd - RULE.fish.easeJin) / 700)) { D.save(); return json(res, 200, { ok: true, got: false, msg: '鱼脱钩了' }); }
        let msg = '钓到一条 ' + f.name + (fx.jin ? '，' + fx.jin + ' 斤' : ''), full = 0;
        if (fx.jin) {
          me.fishJin = Math.round(((me.fishJin || 0) + fx.jin) * 10) / 10;
          while (me.fishJin >= R.basket) { me.fishJin = Math.round((me.fishJin - R.basket) * 10) / 10; full++; }
          if (full) { me.bag = me.bag || {}; me.bag.fish = (me.bag.fish || 0) + full; msg += '，鱼篓满了，+' + full + ' 筐鲜鱼进仓库'; }
          if (f.k === 'big' && D.townNote) D.townNote('丹江边有人钓上一条 ' + fx.jin + ' 斤的大青鱼');
        }
        // 钓鱼排行：今天 / 累计钓了多少斤（从排行上线起算）
        { const dk = D.dateKey(now); if (!me.fishDay || me.fishDay.d !== dk) me.fishDay = { d: dk, jin: 0, n: 0 };
          me.fishDay.jin = Math.round((me.fishDay.jin + (fx.jin || 0)) * 10) / 10; me.fishDay.n++;
          me.fishAll = me.fishAll || { jin: 0, n: 0 }; me.fishAll.jin = Math.round((me.fishAll.jin + (fx.jin || 0)) * 10) / 10; me.fishAll.n++; }
        // 鱼谱：每种鱼记最大的一条和钓过几条
        me.fishLog = me.fishLog || {};
        const lg = me.fishLog[f.k] = me.fishLog[f.k] || { n: 0, max: 0 };
        if (D.act) D.act(me, 'fish');
        lg.n++; const best = fx.jin > lg.max; if (best) lg.max = fx.jin;
        if (best && lg.n > 1) msg += '，破了自己的纪录';
        D.save();
        return json(res, 200, { ok: true, got: true, k: f.k, fish: f.name, jin: fx.jin, best: best, basket: me.fishJin || 0, full: full, msg: msg, town: D.worldPayload(me) });
      }
      return bad('不认识的操作');
    });

    /* 邮局：把仓库里的货寄给街坊，马上到；收件人有提醒 */
    if (p === '/api/lm/mail' && method === 'GET') {
      me.mailUnread = 0;
      return json(res, 200, { ok: true, rule: RULE.mail, sent: t.mail || 0, inbox: (me.mail || []).slice().reverse().map((m) => ({ from: nameOf(m.from), item: m.item, n: m.n, note: m.note, at: m.at })),
        to: db().users.filter((u) => u.id !== me.id && !u.tourist).map((u) => ({ id: u.id, name: u.name })) });
    }
    if (p === '/api/lm/mail' && method === 'POST') return D.withBody(req, res, (b) => {
      const R = RULE.mail, to = db().users.find((u) => u.id === String(b.to || ''));
      if (!to || to.id === me.id) return bad('寄给谁？');
      const item = String(b.item || ''), n = Math.floor(Number(b.n) || 0);
      if (!(n >= 1)) return bad('至少寄 1 件');
      if (D.contraband && D.contraband(item)) return bad('这东西邮局不收');
      if (((me.bag || {})[item] || 0) < n) return bad('仓库里没这么多');
      if ((t.mail || 0) >= R.perDay) return bad('今天寄得够多了');
      if ((me.gold || 0) < R.fee) return bad('邮费 ' + R.fee + '，金币不够');
      me.bag[item] -= n; if (!me.bag[item]) delete me.bag[item];
      to.bag = to.bag || {}; to.bag[item] = (to.bag[item] || 0) + n;
      charge(me, R.fee, 'fee', '邮费');
      t.mail = (t.mail || 0) + 1;
      to.mail = to.mail || []; to.mail.push({ from: me.id, item: item, n: n, note: D.clean(b.note, R.note), at: now });
      if (to.mail.length > R.keep) to.mail.splice(0, to.mail.length - R.keep);
      to.mailUnread = (to.mailUnread || 0) + 1;
      D.save();
      ok('寄出去了，' + to.name + ' 已经收到');
    });

    /* 庙会福签 */
    if (p === '/api/lm/fu' && method === 'GET') {
      const f = store().fu, me2 = f.tickets[me.id] || 0, all = Object.keys(f.tickets).reduce((a, id) => a + f.tickets[id], 0);
      const last = f.last ? { players: f.last.players, total: f.last.total, prizes: f.last.prizes.map((x) => ({ rank: x.rank, amt: x.amt, me: x.uid === me.id })) } : null;
      const next = (weekKey(now) + 7) * 864e5 - 8 * 3600000;
      return json(res, 200, { ok: true, pool: f.pool || 0, mine: me2, all: all, players: Object.keys(f.tickets).length, cap: RULE.fu.cap, next: next, last: last, split: RULE.fu.split });
    }

    /* 客车站：货运单 */
    if (p === '/api/lm/freight' && method === 'GET') {
      const fr = freight(now);
      return json(res, 200, { ok: true, orders: fr.orders.map((o) => ({ id: o.id, item: o.item, qty: o.qty, left: o.left, unit: o.unit, mine: o.by[me.id] || 0, have: (me.bag || {})[o.item] || 0 })), ends: (Math.floor((now + 8 * 3600000) / 864e5) + 1) * 864e5 - 8 * 3600000 });
    }
    if (p === '/api/lm/freight' && method === 'POST') return D.withBody(req, res, (b) => {
      const fr = freight(now), o = fr.orders.find((x) => x.id === String(b.id || ''));
      if (!o) return bad('这张单已经换了', 404);
      if (o.left <= 0) return bad('这单已经交满了');
      const have = (me.bag || {})[o.item] || 0;
      const n = Math.min(o.left, have, Math.max(1, Math.floor(Number(b.n) || o.left)));
      if (n <= 0) return bad('仓库里没有这样货');
      const pay = n * o.unit;
      if (D.act) D.act(me, 'freight');
      me.bag[o.item] = have - n; if (!me.bag[o.item]) delete me.bag[o.item];
      o.left -= n; o.by[me.id] = (o.by[me.id] || 0) + n;
      D.ledger('wage', -pay, '车站货运单');
      me.gold = (me.gold || 0) + pay; D.book(me, 'in', 'contract', pay, '车站货运单');
      let extra = '';
      if (o.left <= 0) { addTickets(me, RULE.freight.tickets); extra = '，交满一单 +' + RULE.freight.tickets + ' 张福签券'; }
      D.save();
      ok('交了 ' + n + '，+' + pay + ' 金币' + extra);
    });

    /* 街坊告示：求购 / 出售 / 招人 / 闲聊；能回复、点赞，管理员能置顶 */
    if (p === '/api/lm/posts' && method === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, cat = String(q.get('cat') || '');
      const s = store(), list = s.posts.filter((x) => !cat || x.cat === cat)
        .sort((a, b) => ((b.pin ? 1 : 0) - (a.pin ? 1 : 0)) || (b.at - a.at)).slice(0, 80);
      me.lmUnread = 0;
      return json(res, 200, { ok: true, admin: !!me.isAdmin, cats: RULE.post.cats, list: list.map((x) => ({
        id: x.id, cat: x.cat, text: x.text, at: x.at, name: nameOf(x.uid), mine: x.uid === me.id, pin: !!x.pin, ref: x.ref || null,
        likes: (x.likes || []).length, liked: (x.likes || []).indexOf(me.id) > -1,
        replies: (x.replies || []).map((r) => ({ id: r.id, text: r.text, at: r.at, name: nameOf(r.uid), mine: r.uid === me.id }))
      })) });
    }
    if (p === '/api/lm/posts' && method === 'POST') return D.withBody(req, res, (b) => {
      const s = store(), R = RULE.post, op = String(b.op || 'new');
      const find = () => s.posts.find((x) => x.id === String(b.id || ''));
      if (op === 'new') {
        const cat = R.cats[b.cat] ? String(b.cat) : 'chat', text = D.clean(b.text, R.len);
        if (!text) return bad('写点什么');
        if ((t.posts || 0) >= R.perDay) return bad('今天发得够多了，明天再来');
        let ref = null;
        if (b.ref && b.ref.x != null) ref = { x: Math.floor(Number(b.ref.x)), y: Math.floor(Number(b.ref.y)) };
        else if (b.ref && b.ref.item) ref = { item: String(b.ref.item).slice(0, 24) };
        t.posts = (t.posts || 0) + 1;
        s.posts.push({ id: rid('p'), uid: me.id, cat: cat, text: text, at: now, likes: [], replies: [], ref: ref });
        if (s.posts.length > R.keep) { const drop = s.posts.filter((x) => !x.pin).sort((a, c) => a.at - c.at)[0]; if (drop) s.posts.splice(s.posts.indexOf(drop), 1); }
        D.save(); return json(res, 200, { ok: true, msg: '贴出去了' });
      }
      const x = find();
      if (!x) return bad('这条已经没了', 404);
      if (op === 'reply') {
        const text = D.clean(b.text, R.reply);
        if (!text) return bad('写点什么');
        if ((t.replies || 0) >= R.replyDay) return bad('今天回得够多了');
        t.replies = (t.replies || 0) + 1;
        x.replies = x.replies || []; x.replies.push({ id: rid('r'), uid: me.id, text: text, at: now });
        if (x.replies.length > 30) x.replies.shift();
        if (x.uid !== me.id) { const o = db().users.find((u) => u.id === x.uid); if (o) o.lmUnread = (o.lmUnread || 0) + 1; }
        D.save(); return json(res, 200, { ok: true, msg: '回了' });
      }
      if (op === 'like') {
        x.likes = x.likes || [];
        const i = x.likes.indexOf(me.id);
        if (i > -1) x.likes.splice(i, 1); else x.likes.push(me.id);
        D.save(); return json(res, 200, { ok: true });
      }
      if (op === 'pin') { if (!me.isAdmin) return bad('只有管理员能置顶', 403); x.pin = !x.pin; D.save(); return json(res, 200, { ok: true, msg: x.pin ? '置顶了' : '取消置顶' }); }
      if (op === 'del') {
        if (b.rid) {
          const ri = (x.replies || []).findIndex((r) => r.id === String(b.rid));
          if (ri < 0) return bad('已经没了', 404);
          if (x.replies[ri].uid !== me.id && !me.isAdmin) return bad('只能删自己的', 403);
          x.replies.splice(ri, 1);
        } else {
          if (x.uid !== me.id && !me.isAdmin) return bad('只能删自己的', 403);
          s.posts.splice(s.posts.indexOf(x), 1);
        }
        D.save(); return json(res, 200, { ok: true, msg: '删了' });
      }
      return bad('不认识的操作');
    });

    return bad('not found', 404);
  }

  // 删号：留言、功德一起清
  function onDelete(uid) {
    const s = store();
    delete s.donate[uid];
    Object.keys(s.boards).forEach((k) => { s.boards[k] = s.boards[k].filter((n) => n.uid !== uid); });
    s.posts = s.posts.filter((x) => x.uid !== uid);
    s.posts.forEach((x) => { x.replies = (x.replies || []).filter((r) => r.uid !== uid); x.likes = (x.likes || []).filter((id) => id !== uid); });
    delete s.fu.tickets[uid];
  }

  return { route, payload, onDelete, tick, RULE, HALLS, weekKey, drawFu, rentDay, freight, addTickets };
};
