'use strict';

/* 商号股（V2）
 * 上市：交上市费后，固定 1000 股按当时基准价（估值 ÷ 1000）整批挂出。
 *       没卖掉的显示为发行剩余；卖掉的钱归原持有人（另扣交易税）。
 *       原持有人要改售价，须先按现价把发行股买回（钱付给卖家，成交扣税），再在价格带内重新挂单。
 * 价格带：基准由估值价和市值价合成。市值价随成交移动，每次最多 20%，所以基准只能逐步波动。
 *       挂单必须落在基准的正负 20% 里。市值价高过估值后，基准改跟市值，股价可以一步步抬高。
 * 交易：玩家、镇外散户（NPC）、镇财政都可以买。成交另交股份交易税。管理员可用个人或财政账户交易。
 * 分红：每次收账（手动、伙计、每日自动结算）按持股分营业利润。
 * 估值：资产（地价 + 建筑）+ 近 7 日日均利润 × 20，随经营和资产变化。
 * 经营权：持股超过 60% 在退市前不改收账人。原掌柜继续收账，利润仍按股份分。
 * 风险：连续亏损 3 天或估值不到发行时一半挂「风险警示」；连续亏损 7 天、估值跌破 5 万，或空盘把基准价打到退市线，强制退市。
 *       强制退市按每股资产价回购其余股份（钱不够记欠账），资产交给持股超过 60% 的人。
 * 主动退市：持股超过 60% 的人按当前基准价买回其余全部股份，钱付给那些股东，然后退市。
 * 上市后资产仍可盖房、改造，也可把新地注入商号；不能单独出售、拆除。
 */
const DAY = 86400000;
const HOUR = 3600000;
const FISCAL = '@fiscal';
const NPC = '@npc';
// 镇外散户不是一个人。每人自带偏向，再叠加当小时的全镇情绪，互相吃单。
const CROWD = [
  ['@n0', '周婶', -2], ['@n1', '老槐', -1], ['@n2', '河西客', 0], ['@n3', '码头张', 1],
  ['@n4', '花店刘', 2], ['@n5', '渡口陈', -2], ['@n6', '南街吴', -1], ['@n7', '北坡孙', 0],
  ['@n8', '茶馆赵', 1], ['@n9', '粮行钱', 2], ['@n10', '木匠周', -1], ['@n11', '船户李', 1]
];
const isNpcId = (id) => id === NPC || CROWD.some(([k]) => k === id);
const RULE = {
  minValue: 100000, listingFee: 500000, issue: 1000, issues: [1000], shares: 100, control: 60,
  band: 0.2, tax: 0.05, idleHours: 6,
  fiscalShares: 20, fiscalDaily: 5000, reserve: 20000,
  npcShares: 25, npcHourly: 1, crowdCap: 35, crowdLot: 4,
  earnDays: 7, earnMultiple: 20,
  stLossDays: 3, delistLossDays: 7, stRatio: 0.5, delistValue: 50000
};
const MAX_PRICE = 999999;

module.exports = function (D) {
  const db = D.getDb, W = D.world, G = D.G2, B = D.Biz;
  const user = (id) => db().users.find((u) => u.id === id);
  const isPerson = (id) => id !== FISCAL && !isNpcId(id);
  const name = (id) => id === FISCAL ? '镇财政' : isNpcId(id) ? ((CROWD.find(([k]) => k === id) || [])[1] || '镇外散户') : (user(id) || {}).name || '已注销';
  const title = (p) => p.title || (B().useOf(p) || {}).name || '商铺';
  const shares = (p, id) => p.stock.holders[id] || 0;
  const total = (p) => p.stock.total || RULE.shares;
  const companies = () => db().stockCompanies || [];
  const companyFor = (p) => p.stockCompany && companies().find((c) => c.stock.id === p.stockCompany);
  const marketFor = (p) => companyFor(p) || (p.stock ? p : null);
  const shared = (p) => {
    const market = marketFor(p);
    return !!(market && shares(market, market.owner) !== total(market));
  };
  const shops = () => B().allShops();
  const isUnusedListing = (p) => p.stock && !shared(p) && !p.stock.orders.length && !p.stock.trades.length;
  const markets = () => companies().concat(shops().filter((p) => p.stock && !isUnusedListing(p)));
  const find = (id) => markets().find((p) => p.stock.id === id);
  const alive = (p) => !p.company || companies().includes(p);
  const assetsOf = (company) => W.plotsOf(db().world, company.owner).filter((p) => p.stockCompany === company.stock.id);
  const propertyValue = (p) => Math.max(0, W.parcelPrice(db().world, W.index(p.x, p.y)) + B().buildValue({ ...p, shelf: {} }));
  const assetValue = (p) => p.company ? assetsOf(p).reduce((n, asset) => n + propertyValue(asset), 0) : propertyValue(p);
  const plotPhase = (p, now) => p.sealedUntil > now ? '查封' : G().openTakeover(p) ? '收购公示' : '';
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const clampPrice = (n) => Math.min(MAX_PRICE, Math.max(1, Math.ceil(n)));
  function phase(p, now) {
    if (!p.company) return plotPhase(p, now);
    const assets = assetsOf(p);
    if (!assets.length) return '待清算';
    return assets.some((asset) => plotPhase(asset, now)) ? '资产受限' : '';
  }
  const minDate = (now, days) => D.dateKey(now - days * DAY);
  // 发行股：上市时系统按发行价挂出的那一单，价格锁定，只能被买走或由原股东回购
  const ipoOrder = (p) => p.stock.orders.find((o) => o.ipo);
  const ipoLeft = (p, id) => p.stock.orders.reduce((n, o) => n + (o.ipo && o.by === id ? o.n : 0), 0);
  // 兼容存量商号：补齐初始估值与发行价，用于风险警示判定与展示
  function ensureCompany(p) {
    if (!p || !p.company || !p.stock) return false;
    let dirty = false;
    if (!p.stock.issueValue) { p.stock.issueValue = Math.max(RULE.minValue, assetValue(p)); dirty = true; }
    if (!p.stock.issuePrice) { p.stock.issuePrice = clampPrice(p.stock.issueValue / total(p)); dirty = true; }
    return dirty;
  }

  /* ---------- 估值、盈亏、风险 ---------- */
  function dayRow(p, now = Date.now()) {
    const day = D.dateKey(now), history = p.stock.dividends;
    if (!history[0] || history[0].day !== day) history.unshift({ day, amount: 0 });
    history.length = Math.min(history.length, 14);
    return history[0];
  }
  // 近 7 日日均利润：分出去的营业利润 − 经营者垫付的开支（没营业的日子按 0 算）
  function earnings(p, now) {
    const from = minDate(now, RULE.earnDays - 1);
    return p.stock.dividends.filter((r) => r.day >= from).reduce((n, r) => n + (r.amount || 0) - (r.loss || 0), 0) / RULE.earnDays;
  }
  function valuation(p, now = Date.now()) {
    return Math.max(0, Math.round(assetValue(p) + RULE.earnMultiple * earnings(p, now)));
  }
  const referencePrice = (p, now = Date.now()) => clampPrice(valuation(p, now) / total(p));
  const issuePrice = (value) => clampPrice(value / RULE.issue);
  const taxRate = () => (G().TAX && G().TAX.stock) || RULE.tax;
  // 市值锚：没有成交时等于估值价。每笔成交最多把它拉动当前锚的 20%，所以只能逐步走。
  function nudgeMarket(p, price, now) {
    const value = referencePrice(p, now);
    const market = p.stock.marketPrice > 0 ? p.stock.marketPrice : value;
    const step = Math.max(1, market * RULE.band);
    const next = price > market ? Math.min(price, market + step) : Math.max(price, market - step);
    p.stock.marketPrice = clampPrice(next);
    p.stock.marketSet = true;
    if (p.stock.marketPrice >= value) delete p.stock.decayed;
  }
  // 估值跳得太远时，市值锚每小时最多向估值靠拢 20%，避免基准一步到位。
  function stepAnchor(p, now) {
    const hour = Math.floor(now / HOUR);
    const prev = p.stock.anchorHour;
    if (prev === hour) return false;
    p.stock.anchorHour = hour;
    if (p.stock.decayed) return false;
    const steps = prev ? Math.min(48, Math.max(1, hour - prev)) : 0;
    if (!steps) return false;
    let changed = false;
    for (let i = 0; i < steps; i++) {
      const value = referencePrice(p, now);
      const market = p.stock.marketPrice > 0 ? p.stock.marketPrice : value;
      if (value >= market * (1 - RULE.band) && value <= market * (1 + RULE.band)) {
        if (!(p.stock.marketPrice > 0)) { p.stock.marketPrice = value; changed = true; }
        break;
      }
      const step = Math.max(1, market * RULE.band);
      const next = clampPrice(value > market ? Math.min(value, market + step) : Math.max(value, market - step));
      if (next === p.stock.marketPrice) break;
      p.stock.marketPrice = next;
      changed = true;
    }
    return changed;
  }
  // 基准：平时估值和市值各一半。市值被成交推过估值后改跟市值，股价才能沿价格带逐步抬高。
  function bandOf(p, now = Date.now()) {
    const value = referencePrice(p, now);
    const market = p.stock.marketPrice > 0 ? clampPrice(p.stock.marketPrice) : value;
    const follow = !!(p.stock.marketSet && (market > value || p.stock.decayed));
    const mid = follow ? market : clampPrice((value + market) / 2);
    const low = clampPrice(mid * (1 - RULE.band));
    const high = Math.max(low, clampPrice(mid * (1 + RULE.band)));
    return { mid, low, high, value, market };
  }
  const clampToBand = (price, band) => Math.min(band.high, Math.max(band.low, clampPrice(price)));
  function adjustOrders(p, now) {
    if (!p.stock) return false;
    const band = bandOf(p, now);
    let changed = false;
    for (const o of p.stock.orders) {
      const target = clampToBand(o.price, band);
      if (o.price !== target) { o.price = target; changed = true; }
    }
    return changed;
  }
  // 已上市的商号：按当前估值把外部股份退回，再把全部股份按基准价挂上。不另收上市费。
  function settleBack(p, now) {
    const units = total(p), per = Math.floor(valuation(p, now) / units);
    const owner = user(p.owner);
    if (owner) settleMarket(p, ' 重新上市前结清');
    let due = 0;
    for (const [id, n] of Object.entries(p.stock.holders)) {
      if (!n || id === p.owner) continue;
      if (!isNpcId(id) && id !== FISCAL && !user(id)) continue;
      const pay = n * Math.max(0, per);
      if (pay > 0) credit(p, id, pay, '按估值退回 ' + n + ' 股');
      due += pay;
    }
    if (owner && due > 0) {
      const bank = Math.min(Math.max(0, due - Math.max(0, owner.gold || 0)), Math.max(0, owner.bank || 0));
      owner.bank = (owner.bank || 0) - bank;
      owner.gold = (owner.gold || 0) - (due - bank);
      G().book(owner, 'out', 'stock', due, title(p) + ' · 按估值退回股份');
    }
    const price = clampPrice(valuation(p, now) / units);
    const floatN = units;
    p.stock.holders = { [p.owner]: units };
    p.stock.cursor = 0;
    p.stock.issuePrice = price;
    p.stock.issueValue = valuation(p, now);
    p.stock.marketPrice = price;
    delete p.stock.marketSet;
    p.stock.rules = 3;
    p.stock.orders = [{ id: D.uid('so_'), by: p.owner, n: floatN, price, at: now, ipo: true }];
    D.townNote('「' + title(p) + '」按估值退回股份后重新上市，' + floatN + ' 股以每股 ' + fmt(price) + ' 金币挂出');
  }
  // 上次只挂了 100 股的商号：把原持有人还没挂出的股份补回发行单，按基准价卖。不另收上市费。
  function ensureFullIssue(p, now) {
    if (!p.company || !p.stock || p.stock.rules === 3) return false;
    const owner = p.owner;
    const price = bandOf(p, now).mid;
    let ipo = p.stock.orders.find((o) => o.ipo && o.by === owner);
    const parked = p.stock.orders.reduce((n, o) => n + (!o.ipo && o.by === owner ? o.n : 0), 0);
    const loose = Math.max(0, shares(p, owner) - parked - (ipo ? ipo.n : 0));
    if (loose > 0) {
      if (ipo) ipo.n += loose;
      else {
        ipo = { id: D.uid('so_'), by: owner, n: loose, price, at: now, ipo: true };
        p.stock.orders.push(ipo);
      }
    }
    if (ipo) ipo.price = price;
    p.stock.rules = 3;
    return true;
  }
  function relistOnce(now) {
    const d = db();
    if (!d.gov) d.gov = {};
    if (d.gov.stockRelist1123) return false;
    for (const p of companies()) {
      if (!p.stock || p.stock.rules === 2) continue;
      settleBack(p, now);
    }
    d.gov.stockRelist1123 = now;
    return true;
  }
  // 盘口没有卖单：每 6 小时基准价降一档。报价市值跌破退市线就退市，清算仍按资产价。
  function bookIdle(p, now) {
    if (!p.company || !p.stock) return false;
    const s = p.stock;
    if (s.orders.some((o) => o.n > 0)) {
      if (!s.idleSince) return false;
      delete s.idleSince;
      return true;
    }
    if (!s.idleSince) { s.idleSince = now; return true; }
    const gap = RULE.idleHours * HOUR;
    let changed = false, steps = 0;
    while (steps < 40 && s.idleSince + gap <= now) {
      const band = bandOf(p, now);
      const next = clampPrice(band.mid * (1 - RULE.band));
      s.idleSince += gap;
      steps++;
      p.stock.marketPrice = Math.min(band.mid, next);
      p.stock.marketSet = true;
      p.stock.decayed = true;
      changed = true;
      if (next >= band.mid || next * total(p) < RULE.delistValue) {
        forceDelist(p, '连续无人挂牌，基准价跌破 ' + fmt(RULE.delistValue), now);
        return true;
      }
    }
    return changed;
  }
  function prepare(now) {
    let changed = relistOnce(now);
    for (const p of shops()) {
      if (!isUnusedListing(p)) continue;
      delete p.stock;
      changed = true;
    }
    for (const p of markets()) {
      if (p.company && ensureFullIssue(p, now)) changed = true;
      if (p.company && bookIdle(p, now)) changed = true;
      if (!alive(p)) continue;
      if (stepAnchor(p, now)) changed = true;
      if (adjustOrders(p, now)) changed = true;
    }
    return changed;
  }
  function risk(p, now) {
    if (!p.company) return '';
    ensureCompany(p);
    const s = p.stock;
    if ((s.lossDays || 0) >= RULE.stLossDays) return '连续亏损 ' + s.lossDays + ' 天';
    if (s.issueValue && valuation(p, now) < s.issueValue * RULE.stRatio) return '估值不足发行时一半';
    return '';
  }
  // 经营者自掏腰包付的开支记成商号亏损（econ.js 结算开支时调用）
  function expense(plot, amount) {
    const market = marketFor(plot);
    if (!market || !market.company || !(amount > 0)) return;
    const row = dayRow(market);
    row.loss = (row.loss || 0) + amount;
  }

  function eligibleAssets(me, now) {
    const d = db();
    const pending = new Set((d.estate || []).map((row) => row.a));
    for (const t of d.takeovers || []) if (t.state === 'open') pending.add(t.a);
    return W.plotsOf(d.world, me.id).filter((p) => {
      if (p.starter || p.stockCompany || p.sealedUntil > now || pending.has(W.index(p.x, p.y))) return false;
      if ((p.partners || []).length || (p.offers || []).length) return false;
      if (p.stock && !isUnusedListing(p)) return false;
      if (p.kind === 'shop') return !!B().useOf(p) && !B().isRes(p);
      return !p.kind || p.kind === 'farm';
    });
  }
  function listing(me, now) {
    const assets = eligibleAssets(me, now).map((p) => ({ plot: p, value: propertyValue(p) }));
    const estimate = assets.reduce((n, row) => n + row.value, 0);
    const listed = companies().some((c) => c.owner === me.id);
    const key = assets.map(({ plot }) => W.index(plot.x, plot.y)).sort((a, b) => a - b).join(',');
    return { assets, estimate, listed, key, qualified: !listed && estimate >= RULE.minValue };
  }
  const assetRow = ({ plot, value }) => ({ title: plot.kind === 'shop' ? title(plot) : (plot.title || '土地'), x: plot.x, y: plot.y, value });
  function listingView(me, now) {
    const draft = listing(me, now);
    return {
      estimate: draft.estimate, listed: draft.listed, qualified: draft.qualified, draft: draft.key,
      price: issuePrice(draft.estimate), assets: draft.assets.map(assetRow)
    };
  }
  function settleMarket(p, note) {
    const owner = user(p.owner);
    const assets = p.company ? assetsOf(p) : [p];
    for (const asset of assets) if (asset.kind === 'shop') B().collect(owner, asset, note);
  }

  function credit(p, id, amount, why, dividend) {
    if (amount <= 0 || isNpcId(id)) return;   // 镇外散户的股款、分红流出镇外
    const note = title(p) + ' · ' + why;
    if (id === FISCAL) G().ledger('stock', amount, note);
    else {
      const u = user(id);
      if (!u) throw Error('商铺股东不存在');
      u.gold = (u.gold || 0) + amount;
      G().book(u, 'in', dividend ? 'dividend' : 'stock', amount, note);
    }
  }

  // 按总股数精确分配，零头轮转。持股不变时复用分配顺序。
  const distributions = new WeakMap();
  function split(p, amount, cursor, send) {
    const units = total(p), holders = p.stock.holders, ids = Object.keys(holders).sort();
    const n = Object.fromEntries(ids.map((id) => [id, Math.floor(amount / units) * holders[id]]));
    const rest = amount % units;
    if (rest) {
      const key = JSON.stringify(ids.map((id) => [id, holders[id]]));
      let cached = distributions.get(p.stock);
      if (!cached || cached.key !== key) {
        const rows = ids.map((id) => ({ id, weight: holders[id], priority: 0 }));
        const slots = [];
        for (let i = 0; i < units; i++) {
          for (const row of rows) row.priority += row.weight;
          const chosen = rows.reduce((a, b) => b.priority > a.priority ? b : a);
          chosen.priority -= units;
          slots.push(chosen.id);
        }
        cached = { key, slots };
        distributions.set(p.stock, cached);
      }
      for (let i = 0; i < rest; i++) n[cached.slots[(cursor + i) % units]]++;
    }
    for (const id of ids) send(id, n[id]);
    return (cursor + rest) % units;
  }

  // 每次收账按持股分营业利润；返回经营者自己那一份
  function dividends(p, amount) {
    dayRow(p).amount += amount;
    let ownerNet = 0;
    p.stock.cursor = split(p, amount, p.stock.cursor || 0, (id, n) => {
      if (id === p.owner) ownerNet = n;
      else credit(p, id, n, '经营分红', true);
    });
    return ownerNet;
  }

  // op = 'convert'：上市资产允许改造；出售、拆除、退地仍要先退市
  function blockRestructure(p, op) {
    if (p.stockCompany) return op === 'convert' ? '' : '这块资产属于上市商号，可以盖房、改造，不能单独出售或拆除';
    return shared(p) ? '还有其他股东，持有全部股份后才能整铺出售、改造或拆除' : '';
  }

  // 整铺强制收购结清时使用公示期间的持股。买家已有的股份也照比例结清。
  function wholeSale(p, amount, buyer) {
    split(p, amount, 0, (id, n) => credit(p, id, n, '整铺收购分款'));
    p.stock.holders = { [buyer]: RULE.shares };
    p.stock.orders = [];
    p.stock.cursor = 0;
  }

  // 基础经营接口仍用地块 owner 做鉴权。控制权换手时只交接建筑及土地，个人货品退还。
  function changeController(p, to) {
    const from = user(p.owner);
    if (from) {
      B().unshelf(p, from);
      B().importsHome(from, p);
      G().settlePlotDebt(p, from, '换掌柜前结清开支');
    }
    delete p.open;
    delete p.bplan;
    delete p.wplan;
    delete p.offers;
    delete p.reclaimAt;
    G().dropDeals(p);
    p.protectUntil = Date.now() + G().TAKEOVER.protect;
    W.setParcelOwner(db().world, W.index(p.x, p.y), to);
    B().invalidate();
    if (!p.stockCompany) D.townNote(name(to) + ' 接管了「' + title(p) + '」');
  }

  function changeCompanyController(company, to) {
    for (const p of assetsOf(company)) {
      G().returnWork(p, user(p.owner));
      changeController(p, to);
    }
    company.owner = to;
    D.townNote(name(to) + ' 持股过 ' + RULE.control + '%，接管了「' + title(company) + '」');
  }
  // 任一玩家持股超过 60% 即接管经营
  function checkControl(p) {
    if (p.company) return false;
    const line = total(p) * RULE.control / 100;
    const top = Object.keys(p.stock.holders).find((id) => id !== p.owner && isPerson(id) && user(id) && shares(p, id) > line);
    if (!top) return false;
    changeController(p, top);
    return true;
  }
  // 持股过 60% 的人。没退市前资产仍归原掌柜；退市时资产交给这个人。
  function majorityHolder(company) {
    const line = total(company) * RULE.control / 100;
    return Object.keys(company.stock.holders).find((id) => isPerson(id) && user(id) && shares(company, id) > line) || null;
  }

  function closeCompany(company, why) {
    const heir = majorityHolder(company);
    const keeper = heir && heir !== company.owner ? heir : company.owner;
    const home = companies().find((c) => c !== company && c.company && c.owner === keeper);
    const plots = assetsOf(company);
    for (const plot of plots) {
      if (keeper !== plot.owner) {
        G().returnWork(plot, user(plot.owner));
        changeController(plot, keeper);
      }
      if (home) plot.stockCompany = home.stock.id;
      else delete plot.stockCompany;
    }
    const d = db();
    d.stockCompanies = companies().filter((c) => c !== company);
    const note = home ? why + '，并入「' + title(home) + '」' : why;
    (d.stockDelisted ||= []).unshift({ title: title(company), owner: name(keeper), why: note, at: Date.now() });
    d.stockDelisted.length = Math.min(d.stockDelisted.length, 12);
    return home || null;
  }
  // 强制退市按每股资产价回购。主动退市另按当前基准价，不走这里。
  const assetPrice = (p) => Math.floor(assetValue(p) / total(p));
  function keeperOf(p) {
    const heir = majorityHolder(p);
    return heir && heir !== p.owner ? heir : p.owner;
  }
  function buyoutDue(p, per) {
    const keeper = keeperOf(p);
    return Object.entries(p.stock.holders).reduce((n, [id, k]) => id === keeper ? n : n + k * per, 0);
  }
  function payOut(p, per, why) {
    const keeper = keeperOf(p);
    for (const [id, n] of Object.entries(p.stock.holders)) if (id !== keeper && n) credit(p, id, n * per, why + ' ' + n + ' 股');
  }
  function chargeKeeper(p, due, why) {
    const payer = user(keeperOf(p));
    if (!payer || !(due > 0)) return;
    const bank = Math.min(Math.max(0, due - Math.max(0, payer.gold || 0)), Math.max(0, payer.bank || 0));
    payer.bank = (payer.bank || 0) - bank;
    payer.gold = (payer.gold || 0) - (due - bank);
    G().book(payer, 'out', 'stock', due, title(p) + ' · ' + why);
  }
  // 强制退市：接手人按每股资产价回购其余股份，身上不够先扣钱庄，再不够记欠账
  function forceDelist(p, why, now) {
    const owner = user(p.owner);
    if (owner) settleMarket(p, ' 退市前结清');
    const per = assetPrice(p), due = buyoutDue(p, per);
    if (due > 0) {
      payOut(p, per, '退市清算');
      chargeKeeper(p, due, '退市清算回购');
    }
    const home = closeCompany(p, why);
    D.townNote('「' + title(p) + '」' + why + '，强制退市' + (due > 0 ? '，每股按 ' + fmt(per) + ' 金币清算' : '') + (home ? '，资产并入「' + title(home) + '」' : ''));
    return true;
  }
  // 每天一次：记昨日盈亏，判断风险警示和强制退市
  function review(p, now) {
    const s = p.stock, day = D.dateKey(now);
    if (s.evalDay === day) return false;
    const first = !s.evalDay;
    s.evalDay = day;
    if (!assetsOf(p).length) return forceDelist(p, '已无资产', now);
    if (!first) {
      const row = s.dividends.find((r) => r.day === D.dateKey(now - DAY));
      const net = row ? (row.amount || 0) - (row.loss || 0) : 0;
      const pendingSum = assetsOf(p).reduce((sum, a) => sum + (a.pending || 0), 0);
      const effective = net < 0 && pendingSum > 0 ? net + Math.floor(pendingSum)
        : net === 0 && pendingSum <= -1 ? Math.ceil(pendingSum) : net;
      if (effective < 0) s.lossDays = (s.lossDays || 0) + 1;
      else if (effective > 0) s.lossDays = 0;
    }
    if ((s.lossDays || 0) >= RULE.delistLossDays) return forceDelist(p, '连续亏损 ' + s.lossDays + ' 天', now);
    if (valuation(p, now) < RULE.delistValue) return forceDelist(p, '估值跌破 ' + fmt(RULE.delistValue), now);
    return true;
  }

  // 破产时按现有规则没收该人的股份。其他股东的股份和店铺保留。
  function onReset(u) {
    for (const p of markets()) {
      if (!shares(p, u.id)) continue;
      if (p.owner === u.id || !phase(p, Date.now())) settleMarket(p, ' 重开前结清');
      p.stock.orders = p.stock.orders.filter((o) => o.by !== u.id);
      const n = shares(p, u.id);
      delete p.stock.holders[u.id];
      p.stock.cursor = 0;
      const next = Object.keys(p.stock.holders).filter((id) => isPerson(id) && user(id))
        .sort((a, b) => shares(p, b) - shares(p, a) || a.localeCompare(b))[0];
      if (!next) {
        if (p.company) closeCompany(p, '股东全部离开');
        else delete p.stock;
        continue;
      }
      p.stock.holders[FISCAL] = shares(p, FISCAL) + n;
      if (p.owner === u.id) {
        if (p.company) changeCompanyController(p, next);
        else changeController(p, next);
      }
    }
  }

  function fiscalRoom(now) {
    const gov = db().gov, spent = gov.stockDay && gov.stockDay.day === D.dateKey(now) ? gov.stockDay.spent : 0;
    return Math.max(0, Math.min(RULE.fiscalDaily - spent, (gov.treasury || 0) - RULE.reserve));
  }

  function trade(p, o, n, buyer, now, manualFiscal = false, quiet = false) {
    const s = p.stock, fiscal = buyer === FISCAL, npc = isNpcId(buyer), me = isPerson(buyer) ? user(buyer) : null;
    const after = shares(p, buyer) + n, cost = n * o.price;
    const cash = () => {
      if (npc) return Infinity;
      if (!fiscal) return me.gold || 0;
      return manualFiscal ? db().gov.treasury || 0 : fiscalRoom(now);
    };
    if (cost > cash()) return manualFiscal ? '财政余额不足' : '金币不足';
    settleMarket(p, ' 股份成交前结清');
    if (cost > cash()) {
      D.save();
      return '结清经营账款后，余额不足';
    }
    if (fiscal) {
      if (!manualFiscal) {
        const gov = db().gov, day = D.dateKey(now);
        if (!gov.stockDay || gov.stockDay.day !== day) gov.stockDay = { day, spent: 0 };
        gov.stockDay.spent += cost;
      }
      G().ledger('stock', -cost, title(p) + ' · 财政买入 ' + n + ' 股');
    } else if (me) {
      me.gold -= cost;
      G().book(me, 'out', o.by === FISCAL ? 'stockGov' : 'stock', cost, title(p) + ' · 买入 ' + n + ' 股');
    }
    const taxPaid = G().tax('stock', cost * taxRate(), title(p) + ' · 股份交易税', isPerson(o.by) ? user(o.by) : undefined);
    credit(p, o.by, cost - taxPaid, (o.ipo ? '发行 ' : '卖出 ') + n + ' 股');
    s.holders[buyer] = after;
    s.holders[o.by] -= n;
    if (!s.holders[o.by]) delete s.holders[o.by];
    o.n -= n;
    if (!o.n) s.orders = s.orders.filter((q) => q !== o);
    const row = { at: now, price: o.price, n };
    if (fiscal || o.by === FISCAL) row.fiscal = true;
    if (npc || isNpcId(o.by)) row.npc = true;
    if (o.ipo) row.ipo = true;
    s.trades.unshift(row);
    if (s.trades.length > 40) s.trades.length = 40;
    s.cursor = 0;
    nudgeMarket(p, o.price, now);
    delete p.stock.idleSince;
    adjustOrders(p, now);
    checkControl(p);
    if (!quiet) D.save();
    return '';
  }

  /* ---------- 镇外散户（NPC）：每小时每家看一次 ---------- */
  function npcReview(p, now) {
    const s = p.stock, hour = Math.floor(now / HOUR);
    if (!p.company || s.npcHour === hour) return false;
    s.npcHour = hour;
    if (phase(p, now)) return true;
    const ref = referencePrice(p, now), warned = !!risk(p, now), units = total(p), band = bandOf(p, now);
    // 买：不高于每股估值的卖单，从便宜的买起；风险警示的不买
    if (!warned) {
      let budget = Math.min(Math.floor(units * RULE.npcShares / 100) - shares(p, NPC), Math.ceil(units * RULE.npcHourly / 100));
      const asks = s.orders.filter((o) => o.by !== NPC && o.price <= ref && (o.by === FISCAL || isNpcId(o.by) || user(o.by)))
        .sort((a, b) => a.price - b.price || a.at - b.at);
      for (const o of asks) {
        if (budget <= 0) break;
        const n = Math.min(budget, o.n, shares(p, o.by));
        if (n <= 0 || trade(p, o, n, NPC, now, false, true)) continue;
        budget -= n;
        if (!alive(p)) return true;
      }
    }
    // 卖：手里的股份挂在估值上方一成；风险警示时打九折抛
    const held = shares(p, NPC), mine = s.orders.find((o) => o.by === NPC);
    if (held) {
      const price = clampToBand(clampPrice(ref * (warned ? 0.9 : 1.1)), band);
      if (mine) { mine.n = held; mine.price = price; }
      else s.orders.push({ id: D.uid('so_'), by: NPC, n: held, price, at: now });
    } else if (mine) s.orders = s.orders.filter((o) => o !== mine);
    return true;
  }

  // 这一小时的散户情绪。AI 写入 gov.stockMood；没有就按小时轮换，买卖不会停。
  function moodOf(now) {
    const hour = Math.floor(now / HOUR), mood = (db().gov || {}).stockMood;
    if (mood && mood.hour === hour && Number.isInteger(mood.bias)) return Math.max(-2, Math.min(2, mood.bias));
    return (hour % 5) - 2;
  }
  function crowdAct(p, now) {
    const s = p.stock, hour = Math.floor(now / HOUR);
    if (!p.company || s.crowdHour === hour) return false;
    s.crowdHour = hour;
    if (phase(p, now)) return true;
    const band = bandOf(p, now), warned = !!risk(p, now), units = total(p), mood = moodOf(now);
    const capEach = Math.max(1, Math.floor(units * 0.04));
    let room = Math.max(0, Math.floor(units * RULE.crowdCap / 100) - CROWD.reduce((n, [id]) => n + shares(p, id), 0));
    const rows = CROWD.map(([id, , lean], i) => ({ id, i, lean, tilt: Math.max(-2, Math.min(2, mood + lean)) }));
    for (const row of rows) {
      if (row.tilt > 0) continue;
      const held = shares(p, row.id);
      if (!held) continue;
      const price = clampToBand(clampPrice(band.mid * (1 + 0.08 * row.tilt)), band);
      const mine = s.orders.find((o) => o.by === row.id);
      if (mine) { mine.n = held; mine.price = price; }
      else s.orders.push({ id: D.uid('so_'), by: row.id, n: held, price, at: now });
    }
    if (warned) return true;
    // 捡便宜的先买，追高的后买，这一小时的最后一笔才能把价格带往情绪的方向
    const buyers = rows.filter((row) => row.tilt >= 0).sort((a, b) => (b.i % 2) - (a.i % 2) || a.tilt - b.tilt);
    for (const row of buyers) {
      if (room <= 0) continue;
      const limit = clampToBand(clampPrice(band.mid * (1 + 0.1 * row.tilt)), band);
      let budget = Math.min(capEach - shares(p, row.id), RULE.crowdLot, room);
      if (budget <= 0) continue;
      let asks = s.orders.filter((o) => o.by !== row.id && o.price <= limit && o.price >= band.low && (o.by === FISCAL || isNpcId(o.by) || user(o.by)));
      if (row.i % 2 === 0) {
        const floor = p.stock.marketPrice > 0 ? p.stock.marketPrice : band.market;
        asks = asks.filter((o) => o.price >= floor);
      }
      asks.sort((a, b) => row.i % 2 === 0 ? b.price - a.price || a.at - b.at : a.price - b.price || a.at - b.at);
      for (const o of asks) {
        if (budget <= 0 || room <= 0) break;
        const n = Math.min(budget, room, o.n, shares(p, o.by));
        if (n <= 0 || trade(p, o, n, row.id, now, false, true)) continue;
        budget -= n;
        room -= n;
        if (!alive(p)) return true;
      }
    }
    return true;
  }
  function crowdReview(now = Date.now()) {
    const hour = Math.floor(now / HOUR), gov = db().gov;
    if (!gov || gov.stockMoodHour === hour) return null;
    const brief = markets().filter((p) => p.company && alive(p)).slice(0, 8).map((p) => {
      const band = bandOf(p, now);
      return { title: title(p), value: band.value, market: band.market, last: p.stock.trades[0]?.price || 0, risk: risk(p, now) ? 1 : 0 };
    });
    if (!brief.length) return null;
    gov.stockMoodHour = hour;
    D.save();
    let used = false;
    return {
      brief,
      apply(bias, note) {
        if (used || gov.stockMoodHour !== hour) return false;
        const b = Math.round(Number(bias));
        if (!Number.isInteger(b)) return false;
        used = true;
        gov.stockMood = { hour, bias: Math.max(-2, Math.min(2, b)), note: String(note || '').slice(0, 16) };
        D.save();
        return true;
      }
    };
  }

  let scannedAt = 0;
  function tick(now) {
    const ready = prepare(now);
    if (scannedAt && now - scannedAt < 60000) return ready;
    scannedAt = now;
    let changed = ready;
    const day = D.dateKey(now);
    for (const p of markets()) {
      if (p.company && ensureCompany(p)) changed = true;
      if (p.company && review(p, now)) changed = true;
      if (!alive(p)) continue;
      if ((p.company || shared(p)) && p.stock.paidDay !== day && !phase(p, now)) {
        settleMarket(p, ' 上市资产结算');
        p.stock.paidDay = day;
        changed = true;
      }
      if (npcReview(p, now)) changed = true;
      if (crowdAct(p, now)) changed = true;
    }
    return changed;
  }

  function fiscalQuantity(p, o, now, ref) {
    if (o.by === FISCAL || !user(o.by) || o.price < 1 || o.price > ref) return 0;
    const held = shares(p, FISCAL), cap = Math.floor(total(p) * RULE.fiscalShares / 100);
    return Math.max(0, Math.min(o.n, shares(p, o.by), cap - held, Math.floor(fiscalRoom(now) / o.price)));
  }

  function fiscalReview(now = Date.now()) {
    const hour = Math.floor(now / HOUR), gov = db().gov;
    if (gov.stockReviewHour === hour) return null;
    const buys = [], sells = [];
    for (const p of markets()) {
      if (phase(p, now) || p.stock.orders.some((o) => o.by === FISCAL)) continue;
      const ref = referencePrice(p, now), held = shares(p, FISCAL), warned = !!risk(p, now);
      const sellAt = clampToBand(ref, bandOf(p, now));
      const info = { ref, held, last: p.stock.trades[0]?.price || 0, previous: p.stock.trades[1]?.price || 0,
        dividends: p.stock.dividends.filter((d) => d.day >= minDate(now, 6)).reduce((n, d) => n + d.amount, 0) / total(p) };
      const best = warned ? null : p.stock.orders.filter((o) => fiscalQuantity(p, o, now, ref) > 0)
        .sort((a, b) => a.price - b.price || a.at - b.at)[0];
      if (best) buys.push({ id: p.stock.id, order: best.id, quote: { ...info, op: 'buy', price: best.price, n: fiscalQuantity(p, best, now, ref) } });
      if (held) sells.push({ id: p.stock.id, quote: { ...info, op: 'sell', price: sellAt, n: held } });
    }
    buys.sort((a, b) => a.quote.price / a.quote.ref - b.quote.price / b.quote.ref);
    sells.sort((a, b) => a.quote.dividends / a.quote.ref - b.quote.dividends / b.quote.ref);
    const options = buys.slice(0, 6).concat(sells.slice(0, 6));
    if (!options.length) return null;
    gov.stockReviewHour = hour;
    D.save();
    let used = false;
    return {
      choices: options.map(({ quote }) => ({ ...quote })),
      apply(pick, at = Date.now()) {
        if (used || !Number.isInteger(pick) || !options[pick] || db().gov !== gov || Math.floor(at / HOUR) !== hour) return false;
        used = true;
        const { id, order, quote } = options[pick], p = find(id);
        if (!p || phase(p, at) || p.stock.orders.some((o) => o.by === FISCAL)) return false;
        const ref = referencePrice(p, at);
        if (quote.op === 'buy') {
          const o = p.stock.orders.find((q) => q.id === order);
          if (!o || o.price !== quote.price || fiscalQuantity(p, o, at, ref) < quote.n) return false;
          return !trade(p, o, quote.n, FISCAL, at);
        }
        if (shares(p, FISCAL) < quote.n || clampToBand(ref, bandOf(p, at)) !== quote.price) return false;
        p.stock.orders.push({ id: D.uid('so_'), by: FISCAL, price: quote.price, n: quote.n, at });
        D.save();
        return true;
      }
    };
  }

  function summary(p, me, now) {
    const s = p.stock, last = s.trades[0], value = valuation(p, now);
    return {
      id: s.id, x: p.x, y: p.y, title: title(p), use: p.shopType, owner: name(p.owner),
      company: !!p.company, total: total(p), value, per: clampPrice(value / total(p)),
      issuePrice: s.issuePrice || 0, ipo: (ipoOrder(p) || {}).n || 0,
      phase: phase(p, now), risk: risk(p, now), held: shares(p, me.id), fiscal: shares(p, FISCAL), npc: shares(p, NPC),
      mine: p.owner === me.id,
      price: last ? last.price : 0, previous: s.trades[1] ? s.trades[1].price : 0,
      at: last ? last.at : 0, offers: s.orders.length,
      week: s.dividends.filter((row) => row.day >= minDate(now, 6)).reduce((n, row) => n + row.amount, 0)
    };
  }
  function detail(p, me, now) {
    adjustOrders(p, now);
    const s = p.stock, out = summary(p, me, now);
    const from = minDate(now, RULE.earnDays - 1);
    Object.assign(out, {
      estimate: assetValue(p), earnings: Math.round(earnings(p, now)), lossDays: s.lossDays || 0,
      band: bandOf(p, now),
      idle: p.company && !s.orders.some((o) => o.n > 0) && s.idleSince ? { next: s.idleSince + RULE.idleHours * HOUR } : undefined,
      control: Math.floor(total(p) * RULE.control / 100) + 1,
      days: s.dividends.filter((r) => r.day >= from).map((r) => ({ day: r.day, profit: r.amount || 0, loss: r.loss || 0 })),
      assets: p.company ? assetsOf(p).map((asset) => ({ x: asset.x, y: asset.y, title: asset.kind === 'shop' ? title(asset) : (asset.title || '土地') })) : undefined,
      holders: Object.entries(s.holders).map(([id, n]) => ({ name: name(id), n, controls: id === p.owner, fiscal: id === FISCAL, npc: isNpcId(id), me: id === me.id }))
        .sort((a, b) => b.n - a.n),
      orders: s.orders.slice().sort((a, b) => a.price - b.price || a.at - b.at)
        .map((o) => ({ id: o.id, n: o.n, price: o.price, seller: o.ipo ? '发行 · ' + name(o.by) : name(o.by), mine: o.by === me.id, ipo: !!o.ipo,
          fiscal: o.by === FISCAL, npc: isNpcId(o.by) })),
      trades: s.trades.slice(0, 20),
      free: shares(p, me.id) - ipoLeft(p, me.id)
    });
    if (p.company && p.owner === me.id) out.injectable = listing(me, now).assets.map(assetRow);
    if (p.company && shares(p, me.id) > total(p) * RULE.control / 100) {
      const per = bandOf(p, now).mid;
      out.buyout = { per, due: (total(p) - shares(p, me.id)) * per };
    }
    return out;
  }

  function route(req, res, method, me) {
    const json = (code, data) => D.json(res, code, data);
    const bad = (error) => json(400, { error });
    const now = Date.now();
    const purse = () => ({ cash: me.gold || 0, rule: RULE,
      ...(me.isAdmin ? { fiscalCash: Math.max(0, db().gov.treasury || 0) } : {}) });
    if (method === 'GET') {
      // 打开页面只校正报价。散户买卖、收账和退市检查放在后台定时里，避免每次点进股市都跑一轮。
      if (prepare(now)) D.save();
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      if (id) {
        const p = find(id);
        return p ? json(200, Object.assign(purse(), { shop: detail(p, me, now) })) : json(404, { error: '这家商号已退市' });
      }
      const list = markets().map((p) => summary(p, me, now));
      const hour = Math.floor(now / HOUR), mood = (db().gov || {}).stockMood;
      const crowd = mood && mood.hour === hour ? { bias: mood.bias, note: mood.note || '' } : { bias: (hour % 5) - 2, note: '' };
      return json(200, Object.assign(purse(), { list, listing: listingView(me, now), delisted: (db().stockDelisted || []).slice(0, 6), crowd }));
    }
    if (method !== 'POST') return json(405, { error: '操作不支持' });
    if (prepare(now)) D.save();
    return D.withBody(req, res, (b) => {
      const op = String(b.op || '');
      const fiscal = b.fiscal === true;
      if (fiscal && (!me.isAdmin || !['buy', 'offer', 'cancel'].includes(op))) return json(403, { error: '仅管理员可操作财政持股交易' });
      if (op === 'list') {
        if (G().detained(me, now)) return bad('拘留期间不能上市');
        const draft = listing(me, now);
        if (draft.listed) return bad('你已经有一个上市商号');
        if (!draft.qualified) return bad('可上市资产估值不足 ' + fmt(RULE.minValue) + ' 金币');
        if (b.draft !== draft.key) return bad('资产清单已变化，请重新查看');
        if ((me.gold || 0) < RULE.listingFee) return bad('可用金币不足 ' + fmt(RULE.listingFee) + '，无法缴纳上市费');
        if (b.total != null && Number(b.total) !== RULE.issue) return bad('固定发行 ' + RULE.issue + ' 股');
        const price = issuePrice(draft.estimate);
        if (b.price != null && Number(b.price) !== price) return bad('发行价已按最新估值更新，请重新确认');
        const id = D.uid('co_'), company = {
          company: true, title: (me.name || '新镇民') + '商号', owner: me.id,
          stock: { id, total: RULE.issue, holders: { [me.id]: RULE.issue }, trades: [], dividends: [],
            issuePrice: price, issueValue: draft.estimate, marketPrice: price, listedAt: now, evalDay: D.dateKey(now), rules: 3,
            orders: [{ id: D.uid('so_'), by: me.id, n: RULE.issue, price, at: now, ipo: true }] }
        };
        // 复核拟纳入的资产和费用以后，再一次性完成交割。
        for (const { plot } of draft.assets) {
          if (plot.kind === 'shop') B().collect(me, plot, ' 上市前结清');
        }
        if ((me.gold || 0) < RULE.listingFee) {
          D.save();
          return bad('结清经营账款后，金币不足以支付上市费');
        }
        for (const { plot } of draft.assets) {
          delete plot.stock;
          delete plot.reclaimAt;
          plot.stockCompany = id;
        }
        (db().stockCompanies ||= []).push(company);
        me.gold -= RULE.listingFee;
        G().book(me, 'out', 'stockGov', RULE.listingFee, '商号上市费');
        G().ledger('stock', RULE.listingFee, company.title + ' · 上市费');
        D.townNote(company.title + ' 上市，' + RULE.issue + ' 股按每股 ' + fmt(price) + ' 金币挂出');
        D.save();
        return json(200, Object.assign(purse(), { ok: true, msg: '已上市，' + RULE.issue + ' 股按基准价挂出', shop: detail(company, me, now) }));
      }
      const p = find(String(b.id || ''));
      if (!p) return bad('这家商号已退市');
      const id = fiscal ? FISCAL : me.id, s = p.stock;
      const ok = (msg) => { D.save(); json(200, Object.assign(purse(), { ok: true, msg, shop: detail(p, me, now) })); };
      if (op === 'withdraw') {
        if (!p.company) return bad('只有上市商号能主动退市');
        if (!(shares(p, me.id) > total(p) * RULE.control / 100)) return bad('持股需超过 ' + RULE.control + '% 才能主动退市');
        const per = bandOf(p, now).mid, due = (total(p) - shares(p, me.id)) * per;
        if (Number(b.due) !== due) return bad('回购报价已变化，请刷新后再确认');
        if ((me.gold || 0) < due) return bad('按当前价收回其余股份需要 ' + fmt(due) + ' 金币，金币不足');
        settleMarket(p, ' 退市前结清');
        if ((me.gold || 0) < due) { D.save(); return bad('结清经营账款后，金币不足'); }
        for (const [hid, n] of Object.entries(s.holders)) if (hid !== me.id && n) credit(p, hid, n * per, '退市收回 ' + n + ' 股');
        if (due) {
          me.gold -= due;
          G().book(me, 'out', 'stock', due, title(p) + ' · 按当前价收回股份');
        }
        const home = closeCompany(p, '主动退市');
        D.townNote('「' + title(p) + '」主动退市，每股 ' + fmt(per) + ' 金币收回其余股份' + (home ? '，资产并入「' + title(home) + '」' : ''));
        D.save();
        return json(200, { ok: true, msg: home ? '已退市，资产并入你的上市商号' : '已退市，资产归你所有' });
      }
      if (op === 'inject') {
        if (!p.company || p.owner !== me.id) return bad('只有经营者能注入资产');
        const plot = listing(me, now).assets.map((row) => row.plot).find((q) => q.x === Number(b.x) && q.y === Number(b.y));
        if (!plot) return bad('这块地不能注入');
        if (plot.kind === 'shop') B().collect(me, plot, ' 注入前结清');
        delete plot.stock;
        delete plot.reclaimAt;
        plot.stockCompany = s.id;
        return ok('已注入商号，估值随之上调');
      }
      if (op === 'cancel') {
        const order = s.orders.find((o) => o.by === id && o.id === b.order);
        if (!order) return bad('挂单已经结束');
        if (order.ipo) return bad('发行挂单按估值价挂着，买回要按现价付钱');
        s.orders = s.orders.filter((o) => o !== order);
        return ok(fiscal ? '财政卖单已撤销' : '已撤单');
      }
      const paused = phase(p, now);
      if (paused) return bad(paused + '期间暂停交易');
      if (G().detained(me, now)) return bad('拘留期间暂停股份交易');
      const n = Number(b.n), units = total(p);
      if (!Number.isInteger(n) || n < 1 || n > units) return bad('股数须为 1 到 ' + units + ' 的整数');
      if (op === 'offer') {
        if (n > shares(p, id) - ipoLeft(p, id)) return bad('持股不足（发行挂单里的股份需先回购）');
        const price = Number(b.price);
        const band = bandOf(p, now);
        if (!Number.isInteger(price) || price < band.low || price > band.high) return bad('单价须在 ' + fmt(band.low) + ' 到 ' + fmt(band.high) + ' 之间（基准 ' + fmt(band.mid) + ' 的正负 ' + Math.round(RULE.band * 100) + '%）');
        s.orders = s.orders.filter((o) => o.by !== id || o.ipo);
        const order = { id: D.uid('so_'), by: id, n, price, at: now };
        if (fiscal) order.placedBy = me.id;
        s.orders.push(order);
        return ok(fiscal ? '财政卖单已挂牌' : '已挂牌');
      }
      if (op !== 'buy') return bad('操作不支持');
      const o = s.orders.find((q) => q.id === b.order);
      if (!o || o.n < n || o.price !== Number(b.price) || shares(p, o.by) < n) return bad('挂单已更新，请刷新后再买');
      // 买回自己的发行股：按现价付给卖家（自己），成交扣税，股份回到可自由挂牌
      if (o.ipo && o.by === id) {
        if (!me) return bad('发行股要用个人账户买回');
        const cost = n * o.price;
        if ((me.gold || 0) < cost) return bad('买回发行股需要 ' + fmt(cost) + ' 金币');
        me.gold -= cost;
        G().book(me, 'out', 'stock', cost, title(p) + ' · 买回发行股 ' + n + ' 股');
        const taxPaid = G().tax('stock', cost * taxRate(), title(p) + ' · 股份交易税', me);
        const back = cost - taxPaid;
        if (back > 0) {
          me.gold += back;
          G().book(me, 'in', 'stock', back, title(p) + ' · 卖出发行股 ' + n + ' 股');
        }
        o.n -= n;
        if (!o.n) s.orders = s.orders.filter((q) => q !== o);
        return ok('已买回 ' + n + ' 股，' + fmt(back) + ' 金币付给你（扣税 ' + fmt(taxPaid) + '）');
      }
      if (id === o.by) return bad('不能买入自己挂出的股份');
      if (isPerson(o.by) && !user(o.by)) return bad('卖家已注销');
      const error = trade(p, o, n, id, now, fiscal);
      if (error) return bad(error);
      const took = isPerson(id) && p.owner === id && alive(p);
      return ok((fiscal ? '财政已买入 ' : '已买入 ') + n + ' 股' + (took && shares(p, id) > units * RULE.control / 100 ? '，你已接管经营' : ''));
    });
  }
  return { tick, fiscalReview, crowdReview, route, dividends, expense, marketFor, shared, blockRestructure, wholeSale, onReset, shares, total, assetValue, valuation, companies, assetsOf, RULE };
};
