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
  function tabs(id, list, cur) {
    return '<div class="t2-tabs" id="' + id + '">' + list.map(function (t) { return '<button data-tab="' + t[0] + '"' + (t[0] === cur ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') + '</div>';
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
    UI.open('<h3>' + esc(t.by) + ' 要收你的地</h3><p class="sub">出价 ' + gold(t.offer) + ' · 剩 ' + left(t.endsAt) + '，到时自动过户</p>'
      + '<button class="pri" id="rsAcc">接受，到手 ' + gold(Math.round(t.offer * 0.95)) + '</button>'
      + '<button class="ghost" id="rsDef">守住：付 ' + gold(cost) + '，保护 7 天</button>'
      + (ch ? '<button class="ghost" id="rsCh">用商会公款守（公款 ' + gold(ch.fund) + '）</button>' : '')
      + '<button class="ghost" data-close>再想想</button>');
    $('rsAcc').addEventListener('click', function () { if (!confirm('把地卖给 ' + t.by + '？')) return; UI.close(); act('/api/g2/takeover/' + t.id + '/accept', {}); });
    $('rsDef').addEventListener('click', function () { UI.close(); act('/api/g2/takeover/' + t.id + '/defend', {}); });
    var c = $('rsCh');
    if (c) c.addEventListener('click', function () { UI.close(); act('/api/g2/takeover/' + t.id + '/defend', { chamber: true }); });
  }

  /* ================= 公告 + 指南 ================= */
  function guidePane(d, orig) {
    var pane = $('pane-guide');
    if (!pane) return;
    var tab = cur.guide === 'guide' ? 'guide' : 'notice';
    pane.innerHTML = tabs('t2gTabs', [['notice', '公告'], ['guide', '指南']], tab) + '<div id="t2gBody"></div>';
    bindTabs(pane, 't2gTabs', function (t) { setTab('guide', t); });
    var body = $('t2gBody');
    if (tab === 'guide') { orig(d, body); body.insertAdjacentHTML('beforeend', guide2()); return; }
    var G = d.g2 || {}, list = (G.notices || []).slice().sort(function (a, b) { return (b.pinned - a.pinned) || (b.at - a.at); });
    try { localStorage.setItem('jzg-notice-seen', String(Date.now())); } catch (e) {}
    var html = isAdmin() ? '<button class="pri" id="ntNew">发公告</button>' : '';
    html += list.length ? '<div class="t2-list">' + list.map(function (n) {
      return '<div class="t2-note' + (n.pinned ? ' pin' : '') + '"><b>' + (n.pinned ? '<i>置顶</i>' : '') + esc(n.title) + '</b><p>' + esc(n.body) + '</p><span>' + hm(n.at)
        + (isAdmin() ? ' · <a data-pin="' + n.id + '">' + (n.pinned ? '取消置顶' : '置顶') + '</a> · <a data-del="' + n.id + '">删</a>' : '') + '</span></div>';
    }).join('') + '</div>' : '<div class="pane-empty"><b>暂无公告</b></div>';
    body.innerHTML = html + '<button class="ghost" data-close>关闭</button>';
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
      ['税', '铺子收账 10%、集市成交 5%、卖地 5%、加工品卖系统 10%，进镇政府金库。种地不收税。'],
      ['地产', '自己的地可以挂牌卖，也能买街坊挂的地。'],
      ['收购', '住宅以外的地，出估值 1.5 倍以上可以强制收购。公示 24 小时，地主可以接受，或花出价三成守住 7 天。'],
      ['经营', '铺子能进货（3 天收益 ×1.5）、改造用途；2 格以上的地能盖作坊，把菜做成腌萝卜、番茄酱、草莓酱、西瓜汁。'],
      ['大田', '9 格以上的田收成多 25%。'],
      ['卖系统', '每人每天前 2000 照价，到 6000 打七折，再多打四折。集市上卖给人不打折。'],
      ['化肥', '剩余生长时间减半，每茬一次。'],
      ['雇工', '仓库里一键收菜、收账，付一点工钱。也可以招街坊来干，按次给钱。'],
      ['商会', '有 3 家铺子能建，会员铺子收益 +5%，公款能帮会员守地。'],
      ['钱庄', '存钱有日息，利息从金库出，金库没钱就没有。饿死时存款也没了。'],
      ['执法', '罂粟能卖高价，但会被举报：罚款加拘留，拘留期间不能生产。']
    ];
    return '<div class="pane-head" style="margin-top:14px"><h3>2.0 新玩法</h3></div><div class="t2-list">' + rows.map(function (r) {
      return '<div class="t2-row col"><b>' + r[0] + '</b><span>' + r[1] + '</span></div>';
    }).join('') + '</div>';
  }

  /* ================= 镇务：财政、钱庄、商会、执法 ================= */
  function govPane(d) {
    var pane = $('pane-gov');
    if (!pane) return;
    var list = [['money', '财政'], ['bank', '钱庄'], ['chamber', '商会']];
    if (isAdmin()) list.push(['law', '执法']);
    var tab = list.some(function (t) { return t[0] === cur.gov; }) ? cur.gov : 'money';
    if (!UI.state()) tab = 'money';
    pane.innerHTML = tabs('t2vTabs', UI.state() ? list : [['money', '财政']], tab) + '<div id="t2vBody"></div>';
    bindTabs(pane, 't2vTabs', function (t) { setTab('gov', t); });
    var body = $('t2vBody'), G = d.g2 || {};
    ({ money: govMoney, bank: govBank, chamber: govChamber, law: govLaw })[tab](body, G, d);
    body.insertAdjacentHTML('beforeend', '<button class="ghost" data-close>关闭</button>');
  }
  function govMoney(body, G) {
    var T = G.tax || {};
    var html = '<div class="t2-big"><em>镇政府金库</em><b>' + gold(G.treasury || 0) + '</b><span>只花库里有的钱，不印钱</span></div>'
      + '<div class="t2-chips"><i>铺子税 ' + pct(T.shop) + '</i><i>集市 ' + pct(T.market) + '</i><i>卖地 ' + pct(T.estate) + '</i><i>加工品 ' + pct(T.goods) + '</i><i>种地 免税</i></div>';
    var L = G.ledger || [];
    html += '<div class="pane-head"><h3>收支</h3></div>' + (L.length ? '<div class="t2-list">' + L.map(function (l) {
      return '<div class="t2-row"><span>' + esc(l.text) + '<em>' + hm(l.at) + '</em></span><b class="' + (l.amount >= 0 ? 'in' : 'out') + '">' + (l.amount >= 0 ? '+' : '') + gold(l.amount) + '</b></div>';
    }).join('') + '</div>' : '<div class="pane-empty"><b>还没有收支</b></div>');
    body.innerHTML = html;
  }
  function pct(x) { return Math.round((x || 0) * 100) + '%'; }
  function govBank(body, G, d) {
    var M = G.me || {};
    body.innerHTML = '<div class="t2-big"><em>我的存款</em><b>' + gold(M.bank || 0) + '</b><span>日息 ' + ((G.bankRate || 0.001) * 100).toFixed(1) + '%，金库没钱就没利息 · 饿死存款也没了</span></div>'
      + '<label class="fl">金额（身上 ' + gold(d.gold || 0) + '）</label><input class="fi" id="bkA" type="number" min="1">'
      + '<div class="t2-two"><button class="pri" id="bkIn">存入</button><button class="ghost" id="bkOut">取出</button></div>';
    $('bkIn').addEventListener('click', function () { var n = num('bkA'); if (n) act('/api/g2/bank', { op: 'in', amount: n }, 'POST'); });
    $('bkOut').addEventListener('click', function () { var n = num('bkA'); if (n) act('/api/g2/bank', { op: 'out', amount: n }, 'POST'); });
  }
  function govChamber(body, G) {
    var M = G.me || {}, R = G.chamberRule || {}, list = G.chambers || [], mine = list.find(function (c) { return c.mine; });
    var html = '';
    if (mine) {
      html += '<div class="t2-big"><em>' + esc(mine.name) + (mine.lead ? ' · 我是会长' : '') + '</em><b>' + gold(mine.fund) + '</b><span>公款 · 会员铺子收益 +' + pct(R.boost) + '</span></div>'
        + '<div class="t2-chips">' + mine.members.map(function (n) { return '<i>' + esc(n) + '</i>'; }).join('') + '</div>'
        + '<label class="fl">捐给公款</label><div class="t2-two"><input class="fi" id="chD" type="number" min="1"><button class="pri" id="chDo">捐</button></div>';
      if (mine.lead) {
        var us = UI.users().filter(function (u) { return u.id !== me(); });
        html += '<label class="fl">会长操作</label><select class="fi" id="chU">' + us.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('') + '</select>'
          + '<div class="t2-two"><button class="ghost" id="chInv">邀请</button><button class="ghost" id="chKick">请出</button></div>'
          + '<div class="t2-two"><input class="fi" id="chPay" type="number" min="1" placeholder="金额"><button class="ghost" id="chPayGo">发公款</button></div>'
          + '<button class="ghost danger" id="chEnd">解散商会</button>';
      } else html += '<button class="ghost" id="chLeave">退出商会</button>';
    } else {
      var inv = list.filter(function (c) { return c.invited; });
      if (inv.length) html += '<div class="pane-head"><h3>邀请我的</h3></div><div class="t2-list">' + inv.map(function (c) {
        return '<div class="t2-row"><span>' + esc(c.name) + '<em>会长 ' + esc(c.leader) + ' · ' + c.size + ' 人</em></span><button class="t2-btn" data-join="' + c.id + '">加入</button></div>';
      }).join('') + '</div>';
      html += '<div class="t2-big"><em>建商会</em><b>' + gold(R.fee || 5000) + '</b><span>要有 ' + (R.minShops || 3) + ' 家铺子（你有 ' + (M.shops || 0) + ' 家）</span></div>'
        + '<div class="t2-two"><input class="fi" id="chName" maxlength="6" placeholder="商会名"><button class="pri" id="chNew"' + ((M.shops || 0) < (R.minShops || 3) ? ' disabled' : '') + '>建</button></div>';
    }
    if (list.length) html += '<div class="pane-head"><h3>镇上的商会</h3></div><div class="t2-list">' + list.map(function (c) {
      return '<div class="t2-row"><span>' + esc(c.name) + '<em>会长 ' + esc(c.leader) + '</em></span><b>' + c.size + ' 人</b></div>';
    }).join('') + '</div>';
    body.innerHTML = html;
    var CH = function (b) { return act('/api/g2/chamber', b, 'POST'); };
    bind('chDo', function () { var n = num('chD'); if (n) CH({ op: 'donate', amount: n }); });
    bind('chInv', function () { CH({ op: 'invite', to: val('chU') }); });
    bind('chKick', function () { if (confirm('请他出商会？')) CH({ op: 'kick', to: val('chU') }); });
    bind('chPayGo', function () { var n = num('chPay'); if (n) CH({ op: 'pay', to: val('chU'), amount: n }); });
    bind('chEnd', function () { if (confirm('解散商会？公款退给会长。')) CH({ op: 'disband' }); });
    bind('chLeave', function () { if (confirm('退出商会？')) CH({ op: 'leave' }); });
    bind('chNew', function () { var n = val('chName'); if (!n) return UI.toast('起个名字'); if (confirm('花 ' + gold(R.fee || 5000) + ' 建「' + n + '」？')) CH({ op: 'create', name: n }); });
    body.querySelectorAll('[data-join]').forEach(function (b) { b.addEventListener('click', function () { CH({ op: 'join', id: b.getAttribute('data-join') }); }); });
  }
  function bind(id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); }
  function govLaw(body, G) {
    var A = G.admin || {}, us = A.users || [];
    var opts = us.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('');
    var html = '<div class="pane-head"><h3>举报待核实</h3></div>' + ((A.reports || []).length ? '<div class="t2-list">' + A.reports.map(function (r) {
      return '<div class="t2-row"><span>' + esc(r.reporter) + ' 举报 ' + esc(r.target) + '<em>' + hm(r.at) + (r.note ? ' · ' + esc(r.note) : '') + '</em></span>'
        + '<button class="t2-btn" data-rok="' + r.id + '">核实</button><button class="t2-btn ghost" data-rno="' + r.id + '">驳回</button></div>';
    }).join('') + '</div>' : '<div class="pane-empty"><b>没有待核实的举报</b></div>');
    html += '<div class="pane-head"><h3>拘留中</h3></div>' + ((A.detained || []).length ? '<div class="t2-list">' + A.detained.map(function (u) {
      return '<div class="t2-row"><span>' + esc(u.name) + '<em>' + esc(u.reason) + ' · 剩 ' + left(u.until) + '</em></span><button class="t2-btn" data-rel="' + u.id + '">释放</button></div>';
    }).join('') + '</div>' : '<div class="pane-empty"><b>没人被拘留</b></div>');
    html += '<div class="pane-head"><h3>处罚 / 拨款</h3></div><select class="fi" id="lwU">' + opts + '</select>'
      + '<input class="fi" id="lwR" maxlength="40" placeholder="理由（必填，会公示）">'
      + '<div class="t2-two"><input class="fi" id="lwN" type="number" min="1" placeholder="金额 / 小时"><button class="ghost" id="lwFine">罚款</button></div>'
      + '<div class="t2-two"><button class="ghost" id="lwJail">拘留（填小时）</button><button class="pri" id="lwGrant">拨款（金库 ' + gold(G.treasury || 0) + '）</button></div>';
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
    pane.innerHTML = tabs('t2mTabs', [['goods', '货物'], ['estate', '地产' + (nE ? ' ' + nE : '')], ['jobs', '招工' + (nJ ? ' ' + nJ : '')]], tab) + '<div id="t2mBody"></div>';
    bindTabs(pane, 't2mTabs', function (t) { setTab('market', t); });
    var body = $('t2mBody');
    if (tab === 'goods') return orig(d, body);
    if (tab === 'estate') return mktEstate(body, G);
    mktJobs(body, G);
  }
  function mktEstate(body, G) {
    var E = G.estate || [], T = G.takeovers || [];
    var html = '<div class="pane-head"><h3>挂牌的地</h3><span class="ph-hint">卖家交 5% 税</span></div>' + (E.length ? '<div class="t2-list">' + E.map(function (e) {
      var p = UI.plotAt(e.x, e.y) || {};
      return '<div class="t2-row"><span>' + esc(UI.place(p) || '一块地') + (p.n > 1 ? ' · ' + p.n + ' 格' : '') + (p.kind === 'shop' ? ' · ' + esc(p.name || '') : '') + '<em>' + esc(e.seller) + '</em></span>'
        + '<b>' + gold(e.price) + '</b><button class="t2-btn' + (e.mine ? ' ghost' : '') + '" data-e="' + e.id + '" data-x="' + e.x + '" data-y="' + e.y + '">' + (e.mine ? '看' : '买') + '</button></div>';
    }).join('') + '</div>' : '<div class="pane-empty"><b>没人卖地</b>自己的地点「更多」可以挂牌</div>');
    html += '<div class="pane-head"><h3>正在收购</h3></div>' + (T.length ? '<div class="t2-list">' + T.map(function (t) {
      return '<div class="t2-row"><span>' + esc(t.by) + ' 收 ' + esc(t.owner) + ' 的地<em>剩 ' + left(t.endsAt) + '</em></span><b>' + gold(t.offer) + '</b>'
        + (t.mineBy ? '<button class="t2-btn ghost" data-tc="' + t.id + '">撤</button>' : '') + (t.mineOwner ? '<button class="t2-btn" data-tx="' + t.x + '" data-ty="' + t.y + '">应对</button>' : '') + '</div>';
    }).join('') + '</div>' : '<div class="pane-empty"><b>没有收购</b></div>');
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
    if (W.length) html += '<div class="pane-head"><h3>能干的活</h3></div><div class="t2-list">' + W.map(function (w) {
      return '<div class="t2-row"><span>' + esc(w.boss) + (w.kind === 'farm' ? ' 的菜熟了' : ' 的铺子') + '</span><b>+' + w.wage + '</b><button class="t2-btn" data-w="' + w.x + ',' + w.y + '">干</button></div>';
    }).join('') + '</div>';
    html += '<div class="pane-head"><h3>招工</h3><span class="ph-hint">按次给工钱</span></div>' + (J.length ? '<div class="t2-list">' + J.map(function (j) {
      var what = j.kind === 'farm' ? '帮收菜' : '帮收账';
      var btn = j.mineEmployer ? (j.worker ? '<button class="t2-btn ghost" data-jf="' + j.id + '">辞退</button>' : '') + '<button class="t2-btn ghost" data-jd="' + j.id + '">撤</button>'
        : j.mineWorker ? '<button class="t2-btn ghost" data-jq="' + j.id + '">不干了</button>'
          : !j.worker ? '<button class="t2-btn" data-jt="' + j.id + '">接</button>' : '';
      return '<div class="t2-row"><span>' + esc(j.employer) + ' · ' + what + '<em>' + (j.worker ? esc(j.worker) + ' 在干 · ' + j.done + ' 次' : '没人接') + '</em></span><b>' + j.wage + '/次</b>' + btn + '</div>';
    }).join('') + '</div>' : '<div class="pane-empty"><b>没人招工</b></div>');
    html += '<div class="pane-head"><h3>我要招人</h3></div><div class="t2-two"><select class="fi" id="jbK"><option value="farm">帮收菜</option><option value="shop">帮收账</option></select>'
      + '<input class="fi" id="jbW" type="number" min="1" placeholder="每次工钱"></div><button class="pri" id="jbGo">贴招工启事</button>';
    body.innerHTML = html;
    body.querySelectorAll('[data-w]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-w').split(','); act('/api/g2/work', { x: +a[0], y: +a[1] }, 'POST'); }); });
    body.querySelectorAll('[data-jt]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jt') + '/take', {}, 'POST'); }); });
    body.querySelectorAll('[data-jq]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jq') + '/quit', {}, 'POST'); }); });
    body.querySelectorAll('[data-jf]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jf') + '/fire', {}, 'POST'); }); });
    body.querySelectorAll('[data-jd]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/jobs/' + b.getAttribute('data-jd'), null, 'DELETE'); }); });
    bind('jbGo', function () { var w = num('jbW'); if (!w) return UI.toast('填工钱'); act('/api/g2/jobs', { kind: val('jbK'), wage: w }, 'POST'); });
  }

  /* ================= 仓库：经营 ================= */
  function mineExtra(d) {
    var G = d.g2 || {}, M = G.me || {}, H = G.hire || {};
    var ready = (d.plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false && p.crop && p.ready; }).length;
    var html = '<div class="pane-head" style="margin-top:16px"><h3>经营</h3></div><div class="t2-grid">'
      + '<button data-h="harvest"' + (ready ? '' : ' disabled') + '><b>雇工收菜</b><span>' + (ready ? ready + ' 块 · 工钱 ' + ready * (H.harvest || 3) : '没有熟的') + '</span></button>'
      + '<button data-h="collect"><b>雇工收账</b><span>抽 ' + Math.round((H.collectRate || 0.02) * 100) + '%</span></button>'
      + '<button data-h="fert"><b>买化肥</b><span>' + (G.fertPrice || 40) + ' 一袋 · 有 ' + ((d.bag || {}).fert || 0) + '</span></button>'
      + '<button data-h="bank"><b>钱庄</b><span>存款 ' + gold(M.bank || 0) + '</span></button></div>';
    return html;
  }
  function bindMine(pane) {
    pane.querySelectorAll('[data-h]').forEach(function (b) {
      b.addEventListener('click', function () {
        var h = b.getAttribute('data-h');
        if (h === 'fert') return openFertBuy(1);
        if (h === 'bank') { cur.gov = 'bank'; UI.pane('gov'); return; }
        act('/api/g2/hire', { kind: h }, 'POST');
      });
    });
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

  window.Town2 = { tile: tile, act: act2, panes: { guide: guidePane, gov: govPane, market: marketPane }, mineExtra: mineExtra, bindMine: bindMine, after: after };
  // 脚本是进小镇后才加载的：加载完把当前数据再渲染一遍
  if (UI.data()) UI.render(UI.data());
})();
