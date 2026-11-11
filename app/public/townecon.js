/* 荆紫关 2.0 优化界面：行情牌、铺子实时成交和进账飘字、养殖、饭馆吃饭、偷菜和稻草人、码头（打鱼、夜里黑市）、
 * 自动守地、批量种植计划。依赖 index.html 的 window.TownUI 和 town2.js 的组件。
 */
(function () {
  'use strict';
  var UI = window.TownUI;
  if (!UI || !window.Town2) return;
  var K = window.Town2.ui, esc = UI.esc, gold = UI.gold;
  function $(id) { return document.getElementById(id); }
  function D() { return UI.data() || {}; }
  function E() { return D().econ || {}; }
  function G() { return D().g2 || {}; }
  function cfg() { return D().cfg || {}; }
  function me() { return UI.me(); }
  function xy(p) { return { x: p.ax != null ? p.ax : p.x, y: p.ay != null ? p.ay : p.y }; }
  function bind(id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); }
  function call(path, body) {
    return UI.api(path, body, 'POST').then(function (r) { if (r.town) UI.render(r.town); if (r.msg) UI.toast(r.msg); return r; })
      .catch(function (e) { UI.toast(e.message); throw e; });
  }
  function itemName(k) { var it = (E().items || {})[k]; if (it) return it.name; var c = cfg(); return ((c.crops || {})[k] || (c.goods || {})[k] || {}).name || k; }
  // 行情价：批发价，铺子零售在上面加价；没有行情的（化肥）用原价
  function price(k) {
    var it = (E().items || {})[k];
    if (it) return it.P;
    var c = cfg(); var x = (c.crops || {})[k] || (c.goods || {})[k];
    return x ? x.sell : 0;
  }
  function itemOf(k) { return ((cfg().items || {})[k]) || ((E().items || {})[k]) || {}; }
  function bu(k) { return itemOf(k).bu || '个'; }
  function su(k) { return itemOf(k).unit || '份'; }
  function hm(ts) { var d = new Date(ts); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function ago(ts) { var s = Math.max(0, Math.round((Date.now() - ts) / 1000)); return s < 60 ? '刚刚' : s < 3600 ? Math.floor(s / 60) + ' 分钟前' : hm(ts); }
  function left(ts) { var ms = ts - Date.now(); return ms <= 0 ? '好了' : UI.span(ms); }
  function bjHour() { return new Date(Date.now() + 8 * 3600000).getUTCHours(); }
  function chg(c) {
    if (!c) return '<i class="ec-chg flat">—</i>';
    return '<i class="ec-chg ' + (c > 0 ? 'up' : 'down') + '">' + (c > 0 ? '▲' : '▼') + Math.abs(c).toFixed(c >= 10 || c <= -10 ? 0 : 1) + '%</i>';
  }

  /* ================= 行情牌 ================= */
  var GROUPS = [
    ['菜', ['radish', 'tomato', 'corn', 'berry', 'melon', 'chrys']],
    ['蛋肉鱼', ['egg', 'pork', 'fish']],
    ['加工品', ['pickle', 'ketchup', 'jam', 'juice', 'lafish', 'lapork']],
    ['专卖', ['tobacco']]
  ];
  function eventHTML() {
    var ev = E().event;
    if (!ev) return '';
    return '<div class="ec-event"><i>' + esc(ev.name) + '</i><b>' + esc(ev.text) + '</b>' + (ev.k ? K.ic(ev.k) : '') + '</div>';
  }
  function boardHTML(compact) {
    var e = E(), I = e.items || {}, html = eventHTML();
    var gr = e.growth || 0;
    html += '<div class="ec-pop">'
      + '<div>' + K.ic('people') + '<span><em>常住 · 上限 ' + gold(e.cap || 0) + '</em><b>' + gold(e.N || 0) + ' 人' + (gr ? '<i class="ec-chg ' + (gr > 0 ? 'up' : 'down') + '">' + (gr > 0 ? '+' : '') + gr + '%</i>' : '') + '</b></span></div>'
      + '<div>' + K.ic('bus') + '<span><em>今天游客</em><b>' + gold(e.T || 0) + '</b></span></div>'
      + '<div>' + K.ic('bowl') + '<span><em>买得到吃的</em><b class="' + (((e.sat || {}).basic || 0) < 70 ? 'out' : 'in') + '">' + ((e.sat || {}).basic || 0) + '%</b></span></div></div>'
      + (compact ? '' : '<div class="ec-pop ec-macro">'
        + '<div>' + K.ic('coin') + '<span><em>物价指数</em><b>×' + (e.cpi || 1).toFixed(3) + '</b></span></div>'
        + '<div>' + K.ic('buy') + '<span><em>地价</em><b>×' + (e.land || 1).toFixed(2) + '</b></span></div>'
        + '<div>' + K.ic('collect') + '<span><em>全镇的钱</em><b>' + gold(e.money || 0) + '</b></span></div></div>'
        + '<p class="sub">小镇吃得饱、买得到，人口每天最多涨 3%，住处（瓦房、院落）越多上限越高；人多了地价跟着涨。全镇的钱越多物价越高（开平方，每天最多涨 0.3%），种子、房子、工钱、开支、商品基准价都跟着走</p>');
    GROUPS.forEach(function (g) {
      var ks = g[1].filter(function (k) { return I[k]; });
      if (!ks.length) return;
      html += '<div class="ec-grp"><h4>' + g[0] + '</h4><div class="ec-rows">' + ks.map(function (k) {
        var it = I[k], pct = Math.max(4, Math.min(100, Math.round(it.P / (it.P0 * 2.2) * 100))), mid = Math.round(1 / 2.2 * 100);
        return '<div class="ec-row">' + K.ic(k) + '<span class="ec-n"><b>' + esc(it.name) + '<i class="ec-bu">/' + bu(k) + '</i>' + (it.glut ? '<i class="bag-glut">过剩 ' + it.days + ' 天</i>' : '') + '</b><em>原价 ' + it.P0 + (compact ? '' : ' · 出口 ' + (UI.expPrice ? UI.expPrice(k) : it.station) + (it.imp ? ' · 进口 ' + it.imp : '')) + '</em></span>'
          + '<span class="ec-bar"><i style="width:' + pct + '%"></i><b style="left:' + mid + '%"></b></span>'
          + '<span class="ec-p"><b>' + it.P + '</b>' + chg(it.chg) + '</span></div>';
      }).join('') + '</div></div>';
    });
    return html;
  }
  // 风尚（咖啡、花）和各条街的热度
  function trendHTML() {
    var e = E(), ta = e.taste || {}, H = e.heat || {};
    var ds = Object.keys(H).sort(function (a, b) { return H[b] - H[a]; });
    var html = '<div class="ec-grp"><h4>风尚</h4><div class="ec-trend">'
      + [['cafe', '喝咖啡', 'cafe'], ['flower', '买花', 'flower']].map(function (t) {
        var v = ta[t[0]] || 1;
        return '<div>' + K.ic(t[2]) + '<span><b>' + t[1] + '</b><em>' + (v > 1.005 ? '比开镇时多 ' + Math.round((v - 1) * 100) + '%' : '刚起步') + '</em></span></div>';
      }).join('') + '</div><p class="sub">小镇越热闹，越常有人把咖啡馆、花会传出去，喝咖啡、买花的人一点点变多</p></div>';
    if (ds.length) html += '<div class="ec-grp"><h4>街上热度</h4><div class="ec-rows">' + ds.map(function (d) {
      var v = H[d], pct = Math.max(4, Math.min(100, Math.round((v - 0.75) / 0.6 * 100)));
      return '<div class="ec-row"><span class="ec-n"><b>' + esc(d) + '</b><em>' + (v > 1.02 ? '热闹' : v < 0.98 ? '冷清' : '平常') + '</em></span><span class="ec-bar heat"><i style="width:' + pct + '%"></i><b style="left:' + Math.round(0.25 / 0.6 * 100) + '%"></b></span><span class="ec-p"><b>×' + v.toFixed(2) + '</b></span></div>';
    }).join('') + '</div></div>';
    return html;
  }
  // 小走势图（近几天），数据从旧到新
  function spark(vals, w, h, cls) {
    vals = (vals || []).filter(function (v) { return v != null && !isNaN(v); });
    if (vals.length < 2) return '<svg class="spk" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '"></svg>';
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), rg = mx - mn || 1;
    var pts = vals.map(function (v, i) { return (i * (w - 4) / (vals.length - 1) + 2).toFixed(1) + ',' + (h - 3 - (v - mn) / rg * (h - 6)).toFixed(1); });
    var up = vals[vals.length - 1] >= vals[0];
    return '<svg class="spk ' + (cls || (up ? 'up' : 'down')) + '" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '"><polyline points="' + pts.join(' ') + '"/><circle cx="' + pts[pts.length - 1].split(',')[0] + '" cy="' + pts[pts.length - 1].split(',')[1] + '" r="2.2"/></svg>';
  }
  function pct(v) { return (v > 0 ? '+' : '') + (Math.round(v * 10) / 10) + '%'; }
  var boardTab = 'all';
  function openBoard(tab) {
    if (tab) boardTab = tab;
    var e = E(), H = (e.hist || []).slice().reverse();   // 旧 → 新
    var tabsH = '<div class="t2-tabs bd-tabs">' + [['all', '总览'], ['goods', '商品'], ['shops', '店铺'], ['area', '街区']].map(function (t) { return '<button data-bt="' + t[0] + '" class="' + (boardTab === t[0] ? 'on' : '') + '"><span>' + t[1] + '</span></button>'; }).join('') + '</div>';
    var html = '<h3>' + K.ic('chart') + ' 行情牌</h3>' + tabsH + '<div id="bdBody">' + ({ all: boardAll, goods: boardGoods, shops: boardShops, area: boardArea })[boardTab](e, H) + '</div><button class="ghost" data-close>关闭</button>';
    UI.open(html);
    var sh = UI.sheet();
    sh.querySelectorAll('[data-bt]').forEach(function (b) { b.addEventListener('click', function () { openBoard(b.getAttribute('data-bt')); }); });
    sh.querySelectorAll('[data-bg]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.preventDefault(); var a = b.getAttribute('data-bg').split(','); var p = UI.plotAt(+a[0], +a[1]); UI.close(); if (p) UI.focus(p); }); });
  }
  // 总览：小镇体量、价格水平、钱的两条线、走势
  function boardAll(e, H) {
    var f = e.flow || {}, gr = e.growth || 0, last = H[H.length - 1] || {};
    var kpi = function (ic, name, val, sub, sp) { return '<div class="bd-kpi">' + K.ic(ic) + '<span><em>' + name + '</em><b>' + val + '</b><i>' + (sub || '') + '</i></span>' + (sp || '') + '</div>'; };
    var html = eventHTML() + '<div class="bd-kpis">'
      + kpi('people', '常住人口', gold(e.N || 0), '上限 ' + gold(e.cap || 0) + (gr ? ' · ' + pct(gr) : ''), spark(H.map(function (h) { return h.N; }), 54, 22))
      + kpi('bus', '今日游客', gold(e.T || 0), '吃得饱 ' + ((e.sat || {}).basic || 0) + '%', spark(H.map(function (h) { return h.T; }), 54, 22))
      + kpi('coin', '物价指数', '×' + (e.cpi || 1).toFixed(3), '人均的钱越多越高', spark(H.map(function (h) { return h.cpi; }), 54, 22))
      + kpi('buy', '地价', '×' + (e.land || 1).toFixed(2), '核心涨得多，偏僻涨得少', spark(H.map(function (h) { return h.land; }), 54, 22))
      + kpi('collect', '全镇的钱', gold(e.money || 0), '金币 + 存款 + 金库', spark(H.map(function (h) { return h.money; }), 54, 22))
      + kpi('chart', '昨日成交', gold(last.sold || 0), 'NPC 在铺子里花的', spark(H.map(function (h) { return h.sold; }), 54, 22))
      + '</div>';
    // 两条线
    var outerIn = (f.npc || 0) + (f.exp || 0), mx = Math.max(1, outerIn, f.sink || 0, f.inner || 0, f.tax || 0);
    var bar = function (name, v, cls, tip) { return '<div class="bd-flow"><span>' + name + '<em>' + tip + '</em></span><i class="' + cls + '"><i style="width:' + Math.max(2, Math.round(v / mx * 100)) + '%"></i></i><b>' + gold(Math.round(v)) + '</b></div>'; };
    html += '<div class="bd-card"><h4>今天钱怎么流 <span>外循环：镇外 ↔ 小镇 · 内循环：玩家之间</span></h4>'
      + bar('NPC 消费', f.npc || 0, 'in', '外 → 铺子') + bar('出口', f.exp || 0, 'in', '外 → 卖货的人')
      + bar('花到镇外', f.sink || 0, 'out', '种子·工钱·开支·进口')
      + bar('玩家之间', f.inner || 0, 'mid', '进店·集市·地产') + bar('税', f.tax || 0, 'gov', '进镇政府金库')
      + '<p class="bd-net">外循环净流入 <b class="' + (outerIn - (f.sink || 0) >= 0 ? 'in' : 'out') + '">' + (outerIn - (f.sink || 0) >= 0 ? '+' : '−') + gold(Math.abs(Math.round(outerIn - (f.sink || 0)))) + '</b>，小镇今天' + (outerIn >= (f.sink || 0) ? '变富' : '在出血') + '</p></div>';
    // 风尚
    var ta = e.taste || {};
    html += '<details class="sm-item"><summary>' + K.ic('cafe') + '<span><b>风尚</b><em>喝咖啡 ' + pct(((ta.cafe || 1) - 1) * 100) + ' · 买花 ' + pct(((ta.flower || 1) - 1) * 100) + '</em></span><i class="sm-arr"></i></summary><p class="sub" style="padding:0 12px 10px">随机事件「网红打卡」「花会」让这两样消费长期变多，上限随人口涨</p></details>';
    return html;
  }
  // 商品：一行一样，点开看细节
  function boardGoods(e, H) {
    var I = e.items || {}, html = '';
    GROUPS.forEach(function (g) {
      var ks = g[1].filter(function (k) { return I[k]; });
      if (!ks.length) return;
      html += '<h4 class="bk-h">' + g[0] + '</h4><div class="sm-list">' + ks.map(function (k) {
        var it = I[k], series = H.map(function (h) { return (h.P || {})[k]; }).concat([it.P]);
        return '<details class="sm-item"><summary>' + K.ic(k) + '<span><b>' + esc(it.name) + '<i class="ec-bu">/' + bu(k) + '</i>' + (it.glut ? '<i class="bag-glut">过剩</i>' : '') + '</b><em>原价 ' + it.P0 + (it.days != null ? ' · 存货够 ' + (it.days >= 10 ? Math.round(it.days) : it.days) + ' 天' : '') + '</em></span>'
          + spark(series, 46, 20) + '<span class="sm-px"><b>' + it.P + '</b>' + chg(it.chg) + '</span><i class="sm-arr"></i></summary>'
          + '<div class="bd-detail"><div><em>出口</em><b>' + (it.station ? (UI.expPrice ? UI.expPrice(k) : it.station) : '—') + '</b></div><div><em>进口</em><b>' + (it.imp || '—') + '</b></div><div><em>零卖一' + (it.unit || '份') + '</em><b>' + Math.max(1, Math.round(it.P / (it.serv || 1) * 1.5)) + '</b></div></div></details>';
      }).join('') + '</div>';
    });
    return html;
  }
  // 店铺：全镇铺子今天卖得怎么样
  function boardShops() {
    var D0 = D(), U = ((D0.biz || {}).uses) || {}, TR = (window.TownBiz || {}).TRADE || {};
    var L = (D0.plots || []).filter(function (p) { return p.anchor !== false && p.owner && p.kind === 'shop' && !p.residential && !p.ranch && p.shop !== 'workshop'; });
    if (!L.length) return K.empty('还没有铺子');
    var byType = {};
    L.forEach(function (p) { (byType[p.shop] = byType[p.shop] || []).push(p); });
    return '<p class="sub">按生意红火程度排；点一家定位到地图</p>' + Object.keys(byType).map(function (t) {
      var A = byType[t].sort(function (a, b) { var o = { hot: 0, ok: 1, cold: 2 }; return (o[a.trade] || 1) - (o[b.trade] || 1) || (b.shelfN || 0) - (a.shelfN || 0); });
      var hot = A.filter(function (p) { return p.trade === 'hot'; }).length;
      return '<details class="sm-item"' + (Object.keys(byType).length <= 2 ? ' open' : '') + '><summary>' + K.ic((window.TownBiz && TownBiz.USE_ICON[t]) || 'grocery') + '<span><b>' + esc((U[t] || {}).name || t) + '</b><em>' + A.length + ' 家' + (hot ? ' · ' + hot + ' 家红火' : '') + ' · 货架 ' + Math.round(100 * A.reduce(function (x, p) { return x + (p.shelfN || 0); }, 0) / Math.max(1, A.reduce(function (x, p) { return x + (p.shelfCap || 0); }, 0))) + '% 满</em></span><i class="sm-arr"></i></summary><div class="sm-shops">' + A.map(function (p) {
        var tr = TR[p.trade] || ['', 'ok'];
        return '<a class="sm-shop bd-shop" data-bg="' + p.x + ',' + p.y + '"><span><b>' + esc(p.title || p.name) + (p.owner === me() ? ' · 我的' : '') + '</b><em>' + esc(p.ownerName || '') + ' · ' + esc(UI.place(p)) + ' · 货架 ' + (p.shelfN || 0) + '/' + (p.shelfCap || 0) + '</em></span><i class="bz-dot ' + tr[1] + '">' + (tr[0] || '').slice(2) + '</i></a>';
      }).join('') + '</div></details>';
    }).join('');
  }
  // 街区：热度
  function boardArea(e) {
    var Hh = e.heat || {}, ds = Object.keys(Hh).sort(function (a, b) { return Hh[b] - Hh[a]; });
    if (!ds.length) return K.empty('街区热度明天出来', '每天换天时更新一次');
    return '<p class="sub">热度影响这条街铺子的客流；每天随机走，事件推一把</p><div class="ec-rows">' + ds.map(function (d) {
      var v = Hh[d], w = Math.max(4, Math.min(100, Math.round((v - 0.75) / 0.6 * 100)));
      return '<div class="ec-row"><span class="ec-n"><b>' + esc(d) + '</b><em>' + (v > 1.02 ? '热闹' : v < 0.98 ? '冷清' : '平常') + '</em></span><span class="ec-bar heat"><i style="width:' + w + '%"></i><b style="left:42%"></b></span><span class="ec-p"><b>×' + v.toFixed(2) + '</b></span></div>';
    }).join('') + '</div>';
  }
  /* ================= 铺子：实时成交 ================= */
  function salesHTML(p, mine) {
    var S = (p.sales || []).slice().sort(function (a, b) { return b.t - a.t; }).slice(0, 8);
    var tdy = p.today || {};
    var head = '<div class="ec-live"><i class="ec-dot' + (S.length && Date.now() - S[0].t < 5 * 60000 ? ' on' : '') + '"></i><b>' + (S.length ? '最近 15 分钟卖了 ' + S.reduce(function (a, s) { return a + s.n; }, 0) + ' 份' : '这会儿没客人') + '</b>'
      + (mine && tdy.n ? '<span>今天 ' + tdy.n + ' 份 · ' + gold(tdy.rev || 0) + '</span>' : '') + '</div>';
    if (!S.length) return head;
    return head + '<div class="ec-feed">' + S.map(function (s) {
      return '<div>' + K.ic(s.k === 'room' ? 'inn' : s.k) + '<span>' + (s.k === 'room' ? '一间客房' : esc(itemName(s.k)) + ' ' + s.n + ' ' + su(s.k)) + '</span><em>' + ago(s.t) + '</em>' + (mine && s.g != null ? '<b>+' + gold(s.g) + '</b>' : '') + '</div>';
    }).join('') + '</div>';
  }
  // 每次刷新：自己铺子有新成交，地图上飘个金币
  var seen = null;
  function popSales(d) {
    var mine = (d.plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false && p.kind === 'shop' && p.sales && p.sales.length; });
    var first = seen === null;
    if (first) seen = {};
    var delay = 0;
    mine.forEach(function (p) {
      var key = p.x + ',' + p.y, last = seen[key] || 0, fresh = p.sales.filter(function (s) { return s.t > last && s.t <= Date.now(); });
      seen[key] = Math.max(last, p.sales.reduce(function (a, s) { return Math.max(a, s.t); }, 0));
      if (first || !fresh.length) return;
      var g = fresh.reduce(function (a, s) { return a + (s.g || 0); }, 0);
      if (g > 0 && UI.fx) { UI.fx('+' + gold(g), p.x, p.y, 'coin', delay); delay += 220; }
    });
  }

  /* ================= 养殖：鸡舍、猪圈、鱼塘 ================= */
  var RANCH_IC = { coop: 'coop', pigpen: 'pigpen', pond: 'pond' };
  function openRanch(p) {
    var r = p.ranch || {}, at = xy(p), bag = D().bag || {}, now = Date.now();
    var U = (((D().biz || {}).uses) || {})[p.shop] || {};
    var state = !r.readyAt ? 'idle' : r.readyAt <= now ? 'ready' : 'grow';
    var html = '<div class="bz-head">' + K.ic(RANCH_IC[p.shop] || 'coop', 'xl') + '<div><b>' + esc(p.title || U.name || p.name) + '</b><span>' + (p.n || 1) + ' 格 · ' + esc(UI.place(p)) + ' · 开支 ' + gold(p.upkeep || 0) + '/天</span></div>'
      + '<button class="bz-pen" id="rnRen" aria-label="改名">' + K.ic('rename') + '</button></div>';
    html += '<div class="ec-ranch ' + state + '"><div class="ec-r-ico">' + K.ic(r.out, 'xl') + '</div><div><b>'
      + (state === 'idle' ? '空着，喂上一茬' : state === 'ready' ? '出栏了：' + r.n + ' ' + bu(r.out) + esc(itemName(r.out)) : '在长：' + left(r.readyAt) + '后出 ' + r.n + ' ' + bu(r.out) + esc(itemName(r.out))) + '</b>'
      + '<span>一茬 ' + r.hours + ' 小时 · 吃 ' + r.feed + ' ' + bu('corn') + '玉米' + (r.fry ? ' + 鱼苗 ' + gold(r.fry) : '') + ' · 行情 ' + price(r.out) + '/' + bu(r.out) + '</span>'
      + (state === 'grow' ? '<div class="tc-bar"><i style="width:' + Math.max(4, Math.round((1 - (r.readyAt - now) / (r.hours * 3600000)) * 100)) + '%"></i></div>' : '') + '</div></div>';
    if (state === 'ready') html += '<button class="pri" id="rnGet">' + K.ic('harvest') + ' 收' + esc(itemName(r.out)) + '</button>';
    if (state === 'idle') {
      var lack = (bag.corn || 0) < r.feed;
      html += '<button class="pri" id="rnFeed"' + (lack ? ' disabled' : '') + '>' + K.ic('corn') + ' 喂 ' + r.feed + ' ' + bu('corn') + '玉米' + (r.fry ? '、放鱼苗' : '') + '<small>仓库有 ' + (bag.corn || 0) + ' ' + bu('corn') + '</small></button>';
      if (lack) html += '<p class="sub warn">玉米不够：种玉米（1 小时熟），或者去集市买、签供货合同</p>';
    }
    html += '<p class="sub">雇了农工会自动喂、自动收' + (p.shop !== 'pond' ? '；鸡、猪的粪攒成化肥放进仓库' : '') + '</p>'
      + '<div class="bz-acts"><button data-ra="convert">' + K.ic('build') + '<span>改造</span></button><button data-ra="estate">' + K.ic('buy') + '<span>' + (p.forSale ? '改价' : '挂牌') + '</span></button><button data-ra="demolish" class="danger">' + K.ic('demolish') + '<span>拆掉</span></button></div>'
      + '<button class="ghost" data-close>关闭</button>';
    UI.open(html);
    var back = function () { setTimeout(function () { var q = UI.plotAt(p.x, p.y); if (q) openRanch(q); }, 0); };
    bind('rnGet', function () { call('/api/biz/ranch', { x: at.x, y: at.y, op: 'collect' }).then(back); });
    bind('rnFeed', function () { call('/api/biz/ranch', { x: at.x, y: at.y, op: 'feed' }).then(back); });
    bind('rnRen', function () { UI.close(); UI.rename && UI.rename(p); });
    UI.sheet().querySelectorAll('[data-ra]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-ra');
        if (a === 'estate') return window.Town2.estate(p);
        if (a === 'convert' && window.TownBiz && TownBiz.convert) return TownBiz.convert(p);
        if (a === 'demolish') { if (!confirm('拆掉' + esc(U.name || '') + '？没出栏的不退。')) return; UI.close(); UI.act('/api/world/demolish', at); }
      });
    });
  }

  /* ================= 饭馆：进去吃一顿 ================= */
  function eatHTML(p) {
    if (p.shop !== 'diner' || !(p.shelfN > 0)) return '';
    var h = (D().stats || {}).hunger;
    return '<button class="pri" id="ecEat"' + (h >= 100 ? ' disabled' : '') + '>' + K.ic('eat') + ' 进去吃一顿<small>' + (h >= 100 ? '已经很饱了' : '饱食 ' + h + '，钱给店家') + '</small></button>';
  }
  function bindEat(p) { bind('ecEat', function () { var at = xy(p); UI.close(); call('/api/biz/eat', at); }); }

  /* ================= 偷菜 / 稻草人 ================= */
  function stealInfo(p) {
    var S = G().steal || {}, now = Date.now();
    if (!p || !p.owner || p.owner === me() || p.kind === 'shop' || !p.crop || !p.ready) return null;
    if (p.scarecrow) return { no: '立着稻草人' };
    if (!p.readyAt || now - p.readyAt < (S.after || 3600000)) return { no: '刚熟，主人还会来收', at: (p.readyAt || now) + (S.after || 3600000) };
    if ((p.n || 1) < 4) return { no: '地太小' };
    if ((p.stolenBy || 0) >= (S.perCrop || 2)) return { no: '这茬摘过两回了' };
    if ((((G().me || {}).today) || {}).steal >= (S.perDay || 10)) return { no: '今天摘够了' };
    return { ok: true };
  }
  function steal(p) {
    var at = xy(p);
    if (!confirm('顺手摘' + p.ownerName + '家的' + (p.name || '菜') + '？\n熟透一小时没收的菜能摘一成，镇上会知道是你摘的。')) return;
    call('/api/g2/steal', at);
  }
  function scarecrow(p) {
    var S = G().steal || {}, at = xy(p);
    if (!confirm('立个稻草人？' + gold(S.scarecrow || 60) + '，护 ' + (S.scareDays || 3) + ' 天，街坊摘不了你的菜。')) return;
    call('/api/g2/scarecrow', at);
  }

  /* ================= 码头：打鱼、夜里黑市 ================= */
  function openDock() {
    var F = G().fishing || {}, M = G().me || {}, C = G().contra || {}, h = bjHour(), night = h >= (C.from || 20) || h < (C.to || 5);
    var bag = D().bag || {}, trips = (M.today || {}).trips || 0, river = G().river || 0;
    var html = '<h3>' + K.ic('dock') + ' 码头</h3><p class="sub">丹江边上的老码头：白天租船下江打鱼，晚上 ' + (C.from || 20) + ' 点以后有人收私烟</p>';
    // 打鱼
    var boat;
    if (M.trip) boat = '<div class="ec-ranch grow"><div class="ec-r-ico">' + K.ic('boat', 'xl') + '</div><div><b>船在江上，' + left(M.trip.back) + '后回来</b><span>回来自动把鱼放进仓库</span></div></div>';
    else boat = '<div class="ec-ranch idle"><div class="ec-r-ico">' + K.ic('boat', 'xl') + '</div><div><b>租船下江</b><span>' + gold(F.cost || 30) + ' 一趟 · 一小时回来 · 打 0–' + (F.max || 4) + ' 条 · 鱼行情 ' + price('fish') + '/条</span><span>今天你出了 ' + trips + '/' + (F.perDay || 3) + ' 趟 · 全镇打了 ' + river + '/' + (F.townCap || 40) + ' 条</span></div></div>'
      + '<button class="pri" id="dkFish"' + (trips >= (F.perDay || 3) || river >= (F.townCap || 40) ? ' disabled' : '') + '>' + K.ic('fish') + ' 租船打鱼，' + gold(F.cost || 30) + '</button>';
    if (M.tripLast && Date.now() - M.tripLast.at < 3 * 3600000) boat += '<p class="sub">上一趟（' + hm(M.tripLast.at) + '）打回 ' + M.tripLast.n + ' 条</p>';
    html += boat;
    // 黑市
    html += '<div class="ec-black' + (night ? ' on' : '') + '">' + K.ic('moon') + '<div><b>' + (night ? '夜市开着' : '夜市还没开') + '</b><span>'
      + (night ? '私烟约 ' + gold(C.price || 600) + ' 一包，今晚还收 ' + Math.max(0, G().blackLeft == null ? (C.nightCap || 30) : G().blackLeft) + ' 包 · 每次有 ' + Math.round((C.catch || 0.08) * 100) + '% 被当场抓' : '晚上 ' + (C.from || 20) + ' 点到早上 ' + (C.to || 5) + ' 点') + '</span></div></div>';
    if (night && bag.smokes) html += '<div class="t2-two"><input class="fi" id="dkN" type="number" min="1" max="' + bag.smokes + '" value="' + bag.smokes + '" inputmode="numeric"><button class="ghost danger" id="dkBlack">偷偷卖掉</button></div>'
      + '<p class="sub warn">违法：被稽查抓到，没收、罚 30%（至少 500）、拘留 ' + (C.hours || 4) + ' 小时、作坊查封</p>';
    html += '<button class="ghost" data-close>关闭</button>';
    UI.open(html);
    bind('dkFish', function () { call('/api/g2/fish', {}).then(function () { setTimeout(openDock, 0); }); });
    bind('dkBlack', function () { var n = Math.floor(Number($('dkN').value) || 0); if (!n) return; if (!confirm('卖 ' + n + ' 包私烟？这是违法的。')) return; UI.close(); call('/api/g2/black', { qty: n }); });
  }

  /* ================= 自动守地 ================= */
  function openAutoDefend() {
    var A = (G().me || {}).autoDefend || {}, R = G().takeoverRule || {};
    var html = '<h3>' + K.ic('lock') + ' 自动守地</h3><p class="sub">有人强制收购你的地，钱够就自动冻结守住，不用守着手机。冻结的钱不花，到期原数退回；守住了还能拿到出价 ' + Math.round((R.feeToOwner || 0.03) * 100) + '% 的补偿</p>'
      + '<label class="t2-sw"><span><b>开启</b><em>冻结比例按 7 天内被收的次数：' + (R.ladder || [0.2, 0.35, 0.5]).map(function (x) { return Math.round(x * 100) + '%'; }).join(' → ') + '</em></span><input type="checkbox" id="adOn"' + (A.on ? ' checked' : '') + '><i></i></label>'
      + '<label class="fl">一次最多冻结</label><input class="fi" id="adMax" type="number" min="0" value="' + (A.max || 5000) + '" inputmode="numeric">'
      + '<label class="t2-sw"><span><b>身上不够动用存款</b><em>钱庄的钱也拿来冻结</em></span><input type="checkbox" id="adBank"' + (A.bank ? ' checked' : '') + '><i></i></label>'
      + '<button class="pri" id="adGo">保存</button><button class="ghost" data-close>取消</button>';
    UI.open(html);
    bind('adGo', function () { var b = { on: $('adOn').checked, max: Math.floor(Number($('adMax').value) || 0), bank: $('adBank').checked }; UI.close(); call('/api/g2/autodefend', b); });
  }

  /* ================= 批量种植计划 ================= */
  var PLAN_NAME = { auto: '跟行情种', same: '原样补种', none: '收完空着' };
  function planName(k) { return PLAN_NAME[k] || ('种' + itemName(k)); }
  var FERT_NAME = { off: '不施肥', have: '有化肥就施', buy: '没化肥就买来施' };
  function openPlan(pre) {
    var farms = (D().plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false && p.kind !== 'shop'; });
    if (!farms.length) return UI.toast('还没有田');
    var sel = {}, plan = 'keep', fert = 'keep', filt = 'all';
    (pre || []).forEach(function (p) { sel[p.x + ',' + p.y] = 1; });
    if (!pre || !pre.length) farms.forEach(function (p) { sel[p.x + ',' + p.y] = 1; });
    var M = (D().biz || {}).me || {}, hands = (M.staff || []).filter(function (s) { return s.role === 'farm'; }).length, gpref = (M.prefs || {}).fert;
    var crops = cfg().crops || {}, SR = G().steal || {};
    var FILT = [['all', '全部'], ['idle', '空着的'], ['grow', '在长的'], ['ready', '熟了的'], ['nofert', '没施肥的']];
    function fertOf(p) { return p.pfert || (gpref ? 'have' : 'off'); }
    function passes(p) { return filt === 'all' || (filt === 'idle' && !p.crop) || (filt === 'grow' && p.crop && !p.ready) || (filt === 'ready' && p.ready) || (filt === 'nofert' && p.crop && !p.ready && !p.fert); }
    function draw() {
      var shown = farms.filter(passes);
      var n = Object.keys(sel).length, chosen = farms.filter(function (p) { return sel[p.x + ',' + p.y]; });
      var cells = chosen.reduce(function (a, p) { return a + (p.n || 1); }, 0);
      var needFert = chosen.filter(function (p) { return p.crop && !p.ready && !p.fert; }).reduce(function (a, p) { return a + (p.n || 1); }, 0);
      var bigNoScare = chosen.filter(function (p) { return (p.n || 1) >= 4 && !p.scarecrow; });
      var opts = ['keep', 'auto', 'same'].concat(Object.keys(crops).filter(function (k) { return !crops[k].hidden; }), ['none']);
      var html = '<h3>' + K.ic('plan') + ' 种植计划</h3><p class="sub keep">' + (hands ? hands + ' 个农工，能管 ' + hands * 8 + ' 块地' : '还没雇农工，计划先存着') + '</p>'
        + '<div class="gr-filters">' + FILT.map(function (f) { var c = farms.filter(function (p) { var o = filt; filt = f[0]; var r = passes(p); filt = o; return r; }).length; return '<button data-pf="' + f[0] + '" class="' + (filt === f[0] ? 'on' : '') + '"' + (c ? '' : ' disabled') + '>' + f[1] + '<em>' + c + '</em></button>'; }).join('') + '</div>'
        + '<div class="t2-sec"><b>选了 ' + n + ' 块 · ' + cells + ' 格</b><span><button class="t2-link" id="plAll">全选</button> <button class="t2-link" id="plNone">清空</button></span></div>'
        + '<div class="ec-plots">' + shown.map(function (p) {
          var k = p.x + ',' + p.y, on = !!sel[k], fm = fertOf(p);
          return '<button data-pk="' + k + '" class="' + (on ? 'on' : '') + '">' + K.ic(p.crop || 'soil') + '<span><b>' + esc(p.title || (p.crop ? p.name : '空地')) + '</b><em>' + (p.n || 1) + ' 格 · ' + esc(p.plan ? planName(p.plan) : '原样补种') + (fm !== 'off' ? ' · ' + (p.fert ? '已施肥' : FERT_NAME[fm]) : '') + (p.scarecrow ? ' · 稻草人' : '') + '</em></span><i></i></button>';
        }).join('') + '</div>'
        + '<div class="t2-sec"><b>收完种什么</b></div><div class="ec-opts">' + opts.map(function (k) {
          var c = crops[k], it = (E().items || {})[k] || {};
          var sub = k === 'keep' || k === 'auto' || k === 'same' || k === 'none' ? '' : (it.glut ? '过剩 · ' : '') + price(k) + ' · ' + UI.span(c.grow);
          return '<button data-po="' + k + '" class="' + (plan === k ? 'on' : '') + (it.glut ? ' warn' : '') + '">' + K.ic(k === 'keep' ? 'lock' : k === 'auto' ? 'chart' : k === 'same' ? 'plant' : k === 'none' ? 'soil' : k) + '<b>' + esc(k === 'keep' ? '不改' : k === 'auto' ? '挑赚钱的' : k === 'none' ? '不再种' : planName(k).replace(/^种/, '')) + '</b>' + (sub ? '<em>' + esc(sub) + '</em>' : '') + '</button>';
        }).join('') + '</div>'
        + '<div class="t2-sec"><b>施肥 · 快一半，一格一袋</b></div><div class="bz-seg">' + [['keep', '不改'], ['off', '不施'], ['have', '有就施'], ['buy', '没有就买']].map(function (o) {
          return '<button data-pz="' + o[0] + '" class="' + (fert === o[0] ? 'on' : '') + '"><b>' + o[1] + '</b></button>';
        }).join('') + '</div>'
        + (fert === 'buy' ? '<p class="sub">先找最便宜的农资店，没有就按系统价 ' + (G().fertPrice || 20) + ' 一袋</p>' : '')
        + '<button class="pri" id="plGo"' + (n && (plan !== 'keep' || fert !== 'keep') ? '' : ' disabled') + '>' + K.ic('plan') + ' 这 ' + n + ' 块改成「' + esc([plan !== 'keep' ? planName(plan) : '', fert !== 'keep' ? FERT_NAME[fert] : ''].filter(Boolean).join('、') || '…') + '」</button>'
        + '<div class="t2-two plan-now">'
        + '<button class="ghost" id="plFert"' + (needFert ? '' : ' disabled') + '>' + K.ic('fert') + ' 现在施肥 · ' + needFert + ' 袋</button>'
        + '<button class="ghost" id="plScare"' + (bigNoScare.length ? '' : ' disabled') + '>' + K.ic('scarecrow') + ' 稻草人 · ' + gold((SR.scarecrow || 60) * bigNoScare.length) + '</button></div>'
        + '<button class="ghost" data-close>关闭</button>';
      UI.open(html);
      var sh = UI.sheet();
      sh.querySelectorAll('[data-pf]').forEach(function (b) { b.addEventListener('click', function () { filt = b.getAttribute('data-pf'); draw(); }); });
      sh.querySelectorAll('[data-pk]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-pk'); if (sel[k]) delete sel[k]; else sel[k] = 1; draw(); }); });
      sh.querySelectorAll('[data-po]').forEach(function (b) { b.addEventListener('click', function () { plan = b.getAttribute('data-po'); draw(); }); });
      sh.querySelectorAll('[data-pz]').forEach(function (b) { b.addEventListener('click', function () { fert = b.getAttribute('data-pz'); draw(); }); });
      bind('plAll', function () { shown.forEach(function (p) { sel[p.x + ',' + p.y] = 1; }); draw(); });
      bind('plNone', function () { sel = {}; draw(); });
      function plots() { return Object.keys(sel).map(function (k) { var a = k.split(','); return { x: +a[0], y: +a[1] }; }); }
      bind('plGo', function () {
        UI.close(); call('/api/biz/plan', { plots: plots(), plan: plan === 'keep' ? null : plan, fert: fert === 'keep' ? null : fert });
      });
      // 现在就给选中的、在长的地施肥（仓库化肥不够会提示去买）
      bind('plFert', function () {
        var todo = chosen.filter(function (p) { return p.crop && !p.ready && !p.fert; });
        var have = (D().bag || {}).fert || 0;
        if (have < needFert && !confirm('仓库只有 ' + have + ' 袋化肥，能施的先施，剩下的去买？')) return;
        UI.close();
        todo.reduce(function (pr, p) { return pr.then(function () { var at = xy(p); return UI.api('/api/g2/fert/use', at, 'POST').catch(function () {}); }); }, Promise.resolve())
          .then(function () { return UI.api('/api/town', null, 'GET'); }).then(function (r) { UI.render(r); UI.toast('施完了'); if (((UI.data().bag || {}).fert || 0) === 0 && window.TownBiz) TownBiz.fertBuy(Math.max(1, needFert - have)); });
      });
      bind('plScare', function () {
        if (!confirm('给 ' + bigNoScare.length + ' 块地立稻草人，一共 ' + gold((SR.scarecrow || 60) * bigNoScare.length) + '，护 ' + (SR.scareDays || 3) + ' 天？')) return;
        UI.close();
        bigNoScare.reduce(function (pr, p) { return pr.then(function () { return UI.api('/api/g2/scarecrow', xy(p), 'POST').catch(function () {}); }); }, Promise.resolve())
          .then(function () { return UI.api('/api/town', null, 'GET'); }).then(function (r) { UI.render(r); UI.toast('稻草人立好了'); });
      });
    }
    draw();
  }

  /* ================= 经营计划：铺子货单、补货来源、定价 ================= */
  var MKT_OPTS = [[0, '只用仓库'], [90, '便宜才买'], [100, '不贵就买'], [110, '贵点也买']];
  function openBizPlan(pre) {
    var D0 = D(), U = ((D0.biz || {}).uses) || {};
    var shops = (D0.plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false && p.kind === 'shop' && !p.residential && !p.ranch && p.shop !== 'workshop' && (U[p.shop] || {}).sells; });
    if (!shops.length) return UI.toast('还没有能卖货的铺子');
    var sel = {}, base = (pre && pre[0]) || shops[0];
    (pre && pre.length ? pre : [base]).forEach(function (p) { sel[p.x + ',' + p.y] = 1; });
    var bp = base.bplan || {};
    var st = { items: Object.assign({}, bp.items || {}), market: bp.market != null ? bp.market : 100, imp: !!bp.import, price: bp.price || 'fixed' };
    function sellsOf() {
      var ks = {};
      shops.filter(function (p) { return sel[p.x + ',' + p.y]; }).forEach(function (p) { (U[p.shop].sells || []).forEach(function (k) { ks[k] = 1; }); });
      return Object.keys(ks);
    }
    function draw() {
      var n = Object.keys(sel).length, ks = sellsOf(), bag = D().bag || {}, I = E().items || {};
      var html = '<h3>' + K.ic('scroll') + ' 经营计划</h3><p class="sub">给铺子定货单、补货和定价，店伙计照着办。一个店伙计管 3 家；没雇的话，计划先存着。</p>'
        + '<div class="t2-sec"><b>铺子 · 选了 ' + n + ' 家</b><button class="t2-link" id="bpAll">全选</button></div>'
        + '<div class="ec-plots">' + shops.map(function (p) {
          var k = p.x + ',' + p.y, on = !!sel[k];
          return '<button data-bs="' + k + '" class="' + (on ? 'on' : '') + '">' + K.ic((window.TownBiz && TownBiz.USE_ICON[p.shop]) || 'grocery') + '<span><b>' + esc(p.title || p.name) + '</b><em>' + esc((U[p.shop] || {}).name || '') + (p.bplan ? ' · 已有计划' : '') + '</em></span><i></i></button>';
        }).join('') + '</div>'
        + '<div class="t2-sec"><b>货单 · 每样保持几' + '份</b><button class="t2-link" data-bq="need">按缺的自动填</button></div>'
        + '<div class="bp-items">' + ks.map(function (k) {
          var it = I[k] || {}, t = st.items[k] || 0;
          return '<div class="bp-item' + (t ? ' on' : '') + '">' + K.ic(k) + '<span><b>' + esc(itemName(k)) + (it.glut ? '<i class="bag-glut">过剩</i>' : '') + '</b><em>仓库 ' + (bag[k] || 0) + ' · 行情 ' + (it.P || 0) + '</em></span>'
            + '<input class="fi" type="number" min="0" max="9999" inputmode="numeric" data-bi="' + k + '" value="' + (t || '') + '" placeholder="0"></div>';
        }).join('') + '</div>'
        + '<div class="t2-sec"><b>仓库不够时，去集市</b></div><div class="bz-seg">' + MKT_OPTS.map(function (o) {
          return '<button data-bm="' + o[0] + '" class="' + (st.market === o[0] ? 'on' : '') + '"><b>' + o[1] + '</b></button>';
        }).join('') + '</div>'
        + '<label class="t2-sw"><span><b>还不够就进口</b><em>有赚头才进</em></span><input type="checkbox" id="bpImp"' + (st.imp ? ' checked' : '') + '><i></i></label>'
        + '<div class="t2-sec"><b>定价</b></div><div class="bz-seg t2-seg"><button data-bpp="fixed" class="' + (st.price === 'fixed' ? 'on' : '') + '"><b>固定不变</b></button><button data-bpp="auto" class="' + (st.price === 'auto' ? 'on' : '') + '"><b>跟着卖得快慢调</b></button></div>'
        + '<button class="pri" id="bpGo"' + (n ? '' : ' disabled') + '>' + K.ic('scroll') + ' 给这 ' + n + ' 家用上</button>'
        + ((pre || []).some(function (p) { return p.bplan; }) || shops.some(function (p) { return sel[p.x + ',' + p.y] && p.bplan; }) ? '<button class="ghost danger" id="bpOff">取消这几家的计划</button>' : '')
        + '<button class="ghost" data-close>关闭</button>';
      UI.open(html);
      var sh = UI.sheet();
      sh.querySelectorAll('[data-bs]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-bs'); if (sel[k]) { if (Object.keys(sel).length > 1) delete sel[k]; } else sel[k] = 1; draw(); }); });
      sh.querySelectorAll('[data-bi]').forEach(function (inp) { inp.addEventListener('input', function () { var v = Math.max(0, Math.floor(Number(inp.value) || 0)); st.items[inp.getAttribute('data-bi')] = v; inp.closest('.bp-item').classList.toggle('on', v > 0); }); });
      sh.querySelectorAll('[data-bq]').forEach(function (b) { b.addEventListener('click', function () {
        var q = b.getAttribute('data-bq');
        sellsOf().forEach(function (k) {
          // 按缺的来：过剩的不进，贵的少备几件，便宜的多备
          if (q === 'need') { var it = I[k] || {}; st.items[k] = it.glut ? 0 : (it.P >= 300 ? 5 : it.P >= 60 ? 15 : 30); }
          else st.items[k] = +q;
        });
        draw();
      }); });
      sh.querySelectorAll('[data-bm]').forEach(function (b) { b.addEventListener('click', function () { st.market = +b.getAttribute('data-bm'); draw(); }); });
      sh.querySelectorAll('[data-bpp]').forEach(function (b) { b.addEventListener('click', function () { st.price = b.getAttribute('data-bpp'); draw(); }); });
      var imp = $('bpImp'); if (imp) imp.addEventListener('change', function () { st.imp = imp.checked; });
      bind('bpAll', function () { shops.forEach(function (p) { sel[p.x + ',' + p.y] = 1; }); draw(); });
      function plots() { return Object.keys(sel).map(function (k) { var a = k.split(','); return { x: +a[0], y: +a[1] }; }); }
      bind('bpGo', function () {
        var items = {}; Object.keys(st.items).forEach(function (k) { if (st.items[k] > 0) items[k] = st.items[k]; });
        if (!Object.keys(items).length) return UI.toast('货单是空的：至少给一样定个数');
        UI.close(); call('/api/biz/bplan', { plots: plots(), plan: { items: items, market: st.market, import: st.imp, price: st.price } });
      });
      bind('bpOff', function () { if (!confirm('取消选中铺子的经营计划？伙计会改回「仓库有啥摆啥」。')) return; UI.close(); call('/api/biz/bplan', { plots: plots(), plan: null }); });
    }
    draw();
  }

  /* ================= 作坊生产计划 ================= */
  function workshopPlanHTML(p) {
    var R = cfg().recipes || {}, wp = p.wplan || {}, G0 = cfg().goods || {};
    var opts = Object.keys(R).filter(function (k) { return !R[k].illegal; });
    return '<div class="bp-ws"><h4>' + K.ic('scroll') + ' 生产计划<span>' + (wp.recipe ? '在做：' + esc((G0[wp.recipe] || {}).name || wp.recipe) : '没定') + '</span></h4>'
      + '<p class="sub">店伙计照着做：有原料、有空位就开工</p>'
      + '<div class="t2-two"><select class="fi" id="wpR">' + opts.map(function (k) { return '<option value="' + k + '"' + (wp.recipe === k ? ' selected' : '') + '>' + esc((G0[k] || {}).name || k) + '</option>'; }).join('') + '</select>'
      + '<input class="fi" id="wpQ" type="number" min="1" max="20" value="' + (wp.qty || 1) + '" inputmode="numeric" title="每个位子一次做几批"></div>'
      + '<label class="t2-sw"><span><b>过剩就停</b><em>全镇存货够卖 5 天以上先不做</em></span><input type="checkbox" id="wpG"' + (wp.stopGlut !== false ? ' checked' : '') + '><i></i></label>'
      + '<div class="t2-two"><button class="pri" id="wpGo">按这个做</button>' + (wp.recipe ? '<button class="ghost" id="wpOff">不做了</button>' : '') + '</div></div>';
  }
  function bindWorkshopPlan(p, back) {
    var at = xy(p);
    bind('wpGo', function () { call('/api/biz/wplan', { x: at.x, y: at.y, plan: { recipe: $('wpR').value, qty: Math.floor(Number($('wpQ').value) || 1), stopGlut: $('wpG').checked } }).then(back); });
    bind('wpOff', function () { call('/api/biz/wplan', { x: at.x, y: at.y, plan: null }).then(back); });
  }

  /* ================= 仓库余货出口 ================= */
  function openSellPlan() {
    var sp = (((D().biz || {}).me || {}).sellPlan) || { on: false, keepDays: 2, minPct: 50 };
    var html = '<h3>' + K.ic('sell') + ' 余货出口</h3><p class="sub">农工每小时看一遍仓库：每样东西留够全镇 N 天的量（给自己铺子、集市、合同用），多出来的在出口价不低于行情 X% 时卖掉，跌到这个价就停，不会贱卖</p>'
      + '<label class="t2-sw"><span><b>开启</b><em>要雇了农工才会执行</em></span><input type="checkbox" id="spOn"' + (sp.on ? ' checked' : '') + '><i></i></label>'
      + '<label class="fl">每样留够全镇几天的量</label><div class="gr-amts" id="spDays">' + [1, 2, 3, 5, 7].map(function (v) { return '<button data-d="' + v + '" class="' + ((sp.keepDays == null ? 2 : sp.keepDays) === v ? 'on' : '') + '">' + v + ' 天</button>'; }).join('') + '</div>'
      + '<label class="fl">出口价不低于行情的</label><div class="gr-amts" id="spPct">' + [30, 40, 50, 60, 70].map(function (v) { return '<button data-p="' + v + '" class="' + ((sp.minPct || 50) === v ? 'on' : '') + '">' + v + '%</button>'; }).join('') + '</div>'
      + '<p class="sub">比例越高卖得越少、价越好；过剩的东西出口价低，可能一样也卖不出去</p>'
      + '<button class="pri" id="spGo">保存</button><button class="ghost" data-close>取消</button>';
    UI.open(html);
    var days = sp.keepDays == null ? 2 : sp.keepDays, pct = sp.minPct || 50;
    UI.sheet().querySelectorAll('#spDays [data-d]').forEach(function (b) { b.addEventListener('click', function () { days = +b.getAttribute('data-d'); UI.sheet().querySelectorAll('#spDays button').forEach(function (x) { x.classList.toggle('on', x === b); }); }); });
    UI.sheet().querySelectorAll('#spPct [data-p]').forEach(function (b) { b.addEventListener('click', function () { pct = +b.getAttribute('data-p'); UI.sheet().querySelectorAll('#spPct button').forEach(function (x) { x.classList.toggle('on', x === b); }); }); });
    bind('spGo', function () { var on = $('spOn').checked; UI.close(); call('/api/biz/sellplan', { on: on, keepDays: days, minPct: pct }); });
  }

  /* ================= 铺子流水（自己的店） ================= */
  function shopFlowHTML(p) {
    var td = p.today || {}, Hh = (p.hist || []).slice(0, 13).reverse(), days = Hh.concat([{ d: '今天', rev: td.rev || 0, ply: td.ply || 0 }]);
    while (days.length < 14) days.unshift({ d: '', rev: 0, ply: 0, none: true });
    var mx = Math.max.apply(null, days.map(function (d) { return d.rev || 0; })) || 1;
    var S = (p.salesAll || []).slice().reverse().slice(0, 30);
    return '<div class="bk-sum"><div><em>今天营业</em><b>' + gold(td.rev || 0) + '</b></div><div><em>其中 NPC</em><b>' + gold(Math.max(0, (td.rev || 0) - (td.ply || 0))) + '</b></div><div><em>其中玩家</em><b>' + gold(td.ply || 0) + '</b></div></div>'
      + '<div class="ec-hist fl-hist">' + days.map(function (d, i) {
        var npc = Math.max(0, (d.rev || 0) - (d.ply || 0));
        var lab = d.d === '今天' ? '今' : (i === 0 || i === 7) && d.d ? String(d.d).slice(5).replace(/^0/, '').replace('-', '/') : '';
        return '<div' + (d.none ? ' class="none"' : '') + '><span class="fl-col"><i class="npc" style="height:' + Math.round(npc / mx * 100) + '%"></i><i class="ply" style="height:' + Math.round((d.ply || 0) / mx * 100) + '%"></i></span><em>' + (lab || '&nbsp;') + '</em></div>';
      }).join('') + '</div><p class="sub fl-key"><i class="npc"></i>NPC <i class="ply"></i>玩家 · 近 14 天营业</p>'
      + (S.length ? '<details class="sm-item"><summary>' + K.ic('scroll') + '<span><b>最近成交</b><em>' + S.length + ' 笔</em></span><i class="sm-arr"></i></summary><div class="sm-shops">' + S.map(function (x) {
        return '<div class="sm-shop">' + K.ic(x.k === 'room' ? 'inn' : x.k) + '<span><b>' + (x.k === 'room' ? '客房' : esc(itemName(x.k)) + ' ' + x.n + ' ' + su(x.k)) + '</b><em>' + hm(x.t) + (x.b ? ' · ' + esc(x.b) + '（玩家）' : ' · 客人') + '</em></span><span class="sm-u"><b>+' + gold(x.g || 0) + '</b></span></div>';
      }).join('') + '</div></details>' : '');
  }

  /* ================= 铺子货架：全镇别人的铺子在卖什么（玩家之间买卖，内循环） ================= */
  function shelfMarketHTML() {
    var D0 = D(), U = ((D0.biz || {}).uses) || {}, by = {};
    (D0.plots || []).forEach(function (p) {
      if (p.anchor === false || !p.owner || p.owner === me() || !p.buy) return;
      Object.keys(p.buy).forEach(function (k) { (by[k] = by[k] || []).push({ p: p, n: (p.shelf || {})[k] || 0, unit: p.buy[k] }); });
    });
    var ks = Object.keys(by).sort(function (a, b) { return itemName(a).localeCompare(itemName(b), 'zh'); });
    if (!ks.length) return K.empty('别人的货架都空着', '有人上架了这里就看得到');
    return '<p class="sub">别人铺子货架上的货，按铺子定价整批买；钱进店主的账</p><div class="sm-list">' + ks.map(function (k) {
      var L = by[k].sort(function (a, b) { return a.unit - b.unit; }), P = price(k), low = L[0].unit, tot = L.reduce(function (a, x) { return a + x.n; }, 0);
      return '<details class="sm-item"><summary>' + K.ic(k) + '<span><b>' + esc(itemName(k)) + '</b><em>' + L.length + ' 家 · 共 ' + tot + ' ' + bu(k) + '</em></span><span class="sm-px"><b>' + gold(low) + '</b><em>最低 · 行情 ' + gold(P) + '</em></span><i class="sm-arr"></i></summary>'
        + '<div class="sm-shops">' + L.map(function (x) {
          var p = x.p, d = Math.round((x.unit / Math.max(1, P) - 1) * 100);
          return '<div class="sm-shop"><span><b>' + esc(p.title || p.name) + '</b><em>' + esc(p.ownerName || '') + ' · ' + esc(UI.place(p)) + ' · ' + x.n + ' ' + bu(k) + '</em></span>'
            + '<span class="sm-u"><b>' + gold(x.unit) + '</b><em>' + (d > 0 ? '+' : '') + d + '%</em></span>'
            + '<button class="t2-btn ghost" data-smg="' + p.x + ',' + p.y + '">定位</button><button class="t2-btn" data-smb="' + p.x + ',' + p.y + '" data-k="' + k + '">买</button></div>';
        }).join('') + '</div></details>';
    }).join('') + '</div>';
  }
  function bindShelfMarket(root) {
    root.querySelectorAll('[data-smg]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-smg').split(','); var p = UI.plotAt(+a[0], +a[1]); UI.close(); if (p) UI.focus(p); }); });
    root.querySelectorAll('[data-smb]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-smb').split(','); var p = UI.plotAt(+a[0], +a[1]); if (p) buyFromShop(p, b.getAttribute('data-k')); }); });
  }
  function buyFromShop(p, k) {
    var at = xy(p), have = (p.shelf || {})[k] || 0, unit = (p.buy || {})[k] || 0, u = bu(k), P = price(k);
    if (!have) return UI.toast('卖完了');
    var html = '<h3>' + K.ic(k) + ' 在「' + esc(p.title || p.name) + '」买' + esc(itemName(k)) + '</h3>'
      + '<div class="bz-stats"><div><em>一' + u + '</em><b>' + gold(unit) + '</b></div><div><em>行情</em><b>' + gold(P) + '</b></div><div><em>货架上</em><b>' + have + ' ' + u + '</b></div></div>'
      + '<div class="t2-two"><input class="fi" id="sbN" type="number" min="1" max="' + have + '" value="1" inputmode="numeric"><button class="ghost" id="sbAll">全买</button></div>'
      + '<div class="kv"><span>合计</span><b id="sbT"></b></div>'
      + '<button class="pri" id="sbGo">买下</button><button class="ghost" data-close>取消</button>';
    UI.open(html);
    var n = $('sbN');
    function upd() { var q = Math.max(1, Math.min(have, Math.floor(Number(n.value) || 1))); $('sbT').textContent = gold(q * unit) + ((D().gold || 0) < q * unit ? '（钱不够）' : ''); }
    n.addEventListener('input', upd); bind('sbAll', function () { n.value = have; upd(); }); upd();
    bind('sbGo', function () { var q = Math.max(1, Math.min(have, Math.floor(Number(n.value) || 1))); UI.close(); call('/api/biz/buy', { x: at.x, y: at.y, item: k, qty: q }); });
  }

  /* ================= 今日账本：钱从哪来、到哪去 ================= */
  var BOOK = {
    in: { shop: ['collect', '铺子收账'], station: ['sell', '出口'], market: ['market', '集市卖货'], contract: ['scroll', '合同交货'], deposit: ['coin', '押金退回'], grant: ['hall', '镇政府拨款'], refund: ['coin', '退还多扣开支'], topup: ['pay', '充值换金币'], land: ['buy', '卖地'], transfer: ['transfer', '街坊转来'] },
    out: { seed: ['plant', '种子'], wage: ['user', '伙计工钱'], upkeep: ['grocery', '建筑开支（铺子、作坊、养殖、民宿）'], build: ['build', '盖房改造'], land: ['buy', '买地'], market: ['market', '集市进货'], shopbuy: ['grocery', '进店买货'], contract: ['scroll', '合同押金'], deposit: ['coin', '合同押金'], import: ['boat', '进口'], fert: ['fert', '化肥'], feed: ['fish', '鱼苗'], food: ['eat', '下馆子'], transfer: ['transfer', '转给街坊'], other: ['coin', '其他'] }
  };
  function bookHTML(which) {
    var M = G().me || {}, b = which === 'prev' ? M.bookPrev : M.book;
    if (!b) return K.empty(which === 'prev' ? '昨天没有记账' : '今天还没有进出账');
    var sum = function (o) { return Object.keys(o || {}).reduce(function (a, k) { return a + o[k]; }, 0); };
    var tin = sum(b.in), tout = sum(b.out);
    var day0 = new Date(b.d + 'T00:00:00+08:00').getTime(), day1 = day0 + 86400000;
    var log = (M.bookLog || []).filter(function (x) { return x.at >= day0 && x.at < day1; });
    function rows(dir) {
      var o = b[dir] || {}, ks = Object.keys(o).sort(function (x, y) { return o[y] - o[x]; });
      if (!ks.length) return '<p class="sub">没有</p>';
      var mx = Math.max.apply(null, ks.map(function (k) { return o[k]; })) || 1;
      return ks.map(function (k) {
        var m = (BOOK[dir][k] || ['coin', k]), L = log.filter(function (x) { return x.dir === dir && x.cat === k; }).reverse();
        return '<details class="sm-item bk-item"><summary>' + K.ic(m[0]) + '<span>' + m[1] + '<em>' + (L.length ? L.reduce(function (a, x) { return a + (x.c || 1); }, 0) + ' 笔' : '明细已删') + '</em></span><i class="bk-bar ' + dir + '"><i style="width:' + Math.max(4, Math.round(o[k] / mx * 100)) + '%"></i></i><b class="' + dir + '">' + (dir === 'in' ? '+' : '−') + gold(o[k]) + '</b><i class="sm-arr"></i></summary>'
          + (L.length ? '<div class="sm-shops">' + L.map(function (x) {
            return '<div class="sm-shop bk-line"><span><b>' + hm(x.at) + '</b><em>' + esc(x.note || m[1]) + (x.c > 1 ? ' ×' + x.c : '') + '</em></span><span class="sm-u"><b class="' + dir + '">' + (dir === 'in' ? '+' : '−') + gold(x.n) + '</b></span><button class="bk-del" data-bkd="' + x.id + '" aria-label="删掉这条">×</button></div>';
          }).join('') + '</div>' : '') + '</details>';
      }).join('');
    }
    return '<div class="bk-sum"><div><em>收入</em><b class="in">+' + gold(tin) + '</b></div><div><em>支出</em><b class="out">−' + gold(tout) + '</b></div><div><em>净</em><b class="' + (tin - tout >= 0 ? 'in' : 'out') + '">' + (tin - tout >= 0 ? '+' : '−') + gold(Math.abs(tin - tout)) + '</b></div></div>'
      + '<h5 class="bk-h">收入</h5><div class="sm-list">' + rows('in') + '</div><h5 class="bk-h">支出</h5><div class="sm-list">' + rows('out') + '</div>'
      + (log.length ? '<button class="ghost bk-clear" id="bkClr">清空明细（合计不变）</button>' : '');
  }
  var bookTab = 'today';
  function bookBody() {
    return '<div class="bz-seg bk-seg"><button data-bk="today" class="' + (bookTab === 'today' ? 'on' : '') + '"><b>今天</b></button><button data-bk="prev" class="' + (bookTab === 'prev' ? 'on' : '') + '"><b>昨天</b></button></div><div id="bkBody">' + bookHTML(bookTab === 'prev' ? 'prev' : 'today') + '</div>';
  }
  function bookFold() {
    var M = G().me || {}, b = M.book || {}, sum = function (o) { return Object.keys(o || {}).reduce(function (a, k) { return a + o[k]; }, 0); };
    var net = sum(b.in) - sum(b.out);
    return K.fold('m-book', 'scroll', '今日账本', M.book ? '净 ' + (net >= 0 ? '+' : '−') + gold(Math.abs(net)) : '钱从哪来、到哪去', bookBody(), false);
  }
  function bindBook(root) {
    function bindInner() {
      root.querySelectorAll('[data-bkd]').forEach(function (x) { x.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); var row = x.closest('.bk-line'); UI.api('/api/g2/booklog', { id: x.getAttribute('data-bkd') }, 'POST').then(function (r) { if (row) row.remove(); if (r.town) { var d = UI.data(); d.g2 = r.town.g2; } }).catch(function (e) { UI.toast(e.message); }); }); });
      var c = root.querySelector('#bkClr');
      if (c) c.addEventListener('click', function () { if (!confirm('清空账本明细？分类合计不变。')) return; UI.api('/api/g2/booklog', { all: true }, 'POST').then(function (r) { if (r.town) UI.render(r.town); }).catch(function (e) { UI.toast(e.message); }); });
    }
    root.querySelectorAll('[data-bk]').forEach(function (x) { x.addEventListener('click', function (ev) { ev.stopPropagation(); bookTab = x.getAttribute('data-bk'); root.querySelectorAll('[data-bk]').forEach(function (y) { y.classList.toggle('on', y === x); }); var bd = root.querySelector('#bkBody'); if (bd) { bd.innerHTML = bookHTML(bookTab === 'prev' ? 'prev' : 'today'); bindInner(); } }); });
    bindInner();
  }

  /* ================= 仓库页加的入口 ================= */
  function mineTools() {
    var A = (G().me || {}).autoDefend || {};
    return '<div class="t2-grid ec-tools">'
      + '<button data-ec="board">' + K.ic('chart') + '<b>行情牌</b><span>' + (E().event ? '今日：' + esc(E().event.name) : gold(E().N || 0) + ' 人 · 游客 ' + (E().T || 0)) + '</span></button>'
      + '<button data-ec="plan">' + K.ic('plan') + '<b>种植计划</b><span>批量给农工定</span></button>'
      + '<button data-ec="dock">' + K.ic('boat') + '<b>码头</b><span>' + ((G().me || {}).trip ? '船在江上' : '打鱼 · 夜市') + '</span></button>'
      + '<button data-ec="defend">' + K.ic('lock') + '<b>自动守地</b><span>' + (A.on ? '开着 · 最多 ' + gold(A.max || 0) : '关着') + '</span></button>'
      + '<button data-ec="bplan">' + K.ic('scroll') + '<b>经营计划</b><span>' + (function () { var n = (D().plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false && p.bplan; }).length; return n ? n + ' 家照计划进货' : '铺子货单、进货、定价'; })() + '</span></button>'
      + (G().payOn ? '<button data-ec="pay">' + K.ic('pay') + '<b>充值</b><span>支付宝 · 积分换金币</span></button>' : '')
      + '<button data-ec="sellplan">' + K.ic('sell') + '<b>余货出口</b><span>' + ((((D().biz || {}).me || {}).sellPlan || {}).on ? '开着' : '关着') + '</span></button></div>';
  }
  function bindMine(root) {
    root.querySelectorAll('[data-ec]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-ec');
        if (a === 'board') return openBoard();
        if (a === 'plan') return openPlan();
        if (a === 'dock') return openDock();
        if (a === 'defend') return openAutoDefend();
        if (a === 'bplan') return openBizPlan();
        if (a === 'sellplan') return openSellPlan();
        if (a === 'pay') return openPay();
      });
    });
  }

  /* ================= 充值：支付宝买积分，1 积分 = 1 金币 ================= */
  // 付没付以支付宝积分余额为准；页面跳回、点了购买都不算到账
  var PAY = { op: '' };
  function payOp() {
    // 一次兑换操作一个随机号：网络重试沿用，成功或失败后换新
    if (!PAY.op) { try { PAY.op = sessionStorage.getItem('payOp') || ''; } catch (e) {} }
    if (!PAY.op) { PAY.op = 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('payOp', PAY.op); } catch (e) {} }
    return PAY.op;
  }
  function payOpDone() { PAY.op = ''; try { sessionStorage.removeItem('payOp'); } catch (e) {} }
  function openPay() {
    UI.open('<h3 class="pay-h">' + K.ic('pay') + ' 充值</h3><p class="sub">正在查支付宝积分余额…</p><button class="ghost" data-close>关闭</button>');
    UI.api('/api/pay/info').then(function (r) { if (UI.sheet()) payPanel(r); }).catch(function (e) {
      UI.open('<h3 class="pay-h">' + K.ic('pay') + ' 充值</h3><p class="sub warn">' + esc(e.message || '支付服务暂时连不上') + '</p><button class="pri" id="pyRe">再试一次</button><button class="ghost" data-close>关闭</button>');
      bind('pyRe', openPay);
    });
  }
  function payPanel(r) {
    var P = r.product || {}, opts = P.options || [], bal = r.balance || 0, pend = (r.pending || [])[0];
    var html = '<h3 class="pay-h">' + K.ic('pay') + ' 充值</h3>'
      + '<div class="bz-stats"><div><em>支付宝积分</em><b>' + gold(bal) + '</b></div><div><em>身上金币</em><b>' + gold(r.gold || 0) + '</b></div><div><em>积分换金币</em><b>1 : 1</b></div></div>';
    if (pend) html += '<div class="bz-trade hot"><i></i><b>' + gold(pend.amount) + ' 积分正在兑换</b><span>' + esc(pend.msg || '支付宝正在确认') + '，确认后自动到账</span></div>'
      + '<button class="pri" id="pyChk">查一下到账没有</button>';
    else if (bal > 0) html += '<label class="fl">换多少金币（最多 ' + gold(bal) + '）</label>'
      + '<div class="t2-two"><input class="fi" id="pyN" type="number" min="1" max="' + bal + '" value="' + bal + '" inputmode="numeric"><button class="ghost" id="pyAll">全部</button></div>'
      + '<button class="pri" id="pyGo">换成金币</button>';
    else html += '<p class="sub">积分用完了，买一份再来换。</p>';
    html += '<h4 class="pay-s">买积分</h4>' + (opts.length ? '<div class="t2-list">' + opts.map(function (o) {
      return '<div class="t2-row">' + K.ic('pay') + '<span>' + esc(o.name || (o.qty + ' 积分')) + '<em>' + gold(o.qty) + ' 积分 · 到手 ' + gold(o.qty) + ' 金币</em></span>'
        + '<button class="t2-btn pay-buy" data-sku="' + esc(o.sku) + '">¥' + esc(o.price) + '</button></div>';
    }).join('') + '</div>' : '<p class="sub">暂时没有可买的套餐</p>')
      + '<p class="sub">点了会跳到支付宝付款。付完回来这里看积分余额：跳回页面不代表付款成功，以余额为准；积分不会自动变金币，要在这里换。</p>';
    var rec = r.recent || [];
    if (rec.length) html += '<h4 class="pay-s">最近兑换</h4><div class="t2-list">' + rec.map(function (x) {
      return '<div class="t2-row"><span>' + (x.st === 'done' ? '到账 ' + gold(x.amount) + ' 金币' : '没换成 ' + gold(x.amount)) + '<em>' + hm(x.at) + (x.st !== 'done' && x.msg ? ' · ' + esc(x.msg) : '') + '</em></span></div>';
    }).join('') + '</div>';
    html += '<p class="pay-by">' + K.ic('pay') + '<span>由支付宝管理积分 · 一人付</span></p><button class="ghost" data-close>关闭</button>';
    UI.open(html);
    bind('pyChk', openPay);
    bind('pyAll', function () { var n = $('pyN'); if (n) n.value = bal; });
    bind('pyGo', function () {
      var n = Math.floor(Number(($('pyN') || {}).value) || 0);
      if (!(n >= 1 && n <= bal)) return UI.toast('填 1 到 ' + bal + ' 之间的整数');
      if (!confirm('用 ' + n + ' 积分换 ' + n + ' 金币？换了不能退回。')) return;
      var b = $('pyGo'); if (b) { b.disabled = true; b.textContent = '正在兑换…'; }
      UI.api('/api/pay/redeem', { amount: n, op: payOp() }, 'POST').then(function (x) {
        if (x.st === 'done' && x.same !== false) payOpDone();
        if (x.msg) UI.toast(x.msg);
        if (x.town) UI.render(x.town);
        openPay();
      }).catch(function (e) {
        // 明确没扣成才换新号；网络不通保留原号，再点就是重试同一笔
        if (e && e.status === 400) payOpDone();
        UI.toast(e.message || '没换成');
        openPay();
      });
    });
    UI.sheet().querySelectorAll('.pay-buy').forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true; b.textContent = '去支付宝…';
        UI.api('/api/pay/buy', { sku: b.getAttribute('data-sku') }, 'POST').then(function (x) {
          if (x.url) location.href = x.url; else { b.disabled = false; UI.toast('没拿到购买入口，再点一次'); }
        }).catch(function (e) { b.disabled = false; b.textContent = '重试'; UI.toast(e.message); });
      });
    });
  }
  // 从支付宝付完跳回来（?pay=back）：打开充值页查余额，不当作付款成功
  (function () {
    if (!/[?&]pay=back\b/.test(location.search)) return;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
    var tries = 0;
    (function wait() { if (G().payOn && G().me) return openPay(); if (++tries < 40) setTimeout(wait, 500); })();
  })();

  window.TownEcon = {
    shopFlowHTML: shopFlowHTML, shelfMarketHTML: shelfMarketHTML, bindShelfMarket: bindShelfMarket, buyFromShop: buyFromShop, bizPlan: openBizPlan, workshopPlanHTML: workshopPlanHTML, bindWorkshopPlan: bindWorkshopPlan, sellPlan: openSellPlan, bookFold: bookFold, bookBody: bookBody, bindBook: bindBook, bu: bu, su: su, board: openBoard, boardHTML: boardHTML, eventHTML: eventHTML, salesHTML: salesHTML, popSales: popSales, ranch: openRanch, eatHTML: eatHTML, bindEat: bindEat,
    stealInfo: stealInfo, steal: steal, scarecrow: scarecrow, dock: openDock, autoDefend: openAutoDefend, plan: openPlan, planName: planName,
    mineTools: mineTools, bindMine: bindMine, pay: openPay, price: price, itemName: itemName
  };
  if (UI.data()) UI.render(UI.data());
})();
