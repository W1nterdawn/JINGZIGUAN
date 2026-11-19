/* 荆紫关 2.0 商业界面：盖房（建筑 → 用途 → 名字外观）、经营铺子（货架、定价、客流、合伙）、
 * 伙计、供货合同、农资店买化肥、看看村民。依赖 index.html 的 window.TownUI 和 town2.js 的组件。
 */
(function () {
  'use strict';
  var UI = window.TownUI;
  if (!UI || !window.Town2) return;
  var K = window.Town2.ui, esc = UI.esc, gold = UI.gold;
  function $(id) { return document.getElementById(id); }
  function D() { return UI.data() || {}; }
  function BZ() { return D().biz || {}; }
  function cfg() { return D().cfg || {}; }
  function me() { return UI.me(); }
  function bu(k) { return window.TownEcon ? TownEcon.bu(k) : '个'; }
  function su(k) { return window.TownEcon ? TownEcon.su(k) : '份'; }
  function itemName(k) { var c = cfg(); return ((c.crops || {})[k] || (c.goods || {})[k] || (c.items || {})[k] || {}).name || k; }
  // 行情价（批发价）：铺子零售在上面加价
  function refPrice(k) {
    var it = ((D().econ || {}).items || {})[k];
    if (it && it.P) return it.P;
    var c = cfg(); var x = (c.crops || {})[k] || (c.goods || {})[k]; return x ? x.sell : (k === 'fert' ? ((D().g2 || {}).fertPrice || 20) : 0);
  }
  function impPrice(k) { var it = ((D().econ || {}).items || {})[k]; return k === 'fert' ? ((BZ().biz || {}).fertImport || 9) : (it && it.imp) || Math.round(refPrice(k) * 1.2); }
  function xy(p) { return { x: p.ax != null ? p.ax : p.x, y: p.ay != null ? p.ay : p.y }; }
  function cur(p) { var q = UI.plotAt(p.x, p.y); return q && q.owner ? q : p; }
  function go(path, body) { return UI.act(path, body); }
  function call(path, body, method) {
    return UI.api(path, body, method || 'POST', { townOnly: true }).then(function (r) { if (r.town) UI.render(r.town); if (r.msg) UI.toast(r.msg); return r; })
      .catch(function (e) { UI.toast(e.message); });
  }
  var BLD_ICON = { house: 'home', yard: 'yard', store: 'grocery', tower: 'tower', workshop: 'workshop', depot: 'depot', coop: 'coop', pigpen: 'pigpen', pond: 'pond' };
  var USE_ICON = { home: 'home', yard: 'yard', inn: 'inn', grocery: 'grocery', diner: 'diner', cafe: 'cafe', flower: 'flower', farmshop: 'farmshop', workshop: 'workshop', depot: 'depot', coop: 'coop', pigpen: 'pigpen', pond: 'pond' };
  // 外观：前四种古镇（坡顶瓦房），后两种现代（整栋楼）。sw：墙色、顶色；flat 平顶
  var LOOKS = [
    { name: '本色', sw: ['#e6d2ab', '#5f6b74'], grp: '古镇' },
    { name: '白墙黛瓦', sw: ['#f4efe4', '#3f474f'], grp: '古镇' },
    { name: '木楼红檐', sw: ['#b98a5a', '#8e3b2c'], grp: '古镇' },
    { name: '青砖灰瓦', sw: ['#9a9da0', '#3a4046'], grp: '古镇' },
    { name: '现代楼房', sw: ['#e9e4da', '#8fb3c1'], grp: '现代', flat: true },
    { name: '新中式', sw: ['#f5f3ee', '#4c5157'], grp: '现代' }
  ];
  function looksHTML(on) {
    var last = '';
    return '<div class="bz-looks">' + LOOKS.map(function (l, i) {
      var g = l.grp !== last ? '<span class="grp">' + l.grp + '</span>' : ''; last = l.grp;
      var sw = l.flat ? 'linear-gradient(180deg,' + l.sw[0] + ' 0 14%,' + l.sw[1] + ' 14% 58%,' + l.sw[0] + ' 58%)' : 'linear-gradient(180deg,' + l.sw[1] + ' 0 38%,' + l.sw[0] + ' 38%)';
      return g + '<button data-l="' + i + '" class="' + (on === i ? 'on' : '') + '"><i style="background:' + sw + '"></i>' + l.name + '</button>';
    }).join('') + '</div>';
  }
  var TRADE = { hot: ['生意红火', 'hot'], ok: ['生意一般', 'ok'], cold: ['冷冷清清', 'cold'] };
  function useDesc(k) {
    var U = (BZ().uses || {})[k] || {};
    if (U.res) return k === 'yard' ? '住 1.5 个伙计/格，能做商会会馆' : '住 1 个伙计/格，不能被强制收购';
    if (k === 'farmshop') return '把化肥卖给街坊，自己定价';
    if (k === 'workshop') return '把农产品做成加工品';
    if (k === 'depot') return '批发给外地客商，按行情加一成';
    if (k === 'coop') return '喂玉米，3 小时下一茬蛋，攒粪肥';
    if (k === 'pigpen') return '可选蔬果喂养，8 小时出猪肉，攒粪肥';
    if (k === 'pond') return '白萝卜做青料，放鱼苗后 6 小时出鱼';
    if (k === 'inn') return '接游客，离古建筑越近客人越多';
    return '卖 ' + (U.sells || []).slice(0, 4).map(itemName).join('、') + ((U.sells || []).length > 4 ? ' 等' : '');
  }

  /* ================= 盖房：三步 ================= */
  function openBuild(p) {
    var st = { step: 1, bld: null, use: null, name: '', look: 0, est: null };
    var at = xy(p), n = p.n || 1;
    UI.api('/api/biz/estimate?x=' + at.x + '&y=' + at.y).then(function (r) { st.est = r.est || {}; if ($('bzStep')) draw(); }).catch(function () { st.est = {}; });
    function draw() {
      var B = BZ().buildings || {}, U = BZ().uses || {}, have = D().gold || 0, html = '';
      var steps = ['建筑', '用途', '起名'];
      html += '<h3>' + K.ic('build') + ' 盖房</h3><p class="sub">' + esc(UI.place(p)) + ' · ' + n + ' 格' + (p.front ? ' · 临' + esc(p.front) : ' · 不临街') + '</p>'
        + '<div class="bz-steps" id="bzStep">' + steps.map(function (t, i) { return '<i class="' + (i + 1 < st.step ? 'done' : i + 1 === st.step ? 'on' : '') + '"><em>' + (i + 1) + '</em>' + t + '</i>'; }).join('<b></b>') + '</div>';
      if (st.step === 1) {
        html += '<div class="bz-cards">' + Object.keys(B).map(function (k) {
          var b = B[k], noField = b.field && p.terrain !== 'field', lack = n < b.min || noField, cost = b.cost * n;
          return '<button class="bz-card" data-b="' + k + '"' + (lack ? ' disabled' : '') + '>' + K.ic(BLD_ICON[k], 'lg')
            + '<b>' + b.name + '</b><span>' + esc(b.desc) + '</span>'
            + '<em>' + (noField ? '要挖在田里' : lack ? '要 ' + b.min + ' 格以上' : gold(b.cost) + '/格 · 共 ' + gold(cost)) + '</em></button>';
        }).join('') + '</div>';
      } else if (st.step === 2) {
        var b = B[st.bld];
        html += '<div class="t2-menu bz-uses">' + b.uses.map(function (k) {
          var u = U[k], cost = (b.cost + u.fit) * n, e = st.est && st.est[st.bld + ':' + k];
          var line = u.res ? '' : k === 'farmshop' ? '靠街坊来买化肥' : e ? '满货一天约 ' + (e.daily >= 0 ? '+' : '') + gold(e.daily) + (e.rivals ? ' · 同行 ' + e.rivals + ' 家' : ' · 没同行') : (st.est ? '' : '估算中…');
          return '<button data-u="' + k + '"' + (have < cost ? ' disabled' : '') + '>' + K.ic(USE_ICON[k]) + '<b>' + u.name + '<i>' + esc(useDesc(k)) + '</i>' + (line ? '<em class="' + (e && e.daily < 0 ? 'neg' : '') + '">' + esc(line) + '</em>' : '') + '</b><span>' + gold(cost) + '</span></button>';
        }).join('') + '</div>';
      } else {
        var b2 = B[st.bld], u2 = U[st.use], total = (b2.cost + u2.fit) * n;
        html += '<div class="bz-sum">' + K.ic(USE_ICON[st.use], 'lg') + '<div><b>' + b2.name + ' · ' + u2.name + '</b><span>' + n + ' 格 · 建筑 ' + gold(b2.cost * n) + (u2.fit ? ' · 装修 ' + gold(u2.fit * n) : '') + '</span></div><strong>' + gold(total) + '</strong></div>'
          + '<label class="fl">招牌（可不填，最多 8 个字）</label><input class="fi" id="bzName" maxlength="8" placeholder="' + (u2.res ? '比如：听雨轩' : '比如：老街' + u2.name) + '" value="' + esc(st.name) + '">'
          + '<label class="fl">外观 <small>点一下，实景马上换</small></label>' + looksHTML(st.look)
          + (have < total ? '<p class="sub warn">还差 ' + gold(total - have) + '</p>' : '')
          + '<button class="pri pg-cta" id="bzGo"' + (have < total ? ' disabled' : '') + '>' + K.ic('build') + ' 开工，花 ' + gold(total) + '</button>';
      }
      html += st.step > 1 ? '<button class="ghost" id="bzBack">上一步</button>' : '<button class="ghost" data-close>再想想</button>';
      // 大页面：第三步在地图上直接把这栋房子按选的样子盖出来给你看，离开页面就撤掉
      var hero = '';
      if (window.Town3D) hero = st.step === 3 && Town3D.preview ? Town3D.preview(at.x, at.y, { shop: st.use, bld: st.bld, look: st.look, title: st.name || '', n: n }) : (Town3D.preview && Town3D.preview(at.x, at.y, null), UI.hero(Object.assign({}, p, { shop: '', bld: '' })));
      UI.page(html, { title: '盖房', hero: hero, badge: UI.place(p) + ' · ' + n + ' 格', chip: st.step === 3 ? LOOKS[st.look].name + ' · 预览' : '', onLeave: function () { if (window.Town3D && Town3D.preview) Town3D.preview(at.x, at.y, null); } });
      var sh = UI.sheet();
      sh.querySelectorAll('[data-b]').forEach(function (x) { x.addEventListener('click', function () { st.bld = x.getAttribute('data-b'); st.step = 2; var us = B[st.bld].uses; if (us.length === 1) { st.use = us[0]; st.step = 3; } draw(); }); });
      sh.querySelectorAll('[data-u]').forEach(function (x) { x.addEventListener('click', function () { st.use = x.getAttribute('data-u'); st.step = 3; draw(); }); });
      sh.querySelectorAll('[data-l]').forEach(function (x) { x.addEventListener('click', function () { st.name = ($('bzName') || {}).value || st.name; st.look = +x.getAttribute('data-l'); draw(); }); });
      var bk = $('bzBack');
      if (bk) bk.addEventListener('click', function () { st.step = st.step === 3 && B[st.bld].uses.length === 1 ? 1 : st.step - 1; draw(); });
      var g = $('bzGo');
      if (g) g.addEventListener('click', function () {
        UI.close();
        go('/api/biz/build', { x: at.x, y: at.y, bld: st.bld, use: st.use, name: ($('bzName') || {}).value || st.name, look: st.look });
      });
    }
    draw();
  }

  /* ================= 经营一家铺子 ================= */
  var SP = { key: '', page: '', scroll: 0 }, SPB = { key: '' };
  function openShop(p0, page) {
    var p = cur(p0), at = xy(p), U = (BZ().uses || {})[p.shop] || {}, B = (BZ().buildings || {})[p.bld] || {};
    var key = at.x + ',' + at.y + ':' + p.shop + ':' + p.bld;
    if (SP.key !== key) { SP.page = ''; SP.scroll = 0; }
    if (page !== undefined) SP.page = page;
    SP.key = key;
    if (p.shop === 'workshop') return window.Town2.workshop(p);
    if (p.ranch && window.TownEcon) return TownEcon.ranch(p);
    var bag = D().bag || {}, G = D().g2 || {};
    var title = p.title || U.name || p.name;
    var html = '<div class="bz-head">' + K.ic(USE_ICON[p.shop] || 'home', 'xl') + '<div><b>' + esc(title) + '</b><span>' + esc(B.name || '') + ' · ' + esc(U.name || '') + ' · ' + (p.n || 1) + ' 格 · ' + esc(UI.place(p)) + '</span></div>'
      + '<button class="bz-pen" id="bzRen" aria-label="改名">' + K.ic('rename') + '</button>' + (U.res ? '' : '<button class="t2-q bz-q" data-help aria-label="说明">?</button>') + '</div>'
      + (U.res ? '' : '<div class="t2-help" hidden>满货进账：货架满时的日净收入，已扣税和开支。<br>毛利：按行情价进货后的剩余。<br>地段好、临街，客人多；热度每天变化。</div>');
    if (U.res) {
      var bz = BZ().me || {};
      html += '<div class="bz-stats"><div><em>住得下</em><b>' + Math.floor((p.n || 1) * (U.lodge || 1)) + ' 个伙计</b></div><div><em>全家住处</em><b>' + (bz.lodging || 0) + '</b></div><div><em>已雇</em><b>' + ((bz.staff || []).length) + '</b></div></div>'
        + '<p class="sub">住伙计，不产金币，不能被强制收购。' + (p.shop === 'yard' ? '会长的四合院能做商会会馆。' : '') + '</p>'
        + '<button class="pri" id="bzStaff">' + K.ic('user') + ' 管理伙计</button>';
    } else {
      var tr = TRADE[p.trade] || TRADE.ok, dm = p.demand || {};
      // 卖货进账：客人一天大概花多少（扣税和开支）；用自家的货上架，这些都是你的。毛利：要是货按行情价买进来，还剩多少
      var dm0 = p.demand || {}, taxR = (((D().g2 || {}).tax || {}).shop || 0.06);
      var income = dm0.pot ? Math.round(dm0.pot * (1 - taxR) - (p.upkeep || 0)) : null;
      html += '<div class="bz-stats four">'
        + '<div><em>今天营业</em><b>' + gold((p.today || {}).rev || 0) + '</b></div>'
        + (income != null ? '<div><em>满货进账/天</em><b class="' + (income >= 0 ? 'in' : 'out') + '">' + (income >= 0 ? '+' : '') + gold(income) + '</b></div>' : '')
        + '<div><em>' + (income != null ? '毛利/天' : '满货日入') + '</em><b class="' + (p.daily >= 0 ? 'in' : 'out') + '">' + (p.daily >= 0 ? '+' : '') + gold(p.daily) + '</b></div>'
        + '<div><em>开支</em><b>' + gold(p.upkeep || 0) + '/天</b></div></div>'
        ;
      if (p.shop !== 'farmshop') {
        html += '<div class="bz-trade ' + tr[1] + '"><i></i><b>' + tr[0] + '</b><span>'
          + (dm.pot ? '客流 ' + gold(dm.pot) + '/天' : '') + (dm.rivals ? ' · 同行 ' + dm.rivals + ' 家，抢走 ' + (100 - dm.comp) + '%' : ' · 附近没同行') + (dm.near ? ' · 商圈 ' + dm.near + ' 家' : '') + '</span></div>';
        if (dm.loc) {
          var ht = dm.heat || 1, arrow = ht > 1.02 ? '<i class="up">热 ↑' + Math.round((ht - 1) * 100) + '%</i>' : ht < 0.98 ? '<i class="down">冷 ↓' + Math.round((1 - ht) * 100) + '%</i>' : '<i>平稳</i>';
          var heatT = ht > 1.02 ? ' · 街上热 ↑' + Math.round((ht - 1) * 100) + '%' : ht < 0.98 ? ' · 街上冷 ↓' + Math.round((1 - ht) * 100) + '%' : '';
          html = html.replace(/<\/span><\/div>$/, ' · ' + esc(dm.district || '') + ' ×' + dm.loc.toFixed(2) + heatT + '</span></div>');
        }
        var flowHTML = window.TownEcon ? TownEcon.salesHTML(p, true) + TownEcon.shopFlowHTML(p) : '';
      }
      if (!p.hasStock && !(p.shelfN > 0) && p.shop !== 'farmshop' && !U.tourist && p.upkeep) html += '<div class="bk-warn">' + K.ic('barn') + '<span><b>货架空着</b>每天还要付开支 ' + gold(p.upkeep) + '，补货后才能卖货</span></div>';
      if (p.sealedUntil > Date.now()) html += '<p class="sub warn">查封整顿中，' + UI.span(p.sealedUntil - Date.now()) + '后恢复营业</p>';
      var pending = Math.floor(p.pending || 0);
      if (pending > 0) html += '<button class="pri" id="bzCol">' + K.ic('collect') + ' 收账 ' + gold(pending) + '<small>扣 ' + Math.round((((D().g2 || {}).tax || {}).shop || 0.06) * 100) + '% 税' + ((p.partners || []).length ? '、分给合伙人' : '') + '</small></button>';
      // 定价
      if (p.shop === 'farmshop') {
        var priceT = '化肥定价', priceHint = '系统卖 ' + (G.fertPrice || 20), priceHTML = ('<div class="t2-two"><input class="fi" id="bzFp" type="number" min="1" max="' + (G.fertPrice || 20) + '" value="' + (p.fertPrice || G.fertPrice || 20) + '" inputmode="numeric"><button class="ghost" id="bzFpGo">定价</button></div><p class="sub">进口批发 ' + ((BZ().biz || {}).fertImport || 9) + '/袋。比系统便宜，街坊才会来买</p>');
      } else if (!U.wholesale) {
        var PR = BZ().prices || [], lvNow = PR.find(function (l) { return l.k === p.priceLv; }) || {};
        var priceT = '定价', priceHint = lvNow.name || '', priceHTML = '<div class="bz-seg">' + PR.map(function (l) {
          return '<button data-pl="' + l.k + '" class="' + (p.priceLv === l.k ? 'on' : '') + '"><b>' + l.name + '</b><span>×' + l.m + '</span></button>';
        }).join('') + '</div><p class="sub">价越高，一份赚得多，但客人越少。</p>';
      }
      // 货架
      var shelf = p.shelf || {}, sk = Object.keys(shelf).filter(function (k) { return shelf[k] > 0; });
      var pct = p.shelfCap ? Math.min(100, Math.round((p.shelfN || 0) / p.shelfCap * 100)) : 0;
      var shelfHTML = '<div class="bz-cap"><i style="width:' + pct + '%"></i></div>'
        + (sk.length ? '<div class="t2-list">' + sk.map(function (k) {
          var lvM = p.priceMul || (U.wholesale ? 1.1 : (((BZ().prices || []).find(function (l) { return l.k === p.priceLv; }) || {}).m || 1.5));
          var it = ((cfg().items || {})[k]) || {}, sv = it.serv || 1, opn = (p.open || {})[k];
          var cup = Math.max(1, Math.round(refPrice(k) * lvM * (U.mult || 1) / sv));
          return '<div class="t2-row">' + K.ic(k) + '<span>' + esc(itemName(k)) + '<em>一' + su(k) + '卖 ' + cup + (opn ? ' · 开封剩 ' + opn + ' ' + su(k) : '') + '</em></span><b>' + shelf[k] + ' ' + bu(k) + '</b><button class="t2-btn ghost" data-off="' + k + '">下架</button></div>';
        }).join('') + '</div>' : K.empty('货架是空的', U.tourist ? '民宿不用货，放点菜做早餐能多收两成' : '空货架不赚钱：从仓库上架，或签供货合同'));
      var IM = p.imports || [];
      if (IM.length) shelfHTML += '<div class="t2-list">' + IM.map(function (im) { return '<div class="t2-row">' + K.ic('boat') + '<span>' + esc(itemName(im.k)) + ' ' + im.n + ' ' + bu(im.k) + '<em>进口在路上</em></span><b>' + (im.at > Date.now() ? UI.span(im.at - Date.now()) : '马上到') + '</b></div>'; }).join('') + '</div>';
      var shelfT = (p.shelfN || 0) + '/' + (p.shelfCap || 0);
      // 上架 / 进口
      var sells = U.sells || [];
      var stockHTML = '<div class="t2-list">' + sells.slice().sort(function (a, b) { return ((bag[b] || 0) > 0) - ((bag[a] || 0) > 0); }).map(function (k) {
        var h = bag[k] || 0, imp = impPrice(k);
        return '<div class="t2-row">' + K.ic(k) + '<span>' + esc(itemName(k)) + '<em>仓库 ' + h + ' ' + bu(k) + ' · 进口 ' + imp + '/' + bu(k) + '</em></span>'
          + (h ? '<button class="t2-btn" data-on="' + k + '">上架</button>' : '') + '<button class="t2-btn ghost" data-imp="' + k + '">进口</button></div>';
      }).join('') + '</div><p class="sub">进口：行情 1.2 倍，3 小时到，今天还能进 ' + (p.impLeft != null ? p.impLeft : '—') + ' 个。</p>';
      var canOn = sells.filter(function (k) { return (bag[k] || 0) > 0; }).length;
      var shelfRoom = Math.max(0, Math.floor((p.shelfCap || 0) - (p.shelfN || 0) - IM.reduce(function (a, im) { return a + im.n; }, 0)));
      // 补货：默认「不设计划」（伙计不自动补，货架你自己上），想自动补就「按货单」设计划
      var bp = p.bplan, hasHand = ((BZ().me || {}).staff || []).some(function (x) { return x.role === 'shop'; });
      if (SPB.key !== key || SP.page !== 'plan') SPB = { key: key, mode: bp ? 'list' : 'auto', items: Object.assign({}, (bp || {}).items || {}), market: bp && bp.market != null ? bp.market : 100, imp: !!(bp && bp.import), price: (bp && bp.price) || 'fixed', also: {} };
      var EI = ((D().econ || {}).items) || {}, sellsL = U.sells || [];
      var sameShops = (D().plots || []).filter(function (q) { return q.owner === me() && q.anchor !== false && q.shop === p.shop && !(q.x === at.x && q.y === at.y); });
      var bpHTML = (hasHand ? '' : '<div class="bk-warn">' + K.ic('user') + '<span><b>还没有店伙计</b>需店伙计执行补货计划<button class="t2-link" id="bpHire">去雇</button></span></div>')
        + '<div class="bz-seg t2-seg"><button data-bpm="auto" class="' + (SPB.mode === 'auto' ? 'on' : '') + '"><b>不设计划</b></button><button data-bpm="list" class="' + (SPB.mode === 'list' ? 'on' : '') + '"><b>按货单</b></button></div>';
      if (SPB.mode === 'auto') bpHTML += '<p class="t2-note">未设计划时需手动上架。</p>';
      else {
        bpHTML += '<div class="t2-sec"><b>每样保持几' + '份</b></div><div class="t2-rows">' + sellsL.map(function (k) {
          var n = SPB.items[k] || 0, it = EI[k] || {};
          return '<div class="t2-line t2-step-row">' + K.ic(k) + '<span class="t2-row-m"><b>' + esc(itemName(k)) + (it.glut ? '<i class="t2-tag w">过剩</i>' : '') + '</b><em>仓库 ' + (bag[k] || 0) + ' · 行情 ' + (it.P || 0) + '</em></span>'
            + '<span class="t2-step"><button data-bst="' + k + '" data-d="-5" aria-label="减"' + (n ? '' : ' disabled') + '>−</button><b>' + (n || '不卖') + '</b><button data-bst="' + k + '" data-d="5" aria-label="加">+</button></span></div>';
        }).join('') + '</div>'
          + '<div class="t2-sec"><b>仓库不够时</b></div><div class="bz-seg">' + [[0, '只用仓库'], [90, '便宜才买'], [100, '不贵就买'], [110, '贵点也买']].map(function (o) { return '<button data-bpk="' + o[0] + '" class="' + (SPB.market === o[0] ? 'on' : '') + '"><b>' + o[1] + '</b></button>'; }).join('') + '</div>'
        + '<p class="t2-note">缺货不会自动从系统购买，请自行补货。</p>'
          + (U.wholesale || U.players ? '' : '<div class="t2-sec"><b>定价</b></div><div class="bz-seg t2-seg"><button data-bpr="fixed" class="' + (SPB.price === 'fixed' ? 'on' : '') + '"><b>固定不变</b></button><button data-bpr="auto" class="' + (SPB.price === 'auto' ? 'on' : '') + '"><b>跟着卖得快慢调</b></button></div>');
      }
      if (sameShops.length) bpHTML += '<div class="t2-sec"><b>同样用到</b></div><div class="t2-chips t2-chips-pick">' + sameShops.map(function (q) { var k2 = q.x + ',' + q.y; return '<button data-bpa="' + k2 + '" class="' + (SPB.also[k2] ? 'on' : '') + '">' + esc(q.title || q.name) + '</button>'; }).join('') + '</div>';
      bpHTML += '<button class="pri" id="bpSave">保存</button>';
      // 合伙
      var pt = p.partners || [];
      var ptHTML = (pt.length ? '<div class="t2-list">' + pt.map(function (s) {
        return '<div class="t2-row">' + K.ic('user') + '<span>' + esc(s.name) + '<em>已分 ' + gold(s.paid) + '</em></span><b>' + Math.round(s.pct * 100) + '%</b><button class="t2-btn ghost" data-bb="' + esc(s.name) + '">回购</button></div>';
      }).join('') + '</div>' : '') + '<button class="ghost bz-line" id="bzPt">' + K.ic('transfer') + ' 请人入伙</button>';
      // 第一层：货架摆在面上；其余做成入口，点进去换页
      var row = function (pg, icon, t, hint) { return '<button class="t2-line" data-sp="' + pg + '">' + K.ic(icon) + '<span class="t2-row-m"><b>' + t + '</b>' + (hint ? '<em>' + hint + '</em>' : '') + '</span><i class="t2-chev-r"></i></button>'; };
      var pages = {
        stock: ['上货', stockHTML], price: [priceT, priceHTML], flow: ['流水', flowHTML],
        plan: ['补货', bpHTML], partner: ['合伙', ptHTML + '<p class="sub">收账时按股份分钱。</p>']
      };
      if (SP.page && pages[SP.page] && (SP.page !== 'price' || priceHTML) && (SP.page !== 'flow' || flowHTML) && (SP.page !== 'plan' || window.TownEcon)) {
        html = '<div class="t2-nav"><button class="t2-back" id="spBack">‹ ' + esc(title) + '</button><b>' + pages[SP.page][0] + '</b><i></i></div>' + pages[SP.page][1];
      } else {
        SP.page = '';
        html += '<h5 class="t2-h5">货架 ' + shelfT + '</h5>' + shelfHTML
          + '<div class="t2-rows bz-rows">'
          + row('stock', 'harvest', '上货', !shelfRoom ? '货架满了' : canOn ? '仓库里有 ' + canOn + ' 样能上' : '仓库里没有能卖的')
          + (priceHTML ? row('price', 'coin', priceT, priceHint) : U.wholesale ? '<p class="t2-note">固定批发价：行情加一成，不单独调价。</p>' : '')
          + (flowHTML ? row('flow', 'chart', '流水', '今天 ' + gold((p.today || {}).rev || 0)) : '')
          + row('plan', 'scroll', '补货', !hasHand ? '没有店伙计' : bp ? '按货单 · ' + Object.keys(bp.items).length + ' 样' : '不设计划')
          + (p.stockId ? '<button class="t2-line" id="spEquity">' + K.ic('chart') + '<span class="t2-row-m">' + (p.stockCompany ? '<b>商号股</b>' : '<b>商铺股</b>') + '<em>查看股东和卖单</em></span><i class="t2-chev-r"></i></button>'
             : row('partner', 'transfer', '合伙', pt.length ? pt.length + ' 人' : '没有'))
          + '</div>';
      }
    }
    var shopPage = { title: SP.page ? title : (U.res ? '民房' : '铺子'), hero: UI.hero(p), badge: title, chip: (LOOKS[p.look || 0] || LOOKS[0]).name + ' · ' + (B.name || '') };
    if (SP.page) html += '<button class="ghost" data-close>关闭</button>';
    else {
    if (window.TownEcon) html += TownEcon.eatHTML(p);
    // 底部操作
    var lead = ((D().g2 || {}).chambers || []).find(function (c) { return c.mine && c.lead; });
    html += '<div class="bz-acts">'
      + '<button data-a="convert">' + K.ic('build') + '<span>改造</span></button>'
      + '<button data-a="look">' + K.ic('view') + '<span>外观</span></button>'
      + (lead && (p.shop === 'yard' || p.bld === 'tower') ? '<button data-a="hall">' + K.ic('hall') + '<span>设为会馆</span></button>' : '')
      + '<button data-a="estate">' + K.ic('buy') + '<span>' + (p.forSale ? '改价' : '挂牌') + '</span></button>'
      + '<button data-a="demolish" class="danger">' + K.ic('demolish') + '<span>拆掉</span></button></div>'
      + '<button class="ghost" data-close>关闭</button>';
    }
    UI.page(html, shopPage);
    var sh = UI.sheet();
    K.bindFolds(sh);
    sh.scrollTop = 0;
    var back = function () { setTimeout(function () { openShop(p0); }, 0); };
    var sub = function (open) { UI.sub(open, '铺子', function () { openShop(p0); }); };
    sh.querySelectorAll('[data-sp]').forEach(function (b) { b.addEventListener('click', function () { SP.scroll = sh.scrollTop; openShop(p0, b.getAttribute('data-sp')); }); });
    bind('spEquity', function () { if (window.TownEcon) TownEcon.stock(p.stockId, function () { openShop(p0, ''); }); });
    bind('spBack', function () { openShop(p0, ''); sh.scrollTop = SP.scroll; });
    sh.querySelectorAll('[data-help]').forEach(function (b) { b.addEventListener('click', function () { var h = sh.querySelector('.t2-help'); if (h) h.hidden = !h.hidden; }); });
    bind('bzRen', function () { sub(function () { rename(p); }); });
    bind('bzStaff', function () { UI.close(); UI.pane('mine'); });
    bind('bzCol', function () { go('/api/biz/collect', at).then(back); });
    bind('bzFpGo', function () { var v = Math.floor(Number($('bzFp').value) || 0); call('/api/biz/price', { x: at.x, y: at.y, fert: v }).then(back); });
    sh.querySelectorAll('[data-pl]').forEach(function (b) { b.addEventListener('click', function () { call('/api/biz/price', { x: at.x, y: at.y, level: +b.getAttribute('data-pl') }).then(back); }); });
    sh.querySelectorAll('[data-on]').forEach(function (b) { b.addEventListener('click', function () { openShelfQty(p, b.getAttribute('data-on'), 'on', back); }); });
    sh.querySelectorAll('[data-off]').forEach(function (b) { b.addEventListener('click', function () { openShelfQty(p, b.getAttribute('data-off'), 'off', back); }); });
    sh.querySelectorAll('[data-imp]').forEach(function (b) { b.addEventListener('click', function () { openImport(p, b.getAttribute('data-imp'), back); }); });
    sh.querySelectorAll('[data-bb]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('按入伙价回购 ' + b.getAttribute('data-bb') + ' 的股份？')) call('/api/biz/partner', { op: 'buyback', x: at.x, y: at.y, name: b.getAttribute('data-bb') }).then(back); }); });
    bind('bzPt', function () { sub(function () { openPartner(p); }); });
    // 补货页
    var reopen = function () { var top = sh.scrollTop; openShop(p0, 'plan'); sh.scrollTop = top; };
    sh.querySelectorAll('[data-bpm]').forEach(function (b) { b.addEventListener('click', function () { SPB.mode = b.getAttribute('data-bpm'); if (SPB.mode === 'list' && !Object.keys(SPB.items).length) (U.sells || []).forEach(function (k) { var it = ((D().econ || {}).items || {})[k] || {}; if ((bag[k] || 0) > 0 && !it.glut) SPB.items[k] = 10; }); reopen(); }); });
    sh.querySelectorAll('[data-bst]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-bst'); SPB.items[k] = Math.max(0, (SPB.items[k] || 0) + Number(b.getAttribute('data-d'))); if (!SPB.items[k]) delete SPB.items[k]; reopen(); }); });
    sh.querySelectorAll('[data-bpk]').forEach(function (b) { b.addEventListener('click', function () { SPB.market = +b.getAttribute('data-bpk'); reopen(); }); });
    sh.querySelectorAll('[data-bpr]').forEach(function (b) { b.addEventListener('click', function () { SPB.price = b.getAttribute('data-bpr'); reopen(); }); });
    sh.querySelectorAll('[data-bpa]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-bpa'); if (SPB.also[k]) delete SPB.also[k]; else SPB.also[k] = 1; reopen(); }); });
    var imp2 = $('bpImp2'); if (imp2) imp2.addEventListener('change', function () { SPB.imp = imp2.checked; });
    bind('bpHire', function () { UI.close(); UI.pane('mine'); });
    bind('bpSave', function () {
      var plots = [at].concat(Object.keys(SPB.also).map(function (k) { var a = k.split(','); return { x: +a[0], y: +a[1] }; }));
      if (SPB.mode === 'list' && !Object.keys(SPB.items).length) return UI.toast('货单是空的：加几样，或者选「不设计划」');
      var plan = SPB.mode === 'list' ? { items: SPB.items, market: SPB.market, import: false, price: SPB.price } : null;
      if (!plan && !p.bplan && !Object.keys(SPB.also).length) { openShop(p0, ''); return UI.toast('已经是「不设计划」'); }
      call('/api/biz/bplan', { plots: plots, plan: plan }).then(function () { SPB.key = ''; openShop(p0, ''); });
    });
    if (window.TownEcon) TownEcon.bindEat(p);
    sh.querySelectorAll('[data-a]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-a');
        if (a === 'convert') return sub(function () { openConvert(p); });
        if (a === 'look') return sub(function () { openLook(p); });
        if (a === 'estate') return sub(function () { window.Town2.estate(p); });
        if (a === 'hall') { UI.close(); call('/api/g2/chamber', { op: 'hall', x: at.x, y: at.y }); return; }
        if (a === 'demolish') {
          var bk = (BZ().buildings || {})[p.bld] || {}, back3 = Math.round(((bk.cost || 0) + (U.fit || 0)) * (p.n || 1) * 0.3);
          if (!confirm('拆掉「' + title + '」？\n待收的钱先结给你，货架上的货退回仓库，房子退 ' + back3 + '。')) return;
          if (!confirm('真的拆？拆了就没了。')) return;
          UI.close(); go('/api/world/demolish', at);
        }
      });
    });
  }
  function bind(id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); }
  function rename(p) {
    var at = xy(p);
    UI.open('<h3>' + K.ic('rename') + ' 招牌</h3><p class="sub">最多 8 个字，地图上会挂出来</p><input class="fi" id="rnN" maxlength="8" value="' + esc(p.title || '') + '">'
      + '<button class="pri" id="rnGo">保存</button><button class="ghost" data-close>取消</button>');
    bind('rnGo', function () { var v = $('rnN').value.trim(); UI.close(); call('/api/world/name', { x: at.x, y: at.y, name: v }); });
  }
  // 上架 / 下架：选数量（10、50、放满或全下，也能自己填）
  // 别的有空位、能卖这样东西的自家铺子（按卖得好排序）
  function otherOutlets(p, k) {
    var at = xy(p);
    return (UI.outlets ? UI.outlets(k) : []).filter(function (o) { return o.room > 0 && !(o.x === at.x && o.y === at.y); });
  }
  function openShelfQty(p, k, op, back, note) {
    var at = xy(p), on = op === 'on', have = on ? ((D().bag || {})[k] || 0) : ((p.shelf || {})[k] || 0);
    var room = Math.max(0, Math.floor((p.shelfCap || 0) - (p.shelfN || 0) - (p.imports || []).reduce(function (a, im) { return a + im.n; }, 0)));
    var max = on ? Math.min(have, room) : have, u = bu(k);
    var others = on ? otherOutlets(p, k) : [];
    // 这家满了：直接换到有空位的下一家
    if (on && !room && have && others.length) {
      var nx = UI.plotAt(others[0].x, others[0].y);
      if (nx) return openShelfQty(nx, k, op, back, '「' + (p.title || p.name) + '」货架满了，换到「' + others[0].name + '」');
    }
    if (max <= 0) return UI.toast(on ? (room ? '仓库里没有' : '能卖的铺子货架都满了') : '货架上没有');
    var it = ((cfg().items || {})[k]) || {}, days = ((((D().econ || {}).items) || {})[k] || {}).days;
    var quick = [10, 50].filter(function (v) { return v < max; });
    UI.open('<h3>' + K.ic(k) + ' ' + (on ? '上架' : '下架') + esc(itemName(k)) + (on ? ' · ' + esc(p.title || p.name) : '') + '</h3>'
      + (note ? '<p class="t2-note">' + esc(note) + '</p>' : '')
      + '<p class="sub">' + (on ? '仓库有 ' + have + ' ' + u + '，货架还能放 ' + room + ' ' + u + '。生鲜损耗：货架每天 3%，仓库 1%' : '货架上有 ' + have + ' ' + u + '，下架的回到仓库') + '</p>'
      + '<label class="fl">' + (on ? '上架' : '下架') + '几' + u + '</label>'
      + '<div class="t2-two"><input class="fi" id="sqN" type="number" min="1" max="' + max + '" value="' + Math.min(max, on ? 10 : max) + '" inputmode="numeric"><button class="ghost" id="sqMax">' + (on ? '放满 ' + max : '全下') + '</button></div>'
      + (quick.length ? '<div class="gr-amts sq-quick">' + quick.map(function (v) { return '<button data-q="' + v + '">' + v + ' ' + u + '</button>'; }).join('') + '</div>' : '')
      + (on && it.serv ? '<p class="sub">一' + u + '拆 ' + it.serv + ' ' + (it.unit || '份') + '零卖</p>' : '')
      + (on && others.length ? '<p class="sub">别的铺子还有空位：' + others.slice(0, 3).map(function (o) { return '<a href="#" data-sqto="' + o.x + ',' + o.y + '">' + esc(o.name) + '（' + o.room + ' ' + u + '）</a>'; }).join('、') + '</p>' : '')
      + '<button class="pri" id="sqGo">' + (on ? '上架' : '下架') + '</button><button class="ghost" id="sqBack">返回</button>');
    UI.sheet().querySelectorAll('[data-sqto]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); var c = a.getAttribute('data-sqto').split(','), q = UI.plotAt(+c[0], +c[1]); if (q) openShelfQty(q, k, op, back); }); });
    var n = $('sqN');
    bind('sqMax', function () { n.value = max; });
    UI.sheet().querySelectorAll('[data-q]').forEach(function (b) { b.addEventListener('click', function () { n.value = b.getAttribute('data-q'); }); });
    bind('sqBack', back);
    bind('sqGo', function () {
      var q = Math.max(1, Math.min(max, Math.floor(Number(n.value) || 0)));
      call('/api/biz/shelf', { x: at.x, y: at.y, item: k, qty: q, op: on ? undefined : 'off' }).then(function (r) {
        // 上完仓库还有、这家满了、别家有空位：自动接着上下一家
        if (on && r && r.ok !== false) {
          var left = (D().bag || {})[k] || 0, p2 = UI.plotAt(at.x, at.y) || p;
          var room2 = Math.max(0, Math.floor((p2.shelfCap || 0) - (p2.shelfN || 0) - (p2.imports || []).reduce(function (a, im) { return a + im.n; }, 0)));
          var nx = left > 0 && !room2 ? otherOutlets(p2, k)[0] : null, np = nx && UI.plotAt(nx.x, nx.y);
          if (np) return openShelfQty(np, k, op, back, '「' + (p.title || p.name) + '」放满了，仓库还有 ' + left + ' ' + u + '，接着上到「' + nx.name + '」');
        }
        back();
      });
    });
  }
  function openImport(p, k, back) {
    var at = xy(p), unit = impPrice(k), onWay = (p.imports || []).reduce(function (a, im) { return a + im.n; }, 0);
    var room = Math.max(0, Math.min((p.shelfCap || 0) - (p.shelfN || 0) - onWay, p.impLeft != null ? p.impLeft : 999));
    UI.open('<h3>' + K.ic(k) + ' 进口' + esc(itemName(k)) + '</h3><p class="sub">' + unit + ' 一' + bu(k) + '（行情 ' + refPrice(k) + ' 的 1.2 倍），3 小时后到货直接上架。今天还能进 ' + room + ' ' + bu(k) + '</p>'
      + '<label class="fl">数量</label><div class="t2-two"><input class="fi" id="imN" type="number" min="1" max="' + room + '" value="' + Math.min(room, 10) + '" inputmode="numeric"><button class="ghost" id="imMax">放满</button></div>'
      + '<div class="kv"><span>要花</span><b id="imC"></b></div><button class="pri" id="imGo"' + (room ? '' : ' disabled') + '>进口</button><button class="ghost" id="imBack">返回</button>');
    function upd() { $('imC').textContent = gold(unit * Math.max(0, Math.floor(Number($('imN').value) || 0))); }
    $('imN').addEventListener('input', upd); upd();
    bind('imMax', function () { $('imN').value = room; upd(); });
    bind('imBack', back);
    bind('imGo', function () { call('/api/biz/import', { x: at.x, y: at.y, item: k, qty: Math.floor(Number($('imN').value) || 0) }).then(back); });
  }
  function openConvert(p) {
    var at = xy(p), B = BZ().buildings || {}, U = BZ().uses || {}, n = p.n || 1, credit = ((BZ().biz || {}).convertCredit || 0.5), old = B[p.bld] || {};
    var rows = [];
    Object.keys(B).forEach(function (bk) {
      if (n < B[bk].min) return;
      B[bk].uses.forEach(function (uk) {
        if (bk === p.bld && uk === p.shop) return;
        var fee = U[uk].fit * n + (bk !== p.bld ? Math.max(0, B[bk].cost * n - (old.cost || 0) * n * credit) : 0);
        rows.push([bk, uk, Math.round(fee)]);
      });
    });
    UI.open('<h3>' + K.ic('build') + ' 改造</h3><p class="sub">同类建筑只付装修；换建筑旧房抵一半。不能卖的货退回仓库。</p><div class="t2-menu">' + rows.map(function (r) {
      return '<button data-c="' + r[0] + ':' + r[1] + '">' + K.ic(USE_ICON[r[1]]) + '<b>' + B[r[0]].name + ' · ' + U[r[1]].name + '<i>' + esc(useDesc(r[1])) + '</i></b><span>' + gold(r[2]) + '</span></button>';
    }).join('') + '</div><button class="ghost" data-close>取消</button>');
    UI.sheet().querySelectorAll('[data-c]').forEach(function (b) {
      b.addEventListener('click', function () { var v = b.getAttribute('data-c').split(':'); if (!confirm('改成' + B[v[0]].name + ' · ' + U[v[1]].name + '？')) return; UI.close(); call('/api/biz/convert', { x: at.x, y: at.y, bld: v[0], use: v[1] }); });
    });
  }
  // 换外观：先在地图上换给你看（左边实景跟着变），满意了再点「就用这个」
  function openLook(p) {
    var at = xy(p), pick = p.look || 0;
    var show = function () {
      var hero = window.Town3D && Town3D.preview ? Town3D.preview(at.x, at.y, { shop: p.shop, bld: p.bld, look: pick, title: p.title || '', n: p.n || 1 }) : '';
      UI.page('<h3>' + K.ic('view') + ' 外观</h3><p class="sub keep">古镇四种是坡顶瓦房，现代两种整块地盖一栋楼。换外观免费。</p>' + looksHTML(pick)
        + '<button class="pri pg-cta" id="lkGo"' + (pick === (p.look || 0) ? ' disabled' : '') + '>' + K.ic('view') + (pick === (p.look || 0) ? ' 现在就是这个' : ' 就用「' + LOOKS[pick].name + '」') + '</button>',
      { title: '换外观', hero: hero, badge: p.title || p.name || '', chip: LOOKS[pick].name + (pick === (p.look || 0) ? '' : ' · 预览'), onLeave: function () { if (window.Town3D && Town3D.preview) Town3D.preview(at.x, at.y, null); } });
      UI.sheet().querySelectorAll('[data-l]').forEach(function (b) { b.addEventListener('click', function () { pick = +b.getAttribute('data-l'); show(); }); });
      bind('lkGo', function () { UI.close(); call('/api/biz/look', { x: at.x, y: at.y, look: pick }); });
    };
    show();
  }
  function openPartner(p) {
    var at = xy(p), us = UI.users().filter(function (u) { return u.id !== me(); });
    UI.open('<h3>' + K.ic('transfer') + ' 请人入伙</h3><p class="sub">对方付入伙价（税 5%），之后收账和卖铺按股分。合伙人合计最多 49%。</p>'
      + '<label class="fl">请谁</label><select class="fi" id="ptU">' + us.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('') + '</select>'
      + '<label class="fl">股份</label><div class="bz-seg" id="ptP">' + [10, 20, 30, 49].map(function (v, i) { return '<button data-v="' + v + '" class="' + (i === 1 ? 'on' : '') + '"><b>' + v + '%</b></button>'; }).join('') + '</div>'
      + '<label class="fl">入伙价</label><input class="fi" id="ptM" type="number" min="1" inputmode="numeric" placeholder="对方要付多少">'
      + '<button class="pri" id="ptGo">发出邀请</button><button class="ghost" data-close>取消</button>');
    var pct = 20;
    UI.sheet().querySelectorAll('#ptP [data-v]').forEach(function (b) { b.addEventListener('click', function () { pct = +b.getAttribute('data-v'); UI.sheet().querySelectorAll('#ptP button').forEach(function (x) { x.classList.toggle('on', x === b); }); }); });
    bind('ptGo', function () { var m = Math.floor(Number($('ptM').value) || 0); if (!m) return UI.toast('写个入伙价'); UI.close(); call('/api/biz/partner', { op: 'offer', x: at.x, y: at.y, to: $('ptU').value, pct: pct / 100, price: m }); });
  }

  /* ================= 伙计（仓库里） ================= */
  function staffHTML() {
    var M = BZ().me || {}, R = BZ().staffRule || {}, list = M.staff || [], room = M.lodging || 0, sys = M.sysCount != null ? M.sysCount : list.length;
    var head = '<div class="bz-stats"><div><em>住处</em><b>' + sys + '/' + room + '</b></div><div><em>工钱</em><b>' + gold(M.wages || 0) + '/天</b></div><div><em>能管 地 / 店</em><b>'
      + (list.filter(function (s) { return s.role === 'farm'; }).length * ((R.farm || {}).cap || 8)) + ' / ' + (list.filter(function (s) { return s.role === 'shop'; }).length * ((R.shop || {}).cap || 1)) + '</b></div></div>';
    var rows = list.length ? '<div class="t2-list">' + list.map(function (s, i) {
      var r = R[s.role] || {};
      return '<div class="t2-row">' + K.ic(s.role === 'farm' ? 'harvest' : 'grocery') + '<span>' + (s.who ? '街坊 ' + esc(s.who) + ' · ' + (r.name || '') : (r.name || '') + ' ' + (i + 1)) + '<em>' + (s.wage || r.wage) + '/天' + (s.who ? ' · 不占住处 · ' + (s.left ? '还有 ' + s.left + ' 天' : '今天到期') : '') + '</em></span>'
        + '<button class="t2-btn ghost" data-sr="' + s.id + '" data-to="' + (s.role === 'farm' ? 'shop' : 'farm') + '">改做' + ((R[s.role === 'farm' ? 'shop' : 'farm'] || {}).name || '') + '</button><button class="t2-btn ghost" data-sf="' + s.id + '">辞退</button></div>';
    }).join('') + '</div>' : K.empty(room ? '还没雇人' : '先盖一座住宅', room ? '人不在线也照样干活' : '每格瓦房住 1 个伙计');
    var hire = '<div class="bz-hire">' + ['farm', 'shop'].map(function (k) {
      var r = R[k] || {};
      return '<button data-hire="' + k + '"' + (sys >= room ? ' disabled' : '') + '>' + K.ic(k === 'farm' ? 'harvest' : 'grocery') + '<b>雇' + r.name + '</b><span>' + r.wage + '/天 · 管 ' + r.cap + (k === 'farm' ? ' 块地' : ' 家店') + '</span></button>';
    }).join('') + '</div>';
    var last = M.last ? '<p class="sub">上次 ' + hm(M.last.at) + '：种 ' + M.last.plant + ' 块 · 上架 ' + M.last.stock
      + (M.last.harvest ? ' · 收获 ' + M.last.harvest + ' 块' : '') + (M.last.buy ? ' · 集市进货 ' + M.last.buy : '') + (M.last.imp ? ' · 进口 ' + M.last.imp : '') + (M.last.sold ? ' · 出口 ' + M.last.sold : '') + (M.last.made ? ' · 作坊出货 ' + M.last.made : '') + (M.last.price ? ' · 调价 ' + M.last.price + ' 次' : '')
      + (M.last.skipCash ? ' · <b class="out">' + M.last.skipCash + ' 块钱不够留底，先空着</b>' : '') + '</p>' : '';
    var jb = '<button class="ghost bz-line" data-jobs>' + K.ic('user') + ' 招街坊当伙计 · 不占住处</button>';
    return head + rows + hire + jb + last;
  }
  function hm(ts) { var d = new Date(ts); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function bindStaff(root) {
    root.querySelectorAll('[data-hire]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-hire'), r = (BZ().staffRule || {})[k] || {}; if (confirm('雇一个' + r.name + '？每天 ' + r.wage + ' 工钱，今天的先付。')) call('/api/biz/staff', { op: 'hire', role: k }); }); });
    root.querySelectorAll('[data-sf]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('辞退这个伙计？今天的工钱不退。')) call('/api/biz/staff', { op: 'fire', id: b.getAttribute('data-sf') }); }); });
    root.querySelectorAll('[data-jobs]').forEach(function (b) { b.addEventListener('click', function () { if (window.Town2 && Town2.jobs) Town2.jobs(); }); });
    root.querySelectorAll('[data-sr]').forEach(function (b) { b.addEventListener('click', function () { call('/api/biz/staff', { op: 'role', id: b.getAttribute('data-sr'), role: b.getAttribute('data-to') }); }); });
  }
  // 别人请我合伙
  function offersHTML() {
    var O = BZ().offers || [];
    if (!O.length) return '';
    return K.fold('m-offer', 'transfer', '请我入伙', O.length + ' 个', '<div class="t2-list">' + O.map(function (o) {
      return '<div class="t2-row"><span>' + esc(o.from) + ' 的' + esc(o.shop || '铺子') + '<em>' + Math.round(o.pct * 100) + '% 股份 · 入伙价 ' + gold(o.price) + '</em></span><button class="t2-btn" data-oy="' + o.id + '">入伙</button><button class="t2-btn ghost" data-on2="' + o.id + '">婉拒</button></div>';
    }).join('') + '</div>', true);
  }
  function bindOffers(root) {
    root.querySelectorAll('[data-oy]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('付入伙价入伙？')) call('/api/biz/partner', { op: 'accept', id: b.getAttribute('data-oy') }); }); });
    root.querySelectorAll('[data-on2]').forEach(function (b) { b.addEventListener('click', function () { call('/api/biz/partner', { op: 'decline', id: b.getAttribute('data-on2') }); }); });
  }

  /* ================= 供货合同（集市） ================= */
  function contractsTab(body) {
    var C = BZ().contracts || [], R = BZ().contractRule || {};
    var open = C.filter(function (c) { return c.state === 'open' && !c.mineBuyer; });
    var mine = C.filter(function (c) { return (c.mineBuyer || c.mineSeller) && c.state !== 'done'; });
    var done = C.filter(function (c) { return (c.mineBuyer || c.mineSeller) && c.state === 'done'; });
    function row(c) {
      var st = c.state === 'open' ? '等人签' : c.state === 'active' ? '供货中 · 剩 ' + c.left + ' 期 · 已交 ' + c.delivered : '结束：' + esc(c.endWhy);
      var btn = c.state === 'open' && !c.mineBuyer ? '<button class="t2-btn" data-ks="' + c.id + '">签</button>'
        : c.state === 'open' && c.mineBuyer ? '<button class="t2-btn ghost" data-kc="' + c.id + '">撤</button>'
          : c.state === 'active' && c.mineSeller ? '<button type="button" class="t2-btn pri" data-kd="' + c.id + '">供货</button><button class="t2-btn ghost" data-kq="' + c.id + '">不做了</button>' : '';
      return '<div class="t2-row">' + K.ic(c.item) + '<span>' + esc(c.name) + ' 每天 ' + c.qty + ' ' + bu(c.item) + ' · ' + c.days + ' 天<em>' + esc(c.buyer) + (c.seller ? ' ← ' + esc(c.seller) : '') + ' · ' + st + '</em></span><b>' + c.price + '/' + bu(c.item) + '</b>' + btn + '</div>';
    }
    var html = K.hero('scroll', '供货合同', '买家先押款，到期自动交货，也可提前交一期');
    html += open.length ? K.fold('k-open', 'buy', '求购', open.length + ' 份', '<div class="t2-list">' + open.map(row).join('') + '</div>', true) : '';
    html += mine.length ? K.fold('k-mine', 'transfer', '我的合同', mine.length + ' 份', '<div class="t2-list">' + mine.map(row).join('') + '</div>', true) : '';
    if (!open.length && !mine.length) html += '<p class="t2-calm">现在没人求购，你也没有合同</p>';
    if (done.length) html += K.fold('k-done', 'guide', '结束的', done.length + ' 份', '<div class="t2-list">' + done.slice(-10).reverse().map(row).join('') + '</div>', false);
    // 发求购
    var items = Object.keys(cfg().crops || {}).filter(function (k) { return !cfg().crops[k].hidden; }).concat(Object.keys(cfg().goods || {}), ['fert']);
    var shops = (D().plots || []).filter(function (p) { return p.owner === me() && p.anchor !== false && p.kind === 'shop' && !p.residential && p.shop !== 'workshop'; });
    var form = '<div class="t2-two"><select class="fi" id="kI">' + items.map(function (k) { return '<option value="' + k + '">' + esc(itemName(k)) + '（市价 ' + refPrice(k) + '）</option>'; }).join('') + '</select></div>'
      + '<div class="t2-three bz-in"><label><em>每天几批</em><input class="fi" id="kQ" type="number" min="1" value="10" inputmode="numeric"></label><label><em>一批的价</em><input class="fi" id="kP" type="number" min="1" inputmode="numeric"></label><label><em>几天</em><input class="fi" id="kD" type="number" min="1" max="' + (R.maxDays || 14) + '" value="3" inputmode="numeric"></label></div>'
      + (shops.length ? '<label class="fl">送到</label><select class="fi" id="kS"><option value="">我的仓库</option>' + shops.map(function (p) { return '<option value="' + p.x + ',' + p.y + '">' + esc(p.title || p.name) + '的货架</option>'; }).join('') + '</select>' : '')
      + '<div class="kv"><span>要押</span><b id="kE">0</b></div><button class="pri" id="kGo">' + K.ic('scroll') + ' 挂出求购</button><p class="sub">连续 ' + (R.missLimit || 2) + ' 天交不上货，合同作废，押金退回</p>';
    html += K.fold('k-new', 'rename', '我要求购', '', form, false);
    body.innerHTML = html;
    K.bindFolds(body);
    function upd() { var q = +($('kQ') || {}).value || 0, pr = +($('kP') || {}).value || 0, dd = +($('kD') || {}).value || 0; if ($('kE')) $('kE').textContent = gold(q * pr * dd); }
    var ki = $('kI');
    if (ki) { ki.addEventListener('change', function () { $('kP').value = refPrice(ki.value); upd(); }); $('kP').value = refPrice(ki.value); }
    ['kQ', 'kP', 'kD'].forEach(function (id) { var el = $(id); if (el) el.addEventListener('input', upd); });
    upd();
    bind('kGo', function () {
      var b = { item: $('kI').value, qty: +$('kQ').value, price: +$('kP').value, days: +$('kD').value };
      var s = $('kS') && $('kS').value;
      if (s) { var a = s.split(','); b.x = +a[0]; b.y = +a[1]; }
      if (!confirm('押 ' + gold(b.qty * b.price * b.days) + ' 挂出求购？')) return;
      call('/api/biz/contract', b);
    });
    body.querySelectorAll('[data-ks]').forEach(function (b) { b.addEventListener('click', function () {
      // 签之前看自己仓库：一点没有不让签；不够第一天的量先提醒（交不到一半算没交上，连续两天就作废）
      var c = C.find(function (x) { return x.id === b.getAttribute('data-ks'); }) || {}, have = Math.floor((D().bag || {})[c.item] || 0), u = bu(c.item);
      if (!have) return UI.toast('仓库里没有' + (c.name || '') + '，先备货再签');
      var msg = '签这份合同？每天从你仓库自动交 ' + c.qty + ' ' + u + c.name + '，一' + u + ' ' + c.price + '，共 ' + c.days + ' 天。';
      if (have < c.qty) msg = '仓库只有 ' + have + ' ' + u + '，第一天要交 ' + c.qty + ' ' + u + '。\n交不到一半算这天没交上，连续两天合同就作废。\n还要签吗？';
      if (confirm(msg)) call('/api/biz/contract/' + b.getAttribute('data-ks') + '/sign', { force: have < c.qty });
    }); });
    body.querySelectorAll('[data-kc]').forEach(function (b) { b.addEventListener('click', function () { call('/api/biz/contract/' + b.getAttribute('data-kc') + '/cancel', {}); }); });
    body.querySelectorAll('[data-kd]').forEach(function (b) { b.addEventListener('click', function () {
      if (b.disabled) return;
      var c = C.find(function (x) { return x.id === b.getAttribute('data-kd'); });
      if (!c) return;
      b.disabled = true;
      call('/api/biz/contract/' + c.id + '/deliver', { left: c.left }).finally(function () { b.disabled = false; });
    }); });
    body.querySelectorAll('[data-kq]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('不做了？剩下的押金退给买家。')) call('/api/biz/contract/' + b.getAttribute('data-kq') + '/quit', {}); }); });
  }

  /* ================= 买化肥：农资店 or 系统 ================= */
  function openFertBuy(need, then) {
    var F = (BZ().farmshops || []).filter(function (f) { return f.stock > 0; }).sort(function (a, b) { return a.price - b.price; });
    var sys = (D().g2 || {}).fertPrice || 20;
    var html = '<h3>' + K.ic('fert') + ' 买化肥</h3><p class="sub">一格一袋，剩余生长时间减半</p><label class="fl">几袋</label><input class="fi" id="fbN" type="number" min="1" value="' + (need || 1) + '" inputmode="numeric"><div class="t2-menu">'
      + F.map(function (f) { return '<button data-fs="' + f.x + ',' + f.y + '">' + K.ic('farmshop') + '<b>' + esc(f.name) + '<i>' + esc(f.owner) + ' · 还有 ' + f.stock + ' 袋</i></b><span>' + f.price + '/袋</span></button>'; }).join('')
      + '<button data-fs="sys">' + K.ic('dock') + '<b>系统进口<i>随时有货</i></b><span>' + sys + '/袋</span></button></div><button class="ghost" data-close>取消</button>';
    UI.open(html);
    UI.sheet().querySelectorAll('[data-fs]').forEach(function (b) {
      b.addEventListener('click', function () {
        var n = Math.floor(Number($('fbN').value) || 0); if (!n) return;
        var v = b.getAttribute('data-fs'); UI.close();
        var pr = v === 'sys' ? UI.api('/api/g2/fert/buy', { qty: n }) : UI.api('/api/biz/fert', { x: +v.split(',')[0], y: +v.split(',')[1], qty: n });
        pr.then(function (r) { if (r.town) UI.render(r.town); UI.toast(r.msg); if (then) then(); }).catch(function (e) { UI.toast(e.message); });
      });
    });
  }

  /* ================= 看看村民 ================= */
  function openVillager(uid) {
    var u = UI.users().find(function (x) { return x.id === uid; }) || {};
    var plots = (D().plots || []).filter(function (p) { return p.owner === uid && p.anchor !== false; });
    var shops = plots.filter(function (p) { return p.kind === 'shop'; }), farms = plots.filter(function (p) { return p.kind !== 'shop'; });
    var cells = plots.reduce(function (a, p) { return a + (p.n || 1); }, 0);
    var rank = (D().rank || []).find(function (r) { return r.id === uid; });
    var ch = ((D().g2 || {}).chambers || []).find(function (c) { return c.members.indexOf(u.name) > -1; });
    var html = '<div class="bz-head">' + K.ic('user', 'xl') + '<div><b>' + esc(u.name || '村民') + '</b><span>' + plots.length + ' 块地 · ' + cells + ' 格' + (ch ? ' · ' + esc(ch.name) + (ch.leader === u.name ? '会长' : '') : '') + '</span></div></div>';
    if (rank) html += '<div class="bz-stats"><div><em>家底</em><b>' + gold(rank.asset) + '</b></div><div><em>铺子日入</em><b>' + gold(rank.daily) + '</b></div><div><em>饱食</em><b>' + rank.hunger + '</b></div></div>';
    html += K.fold('v-shop', 'grocery', '房子', shops.length + ' 座', shops.length ? '<div class="t2-list">' + shops.map(function (p) {
      var tr = TRADE[p.trade] || null;
      return '<div class="t2-row" data-vx="' + p.x + ',' + p.y + '">' + K.ic(USE_ICON[p.shop] || 'home') + '<span>' + esc(p.title || p.name) + '<em>' + esc(p.bldName || '') + ' · ' + esc(p.name || '') + ' · ' + esc(UI.place(p)) + '</em></span>' + (tr && !p.residential && !p.ranch ? '<i class="bz-dot ' + tr[1] + '">' + tr[0].slice(2) + '</i>' : '') + '<b class="bz-go">›</b></div>';
    }).join('') + '</div>' : K.empty('还没盖房'), true);
    html += K.fold('v-farm', 'field', '田地', farms.length + ' 块', farms.length ? '<div class="t2-list">' + farms.map(function (p) {
      return '<div class="t2-row" data-vx="' + p.x + ',' + p.y + '">' + K.ic(p.crop || 'soil') + '<span>' + esc(p.crop ? p.name : '空地') + '<em>' + (p.n || 1) + ' 格 · ' + esc(UI.place(p)) + '</em></span><b class="bz-go">›</b></div>';
    }).join('') + '</div>' : K.empty('没有田'), shops.length === 0);
    html += '<button class="ghost" data-close>关闭</button>';
    UI.open(html);
    K.bindFolds(UI.sheet());
    UI.sheet().querySelectorAll('[data-vx]').forEach(function (r) { r.addEventListener('click', function () { var a = r.getAttribute('data-vx').split(','); var p = UI.plotAt(+a[0], +a[1]); UI.close(); if (p) UI.focus(p); }); });
  }

  // 别人的铺子：进店看看
  function openOtherShop(p) {
    var U = (BZ().uses || {})[p.shop] || {}, tr = TRADE[p.trade] || TRADE.ok, PR = BZ().prices || [];
    var lv = PR.find(function (x) { return x.k === p.priceLv; });
    var html = '<div class="bz-head">' + K.ic(USE_ICON[p.shop] || 'home', 'xl') + '<div><b>' + esc(p.title || U.name || p.name) + '</b><span>' + esc(p.ownerName) + ' · ' + esc(p.bldName || '') + ' · ' + esc(U.name || '') + ' · ' + (p.n || 1) + ' 格</span></div></div>';
    if (!U.res) html += '<div class="bz-trade ' + tr[1] + '"><i></i><b>' + tr[0] + '</b><span>' + (U.wholesale ? '批发价 · 行情加一成' : lv ? '定价' + lv.name : '') + (p.rivals ? ' · 附近同行 ' + p.rivals + ' 家' : '') + ' · 货架 ' + (p.shelfN || 0) + '/' + (p.shelfCap || 0) + '</span></div>';
    else html += '<p class="sub">住宅，不能强制收购</p>';
    if (!U.res && window.TownEcon) html += TownEcon.salesHTML(p, false);
    // 货架上的货：玩家也能买
    var bk = Object.keys(p.buy || {});
    if (bk.length && window.TownEcon) html += K.fold('os-shelf', 'barn', '货架', bk.length + ' 样 · 能买', '<div class="t2-list">' + bk.map(function (k) {
      return '<div class="t2-row tight">' + K.ic(k) + '<span>' + esc(itemName(k)) + '<em>' + (p.shelf[k] || 0) + ' ' + bu(k) + ' · 一' + bu(k) + ' ' + gold(p.buy[k]) + '</em></span><button class="t2-btn" data-osb="' + k + '">买</button></div>';
    }).join('') + '</div>', true);
    if (window.TownEcon) html += TownEcon.eatHTML(p);
    if (p.shop === 'farmshop' && p.shelfN) html += '<button class="pri" id="osF">' + K.ic('fert') + ' 在这儿买化肥 ' + p.fertPrice + '/袋</button>';
    if (p.myPct) html += '<p class="sub">你在这家店占 ' + Math.round(p.myPct * 100) + '%</p>';
    html += '<button class="ghost" id="osV">看看' + esc(p.ownerName) + '的全部家当</button><button class="ghost" data-close>关闭</button>';
    UI.page(html, { title: p.title || U.name || p.name, hero: UI.hero(p), badge: p.ownerName + (U.res ? '家' : '的' + (U.name || '铺子')), chip: (LOOKS[p.look || 0] || LOOKS[0]).name });
    bind('osF', function () { fertAt(xy(p)); });
    K.bindFolds(UI.sheet());
    UI.sheet().querySelectorAll('[data-osb]').forEach(function (b) { b.addEventListener('click', function () { TownEcon.buyFromShop(p, b.getAttribute('data-osb')); }); });
    if (window.TownEcon) TownEcon.bindEat(p);
    bind('osV', function () { openVillager(p.owner); });
  }
  function fertAt(at) {
    UI.open('<h3>' + K.ic('fert') + ' 买化肥</h3><label class="fl">几袋</label><input class="fi" id="faN" type="number" min="1" value="5" inputmode="numeric"><button class="pri" id="faGo">买</button><button class="ghost" data-close>取消</button>');
    bind('faGo', function () { var n = Math.floor(Number($('faN').value) || 0); UI.close(); call('/api/biz/fert', { x: at.x, y: at.y, qty: n }); });
  }

  window.TownBiz = {
    build: openBuild, shop: function (p, pg) { return openShop(p, pg || ''); }, shelfQty: function (p, k, back) { return openShelfQty(p, k, 'on', back); }, otherShop: openOtherShop, convert: openConvert, villager: openVillager, fertBuy: openFertBuy,
    staffHTML: staffHTML, bindStaff: bindStaff, offersHTML: offersHTML, bindOffers: bindOffers, contracts: contractsTab,
    USE_ICON: USE_ICON, TRADE: TRADE
  };
  if (UI.data()) UI.render(UI.data());
})();

