'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function fixture() {
  const buyer = { id: 'buyer', name: '甲', gold: 1000 };
  const seller = { id: 'seller', name: '乙', gold: 0, bag: { radish: 10 } };
  const db = { users: [buyer, seller], marketWanted: [] };
  let next = 0, tax = 0;
  const m = require('../wanted')({
    getDb: () => db, uid: (prefix) => prefix + ++next, tradable: (k) => k === 'radish', itemName: (k) => k,
    book: () => {},
    paySeller(u, _buyer, _crop, _qty, price) { const fee = Math.floor(price * .03); tax += fee; u.gold += price - fee; }
  });
  return { m, db, buyer, seller, tax: () => tax };
}
const req = { token: 'a'.repeat(32), crop: 'radish', qty: 7, price: 50 };

test('求购预留金币，重试不重复扣款，部分交货后撤单退剩余', () => {
  const { m, db, buyer, seller, tax } = fixture();
  assert.ok(m.post(buyer, req).msg);
  assert.ok(m.post(buyer, req).msg);
  assert.equal(buyer.gold, 650);
  assert.equal(db.marketWanted.length, 1);
  assert.equal(m.locked(buyer.id), 350);
  const id = db.marketWanted[0].id;
  const quote = { qty: 2, price: 50, remaining: 7 };
  assert.ok(m.fill(buyer, id, quote).error);
  assert.equal(m.cancel(seller, id).status, 403);
  assert.ok(m.fill(seller, id, quote).msg);
  assert.ok(m.fill(seller, id, quote).error);
  assert.equal(seller.bag.radish, 8);
  assert.equal(buyer.bag.radish, 2);
  assert.equal(seller.gold, 97);
  assert.equal(tax(), 3);
  assert.equal(m.payload(buyer)[0].qty, 5);
  assert.ok(m.cancel(buyer, id).msg);
  assert.equal(m.cancel(buyer, id).status, 404);
  assert.ok(m.post(buyer, req).msg, '即使旧订单已完成，重复请求仍不会新建');
  assert.equal(m.locked(buyer.id), 0);
  assert.equal(buyer.gold, 900);
});

test('求购校验非法商品、余额、报价和库存，全部交货即归档', () => {
  const { m, db, buyer, seller } = fixture();
  assert.ok(m.post(buyer, { ...req, crop: 'tobacco' }).error);
  assert.ok(m.post(buyer, { ...req, qty: 7.5 }).error);
  assert.ok(m.post(buyer, { ...req, qty: 21 }).error);
  assert.ok(m.post(buyer, req).msg);
  const id = db.marketWanted[0].id;
  assert.ok(m.fill(seller, id, { qty: 8, price: 50, remaining: 7 }).error);
  assert.ok(m.fill(seller, id, { qty: 7, price: 49, remaining: 7 }).error);
  seller.bag.radish = 6;
  assert.ok(m.fill(seller, id, { qty: 7, price: 50, remaining: 7 }).error);
  seller.bag.radish = 7;
  assert.ok(m.fill(seller, id, { qty: 7, price: 50, remaining: 7 }).msg);
  assert.equal(db.marketWanted.length, 0);
  assert.equal(buyer.bag.radish, 7);
  assert.equal(seller.bag.radish, undefined);
});
