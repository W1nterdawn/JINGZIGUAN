'use strict';
/* 荆紫关 2.0 新玩法（server.js 调用）
 *
 * 财政：政府金库只收不印钱。税（商铺收账、集市成交、地产成交、加工品卖系统）、罚款、手续费进金库；
 *       管理员拨款只能花金库里有的钱，每笔都记账公开。
 * 公告：管理员发，置顶；执法（罚款、拘留）自动公示。
 * 执法：罚款进金库；拘留期间不能生产，庄稼停长、铺子停收，放出来接着来。
 * 钱庄：存取自由，日息从金库出，金库没钱就没有利息；饿死时存款和家产一起没。
 * 地产：自由挂牌、买卖，卖家交 5% 税。
 * 强制收购：住宅（瓦房、四合院）不能强收；其他地出价 ≥ 估值、钱先押上，公示 6 小时，
 *       地主可以接受，或付出价的 30% 守住（会长可以用商会公款代付），守住或过户后保护 7 天。
 *       公示期间这块地冻结：不能盖、拆、改造、退。到期再查一次，变成住宅了就作废退款。
 * 估值：地价按地图现价算（不按上次成交价，免得越炒越高）+ 房子造价 + 种子钱。
 * 商铺：进货（3 天收益 ×1.5）、改造用途（付改造费）、作坊加工农产品。
 * 化肥：系统进口，剩余生长时间减半，每茬一次。
 * 批量：仓库里一键全部收菜、收账、种同一种、施肥（自己干，不收钱）。
 * 雇工：系统托管——人不在也帮你熟了就收、收完按原样补种、铺子每天收一次账，按次收工钱；
 * 商会：有 3 家铺子才能建，建会费进金库；会员铺子 +5%，公款可帮会员守地。
 * 铲除：没熟的庄稼可以铲掉改种，种子钱不退。
 */

const DAY = 86400000, HOUR = 3600000;
// 税：铺子营业税 6%（零售薄利多销）；农产品卖出去 3%（自己吃、自己用不收）；其他成交 5%；股份成交 5%
const TAX = { shop: 0.06, market: 0.05, estate: 0.05, goods: 0.06, farm: 0.03, stock: 0.05 };
const FARM_ITEMS = { radish: 1, tomato: 1, corn: 1, chrys: 1, berry: 1, melon: 1, tobacco: 1, egg: 1, pork: 1, fish: 1 };
// 一笔成交该按哪个税率：农产品 3%，别的 5%
function tradeRate(k) { return FARM_ITEMS[k] ? TAX.farm : TAX.market; }
const FERT_PRICE = 20;                 // 系统进口零售价，一袋管一格；农资店可以卖得更便宜
// 收购：出价至少等于估值，冻结、公示 6 小时；服务费 5%（守住了 3% 补偿地主，2% 进金库）；
// 守地统一冻结出价的 50%（不花钱，到期原数退回），取消保护期；可以预设自动守地，存款也能用
const TAKEOVER = { mult: 1, notice: 6 * HOUR, fee: 0.05, feeToOwner: 0.03, ladder: [0.5], window: 7 * DAY, protect: 0, defend: 0.5, raise: 0.1, extend: HOUR };
const BANK_RATE = 0.001;               // 日息 0.1%
const CHAMBER = { minShops: 3, fee: 5000, boost: 0.05 };
// 招街坊：日薪不低于系统伙计、最多 3 倍；每个老板同时贴 3 张单；每人同时给 2 家帮工
const REPORT_DEPOSIT = 50;
// 私烟：烟叶在作坊里私自卷成私烟，在码头黑市卖，全天都收。白天每卖一次有 8% 撞上稽查，夜里（晚上 8 点到早上 5 点）4%（举报已取消）。
// 查实：没收身上的私烟、罚 30%（至少 500）、拘留 10 分钟；不查封作坊。黑市每天最多收 30 包
const CONTRA = { fineMin: 500, fineRate: 0.3, hours: 10 / 60, catch: 0.08, catchNight: 0.04, from: 20, to: 5, price: 600, nightCap: 200, dayCap: 200 };
const POPPY = CONTRA;   // 旧名字
// 偷菜：熟了 1 小时没收，街坊能顺手摘一成（至少 1 个）；每茬最多被摘 2 次，每人每天最多摘 10 次；稻草人 60 金币护 3 天
const STEAL = { after: HOUR, share: 0.1, perCrop: 2, perDay: 10, scarecrow: 60, scareDays: 3 };
// 下江捕鱼：租船 30，一小时回来，打 0～4 条；每人每天 3 趟，全镇每天最多 40 条
const FISHING = { cost: 30, hours: 1, max: 4, perDay: 3, townCap: 40 };
const STAFF_EVERY = Number(process.env.HIRE_EVERY) || 60000;   // 伙计每分钟巡一遍
const LEDGER_MAX = 300, NOTICE_MAX = 60;

// 加工品卖系统大约是原料的 1.9 倍（再交 10% 税）
const GOODS = {
  pickle: { name: '腌萝卜', sell: 72, food: 50 },
  ketchup: { name: '番茄酱', sell: 280, food: 60 },
  jam: { name: '草莓酱', sell: 600, food: 70 },
  juice: { name: '西瓜汁', sell: 700, food: 90 },
  lafish: { name: '腊鱼', sell: 330, food: 80 },
  lapork: { name: '腊肉', sell: 560, food: 90 },
  smokes: { name: '私烟', sell: 600, food: 0, contraband: true }
};
// 加工：一个位子做一批。in 一批要的原料，out 一批出几件（腌缸、晾架一次能放好多），time 一批多久
// 时长按现实排：榨汁最快，熬酱居中，腌菜、腊货最慢；加价跟工序走，每个位子每小时加价都在 60–100 左右
const RECIPES = {
  juice: { in: { melon: 1 }, out: 1, time: 20 * 60000 },
  ketchup: { in: { tomato: 3 }, out: 1, time: 20 * 60000 },
  jam: { in: { berry: 2 }, out: 1, time: 40 * 60000 },
  pickle: { in: { radish: 30 }, out: 10, time: 2 * 60 * 60000 },
  lafish: { in: { fish: 16 }, out: 8, time: 4 * 60 * 60000 },
  lapork: { in: { pork: 16 }, out: 8, time: 8 * 60 * 60000 },
  smokes: { in: { tobacco: 2 }, out: 1, time: 120 * 60000, illegal: true }
};
const OTHER = { fert: { name: '化肥' }, egg: { name: '鸡蛋' }, pork: { name: '猪肉' }, fish: { name: '鲜鱼' } };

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
    // 镇政府启动资金 100000（只加一次，记进收支公开）
    if (!d.gov.seedFund) {
      d.gov.treasury = Math.round((d.gov.treasury || 0) + 100000);
      d.gov.ledger.unshift({ at: Date.now(), kind: 'fund', amount: 100000, text: '镇政府启动资金' });
      d.gov.seedFund = true;
    }
    // 第二笔：改建住宅启动资金 1000000（只加一次，记进收支公开）
    // 一次性修正：拆了重建的养殖接上了旧建筑的出栏时间（喂的时间早于盖好的时间），清成「空着」；不是养殖的房子留着的出栏时间也清掉
    if (!d.gov.fixRanch1107 && d.world && Array.isArray(d.world.plots)) {
      const RANCH = { coop: 1, pigpen: 1, pond: 1 };
      d.world.plots.forEach((q) => {
        if (!q || q.kind !== 'shop') return;
        if (RANCH[q.shopType]) { if (q.readyAt && q.fedAt && q.builtAt && q.fedAt < q.builtAt) { q.readyAt = 0; delete q.fedAt; } }
        else if (q.readyAt) { q.readyAt = 0; delete q.fedAt; }
      });
      d.gov.fixRanch1107 = Date.now();
    }
    if (!d.gov.seedFund2) {
      d.gov.treasury = Math.round((d.gov.treasury || 0) + 1000000);
      d.gov.ledger.unshift({ at: Date.now(), kind: 'fund', amount: 1000000, text: '镇政府启动资金（改建住宅）' });
      d.gov.seedFund2 = true;
    }
    ['notices', 'reports', 'estate', 'takeovers', 'chambers'].forEach((k) => { if (!Array.isArray(d[k])) d[k] = []; });
    delete d.jobs;
    // 一次性：举报取消，还在待核实的举报结束掉、押金原数退给举报人（只退一次）；已处理的记录不动
    if (!d.gov.closeReports1108) {
      let n = 0, sum = 0;
      d.reports.forEach((r) => {
        if (r.status !== 'open') return;
        const dep = r.deposit != null ? r.deposit : REPORT_DEPOSIT;
        const u = (d.users || []).find((x) => x.id === r.reporter);
        if (u && dep > 0) { u.gold = (u.gold || 0) + dep; n++; sum += dep; book(u, 'in', 'deposit', dep, '举报取消，押金退回'); }
        r.status = 'closed'; r.closedWhy = '举报取消，押金退回';
      });
      d.gov.closeReports1108 = { at: Date.now(), n: n, sum: sum };
    }
    (d.users || []).forEach((u) => {
      // 免费第一块地：已经有过地的人视为用过了
      if (u.freeUsed === undefined) {
        const had = d.world && d.world.plots && d.world.plots.some((p) => p && p.owner === u.id);
        u.freeUsed = !!(had || u.gotStarter);
      }
      if (typeof u.bank !== 'number') u.bank = 0;
      // 罂粟换成烟叶
      if (u.bag && (u.bag.poppy || u.bag.poppy_seed)) {
        u.bag.tobacco = (u.bag.tobacco || 0) + (u.bag.poppy || 0) + (u.bag.poppy_seed || 0);
        delete u.bag.poppy; delete u.bag.poppy_seed;
      }
      delete u.poppyAt;
    });
    ((d.world || {}).plots || []).forEach((p) => { if (p && p.crop === 'poppy') p.crop = 'tobacco'; });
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
        voidTk(t, 'void', d);
      } else if (t.state !== 'open') conv(t);
    });
    (d.reports || []).forEach((r) => { conv(r); });
  }

  /* ---------------- 金库 ---------------- */
  // 日合计独立保存，明细截断不影响总额；旧记录不全时明确标记。
  function fiscalDay(now, g = db().gov) {
    const d = D.dateKey(now);
    if (!g.ledgerDay || g.ledgerDay.d !== d) {
      const rows = (g.ledger || []).filter((x) => D.dateKey(x.at) === d);
      g.ledgerDay = { d, n: rows.length, in: 0, out: 0, partial: rows.length >= LEDGER_MAX };
      rows.forEach((x) => { if (x.amount >= 0) g.ledgerDay.in += x.amount; else g.ledgerDay.out -= x.amount; });
    }
    return g.ledgerDay;
  }
  function ledger(kind, amount, text, g = db().gov) {
    const now = Date.now(), day = fiscalDay(now, g), n = Math.round(amount);
    day.n++; if (n >= 0) day.in += n; else day.out -= n;
    g.treasury = Math.round((g.treasury || 0) + amount);   // 允许为负：该付的照付，欠着的靠税、租、费慢慢补回来
    g.ledger.unshift({ at: Date.now(), kind: kind, amount: Math.round(amount), text: String(text).slice(0, 80) });
    if (g.ledger.length > LEDGER_MAX) g.ledger.length = LEDGER_MAX;
  }
  // 税：按纳税人、税种累计带小数的应纳税额，满 1 金币才扣，零头留在 u.taxCarry 里（存盘，重启不丢）。
  // 拆成很多小笔交易也一分不少；只把这次实际扣到的整数计入金库和税收统计
  function tax(kind, amount, text, payer) {
    const a = Math.max(0, Number(amount) || 0);
    let t;
    if (payer) {
      const c = payer.taxCarry = payer.taxCarry || {};
      const acc = (c[kind] || 0) + a;
      t = Math.floor(acc + 1e-9);
      const rest = Math.round((acc - t) * 1e6) / 1e6;
      if (rest > 0) c[kind] = rest; else delete c[kind];
    } else t = Math.floor(a + 1e-9);
    if (t > 0) {
      const E = D.Econ && D.Econ(); if (E && E.flowAdd) E.flowAdd('tax', t);
      ledger('tax', t, text);
    }
    return t;
  }

  /* ---------------- 拘留 ---------------- */
  function detained(u, now) { return !!(u && u.detainedUntil && u.detainedUntil > (now || Date.now())); }
  // 拘留只管人：本人不能生产买卖；庄稼照长、铺子照开、伙计照干。只有出事的那块地另外查封
  function release(u) {
    delete u.detainedUntil; delete u.detainedAt; delete u.detainReason;
  }
  function detain(u, hours, reason, by, quiet) {
    const now = Date.now();
    if (detained(u, now)) u.detainedUntil += hours * HOUR;
    else { u.detainedAt = now; u.detainedUntil = now + hours * HOUR; }
    u.detainReason = reason;
    if (!quiet) notice('执法公示', u.name + ' 被拘留 ' + (hours < 1 ? Math.round(hours * 60) + ' 分钟' : hours + ' 小时') + '：' + reason, by, true);
  }
  // 罚款先扣身上的，不够再扣钱庄存款（存钱躲不了罚款）；两边都没有就罚到 0 为止
  function fine(u, amount, reason, by, quiet) {
    const want = Math.max(0, Math.round(amount));
    const cash = Math.max(0, Math.min(u.gold || 0, want));
    const bank = Math.max(0, Math.min(u.bank || 0, want - cash));
    u.gold = (u.gold || 0) - cash;
    u.bank = (u.bank || 0) - bank;
    const f = cash + bank;
    if (f) { ledger('fine', f, u.name + ' 罚款：' + reason); book(u, 'out', 'fine', f, reason); }
    if (!quiet) notice('执法公示', u.name + ' 罚款 ' + f + (bank ? '（其中存款扣 ' + bank + '）' : '') + (f < want ? '，钱不够，应罚 ' + want : '') + '：' + reason, by, false);
    return f;
  }
  // 拘留时不能做的事：生产和买卖。守地、接受收购、撤自己的挂牌和收购、存取钱、吃饭这些保住家产的事照样能做
  const PRODUCTION = /^\/api\/(world\/(buy|plant|harvest|build|collect|demolish)|town\/(bag\/sell|market|wanted|transfer)|g2\/(estate(\/[^/]+\/buy)?$|takeover$|fert|uproot|workshop|work)|biz\/(build|convert|price|shelf|import|collect|fert|partner|buy|order|ranch|shopsBatch))/;
  function gate(me, p, method) {
    if (method === 'GET' || method === 'DELETE' || !detained(me)) return null;
    if (!PRODUCTION.test(p)) return null;
    const ms = me.detainedUntil - Date.now();
    return '拘留中，' + (ms < HOUR ? Math.max(1, Math.ceil(ms / 60000)) + ' 分钟' : Math.ceil(ms / HOUR) + ' 小时') + '后放出来';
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
      if (j.readyAt <= Date.now()) owner.bag[j.recipe] = (owner.bag[j.recipe] || 0) + (j.out || j.qty);
      else for (const k in r.in) owner.bag[k] = (owner.bag[k] || 0) + r.in[k] * j.qty;
    });
    delete spot.work;
  }
  // 估值：地图现价 + 房子（建筑、装修、货架上的货）+ 种子钱
  function valueOf(spot) {
    const n = spot.size || 1;
    let v = landPrice(spot);
    if (spot.kind === 'shop') v += D.Biz().buildValue(spot);
    else if (spot.crop && D.CROPS[spot.crop]) v += (D.CROPS[spot.crop].seed || 0) * n;
    return Math.round(v);
  }
  function settlePendingTo(spot, owner, why) { return D.Biz().collect(owner, spot, ' ' + why + '前结清的营业税'); }
  function settlePlotDebt(spot, owner, note) {
    if (!(spot.pending < 0)) return;
    const due = Math.floor(-spot.pending);
    if (owner && due > 0) {
      const cash = Math.min(due, Math.max(0, owner.gold || 0));
      const bank = Math.min(due - cash, Math.max(0, owner.bank || 0));
      if (bank > 0) owner.bank -= bank;
      owner.gold = (owner.gold || 0) - (due - bank);
      book(owner, 'out', 'upkeep', due, note);
    }
    spot.pending = 0;
  }

  const RECLAIM_DELAY = 7 * DAY;
  function plotInUse(spot, now) {
    if (spot.stockCompany || (D.Stock && D.Stock().shared(spot)) || spot.starter || spot.sealedUntil > now || spot.crop || spot.order) return true;
    if (!spot.kind || spot.kind === 'farm') return false;
    if (spot.kind !== 'shop') return true;
    const use = D.Biz().useOf(spot);
    if (!use || use.res || use.tourist) return true; // 住宅及持续接客的民宿视为在用
    return !!(spot.readyAt || spot.pending > 0 || spot.bplan || spot.wplan || (spot.partners || []).length
      || (spot.offers || []).length || (spot.imports || []).length || (spot.work || []).length
      || Object.values(spot.shelf || {}).some((n) => n > 0) || Object.values(spot.open || {}).some((n) => n > 0));
  }

  // 保留多格地的分组，回收到公共土地。
  function releasePlot(spot) {
    const w = db().world;
    W.parcelCells(w, aIdx(spot)).forEach((i) => {
      const { x, y } = w.plots[i];
      w.plots[i] = { x, y, owner: null, kind: null };
    });
  }

  function compensateStreets(anchors) {
    const d = db(), biz = D.Biz(), stock = D.Stock();
    // Freeze all appraisals before any shop leaves its commercial district.
    const claims = anchors.map(a => {
      const spot = d.world.plots[a], owner = userOf(spot.owner);
      if (!owner) throw Error('沿街拆迁找不到产权人：' + a);
      const market = stock.marketFor(spot);
      let amount = market ? stock.assetValue(spot) : valueOf(spot);
      const cells = typeof W.parcelCells === 'function' ? W.parcelCells(d.world, a) : [a];
      const lostCell = typeof W.canBuy === 'function' && cells.some((i) => !W.canBuy(i % W.W, Math.floor(i / W.W)));
      if (lostCell) {
        const minLand = Math.max(spot.price || 0, (spot.size || cells.length || 1) * 300);
        const curLand = landPrice(spot);
        if (minLand > curLand) amount = Math.round(amount + (minLand - curLand));
      }
      if (!Number.isSafeInteger(amount) || amount <= 0) throw Error('沿街地产估值无效：' + a);
      return { a, spot, owner, market, amount };
    });
    for (const { a, spot, owner, market, amount } of claims) {
      const note = '沿街拆迁（' + spot.x + ',' + spot.y + '）';
      if (spot.kind === 'shop') biz.collectPending(owner, spot, '拆迁结清');
      settlePlotDebt(spot, owner, '拆迁结清旧开支');
      returnWork(spot, owner);
      biz.importsHome(owner, spot);
      if (biz.isRanch(spot) && spot.readyAt) biz.ranchCollect(owner, spot);
      if (market) {
        biz.unshelf(spot, owner); // Stock appraisals exclude personal inventory.
        stock.compensateAsset(market, amount, note);
      } else {
        owner.gold += amount;
        book(owner, 'in', 'refund', amount, note);
        biz.payPartnersOnSale(spot, amount, owner);
      }
      ledger('refund', -amount, owner.name + ' ' + note);
      dropDeals(spot);
      for (const c of d.chambers || []) if (c.hall === a) c.hall = null;
      D.townNote(owner.name + ' 的地产' + note + '，按估值补偿 ' + amount + ' 金币');
    }
  }

  function reclaimStockPlot(spot, owner) {
    if (owner) {
      returnWork(spot, owner);
      D.Biz().unshelf(spot, owner);
      D.Biz().importsHome(owner, spot);
      settlePlotDebt(spot, owner, '退市回收前结清开支');
    }
    dropDeals(spot);
    releasePlot(spot);
  }

  function reclaimIdle(now) {
    const d = db(), w = d.world;
    const protectedPlots = new Set();
    (d.estate || []).forEach((e) => protectedPlots.add(e.a));
    (d.takeovers || []).forEach((t) => { if (t.state === 'open') protectedPlots.add(t.a); });
    (d.chambers || []).forEach((c) => { if (c.hall != null) protectedPlots.add(c.hall); });
    const owners = new Map(d.users.map((u) => [u.id, u]));
    let changed = false, reclaimed = false;
    w.plots.forEach((spot, i) => {
      if (!spot || !spot.owner || (w.part && w.part[i] >= 0 && w.part[i] !== i)) return;
      const owner = owners.get(spot.owner);
      if (!owner || protectedPlots.has(i) || plotInUse(spot, now)) {
        if (spot.reclaimAt) { delete spot.reclaimAt; changed = true; }
        return;
      }
      if (!spot.reclaimAt) {
        // 旧存档首次观察到空置时开始计时，留满七天。
        spot.reclaimAt = now + RECLAIM_DELAY; changed = true;
        return;
      }
      if (spot.reclaimAt > now) return;
      const back = Math.max(0, Math.round((spot.price || 0) / 2));
      owner.gold = (owner.gold || 0) + back;
      book(owner, 'in', 'refund', back, '荒废回收退款');
      if (spot.landTreasury && back > 0) ledger('land', -back, owner.name + ' 的荒地回收退款');
      settlePlotDebt(spot, owner, '荒废回收前结清开支');

      releasePlot(spot);
      D.townNote(owner.name + ' 的一块闲置地产已回收，退 ' + back + ' 金币');
      changed = reclaimed = true;
    });
    if (reclaimed) D.Biz().invalidate();
    return changed;
  }

  // 整块地过户：先把铺子的账结给原主、作坊的活还给原主。
  // price 只记地价部分（退地按它退一半），整笔成交价另记 paid，估值不受成交价影响
  function transfer(spot, toId, price, taxPaid = 0) {
    const from = userOf(spot.owner);
    settlePendingTo(spot, from, '过户');
    if (spot.stock && D.Stock) D.Stock().wholeSale(spot, price - taxPaid, toId);
    else if (from) {
      from.gold = (from.gold || 0) + price - taxPaid;
      book(from, 'in', 'land', price - taxPaid, taxPaid ? '卖地成交' : '地产成交');
    }
    returnWork(spot, from);
    D.Biz().unshelf(spot, from);                       // 货架上的货归原主
    if (spot.stock && from) {
      D.Biz().importsHome(from, spot);
      delete spot.open;
      delete spot.bplan;
      delete spot.wplan;
    }
    D.Biz().payPartnersOnSale(spot, price, from);      // 合伙人按股分卖价
    settlePlotDebt(spot, from, '过户结清旧开支');
    delete spot.offers;
    W.setParcelOwner(db().world, aIdx(spot), toId);
    spot.price = Math.min(Math.round(price), landPrice(spot));
    spot.paid = Math.round(price);
    spot.boughtAt = Date.now();
    delete spot.reclaimAt;
    delete spot.starter;
    delete spot.protectUntil;
    if (!spot.stock) delete spot.title;
    const k = aIdx(spot);
    db().estate = db().estate.filter((e) => e.a !== k);
    db().takeovers.filter((t) => t.a === k && t.state === 'open').forEach((t) => voidTk(t));
    D.Biz().invalidate();
  }
  // 收购作废：买家的出价、守地冻结的钱原数退回（服务费不退）
  function voidTk(t, state, d = db()) {
    if (t.state !== 'open') return;
    const b = (d.users || []).find((u) => u.id === t.by);
    if (b) { b.gold = (b.gold || 0) + t.offer; book(b, 'in', 'unfreeze', t.offer, '收购款退回'); }
    unfreeze(t, d);
    t.state = state || 'void';
  }
  // 冻结守地的钱：先用身上的，不够再动存款
  function freeze(u, cost, useBank) {
    const cash = Math.max(0, Math.min(u.gold || 0, cost)), rest = cost - cash;
    if (rest > 0 && (!useBank || (u.bank || 0) < rest)) return false;
    u.gold = (u.gold || 0) - cash;
    if (rest > 0) u.bank -= rest;
    book(u, 'out', 'freeze', cost, '守地冻结');
    return true;
  }
  const TK_LOG_MAX = 40;
  function tkLog(t, ev) {
    if (!t) return;
    t.log = Array.isArray(t.log) ? t.log : [];
    t.log.push(ev);
    if (t.log.length > TK_LOG_MAX) t.log.splice(0, t.log.length - TK_LOG_MAX);
  }
  function seedTkLog(t, d = db()) {
    if (!t || (Array.isArray(t.log) && t.log.length)) return;
    const fee = t.fee != null ? t.fee : Math.round(t.offer * TAKEOVER.fee);
    t.log = [{ kind: 'open', at: t.at || Date.now(), uid: t.by, name: nameOf(t.by), offer: t.offer, fee: fee }];
    if (t.defend) {
      const ch = t.defend.cid ? (d.chambers || []).find((x) => x.id === t.defend.cid) : null;
      t.log.push({
        kind: 'defend', at: t.defend.at || t.at || Date.now(), uid: t.defend.by, name: nameOf(t.defend.by),
        cid: t.defend.cid || '', cname: ch ? ch.name : (t.defend.cid ? '商会' : ''),
        amount: t.defend.amount || Math.round(t.offer * (t.rate || TAKEOVER.defend)),
        offer: t.offer, auto: !!t.defend.auto
      });
    }
  }
  function autoDefend(t, owner) {
    const ad = owner.autoDefend;
    if (!ad || !ad.on) return false;
    const cost = Math.round(t.offer * (t.rate || TAKEOVER.defend));
    if (ad.max && cost > ad.max) return false;
    if (!freeze(owner, cost, ad.bank !== false)) return false;
    const now = Date.now();
    t.defend = { by: owner.id, amount: cost, at: now, auto: true };
    tkLog(t, { kind: 'defend', at: now, uid: owner.id, name: owner.name, amount: cost, offer: t.offer, auto: true });
    return true;
  }
  function unfreeze(t, d = db()) {
    const f = t.defend;
    if (!f) return;
    if (f.cid) {
      const c = (d.chambers || []).find((x) => x.id === f.cid);
      if (c) {
        c.fund = (c.fund || 0) + f.amount;
        const owner = (d.users || []).find((u) => u.id === t.owner);
        clog(c, '守地解冻' + (owner ? ' · ' + owner.name : ''), f.amount);
      } else {
        // 最后一位会员被清档时，商会仍可能替已退会的人守地。
        // 等收购结算后再按解散规则归入金库，期间继续守地。
        ledger('fee', f.amount, '已解散商会的守地冻结款归公', d.gov);
      }
    } else {
      const owner = (d.users || []).find((u) => u.id === f.by);
      if (owner) {
        owner.gold = (owner.gold || 0) + f.amount;
        book(owner, 'in', 'unfreeze', f.amount, '守地解冻');
      }
    }
    t.defend = null;
  }

  // 城隍庙丰收签：当天种下的庄稼长得快
  function growMul(uid) {
    const u = (db().users || []).find((x) => x.id === uid), l = u && u.luck;
    return l && l.d === D.dateKey(Date.now()) && l.grow || 1;
  }
  function plantOn(q, crop, now) {
    delete q.reclaimAt;
    q.crop = crop; q.plantedAt = now; q.readyAt = now + Math.round(D.CROPS[crop].grow * growMul(q.owner)); delete q.fert;
  }
  function finishFarmRound(q) {
    delete q.reclaimAt;
    if (!q.orderGrowing) return;
    delete q.orderGrowing;
    if (!(q.orderLeft > 0)) { delete q.order; delete q.orderLeft; }
  }
  // 收一块地的菜（大田 +25%；偶尔捡到罂粟种子），进 who 的仓库
  function harvestOne(who, q) {
    let got = q.size || 1;
    if (got >= (D.BIG_FIELD || 9)) got = Math.round(got * 1.25);
    got = Math.max(1, got - (q.stolen || 0)); delete q.stolen; delete q.stealers;
    who.bag = who.bag || {};
    who.bag[q.crop] = (who.bag[q.crop] || 0) + got;
    q.crop = null; q.plantedAt = 0; q.readyAt = 0; delete q.fert;
    finishFarmRound(q);
    return got;
  }
  // 收一家铺子的账（交 10% 税、分给合伙人），进 who 的金币
  function collectOne(who, q) { return D.Biz().collect(who, q); }

  /* ---------------- 私烟：查有没有现货、处罚 ---------------- */
  function dayRoll(u) { return D.dayRoll(u); }
  function punishSmokes(t, by, why) {
    const now = Date.now();
    t.bag = t.bag || {};
    const had = t.bag.smokes || 0;
    delete t.bag.smokes;
    // 作坊不查封、正在卷的也不动：只没收身上带的
    const f = fine(t, Math.max(CONTRA.fineMin, ((t.gold || 0) + (t.bank || 0)) * CONTRA.fineRate), '贩卖私烟（' + why + '，没收 ' + had + ' 包）', by);
    detain(t, CONTRA.hours, '贩卖私烟', by);
    return f;
  }
  // 晚上 8 点到第二天 5 点算同一晚
  function nightKey(t) { return D.dateKey(t - 6 * HOUR); }

  /* ---------------- 下江捕鱼 ---------------- */
  function finishTrip(u) {
    const d = db(), dk = D.dateKey(Date.now());
    if (!d.river || d.river.d !== dk) d.river = { d: dk, n: 0 };
    let n = Math.min(u.trip.n, FISHING.townCap - d.river.n);
    n = Math.max(0, n);
    d.river.n += n;
    if (n) { u.bag = u.bag || {}; u.bag.fish = (u.bag.fish || 0) + n; }
    u.tripLast = { at: Date.now(), n: n };
    delete u.trip;
    if (n) D.townNote(u.name + ' 下江打回 ' + n + ' 条鱼');
  }

  /* ---------------- 定时结算（每个请求顺手跑一下） ---------------- */
  function tick(now) {
    let changed = false;
    users().forEach((u) => {
      if (u.detainedUntil && u.detainedUntil <= now) { release(u); changed = true; }
    });
    db().takeovers.forEach((t) => {
      if (t.state !== 'open' || t.endsAt > now) return;
      const spot = db().world.plots[t.a];
      const owner = spot && userOf(spot.owner);
      const buyer = userOf(t.by);
      if (!spot || !owner || !buyer || spot.owner !== t.owner || D.Biz().isRes(spot)) { voidTk(t); changed = true; return; }
      if (t.defend) {
        // 守住了：双方冻结的钱原数退回，服务费里 3% 补偿地主
        voidTk(t, 'defended');
        const comp = Math.round(t.offer * TAKEOVER.feeToOwner);
        if (comp && (t.fee || 0) >= comp) { owner.gold = (owner.gold || 0) + comp; book(owner, 'in', 'compensation', comp, '守地补偿'); ledger('fee', -comp, '收购没成，服务费补偿 ' + owner.name); }
        delete spot.protectUntil;
        D.townNote(owner.name + ' 守住了自己的地，' + buyer.name + ' 的收购没成');
        changed = true; return;
      }
      // 没守：过户，原地主拿全部出价（服务费买家发起时已经交过）
      t.state = 'done';
      transfer(spot, buyer.id, t.offer);
      D.townNote(buyer.name + ' 强制收购了 ' + owner.name + ' 的地，付 ' + t.offer);
      changed = true;
    });
    if (D.Biz().runStaff(now, STAFF_EVERY)) changed = true;
    // 下江的船回来了
    users().forEach((u) => { if (u.trip && u.trip.back <= now) { finishTrip(u); changed = true; } });
    // 只留最近 50 条结束了的收购记录
    const tk = db().takeovers;
    if (tk.length > 80) db().takeovers = tk.filter((t) => t.state === 'open').concat(tk.filter((t) => t.state !== 'open').slice(-50));
    return changed;
  }
  // 钱庄日息：从金库付（金库可以为负）
  function bankInterest(u, now) {
    const day = Math.floor((now + 8 * HOUR) / DAY);
    if (!u.bankDay) { u.bankDay = day; return false; }
    const days = Math.min(30, day - u.bankDay);
    if (days <= 0) return false;
    u.bankDay = day;
    if (!u.bank) return true;
    // 利息零头累计（原来每天向下取整，存款不到 1000 永远拿不到利息）
    const acc = (u.bankCarry || 0) + u.bank * BANK_RATE * days;
    const want = Math.floor(acc + 1e-9);
    const pay = want;   // 金库不够也照付（金库可以为负）
    u.bankCarry = Math.round((acc - want) * 1e6) / 1e6; if (!u.bankCarry) delete u.bankCarry;
    if (pay > 0) { u.bank += pay; book(u, 'in', 'interest', pay, '存款利息'); ledger('interest', -pay, u.name + ' 的存款利息'); }
    return true;
  }

  // 地退了 / 拆了：这块地上的挂牌撤掉、收购作废（押金退回）
  function dropDeals(spot) {
    const k = aIdx(spot);
    db().estate = db().estate.filter((e) => e.a !== k);
    db().takeovers.forEach((t) => { if (t.a === k && t.state === 'open') voidTk(t); });
  }

  /* ---------------- 有人饿死 / 被删号：清理他占着的东西 ---------------- */
  function onReset(u, deleted) {
    if (deleted && D.Stock) D.Stock().onReset(u);
    const d = db();
    d.estate = d.estate.filter((e) => e.seller !== u.id);
    d.takeovers.forEach((t) => {
      if (t.state !== 'open') return;
      if (t.owner === u.id) voidTk(t);
      else if (t.by === u.id) { unfreeze(t); ledger('fee', t.offer, u.name + ' 的收购押金充公'); t.state = 'void'; }
    });
    users().forEach((x) => { if (x.staff) x.staff = x.staff.filter((s) => s.who !== u.id); });   // 他在别人家帮的工也散了
    leaveChamber(u, true);
    u.bank = 0;
    u.staff = [];
    delete u.pigFeed;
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
  function hallName(c) {
    const p = db().world.plots[c.hall];
    if (!p || p.kind !== 'shop' || p.owner !== c.leader) { delete c.hall; return ''; }
    return p.title || (D.Biz().useOf(p) || {}).name || '会馆';
  }
  function chamberOf(u) { return u && u.chamber ? db().chambers.find((c) => c.id === u.chamber) : null; }
  function shopsOf(u) { return W.plotsOf(db().world, u.id).filter((p) => D.Biz().isComm(p)); }
  function chamberHasFrozenFunds(c) {
    return db().takeovers.some((t) => t.state === 'open' && t.defend && t.defend.cid === c.id);
  }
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

  /* ---------------- 物品 ---------------- */
  function itemName(k) { return (D.CROPS[k] || GOODS[k] || OTHER[k] || {}).name || k; }
  // 每人今天的进出账（按类记，给仓库页的「今日账本」看）；只留今天和昨天
  function cpi() { const E = D.Econ && D.Econ(); return (E && E.cpi) ? E.cpi() : 1; }
  function fertPrice() { return Math.round(FERT_PRICE * cpi()); }
  function fishCost() { return Math.round(FISHING.cost * cpi()); }
  function scareCost() { return Math.round(STEAL.scarecrow * cpi()); }
  const INNER_CATS = { stock: 1, market: 1, land: 1, transfer: 1, shopbuy: 1, food: 1 };
  const SINK_CATS = { seed: 1, wage: 1, upkeep: 1, build: 1, import: 1, fert: 1, feed: 1, other: 1 };
  function book(u, dir, cat, n, note) {
    n = Math.round(Number(n) || 0);
    if (!u || n <= 0) return;
    const dk = D.dateKey(Date.now());
    if (!u.book || u.book.d !== dk) { if (u.book && u.book.d) u.bookPrev = u.book; u.book = { d: dk, in: {}, out: {} }; u.bookLog = (u.bookLog || []).filter((x) => x.at > Date.now() - 2 * DAY); }
    u.book[dir][cat] = (u.book[dir][cat] || 0) + n;
    // 明细：最近 80 笔（今天、昨天），账本里能一笔笔看、能删
    u.bookLog = u.bookLog || [];
    // 同一类、同一备注、两小时内的零碎账（比如铺子开支每几分钟扣一点）合成一笔，记上次数
    const nt = note ? String(note).slice(0, 40) : '', now = Date.now();
    let same = null;
    for (let i = u.bookLog.length - 1; i >= Math.max(0, u.bookLog.length - 12); i--) { const x = u.bookLog[i]; if (x.dir === dir && x.cat === cat && (x.note || '') === nt && D.dateKey(x.at) === dk && now - x.at < 2 * 3600000) { same = i; break; } }
    if (same != null) { const x = u.bookLog.splice(same, 1)[0]; x.n += n; x.c = (x.c || 1) + 1; x.at = now; u.bookLog.push(x); }
    else u.bookLog.push({ id: now.toString(36) + Math.random().toString(36).slice(2, 6), at: now, dir: dir, cat: cat, n: n, note: nt });
    if (u.bookLog.length > 80) u.bookLog.splice(0, u.bookLog.length - 80);
    // 两条线：玩家之间的钱只在支出那边算一次（内循环）；花到镇外的算外循环流出
    const E = D.Econ && D.Econ();
    if (E && E.flowAdd && dir === 'out' && cat !== 'freeze') E.flowAdd(INNER_CATS[cat] ? 'inner' : SINK_CATS[cat] ? 'sink' : 'other', n);
  }
  // 一批的量词：一车西瓜、一筐萝卜、一桶西瓜汁
  function unitOf(k) { const it = D.Econ && D.Econ().ITEMS[k]; return (it && it.bu) || '份'; }
  function sellable(k) { const it = D.Econ().ITEMS[k]; return !!(it && !it.contraband); }
  // 玩家之间能交易的：烟叶专卖、私烟违法，都不能挂
  function tradable(k) { const it = D.Econ().ITEMS[k]; return !!(it && !it.contraband && !it.monopoly); }

  /* ---------------- 给前端的数据 ---------------- */
  function takeoverView(t, me, d) {
    const rate = t.rate || TAKEOVER.defend;
    const fee = t.fee != null ? t.fee : Math.round(t.offer * TAKEOVER.fee);
    const freezeNeed = Math.round(t.offer * rate);
    const comp = Math.round(t.offer * TAKEOVER.feeToOwner);
    const nextMin = Math.max(t.offer + 1, Math.ceil(t.offer * (1 + TAKEOVER.raise)));
    const nextFreeze = Math.round(nextMin * rate);
    const spot = d.world && d.world.plots ? d.world.plots[t.a] : null;
    let val = 0;
    if (spot && spot.owner) {
      try { val = spot.stock && D.Stock ? D.Stock().assetValue(spot) : valueOf(spot); } catch (e) { val = 0; }
    }
    const ch = t.defend && t.defend.cid ? (d.chambers || []).find((x) => x.id === t.defend.cid) : null;
    const defChamber = ch ? ch.name : (t.defend && t.defend.cid ? '商会' : '');
    const defName = t.defend ? (t.defend.cid ? '商会「' + defChamber + '」' : nameOf(t.defend.by) + (t.defend.auto ? '（自动）' : '')) : '';
    const fgOf = (uid) => { const u = userOf(uid); return (u && u.fg) || ''; };
    const baseLog = Array.isArray(t.log) && t.log.length ? t.log.slice() : (function () {
      const fb = [{ kind: 'open', at: t.at || Date.now(), uid: t.by, name: nameOf(t.by), offer: t.offer, fee: fee }];
      if (t.defend) fb.push({ kind: 'defend', at: t.defend.at || t.at || Date.now(), uid: t.defend.by, name: nameOf(t.defend.by), cid: t.defend.cid || '', cname: defChamber, amount: t.defend.amount || freezeNeed, offer: t.offer, auto: !!t.defend.auto });
      return fb;
    })();
    const firstEv = baseLog[0];
    if (firstEv && (firstEv.kind === 'self' || firstEv.kind === 'bid') && firstEv.prevOffer > 0) {
      const pre = [{
        kind: 'open',
        at: t.at || firstEv.at,
        uid: firstEv.kind === 'self' ? (firstEv.uid || '') : '',
        name: firstEv.kind === 'self' ? (firstEv.name || nameOf(firstEv.uid)) : (firstEv.prevBy || '前轮竞价'),
        offer: firstEv.prevOffer,
        fee: Math.round(firstEv.prevOffer * TAKEOVER.fee)
      }];
      if (firstEv.broke > 0) {
        pre.push({
          kind: 'defend',
          at: firstEv.at,
          uid: t.owner,
          name: nameOf(t.owner),
          amount: firstEv.broke,
          offer: firstEv.prevOffer
        });
      }
      baseLog.unshift(...pre);
    } else if (firstEv && firstEv.kind === 'defend') {
      baseLog.unshift({
        kind: 'open',
        at: t.at || firstEv.at,
        uid: t.by,
        name: nameOf(t.by),
        offer: firstEv.offer || t.offer,
        fee: fee
      });
    }
    const rawLog = baseLog;
    const bidMap = new Map();
    let defCount = 0;
    rawLog.forEach((ev) => {
      if (ev.kind === 'defend') { defCount++; return; }
      const uid = ev.uid || '';
      const cur = bidMap.get(uid) || { uid, name: ev.name || nameOf(uid), fg: fgOf(uid), maxOffer: 0, count: 0, lastAt: 0 };
      cur.name = nameOf(uid) || cur.name;
      cur.maxOffer = Math.max(cur.maxOffer, ev.offer || 0);
      cur.count += 1;
      cur.lastAt = Math.max(cur.lastAt, ev.at || 0);
      bidMap.set(uid, cur);
    });
    const leadRec = bidMap.get(t.by) || { uid: t.by, name: nameOf(t.by), fg: fgOf(t.by), maxOffer: t.offer, count: t.bids || 1, lastAt: t.at || 0 };
    const parties = [
      {
        role: 'lead', name: nameOf(t.by), fg: fgOf(t.by), mine: !!(me && t.by === me.id),
        frozen: t.offer, fee: fee, total: t.offer + fee, maxOffer: t.offer, count: Math.max(1, leadRec.count)
      },
      {
        role: 'owner', name: nameOf(t.owner), fg: fgOf(t.owner), mine: !!(me && t.owner === me.id),
        defended: !!t.defend, defendBy: defName, defendChamber: defChamber, defendAuto: !!(t.defend && t.defend.auto),
        frozen: t.defend ? (t.defend.amount || freezeNeed) : 0, need: freezeNeed, comp: comp, count: defCount
      }
    ];
    Array.from(bidMap.values())
      .filter((x) => x.uid && x.uid !== t.by && x.uid !== t.owner)
      .sort((a, b) => b.maxOffer - a.maxOffer || b.lastAt - a.lastAt)
      .forEach((x) => {
        parties.push({
          role: 'out', name: x.name, fg: x.fg, mine: !!(me && x.uid === me.id),
          frozen: 0, fee: 0, total: 0, maxOffer: x.maxOffer, count: x.count, refunded: true
        });
      });
    const log = rawLog.slice(-30).reverse().map((ev) => ({
      kind: ev.kind, at: ev.at, name: ev.uid ? nameOf(ev.uid) : (ev.name || ''),
      mine: !!(me && ev.uid && ev.uid === me.id),
      offer: ev.offer || 0, prevOffer: ev.prevOffer || 0, addOffer: ev.addOffer || 0,
      fee: ev.fee || 0, addFee: ev.addFee || 0, prevBy: ev.prevBy || '',
      amount: ev.amount || 0, broke: ev.broke || 0, auto: !!ev.auto, cname: ev.cname || ''
    }));
    return {
      id: t.id, x: t.x, y: t.y, at: t.at || 0, offer: t.offer, initOffer: t.initOffer || t.offer,
      fee: fee, rate: rate, value: val, endsAt: t.endsAt, by: nameOf(t.by), owner: nameOf(t.owner),
      defended: !!t.defend, defendBy: t.defend ? (t.defend.cid ? '商会' : '地主') : '',
      defendName: defName, defendAmt: t.defend ? (t.defend.amount || freezeNeed) : 0,
      defendAt: t.defend ? (t.defend.at || 0) : 0, defendAuto: !!(t.defend && t.defend.auto),
      defendChamber: defChamber, freeze: freezeNeed, comp: comp,
      nextMin: nextMin, nextFreeze: nextFreeze,
      mineBy: !!(me && t.by === me.id), mineOwner: !!(me && t.owner === me.id), bids: t.bids || 1,
      parties: parties, log: log
    };
  }

  function payload(me) {
    const d = db(), now = Date.now(), admin = !!(me && me.isAdmin);
    const dk = D.dateKey(now);
    // 今日流水：统计口径用全量，列表只发最近 40 笔防止 payload 过大
    const todayLed = d.gov.ledger.filter((x) => D.dateKey(x.at) === dk);
    const day = fiscalDay(now);
    const out = {
      treasury: d.gov.treasury || 0,
      notices: d.notices.slice(0, 30),
      ledger: todayLed.slice(0, 40),
      ledgerToday: { n: day.n, in: day.in, out: day.out },
      ledgerDate: dk, ledgerPartial: !!day.partial,
      tax: TAX, fertPrice: fertPrice(), cpi: cpi(),
      river: d.river && d.river.d === D.dateKey(Date.now()) ? d.river.n : 0,
      blackLeft: CONTRA.dayCap - (d.black && d.black.k === D.dateKey(Date.now()) ? d.black.n : 0),
      payOn: D.payEnabled ? D.payEnabled() : !!process.env.opcpay_api_key,
      takeoverRule: TAKEOVER, bankRate: BANK_RATE, steal: Object.assign({}, STEAL, { scarecrow: scareCost() }), fishing: Object.assign({}, FISHING, { cost: fishCost() }), contra: CONTRA, chamberRule: CHAMBER,
      goods: GOODS, recipes: RECIPES, items: Object.assign({}, OTHER),
      estate: d.estate.map((e) => ({ id: e.id, x: e.x, y: e.y, price: e.price, seller: nameOf(e.seller), mine: !!(me && e.seller === me.id), at: e.at })),
      takeovers: d.takeovers.filter((t) => t.state === 'open').map((t) => takeoverView(t, me, d)),
      chambers: d.chambers.map((c) => {
        const mine = !!(me && me.chamber === c.id), lead = !!(me && c.leader === me.id);
        const o = { id: c.id, name: c.name, leader: nameOf(c.leader), members: c.members.map(nameOf), size: c.members.length,
          fund: c.fund || 0, mine: mine, lead: lead, invited: !!(me && (c.invites || []).indexOf(me.id) > -1),
          hall: c.hall != null ? { x: c.hall % W.W, y: Math.floor(c.hall / W.W), name: hallName(c) } : null };
        if (mine) {
          o.memberIds = c.members.slice();
          o.log = (c.log || []).slice(0, 15);
          // 会员的地正被收购：会长可以用公款守
          o.threats = d.takeovers.filter((t) => t.state === 'open' && c.members.indexOf(t.owner) > -1).map((t) => ({
            id: t.id, x: t.x, y: t.y, owner: nameOf(t.owner), by: nameOf(t.by), offer: t.offer, cost: Math.round(t.offer * (t.rate || TAKEOVER.defend)), endsAt: t.endsAt, defended: !!t.defend }));
        }
        return o;
      })
    };
    if (me) {
      const yesterday = D.dateKey(now - DAY);
      const prevBook = [me.book, me.bookPrev].find((b) => b && b.d === yesterday);
      out.me = {
        bank: me.bank || 0, freeUsed: !!me.freeUsed, chamber: me.chamber || null,
        autoDefend: me.autoDefend || null, trip: me.trip ? { back: me.trip.back } : null, tripLast: me.tripLast || null,
        bookLog: (me.bookLog || []).slice(-80), expUsed: D.Econ && D.Econ().guardMap ? D.Econ().guardMap(me.id) : {},
        expGold: D.Econ && D.Econ().guardGold ? Math.round(D.Econ().guardGold(me.id)) : 0,
        expCarry: me.expCarry || 0, marketTaxCarry: (me.taxCarry || {}).market || 0,
        book: me.book && me.book.d === dk ? me.book : null, bookPrev: prevBook || null,
        today: (function () { const dd = me.daily && me.daily.d === D.dateKey(Date.now()) ? me.daily : {}; return { steal: dd.steal || 0, trips: dd.trips || 0 }; })(),
        detainedUntil: detained(me) ? me.detainedUntil : 0, detainReason: detained(me) ? me.detainReason : '',
        shops: shopsOf(me).length
      };
      // 我在哪几家帮工
    }
    if (admin) {
      out.admin = {
        detained: users().filter((u) => detained(u)).map((u) => ({ id: u.id, name: u.name, until: u.detainedUntil, reason: u.detainReason || '' })),
        users: users().filter((u) => u.claimed).map((u) => ({
          id: u.id, name: u.name, fg: u.fg || '', gold: Math.floor(u.gold || 0), bank: Math.floor(u.bank || 0),
          hunger: Math.round(u.hunger == null ? 100 : u.hunger), plots: W.plotsOf(d.world, u.id).length,
          staff: (u.staff || []).length, newbie: Date.now() - (u.createdAt || 0) < 7 * DAY, detained: detained(u)
        }))
      };
    }
    return out;
  }
  // 每块地上的 2.0 信息（挂牌、收购、保护期、化肥、进货、作坊）
  function plotExtra(v, spot, meId) {
    if (!spot || !spot.owner) return v;
    const k = aIdx(spot), now = Date.now();
    const e = db().estate.find((x) => x.a === k);
    if (e) v.forSale = e.price;
    const t = db().takeovers.find((x) => x.a === k && x.state === 'open');
    if (t) { v.takeover = { offer: t.offer, endsAt: t.endsAt, by: nameOf(t.by), mineBy: t.by === meId, bids: t.bids || 1 }; }
    if (spot.fert) v.fert = true;
    if (spot.stockUntil && spot.stockUntil > now) v.stockUntil = spot.stockUntil;
    if (spot.work && spot.work.length) v.work = spot.work.map((j) => ({ recipe: j.recipe, qty: j.qty, readyAt: j.readyAt }));
    v.value = spot.stock && D.Stock ? D.Stock().assetValue(spot) : valueOf(spot);
    const market = D.Stock && D.Stock().marketFor(spot);
    if (market) {
      v.stockId = market.stock.id;
      v.stockShared = D.Stock().shared(spot);
      if (market.company) v.stockCompany = true;
    }
    if (t) { v.takeover.defended = !!t.defend; v.takeover.freeze = Math.round(t.offer * (t.rate || TAKEOVER.defend)); }
    else { const n = (spot.tkHist || []).filter((x) => x > now - TAKEOVER.window).length; v.tkRate = TAKEOVER.ladder[Math.min(n, TAKEOVER.ladder.length - 1)]; }
    if (spot.scarecrowUntil > now) v.scarecrow = true;
    if (spot.stealers) v.stolenBy = spot.stealers.length;
    if (spot.sealedUntil > now) v.sealedUntil = spot.sealedUntil;
    if (spot.owner === meId && spot.reclaimAt && !e && !t && !plotInUse(spot, now)) {
      v.reclaimAt = spot.reclaimAt;
      v.reclaimRefund = Math.max(0, Math.round((spot.price || 0) / 2));
    }
    return D.Biz().view(v, spot, meId);
  }

  /* ---------------- 接口 ---------------- */
  function route(req, res, p, method, me) {
    if (!p.startsWith('/api/g2/')) return false;
    const J = D.json, now = Date.now();
    const ok = (msg, extra) => J(res, 200, Object.assign({ ok: true, msg: msg, town: D.worldPayload(me), state: req.headers && req.headers['x-town-only'] === '1' ? undefined : D.statePayload(me) }, extra || {}));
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

    /* ---- 财政拨款（管理员，只能花金库里有的）：给一个人（to）或一批人（tos），每人同样的数 ---- */
    if (p === '/api/g2/grant' && method === 'POST') return body((b) => {
      if (!admin()) return bad('只有管理员能拨款', 403);
      const ids = Array.isArray(b.tos) ? b.tos.slice(0, 200).map(String) : [String(b.to || '')];
      const list = [];
      ids.forEach((id) => { const u = userOf(id); if (u && u.claimed !== false && list.indexOf(u) < 0) list.push(u); });
      const amt = Math.floor(Number(b.amount) || 0), why = D.clean(b.reason, 40);
      if (!list.length) return bad('没选到人');
      if (amt < 1) return bad('金额至少 1');
      if (amt > 1000000) return bad('一次一人最多 1000000');
      if (!why) return bad('写一下拨款用途');
      const total = amt * list.length;
      if (total > (db().gov.treasury || 0)) return bad('一共要 ' + total + '，金库只有 ' + (db().gov.treasury || 0) + '，不够');
      list.forEach((to) => {
        ledger('grant', -amt, '拨给 ' + to.name + '：' + why);
        to.gold = (to.gold || 0) + amt; book(to, 'in', 'grant', amt, '拨款：' + why);
      });
      const names = list.map((u) => u.name);
      notice('财政拨款', (list.length > 1 ? '给 ' + list.length + ' 人每人拨 ' + amt + ' 金币，共 ' + total + '（' + names.slice(0, 12).join('、') + (names.length > 12 ? ' 等' : '') + '）' : '拨给 ' + names[0] + ' ' + amt + ' 金币') + '：' + why, me.id, false);
      D.save(); ok(list.length > 1 ? '给 ' + list.length + ' 人各拨了 ' + amt + '，共 ' + total : '已拨款');
    });

    /* ---- 执法（管理员）：罚款、拘留、释放 ---- */
    if (p === '/api/g2/fine' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const u = userOf(String(b.to || '')), amt = Math.floor(Number(b.amount) || 0), why = D.clean(b.reason, 40);
      if (!u) return bad('找不到这个人');
      if (amt < 1) return bad('金额至少 1');
      if (!why) return bad('写一下罚款理由');
      const f = fine(u, amt, why, me.id);
      D.save(); ok('罚了 ' + f);
    });
    if (p === '/api/g2/detain' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const u = userOf(String(b.to || '')), h = Math.floor(Number(b.hours) || 0), why = D.clean(b.reason, 40);
      if (!u) return bad('找不到这个人');
      if (h < 1 || h > 72) return bad('拘留 1 到 72 小时');
      if (!why) return bad('写一下拘留理由');
      detain(u, h, why, me.id);
      D.save(); ok('已拘留 ' + h + ' 小时');
    });
    // 批量处罚：选一批人，每人罚同样的钱、和/或拘留同样的小时数；一条公告合并公示
    if (p === '/api/g2/punish' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const list = [];
      (Array.isArray(b.tos) ? b.tos.slice(0, 200) : []).forEach((id) => { const u = userOf(String(id)); if (u && list.indexOf(u) < 0) list.push(u); });   // 管理员也能罚自己
      const amt = Math.floor(Number(b.amount) || 0), h = Math.floor(Number(b.hours) || 0), why = D.clean(b.reason, 40);
      if (!list.length) return bad('没选到人');
      if (!amt && !h) return bad('填罚款金额或拘留小时数');
      if (amt < 0 || amt > 1000000) return bad('罚款 1 到 1000000');
      if (h && (h < 1 || h > 72)) return bad('拘留 1 到 72 小时');
      if (!why) return bad('写一下理由');
      let got = 0, short = 0;
      list.forEach((u) => {
        if (amt) { const f = fine(u, amt, why, me.id, true); got += f; if (f < amt) short++; }
        if (h) detain(u, h, why, me.id, true);
      });
      const names = list.map((u) => u.name), what = [amt ? '每人罚款 ' + amt + (short ? '（' + short + ' 人钱不够，实收共 ' + got + '）' : '') : '', h ? '拘留 ' + h + ' 小时' : ''].filter(Boolean).join('、');
      notice('执法公示', (list.length > 1 ? list.length + ' 人' : names[0]) + what + '：' + why + (list.length > 1 ? '（' + names.slice(0, 12).join('、') + (names.length > 12 ? ' 等' : '') + '）' : ''), me.id, !!h);
      D.save(); ok('处罚了 ' + list.length + ' 人' + (amt ? '，罚款实收 ' + got : '') + (h ? '，拘留 ' + h + ' 小时' : ''));
    });
    if (p === '/api/g2/releaseAll' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const ids = Array.isArray(b.tos) ? b.tos.map(String) : null;
      const list = users().filter((u) => detained(u) && (!ids || ids.indexOf(u.id) > -1));
      if (!list.length) return bad('没人被拘留');
      list.forEach((u) => release(u, now));
      notice('执法公示', list.map((u) => u.name).slice(0, 12).join('、') + (list.length > 12 ? ' 等 ' + list.length + ' 人' : '') + ' 提前释放', me.id, false);
      D.save(); ok('释放了 ' + list.length + ' 人');
    });
    if (p === '/api/g2/release' && method === 'POST') return body((b) => {
      if (!admin()) return bad('没有权限', 403);
      const u = userOf(String(b.to || ''));
      if (!u || !detained(u)) return bad('这个人没被拘留');
      release(u, now);
      notice('执法公示', u.name + ' 提前释放', me.id, false);
      D.save(); ok('已释放');
    });

    /* ---- 举报私烟：已取消（只保留码头随机稽查）。旧接口一律拒绝，不扣押金 ---- */
    if ((p === '/api/g2/report' || /^\/api\/g2\/report\/[^/]+$/.test(p)) && method === 'POST') return bad('举报已取消，码头黑市有随机稽查', 410);

    /* ---- 码头黑市：晚上卖私烟 ---- */
    if (p === '/api/g2/black' && method === 'POST') return body((b) => {
      // 全天都收；夜里稽查少（4%），白天多（8%）
      const h = new Date(now + 8 * HOUR).getUTCHours(), isNight = h >= CONTRA.from || h < CONTRA.to;
      const have = (me.bag || {}).smokes || 0;
      if (!have) return bad('你没有私烟');
      const dk = D.dateKey(now), bm = db().black = db().black && db().black.k === dk ? db().black : { k: dk, n: 0 };
      const qty = Math.max(0, Math.min(have, Math.floor(Number(b.qty) || 1), CONTRA.dayCap - bm.n));
      if (qty <= 0) return bad('今天黑市的货收满了，明天再来');
      me.smokesAt = now;
      if (Math.random() < (isNight ? CONTRA.catchNight : CONTRA.catch)) {
        punishSmokes(me, null, '码头稽查当场抓获');
        D.save(); return J(res, 200, { ok: false, caught: true, msg: '撞上烟草稽查！私烟没收，罚款加拘留', town: D.worldPayload(me), state: req.headers && req.headers['x-town-only'] === '1' ? undefined : D.statePayload(me) });
      }
      const unit = Math.round(CONTRA.price * (0.85 + Math.random() * 0.3));
      me.bag.smokes -= qty; if (!me.bag.smokes) delete me.bag.smokes;
      me.gold = (me.gold || 0) + unit * qty; book(me, 'in', 'market', unit * qty, '黑市卖货');
      bm.n += qty;
      D.save(); ok('黑市收了 ' + qty + ' 包，' + unit + ' 一包，到手 ' + unit * qty);
    });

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
      if (spot.sealedUntil > Date.now()) return bad('这块地被查封了');
      const stockBlock = D.Stock && D.Stock().blockRestructure(spot);
      if (stockBlock) return bad(stockBlock);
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
      const stockBlock = D.Stock && D.Stock().blockRestructure(spot);
      if (stockBlock) return bad(stockBlock);
      if ((me.gold || 0) < e.price) return bad('金币不够，还差 ' + (e.price - (me.gold || 0)));
      me.gold -= e.price; book(me, 'out', 'land', e.price);
      const t = tax('estate', e.price * TAX.estate, '地产成交税', seller);
      transfer(spot, me.id, e.price, t);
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
      if (D.Biz().isRes(spot)) return bad('住宅不能强制收购');
      if (spot.stockCompany) return bad('这块资产已纳入上市商号，请在商号股页面交易');
      const k = aIdx(spot);
      // 已经有人在收：竞价加价或自己追加出价。至少比现价高 10%；
      // 别人压过时，原最高价者的出价、服务费原数退回；自己追加出价时，只补冻结差额与服务费差额；
      // 地主之前守地冻结的钱退回（价变了须按新价重新守，开了自动守地会按新价再试一次）；离结束不到 1 小时就顺延到 1 小时
      const cur = db().takeovers.find((t) => t.a === k && t.state === 'open');
      if (cur) {
        if (cur.endsAt <= now) return bad('这场收购已经到点，正在结算');
        const selfRaise = cur.by === me.id;
        const rmin = Math.max(cur.offer + 1, Math.ceil(cur.offer * (1 + TAKEOVER.raise)));
        const offer = Math.max(rmin, Math.floor(Number(b.offer) || 0));
        const fee = Math.round(offer * TAKEOVER.fee);
        const owner = userOf(cur.owner);
        const wasDef = !!cur.defend;
        seedTkLog(cur);
        if (selfRaise) {
          const addOffer = offer - cur.offer;
          const addFee = Math.max(0, fee - (cur.fee || 0));
          if ((me.gold || 0) < addOffer + addFee) return bad('追加出价到 ' + offer + ' 需补冻 ' + addOffer + '、补交服务费 ' + addFee + '，钱不够');
          const prevOffer = cur.offer, broke = cur.defend ? cur.defend.amount : 0;
          unfreeze(cur);
          me.gold -= addOffer + addFee;
          book(me, 'out', 'freeze', addOffer, '收购加价冻结');
          if (addFee) { book(me, 'out', 'fee', addFee, '收购加价手续费'); ledger('fee', addFee, me.name + ' 收购加价补交服务费'); }
          cur.offer = offer; cur.fee = (cur.fee || 0) + addFee; cur.bids = (cur.bids || 1) + 1;
          cur.endsAt = Math.max(cur.endsAt, now + TAKEOVER.extend);
          tkLog(cur, { kind: 'self', at: now, uid: me.id, name: me.name, offer, prevOffer, addOffer, addFee, fee: cur.fee, broke });
          const auto = owner ? autoDefend(cur, owner) : false;
          D.townNote(me.name + ' 把对 ' + nameOf(cur.owner) + ' 那块地的收购价追加到 ' + offer + (wasDef && !auto ? '；原守地解冻，地主得按新价重新守' : '') + (auto ? '；' + nameOf(cur.owner) + ' 已按新价自动守地' : ''));
          D.save(); return ok('加价成功：补冻 ' + addOffer + '（总出价 ' + offer + '），补交服务费 ' + addFee + (auto ? '；对方已按新价自动守地' : wasDef ? '；对方原守地已解冻，须按新价重新守地' : ''));
        }
        if ((me.gold || 0) < offer + fee) return bad('加价到 ' + offer + ' 冻结，另交服务费 ' + fee + '，钱不够');
        const prev = userOf(cur.by), prevOffer = cur.offer, prevBy = prev ? prev.name : '', broke = cur.defend ? cur.defend.amount : 0;
        if (prev) {
          prev.gold = (prev.gold || 0) + cur.offer; book(prev, 'in', 'unfreeze', cur.offer, '竞价款退回');
          if (cur.fee) { prev.gold += cur.fee; book(prev, 'in', 'fee', cur.fee, '收购手续费退回'); ledger('fee', -cur.fee, prev.name + ' 收购被加价，服务费退回'); }
        }
        unfreeze(cur);
        me.gold -= offer + fee;
        book(me, 'out', 'freeze', offer, '收购冻结'); book(me, 'out', 'fee', fee, '收购手续费');
        ledger('fee', fee, me.name + ' 收购加价的服务费');
        cur.by = me.id; cur.offer = offer; cur.fee = fee; cur.bids = (cur.bids || 1) + 1;
        cur.endsAt = Math.max(cur.endsAt, now + TAKEOVER.extend);
        tkLog(cur, { kind: 'bid', at: now, uid: me.id, name: me.name, offer, prevOffer, prevBy, fee, broke });
        const auto = owner ? autoDefend(cur, owner) : false;
        D.townNote(me.name + ' 把 ' + nameOf(cur.owner) + ' 那块地的收购价抬到 ' + offer + (prev ? '，压过了 ' + prev.name : '') + (wasDef && !auto ? '；地主得按新价重新守' : '') + (auto ? '；' + nameOf(cur.owner) + ' 已按新价自动守地' : ''));
        D.save(); return ok('加价成功：出价 ' + offer + ' 冻结，服务费 ' + fee + ' 已交；被别人再压过，出价和服务费都原数退回');
      }
      // 同时收几块不设限：出价全额冻结，钱够就能收
      const assessed = spot.stock && D.Stock ? D.Stock().assetValue(spot) : valueOf(spot);
      const min = Math.ceil(assessed * TAKEOVER.mult);
      const offer = Math.max(min, Math.floor(Number(b.offer) || 0));
      const fee = Math.round(offer * TAKEOVER.fee);
      if ((me.gold || 0) < offer + fee) return bad('出价 ' + offer + ' 冻结，另交服务费 ' + fee + '，钱不够');
      me.gold -= offer + fee;
      book(me, 'out', 'freeze', offer, '收购冻结'); book(me, 'out', 'fee', fee, '收购手续费');
      ledger('fee', fee, me.name + ' 发起收购的服务费');
      const owner = userOf(spot.owner);
      // 7 天内这块地被收的次数决定守地要冻结多少
      spot.tkHist = (spot.tkHist || []).filter((t) => t > now - TAKEOVER.window).concat(now);
      const rate = TAKEOVER.ladder[Math.min(spot.tkHist.length, TAKEOVER.ladder.length) - 1];
      const t = { id: D.uid('t_'), a: k, x: spot.x, y: spot.y, by: me.id, owner: owner.id, offer: offer, initOffer: offer, fee: fee, rate: rate, at: now, endsAt: now + TAKEOVER.notice, state: 'open', defend: null, log: [] };
      tkLog(t, { kind: 'open', at: now, uid: me.id, name: me.name, offer, fee });
      db().takeovers.push(t);
      // 地主设了自动守地：钱够就自动冻结
      const auto = autoDefend(t, owner);
      D.townNote(me.name + ' 要强制收购 ' + owner.name + ' 的地，出价 ' + offer + '，6 小时后见分晓' + (auto ? '；' + owner.name + ' 已自动守地' : ''));
      D.save(); ok(auto ? '对方设了自动守地，已经守住；6 小时后出价原数退回（服务费不退）' : '已发起：出价冻结 6 小时，服务费 ' + fee + ' 已交');
    });
    /* 账本明细：删一笔或清空（只删明细，不动钱和分类合计） */
    if (p === '/api/g2/booklog' && method === 'POST') return body((b) => {
      if (b.all) me.bookLog = [];
      else me.bookLog = (me.bookLog || []).filter((x) => x.id !== String(b.id || ''));
      D.save(); ok(b.all ? '明细清空了' : '删了');
    });
    /* 自动守地设置：开关、最多冻结多少 */
    if (p === '/api/g2/autodefend' && method === 'POST') return body((b) => {
      me.autoDefend = { on: !!b.on, max: Math.max(0, Math.floor(Number(b.max) || 0)), bank: !!b.bank };
      D.save(); ok(me.autoDefend.on ? '自动守地开了，最多冻结 ' + me.autoDefend.max : '自动守地关了');
    });
    if ((m = p.match(/^\/api\/g2\/takeover\/([^/]+)\/(accept|defend|cancel)$/)) && method === 'POST') return body((b) => {
      const t = db().takeovers.find((x) => x.id === m[1] && x.state === 'open');
      if (!t) return bad('收购已经结束', 404);
      const spot = db().world.plots[t.a], buyer = userOf(t.by), owner = userOf(t.owner);
      if (m[2] === 'cancel') {
        if (t.by !== me.id) return bad('只能撤自己发起的', 403);
        voidTk(t);
        delete spot.protectUntil;
        D.townNote(me.name + ' 撤回了对 ' + nameOf(t.owner) + ' 的收购');
        D.save(); return ok('撤了，出价退回（服务费不退）');
      }
      if (t.owner !== me.id) return bad('这不是你的地', 403);
      if (m[2] === 'accept') {
        if (!spot || !buyer || spot.owner !== t.owner) return bad('这场收购已失效');
        if (D.Stock && D.Stock().shared(spot)) return bad('这家铺子有其他股东，须等收购公示结束');
        unfreeze(t);
        t.state = 'done';
        transfer(spot, buyer.id, t.offer);
        D.townNote(me.name + ' 把地卖给了 ' + buyer.name + '，' + t.offer);
        D.save(); return ok('成交，卖价 ' + t.offer);
      }
      // 守地：按阶梯冻结出价的 20%/35%/50%，到期原数退回；身上不够可以动存款
      if (t.defend) return bad('已经在守了');
      const cost = Math.round(t.offer * (t.rate || TAKEOVER.defend));
      if (!freeze(me, cost, b.bank !== false)) return bad('守地要冻结 ' + cost + '（身上加存款都不够）');
      seedTkLog(t);
      t.defend = { by: me.id, amount: cost, at: now };
      tkLog(t, { kind: 'defend', at: now, uid: me.id, name: me.name, amount: cost, offer: t.offer });
      D.townNote(owner.name + ' 冻结 ' + cost + ' 守地');
      D.save(); ok('冻结了 ' + cost + '，到期原数退回，地保住了');
    });

    /* ---- 偷菜：熟了一小时没收，街坊能顺手摘一成 ---- */
    if (p === '/api/g2/steal' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || !spot.owner) return bad('这块地没人');
      if (spot.owner === me.id) return bad('自己的菜去收就行');
      if (!spot.crop || !(spot.readyAt <= now - STEAL.after)) return bad('菜还没熟透，主人还会来收');
      if (spot.scarecrowUntil > now) return bad('地里立着稻草人，下不去手');
      { const ow = userOf(spot.owner), l = ow && ow.luck; if (l && l.d === D.dateKey(now) && l.safe) return bad('主人今天求了平安签，下不去手'); }
      spot.stealers = spot.stealers || [];
      if (spot.stealers.length >= STEAL.perCrop) return bad('这茬已经被摘过两回了');
      if (spot.stealers.indexOf(me.id) > -1) return bad('这茬你已经摘过了');
      const dd = dayRoll(me);
      if ((dd.steal || 0) >= STEAL.perDay) return bad('今天摘得够多了');
      const owner = userOf(spot.owner);
      const total = Math.round((spot.size || 1) * ((spot.size || 1) >= (D.BIG_FIELD || 9) ? 1.25 : 1));
      // 摘一成；地小（4 格以下）摘一个都太狠，不让摘；主人至少留一个
      let n = Math.floor(total * STEAL.share);
      if (n < 1 && total >= 4) n = 1;
      n = Math.min(n, total - (spot.stolen || 0) - 1);
      if (n < 1) return bad('地太小，就这么几个，下不去手');
      spot.stolen = (spot.stolen || 0) + n;
      spot.stealers.push(me.id);
      dd.steal = (dd.steal || 0) + 1;
      me.bag = me.bag || {}; me.bag[spot.crop] = (me.bag[spot.crop] || 0) + n;
      D.townNote(me.name + ' 顺手摘了 ' + (owner ? owner.name : '') + ' ' + n + ' ' + unitOf(spot.crop) + itemName(spot.crop));
      D.save(); ok('摘了 ' + n + ' ' + unitOf(spot.crop) + itemName(spot.crop));
    });
    if (p === '/api/g2/scarecrow' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.kind === 'shop') return bad('稻草人立在田里');
      if ((me.gold || 0) < scareCost()) return bad('稻草人要 ' + scareCost());
      const sc = scareCost(); me.gold -= sc; book(me, 'out', 'other', sc);
      spot.scarecrowUntil = Math.max(spot.scarecrowUntil || 0, now) + STEAL.scareDays * DAY;
      D.save(); ok('立了个稻草人，护 ' + STEAL.scareDays + ' 天');
    });

    /* ---- 下江捕鱼：码头租船，一小时回来 ---- */
    if (p === '/api/g2/fish' && method === 'POST') return body(() => {
      if (me.trip) return bad('船还没回来，' + Math.ceil((me.trip.back - now) / 60000) + ' 分钟后');
      const dd = dayRoll(me);
      if ((dd.trips || 0) >= FISHING.perDay) return bad('今天出过 ' + FISHING.perDay + ' 趟了，明天再来');
      const river = db().river && db().river.d === D.dateKey(now) ? db().river.n : 0;
      if (river >= FISHING.townCap) return bad('今天江里的鱼被打得差不多了');
      if ((me.gold || 0) < fishCost()) return bad('租船要 ' + fishCost());
      const fc = fishCost(); me.gold -= fc; book(me, 'out', 'other', fc);
      dd.trips = (dd.trips || 0) + 1;
      const n = Math.floor(Math.random() * (FISHING.max + 1));
      me.trip = { back: now + FISHING.hours * HOUR, n: n, at: now };
      D.save(); ok('船出去了，一小时后回来');
    });

    /* ---- 化肥 ---- */
    if (p === '/api/g2/fert/buy' && method === 'POST') return body((b) => {
      const n = Math.max(1, Math.min(50, Math.floor(Number(b.qty) || 1)));
      const cost = n * fertPrice();
      if ((me.gold || 0) < cost) return bad('要 ' + cost + ' 金币');
      me.gold -= cost; book(me, 'out', 'fert', cost);   // 化肥是外面进的，钱流出小镇（回收金币）
      me.bag = me.bag || {};
      me.bag.fert = (me.bag.fert || 0) + n;
      D.save(); ok('买了 ' + n + ' 袋化肥');
    });
    if (p === '/api/g2/fert/use' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.sealedUntil > Date.now()) return bad('这块地被查封了');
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

    // 批量施肥：选好的在长的地一起施（化肥用完就停）
    if (p === '/api/g2/fert/useMany' && method === 'POST') return body((b) => {
      const seen = new Set();
      let n = 0, bags = 0, lack = 0, room = D.Biz && D.Biz().batchCap ? D.Biz().batchCap(me, 'farm') : 0;
      if (!room) return bad('批量施肥要雇农工（每个管 8 块）；也可以一块块施');
      (Array.isArray(b.plots) ? b.plots : []).slice(0, 300).forEach((xy) => {
        const spot = anchorOf(xy.x, xy.y);
        if (!spot || seen.has(spot) || spot.owner !== me.id || spot.sealedUntil > now || !spot.crop || !spot.readyAt || spot.readyAt <= now || spot.fert) return;
        seen.add(spot);
        const need = spot.size || 1;
        if (room <= 0) return;
        if (((me.bag || {}).fert || 0) < need) { lack++; return; }
        me.bag.fert -= need; if (!me.bag.fert) delete me.bag.fert;
        spot.readyAt = now + Math.round((spot.readyAt - now) / 2); spot.fert = true; n++; bags += need; room--;
      });
      if (!n) return bad(lack ? '化肥不够，先去买' : '没有能施肥的地');
      D.save(); ok('给 ' + n + ' 块施了肥，用 ' + bags + ' 袋' + (lack ? '（化肥不够，' + lack + ' 块没施）' : ''));
    });

    /* ---- 铲除 ---- */
    if (p === '/api/g2/uproot' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.sealedUntil > Date.now()) return bad('这块地被查封了');
      if (!spot.crop) return bad('地里没东西');
      const nm = itemName(spot.crop);
      delete spot.reclaimAt;
      spot.crop = null; spot.plantedAt = 0; spot.readyAt = 0; delete spot.fert;
      D.save(); ok('铲掉了' + nm);
    });

    /* ---- 作坊加工 ---- */
    if (p === '/api/g2/workshop/start' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.sealedUntil > Date.now()) return bad('这块地被查封了');
      if (spot.shopType !== 'workshop') return bad('这里不是作坊');
      const r = RECIPES[String(b.recipe || '')];
      if (!r) return bad('没有这种做法');
      const qty = Math.max(1, Math.min(200, Math.floor(Number(b.qty) || 1)));
      spot.work = spot.work || [];
      const free = (spot.size || 1) - spot.work.length;
      if (free <= 0) return bad('作坊满了（' + (spot.size || 1) + ' 个位子）');
      me.bag = me.bag || {};
      for (const k in r.in) if ((me.bag[k] || 0) < r.in[k] * qty) return bad('原料不够：要 ' + r.in[k] * qty + ' ' + unitOf(k) + itemName(k));
      for (const k in r.in) { me.bag[k] -= r.in[k] * qty; if (!me.bag[k]) delete me.bag[k]; }
      // 一单自动分到空闲的位子上一起做，玩家不用拆单
      const slots = Math.min(free, qty), per = Math.floor(qty / slots);
      for (let i = 0; i < slots; i++) {
        const q = per + (i < qty % slots ? 1 : 0);
        delete spot.reclaimAt;
        spot.work.push({ recipe: String(b.recipe), qty: q, out: q * (r.out || 1), readyAt: now + r.time * q });
      }
      D.save(); ok('开工了：' + qty + ' 批，分到 ' + slots + ' 个位子一起做，出 ' + qty * (r.out || 1) + ' ' + unitOf(String(b.recipe)) + itemName(String(b.recipe)) + (r.illegal ? '（私烟违法，小心被查）' : ''));
    });
    if (p === '/api/g2/workshop/collect' && method === 'POST') return body((b) => {
      const spot = anchorOf(b.x, b.y);
      if (!spot || spot.owner !== me.id) return bad('这块地不是你的');
      if (spot.sealedUntil > Date.now()) return bad('这块地被查封了');
      const done = (spot.work || []).filter((j) => j.readyAt <= now);
      if (!done.length) return bad('还没做好');
      me.bag = me.bag || {};
      done.forEach((j) => { me.bag[j.recipe] = (me.bag[j.recipe] || 0) + (j.out || j.qty); });
      spot.work = spot.work.filter((j) => j.readyAt > now);
      D.save(); ok('收到 ' + done.map((j) => (j.out || j.qty) + ' ' + unitOf(j.recipe) + GOODS[j.recipe].name).join('、'));
    });

    /* ---- 作坊批量：选几座一起开工 / 收货；只选一座不用伙计，多座要店伙计（每格店面一个） ---- */
    if ((p === '/api/g2/workshop/startMany' || p === '/api/g2/workshop/collectMany') && method === 'POST') return body((b) => {
      const list = [], seen = new Set();
      (Array.isArray(b.plots) ? b.plots : []).slice(0, 100).forEach((xy) => {
        const s = anchorOf(xy.x, xy.y);
        if (!s || seen.has(s) || s.owner !== me.id || s.shopType !== 'workshop' || s.sealedUntil > now) return;
        seen.add(s); list.push(s);
      });
      if (!list.length) return bad('没选作坊');
      let room = D.Biz().batchCap(me, 'shop');
      if (list.length === 1) room = Math.max(room, list[0].size || 1);
      if (!room) return bad('几座一起管要雇店伙计（每格店面一个）；也可以一座座点进去');
      const use = []; let over = 0, capLeft = room;
      list.forEach((s) => {
        const need = s.size || 1;
        if (need > capLeft) { over++; return; }
        capLeft -= need; use.push(s);
      });
      const tail = over ? '（工人不足，' + over + ' 座没动）' : '';
      me.bag = me.bag || {};
      if (p === '/api/g2/workshop/collectMany') {
        const got = {};
        use.forEach((s) => {
          const done = (s.work || []).filter((j) => j.readyAt <= now);
          done.forEach((j) => { me.bag[j.recipe] = (me.bag[j.recipe] || 0) + (j.out || j.qty); got[j.recipe] = (got[j.recipe] || 0) + (j.out || j.qty); });
          s.work = (s.work || []).filter((j) => j.readyAt > now);
        });
        if (!Object.keys(got).length) return bad('还没做好');
        D.save(); return ok('收到 ' + Object.keys(got).map((k) => got[k] + ' ' + unitOf(k) + GOODS[k].name).join('、') + tail);
      }
      const key = String(b.recipe || ''), r = RECIPES[key];
      if (!r || r.illegal) return bad('没有这种做法');
      // 每个空位子做几批：per 给了就按它，不给就把原料平分到所有空位子
      const slots = use.reduce((a, s) => a + Math.max(0, (s.size || 1) - (s.work || []).length), 0);
      if (!slots) return bad('选的作坊都满了');
      let can = Infinity;
      for (const k in r.in) can = Math.min(can, Math.floor((me.bag[k] || 0) / r.in[k]));
      if (!can) return bad('原料不够：一批要 ' + Object.keys(r.in).map((k) => r.in[k] + ' ' + unitOf(k) + itemName(k)).join('、'));
      const per = Math.floor(Number(b.per) || 0);
      let total = per > 0 ? Math.min(can, per * slots) : can;
      total = Math.min(total, 200 * slots);
      let left = total, used = 0;
      use.forEach((s) => {
        s.work = s.work || [];
        let free = (s.size || 1) - s.work.length;
        while (free > 0 && left > 0) {
          const remainSlots = slots - used, q = Math.max(1, Math.ceil(left / Math.max(1, remainSlots)));
          delete s.reclaimAt;
          s.work.push({ recipe: key, qty: q, out: q * (r.out || 1), readyAt: now + r.time * q });
          left -= q; free--; used++;
        }
      });
      const made = total - left;
      for (const k in r.in) { me.bag[k] -= r.in[k] * made; if (!me.bag[k]) delete me.bag[k]; }
      D.save(); ok('开工了：' + made + ' 批' + itemName(key) + '，分到 ' + used + ' 个位子，出 ' + made * (r.out || 1) + ' ' + unitOf(key) + tail);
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
        me.gold -= CHAMBER.fee; book(me, 'out', 'fee', CHAMBER.fee, '建会费');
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
      if (op === 'leave') {
        if (c.members.length === 1 && chamberHasFrozenFunds(c)) return bad('还有守地公款冻结，解冻后才能退出');
        leaveChamber(me); D.save(); return ok('退出了');
      }
      if (op === 'donate') {
        const a = Math.floor(Number(b.amount) || 0);
        if (a < 1 || (me.gold || 0) < a) return bad('金额不对');
        me.gold -= a; book(me, 'out', 'chamber', a, '商会捐款'); c.fund = (c.fund || 0) + a;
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
        c.fund -= a; to.gold = (to.gold || 0) + a; book(to, 'in', 'chamber', a, '商会拨款');
        clog(c, '会长发给 ' + to.name + ' ' + a, -a);
        D.save(); return ok('发给 ' + to.name + ' ' + a);
      }
      // 会长用公款帮会员（或自己）守地
      if (op === 'defend') {
        const t = db().takeovers.find((x) => x.id === String(b.tid || '') && x.state === 'open');
        if (!t) return bad('收购已经结束');
        const owner = userOf(t.owner);
        if (!owner || owner.chamber !== c.id) return bad('只能帮会员守地');
        if (t.defend) return bad('已经在守了');
        const cost = Math.round(t.offer * (t.rate || TAKEOVER.defend));
        if ((c.fund || 0) < cost) return bad('公款不够，要冻结 ' + cost);
        c.fund -= cost;
        seedTkLog(t);
        t.defend = { by: me.id, cid: c.id, amount: cost, at: now };
        tkLog(t, { kind: 'defend', at: now, uid: me.id, name: me.name, cid: c.id, cname: c.name, amount: cost, offer: t.offer });
        clog(c, '冻结公款帮 ' + owner.name + ' 守地 ' + cost + '（到期退回）', -cost);
        D.townNote('商会「' + c.name + '」冻结公款帮 ' + owner.name + ' 守地');
        D.save(); return ok('公款冻结了 ' + cost + '，到期退回');
      }
      // 会馆：会长把自己的四合院或商楼设成会馆。会员铺子客流 +10%（没有会馆 +5%）
      if (op === 'hall') {
        if (b.clear) { delete c.hall; D.save(); return ok('不设会馆了'); }
        const sp = anchorOf(b.x, b.y);
        if (!sp || sp.owner !== me.id || sp.kind !== 'shop' || (sp.shopType !== 'yard' && sp.bld !== 'tower')) return bad('会馆要设在你自己的四合院或商楼');
        c.hall = aIdx(sp);
        clog(c, '会馆设在 ' + (sp.title || D.Biz().useOf(sp).name), 0);
        D.townNote('商会「' + c.name + '」的会馆开张了');
        D.save(); return ok('会馆设好了');
      }
      // 解散：公款按人头平分给会员（会长不能独吞）
      if (op === 'disband') {
        if (chamberHasFrozenFunds(c)) return bad('还有守地公款冻结，解冻后才能解散');
        const ms = c.members.map(userOf).filter(Boolean);
        const each = ms.length ? Math.floor((c.fund || 0) / ms.length) : 0;
        const rest = (c.fund || 0) - each * ms.length;
        ms.forEach((u) => { delete u.chamber; u.gold = (u.gold || 0) + each; book(u, 'in', 'chamber', each, '商会解散分款'); });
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
    TAX, GOODS, RECIPES, OTHER, POPPY, tradeRate, FARM_ITEMS,
    book, unitOf, migrate, tick, compensateStreets, reclaimIdle, reclaimStockPlot, gate, payload, plotExtra, route, onReset, dropDeals, bankInterest, ledger, tax, settlePendingTo, settlePlotDebt,
    itemName, sellable, tradable, detained, notice, remap, openTakeover, returnWork, harvestOne, finishFarmRound, plantOn, valueOf,
    fertPrice: fertPrice, cpi: cpi, STEAL, FISHING, CONTRA, TAKEOVER
  };
};

