'use strict';

const DAY = 86400000;
const HOUR = 3600000;
const FISCAL = '@fiscal';
const RULE = { minValue: 100000, listingFee: 500000, issues: [100, 500, 1000], shares: 100, fiscalShares: 20, fiscalDaily: 5000, reserve: 20000 };

module.exports = function (D) {
  const db = D.getDb, W = D.world, G = D.G2, B = D.Biz;
  const user = (id) => db().users.find((u) => u.id === id);
  const name = (id) => id === FISCAL ? '镇财政' : (user(id) || {}).name || '已注销';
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
  const assetsOf = (company) => W.plotsOf(db().world, company.owner).filter((p) => p.stockCompany === company.stock.id);
  const propertyValue = (p) => Math.max(0, W.parcelPrice(db().world, W.index(p.x, p.y)) + B().buildValue({ ...p, shelf: {} }));
  const assetValue = (p) => p.company ? assetsOf(p).reduce((n, asset) => n + propertyValue(asset), 0) : propertyValue(p);
  const plotPhase = (p, now) => p.sealedUntil > now ? '查封' : G().openTakeover(p) ? '收购公示' : '';
  function phase(p, now) {
    if (!p.company) return plotPhase(p, now);
    const assets = assetsOf(p);
    if (!assets.length) return '待清算';
    return assets.some((asset) => plotPhase(asset, now)) ? '资产受限' : '';
  }
  const minDate = (now, days) => D.dateKey(now - days * DAY);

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
  function listingView(me, now) {
    const draft = listing(me, now);
    return {
      estimate: draft.estimate, listed: draft.listed, qualified: draft.qualified, draft: draft.key,
      assets: draft.assets.map(({ plot, value }) => ({ title: plot.kind === 'shop' ? title(plot) : (plot.title || '土地'), x: plot.x, y: plot.y, value }))
    };
  }
  function settleMarket(p, note) {
    const owner = user(p.owner);
    const assets = p.company ? assetsOf(p) : [p];
    for (const asset of assets) if (asset.kind === 'shop') B().collect(owner, asset, note);
  }

  let scannedAt = 0;
  function tick(now) {
    if (scannedAt && now - scannedAt < 60000) return false;
    scannedAt = now;
    let changed = false;
    for (const p of shops()) {
      if (!isUnusedListing(p)) continue;
      delete p.stock;
      changed = true;
    }
    const day = D.dateKey(now);
    for (const p of markets()) {
      if (shared(p) && p.stock.paidDay !== day && !phase(p, now)) {
        settleMarket(p, ' 上市资产结算');
        p.stock.paidDay = day;
        changed = true;
      }
    }
    return changed;
  }

  function credit(p, id, amount, why, dividend) {
    if (amount <= 0) return;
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

  function dividends(p, amount) {
    const day = D.dateKey(Date.now()), history = p.stock.dividends;
    if (!history[0] || history[0].day !== day) history.unshift({ day, amount: 0 });
    history[0].amount += amount;
    history.length = Math.min(history.length, 14);
    let ownerNet = 0;
    p.stock.cursor = split(p, amount, p.stock.cursor || 0, (id, n) => {
      if (id === p.owner) ownerNet = n;
      else credit(p, id, n, '经营分红', true);
    });
    return ownerNet;
  }

  function blockRestructure(p) {
    if (p.stockCompany) return '这块资产已纳入上市商号，请在商号股页面处理';
    return shared(p) ? '还有其他股东，持有全部 100 股后才能整铺出售、改造或拆除' : '';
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
    D.townNote(name(to) + ' 接管了「' + title(company) + '」');
  }

  function closeCompany(company) {
    for (const p of assetsOf(company)) delete p.stockCompany;
    db().stockCompanies = companies().filter((c) => c !== company);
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
      const next = Object.keys(p.stock.holders).filter((id) => id !== FISCAL && user(id))
        .sort((a, b) => shares(p, b) - shares(p, a) || a.localeCompare(b))[0];
      if (!next) {
        if (p.company) closeCompany(p);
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

  function canTransfer(p, seller, n, buyer) {
    if (seller !== p.owner || shares(p, seller) !== n) return true;
    if (buyer === FISCAL) return false;
    const after = shares(p, buyer) + n;
    return p.company ? after === total(p) : after > total(p) / 2;
  }

  function trade(p, o, n, buyer, now, manualFiscal = false) {
    const s = p.stock, fiscal = buyer === FISCAL, me = fiscal ? null : user(buyer);
    const after = shares(p, buyer) + n, cost = n * o.price;
    const cash = () => {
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
    } else {
      me.gold -= cost;
      G().book(me, 'out', o.by === FISCAL ? 'stockGov' : 'stock', cost, title(p) + ' · 买入 ' + n + ' 股');
    }
    credit(p, o.by, cost, '卖出 ' + n + ' 股');
    s.holders[buyer] = after;
    s.holders[o.by] -= n;
    if (!s.holders[o.by]) delete s.holders[o.by];
    o.n -= n;
    if (!o.n) s.orders = s.orders.filter((q) => q !== o);
    s.trades.unshift({ at: now, price: o.price, n, fiscal: fiscal || o.by === FISCAL });
    if (s.trades.length > 40) s.trades.length = 40;
    s.cursor = 0;
    if (buyer !== p.owner && !fiscal) {
      if (p.company && after === total(p)) changeCompanyController(p, buyer);
      else if (!p.company && after > total(p) / 2) changeController(p, buyer);
    }
    D.save();
    return '';
  }

  const referencePrice = (p) => Math.max(1, Math.ceil(assetValue(p) / total(p)));

  function fiscalQuantity(p, o, now, ref) {
    if (o.by === FISCAL || !user(o.by) || o.price < 1 || o.price > ref) return 0;
    const held = shares(p, FISCAL), cap = Math.floor(total(p) * RULE.fiscalShares / RULE.shares);
    const n = Math.min(o.n, shares(p, o.by), cap - held, Math.floor(fiscalRoom(now) / o.price));
    if (n <= 0) return 0;
    // 财政无法接管经营，不能买走掌柜必须随经营权一起转让的最后一股。
    return canTransfer(p, o.by, n, FISCAL) ? n : n - 1;
  }

  function fiscalReview(now = Date.now()) {
    const hour = Math.floor(now / HOUR), gov = db().gov;
    if (gov.stockReviewHour === hour) return null;
    const buys = [], sells = [];
    for (const p of markets()) {
      if (phase(p, now) || p.stock.orders.some((o) => o.by === FISCAL)) continue;
      const ref = referencePrice(p), held = shares(p, FISCAL);
      const info = { ref, held, last: p.stock.trades[0]?.price || 0, previous: p.stock.trades[1]?.price || 0,
        dividends: p.stock.dividends.filter((d) => d.day >= minDate(now, 6)).reduce((n, d) => n + d.amount, 0) / total(p) };
      const best = p.stock.orders.filter((o) => fiscalQuantity(p, o, now, ref) > 0)
        .sort((a, b) => a.price - b.price || a.at - b.at)[0];
      if (best) buys.push({ id: p.stock.id, order: best.id, quote: { ...info, op: 'buy', price: best.price, n: fiscalQuantity(p, best, now, ref) } });
      if (held) sells.push({ id: p.stock.id, quote: { ...info, op: 'sell', price: Math.min(999999, ref), n: held } });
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
        const ref = referencePrice(p);
        if (quote.op === 'buy') {
          const o = p.stock.orders.find((q) => q.id === order);
          if (!o || o.price !== quote.price || fiscalQuantity(p, o, at, ref) < quote.n) return false;
          return !trade(p, o, quote.n, FISCAL, at);
        }
        if (shares(p, FISCAL) < quote.n || Math.min(999999, ref) !== quote.price) return false;
        p.stock.orders.push({ id: D.uid('so_'), by: FISCAL, price: quote.price, n: quote.n, at });
        D.save();
        return true;
      }
    };
  }

  function summary(p, me, now) {
    const s = p.stock, last = s.trades[0];
    return {
      id: s.id, x: p.x, y: p.y, title: title(p), use: p.shopType, owner: name(p.owner),
      company: !!p.company, total: total(p),
      phase: phase(p, now), held: shares(p, me.id), fiscal: shares(p, FISCAL), mine: p.owner === me.id,
      price: last ? last.price : 0, previous: s.trades[1] ? s.trades[1].price : 0,
      at: last ? last.at : 0, offers: s.orders.length,
      week: s.dividends.filter((row) => row.day >= minDate(now, 6)).reduce((n, row) => n + row.amount, 0)
    };
  }
  function detail(p, me, now) {
    const s = p.stock;
    return Object.assign(summary(p, me, now), {
      estimate: assetValue(p),
      assets: p.company ? assetsOf(p).map((asset) => ({ x: asset.x, y: asset.y, title: asset.kind === 'shop' ? title(asset) : (asset.title || '土地') })) : undefined,
      holders: Object.entries(s.holders).map(([id, n]) => ({ name: name(id), n, controls: id === p.owner })).sort((a, b) => b.n - a.n),
      orders: s.orders.slice().sort((a, b) => a.price - b.price || a.at - b.at)
        .map((o) => ({ id: o.id, n: o.n, price: o.price, seller: name(o.by), mine: o.by === me.id, fiscal: o.by === FISCAL,
          fiscalSeller: o.by === FISCAL && o.placedBy === me.id })),
      trades: s.trades.slice(0, 20)
    });
  }

  function route(req, res, method, me) {
    const json = (code, data) => D.json(res, code, data);
    const bad = (error) => json(400, { error });
    const now = Date.now();
    const purse = () => ({ cash: me.gold || 0, rule: RULE,
      ...(me.isAdmin ? { fiscalCash: Math.max(0, db().gov.treasury || 0) } : {}) });
    if (method === 'GET') {
      if (tick(now)) D.save();
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      if (id) {
        const p = find(id);
        return p ? json(200, Object.assign(purse(), { shop: detail(p, me, now) })) : json(404, { error: '这家铺子已下市' });
      }
      const list = markets().map((p) => summary(p, me, now));
      return json(200, Object.assign(purse(), { list, listing: listingView(me, now) }));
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
        if (!draft.qualified) return bad('可上市资产估值不足 ' + RULE.minValue.toLocaleString('en-US') + ' 金币');
        if (b.draft !== draft.key) return bad('资产清单已变化，请重新查看');
        if ((me.gold || 0) < RULE.listingFee) return bad('可用金币不足 500,000，无法缴纳上市费');
        const units = Number(b.total), price = Number(b.price);
        if (!RULE.issues.includes(units)) return bad('请选择发行股数');
        if (!Number.isInteger(price) || price < 1 || price > 999999) return bad('单价须为 1 到 999999 的整数');
        const id = D.uid('co_'), company = {
          company: true, title: (me.name || '新镇民') + '商号', owner: me.id,
          stock: { id, total: units, holders: { [me.id]: units }, trades: [], dividends: [],
            orders: [{ id: D.uid('so_'), by: me.id, n: Math.floor(units * 0.6), price, at: now }] }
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
        D.save();
        return json(200, Object.assign(purse(), { ok: true, msg: '商号已上市，首批卖单已挂出', shop: detail(company, me, now) }));
      }
      const p = find(String(b.id || ''));
      if (!p) return bad('这家铺子已下市');
      const id = fiscal ? FISCAL : me.id, s = p.stock;
      const ok = (msg) => { D.save(); json(200, Object.assign(purse(), { ok: true, msg, shop: detail(p, me, now) })); };
      if (op === 'withdraw') {
        if (!p.company || p.owner !== me.id || shares(p, me.id) !== total(p)) return bad('收齐全部股份后才能退出上市');
        settleMarket(p, ' 下市前结清');
        closeCompany(p);
        D.save();
        return json(200, { ok: true, msg: '已下市，资产归还商号掌柜' });
      }
      if (op === 'cancel') {
        const order = s.orders.find((o) => o.by === id && o.id === b.order);
        if (!order) return bad('挂单已经结束');
        s.orders = s.orders.filter((o) => o !== order);
        return ok(fiscal ? '财政卖单已撤销' : '已撤单');
      }
      const paused = phase(p, now);
      if (paused) return bad(paused + '期间暂停交易');
      if (G().detained(me, now)) return bad('拘留期间暂停股份交易');
      const n = Number(b.n), units = total(p);
      if (!Number.isInteger(n) || n < 1 || n > units) return bad('股数须为 1 到 ' + units + ' 的整数');
      if (op === 'offer') {
        if (n > shares(p, id)) return bad('持股不足');
        const price = Number(b.price);
        if (!Number.isInteger(price) || price < 1 || price > 999999) return bad('单价须为 1 到 999999 的整数');
        s.orders = s.orders.filter((o) => o.by !== id);
        const order = { id: D.uid('so_'), by: id, n, price, at: now };
        if (fiscal) order.placedBy = me.id;
        s.orders.push(order);
        return ok(fiscal ? '财政卖单已挂牌' : '已挂牌');
      }
      if (op !== 'buy') return bad('操作不支持');
      const o = s.orders.find((q) => q.id === b.order);
      if (!o || o.n < n || o.price !== Number(b.price) || shares(p, o.by) < n) return bad('挂单已更新，请刷新后再买');
      if (fiscal && (o.by === FISCAL || o.by === me.id)) return bad('财政不能买入自己的卖单或经办人的卖单');
      if (id === o.by) return bad('不能买入自己挂出的股份');
      if (o.by === FISCAL && o.placedBy === me.id) return bad('不能用个人账户买入自己挂出的财政卖单');
      if (o.by !== FISCAL && !user(o.by)) return bad('卖家已注销');
      if (!canTransfer(p, o.by, n, id)) {
        if (fiscal) return bad('掌柜须保留至少一股经营股份');
        return bad(p.company ? '掌柜最后一股须随整个商号一起转让' : '掌柜最后的股份须随控股权一起转让');
      }
      const error = trade(p, o, n, id, now, fiscal);
      return error ? bad(error) : json(200, Object.assign(purse(), { ok: true, msg: '已买入 ' + n + ' 股', shop: detail(p, me, now) }));
    });
  }
  return { tick, fiscalReview, route, dividends, marketFor, shared, blockRestructure, wholeSale, onReset, shares, total, assetValue, companies, assetsOf };
};
