'use strict';

// 求购款按剩余数量冻结。交货与撤单都在同一个同步请求中完成。
module.exports = function (D) {
  const orders = () => D.getDb().marketWanted;
  const user = (id) => D.getDb().users.find((u) => u.id === id);
  const amount = (o) => o.qty * o.price;
  const change = (o, n) => {
    o.qty -= n;
    if (!o.qty) orders().splice(orders().indexOf(o), 1);
  };

  function post(buyer, body) {
    const token = String(body.token || '');
    if (!/^[a-f0-9]{32}$/.test(token)) return { error: '请重新打开发布表单' };
    if ((buyer.wantedTokens || []).includes(token)) return { msg: '求购已发布' };
    const crop = String(body.crop || ''), qty = Number(body.qty), price = Number(body.price);
    if (!D.tradable(crop)) return { error: '这种商品不能求购' };
    if (!Number.isInteger(qty) || qty < 1 || qty > 9999) return { error: '数量须为 1 到 9,999' };
    if (!Number.isInteger(price) || price < 1 || price > 99999) return { error: '单价须为 1 到 99,999' };
    if (orders().filter((o) => o.buyerId === buyer.id).length >= 6) return { error: '最多同时发布 6 张求购单' };
    const order = { id: D.uid('mb_'), buyerId: buyer.id, crop, qty, price, at: Date.now() };
    const cost = amount(order);
    if ((buyer.gold || 0) < cost) return { error: '可用金币不足，需预留 ' + cost };
    buyer.gold -= cost;
    D.book(buyer, 'out', 'freeze', cost, '集市求购 · ' + D.itemName(crop));
    orders().push(order);
    buyer.wantedTokens = (buyer.wantedTokens || []).concat(token).slice(-32);
    return { msg: '已发布求购' };
  }

  function fill(seller, id, body) {
    const order = orders().find((o) => o.id === id);
    if (!order) return { status: 404, error: '求购单已结束' };
    if (order.buyerId === seller.id) return { error: '不能向自己的求购单交货' };
    const buyer = user(order.buyerId), qty = Number(body.qty);
    if (!buyer) return { status: 404, error: '买家已离开' };
    if (!Number.isInteger(qty) || qty < 1 || qty > order.qty || Number(body.remaining) !== order.qty || Number(body.price) !== order.price) return { error: '求购单已更新，请重新确认数量和单价' };
    if (((seller.bag || {})[order.crop] || 0) < qty) return { error: '仓库货物不足' };
    seller.bag[order.crop] -= qty;
    if (!seller.bag[order.crop]) delete seller.bag[order.crop];
    buyer.bag ||= {};
    buyer.bag[order.crop] = (buyer.bag[order.crop] || 0) + qty;
    const cost = qty * order.price;
    D.book(buyer, 'in', 'unfreeze', cost, '求购成交划款');
    D.book(buyer, 'out', 'market', cost, '集市求购 · ' + D.itemName(order.crop));
    D.paySeller(seller, buyer, order.crop, qty, cost);
    change(order, qty);
    return { msg: '已交货 ' + qty + ' · ' + D.itemName(order.crop) };
  }

  function cancel(buyer, id) {
    const order = orders().find((o) => o.id === id);
    if (!order) return { status: 404, error: '求购单已结束' };
    if (order.buyerId !== buyer.id) return { status: 403, error: '只能撤自己的单' };
    const refund = amount(order);
    buyer.gold = (buyer.gold || 0) + refund;
    D.book(buyer, 'in', 'unfreeze', refund, '撤销求购 · ' + D.itemName(order.crop));
    change(order, order.qty);
    return { msg: '已撤单，退回 ' + refund + ' 金币' };
  }

  return {
    post, fill, cancel,
    payload(viewer) {
      return orders().map((o) => ({ id: o.id, crop: o.crop, name: D.itemName(o.crop), qty: o.qty, price: o.price,
        buyer: user(o.buyerId)?.name || '', at: o.at, mine: o.buyerId === viewer.id }));
    },
    locked(id) {
      return orders().reduce((n, o) => n + (o.buyerId === id ? amount(o) : 0), 0);
    },
    remove(id) {
      const d = D.getDb();
      d.marketWanted = orders().filter((o) => o.buyerId !== id);
    }
  };
};
