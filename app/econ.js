'use strict';
/* 荆紫关市场引擎（2.0 优化）：全镇的 NPC 居民和游客拿着预算来买东西，价格由供需决定。
 *
 * 一、物品：每样东西有基准价 P0、一件能拆成几份零卖（serv）、能不能吃、会不会坏。
 *    行情价 P 是玩家之间的批发价；铺子零售在它上面加价（平价 ×1.5）。
 *    全镇行情价 P 在 P0 的 0.5～2.2 倍之间浮动：缺货就涨，积压、往收购站倒货就跌，每天最多涨跌 12%，慢慢往 P0 回。
 * 二、人：居民 N（起步 600）和游客 T。每人每天在几个「消费池」里花钱：
 *    杂货（杂货铺）、吃饭（饭馆）、喝的（咖啡馆）、花（花店）、住宿（民宿，只有游客）。
 *    外地客商另有一笔预算，从货栈按市价批发。
 *    需求满足得好，人口和游客慢慢涨；缺东西就流失。
 * 三、成交：每个池里每样东西要花的钱，按各家店的吸引力分：地段、商楼大小、商圈人气、商会、
 *    价格（贵了客人少，按价格的 3 次方衰减）、有没有货。一家缺货，客人去别家；都没货算缺口，价格就涨。
 *    零卖按「份」：一杯西瓜汁、一斤萝卜。每笔成交都记下时间，界面按时间一笔笔放出来。
 * 四、出口按行情和全镇销量计价，个人每日每种商品的前几批加价；铺子进口 3 小时到货，每天限量。
 * 五、钱的总量：NPC 每天的花销是全镇新钱的主要来源，跟人口挂钩，所以可控。
 */

const DAY = 86400000, HOUR = 3600000;

// 物品：P0 基准价（一批），bu 一批的量词（一格地收一茬就是一批：一车西瓜、一筐萝卜），serv 一批拆几份零卖，unit 份的量词（一份零售大约 5–25 金币，客人买得勤，铺子里看得到一笔一笔进账），unit 份的量词，food 吃一件回多少饱食，fresh 会坏，retail 能不能在铺子里卖
const ITEMS = {
  radish: { name: '白萝卜', P0: 12, serv: 6, bu: '筐', unit: '斤', food: 30, fresh: true },
  tomato: { name: '番茄', P0: 60, serv: 12, bu: '筐', unit: '斤', food: 45, fresh: true },
  corn: { name: '玉米', P0: 30, serv: 8, bu: '筐', unit: '穗', food: 25, fresh: false },
  chrys: { name: '菊花', P0: 110, serv: 20, bu: '捆', unit: '枝', food: 0, fresh: true },
  berry: { name: '草莓', P0: 200, serv: 30, bu: '筐', unit: '盒', food: 60, fresh: true },
  melon: { name: '西瓜', P0: 600, serv: 40, bu: '车', unit: '块', food: 85, fresh: true },
  egg: { name: '鸡蛋', P0: 36, serv: 12, bu: '筐', unit: '个', food: 40, fresh: true },
  pork: { name: '猪肉', P0: 160, serv: 20, bu: '扇', unit: '斤', food: 70, fresh: true },
  fish: { name: '鲜鱼', P0: 90, serv: 12, bu: '筐', unit: '条', food: 55, fresh: true },
  pickle: { name: '腌萝卜', P0: 72, serv: 6, bu: '坛', unit: '罐', food: 50 },
  ketchup: { name: '番茄酱', P0: 280, serv: 28, bu: '箱', unit: '瓶', food: 60 },
  jam: { name: '草莓酱', P0: 600, serv: 40, bu: '箱', unit: '罐', food: 70 },
  juice: { name: '西瓜汁', P0: 700, serv: 60, bu: '桶', unit: '杯', food: 90 },
  lafish: { name: '腊鱼', P0: 330, serv: 24, bu: '挂', unit: '条', food: 80 },
  lapork: { name: '腊肉', P0: 560, serv: 30, bu: '挂', unit: '块', food: 90 },
  fert: { name: '化肥', P0: 20, serv: 1, bu: '袋', unit: '袋', food: 0, noRetail: true },
  tobacco: { name: '烟叶', P0: 120, serv: 1, bu: '捆', unit: '斤', food: 0, noRetail: true, monopoly: true },
  smokes: { name: '私烟', P0: 600, serv: 10, bu: '条', unit: '包', food: 0, noRetail: true, contraband: true }
};
// 消费池：居民、游客每人每天花多少；item 权重；哪种店接这个池；mult 店里做成成品的加价（饭馆把菜做成菜）
const POOLS = {
  grocery: { name: '买菜', use: 'grocery', res: 25, tour: 7, mult: 1,
    w: { radish: 14, tomato: 12, corn: 7, egg: 14, pork: 12, fish: 8, berry: 6, melon: 8, chrys: 3, pickle: 6, ketchup: 4, jam: 2, juice: 2, lafish: 2, lapork: 2 } },
  diner: { name: '吃饭', use: 'diner', res: 7, tour: 29, mult: 1.35,
    w: { radish: 10, tomato: 14, corn: 6, egg: 14, pork: 22, fish: 18, pickle: 8, ketchup: 8, lafish: 6, lapork: 6 } },
  cafe: { name: '喝茶咖啡', use: 'cafe', res: 2.5, tour: 25, mult: 1.4, w: { juice: 40, jam: 25, berry: 20, melon: 15 } },
  flower: { name: '买花', use: 'flower', res: 1.6, tour: 9, mult: 1.2, w: { chrys: 70, berry: 30 } },
  lodging: { name: '住宿', use: 'inn', res: 0, tour: 36, mult: 1, rooms: true },
  trade: { name: '外地客商', use: 'depot', base: 2200, perRes: 3.6, mult: 1,
    w: { pickle: 10, ketchup: 10, jam: 10, juice: 8, lafish: 14, lapork: 14, melon: 8, pork: 8, egg: 6, fish: 6, corn: 6, radish: 4, tomato: 6, berry: 6, chrys: 6 } }
};
// 一天里客人什么时候多：早市、午饭、晚饭最热闹，半夜几乎没人（北京时间）
const HOURLY = [0.15, 0.1, 0.1, 0.1, 0.15, 0.4, 0.9, 1.2, 1.1, 1.0, 1.1, 1.6, 1.7, 1.2, 0.9, 0.9, 1.1, 1.6, 1.9, 1.8, 1.4, 1.0, 0.6, 0.3];
const HSUM = HOURLY.reduce((a, b) => a + b, 0);
const ECON = {
  N0: 600, Nmin: 300, Nmax: 20000,
  growth: 0.03, shrink: 0.01,                    // 吃得饱、买得到每天最多 +3%，缺东西每天最多 −1%
  capBase: 2000, capPerHome: 50,
  cpiUp: 0.005, cpiDown: 0.003, m0Min: 150,      // 物价指数：每天最多 +0.5% / −0.3%；人均基准最低 150（允许适度通胀）                 // 人口上限：1000 + 每个住处单位 50 人（瓦房每格 1、四合院每格 1.5）
  T0: 40,                                        // 起步游客/天
  priceMin: 0.3, priceMax: 2.2, dayMove: 0.12,   // 行情价（批发价）范围、每天最多涨跌
  glutDays: 10, basePop: 600, perPlayer: 120, perStaff: 5, spendMul: 1.6,
  shopPop: 30, shopK: 0.012, shopOver: 0.3, elast: 0.4, elastLo: 0.8, elastHi: 1.3, subst: 0.5, backlogDays: 1.5, backlogRate: 4, popCatch: 0.25, tourShop: 1.5, tourCell: 0.3, tourMove: 0.1,                                   // 全镇存货够卖 5 天以上算过剩：伙计不再补种，种菜面板标红
  // 出口：降价深度 ×2（同样卖量只降一半），卖量 24 小时减半（模拟过 12 小时：大农户收入只多一成多，印钱更快，不改）
  station: 0.8, expDepth: 4000, expPerRes: 1.5, expHalf: DAY, expSlowdown: 2.4,
  // 每人每天出口额分三档（按卖价算，随物价指数涨）：
  //   前 expQuota（3000）金币：不低于基准价 7 成；
  //   到 expQuota×expMidN（6000）：底价 max(基准价×0.4, 种子×1.5)；
  //   再往上（大农场靠伙计往外倒货）：回到老规则，底价 = 种子×1.15。额度外的部分出口税至少 5%
  //   （模拟：8 个 150 格全自动大农户，3000/9000/0.25 每人每天净赚约 7500、全镇钱 14 天涨 20 倍；改成这样约 5000）
  expQuota: 3000, expProt: 0.7, expMidN: 2, expFloor: 0.4, expCostFloor: 1.5, expFloorLow: 0, expCostLow: 1.15, expTaxOut: 0.05, expImpCap: 0.9,
  expBonusN: 0, expBonusRate: 0,
  tobaccoDepth: 3000,                             // 烟叶专卖出口深度（按金币算）
  importRate: 1.2, importDelay: 3 * HOUR, importDay: 0.5, // 进口：行情价 1.2 倍（比本地贵，只赚个薄利），3 小时到货；每天最多进货架容量的一半
  priceExp: 3, refMarkup: 1.5,                  // 平价的加价，算客人偏好用                                   // 店价贵一点客人就少很多
  agglo: 0.12, radius: 6, chamber: 0.05, hall: 0.1,
  // 「去外面买 / 不买了」的客人，折成几家标准一格店：店越大、地段越好，抢回来的越多
  outside: { grocery: 3, diner: 2, cafe: 2, flower: 1.5, inn: 2, depot: 2 },
  maxEvents: 40,
  bagRot: 0.01,                                  // 仓库里的生鲜每天坏 1%
  eventChance: 0.45, eventWait: 10 * 60000       // 每天四成多的机会出一件事；AI 十分钟没挑就随机挑
};
/* 市场随机事件：规则出候选，AI（有的话）挑一个、写一句话，没有就随机挑。效果都有上限，只管今天 */
const EVENT_ITEMS = ['radish', 'tomato', 'corn', 'egg', 'pork', 'fish', 'berry', 'melon', 'chrys'];
const EVENTS = {
  buyer: { name: '外地客商', fx: (k) => ({ want: { [k]: 1.4 } }), text: (n) => '外地客商来镇上收' + n + '，今天' + n + '好卖' },
  glut: { name: '外地货', fx: (k) => ({ price: { [k]: 0.92 } }), text: (n) => '外地的' + n + '运进来不少，' + n + '行情往下走' },
  short: { name: '外地歉收', fx: (k) => ({ price: { [k]: 1.1 } }), text: (n) => '外地' + n + '歉收，' + n + '行情往上走' },
  fair: { name: '逢集', fx: () => ({ tour: 1.5 }), text: () => '今天逢集，四里八乡的人都来了，游客多了五成' },
  rain: { name: '连阴雨', fx: () => ({ tour: 0.7, rot: 2 }), text: () => '连阴雨，游客少了三成，生鲜坏得快' },
  flower: { name: '赏花', fx: () => ({ pool: { flower: 1.4, cafe: 1.2 } }), text: () => '丹江边上花开了，赏花喝茶的人多，花店、咖啡馆好卖' },
  wedding: { name: '办喜事', fx: () => ({ pool: { diner: 1.4 } }), text: () => '镇上有人家办喜事，饭馆生意好' },
  // 下面几件事会留下长久的影响：口味（咖啡、花）慢慢变高，某条街热起来或冷下去
  cafeTrend: { name: '网红打卡', fx: () => ({ pool: { cafe: 1.5 } }), keep: { taste: 'cafe' }, text: () => '有人把镇上的咖啡馆拍到网上，来喝咖啡的人越来越多' },
  flowerShow: { name: '花会', fx: () => ({ pool: { flower: 1.5 } }), keep: { taste: 'flower' }, text: () => '镇上办花会，买花的人多了，往后也常有人来' },
  streetHot: { name: '街上热闹', fx: () => ({}), keep: { heat: 1.15 }, text: (n, d) => d + '一带开了几家新铺子，越来越热闹' },
  roadWork: { name: '修路', fx: () => ({}), keep: { heat: 0.88 }, text: (n, d) => d + '在修路，这几天去的人少了' },
  // 年货：腊月、正月家家置办，腊鱼腊肉腌菜好卖几倍（冬天常出，别的时候偶尔）
  newyear: { name: '置办年货', fx: () => ({ want: { lafish: 4, lapork: 4, pickle: 3, ketchup: 2, jam: 2 } }), text: () => '家家户户置办年货，腊鱼腊肉腌菜卖得飞快' }
};

module.exports = function (D) {
  // D: getDb, world, Biz()（建筑、用途、货架、开支）, dateKey, townNote
  const W = D.world;
  const db = () => D.getDb();
  const B = () => D.Biz();
  const now0 = () => Date.now();

  // 调用极频繁：同一个 econ 对象 2 秒内检查过就直接返回（换了库、重新导入是新对象，会再检查）
  let stateOk = null, stateAt = 0;
  function state() {
    const d = db();
    if (d.econ && d.econ === stateOk && Date.now() - stateAt < 2000) return stateOk;
    const e = stateInit(d);
    stateOk = e; stateAt = Date.now();
    return e;
  }
  function stateInit(d) {
    if (!d.econ || typeof d.econ !== 'object') d.econ = {};
    const e = d.econ;
    if (!e.N) e.N = ECON.N0;
    if (!e.T) e.T = ECON.T0;
    // 需求加成一次到位：人口低于目标的直接补上（只做一次）
    if (!e.popJump1107) { e.popJump1107 = Date.now(); try { const b0 = basePop(); if (e.N < b0) e.N = b0; } catch (er) { /* 还没数据 */ } }
    e.P = e.P || {};
    Object.keys(ITEMS).forEach((k) => { if (!e.P[k]) e.P[k] = ITEMS[k].P0; });
    // 基准价改过的加工品：行情按新旧基准价等比换过去（只做一次）
    if ((e.p0v || 1) < 2) {
      const OLD = { juice: 880, pickle: 60, lafish: 300, lapork: 480 };
      Object.keys(OLD).forEach((k) => { if (e.P[k]) e.P[k] = e.P[k] * ITEMS[k].P0 / OLD[k]; if (e.prev && e.prev[k]) e.prev[k] = e.prev[k] * ITEMS[k].P0 / OLD[k]; });
      e.p0v = 2;
    }
    e.prev = e.prev || {};                    // 昨天这个时候的价，算涨跌
    e.stat = e.stat || {};                    // 今天每样东西：要了多少、卖了多少、收购站收了多少
    e.station = e.station || {};              // 收购站今天每样还剩多少预算
    e.sat = e.sat || { basic: 1, all: 1 };
    e.hist = e.hist || [];                    // 最近 14 天：人口、游客、成交额
    if (!e.last) e.last = Date.now();
    if (W.setLandIndex) W.setLandIndex(e.land || landIdx(e));
    return e;
  }
  // 物价指数：全镇人均的钱（玩家金币 + 存款 + 金库，除以人口）比开局多了多少，开平方；每天最多涨 0.5%、跌 0.3%，不低于 1
  function cpi() { return state().cpi || 1; }
  // 某样东西现在的基准价 = 原价 × 物价指数（行情围着它转）
  function P0(k) { return ((ITEMS[k] || {}).P0 || 0) * cpi(); }
  function price(k) { return state().P[k] || P0(k); }
  function bjHour(t) { return new Date(t + 8 * HOUR).getUTCHours(); }
  function dayKey(t) { return D.dateKey(t); }

  /* ---------------- 商铺清单与吸引力 ---------------- */
  // 全镇铺子清单：一秒内重复要就给上次那份（一次请求里会被要几十次）
  let shopCache = { at: 0, world: null, list: null };
  function shops() {
    const world = db().world, now = Date.now();
    if (shopCache.list && shopCache.world === world && now - shopCache.at < 1000) return shopCache.list;
    const out = [];
    (world.plots || []).forEach((p, i) => {
      if (!p || !p.owner || p.kind !== 'shop' || !p.shopType) return;
      if (world.part && world.part[i] >= 0 && world.part[i] !== i) return;
      out.push(p);
    });
    shopCache = { at: now, world: world, list: out };
    return out;
  }
  function invalidate() { shopCache.list = null; }
  function markup(p) { return B().priceLevel(p).m; }
  // 地段：街名（临街的）或最近的村镇。热度每天随机走一点、慢慢回到 1，随机事件能推一把
  function districtOf(p) {
    const f = W.frontOf(p.x, p.y);
    if (f) return f;
    let best = '', bd = 1e9;
    (W.PLACES || []).forEach((pl) => { const d = Math.hypot(pl.x - p.x, pl.y - p.y); if (d < bd) { bd = d; best = pl.name; } });
    return best || '镇上';
  }
  function heatOf(p) { const h = (state().heat || {})[districtOf(p)]; return h || 1; }
  function locInfo(p) {
    const base = locBase(p, p.shopType), heat = p.shopType === 'depot' ? 1 : heatOf(p);
    return { base: Math.round(base * 100) / 100, heat: Math.round(heat * 100) / 100, district: districtOf(p) };
  }
  function locOf(p, use) { return locBase(p, use) * (use === 'depot' ? 1 : heatOf(p)); }
  // 每样店有一份「去外面买 / 不买了」的客人，按标准一格店的倍数算
  function outside(pool) { return ECON.outside[pool.use] || 2; }
  // 口味：咖啡、花随着小镇发展，被随机事件一点点推高（上限跟人口走）
  function taste(e, use) { return ((e.taste || {})[use]) || 1; }
  function tasteCap(e) { return 1.4 + 1.6 * Math.max(0, Math.min(1, (e.N - ECON.N0) / 1400)); }
  function locBase(p, use) {
    if (use === 'inn') {
      let best = 99;
      W.landmarkList().forEach((l) => { const dd = Math.hypot(l.x + l.w / 2 - p.x, l.y + l.h / 2 - p.y); if (dd < best) best = dd; });
      return best <= 4 ? 1.6 : best <= 8 ? 1.15 : best <= 14 ? 0.8 : 0.5;
    }
    if (use === 'depot') return W.frontOf(p.x, p.y) ? 1 : 0.5;
    return Math.max(0.35, Math.min(2.4, W.priceAt(p.x, p.y) / 350));
  }
  // 地段热度：每天随机走 ±4%，每天往 1 回 15%，在 0.75–1.35 之间
  function driftHeat(e) {
    const h = e.heat = e.heat || {};
    const ds = {};
    shops().forEach((p) => { if (p.shopType !== 'depot') ds[districtOf(p)] = 1; });
    Object.keys(ds).forEach((d) => {
      const v = h[d] || 1;
      h[d] = Math.round(Math.max(0.75, Math.min(1.35, v + (1 - v) * 0.15 + (Math.random() - 0.5) * 0.08)) * 1000) / 1000;
    });
    Object.keys(h).forEach((d) => { if (!ds[d]) delete h[d]; });
  }
  function attract(p, all) {
    const b = B().bldOf(p), u = B().useOf(p) || {};
    let near = 0;
    if (p.shopType !== 'depot') all.forEach((q) => { if (q !== p && B().isComm(q) && Math.hypot(q.x - p.x, q.y - p.y) <= ECON.radius) near++; });
    const o = db().users.find((x) => x.id === p.owner);
    let ch = 1;
    if (o && o.chamber) { const c = (db().chambers || []).find((x) => x.id === o.chamber); if (c) ch = 1 + (c.hall != null ? ECON.hall : ECON.chamber); }
    // 城隍庙财运签：当天客流加成
    const lk = o && o.luck && o.luck.d === D.dateKey(Date.now()) && o.luck.shop || 1;
    return Math.pow(p.size || 1, 0.9) * b.cap * locOf(p, p.shopType) * (1 + ECON.agglo * Math.min(near, 6)) * ch * lk;
  }

  /* ---------------- 货架：按份零卖 ---------------- */
  // 这家店还能卖几份 k
  function servLeft(p, k) { return ((p.shelf || {})[k] || 0) * ITEMS[k].serv + ((p.open || {})[k] || 0); }
  // 卖 n 份：先卖开封的，不够再拆一件
  function takeServ(p, k, n) {
    p.open = p.open || {};
    let left = n;
    while (left > 0) {
      if (!(p.open[k] > 0)) {
        if (!(p.shelf[k] > 0)) break;
        p.shelf[k] -= 1; if (!p.shelf[k]) delete p.shelf[k];
        p.open[k] = ITEMS[k].serv;
      }
      const t = Math.min(left, p.open[k]);
      p.open[k] -= t; left -= t;
      if (!p.open[k]) delete p.open[k];
    }
    return n - left;
  }
  function servPrice(p, k, pool) { return price(k) / ITEMS[k].serv * markup(p) * (pool.mult || 1); }
  function logSale(p, t, k, n, gold, buyer) {
    p.sales = p.sales || [];
    const ev = { t: Math.round(t), k: k, n: n, g: Math.round(gold) };
    if (buyer) ev.b = buyer;                       // 玩家来买的记上是谁（内循环）
    p.sales.push(ev);
    if (p.sales.length > ECON.maxEvents) p.sales.splice(0, p.sales.length - ECON.maxEvents);
  }

  /* ---------------- 一轮结算 ---------------- */
  let running = false;
  const MIN_RUN = Number(process.env.ECON_MIN_MS) || 30000;   // 两次结算最少隔多久（测试可调小）
  function run(now, force) {
    now = now || now0();
    const e = state();
    const dt = now - e.last;
    if (running || (!force && dt < MIN_RUN)) return false;
    if (dt <= 0) return false;
    running = true;
    try { step(e, Math.min(dt, 3 * DAY), now); eventTick(now); } finally { running = false; }
    e.last = now;
    return true;
  }
  // 把 [from, to] 切成不超过 10 分钟的小段结算，跨天、跨小时都准
  function step(e, dt, now) {
    let t = now - dt;
    while (t < now) {
      const seg = Math.min(10 * 60000, now - t);
      tickSeg(e, t, t + seg);
      t += seg;
    }
  }
  function tickSeg(e, t0, t1) {
    const dtDay = (t1 - t0) / DAY;
    const mid = (t0 + t1) / 2;
    const hf = HOURLY[bjHour(mid)] * 24 / HSUM;         // 这一段时间客人多不多
    rollDay(e, t1);
    const all = shops();
    const att = new Map();
    all.forEach((p) => att.set(p, attract(p, all)));
    const st = e.stat.items;
    const SM = shopMul(all, e, t1);
    e.shopMul = Math.round(SM.mul * 1000) / 1000; e.shopOpen = SM.open; e.shopCap = SM.cap;
    Object.keys(POOLS).forEach((pk) => {
      const pool = POOLS[pk];
      const fx = eventFx(e, t1), Teff = e.T * (fx.tour || 1);
      const spend = ECON.spendMul * (pool.base != null ? pool.base + e.N * pool.perRes : e.N * pool.res + Teff * pool.tour) * dtDay * hf * ((fx.pool || {})[pool.use] || 1) * taste(e, pool.use) * cpi() * SM.mul;
      if (spend <= 0) return;
      const sellers = all.filter((p) => p.shopType === pool.use && !(p.sealedUntil > t1) && ownerOk(p, t1));
      // 外地客商只跟货栈打交道：镇上没有货栈，这笔需求就不存在（不算缺货）
      if (pool.use === 'depot' && !sellers.length) return;
      if (pool.rooms) return lodging(e, pool, sellers, att, spend, t0, t1);
      const wsum = Object.keys(pool.w).reduce((a, k) => a + pool.w[k], 0);
      const keys = Object.keys(pool.w), has = {}, base = {};
      keys.forEach((k) => { has[k] = sellers.some((p) => servLeft(p, k) > 0); base[k] = spend * pool.w[k] / wsum * ((fx.want || {})[k] || 1) * elastic(k); });
      // 缺货：一半转去买同类里有货的（缺猪肉多买鱼蛋菜），一半攒着，补上货以后几个小时里卖得飞快（最多攒 1.5 天）
      const wHas = keys.filter((k) => has[k]).reduce((a, k) => a + pool.w[k], 0);
      let moved = 0;
      e.backlog = e.backlog || {};
      keys.forEach((k) => {
        if (has[k] || !base[k]) return;
        moved += base[k] * ECON.subst;
        e.backlog[k] = Math.min(base[k] / dtDay * ECON.backlogDays, (e.backlog[k] || 0) + base[k] * (1 - ECON.subst));
      });
      keys.forEach((k) => {
        let want = base[k];   // 这一段时间全镇想在这样东西上花的钱
        const s = st[k] = st[k] || { want: 0, sold: 0, station: 0, short: 0 };
        s.want += want;
        if (!has[k]) { s.short += want; return; }   // 全镇都没货：真缺口
        if (moved && wHas) want += moved * pool.w[k] / wHas;
        const bl = e.backlog[k] || 0;
        if (bl > 0) { const rel = Math.min(bl, bl * Math.min(1, dtDay * ECON.backlogRate)); want += rel; e.backlog[k] = bl - rel; if (e.backlog[k] < 0.5) delete e.backlog[k]; }
        // 有货的店按吸引力 × 价格分；另有一份「去外面买 / 不买了」：店越大、地段越好，留在镇上的客人越多
        let open = sellers.filter((p) => servLeft(p, k) > 0);
        const ws0 = open.reduce((a, p) => a + att.get(p) * Math.pow(ECON.refMarkup / markup(p), ECON.priceExp), 0);
        const outW = outside(pool);
        s.out = (s.out || 0) + want * outW / (ws0 + outW);
        want = want * ws0 / (ws0 + outW);
        for (let pass = 0; pass < 2 && want > 0.01 && open.length; pass++) {
          const w = open.map((p) => att.get(p) * Math.pow(ECON.refMarkup / markup(p), ECON.priceExp));
          const ws = w.reduce((a, b) => a + b, 0);
          let spent = 0;
          open.forEach((p, i) => {
            const share = want * w[i] / ws;
            p.carry = p.carry || {};
            const sp = servPrice(p, k, pool);
            const budget = share + (p.carry[k] || 0);
            const n = takeServ(p, k, Math.floor(budget / sp));
            const gold = n * sp;
            p.carry[k] = Math.min(sp, budget - gold);
            if (n > 0) credit(p, k, n, gold, t0, t1);
            spent += gold;
          });
          s.sold += spent;
          want -= spent;
          open = open.filter((p) => servLeft(p, k) > 0);
        }
        // 第二轮后还剩、而且货都卖光了：也算缺口（钱零头留在店里下次用，不算缺）
        if (want > 0.01 && !open.length) s.short += want;
      });
    });
    // 货架损耗、开支
    all.forEach((p) => upkeep(p, t0, t1));
    // 价格
    movePrices(e, all, dtDay);
  }
  function ownerOk(p) { return !!db().users.find((u) => u.id === p.owner); }
  // 在营业的铺子（有货、没查封；民宿不看货架）越多，逛街花钱的人越多；超过人口撑得起的店数（每 30 人一家）后加得少；种类越全加得越多
  function shopMul(all, e, t) {
    const open = all.filter((p) => { const u = B().useOf(p); if (!u || u.res || p.sealedUntil > t || !ownerOk(p)) return false; if (p.shopType === 'inn') return true; return Object.keys(p.shelf || {}).some((k) => p.shelf[k] > 0); });
    const n = open.length, cap = Math.max(1, e.N / ECON.shopPop), types = new Set(open.map((p) => p.shopType)).size;
    const eff = Math.min(n, cap) + ECON.shopOver * Math.max(0, n - cap);
    return { mul: 1 + ECON.shopK * eff * (0.7 + 0.3 * Math.min(1, types / 6)), open: n, cap: Math.round(cap), types: types };
  }
  // 便宜了多买、贵了少买（按花的钱算）
  function elastic(k) { return Math.max(ECON.elastLo, Math.min(ECON.elastHi, Math.pow(P0(k) / Math.max(0.01, price(k)), ECON.elast))); }
  // 钱的两条线（今天）：外循环 npc（NPC 花进铺子）、exp（出口）流进，sink（种子工钱开支盖房进口化肥…）流出；
  // 内循环 inner（玩家之间：进店买货、集市、合同、地产、转账）；tax（税进金库）
  function flowAdd(kind, n) {
    n = Number(n) || 0; if (n <= 0) return;
    const e = state(), dk = dayKey(now0());
    if (!e.flow || e.flow.d !== dk) e.flow = { d: dk, npc: 0, exp: 0, sink: 0, inner: 0, tax: 0 };
    e.flow[kind] = (e.flow[kind] || 0) + n;
  }
  // 铺子按天记账：换天时把昨天那一行存进 p.hist（留 14 天），给「流水」页看
  function shopDay(p, t) {
    const dk = dayKey(t);
    if (p.today && p.today.d === dk) return p.today;
    if (p.today && p.today.d) { p.hist = (p.hist || []).filter((h) => h.d !== p.today.d); p.hist.unshift({ d: p.today.d, rev: Math.round(p.today.rev || 0), n: p.today.n || 0, ply: Math.round(p.today.ply || 0) }); if (p.hist.length > 14) p.hist.length = 14; }
    p.today = { d: dk, rev: 0, sold: 0, n: 0, ply: 0 };
    return p.today;
  }
  // 玩家进店买整批货：钱进铺子待收（收账时照样交营业税），记一笔成交
  function playerSale(p, k, batches, gold, buyerName, now) {
    const td = shopDay(p, now);
    p.pending = (p.pending || 0) + gold;
    td.rev += gold; td.sold += gold; td.n += batches * (ITEMS[k] ? ITEMS[k].serv : 1); td.ply = (td.ply || 0) + gold;
    logSale(p, now, k, batches * (ITEMS[k] ? ITEMS[k].serv : 1), gold, buyerName);
    // 内循环流水由买家账本（shopbuy）记，这里不重复记
  }
  function credit(p, k, n, gold, t0, t1) {
    p.pending = (p.pending || 0) + gold;
    flowAdd('npc', gold);
    const td = shopDay(p, t1);
    td.rev += gold; td.sold += gold; td.n += n;
    // 拆成几笔成交，时间撒在这一段里
    const parts = Math.min(n, 4);
    for (let i = 0; i < parts; i++) {
      const nn = i < parts - 1 ? Math.floor(n / parts) : n - Math.floor(n / parts) * (parts - 1);
      logSale(p, t0 + (t1 - t0) * (i + Math.random()) / parts, k, nn, gold * nn / n);
    }
  }
  // 民宿：卖的是房间，按游客数和房间数；有菜做早餐多收两成
  function lodging(e, pool, sellers, att, spend, t0, t1) {
    if (!sellers.length) { e.stat.lodgeWant = (e.stat.lodgeWant || 0) + spend; return; }
    const w = sellers.map((p) => att.get(p) * Math.pow(ECON.refMarkup / markup(p), ECON.priceExp));
    const ws = w.reduce((a, b) => a + b, 0) + outside(pool);
    sellers.forEach((p, i) => {
      let g = spend * w[i] / ws * markup(p);
      p.carry = p.carry || {};
      const fk = Object.keys(p.shelf || {}).find((k) => ITEMS[k] && ITEMS[k].food && p.shelf[k] > 0);
      if (fk) {
        // 早餐按这段房钱该用的量累计，够 1 份再从货架上拿（原来每段至少拿 1 份，30 秒一段一天能吃掉上千份）
        const need = (p.carry.bf || 0) + g * 0.15 / (price(fk) / ITEMS[fk].serv), take = Math.floor(need);
        if (take > 0) takeServ(p, fk, take);
        p.carry.bf = need - take;
      } else g *= 0.8;
      // 房钱零头累计，满 1 金币再入账（原来一段不到 1 金币就整笔丢掉）
      const room = (p.carry.room || 0) + g;
      if (room >= 1) { credit(p, 'room', 1, room, t0, t1); p.carry.room = 0; } else p.carry.room = room;
    });
    e.stat.lodgeSold = (e.stat.lodgeSold || 0) + spend;
  }
  function upkeep(p, t0, t1) {
    const u = B().useOf(p);
    if (!u || u.res) { p.lastSettle = t1; return; }
    const days = (t1 - t0) / DAY;
    // 生鲜损耗：按整件，零头记账
    p.rot = p.rot || {};
    Object.keys(p.shelf || {}).forEach((k) => {
      if (!ITEMS[k] || !ITEMS[k].fresh) return;
      const loss = p.shelf[k] * 0.03 * days * (eventFx(state(), t1).rot || 1) + (p.rot[k] || 0);
      const n = Math.min(p.shelf[k], Math.floor(loss));
      p.shelf[k] -= n; p.rot[k] = loss - n;
      if (p.shelf[k] <= 0) { delete p.shelf[k]; delete p.rot[k]; }
    });
    // 进口到货
    (p.imports || []).forEach((im) => { if (im.at <= t1) { p.shelf[im.k] = (p.shelf[im.k] || 0) + im.n; im.done = true; } });
    if (p.imports) { p.imports = p.imports.filter((im) => !im.done); if (!p.imports.length) delete p.imports; }
    if (p.sealedUntil > t1) { p.lastSettle = t1; return; }
    p.pending = (p.pending || 0) - B().upkeepOf(p) * days;
    // 开支先从待收账里扣；待收不够、欠够 1 金币才从身上扣整数，小数零头留在待收里下次接着算
    // （原来每次结算都向下取整、再把零头清零：没营业收入的作坊、养殖每 30 秒左右就被多扣 1 金币）
    if (p.pending <= -1) {
      const due = Math.floor(-p.pending), o = db().users.find((x) => x.id === p.owner);
      if (o) {
        // 先扣身上，不够扣钱庄存款（和罚款一样，存钱躲不了开支）；都没有就记在这座建筑的欠账上，不免掉
        const fromGold = Math.max(0, Math.min(due, o.gold || 0));
        const fromBank = Math.max(0, Math.min(due - fromGold, o.bank || 0));
        const paid = fromGold + fromBank;
        o.gold = (o.gold || 0) - fromGold; o.bank = (o.bank || 0) - fromBank;
        if (D.book && paid > 0) D.book(o, 'out', 'upkeep', paid);
        if (paid > 0 && D.Stock && D.Stock().expense) D.Stock().expense(p, paid);
        p.pending += paid;   // 没付上的留着，下次有营业收入或有钱了接着扣
      } else p.pending += due;
    }
    p.lastSettle = t1;
  }

  /* ---------------- 价格 ---------------- */
  function movePrices(e, all, dtDay) {
    const st = e.stat.items;
    Object.keys(ITEMS).forEach((k) => {
      const it = ITEMS[k];
      if (it.noRetail) return;
      const s = st[k] || { want: 0, sold: 0, station: 0, short: 0 };
      // 全镇货架上的存货（按行情价算的货值）够卖几天
      let stock = 0;
      all.forEach((p) => { stock += servLeft(p, k) / it.serv; });
      (db().market || []).forEach((m) => { if (m.crop === k) stock += m.qty; });
      // 仓库里的不算（还没拿出来卖），只算货架和集市上在卖的
      const dailyWant = Math.max(1, e.stat.dayWant ? (e.stat.dayWant[k] || 0) : 0) / price(k);
      const stockDays = stock / Math.max(0.5, dailyWant);
      const short = s.want > 1 ? Math.min(1, (s.short || 0) / s.want) : 0;
      const dump = s.want > 1 ? Math.min(1, s.station / s.want) : 0;
      let r = 0.3 * short - 0.12 * Math.max(0, Math.min(3, (stockDays - 3) / 3)) - 0.4 * dump + 0.06 * (P0(k) / price(k) - 1);
      r = Math.max(-ECON.dayMove, Math.min(ECON.dayMove, r));
      e.P[k] = Math.max(P0(k) * ECON.priceMin, Math.min(P0(k) * ECON.priceMax, price(k) * (1 + r * dtDay)));
    });
  }

  /* ---------------- 过日子：人口、游客、收购站预算、昨日行情 ---------------- */
  // 地价指数：人口翻倍地价约涨 1.6 倍（(人口/600)^0.7），在 0.8–4 倍之间
  // 地价只跟「保底以上」的人口涨：活跃玩家多了、人口底数调大，地价不会一下跳；住宅多、日子好过、人口涨过保底，地价才涨
  function landIdx(e) { const b = Math.max(ECON.N0, basePop()); return Math.round(Math.max(0.8, Math.min(5, Math.pow(Math.max(e.N, b) / b, 0.75))) * (e.cpi || 1) * 1000) / 1000; }
  // 全镇的钱：玩家金币 + 存款 + 镇政府金库（金库发补助不改变总量，物价不会因为发补助跳）
  function moneySupply() {
    const d = db();
    return (d.users || []).reduce((a, u) => a + Math.max(0, u.gold || 0) + Math.max(0, u.bank || 0), 0) + ((d.gov || {}).treasury || 0);
  }
  function rollCpi(e) {
    const m = moneySupply() / Math.max(1, e.N);
    if (!e.m0) e.m0 = Math.max(ECON.m0Min, m);           // 第一次算的时候定基准
    const target = Math.max(1, Math.sqrt(m / e.m0));
    const c = e.cpi || 1;
    e.cpi = Math.round(Math.max(1, Math.min(c * (1 + ECON.cpiUp), Math.max(c * (1 - ECON.cpiDown), target))) * 10000) / 10000;
    e.money = Math.round(m * Math.max(1, e.N));
  }
  // 活跃玩家：3 天内来过（或雇了伙计替他干活）
  function activePlayers() {
    const cut = dayKey(now0() - 3 * DAY);
    return (db().users || []).filter((u) => (u.activeDay && u.activeDay >= cut) || (u.staff || []).length).length;
  }
  function basePop() {
    // 街坊伙计本来就是镇上的人，不重复算
    const staff = (db().users || []).reduce((a, u) => a + ((u.staff || []).filter((s) => !s.who).length), 0);
    return ECON.basePop + ECON.perPlayer * activePlayers() + ECON.perStaff * staff;   // 伙计也是镇上的人，也吃饭买东西
  }
  // 小镇住得下多少人：大家盖的民房、院落越多越多
  function popCap() {
    let homes = 0;
    shops().forEach((p) => { const u = B().useOf(p); if (u && u.res) homes += (p.size || 1) * (u.lodge || 1); });
    return Math.round(Math.min(ECON.Nmax, ECON.capBase + homes * ECON.capPerHome));
  }
  function rollDay(e, t) {
    const dk = dayKey(t);
    if (e.stat.d === dk) return;
    // 日子只往前走：补算较早的时段、或者别处先按现在换过天了，都不能把日子倒回去（不然仓库损耗、事件会重复算）
    if (e.stat.d && dk < e.stat.d) return;
    const old = e.stat;
    if (old.d) {
      // 满足度：基本（菜、蛋、肉、鱼）和全部
      const basic = ['radish', 'tomato', 'corn', 'egg', 'pork', 'fish'];
      let bw = 0, bs = 0, aw = 0, as = 0;
      Object.keys(old.items || {}).forEach((k) => {
        const s = old.items[k];
        const served = s.want - (s.short || 0);
        aw += s.want; as += served;
        if (basic.indexOf(k) > -1) { bw += s.want; bs += served; }
      });
      const lw = old.lodgeWant || 0, ls = old.lodgeSold || 0;
      e.sat = { basic: bw ? bs / bw : 0, all: aw + lw ? (as + ls) / (aw + lw) : 0 };
      // 人口：基本需求（菜、蛋肉鱼）满足得越好涨得越快，最多每天 +3%；缺吃的就流失；住处不够就涨不上去，超了慢慢往下走
      let g = Math.max(-ECON.shrink, Math.min(ECON.growth, ECON.growth * (e.sat.basic - 0.6) / 0.35));
      const cap = popCap();
      if (e.N >= cap) g = Math.min(g, e.N > cap ? -ECON.shrink : 0);
      const N1 = e.N * (1 + g);
      e.N = Math.round(Math.max(ECON.Nmin, Math.min(ECON.Nmax, g > 0 ? Math.min(cap, N1) : N1)));
      // 基础需求跟活跃玩家走：人口不低于「底数 + 每个活跃玩家 60 人」，低了每天最多补 5%
      const base = basePop();
      if (e.N < base) e.N = Math.round(Math.min(base, e.N * (1 + ECON.popCatch)));
      e.Nbase = base;
      e.growth = Math.round(g * 1000) / 10;
      rollCpi(e);
      e.land = landIdx(e);
      if (e.hist[0]) { e.hist[0].P = {}; Object.keys(e.P).forEach((k) => { e.hist[0].P[k] = Math.round(e.P[k]); }); e.hist[0].cpi = e.cpi; e.hist[0].money = e.money; e.hist[0].land = e.land; if (e.flow && e.flow.d === e.hist[0].d) e.hist[0].flow = e.flow; }
      // 游客：跟玩得好不好（全部满足度）、民宿多不多有关
      // 额外需求跟产业规模走：民宿、铺子家数、盖起来的格数越多，游客越多；每天最多变 10%
      const all2 = shops(), inns = all2.filter((p) => p.shopType === 'inn').reduce((a, p) => a + (p.size || 1), 0);
      const biz = all2.filter((p) => { const u = B().useOf(p); return u && !u.res; }), bcells = biz.reduce((a, p) => a + (p.size || 1), 0);
      const Tt = Math.max(20, Math.min(e.N, (ECON.T0 + inns * 4 + biz.length * ECON.tourShop + bcells * ECON.tourCell) * (0.5 + e.sat.all)));
      e.T = Math.round(Math.max(e.T * (1 - ECON.tourMove), Math.min(e.T * (1 + ECON.tourMove), Tt)));
      e.hist.unshift({ d: old.d, N: e.N, T: e.T, sold: Math.round(as + ls), want: Math.round(aw + lw), sat: Math.round(e.sat.all * 100) });
      if (e.hist.length > 14) e.hist.length = 14;
      e.prev = Object.assign({}, e.P);
    } else e.prev = Object.assign({}, e.P);
    // 今天的盘子：按昨天的需求估每样东西一天要多少（给价格算存货天数用）
    const dayWant = {};
    Object.keys(old.items || {}).forEach((k) => { dayWant[k] = old.items[k].want; });
    e.stat = { d: dk, items: {}, dayWant: Object.keys(dayWant).length ? dayWant : baseWant(e) };
    if (old.d) { driftHeat(e); rotBags(); }
    rollEvent(e, dk, t, old);
  }

  /* ---------------- 仓库里的生鲜每天坏 1%（货架上 3%）；加工品、玉米、烟叶不坏 ---------------- */
  function rotBags() {
    (db().users || []).forEach((u) => {
      if (!u.bag) return;
      u.bagRot = u.bagRot || {};
      Object.keys(u.bag).forEach((k) => {
        if (!ITEMS[k] || !ITEMS[k].fresh || !(u.bag[k] > 0)) return;
        const loss = u.bag[k] * ECON.bagRot + (u.bagRot[k] || 0), n = Math.floor(loss);
        u.bag[k] -= n; u.bagRot[k] = Math.round((loss - n) * 1000) / 1000;
        if (u.bag[k] <= 0) { delete u.bag[k]; delete u.bagRot[k]; }
      });
    });
  }

  /* ---------------- 随机事件 ---------------- */
  function rollEvent(e, dk, t, old) {
    if (!old.d || Math.random() >= ECON.eventChance) { e.event = { d: dk, none: true }; return; }
    const items = (old.items || {});
    const ratio = (k, f) => { const s = items[k]; return s && s.want > 1 ? (s[f] || 0) / s.want : 0; };
    const pickBy = (f) => EVENT_ITEMS.slice().sort((a, b) => ratio(b, f) - ratio(a, f) || Math.random() - 0.5)[0];
    const rnd = () => EVENT_ITEMS[Math.floor(Math.random() * EVENT_ITEMS.length)];
    const ds = Object.keys(e.heat || {});
    const dist = () => ds[Math.floor(Math.random() * ds.length)];
    const dev = Math.max(0, Math.min(1, (e.N - ECON.N0) / 1400));
    const pool = [
      { type: Math.random() < 0.5 ? 'cafeTrend' : 'flowerShow' },
      { type: 'buyer', k: Math.random() < 0.5 ? pickBy('short') : rnd() },
      { type: 'glut', k: Math.random() < 0.5 ? pickBy('station') : rnd() },
      { type: 'short', k: rnd() },
      { type: new Date(t + 8 * HOUR).getUTCDay() % 6 === 0 ? 'fair' : 'wedding' },
      { type: 'rain' }, { type: 'flower' }, { type: 'fair' }
    ];
    if (ds.length) pool.push({ type: 'streetHot', place: dist() }, { type: 'roadWork', place: dist() });
    // 冬天（12、1、2 月）年货几乎天天在候选里，别的时候偶尔
    const mon = new Date(t + 8 * HOUR).getUTCMonth() + 1;
    if (mon === 12 || mon <= 2 || Math.random() < 0.1) pool.push({ type: 'newyear' });
    if (mon === 12 || mon <= 2) pool.push({ type: 'newyear' });
    // 小镇越发展，越常出咖啡、花的新风尚
    if (Math.random() < 0.3 + 0.5 * dev) pool.push({ type: Math.random() < 0.5 ? 'cafeTrend' : 'flowerShow' });
    const cands = [];
    while (cands.length < 3 && pool.length) {
      const c = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      if (cands.some((x) => x.type === c.type)) continue;
      c.text = EVENTS[c.type].text(c.k ? ITEMS[c.k].name : '', c.place || '');
      cands.push(c);
    }
    e.event = { d: dk, cands: cands, pick: -1, at: t };
  }
  // 今天生效的事件效果（没有就是空的）
  function eventFx(e, t) {
    const ev = e.event;
    if (!ev || ev.none || ev.pick < 0 || ev.d !== dayKey(t)) return {};
    const c = ev.cands[ev.pick];
    return c ? EVENTS[c.type].fx(c.k) : {};
  }
  // 等 AI 挑的事件：给 AI 的题目
  function eventAsk() {
    const e = state(), ev = e.event;
    if (!ev || ev.none || ev.pick >= 0 || !ev.cands) return null;
    return { cands: ev.cands.map((c) => c.text), N: e.N, T: e.T };
  }
  // 挑定一个事件：AI 写的话要像样（不带数字、长度合适），不然用模板
  function chooseEvent(i, text, by) {
    const e = state(), ev = e.event;
    if (!ev || ev.none || ev.pick >= 0 || !ev.cands) return false;
    i = Math.floor(Number(i));
    if (!(i >= 0 && i < ev.cands.length)) i = Math.floor(Math.random() * ev.cands.length);
    const c = ev.cands[i];
    let t = String(text || '').replace(/\s+/g, '').replace(/^["“'《]+|["”'》]+$/g, '');
    const nm = c.k ? ITEMS[c.k].name : (c.place || '');
    if (t.length < 6 || t.length > 40 || /[0-9０-９a-zA-Z<>{}]/.test(t) || (nm && t.indexOf(nm) < 0)) t = c.text;
    ev.pick = i; ev.text = t; ev.by = by || 'rule';
    const fx = EVENTS[c.type].fx(c.k);
    Object.keys(fx.price || {}).forEach((k) => {
      const it = ITEMS[k];
      e.P[k] = Math.max(P0(k) * ECON.priceMin, Math.min(P0(k) * ECON.priceMax, price(k) * fx.price[k]));
    });
    const keep = EVENTS[c.type].keep;
    if (keep && keep.taste) { e.taste = e.taste || {}; e.taste[keep.taste] = Math.round(Math.min(tasteCap(e), (e.taste[keep.taste] || 1) * 1.08) * 1000) / 1000; }
    if (keep && keep.heat && c.place) { e.heat = e.heat || {}; e.heat[c.place] = Math.max(0.75, Math.min(1.35, (e.heat[c.place] || 1) * keep.heat)); }
    if (D.townNote) D.townNote('【' + EVENTS[c.type].name + '】' + t);
    return true;
  }
  function eventTick(now) {
    const e = state(), ev = e.event;
    if (ev && !ev.none && ev.pick < 0 && ev.cands && now - ev.at > ECON.eventWait) return chooseEvent(-1, '', 'rule');
    return false;
  }
  // 按人口算每样东西一天的需求（货值）
  function baseWant(e) {
    const out = {};
    Object.keys(POOLS).forEach((pk) => {
      const pool = POOLS[pk];
      if (!pool.w) return;
      const spend = ECON.spendMul * (pool.base != null ? pool.base + e.N * pool.perRes : e.N * pool.res + e.T * pool.tour) * (e.cpi || 1);
      const ws = Object.keys(pool.w).reduce((a, k) => a + pool.w[k], 0);
      Object.keys(pool.w).forEach((k) => { out[k] = (out[k] || 0) + spend * pool.w[k] / ws; });
    });
    return out;
  }

  /* ---------------- 存货够卖几天（给伙计、种菜面板判断「过剩」） ---------------- */
  // 货架 + 集市挂单 + 一半的仓库存货，除以全镇一天要多少批
  function stockDays(k) {
    const it = ITEMS[k], e = state();
    if (!it || it.noRetail) return 0;
    let stock = 0;
    shops().forEach((p) => { stock += servLeft(p, k) / it.serv; });
    (db().market || []).forEach((m) => { if (m.crop === k) stock += m.qty; });
    const daily = Math.max(0.5, ((e.stat.dayWant || {})[k] || 0) / price(k));
    return stock / daily;
  }
  function glut(k) { return stockDays(k) > ECON.glutDays; }

  /* ---------------- 出口和进口（天花板） ---------------- */
  // 出口深度：外地市场吃下多少批这样东西，收价就跌一半（按金币折算，人口越多越深）
  function expDepth(k) {
    const it = ITEMS[k], e = state();
    const gold = (it.monopoly ? ECON.tobaccoDepth : ECON.expDepth + e.N * ECON.expPerRes) * cpi();
    return Math.max(2, gold / P0(k)) * ECON.expSlowdown;
  }
  // 最近出口了多少（每 expHalf 减半）
  function expVol(k, now) {
    const e = state(), x = (e.exp = e.exp || {})[k];
    if (!x) return 0;
    return x.v * Math.pow(0.5, Math.max(0, (now || now0()) - x.at) / ECON.expHalf);
  }
  function expBase(k) {
    const it = ITEMS[k];
    return (it.monopoly ? P0(k) : Math.min(price(k), P0(k))) * ECON.station;
  }
  // 成本价（保底按它算）：作物是种子钱；蛋肉鱼是一份的饲料（默认饲料按基准价算）+ 鱼苗钱；加工品是原料的成本（一层层往下算）
  function seedCost(k, depth) {
    const c = D.CROPS && D.CROPS[k];
    if (c) return ITEMS[k] && !ITEMS[k].monopoly ? c.seed * cpi() : 0;
    const U = (B() && B().USES) || {};
    for (const use of Object.keys(U)) {
      const r = U[use].ranch;
      if (r && r.out === k) return (r.feed * P0(r.feedItem || 'corn') + (r.fry || 0) * cpi()) / r.n;
    }
    const R = (D.RECIPES && D.RECIPES()) || {}, rc = R[k];
    if (rc && !rc.illegal && (depth || 0) < 3) {
      let sum = 0;
      Object.keys(rc.in).forEach((x) => { sum += rc.in[x] * seedCost(x, (depth || 0) + 1); });
      return sum / (rc.out || 1);
    }
    return 0;
  }
  function guardUsed(uid, k, now) {
    const e = state(), dk = dayKey(now || now0());
    if (!uid) return 0;
    return e.guard && e.guard.d === dk ? ((e.guard.u[uid] || {})[k] || 0) : 0;
  }
  function guardMap(uid) { const e = state(), dk = dayKey(now0()); return e.guard && e.guard.d === dk ? (e.guard.u[uid] || {}) : {}; }
  // 今天这个人已经出口了多少金币（三档额度按它算）
  function guardGold(uid, now) {
    if (!uid) return Infinity;
    const e = state(), dk = dayKey(now || now0());
    return e.guard && e.guard.d === dk ? ((e.guard.u[uid] || {}).$g || 0) : 0;
  }
  function quota() { return ECON.expQuota * cpi(); }
  // 出口价封顶：任何一档都不超过进口价的 9 成（进口价 = 行情 × 1.2）。否则本地行情跌到基准价 6 成以下时，
  // 低价进口 → 下架进仓库 → 按保底出口就能空手套钱（30 天模拟里行情会跌到基准价 0.33～0.5）。专卖货进不了口，不封
  function exportCap(k) { return ITEMS[k] && ITEMS[k].noRetail ? Infinity : price(k) * ECON.importRate * ECON.expImpCap; }
  function exportTerms(k, now, uid) {
    const seed = seedCost(k), p0 = P0(k), cap = exportCap(k);
    return { base: expBase(k), depth: expDepth(k), volume: expVol(k, now), seed,
      prot: Math.min(cap, p0 * ECON.expProt),
      floor: Math.min(cap, Math.max(p0 * ECON.expFloor, seed * ECON.expCostFloor)),
      floorLow: Math.min(cap, Math.max(p0 * ECON.expFloorLow, seed * ECON.expCostLow)),
      quota: quota(), used: guardGold(uid, now) };
  }
  // 第 i 批（从 0 起）的单价：先看全镇降价曲线，再按这个人今天已经卖了多少金币套哪一档
  function exportUnit(terms, i, used) {
    const curve = terms.base / (1 + (terms.volume + i) / terms.depth);
    const u = used == null ? terms.used : used;
    if (u < terms.quota) return Math.max(curve, terms.prot, terms.floor);
    if (u < terms.quota * ECON.expMidN) return Math.max(curve, terms.floor);
    return Math.max(curve, terms.floorLow);
  }
  // 一口气卖 qty 批：逐批算价，额度边走边用
  function exportSeq(terms, qty, fn) {
    let used = terms.used, g = 0, over = 0, first = 0, last = 0;
    for (let i = 0; i < qty; i++) {
      const unit = exportUnit(terms, i, used);
      if (fn && fn(i, unit) === false) return { n: i, g, over, first, last };
      if (used >= terms.quota) over += unit;
      g += unit; used += unit;
      if (!i) first = unit;
      last = unit;
    }
    return { n: qty, g, over, first, last };
  }
  function stationQuote(k, qty, now, uid) {
    const it = ITEMS[k];
    if (!it || it.contraband || it.noRetail && !it.monopoly) return { n: 0, gold: 0 };
    const q = exportSeq(exportTerms(k, now, uid), qty);
    return { n: qty, gold: Math.floor(q.g), raw: q.g, over: q.over, first: Math.round(q.first), last: Math.round(q.last) };
  }
  // 余货计划：单价一路不升，往下卖到低于玩家设定价就停
  function stationQtyAt(k, maxQty, minPrice, now, uid) {
    return exportSeq(exportTerms(k, now, uid), Math.floor(maxQty), (i, unit) => unit >= minPrice).n;
  }
  // 卖给出口：照收，量越大越便宜。返回 { n, gold, unit(均价) }
  function stationSell(k, qty, now, uid) {
    now = now || now0();
    const e = state();
    rollDay(e, now);
    const it = ITEMS[k];
    if (!it || it.contraband || (it.noRetail && !it.monopoly)) return { n: 0, gold: 0, why: '这个不能出口' };
    qty = Math.max(0, Math.floor(qty));
    if (!qty) return { n: 0, gold: 0, why: '数量不对' };
    const q = stationQuote(k, qty, now, uid);
    // 出口收入零头按人累计，满 1 金币补进下一笔（分很多次小批卖也不吃亏）
    const seller = uid && (db().users || []).find((x) => x.id === uid);
    if (seller && q.raw != null) {
      const acc = (seller.expCarry || 0) + q.raw;
      q.gold = Math.floor(acc + 1e-9);
      seller.expCarry = Math.round((acc - q.gold) * 1e6) / 1e6; if (!seller.expCarry) delete seller.expCarry;
    }
    const v = expVol(k, now);
    e.exp[k] = { v: v + qty, at: now };
    if (uid) {
      const dk = dayKey(now);
      if (!e.guard || e.guard.d !== dk) e.guard = { d: dk, u: {} };
      const g = e.guard.u[uid] = e.guard.u[uid] || {};
      g[k] = (g[k] || 0) + qty;
      g.$g = (g.$g || 0) + (q.raw || q.gold);
    }
    if (!it.monopoly) { const s = e.stat.items[k] = e.stat.items[k] || { want: 0, sold: 0, station: 0, short: 0 }; s.station += q.gold; }
    flowAdd('exp', q.gold);
    // over：额度外卖得的钱（这部分出口税按 expTaxOut）
    return { n: qty, gold: q.gold, over: Math.min(q.gold, Math.round(q.over || 0)), unit: Math.round(q.gold / qty), first: q.first, last: q.last };
  }
  // 现在卖一批的收价
  // 不看个人额度的全镇价（第二档）：行情牌、收购估价用
  function stationPrice(k) { return ITEMS[k] ? Math.max(1, Math.round(exportUnit(exportTerms(k), 0, quota()))) : 0; }
  function importPrice(k) { return Math.round((ITEMS[k].noRetail && k === 'fert' ? 9 : price(k) * ECON.importRate)); }

  /* ---------------- 估算（盖房前、经营面板） ---------------- */
  // 估算用的吸客力缓存：attract 要扫全镇铺子，估算每家店又要算所有同行，不缓存的话一次地图请求要几秒。
  // 只给估算（展示用）用，30 秒或铺子数变了就重算；真实卖货结算（run）每轮自己算，不走这里
  const attrCache = { at: 0, n: -1, m: new Map() };
  function attractEst(q, all) {
    const now = Date.now();
    if (now - attrCache.at > 30000 || attrCache.n !== all.length) { attrCache.at = now; attrCache.n = all.length; attrCache.m = new Map(); attrCache.est = new Map(); }
    let v = attrCache.m.get(q);
    if (v === undefined) { v = attract(q, all); attrCache.m.set(q, v); }
    return v;
  }
  // 这家店一天大概能卖多少（满货，按现在的人口和行情）
  // 估算结果也跟着上面的缓存走：自己的用途、格数、建筑、定价、有没有货、店主任何一样变了就重算；同行的变化最多晚 30 秒
  function estimate(p) {
    const all0 = shops();
    if (all0.indexOf(p) < 0) return estimateRaw(p);
    attractEst(p, all0);   // 顺带让缓存按时间/铺子数过期
    const key = [p.shopType, p.size || 1, p.bld || '', markup(p), stocked(p) ? 1 : 0, p.owner, state().N, state().T].join('|');
    const c = attrCache.est && attrCache.est.get(p);
    if (c && c.key === key) return Object.assign({}, c.val);
    const val = estimateRaw(p);
    if (val && attrCache.est) attrCache.est.set(p, { key: key, val: val });
    return val ? Object.assign({}, val) : val;
  }
  function estimateRaw(p) {
    const e = state(), u = B().useOf(p);
    if (!u) return null;
    const pool = Object.keys(POOLS).map((k) => POOLS[k]).find((q) => q.use === p.shopType);
    if (!pool) return null;
    const spend = ECON.spendMul * (pool.base != null ? pool.base + e.N * pool.perRes : e.N * pool.res + e.T * pool.tour) * taste(e, pool.use) * cpi() * (e.shopMul || 1);
    const all = shops();
    const mine = all.indexOf(p) < 0 ? all.concat([p]) : all;
    const rivals = mine.filter((q) => q !== p && q.shopType === p.shopType);
    // 还没盖的（盖房前预估）把自己算进全镇，不能用缓存
    const att = mine === all ? attractEst : attract;
    const wMe = att(p, mine) * Math.pow(ECON.refMarkup / markup(p), ECON.priceExp);
    // 同行按「有货」算权重
    const wOther = rivals.reduce((a, q) => a + att(q, mine) * Math.pow(ECON.refMarkup / markup(q), ECON.priceExp) * (stocked(q) ? 1 : 0.1), 0);
    const share = wMe / (wMe + wOther + outside(pool));
    const gross = spend * share;
    // 成本：按行情价进货的成本（饭馆、咖啡馆有加价）
    const cost = gross / ((pool.mult || 1) * markup(p));
    const L = locInfo(p);
    return { gross: Math.round(gross), cost: Math.round(pool.rooms ? gross * 0.15 : cost), share: Math.round(share * 100), rivals: rivals.length, upkeep: B().upkeepOf(p), pool: pool.name,
      loc: L.base, heat: L.heat, district: L.district };
  }
  function stocked(p) { return Object.keys(p.shelf || {}).some((k) => p.shelf[k] > 0) || p.shopType === 'inn'; }

  /* ---------------- 给前端 ---------------- */
  function board() {
    const e = state();
    rollDay(e, now0());
    const items = {};
    Object.keys(ITEMS).forEach((k) => {
      const it = ITEMS[k];
      const P = price(k), prev = e.prev[k] || P, quote = exportTerms(k);
      items[k] = { name: it.name, P: Math.round(P), P0: Math.round(P0(k)), chg: Math.round((P / prev - 1) * 1000) / 10, serv: it.serv, unit: it.unit,
        glut: !it.noRetail && glut(k), days: it.noRetail ? null : Math.round(stockDays(k) * 10) / 10,
        station: Math.max(1, Math.round(exportUnit(quote, 0, quote.quota))), expQuoteBase: quote.base, expDepth: quote.depth, expVol: quote.volume, expFloor: quote.floor,
        expProt: quote.prot, expFloorLow: quote.floorLow, expQuota: quote.quota, expMidN: ECON.expMidN, expTaxOut: ECON.expTaxOut,
        seed: quote.seed, expBonusN: 0, expBonusRate: 0,
        // 已打开的旧页面仍会读这两个系数，保留到用户刷新。
        guardMul: ECON.expCostFloor, guardMul2: ECON.expCostFloor,
        imp: it.noRetail ? (k === 'fert' ? 9 : null) : importPrice(k), retail: !it.noRetail, fresh: !!it.fresh, food: it.food };
    });
    const ev = e.event && !e.event.none && e.event.pick >= 0 && e.event.d === dayKey(now0()) ? { text: e.event.text, type: e.event.cands[e.event.pick].type, k: e.event.cands[e.event.pick].k || null, name: EVENTS[e.event.cands[e.event.pick].type].name } : null;
    return { flow: e.flow && e.flow.d === dayKey(now0()) ? e.flow : null, cpi: e.cpi || 1, money: moneySupply(), land: e.land || landIdx(e), cap: popCap(), base: basePop(), active: activePlayers(), shopMul: e.shopMul || 1, shopOpen: e.shopOpen || 0, shopCap: e.shopCap || 0, growth: e.growth || 0, taste: e.taste || {}, heat: e.heat || {}, event: ev, N: e.N, T: e.T, sat: { basic: Math.round((e.sat.basic || 0) * 100), all: Math.round((e.sat.all || 0) * 100) }, items: items, hist: e.hist.slice(0, 14) };
  }

  return { seedCost, guardUsed, guardMap, guardGold, quota, invalidate, flowAdd, playerSale, shopDay, cpi, P0, popCap, stockDays, glut, stationQuote, stationQtyAt, expVol, expDepth, locInfo, districtOf, EVENTS, eventAsk, chooseEvent, eventTick, ITEMS, POOLS, ECON, HOURLY, state, price, run, stationSell, stationPrice, importPrice, estimate, board, servLeft, takeServ, shops, attract };
};
