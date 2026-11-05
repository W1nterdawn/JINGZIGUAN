/* 荆紫关 2.0 界面：公告/指南、镇务（财政、钱庄、商会、执法）、集市（货物、地产、招工）、
 * 地块卡片上的 2.0 操作（施肥、铲除、挂牌、退地、进货、改造、加工、收购、举报、帮工）。
 * 依赖 index.html 暴露的 window.TownUI。文案尽量短。
 */
(function () {
  'use strict';
  var UI = window.TownUI;
  if (!UI) return;
  var esc = UI.esc, gold = UI.gold;
  function g2() { var d = UI.data(); return (d && d.g2) || {}; }
  function cfg() { var d = UI.data(); return (d && d.cfg) || {}; }
  function me() { return UI.me(); }
  function isAdmin() { var s = UI.state(); return !!(s && s.me && s.me.isAdmin); }
  function $(id) { return document.getElementById(id); }
  function left(ts) { var ms = ts - Date.now(); return ms <= 0 ? '马上' : UI.span(ms); }
  function hm(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function act(path, body, method) {
    if (method) return UI.api(path, body, method).then(function (r) { if (r.town) UI.render(r.town); if (r.msg) UI.toast(r.msg); return r; }).catch(function (e) { UI.toast(e.message); });
    return UI.act(path, body);
  }
  function num(id) { return Math.floor(Number(($(id) || {}).value) || 0); }
  function val(id) { return String(($(id) || {}).value || '').trim(); }
  function shopName(k) { return ((cfg().shops || {})[k] || {}).name || k; }
  function itemName(k) { var c = cfg(); return ((c.crops || {})[k] || (c.goods || {})[k] || (c.items || {})[k] || {}).name || k; }
  /* ---------- 组件：图标、标题卡、折叠块、标签页 ---------- */
  function ic(k, size) { return UI.tag(k, size || 'sm'); }
  function hero(icon, title, sub, right) {
    return '<div class="t2-hero">' + ic(icon, 'lg') + '<div class="t2-hero-t"><b>' + title + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>' + (right ? '<div class="t2-hero-r">' + right + '</div>' : '') + '</div>';
  }
  // 折叠块：开合状态记在本机，下次打开还是那样
  var FOLD = {};
  try { FOLD = JSON.parse(localStorage.getItem('jzg-fold') || '{}') || {}; } catch (e) {}
  function fold(key, icon, title, hint, inner, defOpen) {
    var open = FOLD[key] != null ? FOLD[key] : defOpen !== false;
    return '<details class="t2-fold" data-fold="' + key + '"' + (open ? ' open' : '') + '><summary>' + (icon ? ic(icon) : '') + '<b>' + title + '</b>'
      + (hint !== '' && hint != null ? '<em>' + hint + '</em>' : '<em></em>') + '<i class="t2-chev"></i></summary><div class="t2-fold-body">' + inner + '</div></details>';
  }
  function bindFolds(root) {
    root.querySelectorAll('details[data-fold]').forEach(function (d) {
      d.addEventListener('toggle', function () {
        FOLD[d.getAttribute('data-fold')] = d.open;
        try { localStorage.setItem('jzg-fold', JSON.stringify(FOLD)); } catch (e) {}
      });
    });
  }
  function empty(t, sub) { return '<div class="pane-empty"><b>' + t + '</b>' + (sub || '') + '</div>'; }
  function tabs(id, list, cur) {
    return '<div class="t2-tabs" id="' + id + '">' + list.map(function (t) { return '<button data-tab="' + t[0] + '"' + (t[0] === cur ? ' class="on"' : '') + '>' + (t[2] ? ic(t[2]) : '') + '<span>' + t[1] + '</span></button>'; }).join('') + '</div>';
  }
  function bindTabs(pane, id, fn) {
    var bar = $(id);
    if (!bar) return;
    bar.querySelectorAll('[data-tab]').forEach(function (b) { b.addEventListener('click', function () { fn(b.getAttribute('data-tab')); }); });
  }
  var cur = { guide: 'notice', gov: 'money', market: 'goods' };
  try { var sv = JSON.parse(localStorage.getItem('jzg-t2tabs') || '{}'); Object.keys(sv).forEach(function (k) { cur[k] = sv[k]; }); } catch (e) {}
  function setTab(pane, t) { cur[pane] = t; try { localStorage.setItem('jzg-t2tabs', JSON.stringify(cur)); } catch (e) {} UI.rerender(pane); }

  /* ================= 地块卡片 ================= */
  var RES = { home: 1, yard: 1 };
  function tile(o, acts, info) {
    if (!o.p && o.lm) {
      if (o.lm.id === 'gov') { acts.push(['镇务', 'gov', false, false, 'go']); return { sub: '财政 · 钱庄 · 商会' }; }
      return null;
    }
    var p = o.p;
    if (!p || !p.owner || !UI.state()) return null;
    var mine = p.owner === me(), G = g2(), out = {};
    if (mine) {
      if (p.takeover) {
        out.sub = '被收购 · 出价 ' + gold(p.takeover.offer) + ' · 剩 ' + left(p.takeover.endsAt);
        acts.unshift(['应对', 'tk-respond', false, false, 'go']);
      } else if (p.forSale) out.sub = info.sub + ' · 挂牌 ' + gold(p.forSale);
      acts.push(['更多', 'more', false, true]);
      return out;
    }
    // 别人的地
    if (p.suspicious) acts.push(['举报', 'report']);
    if (p.forSale) acts.unshift(['买 ' + gold(p.forSale), 'estate-buy', false, false, 'go']);
    var w = ((G.me || {}).workable || []).find(function (x) { return x.x === p.x && x.y === p.y; });
    if (w) acts.unshift(['帮工 +' + w.wage, 'work', false, false, 'go']);
    if (!RES[p.shop] && !p.takeover && !(p.protectUntil > Date.now())) acts.push(['收购', 'takeover', false, true]);
    if (p.takeover) out.sub = '正被 ' + p.takeover.by + ' 收购';
    else if (p.protectUntil > Date.now()) out.sub = (info.sub ? info.sub + ' · ' : '') + '保护期';
    return out;
  }

  function act2(a, o) {
    var p = o.p;
    switch (a) {
      case 'gov': UI.hide(); UI.pane('gov'); return true;
      case 'more': openMore(p); return true;
      case 'tk-respond': openRespond(p); return true;
      case 'report': return confirmGo('举报这块地种罂粟？\n押 ' + (g2().reportDeposit || 50) + ' 金币，核实了退还并奖励，不实就没收。', '/api/g2/report', { x: p.x, y: p.y });
      case 'estate-buy': {
        var e = (g2().estate || []).find(function (x) { return x.x === (p.ax != null ? p.ax : p.x) && x.y === (p.ay != null ? p.ay : p.y); }) || (g2().estate || []).find(function (x) { return x.x === p.x && x.y === p.y; });
        if (!e) { UI.toast('已经下架了'); return true; }
        if (!confirm('花 ' + gold(e.price) + ' 买下这块地？')) return true;
        act('/api/g2/estate/' + e.id + '/buy', {}); return true;
      }
      case 'work': act('/api/g2/work', { x: p.x, y: p.y }); return true;
      case 'takeover': openTakeover(p); return true;
    }
    return false;
  }
  function confirmGo(msg, path, body) { if (confirm(msg)) act(path, body); return true; }

  // 自己的地：更多操作
  function openMore(p) {
    var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y, items = [];
    var growing = p.crop && !p.ready;
    if (growing && !p.fert) items.push(['fert', '施肥', '剩余时间减半 · 用 ' + (p.n || 1) + ' 袋']);
    if (growing) items.push(['uproot', '铲除', '种子钱不退']);
    if (p.kind === 'shop') {
      if (p.shop === 'workshop') items.push(['workshop', '加工', '农产品做成值钱的东西']);
      else if (!RES[p.shop]) items.push(['stock', '进货', STOCK_TXT()]);
      items.push(['convert', '改造', '换用途，付改造费']);
    }
    if (!p.takeover) items.push(['estate', p.forSale ? '改价 / 撤牌' : '挂牌出售', p.forSale ? '现价 ' + gold(p.forSale) : '卖给街坊，交 5% 税']);
    if (p.kind !== 'shop' && !p.crop) items.push(['refund', '退地', '退回一半地价']);
    var html = '<h3>' + esc(UI.place(p)) + '</h3><div class="t2-menu">' + items.map(function (i) {
      return '<button data-m="' + i[0] + '"><b>' + i[1] + '</b><span>' + esc(i[2]) + '</span></button>';
    }).join('') + '</div><button class="ghost" data-close>关闭</button>';
    UI.open(html);
    UI.sheet().querySelectorAll('[data-m]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.getAttribute('data-m');
        if (m === 'fert') return go(function () { var have = (UI.data().bag || {}).fert || 0; if (have < (p.n || 1)) return openFertBuy((p.n || 1) - have, function () { act('/api/g2/fert/use', { x: x, y: y }); }); act('/api/g2/fert/use', { x: x, y: y }); });
        if (m === 'uproot') return go(function () { if (confirm('铲掉' + (p.name || '庄稼') + '？种子钱不退。')) act('/api/g2/uproot', { x: x, y: y }); });
        if (m === 'stock') return go(function () { act('/api/g2/stock', { x: x, y: y }); });
        if (m === 'convert') return openConvert(p);
        if (m === 'workshop') return openWorkshop(p);
        if (m === 'estate') return openEstate(p);
        if (m === 'refund') return go(function () { if (confirm('退掉这块地？退回 ' + gold(Math.round((p.price || 0) * 0.5)) + '。')) act('/api/world/demolish', { x: x, y: y }); });
      });
    });
    function go(fn) { UI.close(); fn(); }
  }
  function STOCK_TXT() { var G = g2(); return (G.stockDays || 3) + ' 天收益 ×' + (G.stockBoost || 1.5) + ' · 花两天的收益'; }

  function openFertBuy(need, then) {
    var price = g2().fertPrice || 40;
    UI.open('<h3>买化肥</h3><p class="sub">' + price + ' 金币一袋</p><label class="fl">几袋</label><input class="fi" id="fbN" type="number" min="1" value="' + (need || 1) + '">'
      + '<button class="pri" id="fbGo">买</button><button class="ghost" data-close>取消</button>');
    $('fbGo').addEventListener('click', function () {
      var n = num('fbN'); if (!n) return;
      UI.close();
      UI.api('/api/g2/fert/buy', { qty: n }).then(function (r) { if (r.town) UI.render(r.town); UI.toast(r.msg); if (then) then(); }).catch(function (e) { UI.toast(e.message); });
    });
  }
  function openConvert(p) {
    var shops = cfg().shops || {}, n = p.n || 1, x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y;
    var html = '<h3>改造</h3><p class="sub">改造费 = 新房造价的 4 成</p><div class="t2-menu">' + Object.keys(shops).filter(function (k) { return k !== p.shop && !(shops[k].min && n < shops[k].min); }).map(function (k) {
      var fee = Math.round(shops[k].cost * n * 0.4);
      return '<button data-s="' + k + '"><b>' + esc(shops[k].name) + '</b><span>' + gold(fee) + ' 金币</span></button>';
    }).join('') + '</div><button class="ghost" data-close>取消</button>';
    UI.open(html);
    UI.sheet().querySelectorAll('[data-s]').forEach(function (b) {
      b.addEventListener('click', function () { UI.close(); act('/api/g2/convert', { x: x, y: y, shop: b.getAttribute('data-s') }); });
    });
  }
  function openWorkshop(p) {
    var C = cfg(), R = C.recipes || {}, G = C.goods || {}, bag = UI.data().bag || {}, x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y;
    var work = p.work || [], ready = work.filter(function (j) { return j.readyAt <= Date.now(); });
    var html = '<h3>作坊</h3><p class="sub">' + (p.n || 1) + ' 个位子 · 做好的卖系统交 10% 税</p>';
    if (work.length) html += '<div class="t2-list">' + work.map(function (j) {
      return '<div class="t2-row"><b>' + esc(G[j.recipe].name) + ' ×' + j.qty + '</b><span>' + (j.readyAt <= Date.now() ? '好了' : left(j.readyAt)) + '</span></div>';
    }).join('') + '</div>';
    if (ready.length) html += '<button class="pri" id="wsGet">收货</button>';
    html += '<div class="t2-menu">' + Object.keys(R).map(function (k) {
      var need = Object.keys(R[k].in).map(function (i) { return R[k].in[i] + ' ' + itemName(i) + '（有 ' + (bag[i] || 0) + '）'; }).join('、');
      return '<button data-r="' + k + '"><b>' + esc(G[k].name) + ' · 卖 ' + G[k].sell + '</b><span>' + need + ' · ' + UI.span(R[k].time) + '</span></button>';
    }).join('') + '</div><button class="ghost" data-close>关闭</button>';
    UI.open(html);
    var g = $('wsGet');
    if (g) g.addEventListener('click', function () { UI.close(); act('/api/g2/workshop/collect', { x: x, y: y }); });
    UI.sheet().querySelectorAll('[data-r]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-r'), inp = R[k].in, max = 20;
        Object.keys(inp).forEach(function (i) { max = Math.min(max, Math.floor((bag[i] || 0) / inp[i])); });
        if (max < 1) return UI.toast('原料不够');
        var n = Number(prompt('做几份？（最多 ' + max + '）', String(max))) || 0;
        if (n < 1) return;
        UI.close(); act('/api/g2/workshop/start', { x: x, y: y, recipe: k, qty: Math.min(n, max) });
      });
    });
  }
  function openEstate(p) {
    var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y;
    var e = (g2().estate || []).find(function (q) { return q.x === x && q.y === y && q.mine; });
    UI.open('<h3>' + (e ? '改价' : '挂牌出售') + '</h3><p class="sub">估值 ' + gold(p.value || 0) + ' · 成交交 5% 税</p>'
      + '<label class="fl">价格</label><input class="fi" id="esP" type="number" min="1" value="' + (e ? e.price : (p.value || '')) + '">'
      + '<button class="pri" id="esGo">' + (e ? '改价' : '挂牌') + '</button>'
      + (e ? '<button class="ghost" id="esOff">撤牌</button>' : '') + '<button class="ghost" data-close>取消</button>');
    $('esGo').addEventListener('click', function () { var n = num('esP'); if (!n) return; UI.close(); act('/api/g2/estate', { x: x, y: y, price: n }); });
    var off = $('esOff');
    if (off) off.addEventListener('click', function () { UI.close(); act('/api/g2/estate/' + e.id, null, 'DELETE'); });
  }
  function openTakeover(p) {
    var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y, R = g2().takeoverRule || {};
    var min = Math.ceil((p.value || 0) * (R.mult || 1.5));
    UI.open('<h3>强制收购</h3><p class="sub">至少出估值的 1.5 倍，钱先押上。公示 24 小时，地主能接受或花三成守住。</p>'
      + '<div class="kv"><span>估值</span><b>' + gold(p.value || 0) + '</b></div>'
      + '<label class="fl">出价</label><input class="fi" id="tkO" type="number" min="' + min + '" value="' + min + '">'
      + '<button class="pri" id="tkGo">发起</button><button class="ghost" data-close>取消</button>');
    $('tkGo').addEventListener('click', function () { var n = Math.max(min, num('tkO')); UI.close(); act('/api/g2/takeover', { x: x, y: y, offer: n }); });
  }
  function openRespond(p) {
    var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y;
    var t = (g2().takeovers || []).find(function (q) { return q.x === x && q.y === y && q.mineOwner; });
    if (!t) return UI.toast('收购已经结束');
    var R = g2().takeoverRule || {}, cost = Math.round(t.offer * (R.defend || 0.3));
    var ch = (g2().chambers || []).find(function (c) { return c.mine; });
    var T = g2().tax || {};
    UI.open('<h3>' + ic('flag') + ' ' + esc(t.by) + ' 要收你的地</h3><p class="sub">出价 ' + gold(t.offer) + ' · 剩 ' + left(t.endsAt) + '，到时自动过户。公示期间这块地不能盖、拆、改造</p>'
      + '<button class="pri" id="rsAcc">接受，到手 ' + gold(Math.round(t.offer * (1 - (T.estate || 0.05)))) + '</button>'
      + '<button class="ghost" id="rsDef">守住：付 ' + gold(cost) + '，保护 7 天</button>'
      + (ch && ch.lead ? '<button class="ghost" id="rsCh">用商会公款守（公款 ' + gold(ch.fund) + '）</button>'
        : ch ? '<p class="sub">在商会里：可以请会长「' + esc(ch.leader) + '」用公款帮你守</p>' : '')
      + '<button class="ghost" data-close>再想想</button>');
    $('rsAcc').addEventListener('click', function () { if (!confirm('把地卖给 ' + t.by + '？')) return; UI.close(); act('/api/g2/takeover/' + t.id + '/accept', {}); });
    $('rsDef').addEventListener('click', function () { UI.close(); act('/api/g2/takeover/' + t.id + '/defend', {}); });
    var c = $('rsCh');
    if (c) c.addEventListener('click', function () { UI.close(); act('/api/g2/chamber', { op: 'defend', tid: t.id }, 'POST'); });
  }

  /* ================= 公告 + 指南 ================= */
  function guidePane(d, orig) {
    var pane = $('pane-guide');
    if (!pane) return;
    var tab = cur.guide === 'guide' ? 'guide' : 'notice';
    pane.className = 'town-pane t2-pane';
    pane.innerHTML = tabs('t2gTabs', [['notice', '公告', 'scroll'], ['guide', '指南', 'guide']], tab) + '<div id="t2gBody"></div>';
    bindTabs(pane, 't2gTabs', function (t) { setTab('guide', t); });
    var body = $('t2gBody');
    if (tab === 'guide') {
      orig(d, body);
      // 标题卡留在上面；基本玩法、地图图例、2.0 新玩法各一个折叠块
      var hd = body.querySelector('.guide-hero'), gl = body.querySelector('.guide-list'), lg = body.querySelector('.legend');
      body.innerHTML = (hd ? hd.outerHTML : '')
        + fold('g-basic', 'guide', '基本玩法', '买地 · 种菜 · 盖房', gl ? gl.outerHTML : '', true)
        + guide2()
        + fold('g-legend', 'view', '地图上怎么认', '', lg ? lg.outerHTML : '', false)
        + '<button class="ghost" data-close>关闭</button>';
      bindFolds(body);
      return;
    }
    var G = d.g2 || {}, list = (G.notices || []).slice().sort(function (a, b) { return (b.pinned - a.pinned) || (b.at - a.at); });
    try { localStorage.setItem('jzg-notice-seen', String(Date.now())); } catch (e) {}
    var html = hero('hall', '镇政府公告', list.length ? list.length + ' 条 · 执法和拨款自动公示' : '执法和拨款会自动公示在这里', isAdmin() ? '<button class="t2-btn" id="ntNew">发公告</button>' : '');
    var pins = list.filter(function (n) { return n.pinned; }), rest = list.filter(function (n) { return !n.pinned; });
    function noteHTML(n) {
      return '<div class="t2-note' + (n.pinned ? ' pin' : '') + '"><b>' + (n.pinned ? '<i>置顶</i>' : '') + esc(n.title) + '</b><p>' + esc(n.body) + '</p><span>' + hm(n.at)
        + (isAdmin() ? ' · <a data-pin="' + n.id + '">' + (n.pinned ? '取消置顶' : '置顶') + '</a> · <a data-del="' + n.id + '">删</a>' : '') + '</span></div>';
    }
    if (!list.length) html += empty('暂无公告');
    if (pins.length) html += '<div class="t2-list">' + pins.map(noteHTML).join('') + '</div>';
    if (rest.length) html += fold('n-all', 'scroll', pins.length ? '其他公告' : '全部公告', rest.length + ' 条', '<div class="t2-list">' + rest.map(noteHTML).join('') + '</div>', true);
    body.innerHTML = html + '<button class="ghost" data-close>关闭</button>';
    bindFolds(body);
    var nb = $('ntNew');
    if (nb) nb.addEventListener('click', function () {
      UI.open('<h3>发公告</h3><label class="fl">标题</label><input class="fi" id="ntT" maxlength="20"><label class="fl">内容</label><textarea class="fi" id="ntB" maxlength="300" rows="4"></textarea>'
        + '<label class="chk"><input type="checkbox" id="ntP"> 置顶</label><button class="pri" id="ntGo">发布</button><button class="ghost" data-close>取消</button>');
      $('ntGo').addEventListener('click', function () { var t = val('ntT'); if (!t) return UI.toast('写个标题'); UI.close(); act('/api/g2/notice', { title: t, body: val('ntB'), pinned: $('ntP').checked }).then(function () { UI.pane('guide'); }); });
    });
    body.querySelectorAll('[data-pin]').forEach(function (a) { a.addEventListener('click', function () { act('/api/g2/notice/' + a.getAttribute('data-pin') + '/pin', {}, 'POST'); }); });
    body.querySelectorAll('[data-del]').forEach(function (a) { a.addEventListener('click', function () { if (confirm('删掉这条公告？')) act('/api/g2/notice/' + a.getAttribute('data-del'), null, 'DELETE'); }); });
  }
  function guide2() {
    var rows = [
      ['coin', '税', '铺子收账 10%、集市成交 5%、卖地 5%、加工品卖系统 10%，进镇政府金库。种地不收税。'],
      ['sell', '卖系统', '每人每天前 2000 照价，到 6000 打七折，再多打四折。集市上卖给人不打折。'],
      ['harvest', '批量', '仓库顶上一键收菜、收账、种满、施肥，自己干不收钱。'],
      ['user', '托管', '人不在也帮你：熟了就收（3/块）、收完补种、铺子每天收账（抽 2%）。'],
      ['field', '大田', '9 格以上的田收成多 25%。'],
      ['seed', '化肥', '剩余生长时间减半，每茬一次，一格一袋。'],
      ['buy', '地产', '自己的地可以挂牌卖，也能买街坊挂的地。估值 = 地图现价 + 房子造价 + 种子钱。'],
      ['flag', '收购', '住宅以外的地，出估值 1.5 倍以上可以强制收购。公示 24 小时，期间地冻结；地主可以接受，或花出价三成守住 7 天。'],
      ['build', '经营', '铺子能进货（3 天收益 ×1.5）、改造用途；2 格以上的地能盖作坊，把菜做成腌萝卜、番茄酱、草莓酱、西瓜汁。'],
      ['hall', '商会', '有 3 家铺子能建，会员铺子收益 +5%。公款只有会长能动，能帮会员守地，流水会员都能看。'],
      ['collect', '钱庄', '存钱有日息，利息从金库出，金库没钱就没有。罚款身上不够会扣存款。'],
      ['lock', '执法', '罂粟能卖高价，但会被举报：罚款加拘留。拘留期间不能生产买卖，但能守地、存取钱。']
    ];
    return fold('g-new', 'scroll', '2.0 新玩法', rows.length + ' 条', '<div class="t2-list">' + rows.map(function (r) {
      return '<div class="t2-row">' + ic(r[0]) + '<span><b class="t2-rt">' + r[1] + '</b>' + r[2] + '</span></div>';
    }).join('') + '</div>', true);
  }

  /* ================= 镇务：财政、钱庄、商会、执法 ================= */
  function govPane(d) {
    var pane = $('pane-gov');
    if (!pane) return;
    var list = [['money', '财政', 'coin'], ['bank', '钱庄', 'collect'], ['chamber', '商会', 'hall']];
    if (isAdmin()) list.push(['law', '执法', 'lock']);
    var tab = list.some(function (t) { return t[0] === cur.gov; }) ? cur.gov : 'money';
    if (!UI.state()) tab = 'money';
    pane.className = 'town-pane t2-pane';
    pane.innerHTML = tabs('t2vTabs', UI.state() ? list : [list[0]], tab) + '<div id="t2vBody"></div>';
    bindTabs(pane, 't2vTabs', function (t) { setTab('gov', t); });
    var body = $('t2vBody'), G = d.g2 || {};
    ({ money: govMoney, bank: govBank, chamber: govChamber, law: govLaw })[tab](body, G, d);
    body.insertAdjacentHTML('beforeend', '<button class="ghost" data-close>关闭</button>');
    bindFolds(body);
  }
  function govMoney(body, G) {
    var T = G.tax || {};
    var L = G.ledger || [];
    var inSum = 0, outSum = 0;
    L.forEach(function (l) { if (l.amount >= 0) inSum += l.amount; else outSum -= l.amount; });
    var html = hero('hall', '镇政府金库', '只花库里有的钱，不印钱', '<b class="t2-num">' + gold(G.treasury || 0) + '</b>')
      + fold('v-tax', 'coin', '税率', '种地免税', '<div class="t2-chips"><i>铺子收账 ' + pct(T.shop) + '</i><i>集市成交 ' + pct(T.market) + '</i><i>卖地 ' + pct(T.estate) + '</i><i>加工品 ' + pct(T.goods) + '</i><i>种地 免税</i></div>', true)
      + fold('v-ledger', 'scroll', '收支', L.length ? '近 ' + L.length + ' 笔 · 收 ' + gold(inSum) + ' · 支 ' + gold(outSum) : '', L.length ? '<div class="t2-list">' + L.map(function (l) {
        return '<div class="t2-row"><span>' + esc(l.text) + '<em>' + hm(l.at) + '</em></span><b class="' + (l.amount >= 0 ? 'in' : 'out') + '">' + (l.amount >= 0 ? '+' : '') + gold(l.amount) + '</b></div>';
      }).join('') + '</div>' : empty('还没有收支'), true);
    body.innerHTML = html;
  }
  function pct(x) { return Math.round((x || 0) * 100) + '%'; }
  function govBank(body, G, d) {
    var M = G.me || {};
    var rate = (G.bankRate || 0.001), day = Math.floor((M.bank || 0) * rate);
    body.innerHTML = hero('collect', '我的存款', '日息 ' + (rate * 100).toFixed(1) + '%' + (day ? '，明天约 +' + day : '') + ' · 利息从金库出', '<b class="t2-num">' + gold(M.bank || 0) + '</b>')
      + '<label class="fl">金额（身上 ' + gold(d.gold || 0) + '）</label><div class="t2-two"><input class="fi" id="bkA" type="number" min="1" inputmode="numeric">'
      + '<button class="ghost" id="bkAll">全存</button><button class="ghost" id="bkAllOut">全取</button></div>'
      + '<div class="t2-two"><button class="pri" id="bkIn">存入</button><button class="ghost" id="bkOut">取出</button></div>'
      + fold('b-rule', 'guide', '规矩', '', '<div class="t2-list"><div class="t2-row"><span>金库没钱就没有利息</span></div><div class="t2-row"><span>罚款身上不够，会从存款里扣</span></div><div class="t2-row"><span>饿死时存款和家产一起没</span></div></div>', false);
    $('bkIn').addEventListener('click', function () { var n = num('bkA'); if (n) act('/api/g2/bank', { op: 'in', amount: n }, 'POST'); });
    $('bkOut').addEventListener('click', function () { var n = num('bkA'); if (n) act('/api/g2/bank', { op: 'out', amount: n }, 'POST'); });
    $('bkAll').addEventListener('click', function () { if (d.gold) act('/api/g2/bank', { op: 'in', amount: d.gold }, 'POST'); });
    $('bkAllOut').addEventListener('click', function () { if (M.bank) act('/api/g2/bank', { op: 'out', amount: M.bank }, 'POST'); });
  }
  function govChamber(body, G) {
    var M = G.me || {}, R = G.chamberRule || {}, list = G.chambers || [], mine = list.find(function (c) { return c.mine; });
    var html = '';
    if (mine) {
      var role = mine.lead ? '我是会长' : '会长 ' + esc(mine.leader);
      html += hero('hall', esc(mine.name), role + ' · ' + mine.size + ' 人 · 会员铺子 +' + pct(R.boost), '<b class="t2-num">' + gold(mine.fund) + '</b><span>公款</span>');
      var th = mine.threats || [];
      if (th.length) html += fold('c-threat', 'flag', '会员的地正被收购', th.length + ' 块', '<div class="t2-list">' + th.map(function (t) {
        return '<div class="t2-row"><span>' + esc(t.by) + ' 收 ' + esc(t.owner) + ' 的地<em>出价 ' + gold(t.offer) + ' · 剩 ' + left(t.endsAt) + '</em></span>'
          + (mine.lead ? '<button class="t2-btn" data-cdef="' + t.id + '"' + ((mine.fund || 0) < t.cost ? ' disabled' : '') + '>公款守 ' + gold(t.cost) + '</button>' : '<b>守地 ' + gold(t.cost) + '</b>') + '</div>';
      }).join('') + '</div>', true);
      var ids = mine.memberIds || [];
      html += fold('c-mem', 'user', '会员', mine.size + ' 人', '<div class="t2-list">' + mine.members.map(function (n, i) {
        var id = ids[i], isLead = n === mine.leader;
        return '<div class="t2-row"><span>' + esc(n) + (isLead ? '<em>会长</em>' : '') + '</span>'
          + (mine.lead && !isLead && id ? '<button class="t2-btn ghost" data-cpay="' + id + '">发公款</button><button class="t2-btn ghost" data-ckick="' + id + '">请出</button>' : '') + '</div>';
      }).join('') + '</div>', true);
      var lg = mine.log || [];
      html += fold('c-log', 'scroll', '公款流水', lg.length ? lg.length + ' 笔' : '', lg.length ? '<div class="t2-list">' + lg.map(function (l) {
        return '<div class="t2-row"><span>' + esc(l.text) + '<em>' + hm(l.at) + '</em></span><b class="' + (l.amount >= 0 ? 'in' : 'out') + '">' + (l.amount >= 0 ? '+' : '') + gold(l.amount) + '</b></div>';
      }).join('') + '</div>' : empty('还没有流水'), false);
      html += '<label class="fl">捐给公款（身上 ' + gold(UI.data().gold || 0) + '）</label><div class="t2-two"><input class="fi" id="chD" type="number" min="1" inputmode="numeric"><button class="pri" id="chDo">捐</button></div>';
      if (mine.lead) {
        var us = UI.users().filter(function (u) { return u.id !== me() && ids.indexOf(u.id) < 0; });
        html += fold('c-lead', 'rename', '会长操作', '', '<label class="fl">邀请街坊</label><div class="t2-two"><select class="fi" id="chU">' + us.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('') + '</select><button class="ghost" id="chInv">邀请</button></div>'
          + '<button class="ghost danger" id="chEnd">解散商会（公款平分给会员）</button>', false);
      } else html += '<button class="ghost" id="chLeave">退出商会</button>';
    } else {
      var inv = list.filter(function (c) { return c.invited; });
      if (inv.length) html += fold('c-inv', 'scroll', '邀请我的', inv.length + ' 个', '<div class="t2-list">' + inv.map(function (c) {
        return '<div class="t2-row"><span>' + esc(c.name) + '<em>会长 ' + esc(c.leader) + ' · ' + c.size + ' 人</em></span><button class="t2-btn" data-join="' + c.id + '">加入</button></div>';
      }).join('') + '</div>', true);
      var can = (M.shops || 0) >= (R.minShops || 3);
      html += hero('hall', '建商会', '要有 ' + (R.minShops || 3) + ' 家铺子（你有 ' + (M.shops || 0) + ' 家）· 建会费进金库', '<b class="t2-num">' + gold(R.fee || 5000) + '</b>')
        + '<div class="t2-two"><input class="fi" id="chName" maxlength="6" placeholder="商会名，最多 6 个字"><button class="pri" id="chNew"' + (can ? '' : ' disabled') + '>建</button></div>';
    }
    if (list.length) html += fold('c-all', 'market', '镇上的商会', list.length + ' 个', '<div class="t2-list">' + list.map(function (c) {
      return '<div class="t2-row"><span>' + esc(c.name) + '<em>会长 ' + esc(c.leader) + '</em></span><b>' + c.size + ' 人</b></div>';
    }).join('') + '</div>', !mine);
    body.innerHTML = html;
    var CH = function (b) { return act('/api/g2/chamber', b, 'POST'); };
    bind('chDo', function () { var n = num('chD'); if (n) CH({ op: 'donate', amount: n }); });
    bind('chInv', function () { var v = val('chU'); if (v) CH({ op: 'invite', to: v }); });
    bind('chEnd', function () { if (confirm('解散商会？公款按人头平分给会员。')) CH({ op: 'disband' }); });
    bind('chLeave', function () { if (confirm('退出商会？')) CH({ op: 'leave' }); });
    bind('chNew', function () { var n = val('chName'); if (!n) return UI.toast('起个名字'); if (confirm('花 ' + gold(R.fee || 5000) + ' 建「' + n + '」？')) CH({ op: 'create', name: n }); });
    body.querySelectorAll('[data-join]').forEach(function (b) { b.addEventListener('click', function () { CH({ op: 'join', id: b.getAttribute('data-join') }); }); });
    body.querySelectorAll('[data-ckick]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('请他出商会？')) CH({ op: 'kick', to: b.getAttribute('data-ckick') }); }); });
    body.querySelectorAll('[data-cdef]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('用公款守这块地？')) CH({ op: 'defend', tid: b.getAttribute('data-cdef') }); }); });
    body.querySelectorAll('[data-cpay]').forEach(function (b) {
      b.addEventListener('click', function () {
        var n = Math.floor(Number(prompt('发多少公款？（公款 ' + (mine.fund || 0) + '）')) || 0);
        if (n > 0) CH({ op: 'pay', to: b.getAttribute('data-cpay'), amount: n });
      });
    });
  }
  function bind(id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); }
  function govLaw(body, G) {
    var A = G.admin || {}, us = A.users || [];
    var opts = us.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('');
    var RP = A.reports || [], DT = A.detained || [];
    var html = hero('lock', '执法', '处罚、拨款都会公示 · 罚款身上不够扣存款', '');
    html += fold('l-rep', 'flag', '举报待核实', RP.length ? RP.length + ' 条' : '', RP.length ? '<div class="t2-list">' + RP.map(function (r) {
      return '<div class="t2-row"><span>' + esc(r.reporter) + ' 举报 ' + esc(r.target) + '<em>' + hm(r.at) + (r.note ? ' · ' + esc(r.note) : '') + '</em></span>'
        + '<button class="t2-btn" data-rok="' + r.id + '">核实</button><button class="t2-btn ghost" data-rno="' + r.id + '">驳回</button></div>';
    }).join('') + '</div>' : empty('没有待核实的举报'), true);
    html += fold('l-det', 'lock', '拘留中', DT.length ? DT.length + ' 人' : '', DT.length ? '<div class="t2-list">' + DT.map(function (u) {
      return '<div class="t2-row"><span>' + esc(u.name) + '<em>' + esc(u.reason) + ' · 剩 ' + left(u.until) + '</em></span><button class="t2-btn" data-rel="' + u.id + '">释放</button></div>';
    }).join('') + '</div>' : empty('没人被拘留'), true);
    html += fold('l-act', 'rename', '处罚 / 拨款', '', '<select class="fi" id="lwU">' + opts + '</select>'
      + '<input class="fi" id="lwR" maxlength="40" placeholder="理由（必填，会公示）">'
      + '<input class="fi" id="lwN" type="number" min="1" inputmode="numeric" placeholder="金额 / 小时">'
      + '<div class="t2-three"><button class="ghost" id="lwFine">罚款</button><button class="ghost" id="lwJail">拘留</button><button class="pri" id="lwGrant">拨款</button></div>'
      + '<p class="sub">拨款只能花金库里有的（现有 ' + gold(G.treasury || 0) + '）；拘留 1–72 小时</p>', true);
    body.innerHTML = html;
    body.querySelectorAll('[data-rok]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('核实并处罚？罚款 + 拘留。')) act('/api/g2/report/' + b.getAttribute('data-rok'), { ok: true }, 'POST'); }); });
    body.querySelectorAll('[data-rno]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/report/' + b.getAttribute('data-rno'), { ok: false }, 'POST'); }); });
    body.querySelectorAll('[data-rel]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/release', { to: b.getAttribute('data-rel') }, 'POST'); }); });
    var P = function (path, extra) { var r = val('lwR'); if (!r) return UI.toast('写理由'); var n = num('lwN'); if (!n) return UI.toast('填数字'); act(path, Object.assign({ to: val('lwU'), reason: r }, extra(n)), 'POST'); };
    bind('lwFine', function () { P('/api/g2/fine', function (n) { return { amount: n }; }); });
    bind('lwJail', function () { P('/api/g2/detain', function (n) { return { hours: n }; }); });
    bind('lwGrant', function () { P('/api/g2/grant', function (n) { return { amount: n }; }); });
  }

  /* ================= 集市：货物、地产、招工 ================= */
  function marketPane(d, orig) {
    var pane = $('pane-market');
    if (!pane) return;
    var tab = ['goods', 'estate', 'jobs'].indexOf(cur.market) > -1 ? cur.market : 'goods';
    var G = d.g2 || {};
    var nE = (G.estate || []).length + (G.takeovers || []).length, nJ = (G.jobs || []).filter(function (j) { return !j.worker; }).length;
    pane.className = 'town-pane t2-pane';
    pane.innerHTML = tabs('t2mTabs', [['goods', '货物', 'market'], ['estate', '地产' + (nE ? ' ' + nE : ''), 'buy'], ['jobs', '招工' + (nJ ? ' ' + nJ : ''), 'user']], tab) + '<div id="t2mBody"></div>';
    bindTabs(pane, 't2mTabs', function (t) { setTab('market', t); });
    var body = $('t2mBody');
    if (tab === 'goods') { orig(d, body); body.insertAdjacentHTML('beforeend', '<button class="ghost" data-close>关闭</button>'); return; }
    if (tab === 'estate') mktEstate(body, G); else mktJobs(body, G);
    body.insertAdjacentHTML('beforeend', '<button class="ghost" data-close>关闭</button>');
    bindFolds(body);
  }
  function mktEstate(body, G) {
    var E = G.estate || [], T = G.takeovers || [];
    var html = fold('e-list', 'buy', '挂牌的地', (E.length ? E.length + ' 块 · ' : '') + '卖家交 5% 税', (E.length ? '<div class="t2-list">' + E.map(function (e) {
      var p = UI.plotAt(e.x, e.y) || {};
      return '<div class="t2-row"><span>' + esc(UI.place(p) || '一块地') + (p.n > 1 ? ' · ' + p.n + ' 格' : '') + (p.kind === 'shop' ? ' · ' + esc(p.name || '') : '') + '<em>' + esc(e.seller) + '</em></span>'
        + '<b>' + gold(e.price) + '</b><button class="t2-btn' + (e.mine ? ' ghost' : '') + '" data-e="' + e.id + '" data-x="' + e.x + '" data-y="' + e.y + '">' + (e.mine ? '看' : '买') + '</button></div>';
    }).join('') + '</div>' : empty('没人卖地', '自己的地点「更多」可以挂牌')), true);
    html += fold('e-tk', 'flag', '正在收购', T.length ? T.length + ' 起' : '', (T.length ? '<div class="t2-list">' + T.map(function (t) {
      return '<div class="t2-row"><span>' + esc(t.by) + ' 收 ' + esc(t.owner) + ' 的地<em>剩 ' + left(t.endsAt) + '</em></span><b>' + gold(t.offer) + '</b>'
        + (t.mineBy ? '<button class="t2-btn ghost" data-tc="' + t.id + '">撤</button>' : '') + (t.mineOwner ? '<button class="t2-btn" data-tx="' + t.x + '" data-ty="' + t.y + '">应对</button>' : '') + '</div>';
    }).join('') + '</div>' : empty('没有收购')), true);
    body.innerHTML = html;
    body.querySelectorAll('[data-e]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = UI.plotAt(Number(b.getAttribute('data-x')), Number(b.getAttribute('data-y')));
        if (b.textContent === '看') { UI.close(); if (p) UI.focus(p); return; }
        var e = E.find(function (q) { return q.id === b.getAttribute('data-e'); });
        if (e && confirm('花 ' + gold(e.price) + ' 买下？')) act('/api/g2/estate/' + e.id + '/buy', {}, 'POST');
      });
    });
    body.querySelectorAll('[data-tc]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('撤销收购？扣 5% 手续费。')) act('/api/g2/takeover/' + b.getAttribute('data-tc') + '/cancel', {}, 'POST'); }); });
    body.querySelectorAll('[data-tx]').forEach(function (b) { b.addEventListener('click', function () { var p = UI.plotAt(Number(b.getAttribute('data-tx')), Number(b.getAttribute('data-ty'))); UI.close(); if (p) openRespond(p); }); });
  }
  function mktJobs(body, G) {
    var J = G.jobs || [], M = G.me || {}, W = M.workable || [];
    var html = '';
    if (W.length) html += fold('j-work', 'harvest', '能干的活', W.length + ' 处', '<div class="t2-list">' + W.map(function (w) {
      return '<div class="t2-row"><span>' + esc(w.boss) + (w.kind === 'farm' ? ' 的菜熟了' : ' 的铺子') + '</span><b>+' + w.wage + '</b><button class="t2-btn" data-w="' + w.x + ',' + w.y + '">干</button></div>';
    }).join('') + '</div>', true);
    html += fold('j-list', 'user', '招工', (J.length ? J.length + ' 份 · ' : '') + '按次给工钱', (J.length ? '<div class="t2-list">' + J.map(function (j) {
      var what = j.kind === 'farm' ? '帮收菜' : '帮收账';
      var btn = j.mineEmployer ? (j.worker ? '<button class="t2-btn ghost" data-jf="' + j.id + '">辞退</button>' : '') + '<button class="t2-btn ghost" data-jd="' + j.id + '">撤</button>'
        : j.mineWorker ? '<button class="t2-btn ghost" data-jq="' + j.id + '">不干了</button>'
          : !j.worker ? '<button class="t2-btn" data-jt="' + j.id + '">接</button>' : '';
      return '<div class="t2-row"><span>' + esc(j.employer) + ' · ' + what + '<em>' + (j.worker ? esc(j.worker) + ' 在干 · ' + j.done + ' 次' : '没人接') + '</em></span><b>' + j.wage + '/次</b>' + btn + '</div>';
    }).join('') + '</div>' : empty('没人招工')), true);
    html += fold('j-new', 'scroll', '我要招人', '最多 3 份', '<div class="t2-two"><select class="fi" id="jbK"><option value="farm">帮收菜</option><option value="shop">帮收账</option></select>'
      + '<input class="fi" id="jbW" type="number" min="1" inputmode="numeric" placeholder="每次工钱"></div><button class="pri" id="jbGo">贴招工启事</button>', false);
    body.innerHTML = html;
    body.querySelectorAll('[data-w]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-w').split(','); act('/api/g2/work', { x: +a[0], y: +a[1] }, 'POST'); }); });
    body.querySelectorAll('[data-jt]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jt') + '/take', {}, 'POST'); }); });
    body.querySelectorAll('[data-jq]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jq') + '/quit', {}, 'POST'); }); });
    body.querySelectorAll('[data-jf]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jf') + '/fire', {}, 'POST'); }); });
    body.querySelectorAll('[data-jd]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jd'), null, 'DELETE'); }); });
    bind('jbGo', function () { var w = num('jbW'); if (!w) return UI.toast('填工钱'); act('/api/g2/jobs', { kind: val('jbK'), wage: w }, 'POST'); });
  }

  /* ================= 仓库：批量、托管、分组的地、粮仓 ================= */
  function minePane(d) {
    var pane = $('pane-mine');
    if (!pane) return;
    pane.className = 'town-pane t2-pane';
    var G = d.g2 || {}, M = G.me || {}, H = G.hire || {}, hire = M.hire || {}, s0 = d.stats || {};
    var mine = (d.plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false; });
    var farm = mine.filter(function (p) { return p.kind !== 'shop'; }), shops = mine.filter(function (p) { return p.kind === 'shop'; });
    var ready = farm.filter(function (p) { return p.crop && p.ready; });
    var grow = farm.filter(function (p) { return p.crop && !p.ready; }).sort(function (a, b) { return (a.left || 0) - (b.left || 0); });
    var idle = farm.filter(function (p) { return !p.crop; });
    var biz = shops.filter(function (p) { return !p.residential; }), homes = shops.filter(function (p) { return p.residential; });
    var pend = shops.reduce(function (a, p) { return a + (p.pending || 0); }, 0);
    var cells = function (l) { return l.reduce(function (a, p) { return a + (p.n || 1); }, 0); };
    var fertable = grow.filter(function (p) { return !p.fert; });

    var html = UI.asset(d);
    if (!mine.length) html += empty('还没有地', '点地图上的空地，第一块免费');
    else {
      html += '<div class="t2-quick">'
        + qb('harvest', 'harvest', '收菜', ready.length ? ready.length + ' 块熟了' : '没熟的', !ready.length, ready.length)
        + qb('collect', 'collect', '收账', pend ? '待收 ' + gold(pend) : '没进账', !pend, pend)
        + qb('plant', 'plant', '种满', idle.length ? idle.length + ' 块空着' : '没空地', !idle.length)
        + qb('fert', 'fert', '施肥', fertable.length ? fertable.length + ' 块在长' : '没在长的', !fertable.length)
        + '</div>';
      var on = hire.farm || hire.shop;
      var last = M.hireLast;
      html += fold('m-hire', 'user', '托管', on ? '<i class="t2-dot"></i>已开' + (last ? ' · ' + hm(last.at) + ' 干了 ' + last.n + ' 次' : '') : '人不在也帮你收', '<div class="t2-sws">'
        + sw('hF', hire.farm, '熟了自动收菜', '每块 ' + (H.harvest || 3) + ' 金币工钱')
        + sw('hR', hire.replant, '收完按原样补种', '种子钱照付，钱不够就空着', !hire.farm)
        + sw('hS', hire.shop, '铺子自动收账', '每次抽 ' + Math.round((H.collectRate || 0.02) * 100) + '%，最少 ' + (H.collectMin || 5))
        + '</div>' + (last ? '<p class="sub">上次 ' + hm(last.at) + '：' + last.n + ' 次，工钱 ' + gold(last.fee) + '</p>' : ''), !!on);
      var cardList = function (l) { return '<div class="plot-list">' + l.map(UI.plotCard).join('') + '</div>'; };
      if (ready.length) html += fold('m-ready', 'harvest', '能收的', ready.length + ' 块 · ' + cells(ready) + ' 格', cardList(ready), true);
      if (grow.length) html += fold('m-grow', 'plant', '在长的', grow.length + ' 块 · 最快 ' + UI.span(grow[0].left || 0), cardList(grow), grow.length <= 6);
      if (idle.length) html += fold('m-idle', 'soil', '空着的', idle.length + ' 块 · ' + cells(idle) + ' 格', cardList(idle), idle.length <= 6);
      if (biz.length) html += fold('m-biz', 'grocery', '铺子', biz.length + ' 家 · 日入 ' + biz.reduce(function (a, p) { return a + (p.daily || 0); }, 0), cardList(biz), biz.length <= 6);
      if (homes.length) html += fold('m-home', 'home', '住宅', homes.length + ' 座', cardList(homes), homes.length <= 4);
    }
    var bagN = Object.keys(d.bag || {}).filter(function (k) { return d.bag[k] > 0; }).length;
    html += fold('m-bag', 'barn', '粮仓', (bagN ? bagN + ' 种 · ' : '') + '每天吃 1 份', UI.bag(d), true);
    html += fold('m-more', 'coin', '钱庄 · 化肥 · 转账', '存款 ' + gold(M.bank || 0), '<div class="t2-grid">'
      + '<button data-h="bank">' + ic('collect') + '<b>钱庄</b><span>存款 ' + gold(M.bank || 0) + '</span></button>'
      + '<button data-h="fertbuy">' + ic('fert') + '<b>买化肥</b><span>' + (G.fertPrice || 15) + ' 一袋 · 有 ' + ((d.bag || {}).fert || 0) + '</span></button>'
      + '<button data-h="transfer">' + ic('transfer') + '<b>转金币</b><span>给街坊</span></button>'
      + '<button data-h="market">' + ic('market') + '<b>集市</b><span>挂单卖给人</span></button></div>', false);
    html += '<button class="ghost" data-close>关闭</button>';
    pane.innerHTML = html;
    bindFolds(pane);
    UI.bindMine(pane);
    pane.querySelectorAll('[data-q]').forEach(function (b) {
      b.addEventListener('click', function () {
        var q = b.getAttribute('data-q');
        if (q === 'plant') return openPlantAll(idle);
        if (q === 'fert') return openFertAll(fertable);
        act('/api/g2/batch', { op: q }, 'POST');
      });
    });
    pane.querySelectorAll('[data-h]').forEach(function (b) {
      b.addEventListener('click', function () {
        var h = b.getAttribute('data-h');
        if (h === 'fertbuy') return openFertBuy(1);
        if (h === 'bank') { cur.gov = 'bank'; UI.pane('gov'); return; }
        if (h === 'transfer') return UI.transfer();
        if (h === 'market') { cur.market = 'goods'; UI.pane('market'); }
      });
    });
    ['hF', 'hR', 'hS'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('change', function () {
        act('/api/g2/hire', { farm: $('hF').checked, replant: $('hR').checked, shop: $('hS').checked }, 'POST');
      });
    });
  }
  function qb(k, icon, t, sub, off, hot) {
    return '<button data-q="' + k + '"' + (off ? ' disabled' : '') + (hot ? ' class="hot"' : '') + '>' + ic(icon) + '<b>' + t + '</b><span>' + sub + '</span></button>';
  }
  function sw(id, on, t, sub, dis) {
    return '<label class="t2-sw' + (dis ? ' off' : '') + '"><span><b>' + t + '</b><em>' + sub + '</em></span><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + (dis ? ' disabled' : '') + '><i></i></label>';
  }
  // 种满：所有空地种同一种
  function openPlantAll(idle) {
    var C = cfg().crops || {}, n = idle.reduce(function (a, p) { return a + (p.n || 1); }, 0), have = UI.data().gold || 0;
    var keys = Object.keys(C).filter(function (k) { return !C[k].hidden; });
    UI.open('<h3>' + ic('plant') + ' 空地全种上</h3><p class="sub">' + idle.length + ' 块空地，共 ' + n + ' 格 · 身上 ' + gold(have) + '，钱不够的地先空着</p><div class="t2-menu">'
      + keys.map(function (k) {
        var c = C[k], cost = c.seed * n, get = Math.round(c.sell * (cfg().sellRate || 0.8)) * n;
        return '<button data-pc="' + k + '"' + (have < c.seed ? ' disabled' : '') + '>' + ic(k) + '<b>' + c.name + '</b><span>' + UI.span(c.grow) + ' 熟 · 种子 ' + gold(cost) + '<br>卖系统约 ' + gold(get) + '</span></button>';
      }).join('') + '</div><button class="ghost" data-close>取消</button>');
    UI.sheet().querySelectorAll('[data-pc]').forEach(function (b) {
      b.addEventListener('click', function () { UI.close(); act('/api/g2/batch', { op: 'plant', crop: b.getAttribute('data-pc') }, 'POST'); });
    });
  }
  // 施肥：所有在长、还没施过的
  function openFertAll(list) {
    var need = list.reduce(function (a, p) { return a + (p.n || 1); }, 0), have = (UI.data().bag || {}).fert || 0;
    var buy = Math.max(0, need - have), cost = buy * (g2().fertPrice || 15);
    UI.open('<h3>' + ic('fert') + ' 全部施肥</h3><p class="sub">' + list.length + ' 块在长的地，剩余时间都减半。一格一袋</p>'
      + '<div class="kv"><span>要用</span><b>' + need + ' 袋</b></div><div class="kv"><span>仓库有</span><b>' + have + ' 袋</b></div>'
      + (buy ? '<div class="kv"><span>还要买</span><b>' + buy + ' 袋 · ' + gold(cost) + '</b></div>' : '')
      + '<button class="pri" id="faGo">施肥' + (buy ? '（花 ' + gold(cost) + '）' : '') + '</button><button class="ghost" data-close>取消</button>');
    $('faGo').addEventListener('click', function () { UI.close(); act('/api/g2/batch', { op: 'fert' }, 'POST'); });
  }

  /* ================= 每次刷新：拘留提示、角标 ================= */
  function after(d) {
    var G = d.g2 || {}, M = G.me || {};
    var jail = $('hudJail');
    if (M.detainedUntil > Date.now()) {
      if (!jail) {
        var res = document.querySelector('.hud-res');
        if (res) { res.insertAdjacentHTML('afterbegin', '<div class="chip jail" id="hudJail"></div>'); jail = $('hudJail'); }
      }
      if (jail) jail.textContent = '拘留 · 剩 ' + left(M.detainedUntil);
    } else if (jail) jail.remove();
    var seen = 0; try { seen = Number(localStorage.getItem('jzg-notice-seen')) || 0; } catch (e) {}
    var fresh = (G.notices || []).filter(function (n) { return n.at > seen; }).length;
    badge('badge-guide', fresh);
    var mineTk = (G.takeovers || []).filter(function (t) { return t.mineOwner; }).length;
    badge('badge-market', mineTk, true);
    badge('badge-gov', ((G.admin || {}).reports || []).length + ((G.chambers || []).filter(function (c) { return c.invited; }).length));
  }
  // 公告、镇务的角标归这里管；集市的角标原来就有（在卖的单数），有人收我的地时改成「!」
  function badge(id, n, hot) {
    var el = $(id);
    if (!el) return;
    if (hot) { if (n > 0) el.textContent = '!'; return; }
    el.textContent = n > 0 ? (n > 99 ? '99+' : n) : '';
  }

  // 排行、动态：加上标题卡
  function withHero(id, icon, title, sub) {
    return function (d, orig) {
      orig(d);
      var pane = $(id);
      if (!pane) return;
      var h = pane.querySelector('.pane-head');
      if (h) h.remove();
      pane.insertAdjacentHTML('afterbegin', hero(icon, title, sub));
      if (!pane.querySelector('[data-close]')) pane.insertAdjacentHTML('beforeend', '<button class="ghost" data-close>关闭</button>');
    };
  }
  window.Town2 = {
    tile: tile, act: act2, after: after,
    panes: { guide: guidePane, gov: govPane, market: marketPane, mine: minePane,
      rank: withHero('pane-rank', 'trophy', '排行', '金币 + 存款 + 存粮 + 地产'), log: withHero('pane-log', 'guide', '动态', '镇上最近的事') },
    mineExtra: function () { return ''; }, bindMine: function () {}
  };
  // 脚本是进小镇后才加载的：加载完把当前数据再渲染一遍
  if (UI.data()) UI.render(UI.data());
})();
