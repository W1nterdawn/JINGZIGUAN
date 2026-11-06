'use strict';
/* 经济模拟器：用真地图、真建筑规则、真市场引擎（econ.js），让几种打法的机器人玩 N 天，看钱和价格怎么走。
 *   node scripts/econ-sim.js                 # 默认：4 个种地的 + 4 个开店的，30 天
 *   node scripts/econ-sim.js farm8 30        # 8 个全种地
 *   node scripts/econ-sim.js shop8 30        # 8 个全开店（只能进口）
 *   node scripts/econ-sim.js mix 30          # 3 种地 + 2 杂货 + 1 饭馆 + 1 咖啡 + 1 民宿
 * 输出：每天的人口、游客、关键物价，每种打法每天净赚多少，全镇钱的总量变化，有没有稳赚不赔的打法。
 */
const W = require('../world.js');

const CROPS = {
  radish: { seed: 3, grow: 5 * 60000 }, tomato: { seed: 10, grow: 40 * 60000 }, corn: { seed: 4, grow: 60 * 60000 },
  chrys: { seed: 14, grow: 120 * 60000 }, berry: { seed: 28, grow: 180 * 60000 }, melon: { seed: 70, grow: 480 * 60000 }
};
const STEP = 10 * 60000, DAY = 86400000;
const MK = 1.5;   // 平价加价
const SHOP_TAX = 0.06, FARM_TAX = 0.03;   // 铺子收账 6%；农产品（菜、蛋肉鱼）卖出去 3%，自己吃不收
// 养殖、渔业（每格）：鸡舍 4 小时吃 1 玉米出 3 筐蛋；猪圈 24 小时吃 2 玉米出 3 扇猪肉；鱼塘 12 小时吃 1 玉米 + 鱼苗 5 出 3 筐鱼
const RANCH = { egg: { feed: 1, out: 3, hours: 4, fry: 0 }, pork: { feed: 2, out: 3, hours: 24, fry: 0 }, fish: { feed: 1, out: 3, hours: 12, fry: 5 } };
const scenario = process.argv[2] || 'base';
const DAYS = Number(process.argv[3]) || 30;
const SCEN = {
  base: { farm: 4, shops: ['grocery', 'grocery', 'diner', 'cafe'] },
  farm8: { farm: 8, shops: [] },
  shop8: { farm: 0, shops: ['grocery', 'grocery', 'grocery', 'diner', 'diner', 'cafe', 'flower', 'inn'] },
  mix: { farm: 3, shops: ['grocery', 'grocery', 'diner', 'cafe', 'inn'] },
  farm6: { farm: 6, shops: ['grocery', 'diner'] },
  full: { farm: 3, ranch: ['egg', 'fish'], shops: ['grocery', 'diner', 'inn'] },
  full2: { farm: 3, ranch: ['egg', 'pork', 'fish'], shops: ['grocery', 'grocery', 'diner', 'cafe', 'inn'] },
  crowd: { farm: 2, shops: ['grocery', 'grocery', 'grocery', 'grocery', 'grocery', 'grocery'] },
  // 线上的规模：大农户每人 150 格，铺子十几家，住宅 28 格
  real: { farm: 4, cells: 150, ranch: ['egg', 'pork'], shops: ['grocery', 'grocery', 'grocery', 'grocery', 'diner', 'diner', 'cafe', 'cafe', 'flower', 'depot', 'depot', 'inn'], homes: 28 },
  realfarm: { farm: 8, cells: 150, shops: [], homes: 28 }
}[scenario];
if (!SCEN) { console.error('没有这个场景：' + scenario); process.exit(1); }

let NOW = Date.UTC(2026, 10, 10, 16, 0, 0);   // 北京时间零点
const dateKey = (t) => new Date((t || NOW) + 8 * 3600000).toISOString().slice(0, 10);
const db = { users: [], world: { w: W.W, h: W.H, plots: W.blankPlots() }, chambers: [], market: [], gov: { treasury: 0 } };
db.world.part = W.buildParcels(db.world);
const G2stub = { fertPrice: () => 20, GOODS: {}, detained: () => false, itemName: (k) => k, tax: (k, a) => Math.round(a), TAX: { shop: 0.1 } };
const Biz = require('../biz.js')({ getDb: () => db, world: W, CROPS: CROPS, G2: () => G2stub, uid: () => 'x' + Math.random(), townNote: () => {}, dateKey: dateKey, save: () => {} });
const Econ = require('../econ.js')({ CROPS: CROPS, getDb: () => db, world: W, Biz: () => Biz, dateKey: dateKey });
const IT = Econ.ITEMS;

// ---------- 摆摊：机器人、地、铺子 ----------
const bots = [];
const anchors = () => db.world.plots.filter((p, i) => !p.owner && (db.world.part[i] < 0 || db.world.part[i] === i));
function own(p, uid) {
  W.setParcelOwner(db.world, W.index(p.x, p.y), uid);
  const cells = W.parcelCells(db.world, W.index(p.x, p.y));
  p.size = cells.length;
  const u = db.users.find((x) => x.id === uid);
  if (u) u.capital = (u.capital || 0) + cells.reduce((a, i) => a + W.priceAt(i % W.W, Math.floor(i / W.W)), 0);
}
const BUILD = { store: 600, yard: 450, coop: 400, pigpen: 500, pond: 600 };
const FIT = { grocery: 200, diner: 350, cafe: 400, flower: 250, inn: 300 };
let n = 0;
for (let i = 0; i < SCEN.farm; i++) {
  const u = { id: 'f' + i, name: '种地' + i, gold: 5000, bag: {}, kind: 'farm', fields: [], earned: 0 };
  db.users.push(u); bots.push(u);
  // 每人 4 块田，凑 30 格左右
  const free = anchors().filter((p) => W.terrainAt(p.x, p.y) === 'field').sort((a, b) => W.parcelCells(db.world, W.index(b.x, b.y)).length - W.parcelCells(db.world, W.index(a.x, a.y)).length);
  let cells = 0;
  for (const p of free) { if (cells >= (SCEN.cells || 30)) break; if (p.owner) continue; own(p, u.id); u.fields.push(p); cells += p.size; }
}
(SCEN.ranch || []).forEach((what, i) => {
  const u = { id: 'r' + i, name: '养殖' + i, gold: 5000, bag: {}, kind: 'ranch', what: what, pens: [], earned: 0 };
  db.users.push(u); bots.push(u);
  const free = anchors().filter((p) => W.terrainAt(p.x, p.y) === 'field' && W.parcelCells(db.world, W.index(p.x, p.y)).length >= 2);
  let cells = 0;
  for (const p of free) { if (cells >= 6) break; if (p.owner) continue; own(p, u.id); u.pens.push(p); cells += p.size; u.capital += ({ egg: 400, pork: 500, fish: 600 })[what] * p.size; }
});
SCEN.shops.forEach((use, i) => {
  const u = { id: 's' + i, name: '开店' + i, gold: 5000, bag: {}, kind: use, shopsOwned: [], earned: 0 };
  db.users.push(u); bots.push(u);
  const lots = anchors().filter((p) => W.terrainAt(p.x, p.y) === 'lot' && W.parcelCells(db.world, W.index(p.x, p.y)).length >= (use === 'inn' ? 4 : 2))
    .sort((a, b) => W.priceAt(b.x, b.y) - W.priceAt(a.x, a.y));
  const fieldsBig = anchors().filter((p) => W.parcelCells(db.world, W.index(p.x, p.y)).length >= 4).sort((a, b) => W.priceAt(b.x, b.y) - W.priceAt(a.x, a.y));
  const p = (use === 'inn' ? fieldsBig : lots)[n++ % 3];
  own(p, u.id);
  p.kind = 'shop'; p.shopType = use; p.bld = use === 'inn' ? 'yard' : 'store'; p.shelf = {}; p.price2 = 2; p.builtAt = NOW; p.lastSettle = NOW;
  u.capital += ((BUILD[p.bld] || 600) + (FIT[use] || 0)) * p.size;
  u.shopsOwned.push(p);
});
// 住宅：决定小镇住得下多少人（给第一个农户）
if (SCEN.homes) {
  const owner = bots[0];
  let hc = 0;
  for (const p of anchors().filter((q) => W.terrainAt(q.x, q.y) === 'lot')) { if (hc >= SCEN.homes) break; if (p.owner) continue; own(p, owner.id); p.kind = 'shop'; p.shopType = 'home'; p.bld = 'house'; hc += p.size; }
}
const POOL_OF = {}; Object.keys(Econ.POOLS).forEach((k) => { POOL_OF[Econ.POOLS[k].use] = Econ.POOLS[k]; });

// ---------- 每一步 ----------
const inv = {};          // 农户手上的货：{ item: [{ uid, n }] }
function farmerStep(u) {
  u.fields.forEach((p) => {
    if (p.crop && p.readyAt <= NOW) {
      const got = Math.round((p.size || 1) * (p.size >= 9 ? 1.25 : 1));
      u.bag[p.crop] = (u.bag[p.crop] || 0) + got;
      p.crop = null;
    }
    if (!p.crop) {
      // 看行情牌挑：按行情价算每小时每格赚多少；手上同样的货已经堆了一天以上就换一样（像真玩家那样分散）
      let best = null, bv = -1e9;
      const farmers = bots.filter((b) => b.kind === 'farm').length || 1;
      const dw = Econ.state().stat.dayWant || {};
      Object.keys(CROPS).forEach((k) => {
        // 手上这样货已经够全镇（按自己的份）卖一天以上，就先不种它
        const share = ((dw[k] || 0) / Econ.price(k)) / farmers + 10;
        if ((u.bag[k] || 0) > share) return;
        const glut = 1;
        const v = (Econ.price(k) * 0.9 * glut - CROPS[k].seed * Econ.cpi()) / (CROPS[k].grow / 3600000) * (0.85 + Math.random() * 0.3);
        if (v > bv) { bv = v; best = k; }
      });
      if (bv <= 0) return;
      const cost = Math.round(CROPS[best].seed * (p.size || 1) * Econ.cpi());
      if (u.gold >= cost) { u.gold -= cost; u.spent = (u.spent || 0) + cost; p.crop = best; p.readyAt = NOW + CROPS[best].grow; }
    }
  });
}
// 开店的从农户那按行情价进货（交 5% 市场税）；本地没有、进口又划算就进口
function shopStep(u) {
  u.shopsOwned.forEach((p) => {
    const pool = POOL_OF[p.shopType];
    if (!pool || !pool.w) return;
    const cap = Biz.shelfCap(p), ws = Object.keys(pool.w).reduce((a, k) => a + pool.w[k], 0);
    // 按销量进货：估计一天能卖多少货值，每样备一天半的量（像真玩家看销量补货）
    const est = Econ.estimate(p), sale = est ? est.gross : 0;
    Object.keys(pool.w).forEach((k) => {
      const retail = Econ.price(k) * MK * (pool.mult || 1);
      const target = Math.min(cap, Math.max(1, Math.round(sale * 1.5 * pool.w[k] / ws / retail)));
      let need = target - (p.shelf[k] || 0);
      if (need <= 0) return;
      // 加工品：咖啡馆自己用西瓜、草莓做（作坊）
      const src = { juice: ['melon', 1], jam: ['berry', 2], pickle: ['radish', 3], ketchup: ['tomato', 3], lafish: null, lapork: null }[k];
      const raw = src ? src[0] : k, per = src ? src[1] : 1;
      for (const f of shuffle(bots.filter((b) => b.kind === 'farm' || b.kind === 'ranch'))) {
        if (need <= 0) break;
        const have = Math.floor((f.bag[raw] || 0) / per);
        const unitCost = per * Econ.price(raw);
        // 零售卖得回本才进（行情 × 平价 × 成品倍数，扣税）
        if (unitCost >= Econ.price(k) * MK * (pool.mult || 1) * 0.9) break;
        const t = Math.min(have, need, Math.floor(u.gold * 0.8 / unitCost));
        if (t <= 0) continue;
        const cost = Math.round(t * unitCost);
        u.gold -= cost; u.spent = (u.spent || 0) + cost;
        f.gold += Math.round(cost * (1 - FARM_TAX)); f.earned += Math.round(cost * (1 - FARM_TAX)); db.gov.treasury += cost - Math.round(cost * (1 - FARM_TAX));
        f.bag[raw] -= t * per;
        p.shelf[k] = (p.shelf[k] || 0) + t; need -= t;
      }
      // 进口：行情价 1.3 倍，卖价（行情 × 加价 × 成品倍数，扣 10% 税）要能覆盖才进
      if (need > 0 && src === undefined) {
        const imp = Econ.importPrice(k), sell = Econ.price(k) * MK * (pool.mult || 1) * 0.9;
        p.impDay = p.impDay && p.impDay.d === dateKey(NOW) ? p.impDay : { d: dateKey(NOW), n: 0 };
        need = Math.min(need, Math.floor(cap * 0.5) - p.impDay.n);
        if (need > 0) p.impDay.n += need;
        if (need > 0 && imp < sell && u.gold > imp * need) { u.gold -= imp * need; u.spent = (u.spent || 0) + imp * need; p.shelf[k] = (p.shelf[k] || 0) + need; u.imported = (u.imported || 0) + imp * need; }
      }
    });
  });
}
// 养殖户：从农户那按行情买玉米喂，到点出货
function ranchStep(u) {
  const R = RANCH[u.what];
  u.pens.forEach((p) => {
    if (p.readyAt && p.readyAt <= NOW) { u.bag[u.what] = (u.bag[u.what] || 0) + R.out * p.size; p.readyAt = 0; }
    if (p.readyAt) return;
    // 看行情：手上的货够卖一天半就先歇着
    const dw = (Econ.state().stat.dayWant || {})[u.what] || 0;
    if ((u.bag[u.what] || 0) > dw / Econ.price(u.what) * 1.5 + 10) return;
    let need = R.feed * p.size;
    if ((u.bag.corn || 0) < need) {
      for (const f of shuffle(bots.filter((b) => b.kind === 'farm'))) {
        const t = Math.min(need - (u.bag.corn || 0), f.bag.corn || 0);
        if (t <= 0) continue;
        const cost = Math.round(t * Econ.price('corn'));
        u.gold -= cost; u.spent = (u.spent || 0) + cost; f.gold += Math.round(cost * (1 - FARM_TAX)); f.earned += Math.round(cost * (1 - FARM_TAX)); db.gov.treasury += cost - Math.round(cost * (1 - FARM_TAX));
        f.bag.corn -= t; u.bag.corn = (u.bag.corn || 0) + t;
        if ((u.bag.corn || 0) >= need) break;
      }
    }
    if ((u.bag.corn || 0) < need) {   // 本地没玉米：进口
      const t = need - (u.bag.corn || 0), cost = Math.round(t * Econ.importPrice('corn'));
      u.gold -= cost; u.bag.corn = (u.bag.corn || 0) + t; u.imported = (u.imported || 0) + cost;
    }
    u.bag.corn -= need;
    const fry = R.fry * p.size; u.gold -= fry;
    p.readyAt = NOW + R.hours * 3600000;
  });
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
// 农户把多出来的卖给收购站（留一天的货给铺子）
function stationStep(f) {
  // 像真玩家：留够铺子来进货的量（全镇一天半的需求按人头分），多的才外销；收价跌到起收价七成以下就不卖了
  const farmers = bots.filter((b) => b.kind === 'farm' || b.kind === 'ranch').length || 1;
  const dw = Econ.state().stat.dayWant || {};
  Object.keys(f.bag).forEach((k) => {
    const keep = Math.max(10, Math.round(((dw[k] || 0) / Math.max(1, Econ.price(k))) * 1.5 / farmers));
    let sell = (f.bag[k] || 0) - keep;
    if (sell <= 0) return;
    const D = Econ.expDepth(k), v = Econ.expVol(k, NOW);
    // 第 i 批收价 = base / (1 + (v+i)/D) ≥ 0.7 base  →  v + i ≤ 0.43 D
    // 保底额度（每人每天每样前 24 批不倒贴）先卖掉，其余照市价划算才卖
    const guardLeft = Econ.seedCost(k) ? Math.max(0, 24 - Econ.guardUsed(f.id, k, NOW)) : 0;
    sell = Math.min(sell, Math.max(guardLeft, Math.floor(0.43 * D - v)));
    if (sell <= 0) return;
    const r = Econ.stationSell(k, sell, NOW, f.id);
    if (r.n) { const net = Math.round(r.gold * (1 - FARM_TAX)); f.bag[k] -= r.n; f.gold += net; f.earned += net; f.station = (f.station || 0) + net; db.gov.treasury += r.gold - net; }
  });
}
function collectAll(u) {
  (u.shopsOwned || []).forEach((p) => {
    const g = Math.floor(p.pending || 0);
    if (g <= 0) return;
    p.pending -= g;
    const net = Math.round(g * (1 - SHOP_TAX));
    u.gold += net; u.earned += net; db.gov.treasury += g - net;
  });
}

// ---------- 跑 ----------
const start = bots.reduce((a, u) => a + u.gold, 0);
const daily = [];
let npcIn = 0;
for (let step = 0; step < DAYS * DAY / STEP; step++) {
  NOW += STEP;
  bots.filter((u) => u.kind === 'farm').forEach(farmerStep);
  bots.filter((u) => u.kind === 'ranch').forEach(ranchStep);
  shuffle(bots.filter((u) => u.kind !== 'farm' && u.kind !== 'ranch')).forEach(shopStep);
  shuffle(bots.filter((u) => u.kind === 'farm' || u.kind === 'ranch')).forEach(stationStep);
  const before = db.world.plots.reduce((a, p) => a + (p.kind === 'shop' ? (p.pending || 0) : 0), 0);
  Econ.run(NOW, true);
  const after = db.world.plots.reduce((a, p) => a + (p.kind === 'shop' ? (p.pending || 0) : 0), 0);
  npcIn += Math.max(0, after - before);
  if ((step + 1) % (DAY / STEP) === 0) {
    bots.forEach(collectAll);
    // 伙计工钱：农户 30/天/8 块，开店 50/天/3 家
    bots.forEach((u) => { const w = Math.round((u.kind === 'farm' ? 30 * Math.ceil(u.fields.length / 8) : u.kind === 'ranch' ? 30 : 50) * Econ.cpi()); u.gold -= w; u.spent = (u.spent || 0) + w; });
    const e = Econ.state(), P = (k) => Math.round(Econ.price(k));
    const g = bots.reduce((a, u) => a + u.gold, 0);
    daily.push({ cpi: Econ.cpi(), land: Econ.board().land, cap: Econ.popCap(), day: daily.length + 1, N: e.N, T: e.T, sat: Math.round((e.sat.all || 0) * 100), basic: Math.round((e.sat.basic || 0) * 100),
      radish: P('radish'), tomato: P('tomato'), corn: P('corn'), melon: P('melon'), juice: P('juice'), pork: P('pork'), gold: g });
  }
}
if (process.env.DBG) { const st = Econ.state(); ["melon","juice","radish","corn","tomato"].forEach((k) => { const s = st.stat.items[k] || {}; let shelf = 0; db.world.plots.forEach((p) => { if (p.kind === "shop") shelf += (p.shelf || {})[k] || 0; }); const bag = bots.reduce((a, u) => a + (u.bag[k] || 0), 0); console.log(k, "want", Math.round(s.want), "sold", Math.round(s.sold), "short", Math.round(s.short), "station", Math.round(s.station), "shelf", shelf, "bags", bag, "P", Math.round(Econ.price(k)), "dayWant", Math.round((st.stat.dayWant || {})[k] || 0)); }); }
console.log('场景 ' + scenario + '：' + SCEN.farm + ' 个种地的，铺子 ' + (SCEN.shops.join('、') || '无') + '，' + DAYS + ' 天\n');
console.log('天  人口  上限  游客 满足% 基本% 物价× 地价× 萝卜 番茄 玉米 西瓜 西瓜汁 猪肉  全体金币');
daily.forEach((d) => { if (d.day <= 3 || d.day % 5 === 0) console.log([d.day, d.N, d.cap, d.T, d.sat, d.basic, d.cpi.toFixed(3), d.land, d.radish, d.tomato, d.corn, d.melon, d.juice, d.pork, d.gold].map((x) => String(x).padStart(5)).join(' ')); });
// 期末存货（农户仓库、铺子货架）按行情价算进身家
bots.forEach((u) => {
  let v = 0;
  Object.keys(u.bag).forEach((k) => { v += (u.bag[k] || 0) * Econ.price(k); });
  (u.shopsOwned || []).forEach((p) => Object.keys(p.shelf || {}).forEach((k) => { v += p.shelf[k] * Econ.price(k); }));
  u.stock = Math.round(v);
});
const end = bots.reduce((a, u) => a + u.gold, 0);
console.log('\n每个人平均每天净赚（不算盖房买地的钱）：');
console.log('  名字   打法       到手现金/天  压着的货   本钱  现金日回报');
bots.forEach((u) => console.log('  ' + u.name.padEnd(5) + (u.kind === 'farm' ? '种地' : u.kind === 'ranch' ? u.what : u.kind).padEnd(8) + String(Math.round((u.gold - 5000) / DAYS)).padStart(9) + '/天' + String(u.stock).padStart(9) + String(u.capital || 0).padStart(7) + String(((u.gold - 5000) / DAYS / (u.capital || 1) * 100).toFixed(1)).padStart(6) + '%' + (u.station ? '  其中卖收购站 ' + Math.round(u.station / DAYS) + '/天' : '') + (u.imported ? '  进口 ' + Math.round(u.imported / DAYS) + '/天' : '')));
console.log('\n全镇金币 ' + start + ' → ' + end + '（每天 +' + Math.round((end - start) / DAYS) + '）；NPC 每天花 ' + Math.round(npcIn / DAYS) + '；金库收税 ' + Math.round(db.gov.treasury));
