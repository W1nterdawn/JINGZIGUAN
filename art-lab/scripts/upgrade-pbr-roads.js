'use strict';

/* Jingziguan V3 — 多类型模块化路网与交通基础设施 PBR 生成器（14 组）
 * 对齐真实地图 5 类路网（old 古街 / main 省道主干 / vmain 村镇水泥主街 / lane 古镇里巷 / track 乡野土路山道），
 * 补齐标准直段、十字/丁字路口、90° 弯道、盘山青石阶梯、石拱涵洞、沿江驳岸、指路里程牌与公路防撞护栏。
 * 输出至：app/public/war-v3/pbr-assets/SM_JZG_Road_*.glb + art-lab/assets/
 */
const fs = require('fs');
const path = require('path');
const TEX = require('./pbr-textures.js');

const WAR_V3_DIR = path.resolve(__dirname, '..', '..', 'app', 'public', 'war-v3');
const PBR_ASSETS_DIR = path.join(WAR_V3_DIR, 'pbr-assets');
const ART_ASSETS_DIR = path.resolve(__dirname, '..', 'assets');
[PBR_ASSETS_DIR, ART_ASSETS_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

/* ================================================================
 * 1. 通用 PBR 几何构建器
 * ================================================================ */
class Part {
  constructor(name, pivot = [0, 0, 0]) {
    this.name = name;
    this.pivot = pivot;
    this.prims = new Map();
  }
  _bucket(mat) {
    if (!this.prims.has(mat)) this.prims.set(mat, { pos: [], nor: [], uv: [], col: [] });
    return this.prims.get(mat);
  }
  tri(mat, a, b, c, uva, uvb, uvc, aoA = 1, aoB = 1, aoC = 1, tint = [1, 1, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len; ny /= len; nz /= len;
    const B = this._bucket(mat);
    B.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    B.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    B.uv.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
    B.col.push(
      tint[0] * aoA, tint[1] * aoA, tint[2] * aoA,
      tint[0] * aoB, tint[1] * aoB, tint[2] * aoB,
      tint[0] * aoC, tint[1] * aoC, tint[2] * aoC
    );
  }
  quad(mat, a, b, c, d, uva, uvb, uvc, uvd, aoA = 1, aoB = 1, aoC = 1, aoD = 1, tint = [1, 1, 1]) {
    this.tri(mat, a, b, c, uva, uvb, uvc, aoA, aoB, aoC, tint);
    this.tri(mat, a, c, d, uva, uvc, uvd, aoA, aoC, aoD, tint);
  }
  prism(mat, x, y, z, wBot, h, dBot, opt = {}) {
    const wTop = opt.wTop != null ? opt.wTop : wBot;
    const dTop = opt.dTop != null ? opt.dTop : dBot;
    const ry = opt.ry || 0;
    const tile = opt.uvScale || 0.36;
    const aoBot = opt.aoBot != null ? opt.aoBot : 0.84;
    const aoTop = opt.aoTop != null ? opt.aoTop : 1.0;
    const tint = opt.tint || [1, 1, 1];
    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const hwb = wBot / 2, hdb = dBot / 2, hwt = wTop / 2, hdt = dTop / 2;
    const p0 = xf(-hwb, 0, -hdb), p1 = xf(hwb, 0, -hdb), p2 = xf(hwb, 0, hdb), p3 = xf(-hwb, 0, hdb);
    const p4 = xf(-hwt, h, -hdt), p5 = xf(hwt, h, -hdt), p6 = xf(hwt, h, hdt), p7 = xf(-hwt, h, hdt);
    const uw = Math.max(0.18, wBot * tile), ud = Math.max(0.18, dBot * tile), uh = Math.max(0.18, h * tile);
    this.quad(mat, p3, p2, p6, p7, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p1, p0, p4, p5, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p2, p1, p5, p6, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p0, p3, p7, p4, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p4, p7, p6, p5, [0, 0], [0, ud], [uw, ud], [uw, 0], aoTop, aoTop, aoTop, aoTop, tint);
    this.quad(mat, p0, p1, p2, p3, [0, 0], [uw, 0], [uw, ud], [0, ud], aoBot, aoBot, aoBot, aoBot, tint);
  }
  cylinder(mat, x, y, z, rBot, rTop, h, segs = 10, opt = {}) {
    const aoBot = opt.aoBot != null ? opt.aoBot : 0.80;
    const aoTop = opt.aoTop != null ? opt.aoTop : 1.0;
    const tint = opt.tint || [1, 1, 1];
    const tileV = Math.max(0.2, h * (opt.uvScale || 0.45));
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b0 = [x + c0 * rBot, y, z + s0 * rBot], b1 = [x + c1 * rBot, y, z + s1 * rBot];
      const t0 = [x + c0 * rTop, y + h, z + s0 * rTop], t1 = [x + c1 * rTop, y + h, z + s1 * rTop];
      const u0 = i / segs, u1 = (i + 1) / segs;
      if (rTop > 1e-4) {
        this.quad(mat, b1, b0, t0, t1, [u1, tileV], [u0, tileV], [u0, 0], [u1, 0], aoBot, aoBot, aoTop, aoTop, tint);
        this.tri(mat, [x, y + h, z], t1, t0, [0.5, 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5], aoTop, aoTop, aoTop, tint);
      } else {
        this.tri(mat, b1, b0, [x, y + h, z], [u1, tileV], [u0, tileV], [(u0 + u1) / 2, 0], aoBot, aoBot, aoTop, tint);
      }
      if (rBot > 1e-4) this.tri(mat, [x, y, z], b0, b1, [0.5, 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5], aoBot, aoBot, aoBot, tint);
    }
  }
  ellipsoid(mat, cx, cy, cz, rx, ry, rz, lat = 4, lon = 7, tint = [1, 1, 1]) {
    const pt = (la, lo) => {
      const phi = (la / lat) * Math.PI, theta = (lo / lon) * Math.PI * 2;
      return [cx + Math.cos(theta) * Math.sin(phi) * rx, cy + Math.cos(phi) * ry, cz + Math.sin(theta) * Math.sin(phi) * rz];
    };
    for (let la = 0; la < lat; la++) {
      for (let lo = 0; lo < lon; lo++) {
        const p00 = pt(la, lo), p10 = pt(la, lo + 1), p11 = pt(la + 1, lo + 1), p01 = pt(la + 1, lo);
        const ao = 1 - (la / lat) * 0.22;
        if (la === 0) this.tri(mat, p00, p11, p01, [0, 0], [1, 1], [0, 1], 1, ao, ao, tint);
        else if (la === lat - 1) this.tri(mat, p00, p10, p01, [0, 0], [1, 0], [0, 1], ao, ao, 0.75, tint);
        else this.quad(mat, p00, p10, p11, p01, [0, 0], [1, 0], [1, 1], [0, 1], ao, ao, ao * 0.94, ao * 0.94, tint);
      }
    }
  }
  limb(mat, a, b, rA, rB, segs = 6, opt = {}) {
    const tint = opt.tint || [1, 1, 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) return;
    const dir = [dx / len, dy / len, dz / len];
    const up = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let rx = up[1] * dir[2] - up[2] * dir[1], ry = up[2] * dir[0] - up[0] * dir[2], rz = up[0] * dir[1] - up[1] * dir[0];
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    const fx = dir[1] * rz - dir[2] * ry, fy = dir[2] * rx - dir[0] * rz, fz = dir[0] * ry - dir[1] * rx;
    const ring = (ctr, rad, i) => {
      const ang = (i / segs) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
      return [ctr[0] + (rx * ca + fx * sa) * rad, ctr[1] + (ry * ca + fy * sa) * rad, ctr[2] + (rz * ca + fz * sa) * rad];
    };
    for (let i = 0; i < segs; i++) {
      const a0 = ring(a, rA, i), a1 = ring(a, rA, i + 1), b0 = ring(b, rB, i), b1 = ring(b, rB, i + 1);
      this.quad(mat, a1, a0, b0, b1, [0, len], [1, len], [1, 0], [0, 0], 0.86, 0.86, 0.98, 0.98, tint);
    }
  }
  /* 圆弧形道路扇段（用于 90° 弯道） */
  arcRibbon(mat, cx, yBot, yTop, cz, rIn, rOut, a0, a1, segs = 10, tint = [1, 1, 1]) {
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + (a1 - a0) * (i / segs), t1 = a0 + (a1 - a0) * ((i + 1) / segs);
      const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      const in0B = [cx + c0 * rIn, yBot, cz + s0 * rIn], out0B = [cx + c0 * rOut, yBot, cz + s0 * rOut];
      const in1B = [cx + c1 * rIn, yBot, cz + s1 * rIn], out1B = [cx + c1 * rOut, yBot, cz + s1 * rOut];
      const in0T = [cx + c0 * rIn, yTop, cz + s0 * rIn], out0T = [cx + c0 * rOut, yTop, cz + s0 * rOut];
      const in1T = [cx + c1 * rIn, yTop, cz + s1 * rIn], out1T = [cx + c1 * rOut, yTop, cz + s1 * rOut];
      const u0 = i * 0.45, u1 = (i + 1) * 0.45, wUV = Math.max(0.25, (rOut - rIn) * 0.35);
      // 顶面
      this.quad(mat, in0T, out0T, out1T, in1T, [0, u0], [wUV, u0], [wUV, u1], [0, u1], 1, 1, 1, 1, tint);
      // 内外侧面
      this.quad(mat, out0B, out1B, out1T, out0T, [u0, 0.3], [u1, 0.3], [u1, 0], [u0, 0], 0.80, 0.80, 0.96, 0.96, tint);
      this.quad(mat, in1B, in0B, in0T, in1T, [u1, 0.3], [u0, 0.3], [u0, 0], [u1, 0], 0.80, 0.80, 0.96, 0.96, tint);
      // 底面
      this.quad(mat, in0B, in1B, out1B, out0B, [0, u0], [0, u1], [wUV, u1], [wUV, u0], 0.72, 0.72, 0.72, 0.72, tint);
    }
  }
}

class Asset {
  constructor(name) { this.name = name; this.parts = [new Part('root', [0, 0, 0])]; }
  get root() { return this.parts[0]; }
}

/* ================================================================
 * 2. 五类真实地图直道节段（统一 4.0m 沿 Z 轴拼接模数）
 * ================================================================ */

// 1. 古街青石板直道（old）— 错缝大青石板、中央暗沟与铁箅、两侧青石路缘与拴马桩
function buildRoadOldStraight() {
  const A = new Asset('SM_JZG_Road_Old_Straight'), R = A.root;
  const L = 4.0, W = 4.6;
  R.prism('bluestone', 0, -0.30, 0, W + 0.36, 0.34, L, { tint: [0.88, 0.88, 0.90] });
  // 错缝青石板铺装块（微错落高差与明暗变化）
  for (let row = 0; row < 4; row++) {
    const z = -1.5 + row * 1.0;
    const shift = (row % 2) * 0.28 - 0.14;
    for (let col = -1; col <= 1; col++) {
      const w = col === 0 ? 1.12 : 1.38;
      const x = col * 1.32 + (col === 0 ? 0 : shift * 0.4);
      const tone = ((row + col + 4) % 2) ? [1.05, 1.04, 1.01] : [0.94, 0.95, 0.97];
      R.prism('slate_plaza', x, 0.04, z, w, 0.06, 0.94, { tint: tone });
    }
  }
  // 两侧青石路缘石与排水边槽
  for (const sx of [-1, 1]) {
    R.prism('bluestone', sx * (W / 2 - 0.12), 0.04, 0, 0.34, 0.18, L, { tint: [1.06, 1.05, 1.02] });
    R.prism('bluestone', sx * (W / 2 - 0.42), 0.02, 0, 0.24, 0.05, L, { tint: [0.76, 0.78, 0.80] });
  }
  // 铁铸排水漏水箅 + 路侧青石拴马桩
  R.prism('metal', -1.88, 0.07, 0.0, 0.24, 0.03, 0.56);
  R.prism('metal', 1.88, 0.07, 0.0, 0.24, 0.03, 0.56);
  R.prism('bluestone', -2.26, 0.22, -1.35, 0.24, 0.62, 0.24);
  R.ellipsoid('bluestone', -2.26, 0.92, -1.35, 0.14, 0.14, 0.14, 4, 6, [1.08, 1.06, 1.02]);
  return A;
}

// 2. 省道沥青双车道直段（main，如 330 省道/白寺路）— 深灰沥青、双黄中线、白边线与混凝土路牙
function buildRoadMainStraight() {
  const A = new Asset('SM_JZG_Road_Main_Straight'), R = A.root;
  const L = 4.0, W = 6.8;
  // 路基垫层与沥青路面
  R.prism('concrete_modern', 0, -0.32, 0, W + 0.6, 0.34, L, { tint: [0.82, 0.83, 0.85] });
  R.prism('asphalt_road', 0, 0.02, 0, W, 0.08, L);
  // 双黄中心线
  for (const cx of [-0.11, 0.11]) {
    R.prism('gold_plaque', cx, 0.10, 0, 0.09, 0.015, L, { tint: [1.26, 1.10, 0.42] });
  }
  // 两侧白色边缘实线
  for (const sx of [-1, 1]) {
    R.prism('plaster', sx * (W / 2 - 0.34), 0.10, 0, 0.11, 0.015, L, { tint: [1.14, 1.14, 1.14] });
    // 混凝土路牙与路肩
    R.prism('concrete_modern', sx * (W / 2 + 0.18), 0.02, 0, 0.36, 0.20, L, { tint: [0.96, 0.96, 0.98] });
  }
  // 路侧反光警示柱
  for (const sx of [-1, 1]) {
    R.cylinder('plaster', sx * (W / 2 + 0.22), 0.22, -1.2, 0.055, 0.055, 0.62, 6, { tint: [1.12, 1.12, 1.12] });
    R.cylinder('redlacquer', sx * (W / 2 + 0.22), 0.62, -1.2, 0.06, 0.06, 0.16, 6, { tint: [1.28, 0.45, 0.38] });
  }
  return A;
}

// 3. 村镇水泥主街直段（vmain，如白浪路/码头村街）— 拉毛水泥板块、伸缩缝与青砖边沟
function buildRoadVmainStraight() {
  const A = new Asset('SM_JZG_Road_Vmain_Straight'), R = A.root;
  const L = 4.0, W = 5.4;
  R.prism('rammed_earth', 0, -0.32, 0, W + 0.8, 0.34, L, { tint: [0.85, 0.80, 0.72] });
  // 两块 2m 混凝土板（中间留横向伸缩缝）
  for (const pz of [-1.0, 1.0]) {
    R.prism('concrete_modern', 0, 0.02, pz, W, 0.09, 1.94, { tint: [1.02, 1.02, 1.00] });
  }
  R.prism('asphalt_road', 0, 0.05, 0, W, 0.065, 0.06); // 沥青填缝
  // 两侧青砖边沟与路缘石
  for (const sx of [-1, 1]) {
    R.prism('greybrick', sx * (W / 2 + 0.16), -0.02, 0, 0.32, 0.16, L);
    R.prism('bluestone', sx * (W / 2 + 0.36), 0.02, 0, 0.18, 0.18, L);
  }
  return A;
}

// 4. 古镇砖石小巷直段（lane，如平浪巷/南关巷）— 窄幅青砖条石巷道与排水明槽
function buildRoadLaneStraight() {
  const A = new Asset('SM_JZG_Road_Lane_Straight'), R = A.root;
  const L = 4.0, W = 3.0;
  R.prism('bluestone', 0, -0.28, 0, W + 0.24, 0.30, L, { tint: [0.88, 0.88, 0.90] });
  // 中间青石条板 + 两侧青砖人字碎拼
  R.prism('slate_plaza', 0, 0.02, 0, 1.15, 0.07, L, { tint: [1.05, 1.04, 1.00] });
  for (const sx of [-1, 1]) {
    R.prism('greybrick', sx * 0.94, 0.02, 0, 0.72, 0.06, L, { tint: [0.95, 0.95, 0.96] });
    R.prism('bluestone', sx * (W / 2 - 0.10), 0.02, 0, 0.24, 0.16, L);
  }
  return A;
}

// 5. 乡野夯土车辙道直段（track，如西岭山道/村巷土路）— 压实黄土双车辙、嵌地碎石与路肩野草
function buildRoadTrackStraight() {
  const A = new Asset('SM_JZG_Road_Track_Straight'), R = A.root;
  const L = 4.0, W = 3.4;
  R.prism('rammed_earth', 0, -0.28, 0, W + 0.5, 0.32, L, { wTop: W + 0.1, tint: [1.02, 0.94, 0.80] });
  // 中央微隆草埂 + 两侧压实车辙
  R.prism('rammed_earth', 0, 0.04, 0, 0.95, 0.05, L, { wTop: 0.65, tint: [0.96, 0.90, 0.76] });
  for (const sx of [-0.82, 0.82]) {
    R.prism('rammed_earth', sx, 0.02, 0, 0.66, 0.03, L, { tint: [0.78, 0.68, 0.54] });
  }
  // 路肩天然护坡石与野草丛
  const rocks = [[-1.72, -1.2], [1.75, -0.5], [-1.68, 0.9], [1.70, 1.35]];
  rocks.forEach(([rx, rz], i) => {
    R.ellipsoid('raw_rock', rx, 0.10, rz, 0.28, 0.16, 0.24, 3, 6, [0.92, 0.92, 0.90]);
    R.ellipsoid('pine_foliage', rx * 1.04, 0.16, rz + (i % 2 ? 0.35 : -0.35), 0.30, 0.18, 0.28, 3, 6, [1.08, 1.24, 0.78]);
  });
  return A;
}

/* ================================================================
 * 3. 多类型路口、90° 弯道与秦岭盘山青石阶梯（5 组）
 * ================================================================ */

// 6. 古街青石十字路口（road_old_cross）
function buildRoadOldCross() {
  const A = new Asset('SM_JZG_Road_Old_Cross'), R = A.root;
  const S = 7.2, W = 4.6;
  R.prism('bluestone', 0, -0.30, 0, W, 0.34, S);
  R.prism('bluestone', 0, -0.30, 0, S, 0.34, W);
  R.prism('slate_plaza', 0, 0.04, 0, W - 0.5, 0.06, S - 0.04, { tint: [1.02, 1.01, 0.99] });
  R.prism('slate_plaza', 0, 0.04, 0, S - 0.04, 0.06, W - 0.5, { tint: [1.02, 1.01, 0.99] });
  // 十字路口中央八角青石拼花
  R.cylinder('bluestone', 0, 0.09, 0, 1.45, 1.42, 0.03, 8, { tint: [1.10, 1.08, 1.04] });
  R.cylinder('slate_plaza', 0, 0.11, 0, 0.92, 0.90, 0.02, 8, { tint: [0.88, 0.90, 0.94] });
  // 四角青石圆角路缘与防撞石墩
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    R.prism('bluestone', sx * 2.95, -0.30, sz * 2.95, 1.32, 0.52, 1.32);
    R.cylinder('bluestone', sx * 2.48, 0.22, sz * 2.48, 0.18, 0.15, 0.56, 8, { tint: [1.08, 1.06, 1.02] });
  }
  return A;
}

// 7. 省道沥青十字路口（road_main_cross）— 四向斑马线、停止线与圆角安全岛
function buildRoadMainCross() {
  const A = new Asset('SM_JZG_Road_Main_Cross'), R = A.root;
  const S = 10.4, W = 6.8;
  R.prism('concrete_modern', 0, -0.32, 0, S, 0.34, S, { tint: [0.86, 0.87, 0.89] });
  R.prism('asphalt_road', 0, 0.02, 0, W, 0.08, S);
  R.prism('asphalt_road', 0, 0.02, 0, S, 0.08, W);
  // 四角人行道安全岛路缘
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    R.prism('concrete_modern', sx * 4.30, 0.02, sz * 4.30, 1.80, 0.20, 1.80, { tint: [0.98, 0.98, 1.00] });
    R.cylinder('plaster', sx * 3.65, 0.22, sz * 3.65, 0.06, 0.06, 0.58, 6);
    R.cylinder('redlacquer', sx * 3.65, 0.58, sz * 3.65, 0.065, 0.065, 0.14, 6);
  }
  // 四面人行横道斑马线与停止线
  for (const dir of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      R.prism('plaster', i * 0.82, 0.10, dir * 3.95, 0.38, 0.015, 1.35, { tint: [1.14, 1.14, 1.14] });
      R.prism('plaster', dir * 3.95, 0.10, i * 0.82, 1.35, 0.015, 0.38, { tint: [1.14, 1.14, 1.14] });
    }
    R.prism('plaster', 0, 0.10, dir * 4.90, W - 0.6, 0.015, 0.16, { tint: [1.14, 1.14, 1.14] });
    R.prism('plaster', dir * 4.90, 0.10, 0, 0.16, 0.015, W - 0.6, { tint: [1.14, 1.14, 1.14] });
  }
  return A;
}

// 8. 省道沥青丁字路口（road_main_tee）
function buildRoadMainTee() {
  const A = new Asset('SM_JZG_Road_Main_Tee'), R = A.root;
  const S = 10.4, W = 6.8;
  R.prism('concrete_modern', 0, -0.32, 0, S, 0.34, S, { tint: [0.86, 0.87, 0.89] });
  R.prism('asphalt_road', 0, 0.02, 0, S, 0.08, W);
  R.prism('asphalt_road', 0, 0.02, 1.8, W, 0.08, 6.8);
  // 北侧直通路缘与防撞护栏
  R.prism('concrete_modern', 0, 0.02, -4.30, S, 0.20, 1.80, { tint: [0.98, 0.98, 1.00] });
  for (let gx = -4.2; gx <= 4.2; gx += 2.1) {
    R.prism('steel_blade', gx, 0.22, -3.72, 0.10, 0.68, 0.10);
  }
  R.prism('steel_blade', 0, 0.66, -3.65, 9.2, 0.24, 0.08, { tint: [1.05, 1.08, 1.12] });
  // 南侧两角安全岛
  for (const sx of [-1, 1]) {
    R.prism('concrete_modern', sx * 4.30, 0.02, 4.30, 1.80, 0.20, 1.80, { tint: [0.98, 0.98, 1.00] });
  }
  // 主路黄虚线 + 南岔口斑马线
  for (const ox of [-3.6, 0, 3.6]) R.prism('gold_plaque', ox, 0.10, 0, 1.8, 0.015, 0.12, { tint: [1.26, 1.10, 0.42] });
  for (let i = -3; i <= 3; i++) {
    R.prism('plaster', i * 0.82, 0.10, 3.95, 0.38, 0.015, 1.35, { tint: [1.14, 1.14, 1.14] });
  }
  R.prism('plaster', 0, 0.10, 4.90, W - 0.6, 0.015, 0.16, { tint: [1.14, 1.14, 1.14] });
  return A;
}

// 9. 省道沥青 90° 弯道（road_main_curve）— 平滑圆弧沥青路面、随弧黄白标线与外弯防撞栏
function buildRoadMainCurve() {
  const A = new Asset('SM_JZG_Road_Main_Curve'), R = A.root;
  const cx = -4.8, cz = -4.8;
  const rIn = 1.6, rOut = 8.4, rMid = (rIn + rOut) / 2;
  // 圆弧路基与沥青路面
  R.arcRibbon('concrete_modern', cx, -0.32, 0.02, cz, rIn - 0.4, rOut + 0.4, 0, Math.PI / 2, 12, [0.84, 0.85, 0.88]);
  R.arcRibbon('asphalt_road', cx, 0.02, 0.10, cz, rIn, rOut, 0, Math.PI / 2, 12);
  // 内外弧形路缘石
  R.arcRibbon('concrete_modern', cx, 0.02, 0.22, cz, rIn - 0.35, rIn, 0, Math.PI / 2, 12, [0.98, 0.98, 1.0]);
  R.arcRibbon('concrete_modern', cx, 0.02, 0.22, cz, rOut, rOut + 0.35, 0, Math.PI / 2, 12, [0.98, 0.98, 1.0]);
  // 随弧双黄中心线与白边线
  R.arcRibbon('gold_plaque', cx, 0.10, 0.115, cz, rMid - 0.14, rMid - 0.05, 0, Math.PI / 2, 12, [1.26, 1.10, 0.42]);
  R.arcRibbon('gold_plaque', cx, 0.10, 0.115, cz, rMid + 0.05, rMid + 0.14, 0, Math.PI / 2, 12, [1.26, 1.10, 0.42]);
  R.arcRibbon('plaster', cx, 0.10, 0.115, cz, rIn + 0.26, rIn + 0.38, 0, Math.PI / 2, 12, [1.14, 1.14, 1.14]);
  R.arcRibbon('plaster', cx, 0.10, 0.115, cz, rOut - 0.38, rOut - 0.26, 0, Math.PI / 2, 12, [1.14, 1.14, 1.14]);
  // 外弯警示柱与防撞波形护栏
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    const gx = cx + Math.cos(a) * (rOut + 0.22), gz = cz + Math.sin(a) * (rOut + 0.22);
    R.cylinder('steel_blade', gx, 0.22, gz, 0.06, 0.055, 0.72, 6);
    if (i < 6) {
      const a2 = ((i + 1) / 6) * (Math.PI / 2);
      const gx2 = cx + Math.cos(a2) * (rOut + 0.14), gz2 = cz + Math.sin(a2) * (rOut + 0.14);
      R.limb('steel_blade', [gx - Math.cos(a) * 0.08, 0.72, gz - Math.sin(a) * 0.08], [gx2, 0.72, gz2], 0.08, 0.08, 5, { tint: [1.06, 1.08, 1.12] });
    }
  }
  return A;
}

// 10. 秦岭盘山青石阶梯山道（road_mountain_steps）
function buildRoadMountainSteps() {
  const A = new Asset('SM_JZG_Road_Mountain_Steps'), R = A.root;
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const z = 2.7 - i * 0.60;
    const topY = 0.22 + i * 0.22;
    const tone = i % 2 ? [1.04, 1.03, 1.00] : [0.92, 0.93, 0.95];
    R.prism('bluestone', 0, -0.35, z, 2.8, topY + 0.35, 0.64, { tint: tone });
    // 两侧毛石矮护坎
    for (const sx of [-1.52, 1.52]) {
      R.prism('raw_rock', sx, -0.35, z, 0.42, topY + 0.56, 0.64, { tint: [0.90, 0.90, 0.88] });
    }
  }
  // 左侧护坡原木扶手栏杆
  for (let p = 0; p < 4; p++) {
    const z = 2.4 - p * 1.65, y = 0.35 + p * 0.60;
    R.cylinder('timber', -1.52, y, z, 0.08, 0.07, 1.02, 6);
    if (p < 3) {
      R.limb('timber', [-1.52, y + 0.88, z], [-1.52, y + 1.48, z - 1.65], 0.055, 0.055, 6);
    }
  }
  return A;
}

/* ================================================================
 * 4. 路网配套基础设施 4 件套（涵洞 / 沿江驳岸 / 指路牌 / 公路护栏）
 * ================================================================ */

// 11. 石拱过水路涵洞（road_culvert）— 乡道/村道跨小溪沟渠
function buildRoadCulvert() {
  const A = new Asset('SM_JZG_Road_Culvert'), R = A.root;
  // 下方沟渠底铺石与两侧厚石拱墩
  R.prism('bluestone', 0, -1.35, 0, 5.4, 0.25, 5.2, { tint: [0.80, 0.82, 0.84] });
  R.prism('water_jade', 0, -1.10, 0, 2.1, 0.14, 5.1);
  for (const sx of [-1.75, 1.75]) {
    R.prism('bluestone', sx, -1.10, 0, 1.9, 1.65, 4.6, { tint: [0.92, 0.92, 0.94] });
  }
  // 涵洞上方拱券石块与桥顶路面（沿 X 轴行车，水流沿 Z 轴穿过）
  const segs = 7;
  for (let i = 0; i < segs; i++) {
    const a = (i / (segs - 1)) * Math.PI;
    const x = Math.cos(a) * 1.15, y = -0.35 + Math.sin(a) * 0.95;
    R.prism('bluestone', x, y, 0, 0.56, 0.38, 4.7, { tint: i % 2 ? [1.05, 1.04, 1.0] : [0.92, 0.92, 0.94] });
  }
  // 顶部行车混凝土路面与两侧石护墙
  R.prism('concrete_modern', 0, 0.52, 0, 5.4, 0.24, 4.5);
  for (const sz of [-2.12, 2.12]) {
    R.prism('bluestone', 0, 0.76, sz, 5.4, 0.62, 0.34, { tint: [1.05, 1.04, 1.02] });
    R.prism('bluestone', 0, 1.38, sz, 5.5, 0.10, 0.42);
  }
  return A;
}

// 12. 沿江青石护岸驳岸（road_embankment）— 4m 模数，丹江滨河路专用
function buildRoadEmbankment() {
  const A = new Asset('SM_JZG_Road_Embankment'), R = A.root;
  const L = 4.0;
  // 深入河床的收分青石挡土大堤
  R.prism('bluestone', 0, -1.85, 0, L, 2.25, 2.35, { dTop: 1.75, tint: [0.88, 0.89, 0.92] });
  // 压顶石板与滨河步道
  R.prism('slate_plaza', 0, 0.40, 0, L, 0.14, 1.95, { tint: [1.05, 1.04, 1.02] });
  // 两个方形泄水孔
  for (const sx of [-1.05, 1.05]) {
    R.prism('metal', sx, -0.55, 1.02, 0.34, 0.32, 0.14, { tint: [0.45, 0.48, 0.52] });
  }
  // 临江望柱石桩与铁链护栏
  for (const sx of [-1.8, 0, 1.8]) {
    R.prism('bluestone', sx, 0.54, 0.78, 0.26, 0.92, 0.26);
    R.ellipsoid('bluestone', sx, 1.54, 0.78, 0.13, 0.13, 0.13, 4, 6, [1.08, 1.06, 1.02]);
  }
  R.limb('metal', [-1.8, 1.24, 0.78], [0, 1.08, 0.78], 0.035, 0.035, 6);
  R.limb('metal', [0, 1.08, 0.78], [1.8, 1.24, 0.78], 0.035, 0.035, 6);
  return A;
}

// 13. 省道与古镇指路牌里程碑（road_signpost）
function buildRoadSignpost() {
  const A = new Asset('SM_JZG_Road_Signpost'), R = A.root;
  // 混凝土底座与镀锌钢双立柱交通指路牌
  R.prism('concrete_modern', -0.45, -0.25, 0, 2.2, 0.42, 0.95);
  for (const sx of [-1.15, 0.25]) {
    R.cylinder('steel_blade', sx, 0.17, 0, 0.075, 0.068, 3.65, 8);
  }
  // 蓝底白框省道交通指路大牌
  R.prism('plaster', -0.45, 2.55, 0, 2.35, 1.28, 0.12, { tint: [1.12, 1.12, 1.12] });
  R.prism('glaze_blue', -0.45, 2.63, 0.04, 2.18, 1.12, 0.08, { tint: [0.85, 1.02, 1.25] });
  R.prism('plaster', -0.45, 3.32, 0.09, 1.65, 0.14, 0.03);
  R.prism('plaster', -0.45, 2.98, 0.09, 1.42, 0.12, 0.03);
  // 旁边配套公路石质里程碑（S330）
  R.prism('concrete_modern', 1.45, -0.20, 0.15, 0.62, 0.28, 0.46);
  R.prism('plaster', 1.45, 0.08, 0.15, 0.48, 0.85, 0.22, { tint: [1.08, 1.08, 1.06] });
  R.prism('redlacquer', 1.45, 0.65, 0.27, 0.42, 0.22, 0.03);
  return A;
}

// 14. 公路波形防撞护栏与路桩（road_guardrail）— 4m 标准无缝模数
function buildRoadGuardrail() {
  const A = new Asset('SM_JZG_Road_Guardrail'), R = A.root;
  const L = 4.0;
  // 混凝土路缘基座
  R.prism('concrete_modern', 0, -0.22, 0, L, 0.36, 0.56, { tint: [0.96, 0.96, 0.98] });
  // 3 根立柱 + 防阻块
  for (const sx of [-1.65, 0, 1.65]) {
    R.cylinder('steel_blade', sx, 0.14, 0, 0.065, 0.06, 0.86, 8);
    R.prism('metal', sx, 0.62, 0.10, 0.14, 0.24, 0.14);
  }
  // 双波钢质防撞横梁（无缝 4.0m）
  R.prism('steel_blade', 0, 0.60, 0.20, L, 0.12, 0.07, { tint: [1.08, 1.10, 1.14] });
  R.prism('steel_blade', 0, 0.76, 0.20, L, 0.12, 0.07, { tint: [1.04, 1.06, 1.10] });
  R.prism('metal', 0, 0.68, 0.17, L, 0.08, 0.05);
  // 反光轮廓标
  for (const sx of [-1.65, 1.65]) {
    R.prism('gold_plaque', sx, 0.86, 0.23, 0.14, 0.08, 0.05, { tint: [1.32, 1.12, 0.35] });
  }
  return A;
}

/* ================================================================
 * 5. glTF 2.0 GLB 导出与自动 QA
 * ================================================================ */
function exportGlb(asset, matSets, outPath) {
  const binParts = [];
  let byteLen = 0;
  const bufferViews = [], accessors = [], images = [], textures = [], materials = [], meshes = [], nodes = [];
  const matIndexByName = new Map();

  function addBV(buf, target) {
    const pad = (4 - (byteLen % 4)) % 4;
    if (pad) { binParts.push(Buffer.alloc(pad)); byteLen += pad; }
    const idx = bufferViews.length;
    const bv = { buffer: 0, byteOffset: byteLen, byteLength: buf.length };
    if (target) bv.target = target;
    bufferViews.push(bv);
    binParts.push(buf); byteLen += buf.length;
    return idx;
  }
  function addTex(png) {
    const bv = addBV(png);
    const imgIdx = images.length; images.push({ bufferView: bv, mimeType: 'image/png' });
    const texIdx = textures.length; textures.push({ sampler: 0, source: imgIdx });
    return texIdx;
  }

  let totalVerts = 0, totalTris = 0, nanCount = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const part of asset.parts) {
    const primitives = [];
    for (const [matName, data] of part.prims.entries()) {
      if (!data.pos.length) continue;
      let matIdx = matIndexByName.get(matName);
      if (matIdx == null) {
        const ms = matSets[matName];
        if (!ms) throw new Error('Unknown mat: ' + matName);
        const bcTex = addTex(ms.baseColorPng), norTex = addTex(ms.normalPng), ormTex = addTex(ms.ormPng);
        matIdx = materials.length;
        materials.push({
          name: 'M_' + matName,
          pbrMetallicRoughness: {
            baseColorTexture: { index: bcTex },
            metallicRoughnessTexture: { index: ormTex },
            metallicFactor: 1.0,
            roughnessFactor: 1.0
          },
          normalTexture: { index: norTex, scale: 1.0 },
          occlusionTexture: { index: ormTex, strength: 0.72 }
        });
        matIndexByName.set(matName, matIdx);
      }
      const posArr = new Float32Array(data.pos), norArr = new Float32Array(data.nor);
      const uvArr = new Float32Array(data.uv), colArr = new Float32Array(data.col);
      const vCount = posArr.length / 3;
      totalVerts += vCount; totalTris += Math.floor(vCount / 3);
      let pMinX = Infinity, pMinY = Infinity, pMinZ = Infinity, pMaxX = -Infinity, pMaxY = -Infinity, pMaxZ = -Infinity;
      for (let i = 0; i < posArr.length; i += 3) {
        const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) nanCount++;
        if (x < pMinX) pMinX = x; if (y < pMinY) pMinY = y; if (z < pMinZ) pMinZ = z;
        if (x > pMaxX) pMaxX = x; if (y > pMaxY) pMaxY = y; if (z > pMaxZ) pMaxZ = z;
      }
      if (pMinX < minX) minX = pMinX; if (pMinY < minY) minY = pMinY; if (pMinZ < minZ) minZ = pMinZ;
      if (pMaxX > maxX) maxX = pMaxX; if (pMaxY > maxY) maxY = pMaxY; if (pMaxZ > maxZ) maxZ = pMaxZ;
      const bvPos = addBV(Buffer.from(posArr.buffer, posArr.byteOffset, posArr.byteLength), 34962);
      const bvNor = addBV(Buffer.from(norArr.buffer, norArr.byteOffset, norArr.byteLength), 34962);
      const bvUv = addBV(Buffer.from(uvArr.buffer, uvArr.byteOffset, uvArr.byteLength), 34962);
      const bvCol = addBV(Buffer.from(colArr.buffer, colArr.byteOffset, colArr.byteLength), 34962);
      const accPos = accessors.length; accessors.push({ bufferView: bvPos, componentType: 5126, count: vCount, type: 'VEC3', min: [pMinX, pMinY, pMinZ], max: [pMaxX, pMaxY, pMaxZ] });
      const accNor = accessors.length; accessors.push({ bufferView: bvNor, componentType: 5126, count: vCount, type: 'VEC3' });
      const accUv = accessors.length; accessors.push({ bufferView: bvUv, componentType: 5126, count: vCount, type: 'VEC2' });
      const accCol = accessors.length; accessors.push({ bufferView: bvCol, componentType: 5126, count: vCount, type: 'VEC3' });
      primitives.push({ attributes: { POSITION: accPos, NORMAL: accNor, TEXCOORD_0: accUv, COLOR_0: accCol }, material: matIdx, mode: 4 });
    }
    if (!primitives.length) continue;
    meshes.push({ name: part.name, primitives });
    nodes.push({ name: part.name, mesh: meshes.length - 1 });
  }
  const binBuf = Buffer.concat(binParts);
  const gltf = {
    asset: { version: '2.0', generator: 'Jingziguan Multi-Type Road Network PBR Pipeline' },
    scene: 0, scenes: [{ name: asset.name, nodes: nodes.map((_, i) => i) }], nodes,
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images, textures, materials, meshes, buffers: [{ byteLength: binBuf.length }], bufferViews, accessors
  };
  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
  const jHead = Buffer.alloc(8); jHead.writeUInt32LE(jsonBuf.length, 0); jHead.writeUInt32LE(0x4e4f534a, 4);
  const bHead = Buffer.alloc(8); bHead.writeUInt32LE(binBuf.length, 0); bHead.writeUInt32LE(0x004e4942, 4);
  const glb = Buffer.concat([header, jHead, jsonBuf, bHead, binBuf]);
  fs.writeFileSync(outPath, glb);
  const dims = [+(maxX - minX).toFixed(2), +(maxY - minY).toFixed(2), +(maxZ - minZ).toFixed(2)];
  return {
    file: path.relative(WAR_V3_DIR, outPath).replace(/\\/g, '/'),
    kb: +(glb.length / 1024).toFixed(1), triangles: totalTris, materials: materials.length,
    dimsM: dims, minY: +minY.toFixed(2), pass: nanCount === 0 && minY <= 0.10
  };
}

const matSets = TEX.generateAllMaterialSets();
// 同步导出新增的 asphalt_road 贴图到 pbr-textures 与 art-lab/textures
for (const dir of [path.join(WAR_V3_DIR, 'pbr-textures'), path.resolve(__dirname, '..', 'textures')]) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'asphalt_road_basecolor.png'), matSets.asphalt_road.baseColorPng);
  fs.writeFileSync(path.join(dir, 'asphalt_road_normal.png'), matSets.asphalt_road.normalPng);
  fs.writeFileSync(path.join(dir, 'asphalt_road_orm.png'), matSets.asphalt_road.ormPng);
}

const jobs = [
  { id: 'road_old_straight', file: 'SM_JZG_Road_Old_Straight.glb', b: buildRoadOldStraight() },
  { id: 'road_main_straight', file: 'SM_JZG_Road_Main_Straight.glb', b: buildRoadMainStraight() },
  { id: 'road_vmain_straight', file: 'SM_JZG_Road_Vmain_Straight.glb', b: buildRoadVmainStraight() },
  { id: 'road_lane_straight', file: 'SM_JZG_Road_Lane_Straight.glb', b: buildRoadLaneStraight() },
  { id: 'road_track_straight', file: 'SM_JZG_Road_Track_Straight.glb', b: buildRoadTrackStraight() },
  { id: 'road_old_cross', file: 'SM_JZG_Road_Old_Cross.glb', b: buildRoadOldCross() },
  { id: 'road_main_cross', file: 'SM_JZG_Road_Main_Cross.glb', b: buildRoadMainCross() },
  { id: 'road_main_tee', file: 'SM_JZG_Road_Main_Tee.glb', b: buildRoadMainTee() },
  { id: 'road_main_curve', file: 'SM_JZG_Road_Main_Curve.glb', b: buildRoadMainCurve() },
  { id: 'road_mountain_steps', file: 'SM_JZG_Road_Mountain_Steps.glb', b: buildRoadMountainSteps() },
  { id: 'road_culvert', file: 'SM_JZG_Road_Culvert.glb', b: buildRoadCulvert() },
  { id: 'road_embankment', file: 'SM_JZG_Road_Embankment.glb', b: buildRoadEmbankment() },
  { id: 'road_signpost', file: 'SM_JZG_Road_Signpost.glb', b: buildRoadSignpost() },
  { id: 'road_guardrail', file: 'SM_JZG_Road_Guardrail.glb', b: buildRoadGuardrail() }
];

console.log('=== MULTI-TYPE ROAD NETWORK 14 PBR ASSETS QA ===');
let fail = 0;
const report = [];
for (const j of jobs) {
  const out = path.join(PBR_ASSETS_DIR, j.file);
  const res = exportGlb(j.b, matSets, out);
  res.id = j.id;
  fs.copyFileSync(out, path.join(ART_ASSETS_DIR, j.file));
  report.push(res);
  if (!res.pass) fail++;
  console.log(`  [${res.pass ? 'PASS' : 'FAIL'}] ${res.file.padEnd(44)} ${String(res.triangles).padStart(5)} tris  ${String(res.kb).padStart(7)} KB  mats=${res.materials}  dims=${res.dimsM.join('x')}m  minY=${res.minY}`);
}
fs.writeFileSync(path.join(PBR_ASSETS_DIR, 'roads-qa-report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), assets: report }, null, 2), 'utf8');
if (fail > 0) process.exit(1);
console.log(`\nALL ${report.length} ROAD NETWORK PBR ASSETS PASSED!`);
