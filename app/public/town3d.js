/* 荆紫关 · 3D 小镇（Three.js r158）
 * 地图格子来自 /api/town（world.js 定义）：丹江、古街、码头巷、会馆、集市、玩家的地。
 * 静态场景按顶点色合并成一个网格，手机上也只有几次 draw call；玩家地块单独一份，数据变了才重建。
 * 文字（路名、地标、门牌）用 HTML 叠在画布上，字体清晰不糊。
 * 手机和电脑使用同一个 3D 场景和建模流程。
 */
(function () {
  'use strict';
  if (!window.THREE) return;
  var T = window.THREE, models = window.JZGMapModels, parcelStyle = window.JZGParcelStyle;
  var builtFill = parcelStyle?.builtFill ?? 0xd9ccb0;

  /* ---------------- 配色 ---------------- */
  var P = {
    loess: parcelStyle?.roadsideGround ?? 0xd9c9a2, loessSide: 0xb9a57d, verge: 0xcdc49c, concrete: 0xa9a59a, concrete2: 0x9c988d, grass: 0xcdd6a0, grassDeep: 0xb5c287,
    field: 0xc3cf8e, furrow: 0xa6b46e, soil: 0xb9946a, soilDark: 0x9c7a52,
    slab: 0xa9a08c, slab2: 0x9a917c, slab3: 0xb6ad98, lane: 0xc4bba7, curb: 0x857b66,
    stone: 0xbab2a0, stoneDark: 0x9a927f,
    water: 0x6fb0b0, bed: 0x4f7f7c, sand: 0xe6d6ad,
    wall: 0xf3ecdc, wallWarm: 0xeadcc0, plaster: 0xe6dccb,
    tile: 0x606b74, tileDark: 0x4a545d, ridge: 0x343c44,
    wood: 0x8a5a3b, woodLight: 0xb48a5e, red: 0xb5432c, redDark: 0x8f3322,
    gold: 0xd9a944, glazeG: 0x3f8466, glazeY: 0xd1a23e, glazeB: 0x3d6f8f, leaf: 0x6f9a57, leaf2: 0x87ad62, leaf3: 0x5d8a4e, pine: 0x4f7a55,
    trunk: 0x7a5a3e, hill: 0xa9b787, hill2: 0x93a676, hill3: 0x7f9468, rock: 0xa49d8c,
    cloth: [0xc95a46, 0xd39a3a, 0x5f8f6a, 0x4f7aa0, 0xb56582]
  };
  // 独立加载旧地图脚本时沿用原来的田块配色。
  var FIELD_TONES = parcelStyle?.fieldTones || [
    [0xc3cf8e, 0xa6b46e], [0xd9c983, 0xc2ae5e], [0xaebf7a, 0x8fa35a], [0xcbd59c, 0xb1bf7c], [0xb9c48a, 0x9aa96a]
  ];
  var CROPC = {
    radish: [0x8fbf5f, 0xf2efe6], tomato: [0x5f9447, 0xd5452f], poppy: [0x8aa58a, 0xd2302c],
    berry: [0x4f8a45, 0xd23a4a], melon: [0x4f8048, 0x3f6b3a], chrys: [0x5f8f4a, 0xf2c230],
    corn: [0x6f9a45, 0xe8c040], tobacco: [0x8aa04a, 0xc9b36a]
  };
  var SHOPC = {
    home: { wall: P.wall, roof: P.tile }, yard: { wall: P.wall, roof: P.tile },
    grocery: { wall: 0xeedbb0, roof: P.tile, flag: 0xd39a3a },
    flower: { wall: 0xf2dcd6, roof: P.tile, flag: 0xc06b84 },
    cafe: { wall: 0xd9bf9c, roof: 0x5d5148, flag: 0x6b5240 },
    workshop: { wall: 0xc79a6e, roof: 0x4f4a45, flag: 0x8a6a3a },
    diner: { wall: 0xf0d9b0, roof: P.tile, flag: 0xc95a46 },
    farmshop: { wall: 0xe4dcc0, roof: 0x55634a, flag: 0x5f7a4f },
    inn: { wall: P.wall, roof: P.tile, flag: 0xb8432e },
    depot: { wall: 0xd9c49a, roof: 0x5a5148, flag: 0x8a5a3b },
    coop: { wall: 0xe2c48c, roof: 0xa8432e }, pigpen: { wall: 0xd8ccb2, roof: P.tile }, pond: { wall: P.stone, roof: P.tile }
  };
  // 外观：0 本色（按用途）、1 白墙黛瓦、2 木楼红檐
  // 外观：0 本色 1 白墙黛瓦 2 木楼红檐 3 青砖灰瓦（古镇）；4 现代楼房 5 新中式（现代，单独建模）
  var LOOKS = [null, { wall: 0xf4efe4, roof: 0x3f474f }, { wall: 0xb98a5a, roof: 0x8e3b2c }, { wall: 0x9a9da0, roof: 0x3a4046 }, null, null];
  var MODERN_LOOK = { 4: 'modern', 5: 'xinzhong' };
  function lookOf(c) {
    var base = SHOPC[c.shop] || SHOPC.home, lk = LOOKS[c.look || 0];
    return lk ? { wall: lk.wall, roof: lk.roof, flag: base.flag } : base;
  }

  /* ---------------- 合并几何体（顶点色） ---------------- */
  function Packed(Type) { this.Type = Type; this.array = new Type(4096); this.length = 0; }
  Packed.prototype.reserve = function (n) {
    if (n > this.array.length) { var a = new this.Type(Math.max(n, this.array.length * 2)); a.set(this.array); this.array = a; }
  };
  Packed.prototype.push = function () {
    this.reserve(this.length + arguments.length);
    for (var i = 0; i < arguments.length; i++) this.array[this.length++] = arguments[i];
  };
  function Batch() { this.p = new Packed(Float32Array); this.n = new Packed(Int8Array); this.c = new Packed(Uint8Array); }
  var _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3(), _col = new T.Color();
  var _nm = new T.Matrix3();
  Batch.prototype.add = function (geo, m, color) {
    // 共用几何体的非索引版本只转一次（以前每个盒子都转一遍，重建地块很慢）
    var g = geo.index ? (geo._ni || (geo._ni = geo.toNonIndexed())) : geo;
    var pos = g.attributes.position, nor = g.attributes.normal;
    _nm.getNormalMatrix(m);
    _col.setHex(color);
    // 直接按矩阵算（不为每个顶点建对象、不走通用方法），重建地块快几倍
    var e = m.elements, k = _nm.elements, pa = pos.array, na = nor.array, cr = _col.r, cg = _col.g, cb = _col.b;
    var o = this.p.length, end = o + pos.count * 3;
    this.p.reserve(end); this.n.reserve(end); this.c.reserve(end);
    this.p.length = this.n.length = this.c.length = end;
    var P = this.p.array, N = this.n.array, C = this.c.array;
    cr = Math.round(cr * 255); cg = Math.round(cg * 255); cb = Math.round(cb * 255);
    for (var i = 0, j = 0; i < pos.count; i++, j += 3) {
      var x = pa[j], y = pa[j + 1], z = pa[j + 2], w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      P[o + j] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      P[o + j + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      P[o + j + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      var nx = na[j], ny = na[j + 1], nz = na[j + 2];
      var qx = k[0] * nx + k[3] * ny + k[6] * nz, qy = k[1] * nx + k[4] * ny + k[7] * nz, qz = k[2] * nx + k[5] * ny + k[8] * nz;
      var l = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1;
      N[o + j] = Math.round(qx / l * 127); N[o + j + 1] = Math.round(qy / l * 127); N[o + j + 2] = Math.round(qz / l * 127);
      C[o + j] = cr; C[o + j + 1] = cg; C[o + j + 2] = cb;
    }
  };
  // 直接写一个三角形（世界坐标），法线按 three 的约定算
  Batch.prototype.tri = function (a, b, c, color) {
    var ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
    var nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux, l = Math.hypot(nx, ny, nz) || 1;
    nx = Math.round(nx / l * 127); ny = Math.round(ny / l * 127); nz = Math.round(nz / l * 127);
    _col.setHex(color);
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    var cr = Math.round(_col.r * 255), cg = Math.round(_col.g * 255), cb = Math.round(_col.b * 255);
    this.c.push(cr, cg, cb, cr, cg, cb, cr, cg, cb);
  };
  Batch.prototype.mesh = function (mat) {
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.p.array.slice(0, this.p.length), 3));
    g.setAttribute('normal', new T.BufferAttribute(this.n.array.slice(0, this.n.length), 3, true));
    g.setAttribute('color', new T.BufferAttribute(this.c.array.slice(0, this.c.length), 3, true));
    g.computeBoundingSphere();
    var me = new T.Mesh(g, mat);
    me.castShadow = true; me.receiveShadow = true;
    return me;
  };

  // 大网格按位置分组，镜头外的三角形不再陪着整张地图提交给 GPU。
  // 不删模型、不改顶点和材质；跨边界三角形完整归入一组，包围球仍覆盖全部顶点。
  function spatialMesh(mesh, size) {
    var g = mesh.geometry, pos = g.attributes.position.array, bins = {}, keys = [], i;
    for (i = 0; i < pos.length; i += 9) {
      var key = Math.floor((pos[i] + pos[i + 3] + pos[i + 6]) / (3 * size)) + ',' + Math.floor((pos[i + 2] + pos[i + 5] + pos[i + 8]) / (3 * size));
      if (!bins[key]) { bins[key] = []; keys.push(key); }
      bins[key].push(i / 3);
    }
    var group = new T.Group();
    keys.forEach(function (key) {
      var starts = bins[key], part = new T.BufferGeometry();
      Object.keys(g.attributes).forEach(function (name) {
        var attr = g.attributes[name], n = attr.itemSize, data = new attr.array.constructor(starts.length * 3 * n), offset = 0;
        starts.forEach(function (start) { data.set(attr.array.subarray(start * n, (start + 3) * n), offset); offset += 3 * n; });
        part.setAttribute(name, new T.BufferAttribute(data, n, attr.normalized));
      });
      part.computeBoundingSphere();
      var child = new T.Mesh(part, mesh.material);
      child.castShadow = mesh.castShadow; child.receiveShadow = mesh.receiveShadow;
      group.add(child);
    });
    g.dispose();
    return group;
  }

  // 局部坐标系：frame = {x,y,z,r}，r 是绕 Y 的朝向（模型正面朝 +Z）
  function mat(frame, lx, ly, lz, lr, sx, sy, sz) {
    var m = new T.Matrix4();
    if (frame) {
      m.makeRotationY(frame.r || 0);
      m.setPosition(frame.x, frame.y || 0, frame.z);
      if (frame.sx || frame.sz) m.multiply(new T.Matrix4().makeScale(frame.sx || 1, 1, frame.sz || 1));
    }
    _e.set(0, lr || 0, 0);
    _q.setFromEuler(_e);
    _v.set(lx || 0, ly || 0, lz || 0);
    _s.set(sx || 1, sy || 1, sz || 1);
    _m.compose(_v, _q, _s);
    return m.multiply(_m);
  }
  var GEO = {};
  function geoBox() { return GEO.box || (GEO.box = new T.BoxGeometry(1, 1, 1)); }
  function geoCyl(n) { var k = 'cyl' + n; return GEO[k] || (GEO[k] = new T.CylinderGeometry(.5, .5, 1, n)); }
  function geoCone(n) { var k = 'cone' + n; return GEO[k] || (GEO[k] = new T.ConeGeometry(.5, 1, n)); }
  function geoSph(n) { var k = 'sph' + n; return GEO[k] || (GEO[k] = new T.IcosahedronGeometry(.5, n)); }

  // 盒子：中心在 (x, y+h/2, z)
  function box(B, f, x, y, z, w, h, d, color, r) { B.add(geoBox(), mat(f, x, y + h / 2, z, r, w, h, d), color); }
  function cyl(B, f, x, y, z, rad, h, color, n) { B.add(geoCyl(n || 8), mat(f, x, y + h / 2, z, 0, rad * 2, h, rad * 2), color); }
  function cone(B, f, x, y, z, rad, h, color, n) { B.add(geoCone(n || 7), mat(f, x, y + h / 2, z, 0, rad * 2, h, rad * 2), color); }
  function ball(B, f, x, y, z, rad, color, sy) { B.add(geoSph(0), mat(f, x, y, z, 0, rad * 2, rad * 2 * (sy || 1), rad * 2), color); }

  /* 屋顶：横截面是两条微微上翘的曲线，沿 Z 拉伸。w 宽、d 进深、rise 高、lift 翘角 */
  var ROOFS = {};
  function roofGeo(w, d, rise, lift) {
    var k = [w, d, rise, lift].join(',');
    if (ROOFS[k]) return ROOFS[k];
    var s = new T.Shape(), hw = w / 2, t = 0.05, N = 8, i, x, y;
    function top(x) { var u = Math.abs(x) / hw; return rise * (1 - Math.pow(u, 1.25)) + lift * Math.pow(u, 6); }
    s.moveTo(-hw, top(-hw));
    for (i = 1; i <= N * 2; i++) { x = -hw + (i / (N * 2)) * w; s.lineTo(x, top(x)); }
    for (i = N * 2; i >= 0; i--) { x = -hw + (i / (N * 2)) * w; y = top(x) - t; s.lineTo(x, y); }
    var g = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, steps: 1 });
    g.translate(0, 0, -d / 2);
    g.computeVertexNormals();
    ROOFS[k] = g;
    return g;
  }
  // 屋脊横跨 X 轴（面朝 +Z 时屋脊和街平行）
  function roof(B, f, x, y, z, w, d, rise, color, lift) {
    var lf = lift == null ? rise * 0.35 : lift;
    B.add(roofGeo(d, w, rise, lf), mat(f, x, y, z, Math.PI / 2), color);
    var rc = tint(color, 0.62), eh = Math.min(0.1, w * 0.14);
    box(B, f, x, y + rise - 0.02, z, w * 0.98, 0.045, 0.05, rc);
    // 两端鸱吻（小屋顶按比例缩小，免得像竖着的刺）
    box(B, f, x - w * 0.49, y + rise - 0.02, z, 0.045, eh, 0.06, rc);
    box(B, f, x + w * 0.49, y + rise - 0.02, z, 0.045, eh, 0.06, rc);
    // 檐角：小块翘起的瓦头，朝外斜伸（大屋顶才有）
    if (lf > 0.04 && w > 0.5) [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
      box(B, f, x + sx * (w * 0.5 + 0.015), y + lf - 0.045, z + sz * (d * 0.5 + 0.015), 0.05, 0.022, 0.05, rc, sx * sz * 0.785);
    }); });
  }

  // 颜色微调：同一种房子每家瓦色、墙色略有深浅，整片街不再一个色
  function tint(color, k) {
    var r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
    return (Math.max(0, Math.min(255, Math.round(r * k))) << 16) | (Math.max(0, Math.min(255, Math.round(g * k))) << 8) | Math.max(0, Math.min(255, Math.round(b * k)));
  }
  // 马头墙：山墙高出屋面，一级一级往中间升，每级盖青瓦、两头翘起「马头」
  function horseWall(B, f, x, z, d, h, steps) {
    steps = steps || 2;
    box(B, f, x, 0, z, 0.045, h, d + 0.04, P.plaster);
    for (var k = 0; k < steps; k++) {
      var dd = (d + 0.04) * (1 - k * 0.32), top = h + 0.07 * (k + 1);
      box(B, f, x, h + 0.07 * k, z, 0.045, 0.07, dd, P.plaster);
      box(B, f, x, top, z, 0.07, 0.025, dd + 0.02, P.tileDark);
      [-1, 1].forEach(function (e) { box(B, f, x, top + 0.012, z + e * (dd / 2 + 0.01), 0.07, 0.03, 0.04, P.ridge); });
    }
  }

  var VZ = 1.0;   // 真实高程的倍数（一格 50 米，按真实比例山已经够高）

  /* ---------------- 状态 ---------------- */
  var S = {
    W: 22, H: 20, data: null, me: '', opts: {}, plots: [],
    renderer: null, scene: null, cam: null, root: null, staticGroup: null, plotMesh: null, water: null, boats: [],
    markers: [], sel: null, labels: [], labelBox: null, homeLabels: [],
    target: new T.Vector3(0, 0, 0), dist: 18, yaw: 0, pitch: 0.95,
    vw: 1, vh: 1, active: true, dirty: true, t0: 0, built: false, mat: null, selX: -1, selY: -1, sig: ''
  };

  function cellX(x) { return x - S.W / 2 + 0.5; }
  function cellZ(y) { return y - S.H / 2 + 0.5; }
  function cell(x, y) {
    if (!S.data || x < 0 || y < 0 || x >= S.W || y >= S.H) return null;
    return S.plots[y * S.W + x] || null;
  }
  function terr(x, y) { var c = cell(x, y); return c ? c.terrain : ''; }
  function isRoad(x, y) { return terr(x, y) === 'road'; }
  function hash(x, y) { var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }

  /* 地形窗口：terrain.js 是整张世界（150×146 四周再各 70 格）的高程；版图分区以后一次只画一个区，
   * 按区的偏移（cfg.ox、oy）切出「这个区 + 四周 50 格」一块，坐标换成区内的。下面读地形的地方都用这一块，
   * 背景山、江面也只铺这么大，区越小越省 */
  function terrainWin() {
    if (S.Tw !== undefined) return S.Tw;
    var G = window.JZG_TERRAIN;
    if (!S.data) return null;            // 区的数据还没到：先不切，也不记
    if (!G) return (S.Tw = null);
    var cfg = S.data.cfg || {}, ox = cfg.ox || 0, oy = cfg.oy || 0, gc = ox + G.pad, gr = oy + G.pad;
    var PV = Math.max(0, Math.min(50, gc, gr, G.cols - gc - S.W, G.rows - gr - S.H));
    var cols = S.W + 2 * PV, rows = S.H + 2 * PV, C1 = cols + 1, GC1 = G.cols + 1, d = new Float32Array(C1 * (rows + 1));
    for (var r = 0; r <= rows; r++) for (var c = 0; c <= cols; c++) d[r * C1 + c] = G.data[(r + gr - PV) * GC1 + (c + gc - PV)];
    return (S.Tw = { cols: cols, rows: rows, pad: PV, cellM: G.cellM, base: G.base, data: d });
  }
  // 坡地、山：用真实高程（每格四角平均）；没有地形数据时按离地图边远近估一个
  function demCell(x, y) {
    var T0 = terrainWin();
    if (!T0) return null;
    var C1 = T0.cols + 1, P0 = T0.pad, sum = 0;
    for (var a = 0; a < 2; a++) for (var b = 0; b < 2; b++) sum += T0.data[(y + P0 + b) * C1 + (x + P0 + a)];
    return (sum / 4 - T0.base) / T0.cellM * VZ;
  }
  function hillH(x, y) {
    var t = terr(x, y);
    if (t !== 'hill' && t !== 'mountain') return 0;
    var d = demCell(x, y);
    if (d != null) return Math.max(0.12, Math.min(t === 'hill' ? 1.2 : 6, d));
    var e = Math.min(x, S.W - 1 - x);
    return 0.12 + Math.max(0, 1 - e) * 0.18 + hash(x, y) * 0.05;
  }
  var GY = {};   // 高度缓存
  // 地面高度：真实高程（江面为 0），按 0.07 一级分台阶，地图里的起伏比背景再夸张一点
  function landH(x, y) {
    var d = demCell(x, y);
    if (d == null) return 0.03;
    var h = Math.max(0, d) * 1.35;
    return Math.max(0.03, Math.round(h / 0.07) * 0.07);
  }
  function groundY(x, y) {
    var k = x + ',' + y;
    if (GY[k] != null) return GY[k];
    var t = terr(x, y), h;
    if (t === 'mountain') h = hillH(x, y);
    else if (t === 'water') h = -0.2;
    else if (t === 'bridge') {
      // 桥面和两头的岸齐平
      var m = 0.06;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { var tt = terr(x + d[0], y + d[1]); if (tt && tt !== 'water' && tt !== 'bridge') m = Math.max(m, landH(x + d[0], y + d[1])); });
      h = m;
    } else if (t === 'bank' || t === 'dock') h = Math.max(-0.05, landH(x, y) - 0.05);
    else h = Math.min(t === 'hill' ? 2.2 : 1.4, landH(x, y));
    GY[k] = h;
    return h;
  }

  // 地块朝哪条路：返回朝向角
  var ROADRANK = { '北街': 4, '中街': 4, '南街': 4, '滨江路': 3, '上码头巷': 2, '中码头巷': 2, '下码头巷': 2, '后街': 1 };
  function faceOf(x, y, w, h) {
    w = w || 1; h = h || 1;
    var best = null, bestR = -1;
    function test(cx, cy, r) {
      var c = cell(cx, cy);
      if (!c || c.terrain !== 'road') return;
      var rank = ROADRANK[c.road] || 1;
      if (rank > bestR) { bestR = rank; best = r; }
    }
    for (var i = 0; i < h; i++) { test(x + w, y + i, Math.PI / 2); test(x - 1, y + i, -Math.PI / 2); }
    for (i = 0; i < w; i++) { test(x + i, y + h, 0); test(x + i, y - 1, Math.PI); }
    return best == null ? 0 : best;
  }

  /* ---------------- 静态场景 ---------------- */
  function landCornerHeight(x, y, i, j) {
    if (!WARP || !S.net?.length) return groundY(x, y);
    var key = j * WARP.C + i, height = WARP.roadCorners[key];
    if (height === undefined) {
      var sum = 0, road = false;
      for (var dz = -1; dz <= 0; dz++) for (var dx = -1; dx <= 0; dx++) {
        var type = terr(i + dx, j + dz);
        if (!['road', 'lot', 'field', 'hill', 'landmark'].includes(type)) {
          WARP.roadCorners[key] = null;
          return groundY(x, y);
        }
        road = road || type === 'road';
        sum += groundY(i + dx, j + dz);
      }
      // Adjacent dry cells share the same frontage height instead of ending in a raised step.
      height = WARP.roadCorners[key] = road ? sum / 4 : null;
    }
    return height ?? groundY(x, y);
  }
  function groundFace(x, y, lift) {
    return cellQ(x, y).map(function (p, k) {
      return [wx(p[0]), landCornerHeight(x, y, x + (k === 1 || k === 2 ? 1 : 0), y + (k >= 2 ? 1 : 0)) + lift, wz(p[1])];
    });
  }
  function surfaceHeight(p, x, z) {
    return parcelStyle.surfaceHeight(p, x, z);
  }
  function terrainBorderHeight(x, y, i, j) {
    var type = terr(x, y);
    return !type || type === 'water' || type === 'bridge' || type === 'mountain' ? -0.6 : landCornerHeight(x, y, i, j);
  }
  function drawGroundCell(B, x, y, type) {
    var p = groundFace(x, y, 0), color = groundTone(type, x, y);
    quad(B, p[0], p[1], p[2], p[3], color);
    for (var k = 0; k < 4; k++) {
      var n = PLOT_NEIGHBORS[k], next = (k + 1) % 4, a = p[k], b = p[next];
      var ax = x + (k === 1 || k === 2 ? 1 : 0), ay = y + (k >= 2 ? 1 : 0);
      var bx = x + (next === 1 || next === 2 ? 1 : 0), by = y + (next >= 2 ? 1 : 0);
      var lowerA = Math.min(a[1], terrainBorderHeight(x + n[0], y + n[1], ax, ay));
      var lowerB = Math.min(b[1], terrainBorderHeight(x + n[0], y + n[1], bx, by));
      var side = type === 'hill' ? P.hill2 : P.loessSide;
      var toe = [b[0], lowerB, b[2]];
      if (b[1] > lowerB + 0.001) B.tri(a, b, toe, side);
      if (a[1] > lowerA + 0.001) B.tri(a, toe, [a[0], lowerA, a[2]], side);
    }
  }
  function groundTone(t, x, y) {
    return t === 'hill' ? (hash(x, y) > .5 ? P.hill : P.hill2)
      : t === 'far' ? P.grassDeep
        : (t === 'bank' || t === 'dock') ? P.sand
          : t === 'road' ? (/^(北|中|南)街$/.test((cell(x, y) || {}).road || '') ? 0xcfc6b0 : P.verge) : P.loess;
  }
  function buildStatic(B, from, to, left, right) {
    var W = right == null ? S.W : right, x, y, t, c, X, Z, gy;
    left = left || 0;
    // 河床独立，沿路的陆地共享路肩顶点。
    for (y = from; y < to; y++) for (x = left; x < W; x++) {
      t = terr(x, y); X = cellX(x); Z = cellZ(y);
      if (t === 'water' || t === 'bridge') { box(B, null, X, -0.6, Z, 1, 0.4, 1, P.bed); continue; }
      if (t === 'mountain' && terrainWin()) continue;
      drawGroundCell(B, x, y, t);
    }
    // 江岸石堤：陆地挨着江的那一面
    for (y = from; y < to; y++) for (x = left; x < W; x++) {
      t = terr(x, y);
      if (t === 'water' || t === 'far' || t === 'bridge') continue;
      if (terr(x + 1, y) === 'water') box(B, null, cellX(x) + 0.47, -0.32, cellZ(y), 0.08, 0.3 + groundY(x, y), 1, P.stone);
      if (terr(x - 1, y) === 'water') box(B, null, cellX(x) - 0.47, -0.32, cellZ(y), 0.08, 0.3 + groundY(x, y), 1, P.stone);
      if (terr(x, y - 1) === 'water') box(B, null, cellX(x), -0.32, cellZ(y) - 0.47, 1, 0.3 + groundY(x, y), 0.08, P.stone);
      if (terr(x, y + 1) === 'water') box(B, null, cellX(x), -0.32, cellZ(y) + 0.47, 1, 0.3 + groundY(x, y), 0.08, P.stone);
    }

    for (y = from; y < to; y++) for (x = left; x < W; x++) {
      c = cell(x, y); t = c.terrain; X = cellX(x); Z = cellZ(y); gy = groundY(x, y);
      if (t === 'road' && !(S.data.cfg.roads || []).length) road(B, x, y, c);
      else if (t === 'bridge' && !(S.data.cfg.roads || []).length) bridge(B, x, y);
      else if (t === 'dock') dock(B, X, Z, terr(x - 1, y) === 'water' ? -1 : 1);
      else if (t === 'far') { if (hash(x, y) > .3) tree(B, X + (hash(y, x) - .5) * .5, 0.03, Z, 0.9 + hash(x, y + 3) * .4, 'pine'); }
      else if (t === 'bank') { if (hash(x, y) > .55) tree(B, X - 0.1, -0.05, Z + (hash(y, x) - .5) * .5, 0.8, 'willow'); }
      else if (t === 'hill' && !c.owner && hash(x, y) > .72) tree(B, X + (hash(x + 1, y) - .5) * .4, gy, Z + (hash(x, y + 1) - .5) * .4, 0.75, 'pine');
    }
    // 古街两侧的灯笼柱（有道路折线时沿折线摆，见 buildRoads）
    if (!(S.data.cfg.roads || []).length) for (y = Math.max(1, from | 1); y < to; y += 2) {
      for (x = left; x < W; x++) {
        c = cell(x, y);
        if (!c || c.terrain !== 'road' || !/^(北|中|南)街$/.test(c.road || '')) continue;
        if (isRoad(x, y - 1) && isRoad(x, y + 1) && !isRoad(x - 1, y)) {
          lantern(B, cellX(x) - 0.42, groundY(x, y), cellZ(y));
          lantern(B, cellX(x) + 0.42, groundY(x, y), cellZ(y) + 0.5);
        }
      }
    }
  }
  function buildStaticDetails(B, enqueue) {
    if (enqueue) {
      (S.data.cfg.landmarks || []).forEach(function (lm) { enqueue(function (batch) { landmark(batch, lm); }); });
      buildRoads(null, enqueue);
      enqueue(gates); enqueue(riverside);
      if (!terrainWin()) enqueue(outskirts);
      return;
    }
    (S.data.cfg.landmarks || []).forEach(function (lm) { landmark(B, lm); });
    buildRoads(B);
    gates(B);
    riverside(B);
    // 有真实地形就用真实地形做背景，没有就用程序生成的山
    if (!terrainWin()) outskirts(B);
  }

  /* ---------------- 真实地形背景 ----------------
   * terrain.js 是荆紫关一带的高程（米），一格 200 米，地图四周各 pad 格。
   * 地图里面不画（地图自己有地面），靠近地图边慢慢压平，丹江的河道在地图南北两头接上。
   */
  function demHeight(T0, c, r) {
    var e = T0.data[r * (T0.cols + 1) + c] - T0.base;
    return e / T0.cellM * VZ;
  }
  function buildTerrain() {
    var T0 = terrainWin();
    if (!T0) return null;
    var pad = T0.pad, C1 = T0.cols + 1, R1 = T0.rows + 1;
    function isMapCell(x, y) { return x >= 0 && y >= 0 && x < S.W && y < S.H; }
    // 格点紧挨着的地图格（不是山的）有多高：格点得贴上去，不然地图边上会露缝
    function edgeHeight(mx, my) {
      var sum = 0, n = 0, wet = false;
      for (var a = -1; a <= 0; a++) for (var b = -1; b <= 0; b++) {
        var x = mx + a, y = my + b;
        if (!isMapCell(x, y)) continue;
        var t = terr(x, y);
        if (t === 'mountain') continue;
        if (t === 'water' || t === 'bridge') { wet = true; continue; }
        sum += groundY(x, y); n++;
      }
      if (wet && !n) return -0.3;
      return n ? sum / n : null;
    }
    // 1. 每个格点的高度
    var hs = new Float32Array(C1 * R1);
    for (var r = 0; r < R1; r++) for (var c = 0; c < C1; c++) {
      var mx = c - pad, my = r - pad;
      var dem = demHeight(T0, c, r);
      var h;
      var eh = edgeHeight(mx, my);
      if (eh != null) h = eh;
      else if (mx >= 0 && my >= 0 && mx <= S.W && my <= S.H) h = Math.max(dem, 0.12);   // 地图里的山
      else {
        // 地图外：从地图边的高度渐变到真实地形，四格内过渡完
        var ex = Math.min(S.W, Math.max(0, mx)), ey = Math.min(S.H, Math.max(0, my));
        var base = edgeHeight(ex, ey);
        if (base == null) base = Math.max(0.12, demHeight(T0, ex + pad, ey + pad));
        var d = Math.max(Math.abs(mx - ex), Math.abs(my - ey));
        var w = Math.min(1, d / 4); w = w * w * (3 - 2 * w);
        h = base + (dem - base) * w;
        if (dem < 0.05) h = Math.min(h, -0.3);      // 江面那么低的地方：露出水
      }
      hs[r * C1 + c] = h;
    }
    function H0(c, r) { return hs[r * C1 + c]; }

    // 2. 低多边形山体：每个三角面单独上色（不贴卫星图），和小镇同一种画风
    //    谷底是一块块田，山腰是林子，山脊偏深，最高处是岩石；颜色按高度、坡度和一点噪声挑
    var pos = [], col = [];
    var cA = new T.Color(), cB = new T.Color(), nrm = new T.Vector3(), e1 = new T.Vector3(), e2v = new T.Vector3();
    var LOW = [P.field, 0xd2c98a, 0xb9c48a, 0xc8d29a, 0xaebf7a];
    function faceColor(cx, cy, hAvg, ny) {
      var slope = 1 - ny;                        // 0 平 ~ 1 陡
      var n = hash(Math.floor(cx * 0.7), Math.floor(cy * 0.7));
      if (hAvg < -0.12) return cA.setHex(P.bed);
      if (hAvg < 0.4 && slope < 0.12) return cA.setHex(LOW[Math.floor(hash(Math.floor(cx / 3), Math.floor(cy / 3)) * LOW.length)]);
      if (hAvg < 1.4) return cA.setHex(n > .5 ? P.hill : P.grassDeep).lerp(cB.setHex(P.hill2), slope * 0.8);
      if (hAvg < 4.2) return cA.setHex(n > .45 ? P.hill2 : P.hill3).lerp(cB.setHex(0x6d8259), Math.min(1, slope * 1.2));
      return cA.setHex(n > .5 ? 0x9a9884 : 0x878a76).lerp(cB.setHex(0xb8b6a4), Math.max(0, (hAvg - 6) / 4));
    }
    function tri(ax, az, bx, bz, cx, cz) {
      var ya = H0(ax, az), yb = H0(bx, bz), yc = H0(cx, cz);
      var X = function (c) { return c - pad - S.W / 2; }, Z = function (r) { return r - pad - S.H / 2; };
      e1.set(X(bx) - X(ax), yb - ya, Z(bz) - Z(az));
      e2v.set(X(cx) - X(ax), yc - ya, Z(cz) - Z(az));
      nrm.crossVectors(e2v, e1).normalize();
      if (nrm.y < 0) nrm.negate();
      var k = faceColor((ax + bx + cx) / 3, (az + bz + cz) / 3, (ya + yb + yc) / 3, nrm.y);
      pos.push(X(ax), ya, Z(az), X(bx), yb, Z(bz), X(cx), yc, Z(cz));
      for (var q = 0; q < 3; q++) col.push(k.r, k.g, k.b);
    }
    for (r = 0; r < R1 - 1; r++) for (c = 0; c < C1 - 1; c++) {
      var x2 = c - pad, y2 = r - pad;
      if (isMapCell(x2, y2) && terr(x2, y2) !== 'mountain') continue;
      // 对角线方向交替，山脊不会一顺溜斜纹
      if ((c + r) % 2) { tri(c, r, c, r + 1, c + 1, r); tri(c + 1, r, c, r + 1, c + 1, r + 1); }
      else { tri(c, r, c, r + 1, c + 1, r + 1); tri(c, r, c + 1, r + 1, c + 1, r); }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    var mesh = new T.Mesh(g, S.mat);
    mesh.receiveShadow = true;

    // 3. 林子：一棵树的模型用实例化画几千棵，一次绘制
    var TB = new Batch();
    cyl(TB, null, 0, 0, 0, 0.05, 0.3, P.trunk, 5);
    cone(TB, null, 0, 0.2, 0, 0.3, 0.5, 0xffffff, 6);
    cone(TB, null, 0, 0.48, 0, 0.22, 0.4, 0xeaf2e4, 6);
    var treeGeo = TB.mesh(S.mat).geometry;
    var spots = [];
    for (r = 1; r < R1 - 1; r++) for (c = 1; c < C1 - 1; c++) {
      var mx3 = c - pad, my3 = r - pad;
      var inside = isMapCell(mx3, my3) && terr(mx3, my3) === 'mountain';
      if (isMapCell(mx3, my3) && !inside) continue;
      var h3 = H0(c, r);
      if (h3 < 0.45 || h3 > 6.5) continue;
      var d3 = Math.max(0, -mx3, mx3 - S.W, -my3, my3 - S.H);
      // 近处密、远处稀；山腰最密
      // 一格 50 米：格点是原来的 4 倍，密度减半，树的总数和原来差不多
      var dens = ((h3 > 1 && h3 < 4.5 ? 0.62 : 0.4) - d3 * 0.003) * (S.mobile && S.q < 3 ? 0.21 : 0.42);   // 手机到最高档才种满
      if (hash(c * 3.1, r * 7.3) > dens) continue;
      spots.push([mx3 - S.W / 2 + (hash(c, r + 5) - .5) * .7, h3 - 0.04, my3 - S.H / 2 + (hash(c + 5, r) - .5) * .7, 0.9 + hash(r, c) * 0.9, h3]);
    }
    var groups = {}, grp = new T.Group();
    grp.add(spatialMesh(mesh, 16));
    spots.forEach(function (p, k) {
      var key = Math.floor(p[0] / 16) + ',' + Math.floor(p[2] / 16);
      (groups[key] || (groups[key] = [])).push(k);
    });
    var m4 = new T.Matrix4(), tc = new T.Color();
    var GREENS = [0x5d8a4e, 0x4f7a55, 0x6f9a57, 0x587f4a, 0x48704a];
    Object.keys(groups).forEach(function (key) {
      var ids = groups[key], trees = new T.InstancedMesh(treeGeo, S.mat, ids.length);
      ids.forEach(function (k, local) {
      var p = spots[k];
      _q.setFromEuler(_e.set(0, hash(k, 3) * 6.28, 0));
      m4.compose(_v.set(p[0], p[1], p[2]), _q, _s.set(p[3], p[3] * (0.9 + hash(k, 9) * 0.4), p[3]));
      trees.setMatrixAt(local, m4);
      tc.setHex(GREENS[Math.floor(hash(k, 7) * GREENS.length)]);
      if (p[4] > 4) tc.lerp(cB.setHex(0x6f7d62), 0.4);   // 高处的树偏灰
      trees.setColorAt(local, tc);
    });
    trees.instanceMatrix.needsUpdate = true;
    if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
    trees.castShadow = true;
    trees.computeBoundingSphere();
      grp.add(trees);
    });
    return grp;
  }

  // 地图西边外面的几户人家：码头村、魏村、白浪往山里延伸
  function hamlets(B) {
    // 贴着地图西边（地形在这里压到了坡地高度），避开白浪河那一行
    var spots = [[-0.9, 0.6], [-1.0, 2.4], [-0.9, 6.6], [-1.0, 8.4], [-0.9, 10.3], [-1.0, 12.6], [-0.9, 14.4], [-1.0, 16.8], [-0.9, 18.6]];
    spots.forEach(function (p, i) {
      var X = cellX(0) - 0.5 + p[0], Z = cellZ(0) - 0.5 + p[1];
      var f = { x: X, y: 0.38, z: Z, r: Math.PI / 2 + (hash(i, 3) - .5) * 0.4 };
      hall(B, f, 0, 0, 0.6, 0.42, 0.26, { wall: i % 3 ? P.wall : P.wallWarm });
      box(B, f, 0.45, 0, 0.1, 0.05, 0.14, 0.6, P.plaster);
      if (i % 2) tree(B, X - 0.2, 0.38, Z - 0.45, 0.9, 'round');
      // 屋前一小块菜地
      box(B, f, 0, 0, 0.6, 0.6, 0.02, 0.3, P.soil);
    });
  }

  function road(B, x, y, c) {
    var X = cellX(x), Z = cellZ(y), gy = groundY(x, y);
    var main = /^(北|中|南)街$/.test(c.road || '');
    if (main) {
      // 石板：错缝铺，颜色略有深浅
      for (var r = 0; r < 4; r++) for (var k = 0; k < 2; k++) {
        var off = (r % 2) * 0.25;
        var cx = X - 0.25 + k * 0.5 + off; if (cx > X + 0.5) cx -= 1;
        var hv = hash(x * 4 + r, y * 2 + k);
        box(B, null, Math.min(X + 0.25, cx), gy, Z - 0.375 + r * 0.25, 0.47, 0.025, 0.23, hv > .66 ? P.slab2 : (hv > .33 ? P.slab : P.slab3));
      }
    } else {
      var col = /巷/.test(c.road || '') ? P.lane : P.slab3;
      box(B, null, X, gy, Z, 1.001, 0.014, 1.001, col);
      // 路沿
      if (!isRoad(x - 1, y) && terr(x - 1, y) !== 'landmark') box(B, null, X - 0.47, gy, Z, 0.05, 0.05, 1, P.curb);
      if (!isRoad(x + 1, y) && terr(x + 1, y) !== 'landmark') box(B, null, X + 0.47, gy, Z, 0.05, 0.05, 1, P.curb);
      if (!isRoad(x, y - 1) && terr(x, y - 1) !== 'landmark') box(B, null, X, gy, Z - 0.47, 1, 0.05, 0.05, P.curb);
      if (!isRoad(x, y + 1) && terr(x, y + 1) !== 'landmark') box(B, null, X, gy, Z + 0.47, 1, 0.05, 0.05, P.curb);
    }
  }

  /* ---------------- 连续的路 ----------------
   * 路面按真实中心线画成一条带子（不是一格一格的方块），高度沿路平滑；
   * 过江的那段自动抬成桥：桥面、栏杆、桥墩。古街是石板路，两侧挂灯笼；主路是水泥路，白边线。
   */
  // 地图坐标 (列, 行) 处的地面高度：取所在格，水格取两岸
  /* ---------------- 路网 ----------------
   * 所有路共用一张「路面高度」：格子四角取周围四格里最高的地，格内双线性插值。
   * 两条路在同一个点高度一定相同，路口不会一高一低；路面也不会低于脚下那格地。
   */
  function roadCellH(x, y) {
    var t = terr(x, y);
    if (!t) return null;
    if (t === 'water' || t === 'bridge') {
      var m = 0.06;
      for (var dx = -2; dx <= 2; dx++) for (var dy = -2; dy <= 2; dy++) {
        var tt = terr(x + dx, y + dy);
        if (tt && tt !== 'water' && tt !== 'bridge' && tt !== 'mountain') m = Math.max(m, groundY(x + dx, y + dy));
      }
      return m;
    }
    if (t === 'mountain') return Math.min(groundY(x, y), 1.4);
    return groundY(x, y);
  }
  var RC = null;
  function roadCorner(i, j) {
    var k = i + ',' + j;
    if (RC[k] != null) return RC[k];
    var m = -1e9;
    for (var a = -1; a <= 0; a++) for (var b = -1; b <= 0; b++) { var h = roadCellH(i + a, j + b); if (h != null) m = Math.max(m, h); }
    return (RC[k] = m > -1e8 ? m : 0.03);
  }
  function roadH(cx, cy) {
    var i = Math.floor(cx), j = Math.floor(cy), u = cx - i, v = cy - j;
    return roadCorner(i, j) * (1 - u) * (1 - v) + roadCorner(i + 1, j) * u * (1 - v) +
      roadCorner(i, j + 1) * (1 - u) * v + roadCorner(i + 1, j + 1) * u * v;
  }
  function baseH(cx, cy) {
    var t = terr(Math.floor(cx), Math.floor(cy));
    return t === 'water' ? -0.12 : terrainYAt(wx(cx), wz(cy));
  }
  // 只有桥那几格算过江（画栏杆、桥墩）；路贴着江边走、压到一点水面的，画成堤
  function isWet(cx, cy) { return terr(Math.floor(cx), Math.floor(cy)) === 'bridge'; }
  function segNear(px, py, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
    var u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L));
    return [a[0] + dx * u, a[1] + dy * u];
  }
  // 折线的分格索引：每段登记到它外扩 NR 格范围内的格子里。查点只看所在那格的段；
  // 那格没有段 = 离这条路超过 NR，直接回「很远」。以前每次都扫全部段，开场建图要好几秒
  var NC = 2, NR = 6.5;
  function gridOf(pts) {
    var g = pts._g;
    if (g && g.n === pts.length) return g;
    g = { n: pts.length, m: {} };
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      var x0 = Math.floor((Math.min(a[0], b[0]) - NR) / NC), x1 = Math.floor((Math.max(a[0], b[0]) + NR) / NC);
      var y0 = Math.floor((Math.min(a[1], b[1]) - NR) / NC), y1 = Math.floor((Math.max(a[1], b[1]) + NR) / NC);
      for (var gx = x0; gx <= x1; gx++) for (var gy = y0; gy <= y1; gy++) { var k = gx * 4096 + gy; (g.m[k] || (g.m[k] = [])).push(i); }
    }
    Object.defineProperty(pts, '_g', { value: g, configurable: true, writable: true, enumerable: false });
    return g;
  }
  function nearestOn(pts, px, py) {
    var best = null, bd = 1e9;
    var bi = 1;
    var list = pts.length > 8 ? gridOf(pts).m[Math.floor(px / NC) * 4096 + Math.floor(py / NC)] : null;
    if (pts.length > 8 && !list) return { p: [px, py], d: 1e9, t: [1, 0] };   // 这条路离得远
    if (list) for (var j = 0; j < list.length; j++) {
      var ii = list[j], qq = segNear(px, py, pts[ii - 1], pts[ii]), dd = Math.hypot(qq[0] - px, qq[1] - py);
      if (dd < bd) { bd = dd; best = qq; bi = ii; }
    }
    else for (var i = 1; i < pts.length; i++) {
      var q = segNear(px, py, pts[i - 1], pts[i]), d = Math.hypot(q[0] - px, q[1] - py);
      if (d < bd) { bd = d; best = q; bi = i; }
    }
    if (list && bd > NR) return { p: [px, py], d: 1e9, t: [1, 0] };
    var a = pts[bi - 1] || pts[0], b = pts[bi] || pts[0], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { p: best, d: bd, t: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
  }
  // 折线按固定步长重新取点，带法向
  function resample(pts, step) {
    var out = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
      for (var k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    out.push(pts[pts.length - 1]);
    return out.map(function (p, i) {
      var a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
      var dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      return { x: p[0], y: p[1], h: roadH(p[0], p[1]), nx: -dy / L, ny: dx / L, wet: isWet(p[0], p[1]) };
    });
  }
  var _qa = new T.Vector3(), _qb = new T.Vector3(), _qc = new T.Vector3();
  // 一块四边形（世界坐标），法向朝上
  // 朝上的四边形（两个三角形，正面朝上）
  function quad(B, a, b, c, d, color) {
    // three 的面法线 = (c-b)×(a-b)；朝下就换个绕向
    var ny = (c[2] - b[2]) * (a[0] - b[0]) - (c[0] - b[0]) * (a[2] - b[2]);
    if (ny >= 0) { B.tri(a, b, c, color); B.tri(a, c, d, color); }
    else { B.tri(a, c, b, color); B.tri(a, d, c, color); }
  }
  function wx(cx) { return cx - S.W / 2; }
  function wz(cy) { return cy - S.H / 2; }
  // 路面上一点的世界坐标：每个顶点各自按高度场取高，相邻、相交的路自然贴合
  function rv(x, y, lift) { return [wx(x), roadH(x, y) + lift, wz(y)]; }
  // 沿折线铺一条带子：w 宽、lift 离地高度、off 横向偏移；colorAt(i) 给每一段上色（返回 null 跳过）
  // 沿中线平移出一条边：弯道内侧平移出来的点会往回走（这就是折叠、扇形疙瘩的来源），
  // 往回走的点并到上一个点上，弯里那一侧就收成一个尖，不会翻过去
  function offsetLine(P2, o) {
    var out = [], last = null;
    for (var i = 0; i < P2.length; i++) {
      var p = P2[i], q = [p.x + p.nx * o, p.y + p.ny * o];
      if (last && i > 0) {
        var tx = P2[i].x - P2[i - 1].x, ty = P2[i].y - P2[i - 1].y;
        if ((q[0] - last[0]) * tx + (q[1] - last[1]) * ty <= 0) q = last;
      }
      out.push(q); last = q;
    }
    return out;
  }
  function strip(B, P2, w, lift, colorAt, off, grade) {
    off = off || 0;
    var L1 = offsetLine(P2, off - w / 2), L2 = offsetLine(P2, off + w / 2);
    for (var i = 0; i < P2.length - 1; i++) {
      var a = P2[i], b = P2[i + 1];
      var c = colorAt(i, a, b);
      if (c == null) continue;
      var start = lift + (grade ? grade[i] : 0), end = lift + (grade ? grade[i + 1] : 0);
      quad(B, rv(L1[i][0], L1[i][1], start), rv(L2[i][0], L2[i][1], start),
        rv(L2[i + 1][0], L2[i + 1][1], end), rv(L1[i + 1][0], L1[i + 1][1], end), c);
    }
  }
  // 路两边的路基：路面边往下到那一格的地面，路比地高时不悬空
  function skirt(B, P2, w, lift, color, skip) {
    [-w / 2, w / 2].forEach(function (o) {
      var OL = offsetLine(P2, o);
      var side = Math.sign(o);
      function toe(x, y, top, p) {
        var width = Math.min(0.52, Math.max(0, top - baseH(x, y)) * 1.3);
        var px = x + p.nx * side * width, py = y + p.ny * side * width;
        if (terr(Math.floor(px), Math.floor(py)) === 'water') { px = x; py = y; }
        return [wx(px), Math.min(top, baseH(px, py) - 0.012), wz(py)];
      }
      for (var i = 0; i < P2.length - 1; i++) {
        var a = P2[i], b = P2[i + 1];
        if (a.wet || b.wet || (skip && skip(i, o))) continue;
        var ax = OL[i][0], ay = OL[i][1], bx = OL[i + 1][0], by = OL[i + 1][1];
        if (ax === bx && ay === by) continue;
        var A = rv(ax, ay, lift), Bt = rv(bx, by, lift), Ab = toe(ax, ay, A[1], a), Bb = toe(bx, by, Bt[1], b);
        if (A[1] - Ab[1] < 0.04 && Bt[1] - Bb[1] < 0.04) continue;
        var tx = Math.floor((Ab[0] + Bb[0]) / 2 + S.W / 2), ty = Math.floor((Ab[2] + Bb[2]) / 2 + S.H / 2);
        quad(B, A, Bt, Bb, Ab, lerpHex(groundTone(terr(tx, ty), tx, ty), color, 0.18));
      }
    });
  }
  // 路口铺一块圆形路面，把两条路之间的楔形缝补上
  function pad(B, cx, cy, r, lift, color) {
    var n = 14;
    for (var i = 0; i < n; i++) {
      var a1 = i / n * Math.PI * 2, a2 = (i + 1) / n * Math.PI * 2;
      var p1 = rv(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, lift), p2 = rv(cx + Math.cos(a2) * r, cy + Math.sin(a2) * r, lift), c = rv(cx, cy, lift);
      quad(B, c, p1, p2, c, color);
    }
  }
  function dehairpin(pts) {
    pts = pts.slice();
    for (var again = true; again && pts.length > 2;) {
      again = false;
      for (var i = 1; i < pts.length - 1; i++) {
        var a = pts[i - 1], b = pts[i], c = pts[i + 1];
        var ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
        var nu = Math.hypot(ux, uy), nv = Math.hypot(vx, vy);
        if (nu < 0.05 || nv < 0.05 || (ux * vx + uy * vy) / (nu * nv) < Math.cos(100 * Math.PI / 180)) { pts.splice(i, 1); again = true; break; }
      }
    }
    return pts;
  }
  // 整条路一起顺：先按 0.2 格加密，再反复做「每点往前后两点的中点挪一半」（两头不动）。
  // 不到一格的小折、小抖会被抹平，长的走向基本不变；比逐个拐角倒圆稳，短线段上也不会拐出急弯
  function smoothLine(pts) {
    if (pts.length < 3) return pts;
    var d = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.2));
      for (var k = 0; k < n; k++) d.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    d.push(pts[pts.length - 1].slice());
    for (var it = 0; it < 45; it++) {
      var nd = [d[0]];
      for (i = 1; i < d.length - 1; i++) nd.push([d[i][0] * 0.5 + (d[i - 1][0] + d[i + 1][0]) * 0.25, d[i][1] * 0.5 + (d[i - 1][1] + d[i + 1][1]) * 0.25]);
      nd.push(d[d.length - 1]);
      d = nd;
    }
    // 抽稀回原来大概的点数，后面 resample 会再按 0.2 取
    var out = [d[0]];
    for (i = 1; i < d.length - 1; i++) if (Math.hypot(d[i][0] - out[out.length - 1][0], d[i][1] - out[out.length - 1][1]) >= 0.25) out.push(d[i]);
    out.push(d[d.length - 1]);
    return out;
  }
  // 拐角倒圆：切点离拐点 R·tan(θ/2)，但不超过两边线段的 45%
  function fillet(pts, R) {
    if (pts.length < 3) return pts;
    var out = [pts[0]];
    for (var i = 1; i < pts.length - 1; i++) {
      var a = pts[i - 1], b = pts[i], c = pts[i + 1];
      var ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1];
      var lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu < 1e-6 || lv < 1e-6) continue;
      ux /= lu; uy /= lu; vx /= lv; vy /= lv;
      var cos = Math.max(-1, Math.min(1, ux * vx + uy * vy)), th = Math.acos(cos);   // 两边的夹角
      if (th > Math.PI - 0.05) { out.push(b); continue; }                            // 几乎直的
      var t = Math.min(R / Math.tan(th / 2), lu * 0.45, lv * 0.45);
      var p1 = [b[0] + ux * t, b[1] + uy * t], p2 = [b[0] + vx * t, b[1] + vy * t];
      // 二次贝塞尔近似圆弧，按转角取点
      var n = Math.max(3, Math.ceil((Math.PI - th) / 0.2));
      for (var k = 0; k <= n; k++) {
        var s = k / n, m = 1 - s;
        out.push([m * m * p1[0] + 2 * m * s * b[0] + s * s * p2[0], m * m * p1[1] + 2 * m * s * b[1] + s * s * p2[1]]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  var ROADW = { old: 0.5, main: 0.56, vmain: 0.44, lane: 0.32, track: 0.3 };   // 一格 50 米；比真实宽一些，远看才看得清

  /* ---------------- 土地变形 ----------------
   * 玩法还是一格一格的，画出来的土地不再方方正正：
   * 临街的网格角贴着路肩，山脚和田块随地势变形。靠江、山或地图边的角原位保留。
   * 地面、地界和点选共用这张网格，临街建筑另用平行路缘的矩形。
   */
  var WARP = null;
  function cornerFixed(i, j) {
    for (var a = -1; a <= 0; a++) for (var b = -1; b <= 0; b++) {
      var t = terr(i + a, j + b);
      if (!t || t === 'water' || t === 'bridge' || t === 'dock' || t === 'bank' || t === 'mountain' || t === 'far') return true;
    }
    return false;
  }
  function frontageCorner(i, j) {
    var road = false, lot = false;
    for (var a = -1; a <= 0; a++) for (var b = -1; b <= 0; b++) {
      var t = terr(i + a, j + b);
      road = road || t === 'road';
      lot = lot || t === 'lot' || t === 'field' || t === 'hill' || t === 'landmark';
    }
    return road && lot;
  }
  // 格子角附近（两圈以内）有坡、山、地标、江岸
  function nearFeature(i, j) {
    for (var a = -2; a <= 1; a++) for (var b = -2; b <= 1; b++) {
      var t = terr(i + a, j + b);
      if (t === 'hill' || t === 'mountain' || t === 'landmark' || t === 'bank' || t === 'water') return true;
    }
    return false;
  }
  // 点（格子坐标）到最近路面边缘的距离；在路面上为负。桥也算
  function roadGap(p, limit = 9) {
    var g = limit;
    for (var rd of S.net || []) {
      var margin = rd.w / 2 + Math.max(0, g), b = rd.bounds;
      if (p[0] < b.left - margin || p[0] > b.right + margin || p[1] < b.top - margin || p[1] > b.bottom + margin) continue;
      var n = nearestOn(rd.pts, p[0], p[1]);
      g = Math.min(g, n.d - rd.w / 2);
    }
    return g;
  }
  function nearestRoad(px, py, skip) {
    var best = null;
    (S.net || []).forEach(function (rd, k) {
      if (k === skip) return;
      var n = nearestOn(rd.pts, px, py);
      if (!best || n.d < best.d) best = { d: n.d, p: n.p, t: n.t, rd: rd, k: k };
    });
    return best;
  }
  function buildWarp() {
    prepRoads();
    var W = S.W, H = S.H, C = W + 1, L = new Array(C * (H + 1)), O = new Array(C * (H + 1));
    for (var j = 0; j <= H; j++) for (var i = 0; i <= W; i++) {
      var k = j * C + i, x = i, y = j;
      O[k] = [i, j];
      if (!cornerFixed(i, j)) {
        var n = nearestRoad(i, j);
        if (n && n.d < 1.48 && n.d > 1e-3 && frontageCorner(i, j)) {
          // 斜街在格网里常占一整格。沿真实路肩收第一排用地，后排和地契锚格保留。
          var off = n.rd.w / 2 + 0.065, td = Math.max(n.d - 0.94, off);
          var dx = (i - n.p[0]) / n.d, dy = (j - n.p[1]) / n.d;
          var nx = n.p[0] + dx * td, ny = n.p[1] + dy * td;
          var o = nearestRoad(nx, ny, n.k);
          if (!o || o.d > o.rd.w / 2 + 0.05) { x = nx; y = ny; }
        } else if ((!n || n.d > 2.3) && nearFeature(i, j)) {
          // 路边第二排、山脚、建筑旁边：随地势歪一点；大片田里保持方正
          x = i + (hash(i * 1.3, j * 0.7) - 0.5) * 0.3;
          y = j + (hash(i * 0.9, j * 1.7) - 0.5) * 0.3;
        }
      }
      L[k] = [x, y];
    }
    // 挪完以后哪一格被挤得太扁、翻过去了，就把它的角挪回原位
    // 四个拐弯同一个方向才是凸的；扭成蝴蝶结的格子底下会露出江面
    function convex(q) {
      var sg = 0;
      for (var m = 0; m < 4; m++) {
        var a = q[m], b = q[(m + 1) % 4], c = q[(m + 2) % 4];
        var cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (Math.abs(cr) < 1e-6) continue;
        if (!sg) sg = cr > 0 ? 1 : -1; else if ((cr > 0 ? 1 : -1) !== sg) return false;
      }
      return true;
    }
    function area(q) { var s = 0; for (var m = 0; m < 4; m++) { var a = q[m], b = q[(m + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
    for (var pass = 0; pass < 6; pass++) {
      var bad = false;
      for (j = 0; j < H; j++) for (i = 0; i < W; i++) {
        var ks = [j * C + i, j * C + i + 1, (j + 1) * C + i + 1, (j + 1) * C + i];
        var q = ks.map(function (kk) { return L[kk]; });
        var ar = area(q), t = terr(i, j);
        // 当弯道已经切进地块，保留原边界可用的面积，避免两侧再往路面收窄。
        var clippedLot = t === 'lot' && ar < 0.75 &&
          (roadGap([i + 0.5, j + 0.5], 0.05) < 0.05 ||
            roadGap([(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4,
              (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4], 0.05) < 0.05);
        if (clippedLot || (ar < 0.35 && t !== 'road') || ar < 0.12 || !convex(q)) {
          ks.forEach(function (kk) { if (L[kk][0] !== O[kk][0] || L[kk][1] !== O[kk][1]) { L[kk] = O[kk].slice(); bad = true; } });
        }
      }
      if (!bad) break;
    }
    WARP = { L: L, C: C, parcelBoxes: new Map(), roadCorners: [] };
  }
  // 格子角 → 变形后的位置（格子坐标）
  function wc(i, j) {
    if (!WARP) return [i, j];
    i = Math.max(0, Math.min(S.W, i)); j = Math.max(0, Math.min(S.H, j));
    return WARP.L[j * WARP.C + i];
  }
  // 格子里任一点 → 变形后的位置（双线性）
  function wp(cx, cy) {
    if (!WARP) return [cx, cy];
    var i = Math.max(0, Math.min(S.W - 1, Math.floor(cx))), j = Math.max(0, Math.min(S.H - 1, Math.floor(cy)));
    var u = cx - i, v = cy - j;
    var a = wc(i, j), b = wc(i + 1, j), c = wc(i + 1, j + 1), d = wc(i, j + 1);
    return [a[0] * (1 - u) * (1 - v) + b[0] * u * (1 - v) + c[0] * u * v + d[0] * (1 - u) * v,
      a[1] * (1 - u) * (1 - v) + b[1] * u * (1 - v) + c[1] * u * v + d[1] * (1 - u) * v];
  }
  // 一格的中心（世界坐标 X、Z）
  function cc(x, y) { var p = wp(x + 0.5, y + 0.5); return [p[0] - S.W / 2, p[1] - S.H / 2]; }
  // 一格的四个角（格子坐标，顺时针：左上、右上、右下、左下）
  function cellQ(x, y) { return [wc(x, y), wc(x + 1, y), wc(x + 1, y + 1), wc(x, y + 1)]; }
  // 点在不在四边形里
  function inQuad(px, py, q) {
    var sgn = 0;
    for (var m = 0; m < 4; m++) {
      var a = q[m], b = q[(m + 1) % 4], cr = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
      if (cr !== 0) { if (sgn === 0) sgn = cr > 0 ? 1 : -1; else if ((cr > 0 ? 1 : -1) !== sgn) return false; }
    }
    return true;
  }
  function gridCellAt(X, Z) {
    var px = X + S.W / 2, py = Z + S.H / 2, fx = Math.floor(px), fy = Math.floor(py);
    for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
      var x = fx + dx, y = fy + dy;
      if (x >= 0 && y >= 0 && x < S.W && y < S.H && inQuad(px, py, cellQ(x, y))) return { x: x, y: y };
    }
    return { x: fx, y: fy };
  }
  function terrainYAt(X, Z) {
    var cell = gridCellAt(X, Z);
    return surfaceHeight(groundFace(cell.x, cell.y, 0), X, Z) ?? groundY(cell.x, cell.y);
  }
  // 四边形往里缩：edges[k] 为真的边（k=0 上 1 右 2 下 3 左）缩 ins
  function insetQ(q, edges, ins) {
    var cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    var out = q.map(function (p) { return [p[0], p[1]]; });
    for (var k = 0; k < 4; k++) {
      if (!edges[k]) continue;
      var a = q[k], b = q[(k + 1) % 4], ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1;
      var nx = -ey / L, ny = ex / L;
      var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }
      out[k][0] += nx * ins; out[k][1] += ny * ins;
      out[(k + 1) % 4][0] += nx * ins; out[(k + 1) % 4][1] += ny * ins;
    }
    return out;
  }
  // 柱体：四边形（格子坐标）从 y0 到 y1，顶面 + 四个侧面
  function prism(B, q, y0, y1, color, sideColor, sides) {
    var P4 = q.map(function (p) { return [p[0] - S.W / 2, p[1] - S.H / 2]; });
    var cx = (P4[0][0] + P4[1][0] + P4[2][0] + P4[3][0]) / 4, cz = (P4[0][1] + P4[1][1] + P4[2][1] + P4[3][1]) / 4;
    quad(B, [P4[0][0], y1, P4[0][1]], [P4[1][0], y1, P4[1][1]], [P4[2][0], y1, P4[2][1]], [P4[3][0], y1, P4[3][1]], color);
    for (var k = 0; k < 4; k++) {
      if (sides != null && !(sides & (1 << k))) continue;
      var a = P4[k], b = P4[(k + 1) % 4];
      var mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz;
      var A1 = [a[0], y1, a[1]], A0 = [a[0], y0, a[1]], B0 = [b[0], y0, b[1]], B1 = [b[0], y1, b[1]];
      // 侧面朝外：法线 (c-b)×(a-b) 和「中心→这条边」同向
      var ex = b[0] - a[0], ez = b[1] - a[1], hy = y1 - y0;
      // 三角形 A1,A0,B0 的法线 = (-ez*hy, 0, ex*hy)
      var nxo = -ez * hy, nzo = ex * hy, sideC = sideColor || color;
      if (nxo * mx + nzo * mz >= 0) { B.tri(A1, A0, B0, sideC); B.tri(A1, B0, B1, sideC); }
      else { B.tri(A1, B0, A0, sideC); B.tri(A1, B1, B0, sideC); }
    }
  }
  // 路网：合并被隔断的同一条路、去回头点、拐角倒圆。结果缓存，地块变形和画路共用
  function prepRoads() {
    if (S.net) return S.net;
    var src = S.data.cfg.roads || [];
    var roads = src.filter(function (rd) { return rd.pts.length >= 2; }).map(function (rd) {
      return { kind: rd.kind, name: rd.name || '', w: ROADW[rd.kind] || 0.74, pts: rd.pts.map(function (p) { return [p[0], p[1]]; }) };
    });
    function dryJoin(a, b) {
      var steps = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.13));
      for (var i = 0; i <= steps; i++) {
        var c = cell(Math.floor(a[0] + (b[0] - a[0]) * i / steps), Math.floor(a[1] + (b[1] - a[1]) * i / steps));
        if (!c || c.owner || /^(water|mountain|landmark)$/.test(c.terrain)) return false;
      }
      return true;
    }
    // 同一种路，两头离得不到 1 格（中间被别的路隔断了）：接成一条，穿过去
    for (var merged = true; merged;) {
      merged = false;
      for (var a = 0; a < roads.length && !merged; a++) for (var b2 = a + 1; b2 < roads.length && !merged; b2++) {
        var A = roads[a], Bq = roads[b2];
        if (A.kind !== Bq.kind || (A.name && Bq.name && A.name !== Bq.name)) continue;
        var ea = [A.pts[0], A.pts[A.pts.length - 1]], eb = [Bq.pts[0], Bq.pts[Bq.pts.length - 1]];
        for (var u = 0; u < 2 && !merged; u++) for (var v = 0; v < 2 && !merged; v++) {
          var gap = Math.hypot(ea[u][0] - eb[v][0], ea[u][1] - eb[v][1]);
          if (gap > 3.8 || (gap > 0.03 && !dryJoin(ea[u], eb[v]))) continue;
          var pa = u === 1 ? A.pts : A.pts.slice().reverse(), pb = v === 0 ? Bq.pts : Bq.pts.slice().reverse();
          // 只接「顺着走」的：前一条的走向和后一条的走向夹角小于 70°，不然接出来是个回头弯
          var pA1 = pa[pa.length - 2], pA2 = pa[pa.length - 1], pB1 = pb[0], pB2 = pb[1];
          var ux = pA2[0] - pA1[0], uy = pA2[1] - pA1[1], vx = pB2[0] - pB1[0], vy = pB2[1] - pB1[1];
          var cs = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
          if (cs < Math.cos(70 * Math.PI / 180)) continue;
          if (gap > 1.3) {
            var gx = pB1[0] - pA2[0], gy = pB1[1] - pA2[1];
            if ((ux * gx + uy * gy) < Math.hypot(ux, uy) * gap * 0.8 ||
                (vx * gx + vy * gy) < Math.hypot(vx, vy) * gap * 0.8) continue;
          }
          A.pts = pa.concat(pb);
          A.name ||= Bq.name;
          roads.splice(b2, 1);
          merged = true;
        }
      }
    }
    // 平滑：先去掉来回折的点（拐角大于 100°），再把每个拐角换成半径不小于 0.9 格的圆弧。
    // 路面、白线、路沿都是从中线往两边平移出来的，拐得太急就会自己交叉、折出疙瘩
    roads.forEach(function (rd) { rd.pts = smoothLine(dehairpin(rd.pts)); });
    // 道路和地块共用接好的中心线。只有顺着道路前进方向的端点才接入路口。
    var joins = [];
    roads.forEach(function (rd, ri) {
      [0, rd.pts.length - 1].forEach(function (k) {
        var e = rd.pts[k], from = rd.pts[k === 0 ? 1 : k - 1], best = null;
        var dx = e[0] - from[0], dy = e[1] - from[1], len = Math.hypot(dx, dy);
        roads.forEach(function (o, oi) {
          if (oi === ri) return;
          var n = nearestOn(o.pts, e[0], e[1]);
          if (n.d >= 1 || (best && best.d <= n.d)) return;
          var forward = (n.p[0] - e[0]) * dx + (n.p[1] - e[1]) * dy;
          if (n.d <= 0.03 || (forward >= len * n.d * 0.25 && dryJoin(e, n.p))) best = { d: n.d, p: n.p, o: oi };
        });
        if (!best) return;
        joins.push({ p: best.p, extend: best.d > 0.03, start: k === 0, a: ri, b: best.o });
      });
    });
    joins.forEach(function (j) {
      if (!j.extend) return;
      if (j.start) roads[j.a].pts.unshift(j.p);
      else roads[j.a].pts.push(j.p);
    });
    roads.forEach(function (rd) {
      rd.bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
      rd.pts.forEach(function (p) { var b = rd.bounds; b.left = Math.min(b.left, p[0]); b.right = Math.max(b.right, p[0]); b.top = Math.min(b.top, p[1]); b.bottom = Math.max(b.bottom, p[1]); });
    });
    roads.joins = joins;
    return (S.net = roads);
  }
  var ROAD_LIFT = { old: 0.036, main: 0.033, vmain: 0.031, lane: 0.026, track: 0.024 };
  function buildRoads(B, enqueue) {
    RC = {};
    var roads = prepRoads();
    roads.forEach(function (rd) { rd.P2 = resample(rd.pts, 0.2); });
    // 路口里不画路沿、白线、车辙或灯笼。
    function onOther(ri, x, y, extra) {
      for (var j = 0; j < roads.length; j++) {
        if (j === ri) continue;
        var rd = roads[j], margin = rd.w / 2 + extra, b = rd.bounds;
        if (x < b.left - margin || x > b.right + margin || y < b.top - margin || y > b.bottom + margin) continue;
        if (nearestOn(rd.pts, x, y).d < margin) return rd;
      }
      return null;
    }
    function drawRoad(rd, ri) {
      var old = rd.kind === 'old', P2 = rd.P2, w = rd.w;
      var lane = rd.kind === 'lane', track = rd.kind === 'track';
      var lift = (ROAD_LIFT[rd.kind] || ROAD_LIFT.lane) + ri * 0.00001;
      var bridge = models.bridgeSegments(P2, function (x, y) {
        var gx = Math.floor(x), gy = Math.floor(y), type = terr(gx, gy);
        if (type === 'bridge') return true;
        if (type !== 'water') return false;
        gx += S.data.cfg.ox || 0; gy += S.data.cfg.oy || 0;
        return (rd.name === '白寺路' && gx === 20 && gy === 11) ||
          (rd.name === '荆关大桥' && ((gx === 77 && gy === 93) || (gx === 79 && gy === 95)));
      });
      var isBridgeRoad = bridge.some(Boolean);
      var grade = isBridgeRoad ? models.bridgeGradeOffsets(P2, bridge) : null;
      var inJ = P2.map(function (p) { return !!onOther(ri, p.x, p.y, 0.02); });
      var edgeIn = function (i, o) {
        if (bridge[i]) return true;
        var a = P2[i], b = P2[i + 1];
        return !!(onOther(ri, a.x + a.nx * o, a.y + a.ny * o, 0.04) || onOther(ri, b.x + b.nx * o, b.y + b.ny * o, 0.04));
      };
      skirt(B, P2, w, lift, old ? P.stoneDark : (track ? 0xa8936a : P.loessSide), edgeIn);
      if (track) {
        // 村道：压实的黄土路，中间两道车辙，两边一溜草
        strip(B, P2, w, lift, function (i) { return bridge[i] ? P.stone : i % 7 < 4 ? 0xc9b48a : 0xc2ac80; }, 0, grade);
        strip(B, P2, 0.05, lift + 0.003, function (i) { return edgeIn(i, -0.09) ? null : 0xb39a6c; }, -0.09);
        strip(B, P2, 0.05, lift + 0.003, function (i) { return edgeIn(i, 0.09) ? null : 0xb39a6c; }, 0.09);
        strip(B, P2, 0.05, lift + 0.004, function (i) { return edgeIn(i, -w / 2) ? null : 0x9fae6a; }, -w / 2);
        strip(B, P2, 0.05, lift + 0.004, function (i) { return edgeIn(i, w / 2) ? null : 0x9fae6a; }, w / 2);
      } else if (lane) {
        // 青石小巷：窄，石板深浅交替，两边矮路沿，不挂灯笼
        strip(B, P2, w, lift, function (i) { return bridge[i] ? P.stone : [P.slab2, P.slab3, P.slab][(i * 5 + 1) % 3]; }, 0, grade);
        strip(B, P2, 0.04, lift + 0.01, function (i) { return edgeIn(i, -w / 2) ? null : P.curb; }, -w / 2);
        strip(B, P2, 0.04, lift + 0.01, function (i) { return edgeIn(i, w / 2) ? null : P.curb; }, w / 2);
      } else if (old) {
        // 古街伸进公路的那一截不画：公路路面完整，古街到路边为止
        var cut = function (i) { return inJ[i] && inJ[i + 1]; };
        strip(B, P2, w, lift, function (i) { return bridge[i] ? P.stone : cut(i) ? null : [P.slab, P.slab2, P.slab3][(i * 7 + 3) % 3]; }, 0, grade);
        strip(B, P2, 0.012, lift + 0.006, function (i) { return i % 2 && !bridge[i] && !inJ[i] && !inJ[i + 1] ? P.slab2 : null; }, 0);
        strip(B, P2, 0.06, lift + 0.014, function (i) { return edgeIn(i, -w / 2) ? null : P.curb; }, -w / 2);
        strip(B, P2, 0.06, lift + 0.014, function (i) { return edgeIn(i, w / 2) ? null : P.curb; }, w / 2);
        for (var i = 4; i < P2.length; i += 8) {
          var p = P2[i];
          if (bridge[i] || bridge[i - 1]) continue;
          var side = (i / 8) % 2 ? 1 : -1;
          var lx = p.x + p.nx * side * 0.42, ly = p.y + p.ny * side * 0.42;
          if (onOther(ri, lx, ly, 0.15) || onOther(ri, p.x, p.y, 0.3)) continue;
          lantern(B, wx(lx), roadH(lx, ly), wz(ly));
        }
      } else {
        strip(B, P2, w, lift, function (i) { return bridge[i] ? P.stone : i % 6 < 3 ? P.concrete : P.concrete2; }, 0, grade);
        strip(B, P2, 0.03, lift + 0.006, function (i, a) { return a.wet || edgeIn(i, -w / 2 + 0.06) ? null : 0xf2eee4; }, -w / 2 + 0.06);
        strip(B, P2, 0.03, lift + 0.006, function (i, a) { return a.wet || edgeIn(i, w / 2 - 0.06) ? null : 0xf2eee4; }, w / 2 - 0.06);
        // 中心黄虚线（路口里不画）
        strip(B, P2, 0.025, lift + 0.007, function (i) { return bridge[i] || inJ[i] || inJ[i + 1] || i % 3 === 2 ? null : 0xe0b53a; }, 0);
        // 路灯：沿路两侧交替，立在路肩上（路面以内，不占地块）
        for (var li = 3; li < P2.length; li += 9) {
          var lp = P2[li];
          if (bridge[li] || bridge[li - 1] || inJ[li]) continue;
          var ls = (Math.floor(li / 9) % 2) ? 1 : -1, off = w / 2 - 0.035;
          var lx2 = lp.x + lp.nx * ls * off, ly2 = lp.y + lp.ny * ls * off;
          if (onOther(ri, lx2, ly2, 0.08)) continue;
          var gx = wx(lx2), gz = wz(ly2), gy = roadH(lx2, ly2) + lift;
          cyl(B, null, gx, gy, gz, 0.012, 0.5, 0x6c7378, 5);
          box(B, null, gx - lp.nx * ls * 0.05, gy + 0.49, gz - lp.ny * ls * 0.05, 0.11, 0.02, 0.03, 0x6c7378);
          ball(B, null, gx - lp.nx * ls * 0.1, gy + 0.47, gz - lp.ny * ls * 0.1, 0.022, 0xfff1c8, 0.7);
          (S.lamps || (S.lamps = [])).push([gx - lp.nx * ls * 0.1, gy + 0.46, gz - lp.ny * ls * 0.1]);
        }
      }
      if (!isBridgeRoad) return;
      var deckVertex = function (x, y, h, i) { return rv(x, y, h + grade[i]); };
      models.bridgeSides(B, P2, bridge, w, lift, offsetLine, deckVertex, { rail: P.stoneDark, railTop: P.stone });
      for (var k = 1; k < bridge.length; k++) {
        var q = P2[k];
        if (!bridge[k] || !bridge[k - 1] || k % 9 !== 0 || !q.wet) continue;
        var pierHeight = q.h + grade[k] + lift + 0.53;
        if (!models.place(B, 'Bridge_Pier_01', { x: wx(q.x), y: -0.6, z: wz(q.y),
          r: Math.atan2(q.ny, q.nx) - Math.PI / 2, sx: 0.23, sz: w * 0.88, sy: pierHeight })) {
          box(B, null, wx(q.x), -0.6, wz(q.y), 0.16, pierHeight, w * 0.8, P.stoneDark);
        }
      }
    }
    function finishRoads() {
    // 断头路：路头铺一个圆，不留方方的切口
    roads.forEach(function (rd, ri) {
      [rd.pts[0], rd.pts[rd.pts.length - 1]].forEach(function (e) {
        if (e[0] < 0.3 || e[1] < 0.3 || e[0] > S.W - 0.3 || e[1] > S.H - 0.3) return;
        if (/^(water|bridge)$/.test(terr(Math.floor(e[0]), Math.floor(e[1]))) || onOther(ri, e[0], e[1], rd.w / 2)) return;
        var k = rd.kind, col = k === 'old' ? P.slab : (k === 'track' ? 0xc9b48a : (k === 'lane' ? P.slab2 : P.concrete));
        pad(B, e[0], e[1], rd.w / 2, (ROAD_LIFT[k] || ROAD_LIFT.lane) + ri * 0.00001, col);
      });
    });
    }
    if (enqueue) {
      roads.forEach(function (rd, ri) { enqueue(function (batch) { B = batch; drawRoad(rd, ri); }); });
      enqueue(function (batch) { B = batch; finishRoads(); });
    } else { roads.forEach(drawRoad); finishRoads(); }
  }

  function lantern(B, x, y, z) {
    if (models.place(B, 'Street_Lamp_01', { x: x, y: y, z: z, r: 0, sx: 0.23, sz: 0.13 })) {
      (S.lamps || (S.lamps = [])).push([x + 0.064, y + 0.49, z]);
      return;
    }
    cyl(B, null, x, y, z, 0.025, 0.55, P.wood, 5);
    box(B, null, x, y + 0.5, z, 0.12, 0.03, 0.03, P.wood);
    ball(B, null, x + 0.05, y + 0.43, z, 0.055, P.red, 1.25);
    (S.lamps || (S.lamps = [])).push([x + 0.05, y + 0.43, z]);
  }

  // 码头：木栈桥朝江那边伸出去，dir=-1 往西
  function dock(B, X, Z, dir) {
    dir = dir || 1;
    if (models.place(B, 'Ferry_Pier_01', {
      x: X + dir * 0.56, y: -0.46, z: Z, r: dir * Math.PI / 2, sx: 0.56, sz: 1.18
    })) return;
    for (var i = 0; i < 5; i++) box(B, null, X + dir * (0.1 + i * 0.3), -0.06, Z, 0.27, 0.05, 0.5, i % 2 ? P.woodLight : 0xa47b52);
    for (i = 0; i < 4; i++) {
      cyl(B, null, X + dir * (0.25 + i * 0.4), -0.35, Z - 0.26, 0.035, 0.36, P.wood, 5);
      cyl(B, null, X + dir * (0.25 + i * 0.4), -0.35, Z + 0.26, 0.035, 0.36, P.wood, 5);
    }
  }

  // 石拱桥：桥面、栏杆，桥墩落在河床上。桥的走向看两头接的是哪边
  function bridge(B, x, y) {
    var X = cellX(x), Z = cellZ(y);
    var ew = terr(x - 1, y) === 'bridge' || terr(x + 1, y) === 'bridge' || terr(x - 1, y) === 'road' || terr(x + 1, y) === 'road';
    var f = { x: X, y: groundY(x, y) - 0.06, z: Z, r: ew ? 0 : Math.PI / 2 };
    var first = ew ? terr(x - 1, y) !== 'bridge' : terr(x, y - 1) !== 'bridge';
    var last = ew ? terr(x + 1, y) !== 'bridge' : terr(x, y + 1) !== 'bridge';
    // 桥面：中间拱起一点
    var n = 0, k = x, total = 0;
    if (ew) { while (terr(k - 1, y) === 'bridge') { k--; n++; } k = x; total = n; while (terr(k + 1, y) === 'bridge') { k++; total++; } }
    else { k = y; while (terr(x, k - 1) === 'bridge') { k--; n++; } k = y; total = n; while (terr(x, k + 1) === 'bridge') { k++; total++; } }
    var mid = total / 2, arch = total ? 0.14 * (1 - Math.pow((n - mid) / (mid || 1), 2)) : 0;
    box(B, f, 0, -0.02 + arch, 0, 1.01, 0.08, 0.62, P.stone);
    box(B, f, 0, 0.06 + arch, 0, 1.01, 0.012, 0.56, P.slab3);
    // 栏杆
    box(B, f, 0, 0.06 + arch, -0.3, 1.01, 0.14, 0.04, P.stoneDark);
    box(B, f, 0, 0.06 + arch, 0.3, 1.01, 0.14, 0.04, P.stoneDark);
    for (var i = -1; i <= 1; i += 2) {
      box(B, f, i * 0.45, 0.06 + arch, -0.3, 0.07, 0.2, 0.07, P.stone);
      box(B, f, i * 0.45, 0.06 + arch, 0.3, 0.07, 0.2, 0.07, P.stone);
    }
    // 桥墩和拱洞
    if (!first && !last) {
      box(B, f, 0.5, -0.6, 0, 0.18, 0.58 + arch, 0.6, P.stoneDark);
      cyl(B, { x: X + (ew ? 0 : 0), y: 0, z: Z, r: f.r }, 0, -0.3, 0, 0.001, 0.001, P.stone, 3);
    }
    if (first || last) box(B, f, first ? -0.45 : 0.45, -0.6, 0, 0.12, 0.62, 0.66, P.stoneDark);
  }

  function tree(B, x, y, z, s, kind) {
    if (kind === 'pine') {
      cyl(B, null, x, y, z, 0.04 * s, 0.25 * s, P.trunk, 5);
      cone(B, null, x, y + 0.18 * s, z, 0.26 * s, 0.42 * s, P.pine, 6);
      cone(B, null, x, y + 0.42 * s, z, 0.19 * s, 0.34 * s, P.leaf3, 6);
    } else if (kind === 'willow') {
      cyl(B, null, x, y, z, 0.05 * s, 0.4 * s, P.trunk, 5);
      ball(B, null, x, y + 0.55 * s, z, 0.3 * s, P.leaf2, 1.3);
      ball(B, null, x + 0.12 * s, y + 0.42 * s, z + 0.08 * s, 0.22 * s, P.leaf, 1.5);
    } else {
      cyl(B, null, x, y, z, 0.045 * s, 0.32 * s, P.trunk, 5);
      ball(B, null, x, y + 0.45 * s, z, 0.27 * s, P.leaf, 1);
      ball(B, null, x + 0.1 * s, y + 0.6 * s, z - 0.05 * s, 0.18 * s, P.leaf2, 1);
    }
  }

  /* 一座青瓦房：f 是朝向帧，w×d 面阔进深，h 墙高 */
  function hall(B, f, x, z, w, d, h, opt) {
    opt = opt || {};
    var y = opt.y || 0;
    box(B, f, x, y, z, w, h, d, opt.wall || P.wall);
    // 木门、窗、台基
    box(B, f, x, y - 0.01, z, w + 0.06, 0.04, d + 0.06, P.stone);
    box(B, f, x, y, z + d / 2 + 0.005, Math.min(0.18, w * 0.3), h * 0.68, 0.02, opt.door || P.wood);
    if (w > 0.45) {
      box(B, f, x - w * 0.3, y + h * 0.38, z + d / 2 + 0.005, w * 0.16, h * 0.28, 0.02, 0x5b4a3a);
      box(B, f, x + w * 0.3, y + h * 0.38, z + d / 2 + 0.005, w * 0.16, h * 0.28, 0.02, 0x5b4a3a);
    }
    roof(B, f, x, y + h, z, w + 0.14, d + 0.18, opt.rise || d * 0.42, opt.roof || P.tile, opt.lift);
  }

  // 会馆：台基、院墙、门楼、重檐大殿、红柱
  /* ---------- 江岸：岸边一行垂柳，浅水里几丛芦苇 ---------- */
  function riverside(B) {
    var D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (var y = 0; y < S.H; y++) for (var x = 0; x < S.W; x++) {
      var t = terr(x, y);
      if (t === 'water') {
        D4.forEach(function (d, k) {
          var n = terr(x + d[0], y + d[1]);
          if (!n || n === 'water' || n === 'bridge') return;
          // 芦苇：靠岸的浅水
          if (hash(x * 3 + k, y) > 0.55) {
            var rx = cellX(x) + d[0] * 0.36 + (hash(y, x + k) - 0.5) * 0.4 * Math.abs(d[1]);
            var rz = cellZ(y) + d[1] * 0.36 + (hash(x + k, y) - 0.5) * 0.4 * Math.abs(d[0]);
            for (var j = 0; j < 5; j++) cone(B, null, rx + (hash(j, x) - .5) * 0.12, -0.2, rz + (hash(y, j) - .5) * 0.12, 0.012, 0.26 + hash(j, y) * 0.12, j % 2 ? 0x8fa35a : 0xa6b46e, 4);
          }
        });
      } else if (t === 'field' || t === 'lot' || t === 'hill') {
        D4.forEach(function (d, k) {
          if (terr(x + d[0], y + d[1]) !== 'water') return;
          // 垂柳：种在地块和江水的交界上，不压到地里的房子
          if (hash(x + k * 7, y * 3) > 0.45) tree(B, cellX(x) + d[0] * 0.5 + (hash(y, k) - .5) * 0.5 * Math.abs(d[1]), groundY(x, y) - 0.05, cellZ(y) + d[1] * 0.5 + (hash(k, x) - .5) * 0.5 * Math.abs(d[0]), 0.85 + hash(x, y) * 0.3, 'willow');
        });
      }
    }
  }

  /* ---------- 动态：炊烟、行人 ---------- */
  var SMOKE_N = 4;
  function smokeTex() {
    if (S.smokeTex) return S.smokeTex;
    var cv = document.createElement('canvas'); cv.width = cv.height = 64;
    var g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return (S.smokeTex = new T.CanvasTexture(cv));
  }
  function rebuildSmoke() {
    if (!S.scene) return;
    // 材质一直复用：销毁再新建会让显卡重新编译着色器，手机上卡一下
    if (S.smoke) { S.scene.remove(S.smoke); S.smoke.geometry.dispose(); S.smoke = null; }
    var src = (S.chimneys || []).concat(S.staticSmoke || []), n = src.length / 3;
    if (!n) return;
    var pos = new Float32Array(n * SMOKE_N * 3), col = new Float32Array(n * SMOKE_N * 3);
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    var m = S.smokeMat || (S.smokeMat = new T.PointsMaterial({ size: 0.42, map: smokeTex(), transparent: true, depthWrite: false, opacity: 0.7, vertexColors: true }));
    if (S.smokeGlow != null) { m.opacity = 0.7 - S.smokeGlow * 0.5; m.color.setScalar(1 - S.smokeGlow * 0.6); }
    S.smoke = new T.Points(geo, m);
    S.smoke.userData.src = src;
    S.smoke.frustumCulled = false;
    S.scene.add(S.smoke);
  }
  function updateSmoke(t) {
    var sm = S.smoke; if (!sm) return;
    var src = sm.userData.src, pos = sm.geometry.attributes.position.array, col = sm.geometry.attributes.color.array, n = src.length / 3;
    for (var i = 0; i < n; i++) {
      var ph0 = ((i * 0.6180339) % 1);
      for (var j = 0; j < SMOKE_N; j++) {
        var u = (t * 0.18 + ph0 + j / SMOKE_N) % 1, k = (i * SMOKE_N + j) * 3;
        pos[k] = src[i * 3] + u * 0.35 + Math.sin(t * 0.8 + i + u * 4) * 0.04;
        pos[k + 1] = src[i * 3 + 1] + u * 0.9;
        pos[k + 2] = src[i * 3 + 2] + u * 0.12;
        var c = 0.5 + u * 0.42; col[k] = col[k + 1] = col[k + 2] = c;
      }
    }
    sm.geometry.attributes.position.needsUpdate = true;
    sm.geometry.attributes.color.needsUpdate = true;
  }
  // 行人：在路网上随机走，古街上人多
  function buildWalkers() {
    var nodes = [], idx = {};
    for (var y = 0; y < S.H; y++) for (var x = 0; x < S.W; x++) {
      var t = terr(x, y);
      if (t !== 'road' && t !== 'bridge') continue;
      idx[x + ',' + y] = nodes.length;
      nodes.push({ x: x, y: y, main: /^(北|中|南)街$/.test((cell(x, y) || {}).road || ''), nb: [] });
    }
    if (!nodes.length) return null;
    nodes.forEach(function (n) { [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { var j = idx[(n.x + d[0]) + ',' + (n.y + d[1])]; if (j != null) n.nb.push(j); }); });
    var main = nodes.map(function (n, i) { return n.main ? i : -1; }).filter(function (i) { return i >= 0; });
    var N = Math.min(110, Math.round(nodes.length * 0.28));
    var rig = window.JZGMapModels.pedestrians(N);
    var W = [];
    for (var i = 0; i < N; i++) {
      // 六成的人在古街上
      var a = (i % 5 < 3 && main.length) ? main[Math.floor(hash(i, 7) * main.length)] : Math.floor(hash(i, 3) * nodes.length);
      var b = nodes[a].nb.length ? nodes[a].nb[Math.floor(hash(i, 11) * nodes[a].nb.length)] : a;
      W.push({ a: a, b: b, u: hash(i, 5), sp: 0.25 + hash(i, 9) * 0.3,
        off: (hash(i, 13) - 0.5) * 0.5, gait: hash(i, 19) * Math.PI * 2 });
    }
    rig.group.userData = { nodes: nodes, W: W, rig: rig };
    return rig.group;
  }
  function updateWalkers(dt) {
    var g = S.walkers; if (!g) return;
    // 拉远了看不清，不画
    g.visible = S.dist < 30;
    if (!g.visible) return;
    var D = g.userData, nodes = D.nodes;
    D.W.forEach(function (w, i) {
      w.u += dt * w.sp;
      if (w.u >= 1) {
        w.u -= 1;
        var prev = w.a; w.a = w.b;
        var nb = nodes[w.a].nb.filter(function (j) { return j !== prev; });
        // 古街上的人尽量留在古街
        var mainNb = nb.filter(function (j) { return nodes[j].main; });
        var pool = nodes[w.a].main && mainNb.length && Math.random() < 0.85 ? mainNb : nb;
        w.b = pool.length ? pool[Math.floor(Math.random() * pool.length)] : prev;
      }
      var A = nodes[w.a], Bn = nodes[w.b];
      var ax = cellX(A.x), az = cellZ(A.y), bx = cellX(Bn.x), bz = cellZ(Bn.y);
      var dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
      var px = ax + dx * w.u - dz / L * w.off * 0.5, pz = az + dz * w.u + dx / L * w.off * 0.5;
      var py = roadH(px + S.W / 2, pz + S.H / 2) + 0.055;
      if (w.a !== w.b) w.gait += dt * w.sp * 22;
      D.rig.setPose(i, px, py, pz, Math.atan2(dx, dz), w.gait);
    });
    D.rig.commit();
  }

  /* ---------- 地标构件 ---------- */
  // 戏楼：高台、四根红柱、重檐歇山，正面敞开
  function stage(B, f, x, z, w, d, rc) {
    box(B, f, x, 0, z, w, 0.18, d, P.stoneDark);
    box(B, f, x, 0.18, z - d * 0.35, w * 0.96, 0.32, d * 0.25, P.redDark);
    [-1, -0.33, 0.33, 1].forEach(function (k) { cyl(B, f, x + k * w * 0.44, 0.18, z + d * 0.38, 0.022, 0.32, P.red, 6); });
    box(B, f, x, 0.46, z + d * 0.4, w * 0.92, 0.04, 0.03, P.gold);
    roof(B, f, x, 0.5, z, w * 1.12, d * 1.15, 0.14, rc || P.tileDark, 0.08);
    roof(B, f, x, 0.64, z, w * 0.7, d * 0.75, 0.12, rc || P.tile, 0.06);
  }
  // 牌坊：三间四柱，中间高
  function paifang(B, f, x, z, w, h, color) {
    var col = color || P.red;
    [-0.5, -0.17, 0.17, 0.5].forEach(function (k) { box(B, f, x + k * w, 0, z, 0.06, Math.abs(k) > 0.3 ? h * 0.78 : h, 0.06, col); box(B, f, x + k * w, 0, z, 0.1, 0.08, 0.1, P.stone); });
    box(B, f, x, h * 0.78, z, w * 1.04, 0.06, 0.07, P.redDark);
    box(B, f, x, h * 0.86, z + 0.04, w * 0.3, 0.1, 0.01, P.gold);
    roof(B, f, x, h, z, w * 0.42, 0.18, 0.1, P.tileDark, 0.06);
    roof(B, f, x - w * 0.34, h * 0.78, z, w * 0.36, 0.16, 0.08, P.tileDark, 0.05);
    roof(B, f, x + w * 0.34, h * 0.78, z, w * 0.36, 0.16, 0.08, P.tileDark, 0.05);
  }
  // 钟楼 / 鼓楼：方台上一座两层小阁
  function bellTower(B, f, x, z, s, drum) {
    box(B, f, x, 0, z, 0.18 * s, 0.18 * s, 0.18 * s, P.stone);
    box(B, f, x, 0.18 * s, z, 0.13 * s, 0.14 * s, 0.13 * s, P.red);
    if (drum) cyl(B, f, x, 0.21 * s, z + 0.04 * s, 0.035 * s, 0.05 * s, 0xb8432e, 8);
    else ball(B, f, x, 0.25 * s, z, 0.03 * s, P.gold);
    roof(B, f, x, 0.32 * s, z, 0.22 * s, 0.22 * s, 0.08 * s, P.glazeG, 0.04 * s);
  }
  // 六角亭
  function pavilion(B, f, x, z, s) {
    box(B, f, x, 0, z, 0.24 * s, 0.04, 0.24 * s, P.stone);
    for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; cyl(B, f, x + Math.cos(a) * 0.1 * s, 0.04, z + Math.sin(a) * 0.1 * s, 0.012 * s, 0.2 * s, P.red, 5); }
    cone(B, f, x, 0.04 + 0.2 * s, z, 0.17 * s, 0.13 * s, P.tileDark, 6);
    ball(B, f, x, 0.04 + 0.34 * s, z, 0.018 * s, P.gold);
  }
  // 照壁
  function screenWall(B, f, x, z, w) {
    box(B, f, x, 0, z, w, 0.04, 0.08, P.stone);
    box(B, f, x, 0.04, z, w * 0.94, 0.26, 0.05, P.red);
    box(B, f, x, 0.1, z + 0.027, w * 0.4, 0.12, 0.005, P.gold);
    roof(B, f, x, 0.3, z, w, 0.12, 0.06, P.tileDark, 0.04);
  }
  function incense(B, f, x, z) {
    cyl(B, f, x, 0, z, 0.05, 0.03, P.stoneDark, 8);
    cyl(B, f, x, 0.03, z, 0.045, 0.07, 0x6c5d4a, 8);
    cyl(B, f, x, 0.1, z, 0.06, 0.015, 0x5a4a3a, 8);
    cone(B, f, x, 0.115, z, 0.03, 0.05, 0x5a4a3a, 6);
  }
  function flagpole(B, f, x, z, color) {
    cyl(B, f, x, 0, z, 0.012, 0.7, P.wood, 5);
    box(B, f, x + 0.06, 0.52, z, 0.11, 0.14, 0.006, color || P.red);
  }

  // 会馆、庙：每座有自己的标志性建筑（按真实荆紫关古建群：山陕会馆的戏楼和钟鼓楼、平浪宫的多进院落、禹王宫的门楼、万寿宫的亭子、城隍庙的照壁）
  function guildHall(B, lm) {
    var r = faceOf(lm.x, lm.y, lm.w, lm.h), L = lmStreet(lm);
    var f = { x: cellX(lm.x) + (lm.w - 1) / 2, y: groundY(lm.x, lm.y), z: cellZ(lm.y) + (lm.h - 1) / 2, r: r };
    var w = (r === 0 || r === Math.PI) ? lm.w : lm.h, d = (r === 0 || r === Math.PI) ? lm.h : lm.w;
    if (L) { w = L.nx; d = L.nz; f = { x: L.x, y: f.y, z: L.z, r: L.r, sx: L.w / w, sz: L.d / d }; }
    var id = lm.id, temple = id === 'chenghuang';
    var GL = { shanshan: P.glazeG, yuwang: P.glazeB, wanshou: P.glazeG, pinglang: P.glazeB, henan: P.glazeG, chenghuang: P.glazeY }[id] || P.tile;
    var wallC = temple ? 0xb5503a : (id === 'shanshan' ? 0xd8b98a : id === 'pinglang' ? 0xe0cfa6 : P.plaster);
    box(B, f, 0, 0, 0, w - 0.04, 0.08, d - 0.04, P.stone);
    // 院墙（前墙中间留门）
    box(B, f, 0, 0.08, -d / 2 + 0.06, w - 0.1, 0.26, 0.06, wallC);
    box(B, f, -w / 2 + 0.06, 0.08, 0, 0.06, 0.26, d - 0.1, wallC);
    box(B, f, w / 2 - 0.06, 0.08, 0, 0.06, 0.26, d - 0.1, wallC);
    box(B, f, -w / 4 - 0.1, 0.08, d / 2 - 0.06, w / 2 - 0.26, 0.26, 0.06, wallC);
    box(B, f, w / 4 + 0.1, 0.08, d / 2 - 0.06, w / 2 - 0.26, 0.26, 0.06, wallC);
    [[0, -d / 2 + 0.06, w - 0.06, 0.1], [-w / 2 + 0.06, 0, 0.1, d - 0.06], [w / 2 - 0.06, 0, 0.1, d - 0.06]].forEach(function (q) { box(B, f, q[0], 0.34, q[1], q[2], 0.03, q[3], P.tileDark); });
    // 大殿（各家都有）：高台、红柱、重檐
    var hz = -d * 0.2, big = id === 'shanshan' || id === 'pinglang' || temple;
    box(B, f, 0, 0.08, hz, w * 0.66, 0.1, d * 0.34, P.stoneDark);
    box(B, f, 0, 0.18, hz - 0.02, w * 0.54, 0.34, d * 0.24, temple ? 0xc9523c : P.wallWarm);
    for (var i = 0; i < 4; i++) cyl(B, f, -w * 0.21 + i * w * 0.14, 0.18, hz + d * 0.11, 0.018, 0.34, P.red, 6);
    roof(B, f, 0, 0.52, hz, w * 0.7, d * 0.4, 0.17, GL, 0.1);
    if (big) { box(B, f, 0, 0.64, hz, w * 0.36, 0.1, d * 0.18, P.redDark); roof(B, f, 0, 0.74, hz, w * 0.5, d * 0.28, 0.17, GL, 0.09); }
    // 各家的标志
    if (id === 'shanshan') {
      // 山陕会馆：门外三间牌坊，院里戏楼对着大殿，两侧钟楼鼓楼
      paifang(B, f, 0, d / 2 - 0.16, w * 0.46, 0.6, 0x9c3a26);
      stage(B, f, 0, d * 0.2, w * 0.34, d * 0.2, GL);
      bellTower(B, f, -w * 0.36, d * 0.08, 0.9, false);
      bellTower(B, f, w * 0.36, d * 0.08, 0.9, true);
    } else if (id === 'yuwang') {
      // 禹王宫：两层门楼、院里戏楼
      box(B, f, 0, 0.08, d / 2 - 0.08, 0.3, 0.3, 0.14, P.red);
      box(B, f, 0, 0.38, d / 2 - 0.08, 0.24, 0.16, 0.12, P.redDark);
      roof(B, f, 0, 0.38, d / 2 - 0.08, 0.42, 0.28, 0.1, GL, 0.08);
      roof(B, f, 0, 0.54, d / 2 - 0.08, 0.32, 0.22, 0.12, GL, 0.08);
      stage(B, f, 0, d * 0.12, w * 0.3, d * 0.16, GL);
    } else if (id === 'wanshou') {
      // 万寿宫：门楼、院中六角亭、两株古柏
      box(B, f, 0, 0.08, d / 2 - 0.08, 0.32, 0.34, 0.14, P.red);
      roof(B, f, 0, 0.42, d / 2 - 0.08, 0.48, 0.28, 0.14, GL, 0.08);
      pavilion(B, f, 0, d * 0.14, 1);
      tree(B, sub(f, -w * 0.3, d * 0.16).x, f.y + 0.08, sub(f, -w * 0.3, d * 0.16).z, 0.7, 'pine');
      tree(B, sub(f, w * 0.3, d * 0.16).x, f.y + 0.08, sub(f, w * 0.3, d * 0.16).z, 0.7, 'pine');
    } else if (id === 'pinglang') {
      // 平浪宫：船帮会馆，三进院落一进比一进高，门口石狮、桅杆
      box(B, f, 0, 0.08, d / 2 - 0.08, 0.3, 0.3, 0.14, P.red);
      roof(B, f, 0, 0.38, d / 2 - 0.08, 0.46, 0.28, 0.13, GL, 0.08);
      hall(B, f, 0, d * 0.14, w * 0.48, d * 0.14, 0.24, { y: 0.08, rise: 0.12, wall: P.wallWarm, roof: P.tile });
      [-0.12, 0.12].forEach(function (px) { ball(B, f, px, 0.1, d / 2 - 0.12, 0.03, P.stoneDark, 1.2); });
      cyl(B, f, w * 0.38, 0.08, d * 0.3, 0.012, 0.8, P.wood, 5);
      box(B, f, w * 0.38, 0.64, d * 0.3, 0.02, 0.2, 0.12, 0xe8dcc0);
    } else if (id === 'henan') {
      // 河南会馆：门楼、小戏台
      box(B, f, 0, 0.08, d / 2 - 0.08, 0.28, 0.3, 0.14, P.red);
      roof(B, f, 0, 0.38, d / 2 - 0.08, 0.42, 0.26, 0.12, GL, 0.08);
      stage(B, f, 0, d * 0.14, w * 0.26, d * 0.14, GL);
    } else if (temple) {
      // 城隍庙：门外照壁、两根旗杆，院里大香炉
      box(B, f, 0, 0.08, d / 2 - 0.08, 0.3, 0.32, 0.14, P.redDark);
      roof(B, f, 0, 0.4, d / 2 - 0.08, 0.46, 0.28, 0.13, GL, 0.08);
      screenWall(B, f, 0, d * 0.26, w * 0.42);
      flagpole(B, f, -w * 0.32, d * 0.3, 0xd8b23a);
      flagpole(B, f, w * 0.32, d * 0.3, 0xd8b23a);
      incense(B, f, 0, d * 0.1);
      (S.staticSmoke || (S.staticSmoke = [])).push(sub(f, 0, d * 0.1).x, f.y + 0.2, sub(f, 0, d * 0.1).z);
    } else {
      box(B, f, 0, 0.08, d / 2 - 0.08, 0.3, 0.3, 0.14, P.red);
      roof(B, f, 0, 0.38, d / 2 - 0.08, 0.44, 0.28, 0.13, P.tileDark, 0.08);
    }
    // 门口一对红灯笼
    [-0.17, 0.17].forEach(function (px) { ball(B, f, px, 0.3, d / 2 - 0.04, 0.03, P.red, 1.3); (S.lamps || (S.lamps = [])).push([sub(f, px, d / 2 - 0.04).x, f.y + 0.3, sub(f, px, d / 2 - 0.04).z]); });
    return f;
  }

  function market(B, lm) {
    var f = { x: cellX(lm.x) + (lm.w - 1) / 2, y: groundY(lm.x, lm.y), z: cellZ(lm.y) + (lm.h - 1) / 2, r: 0 }, L = lmStreet(lm);
    if (L) f = { x: L.x, y: f.y, z: L.z, r: L.r, sx: L.w / L.nx, sz: L.d / L.nz };
    box(B, f, 0, 0, 0, lm.w - 0.04, 0.04, lm.h - 0.04, P.slab);
    // 石板缝
    for (var i = 1; i < lm.w * 2; i++) box(B, f, -lm.w / 2 + i * 0.5, 0.04, 0, 0.015, 0.005, lm.h - 0.1, P.slab2);
    // 摊棚：两排，布顶不同颜色
    var n = 0;
    for (var row = 0; row < 2; row++) for (var k = 0; k < 4; k++) {
      var sx = -lm.w / 2 + 0.55 + k * ((lm.w - 1.1) / 3), sz = -0.45 + row * 0.9;
      var cc = P.cloth[n++ % P.cloth.length];
      [[-.22, -.18], [.22, -.18], [-.22, .18], [.22, .18]].forEach(function (p) { cyl(B, f, sx + p[0], 0.04, sz + p[1], 0.015, 0.38, P.wood, 4); });
      roof(B, f, sx, 0.4, sz, 0.56, 0.5, 0.14, cc, 0.03);
      box(B, f, sx, 0.04, sz + 0.12, 0.42, 0.16, 0.14, P.woodLight);
      // 摊上的货
      ball(B, f, sx - 0.1, 0.24, sz + 0.12, 0.05, [P.red, 0xf2efe6, P.gold, 0x4f8048][k % 4]);
      ball(B, f, sx + 0.06, 0.24, sz + 0.1, 0.05, [0xd23a4a, P.leaf2, 0xd5452f, P.gold][k % 4]);
    }
    // 牌坊：立在临古街那一边，面朝街
    var fr = L ? L.r : faceOf(lm.x, lm.y, lm.w, lm.h);
    var half = L ? L.d / 2 : (fr === 0 || fr === Math.PI) ? lm.h / 2 : lm.w / 2;
    var pf = { x: f.x + Math.sin(fr) * (half - 0.3), y: f.y, z: f.z + Math.cos(fr) * (half - 0.3), r: fr };
    [-0.6, -0.2, 0.2, 0.6].forEach(function (px) { box(B, pf, px, 0, 0, 0.08, px * px > .1 ? 0.62 : 0.8, 0.08, P.red); });
    box(B, pf, 0, 0.62, 0, 1.4, 0.08, 0.1, P.redDark);
    roof(B, pf, 0, 0.8, 0, 0.7, 0.22, 0.12, P.tileDark, 0.06);
    roof(B, pf, -0.42, 0.62, 0, 0.5, 0.2, 0.1, P.tileDark, 0.05);
    roof(B, pf, 0.42, 0.62, 0, 0.5, 0.2, 0.1, P.tileDark, 0.05);
    box(B, pf, 0, 0.7, 0.055, 0.34, 0.12, 0.01, P.gold);
  }

  function stele(B, lm) {
    var k = Math.min(lm.w, lm.h) / 2;
    var f = { x: cellX(lm.x) + (lm.w - 1) / 2, y: groundY(lm.x, lm.y), z: cellZ(lm.y) + (lm.h - 1) / 2, r: 0 };
    if (k < 1) { steleSmall(B, f); return; }
    cyl(B, f, 0, 0, 0, 0.95, 0.06, P.stone, 18);
    cyl(B, f, 0, 0.06, 0, 0.7, 0.05, P.slab3, 18);
    // 三条省界线
    [0, 2.1, 4.2].forEach(function (a) { box(B, { x: f.x, y: 0.12, z: f.z, r: a }, 0, 0, 0.45, 0.03, 0.01, 0.8, P.redDark); });
    // 碑亭
    box(B, f, 0, 0.11, 0, 0.26, 0.08, 0.14, P.stoneDark);
    box(B, f, 0, 0.19, 0, 0.18, 0.5, 0.07, 0x8f8a7c);
    [[-.32, -.32], [.32, -.32], [-.32, .32], [.32, .32]].forEach(function (p) { cyl(B, f, p[0], 0.11, p[1], 0.03, 0.62, P.red, 6); });
    roof(B, f, 0, 0.73, 0, 0.9, 0.9, 0.24, P.tileDark, 0.12);
    tree(B, f.x - 1.1, f.y, f.z - 0.2, 0.9, 'round');
    tree(B, f.x + 1.1, f.y, f.z + 0.3, 0.8, 'round');
  }

  // 一格大小的界碑亭
  function steleSmall(B, f) {
    cyl(B, f, 0, 0, 0, 0.44, 0.05, P.stone, 14);
    box(B, f, 0, 0.05, 0, 0.16, 0.06, 0.1, P.stoneDark);
    box(B, f, 0, 0.11, 0, 0.11, 0.36, 0.05, 0x8f8a7c);
    [[-.24, -.24], [.24, -.24], [-.24, .24], [.24, .24]].forEach(function (p) { cyl(B, f, p[0], 0.05, p[1], 0.02, 0.42, P.red, 6); });
    roof(B, f, 0, 0.47, 0, 0.66, 0.66, 0.17, P.tileDark, 0.08);
  }

  // 古街的关门：古街上标了 G 的格子，城门楼横跨街面
  function gates(B) {
    for (var y = 0; y < S.H; y++) for (var x = 0; x < S.W; x++) {
      var c = cell(x, y);
      if (!c || c.terrain !== 'road' || !c.gate) continue;
      var ns = isRoad(x, y - 1) || isRoad(x, y + 1);
      var f = { x: cellX(x), y: groundY(x, y), z: cellZ(y), r: ns ? 0 : Math.PI / 2 };
      var rd = nearestRoad(x + 0.5, y + 0.5);
      if (rd && rd.d < 0.6) {
        f.x = wx(rd.p[0]); f.z = wz(rd.p[1]);
        f.y = roadH(rd.p[0], rd.p[1]) + (ROAD_LIFT[rd.rd.kind] || ROAD_LIFT.lane);
        f.r = Math.atan2(rd.t[0], rd.t[1]);
      }
      if (models.place(B, 'Street_Archway_01', Object.assign({ sx: 1.1, sz: 0.5 }, f))) continue;
      box(B, f, -0.42, 0, 0, 0.26, 0.5, 0.44, P.stone);
      box(B, f, 0.42, 0, 0, 0.26, 0.5, 0.44, P.stone);
      box(B, f, 0, 0.38, 0, 1.1, 0.16, 0.44, P.stone);
      box(B, f, 0, 0.54, 0, 0.8, 0.26, 0.34, P.red);
      roof(B, f, 0, 0.8, 0, 1.05, 0.54, 0.22, P.tileDark, 0.1);
    }
  }

  function northGate(B) {
    for (var x = 0; x < S.W; x++) {
      var c = cell(x, 0);
      if (!c || c.terrain !== 'road' || !/^北街$/.test(c.road || '') || !isRoad(x, 1)) continue;
      if (isRoad(x - 1, 0)) continue;
      var f = { x: cellX(x), y: 0, z: cellZ(0) - 0.3, r: 0 };
      box(B, f, -0.55, 0, 0, 0.42, 0.55, 0.5, P.stone);
      box(B, f, 0.55, 0, 0, 0.42, 0.55, 0.5, P.stone);
      box(B, f, 0, 0.42, 0, 1.52, 0.18, 0.5, P.stone);
      box(B, f, 0, 0.6, 0, 1.1, 0.32, 0.38, P.red);
      roof(B, f, 0, 0.92, 0, 1.4, 0.62, 0.26, P.tileDark, 0.12);
      return;
    }
  }

  // 地图外的山、江、田：让小镇像长在真实地形里
  function outskirts(B) {
    var W = S.W, H = S.H, x, y;
    // 西边远山
    for (y = -4; y < H + 4; y++) for (x = -7; x < 0; x++) {
      if (y >= 0 && y < H && terr(0, y) === 'water') { box(B, null, cellX(x), -0.6, cellZ(y), 1.001, 0.4, 1.001, P.bed); continue; }
      var d = -x, h = 0.3 + d * 0.32 + Math.sin(y * 0.7 + x) * 0.25 + hash(x, y) * 0.3;
      box(B, null, cellX(x), -0.6, cellZ(y), 1.001, h + 0.6, 1.001, d > 4 ? P.hill3 : (hash(x, y) > .5 ? P.hill : P.hill2));
      if (hash(y, x) > .55) tree(B, cellX(x) + (hash(x, y + 9) - .5) * .5, h, cellZ(y), 0.8 + hash(x, y) * .5, 'pine');
    }
    // 东山：古镇背后的山
    for (y = -4; y < H + 4; y++) for (x = W; x < W + 6; x++) {
      var e = x - W + 1, h2 = 0.35 + e * 0.3 + Math.sin(y * 0.5) * 0.2 + hash(x, y) * 0.25;
      box(B, null, cellX(x), -0.6, cellZ(y), 1.001, h2 + 0.6, 1.001, e > 3 ? P.hill3 : (hash(x, y) > .5 ? P.hill : P.hill2));
      if (hash(x, y) > .45) tree(B, cellX(x), h2, cellZ(y) + (hash(y, x) - .5) * .5, 0.85, 'pine');
    }
    // 南北延伸：江继续流，岸上是田
    [[-4, 0], [H, H + 4]].forEach(function (span) {
      for (y = span[0]; y < span[1]; y++) for (x = 0; x < W; x++) {
        var ref = y < 0 ? 0 : H - 1;
        var t = terr(x, ref);
        if (t === 'water' || t === 'bridge') { box(B, null, cellX(x), -0.6, cellZ(y), 1, 0.4, 1, P.bed); continue; }
        var hh = t === 'hill' ? hillH(x, ref) : 0.02;
        box(B, null, cellX(x), -0.6, cellZ(y), 1.001, hh + 0.6, 1.001, t === 'hill' ? P.hill2 : (t === 'far' ? P.grassDeep : P.grass));
        if (t !== 'hill' && t !== 'far' && t !== 'bank' && t !== 'dock') {
          if (hash(x, y) > .6) ball(B, null, cellX(x), 0.05, cellZ(y), 0.06, P.furrow, 0.6);
        } else if (hash(x, y) > .6) tree(B, cellX(x), hh, cellZ(y), 0.8, 'pine');
      }
    });
  }

  function landmark(B, lm) {
    var frame = lmFrame(lm);
    var modelId = models.landmark(lm.id);
    var role = ({school:'school', gov:'gov', temple:'chenghuang'})[lm.look];
    if (!models.size(modelId) && role) modelId = models.landmark(role);
    frame = fitBuildingModel(modelId, frame, { ax: lm.x, ay: lm.y, pw: lm.w, ph: lm.h });
    (S.landmarkFrames || (S.landmarkFrames = {}))[lm.id] = frame;
    if (placeOnGround(B, modelId, frame, 0.003)) return;
    if (lm.look === 'plaza') {
      box(B, frame, 0, 0, 0, 0.94, 0.045, 0.94, P.stone);
      box(B, frame, 0, 0.045, -0.32, 0.52, 0.20, 0.045, P.wood);
      return;
    }
    if (lm.id === 'market') market(B, lm);
    else if (lm.id === 'sanshengbei') stele(B, lm);
    else if (MODERN[lm.id]) MODERN[lm.id](B, frame, lm);
    else guildHall(B, lm);
  }
  // 地标也沿路而建：地块随路变形，建筑正面平行于路边
  function lmStreet(lm, avoidOld, bx) {
    bx = bx || pbox({ x: lm.x, y: lm.y, pw: lm.w, ph: lm.h });
    var fe = frontEdge(bx, avoidOld), sf = fe && frameFor(bx, fe, 0.06, { fullDepth: true });
    if (!sf) return null;
    sf.nx = fe.k % 2 ? lm.h : lm.w; sf.nz = fe.k % 2 ? lm.w : lm.h;   // 沿街几格、进深几格
    return sf;
  }
  // 现代建筑朝公路开门（泰安街、省道），没有公路才朝古街
  function lmFrame(lm) {
    var bx = pbox({ x: lm.x, y: lm.y, pw: lm.w, ph: lm.h });
    var sf = lmStreet(lm, Boolean(MODERN[lm.id] || lm.look === 'school' || lm.look === 'gov'), bx) || fieldFrame(bx);
    return { x: sf.x, y: bx.top, z: sf.z, r: sf.r, sx: sf.w, sz: sf.d };
  }
  function landmarkPosition(lm) { return (S.landmarkFrames || {})[lm.id] || lmFrame(lm); }
  function fitBuildingModel(id, frame, lot, keepFront) {
    var size = models.size(id);
    if (!size) return frame;
    var initial = Math.min(frame.sx / size[0], frame.sz / size[2]);
    var maxScale = Math.hypot(lot.pw, lot.ph) / Math.max(size[0], size[2]);
    var best = frame, bestScale = initial;
    var centers = [[frame.x, frame.z]];
    if (keepFront) {
      // 放大时可沿门脸线左右微调，留住同一条临街线。
      centers = [0, -0.12, 0.12, -0.22, 0.22].map(u => streetLocal(frame, u * frame.sx, frame.sz / 2));
    } else {
      for (var v of [0.24, 0.5, 0.76]) for (var u of [0.24, 0.5, 0.76]) {
        var p = wp(lot.ax + lot.pw * u, lot.ay + lot.ph * v);
        centers.push([wx(p[0]), wz(p[1])]);
      }
      if (lot.pid != null) {
        var sumX = 0, sumZ = 0, cnt = 0;
        for (var cj = 0; cj < lot.ph; cj++) for (var ci = 0; ci < lot.pw; ci++) {
          if (cell(lot.ax + ci, lot.ay + cj)?.pid !== lot.pid) continue;
          var cp = wp(lot.ax + ci + 0.5, lot.ay + cj + 0.5);
          var cx = wx(cp[0]), cz = wz(cp[1]);
          centers.push([cx, cz]);
          sumX += cx; sumZ += cz; cnt++;
        }
        if (cnt > 1) centers.push([sumX / cnt, sumZ / cnt]);
      }
    }
    var ca = Math.cos(frame.r), sa = Math.sin(frame.r);
    function centerAt(x, z, scale) {
      var halfDepth = keepFront ? size[2] * scale / 2 : 0;
      return [x - sa * halfDepth, z - ca * halfDepth];
    }
    function fits(x, z, scale) {
      [x, z] = centerAt(x, z, scale);
      var hw = size[0] * scale * 0.5 + (keepFront ? 0.018 : 0.028), hd = size[2] * scale * 0.5;
      var rear = -hd - 0.028, front = hd + (keepFront ? 0.02 : 0.028);
      var nx = Math.max(2, Math.ceil(hw * 8)), nz = Math.max(2, Math.ceil((front - rear) * 4));
      for (var j = 0; j <= nz; j++) for (var i = 0; i <= nx; i++) {
        var u = hw * (2 * i / nx - 1), v = rear + (front - rear) * j / nz;
        var px = x + ca * u + sa * v, pz = z - sa * u + ca * v;
        var g = gridCellAt(px, pz);
        if (lot.pid != null) {
          if (cell(g.x, g.y)?.pid !== lot.pid && !(keepFront && onLotShoulder(lot, px, pz, g))) return false;
        } else if (g.x < lot.ax || g.y < lot.ay || g.x >= lot.ax + lot.pw || g.y >= lot.ay + lot.ph) return false;
        if (roadGap([px + S.W / 2, pz + S.H / 2], 0.05) < 0.05) return false;
      }
      return true;
    }
    for (var [x, z] of centers) {
      if (maxScale <= bestScale || !fits(x, z, bestScale)) continue;
      var lo = bestScale, hi = maxScale;
      for (var step = 0; step < 6; step++) {
        var trial = (lo + hi) * 0.5;
        if (fits(x, z, trial)) lo = trial;
        else hi = trial;
      }
      if (lo > bestScale * 1.01) {
        bestScale = lo;
        var pos = centerAt(x, z, lo);
        best = Object.assign({}, frame, { x: pos[0], z: pos[1], sx: size[0] * lo, sz: size[2] * lo });
      }
    }
    return best;
  }
  // 只按模型实际占地取高程。落差明显时在模型脚下补齐石基，坡下不会露出空隙。
  function placeOnGround(B, id, frame, offset, alignFront) {
    var size = models.size(id);
    if (!size) return false;
    var scale = Math.min(frame.sx / size[0], frame.sz / size[2]);
    var w = size[0] * scale, d = size[2] * scale, c = Math.cos(frame.r), s = Math.sin(frame.r);
    // 模型等比缩放后可能比预留框浅，按实际外沿贴齐门脸线。
    if (alignFront) {
      var move = (frame.sz - d) / 2;
      frame.x += s * move;
      frame.z += c * move;
    }
    var nx = Math.max(2, Math.ceil(w * 2)), nz = Math.max(2, Math.ceil(d * 2));
    var high = -Infinity;
    for (var j = 0; j <= nz; j++) for (var i = 0; i <= nx; i++) {
      var u = (i / nx - 0.5) * w, v = (j / nz - 0.5) * d;
      var y = terrainYAt(frame.x + c * u + s * v, frame.z - s * u + c * v);
      high = Math.max(high, y);
    }
    frame.y = high + offset;
    var point = function (u, v) { return [frame.x + c * u + s * v, frame.z - s * u + c * v]; };
    if (alignFront) {
      var front = point(0, d / 2);
      var nr = nearestRoad(front[0] + S.W / 2, front[1] + S.H / 2);
      if (nr && nr.d - nr.rd.w / 2 < 0.20) {
        var grade = roadH(nr.p[0], nr.p[1]) + (ROAD_LIFT[nr.rd.kind] || ROAD_LIFT.lane);
        frame.y = Math.max(frame.y, Math.min(frame.y + 0.1, grade + 0.012));
      }
    }
    function baseEdge(a, b, top, color) {
      var ya = Math.min(top, terrainYAt(a[0], a[1]) - 0.012);
      var yb = Math.min(top, terrainYAt(b[0], b[1]) - 0.012);
      if (top - Math.min(ya, yb) < 0.045) return;
      var v0 = [a[0], top, a[1]], v1 = [b[0], top, b[1]], v2 = [b[0], yb, b[1]], v3 = [a[0], ya, a[1]];
      B.tri(v0, v1, v2, color); B.tri(v0, v2, v3, color);
      B.tri(v0, v2, v1, color); B.tri(v0, v3, v2, color);
    }
    var corners = [[-w * 0.49, -d * 0.49], [w * 0.49, -d * 0.49], [w * 0.49, d * 0.49], [-w * 0.49, d * 0.49]];
    for (var edge = 0; edge < 4; edge++) {
      var a = corners[edge], b = corners[(edge + 1) % 4], steps = Math.max(nx, nz);
      var previous = point(a[0], a[1]);
      for (var k = 1; k <= steps; k++) {
        var u = k / steps, next = point(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u);
        baseEdge(previous, next, frame.y, k % 2 ? P.slab2 : P.slab3);
        previous = next;
      }
    }
    frame.sx = w; frame.sz = d;
    return models.place(B, id, frame);
  }
  // 平顶小楼：墙、楼层线、窗、檐口；正面朝 +Z
  function block(B, f, x, z, w, d, floors, wall, opt) {
    opt = opt || {};
    var fh = 0.26, h = floors * fh;
    box(B, f, x, 0, z, w, h, d, wall);
    for (var k = 1; k < floors; k++) box(B, f, x, k * fh - 0.01, z, w + 0.02, 0.02, d + 0.02, opt.band || 0xd9d2c2);
    for (k = 0; k < floors; k++) {
      var n = Math.max(2, Math.round(w / 0.2));
      for (var i = 0; i < n; i++) {
        if (k === 0 && opt.door && i === Math.floor(n / 2)) continue;
        box(B, f, x - w / 2 + (i + 0.5) * w / n, k * fh + 0.08, z + d / 2 + 0.005, w / n * 0.55, 0.11, 0.012, opt.win || 0x6f8fa3);
        box(B, f, x - w / 2 + (i + 0.5) * w / n, k * fh + 0.08, z - d / 2 - 0.005, w / n * 0.55, 0.11, 0.012, opt.win || 0x6f8fa3);
      }
      // 两侧山墙也开一扇
      box(B, f, x + w / 2 + 0.005, k * fh + 0.08, z, 0.012, 0.11, d * 0.3, opt.win || 0x6f8fa3);
      box(B, f, x - w / 2 - 0.005, k * fh + 0.08, z, 0.012, 0.11, d * 0.3, opt.win || 0x6f8fa3);
    }
    if (opt.door) box(B, f, x, 0, z + d / 2 + 0.006, 0.14, 0.19, 0.014, opt.door);
    box(B, f, x, h, z, w + 0.05, 0.04, d + 0.05, opt.cap || 0xcfc6b4);
    return h;
  }
  var MODERN = {
    // 邮局：绿色门头的两层小楼，门口一个绿邮筒
    post: function (B, f) {
      box(B, f, 0, 0, 0, 0.9, 0.03, 0.9, 0xd6d0c2);
      var h = block(B, f, 0, -0.08, 0.76, 0.5, 2, 0xf4f1ea, { door: 0x2f6b4a, win: 0x86a8b6, band: 0x2f7d55 });
      box(B, f, 0, 0.27, 0.19, 0.7, 0.09, 0.04, 0x2f7d55);
      box(B, f, 0, 0.285, 0.212, 0.42, 0.05, 0.006, 0xf2e6a2);
      cyl(B, f, 0.34, 0, 0.32, 0.045, 0.2, 0x2f7d55, 10);
      box(B, f, 0.34, 0.2, 0.32, 0.1, 0.02, 0.1, 0x245f42);
      box(B, f, 0.34, 0.12, 0.366, 0.05, 0.012, 0.004, 0x1c3a2a);
      box(B, f, -0.3, 0, 0.3, 0.16, 0.05, 0.1, 0xb9b2a4);
      box(B, f, 0, h, -0.08, 0.16, 0.06, 0.12, 0xb9b2a4);
    },
    // 茶馆：两层木楼、二楼回廊、门口两盏灯笼和一面「茶」字旗，门前摆两张方桌
    teahouse: function (B, f) {
      box(B, f, 0, 0, 0, 0.92, 0.03, 0.92, 0xcbbf9e);
      hall(B, f, 0, -0.1, 0.84, 0.54, 0.3, { wall: 0xb98a5a, roof: P.tile, rise: 0.08, lift: 0.06 });
      box(B, f, 0, 0.32, -0.1, 0.78, 0.26, 0.46, 0xc89a68);
      box(B, f, 0, 0.32, 0.15, 0.82, 0.03, 0.08, P.wood);
      box(B, f, 0, 0.38, 0.185, 0.82, 0.06, 0.012, P.woodLight);
      [-0.36, -0.12, 0.12, 0.36].forEach(function (px) { box(B, f, px, 0.32, 0.185, 0.022, 0.12, 0.022, P.wood); });
      [-0.22, 0, 0.22].forEach(function (px) { box(B, f, px, 0.42, 0.135, 0.12, 0.12, 0.01, 0x5b4a3a); });
      // 二层茶楼：比周围铺子高一截，远处就能看见
      box(B, f, 0, 0.58, -0.12, 0.66, 0.26, 0.4, 0xc89a68);
      box(B, f, 0, 0.62, 0.085, 0.66, 0.14, 0.012, 0x5b4a3a);
      [-0.22, 0, 0.22].forEach(function (px) { box(B, f, px, 0.64, 0.092, 0.14, 0.1, 0.008, 0xf2d48a); });
      roof(B, f, 0, 0.58, -0.1, 0.96, 0.66, 0.22, P.tileDark, 0.1);
      roof(B, f, 0, 0.86, -0.12, 0.82, 0.56, 0.26, P.tileDark, 0.12);
      [-0.32, 0.32].forEach(function (px) { cyl(B, f, px, 0.7, 0.12, 0.04, 0.08, 0xe0453a, 8); });
      box(B, f, 0, 0.25, 0.2, 0.36, 0.06, 0.02, 0x3b2a1e);
      box(B, f, 0, 0.258, 0.212, 0.28, 0.04, 0.008, P.gold);
      [-0.3, 0.3].forEach(function (px) { cyl(B, f, px, 0.2, 0.22, 0.035, 0.07, 0xe0453a, 8); });
      // 门口高杆挂大红幌子
      cyl(B, f, 0.44, 0, 0.38, 0.02, 1.45, P.wood, 4);
      box(B, f, 0.33, 1.02, 0.38, 0.22, 0.42, 0.016, 0xc8352a);
      box(B, f, 0.33, 1.08, 0.39, 0.12, 0.12, 0.006, 0xf6e7c4);
      box(B, f, 0.33, 0.8, 0.38, 0.22, 0.03, 0.02, P.gold);
      [[-0.2, 0.36], [0.08, 0.38]].forEach(function (t) { box(B, f, t[0], 0.06, t[1], 0.14, 0.015, 0.14, P.wood); cyl(B, f, t[0], 0, t[1], 0.012, 0.06, P.wood, 4); });
    },
    // 小马顶点理发店：两层门脸，玻璃橱窗，红招牌，门口转灯
    barber: function (B, f) {
      box(B, f, 0, 0, 0, 0.86, 0.03, 0.86, 0xd8ceba);
      var h = block(B, f, 0, -0.06, 0.7, 0.56, 2, 0xf6f1e8, { win: 0x88a9bb });
      box(B, f, 0, 0.02, 0.225, 0.56, 0.2, 0.012, 0xa9d0dc);            // 落地玻璃
      box(B, f, 0, 0.02, 0.231, 0.12, 0.2, 0.012, 0x5a4a3a);            // 门
      box(B, f, 0, 0.28, 0.23, 0.72, 0.1, 0.04, 0xc2563a);              // 招牌
      box(B, f, 0, 0.3, 0.255, 0.5, 0.05, 0.005, 0xfff2df);
      // 条纹雨棚
      for (var i = 0; i < 6; i++) box(B, f, -0.3 + i * 0.12, 0.25, 0.29, 0.12, 0.02, 0.12, i % 2 ? 0xffffff : 0xc2563a);
      // 转灯：红白蓝一节一节，顶上一颗球
      var px = 0.4, pz = 0.3;
      cyl(B, f, px, 0, pz, 0.035, 0.06, 0x8c8c8c, 8);
      for (i = 0; i < 6; i++) cyl(B, f, px, 0.06 + i * 0.045, pz, 0.028, 0.045, [0xd23a2e, 0xffffff, 0x2f5fa8][i % 3], 8);
      ball(B, f, px, 0.36, pz, 0.035, 0xf1efe8);
      box(B, f, 0, h, -0.06, 0.2, 0.08, 0.14, 0xb9b2a4);                 // 屋顶水箱
    },
    // 客车站：长条站房 + 雨棚 + 一辆客车
    station: function (B, f) {
      box(B, f, 0, 0, 0, 0.92, 0.03, 0.92, 0xbdb6a6);
      block(B, f, 0, -0.22, 0.86, 0.36, 1, 0xf0ebe0, { door: 0x5a4a3a, win: 0x7d9cae });
      box(B, f, 0, 0.27, -0.24, 0.6, 0.07, 0.03, 0x2f6fb0);
      for (var i = -1; i <= 1; i++) cyl(B, f, i * 0.36, 0, 0.12, 0.015, 0.24, 0xb0aaa0, 6);
      box(B, f, 0, 0.24, 0.02, 0.86, 0.025, 0.3, 0x5f7f91);              // 雨棚
      // 客车
      var bf = { x: f.x, y: f.y, z: f.z, r: f.r };
      box(B, bf, 0.08, 0.03, 0.32, 0.62, 0.16, 0.2, 0xf2f0ea);
      box(B, bf, 0.08, 0.1, 0.32, 0.6, 0.06, 0.205, 0x5b7c94);
      box(B, bf, 0.08, 0.04, 0.32, 0.63, 0.03, 0.21, 0x3e8f5f);
      [-0.15, 0.3].forEach(function (wx) { cyl(B, bf, wx, 0, 0.42, 0.035, 0.03, 0x333333, 8); });
    },
    // 镇政府：三层办公楼，台阶，门前旗杆
    gov: function (B, f) {
      box(B, f, 0, 0, 0, 0.92, 0.03, 0.92, 0xcfc8b8);
      block(B, f, 0, -0.12, 0.8, 0.44, 3, 0xf3efe6, { door: 0x6a5642, win: 0x7f9fb2, cap: 0xb8afa0 });
      box(B, f, 0, 0, 0.14, 0.3, 0.04, 0.12, 0xbfb6a6);
      cyl(B, f, 0, 0, 0.34, 0.012, 0.75, 0xd9d9d9, 6);
      box(B, f, 0.08, 0.6, 0.34, 0.15, 0.1, 0.008, 0xd8382a);
      tree(B, f.x + Math.cos(f.r) * 0.33 + Math.sin(f.r) * 0.3, f.y, f.z - Math.sin(f.r) * 0.33 + Math.cos(f.r) * 0.3, 0.5, 'round');
    },
    // 卫生院：白楼，正面红十字
    clinic: function (B, f) {
      box(B, f, 0, 0, 0, 0.9, 0.03, 0.9, 0xd6d0c2);
      var h = block(B, f, 0, -0.08, 0.74, 0.5, 2, 0xfbfaf6, { door: 0x7fa4b8, win: 0x8fb0c2 });
      box(B, f, 0, h + 0.04, 0.12, 0.16, 0.05, 0.03, 0xd8382a);
      box(B, f, 0, h + 0.005, 0.12, 0.05, 0.14, 0.03, 0xd8382a);
      box(B, f, 0, h - 0.1, 0.175, 0.4, 0.06, 0.01, 0x3f8a68);
    },
    // 小学：教学楼 + 红色跑道 + 旗杆
    school: function (B, f) {
      box(B, f, 0, 0, 0, 0.94, 0.03, 0.94, 0xc7bea9);
      block(B, f, 0, -0.26, 0.86, 0.34, 3, 0xf1e6cf, { door: 0x7a5a3e, win: 0x7f9fb2, band: 0xd9824a });
      box(B, f, 0, 0.03, 0.2, 0.74, 0.01, 0.42, 0xc0563f);
      box(B, f, 0, 0.035, 0.2, 0.56, 0.01, 0.26, 0x7faa5f);
      cyl(B, f, 0.4, 0, 0.36, 0.01, 0.6, 0xdddddd, 6);
      box(B, f, 0.46, 0.5, 0.36, 0.12, 0.08, 0.008, 0xd8382a);
    }
  };

  /* ---------------- 江面：细分网格，顶点上下起伏 ---------------- */
  function buildWater() {
    var Tt = terrainWin();
    var w = Tt ? Tt.cols : S.W + 16, h = Tt ? Tt.rows : S.H + 10;
    var g = new T.PlaneGeometry(w, h, 60, 56);
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.09, 0);
    var m = new T.MeshPhongMaterial({ color: P.water, shininess: 70, specular: 0x9fd2cf, transparent: true, opacity: 0.88, flatShading: true });
    var mesh = new T.Mesh(g, m);
    mesh.receiveShadow = true;
    S.waterBase = g.attributes.position.array.slice();
    return mesh;
  }
  function waveWater(t) {
    if (!S.water) return;
    var a = S.water.geometry.attributes.position, b = S.waterBase;
    for (var i = 0; i < a.count; i++) {
      var x = b[i * 3], z = b[i * 3 + 2];
      a.array[i * 3 + 1] = b[i * 3 + 1] + Math.sin(z * 1.7 + t * 1.3) * 0.018 + Math.cos(x * 2.3 + t * 0.9) * 0.012;
    }
    a.needsUpdate = true;
  }

  // 丹江的中线：从北边进镇那段水开始，一行一行接着找离上一行最近的那段水面（支流、河汊不跟），再顺一下
  function riverPath() {
    var c = [], prev = null;
    for (var y = 0; y < S.H; y++) {
      var runs = [], run = null;
      for (var x = 0; x <= S.W; x++) {
        var t = x < S.W ? terr(x, y) : '';
        var wet = t === 'water' || t === 'bridge' || t === 'dock';
        if (wet && t !== 'dock') { if (!run) run = [x, x]; else run[1] = x; }
        else if (run) { runs.push(run); run = null; }
      }
      var best = null, bd = 1e9, ref = prev ? prev.x : S.W * 0.6;
      runs.forEach(function (r) {
        var m = (r[0] + r[1] + 1) / 2, d = Math.abs(m - ref) - (prev ? 0 : (r[1] - r[0]) * 0.5);
        if (d < bd) { bd = d; best = r; }
      });
      if (best && prev && bd > 3) best = null;           // 离得太远就不是同一条江
      var v = best ? { x: (best[0] + best[1] + 1) / 2, w: best[1] - best[0] + 1, lo: best[0], hi: best[1] + 1 } : null;
      c.push(v); if (v) prev = v;
    }
    for (var i = 0; i < c.length; i++) if (!c[i]) c[i] = c[i - 1] || c.find(function (q) { return q; }) || { x: S.W / 2, w: 1, lo: S.W / 2 - .5, hi: S.W / 2 + .5 };
    // 中线顺一下，再夹回这一行的水面里，免得转弯时切过岸
    return c.map(function (q, i) {
      var a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)];
      var x = (a.x + q.x * 2 + b.x) / 4;
      x = Math.max(q.lo + 0.3, Math.min(q.hi - 0.3, x));
      return { x: x, w: q.w, lo: q.lo, hi: q.hi };
    });
  }
  // 船所在那一格是不是水（不是就藏起来）
  function wetAt(fx, fy) {
    var t = terr(Math.floor(fx), Math.floor(fy));
    return t === 'water' || t === 'bridge';
  }
  function riverAt(path, fy) {
    var i = Math.max(0, Math.min(path.length - 1, Math.floor(fy))), j = Math.min(path.length - 1, i + 1), u = fy - Math.floor(fy);
    var A = path[i], Bq = path[j];
    return { x: A.x + (Bq.x - A.x) * u, w: A.w + (Bq.w - A.w) * u, lo: Math.max(A.lo, Bq.lo) * 1, hi: Math.min(A.hi, Bq.hi) };
  }

  // 江上的船：沿江的中线慢慢顺水漂
  function buildBoats() {
    var list = [];
    var size = models.size('RiverBoat_01'), depth = 0.84;
    var halfWidth = size[0] * depth / size[2] / 2;
    for (var i = 0; i < 3; i++) {
      var boat = new T.Group();
      var hull = models.object('RiverBoat_01', { x: 0, y: -0.025, z: 0, r: 0, sx: halfWidth * 2, sz: depth });
      hull.castShadow = false;   // 船一直在动，避免每帧重算阴影图
      boat.add(hull);
      boat.userData = { speed: 0.35 + i * 0.12, s0: 2 + i * 8, lane: (i - 1) * 0.28,
        halfWidth: halfWidth, halfDepth: depth / 2 };
      list.push(boat);
    }
    return list;
  }

  /* ---------------- 玩家地块 ---------------- */
  var PLOT_NEIGHBORS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  function samePid(c, x, y) { var o = cell(x, y); return !!(o && c.pid != null && o.pid === c.pid); }
  function plate(B, c, x, y, gy, color) {
    var face = groundFace(x, y, 0.012);
    var edges = PLOT_NEIGHBORS.map(function (d) { return !samePid(c, x + d[0], y + d[1]); });
    if (!edges.some(Boolean)) {
      quad(B, face[0], face[1], face[2], face[3], color);
      return;
    }
    // 线上地块边缘内收 0.04 格。沿原地表取高，让临街的田埂随路肩落地。
    function inset(distance) {
      var north = edges[0] ? distance : 0, east = edges[1] ? distance : 0;
      var south = edges[2] ? distance : 0, west = edges[3] ? distance : 0;
      return [[west, north], [1-east, north], [1-east, 1-south], [west, 1-south]].map(function (uv) {
        var p = wp(x + uv[0], y + uv[1]), px = wx(p[0]), pz = wz(p[1]);
        return [px, surfaceHeight(face, px, pz) ?? gy + 0.012, pz];
      });
    }
    var lip = inset(0.04), top = c.owner ? lip : inset(0.075);
    quad(B, top[0], top[1], top[2], top[3], color);
    var soil = lerpHex(color, 0x5a4630, 0.25);
    var rim = parcelStyle.boundary(c.terrain === 'field');
    for (var k = 0; k < 4; k++) {
      if (!edges[k]) continue;
      var next = (k + 1) % 4, a = face[k], b = face[next];
      quad(B, [a[0], a[1]-0.011, a[2]], [b[0], b[1]-0.011, b[2]], lip[next], lip[k], soil);
      if (!c.owner) quad(B, lip[k], lip[next], top[next], top[k], rim);
    }
  }
  // 地块外框（世界坐标）：中心、宽、深、最高的地面
  function pbox(c) {
    var ax = c.ax != null ? c.ax : c.x, ay = c.ay != null ? c.ay : c.y, pw = c.pw || 1, ph = c.ph || 1;
    var lotCache = c.pid != null && WARP && WARP.parcelBoxes;
    var key = lotCache && [c.pid, ax, ay, pw, ph].join(',');
    if (key && lotCache.has(key)) return lotCache.get(key);
    var top = 0;
    for (var dy = 0; dy < ph; dy++) for (var dx = 0; dx < pw; dx++) top = Math.max(top, groundY(ax + dx, ay + dy));
    var q = [wc(ax, ay), wc(ax + pw, ay), wc(ax + pw, ay + ph), wc(ax, ay + ph)];
    var ctr = wp(ax + pw / 2, ay + ph / 2);
    // 地块的「横向」：上下两条边的平均方向，房子跟着转
    var ux = (q[1][0] - q[0][0]) + (q[2][0] - q[3][0]), uy = (q[1][1] - q[0][1]) + (q[2][1] - q[3][1]);
    var bx = { ax: ax, ay: ay, pw: pw, ph: ph, X: wx(ctr[0]), Z: wz(ctr[1]), top: top, q: q, ang: Math.atan2(uy, ux) };
    if (key) {
      bx.pid = c.pid;
      var face = frontEdge(bx);
      if (face && face.road) fitStreetLot(bx, face, c.terrain === 'lot');
      lotCache.set(key, bx);
    }
    return bx;
  }
  function streetLocal(frame, x, z) {
    var ca = Math.cos(frame.r), sa = Math.sin(frame.r);
    return [frame.x + ca * x + sa * z, frame.z - sa * x + ca * z];
  }
  function insideStreet(frame, x, z) {
    var dx = x - frame.x, dz = z - frame.z, ca = Math.cos(frame.r), sa = Math.sin(frame.r);
    return Math.abs(dx * ca - dz * sa) <= frame.w / 2 && Math.abs(dx * sa + dz * ca) <= frame.d / 2;
  }
  function frontageShoulder(bx, face, x, y) {
    if (!isRoad(x, y)) return false;
    var dir = PLOT_NEIGHBORS[face.k];
    if (cell(x - dir[0], y - dir[1])?.pid !== bx.pid) return false;
    var { ax, ay, pw, ph } = bx;
    if (face.k % 2 === 0) return x >= ax && x < ax + pw && y === (face.k === 0 ? ay - 1 : ay + ph);
    return y >= ay && y < ay + ph && x === (face.k === 1 ? ax + pw : ax - 1);
  }
  function onLotShoulder(bx, x, z, hit) {
    return bx.frontage && frontageShoulder(bx, bx.front, hit.x, hit.y) && insideStreet(bx.frontage, x, z);
  }
  function lotFrameFits(street, bx, face) {
    if (!street) return false;
    var hw = street.w / 2, hd = street.d / 2;
    // 检查角和边内点。旧存档可能有不规则地块，定线时也不能跨进隔壁的地契。
    for (var iz = 0; iz <= 4; iz++) for (var ix = 0; ix <= 4; ix++) {
      var p = streetLocal(street, hw * (ix / 2 - 1), hd * (iz / 2 - 1));
      var g = gridCellAt(p[0], p[1]);
      if (cell(g.x, g.y)?.pid !== bx.pid && !(face && frontageShoulder(bx, face, g.x, g.y))) return false;
      if (roadGap([p[0] + S.W / 2, p[1] + S.H / 2], 0.05) < 0.05) return false;
    }
    return true;
  }
  function smallLotFrame(bx, r, road) {
    // 优先在当前地块实际拥有的连续矩形子块里找最大可落位建筑框（避免扭曲边缘或 L 形地块被压成 0.48 碎屋）。
    var owned = function (gx, gy) { return bx.pid == null || cell(gx, gy)?.pid === bx.pid; };
    var rects = [];
    for (var j0 = 0; j0 < bx.ph; j0++) for (var i0 = 0; i0 < bx.pw; i0++) {
      if (!owned(bx.ax + i0, bx.ay + j0)) continue;
      for (var j1 = j0; j1 < bx.ph; j1++) {
        for (var i1 = i0; i1 < bx.pw; i1++) {
          var ok = true;
          for (var jj = j0; jj <= j1 && ok; jj++) for (var ii = i0; ii <= i1 && ok; ii++) {
            if (!owned(bx.ax + ii, bx.ay + jj)) ok = false;
          }
          if (ok) rects.push({ i0: i0, j0: j0, i1: i1, j1: j1, cells: (i1 - i0 + 1) * (j1 - j0 + 1) });
        }
      }
    }
    rects.sort(function (a, b) { return b.cells - a.cells; });
    var bestRect = null, bestScore = 0;
    var ca = Math.cos(r), sa = Math.sin(r);
    for (var rc of rects) {
      if (rc.cells * 1.05 <= bestScore) break;
      var x0 = bx.ax + rc.i0, y0 = bx.ay + rc.j0, x1 = bx.ax + rc.i1 + 1, y1 = bx.ay + rc.j1 + 1;
      var ctr = wp((x0 + x1) / 2, (y0 + y1) / 2);
      var ox = wx(ctr[0]), oz = wz(ctr[1]);
      var uMin = -Infinity, uMax = Infinity, vMin = -Infinity, vMax = Infinity;
      for (var gy = y0; gy <= y1; gy++) {
        var pl = wc(x0, gy), pr = wc(x1, gy);
        var dlx = wx(pl[0]) - ox, dlz = wz(pl[1]) - oz, drx = wx(pr[0]) - ox, drz = wz(pr[1]) - oz;
        uMin = Math.max(uMin, dlx * ca - dlz * sa);
        uMax = Math.min(uMax, drx * ca - drz * sa);
      }
      for (var gx = x0; gx <= x1; gx++) {
        var pb = wc(gx, y0), pf = wc(gx, y1);
        var dbx = wx(pb[0]) - ox, dbz = wz(pb[1]) - oz, dfx = wx(pf[0]) - ox, dfz = wz(pf[1]) - oz;
        vMin = Math.max(vMin, dbx * sa + dbz * ca);
        vMax = Math.min(vMax, dfx * sa + dfz * ca);
      }
      var bw = uMax - uMin - 0.1, bd = vMax - vMin - 0.1;
      if (bw < 0.34 || bd < 0.34) continue;
      var cx0 = ox + ca * ((uMin + uMax) / 2) + sa * ((vMin + vMax) / 2);
      var cz0 = oz - sa * ((uMin + uMax) / 2) + ca * ((vMin + vMax) / 2);
      var cand = { x: cx0, z: cz0, r: r, w: bw, d: bd };
      if (!lotFrameFits(cand, bx)) {
        var lo = 0.45, hi = 1, fit = null;
        for (var st = 0; st < 6; st++) {
          var mid = (lo + hi) * 0.5;
          var t = { x: cx0, z: cz0, r: r, w: bw * mid, d: bd * mid };
          if (lotFrameFits(t, bx)) { fit = t; lo = mid; } else hi = mid;
        }
        cand = fit;
      }
      if (!cand) continue;
      if (road) {
        var toward0 = nearestOn(road.pts, cand.x + S.W / 2, cand.z + S.H / 2);
        if ((toward0.p[0] - (cand.x + S.W / 2)) * Math.sin(cand.r) + (toward0.p[1] - (cand.z + S.H / 2)) * Math.cos(cand.r) < 0) cand.r += Math.PI;
      }
      var area = cand.w * cand.d;
      if (area > bestScore) { bestScore = area; bestRect = cand; }
    }
    if (bestRect && Math.min(bestRect.w, bestRect.d) >= 0.48) return bestRect;
    // 路口留出的碎边也按街向找落点，不能退到压路的地块中心。
    var positions = [0.5, 0.24, 0.76, 0.12, 0.88];
    for (var size of [0.74, 0.60, 0.48, 0.34, 0.22, 0.14]) {
      var best = null, gap = Infinity;
      for (var j = 0; j < bx.ph; j++) for (var i = 0; i < bx.pw; i++) {
        var x = bx.ax + i, y = bx.ay + j;
        if (cell(x, y)?.pid !== bx.pid) continue;
        for (var v of positions) for (var u of positions) {
          var p = wp(x + u, y + v);
          var frame = { x: wx(p[0]), z: wz(p[1]), r: r, w: size, d: size };
          if (!lotFrameFits(frame, bx)) continue;
          if (!road) return frame;
          var toward = nearestOn(road.pts, p[0], p[1]);
          if ((toward.p[0] - p[0]) * Math.sin(r) + (toward.p[1] - p[1]) * Math.cos(r) < 0) frame.r += Math.PI;
          var front = streetLocal(frame, 0, size / 2);
          var near = nearestOn(road.pts, front[0] + S.W / 2, front[1] + S.H / 2);
          if (near.d < gap) { best = frame; gap = near.d; }
        }
      }
      if (best) return best;
    }
    return bestRect;
  }
  function compactStreetLot(bx, face, allowShoulder) {
    var nr = face.road;
    var nx = -nr.t[1], nz = nr.t[0];
    if ((wx(nr.p[0]) - bx.X) * nx + (wz(nr.p[1]) - bx.Z) * nz < 0) { nx = -nx; nz = -nz; }
    var yaw = Math.atan2(nx, nz), tx = Math.cos(yaw), tz = -Math.sin(yaw);
    var w = (face.k % 2 ? bx.ph : bx.pw) * (allowShoulder ? 0.94 : 0.86);
    var d = (face.k % 2 ? bx.pw : bx.ph) * (allowShoulder ? 0.90 : 0.80);
    // 临街转角与斜路独立调节面宽与进深，避免宽地块被等比压成极小碎屋。
    var best = null, bestScore = 0;
    var shoulder = allowShoulder ? face : null;
    var insets = allowShoulder ? [-0.24, -0.10, 0.04, 0.18] : [0, 0.14, 0.28];
    var shifts = [0, -0.16, 0.16];
    var scales = [[1, 1], [1, 0.85], [0.85, 1], [0.85, 0.85], [0.7, 0.88], [0.88, 0.7], [0.65, 0.65], [0.5, 0.55]];
    var maxBonus = allowShoulder ? 1.55 : 1;
    for (var [ws, ds] of scales) {
      var w0 = w * ws, d0 = d * ds;
      if (w0 < 0.36 || d0 < 0.34 || w0 * d0 * maxBonus <= bestScore) continue;
      for (var inset of insets) {
        for (var shift of shifts) {
          var cand = { x: bx.X - nx * inset + tx * shift, z: bx.Z - nz * inset + tz * shift, r: yaw, w: w0, d: d0 };
          var curbBonus = 1;
          if (allowShoulder) {
            var front = streetLocal(cand, 0, d0 / 2);
            var gap = roadGap([front[0] + S.W / 2, front[1] + S.H / 2], 1.5);
            if (gap < 0.045) continue;
            curbBonus = gap <= 0.18 ? 1.55 : 1 / (1 + 2.8 * Math.max(0, gap - 0.18));
          }
          var score = w0 * d0 * (1 - 0.08 * Math.abs(shift)) * curbBonus;
          if (score <= bestScore) continue;
          if (!lotFrameFits(cand, bx, shoulder)) continue;
          bestScore = score;
          best = cand;
        }
      }
    }
    if (best) return best;
    if (allowShoulder) return null;
    return smallLotFrame(bx, yaw, nr.rd);
  }
  function fitStreetLot(bx, face, alignOutline) {
    // 道路格比实际路面宽。房子可利用临街这一侧的干燥路肩，地契边界仍按原格计算。
    for (var depth of [{ fullDepth: true }, {}, { maxD: 0.68 }]) {
      var candidate = stripFrame(bx, face, { ...depth, onCurb: true });
      if (!candidate) continue;
      for (var width of [1, 0.9, 0.8]) {
        var frontage = { ...candidate, w: candidate.w * width };
        if (lotFrameFits(frontage, bx, face)) {
          bx.frontage = frontage;
          break;
        }
      }
      if (bx.frontage) break;
    }
    if (!bx.frontage) bx.frontage = compactStreetLot(bx, face, true);
    var street = stripFrame(bx, face, { fullDepth: true });
    if (!lotFrameFits(street, bx)) street = streetFrame(bx, face, 0.05);
    if (!lotFrameFits(street, bx)) street = compactStreetLot(bx, face, false);
    bx.front = face;
    bx.street = street;
    if (!street || !alignOutline) return;
    var hw = street.w / 2, hd = street.d / 2;
    var corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(function (p) {
      var v = streetLocal(street, p[0], p[1]);
      return [v[0] + S.W / 2, v[1] + S.H / 2];
    });
    var first = (6 - face.k) % 4;
    bx.q = corners.map(function (_, i) { return corners[(first + i) % 4]; });
    bx.X = street.x; bx.Z = street.z;
    bx.ang = Math.atan2(bx.q[1][1] - bx.q[0][1], bx.q[1][0] - bx.q[0][0]);
  }
  // 地块外框上的一点（u、v 是 0~1，往里缩 ins 格），世界坐标
  function bpt(bx, u, v, ins) {
    var q = bx.q, a = q[0], b = q[1], c = q[2], d = q[3];
    var x = a[0] * (1 - u) * (1 - v) + b[0] * u * (1 - v) + c[0] * u * v + d[0] * (1 - u) * v;
    var y = a[1] * (1 - u) * (1 - v) + b[1] * u * (1 - v) + c[1] * u * v + d[1] * (1 - u) * v;
    if (ins) {
      var cx = (a[0] + b[0] + c[0] + d[0]) / 4, cy = (a[1] + b[1] + c[1] + d[1]) / 4, L = Math.hypot(cx - x, cy - y) || 1;
      var k = Math.min(ins / L, 0.4);
      x += (cx - x) * k; y += (cy - y) * k;
    }
    return [x - S.W / 2, y - S.H / 2];
  }
  // 沿地块外框画一圈：色带 + 篱笆桩
  function fenceRing(B, bx, col, postH, top) {
    var sides = [[0, 0, 1, 0, bx.pw], [1, 0, 1, 1, bx.ph], [1, 1, 0, 1, bx.pw], [0, 1, 0, 0, bx.ph]];
    sides.forEach(function (sd) {
      var a = bpt(bx, sd[0], sd[1], 0.06), b = bpt(bx, sd[2], sd[3], 0.06);
      var dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * 0.035, nz = dx / L * 0.035;
      quad(B, [a[0] - nx, top + 0.03, a[1] - nz], [a[0] + nx, top + 0.03, a[1] + nz], [b[0] + nx, top + 0.03, b[1] + nz], [b[0] - nx, top + 0.03, b[1] - nz], col);
      var n = Math.max(2, Math.round(sd[4] * 4));
      for (var q = 0; q < n; q++) {
        var u = q / n;
        box(B, null, a[0] + dx * u, top, a[1] + dz * u, 0.035, postH, 0.035, P.wall);
      }
    });
  }

  function buildPlots(x0, y0, x1, y1) {
    var B = new Batch();
    var now = Date.now() - (S.skew || 0);
    var ov = S.override;
    for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) {
      var c = cell(x, y);
      if (!c) continue;
      // 盖房预览：这块地先按选好的建筑、用途、外观画出来
      if (ov && c.pid != null && c.pid === ov.pid) c = Object.assign({}, c, ov.as);
      var t = c.terrain;
      if (t !== 'lot' && t !== 'field' && t !== 'hill') continue;
      var cxz = cc(x, y), X = cxz[0], Z = cxz[1], gy = groundY(x, y);
      // 每一格先铺自己的地面（同块之间无缝）
      if (!c.owner) { emptyPlot(B, x, y, X, gy, Z, t, c); continue; }
      var built = c.kind === 'shop';
      plate(B, c, x, y, gy, built ? (c.shop === 'pond' ? P.grassDeep : c.shop === 'pigpen' || c.shop === 'coop' ? 0xcbbf98 : builtFill) : P.soil);
      if (!built && c.crop) crop(B, c, X, gy, Z, now, c.anchor !== false);
      if (c.anchor === false) continue;
      // 下面的只在锚格画一次：篱笆、旗子、房子、标记、名牌
      var bx = pbox(c), col = parseInt(String(c.ownerFg || '#888888').replace('#', ''), 16) || 0x888888;
      var mine = c.owner === S.me, hw = bx.pw / 2 - 0.045, hd = bx.ph / 2 - 0.045;
      // 地界：沿地块外框一圈主人颜色的色带 + 篱笆桩（块内部不画）
      var ph2 = mine ? 0.15 : 0.11;
      // 盖了房子的临街地块，门面那边敞开
      var fe0 = built ? frontEdge(bx) : null;
      // 盖了房子的地：不画地界线、不立篱笆（地界是斜的，房子是按街道定线摆正的，画出来反而显乱）
      if (!built) fenceRing(B, bx, col, ph2, bx.top);
      // 主人旗：田和空地上插；房子上只有自己的插一面小旗（背街的角）
      var BACK = [[0, 1], [0, 0], [1, 0], [1, 1]], bc = fe0 ? BACK[fe0.k] : [0, 0];
      if (!built || mine) {
        var fh2 = built ? 0.5 : (mine ? 0.7 : 0.48), fp = bpt(bx, bc[0], bc[1], 0.09), fx = fp[0], fz = fp[1];
        cyl(B, null, fx, bx.top, fz, 0.016, fh2, P.wood, 5);
        box(B, null, fx + 0.1, bx.top + fh2 - 0.14, fz, mine ? 0.2 : 0.15, mine ? 0.13 : 0.1, 0.014, col);
      }
      if (built) {
        // 房子按地块大小拉伸：一格是小屋，两格是长屋/两间门脸，四格是大院
        building(B, c, bx, fe0);
        if (c.pending && mine) S.markers.push({ x: bx.X, y: bx.top + 1.15, z: bx.Z, kind: 'coin' });
        if (c.ranch && c.ranch.readyAt && c.ranch.readyAt <= now && mine) S.markers.push({ x: bx.X, y: bx.top + 0.8, z: bx.Z });
        if (mine && c.shop === 'workshop' && (c.work || []).some(function (j) { return j.readyAt <= now; })) S.markers.push({ x: bx.X, y: bx.top + 0.8, z: bx.Z });
      }
      if (c.forSale) {
        var fs2 = bpt(bx, 1, 0, 0.2), ff = { x: fs2[0], y: bx.top, z: fs2[1], r: -bx.ang };
        cyl(B, ff, 0, 0, 0, 0.018, 0.42, P.wood, 4);
        box(B, ff, 0, 0.3, 0, 0.26, 0.16, 0.02, 0xfff7e6);
        box(B, ff, 0, 0.3, 0.012, 0.2, 0.1, 0.005, 0xc2563a);
      }
      if (c.home || c.title) homeLabel(c, bx.X, bx.top, bx.Z);
      if (mine) minePin(c, c.ax != null ? c.ax : x, c.ay != null ? c.ay : y, bx.X, bx.top, bx.Z);
    }
    return B.p.length ? models.attach(B.mesh(S.mat), B) : null;
  }

  // 镇上（古街两边三格内）的空地是铺过的浅黄土；村里路边的空地颜色压一压，和田连成片，不花
  function inCore(x, y) {
    var roads = S.data.cfg.roads || [];
    var old = roads.filter(function (r) { return r.kind === 'old'; });
    if (!old.length) return !roads.length;
    var px = x + 0.5, py = y + 0.5, best = 1e9;
    old.forEach(function (r) {
      for (var i = 1; i < r.pts.length; i++) {
        var a = r.pts[i - 1], b = r.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
        var u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L));
        best = Math.min(best, Math.hypot(px - a[0] - dx * u, py - a[1] - dy * u));
      }
    });
    return best < 3.2;
  }

  // 古街上没人买的临街地：一排上了门板的老铺子（待售），街面不至于空着；买下后拆了盖自己的
  // 镇外的路边（村街、巷子、公路）：沿路成排布置规整的农家院与铺面，像真正街道一样连贯
  function vacantHouse(B, c) {
    var bx = pbox(c), fe = frontEdge(bx);
    if (!fe) return false;
    var nr = fe.road;
    if (!nr) return false;
    if (nr.rd.kind !== 'old') {
      if (!inCore(bx.ax, bx.ay)) {
        return farmHouse(B, bx, fe, nr.rd.kind === 'vmain' ? 0.78 : nr.rd.kind === 'main' ? 0.72 : 0.60) && (S.vacant[bx.ax + ',' + bx.ay] = 'farm');
      }
      // 镇区主干道/巷子（330 省道、泰安街、平浪巷等）也沿街排布商坊与小院，消除大段空白
      if (nr.rd.kind === 'lane' || nr.rd.kind === 'track') {
        return farmHouse(B, bx, fe, 0.58) && (S.vacant[bx.ax + ',' + bx.ay] = 'farm');
      }
      if (hash(bx.ax * 2.3, bx.ay * 3.1) > 0.74) return false;
    }
    var isOld = nr.rd.kind === 'old';
    var sf = frameFor(bx, fe, 0.04, isOld ? { fullDepth: true } : { fullDepth: true, maxD: 1.72 });
    if (!sf || sf.w < (isOld ? 0.52 : 0.62) || sf.d < (isOld ? 0.48 : 0.56) || sf.w * sf.d < (isOld ? 0.30 : 0.40)) return false;
    S.vacant[bx.ax + ',' + bx.ay] = 'shop';
    var frame = { x: sf.x, y: bx.top + 0.02, z: sf.z, r: sf.r, sx: isOld ? sf.w : Math.min(sf.w, 2.35), sz: sf.d };
    if (placeOnGround(B, 'streetfront', fitBuildingModel('streetfront', frame, bx, true), 0.019, true)) return true;
    var nw = Math.max(1, Math.round(sf.w)), ux = sf.w / nw, dep = Math.min(sf.d, UNIT_D);
    var ca = Math.cos(sf.r), sa = Math.sin(sf.r), z0 = sf.d / 2 - dep / 2;   // 贴街放，后面留空地
    for (var i = 0; i < nw; i++) {
      var lx = -sf.w / 2 + ux * (i + 0.5);
      var f = { x: sf.x + ca * lx + sa * z0, y: bx.top + 0.02, z: sf.z - sa * lx + ca * z0, r: sf.r, sx: ux, sz: dep };
      var k = hash(bx.ax * 3 + i, bx.ay * 7), wall = tint(0xe8dfca, 0.9 + k * 0.08), roofC = tint(P.tile, 0.95 + k * 0.12);
      var h = 0.3 + (k > 0.6 ? 0.08 : 0);
      box(B, f, 0, 0, 0.02, 0.92, 0.02, 0.92, 0xd2c6a8);
      box(B, f, 0, 0, -0.06, 0.86, h, 0.6, wall);
      box(B, f, 0, -0.01, -0.06, 0.9, 0.04, 0.66, P.stone);
      // 门板：一块块竖木板，中间贴一张红纸「售」
      for (var b2 = 0; b2 < 6; b2++) box(B, f, -0.3 + b2 * 0.12, 0.02, 0.245, 0.11, h * 0.78, 0.015, b2 % 2 ? 0x6e5038 : 0x7a5a40);
      box(B, f, 0, h * 0.84, 0.248, 0.78, 0.04, 0.012, 0x4a3828);
      box(B, f, 0.12, h * 0.42, 0.256, 0.09, 0.09, 0.006, P.red);
      box(B, f, 0.12, h * 0.42, 0.26, 0.05, 0.05, 0.004, 0xf3e6c8);
      roof(B, f, 0, h, -0.06, 0.98, 0.78, 0.17, roofC, 0.05);
      if (i === 0) horseWall(B, f, -0.45, -0.06, 0.6, h, 2);
      if (i === nw - 1) horseWall(B, f, 0.45, -0.06, 0.6, h, 2);
    }
    return true;
  }
  function farmHouse(B, bx, fe, dens) {
    if (hash(bx.ax * 1.7, bx.ay * 2.9) > dens) return false;
    var sf = frameFor(bx, fe, 0.05, { fullDepth: true, maxD: 1.72 });
    if (!sf || sf.w < 0.62 || sf.d < 0.58 || sf.w * sf.d < 0.42) return false;
    var dep = Math.min(sf.d, 1.72), z0 = sf.d / 2 - dep / 2, ca = Math.cos(sf.r), sa = Math.sin(sf.r);
    var f = { x: sf.x + sa * z0, y: bx.top + 0.02, z: sf.z + ca * z0, r: sf.r, sx: Math.min(sf.w, 2.35), sz: dep };
    if (placeOnGround(B, 'farmstead', fitBuildingModel('farmstead', f, bx, true), 0.019, true)) return true;
    var k = hash(bx.ax, bx.ay * 3), wall = k > 0.5 ? P.wallWarm : 0xe2d3b4;
    // 夯土墙小院：正房三间、院门朝路、院里一垛柴一棵树
    box(B, f, 0, 0, 0, 0.9, 0.015, 0.9, 0xcbb994);
    hall(B, f, 0, -0.2, 0.78, 0.36, 0.26, { rise: 0.15, wall: wall, roof: tint(P.tile, 0.95 + k * 0.1) });
    box(B, f, -0.44, 0, 0.1, 0.04, 0.14, 0.6, 0xbfa57a); box(B, f, 0.44, 0, 0.1, 0.04, 0.14, 0.6, 0xbfa57a);
    box(B, f, -0.27, 0, 0.42, 0.34, 0.14, 0.04, 0xbfa57a); box(B, f, 0.27, 0, 0.42, 0.34, 0.14, 0.04, 0xbfa57a);
    box(B, f, 0, 0, 0.42, 0.16, 0.2, 0.05, 0x7a5a3e);
    roof(B, f, 0, 0.2, 0.42, 0.26, 0.1, 0.05, P.tileDark, 0.02);
    box(B, f, 0.28, 0, 0.12, 0.16, 0.1, 0.12, 0xa98a5c);
    var tp = sub(f, -0.24 * f.sx, 0.15 * f.sz);
    tree(B, tp.x, f.y, tp.z, 0.5, 'round');
    return true;
  }
  function emptyPlot(B, x, y, X, gy, Z, t, c) {
    c = c || {};
    var first = c.anchor !== false;
    if (t === 'lot') {
      // 临街空地：浅黄土；地块四角立石墩，一块地竖一块「待售」木牌（大块的牌子大一点）
      var nearOldStreet = inCore(c.ax != null ? c.ax : x, c.ay != null ? c.ay : y);
      plate(B, c, x, y, gy, parcelStyle?.roadsideFill(nearOldStreet) ?? (nearOldStreet ? 0xf0e4c4 : 0xdfd2a6));
      var vac = first && vacantHouse(B, c);
      if (first && !vac && nearOldStreet) {
        var bx = pbox(c);
        var far = null, fd = -1;
        [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(function (p) {
          var q = bpt(bx, p[0], p[1], 0.12), n = nearestRoad(q[0] + S.W / 2, q[1] + S.H / 2), d = n ? n.d - n.rd.w / 2 : 9;
          if (d > 0.08) box(B, null, q[0], bx.top, q[1], 0.07, 0.07, 0.07, P.stoneDark, -bx.ang);
          if (d > fd) { fd = d; far = p; }
        });
        var big = (c.n || 1) > 1 ? 1.4 : 1, sp = bpt(bx, far[0], far[1], 0.26), sf = { x: sp[0], y: bx.top, z: sp[1], r: -bx.ang };
        cyl(B, sf, 0, 0, 0, 0.015, 0.28 * big, P.wood, 4);
        box(B, sf, 0, 0.2 * big, 0, 0.17 * big, 0.11 * big, 0.02, 0xfff7e6);
        box(B, sf, 0, 0.2 * big, 0.011, 0.11 * big, 0.03 * big, 0.005, P.red);
      }
    } else if (t === 'field') {
      // 田块像卫星图里那样有深有浅：青苗、麦黄、深绿、菜畦，相邻几块成片
      // 一块田一个颜色（按地块算），相邻的块颜色不同
      var tx = c.ax != null ? c.ax : x, ty = c.ay != null ? c.ay : y;
      var tone = parcelStyle?.fieldTone(tx, ty) || FIELD_TONES[Math.floor(hash(tx * 1.7, ty * 2.3) * FIELD_TONES.length)];
      // 整块平整的田面，不画垄；只在上面零星点几簇苗，看着像庄稼地又不晃眼
      plate(B, c, x, y, gy, tone[0]);
      for (var r = 0; r < 3; r++) {
        if (hash(x * 3 + r, y * 5) < .55) continue;
        ball(B, null, X + (hash(x + r, y * 2) - .5) * 0.6, gy + 0.03, Z + (hash(x * 2, y + r) - .5) * 0.6, 0.05, tone[1], 0.6);
      }
    } else {
      if (hash(x, y) > .5) ball(B, null, X + (hash(x, y + 2) - .5) * .5, gy + 0.04, Z + (hash(x + 2, y) - .5) * .5, 0.1, P.hill3, 0.6);
      if (hash(y, x) > .6) box(B, null, X - 0.2, gy, Z + 0.2, 0.14, 0.08, 0.1, P.rock);
    }
  }

  function crop(B, c, X, gy, Z, now, mark) {
    var cc = CROPC[c.crop] || CROPC.radish;
    var left = Math.max(0, (c.readyAt || 0) - now);
    var pc = left <= 0 ? 1 : Math.max(0.05, 1 - left / (c.grow || 1));
    var st = pc >= 1 ? 3 : (pc > .6 ? 2 : (pc > .25 ? 1 : 0));
    var s = 0.4 + st * 0.22;
    var bx = c.terrain === 'lot' ? pbox(c) : null;
    if (bx && bx.street) gy = bx.top + 0.025;
    for (var i = 0; i < 3; i++) for (var k = 0; k < 3; k++) {
      var px = X - 0.27 + i * 0.27, pz = Z - 0.27 + k * 0.27;
      if (bx && bx.street) {
        var point = bpt(bx, (c.x - bx.ax + 0.23 + i * 0.27) / bx.pw, (c.y - bx.ay + 0.23 + k * 0.27) / bx.ph);
        px = point[0]; pz = point[1];
      }
      if (c.crop === 'tomato') {
        cyl(B, null, px, gy, pz, 0.012, 0.32 * s + 0.05, P.woodLight, 4);
        ball(B, null, px, gy + 0.14 * s, pz, 0.08 * s, cc[0], 1.4);
        if (st >= 2) ball(B, null, px + 0.05, gy + 0.12 * s, pz + 0.04, 0.035, st === 3 ? cc[1] : 0x9fbf5a);
      } else if (c.crop === 'melon') {
        ball(B, null, px, gy + 0.03, pz, 0.07 * s, cc[0], 0.5);
        if (st >= 2 && (i + k) % 2 === 0) ball(B, null, px + 0.03, gy + 0.06 * s, pz, 0.07 * s + 0.02, st === 3 ? 0x3f6b3a : 0x6f9a4f, 0.85);
      } else if (c.crop === 'berry') {
        ball(B, null, px, gy + 0.04, pz, 0.075 * s, cc[0], 0.6);
        if (st >= 2) ball(B, null, px + 0.04, gy + 0.07 * s, pz + 0.03, 0.025, st === 3 ? cc[1] : 0xf0e6c8);
      } else if (c.crop === 'chrys') {
        cyl(B, null, px, gy, pz, 0.012, 0.22 * s + 0.04, cc[0], 4);
        ball(B, null, px, gy + 0.06, pz, 0.05 * s, cc[0], 0.6);
        if (st >= 1) ball(B, null, px, gy + 0.22 * s + 0.05, pz, 0.045 * s + 0.01, st >= 2 ? cc[1] : 0xc9d08a, 0.7);
      } else if (c.crop === 'corn') {
        // 玉米：一根高秆，两片斜叶，熟了秆上挂黄棒子
        cyl(B, null, px, gy, pz, 0.014, 0.5 * s + 0.05, cc[0], 4);
        cone(B, null, px - 0.04, gy + 0.12 * s, pz, 0.03, 0.2 * s, cc[0], 4);
        cone(B, null, px + 0.04, gy + 0.22 * s, pz + 0.02, 0.03, 0.18 * s, 0x86ad55, 4);
        if (st >= 2) ball(B, null, px + 0.03, gy + 0.3 * s, pz + 0.02, 0.03, st === 3 ? cc[1] : 0xb9c97a, 1.9);
        if (st === 3) cone(B, null, px, gy + 0.5 * s + 0.05, pz, 0.02, 0.06, 0xd9b45a, 4);
      } else if (c.crop === 'tobacco') {
        // 烟叶：宽大的叶子一层层，熟了叶子发黄
        var tc = st === 3 ? cc[1] : cc[0];
        cyl(B, null, px, gy, pz, 0.012, 0.36 * s + 0.04, 0x7a8a3a, 4);
        ball(B, null, px, gy + 0.05, pz, 0.09 * s, tc, 0.35);
        ball(B, null, px, gy + 0.16 * s, pz, 0.075 * s, st >= 2 ? tc : 0x9ab55a, 0.35);
        if (st >= 1) ball(B, null, px, gy + 0.28 * s, pz, 0.05 * s, 0x9ab55a, 0.4);
        if (st === 3) ball(B, null, px, gy + 0.36 * s + 0.05, pz, 0.018, 0xe9c6d2);
      } else if (c.crop === 'poppy') {
        cyl(B, null, px, gy, pz, 0.01, 0.3 * s + 0.04, cc[0], 4);
        ball(B, null, px - 0.03, gy + 0.08, pz, 0.04 * s, cc[0], 0.5);
        if (st >= 1) ball(B, null, px, gy + 0.3 * s + 0.05, pz, 0.05 * s + 0.01, st >= 2 ? cc[1] : 0xb7c79a, 0.7);
      } else {
        cone(B, null, px, gy, pz, 0.05 * s, 0.18 * s, cc[0], 5);
        if (st === 3) ball(B, null, px, gy + 0.02, pz, 0.035, cc[1]);
      }
    }
    if (st === 3 && mark !== false) {
      bx = bx || pbox(c);
      S.markers.push({ x: bx.X, y: bx.top + 0.55, z: bx.Z });
    }
  }

  var ROW_SHOPS = { grocery: 1, diner: 1, cafe: 1, flower: 1, farmshop: 1, home: 1 };
  // 没有临街面时，房屋沿地图网格摆放。地块外框仍可以随地势变形。
  function fieldFrame(bx) {
    var q = bx.q;
    var left = Math.max(q[0][0], q[3][0]), right = Math.min(q[1][0], q[2][0]);
    var back = Math.max(q[0][1], q[1][1]), front = Math.min(q[2][1], q[3][1]);
    var frame = { x: wx((left + right) / 2), z: wz((back + front) / 2), r: 0,
      w: Math.max(0.22, right - left - 0.12), d: Math.max(0.22, front - back - 0.12) };
    if (bx.pid != null && !lotFrameFits(frame, bx)) return smallLotFrame(bx, frame.r) || frame;
    return frame;
  }
  // 临街：找地块挨着哪条路（按路的等级、挨着的格数），门面那条边就是地块外框上贴路的那条边
  var KRANK = { old: 5, main: 4, vmain: 3, lane: 2, track: 1 };
  function frontEdge(bx, avoidOld) {
    if (bx.front && !avoidOld) return bx.front;
    var best = null;
    for (var k = 0; k < 4; k++) {
      var n = k % 2 ? bx.ph : bx.pw, cnt = 0, dir = PLOT_NEIGHBORS[k];
      for (var i = 0; i < n; i++) {
        var cx = k === 0 || k === 2 ? bx.ax + i : (k === 1 ? bx.ax + bx.pw : bx.ax - 1);
        var cy = k === 1 || k === 3 ? bx.ay + i : (k === 2 ? bx.ay + bx.ph : bx.ay - 1);
        if (bx.pid != null && cell(cx - dir[0], cy - dir[1])?.pid !== bx.pid) continue;
        if (isRoad(cx, cy) || terr(cx, cy) === 'bridge') cnt++;
      }
      if (!cnt) continue;
      var a = bx.q[k], b = bx.q[(k + 1) % 4], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      var nr = nearestRoad(m[0], m[1]), rank = nr ? (KRANK[nr.rd.kind] || 1) : 1, gap = nr ? Math.max(0, nr.d - nr.rd.w / 2) : 1;
      if (avoidOld && nr && nr.rd.kind === 'old') rank = 0.5;
      var sc = rank * 100 + cnt / n * 40 - gap * 30;
      if (!best || sc > best.sc) best = { k: k, sc: sc, road: nr };
    }
    return best;
  }
  // 朝向跟路走：正面垂直于最近那段路的走向（不是地块边，地块边可能歪）；
  // 再在地块（变形后的四边形）里找这个朝向下能放下的最大矩形，越贴街越好
  /* ---------------- 临街带：街道定线 ----------------
   * 每条路两侧有一条统一的门脸线（路边 + 路沿间隙）。临街地块按两个前角在路上的「里程」切这条带：
   * 相邻两家共用前角 → 里程相同 → 门脸首尾相接、在一条线上；进深统一，后墙也齐。弯路跟着弯。
   */
  var FRONTAGE_SETBACK = { old: 0.085, main: 0.13, vmain: 0.11, lane: 0.085, track: 0.085 };
  function roadLen(rd) {
    if (rd._cum) return rd._cum;
    var c = [0];
    for (var i = 1; i < rd.pts.length; i++) c.push(c[i - 1] + Math.hypot(rd.pts[i][0] - rd.pts[i - 1][0], rd.pts[i][1] - rd.pts[i - 1][1]));
    return (rd._cum = c);
  }
  // 点在路上的里程、在哪一侧（+1 左 -1 右）、离中线多远
  function projS(rd, p) {
    var cum = roadLen(rd), best = null;
    for (var i = 1; i < rd.pts.length; i++) {
      var a = rd.pts[i - 1], b = rd.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
      var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
      var fx = a[0] + dx * t, fy = a[1] + dy * t, d = Math.hypot(p[0] - fx, p[1] - fy);
      if (!best || d < best.d) best = { d: d, s: cum[i - 1] + Math.sqrt(L2) * t, side: (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) >= 0 ? 1 : -1, end: (i === 1 && t === 0) || (i === rd.pts.length - 1 && t === 1) };
    }
    return best;
  }
  // 里程 s 处的点和走向
  function atS(rd, s) {
    var cum = roadLen(rd), n = rd.pts.length;
    for (var i = 1; i < n; i++) if (cum[i] >= s || i === n - 1) {
      var a = rd.pts[i - 1], b = rd.pts[i], L = cum[i] - cum[i - 1] || 1e-9, t = Math.max(0, Math.min(1, (s - cum[i - 1]) / L));
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], t: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
    }
    return { p: rd.pts[0], t: [1, 0] };
  }
  var UNIT_D = 0.82;      // 一进门面的标准进深
  // 建筑必须同时落在地块前后两条截线范围内。
  function frameSpan(poly, z) {
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length], dz = b[1] - a[1];
      if (Math.abs(dz) < 1e-9) {
        if (Math.abs(z - a[1]) < 1e-6) { lo = Math.min(lo, a[0], b[0]); hi = Math.max(hi, a[0], b[0]); }
      } else {
        var u = (z - a[1]) / dz;
        if (u >= 0 && u <= 1) { var x = a[0] + (b[0] - a[0]) * u; lo = Math.min(lo, x); hi = Math.max(hi, x); }
      }
    }
    return [lo, hi];
  }
  function stripFrame(bx, fe, opt) {
    opt = opt || {};
    var q = bx.q, a = q[fe.k], b = q[(fe.k + 1) % 4], nr = fe.road;
    if (!nr || nr.d > 2.6) return null;
    var rd = nr.rd, pa = projS(rd, a), pb = projS(rd, b);
    if (!pa || !pb || pa.side !== pb.side || pa.end || pb.end || Math.abs(pa.s - pb.s) < 0.35) return null;
    if (pa.s > pb.s) { var tmp = pa; pa = pb; pb = tmp; }
    var off = rd.w / 2 + (FRONTAGE_SETBACK[rd.kind] || 0.055), side = pa.side;
    var A = atS(rd, pa.s), Bp = atS(rd, pb.s);
    var nA = [-A.t[1] * side, A.t[0] * side], nB = [-Bp.t[1] * side, Bp.t[0] * side];
    var PA = [A.p[0] + nA[0] * off, A.p[1] + nA[1] * off], PB = [Bp.p[0] + nB[0] * off, Bp.p[1] + nB[1] * off];
    var X = [PB[0] - PA[0], PB[1] - PA[1]], len = Math.hypot(X[0], X[1]);
    if (len < 0.35) return null;
    X = [X[0] / len, X[1] / len];
    var F = [-X[1], X[0]], O = [(PA[0] + PB[0]) / 2, (PA[1] + PB[1]) / 2];
    if (((A.p[0] + Bp.p[0]) / 2 - O[0]) * F[0] + ((A.p[1] + Bp.p[1]) / 2 - O[1]) * F[1] < 0) F = [-F[0], -F[1]];
    var r = Math.atan2(F[0], F[1]);
    // X 要和模型的 +x（cos r, -sin r）同向，不然左右反了
    if (X[0] * Math.cos(r) - X[1] * Math.sin(r) < 0) X = [-X[0], -X[1]];
    // 地块在本地坐标里：门脸线 z=0，往里是负
    var L = q.map(function (p) { var dx = p[0] - O[0], dy = p[1] - O[1]; return [dx * X[0] + dy * X[1], dx * F[0] + dy * F[1]]; });
    var front = opt.onCurb ? 0 : Math.min(0, Math.max(L[fe.k][1], L[(fe.k + 1) % 4][1]) - 0.025);
    var avail = front - Math.max(L[(fe.k + 2) % 4][1], L[(fe.k + 3) % 4][1]) - 0.05;
    // 进深取标准值：一进 0.82；地够深就两进（前店后院）。同一排的后墙也就齐了
    var depth = opt.fullDepth ? avail : avail >= UNIT_D * 2 + 0.1 ? UNIT_D * 2 + 0.1 : avail >= UNIT_D ? UNIT_D : avail;
    if (opt.maxD) depth = Math.min(depth, opt.maxD);
    if (depth < 0.42) return null;
    var back = front - depth, s0 = frameSpan(L, back), s1 = opt.onCurb ? [-len / 2, len / 2] : frameSpan(L, front), gap = 0.055;
    var lo = Math.max(-len / 2, s0[0], s1[0]) + gap, hi = Math.min(len / 2, s0[1], s1[1]) - gap;
    var w = hi - lo, mid = (lo + hi) / 2;
    if (w < 0.35) return null;
    var G = function (u, v) { return [O[0] + X[0] * u + F[0] * v, O[1] + X[1] * u + F[1] * v]; };
    // 路口：别的路从侧面穿过来就退回老办法
    var hit = false;
    [[lo, back], [hi, back], [lo, front], [hi, front], [mid, back], [mid, front], [mid, (front + back) / 2]].forEach(function (uv) {
      if (roadGap(G(uv[0], uv[1]), 0.045) < 0.045) hit = true;
    });
    if (hit) return null;
    var c0 = G(mid, (front + back) / 2);
    return { x: wx(c0[0]), z: wz(c0[1]), r: r, w: w, d: depth };
  }
  // 先按临街带定线，不行（路口、路头、地太浅）再用按地块找矩形的老办法
  function frameFor(bx, fe, setback, opt) {
    var st = bx.front?.k === fe.k && (bx.frontage || bx.street);
    if (!st) {
      var fallback = stripFrame(bx, fe, opt) || streetFrame(bx, fe, setback);
      return bx.pid == null || lotFrameFits(fallback, bx) ? fallback : null;
    }
    var margin = Math.max(0, Math.min(Math.max(0.05, setback || 0), (st.w - 0.22) / 2, (st.d - 0.22) / 2));
    var frontInset = Math.min(0.022, margin);
    var sideInset = st === bx.frontage ? Math.min(0.026, margin) : margin;
    var width = st.w - sideInset * 2, avail = st.d - margin - frontInset;
    var depth = avail >= 2 * UNIT_D + 0.1 ? 2 * UNIT_D + 0.1 : Math.min(UNIT_D, avail);
    if (opt && opt.fullDepth) depth = avail;
    if (opt && opt.maxD) depth = Math.min(depth, opt.maxD);
    var front = st.d / 2 - frontInset;
    var m = streetLocal(st, 0, front - depth / 2);
    return { x: m[0], z: m[1], r: st.r, w: width, d: depth };
  }
  function streetFrame(bx, fe, setback) {
    var q = bx.q, a = q[fe.k], b = q[(fe.k + 1) % 4];
    var cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    var tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    var O = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], nx = -ty, ny = tx;
    if ((cx - O[0]) * nx + (cy - O[1]) * ny > 0) { nx = -nx; ny = -ny; }   // 地块边的外法线（朝路）
    var nr = fe.road;
    if (nr && nr.t && nr.d < 3.2) {
      var rx = -nr.t[1], ry = nr.t[0];
      if (rx * nx + ry * ny < 0) { rx = -rx; ry = -ry; }
      if (rx * nx + ry * ny > 0.55) { nx = rx; ny = ry; }   // 斜巷也顺着路摆，路口横穿的方向除外
    }
    var r = Math.atan2(nx, ny), X = [Math.cos(r), -Math.sin(r)], F = [nx, ny];
    var L = q.map(function (p) { var dx = p[0] - O[0], dy = p[1] - O[1]; return [dx * X[0] + dy * X[1], dx * F[0] + dy * F[1]]; });
    var zmin = 1e9, zmax = -1e9;
    L.forEach(function (p) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); });
    var best = null, mg = 0.055, H = zmax - zmin;
    for (var i1 = 0; i1 <= 12; i1++) {
      var z1 = zmax - Math.max(setback, mg) - H * 0.4 * i1 / 12;
      var s1 = frameSpan(L, z1);
      for (var i0 = 0; i0 <= 12; i0++) {
        var z0 = zmin + mg + (z1 - 0.3 - zmin - mg) * i0 / 12;
        if (z0 > z1 - 0.3) break;
        var s0 = frameSpan(L, z0), lo = Math.max(s0[0], s1[0]) + mg, hi = Math.min(s0[1], s1[1]) - mg, w = hi - lo;
        if (w < 0.3) continue;
        var sc = w * (z1 - z0) * (1 + 0.35 * (z1 - zmin) / (H || 1));
        if (!best || sc > best.sc) best = { sc: sc, lo: lo, hi: hi, z0: z0, z1: z1 };
      }
    }
    if (!best) return null;
    // 最后把关：矩形四周取点，离任何一条路的路面都要留出空隙；压到路就把正面往后退
    var G = function (u, v) { return [O[0] + X[0] * u + F[0] * v, O[1] + X[1] * u + F[1] * v]; };
    var onRoad = function (u, v) { return roadGap(G(u, v)) < 0.045; };
    var rectHit = function (b) {
      for (var t = 0; t <= 4; t++) {
        var u = b.lo + (b.hi - b.lo) * t / 4;
        if (onRoad(u, b.z1) || onRoad(u, b.z0)) return true;
      }
      var m = (b.z0 + b.z1) / 2;
      return onRoad(b.lo, m) || onRoad(b.hi, m) || onRoad((b.lo + b.hi) / 2, m);
    };
    for (var guard = 0; guard < 40 && rectHit(best); guard++) {
      if (best.z1 - best.z0 > 0.36) best.z1 -= 0.03;
      else if (best.hi - best.lo > 0.36) { best.lo += 0.015; best.hi -= 0.015; }
      else return null;
    }
    if (rectHit(best)) return null;
    var c0 = G((best.lo + best.hi) / 2, (best.z0 + best.z1) / 2);
    return { x: wx(c0[0]), z: wz(c0[1]), r: r, w: best.hi - best.lo, d: best.z1 - best.z0 };
  }
  function building(B, c, bx, fe) {
    var sf = fe && frameFor(bx, fe, 0.05, { fullDepth: true }), layout = sf || fieldFrame(bx);
    var f = { x: layout.x, y: bx.top + 0.02, z: layout.z, r: layout.r, sx: layout.w, sz: layout.d };
    var nw = Math.max(1, Math.round(layout.w)), nd = Math.max(1, Math.round(layout.d));
    if (sf) c = Object.assign({}, c, { _street: true });
    var id = models.shop(c);
    f = fitBuildingModel(id, f, bx, Boolean(sf));
    var placed = placeOnGround(B, id, f, sf ? 0.019 : 0.026, Boolean(sf));
    S.bframes[bx.ax + ',' + bx.ay] = { x: f.x, y: f.y, z: f.z, r: f.r, w: f.sx, d: f.sz };
    if (placed) {
      if (c.shop === 'workshop' || c.shop === 'diner') S.chimneys.push(f.x, f.y + 0.55 * Math.min(f.sx, f.sz), f.z);
      if (!['coop', 'pigpen', 'pond'].includes(c.shop)) S.winLights.push([f.x, f.y + 0.18, f.z]);
      return;
    }
    // 现代外观：整块地一栋楼（不切成一间间老铺面）
    if (MODERN_LOOK[c.look] && !{ coop: 1, pigpen: 1, pond: 1 }[c.shop]) return modernBuilding(B, c, f, nw, nd, MODERN_LOOK[c.look]);
    // 两格以上的铺子、民房：沿街一排门面（每格一间，真实大小），进深够就在后面加院子和住房
    if (ROW_SHOPS[c.shop] && (nw >= 2 || nd >= 2) && c.bld !== 'tower') return rowBuilding(B, c, f, nw, nd);
    unitBuilding(B, c, f);
  }
  /* ---------------- 现代建筑 ----------------
   * modern 现代楼房：平顶、整面玻璃门脸、招牌、雨棚，楼上带形窗，屋顶水箱空调
   * xinzhong 新中式：白墙、深灰金属坡顶、大玻璃、木格栅、平顶山墙
   * 都按实际宽深（世界单位）建模，正面朝 +Z，前面留一条门前空地
   */
  var MOD_WALLS = [0xf3f1ec, 0xe9e4da, 0xdcd6cc, 0xd3c6b0, 0xc4ccd0];
  function modernBuilding(B, c, f, nw, nd, kind) {
    var W = f.sx || 1, D = f.sz || 1, g = { x: f.x, y: f.y, z: f.z, r: f.r };
    var hk = hash(Math.round(f.x * 7), Math.round(f.z * 7)), sc = lookOf(c);
    var shop = !{ home: 1, yard: 1, workshop: 1, depot: 1 }[c.shop], res = c.shop === 'home' || c.shop === 'yard';
    var floors = c.shop === 'inn' ? 3 : (c.bld === 'tower' || W >= 1.7) && shop ? 3 : (c.shop === 'workshop' || c.shop === 'depot') ? 1 : 2;
    var bw = W - 0.08, bd = Math.min(D - 0.16, res ? 0.56 : 0.66), zc = D / 2 - bd / 2 - (res ? 0.24 : 0.12);
    var fh = kind === 'xinzhong' ? 0.3 : 0.26, H = floors * fh;
    var glass = 0x8fb3c1, frame = 0x3a3f44;
    // 地面：门前铺浅色地砖
    box(B, g, 0, 0, 0, W - 0.02, 0.02, D - 0.02, kind === 'xinzhong' ? 0xd8d2c4 : 0xd9d6cf);
    var lit = function (lx, ly, lz) { (S.winLights || (S.winLights = [])).push([g.x + Math.cos(g.r) * lx + Math.sin(g.r) * lz, g.y + ly, g.z - Math.sin(g.r) * lx + Math.cos(g.r) * lz]); };
    if (c.shop === 'workshop' || c.shop === 'depot') {
      // 现代厂房：浅灰彩钢墙、蓝灰压型钢板屋顶、卷帘门、门口叉车位
      box(B, g, 0, 0, zc, bw, 0.36, bd, 0xd7dbdd);
      for (var r2 = 0; r2 < 6; r2++) box(B, g, -bw / 2 + (r2 + 0.5) * bw / 6, 0, zc + bd / 2 + 0.004, 0.006, 0.36, 0.006, 0xbfc5c8);
      roof(B, g, 0, 0.36, zc, bw + 0.06, bd + 0.06, 0.08, 0x5d7486, 0);
      box(B, g, -bw * 0.18, 0, zc + bd / 2 + 0.006, bw * 0.36, 0.26, 0.012, 0x9aa3a8);
      for (r2 = 0; r2 < 6; r2++) box(B, g, -bw * 0.18, 0.02 + r2 * 0.04, zc + bd / 2 + 0.013, bw * 0.36, 0.006, 0.004, 0x858e94);
      box(B, g, bw * 0.24, 0.2, zc + bd / 2 + 0.006, bw * 0.3, 0.08, 0.012, glass);
      box(B, g, bw * 0.24, 0.3, zc + bd / 2 + 0.01, bw * 0.34, 0.05, 0.012, sc.flag || 0x2f6fb0);
      if (c.shop === 'workshop') { box(B, g, bw / 2 - 0.12, 0.36, zc - bd / 4, 0.07, 0.42, 0.07, 0xb9bdc0); (S.chimneys || (S.chimneys = [])).push(sub(g, bw / 2 - 0.12, zc - bd / 4).x, g.y + 0.8, sub(g, bw / 2 - 0.12, zc - bd / 4).z); }
      [[-0.2, 0.42], [0, 0.44]].forEach(function (q) { box(B, g, q[0] * W, 0, D / 2 - 0.08, 0.1, 0.08, 0.08, 0xc9a26a); });
      lit(0, 0.22, zc + bd / 2);
      return;
    }
    if (kind === 'modern') {
      var wall = MOD_WALLS[Math.floor(hk * MOD_WALLS.length)];
      box(B, g, 0, 0, zc, bw, H, bd, wall);
      // 楼层线、带形窗（正面、两侧）
      for (var k = 1; k < floors; k++) box(B, g, 0, k * fh - 0.012, zc, bw + 0.02, 0.024, bd + 0.02, tint(wall, 0.86));
      for (k = shop ? 1 : 0; k < floors; k++) {
        box(B, g, 0, k * fh + 0.07, zc + bd / 2 + 0.005, bw * 0.84, 0.12, 0.01, glass);
        for (var m = 0; m <= 4; m++) box(B, g, -bw * 0.42 + m * bw * 0.21, k * fh + 0.07, zc + bd / 2 + 0.011, 0.012, 0.12, 0.006, frame);
        [-1, 1].forEach(function (e) { box(B, g, e * (bw / 2 + 0.004), k * fh + 0.07, zc, 0.01, 0.12, bd * 0.5, glass); });
        lit(-bw * 0.2, k * fh + 0.13, zc + bd / 2); lit(bw * 0.2, k * fh + 0.13, zc + bd / 2);
        // 住宅楼上一圈阳台栏杆
        if (res && k >= 1) { box(B, g, 0, k * fh - 0.012, zc + bd / 2 + 0.05, bw * 0.9, 0.012, 0.1, tint(wall, 0.9)); box(B, g, 0, k * fh + 0.045, zc + bd / 2 + 0.1, bw * 0.9, 0.05, 0.006, 0x9db0b8); }
      }
      if (shop) {
        // 一楼整面玻璃门脸、门、雨棚、招牌
        box(B, g, 0, 0.01, zc + bd / 2 + 0.005, bw * 0.9, 0.19, 0.012, glass);
        for (m = 0; m <= 5; m++) box(B, g, -bw * 0.45 + m * bw * 0.18, 0.01, zc + bd / 2 + 0.012, 0.01, 0.19, 0.006, frame);
        box(B, g, 0, 0.01, zc + bd / 2 + 0.014, 0.12, 0.17, 0.006, 0x5a6b74);
        box(B, g, 0, 0.21, zc + bd / 2 + 0.07, bw * 0.92, 0.014, 0.14, sc.flag || 0xc2563a);
        box(B, g, 0, fh - 0.002, zc + bd / 2 + 0.02, bw * 0.8, 0.06, 0.03, 0x2f3a40);
        box(B, g, 0, fh + 0.006, zc + bd / 2 + 0.036, bw * 0.6, 0.036, 0.006, sc.flag ? tint(sc.flag, 1.25) : 0xf2c14e);
        lit(0, 0.12, zc + bd / 2 + 0.02);
      } else {
        box(B, g, 0, 0, zc + bd / 2 + 0.006, 0.14, 0.2, 0.012, 0x6a5646);
        box(B, g, 0, 0.2, zc + bd / 2 + 0.06, 0.26, 0.012, 0.12, tint(wall, 0.8));
      }
      // 女儿墙、屋顶水箱和空调外机
      box(B, g, 0, H, zc, bw + 0.03, 0.04, bd + 0.03, tint(wall, 0.9));
      box(B, g, 0, H, zc, bw - 0.04, 0.012, bd - 0.04, 0x9e9a92);
      cyl(B, g, -bw * 0.28, H + 0.012, zc - bd * 0.15, 0.06, 0.12, 0xdedede, 10);
      box(B, g, bw * 0.25, H + 0.012, zc - bd * 0.2, 0.1, 0.06, 0.07, 0xc8ccce);
    } else {
      // 新中式：白墙、石基、大玻璃 + 木格栅、深灰金属坡顶、两头平顶山墙
      var wl = 0xf5f3ee, rf = 0x4c5157;
      box(B, g, 0, -0.005, zc, bw + 0.04, 0.04, bd + 0.04, 0x8f8a80);
      for (var fl = 0; fl < floors; fl++) {
        var y0 = fl * fh, ins = fl ? 0.04 : 0;
        box(B, g, 0, y0, zc - ins / 2, bw - ins * 2, fh, bd - ins, wl);
        box(B, g, -bw * 0.12, y0 + 0.03, zc + bd / 2 - ins + 0.005, bw * 0.5, fh - 0.07, 0.01, glass);
        box(B, g, -bw * 0.12, y0 + 0.03, zc + bd / 2 - ins + 0.011, bw * 0.5, 0.012, 0.006, frame);
        box(B, g, -bw * 0.12, y0 + fh - 0.04, zc + bd / 2 - ins + 0.011, bw * 0.5, 0.012, 0.006, frame);
        for (m = 0; m < 7; m++) box(B, g, bw * 0.2 + m * bw * 0.035, y0 + 0.03, zc + bd / 2 - ins + 0.012, 0.012, fh - 0.07, 0.014, 0xa47a52);
        lit(-bw * 0.12, y0 + 0.14, zc + bd / 2);
        if (fl < floors - 1) roof(B, g, 0, y0 + fh, zc - ins / 2, bw + 0.08, bd + 0.1, 0.05, rf, 0.02);
      }
      roof(B, g, 0, H, zc - (floors > 1 ? 0.02 : 0), bw + 0.1, bd + 0.12, 0.13, rf, 0.02);
      [-1, 1].forEach(function (e) { box(B, g, e * (bw / 2 + 0.01), 0, zc, 0.03, H + 0.1, bd + 0.02, wl); box(B, g, e * (bw / 2 + 0.01), H + 0.1, zc, 0.045, 0.02, bd + 0.05, rf); });
      if (shop) {
        box(B, g, -bw * 0.12, fh - 0.03, zc + bd / 2 + 0.02, bw * 0.4, 0.05, 0.02, 0x3b2a1e);
        box(B, g, -bw * 0.12, fh - 0.025, zc + bd / 2 + 0.031, bw * 0.3, 0.03, 0.004, P.gold);
      }
      // 门前一丛竹子、一块景石
      [0, 1, 2].forEach(function (q) { cyl(B, g, bw * 0.38 + q * 0.03, 0, D / 2 - 0.08 - q * 0.02, 0.008, 0.3 + q * 0.05, 0x5f8f4e, 4); });
      ball(B, g, bw * 0.38, 0.3, D / 2 - 0.1, 0.06, 0x6f9a55, 1.4);
      ball(B, g, -bw * 0.38, 0.02, D / 2 - 0.08, 0.05, 0x8d8a82, 0.6);
    }
    // 住宅：前院矮墙、院门；进深够的话后院一棵树
    if (res) {
      var fz = D / 2 - 0.05;
      box(B, g, -bw * 0.3, 0, fz, bw * 0.4, 0.08, 0.03, kind === 'xinzhong' ? 0xf5f3ee : 0xcfc8bb);
      box(B, g, bw * 0.3, 0, fz, bw * 0.4, 0.08, 0.03, kind === 'xinzhong' ? 0xf5f3ee : 0xcfc8bb);
      if (kind === 'modern') { box(B, g, bw * 0.28, 0, fz - 0.14, 0.14, 0.05, 0.08, [0xd8382a, 0x2f5fa8, 0xeeeeee][Math.floor(hk * 3)]); box(B, g, bw * 0.28, 0.05, fz - 0.14, 0.09, 0.03, 0.07, 0x34404a); }
    }
    if (D - bd > 0.7) { var tp = sub(g, bw * 0.25, zc - bd / 2 - 0.25); tree(B, tp.x, g.y, tp.z, 0.6, 'round'); }
    if (c.shop === 'diner' || c.shop === 'home') (S.chimneys || (S.chimneys = [])).push(sub(g, bw * 0.3, zc - bd * 0.2).x, g.y + H + 0.12, sub(g, bw * 0.3, zc - bd * 0.2).z);
  }
  // 局部坐标 → 子框（不缩放）
  var sub = function (f, lx, lz, k) {
    var ca = Math.cos(f.r), sa = Math.sin(f.r);
    return { x: f.x + ca * lx + sa * lz, y: f.y, z: f.z - sa * lx + ca * lz, r: f.r, sx: k || 1, sz: k || 1 };
  };
  function rowBuilding(B, c, f, nw, nd) {
    // 地基
    box(B, f, 0, 0, 0, 0.94, 0.02, 0.94, builtFill);
    var ux = f.sx / nw, uz = f.sz / nd;            // 每间实际宽、深（地块被路削过会小于 1）
    var sub0 = sub;
    sub = function (fr, lx, lz) { var g = sub0(fr, lx * ux, lz * uz); g.sx = ux; g.sz = uz; return g; };
    try { rowBody(B, c, f, nw, nd); } finally { sub = sub0; }
  }
  function rowBody(B, c, f, nw, nd) {
    var front = (nd - 1) / 2;
    for (var i = 0; i < nw; i++) {
      var g = sub(f, -(nw - 1) / 2 + i, front);
      // 同一家的门面：一间高一间矮，第二间起换个招牌色；民房一排就是一排瓦房
      var cc = Object.assign({}, c, { _tall: c.shop !== 'home' && (i % 2 === 1 || nw === 1), _var: i });
      unitBuilding(B, cc, g);
      if (i > 0) horseWall(B, sub(f, -(nw - 1) / 2 + i - 0.5, front), 0, 0, 0.62, c.shop === 'home' ? 0.42 : 0.6, 2);
    }
    // 后院：铺地、一口井、两棵树；最后一排是住房（瓦房），中间隔着天井
    for (var j = 1; j < nd; j++) {
      var lz = front - j;
      for (i = 0; i < nw; i++) {
        var h = sub(f, -(nw - 1) / 2 + i, lz);
        box(B, h, 0, 0, 0, 0.96, 0.02, 0.96, 0xcfc3a6);
        if (j === nd - 1) {
          hall(B, h, 0, -0.18, 0.86, 0.46, 0.34, { rise: 0.2, wall: tint(P.wall, 0.97 + hash(i, j) * 0.05), roof: tint(P.tile, 0.92 + hash(j, i) * 0.14) });
          if (i === 0 || i === nw - 1) horseWall(B, h, (i === 0 ? -1 : 1) * 0.44, -0.18, 0.46, 0.34, 2);
        } else {
          if ((i + j) % 2 === 0) tree(B, h.x, h.y, h.z, 0.7, 'round');
          else { cyl(B, h, 0, 0, 0, 0.09, 0.08, P.stone, 8); cyl(B, h, 0, 0.08, 0, 0.06, 0.005, 0x3d5f6a, 8); }
        }
      }
    }
    // 后院院墙：左右两侧和最后面（框是按格数缩放的，坐标用 0.5 表示边）
    if (nd >= 2) {
      var back = { x: f.x, y: f.y, z: f.z, r: f.r };
      var ca = Math.cos(f.r), sa = Math.sin(f.r), depth = (nd - 1) * f.sz / nd;
      [-1, 1].forEach(function (e) {
        var lx = e * (f.sx / 2 - 0.03), lz = -f.sz / 2 + depth / 2;
        box(B, { x: f.x + ca * lx + sa * lz, y: f.y, z: f.z - sa * lx + ca * lz, r: f.r }, 0, 0, 0, 0.04, 0.24, depth, P.plaster);
      });
      var bz = -f.sz / 2 + 0.03;
      box(B, { x: f.x + sa * bz, y: f.y, z: f.z + ca * bz, r: f.r }, 0, 0, 0, f.sx - 0.04, 0.24, 0.04, P.plaster);
      box(B, { x: f.x + sa * bz, y: f.y, z: f.z + ca * bz, r: f.r }, 0, 0.24, 0, f.sx, 0.025, 0.08, P.tileDark);
    }
  }
  function unitBuilding(B, c, f) {
    var sc = lookOf(c);
    // 每家的瓦色、墙色略有深浅
    var hk = hash(Math.round(f.x * 7), Math.round(f.z * 7));
    sc = Object.assign({}, sc, { roof: tint(sc.roof || P.tile, 0.9 + hk * 0.18), wall: tint(sc.wall || P.wall, 0.97 + hash(Math.round(f.z * 5), Math.round(f.x * 5)) * 0.05) });
    if (c._var) sc.flag = P.cloth[(c._var + 1) % P.cloth.length];
    var stocked = (c.shelfN || 0) > 0;
    // 夜里窗户透出的灯光：正面左右各一点（养殖场、鱼塘不亮）
    if (!{ coop: 1, pigpen: 1, pond: 1 }[c.shop]) [-0.2, 0.2].forEach(function (lx) {
      var wx = lx * (f.sx || 1), wz = 0.34 * (f.sz || 1);
      (S.winLights || (S.winLights = [])).push([f.x + Math.cos(f.r) * wx + Math.sin(f.r) * wz, f.y + 0.13, f.z - Math.sin(f.r) * wx + Math.cos(f.r) * wz]);
    });
    box(B, f, 0, 0, 0, 0.88, 0.02, 0.88, builtFill);
    if (c.shop === 'yard' || c.shop === 'inn') {
      // 四合院 / 民宿：正房 + 两厢 + 倒座，中间天井一棵树；民宿门口挂灯笼、招牌
      box(B, f, 0, 0, 0, 0.9, 0.22, 0.9, sc.wall === P.wall ? P.plaster : sc.wall);
      box(B, f, 0, 0.02, 0, 0.5, 0.21, 0.5, 0xd8cdae);
      hall(B, f, 0, -0.3, 0.84, 0.26, 0.36, { rise: 0.15, wall: sc.wall, roof: sc.roof });
      hall(B, f, -0.33, 0.02, 0.22, 0.38, 0.26, { rise: 0.1, wall: sc.wall, roof: sc.roof });
      hall(B, f, 0.33, 0.02, 0.22, 0.38, 0.26, { rise: 0.1, wall: sc.wall, roof: sc.roof });
      box(B, f, 0, 0, 0.42, 0.16, 0.24, 0.06, P.red);
      roof(B, f, 0, 0.24, 0.42, 0.26, 0.12, 0.06, sc.roof || P.tileDark, 0.03);
      tree(B, f.x, f.y, f.z, 0.55, 'round');
      if (c.shop === 'inn') {
        [-0.13, 0.13].forEach(function (px) { cyl(B, f, px, 0.16, 0.47, 0.035, 0.07, 0xe0453a, 8); });
        box(B, f, 0, 0.3, 0.46, 0.3, 0.07, 0.015, 0x3b2a1e);
        box(B, f, 0, 0.31, 0.468, 0.24, 0.045, 0.01, 0xe8c36a);
      }
      return;
    }
    if (c.shop === 'home') {
      // 瓦房：白墙青瓦，前有小院，屋后一根烟囱
      hall(B, f, 0, -0.08, 0.8, 0.5, 0.4, { rise: 0.24, wall: sc.wall, roof: sc.roof });
      horseWall(B, f, -0.42, -0.08, 0.5, 0.4, 2);
      horseWall(B, f, 0.42, -0.08, 0.5, 0.4, 2);
      box(B, f, 0.24, 0.5, -0.16, 0.08, 0.26, 0.08, P.stoneDark);
      (S.chimneys || (S.chimneys = [])).push(sub(f, 0.24, -0.16).x, f.y + 0.78, sub(f, 0.24, -0.16).z);
      box(B, f, -0.4, 0, 0.3, 0.05, 0.18, 0.3, P.plaster);
      box(B, f, 0.4, 0, 0.3, 0.05, 0.18, 0.3, P.plaster);
      box(B, f, -0.26, 0, 0.43, 0.27, 0.18, 0.05, P.plaster);
      box(B, f, 0.26, 0, 0.43, 0.27, 0.18, 0.05, P.plaster);
      box(B, f, -0.4, 0.18, 0.3, 0.08, 0.03, 0.32, P.tile);
      cyl(B, f, 0.22, 0, 0.27, 0.07, 0.12, 0x6c5d4a, 6);
      tree(B, f.x + Math.cos(f.r) * -0.25 + Math.sin(f.r) * 0.25, f.y, f.z - Math.sin(f.r) * -0.25 + Math.cos(f.r) * 0.25, 0.45, 'round');
      return;
    }
    if (c.shop === 'workshop') {
      // 作坊：长条厂房、高烟囱、门口麻袋和木桶
      hall(B, f, 0, -0.06, 0.86, 0.6, 0.36, { wall: sc.wall, roof: sc.roof, rise: 0.16 });
      box(B, f, 0.28, 0.36, -0.2, 0.1, 0.5, 0.1, 0x8a5a3c);
      box(B, f, 0.28, 0.86, -0.2, 0.13, 0.04, 0.13, 0x5a4636);
      (S.chimneys || (S.chimneys = [])).push(sub(f, 0.28 * (f.sx || 1), -0.2 * (f.sz || 1)).x, f.y + 0.92, sub(f, 0.28 * (f.sx || 1), -0.2 * (f.sz || 1)).z);
      [-0.28, -0.14].forEach(function (px) { ball(B, f, px, 0.05, 0.34, 0.07, 0xd8c39a, 0.8); });
      cyl(B, f, 0.2, 0, 0.34, 0.06, 0.13, P.wood, 8);
      return;
    }
    if (c.shop === 'coop') {
      // 鸡舍：红顶木屋、竹篱笆围个鸡场，几只白鸡；出栏了门口一篮蛋
      var cr = c.ranch || {}, ripe = cr.readyAt && cr.readyAt <= Date.now() - (S.skew || 0), fed = !!cr.readyAt;
      hall(B, f, -0.18, -0.18, 0.46, 0.42, 0.26, { wall: sc.wall, roof: sc.roof, rise: 0.16 });
      box(B, f, -0.18, 0, 0.035, 0.1, 0.16, 0.02, 0x6f5a45);
      box(B, f, -0.06, 0.16, 0.03, 0.08, 0.05, 0.02, 0x4a3420);
      for (var q = -0.4; q <= 0.41; q += 0.1) { cyl(B, f, q, 0, 0.4, 0.008, 0.14, P.woodLight, 4); cyl(B, f, 0.4, 0, q, 0.008, 0.14, P.woodLight, 4); }
      box(B, f, 0, 0.1, 0.4, 0.82, 0.012, 0.012, P.woodLight); box(B, f, 0.4, 0.1, 0, 0.012, 0.012, 0.82, P.woodLight);
      var hk = 1.3 / Math.max(1.3, Math.max(f.sx, f.sz));
      var hens = fed ? [[0.14, 0.18], [0.26, -0.02], [0.05, 0.3], [0.28, 0.26], [-0.12, 0.26]] : [[0.18, 0.2], [-0.1, 0.28]];
      hens.forEach(function (h, i) {
        ball(B, f, h[0], 0.05 * hk, h[1], 0.045 * hk, 0xf8f4ea, 0.85 / hk);
        ball(B, f, h[0] + 0.035 * hk, 0.09 * hk, h[1], 0.022 * hk, 0xf8f4ea, 1 / hk);
        box(B, f, h[0] + 0.05 * hk, 0.1 * hk, h[1], 0.012 * hk, 0.02, 0.01 * hk, 0xd8382a);
      });
      cyl(B, f, 0.18, 0, -0.26, 0.07, 0.04, P.wood, 8);
      if (ripe) { cyl(B, f, 0.05, 0, 0.1, 0.07, 0.06, 0xb48a5e, 8); [[0.03, 0.08], [0.07, 0.11], [0.05, 0.13]].forEach(function (e2) { ball(B, f, e2[0], 0.07, e2[1], 0.022, 0xfbf3e2, 1.25); }); }
      return;
    }
    if (c.shop === 'pigpen') {
      // 猪圈：石砌矮墙围一圈，后面一间瓦棚，泥坑里几头粉猪，门口食槽
      var pr = c.ranch || {}, pfed = !!pr.readyAt;
      box(B, f, 0, 0, 0, 0.86, 0.012, 0.86, 0x9c7a52);
      box(B, f, 0, 0, -0.43, 0.88, 0.12, 0.05, P.stone); box(B, f, 0, 0, 0.43, 0.88, 0.12, 0.05, P.stone);
      box(B, f, -0.43, 0, 0, 0.05, 0.12, 0.88, P.stone); box(B, f, 0.43, 0, 0, 0.05, 0.12, 0.88, P.stone);
      box(B, f, 0.2, 0, 0.43, 0.16, 0.13, 0.06, P.wood);
      hall(B, f, 0, -0.3, 0.8, 0.2, 0.2, { wall: sc.wall, roof: sc.roof, rise: 0.1 });
      [-0.3, 0, 0.3].forEach(function (px) { box(B, f, px, 0, -0.19, 0.03, 0.2, 0.03, P.wood); });
      ball(B, f, 0.1, 0.012, 0.12, 0.22, 0x7d5f3e, 0.08);
      var pk = 1.3 / Math.max(1.3, Math.max(f.sx, f.sz));
      var pigs = pfed ? [[-0.2, 0.08], [0.06, 0.2], [0.24, 0], [-0.02, -0.02], [0.28, 0.24]] : [[0.05, 0.12]];
      pigs.forEach(function (g) {
        ball(B, f, g[0], 0.07 * pk, g[1], 0.075 * pk, 0xf0a3a0, 0.75 / pk);
        ball(B, f, g[0] + 0.08 * pk, 0.075 * pk, g[1], 0.035 * pk, 0xf6b8b4, 1 / pk);
        box(B, f, g[0] + 0.115 * pk, 0.07 * pk, g[1], 0.012 * pk, 0.025, 0.03 * pk, 0xe58f8a);
      });
      box(B, f, -0.2, 0, 0.32, 0.28, 0.05, 0.08, P.woodLight);
      if (pr.readyAt && pr.readyAt <= Date.now() - (S.skew || 0)) box(B, f, -0.2, 0.05, 0.32, 0.24, 0.025, 0.06, 0xe8c36a);
      return;
    }
    if (c.shop === 'pond') {
      // 鱼塘：石岸围一汪水，几片荷叶、一座小木台；放了鱼苗水面有涟漪
      var po = c.ranch || {};
      box(B, f, 0, -0.01, 0, 0.9, 0.05, 0.9, P.stone);
      box(B, f, 0, 0, 0, 0.8, 0.045, 0.8, po.readyAt ? 0x5f9fae : 0x7fb5b8);
      [[-0.22, -0.2, 0.07], [0.25, 0.16, 0.06], [-0.05, 0.24, 0.05], [0.18, -0.25, 0.045]].forEach(function (l) { ball(B, f, l[0], 0.05, l[1], l[2], 0x5f9a4f, 0.12); });
      ball(B, f, -0.2, 0.07, -0.18, 0.025, 0xf2a6c0);
      box(B, f, 0.32, 0.03, -0.02, 0.2, 0.025, 0.16, P.woodLight);
      [[0.24, -0.08], [0.24, 0.04], [0.4, -0.08], [0.4, 0.04]].forEach(function (k) { cyl(B, f, k[0], -0.02, k[1], 0.012, 0.06, P.wood, 4); });
      if (po.readyAt) [[-0.05, -0.05], [0.08, 0.06]].forEach(function (r2) { cyl(B, f, r2[0], 0.046, r2[1], 0.06, 0.004, 0x9fd0d6, 12); });
      if (po.readyAt && po.readyAt <= Date.now() - (S.skew || 0)) cyl(B, f, 0.32, 0.055, -0.02, 0.05, 0.05, 0x9c7a52, 8);
      return;
    }
    if (c.shop === 'depot' || c.bld === 'depot') {
      // 货栈：高大的仓房、两扇大门、门口码着货箱，旁边一辆板车
      box(B, f, 0, 0, -0.05, 0.86, 0.42, 0.66, sc.wall);
      box(B, f, 0, -0.01, -0.05, 0.92, 0.04, 0.72, P.stone);
      roof(B, f, 0, 0.42, -0.05, 0.98, 0.78, 0.2, sc.roof, 0.04);
      box(B, f, -0.13, 0, 0.285, 0.24, 0.32, 0.02, 0x7a4e30);
      box(B, f, 0.13, 0, 0.285, 0.24, 0.32, 0.02, 0x6e452a);
      box(B, f, 0, 0.33, 0.29, 0.56, 0.04, 0.03, 0x4a3420);
      if (stocked) {
        [[-0.34, 0.36], [-0.25, 0.4], [-0.34, 0.4]].forEach(function (q, i) { box(B, f, q[0], i === 2 ? 0.08 : 0, q[1], 0.1, 0.08, 0.08, i % 2 ? 0xc9a26a : 0xb48a5e); });
        [0.27, 0.36].forEach(function (px) { ball(B, f, px, 0.05, 0.38, 0.055, 0xd8c39a, 0.8); });
      }
      box(B, f, 0.3, 0.03, 0.12, 0.14, 0.03, 0.22, P.wood);
      return;
    }
    var tower = c.bld === 'tower' || c._tall;
    // 临街铺面整体往前提，门脸贴近街线，门前留出摆货的檐下
    if (c._street) { var dz0 = 0.07 * (f.sz || 1); f = Object.assign({}, f, { x: f.x + Math.sin(f.r) * dz0, z: f.z + Math.cos(f.r) * dz0 }); }
    if (tower) {
      // 商楼：两层，下层敞开的柜台，上层一圈木栏杆的外廊，屋檐两重
      hall(B, f, 0, -0.06, 0.86, 0.6, 0.3, { wall: sc.wall, roof: sc.roof, rise: 0.08, lift: 0.05 });
      box(B, f, 0, 0.34, -0.06, 0.8, 0.3, 0.52, sc.wall);
      box(B, f, 0, 0.34, 0.215, 0.82, 0.03, 0.06, P.wood);
      box(B, f, 0, 0.4, 0.24, 0.82, 0.07, 0.015, P.woodLight);
      [-0.36, -0.12, 0.12, 0.36].forEach(function (px) { box(B, f, px, 0.34, 0.24, 0.025, 0.14, 0.025, P.wood); });
      [-0.24, 0, 0.24].forEach(function (px) { box(B, f, px, 0.44, 0.2, 0.12, 0.13, 0.015, 0x5b4a3a); });
      roof(B, f, 0, 0.64, -0.06, 0.94, 0.66, 0.24, sc.roof, 0.11);
      box(B, f, 0, 0.0, 0.27, 0.66, 0.12, 0.08, P.woodLight);
      // 上层木格窗
      [-0.24, 0, 0.24].forEach(function (px) { for (var gx = -1; gx <= 1; gx++) box(B, f, px + gx * 0.035, 0.45, 0.209, 0.006, 0.11, 0.005, P.woodLight); });
      // 竖招牌
      box(B, f, -0.44, 0.2, 0.3, 0.06, 0.4, 0.02, 0x3b2a1e);
      box(B, f, -0.44, 0.22, 0.31, 0.04, 0.34, 0.01, sc.flag || P.red);
    } else {
      // 铺面：两层门脸，下层敞开的柜台，上层窗，双檐，门口挂幌子
      hall(B, f, 0, -0.08, 0.84, 0.56, 0.32, { wall: sc.wall, roof: sc.roof, rise: 0.14, lift: 0.07 });
      box(B, f, 0, 0.32, -0.1, 0.74, 0.26, 0.44, sc.wall);
      box(B, f, -0.2, 0.4, 0.125, 0.14, 0.1, 0.02, 0x5b4a3a);
      box(B, f, 0.2, 0.4, 0.125, 0.14, 0.1, 0.02, 0x5b4a3a);
      roof(B, f, 0, 0.58, -0.1, 0.86, 0.56, 0.22, sc.roof, 0.1);
      box(B, f, 0, 0.0, 0.25, 0.6, 0.12, 0.08, P.woodLight);
      cyl(B, f, -0.38, 0, 0.32, 0.016, 0.8, P.wood, 4);
      box(B, f, -0.3, 0.5, 0.32, 0.14, 0.3, 0.016, sc.flag || P.red);
      // 门头匾额、两侧马头墙
      box(B, f, 0, 0.27, 0.205, 0.36, 0.06, 0.02, 0x3b2a1e);
      box(B, f, 0, 0.278, 0.214, 0.3, 0.04, 0.008, P.gold);
      horseWall(B, f, -0.43, -0.08, 0.56, 0.6, 2);
      horseWall(B, f, 0.43, -0.08, 0.56, 0.6, 2);
    }
    // 门口的货：货架有货才摆出来，一眼看出这家开没开张
    if (stocked) {
      if (c.shop === 'flower') [-0.2, 0, 0.2].forEach(function (px, i) { ball(B, f, px, 0.06, 0.32, 0.06, [0xd96b8a, 0xf0c34a, 0xe8e0f0][i]); box(B, f, px, 0, 0.32, 0.08, 0.05, 0.08, 0x9c7a52); });
      if (c.shop === 'grocery') { box(B, f, 0.2, 0, 0.32, 0.14, 0.1, 0.1, P.woodLight); box(B, f, 0.05, 0, 0.34, 0.12, 0.08, 0.1, 0xa47b52); ball(B, f, 0.2, 0.12, 0.32, 0.035, 0xe8553f); ball(B, f, 0.16, 0.12, 0.34, 0.03, 0x4f8a45); }
      if (c.shop === 'cafe') { cyl(B, f, 0.18, 0, 0.32, 0.07, 0.1, 0xf0e6d2, 8); cyl(B, f, -0.06, 0, 0.32, 0.07, 0.1, 0xf0e6d2, 8); }
      if (c.shop === 'diner') { cyl(B, f, 0.16, 0, 0.33, 0.08, 0.06, 0x4a4a4a, 8); ball(B, f, 0.16, 0.1, 0.33, 0.05, 0xf4f1ea, 0.7); box(B, f, -0.1, 0, 0.34, 0.18, 0.08, 0.1, P.wood); }
      if (c.shop === 'farmshop') [-0.12, 0.04, 0.2].forEach(function (px) { ball(B, f, px, 0.06, 0.34, 0.065, 0xe8dcc0, 0.85); });
    }
    if (c.shop === 'diner') {
      [-0.22, 0.22].forEach(function (px) { cyl(B, f, px, tower ? 0.22 : 0.18, 0.31, 0.032, 0.065, 0xe0453a, 8); });
      box(B, f, 0.3, tower ? 0.62 : 0.5, -0.25, 0.07, 0.3, 0.07, P.stoneDark);
      (S.chimneys || (S.chimneys = [])).push(sub(f, 0.3 * (f.sx || 1), -0.25 * (f.sz || 1)).x, f.y + (tower ? 0.95 : 0.83), sub(f, 0.3 * (f.sx || 1), -0.25 * (f.sz || 1)).z);
    }
    if (c.shop === 'cafe') box(B, f, 0, 0.26, 0.31, 0.5, 0.02, 0.1, 0x6b5240);
    ball(B, f, 0.3, 0.3, 0.27, 0.045, P.red, 1.25);
  }

  /* ---------------- 文字叠层 ---------------- */
  function addLabel(text, x, y, z, cls, minZoom) {
    var el = document.createElement('div');
    el.className = 't3-label ' + (cls || '');
    el.textContent = text;
    // 先藏着，等算好位置再显示（不然会在左上角闪一下或卡住）
    el.style.display = 'none';
    S.labelBox.appendChild(el);
    var l = { el: el, p: new T.Vector3(x, y, z), min: minZoom || 0, on: false };
    S.labels.push(l);
    return l;
  }
  function homeLabel(c, X, gy, Z) {
    // 起了名就显示名字，没起名的家显示「某某家」
    var text = c.title || (String(c.ownerName || '').slice(0, 4) + '家');
    var l = addLabel(text, X, gy + (c.kind === 'shop' ? 0.85 : 0.45), Z, 'home' + (c.home ? '' : ' named'), c.owner === S.me && c.home ? 0 : (c.home ? 1.05 : 1.25));
    l.el.style.background = c.ownerFg || '#888';
    S.labels.pop();
    S.homeLabels.push(l);
  }
  // 我的地上方的图钉：拉远了看全镇时才显示，点一下飞过去
  function minePin(c, x, y, X, gy, Z) {
    var el = document.createElement('button');
    el.className = 't3-label pin';
    el.style.setProperty('--c', c.ownerFg || '#ff6b5b');
    el.innerHTML = window.TownIcon ? TownIcon(c.shop || c.crop || 'soil') : '';
    el.setAttribute('aria-label', '我的地');
    el.addEventListener('click', function (e) {
      e.stopPropagation();
      flyTo(x, y);
      select(x, y);
      if (S.opts.onPick) S.opts.onPick({ x: x, y: y });
    });
    el.style.display = 'none';
    S.labelBox.appendChild(el);
    S.homeLabels.push({ el: el, p: new T.Vector3(X, gy + 1.1, Z), min: 0, max: 1.05, on: false });
  }

  // 码头招牌：码头那几格以前没有任何标记，没人知道能点。每段码头（连在一起的算一段）中间立一块可点的牌子：船 + 「码头 · 钓鱼」，
  // 点了和点码头那格一样（选中、弹出钓鱼 / 租船打鱼）
  function dockSigns() {
    var seen = {};
    for (var y = 0; y < S.H; y++) for (var x = 0; x < S.W; x++) {
      var c = cell(x, y);
      if (!c || c.terrain !== 'dock' || seen[x + ',' + y]) continue;
      var grp = [], st = [[x, y]]; seen[x + ',' + y] = 1;
      while (st.length) {
        var q = st.pop(); grp.push(q);
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
          var nx = q[0] + d[0], ny = q[1] + d[1], k = nx + ',' + ny, cc = cell(nx, ny);
          if (!seen[k] && cc && cc.terrain === 'dock') { seen[k] = 1; st.push([nx, ny]); }
        });
      }
      grp.sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
      var m = grp[Math.floor(grp.length / 2)], mx = m[0], my = m[1];
      var el = document.createElement('button');
      el.className = 't3-label lm dock-sign';
      el.innerHTML = (window.TownIcon ? '<i>' + TownIcon('boat') + '</i>' : '') + '<span>码头 · 钓鱼</span>';
      el.setAttribute('aria-label', '码头：钓鱼、租船打鱼');
      (function (px, py) {
        el.addEventListener('click', function (e) {
          e.stopPropagation();
          flyTo(px, py);
          select(-1, -1);
          if (S.opts.onPick) S.opts.onPick({ x: px, y: py, info: cell(px, py) });   // 和点码头那格一样走「地形」分支
        });
      })(mx, my);
      el.style.display = 'none';
      S.labelBox.appendChild(el);
      S.labels.push({ el: el, p: new T.Vector3(cellX(mx), groundY(mx, my) + 0.9, cellZ(my)), min: 0, on: false });
    }
  }
  // 茶馆招牌：楼小不好找，立一块可点的牌子，点了和点茶馆一样
  function teaSign(lm) {
    var el = document.createElement('button');
    el.className = 't3-label lm dock-sign tea-sign';
    el.innerHTML = '<i class="tea-ic">茶</i><span>茶馆 · 棋牌</span>';
    el.setAttribute('aria-label', '茶馆：斗地主、炸金花');
    el.addEventListener('click', function (e) {
      e.stopPropagation();
      flyTo(lm.x, lm.y);
      selectLm(lm);
      if (S.opts.onLandmark) S.opts.onLandmark(lm);
    });
    el.style.display = 'none';
    S.labelBox.appendChild(el);
    var f = landmarkPosition(lm);
    S.labels.push({ el: el, p: new T.Vector3(f.x, f.y + 1.7, f.z), min: 0, on: false });
  }
  function buildLabels() {
    var segs = {};
    for (var y = 0; y < S.H; y++) for (var x = 0; x < S.W; x++) {
      var c = cell(x, y);
      if (!c || (c.terrain !== 'road' && c.terrain !== 'bridge') || !c.road) continue;
      var k = c.road;
      var s = segs[k] || (segs[k] = { xs: [], ys: [] });
      s.xs.push(x); s.ys.push(y);
    }
    Object.keys(segs).forEach(function (k) {
      var s = segs[k];
      if (s.xs.length < 3 && !/桥$/.test(k)) return;
      // 取路段中间、又不在路口的那一格
      var idx = Math.floor(s.xs.length / 2), best = idx;
      for (var j = 0; j < s.xs.length; j++) {
        var a = s.xs[j], b = s.ys[j];
        var cross = (isRoad(a - 1, b) || isRoad(a + 1, b)) && (isRoad(a, b - 1) || isRoad(a, b + 1));
        if (!cross && Math.abs(j - idx) < Math.abs(best - idx) + (cross ? 99 : 0)) best = j;
      }
      if (k === '村道' || k === '滨江路') { if (s.xs.length < 6) return; }
      var cls = /^(北|中|南)街$/.test(k) ? 'road main' : (/桥$/.test(k) ? 'road bridge' : 'road');
      addLabel(k, cellX(s.xs[best]), groundY(s.xs[best], s.ys[best]) + 0.3, cellZ(s.ys[best]), cls, /桥$/.test(k) ? 0.7 : 0.9);
    });
    (S.data.cfg.landmarks || []).forEach(function (lm) {
      if (lm.id === 'teahouse') return teaSign(lm);
      var f = landmarkPosition(lm);
      addLabel(lm.name, f.x, f.y + (lm.id === 'market' ? 0.9 : 1.3), f.z, 'lm' + (lm.id === 'market' ? ' hot' : ''), 0);
    });
    // 江名放在江心：沿中线取上下两处
    var rp = riverPath();
    [3, 22].forEach(function (row, i) {
      var r = riverAt(rp, row);
      addLabel('丹江', r.x - S.W / 2, 0, row - S.H / 2 + 0.5, 'river', i ? 0.9 : 0);
    });
    var oxL = (S.data.cfg || {}).ox || 0, oyL = (S.data.cfg || {}).oy || 0;
    if (!oxL && !oyL) addLabel('白浪河', cellX(1.5), 0, cellZ(4), 'road', 0.9);   // 白浪河在整张图西北角
    (S.data.cfg.places || []).forEach(function (pl) {
      addLabel(pl.name, cellX(pl.x), groundY(Math.floor(pl.x), Math.floor(pl.y)) + 0.5, cellZ(pl.y), 'place ' + (pl.kind || ''), 0);
    });
    dockSigns();
    // 三省：陕西、湖北在整张图西边外面，河南在老地图东边外面；区的边正好在那儿才标
    if (!oxL && !oyL) { addLabel('陕西', cellX(-3), 1.8, cellZ(1), 'prov', 0); addLabel('湖北', cellX(-3), 1.8, cellZ(14), 'prov', 0); }
    if (oxL + S.W === 100 && !oyL) addLabel('河南', cellX(S.W + 2), 1.8, cellZ(9), 'prov', 0);
  }

  var _p = new T.Vector3();
  // 文字排位：先放重要的，后面的和已放好的重叠就先藏起来
  var PRIO = { lm: 0, pin: 1, home: 1, place: 2, road: 3, river: 4, prov: 5 };
  function prioOf(l) {
    if (l.prio != null) return l.prio;
    var c = l.el.className, best = 6;
    Object.keys(PRIO).forEach(function (k) { if ((' ' + c + ' ').indexOf(' ' + k + ' ') >= 0) best = Math.min(best, PRIO[k]); });
    l.prio = best;
    return best;
  }
  function placeLabels() {
    // 地名只随镜头、窗口和地块变化重排，水面等动画继续正常播放。
    if (!S.dirty) return;
    S.dirty = false;
    var all = S.labels.concat(S.homeLabels);
    all.sort(function (a, b) { return prioOf(a) - prioOf(b); });
    var zoom = 18 / S.dist;
    var taken = [];
    for (var i = 0; i < all.length; i++) {
      var l = all[i];
      _p.copy(l.p).project(S.cam);
      var vis = _p.z < 1 && _p.x > -1.1 && _p.x < 1.1 && _p.y > -1.1 && _p.y < 1.1 && zoom >= l.min && (!l.max || zoom < l.max);
      var sx = (_p.x + 1) / 2 * S.vw, sy = (1 - _p.y) / 2 * S.vh;
      // 顶栏、底栏底下不放字（被挡住只露半截）
      if (vis && (sy < S.hudTop || sy > S.vh - S.hudBottom)) vis = false;
      if (vis) {
        // 第一次显示先量一下大小；量完按「正在显示」记，后面挡住了会正常藏起来
        if (!l.w) { l.el.style.display = ''; l.on = true; l.w = l.el.offsetWidth || 40; l.h = l.el.offsetHeight || 16; }
        var r = { x0: sx - l.w / 2 - 3, x1: sx + l.w / 2 + 3, y0: sy - l.h / 2 - 2, y1: sy + l.h / 2 + 2 };
        for (var k = 0; k < taken.length; k++) {
          var t = taken[k];
          if (r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0) { vis = false; break; }
        }
        if (vis) taken.push(r);
      }
      if (!vis) { if (l.on !== false) { l.el.style.display = 'none'; l.on = false; } continue; }
      if (l.on !== true) { l.el.style.display = ''; l.on = true; }
      l.el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-50%)';
    }
  }

  /* ---------------- 选中框、可收标记 ---------------- */
  function buildSel() {
    var g = new T.Group();
    S.selMat = new T.MeshBasicMaterial({ color: 0xff826a, transparent: true, opacity: 0.73, depthWrite: false, side: T.DoubleSide });
    S.selFill = new T.MeshBasicMaterial({ color: 0xff826a, transparent: true, opacity: 0.05, depthWrite: false, side: T.DoubleSide });
    g.visible = false;
    return g;
    var m = new T.MeshBasicMaterial({ color: 0xff6b5b, transparent: true, opacity: 0.95, depthTest: false });
    var t = 0.06;
    [[0, -0.5, 1 + t, t], [0, 0.5, 1 + t, t], [-0.5, 0, t, 1 + t], [0.5, 0, t, 1 + t]].forEach(function (a) {
      var b = new T.Mesh(new T.BoxGeometry(a[2], 0.04, a[3]), m);
      b.position.set(a[0], 0, a[1]);
      b.renderOrder = 10;
      g.add(b);
    });
    var fill = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: 0xff6b5b, transparent: true, opacity: 0.16, depthTest: false }));
    fill.rotation.x = -Math.PI / 2;
    fill.renderOrder = 9;
    g.add(fill);
    g.visible = false;
    return g;
  }
  var MARK_GEO = null, MARK_MAT = null;
  function buildMarkers() {
    if (S.markGroup) S.scene.remove(S.markGroup);
    var g = new T.Group();
    if (!MARK_GEO) {
      MARK_GEO = new T.OctahedronGeometry(0.1, 0);
      MARK_MAT = new T.MeshLambertMaterial({ color: 0x2f9e78, emissive: 0x1f6e52 });
    }
    if (!S.COIN_GEO) {
      S.COIN_GEO = new T.CylinderGeometry(0.12, 0.12, 0.03, 16);
      S.COIN_GEO.rotateX(Math.PI / 2);
      S.COIN_MAT = new T.MeshLambertMaterial({ color: 0xf2c94c, emissive: 0x8a6212 });
    }
    S.markers.forEach(function (m) {
      var me = new T.Mesh(m.kind === 'coin' ? S.COIN_GEO : MARK_GEO, m.kind === 'coin' ? S.COIN_MAT : MARK_MAT);
      me.position.set(m.x, m.y, m.z);
      me.userData.y0 = m.y;
      g.add(me);
    });
    S.markGroup = g;
    S.scene.add(g);
  }

  /* ---------------- 相机 ---------------- */
  function bounds() { return { x: S.W / 2 + 1, z: S.H / 2 + 1 }; }
  function clamp() {
    var b = bounds();
    if (S.intro) { S.dist = Math.max(3.2, Math.min(120, S.dist)); return; }
    S.target.x = Math.max(-b.x, Math.min(b.x, S.target.x));
    S.target.z = Math.max(-b.z, Math.min(b.z, S.target.z));
    S.dist = Math.max(3.2, Math.min(100, S.dist));
    S.pitch = Math.max(0.45, Math.min(1.35, S.pitch));
  }
  function placeCam() {
    clamp();
    var cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
    S.cam.position.set(
      S.target.x + S.dist * cp * Math.sin(S.yaw),
      S.target.y + S.dist * sp,
      S.target.z + S.dist * cp * Math.cos(S.yaw)
    );
    S.cam.lookAt(S.target);
    S.dirty = true;
  }
  function fitDist() {
    // 窄屏：看见大半个镇；宽屏：看见整张图
    var aspect = S.vw / Math.max(1, S.vh);
    var need = aspect < 0.8 ? 17 : 30;   // 一格 50 米：比 100 米时多看一些格子
    return need / Math.tan(S.cam.fov * Math.PI / 360) / Math.max(0.9, Math.min(1.6, aspect)) * 0.62;
  }

  /* ---------------- 手势 ----------------
   * 单指拖：按住的那块地一直跟着手指走，松手按速度继续滑一段（惯性）
   * 双指：捏合缩放，以两指中点为中心；两指一起移动也能平移；明显拧一下（超过 20°）才转视角
   * 双击：在点的地方放大一级；鼠标滚轮以光标为中心缩放；右键拖转视角
   */
  var _g = new T.Vector3(), _ray = new T.Raycaster(), _n2 = new T.Vector2();
  // 屏幕上某点对应的地面位置（y=0 平面）
  function groundAt(sx, sy, out) {
    _n2.set(sx / S.vw * 2 - 1, -(sy / S.vh) * 2 + 1);
    _ray.setFromCamera(_n2, S.cam);
    var o = _ray.ray.origin, d = _ray.ray.direction;
    if (d.y > -1e-4) return null;
    var t = -o.y / d.y;
    return (out || new T.Vector3()).set(o.x + d.x * t, 0, o.z + d.z * t);
  }
  // 把屏幕点 a 下的地面挪到屏幕点 b 下面
  function dragGround(ax, ay, bx, by) {
    var A = groundAt(ax, ay), Bp = groundAt(bx, by, _g);
    if (!A || !Bp) return null;
    var dx = A.x - Bp.x, dz = A.z - Bp.z;
    S.target.x += dx; S.target.z += dz;
    placeCam();
    return { x: dx, z: dz };
  }
  function zoomAt(f, sx, sy) {
    var A = groundAt(sx, sy);
    S.dist = S.dist / f;
    placeCam();
    var Bp = A && groundAt(sx, sy, _g);
    if (A && Bp) { S.target.x += A.x - Bp.x; S.target.z += A.z - Bp.z; placeCam(); }
    kick();
  }

  function bindGestures(cv) {
    // 传送时新的 3D 接手同一块画布：旧实例的手势事件还挂在上面，旧实例拆了（failed）就不理
    function listen(t, fn, o) { cv.addEventListener(t, function (e) { if (S.failed) return; return fn(e); }, o); }
    var pts = {}, moved = false, mode = null, prev = null, vel = [], lastTap = null, twist = 0, twistOn = false, btn = 0;
    function loc(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function two() {
      var ids = Object.keys(pts), a = pts[ids[0]], b = pts[ids[1]];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    function reset() {
      var n = Object.keys(pts).length;
      if (n === 1) { var p = pts[Object.keys(pts)[0]]; prev = { x: p.x, y: p.y }; mode = btn === 2 ? 'rot' : 'pan'; }
      else if (n >= 2) { prev = two(); mode = 'pinch'; twist = 0; twistOn = false; }
      else { mode = null; prev = null; }
    }
    listen('contextmenu', function (e) { e.preventDefault(); });
    listen('pointerdown', function (e) {
      S.intro = null; S.fly = null; S.glide = null;   // 一碰就停掉进场镜头、飞行和惯性
      cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
      pts[e.pointerId] = loc(e);
      btn = e.button || 0;
      if (Object.keys(pts).length === 1) { moved = false; vel = []; }
      else moved = true;                               // 第二根手指落下：这次不算点击
      S.touching = true;
      reset();
      kick();
    });
    listen('pointermove', function (e) {
      if (!pts[e.pointerId] || !mode) return;
      var p0 = pts[e.pointerId];
      var p = loc(e);
      pts[e.pointerId] = p;
      if (mode === 'pan' || mode === 'rot') {
        if (!moved && Math.hypot(p.x - prev.x, p.y - prev.y) < (e.pointerType === 'touch' ? 9 : 4)) { pts[e.pointerId] = p0; return; }
        moved = true;
        if (mode === 'rot') {
          S.yaw -= (p.x - prev.x) * 0.008;
          S.pitch += (p.y - prev.y) * 0.005;
          placeCam();
        } else {
          var mv = dragGround(prev.x, prev.y, p.x, p.y);
          if (mv) { vel.push({ t: performance.now(), x: mv.x, z: mv.z }); if (vel.length > 6) vel.shift(); }
        }
        prev = { x: p.x, y: p.y };
      } else if (mode === 'pinch' && Object.keys(pts).length >= 2) {
        var c = two();
        // 先按中点的移动平移，再以中点为中心缩放
        dragGround(prev.x, prev.y, c.x, c.y);
        zoomAt(c.d / prev.d, c.x, c.y);
        // 拧：累计超过 20° 才开始转，免得捏合时手抖转歪
        var da = c.ang - prev.ang;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        twist += da;
        if (!twistOn && Math.abs(twist) > 0.35) twistOn = true;
        if (twistOn) {
          var A = groundAt(c.x, c.y);
          S.yaw -= da;
          placeCam();
          var Bp = A && groundAt(c.x, c.y, _g);
          if (A && Bp) { S.target.x += A.x - Bp.x; S.target.z += A.z - Bp.z; placeCam(); }
        }
        prev = c;
      }
      kick();
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      var p = pts[e.pointerId];
      delete pts[e.pointerId];
      var left = Object.keys(pts).length;
      if (!left) {
        S.touching = false;
        if (!moved) {
          // 双击放大
          var now = performance.now();
          if (lastTap && now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
            lastTap = null;
            flyZoom(p.x, p.y);
          } else {
            lastTap = { t: now, x: p.x, y: p.y };
            tap(p.x, p.y);
          }
        } else if (mode === 'pan' && vel.length >= 2) {
          // 惯性：松手前 150 毫秒内的平均速度（停住再松手就不滑）
          var now2 = performance.now(), sx = 0, sz = 0, t0 = null;
          vel.forEach(function (v) { if (now2 - v.t < 150) { sx += v.x; sz += v.z; if (t0 == null) t0 = v.t; } });
          var dt = t0 == null ? 0 : (now2 - t0) / 1000;
          if (dt > 0.008) {
            var vx = sx / dt, vz = sz / dt, sp = Math.hypot(vx, vz);
            var maxv = S.dist * 2.2;
            if (sp > maxv) { vx *= maxv / sp; vz *= maxv / sp; }
            if (sp > S.dist * 0.15) S.glide = { vx: vx, vz: vz };
          }
        }
      }
      reset();
      kick();
    }
    listen('pointerup', up);
    listen('pointercancel', function (e) { delete pts[e.pointerId]; moved = true; S.touching = !!Object.keys(pts).length; reset(); });
    listen('wheel', function (e) {
      e.preventDefault();
      S.glide = null; S.fly = null; S.intro = null;
      var p = loc(e);
      zoomAt(Math.exp(-e.deltaY * 0.0018), p.x, p.y);
    }, { passive: false });
  }

  // 双击：以点的位置为中心，平滑放大一级
  function flyZoom(sx, sy) {
    var A = groundAt(sx, sy);
    if (!A) return;
    S.fly = { t0: performance.now(), ms: 380, from: { x: S.target.x, z: S.target.z, dist: S.dist },
      to: { x: S.target.x + (A.x - S.target.x) * 0.45, z: S.target.z + (A.z - S.target.z) * 0.45, dist: Math.max(4, S.dist * 0.55) } };
    kick();
  }

  var RAY = new T.Raycaster(), _ndc = new T.Vector2();
  function pickPlotAt(x, z) {
    var hit = gridCellAt(x, z);
    if (!isRoad(hit.x, hit.y) || roadGap([x + S.W / 2, z + S.H / 2], 0.05) < 0.05) return hit;
    for (var dir of PLOT_NEIGHBORS) {
      var lot = cell(hit.x + dir[0], hit.y + dir[1]);
      if (lot?.pid == null) continue;
      var bx = pbox(lot);
      if (onLotShoulder(bx, x, z, hit)) {
        return { x: bx.ax, y: bx.ay };
      }
    }
    return hit;
  }
  function pickCell(sx, sy) {
    _ndc.set(sx / S.vw * 2 - 1, -(sy / S.vh) * 2 + 1);
    RAY.setFromCamera(_ndc, S.cam);
    var hits = RAY.intersectObjects((S.plotGroup ? S.plotGroup.children : []).concat(S.staticGroup.children), false);
    var pt = hits.length ? hits[0].point : null;
    if (!pt) {
      // 兜底：和 y=0 平面求交
      var o = RAY.ray.origin, d = RAY.ray.direction;
      if (Math.abs(d.y) < 1e-4) return null;
      var t = -o.y / d.y;
      pt = { x: o.x + d.x * t, z: o.z + d.z * t };
    }
    return pickPlotAt(pt.x, pt.z);
  }
  function tap(sx, sy) {
    var hit = pickCell(sx, sy);
    if (!hit) return;
    var c = cell(hit.x, hit.y);
    if (!c) return;
    if (c.terrain === 'landmark') {
      var lm = (S.data.cfg.landmarks || []).filter(function (l) { return l.id === c.landmark; })[0];
      if (lm) { selectLm(lm); if (S.opts.onLandmark) S.opts.onLandmark(lm); }
      return;
    }
    if (c.terrain === 'lot' || c.terrain === 'field' || c.terrain === 'hill') {
      select(hit.x, hit.y);
      if (S.opts.onPick) S.opts.onPick({ x: hit.x, y: hit.y });
      return;
    }
    select(-1, -1);
    if (S.opts.onPick) S.opts.onPick({ x: hit.x, y: hit.y, info: c });
  }
  function select(x, y) {
    S.selX = x; S.selY = y;
    if (x < 0) { S.sel.visible = false; S.dirty = true; return; }
    // 地契按归属格显示，沿实际地界描边，不把建筑的矩形当成可点选范围。
    var c = cell(x, y) || {};
    var ax = c.ax ?? x, ay = c.ay ?? y, parts = [];
    for (var j = ay; j < ay + (c.ph || 1); j++) for (var i = ax; i < ax + (c.pw || 1); i++) {
      if ((i !== x || j !== y) && !samePid(c, i, j)) continue;
      parts.push(selectionCell(i, j, PLOT_NEIGHBORS.map(function (dir) { return !samePid(c, i + dir[0], j + dir[1]); })));
    }
    selShape(parts);
  }
  function selectionCell(x, y, edges) {
    return { p: cellQ(x, y), surface: groundFace(x, y, 0.018), edges: edges };
  }
  function selShape(parts) {
    var g = S.sel;
    while (g.children.length) { var o = g.children.pop(); o.geometry.dispose(); }
    var line = [], fill = [];
    for (var part of parts) {
      var P4 = part.surface;
      var inner = insetQ(part.p, part.edges, 0.022).map(function (p, k) {
        var x = wx(p[0]), z = wz(p[1]);
        return [x, surfaceHeight(P4, x, z) ?? P4[k][1], z];
      });
      for (var k = 0; k < 4; k++) {
        if (!part.edges[k]) continue;
        var next = (k + 1) % 4;
        var a = P4[k], b = P4[next], c = inner[next], d = inner[k];
        line.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
      for (var index of [0, 1, 2, 0, 2, 3]) fill.push(P4[index][0], P4[index][1] - 0.003, P4[index][2]);
    }
    [[line, S.selMat], [fill, S.selFill]].forEach(function (a) {
      var gg = new T.BufferGeometry();
      gg.setAttribute('position', new T.Float32BufferAttribute(a[0], 3));
      var m = new T.Mesh(gg, a[1]);
      m.renderOrder = a[1] === S.selMat ? 10 : 9;
      g.add(m);
    });
    g.position.set(0, 0, 0); g.scale.set(1, 1, 1);
    g.visible = true;
    S.dirty = true;
  }
  function selectLm(lm) {
    var parts = [], right = lm.x + lm.w - 1, bottom = lm.y + lm.h - 1;
    for (var y = lm.y; y <= bottom; y++) for (var x = lm.x; x <= right; x++) {
      parts.push(selectionCell(x, y, [y === lm.y, x === right, y === bottom, x === lm.x]));
    }
    selShape(parts);
  }

  /* ---------------- 时辰：光照跟着北京时间走 ----------------
   * 清晨偏粉、白天暖白、傍晚橙、夜里蓝，夜里古街灯笼亮起来。每分钟看一次时间，慢慢过渡。
   */
  var _c1 = new T.Color(), _c2 = new T.Color();
  function lerpHex(a, b, u) { return _c1.setHex(a).lerp(_c2.setHex(b), u).getHex(); }
  function daylight() {
    var lighting = window.JZGMapLighting;
    var hour = S.forceHour ?? lighting.hourAt(Date.now());
    var sky = lighting.sample(hour, S.wx);
    S.sun.color.copy(sky.sun);
    S.sun.intensity = sky.sunPower;
    S.hemi.color.copy(sky.hemi);
    S.hemi.intensity = sky.hemiPower;
    S.hemi.groundColor.copy(sky.ground);
    var glow = sky.glow;
    if (S.water) S.water.material.color.setHex(lerpHex(0x6fb0b0, 0x2f4f6a, glow));
    S.scene.fog.color.copy(sky.fog);
    S.scene.fog.near = sky.near; S.scene.fog.far = sky.far;
    S.el.style.setProperty('--sky-top', sky.top);
    S.el.style.setProperty('--sky-bot', sky.bottom);
    if (S.glow) { S.glow.material.opacity = glow; S.glow.visible = glow > 0.02; }
    if (S.winGlow) { S.winGlow.material.opacity = glow * 0.9; S.winGlow.visible = glow > 0.02; }
    if (S.smoke) { S.smoke.material.opacity = 0.7 - glow * 0.5; S.smoke.material.color.setScalar(1 - glow * 0.6); }
    S.smokeGlow = glow;
    S.el.classList.toggle('night', glow > 0.6);
    if (S.birds) S.birds.visible = glow < 0.3 && (S.wx === 'sun' || S.wx === 'cloud');
    lighting.updateReflections(S.scene, S.hemi);
    S.el.setAttribute('data-wx', S.wx || 'sun');
    S.dirty = true;
  }

  /* ---------------- 天气粒子：雨丝、雪花，跟着镜头走 ----------------
   * 只在镜头周围一块范围里下（离镜头远的看不见也不画），雨 600 条、雪 500 片，手机也跑得动 */
  var WXN = { rain: 1400, snow: 1000 };
  function wxBuild(kind) {
    if (S.wxObj) { S.scene.remove(S.wxObj); S.wxObj.geometry.dispose(); S.wxObj.material.dispose(); S.wxObj = null; }
    if (kind !== 'rain' && kind !== 'snow') return;
    var n = WXN[kind], g = new T.BufferGeometry(), R = 26, H = 16;
    var pos = new Float32Array(n * (kind === 'rain' ? 6 : 3)), seed = [];
    for (var i = 0; i < n; i++) seed.push([(Math.random() - 0.5) * R * 2, Math.random() * H, (Math.random() - 0.5) * R * 2, 0.7 + Math.random() * 0.6]);
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    var obj = kind === 'rain'
      ? new T.LineSegments(g, new T.LineBasicMaterial({ color: 0xe4ecf2, transparent: true, opacity: 0.75, depthWrite: false, fog: false }))
      : new T.Points(g, new T.PointsMaterial({ color: 0xffffff, size: 0.26, transparent: true, opacity: 0.95, depthWrite: false, fog: false }));
    obj.frustumCulled = false; obj.renderOrder = 5;
    obj.userData = { kind: kind, seed: seed, R: R, H: H };
    S.wxObj = obj; S.scene.add(obj);
  }
  function wxStep(dt, t) {
    var o = S.wxObj; if (!o) return;
    var u = o.userData, a = o.geometry.attributes.position.array, cx = S.target.x, cz = S.target.z, rain = u.kind === 'rain';
    var span = Math.min(1.6, Math.max(0.6, S.dist / 18));   // 拉远了范围跟着大一点
    for (var i = 0; i < u.seed.length; i++) {
      var sd = u.seed[i];
      sd[1] -= dt * (rain ? 14 : 1.4) * sd[3];
      if (rain) sd[0] -= dt * 1.5; else { sd[0] += Math.sin(t * 0.8 + i) * dt * 0.35; sd[2] += Math.cos(t * 0.6 + i * 1.3) * dt * 0.25; }
      if (sd[1] < 0) { sd[1] += u.H; sd[0] = (Math.random() - 0.5) * u.R * 2; sd[2] = (Math.random() - 0.5) * u.R * 2; }
      var x = cx + sd[0] * span, y = sd[1], z = cz + sd[2] * span;
      if (rain) { var j = i * 6; a[j] = x; a[j + 1] = y; a[j + 2] = z; a[j + 3] = x + 0.1; a[j + 4] = y + 0.8; a[j + 5] = z; }
      else { var k = i * 3; a[k] = x; a[k + 1] = y; a[k + 2] = z; }
    }
    o.geometry.attributes.position.needsUpdate = true;
  }

  // 灯笼光晕：一张径向渐变贴图，叠加混合，夜里才看得见
  function buildGlow(list, size, reuse) {
    list = list || S.lamps; size = size || 1.3;
    if (!list || !list.length) return null;
    var mat = reuse;
    if (!mat) {
    var cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    var g = cv.getContext('2d');
    var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,220,150,1)');
    gr.addColorStop(0.25, 'rgba(255,170,90,.55)');
    gr.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    var tex = new T.CanvasTexture(cv);
    mat = new T.PointsMaterial({ size: size, map: tex, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0 });
    }
    var pos = new Float32Array(list.length * 3);
    list.forEach(function (l, i) { pos[i * 3] = l[0]; pos[i * 3 + 1] = l[1]; pos[i * 3 + 2] = l[2]; });
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    var pts = new T.Points(geo, mat);
    pts.visible = false;
    return pts;
  }

  // 房子的窗灯：地块每次重建后跟着重建
  function rebuildWinGlow() {
    if (!S.scene) return;
    if (S.winGlow) { S.scene.remove(S.winGlow); S.winGlow.geometry.dispose(); S.winGlow = null; }
    S.winGlow = buildGlow(S.winLights, 0.75, S.winGlowMat);
    if (S.winGlow) S.winGlowMat = S.winGlow.material;
    if (S.winGlow) { S.scene.add(S.winGlow); if (S.glow) { S.winGlow.material.opacity = S.glow.material.opacity * 0.9; S.winGlow.visible = S.glow.visible; } }
  }

  // 白天几只鸟在镇子上空绕圈
  function buildBirds() {
    var g = new T.Group();
    var shape = new T.BufferGeometry();
    shape.setAttribute('position', new T.Float32BufferAttribute([-0.16, 0.03, 0, 0, 0, 0.04, 0, 0, 0.04, 0.16, 0.03, 0, 0, 0, 0.04, 0, 0.012, -0.04], 3));
    shape.setIndex([0, 1, 5, 3, 5, 2]);
    shape.computeVertexNormals();
    var m = new T.MeshBasicMaterial({ color: 0x3b3a36, side: T.DoubleSide });
    for (var i = 0; i < 7; i++) {
      var b = new T.Mesh(shape, m);
      b.userData = { r: 4 + (i % 3) * 1.6, sp: 0.18 + (i % 4) * 0.03, ph: i * 0.9, h: 3.2 + (i % 2) * 0.6, cx: cellX(S.W * 0.62), cz: cellZ(S.H * 0.45) };
      g.add(b);
    }
    return g;
  }

  /* ---------------- 渲染循环 ---------------- */
  var raf = 0, lastT = 0;
  function ease(u) { return 1 - Math.pow(1 - u, 3); }
  function loop(ts) {
    raf = 0;
    if (!S.active || S.failed) return;
    qTick(ts);
    var t = ts / 1000;
    if (S.wxObj) { wxStep(Math.min(0.05, S.wxT ? t - S.wxT : 0.016), t); S.wxT = t; }
    if (S.fly) {
      var fu = Math.min(1, (ts - S.fly.t0) / S.fly.ms), fe = ease(fu), fa = S.fly.from, fb = S.fly.to;
      S.target.set(fa.x + (fb.x - fa.x) * fe, 0, fa.z + (fb.z - fa.z) * fe);
      S.dist = fa.dist + (fb.dist - fa.dist) * fe;
      if (fb.pitch != null) S.pitch = fa.pitch + (fb.pitch - fa.pitch) * fe;
      placeCam();
      if (fu >= 1) S.fly = null;
    }
    if (S.intro) {
      var u = Math.min(1, (ts - S.intro.t0) / S.intro.ms), e = ease(u), a = S.intro.from, b = S.intro.to;
      S.dist = a.dist + (b.dist - a.dist) * e;
      S.yaw = a.yaw + (b.yaw - a.yaw) * e;
      S.pitch = a.pitch + (b.pitch - a.pitch) * e;
      placeCam();
      if (u >= 1) S.intro = null;
    }
    if (S.glide) {
      var gdt = Math.min(0.05, lastT ? t - lastT : 0.016);
      S.target.x += S.glide.vx * gdt; S.target.z += S.glide.vz * gdt;
      var fr = Math.pow(0.05, gdt);          // 每秒速度剩 5%
      S.glide.vx *= fr; S.glide.vz *= fr;
      placeCam();
      if (Math.hypot(S.glide.vx, S.glide.vz) < S.dist * 0.02) S.glide = null;
    }
    var busy = S.touching || S.glide || S.fly || S.intro;
    if (busy) S.busyT = t;
    // 盖着全屏大页面（建筑页）时地图看不见：不画，省电
    var covered = !busy && document.querySelector('.modal.open > .sheet.bz-page');
    // 30 秒没动地图：每秒 20 帧够了（船、行人走得慢），手机少发热
    var gap = t - (S.busyT || 0) > 30 ? 1 / 20 : 1 / 32;
    if (!covered && (busy || t - lastT > gap)) {
      lastT = t;
      waveWater(t);
      if (!S.river) S.river = riverPath();
      S.boats.forEach(function (b, i) {
        var d = b.userData, fy = 0.3 + (d.s0 + t * d.speed) % (S.H - 0.6);
        // 中线第 i 个点在第 i 行的正中（fy = i + 0.5）
        var r = riverAt(S.river, fy - 0.5), r2 = riverAt(S.river, Math.min(S.H - 0.51, fy - 0.2));
        var x = r.x + d.lane * Math.max(0, r.w - 1) * 0.5;
        x = Math.max(r.lo + d.halfWidth, Math.min(r.hi - d.halfWidth, x));
        var ang = Math.atan2(r2.x - r.x, 0.3);
        b.position.set(x - S.W / 2, -0.08 + Math.sin(t * 2 + i) * 0.01, fy - S.H / 2);
        b.rotation.y = ang;
        // 快到两头时缩小消失，免得一下跳回去
        var e = Math.min(fy - 0.3, S.H - 0.3 - fy);
        // 船身四个角都得在水面上，压到岸、码头就慢慢隐去
        var sa = Math.sin(ang), ca = Math.cos(ang), ok = true;
        for (var u = -1; u <= 1; u += 2) for (var v = -1; v <= 1; v += 2) {
          var ox = u * d.halfWidth, oz = v * d.halfDepth;
          if (!wetAt(x + ox * ca + oz * sa, fy - ox * sa + oz * ca)) ok = false;
        }
        d.vis = Math.max(0, Math.min(1, (d.vis == null ? 1 : d.vis) + (ok ? 0.08 : -0.25)));
        b.scale.setScalar(Math.max(0.01, Math.min(1, e / 1.2) * d.vis));
      });
      if (S.birds && S.birds.visible) S.birds.children.forEach(function (b) {
        var d = b.userData, a = t * d.sp + d.ph;
        b.position.set(d.cx + Math.cos(a) * d.r, d.h + Math.sin(t * 1.3 + d.ph) * 0.15, d.cz + Math.sin(a) * d.r * 0.7);
        b.rotation.y = -a;
        b.scale.y = 0.6 + Math.abs(Math.sin(t * 9 + d.ph)) * 0.8;   // 扇翅膀
      });
      updateSmoke(t);
      updateWalkers(Math.min(0.1, t - (S.walkT || t))); S.walkT = t;
      if (S.markGroup) S.markGroup.children.forEach(function (m, i) {
        m.position.y = m.userData.y0 + Math.sin(t * 2.4 + i) * 0.05;
        m.rotation.y = t * 1.5;
      });
      if (S.bursts && S.bursts.length) {
        var now = performance.now();
        S.bursts = S.bursts.filter(function (g) {
          var age = (now - g.userData.t0) / 1000;
          if (age > 1.1) { S.scene.remove(g); g.children.forEach(function (m) { m.material.dispose(); }); return false; }
          g.children.forEach(function (m) {
            var v = m.userData.v;
            m.position.set(m.position.x + v.x / 32, m.position.y + v.y / 32, m.position.z + v.z / 32);
            v.y -= 9.8 / 32;
            if (m.position.y < 0.05) { m.position.y = 0.05; v.y *= -0.35; v.x *= 0.7; v.z *= 0.7; }
            m.rotation.x += 0.2; m.rotation.y += 0.15;
            m.material.opacity = Math.max(0, 1 - Math.max(0, age - 0.6) / 0.5);
          });
          return true;
        });
      }
      try { S.renderer.render(S.scene, S.cam); } catch (e) { mapError(e); return; }
      placeLabels();
    }
    raf = requestAnimationFrame(loop);
  }
  /* 地块按 CH×CH 格分片：哪片有变化（庄稼长了一截、有人盖房、挂牌……）只重建那片，不再整张图重建。
   * 窗灯、烟囱、标记、名牌、图钉这些也按片存，重建完再拼成全图的 */
  var CH = 8;
  function cellSig(p, now) {
    var st = '';
    if (p.crop && p.grow) {
      var left = Math.max(0, (p.readyAt || 0) - now), pc = 1 - left / p.grow;
      st = left <= 0 ? 3 : (pc > .6 ? 2 : (pc > .25 ? 1 : 0));
    }
    return p.x + ',' + p.y + ',' + p.owner + ',' + (p.kind || '') + ',' + (p.shop || p.crop || '') + ',' + (p.home ? 1 : 0) + ',' + st + ',' + (p.title || '') + ',' + (p.pending ? 1 : 0) + ',' + (p.forSale ? 1 : 0) + ',' + (p.bld || '') + ',' + (p.look || 0) + ',' + (p.shelfN ? 1 : 0) + ',' + ((p.work || []).some(function (j) { return j.readyAt <= now; }) ? 1 : 0) + ',' + (p.ranch && p.ranch.readyAt ? (p.ranch.readyAt <= now ? 2 : 1) : 0) + ',' + (p.ownerFg || '');
  }
  function chunkSig(x0, y0, x1, y1, now) {
    var s = [S.me || ''], ov = S.override;
    for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) {
      var c = cell(x, y); if (!c) continue;
      if (ov && c.pid != null && c.pid === ov.pid) s.push('ov:' + JSON.stringify(ov.as));
      if (c.owner) s.push(cellSig(c, now));
    }
    return s.join('|');
  }
  function rebuildPlots(force, limit, bounds) {
    if (S.fillingPlots && !limit) return false;
    if (!S.plotGroup) { S.plotGroup = new T.Group(); S.scene.add(S.plotGroup); S.plotMesh = S.plotGroup; S.chunks = {}; }
    var now = Date.now() - (S.skew || 0), changed = false, built = 0, more = false;
    chunks: for (var y0 = 0; y0 < S.H; y0 += CH) for (var x0 = 0; x0 < S.W; x0 += CH) {
      var x1 = Math.min(S.W, x0 + CH), y1 = Math.min(S.H, y0 + CH);
      if (bounds && (x1 <= bounds.left || x0 >= bounds.right || y1 <= bounds.top || y0 >= bounds.bottom)) continue;
      var key = x0 + ',' + y0, sig = chunkSig(x0, y0, x1, y1, now), ch = S.chunks[key];
      if (!force && ch && ch.sig === sig) continue;
      if (limit && built++ >= limit) { more = true; break chunks; }
      if (ch) {
        if (ch.mesh) { S.plotGroup.remove(ch.mesh); ch.mesh.children.forEach(model => model.dispose()); ch.mesh.geometry.dispose(); }
        ch.homeLabels.forEach(function (l) { l.el.remove(); });
      }
      S.winLights = []; S.chimneys = []; S.vacant = {}; S.bframes = {}; S.markers = []; S.homeLabels = [];
      var mesh = buildPlots(x0, y0, x1, y1);
      if (mesh) S.plotGroup.add(mesh);
      S.chunks[key] = { sig: sig, mesh: mesh, winLights: S.winLights, chimneys: S.chimneys, vacant: S.vacant, bframes: S.bframes, markers: S.markers, homeLabels: S.homeLabels };
      changed = true;
    }
    if (!changed && !limit) return true;
    // 各片拼回全图
    S.winLights = []; S.chimneys = []; S.vacant = {}; S.bframes = {}; S.markers = []; S.homeLabels = [];
    Object.keys(S.chunks).forEach(function (k) {
      var c = S.chunks[k];
      Array.prototype.push.apply(S.winLights, c.winLights); Array.prototype.push.apply(S.chimneys, c.chimneys);
      Array.prototype.push.apply(S.markers, c.markers); Array.prototype.push.apply(S.homeLabels, c.homeLabels);
      Object.assign(S.vacant, c.vacant); Object.assign(S.bframes, c.bframes);
    });
    rebuildWinGlow();
    rebuildSmoke();
    buildMarkers();
    if (S.renderer) S.renderer.shadowMap.needsUpdate = true;
    S.dirty = true; kick();
    return !more;
  }
  // 建筑的实景照：从门前斜 45° 拍一张（16:9 JPEG）。用主画布渲染一帧马上取图再画回原视角，看不到闪
  function snapshot(x, y, opt) {
    opt = opt || {};
    if (!S.renderer || !S.scene) return '';
    var c = cell(x, y) || {}, key = (c.ax != null ? c.ax : x) + ',' + (c.ay != null ? c.ay : y);
    var fr = S.bframes && S.bframes[key], bx = pbox(c.pw ? c : { x: x, y: y });
    if (!fr) {
      var fe = frontEdge(bx), sf = (fe && frameFor(bx, fe, 0.05)) || fieldFrame(bx);
      fr = Object.assign({ y: bx.top }, sf);
    }
    var size = Math.max(fr.w || 1, fr.d || 1, 0.9), dist = size * 1.25 + 1.0, pitch = opt.pitch || 0.55, yaw = fr.r + (opt.yaw == null ? 0.5 : opt.yaw);
    // 截的是画布中间 16:9 一块；按截出来那块的横向视角 52° 反推竖向视角（手机竖屏也一样构图）
    var aspect = S.vw / Math.max(1, S.vh), vf = 2 * Math.atan(Math.tan(26 * Math.PI / 180) / Math.min(aspect, 16 / 9)) * 180 / Math.PI;
    // 近裁剪面推到楼前：镜头和楼之间的东西（对面的房子、树）不挡画面
    var cam = new T.PerspectiveCamera(vf, aspect, Math.max(0.05, dist - size * 0.75 - 0.25), 200);
    var tx = fr.x, ty = (fr.y || 0) + 0.2, tz = fr.z;
    cam.position.set(tx + Math.sin(yaw) * dist * Math.cos(pitch), ty + dist * Math.sin(pitch), tz + Math.cos(yaw) * dist * Math.cos(pitch));
    cam.lookAt(tx, ty, tz);
    var selV = S.sel && S.sel.visible, mkV = S.markGroup && S.markGroup.visible; if (S.sel) S.sel.visible = false; if (S.markGroup) S.markGroup.visible = false;
    var url = '';
    try {
      S.renderer.render(S.scene, cam);
      var src = S.renderer.domElement, sw = src.width, sh = src.height, want = 16 / 9;
      var cw = sw / sh > want ? sh * want : sw, ch = cw / want;
      var out = document.createElement('canvas'); out.width = opt.w || 720; out.height = Math.round(out.width / want);
      out.getContext('2d').drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, out.width, out.height);
      url = out.toDataURL('image/jpeg', 0.86);
    } catch (e) { url = ''; }
    if (S.sel) S.sel.visible = selV; if (S.markGroup) S.markGroup.visible = mkV;
    S.renderer.render(S.scene, S.cam);
    return url;
  }
  var pvTimer = 0;
  function preview(x, y, as) {
    clearTimeout(pvTimer);
    if (!as) {
      // 离开盖房页面：稍等一下再还原（翻到下一步时会马上又设预览，免得来回重建）
      pvTimer = setTimeout(function () { if (S.override) { S.override = null; rebuildPlots(); } }, 120);
      return '';
    }
    var c = cell(x, y) || {};
    var nx = { pid: c.pid, as: Object.assign({ owner: S.me || '_pv', kind: 'shop', ownerFg: '#c2563a' }, as) };
    if (JSON.stringify(nx) !== JSON.stringify(S.override)) { S.override = nx; rebuildPlots(); }
    return snapshot(x, y);
  }
  function kick() { if (!raf && S.active && S.built && !S.failed) raf = requestAnimationFrame(loop); }

  function measure() {
    var r = S.el.getBoundingClientRect();
    S.vw = Math.max(1, r.width); S.vh = Math.max(1, r.height);
    // 顶栏、底栏挡住的高度（地名不放在那里）
    var stage = S.el.parentNode, top = stage && stage.querySelector('.hud-top'), dock = stage && stage.querySelector('.dock');
    var tr = top && top.getBoundingClientRect(), dr = dock && dock.getBoundingClientRect();
    S.hudTop = tr && tr.height ? Math.max(0, tr.bottom - r.top) : 0;
    S.hudBottom = dr && dr.height ? Math.max(0, r.bottom - dr.top) : 0;
    S.renderer.setSize(S.vw, S.vh, false);
    S.cam.aspect = S.vw / S.vh;
    S.cam.updateProjectionMatrix();
  }


  function mapError(err) {
    if (S.failed) return;
    S.failed = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (err) console.error('[3D 小镇]', err);
    if (S.opts.onError) S.opts.onError(S.loadPhase || '渲染', err ? (err.message || String(err)) : 'WebGL 上下文丢失');
  }
  /* 画质：默认往最高走。帧间隔超过 40ms 就降一档（像素比、阴影、树），稳住后再试着升回去。没有手动档位按钮。 */
  var QMAX = 3, QK = 'jzg-q3d';
  function qLoad() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(QK) || 'null'); } catch (e) {}
    o = o && typeof o.lv === 'number' ? o : { lv: 0 };
    if (o.tr != null) { o.lv = Math.max(0, o.tr - 1); o.cap = o.tr - 1; delete o.tr; qSave(o); }
    return o;
  }
  function qSave(o) { try { localStorage.setItem(QK, JSON.stringify(o)); } catch (e) {} }
  function qPR(lv) { var dpr = window.devicePixelRatio || 1; return Math.min(dpr, [1, 1.5, 2, 2][lv]); }
  function qApply(lv) {
    if (!S.renderer) return;
    S.q = lv;
    S.renderer.setPixelRatio(qPR(lv));
    var sh = lv >= 3;
    if (S.renderer.shadowMap.enabled !== sh) {
      S.renderer.shadowMap.enabled = sh;
      if (S.sun && S.mobile && sh) { S.sun.shadow.mapSize.set(1024, 1024); if (S.sun.shadow.map) { S.sun.shadow.map.dispose(); S.sun.shadow.map = null; } }
      if (S.scene) S.scene.traverse(function (o) { var m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(function (x) { x.needsUpdate = true; }); });
      S.renderer.shadowMap.needsUpdate = true;
    }
    if (S.vw) measure();
    S.dirty = true;
  }
  var QM = { t0: 0, n: 0, sum: 0, last: 0, trying: 0 };
  function qTick(ts) {
    if (!S.built || S.failed || S.fillingPlots || document.hidden) { QM.last = 0; return; }
    if (!QM.t0) { QM.t0 = ts + 5000; QM.last = 0; return; }
    if (ts < QM.t0) { QM.last = ts; return; }
    if (QM.last) { var dt = ts - QM.last; if (dt < 250) { QM.n++; QM.sum += dt; } }
    QM.last = ts;
    if (QM.n < 90) return;
    var avg = QM.sum / QM.n, st = S.qs;
    QM.avg = Math.round(avg * 10) / 10;
    QM.n = 0; QM.sum = 0;
    if (avg > 40 && S.q > 0) {
      st.lv = S.q - 1; st.cap = S.q - 1; delete st.tr; qSave(st); qApply(st.lv); QM.trying = 0; QM.t0 = ts + 3000; return;
    }
    if (QM.trying && ts - QM.trying > 8000) { st.lv = S.q; delete st.tr; qSave(st); QM.trying = 0; }
    var cap = st.cap != null ? st.cap : QMAX;
    if (!QM.trying && avg < 20 && S.q < Math.min(QMAX, cap)) {
      st.tr = S.q + 1; qSave(st); qApply(S.q + 1); QM.trying = ts; QM.t0 = ts + 2000;
    }
  }
  // 镜头飞到（区内坐标的）格子。town3d 里面自己用这个：Town3D.focus 被外面包了一层按整张图坐标算（见 index.html RegionView），
  // 里面再走 Town3D.focus 会把区内坐标当成整张图坐标，在不从 0,0 开始的区里落到区外、被当成「去别的区」又传送走
  function flyTo(x, y, dist) {
    S.intro = null; S.glide = null;
    S.fly = { t0: performance.now(), ms: 700, from: { x: S.target.x, z: S.target.z, dist: S.dist }, to: { x: cellX(x), z: cellZ(y), dist: dist || Math.min(S.dist, 8) } };
    kick();
  }
  var Town3D = {
    // 现在画的是哪个区（只读，排查用）
    region: function () { return S.data && S.data.cfg ? S.data.cfg.regionId || '' : ''; },
    // 查手机画质档位用（只读）：lv 当前档、avg 最近一轮平均帧间隔（毫秒）
    quality: function () { return { mobile: !!S.mobile, lv: S.q, manual: S.qs && typeof S.qs.manual === 'number' ? S.qs.manual : null, avg: QM.avg || 0, pr: S.renderer ? S.renderer.getPixelRatio() : 0, shadow: !!(S.renderer && S.renderer.shadowMap.enabled) }; },
    // 手动选档：'auto' 回到自动（手机按帧率、电脑最高），0~3 固定在那一档（记在本机）
    setQuality: function () {
      S.qs = { lv: S.mobile ? 0 : QMAX };
      delete S.qs.cap; delete S.qs.tr;
      qApply(S.qs.lv);
      kick();
      return Town3D.quality();
    },
    init: function (opts) {
      S.opts = opts; S.el = opts.el; S.loadPhase = 'WebGL 初始化';
      // 手机（尤其 iPhone）GPU/内存弱：关掉抗锯齿和阴影、像素比降到 1，否则 100×80 的大场景直接卡死或白屏
      S.mobile = !!((window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));
      // 传送：接手上一个 3D 的渲染器和画布（不丢 WebGL 上下文，编译好的着色器也接着用）
      var reuse = opts.reuse && opts.reuse.renderer;
      var cv = reuse ? reuse.domElement : document.createElement('canvas');
      cv.className = 't3-canvas';
      cv.addEventListener('webglcontextlost', function () { mapError(); });
      if (!reuse) S.el.appendChild(cv);
      S.labelBox = document.createElement('div');
      S.labelBox.className = 't3-labels';
      S.el.appendChild(S.labelBox);
      try {
        S.renderer = reuse || new T.WebGLRenderer({ canvas: cv, antialias: !S.mobile, alpha: true, powerPreference: S.mobile ? 'default' : 'high-performance' });
        // 不在每次编译着色器后同步查错：查错会逼浏览器当场等编译完，首次画雪、窗灯这类新材质时卡一两秒
        if (S.renderer.debug && !/[?&]glcheck=1/.test(location.search)) S.renderer.debug.checkShaderErrors = false;
      } catch (e) { if (!reuse) cv.remove(); S.labelBox.remove(); mapError(e); return false; }
      // 电脑从最高档开，手机从上次稳住的档开（没有记录就从最低档往上试）。帧率不够会自动降。
      S.qs = qLoad();
      if (!S.mobile) S.qs.lv = S.qs.cap != null ? Math.min(QMAX, S.qs.cap) : QMAX;
      S.q = S.qs.lv;
      S.renderer.setPixelRatio(qPR(S.q));
      S.renderer.shadowMap.enabled = S.q >= 3;
      S.renderer.shadowMap.type = T.PCFSoftShadowMap;
      // 太阳和阴影范围是固定的：阴影图只在地图变了的时候重算（盖房、拆房、换外观），不再每帧重算一遍整张图
      S.renderer.shadowMap.autoUpdate = false;
      S.renderer.shadowMap.needsUpdate = true;
      if (T.SRGBColorSpace) S.renderer.outputColorSpace = T.SRGBColorSpace;
      S.scene = new T.Scene();
      S.scene.fog = new T.Fog(0xdde5dc, 40, 120);
      S.cam = new T.PerspectiveCamera(38, 1, 0.1, 260);
      // 光：暖色天光 + 西南方向的太阳，投柔和阴影
      S.hemi = new T.HemisphereLight(0xfff6e2, 0xa89c7e, 1.1);
      S.scene.add(S.hemi);
      var sun = new T.DirectionalLight(0xfff0d6, 1.35);
      S.sun = sun;
      sun.position.set(-14, 24, 12);
      sun.castShadow = true;
      sun.shadow.mapSize.set(S.mobile ? 1024 : 2048, S.mobile ? 1024 : 2048);
      var sc = sun.shadow.camera;
      sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 1; sc.far = 80;
      sun.shadow.bias = -0.0008;
      sun.shadow.normalBias = 0.02;
      S.scene.add(sun);
      S.mat = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
      S.sel = buildSel();
      S.scene.add(S.sel);
      bindGestures(cv);
      if (models && models.onTextureLoad) {
        S.unsubTex = models.onTextureLoad(function () {
          if (!S.active || S.failed) return;
          S.dirty = true;
          S.busyT = performance.now() / 1000;
          kick();
        });
      }
      // 尺寸一变画布就被清空：马上补画一帧，不等下一轮（手机上往下拉、地址栏伸缩时不闪白）
      if (window.ResizeObserver) (S.ro = new ResizeObserver(function () { measure(); placeCam(); if (S.active && S.built && !S.failed) { try { S.dirty = true; S.renderer.render(S.scene, S.cam); placeLabels(); } catch (e) {} } kick(); })).observe(S.el);
      return true;
    },
    setWorld: function (d, me) {
      if (!d || !d.plots || !S.renderer) return;
      S.data = d; S.plots = d.plots; S.me = me || '';
      S.W = d.cfg.w; S.H = d.cfg.h;
      S.skew = d.now ? Date.now() - d.now : 0;
      if (S.failed) return;
      if (S.built) {
        if (S.fillingPlots) return; // 后台建模会读最新数据，避免轮询触发一次整图重建。
        try { rebuildPlots(); } catch (e) { mapError(e); return; }
        S.dirty = true;
        kick();
        return;
      }
      if (S.starting) return;
      S.starting = true;
      var row = 0, column = 0, phase = 0, detailJobs = null, initialCamera;
      var hm = (S.data.cfg || {}).home || [57, 24];   // 这个区开场先看哪儿（区内坐标）
      var startX = Math.min(S.W - 1, Math.max(0, hm[0])), startY = Math.min(S.H - 1, Math.max(0, hm[1]));
      var firstArea = { left: startX - 16, right: startX + 16, top: startY - 12, bottom: startY + 18 };
      function progress(label) {
        if (S.loadPhase === label) return;
        S.loadPhase = label;
        if (S.opts.onProgress) S.opts.onProgress(label);
      }
      function buildNext() {
        if (S.failed) return;
        try {
          var t0 = performance.now(), steps = 0, budget = S.mobile ? 10 : 16;
          if (phase === 0) {
            progress('道路布局');
            buildWarp();
            S.staticGroup = new T.Group();
            S.scene.add(S.staticGroup);
            phase++;
          } else if (phase === 1) {
            progress('地面建模');
            do {
              var batch = new Batch(), end = Math.min(S.H, row + 8);
              buildStatic(batch, row, end, column, Math.min(S.W, column + 16));
              models.attach(S.staticGroup, batch);
              if (batch.p.length) S.staticGroup.add(batch.mesh(S.mat));
              column += 16;
              if (column >= S.W) { column = 0; row = end; }
            } while (row < S.H && ++steps < 12 && performance.now() - t0 < budget);
            if (row >= S.H) phase++;
          } else if (phase === 2) {
            progress('街道与地标建模');
            if (!detailJobs) { detailJobs = []; buildStaticDetails(null, function (job) { detailJobs.push(job); }); }
            do {
              var details = new Batch();
              if (detailJobs.length) detailJobs.shift()(details);
              models.attach(S.staticGroup, details);
              if (details.p.length) S.staticGroup.add(spatialMesh(details.mesh(S.mat), 12));
            } while (detailJobs.length && ++steps < 12 && performance.now() - t0 < budget);
            if (!detailJobs.length) {
              S.water = buildWater();
              S.scene.add(S.water);
              phase++;
            }
          } else if (phase === 3) {
            progress('地块建模');
            if (rebuildPlots(false, S.mobile ? 3 : 6, firstArea)) phase++;
          } else {
            finish();
            return;
          }
          setTimeout(buildNext, 0);
        } catch (e) { mapError(e); }
      }
      function finish() {
        progress('3D 首帧');
        daylight();
        S.dayTimer = setInterval(daylight, 60000);
        buildLabels();
        measure();
        S.dist = fitDist();
        // 先在近景绘制可交互的古街，再分批加上远山和装饰。
        S.target.set(cellX(startX), 0, cellZ(startY));
        placeCam();
        initialCamera = { x: S.target.x, z: S.target.z, dist: S.dist, yaw: S.yaw, pitch: S.pitch };
        function reveal() {
          if (S.failed) return;
          S.renderer.render(S.scene, S.cam);
          if (S.failed) return;
          S.built = true;
          S.fillingPlots = true;
          S.dirty = true;
          S.loadPhase = '3D 渲染';
          if (S.opts.onReady) S.opts.onReady();
          kick();
          // 留出一次绘制机会，确保首帧和加载遮罩先更新。
          requestAnimationFrame(function () {
            requestAnimationFrame(function () { setTimeout(fillNextPlot, 0); });
          });
        }
        if (models && models.whenTexturesReady) models.whenTexturesReady(reveal, 2500);
        else reveal();
      }
      function fillNextPlot() {
        if (S.failed) return;
        S.loadPhase = '补齐远处地块';
        try {
          if (!rebuildPlots(false, S.mobile ? 3 : 6)) {
            setTimeout(fillNextPlot, 0);
            return;
          }
          S.fillingPlots = false;
          setTimeout(addTerrain, 0);
        } catch (e) {
          mapError(e);
        }
      }
      function addTerrain() {
        if (S.failed) return;
        S.loadPhase = '远山建模';
        try {
          var dem = buildTerrain();
          if (dem) S.scene.add(dem);
          S.renderer.shadowMap.needsUpdate = true;
          setTimeout(addDetails, 0);
        } catch (e) { if (S.opts.onDetailError) S.opts.onDetailError(S.loadPhase, e); }
      }
      function addDetails() {
        if (S.failed) return;
        S.loadPhase = '景观动画';
        try {
          S.boats = buildBoats();
          S.boats.forEach(function (b) { S.scene.add(b); });
          S.glow = buildGlow();
          if (S.glow) S.scene.add(S.glow);
          S.walkers = buildWalkers();
          if (S.walkers) S.scene.add(S.walkers);
          S.birds = buildBirds();
          S.scene.add(S.birds);
          daylight();
          var seen = false;
          try { seen = localStorage.getItem('jzg-intro') === '1'; localStorage.setItem('jzg-intro', '1'); } catch (e) {}
          var from = initialCamera;
          if (!seen && !S.fly && !S.glide && S.selX < 0 && from.x === S.target.x && from.z === S.target.z
              && from.dist === S.dist && from.yaw === S.yaw && from.pitch === S.pitch) {
            var wide = { dist: from.dist * 2.1, yaw: from.yaw - 0.7, pitch: 1.3 };
            S.intro = { t0: performance.now(), ms: 1800, from: wide, to: from };
            S.dist = wide.dist; S.yaw = wide.yaw; S.pitch = wide.pitch;
            placeCam();
          }
        } catch (e) { if (S.opts.onDetailError) S.opts.onDetailError(S.loadPhase, e); }
        S.loadPhase = '3D 渲染';
      }
      setTimeout(buildNext, 0);
    },
    tick: function () {
      // 庄稼按时间长大：每 5 秒看一次有没有哪片该换样子
      if (!S.built || S.fillingPlots || S.failed || !S.plotGroup) return;
      var t = Date.now();
      if (t - (S.lastTick || 0) < 5000) return;
      S.lastTick = t;
      rebuildPlots();
    },
    select: function (x, y) { select(x, y); },
    snapshot: function (x, y, opt) { return snapshot(x, y, opt); },
    preview: function (x, y, as) { return preview(x, y, as); },
    // 没人买的地上画了什么：'shop' 古街老铺、'farm' 农家小院、'' 空地
    vacantAt: function (x, y) { var c = cell(x, y) || {}; return (S.vacant || {})[(c.ax != null ? c.ax : x) + ',' + (c.ay != null ? c.ay : y)] || ''; },
    clear: function () { select(-1, -1); },
    zoom: function (f) { S.glide = null; zoomAt(f, S.vw / 2, S.vh / 2); },
    // 镜头平滑飞到某格
    focus: function (x, y, dist) { flyTo(x, y, dist); },
    // 「我家」：每按一次轮到下一块自己的地（家排第一）
    focusMine: function () {
      var mine = (S.plots || []).filter(function (p) { return p.owner && p.owner === S.me; });
      if (!mine.length) return false;
      mine.sort(function (a, b) { return (b.home ? 1 : 0) - (a.home ? 1 : 0) || (a.y - b.y) || (a.x - b.x); });
      S.mineIdx = ((S.mineIdx == null ? -1 : S.mineIdx) + 1) % mine.length;
      var p = mine[S.mineIdx];
      flyTo(p.x, p.y);
      select(p.x, p.y);
      return p;
    },
    // 格子在屏幕上的位置（飘字用）
    screenOf: function (x, y) {
      var q = cc(x, y);
      _p.set(q[0], groundY(x, y) + 0.6, q[1]).project(S.cam);
      return { x: (_p.x + 1) / 2 * S.vw, y: (1 - _p.y) / 2 * S.vh };
    },
    // 操作反馈：一团小方块从地块上蹦出来
    burst: function (x, y, kind) {
      var colors = { gold: [0xf2c94c, 0xffe08a, 0xd9a944], build: [0xd9cfb4, 0xb5a684, 0x4f5961], plant: [0x87ad62, 0x6f9a57, 0xb9946a], buy: [0xff6b5b, 0xf2c94c, 0xffffff] }[kind] || [0xffffff];
      var q0 = cc(x, y), g = new T.Group(), X = q0[0], Y = groundY(x, y) + 0.2, Z = q0[1];
      for (var i = 0; i < 18; i++) {
        var m = new T.Mesh(geoBox(), new T.MeshLambertMaterial({ color: colors[i % colors.length], transparent: true }));
        m.scale.setScalar(0.06 + Math.random() * 0.05);
        m.position.set(X, Y, Z);
        var a = Math.random() * Math.PI * 2, sp = 0.8 + Math.random() * 1.2;
        m.userData.v = new T.Vector3(Math.cos(a) * sp, 2.2 + Math.random() * 1.6, Math.sin(a) * sp);
        g.add(m);
      }
      g.userData.t0 = performance.now();
      S.scene.add(g);
      (S.bursts || (S.bursts = [])).push(g);
      kick();
    },
    // 视角：0 斜看（默认）、1 俯视（看全局、找地）、2 街景（低头看街面和房子）
    VIEWS: ['斜看', '俯视', '街景'],
    setView: function (i) {
      var v = [{ pitch: 0.95, k: 1 }, { pitch: 1.3, k: 1.35 }, { pitch: 0.5, k: 0.45 }][i] || { pitch: 0.95, k: 1 };
      S.glide = null; S.intro = null;
      S.fly = { t0: performance.now(), ms: 700, from: { x: S.target.x, z: S.target.z, dist: S.dist, pitch: S.pitch },
        to: { x: S.target.x, z: S.target.z, dist: Math.max(4, Math.min(80, fitDist() * v.k)), pitch: v.pitch } };
      kick();
    },
    resize: function () { if (S.renderer) { measure(); placeCam(); kick(); } },
    setActive: function (on) { S.active = !!on; if (on) kick(); },
    // 传送用：拆掉这个 3D（停循环、停定时器、放掉场景的网格材质、删文字层）。keep：渲染器和画布留给下一个 3D 接着用
    destroy: function (keep) {
      S.failed = true; S.active = false;          // 先挂上 failed：还在排队的建模任务、上下文丢失回调都不再动
      if (raf) cancelAnimationFrame(raf); raf = 0;
      if (S.dayTimer) clearInterval(S.dayTimer);
      if (S.unsubTex) { S.unsubTex(); S.unsubTex = null; }
      if (S.ro) S.ro.disconnect();
      try {
        if (S.scene?.environment) S.scene.environment.dispose();
        if (S.scene) S.scene.traverse(function (o) {
          if (o.shadow && o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; }   // 太阳的阴影贴图
          if (o.isInstancedMesh) o.dispose();
          if (o.geometry && !(keep && o.geometry.userData.mapModel)) o.geometry.dispose();
          // 渲染器留给下一个 3D 时材质不放：放了 three 会把着色器程序也删掉，新的 3D 又得从头编译（手机上要好几百毫秒）
          var m = o.material; if (m && !keep) (Array.isArray(m) ? m : [m]).forEach(function (x) { if (x.map) x.map.dispose(); x.dispose(); });
        });
      } catch (e) {}
      var r = S.renderer;
      if (keep && r) { try { r.renderLists.dispose(); r.setRenderTarget(null); } catch (e) {} }
      else {
        try { if (r) { r.dispose(); r.forceContextLoss(); } } catch (e) {}
        if (r && r.domElement) r.domElement.remove();
      }
      if (S.labelBox) S.labelBox.remove();
      S.scene = null; S.renderer = null; S.data = null; S.plots = [];
      return keep && r ? { renderer: r } : null;
    }
  };
  function myCenter() {
    var sx = 0, sz = 0, n = 0;
    (S.plots || []).forEach(function (p) { if (p.owner && p.owner === S.me) { sx += cellX(p.x); sz += cellZ(p.y); n++; } });
    return n ? { x: sx / n, z: sz / n } : null;
  }

  Town3D._s = S;   // 调试用：截图脚本里摆相机
  Town3D.setHour = function (h) { S.forceHour = h; daylight(); kick(); };
  // 天气：sun / cloud / rain / snow；变了才重建粒子、重算光照
  Town3D.setWeather = function (k, lock) {
    if (lock != null) S.wxLock = !!lock;            // 调试、截图用：锁住后服务器的天气不再覆盖
    else if (S.wxLock) return;
    if (!S.renderer || S.wx === k || !window.JZGMapLighting.supportsWeather(k)) return;
    S.wx = k; wxBuild(k); daylight(); kick();
  };
  // 调试 / 截图用：把镜头放到某格，指定远近和俯仰
  Town3D.view = function (x, y, dist, pitch, yaw) {
    S.target.set(cellX(x), 0, cellZ(y)); if (dist) S.dist = dist; if (pitch != null) S.pitch = pitch; if (yaw != null) S.yaw = yaw;
    placeCam(); S.dirty = true; kick();
  };
  window.Town3D = Town3D;
})();
