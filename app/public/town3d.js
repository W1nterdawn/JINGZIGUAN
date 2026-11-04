/* 荆紫关 · 小镇 3D 舞台
 * 低多边形国风小场景：丹江、石桥、老街、六块地。
 * 只依赖 three.min.js（本地 vendor），不联网。
 */
(function () {
  if (!window.THREE) { window.Town3D = { available: false }; return; }
  var THREE = window.THREE;

  /* ---------------- 配色 ---------------- */
  var PAL = {
    grass: 0xd3ddb9, grass2: 0xc6d3aa,
    rim: 0xe6dbba, rimSide: 0xd3c5a4,
    soil: 0xbb9865, soil2: 0xa58453,
    water: 0x7fb5c7,
    stone: 0xb9b3a4, stone2: 0xa39d8e,
    wall: 0xf5efe2, wall2: 0xe9dfc9,
    tile: 0x5a6d6c, tile2: 0x445554,
    wood: 0xb1936a, wood2: 0x8d7250,
    leaf: 0x7ba26e, leaf2: 0x92b57d, leaf3: 0x6b9463,
    trunk: 0x8a6a4a,
    hill: 0xaac1ab, hill2: 0x97b39d,
    red: 0xc2563a, gold: 0xd8ab4e
  };

  /* ---------------- 材质缓存 ---------------- */
  var MATS = {};
  function matOf(color, flat, extra) {
    var k = color + '|' + (flat ? 1 : 0) + '|' + (extra ? JSON.stringify(extra) : '');
    if (!MATS[k]) {
      var o = { color: color };
      if (flat) o.flatShading = true;
      if (extra) for (var x in extra) o[x] = extra[x];
      MATS[k] = new THREE.MeshLambertMaterial(o);
    }
    return MATS[k];
  }
  function meshOf(geo, color, flat) {
    var m = new THREE.Mesh(geo, matOf(color, flat !== false));
    m.castShadow = false; m.receiveShadow = false;
    return m;
  }
  function box(w, h, d, color, flat) { return meshOf(new THREE.BoxGeometry(w, h, d), color, flat); }

  /* ---------------- 假阴影贴图 ---------------- */
  var SHADOW_TEX = null;
  function shadowTex() {
    if (SHADOW_TEX) return SHADOW_TEX;
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var rg = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    rg.addColorStop(0, 'rgba(90,76,52,0.42)');
    rg.addColorStop(0.55, 'rgba(90,76,52,0.16)');
    rg.addColorStop(1, 'rgba(90,76,52,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 128, 128);
    SHADOW_TEX = new THREE.CanvasTexture(c);
    return SHADOW_TEX;
  }
  function shadowBlob(w, d) {
    var m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false, opacity: 0.9 })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.012;
    m.renderOrder = 1;
    return m;
  }

  /* ---------------- 文字标签 ---------------- */
  var LABEL_CACHE = {};
  function labelSprite(text, bg, fg) {
    var key = text + '|' + bg + '|' + fg;
    var tex = LABEL_CACHE[key];
    if (!tex) {
      var W = 256, H = 128;
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      var g = c.getContext('2d');
      var pad = 10;
      g.font = '600 54px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      var tw = Math.min(W - pad * 2, g.measureText(text).width);
      var bw = tw + 44, bh = 78;
      var x = (W - bw) / 2, y = (H - bh) / 2, r = 26;
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + bw, y, x + bw, y + bh, r);
      g.arcTo(x + bw, y + bh, x, y + bh, r);
      g.arcTo(x, y + bh, x, y, r);
      g.arcTo(x, y, x + bw, y, r);
      g.closePath();
      g.fillStyle = bg;
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,.55)';
      g.lineWidth = 3;
      g.stroke();
      g.fillStyle = fg;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, W / 2, H / 2 + 2);
      tex = new THREE.CanvasTexture(c);
      tex.minFilter = THREE.LinearFilter;
      LABEL_CACHE[key] = tex;
    }
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(1.24, 0.62, 1);
    sp.renderOrder = 6;
    return sp;
  }

  /* ---------------- 水面纹理 ---------------- */
  function waterTexture() {
    var c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    var g = c.getContext('2d');
    g.fillStyle = '#7fb5c7';
    g.fillRect(0, 0, 128, 128);
    for (var i = 0; i < 8; i++) {
      var y = 8 + i * 16 + Math.random() * 4;
      g.strokeStyle = 'rgba(255,255,255,' + (0.10 + Math.random() * 0.13).toFixed(3) + ')';
      g.lineWidth = 1.6 + Math.random();
      g.beginPath();
      for (var x = 0; x <= 128; x += 8) {
        var yy = y + Math.sin((x / 128) * Math.PI * 4 + i) * 2.2;
        x === 0 ? g.moveTo(x, yy) : g.lineTo(x, yy);
      }
      g.stroke();
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    return t;
  }

  /* ---------------- 世界 ---------------- */
  var S = null;

  function riverZ(x) { return 3.75 + Math.sin(x * 0.22) * 1.0 + Math.cos(x * 0.1) * 0.3; }

  function ribbon(zAt, halfW, x0, x1, seg, y) {
    var pos = [], uv = [], idx = [], i, x, zc, hw;
    for (i = 0; i <= seg; i++) {
      x = x0 + (x1 - x0) * i / seg;
      zc = zAt(x);
      hw = typeof halfW === 'function' ? halfW(x) : halfW;
      pos.push(x, y, zc - hw, x, y, zc + hw);
      uv.push(i / seg * 4, 0, i / seg * 4, 1);
    }
    for (i = 0; i < seg; i++) {
      var a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function buildGround(root) {
    // 岛：草皮 + 侧壁泥土
    var grass = new THREE.Mesh(new THREE.CircleGeometry(24, 64), matOf(PAL.grass, false));
    grass.rotation.x = -Math.PI / 2;
    root.add(grass);

    var side = new THREE.Mesh(new THREE.CylinderGeometry(24, 23.4, 1.2, 64, 1, true), matOf(PAL.rimSide, false));
    side.position.y = -0.55;
    root.add(side);

    var bot = new THREE.Mesh(new THREE.CircleGeometry(23.4, 64), matOf(0xb9a887, false));
    bot.rotation.x = Math.PI / 2;
    bot.position.y = -1.1;
    root.add(bot);

    // 草地上的两处浅色斑块，让大片平面不那么空
    [[-7.2, -3.4, 3.2], [6.4, 1.6, 2.6], [-5.8, 3.2, 2.2], [7.8, -3.6, 2.4]].forEach(function (p) {
      var m = new THREE.Mesh(new THREE.CircleGeometry(p[2], 18),
        matOf(PAL.grass2, false, { transparent: true, opacity: 0.5 }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(p[0], 0.006, p[1]);
      root.add(m);
    });
  }

  function buildRiver(root) {
    // 浅滩
    var beach = new THREE.Mesh(ribbon(riverZ, function (x) { return 1.58 + Math.sin(x * 0.7) * 0.14; }, -16, 16, 56, 0.014),
      matOf(PAL.rim, false, { transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
    root.add(beach);

    var water = new THREE.Mesh(ribbon(riverZ, 1.2, -16, 16, 56, 0.03),
      new THREE.MeshLambertMaterial({ map: waterTexture(), color: 0xffffff, transparent: true, opacity: 0.96, side: THREE.DoubleSide }));
    root.add(water);
    S.water = water;

    // 水边的碎石
    for (var i = 0; i < 16; i++) {
      var x = -11 + Math.random() * 22;
      var z = riverZ(x) + (Math.random() > 0.5 ? 1 : -1) * (1.95 + Math.random() * 0.35);
      var r = 0.1 + Math.random() * 0.13;
      var st = meshOf(new THREE.DodecahedronGeometry(r, 0), PAL.stone2);
      st.position.set(x, 0.02, z);
      st.rotation.set(Math.random(), Math.random(), Math.random());
      root.add(st);
    }
  }

  function buildBridge(root) {
    // 河埠头：木栈桥 + 系船桩，比拱桥更贴合小场景的尺度
    var g = new THREE.Group();
    var deck = box(1.0, 0.10, 1.5, PAL.wood);
    deck.position.set(0, 0.26, 0.75);
    g.add(deck);
    for (var i = 0; i < 4; i++) {
      var plank = box(1.25, 0.02, 0.06, PAL.wood2);
      plank.position.set(0, 0.315, 0.15 + i * 0.36);
      g.add(plank);
    }
    [-0.5, 0.5].forEach(function (x) {
      [0.1, 0.75, 1.4].forEach(function (z) {
        var post = meshOf(new THREE.CylinderGeometry(0.04, 0.045, 0.54, 5), PAL.wood2);
        post.position.set(x, 0.0, z);
        g.add(post);
      });
    });
    // 上岸石阶
    for (var k = 0; k < 3; k++) {
      var st = box(1.2 - k * 0.12, 0.11, 0.26, PAL.stone);
      st.position.set(0, 0.06 + k * 0.09, -0.16 - k * 0.28);
      g.add(st);
    }
    g.position.set(5.1, 0, riverZ(5.1) - 1.55);
    root.add(g);
    S.bridge = g;
  }

  // 两坡人字顶：比四棱锥更像中式民居
  function gableRoof(w, d, rh, color) {
    var hw = w / 2, hd = d / 2;
    var v = [-hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd, -hw, rh, 0, hw, rh, 0];
    var idx = [0, 1, 5, 0, 5, 4, 3, 4, 5, 3, 5, 2, 0, 4, 3, 1, 2, 5];
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var m = new THREE.Mesh(geo, matOf(color, true, { side: THREE.DoubleSide }));
    return m;
  }

  function buildHouse(opts) {
    // 通用小屋：白墙黛瓦，带门面
    var w = opts.w || 1.5, d = opts.d || 1.3, h = opts.h || 1.0;
    var g = new THREE.Group();

    var plinth = box(w * 1.04, 0.1, d * 1.04, PAL.stone);
    plinth.position.y = 0.05;
    g.add(plinth);
    var wall = box(w, h, d, opts.wall || PAL.wall);
    wall.position.y = h / 2 + 0.08;
    g.add(wall);

    // 屋顶：四棱锥
    var rh = opts.rh || Math.max(0.26, w * 0.30);
    var eave = box(w * 1.03, 0.05, d * 1.03, PAL.tile2);
    eave.position.y = h + 0.055;
    g.add(eave);
    var roof = gableRoof(w * 1.06, d * 1.14, rh, opts.tile || PAL.tile);
    roof.position.y = h + 0.08;
    g.add(roof);
    // 正脊


    // 门
    if (opts.door !== false) {
      var door = box(w * 0.24, h * 0.52, 0.05, opts.doorColor || PAL.wood2);
      door.position.set(0, h * 0.34, d / 2 + 0.02);
      g.add(door);
      var lintel = box(w * 0.30, 0.05, 0.07, PAL.wood);
      lintel.position.set(0, h * 0.60, d / 2 + 0.03);
      g.add(lintel);
    }
    // 窗
    var winColor = opts.winColor || 0x9dbbbd;
    [[-w * 0.31], [w * 0.31]].forEach(function (p) {
      var win = box(w * 0.13, h * 0.17, 0.04, winColor);
      win.position.set(p[0], h * 0.48 + 0.08, d / 2 + 0.02);
      g.add(win);
    });

    // 招牌（店铺）
    if (opts.sign) {
      var sg = box(w * 0.52, 0.16, 0.06, opts.signColor || PAL.red);
      sg.position.set(0, h * 0.84, d / 2 + 0.04);
      g.add(sg);
      var sg2 = box(w * 0.56, 0.04, 0.10, PAL.tile2);
      sg2.position.set(0, h * 0.93, d / 2 + 0.05);
      g.add(sg2);
    }
    // 灯笼
    if (opts.lantern) {
      [-w * 0.42, w * 0.42].forEach(function (x) {
        var l = meshOf(new THREE.SphereGeometry(0.045, 8, 6), 0xd9583f);
        l.scale.y = 1.25;
        l.position.set(x, h * 0.76, d / 2 + 0.08);
        g.add(l);
      });
    }
    return g;
  }

  function buildTree(x, z, s) {
    var g = new THREE.Group();
    s = s || 1;
    var trunk = meshOf(new THREE.CylinderGeometry(0.065 * s, 0.10 * s, 0.40 * s, 5), PAL.trunk);
    trunk.position.y = 0.20 * s;
    g.add(trunk);
    var crowns = [
      [0, 0.62, 0.40, PAL.leaf],
      [0.18, 0.50, 0.28, PAL.leaf2],
      [-0.19, 0.54, 0.26, PAL.leaf3]
    ];
    crowns.forEach(function (c) {
      var m = meshOf(new THREE.IcosahedronGeometry(c[2] * s, 0), c[3]);
      m.position.set(c[0] * s, c[1] * s, 0);
      g.add(m);
    });
    g.position.set(x, 0, z);
    g.add(shadowBlob(1.1 * s, 1.1 * s));
    return g;
  }

  function buildStreet(root) {
    // 青石板主街：从桥头斜插到地块背后
    var road = new THREE.Mesh(ribbon(function (x) { return -3.1 + Math.sin(x * 0.2) * 0.5; },
      function (x) { return 0.9; }, -11, 11, 24, 0.008), matOf(0xd6c9a9, false, { side: THREE.DoubleSide }));
    root.add(road);

    // 老街房子（装饰，不可点）
    var list = [
      { x: -9.2, z: -5.55, w: 1.26, d: 1.1, h: 0.80, s: 0.4 },
      { x: -6.9, z: -5.85, w: 1.38, d: 1.15, h: 0.94, s: 0.9 },
      { x: -4.3, z: -6.08, w: 1.30, d: 1.1, h: 0.78, s: 0.2 },
      { x: -1.7, z: -6.18, w: 1.48, d: 1.2, h: 0.98, s: 0 },
      { x: 1.0, z: -6.18, w: 1.38, d: 1.15, h: 0.86, s: 0.35 },
      { x: 3.7, z: -6.08, w: 1.34, d: 1.1, h: 0.96, s: 0.6 },
      { x: 6.4, z: -5.85, w: 1.28, d: 1.1, h: 0.80, s: 0.15 },
      { x: 8.9, z: -5.55, w: 1.2, d: 1.0, h: 0.74, s: 0.5 }
    ];
    list.forEach(function (o, i) {
      var walls = [PAL.wall, PAL.wall2, 0xefe3cd, 0xe8dcc4];
      var h = buildHouse({
        w: o.w, d: o.d, h: o.h, sign: i % 3 === 0, lantern: i % 2 === 0,
        wall: walls[i % walls.length],
        tile: i % 4 === 2 ? PAL.tile2 : PAL.tile,
        signColor: [PAL.red, 0x7a8f62, 0x5c7f92][i % 3]
      });
      h.position.set(o.x, 0, o.z);
      h.rotation.y = o.s * 0.3;
      h.add(shadowBlob(o.w * 1.5, o.d * 1.5));
      root.add(h);

    });


  }

  function buildHills(root) {
    var data = [
      [-12.0, -10.2, 5.0, 2.6], [-6.0, -11.2, 6.2, 3.3], [1.5, -11.8, 5.6, 3.0],
      [8.5, -11.0, 5.0, 2.5], [13.6, -9.4, 4.4, 2.2]
    ];
    data.forEach(function (d) {
      var m = new THREE.Mesh(new THREE.ConeGeometry(d[2], d[3], 6), matOf(PAL.hill, true));
      m.position.set(d[0], d[3] / 2 - 0.35, d[1]);
      m.rotation.y = Math.random() * 0.6;
      root.add(m);
      var m2 = new THREE.Mesh(new THREE.ConeGeometry(d[2] * 0.72, d[3] * 0.86, 5), matOf(PAL.hill2, true));
      m2.position.set(d[0] + d[2] * 0.22, d[3] * 0.43 - 0.3, d[1] - 0.7);
      m2.rotation.y = Math.random() * 0.6;
      root.add(m2);
    });
  }

  function buildBoat(root) {
    var g = new THREE.Group();
    var hull = meshOf(new THREE.CylinderGeometry(0.24, 0.30, 0.16, 6), PAL.wood);
    hull.scale.z = 2.0;
    g.add(hull);
    var cab = box(0.3, 0.22, 0.42, PAL.wall2);
    cab.position.y = 0.22;
    g.add(cab);
    var roof = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.2, 4), matOf(PAL.tile, true));
    roof.rotation.y = Math.PI / 4;
    roof.scale.z = 1.2;
    roof.position.y = 0.39;
    g.add(roof);
    g.position.set(5.1, 0.06, riverZ(5.1) - 0.1);
    root.add(g);
    S.boat = g;
  }

  function buildClouds(root) {
    var clouds = [];
    [[-7, 4.6, -12], [3, 5.4, -14], [10, 4.2, -11]].forEach(function (p) {
      var g = new THREE.Group();
      for (var i = 0; i < 3; i++) {
        var m = meshOf(new THREE.IcosahedronGeometry(0.55 + Math.random() * 0.3, 0), 0xffffff);
        m.position.set(i * 0.62 - 0.6, Math.random() * 0.16, Math.random() * 0.3);
        m.material = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.82, flatShading: true });
        g.add(m);
      }
      g.position.set(p[0], p[1], p[2]);
      root.add(g);
      clouds.push(g);
    });
    S.clouds = clouds;
  }

  /* ---------------- 地块 ---------------- */
  var PLOT_POS = [];
  (function () {
    var xs = [-2.92, 0, 2.92];
    var zs = [-1.34, 1.34];
    for (var r = 0; r < 2; r++) {
      for (var c = 0; c < 3; c++) PLOT_POS.push({ x: xs[c], z: zs[r] });
    }
  })();

  function plotBase(g, kind) {
    var rim = box(2.4, 0.20, 2.4, PAL.rim);
    rim.position.y = 0.10;
    g.add(rim);

    var innerColor = kind === 'empty' ? 0xa9b483 : (kind === 'farm' ? PAL.soil : PAL.soil2);
    var inner = box(2.14, 0.08, 2.14, innerColor);
    inner.position.y = 0.18;
    g.add(inner);

    // 边线
    var edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2.4, 0.24, 2.4)),
      new THREE.LineBasicMaterial({ color: 0xb9ac8e, transparent: true, opacity: 0.55 })
    );
    edges.position.y = 0.10;
    g.add(edges);

    g.add(shadowBlob(2.85, 2.85));
  }

  function cropMesh(key, stage) {
    var g = new THREE.Group();
    var h = 0.55;
    if (key === 'radish') {
      for (var i = 0; i < 3; i++) {
        var leaf = meshOf(new THREE.IcosahedronGeometry(0.13, 0), PAL.leaf2);
        leaf.scale.set(1, 0.55, 1);
        leaf.position.set(Math.cos(i * 2.1) * 0.16, 0.14, Math.sin(i * 2.1) * 0.16);
        g.add(leaf);
      }
      var top = meshOf(new THREE.SphereGeometry(0.1, 8, 6), 0xf3e9d8);
      top.scale.y = 0.7;
      top.position.y = 0.08;
      g.add(top);
    } else if (key === 'tomato') {
      var st = meshOf(new THREE.CylinderGeometry(0.025, 0.035, h, 5), PAL.leaf3);
      st.position.y = h / 2;
      g.add(st);
      [[0.12, 0.36], [-0.11, 0.46], [0.02, 0.28]].forEach(function (p) {
        var f = meshOf(new THREE.SphereGeometry(0.1, 8, 6), 0xd2543c);
        f.position.set(p[0], p[1], 0.04);
        f.name = 'fruit';
        g.add(f);
      });
      var l1 = meshOf(new THREE.IcosahedronGeometry(0.16, 0), PAL.leaf);
      l1.scale.set(1.3, 0.4, 1);
      l1.position.y = 0.30;
      g.add(l1);
    } else if (key === 'berry') {
      for (var j = 0; j < 4; j++) {
        var bush = meshOf(new THREE.IcosahedronGeometry(0.16, 0), PAL.leaf);
        bush.scale.set(1, 0.72, 1);
        bush.position.set(Math.cos(j * 1.6) * 0.2, 0.13, Math.sin(j * 1.6) * 0.2);
        g.add(bush);
      }
      for (var k = 0; k < 5; k++) {
        var berry = meshOf(new THREE.SphereGeometry(0.055, 7, 5), 0xd8474f);
        berry.position.set(Math.cos(k * 1.25) * 0.24, 0.19 + (k % 2) * 0.05, Math.sin(k * 1.25) * 0.24);
        berry.name = 'fruit';
        g.add(berry);
      }
    } else {
      // melon：藤 + 大瓜
      for (var m = 0; m < 4; m++) {
        var vine = meshOf(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 4), PAL.leaf3);
        vine.rotation.z = 1.1;
        vine.rotation.y = m * 1.3;
        vine.position.set(Math.cos(m * 1.3) * 0.14, 0.10, Math.sin(m * 1.3) * 0.14);
        g.add(vine);
      }
      [[0.02, 0.22], [-0.2, 0.16]].forEach(function (p, i) {
        var mm = meshOf(new THREE.SphereGeometry(0.20 - i * 0.04, 10, 8), 0x4d7f52);
        mm.scale.y = 0.9;
        mm.position.set(p[0], p[1], 0.05 + i * 0.12);
        mm.name = 'fruit';
        g.add(mm);
      });
      var leafBig = meshOf(new THREE.IcosahedronGeometry(0.14, 0), PAL.leaf);
      leafBig.scale.set(1.4, 0.32, 1.2);
      leafBig.position.set(0.16, 0.1, -0.1);
      g.add(leafBig);
    }
    return g;
  }

  function buildPlotGroup(p, i, mine) {
    var g = new THREE.Group();
    var pos = PLOT_POS[i] || { x: 0, z: 0 };
    g.position.set(pos.x, 0, pos.z);
    g.userData.i = i;

    var kind = !p.kind ? 'vacant' : (p.kind === 'shop' ? 'built' : (p.crop ? 'farm' : 'empty'));
    plotBase(g, kind === 'vacant' ? 'empty' : (kind === 'built' ? 'shop' : 'farm'));

    if (kind === 'vacant') {
      // 杂草 + 木牌价格
      for (var t = 0; t < 5; t++) {
        var tuft = meshOf(new THREE.ConeGeometry(0.075, 0.26 + Math.random() * 0.12, 4), PAL.leaf3);
        tuft.position.set((Math.random() - 0.5) * 1.7, 0.24, (Math.random() - 0.5) * 1.7);
        tuft.rotation.y = Math.random() * 3;
        g.add(tuft);
      }
      var post = box(0.07, 0.42, 0.07, PAL.wood2);
      post.position.set(0.62, 0.46, 0.62);
      g.add(post);
      var board = box(0.52, 0.34, 0.05, PAL.wood);
      board.position.set(0.62, 0.64, 0.62);
      g.add(board);
      if (p.price) {
        var lb = labelSprite(p.price >= 1000 ? (p.price / 1000).toFixed(1) + 'k' : String(p.price), 'rgba(255,252,244,.94)', '#8a6a25');
        lb.position.set(0, 0.88, 0);
        lb.scale.set(1.05, 0.52, 1);
        g.add(lb);
        g.userData.priceLabel = lb;
      }
    } else if (kind === 'empty') {
      // 松好的土 + 垄
      for (var r = 0; r < 3; r++) {
        var ridge = box(1.7, 0.05, 0.14, PAL.soil2);
        ridge.position.set(0, 0.24, -0.52 + r * 0.52);
        g.add(ridge);
      }
      // 空地不放标签，土垄本身就说明可以种
    } else if (kind === 'farm') {
      var crop = cropMesh(p.crop, 1);
      var sc = p.ready ? 1 : Math.max(0.28, Math.min(1, 1 - (p.left / p.grow)));
      crop.scale.setScalar(1.05 + sc * 0.75);
      crop.position.y = 0.22;
      g.add(crop);
      g.userData.crop = crop;
      if (p.ready) {
        var ok = labelSprite('可收', 'rgba(47,158,120,.94)', '#ffffff');
        ok.position.set(0, 0.98, 0);
        g.add(ok);
        g.userData.badge = ok;
      } else {
        var lb2 = labelSprite(fmtShort(p.left), 'rgba(255,252,244,.9)', '#7d7264');
        lb2.position.set(0, 0.94, 0);
        lb2.scale.set(0.9, 0.45, 1);
        g.add(lb2);
        g.userData.badge = lb2;
      }
    } else {
      // 建筑
      var isHouse = p.buildKind === 'house';
      var big = p.shop === 'yard';
      var hw = big ? 1.58 : (isHouse ? 1.36 : 1.46);
      var hh = big ? 1.16 : (isHouse ? 1.02 : 1.10);
      var hd = big ? 1.26 : 1.10;
      var b = buildHouse({
        w: hw, h: hh, d: hd,
        wall: p.tone || PAL.wall,
        sign: !isHouse,
        lantern: true,
        signColor: p.shop === 'flower' ? 0xc46b86 : (p.shop === 'cafe' ? 0x6b5240 : (p.shop === 'yard' ? 0x8a6a3a : PAL.red))
      });
      b.position.y = 0.22;
      g.add(b);
      // 院子/围栏
      if (isHouse) {
        var fence = box(1.94, 0.16, 0.06, PAL.wood);
        fence.position.set(0, 0.32, 1.02);
        g.add(fence);
        var tree1 = buildTree(-0.85, 0.8, 0.62);
        g.add(tree1);
      }
      // 待收金币
      if (p.pending > 0) {
        var pl = labelSprite('+' + p.pending, 'rgba(216,171,78,.96)', '#ffffff');
        pl.position.set(0, 1.92, 0);
        pl.scale.set(1.1, 0.55, 1);
        g.add(pl);
        g.userData.badge = pl;
      }
      // 烟
      if (true) {
        var smoke = [];
        for (var s2 = 0; s2 < 3; s2++) {
          var puff = meshOf(new THREE.SphereGeometry(0.09, 6, 5), 0xffffff);
          puff.material = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, flatShading: true });
          puff.position.set(hw * 0.3, hh + 0.35 + s2 * 0.2, -hd * 0.2);
          g.add(puff);
          smoke.push({ m: puff, t: s2 / 3, base: hh + 0.35 });
        }
        g.userData.smoke = smoke;
      }
    }

    // 地块小旗：颜色随状态走，风里晃两下
    if (kind !== 'vacant') {
      var fpole = box(0.032, 1.05, 0.032, PAL.wood2);
      fpole.position.set(1.0, 0.75, 0.98);
      g.add(fpole);
      var fcol = kind === 'built' ? 0xc2563a : (p.ready ? 0xd8ab4e : 0x7fae8a);
      var fl = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.18),
        new THREE.MeshLambertMaterial({ color: fcol, side: THREE.DoubleSide }));
      fl.position.set(1.17, 1.14, 0.98);
      g.add(fl);
      g.userData.flag = fl;
    }

    // 高亮框
    var hi = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 2.5),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0, depthWrite: false })
    );
    hi.rotation.x = -Math.PI / 2;
    hi.position.y = 0.235;
    hi.renderOrder = 2;
    g.add(hi);
    g.userData.hi = hi;

    // 命中体
    var hit = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.6, 2.5),
      new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.8;
    hit.userData.i = i;
    g.add(hit);
    g.userData.hit = hit;

    // 我的地：小旗
    if (mine) {
      var pole = box(0.035, 0.62, 0.035, PAL.wood2);
      pole.position.set(-0.96, 0.6, -0.96);
      g.add(pole);
      var flag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.2),
        new THREE.MeshLambertMaterial({ color: PAL.red, side: THREE.DoubleSide }));
      flag.position.set(-0.77, 0.84, -0.96);
      g.add(flag);
    }

    return g;
  }

  function fmtShort(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    if (s < 60) return s + '秒';
    var m = Math.ceil(s / 60);
    if (m < 60) return m + '分';
    var h = Math.floor(m / 60);
    return h + '时' + (m % 60 ? (m % 60) + '分' : '');
  }

  /* ---------------- 初始化 ---------------- */
  function init(opts) {
    if (!window.THREE) return false;
    var canvas = opts.canvas;
    var holder = opts.container;
    try {
      var renderer = new THREE.WebGLRenderer({
        canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance'
      });
    } catch (e) { return false; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearAlpha(0);

    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xf2f0e2, 42, 76);

    var cam = new THREE.PerspectiveCamera(24, 1, 0.1, 160);

    scene.add(new THREE.HemisphereLight(0xfff8ea, 0xd6dabc, 1.15));
    var sun = new THREE.DirectionalLight(0xffeecb, 0.72);
    sun.position.set(7, 13, 7);
    scene.add(sun);
    var fill = new THREE.DirectionalLight(0xe4ecff, 0.42);
    fill.position.set(-8, 6, -6);
    scene.add(fill);

    var root = new THREE.Group();
    scene.add(root);

    S = {
      renderer: renderer, scene: scene, cam: cam, root: root, holder: holder,
      theta: 0, phi: 0.74, r: 20.2, target: new THREE.Vector3(0, 0.15, -0.75),
      plots: null, groups: [], hover: -1, active: true, raf: 0, clock: 0,
      dragging: false, lastX: 0, lastY: 0, moved: 0, downAt: 0,
      onPick: opts.onPick || function () {},
      onHover: opts.onHover || function () {},
      pickables: []
    };

    buildGround(root);
    buildRiver(root);
    buildBridge(root);
    buildStreet(root);
    buildHills(root);
    buildClouds(root);
    buildBoat(root);

    // 树木（避开地块与河道）
    var spots = [[-4.9, 3.0], [-6.3, 0.7], [-7.2, -2.0], [-5.2, -3.1],
      [5.0, 2.95], [6.4, 0.5], [7.3, -2.2], [5.3, -3.1],
      [-9.6, 1.8], [9.8, 1.4], [-8.6, -1.1], [8.9, -1.6], [-3.6, -3.8], [3.7, -3.9],
      [-10.8, -3.4], [10.6, -3.6]];
    spots.forEach(function (p) { root.add(buildTree(p[0], p[1], 0.85 + Math.random() * 0.45)); });

    // 两侧菜畦（纯装饰，让草地不空）
    [[-6.9, -1.6, 3.0, 1.9, 0.25], [7.0, -1.3, 2.8, 1.8, -0.18], [-7.6, 1.0, 2.4, 1.5, 0.1]].forEach(function (q) {
      var fg = new THREE.Group();
      var base = box(q[2], 0.1, q[3], 0xd9c9a4);
      base.position.y = 0.05;
      fg.add(base);
      var rows = Math.round(q[3] / 0.32);
      for (var ri = 0; ri < rows; ri++) {
        var row = box(q[2] * 0.9, 0.09, 0.16, ri % 2 ? 0xb7c48c : 0xa9b87c);
        row.position.set(0, 0.11, -q[3] / 2 + 0.22 + ri * 0.32);
        fg.add(row);
      }
      fg.position.set(q[0], 0, q[1]);
      fg.rotation.y = q[4];
      fg.add(shadowBlob(q[2] * 1.3, q[3] * 1.3));
      root.add(fg);
    });

    // 草地碎花
    for (var fi = 0; fi < 26; fi++) {
      var fx = (Math.random() - 0.5) * 20;
      var fz = -4.6 + Math.random() * 7.2;
      if (Math.abs(fx) < 3.7 && fz > -2.7 && fz < 2.8) continue;
      var fl = meshOf(new THREE.SphereGeometry(0.035, 5, 4), [0xf2e6c8, 0xe8c96a, 0xd98f8f][fi % 3]);
      fl.position.set(fx, 0.05, fz);
      root.add(fl);
    }

    // 灌木与石块，填补两侧草地
    for (var bi = 0; bi < 10; bi++) {
      var bx = (Math.random() > 0.5 ? 1 : -1) * (4.2 + Math.random() * 5.8);
      var bz = -3.6 + Math.random() * 6.8;
      var bush = meshOf(new THREE.IcosahedronGeometry(0.13 + Math.random() * 0.1, 0),
        [PAL.leaf, PAL.leaf2, PAL.leaf3][bi % 3]);
      bush.scale.y = 0.7;
      bush.position.set(bx, 0.09, bz);
      root.add(bush);
    }

    // 灯笼柱
    [[-3.95, 3.35], [3.95, 3.35]].forEach(function (p) {
      var pole = box(0.08, 1.1, 0.08, PAL.wood2);
      pole.position.set(p[0], 0.55, p[1]);
      root.add(pole);
      var lamp = meshOf(new THREE.SphereGeometry(0.14, 8, 6), 0xd9583f);
      lamp.scale.y = 1.3;
      lamp.position.set(p[0], 1.2, p[1]);
      root.add(lamp);
      var cap = box(0.22, 0.05, 0.22, PAL.tile2);
      cap.position.set(p[0], 1.36, p[1]);
      root.add(cap);
    });

    bindEvents(canvas, holder);
    resize();
    return true;
  }

  function resize() {
    if (!S) return;
    var box = S.holder.getBoundingClientRect();
    var w = Math.max(120, box.width), h = Math.max(120, box.height);
    S.renderer.setSize(w, h, false);
    S.cam.aspect = w / h;
    var aspect = w / h;
    // 视野要装下三列地块 + 两侧装饰，窄屏自动拉远
    S.cam.updateProjectionMatrix();
    S.baseR = Math.max(20.0, 27.0 / Math.max(0.7, Math.min(2.0, aspect)));
  }

  function placeCamera() {
    var t = S.target;
    var cp = Math.cos(S.phi), sp = Math.sin(S.phi);
    S.cam.position.set(
      t.x + S.r * cp * Math.sin(S.theta),
      t.y + S.r * sp,
      t.z + S.r * cp * Math.cos(S.theta)
    );
    S.cam.lookAt(t);
  }

  function setPlots(plots, myId) {
    if (!S) return;
    var old = S.groups || [];
    old.forEach(function (g) {
      S.root.remove(g);
      g.traverse(function (o) {
        if (o.geometry && o.geometry !== undefined) {
          try { o.geometry.dispose(); } catch (e) {}
        }
      });
    });
    S.groups = [];
    S.pickables = [];
    (plots || []).forEach(function (p, i) {
      var g = buildPlotGroup(p, i, !!p.mine);
      S.root.add(g);
      S.groups.push(g);
      S.pickables.push(g.userData.hit);
    });
    S.plots = plots;
  }

  /* ---------------- 交互 ---------------- */
  function bindEvents(canvas, holder) {
    var pick = new THREE.Vector2();
    var ray = new THREE.Raycaster();

    function hitTest(cx, cy) {
      var r = canvas.getBoundingClientRect();
      pick.x = ((cx - r.left) / r.width) * 2 - 1;
      pick.y = -((cy - r.top) / r.height) * 2 + 1;
      ray.setFromCamera(pick, S.cam);
      var its = ray.intersectObjects(S.pickables, false);
      return its.length ? its[0].object.userData.i : -1;
    }

    canvas.addEventListener('pointerdown', function (e) {
      S.dragging = true;
      S.moved = 0;
      S.lastX = e.clientX;
      S.lastY = e.clientY;
      S.downAt = Date.now();
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener('pointermove', function (e) {
      if (S.dragging) {
        var dx = e.clientX - S.lastX;
        var dy = e.clientY - S.lastY;
        S.lastX = e.clientX;
        S.lastY = e.clientY;
        S.moved += Math.abs(dx) + Math.abs(dy);
        if (S.moved > 4) {
          S.theta = Math.max(-0.42, Math.min(0.42, S.theta - dx * 0.0050));
          S.phi = Math.max(0.56, Math.min(0.86, S.phi + dy * 0.0030));
          canvas.style.cursor = 'grabbing';
        }
        return;
      }
      var i = hitTest(e.clientX, e.clientY);
      if (i !== S.hover) {
        S.hover = i;
        canvas.style.cursor = i >= 0 ? 'pointer' : 'grab';
        S.onHover(i);
      }
    });

    function endDrag(e) {
      if (!S.dragging) return;
      S.dragging = false;
      canvas.style.cursor = S.hover >= 0 ? 'pointer' : 'grab';
      var dt = Date.now() - S.downAt;
      if (S.moved <= 8 && dt < 700) {
        var i = hitTest(e.clientX, e.clientY);
        if (i >= 0) S.onPick(i);
      }
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', function () { S.dragging = false; });
    canvas.addEventListener('pointerleave', function () {
      if (S.hover !== -1) { S.hover = -1; S.onHover(-1); }
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  /* ---------------- 帧循环 ---------------- */
  var TMP = null;
  function tick() {
    if (!S || !S.active) return;
    var now = performance.now();
    var dt = S.clock ? Math.min(0.06, (now - S.clock) / 1000) : 0.016;
    S.clock = now;

    placeCamera();

    // 水纹流动
    if (S.water && S.water.material.map) {
      S.water.material.map.offset.x -= dt * 0.035;
      S.water.material.map.offset.y += dt * 0.008;
    }
    // 小船漂
    if (S.boat) {
      S.boat.position.x = 5.1 + Math.sin(now * 0.00023) * 0.9;
      S.boat.position.z = riverZ(S.boat.position.x);
      S.boat.rotation.y = Math.cos(now * 0.00023) * 0.18 + Math.PI / 2;
      S.boat.position.y = 0.06 + Math.sin(now * 0.0012) * 0.022;
    }
    // 云
    if (S.clouds) {
      S.clouds.forEach(function (c, i) {
        c.position.x += dt * (0.16 + i * 0.05);
        if (c.position.x > 16) c.position.x = -16;
      });
    }
    // 地块：悬停浮起、作物呼吸、烟雾
    var t = now * 0.001;
    S.groups.forEach(function (g, i) {
      var isHover = i === S.hover;
      var targetY = isHover ? 0.055 : 0;
      g.position.y += (targetY - g.position.y) * 0.18;
      var hi = g.userData.hi;
      if (hi) {
        var o = isHover ? 0.30 : 0;
        hi.material.opacity += (o - hi.material.opacity) * 0.2;
      }
      if (g.userData.flag) g.userData.flag.rotation.y = Math.sin(t * 1.5 + i * 1.7) * 0.26;
      var crop = g.userData.crop;
      if (crop && g.userData.ready !== false) {
        crop.position.y = 0.22 + Math.sin(t * 1.6 + i) * 0.012;
      }
      var smoke = g.userData.smoke;
      if (smoke) {
        smoke.forEach(function (s) {
          s.t += dt * 0.22;
          if (s.t > 1) s.t -= 1;
          s.m.position.y = s.base + s.t * 0.7;
          s.m.position.x = s.m.position.x + Math.sin(s.t * 6) * 0.0016;
          s.m.material.opacity = 0.5 * (1 - s.t);
          var sc = 0.6 + s.t * 1.1;
          s.m.scale.setScalar(sc);
        });
      }
    });

    S.renderer.render(S.scene, S.cam);
    S.raf = requestAnimationFrame(tick);
  }

  function setActive(on) {
    if (!S) return;
    S.active = !!on;
    if (on) {
      if (!S.raf) { S.clock = 0; S.raf = requestAnimationFrame(tick); }
    } else {
      if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
    }
  }

  function refreshBadges(plots) {
    // 只更新时间/进度类标签，不重建场景
    if (!S || !S.groups) return;
    plots.forEach(function (p, i) {
      var g = S.groups[i];
      if (!g) return;
      if (p.kind === 'farm' && p.crop && !p.ready && g.userData.badge) {
        var s = g.userData.badge;
        // 标签是 canvas 文本，需重建；这里只处理倒计时文本变化
        var txt = fmtShort(p.left);
        if (s.userData.txt !== txt) {
          s.userData.txt = txt;
          var ns = labelSprite(txt, 'rgba(255,252,244,.9)', '#7d7264');
          ns.position.copy(s.position);
          ns.scale.copy(s.scale);
          g.remove(s);
          g.add(ns);
          g.userData.badge = ns;
        }
      }
    });
  }

  window.Town3D = {
    available: true,
    init: init,
    setPlots: setPlots,
    setActive: setActive,
    resize: resize,
    refreshBadges: refreshBadges,
    isReady: function () { return !!S; },
    state: function () { return S; }
  };
})();
