'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function source(name) {
  return fs.readFileSync(path.join(__dirname, '../public', name), 'utf8');
}

function between(code, start, end) {
  const a = code.indexOf(start), b = code.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a);
  return code.slice(a, b);
}

test('地图静止时复用标签位置，镜头变化和地块更新后仍重新排位', () => {
  const code = source('town3d.js');
  let projections = 0, writes = 0;
  class Vector3 {
    copy(p) { Object.assign(this, p); return this; }
    project() { projections++; return this; }
  }
  const labels = Array.from({ length: 300 }, (_, i) => ({
    el: { className: 'home', style: new Proxy({}, { set(o, k, v) { writes++; o[k] = v; return true; } }), offsetWidth: 40, offsetHeight: 16 },
    p: { x: (i % 20) / 10 - 0.95, y: Math.floor(i / 20) / 8 - 0.9, z: 0 }, min: 0, on: false
  }));
  const S = { labels, homeLabels: [], cam: {}, dist: 18, vw: 390, vh: 844, hudTop: 0, hudBottom: 0, dirty: true };
  const c = { T: { Vector3 }, S };
  vm.runInNewContext(between(code, '  var _p = new T.Vector3();', '  /* ---------------- 选中框'), c);
  c.placeLabels();
  const snapshot = labels.map(l => JSON.stringify(l.el.style));
  const firstWrites = writes;
  for (let i = 0; i < 60; i++) c.placeLabels();
  assert.equal(projections, 300);
  assert.equal(writes, firstWrites);
  assert.deepEqual(labels.map(l => JSON.stringify(l.el.style)), snapshot);

  c.clamp = () => {};
  Object.assign(S, { target: { x: 0, y: 0, z: 0 }, pitch: 0.95, yaw: 0 });
  S.cam = { position: { set() {} }, lookAt() {} };
  vm.runInNewContext(between(code, '  function placeCam() {', '  function fitDist()'), c);
  c.placeCam(); c.placeLabels();
  assert.equal(projections, 600);

  // 真实 setWorld 在数据更新后设置 dirty；地块分片重建自己比对，这里替换掉，避免模拟 Three.js 建模。
  Object.assign(c, { rebuildPlots() {}, kick() {}, buildMarkers() {} });
  Object.assign(S, { renderer: {}, built: true, sig: 'same' });
  vm.runInNewContext('var updateWorld = ({' + between(code, '    setWorld: function (d, me) {', '    tick: function () {') + '}).setWorld;', c);
  c.updateWorld({ plots: [], cfg: { w: 100, h: 100 }, now: Date.now() }, 'owner');
  c.placeLabels();
  assert.equal(projections, 900);
});

function button(attrs) {
  const classes = new Set();
  return {
    style: {}, textContent: '', disabled: false,
    getAttribute: key => attrs[key],
    classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) },
    addEventListener(type, fn) { this[type] = fn; }
  };
}

function selectionFixture(capacity, growing = false) {
  const plots = Array.from({ length: 300 }, (_, x) => ({ x, y: 0, n: x === 0 ? 3 : 1, fert: x === 1, order: x === 0 ? 'radish' : null }));
  const rows = plots.map(p => button({ 'data-pk': p.x + ',0' }));
  const summary = button({}), all = button({}), fertCount = button({});
  const actions = (growing ? ['fert', 'staff', 'cancelPlan'] : ['me', 'staff', 'cancelPlan']).map(action => button({ 'data-pact': action }));
  const pane = {
    querySelectorAll: selector => ({ '[data-pk]': rows, '[data-pall]': [all], '[data-pact]': actions })[selector] || [],
    querySelector: selector => ({ '[data-farm-summary]': summary, '[data-pall]': all, '[data-fert-count]': fertCount })[selector]
  };
  const MP = { sel: {}, selTab: growing ? 'grow' : 'idle' }, messages = [];
  const c = { pane, MP, farmCap: capacity, grow: growing ? plots : [], idle: growing ? [] : plots,
    cells: list => list.reduce((n, p) => n + p.n, 0),
    selectedRows: list => list.filter(p => MP.sel[p.x + ',' + p.y]),
    UI: { toast: msg => messages.push(msg), rerender() { throw new Error('勾选不应重建面板'); } } };
  vm.runInNewContext(between(source('town2.js'), '    function updateFarmSelection()', "    pane.querySelectorAll('[data-pact]').forEach(function (b)"), c);
  return { rows, actions, summary, all, fertCount, MP, messages };
}

test('长田地列表局部更新勾选、全选和工人上限', () => {
  const f = selectionFixture(8);
  f.all.click();
  assert.equal(Object.keys(f.MP.sel).length, 8);
  assert.equal(f.summary.textContent, '选了 8 块 · 10 格');
  assert.equal(f.actions[0].disabled, false);
  assert.equal(f.actions[2].style.display, '');
  f.rows[8].click();
  assert.equal(Object.keys(f.MP.sel).length, 8);
  assert.match(f.messages[0], /一次最多 8/);
  f.all.click();
  assert.equal(Object.keys(f.MP.sel).length, 0);
  assert.equal(f.actions[0].disabled, true);
  assert.equal(f.actions[2].style.display, 'none');
});

test('局部勾选保留单块手动操作，施肥只统计未施肥的格数', () => {
  const single = selectionFixture(0);
  single.rows[0].click(); single.rows[1].click();
  assert.deepEqual(Object.keys(single.MP.sel), ['1,0']);
  assert.equal(single.rows[0].classList.contains('on'), false);
  assert.equal(single.rows[1].classList.contains('on'), true);
  const grow = selectionFixture(8, true);
  grow.rows[0].click(); grow.rows[1].click();
  assert.equal(grow.fertCount.textContent, ' · 3 袋');
  assert.equal(grow.actions[0].disabled, false);
  grow.rows[0].click();
  assert.equal(grow.fertCount.textContent, '');
  assert.equal(grow.actions[0].disabled, true);
});

test('批量收取只重画一次面板，仍更新金币地图，失败也解锁', async () => {
  let panes = 0, maps = 0, gold = 0;
  const MP = { collecting: false }, sheet = { scrollTop: 50 };
  const c = { MP, sheet, window: {}, townPane: 'mine', view: 'town',
    modal: { classList: { contains: () => true } },
    document: { activeElement: null }, $: () => ({}),
    renderGold: () => gold++, renderTownHead() {}, ensureMap: () => maps++,
    renderPane: () => panes++, startTownTick() {}, keep: () => panes++ };
  c.Town2 = c.window.Town2 = { collecting: () => MP.collecting, after() {} };
  vm.runInNewContext(between(source('index.html'), '  function renderTown(d) {', '  var townPane = null'), c);
  vm.runInNewContext(between(source('town2.js'), '    function collectOnce(b, run) {', "    pane.querySelectorAll('[data-itab]')"), c);
  let resolve;
  const b = {}, pending = c.collectOnce(b, () => new Promise(r => { resolve = r; }));
  assert.equal(c.collectOnce({}, () => { throw Error('不应重发'); }), undefined);
  c.renderTown({ gold: 1 });
  assert.equal(panes, 0); assert.equal(maps, 1); assert.equal(gold, 1);
  resolve(); await pending;
  assert.equal(panes, 1); assert.equal(MP.collecting, false);
  c.renderTown({ gold: 2 }); assert.equal(panes, 2);
  await assert.rejects(c.collectOnce({}, () => Promise.reject(Error('断网'))));
  assert.equal(MP.collecting, false); assert.equal(panes, 3);
});

test('所有货栈和农资店退出批量档位定价，普通商铺保留', () => {
  const c = {};
  vm.runInNewContext(between(source('town2.js'), '  function canPrice(p)', '  function num(id)'), c);
  for (const shop of ['depot', 'farmshop', 'workshop', 'home', 'coop']) assert.equal(c.canPrice({shop}), false);
  for (const shop of ['grocery', 'diner', 'cafe', 'flower', 'inn']) assert.equal(c.canPrice({shop}), true);
  assert.equal(c.canPrice({shop:'depot',canPrice:false,priceLv:3}), false);
});

test('拨款界面就地更新、内联二次确认不调 window.confirm，防重复提交并处理异常边界', async () => {
  function makeNode(attrs = {}) {
    const classes = new Set(), listeners = {};
    return {
      attrs, value: '', textContent: '', className: '', disabled: false, hidden: false,
      getAttribute: k => attrs[k],
      setAttribute: (k, v) => { attrs[k] = v; },
      classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) },
      addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
      trigger(ev) { (listeners[ev] || []).forEach(fn => fn()); },
      querySelector(sel) { return sel === '.gr-plus' ? this.plus : null; }
    };
  }
  const nodes = {
    grSelCnt: makeNode(), grAll: makeNode(), grClr: makeNode(),
    grN: makeNode(), grW: makeNode(), grSum: makeNode(),
    grSumN: makeNode(), grSumAmt: makeNode(), grSumTot: makeNode(), grSumAfter: makeNode(),
    grHint: makeNode(), grGo: makeNode(), grGoTxt: makeNode(),
    grConfirm: makeNode(), grCfText: makeNode(), grCfNo: makeNode(), grCfYes: makeNode()
  };
  nodes.grN.value = '100';
  const rows = [makeNode({ 'data-gu': 'u1' }), makeNode({ 'data-gu': 'u2' })];
  rows.forEach(r => { r.plus = makeNode(); });
  let draws = 0;
  const body = {
    set innerHTML(v) { draws++; this._html = v; },
    get innerHTML() { return this._html; },
    querySelectorAll: sel => sel === '[data-gu]' ? rows : []
  };
  const calls = [], toasts = [];
  let resolveApi;
  const c = {
    $: id => nodes[id] || null,
    bind: (id, fn) => { if (nodes[id]) nodes[id].addEventListener('click', fn); },
    hero: () => '', ic: () => '', esc: s => String(s || ''), gold: n => String(n), empty: () => '',
    confirm: () => { throw new Error('拨款不应调用原生 window.confirm'); },
    UI: {
      api(path, payload, method, opt) {
        calls.push({ path, payload, method, opt });
        return new Promise(r => { resolveApi = r; });
      },
      render() {},
      toast: m => toasts.push(m)
    }
  };
  vm.runInNewContext(between(source('town2.js'), '  var GR = ', '  /* ================= 集市：货物、地产 ================= */'), c);
  c.govGrant(body, { treasury: 500, admin: { users: [{ id: 'u1', name: '甲', gold: 0, bank: 0 }, { id: 'u2', name: '乙', gold: 10, bank: 0 }] } });
  assert.equal(draws, 1);
  assert.equal(nodes.grGo.disabled, false);
  assert.equal(nodes.grGo.classList.contains('soft'), true);
  nodes.grGo.trigger('click');
  assert.equal(toasts[0], '先选人');
  assert.equal(nodes.grConfirm.hidden, true);

  // 选人、改金额、填用途都不重建 DOM，按钮节点保持稳定
  rows[0].trigger('click');
  nodes.grN.value = '200'; nodes.grN.trigger('input');
  nodes.grW.value = '活动奖励'; nodes.grW.trigger('compositionend');
  assert.equal(draws, 1, '选人和输入不应整块重建拨款面板');
  assert.equal(nodes.grGo.classList.contains('soft'), false);
  assert.equal(rows[0].plus.textContent, '+200');
  assert.equal(rows[0].plus.hidden, false);

  // 第一下点「拨款」展开内联确认，第二下点「确认拨款」才发请求；连点只发一次
  nodes.grGo.trigger('click');
  assert.equal(nodes.grConfirm.hidden, false);
  assert.equal(nodes.grGo.hidden, true);
  assert.equal(calls.length, 0);
  nodes.grCfYes.trigger('click');
  assert.equal(nodes.grCfYes.disabled, true);
  nodes.grCfYes.trigger('click');
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), {
    path: '/api/g2/grant',
    payload: { tos: ['u1'], amount: 200, reason: '活动奖励' },
    method: 'POST',
    opt: { townOnly: true }
  });
  resolveApi({ ok: true, msg: '已拨款' });
  await new Promise(r => setImmediate(r));
  assert.equal(rows[0].classList.contains('on'), false);
  assert.equal(nodes.grConfirm.hidden, true);
  assert.equal(toasts[1], '已拨款');

  // 金库为负且未选人时不标红 .over
  c.govGrant(body, { treasury: -50, admin: { users: [{ id: 'u1', name: '甲', gold: 0, bank: 0 }] } });
  assert.equal(nodes.grSum.classList.contains('over'), false);
  assert.equal(nodes.grGo.classList.contains('soft'), true);
});

test('店铺大众点评改为默认初始点评 + 后台随机生成，禁止玩家手动刷评', async () => {
  const BizFactory = require('../biz');
  const owner = { id: 'u1', name: '冬黎', gold: 5000, bag: {} };
  const guest = { id: 'u2', name: '街坊甲', gold: 5000, bag: {} };
  const shop = { x: 2, y: 3, size: 1, owner: 'u1', kind: 'shop', shopType: 'diner', bld: 'store', title: '丹江饭馆', price2: 3, shelf: { radish: 10 }, pending: 0 };
  const home = { x: 4, y: 5, size: 1, owner: 'u1', kind: 'shop', shopType: 'home', bld: 'house', title: '我家' };
  const coop = { x: 6, y: 7, size: 1, owner: 'u1', kind: 'shop', shopType: 'coop', bld: 'coop', title: '鸡舍' };
  const db = { users: [owner, guest], world: { plots: [shop, home, coop] }, gov: { treasury: 10000, ledger: [] }, estate: [], takeovers: [], chambers: [], notices: [] };
  const W = {
    index: (x, y) => y * 10 + x,
    anchorAt: (_w, x, y) => (x === 2 && y === 3 ? shop : x === 4 && y === 5 ? home : x === 6 && y === 7 ? coop : null),
    plotsOf: () => [shop, home, coop],
    parcelPrice: () => 500
  };
  let saved = 0, seq = 0;
  const G2 = { TAX: { shop: 0.06, estate: 0.05 }, GOODS: {}, itemName: k => ({ radish: '白萝卜' }[k] || k), fertPrice: () => 20, openTakeover: () => null, book() {}, tax: () => 0 };
  const Econ = { cpi: () => 1, price: () => 20, ECON: { importDay: 1 }, estimate: () => ({ gross: 500, rivals: 0, share: 100, cost: 100, upkeep: 20, pool: 500, loc: 1, heat: 1, district: '古街' }) };
  const biz = BizFactory({
    getDb: () => db, world: W, CROPS: { radish: { sell: 20 } }, G2: () => G2, Econ: () => Econ,
    uid: p => p + (++seq), clean: s => String(s || '').trim(), townNote() {}, dateKey: () => '2026-11-27',
    save: () => { saved++; },
    json: (res, code, data) => { res.code = code; res.data = data; if (res.done) res.done(); },
    withBody: (req, res, fn) => fn(req.body || {}),
    worldPayload: () => ({}), statePayload: () => ({})
  });
  function callRoute(method, url, body, me) {
    return new Promise(resolve => {
      const res = { done: () => resolve({ status: res.code, data: res.data }) };
      biz.route({ url, headers: {}, body }, res, url.split('?')[0], method, me);
    });
  }

  // 住宅和养殖舍不能看大众点评
  assert.equal((await callRoute('GET', '/api/biz/reviews?x=4&y=5', null, guest)).status, 404);
  assert.equal((await callRoute('GET', '/api/biz/reviews?x=6&y=7', null, guest)).status, 404);

  // 首次 GET 即时补默认 2 条街坊点评（不调 AI、不写 reviewAt 挡后台）
  const r1 = await callRoute('GET', '/api/biz/reviews?x=2&y=3', null, guest);
  assert.equal(r1.status, 200);
  assert.equal(r1.data.reviews.length, 2);
  assert.equal(r1.data.reviews.every(r => r.ai === false), true);
  assert.notEqual(r1.data.reviews[0].npc, r1.data.reviews[1].npc);
  assert.equal(shop.reviewAt || 0, 0);
  assert.ok(saved >= 1);

  // 禁止玩家 POST 手动刷评
  const rPost = await callRoute('POST', '/api/biz/reviews', { x: 2, y: 3 }, guest);
  assert.equal(rPost.status, 404);

  // 后台定时任务随机挑商铺调 AI 生成新点评（过滤住宅/养殖舍）
  const t0 = 1700000000000;
  let aiCalls = 0;
  const tick1 = await biz.tickReviews(async (info) => {
    aiCalls++;
    assert.equal(info.shopName, '丹江饭馆');
    return { npc: '丹江挑剔鬼', stars: 2, tag: '太贵', text: '萝卜卖得比黄金贵，差评！不过味道还真有点上头。' };
  }, t0);
  assert.ok(tick1);
  assert.equal(aiCalls, 1);
  assert.equal(shop.reviews.length, 3);
  assert.equal(shop.reviews[0].npc, '丹江挑剔鬼');
  assert.equal(shop.reviews[0].ai, true);

  // 全镇 20 分钟间隔内不重复触发；过 20 分钟但同店 2 小时内也不重复
  assert.equal(await biz.tickReviews(async () => { aiCalls++; return null; }, t0 + 10 * 60000), null);
  assert.equal(await biz.tickReviews(async () => { aiCalls++; return null; }, t0 + 30 * 60000), null);
  assert.equal(aiCalls, 1);

  // 过 2 小时后后台再次触发，若 AI 失败自动降级本地搞笑点评
  const tick2 = await biz.tickReviews(async () => { throw new Error('ai down'); }, t0 + 2 * 3600000 + 1000);
  assert.ok(tick2);
  assert.equal(shop.reviews.length, 4);
  assert.equal(shop.reviews[0].ai, false);
  assert.ok(shop.reviews[0].text.length > 5);

  // view() 带出轻量评分摘要
  const v = biz.view({ x: 2, y: 3, owner: 'u1', kind: 'shop' }, shop, 'u2');
  assert.equal(v.review.n, 4);
  assert.ok(v.review.avg >= 1 && v.review.avg <= 5);

  // 前端不再包含手动刷评按钮或 POST 刷评逻辑
  const townbiz = source('townbiz.js');
  assert.equal(townbiz.includes('dpNew'), false);
  assert.equal(townbiz.includes("'/api/biz/reviews',"), false);

  // 民宿店主查看自家货架必须返回 shelf 明细（避免出现 60/60 却显示「货架是空的」），且不暴露给他人进店买
  const inn = { x: 8, y: 9, size: 4, owner: 'u1', kind: 'shop', shopType: 'inn', bld: 'yard', title: '丹江民宿', price2: 2, shelf: { radish: 60 }, pending: 0 };
  const vOwner = biz.view({ x: 8, y: 9, owner: 'u1', kind: 'shop' }, inn, 'u1');
  assert.equal(vOwner.shelfN, 60);
  assert.equal(vOwner.shelfCap, 60);
  assert.deepEqual(vOwner.shelf, { radish: 60 });
  assert.equal(vOwner.buy, undefined);
  const vGuest = biz.view({ x: 8, y: 9, owner: 'u1', kind: 'shop' }, inn, 'u2');
  assert.equal(vGuest.shelf, undefined);
  assert.equal(vGuest.buy, undefined);

  // 集市求购卡片里的 .t2-btn.ghost 不得继承全宽 .ghost 样式把文字挤竖排
  const indexHtml = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.match(indexHtml, /\.t2-btn\.ghost\{[^}]*width:auto[^}]*flex:0 0 auto/);
  assert.match(indexHtml, /\.mkt-card \.t2-btn,\.mkt-card \.t2-btn\.ghost\{[^}]*width:auto[^}]*flex:0 0 auto/);
});

test('竞价收购展示极简出价时间线，仅已守轮次显示守标记', () => {
  const domStub = () => ({ innerHTML: '', querySelectorAll: () => [], addEventListener() {} });
  const tk = {
    id: 't_1', x: 2, y: 3, at: Date.now() - 3600000, offer: 5000, initOffer: 3000, fee: 250, rate: 0.5, value: 3000,
    endsAt: Date.now() + 7200000, by: '丙老板', owner: '甲掌柜',
    defended: true, defendBy: '商会', defendName: '商会「丹江商会」', defendAmt: 2500, defendChamber: '丹江商会',
    freeze: 2500, comp: 150, nextMin: 5500, nextFreeze: 2750, mineBy: true, mineOwner: false, bids: 3,
    log: [
      { kind: 'defend', at: Date.now() - 300000, name: '甲掌柜', cname: '丹江商会', amount: 2500, offer: 5000 },
      { kind: 'self', at: Date.now() - 600000, name: '丙老板', mine: true, offer: 5000, prevOffer: 4000, addOffer: 1000, addFee: 50, fee: 250, broke: 0 },
      { kind: 'bid', at: Date.now() - 1200000, name: '丙老板', mine: true, offer: 4000, prevOffer: 3000, prevBy: '乙客商', fee: 200, broke: 1500 },
      { kind: 'defend', at: Date.now() - 2400000, name: '甲掌柜', amount: 1500, offer: 3000 },
      { kind: 'open', at: Date.now() - 3600000, name: '乙客商', offer: 3000, fee: 150 }
    ]
  };
  const tkOpen = {
    id: 't_2', x: 4, y: 5, at: Date.now() - 1800000, offer: 2000, fee: 100, rate: 0.5,
    endsAt: Date.now() + 7200000, by: '乙客商', owner: '甲掌柜',
    defended: false, freeze: 1000, nextMin: 2200, mineBy: false, mineOwner: false, bids: 1,
    log: [{ kind: 'open', at: Date.now() - 1800000, name: '乙客商', offer: 2000, fee: 100 }]
  };
  let bodyNode = domStub(), pageHtml = '', pageOpts = null;
  const ctx = {
    document: { getElementById: id => (id === 'tkdRaise' || id === 'tkdCancel' || id === 'tkdLoc' ? null : domStub()) },
    localStorage: { getItem: () => '{}', setItem() {} },
    TownUI: {
      esc: s => String(s || ''),
      gold: n => String(n),
      tag: k => '<i>' + k + '</i>',
      span: () => '2小时',
      place: () => '古街',
      data: () => ({ g2: { takeoverRule: { fee: 0.05, defend: 0.5, raise: 0.1, feeToOwner: 0.03 }, takeovers: [tk, tkOpen] }, cfg: {} }),
      cfg: () => ({}),
      me: () => 'u_c',
      state: () => ({ me: {} }),
      plotAt: () => ({ x: 2, y: 3, n: 2, kind: 'shop', shop: 'diner', title: '丹江饭馆', name: '饭馆', value: 3000 }),
      hero: () => 'hero',
      page(html, opts) { pageHtml = html; pageOpts = opts; },
      render() {}, pane() {}, rerender() {}, toast() {}, close() {}, focus() {}, act() {}, api() {}
    }
  };
  ctx.window = ctx;
  const code = source('town2.js');
  const exposed = code.replace('window.Town2 = {', 'window.__mktEstate = mktEstate; window.Town2 = {');
  vm.runInNewContext(exposed, ctx);

  // 1) 列表卡片：守了显示古风印章「守」，没守不显示标记
  ctx.__mktEstate(bodyNode, ctx.TownUI.data().g2);
  assert.ok(bodyNode.innerHTML.includes('tk-card'));
  assert.ok(bodyNode.innerHTML.includes('data-td="t_1"'));
  assert.equal((bodyNode.innerHTML.match(/<span class="tkd-seal sm">守<\/span>/g) || []).length, 1);
  assert.ok(bodyNode.innerHTML.includes('tk-bar'));

  // 2) 详情页：顶部契单三格 + 攻守色带 + 出价时间线（5000 和 3000 有「守」标记，4000 无标记，含加价涨幅）
  ctx.Town2.takeoverDetail('t_1');
  assert.equal(pageOpts.title, '竞价详情');
  assert.equal(pageOpts.chip, '');
  assert.ok(pageHtml.includes('tkd-seal'));
  assert.ok(pageHtml.includes('tkd-stats'));
  assert.ok(pageHtml.includes('tkd-meter'));
  assert.ok(pageHtml.includes('出价时间线'));
  assert.ok(pageHtml.includes('共 3 轮 · 2 人出价'));
  assert.equal((pageHtml.match(/class="tkd-ev(?:"| top| defended)/g) || []).length, 3);
  assert.equal((pageHtml.match(/class="tkd-def-tag">守<\/i>/g) || []).length, 2);
  assert.ok(pageHtml.includes('+1000'));
  assert.ok(pageHtml.includes('丹江商会') && pageHtml.includes('守 2500'));
  assert.ok(pageHtml.includes('甲掌柜') && pageHtml.includes('守 1500'));
  assert.ok(pageHtml.includes('tkd-sub-acts'));
  assert.ok(!pageHtml.includes('tkd-parties') && !pageHtml.includes('tkd-next'));

  // 3) 未守单：顶部、卡片和行内都不显示守标记
  ctx.Town2.takeoverDetail('t_2');
  assert.equal(pageOpts.chip, '');
  assert.ok(!pageHtml.includes('tkd-seal'));
  assert.ok(!pageHtml.includes('tkd-def-tag'));
  assert.ok(!pageHtml.includes('tkd-ev-def'));
});
