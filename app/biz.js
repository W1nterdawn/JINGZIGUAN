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
 *   农工：熟了就收、按原样补种、可选施肥；店伙计：从仓库补货上架、收账、作坊续做。
 * 供货合同：买家定好每天要多少、单价、几天，钱先押上；卖家签了以后每天自动从仓库交货。
 * 合伙：店主把铺子的一部分股份卖给街坊，收账时按股分钱；铺子卖掉时按股分卖价。
 */

const DAY = 86400000, HOUR = 3600000;

const BUILDINGS = {
  house: { name: '民房', min: 1, cost: 300, cap: 1, up: 1, uses: ['home'], desc: '一层瓦房' },
  yard: { name: '院落', min: 4, cost: 450, cap: 1, up: 1, uses: ['yard', 'inn'], desc: '四合院、民宿' },
  store: { name: '铺面', min: 1, cost: 600, cap: 1, up: 1, uses: ['grocery', 'diner', 'cafe', 'flower', 'farmshop'], desc: '临街门脸' },
  tower: { name: '商楼', min: 2, cost: 1100, cap: 1.8, up: 1.5, uses: ['grocery', 'diner', 'cafe', 'flower', 'farmshop'], desc: '两层，货架和客人多八成' },
  workshop: { name: '作坊', min: 2, cost: 900, cap: 1, up: 1, uses: ['workshop'], desc: '加工农产品' },
  depot: { name: '货栈', min: 2, cost: 700, cap: 1, up: 1, uses: ['depot'], desc: '批发给外地客商' }
};
const FOOD = ['radish', 'tomato', 'berry', 'melon'];
const GOODS_ALL = ['pickle', 'ketchup', 'jam', 'juice'];
// demand：一格铺子、地段 1.0、没有同行时每天能卖掉的货值（按市价）；mult：售价相对市价的倍数（饭馆做成菜更值钱）
const USES = {
  home: { name: '瓦房', fit: 0, res: true, lodge: 1, kind: 'house', tone: '#dcccb0' },
  yard: { name: '四合院', fit: 100, res: true, lodge: 1.5, kind: 'house', tone: '#e0d3ba' },
  inn: { name: '民宿', fit: 300, demand: 110, mult: 1, upkeep: 10, kind: 'shop', tone: '#e8d6b4', tourist: true, sells: FOOD, shelf: 15 },
  grocery: { name: '杂货铺', fit: 200, demand: 400, mult: 1, upkeep: 12, kind: 'shop', tone: '#e6d2ab', sells: FOOD.concat(['chrys'], GOODS_ALL), shelf: 60 },
  diner: { name: '饭馆', fit: 350, demand: 260, mult: 1.6, upkeep: 20, kind: 'shop', tone: '#e9cfae', sells: ['radish', 'tomato', 'melon', 'pickle', 'ketchup'], shelf: 50 },
  cafe: { name: '咖啡馆', fit: 400, demand: 220, mult: 1.5, upkeep: 18, kind: 'shop', tone: '#cdb79b', sells: ['juice', 'jam', 'berry', 'melon'], shelf: 40 },
  flower: { name: '花店', fit: 250, demand: 200, mult: 1.3, upkeep: 10, kind: 'shop', tone: '#ecd0cb', sells: ['chrys', 'berry'], shelf: 50 },
  farmshop: { name: '农资店', fit: 250, upkeep: 8, kind: 'shop', tone: '#dcd3b0', sells: ['fert'], shelf: 200, players: true },
  workshop: { name: '作坊', fit: 0, upkeep: 6, kind: 'shop', tone: '#d9c4a0' },
  depot: { name: '货栈', fit: 0, demand: 500, mult: 1, upkeep: 10, kind: 'shop', tone: '#d6c7a6', sells: FOOD.concat(['chrys'], GOODS_ALL), shelf: 150, wholesale: true }
};
// 旧数据里的房子：按用途配上建筑
const LEGACY_BLD = { home: 'house', yard: 'yard', grocery: 'store', flower: 'store', cafe: 'store', workshop: 'workshop' };
const PRICES = [{ k: 1, name: '薄利', m: 1.0 }, { k: 2, name: '平价', m: 1.15 }, { k: 3, name: '高价', m: 1.35 }, { k: 4, name: '暴利', m: 1.6 }];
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
  farm: { name: '农工', wage: 30, cap: 8, desc: '熟了就收、补种、施肥' },
  shop: { name: '店伙计', wage: 50, cap: 3, desc: '补货上架、收账、作坊续做' }
};
const CONTRACT = { maxOpen: 5, maxDays: 14, missLimit: 2, tax: 0.05 };

module.exports = function (D) {
  // D: getDb, world(W), CROPS, G2() (延迟取：GOODS、tax、ledger、detained、fertPrice), uid, townNote, dateKey, save
  const W = D.world;
  const db = () => D.getDb();
  const userOf = (id) => db().users.find((u) => u.id === id);
  const nameOf = (id) => { const u = userOf(id); return u ? u.name : '已注销'; };
  const G = () => D.G2();
  const aIdx = (p) => W.index(p.x, p.y);

  /* ---------------- 物品的市价 ---------------- */
  function ref(k) {
    if (D.CROPS[k]) return D.CROPS[k].sell;
    const g = G().GOODS[k];
    if (g) return g.sell;
    if (k === 'fert') return G().fertPrice();
    return 0;
  }
  const isFresh = (k) => !!D.CROPS[k];

  /* ---------------- 建筑 ---------------- */
  function bldOf(p) { return BUILDINGS[p.bld] || BUILDINGS[LEGACY_BLD[p.shopType]] || BUILDINGS.store; }
  function useOf(p) { return USES[p.shopType] || null; }
  function isRes(p) { const u = useOf(p); return !!(u && u.res); }
  function isComm(p) { const u = useOf(p); return !!(p.kind === 'shop' && u && !u.res && u.demand && !u.wholesale); }
  function buildCost(bldKey, useKey, n) {
    const b = BUILDINGS[bldKey], u = USES[useKey];
    return Math.round(((b ? b.cost : 0) + (u ? u.fit : 0)) * (n || 1));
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
  function markupOf(p) { const lv = PRICES.find((x) => x.k === p.price2) || PRICES[1]; return lv; }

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
    (d.users || []).forEach((u) => {
      if (!Array.isArray(u.staff)) u.staff = [];
      if (typeof u.gold === 'number' && u.gold % 1) u.gold = Math.floor(u.gold);   // 金币只能是整数
      if (!u.staffPrefs) u.staffPrefs = { replant: true, fert: false, restock: true, collect: true, keep: 5 };
      delete u.hire;
    });
    if (!Array.isArray(d.contracts)) d.contracts = [];
    // 从 1.x 升上来：发一条置顶公告讲清楚变了什么（只发一次）
    if (!d.v2Welcome && Array.isArray(d.notices)) {
      d.v2Welcome = Date.now();
      d.notices.unshift({ id: D.uid('n_'), title: '小镇 2.0', at: Date.now(), by: null, pinned: true,
        body: '地图细到一格 50 米，你的地原地保留、一格变四格。\n'
          + '铺子改成真经营：货架有货、有客人才赚钱，同行会抢客，每天有开支。仓库里的货可以上架，也能签供货合同从街坊那进货。\n'
          + '住宅不再产金币，是伙计住的地方；地多了雇伙计帮你收菜、补货、收账。\n'
          + '新玩法都在「公告 → 指南」里。' });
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
  function invalidate() { shopCache = null; dmMemo.clear(); }
  function chamberBoost(p) {
    const o = userOf(p.owner);
    if (!o || !o.chamber) return 1;
    const c = (db().chambers || []).find((x) => x.id === o.chamber);
    if (!c) return 1;
    return 1 + (c.hall != null ? 0.1 : 0.05);
  }
  // 游客：离会馆、古建筑近的地方多
  function touristLoc(p) {
    let best = 99;
    W.landmarkList().forEach((l) => { const d = Math.hypot(l.x + l.w / 2 - p.x, l.y + l.h / 2 - p.y); if (d < best) best = d; });
    return best <= 4 ? 1.6 : best <= 8 ? 1.15 : best <= 14 ? 0.8 : 0.5;
  }
  function weight(q) {
    const u = useOf(q), b = bldOf(q);
    const stocked = u.tourist || shelfCount(q) >= 1;
    const e = Math.pow(1.15 / markupOf(q).m, 2);
    return Math.pow(q.size || 1, 0.9) * b.cap * e * (stocked ? 1 : 0.3);
  }
  // 同一次刷新里同一家店只算一次
  const dmMemo = new Map(); let dmAt = 0;
  function demandOf(p) {
    const now = Date.now();
    if (now - dmAt > 1500) { dmMemo.clear(); dmAt = now; }
    if (p.owner && dmMemo.has(p)) return dmMemo.get(p);
    const r = demandRaw(p);
    if (p.owner) dmMemo.set(p, r);
    return r;
  }
  function demandRaw(p) {
    const u = useOf(p);
    if (!u || !u.demand) return null;
    const b = bldOf(p), n = p.size || 1;
    let loc;
    if (u.tourist) loc = touristLoc(p);
    else if (u.wholesale) { const f = W.frontOf(p.x, p.y); loc = f ? 1 : 0.5; }
    else loc = Math.max(0.35, Math.min(2.4, W.priceAt(p.x, p.y) / 350));
    const R = BIZ.radius;
    let near = 0, rivals = 0, wSum = 0;
    if (!u.wholesale) {
      allShops().forEach((q) => {
        if (q === p) return;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d > R) return;
        if (isComm(q)) near++;
        if (q.shopType === p.shopType) { rivals++; wSum += weight(q); }
      });
    }
    const agglo = 1 + BIZ.agglo * Math.min(near, 6);
    const pot = u.demand * Math.pow(n, 0.9) * b.cap * loc * agglo * chamberBoost(p);
    const wi = weight(p);
    const comp = wi / (wi + BIZ.overlap * wSum);
    const lv = markupOf(p), e = u.wholesale ? 1 : Math.pow(1.15 / lv.m, 2);
    const daily = pot * e * comp;           // 每天能卖掉的货值（按市价）
    return { pot: Math.round(pot), daily: Math.round(daily), comp: comp, rivals: rivals, near: near, loc: loc, agglo: agglo, m: u.wholesale ? 1 : lv.m, e: e };
  }
  function upkeepOf(p) {
    const u = useOf(p);
    if (!u || u.res) return 0;
    return Math.round((u.upkeep || 0) * (p.size || 1) * bldOf(p).up);
  }
  // 满货时一天大概能进多少（给界面看，已扣维护，没扣税）
  function estDaily(p) {
    const u = useOf(p);
    if (!u || u.res) return 0;
    const dm = demandOf(p);
    if (!dm) return -upkeepOf(p);
    return Math.round(dm.daily * (u.mult || 1) * dm.m - upkeepOf(p));
  }

  /* ---------------- 结算：卖货、损耗、维护 ---------------- */
  function settle(p, now) {
    if (!p || p.kind !== 'shop' || !p.shopType) return;
    const u = useOf(p);
    if (!u) return;
    if (u.res) { p.lastSettle = now; return; }
    const owner = userOf(p.owner);
    // 被查封的铺子停业（只封出事的那一块，店主被拘留时别的铺子照常营业）
    if (p.sealedUntil && p.sealedUntil > now) { p.lastSettle = now; return; }
    const base = p.lastSettle || p.builtAt || now;
    const dt = now - base;
    if (dt < 30000) return;
    const days = dt / DAY;
    p.shelf = p.shelf || {};
    // 生鲜损耗：按整件算，不满一件的记在账上，凑满一件再扣
    p.rot = p.rot || {};
    Object.keys(p.shelf).forEach((k) => {
      if (!isFresh(k)) return;
      const loss = p.shelf[k] * BIZ.spoil * days + (p.rot[k] || 0);
      const n = Math.min(p.shelf[k], Math.floor(loss));
      p.shelf[k] -= n; p.rot[k] = loss - n;
      if (p.shelf[k] <= 0) { delete p.shelf[k]; delete p.rot[k]; }
    });
    let rev = 0, sold = 0;
    const dm = demandOf(p);
    if (dm) {
      const want = dm.daily * days;
      if (u.tourist) {
        // 民宿：客房不要货，早餐吃掉一点生鲜（没有早餐少收两成）
        const meal = want * 0.15, tv = shelfValue(p);
        const used = takeValue(p, Math.min(meal, tv));
        rev = want * dm.m * (0.8 + 0.2 * (meal ? used / meal : 1));
        sold = want;
      } else {
        sold = takeValue(p, want);
        // 货卖完了只剩零碎收入，而且不会超过开支的一半：空店只会慢慢亏
        const idle = Math.min((want - sold) * BIZ.idle * dm.m, upkeepOf(p) * days * 0.5);
        rev = sold * (u.mult || 1) * dm.m + idle;
      }
    }
    const up = upkeepOf(p) * days;
    p.pending = (p.pending || 0) + rev - up;
    if (p.pending < 0) {
      // 进账不够付维护：从店主身上扣
      if (owner) owner.gold = Math.max(0, Math.floor((owner.gold || 0) + p.pending));
      p.pending = 0;
    }
    // 今天的流水（界面上看生意好坏）
    const dk = D.dateKey(now);
    if (!p.today || p.today.d !== dk) p.today = { d: dk, rev: 0, sold: 0 };
    p.today.rev += rev; p.today.sold += sold;
    p.lastSettle = now;
  }
  // 按货值卖货，只卖整件：便宜的先卖完；不够一件的货值记在账上（p.carry），下次凑满一件再卖。
  // 返回真正卖掉的货值
  function takeValue(p, v) {
    if (v <= 0 || !p.shelf) return 0;
    let budget = v + (p.carry || 0), sold = 0;
    const keys = Object.keys(p.shelf).filter((k) => p.shelf[k] > 0 && ref(k) > 0).sort((a, b) => ref(a) - ref(b));
    keys.forEach((k) => {
      const n = Math.min(p.shelf[k], Math.floor(budget / ref(k)));
      if (n <= 0) return;
      p.shelf[k] -= n; budget -= n * ref(k); sold += n * ref(k);
      if (!p.shelf[k]) delete p.shelf[k];
    });
    // 货架还有货：没花完的留到下次；货架空了就清零（客人走了）
    const left = Object.keys(p.shelf).filter((k) => p.shelf[k] > 0);
    p.carry = left.length ? Math.min(budget, Math.max.apply(null, left.map(ref))) : 0;
    return sold;
  }

  /* ---------------- 收账：交税、按股分给合伙人 ---------------- */
  function collect(owner, p, why) {
    settle(p, Date.now());
    const got = Math.floor(p.pending || 0);
    if (got <= 0 || !owner) return 0;
    p.pending -= got;
    const t = G().tax('shop', got * G().TAX.shop, owner.name + ' 的' + (p.title || (useOf(p) || {}).name || '铺子') + (why ? why : '营业税'));
    let net = got - t;
    (p.partners || []).forEach((s) => {
      const u = userOf(s.uid);
      if (!u) return;
      const share = Math.floor((got - t) * s.pct);
      u.gold = (u.gold || 0) + share;
      net -= share;
      s.paid = (s.paid || 0) + share;
    });
    owner.gold = (owner.gold || 0) + net;
    return net;
  }

  /* ---------------- 货架 ---------------- */
  function canSell(p, k) { const u = useOf(p); return !!(u && u.sells && u.sells.indexOf(k) > -1); }
  // 从 who 的仓库往货架上放（最多放满）
  function stockFrom(who, p, k, qty) {
    if (!canSell(p, k)) return 0;
    who.bag = who.bag || {};
    const room = Math.floor(shelfCap(p) - shelfCount(p));
    const n = Math.max(0, Math.min(qty, who.bag[k] || 0, room));
    if (!n) return 0;
    settle(p, Date.now());
    who.bag[k] -= n; if (!who.bag[k]) delete who.bag[k];
    p.shelf = p.shelf || {};
    p.shelf[k] = (p.shelf[k] || 0) + n;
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
  function payWages(u, now) {
    const dk = D.dateKey(now);
    if (!u.staff || !u.staff.length || u.staffPaid === dk) return false;
    u.staffPaid = dk;
    const keep = [];
    u.staff.forEach((s) => {
      const w = STAFF[s.role].wage;
      if ((u.gold || 0) >= w) { u.gold -= w; keep.push(s); }
    });
    const gone = u.staff.length - keep.length;
    // 住处不够了（拆了房子）：多出来的伙计走人
    const room = lodging(u);
    u.staff = keep.slice(0, room);
    if (gone || keep.length > room) D.townNote(u.name + ' 发不起工钱或没地方住，走了 ' + (u.staff.length < keep.length ? keep.length - u.staff.length + gone : gone) + ' 个伙计');
    return true;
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
      const log = { at: now, harvest: 0, plant: 0, fert: 0, stock: 0, coins: 0 };
      if (farms) {
        // 先管熟了的，再管在长的
        const fl = mine.filter((q) => q.kind !== 'shop' && !(q.sealedUntil > now)).sort((a, b) => (a.readyAt || 9e15) - (b.readyAt || 9e15)).slice(0, farms);
        fl.forEach((q) => {
          if (q.crop && D.CROPS[q.crop] && q.readyAt && q.readyAt <= now && q.crop !== 'poppy') {
            const crop = q.crop;
            G().harvestOne(u, q); log.harvest++;
            const seed = D.CROPS[crop].seed * (q.size || 1);
            if (pr.replant !== false && (u.gold || 0) >= seed) { u.gold -= seed; G().plantOn(q, crop, now); log.plant++; }
          }
          if (pr.fert && q.crop && q.readyAt > now && !q.fert && ((u.bag || {}).fert || 0) >= (q.size || 1)) {
            u.bag.fert -= q.size || 1; if (!u.bag.fert) delete u.bag.fert;
            q.readyAt = now + Math.round((q.readyAt - now) / 2); q.fert = true; log.fert++;
          }
        });
      }
      if (shops) {
        mine.filter((q) => q.kind === 'shop' && !isRes(q) && !(q.sealedUntil > now)).slice(0, shops).forEach((q) => {
          const us = useOf(q);
          if (pr.restock !== false && us.sells) {
            // 值钱的先上架；口粮留几份
            us.sells.slice().sort((a, b) => ref(b) - ref(a)).forEach((k) => {
              const have = (u.bag || {})[k] || 0, keep = FOOD.indexOf(k) > -1 ? (pr.keep || 0) : 0;
              if (have > keep) log.stock += stockFrom(u, q, k, have - keep);
            });
          }
          if (q.shopType === 'workshop') {
            const ready = (q.work || []).filter((j) => j.readyAt <= now);
            if (ready.length) {
              u.bag = u.bag || {};
              ready.forEach((j) => { u.bag[j.recipe] = (u.bag[j.recipe] || 0) + j.qty; });
              q.work = q.work.filter((j) => j.readyAt > now);
              // 按最后一单续做
              const last = ready[ready.length - 1], r = G().RECIPES[last.recipe];
              while (r && (q.work || []).length < (q.size || 1) && Object.keys(r.in).every((k) => (u.bag[k] || 0) >= r.in[k] * last.qty)) {
                Object.keys(r.in).forEach((k) => { u.bag[k] -= r.in[k] * last.qty; if (!u.bag[k]) delete u.bag[k]; });
                q.work = q.work || [];
                q.work.push({ recipe: last.recipe, qty: last.qty, readyAt: now + r.time * last.qty });
              }
            }
          }
          if (pr.collect !== false && (q.pending || 0) >= 1) log.coins += collect(u, q, ' 营业税');
        });
      }
      if (log.harvest || log.plant || log.fert || log.stock || log.coins) { u.staffLast = log; any = true; }
    });
    return any;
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
    seller.bag = seller.bag || {};
    const n = Math.min(c.qty, Math.floor(seller.bag[c.item] || 0));
    const money = c.qty * c.price;
    c.escrow -= money;
    if (n > 0) {
      seller.bag[c.item] -= n; if (!seller.bag[c.item]) delete seller.bag[c.item];
      const pay = n * c.price;
      const tx = sameHall(c.buyer, c.seller) ? 0 : G().tax('market', pay * CONTRACT.tax, '供货合同成交税');
      seller.gold = (seller.gold || 0) + pay - tx;
      // 送到指定的铺子，放不下的进买家仓库
      let left = n;
      if (c.shop != null) {
        const p = db().world.plots[c.shop];
        if (p && p.owner === c.buyer && p.kind === 'shop') {
          const room = Math.max(0, Math.floor(shelfCap(p) - shelfCount(p)));
          const put = canSell(p, c.item) ? Math.min(left, room) : 0;
          if (put) { settle(p, now); p.shelf[c.item] = (p.shelf[c.item] || 0) + put; left -= put; }
        }
      }
      if (left) { buyer.bag = buyer.bag || {}; buyer.bag[c.item] = (buyer.bag[c.item] || 0) + left; }
      // 没交够的那部分钱退给买家
      buyer.gold = (buyer.gold || 0) + (c.qty - n) * c.price;
      c.delivered = (c.delivered || 0) + n;
      if (n < c.qty) c.short = (c.short || 0) + 1; else c.miss = 0;
      if (n === 0) c.miss = (c.miss || 0) + 1;
    } else {
      buyer.gold = (buyer.gold || 0) + money;
      c.miss = (c.miss || 0) + 1;
    }
    c.left -= 1;
    c.nextAt = (c.nextAt || now) + DAY;
    if (c.left <= 0) endContract(c, '到期');
    else if ((c.miss || 0) >= CONTRACT.missLimit) endContract(c, '连续 ' + CONTRACT.missLimit + ' 天没交货');
  }
  function endContract(c, why) {
    const buyer = userOf(c.buyer);
    if (buyer && c.escrow > 0) buyer.gold = (buyer.gold || 0) + c.escrow;
    c.escrow = 0;
    c.state = 'done';
    c.endWhy = why;
    c.endAt = Date.now();
  }
  function tickContracts(now) {
    let any = false;
    db().contracts.forEach((c) => {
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
      if (u) { u.gold = (u.gold || 0) + share; paid += share; }
    });
    if (seller && paid) seller.gold = Math.max(0, (seller.gold || 0) - paid);
    delete p.partners;
    return paid;
  }

  /* ---------------- 给前端的数据 ---------------- */
  function view(v, p, meId) {
    if (!p || p.kind !== 'shop' || !p.shopType) return v;
    const u = useOf(p) || {}, b = bldOf(p);
    v.bld = p.bld || LEGACY_BLD[p.shopType];
    v.bldName = b.name;
    v.residential = !!u.res;
    v.look = p.look || 0;
    if (u.res) { v.daily = 0; return v; }
    const dm = demandOf(p);
    v.daily = estDaily(p);
    v.priceLv = markupOf(p).k;
    v.upkeep = upkeepOf(p);
    v.shelfN = Math.floor(shelfCount(p));
    v.shelfCap = shelfCap(p);
    if (dm) { v.rivals = dm.rivals; v.near = dm.near; v.busy = dm.comp; }
    // 生意好坏：今天卖的和满货潜力比
    if (p.today && p.today.d === D.dateKey(Date.now()) && dm && dm.daily) {
      const hrs = Math.max(1, (Date.now() - new Date(p.today.d + 'T00:00:00+08:00').getTime()) / HOUR);
      const r = p.today.sold / (dm.daily * hrs / 24);
      v.trade = r > 0.75 ? 'hot' : r > 0.3 ? 'ok' : 'cold';
    } else v.trade = v.shelfN ? 'ok' : 'cold';
    if (u.players) v.fertPrice = p.fertPrice || G().fertPrice();
    if (p.owner === meId) {
      v.shelf = {};
      Object.keys(p.shelf || {}).forEach((k) => { v.shelf[k] = Math.floor(p.shelf[k]); });
      if (dm) v.demand = { pot: dm.pot, daily: dm.daily, rivals: dm.rivals, near: dm.near, loc: Math.round(dm.loc * 100) / 100, comp: Math.round(dm.comp * 100) };
      v.partners = (p.partners || []).map((s) => ({ name: nameOf(s.uid), pct: s.pct, paid: s.paid || 0 }));
      if (p.today) v.today = { rev: Math.round(p.today.rev), sold: Math.round(p.today.sold) };
    } else if ((p.partners || []).some((s) => s.uid === meId)) {
      v.myPct = (p.partners.find((s) => s.uid === meId) || {}).pct;
    }
    return v;
  }
  function payload(me) {
    const d = db();
    const out = {
      buildings: BUILDINGS, uses: USES, prices: PRICES, staffRule: STAFF, biz: BIZ, contractRule: CONTRACT,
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
        staff: (me.staff || []).map((s) => ({ id: s.id, role: s.role, since: s.since })),
        lodging: lodging(me), prefs: me.staffPrefs || {}, last: me.staffLast || null,
        wages: (me.staff || []).reduce((a, s) => a + STAFF[s.role].wage, 0)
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
    const ok = (msg, extra) => J(res, 200, Object.assign({ ok: true, msg: msg, town: D.worldPayload(me), state: D.statePayload(me) }, extra || {}));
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
          const t = { x: s.x, y: s.y, size: s.size || 1, kind: 'shop', shopType: k, bld: b, price2: 2, shelf: { _: 1 } };
          const dm = demandRaw(t);
          if (!dm) return;
          out[b + ':' + k] = { daily: Math.round(dm.daily * (U.mult || 1) * dm.m - upkeepOf(t)), rivals: dm.rivals, near: dm.near, pot: dm.pot };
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
      const bk = String(b.bld || ''), uk = String(b.use || ''), B = BUILDINGS[bk], U = USES[uk];
      if (!B || !U || B.uses.indexOf(uk) < 0) return bad('这种房子不能这么用');
      const n = s.size || 1;
      if (n < B.min) return bad(B.name + '要 ' + B.min + ' 格以上的地');
      const cost = buildCost(bk, uk, n);
      if ((me.gold || 0) < cost) return bad('要 ' + cost + '，还差 ' + (cost - (me.gold || 0)));
      me.gold -= cost;
      s.kind = 'shop'; s.bld = bk; s.shopType = uk; s.look = Math.max(0, Math.min(2, Math.floor(Number(b.look) || 0)));
      s.builtAt = now; s.lastSettle = now; s.pending = 0; s.shelf = {}; s.price2 = 2;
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
      if ((s.work || []).length) return bad('作坊里还有活没干完');
      const bk = String(b.bld || s.bld), uk = String(b.use || ''), B = BUILDINGS[bk], U = USES[uk];
      if (!B || !U || B.uses.indexOf(uk) < 0) return bad('这种房子不能这么用');
      if (bk === s.bld && uk === s.shopType) return bad('已经是这样了');
      const n = s.size || 1;
      if (n < B.min) return bad(B.name + '要 ' + B.min + ' 格以上的地');
      const oldB = bldOf(s);
      let fee = U.fit * n;
      if (bk !== s.bld) fee += Math.max(0, B.cost * n - oldB.cost * n * BIZ.convertCredit);
      fee = Math.round(fee);
      if ((me.gold || 0) < fee) return bad('改造要 ' + fee + '，钱不够');
      collect(me, s, ' 改造前结清的营业税');
      me.gold -= fee;
      // 新用途卖不了的货退回仓库
      const keep = {};
      Object.keys(s.shelf || {}).forEach((k) => { if (U.sells && U.sells.indexOf(k) > -1) keep[k] = s.shelf[k]; });
      const back = {}; Object.keys(s.shelf || {}).forEach((k) => { if (!(k in keep)) back[k] = s.shelf[k]; });
      s.shelf = back; unshelf(s, me); s.shelf = keep;
      s.bld = bk; s.shopType = uk; s.lastSettle = now; s.pending = 0;
      if (U.res) { unshelf(s, me); delete s.partners; }
      D.townNote(me.name + ' 把房子改成了' + U.name);
      save(); ok('改成' + U.name + '了，花了 ' + fee);
    });

    /* 起名、换外观 */
    if (p === '/api/biz/look' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop') return bad('这里还没盖房');
      s.look = Math.max(0, Math.min(2, Math.floor(Number(b.look) || 0)));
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
        save(); return ok('下架 ' + n + ' 个' + G().itemName(k));
      }
      if (!canSell(s, k)) return bad((useOf(s) || {}).name + '不卖' + G().itemName(k));
      const n = stockFrom(me, s, k, qty);
      if (!n) return bad((me.bag || {})[k] ? '货架满了' : '仓库里没有');
      save(); ok('上架 ' + n + ' 个' + G().itemName(k));
    });

    /* 进口：花钱从外面进货，直接上架（按市价，几乎不赚钱；化肥是批发价） */
    if (p === '/api/biz/import' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop' || isRes(s)) return bad('这里不是铺子');
      const k = String(b.item || '');
      if (!canSell(s, k)) return bad('这家店不卖这个');
      const room = Math.floor(shelfCap(s) - shelfCount(s));
      const qty = Math.max(1, Math.min(room, Math.floor(Number(b.qty) || 1)));
      if (room <= 0) return bad('货架满了');
      const unit = k === 'fert' ? BIZ.fertImport : Math.round(ref(k) * BIZ.importRate);
      const cost = unit * qty;
      if ((me.gold || 0) < cost) return bad('进口要 ' + cost);
      settle(s, now);
      me.gold -= cost;
      s.shelf[k] = (s.shelf[k] || 0) + qty;
      save(); ok('进口了 ' + qty + ' 个' + G().itemName(k) + '，花 ' + cost);
    });

    /* 收账 */
    if (p === '/api/biz/collect' && method === 'POST') return body((b) => {
      const s = mine(b);
      if (!s || s.kind !== 'shop') return bad('这里没有铺子');
      const net = collect(me, s);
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
      const unit = s.fertPrice || G().fertPrice(), cost = unit * qty;
      if ((me.gold || 0) < cost) return bad('要 ' + cost);
      settle(s, now);
      me.gold -= cost;
      s.shelf.fert -= qty; if (s.shelf.fert < 0.01) delete s.shelf.fert;
      me.bag = me.bag || {}; me.bag.fert = (me.bag.fert || 0) + qty;
      if (s.owner === me.id) me.gold += cost; else s.pending = (s.pending || 0) + cost;
      save(); ok('买了 ' + qty + ' 袋化肥，花 ' + cost);
    });

    /* 伙计：雇、辞、换活、偏好 */
    if (p === '/api/biz/staff' && method === 'POST') return body((b) => {
      me.staff = me.staff || [];
      if (b.op === 'hire') {
        const role = STAFF[b.role] ? b.role : null;
        if (!role) return bad('没有这种伙计');
        if (me.staff.length >= lodging(me)) return bad(lodging(me) ? '住处满了，多盖几间房' : '伙计要有地方住，先盖一座住宅');
        const w = STAFF[role].wage;
        if ((me.gold || 0) < w) return bad('先付今天的工钱 ' + w);
        me.gold -= w;
        me.staffPaid = D.dateKey(now);
        me.staff.push({ id: D.uid('s_'), role: role, since: now });
        D.townNote(me.name + ' 雇了一个' + STAFF[role].name);
        save(); return ok('雇了一个' + STAFF[role].name + '，今天的工钱 ' + w + ' 已付');
      }
      if (b.op === 'fire') {
        const i = me.staff.findIndex((s) => s.id === b.id);
        if (i < 0) return bad('没有这个伙计');
        me.staff.splice(i, 1);
        save(); return ok('辞了');
      }
      if (b.op === 'role') {
        const s = me.staff.find((x) => x.id === b.id);
        if (!s || !STAFF[b.role]) return bad('没有这个伙计');
        s.role = b.role;
        save(); return ok('改成' + STAFF[b.role].name);
      }
      if (b.op === 'prefs') {
        const pr = me.staffPrefs || {};
        ['replant', 'fert', 'restock', 'collect'].forEach((k) => { if (b[k] !== undefined) pr[k] = !!b[k]; });
        if (b.keep !== undefined) pr.keep = Math.max(0, Math.min(99, Math.floor(Number(b.keep) || 0)));
        me.staffPrefs = pr;
        save(); return ok('记下了');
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
      me.gold -= escrow;
      db().contracts.push({ id: D.uid('k_'), buyer: me.id, seller: null, item: k, qty: qty, price: price, days: days, left: days, escrow: escrow, shop: shop, state: 'open', at: now });
      D.townNote(me.name + ' 求购' + G().itemName(k) + '：每天 ' + qty + ' 个，单价 ' + price + '，' + days + ' 天');
      save(); ok('合同挂出去了，押了 ' + escrow);
    });
    if ((m = p.match(/^\/api\/biz\/contract\/([^/]+)\/(sign|cancel|quit)$/)) && method === 'POST') {
      const c = db().contracts.find((x) => x.id === m[1] && x.state !== 'done');
      if (!c) return bad('合同已经结束', 404);
      if (m[2] === 'sign') {
        if (c.state !== 'open') return bad('已经有人签了');
        if (c.buyer === me.id) return bad('不能和自己签');
        c.seller = me.id; c.state = 'active'; c.signedAt = now; c.nextAt = now;
        deliver(c, now);
        D.townNote(me.name + ' 签下了 ' + nameOf(c.buyer) + ' 的' + G().itemName(c.item) + '供货合同');
        save(); return ok('签了，第一批已经交了 ' + (c.delivered || 0) + ' 个');
      }
      if (m[2] === 'cancel') {
        if (c.buyer !== me.id) return bad('只能撤自己的', 403);
        if (c.state !== 'open') return bad('已经有人签了，等对方交货或违约');
        endContract(c, '买家撤了');
        save(); return ok('撤了，押金退回');
      }
      if (c.seller !== me.id) return bad('你没签这份合同', 403);
      endContract(c, '卖家不做了');
      save(); return ok('不做了，剩下的押金退给买家');
    }

    /* 合伙：店主出让股份，对方接受时付钱 */
    if (p === '/api/biz/partner' && method === 'POST') return body((b) => {
      const op = String(b.op || '');
      if (op === 'offer') {
        const s = mine(b);
        if (!s || s.kind !== 'shop' || isRes(s)) return bad('只有铺子能合伙');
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
        shop.offers = shop.offers.filter((o) => o !== offer);
        if (op === 'decline') { save(); return ok('婉拒了'); }
        const owner = userOf(shop.owner);
        if (!owner) return bad('店主不在了');
        if (partnerPct(shop) + offer.pct > BIZ.maxPartner) return bad('股份已经分完了');
        if ((me.gold || 0) < offer.price) return bad('入伙要 ' + offer.price);
        me.gold -= offer.price;
        const tx = G().tax('estate', offer.price * G().TAX.estate, '合伙入股税');
        owner.gold = (owner.gold || 0) + offer.price - tx;
        const ex = (shop.partners || []).find((s) => s.uid === me.id);
        if (ex) ex.pct += offer.pct; else (shop.partners = shop.partners || []).push({ uid: me.id, pct: offer.pct, price: offer.price, at: now });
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
        me.gold -= cost;
        if (u) u.gold = (u.gold || 0) + cost;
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
    shelfCap, shelfCount, unshelf, stockFrom, canSell, lodging, runStaff, tickContracts, payPartnersOnSale, view, payload, route, invalidate, ref
  };
};
