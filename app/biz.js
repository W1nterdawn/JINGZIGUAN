'use strict';
/* 荆紫关 2.0 商业：建筑、经营用途、货架与客流、伙计、供货合同、合伙
 *
 * 土地决定位置和大小，建筑决定空间，经营用途决定怎么赚钱，三者分开：
 *   建筑：民房、院落、铺面、商楼、作坊、货栈（按格数有门槛，造价按格算）
 *   用途：住宅（瓦房、四合院）不产金币，是伙计住的地方、不能被强制收购；
 *        铺子（杂货铺、饭馆、咖啡馆、花店）靠卖货架上的东西赚钱；农资店把化肥卖给街坊；
 *        民宿接游客；作坊加工；货栈把货批发给外地客商。
 *
 * 铺子怎么赚钱：
 *   每家店有一份潜在客流（按地段，商铺扎堆的地方人更多），同类店在 300 米内会分走客人；
 *   定价越高客人越少；货架上有货才卖得出去，没货只剩一点零碎收入；
 *   每天有维护、人工开支；货架上的生鲜每天损耗一点，加工品不坏。
 *   货从哪来：自己种、在集市买、签供货合同、作坊加工，或者花钱从外面进口（几乎不赚钱，只是应急）。
 *
 * 伙计：地多了靠雇人干，不是免费按钮。伙计要住处（每格住宅住 1 个，四合院 1.5 个），按天发工钱。
 *   农工：按你交代的种植计划种地、把多余的货出口；店伙计：按经营计划补货上架、照作坊计划开工。
 *   计划内成熟自动收；计划外收菜、施肥、喂牲口、收账由玩家亲手来。
 * 供货合同：买家定好每天要多少、单价、几天，钱先押上；卖家签了以后每天自动从仓库交货。
 * 合伙：店主把铺子的一部分股份卖给街坊，收账时按股分钱；铺子卖掉时按股分卖价。
 */

const DAY = 86400000, HOUR = 3600000;

const BUILDINGS = {
  house: { name: '民房', min: 1, cost: 240, cap: 1, up: 1, uses: ['home'], desc: '一层瓦房' },
  yard: { name: '院落', min: 4, cost: 360, cap: 1, up: 1, uses: ['yard', 'inn'], desc: '四合院、民宿' },
  store: { name: '铺面', min: 1, cost: 480, cap: 1, up: 1, uses: ['grocery', 'diner', 'cafe', 'flower', 'farmshop'], desc: '临街门脸' },
  tower: { name: '商楼', min: 2, cost: 880, cap: 1.8, up: 1.5, uses: ['grocery', 'diner', 'cafe', 'flower', 'farmshop'], desc: '两层，货架和客人多八成' },
  workshop: { name: '作坊', min: 2, cost: 720, cap: 1, up: 1, uses: ['workshop'], desc: '加工农产品' },
  depot: { name: '货栈', min: 2, cost: 560, cap: 1, up: 1, uses: ['depot'], desc: '批发给外地客商' },
  coop: { name: '鸡舍', min: 1, cost: 250, cap: 1, up: 1, uses: ['coop'], desc: '喂玉米，下鸡蛋' },
  pigpen: { name: '猪圈', min: 2, cost: 350, cap: 1, up: 1, uses: ['pigpen'], desc: '可选蔬果喂养，出猪肉' },
  pond: { name: '鱼塘', min: 1, cost: 400, cap: 1, up: 1, uses: ['pond'], desc: '用白萝卜做青料，放鱼苗养鱼', field: true }
};
const FOOD = ['radish', 'tomato', 'corn', 'berry', 'melon', 'egg', 'pork', 'fish'];
const GOODS_ALL = ['pickle', 'ketchup', 'jam', 'juice'];
const isRanchUse = (k) => !!(USES_RANCH[k]);
const USES_RANCH = { coop: 1, pigpen: 1, pond: 1 };
// 每种饲料按「仓库整批数量、能喂的格次」计算；番茄是批量喂猪的默认饲料。
const PIG_FEEDS = { tomato: [1, 1], radish: [5, 1], corn: [2, 1], melon: [1, 10], berry: [1, 3] };
// demand：一格铺子、地段 1.0、没有同行时每天能卖掉的货值（按市价）；mult：售价相对市价的倍数（饭馆做成菜更值钱）
const USES = {
  home: { name: '瓦房', fit: 0, res: true, lodge: 1, kind: 'house', tone: '#dcccb0' },
  yard: { name: '四合院', fit: 100, res: true, lodge: 1.5, kind: 'house', tone: '#e0d3ba' },
  inn: { name: '民宿', fit: 300, demand: 110, mult: 1, upkeep: 10, kind: 'shop', tone: '#e8d6b4', tourist: true, sells: FOOD, shelf: 15 },
  grocery: { name: '杂货铺', fit: 200, demand: 400, mult: 1, upkeep: 10, kind: 'shop', tone: '#e6d2ab', sells: FOOD.concat(['chrys'], GOODS_ALL, ['lafish', 'lapork']), shelf: 60 },
  diner: { name: '饭馆', fit: 350, demand: 260, mult: 1.35, upkeep: 20, kind: 'shop', tone: '#e9cfae', sells: ['radish', 'tomato', 'corn', 'egg', 'pork', 'fish', 'pickle', 'ketchup', 'lafish', 'lapork'], shelf: 50 },
  cafe: { name: '咖啡馆', fit: 400, demand: 220, mult: 1.5, upkeep: 18, kind: 'shop', tone: '#cdb79b', sells: ['juice', 'jam', 'berry', 'melon'], shelf: 40 },
  flower: { name: '花店', fit: 250, demand: 200, mult: 1.3, upkeep: 10, kind: 'shop', tone: '#ecd0cb', sells: ['chrys', 'berry'], shelf: 50 },
  farmshop: { name: '农资店', fit: 250, upkeep: 8, kind: 'shop', tone: '#dcd3b0', sells: ['fert'], shelf: 200, players: true },
  workshop: { name: '作坊', fit: 0, upkeep: 6, kind: 'shop', tone: '#d9c4a0' },
  depot: { name: '货栈', fit: 0, demand: 500, mult: 1, upkeep: 10, kind: 'shop', tone: '#d6c7a6', sells: FOOD.concat(['chrys'], GOODS_ALL, ['lafish', 'lapork']), shelf: 150, wholesale: true },
  // 养殖：每格每一茬吃多少玉米、出什么、几小时；粪肥当化肥用
  coop: { name: '鸡舍', fit: 0, upkeep: 3, kind: 'shop', tone: '#e8dcc0', ranch: { feedItem: 'corn', feed: 1, out: 'egg', n: 3, hours: 3, manure: 0.5 } },
  pigpen: { name: '猪圈', fit: 0, upkeep: 4, kind: 'shop', tone: '#d9c4a0', ranch: { feedItem: 'tomato', feed: PIG_FEEDS.tomato[0], out: 'pork', n: 2, hours: 8, manure: 1 } },
  pond: { name: '鱼塘', fit: 0, upkeep: 3, kind: 'shop', tone: '#8fb8b0', ranch: { feedItem: 'radish', feed: 2, fry: 5, out: 'fish', n: 3, hours: 6 } }
};
// 旧数据里的房子：按用途配上建筑
const LEGACY_BLD = { home: 'house', yard: 'yard', grocery: 'store', flower: 'store', cafe: 'store', workshop: 'workshop' };
// 定价：零售价相对行情价（批发价）的倍数。平价加三成，和现实里零售的加价差不多
const PRICES = [{ k: 1, name: '薄利', m: 1.3 }, { k: 2, name: '平价', m: 1.5 }, { k: 3, name: '高价', m: 1.75 }, { k: 4, name: '暴利', m: 2.1 }];
const BIZ = {
  radius: 6,            // 同行竞争、商圈的范围（格，一格 50 米）
  overlap: 0.6,         // 同行之间客人重叠的程度（1 = 完全抢同一批客人）
  agglo: 0.12,          // 附近每多一家（不同行也算）客流 +12%，最多算 6 家
  idle: 0.08,           // 货架空了只剩这点零碎收入（占潜在客流）
  spoil: 0.03,          // 生鲜每天损耗
  fertImport: 9,        // 农资店进口化肥的批发价
  importRate: 1.0,      // 铺子进口货：按市价（几乎不赚钱，只是应急）
  convertCredit: 0.5,   // 改造换建筑：旧建筑抵一半
  maxPartner: 0.49
};
const STAFF = {
  farm: { name: '农工', wage: 30, cap: 8, desc: '按指定轮次种地并收获，多余的货按出口计划处理' },
  shop: { name: '店伙计', wage: 50, cap: 1, desc: '每格店面要一个店伙计，按经营计划补货、照作坊计划开工' }
};
const CONTRACT = { maxOpen: 5, maxDays: 14, missLimit: 2, tax: 0.05, openDays: 3, halfMiss: 0.5 };

module.exports = function (D) {
  // D: getDb, world(W), CROPS, G2() (延迟取：GOODS、tax、ledger、detained、fertPrice), uid, townNote, dateKey, save
  const W = D.world;
  const db = () => D.getDb();
  const userOf = (id) => db().users.find((u) => u.id === id);
  const nameOf = (id) => { const u = userOf(id); return u ? u.name : '已注销'; };
  const G = () => D.G2();
  const aIdx = (p) => W.index(p.x, p.y);

  /* ---------------- 物品的市价 ---------------- */
  const isFresh = (k) => !!D.CROPS[k];

  /* ---------------- 建筑 ---------------- */
  function bldOf(p) { return BUILDINGS[p.bld] || BUILDINGS[LEGACY_BLD[p.shopType]] || BUILDINGS.store; }
  function useOf(p) { return USES[p.shopType] || null; }
  function isRes(p) { const u = useOf(p); return !!(u && u.res); }
  function isComm(p) { const u = useOf(p); return !!(p.kind === 'shop' && u && !u.res && u.demand && !u.wholesale); }
  // 物价指数：盖房、装修、工钱、开支、种子、鱼苗都跟着它涨
  function cpi() { const E = D.Econ && D.Econ(); return (E && E.cpi) ? E.cpi() : 1; }
  // 给界面的配置：金额乘上物价指数
  function scaled(obj, keys) {
    const k = cpi(), out = {};
    Object.keys(obj).forEach((n) => { const o = Object.assign({}, obj[n]); keys.forEach((f) => { if (typeof o[f] === 'number') o[f] = Math.round(o[f] * k); }); out[n] = o; });
    return out;
  }
  function wageOf(role) { return Math.round(STAFF[role].wage * cpi()); }
  function buildCost(bldKey, useKey, n) {
    const b = BUILDINGS[bldKey], u = USES[useKey];
    return Math.round(((b ? b.cost : 0) + (u ? u.fit : 0)) * (n || 1) * cpi());
  }
  // 房子值多少（估值用）：建筑 + 装修 + 货架上的货
  function buildValue(p) {
    if (p.kind !== 'shop') return 0;
    const b = bldOf(p), u = useOf(p) || {}, n = p.size || 1;
    let v = (b.cost + (u.fit || 0)) * n;
    Object.keys(p.shelf || {}).forEach((k) => { v += (p.shelf[k] || 0) * ref(k); });
    return Math.round(v);
  }
  function shelfCap(p) {
    const u = useOf(p) || {};
    return Math.floor((u.shelf || 0) * (p.size || 1) * bldOf(p).cap);
  }
  function shelfCount(p) { return Object.keys(p.shelf || {}).reduce((a, k) => a + (p.shelf[k] || 0), 0); }
  function shelfValue(p) { return Object.keys(p.shelf || {}).reduce((a, k) => a + (p.shelf[k] || 0) * ref(k), 0); }
  // 玩家进店买一整批的价：行情 × 铺子定价档（货栈是批发，只加一成）
  function playerUnit(p, k) {
    const u = useOf(p) || {}, E = D.Econ();
    return Math.max(1, Math.round(E.price(k) * markupOf(p).m));
  }
  function markupOf(p) { if ((useOf(p) || {}).wholesale) return { k: 0, name: '批发价', m: 1.1 }; const lv = PRICES.find((x) => x.k === p.price2) || PRICES[1]; return lv; }

  // 旧房子补上建筑、货架字段（进货改成真货架，旧的进货加成作废）
  function migrate(d) {
    (d.world.plots || []).forEach((p) => {
      if (!p || !p.owner || p.kind !== 'shop' || !p.shopType) return;
      // 1.x 的房子：2.0 的账从升级这一刻算起（之前那段归 1.0，不按 2.0 的开支扣）
      if (!p.bld) { p.bld = LEGACY_BLD[p.shopType] || 'store'; p.lastSettle = Date.now(); }
      if (!p.shelf || typeof p.shelf !== 'object') p.shelf = {};
      if (!p.price2) p.price2 = 2;
      // 旧版货架有小数：取整，零头记进 carry
      Object.keys(p.shelf).forEach((k) => { const n = Math.floor(p.shelf[k] + 1e-9); if (n > 0) p.shelf[k] = n; else delete p.shelf[k]; });
      delete p.stockUntil; delete p.stockFrom;
    });
    // 不再自动补种：旧的「收完种什么」计划作废
    (d.world.plots || []).forEach((p) => { if (p && p.plan) delete p.plan; });
    (d.users || []).forEach((u) => {
      if (!Array.isArray(u.staff)) u.staff = [];
      if (typeof u.gold === 'number' && u.gold % 1) u.gold = Math.floor(u.gold);   // 金币只能是整数
      if (!u.staffPrefs) u.staffPrefs = { replant: true, fert: false, restock: true, collect: true, keep: 5 };
      delete u.hire;
    });
    if (!Array.isArray(d.contracts)) d.contracts = [];
    // 开镇公告：只发一次
    if (!d.v2Welcome && Array.isArray(d.notices)) {
      d.v2Welcome = Date.now();
      d.notices.unshift({ id: D.uid('n_'), title: '欢迎来到荆紫关', at: Date.now(), by: null, pinned: true,
        body: '一脚踏三省，丹江边的老镇。\n'
          + '每人 ' + (D.goldStart || 1000) + ' 金币起步：买地、种菜、开铺子，和街坊做邻居。' });
    }
  }

  /* ---------------- 客流 ---------------- */
  // 本轮结算用的铺子清单（同一时刻多次用到，缓存 2 秒）
  let shopCache = null, shopCacheAt = 0;
  function allShops() {
    const now = Date.now();
    if (shopCache && now - shopCacheAt < 2000) return shopCache;
    const world = db().world, out = [];
    (world.plots || []).forEach((p, i) => {
      if (!p || !p.owner || p.kind !== 'shop' || !p.shopType) return;
      if (world.part && world.part[i] >= 0 && world.part[i] !== i) return;
      out.push(p);
    });
    shopCache = out; shopCacheAt = now;
    return out;
  }
  function invalidate() { shopCache = null; }
  function chamberBoost(p) {
    const o = userOf(p.owner);
    if (!o || !o.chamber) return 1;
    const c = (db().chambers || []).find((x) => x.id === o.chamber);
    if (!c) return 1;
    return 1 + (c.hall != null ? 0.1 : 0.05);
  }
  // 客流、竞争都由市场引擎（econ.js）算；这里只是给界面和旧代码的估算
  function demandOf(p) {
    const est = D.Econ().estimate(p);
    if (!est) return null;
    return { pot: est.gross, daily: est.gross, comp: est.share / 100, rivals: est.rivals, near: 0, cost: est.cost, pool: est.pool, loc: est.loc, heat: est.heat, district: est.district };
  }
  function upkeepOf(p) {
    const u = useOf(p);
    if (!u || u.res) return 0;
    // 大铺子每格开支递减（一个掌柜管得过来）：8 格约是 1 格的 5.9 倍
    return Math.round((u.upkeep || 0) * Math.pow(p.size || 1, 0.85) * bldOf(p).up * cpi());
  }
  // 满货时一天大概能赚多少：营业额 − 进货成本（按行情价）− 营业税 − 开支（给界面看）
  function estDaily(p) {
    const u = useOf(p);
    if (!u || u.res) return 0;
    const est = D.Econ().estimate(p);
    if (!est) return -upkeepOf(p);
    return Math.round(est.gross * (1 - G().TAX.shop) - est.cost - est.upkeep);
  }

  /* ---------------- 结算：交给市场引擎（全镇一起算：客人在各家店之间挑） ---------------- */
  function settle(p, now) {
    if (!p || p.kind !== 'shop' || !p.shopType) return;
    const u = useOf(p);
    if (!u) return;
    if (u.res) { p.lastSettle = now; return; }
    return D.Econ().run(now);
  }
  function ref(k) { return D.Econ().price(k); }

  /* ---------------- 收账：交税、按股分给合伙人 ---------------- */
  function collect(owner, p, why, receipt) {
    settle(p, Date.now());
    const got = Math.floor(p.pending || 0);
    if (got <= 0 || !owner) return 0;
    p.pending -= got;
    if (receipt) receipt.collected = got;
    delete p.reclaimAt;
    const t = G().tax('shop', got * G().TAX.shop, owner.name + ' 的' + (p.title || (useOf(p) || {}).name || '铺子') + (why ? why : '营业税'), owner);
    let net = got - t;
    const market = D.Stock && D.Stock().marketFor(p);
    if (market) net = D.Stock().dividends(market, net);
    (p.partners || []).forEach((s) => {
      const u = userOf(s.uid);
      if (!u) return;
      const share = Math.floor((got - t) * s.pct);
      u.gold = (u.gold || 0) + share; G().book(u, 'in', 'shop', share);
      net -= share;
      s.paid = (s.paid || 0) + share;
    });
    owner.gold = (owner.gold || 0) + net; G().book(owner, 'in', 'shop', net, (p.title || (useOf(p) || {}).name || '铺子') + ' 收账');
    return net;
  }

  /* ---------------- 货架 ---------------- */
  function canSell(p, k) { const u = useOf(p); return !!(u && u.sells && u.sells.indexOf(k) > -1); }
  // 从 who 的仓库往货架上放（最多放满）
  // 货架还能放多少：上限 − 货架上的 − 进口在路上的（进口下单时已经占了位子，到货时直接上架）
  function freeRoom(p) {
    const onWay = (p.imports || []).reduce((a, im) => a + (im.n || 0), 0);
    return Math.max(0, Math.floor(shelfCap(p) - shelfCount(p) - onWay));
  }
  function stockFrom(who, p, k, qty) {
    if (!canSell(p, k)) return 0;
    const settled = settle(p, Date.now());
    who.bag = who.bag || {};
    const room = freeRoom(p);
    const n = Math.max(0, Math.min(qty, who.bag[k] || 0, room));
    if (!n) {
      if (settled) D.save();
      return 0;
    }
    who.bag[k] -= n; if (!who.bag[k]) delete who.bag[k];
    p.shelf = p.shelf || {};
    p.shelf[k] = (p.shelf[k] || 0) + n;
    delete p.reclaimAt;
    return n;
  }
  // 货架上的东西退回仓库（改造、过户、拆房时）
  function unshelf(p, to) {
    if (!p.shelf) return;
    to = to || userOf(p.owner);
    if (to) {
      to.bag = to.bag || {};
      Object.keys(p.shelf).forEach((k) => { const n = Math.floor(p.shelf[k]); if (n > 0) to.bag[k] = (to.bag[k] || 0) + n; });
    }
    p.shelf = {};
  }

  /* ---------------- 伙计 ---------------- */
  function lodging(u) {
    let n = 0;
    W.plotsOf(db().world, u.id).forEach((p) => { const us = useOf(p); if (p.kind === 'shop' && us && us.res) n += (p.size || 1) * us.lodge; });
    return Math.floor(n);
  }
  // 街坊伙计（s.who = 接单的玩家）：活和系统伙计一样，住自己家不占住处，工钱按招工单上的日薪
  function staffWage(s) { return s.who ? (s.wage || wageOf(s.role)) : wageOf(s.role); }
  function sysStaff(u) { return (u.staff || []).filter((s) => !s.who); }
  function payWages(u, now) {
    const dk = D.dateKey(now), yk = D.dateKey(now - 86400000);
    if (!u.staff || !u.staff.length || u.staffPaid === dk) return false;
    u.staffPaid = dk;
    // 住处不够（拆了房、地被收走）：多出来的系统伙计先走人、不再付今天的工钱；街坊伙计住自己家，不受影响
    const room = lodging(u);
    const keep = [];
    let gone = 0, sys = 0, over = 0;
    u.staff.forEach((s) => {
      if (!s.who) { if (sys >= room) { over++; return; } sys++; }
      if (s.who) {
        const w = (db().users || []).find((x) => x.id === s.who);
        if (!w) return;
        if (s.paidDay === dk) { keep.push(s); return; }
        // 招工单上写的天数按「付过几天工钱」算（接单那天算第一天）
        if (!(s.left > 0)) { D.townNote(w.name + ' 给 ' + u.name + ' 帮工期满'); return; }
        const pay = staffWage(s);
        if ((u.gold || 0) < pay) { D.townNote(u.name + ' 发不起工钱，' + w.name + ' 不干了'); return; }
        u.gold -= pay; G().book(u, 'out', 'wage', pay, '街坊' + STAFF[s.role].name + '工钱');
        s.paidDay = dk; s.left--;
        // 接单的人昨天或今天上过线才拿到；没来的那天工钱归系统，活照干
        if (w.activeDay && w.activeDay >= yk) { w.gold = (w.gold || 0) + pay; G().book(w, 'in', 'wage', pay, '帮 ' + u.name + ' 干活'); s.got = (s.got || 0) + pay; }
        else s.missed = (s.missed || 0) + 1;
        keep.push(s);
        return;
      }
      const w = wageOf(s.role);
      if ((u.gold || 0) >= w) { u.gold -= w; G().book(u, 'out', 'wage', w, STAFF[s.role].name + '工钱'); keep.push(s); } else gone++;
    });
    u.staff = keep;
    if (over || gone) D.townNote(u.name + ' 发不起工钱或没地方住，走了 ' + (over + gone) + ' 个伙计');
    return true;
  }
  function staffReserve(u) {
    return Math.max(Number((u.staffPrefs || {}).reserve) || 0, 2 * u.staff.reduce((a, s) => a + staffWage(s), 0));
  }

  function activeFarmOrders(plots, capacity) {
    return plots.filter((q) => q.kind !== 'shop' && q.order && D.CROPS[q.order]).slice(0, capacity);
  }

  // 下达任务和定时巡检共用同一套收种、扣款和轮次规则。
  function runFarmOrder(u, q, reserve, log, now) {
    if (q.sealedUntil > now) return;
    if (q.crop) {
      if (!(q.readyAt > 0 && q.readyAt <= now)) return;
      G().harvestOne(u, q);
      log.harvest = (log.harvest || 0) + 1;
    }
    if (q.orderGrowing) G().finishFarmRound(q);
    if (!q.order) return;
    const crop = D.CROPS[q.order];
    const seed = Math.round(crop.seed * (q.size || 1) * cpi());
    if (!((u.gold || 0) - seed >= reserve)) {
      log.skipCash = (log.skipCash || 0) + 1;
      return;
    }
    u.gold -= seed;
    G().book(u, 'out', 'seed', seed, '农工种' + crop.name);
    G().plantOn(q, q.order, now);
    q.orderLeft = Math.max(0, (q.orderLeft == null ? 1 : q.orderLeft) - 1);
    q.orderGrowing = true;
    log.plant++;
  }

  let lastRun = 0;
  function runStaff(now, every) {
    if (now - lastRun < every) return false;
    lastRun = now;
    let any = false;
    db().users.forEach((u) => {
      if (!u.staff || !u.staff.length) return;
      if (payWages(u, now)) any = true;
      if (!u.staff.length) return;   // 店主被拘留时伙计照常干活
      const pr = u.staffPrefs || {};
      const farms = u.staff.filter((s) => s.role === 'farm').length * STAFF.farm.cap;
      const shops = u.staff.filter((s) => s.role === 'shop').length * STAFF.shop.cap;
      const mine = W.plotsOf(db().world, u.id);
      const log = { at: now, plant: 0, stock: 0 };
      const reserve = staffReserve(u);
      // 名额由整个计划占用；在长、缺钱、查封都不让其他田轮流顶上。
      activeFarmOrders(mine, farms).forEach((q) => runFarmOrder(u, q, reserve, log, now));
      if (farms && u.sellPlan && u.sellPlan.on) runSellPlan(u, log, now);
      if (shops) {
        // 店伙计只管铺子、货栈、作坊；只执行经营计划、作坊计划。每格店面占一个名额，容量不够的本轮跳过（不排队）。
        let left = shops;
        mine.filter((q) => q.kind === 'shop' && !isRes(q) && !isRanch(q) && !(q.sealedUntil > now)).forEach((q) => {
          const us = useOf(q);
          const busy = (q.bplan && us.sells) || (q.shopType === 'workshop' && q.wplan);
          if (!busy) return;
          const need = q.size || 1;
          if (need > left) return;
          left -= need;
          if (q.bplan && us.sells) runShopPlan(u, q, us, pr, reserve, log, now);
          if (q.shopType === 'workshop' && q.wplan) runWorkshopPlan(u, q, log, now);
        });
      }
      if (log.harvest || log.plant || log.stock || log.buy || log.imp || log.sold || log.made || log.price) { u.staffLast = log; any = true; }
    });
    return any;
  }

  function takeOwnFert(u, mine, qty, now) {
    let left = qty;
    for (const s of mine) {
      if (!left) break;
      if (s.kind !== 'shop' || s.shopType !== 'farmshop' || s.sealedUntil > now) continue;
      const n = Math.min(left, Math.floor((s.shelf || {}).fert || 0));
      if (n <= 0) continue;
      s.shelf.fert -= n;
      if (!s.shelf.fert) delete s.shelf.fert;
      u.bag.fert = (u.bag.fert || 0) + n;
      left -= n;
    }
    return qty - left;
  }

  /* ---------------- 经营计划（店伙计、农工照着办） ---------------- */
  // 铺子货单：每样货保持多少；不够先从仓库补，再去集市找不贵的，不足就停止；可以自动调价
  function runShopPlan(u, q, us, pr, reserve, log, now) {
    const E = D.Econ(), bp = q.bplan, items = bp.items || {};
    u.bag = u.bag || {};
    Object.keys(items).forEach((k) => {
      if (!canSell(q, k)) return;
      const target = Math.max(0, Math.floor(items[k] || 0));
      const onWay = (q.imports || []).filter((im) => im.k === k).reduce((a, im) => a + im.n, 0);
      const onWayAll = (q.imports || []).reduce((a, im) => a + im.n, 0);
      const room = Math.floor(shelfCap(q) - shelfCount(q) - onWayAll);   // 货架放不下就别进，买回来也只能堆仓库
      let need = Math.min(target - ((q.shelf || {})[k] || 0) - onWay, room);
      if (need <= 0) return;
      // 1. 自家仓库（口粮留几份）
      const keep = FOOD.indexOf(k) > -1 ? (pr.keep || 0) : 0;
      const fromBag = Math.max(0, Math.min(need, (u.bag[k] || 0) - keep));
      if (fromBag) { const n = stockFrom(u, q, k, fromBag); log.stock += n; need -= n; }
      // 2. 集市：不贵于行情的 X%，便宜的先买；买完留够底钱
      if (need > 0 && bp.market > 0 && D.marketTrade) {
        const cap = E.price(k) * bp.market / 100;
        const orders = (db().market || []).filter((m) => m.crop === k && m.sellerId !== u.id && m.price <= cap).sort((a, b) => a.price - b.price);
        for (const o of orders) {
          if (need <= 0) break;
          const afford = Math.floor(((u.gold || 0) - reserve) / o.price);
          const n = Math.min(need, o.qty, afford);
          if (n <= 0) break;
          const got = D.marketTrade(u, o, n);
          if (got) { log.buy = (log.buy || 0) + got; const put = stockFrom(u, q, k, got); log.stock += put; need -= put; }
        }
      }
      // 缺货到此停止；系统进口只能由玩家主动购买。
    });
    // 自动定价：每 6 小时看一次；计划里的货有一样快卖空就涨一档，全满着又 6 小时没卖出去就降一档
    if (bp.price === 'auto' && isComm(q) && !(q.priceAt > now - 6 * HOUR)) {
      const ks = Object.keys(items).filter((k) => items[k] > 0 && canSell(q, k));
      if (ks.length) {
        const low = ks.some((k) => ((q.shelf || {})[k] || 0) < items[k] * 0.3);
        const full = ks.every((k) => ((q.shelf || {})[k] || 0) >= items[k] * 0.9);
        const sold = (q.sales || []).some((x) => x.t > now - 6 * HOUR);
        const lv = q.price2 || 2;
        if (low && lv < 3) { q.price2 = lv + 1; log.price = (log.price || 0) + 1; }
        else if (full && !sold && lv > 1) { q.price2 = lv - 1; log.price = (log.price || 0) + 1; }
        q.priceAt = now;
      }
    }
  }
  // 作坊生产计划：有原料、位子空着就开一批；做的东西全镇过剩了就先停
  function runWorkshopPlan(u, q, log, now) {
    const r = G().RECIPES[q.wplan.recipe];
    u.bag = u.bag || {};
    const ready = (q.work || []).filter((j) => j.readyAt <= now);
    if (ready.length) {
      ready.forEach((j) => { u.bag[j.recipe] = (u.bag[j.recipe] || 0) + (j.out || j.qty); });
      q.work = q.work.filter((j) => j.readyAt > now);
      log.made = (log.made || 0) + ready.reduce((a, j) => a + (j.out || j.qty), 0);
    }
    if (!r || r.illegal) return;
    if (q.wplan.stopGlut !== false && D.Econ().glut(q.wplan.recipe)) return;
    const per = Math.max(1, Math.min(20, Math.floor(q.wplan.qty || 1)));
    while ((q.work || []).length < (q.size || 1) && Object.keys(r.in).every((k) => (u.bag[k] || 0) >= r.in[k] * per)) {
      Object.keys(r.in).forEach((k) => { u.bag[k] -= r.in[k] * per; if (!u.bag[k]) delete u.bag[k]; });
      q.work = q.work || [];
      delete q.reclaimAt;
      q.work.push({ recipe: q.wplan.recipe, qty: per, out: per * (r.out || 1), readyAt: now + r.time * per });
    }
  }
  // 仓库余货出口：每样留够全镇 N 天的量，多的在出口价不低于行情 X% 时卖，卖到这个价就停（每小时最多一次）
  function runSellPlan(u, log, now) {
    const sp = u.sellPlan, E = D.Econ();
    if (u.sellAt > now - HOUR) return;
    u.sellAt = now;
    const dw = (E.state().stat || {}).dayWant || {};
    Object.keys(u.bag || {}).forEach((k) => {
      const it = E.ITEMS[k];
      if (!it || it.noRetail || it.contraband || !(u.bag[k] > 0)) return;
      const keep = Math.ceil(Math.max(1, (dw[k] || 0) / Math.max(1, E.price(k))) * Math.max(0, sp.keepDays == null ? 2 : sp.keepDays));
      const surplus = (u.bag[k] || 0) - keep;
      if (surplus <= 0) return;
      const floor = E.price(k) * Math.max(10, Math.min(100, sp.minPct || 50)) / 100;
      const n = E.stationQtyAt(k, surplus, floor, now, u.id);
      if (n <= 0) return;
      const r = E.stationSell(k, n, now, u.id);
      if (!r.n) return;
      u.bag[k] -= r.n; if (!u.bag[k]) delete u.bag[k];
      const rate = G().FARM_ITEMS[k] ? G().TAX.farm : G().GOODS[k] ? G().TAX.goods : G().TAX.market;
      const tx = G().tax('market', r.gold * rate + (r.over || 0) * Math.max(0, E.ECON.expTaxOut - rate), u.name + ' 出口的税', u);
      u.gold = (u.gold || 0) + r.gold - tx; G().book(u, 'in', 'station', r.gold - tx);
      log.sold = (log.sold || 0) + r.n;
    });
  }

  /* ---------------- 养殖：喂、收 ---------------- */
  function isRanch(p) { return p.kind === 'shop' && !!USES_RANCH[p.shopType]; }
  function ranchFeedOptions(u, p, r) {
    const pig = p.shopType === 'pigpen', size = p.size || 1, bag = u.bag || {};
    const reserve = pig ? Math.max(0, Math.floor(u.pigFeed || 0)) : 0;
    const saved = Math.min(reserve, size), need = size - saved, fry = Math.round((r.fry || 0) * size * cpi());
    const choices = pig ? PIG_FEEDS : { [r.feedItem]: [r.feed, 1] };
    return Object.entries(choices).map(([item, [qtyPer, cellsPer]]) => {
      const groups = Math.ceil(need / cellsPer), qty = groups * qtyPer;
      const have = Math.max(0, Math.floor(bag[item] || 0)), missing = Math.max(0, qty - have);
      const buy = missing ? null : 0; // 缺料只提示，不自动购买
      return { item, qty, have, missing, buy, fry, saved, remaining: reserve - saved + groups * cellsPer - need };
    });
  }
  // 先验足库存和金币；不足时整茬不动，切好的猪饲料留给下一茬。
  function ranchFeed(u, p, now, item, allowSubstitute) {
    const r = (USES[p.shopType] || {}).ranch;
    if (!r) return '这里不是养殖的地方';
    if (p.readyAt) return '这一茬还没出栏';
    const options = ranchFeedOptions(u, p, r);
    let q = options.find((o) => o.item === (item || r.feedItem));
    if (!q) return '这里不能喂这种饲料';
    if (allowSubstitute && q.missing) q = options.find((o) => !o.missing) || q;
    const name = G().itemName(q.item), unit = G().unitOf(q.item);
    if (q.buy === null) return '仓库' + name + '不足，还差 ' + q.missing + ' ' + unit;
    const cost = q.buy + q.fry;
    if (cost > 0 && (u.gold || 0) < cost) return (q.buy ? '补购' + name + ' ' + q.buy + ' 金币' : '') + (q.fry ? (q.buy ? '，' : '') + '鱼苗 ' + q.fry + ' 金币' : '') + '，钱不够';
    const used = q.qty - q.missing;
    if (used) { u.bag[q.item] -= used; if (!u.bag[q.item]) delete u.bag[q.item]; }
    if (p.shopType === 'pigpen') { if (q.remaining) u.pigFeed = q.remaining; else delete u.pigFeed; }
    if (cost) { u.gold -= cost; G().book(u, 'out', 'feed', cost); }
    p.readyAt = now + r.hours * HOUR;
    p.fedAt = now;
    delete p.reclaimAt;
    return true;
  }
  // 拆养殖、改造养殖前：熟了先收；还在长就不让动（和作坊有活没干完一样），免得新建筑接上旧的出栏时间
  function ranchClear(u, p, now) {
    if (isRanch(p) && p.readyAt) {
      if (p.readyAt > now) return '这一茬还没出栏（还差 ' + Math.ceil((p.readyAt - now) / 60000) + ' 分钟），出栏收了再动';
      ranchCollect(u, p);
    }
    p.readyAt = 0; delete p.fedAt;
    return true;
  }
  // 进口在路上的货：拆房或改成卖不了它的用途时直接进仓库（钱已经付了）
  function importsHome(u, p, keepFn) {
    if (!p.imports || !p.imports.length) return;
    const stay = [];
    p.imports.forEach((im) => { if (keepFn && keepFn(im.k)) stay.push(im); else { u.bag = u.bag || {}; u.bag[im.k] = (u.bag[im.k] || 0) + im.n; } });
    if (stay.length) p.imports = stay; else delete p.imports;
  }
  function ranchCollect(u, p) {
    const r = (USES[p.shopType] || {}).ranch;
    const n = p.size || 1, got = r.n * n, manure = Math.floor((r.manure || 0) * n);
    u.bag = u.bag || {};
    u.bag[r.out] = (u.bag[r.out] || 0) + got;
    if (manure) u.bag.fert = (u.bag.fert || 0) + manure;
    p.readyAt = 0;
    return { got: got, out: r.out, manure: manure };
  }
  // 跟着行情挑每小时最赚钱的作物（种子钱算进去）
  function bestCrop(q) {
    const E = D.Econ();
    let best = null, bv = 0;
    Object.keys(D.CROPS).forEach((k) => {
      const c = D.CROPS[k];
      if (c.hidden || !E.ITEMS[k] || E.ITEMS[k].monopoly || E.glut(k)) return;
      const v = (E.price(k) * 0.9 - c.seed * cpi()) / (c.grow / HOUR);
      if (v > bv) { bv = v; best = k; }
    });
    return best;
  }

  /* ---------------- 供货合同 ---------------- */
  function sameHall(a, b) {
    const ua = userOf(a), ub = userOf(b);
    if (!ua || !ub || !ua.chamber || ua.chamber !== ub.chamber) return false;
    const c = (db().chambers || []).find((x) => x.id === ua.chamber);
    return !!(c && c.hall != null);
  }
  function deliver(c, now) {
    const buyer = userOf(c.buyer), seller = userOf(c.seller);
    if (!buyer || !seller) { endContract(c, '有一方不在了'); return; }
    // 卖家被拘留：这天停交货，不算违约，合同往后顺延一天
    if (G().detained(seller, now)) { c.nextAt = (c.nextAt || now) + DAY; c.paused = (c.paused || 0) + 1; return; }
    seller.bag = seller.bag || {};
    const n = Math.min(c.qty, Math.floor(seller.bag[c.item] || 0));
    const money = c.qty * c.price;
    c.escrow -= money;
    if (n > 0) {
      seller.bag[c.item] -= n; if (!seller.bag[c.item]) delete seller.bag[c.item];
      const pay = n * c.price;
      const tx = sameHall(c.buyer, c.seller) ? 0 : G().tax('market', pay * G().tradeRate(c.item), '供货合同成交税', seller);
      seller.gold = (seller.gold || 0) + pay - tx; G().book(seller, 'in', 'contract', pay - tx, nameOf(c.buyer) + ' 的合同 ' + n + ' ' + G().unitOf(c.item) + G().itemName(c.item));
      // 玩家之间的钱（内循环）：按实际成交算，押金不算
      if (D.Econ && D.Econ().flowAdd) D.Econ().flowAdd('inner', pay);
      // 送到指定的铺子，放不下的进买家仓库
      let left = n;
      if (c.shop != null) {
        const p = db().world.plots[c.shop];
        if (p && p.owner === c.buyer && p.kind === 'shop' && canSell(p, c.item)) {
          const put = Math.min(left, freeRoom(p));
          if (put) {
            settle(p, now);
            p.shelf = p.shelf || {};
            p.shelf[c.item] = (p.shelf[c.item] || 0) + put;
            delete p.reclaimAt;
            left -= put;
          }
        }
      }
      if (left) { buyer.bag = buyer.bag || {}; buyer.bag[c.item] = (buyer.bag[c.item] || 0) + left; }
      // 没交够的那部分钱退给买家
      const back = (c.qty - n) * c.price;
      if (back > 0) { buyer.gold = (buyer.gold || 0) + back; G().book(buyer, 'in', 'deposit', back, G().itemName(c.item) + '合同没交够，退押金'); }
      c.delivered = (c.delivered || 0) + n;
      if (n < c.qty) c.short = (c.short || 0) + 1;
      // 交不到一半也算这天没交上
      if (n < c.qty * CONTRACT.halfMiss) c.miss = (c.miss || 0) + 1; else c.miss = 0;
    } else {
      buyer.gold = (buyer.gold || 0) + money; G().book(buyer, 'in', 'deposit', money, G().itemName(c.item) + '合同没交货，退押金');
      c.miss = (c.miss || 0) + 1;
    }
    c.left -= 1;
    c.nextAt = (c.nextAt || now) + DAY;
    if (c.left <= 0) endContract(c, '交货期数已结清');
    else if ((c.miss || 0) >= CONTRACT.missLimit) endContract(c, '连续 ' + CONTRACT.missLimit + ' 天没交够一半');
  }
  function endContract(c, why) {
    const buyer = userOf(c.buyer);
    if (buyer && c.escrow > 0) { buyer.gold = (buyer.gold || 0) + c.escrow; G().book(buyer, 'in', 'deposit', c.escrow, G().itemName(c.item) + '合同结束（' + why + '），退押金'); }
    c.escrow = 0;
    c.state = 'done';
    c.endWhy = why;
    c.endAt = Date.now();
  }
  function tickContracts(now) {
    let any = false;
    db().contracts.forEach((c) => {
      // 挂出 3 天没人签：自动撤单，押金退回
      if (c.state === 'open' && now - (c.at || now) > CONTRACT.openDays * DAY) { endContract(c, CONTRACT.openDays + ' 天没人签，自动撤了'); any = true; return; }
      // 没人上线的那几天也要逐天交货，不跳过
      let guard = 0;
      while (c.state === 'active' && c.nextAt <= now && guard++ < 30) { deliver(c, c.nextAt); any = true; }
    });
    // 只留最近 40 条结束的
    const cs = db().contracts;
    if (cs.length > 60) db().contracts = cs.filter((c) => c.state !== 'done').concat(cs.filter((c) => c.state === 'done').slice(-40));
    return any;
  }

  /* ---------------- 合伙 ---------------- */
  function partnerPct(p) { return (p.partners || []).reduce((a, s) => a + s.pct, 0); }
  // 铺子卖掉 / 被收购：合伙人按股分卖价
  function payPartnersOnSale(p, price, seller) {
    let paid = 0;
    (p.partners || []).forEach((s) => {
      const u = userOf(s.uid);
      const share = Math.floor(price * s.pct);
      if (u) { u.gold = (u.gold || 0) + share; G().book(u, 'in', 'partner', share, '卖铺分款'); paid += share; }
    });
    if (seller && paid) {
      seller.gold -= paid;
      G().book(seller, 'out', 'partner', paid, '卖铺分给合伙人');
    }
    delete p.partners;
    return paid;
  }

  /* ---------------- 给前端的数据 ---------------- */
  function view(v, p, meId) {
    if (p && p.owner === meId && p.order) {
      v.order = p.order;
      v.orderRounds = (p.orderLeft == null ? 1 : p.orderLeft) + (p.orderGrowing ? 1 : 0);
      v.orderGrowing = !!p.orderGrowing;
    }
    if (p && p.owner === meId && p.pfert) v.pfert = p.pfert;
    if (p && p.owner === meId && p.bplan) v.bplan = p.bplan;
    if (p && p.owner === meId && p.wplan) v.wplan = p.wplan;
    if (!p || p.kind !== 'shop' || !p.shopType) return v;
    const u = useOf(p) || {}, b = bldOf(p);
    if (u.ranch) {
      v.bld = p.bld; v.bldName = b.name; v.look = p.look || 0; v.upkeep = upkeepOf(p);
      v.ranch = { out: u.ranch.out, feedItem: u.ranch.feedItem, feed: u.ranch.feed * (p.size || 1), n: u.ranch.n * (p.size || 1), hours: u.ranch.hours, fry: Math.round((u.ranch.fry || 0) * (p.size || 1) * cpi()), readyAt: p.readyAt || 0 };
      if (p.owner === meId && !p.readyAt) {
        const owner = userOf(meId);
        if (owner) v.ranch.feedOptions = ranchFeedOptions(owner, p, u.ranch);
      }
      return v;
    }
    v.bld = p.bld || LEGACY_BLD[p.shopType];
    v.bldName = b.name;
    v.residential = !!u.res;
    v.look = p.look || 0;
    if (u.res) { v.daily = 0; return v; }
    const dm = demandOf(p);
    v.daily = estDaily(p);
    v.canPrice = isComm(p); v.priceLv = markupOf(p).k; v.priceMul = markupOf(p).m;
    v.upkeep = upkeepOf(p);
    const stock = shelfCount(p);
    v.shelfN = Math.floor(stock);
    v.hasStock = stock > 0 || Object.values(p.open || {}).some((n) => n > 0);
    v.shelfCap = shelfCap(p);
    if (dm) { v.rivals = dm.rivals; v.busy = dm.comp; }
    // 生意好坏：今天卖的和潜力比
    const now = Date.now();
    if (p.today && p.today.d === D.dateKey(now) && dm && dm.pot) {
      const hrs = Math.max(1, (now - new Date(p.today.d + 'T00:00:00+08:00').getTime()) / HOUR);
      const r = p.today.rev / (dm.pot * hrs / 24);
      v.trade = r > 0.7 ? 'hot' : r > 0.25 ? 'ok' : 'cold';
    } else v.trade = v.shelfN ? 'ok' : 'cold';
    // 最近 15 分钟的成交：界面按时间一笔笔放出来（别人的店只看得到卖了什么，看不到钱）
    const mine = p.owner === meId;
    v.sales = (p.sales || []).filter((e) => e.t > now - 15 * 60000).map((e) => mine ? e : { t: e.t, k: e.k, n: e.n });
    if (p.imports && mine) v.imports = p.imports.map((im) => ({ k: im.k, n: im.n, at: im.at }));
    if (mine) v.impLeft = Math.max(0, Math.floor(shelfCap(p) * D.Econ().ECON.importDay) - (p.impDay && p.impDay.d === D.dateKey(now) ? p.impDay.n : 0));
    if (u.players) v.fertPrice = p.fertPrice || G().fertPrice();
    // 货架：登录的人都看得到有什么、一批多少钱（玩家可以进店买，内循环）；游客看不到
    if (meId && !u.tourist) {
      v.shelf = {}; v.buy = {};
      Object.keys(p.shelf || {}).forEach((k) => { const n = Math.floor(p.shelf[k]); if (n > 0) { v.shelf[k] = n; v.buy[k] = playerUnit(p, k); } });
    }
    if (p.owner === meId) {
      v.hist = p.hist || [];
      v.salesAll = (p.sales || []).slice(-40);
      if (dm) v.demand = { pot: dm.pot, rivals: dm.rivals, comp: Math.round(dm.comp * 100), cost: dm.cost, pool: dm.pool, loc: dm.loc, heat: dm.heat, district: dm.district };
      if (p.open) v.open = Object.assign({}, p.open);
      v.partners = (p.partners || []).map((s) => ({ name: nameOf(s.uid), pct: s.pct, paid: s.paid || 0 }));
      if (p.today && p.today.d === D.dateKey(now)) v.today = { rev: Math.round(p.today.rev), n: p.today.n || 0, ply: Math.round(p.today.ply || 0) };
    } else if ((p.partners || []).some((s) => s.uid === meId)) {
      v.myPct = (p.partners.find((s) => s.uid === meId) || {}).pct;
    }
    return v;
  }
  function payload(me) {
    const d = db();
    const out = {
      buildings: scaled(BUILDINGS, ['cost']), uses: scaled(USES, ['fit', 'upkeep']), prices: PRICES, staffRule: scaled(STAFF, ['wage']), biz: Object.assign({}, BIZ, { fertImport: Math.round(BIZ.fertImport * cpi()) }), contractRule: CONTRACT, cpi: cpi(),
      contracts: d.contracts.filter((c) => c.state !== 'done' || (me && (c.buyer === me.id || c.seller === me.id))).slice(-40).map((c) => ({
        id: c.id, item: c.item, name: G().itemName(c.item), qty: c.qty, price: c.price, days: c.days, left: c.left,
        buyer: nameOf(c.buyer), seller: c.seller ? nameOf(c.seller) : null, state: c.state, nextAt: c.nextAt, delivered: c.delivered || 0,
        mineBuyer: !!(me && c.buyer === me.id), mineSeller: !!(me && c.seller === me.id), endWhy: c.endWhy || '', at: c.at,
        shop: c.shop != null
      })),
      offers: []
    };
    if (me) {
      out.me = {
        staff: (me.staff || []).map((s) => { const w = s.who ? db().users.find((x) => x.id === s.who) : null; return { id: s.id, role: s.role, since: s.since, who: w ? w.name : null, wage: staffWage(s), left: s.who ? (s.left || 0) : null, missed: s.missed || 0 }; }),
        lodging: lodging(me), sysCount: sysStaff(me).length, prefs: me.staffPrefs || {}, last: me.staffLast || null, sellPlan: me.sellPlan || null,
        wages: (me.staff || []).reduce((a, s) => a + staffWage(s), 0)
      };
      // 别人请我合伙
      W.plotsOf(d.world, null);
      allShops().forEach((p) => {
        (p.offers || []).forEach((o) => {
          if (o.to === me.id) out.offers.push({ id: o.id, x: p.x, y: p.y, from: nameOf(p.owner), pct: o.pct, price: o.price, shop: p.title || (useOf(p) || {}).name });
        });
      });
    }
    // 全镇的农资店（买化肥用）
    out.farmshops = allShops().filter((p) => p.shopType === 'farmshop').map((p) => ({
      x: p.x, y: p.y, name: p.title || '农资店', owner: nameOf(p.owner), price: p.fertPrice || G().fertPrice(), stock: Math.floor((p.shelf || {}).fert || 0), mine: !!(me && p.owner === me.id)
    })).filter((f) => f.stock > 0 || f.mine);
    return out;
  }

  /* ---------------- 接口 ---------------- */
  function route(req, res, p, method, me) {
    if (!p.startsWith('/api/biz/')) return false;
    const J = D.json, now = Date.now();
    const ok = (msg, extra) => J(res, 200, Object.assign({ ok: true, msg: msg, town: D.worldPayload(me), state: req.headers && req.headers['x-town-only'] === '1' ? undefined : D.statePayload(me) }, extra || {}));
    const bad = (msg, code) => J(res, code || 400, { error: sealedHit ? '这块地被查封了，解封前不能经营' : msg });
    const body = (fn) => D.withBody(req, res, (b) => { try { fn(b || {}); } catch (e) { console.error(e); bad('出错了，再试一次', 500); } });
    let sealedHit = false;
    const mine = (b) => {
      const s = W.anchorAt(db().world, Math.floor(Number(b.x)), Math.floor(Number(b.y)));
      if (!s || s.owner !== me.id) return null;
      if (s.sealedUntil > now) { sealedHit = true; return null; }
      return s;
    };
    const save = () => { invalidate(); D.save(); };
    let m;

    /* 盖之前估一估：这块地开各种店，满货一天大概进多少、附近有几家同行 */
    if (p === '/api/biz/estimate' && method === 'GET') {
      const u2 = new URL(req.url, 'http://x');
      const s = mine({ x: u2.searchParams.get('x'), y: u2.searchParams.get('y') });
      if (!s) return bad('这块地不是你的');
      const out = {};
      Object.keys(USES).forEach((k) => {
        const U = USES[k];
        if (U.res || !U.demand) return;
        const bk = Object.keys(BUILDINGS).filter((b) => BUILDINGS[b].uses.indexOf(k) > -1);
        bk.forEach((b) => {
          const t = { x: s.x, y: s.y, size: s.size || 1, kind: 'shop', shopType: k, bld: b, price2: 2, shelf: {}, owner: me.id };
          const est = D.Econ().estimate(t);
          if (!est) return;
          out[b + ':' + k] = { daily: Math.round(est.gross * (1 - G().TAX.shop) - est.cost - est.upkeep), gross: est.gross, rivals: est.rivals, share: est.share };
        });
      });
      return J(res, 200, { ok: true, est: out });
    }

    /* 盖房：建筑 + 用途 + 名字 + 外观 */
    if (p === '/api/biz/build' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s) return bad('这块地不是你的');
      if (s.kind === 'shop') return bad('这里已经有房子了');
      if (s.crop) return bad('先把地里的庄稼收了');
      if (G().openTakeover(s)) return bad('正被收购，公示期间不能盖房');
      if (s.stockCompany) return bad('资产已纳入上市商号，退市后可盖房');
      const bk = String(b.bld || ''), uk = String(b.use || ''), B = BUILDINGS[bk], U = USES[uk];
      if (!B || !U || B.uses.indexOf(uk) < 0) return bad('这种房子不能这么用');
      const n = s.size || 1;
      if (n < B.min) return bad(B.name + '要 ' + B.min + ' 格以上的地');
      if (B.field && W.terrainAt(s.x, s.y) !== 'field') return bad(B.name + '要挖在田里');
      const cost = buildCost(bk, uk, n);
      if ((me.gold || 0) < cost) return bad('要 ' + cost + '，还差 ' + (cost - (me.gold || 0)));
      me.gold -= cost; G().book(me, 'out', 'build', cost, '盖' + B.name + ' · ' + U.name);
      delete s.reclaimAt;
      s.kind = 'shop'; s.bld = bk; s.shopType = uk; s.look = Math.max(0, Math.min(5, Math.floor(Number(b.look) || 0)));
      s.builtAt = now; s.lastSettle = now; s.pending = 0; s.shelf = {}; s.price2 = 2;
      s.readyAt = 0; delete s.fedAt; if (s.imports) importsHome(me, s);   // 新房子从头开始，不接上旧建筑的出栏时间
      const nm = D.clean(b.name, 8);
      if (nm) s.title = nm;
      D.townNote(me.name + ' 的' + (nm ? '「' + nm + '」' : U.name) + '落成了（' + B.name + '）');
      save(); ok((nm || U.name) + '落成了');
    });

    /* 改造：换用途（同一种建筑只付装修），也能换建筑（旧建筑抵一半） */
    if (p === '/api/biz/convert' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop') return bad('这里还没盖房');
      if (G().openTakeover(s)) return bad('正被收购，公示期间不能改造');
      const stockBlock = D.Stock && D.Stock().blockRestructure(s);
      if (stockBlock) return bad(stockBlock);
      if ((s.work || []).length) return bad('作坊里还有活没干完');
      const bk = String(b.bld || s.bld), uk = String(b.use || ''), B = BUILDINGS[bk], U = USES[uk];
      if (!B || !U || B.uses.indexOf(uk) < 0) return bad('这种房子不能这么用');
      if (bk === s.bld && uk === s.shopType) return bad('已经是这样了');
      if (isRanch(s) && s.readyAt > now) return bad('这一茬还没出栏（还差 ' + Math.ceil((s.readyAt - now) / 60000) + ' 分钟），出栏收了再改');
      const n = s.size || 1;
      if (n < B.min) return bad(B.name + '要 ' + B.min + ' 格以上的地');
      const oldB = bldOf(s);
      let fee = U.fit * n;
      if (bk !== s.bld) fee += Math.max(0, B.cost * n - oldB.cost * n * BIZ.convertCredit);
      fee = Math.round(fee * cpi());
      if ((me.gold || 0) < fee) return bad('改造要 ' + fee + '，钱不够');
      collect(me, s, ' 改造前结清的营业税');
      me.gold -= fee; G().book(me, 'out', 'build', fee);
      // 新用途卖不了的货退回仓库
      const keep = {};
      Object.keys(s.shelf || {}).forEach((k) => { if (U.sells && U.sells.indexOf(k) > -1) keep[k] = s.shelf[k]; });
      const back = {}; Object.keys(s.shelf || {}).forEach((k) => { if (!(k in keep)) back[k] = s.shelf[k]; });
      s.shelf = back; unshelf(s, me); s.shelf = keep;
      ranchClear(me, s, now);   // 熟了的先收，出栏时间清掉
      // 换用途后由玩家重新安排任务；旧任务不能在新建筑继续或改回来后复活。
      if (s.shopType !== uk) { delete s.bplan; delete s.wplan; delete s.priceAt; }
      delete s.reclaimAt;
      if (s.stock) { delete s.stock; delete s.today; delete s.hist; s.builtAt = now; }
      s.bld = bk; s.shopType = uk; s.lastSettle = now; s.pending = 0;
      if (U.res) { unshelf(s, me); delete s.partners; }
      importsHome(me, s, U.res ? null : (k) => (U.sells || []).indexOf(k) > -1);
      D.townNote(me.name + ' 把房子改成了' + U.name);
      save(); ok('改成' + U.name + '了，花了 ' + fee);
    });

    /* 种植计划：一次给很多块地定计划，伙计照着种 */
    /* 玩家进店买货：按铺子的零售价买整批，钱进店主待收（内循环） */
    if (p === '/api/biz/buy' && method === 'POST') return body((b) => {
      const sp = W.anchorAt(db().world, Math.floor(Number(b.x)), Math.floor(Number(b.y)));
      if (!sp || sp.kind !== 'shop' || isRes(sp) || isRanch(sp) || sp.shopType === 'workshop') return bad('这里不是铺子');
      if (sp.owner === me.id) return bad('自己的货直接下架就行');
      if (sp.sealedUntil > now) return bad('这家店被查封了');
      const k = String(b.item || ''), unit = playerUnit(sp, k), balance = me.gold || 0;
      if (settle(sp, now)) save();
      const have = Math.floor(((sp.shelf || {})[k]) || 0);
      if (have <= 0) return bad('这家店没有这样货了');
      const qty = Math.max(1, Math.min(have, Math.floor(Number(b.qty) || 1)));
      const cost = unit * qty;
      if (balance < cost) return bad('要 ' + cost + '，钱不够');
      sp.shelf[k] -= qty; if (sp.shelf[k] <= 0) delete sp.shelf[k];
      me.gold -= cost; G().book(me, 'out', 'shopbuy', cost, (sp.title || useOf(sp).name) + ' 买' + G().itemName(k) + ' ' + qty + ' ' + G().unitOf(k));
      me.bag = me.bag || {}; me.bag[k] = (me.bag[k] || 0) + qty;
      D.Econ().playerSale(sp, k, qty, cost, me.name, now);
      const owner = userOf(sp.owner);
      D.townNote(me.name + ' 在 ' + (owner ? owner.name : '') + ' 的' + (sp.title || useOf(sp).name) + '买了 ' + qty + ' ' + G().unitOf(k) + G().itemName(k));
      save(); ok('买了 ' + qty + ' ' + G().unitOf(k) + G().itemName(k) + '，花 ' + cost);
    });

    /* 经营计划：一次给好几家铺子定货单、进货来源、定价方式（plan 为空就是取消） */
    if (p === '/api/biz/bplan' && method === 'POST') return body((b) => {
      const pl = b.plan;
      let n = 0, skipped = 0;
      const seen = new Set();
      (Array.isArray(b.plots) ? b.plots : []).slice(0, 100).forEach((xy) => {
        const sp = W.anchorAt(db().world, Math.floor(Number(xy.x)), Math.floor(Number(xy.y)));
        if (!sp || sp.owner !== me.id || sp.kind !== 'shop' || isRes(sp) || isRanch(sp) || sp.shopType === 'workshop' || seen.has(sp)) return;
        seen.add(sp);
        if (!pl) { delete sp.bplan; n++; return; }
        const items = {};
        Object.keys(pl.items || {}).forEach((k) => { const t = Math.max(0, Math.min(9999, Math.floor(Number(pl.items[k]) || 0))); if (t > 0 && canSell(sp, k)) items[k] = t; });
        if (!Object.keys(items).length) { skipped++; return; }
        sp.bplan = { items: items, market: Math.max(0, Math.min(150, Math.floor(Number(pl.market) || 0))), import: false, price: isComm(sp) && pl.price === 'auto' ? 'auto' : 'fixed' };
        n++;
      });
      if (!n) return bad(skipped ? '选的铺子都不卖这些货' : '没选到自己的铺子');
      save(); ok(pl ? n + ' 家铺子用上了经营计划' + (skipped ? '（' + skipped + ' 家不卖这些货，跳过）' : '') + ((me.staff || []).some((x) => x.role === 'shop') ? '，店伙计会照着办' : '，雇个店伙计才会自动执行') : '取消了 ' + n + ' 家的经营计划');
    });
    /* 作坊生产计划 */
    if (p === '/api/biz/wplan' && method === 'POST') return body((b) => {
      const sp = mine(b);
      if (!sp || sp.shopType !== 'workshop') return bad('这里不是作坊');
      if (!b.plan) { delete sp.wplan; save(); return ok('不再自动开工'); }
      const r = G().RECIPES[String(b.plan.recipe || '')];
      if (!r) return bad('没有这种做法');
      if (r.illegal) return bad('私烟不能交给伙计做');
      sp.wplan = { recipe: String(b.plan.recipe), qty: Math.max(1, Math.min(20, Math.floor(Number(b.plan.qty) || 1))), stopGlut: b.plan.stopGlut !== false };
      save(); ok('作坊照计划做' + G().itemName(sp.wplan.recipe) + ((me.staff || []).some((x) => x.role === 'shop') ? '，店伙计会照着办' : '，雇个店伙计才会自动执行'));
    });
    /* 仓库余货出口 */
    if (p === '/api/biz/sellplan' && method === 'POST') return body((b) => {
      me.sellPlan = { on: !!b.on, keepDays: Math.max(0, Math.min(30, Number(b.keepDays) || 0)), minPct: Math.max(10, Math.min(100, Math.floor(Number(b.minPct) || 50))) };
      save(); ok(me.sellPlan.on ? '农工会把多余的货在出口价不低于行情 ' + me.sellPlan.minPct + '% 时卖掉，每样留够 ' + me.sellPlan.keepDays + ' 天' : '不再自动出口');
    });

    // 交给农工种：当次尝试开工，后续轮次由巡检继续。
    if (p === '/api/biz/order' && method === 'POST') return body((b) => {
      const crop = b.crop == null || b.crop === '' ? null : String(b.crop);
      if (crop && !(D.CROPS[crop] && !D.CROPS[crop].hidden)) return bad('没有这种作物');
      const hands = (me.staff || []).filter((x) => x.role === 'farm').length;
      if (crop && !hands) return bad('先雇个农工');
      const rounds = b.rounds == null ? 1 : Number(b.rounds);
      if (crop && (!Number.isInteger(rounds) || rounds < 1 || rounds > 10)) return bad('轮次请选择 1 到 10');
      const plots = W.plotsOf(db().world, me.id);
      const capacity = hands * STAFF.farm.cap;
      const seen = new Set(), changed = new Set();
      let room = capacity - plots.filter((q) => q.order).length, full = 0;
      (Array.isArray(b.plots) ? b.plots : []).slice(0, 300).forEach((xy) => {
        const s = W.anchorAt(db().world, Math.floor(Number(xy.x)), Math.floor(Number(xy.y)));
        if (!s || s.owner !== me.id || s.kind === 'shop' || seen.has(s)) return;
        seen.add(s);
        if (!crop) {
          if (!s.order) return;
          delete s.order;
          delete s.orderLeft;
        } else {
          if (!s.order && room <= 0) { full++; return; }
          if (!s.order) room--;
          s.order = crop;
          s.orderLeft = rounds;
        }
        delete s.orderGrowing;
        changed.add(s);
      });
      const n = changed.size;
      if (!n) return bad(full ? '工人不足：每个农工最多管 ' + STAFF.farm.cap + ' 块' : '没选到自己的田');
      let msg = '取消了 ' + n + ' 块的交代';
      const log = { at: now, plant: 0, stock: 0 };
      if (crop) {
        const reserve = staffReserve(me);
        activeFarmOrders(plots, capacity).forEach((q) => {
          if (changed.has(q)) runFarmOrder(me, q, reserve, log, now);
        });
        if (log.harvest || log.plant) me.staffLast = log;
        msg = n + ' 块已安排种' + D.CROPS[crop].name + ' ' + rounds + ' 轮';
        if (log.plant) msg += '，已播种 ' + log.plant + ' 块';
        if (log.skipCash) msg += '，' + log.skipCash + ' 块等种子钱（需留工钱）';
        if (full) msg += '（工人不足，' + full + ' 块没安排）';
      }
      save();
      if (b.light !== true) return ok(msg, { planted: log.plant });
      // 实际收种后，沿用完整小镇刷新，同步金币、仓库、地图和倒计时。
      if (log.plant || log.harvest) return J(res, 200, { ok: true, msg, planted: log.plant, town: D.worldPayload(me) });
      const orders = Array.from(changed, (s) => ({ x: s.x, y: s.y, order: s.order || null, orderRounds: s.orderLeft || 0 }));
      return J(res, 200, { ok: true, msg, orders });
    });

    if (p === '/api/biz/plan' && method === 'POST') return bad('旧版种植计划已停用，请刷新后到「田地 → 交给农工」设置', 410);

    /* 养殖：喂一茬、出栏 */
    if (p === '/api/biz/ranch' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || !isRanch(s)) return bad('这里不是养殖的地方');
      if (b.op === 'collect') {
        if (!s.readyAt || s.readyAt > now) return bad(s.readyAt ? '还没出栏' : '还没喂');
        const r = ranchCollect(me, s);
        save(); return ok('收了 ' + r.got + ' ' + G().unitOf(r.out) + G().itemName(r.out) + (r.manure ? '，攒了 ' + r.manure + ' 袋粪肥（当化肥用）' : ''));
      }
      const r = ranchFeed(me, s, now, b.feedItem);
      if (r !== true) return bad(r);
      save(); ok('喂上了，' + USES[s.shopType].ranch.hours + ' 小时后出栏');
    });

    // 养殖一键喂 / 一键收：要农工，一次最多 农工 × 8 座；单座点进去喂、收不用伙计
    if (p === '/api/biz/ranchAll' && method === 'POST') return body((b) => {
      // plots：只处理选中的几座；只选一座不用伙计
      const pick = Array.isArray(b.plots) ? new Set(b.plots.slice(0, 200).map((xy) => W.anchorAt(db().world, Math.floor(Number(xy.x)), Math.floor(Number(xy.y)))).filter(Boolean)) : null;
      let room = ((me.staff || []).filter((x) => x.role === 'farm').length) * ((STAFF.farm || {}).cap || 8);
      if (!room && pick && pick.size === 1) room = 1;
      if (!room) return bad('一键喂、一键收要雇农工（每个管 8 座）；也可以一座座点进去');
      const op = b.op === 'feed' ? 'feed' : 'collect', part = db().world.part || [], got = {};
      if (op === 'feed' && b.pigFeed != null && !Object.prototype.hasOwnProperty.call(PIG_FEEDS, b.pigFeed)) return bad('猪不能喂这种饲料');
      let n = 0, why = '', over = 0, skipped = 0;
      const skippedPlots = [];
      db().world.plots.forEach((s, i) => {
        if (!s || s.owner !== me.id || !isRanch(s) || (part[i] >= 0 && part[i] !== i) || s.sealedUntil > now || (pick && !pick.has(s))) return;
        if (op === 'collect') { if (!s.readyAt || s.readyAt > now) return; }
        else if (s.readyAt) return;
        if (room <= 0) { over++; return; }
        if (op === 'collect') {
          const r = ranchCollect(me, s); got[r.out] = (got[r.out] || 0) + r.got; n++; room--;
        } else {
          const pig = s.shopType === 'pigpen';
          const r = ranchFeed(me, s, now, pig ? b.pigFeed : undefined, pig);
          if (r === true) { n++; room--; } else { skipped++; skippedPlots.push(s); why = r; }
        }
      });
      if (skippedPlots.length) {
        const sizes = {}, need = {}; let fry = 0;
        skippedPlots.forEach((s) => {
          sizes[s.shopType] = (sizes[s.shopType] || 0) + (s.size || 1);
          fry += Math.round((USES[s.shopType].ranch.fry || 0) * (s.size || 1) * cpi());
        });
        Object.keys(sizes).forEach((type) => {
          const r = USES[type].ranch, item = type === 'pigpen' ? (b.pigFeed || r.feedItem) : r.feedItem;
          const q = ranchFeedOptions(me, { shopType: type, size: sizes[type] }, r).find((q) => q.item === item);
          need[item] = (need[item] || 0) + q.qty;
        });
        const deficits = Object.keys(need).map((k) => {
          const missing = Math.max(0, need[k] - Math.floor((me.bag || {})[k] || 0));
          return missing ? G().itemName(k) + '还差 ' + missing + ' ' + G().unitOf(k) : '';
        }).filter(Boolean);
        const cash = Math.max(0, fry - Math.max(0, me.gold || 0));
        if (cash) deficits.push('鱼苗费还差 ' + cash + ' 金币');
        if (deficits.length) why = deficits.join('、');
        if (sizes.pigpen) why += '（猪的备选饲料也不够喂一座）';
      }
      if (!n) return bad(op === 'collect' ? (over ? '工人不足，还有 ' + over + ' 座没收到' : '没有能收的') : (why || '都喂过了'));
      save();
      if (op === 'collect') return ok('收了 ' + n + ' 座：' + Object.keys(got).map((k) => got[k] + ' ' + G().unitOf(k) + G().itemName(k)).join('、') + (over ? '（工人不足，' + over + ' 座没收到）' : ''));
      ok('喂了 ' + n + ' 座' + (skipped ? '（跳过 ' + skipped + ' 座：' + why + '）' : '') + (over ? '（工人不足，' + over + ' 座没喂）' : ''));
    });

    /* 下馆子：在饭馆吃一顿，比自己啃生菜顶饿（饱食多五成），钱给店主 */
    if (p === '/api/biz/eat' && method === 'POST') return body((b) => {
      const s = W.anchorAt(db().world, Math.floor(Number(b.x)), Math.floor(Number(b.y)));
      if (!s || s.shopType !== 'diner') return bad('这里不是饭馆');
      if (s.sealedUntil > now) return bad('饭馆被查封了');
      if ((me.hunger || 0) >= 100) return bad('已经很饱了');
      const E = D.Econ();
      // 用店里最便宜的菜（按一点饱食的价钱算），凑够 40 点饱食
      const ks = Object.keys(s.shelf || {}).filter((k) => E.ITEMS[k] && E.ITEMS[k].food && E.servLeft(s, k) > 0)
        .sort((a, b2) => E.price(a) / E.ITEMS[a].food - E.price(b2) / E.ITEMS[b2].food);
      if (!ks.length) return bad('饭馆里没菜了');
      const k = ks[0], it = E.ITEMS[k], per = it.food / it.serv;
      const n = Math.min(E.servLeft(s, k), Math.ceil(40 / per));
      const unit = E.price(k) / it.serv * markupOf(s).m * 1.5;
      const cost = s.owner === me.id ? 0 : Math.max(1, Math.round(unit * n));
      if ((me.gold || 0) < cost) return bad('这顿要 ' + cost);
      E.takeServ(s, k, n);
      me.gold -= cost; G().book(me, 'out', 'food', cost);
      if (s.owner !== me.id) s.pending = (s.pending || 0) + cost;
      const gain = Math.round(per * n * 1.5);
      me.hunger = Math.min(100, (me.hunger || 0) + gain);
      (s.sales = s.sales || []).push({ t: now, k: k, n: n, g: cost });
      save(); ok('吃了一顿' + it.name + '，花 ' + cost + '，饱食 +' + gain);
    });

    /* 起名、换外观 */
    if (p === '/api/biz/look' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop') return bad('这里还没盖房');
      s.look = Math.max(0, Math.min(5, Math.floor(Number(b.look) || 0)));
      save(); ok('换好了');
    });

    /* 定价 */
    if (p === '/api/biz/price' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || !isComm(s) && s.shopType !== 'farmshop') return bad('只有铺子能定价');
      if (s.shopType === 'farmshop') {
        const fp = Math.floor(Number(b.fert) || 0);
        if (fp < 1 || fp > G().fertPrice()) return bad('化肥 1 到 ' + G().fertPrice() + ' 一袋');
        s.fertPrice = fp;
        save(); return ok('化肥 ' + fp + ' 一袋');
      }
      const lv = PRICES.find((x) => x.k === Math.floor(Number(b.level)));
      if (!lv) return bad('没有这个价位');
      settle(s, now);
      s.price2 = lv.k;
      save(); ok('改成' + lv.name);
    });

    // 铺子批量管理：统一定价 / 从仓库补满货架 / 把某样货从几家下架回仓库。要店伙计，每格店面一个；单家点进去管不用伙计
    if (p === '/api/biz/shopsBatch' && method === 'POST') return body((b) => {
      const sel = [], seen = new Set();
      (Array.isArray(b.plots) ? b.plots : []).slice(0, 100).forEach((xy) => {
        const s = W.anchorAt(db().world, Math.floor(Number(xy.x)), Math.floor(Number(xy.y)));
        if (!s || seen.has(s) || s.owner !== me.id || s.kind !== 'shop' || isRes(s) || isRanch(s) || s.shopType === 'workshop') return;
        if (b.op === 'price' && !isComm(s)) return;
        seen.add(s); sel.push(s);
      });
      if (b.op === 'price' && !sel.length) return bad('货栈固定批发价；农资店请单独定价');
      // 每格店面占一个店伙计名额；只选一家不用伙计
      let room = ((me.staff || []).filter((x) => x.role === 'shop').length) * ((STAFF.shop || {}).cap || 1);
      if (sel.length === 1) room = Math.max(room, sel[0].size || 1);
      if (!room) return bad('批量管理要雇店伙计（每格店面一个）；也可以一家家点进去');
      const op = String(b.op || ''), lv = PRICES.find((x) => x.k === Math.floor(Number(b.level))), k = String(b.item || '');
      if (op === 'price' && !lv) return bad('没有这个价位');
      let n = 0, moved = 0, over = 0, sum = 0;
      sel.forEach((s) => {
        const need = s.size || 1;
        if (need > room) { over++; return; }
        if (s.sealedUntil > now) return;
        if (op === 'collect') {
          const receipt = {}, net = collect(me, s, null, receipt);
          if (net || ((s.stock || s.stockCompany) && receipt.collected)) { sum += net; n++; room -= need; }
          return;
        }
        if (op === 'price') { if (!isComm(s)) return; settle(s, now); s.price2 = lv.k; n++; room -= need; return; }
        if (op === 'off') {
          if (settle(s, now)) save();
          const have = Math.floor((s.shelf || {})[k] || 0);
          if (have <= 0) return;
          delete s.shelf[k]; me.bag = me.bag || {}; me.bag[k] = (me.bag[k] || 0) + have; moved += have; n++; room -= need; return;
        }
        if (op === 'fill') {
          // 能卖的、仓库里有的，按样数平分剩下的空位
          const ks = ((useOf(s) || {}).sells || []).filter((x) => ((me.bag || {})[x] || 0) > 0 && canSell(s, x));
          if (!ks.length) return;
          let put = 0;
          const each = Math.max(1, Math.ceil(freeRoom(s) / ks.length));
          ks.forEach((x) => { put += stockFrom(me, s, x, each); });
          if (put) { moved += put; n++; room -= need; }
        }
      });
      if (!n) return bad(op === 'collect' ? '还没进账' : op === 'fill' ? '仓库里没有这几家能卖的货，或者货架都满了' : op === 'off' ? '选的铺子货架上没有这样东西' : '没选到能定价的铺子');
      save();
      const tail = over ? '（工人不足，' + over + ' 家没动）' : '';
      if (op === 'collect') { D.townNote(me.name + ' 收了 ' + n + ' 家铺子的账 +' + sum); return ok(n + ' 家进账 ' + sum + '（已扣税）' + tail, { gain: sum }); }
      if (op === 'price') return ok(n + ' 家改成' + lv.name + tail);
      if (op === 'off') return ok('从 ' + n + ' 家下架 ' + moved + ' ' + G().unitOf(k) + G().itemName(k) + '，回到仓库' + tail);
      ok('给 ' + n + ' 家上了 ' + moved + ' 份货' + tail);
    });

    /* 上架、下架 */
    if (p === '/api/biz/shelf' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop' || isRes(s)) return bad('这里不是铺子');
      const k = String(b.item || '');
      const qty = Math.max(1, Math.floor(Number(b.qty) || 1));
      if (b.op === 'off') {
        settle(s, now);
        const have = Math.floor((s.shelf || {})[k] || 0);
        const n = Math.min(qty, have);
        if (!n) return bad('货架上没有');
        s.shelf[k] -= n; if (s.shelf[k] < 0.01) delete s.shelf[k];
        me.bag = me.bag || {}; me.bag[k] = (me.bag[k] || 0) + n;
        save(); return ok('下架 ' + n + ' ' + G().unitOf(k) + G().itemName(k));
      }
      if (!canSell(s, k)) return bad((useOf(s) || {}).name + '不卖' + G().itemName(k));
      const n = stockFrom(me, s, k, qty);
      if (!n) return bad((me.bag || {})[k] ? '货架满了' : '仓库里没有');
      save(); ok('上架 ' + n + ' ' + G().unitOf(k) + G().itemName(k));
    });

    /* 进口：花钱从外面进货，直接上架（按市价，几乎不赚钱；化肥是批发价） */
    if (p === '/api/biz/import' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop' || isRes(s)) return bad('这里不是铺子');
      const k = String(b.item || '');
      if (!canSell(s, k)) return bad('这家店不卖这个');
      const E = D.Econ();
      const onWay = (s.imports || []).reduce((a, im) => a + im.n, 0);
      const room = Math.floor(shelfCap(s) - shelfCount(s) - onWay);
      // 每天最多进货架容量的一半（只当应急），3 小时到货
      const dk = D.dateKey(now);
      if (!s.impDay || s.impDay.d !== dk) s.impDay = { d: dk, n: 0 };
      const quota = Math.floor(shelfCap(s) * E.ECON.importDay) - s.impDay.n;
      const qty = Math.max(1, Math.min(room, quota, Math.floor(Number(b.qty) || 1)));
      if (room <= 0) return bad('货架满了');
      if (quota <= 0) return bad('今天进口额度用完了，明天再来');
      const unit = E.importPrice(k), cost = unit * qty;
      if ((me.gold || 0) < cost) return bad('进口要 ' + cost);
      me.gold -= cost; G().book(me, 'out', 'import', cost, '进口' + G().itemName(k) + ' ' + qty + ' ' + G().unitOf(k));
      s.impDay.n += qty;
      delete s.reclaimAt;
      (s.imports = s.imports || []).push({ k: k, n: qty, at: now + E.ECON.importDelay });
      save(); ok('订了 ' + qty + ' ' + G().unitOf(k) + G().itemName(k) + '，花 ' + cost + '，3 小时后到货');
    });

    /* 收账 */
    // 一键收账：自己所有铺子一起收（查封的跳过）
    if (p === '/api/biz/collectAll' && method === 'POST') return body(() => {
      // 一键收账要店伙计：每格店面占一个名额；单家点进去收不用
      let room = ((me.staff || []).filter((x) => x.role === 'shop').length) * ((STAFF.shop || {}).cap || 1);
      if (!room) return bad('一键收账要雇店伙计（每格店面一个）；也可以一家家点进去收');
      let sum = 0, n = 0, over = 0;
      const part = db().world.part || [];
      db().world.plots.forEach((s, i) => {
        if (!s || s.owner !== me.id || s.kind !== 'shop' || !s.shopType || (part[i] >= 0 && part[i] !== i)) return;
        if (s.sealedUntil > now || (s.pending || 0) < 1) return;
        const need = s.size || 1;
        if (need > room) { over++; return; }
        const receipt = {}, net = collect(me, s, null, receipt);
        if (net || ((s.stock || s.stockCompany) && receipt.collected)) { sum += net; n++; room -= need; }
      });
      if (!n) return bad(over ? '工人不足，还有 ' + over + ' 家没收' : '还没进账');
      D.townNote(me.name + ' 收了 ' + n + ' 家铺子的账 +' + sum);
      save(); ok(n + ' 家铺子进账 ' + sum + '（已扣税）' + (over ? '（工人不足，' + over + ' 家没收）' : ''), { gain: sum });
    });
    if (p === '/api/biz/collect' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop') return bad('这里没有铺子');
      const receipt = {}, net = collect(me, s, null, receipt);
      if ((s.stock || s.stockCompany) && receipt.collected) { save(); return ok('已收账并分红，个人进账 ' + net, { gain: net }); }
      if (!net) return bad('还没进账');
      D.townNote(me.name + ' 的' + (s.title || (useOf(s) || {}).name) + '进账 +' + net);
      save(); ok('进账 ' + net + '（已扣税' + ((s.partners || []).length ? '、分给合伙人' : '') + '）', { gain: net });
    });

    /* 在农资店买化肥 */
    if (p === '/api/biz/fert' && method === 'POST') return body((b) => {
      const s = W.anchorAt(db().world, Math.floor(Number(b.x)), Math.floor(Number(b.y)));
      if (!s || s.shopType !== 'farmshop') return bad('这里不是农资店');
      const owner = userOf(s.owner);
      if (owner && G().detained(owner, now)) return bad('店主被拘留了，暂停营业');
      const have = Math.floor((s.shelf || {}).fert || 0);
      const qty = Math.max(1, Math.min(have, Math.floor(Number(b.qty) || 1)));
      if (!have) return bad('卖完了');
      const unit = s.fertPrice || G().fertPrice(), cost = s.owner === me.id ? 0 : unit * qty;
      if ((me.gold || 0) < cost) return bad('要 ' + cost);
      settle(s, now);
      me.gold -= cost; G().book(me, 'out', 'fert', cost, '买化肥 ' + qty + ' 袋');
      s.shelf.fert -= qty; if (s.shelf.fert < 0.01) delete s.shelf.fert;
      me.bag = me.bag || {}; me.bag.fert = (me.bag.fert || 0) + qty;
      if (s.owner !== me.id) s.pending = (s.pending || 0) + cost;
      save(); ok('买了 ' + qty + ' 袋化肥，花 ' + cost);
    });

    /* 伙计：雇、辞、换活、偏好 */
    if (p === '/api/biz/staff' && method === 'POST') return body((b) => {
      me.staff = me.staff || [];
      if (b.op === 'hire') {
        const role = STAFF[b.role] ? b.role : null;
        if (!role) return bad('没有这种伙计');
        if (sysStaff(me).length >= lodging(me)) return bad(lodging(me) ? '住处满了，多盖几间房，或者去招工栏招街坊（不占住处）' : '伙计要有地方住，先盖一座住宅；或者去招工栏招街坊，不占住处');
        const w = wageOf(role);
        if ((me.gold || 0) < w) return bad('先付今天的工钱 ' + w);
        me.gold -= w; G().book(me, 'out', 'wage', w);
        me.staffPaid = D.dateKey(now);
        me.staff.push({ id: D.uid('s_'), role: role, since: now });
        D.townNote(me.name + ' 雇了一个' + STAFF[role].name);
        save(); return ok('雇了一个' + STAFF[role].name + '，今天的工钱 ' + w + ' 已付');
      }
      if (b.op === 'fire') {
        const i = me.staff.findIndex((s) => s.id === b.id);
        if (i < 0) return bad('没有这个伙计');
        const gone = me.staff[i];
        me.staff.splice(i, 1);
        if (gone.who) { const w = db().users.find((x) => x.id === gone.who); if (w) D.townNote(me.name + ' 辞了街坊伙计 ' + w.name); }
        save(); return ok('辞了');
      }
      if (b.op === 'role') {
        const s = me.staff.find((x) => x.id === b.id);
        if (!s || !STAFF[b.role]) return bad('没有这个伙计');
        s.role = b.role;
        save(); return ok('改成' + STAFF[b.role].name);
      }
      if (b.op === 'prefs') {
        // 旧自动开关已失效：伙计只执行你安排的计划，收菜、施肥、喂、收账都要你亲手来
        return ok('伙计按你的安排干活');
      }
      bad('不知道要干什么');
    });

    /* 供货合同 */
    if (p === '/api/biz/contract' && method === 'POST') return body((b) => {
      const k = String(b.item || '');
      if (!G().tradable(k)) return bad('这个不能签合同');
      const qty = Math.floor(Number(b.qty) || 0), price = Math.floor(Number(b.price) || 0), days = Math.floor(Number(b.days) || 0);
      if (qty < 1 || qty > 999) return bad('每天 1 到 999 个');
      if (price < 1 || price > 99999) return bad('单价不对');
      if (days < 1 || days > CONTRACT.maxDays) return bad('1 到 ' + CONTRACT.maxDays + ' 天');
      if (db().contracts.filter((c) => c.buyer === me.id && c.state !== 'done').length >= CONTRACT.maxOpen) return bad('最多同时 ' + CONTRACT.maxOpen + ' 份');
      const escrow = qty * price * days;
      if ((me.gold || 0) < escrow) return bad('要先押 ' + escrow);
      let shop = null;
      if (b.x != null) { const s = mine(b); if (s && s.kind === 'shop') shop = aIdx(s); }
      me.gold -= escrow; G().book(me, 'out', 'deposit', escrow, '求购' + G().itemName(k) + '押金（没用完会退回）');
      db().contracts.push({ id: D.uid('k_'), buyer: me.id, seller: null, item: k, qty: qty, price: price, days: days, left: days, escrow: escrow, shop: shop, state: 'open', at: now });
      D.townNote(me.name + ' 求购' + G().itemName(k) + '：每天 ' + qty + ' ' + G().unitOf(k) + '，一' + G().unitOf(k) + ' ' + price + '，' + days + ' 天');
      save(); ok('合同挂出去了，押了 ' + escrow);
    });
    if ((m = p.match(/^\/api\/biz\/contract\/([^/]+)\/(sign|cancel|quit|deliver)$/)) && method === 'POST') return body((b) => {
      b = b || {};
      const c = db().contracts.find((x) => x.id === m[1] && x.state !== 'done');
      if (!c) return bad('合同已经结束', 404);
      if (m[2] === 'sign') {
        if (c.state !== 'open') return bad('已经有人签了');
        if (c.buyer === me.id) return bad('不能和自己签');
        const have = Math.floor(((me.bag || {})[c.item]) || 0), u = G().unitOf(c.item);
        if (!have) return bad('仓库里没有' + G().itemName(c.item) + '，先备货再签');
        if (have < c.qty && !b.force) return bad('仓库只有 ' + have + ' ' + u + '，第一天要交 ' + c.qty + ' ' + u + '，交不到一半算没交上');
        c.seller = me.id; c.state = 'active'; c.signedAt = now; c.nextAt = now;
        deliver(c, now);
        D.townNote(me.name + ' 签下了 ' + nameOf(c.buyer) + ' 的' + G().itemName(c.item) + '供货合同');
        save(); return ok('签了，第一天交了 ' + (c.delivered || 0) + ' ' + G().unitOf(c.item));
      }
      if (m[2] === 'cancel') {
        if (c.buyer !== me.id) return bad('只能撤自己的', 403);
        if (c.state !== 'open') return bad('已经有人签了，等对方交货或违约');
        endContract(c, '买家撤了');
        save(); return ok('撤了，押金退回');
      }
      if (c.seller !== me.id) return bad('你没签这份合同', 403);
      if (m[2] === 'deliver') {
        if (c.state !== 'active' || c.left <= 0) return bad('这份合同不能供货');
        // 绑定页面上的期数，防止重复请求或自动交货后又扣下一期。
        if (b.left !== c.left) return bad('合同进度已更新，请刷新后再供货', 409);
        if (G().detained(me, now)) return bad('拘留期间暂停供货', 403);
        if (c.escrow < c.qty * c.price) return bad('合同押金不足');
        const u = G().unitOf(c.item), have = Math.floor((me.bag || {})[c.item] || 0);
        if (have < c.qty) return bad('仓库还差 ' + (c.qty - have) + ' ' + u + G().itemName(c.item));
        deliver(c, now);
        save();
        return ok('已供货 ' + c.qty + ' ' + u + G().itemName(c.item) + (c.left ? '，剩 ' + c.left + ' 期' : '，合同已结清'));
      }
      endContract(c, '卖家不做了');
      save(); return ok('不做了，剩下的押金退给买家');
    });

    /* 合伙：店主出让股份，对方接受时付钱 */
    if (p === '/api/biz/partner' && method === 'POST') return body((b) => {
      const op = String(b.op || '');
      if (op === 'offer') {
        const s = mine(b);
        if (!s || s.kind !== 'shop' || isRes(s)) return bad('只有铺子能合伙');
        if (s.stock || s.stockCompany) return bad('这处资产已上市，请到商号股挂牌');
        const to = userOf(String(b.to || ''));
        if (!to || to.id === me.id) return bad('找不到这个人');
        const pct = Math.round(Number(b.pct) * 100) / 100, price = Math.floor(Number(b.price) || 0);
        if (!(pct >= 0.05 && pct <= BIZ.maxPartner)) return bad('股份 5% 到 49%');
        if (partnerPct(s) + pct > BIZ.maxPartner) return bad('合伙人加起来不能超过 49%');
        if (price < 1) return bad('写个入伙价');
        s.offers = (s.offers || []).filter((o) => o.to !== to.id).concat({ id: D.uid('o_'), to: to.id, pct: pct, price: price, at: now });
        save(); return ok('请 ' + to.name + ' 入伙的话带到了');
      }
      if (op === 'accept' || op === 'decline') {
        let shop = null, offer = null;
        allShops().forEach((q) => { const o = (q.offers || []).find((x) => x.id === b.id && x.to === me.id); if (o) { shop = q; offer = o; } });
        if (!offer) return bad('邀请已经没了');
        if (shop.stock || shop.stockCompany) return bad('这处资产已上市，请到商号股交易');
        shop.offers = shop.offers.filter((o) => o !== offer);
        if (op === 'decline') { save(); return ok('婉拒了'); }
        const owner = userOf(shop.owner);
        if (!owner) return bad('店主不在了');
        if (partnerPct(shop) + offer.pct > BIZ.maxPartner) return bad('股份已经分完了');
        if ((me.gold || 0) < offer.price) return bad('入伙要 ' + offer.price);
        me.gold -= offer.price; G().book(me, 'out', 'partner', offer.price, '入伙');
        const tx = G().tax('estate', offer.price * G().TAX.estate, '合伙入股税', owner);
        owner.gold = (owner.gold || 0) + offer.price - tx; G().book(owner, 'in', 'partner', offer.price - tx, '出让股份');
        const ex = (shop.partners || []).find((s) => s.uid === me.id);
        if (ex) { ex.pct += offer.pct; ex.price = (ex.price || 0) + offer.price; } else (shop.partners = shop.partners || []).push({ uid: me.id, pct: offer.pct, price: offer.price, at: now });
        D.townNote(me.name + ' 入伙了 ' + owner.name + ' 的' + (shop.title || (useOf(shop) || {}).name) + '，占 ' + Math.round(offer.pct * 100) + '%');
        save(); return ok('入伙了，以后收账按 ' + Math.round(offer.pct * 100) + '% 分钱');
      }
      if (op === 'buyback') {
        const s = mine(b);
        if (!s) return bad('这块地不是你的');
        const i = (s.partners || []).findIndex((x) => nameOf(x.uid) === b.name || x.uid === b.uid);
        if (i < 0) return bad('没有这个合伙人');
        const sp = s.partners[i], u = userOf(sp.uid), cost = sp.price || 0;
        if ((me.gold || 0) < cost) return bad('按入伙价回购要 ' + cost);
        collect(me, s);
        me.gold -= cost; G().book(me, 'out', 'partner', cost, '回购股份');
        if (u) { u.gold = (u.gold || 0) + cost; G().book(u, 'in', 'partner', cost, '退伙'); }
        s.partners.splice(i, 1);
        save(); return ok('按入伙价 ' + cost + ' 收回了股份');
      }
      bad('不知道要干什么');
    });

    return bad('not found', 404);
  }

  return {
    BUILDINGS, USES, PRICES, STAFF, BIZ, CONTRACT, LEGACY_BLD,
    migrate, settle, collect, demandOf, estDaily, upkeepOf, buildCost, buildValue, bldOf, useOf, isRes, isComm,
    allShops, shelfValue, wageOf, staffWage, batchCap: (u, role) => ((u && u.staff) || []).filter((x) => x.role === role).length * ((STAFF[role] || {}).cap || 0), priceLevel: markupOf, PRICES_LIST: PRICES, isRanch, ranchFeed, ranchCollect, ranchClear, importsHome, bestCrop, shelfCap, shelfCount, unshelf, stockFrom, canSell, lodging, runStaff, tickContracts, payPartnersOnSale, view, payload, route, invalidate, ref
  };
};

