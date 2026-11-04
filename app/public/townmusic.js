/* 小镇背景音乐：浏览器里现场合成，不用下载音频文件，也没有版权问题。
 * D 宫调五声音阶（D E F# A B）。一直有声音、不断档：
 *   - 和声垫：柔和的长音和弦，一个接一个交叠，底下不会空；
 *   - 低音：每小节一个根音，连着；
 *   - 旋律：笛子一样的连奏，音和音之间滑过去，只在乐句末尾换气；
 *   - 偶尔加一层古筝分解和弦。
 * 6 段写好的旋律 × 4 种和弦进行，每一段（8 小节）随机挑一个组合，不和上一段重复；
 * 第二遍会有变化（加装饰音、整句高八度）。夜里（北京时间 20 点到 5 点）放慢、变轻。
 * 用法：TownMusic.start() / stop() / toggle()；必须在用户点按里第一次 start（浏览器自动播放限制）。
 */
(function () {
  'use strict';
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null, bus = null, verb = null, running = false, timer = null;
  var sectionEnd = 0, lastMel = -1, lastProg = -1, water = null;
  var SCALE = [0, 2, 4, 7, 9];                 // 五声音阶：宫 商 角 徵 羽
  var ROOT = 62;                               // D4

  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  function night() {
    var h = new Date(Date.now() + 8 * 3600000).getUTCHours();
    return h >= 20 || h < 5;
  }
  // 五声音阶的第 d 级（可以是负数）→ MIDI
  function deg(d) { var o = Math.floor(d / 5); return ROOT + o * 12 + SCALE[((d % 5) + 5) % 5]; }
  function pick(n, not) { var k; do { k = Math.floor(Math.random() * n); } while (n > 1 && k === not); return k; }

  /* ---------- 写好的旋律：[音级, 拍数]，每段 4 小节 16 拍 ---------- */
  var MELODIES = [
    [[3, 2], [5, 1], [4, 1], [3, 2], [2, 1], [1, 1], [2, 2], [3, 1], [2, 1], [0, 4]],
    [[5, 1.5], [4, 0.5], [3, 1], [5, 1], [6, 2], [5, 2], [4, 1], [3, 1], [2, 1], [3, 1], [2, 4]],
    [[2, 1], [3, 1], [5, 2], [4, 1], [3, 1], [2, 2], [1, 1], [2, 1], [3, 1], [1, 1], [0, 4]],
    [[7, 2], [6, 1], [5, 1], [6, 2], [5, 1], [3, 1], [4, 2], [3, 1], [2, 1], [3, 4]],
    [[0, 1], [2, 1], [3, 1], [5, 1], [4, 2], [3, 2], [2, 1], [3, 1], [5, 2], [3, 4]],
    [[5, 2], [3, 1], [4, 1], [5, 1], [7, 1], [6, 2], [5, 1.5], [4, 0.5], [3, 1], [2, 1], [1, 1], [0, 3]]
  ];
  /* ---------- 和弦（MIDI）与进行：每小节一个和弦 ---------- */
  var CH = {
    D: [50, 57, 62, 66], Bm: [47, 54, 59, 62], G: [43, 50, 59, 62], A: [45, 52, 57, 64],
    Em: [40, 52, 55, 59], Fs: [42, 54, 57, 61]
  };
  var PROGS = [['D', 'Bm', 'G', 'A'], ['D', 'A', 'Bm', 'G'], ['Bm', 'G', 'D', 'A'], ['D', 'Em', 'G', 'D']];

  // 第二遍的变化：长音拆成两个（加一个邻音），或者整句高八度
  function vary(mel) {
    var up = Math.random() < 0.3 ? 5 : 0, out = [];
    mel.forEach(function (n, i) {
      if (n[1] >= 2 && i < mel.length - 1 && Math.random() < 0.35) {
        out.push([n[0] + up, n[1] - 0.5], [n[0] + up + (Math.random() < 0.5 ? 1 : -1), 0.5]);
      } else out.push([n[0] + up, n[1]]);
    });
    return out;
  }

  /* ---------- 音色 ---------- */
  // 和声垫：三角波 + 轻微失谐的正弦，慢起慢落，低通
  function pad(t, notes, len, vel) {
    var g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1100; f.Q.value = 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 1.4);
    g.gain.setValueAtTime(vel, t + len);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 1.8);
    notes.forEach(function (n, i) {
      [0, 4].forEach(function (cents, k) {
        var o = ctx.createOscillator();
        o.type = k ? 'sine' : 'triangle';
        o.frequency.value = midi(n + (i === 0 ? 0 : 12));
        o.detune.value = k ? cents : -cents;
        var og = ctx.createGain(); og.gain.value = (i === 0 ? 0.5 : 0.28) * (k ? 0.7 : 1);
        o.connect(og); og.connect(g);
        o.start(t); o.stop(t + len + 2);
      });
    });
    g.connect(f); f.connect(bus); f.connect(verb);
  }
  // 低音：每小节一个根音，连着下一小节
  function bass(t, n, len, vel) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = midi(n);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.25);
    g.gain.setValueAtTime(vel * 0.8, t + len - 0.1);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 0.35);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + len + 0.4);
  }
  // 古筝拨弦：分解和弦用
  function pluck(t, freq, vel) {
    var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(), g2 = ctx.createGain();
    o1.type = 'triangle'; o2.type = 'sawtooth'; g2.gain.value = 0.1;
    o1.frequency.setValueAtTime(freq * 1.006, t); o1.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
    o2.frequency.setValueAtTime(freq * 2.002, t);
    f.type = 'lowpass'; f.frequency.setValueAtTime(2800, t); f.frequency.exponentialRampToValueAtTime(600, t + 1.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.0);
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(f); f.connect(bus); f.connect(verb);
    o1.start(t); o2.start(t); o1.stop(t + 2.1); o2.stop(t + 2.1);
  }
  // 笛声：一整句只用一个振荡器，音高滑过去，带一点颤音；乐句末尾换气
  function flute(t0, notes, beat, vel) {
    var o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    var vib = ctx.createOscillator(), vg = ctx.createGain();
    o.type = 'sine'; o2.type = 'triangle'; g2.gain.value = 0.18;
    vib.frequency.value = 5.2; vg.gain.value = 0;
    vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
    var t = t0, total = 0;
    notes.forEach(function (n) { total += n[1]; });
    g.gain.setValueAtTime(0.0001, t0);
    notes.forEach(function (n, i) {
      var f = midi(deg(n[0]) + 12), d = n[1] * beat;
      if (i === 0) { o.frequency.setValueAtTime(f, t); o2.frequency.setValueAtTime(f * 2, t); g.gain.linearRampToValueAtTime(vel, t + 0.12); }
      else {
        o.frequency.setTargetAtTime(f, t, 0.035); o2.frequency.setTargetAtTime(f * 2, t, 0.035);
        // 换音时轻轻一顿，像吐音，不断开
        g.gain.setTargetAtTime(vel * 0.72, t - 0.03, 0.02);
        g.gain.setTargetAtTime(vel, t + 0.04, 0.05);
      }
      // 长音才加颤音
      if (n[1] >= 1.5) { vg.gain.setTargetAtTime(f * 0.006, t + d * 0.35, 0.2); vg.gain.setTargetAtTime(0, t + d - 0.05, 0.05); }
      t += d;
    });
    g.gain.setTargetAtTime(0.0001, t - 0.25, 0.12);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(bus); g.connect(verb);
    o.start(t0); o2.start(t0); vib.start(t0);
    o.stop(t + 0.6); o2.stop(t + 0.6); vib.stop(t + 0.6);
  }

  /* ---------- 编排：一段 8 小节 ---------- */
  function section(t0) {
    var nt = night(), beat = nt ? 1.0 : 0.79, bar = beat * 4;
    var pi = pick(PROGS.length, lastProg), mi = pick(MELODIES.length, lastMel);
    lastProg = pi; lastMel = mi;
    var prog = PROGS[pi], mel = MELODIES[mi], vel = nt ? 0.6 : 1;
    var arps = Math.random() < 0.5;
    for (var b = 0; b < 8; b++) {
      var ch = CH[prog[b % 4]], tb = t0 + b * bar;
      pad(tb, ch, bar, 0.05 * vel);
      bass(tb, ch[0] - 12 < 36 ? ch[0] : ch[0] - 12, bar, 0.09 * vel);
      if (arps && b >= 4) for (var k = 0; k < 4; k++) pluck(tb + k * beat, midi(ch[1 + (k % 3)] + 12), 0.05 * vel);
    }
    flute(t0, mel, beat, 0.075 * vel);
    flute(t0 + 4 * bar, vary(mel), beat, 0.07 * vel);
    return t0 + 8 * bar;
  }

  // 混响：程序生成的衰减噪声当脉冲响应
  function makeVerb() {
    var len = Math.floor(ctx.sampleRate * 2.6), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    var cv = ctx.createConvolver(), wet = ctx.createGain();
    cv.buffer = buf; wet.gain.value = 0.28;
    cv.connect(wet); wet.connect(master);
    return cv;
  }
  // 流水声：很轻的带通噪声，慢慢起伏
  function startWater() {
    var len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0), last = 0;
    for (var i = 0; i < len; i++) { last = 0.97 * last + 0.03 * (Math.random() * 2 - 1); d[i] = last * 3; }
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    src.buffer = buf; src.loop = true;
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
    g.gain.value = 0.018; lfo.frequency.value = 0.12; lg.gain.value = 0.009;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(); lfo.start();
    water = [src, lfo];
  }

  function tick() {
    if (!running) return;
    while (sectionEnd < ctx.currentTime + 2.5) sectionEnd = section(sectionEnd);
    timer = setTimeout(tick, 400);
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
        verb = makeVerb();
        startWater();
      }
      if (ctx.state === 'suspended') ctx.resume();
      if (running) return true;
      running = true;
      // 每次开始用一条新的总线：上一次排好的音停在旧总线上，不会叠出来
      bus = ctx.createGain(); bus.gain.value = 1; bus.connect(master);
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime + 2.5);
      sectionEnd = ctx.currentTime + 0.2;
      tick();
      return true;
    },
    stop: function () {
      if (!ctx || !running) return;
      running = false;
      clearTimeout(timer);
      var old = bus;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
      setTimeout(function () { try { old.disconnect(); } catch (e) {} if (!running && ctx) ctx.suspend(); }, 900);
    },
    toggle: function () { if (running) TownMusic.stop(); else TownMusic.start(); return running; }
  };
  window.TownMusic = TownMusic;
})();
