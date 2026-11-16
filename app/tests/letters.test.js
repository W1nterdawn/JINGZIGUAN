'use strict';
// 街坊来信：每天来信、交货给钱攒人情、故事线一天一步、过期作废断线、最后一封收礼
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);
const PRICE = { radish: 12, tomato: 60, corn: 30, egg: 36, pork: 160, fish: 90, pickle: 72, lafish: 330, chrys: 110, berry: 200 };

function fixture() {
  const me = { id: 'u1', name: '甲', gold: 1000, bag: {}, hunger: 20 };
  const db = { users: [me], gov: { treasury: 100000 } };
  const tickets = {}, news = [];
  const D = { getDb: () => db, save: () => {}, json: (res, s, d) => Object.assign(res, { status: s, data: d }), withBody: (req, res, fn) => fn(req.body),
    dateKey, price: (k) => PRICE[k] || 50, itemName: (k) => k, bu: () => '筐',
    ledger: (k, n) => { db.gov.treasury += n; }, book: () => {}, treasury: () => db.gov.treasury,
    addTickets: (u, n) => { tickets[u.id] = (tickets[u.id] || 0) + n; }, townNote: (t) => news.push(t), worldPayload: () => ({}) };
  const L = require('../letters.js')(D);
  const get = () => { const res = {}; L.route({}, res, '/api/lm/letters', 'GET', me); return res.data; };
  const post = (id) => { const res = {}; L.route({ body: { id } }, res, '/api/lm/letters', 'POST', me); return res; };
  return { me, db, L, get, post, tickets, news };
}

test('每天来信：一封故事线 + 两封日常；同一天刷新不换信', () => {
  const f = fixture(), realNow = Date.now;
  try {
    Date.now = () => Date.parse('2026-11-15T09:00:00+08:00');
    const a = f.get(), b = f.get();
    assert.equal(a.list.length, 3);
    assert.equal(a.list.filter((l) => l.chain).length, 1);
    assert.deepEqual(a.list.map((l) => l.id), b.list.map((l) => l.id));
  } finally { Date.now = realNow; }
});

test('交信：扣货、按行情 1.8 倍从金库给钱、人情 +1；货不够不让交', () => {
  const f = fixture(), realNow = Date.now;
  try {
    Date.now = () => Date.parse('2026-11-15T09:00:00+08:00');
    const l = f.get().list.find((x) => !x.chain);
    const k = l.want[0].k, n = l.want[0].n;
    assert.equal(f.post(l.id).status, 400, '仓库是空的');
    f.me.bag[k] = n + 1;
    const t0 = f.db.gov.treasury, g0 = f.me.gold, res = f.post(l.id);
    assert.equal(res.status, 200);
    const pay = Math.round(PRICE[k] * n * 1.8);
    assert.equal(f.me.gold - g0, pay); assert.equal(t0 - f.db.gov.treasury, pay);
    assert.equal(f.me.bag[k], 1);
    assert.equal(f.me.post.rq[l.npc], 1);
    assert.equal(f.post(l.id).status, 400, '不能交两次');
  } finally { Date.now = realNow; }
});

test('故事线：交了第一封，第二天来下一封；最后一封收礼（吃饱、福签券）', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let day = 15;
    const at = () => Date.parse('2026-11-' + day + 'T09:00:00+08:00');
    Date.now = at;
    f.me.post = { d: '', seq: 0, list: [], chain: { id: 'wed', step: 0, wait: 0 }, done: {}, rq: {} };
    const fill = (l) => (l.want || []).forEach((w) => { f.me.bag[w.k] = (f.me.bag[w.k] || 0) + w.n; });
    let l = f.get().list.find((x) => x.chain);
    assert.equal(l.step, 0); fill(l); assert.equal(f.post(l.id).status, 200);
    assert.equal(f.get().list.filter((x) => x.chain && x.state === 'open').length, 0, '下一封明天才来');
    day = 16; l = f.get().list.find((x) => x.chain && x.state === 'open');
    assert.equal(l.step, 1); fill(l); assert.equal(f.post(l.id).status, 200);
    day = 17; l = f.get().list.find((x) => x.chain && x.state === 'open');
    assert.equal(l.step, 2); assert.equal(l.want, null);
    const res = f.post(l.id);
    assert.equal(res.status, 200); assert.match(res.data.msg, /喜酒/);
    assert.equal(f.me.hunger, 100); assert.equal(f.tickets.u1, 2);
    assert.equal(f.me.post.done.wed, 'ok'); assert.equal(f.me.post.chain, null);
    assert.equal(f.me.post.rq['孙大娘'], 1 + 1 + 2);
  } finally { Date.now = realNow; }
});

test('过期：没按时送到就作废，故事线断了，第二天换一条', () => {
  const f = fixture(), realNow = Date.now;
  try {
    let day = 15;
    Date.now = () => Date.parse('2026-11-' + day + 'T09:00:00+08:00');
    f.me.post = { d: '', seq: 0, list: [], chain: { id: 'boat', step: 0, wait: 0 }, done: {}, rq: {} };
    const l = f.get().list.find((x) => x.chain);
    day = 20;
    const v = f.get(), old = v.list.find((x) => x.id === l.id);
    assert.equal(old.state, 'late'); assert.match(old.note, /找别人帮了忙/);
    assert.equal(f.me.post.done.boat, 'miss');
    assert.equal(f.post(l.id).status, 400);
    const now = v.list.find((x) => x.chain && x.state === 'open');
    assert.ok(now && now.title !== '刘船工修船', '换了一条新故事线');
  } finally { Date.now = realNow; }
});

test('开着的信最多 5 封；同一种货的日常信不重复', () => {
  const f = fixture(), realNow = Date.now;
  try {
    for (let day = 10; day <= 13; day++) { Date.now = () => Date.parse('2026-11-' + day + 'T09:00:00+08:00'); f.get(); }
    const open = f.me.post.list.filter((l) => l.state === 'open');
    assert.ok(open.length <= 5, '开着 ' + open.length);
    const ks = open.filter((l) => !l.chain).map((l) => Object.keys(l.want)[0]);
    assert.equal(new Set(ks).size, ks.length);
  } finally { Date.now = realNow; }
});
