/* 荆紫关小镇地图：SVG 手绘导览图
 * 丹江、古街、巷子、码头、会馆按 world.js 的格子画出来，玩家的地、庄稼、房子叠在上面。
 * 拖动平移、双指/滚轮缩放、点格子回调 onPick。没有 WebGL 依赖，老安卓也能跑。
 */
(function () {
  'use strict';

  var C = 40;          // 每格边长（SVG 单位）
  var NS = 'http://www.w3.org/2000/svg';

  // 配色：黄土、田绿、青瓦、丹江水
  var PAL = {
    ground: '#ebe4d0', groundEdge: '#ddd3b8',
    lot: '#f4efe2', lotLine: '#cdbf9f',
    field: '#dfe2c0', fieldRow: '#c8cd9f',
    hill: '#c9cfa6', hillRidge: '#a9b183', hillDeep: '#b5bd8f',
    soil: '#d9c29a', soilRow: '#c4a877',
    road: '#d8ccb2', roadEdge: '#c3b493', slab: '#cdbf9f', slabLine: '#b8a885',
    lane: '#ddd2ba',
    water: '#a9cdca', waterDeep: '#8fbcba', wave: '#d4e8e4',
    bank: '#e6d9b8', far: '#c3cba3',
    roof: '#56606a', roofDark: '#3f474f', roofEdge: '#6e7881',
    wall: '#efe6d3', wallLine: '#c9b896', wood: '#8a5a3b', red: '#b3452f',
    ink: '#3b3a36', inkSoft: '#6f6a5e', paper: '#fbf8f0',
    mine: '#ff6b5b', ready: '#2f9e78'
  };
  var TAG = {
    radish: ['萝', '#e6dcc6', '#8a7c60'], tomato: ['番', '#cf5a42', '#fff'],
    berry: ['莓', '#c94a55', '#fff'], melon: ['瓜', '#4f8054', '#fff'],
    home: ['瓦', '#a98457', '#fff'], grocery: ['杂', '#bd9130', '#fff'],
    flower: ['花', '#c06b84', '#fff'], cafe: ['咖', '#6b5240', '#fff'],
    yard: ['院', '#8a6a3a', '#fff']
  };

  var st = {
    el: null, svg: null, cam: null, layer: null, sel: null,
    W: 22, H: 20, data: null, me: '', opts: {},
    k: 1, tx: 0, ty: 0, vw: 0, vh: 0, fitted: false,
    selX: -1, selY: -1, sig: ''
  };

  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function txt(parent, x, y, s, attrs) {
    var a = { x: x, y: y, 'text-anchor': 'middle', 'dominant-baseline': 'central' };
    for (var k in attrs) a[k] = attrs[k];
    var t = el('text', a, parent);
    t.textContent = s;
    return t;
  }
  // 竖排文字：一个字一行
  function vtxt(parent, x, y, s, size, attrs) {
    var g = el('g', null, parent);
    var n = s.length;
    for (var i = 0; i < n; i++) {
      txt(g, x, y + (i - (n - 1) / 2) * size * 1.15, s[i], Object.assign({ 'font-size': size }, attrs || {}));
    }
    return g;
  }

  function cell(x, y) {
    if (!st.data || x < 0 || y < 0 || x >= st.W || y >= st.H) return null;
    return st.data.plots[y * st.W + x] || null;
  }
  function terr(x, y) { var c = cell(x, y); return c ? c.terrain : ''; }

  /* ---------------- 静态底图（地形只画一次） ---------------- */
  function defs(svg) {
    var d = el('defs', null, svg);
    // 古街石板
    var p = el('pattern', { id: 'tmSlab', width: 20, height: 14, patternUnits: 'userSpaceOnUse' }, d);
    el('rect', { width: 20, height: 14, fill: PAL.slab }, p);
    el('path', { d: 'M0 .5H20M0 7.5H20M6 0V7M15 7V14', stroke: PAL.slabLine, 'stroke-width': 1, fill: 'none', opacity: .55 }, p);
    // 田垄
    p = el('pattern', { id: 'tmRows', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(0)' }, d);
    el('rect', { width: 8, height: 8, fill: PAL.field }, p);
    el('path', { d: 'M0 4H8', stroke: PAL.fieldRow, 'stroke-width': 1.6 }, p);
    // 翻过的土
    p = el('pattern', { id: 'tmSoil', width: 7, height: 7, patternUnits: 'userSpaceOnUse' }, d);
    el('rect', { width: 7, height: 7, fill: PAL.soil }, p);
    el('path', { d: 'M0 3.5H7', stroke: PAL.soilRow, 'stroke-width': 2 }, p);
    // 江面
    var g = el('linearGradient', { id: 'tmWater', x1: 0, y1: 0, x2: 1, y2: 0 }, d);
    el('stop', { offset: '0', 'stop-color': PAL.water }, g);
    el('stop', { offset: '1', 'stop-color': PAL.waterDeep }, g);
    // 西山
    g = el('linearGradient', { id: 'tmHill', x1: 0, y1: 0, x2: 1, y2: 0 }, d);
    el('stop', { offset: '0', 'stop-color': PAL.hillDeep }, g);
    el('stop', { offset: '1', 'stop-color': PAL.hill }, g);
    // 柔和投影
    var f = el('filter', { id: 'tmShadow', x: '-30%', y: '-30%', width: '160%', height: '170%' }, d);
    el('feDropShadow', { dx: 0, dy: 2, stdDeviation: 1.6, 'flood-color': '#5a4a2a', 'flood-opacity': .28 }, f);
  }

  // 每行从左数有几格是山 / 从哪一格开始是水
  function rowSpan(y, test, fromRight) {
    var n = 0;
    if (!fromRight) { while (n < st.W && test(terr(n, y))) n++; return n; }
    var x = st.W - 1;
    while (x >= 0 && test(terr(x, y))) x--;
    return x + 1;
  }

  // 用每行的边界点拼一条圆滑的竖向曲线
  function smoothEdge(pts) {
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      var my = (a[1] + b[1]) / 2;
      d += ' C' + a[0] + ' ' + my + ' ' + b[0] + ' ' + my + ' ' + b[0] + ' ' + b[1];
    }
    return d;
  }

  function drawBase(g) {
    var Wp = st.W * C, Hp = st.H * C;
    el('rect', { x: -C, y: -C, width: Wp + 2 * C, height: Hp + 2 * C, fill: PAL.ground }, g);

    // 西山（东山在下面单独画）：每行山宽不同，连成一道山脚线
    var pts = [];
    for (var y = 0; y < st.H; y++) {
      var n = rowSpan(y, function (t) { return t === 'hill'; });
      pts.push([n * C - 6, y * C]); pts.push([n * C - 6, (y + 1) * C]);
    }
    pts.unshift([pts[0][0], -C]); pts.push([pts[pts.length - 1][0], Hp + C]);
    el('path', { d: smoothEdge(pts) + ' L' + (-C) + ' ' + (Hp + C) + ' L' + (-C) + ' ' + (-C) + 'Z', fill: 'url(#tmHill)' }, g);
    // 山脊线
    for (var r = 0; r < st.H; r += 3) {
      var cy = r * C + 20;
      el('path', { d: 'M' + (-C + 4) + ' ' + (cy + 10) + ' q 18 -16 36 -2 q 14 -12 30 0', stroke: PAL.hillRidge, 'stroke-width': 1.4, fill: 'none', opacity: .7 }, g);
    }

    // 江河：按格子画，河滩先铺一层沙
    for (y = 0; y < st.H; y++) for (var x = 0; x < st.W; x++) {
      var t = terr(x, y);
      if (t === 'bank' || t === 'dock') el('rect', { x: x * C, y: y * C, width: C, height: C, fill: PAL.bank }, g);
      if (t === 'water' || t === 'bridge') el('rect', { x: x * C - .5, y: y * C - .5, width: C + 1, height: C + 1, fill: 'url(#tmWater)' }, g);
    }
    for (y = 1; y < st.H; y += 3) for (x = 0; x < st.W; x++) {
      if (terr(x, y) === 'water' && hash2(x, y) > .55) {
        el('path', { d: 'M' + (x * C + 8) + ' ' + (y * C + 22) + ' q 6 -5 12 0 t 12 0', stroke: PAL.wave, 'stroke-width': 1.6, fill: 'none', 'stroke-linecap': 'round', opacity: .9 }, g);
      }
    }
  }
  function hash2(x, y) { var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }

  function drawRoads(g) {
    for (var y = 0; y < st.H; y++) for (var x = 0; x < st.W; x++) {
      var c = cell(x, y);
      if (!c || c.terrain !== 'road') continue;
      var main = /街$/.test(c.road || '') && c.road !== '后街';
      el('rect', {
        x: x * C - .5, y: y * C - .5, width: C + 1, height: C + 1,
        fill: main ? 'url(#tmSlab)' : (/巷/.test(c.road || '') ? PAL.lane : PAL.road)
      }, g);
    }
    // 路沿：挨着非路格子的那一边画一道线
    var edge = '';
    for (y = 0; y < st.H; y++) for (x = 0; x < st.W; x++) {
      if (terr(x, y) !== 'road') continue;
      if (terr(x - 1, y) !== 'road') edge += 'M' + x * C + ' ' + y * C + 'v' + C;
      if (terr(x + 1, y) !== 'road') edge += 'M' + (x + 1) * C + ' ' + y * C + 'v' + C;
      if (terr(x, y - 1) !== 'road') edge += 'M' + x * C + ' ' + y * C + 'h' + C;
      if (terr(x, y + 1) !== 'road') edge += 'M' + x * C + ' ' + (y + 1) * C + 'h' + C;
    }
    el('path', { d: edge, stroke: PAL.roadEdge, 'stroke-width': 1.4, fill: 'none' }, g);

    // 桥：石桥面 + 两侧栏杆
    for (y = 0; y < st.H; y++) for (x = 0; x < st.W; x++) {
      if (terr(x, y) !== 'bridge') continue;
      var ew = terr(x - 1, y) === 'bridge' || terr(x + 1, y) === 'bridge' || terr(x - 1, y) === 'road' || terr(x + 1, y) === 'road';
      if (ew) {
        el('rect', { x: x * C - .5, y: y * C + 8, width: C + 1, height: C - 16, fill: PAL.road }, g);
        el('path', { d: 'M' + x * C + ' ' + (y * C + 8) + 'h' + C + 'M' + x * C + ' ' + (y * C + C - 8) + 'h' + C, stroke: '#9a927f', 'stroke-width': 2.5 }, g);
      } else {
        el('rect', { x: x * C + 8, y: y * C - .5, width: C - 16, height: C + 1, fill: PAL.road }, g);
        el('path', { d: 'M' + (x * C + 8) + ' ' + y * C + 'v' + C + 'M' + (x * C + C - 8) + ' ' + y * C + 'v' + C, stroke: '#9a927f', 'stroke-width': 2.5 }, g);
      }
    }
    // 码头：木栈桥伸进江里，系一条小船
    for (y = 0; y < st.H; y++) for (x = 0; x < st.W; x++) {
      if (terr(x, y) !== 'dock') continue;
      var px = x * C, py = y * C;
      el('rect', { x: px - 2, y: py + 12, width: C + 26, height: 16, rx: 2, fill: '#b38a5e', stroke: '#8d6a45', 'stroke-width': 1 }, g);
      el('path', { d: 'M' + (px + 6) + ' ' + (py + 12) + 'v16M' + (px + 16) + ' ' + (py + 12) + 'v16M' + (px + 26) + ' ' + (py + 12) + 'v16M' + (px + 36) + ' ' + (py + 12) + 'v16M' + (px + 46) + ' ' + (py + 12) + 'v16', stroke: '#8d6a45', 'stroke-width': .8 }, g);
      el('path', { d: 'M' + (px + 30) + ' ' + (py + 34) + ' q 16 9 34 0 l -4 -5 h -26 z', fill: '#7a5638' }, g);
      txt(g, px + 22, py + 6, '码头', { 'font-size': 8.5, fill: PAL.inkSoft, 'font-weight': 600 });
    }
  }

  // 路名：古街分段竖排，巷子横排
  function drawLabels(g) {
    var segs = {};
    for (var y = 0; y < st.H; y++) for (var x = 0; x < st.W; x++) {
      var c = cell(x, y);
      if (!c || c.terrain !== 'road' || !c.road) continue;
      var vertical = terr(x, y - 1) === 'road' && terr(x, y + 1) === 'road' && terr(x - 1, y) !== 'road' || (terr(x, y - 1) === 'road' && terr(x, y + 1) === 'road' && terr(x + 1, y) !== 'road');
      var key = c.road + (vertical ? '|v' + x : '|h' + y);
      var s = segs[key] || (segs[key] = { name: c.road, v: vertical, xs: [], ys: [] });
      s.xs.push(x); s.ys.push(y);
    }
    Object.keys(segs).forEach(function (k) {
      var s = segs[k];
      if (s.xs.length < 3) return;
      if (s.v) {
        // 竖向路：取最长那段的中点，避开路口
        var ys = s.ys.slice().sort(function (a, b) { return a - b; });
        var my = ys[Math.floor(ys.length / 2)];
        var x = s.xs[0];
        if (terr(x - 1, my) === 'road' || terr(x + 1, my) === 'road') my += 1;
        var main = /街$/.test(s.name) && s.name !== '后街';
        vtxt(g, x * C + C / 2, my * C + C / 2, s.name, main ? 13 : 11, {
          fill: main ? '#6a5534' : PAL.inkSoft, 'font-weight': 700, opacity: .85, 'letter-spacing': 1
        });
      } else {
        var xs = s.xs.slice().sort(function (a, b) { return a - b; });
        // 横巷：挑后街和古街之间那段的中点
        var mx = (xs[0] + xs[xs.length - 1]) / 2;
        var y0 = s.ys[0];
        var sx = Math.round(mx);
        while (terr(sx, y0 - 1) === 'road' || terr(sx, y0 + 1) === 'road') sx--;
        txt(g, sx * C + C / 2 - 20, y0 * C + C / 2 + .5, s.name, { 'font-size': 10.5, fill: PAL.inkSoft, 'font-weight': 600, opacity: .85, 'letter-spacing': 1 });
      }
    });

    // 江名、省界
    var Hp = st.H * C;
    var rx = 0;
    for (var x2 = 0; x2 < st.W; x2++) if (terr(x2, 3) === 'water') { rx = x2; break; }
    vtxt(g, (rx + 1.6) * C, Hp * 0.28, '丹江', 22, { fill: '#5d8f8c', 'font-weight': 700, opacity: .7, 'font-family': 'serif' });
    vtxt(g, (rx + 1.6) * C, Hp * 0.72, '丹江', 22, { fill: '#5d8f8c', 'font-weight': 700, opacity: .55, 'font-family': 'serif' });
    vtxt(g, C * 0.55, Hp * 0.12, '陕西', 13, { fill: '#7f8a5c', 'font-weight': 700, opacity: .75, 'font-family': 'serif' });
    vtxt(g, C * 0.55, Hp * 0.75, '湖北', 13, { fill: '#7f8a5c', 'font-weight': 700, opacity: .75, 'font-family': 'serif' });
    vtxt(g, (st.W - .5) * C, Hp * 0.5, '河南', 13, { fill: '#7f8a5c', 'font-weight': 700, opacity: .75, 'font-family': 'serif' });
    ((st.data.cfg && st.data.cfg.places) || []).forEach(function (pl) {
      txt(g, pl.x * C, pl.y * C, pl.name, { 'font-size': pl.kind === 'town' ? 17 : 14, fill: pl.kind === 'town' ? '#8f3322' : '#4a3f2a', 'font-weight': 800, 'letter-spacing': 3, 'font-family': 'serif', opacity: .85 });
    });
    // 指北针
    var nx = (st.W - 1.8) * C, ny = 24;
    el('circle', { cx: nx, cy: ny, r: 13, fill: PAL.paper, opacity: .85, stroke: '#9fb7b2', 'stroke-width': 1 }, g);
    el('path', { d: 'M' + nx + ' ' + (ny - 9) + ' l5 12 l-5 -3 l-5 3z', fill: PAL.red }, g);
    txt(g, nx, ny + 7, '北', { 'font-size': 7, fill: PAL.ink, 'font-weight': 700 });
  }

  /* ---------------- 建筑 ---------------- */
  // 一座青瓦小房：w×h 的屋顶 + 前檐墙
  function house(g, cx, cy, w, h, opt) {
    opt = opt || {};
    var x = cx - w / 2, y = cy - h / 2;
    var gg = el('g', { filter: 'url(#tmShadow)' }, g);
    var wallH = Math.round(h * 0.38);
    el('rect', { x: x + 2, y: y + h - wallH, width: w - 4, height: wallH, fill: opt.wall || PAL.wall, stroke: PAL.wallLine, 'stroke-width': .8 }, gg);
    // 门
    el('rect', { x: cx - 3.5, y: y + h - wallH + 3, width: 7, height: wallH - 3, fill: opt.door || PAL.wood }, gg);
    // 屋顶：梯形 + 屋脊
    var roofH = h - wallH + 3;
    el('path', {
      d: 'M' + (x - 2) + ' ' + (y + roofH) + ' L' + (x + 4) + ' ' + y + ' L' + (x + w - 4) + ' ' + y + ' L' + (x + w + 2) + ' ' + (y + roofH) + 'Z',
      fill: opt.roof || PAL.roof
    }, gg);
    el('path', { d: 'M' + (x + 4) + ' ' + (y + 1) + 'H' + (x + w - 4), stroke: PAL.roofDark, 'stroke-width': 2.2, 'stroke-linecap': 'round' }, gg);
    // 瓦垄
    var lines = '';
    for (var i = x + 7; i < x + w - 5; i += 4) lines += 'M' + i + ' ' + (y + 2) + 'L' + (i + (i - cx) * 0.12) + ' ' + (y + roofH - 1);
    el('path', { d: lines, stroke: PAL.roofEdge, 'stroke-width': .7, opacity: .8 }, gg);
    return gg;
  }

  // 幌子：铺子门口挂的小旗
  function banner(g, x, y, tag) {
    el('path', { d: 'M' + x + ' ' + y + 'v20', stroke: PAL.wood, 'stroke-width': 1.2 }, g);
    el('rect', { x: x + .5, y: y + 1, width: 9, height: 13, rx: 1, fill: tag[1], stroke: 'rgba(0,0,0,.15)', 'stroke-width': .5 }, g);
    txt(g, x + 5, y + 7.5, tag[0], { 'font-size': 7, fill: tag[2], 'font-weight': 700 });
  }

  function building(g, c, px, py) {
    var cx = px + C / 2, cy = py + C / 2;
    var tag = TAG[c.shop] || TAG.home;
    if (c.shop === 'yard') {
      // 四合院：四面房围一个天井
      el('rect', { x: px + 3, y: py + 3, width: C - 6, height: C - 6, rx: 2, fill: '#e9dec6', stroke: PAL.wallLine, 'stroke-width': .8 }, g);
      el('rect', { x: px + 10, y: py + 11, width: C - 20, height: C - 22, fill: '#e2d7bb' }, g);
      // 正房、倒座、两厢四面青瓦，南边留个门
      var gy = el('g', { filter: 'url(#tmShadow)' }, g);
      [[px + 4, py + 4, C - 8, 7, PAL.roofDark], [px + 4, py + 7, 6, C - 14, PAL.roof], [px + C - 10, py + 7, 6, C - 14, PAL.roof]].forEach(function (r) {
        el('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: r[4], rx: 1 }, gy);
      });
      el('rect', { x: px + 4, y: py + C - 11, width: 11, height: 7, fill: PAL.roof, rx: 1 }, gy);
      el('rect', { x: px + C - 15, y: py + C - 11, width: 11, height: 7, fill: PAL.roof, rx: 1 }, gy);
      el('rect', { x: cx - 3, y: py + C - 9, width: 6, height: 5, fill: PAL.red }, g);
      el('circle', { cx: cx, cy: cy, r: 3, fill: '#6f8f55' }, g);
      return;
    }
    if (c.shop === 'home') {
      house(g, cx, cy + 1, 28, 24, {});
      return;
    }
    // 铺子：门脸宽一点，墙刷颜色，门口挂幌子
    var wall = { grocery: '#efdfb8', flower: '#f2d9d6', cafe: '#e3cfb6' }[c.shop] || PAL.wall;
    house(g, cx + 1, cy + 1, 30, 24, { wall: wall, roof: c.shop === 'cafe' ? '#5d5148' : PAL.roof });
    banner(g, px + 3, py + 13, tag);
  }

  function landmark(g, lm) {
    var px = lm.x * C, py = lm.y * C, w = lm.w * C, h = lm.h * C;
    var gg = el('g', { 'data-lm': lm.id, class: 'tm-lm' }, g);
    // 院墙和地坪
    el('rect', { x: px + 3, y: py + 3, width: w - 6, height: h - 6, rx: 4, fill: '#e7dcc2', stroke: '#b9a57d', 'stroke-width': 1.2 }, gg);

    if (lm.id === 'market') {
      // 集市：石板广场 + 一排排摊棚
      el('rect', { x: px + 6, y: py + 6, width: w - 12, height: h - 12, rx: 3, fill: 'url(#tmSlab)', opacity: .8 }, gg);
      var colors = ['#c95a46', '#d39a3a', '#5f8f6a', '#4f7aa0', '#b56582', '#c95a46', '#5f8f6a', '#d39a3a'];
      var n = 0;
      for (var r = 0; r < 2; r++) for (var i = 0; i < 4; i++) {
        var sx = px + 14 + i * ((w - 28) / 3.2), sy = py + 16 + r * 36;
        el('path', { d: 'M' + (sx - 11) + ' ' + (sy + 8) + ' L' + sx + ' ' + (sy - 6) + ' L' + (sx + 11) + ' ' + (sy + 8) + 'Z', fill: colors[n++ % colors.length], filter: 'url(#tmShadow)' }, gg);
        el('path', { d: 'M' + (sx - 11) + ' ' + (sy + 8) + 'h22', stroke: '#fff', 'stroke-width': 1.2, 'stroke-dasharray': '3 2', opacity: .8 }, gg);
      }
      plaque(gg, px + w / 2, py + h - 14, '集市', true);
      return gg;
    }
    if (lm.id === 'sanshengbei') {
      // 三省碑：石碑 + 三个省名
      el('circle', { cx: px + w / 2, cy: py + h / 2, r: Math.min(w, h) / 2 - 8, fill: '#ddd2b6', stroke: '#b9a57d', 'stroke-width': 1 }, gg);
      el('path', { d: 'M' + (px + w / 2) + ' ' + (py + 10) + 'V' + (py + h / 2) + 'M' + (px + w / 2) + ' ' + (py + h / 2) + 'L' + (px + 14) + ' ' + (py + h - 12) + 'M' + (px + w / 2) + ' ' + (py + h / 2) + 'L' + (px + w - 14) + ' ' + (py + h - 12), stroke: '#a8946a', 'stroke-width': 1.2, 'stroke-dasharray': '3 3' }, gg);
      el('rect', { x: px + w / 2 - 7, y: py + h / 2 - 18, width: 14, height: 30, rx: 2, fill: '#8f8a7c', filter: 'url(#tmShadow)' }, gg);
      vtxt(gg, px + w / 2, py + h / 2 - 3, '三省', 6.5, { fill: '#f3eee0', 'font-weight': 700 });
      txt(gg, px + w / 2 - 30, py + 18, '豫', { 'font-size': 10, fill: PAL.inkSoft, 'font-weight': 700 });
      txt(gg, px + w / 2 + 30, py + 18, '陕', { 'font-size': 10, fill: PAL.inkSoft, 'font-weight': 700 });
      txt(gg, px + w / 2, py + h - 12, '鄂', { 'font-size': 10, fill: PAL.inkSoft, 'font-weight': 700 });
      plaque(gg, px + w / 2, py - 2, '一脚踏三省', false);
      return gg;
    }
    // 会馆：大殿 + 飞檐 + 红柱
    var cx = px + w / 2, cy = py + h / 2 + 4;
    var bw = w - 18, bh = h - 26;
    el('rect', { x: cx - bw / 2 + 4, y: cy, width: bw - 8, height: bh / 2, fill: '#efe3c8', stroke: PAL.wallLine, 'stroke-width': .8 }, gg);
    for (var k = 0; k < 4; k++) {
      el('rect', { x: cx - bw / 2 + 8 + k * (bw - 18) / 3, y: cy + 2, width: 3, height: bh / 2 - 2, fill: PAL.red }, gg);
    }
    var ry = cy - bh / 2 + 2;
    el('path', {
      d: 'M' + (cx - bw / 2 - 8) + ' ' + (cy + 2) + ' Q' + (cx - bw / 2) + ' ' + (cy - 2) + ' ' + (cx - bw / 2 + 6) + ' ' + ry
        + ' L' + (cx + bw / 2 - 6) + ' ' + ry + ' Q' + (cx + bw / 2) + ' ' + (cy - 2) + ' ' + (cx + bw / 2 + 8) + ' ' + (cy + 2) + 'Z',
      fill: '#4b5660', filter: 'url(#tmShadow)'
    }, gg);
    el('path', { d: 'M' + (cx - bw / 2 + 4) + ' ' + (ry + 1) + 'H' + (cx + bw / 2 - 4), stroke: '#2f363c', 'stroke-width': 3, 'stroke-linecap': 'round' }, gg);
    el('circle', { cx: cx - bw / 2 + 3, cy: ry - 1, r: 2, fill: '#2f363c' }, gg);
    el('circle', { cx: cx + bw / 2 - 3, cy: ry - 1, r: 2, fill: '#2f363c' }, gg);
    plaque(gg, cx, py + h - 10, lm.name, false);
    return gg;
  }

  // 牌匾式名字标签
  function plaque(g, x, y, s, hot) {
    var w = s.length * 11 + 12;
    el('rect', { x: x - w / 2, y: y - 8, width: w, height: 16, rx: 3, fill: hot ? PAL.red : '#3f3a33', opacity: .92 }, g);
    txt(g, x, y + .5, s, { 'font-size': 10, fill: '#fbf3df', 'font-weight': 700, 'letter-spacing': 1 });
  }

  /* ---------------- 玩家的地 ---------------- */
  function crop(g, c, px, py, now) {
    var cx = px + C / 2, cy = py + C / 2;
    var tag = TAG[c.crop] || ['田', '#b9ab8c', '#fff'];
    var total = c.grow || 1;
    var left = Math.max(0, (c.readyAt || 0) - now);
    var ready = left <= 0;
    var pc = ready ? 1 : Math.max(.04, 1 - left / total);
    // 苗：按生长阶段画几簇
    var stage = ready ? 3 : (pc > .66 ? 2 : (pc > .33 ? 1 : 0));
    var spots = [[-11, -10], [11, -10], [-11, 10], [11, 10]];
    spots.forEach(function (s) {
      var r = 2 + stage * 1.2;
      el('circle', { cx: cx + s[0], cy: cy + s[1], r: r, fill: stage >= 2 ? '#6f9a4f' : '#8fb36a' }, g);
      if (stage === 3) el('circle', { cx: cx + s[0] + 1.5, cy: cy + s[1] - 1, r: 2, fill: tag[1] }, g);
    });
    // 中间一枚作物章 + 进度环
    var R = 9.5, L = 2 * Math.PI * R;
    el('circle', { cx: cx, cy: cy, r: R + 2.5, fill: PAL.paper, opacity: .92 }, g);
    var ring = el('circle', {
      cx: cx, cy: cy, r: R, fill: 'none', stroke: ready ? PAL.ready : '#d6a64b', 'stroke-width': 2.4,
      'stroke-dasharray': (L * pc).toFixed(1) + ' ' + L.toFixed(1), transform: 'rotate(-90 ' + cx + ' ' + cy + ')',
      'stroke-linecap': 'round', class: 'tm-ring'
    }, g);
    ring.setAttribute('data-ready', c.readyAt || 0);
    ring.setAttribute('data-grow', total);
    el('circle', { cx: cx, cy: cy, r: 7, fill: tag[1] }, g);
    txt(g, cx, cy + .5, tag[0], { 'font-size': 8, fill: tag[2], 'font-weight': 700 });
    if (ready) el('circle', { cx: cx, cy: cy, r: R + 3, fill: 'none', stroke: PAL.ready, 'stroke-width': 1.5, class: 'tm-pulse' }, g);
  }

  function drawPlots(g, top, now) {
    var me = st.me;
    for (var y = 0; y < st.H; y++) for (var x = 0; x < st.W; x++) {
      var c = cell(x, y);
      if (!c) continue;
      var t = c.terrain;
      if (t !== 'lot' && t !== 'field' && t !== 'hill') continue;
      var px = x * C, py = y * C;
      var inset = 2.5;
      if (!c.owner) {
        if (t === 'lot') {
          el('rect', { x: px + inset, y: py + inset, width: C - 2 * inset, height: C - 2 * inset, rx: 4, fill: PAL.lot, stroke: PAL.lotLine, 'stroke-width': 1, 'stroke-dasharray': '3 2.5' }, g);
        } else if (t === 'field') {
          el('rect', { x: px + inset, y: py + inset, width: C - 2 * inset, height: C - 2 * inset, rx: 3, fill: 'url(#tmRows)', opacity: .9 }, g);
        } else {
          el('rect', { x: px + inset + 1, y: py + inset + 1, width: C - 2 * inset - 2, height: C - 2 * inset - 2, rx: 6, fill: 'none', stroke: PAL.hillRidge, 'stroke-width': .8, 'stroke-dasharray': '2 3', opacity: .8 }, g);
        }
        continue;
      }
      var mine = c.owner === me;
      var col = c.ownerFg || '#888';
      // 地块底：盖了房是院子地坪，种地是翻过的土
      el('rect', {
        x: px + inset, y: py + inset, width: C - 2 * inset, height: C - 2 * inset, rx: 4,
        fill: c.kind === 'shop' ? '#efe7d4' : 'url(#tmSoil)',
        stroke: col, 'stroke-width': mine ? 2.6 : 1.8
      }, g);
      if (c.kind === 'shop') building(g, c, px, py);
      else if (c.crop) crop(g, c, px, py, now);
      // 主人标记：左上角一个色点
      el('circle', { cx: px + 7, cy: py + 7, r: mine ? 4.2 : 3.4, fill: col, stroke: '#fff', 'stroke-width': 1.2 }, g);
      // 家的门牌放在最上层，免得被隔壁房子盖住
      if (c.home) {
        var nm = String(c.ownerName || '').slice(0, 4) + '家';
        var w = nm.length * 9 + 10;
        var lg = el('g', null, top);
        el('rect', { x: px + C / 2 - w / 2, y: py + C - 7, width: w, height: 13, rx: 6.5, fill: col, stroke: '#fff', 'stroke-width': 1 }, lg);
        txt(lg, px + C / 2, py + C - .5, nm, { 'font-size': 8.5, fill: '#fff', 'font-weight': 700 });
      }
    }
  }

  /* ---------------- 选中框 ---------------- */
  function drawSel() {
    var g = st.sel;
    while (g.firstChild) g.removeChild(g.firstChild);
    if (st.selX < 0) return;
    var px = st.selX * C, py = st.selY * C;
    var lm = st.selLm;
    var w = C, h = C;
    if (lm) { px = lm.x * C; py = lm.y * C; w = lm.w * C; h = lm.h * C; }
    el('rect', { x: px + .5, y: py + .5, width: w - 1, height: h - 1, rx: 5, fill: 'rgba(255,107,91,.12)', stroke: PAL.mine, 'stroke-width': 2.6 }, g);
    var k = 8;
    var corners = 'M' + (px - 3) + ' ' + (py - 3 + k) + 'v' + -k + 'h' + k
      + 'M' + (px + w + 3 - k) + ' ' + (py - 3) + 'h' + k + 'v' + k
      + 'M' + (px + w + 3) + ' ' + (py + h + 3 - k) + 'v' + k + 'h' + -k
      + 'M' + (px - 3 + k) + ' ' + (py + h + 3) + 'h' + -k + 'v' + -k;
    el('path', { d: corners, stroke: PAL.mine, 'stroke-width': 2.2, fill: 'none', 'stroke-linecap': 'round' }, g);
  }

  /* ---------------- 视角 ---------------- */
  function applyCam() {
    st.cam.setAttribute('transform', 'translate(' + st.tx.toFixed(1) + ' ' + st.ty.toFixed(1) + ') scale(' + st.k.toFixed(4) + ')');
  }
  function minK() {
    return Math.min(st.vw / (st.W * C), st.vh / (st.H * C));
  }
  function clampCam() {
    var mk = minK();
    st.k = Math.max(mk * 0.95, Math.min(mk * 4.5, st.k));
    var mw = st.W * C * st.k, mh = st.H * C * st.k;
    var pad = 40;
    if (mw <= st.vw) st.tx = (st.vw - mw) / 2;
    else st.tx = Math.min(pad, Math.max(st.vw - mw - pad, st.tx));
    if (mh <= st.vh) st.ty = (st.vh - mh) / 2;
    else st.ty = Math.min(pad, Math.max(st.vh - mh - pad, st.ty));
  }
  function zoomAt(f, sx, sy) {
    var k0 = st.k;
    st.k = st.k * f;
    clampCam();
    var r = st.k / k0;
    st.tx = sx - (sx - st.tx) * r;
    st.ty = sy - (sy - st.ty) * r;
    clampCam();
    applyCam();
  }
  // 把某格移到视野中间
  function centerOn(x, y, k) {
    if (k) st.k = k;
    clampCam();
    st.tx = st.vw / 2 - (x + .5) * C * st.k;
    st.ty = st.vh / 2 - (y + .5) * C * st.k;
    clampCam();
    applyCam();
  }
  function measure() {
    var r = st.el.getBoundingClientRect();
    st.vw = r.width || 360;
    st.vh = r.height || 420;
    st.svg.setAttribute('viewBox', '0 0 ' + st.vw + ' ' + st.vh);
  }
  function fit() {
    measure();
    // 手机竖屏：宽度铺满后再放大一点，镇中心在视野里
    var mk = Math.min(st.vw / (st.W * C), st.vh / (st.H * C));
    var k = st.vw < 560 ? (st.vw / (st.W * C)) * 2.1 : mk * 1.15;
    var focus = myCenter() || { x: 11, y: 9 };
    centerOn(focus.x, focus.y, k);
  }
  function myCenter() {
    if (!st.data) return null;
    var sx = 0, sy = 0, n = 0;
    st.data.plots.forEach(function (p) { if (p.owner && p.owner === st.me) { sx += p.x; sy += p.y; n++; } });
    return n ? { x: sx / n, y: sy / n } : null;
  }

  /* ---------------- 手势 ---------------- */
  function bindGestures() {
    var pts = {};
    var start = null;
    var moved = false;
    function local(e) {
      var r = st.svg.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function snapshot() {
      var ids = Object.keys(pts);
      if (ids.length === 1) {
        var p = pts[ids[0]];
        start = { mode: 'pan', x: p.x, y: p.y, tx: st.tx, ty: st.ty };
      } else if (ids.length >= 2) {
        var a = pts[ids[0]], b = pts[ids[1]];
        start = {
          mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: st.k,
          cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, tx: st.tx, ty: st.ty
        };
      } else start = null;
    }
    st.svg.addEventListener('pointerdown', function (e) {
      if (e.button && e.button !== 0) return;
      st.svg.setPointerCapture && st.svg.setPointerCapture(e.pointerId);
      pts[e.pointerId] = local(e);
      if (Object.keys(pts).length === 1) moved = false;
      snapshot();
    });
    st.svg.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !start) return;
      pts[e.pointerId] = local(e);
      var ids = Object.keys(pts);
      if (start.mode === 'pan' && ids.length === 1) {
        var p = pts[ids[0]];
        var dx = p.x - start.x, dy = p.y - start.y;
        if (!moved && Math.hypot(dx, dy) < 6) return;
        moved = true;
        st.tx = start.tx + dx; st.ty = start.ty + dy;
        clampCam(); applyCam();
      } else if (start.mode === 'pinch' && ids.length >= 2) {
        moved = true;
        var a = pts[ids[0]], b = pts[ids[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        var cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        var k0 = st.k;
        st.k = start.k * d / start.d;
        clampCam();
        // 以双指中点为锚缩放，并跟随中点平移
        var r = st.k / start.k;
        st.tx = cx - (start.cx - start.tx) * r;
        st.ty = cy - (start.cy - start.ty) * r;
        clampCam(); applyCam();
        if (k0 === st.k && false) return;
      }
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      var p = pts[e.pointerId];
      delete pts[e.pointerId];
      var left = Object.keys(pts).length;
      if (!left && !moved) tap(p.x, p.y);
      snapshot();
    }
    st.svg.addEventListener('pointerup', up);
    st.svg.addEventListener('pointercancel', function (e) { delete pts[e.pointerId]; moved = true; snapshot(); });
    st.svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var p = local(e);
      zoomAt(Math.exp(-e.deltaY * 0.0022), p.x, p.y);
    }, { passive: false });
    st.svg.addEventListener('dblclick', function (e) {
      var p = local(e);
      zoomAt(1.6, p.x, p.y);
    });
  }

  function tap(sx, sy) {
    var mx = (sx - st.tx) / st.k, my = (sy - st.ty) / st.k;
    var x = Math.floor(mx / C), y = Math.floor(my / C);
    var c = cell(x, y);
    if (!c) return;
    if (c.terrain === 'landmark') {
      var lm = (st.lms || []).filter(function (l) { return l.id === c.landmark; })[0];
      if (lm) { select(x, y, lm); if (st.opts.onLandmark) st.opts.onLandmark(lm); }
      return;
    }
    if (c.terrain === 'lot' || c.terrain === 'field' || c.terrain === 'hill') {
      select(x, y);
      if (st.opts.onPick) st.opts.onPick({ x: x, y: y });
      return;
    }
    if (st.opts.onPick) st.opts.onPick({ x: x, y: y, info: c });
    select(-1, -1);
  }

  function select(x, y, lm) {
    st.selX = x; st.selY = y; st.selLm = lm || null;
    drawSel();
  }

  /* ---------------- 对外 ---------------- */
  function signature(d) {
    var s = [st.me];
    (d.plots || []).forEach(function (p) {
      if (!p.owner) return;
      s.push(p.x + ',' + p.y + ',' + p.owner + ',' + (p.kind || '') + ',' + (p.shop || p.crop || '') + ',' + (p.home ? 1 : 0) + ',' + (p.readyAt || 0));
    });
    return s.join('|');
  }

  function render() {
    var now = Date.now() - (st.skew || 0);
    var layer = st.layer;
    while (layer.firstChild) layer.removeChild(layer.firstChild);
    var lot = el('g', null, layer);
    var lmG = el('g', null, layer);
    var top = el('g', null, layer);
    drawPlots(lot, top, now);
    (st.lms || []).forEach(function (lm) { landmark(lmG, lm); });
  }

  var TownMap = {
    init: function (opts) {
      st.opts = opts || {};
      st.el = opts.el;
      st.svg = el('svg', { class: 'tm-svg', width: '100%', height: '100%', 'aria-label': '荆紫关小镇地图' });
      st.el.appendChild(st.svg);
      defs(st.svg);
      st.cam = el('g', null, st.svg);
      st.base = el('g', null, st.cam);
      st.layer = el('g', null, st.cam);
      st.labels = el('g', { 'pointer-events': 'none' }, st.cam);
      st.sel = el('g', { 'pointer-events': 'none' }, st.cam);
      bindGestures();
      var ro = window.ResizeObserver ? new ResizeObserver(function () {
        var w0 = st.vw, h0 = st.vh;
        measure();
        if (!st.fitted && st.data && st.vw > 0) { st.fitted = true; fit(); return; }
        // 尺寸变化时保持视野中心不动
        st.tx += (st.vw - w0) / 2; st.ty += (st.vh - h0) / 2;
        clampCam(); applyCam();
      }) : null;
      if (ro) ro.observe(st.el);
      return true;
    },
    setWorld: function (d, meId) {
      if (!d || !d.plots) return;
      var first = !st.data;
      st.me = meId || '';
      st.data = d;
      st.W = (d.cfg && d.cfg.w) || st.W;
      st.H = (d.cfg && d.cfg.h) || st.H;
      st.lms = (d.cfg && d.cfg.landmarks) || [];
      st.skew = d.now ? Date.now() - d.now : 0;
      if (first) {
        drawBase(st.base);
        drawRoads(st.base);
        drawLabels(st.labels);
      }
      var sig = signature(d);
      if (sig !== st.sig) { st.sig = sig; render(); }
      if (first) {
        measure();
        if (st.vw > 0 && st.el.offsetParent) { st.fitted = true; fit(); }
      }
    },
    // 每秒推进进度环
    tick: function () {
      if (!st.layer) return;
      var now = Date.now() - (st.skew || 0);
      var stale = false;
      st.layer.querySelectorAll('.tm-ring').forEach(function (r) {
        var ready = +r.getAttribute('data-ready'), grow = +r.getAttribute('data-grow') || 1;
        var left = ready - now;
        if (left <= 0) { if (r.getAttribute('stroke') !== PAL.ready) stale = true; return; }
        var R = +r.getAttribute('r'), L = 2 * Math.PI * R;
        r.setAttribute('stroke-dasharray', (L * Math.max(.04, 1 - left / grow)).toFixed(1) + ' ' + L.toFixed(1));
      });
      if (stale) { st.sig = ''; render(); }
    },
    select: function (x, y) {
      select(x, y);
      if (x >= 0) {
        var sx = st.tx + (x + .5) * C * st.k, sy = st.ty + (y + .5) * C * st.k;
        if (sx < 30 || sy < 30 || sx > st.vw - 30 || sy > st.vh - 120) centerOn(x, y);
      }
    },
    clear: function () { select(-1, -1); },
    zoom: function (f) { zoomAt(f, st.vw / 2, st.vh / 2); },
    focusMine: function () {
      var c = myCenter();
      if (c) centerOn(c.x, c.y, Math.max(st.k, minK() * 2.2));
      else centerOn(13, 10, minK() * 1.8);
      return !!c;
    },
    screenOf: function (x, y) { return { x: st.tx + (x + .5) * C * st.k, y: st.ty + (y + .3) * C * st.k }; },
    burst: function () {},
    setActive: function () {},
    focus: function (x, y) { centerOn(x, y, Math.max(st.k, minK() * 2.2)); },
    resize: function () { measure(); if (!st.fitted && st.data) { st.fitted = true; fit(); } else { clampCam(); applyCam(); } }
  };

  window.TownMap = TownMap;
})();
