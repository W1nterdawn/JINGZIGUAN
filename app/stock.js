'use strict';

const DAY = 86400000;
const FISCAL = '@fiscal';
const RULE = { ageDays: 2, revenue: 100, shares: 100, fiscalShares: 20, fiscalDaily: 5000, reserve: 20000 };

module.exports = function (D) {
  const db = D.getDb, W = D.world, G = D.G2, B = D.Biz;
  const user = (id) => db().users.find((u) => u.id === id);
  const name = (id) => id === FISCAL ? '镇财政' : (user(id) || {}).name || '已注销';
  const title = (p) => p.title || (B().useOf(p) || {}).name || '商铺';
  const shares = (p, id) => p.stock.holders[id] || 0;
  const shared = (p) => !!(p.stock && shares(p, p.owner) !== RULE.shares);
  const shops = () => B().allShops();
  const assetValue = (p) => Math.max(0, G().valueOf(p) - B().shelfValue(p));
  const phase = (p, now) => p.sealedUntil > now ? '查封' : G().openTakeover(p) ? '收购公示' : '';
  const minDate = (now, days) => D.dateKey(now - days * DAY);

  function eligible(p, now, estate) {
    const use = B().useOf(p);
    return use && use.sells && use.sells.length && p.builtAt > 0 && now - p.builtAt >= RULE.ageDays * DAY
      && !p.starter && !p.stock && user(p.owner) && !phase(p, now)
      && !(p.partners || []).length && !(p.offers || []).length
      && !estate.has(W.index(p.x, p.y))
      && [p.today, ...(p.hist || [])].some((d) => d && d.d >= minDate(now, 7) && d.rev - (d.ply || 0) >= RULE.revenue);
  }

  let scannedAt = 0;
  function tick(now) {
    if (scannedAt && now - scannedAt < 60000) return false;
    scannedAt = now;
    const estate = new Set((db().estate || []).map((x) => x.a));
    let changed = false;
    const day = D.dateKey(now);
    for (const p of shops()) {
      if (eligible(p, now, estate)) {
        p.stock = { id: D.uid('st_'), holders: { [p.owner]: RULE.shares }, orders: [], trades: [], dividends: [] };
        delete p.reclaimAt;
        changed = true;
      }
      if (shared(p) && p.stock.paidDay !== day && !phase(p, now)) {
        B().collect(user(p.owner), p, ' 上市铺结算');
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

  // 每百金币精确分完，零头按平滑加权轮转，拆成小笔收账也不会长期偏向某位股东。
  function split(p, amount, cursor, send) {
    const rows = Object.keys(p.stock.holders).sort().map((id) => {
      const weight = shares(p, id);
      return { id, weight, n: Math.floor(amount / RULE.shares) * weight, priority: 0 };
    });
    const rest = amount % RULE.shares;
    for (let i = 0; rest && i < cursor + rest; i++) {
      for (const row of rows) row.priority += row.weight;
      const chosen = rows.reduce((a, b) => b.priority > a.priority ? b : a);
      chosen.priority -= RULE.shares;
      if (i >= cursor) chosen.n++;
    }
    rows.forEach((row) => send(row.id, row.n));
    return (cursor + rest) % RULE.shares;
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
    D.townNote(name(to) + ' 接管了「' + title(p) + '」');
  }

  // 破产时按现有规则没收该人的股份。其他股东的股份和店铺保留。
  function onReset(u) {
    for (const p of shops()) {
      if (!p.stock || !shares(p, u.id)) continue;
      if (p.owner === u.id || !phase(p, Date.now())) B().collect(user(p.owner), p, ' 重开前结清');
      p.stock.orders = p.stock.orders.filter((o) => o.by !== u.id);
      const n = shares(p, u.id);
      delete p.stock.holders[u.id];
      p.stock.cursor = 0;
      const next = Object.keys(p.stock.holders).filter((id) => id !== FISCAL && user(id))
        .sort((a, b) => shares(p, b) - shares(p, a) || a.localeCompare(b))[0];
      if (!next) { delete p.stock; continue; }
      p.stock.holders[FISCAL] = shares(p, FISCAL) + n;
      if (p.owner === u.id) changeController(p, next);
    }
  }

  function fiscalRoom(now) {
    const gov = db().gov, spent = gov.stockDay && gov.stockDay.day === D.dateKey(now) ? gov.stockDay.spent : 0;
    return Math.max(0, Math.min(RULE.fiscalDaily - spent, (gov.treasury || 0) - RULE.reserve));
  }

  function summary(p, me, now) {
    const s = p.stock, last = s.trades[0];
    return {
      id: s.id, x: p.x, y: p.y, title: title(p), use: p.shopType, owner: name(p.owner),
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
      holders: Object.entries(s.holders).map(([id, n]) => ({ name: name(id), n, controls: id === p.owner })).sort((a, b) => b.n - a.n),
      orders: s.orders.slice().sort((a, b) => a.price - b.price || a.at - b.at)
        .map((o) => ({ id: o.id, n: o.n, price: o.price, seller: name(o.by), mine: o.by === me.id, fiscal: o.by === FISCAL })),
      trades: s.trades.slice(0, 20)
    });
  }

  function route(req, res, method, me) {
    const json = (code, data) => D.json(res, code, data);
    const bad = (error) => json(400, { error });
    const now = Date.now();
    const find = (id) => shops().find((p) => p.stock && p.stock.id === id);
    const purse = () => ({ cash: me.gold || 0, admin: !!me.isAdmin, fiscalRoom: me.isAdmin ? fiscalRoom(now) : 0, rule: RULE });
    if (method === 'GET') {
      if (tick(now)) D.save();
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      if (id) {
        const p = find(id);
        return p ? json(200, Object.assign(purse(), { shop: detail(p, me, now) })) : json(404, { error: '这家铺子已下市' });
      }
      const list = shops().filter((p) => p.stock).map((p) => summary(p, me, now));
      return json(200, Object.assign(purse(), { list }));
    }
    if (method !== 'POST') return json(405, { error: '操作不支持' });
    return D.withBody(req, res, (b) => {
      const p = find(String(b.id || ''));
      if (!p) return bad('这家铺子已下市');
      if (b.fiscal === true && !me.isAdmin) return json(403, { error: '只有管理员可操作财政账户' });
      const id = b.fiscal === true ? FISCAL : me.id, s = p.stock;
      const op = String(b.op || '');
      const ok = (msg) => { D.save(); json(200, Object.assign(purse(), { ok: true, msg, shop: detail(p, me, now) })); };
      if (op === 'cancel') {
        const order = s.orders.find((o) => o.by === id && o.id === b.order);
        if (!order) return bad('挂单已经结束');
        s.orders = s.orders.filter((o) => o !== order);
        return ok('已撤单');
      }
      const paused = phase(p, now);
      if (paused) return bad(paused + '期间暂停交易');
      if (G().detained(me, now)) return bad('拘留期间暂停股份交易');
      const n = Number(b.n);
      if (!Number.isInteger(n) || n < 1 || n > RULE.shares) return bad('股数须为 1 到 100 的整数');
      if (op === 'offer') {
        if (n > shares(p, id)) return bad('持股不足');
        const price = Number(b.price);
        if (!Number.isInteger(price) || price < 1 || price > 999999) return bad('单价须为 1 到 999999 的整数');
        s.orders = s.orders.filter((o) => o.by !== id);
        s.orders.push({ id: D.uid('so_'), by: id, n, price, at: now });
        return ok('已挂牌');
      }
      if (op !== 'buy') return bad('操作不支持');
      const o = s.orders.find((q) => q.id === b.order);
      if (!o || o.n < n || o.price !== Number(b.price) || shares(p, o.by) < n) return bad('挂单已更新，请刷新后再买');
      if (id === o.by || ((id === FISCAL && o.by === me.id) || (o.by === FISCAL && me.isAdmin))) return bad('财政和经办人不能互相交易');
      if (o.by !== FISCAL && !user(o.by)) return bad('卖家已注销');
      const cost = n * o.price, after = shares(p, id) + n;
      if (o.by === p.owner && shares(p, o.by) === n && after <= RULE.shares / 2) return bad('掌柜最后的股份须随控股权一起转让');
      if (id === FISCAL) {
        if (after > RULE.fiscalShares) return bad('财政持股最多 ' + RULE.fiscalShares + ' 股');
        if (o.price > Math.max(1, Math.ceil(assetValue(p) / RULE.shares))) return bad('财政买入价不得高于每股资产估值');
        if (cost > fiscalRoom(now)) return bad('超过今日可用的财政额度');
      } else if ((me.gold || 0) < cost) return bad('金币不足');

      B().collect(user(p.owner), p, ' 股份成交前结清');
      if (id === FISCAL) {
        const gov = db().gov, day = D.dateKey(now);
        if (!gov.stockDay || gov.stockDay.day !== day) gov.stockDay = { day, spent: 0 };
        gov.stockDay.spent += cost;
        G().ledger('stock', -cost, title(p) + ' · 财政买入 ' + n + ' 股');
      } else {
        me.gold -= cost;
        G().book(me, 'out', o.by === FISCAL ? 'stockGov' : 'stock', cost, title(p) + ' · 买入 ' + n + ' 股');
      }
      credit(p, o.by, cost, '卖出 ' + n + ' 股');
      s.holders[id] = after;
      s.holders[o.by] -= n;
      if (!s.holders[o.by]) delete s.holders[o.by];
      o.n -= n;
      if (!o.n) s.orders = s.orders.filter((q) => q !== o);
      s.trades.unshift({ at: now, price: o.price, n, fiscal: id === FISCAL || o.by === FISCAL });
      if (s.trades.length > 40) s.trades.length = 40;
      s.cursor = 0;
      if (id !== p.owner && id !== FISCAL && after > RULE.shares / 2) changeController(p, id);
      return ok('已买入 ' + n + ' 股');
    });
  }
  return { tick, route, dividends, shared, blockRestructure, wholeSale, onReset, shares, assetValue };
};
