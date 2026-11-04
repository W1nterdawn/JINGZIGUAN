/* 荆紫关 · 世界地图（Three.js）
 * 15x11 的共享沙盘：所有人在同一张图上买地、种地、建房。
 * 地块底板合并成一个几何体，保证手机端也不卡；建筑和作物单独摆。
 */
var Town3D = (function () {
  'use strict';

  var W = 15, H = 11, CELL = 1.62;

  var PAL = {
    grass: 0xd9e0b6, grass2: 0xccd6a6, grassOut: 0xc9d3a6,
    rim: 0xe8ddbd, rimSide: 0xcfc1a0,
    soil: 0xc0a071, soil2: 0xa88752,
    water: 0x7fb5c7, waterDeep: 0x6aa6ba,
    stone: 0xd2ccba, stone2: 0xbdb7a6,
    wall: 0xf5efe2, wall2: 0xe9dfc9,
    tile: 0x5a6d6c, tile2: 0x445554,
    wood: 0xb1936a, wood2: 0x8d7250,
    leaf: 0x7ba26e, leaf2: 0x92b57d, leaf3: 0x6b9463,
    trunk: 0x8a6a4a,
    hill: 0xaac1ab, hill2: 0x97b39d,
    red: 0xc2563a, gold: 0xd8ab4e
  };

  var MATS = {};
  function matOf(color, flat, extra) {
    var key = 'c' + color + (flat ? 'f' : '') + (extra ? JSON.stringify(extra) : '');
    if (MATS[key]) return MATS[key];
    var opt = { color: color };
    if (!flat) opt.flatShading = true;
    if (extra) Object.keys(extra).forEach(function (k) { opt[k] = extra[k]; });
    MATS[key] = new THREE.MeshLambertMaterial(opt);
    return MATS[key];
  }

  function meshOf(geo, color, flat) { return new THREE.Mesh(geo, matOf(color, flat)); }
  function box(w, h, d, color, flat) { return meshOf(new THREE.BoxGeometry(w, h, d), color, flat); }

  function shadowTex() {
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(70,60,40,0.34)');
    gr.addColorStop(0.6, 'rgba(70,60,40,0.14)');
    gr.addColorStop(1, 'rgba(70,60,40,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    var t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }
  var SHADOW_TEX = null;

  function shadowBlob(w, d) {
    if (!SHADOW_TEX) SHADOW_TEX = shadowTex();
    var m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, depthWrite: false })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.012;
    m.renderOrder = 1;
    return m;
  }

  function waterTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    g.fillStyle = '#7fb5c7';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,.34)';
    g.lineWidth = 1.6;
    for (var i = 0; i < 9; i++) {
      g.beginPath();
      var y = 8 + i * 14;
      g.moveTo(0, y);
      for (var x = 0; x <= 128; x += 8) g.lineTo(x, y + Math.sin(x * 0.07 + i) * 2.4);
      g.stroke();
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
    return t;
  }

  /* ---------------- 合并几何：165 块地一次画完 ---------------- */
  var FACES = [
    { n: [0, 1, 0], v: [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]] },
    { n: [0, -1, 0], v: [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]] },
    { n: [0, 0, 1], v: [[-1, -1, 1], [-1, 1, 1], [1, 1, 1], [1, -1, 1]] },
    { n: [0, 0, -1], v: [[1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, -1]] },
    { n: [1, 0, 0], v: [[1, -1, 1], [1, 1, 1], [1, 1, -1], [1, -1, -1]] },
    { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]] }
  ];

  function Builder() {
    this.pos = []; this.norm = []; this.col = []; this.idx = []; this.n = 0;
    this.c = new THREE.Color();
  }
  Builder.prototype.box = function (w, h, d, x, y, z, color) {
    var hw = w / 2, hh = h / 2, hd = d / 2;
    var col = this.c.setHex(color);
    var r = col.r, g = col.g, b = col.b;
    for (var f = 0; f < FACES.length; f++) {
      var face = FACES[f];
      var shade = face.n[1] === 1 ? 1 : (face.n[1] === -1 ? 0.80 : (f % 2 ? 0.90 : 0.96));
      for (var i = 0; i < 4; i++) {
        var v = face.v[i];
        this.pos.push(x + v[0] * hw, y + v[1] * hh, z + v[2] * hd);
        this.norm.push(face.n[0], face.n[1], face.n[2]);
        this.col.push(r * shade, g * shade, b * shade);
      }
      var o = this.n;
      this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      this.n += 4;
    }
    return this;
  };
  Builder.prototype.build = function () {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setIndex(this.idx);
    return geo;
  };

  /* ---------------- 场景状态 ---------------- */
  var S = null;

  function gx2x(gx) { return (gx - (W - 1) / 2) * CELL; }
  function gy2z(gy) { return (gy - (H - 1) / 2) * CELL; }

  // 和 world.js 的 riverRow 保持一致
  function riverRow(gx) {
    return 10.4 + Math.sin((gx / W) * Math.PI * 1.6) * 0.12;
  }
  function riverZ(gx) { return gy2z(riverRow(gx)); }

  function terrainAt(gx, gy) {
    if (Math.abs(gy - riverRow(gx)) < 1.15) return 'water';
    if (gy <= 0) return 'street';
    if ((gx <= 1 || gx >= W - 2) && gy >= H - 3) return 'hill';
    return 'grass';
  }

  function ribbon(zAt, halfW, x0, x1, seg, y) {
    var pos = [], uv = [], idx = [];
    for (var i = 0; i <= seg; i++) {
      var t = i / seg;
      var x = x0 + (x1 - x0) * t;
      var z = zAt(x);
      pos.push(x, y, z - halfW, x, y, z + halfW);
      uv.push(t * 6, 0, t * 6, 1);
      if (i < seg) {
        var b = i * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /* ---------------- 地形 ---------------- */
  function buildGround(root) {
    // 台基：整块地图像放在桌上的一方沙盘
    var bw = W * CELL + 0.7, bd = H * CELL + 3.0;
    var base = box(bw, 0.55, bd, 0xc9bb9c);
    base.position.set(0, -0.28, -0.1);
    root.add(base);
    var lip = box(bw + 0.2, 0.10, bd + 0.2, 0xb5a686);
    lip.position.set(0, -0.52, -0.1);
    root.add(lip);

    var b = new Builder();
    for (var gy = 0; gy < H; gy++) {
      for (var gx = 0; gx < W; gx++) {
        var t = terrainAt(gx, gy);
        if (t === 'water') continue;
        var x = gx2x(gx), z = gy2z(gy);
        // 田地像一整片：缝只有 1%，用土色田埂分隔
        var rim = 0xbcc79b, top;
        if (t === 'street') { rim = PAL.stone2; top = PAL.stone; }
        else if (t === 'hill') { rim = 0xc0c49c; top = 0xbfc79a; }
        else { top = PAL.grass; }
        b.box(CELL * 0.998, 0.09, CELL * 0.998, x, 0.045, z, rim);
        b.box(CELL * 0.978, 0.03, CELL * 0.978, x, 0.105, z, top);
      }
    }
    // 荒地里零星几撮草，别让空地太空
    for (var ty = 0; ty < H; ty++) {
      for (var tx = 0; tx < W; tx++) {
        if (terrainAt(tx, ty) !== 'grass') continue;
        if (Math.random() > 0.55) continue;
        var n = 2 + Math.floor(Math.random() * 3);
        for (var k = 0; k < n; k++) {
          var ox = (Math.random() - 0.5) * CELL * 0.7;
          var oz = (Math.random() - 0.5) * CELL * 0.7;
          var hh = 0.10 + Math.random() * 0.09;
          b.box(0.05, hh, 0.05, gx2x(tx) + ox, 0.12 + hh / 2, gy2z(ty) + oz,
            [PAL.leaf2, PAL.leaf3, 0xbcc9a0][k % 3]);
        }
      }
    }

    var mesh = new THREE.Mesh(b.build(),
      new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    root.add(mesh);
  }

  function buildRiver(root) {
    var zAt = function (x) { return riverZ(x / CELL + (W - 1) / 2); };

    var beach = new THREE.Mesh(
      ribbon(zAt, CELL * 0.88, gx2x(-1.0), gx2x(W), 90, 0.02),
      matOf(PAL.rim, false, { transparent: true, opacity: 0.95, side: THREE.DoubleSide })
    );
    root.add(beach);

    var water = new THREE.Mesh(
      ribbon(zAt, CELL * 0.80, gx2x(-1.0), gx2x(W), 90, 0.06),
      new THREE.MeshLambertMaterial({
        map: waterTexture(), color: 0xffffff, transparent: true, opacity: 0.95, side: THREE.DoubleSide
      })
    );
    root.add(water);
    S.water = water;

    var wn = waterTexture();
    wn.repeat.set(2, 3);
    var wave = new THREE.Mesh(
      ribbon(zAt, CELL * 0.52, gx2x(-1.0), gx2x(W), 80, 0.075),
      new THREE.MeshBasicMaterial({ map: wn, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
    );
    root.add(wave);
  }

  function buildStreet(root) {
    var list = [
      { x: -9.0, w: 1.5, h: 0.92, d: 1.15, s: -0.03 },
      { x: -7.3, w: 1.62, h: 1.04, d: 1.2, s: 0.02 },
      { x: -5.5, w: 1.48, h: 0.86, d: 1.12, s: -0.02 },
      { x: -3.8, w: 1.72, h: 1.10, d: 1.24, s: 0.01 },
      { x: -2.0, w: 1.55, h: 0.95, d: 1.16, s: -0.01 },
      { x: -0.2, w: 1.46, h: 1.02, d: 1.12, s: 0.02 },
      { x: 1.6, w: 1.66, h: 0.90, d: 1.2, s: -0.02 },
      { x: 3.4, w: 1.52, h: 1.06, d: 1.14, s: 0.01 },
      { x: 5.2, w: 1.6, h: 0.94, d: 1.18, s: -0.01 },
      { x: 7.0, w: 1.44, h: 1.0, d: 1.1, s: 0.02 },
      { x: 8.7, w: 1.5, h: 0.88, d: 1.14, s: 0 }
    ];
    // 街前灯笼柱
    for (var li = 0; li < 7; li++) {
      var lx = -9.6 + li * 3.2;
      var pole = box(0.07, 0.82, 0.07, PAL.wood2);
      pole.position.set(lx, 0.41, gy2z(0) + CELL * 0.62);
      root.add(pole);
      var lamp = meshOf(new THREE.SphereGeometry(0.11, 8, 7), 0xd9583f);
      lamp.position.set(lx, 0.86, gy2z(0) + CELL * 0.62);
      root.add(lamp);
      var cap = box(0.16, 0.04, 0.16, PAL.tile2);
      cap.position.set(lx, 0.95, gy2z(0) + CELL * 0.62);
      root.add(cap);
    }

    var walls = [PAL.wall, PAL.wall2, 0xefe3cd, 0xe8dcc4];
    list.forEach(function (o, i) {
      var h = buildHouse({
        w: o.w, d: o.d, h: o.h, sign: i % 3 === 0, lantern: i % 2 === 0,
        wall: walls[i % walls.length],
        tile: i % 4 === 2 ? PAL.tile2 : PAL.tile,
        signColor: [PAL.red, 0x7a8f62, 0x5c7f92][i % 3]
      });
      h.position.set(o.x, 0, gy2z(0) - CELL * 0.62);
      h.rotation.y = o.s;
      h.add(shadowBlob(o.w * 1.5, o.d * 1.5));
      root.add(h);
    });
  }

  function buildHills(root) {
    // 连绵的远山：几层低矮的山影叠在一起
    var rows = [
      { z: -13.6, c: 0xbecbb6, h: 1.5, w: 3.2 },
      { z: -12.4, c: 0xaec0a8, h: 1.9, w: 2.8 }
    ];
    rows.forEach(function (row) {
      for (var x = -17; x <= 17; x += row.w * 0.62) {
        var m = new THREE.Mesh(
          new THREE.ConeGeometry(row.w * (0.7 + Math.random() * 0.4), row.h * (0.7 + Math.random() * 0.5), 6),
          matOf(row.c)
        );
        m.position.set(x + (Math.random() - 0.5) * 1.2, row.h * 0.42 - 0.2, row.z + (Math.random() - 0.5) * 0.6);
        m.rotation.y = Math.random() * Math.PI;
        m.scale.y = 0.72;
        root.add(m);
      }
    });
  }

  function buildTree(x, z, s) {
    var g = new THREE.Group();
    var trunk = meshOf(new THREE.CylinderGeometry(0.065 * s, 0.10 * s, 0.40 * s, 5), PAL.trunk);
    trunk.position.y = 0.20 * s;
    g.add(trunk);
    [[0, 0.62, 0.40, PAL.leaf], [0.18, 0.50, 0.28, PAL.leaf2], [-0.19, 0.54, 0.26, PAL.leaf3]]
      .forEach(function (c) {
        var b = meshOf(new THREE.IcosahedronGeometry(c[2] * s, 0), c[3]);
        b.position.set(c[0] * s, c[1] * s, 0);
        g.add(b);
      });
    g.add(shadowBlob(1.0 * s, 1.0 * s));
    return g;
  }

  function buildTrees(root) {
    var edge = [];
    for (var gx = -1; gx <= W; gx++) {
      edge.push([gx2x(gx) + (Math.random() - 0.5) * 0.5, gy2z(1.3) + (Math.random() - 0.5) * 0.3]);
      edge.push([gx2x(gx) + (Math.random() - 0.5) * 0.5, gy2z(H - 0.55) + (Math.random() - 0.5) * 0.35]);
    }
    for (var gy = 1; gy < H; gy++) {
      edge.push([gx2x(-0.9), gy2z(gy) + (Math.random() - 0.5) * 0.5]);
      edge.push([gx2x(W - 0.1), gy2z(gy) + (Math.random() - 0.5) * 0.5]);
    }
    // 老街背后再挡一层，别让画面顶上直接切边
    for (var bx2 = -1.2; bx2 <= W + 1.2; bx2 += 1.1) {
      edge.push([gx2x(bx2) + (Math.random() - 0.5) * 0.4, gy2z(-1.35) - Math.random() * 0.5]);
    }

    edge.forEach(function (p) {
      var gx = p[0] / CELL + (W - 1) / 2;
      var gy = p[1] / CELL + (H - 1) / 2;
      if (Math.abs(gy - riverRow(gx)) < 1.7) return;
      root.add(buildTree(p[0], p[1], 0.78 + Math.random() * 0.5));
    });

    for (var i = 0; i < 18; i++) {
      var bx = gx2x(Math.random() * (W - 1));
      var bz = gy2z(Math.random() * (H - 1));
      var bgy = bz / CELL + (H - 1) / 2;
      if (Math.abs(bgy - riverRow(bx / CELL + (W - 1) / 2)) < 1.6) continue;
      var bush = meshOf(new THREE.IcosahedronGeometry(0.14 + Math.random() * 0.1, 0),
        [PAL.leaf, PAL.leaf2, PAL.leaf3][i % 3]);
      bush.scale.y = 0.7;
      bush.position.set(bx, 0.12, bz);
      root.add(bush);
    }
  }

  /* ---------------- 房屋 ---------------- */
  function gableRoof(w, d, rh, color) {
    var hw = w / 2, hd = d / 2;
    var v = [-hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd, -hw, rh, 0, hw, rh, 0];
    var idx = [0, 1, 5, 0, 5, 4, 3, 4, 5, 3, 5, 2, 0, 4, 3, 1, 2, 5];
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, matOf(color, true, { side: THREE.DoubleSide }));
  }

  function buildHouse(opts) {
    var w = opts.w, d = opts.d, h = opts.h;
    var g = new THREE.Group();

    var plinth = box(w * 1.04, 0.1, d * 1.04, PAL.stone);
    plinth.position.y = 0.05;
    g.add(plinth);

    var wall = box(w, h, d, opts.wall || PAL.wall);
    wall.position.y = h / 2 + 0.08;
    g.add(wall);

    var rh = opts.rh || Math.max(0.24, w * 0.28);
    var eave = box(w * 1.03, 0.05, d * 1.03, PAL.tile2);
    eave.position.y = h + 0.055;
    g.add(eave);

    var roof = gableRoof(w * 1.06, d * 1.14, rh, opts.tile || PAL.tile);
    roof.position.y = h + 0.08;
    g.add(roof);

    var winColor = opts.winColor || 0x8fa6a8;
    if (opts.door !== false) {
      var door = box(w * 0.24, h * 0.52, 0.05, opts.doorColor || PAL.wood2);
      door.position.set(0, h * 0.34, d / 2 + 0.02);
      g.add(door);
      var lintel = box(w * 0.30, 0.05, 0.07, PAL.wood);
      lintel.position.set(0, h * 0.60, d / 2 + 0.03);
      g.add(lintel);
    }
    [-w * 0.31, w * 0.31].forEach(function (x) {
      var win = box(w * 0.13, h * 0.17, 0.04, winColor);
      win.position.set(x, h * 0.48 + 0.08, d / 2 + 0.02);
      g.add(win);
    });
    if (opts.sign) {
      var sg = box(w * 0.52, 0.16, 0.06, opts.signColor || PAL.red);
      sg.position.set(0, h * 0.84, d / 2 + 0.04);
      g.add(sg);
      var sg2 = box(w * 0.56, 0.04, 0.10, PAL.tile2);
      sg2.position.set(0, h * 0.93, d / 2 + 0.05);
      g.add(sg2);
    }
    if (opts.lantern) {
      [-w * 0.4, w * 0.4].forEach(function (x) {
        var l = meshOf(new THREE.SphereGeometry(0.045, 8, 6), 0xd9583f);
        l.position.set(x, h * 0.76, d / 2 + 0.08);
        g.add(l);
      });
    }
    return g;
  }

  /* ---------------- 作物 ---------------- */
  function cropMesh(key, stage) {
    var g = new THREE.Group();
    if (key === 'melon') {
      for (var i = 0; i < 3; i++) {
        var m = meshOf(new THREE.SphereGeometry(0.15 + stage * 0.15, 9, 7), 0x5f8f52);
        m.scale.set(1, 0.78, 1);
        m.position.set((i - 1) * 0.33, 0.14 + stage * 0.13, (i % 2) * 0.2 - 0.1);
        g.add(m);
      }
      return g;
    }
    var col = key === 'tomato' ? 0x6f9c5e : (key === 'berry' ? 0x76a05f : 0x7fae63);
    var fruit = key === 'tomato' ? 0xd4553f : (key === 'berry' ? 0xc93f4f : 0xe8e2cd);
    var n = key === 'berry' ? 4 : 5;
    for (var k = 0; k < n; k++) {
      var leaf = meshOf(new THREE.ConeGeometry(0.075 + stage * 0.05, 0.28 + stage * 0.30, 4), col);
      leaf.position.set((Math.random() - 0.5) * 0.5, 0.14 + stage * 0.15, (Math.random() - 0.5) * 0.5);
      leaf.rotation.z = (Math.random() - 0.5) * 0.3;
      g.add(leaf);
      if (stage > 0.7 && k < 3) {
        var f = meshOf(new THREE.SphereGeometry(0.055, 6, 5), fruit);
        f.position.set(leaf.position.x + 0.04, 0.19 + stage * 0.19, leaf.position.z + 0.03);
        g.add(f);
      }
    }
    return g;
  }

  /* ---------------- 单块地上的东西 ---------------- */
  function plotObjects(p, mine) {
    var g = new THREE.Group();
    g.position.set(gx2x(p.x), 0.24, gy2z(p.y));

    if (p.owner) {
      var soil = box(CELL * 0.90, 0.05, CELL * 0.90, PAL.soil2);
      soil.position.y = -0.02;
      g.add(soil);
      for (var r = 0; r < 3; r++) {
        var ridge = box(CELL * 0.76, 0.05, 0.17, 0xbb9c6a);
        ridge.position.set(0, 0.02, -CELL * 0.26 + r * CELL * 0.26);
        g.add(ridge);
      }
    }

    if (p.kind === 'shop') {
      var known = {
        home: { w: 1.02, d: 0.84, h: 0.62, sign: false },
        yard: { w: 1.18, d: 0.96, h: 0.68, sign: false },
        grocery: { w: 1.08, d: 0.88, h: 0.68, sign: true, signColor: PAL.red },
        flower: { w: 1.06, d: 0.86, h: 0.66, sign: true, signColor: 0xc06b84 },
        cafe: { w: 1.10, d: 0.90, h: 0.70, sign: true, signColor: 0x6b5240 }
      };
      var o = known[p.shop] || known.home;
      var house = buildHouse({
        w: o.w, d: o.d, h: o.h, sign: o.sign, lantern: p.shop === 'cafe' || p.shop === 'flower',
        wall: p.shop === 'flower' ? 0xf7ece6 : (p.shop === 'cafe' ? 0xe6d8c3 : PAL.wall),
        tile: p.shop === 'yard' ? PAL.tile2 : PAL.tile,
        signColor: o.signColor
      });
      house.rotation.y = ((p.x * 7 + p.y * 3) % 5 - 2) * 0.03;
      g.add(house);

      var smoke = [];
      for (var i = 0; i < 3; i++) {
        var puff = meshOf(new THREE.SphereGeometry(0.07, 6, 5), 0xffffff);
        puff.material = puff.material.clone();
        puff.material.transparent = true;
        puff.material.opacity = 0.42;
        puff.position.set(o.w * 0.2, o.h + 0.28, 0);
        g.add(puff);
        smoke.push({ m: puff, t: i / 3 });
      }
      g.userData.smoke = smoke;
    } else if (p.crop) {
      var stage = 1;
      if (p.grow && p.left != null) stage = Math.max(0.15, Math.min(1, 1 - p.left / p.grow));
      var crop = cropMesh(p.crop, stage);
      crop.position.y = 0.03;
      g.add(crop);
      g.userData.crop = crop;
    }

    if (p.owner) {
      var col = mine ? 0x4b8b6a : (p.ownerFg ? parseInt(String(p.ownerFg).replace('#', ''), 16) : 0xc2563a);
      [[-1, -1], [1, 1]].forEach(function (c) {
        var post = box(0.05, 0.22, 0.05, 0x8d7250);
        post.position.set(c[0] * CELL * 0.42, 0.11, c[1] * CELL * 0.42);
        g.add(post);
      });
      var flag = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.15),
        new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide }));
      flag.position.set(CELL * 0.42, 0.30, CELL * 0.42);
      g.add(flag);
      g.userData.flag = flag;
    }

    g.add(shadowBlob(CELL * 0.9, CELL * 0.9));
    return g;
  }

  /* ---------------- 初始化 ---------------- */
  function init(opts) {
    if (!window.THREE) return false;
    var canvas = opts.canvas;
    var holder = opts.container;

    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance'
      });
    } catch (e) { return false; }
    if (!renderer || !renderer.getContext()) return false;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xf2f0e2, 42, 82);

    var cam = new THREE.PerspectiveCamera(30, 1, 0.1, 220);

    scene.add(new THREE.HemisphereLight(0xfff8ea, 0xd6dabc, 1.15));
    var sun = new THREE.DirectionalLight(0xffeecb, 0.72);
    sun.position.set(-9, 16, 10);
    scene.add(sun);
    var fill = new THREE.DirectionalLight(0xe4ecff, 0.40);
    fill.position.set(10, 8, -12);
    scene.add(fill);

    S = {
      renderer: renderer, scene: scene, cam: cam, canvas: canvas, holder: holder,
      world: [], mine: [],
      theta: 0, phi: 0.80, r: 31.5, baseR: 31.5,
      target: new THREE.Vector3(0, 0, -1.0),
      onPick: opts.onPick || null, onHover: opts.onHover || null,
      hover: -1, dragging: false, moved: false, ready: false, active: false
    };

    var root = new THREE.Group();
    scene.add(root);
    S.root = root;

    buildGround(root);
    buildRiver(root);
    buildStreet(root);
    buildHills(root);
    buildTrees(root);

    var hl = new THREE.Mesh(
      new THREE.PlaneGeometry(CELL * 0.98, CELL * 0.98),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.30, depthWrite: false })
    );
    hl.rotation.x = -Math.PI / 2;
    hl.position.y = 0.30;
    hl.visible = false;
    root.add(hl);
    S.hl = hl;

    var plane = new THREE.Mesh(new THREE.PlaneGeometry(200, 200),
      new THREE.MeshBasicMaterial({ visible: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 0.24;
    root.add(plane);
    S.pickPlane = plane;

    S.layers = new THREE.Group();
    root.add(S.layers);

    bindEvents(canvas, holder);
    resize();
    placeCamera();
    S.ready = true;
    animate();
    return true;
  }

  function resize() {
    if (!S) return;
    var w = S.holder.clientWidth || 1;
    var h = S.holder.clientHeight || 1;
    S.renderer.setSize(w, h, false);
    var aspect = w / h;
    S.cam.aspect = aspect;
    S.baseR = Math.max(31.5, 38 / Math.max(0.75, Math.min(2.0, aspect)));
    S.r = S.baseR;
    S.cam.updateProjectionMatrix();
    placeCamera();
  }

  function placeCamera() {
    if (!S) return;
    var r = S.r;
    var sp = Math.sin(S.phi), cp = Math.cos(S.phi);
    S.cam.position.set(
      S.target.x + r * sp * Math.sin(S.theta),
      S.target.y + r * cp,
      S.target.z + r * sp * Math.cos(S.theta)
    );
    S.cam.lookAt(S.target);
  }

  /* ---------------- 世界数据 -> 场景 ---------------- */
  function setWorld(payload) {
    if (!S || !S.ready) return;
    var plots = payload.plots || [];
    S.world = plots;
    var mine = {};
    (payload.mine || []).forEach(function (i) { mine[i] = 1; });

    while (S.layers.children.length) {
      var c = S.layers.children.pop();
      c.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
      });
    }

    plots.forEach(function (p) {
      if (!p.owner) return;
      var g = plotObjects(p, !!mine[p.y * W + p.x]);
      g.userData.px = p.x;
      g.userData.py = p.y;
      S.layers.add(g);
    });

    S.mine = (payload.mine || []).slice();
  }

  /* ---------------- 交互 ---------------- */
  function bindEvents(canvas) {
    var sx = 0, sy = 0, lx = 0, ly = 0;

    function pos(e) {
      var r = canvas.getBoundingClientRect();
      var t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
      return { x: t.clientX - r.left, y: t.clientY - r.top };
    }
    function down(e) {
      S.dragging = true;
      S.moved = false;
      var p = pos(e);
      sx = lx = p.x; sy = ly = p.y;
    }
    function move(e) {
      var p = pos(e);
      if (S.dragging) {
        var dx = p.x - lx, dy = p.y - ly;
        lx = p.x; ly = p.y;
        if (Math.abs(p.x - sx) + Math.abs(p.y - sy) > 6) S.moved = true;
        S.theta = Math.max(-0.45, Math.min(0.45, S.theta - dx * 0.0050));
        S.phi = Math.max(0.58, Math.min(0.92, S.phi + dy * 0.0030));
        placeCamera();
        hideHover();
        return;
      }
      hoverAt(p.x, p.y);
    }
    function up(e) {
      if (!S.dragging) return;
      S.dragging = false;
      if (S.moved) return;
      var p = pos(e);
      var hit = pick(p.x, p.y);
      if (hit && S.onPick) S.onPick(hit);
    }

    canvas.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    canvas.addEventListener('mouseleave', hideHover);

    canvas.addEventListener('touchstart', function (e) {
      if (e.touches.length > 1) return;
      down(e);
    }, { passive: true });
    canvas.addEventListener('touchmove', function (e) {
      if (e.touches.length > 1) return;
      move(e);
    }, { passive: true });
    canvas.addEventListener('touchend', function (e) {
      up(e);
    }, { passive: true });
  }

  var RAY = null;
  function pick(cx, cy) {
    if (!S) return null;
    if (!RAY) RAY = new THREE.Raycaster();
    var r = S.canvas.getBoundingClientRect();
    var ndc = new THREE.Vector2((cx / r.width) * 2 - 1, -(cy / r.height) * 2 + 1);
    RAY.setFromCamera(ndc, S.cam);
    var hits = RAY.intersectObject(S.pickPlane, false);
    if (!hits.length) return null;
    var pt = hits[0].point;
    var gx = Math.round(pt.x / CELL + (W - 1) / 2);
    var gy = Math.round(pt.z / CELL + (H - 1) / 2);
    if (gx < 0 || gy < 0 || gx >= W || gy >= H) return null;
    var t = terrainAt(gx, gy);
    if (t === 'water' || t === 'street') return null;
    return { x: gx, y: gy };
  }

  function hoverAt(cx, cy) {
    var hit = pick(cx, cy);
    if (!hit) { hideHover(); return; }
    var idx = hit.y * W + hit.x;
    if (S.hover !== idx) {
      S.hover = idx;
      S.hl.position.set(gx2x(hit.x), 0.30, gy2z(hit.y));
      S.hl.visible = true;
      if (S.onHover) S.onHover(hit);
    }
  }

  function hideHover() {
    if (!S) return;
    S.hover = -1;
    if (S.hl) S.hl.visible = false;
    if (S.onHover) S.onHover(null);
  }

  /* ---------------- 动画 ---------------- */
  var last = 0;
  function animate() {
    if (!S) return;
    requestAnimationFrame(animate);
    if (!S.active) return;
    var now = Date.now();
    if (now - last < 33) return;
    last = now;

    S.layers.children.forEach(function (g, i) {
      if (g.userData.flag) g.userData.flag.rotation.y = Math.sin(now * 0.0015 + i * 1.7) * 0.26;
      if (g.userData.smoke) {
        g.userData.smoke.forEach(function (s) {
          s.t += 0.004;
          if (s.t > 1) s.t = 0;
          s.m.position.y = 0.8 + s.t * 0.7;
          s.m.position.x = 0.2 + Math.sin(s.t * 6 + i) * 0.06;
          s.m.material.opacity = 0.40 * (1 - s.t);
          s.m.scale.setScalar(0.7 + s.t * 1.05);
        });
      }
    });

    if (S.water && S.water.material.map) {
      S.water.material.map.offset.x = (now * 0.000012) % 1;
    }
    S.renderer.render(S.scene, S.cam);
  }

  var OK = false;
  try {
    var tc = document.createElement('canvas');
    OK = !!(window.WebGLRenderingContext && (tc.getContext('webgl') || tc.getContext('experimental-webgl')));
  } catch (e) { OK = false; }

  return {
    init: init,
    resize: resize,
    setWorld: setWorld,
    available: !!(window.THREE && OK),
    setActive: function (on) { if (S) S.active = !!on; },
    state: function () { return S; },
    grid: { W: W, H: H, CELL: CELL }
  };
})();
