/* 荆紫关 2.0 界面：公告/指南、镇务（财政、钱庄、商会、执法）、集市（货物、地产）、
 * 地块卡片上的 2.0 操作（施肥、铲除、挂牌、退地、进货、改造、加工、收购、帮工）。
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
  function hm(ts, beijing) { if (beijing) { var b = new Date(ts + 8 * 3600000); return (b.getUTCMonth() + 1) + '/' + b.getUTCDate() + ' ' + ('0' + b.getUTCHours()).slice(-2) + ':' + ('0' + b.getUTCMinutes()).slice(-2); } var d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function act(path, body, method) {
    if (method) return UI.api(path, body, method, { townOnly: true }).then(function (r) { if (r.town) UI.render(r.town); if (r.msg) UI.toast(r.msg); return r; }).catch(function (e) { UI.toast(e.message); });
    return UI.act(path, body);
  }
  function canPrice(p) { return p.canPrice != null ? p.canPrice : ['grocery', 'diner', 'cafe', 'flower', 'inn'].indexOf(p.shop) >= 0; }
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
  var closePanelButton = '<button type="button" class="jzg-panel-close" data-close aria-label="关闭">×</button>';
  function empty(t, sub) { return '<div class="pane-empty"><b>' + t + '</b>' + (sub || '') + '</div>'; }
  function tabs(id, list, cur) {
    return '<div class="t2-tabs" id="' + id + '">' + list.map(function (t) { return '<button type="button" aria-pressed="' + (t[0] === cur) + '" data-tab="' + t[0] + '"' + (t[0] === cur ? ' class="on"' : '') + '>' + (t[2] ? ic(t[2]) : '') + '<span>' + t[1] + '</span></button>'; }).join('') + '</div>';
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
    if (!o.p && o.info && o.info.terrain === 'dock' && UI.state()) {
      var hh = new Date(Date.now() + 8 * 3600000).getUTCHours(), nt = hh >= 20 || hh < 5, tr0 = (g2().me || {}).trip;
      acts.push(['钓鱼', 'fish', false, false, 'go']);
      acts.push([tr0 ? '船在江上' : '租船打鱼', 'dock']);
      return { sub: tr0 ? '船 ' + left(tr0.back) + '后回来' : nt ? '夜市开着 · 租船打鱼' : '租船下江打鱼 · 晚上有夜市' };
    }
    if (!o.p && o.lm) {
      var fid = o.lm.fn || o.lm.id;   // 新片区的地标和老地标同一套玩法（world.js LANDMARKS 的 fn）
      if (fid === 'gov') { acts.push(['镇务', 'gov', false, false, 'go']); return { sub: '财政 · 钱庄 · 商会' }; }
      if (o.lm.id === 'market' && UI.state()) { var fz = (UI.data() || {}).fair || {}; acts.unshift([fz.on ? '逛' + fz.name : '集市活动', 'fair', false, false, 'go']); acts.push(['行情', 'board', false, true]); }
      // 地标互动：每个地标一件事
      var L = lm(), id = fid, R = L.rule || {};
      if (id === 'chenghuang') { acts.push([L.pray ? '看签' : '求签', 'lm-pray', false, false, 'go']); acts.push(['庙会福签', 'lm-fu']); return { sub: L.luck ? '今日 ' + L.luck.name + ' · ' + L.luck.text : '求签得当天好运 · 香火 ' + ((R.pray || {}).cost || 20) }; }
      if (id === 'clinic') { acts.push(['看诊', 'lm-clinic', false, false, 'go']); return { sub: '花钱补满饱食' }; }
      if (id === 'school') { acts.push(['捐资', 'lm-school', false, false, 'go']); return { sub: L.donated ? '已捐 ' + gold(L.donated) : '捐资助学 · 功德榜' }; }
      if (id === 'station') { var wl = ((R.work || {}).perDay || 3) - (L.work || 0); acts.push(['货运单', 'lm-freight', false, false, 'go']); acts.push([wl > 0 ? '打零工' : '零工满了', 'lm-work', wl <= 0]); return { sub: '今天 ' + (L.fr == null ? 4 : L.fr) + ' 张货运单 · 零工还剩 ' + Math.max(0, wl) + ' 趟' }; }
      if (id === 'sanshengbei') { acts.push([L.sign ? '已打卡' : '打卡', 'lm-sign', !!L.sign, false, 'go']); return { sub: L.signDays ? '已打卡 ' + L.signDays + ' 天' : '豫 · 鄂 · 陕三省交界' }; }
      if (id === 'post') { var LTc = (UI.data() || {}).letters || {}; acts.push([LTc.open ? '看信 · ' + LTc.open + ' 封' : '进邮局', 'lm-post', false, false, 'go']); return { sub: (LTc.open ? LTc.open + ' 封街坊来信' + (LTc.ready ? '，' + LTc.ready + ' 封现在就能送' : '') : '今天的信办完了') + (L.mail ? ' · ' + L.mail + ' 件新包裹' : '') }; }
      if (id === 'teahouse') { acts.push(['进茶馆', 'lm-tea', false, false, 'go']); return { sub: '棋牌 · 拿作物当筹码' }; }
      if (HALLS[id] || id === 'board') { acts.push(['街坊告示', 'lm-board', false, false, 'go']); return { sub: L.unread ? L.unread + ' 条新回复' : '求购、出售、招人、闲聊' }; }
      return null;
    }
    var p = o.p;
    if (!p || !p.owner || !UI.state()) return null;
    var mine = p.owner === me(), G = g2(), out = {};
    if (mine) {
      if (p.kind === 'shop') {
        // 自己的房子：主按钮是「经营」，有进账再加一个收账
        acts.length = 0;
        if (p.ranch) {
          var rr = p.ranch, rn = Date.now();
          out.sub = (p.bldName || '') + ' · ' + (!rr.readyAt ? '空着，喂一茬' : rr.readyAt <= rn ? '出栏了 · ' + rr.n + ' 个' : left(rr.readyAt) + '后出栏');
          acts.push([!rr.readyAt ? '喂' : rr.readyAt <= rn ? '收' : '看看', 'ranch', false, !!rr.readyAt && rr.readyAt > rn, !rr.readyAt || rr.readyAt <= rn ? 'go' : '']);
          if (p.takeover) { out.sub = '被收购 · 出价 ' + gold(p.takeover.offer) + (p.takeover.defended ? ' · 守着' : '') + ' · 剩 ' + left(p.takeover.endsAt); acts.unshift(['应对', 'tk-respond', false, false, 'go']); }
          return out;
        }
        if (p.residential) out.sub = (p.bldName || '') + ' · 住宅 · 伙计住这里';
        else if (p.shop === 'workshop') {
          var ww = p.work || [], wdn = ww.filter(function (j) { return j.readyAt <= Date.now(); }).length, free = workshopFree(p);
          out.sub = '作坊 · ' + (wdn ? '待收 ' + wdn + ' 单' : ww.length ? '在做 ' + ww.length + ' 单' : '未开工') + (free ? ' · 空位 ' + free + ' 个' : '');
        }
        else out.sub = shelfStatus(p) + (p.upkeep ? ' · 开支 ' + gold(p.upkeep) + '/天' : '');
        var pending = Math.floor(p.pending || 0);
        if (pending > 0) { out.sub += ' · 待收 ' + gold(pending); acts.push(['收账', 'collect', false, false, 'go']); }
        acts.push(['经营', 'manage', false, pending > 0, pending > 0 ? '' : 'go']);
      }
      if (p.takeover) {
        out.sub = '被收购 · 出价 ' + gold(p.takeover.offer) + (p.takeover.defended ? ' · 守着' : '') + ' · 剩 ' + left(p.takeover.endsAt);
        acts.unshift(['应对', 'tk-respond', false, false, 'go']);
      } else if (p.forSale) out.sub = (out.sub || info.sub) + ' · 挂牌 ' + gold(p.forSale);
      if (p.kind !== 'shop') {
        if (p.sealedUntil > Date.now()) out.sub = '查封整顿 · 剩 ' + left(p.sealedUntil);
        acts.push(['更多', 'more', false, true]);
      }
      return out;
    }
    // 别人的地
    if (p.kind === 'shop') {
      acts.push([p.residential ? '看看' : '进店', 'shop-view', false, false, 'go']);
      var desc = p.residential ? '住宅' : p.ranch ? (p.ranch.readyAt ? (p.ranch.readyAt <= Date.now() ? '已出栏' : '养殖中') : '待喂') : p.shop === 'workshop' ? '作坊' : shelfStatus(p);
      out.sub = [!info.ownerLink && p.ownerName, UI.place(p), desc].filter(Boolean).join(' · ');
    } else {
      var si = window.TownEcon ? TownEcon.stealInfo(p) : null;
      if (si && si.ok) acts.push(['顺手摘', 'steal', false, false, 'go']);
      acts.push([p.ownerName, 'villager', false, true]);
      if (si && !si.ok && p.ready) out.sub = (info.sub || '') + ' · ' + si.no;
      if (p.scarecrow) out.sub = (out.sub || info.sub || '') + ' · 稻草人';
    }
    if (p.forSale) acts.unshift(['买 ' + gold(p.forSale), 'estate-buy', false, false, 'go']);
    if (p.stockCompany && window.TownEcon) acts.push(['商号股', 'stock-company', false, true]);
    else if (!p.residential && !p.takeover) acts.push(['收购', 'takeover', false, true]);
    if (p.takeover) acts.push(['加价', 'takeover', false, true]);
    if (p.takeover) out.sub = (p.takeover.mineBy ? '你出价最高 · ' : '正被 ' + p.takeover.by + ' 收购 · ') + gold(p.takeover.offer) + (p.takeover.defended ? ' · 守着' : '') + ' · 剩 ' + left(p.takeover.endsAt);
    return out;
  }

  function act2(a, o) {
    var p = o.p;
    if (a === 'stock-company' && p && p.stockId && window.TownEcon) {
      TownEcon.stock(p.stockId);
      return true;
    }
    switch (a) {
      case 'gov': UI.hide(); UI.pane('gov'); return true;
      case 'lm-pray': if (needLogin()) return true; openTemple(); return true;
      case 'lm-fu': if (needLogin()) return true; openFu(); return true;
      case 'lm-freight': if (needLogin()) return true; openFreight(); return true;
      case 'lm-work': if (needLogin()) return true; act('/api/lm/work', {}, 'POST'); return true;
      case 'lm-sign': if (needLogin()) return true; act('/api/lm/sign', {}, 'POST'); return true;
      case 'lm-clinic': if (needLogin()) return true; openClinic(); return true;
      case 'lm-school': if (needLogin()) return true; openSchool(); return true;
      case 'lm-board': if (needLogin()) return true; openPosts(''); return true;
      case 'lm-post': if (needLogin()) return true; if (window.TownGames) TownGames.post(); return true;
      case 'lm-tea': if (needLogin()) return true; if (window.TownGames) TownGames.tea(); return true;
      case 'fish': if (needLogin()) return true; if (window.TownGames) TownGames.fish(); return true;
      case 'fair': if (needLogin()) return true; if (window.TownGames) TownGames.fair(); return true;
      case 'more': openMore(p); return true;
      case 'tk-respond': openRespond(p); return true;
      case 'dock': if (window.TownEcon) { TownEcon.dock(); return true; } return false;
      case 'board': if (window.TownEcon) { TownEcon.board(); return true; } return false;
      case 'steal': if (window.TownEcon) { TownEcon.steal(p); return true; } return false;
      case 'ranch': if (window.TownEcon) { TownEcon.ranch(p); return true; } return false;
      case 'estate-buy': {
        var e = (g2().estate || []).find(function (x) { return x.x === (p.ax != null ? p.ax : p.x) && x.y === (p.ay != null ? p.ay : p.y); }) || (g2().estate || []).find(function (x) { return x.x === p.x && x.y === p.y; });
        if (!e) { UI.toast('已经下架了'); return true; }
        if (!confirm('花 ' + gold(e.price) + ' 买下这块地？')) return true;
        act('/api/g2/estate/' + e.id + '/buy', {}); return true;
      }
      case 'takeover': openTakeover(p); return true;
      case 'build': if (window.TownBiz) { TownBiz.build(p); return true; } return false;
      case 'manage': if (p.ranch && window.TownEcon) { TownEcon.ranch(p); return true; } if (p.kind === 'shop' && window.TownBiz) { TownBiz.shop(p); return true; } return false;
      case 'collect': if (window.TownBiz) { var c = p.ax != null ? { x: p.ax, y: p.ay } : { x: p.x, y: p.y }; UI.act('/api/biz/collect', c); return true; } return false;
      case 'shop-view': if (window.TownBiz) { TownBiz.otherShop(p); return true; } return false;
      case 'villager': if (window.TownBiz) { TownBiz.villager(p.owner); return true; } return false;
    }
    return false;
  }
  function confirmGo(msg, path, body) { if (confirm(msg)) act(path, body); return true; }

  // 自己的地：更多操作
  function openMore(p) {
    var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y, items = [];
    var growing = p.crop && !p.ready;
    if (growing && !p.fert) items.push(['fert', '施肥', '快一半 · 用 ' + (p.n || 1) + ' 袋']);
    if (growing) items.push(['uproot', '铲除', '种子钱不退']);
    var SR = g2().steal || {};
    if (p.kind !== 'shop' && (p.n || 1) >= 4) items.push(['scare', p.scarecrow ? '稻草人立着' : '立稻草人', p.scarecrow ? '街坊摘不了' : gold(SR.scarecrow || 60) + ' · 护 ' + (SR.scareDays || 3) + ' 天']);
    if (!p.takeover && !p.stockCompany) items.push(['estate', p.forSale ? '改价 / 撤牌' : '挂牌出售', p.forSale ? '现价 ' + gold(p.forSale) : '交 5% 税']);
    if (p.kind !== 'shop' && !p.crop && !p.stockCompany) items.push(['refund', '退地', '退回一半地价']);
    if (p.stockCompany && window.TownEcon) items.push(['stock', '商号股', '查看持股与交易']);
    var html = '<h3>' + esc(UI.place(p)) + '</h3><div class="t2-menu">' + items.map(function (i) {
      return '<button data-m="' + i[0] + '"' + (i[0] === 'scare' && p.scarecrow ? ' disabled' : '') + '>' + ic({ fert: 'fert', uproot: 'demolish', estate: 'buy', refund: 'coin', scare: 'scarecrow', stock: 'chart' }[i[0]] || 'guide') + '<b>' + i[1] + '</b><span>' + esc(i[2]) + '</span></button>';
    }).join('') + '</div><button class="ghost" data-close>关闭</button>';
    UI.open(html);
    UI.sheet().querySelectorAll('[data-m]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.getAttribute('data-m');
        if (m === 'fert') return go(function () { var have = (UI.data().bag || {}).fert || 0; if (have < (p.n || 1)) return openFertBuy((p.n || 1) - have, function () { act('/api/g2/fert/use', { x: x, y: y }); }); act('/api/g2/fert/use', { x: x, y: y }); });
        if (m === 'uproot') return go(function () { if (confirm('铲掉' + (p.name || '庄稼') + '？种子钱不退。')) act('/api/g2/uproot', { x: x, y: y }); });
        if (m === 'workshop') return openWorkshop(p);
        if (m === 'scare') return go(function () { if (window.TownEcon) TownEcon.scarecrow(p); });
        if (m === 'estate') return openEstate(p);
        if (m === 'stock') return TownEcon.stock(p.stockId, function () { openMore(p); });
        if (m === 'refund') return go(function () { if (confirm('退掉这块地？退回 ' + gold(Math.round((p.price || 0) * 0.5)) + '。')) act('/api/world/demolish', { x: x, y: y }); });
      });
    });
    function go(fn) { UI.close(); fn(); }
  }
  
  function openFertBuy(need, then) {
    if (window.TownBiz) return TownBiz.fertBuy(need, then);
    var price = g2().fertPrice || 20;
    UI.open('<h3>买化肥</h3><p class="sub">' + price + ' 金币一袋</p><label class="fl">几袋</label><input class="fi" id="fbN" type="number" min="1" value="' + (need || 1) + '">'
      + '<button class="pri" id="fbGo">买</button><button class="ghost" data-close>取消</button>');
    $('fbGo').addEventListener('click', function () {
      var n = num('fbN'); if (!n) return;
      UI.close();
      UI.api('/api/g2/fert/buy', { qty: n }).then(function (r) { if (r.town) UI.render(r.town); UI.toast(r.msg); if (then) then(); }).catch(function (e) { UI.toast(e.message); });
    });
  }
  // 作坊「工具」里的生产计划：第二层打开，设好或「返回作坊」都回到作坊页
  function openWorkshopPlan(p) {
    var back = function () { setTimeout(function () { var q = UI.plotAt(p.x, p.y); openWorkshop(q || p); }, 0); };
    UI.open(TownEcon.workshopPlanHTML(p) + '<button class="ghost" id="wpBack">返回作坊</button>');
    TownEcon.bindWorkshopPlan(p, back);
    var b = $('wpBack'); if (b) b.addEventListener('click', back);
  }
  function openWorkshop(p) {
    var C = cfg(), R = C.recipes || {}, G = C.goods || {}, bag = UI.data().bag || {}, x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y;
    var work = p.work || [], ready = work.filter(function (j) { return j.readyAt <= Date.now(); });
    var BU = function (k) { return window.TownEcon ? TownEcon.bu(k) : '个'; };
    var html = '<h3>作坊</h3><p class="sub">' + (p.n || 1) + ' 个位子 · 一位一批 · 自动分到空位</p>';
    if (work.length) html += '<div class="t2-list">' + work.map(function (j) {
      return '<div class="t2-row tight">' + ic(j.recipe) + '<span><b>' + esc(G[j.recipe].name) + ' ' + (j.out || j.qty) + ' ' + BU(j.recipe) + '</b><em>' + j.qty + ' 批</em></span><b>' + (j.readyAt <= Date.now() ? '好了' : left(j.readyAt)) + '</b></div>';
    }).join('') + '</div>';
    if (ready.length) html += '<button class="pri" id="wsGet">收货</button>';
    html += '<h4 class="bk-h">手动下单</h4><div class="t2-menu">' + Object.keys(R).map(function (k) {
      var need = Object.keys(R[k].in).map(function (i) { return R[k].in[i] + ' ' + BU(i) + itemName(i) + '（有 ' + (bag[i] || 0) + '）'; }).join('、');
      var lp = window.TownEcon ? TownEcon.price(k) : G[k].sell, out = R[k].out || 1;
      return '<button data-r="' + k + '"' + (R[k].illegal ? ' class="danger"' : '') + '>' + ic(k) + '<b>' + esc(G[k].name) + (R[k].illegal ? ' · 违法，只能夜里去码头卖' : ' · 行情 ' + lp + '/' + BU(k)) + '<i>一批：' + need + ' → ' + out + ' ' + BU(k) + esc(G[k].name) + '</i></b><span>' + UI.span(R[k].time) + '</span></button>';
    }).join('') + '</div>'
      + '<h5 class="t2-h5">工具</h5><div class="bz-acts">' + (window.TownEcon ? '<button data-wa="plan">' + ic('scroll') + '<span>' + (p.wplan && p.wplan.recipe ? '在做：' + esc((G[p.wplan.recipe] || {}).name || p.wplan.recipe) : '生产计划') + '</span></button>' : '') + '<button data-wa="convert">' + ic('build') + '<span>改造</span></button>' + (p.stockCompany ? '' : '<button data-wa="estate">' + ic('buy') + '<span>' + (p.forSale ? '改价 / 撤牌' : '挂牌') + '</span></button><button data-wa="demolish" class="danger">' + ic('demolish') + '<span>拆掉</span></button>') + '</div>'
      + '<button class="ghost" data-close>关闭</button>';
    if (UI.page) UI.page(html, { title: '作坊', hero: UI.hero(p), badge: p.title || p.name || '' }); else UI.open(html);
    UI.sheet().querySelectorAll('[data-wa]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-wa');
        if (a === 'estate') return openEstate(p);
        if (a === 'plan') return openWorkshopPlan(p);
        if (a === 'convert' && window.TownBiz && TownBiz.convert) return TownBiz.convert(p);
        if (a === 'demolish') { if ((p.work || []).length) return UI.toast('作坊里还有活没干完'); if (!confirm('拆掉作坊？退建筑的三成。')) return; UI.close(); act('/api/world/demolish', { x: x, y: y }); }
      });
    });
    var g = $('wsGet');
    if (g) g.addEventListener('click', function () { UI.close(); act('/api/g2/workshop/collect', { x: x, y: y }); });
    UI.sheet().querySelectorAll('[data-r]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-r'), inp = R[k].in, max = 200;
        if (R[k].illegal && !confirm('私烟违法：在码头卖时可能被查（白天 8%、夜里 4%），查到没收身上的私烟、罚款、拘留 10 分钟。继续？')) return;
        Object.keys(inp).forEach(function (i) { max = Math.min(max, Math.floor((bag[i] || 0) / inp[i])); });
        if (max < 1) return UI.toast('原料不够');
        var n = Number(prompt('做几批？（原料够做 ' + max + ' 批，一批出 ' + (R[k].out || 1) + ' ' + BU(k) + '，自动分到 ' + (p.n || 1) + ' 个位子上）', String(max))) || 0;
        if (n < 1) return;
        UI.close(); act('/api/g2/workshop/start', { x: x, y: y, recipe: k, qty: Math.min(n, max) });
      });
    });
  }
  function openEstate(p) {
    var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y;
    // 挂牌记在地块的锚格上；不管从哪一格点进来都按锚格找
    var e = (g2().estate || []).find(function (q) { if (!q.mine) return false; if (q.x === x && q.y === y) return true; var a = UI.plotAt(q.x, q.y) || {}; return (a.ax != null ? a.ax : a.x) === x && (a.ay != null ? a.ay : a.y) === y; });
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
    var min = Math.ceil((p.value || 0) * (R.mult || 1)), fr = R.fee || 0.05, hrs = Math.round((R.notice || 21600000) / 3600000);
    var tk = p.takeover;
    var df = tk ? (tk.freeze && tk.offer ? tk.freeze / tk.offer : (R.defend || 0.5)) : (p.tkRate || R.defend || 0.5);
    var selfRaise = !!(tk && tk.mineBy);
    if (tk) {
      // 竞价或自己追加出价：至少比现价高 10%
      var tkObj = (g2().takeovers || []).find(function (q) { return q.x === x && q.y === y; });
      min = Math.max(tk.offer + 1, Math.ceil(tk.offer * (1 + (R.raise || 0.1))));
      if (selfRaise) {
        UI.open('<h3>' + ic('flag') + ' 追加收购价</h3><p class="sub">你当前出价 ' + gold(tk.offer) + (tk.defended ? '（地主已守地）' : '') + '，剩 ' + left(tk.endsAt) + '。加价至少高 ' + pct(R.raise || 0.1) + '，只需补冻差额并补交 ' + pct(fr) + ' 服务费差额。加价后对方原守地将解冻，须按新价的 ' + pct(df) + ' 重新守地；离结束不到 ' + Math.round((R.extend || 3600000) / 3600000) + ' 小时会顺延。</p>'
          + '<div class="kv"><span>' + esc(p.ownerName) + ' 的' + esc(p.title || p.name || '地') + '</span><b>现价 ' + gold(tk.offer) + '</b></div>'
          + '<label class="fl">新总出价（至少 ' + gold(min) + '）</label><input class="fi" id="tkO" type="number" min="' + min + '" value="' + min + '" inputmode="numeric">'
          + '<div class="kv"><span>本次补冻</span><b id="tkF"></b></div><div class="kv"><span>补交服务费</span><b id="tkS"></b></div><div class="kv"><span>本次实扣</span><b id="tkT"></b></div><div class="kv"><span>地主新守地需冻</span><b id="tkD"></b></div>'
          + '<button class="pri" id="tkGo">' + ic('flag') + ' 追加出价</button>' + (tkObj ? '<button type="button" class="ghost" id="tkDet">查看各方资金博弈详情</button>' : '') + '<button class="ghost" data-close>取消</button>');
      } else {
        UI.open('<h3>' + ic('flag') + ' 竞价加价</h3><p class="sub">' + esc(tk.by) + ' 出价 ' + gold(tk.offer) + '，剩 ' + left(tk.endsAt) + '。加价至少高 ' + pct(R.raise || 0.1) + '，出价全额冻结，另交 ' + pct(fr) + ' 服务费；被别人再压过，出价和服务费都原数退回。离结束不到 ' + Math.round((R.extend || 3600000) / 3600000) + ' 小时会顺延。价变了地主要按新价重新守。</p>'
          + '<div class="kv"><span>' + esc(p.ownerName) + ' 的' + esc(p.title || p.name || '地') + '</span><b>估值 ' + gold(p.value || 0) + '</b></div>'
          + '<label class="fl">出价（至少 ' + gold(min) + '）</label><input class="fi" id="tkO" type="number" min="' + min + '" value="' + min + '" inputmode="numeric">'
          + '<div class="kv"><span>冻结</span><b id="tkF"></b></div><div class="kv"><span>服务费</span><b id="tkS"></b></div><div class="kv"><span>合计要有</span><b id="tkT"></b></div><div class="kv"><span>地主新守地需冻</span><b id="tkD"></b></div>'
          + '<button class="pri" id="tkGo">' + ic('flag') + ' 加价</button>' + (tkObj ? '<button type="button" class="ghost" id="tkDet">查看各方资金博弈详情</button>' : '') + '<button class="ghost" data-close>取消</button>');
      }
      var detBtn = $('tkDet');
      if (detBtn && tkObj) detBtn.addEventListener('click', function () { openTakeoverDetail(tkObj, function () { openTakeover(p); }); });
    } else UI.open('<h3>' + ic('flag') + ' 强制收购</h3><p class="sub">出价至少' + ((R.mult || 1) > 1 ? '估值的 ' + R.mult + ' 倍' : '等于估值') + '，全额冻结 ' + hrs + ' 小时；另交 ' + pct(fr) + ' 服务费（不退）。地主冻结出价的 ' + pct(df) + ' 就能守住：守住了你的出价原数退回，服务费里 ' + pct(R.feeToOwner || 0.03) + ' 补给地主。没守住，到期过户。</p>'
      + '<div class="kv"><span>' + esc(p.ownerName) + ' 的' + esc(p.title || p.name || '地') + '</span><b>估值 ' + gold(p.value || 0) + '</b></div>'
      + '<label class="fl">出价（至少 ' + gold(min) + '）</label><input class="fi" id="tkO" type="number" min="' + min + '" value="' + min + '" inputmode="numeric">'
      + '<div class="kv"><span>冻结</span><b id="tkF"></b></div><div class="kv"><span>服务费（不退）</span><b id="tkS"></b></div><div class="kv"><span>合计要有</span><b id="tkT"></b></div><div class="kv"><span>地主守地需冻</span><b id="tkD"></b></div>'
      + '<button class="pri" id="tkGo">' + ic('flag') + ' 发起收购</button><button class="ghost" data-close>取消</button>');
    function calc(n) {
      var f = Math.round(n * fr);
      if (selfRaise) {
        var addO = n - tk.offer, addF = Math.max(0, f - Math.round(tk.offer * fr));
        return { freeze: addO, fee: addF, total: addO + addF, def: Math.round(n * df) };
      }
      return { freeze: n, fee: f, total: n + f, def: Math.round(n * df) };
    }
    function upd() {
      var n = Math.max(min, num('tkO')), c = calc(n);
      $('tkF').textContent = gold(c.freeze); $('tkS').textContent = gold(c.fee); $('tkT').textContent = gold(c.total);
      if ($('tkD')) $('tkD').textContent = gold(c.def);
    }
    $('tkO').addEventListener('input', upd); upd();
    $('tkGo').addEventListener('click', function () {
      var n = Math.max(min, num('tkO')), c = calc(n);
      var msg = selfRaise
        ? '把出价追加到 ' + gold(n) + '？本次补冻 ' + gold(c.freeze) + '、补交服务费 ' + gold(c.fee) + '，地主新守地需冻结 ' + gold(c.def) + '。'
        : '冻结 ' + gold(c.freeze) + '、交服务费 ' + gold(c.fee) + (tk ? ' 加价？' : ' 发起收购？');
      if (!confirm(msg)) return;
      UI.close(); act('/api/g2/takeover', { x: x, y: y, offer: n });
    });
  }
  function openRespond(p) {
    var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y;
    var t = (g2().takeovers || []).find(function (q) { return q.x === x && q.y === y && q.mineOwner; });
    if (!t) return UI.toast('收购已经结束');
    var R = g2().takeoverRule || {}, cost = t.freeze || Math.round(t.offer * (R.defend || 0.2));
    var ch = (g2().chambers || []).find(function (c) { return c.mine; });
    var html = '<h3>' + ic('flag') + ' ' + esc(t.by) + ' 要收你的地</h3>'
      + '<div class="bz-stats"><div><em>出价</em><b>' + gold(t.offer) + '</b></div><div><em>剩</em><b>' + left(t.endsAt) + '</b></div><div><em>守地冻结</em><b>' + gold(cost) + '</b></div></div>';
    var comp = Math.round(t.offer * (R.feeToOwner || 0.03));
    if (t.defended) html += '<div class="bz-trade hot"><i></i><b>已经守住</b><span>' + esc(t.defendBy) + '冻结了 ' + gold(cost) + '，到期原数退回，另得补偿 ' + gold(comp) + '</span></div>';
    else html += '<p class="sub">' + (p.stockShared ? '到期未守住时，整铺过户，价款按持股分配。公示期间停牌。' : '不理会：到期自动过户，你拿全部出价。') + '守地：冻结出价的 ' + pct(cost / t.offer) + '，不花钱，到期原数退回，还能拿 ' + gold(comp) + ' 补偿。公示期间这块地不能盖、拆、改造。</p>'
      + '<button class="pri" id="rsDef">' + ic('lock') + ' 守住：冻结 ' + gold(cost) + '</button>'
      + (ch && ch.lead ? '<button class="ghost" id="rsCh">用商会公款冻结（公款 ' + gold(ch.fund) + '）</button>' : ch ? '<p class="sub">也可以请会长「' + esc(ch.leader) + '」用公款帮你守</p>' : '');
    html += (p.stockShared ? '' : '<button class="ghost" id="rsAcc">现在就卖，到手 ' + gold(t.offer) + '</button>')
      + (window.TownEcon ? '<button class="ghost" id="rsAuto">' + ic('lock') + ' 设置自动守地，下次不用守着</button>' : '')
      + '<button type="button" class="ghost" id="rsDet">查看各方资金博弈详情</button>'
      + '<button class="ghost" data-close>再想想</button>';
    UI.open(html);
    var det = $('rsDet'); if (det) det.addEventListener('click', function () { openTakeoverDetail(t, function () { openRespond(p); }); });
    var au = $('rsAuto'); if (au) au.addEventListener('click', function () { TownEcon.autoDefend(); });
    var a = $('rsAcc'); if (a) a.addEventListener('click', function () { if (!confirm('把地卖给 ' + t.by + '，到手 ' + gold(t.offer) + '？')) return; UI.close(); act('/api/g2/takeover/' + t.id + '/accept', {}); });
    var d2 = $('rsDef'); if (d2) d2.addEventListener('click', function () { UI.close(); act('/api/g2/takeover/' + t.id + '/defend', {}); });
    var c = $('rsCh');
    if (c) c.addEventListener('click', function () { UI.close(); act('/api/g2/chamber', { op: 'defend', tid: t.id }, 'POST'); });
  }
  function tkPlotIcon(p) {
    return ic(p.kind === 'shop' ? ((window.TownBiz && TownBiz.USE_ICON[p.shop]) || 'home') : (p.crop || (p.terrain === 'lot' ? 'lot' : 'field')));
  }
  function tkPlotTitle(p) {
    return (p.title || UI.place(p) || '地块') + (p.n > 1 ? ' · ' + p.n + '格' : '') + (p.kind === 'shop' && p.name ? ' · ' + p.name : '');
  }
  function openTakeoverDetail(idOrTk, backFn) {
    var tid = typeof idOrTk === 'string' ? idOrTk : (idOrTk && idOrTk.id);
    var t = (g2().takeovers || []).find(function (q) { return q.id === tid; }) || (typeof idOrTk === 'object' ? idOrTk : null);
    if (!t) return UI.toast('收购已经结束');
    var p = UI.plotAt(t.x, t.y) || { x: t.x, y: t.y };
    var R = g2().takeoverRule || {};
    var fr = R.fee || 0.05, rate = t.rate || R.defend || 0.5;
    var fee = t.fee != null ? t.fee : Math.round(t.offer * fr);
    var atkTotal = t.offer + fee;
    var defNeed = t.freeze != null ? t.freeze : Math.round(t.offer * rate);
    var defAmt = t.defended ? (t.defendAmt || defNeed) : 0;
    var comp = t.comp != null ? t.comp : Math.round(t.offer * (R.feeToOwner || 0.03));
    var val = t.value || p.value || 0;
    var prem = val > 0 ? Math.round((t.offer / val - 1) * 100) : null;
    var barBase = Math.max(1, atkTotal + (t.defended ? defAmt : defNeed));
    var atkW = Math.max(14, Math.round(atkTotal / barBase * 100));
    var defW = Math.max(12, 100 - atkW);
    var title = p.title || p.name || UI.place(p) || '地块';
    var place = [UI.place(p), p.n > 1 ? p.n + ' 格' : '1 格', p.kind === 'shop' && p.name ? p.name : ''].filter(Boolean).join(' · ');
    var parties = Array.isArray(t.parties) && t.parties.length ? t.parties : [
      { role: 'lead', name: t.by, mine: !!t.mineBy, frozen: t.offer, fee: fee, total: atkTotal, maxOffer: t.offer, count: t.bids || 1 },
      { role: 'owner', name: t.owner, mine: !!t.mineOwner, defended: !!t.defended, defendBy: t.defendName || t.defendBy, frozen: defAmt, need: defNeed, comp: comp, count: t.defended ? 1 : 0 }
    ];
    var log = Array.isArray(t.log) ? t.log : [];
    var nextMin = t.nextMin || Math.max(t.offer + 1, Math.ceil(t.offer * (1 + (R.raise || 0.1))));
    var nextFee = Math.round(nextMin * fr);
    var nextFreeze = t.nextFreeze || Math.round(nextMin * rate);
    var backAct = backFn || function () { setTab('market', 'estate'); UI.pane('market'); };

    var html = '<div class="tkd-hero">'
      + '<div class="tkd-head">' + tkPlotIcon(p) + '<div class="tkd-hm"><b>' + esc(title) + '</b><span>' + esc(place) + ' · 原主 ' + esc(t.owner) + '</span></div>'
      + '<span class="tk-badge ' + (t.defended ? 'def' : 'atk') + '">' + (t.defended ? '守方稳住 · 到期流拍' : '攻方领跑 · 到期过户') + '</span></div>'
      + '<div class="tkd-kpis">'
      + '<div><em>当前最高价</em><b class="atk">' + gold(t.offer) + '</b><small>' + (prem == null ? '共 ' + (t.bids || 1) + ' 轮' : (prem >= 0 ? '较估值 +' + prem + '%' : '较估值 ' + prem + '%')) + '</small></div>'
      + '<div><em>资产估值</em><b>' + (val ? gold(val) : '—') + '</b><small>' + (t.initOffer && t.initOffer !== t.offer ? '起拍 ' + gold(t.initOffer) : '底价起拍') + '</small></div>'
      + '<div><em>剩余公示</em><b>' + left(t.endsAt) + '</b><small>第 ' + (t.bids || 1) + ' 轮竞价</small></div>'
      + '</div></div>';

    html += '<section class="tkd-sec"><div class="tkd-sec-h"><b>攻守资金对照</b><span>双方冻结资金实时博弈</span></div><div class="tkd-vs">'
      + '<div class="tkd-bar-lbl"><span class="atk">攻 · 在场 ' + gold(atkTotal) + '</span>'
      + '<span class="def' + (t.defended ? '' : ' open') + '">' + (t.defended ? '守 · 已冻 ' + gold(defAmt) : '守 · 未守（需冻 ' + gold(defNeed) + '）') + '</span></div>'
      + '<div class="tkd-bar"><i class="atk" style="width:' + atkW + '%"></i><i class="' + (t.defended ? 'def' : 'gap') + '" style="width:' + defW + '%"></i></div>'
      + '<div class="tkd-sides">'
      + '<div class="tkd-side atk"><div class="tkd-side-h"><b>' + esc(t.by) + (t.mineBy ? '（你）' : '') + '</b><i>攻方领跑</i></div>'
      + '<div class="tkd-kv"><span>冻结本金</span><b>' + gold(t.offer) + '</b></div>'
      + '<div class="tkd-kv"><span>服务费 ' + pct(fr) + '</span><b>' + gold(fee) + '</b></div>'
      + '<div class="tkd-kv hi"><span>在场合计</span><b>' + gold(atkTotal) + '</b></div>'
      + '<p class="tkd-side-tip">若被人压过，本金与服务费全额原路退回；若到期对方守住，退还本金（服务费不退）。</p></div>'
      + '<div class="tkd-side ' + (t.defended ? 'def' : 'open') + '"><div class="tkd-side-h"><b>' + esc(t.owner) + (t.mineOwner ? '（你）' : '') + '</b><i>' + (t.defended ? (t.defendChamber ? '商会守住' : '已守地') : '待守地') + '</i></div>'
      + '<div class="tkd-kv"><span>守地门槛 ' + pct(rate) + '</span><b>' + gold(defNeed) + '</b></div>'
      + '<div class="tkd-kv ' + (t.defended ? 'ok' : '') + '"><span>' + (t.defended ? '当前已冻' : '当前状态') + '</span><b>' + (t.defended ? gold(defAmt) : '未冻结') + '</b></div>'
      + '<div class="tkd-kv"><span>守成补偿 ' + pct(R.feeToOwner || 0.03) + '</span><b>' + gold(comp) + '</b></div>'
      + '<p class="tkd-side-tip">' + (t.defended ? '由 ' + esc(t.defendName || t.defendBy || t.owner) + ' 出资守地；一旦攻方加价，原守地解冻并须按新价重守。' : '须在结束前冻结 ' + gold(defNeed) + '（到期全退）；否则到期按 ' + gold(t.offer) + ' 过户。') + '</p></div>'
      + '</div></div></section>';

    html += '<section class="tkd-sec"><div class="tkd-sec-h"><b>各方资金筹码</b><span>共 ' + parties.length + ' 方参与</span></div><div class="tkd-parties">';
    var avCols = ['#b8432e', '#247451', '#a1741c', '#5b7290', '#7e5a83', '#4f7a65'];
    parties.forEach(function (pt, idx) {
      var col = pt.fg || avCols[idx % avCols.length];
      var cls = pt.role === 'lead' ? 'lead' : pt.role === 'owner' ? (pt.defended ? 'owner' : 'open') : 'out';
      var roleText = pt.role === 'lead' ? '当前领跑' : pt.role === 'owner' ? (pt.defended ? (pt.defendChamber ? '商会支援守地' : '守方已守住') : '守方未守地') : '曾竞价 · 已退回';
      var sub = pt.role === 'lead'
        ? '出价 ' + (pt.count || 1) + ' 次 · 冻结 ' + gold(pt.frozen) + ' + 服务费 ' + gold(pt.fee)
        : pt.role === 'owner'
          ? (pt.defended ? esc(pt.defendBy || pt.name) + ' 冻结守地 · 守成补偿 +' + gold(pt.comp) : '守地门槛 ' + gold(pt.need) + '（目前未出资）')
          : '出价 ' + (pt.count || 1) + ' 次 · 最高曾出 ' + gold(pt.maxOffer) + '（被压过已全退）';
      var rightTop = pt.role === 'lead' ? gold(pt.total) : pt.role === 'owner' ? (pt.defended ? gold(pt.frozen) : '—') : gold(0);
      var rightSub = pt.role === 'lead' ? '在场押注' : pt.role === 'owner' ? (pt.defended ? '已冻守地' : '待冻 ' + gold(pt.need)) : '原数退回';
      html += '<div class="tkd-party' + (pt.role === 'out' ? ' out' : '') + '">'
        + '<span class="tkd-av" style="background:' + esc(col) + '">' + esc(String(pt.name || '?').slice(0, 1)) + '</span>'
        + '<div class="tkd-pm"><b>' + esc(pt.name || '街坊') + '<i class="tkd-role ' + cls + '">' + roleText + '</i>' + (pt.mine ? '<i class="tkd-role me">我</i>' : '') + '</b><em>' + sub + '</em></div>'
        + '<div class="tkd-pa"><b>' + rightTop + '</b><span>' + rightSub + '</span></div></div>';
    });
    html += '</div></section>';

    var selfDeltaHtml = '';
    if (t.mineBy) {
      var addO = nextMin - t.offer, addF = Math.max(0, nextFee - fee);
      selfDeltaHtml = '<br>你若自己追价到 ' + gold(nextMin) + '：只需补冻 <b>' + gold(addO) + '</b> + 补费 <b>' + gold(addF) + '</b>（共 <b>' + gold(addO + addF) + '</b>），即可让地主重守。';
    }
    html += '<div class="tkd-next">下轮加价门槛（+' + pct(R.raise || 0.1) + '）：攻方至少出到 <b>' + gold(nextMin) + '</b>（含费 <b>' + gold(nextMin + nextFee) + '</b>）；若成交抬高，地主新守地需冻结 <b>' + gold(nextFreeze) + '</b>。' + selfDeltaHtml + '</div>';

    html += '<section class="tkd-sec"><div class="tkd-sec-h"><b>博弈时间线</b><span>最新轮次在前</span></div><div class="tkd-tl">';
    if (!log.length) {
      html += empty('暂无轮次明细', '发起收购时的资金快照会显示在这里');
    } else {
      log.forEach(function (ev) {
        var isDef = ev.kind === 'defend', isSelf = ev.kind === 'self';
        var tag = isDef ? (ev.cname ? '商会公款守地' : ev.auto ? '自动守地' : '地主守地')
          : isSelf ? '自己追价'
          : ev.kind === 'bid' ? '竞价压过' : '发起收购';
        var desc = '';
        if (isDef) {
          desc = (ev.cname ? '通过商会「' + esc(ev.cname) + '」' : '') + '冻结 <b>' + gold(ev.amount) + '</b> 守地（对应收购价 ' + gold(ev.offer) + '）';
        } else if (isSelf) {
          desc = '从 ' + gold(ev.prevOffer) + ' 追价到 <b>' + gold(ev.offer) + '</b>（补冻 +' + gold(ev.addOffer) + '，补费 +' + gold(ev.addFee) + '）';
        } else if (ev.kind === 'bid') {
          desc = (ev.prevBy ? '压过 ' + esc(ev.prevBy) + '（' + gold(ev.prevOffer) + '），' : '') + '出价抬到 <b>' + gold(ev.offer) + '</b>（冻结含费 ' + gold(ev.offer + ev.fee) + '）';
        } else {
          desc = '出价 <b>' + gold(ev.offer) + '</b> 发起收购（冻结本金 ' + gold(ev.offer) + ' + 服务费 ' + gold(ev.fee) + '）';
        }
        html += '<div class="tkd-ev ' + (isDef ? 'defend' : isSelf ? 'self' : '') + '">'
          + '<div class="tkd-ev-top"><span class="tkd-ev-who">' + esc(ev.name || '街坊') + '<i class="tkd-ev-tag">' + tag + '</i>' + (ev.mine ? '<i class="tkd-role me">我</i>' : '') + '</span>'
          + '<span class="tkd-ev-tm">' + hm(ev.at, true) + '</span></div>'
          + '<p class="tkd-ev-desc">' + desc + '</p>'
          + (ev.broke ? '<span class="tkd-ev-broke">击穿并解冻原守地 ' + gold(ev.broke) + '</span>' : '')
          + '</div>';
      });
    }
    html += '</div></section>';

    html += '<div class="tkd-acts">'
      + (!t.mineOwner ? '<button type="button" class="pri" id="tkdRaise">' + ic('flag') + (t.mineBy ? ' 追加收购价（至少 ' + gold(nextMin) + '）' : ' 竞价加价（至少 ' + gold(nextMin) + '）') + '</button>' : '')
      + (t.mineOwner ? '<button type="button" class="pri" id="tkdResp">' + ic('lock') + (t.defended ? ' 查看守地与应对' : ' 去守地（冻结 ' + gold(defNeed) + '）') + '</button>' : '')
      + (t.mineBy ? '<button type="button" class="ghost" id="tkdCancel">撤回收购（退回本金 ' + gold(t.offer) + '）</button>' : '')
      + '<button type="button" class="ghost" id="tkdLoc">定位到地图查看地块</button>'
      + '</div>';

    UI.page(html, { title: '竞价详情', hero: UI.hero(p), badge: title, chip: t.defended ? '守方稳住' : '攻方领跑', back: backAct, backTo: null });
    var rb = $('tkdRaise'); if (rb) rb.addEventListener('click', function () { openTakeover(p); });
    var rp = $('tkdResp'); if (rp) rp.addEventListener('click', function () { openRespond(p); });
    var cb = $('tkdCancel'); if (cb) cb.addEventListener('click', function () {
      if (!confirm('撤销收购？将退回出价 ' + gold(t.offer) + '（服务费 ' + gold(fee) + ' 不退）。')) return;
      act('/api/g2/takeover/' + t.id + '/cancel', {}, 'POST').then(function () { backAct(); });
    });
    var lb = $('tkdLoc'); if (lb) lb.addEventListener('click', function () { UI.close(); if (p.x != null) UI.focus(p); });
  }

  /* ================= 公告 + 指南 ================= */
  /* ================= 地标互动 ================= */
  var HALLS = { shanshan: 1, yuwang: 1, wanshou: 1, pinglang: 1, henan: 1 };
  function lm() { var d = UI.data(); return (d && d.lm) || {}; }
  function needLogin() { if (UI.state()) return false; UI.login('town', '登录后参与'); return true; }
  function openClinic() {
    var d = UI.data(), h = Math.round((d.stats || {}).hunger == null ? 100 : d.stats.hunger), R = (lm().rule || {}).clinic || {};
    var cost = Math.max(R.min || 10, (100 - h) * (R.per || 2));
    UI.open('<h3>' + ic('clinic') + ' 卫生院</h3><div class="bz-stats"><div><em>饱食</em><b>' + h + '</b></div><div><em>诊费</em><b>' + (h >= 100 ? '—' : gold(cost)) + '</b></div></div>'
      + (h >= 100 ? '<p class="sub">身体很好，不用看。</p>' : '<button class="pri" id="lmCl">看诊，饱食回满</button>') + '<button class="ghost" data-close>关闭</button>');
    var b = $('lmCl'); if (b) b.addEventListener('click', function () { UI.close(); act('/api/lm/clinic', {}, 'POST'); });
  }
  function openSchool() {
    UI.open('<h3>' + ic('school') + ' 第一小学</h3><p class="sub">加载中…</p><button class="ghost" data-close>关闭</button>');
    UI.cached('/api/lm/donors', function (r) {
      if (!UI.sheet()) return;
      var top = r.top || [];
      UI.open('<h3>' + ic('school') + ' 捐资助学</h3><div class="bz-stats"><div><em>我已捐</em><b>' + gold(r.mine || 0) + '</b></div><div><em>身上金币</em><b>' + gold(UI.data().gold || 0) + '</b></div></div>'
        + '<div class="t2-two"><input class="fi" id="lmDn" type="number" min="10" inputmode="numeric" placeholder="捐多少"><button class="pri" id="lmDg">捐</button></div>'
        + '<h4 class="pay-s">功德榜</h4>' + (top.length ? '<div class="t2-list">' + top.map(function (x, i) {
          return '<div class="t2-row"><span><b>' + (i + 1) + '. ' + esc(x.name) + (x.me ? '（我）' : '') + '</b></span><b>' + gold(x.total) + '</b></div>';
        }).join('') + '</div>' : empty('还没有人捐')) + '<button class="ghost" data-close>关闭</button>');
      $('lmDg').addEventListener('click', function () {
        var n = Math.floor(Number($('lmDn').value) || 0);
        if (n < 10) return UI.toast('至少捐 10');
        if (!confirm('捐 ' + n + ' 金币？')) return;
        act('/api/lm/donate', { amount: n }, 'POST').then(function () { openSchool(); });
      });
    }).catch(function (e) { UI.toast(e.message); });
  }
  /* ---------- 城隍庙：求签 ---------- */
  var SIGN_LIST = [['gold', '财运签', '铺子客流 +15%', '30%'], ['grow', '丰收签', '当天种下的庄稼快熟 20%', '25%'], ['safe', '平安签', '地里的菜没人摘得走', '20%'], ['food', '口福签', '饱食回满', '20%'], ['big', '上上签', '客流 +20%、快熟、平安、饱食全有', '5%']];
  function openTemple(justGot) {
    var L = lm(), R = (L.rule || {}).pray || {}, lk = L.luck;
    var card = lk ? '<div class="lm-sign' + (justGot ? ' pop' : '') + ' s-' + esc(lk.k) + '"><i>' + ic('lucky') + '</i><div><b>' + esc(lk.name) + '</b><span>' + esc(lk.text) + '</span><em>今天有效，北京时间零点换天</em></div></div>'
      : '<div class="lm-sign none"><i>' + ic('incense') + '</i><div><b>还没求签</b><span>上一炷香，抽一支今天的签</span><em>香火 ' + gold(R.cost || 20) + '，其中 ' + (R.toPool || 8) + ' 进庙会福签池</em></div></div>';
    var html = '<h3>' + ic('incense') + ' 城隍庙</h3>' + card
      + (L.pray ? '' : '<button class="pri pg-cta" id="tpGo">' + ic('incense') + ' 上香求签 · ' + gold(R.cost || 20) + '</button>')
      + '<h4 class="pay-s">签谱</h4><div class="t2-list">' + SIGN_LIST.map(function (x) {
        return '<div class="t2-row' + (lk && lk.k === x[0] ? ' on' : '') + '"><span><b>' + x[1] + '</b><em>' + x[2] + '</em></span><i class="lm-pct">' + x[3] + '</i></div>';
      }).join('') + '</div>'
      + '<button class="ghost bz-line" id="tpFu">' + ic('lucky') + ' 庙会福签 · 本周池子 ' + gold((L.fu || {}).pool || 0) + ' · 我有 ' + ((L.fu || {}).mine || 0) + ' 张券</button>';
    var tl = ((UI.data() || {}).cfg.landmarks || []).find(function (x) { return x.id === 'chenghuang'; });
    var shot = tl && window.Town3D && Town3D.snapshot ? Town3D.snapshot(tl.x, tl.y) : '';
    if (UI.page) UI.page(html, shot ? { title: '城隍庙', hero: shot, badge: lk ? '今日 ' + lk.name : '城隍庙' } : { title: '城隍庙' }); else UI.open(html);
    var g = $('tpGo');
    if (g) g.addEventListener('click', function () {
      g.disabled = true;
      act('/api/lm/pray', {}, 'POST').then(function () { openTemple(true); });
    });
    bind('tpFu', openFu);
  }
  /* ---------- 庙会福签：券只能靠玩得到 ---------- */
  function openFu() {
    UI.cached('/api/lm/fu', function (r) {
      var sp = r.split || [0.5, 0.15, 0.15], last = r.last;
      var html = '<h3>' + ic('lucky') + ' 庙会福签</h3>'
        + '<div class="lm-pool"><em>本周福签池</em><b>' + gold(r.pool) + '</b><span>每周一 0 点开签 · 还有 ' + left(r.next) + '</span></div>'
        + '<div class="bz-stats"><div><em>我的券</em><b>' + r.mine + ' / ' + r.cap + '</b></div><div><em>中签机会</em><b>' + (r.all ? Math.round(r.mine / r.all * 100) : 0) + '%</b></div><div><em>参与人数</em><b>' + r.players + '</b></div></div>'
        + '<h4 class="pay-s">奖</h4><div class="t2-list"><div class="t2-row"><span><b>头签 1 支</b><em>池子的 ' + Math.round(sp[0] * 100) + '%</em></span><b>' + gold(Math.floor(r.pool * sp[0])) + '</b></div>'
        + '<div class="t2-row"><span><b>二签 2 支</b><em>各 ' + Math.round(sp[1] * 100) + '%，剩下的滚到下周</em></span><b>' + gold(Math.floor(r.pool * sp[1])) + '</b></div></div>'
        + '<h4 class="pay-s">怎么拿券（不能用金币买）</h4><div class="t2-list">'
        + [['incense', '城隍庙求签', '每天 1 张'], ['flag', '界碑打卡', '每天 1 张'], ['bus', '车站打零工', '每趟 1 张'], ['cargo', '交满一张货运单', '2 张'], ['school', '捐资助学', '每 100 金币 1 张，每天最多 5 张']].map(function (x) {
          return '<div class="t2-row">' + ic(x[0]) + '<span><b>' + x[1] + '</b><em>' + x[2] + '</em></span></div>';
        }).join('') + '</div>'
        + (last ? '<h4 class="pay-s">上周</h4><p class="sub keep">' + last.players + ' 人参与，共开出 ' + gold(last.total) + '。' + (last.prizes.some(function (x) { return x.me; }) ? '<b class="in">你中了 ' + gold(last.prizes.find(function (x) { return x.me; }).amt) + '！</b>' : '') + '</p>' : '');
      if (UI.page) UI.page(html, { title: '庙会福签' }); else UI.open(html);
    }).catch(function (e) { UI.toast(e.message); });
  }
  /* ---------- 客车站：货运单 ---------- */
  function itemName(k) { var c = (UI.data() || {}).cfg || {}; return ((c.crops || {})[k] || (c.goods || {})[k] || (c.items || {})[k] || {}).name || k; }
  function buOf(k) { return window.TownEcon ? TownEcon.bu(k) : '个'; }
  function openFreight() {
    UI.cached('/api/lm/freight', function (r) {
      var html = '<h3>' + ic('cargo') + ' 车站货运单</h3><p class="sub keep">外地客商订货，按行情 1.6 倍收，谁先交谁拿。交满一单再得 2 张福签券。' + left(r.ends) + '后换一批。</p>'
        + '<div class="lm-orders">' + (r.orders || []).map(function (o) {
          var done = o.qty - o.left, pc = Math.round(done / o.qty * 100), can = Math.min(o.left, o.have);
          return '<div class="lm-order' + (o.left <= 0 ? ' full' : '') + '">' + ic(o.item, 'lg') + '<div class="lo-m"><b>' + esc(itemName(o.item)) + ' × ' + o.qty + ' ' + buOf(o.item) + '</b>'
            + '<span>每' + buOf(o.item) + ' ' + gold(o.unit) + ' · 共 ' + gold(o.unit * o.qty) + (o.mine ? ' · 我交了 ' + o.mine : '') + '</span>'
            + '<div class="tc-bar"><i style="width:' + Math.max(3, pc) + '%"></i></div><em>' + (o.left <= 0 ? '已交满' : '还差 ' + o.left + ' · 我仓库有 ' + o.have) + '</em></div>'
            + (o.left > 0 ? '<button class="t2-btn" data-fr="' + o.id + '"' + (can ? '' : ' disabled') + '>' + (can ? '交 ' + can : '没货') + '</button>' : '') + '</div>';
        }).join('') + '</div>';
      if (UI.page) UI.page(html, { title: '客车站' }); else UI.open(html);
      UI.sheet().querySelectorAll('[data-fr]').forEach(function (b) { b.addEventListener('click', function () {
        b.disabled = true;
        act('/api/lm/freight', { id: b.getAttribute('data-fr') }, 'POST').then(openFreight, openFreight);
      }); });
    }).catch(function (e) { UI.toast(e.message); });
  }
  /* ---------- 街坊告示 ---------- */
  var PCAT = { buy: '求购', sell: '出售', chat: '闲聊' }, PS = { cat: '', open: {} };
  // 主页只放：一行集市动态、分类、列表、底部「贴一条」。发帖在二级页。
  // 数据拿一次存在 PS.r：切分类只在本地筛、只重画列表，不再请求、不整页重画；点赞回复只换那一张卡片
  function postsFeed() {
    var D0 = UI.data() || {}, list0 = (PS.r && PS.r.list) || [];
    var sells = (D0.market || []).filter(function (m) { return !m.mine; });
    var feed = list0.filter(function (x) { return !PS.cat || x.cat === PS.cat; });
    if (!PS.cat || PS.cat === 'sell') sells.forEach(function (m) { feed.push({ sys: 'sell', at: m.at || 0, m: m, id: 'm' + m.id }); });
    return feed.sort(function (a, b) { return ((b.pin ? 1 : 0) - (a.pin ? 1 : 0)) || ((b.at || 0) - (a.at || 0)); });
  }
  function postCard(x) {
    var r = PS.r || {}, bu = function (k) { return window.TownEcon ? TownEcon.bu(k) : '份'; };
    if (x.sys === 'sell') {
      var m = x.m, ref = Math.round((((window.TownEcon && TownEcon.price) ? TownEcon.price(m.crop) : 0)) || 0);
      return '<div class="lm-post sys" data-pid="' + x.id + '"><div class="lp-h"><i class="lp-c c-sell">出售</i><b>' + esc(m.seller) + '</b><span>' + hm(m.at) + '</span></div>'
        + '<div class="lp-sys">' + ic(m.crop) + '<span><b>' + esc(m.name) + ' ' + m.qty + ' ' + bu(m.crop) + '</b><em>每' + bu(m.crop) + ' ' + m.price + (ref ? ' · 行情 ' + ref + (m.price < ref ? ' · <i>便宜</i>' : '') : '') + '</em></span><button class="lp-go" data-mb="' + esc(m.id) + '">买</button></div></div>';
    }
    var ref2 = x.ref ? (x.ref.item ? '<button class="lm-ref" data-ri="' + esc(x.ref.item) + '">' + ic(x.ref.item) + esc(itemName(x.ref.item)) + ' · 去集市</button>' : '<button class="lm-ref" data-rx="' + x.ref.x + ',' + x.ref.y + '">' + ic('pin') + '看地块</button>') : '';
    var open = PS.open[x.id];
    return '<div class="lm-post' + (x.pin ? ' pin' : '') + '" data-pid="' + x.id + '"><div class="lp-h"><i class="lp-c c-' + x.cat + '">' + (PCAT[x.cat] || '闲聊') + '</i>' + (x.pin ? '<i class="lp-pin">置顶</i>' : '') + '<b>' + esc(x.name) + '</b><span>' + hm(x.at) + '</span></div>'
      + '<p>' + esc(x.text) + '</p>' + ref2
      + '<div class="lp-a"><button data-lk="' + x.id + '" class="' + (x.liked ? 'on' : '') + '">♥ ' + (x.likes || '') + '</button><button data-op="' + x.id + '">回复' + (x.replies.length ? ' ' + x.replies.length : '') + '</button>'
      + (r.admin ? '<button data-pn="' + x.id + '">' + (x.pin ? '取消置顶' : '置顶') + '</button>' : '') + (x.mine || r.admin ? '<button data-dl="' + x.id + '">删</button>' : '') + '</div>'
      + (open ? '<div class="lp-r">' + x.replies.map(function (y) { return '<div><b>' + esc(y.name) + '</b>' + esc(y.text) + '<span>' + hm(y.at) + (y.mine || r.admin ? ' · <a data-dr="' + x.id + ':' + y.id + '">删</a>' : '') + '</span></div>'; }).join('')
        + '<div class="t2-two"><input class="fi" id="rp_' + x.id + '" maxlength="60" placeholder="回一句"><button class="t2-btn" data-rp="' + x.id + '">回</button></div></div>' : '')
      + '</div>';
  }
  // 只重画列表（切分类、点赞、回复都走这里）
  function drawPostList() {
    var box = $('lmList'); if (!box) return;
    var feed = postsFeed();
    box.innerHTML = feed.length ? feed.map(postCard).join('') : empty(PS.cat ? '这一类还没有' : '还没人贴', '点下面「贴一条」');
    bindPostList(box);
  }
  function bindPostList(box) {
    var refetch = function () { return UI.api('/api/lm/posts').then(function (r) { PS.r = r; drawPostList(); }); };
    var post = function (body) { return UI.api('/api/lm/posts', body, 'POST').then(function (x) { if (x.msg && body.op !== 'like') UI.toast(x.msg); return refetch(); }).catch(function (e) { UI.toast(e.message); }); };
    box.querySelectorAll('[data-lk]').forEach(function (b) { b.addEventListener('click', function () {
      // 先在本地点亮，再告诉服务器：手感跟手
      var x = ((PS.r || {}).list || []).find(function (y) { return y.id === b.getAttribute('data-lk'); });
      if (x) { x.liked = !x.liked; x.likes = (x.likes || 0) + (x.liked ? 1 : -1); b.classList.toggle('on', x.liked); b.textContent = '♥ ' + (x.likes || ''); }
      post({ op: 'like', id: b.getAttribute('data-lk') });
    }); });
    box.querySelectorAll('[data-op]').forEach(function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-op'); PS.open[id] = !PS.open[id]; drawPostList(); }); });
    box.querySelectorAll('[data-pn]').forEach(function (b) { b.addEventListener('click', function () { post({ op: 'pin', id: b.getAttribute('data-pn') }); }); });
    box.querySelectorAll('[data-dl]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('删掉这条？')) post({ op: 'del', id: b.getAttribute('data-dl') }); }); });
    box.querySelectorAll('[data-dr]').forEach(function (b) { b.addEventListener('click', function () { var v = b.getAttribute('data-dr').split(':'); post({ op: 'del', id: v[0], rid: v[1] }); }); });
    box.querySelectorAll('[data-rp]').forEach(function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-rp'), t = String(($('rp_' + id) || {}).value || '').trim(); if (!t) return UI.toast('写点什么'); post({ op: 'reply', id: id, text: t }); }); });
    box.querySelectorAll('[data-ri]').forEach(function (b) { b.addEventListener('click', function () { UI.close(); UI.pane('market'); }); });
    box.querySelectorAll('[data-rx]').forEach(function (b) { b.addEventListener('click', function () { var v = b.getAttribute('data-rx').split(','); UI.close(); var q = UI.plotAt(+v[0], +v[1]); if (q) UI.focus(q); }); });
    box.querySelectorAll('[data-mb]').forEach(function (b) { b.addEventListener('click', function () { if (UI.buyOrder) UI.buyOrder(b.getAttribute('data-mb')); }); });
  }
  function openPosts(cat) {
    if (cat !== undefined) PS.cat = cat;
    var draw = function () {
      var D0 = UI.data() || {}, nS = (D0.market || []).filter(function (m) { return !m.mine; }).length, fz = D0.fair || {};
      var html = '<button class="lm-mkt" data-tomkt="1">' + ic('market') + '<span>集市 ' + nS + ' 单在卖' + (fz.on ? ' · ' + esc(fz.name) + '进行中' : '') + '</span><i>›</i></button>'
        + '<div class="lm-tabs" id="lmTabs">' + [['', '全部']].concat(Object.keys(PCAT).map(function (k) { return [k, PCAT[k]]; })).map(function (t) {
          return '<button data-pc="' + t[0] + '" class="' + (PS.cat === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
        }).join('') + '</div>'
        + '<div class="lm-posts" id="lmList"></div>'
        + '<button class="pri pg-cta" id="psNew">' + ic('rename') + ' 贴一条</button>';
      UI.page(html, { title: '街坊告示' });
      var sh = UI.sheet();
      sh.querySelectorAll('[data-pc]').forEach(function (b) { b.addEventListener('click', function () {
        PS.cat = b.getAttribute('data-pc');
        sh.querySelectorAll('#lmTabs [data-pc]').forEach(function (x) { x.classList.toggle('on', x === b); });
        drawPostList();
      }); });
      sh.querySelectorAll('[data-tomkt]').forEach(function (b) { b.addEventListener('click', function () { UI.close(); cur.market = 'goods'; UI.pane('market', true); }); });
      bind('psNew', postCompose);
      drawPostList();
    };
    if (PS.r) draw();
    UI.api('/api/lm/posts').then(function (r) { PS.r = r; if ($('lmList')) drawPostList(); else draw(); }).catch(function (e) { if (!PS.r) UI.toast(e.message); });
  }
  // 二级：贴一条。出售、招人直接去集市挂真单；求购、闲聊写文字
  function postCompose() {
    var bag = (UI.data() || {}).bag || {}, items = Object.keys(bag).filter(function (k) { return bag[k] > 0; });
    var pc = PS.compose || (PS.cat || 'chat');
    var html = '<div class="lm-tabs ps-kind">' + Object.keys(PCAT).map(function (k) { return '<button data-pk="' + k + '" class="' + (pc === k ? 'on' : '') + '">' + PCAT[k] + '</button>'; }).join('') + '</div>'
      + (pc === 'sell' ? (items.length ? '<label class="fl">卖什么</label><select class="fi" id="psSell">' + items.map(function (k) { return '<option value="' + k + '">' + esc(itemName(k)) + '（有 ' + bag[k] + '）</option>'; }).join('') + '</select><p class="sub keep">挂到集市后，告示里会出现这张单，街坊点一下就能买。</p><button class="pri pg-cta" id="psList">' + ic('market') + ' 去挂单</button>' : '<div class="tl-empty">仓库是空的，没东西可卖</div>')
        : '<textarea class="fi" id="psT" maxlength="80" placeholder="' + (pc === 'buy' ? '想买什么、要多少、出什么价' : '说点什么') + '，80 字内"></textarea>'
          + (items.length ? '<select class="fi" id="psI"><option value="">不附货物</option>' + items.map(function (k) { return '<option value="' + k + '">附上：' + esc(itemName(k)) + '</option>'; }).join('') + '</select>' : '')
          + '<p class="sub keep">每天能贴 5 条。</p><button class="pri pg-cta" id="psGo">' + ic('chat') + ' 贴出去</button>');
    UI.page('<div class="lm-compose">' + html + '</div>', { title: '贴一条', back: function () { PS.compose = null; openPosts(); } });
    var sh = UI.sheet();
    sh.querySelectorAll('[data-pk]').forEach(function (b) { b.addEventListener('click', function () { PS.compose = b.getAttribute('data-pk'); postCompose(); }); });
    bind('psList', function () { var k = ($('psSell') || {}).value; if (k && UI.listForm) UI.listForm(k); });
    bind('psGo', function () {
      var t = String(($('psT') || {}).value || '').trim(); if (!t) return UI.toast('写点什么');
      var it = ($('psI') || {}).value;
      UI.api('/api/lm/posts', { cat: pc, text: t, ref: it ? { item: it } : null }, 'POST').then(function (x) {
        if (x.msg) UI.toast(x.msg);
        PS.compose = null; PS.cat = pc; PS.r = null; openPosts();
      }).catch(function (e) { UI.toast(e.message); });
    });
  }
  // 会馆留言墙（旧版，保留接口）
  function openBoard2(l) {
    var head = '<h3>' + ic('hall') + ' ' + esc(l.name) + ' · 留言墙</h3>';
    UI.open(head + '<p class="sub">加载中…</p><button class="ghost" data-close>关闭</button>');
    UI.api('/api/lm/board?id=' + encodeURIComponent(l.id)).then(function (r) {
      if (!UI.sheet()) return;
      var list = r.list || [];
      UI.open(head + (r.wrote ? '<p class="sub">今天已留言</p>' : '<div class="t2-two"><input class="fi" id="lmBt" maxlength="40" placeholder="写一句，40 字内"><button class="pri" id="lmBg">留言</button></div>')
        + (list.length ? '<div class="t2-list">' + list.map(function (n) {
          return '<div class="t2-row"><span><b>' + esc(n.text) + '</b><em>' + esc(n.name) + ' · ' + hm(n.at) + '</em></span>' + (n.mine || r.admin ? '<button class="t2-btn ghost" data-bd="' + n.id + '">删</button>' : '') + '</div>';
        }).join('') + '</div>' : empty('还没有留言')) + '<button class="ghost" data-close>关闭</button>');
      var g = $('lmBg');
      if (g) g.addEventListener('click', function () {
        var t = String($('lmBt').value || '').trim(); if (!t) return UI.toast('写点什么');
        UI.api('/api/lm/board', { id: l.id, text: t }, 'POST').then(function (x) { if (x.msg) UI.toast(x.msg); openBoard2(l); }).catch(function (e) { UI.toast(e.message); });
      });
      UI.sheet().querySelectorAll('[data-bd]').forEach(function (b) { b.addEventListener('click', function () {
        UI.api('/api/lm/board', { id: l.id, del: b.getAttribute('data-bd') }, 'POST').then(function () { openBoard2(l); }).catch(function (e) { UI.toast(e.message); });
      }); });
    }).catch(function (e) { UI.toast(e.message); });
  }
  // 公告和指南一页：公告在上，怎么玩精简成几行，规则按类收起来
  function guidePane(d, orig) {
    var pane = $('pane-guide');
    if (!pane) return;
    var previous = pane.querySelector('.jzg-notices');
    var opened = previous && new Set(Array.from(previous.querySelectorAll('details[open]'), function (entry) { return entry.dataset.notice; }));
    pane.className = 'town-pane t2-pane';
    var nav = [['notice', '公告'], ['life', '街坊'], ['guide', '玩法']];
    var tab = nav.some(function (item) { return item[0] === cur.guide; }) ? cur.guide : 'notice';
    pane.innerHTML = '<header class="jzg-panel-head">' + ic('scroll') + '<h3>镇上公告</h3>'
      + (isAdmin() && tab === 'notice' ? '<button type="button" class="t2-btn jzg-head-action" id="ntNew">发布</button>' : '')
      + closePanelButton + '</header>' + tabs('t2gTabs', nav, tab) + '<div id="t2gBody"></div>';
    bindTabs(pane, 't2gTabs', function (t) { setTab('guide', t); });
    var body = $('t2gBody'), G = d.g2 || {};
    var list = (G.notices || []).slice().sort(function (a, b) { return (b.pinned - a.pinned) || (b.at - a.at); });
    var html = '';
    if (tab === 'notice') {
      try { localStorage.setItem('jzg-notice-seen', String(Date.now())); } catch (e) {}
      html = list.length ? '<div class="jzg-notices">' + list.map(function (n, i) {
        var expanded = opened ? opened.has(String(n.id)) : i === 0;
        var date = new Date(n.at);
        var published = Number.isFinite(date.getTime()) ? '<time datetime="' + date.toISOString() + '">' + hm(date.getTime(), true) + '</time>' : '';
        return '<details class="jzg-notice' + (n.pinned ? ' is-pinned' : '') + '" data-notice="' + esc(n.id) + '"' + (expanded ? ' open' : '') + '><summary>'
          + '<span class="jzg-notice-icon">' + ic(n.pinned ? 'flag' : 'scroll') + '</span>'
          + '<span class="jzg-notice-meta"><b>' + esc(n.title) + '</b><small>' + (n.pinned ? '<i>置顶</i>' : '')
          + published + '</small></span>'
          + '<i class="jzg-notice-chevron" aria-hidden="true"></i></summary>'
          + (n.body || isAdmin() ? '<div class="jzg-notice-content">' + (n.body ? '<p>' + esc(n.body) + '</p>' : '')
          + (isAdmin() ? '<div class="jzg-notice-actions">'
          + '<button type="button" class="t2-btn ghost" data-pin="' + esc(n.id) + '">' + (n.pinned ? '取消置顶' : '置顶') + '</button>'
          + '<button type="button" class="t2-btn ghost" data-del="' + esc(n.id) + '">删除</button></div>' : '') + '</div>' : '') + '</details>';
      }).join('') + '</div>' : '<div class="jzg-notice-empty">' + ic('scroll') + '<p>暂无公告</p></div>';
    } else if (tab === 'life') {
      var data = lm();
      html = UI.state() ? '<div class="t2-rows">' + [
        ['posts', 'chat', '街坊告示', data.unread ? data.unread + ' 条新回复' : ''],
        ['fu', 'lucky', '庙会福签', ''],
        ['fr', 'cargo', '货运单', '']
      ].map(function (item) {
        return '<button type="button" class="t2-line" data-lq="' + item[0] + '">' + ic(item[1])
          + '<span class="t2-row-m"><b>' + item[2] + '</b>' + (item[3] ? '<em>' + item[3] + '</em>' : '') + '</span><i class="t2-chev-r"></i></button>';
      }).join('') + '</div>' : empty('登录后查看街坊活动');
    } else {
      var tmp = document.createElement('div'); orig(d, tmp);
      var legend = tmp.querySelector('.legend');
      html = guideHTML(true) + (legend ? fold('g-legend', 'view', '地图图例', '', legend.outerHTML, false) : '');
    }
    body.innerHTML = html;
    body.querySelectorAll('[data-lq]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-lq'); if (k === 'posts') openPosts(''); else if (k === 'fu') openFu(); else openFreight(); }); });
    bindFolds(body);
    var nb = $('ntNew');
    if (nb) nb.addEventListener('click', function () {
      UI.open('<h3>发公告</h3><label class="fl">标题</label><input class="fi" id="ntT" maxlength="20"><label class="fl">内容</label><textarea class="fi" id="ntB" maxlength="300" rows="4"></textarea>'
        + '<label class="chk"><input type="checkbox" id="ntP"> 置顶</label><button class="pri" id="ntGo">发布</button><button class="ghost" data-close>取消</button>');
      $('ntGo').addEventListener('click', function () { var t = val('ntT'); if (!t) return UI.toast('写个标题'); var post = { title: t, body: val('ntB'), pinned: $('ntP').checked }; UI.close(); act('/api/g2/notice', post).then(function () { UI.pane('guide'); }); });
    });
    body.querySelectorAll('[data-pin]').forEach(function (a) { a.addEventListener('click', function () { act('/api/g2/notice/' + a.getAttribute('data-pin') + '/pin', {}, 'POST'); }); });
    body.querySelectorAll('[data-del]').forEach(function (a) { a.addEventListener('click', function () { if (confirm('删掉这条公告？')) act('/api/g2/notice/' + a.getAttribute('data-del'), null, 'DELETE'); }); });
  }
  function guideHTML(open) {
    var row = function (r) { return '<div class="t2-row">' + ic(r[0]) + '<span><b>' + r[1] + '</b><em>' + r[2] + '</em></span></div>'; };
    var start = [
      ['lot', '买地', '点立木牌的空地或古街上贴红纸的老铺。古街贵，村里便宜。'],
      ['plant', '种菜', '点自己的地选作物，熟了点一下收进仓库。萝卜 5 分钟，西瓜 8 小时。'],
      ['sell', '卖钱', '仓库里点货：出口、挂集市，或上架到自己的铺子。'],
      ['home', '盖房', '铺面卖货赚钱，民房住伙计，作坊和养殖把农产品变得更值钱。'],
      ['bowl', '吃饭', '每天自动吃仓库里的粮，不上线也照样吃。断粮 3 天会饿死，等于重开：家产清零、名下的地全部收归镇里，拿 1 万开局资金从头来。']
    ];
    var rules = [
      ['chart', '行情', '缺货涨、滞销跌，每天最多 12%。出口全镇统一报价，量大价低。'],
      ['grocery', '铺子', '货架有货才卖得出；地段好、定价低客人多；同行互相抢客。每天有开支。'],
      ['coin', '税', '农产品 3%，铺子收账 6%，集市、卖地 5%；自己吃不收。'],
      ['user', '伙计', '按天付工钱，要有住宅住。农工照种植计划种收，店伙计照经营计划补货、开工。'],
      ['workshop', '加工养殖', '作坊榨汁、做酱、腌腊；鸡舍、猪圈、鱼塘喂饲料出蛋肉鱼。'],
      ['flag', '地产', '可挂牌卖地。出估值可强制收购（住宅除外），可竞价也可自己追加出价；地主须按最新出价的 50% 守地。'],
      ['hall', '商会钱庄', '3 家铺子能建商会，会员客流加成。钱庄存款有日息。'],
      ['hall', '地标', '城隍庙祈福、卫生院看诊、小学捐资、车站打零工、会馆留言、界碑打卡，点地标进去。'],
      ['steal', '其他', '熟透一小时没收的菜会被摘走一成，立稻草人可防。码头白天打鱼、晚上有夜市。']
    ];
    return fold('g-start', 'guide', '怎么玩', '5 步上手', '<div class="t2-list">' + start.map(row).join('') + '</div>', !!open)
      + fold('g-rules', 'scroll', '规则速查', '', '<div class="t2-list">' + rules.map(row).join('') + '</div>', false);
  }

  function govPane(d) {
    var pane = $('pane-gov');
    if (!pane) return;
    var list = [['money', '财政', 'coin'], ['bank', '钱庄', 'collect'], ['chamber', '商会', 'hall']];
    if (isAdmin()) { list.push(['grant', '拨款', 'transfer']); list.push(['law', '执法', 'lock']); }
    var tab = list.some(function (t) { return t[0] === cur.gov; }) ? cur.gov : 'money';
    if (!UI.state()) tab = 'money';
    pane.className = 'town-pane t2-pane';
    pane.innerHTML = '<header class="jzg-panel-head">' + ic('hall') + '<h3>镇务</h3>' + closePanelButton + '</header>' + tabs('t2vTabs', UI.state() ? list.map(function (item) { return item.slice(0, 2); }) : [list[0].slice(0, 2)], tab) + '<div id="t2vBody"></div>';
    bindTabs(pane, 't2vTabs', function (t) { setTab('gov', t); });
    var body = $('t2vBody'), G = d.g2 || {};
    ({ money: govMoney, bank: govBank, chamber: govChamber, law: govLaw, grant: govGrant })[tab](body, G, d);
    bindFolds(body);
  }
  function govMoney(body, G) {
    var T = G.tax || {};
    var L = G.ledger || [], TD = G.ledgerToday;
    var inSum = 0, outSum = 0;
    // 今日统计用接口给的汇总（全量），列表只发了最近 40 笔
    if (TD) { inSum = TD.in || 0; outSum = TD.out || 0; }
    else L.forEach(function (l) { if (l.amount >= 0) inSum += l.amount; else outSum -= l.amount; });
    var today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    var stale = G.ledgerDate && G.ledgerDate !== today;
    if (stale) L = [];
    var ledLabel = stale ? '待刷新' : '收 ' + gold(inSum) + ' · 支 ' + gold(outSum);
    var ledgerNote = !stale && G.ledgerPartial ? '<p class="t2-note">仅含已留存流水</p>' : '';
    var html = '<div class="jzg-money-totals">' + [
      ['金库余额', G.treasury || 0], ['今日收入', inSum], ['今日支出', outSum]
    ].map(function (item) { return '<div><span>' + item[0] + '</span><b>' + gold(item[1]) + '</b></div>'; }).join('') + '</div>'
      + fold('v-tax', 'coin', '税率', '自己吃、自己用不收', '<div class="t2-chips"><i>铺子收账 ' + pct(T.shop) + '</i><i>农产品卖出 ' + pct(T.farm != null ? T.farm : 0.03) + '</i><i>集市 ' + pct(T.market) + '</i><i>卖地 ' + pct(T.estate) + '</i><i>加工品出口 ' + pct(T.goods) + '</i></div>', true)
      + fold('v-ledger', 'scroll', '今日收支', ledLabel, ledgerNote + (L.length ? '<div class="gv-led">' + L.map(function (l, i) {
        return '<div class="gv-li' + (i >= 12 ? ' more' : '') + '"><span><b>' + esc(l.text) + '</b><em>' + hm(l.at, true) + '</em></span><i class="' + (l.amount >= 0 ? 'in' : 'out') + '">' + (l.amount >= 0 ? '+' : '') + gold(l.amount) + '</i></div>';
      }).join('') + '</div>' + (L.length > 12 ? '<button class="t2-link" id="gvMore">再看 ' + (L.length - 12) + ' 笔</button>' : '') : empty(stale ? '跨日后请刷新' : '还没有收支')), false);
    body.innerHTML = html;
    bind('gvMore', function () { body.querySelectorAll('.gv-li.more').forEach(function (x) { x.classList.remove('more'); }); var b = $('gvMore'); if (b) b.remove(); });
  }
  function pct(x) { return Math.round((x || 0) * 100) + '%'; }
  function govBank(body, G, d) {
    var M = G.me || {};
    var rate = (G.bankRate || 0.001), day = Math.floor((M.bank || 0) * rate);
    body.innerHTML = hero('collect', '我的存款', '日息 ' + (rate * 100).toFixed(1) + '%' + (day ? '，明天约 +' + day : '') + ' · 利息从金库出', '<b class="t2-num">' + gold(M.bank || 0) + '</b>')
      + '<label class="fl">金额（身上 ' + gold(d.gold || 0) + '）</label><div class="t2-two"><input class="fi" id="bkA" type="number" min="1" inputmode="numeric">'
      + '<button class="ghost" id="bkAll">全存</button><button class="ghost" id="bkAllOut">全取</button></div>'
      + '<div class="t2-two"><button class="pri" id="bkIn">存入</button><button class="ghost" id="bkOut">取出</button></div>'
      + fold('b-rule', 'guide', '规矩', '', '<div class="t2-list"><div class="t2-row"><span>利息由金库支付，金库空则停付</span></div><div class="t2-row"><span>罚款不足时扣存款</span></div><div class="t2-row"><span>饿死后存款和家产清零</span></div></div>', false);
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
      html += fold('c-mem', 'user', '会员', mine.size + ' 人', mine.lead ? '<div class="t2-list">' + mine.members.map(function (n, i) {
        var id = ids[i], isLead = n === mine.leader;
        return '<div class="t2-row"><span>' + esc(n) + (isLead ? '<em>会长</em>' : '') + '</span>'
          + (!isLead && id ? '<button class="t2-btn ghost" data-cpay="' + id + '">发公款</button><button class="t2-btn ghost" data-ckick="' + id + '">请出</button>' : '') + '</div>';
      }).join('') + '</div>' : '<div class="t2-chips">' + mine.members.map(function (n) { return '<i>' + esc(n) + (n === mine.leader ? ' · 会长' : '') + '</i>'; }).join('') + '</div>', true);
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
    var DT = A.detained || [];
    var html = hero('lock', '执法', '处罚会公示 · 罚款身上不够扣存款', '');
    html += fold('l-det', 'lock', '拘留中', DT.length ? DT.length + ' 人' : '', DT.length ? (DT.length > 1 ? '<div class="gr-tools"><button class="t2-btn ghost" id="lwRelAll">全部释放</button></div>' : '') + '<div class="t2-list">' + DT.map(function (u) {
      return '<div class="t2-row"><span>' + esc(u.name) + '<em>' + esc(u.reason) + ' · 剩 ' + left(u.until) + '</em></span><button class="t2-btn" data-rel="' + u.id + '">释放</button></div>';
    }).join('') + '</div>' : empty('没人被拘留'), true);
    // 处罚：像拨款一样多选，每人同样的罚款和/或拘留；一条公告合并公示
    var meId = me();
    var cand = us.slice();   // 管理员自己也能被罚、被拘留
    Object.keys(LW.sel).forEach(function (id) { if (!cand.some(function (u) { return u.id === id; })) delete LW.sel[id]; });
    var nSel = Object.keys(LW.sel).length;
    var pun = '<div class="gr-sec"><h4><i>1</i>选人<span>已选 ' + nSel + ' / ' + cand.length + '</span></h4>'
      + '<div class="gr-tools"><button class="t2-btn ghost" id="lwAll">全选</button><button class="t2-btn ghost" id="lwClr"' + (nSel ? '' : ' disabled') + '>全部清除</button></div>'
      + (cand.length ? '<div class="gr-list">' + cand.map(function (u) {
        var on = !!LW.sel[u.id], jail = DT.some(function (x) { return x.id === u.id; });
        return '<button class="gr-u' + (on ? ' on' : '') + '" data-lu="' + u.id + '" aria-pressed="' + on + '">'
          + '<span class="gr-av" style="background:' + esc(u.fg || '#b9ab95') + '">' + esc(String(u.name || '?').slice(0, 1)) + '</span>'
          + '<span class="gr-m"><b>' + esc(u.name) + (u.id === meId ? '（自己）' : '') + '</b><em>金币 ' + gold(u.gold || 0) + ' · 存款 ' + gold(u.bank || 0) + (jail ? ' · 拘留中' : '') + '</em></span><span class="gr-ck"></span></button>';
      }).join('') + '</div>' : empty('没有可以处罚的人')) + '</div>'
      + '<div class="gr-sec"><h4><i>2</i>怎么罚<span>两样可以都填</span></h4><div class="t2-two"><label class="lw-f"><em>每人罚款（金币）</em><input class="fi" id="lwN" type="number" min="0" inputmode="numeric" placeholder="不罚就空着" value="' + (LW.amt || '') + '"></label><label class="lw-f"><em>拘留（小时，1–72）</em><input class="fi" id="lwH" type="number" min="0" max="72" inputmode="numeric" placeholder="不拘留就空着" value="' + (LW.hrs || '') + '"></label></div></div>'
      + '<div class="gr-sec"><h4><i>3</i>理由<span>会公示</span></h4><input class="fi" id="lwR" maxlength="40" placeholder="比如：恶意砸价" value="' + esc(LW.why) + '"></div>'
      + '<button class="pri" id="lwGo">' + ic('lock') + ' 处罚</button>';
    html += fold('l-act', 'rename', '处罚', nSel ? '已选 ' + nSel + ' 人' : '', pun, true);
    body.innerHTML = html;
    body.querySelectorAll('[data-rel]').forEach(function (b) { b.addEventListener('click', function () { act('/api/g2/release', { to: b.getAttribute('data-rel') }, 'POST'); }); });
    var redraw = function () { var st = UI.sheet() ? UI.sheet().scrollTop : 0; govLaw(body, G); if (UI.sheet()) UI.sheet().scrollTop = st; };
    var keepIn = function () { LW.amt = num('lwN'); LW.hrs = num('lwH'); LW.why = val('lwR'); };
    body.querySelectorAll('[data-lu]').forEach(function (b) { b.addEventListener('click', function () { keepIn(); var id = b.getAttribute('data-lu'); if (LW.sel[id]) delete LW.sel[id]; else LW.sel[id] = 1; redraw(); }); });
    bind('lwAll', function () { keepIn(); cand.forEach(function (u) { LW.sel[u.id] = 1; }); redraw(); });
    bind('lwClr', function () { keepIn(); LW.sel = {}; redraw(); });
    bind('lwRelAll', function () { if (confirm('释放全部 ' + DT.length + ' 人？')) act('/api/g2/releaseAll', {}, 'POST'); });
    bind('lwGo', function () {
      keepIn();
      var ids = Object.keys(LW.sel), names = cand.filter(function (u) { return LW.sel[u.id]; }).map(function (u) { return u.name; });
      if (!ids.length) return UI.toast('先选人');
      if (!LW.amt && !LW.hrs) return UI.toast('填罚款金额或拘留小时数');
      if (LW.hrs > 72) return UI.toast('拘留最多 72 小时');
      if (!LW.why) return UI.toast('写理由');
      var what = [LW.amt ? '每人罚款 ' + LW.amt : '', LW.hrs ? '拘留 ' + LW.hrs + ' 小时' : ''].filter(Boolean).join('、');
      if (!confirm('处罚 ' + ids.length + ' 人：' + what + '\n' + names.slice(0, 20).join('、') + (names.length > 20 ? ' 等' : '') + '\n理由：' + LW.why + '\n\n会公示，罚款进金库，不能撤回。')) return;
      act('/api/g2/punish', { tos: ids, amount: LW.amt, hours: LW.hrs, reason: LW.why }, 'POST').then(function (r) { if (r && r.ok !== false) { LW.sel = {}; LW.amt = 0; LW.hrs = 0; LW.why = ''; } });
    });
  }
  var LW = { sel: {}, amt: 0, hrs: 0, why: '' };

  /* ================= 镇务 · 批量拨款（管理员） ================= */
  // 选人、定每人多少、写用途，一次拨给一批人；每笔单独入账、公告公示。选的人跨刷新保留
  var GR = { sel: {}, amt: 100, why: '', busy: false, confirm: false };
  function govGrant(body, G) {
    var us = ((G.admin || {}).users || []).slice().sort(function (a, b) { return (a.gold + a.bank) - (b.gold + b.bank); });
    Object.keys(GR.sel).forEach(function (id) { if (!us.some(function (u) { return u.id === id; })) delete GR.sel[id]; });
    var tre = G.treasury || 0;
    GR.confirm = false;
    function syncInputs() {
      var nIn = $('grN'), wIn = $('grW');
      if (nIn) GR.amt = Math.max(0, Math.floor(Number(nIn.value) || 0));
      if (wIn) GR.why = String(wIn.value || '').trim();
    }
    function validate() {
      var ids = Object.keys(GR.sel), n = ids.length, amt = GR.amt || 0, total = n * amt;
      if (tre <= 0) return { ok: false, msg: '金库余额不足，暂不能拨款', warn: true, ids: ids, n: n, amt: amt, total: total };
      if (!n) return { ok: false, msg: '先选人', warn: false, ids: ids, n: n, amt: amt, total: total };
      if (!amt) return { ok: false, msg: '填每人多少', warn: false, ids: ids, n: n, amt: amt, total: total };
      if (amt > 1000000) return { ok: false, msg: '一次一人最多 ' + gold(1000000), warn: true, ids: ids, n: n, amt: amt, total: total };
      if (total > tre) return { ok: false, msg: '金库不够，还差 ' + gold(total - tre) + '：少选几个人或者少拨点', warn: true, ids: ids, n: n, amt: amt, total: total };
      if (!GR.why.trim()) return { ok: false, msg: '写一下用途', warn: false, ids: ids, n: n, amt: amt, total: total };
      return { ok: true, msg: '每笔单独记进收支，公告里公示', warn: false, ids: ids, n: n, amt: amt, total: total };
    }
    function refreshUI() {
      var st = validate(), n = st.n, amt = st.amt, total = st.total, after = tre - total;
      var over = n > 0 && total > tre;
      if (!st.ok) GR.confirm = false;
      var cnt = $('grSelCnt'); if (cnt) cnt.textContent = '已选 ' + n + ' / ' + us.length;
      var clr = $('grClr'); if (clr) clr.disabled = !n || GR.busy;
      var all = $('grAll'); if (all) all.disabled = !us.length || GR.busy;
      body.querySelectorAll('[data-gu]').forEach(function (b) {
        var on = !!GR.sel[b.getAttribute('data-gu')];
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
        var plus = b.querySelector('.gr-plus');
        if (plus) { plus.textContent = on && amt ? '+' + gold(amt) : ''; plus.hidden = !(on && amt); }
      });
      var sum = $('grSum'); if (sum) sum.classList.toggle('over', over || (tre <= 0 && n > 0));
      var sn = $('grSumN'); if (sn) sn.textContent = String(n);
      var sa = $('grSumAmt'); if (sa) sa.textContent = gold(amt);
      var stEl = $('grSumTot'); if (stEl) stEl.textContent = gold(total);
      var sf = $('grSumAfter'); if (sf) sf.textContent = gold(after);
      var hint = $('grHint');
      if (hint) {
        hint.className = 'sub' + (st.warn ? ' warn' : '');
        hint.textContent = st.msg;
      }
      var btn = $('grGo'), txt = $('grGoTxt'), cf = $('grConfirm'), cfText = $('grCfText'), cfYes = $('grCfYes'), cfNo = $('grCfNo');
      if (btn) {
        btn.hidden = GR.confirm;
        btn.disabled = GR.busy;
        btn.classList.toggle('soft', !st.ok && !GR.busy);
      }
      if (txt) txt.textContent = GR.busy ? ' 拨款中…' : (n ? ' 拨给 ' + n + ' 人，共 ' + gold(total) : ' 拨款');
      if (cf) {
        cf.hidden = !GR.confirm;
        if (GR.confirm && cfText) {
          var names = us.filter(function (u) { return GR.sel[u.id]; }).map(function (u) { return u.name; });
          cfText.textContent = '每人 ' + gold(amt) + ' × ' + n + ' 人 = ' + gold(total)
            + ' · 给：' + names.slice(0, 12).join('、') + (names.length > 12 ? ' 等' : '')
            + ' · 用途：' + GR.why + '（拨了不能撤回）';
        }
      }
      if (cfYes) { cfYes.disabled = GR.busy; cfYes.textContent = GR.busy ? '拨款中…' : '确认拨款 ' + gold(total); }
      if (cfNo) cfNo.disabled = GR.busy;
    }
    function draw() {
      var html = hero('transfer', '拨款', '每笔单独记账，公告公示', '<b class="t2-num">' + gold(tre) + '</b>');
      html += '<div class="gr-sec"><h4><i>1</i>选人<span id="grSelCnt"></span></h4>'
        + '<div class="gr-tools"><button type="button" class="t2-btn ghost" id="grAll">全选</button><button type="button" class="t2-btn ghost" id="grClr">全部清除</button></div>'
        + (us.length ? '<div class="gr-list">' + us.map(function (u) {
          return '<button type="button" class="gr-u" data-gu="' + u.id + '" aria-pressed="false">'
            + '<span class="gr-av" style="background:' + esc(u.fg || '#b9ab95') + '">' + esc(String(u.name || '?').slice(0, 1)) + '</span>'
            + '<span class="gr-m"><b>' + esc(u.name) + '</b><em>金币 ' + gold(u.gold) + ' · 存款 ' + gold(u.bank) + '</em></span>'
            + '<span class="gr-plus" hidden></span><span class="gr-ck"></span></button>';
        }).join('') + '</div>' : empty('还没有居民')) + '</div>';
      html += '<div class="gr-sec"><h4><i>2</i>每人多少</h4><input class="fi" id="grN" type="number" min="1" inputmode="numeric" value="' + (GR.amt || '') + '" placeholder="金额"></div>';
      html += '<div class="gr-sec"><h4><i>3</i>用途<span>会公示</span></h4><input class="fi" id="grW" maxlength="40" placeholder="比如：活动奖励" value="' + esc(GR.why) + '"></div>';
      html += '<div id="grSumBox">'
        + '<div class="gr-sum" id="grSum"><div><em>人数</em><b id="grSumN">0</b></div><div><em>每人</em><b id="grSumAmt">0</b></div><div><em>合计</em><b id="grSumTot">0</b></div><div><em>拨完金库剩</em><b id="grSumAfter">0</b></div></div>'
        + '<p class="sub" id="grHint"></p>'
        + '<button type="button" class="pri" id="grGo">' + ic('transfer') + '<span id="grGoTxt"> 拨款</span></button>'
        + '<div class="gr-cf" id="grConfirm" hidden><p id="grCfText"></p><div class="t2-two"><button type="button" class="ghost" id="grCfNo">取消</button><button type="button" class="pri" id="grCfYes">确认拨款</button></div></div>'
        + '</div>';
      body.innerHTML = html;
      bindAll();
      refreshUI();
    }
    function bindAll() {
      body.querySelectorAll('[data-gu]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (GR.busy) return;
          var id = b.getAttribute('data-gu');
          if (GR.sel[id]) delete GR.sel[id]; else GR.sel[id] = 1;
          GR.confirm = false;
          syncInputs();
          refreshUI();
        });
      });
      var nIn = $('grN'), wIn = $('grW');
      var onInput = function () { GR.confirm = false; syncInputs(); refreshUI(); };
      if (nIn) ['input', 'change', 'blur'].forEach(function (ev) { nIn.addEventListener(ev, onInput); });
      if (wIn) ['input', 'change', 'compositionend', 'blur'].forEach(function (ev) { wIn.addEventListener(ev, onInput); });
      bind('grAll', function () { if (GR.busy) return; us.forEach(function (u) { GR.sel[u.id] = 1; }); GR.confirm = false; syncInputs(); refreshUI(); });
      bind('grClr', function () { if (GR.busy) return; GR.sel = {}; GR.confirm = false; syncInputs(); refreshUI(); });
      bind('grGo', askConfirm);
      bind('grCfNo', function () { if (GR.busy) return; GR.confirm = false; refreshUI(); });
      bind('grCfYes', submitGrant);
    }
    function askConfirm() {
      if (GR.busy) return;
      syncInputs();
      var st = validate();
      if (!st.ok) { refreshUI(); UI.toast(st.msg); return; }
      GR.confirm = true;
      refreshUI();
    }
    function submitGrant() {
      if (GR.busy) return;
      syncInputs();
      var st = validate();
      if (!st.ok) { GR.confirm = false; refreshUI(); UI.toast(st.msg); return; }
      GR.busy = true;
      refreshUI();
      UI.api('/api/g2/grant', { tos: st.ids, amount: st.amt, reason: GR.why }, 'POST', { townOnly: true }).then(function (r) {
        GR.busy = false;
        GR.confirm = false;
        GR.sel = {};
        if (r.town) UI.render(r.town);
        else refreshUI();
        UI.toast(r.msg || '已拨款');
      }).catch(function (e) {
        GR.busy = false;
        GR.confirm = false;
        refreshUI();
        UI.toast(e.message);
      });
    }
    draw();
  }

  /* ================= 集市：货物、地产 ================= */
  function marketPane(d, orig) {
    var pane = $('pane-market');
    if (!pane) return;
    var tabsList = [['goods', '出售'], ['wanted', '求购'], ['shelf', '货架'], ['estate', '地产']];
    var tab = tabsList.some(function (t) { return t[0] === cur.market; }) ? cur.market : 'goods';
    var f = d.fair || {}, event = f.on || f.soon ? f : f.next;
    pane.className = 'town-pane t2-pane';
    pane.innerHTML = '<header class="jzg-panel-head">' + ic('market') + '<h3>集市</h3>'
      + (event ? '<button type="button" class="jzg-event-link" data-fair>' + ic('flag') + '<span>' + esc(event.name) + '</span><small>' + (f.on ? '开市中' : '预告') + '</small></button>' : '')
      + closePanelButton + '</header>' + tabs('t2mTabs', tabsList, tab) + '<div id="t2mBody"></div>';
    bindTabs(pane, 't2mTabs', function (t) { setTab('market', t); });
    var fair = pane.querySelector('[data-fair]');
    if (fair) fair.onclick = function () { if (window.TownGames) TownGames.fair(); };
    var body = $('t2mBody');
    if (tab === 'goods') {
      orig(d, body);
      body.insertAdjacentHTML('afterbegin', '<div class="jzg-section-head"><b>出售挂单</b><button type="button" class="t2-btn" id="mktPostSell">发布出售</button></div>');
      $('mktPostSell').onclick = function () { chooseMarketItem(d, false); };
    } else if (tab === 'wanted') wantedPane(d, body);
    else if (tab === 'shelf' && window.TownEcon) { body.innerHTML = TownEcon.shelfMarketHTML(); TownEcon.bindShelfMarket(body); }
    else if (tab === 'estate') mktEstate(body, d.g2 || {});
    bindFolds(body);
  }

  function chooseMarketItem(d, wanted) {
    var items = Object.entries((d.cfg || {}).items || {}).filter(function (entry) {
      var it = entry[1];
      return !it.contraband && !it.monopoly && (wanted || (d.bag || {})[entry[0]] > 0);
    });
    UI.page('<div class="jzg-pick-grid">' + (items.length ? items.map(function (entry) {
      return '<button type="button" data-mkt-item="' + esc(entry[0]) + '">' + ic(entry[0]) + '<span>' + esc(itemName(entry[0])) + '</span></button>';
    }).join('') : empty('仓库里没有可出售的商品')) + '</div>', { title: '选择商品', back: function () { UI.pane('market'); }, backTo: null });
    UI.sheet().querySelectorAll('[data-mkt-item]').forEach(function (b) {
      b.onclick = function () { if (wanted) wantedForm(d, b.dataset.mktItem); else UI.listForm(b.dataset.mktItem, function () { UI.pane('market'); }); };
    });
  }

  function wantedForm(d, crop, order) {
    var have = (d.bag || {})[crop] || 0, qtyMax = order ? Math.min(order.qty, have) : 9999;
    var ref = window.TownEcon && TownEcon.price(crop);
    var p = order ? order.price : Math.max(1, Math.min(99999, Math.round(ref || 10)));
    var title = order ? '交货' : '发布求购', name = itemName(crop);
    UI.page('<form id="wantForm"><div class="jzg-section-head"><b>' + esc(name) + '</b>' + ic(crop) + '</div>'
      + '<label class="fl" for="wantQty">数量</label><input class="fi" id="wantQty" type="number" inputmode="numeric" min="1" max="' + qtyMax + '" value="1" required>'
      + '<label class="fl" for="wantPrice">单价（金币）</label><input class="fi" id="wantPrice" type="number" inputmode="numeric" min="1" max="99999" value="' + p + '"' + (order ? ' readonly' : ' required') + '>'
      + '<p class="t2-note" id="wantTotal" aria-live="polite"></p><button class="pri pg-cta" type="submit">' + title + '</button></form>',
    { title: title, back: function () { UI.pane('market'); }, backTo: null });
    var token = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    var form = $('wantForm'), qty = $('wantQty'), price = $('wantPrice'), submit = form.querySelector('button[type=submit]');
    function quote() {
      var total = Number(qty.value) * Number(price.value);
      $('wantTotal').textContent = order ? '货款 ' + gold(total) + ' 金币（成交扣税）' : '预留 ' + gold(total) + ' 金币 · 剩余款项可撤回';
    }
    form.addEventListener('input', quote);
    quote();
    form.onsubmit = function (event) {
      event.preventDefault();
      if (submit.disabled || !form.reportValidity()) return;
      submit.disabled = true;
      UI.api('/api/town/wanted' + (order ? '/' + encodeURIComponent(order.id) + '/fill' : ''), { crop: crop, qty: Number(qty.value), price: Number(price.value), token: token, remaining: order && order.qty }, 'POST')
        .then(function (out) {
          if (out.town) UI.render(out.town);
          UI.toast(out.msg);
          if (form === $('wantForm')) UI.pane('market');
        }).catch(function (e) { UI.toast(e.message); submit.disabled = false; });
    };
  }

  function wantedPane(d, body) {
    var rows = (d.wanted || []).slice().sort(function (a, b) { return Number(b.mine) - Number(a.mine) || b.at - a.at; });
    body.innerHTML = '<div class="jzg-section-head"><b>求购单</b><button type="button" class="t2-btn" id="mktPostWant">发布求购</button></div>'
      + (rows.length ? '<div class="mkt-list">' + rows.map(function (o, i) {
        var canFill = (d.bag || {})[o.crop] > 0;
        return '<div class="mkt-card">' + ic(o.crop) + '<div class="mkt-main"><b>' + esc(o.name) + ' × ' + o.qty + '</b><span>'
          + (o.mine ? '我的求购' : esc(o.buyer)) + '</span></div><div class="mkt-price"><b>' + gold(o.price) + '</b><em>金币 / 单位</em></div>'
          + '<button type="button" class="t2-btn' + (o.mine ? ' ghost' : '') + '" data-wanted="' + i + '"' + (!o.mine && !canFill ? ' disabled' : '') + '>'
          + (o.mine ? '撤单' : canFill ? '交货' : '无货') + '</button></div>';
      }).join('') + '</div>' : empty('暂无求购'));
    $('mktPostWant').onclick = function () { chooseMarketItem(d, true); };
    body.querySelectorAll('[data-wanted]').forEach(function (button) {
      button.onclick = function () {
        var o = rows[Number(button.dataset.wanted)];
        if (!o.mine) return wantedForm(d, o.crop, o);
        button.disabled = true;
        UI.api('/api/town/wanted/' + encodeURIComponent(o.id), null, 'DELETE').then(function (out) {
          if (out.town) UI.render(out.town);
          UI.toast(out.msg);
        }).catch(function (e) { UI.toast(e.message); button.disabled = false; });
      };
    });
  }
  function mktEstate(body, G) {
    var E = G.estate || [], T = G.takeovers || [];
    var plotIc = function (p) { return ic(p.kind === 'shop' ? ((window.TownBiz && TownBiz.USE_ICON[p.shop]) || 'home') : (p.crop || (p.terrain === 'lot' ? 'lot' : 'field'))); };
    var plotName = function (p) { return esc(p.title || UI.place(p) || '地块') + (p.n > 1 ? ' · ' + p.n + '格' : '') + (p.kind === 'shop' ? ' · ' + esc(p.name || '') : ''); };
    var locBtn = function (x, y) { return '<button class="t2-btn ghost" data-eg="1" data-x="' + x + '" data-y="' + y + '">定位</button>'; };
    var html = '<div class="mkt-bar"><b>地产与收购</b><span>成交税率 5%</span></div>';
    html += fold('e-list', 'buy', '挂牌地产', E.length ? E.length + ' 处' : '', (E.length ? '<div class="t2-list">' + E.map(function (e) {
      var p = UI.plotAt(e.x, e.y) || {};
      return '<div class="t2-row tight">' + plotIc(p) + '<span>' + plotName(p) + '<em>' + esc(e.seller) + (p.value ? ' · 估 ' + gold(p.value) : '') + '</em></span>'
        + '<b>' + gold(e.price) + '</b><div class="es-acts">' + locBtn(e.x, e.y)
        + (e.mine ? '<button class="t2-btn ghost" data-eo="' + e.id + '">撤牌</button>' : '<button class="t2-btn" data-e="' + e.id + '">买</button>') + '</div></div>';
    }).join('') + '</div>' : empty('暂无挂牌', '可在地块「更多」中挂牌')), true);
    html += fold('e-tk', 'flag', '竞价收购', T.length ? T.length + ' 起' : '', (T.length ? '<div class="tk-list">' + T.map(function (t) {
      var p = UI.plotAt(t.x, t.y) || { x: t.x, y: t.y };
      var fee = t.fee != null ? t.fee : Math.round(t.offer * ((g2().takeoverRule || {}).fee || 0.05));
      var atkTot = t.offer + fee, defNeed = t.freeze || Math.round(t.offer * (t.rate || 0.5)), defAmt = t.defended ? (t.defendAmt || defNeed) : 0;
      var barTot = Math.max(1, atkTot + (t.defended ? defAmt : defNeed));
      var atkPct = Math.max(15, Math.round(atkTot / barTot * 100)), defPct = Math.max(12, 100 - atkPct);
      var outers = Array.isArray(t.parties) ? t.parties.filter(function (x) { return x.role === 'out'; }).length : 0;
      var roundTxt = '第 ' + (t.bids || 1) + ' 轮' + (outers ? ' · ' + (outers + 2) + ' 方博弈' : '');
      return '<div class="tk-card">'
        + '<div class="tk-body" data-td="' + esc(t.id) + '">'
        + '<div class="tk-top">' + tkPlotIcon(p) + '<div class="tk-title"><b>' + esc(tkPlotTitle(p)) + '</b><em>原主 ' + esc(t.owner) + ' · ' + roundTxt + '</em></div>'
        + '<span class="tk-badge ' + (t.defended ? 'def' : 'atk') + '">' + (t.defended ? '守方稳住' : '攻方领跑') + '</span></div>'
        + '<div class="tk-vs-mini"><span class="atk">攻 · ' + esc(t.by) + ' ' + gold(t.offer) + '</span>'
        + '<span class="def' + (t.defended ? '' : ' open') + '">' + (t.defended ? '守 · ' + esc(t.defendBy || t.owner) + ' 冻 ' + gold(defAmt) : '未守 · 需冻 ' + gold(defNeed)) + '</span></div>'
        + '<div class="tk-mini-bar"><i class="atk" style="width:' + atkPct + '%"></i><i class="' + (t.defended ? 'def' : 'gap') + '" style="width:' + defPct + '%"></i></div>'
        + '</div>'
        + '<div class="tk-acts"><span class="tk-left">剩 ' + left(t.endsAt) + '</span>'
        + '<button type="button" class="t2-btn ghost" data-td="' + esc(t.id) + '">详情</button>'
        + locBtn(t.x, t.y)
        + (!t.mineOwner ? '<button type="button" class="t2-btn" data-tr="1" data-x="' + t.x + '" data-y="' + t.y + '">加价</button>' : '')
        + (t.mineBy ? '<button type="button" class="t2-btn ghost" data-tc="' + t.id + '">撤</button>' : '')
        + (t.mineOwner ? '<button type="button" class="t2-btn" data-tx="' + t.x + '" data-ty="' + t.y + '">应对</button>' : '')
        + '</div></div>';
    }).join('') + '</div>' : empty('暂无收购')), true);
    body.innerHTML = html;
    body.querySelectorAll('[data-eg]').forEach(function (b) { b.addEventListener('click', function () { var p = UI.plotAt(Number(b.getAttribute('data-x')), Number(b.getAttribute('data-y'))); UI.close(); if (p) UI.focus(p); }); });
    body.querySelectorAll('[data-eo]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('撤牌？')) act('/api/g2/estate/' + b.getAttribute('data-eo'), null, 'DELETE'); }); });
    body.querySelectorAll('[data-e]').forEach(function (b) {
      b.addEventListener('click', function () {
        var e = E.find(function (q) { return q.id === b.getAttribute('data-e'); });
        if (e && confirm('花 ' + gold(e.price) + ' 买下？')) act('/api/g2/estate/' + e.id + '/buy', {}, 'POST');
      });
    });
    body.querySelectorAll('[data-td]').forEach(function (el) { el.addEventListener('click', function () { openTakeoverDetail(el.getAttribute('data-td'), function () { setTab('market', 'estate'); UI.pane('market'); }); }); });
    body.querySelectorAll('[data-tc]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('撤销收购？扣 5% 手续费。')) act('/api/g2/takeover/' + b.getAttribute('data-tc') + '/cancel', {}, 'POST'); }); });
    body.querySelectorAll('[data-tr]').forEach(function (b) { b.addEventListener('click', function () { var p = UI.plotAt(Number(b.getAttribute('data-x')), Number(b.getAttribute('data-y'))); UI.close(); if (p) openTakeover(p); }); });
    body.querySelectorAll('[data-tx]').forEach(function (b) { b.addEventListener('click', function () { var p = UI.plotAt(Number(b.getAttribute('data-tx')), Number(b.getAttribute('data-ty'))); UI.close(); if (p) openRespond(p); }); });
  }
  /* ================= 我的：三层（入口 → 列表 → 一样东西），同一个面板里换页 ================= */
  var MP = { page: '', item: '', farm: '', bag: 'all', scroll: {}, overviewTarget: '' };
  var MPAGE = { farm: ['field', '田地'], shops: ['grocery', '铺子'], sprice: ['coin', '定价'], wrec: ['workshop', '开工'], pens: ['coop', '养殖'], work: ['workshop', '作坊'], homes: ['home', '住宅'],
    overview: ['user', '家底详情'], land: ['field', '我的地'], buildings: ['home', '我的房'], bag: ['barn', '粮仓'], staff: ['user', '伙计'], book: ['scroll', '账本'], money: ['collect', '钱庄 · 转账'] };
  var MHELP = {
    farm: '自己种：立即下种。<br>交给农工：选作物和轮数，每人管 8 块。<br>9 格以上的大田多收 25%。',
    shops: '有货才有客人；地段好、同行少、定价低，客人多。空架也付开支。<br>设了经营计划，店伙计会自动补货。',
    bag: '每天自动吃粮，先吃便宜的。生鲜每天损耗 1%。',
    item: '上铺子：零卖最赚，要等客人。<br>挂集市：自己定价卖给街坊。<br>出口：立即到手，量大价低。',
    staff: '农工：按种植计划种收，出口余货。<br>店伙计：按经营计划补货、开工。<br>其他收菜、施肥、喂养、收账需手动。工钱按天扣。',
    book: '只记金币进出。删明细不影响合计。',
    money: '存款日息 0.1%，由镇政府金库支付。'
  };
  var BAG_GROUPS = [['veg', '菜', ['radish', 'tomato', 'corn', 'berry', 'melon', 'chrys']], ['meat', '蛋肉鱼', ['egg', 'pork', 'fish']],
    ['goods', '加工品', ['pickle', 'ketchup', 'jam', 'juice', 'lafish', 'lapork']]];
  function bagGroup(k) { var g = BAG_GROUPS.find(function (x) { return x[2].indexOf(k) > -1; }); return g ? g[0] : 'other'; }
  function minePlots(d) {
    var uid = me();
    return uid ? (d.plots || []).filter(function (p) { return p.owner === uid && p.anchor !== false; }) : [];
  }
  function workshopFree(p) { return Math.max(0, (p.n || 1) - (p.work || []).length); }
  function shelfStatus(p) {
    if (p.shop === 'inn') return '民宿 · 房费独立结算';
    if (p.shelfN > 0) return '货架 ' + p.shelfN + '/' + (p.shelfCap || 0);
    return p.hasStock ? '还有开封余货' : '空货架';
  }
  function industryStatus(plots, now) {
    var s = { farmReady: [], farmIdle: [], penReady: [], penIdle: [], workReady: [], workIdle: [], shopReady: [], shopIdle: [], workFree: 0, workDone: 0, pending: 0 };
    plots.forEach(function (p) {
      if (p.sealedUntil > now || p.residential) return;
      if (p.kind !== 'shop') {
        if (!p.crop) s.farmIdle.push(p);
        else if (p.ready) s.farmReady.push(p);
      } else if (p.shop === 'workshop') {
        var free = workshopFree(p), done = (p.work || []).filter(function (j) { return j.readyAt <= now; }).length;
        if (free) { s.workIdle.push(p); s.workFree += free; }
        if (done) { s.workReady.push(p); s.workDone += done; }
      } else if (p.ranch) {
        if (!p.ranch.readyAt) s.penIdle.push(p);
        else if (p.ranch.readyAt <= now) s.penReady.push(p);
      } else {
        if (p.pending >= 1) { s.shopReady.push(p); s.pending += Math.floor(p.pending); }
        if (p.shop !== 'inn' && p.shelfCap > 0 && !p.hasStock && !(p.shelfN > 0)) s.shopIdle.push(p);
      }
    });
    return s;
  }
  function mineGo(page, item, back) {
    var sh = UI.sheet();
    if (page !== MP.page) {
      if (sh) MP.scroll[MP.page] = sh.scrollTop;
      MP.helpOpen = false;
    }
    MP.page = page || ''; if (item != null) MP.item = item;
    UI.rerender('mine');
    if (sh) sh.scrollTop = back ? MP.scroll[MP.page] || 0 : 0;
  }
  function postFarmOrder(plots, crop, rounds) {
    return act('/api/biz/order', { plots: plots, crop: crop, rounds: rounds, light: true }, 'POST').then(function (r) {
      if (r && r.orders) r.orders.forEach(function (o) {
        var p = UI.plotAt(o.x, o.y);
        if (p && p.owner === me()) {
          p.order = o.order;
          p.orderRounds = o.orderRounds;
          p.orderGrowing = false;
        }
      });
      return r;
    });
  }
  function navHead(title, back, help) {
    if (!back && MP.overviewTarget === MP.page) back = 'overview';
    var bt = back ? MPAGE[back][1] : '仓库';
    return '<div class="t2-nav"><button class="t2-back" data-go="' + (back || '') + '" data-mine-back>‹ ' + bt + '</button><b>' + title + '</b>'
      + (help ? '<button class="t2-q" data-help aria-label="说明" aria-expanded="' + !!MP.helpOpen + '">?</button></div><div class="t2-help"' + (MP.helpOpen ? '' : ' hidden') + '>' + help + '</div>' : '<i></i></div>');
  }
  function minePane(d) {
    var pane = $('pane-mine');
    if (!pane) return;
    if (!pane.getAttribute('data-nav')) { MP.page = ''; MP.overviewTarget = ''; MP.scroll = {}; MP.helpOpen = false; pane.setAttribute('data-nav', '1'); }
    pane.className = 'town-pane t2-pane';
    var G = d.g2 || {}, M = G.me || {}, BZ = d.biz || {}, BM = BZ.me || {};
    var mine = minePlots(d), nowT = Date.now(), status = industryStatus(mine, nowT);
    var farm = mine.filter(function (p) { return p.kind !== 'shop'; }), shops = mine.filter(function (p) { return p.kind === 'shop'; });
    var ready = farm.filter(function (p) { return p.crop && p.ready; });
    var grow = farm.filter(function (p) { return p.crop && !p.ready; }).sort(function (a, b) { return (a.left || 0) - (b.left || 0); });
    var idle = farm.filter(function (p) { return !p.crop; });
    var homes = shops.filter(function (p) { return p.residential; });
    var all = shops.filter(function (p) { return !p.residential; });
    var res = all.filter(function (p) { return p.shop === 'workshop'; });   // 货栈有货架、收账，跟铺子一起管
    var pens = all.filter(function (p) { return !!p.ranch; });
    var biz = all.filter(function (p) { return res.indexOf(p) < 0 && pens.indexOf(p) < 0; });
    var idleShops = status.shopIdle;
    var cells = function (l) { return l.reduce(function (a, p) { return a + (p.n || 1); }, 0); };
    // 货架上的货也算进粮仓里显示（没卖完可以下架拿去别的途径卖）
    var shelfAt = {};
    all.forEach(function (p) { Object.keys(p.shelf || {}).forEach(function (k) { if (p.shelf[k] > 0) (shelfAt[k] = shelfAt[k] || []).push(p); }); });
    var shelfN = function (k) { return (shelfAt[k] || []).reduce(function (a, p) { return a + Math.floor(p.shelf[k]); }, 0); };
    // 自己挂在集市上的单子也算进来（没卖掉可以撤回仓库）
    var mktAt = {};
    (d.market || []).forEach(function (m) { if (m.mine && m.qty > 0) (mktAt[m.crop] = mktAt[m.crop] || []).push(m); });
    var mktN = function (k) { return (mktAt[k] || []).reduce(function (a, m) { return a + m.qty; }, 0); };
    // 还没到仓库的：作坊在做、养殖在长、进口在路上、打鱼船、合同（只显示，到点自动进仓库或货架）
    var wayAt = {}, wayAdd = function (k, o) { (wayAt[k] = wayAt[k] || []).push(o); };
    res.forEach(function (p) { (p.work || []).forEach(function (j) { wayAdd(j.recipe, { p: p, n: j.out || j.qty, t: j.readyAt, txt: '作坊' + (j.readyAt <= Date.now() ? '做好了' : '在做') }); }); });
    pens.forEach(function (p) { var r = p.ranch; if (r.readyAt) wayAdd(r.out, { p: p, n: r.n, t: r.readyAt, txt: '养殖' + (r.readyAt <= Date.now() ? '能收了' : '在长') }); });
    all.forEach(function (p) { (p.imports || []).forEach(function (im) { wayAdd(im.k, { p: p, n: im.n, t: im.at, txt: '进口在路上，到了直接上货架' }); }); });
    if (M.trip) wayAdd('fish', { n: 0, t: M.trip.back, txt: '打鱼船在外' });
    var wayN = function (k) { return (wayAt[k] || []).reduce(function (a, o) { return a + (o.n > 0 ? o.n : 0); }, 0); };
    var bagKeys = Object.keys(d.bag || {}).filter(function (k) { return d.bag[k] > 0; });
    Object.keys(shelfAt).concat(Object.keys(mktAt), Object.keys(wayAt)).forEach(function (k) { if (bagKeys.indexOf(k) < 0 && k !== 'fert') bagKeys.push(k); });
    var staff = BM.staff || [], offers = BZ.offers || [];
    // 批量能管多少：农工每人 8 块、店伙计每格店面一个；单块操作不用伙计
    var rule = BZ.staffRule || {}, farmCap = staff.filter(function (x) { return x.role === 'farm'; }).length * ((rule.farm || {}).cap || 8), shopCap = staff.filter(function (x) { return x.role === 'shop'; }).length * ((rule.shop || {}).cap || 1);
    var cardList = function (l, none) { return l.length ? '<div class="plot-list">' + l.map(UI.plotCard).join('') + '</div>' : empty(none || '没有'); };
    var bk = M.book || {}, sum = function (o) { return Object.keys(o || {}).reduce(function (a, k) { return a + o[k]; }, 0); }, net = sum(bk.in) - sum(bk.out);
    var page = MP.page, html = '';
    var quickPlots = [], pigFeed = MP.pigFeed;
    function selectedRows(list) {
      var sel = MP.sel, rows = list.filter(function (p) { return sel[p.x + ',' + p.y]; });
      if (rows.length !== Object.keys(sel).length) {
        MP.sel = {};
        rows.forEach(function (p) { MP.sel[p.x + ',' + p.y] = 1; });
      }
      return rows;
    }
    function batchCost(C, p) { return C.weighted ? (p.n || 1) : 1; }
    function batchPlots(C, list) {
      if (list.length <= 1) return list;
      var room = C.cap, limit = C.weighted ? 100 : 200, picked = [];
      list.forEach(function (p) {
        var need = batchCost(C, p);
        if (need > room || picked.length >= limit) return;
        room -= need;
        picked.push(p);
      });
      return picked;
    }
    function quickCollect(icon, label, n, unit, attr) {
      return '<button type="button" class="pri t2-wide" ' + attr + (MP.collecting ? ' disabled' : '') + '>'
        + ic(icon) + (MP.collecting ? '收取中…' : '一键' + label + ' · ' + n + ' ' + unit) + '</button>';
    }
    // 养殖、作坊、铺子：和田地一样——上面分栏，勾选，底部操作条；只选一个不用伙计，多选按伙计数封顶
    var sealedWork = res.filter(function (p) { return p.sealedUntil > nowT; });
    var IND = {
      pens: { title: '养殖', cap: farmCap, unit: '座', role: '农工', collect: ['ready', 'rcollect', 'harvest', '收获'], help: '鸡舍喂玉米；鱼塘用萝卜和鱼苗；猪圈可选饲料。缺料跳过，不自动购买。<br>单座不用伙计，批量每个农工管 8 座。',
        tabs: [['ready', '待收', status.penReady, 1], ['grow', '在长', pens.filter(function (p) { return p.ranch.readyAt > nowT; }), 0], ['idle', '空着', status.penIdle, 1]],
        row: function (p) {
          var r = p.ranch, feed = r.feedItem || 'corn';
          var ration = p.shop === 'pigpen' ? '可选蔬果，优先用余料' : r.feed + ' 筐' + itemName(feed);
          if (r.fry) ration += ' · 鱼苗 ' + gold(r.fry) + ' 金币';
          return [p.shop || 'coop', p.title || p.name, (!r.readyAt ? '待喂 · ' + ration : r.readyAt <= nowT ? '出栏了 · ' + r.n + ' ' + itemName(r.out) : UI.span(r.readyAt - nowT) + '后出栏 · ' + r.n + ' ' + itemName(r.out)) + ' · ' + esc(UI.place(p))];
        },
        bar: function (t, n) { return t === 'ready' ? '<button class="pri" data-iact="rcollect"' + (n ? '' : ' disabled') + '>' + ic('harvest') + '收' + (n ? ' ' + n + ' 座' : '') + '</button>' : '<button class="pri" data-iact="rfeed"' + (n ? '' : ' disabled') + '>' + ic('corn') + '喂' + (n ? ' ' + n + ' 座' : '') + '</button>'; },
        note: '选好养殖场即可喂，也可以指定猪优先吃什么' },
      work: { title: '作坊', cap: shopCap, unit: '座', role: '店伙计', weighted: true, collect: ['done', 'wcollect', 'harvest', '收货'], help: '一位一批。单座不用伙计，批量需店伙计。<br>进作坊在「工具」里设生产计划。',
        tabs: [['done', '待收', status.workReady, 1], ['idle', '有空位', status.workIdle, 1], ['busy', '在做', res.filter(function (p) { return !(p.sealedUntil > nowT) && (p.work || []).some(function (j) { return j.readyAt > nowT; }); }), 0]]
          .concat(sealedWork.length ? [['sealed', '查封', sealedWork, 0]] : []),
        row: function (p) { var w = p.work || [], dn = w.filter(function (j) { return j.readyAt <= nowT; }), nx = w.filter(function (j) { return j.readyAt > nowT; }).sort(function (a, b) { return a.readyAt - b.readyAt; })[0];
          return ['workshop', p.title || p.name, p.sealedUntil > nowT ? '查封中 · 剩 ' + left(p.sealedUntil) : (p.n || 1) + ' 个位子' + (dn.length ? ' · <i>' + dn.length + ' 单待收</i>' : '') + (nx ? ' · ' + itemName(nx.recipe) + ' ' + UI.span(nx.readyAt - nowT) + '后好' : '') + (workshopFree(p) ? ' · 空 ' + workshopFree(p) + ' 个' : '')]; },
        bar: function (t, n) { return t === 'done' ? '<button class="pri" data-iact="wcollect"' + (n ? '' : ' disabled') + '>' + ic('harvest') + '收货' + (n ? ' · ' + n + ' 座' : '') + '</button>' : '<button class="pri" data-iact="wstart"' + (n ? '' : ' disabled') + '>' + ic('workshop') + '开工' + (n ? ' · ' + n + ' 座' : '') + '</button>'; } },
      shops: { title: '铺子', cap: shopCap, unit: '家', role: '店伙计', weighted: true, collect: ['pend', 'scollect', 'collect', '收账'], help: MHELP.shops + '<br>单家不用伙计，批量需店伙计。点「›」进铺子。',
        tabs: [['pend', '待收账', status.shopReady, 1], ['empty', '货架空', idleShops, 1], ['all', '全部', biz, 1]],
        row: function (p) { var lv = ((BZ.prices || []).find(function (l) { return l.k === p.priceLv; }) || {}).name || '', pending = Math.floor(p.pending || 0); return [p.shop || 'grocery', p.title || p.name, (p.shop === 'depot' ? '货栈 · 固定批发价 · ' : '') + shelfStatus(p) + (lv ? ' · ' + lv : '') + (pending > 0 ? ' · <i>待收 ' + gold(pending) + '</i>' : '')]; },
        bar: function (t, n) { return (t === 'pend' ? '<button class="pri" data-iact="scollect"' + (n ? '' : ' disabled') + '>' + ic('collect') + '收账' + (n ? ' · ' + n + ' 家' : '') + '</button>' : '<button class="pri" data-iact="sfill"' + (n ? '' : ' disabled') + '>' + ic('barn') + '从仓库补满</button>')
          + '<button data-iact="sprice"' + (n && biz.some(function (p) { return MP.sel[p.x + ',' + p.y] && canPrice(p); }) ? '' : ' disabled') + '>' + ic('coin') + '定价</button>'; },
        note: idleShops.length ? '<span class="warn">' + idleShops.length + ' 家货架空着</span>' : '' }
    };
    function industryPage(key) {
      var C = IND[key], tabs = C.tabs, cur = MP['t_' + key];
      if (!tabs.some(function (t) { return t[0] === cur; })) cur = (tabs.find(function (t) { return t[2].length; }) || tabs[tabs.length - 1])[0];
      MP['t_' + key] = cur;
      if (MP.selTab !== key + ':' + cur) { MP.sel = {}; MP.selTab = key + ':' + cur; }
      var tab = tabs.find(function (t) { return t[0] === cur; }), list = tab[2], pick = !!tab[3];
      var selL = selectedRows(list);
      var h = navHead(C.title, '', C.help)
        + '<div class="bz-seg t2-seg">' + tabs.map(function (t) { return '<button data-itab="' + key + ':' + t[0] + '" class="' + (cur === t[0] ? 'on' : '') + '"><b>' + t[1] + ' ' + t[2].length + '</b></button>'; }).join('') + '</div>'
        + (C.note ? '<p class="t2-note">' + C.note + '</p>' : '');
      if (!list.length) return h + empty(cur === C.collect[0] ? '暂无待收' : '没有' + tab[1] + '的');
      var batch = pick ? batchPlots(C, list) : [];
      if (cur === C.collect[0]) {
        quickPlots = batch;
        if (batch.length) h += quickCollect(C.collect[2], C.collect[3], batch.length, C.unit, 'data-iact="' + C.collect[1] + '" data-quick');
        if (batch.length < list.length) h += '<p class="t2-note">工人不足，' + (batch.length ? '本次可收 ' + batch.length + ' / ' + list.length + ' ' + C.unit : '可选一' + C.unit + '单独收') + '</p>';
      }
      if (pick) h += '<div class="t2-sec"><b>' + (selL.length ? '选了 ' + selL.length + ' ' + C.unit : '点一行来选') + '<em class="t2-cap">' + (C.cap ? ' · 批量最多 ' + C.cap + ' ' + (C.weighted ? '格店面' : C.unit) : ' · 没雇' + C.role + '，一次一' + C.unit) + '</em></b>'
        + (selL.length || batch.length ? '<button class="t2-link" data-iall="' + key + '">' + (selL.length ? '清空' : '选 ' + batch.length + ' ' + C.unit) + '</button>' : '') + '</div>';
      h += '<div class="t2-rows">' + list.map(function (p) {
        var k = p.x + ',' + p.y, r = C.row(p), on = pick && !!MP.sel[k];
        return '<div class="t2-line' + (pick ? ' t2-pick' + (on ? ' on' : '') : '') + '"' + (pick ? ' data-ik="' + key + '|' + k + '"' : ' data-open="' + k + '"') + '>' + ic(r[0]) + '<span class="t2-row-m"><b>' + esc(r[1]) + '</b><em>' + r[2] + '</em></span>'
          + (pick ? '<button class="t2-open" data-open="' + k + '" aria-label="进去">›</button><i class="t2-ck"></i>' : '<i class="t2-chev-r"></i>') + '</div>';
      }).join('') + '</div>';
      if (key === 'pens' && cur === 'idle' && selL.some(function (p) { return p.shop === 'pigpen'; })) {
        var pigKeys = ['tomato', 'radish', 'corn', 'melon', 'berry'], pigs = selL.filter(function (p) { return p.shop === 'pigpen'; });
        if (!pigFeed) pigFeed = pigKeys.find(function (k) { return pigs.some(function (p) { return (p.ranch.feedOptions || []).some(function (q) { return q.item === k && !q.missing; }); }); }) || 'tomato';
        h += '<div class="t2-sec t2-feed-head"><b>猪优先吃什么</b><em>余料先用</em></div><div class="t2-feed-grid" role="group" aria-label="猪饲料">'
          + pigKeys.map(function (k) { return '<button type="button" data-pig-feed="' + k + '" class="' + (pigFeed === k ? 'on' : '') + '" aria-pressed="' + (pigFeed === k) + '"><b>' + ic(k) + esc(itemName(k)) + '</b><small>仓库 ' + gold((d.bag || {})[k] || 0) + (k === 'melon' ? ' 车' : ' 筐') + '</small></button>'; }).join('') + '</div>'
          + '<p class="t2-note t2-feed-note">首选不足时换其他库存饲料。</p>';
      }
      if (pick) h += '<div class="t2-bar">' + C.bar(cur, MP.collecting && cur === C.collect[0] ? 0 : selL.length) + '</div>';
      return h;
    }
    if (page === 'item' && !(d.bag || {})[MP.item] && !(shelfAt[MP.item] || []).length && !(mktAt[MP.item] || []).length && !(wayAt[MP.item] || []).length) page = MP.page = 'bag';

    if (!page) {
      html += UI.asset(d, true);
      var ent = function (pg, sub, readyText, idleText) {
        return '<button class="t2-ent" data-go="' + pg + '" data-entry><span class="t2-ent-icon">' + ic(MPAGE[pg][0])
          + (readyText || idleText ? '<i class="t2-dot" aria-hidden="true"></i>' : '') + '</span><span><b>' + MPAGE[pg][1] + '</b><em>' + sub + '</em></span>'
          + (readyText || idleText ? '<em class="t2-ent-status">' + (readyText ? '<i>' + readyText + '</i>' : '')
            + (idleText ? '<i class="w">' + idleText + '</i>' : '') + '</em>' : '') + '</button>';
      };
      var ents = [];
      if (farm.length) ents.push(ent('farm', farm.length + ' 块' + (grow.length ? ' · ' + grow.length + ' 块在长' : ''),
        status.farmReady.length && '待收 ' + status.farmReady.length + ' 块', status.farmIdle.length && '空地 ' + status.farmIdle.length + ' 块'));
      if (biz.length) ents.push(ent('shops', biz.length + ' 家', status.pending && '待收账 ' + gold(status.pending), idleShops.length && '空架 ' + idleShops.length + ' 家'));
      if (pens.length) ents.push(ent('pens', pens.length + ' 座', status.penReady.length && '待收 ' + status.penReady.length + ' 座', status.penIdle.length && '待喂 ' + status.penIdle.length + ' 座'));
      if (res.length) ents.push(ent('work', res.length + ' 座', status.workDone && '待收 ' + status.workDone + ' 单', status.workFree && '空位 ' + status.workFree + ' 个'));
      if (homes.length) ents.push(ent('homes', homes.length + ' 座'));
      if (!mine.length) html += empty('还没有地', '点地图上立着木牌的空地买一块');
      ents.push(ent('bag', bagKeys.length ? bagKeys.length + ' 种' : '空的'));
      if (mine.length || offers.length) ents.push(ent('staff', staff.length ? staff.length + ' 个 · ' + gold(BM.wages || 0) + '/天' : '没雇', offers.length && offers.length + ' 人请你入伙'));
      ents.push(ent('book', bk.d ? '今天 <i class="' + (net >= 0 ? '' : 'w') + '">' + (net >= 0 ? '+' : '−') + gold(Math.abs(net)) + '</i>' : '今天没进出'));
      ents.push(ent('money', '存款 ' + gold(M.bank || 0)));
      var LTm = d.letters || {};
      if (LTm.open) html += '<button class="lt-entry" data-letters="1">' + ic('transfer') + '<span><b>街坊来信 · ' + LTm.open + ' 封</b><em>' + (LTm.ready ? LTm.ready + ' 封现在就能送，按时送到给钱、攒人情' : '看看街坊要什么，备好货送去') + '</em></span><i>›</i></button>';
      html += '<h5 class="t2-h5">我的产业</h5><div class="t2-ents t2-industries">' + ents.join('') + '</div>';
      // 工具：图标格，开着的打个绿点
      var tool = function (attr, icon, name, on) { return '<button class="t2-tool" ' + attr + '>' + (on ? '<i class="t2-dot"></i>' : '') + ic(icon) + '<span>' + name + '</span></button>'; };
      html += '<h5 class="t2-h5">工具</h5><div class="t2-tools">'
        + (g2().payOn ? tool('data-ec="pay"', 'pay', '充值') : '')
        + tool('data-ec="board"', 'chart', '行情牌')
        + tool('data-ec="dock"', 'boat', '码头', !!M.trip) + tool('data-ec="defend"', 'lock', '自动守地', !!(M.autoDefend || {}).on)
        + tool('data-ec="sellplan"', 'sell', '余货出口', !!((BM.sellPlan || {}).on)) + tool('data-h="fertbuy"', 'fert', '买化肥') + tool('data-h="market"', 'market', '集市')
        + (UI.account ? tool('data-acct="1"', 'user', '我的账号', !!(UI.mailNudge && UI.mailNudge())) : '')
        + '</div>';
    } else if (page === 'overview') {
      html += navHead('家底详情', '') + UI.asset(d) + '<div class="t2-rows">'
        + UI.assetParts(d).map(function (p) {
          var dest = p[3] === 'bank' ? 'data-h="bank"' : 'data-go="' + p[3] + '" data-overview';
          return '<button class="t2-line" ' + dest + '>' + ic(p[4]) + '<span class="t2-row-m"><b>' + p[0] + '</b></span>'
            + '<span class="t2-row-q">' + gold(p[1]) + '</span><i class="t2-chev-r"></i></button>';
        }).join('') + '</div>';
    } else if (page === 'land' || page === 'buildings') {
      html += navHead(MPAGE[page][1], 'overview') + cardList(page === 'land' ? mine : shops, page === 'land' ? '还没有地' : '还没有房');
    } else if (page === 'farm') {
      var ft = MP.farm || (ready.length ? 'ready' : idle.length ? 'idle' : 'grow');
      if (MP.selTab !== ft) { MP.sel = {}; MP.selTab = ft; }
      var list = ft === 'ready' ? ready : ft === 'grow' ? grow : idle;
      var selL = selectedRows(list);
      html += navHead('田地', '', MHELP.farm)
        + '<div class="bz-seg t2-seg">' + [['ready', '待收', ready], ['grow', '在长', grow], ['idle', '空着', idle]].map(function (t) {
          return '<button data-ft="' + t[0] + '" class="' + (ft === t[0] ? 'on' : '') + '"><b>' + t[1] + ' ' + t[2].length + '</b></button>';
        }).join('') + '</div>';
      if (ft === 'ready') {
        html += (status.farmReady.length ? (farmCap ? quickCollect('harvest', '收菜', Math.min(status.farmReady.length, farmCap), '块', 'data-harvest-all') : '<p class="t2-note">点地块一块块收；雇农工能一键收（每个管 8 块）</p>') : '') + cardList(ready, '还没有熟的');
      } else if (!list.length) {
        html += empty(ft === 'grow' ? '没有在长的' : '没有空地', ft === 'grow' ? '' : '买地在地图上点空地');
      } else {
        var selC = cells(selL);
        html += '<div class="t2-sec"><b><span data-farm-summary>' + (selL.length ? '选了 ' + selL.length + ' 块 · ' + selC + ' 格' : '点地块来选') + '</span><em class="t2-cap">' + (farmCap ? ' · 一次最多 ' + farmCap + ' 块' : ' · 没雇农工，一次一块') + '</em></b>'
          + '<button class="t2-link" data-pall style="display:' + (selL.length || farmCap ? '' : 'none') + '">' + (selL.length ? '清空' : '选 ' + Math.min(farmCap, list.length) + ' 块') + '</button>' + '</div>'
          + '<div class="t2-rows">' + list.map(function (p) {
            var k = p.x + ',' + p.y, on = !!MP.sel[k], sub = [(p.n || 1) + ' 格'];
            if (p.crop) sub.unshift(p.ready ? '熟了' : '还差 ' + UI.span(p.left || 0)), sub.push(esc(UI.place(p)));
            if (p.fert) sub.push('已施肥');
            if (p.order) {
              var task = !p.crop ? '等农工开工' : p.orderGrowing ? '计划种植中' : '收完再种';
              sub.push('<i>' + task + ' · ' + esc(itemName(p.order)) + ' · 剩 ' + (p.orderRounds || 1) + ' 轮</i>');
            }
            return '<button class="t2-line t2-pick' + (on ? ' on' : '') + '" data-pk="' + k + '">' + ic(p.crop || 'soil') + '<span class="t2-row-m"><b>' + esc(p.crop ? itemName(p.crop) : (p.title || UI.place(p) || '空地')) + '</b><em>' + sub.join(' · ') + '</em></span><i class="t2-ck"></i></button>';
          }).join('') + '</div>';
        var hands = staff.filter(function (x) { return x.role === 'farm'; }).length;
        var fertNeed = selL.filter(function (p) { return !p.fert; }).reduce(function (a, p) { return a + (p.n || 1); }, 0);
        html += '<div class="t2-bar">' + (ft === 'idle'
          ? '<button class="pri" data-pact="me"' + (selL.length ? '' : ' disabled') + '>' + ic('plant') + '自己种</button><button data-pact="staff"' + (selL.length ? '' : ' disabled') + '>' + ic('user') + '交给农工' + (hands ? '' : '<small>没雇</small>') + '</button>'
          : '<button class="pri" data-pact="fert"' + (fertNeed && farmCap ? '' : ' disabled') + '>' + ic('fert') + '施肥<span data-fert-count>' + (fertNeed ? ' · ' + fertNeed + ' 袋' : '') + '</span>' + '</button><button data-pact="staff"' + (selL.length ? '' : ' disabled') + '>' + ic('user') + '收完再种</button>')
          + '<button data-pact="cancelPlan" style="display:' + (selL.some(function (p) { return p.order; }) ? '' : 'none') + '">取消计划</button>'
          + '</div>';
      }
    } else if (page === 'crop') {
      var cmode = MP.cmode || 'me', chosen = (MP.cplots || []).map(function (k) { var a = k.split(','); return UI.plotAt(+a[0], +a[1]); }).filter(Boolean);
      var cc = cells(chosen), I0 = ((d.econ || {}).items) || {}, CR = ((d.cfg || {}).crops) || {};
      var handsN = staff.filter(function (x) { return x.role === 'farm'; }).length;
      html += navHead('种什么', 'farm', '每格收益 = 卖价 − 种子钱。过剩的按出口价算。')
        + '<p class="t2-note">' + (cmode === 'me' ? '自己种 ' + chosen.length + ' 块 · ' + cc + ' 格，马上下种' : '交给农工 ' + chosen.length + ' 块（' + handsN + ' 个农工，最多管 ' + handsN * 8 + ' 块）') + '</p>'
        + (cmode !== 'me' ? '<div class="bz-seg t2-seg">' + [1, 3, 5, 10].map(function (n) { return '<button data-rounds="' + n + '" class="' + ((MP.rounds || 1) === n ? 'on' : '') + '"><b>' + n + ' 轮</b></button>'; }).join('') + '</div><p class="t2-note">一轮 = 种一次收一次。种子逐轮扣，缺钱暂停。</p>' : '')
        + '<div class="t2-rows">' + Object.keys(CR).filter(function (k) { return !CR[k].hidden; }).map(function (k) {
          // 过剩的东西按出口价算（卖不到行情价）；不过剩的按行情价
          var it = I0[k] || {}, seed = it.seed || CR[k].seed || 0, P = it.P || CR[k].sell || 0;
          var sellAt = it.glut ? (UI.expPrice ? UI.expPrice(k) : it.station || 0) : P, prof = Math.round(sellAt - seed);
          var tag = it.glut ? '<i class="t2-tag w">过剩</i>' : (it.days != null && it.days < 2) ? '<i class="t2-tag g">缺</i>' : '';
          return '<button class="t2-line" data-crop="' + k + '">' + ic(k) + '<span class="t2-row-m"><b>' + esc(CR[k].name) + tag + '</b><em>' + UI.span(CR[k].grow) + ' · 种子 ' + gold(Math.round(seed)) + '/格' + (cmode === 'me' ? ' · 共 ' + gold(Math.round(seed * cc)) : ' · ' + (MP.rounds || 1) + ' 轮种子约 ' + gold(Math.round(seed * cc) * (MP.rounds || 1))) + '</em></span><span class="t2-row-q ' + (prof > 0 ? 'in' : 'out') + '">' + (prof >= 0 ? '+' : '') + gold(prof) + '<small>/格' + (it.glut ? ' 出口价' : '') + '</small></span></button>';
        }).join('') + '</div>';
    } else if (page === 'shops' || page === 'pens' || page === 'work') {
      html += industryPage(page);
    } else if (page === 'sprice') {
      var selS = biz.filter(function (p) { return MP.sel[p.x + ',' + p.y] && canPrice(p); });
      html += navHead('定价', 'shops') + '<p class="t2-note">给选中的 ' + selS.length + ' 家普通商铺统一改价；货栈固定批发价，农资店请进店单独定价。</p><div class="t2-rows">'
        + ((BZ.prices || [])).map(function (l) { return '<button class="t2-line" data-slv="' + l.k + '"><span class="t2-row-m"><b>' + esc(l.name) + '</b><em>行情 ×' + l.m + '</em></span><i class="t2-chev-r"></i></button>'; }).join('') + '</div>';
    } else if (page === 'wrec') {
      var selW = res.filter(function (p) { return MP.sel[p.x + ',' + p.y]; }), C2 = cfg(), R2 = C2.recipes || {}, bag2 = d.bag || {};
      var slotsW = selW.reduce(function (a, p) { return a + workshopFree(p); }, 0);
      html += navHead('开工', 'work') + '<p class="t2-note">选了 ' + selW.length + ' 座 · ' + slotsW + ' 个空位子，一个位子一次做一批</p><div class="t2-rows">'
        + Object.keys(R2).filter(function (r) { return !R2[r].illegal; }).map(function (r) {
          var rc = R2[r], can = Infinity;
          Object.keys(rc.in).forEach(function (x) { can = Math.min(can, Math.floor((bag2[x] || 0) / rc.in[x])); });
          var on = MP.wrecK === r, inTxt = Object.keys(rc.in).map(function (x) { return rc.in[x] + ' ' + itemName(x); }).join('+');
          return '<button class="t2-line' + (on ? ' on' : '') + '" data-wr="' + r + '"' + (can ? '' : ' disabled') + '>' + ic(r) + '<span class="t2-row-m"><b>' + esc(itemName(r)) + '</b><em>' + inTxt + ' → ' + (rc.out || 1) + ' · 一批 ' + UI.span(rc.time) + '</em></span><span class="t2-row-q">' + (can ? '够 ' + can + ' 批' : '<small>原料不够</small>') + '</span></button>'
            + (on ? '<div class="t2-chips-pick">' + [[1, '每位 1 批'], [3, '每位 3 批'], [8, '每位 8 批'], [0, '原料全用上']].map(function (c) { return '<button data-wper="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' : '');
        }).join('') + '</div>';
    } else if (page === 'homes') {
      html += navHead(MPAGE[page][1], '') + cardList(homes);
    } else if (page === 'bag') {
      var groups = [['all', '全部', bagKeys]].concat(BAG_GROUPS.concat([['other', '其他']]).map(function (g) { return [g[0], g[1], bagKeys.filter(function (k) { return bagGroup(k) === g[0]; })]; })).filter(function (g) { return g[0] === 'all' || g[2].length; });
      if (!groups.some(function (g) { return g[0] === MP.bag; })) MP.bag = 'all';
      var shown = groups.find(function (g) { return g[0] === MP.bag; })[2];
      html += navHead('粮仓', '', MHELP.bag)
        + (groups.length > 2 ? '<div class="bz-seg t2-seg">' + groups.map(function (g) { return '<button data-bg2="' + g[0] + '" class="' + (MP.bag === g[0] ? 'on' : '') + '"><b>' + g[1] + '</b></button>'; }).join('') + '</div>' : '')
        + (shown.length ? '<div class="t2-rows">' + shown.map(function (k) {
          var it = UI.item(k), st = it.st || {};
          var sub = st.P ? '行情 ' + gold(st.P) + ' / ' + it.unit : '';
          if (st.glut) sub += (sub ? ' · ' : '') + '<i class="w">过剩</i>';
          return '<button class="t2-line" data-item="' + k + '">' + ic(k) + '<span class="t2-row-m"><b>' + esc(it.name) + '</b>' + (sub ? '<em>' + sub + '</em>' : '') + '</span><span class="t2-row-q">' + it.n + ' ' + it.unit + (shelfN(k) ? '<small> · 货架 ' + shelfN(k) + '</small>' : '') + (mktN(k) ? '<small> · 集市 ' + mktN(k) + '</small>' : '') + (wayN(k) ? '<small> · 在路上 ' + wayN(k) + '</small>' : '') + '</span><i class="t2-chev-r"></i></button>';
        }).join('') + '</div>' : empty('粮仓空了', '种点萝卜，5 分钟就熟'));
    } else if (page === 'item') {
      var it = UI.item(MP.item), st = it.st || {};
      html += navHead(esc(it.name), 'bag', MHELP.item)
        + '<div class="t2-big">' + ic(it.k, 'lg') + '<b>仓库 ' + it.n + ' ' + it.unit + '</b>' + (st.glut ? '<em class="w">全镇存货够卖 ' + (st.days >= 10 ? Math.round(st.days) : st.days) + ' 天，过剩</em>' : st.days != null ? '<em>全镇存货够卖 ' + (st.days >= 10 ? Math.round(st.days) : st.days) + ' 天</em>' : '') + '</div>'
        + '<div class="bk-sum"><div><em>行情 / ' + it.unit + '</em><b>' + (st.P ? gold(st.P) : '—') + '</b></div><div><em>首批出口估价</em><b>' + (it.canSell ? gold(UI.expPrice ? UI.expPrice(it.k) : st.station) : '—') + '</b></div><div><em>自家铺子</em><b>' + (it.outlet ? '约 ' + gold(it.outlet.net) : '—') + '</b></div></div>'
        + '<div class="t2-acts">'
        + (it.outlet ? '<button class="pri" data-ia="shop"' + (it.n && !it.outlet.full ? '' : ' disabled') + '>' + ic('grocery') + (it.outlet.full ? '自家货架满了' : '上自家铺子') + '</button>' : '')
        + (it.canList ? '<button data-ia="list"' + (it.n ? '' : ' disabled') + '>' + ic('market') + '挂集市</button>' : '')
        + (it.canSell ? '<button data-ia="sell"' + (it.n ? '' : ' disabled') + '>' + ic('sell') + '出口</button>' : '')
        + (it.canEat ? '<button data-ia="eat"' + (it.full ? ' disabled' : '') + '>' + ic('eat') + (it.full ? '吃饱了' : '吃一份') + '</button>' : '')
        + '</div>'
        + (it.outlet ? '<p class="t2-note">' + (it.outlet.full ? '相关铺子货架已满' : '上到「' + esc(it.outlet.name) + '」：有空位里卖得最好的，还能放 ' + it.outlet.room + ' ' + it.unit + (it.outlet.open > 1 ? '；另有 ' + (it.outlet.open - 1) + ' 家也有空位' : '')) + '</p>' : '')
        + ((shelfAt[it.k] || []).length ? '<div class="t2-sec"><b>货架上 ' + shelfN(it.k) + ' ' + it.unit + '</b>' + ((shelfAt[it.k] || []).length > 1 && shopCap ? '<button class="t2-link" data-offall="' + it.k + '">全部下架</button>' : '') + '</div><div class="t2-rows">'
          + shelfAt[it.k].map(function (p) {
            return '<div class="t2-line t2-step-row">' + ic(p.shop || 'grocery') + '<span class="t2-row-m"><b>' + esc(p.title || p.name) + '</b><em>' + esc(UI.place(p)) + '</em></span><span class="t2-row-q">' + Math.floor(p.shelf[it.k]) + ' ' + it.unit + '</span><button class="t2-btn ghost" data-off1="' + p.x + ',' + p.y + '">下架</button></div>';
          }).join('') + '</div><p class="t2-note">下架回仓库，就能挂集市、出口或者摆到别家</p>' : '')
        + ((mktAt[it.k] || []).length ? '<div class="t2-sec"><b>集市上 ' + mktN(it.k) + ' ' + it.unit + '</b>' + ((mktAt[it.k] || []).length > 1 ? '<button class="t2-link" data-unlistall="' + it.k + '">全部撤回</button>' : '') + '</div><div class="t2-rows">'
          + mktAt[it.k].map(function (m) {
            return '<div class="t2-line t2-step-row">' + ic('market') + '<span class="t2-row-m"><b>单价 ' + gold(m.price) + '</b><em>' + hm(m.at) + ' 挂的</em></span><span class="t2-row-q">' + m.qty + ' ' + it.unit + '</span><button class="t2-btn ghost" data-unlist="' + esc(m.id) + '">撤回</button></div>';
          }).join('') + '</div><p class="t2-note">撤回的货回到仓库</p>' : '')
        + ((wayAt[it.k] || []).length ? '<div class="t2-sec"><b>还没到仓库' + (wayN(it.k) ? ' ' + wayN(it.k) + ' ' + it.unit : '') + '</b></div><div class="t2-rows">'
          + wayAt[it.k].map(function (o) {
            var tm = o.t ? (o.t <= Date.now() ? '到了' : UI.span(o.t - Date.now()) + '后') : '';
            return '<div class="t2-line"' + (o.p ? ' data-open="' + o.p.x + ',' + o.p.y + '"' : '') + '>' + ic(o.p ? (o.p.shop || 'grocery') : 'boat') + '<span class="t2-row-m"><b>' + esc(o.p ? (o.p.title || o.p.name) : '码头') + '</b><em>' + o.txt + (tm ? ' · ' + tm : '') + '</em></span>' + (o.n > 0 ? '<span class="t2-row-q">' + o.n + ' ' + it.unit + '</span>' : '') + (o.p ? '<i class="t2-chev-r"></i>' : '') + '</div>';
          }).join('') + '</div>' : '');
    } else if (page === 'staff') {
      html += navHead('伙计', '', MHELP.staff) + (window.TownBiz ? TownBiz.offersHTML() + TownBiz.staffHTML() : '');
    } else if (page === 'book') {
      html += navHead('账本', '', MHELP.book) + (window.TownEcon ? TownEcon.bookBody() : '');
    } else if (page === 'money') {
      html += navHead('钱庄 · 转账', '', MHELP.money) + '<div class="t2-ents">'
        + '<button class="t2-ent" data-h="bank">' + ic('collect') + '<span><b>钱庄</b><em>存款 ' + gold(M.bank || 0) + '</em></span></button>'
        + '<button class="t2-ent" data-h="transfer">' + ic('transfer') + '<span><b>转金币</b><em>给街坊</em></span></button>'
        + '<button class="t2-ent" data-h="fertbuy">' + ic('fert') + '<span><b>买化肥</b><em>有 ' + ((d.bag || {}).fert || 0) + ' 袋</em></span></button>'
        + '<button class="t2-ent" data-h="market">' + ic('market') + '<span><b>集市</b><em>挂单卖给人</em></span></button></div>';
    }
    html += '<button class="ghost" data-close>关闭</button>';
    pane.innerHTML = html;
    bindFolds(pane);
    pane.querySelectorAll('[data-acct]').forEach(function (b) { b.addEventListener('click', function () { UI.account(); }); });
    pane.querySelectorAll('[data-letters]').forEach(function (b) { b.addEventListener('click', function () { if (window.TownGames) TownGames.letters(); }); });
    UI.bindMine(pane, UI.manage);
    if (window.TownBiz && page === 'staff') { TownBiz.bindStaff(pane); TownBiz.bindOffers(pane); }
    if (window.TownEcon) { TownEcon.bindMine(pane); if (page === 'book') TownEcon.bindBook(pane); }
    pane.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () {
      var pg = b.getAttribute('data-go');
      if (b.hasAttribute('data-entry')) {
        MP.overviewTarget = '';
        if (pg === 'farm') MP.farm = '';
        if (IND[pg]) delete MP['t_' + pg];
        MP.selTab = '';
      }
      if (b.hasAttribute('data-overview')) { MP.overviewTarget = pg; if (pg === 'bag') MP.bag = 'all'; }
      mineGo(pg, null, b.hasAttribute('data-mine-back'));
    }); });
    pane.querySelectorAll('[data-help]').forEach(function (b) { b.addEventListener('click', function () {
      var h = pane.querySelector('.t2-help');
      if (!h) return;
      MP.helpOpen = h.hidden;
      h.hidden = !MP.helpOpen;
      b.setAttribute('aria-expanded', String(MP.helpOpen));
    }); });
    pane.querySelectorAll('[data-ft]').forEach(function (b) { b.addEventListener('click', function () { MP.farm = b.getAttribute('data-ft'); mineGo('farm'); }); });
    pane.querySelectorAll('[data-bg2]').forEach(function (b) { b.addEventListener('click', function () { MP.bag = b.getAttribute('data-bg2'); mineGo('bag'); }); });
    pane.querySelectorAll('[data-item]').forEach(function (b) { b.addEventListener('click', function () { mineGo('item', b.getAttribute('data-item')); }); });
    // 田地：点选、全选、底部操作
    function updateFarmSelection() {
      var list = MP.selTab === 'grow' ? grow : idle;
      var selected = selectedRows(list);
      pane.querySelectorAll('[data-pk]').forEach(function (row) {
        row.classList.toggle('on', !!MP.sel[row.getAttribute('data-pk')]);
      });
      pane.querySelector('[data-farm-summary]').textContent = selected.length
        ? '选了 ' + selected.length + ' 块 · ' + cells(selected) + ' 格' : '点地块来选';
      var allButton = pane.querySelector('[data-pall]');
      allButton.style.display = selected.length || farmCap ? '' : 'none';
      allButton.textContent = selected.length ? '清空' : '选 ' + Math.min(farmCap, list.length) + ' 块';
      var fertNeed = selected.filter(function (p) { return !p.fert; }).reduce(function (n, p) { return n + (p.n || 1); }, 0);
      pane.querySelectorAll('[data-pact]').forEach(function (button) {
        var action = button.getAttribute('data-pact');
        if (action === 'cancelPlan') button.style.display = selected.some(function (p) { return p.order; }) ? '' : 'none';
        else button.disabled = action === 'fert' ? !(fertNeed && farmCap) : !selected.length;
      });
      var fertCount = pane.querySelector('[data-fert-count]');
      if (fertCount) fertCount.textContent = fertNeed ? ' · ' + fertNeed + ' 袋' : '';
    }
    pane.querySelectorAll('[data-pk]').forEach(function (b) { b.addEventListener('click', function () {
      var k = b.getAttribute('data-pk');
      if (MP.sel[k]) delete MP.sel[k];
      else {
        if (Object.keys(MP.sel).length >= Math.max(1, farmCap)) {
          if (!farmCap) MP.sel = {};
          else return UI.toast('一次最多 ' + farmCap + ' 块：多雇农工能管更多');
        }
        MP.sel[k] = 1;
      }
      updateFarmSelection();
    }); });
    pane.querySelectorAll('[data-pall]').forEach(function (b) { b.addEventListener('click', function () {
      var list = MP.selTab === 'grow' ? grow : idle, had = Object.keys(MP.sel).length;
      MP.sel = {};
      if (!had) list.slice(0, farmCap).forEach(function (p) { MP.sel[p.x + ',' + p.y] = 1; });
      updateFarmSelection();
    }); });
    pane.querySelectorAll('[data-pact]').forEach(function (b) { b.addEventListener('click', function () {
      var a = b.getAttribute('data-pact'), ks = Object.keys(MP.sel), plots = ks.map(function (k) { var x = k.split(','); return { x: +x[0], y: +x[1] }; });
      if (!ks.length) return;
      if (a === 'cancelPlan') {
        if (b.disabled) return;
        b.disabled = true;
        return postFarmOrder(plots, null).then(function (r) {
          b.disabled = false;
          if (r && r.ok) { MP.sel = {}; UI.rerender('mine'); }
        });
      }
      if (a === 'fert') { b.disabled = true; act('/api/g2/fert/useMany', { plots: plots }, 'POST').then(function () { MP.sel = {}; }); return; }
      if (a === 'staff' && !staff.some(function (x) { return x.role === 'farm'; })) { UI.toast('先雇个农工'); mineGo('staff'); return; }
      MP.cmode = a; MP.cplots = ks; MP.rounds = 1; mineGo('crop');
    }); });
    // 养殖 / 作坊 / 铺子：分栏、勾选、全选、进去、底部操作
    var keep = function (fn) { var st = UI.sheet() ? UI.sheet().scrollTop : 0; if (fn) fn(); UI.rerender('mine'); if (UI.sheet()) UI.sheet().scrollTop = st; };
    var selPlots = function () { return Object.keys(MP.sel).map(function (k) { var x = k.split(','); return { x: +x[0], y: +x[1] }; }); };
    function collectOnce(b, run) {
      if (MP.collecting) return;
      MP.collecting = true;
      b.disabled = true;
      b.textContent = '收取中…';
      return run().finally(function () {
        MP.collecting = false;
        keep();
      });
    }
    pane.querySelectorAll('[data-itab]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-itab').split(':'); MP['t_' + a[0]] = a[1]; mineGo(a[0]); }); });
    pane.querySelectorAll('[data-ik]').forEach(function (b) { b.addEventListener('click', function () {
      var a = b.getAttribute('data-ik').split('|'), C = IND[a[0]], k = a[1], list = C.tabs.find(function (t) { return t[0] === MP['t_' + a[0]]; })[2];
      keep(function () {
        if (MP.sel[k]) { delete MP.sel[k]; return; }
        var chosen = list.filter(function (p) { return MP.sel[p.x + ',' + p.y] || p.x + ',' + p.y === k; });
        if (chosen.length > 1 && !C.cap) MP.sel = {};
        else if (chosen.length > 1 && chosen.reduce(function (n, p) { return n + batchCost(C, p); }, 0) > C.cap)
          return UI.toast('工人不足，一次最多管 ' + C.cap + ' ' + (C.weighted ? '格店面' : C.unit));
        MP.sel[k] = 1;
      });
    }); });
    pane.querySelectorAll('[data-iall]').forEach(function (b) { b.addEventListener('click', function () {
      var key = b.getAttribute('data-iall'), C = IND[key], t = C.tabs.find(function (x) { return x[0] === MP['t_' + key]; }), had = Object.keys(MP.sel).length;
      keep(function () { MP.sel = {}; if (!had && t) batchPlots(C, t[2]).forEach(function (p) { MP.sel[p.x + ',' + p.y] = 1; }); });
    }); });
    pane.querySelectorAll('[data-open]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); var a = b.getAttribute('data-open').split(','), p = UI.plotAt(+a[0], +a[1]); if (p) UI.manage(p); }); });
    pane.querySelectorAll('[data-pig-feed]').forEach(function (b) { b.addEventListener('click', function () { keep(function () { MP.pigFeed = b.getAttribute('data-pig-feed'); }); }); });
    pane.querySelectorAll('[data-iact]').forEach(function (b) { b.addEventListener('click', function () {
      var a = b.getAttribute('data-iact'), selectedTab = MP.selTab;
      var plots = b.hasAttribute('data-quick') ? quickPlots.map(function (p) { return { x: p.x, y: p.y }; }) : selPlots();
      var done = function (r) { if (r && r.ok !== false && MP.selTab === selectedTab) MP.sel = {}; };
      if (!plots.length) return;
      if (a === 'sprice') { if (!biz.some(function (p) { return MP.sel[p.x + ',' + p.y] && canPrice(p); })) return UI.toast('货栈固定批发价；农资店请进店定价'); return mineGo('sprice'); }
      if (a === 'wstart') { MP.wrecK = ''; return mineGo('wrec'); }
      if (a === 'rcollect' || a === 'wcollect' || a === 'scollect') return collectOnce(b, function () {
        if (a === 'rcollect') return act('/api/biz/ranchAll', { op: 'collect', plots: plots }, 'POST').then(done);
        if (a === 'wcollect') return act('/api/g2/workshop/collectMany', { plots: plots }, 'POST').then(done);
        return act('/api/biz/shopsBatch', { op: 'collect', plots: plots }, 'POST').then(done);
      });
      b.disabled = true;
      if (a === 'rfeed') return act('/api/biz/ranchAll', { op: 'feed', plots: plots, pigFeed: pigFeed }, 'POST').then(done).finally(keep);
      if (a === 'sfill') return act('/api/biz/shopsBatch', { op: 'fill', plots: plots }, 'POST').then(done).finally(keep);
    }); });
    pane.querySelectorAll('[data-wr]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-wr'); keep(function () { MP.wrecK = MP.wrecK === k ? '' : k; }); }); });
    pane.querySelectorAll('[data-wper]').forEach(function (b) { b.addEventListener('click', function () {
      b.disabled = true;
      act('/api/g2/workshop/startMany', { plots: selPlots(), recipe: MP.wrecK, per: +b.getAttribute('data-wper') }, 'POST').then(function (r) { if (r && r.ok !== false) { MP.sel = {}; MP.t_work = 'busy'; mineGo('work'); } });
    }); });
    pane.querySelectorAll('[data-slv]').forEach(function (b) { b.addEventListener('click', function () { b.disabled = true; act('/api/biz/shopsBatch', { op: 'price', level: +b.getAttribute('data-slv'), plots: selPlots().filter(function (xy) { var p = UI.plotAt(xy.x, xy.y); return p && canPrice(p); }) }, 'POST').then(function (r) { if (r && r.ok !== false) { MP.sel = {}; mineGo('shops'); } }); }); });
    pane.querySelectorAll('[data-off1]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-off1').split(','), p = UI.plotAt(+a[0], +a[1]), n = Math.floor(((p || {}).shelf || {})[MP.item] || 0); if (!n) return; b.disabled = true; act('/api/biz/shelf', { x: +a[0], y: +a[1], item: MP.item, qty: n, op: 'off' }, 'POST'); }); });
    pane.querySelectorAll('[data-unlist]').forEach(function (b) { b.addEventListener('click', function () { b.disabled = true; act('/api/town/market/' + encodeURIComponent(b.getAttribute('data-unlist')), null, 'DELETE'); }); });
    pane.querySelectorAll('[data-unlistall]').forEach(function (b) { b.addEventListener('click', function () {
      if (b.disabled) return;
      var ids = (mktAt[b.getAttribute('data-unlistall')] || []).map(function (m) { return m.id; });
      b.disabled = true;
      UI.api('/api/town/market/cancelMany', { ids: ids }).then(function (r) {
        if (r.town) UI.render(r.town); UI.toast(r.msg);
      }).catch(function (e) { UI.toast(e.message); }).then(function () { b.disabled = false; });
    }); });
    pane.querySelectorAll('[data-offall]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-offall'); b.disabled = true; act('/api/biz/shopsBatch', { op: 'off', item: k, plots: (shelfAt[k] || []).map(function (p) { return { x: p.x, y: p.y }; }) }, 'POST'); }); });
    pane.querySelectorAll('[data-rounds]').forEach(function (b) { b.addEventListener('click', function () { MP.rounds = +b.getAttribute('data-rounds'); UI.rerender('mine'); }); });
    pane.querySelectorAll('[data-crop]').forEach(function (b) { b.addEventListener('click', function () {
      if (MP.plantBusy) return;
      var k = b.getAttribute('data-crop'), plots = (MP.cplots || []).map(function (q) { var x = q.split(','); return { x: +x[0], y: +x[1] }; });
      var manual = MP.cmode === 'me';
      b.disabled = MP.plantBusy = true;
      var pr = manual ? act('/api/world/plantMany', { plots: plots, crop: k }, 'POST') : postFarmOrder(plots, k, MP.rounds || 1);
      pr.then(function (r) { if (r && r.ok !== false) { MP.sel = {}; if (manual || r.planted) MP.farm = 'grow'; mineGo('farm'); } })
        .finally(function () { b.disabled = MP.plantBusy = false; });
    }); });
    pane.querySelectorAll('[data-harvest-all]').forEach(function (b) {
      b.addEventListener('click', function () {
        collectOnce(b, function () { return UI.act('/api/world/harvestAll', {}); });
      });
    });
    pane.querySelectorAll('[data-ia]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-ia'), it = UI.item(MP.item);
        if (a === 'eat') return UI.eat(it.k);
        if (a === 'sell') return UI.sellForm(it.k);
        if (a === 'list') return UI.listForm(it.k);
        // 直接打开推荐那家的上架窗口；满了会自动换下一家；返回回到这个物品页
        if (a === 'shop' && it.outlet && window.TownBiz) { var p = UI.plotAt(it.outlet.x, it.outlet.y); if (p) TownBiz.shelfQty(p, it.k, function () { UI.pane('mine'); mineGo('item', it.k); }); }
      });
    });
    pane.querySelectorAll('[data-h]').forEach(function (b) {
      b.addEventListener('click', function () {
        var h = b.getAttribute('data-h');
        if (h === 'fertbuy') return openFertBuy(1);
        if (h === 'bank') { cur.gov = 'bank'; UI.pane('gov', true); return; }
        if (h === 'transfer') return UI.transfer();
        if (h === 'market') { cur.market = 'goods'; UI.pane('market', true); }
      });
    });
  }
  /* ================= 每次刷新：拘留提示、角标 ================= */
  function after(d) {
    var G = d.g2 || {}, M = G.me || {};
    if (window.TownEcon) TownEcon.popSales(d);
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
    badge('badge-more', fresh);
    badge('badge-guide', fresh);
    var mineTk = (G.takeovers || []).filter(function (t) { return t.mineOwner; }).length;
    badge('badge-market', mineTk, true);
    badge('badge-gov', ((G.chambers || []).filter(function (c) { return c.invited; }).length));
    // 仓库角标按产业地点去重，入伙邀请优先显示。
    if (((d.biz || {}).offers || []).length) {
      badge('badge-mine', 1, true);
    } else {
      var s = industryStatus(minePlots(d), Date.now());
      badge('badge-mine', new Set(s.farmReady.concat(s.farmIdle, s.penReady, s.penIdle, s.workReady, s.workIdle, s.shopReady, s.shopIdle)).size);
    }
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
      // 排行里点一个人：看看他的全部家当
      pane.querySelectorAll('[data-uid]').forEach(function (r) { r.style.cursor = 'pointer'; r.addEventListener('click', function () { if (window.TownBiz) TownBiz.villager(r.getAttribute('data-uid')); }); });
    };
  }
  window.Town2 = {
    tile: tile, act: act2, after: after,
    collecting: function () { return !!MP.collecting; },
    showNotices: function () { setTab('guide', 'notice'); },
    panes: { guide: guidePane, gov: govPane, market: marketPane, mine: minePane,
      rank: withHero('pane-rank', 'trophy', '排行', '金币 + 存款 + 存粮 + 地产'), log: withHero('pane-log', 'guide', '动态', '镇上最近的事') },
    mineExtra: function () { return ''; }, bindMine: function () {},
    ui: { ic: ic, hero: hero, fold: fold, bindFolds: bindFolds, empty: empty, tabs: tabs },
    workshop: function (p) { openWorkshop(p); }, estate: function (p) { openEstate(p); },
    takeoverDetail: function (t, back) { openTakeoverDetail(t, back); }
  };
  // 脚本是进小镇后才加载的：加载完把当前数据再渲染一遍
  if (UI.data()) UI.render(UI.data());
})();

