/* 荆紫关 2.0 优化界面：行情牌、铺子实时成交和进账飘字、养殖、饭馆吃饭、偷菜和稻草人、码头（打鱼、夜里黑市）、
 * 自动守地、批量种植计划、举报私烟。依赖 index.html 的 window.TownUI 和 town2.js 的组件。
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
    html += '<div class="ec-pop">'
      + '<div>' + K.ic('people') + '<span><em>常住</em><b>' + gold(e.N || 0) + ' 人</b></span></div>'
      + '<div>' + K.ic('bus') + '<span><em>今天游客</em><b>' + gold(e.T || 0) + '</b></span></div>'
      + '<div>' + K.ic('bowl') + '<span><em>买得到吃的</em><b class="' + (((e.sat || {}).basic || 0) < 70 ? 'out' : 'in') + '">' + ((e.sat || {}).basic || 0) + '%</b></span></div></div>';
    GROUPS.forEach(function (g) {
      var ks = g[1].filter(function (k) { return I[k]; });
      if (!ks.length) return;
      html += '<div class="ec-grp"><h4>' + g[0] + '</h4><div class="ec-rows">' + ks.map(function (k) {
        var it = I[k], pct = Math.max(4, Math.min(100, Math.round(it.P / (it.P0 * 2.2) * 100))), mid = Math.round(1 / 2.2 * 100);
        return '<div class="ec-row">' + K.ic(k) + '<span class="ec-n"><b>' + esc(it.name) + '<i class="ec-bu">/' + bu(k) + '</i>' + (it.glut ? '<i class="bag-glut">过剩 ' + it.days + ' 天</i>' : '') + '</b><em>原价 ' + it.P0 + (compact ? '' : ' · 收购站 ' + it.station + (it.imp ? ' · 进口 ' + it.imp : '')) + '</em></span>'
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
  function openBoard() {
    var e = E(), hist = (e.hist || []).slice(0, 7).reverse();
    var html = '<h3>' + K.ic('chart') + ' 行情牌</h3><p class="sub">批发价：全镇缺货就涨、卖不动就跌，每天最多涨跌一成二。铺子在这个价上加价卖给客人；收购站按六成兜底，额度有限</p>'
      + boardHTML(false) + trendHTML();
    if (hist.length > 1) {
      var mx = Math.max.apply(null, hist.map(function (h) { return h.sold || 0; })) || 1;
      html += '<div class="ec-grp"><h4>最近几天全镇成交</h4><div class="ec-hist">' + hist.map(function (h) {
        return '<div><i style="height:' + Math.max(4, Math.round((h.sold || 0) / mx * 100)) + '%"></i><em>' + String(h.d || '').slice(5) + '</em><b>' + gold(h.sold || 0) + '</b></div>';
      }).join('') + '</div></div>';
    }
    html += '<button class="ghost" data-close>关闭</button>';
    UI.open(html);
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
      + '<p class="sub warn">违法：被抓或被举报，没收、罚 30%（至少 500）、拘留 ' + (C.hours || 4) + ' 小时、作坊查封</p>';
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
  function openPlan(pre) {
    var farms = (D().plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false && p.kind !== 'shop'; });
    if (!farms.length) return UI.toast('还没有田');
    var sel = {}, plan = 'auto';
    (pre || []).forEach(function (p) { sel[p.x + ',' + p.y] = 1; });
    if (!pre || !pre.length) farms.forEach(function (p) { sel[p.x + ',' + p.y] = 1; });
    var hands = (((D().biz || {}).me || {}).staff || []).filter(function (s) { return s.role === 'farm'; }).length;
    var crops = cfg().crops || {};
    function draw() {
      var n = Object.keys(sel).length;
      var cells = farms.filter(function (p) { return sel[p.x + ',' + p.y]; }).reduce(function (a, p) { return a + (p.n || 1); }, 0);
      var opts = ['auto', 'same'].concat(Object.keys(crops).filter(function (k) { return !crops[k].hidden; }), ['none']);
      var html = '<h3>' + K.ic('plan') + ' 种植计划</h3><p class="sub">选几块地，定好收完以后种什么，农工每分钟巡一遍照着办。' + (hands ? '你有 ' + hands + ' 个农工，能管 ' + hands * 8 + ' 块' : '还没雇农工：计划先存着，雇了人才会自动执行') + '</p>'
        + '<div class="ec-plan-head"><b>已选 ' + n + ' 块 · ' + cells + ' 格</b><button class="t2-btn ghost" id="plAll">全选</button><button class="t2-btn ghost" id="plNone">清空</button></div>'
        + '<div class="ec-plots">' + farms.map(function (p) {
          var k = p.x + ',' + p.y, on = !!sel[k];
          return '<button data-pk="' + k + '" class="' + (on ? 'on' : '') + '">' + K.ic(p.crop || 'soil') + '<span><b>' + esc(p.title || (p.crop ? p.name : '空地')) + '</b><em>' + (p.n || 1) + ' 格 · ' + esc(p.plan ? planName(p.plan) : '原样补种') + '</em></span><i></i></button>';
        }).join('') + '</div>'
        + '<label class="fl">收完以后</label><div class="ec-opts">' + opts.map(function (k) {
          var c = crops[k], sub = k === 'auto' ? '挑现在每小时最赚的' : k === 'same' ? '上一茬种什么还种什么' : k === 'none' ? '收完不再种' : '行情 ' + price(k) + ' · ' + UI.span(c.grow);
          return '<button data-po="' + k + '" class="' + (plan === k ? 'on' : '') + '">' + K.ic(k === 'auto' ? 'chart' : k === 'same' ? 'plant' : k === 'none' ? 'soil' : k) + '<b>' + esc(planName(k).replace(/^种/, '')) + '</b><em>' + esc(sub) + '</em></button>';
        }).join('') + '</div>'
        + '<button class="pri" id="plGo"' + (n ? '' : ' disabled') + '>' + K.ic('plan') + ' 这 ' + n + ' 块改成「' + esc(planName(plan)) + '」</button><button class="ghost" data-close>取消</button>';
      UI.open(html);
      var sh = UI.sheet();
      sh.querySelectorAll('[data-pk]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-pk'); if (sel[k]) delete sel[k]; else sel[k] = 1; draw(); }); });
      sh.querySelectorAll('[data-po]').forEach(function (b) { b.addEventListener('click', function () { plan = b.getAttribute('data-po'); draw(); }); });
      bind('plAll', function () { farms.forEach(function (p) { sel[p.x + ',' + p.y] = 1; }); draw(); });
      bind('plNone', function () { sel = {}; draw(); });
      bind('plGo', function () {
        var plots = Object.keys(sel).map(function (k) { var a = k.split(','); return { x: +a[0], y: +a[1] }; });
        UI.close(); call('/api/biz/plan', { plots: plots, plan: plan });
      });
    }
    draw();
  }

  /* ================= 举报私烟 ================= */
  function report(uid) {
    var p = (D().plots || []).find(function (q) { return q.owner === uid && q.anchor !== false; });
    if (!p) return UI.toast('他没有地，举报不了');
    var dep = G().reportDeposit || 50;
    if (!confirm('举报他贩卖私烟？\n押 ' + dep + ' 金币。他仓库里有私烟、或作坊正在卷，当场核实：退押金、拿罚款两成；没现货交镇政府核实，不实押金充公。')) return;
    UI.close(); call('/api/g2/report', xy(p));
  }

  /* ================= 今日账本：钱从哪来、到哪去 ================= */
  var BOOK = {
    in: { shop: ['collect', '铺子收账'], station: ['sell', '外销（收购站）'], market: ['market', '集市卖货'], contract: ['scroll', '合同交货'], grant: ['hall', '镇政府拨款'], land: ['buy', '卖地'], transfer: ['transfer', '街坊转来'] },
    out: { seed: ['plant', '种子（含伙计补种）'], wage: ['user', '伙计工钱'], upkeep: ['grocery', '铺子开支（进账不够从身上扣）'], build: ['build', '盖房、改造'], land: ['buy', '买地'], market: ['market', '集市进货'], contract: ['scroll', '合同押金'], import: ['boat', '进口'], fert: ['fert', '化肥'], feed: ['fish', '鱼苗'], food: ['eat', '下馆子'], transfer: ['transfer', '转给街坊'], other: ['coin', '打鱼、稻草人等'] }
  };
  function bookHTML(which) {
    var M = G().me || {}, b = which === 'prev' ? M.bookPrev : M.book;
    if (!b) return K.empty(which === 'prev' ? '昨天没有记账' : '今天还没有进出账', '收账、外销、种子、工钱、开支都会记在这里');
    var sum = function (o) { return Object.keys(o || {}).reduce(function (a, k) { return a + o[k]; }, 0); };
    var tin = sum(b.in), tout = sum(b.out);
    function rows(dir) {
      var o = b[dir] || {}, ks = Object.keys(o).sort(function (x, y) { return o[y] - o[x]; });
      if (!ks.length) return '<p class="sub">没有</p>';
      var mx = Math.max.apply(null, ks.map(function (k) { return o[k]; })) || 1;
      return ks.map(function (k) {
        var m = (BOOK[dir][k] || ['coin', k]);
        return '<div class="bk-row">' + K.ic(m[0]) + '<span>' + m[1] + '</span><i class="bk-bar ' + dir + '"><i style="width:' + Math.max(4, Math.round(o[k] / mx * 100)) + '%"></i></i><b class="' + dir + '">' + (dir === 'in' ? '+' : '−') + gold(o[k]) + '</b></div>';
      }).join('');
    }
    return '<div class="bk-sum"><div><em>收入</em><b class="in">+' + gold(tin) + '</b></div><div><em>支出</em><b class="out">−' + gold(tout) + '</b></div><div><em>净</em><b class="' + (tin - tout >= 0 ? 'in' : 'out') + '">' + (tin - tout >= 0 ? '+' : '−') + gold(Math.abs(tin - tout)) + '</b></div></div>'
      + '<h5 class="bk-h">收入</h5>' + rows('in') + '<h5 class="bk-h">支出</h5>' + rows('out');
  }
  var bookTab = 'today';
  function bookFold() {
    var M = G().me || {}, b = M.book || {}, sum = function (o) { return Object.keys(o || {}).reduce(function (a, k) { return a + o[k]; }, 0); };
    var net = sum(b.in) - sum(b.out);
    var inner = '<div class="bz-seg bk-seg"><button data-bk="today" class="' + (bookTab === 'today' ? 'on' : '') + '"><b>今天</b></button><button data-bk="prev" class="' + (bookTab === 'prev' ? 'on' : '') + '"><b>昨天</b></button></div><div id="bkBody">' + bookHTML(bookTab === 'prev' ? 'prev' : 'today') + '</div>';
    return K.fold('m-book', 'scroll', '今日账本', M.book ? '净 ' + (net >= 0 ? '+' : '−') + gold(Math.abs(net)) : '钱从哪来、到哪去', inner, false);
  }
  function bindBook(root) {
    root.querySelectorAll('[data-bk]').forEach(function (x) { x.addEventListener('click', function (ev) { ev.stopPropagation(); bookTab = x.getAttribute('data-bk'); root.querySelectorAll('[data-bk]').forEach(function (y) { y.classList.toggle('on', y === x); }); var bd = root.querySelector('#bkBody'); if (bd) bd.innerHTML = bookHTML(bookTab === 'prev' ? 'prev' : 'today'); }); });
  }

  /* ================= 仓库页加的入口 ================= */
  function mineTools() {
    var A = (G().me || {}).autoDefend || {};
    return '<div class="t2-grid ec-tools">'
      + '<button data-ec="board">' + K.ic('chart') + '<b>行情牌</b><span>' + (E().event ? '今日：' + esc(E().event.name) : gold(E().N || 0) + ' 人 · 游客 ' + (E().T || 0)) + '</span></button>'
      + '<button data-ec="plan">' + K.ic('plan') + '<b>种植计划</b><span>批量给农工定</span></button>'
      + '<button data-ec="dock">' + K.ic('boat') + '<b>码头</b><span>' + ((G().me || {}).trip ? '船在江上' : '打鱼 · 夜市') + '</span></button>'
      + '<button data-ec="defend">' + K.ic('lock') + '<b>自动守地</b><span>' + (A.on ? '开着 · 最多 ' + gold(A.max || 0) : '关着') + '</span></button></div>';
  }
  function bindMine(root) {
    root.querySelectorAll('[data-ec]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-ec');
        if (a === 'board') return openBoard();
        if (a === 'plan') return openPlan();
        if (a === 'dock') return openDock();
        if (a === 'defend') return openAutoDefend();
      });
    });
  }

  window.TownEcon = {
    bookFold: bookFold, bindBook: bindBook, bu: bu, su: su, board: openBoard, boardHTML: boardHTML, eventHTML: eventHTML, salesHTML: salesHTML, popSales: popSales, ranch: openRanch, eatHTML: eatHTML, bindEat: bindEat,
    stealInfo: stealInfo, steal: steal, scarecrow: scarecrow, dock: openDock, autoDefend: openAutoDefend, plan: openPlan, planName: planName,
    report: report, mineTools: mineTools, bindMine: bindMine, price: price, itemName: itemName
  };
  if (UI.data()) UI.render(UI.data());
})();
