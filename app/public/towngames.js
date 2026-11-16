/* 荆紫关 3.1：丹江钓鱼、茶馆牌桌（斗地主、炸金花）、邮局、我的地（快速定位）。
 * 依赖 index.html 的 window.TownUI 和 town2.js 的组件。规则都在服务器，这里只显示和点按钮。
 */
(function () {
  'use strict';
  var UI = window.TownUI;
  if (!UI || !window.Town2) return;
  var K = window.Town2.ui, esc = UI.esc, gold = UI.gold;
  function $(id) { return document.getElementById(id); }
  function D() { return UI.data() || {}; }
  function bind(id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); }
  function itemName(k) { return window.TownEcon ? TownEcon.itemName(k) : k; }
  function bu(k) { return window.TownEcon ? TownEcon.bu(k) : '份'; }
  function onPage(id) { var sh = UI.sheet(); return !!(sh && sh.classList.contains('bz-page') && $(id)); }
  function err(e) { UI.toast((e && e.message) || '网络不好，再试一次'); }

  /* ================= 丹江钓鱼 ================= */
  var FS = null;   // 当前这一竿
  function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }
  // last：刚收竿的结果（钓上/跑了），显示成渔获卡，按钮变「再来一竿」
  // 排行块（茶馆赢萝卜、钓鱼斤数共用）：今日 / 总榜两个页签，前 10 名 + 我
  var RK = { tea: 'today', fish: 'today', fair: 'today' };
  function rankBlock(key, data, title, val) {
    var tab = RK[key], list = (data && data[tab]) || [], peak = Math.max.apply(null, list.map(function (x) { return x.v; }).concat([1]));
    var rows = list.length ? list.map(function (x, k) {
      var w = x.v > 0 ? Math.max(6, Math.round(x.v / peak * 100)) : 0, top = x.i <= 3 && x.v > 0 ? ' top' + x.i : '';
      return (k > 0 && x.i !== list[k - 1].i + 1 ? '<div class="rk-gap"></div>' : '') + '<div class="rk-row' + top + (x.me ? ' me' : '') + '"><span class="rk-i">' + (x.v > 0 ? x.i : '—') + '</span>'
        + '<span class="rk-n">' + esc(x.name) + (x.me ? '<em>我</em>' : '') + '</span><span class="rk-bar"><i style="width:' + w + '%;background:linear-gradient(90deg,#e0a46f,#b8432e)"></i></span>'
        + '<span class="rk-v">' + val(x) + '</span></div>';
    }).join('') : '<div class="rk-empty">' + (tab === 'today' ? '今天还没人上榜' : '还没人上榜') + '</div>';
    return (title ? '<h4 class="pay-s">' + title + '</h4>' : '') + '<div class="rank-tabs" data-rkk="' + key + '"><button data-rkt="today" class="' + (tab === 'today' ? 'on' : '') + '">今日</button><button data-rkt="all" class="' + (tab === 'all' ? 'on' : '') + '">总榜</button></div><div class="gm-rank">' + rows + '</div>';
  }
  function bindRank(root, key, redraw) {
    root.querySelectorAll('[data-rkk="' + key + '"] [data-rkt]').forEach(function (b) { b.addEventListener('click', function () { RK[key] = b.getAttribute('data-rkt'); redraw(); }); });
  }
  var FR = null;   // 钓鱼排行最近一份
  function drawFishRank(r) {
    if (r) FR = r;
    var box = $('fsRank'); if (!box || !FR) return;
    box.innerHTML = rankBlock('fish', FR, '', function (x) { return x.v + '<em>斤</em>'; });
    bindRank(box, 'fish', function () { drawFishRank(); });
  }
  function fishMenuValue() { var v = $('fsRankV'); if (v && FR) v.textContent = myRank(FR, ' 斤'); }
  // 钓鱼的二级页：鱼谱、排行、玩法；返回回到钓鱼
  function fishSub(kind) {
    var L = (D().lm || {}).fish || { log: {}, kinds: [] }, R = (((D().lm || {}).rule) || {}).fish || { bait: 3, basket: 10 };
    var back = { title: '', back: function () { FSG.shownAt = Date.now(); openFish(); } };
    if (kind === 'book') {
      var log = L.log || {}, kinds = (L.kinds || []).filter(function (x) { return x.k !== 'shoe'; });
      back.title = '鱼谱';
      UI.page('<div class="fs-book">' + kinds.map(function (x) {
        var g = log[x.k];
        return '<div class="' + (g ? 'on' : '') + '"><b>' + (g ? esc(x.name) : '？？') + '</b><em>' + (g ? g.n + ' 条 · 最大 ' + g.max + ' 斤' : '还没钓到') + '</em></div>';
      }).join('') + '</div><p class="sub keep">每种鱼记钓过几条、最大的一条。</p>', back);
    } else if (kind === 'rank') {
      back.title = '钓鱼排行';
      UI.page('<div id="fsRank"></div><p class="sub keep">按钓上来的斤数排。总榜从 11 月 14 日起算。</p>', back);
      drawFishRank();
      UI.cached('/api/lm/fishrank', drawFishRank).catch(function () {});
    } else {
      back.title = '怎么钓';
      UI.page('<div class="gm-rule"><h4>' + K.ic('fish') + ' 三步</h4><p>① 抛竿，盯着浮漂。<br>② 浮漂往下一沉，马上「提竿」，晚了鱼就跑了。<br>③ 按住「收线」往回拉；拉力到红线会断线，鱼猛冲时先松一松。</p>'
        + '<h4>' + K.ic('fish') + ' 鱼篓</h4><p>每竿鱼饵 ' + R.bait + ' 金币。钓上来的鱼进鱼篓，攒满 ' + R.basket + ' 斤换一筐鲜鱼进仓库，可以卖、可以吃。</p></div>', back);
    }
  }
  function openFish(last) {
    var L = (D().lm || {}).fish || { today: 0, basket: 0, log: {}, kinds: [] }, R = (((D().lm || {}).rule) || {}).fish || { bait: 3, basket: 10 };
    var log = L.log || {}, kinds = (L.kinds || []).filter(function (x) { return x.k !== 'shoe'; });
    var card = '';
    if (last) card = last.got
      ? '<div class="fs-card' + (last.best ? ' best' : '') + (last.k === 'big' ? ' big' : '') + '">' + K.ic('fish') + '<span><b>' + esc(last.fish) + '</b><em>' + (last.jin ? last.jin + ' 斤' : '白忙一场') + (last.best ? ' · 新纪录' : '') + '</em></span>'
        + (last.full ? '<i>鱼篓满了，换了一筐鲜鱼</i>' : '') + '</div>'
      : '<div class="fs-card miss">' + K.ic('fish') + '<span><b>' + (last.why === 'snap' ? '断线了' : '鱼跑了') + '</b><em>' + (last.why === 'snap' ? '拉力别冲到红线，鱼冲的时候先松手' : last.why === 'miss' ? '浮漂一沉就要提竿，别等太久' : '下一竿再来') + '</em></span></div>';
    var html = '<div class="fs-scene" id="fsScene"><div class="fs-sky"></div><div class="fs-water"><i class="fs-wave a"></i><i class="fs-wave b"></i></div>'
      + '<div class="fs-line" id="fsLine"></div><div class="fs-bob" id="fsBob"><i></i></div><div class="fs-ripple" id="fsRip"></div>'
      + '<div class="fs-tip" id="fsTip">' + (last ? '再来一竿？' : '抛竿，等浮漂往下一沉就提竿') + '</div></div>'
      + '<div class="fs-meters" id="fsMeters" hidden><div><em>拉力</em><span class="fs-bar t"><i id="fsTen"></i><b></b></span></div><div><em>收线</em><span class="fs-bar p"><i id="fsPro"></i></span></div></div>'
      + card
      + '<div class="bz-stats"><div><em>今天钓了</em><b id="fsLeft">' + (L.today || 0) + ' 竿</b></div><div><em>鱼篓</em><b id="fsBasket">' + L.basket + ' / ' + R.basket + ' 斤</b></div><div><em>鱼饵</em><b>' + R.bait + ' 金币</b></div></div>'
      + '<button class="pri pg-cta fs-btn" id="fsGo">' + K.ic('fish') + (last ? ' 再来一竿' : ' 抛竿') + '</button>'
      + '<div class="acct-group gm-menu">'
      + menuRow('book', 'fish', '#e3eef2', '鱼谱', '钓到 ' + kinds.filter(function (x) { return log[x.k]; }).length + ' / ' + kinds.length + ' 种')
      + '<button class="acct-row" data-gm="rank"><i class="acct-ic gm-ic" style="background:#fbe9c8">' + K.ic('trophy') + '</i><span class="acct-l">钓鱼排行</span><span class="acct-v" id="fsRankV">' + (FR ? myRank(FR, ' 斤') : '') + '</span><em class="acct-go">›</em></button>'
      + menuRow('how', 'guide', '#e8eef0', '怎么钓', '')
      + '</div>';
    UI.page(html, { title: '丹江钓鱼', onLeave: function () { UI.sheet().classList.remove('no-sel'); var f = stopFish(); if (f && f.tok && f.stage !== 'wait') UI.api('/api/lm/fish', { op: 'land', tok: f.tok, ok: false, why: 'leave' }, 'POST').catch(function () {}); } });
    UI.sheet().classList.add('no-sel');   // 长按不弹系统的选词、复制菜单
    bind('fsGo', onBtn);
    UI.sheet().querySelectorAll('[data-gm]').forEach(function (b) { b.addEventListener('click', function () { if (FS) return UI.toast('先把这一竿收了'); fishSub(b.getAttribute('data-gm')); }); });
    UI.cached('/api/lm/fishrank', function (r) { FR = r; fishMenuValue(); }).catch(function () {});
  }
  function setTip(t, cls) { var e = $('fsTip'); if (e) { e.textContent = t; e.className = 'fs-tip ' + (cls || ''); } }
  // 一个按钮按阶段做一件事：idle 抛竿 → wait 等鱼 → bite 提竿 → reel 按住收线 → done 收竿中
  // 收线可以按住按钮，也可以按住上面的水面（大一点好按）
  function onBtn(e) {
    if (e) e.preventDefault();
    if (FSG.downAt < FSG.shownAt) return;            // 这一下是在按钮出现之前就按下的（收线时手还按着），不算重新抛竿
    if (!FS) return cast();
    if (FS.stage === 'bite') return hook();
  }
  var FSG = { downAt: 0, shownAt: 0 };
  document.addEventListener('pointerdown', function () { FSG.downAt = Date.now(); }, true);
  function cast() {
    var btn = $('fsGo'); if (!btn || FS) return;
    FS = { stage: 'cast' };
    btn.disabled = true;
    UI.api('/api/lm/fish', { op: 'cast' }, 'POST').then(function (r) {
      if (!onPage('fsScene') || !FS) return;
      FS = { stage: 'wait', tok: r.tok, pull: r.pull, ms: r.ms, win: r.window };
      $('fsLeft').textContent = r.today + ' 竿';
      var oc = UI.sheet().querySelector('.fs-card'); if (oc) oc.remove();
      var sc = $('fsScene'); sc.className = 'fs-scene cast';
      setTip('等鱼咬钩…');
      btn.textContent = '等鱼…';
      FS.bite = setTimeout(function () {
        if (!FS || FS.stage !== 'wait') return;
        FS.stage = 'bite';
        sc.className = 'fs-scene bite'; setTip('咬钩了！快提竿', 'hot');
        btn.disabled = false; btn.innerHTML = K.ic('fish') + ' 提竿！'; btn.classList.add('hot');
        buzz([90, 50, 90]);
        FS.miss = setTimeout(function () { if (FS && FS.stage === 'bite') end(false, 'miss'); }, FS.win || 1600);
      }, r.wait);
    }).catch(function (e) { FS = null; btn.disabled = false; err(e); });
  }
  function hook() {
    if (!FS || FS.stage !== 'bite') return;
    FS.stage = 'reel'; clearTimeout(FS.miss);
    var btn = $('fsGo'), sc = $('fsScene');
    btn.classList.remove('hot'); btn.innerHTML = '按住收线'; btn.classList.add('reel');
    $('fsMeters').hidden = false; sc.className = 'fs-scene fight'; setTip('按住收线，别让拉力到红线');
    var ten = 30, pro = 0, hold = false, surge = 0, t0 = Date.now(), last = t0;
    var down = function (e) { if (e.cancelable) e.preventDefault(); hold = true; }, up = function () { hold = false; };
    [btn, sc].forEach(function (el) {
      el.addEventListener('pointerdown', down);
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { el.addEventListener(ev, up); });
      el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    });
    window.addEventListener('pointerup', up); window.addEventListener('blur', up);
    FS.unhook = function () { window.removeEventListener('pointerup', up); window.removeEventListener('blur', up); };
    FS.timer = setInterval(function () {
      if (!FS) return;
      var now = Date.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      // 鱼时不时猛冲一下：力度看鱼大小
      if (surge <= 0 && Math.random() < dt * (0.6 + FS.pull)) surge = 0.4 + Math.random() * 0.8;
      var pulling = surge > 0; if (pulling) surge -= dt;
      // 按住：拉力往一个水平靠（鱼越大越高，鱼冲的时候更高），线往回收；小鱼一直按着就行，大鱼冲的时候要松一松
      // 松手：拉力回落，鱼往外跑一点（大鱼冲得更猛）
      if (hold) { var tg = 45 + 40 * FS.pull + (pulling ? 35 * FS.pull + 10 : 0); ten += (tg - ten) * 1.2 * dt; pro += (26 - FS.pull * 12) * dt * (pulling ? 0.5 : 1); }
      else { ten -= 40 * dt; pro -= (pulling ? 8 * FS.pull : 2) * dt; }
      ten = Math.max(0, Math.min(100, ten)); pro = Math.max(0, Math.min(100, pro));
      var a = $('fsTen'), b = $('fsPro'), bob = $('fsBob');
      if (!a) return end(false, 'leave');
      a.style.width = ten + '%'; a.className = ten > 85 ? 'hot' : ''; b.style.width = pro + '%';
      if (bob) bob.style.transform = 'translate(' + (Math.sin(now / 90) * (pulling ? 6 : 2)) + 'px,' + (pulling ? 6 : 0) + 'px)';
      if (pulling) setTip('鱼在挣！', 'hot'); else setTip(hold ? '收线中…' : '松着，鱼往外跑');
      if (ten >= 100) { buzz(220); return end(false, 'snap'); }
      if (pro >= 100 && now - t0 >= FS.ms) { buzz(40); return end(true); }
      if (now - t0 > 60000) return end(false, 'miss');
    }, 50);
  }
  function stopFish() {
    if (!FS) return null;
    var f = FS; FS = null;
    clearInterval(f.timer); clearTimeout(f.bite); clearTimeout(f.miss); if (f.unhook) f.unhook();
    return f;
  }
  function end(ok, why) {
    var f = stopFish(); if (!f || !f.tok) return;
    var btn = $('fsGo'); if (btn) { btn.disabled = true; btn.classList.remove('hot', 'reel'); btn.textContent = '收竿…'; }
    UI.api('/api/lm/fish', { op: 'land', tok: f.tok, ok: ok, why: why }, 'POST').then(function (r) {
      if (r.town) UI.render(r.town);
      if (r.got && r.k === 'big') UI.toast(r.msg);
      if (onPage('fsScene')) { FSG.shownAt = Date.now(); openFish({ got: r.got, k: r.k, fish: r.fish, jin: r.jin, best: r.best, full: r.full, why: why }); }
      else UI.toast(r.msg || (r.got ? '钓上来了' : '跑了'));
    }).catch(function (e) { err(e); if (onPage('fsScene')) openFish(); });
  }

  /* ================= 茶馆牌桌 ================= */
  var CT = { id: null, sel: {}, poll: 0, busy: false, key: null, cmp: false, logOpen: false, drag: false };
  var SUIT = ['♠', '♥', '♣', '♦'];
  function rankOf(c) { return c >= 52 ? 16 + (c - 52) : 3 + Math.floor(c / 4); }
  function stop() { clearTimeout(CT.poll); CT.poll = 0; }
  function openTea() {
    stop();
    UI.api('/api/cards').then(function (r) { if (r.at) { CT.id = r.at; return openTable(); } lobby(r); }).catch(err);
  }
  // 大厅只放要紧的：上面一条萝卜和今天输赢、等人的桌、「开一桌」按钮；排行和玩法收进二级页。5 秒刷新一次桌子
  var LB = { game: 'ddz', stake: 1, n: 3, r: null };
  function menuRow(act, icon, tint, label, value) {
    return '<button class="acct-row" data-gm="' + act + '"><i class="acct-ic gm-ic" style="background:' + tint + '">' + K.ic(icon) + '</i><span class="acct-l">' + label + '</span><span class="acct-v">' + (value || '') + '</span><em class="acct-go">›</em></button>';
  }
  function myRank(rank, unit) {
    var mine = ((rank && rank.today) || []).find(function (x) { return x.me; });
    return mine && mine.v > 0 ? '今日第 ' + mine.i + ' · ' + mine.v + unit : '今日还没上榜';
  }
  function teaR() { return LB.r || {}; }
  function lobby(r) {
    if (r) LB.r = r; r = teaR();
    var have = (D().bag || {}).radish || 0, R = r.rule || {}, day = r.day || {}, mul = R.seatMul || 6, net = day.net || 0;
    var list = (r.tables || []).filter(function (t) { return t.state === 'wait' || t.in; });
    var dots = function (t) { var h = ''; for (var i = 0; i < t.max; i++) h += '<i class="' + (i < t.seats ? 'on' : '') + '"></i>'; return h; };
    var html = '<div class="tl-top"><div><em>仓库白萝卜</em><b>' + have + ' 筐</b></div><div><em>今天输赢</em><b class="' + (net > 0 ? 'in' : net < 0 ? 'out' : '') + '">' + (net > 0 ? '+' : '') + net + '</b></div><div><em>茶位费</em><b>底注 × ' + (R.feePer || 1) + ' 金币</b></div></div>'
      + (list.length ? '<h4 class="pay-s">等人的桌</h4><div class="tl-list">' + list.map(function (t) {
        return '<button class="tl-t ' + t.game + '" data-jn="' + t.id + '"><span class="tl-g">' + (t.game === 'ddz' ? '斗' : '炸') + '</span>'
          + '<span class="tl-m"><b>' + esc(t.host) + ' 的' + (t.game === 'ddz' ? '斗地主' : '炸金花') + '</b><em>底注 ' + t.stake + ' 筐 · 要 ' + t.stake * mul + ' 筐入座 · 茶位费 ' + Math.max(R.fee || 5, Math.round(t.stake * (R.feePer || 1))) + ' 金币</em><span class="tl-dots">' + dots(t) + '</span></span>'
          + '<span class="tl-go">' + (t.in ? '回桌' : t.stake * mul > have ? '萝卜不够' : '入座') + '</span></button>';
      }).join('') + '</div>' : '<div class="tl-empty">现在没人等桌，开一桌等街坊来</div>')
      + '<div class="acct-group gm-menu">'
      + menuRow('rank', 'trophy', '#fbe9c8', '赢萝卜排行', myRank(r.rank, ' 筐'))
      + menuRow('rule', 'guide', '#e8eef0', '玩法说明', '斗地主 · 炸金花')
      + '</div>'
      + '<button class="pri pg-cta gm-cta" id="ctOpen">开一桌</button>';
    var keep = UI.sheet().querySelector('.tl-top') ? UI.sheet().scrollTop : 0;
    UI.page(html, { title: '茶馆', onLeave: stop });
    var sh = UI.sheet(); if (keep) sh.scrollTop = keep;
    sh.querySelectorAll('[data-jn]').forEach(function (b) { b.addEventListener('click', function () { act({ op: 'join', id: b.getAttribute('data-jn') }, b.getAttribute('data-jn')); }); });
    bind('ctOpen', openNewTable);
    sh.querySelectorAll('[data-gm]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-gm'); if (a === 'rank') teaRank(); else teaRule(); }); });
    // 5 秒看一眼有没有新桌（只在大厅里）
    stop();
    CT.poll = setTimeout(function () {
      if (!onPage('ctOpen')) return;
      UI.api('/api/cards').then(function (x) { if (!onPage('ctOpen')) return; if (x.at) { CT.id = x.at; return openTable(); } lobby(x); }).catch(function () {});
    }, 5000);
  }
  // 二级：开一桌（选玩法 + 底注）
  function openNewTable() {
    stop();
    var r = teaR(), have = (D().bag || {}).radish || 0, mul = (r.rule || {}).seatMul || 6, max = Math.floor(have / mul);
    LB.stake = Math.max(1, Math.min(LB.stake, max || 1));
    var chips = [1, 2, 5, 10, 20, 50, 100].filter(function (v) { return v <= max; });
    var html = max >= 1 ? '<div class="tl-games">'
          + '<button class="tl-pick' + (LB.game === 'ddz' ? ' on' : '') + '" data-g="ddz"><span class="tl-g">斗</span><b>斗地主</b><em>3 人 · 叫分抢地主</em></button>'
          + '<button class="tl-pick' + (LB.game === 'zjh' ? ' on' : '') + '" data-g="zjh"><span class="tl-g">炸</span><b>炸金花</b><em>2~5 人自己选 · 比三张</em></button></div>'
        + (LB.game === 'zjh' ? '<label class="fl">几个人（不够的补街坊 NPC）</label><div class="tl-chips">' + [2, 3, 4, 5].map(function (v) { return '<button class="' + (LB.n === v ? 'on' : '') + '" data-pn="' + v + '">' + v + ' 人</button>'; }).join('') + '</div>' : '<p class="sub keep">斗地主固定 3 人</p>')
        + '<label class="fl">底注（筐白萝卜）</label><div class="tl-chips">' + chips.map(function (v) { return '<button class="' + (LB.stake === v ? 'on' : '') + '" data-st="' + v + '">' + v + '</button>'; }).join('')
        + '<input class="tl-own' + (chips.indexOf(LB.stake) < 0 ? ' on' : '') + '" id="ctS" type="number" min="1" max="' + max + '" placeholder="自定" inputmode="numeric" value="' + (chips.indexOf(LB.stake) < 0 ? LB.stake : '') + '"></div>'
        + '<p class="sub keep">入座要 ' + LB.stake * mul + ' 筐（' + mul + ' 倍底注），茶位费 ' + Math.max((r.rule || {}).fee || 5, Math.round(LB.stake * ((r.rule || {}).feePer || 1))) + ' 金币/局，仓库 ' + have + ' 筐，最多开 ' + max + ' 筐的桌</p>'
        + '<button class="pri pg-cta" id="ctNew">开桌 · ' + (LB.game === 'ddz' ? '斗地主' : '炸金花 ' + LB.n + ' 人') + ' · 底注 ' + LB.stake + ' 筐</button>'
      : '<div class="tl-empty">入座至少要 ' + mul + ' 筐白萝卜，仓库只有 ' + have + ' 筐。先去种点或去集市买</div>';
    UI.page(html, { title: '开一桌', back: function () { lobby(); } });
    var sh = UI.sheet();
    sh.querySelectorAll('[data-g]').forEach(function (b) { b.addEventListener('click', function () { LB.game = b.getAttribute('data-g'); openNewTable(); }); });
    sh.querySelectorAll('[data-st]').forEach(function (b) { b.addEventListener('click', function () { LB.stake = +b.getAttribute('data-st'); openNewTable(); }); });
    sh.querySelectorAll('[data-pn]').forEach(function (b) { b.addEventListener('click', function () { LB.n = +b.getAttribute('data-pn'); openNewTable(); }); });
    var own = $('ctS');
    if (own) own.addEventListener('change', function () { var v = Math.floor(Number(own.value) || 0); if (v >= 1) { LB.stake = Math.min(v, max); openNewTable(); } });
    bind('ctNew', function () { act({ op: 'create', game: LB.game, item: 'radish', stake: LB.stake, n: LB.game === 'zjh' ? LB.n : 3 }); });
  }
  // 二级：赢萝卜排行（今日 / 总榜）
  function teaRank() {
    stop();
    var draw1 = function () {
      UI.page('<div id="tlRank">' + rankBlock('tea', teaR().rank, '', function (x) { return '<span class="' + (x.v < 0 ? 'neg' : '') + '">' + (x.v > 0 ? '+' : '') + x.v + '</span><em>筐</em>'; }) + '</div>'
        + '<p class="sub keep">按净赢的白萝卜排（赢的减去下的注），只排赢了的。总榜从 11 月 14 日起算。</p>', { title: '赢萝卜排行', back: function () { lobby(); } });
      bindRank(UI.sheet(), 'tea', draw1);
    };
    draw1();
    UI.api('/api/cards').then(function (x) { LB.r = x; if (onPage('tlRank')) draw1(); }).catch(function () {});
  }
  // 二级：玩法说明
  function teaRule() {
    stop();
    var R = teaR().rule || {};
    UI.page('<div class="gm-rule"><h4>' + K.ic('guide') + ' 怎么玩</h4><p>拿白萝卜当筹码。入座要 ' + (R.seatMul || 6) + ' 倍底注的萝卜，每局交茶位费：底注越大越贵（底注 × ' + (R.feePer || 1) + ' 金币，最少 ' + (R.fee || 5) + '），不抽水。人不够可以补街坊 NPC。</p>'
      + '<h4><span class="tl-g sm">斗</span> 斗地主</h4><p>3 人，叫分抢地主，地主一家对两家农民。<br>输赢 = 底注 × 叫分 × 倍数，炸弹、王炸翻倍。</p>'
      + '<h4><span class="tl-g sm zj">炸</span> 炸金花</h4><p>2~5 人，每人先下底注，轮流跟或加；看过牌的跟注翻倍。<br>牌型：豹子 > 顺金 > 金花 > 顺子 > 对子 > 单张。<br>点数 A 最大、2 最小；顺子 AKQ > A23 > KQJ > … > 234。<br>对子先比对子再比单张；单张从大到小逐张比；完全一样时，主动比牌的输。<br>萝卜不够跟时可以孤注一掷：剩下的全押上，和还在的每一家比牌，全比赢拿走底池，有一家没比过就出局。<br>和街坊 NPC 打：他们看你今天赢得多，会越打越精。</p></div>',
      { title: '玩法说明', back: function () { lobby(); } });
  }
  function act(body, id) {
    if (CT.busy) return; CT.busy = true;
    if (id || CT.id) body.id = body.id || id || CT.id;
    return UI.api('/api/cards', body, 'POST').then(function (r) {
      CT.busy = false;
      if (r.msg) UI.toast(r.msg);
      if (r.table) { CT.id = r.table.id; if (body.op === 'play') CT.sel = {}; draw(r.table); }
      else { CT.id = null; openTea(); }
    }).catch(function (e) { CT.busy = false; err(e); });
  }
  function openTable() { stop(); poll(true); }
  function poll(first) {
    if (!CT.id) return;
    UI.api('/api/cards?id=' + encodeURIComponent(CT.id)).then(function (r) {
      if (!first && !onPage('ctTable')) return stop();
      if (CT.drag) { CT.poll = setTimeout(poll, 600); return; }
      draw(r.table);
    }).catch(function (e) {
      if (e && e.status === 404) { CT.id = null; UI.toast('这桌散了'); return openTea(); }
      if (onPage('ctTable')) CT.poll = setTimeout(poll, 3000);
    });
  }
  // 牌桌：整屏绿呢。上面是对手（头像 + 倒计时圈 + 剩几张 + 刚出的牌），中间底牌/底池/结算，下面是自己的大牌，最底下固定一排按钮
  function face(c) { var r = rankOf(c); return c === 52 ? '小王' : c === 53 ? '大王' : ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2' })[r] || String(r); }
  function card(c, cls) {
    var red = c >= 52 ? c === 53 : (c % 4 === 1 || c % 4 === 3);
    return '<span class="cx' + (red ? ' red' : '') + (c >= 52 ? ' jk' : '') + (cls ? ' ' + cls : '') + '" data-c="' + c + '"><b>' + face(c) + '</b>' + (c < 52 ? '<i>' + SUIT[c % 4] + '</i><u>' + SUIT[c % 4] + '</u>' : '<u>★</u>') + '</span>';
  }
  function cards(list, cls) { return '<span class="cx-row">' + list.map(function (c) { return card(c, cls); }).join('') + '</span>'; }
  function backN(n, cls) { var h = ''; for (var i = 0; i < n; i++) h += '<span class="cx back ' + (cls || '') + '"></span>'; return '<span class="cx-row">' + h + '</span>'; }
  // 每个人这一轮最近做了什么（从记录里倒着找）：斗地主看「不要」，炸金花看「跟/加/看/弃/比」
  function recent(t) {
    var out = {}, names = t.seats.map(function (s) { return s.name; }), log = t.log || [];
    for (var j = log.length - 1; j >= 0; j--) {
      var line = log[j], i = -1;
      for (var k = 0; k < names.length; k++) if (line.indexOf(names[k] + ' ') === 0) { i = k; break; }
      if (i < 0) { if (t.game === 'ddz') break; continue; }
      if (t.game === 'ddz' && t.last && i === t.last.by && /^出 /.test(line.slice(names[i].length + 1))) break;
      if (out[i] == null) out[i] = line.slice(names[i].length + 1);
    }
    return out;
  }
  function draw(t) {
    if (!t) return;
    if (CT.handNo !== t.hand) { CT.handNo = t.hand; CT.sel = {}; CT.cmp = false; }
    var key = JSON.stringify([t, CT.sel, CT.cmp, CT.logOpen]).replace(/"(now|deadline)":\d+,?/g, '');
    if (key === CT.key && onPage('ctTable')) { tickTimers(t); return schedule(t); }
    CT.key = key;
    var me = t.me, n = t.seats.length, ddz = t.game === 'ddz', play = t.state === 'play', done = t.state === 'done', myTurn = play && t.turn === me;
    var acts = recent(t), total = (t.phase === 'bid' ? 15 : 25);
    var others = []; for (var k = 1; k < n; k++) others.push((me + k) % n);
    if (t.state === 'wait') for (k = n; k < (ddz ? 3 : 5); k++) others.push(-1);
    var res = function (i) { return t.result ? (t.result.rows.find(function (x) { return x.i === i; }) || {}).d : null; };
    var tags = function (i) {
      var h = '';
      if (ddz && t.lord === i) h += '<i class="tg lord">地主</i>'; else if (ddz && t.lord >= 0) h += '<i class="tg">农民</i>';
      if (!ddz && t.out && t.out[i]) h += '<i class="tg dim">出局</i>'; else if (!ddz && t.seen && t.seen[i] && play) h += '<i class="tg">看过</i>';
      if (t.seats[i].auto) h += '<i class="tg dim">托管</i>';
      return h;
    };
    var opp = function (i) {
      if (i < 0) return '<div class="ct2-opp empty"><div class="ct2-avrow"><div class="ct2-av"><span>空</span></div></div><b>等人</b></div>';
      var s = t.seats[i], on = play && t.turn === i, d = res(i);
      var below = '';
      if (done && t.reveal && t.reveal[i]) below = cards(t.reveal[i], 'sm') + (t.kinds ? '<em class="ct2-kind">' + t.kinds[i] + '</em>' : '');
      else if (!ddz && t.shown && t.shown[i] && t.reveal) below = cards(t.reveal[i], 'sm');
      else if (ddz && t.last && t.last.by === i) below = cards(t.last.cards, 'md');
      else if (acts[i] && play) below = '<span class="ct2-say">' + esc(acts[i]) + '</span>';
      var cnt = play && ddz ? '<span class="ct2-cnt' + (s.n <= 2 ? ' warn' : '') + '"><i></i>' + s.n + '</span>' : '';
      return '<div class="ct2-opp' + (on ? ' on' : '') + (!ddz && t.out && t.out[i] ? ' out' : '') + '">'
        + '<div class="ct2-avrow"><div class="ct2-av' + (s.npc ? ' npc' : '') + '"' + (on ? ' data-tm="' + total + '"' : '') + '><span>' + esc((s.name || '?').slice(0, 1)) + '</span></div>' + cnt + '</div>'
        + '<b>' + esc(s.name) + '</b><div class="ct2-tags">' + tags(i) + (d != null && d !== 0 ? '<em class="' + (d > 0 ? 'in' : 'out') + '">' + (d > 0 ? '+' : '') + d + '</em>' : '') + '</div>'
        + '<div class="ct2-below">' + below + '</div></div>';
    };
    // 中间
    var mid = '';
    if (t.state === 'wait') mid = '<div class="ct2-info"><b>' + n + ' / ' + (ddz ? 3 : 5) + '</b><span>底注 ' + t.stake + ' 筐白萝卜 · 入座要 ' + t.stake * ((t.rule || {}).seatMul || 6) + ' 筐 · 茶位费 ' + ((t.rule || {}).fee || 5) + ' 金币/局</span>'
      + '<div class="ct2-rule">' + (ddz ? '叫分抢地主，地主一家对两家农民<br>输赢 = 底注 × 叫分 × 倍数，炸弹、王炸翻倍' : '每人先下底注，轮流跟或加，看过牌的跟注翻倍<br>豹子 > 顺金 > 金花 > 顺子 > 对子 > 单张<br>A 最大、2 最小；顺子 AKQ > A23 > KQJ > … > 234') + '</div></div>';
    else if (done) {
      var my = res(me), win = t.result && t.result.winner != null ? t.result.winner : null;
      mid = '<div class="ct2-result ' + (my > 0 ? 'win' : my < 0 ? 'lose' : '') + '"><b>' + (me < 0 ? '这局结束' : my > 0 ? '赢了 +' + my : my < 0 ? '输了 ' + my : '平') + '</b>'
        + '<span>' + esc((t.log || []).slice(-1)[0] || '') + (win != null && ddz === false ? '' : '') + '</span><em>马上开下一局</em></div>';
    } else if (ddz) {
      mid = '<div class="ct2-info">' + (t.bottom ? '<div class="ct2-bottom"><em>底牌</em>' + cards(t.bottom, 'xs') + '</div>' : '')
        + (t.phase === 'bid' ? '<b>' + (t.bid ? t.bid + ' 分' : '叫地主') + '</b><span>叫的分越高，输赢越大</span>' : '<span class="ct2-mult">' + t.bid + ' 分 × ' + (t.mult || 1) + ' 倍 · 底注 ' + t.stake + '</span>') + '</div>';
    } else mid = '<div class="ct2-info pot"><em>底池</em><b>' + (t.pot || 0) + '</b><span>一注 ' + (t.cur || t.stake) + ' · 看过牌翻倍 · 封顶 ' + t.cap + '</span></div>';
    // 自己
    var meS = me >= 0 ? t.seats[me] : null, mine = t.mine || [], hand = '', myPlay = '';
    if (ddz && t.last && t.last.by === me && play) myPlay = cards(t.last.cards, 'md');
    else if (play && acts[me] && !myTurn) myPlay = '<span class="ct2-say">' + esc(acts[me]) + '</span>';
    if (me >= 0 && t.state !== 'wait') {
      if (mine.length) hand = '<div class="ct2-hand' + (ddz ? ' ddz' : ' zjh') + '" id="ctHand">' + mine.map(function (c) { return card(c, ddz && CT.sel[c] ? 'on' : ''); }).join('') + '</div>';
      else if (!ddz && !done) hand = '<div class="ct2-hand zjh closed" id="ctHand">' + backN(3, '') + (play && !t.out[me] ? '<button class="ct2-peek" data-op="look">点开看牌</button>' : '') + '</div>';
    }
    var meBar = meS ? '<div class="ct2-mebar' + (myTurn ? ' on' : '') + '"><div class="ct2-av sm' + '"' + (myTurn ? ' data-tm="' + total + '"' : '') + '><span>' + esc(meS.name.slice(0, 1)) + '</span></div><b>' + esc(meS.name) + '</b>' + tags(me)
      + (res(me) ? '<em class="' + (res(me) > 0 ? 'in' : 'out') + '">' + (res(me) > 0 ? '+' : '') + res(me) + '</em>' : '')
      + '<span class="ct2-have">' + (meS.have != null ? '萝卜 ' + meS.have : '') + (t.kind && !ddz ? ' · <b>' + t.kind + '</b>' : '') + '</span>'
      + (myTurn ? '<span class="ct2-sec" data-sec>' + secLeft(t) + 's</span>' : '') + '</div>' : '';
    // 按钮
    var btns = '';
    if (t.state === 'wait') {
      btns = t.host ? '<button class="ct2-b go" data-op="fill">' + (ddz ? '请伙计补位，开局' : '请伙计补满') + '</button>' + (ddz ? '' : '<button class="ct2-b go2" data-op="start"' + (n < 2 ? ' disabled' : '') + '>开局 ' + n + ' 人</button>')
        : '<span class="ct2-st">等桌主开局</span>';
      btns += '<button class="ct2-b sm" data-op="leave">离桌</button>';
    } else if (done) btns = '<span class="ct2-st">几秒后自动开下一局</span><button class="ct2-b sm" data-op="leave">离桌</button>';
    else if (myTurn) {
      if (ddz && t.phase === 'bid') btns = [0, 1, 2, 3].map(function (v) { return '<button class="ct2-b' + (v ? ' go' : '') + '" data-bid="' + v + '"' + (v && v <= t.bid ? ' disabled' : '') + '>' + (v ? v + ' 分' : '不叫') + '</button>'; }).join('');
      else if (ddz) btns = '<button class="ct2-b" data-op="pass"' + (t.lead ? ' disabled' : '') + '>不要</button><button class="ct2-b" data-op="hint">提示</button><button class="ct2-b go" data-op="play">出牌</button>';
      else if (CT.cmp) btns = (t.out || []).map(function (o, i) { return !o && i !== me ? '<button class="ct2-b go2" data-cmp="' + i + '">和' + esc(t.seats[i].name) + '比</button>' : ''; }).join('') + '<button class="ct2-b sm" data-op="nocmp">取消</button>';
      else {
        // 萝卜不够跟：按钮直接写「全押比牌」，点了就和还在的每家比（孤注一掷）
        var hv = (t.seats[me] || {}).have, callN = t.cur * (t.seen[me] ? 2 : 1), short = hv != null && hv < callN;
        btns = '<button class="ct2-b warn" data-op="fold">弃牌</button>'
          + (short ? '<button class="ct2-b go" data-op="call">全押 ' + hv + ' 比牌</button>'
            : '<button class="ct2-b" data-op="cmp">比牌</button><button class="ct2-b go2" data-op="raise"' + (t.cur >= t.cap ? ' disabled' : '') + '>加注</button><button class="ct2-b go" data-op="call">跟 ' + callN + '</button>');
      }
    } else if (play) {
      var out = !ddz && t.out && t.out[me];
      btns = '<span class="ct2-st">' + (out ? '你已出局，等这局结束' : '等 ' + esc(t.seats[t.turn].name) + (t.phase === 'bid' ? ' 叫分' : ' 出牌')) + '</span>'
        + (me >= 0 && !out ? '<button class="ct2-b sm" data-op="auto">' + (meS && meS.auto ? '取消托管' : '托管') + '</button>' : '');
    }
    var log = t.log || [];
    var html = '<div class="ct2 ' + (ddz ? 'ddz' : 'zjh') + (play ? ' play' : '') + '" id="ctTable">'
      + '<button class="ct2-tick" data-op="log">' + (log.length ? esc(log[log.length - 1]) : (ddz ? '斗地主' : '炸金花') + ' · 底注 ' + t.stake) + '<i>记录</i></button>'
      + (CT.logOpen ? '<div class="ct2-log">' + (log.length ? log.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') : '<div>还没有记录</div>') + '</div>' : '')
      + '<div class="ct2-opps n' + others.length + '">' + others.map(opp).join('') + '</div>'
      + '<div class="ct2-mid">' + mid + '</div>'
      + '<div class="ct2-myplay">' + myPlay + '</div>'
      + meBar + hand
      + (t.kind && !ddz && mine.length ? '' : '')
      + '</div><div class="ct2-bar' + (myTurn ? ' on' : '') + '">' + btns + '</div>';
    UI.page(html, { title: (ddz ? '斗地主' : '炸金花') + ' · 底注 ' + t.stake, onLeave: stop, game: true });
    var sh = UI.sheet();
    layoutHand(t);
    tickTimers(t);
    bindHand(t);
    sh.querySelectorAll('[data-bid]').forEach(function (b) { b.addEventListener('click', function () { act({ op: 'bid', v: +b.getAttribute('data-bid') }); }); });
    sh.querySelectorAll('[data-cmp]').forEach(function (b) { b.addEventListener('click', function () { CT.cmp = false; act({ op: 'compare', with: +b.getAttribute('data-cmp') }); }); });
    sh.querySelectorAll('[data-op]').forEach(function (b) { b.addEventListener('click', function () {
      var op = b.getAttribute('data-op');
      if (op === 'log') { CT.logOpen = !CT.logOpen; return draw(t); }
      if (op === 'cmp') { var live = (t.out || []).map(function (o, i) { return !o && i !== me ? i : -1; }).filter(function (i) { return i >= 0; }); if (live.length === 1) return act({ op: 'compare', with: live[0] }); CT.cmp = true; return draw(t); }
      if (op === 'nocmp') { CT.cmp = false; return draw(t); }
      if (op === 'play') { var cs = Object.keys(CT.sel).filter(function (c) { return CT.sel[c]; }).map(Number); if (!cs.length) return UI.toast('先点选要出的牌'); return act({ op: 'play', cards: cs }); }
      if (op === 'hint') { CT.sel = {}; var h = hint(t); if (!h) return UI.toast('没有能压的，点不要'); h.forEach(function (c) { CT.sel[c] = true; }); return draw(t); }
      if (op === 'leave' && !confirm('离开这桌？')) return;
      if (op === 'fold' && !confirm('弃牌？下进去的萝卜不退')) return;
      act({ op: op });
    }); });
    schedule(t);
  }
  function schedule(t) { stop(); if (t.state !== 'wait' || t.seats.length) CT.poll = setTimeout(poll, t.state === 'play' && t.turn === t.me ? 2500 : 1500); }
  function secLeft(t) { return Math.max(0, Math.ceil(((t.deadline || 0) - (t.now || Date.now())) / 1000)); }
  // 倒计时：头像外圈按剩余时间走，自己的回合在按钮上方显示秒数
  function tickTimers(t) {
    var sh = UI.sheet(); if (!sh) return;
    var left = secLeft(t);
    sh.querySelectorAll('[data-tm]').forEach(function (el) { el.style.setProperty('--p', Math.max(0, Math.min(1, left / +el.getAttribute('data-tm')))); el.classList.toggle('hurry', left <= 5); });
    var sec = sh.querySelector('[data-sec]'); if (sec) sec.textContent = left + 's';
  }
  // 手牌排版：按屏宽算牌宽和叠放间距；斗地主牌多、一排挤不下就分两排
  function layoutHand(t) {
    var el = $('ctHand'); if (!el) return;
    var cs = el.querySelectorAll('.cx'), n = cs.length; if (!n) return;
    var W = el.clientWidth - 4, ddz = t.game === 'ddz';
    if (!ddz) { var w0 = Math.min(96, (W - 24) / 3); el.style.setProperty('--cw', w0 + 'px'); el.style.setProperty('--step', (w0 + 10) + 'px'); return; }
    var cw = Math.max(44, Math.min(64, W / 6.2)), per = n, step = n > 1 ? (W - cw) / (n - 1) : cw;
    if (step < 26 && n > 8) { per = Math.ceil(n / 2); step = per > 1 ? (W - cw) / (per - 1) : cw; }
    step = Math.min(step, cw * 0.62);
    el.style.setProperty('--cw', cw + 'px');
    el.classList.toggle('two', per < n);
    cs.forEach(function (c, i) { var row = per < n && i >= per ? 1 : 0, col = row ? i - per : i, cnt = row ? n - per : per;
      var off = (W - (cw + step * (cnt - 1))) / 2;
      c.style.left = (off + col * step) + 'px'; c.style.top = row ? 'calc(var(--cw) * .78)' : '0'; c.style.zIndex = i + 1; });
  }
  // 选牌：点一下选/取消；按住在牌上划过去连选
  function bindHand(t) {
    var el = $('ctHand'); if (!el || t.game !== 'ddz') return;
    var mode = null, seen = {};
    var at = function (e) { var x = document.elementFromPoint(e.clientX, e.clientY); return x && x.closest ? x.closest('#ctHand .cx') : null; };
    var touch = function (c) { if (!c) return; var k = +c.getAttribute('data-c'); if (seen[k]) return; seen[k] = 1; if (mode == null) mode = !CT.sel[k]; CT.sel[k] = mode; c.classList.toggle('on', !!mode); };
    el.addEventListener('pointerdown', function (e) { e.preventDefault(); CT.drag = true; mode = null; seen = {}; touch(at(e)); });
    el.addEventListener('pointermove', function (e) { if (CT.drag) touch(at(e)); });
    var end = function () { if (!CT.drag) return; CT.drag = false; CT.key = null; };
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { el.addEventListener(ev, end); });
  }
  // 提示：前端也算一遍最小能压的牌（和服务器同一套牌型），只是帮着选，出牌还是服务器判
  function hint(t) {
    var hand = t.mine || [], by = {};
    hand.forEach(function (c) { var r = rankOf(c); (by[r] = by[r] || []).push(c); });
    var ranks = Object.keys(by).map(Number).sort(function (a, b) { return a - b; });
    if (t.lead || !t.last) return [hand[0]];
    var L = t.last, need = L.cards.length, lr = rankOf(L.cards.slice().sort(function (a, b) { return rankOf(a) - rankOf(b); })[0]);
    var cnt = {}; L.cards.forEach(function (c) { var r = rankOf(c); cnt[r] = (cnt[r] || 0) + 1; });
    var mainR = Math.max.apply(null, Object.keys(cnt).filter(function (r) { return cnt[r] === Math.max.apply(null, Object.values(cnt)); }).map(Number));
    if (L.t === 'single' || L.t === 'pair' || L.t === 'triple') {
      var k = need; for (var i = 0; i < ranks.length; i++) if (ranks[i] > mainR && by[ranks[i]].length >= k && by[ranks[i]].length < 4) return by[ranks[i]].slice(0, k);
    }
    for (i = 0; i < ranks.length; i++) if (by[ranks[i]].length === 4 && (L.t !== 'bomb' || ranks[i] > mainR) && L.t !== 'rocket') return by[ranks[i]];
    if (by[16] && by[17]) return [by[16][0], by[17][0]];
    void lr; return null;
  }

  /* ================= 邮局 ================= */
  // 邮局：上面是街坊来信（今天要办的事），下面三行入口：寄东西、收到的包裹、人情簿
  var LT = { r: null };
  function npcAv(n) { return '<i class="lt-av">' + esc(String(n || '').slice(0, 1)) + '</i>'; }
  function dueText(ms) { if (ms <= 0) return '已过期'; var h = Math.floor(ms / 3600000); return h < 24 ? '今天内' : h < 48 ? '明天前' : Math.ceil(ms / 86400000) + ' 天内'; }
  function letterCard(l) {
    var short = (l.want || []).filter(function (w) { return w.have < w.n; });
    var wants = l.want ? '<div class="lt-want">' + l.want.map(function (w) {
      var ok = w.have >= w.n;
      return '<span class="' + (ok ? 'ok' : '') + '">' + K.ic(w.k) + '<b>' + esc(itemName(w.k)) + ' ' + w.n + ' ' + bu(w.k) + '</b><em>' + (l.state === 'open' ? (ok ? '够了' : '有 ' + w.have) : '') + '</em></span>';
    }).join('') + '</div>' : '';
    var reward = l.state === 'done' ? (l.pay ? '收了 ' + l.pay + ' 金币' : '办完了') : l.want ? '给 ' + l.pay + ' 金币 · 人情 +1' : (l.gift ? l.gift + ' · 人情' : '');
    var btn = l.state !== 'open' ? '' : l.want
      ? '<button class="lt-go' + (short.length ? ' short' : '') + '" data-lt="' + l.id + '">' + (short.length ? '还差 ' + short.map(function (w) { return (w.n - w.have) + bu(w.k) + itemName(w.k); }).join('、') : '送去') + '</button>'
      : '<button class="lt-go gift" data-lt="' + l.id + '">' + esc(l.act || '收下') + '</button>';
    return '<div class="lt-card ' + l.state + (l.chain ? ' chain' : '') + '">'
      + '<div class="lt-h">' + npcAv(l.npc) + '<span><b>' + esc(l.npc) + '</b><em>' + (l.chain ? esc(l.title) + ' · 第 ' + (l.step + 1) + '/' + l.steps + ' 封' : '来信') + '</em></span>'
      + '<i class="lt-due">' + (l.state === 'open' ? dueText(l.left) : l.state === 'done' ? '办完了' : '过期了') + '</i></div>'
      + '<p class="lt-text">' + esc(l.text) + '</p>' + wants
      + (l.note ? '<p class="lt-note">' + esc(l.note) + '</p>' : '')
      + '<div class="lt-f"><span class="lt-pay">' + reward + '</span>' + btn + '</div></div>';
  }
  function openPost() {
    var draw = function (r) {
      LT.r = r;
      var open = (r.list || []).filter(function (l) { return l.state === 'open'; }), done = (r.list || []).filter(function (l) { return l.state !== 'open'; });
      var mail = ((D().lm || {}).mail) || 0;
      var html = '<div class="lt-top" id="ltTop">' + K.ic('transfer') + '<span><b>街坊来信</b><em>' + (open.length ? '有 ' + open.length + ' 封等你办，按时送到给钱、攒人情' : '今天的信都办完了，明天还有') + '</em></span></div>'
        + (open.length ? '<div class="lt-list">' + open.map(letterCard).join('') + '</div>' : '<div class="tl-empty">都办完了。明天邮差还会送信来</div>')
        + '<div class="acct-group gm-menu">'
        + menuRow('send', 'transfer', '#e3eef2', '寄东西', '把货寄给街坊')
        + menuRow('inbox', 'cargo', '#f1e6cf', '收到的包裹', mail ? mail + ' 件新的' : '')
        + menuRow('rq', 'people', '#fbe9c8', '人情簿', r.chain ? esc(r.chain.title) + ' 进行中' : '')
        + (done.length ? menuRow('done', 'scroll', '#ece6dc', '办完的信', done.length + ' 封') : '')
        + '</div>';
      UI.page(html, { title: '邮局' });
      bindLetters();
      UI.sheet().querySelectorAll('[data-gm]').forEach(function (b) { b.addEventListener('click', function () { postSub(b.getAttribute('data-gm')); }); });
    };
    // 有上次的先画出来，后台取最新的；变了、且还停在邮局页才重画
    var had = LT.r;
    if (had) draw(had);
    UI.api('/api/lm/letters').then(function (r) {
      if (!had) return draw(r);
      if (onPage('ltTop') && JSON.stringify(r.list) !== JSON.stringify(had.list)) draw(r); else LT.r = r;
    }).catch(function (e) { if (!had) err(e); });
  }
  function bindLetters() {
    UI.sheet().querySelectorAll('[data-lt]').forEach(function (b) { b.addEventListener('click', function () {
      if (b.classList.contains('short')) return UI.toast('仓库里的货不够。可以去种、去作坊做，或者去集市找街坊买');
      b.disabled = true;
      UI.api('/api/lm/letters', { id: b.getAttribute('data-lt') }, 'POST').then(function (x) {
        if (x.town) UI.render(x.town);
        UI.toast(x.msg);
        if (LT.r) LT.r.list = x.list;
        openPost();
      }).catch(function (e) { b.disabled = false; err(e); });
    }); });
  }
  function postSub(kind) {
    var back = { back: function () { openPost(); } };
    if (kind === 'done') {
      var done = ((LT.r || {}).list || []).filter(function (l) { return l.state !== 'open'; });
      UI.page('<div class="lt-list">' + done.map(letterCard).join('') + '</div>', Object.assign({ title: '办完的信' }, back));
      return;
    }
    if (kind === 'rq') {
      var r = LT.r || {}, st = { ok: '做成了', miss: '没赶上', on: '进行中', '': '还没来' };
      UI.page('<h4 class="pay-s">街坊的故事</h4><div class="acct-group">' + (r.stories || []).map(function (x) {
          return '<div class="acct-row"><i class="acct-ic gm-ic lt-av">' + esc(x.npc.slice(0, 1)) + '</i><span class="acct-l">' + esc(x.title) + '</span><span class="acct-v' + (x.state === 'on' ? ' warn' : '') + '">' + st[x.state || ''] + '</span></div>';
        }).join('') + '</div>'
        + '<h4 class="pay-s">人情</h4>' + ((r.rq || []).length ? '<div class="acct-group">' + r.rq.map(function (x) {
          return '<div class="acct-row"><i class="acct-ic gm-ic lt-av">' + esc(x.npc.slice(0, 1)) + '</i><span class="acct-l">' + esc(x.npc) + '</span><span class="acct-v">人情 ' + x.n + ' · 来信按行情 ' + x.mult + ' 倍给</span></div>';
        }).join('') + '</div>' : '<div class="tl-empty">还没给街坊帮过忙</div>')
        + '<p class="sub keep">帮一次忙人情 +1，故事最后一封 +2。人情越多，这位街坊来信给的钱越多（最多 1.6 倍行情）。</p>', Object.assign({ title: '人情簿' }, back));
      return;
    }
    UI.cached('/api/lm/mail', function (r) {
      var bag = D().bag || {}, items = Object.keys(bag).filter(function (k) { return bag[k] > 0; }), R = r.rule || {};
      if (kind === 'inbox') {
        UI.page((r.inbox || []).length ? '<div class="t2-list">' + r.inbox.map(function (m) {
          return '<div class="t2-row">' + K.ic(m.item) + '<span><b>' + esc(m.from) + ' 寄来 ' + m.n + ' ' + bu(m.item) + esc(itemName(m.item)) + '</b><em>' + (m.note ? esc(m.note) + ' · ' : '') + UI.span(Date.now() - m.at) + '前</em></span></div>';
        }).join('') + '</div>' : K.empty('还没收到过', ''), Object.assign({ title: '收到的包裹' }, back));
        return;
      }
      var html = '<p class="sub keep">把仓库里的货寄给街坊，马上到。每件邮费 ' + R.fee + ' 金币，今天寄了 ' + r.sent + '/' + R.perDay + ' 件。</p>'
        + (items.length && r.to.length ? '<label class="fl">寄给谁</label><select class="fi" id="pmTo">' + r.to.map(function (u) { return '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>'; }).join('') + '</select>'
          + '<label class="fl">寄什么</label><select class="fi" id="pmI">' + items.map(function (k) { return '<option value="' + k + '">' + esc(itemName(k)) + '（有 ' + bag[k] + ' ' + bu(k) + '）</option>'; }).join('') + '</select>'
          + '<label class="fl">几件</label><input class="fi" id="pmN" type="number" min="1" value="1" inputmode="numeric">'
          + '<label class="fl">附言 <small>可不填</small></label><input class="fi" id="pmNote" maxlength="' + (R.note || 30) + '" placeholder="比如：自家种的，尝尝">'
          + '<button class="pri pg-cta" id="pmGo">' + K.ic('transfer') + ' 寄出去</button>'
          : '<p class="sub">' + (items.length ? '镇上还没有别人' : '仓库是空的') + '</p>');
      UI.page(html, Object.assign({ title: '寄东西' }, back));
      bind('pmGo', function () {
        var n = Math.floor(Number($('pmN').value) || 0); if (n < 1) return UI.toast('至少 1 件');
        UI.api('/api/lm/mail', { to: $('pmTo').value, item: $('pmI').value, n: n, note: $('pmNote').value }, 'POST').then(function (x) { if (x.town) UI.render(x.town); UI.toast(x.msg); openPost(); }).catch(err);
      });
    }).catch(err);
  }

  /* ================= 集市事件：摆摊、逛摊、排行 ================= */
  var FA = { r: null };
  function hoursLeft(ms) { if (ms <= 0) return '收市了'; var h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000); return h ? h + ' 小时 ' + m + ' 分' : m + ' 分钟'; }
  function fairHead(c) {
    var now = Date.now();
    return '<div class="fa-top"><span class="fa-badge">' + esc(c.name.slice(0, 2)) + '</span><span><b>' + esc(c.name) + '</b><em>' + esc(c.text) + '</em></span></div>'
      + '<div class="bz-stats"><div><em>' + (c.on ? '离收市' : '离开市') + '</em><b>' + hoursLeft(c.on ? c.end - now : c.start - now) + '</b></div><div><em>摊位</em><b>' + c.stalls.length + ' 个</b></div><div><em>我卖了 / 买了</em><b>' + c.mine.sold + ' / ' + c.mine.bought + '</b></div></div>'
      + (c.items ? '<div class="fa-theme">游客专找：' + c.items.map(function (k) { return '<span>' + K.ic(k) + esc(itemName(k)) + '</span>'; }).join('') + '</div>' : '');
  }
  function stallCard(st, canBuy) {
    return '<div class="fa-stall' + (st.me ? ' me' : '') + '"><div class="fa-sh">' + npcAv(st.name) + '<b>' + esc(st.name) + (st.me ? ' 的摊（我）' : ' 的摊') + '</b></div>'
      + st.lines.map(function (l) {
        return '<div class="fa-line">' + K.ic(l.k) + '<span><b>' + esc(itemName(l.k)) + (l.theme ? '<i class="fa-hot">抢手</i>' : '') + '</b><em>剩 ' + l.n + ' ' + bu(l.k) + ' · 行情 ' + l.ref + '</em></span>'
          + '<strong>' + l.price + '<small>/' + bu(l.k) + '</small></strong>'
          + (st.me ? '<button class="fa-b alt" data-ftake="' + l.id + '">收回</button>'
            : canBuy ? '<button class="fa-b" data-fbuy="' + st.uid + ':' + l.id + ':1">买 1</button>' + (l.n > 1 ? '<button class="fa-b alt" data-fbuy="' + st.uid + ':' + l.id + ':' + l.n + '">全买</button>' : '') : '')
          + '</div>';
      }).join('') + '</div>';
  }
  function openFair() {
    var draw = function (r) {
      FA.r = r;
      var c = r.cur, html;
      if (!c) {
        var nx = (r.info || {}).next;
        html = '<div class="fa-top"><span class="fa-badge">集市</span><span><b>今天没有集市</b><em>' + (nx ? '下一场：' + esc(nx.name) + '，' + (nx.days === 1 ? '明天' : nx.days + ' 天后') + ' ' + new Date(nx.start + 8 * 3600000).getUTCHours() + ' 点开市' : '过两天再来') + '</em></span></div>'
          + '<div class="acct-group gm-menu">' + menuRow('rank', 'trophy', '#fbe9c8', '上一场排行', r.last ? esc(r.last.name) : '还没办过') + menuRow('rule', 'guide', '#e8eef0', '怎么玩', '') + '</div>';
      } else {
        var others = c.stalls.filter(function (s) { return !s.me; }), mine = c.stalls.find(function (s) { return s.me; });
        html = fairHead(c)
          + '<h4 class="pay-s">逛摊</h4>' + (others.length ? '<div class="fa-list">' + others.map(function (s) { return stallCard(s, c.on); }).join('') + '</div>'
            : '<div class="tl-empty">' + (c.on ? '还没有街坊摆摊，你先摆一个，游客也会来买' : '还没开市') + '</div>')
          + '<div class="acct-group gm-menu">'
          + menuRow('stall', 'market', '#fde3d6', '我的摊', mine ? mine.lines.length + ' 样在卖' : (c.on ? '还没摆' : ''))
          + menuRow('rank', 'trophy', '#fbe9c8', '排行和奖励', '摊主榜 · 逛摊榜')
          + menuRow('rule', 'guide', '#e8eef0', '怎么玩', '')
          + '</div>';
      }
      UI.page(html, { title: '集市' });
      var sh = UI.sheet();
      sh.querySelectorAll('[data-gm]').forEach(function (b) { b.addEventListener('click', function () { fairSub(b.getAttribute('data-gm')); }); });
      bindFair(sh);
    };
    var had = FA.r;
    if (had) draw(had);
    UI.api('/api/fair').then(function (r) { if (!had || onPage('faTopMark') || UI.sheet().querySelector('.fa-top')) draw(r); }).catch(function (e) { if (!had) err(e); });
  }
  function fairAct(body, after) {
    return UI.api('/api/fair', body, 'POST').then(function (x) {
      if (x.town) UI.render(x.town);
      UI.toast(x.msg);
      if (FA.r) FA.r.cur = x.cur;
      (after || openFair)();
    }).catch(err);
  }
  function bindFair(sh) {
    sh.querySelectorAll('[data-fbuy]').forEach(function (b) { b.addEventListener('click', function () { var a = b.getAttribute('data-fbuy').split(':'); b.disabled = true; fairAct({ op: 'buy', uid: a[0], id: a[1], n: +a[2] }); }); });
    sh.querySelectorAll('[data-ftake]').forEach(function (b) { b.addEventListener('click', function () { b.disabled = true; fairAct({ op: 'take', id: b.getAttribute('data-ftake') }, function () { fairSub('stall'); }); }); });
  }
  function fairSub(kind) {
    var r = FA.r || {}, c = r.cur, back = { back: function () { openFair(); } };
    if (kind === 'rule') {
      var R = r.rule || {};
      UI.page('<div class="gm-rule"><h4>' + K.ic('market') + ' 什么时候</h4><p>隔一两天镇上办一场：逢集、月季花会、美食节、丰收集、渔获节。当天 ' + (R.open || 9) + ' 点到 ' + (R.close || 21) + ' 点，地图左上角会出现横幅。</p>'
        + '<h4>' + K.ic('sell') + ' 摆摊</h4><p>从仓库拿货、自己定价摆出来，一个摊最多 ' + (R.lines || 4) + ' 样。街坊能直接买，游客从开市到收市一直有人来，每 5 分钟逛一轮：主题货出价到行情 1.3 倍，别的 1.1 倍。游客会货比三家，价越低于行情越容易被挑中。收市没卖完的自动退回仓库。</p>'
        + '<h4>' + K.ic('buy') + ' 逛摊</h4><p>街坊的摊上直接买，成交抽 5% 摊位费进金库。</p>'
        + '<h4>' + K.ic('trophy') + ' 排行和奖励</h4><p>摊主榜按卖了多少钱，逛摊榜按在街坊摊上买了多少钱（同一个摊主那里最多算 3000，多逛几家才冲得上去）。收市发奖：逛摊榜前三 6000 / 4000 / 2500 金币 + 3 / 2 / 1 张福签券；摊主榜前三 2500 / 1500 / 800 金币 + 2 / 1 / 1 张；没上榜但卖过、买过的人都有参与奖。</p></div>', Object.assign({ title: '怎么玩' }, back));
      return;
    }
    if (kind === 'rank') {
      var drawR = function () {
        var src = c ? { today: c.sellers, all: c.buyers } : r.last ? { today: r.last.sellers.map(function (x, i) { return { i: i + 1, name: x.name, v: x.v, me: x.me }; }), all: r.last.buyers.map(function (x, i) { return { i: i + 1, name: x.name, v: x.v, me: x.me }; }) } : { today: [], all: [] };
        var html = '<div id="faRank">' + rankBlock('fair', src, '', function (x) { return x.v + '<em>金币</em>'; }) + '</div>'
          + '<p class="sub keep">' + (c ? '左边摊主榜（卖了多少），右边逛摊榜（在街坊摊上买了多少）。收市时前三名发奖。' : (r.last ? '上一场「' + esc(r.last.name) + '」的结果：' + r.last.stalls + ' 个摊成交 ' + r.last.deals + ' 单。' : '')) + '</p>';
        UI.page(html, Object.assign({ title: c ? '排行和奖励' : '上一场排行' }, back));
        var tabs = UI.sheet().querySelectorAll('[data-rkk="fair"] [data-rkt]');
        if (tabs[0]) tabs[0].textContent = '摊主榜'; if (tabs[1]) tabs[1].textContent = '逛摊榜';
        bindRank(UI.sheet(), 'fair', drawR);
      };
      drawR();
      return;
    }
    // 我的摊：在卖的 + 再摆一样
    if (!c) return openFair();
    var mine = c.stalls.find(function (s) { return s.me; }), bag = D().bag || {}, items = Object.keys(bag).filter(function (k) { return bag[k] > 0 && ['fert', 'tobacco', 'smokes'].indexOf(k) < 0; });
    var html = (mine ? stallCard(mine, false) : '<div class="tl-empty">摊上还空着</div>')
      + (c.on ? (items.length && (!mine || mine.lines.length < 4)
        ? '<h4 class="pay-s">摆一样上去</h4><label class="fl">摆什么</label><select class="fi" id="faK">' + items.map(function (k) { return '<option value="' + k + '">' + esc(itemName(k)) + '（有 ' + bag[k] + ' ' + bu(k) + '）' + (c.items && c.items.indexOf(k) >= 0 ? ' · 抢手' : '') + '</option>'; }).join('') + '</select>'
          + '<div class="t2-two"><div><label class="fl">几' + '份</label><input class="fi" id="faN" type="number" min="1" inputmode="numeric"></div><div><label class="fl">单价</label><input class="fi" id="faP" type="number" min="1" inputmode="numeric"></div></div>'
          + '<p class="sub keep" id="faHint"></p><button class="pri pg-cta" id="faPut">摆上去</button>'
        : '<div class="tl-empty">' + (items.length ? '一个摊最多 4 样' : '仓库是空的') + '</div>') : '<div class="tl-empty">还没开市，' + new Date(c.start + 8 * 3600000).getUTCHours() + ' 点开</div>');
    UI.page(html, Object.assign({ title: '我的摊' }, back));
    bindFair(UI.sheet());
    var sel = $('faK');
    var hint = function () {
      if (!sel) return;
      var k = sel.value, ref = Math.round((((window.TownEcon && TownEcon.price) ? TownEcon.price(k) : 0)) || 0), theme = c.items ? c.items.indexOf(k) >= 0 : true, cap = c.items ? (theme ? 1.3 : 1.1) : 1.15;
      $('faN').value = bag[k] || 1;
      if (ref) $('faP').value = Math.max(1, Math.floor(ref * cap));
      $('faHint').textContent = ref ? '行情 ' + ref + '。游客最多出到 ' + Math.floor(ref * cap) + '（' + (theme ? (c.items ? '抢手货 1.3 倍' : '逢集 1.15 倍') : '1.1 倍') + '）；定高了只有街坊会买' : '';
    };
    if (sel) { sel.addEventListener('change', hint); hint(); }
    bind('faPut', function () { fairAct({ op: 'put', k: sel.value, n: Math.floor(Number($('faN').value) || 0), price: Math.floor(Number($('faP').value) || 0) }, function () { fairSub('stall'); }); });
  }

  /* ================= 我的地：一眼找到某块地 ================= */
  var MF = 'all';
  function myPlots() {
    var d = D(), me = UI.me(), seen = {}, out = [];
    (d.plots || []).forEach(function (p) {
      if (!p || p.owner !== me) return;
      var x = p.ax != null ? p.ax : p.x, y = p.ay != null ? p.ay : p.y, k = x + ',' + y;
      if (seen[k]) return; seen[k] = 1;
      out.push(UI.plotAt(x, y) || p);
    });
    return out;
  }
  function openMine() {
    var all = myPlots(), now = Date.now();
    if (!all.length) return UI.toast('还没有地，点空地买一块');
    var tag = function (p) {
      if (p.kind === 'shop') return (p.pending || 0) >= 1 ? 'due' : 'shop';
      if (p.crop) return p.ready || (p.readyAt && p.readyAt <= now) ? 'due' : 'grow';
      return 'idle';
    };
    var F = [['all', '全部'], ['due', '待收'], ['shop', '房子'], ['grow', '在长'], ['idle', '空着']];
    var cnt = {}; all.forEach(function (p) { var g = tag(p); cnt[g] = (cnt[g] || 0) + 1; if (g === 'due' && p.kind === 'shop') cnt.shop = (cnt.shop || 0) + 1; });
    cnt.all = all.length;
    var list = all.filter(function (p) { var g = tag(p); return MF === 'all' || g === MF || (MF === 'shop' && p.kind === 'shop'); });
    list.sort(function (a, b) { return (tag(a) === 'due' ? 0 : 1) - (tag(b) === 'due' ? 0 : 1) || (a.y - b.y) || (a.x - b.x); });
    var html = '<div class="lm-tabs">' + F.map(function (f) { return '<button data-mf="' + f[0] + '" class="' + (MF === f[0] ? 'on' : '') + '">' + f[1] + ' ' + (cnt[f[0]] || 0) + '</button>'; }).join('') + '</div>'
      + (list.length ? '<div class="t2-list">' + list.map(function (p) {
        var g = tag(p), name = p.title || (p.kind === 'shop' ? p.name : p.crop ? p.name : '空地');
        var st = g === 'due' ? (p.kind === 'shop' ? '待收 ' + gold(Math.floor(p.pending)) : '熟了') : g === 'grow' ? '还差 ' + UI.span(Math.max(0, p.readyAt - now)) : g === 'idle' ? '空着' : '';
        return '<button class="t2-row mf-row" data-mx="' + (p.ax != null ? p.ax : p.x) + '" data-my="' + (p.ay != null ? p.ay : p.y) + '">' + K.ic(p.shop || p.crop || (p.terrain === 'hill' ? 'hill' : 'soil'))
          + '<span><b>' + esc(name) + '</b><em>' + esc(UI.place(p)) + ' · ' + (p.n || 1) + ' 格' + (st ? ' · ' + st : '') + '</em></span>' + (g === 'due' ? '<i class="mf-dot"></i>' : '') + '<b class="bz-go">›</b></button>';
      }).join('') + '</div>' : K.empty('这一类没有', ''));
    UI.page(html, { title: '我的地 · ' + all.length + ' 块' });
    UI.sheet().querySelectorAll('[data-mf]').forEach(function (b) { b.addEventListener('click', function () { MF = b.getAttribute('data-mf'); openMine(); }); });
    UI.sheet().querySelectorAll('[data-mx]').forEach(function (b) { b.addEventListener('click', function () {
      var p = UI.plotAt(+b.getAttribute('data-mx'), +b.getAttribute('data-my'));
      UI.close(); if (p) UI.focus(p);
    }); });
  }

  window.TownGames = { fish: openFish, tea: openTea, post: openPost, mine: openMine, letters: openPost, fair: openFair };
})();
