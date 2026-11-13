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
  function openFish(last) {
    var L = (D().lm || {}).fish || { today: 0, basket: 0, log: {}, kinds: [] }, R = (((D().lm || {}).rule) || {}).fish || { bait: 3, basket: 10 };
    var log = L.log || {}, kinds = (L.kinds || []).filter(function (x) { return x.k !== 'shoe'; });
    var card = '';
    if (last) card = last.got
      ? '<div class="fs-card' + (last.best ? ' best' : '') + (last.k === 'big' ? ' big' : '') + '">' + K.ic('fish') + '<span><b>' + esc(last.fish) + '</b><em>' + (last.jin ? last.jin + ' 斤' : '白忙一场') + (last.best ? ' · 新纪录' : '') + '</em></span>'
        + (last.full ? '<i>鱼篓满了，换了一筐鲜鱼</i>' : '') + '</div>'
      : '<div class="fs-card miss">' + K.ic('fish') + '<span><b>' + (last.why === 'snap' ? '断线了' : '鱼跑了') + '</b><em>' + (last.why === 'snap' ? '拉力别冲到红线，鱼冲的时候先松手' : last.why === 'miss' ? '浮漂一沉就要提竿，别等太久' : '下一竿再来') + '</em></span></div>';
    var book = kinds.length ? '<h4 class="pay-s">鱼谱</h4><div class="fs-book">' + kinds.map(function (x) {
      var g = log[x.k];
      return '<div class="' + (g ? 'on' : '') + '"><b>' + (g ? esc(x.name) : '？？') + '</b><em>' + (g ? g.n + ' 条 · 最大 ' + g.max + ' 斤' : '还没钓到') + '</em></div>';
    }).join('') + '</div>' : '';
    var html = '<div class="fs-scene" id="fsScene"><div class="fs-sky"></div><div class="fs-water"><i class="fs-wave a"></i><i class="fs-wave b"></i></div>'
      + '<div class="fs-line" id="fsLine"></div><div class="fs-bob" id="fsBob"><i></i></div><div class="fs-ripple" id="fsRip"></div>'
      + '<div class="fs-tip" id="fsTip">' + (last ? '再来一竿？' : '抛竿，等浮漂往下一沉就提竿') + '</div></div>'
      + '<div class="fs-meters" id="fsMeters" hidden><div><em>拉力</em><span class="fs-bar t"><i id="fsTen"></i><b></b></span></div><div><em>收线</em><span class="fs-bar p"><i id="fsPro"></i></span></div></div>'
      + card
      + '<div class="bz-stats"><div><em>今天钓了</em><b id="fsLeft">' + (L.today || 0) + ' 竿</b></div><div><em>鱼篓</em><b id="fsBasket">' + L.basket + ' / ' + R.basket + ' 斤</b></div><div><em>鱼饵</em><b>' + R.bait + ' 金币</b></div></div>'
      + '<button class="pri pg-cta fs-btn" id="fsGo">' + K.ic('fish') + (last ? ' 再来一竿' : ' 抛竿') + '</button>'
      + book
      + '<p class="sub keep">咬钩后按住「收线」往回拉，拉力到红线会断线；鱼猛冲时先松一松。鱼篓攒满 ' + R.basket + ' 斤换一筐鲜鱼进仓库。</p>';
    UI.page(html, { title: '丹江钓鱼', onLeave: function () { var f = stopFish(); if (f && f.tok && f.stage !== 'wait') UI.api('/api/lm/fish', { op: 'land', tok: f.tok, ok: false, why: 'leave' }, 'POST').catch(function () {}); } });
    bind('fsGo', onBtn);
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
  var CT = { id: null, sel: {}, poll: 0, busy: false };
  var SUIT = ['♠', '♥', '♣', '♦'];
  function rankOf(c) { return c >= 52 ? 16 + (c - 52) : 3 + Math.floor(c / 4); }
  function cardHTML(c, sel, small) {
    var r = rankOf(c), red = c >= 52 ? c === 53 : (c % 4 === 1 || c % 4 === 3);
    var face = c === 52 ? '小王' : c === 53 ? '大王' : ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2' })[r] || String(r);
    return '<button type="button" class="cd' + (red ? ' red' : '') + (c >= 52 ? ' jk' : '') + (sel ? ' on' : '') + (small ? ' sm' : '') + '" data-c="' + c + '"><b>' + face + '</b>' + (c < 52 ? '<i>' + SUIT[c % 4] + '</i>' : '') + '</button>';
  }
  function backs(n) { var h = ''; for (var i = 0; i < Math.min(n, 3); i++) h += '<span class="cd back sm"></span>'; return h; }
  function stop() { clearTimeout(CT.poll); CT.poll = 0; }
  function openTea() {
    stop();
    UI.api('/api/cards').then(function (r) { if (r.at) { CT.id = r.at; return openTable(); } lobby(r); }).catch(err);
  }
  function lobby(r) {
    var have = (D().bag || {}).radish || 0, R = r.rule || {}, day = r.day || {}, mul = R.seatMul || 6;
    var list = (r.tables || []).filter(function (t) { return t.state === 'wait' || t.in; });
    var html = '<h3>' + K.ic('people') + ' 茶馆</h3>'
      + '<p class="sub keep">用白萝卜当筹码，底注随意定。坐满开打，缺人桌主可以请茶馆伙计补位。每局茶位费 ' + R.fee + ' 金币。</p>'
      + '<h4 class="pay-s">等人的桌</h4>' + (list.length ? '<div class="t2-list">' + list.map(function (t) {
        return '<div class="t2-row">' + K.ic(t.item) + '<span><b>' + (t.game === 'ddz' ? '斗地主' : '炸金花') + ' · ' + esc(t.host) + '的桌</b><em>' + esc(t.itemName) + ' 底注 ' + t.stake + ' ' + bu(t.item) + ' · ' + t.seats + '/' + t.max + ' 人</em></span>'
          + '<button class="t2-btn" data-jn="' + t.id + '">' + (t.in ? '回桌' : '入座') + '</button></div>';
      }).join('') + '</div>' : K.empty('还没人开桌', '自己开一桌，等街坊来'))
      + '<h4 class="pay-s">开一桌</h4>'
      + (have >= mul ? '<label class="fl">玩什么</label><select class="fi" id="ctG"><option value="ddz">斗地主（3 人）</option><option value="zjh">炸金花（2~5 人）</option></select>'
        + '<label class="fl">底注（筐白萝卜）</label><input class="fi" id="ctS" type="number" min="1" max="' + Math.floor(have / mul) + '" value="1" inputmode="numeric">'
        + '<p class="sub keep">仓库有 ' + have + ' 筐白萝卜，入座要有 ' + mul + ' 倍底注，最多开 ' + Math.floor(have / mul) + ' 筐的桌。今天输赢：' + ((day.net || 0) >= 0 ? '+' : '') + (day.net || 0) + ' 筐</p>'
        + '<button class="pri pg-cta" id="ctNew">' + K.ic('people') + ' 开桌</button>'
        : '<p class="sub">入座至少要 ' + mul + ' 筐白萝卜，仓库只有 ' + have + ' 筐。先去种点或去集市买</p>');
    UI.page(html, { title: '茶馆', onLeave: stop });
    UI.sheet().querySelectorAll('[data-jn]').forEach(function (b) { b.addEventListener('click', function () { act({ op: 'join', id: b.getAttribute('data-jn') }, b.getAttribute('data-jn')); }); });
    bind('ctNew', function () { act({ op: 'create', game: $('ctG').value, item: 'radish', stake: Number($('ctS').value) }); });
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
      draw(r.table);
    }).catch(function (e) {
      if (e && e.status === 404) { CT.id = null; UI.toast('这桌散了'); return openTea(); }
      if (onPage('ctTable')) CT.poll = setTimeout(poll, 3000);
    });
  }
  function draw(t) {
    if (!t) return;
    var top = UI.sheet() && UI.sheet().classList.contains('bz-page') && $('ctTable') ? UI.sheet().scrollTop : 0;
    var me = t.me, n = t.seats.length, ddz = t.game === 'ddz', play = t.state === 'play', myTurn = play && t.turn === me;
    var left = Math.max(0, Math.ceil(((t.deadline || 0) - (t.now || Date.now())) / 1000));
    // 座位：自己在下面，其他人按顺序排一圈
    var others = []; for (var k = 1; k < n; k++) others.push((me + k) % n);
    var seatHTML = function (i) {
      var s = t.seats[i], role = ddz && t.lord === i ? '<i class="ct-role lord">地主</i>' : ddz && t.lord >= 0 ? '<i class="ct-role">农民</i>' : '';
      var st = !ddz && t.out && t.out[i] ? '<i class="ct-role out">出局</i>' : !ddz && t.seen && t.seen[i] ? '<i class="ct-role">看过</i>' : '';
      var res = t.result ? (t.result.rows.find(function (x) { return x.i === i; }) || {}).d : null;
      var reveal = t.reveal && t.reveal[i] && (!ddz || t.state === 'done') ? '<div class="ct-rev">' + t.reveal[i].map(function (c) { return cardHTML(c, false, true); }).join('') + (t.kinds ? '<em>' + t.kinds[i] + '</em>' : '') + '</div>'
        : t.shown && t.shown[i] ? '<div class="ct-rev">' + t.shown[i].map(function (c) { return cardHTML(c, false, true); }).join('') + '</div>' : '';
      return '<div class="ct-seat' + (play && t.turn === i ? ' turn' : '') + '"><b>' + (s.npc ? '🍵 ' : '') + esc(s.name) + role + st + (s.auto ? '<i class="ct-role">托管</i>' : '') + '</b>'
        + '<span>' + (play ? (ddz ? s.n + ' 张' : '') + (play && t.turn === i ? ' · ' + left + ' 秒' : '') : s.have != null ? '有 ' + s.have : '') + (res != null && res !== 0 ? ' <em class="' + (res > 0 ? 'in' : 'out') + '">' + (res > 0 ? '+' : '') + res + '</em>' : '') + '</span>'
        + (play && !t.reveal ? '<div class="ct-backs">' + backs(ddz ? s.n : 3) + '</div>' : '') + reveal + '</div>';
    };
    var center = '';
    if (t.state === 'wait') center = '<div class="ct-wait">等人入座 · ' + n + '/' + (ddz ? 3 : 5) + '</div>';
    else if (ddz) {
      center = (t.bottom ? '<div class="ct-bottom"><em>底牌</em>' + t.bottom.map(function (c) { return cardHTML(c, false, true); }).join('') + '</div>' : '')
        + (t.last ? '<div class="ct-last"><em>' + esc(t.seats[t.last.by].name) + '</em>' + t.last.cards.map(function (c) { return cardHTML(c, false, true); }).join('') + '</div>' : '<div class="ct-wait">' + (t.phase === 'bid' ? '叫分中 · 现在 ' + (t.bid || 0) + ' 分' : '新一轮') + '</div>')
        + '<div class="ct-mult">' + (t.bid ? t.bid + ' 分 ' : '') + '×' + (t.mult || 1) + '</div>';
    } else center = '<div class="ct-pot"><em>底池</em><b>' + (t.pot || 0) + '</b><span>' + esc(t.itemName) + ' · 现在一注 ' + (t.cur || t.stake) + '（看过牌的翻倍，封顶 ' + t.cap + '）</span></div>';
    var mine = t.mine || [], hand = '';
    if (me >= 0 && t.state !== 'wait') {
      if (mine.length) hand = '<div class="ct-hand' + (ddz ? ' ddz' : '') + '">' + mine.map(function (c) { return cardHTML(c, ddz && CT.sel[c]); }).join('') + '</div>' + (t.kind ? '<p class="ct-kind">' + t.kind + '</p>' : '');
      else if (!ddz) hand = '<div class="ct-hand">' + backs(3).replace(/ sm/g, '') + '</div>';
    }
    var btns = '';
    if (t.state === 'wait') {
      btns = (t.host ? (ddz ? '' : '<button class="pri" data-op="start"' + (n < 2 ? ' disabled' : '') + '>开局（' + n + ' 人）</button>') + '<button class="ghost bz-line" data-op="fill">' + K.ic('people') + ' 请伙计补位，马上开</button>' : '<p class="sub">等桌主开局</p>')
        + '<button class="ghost" data-op="leave">离桌</button>';
    } else if (t.state === 'done') {
      btns = '<p class="sub keep">' + esc((t.log || []).slice(-1)[0] || '') + ' · 几秒后自动开下一局（筹码不够会停）</p><button class="ghost" data-op="leave">离桌</button>';
    } else if (myTurn) {
      if (ddz && t.phase === 'bid') btns = '<div class="t2-three">' + [0, 1, 2, 3].map(function (v) { return '<button class="' + (v ? 'pri' : 'ghost') + '" data-bid="' + v + '"' + (v && v <= t.bid ? ' disabled' : '') + '>' + (v ? v + ' 分' : '不叫') + '</button>'; }).join('') + '</div>';
      else if (ddz) btns = '<div class="t2-two"><button class="ghost" data-op="pass"' + (t.lead ? ' disabled' : '') + '>不要</button><button class="pri" data-op="play">出牌</button></div><button class="ghost" data-op="hint">提示</button>';
      else {
        var act0 = (t.out || []).map(function (o, i) { return !o && i !== me ? i : -1; }).filter(function (i) { return i >= 0; });
        btns = '<div class="t2-three">' + (!t.seen[me] ? '<button class="ghost" data-op="look">看牌</button>' : '') + '<button class="pri" data-op="call">跟 ' + t.cur * (t.seen[me] ? 2 : 1) + '</button><button class="pri" data-op="raise"' + (t.cur >= t.cap ? ' disabled' : '') + '>加注</button></div>'
          + '<div class="t2-three">' + act0.map(function (i) { return '<button class="ghost" data-cmp="' + i + '">和' + esc(t.seats[i].name) + '比</button>'; }).join('') + '<button class="ghost danger" data-op="fold">弃牌</button></div>';
      }
    } else if (play) btns = '<p class="sub">等 ' + esc(t.seats[t.turn].name) + ' 出牌 · ' + left + ' 秒</p>' + (!ddz && me >= 0 && !t.seen[me] && !t.out[me] ? '<button class="ghost" data-op="look">先看牌</button>' : '') + '<button class="ghost" data-op="auto">' + (t.seats[me] && t.seats[me].auto ? '取消托管' : '托管') + '</button>';
    var html = '<div class="ct-table' + (ddz ? ' ddz' : ' zjh') + '" id="ctTable"><div class="ct-top">' + others.map(seatHTML).join('') + '</div>'
      + '<div class="ct-center">' + center + '</div>'
      + '<div class="ct-me">' + (me >= 0 ? seatHTML(me) : '') + hand + '</div></div>'
      + '<div class="ct-acts">' + btns + '</div>'
      + '<div class="ct-log">' + (t.log || []).slice(-5).map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div>';
    UI.page(html, { title: (ddz ? '斗地主' : '炸金花') + ' · ' + t.itemName + ' 底注 ' + t.stake, onLeave: stop });
    var sh = UI.sheet(); if (top) sh.scrollTop = top;
    sh.querySelectorAll('.ct-hand.ddz .cd').forEach(function (b) { b.addEventListener('click', function () { var c = +b.getAttribute('data-c'); CT.sel[c] = !CT.sel[c]; b.classList.toggle('on', !!CT.sel[c]); }); });
    sh.querySelectorAll('[data-bid]').forEach(function (b) { b.addEventListener('click', function () { act({ op: 'bid', v: +b.getAttribute('data-bid') }); }); });
    sh.querySelectorAll('[data-cmp]').forEach(function (b) { b.addEventListener('click', function () { act({ op: 'compare', with: +b.getAttribute('data-cmp') }); }); });
    sh.querySelectorAll('[data-op]').forEach(function (b) { b.addEventListener('click', function () {
      var op = b.getAttribute('data-op');
      if (op === 'play') { var cs = Object.keys(CT.sel).filter(function (c) { return CT.sel[c]; }).map(Number); if (!cs.length) return UI.toast('先点选要出的牌'); return act({ op: 'play', cards: cs }); }
      if (op === 'hint') { CT.sel = {}; var h = hint(t); if (!h) return UI.toast('没有能压的，点不要'); h.forEach(function (c) { CT.sel[c] = true; }); return draw(t); }
      if (op === 'leave' && !confirm('离开这桌？')) return;
      act({ op: op });
    }); });
    stop();
    if (t.state !== 'wait' || t.seats.length) CT.poll = setTimeout(poll, myTurn ? 2500 : 1500);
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
  function openPost() {
    UI.api('/api/lm/mail').then(function (r) {
      var bag = D().bag || {}, items = Object.keys(bag).filter(function (k) { return bag[k] > 0; }), R = r.rule || {};
      var html = '<h3>' + K.ic('transfer') + ' 邮局</h3><p class="sub keep">把仓库里的货寄给街坊，马上到。每件邮费 ' + R.fee + ' 金币，今天寄了 ' + r.sent + '/' + R.perDay + ' 件。</p>'
        + (items.length && r.to.length ? '<label class="fl">寄给谁</label><select class="fi" id="pmTo">' + r.to.map(function (u) { return '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>'; }).join('') + '</select>'
          + '<label class="fl">寄什么</label><select class="fi" id="pmI">' + items.map(function (k) { return '<option value="' + k + '">' + esc(itemName(k)) + '（有 ' + bag[k] + ' ' + bu(k) + '）</option>'; }).join('') + '</select>'
          + '<label class="fl">几' + '件</label><input class="fi" id="pmN" type="number" min="1" value="1" inputmode="numeric">'
          + '<label class="fl">附言 <small>可不填</small></label><input class="fi" id="pmNote" maxlength="' + (R.note || 30) + '" placeholder="比如：自家种的，尝尝">'
          + '<button class="pri pg-cta" id="pmGo">' + K.ic('transfer') + ' 寄出去</button>'
          : '<p class="sub">' + (items.length ? '镇上还没有别人' : '仓库是空的') + '</p>')
        + '<h4 class="pay-s">收到的</h4>' + ((r.inbox || []).length ? '<div class="t2-list">' + r.inbox.map(function (m) {
          return '<div class="t2-row">' + K.ic(m.item) + '<span><b>' + esc(m.from) + ' 寄来 ' + m.n + ' ' + bu(m.item) + esc(itemName(m.item)) + '</b><em>' + (m.note ? esc(m.note) + ' · ' : '') + UI.span(Date.now() - m.at) + '前</em></span></div>';
        }).join('') + '</div>' : K.empty('还没收到过', ''));
      UI.page(html, { title: '邮局' });
      bind('pmGo', function () {
        var n = Math.floor(Number($('pmN').value) || 0); if (n < 1) return UI.toast('至少 1 件');
        UI.api('/api/lm/mail', { to: $('pmTo').value, item: $('pmI').value, n: n, note: $('pmNote').value }, 'POST').then(function (x) { if (x.town) UI.render(x.town); UI.toast(x.msg); openPost(); }).catch(err);
      });
    }).catch(err);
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

  window.TownGames = { fish: openFish, tea: openTea, post: openPost, mine: openMine };
})();
