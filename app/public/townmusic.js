/* 小镇背景音乐：浏览器里现场合成，不用下载音频文件，也没有版权问题。
 * 五声音阶（D 宫调：D E F# A B），古筝一样的拨弦旋律 + 低音持续音 + 很轻的流水声。
 * 夜里（北京时间 20 点到 5 点）放慢、变轻。
 * 用法：TownMusic.start() / stop() / toggle()；必须在用户点按里第一次 start（浏览器自动播放限制）。
 */
(function () {
  'use strict';
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null, running = false, timer = null, nextAt = 0, step = 0, phrase = [], water = null, drone = [];
  var SCALE = [0, 2, 4, 7, 9];                 // 五声音阶的音程
  var ROOT = 62;                               // D4

  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  function night() {
    var h = new Date(Date.now() + 8 * 3600000).getUTCHours();
    return h >= 20 || h < 5;
  }

  // 拨弦：三角波 + 一点锯齿，快起慢落，低通让声音变暖
  function pluck(t, freq, vel) {
    var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o1.type = 'triangle'; o2.type = 'sawtooth';
    o1.frequency.setValueAtTime(freq * 1.006, t); o1.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
    o2.frequency.setValueAtTime(freq * 2.002, t);
    var g2 = ctx.createGain(); g2.gain.value = 0.12;
    f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(700, t + 1.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(f); f.connect(master);
    o1.start(t); o2.start(t); o1.stop(t + 2.3); o2.stop(t + 2.3);
  }

  // 低音持续音：两个正弦，慢慢起伏
  function startDrone() {
    [ROOT - 24, ROOT - 17].forEach(function (n, i) {
      var o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
      o.type = 'sine'; o.frequency.value = midi(n);
      g.gain.value = 0.0001;
      g.gain.linearRampToValueAtTime(i ? 0.035 : 0.05, ctx.currentTime + 4);
      lfo.frequency.value = 0.07 + i * 0.03; lg.gain.value = 0.015;
      lfo.connect(lg); lg.connect(g.gain);
      o.connect(g); g.connect(master);
      o.start(); lfo.start();
      drone.push(o, lfo, g);
    });
  }

  // 流水声：粉红一点的噪声，带通，音量很轻地起伏
  function startWater() {
    var len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0), last = 0;
    for (var i = 0; i < len; i++) { last = 0.97 * last + 0.03 * (Math.random() * 2 - 1); d[i] = last * 3; }
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    src.buffer = buf; src.loop = true;
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
    g.gain.value = 0.025; lfo.frequency.value = 0.12; lg.gain.value = 0.012;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(); lfo.start();
    water = [src, lfo];
  }

  // 旋律：一句 8 拍，在五声音阶上小步走，偶尔停一拍留白
  function newPhrase() {
    var out = [], deg = 2 + Math.floor(Math.random() * 3);
    for (var i = 0; i < 8; i++) {
      if (i > 0 && Math.random() < 0.22) { out.push(null); continue; }
      deg += [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)];
      deg = Math.max(0, Math.min(9, deg));
      out.push(deg);
    }
    out[7] = Math.random() < 0.5 ? 0 : 5;     // 句尾落在宫音上
    return out;
  }
  function noteOf(deg) { return ROOT + Math.floor(deg / 5) * 12 + SCALE[deg % 5]; }

  function tick() {
    if (!running) return;
    var beat = night() ? 0.72 : 0.5;
    while (nextAt < ctx.currentTime + 0.3) {
      if (!phrase.length || step % 8 === 0) { if (step % 16 === 0 || !phrase.length) phrase = newPhrase(); }
      var deg = phrase[step % 8];
      if (deg != null) {
        var vel = (night() ? 0.09 : 0.14) * (step % 4 === 0 ? 1 : 0.75);
        pluck(nextAt, midi(noteOf(deg)), vel);
        // 偶尔加一个低八度的和音
        if (step % 8 === 0) pluck(nextAt + 0.02, midi(noteOf(deg) - 12), vel * 0.6);
      }
      // 每 32 拍歇 4 拍，不会一直响
      step++;
      nextAt += (step % 32 >= 28) ? beat * 1.6 : beat;
    }
    timer = setTimeout(tick, 120);
  }

  var TownMusic = {
    supported: !!AC,
    playing: function () { return running; },
    start: function () {
      if (!AC) return false;
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.0001;
        var comp = ctx.createDynamicsCompressor();
        master.connect(comp); comp.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
      if (running) return true;
      running = true;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime + 2.5);
      if (!drone.length) startDrone();
      if (!water) startWater();
      nextAt = ctx.currentTime + 0.4; step = 0; phrase = [];
      tick();
      return true;
    },
    stop: function () {
      if (!ctx || !running) return;
      running = false;
      clearTimeout(timer);
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
      setTimeout(function () { if (!running && ctx) ctx.suspend(); }, 900);
    },
    toggle: function () { if (running) TownMusic.stop(); else TownMusic.start(); return running; }
  };
  window.TownMusic = TownMusic;
})();
