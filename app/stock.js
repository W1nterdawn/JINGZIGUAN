'use strict';

/* V2 商号股：发行价固定，估值影响新报价和退市，收账按股分配。 */
const DAY = 86400000;
const HOUR = 3600000;
const FISCAL = '@fiscal';
const NPC = '@npc';
// 镇外散户不是一个人，存量持股和挂单继续有效。
const CROWD = [
  ['@n0', '周婶'], ['@n1', '老槐'], ['@n2', '河西客'], ['@n3', '码头张'],
  ['@n4', '花店刘'], ['@n5', '渡口陈'], ['@n6', '南街吴'], ['@n7', '北坡孙'],
  ['@n8', '茶馆赵'], ['@n9', '粮行钱'], ['@n10', '木匠周'], ['@n11', '船户李']
];
const isNpcId = (id) => id === NPC || CROWD.some(([k]) => k === id);
const RULE = {
  minValue: 100000, listingFee: 500000, issue: 1000, issues: [1000], ipoShares: 499, shares: 100, control: 50,
  band: 0.2, tax: 0.05,
  fiscalShares: 20, fiscalDaily: 5000, reserve: 20000,
  npcShares: 25, npcHourly: 1,
  earnDays: 7, earnMultiple: 20,
  stLossDays: 3, stRatio: 0.5, delistValue: 100000, delistDays: 7, fiscalRecovery: 0.5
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
  const controlShares = (p) => Math.floor(total(p) * RULE.control / 100) + 1;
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
    if (!p.stock.issuePrice) { p.stock.issuePrice = ipoOrder(p)?.price || clampPrice(p.stock.issueValue / total(p)); dirty = true; }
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
  function bandOf(p, now = Date.now()) {
    const mid = referencePrice(p, now);
    const low = clampPrice(mid * (1 - RULE.band));
    const high = Math.max(low, Math.floor(Math.min(MAX_PRICE, mid * (1 + RULE.band))));
    return { mid, low, high };
  }
  const clampToBand = (price, band) => Math.min(band.high, Math.max(band.low, clampPrice(price)));

  function risk(p, now) {
    if (!p.company) return '';
    const s = p.stock;
    if (valuation(p, now) < RULE.delistValue) {
      return '估值低于 ' + fmt(RULE.delistValue) + '（' + (s.lowDays || 0) + '/' + RULE.delistDays + ' 天）';
    }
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
  function compensateAsset(market, amount, note) {
    split(market, amount, 0, (id, n) => credit(market, id, n, note));
  }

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

  function transferCompanyAssets(company, to) {
    for (const p of assetsOf(company)) {
      G().returnWork(p, user(p.owner));
      changeController(p, to);
    }
    company.owner = to;
  }
  function majorityHolder(p) {
    return Object.keys(p.stock.holders).find((id) => isPerson(id) && user(id) && shares(p, id) >= controlShares(p));
  }

  function checkLegacyControl(p, now) {
    if (p.company) return false;
    const next = majorityHolder(p);
    if (!next || next === p.owner || phase(p, now)) return false;
    changeController(p, next);
    return true;
  }

  const delistingBuyer = (p) => majorityHolder(p) || p.owner;

  function recordDelisting(p, why, now) {
    const d = db();
    d.stockCompanies = companies().filter((c) => c !== p);
    (d.stockDelisted ||= []).unshift({ title: title(p), owner: name(p.owner), why, at: now });
    d.stockDelisted.length = Math.min(d.stockDelisted.length, 12);
    D.townNote('「' + title(p) + '」' + why);
  }

  function buyoutQuote(p, id, now, forced = false) {
    const assets = assetValue(p);
    const value = forced ? assets : Math.max(assets, valuation(p, now));
    const per = Math.ceil(value / total(p));
    const n = total(p) - shares(p, id);
    const due = n * per;
    const cash = Math.min(due, Math.max(0, Math.floor(user(id).gold || 0)));
    const plots = [];
    let land = 0;
    if (cash < due) {
      const candidates = assetsOf(p).map((plot) => ({ plot, value: propertyValue(plot) }))
        .filter(({ value }) => value > 0).sort((a, b) => a.value - b.value);
      while (land < due - cash && candidates.length) {
        // 优先选足以覆盖差额的最便宜地块，一块不够时先抵扣估值最高的一块。
        const covering = candidates.findIndex(({ value }) => value >= due - cash - land);
        const [asset] = candidates.splice(covering >= 0 ? covering : candidates.length - 1, 1);
        land += asset.value;
        plots.push(assetRow(asset));
      }
    }
    const short = Math.max(0, due - cash - land);
    const change = Math.max(0, cash + land - due);
    const settlement = JSON.stringify([cash, plots.map(({ x, y, value }) => [x, y, value])]);
    return { per, n, due, cash, plots, land, short, change, settlement };
  }

  function playerBuyout(p, buyer, quote, why, now) {
    if (quote.due) {
      const owner = user(p.owner);
      buyer.gold = (buyer.gold || 0) - quote.cash;
      G().book(buyer, 'out', 'stock', quote.cash, title(p) + ' · 退市回购');
      for (const plot of quote.plots) {
        G().reclaimStockPlot(W.anchorAt(db().world, plot.x, plot.y), owner);
      }
      if (quote.land) {
        G().ledger('stock', -quote.land, title(p) + ' · 退市按估值回收地产');
        if (quote.change) credit(p, buyer.id, quote.change, '地块抵扣找零');
        B().invalidate();
      }
      for (const [id, n] of Object.entries(p.stock.holders)) {
        if (id !== buyer.id) credit(p, id, n * quote.per, '退市回购 ' + n + ' 股');
      }
    }
    if (p.owner !== buyer.id) transferCompanyAssets(p, buyer.id);
    for (const plot of assetsOf(p)) delete plot.stockCompany;
    recordDelisting(p, why + ' · 每股 ' + fmt(quote.per) + ' 金币'
      + (quote.land ? ' · 抵扣 ' + quote.plots.length + ' 块地' : ''), now);
  }

  function fiscalBuyout(p, now) {
    const assets = assetsOf(p);
    const proceeds = Math.floor(assetValue(p) * RULE.fiscalRecovery);
    if (proceeds > 0) {
      G().ledger('stock', -proceeds, title(p) + ' · 财政折价回收地产');
      split(p, proceeds, 0, (id, amount) => credit(p, id, amount, '财政退市清算'));
    }
    for (const plot of assets) G().reclaimStockPlot(plot, user(plot.owner));
    if (assets.length) B().invalidate();
    recordDelisting(p, assets.length ? '强制退市 · 财政回收 ' + fmt(proceeds) + ' 金币' : '强制退市 · 已无资产', now);
  }

  // 漏查日期不算作连续低估值。首次按新规则检查时从零开始。
  function review(p, now) {
    const s = p.stock, day = D.dateKey(now), yesterday = D.dateKey(now - DAY);
    if (s.reviewDay === day) return false;
    if (!assetsOf(p).length) { fiscalBuyout(p, now); return true; }
    if (phase(p, now)) return false;
    const previous = s.reviewDay;
    s.reviewDay = day;
    settleMarket(p, ' 每日股市结算');
    const row = s.dividends.find((r) => r.day === yesterday);
    const net = row ? (row.amount || 0) - (row.loss || 0) : 0;
    s.lossDays = net < 0 ? (previous === yesterday ? (s.lossDays || 0) : 0) + 1 : 0;
    s.lowDays = valuation(p, now) < RULE.delistValue ? (previous === yesterday ? (s.lowDays || 0) : 0) + 1 : 0;
    if (s.lowDays >= RULE.delistDays) {
      const buyer = user(delistingBuyer(p));
      const quote = buyer && buyoutQuote(p, buyer.id, now, true);
      if (quote && !quote.short) playerBuyout(p, buyer, quote, '强制退市 · 回购', now);
      else fiscalBuyout(p, now);
    }
    return true;
  }

  function onReset(u) {
    for (const p of markets()) {
      const n = shares(p, u.id);
      if (!n && p.owner !== u.id) continue;
      if (p.owner === u.id || !phase(p, Date.now())) settleMarket(p, ' 重开前结清');
      p.stock.orders = p.stock.orders.filter((o) => o.by !== u.id);
      delete p.stock.holders[u.id];
      if (n) p.stock.holders[FISCAL] = shares(p, FISCAL) + n;
      p.stock.cursor = 0;
      if (p.owner !== u.id) continue;
      if (p.company) {
        const now = Date.now(), buyer = user(majorityHolder(p));
        const quote = buyer && buyoutQuote(p, buyer.id, now, true);
        if (quote && !quote.short && !phase(p, now)) playerBuyout(p, buyer, quote, '掌柜重开 · 退市', now);
        else fiscalBuyout(p, now);
        continue;
      }
      const next = Object.keys(p.stock.holders).filter((id) => isPerson(id) && user(id))
        .sort((a, b) => shares(p, b) - shares(p, a) || a.localeCompare(b))[0];
      if (next) changeController(p, next);
      else delete p.stock;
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
    checkLegacyControl(p, now);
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
      const asks = s.orders.filter((o) => !isNpcId(o.by) && o.price <= ref && (o.by === FISCAL || user(o.by)))
        .sort((a, b) => a.price - b.price || a.at - b.at);
      for (const o of asks) {
        if (budget <= 0) break;
        const n = Math.min(budget, o.n, shares(p, o.by));
        if (n <= 0 || trade(p, o, n, NPC, now, false, true)) continue;
        budget -= n;
        if (!alive(p)) return true;
      }
    }
    // 既有散户卖单仍按原价，没有卖单的持股可以重新挂牌。
    for (const id of [NPC, ...CROWD.map(([key]) => key)]) {
      const held = shares(p, id);
      if (held && !s.orders.some((o) => o.by === id)) {
        const price = clampToBand(clampPrice(ref * (warned ? 0.9 : 1.1)), band);
        s.orders.push({ id: D.uid('so_'), by: id, n: held, price, at: now });
      }
    }
    return true;
  }

  let scannedAt = 0;
  function tick(now) {
    if (scannedAt && now - scannedAt < 60000) return false;
    scannedAt = now;
    let changed = false;
    const day = D.dateKey(now);
    for (const p of shops()) {
      if (!isUnusedListing(p)) continue;
      delete p.stock;
      changed = true;
    }
    for (const p of markets()) {
      if (p.company && ensureCompany(p)) changed = true;
      if (p.company && review(p, now)) changed = true;
      if (!alive(p)) continue;
      if (checkLegacyControl(p, now)) changed = true;
      if (!p.company && shared(p) && p.stock.paidDay !== day && !phase(p, now)) {
        settleMarket(p, ' 上市资产结算');
        p.stock.paidDay = day;
        changed = true;
      }
      if (npcReview(p, now)) changed = true;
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
          if (!o || risk(p, at) || o.price !== quote.price || fiscalQuantity(p, o, at, ref) < quote.n) return false;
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
    const s = p.stock, out = summary(p, me, now);
    const from = minDate(now, RULE.earnDays - 1);
    const majority = p.company ? majorityHolder(p) : null;
    Object.assign(out, {
      estimate: assetValue(p), earnings: Math.round(earnings(p, now)), lossDays: s.lossDays || 0,
      band: bandOf(p, now),
      control: controlShares(p),
      days: s.dividends.filter((r) => r.day >= from).map((r) => ({ day: r.day, profit: r.amount || 0, loss: r.loss || 0 })),
      assets: p.company ? assetsOf(p).map((asset) => ({ x: asset.x, y: asset.y, title: asset.kind === 'shop' ? title(asset) : (asset.title || '土地') })) : undefined,
      holders: Object.entries(s.holders).map(([id, n]) => ({ name: name(id), n, controls: id === p.owner, majority: id === majority, fiscal: id === FISCAL, npc: isNpcId(id), me: id === me.id }))
        .sort((a, b) => b.n - a.n),
      orders: s.orders.slice().sort((a, b) => a.price - b.price || a.at - b.at)
        .map((o) => ({ id: o.id, n: o.n, price: o.price, seller: o.ipo ? '发行 · ' + name(o.by) : name(o.by), mine: o.by === me.id, ipo: !!o.ipo,
          fiscal: o.by === FISCAL, npc: isNpcId(o.by) })),
      trades: s.trades.slice(0, 20),
      free: shares(p, me.id) - ipoLeft(p, me.id)
    });
    if (p.company && p.owner === me.id) out.injectable = listing(me, now).assets.map(assetRow);
    if (p.company && delistingBuyer(p) === me.id && !out.phase) out.buyout = buyoutQuote(p, me.id, now);
    return out;
  }

  function route(req, res, method, me) {
    const json = (code, data) => D.json(res, code, data);
    const bad = (error) => json(400, { error });
    const now = Date.now();
    const purse = () => ({ cash: me.gold || 0, rule: RULE,
      ...(me.isAdmin ? { fiscalCash: Math.max(0, db().gov.treasury || 0) } : {}) });
    if (method === 'GET') {
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      if (id) {
        const p = find(id);
        return p ? json(200, Object.assign(purse(), { shop: detail(p, me, now) })) : json(404, { error: '这家商号已退市' });
      }
      const list = markets().map((p) => summary(p, me, now));
      return json(200, Object.assign(purse(), { list, listing: listingView(me, now), delisted: (db().stockDelisted || []).slice(0, 6) }));
    }
    if (method !== 'POST') return json(405, { error: '操作不支持' });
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
        if (b.total != null && Number(b.total) !== RULE.issue) return bad('总股本固定为 ' + RULE.issue + ' 股');
        const price = issuePrice(draft.estimate);
        if (b.price != null && Number(b.price) !== price) return bad('发行价已按最新估值更新，请重新确认');
        const id = D.uid('co_'), company = {
          company: true, title: (me.name || '新镇民') + '商号', owner: me.id,
          stock: { id, total: RULE.issue, holders: { [me.id]: RULE.issue }, trades: [], dividends: [],
            issuePrice: price, issueValue: draft.estimate, listedAt: now,
            orders: [{ id: D.uid('so_'), by: me.id, n: RULE.ipoShares, price, at: now, ipo: true }] }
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
        require('./tasks').milestone(me, 'stock');
        (db().stockCompanies ||= []).push(company);
        me.gold -= RULE.listingFee;
        G().book(me, 'out', 'stockGov', RULE.listingFee, '商号上市费');
        G().ledger('stock', RULE.listingFee, company.title + ' · 上市费');
        D.townNote(company.title + ' 上市，' + RULE.ipoShares + ' 股按每股 ' + fmt(price) + ' 金币挂出');
        D.save();
        return json(200, Object.assign(purse(), { ok: true, msg: '已上市，' + RULE.ipoShares + ' 股按发行价挂出', shop: detail(company, me, now) }));
      }
      const p = find(String(b.id || ''));
      if (!p) return bad('这家商号已退市');
      const id = fiscal ? FISCAL : me.id, s = p.stock;
      const ok = (msg) => { D.save(); json(200, Object.assign(purse(), { ok: true, msg, shop: detail(p, me, now) })); };
      if (op === 'withdraw') {
        if (!p.company) return bad('只有上市商号能主动退市');
        if (delistingBuyer(p) !== me.id) return bad('由控股股东申请退市，无人控股时由原掌柜申请');
        if (phase(p, now)) return bad('资产受限，暂时不能退市');
        const quote = buyoutQuote(p, me.id, now);
        if (Number(b.due) !== quote.due || Number(b.per) !== quote.per || (quote.land && b.settlement !== quote.settlement)) return bad('回购报价或抵扣地块已变化，请刷新后再确认');
        if (quote.short) return bad('金币与可抵扣地块的估值还差 ' + fmt(quote.short) + ' 金币');
        settleMarket(p, ' 退市前结清');
        const latest = buyoutQuote(p, me.id, now);
        if (latest.per !== quote.per || latest.settlement !== quote.settlement) {
          D.save(); return bad('结清营业款后回购报价或抵扣地块已变化，请刷新后再确认');
        }
        playerBuyout(p, me, latest, '主动退市', now);
        D.save();
        return json(200, { ok: true, msg: latest.land ? '已退市，已按估值抵扣 ' + latest.plots.length + ' 块地，其余资产归你' : '已退市，资产归你所有' });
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
      const ownerBefore = p.owner;
      const error = trade(p, o, n, id, now, fiscal);
      if (error) return bad(error);
      const took = p.owner === id && ownerBefore !== id;
      return ok((fiscal ? '财政已买入 ' : '已买入 ') + n + ' 股' + (took ? '，你已接管经营' : ''));
    });
  }
  return { tick, fiscalReview, route, dividends, expense, marketFor, shared, blockRestructure, compensateAsset, wholeSale, onReset, shares, total, assetValue, valuation, companies, assetsOf, RULE };
};
