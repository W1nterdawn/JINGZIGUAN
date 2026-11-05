'use strict';
/* 荆紫关 2.0 新玩法（server.js 调用）
 *
 * 财政：政府金库只收不印钱。税（商铺收账、集市成交、地产成交、加工品卖系统）、罚款、手续费进金库；
 *       管理员拨款只能花金库里有的钱，每笔都记账公开。
 * 公告：管理员发，置顶；执法（罚款、拘留）自动公示。
 * 执法：罚款进金库；拘留期间不能生产，庄稼停长、铺子停收，放出来接着来。
 * 罂粟：收菜时偶尔捡到种子，种了值钱但会被举报。地里正长着就当场核实；否则交管理员核实。
 * 钱庄：存取自由，日息从金库出，金库没钱就没有利息；饿死时存款和家产一起没。
 * 地产：自由挂牌、买卖，卖家交 5% 税。
 * 强制收购：住宅（瓦房、四合院）不能强收；其他地出价 ≥ 估值 1.5 倍、钱先押上，公示 24 小时，
 *       地主可以接受，或付出价的 30% 守住（会长可以用商会公款代付），守住或过户后保护 7 天。
 *       公示期间这块地冻结：不能盖、拆、改造、退。到期再查一次，变成住宅了就作废退款。
 * 估值：地价按地图现价算（不按上次成交价，免得越炒越高）+ 房子造价 + 种子钱。
 * 商铺：进货（3 天收益 ×1.5）、改造用途（付改造费）、作坊加工农产品。
 * 化肥：系统进口，剩余生长时间减半，每茬一次。
 * 批量：仓库里一键全部收菜、收账、种同一种、施肥（自己干，不收钱）。
 * 雇工：系统托管——人不在也帮你熟了就收、收完按原样补种、铺子每天收一次账，按次收工钱；
 *       玩家之间招工，按次付工钱。
 * 商会：有 3 家铺子才能建，建会费进金库；会员铺子 +5%，公款可帮会员守地。
 * 铲除：没熟的庄稼可以铲掉改种，种子钱不退。
 */

const DAY = 86400000, HOUR = 3600000;
const TAX = { shop: 0.1, market: 0.05, estate: 0.05, goods: 0.1 };
const FERT_PRICE = 15;                 // 一袋管一格
const STOCK_DAYS = 3, STOCK_BOOST = 1.5;
const TAKEOVER = { mult: 1.5, notice: 24 * HOUR, defend: 0.3, protect: 7 * DAY, cancelFee: 0.05 };
const BANK_RATE = 0.001;               // 日息 0.1%
const CHAMBER = { minShops: 3, fee: 5000, boost: 0.05 };
const REPORT_DEPOSIT = 50;
const POPPY = { seedChance: 0.03, fineMin: 500, fineRate: 0.3, hours: 12, reward: 0.2 };
const HIRE = { harvest: 3, collectRate: 0.02, collectMin: 5, every: Number(process.env.HIRE_EVERY) || 60000 };   // 托管每分钟巡一遍
const LEDGER_MAX = 300, NOTICE_MAX = 60;

// 加工品卖系统大约是原料的 1.9 倍（再交 10% 税）
const GOODS = {
  pickle: { name: '腌萝卜', sell: 60, food: 50 },
  ketchup: { name: '番茄酱', sell: 280, food: 60 },
  jam: { name: '草莓酱', sell: 600, food: 70 },
  juice: { name: '西瓜汁', sell: 880, food: 90 }
};
const RECIPES = {
  pickle: { in: { radish: 3 }, time: 30 * 60000 },
  ketchup: { in: { tomato: 3 }, time: 60 * 60000 },
  jam: { in: { berry: 2 }, time: 120 * 60000 },
  juice: { in: { melon: 1 }, time: 120 * 60000 }
};
const OTHER = { fert: { name: '化肥' }, poppy_seed: { name: '来历不明的种子' } };
const RESIDENTIAL = { home: 1, yard: 1 };

module.exports = function (D) {
  // D: getDb, save, townNote, addGold, uid, clean, json, withBody, worldPayload, statePayload,
  //    CROPS, SHOPS, world, settleShop, baseDaily
  const W = D.world;
  function db() { return D.getDb(); }
  function users() { return db().users; }
  function userOf(id) { return users().find((u) => u.id === id); }
  function nameOf(id) { const u = userOf(id); return u ? u.name : '已注销'; }

  /* ---------------- 数据结构 ---------------- */
  function migrate(d) {
    if (!d.gov || typeof d.gov !== 'object') d.gov = { treasury: 0, ledger: [] };
    if (!Array.isArray(d.gov.ledger)) d.gov.ledger = [];
    ['notices', 'reports', 'estate', 'takeovers', 'jobs', 'chambers'].forEach((k) => { if (!Array.isArray(d[k])) d[k] = []; });
    (d.users || []).forEach((u) => {
      // 免费第一块地：已经有过地的人视为用过了
      if (u.freeUsed === undefined) {
        const had = d.world && d.world.plots && d.world.plots.some((p) => p && p.owner === u.id);
        u.freeUsed = !!(had || u.gotStarter);
      }
      if (typeof u.bank !== 'number') u.bank = 0;
    });
  }

  // 地图细化（100 米 -> 50 米）：按锚格记的地换成新号；地没了的挂牌、收购作废
  function remap(d, map, ow) {
    const conv = (o) => {
      const k = o.a !== undefined ? o.a : (o.y * ow + o.x);
      const na = map[k];
      if (na === undefined) return false;
      o.a = na; o.x = na % W.W; o.y = Math.floor(na / W.W);
      return true;
    };
    d.estate = (d.estate || []).filter(conv);
    (d.takeovers || []).forEach((t) => {
      if (t.state === 'open' && !conv(t)) {
        t.state = 'void';
        const u = (d.users || []).find((x) => x.id === t.by);
        if (u) u.gold = (u.gold || 0) + (t.offer || 0);
      } else if (t.state !== 'open') conv(t);
    });
    (d.reports || []).forEach((r) => { conv(r); });
  }

  /* ---------------- 金库 ---------------- */
  function ledger(kind, amount, text) {
    const g = db().gov;
    g.treasury = Math.max(0, Math.round((g.treasury || 0) + amount));
    g.ledger.unshift({ at: Date.now(), kind: kind, amount: Math.round(amount), text: String(text).slice(0, 80) });
    if (g.ledger.length > LEDGER_MAX) g.ledger.length = LEDGER_MAX;
  }
  function tax(kind, amount, text) {
    const t = Math.round(amount);
    if (t > 0) ledger('tax', t, text);
    return t;
  }

  /* ---------------- 拘留 ---------------- */
  function detained(u, now) { return !!(u && u.detainedUntil && u.detainedUntil > (now || Date.now())); }
  function release(u, now) {
    if (!u.detainedAt) { delete u.detainedUntil; return; }
    const dur = Math.max(0, Math.min(now, u.detainedUntil || now) - u.detainedAt);
    // 关了多久，庄稼就晚熟多久、铺子就晚进账多久
    W.plotsOf(db().world, u.id).forEach((p) => {
      if (p.crop && p.readyAt) p.readyAt += dur;
      if (p.kind === 'shop' && p.lastSettle) p.lastSettle += dur;
      if (p.stockUntil) { p.stockUntil += dur; if (p.stockFrom) p.stockFrom += dur; }
      (p.work || []).forEach((j) => { j.readyAt += dur; });
    });
    delete u.detainedUntil; delete u.detainedAt; delete u.detainReason;
  }
  function detain(u, hours, reason, by) {
    const now = Date.now();
    if (detained(u, now)) u.detainedUntil += hours * HOUR;
    else { u.detainedAt = now; u.detainedUntil = now + hours * HOUR; }
    u.detainReason = reason;
    notice('执法公示', u.name + ' 被拘留 ' + hours + ' 小时：' + reason, by, true);
  }
  // 罚款先扣身上的，不够再扣钱庄存款（存钱躲不了罚款）；两边都没有就罚到 0 为止
  function fine(u, amount, reason, by) {
    const want = Math.max(0, Math.round(amount));
    const cash = Math.min(u.gold || 0, want);
    const bank = Math.min(u.bank || 0, want - cash);
    u.gold = (u.gold || 0) - cash;
    u.bank = (u.bank || 0) - bank;
    const f = cash + bank;
    if (f) ledger('fine', f, u.name + ' 罚款：' + reason);
    notice('执法公示', u.name + ' 罚款 ' + f + (bank ? '（其中存款扣 ' + bank + '）' : '') + (f < want ? '，钱不够，应罚 ' + want : '') + '：' + reason, by, false);
    return f;
  }
  // 拘留时不能做的事：生产和买卖。守地、接受收购、撤自己的挂牌和收购、存取钱、吃饭这些保住家产的事照样能做
  const PRODUCTION = /^\/api\/(world\/(buy|plant|harvest|build|collect|demolish)|town\/(bag\/sell|market|transfer)|g2\/(estate(\/[^/]+\/buy)?$|takeover$|convert|stock|fert|uproot|workshop|batch|jobs$|jobs\/[^/]+\/take|work))/;
  function gate(me, p, method) {
    if (method === 'GET' || method === 'DELETE' || !detained(me)) return null;
    if (!PRODUCTION.test(p)) return null;
    const h = Math.ceil((me.detainedUntil - Date.now()) / HOUR);
    return '拘留中，' + h + ' 小时后放出来';
  }

  /* ---------------- 公告 ---------------- */
  function notice(title, body, by, pinned) {
    db().notices.unshift({ id: D.uid('n_'), title: String(title).slice(0, 20), body: String(body).slice(0, 300), at: Date.now(), by: by || null, pinned: !!pinned });
    if (db().notices.length > NOTICE_MAX) db().notices.length = NOTICE_MAX;
  }

  /* ---------------- 地块工具 ---------------- */
  function anchorOf(x, y) { return W.anchorAt(db().world, Math.floor(Number(x)), Math.floor(Number(y))); }
  function aIdx(spot) { return W.index(spot.x, spot.y); }
  // 地价按地图现价（含商圈加成），和上次成交价无关
  function landPrice(spot) { return W.parcelPrice(db().world, aIdx(spot)); }
  function openTakeover(spot) { const k = aIdx(spot); return db().takeovers.find((t) => t.a === k && t.state === 'open') || null; }
  // 作坊里没做完的活：原料退回原主（过户、拆迁时用）
  function returnWork(spot, owner) {
    (spot.work || []).forEach((j) => {
      const r = RECIPES[j.recipe]; if (!r || !owner) return;
      owner.bag = owner.bag || {};
      if (j.readyAt <= Date.now()) owner.bag[j.recipe] = (owner.bag[j.recipe] || 0) + j.qty;
      else for (const k in r.in) owner.bag[k] = (owner.bag[k] || 0) + r.in[k] * j.qty;
    });
    delete spot.work;
  }
  function valueOf(spot) {
    const n = spot.size || 1;
    let v = landPrice(spot);
    if (spot.kind === 'shop' && D.SHOPS[spot.shopType]) v += D.SHOPS[spot.shopType].cost * n;
    else if (spot.crop && D.CROPS[spot.crop]) v += (D.CROPS[spot.crop].seed || 0) * n;
    return Math.round(v);
  }
  function settlePendingTo(spot, owner, why) {
    D.settleShop(spot, Date.now());
    const got = spot.pending || 0;
    if (!got || !owner) return 0;
    spot.pending = 0;
    const t = tax('shop', got * TAX.shop, owner.name + ' ' + why + '前结清铺子进账');
    owner.gold = (owner.gold || 0) + got - t;
    return got - t;
  }
  // 整块地过户：先把铺子的账结给原主、作坊的活还给原主。
  // price 只记地价部分（退地按它退一半），整笔成交价另记 paid，估值不受成交价影响
  function transfer(spot, toId, price) {
    const from = userOf(spot.owner);
    settlePendingTo(spot, from, '过户');
    returnWork(spot, from);
    W.setParcelOwner(db().world, aIdx(spot), toId);
    spot.price = Math.min(Math.round(price), landPrice(spot));
    spot.paid = Math.round(price);
    spot.boughtAt = Date.now();
    delete spot.starter;
    spot.protectUntil = Date.now() + TAKEOVER.protect;
    delete spot.title;
    const k = aIdx(spot);
    db().estate = db().estate.filter((e) => e.a !== k);
    db().takeovers.filter((t) => t.a === k && t.state === 'open').forEach((t) => {
      const b = userOf(t.by); if (b) b.gold = (b.gold || 0) + t.offer;
      t.state = 'void';
    });
  }

  /* ---------------- 系统托管：熟了就收、按原样补种、铺子满一天就收账 ---------------- */
  let lastHire = 0;
  function runHire(now) {
    let any = false;
    users().forEach((u) => {
      const h = u.hire;
      if (!h || !(h.farm || h.shop) || detained(u, now)) return;
      let fee = 0, n = 0, coins = 0;
      W.plotsOf(db().world, u.id).forEach((q) => {
        if (h.farm && q.crop && D.CROPS[q.crop] && q.readyAt && q.readyAt <= now && q.crop !== 'poppy') {
          if ((u.gold || 0) < HIRE.harvest) return;
          const crop = q.crop;
          u.gold -= HIRE.harvest; fee += HIRE.harvest; n++;
          harvestOne(u, q);
          const seed = (D.CROPS[crop].seed || 0) * (q.size || 1);
          if (h.replant && (u.gold || 0) >= seed) { u.gold -= seed; plantOn(q, crop, now); }
        }
        if (h.shop && q.kind === 'shop') {
          D.settleShop(q, now);
          if (!q.pending) return;
          const f = Math.max(HIRE.collectMin, Math.round(q.pending * HIRE.collectRate));
          const net = collectOne(u, q);
          const pay = Math.min(f, u.gold || 0);
          u.gold -= pay; fee += pay; coins += net - pay; n++;
        }
      });
      if (fee) { ledger('fee', fee, u.name + ' 的托管工钱'); any = true; }
      if (n) u.hireLast = { at: now, n: n, fee: fee, coins: coins };
    });
    return any;
  }
  function plantOn(q, crop, now) {
    q.crop = crop; q.plantedAt = now; q.readyAt = now + D.CROPS[crop].grow; delete q.fert;
  }
  // 收一块地的菜（大田 +25%；偶尔捡到罂粟种子），进 who 的仓库
  function harvestOne(who, q) {
    let got = q.size || 1;
    if (got >= (D.BIG_FIELD || 9) && q.crop !== 'poppy') got = Math.round(got * 1.25);
    who.bag = who.bag || {};
    who.bag[q.crop] = (who.bag[q.crop] || 0) + got;
    if (q.crop !== 'poppy' && Math.random() < POPPY.seedChance) who.bag.poppy_seed = (who.bag.poppy_seed || 0) + 1;
    q.crop = null; q.plantedAt = 0; q.readyAt = 0; delete q.fert;
    return got;
  }
  // 收一家铺子的账（交 10% 税），进 who 的金币
  function collectOne(who, q) {
    D.settleShop(q, Date.now());
    const got = q.pending || 0;
    if (!got) return 0;
    q.pending = 0;
    const t = tax('shop', got * TAX.shop, (D.SHOPS[q.shopType] || {}).name + ' 营业税');
    who.gold = (who.gold || 0) + got - t;
    return got - t;
  }

  /* ---------------- 定时结算（每个请求顺手跑一下） ---------------- */
  function tick(now) {
    let changed = false;
    users().forEach((u) => {
      if (u.detainedUntil && u.detainedUntil <= now) { release(u, now); changed = true; }
    });
    db().takeovers.forEach((t) => {
      if (t.state !== 'open' || t.endsAt > now) return;
      const spot = db().world.plots[t.a];
      const owner = spot && userOf(spot.owner);
      const buyer = userOf(t.by);
      if (!spot || !owner || !buyer || spot.owner !== t.owner || RESIDENTIAL[spot.shopType]) {
        if (buyer) buyer.gold = (buyer.gold || 0) + t.offer;
        t.state = 'void'; changed = true; return;
      }
      const tx = tax('estate', t.offer * TAX.estate, '强制收购成交税');
      owner.gold = (owner.gold || 0) + t.offer - tx;
      transfer(spot, buyer.id, t.offer);
      t.state = 'done';
      D.townNote(buyer.name + ' 强制收购了 ' + owner.name + ' 的地，付 ' + t.offer);
      changed = true;
    });
    if (now - lastHire >= HIRE.every) { lastHire = now; if (runHire(now)) changed = true; }
    // 只留最近 50 条结束了的收购记录
    const tk = db().takeovers;
    if (tk.length > 80) db().takeovers = tk.filter((t) => t.state === 'open').concat(tk.filter((t) => t.state !== 'open').slice(-50));
    return changed;
  }
  // 钱庄日息：从金库付，金库不够就不付
  function bankInterest(u, now) {
    const day = Math.floor((now + 8 * HOUR) / DAY);
    if (!u.bankDay) { u.bankDay = day; return false; }
    const days = Math.min(30, day - u.bankDay);
    if (days <= 0) return false;
    u.bankDay = day;
    if (!u.bank) return true;
    const want = Math.floor(u.bank * BANK_RATE * days);
    const pay = Math.min(want, db().gov.treasury || 0);
    if (pay > 0) { u.bank += pay; ledger('interest', -pay, u.name + ' 的存款利息'); }
    return true;
  }

  // 地退了 / 拆了：这块地上的挂牌撤掉、收购作废（押金退回）
  function dropDeals(spot) {
    const k = aIdx(spot);
    db().estate = db().estate.filter((e) => e.a !== k);
    db().takeovers.forEach((t) => {
      if (t.a !== k || t.state !== 'open') return;
      const b = userOf(t.by); if (b) b.gold = (b.gold || 0) + t.offer;
      t.state = 'void';
    });
  }

  /* ---------------- 有人饿死 / 被删号：清理他占着的东西 ---------------- */
  function onReset(u, deleted) {
    const d = db();
    d.estate = d.estate.filter((e) => e.seller !== u.id);
    d.takeovers.forEach((t) => {
      if (t.state !== 'open') return;
      if (t.owner === u.id) { const b = userOf(t.by); if (b) b.gold = (b.gold || 0) + t.offer; t.state = 'void'; }
      else if (t.by === u.id) { ledger('fee', t.offer, u.name + ' 的收购押金充公'); t.state = 'void'; }
    });
    d.jobs = d.jobs.filter((j) => j.employer !== u.id);
    d.jobs.forEach((j) => { if (j.worker === u.id) j.worker = null; });
    leaveChamber(u, true);
    u.bank = 0;
    if (deleted) {
      d.market = (d.market || []).filter((m) => m.sellerId !== u.id);
      (d.world.plots || []).forEach((p) => { if (p && p.owner === u.id) W.clearPlot(p); });
      d.reports = d.reports.filter((r) => r.reporter !== u.id && r.target !== u.id);
    }
  }

  /* ---------------- 商会 ---------------- */
  // 公款流水：会员都能看
  function clog(c, text, amount) {
    c.log = c.log || [];
    c.log.unshift({ at: Date.now(), text: String(text).slice(0, 60), amount: amount || 0 });
    if (c.log.length > 30) c.log.length = 30;
  }
  function chamberOf(u) { return u && u.chamber ? db().chambers.find((c) => c.id === u.chamber) : null; }
  function shopsOf(u) { return W.plotsOf(db().world, u.id).filter((p) => p.kind === 'shop' && D.SHOPS[p.shopType] && !RESIDENTIAL[p.shopType]); }
  function leaveChamber(u, quiet) {
    const c = chamberOf(u);
    delete u.chamber;
    if (!c) return;
    c.members = c.members.filter((x) => x !== u.id);
    if (c.leader === u.id) {
      // 会长走了：交给最早的会员；没人了就解散，公款进金库
      if (c.members.length) c.leader = c.members[0];
      else {
        if (c.fund) ledger('fee', c.fund, c.name + ' 解散，公款归公');
        db().chambers = db().chambers.filter((x) => x !== c);
      }
    }
    if (!quiet) D.townNote(u.name + ' 退出了商会「' + c.name + '」');
  }

  /* ---------------- 铺子日收益：基础 × 进货 × 商会 ---------------- */
  function dailyOf(p, now, noStock) {
    let d = D.baseDaily(p);
    if (!noStock && p.stockUntil && p.stockUntil > (now || Date.now())) d *= STOCK_BOOST;
    const o = userOf(p.owner);
    if (o && o.chamber && !RESIDENTIAL[p.shopType]) d *= 1 + CHAMBER.boost;
    return Math.round(d);
  }
  // from 到 to 这段时间的进账：按时间切开，进货有效的那一段 ×1.5（不看结算那一刻货还在不在）
  function incomeOf(p, from, to) {
    const base = dailyOf(p, to, true);
    let amt = base * (to - from) / DAY;
    if (p.stockUntil) {
      const a = Math.max(from, p.stockFrom || (p.stockUntil - STOCK_DAYS * DAY)), b = Math.min(to, p.stockUntil);
      if (b > a) amt += base * (STOCK_BOOST - 1) * (b - a) / DAY;
    }
    return Math.round(amt);
  }

  /* ---------------- 物品 ---------------- */
  function itemName(k) { return (D.CROPS[k] || GOODS[k] || OTHER[k] || {}).name || k; }
  function sellable(k) { return !!(D.CROPS[k] || GOODS[k]); }
  function tradable(k) { return !!((D.CROPS[k] && !D.CROPS[k].hidden) || GOODS[k] || k === 'fert'); }

  /* ---------------- 给前端的数据 ---------------- */
  function payload(me) {
    const d = db(), now = Date.now(), admin = !!(me && me.isAdmin);
    const out = {
      treasury: d.gov.treasury || 0,
      notices: d.notices.slice(0, 30),
      ledger: d.gov.ledger.slice(0, 40),
      tax: TAX, fertPrice: FERT_PRICE, stockDays: STOCK_DAYS, stockBoost: STOCK_BOOST,
      takeoverRule: TAKEOVER, bankRate: BANK_RATE, chamberRule: CHAMBER, hire: HIRE, reportDeposit: REPORT_DEPOSIT,
      goods: GOODS, recipes: RECIPES, items: Object.assign({}, OTHER),
      estate: d.estate.map((e) => ({ id: e.id, x: e.x, y: e.y, price: e.price, seller: nameOf(e.seller), mine: !!(me && e.seller === me.id), at: e.at })),
      takeovers: d.takeovers.filter((t) => t.state === 'open').map((t) => ({
        id: t.id, x: t.x, y: t.y, offer: t.offer, endsAt: t.endsAt, by: nameOf(t.by), owner: nameOf(t.owner),
        mineBy: !!(me && t.by === me.id), mineOwner: !!(me && t.owner === me.id)
      })),
      jobs: d.jobs.map((j) => ({ id: j.id, kind: j.kind, wage: j.wage, employer: nameOf(j.employer), worker: j.worker ? nameOf(j.worker) : null,
        mineEmployer: !!(me && j.employer === me.id), mineWorker: !!(me && j.worker === me.id), done: j.done || 0 })),
      chambers: d.chambers.map((c) => {
        const mine = !!(me && me.chamber === c.id), lead = !!(me && c.leader === me.id);
        const o = { id: c.id, name: c.name, leader: nameOf(c.leader), members: c.members.map(nameOf), size: c.members.length,
          fund: c.fund || 0, mine: mine, lead: lead, invited: !!(me && (c.invites || []).indexOf(me.id) > -1) };
        if (mine) {
          o.memberIds = c.members.slice();
          o.log = (c.log || []).slice(0, 15);
          // 会员的地正被收购：会长可以用公款守
          o.threats = d.takeovers.filter((t) => t.state === 'open' && c.members.indexOf(t.owner) > -1).map((t) => ({
            id: t.id, x: t.x, y: t.y, owner: nameOf(t.owner), by: nameOf(t.by), offer: t.offer, cost: Math.round(t.offer * TAKEOVER.defend), endsAt: t.endsAt }));
        }
        return o;
      })
    };
    if (me) {
      out.me = {
        bank: me.bank || 0, freeUsed: !!me.freeUsed, chamber: me.chamber || null,
        detainedUntil: detained(me) ? me.detainedUntil : 0, detainReason: detained(me) ? me.detainReason : '',
        shops: shopsOf(me).length,
        hire: me.hire || null, hireLast: me.hireLast || null,
        reports: d.reports.filter((r) => r.reporter === me.id).slice(0, 10).map((r) => ({ id: r.id, target: nameOf(r.target), status: r.status, at: r.at }))
      };
      // 我当工人：老板们能收的地
      const bosses = d.jobs.filter((j) => j.worker === me.id).map((j) => j.employer);
      out.me.workable = [];
      bosses.forEach((b) => {
        W.plotsOf(d.world, b).forEach((p) => {
          const job = d.jobs.find((j) => j.employer === b && j.worker === me.id && ((j.kind === 'farm' && p.crop) || (j.kind === 'shop' && p.kind === 'shop')));
          if (!job) return;
          if (job.kind === 'farm' && !(p.readyAt && p.readyAt <= now)) return;
          out.me.workable.push({ x: p.x, y: p.y, kind: job.kind, boss: nameOf(b), wage: job.wage });
        });
      });
    }
    if (admin) {
      out.admin = {
        reports: d.reports.filter((r) => r.status === 'open').map((r) => ({ id: r.id, reporter: nameOf(r.reporter), target: nameOf(r.target), x: r.x, y: r.y, at: r.at, note: r.note || '' })),
        detained: users().filter((u) => detained(u)).map((u) => ({ id: u.id, name: u.name, until: u.detainedUntil, reason: u.detainReason || '' })),
        users: users().filter((u) => u.claimed).map((u) => ({ id: u.id, name: u.name }))
      };
    }
    return out;
  }
  // 每块地上的 2.0 信息（挂牌、收购、保护期、化肥、进货、作坊）
  function plotExtra(v, spot) {
    if (!spot || !spot.owner) return v;
    const k = aIdx(spot), now = Date.now();
    const e = db().estate.find((x) => x.a === k);
    if (e) v.forSale = e.price;
    const t = db().takeovers.find((x) => x.a === k && x.state === 'open');
    if (t) { v.takeover = { offer: t.offer, endsAt: t.endsAt, by: nameOf(t.by) }; }
    if (spot.protectUntil && spot.protectUntil > now) v.protectUntil = spot.protectUntil;
    if (spot.fert) v.fert = true;
    if (spot.stockUntil && spot.stockUntil > now) v.stockUntil = spot.stockUntil;
    if (spot.kind === 'shop') v.daily = dailyOf(spot, now);
    if (spot.work && spot.work.length) v.work = spot.work.map((j) => ({ recipe: j.recipe, qty: j.qty, readyAt: j.readyAt }));
    v.value = valueOf(spot);
    v.residential = !!RESIDENTIAL[spot.shopType];
    return v;
  }

  /* ---------------- 接口 ---------------- */
  function route(req, res, p, method, me) {
    if (!p.startsWith('/api/g2/')) return false;
    const J = D.json, now = Date.now();
    const ok = (msg, extra) => J(res, 200, Object.assign({ ok: true, msg: msg, town: D.worldPayload(me), state: D.statePayload(me) }, extra || {}));
    const bad = (msg, code) => J(res, code || 400, { error: msg });
    const body = (fn) => D.withBody(req, res, (b) => { try { fn(b || {}); } catch (e) { console.error(e); bad('出错了，再试一次', 500); } });
    const admin = () => me.isAdmin;
    let m;

    /* ---- 公告（管理员） ---- */
    if (p === '/api/g2/notice' && method === 'POST') return body((b) => {
      if (!admin()) return bad('只有管理员能发公告', 403);
      const title = D.clean(b.title, 20), text = D.clean(b.body, 300);
      if (!title) return bad('标题不能空');
      notice(title, text, me.id, !!b.pinned);
      D.save(); ok('已发布');
    });
    if ((m = p.match(/^\/api\/g2\/notice\/([^/]+)$/)) && method === 'DELETE') {
      if (!admin()) return bad('只有管理员能删公告', 403);
      db().notices = db().notices.filter((n) => n.id !== m[1]);
      D.save(); return ok('已删除');
    }
    if ((m = p.match(/^\/api\/g2\/notice\/([^/]+)\/pin$/)) && method === 'POST') {
      if (!admin()) return bad('没有权限', 403);
      const n = db().notices.find((x) => x.id === m[1]);
      if (!n) return bad('公告不在了', 404);
      n.pinned = !n.pinned; D.save(); return ok(n.pinned ? '已置顶' : '已取消置顶');
    }

    /* ---- 财政拨款（管理员，只能花金库里有的） ---- */
    if (p === '/api/g2/grant' && method === 'POST') return body((b) => {
      if (!admin()) return bad('只有管理员能拨款', 403);
      const to = userOf(String(b.to || '')), amt = Math.floor(Number(b.amount) || 0), why = D.clean(b.reason, 40);
      if (!to) return bad('找不到这个人');
      if (amt < 1) return bad('金额至少 1');
      if (!why) return bad('写一下拨款用途');
      if (amt > (db().gov.treasury || 0)) return bad('金库只有 ' + (db().gov.treasury || 0) + '，不够');
      ledger('grant', -amt, '拨给 ' + to.name + '：' + why);
      to.gold = (to.gold || 0) + amt;
      notice('财政拨款', '拨给 ' + to.name + ' ' + amt + ' 金币：' + why, me.id, false);
      D.save(); ok('已拨款');
    });

    /* ---- 执法（管理员）：罚款、拘留、释放 ---- */
    if (p === '/api/g2/fine' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const u = userOf(String(b.to || '')), amt = Math.floor(Number(b.amount) || 0), why = D.clean(b.reason, 40);
      if (!u) return bad('找不到这个人');
      if (u.id === me.id) return bad('不能罚自己');
      if (amt < 1) return bad('金额至少 1');
      if (!why) return bad('写一下罚款理由');
      const f = fine(u, amt, why, me.id);
      D.save(); ok('罚了 ' + f);
    });
    if (p === '/api/g2/detain' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const u = userOf(String(b.to || '')), h = Math.floor(Number(b.hours) || 0), why = D.clean(b.reason, 40);
      if (!u) return bad('找不到这个人');
      if (u.id === me.id) return bad('不能拘留自己');
      if (h < 1 || h > 72) return bad('拘留 1 到 72 小时');
      if (!why) return bad('写一下拘留理由');
      detain(u, h, why, me.id);
      D.save(); ok('已拘留 ' + h + ' 小时');
    });
    if (p === '/api/g2/release' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const u = userOf(String(b.to || ''));
      if (!u || !detained(u)) return bad('这个人没被拘留');
      release(u, now);
      notice('执法公示', u.name + ' 提前释放', me.id, false);
      D.save(); ok('已释放');
    });

    /* ---- 举报罂粟 ---- */
    if (p === '/api/g2/report' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || !spot.owner) return bad('这块地没人');
      if (spot.owner === me.id) return bad('不能举报自己');
      const target = userOf(spot.owner);
      if (db().reports.some((r) => r.reporter === me.id && r.target === target.id && r.status === 'open')) return bad('你已经举报过他了，等核实');
      if ((me.gold || 0) < REPORT_DEPOSIT) return bad('举报要押 ' + REPORT_DEPOSIT + ' 金币');
      me.gold -= REPORT_DEPOSIT;
      const r = { id: D.uid('r_'), reporter: me.id, target: target.id, x: spot.x, y: spot.y, at: now, status: 'open' };
      db().reports.unshift(r);
      if (db().reports.length > 200) db().reports.length = 200;
      // 地里正长着罂粟：当场核实
      if (spot.crop === 'poppy') {
        punish(r, me.id);
        D.save(); return ok('核实了，' + target.name + ' 受罚，你拿到奖励');
      }
      r.note = target.poppyAt && now - target.poppyAt < DAY ? '最近卖过来历不明的东西' : '';
      D.save(); ok('已举报，等镇政府核实');
    });
    if ((m = p.match(/^\/api\/g2\/report\/([^/]+)$/)) && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const r = db().reports.find((x) => x.id === m[1] && x.status === 'open');
      if (!r) return bad('这条举报已处理', 404);
      if (b.ok) { punish(r, me.id); D.save(); return ok('已核实并处罚'); }
      r.status = 'rejected';
      ledger('fee', REPORT_DEPOSIT, '不实举报押金充公');
      D.save(); ok('已驳回，押金充公');
    });
    function punish(r, by) {
      const t = userOf(r.target), rep = userOf(r.reporter);
      r.status = 'done';
      if (!t) return;
      const spot = db().world.plots[W.index(r.x, r.y)];
      if (spot && spot.owner === t.id && spot.crop === 'poppy') { spot.crop = null; spot.plantedAt = 0; spot.readyAt = 0; }
      t.bag = t.bag || {};
      delete t.bag.poppy; delete t.bag.poppy_seed;
      const f = fine(t, Math.max(POPPY.fineMin, ((t.gold || 0) + (t.bank || 0)) * POPPY.fineRate), '种植罂粟', by);
      detain(t, POPPY.hours, '种植罂粟', by);
      if (rep) {
        const reward = Math.min(Math.round(f * POPPY.reward), db().gov.treasury || 0);
        rep.gold = (rep.gold || 0) + REPORT_DEPOSIT + reward;
        if (reward) ledger('reward', -reward, '举报奖励给 ' + rep.name);
      }
      db().reports.forEach((x) => {
        // 同一个人其他还开着的举报一起结了，押金退回
        if (x !== r && x.target === t.id && x.status === 'open') {
          x.status = 'done';
          const o = userOf(x.reporter); if (o) o.gold = (o.gold || 0) + REPORT_DEPOSIT;
        }
      });
    }

    /* ---- 钱庄 ---- */
    if (p === '/api/g2/bank' && method === 'POST') return body((b) => {
      bankInterest(me, now);
      const amt = Math.floor(Number(b.amount) || 0);
      if (amt < 1) return bad('金额至少 1');
      if (b.op === 'in') {
        if ((me.gold || 0) < amt) return bad('身上没这么多');
        me.gold -= amt; me.bank = (me.bank || 0) + amt;
        D.save(); return ok('存入 ' + amt);
      }
      if ((me.bank || 0) < amt) return bad('存款没这么多');
      me.bank -= amt; me.gold = (me.gold || 0) + amt;
      D.save(); ok('取出 ' + amt);
    });

    /* ---- 地产挂牌、买卖 ---- */
    if (p === '/api/g2/estate' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      const price = Math.floor(Number(b.price) || 0);
      if (price < 1 || price > 9999999) return bad('价格不对');
      const k = aIdx(spot);
      if (db().takeovers.some((t) => t.a === k && t.state === 'open')) return bad('这块地正被收购，先处理收购');
      const e = db().estate.find((x) => x.a === k);
      if (e) e.price = price;
      else db().estate.push({ id: D.uid('e_'), a: k, x: spot.x, y: spot.y, seller: me.id, price: price, at: now });
      D.townNote(me.name + ' 挂牌卖地，' + price + ' 金币');
      D.save(); ok('已挂牌');
    });
    if ((m = p.match(/^\/api\/g2\/estate\/([^/]+)\/buy$/)) && method === 'POST') {
      const e = db().estate.find((x) => x.id === m[1]);
      if (!e) return bad('已经卖掉或撤牌了', 404);
      if (e.seller === me.id) return bad('这是你自己的地');
      const spot = db().world.plots[e.a], seller = userOf(e.seller);
      if (!spot || !seller || spot.owner !== e.seller) { db().estate = db().estate.filter((x) => x !== e); D.save(); return bad('这块地已经不归他了', 404); }
      if ((me.gold || 0) < e.price) return bad('金币不够，还差 ' + (e.price - (me.gold || 0)));
      me.gold -= e.price;
      const t = tax('estate', e.price * TAX.estate, '地产成交税');
      seller.gold = (seller.gold || 0) + e.price - t;
      transfer(spot, me.id, e.price);
      D.townNote(me.name + ' 买下了 ' + seller.name + ' 的地，' + e.price + ' 金币');
      D.save(); return ok('买下了');
    }
    if ((m = p.match(/^\/api\/g2\/estate\/([^/]+)$/)) && method === 'DELETE') {
      const e = db().estate.find((x) => x.id === m[1]);
      if (!e) return bad('已经撤了', 404);
      if (e.seller !== me.id) return bad('只能撤自己的', 403);
      db().estate = db().estate.filter((x) => x !== e);
      D.save(); return ok('已撤牌');
    }

    /* ---- 强制收购 ---- */
    if (p === '/api/g2/takeover' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || !spot.owner) return bad('这块地没人，直接买');
      if (spot.owner === me.id) return bad('这是你自己的地');
      if (RESIDENTIAL[spot.shopType]) return bad('住宅不能强制收购');
      if (spot.protectUntil && spot.protectUntil > now) return bad('保护期内，' + Math.ceil((spot.protectUntil - now) / HOUR) + ' 小时后再来');
      const k = aIdx(spot);
      if (db().takeovers.some((t) => t.a === k && t.state === 'open')) return bad('已经有人在收这块地');
      if (db().takeovers.some((t) => t.by === me.id && t.state === 'open')) return bad('你同时只能收一块');
      const min = Math.ceil(valueOf(spot) * TAKEOVER.mult);
      const offer = Math.max(min, Math.floor(Number(b.offer) || 0));
      if ((me.gold || 0) < offer) return bad('至少要 ' + offer + '（估值的 1.5 倍），钱不够');
      me.gold -= offer;
      const owner = userOf(spot.owner);
      db().takeovers.push({ id: D.uid('t_'), a: k, x: spot.x, y: spot.y, by: me.id, owner: owner.id, offer: offer, at: now, endsAt: now + TAKEOVER.notice, state: 'open' });
      D.townNote(me.name + ' 要强制收购 ' + owner.name + ' 的地，出价 ' + offer + '，24 小时后成交');
      D.save(); ok('已发起，24 小时后成交');
    });
    if ((m = p.match(/^\/api\/g2\/takeover\/([^/]+)\/(accept|defend|cancel)$/)) && method === 'POST') return body((b) => {
      const t = db().takeovers.find((x) => x.id === m[1] && x.state === 'open');
      if (!t) return bad('收购已经结束', 404);
      const spot = db().world.plots[t.a], buyer = userOf(t.by), owner = userOf(t.owner);
      if (m[2] === 'cancel') {
        if (t.by !== me.id) return bad('只能撤自己发起的', 403);
        const fee = Math.round(t.offer * TAKEOVER.cancelFee);
        me.gold = (me.gold || 0) + t.offer - fee;
        if (fee) ledger('fee', fee, '撤销收购手续费');
        t.state = 'void';
        D.save(); return ok('已撤销，扣手续费 ' + fee);
      }
      if (t.owner !== me.id) return bad('这不是你的地', 403);
      if (m[2] === 'accept') {
        const tx = tax('estate', t.offer * TAX.estate, '收购成交税');
        me.gold = (me.gold || 0) + t.offer - tx;
        transfer(spot, buyer.id, t.offer);
        t.state = 'done';
        D.townNote(me.name + ' 把地卖给了 ' + buyer.name);
        D.save(); return ok('成交，到手 ' + (t.offer - tx));
      }
      // 守地：付出价的 30%，自己出（商会公款只有会长能动，见商会的 defend）
      const cost = Math.round(t.offer * TAKEOVER.defend);
      if ((me.gold || 0) < cost) return bad('守地要 ' + cost + '，钱不够');
      me.gold -= cost;
      defendDone(t, spot, owner, buyer, cost, '自己出钱');
      D.save(); ok('守住了，保护 7 天');
    });
    function defendDone(t, spot, owner, buyer, cost, who) {
      ledger('fee', cost, owner.name + ' 守地费');
      if (buyer) buyer.gold = (buyer.gold || 0) + t.offer;
      spot.protectUntil = now + TAKEOVER.protect;
      t.state = 'defended';
      D.townNote(owner.name + ' 守住了自己的地（' + who + '）');
    }

    /* ---- 改造用途 ---- */
    if (p === '/api/g2/convert' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.kind !== 'shop') return bad('这里还没盖房');
      const s = D.SHOPS[String(b.shop || '')];
      if (!s) return bad('没有这种房子');
      if (b.shop === spot.shopType) return bad('已经是' + s.name + '了');
      const n = spot.size || 1;
      if (s.min && n < s.min) return bad(s.name + '要 ' + s.min + ' 格以上');
      if ((spot.work || []).length) return bad('作坊里还有活没干完');
      if (openTakeover(spot)) return bad('正被收购，公示期间不能改造');
      const fee = Math.round(s.cost * n * 0.4);
      if ((me.gold || 0) < fee) return bad('改造费 ' + fee + '，钱不够');
      settlePendingTo(spot, me, '改造');
      me.gold -= fee;
      spot.shopType = String(b.shop);
      spot.lastSettle = now; spot.pending = 0; delete spot.stockUntil; delete spot.stockFrom;
      D.townNote(me.name + ' 把房子改成了' + s.name);
      D.save(); ok('改成' + s.name + '了');
    });

    /* ---- 进货 ---- */
    if (p === '/api/g2/stock' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.kind !== 'shop' || RESIDENTIAL[spot.shopType] || spot.shopType === 'workshop') return bad('只有铺子能进货');
      if (spot.stockUntil && spot.stockUntil - now > DAY) return bad('货还多，过两天再进');
      D.settleShop(spot, now);
      const cost = Math.round(D.baseDaily(spot) * 2);
      if ((me.gold || 0) < cost) return bad('进货要 ' + cost);
      me.gold -= cost;
      spot.stockFrom = now;
      spot.stockUntil = now + STOCK_DAYS * DAY;
      D.save(); ok('进货了，3 天收益 ×1.5');
    });

    /* ---- 化肥 ---- */
    if (p === '/api/g2/fert/buy' && method === 'POST') return body((b) => {
      const n = Math.max(1, Math.min(50, Math.floor(Number(b.qty) || 1)));
      const cost = n * FERT_PRICE;
      if ((me.gold || 0) < cost) return bad('要 ' + cost + ' 金币');
      me.gold -= cost;   // 化肥是外面进的，钱流出小镇（回收金币）
      me.bag = me.bag || {};
      me.bag.fert = (me.bag.fert || 0) + n;
      D.save(); ok('买了 ' + n + ' 袋化肥');
    });
    if (p === '/api/g2/fert/use' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (!spot.crop || !spot.readyAt) return bad('地里没长东西');
      if (spot.readyAt <= now) return bad('已经熟了');
      if (spot.fert) return bad('这茬已经施过肥');
      const need = spot.size || 1;
      if (((me.bag || {}).fert || 0) < need) return bad('要 ' + need + ' 袋化肥');
      me.bag.fert -= need; if (!me.bag.fert) delete me.bag.fert;
      spot.readyAt = now + Math.round((spot.readyAt - now) / 2);
      spot.fert = true;
      D.save(); ok('施肥了，快一半');
    });

    /* ---- 铲除 ---- */
    if (p === '/api/g2/uproot' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (!spot.crop) return bad('地里没东西');
      const nm = itemName(spot.crop);
      spot.crop = null; spot.plantedAt = 0; spot.readyAt = 0; delete spot.fert;
      D.save(); ok('铲掉了' + nm);
    });

    /* ---- 作坊加工 ---- */
    if (p === '/api/g2/workshop/start' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.shopType !== 'workshop') return bad('这里不是作坊');
      const r = RECIPES[String(b.recipe || '')];
      if (!r) return bad('没有这种做法');
      const qty = Math.max(1, Math.min(20, Math.floor(Number(b.qty) || 1)));
      spot.work = spot.work || [];
      if (spot.work.length >= (spot.size || 1)) return bad('作坊满了（' + (spot.size || 1) + ' 个位子）');
      me.bag = me.bag || {};
      for (const k in r.in) if ((me.bag[k] || 0) < r.in[k] * qty) return bad('原料不够：要 ' + r.in[k] * qty + ' 个' + itemName(k));
      for (const k in r.in) { me.bag[k] -= r.in[k] * qty; if (!me.bag[k]) delete me.bag[k]; }
      spot.work.push({ recipe: String(b.recipe), qty: qty, readyAt: now + r.time * qty });
      D.save(); ok('开工了');
    });
    if (p === '/api/g2/workshop/collect' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      const done = (spot.work || []).filter((j) => j.readyAt <= now);
      if (!done.length) return bad('还没做好');
      me.bag = me.bag || {};
      done.forEach((j) => { me.bag[j.recipe] = (me.bag[j.recipe] || 0) + j.qty; });
      spot.work = spot.work.filter((j) => j.readyAt > now);
      D.save(); ok('收到 ' + done.map((j) => j.qty + ' 个' + GOODS[j.recipe].name).join('、'));
    });

    /* ---- 批量（自己干，不收工钱） ---- */
    if (p === '/api/g2/batch' && method === 'POST') return body((b) => {
      const mine = W.plotsOf(db().world, me.id);
      const op = String(b.op || '');
      if (op === 'harvest') {
        const ready = mine.filter((q) => q.crop && D.CROPS[q.crop] && q.readyAt && q.readyAt <= now);
        if (!ready.length) return bad('没有熟的庄稼');
        const got = {};
        ready.forEach((q) => { const c = q.crop; got[c] = (got[c] || 0) + harvestOne(me, q); });
        D.save(); return ok('收了 ' + ready.length + ' 块地：' + Object.keys(got).map((k) => got[k] + ' 个' + itemName(k)).join('、'));
      }
      if (op === 'collect') {
        let net = 0, n = 0;
        mine.forEach((q) => { if (q.kind === 'shop') { const g = collectOne(me, q); if (g) { net += g; n++; } } });
        if (!n) return bad('铺子都还没进账');
        D.save(); return ok(n + ' 家铺子进账 ' + net + '（已扣 10% 税）');
      }
      if (op === 'plant') {
        const crop = String(b.crop || ''), c = D.CROPS[crop];
        if (!c || c.hidden) return bad('没有这种种子');
        const empty = mine.filter((q) => q.kind !== 'shop' && !q.crop && !openTakeover(q));
        if (!empty.length) return bad('没有空地');
        let n = 0, cost = 0;
        empty.sort((x, y) => (x.y - y.y) || (x.x - y.x)).forEach((q) => {
          const seed = c.seed * (q.size || 1);
          if ((me.gold || 0) < seed) return;
          me.gold -= seed; cost += seed; n++;
          plantOn(q, crop, now);
        });
        if (!n) return bad('买不起种子');
        D.save(); return ok('种了 ' + n + ' 块' + c.name + '，种子 ' + cost + (n < empty.length ? '，钱不够，还剩 ' + (empty.length - n) + ' 块空着' : ''));
      }
      if (op === 'fert') {
        const grow = mine.filter((q) => q.crop && q.readyAt > now && !q.fert);
        if (!grow.length) return bad('没有能施肥的地');
        const need = grow.reduce((a, q) => a + (q.size || 1), 0);
        me.bag = me.bag || {};
        const have = me.bag.fert || 0, buy = Math.max(0, need - have), cost = buy * FERT_PRICE;
        if ((me.gold || 0) < cost) return bad('化肥差 ' + buy + ' 袋，要 ' + cost + ' 金币');
        me.gold -= cost;   // 化肥是外面进的，钱流出小镇（回收金币）
        me.bag.fert = have + buy - need; if (!me.bag.fert) delete me.bag.fert;
        grow.forEach((q) => { q.readyAt = now + Math.round((q.readyAt - now) / 2); q.fert = true; });
        D.save(); return ok('给 ' + grow.length + ' 块地施了肥，用 ' + need + ' 袋' + (buy ? '（买了 ' + buy + ' 袋）' : ''));
      }
      bad('不知道要干什么');
    });

    /* ---- 系统托管：开关 ---- */
    if (p === '/api/g2/hire' && method === 'POST') return body((b) => {
      const h = me.hire || {};
      ['farm', 'shop', 'replant'].forEach((k) => { if (b[k] !== undefined) h[k] = !!b[k]; });
      if (!h.farm) h.replant = false;
      if (h.farm || h.shop) me.hire = h; else delete me.hire;
      D.save(); ok(h.farm || h.shop ? '托管已开' : '托管已关');
    });

    /* ---- 玩家招工 ---- */
    if (p === '/api/g2/jobs' && method === 'POST') return body((b) => {
      const kind = b.kind === 'shop' ? 'shop' : 'farm';
      const wage = Math.floor(Number(b.wage) || 0);
      if (wage < 1 || wage > 5000) return bad('工钱 1 到 5000');
      if (db().jobs.filter((j) => j.employer === me.id).length >= 3) return bad('最多同时招 3 个');
      db().jobs.push({ id: D.uid('j_'), employer: me.id, kind: kind, wage: wage, worker: null, at: now, done: 0 });
      D.townNote(me.name + ' 招工：' + (kind === 'farm' ? '帮收菜' : '帮收账') + '，每次 ' + wage);
      D.save(); ok('招工启事贴出去了');
    });
    if ((m = p.match(/^\/api\/g2\/jobs\/([^/]+)\/(take|quit|fire)$/)) && method === 'POST') {
      const j = db().jobs.find((x) => x.id === m[1]);
      if (!j) return bad('这份工没了', 404);
      if (m[2] === 'take') {
        if (j.employer === me.id) return bad('不能给自己打工');
        if (j.worker) return bad('已经有人干了');
        if (db().jobs.filter((x) => x.worker === me.id).length >= 3) return bad('最多同时打 3 份工');
        j.worker = me.id;
        D.townNote(me.name + ' 去给 ' + nameOf(j.employer) + ' 打工了');
      } else if (m[2] === 'quit') {
        if (j.worker !== me.id) return bad('你没干这份工');
        j.worker = null;
      } else {
        if (j.employer !== me.id) return bad('不是你的工', 403);
        j.worker = null;
      }
      D.save(); return ok(m[2] === 'take' ? '接下了' : '好了');
    }
    if ((m = p.match(/^\/api\/g2\/jobs\/([^/]+)$/)) && method === 'DELETE') {
      const j = db().jobs.find((x) => x.id === m[1]);
      if (!j || j.employer !== me.id) return bad('不是你的工', 403);
      db().jobs = db().jobs.filter((x) => x !== j);
      D.save(); return ok('撤了');
    }
    if (p === '/api/g2/work' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || !spot.owner) return bad('这块地没人');
      const boss = userOf(spot.owner);
      const kind = spot.kind === 'shop' ? 'shop' : 'farm';
      const j = db().jobs.find((x) => x.employer === boss.id && x.worker === me.id && x.kind === kind);
      if (!j) return bad('你没在这儿干活');
      if (detained(boss, now)) return bad('老板被拘留了，暂停营业');
      if ((boss.gold || 0) < j.wage) return bad('老板没钱付工钱了');
      let msg;
      if (kind === 'farm') {
        if (!spot.crop || !(spot.readyAt <= now)) return bad('还没熟');
        const got = harvestOne(boss, spot);
        msg = '帮 ' + boss.name + ' 收了 ' + got + ' 个';
      } else {
        const net = collectOne(boss, spot);
        if (!net) return bad('铺子还没进账');
        msg = '帮 ' + boss.name + ' 收了 ' + net + ' 金币';
      }
      boss.gold -= j.wage;
      me.gold = (me.gold || 0) + j.wage;
      j.done = (j.done || 0) + 1;
      D.save(); ok(msg + '，工钱 +' + j.wage);
    });

    /* ---- 商会 ---- */
    if (p === '/api/g2/chamber' && method === 'POST') return body((b) => {
      const op = String(b.op || '');
      const c = chamberOf(me);
      if (op === 'create') {
        if (c) return bad('你已经在商会里了');
        if (shopsOf(me).length < CHAMBER.minShops) return bad('要有 ' + CHAMBER.minShops + ' 家铺子才能建商会');
        const name = D.clean(b.name, 6);
        if (!name) return bad('起个名字');
        if (db().chambers.some((x) => x.name === name)) return bad('这个名字有人用了');
        if ((me.gold || 0) < CHAMBER.fee) return bad('建会费 ' + CHAMBER.fee);
        me.gold -= CHAMBER.fee;
        ledger('fee', CHAMBER.fee, '「' + name + '」建会费');
        const nc = { id: D.uid('c_'), name: name, leader: me.id, members: [me.id], invites: [], fund: 0, at: now };
        db().chambers.push(nc);
        me.chamber = nc.id;
        D.townNote(me.name + ' 成立了商会「' + name + '」');
        D.save(); return ok('商会成立了');
      }
      if (op === 'join') {
        if (c) return bad('先退出现在的商会');
        const t = db().chambers.find((x) => x.id === String(b.id || ''));
        if (!t || !(t.invites || []).includes(me.id)) return bad('没人邀请你');
        t.invites = t.invites.filter((x) => x !== me.id);
        t.members.push(me.id); me.chamber = t.id;
        D.townNote(me.name + ' 加入了商会「' + t.name + '」');
        D.save(); return ok('加入了');
      }
      if (!c) return bad('你不在商会里');
      if (op === 'leave') { leaveChamber(me); D.save(); return ok('退出了'); }
      if (op === 'donate') {
        const a = Math.floor(Number(b.amount) || 0);
        if (a < 1 || (me.gold || 0) < a) return bad('金额不对');
        me.gold -= a; c.fund = (c.fund || 0) + a;
        clog(c, me.name + ' 捐了 ' + a, a);
        D.save(); return ok('捐了 ' + a);
      }
      if (c.leader !== me.id) return bad('只有会长能做', 403);
      const to = userOf(String(b.to || ''));
      if (op === 'invite') {
        if (!to || to.id === me.id) return bad('找不到这个人');
        if (to.chamber === c.id) return bad('已经是会员了');
        c.invites = (c.invites || []).filter((x) => x !== to.id).concat(to.id);
        D.save(); return ok('邀请发出去了');
      }
      if (op === 'kick') {
        if (!to || to.chamber !== c.id || to.id === me.id) return bad('不是会员');
        leaveChamber(to, true);
        D.save(); return ok('请出去了');
      }
      if (op === 'pay') {
        const a = Math.floor(Number(b.amount) || 0);
        if (!to || to.chamber !== c.id) return bad('只能发给会员');
        if (to.id === me.id) return bad('会长不能给自己发公款');
        if (a < 1 || a > (c.fund || 0)) return bad('公款不够');
        c.fund -= a; to.gold = (to.gold || 0) + a;
        clog(c, '会长发给 ' + to.name + ' ' + a, -a);
        D.save(); return ok('发给 ' + to.name + ' ' + a);
      }
      // 会长用公款帮会员（或自己）守地
      if (op === 'defend') {
        const t = db().takeovers.find((x) => x.id === String(b.tid || '') && x.state === 'open');
        if (!t) return bad('收购已经结束');
        const owner = userOf(t.owner);
        if (!owner || owner.chamber !== c.id) return bad('只能帮会员守地');
        const spot = db().world.plots[t.a];
        const cost = Math.round(t.offer * TAKEOVER.defend);
        if ((c.fund || 0) < cost) return bad('公款不够，要 ' + cost);
        c.fund -= cost;
        clog(c, '公款帮 ' + owner.name + ' 守地 ' + cost, -cost);
        defendDone(t, spot, owner, userOf(t.by), cost, '商会「' + c.name + '」出钱');
        D.save(); return ok('用公款守住了');
      }
      // 解散：公款按人头平分给会员（会长不能独吞）
      if (op === 'disband') {
        const ms = c.members.map(userOf).filter(Boolean);
        const each = ms.length ? Math.floor((c.fund || 0) / ms.length) : 0;
        const rest = (c.fund || 0) - each * ms.length;
        ms.forEach((u) => { delete u.chamber; u.gold = (u.gold || 0) + each; });
        if (rest > 0) ledger('fee', rest, c.name + ' 解散，零头归公');
        db().chambers = db().chambers.filter((x) => x !== c);
        D.townNote('商会「' + c.name + '」解散了' + (each ? '，公款每人分 ' + each : ''));
        D.save(); return ok('解散了' + (each ? '，公款每人分 ' + each : ''));
      }
      bad('不知道要做什么');
    });

    return bad('not found', 404);
  }

  return {
    TAX, GOODS, RECIPES, OTHER, POPPY,
    migrate, tick, gate, payload, plotExtra, route, onReset, dropDeals, bankInterest, dailyOf, ledger, tax, settlePendingTo,
    itemName, sellable, tradable, detained, notice, remap, incomeOf, openTakeover, returnWork, RESIDENTIAL
  };
};
