/* 小镇背景音乐：肖邦钢琴曲（Musopen「The Complete Chopin Collection」，CC0 公有领域，可自由使用）。
 * 文件放在 R2 的 music/ 目录，经 /music/xxx.mp3 播放（国内访问不用连国外）。
 * 随机顺序轮流放，不连着重复同一首；曲子之间 4 秒交叉淡入淡出，一直有声音。
 * 夜里（北京时间 20 点到 5 点）音量放低。进小镇点按以后才开始下载（不点不耗流量）。
 * 用法：TownMusic.start() / stop() / toggle()；必须在用户点按里第一次 start（浏览器自动播放限制）。
 */
(function () {
  'use strict';
  var TRACKS = [
    { src: '/music/chopin-1.mp3', name: '夜曲 Op.9 No.2' },
    { src: '/music/chopin-2.mp3', name: '夜曲 Op.15 No.1' },
    { src: '/music/chopin-3.mp3', name: '夜曲 Op.32 No.1' },
    { src: '/music/chopin-4.mp3', name: '夜曲 Op.55 No.2' },
    { src: '/music/chopin-5.mp3', name: '圆舞曲 Op.69 No.1' },
    { src: '/music/chopin-6.mp3', name: '前奏曲「雨滴」Op.28 No.15' }
  ];
  var FADE = 4;                                // 交叉淡入淡出（秒）
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null, running = false, timer = null;
  var cur = null, last = -1, order = [];

  function night() {
    var h = new Date(Date.now() + 8 * 3600000).getUTCHours();
    return h >= 20 || h < 5;
  }
  function level() { return night() ? 0.45 : 0.7; }
  // 洗一副牌，轮完再洗；新一轮的第一首不和上一首重复
  function nextIndex() {
    if (!order.length) {
      order = TRACKS.map(function (_, i) { return i; });
      for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
      if (order[0] === last && order.length > 1) { var s = order[0]; order[0] = order[1]; order[1] = s; }
    }
    return (last = order.shift());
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
    nowPlaying: function () { return cur ? TRACKS[cur.idx].name : ''; },
    start: function () {
      if (!TownMusic.supported) return false;
      if (AC && !ctx) {
        try { ctx = new AC(); master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination); } catch (e) { ctx = null; }
      }
      if (ctx && ctx.state === 'suspended') ctx.resume();
      if (running) return true;
      running = true;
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
    toggle: function () { if (running) TownMusic.stop(); else TownMusic.start(); return running; }
  };
  window.TownMusic = TownMusic;
})();
