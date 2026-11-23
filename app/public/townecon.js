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
  function hm(ts, beijing) {
    var d = new Date(ts + (beijing ? 8 * 3600000 : 0));
    var h = beijing ? d.getUTCHours() : d.getHours(), m = beijing ? d.getUTCMinutes() : d.getMinutes();
    return ('0' + h).slice(-2) + ':' + ('0' + m).slice(-2);
  }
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
        + '<p class="sub">供应充足时人口每天最多涨 3%，住宅越多上限越高；人口带动地价。全镇货币越多物价越高，每天最多涨 0.3%。</p>');
    GROUPS.forEach(function (g) {
      var ks = g[1].filter(function (k) { return I[k]; });
      if (!ks.length) return;
      html += '<div class="ec-grp"><h4>' + g[0] + '</h4><div class="ec-rows">' + ks.map(function (k) {
        var it = I[k], pct = Math.max(4, Math.min(100, Math.round(it.P / (it.P0 * 2.2) * 100))), mid = Math.round(1 / 2.2 * 100);
        return '<div class="ec-row">' + K.ic(k) + '<span class="ec-n"><b>' + esc(it.name) + '<i class="ec-bu">/' + bu(k) + '</i>' + (it.glut ? '<i class="bag-glut">过剩 ' + it.days + ' 天</i>' : '') + '</b><em>原价 ' + it.P0 + (compact ? '' : ' · 首批出口估价 ' + (UI.expPrice ? UI.expPrice(k) : it.station) + (it.imp ? ' · 进口 ' + it.imp : '')) + '</em></span>'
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
      }).join('') + '</div><p class="sub">小镇越热闹，咖啡和鲜花的需求越高。</p></div>';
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
    html += '<details class="sm-item"><summary>' + K.ic('cafe') + '<span><b>风尚</b><em>喝咖啡 ' + pct(((ta.cafe || 1) - 1) * 100) + ' · 买花 ' + pct(((ta.flower || 1) - 1) * 100) + '</em></span><i class="sm-arr"></i></summary><p class="sub" style="padding:0 12px 10px">随机事件会推高这两类消费，上限随人口增长</p></details>';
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
          + '<div class="bd-detail"><div><em>首批出口估价</em><b>' + (it.station ? (UI.expPrice ? UI.expPrice(k) : it.station) : '—') + '</b></div><div><em>进口</em><b>' + (it.imp || '—') + '</b></div><div><em>零卖一' + (it.unit || '份') + '</em><b>' + Math.max(1, Math.round(it.P / (it.serv || 1) * 1.5)) + '</b></div></div></details>';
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
    return '<p class="sub">热度影响整条街的客流，每天波动</p><div class="ec-rows">' + ds.map(function (d) {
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
    var feedItem = r.feedItem || 'corn';
    var html = '<div class="bz-head">' + K.ic(RANCH_IC[p.shop] || 'coop', 'xl') + '<div><b>' + esc(p.title || U.name || p.name) + '</b><span>' + (p.n || 1) + ' 格 · ' + esc(UI.place(p)) + ' · 开支 ' + gold(p.upkeep || 0) + '/天</span></div>'
      + '<button class="bz-pen" id="rnRen" aria-label="改名">' + K.ic('rename') + '</button></div>';
    html += '<div class="ec-ranch ' + state + '"><div class="ec-r-ico">' + K.ic(r.out, 'xl') + '</div><div><b>'
      + (state === 'idle' ? '空着，喂上一茬' : state === 'ready' ? '出栏了：' + r.n + ' ' + bu(r.out) + esc(itemName(r.out)) : '在长：' + left(r.readyAt) + '后出 ' + r.n + ' ' + bu(r.out) + esc(itemName(r.out))) + '</b>'
      + '<span>一茬 ' + r.hours + ' 小时 · ' + (p.shop === 'pigpen' ? '可选蔬果' : r.feed + ' ' + bu(feedItem) + esc(itemName(feedItem))) + (r.fry ? ' + 鱼苗 ' + gold(r.fry) + ' 金币' : '') + ' · 行情 ' + price(r.out) + '/' + bu(r.out) + '</span>'
      + (state === 'grow' ? '<div class="tc-bar"><i style="width:' + Math.max(4, Math.round((1 - (r.readyAt - now) / (r.hours * 3600000)) * 100)) + '%"></i></div>' : '') + '</div></div>';
    if (state === 'ready') html += '<button class="pri" id="rnGet">' + K.ic('harvest') + ' 收' + esc(itemName(r.out)) + '</button>';
    if (state === 'idle') {
      var have = bag[feedItem] || 0;
      var options = r.feedOptions || [{ item: feedItem, qty: r.feed, have: have, missing: Math.max(0, r.feed - have), buy: have < r.feed ? null : 0, fry: r.fry || 0 }];
      if (options[0] && !options[0].qty) options = options.slice(0, 1);
      var multiple = options.length > 1;
      if (multiple) html += '<h4 class="bk-h">选饲料</h4><div class="t2-menu">';
      html += options.map(function (q) {
        var cost = q.buy === null ? null : q.buy + q.fry, cash = D().gold || 0;
        var title = q.qty ? '喂 ' + q.qty + ' ' + bu(q.item) + esc(itemName(q.item)) : '用备好的猪饲料';
        var detail = [];
        if (q.qty) detail.push('仓库 ' + q.have + ' ' + bu(q.item));
        if (q.saved) detail.push('余料抵 ' + q.saved + ' 格');
        if (q.buy === null) detail.push('还差 ' + q.missing + ' ' + bu(q.item));
        else if (q.buy) detail.push('补购 ' + gold(q.buy) + ' 金币');
        if (q.fry) detail.push('鱼苗 ' + gold(q.fry) + ' 金币');
        if (q.remaining) detail.push('喂后余料可供 ' + q.remaining + ' 格');
        var poor = cost > 0 && cost > cash;
        if (poor) detail.push('金币不足');
        var attrs = ' data-feed-item="' + q.item + '"' + (cost === null || poor ? ' disabled' : '');
        var hint = detail.join(' · '), icon = K.ic(q.qty ? q.item : 'pigpen');
        return multiple ? '<button' + attrs + '>' + icon + '<b>' + title + '<i>' + hint + '</i></b><span>' + (cost === null ? '缺料' : cost ? gold(cost) + ' 金币' : '用库存') + '</span></button>'
          : '<button class="pri"' + attrs + '>' + icon + ' ' + title + '<small>' + hint + '</small></button>';
      }).join('');
      if (multiple) html += '</div>';
    }
    html += (p.shop !== 'pond' ? '<p class="sub">鸡、猪的粪攒成化肥放进仓库</p>' : '')
      + '<div class="bz-acts"><button data-ra="convert">' + K.ic('build') + '<span>改造</span></button>' + (p.stockCompany ? '' : '<button data-ra="estate">' + K.ic('buy') + '<span>' + (p.forSale ? '改价' : '挂牌') + '</span></button><button data-ra="demolish" class="danger">' + K.ic('demolish') + '<span>拆掉</span></button>') + '</div>'
      + '<button class="ghost" data-close>关闭</button>';
    if (UI.page) UI.page(html, { title: (p.shop === 'pond' ? '鱼塘' : p.shop === 'coop' ? '鸡舍' : '猪圈'), hero: UI.hero(p), badge: p.title || p.name || '' }); else UI.open(html);
    var back = function () { setTimeout(function () { var q = UI.plotAt(p.x, p.y); if (q) openRanch(q); }, 0); };
    bind('rnGet', function () { call('/api/biz/ranch', { x: at.x, y: at.y, op: 'collect' }).then(back); });
    var feedButtons = UI.sheet().querySelectorAll('[data-feed-item]'), feeding = false;
    feedButtons.forEach(function (b) { b.addEventListener('click', function () {
      if (feeding) return;
      feeding = true;
      var enabled = Array.from(feedButtons).filter(function (x) { return !x.disabled; });
      enabled.forEach(function (x) { x.disabled = true; });
      call('/api/biz/ranch', { x: at.x, y: at.y, op: 'feed', feedItem: b.getAttribute('data-feed-item') }).then(back, function () {
        feeding = false;
        enabled.forEach(function (x) { x.disabled = false; });
      });
    }); });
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
    if (!confirm('顺手摘' + p.ownerName + '家的' + (p.name || '菜') + '？\n可摘一成，会公示。')) return;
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
    var html = '<h3>' + K.ic('dock') + ' 码头</h3><p class="sub">租船打鱼；黑市全天收私烟，夜里稽查少</p>';
    // 打鱼
    var boat;
    if (M.trip) boat = '<div class="ec-ranch grow"><div class="ec-r-ico">' + K.ic('boat', 'xl') + '</div><div><b>船在江上，' + left(M.trip.back) + '后回来</b><span>回来自动把鱼放进仓库</span></div></div>';
    else boat = '<div class="ec-ranch idle"><div class="ec-r-ico">' + K.ic('boat', 'xl') + '</div><div><b>租船下江</b><span>' + gold(F.cost || 30) + ' 一趟 · 一小时回来 · 打 0–' + (F.max || 4) + ' 条 · 鱼行情 ' + price('fish') + '/条</span><span>今天你出了 ' + trips + '/' + (F.perDay || 3) + ' 趟 · 全镇打了 ' + river + '/' + (F.townCap || 40) + ' 条</span></div></div>'
      + '<button class="pri" id="dkFish"' + (trips >= (F.perDay || 3) || river >= (F.townCap || 40) ? ' disabled' : '') + '>' + K.ic('fish') + ' 租船打鱼，' + gold(F.cost || 30) + '</button>';
    if (M.tripLast && Date.now() - M.tripLast.at < 3 * 3600000) boat += '<p class="sub">上一趟（' + hm(M.tripLast.at) + '）打回 ' + M.tripLast.n + ' 条</p>';
    html += boat;
    // 黑市
    var risk = Math.round(((night ? C.catchNight : C.catch) || 0.08) * 100);
    html += '<div class="ec-black' + (night ? ' on' : '') + '">' + K.ic('moon') + '<div><b>黑市' + (night ? '（夜里，稽查少）' : '（白天）') + '</b><span>'
      + '私烟约 ' + gold(C.price || 600) + ' 一包，今天还收 ' + Math.max(0, G().blackLeft == null ? (C.dayCap || 30) : G().blackLeft) + ' 包 · 每次有 ' + risk + '% 被当场抓' + (night ? '' : '（夜里 ' + (C.from || 20) + ' 点后只有 ' + Math.round((C.catchNight || 0.04) * 100) + '%）') + '</span></div></div>';
    if (bag.smokes) html += '<div class="t2-two"><input class="fi" id="dkN" type="number" min="1" max="' + bag.smokes + '" value="' + bag.smokes + '" inputmode="numeric"><button class="ghost danger" id="dkBlack">偷偷卖掉</button></div>'
      + '<p class="sub warn">违法：被查到没收身上的私烟、罚 30%（至少 500）、拘留 ' + Math.round((C.hours || 1 / 6) * 60) + ' 分钟（作坊不查封）</p>';
    html += '<button class="ghost" data-close>关闭</button>';
    UI.open(html);
    bind('dkFish', function () { call('/api/g2/fish', {}).then(function () { setTimeout(openDock, 0); }); });
    bind('dkBlack', function () { var n = Math.floor(Number($('dkN').value) || 0); if (!n) return; if (!confirm('卖 ' + n + ' 包私烟？这是违法的。')) return; UI.close(); call('/api/g2/black', { qty: n }); });
  }

  /* ================= 自动守地 ================= */
  function openAutoDefend() {
    var A = (G().me || {}).autoDefend || {}, R = G().takeoverRule || {};
    var html = '<h3>' + K.ic('lock') + ' 自动守地</h3><p class="sub">被收购时自动冻结资金守地，到期原数退回，另得出价 ' + Math.round((R.feeToOwner || 0.03) * 100) + '% 的补偿</p>'
      + '<label class="t2-sw"><span><b>开启</b><em>冻结比例按 7 天内被收的次数：' + (R.ladder || [0.2, 0.35, 0.5]).map(function (x) { return Math.round(x * 100) + '%'; }).join(' → ') + '</em></span><input type="checkbox" id="adOn"' + (A.on ? ' checked' : '') + '><i></i></label>'
      + '<label class="fl">一次最多冻结</label><input class="fi" id="adMax" type="number" min="0" value="' + (A.max || 5000) + '" inputmode="numeric">'
      + '<label class="t2-sw"><span><b>身上不够动用存款</b><em>钱庄的钱也拿来冻结</em></span><input type="checkbox" id="adBank"' + (A.bank ? ' checked' : '') + '><i></i></label>'
      + '<button class="pri" id="adGo">保存</button><button class="ghost" data-close>取消</button>';
    UI.open(html);
    bind('adGo', function () { var b = { on: $('adOn').checked, max: Math.floor(Number($('adMax').value) || 0), bank: $('adBank').checked }; UI.close(); call('/api/g2/autodefend', b); });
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
      var html = '<h3>' + K.ic('scroll') + ' 经营计划</h3><p class="sub">设定货单、补货和定价，由店伙计执行。每格店面需一名店伙计。</p>'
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
        + '<p class="t2-note">缺货不会自动从系统购买，请自行补货。</p>'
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
        UI.close(); call('/api/biz/bplan', { plots: plots(), plan: { items: items, market: st.market, import: false, price: st.price } });
      });
      bind('bpOff', function () { if (!confirm('取消所选铺子的经营计划？')) return; UI.close(); call('/api/biz/bplan', { plots: plots(), plan: null }); });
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
    var html = '<h3>' + K.ic('sell') + ' 余货出口</h3><p class="sub">农工每小时出口余货；单价低于设定比例时停止。</p>'
      + '<label class="t2-sw"><span><b>开启</b><em>要雇了农工才会执行</em></span><input type="checkbox" id="spOn"' + (sp.on ? ' checked' : '') + '><i></i></label>'
      + '<label class="fl">每样留够全镇几天的量</label><div class="gr-amts" id="spDays">' + [1, 2, 3, 5, 7].map(function (v) { return '<button data-d="' + v + '" class="' + ((sp.keepDays == null ? 2 : sp.keepDays) === v ? 'on' : '') + '">' + v + ' 天</button>'; }).join('') + '</div>'
      + '<label class="fl">出口价不低于行情的</label><div class="gr-amts" id="spPct">' + [30, 40, 50, 60, 70].map(function (v) { return '<button data-p="' + v + '" class="' + ((sp.minPct || 50) === v ? 'on' : '') + '">' + v + '%</button>'; }).join('') + '</div>'
      + '<p class="sub">比例越高，卖得越少、价越好。</p>'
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
    var D0 = D(), by = {};
    (D0.plots || []).forEach(function (p) {
      if (p.anchor === false || !p.owner || p.owner === me() || !p.buy) return;
      Object.keys(p.buy).forEach(function (k) { (by[k] = by[k] || []).push({ p: p, n: (p.shelf || {})[k] || 0, unit: p.buy[k] }); });
    });
    var ks = Object.keys(by).sort(function (a, b) { return itemName(a).localeCompare(itemName(b), 'zh'); });
    if (!ks.length) return K.empty('街坊货架暂无在售', '他人铺子上架后会显示在这里');
    return '<div class="mkt-bar"><b>货架直购 · ' + ks.length + ' 样</b><span>按店主定价购买</span></div><div class="sm-list">' + ks.map(function (k) {
      var L = by[k].sort(function (a, b) { return a.unit - b.unit; }), P = price(k), low = L[0].unit, tot = L.reduce(function (a, x) { return a + x.n; }, 0);
      return '<details class="sm-item"><summary>' + K.ic(k) + '<span><b>' + esc(itemName(k)) + '</b><em>' + L.length + ' 家 · ' + tot + ' ' + bu(k) + '</em></span><span class="sm-px"><b>' + gold(low) + '</b><em>最低 · 行情 ' + gold(P) + '</em></span><i class="sm-arr"></i></summary>'
        + '<div class="sm-shops">' + L.map(function (x) {
          var p = x.p, d = Math.round((x.unit / Math.max(1, P) - 1) * 100);
          var icKey = (window.TownBiz && TownBiz.USE_ICON[p.shop]) || 'grocery';
          return '<div class="sm-shop">' + K.ic(icKey) + '<span><b>' + esc(p.title || p.name) + '</b><em>' + esc(p.ownerName || '') + ' · ' + esc(UI.place(p)) + ' · ' + x.n + ' ' + bu(k) + '</em></span>'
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
    in: { stock: ['chart', '股份收入'], dividend: ['coin', '商铺分红'], reward: ['coin', '活动奖励'], interest: ['coin', '存款利息'], wage: ['coin', '帮工收入'], partner: ['coin', '合伙收入'], chamber: ['coin', '商会拨款'], unfreeze: ['coin', '解冻退回'], fee: ['coin', '手续费退回'], compensation: ['coin', '守地补偿'], shop: ['collect', '铺子收账'], station: ['sell', '出口'], market: ['market', '集市卖货'], contract: ['scroll', '合同交货'], deposit: ['coin', '押金退回'], grant: ['hall', '镇政府拨款'], refund: ['coin', '退款补偿'], topup: ['pay', '充值换金币'], land: ['buy', '卖地'], transfer: ['transfer', '街坊转来'] },
    out: { stock: ['chart', '买入股份'], stockGov: ['hall', '向财政购股'], fine: ['coin', '罚款'], partner: ['coin', '合伙支出'], chamber: ['coin', '商会支出'], freeze: ['coin', '冻结款'], fee: ['coin', '手续费'], seed: ['plant', '种子'], wage: ['user', '伙计工钱'], upkeep: ['grocery', '建筑开支（铺子、作坊、养殖、民宿）'], build: ['build', '盖房改造'], land: ['buy', '买地'], market: ['market', '集市进货'], shopbuy: ['grocery', '进店买货'], contract: ['scroll', '合同押金'], deposit: ['coin', '合同押金'], import: ['boat', '进口'], fert: ['fert', '化肥'], feed: ['fish', '饲料和鱼苗'], food: ['eat', '下馆子'], transfer: ['transfer', '转给街坊'], other: ['coin', '其他'] }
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
            return '<div class="sm-shop bk-line"><span><b>' + hm(x.at, true) + '</b><em>' + esc(x.note || m[1]) + (x.c > 1 ? ' ×' + x.c : '') + '</em></span><span class="sm-u"><b class="' + dir + '">' + (dir === 'in' ? '+' : '−') + gold(x.n) + '</b></span><button class="bk-del" data-bkd="' + x.id + '" aria-label="删掉这条">×</button></div>';
          }).join('') + '</div>' : '') + '</details>';
      }).join('');
    }
    return '<div class="bk-sum"><div><em>收入</em><b class="in">+' + gold(tin) + '</b></div><div><em>支出</em><b class="out">−' + gold(tout) + '</b></div><div><em>净</em><b class="' + (tin - tout >= 0 ? 'in' : 'out') + '">' + (tin - tout >= 0 ? '+' : '−') + gold(Math.abs(tin - tout)) + '</b></div></div>'
      + '<p class="sub">含冻结、解冻及存款收支；明细仅保留最近80条。</p>' + '<h5 class="bk-h">收入</h5><div class="sm-list">' + rows('in') + '</div><h5 class="bk-h">支出</h5><div class="sm-list">' + rows('out') + '</div>'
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
        if (a === 'dock') return openDock();
        if (a === 'defend') return openAutoDefend();
        if (a === 'bplan') return openBizPlan();
        if (a === 'sellplan') return openSellPlan();
        if (a === 'pay') return openPay();
      });
    });
  }

  /* ================= 充值：支付宝买积分，1 积分 = 1 金币 ================= */
  // 是否到账只看支付宝积分余额；跳回页面、点了购买都不算
  var PAY = { op: '', poll: 0 };
  var PAY_H = function () { return '<h3 class="pay-h">' + K.ic('pay') + ' 充值</h3>'; };
  var PAY_BY = '<p class="pay-by">' + K.ic('pay') + '<span>一人付 · 支付宝</span></p>';
  var isPhone = function () { return /Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(navigator.userAgent || ''); };
  function payOp() {
    // 一次兑换一个随机号：网络重试沿用，有结果后换新
    if (!PAY.op) { try { PAY.op = sessionStorage.getItem('payOp') || ''; } catch (e) {} }
    if (!PAY.op) { PAY.op = 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('payOp', PAY.op); } catch (e) {} }
    return PAY.op;
  }
  function payOpDone() { PAY.op = ''; try { sessionStorage.removeItem('payOp'); } catch (e) {} }
  function payStop() { if (PAY.poll) { clearTimeout(PAY.poll); PAY.poll = 0; } }
  function openPay() {
    payStop();
    UI.open(PAY_H() + '<p class="sub">加载中…</p><button class="ghost" data-close>关闭</button>');
    UI.api('/api/pay/info').then(function (r) { if (UI.sheet()) payPanel(r); }).catch(function (e) {
      UI.open(PAY_H() + '<p class="sub warn">' + esc(e.message || '支付服务暂不可用') + '</p><button class="pri" id="pyRe">重试</button><button class="ghost" data-close>关闭</button>');
      bind('pyRe', openPay);
    });
  }
  function payPanel(r) {
    var P = r.product || {}, opts = P.options || [], bal = r.balance || 0, pend = (r.pending || [])[0];
    var html = PAY_H()
      + '<div class="bz-stats"><div><em>积分余额</em><b>' + gold(bal) + '</b></div><div><em>金币</em><b>' + gold(r.gold || 0) + '</b></div><div><em>兑换比例</em><b>1 : 1</b></div></div>';
    if (pend) html += '<div class="bz-trade hot"><i></i><b>' + gold(pend.amount) + ' 积分兑换确认中</b><span>确认后自动到账</span></div>'
      + '<button class="pri" id="pyChk">刷新</button>';
    else if (bal > 0) html += '<label class="fl">兑换数量</label>'
      + '<div class="t2-two"><input class="fi" id="pyN" type="number" min="1" max="' + bal + '" value="' + bal + '" inputmode="numeric"><button class="ghost" id="pyAll">全部</button></div>'
      + '<button class="pri" id="pyGo">兑换金币</button>';
    html += '<h4 class="pay-s">购买积分</h4>' + (opts.length ? '<div class="t2-list">' + opts.map(function (o) {
      return '<div class="t2-row">' + K.ic('pay') + '<span>' + gold(o.qty) + ' 积分<em>可兑换 ' + gold(o.qty) + ' 金币</em></span>'
        + '<button class="t2-btn pay-buy" data-sku="' + esc(o.sku) + '">¥' + esc(o.price) + '</button></div>';
    }).join('') + '</div>' : '<p class="sub">暂无可购买的套餐</p>')
      + '<p class="sub">支付完成后以积分余额为准，积分需手动兑换为金币。</p>';
    var rec = r.recent || [];
    if (rec.length) html += '<h4 class="pay-s">兑换记录</h4><div class="t2-list">' + rec.map(function (x) {
      return '<div class="t2-row"><span>' + (x.st === 'done' ? '+' + gold(x.amount) + ' 金币' : gold(x.amount) + ' 积分 · 失败') + '<em>' + hm(x.at) + (x.st !== 'done' && x.msg ? ' · ' + esc(x.msg) : '') + '</em></span></div>';
    }).join('') + '</div>';
    html += PAY_BY + '<button class="ghost" data-close>关闭</button>';
    UI.open(html);
    bind('pyChk', openPay);
    bind('pyAll', function () { var n = $('pyN'); if (n) n.value = bal; });
    bind('pyGo', function () {
      var n = Math.floor(Number(($('pyN') || {}).value) || 0);
      if (!(n >= 1 && n <= bal)) return UI.toast('请输入 1–' + bal + ' 之间的整数');
      if (!confirm('兑换 ' + n + ' 积分为 ' + n + ' 金币？兑换后不可撤销。')) return;
      var b = $('pyGo'); if (b) { b.disabled = true; b.textContent = '兑换中…'; }
      UI.api('/api/pay/redeem', { amount: n, op: payOp() }, 'POST').then(function (x) {
        if (x.st === 'done' && x.same !== false) payOpDone();
        if (x.msg) UI.toast(x.msg);
        if (x.town) UI.render(x.town);
        openPay();
      }).catch(function (e) {
        // 明确失败才换新号；网络中断保留原号，再点即重试同一笔
        if (e && e.status === 400) payOpDone();
        UI.toast(e.message || '兑换失败');
        openPay();
      });
    });
    UI.sheet().querySelectorAll('.pay-buy').forEach(function (btn) {
      btn.addEventListener('click', function () {
        btn.disabled = true; btn.textContent = '请稍候…';
        UI.api('/api/pay/buy', { sku: btn.getAttribute('data-sku') }, 'POST').then(function (x) {
          if (!x.url && !x.qr) { btn.disabled = false; btn.textContent = '重试'; return UI.toast('未获取到支付链接，请重试'); }
          payQR(x, bal);
        }).catch(function (e) { btn.disabled = false; btn.textContent = '重试'; UI.toast(e.message); });
      });
    });
  }
  // 支付页：电脑显示二维码用手机支付宝扫；手机直接唤起支付宝，二维码兜底。开着时自动查余额
  function payQR(x, bal0) {
    var phone = isPhone();
    var exp = String(x.exp || '').slice(11, 16);
    var html = '<h3 class="pay-h">' + K.ic('pay') + ' 支付宝支付</h3>'
      + '<div class="pay-amt"><b>¥' + esc(x.price || '') + '</b><span>' + gold(x.qty || 0) + ' 积分</span></div>'
      + (x.qr ? '<div class="pay-qr"><img src="' + esc(x.qr) + '" alt="支付宝付款码" referrerpolicy="no-referrer"></div><p class="sub pay-c">' + (phone ? '也可用另一台设备的支付宝扫码' : '请使用手机支付宝扫码支付') + (exp ? ' · ' + exp + ' 前有效' : '') + '</p>' : '')
      + (phone && x.url ? '<button class="pri" id="pyApp">打开支付宝</button>' : '')
      + '<p class="sub pay-c" id="pyWait">支付完成后自动到账积分</p>'
      + '<button class="' + (phone && x.url ? 'ghost' : 'pri') + '" id="pyDone">我已支付</button><button class="ghost" id="pyBack">返回</button>' + PAY_BY;
    UI.open(html);
    var open = function () { if (x.url) location.href = x.url; };
    bind('pyApp', open);
    if (phone && x.url) open();
    bind('pyDone', openPay);
    bind('pyBack', openPay);
    // 每 4 秒查一次余额，最多 10 分钟；面板关掉就停
    var t0 = Date.now();
    (function tick() {
      payStop();
      PAY.poll = setTimeout(function () {
        if (!$('pyWait') || Date.now() - t0 > 600000) return payStop();
        UI.api('/api/pay/info').then(function (r) {
          if (!$('pyWait')) return;
          if ((r.balance || 0) > bal0) { UI.toast('积分已到账'); payPanel(r); return; }
          tick();
        }).catch(function () { tick(); });
      }, 4000);
    })();
  }
  // 从支付宝跳回（?pay=back）：打开充值页查余额，不视为支付成功
  (function () {
    if (!/[?&]pay=back\b/.test(location.search)) return;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
    var tries = 0;
    (function wait() { if (G().payOn && G().me) return openPay(); if (++tries < 40) setTimeout(wait, 500); })();
  })();

  /* 商号股：市场 → 商号 → 买入 / 回购 / 挂牌 / 注入 / 退市。 */
  function stockMarket(start, returnTo) {
    var stockApi = '/api/stock?ui=3';
    var entryBack = returnTo || function () { UI.pane('market'); };
    var tab = 'all', request = 0;
    var icons = { grocery: 'grocery', diner: 'eat', flower: 'flower', cafe: 'coffee', depot: 'depot', inn: 'home', farmshop: 'fert' };
    function mount(html, title, back) {
      UI.page('<div id="stockPage">' + html + '</div>', { title: title, back: back, backTo: null });
      return $('stockPage');
    }
    function load(id, render, back) {
      var seq = ++request;
      var box = mount('<p class="t2-note">载入中…</p>', '商号股', back);
      return UI.api(stockApi + (id ? '&id=' + encodeURIComponent(id) : '')).then(function (r) {
        if (seq === request && box === $('stockPage') && box.closest('.modal.open')) render(r);
      }).catch(function (e) {
        if (seq === request && box === $('stockPage') && box.closest('.modal.open')) mount('<p class="t2-note">' + esc(e.message) + '</p>', '商号股', back);
      });
    }
    function line(icon, label, sub, attr, right) {
      return '<button class="t2-line" ' + attr + '>' + K.ic(icon) + '<span class="t2-row-m"><b>' + esc(label) + '</b><em>' + esc(sub) + '</em></span>' + (right || '') + '<i class="t2-chev-r"></i></button>';
    }
    function stat(label, value, cls) { return '<div><em>' + esc(label) + '</em><b' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(value) + '</b></div>'; }
    function time(at) {
      if (!at) return '尚无成交';
      var d = new Date(at + 8 * 3600000);
      return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
    }
    function home() { load('', board, entryBack); }
    function shop(id) { load(id, info, start && returnTo ? entryBack : home); }
    function board(r) {
      var rule = r.rule, rows = r.list.filter(function (p) { return tab === 'all' || (tab === 'mine' ? p.held : p.fiscal); });
      var tabs = [['all', '全镇'], ['mine', '我的持股'], ['fiscal', '财政持股']];
      var delisted = r.delisted || [];
      var html = '<div class="t2-tabs">' + tabs.map(function (t) {
        return '<button class="' + (tab === t[0] ? 'on' : '') + '" data-st-tab="' + t[0] + '"><span>' + t[1] + '</span></button>';
      }).join('') + '</div><p class="t2-note">1,000 股按基准价挂出 · 挂单限基准 ±' + Math.round((rule.band || 0.2) * 100) + '% · 成交税 ' + Math.round((rule.tax || 0.05) * 100) + '% · 收账按股分红 · 持股超 ' + (rule.control || 60) + '% 易主</p>'
        + (r.crowd ? '<p class="t2-note">镇外散户' + (r.crowd.note ? '：' + esc(r.crowd.note) : (r.crowd.bias > 0 ? '偏买' : r.crowd.bias < 0 ? '偏卖' : '买卖都有')) + '</p>' : '');
        + (tab === 'fiscal' ? '<p class="t2-note">财政 AI 每日最多买 ' + gold(rule.fiscalDaily) + '，上限 ' + rule.fiscalShares + '%；管理员可用财政余额不限额购股或挂卖。</p>' : '')
        + (tab === 'all' && r.listing && !r.listing.listed ? '<div class="t2-rows">'
          + line('chart', r.listing.qualified ? '筹备上市' : '上市资格', '可上市资产 ' + gold(r.listing.estimate) + ' / ' + gold(rule.minValue) + ' 金币', 'id="stListing"')
          + '</div>' : '')
        + '<div class="t2-rows">' + (rows.length ? rows.map(function (p) {
          var tags = [];
          if (p.phase) tags.push(p.phase);
          if (p.risk) tags.push('风险警示');
          tags.push(tab === 'fiscal' ? '财政 ' + p.fiscal + ' 股' : p.held ? '持有 ' + p.held + ' 股' : p.owner + ' 掌柜');
          tags.push(p.ipo ? '发行余 ' + p.ipo + ' 股' : (p.offers ? p.offers + ' 单出售' : '暂无卖单'));
          var up = p.previous && p.price !== p.previous ? (p.price > p.previous ? '↑ ' : '↓ ') : '';
          var right = '<b>' + (p.price ? up + gold(p.price) : (p.per ? '估 ' + gold(p.per) : '—')) + '</b>';
          return line(icons[p.use] || 'grocery', p.title, tags.join(' · '), 'data-st-shop="' + esc(p.id) + '"', right);
        }).join('') : K.empty(tab === 'all' ? '暂无上市商号' : '暂无持股', tab === 'all' ? '新商号挂牌后会显示在这里' : '前往全镇选股')) + '</div>'
        + (tab === 'all' && delisted.length ? '<div class="pane-head"><h3>近期退市</h3></div><div class="t2-list">' + delisted.map(function (d) {
          return '<div class="t2-row">' + K.ic('scroll') + '<span>' + esc(d.title) + '<em>' + esc(d.owner) + ' · ' + esc(d.why) + '</em></span><b>' + time(d.at) + '</b></div>';
        }).join('') + '</div>' : '');
      var box = mount(html, '商号股', entryBack);
      box.querySelectorAll('[data-st-tab]').forEach(function (b) { b.onclick = function () { tab = b.dataset.stTab; board(r); }; });
      box.querySelectorAll('[data-st-shop]').forEach(function (b) { b.onclick = function () { shop(b.dataset.stShop); }; });
      if ($('stListing')) $('stListing').onclick = function () { listingPage(r); };
    }
    function listingPage(r) {
      var d = r.listing, rule = r.rule, issue = rule.issue || 1000;
      var html = '<div class="bz-stats four">' + stat('可上市估值', gold(d.estimate)) + stat('固定发行', issue + ' 股') + stat('基准发行价', gold(d.price) + '/股') + stat('上市费', gold(rule.listingFee)) + '</div>'
        + '<p class="t2-note">交上市费后，全部 ' + issue + ' 股按基准价挂出。玩家、镇外散户和镇财政都能买。卖掉的钱归你，成交扣 ' + Math.round((rule.tax || 0.05) * 100) + '% 税。没卖掉的显示为发行剩余。要改售价，先按现价买回再挂。收账按持股记进流水。</p>'
        + '<div class="pane-head"><h3>拟上市资产 · ' + d.assets.length + ' 处</h3></div>'
        + '<div class="t2-list">' + (d.assets.length ? d.assets.map(function (p) {
          return '<div class="t2-row">' + K.ic('lot') + '<span>' + esc(p.title) + '<em>(' + p.x + ', ' + p.y + ')</em></span><b>' + gold(p.value) + '</b></div>';
        }).join('') : K.empty('暂无可上市资产')) + '</div>';
      if (!d.qualified) html += '<p class="t2-note">距离上市门槛还差 ' + gold(rule.minValue - d.estimate) + ' 金币估值。</p>';
      else if (r.cash < rule.listingFee) html += '<p class="t2-note">可用 ' + gold(r.cash) + '，还差 ' + gold(rule.listingFee - r.cash) + ' 金币上市费。</p>';
      else html += '<button class="pri pg-cta" id="stPublish">缴纳 ' + gold(rule.listingFee) + ' 并上市（每股 ' + gold(d.price) + '）</button>';
      var box = mount(html, '筹备上市', home), submit = $('stPublish');
      if (!submit) return;
      submit.onclick = function () {
        if (!confirm('支付 ' + gold(rule.listingFee) + ' 金币上市？全部 ' + issue + ' 股按每股 ' + gold(d.price) + ' 挂出。')) return;
        submit.disabled = true;
        UI.api(stockApi, { op: 'list', total: issue, price: d.price, draft: d.draft }, 'POST').then(function (out) {
          UI.toast(out.msg);
          if (box === $('stockPage') && box.closest('.modal.open')) info(out);
        }).catch(function (e) { UI.toast(e.message); submit.disabled = false; });
      };
    }
    function info(r) {
      var p = r.shop, rule = r.rule || {}, held = p.held, free = p.free != null ? p.free : held;
      var canManageFiscal = Number.isFinite(r.fiscalCash);
      var fiscalOrder = canManageFiscal && p.orders.find(function (o) { return o.fiscal; });
      var history = p.trades.slice().reverse();
      var back = start && returnTo ? entryBack : home;
      var html = '<div class="guide-hero">' + K.ic(icons[p.use] || 'grocery', 'xl') + '<div><b>' + esc(p.title) + '</b><span>'
        + esc(p.owner) + ' 掌柜 · ' + p.total + ' 股 · 我持有 ' + held + ' 股' + (p.ipo ? ' · 发行剩余 ' + p.ipo + ' 股' : '') + (p.issuePrice ? ' · 发行价 ' + gold(p.issuePrice) : '') + '</span></div></div>'
        + (p.risk ? '<div class="bk-warn">' + K.ic('lock') + '<span><b>风险警示：' + esc(p.risk) + '</b>连续亏损 ' + (rule.delistLossDays || 7) + ' 天或估值跌破 ' + gold(rule.delistValue || 50000) + ' 将强制退市</span></div>' : '')
        + (p.idle ? '<div class="bk-warn">' + K.ic('lock') + '<span><b>盘口没有卖单</b>基准价每 ' + (rule.idleHours || 6) + ' 小时降一档，报价市值跌破 ' + gold(rule.delistValue || 50000) + ' 将退市。再上市需再交 ' + gold(rule.listingFee || 500000) + '。外部股东按资产价清算。</span></div>' : '')
        + '<div class="bz-stats four">'
        + stat(p.company ? '商号估值' : '整铺估值', gold(p.value != null ? p.value : p.estimate))
        + stat('每股估值', gold(p.per || Math.max(1, Math.ceil((p.estimate || 0) / p.total))))
        + stat('资产净值', gold(p.estimate))
        + stat('近七日分红', gold(p.week), p.week > 0 ? 'in' : '') + '</div>'
        + (p.band ? '<p class="t2-note">价格基准 ' + gold(p.band.mid) + '（估值 ' + gold(p.band.value) + ' · 市值 ' + gold(p.band.market) + '）· 可挂 ' + gold(p.band.low) + '–' + gold(p.band.high) + ' · 成交税 ' + Math.round((rule.tax || 0.05) * 100) + '%</p>' : '')
        + '<p class="t2-note">最近成交 ' + (p.price ? gold(p.price) + '/股（' + time(p.at) + '）' : '尚无成交')
        + (p.company ? ' · 收账自动按股分红 · 持股超 ' + (rule.control || 60) + '%（' + (p.control || 601) + ' 股）易主' : ' · 公示期间停牌，整铺收购款按股分配')
        + (p.earnings ? ' · 7日日均利润 ' + (p.earnings >= 0 ? '+' : '') + gold(p.earnings) : '') + '</p>'
        + (history.length > 1 ? '<div class="pane-head"><h3>成交走势</h3>' + spark(history.map(function (t) { return t.price; }), 128, 30) + '</div>' : '')
        + (p.phase ? '<p class="t2-note">' + esc(p.phase) + ' · 暂停交易</p>' : '')
        + (free > 0 && !p.phase ? '<button class="pri pg-cta" id="stOffer">' + K.ic('sell') + ' 挂牌出售自由股（可售 ' + free + ' 股）</button>' : '')
        + (p.ipo && p.mine && !p.phase ? '<p class="t2-note">发行剩余 ' + p.ipo + ' 股，按基准价挂着。别人买走，钱进你的账（扣税）。要改价，先按现价买回，再在价格带里挂。</p>' : '')
        + (canManageFiscal && p.fiscal && !p.phase ? '<button class="ghost bz-line" id="stOfferFiscal">' + K.ic('hall') + (fiscalOrder ? '重挂财政卖单' : '出售财政持股') + ' · ' + p.fiscal + ' 股</button>' : '')
        + (fiscalOrder ? '<button class="ghost bz-line" id="stCancelFiscal">撤销财政卖单 · 剩 ' + fiscalOrder.n + ' 股</button>' : '')
        + '<div class="pane-head"><h3>卖单</h3></div><div class="t2-rows">' + (p.orders.length ? p.orders.map(function (o, i) {
          var ico = o.fiscal ? 'hall' : o.npc ? 'people' : 'coin';
          if (p.phase) return '<div class="t2-row">' + K.ic(ico) + '<span>' + esc(o.seller) + '<em>剩 ' + o.n + ' 股</em></span><b>' + gold(o.price) + ' / 股</b></div>';
          var act = o.mine ? (o.ipo ? (canManageFiscal ? '买回 / 财政买' : '买回') : (canManageFiscal ? '财政买 / 撤单' : '撤单')) : '买入';
          return line(ico, o.seller, '剩 ' + o.n + ' 股 · ' + act, 'data-st-order="' + i + '"', '<b>' + gold(o.price) + ' / 股</b>');
        }).join('') : K.empty('暂无卖单')) + '</div>'
        + '<div class="pane-head"><h3>股东</h3></div><div class="t2-list">' + p.holders.map(function (h) {
          var hIco = h.controls ? 'flag' : h.fiscal ? 'hall' : h.npc ? 'people' : 'user';
          var pct = Math.round(h.n / p.total * 1000) / 10;
          return '<div class="t2-row">' + K.ic(hIco) + '<span>' + esc(h.name) + (h.controls ? ' <em>经营者</em>' : '') + '</span><b>' + h.n + ' 股 (' + pct + '%)</b></div>';
        }).join('') + '</div>'
        + '<div class="pane-head"><h3>最近成交</h3></div><div class="t2-list">' + (p.trades.length ? p.trades.slice(0, 8).map(function (t) {
          var tag = t.ipo ? ' · 发行' : t.fiscal ? ' · 财政' : t.npc ? ' · 散户' : '';
          return '<div class="t2-row">' + K.ic(t.fiscal ? 'hall' : t.npc ? 'people' : 'coin') + '<span>' + time(t.at) + '<em>' + t.n + ' 股' + tag + '</em></span><b>' + gold(t.price) + ' / 股</b></div>';
        }).join('') : K.empty('暂无成交')) + '</div>'
        + (p.company ? '<div class="pane-head"><h3>商号资产 · ' + p.assets.length + ' 处</h3></div><div class="t2-rows">' + p.assets.map(function (a, i) {
          return line('lot', a.title, '(' + a.x + ', ' + a.y + ')', 'data-st-asset="' + i + '"');
        }).join('') + '</div>'
          + (p.mine && p.injectable && p.injectable.length ? '<button class="ghost bz-line" id="stInject">' + K.ic('buy') + ' 注入名下新地产（' + p.injectable.length + ' 处可选）</button>' : '')
          + (p.mine && p.buyout ? '<button class="ghost bz-line" id="stWithdraw">' + (p.buyout.due ? '私有化退市（每股 ' + gold(p.buyout.per) + ' · 需 ' + gold(p.buyout.due) + '）' : '退出上市（资产归个人）') + '</button>' : '')
          : '<button class="ghost bz-line" id="stLocate">' + K.ic('pin') + ' 在地图上查看</button>');
      var box = mount(html, p.company ? '商号详情' : '商铺详情', back);
      if ($('stOffer')) $('stOffer').onclick = function () { form(r, null, free); };
      if ($('stOfferFiscal')) $('stOfferFiscal').onclick = function () { form(r, null, p.fiscal, true); };
      if ($('stCancelFiscal')) $('stCancelFiscal').onclick = function () {
        if (confirm('撤销这张财政卖单？')) send(r, this, { op: 'cancel', order: fiscalOrder.id, fiscal: true });
      };
      box.querySelectorAll('[data-st-order]').forEach(function (b) {
        b.onclick = function () {
          var o = p.orders[Number(b.dataset.stOrder)];
          if (o.mine && !o.ipo && !canManageFiscal) {
            if (confirm('撤掉这张卖单？')) send(r, b, { op: 'cancel', order: o.id });
          } else {
            form(r, o, o.n);
          }
        };
      });
      function locate(a) { var q = UI.plotAt(a.x, a.y); if (q) { UI.close(); UI.focus(q); } }
      if ($('stLocate')) $('stLocate').onclick = function () { locate(p); };
      box.querySelectorAll('[data-st-asset]').forEach(function (b) { b.onclick = function () { locate(p.assets[Number(b.dataset.stAsset)]); }; });
      if ($('stInject')) $('stInject').onclick = function () { injectPage(r); };
      if ($('stWithdraw')) $('stWithdraw').onclick = function () {
        var bo = p.buyout || { per: 0, due: 0 };
        var msg = bo.due ? '以每股 ' + gold(bo.per) + ' 金币私有化回购外部全部持股，共支付 ' + gold(bo.due) + ' 金币并退市？已缴上市费不退。'
          : '退出上市并撤回挂单？已缴上市费不会退回。';
        if (!confirm(msg)) return;
        var button = this;
        button.disabled = true;
        UI.api(stockApi, { op: 'withdraw', id: p.id, due: bo.due }, 'POST').then(function (out) {
          UI.toast(out.msg);
          if (box === $('stockPage') && box.closest('.modal.open')) home();
        }).catch(function (e) { UI.toast(e.message); button.disabled = false; });
      };
    }
    function injectPage(r) {
      var p = r.shop, list = p.injectable || [];
      var html = '<p class="t2-note">将名下未上市的土地或铺子并入「' + esc(p.title) + '」，商号资产净值与估值会同步上升，总股数仍为 ' + p.total + ' 股。</p>'
        + '<div class="t2-rows">' + list.map(function (a, i) {
          return line('lot', a.title, '(' + a.x + ', ' + a.y + ') · 估值 ' + gold(a.value), 'data-st-in="' + i + '"');
        }).join('') + '</div>';
      var box = mount(html, '注入地产', function () { info(r); });
      box.querySelectorAll('[data-st-in]').forEach(function (b) {
        b.onclick = function () {
          var a = list[Number(b.dataset.stIn)];
          if (!confirm('把「' + a.title + '」注入商号？注入后不能单独出售或拆除。')) return;
          send(r, b, { op: 'inject', x: a.x, y: a.y });
        };
      });
    }
    function form(r, order, max, sellFiscal) {
      var p = r.shop;
      var back = function () { info(r); };
      var canManageFiscal = Number.isFinite(r.fiscalCash);
      var buyback = order && order.mine && order.ipo;
      var mineOrder = order && order.mine;
      var canBuyFiscal = order && !order.fiscal && canManageFiscal;
      var accountOpts = [];
      if (order) {
        if (!mineOrder) accountOpts.push(['personal', '个人账户 · ' + gold(r.cash) + ' 金币']);
        else if (buyback) accountOpts.push(['personal', '个人买回（钱付给卖家，扣成交税）']);
        if (canBuyFiscal) accountOpts.push(['fiscal', '镇财政 · ' + gold(r.fiscalCash) + ' 金币']);
      }
      var titleText = !order ? (sellFiscal ? '出售财政持股' : '挂牌出售')
        : (buyback && !canBuyFiscal) ? '买回发行股' : (mineOrder && !buyback) ? '卖单操作' : '买入股份';
      var band = p.band || { low: 1, high: 999999, mid: p.per || p.issuePrice || 1 };
      var taxPct = Math.round(((r.rule || {}).tax || 0.05) * 100);
      var html = '<p class="t2-note">' + esc(p.title) + (sellFiscal ? ' · 镇财政' : order ? ' · ' + esc(order.seller) : '') + '</p>'
        + (accountOpts.length > 1 ? '<label class="fl" for="stAccount">交易方式</label><select class="fi" id="stAccount">'
          + accountOpts.map(function (opt) { return '<option value="' + opt[0] + '">' + esc(opt[1]) + '</option>'; }).join('') + '</select>' : '')
        + '<label class="fl" for="stQty">股数（最多 ' + max + ' 股）</label><input class="fi" id="stQty" type="number" inputmode="numeric" min="1" max="' + max + '" step="1" value="1">'
        + (order ? '<p class="t2-note">' + (buyback ? '发行价每股 ' : '每股 ') + gold(order.price) + ' 金币' + (!canBuyFiscal ? ' · 可用 ' + gold(r.cash) : '') + ' · 成交扣 ' + taxPct + '% 税，钱付给卖家</p>'
          : '<label class="fl" for="stPrice">每股金币（' + gold(band.low) + '–' + gold(band.high) + '）</label><input class="fi" id="stPrice" type="number" inputmode="numeric" min="' + band.low + '" max="' + band.high + '" step="1" value="' + band.mid + '">'
            + '<p class="t2-note">基准 ' + gold(band.mid) + '，上下不超过 ' + Math.round(((r.rule || {}).band || 0.2) * 100) + '%。成交扣 ' + taxPct + '% 税。</p>')
        + '<p class="t2-note" id="stTotal"></p>'
        + '<button class="pri pg-cta" id="stSubmit">' + (order ? '确认买入' : '确认挂牌') + '</button>'
        + (mineOrder && !buyback ? '<button class="ghost danger bz-line" id="stCancelMine">撤掉这张卖单</button>' : '');
      mount(html, titleText, back);
      var n = $('stQty'), pr = $('stPrice'), go = $('stSubmit'), account = $('stAccount');
      var onlyFiscalBuy = order && mineOrder && !buyback && canBuyFiscal;
      function usesFiscal() { return onlyFiscalBuy || (!!account && account.value === 'fiscal'); }
      function isBuybackNow() { return buyback && !usesFiscal(); }
      function update() {
        var qty = Number(n.value), price = order ? order.price : Number(pr.value);
        var valid = Number.isInteger(qty) && qty >= 1 && qty <= max && Number.isInteger(price) && price >= (order ? 1 : band.low) && price <= (order ? 999999 : band.high);
        var fisc = usesFiscal();
        var pay = order && !fisc;
        var insufficient = order && ((fisc && qty * price > r.fiscalCash) || (pay && qty * price > r.cash));
        go.disabled = !!go.dataset.sending || !valid || insufficient;
        if (order) {
          go.textContent = isBuybackNow() ? '确认买回' : fisc ? '确认用财政买入' : '确认买入';
        }
        var net = Math.max(0, qty * price - Math.floor(qty * price * (((r.rule || {}).tax) || 0.05)));
        $('stTotal').textContent = !valid ? '' : isBuybackNow()
          ? ('付给卖家 ' + gold(qty * price) + '，扣税后回到账上 ' + gold(net) + (insufficient ? ' · 金币不足' : ''))
          : ('合计 ' + gold(qty * price) + ' 金币' + (order ? ' · 卖方约到手 ' + gold(net) : '') + (insufficient ? (fisc ? ' · 财政余额不足' : ' · 金币不足') : ''));
      }
      n.oninput = update;
      if (pr) pr.oninput = update;
      if (account) account.onchange = update;
      update();
      go.onclick = function () {
        var fiscal = !!sellFiscal || usesFiscal(), price = order ? order.price : +pr.value, qty = +n.value;
        if (sellFiscal && !confirm('以每股 ' + gold(price) + ' 金币挂牌出售 ' + qty + ' 股财政持股？')) return;
        if (isBuybackNow() && !confirm('以 ' + gold(qty * price) + ' 金币向卖家买回 ' + qty + ' 股？扣税后回到你的账上，股份可以改价再挂。')) return;
        if (usesFiscal() && !confirm('用镇财政支付 ' + gold(qty * price) + ' 金币，买入 ' + qty + ' 股？')) return;
        send(r, go, { op: order ? 'buy' : 'offer', order: order && order.id, price: price, n: qty, fiscal: fiscal }, update);
      };
      if ($('stCancelMine')) $('stCancelMine').onclick = function () {
        if (confirm('撤掉这张卖单？')) send(r, this, { op: 'cancel', order: order.id });
      };
    }
    function send(r, button, values, onError) {
      if (button.disabled) return;
      button.disabled = true;
      button.dataset.sending = '1';
      var box = $('stockPage');
      UI.api(stockApi, Object.assign({ id: r.shop.id }, values), 'POST').then(function (out) {
        UI.toast(out.msg);
        if (box === $('stockPage') && box.closest('.modal.open')) info(out);
      }).catch(function (e) {
        UI.toast(e.message);
        delete button.dataset.sending;
        button.disabled = false;
        if (onError) onError();
      });
    }
    if (start) shop(start); else home();
  }

  window.TownEcon = {
    stock: stockMarket,
    shopFlowHTML: shopFlowHTML, shelfMarketHTML: shelfMarketHTML, bindShelfMarket: bindShelfMarket, buyFromShop: buyFromShop, bizPlan: openBizPlan, workshopPlanHTML: workshopPlanHTML, bindWorkshopPlan: bindWorkshopPlan, sellPlan: openSellPlan, bookFold: bookFold, bookBody: bookBody, bindBook: bindBook, bu: bu, su: su, board: openBoard, boardHTML: boardHTML, eventHTML: eventHTML, salesHTML: salesHTML, popSales: popSales, ranch: openRanch, eatHTML: eatHTML, bindEat: bindEat,
    stealInfo: stealInfo, steal: steal, scarecrow: scarecrow, dock: openDock, autoDefend: openAutoDefend, 
    mineTools: mineTools, bindMine: bindMine, pay: openPay, price: price, itemName: itemName
  };
  if (UI.data()) UI.render(UI.data());
})();


