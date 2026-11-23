/* 荆紫关 V3 · 商会战争高精度低多边形 3D 建模库（精修版）
 * 对齐主城镇 town3d.js 的国风工艺：
 *   - 曲面飞檐黛瓦屋顶（弧形坡面 + 翘角 + 正脊 + 鸱吻）
 *   - 阶梯马头墙、红柱白墙、外廊木栏杆、木格窗、红灯笼、金字匾额
 *   - 精修 4 兵种与军旗（红缨长枪、披甲战马、弯弓羽箭、铁箍辐条攻城车、燕尾帅旗）
 * 同时支持浏览器 Three.js 与 Node.js 导出标准 .glb 文件。
 */
(function (root) {
  'use strict';

  var PAL = {
    stone: 0xbab2a0,
    stoneLight: 0xd0c9b8,
    stoneDark: 0x8b8373,
    brick: 0x99958c,
    wall: 0xf4ede0,
    wallWarm: 0xeadcc0,
    plaster: 0xe8dfd0,
    tile: 0x56616b,
    tileDark: 0x3e4750,
    tileBlue: 0x3d5c73,
    ridge: 0x2c343c,
    wood: 0x855638,
    woodDark: 0x573722,
    woodLight: 0xb88d60,
    pillarRed: 0xa63a28,
    doorRed: 0x8f2d1e,
    lantern: 0xe0422f,
    straw: 0xd9bb6c,
    tent: 0xf2e9d6,
    tentStripe: 0xd4c5a5,
    iron: 0x454c54,
    steel: 0xc2ccd6,
    gold: 0xdfa93a,
    tassel: 0xd93829,
    fire: 0xf26422,
    fireGlow: 0xfac23c,
    skin: 0xe6ba95,
    horse1: 0x73482d,
    horse2: 0x4a3020,
    horseMane: 0x2a1b12,
    leaf1: 0x5d8a4e,
    leaf2: 0x74a058,
    pine: 0x4c7852,
    dirt: 0xc8b691,
    plaza: 0xc4bca8
  };

  function tint(hex, k) {
    var r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 255) * k)));
    var g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 255) * k)));
    var b = Math.max(0, Math.min(255, Math.round((hex & 255) * k)));
    return (r << 16) | (g << 8) | b;
  }

  function MeshBuilder() {
    this.pos = [];
    this.nor = [];
    this.col = [];
  }

  // glTF and Three.js both store vertex colors in linear space.
  var LINEAR_CHANNEL = Array.from({ length: 256 }, function (_, index) {
    var srgb = index / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });

  MeshBuilder.prototype.pushTri = function (ax, ay, az, bx, by, bz, cx, cy, cz, hex) {
    var ux = bx - ax, uy = by - ay, uz = bz - az;
    var vx = cx - ax, vy = cy - ay, vz = cz - az;
    var nx = uy * vz - uz * vy;
    var ny = uz * vx - ux * vz;
    var nz = ux * vy - uy * vx;
    var len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    var r = LINEAR_CHANNEL[(hex >> 16) & 255];
    var g = LINEAR_CHANNEL[(hex >> 8) & 255];
    var b = LINEAR_CHANNEL[hex & 255];
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.col.push(r, g, b, r, g, b, r, g, b);
  };

  MeshBuilder.prototype.pushQuad = function (a, b, c, d, hex) {
    this.pushTri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], hex);
    this.pushTri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], hex);
  };

  function rotY(p, x, y, z, ry) {
    if (!ry) return [p[0] + x, p[1] + y, p[2] + z];
    var c = Math.cos(ry), s = Math.sin(ry);
    return [p[0] * c + p[2] * s + x, p[1] + y, -p[0] * s + p[2] * c + z];
  }

  MeshBuilder.prototype.box = function (x, y, z, w, h, d, hex, ry) {
    var hw = w / 2, hd = d / 2;
    var pts = [
      [-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd],
      [-hw, h, -hd], [hw, h, -hd], [hw, h, hd], [-hw, h, hd]
    ].map(function (p) { return rotY(p, x, y, z, ry); });
    this.pushQuad(pts[4], pts[7], pts[6], pts[5], tint(hex, 1.05));
    this.pushQuad(pts[0], pts[1], pts[2], pts[3], tint(hex, 0.74));
    this.pushQuad(pts[3], pts[2], pts[6], pts[7], hex);
    this.pushQuad(pts[1], pts[0], pts[4], pts[5], tint(hex, 0.88));
    this.pushQuad(pts[2], pts[1], pts[5], pts[6], tint(hex, 0.94));
    this.pushQuad(pts[0], pts[3], pts[7], pts[4], tint(hex, 0.90));
  };

  MeshBuilder.prototype.tiltedBox = function (x, y, z, w, h, d, hex, rx, ry, rz) {
    var hw = w / 2, hh = h / 2, hd = d / 2;
    var cx = Math.cos(rx || 0), sx = Math.sin(rx || 0);
    var cy = Math.cos(ry || 0), sy = Math.sin(ry || 0);
    var cz = Math.cos(rz || 0), sz = Math.sin(rz || 0);
    function xf(p) {
      var x0 = p[0], y0 = p[1], z0 = p[2];
      var x1 = x0 * cz - y0 * sz, y1 = x0 * sz + y0 * cz, z1 = z0;
      var x2 = x1, y2 = y1 * cx - z1 * sx, z2 = y1 * sx + z1 * cx;
      var x3 = x2 * cy + z2 * sy, y3 = y2, z3 = -x2 * sy + z2 * cy;
      return [x3 + x, y3 + y, z3 + z];
    }
    var pts = [
      [-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd],
      [-hw, hh, -hd], [hw, hh, -hd], [hw, hh, hd], [-hw, hh, hd]
    ].map(xf);
    this.pushQuad(pts[4], pts[7], pts[6], pts[5], tint(hex, 1.05));
    this.pushQuad(pts[0], pts[1], pts[2], pts[3], tint(hex, 0.76));
    this.pushQuad(pts[3], pts[2], pts[6], pts[7], hex);
    this.pushQuad(pts[1], pts[0], pts[4], pts[5], tint(hex, 0.89));
    this.pushQuad(pts[2], pts[1], pts[5], pts[6], tint(hex, 0.95));
    this.pushQuad(pts[0], pts[3], pts[7], pts[4], tint(hex, 0.90));
  };

  MeshBuilder.prototype.frustum = function (x, y, z, rBot, rTop, h, segs, hex) {
    segs = segs || 8;
    for (var i = 0; i < segs; i++) {
      var a0 = (i / segs) * Math.PI * 2;
      var a1 = ((i + 1) / segs) * Math.PI * 2;
      var c0 = Math.cos(a0), s0 = Math.sin(a0);
      var c1 = Math.cos(a1), s1 = Math.sin(a1);
      var b0 = [x + c0 * rBot, y, z + s0 * rBot];
      var b1 = [x + c1 * rBot, y, z + s1 * rBot];
      var t0 = [x + c0 * rTop, y + h, z + s0 * rTop];
      var t1 = [x + c1 * rTop, y + h, z + s1 * rTop];
      if (rTop > 0.001) {
        this.pushQuad(b0, b1, t1, t0, hex);
        this.pushTri(x, y + h, z, t1[0], t1[1], t1[2], t0[0], t0[1], t0[2], tint(hex, 1.07));
      } else {
        this.pushTri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], x, y + h, z, hex);
      }
      if (rBot > 0.001) {
        this.pushTri(x, y, z, b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], tint(hex, 0.74));
      }
    }
  };

  /* 曲面飞檐黛瓦屋顶（对齐 town3d.js 弧面曲坡 + 翘角 + 正脊鸱吻） */
  MeshBuilder.prototype.curvedRoof = function (x, y, z, w, d, rise, hex, ry, lift) {
    var lf = lift == null ? rise * 0.30 : lift;
    var hw = w / 2, hd = d / 2, N = 4;
    var rw = Math.max(0.05, hw - hd * 0.36);

    function slopeY(u) {
      // u = 0 在屋脊，u = 1 在檐口，呈中式反宇凹曲面并在檐口微微上翘
      return rise * (1 - Math.pow(u, 1.28)) + lf * Math.pow(u, 5.0);
    }

    // 分段生成前后凹曲瓦坡 + 左右山坡
    for (var i = 0; i < N; i++) {
      var u0 = i / N, u1 = (i + 1) / N;
      var y0 = slopeY(u0), y1 = slopeY(u1);
      var z0 = u0 * hd, z1 = u1 * hd;
      var x0 = rw + (hw - rw) * u0, x1 = rw + (hw - rw) * u1;
      var shadeF = tint(hex, 1.02 - i * 0.03);
      var shadeB = tint(hex, 0.91 - i * 0.025);
      var shadeS = tint(hex, 0.86 - i * 0.02);

      // 前坡 (+Z)
      var f0 = rotY([-x0, y0, z0], x, y, z, ry);
      var f1 = rotY([x0, y0, z0], x, y, z, ry);
      var f2 = rotY([x1, y1, z1], x, y, z, ry);
      var f3 = rotY([-x1, y1, z1], x, y, z, ry);
      this.pushQuad(f3, f2, f1, f0, shadeF);

      // 后坡 (-Z)
      var b0 = rotY([x0, y0, -z0], x, y, z, ry);
      var b1 = rotY([-x0, y0, -z0], x, y, z, ry);
      var b2 = rotY([-x1, y1, -z1], x, y, z, ry);
      var b3 = rotY([x1, y1, -z1], x, y, z, ry);
      this.pushQuad(b3, b2, b1, b0, shadeB);

      // 右山坡 (+X)
      var r0 = rotY([x0, y0, z0], x, y, z, ry);
      var r1 = rotY([x0, y0, -z0], x, y, z, ry);
      var r2 = rotY([x1, y1, -z1], x, y, z, ry);
      var r3 = rotY([x1, y1, z1], x, y, z, ry);
      this.pushQuad(r3, r2, r1, r0, tint(shadeS, 1.05));

      // 左山坡 (-X)
      var l0 = rotY([-x0, y0, -z0], x, y, z, ry);
      var l1 = rotY([-x0, y0, z0], x, y, z, ry);
      var l2 = rotY([-x1, y1, z1], x, y, z, ry);
      var l3 = rotY([-x1, y1, -z1], x, y, z, ry);
      this.pushQuad(l3, l2, l1, l0, shadeS);
    }

    // 檐底暗木衬板（消除中空感）
    this.box(x, y - 0.06, z, w * 0.94, 0.08, d * 0.94, PAL.woodDark, ry);
    // 正脊与两端翘起鸱吻
    var rc = tint(hex, 0.58);
    this.box(x, y + rise - 0.02, z, rw * 2 + 0.14, 0.11, 0.11, rc, ry);
    var pL = rotY([-rw - 0.04, rise + 0.02, 0], x, y, z, ry);
    var pR = rotY([rw + 0.04, rise + 0.02, 0], x, y, z, ry);
    this.box(pL[0], pL[1], pL[2], 0.10, 0.18, 0.12, rc, ry);
    this.box(pR[0], pR[1], pR[2], 0.10, 0.18, 0.12, rc, ry);
    // 四角飞檐翘角瓦头
    if (w > 1.2) {
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
        var cp = rotY([s[0] * (hw + 0.04), lf + 0.02, s[1] * (hd + 0.04)], x, y, z, ry);
        this.box(cp[0], cp[1], cp[2], 0.16, 0.08, 0.16, rc, (ry || 0) + 0.785);
      }, this);
    }
  };

  /* 阶梯马头墙（对齐 town3d.js horseWall） */
  MeshBuilder.prototype.horseWall = function (x, y, z, d, h, ry, steps) {
    steps = steps || 2;
    this.box(x, y, z, 0.12, h, d + 0.08, PAL.plaster, ry);
    for (var k = 0; k < steps; k++) {
      var dd = (d + 0.08) * (1 - k * 0.30);
      var top = y + h + 0.16 * (k + 1);
      this.box(x, y + h + 0.16 * k, z, 0.12, 0.16, dd, PAL.plaster, ry);
      this.box(x, top, z, 0.18, 0.06, dd + 0.06, PAL.tileDark, ry);
    }
  };

  /* 燕尾战旗（金顶 + 红缨 + 三段飘扬旗面） */
  MeshBuilder.prototype.flag = function (x, y, z, poleH, factionHex, scale) {
    var sc = scale || 1;
    this.frustum(x, y, z, 0.065 * sc, 0.045 * sc, poleH, 6, PAL.woodDark);
    this.frustum(x, y + poleH, z, 0.12 * sc, 0.02 * sc, 0.18 * sc, 6, PAL.gold);
    // 杆顶红缨
    this.frustum(x, y + poleH - 0.22 * sc, z, 0.11 * sc, 0.05 * sc, 0.22 * sc, 6, PAL.tassel);
    // 飘扬燕尾旗面
    var fh = 0.78 * sc, fw = 1.25 * sc, fy = y + poleH - fh - 0.12 * sc;
    this.box(x + fw * 0.05, fy, z, 0.10 * sc, fh, 0.09 * sc, PAL.gold, 0);
    this.box(x + fw * 0.32, fy + 0.02 * sc, z + 0.03 * sc, fw * 0.52, fh, 0.07 * sc, factionHex, 0.10);
    this.box(x + fw * 0.76, fy + 0.18 * sc, z - 0.06 * sc, fw * 0.42, fh * 0.34, 0.06 * sc, tint(factionHex, 0.92), -0.14);
    this.box(x + fw * 0.76, fy - 0.02 * sc, z - 0.06 * sc, fw * 0.42, fh * 0.34, 0.06 * sc, tint(factionHex, 0.88), -0.14);
  };

  /* 精修古镇民房（白墙黛瓦 + 飞檐 + 马头墙 + 木门窗 + 红灯笼） */
  MeshBuilder.prototype.house = function (x, y, z, w, d, h, ry, style) {
    var wallC = style === 1 ? PAL.wallWarm : (style === 2 ? PAL.plaster : PAL.wall);
    var roofC = style === 1 ? PAL.tileDark : (style === 2 ? PAL.tileBlue : PAL.tile);
    // 石台基
    this.box(x, y, z, w + 0.12, 0.10, d + 0.12, PAL.stone, ry);
    // 墙体与飞檐屋顶
    this.box(x, y + 0.10, z, w, h, d, wallC, ry);
    this.curvedRoof(x, y + 0.10 + h, z, w + 0.30, d + 0.32, h * 0.58, roofC, ry);
    // 两侧马头墙
    var lp = rotY([-w / 2 - 0.04, 0, 0], x, y + 0.10, z, ry);
    var rp = rotY([w / 2 + 0.04, 0, 0], x, y + 0.10, z, ry);
    this.horseWall(lp[0], lp[1], lp[2], d, h * 0.92, ry, 2);
    this.horseWall(rp[0], rp[1], rp[2], d, h * 0.92, ry, 2);
    // 木门、木格窗与红灯笼
    var dp = rotY([0, 0, d / 2 + 0.03], x, y + 0.10, z, ry);
    this.box(dp[0], dp[1], dp[2], w * 0.28, h * 0.66, 0.08, PAL.woodDark, ry);
    var plq = rotY([0, h * 0.72, d / 2 + 0.05], x, y + 0.10, z, ry);
    this.box(plq[0], plq[1], plq[2], w * 0.38, 0.12, 0.05, PAL.gold, ry);
    [-0.32, 0.32].forEach(function (sx) {
      var wp = rotY([w * sx, h * 0.36, d / 2 + 0.03], x, y + 0.10, z, ry);
      this.box(wp[0], wp[1], wp[2], w * 0.18, h * 0.30, 0.06, PAL.wood, ry);
    }, this);
    var lan = rotY([w * 0.22, h * 0.68, d / 2 + 0.14], x, y + 0.10, z, ry);
    this.frustum(lan[0], lan[1], lan[2], 0.09, 0.09, 0.16, 6, PAL.lantern);
  };

  /* 城墙段（斜坡城基 + 墙身 + 内马道 + 女墙垛口） */
  MeshBuilder.prototype.wallSeg = function (x, y, z, len, h, thick, ry) {
    this.box(x, y, z, len + 0.12, h * 0.28, thick + 0.20, PAL.stoneDark, ry);
    this.box(x, y + h * 0.28, z, len, h * 0.72, thick, PAL.stone, ry);
    // 顶面青砖马道
    this.box(x, y + h, z, len, 0.06, thick * 0.82, PAL.brick, ry);
    // 外沿女墙与箭垛
    var count = Math.max(3, Math.floor(len / 0.58));
    var step = len / count;
    for (var i = 0; i < count; i++) {
      var lx = -len / 2 + step * (i + 0.5);
      var pOut = rotY([lx, 0, thick * 0.38], x, y + h, z, ry);
      this.box(pOut[0], pOut[1], pOut[2], step * 0.56, 0.34, thick * 0.24, PAL.stoneLight, ry);
      // 垛口压顶石
      this.box(pOut[0], pOut[1] + 0.34, pOut[2], step * 0.62, 0.06, thick * 0.28, PAL.stone, ry);
    }
  };

  /* 双层飞檐角楼 / 箭楼 */
  MeshBuilder.prototype.watchTower = function (x, y, z, size, h, ry, roofHex) {
    this.box(x, y, z, size + 0.14, h * 0.26, size + 0.14, PAL.stoneDark, ry);
    this.box(x, y + h * 0.26, z, size, h * 0.74, size, PAL.stone, ry);
    // 木构箭楼体 + 红柱 + 外廊
    this.box(x, y + h, z, size * 0.84, h * 0.44, size * 0.84, PAL.wallWarm, ry);
    [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]].forEach(function (c) {
      var p = rotY([c[0] * size, 0, c[1] * size], x, y + h, z, ry);
      this.frustum(p[0], p[1], p[2], 0.06, 0.06, h * 0.46, 6, PAL.pillarRed);
    }, this);
    this.curvedRoof(x, y + h * 1.44, z, size * 1.38, size * 1.38, h * 0.42, roofHex || PAL.tileDark, ry);
  };

  /* 双层低多边形松树 */
  MeshBuilder.prototype.tree = function (x, y, z, sc) {
    sc = sc || 1;
    this.frustum(x, y, z, 0.11 * sc, 0.07 * sc, 0.56 * sc, 5, PAL.woodDark);
    this.frustum(x, y + 0.44 * sc, z, 0.58 * sc, 0.06 * sc, 0.96 * sc, 6, PAL.pine);
    this.frustum(x, y + 1.00 * sc, z, 0.42 * sc, 0.02 * sc, 0.78 * sc, 6, PAL.leaf2);
  };

  /* 精修行军帐篷（带阵营条纹、帐门与拉绳柱） */
  MeshBuilder.prototype.tent = function (x, y, z, sc, factionHex, ry) {
    sc = sc || 1;
    this.box(x, y, z, 1.08 * sc, 0.52 * sc, 1.28 * sc, PAL.tent, ry);
    this.curvedRoof(x, y + 0.52 * sc, z, 1.24 * sc, 1.44 * sc, 0.58 * sc, PAL.tentStripe, ry, 0.08 * sc);
    // 帐顶阵营饰带
    this.box(x, y + 1.04 * sc, z, 0.72 * sc, 0.11 * sc, 0.18 * sc, factionHex, ry);
    // 帐门
    var dp = rotY([0, 0, 0.65 * sc], x, y, z, ry);
    this.box(dp[0], dp[1], dp[2], 0.34 * sc, 0.46 * sc, 0.06 * sc, PAL.woodDark, ry);
  };

  /* ---------------- 14 个精修独立 3D 模型 ---------------- */
  var BUILDERS = {
    /* 1. 区域主城：石墙垛口 + 瓮城拱门 + 四角重檐角楼 + 三层飞檐帅府 + 城内民房街坊 + 帅旗 */
    capital: function (factionHex) {
      var B = new MeshBuilder();
      var R = 3.55, wh = 1.48, wt = 0.66;
      // 石砌护城台基 + 城内青石广场
      B.box(0, -0.40, 0, R * 2 + 1.4, 0.46, R * 2 + 1.4, PAL.stoneDark, 0);
      B.box(0, 0.06, 0, R * 2 + 0.4, 0.14, R * 2 + 0.4, PAL.plaza, 0);
      // 四面城墙
      B.wallSeg(0, 0.20, -R, R * 2, wh, wt, 0);
      B.wallSeg(-R, 0.20, 0, R * 2, wh, wt, Math.PI / 2);
      B.wallSeg(R, 0.20, 0, R * 2, wh, wt, Math.PI / 2);
      B.wallSeg(-R * 0.58, 0.20, R, R * 0.84, wh, wt, 0);
      B.wallSeg(R * 0.58, 0.20, R, R * 0.84, wh, wt, 0);
      // 南门瓮城城楼（红漆拱门 + 金字匾额 + 双层飞檐敌楼）
      B.box(0, 0.20, R + 0.10, 1.95, 1.56, 1.12, PAL.stoneDark, 0);
      B.box(0, 0.20, R + 0.58, 0.88, 0.94, 0.22, PAL.doorRed, 0);
      B.box(0, 1.24, R + 0.66, 0.78, 0.22, 0.08, PAL.gold, 0); // 城门匾额
      B.box(0, 1.76, R + 0.10, 2.15, 0.68, 1.05, PAL.pillarRed, 0);
      B.curvedRoof(0, 2.44, R + 0.10, 2.85, 1.65, 0.76, PAL.tileDark, 0);
      // 四角飞檐角楼
      [[-R, -R], [R, -R], [-R, R], [R, R]].forEach(function (c) {
        B.watchTower(c[0], 0.20, c[1], 1.25, 1.68, 0, PAL.tileDark);
      });
      // 中央高台 + 三层飞檐重檐帅府主殿
      B.box(0, 0.20, -0.45, 3.35, 0.44, 2.55, PAL.stone, 0);
      B.box(0, 0.20, 0.95, 1.25, 0.22, 0.45, PAL.stoneLight, 0); // 御道石阶
      B.box(0, 0.64, -0.45, 2.55, 1.08, 1.82, PAL.wall, 0);
      // 主殿前排红柱
      [-1.12, -0.56, 0.56, 1.12].forEach(function (px) {
        B.frustum(px, 0.64, 0.52, 0.08, 0.08, 1.08, 6, PAL.pillarRed);
      });
      B.box(0, 0.64, 0.47, 0.72, 0.84, 0.10, PAL.doorRed, 0);
      B.box(0, 1.50, 0.50, 0.64, 0.18, 0.06, PAL.gold, 0);
      B.curvedRoof(0, 1.72, -0.45, 3.35, 2.48, 0.68, PAL.tileDark, 0);
      // 二层外廊与重檐金脊大顶
      B.box(0, 2.34, -0.45, 1.72, 0.72, 1.22, PAL.pillarRed, 0);
      B.box(0, 2.34, 0.24, 1.84, 0.20, 0.10, PAL.woodLight, 0); // 木栏杆
      B.curvedRoof(0, 3.06, -0.45, 2.52, 1.86, 0.72, factionHex, 0);
      // 两翼兵廊围合前庭，留出从城门到帅殿的中轴。
      [-1, 1].forEach(function (side) {
        var x = side * 2.40;
        B.box(x, 0.20, 0.18, 0.88, 0.15, 3.68, PAL.stoneLight);
        B.box(x + side * 0.34, 0.35, 0.18, 0.14, 0.68, 3.48, PAL.wallWarm);
        [-1.4, -0.4, 0.6, 1.6].forEach(function (z) {
          B.box(x - side * 0.32, 0.35, z, 0.10, 0.68, 0.10, PAL.pillarRed);
        });
        B.curvedRoof(x, 1.03, 0.18, 3.86, 1.16, 0.36, PAL.tileDark, Math.PI / 2);
      });
      // 两杆高耸主城帅旗
      B.flag(1.75, 0.20, 2.35, 3.55, factionHex, 1.22);
      B.flag(-1.75, 0.20, -2.25, 3.15, factionHex, 1.05);
      return B;
    },

    /* 2. 关隘要塞：跨道石墙 + 拱券红门 + 双层飞檐敌楼 + 双箭台烽火 + 拒马 */
    pass: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, -0.35, 0, 6.8, 0.42, 3.5, PAL.stoneDark, 0);
      B.wallSeg(-2.25, 0.07, 0, 2.3, 1.58, 0.82, 0);
      B.wallSeg(2.25, 0.07, 0, 2.3, 1.58, 0.82, 0);
      // 关门主墩 + 红漆关门 + 金匾
      B.box(0, 0.07, 0, 2.25, 1.75, 1.42, PAL.stoneDark, 0);
      B.box(0, 0.07, 0.66, 0.98, 1.06, 0.22, PAL.doorRed, 0);
      B.box(0, 0.07, -0.66, 0.98, 1.06, 0.22, PAL.doorRed, 0);
      B.box(0, 1.32, 0.74, 0.88, 0.24, 0.08, PAL.gold, 0);
      // 关门双层飞檐敌楼
      B.box(0, 1.82, 0, 2.38, 0.86, 1.28, PAL.pillarRed, 0);
      B.curvedRoof(0, 2.68, 0, 3.25, 2.02, 0.82, PAL.tileDark, 0);
      // 左右双箭台 + 烽火盆
      B.watchTower(-3.12, 0.07, 0, 1.32, 1.86, 0, PAL.tileDark);
      B.watchTower(3.12, 0.07, 0, 1.32, 1.86, 0, PAL.tileDark);
      B.frustum(3.12, 3.45, 0, 0.36, 0.44, 0.24, 6, PAL.iron);
      B.frustum(3.12, 3.68, 0, 0.28, 0.02, 0.62, 5, PAL.fire);
      B.frustum(3.12, 3.70, 0, 0.14, 0.02, 0.38, 5, PAL.fireGlow);
      // 关前交叉拒马鹿砦
      [-1.70, 1.70].forEach(function (sx) {
        B.box(sx, 0.07, 1.35, 1.25, 0.18, 0.18, PAL.woodDark, 0);
        B.tiltedBox(sx - 0.38, 0.36, 1.35, 0.10, 0.78, 0.10, PAL.woodLight, 0.55, 0, 0.22);
        B.tiltedBox(sx, 0.36, 1.35, 0.10, 0.78, 0.10, PAL.woodLight, -0.55, 0, 0);
        B.tiltedBox(sx + 0.38, 0.36, 1.35, 0.10, 0.78, 0.10, PAL.woodLight, 0.55, 0, -0.22);
      });
      B.flag(1.05, 1.82, 0.45, 2.85, factionHex, 1.15);
      return B;
    },

    /* 3. 军营大寨：尖桩木栅 + 营门双望楼 + 八角中军大帐 + 六顶行军帐 + 兵器架 + 篝火 */
    camp: function (factionHex) {
      var B = new MeshBuilder();
      var R = 2.95;
      B.box(0, -0.32, 0, R * 2 + 1.1, 0.40, R * 2 + 1.1, PAL.dirt, 0);
      // 完整尖桩原木栅栏
      for (var i = -5; i <= 5; i++) {
        var pos = i * 0.56;
        B.frustum(pos, 0.08, -R, 0.12, 0.03, 1.02, 5, PAL.wood);
        B.frustum(-R, 0.08, pos, 0.12, 0.03, 1.02, 5, PAL.wood);
        B.frustum(R, 0.08, pos, 0.12, 0.03, 1.02, 5, PAL.wood);
        if (Math.abs(i) > 1) B.frustum(pos, 0.08, R, 0.12, 0.03, 1.02, 5, PAL.wood);
      }
      // 营门横梁 + 双望楼
      B.box(0, 1.25, R, 2.2, 0.22, 0.22, PAL.woodDark, 0);
      B.box(0, 1.48, R + 0.08, 0.95, 0.24, 0.08, factionHex, 0);
      [-1.12, 1.12].forEach(function (wx) {
        B.box(wx, 0.08, R, 0.78, 1.62, 0.78, PAL.woodDark, 0);
        B.curvedRoof(wx, 1.70, R, 1.32, 1.32, 0.52, PAL.straw, 0, 0.12);
      });
      // 居中八角中军大帅帐
      B.frustum(0, 0.08, -0.45, 1.38, 1.26, 0.88, 8, PAL.tent);
      B.frustum(0, 0.96, -0.45, 1.52, 0.12, 0.98, 8, factionHex);
      B.frustum(0, 1.94, -0.45, 0.16, 0.02, 0.30, 6, PAL.gold);
      B.box(0, 0.08, 0.82, 0.52, 0.72, 0.12, PAL.woodDark, 0);
      // 周围六顶行军营帐
      B.tent(-1.82, 0.08, -1.65, 0.76, factionHex, 0.25);
      B.tent(1.82, 0.08, -1.65, 0.76, factionHex, -0.25);
      B.tent(-1.85, 0.08, -0.10, 0.74, factionHex, 1.55);
      B.tent(1.85, 0.08, -0.10, 0.74, factionHex, -1.55);
      B.tent(-1.75, 0.08, 1.38, 0.72, factionHex, 1.35);
      B.tent(1.75, 0.08, 1.38, 0.72, factionHex, -1.35);
      // 营中篝火与兵器架
      B.frustum(0, 0.08, 1.52, 0.44, 0.35, 0.18, 6, PAL.stoneDark);
      B.frustum(0, 0.24, 1.52, 0.28, 0.02, 0.62, 5, PAL.fire);
      B.frustum(0, 0.26, 1.52, 0.14, 0.02, 0.40, 5, PAL.fireGlow);
      B.flag(1.05, 0.08, -1.48, 3.25, factionHex, 1.20);
      return B;
    },

    /* 4. 临江水师寨：水上木桩栈台 + 双层飞檐水寨箭楼 + 军械房 + 泊岸楼船 */
    waterfort: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, 0.24, 0, 5.2, 0.24, 3.8, PAL.woodLight, 0);
      // 水下栈桩
      [[-2.2, -1.6], [0, -1.6], [2.2, -1.6], [-2.2, 1.6], [0, 1.6], [2.2, 1.6]].forEach(function (p) {
        B.frustum(p[0], -0.9, p[1], 0.16, 0.14, 1.22, 6, PAL.woodDark);
      });
      // 栈台木护栏
      B.box(0, 0.48, -1.82, 5.1, 0.28, 0.10, PAL.wood, 0);
      // 临江双层飞檐箭楼
      B.box(-0.75, 0.48, -0.45, 2.3, 1.22, 1.85, PAL.stone, 0);
      B.box(-0.75, 1.70, -0.45, 1.95, 0.82, 1.52, PAL.pillarRed, 0);
      B.curvedRoof(-0.75, 2.52, -0.45, 2.75, 2.25, 0.82, PAL.tileBlue, 0);
      // 军械粮库
      B.house(1.45, 0.48, -0.55, 1.48, 1.10, 0.74, 0, 1);
      // 泊岸古战楼船（船体、双层船楼、桅杆帆面、舷侧盾牌）
      B.box(1.05, -0.06, 2.38, 2.75, 0.44, 1.02, PAL.woodDark, 0.12);
      B.box(1.05, 0.38, 2.38, 1.45, 0.62, 0.78, PAL.woodLight, 0.12);
      B.curvedRoof(1.05, 1.00, 2.38, 1.78, 1.05, 0.40, PAL.tileDark, 0.12);
      B.frustum(1.75, 0.38, 2.38, 0.06, 0.04, 2.05, 5, PAL.woodDark);
      B.box(1.86, 1.15, 2.38, 0.08, 1.05, 0.82, PAL.tent, 0.12);
      B.box(1.88, 1.55, 2.38, 0.10, 0.22, 0.84, factionHex, 0.12);
      B.flag(-1.85, 0.48, 1.15, 3.05, factionHex, 1.15);
      return B;
    },

    /* 5. 山寨哨所：石台基 + 环形木石寨墙 + 三层飞檐高脚箭塔 + 聚义厅 + 烽火 */
    outpost: function (factionHex) {
      var B = new MeshBuilder();
      B.frustum(0, -0.35, 0, 2.95, 2.55, 0.46, 8, PAL.stoneDark);
      for (var i = 0; i < 12; i++) {
        var a = (i / 12) * Math.PI * 2;
        if (i === 3) continue;
        B.box(Math.cos(a) * 2.15, 0.11, Math.sin(a) * 2.15, 0.88, 0.88, 0.38, i % 2 ? PAL.stone : PAL.wood, -a + Math.PI / 2);
      }
      // 三层高脚哨望箭塔
      B.box(-0.68, 0.11, -0.58, 1.20, 2.15, 1.20, PAL.woodDark, 0.2);
      B.box(-0.68, 2.26, -0.58, 1.55, 0.55, 1.55, PAL.woodLight, 0.2);
      B.curvedRoof(-0.68, 2.81, -0.58, 2.08, 2.08, 0.72, PAL.straw, 0.2);
      // 聚义厅
      B.house(0.78, 0.11, 0.42, 1.48, 1.05, 0.74, -0.38, 1);
      // 烽火盆
      B.frustum(0.68, 0.11, -1.20, 0.38, 0.48, 0.46, 6, PAL.stone);
      B.frustum(0.68, 0.55, -1.20, 0.30, 0.02, 0.68, 5, PAL.fire);
      B.flag(-0.68, 3.15, -0.58, 1.95, factionHex, 1.05);
      return B;
    },

    /* 6. 商埠民镇：四柱飞檐木牌坊 + 错落马头墙民房院落群 + 古树 + 旌旗 */
    town: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, -0.28, 0, 6.2, 0.36, 5.5, PAL.plaza, 0);
      // 四柱飞檐木牌坊
      [-1.12, -0.52, 0.52, 1.12].forEach(function (px) {
        B.box(px, 0.08, 2.25, 0.16, 1.48, 0.16, PAL.pillarRed, 0);
      });
      B.box(0, 1.26, 2.25, 2.35, 0.24, 0.24, PAL.woodDark, 0);
      B.box(0, 1.30, 2.36, 0.85, 0.20, 0.06, PAL.gold, 0);
      B.curvedRoof(0, 1.50, 2.25, 2.65, 0.72, 0.42, PAL.tileDark, 0);
      // 错落马头墙古镇民房商铺
      B.house(-1.88, 0.08, 0.98, 1.48, 1.02, 0.82, 0.08, 0);
      B.house(1.88, 0.08, 0.98, 1.52, 1.04, 0.86, -0.08, 1);
      B.house(-1.95, 0.08, -0.82, 1.58, 1.08, 0.92, Math.PI / 2, 2);
      B.house(1.95, 0.08, -0.82, 1.50, 1.06, 0.88, -Math.PI / 2, 0);
      B.house(0, 0.08, -1.52, 2.25, 1.28, 1.16, 0, 1); // 商号大宅
      B.house(-0.15, 0.08, 0.38, 1.32, 0.92, 0.74, 0.12, 0);
      B.tree(-2.62, 0.08, 2.0, 0.92);
      B.tree(2.62, 0.08, -1.95, 1.02);
      B.flag(1.32, 0.08, -1.52, 3.05, factionHex, 1.08);
      return B;
    },

    /* 7. 屯粮农庄：双座带气楼圆形大粮仓 + 夯土院墙 + 马头墙农舍 + 草垛与板车 */
    village: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, -0.28, 0, 5.5, 0.36, 4.8, PAL.dirt, 0);
      // 双座圆形大粮仓 + 顶部通风气楼
      [-1.22, 0.58].forEach(function (gx) {
        B.frustum(gx, 0.08, -0.78, 0.94, 0.90, 1.22, 10, PAL.wallWarm);
        B.frustum(gx, 1.30, -0.78, 1.12, 0.14, 0.76, 10, PAL.straw);
        B.frustum(gx, 2.02, -0.78, 0.24, 0.24, 0.20, 6, PAL.woodDark);
        B.frustum(gx, 2.22, -0.78, 0.34, 0.02, 0.22, 6, PAL.tileDark);
      });
      // 马头墙农家院落
      B.house(1.85, 0.08, 0.68, 1.44, 0.96, 0.74, -0.35, 0);
      B.house(-1.55, 0.08, 1.08, 1.40, 0.94, 0.70, 0.25, 2);
      // 草垛与运粮板车
      B.frustum(0.18, 0.08, 1.18, 0.48, 0.16, 0.62, 7, PAL.straw);
      B.frustum(0.88, 0.08, 1.52, 0.40, 0.14, 0.50, 7, tint(PAL.straw, 0.92));
      B.box(-0.35, 0.22, 1.75, 0.85, 0.26, 0.52, PAL.woodLight, 0.2);
      B.tree(-2.25, 0.08, -1.45, 0.92);
      B.flag(1.82, 0.08, -1.32, 2.75, factionHex, 1.02);
      return B;
    },

    /* 8. 冶铁工坊：双层石砌高炉 + 红热炉口 + 高烟囱 + 锻造棚 + 矿石堆 + 矿车 */
    mine: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, -0.28, 0, 5.4, 0.36, 4.6, PAL.stoneDark, 0);
      // 冶铁高炉与双段烟囱
      B.box(-1.12, 0.08, -0.68, 1.75, 1.52, 1.62, PAL.stone, 0);
      B.box(-1.12, 0.08, -0.68, 1.92, 0.36, 1.78, PAL.stoneDark, 0);
      B.frustum(-1.12, 1.60, -0.68, 0.58, 0.36, 1.45, 6, PAL.brick);
      B.box(-1.12, 0.18, 0.16, 0.62, 0.58, 0.14, PAL.fire, 0);
      B.box(-1.12, 0.24, 0.20, 0.38, 0.34, 0.10, PAL.fireGlow, 0);
      // 锻造工坊
      B.house(1.22, 0.08, -0.35, 1.92, 1.28, 0.86, -0.15, 1);
      // 铁矿堆与运矿木车
      B.frustum(-0.82, 0.08, 1.18, 0.78, 0.18, 0.62, 6, PAL.iron);
      B.frustum(0.06, 0.08, 1.40, 0.58, 0.14, 0.46, 6, PAL.stoneDark);
      B.box(1.42, 0.28, 1.18, 1.12, 0.42, 0.68, PAL.wood, 0.32);
      B.box(1.42, 0.70, 1.18, 0.82, 0.24, 0.48, PAL.iron, 0.32);
      B.flag(0.28, 0.08, -1.52, 2.75, factionHex, 1.02);
      return B;
    },

    /* 9. 战区民房群（带马头墙与庭院古树的古镇院落） */
    house_cluster: function () {
      var B = new MeshBuilder();
      B.house(-1.25, 0, -0.62, 1.42, 0.94, 0.74, 0.18, 0);
      B.house(0.72, 0, -0.88, 1.50, 0.98, 0.80, -0.15, 1);
      B.house(-0.38, 0, 0.92, 1.36, 0.90, 0.70, 0.32, 2);
      B.house(1.46, 0, 0.68, 1.22, 0.86, 0.66, -0.45, 0);
      // 院落矮墙与古树
      B.box(-0.22, 0, -1.48, 2.4, 0.38, 0.12, PAL.plaster, 0);
      B.tree(-2.12, 0, 0.65, 0.88);
      B.tree(2.22, 0, -0.52, 0.95);
      return B;
    },

    /* 10. 枪兵方阵（重甲肩甲 + 镶边圆盾 + 红缨长枪 + 队正小旗） */
    streetfront: function () {
      var B = new MeshBuilder();
      B.box(0, -0.09, 0, 4.5, 0.12, 3.2, PAL.plaza);
      [-1, 1].forEach(function (side) {
        var x = side * 1.04, height = side > 0 ? 1.35 : 0.92;
        B.house(x, 0.03, -0.30, 1.98, 1.62, height, 0, side > 0 ? 0 : 1);
        B.box(x, 0.75, 0.89, 1.75, 0.09, 0.74, side > 0 ? 0x795e43 : 0x8b4b35);
        B.box(x - 0.72, 0.03, 1.13, 0.08, 0.72, 0.08, PAL.woodDark);
        B.box(x + 0.72, 0.03, 1.13, 0.08, 0.72, 0.08, PAL.woodDark);
        B.frustum(x + 0.34, 0.04, 1.10, 0.16, 0.12, 0.30, 6, PAL.woodLight);
      });
      return B;
    },

    homestead: function () {
      var B = new MeshBuilder();
      B.box(0, -0.10, 0, 4.1, 0.14, 3.75, PAL.stoneLight);
      B.house(0, 0.04, -0.80, 3.36, 1.44, 1.01, 0, 0);
      B.house(-1.39, 0.04, 0.37, 1.56, 0.85, 0.60, Math.PI / 2, 1);
      B.box(1.78, 0.04, 0.51, 0.15, 0.65, 2.08, PAL.plaster);
      [-1.25, 1.27].forEach(function (x) { B.box(x, 0.04, 1.60, 1.04, 0.65, 0.13, PAL.plaster); });
      B.curvedRoof(0.05, 0.85, 1.57, 1.45, 0.46, 0.26, PAL.tileDark, 0);
      B.tree(0.97, 0.04, 0.76, 0.50);
      return B;
    },

    farmstead: function () {
      var B = new MeshBuilder();
      B.box(0, -0.07, 0, 4, 0.11, 3.5, PAL.dirt);
      B.house(0, 0.04, -0.71, 2.84, 1.28, 0.70, 0, 2);
      B.box(-1.35, 0.04, 0.69, 0.72, 0.53, 0.86, PAL.wood);
      B.curvedRoof(-1.35, 0.57, 0.69, 0.94, 1.10, 0.26, PAL.straw, 0);
      B.frustum(0.76, 0.04, 0.72, 0.42, 0.35, 0.43, 7, PAL.straw);
      B.frustum(0.76, 0.47, 0.72, 0.44, 0.09, 0.29, 7, PAL.straw);
      B.box(0.48, 0.04, 1.43, 2.66, 0.28, 0.11, PAL.woodLight);
      return B;
    },

    bastion: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, -0.23, 0, 5.8, 0.28, 3.64, PAL.stoneDark);
      B.wallSeg(0, 0.05, -1.36, 5.12, 0.85, 0.44, 0);
      B.wallSeg(-2.39, 0.05, 0, 2.70, 0.78, 0.40, Math.PI / 2);
      B.wallSeg(2.39, 0.05, 0, 2.70, 0.78, 0.40, Math.PI / 2);
      B.watchTower(-1.84, 0.05, 0.52, 1.10, 1.26, 0, factionHex);
      B.watchTower(1.84, 0.05, 0.52, 1.10, 1.26, 0, factionHex);
      B.box(0, 0.05, -0.04, 1.96, 0.11, 2.48, PAL.plaza);
      B.flag(0, 0.90, -1.33, 2.55, factionHex, 0.92);
      return B;
    },

    muster: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, -0.11, 0, 6.0, 0.17, 5.0, PAL.dirt);
      B.box(0, 0.06, 0.00, 2.55, 0.03, 4.46, PAL.plaza);
      B.tent(-2.0, 0.06, -1.25, 0.86, factionHex, 0);
      B.tent(2.0, 0.06, -1.25, 0.86, factionHex, 0);
      B.flag(0, 0.06, -1.95, 2.85, factionHex, 0.98);
      for (var row = 0; row < 2; row++) for (var col = -1; col <= 1; col++) {
        var x = col * 0.56, z = row * 0.62 - 0.36;
        B.box(x, 0.06, z, 0.22, 0.48, 0.16, factionHex);
        B.frustum(x, 0.51, z, 0.11, 0.06, 0.16, 5, PAL.iron);
        B.box(x + 0.16, 0.06, z, 0.036, 0.92, 0.036, PAL.woodDark);
        B.box(x - 0.11, 0.23, z + 0.11, 0.20, 0.25, 0.05, PAL.wood);
      }
      return B;
    },

    unit_spear: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, 0, 0, 2.45, 0.10, 1.85, tint(factionHex, 0.72), 0);
      for (var row = 0; row < 2; row++) {
        for (var col = 0; col < 3; col++) {
          var sx = (col - 1) * 0.72;
          var sz = (row - 0.5) * 0.78;
          B.box(sx, 0.10, sz, 0.28, 0.38, 0.22, PAL.iron, 0);
          B.box(sx, 0.46, sz, 0.36, 0.44, 0.26, factionHex, 0);
          B.box(sx, 0.76, sz, 0.46, 0.14, 0.28, PAL.steel, 0); // 肩甲
          B.box(sx, 0.90, sz, 0.22, 0.22, 0.22, PAL.skin, 0);
          B.frustum(sx, 1.08, sz, 0.19, 0.04, 0.18, 6, PAL.steel);
          // 镶金边圆盾
          B.box(sx - 0.22, 0.48, sz + 0.15, 0.10, 0.44, 0.42, PAL.woodDark, 0.2);
          B.box(sx - 0.26, 0.56, sz + 0.16, 0.06, 0.26, 0.26, factionHex, 0.2);
          B.box(sx - 0.28, 0.64, sz + 0.17, 0.04, 0.10, 0.10, PAL.gold, 0.2);
          // 红缨长枪
          B.tiltedBox(sx + 0.22, 1.02, sz + 0.24, 0.055, 1.65, 0.055, PAL.woodLight, 0.38, 0, 0);
          B.tiltedBox(sx + 0.22, 1.56, sz + 0.46, 0.11, 0.16, 0.11, PAL.tassel, 0.38, 0, 0); // 红缨
          B.tiltedBox(sx + 0.22, 1.78, sz + 0.54, 0.08, 0.28, 0.08, PAL.steel, 0.38, 0, 0);
        }
      }
      B.flag(-0.95, 0.10, 0.62, 1.95, factionHex, 0.65);
      return B;
    },

    /* 11. 骑兵突击队（披甲战马 + 马鬃马尾 + 执红缨长槊披风骑手） */
    unit_cavalry: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, 0, 0, 2.35, 0.10, 2.15, tint(factionHex, 0.72), 0);
      [-0.58, 0.58].forEach(function (sx, idx) {
        var hc = idx === 0 ? PAL.horse1 : PAL.horse2;
        var sz = idx === 0 ? 0.14 : -0.14;
        // 战马身、四腿、马尾、马鬃、胸甲
        B.box(sx, 0.54, sz, 0.46, 0.46, 1.14, hc, 0);
        B.box(sx, 0.60, sz + 0.56, 0.48, 0.34, 0.14, PAL.steel, 0); // 马胸甲
        [[-0.15, 0.40], [0.15, 0.40], [-0.15, -0.40], [0.15, -0.40]].forEach(function (l) {
          B.box(sx + l[0], 0.10, sz + l[1], 0.11, 0.46, 0.11, tint(hc, 0.80), 0);
        });
        B.tiltedBox(sx, 0.64, sz - 0.64, 0.12, 0.46, 0.12, PAL.horseMane, -0.45, 0, 0); // 马尾
        B.tiltedBox(sx, 0.98, sz + 0.54, 0.24, 0.50, 0.24, hc, 0.45, 0, 0);
        B.tiltedBox(sx, 1.04, sz + 0.42, 0.10, 0.42, 0.14, PAL.horseMane, 0.45, 0, 0); // 马鬃
        B.box(sx, 1.10, sz + 0.72, 0.22, 0.20, 0.38, tint(hc, 0.92), 0);
        B.box(sx, 0.96, sz, 0.50, 0.14, 0.48, factionHex, 0);
        // 骑手
        B.box(sx, 1.06, sz - 0.02, 0.34, 0.44, 0.24, factionHex, 0);
        B.box(sx, 1.38, sz - 0.02, 0.42, 0.12, 0.26, PAL.steel, 0);
        B.box(sx, 1.50, sz - 0.02, 0.22, 0.22, 0.22, PAL.skin, 0);
        B.frustum(sx, 1.68, sz - 0.02, 0.19, 0.04, 0.20, 6, PAL.steel);
        B.tiltedBox(sx, 1.20, sz - 0.26, 0.32, 0.52, 0.06, tint(factionHex, 1.12), -0.48, 0, 0);
        // 红缨长槊
        B.tiltedBox(sx + 0.26, 1.42, sz + 0.40, 0.055, 1.78, 0.055, PAL.woodLight, 0.64, 0, 0);
        B.tiltedBox(sx + 0.26, 1.88, sz + 0.88, 0.11, 0.18, 0.11, PAL.tassel, 0.64, 0, 0);
        B.tiltedBox(sx + 0.26, 2.04, sz + 1.04, 0.08, 0.26, 0.08, PAL.steel, 0.64, 0, 0);
      });
      return B;
    },

    /* 12. 弓兵射阵（斗笠皮甲 + 弯弧长弓搭箭 + 满羽箭囊） */
    unit_archer: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, 0, 0, 2.45, 0.10, 1.85, tint(factionHex, 0.72), 0);
      for (var row = 0; row < 2; row++) {
        for (var col = 0; col < 3; col++) {
          var sx = (col - 1) * 0.72;
          var sz = (row - 0.5) * 0.78;
          B.box(sx, 0.10, sz, 0.26, 0.36, 0.20, PAL.woodDark, 0);
          B.box(sx, 0.44, sz, 0.34, 0.42, 0.24, factionHex, 0);
          B.box(sx, 0.86, sz, 0.22, 0.22, 0.22, PAL.skin, 0);
          B.frustum(sx, 1.04, sz, 0.26, 0.03, 0.15, 7, PAL.woodLight); // 斗笠
          // 背后箭囊与羽箭
          B.tiltedBox(sx + 0.06, 0.68, sz - 0.18, 0.14, 0.38, 0.12, PAL.woodDark, -0.25, 0, 0.20);
          B.tiltedBox(sx + 0.10, 0.88, sz - 0.22, 0.12, 0.10, 0.10, PAL.wall, -0.25, 0, 0.20);
          // 弯弧长弓 + 搭箭
          B.tiltedBox(sx - 0.18, 0.90, sz + 0.28, 0.06, 0.42, 0.06, PAL.woodLight, 0.38, 0, 0);
          B.tiltedBox(sx - 0.18, 0.64, sz + 0.28, 0.06, 0.42, 0.06, PAL.woodLight, -0.38, 0, 0);
          B.box(sx - 0.16, 0.76, sz + 0.28, 0.04, 0.04, 0.56, PAL.steel, 0);
        }
      }
      return B;
    },

    /* 13. 攻城冲车（铁箍辐条四轮 + 覆皮防箭棚 + 铁链悬吊包铁撞木 + 推车兵） */
    unit_siege: function (factionHex) {
      var B = new MeshBuilder();
      B.box(0, 0, 0, 2.35, 0.10, 2.65, tint(factionHex, 0.72), 0);
      // 厚木底盘与四只带铁箍的大轮
      B.box(0, 0.34, 0, 1.42, 0.20, 1.98, PAL.woodDark, 0);
      [[-0.78, 0.68], [0.78, 0.68], [-0.78, -0.68], [0.78, -0.68]].forEach(function (w) {
        B.box(w[0], 0.10, w[1], 0.18, 0.62, 0.62, PAL.iron, 0);
        B.box(w[0] + (w[0] > 0 ? 0.04 : -0.04), 0.18, w[1], 0.14, 0.46, 0.46, PAL.woodLight, 0);
        B.box(w[0] + (w[0] > 0 ? 0.08 : -0.08), 0.33, w[1], 0.08, 0.16, 0.16, PAL.iron, 0);
      });
      // 立柱与厚木防箭棚
      [[-0.60, -0.78], [0.60, -0.78], [-0.60, 0.78], [0.60, 0.78]].forEach(function (p) {
        B.box(p[0], 0.54, p[1], 0.14, 0.96, 0.14, PAL.woodDark, 0);
      });
      B.box(-0.62, 0.54, 0, 0.14, 0.88, 1.65, PAL.wood, 0);
      B.box(0.62, 0.54, 0, 0.14, 0.88, 1.65, PAL.wood, 0);
      B.curvedRoof(0, 1.46, 0, 1.82, 2.15, 0.66, PAL.woodDark, Math.PI / 2, 0.08);
      B.box(0, 2.08, 0, 0.26, 0.16, 1.68, factionHex, 0);
      // 悬吊铁链 + 巨型包铁冲城撞木
      B.box(0, 1.12, 0.35, 0.08, 0.52, 0.08, PAL.iron, 0);
      B.box(0, 1.12, -0.35, 0.08, 0.52, 0.08, PAL.iron, 0);
      B.box(0, 0.76, 0.32, 0.36, 0.36, 2.35, PAL.woodLight, 0);
      B.box(0, 0.72, 1.50, 0.48, 0.48, 0.38, PAL.iron, 0);
      B.box(0, 0.82, 1.72, 0.28, 0.28, 0.14, PAL.steel, 0);
      return B;
    },

    /* 14. 行军军旗（燕尾大帅旗 + 旗手 + 护旗手） */
    unit_banner: function (factionHex) {
      var B = new MeshBuilder();
      B.frustum(0, 0, 0, 0.76, 0.66, 0.14, 8, tint(factionHex, 0.76));
      // 执旗旗手
      B.box(-0.22, 0.14, 0, 0.34, 0.52, 0.24, factionHex, 0);
      B.box(-0.22, 0.66, 0, 0.22, 0.22, 0.22, PAL.skin, 0);
      B.frustum(-0.22, 0.84, 0, 0.19, 0.04, 0.18, 6, PAL.steel);
      // 护旗刀盾手
      B.box(0.32, 0.14, 0.12, 0.32, 0.48, 0.22, PAL.iron, 0);
      B.box(0.32, 0.62, 0.12, 0.20, 0.20, 0.20, PAL.skin, 0);
      B.box(0.50, 0.34, 0.22, 0.08, 0.38, 0.36, factionHex, 0.2);
      // 高耸燕尾帅旗
      B.flag(0.06, 0.14, -0.05, 3.05, factionHex, 1.22);
      return B;
    }
  };

  function buildRaw(assetId, factionHex) {
    var fn = BUILDERS[assetId] || BUILDERS.house_cluster;
    return fn(factionHex == null ? 0xc23b2b : factionHex);
  }

  function buildThreeGeometry(THREE, assetId, factionHex) {
    var raw = buildRaw(assetId, factionHex);
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(raw.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(raw.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(raw.col, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  var WAR_MODELS = {
    PAL: PAL,
    BUILDERS: BUILDERS,
    buildRaw: buildRaw,
    buildThreeGeometry: buildThreeGeometry
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = WAR_MODELS;
  } else {
    root.WAR_MODELS = WAR_MODELS;
  }
})(typeof window !== 'undefined' ? window : globalThis);
