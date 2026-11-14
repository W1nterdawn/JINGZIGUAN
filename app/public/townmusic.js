/* 小镇背景音乐：跟着天气、时间、集市挑曲子，大多安静、轻柔、伤感，偶尔热闹。
 * 曲子两部分：① 肖邦钢琴曲（Musopen，CC0 公有领域）兜底；② 管理员在「我的账号 → 管理 → 背景音乐」传的曲子
 *（Pixabay 等免费可商用曲库），每首带一个场景：calm 晴天轻柔 / sad 伤感雨天 / night 夜晚安静 / lively 热闹集市。
 * 选曲：按当时的情况给四种场景配权重，抽一个场景，再从这个场景里洗牌放（不连着重复）。
 *   下雨（连阴雨）：伤感 70、轻柔 20、夜晚 10；夜里（20 点到 5 点）：夜晚 50、伤感 35、轻柔 15；
 *   白天：轻柔 55、伤感 35、热闹 10；集市开市时白天：轻柔 40、伤感 30、热闹 30
 * 文件放在 R2 的 music/ 目录，经 /music/xxx.mp3 播放。曲子之间 4 秒交叉淡入淡出；夜里音量放低。
 * 用法：TownMusic.start() / stop() / toggle() / setMood({ rain, fair })；必须在用户点按里第一次 start（浏览器自动播放限制）。
 */
(function () {
  'use strict';
  var BASE = [
    { src: '/music/chopin-1.mp3', name: '肖邦 · 夜曲 Op.9 No.2', scene: 'night' },
    { src: '/music/chopin-2.mp3', name: '肖邦 · 夜曲 Op.15 No.1', scene: 'sad' },
    { src: '/music/chopin-3.mp3', name: '肖邦 · 夜曲 Op.32 No.1', scene: 'night' },
    { src: '/music/chopin-4.mp3', name: '肖邦 · 夜曲 Op.55 No.2', scene: 'sad' },
    { src: '/music/chopin-5.mp3', name: '肖邦 · 圆舞曲 Op.69 No.1', scene: 'calm' },
    { src: '/music/chopin-6.mp3', name: '肖邦 · 前奏曲「雨滴」', scene: 'sad' }
  ];
  var TRACKS = BASE.slice(), MOOD = { rain: false, fair: false }, loaded = false;
  // 拿管理员传的曲子（拿不到就只放肖邦）
  function loadList(cb) {
    if (loaded) return cb && cb();
    loaded = true;
    try {
      fetch('/api/music', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) {
        var up = ((d && d.tracks) || []).filter(function (t) { return t && t.src; });
        // 有自己传的曲子就少放肖邦：肖邦只留作兜底，权重低一些（每首传的曲子算 2 份）
        TRACKS = up.length ? up.concat(up).concat(BASE) : BASE.slice();
        order = {};
        if (cb) cb();
      }).catch(function () { if (cb) cb(); });
    } catch (e) { if (cb) cb(); }
  }
  var FADE = 4;                                // 交叉淡入淡出（秒）
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null, running = false, timer = null;
  var cur = null, last = -1, order = {};

  function night() {
    var h = new Date(Date.now() + 8 * 3600000).getUTCHours();
    return h >= 20 || h < 5;
  }
  function level() { return night() ? 0.45 : 0.7; }
  // 这会儿该放哪种：按天气、时间、集市给权重，抽一个；这一类没有曲子就退到有的
  function weights() {
    if (MOOD.rain) return { sad: 70, calm: 20, night: 10 };
    if (night()) return { night: 50, sad: 35, calm: 15 };
    return MOOD.fair ? { calm: 40, sad: 30, lively: 30 } : { calm: 55, sad: 35, lively: 10 };
  }
  function pickScene() {
    var w = weights(), have = {}, sum = 0;
    TRACKS.forEach(function (t) { have[t.scene] = 1; });
    Object.keys(w).forEach(function (k) { if (!have[k]) delete w[k]; else sum += w[k]; });
    if (!sum) return null;
    var r = Math.random() * sum;
    for (var k in w) { if ((r -= w[k]) < 0) return k; }
    return Object.keys(w)[0];
  }
  // 每种场景一副牌，轮完再洗；不和上一首重复
  function nextIndex() {
    var sc = pickScene(), idx = TRACKS.map(function (t, i) { return (!sc || t.scene === sc) ? i : -1; }).filter(function (i) { return i >= 0; });
    var key = sc || 'all', deck = order[key];
    if (!deck || !deck.length) {
      deck = order[key] = idx.slice();
      for (var i = deck.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
    }
    var n = deck.shift();
    if (TRACKS[n] && last >= 0 && TRACKS[last] && TRACKS[n].src === TRACKS[last].src && deck.length) { deck.push(n); n = deck.shift(); }
    return (last = n);
  }

  // 一首：<audio> 流式播放，接到 WebAudio 的增益上做淡入淡出（iPhone 上 audio.volume 不起作用）
  function voice(idx) {
    var a = new Audio();
    a.preload = 'auto';
    a.src = TRACKS[idx].src;
    var v = { a: a, idx: idx, g: null, done: false };
    if (ctx) {
      try {
        var srcNode = ctx.createMediaElementSource(a);
        v.g = ctx.createGain();
        v.g.gain.value = 0.0001;
        srcNode.connect(v.g); v.g.connect(master);
      } catch (e) { v.g = null; }
    }
    // 快放完了就接下一首
    a.addEventListener('timeupdate', function () {
      if (!running || v.done || !a.duration || !isFinite(a.duration)) return;
      if (a.duration - a.currentTime < FADE + 0.2) { v.done = true; crossTo(nextIndex()); }
    });
    a.addEventListener('ended', function () { if (running && !v.done) { v.done = true; crossTo(nextIndex()); } });
    a.addEventListener('error', function () {
      // 这一首取不到（网络不好）：过一会儿换下一首，别卡住
      if (!running || v.done) return;
      v.done = true;
      setTimeout(function () { if (running) crossTo(nextIndex()); }, 3000);
    });
    return v;
  }
  function fade(v, to, sec) {
    if (!v) return;
    if (v.g && ctx) {
      var t = ctx.currentTime;
      v.g.gain.cancelScheduledValues(t);
      v.g.gain.setValueAtTime(Math.max(0.0001, v.g.gain.value), t);
      v.g.gain.exponentialRampToValueAtTime(Math.max(0.0001, to), t + sec);
    } else {
      // 没有 WebAudio：退回用 volume（桌面浏览器有效）
      var a = v.a, from = a.volume, t0 = Date.now();
      (function step() {
        var u = Math.min(1, (Date.now() - t0) / (sec * 1000));
        a.volume = Math.max(0, Math.min(1, from + (to - from) * u));
        if (u < 1) setTimeout(step, 80);
      })();
    }
  }
  function crossTo(idx) {
    var old = cur;
    var v = cur = voice(idx);
    if (!cur.g) cur.a.volume = 0;
    var p = cur.a.play();
    // 浏览器不让自动放（手机上常见）：标成没在放，下一次点屏幕时再试
    if (p && p.catch) p.catch(function () {
      if (cur !== v) return;
      running = false; cur = null;
      try { v.a.pause(); v.a.removeAttribute('src'); } catch (e) {}
    });
    fade(cur, level(), FADE);
    if (old) {
      fade(old, 0.0001, FADE);
      setTimeout(function () { try { old.a.pause(); old.a.removeAttribute('src'); old.a.load(); } catch (e) {} }, FADE * 1000 + 300);
    }
  }

  var TownMusic = {
    supported: typeof Audio !== 'undefined',
    playing: function () { return running; },
    nowPlaying: function () { return cur && TRACKS[cur.idx] ? TRACKS[cur.idx].name : ''; },
    start: function () {
      if (!TownMusic.supported) return false;
      if (AC && !ctx) {
        try { ctx = new AC(); master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination); } catch (e) { ctx = null; }
      }
      if (ctx && ctx.state === 'suspended') ctx.resume();
      if (running) return true;
      running = true;
      if (!loaded && !cur) { loadList(function () { if (running && !cur) crossTo(nextIndex()); }); clearInterval(timer); timer = setInterval(function () { if (running && cur) fade(cur, level(), 3); }, 60000); return true; }
      if (cur && cur.a.src && !cur.done) {
        // 暂停过：接着放
        var p = cur.a.play(); if (p && p.catch) p.catch(function () { running = false; });
        fade(cur, level(), 1.5);
      } else crossTo(nextIndex());
      // 白天和夜里的音量跟着时间变
      clearInterval(timer);
      timer = setInterval(function () { if (running && cur) fade(cur, level(), 3); }, 60000);
      return true;
    },
    stop: function () {
      if (!running) return;
      running = false;
      clearInterval(timer);
      var v = cur;
      fade(v, 0.0001, 0.8);
      setTimeout(function () { if (!running && v) { try { v.a.pause(); } catch (e) {} } if (!running && ctx) ctx.suspend(); }, 900);
    },
    toggle: function () { if (running) TownMusic.stop(); else TownMusic.start(); return running; },
    // 天气、集市变了：下一首按新的情况挑（不打断正在放的）
    setMood: function (m) { m = m || {}; MOOD.rain = !!m.rain; MOOD.fair = !!m.fair; },
    reload: function () { loaded = false; loadList(); }
  };
  window.TownMusic = TownMusic;
})();
