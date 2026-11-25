'use strict';

/* Jingziguan V3 — 原经济地图全量现代地标、现代/新中式楼房与玩家经济建筑 PBR 进化生成器（24 组）
 * 来源考据：app/public/town3d.js (MODERN / modernBuilding / unitBuilding / SHOPC)
 * 输出至：app/public/war-v3/pbr-assets/SM_JZG_Econ_*.glb + art-lab/assets/
 */
const fs = require('fs');
const path = require('path');
const TEX = require('./pbr-textures.js');

const WAR_V3_DIR = path.resolve(__dirname, '..', '..', 'app', 'public', 'war-v3');
const PBR_ASSETS_DIR = path.join(WAR_V3_DIR, 'pbr-assets');
const ART_ASSETS_DIR = path.resolve(__dirname, '..', 'assets');
[PBR_ASSETS_DIR, ART_ASSETS_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

/* ================================================================
 * 1. 通用多节点 PBR 建筑构建器（兼顾古镇木构与现代幕墙/玻璃/彩钢）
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
  ellipsoid(mat, cx, cy, cz, rx, ry, rz, lat = 5, lon = 8, tint = [1, 1, 1]) {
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
  chineseRoof(x, y, z, w, d, rise, opt = {}) {
    const mat = opt.mat || 'claytile', ry = opt.ry || 0, isHip = opt.style !== 'gable';
    const steps = opt.steps || 4, cornerLift = opt.cornerLift != null ? opt.cornerLift : rise * 0.22;
    const hw = w / 2, hd = d / 2, ridgeHW = isHip ? Math.max(0.15, hw - hd * 0.44) : hw;
    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const surfY = (u, k) => rise * Math.pow(1 - u, 1.44) + cornerLift * Math.pow(u, 2.8) * Math.pow(k, 2.1);
    const cols = 5, tint = opt.tint || [1, 1, 1];
    for (const dir of [1, -1]) {
      for (let i = 0; i < steps; i++) {
        const u0 = i / steps, u1 = (i + 1) / steps;
        const xS0 = ridgeHW + (hw - ridgeHW) * u0, xS1 = ridgeHW + (hw - ridgeHW) * u1;
        const z0 = dir * u0 * hd, z1 = dir * u1 * hd;
        for (let j = 0; j < cols; j++) {
          const t0 = -1 + (2 * j) / cols, t1 = -1 + (2 * (j + 1)) / cols;
          const p00 = xf(t0 * xS0, surfY(u0, Math.abs(t0)), z0), p10 = xf(t1 * xS0, surfY(u0, Math.abs(t1)), z0);
          const p11 = xf(t1 * xS1, surfY(u1, Math.abs(t1)), z1), p01 = xf(t0 * xS1, surfY(u1, Math.abs(t0)), z1);
          const uu0 = (t0 * xS1 + hw) * 0.45, uu1 = (t1 * xS1 + hw) * 0.45;
          if (dir === 1) {
            this.quad(mat, p01, p11, p10, p00, [uu0, u1 * hd * 0.5], [uu1, u1 * hd * 0.5], [uu1, u0 * hd * 0.5], [uu0, u0 * hd * 0.5], 0.88, 0.88, 1, 1, tint);
            this.quad('timber', [p00[0], p00[1] - 0.06, p00[2]], [p10[0], p10[1] - 0.06, p10[2]], [p11[0], p11[1] - 0.06, p11[2]], [p01[0], p01[1] - 0.06, p01[2]], [0, 0], [1, 0], [1, 1], [0, 1], 0.5, 0.5, 0.45, 0.45);
          } else {
            this.quad(mat, p11, p01, p00, p10, [uu1, u1 * hd * 0.5], [uu0, u1 * hd * 0.5], [uu0, u0 * hd * 0.5], [uu1, u0 * hd * 0.5], 0.88, 0.88, 1, 1, tint);
            this.quad('timber', [p10[0], p10[1] - 0.06, p10[2]], [p00[0], p00[1] - 0.06, p00[2]], [p01[0], p01[1] - 0.06, p01[2]], [p11[0], p11[1] - 0.06, p11[2]], [0, 0], [1, 0], [1, 1], [0, 1], 0.5, 0.5, 0.45, 0.45);
          }
        }
      }
    }
    if (isHip) {
      for (const dir of [1, -1]) {
        for (let i = 0; i < steps; i++) {
          const u0 = i / steps, u1 = (i + 1) / steps;
          const x0 = dir * (ridgeHW + (hw - ridgeHW) * u0), x1 = dir * (ridgeHW + (hw - ridgeHW) * u1);
          const zS0 = u0 * hd, zS1 = u1 * hd;
          for (let j = 0; j < 3; j++) {
            const t0 = -1 + (2 * j) / 3, t1 = -1 + (2 * (j + 1)) / 3;
            const p00 = xf(x0, surfY(u0, Math.abs(t0)), t0 * zS0), p10 = xf(x0, surfY(u0, Math.abs(t1)), t1 * zS0);
            const p11 = xf(x1, surfY(u1, Math.abs(t1)), t1 * zS1), p01 = xf(x1, surfY(u1, Math.abs(t0)), t0 * zS1);
            if (dir === 1) this.quad(mat, p11, p01, p00, p10, [0, 1], [1, 1], [1, 0], [0, 0], 0.9, 0.9, 1, 1, tint);
            else this.quad(mat, p01, p11, p10, p00, [0, 1], [1, 1], [1, 0], [0, 0], 0.9, 0.9, 1, 1, tint);
          }
        }
      }
    }
    if (!opt.noRidge) {
      const pr = xf(0, rise - 0.02, 0);
      this.prism('bluestone', pr[0], pr[1], pr[2], ridgeHW * 2 + 0.14, 0.20, 0.18, { ry, tint: [0.68, 0.70, 0.74] });
    }
  }
  horseWall(x, y, z, depth, baseH, ry = 0, tiers = 2, wallMat = 'plaster') {
    const thick = 0.24;
    this.prism('greybrick', x, y, z, thick + 0.04, 0.65, depth + 0.04, { ry });
    this.prism(wallMat, x, y + 0.65, z, thick, baseH - 0.65, depth, { ry });
    for (let k = 0; k < tiers; k++) {
      const td = depth * (1 - k * 0.28), th = 0.34, relY = baseH + k * th;
      this.prism(wallMat, x, y + relY, z, thick, th, td, { ry });
      this.prism('claytile', x, y + relY + th, z, thick + 0.18, 0.09, td + 0.18, { ry, wTop: thick + 0.08 });
    }
  }
  pine(x, y, z, sc = 1.0) {
    this.cylinder('timber', x, y, z, 0.16 * sc, 0.09 * sc, 1.35 * sc, 7);
    [{ y: 0.95, r: 1.15, h: 0.85 }, { y: 1.55, r: 0.88, h: 0.76 }, { y: 2.10, r: 0.55, h: 0.62 }].forEach((tr) => {
      this.cylinder('pine_foliage', x, y + tr.y * sc, z, tr.r * sc, 0.08 * sc, tr.h * sc, 7);
    });
  }
  /* 现代平顶楼主体（真石漆墙体 + 层间腰线 + 铝合金玻璃带形窗 + 女儿墙压顶） */
  modernBlock(x, y, z, w, d, floors, opt = {}) {
    const fh = opt.fh || 2.85, H = floors * fh;
    const wallMat = opt.wallMat || 'concrete_modern';
    const wallTint = opt.wallTint || [1, 1, 1];
    this.prism('bluestone', x, y, z, w + 0.28, 0.32, d + 0.28);
    const y0 = y + 0.32;
    this.prism(wallMat, x, y0, z, w, H, d, { tint: wallTint });
    for (let k = 1; k < floors; k++) {
      this.prism(opt.bandMat || 'concrete_modern', x, y0 + k * fh - 0.12, z, w + 0.18, 0.22, d + 0.18, { tint: opt.bandTint || [0.86, 0.85, 0.82] });
    }
    const nWin = Math.max(3, Math.round(w / 2.2));
    for (let k = opt.skipGroundWin ? 1 : 0; k < floors; k++) {
      for (let i = 0; i < nWin; i++) {
        if (k === 0 && opt.door && i === Math.floor(nWin / 2)) continue;
        const wx = x - w / 2 + (i + 0.5) * (w / nWin);
        const ww = (w / nWin) * 0.62;
        this.prism('glass_modern', wx, y0 + k * fh + 0.78, z + d / 2 + 0.04, ww, 1.32, 0.08);
        this.prism('glass_modern', wx, y0 + k * fh + 0.78, z - d / 2 - 0.04, ww, 1.32, 0.08);
      }
      this.prism('glass_modern', x + w / 2 + 0.04, y0 + k * fh + 0.78, z, 0.08, 1.32, d * 0.42);
      this.prism('glass_modern', x - w / 2 - 0.04, y0 + k * fh + 0.78, z, 0.08, 1.32, d * 0.42);
    }
    if (opt.door) {
      this.prism('glass_modern', x, y0, z + d / 2 + 0.05, 1.85, 2.25, 0.10);
      this.prism(opt.doorMat || 'metal', x, y0 + 2.25, z + d / 2 + 0.25, 2.25, 0.18, 0.55);
    }
    // 屋顶女儿墙与压顶
    this.prism('concrete_modern', x, y0 + H, z, w + 0.26, 0.45, d + 0.26, { tint: [0.88, 0.86, 0.82] });
    this.prism('slate_plaza', x, y0 + H + 0.12, z, w - 0.24, 0.14, d - 0.24);
    return y0 + H + 0.26;
  }
}

class EconAsset {
  constructor(name) { this.name = name; this.parts = []; }
  addPart(name, pivot = [0, 0, 0]) { const p = new Part(name, pivot); this.parts.push(p); return p; }
}

/* ================================================================
 * 2. 7 组原经济地图现代/特色地标 (MODERN)
 * ================================================================ */

function buildEconPost() {
  const A = new EconAsset('SM_JZG_Econ_PostOffice');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 10.2, 0.42, 9.6);
  const topY = P.modernBlock(0, 0.07, -0.85, 8.4, 5.4, 2, { door: true, bandMat: 'glaze_green', bandTint: [0.95, 1.08, 0.95] });
  // 邮政绿门头与金字牌匾
  P.prism('glaze_green', 0, 2.95, 2.02, 7.8, 0.92, 0.36);
  P.prism('gold_plaque', 0, 3.16, 2.22, 4.6, 0.50, 0.08);
  // 门口标志性圆柱绿邮筒 + 石台阶 + 屋顶水箱
  P.cylinder('glaze_green', 3.45, 0.07, 3.35, 0.44, 0.44, 1.75, 12);
  P.prism('glaze_green', 3.45, 1.82, 3.35, 0.96, 0.18, 0.96, { tint: [0.85, 0.95, 0.85] });
  P.prism('metal', 3.45, 1.25, 3.78, 0.46, 0.10, 0.06);
  P.prism('bluestone', -3.05, 0.07, 3.15, 1.65, 0.48, 1.05);
  P.cylinder('steel_blade', 0, topY, -1.15, 0.72, 0.72, 1.15, 10);
  return A;
}

function buildEconTeahouse() {
  const A = new EconAsset('SM_JZG_Econ_Teahouse');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 10.6, 0.45, 10.2);
  // 一层木构敞口茶堂
  P.prism('bluestone', 0, 0.10, -0.95, 9.2, 0.42, 6.2);
  P.prism('timber', 0, 0.52, -0.95, 8.6, 3.05, 5.6);
  P.prism('redlacquer', 0, 0.52, 1.88, 2.4, 2.45, 0.16);
  P.prism('gold_plaque', 0, 3.15, 2.08, 3.2, 0.54, 0.10);
  // 二层外廊木栏杆 + 花窗
  const y2 = 3.57;
  P.prism('timber', 0, y2, -0.85, 8.0, 2.55, 4.9, { tint: [1.08, 1.02, 0.96] });
  P.prism('timber', 0, y2 + 0.52, 2.05, 8.2, 0.12, 0.14);
  P.prism('timber', 0, y2 + 0.08, 2.05, 8.2, 0.44, 0.08);
  for (const cx of [-3.6, -1.2, 1.2, 3.6]) P.cylinder('redlacquer', cx, y2, 2.05, 0.11, 0.10, 2.55, 8);
  P.chineseRoof(0, y2 + 2.52, -0.85, 9.8, 7.2, 1.45, { mat: 'claytile', style: 'xieshan', cornerLift: 0.34 });
  // 三层高耸望江茶楼 + 暖亮茶窗 + 飞檐大顶
  const y3 = y2 + 3.45;
  P.prism('timber', 0, y3, -1.05, 6.4, 2.35, 4.0, { tint: [1.08, 1.02, 0.96] });
  for (const wx of [-2.1, 0, 2.1]) P.prism('gold_plaque', wx, y3 + 0.55, 0.98, 1.35, 1.05, 0.08);
  P.chineseRoof(0, y3 + 2.35, -1.05, 8.4, 5.8, 1.85, { mat: 'claytile', style: 'xieshan', cornerLift: 0.42 });
  // 红灯笼 + 门前高杆「茶」字大红幌子 + 露天茶桌
  for (const lx of [-3.1, 3.1]) {
    P.cylinder('redlacquer', lx, 2.45, 2.35, 0.16, 0.16, 0.34, 8, { tint: [1.22, 0.88, 0.80] });
    P.cylinder('redlacquer', lx, y3 + 1.55, 1.45, 0.16, 0.16, 0.34, 8, { tint: [1.22, 0.88, 0.80] });
  }
  P.cylinder('timber', 4.35, 0.10, 3.65, 0.10, 0.07, 9.2, 7);
  P.prism('redlacquer', 3.45, 6.45, 3.65, 1.75, 2.45, 0.08);
  P.prism('gold_plaque', 3.45, 6.32, 3.65, 1.82, 0.14, 0.12);
  for (const [tx, tz] of [[-2.1, 3.45], [0.85, 3.65]]) {
    P.prism('timber', tx, 0.72, tz, 1.25, 0.12, 1.25);
    P.cylinder('timber', tx, 0.10, tz, 0.10, 0.10, 0.62, 6);
  }
  return A;
}

function buildEconBarber() {
  const A = new EconAsset('SM_JZG_Econ_Barber');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 9.8, 0.42, 9.4);
  const topY = P.modernBlock(0, 0.07, -0.65, 7.8, 5.8, 2, { skipGroundWin: true });
  // 一层落地玻璃橱窗 + 木框店门
  P.prism('glass_modern', 0, 0.42, 2.28, 6.4, 2.35, 0.12);
  P.prism('timber', 0, 0.42, 2.35, 1.45, 2.28, 0.10);
  // 朱红招牌 + 红白条纹伸缩雨棚
  P.prism('redlacquer', 0, 3.02, 2.42, 8.0, 0.96, 0.34, { tint: [1.15, 0.92, 0.86] });
  P.prism('gold_plaque', 0, 3.24, 2.62, 5.2, 0.50, 0.08);
  for (let i = 0; i < 6; i++) {
    const mat = i % 2 === 0 ? 'redlacquer' : 'concrete_modern';
    P.prism(mat, -3.25 + i * 1.30, 2.75, 2.95, 1.28, 0.14, 1.25);
  }
  // 屋顶不锈钢水箱
  P.prism('steel_blade', 0, topY, -0.85, 2.05, 0.92, 1.45);

  // 独立可旋转红白蓝理发转灯节点！
  const pole = A.addPart('barber_pole', [4.15, 0.07, 3.15]);
  pole.cylinder('steel_blade', 0, 0, 0, 0.34, 0.30, 0.58, 10);
  const cols = ['redlacquer', 'concrete_modern', 'glaze_blue'];
  for (let i = 0; i < 6; i++) {
    pole.cylinder(cols[i % 3], 0, 0.58 + i * 0.42, 0, 0.24, 0.24, 0.42, 10);
  }
  pole.ellipsoid('concrete_modern', 0, 3.22, 0, 0.32, 0.32, 0.32, 5, 10);
  return A;
}

function buildEconStation() {
  const A = new EconAsset('SM_JZG_Econ_Station');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 12.6, 0.42, 11.4);
  P.modernBlock(0, 0.07, -2.55, 11.2, 4.4, 1, { door: true, fh: 3.4 });
  P.prism('glaze_blue', 0, 3.72, -0.25, 7.6, 0.88, 0.32);
  P.prism('gold_plaque', 0, 3.92, -0.06, 4.6, 0.44, 0.08);
  // 悬挑候车雨棚
  for (const px of [-4.4, 0, 4.4]) P.cylinder('steel_blade', px, 0.07, 1.35, 0.16, 0.14, 3.25, 8);
  P.prism('corrugated_steel', 0, 3.30, 0.55, 11.4, 0.24, 3.85);
  // 停靠进站的城际大客车（金属车身 + 蓝玻璃车窗 + 绿腰线 + 四轮）
  const bz = 3.55;
  P.prism('concrete_modern', 0.65, 0.48, bz, 7.6, 2.15, 2.45);
  P.prism('glass_modern', 0.65, 1.48, bz, 7.45, 0.82, 2.52);
  P.prism('glaze_green', 0.65, 0.78, bz, 7.72, 0.34, 2.54);
  P.prism('gold_plaque', 4.48, 0.72, bz - 0.72, 0.08, 0.24, 0.32);
  P.prism('gold_plaque', 4.48, 0.72, bz + 0.72, 0.08, 0.24, 0.32);
  for (const wx of [-1.85, 2.95]) for (const wz of [bz - 1.22, bz + 1.22]) {
    P.cylinder('metal', wx, 0.07, wz, 0.46, 0.46, 0.22, 10, { tint: [0.35, 0.35, 0.38] });
  }
  return A;
}

function buildEconTownHall() {
  const A = new EconAsset('SM_JZG_Econ_TownHall');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 13.4, 0.45, 12.2);
  P.modernBlock(0, 0.10, -1.55, 11.4, 5.8, 3, { door: true, bandTint: [0.82, 0.80, 0.76] });
  // 大门石阶与门廊雨棚
  P.prism('bluestone', 0, 0.10, 1.85, 3.8, 0.38, 1.45);
  P.prism('bluestone', 0, 0.10, 2.45, 4.2, 0.20, 0.85);
  // 广场不锈钢旗杆与红旗
  P.cylinder('bluestone', 0, 0.10, 4.25, 0.52, 0.42, 0.42, 8);
  P.cylinder('steel_blade', 0, 0.52, 4.25, 0.08, 0.055, 7.8, 8);
  P.prism('redlacquer', 1.05, 6.85, 4.25, 1.95, 1.25, 0.06, { tint: [1.2, 0.85, 0.8] });
  P.pine(4.55, 0.10, 3.85, 0.88);
  P.pine(-4.55, 0.10, 3.85, 0.82);
  return A;
}

function buildEconClinic() {
  const A = new EconAsset('SM_JZG_Econ_Clinic');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 10.6, 0.42, 9.8);
  const topY = P.modernBlock(0, 0.07, -0.85, 8.8, 5.6, 2, { door: true, wallTint: [1.04, 1.04, 1.02] });
  P.prism('glaze_green', 0, 2.95, 2.02, 5.4, 0.72, 0.22);
  // 醒目屋顶红十字标志
  P.prism('concrete_modern', 0, topY, 1.45, 2.4, 2.2, 0.32);
  P.prism('redlacquer', 0, topY + 0.82, 1.64, 1.75, 0.52, 0.14, { tint: [1.24, 0.85, 0.80] });
  P.prism('redlacquer', 0, topY + 0.24, 1.64, 0.52, 1.70, 0.14, { tint: [1.24, 0.85, 0.80] });
  return A;
}

function buildEconSchool() {
  const A = new EconAsset('SM_JZG_Econ_School');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 14.2, 0.42, 13.6);
  P.modernBlock(0, 0.07, -3.55, 12.6, 4.6, 3, {
    door: true, wallMat: 'plaster_ochre', bandMat: 'vermilion_wall', bandTint: [1.06, 0.95, 0.85]
  });
  // 塑胶红跑道与绿色操场草坪
  P.prism('vermilion_wall', 0, 0.07, 2.65, 11.2, 0.08, 6.2);
  P.prism('pine_foliage', 0, 0.11, 2.65, 8.4, 0.08, 3.8, { tint: [1.15, 1.18, 1.02] });
  // 操场国旗台与旗杆
  P.prism('bluestone', 5.65, 0.07, 5.15, 1.25, 0.36, 1.25);
  P.cylinder('steel_blade', 5.65, 0.43, 5.15, 0.07, 0.05, 6.8, 7);
  P.prism('redlacquer', 6.45, 5.95, 5.15, 1.55, 0.96, 0.06, { tint: [1.2, 0.85, 0.8] });
  return A;
}

/* ================================================================
 * 3. 5 组现代与新中式玩家楼房 (modernBuilding)
 * ================================================================ */

function buildEconModernShop() {
  const A = new EconAsset('SM_JZG_Econ_ModernShop');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 11.6, 0.42, 9.6);
  const topY = P.modernBlock(0, 0.07, -0.85, 9.8, 5.8, 3, { skipGroundWin: true });
  // 一层全玻璃幕墙商铺 + 挑出彩色雨棚 + 商业灯箱招牌
  P.prism('glass_modern', 0, 0.42, 2.08, 9.0, 2.35, 0.12);
  P.prism('redlacquer', 0, 2.75, 2.68, 9.4, 0.16, 1.35);
  P.prism('metal', 0, 3.05, 2.25, 8.2, 0.78, 0.28);
  P.prism('gold_plaque', 0, 3.18, 2.42, 6.0, 0.48, 0.08);
  // 屋顶水箱与空调外机
  P.cylinder('steel_blade', -2.6, topY, -1.25, 0.68, 0.68, 1.35, 10);
  P.prism('concrete_modern', 2.4, topY, -1.45, 1.25, 0.78, 0.76);
  return A;
}

function buildEconModernHouse() {
  const A = new EconAsset('SM_JZG_Econ_ModernHouse');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 10.6, 0.42, 10.6);
  const topY = P.modernBlock(0, 0.07, -1.55, 8.6, 5.4, 2, { door: true, wallTint: [0.96, 0.94, 0.90] });
  // 二层悬挑玻璃阳台
  P.prism('concrete_modern', 0, 3.15, 1.65, 7.8, 0.18, 1.15);
  P.prism('glass_modern', 0, 3.33, 2.18, 7.7, 0.88, 0.08);
  // 前院矮围墙 + 院内停放小轿车 + 后院绿树
  for (const sx of [-2.85, 2.85]) P.prism('concrete_modern', sx, 0.07, 4.65, 3.6, 1.15, 0.28);
  // 停放轿车
  P.prism('glaze_blue', 2.45, 0.26, 2.85, 1.75, 0.62, 3.35);
  P.prism('glass_modern', 2.45, 0.88, 2.75, 1.48, 0.52, 1.85);
  P.cylinder('steel_blade', -2.2, topY, -1.85, 0.56, 0.56, 1.15, 10);
  P.pine(-3.45, 0.07, 2.45, 0.72);
  return A;
}

function buildEconModernFactory() {
  const A = new EconAsset('SM_JZG_Econ_ModernFactory');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 12.6, 0.42, 9.8);
  // 压型彩钢厂房墙身 + 蓝灰钢板坡顶
  P.prism('corrugated_steel', 0, 0.07, -0.75, 10.8, 4.45, 6.6);
  P.chineseRoof(0, 4.52, -0.75, 11.4, 7.2, 1.25, { mat: 'corrugated_steel', style: 'gable', cornerLift: 0, noRidge: true, tint: [0.76, 0.86, 0.96] });
  // 卷帘装卸大门 + 高窗 + 蓝色企业招牌 + 镀锌排烟囱 + 货箱
  P.prism('steel_blade', -2.15, 0.07, 2.58, 3.8, 3.15, 0.14);
  P.prism('glass_modern', 2.65, 2.45, 2.58, 3.4, 0.95, 0.10);
  P.prism('glaze_blue', 2.65, 3.65, 2.64, 3.8, 0.62, 0.14);
  P.cylinder('steel_blade', 4.35, 4.52, -2.25, 0.42, 0.34, 4.2, 10);
  P.prism('timber', -2.4, 0.07, 3.85, 1.15, 0.95, 1.05);
  P.prism('timber', -1.05, 0.07, 3.95, 1.05, 0.85, 0.95);
  return A;
}

function buildEconXinzhongShop() {
  const A = new EconAsset('SM_JZG_Econ_XinzhongShop');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 11.6, 0.42, 9.6);
  P.prism('bluestone', 0, 0.07, -0.65, 10.2, 0.45, 6.2);
  // 一二层退台白墙 + 整面落地玻璃 + 竖向暖木格栅
  for (let fl = 0; fl < 2; fl++) {
    const y0 = 0.52 + fl * 3.25, ins = fl * 0.45;
    const bw = 9.6 - ins * 2, bd = 5.8 - ins;
    P.prism('plaster', 0, y0, -0.65 - ins * 0.4, bw, 3.25, bd);
    P.prism('glass_modern', -1.25, y0 + 0.28, -0.65 - ins * 0.4 + bd / 2 + 0.05, bw * 0.52, 2.55, 0.10);
    for (let m = 0; m < 7; m++) {
      P.prism('timber', bw * 0.16 + m * 0.38, y0 + 0.28, -0.65 - ins * 0.4 + bd / 2 + 0.10, 0.12, 2.55, 0.16);
    }
    if (fl === 0) P.chineseRoof(0, y0 + 3.25, -0.65, bw + 0.9, bd + 1.0, 0.62, { mat: 'corrugated_steel', style: 'gable', cornerLift: 0.05, tint: [0.58, 0.62, 0.66] });
  }
  // 深灰金属坡顶与平顶白墙山墙
  P.chineseRoof(0, 7.02, -0.85, 9.6, 6.2, 1.45, { mat: 'corrugated_steel', style: 'gable', cornerLift: 0.06, tint: [0.55, 0.58, 0.62] });
  for (const sx of [-1, 1]) {
    P.prism('plaster', sx * 4.88, 0.52, -0.65, 0.32, 7.6, 6.0);
    P.prism('corrugated_steel', sx * 4.88, 8.12, -0.65, 0.48, 0.18, 6.2, { tint: [0.52, 0.55, 0.58] });
  }
  P.prism('timber', -1.25, 3.35, 2.38, 3.8, 0.58, 0.18);
  P.prism('gold_plaque', -1.25, 3.44, 2.50, 2.9, 0.36, 0.06);
  // 门前翠竹与太湖景石
  for (let k = 0; k < 3; k++) P.cylinder('pine_foliage', 3.65 + k * 0.32, 0.07, 3.45 - k * 0.22, 0.08, 0.06, 3.1 + k * 0.45, 6);
  P.ellipsoid('raw_rock', -3.75, 0.48, 3.45, 0.68, 0.45, 0.52);
  return A;
}

function buildEconXinzhongVilla() {
  const A = new EconAsset('SM_JZG_Econ_XinzhongVilla');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 11.4, 0.42, 11.4);
  P.prism('bluestone', 0, 0.07, -1.65, 9.6, 0.45, 6.0);
  P.prism('plaster', 0, 0.52, -1.65, 9.2, 3.1, 5.6);
  P.prism('glass_modern', -1.2, 0.78, 1.20, 4.8, 2.45, 0.10);
  for (let m = 0; m < 6; m++) P.prism('timber', 1.75 + m * 0.42, 0.78, 1.24, 0.14, 2.45, 0.16);
  // 二层退台主卧与深灰金属悬挑屋面
  P.prism('plaster', -0.45, 3.62, -2.05, 7.4, 2.85, 4.6);
  P.prism('glass_modern', -0.45, 4.05, 0.30, 5.2, 1.85, 0.10);
  P.chineseRoof(-0.45, 6.47, -2.05, 8.8, 5.8, 1.35, { mat: 'corrugated_steel', style: 'gable', cornerLift: 0.06, tint: [0.54, 0.58, 0.62] });
  // 白墙黑瓦新中式院墙与庭院景观
  for (const sx of [-3.1, 3.1]) {
    P.prism('plaster', sx, 0.07, 4.85, 3.8, 1.55, 0.28);
    P.prism('corrugated_steel', sx, 1.62, 4.85, 3.9, 0.14, 0.44, { tint: [0.52, 0.55, 0.58] });
  }
  P.pine(-3.2, 0.07, 2.95, 0.80);
  P.ellipsoid('raw_rock', 2.85, 0.45, 2.85, 0.75, 0.46, 0.58);
  return A;
}

/* ================================================================
 * 4. 12 组原经济地图玩家传统商铺 / 宅院 / 工坊 / 养殖场 (SHOPC)
 * ================================================================ */

function buildEconShopVariant(name, opts) {
  const A = new EconAsset(name);
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 9.8, 0.42, 9.2);
  P.prism('bluestone', 0, 0.07, -0.65, 8.6, 0.42, 5.8);
  const y0 = 0.49;
  // 一层砖墙底座 + 灰墙 + 敞口木柜台
  P.prism('greybrick', 0, y0, -0.65, 8.2, 0.85, 5.4);
  P.prism(opts.wallMat || 'plaster', 0, y0 + 0.85, -0.65, 8.14, 2.05, 5.34, { tint: opts.wallTint || [1, 1, 1] });
  P.prism('timber', 0, y0, 2.15, 6.2, 0.95, 0.65);
  P.prism('redlacquer', 0, y0, 2.06, 2.2, 2.25, 0.14);
  // 门头金匾 + 挑檐 + 红灯笼
  P.prism('timber', 0, y0 + 2.42, 2.25, 3.4, 0.56, 0.18);
  P.prism('gold_plaque', 0, y0 + 2.50, 2.38, 2.7, 0.36, 0.06);
  P.chineseRoof(0, y0 + 2.85, 2.15, 8.4, 1.65, 0.48, { mat: opts.roofMat || 'claytile', style: 'gable', cornerLift: 0.06, noRidge: true });
  // 二层木挑廊与花格窗 + 曲面大顶 + 两侧马头墙
  const y2 = y0 + 2.90;
  P.prism(opts.wallMat || 'plaster', 0, y2, -0.85, 7.6, 2.35, 4.8, { tint: opts.wallTint || [1, 1, 1] });
  P.prism('timber', 0, y2 + 0.55, 1.85, 7.5, 0.10, 0.12);
  P.prism('timber', 0, y2 + 0.08, 1.85, 7.5, 0.45, 0.06);
  for (const wx of [-2.2, 0, 2.2]) P.prism('timber', wx, y2 + 0.48, 1.58, 1.35, 1.15, 0.10);
  P.chineseRoof(0, y2 + 2.35, -0.85, 8.0, 6.2, 1.65, { mat: opts.roofMat || 'claytile', style: 'gable', cornerLift: 0.12 });
  P.horseWall(-4.15, y0, -0.75, 5.8, 5.15, 0, 3, opts.wallMat || 'plaster');
  P.horseWall(4.15, y0, -0.75, 5.8, 5.15, 0, 3, opts.wallMat || 'plaster');
  // 招幌旗杆与红灯笼
  P.cylinder('timber', -3.85, 0.07, 2.95, 0.08, 0.06, 6.2, 7);
  P.prism(opts.flagMat || 'redlacquer', -3.15, 4.45, 2.95, 1.35, 1.85, 0.06, { tint: opts.flagTint || [1, 1, 1] });
  for (const lx of [-2.4, 2.4]) P.cylinder('redlacquer', lx, y0 + 2.05, 2.45, 0.15, 0.15, 0.32, 8, { tint: [1.2, 0.9, 0.8] });

  if (opts.decor === 'grocery') {
    P.prism('timber', 1.85, 0.07, 3.15, 1.35, 0.78, 0.95);
    P.prism('timber', 0.35, 0.07, 3.25, 1.15, 0.68, 0.90);
    P.ellipsoid('redlacquer', 1.85, 0.96, 3.15, 0.32, 0.24, 0.28);
    P.ellipsoid('pine_foliage', 0.35, 0.86, 3.25, 0.30, 0.24, 0.26);
  } else if (opts.decor === 'flower') {
    [[-2.0, [1.2, 0.75, 0.88]], [0, [1.18, 1.05, 0.55]], [2.0, [0.95, 0.88, 1.12]]].forEach(([fx, t]) => {
      P.prism('timber', fx, 0.07, 3.15, 0.88, 0.52, 0.82);
      P.ellipsoid('cloth_awning', fx, 0.78, 3.15, 0.48, 0.38, 0.44, 5, 8, t);
    });
  } else if (opts.decor === 'cafe') {
    P.prism('timber', 0, y0 + 2.22, 3.05, 5.4, 0.14, 1.15);
    for (const cx of [-0.95, 1.65]) {
      P.cylinder('timber', cx, 0.07, 3.25, 0.10, 0.10, 0.78, 7);
      P.cylinder('cloth_awning', cx, 0.85, 3.25, 0.68, 0.68, 0.10, 10);
    }
  } else if (opts.decor === 'diner') {
    P.prism('greybrick', 2.95, y2 + 1.85, -2.65, 0.85, 2.85, 0.85);
    P.cylinder('metal', 1.65, 0.07, 3.25, 0.65, 0.62, 0.68, 10);
    P.ellipsoid('plaster', 1.65, 0.86, 3.25, 0.52, 0.34, 0.52);
    P.prism('timber', -1.05, 0.07, 3.25, 1.65, 0.78, 0.95);
  } else if (opts.decor === 'farmshop') {
    for (const fx of [-1.25, 0.25, 1.75]) P.ellipsoid('cloth_awning', fx, 0.56, 3.25, 0.52, 0.54, 0.48);
  }
  return A;
}

function buildEconHome() {
  const A = new EconAsset('SM_JZG_Econ_Home');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 9.6, 0.42, 9.6);
  P.prism('bluestone', 0, 0.07, -1.25, 8.2, 0.42, 5.0);
  P.prism('greybrick', 0, 0.49, -1.25, 7.8, 0.85, 4.6);
  P.prism('plaster', 0, 1.34, -1.25, 7.74, 2.15, 4.54);
  P.prism('timber', 0, 0.49, 1.06, 1.65, 2.15, 0.12);
  P.chineseRoof(0, 3.49, -1.25, 7.9, 5.6, 1.65, { mat: 'claytile', style: 'gable', cornerLift: 0.10 });
  P.horseWall(-3.98, 0.49, -1.25, 4.8, 3.05, 0, 2);
  P.horseWall(3.98, 0.49, -1.25, 4.8, 3.05, 0, 2);
  P.prism('greybrick', 2.25, 4.15, -2.05, 0.72, 2.15, 0.72);
  // 前院围墙、石水缸与庭院树
  for (const sx of [-4.2, 4.2]) { P.prism('plaster', sx, 0.07, 2.25, 0.32, 1.65, 4.4); P.prism('claytile', sx, 1.72, 2.25, 0.52, 0.12, 4.5); }
  for (const sx of [-2.45, 2.45]) { P.prism('plaster', sx, 0.07, 4.35, 3.2, 1.65, 0.32); P.prism('claytile', sx, 1.72, 4.35, 3.3, 0.12, 0.52); }
  P.cylinder('bluestone', 2.25, 0.07, 2.55, 0.42, 0.52, 0.88, 10);
  P.pine(-2.35, 0.07, 2.45, 0.74);
  return A;
}

function buildEconInn() {
  const A = new EconAsset('SM_JZG_Econ_Inn');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 11.4, 0.45, 11.4);
  // 正房 + 东西厢房 + 倒座红门楼 + 民宿灯笼金匾 + 庭院老松
  P.prism('bluestone', 0, 0.10, -3.25, 9.6, 0.45, 3.6);
  P.prism('plaster', 0, 0.55, -3.25, 9.2, 2.65, 3.2);
  P.chineseRoof(0, 3.20, -3.25, 9.8, 4.2, 1.35, { mat: 'claytile', style: 'xieshan', cornerLift: 0.22 });
  for (const sx of [-3.65, 3.65]) {
    P.prism('bluestone', sx, 0.10, 0.25, 2.8, 0.38, 4.6);
    P.prism('plaster', sx, 0.48, 0.25, 2.5, 2.15, 4.3);
    P.chineseRoof(sx, 2.63, 0.25, 4.9, 3.3, 0.95, { mat: 'claytile', ry: Math.PI / 2, style: 'gable', cornerLift: 0.08 });
  }
  for (const sx of [-3.25, 3.25]) { P.prism('plaster', sx, 0.10, 4.65, 3.8, 1.95, 0.36); P.prism('claytile', sx, 2.05, 4.65, 3.9, 0.14, 0.58); }
  P.prism('redlacquer', 0, 0.10, 4.65, 2.45, 2.55, 0.75);
  P.prism('timber', 0, 2.82, 5.05, 3.2, 0.65, 0.16);
  P.prism('gold_plaque', 0, 2.92, 5.16, 2.5, 0.42, 0.06);
  P.chineseRoof(0, 2.65, 4.65, 3.6, 1.75, 0.78, { mat: 'claytile', style: 'xieshan', cornerLift: 0.16 });
  for (const lx of [-1.45, 1.45]) P.cylinder('redlacquer', lx, 1.85, 5.18, 0.16, 0.16, 0.34, 8, { tint: [1.22, 0.88, 0.80] });
  P.pine(0, 0.10, 0.35, 0.86);
  return A;
}

function buildEconWorkshop() {
  const A = new EconAsset('SM_JZG_Econ_Workshop');
  const P = A.addPart('main');
  P.prism('rammed_earth', 0, -0.35, 0, 10.6, 0.42, 9.4);
  P.prism('bluestone', 0, 0.07, -0.65, 9.2, 0.42, 6.2);
  P.prism('plaster_ochre', 0, 0.49, -0.65, 8.8, 3.05, 5.8);
  P.prism('timber', 0, 0.49, 2.30, 2.4, 2.35, 0.16);
  P.chineseRoof(0, 3.54, -0.65, 9.8, 7.0, 1.55, { mat: 'claytile', style: 'gable', cornerLift: 0.10 });
  // 高砖烟囱 + 门口麻袋与木桶
  P.prism('greybrick', 2.85, 3.54, -2.05, 1.05, 4.45, 1.05, { wTop: 0.76, dTop: 0.76 });
  P.prism('bluestone', 2.85, 7.99, -2.05, 1.02, 0.24, 1.02);
  P.ellipsoid('cloth_awning', -2.75, 0.56, 3.35, 0.58, 0.54, 0.48);
  P.ellipsoid('cloth_awning', -1.45, 0.52, 3.55, 0.52, 0.48, 0.46);
  P.cylinder('timber', 2.05, 0.07, 3.35, 0.48, 0.44, 0.96, 10);
  P.cylinder('metal', 2.05, 0.35, 3.35, 0.48, 0.48, 0.06, 10);
  return A;
}

function buildEconDepot() {
  const A = new EconAsset('SM_JZG_Econ_Depot');
  const P = A.addPart('main');
  P.prism('slate_plaza', 0, -0.35, 0, 10.8, 0.42, 9.8);
  P.prism('bluestone', 0, 0.07, -0.65, 9.4, 0.48, 6.8);
  P.prism('plaster_ochre', 0, 0.55, -0.65, 9.0, 3.85, 6.4);
  P.chineseRoof(0, 4.40, -0.65, 10.2, 7.8, 1.85, { mat: 'claytile', style: 'gable', cornerLift: 0.12 });
  // 双扇厚重大木门与过梁
  P.prism('timber', -1.25, 0.55, 2.58, 2.25, 2.95, 0.16);
  P.prism('timber', 1.25, 0.55, 2.58, 2.25, 2.95, 0.16, { tint: [0.90, 0.88, 0.85] });
  P.prism('timber', 0, 3.55, 2.65, 5.4, 0.38, 0.28);
  // 堆叠货箱 + 麻袋 + 运货板车
  P.prism('timber', -3.35, 0.07, 3.65, 1.05, 0.86, 0.92);
  P.prism('timber', -2.25, 0.07, 3.95, 1.02, 0.82, 0.88);
  P.prism('timber', -3.25, 0.93, 3.72, 0.96, 0.78, 0.86);
  P.ellipsoid('cloth_awning', 2.75, 0.52, 3.75, 0.54, 0.48, 0.46);
  P.prism('timber', 3.45, 0.42, 1.65, 1.45, 0.24, 2.25);
  return A;
}

function buildEconCoop() {
  const A = new EconAsset('SM_JZG_Econ_Coop');
  const P = A.addPart('main');
  P.prism('rammed_earth', 0, -0.35, 0, 9.6, 0.42, 9.6);
  // 红顶木鸡舍
  P.prism('plaster_ochre', -1.85, 0.07, -1.85, 4.4, 2.35, 4.0);
  P.prism('timber', -1.85, 0.07, 0.18, 1.05, 1.45, 0.12);
  P.chineseRoof(-1.85, 2.42, -1.85, 5.2, 4.8, 1.45, { mat: 'glaze_crimson', style: 'gable', cornerLift: 0.08 });
  // 竹木篱笆围栏
  for (let q = -4.0; q <= 4.01; q += 0.95) {
    P.cylinder('timber', q, 0.07, 4.0, 0.08, 0.07, 1.25, 6);
    P.cylinder('timber', 4.0, 0.07, q, 0.08, 0.07, 1.25, 6);
  }
  P.prism('timber', 0, 0.86, 4.0, 8.2, 0.10, 0.10);
  P.prism('timber', 4.0, 0.86, 0, 0.10, 0.10, 8.2);
  // 五只白鸡（带红鸡冠）+ 饲料盆 + 鸡蛋篮
  [[1.4, 1.8], [2.6, -0.2], [0.5, 3.0], [2.8, 2.6], [-1.2, 2.6]].forEach(([hx, hz]) => {
    P.ellipsoid('plaster', hx, 0.42, hz, 0.36, 0.30, 0.42);
    P.ellipsoid('plaster', hx + 0.32, 0.72, hz, 0.18, 0.18, 0.18);
    P.prism('redlacquer', hx + 0.46, 0.82, hz, 0.10, 0.16, 0.08);
  });
  P.cylinder('timber', 0.45, 0.07, 1.05, 0.56, 0.46, 0.45, 9);
  for (const [ex, ez] of [[0.25, 0.90], [0.62, 1.12], [0.45, 1.28]]) P.ellipsoid('plaster', ex, 0.56, ez, 0.16, 0.20, 0.16);
  return A;
}

function buildEconPigpen() {
  const A = new EconAsset('SM_JZG_Econ_Pigpen');
  const P = A.addPart('main');
  P.prism('rammed_earth', 0, -0.35, 0, 9.6, 0.42, 9.6);
  // 青石矮围圈墙 + 后排瓦棚
  P.prism('bluestone', 0, 0.07, -4.2, 8.8, 1.15, 0.48);
  P.prism('bluestone', 0, 0.07, 4.2, 8.8, 1.15, 0.48);
  P.prism('bluestone', -4.2, 0.07, 0, 0.48, 1.15, 8.8);
  P.prism('bluestone', 4.2, 0.07, 0, 0.48, 1.15, 8.8);
  P.prism('plaster', 0, 0.07, -2.85, 8.0, 2.05, 2.2);
  P.chineseRoof(0, 2.12, -2.85, 8.6, 3.0, 0.95, { mat: 'claytile', style: 'gable', cornerLift: 0.06 });
  // 粉红小猪（椭圆身躯 + 头鼻）+ 木食槽
  [[-1.8, 0.8], [0.6, 2.0], [2.4, 0.1], [-0.2, -0.2]].forEach(([px, pz]) => {
    P.ellipsoid('skin_warm', px, 0.58, pz, 0.62, 0.46, 0.48, 5, 8, [1.15, 0.90, 0.92]);
    P.ellipsoid('skin_warm', px + 0.64, 0.62, pz, 0.28, 0.26, 0.28, 5, 8, [1.18, 0.94, 0.96]);
    P.prism('skin_warm', px + 0.92, 0.54, pz, 0.12, 0.18, 0.22, { tint: [1.10, 0.78, 0.80] });
  });
  P.prism('timber', -1.85, 0.07, 3.15, 2.45, 0.48, 0.78);
  P.prism('thatch', -1.85, 0.55, 3.15, 2.15, 0.18, 0.56);
  return A;
}

function buildEconFishPond() {
  const A = new EconAsset('SM_JZG_Econ_FishPond');
  const P = A.addPart('main');
  // 青石砌筑鱼塘池岸 + 翡翠水面
  P.prism('bluestone', 0, -0.35, 0, 10.2, 0.68, 10.2);
  P.prism('water_jade', 0, 0.22, 0, 8.6, 0.18, 8.6);
  // 四片翠绿荷叶 + 粉红荷花 + 木质亲水钓鱼栈台与鱼篓
  [[-2.1, -1.9, 0.72], [2.4, 1.5, 0.62], [-0.5, 2.3, 0.54], [1.7, -2.4, 0.48]].forEach(([lx, lz, lr]) => {
    P.cylinder('pine_foliage', lx, 0.41, lz, lr, lr, 0.08, 10);
  });
  P.ellipsoid('redlacquer', -1.95, 0.62, -1.75, 0.26, 0.24, 0.26, 5, 8, [1.22, 0.92, 1.04]);
  P.prism('timber', 3.15, 0.52, -0.2, 2.15, 0.22, 1.85);
  for (const [px, pz] of [[2.25, -0.95], [2.25, 0.55], [4.05, -0.95], [4.05, 0.55]]) {
    P.cylinder('timber', px, -0.10, pz, 0.11, 0.10, 0.64, 6);
  }
  P.cylinder('thatch', 3.15, 0.74, -0.2, 0.45, 0.36, 0.52, 9);
  return A;
}

/* ================================================================
 * 5. 标准 GLB 导出器
 * ================================================================ */
function exportGlb(asset, materialSets, outPath) {
  const binParts = [];
  let byteOffset = 0;
  function appendBuf(buf) {
    const pad = (4 - (buf.length % 4)) % 4;
    const padded = pad ? Buffer.concat([buf, Buffer.alloc(pad)]) : buf;
    const off = byteOffset;
    binParts.push(padded);
    byteOffset += padded.length;
    return { byteOffset: off, byteLength: buf.length };
  }
  const bufferViews = [], accessors = [], images = [], textures = [], materials = [], meshes = [], nodes = [];
  const matIndexByName = new Map();
  const addBV = (buf, target) => {
    const { byteOffset: off, byteLength: len } = appendBuf(buf);
    const bv = { buffer: 0, byteOffset: off, byteLength: len };
    if (target) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  };
  const addTex = (pngBuf, name) => {
    const bvIdx = addBV(pngBuf);
    images.push({ name, bufferView: bvIdx, mimeType: 'image/png' });
    textures.push({ sampler: 0, source: images.length - 1 });
    return textures.length - 1;
  };

  let totalVerts = 0, totalTris = 0, nanCount = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const part of asset.parts) {
    const primitives = [];
    for (const [matName, data] of part.prims.entries()) {
      if (!data.pos.length) continue;
      let matIdx = matIndexByName.get(matName);
      if (matIdx == null) {
        const mSet = materialSets[matName];
        if (!mSet) throw new Error('Unknown mat: ' + matName);
        const bcTex = addTex(mSet.baseColorPng, `${matName}_bc`);
        const norTex = addTex(mSet.normalPng, `${matName}_nor`);
        const ormTex = addTex(mSet.ormPng, `${matName}_orm`);
        matIdx = materials.length;
        materials.push({
          name: `M_${matName}`,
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
      const [px, py, pz] = part.pivot;
      for (let i = 0; i < posArr.length; i += 3) {
        const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) nanCount++;
        if (x < pMinX) pMinX = x; if (y < pMinY) pMinY = y; if (z < pMinZ) pMinZ = z;
        if (x > pMaxX) pMaxX = x; if (y > pMaxY) pMaxY = y; if (z > pMaxZ) pMaxZ = z;
        if (x + px < minX) minX = x + px; if (y + py < minY) minY = y + py; if (z + pz < minZ) minZ = z + pz;
        if (x + px > maxX) maxX = x + px; if (y + py > maxY) maxY = y + py; if (z + pz > maxZ) maxZ = z + pz;
      }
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
    const nDef = { name: part.name, mesh: meshes.length - 1 };
    if (part.pivot[0] || part.pivot[1] || part.pivot[2]) nDef.translation = part.pivot;
    nodes.push(nDef);
  }
  const binBuf = Buffer.concat(binParts);
  const gltf = {
    asset: { version: '2.0', generator: 'Jingziguan Economic Map PBR Evolution Pipeline' },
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
    dimsM: dims, minY: +minY.toFixed(2), pass: nanCount === 0 && minY <= 0.08
  };
}

const matSets = TEX.generateAllMaterialSets();
const jobs = [
  { id: 'econ_post', file: 'SM_JZG_Econ_PostOffice.glb', b: buildEconPost() },
  { id: 'econ_teahouse', file: 'SM_JZG_Econ_Teahouse.glb', b: buildEconTeahouse() },
  { id: 'econ_barber', file: 'SM_JZG_Econ_Barber.glb', b: buildEconBarber() },
  { id: 'econ_station', file: 'SM_JZG_Econ_Station.glb', b: buildEconStation() },
  { id: 'econ_gov', file: 'SM_JZG_Econ_TownHall.glb', b: buildEconTownHall() },
  { id: 'econ_clinic', file: 'SM_JZG_Econ_Clinic.glb', b: buildEconClinic() },
  { id: 'econ_school', file: 'SM_JZG_Econ_School.glb', b: buildEconSchool() },

  { id: 'econ_modern_shop', file: 'SM_JZG_Econ_ModernShop.glb', b: buildEconModernShop() },
  { id: 'econ_modern_house', file: 'SM_JZG_Econ_ModernHouse.glb', b: buildEconModernHouse() },
  { id: 'econ_modern_factory', file: 'SM_JZG_Econ_ModernFactory.glb', b: buildEconModernFactory() },
  { id: 'econ_xinzhong_shop', file: 'SM_JZG_Econ_XinzhongShop.glb', b: buildEconXinzhongShop() },
  { id: 'econ_xinzhong_villa', file: 'SM_JZG_Econ_XinzhongVilla.glb', b: buildEconXinzhongVilla() },

  { id: 'econ_home', file: 'SM_JZG_Econ_Home.glb', b: buildEconHome() },
  { id: 'econ_inn', file: 'SM_JZG_Econ_Inn.glb', b: buildEconInn() },
  { id: 'econ_grocery', file: 'SM_JZG_Econ_Grocery.glb', b: buildEconShopVariant('SM_JZG_Econ_Grocery', { wallMat: 'plaster_ochre', flagMat: 'glaze_gold', decor: 'grocery' }) },
  { id: 'econ_flower', file: 'SM_JZG_Econ_FlowerShop.glb', b: buildEconShopVariant('SM_JZG_Econ_FlowerShop', { wallMat: 'plaster', wallTint: [1.04, 0.96, 0.95], flagMat: 'redlacquer', flagTint: [1.1, 0.78, 0.88], decor: 'flower' }) },
  { id: 'econ_cafe', file: 'SM_JZG_Econ_Cafe.glb', b: buildEconShopVariant('SM_JZG_Econ_Cafe', { wallMat: 'plaster_ochre', flagMat: 'timber', decor: 'cafe' }) },
  { id: 'econ_diner', file: 'SM_JZG_Econ_Diner.glb', b: buildEconShopVariant('SM_JZG_Econ_Diner', { wallMat: 'plaster_ochre', flagMat: 'redlacquer', decor: 'diner' }) },
  { id: 'econ_farmshop', file: 'SM_JZG_Econ_FarmShop.glb', b: buildEconShopVariant('SM_JZG_Econ_FarmShop', { wallMat: 'plaster', roofMat: 'glaze_green', flagMat: 'glaze_green', decor: 'farmshop' }) },
  { id: 'econ_workshop', file: 'SM_JZG_Econ_Workshop.glb', b: buildEconWorkshop() },
  { id: 'econ_depot', file: 'SM_JZG_Econ_Depot.glb', b: buildEconDepot() },
  { id: 'econ_ranch_coop', file: 'SM_JZG_Econ_Coop.glb', b: buildEconCoop() },
  { id: 'econ_ranch_pigpen', file: 'SM_JZG_Econ_Pigpen.glb', b: buildEconPigpen() },
  { id: 'econ_ranch_pond', file: 'SM_JZG_Econ_FishPond.glb', b: buildEconFishPond() }
];

console.log('=== ECONOMIC MAP 24 PBR BUILDINGS QA ===');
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
fs.writeFileSync(path.join(PBR_ASSETS_DIR, 'econ-qa-report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), assets: report }, null, 2), 'utf8');
if (fail > 0) process.exit(1);
console.log(`\nALL ${report.length} ECONOMIC MAP PBR BUILDINGS PASSED!`);
