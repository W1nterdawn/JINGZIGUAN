'use strict';

/* Jingziguan V3 — MAP-MODEL-GAPS.md 全量缺口模型 PBR 生成器（28 组）
 * 覆盖：
 *   1. 优先补齐的 5 组经济地标：wudang / quanzhuang / huigou / school4 / fengying
 *   2. 模块化桥梁 4 件套：bridge_deck / bridge_pier / bridge_railing / bridge_ramp
 *   3. 渡口与河船 3 件套：ferry_steps / ferry_pier / river_boat（含划桨可动节点）
 *   4. 街巷与河岸 4 件套：street_archway / street_lamp / tree_willow（含风动柳丝节点）/ tree_broadleaf
 *   5. 农作物生长阶段 10 件套：共享幼苗 + 共享生长期 + 白萝卜/番茄/罂粟/浆果/瓜/菊花/玉米/烟草
 *   6. 行人与飞鸟 2 件套：actor_pedestrian（步行关节）/ actor_bird（双翼拍翅关节）
 * 输出至：app/public/war-v3/pbr-assets/SM_JZG_*.glb + art-lab/assets/
 */
const fs = require('fs');
const path = require('path');
const TEX = require('./pbr-textures.js');

const WAR_V3_DIR = path.resolve(__dirname, '..', '..', 'app', 'public', 'war-v3');
const PBR_ASSETS_DIR = path.join(WAR_V3_DIR, 'pbr-assets');
const ART_ASSETS_DIR = path.resolve(__dirname, '..', 'assets');
[PBR_ASSETS_DIR, ART_ASSETS_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

/* ================================================================
 * 1. 多节点 PBR 几何构建器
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
  beam(mat, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, opt = {}) {
    const tile = opt.uvScale || 0.5;
    const tint = opt.tint || [1, 1, 1];
    const ao = opt.ao != null ? opt.ao : 0.92;
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    const xf = (lx, ly, lz) => {
      const x1 = lx * cz - ly * sz, y1 = lx * sz + ly * cz, z1 = lz;
      const x2 = x1, y2 = y1 * cx - z1 * sx, z2 = y1 * sx + z1 * cx;
      return [x2 * cy + z2 * sy + x, y2 + y, -x2 * sy + z2 * cy + z];
    };
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const pts = [
      xf(-hw, -hh, -hd), xf(hw, -hh, -hd), xf(hw, -hh, hd), xf(-hw, -hh, hd),
      xf(-hw, hh, -hd), xf(hw, hh, -hd), xf(hw, hh, hd), xf(-hw, hh, hd)
    ];
    const uw = Math.max(0.18, w * tile), uh = Math.max(0.18, h * tile), ud = Math.max(0.18, d * tile);
    this.quad(mat, pts[3], pts[2], pts[6], pts[7], [0, uh], [uw, uh], [uw, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[1], pts[0], pts[4], pts[5], [0, uh], [uw, uh], [uw, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[2], pts[1], pts[5], pts[6], [0, uh], [ud, uh], [ud, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[0], pts[3], pts[7], pts[4], [0, uh], [ud, uh], [ud, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[4], pts[7], pts[6], pts[5], [0, 0], [0, ud], [uw, ud], [uw, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[0], pts[1], pts[2], pts[3], [0, 0], [uw, 0], [uw, ud], [0, ud], ao * 0.85, ao * 0.85, ao * 0.85, ao * 0.85, tint);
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
  limb(mat, a, b, rA, rB, segs = 8, opt = {}) {
    const tint = opt.tint || [1, 1, 1];
    const aoA = opt.aoA != null ? opt.aoA : 0.86;
    const aoB = opt.aoB != null ? opt.aoB : 1.0;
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
      const a0 = ring(a, rA, i), a1 = ring(a, rA, i + 1);
      const b0 = ring(b, rB, i), b1 = ring(b, rB, i + 1);
      const u0 = i / segs, u1 = (i + 1) / segs;
      if (rB > 1e-4) {
        this.quad(mat, a1, a0, b0, b1, [u1, len], [u0, len], [u0, 0], [u1, 0], aoA, aoA, aoB, aoB, tint);
        this.tri(mat, b, b1, b0, [0.5, 0.5], [1, 0.5], [0.5, 1], aoB, aoB, aoB, tint);
      } else {
        this.tri(mat, a1, a0, b, [u1, len], [u0, len], [(u0 + u1) / 2, 0], aoA, aoA, aoB, tint);
      }
      if (rA > 1e-4) this.tri(mat, a, a0, a1, [0.5, 0.5], [0.5, 1], [1, 0.5], aoA, aoA, aoA, tint);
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
  /* 双面曲面叶片 / 羽毛 / 花瓣 */
  leafBlade(mat, x, y, z, w, len, tiltX, ry, droop = 0.25, tint = [1, 1, 1]) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const segs = 3;
    const ptsL = [], ptsR = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const hw = w * 0.5 * Math.sin(Math.pow(u, 0.72) * Math.PI * 0.94 + 0.08);
      const dist = u * len;
      const py = Math.sin(tiltX) * dist - droop * u * u * len;
      const pz = Math.cos(tiltX) * dist;
      ptsL.push(xf(-hw, py, pz));
      ptsR.push(xf(hw, py, pz));
    }
    for (let i = 0; i < segs; i++) {
      const u0 = i / segs, u1 = (i + 1) / segs;
      const ao0 = 0.82 + u0 * 0.18, ao1 = 0.82 + u1 * 0.18;
      this.quad(mat, ptsL[i], ptsR[i], ptsR[i + 1], ptsL[i + 1], [0, u0], [1, u0], [1, u1], [0, u1], ao0, ao0, ao1, ao1, tint);
      this.quad(mat, ptsR[i], ptsL[i], ptsL[i + 1], ptsR[i + 1], [1, u0], [0, u0], [0, u1], [1, u1], ao0 * 0.86, ao0 * 0.86, ao1 * 0.86, ao1 * 0.86, tint);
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
          const p00 = xf(t0 * xS0, surfY(u0, Math.abs(t0)), z0);
          const p10 = xf(t1 * xS0, surfY(u0, Math.abs(t1)), z0);
          const p11 = xf(t1 * xS1, surfY(u1, Math.abs(t1)), z1);
          const p01 = xf(t0 * xS1, surfY(u1, Math.abs(t0)), z1);
          const uvS = 0.72, a0 = 1 - u0 * 0.14, a1 = 1 - u1 * 0.14;
          if (dir > 0) this.quad(mat, p00, p01, p11, p10, [j * uvS, u0 * 2.2], [j * uvS, u1 * 2.2], [(j + 1) * uvS, u1 * 2.2], [(j + 1) * uvS, u0 * 2.2], a0, a1, a1, a0, tint);
          else this.quad(mat, p00, p10, p11, p01, [j * uvS, u0 * 2.2], [(j + 1) * uvS, u0 * 2.2], [(j + 1) * uvS, u1 * 2.2], [j * uvS, u1 * 2.2], a0, a0, a1, a1, tint);
        }
      }
    }
    if (isHip) {
      for (const side of [1, -1]) {
        for (let i = 0; i < steps; i++) {
          const u0 = i / steps, u1 = (i + 1) / steps;
          const x0 = side * (ridgeHW + (hw - ridgeHW) * u0), x1 = side * (ridgeHW + (hw - ridgeHW) * u1);
          const zS0 = u0 * hd, zS1 = u1 * hd;
          for (let j = 0; j < 3; j++) {
            const t0 = -1 + (2 * j) / 3, t1 = -1 + (2 * (j + 1)) / 3;
            const p00 = xf(x0, surfY(u0, Math.abs(t0)), t0 * zS0);
            const p10 = xf(x0, surfY(u0, Math.abs(t1)), t1 * zS0);
            const p11 = xf(x1, surfY(u1, Math.abs(t1)), t1 * zS1);
            const p01 = xf(x1, surfY(u1, Math.abs(t0)), t0 * zS1);
            if (side > 0) this.quad(mat, p00, p10, p11, p01, [0, u0 * 2], [1, u0 * 2], [1, u1 * 2], [0, u1 * 2], 0.96, 0.96, 0.86, 0.86, tint);
            else this.quad(mat, p00, p01, p11, p10, [0, u0 * 2], [0, u1 * 2], [1, u1 * 2], [1, u0 * 2], 0.96, 0.86, 0.86, 0.96, tint);
          }
        }
      }
    } else {
      for (const side of [1, -1]) {
        const apex = xf(side * hw, rise, 0), fE = xf(side * hw, 0, hd), bE = xf(side * hw, 0, -hd);
        const wm = opt.gableMat || 'plaster';
        if (side > 0) this.tri(wm, fE, bE, apex, [0, 1], [2, 1], [1, 0], 0.9, 0.9, 1);
        else this.tri(wm, bE, fE, apex, [0, 1], [2, 1], [1, 0], 0.9, 0.9, 1);
      }
    }
    this.quad('timber', xf(-hw, -0.04, hd), xf(hw, -0.04, hd), xf(hw, -0.04, -hd), xf(-hw, -0.04, -hd), [0, 0], [2, 0], [2, 2], [0, 2], 0.56, 0.56, 0.56, 0.56);
    this.prism(mat, x, y + rise - 0.04, z, ridgeHW * 2 + 0.16, 0.24, 0.24, { ry, aoBot: 0.9, aoTop: 1.0, tint });
  }
  pitchedRoof(x, y, z, w, d, rise, mat = 'corrugated_steel', tint = [1, 1, 1], ry = 0) {
    const hw = w / 2, hd = d / 2, c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const lf = xf(-hw, 0, hd), rf = xf(hw, 0, hd), lb = xf(-hw, 0, -hd), rb = xf(hw, 0, -hd);
    const lt = xf(-hw, rise, 0), rt = xf(hw, rise, 0);
    this.quad(mat, lf, rf, rt, lt, [0, 2], [3, 2], [3, 0], [0, 0], 0.9, 0.9, 1, 1, tint);
    this.quad(mat, rb, lb, lt, rt, [0, 2], [3, 2], [3, 0], [0, 0], 0.9, 0.9, 1, 1, tint);
    this.tri(mat, rf, rb, rt, [0, 1], [2, 1], [1, 0], 0.88, 0.88, 0.98, tint);
    this.tri(mat, lb, lf, lt, [0, 1], [2, 1], [1, 0], 0.88, 0.88, 0.98, tint);
    this.quad('timber', lf, lb, rb, rf, [0, 0], [1, 0], [1, 1], [0, 1], 0.65, 0.65, 0.65, 0.65);
  }
  lantern(x, y, z, s = 1.0) {
    this.prism('timber', x, y + 0.22 * s, z, 0.14 * s, 0.05 * s, 0.14 * s);
    this.ellipsoid('redlacquer', x, y + 0.06 * s, z, 0.15 * s, 0.17 * s, 0.15 * s, 4, 7, [1.2, 0.72, 0.62]);
    this.prism('gold_plaque', x, y - 0.12 * s, z, 0.06 * s, 0.10 * s, 0.06 * s);
  }
  pineTree(x, y, z, s = 1.0) {
    this.cylinder('timber', x, y, z, 0.16 * s, 0.10 * s, 1.45 * s, 6);
    this.cylinder('pine_foliage', x, y + 1.05 * s, z, 0.88 * s, 0.06 * s, 1.15 * s, 7);
    this.cylinder('pine_foliage', x, y + 1.80 * s, z, 0.66 * s, 0.05 * s, 1.00 * s, 7);
    this.cylinder('pine_foliage', x, y + 2.45 * s, z, 0.42 * s, 0.03 * s, 0.78 * s, 7);
  }
  windowRow(x, y, z, w, h, count, glassTint = [0.85, 0.94, 1.05]) {
    const gap = w / (count + 0.35), winW = gap * 0.68;
    for (let i = 0; i < count; i++) {
      const wx = x - w / 2 + gap * (i + 0.68);
      this.prism('metal', wx, y - 0.04, z, winW + 0.1, h + 0.08, 0.08, { tint: [0.88, 0.90, 0.94] });
      this.prism('glass_modern', wx, y, z + 0.03, winW, h, 0.05, { tint: glassTint });
    }
  }
}

class Asset {
  constructor(name, opt = {}) {
    this.name = name;
    this.allowFloating = !!opt.allowFloating;
    this.parts = [new Part('root', [0, 0, 0])];
  }
  get root() { return this.parts[0]; }
  addPart(name, pivot = [0, 0, 0]) {
    const p = new Part(name, pivot);
    this.parts.push(p);
    return p;
  }
}

/* ================================================================
 * 2. 优先补齐的 5 组经济地标（wudang / quanzhuang / huigou / school4 / fengying）
 * ================================================================ */

// 1. 武当山（wudang）— 龙泉观村南山头的庙观入口、登高石阶与真武山门院落
function buildWudang() {
  const A = new Asset('SM_JZG_Econ_Wudang'), R = A.root;
  // 顺应山头高程的收边石台基础（深入 -0.45m 贴合坡地）
  R.prism('bluestone', 0, -0.45, 0, 12.6, 0.95, 13.4, { wTop: 12.0, dTop: 12.8 });
  R.prism('slate_plaza', 0, 0.48, -0.8, 11.4, 0.08, 10.6);

  // 前向登高青石阶梯（5 级拾级而上）
  for (let i = 0; i < 5; i++) {
    R.prism('bluestone', 0, -0.15 + i * 0.14, 6.2 - i * 0.42, 4.4 - i * 0.12, 0.18, 0.50);
  }
  // 阶梯两侧石栏望柱与石狮墩
  for (const sx of [-2.25, 2.25]) {
    R.prism('bluestone', sx, 0.0, 5.2, 0.34, 1.05, 2.2);
    R.prism('bluestone', sx, 0.1, 6.35, 0.56, 0.72, 0.56);
    R.ellipsoid('bluestone', sx, 1.02, 6.35, 0.24, 0.28, 0.24, 4, 6, [1.06, 1.04, 1.0]);
  }

  // 四柱三间道观山门牌坊（正南入口）
  for (const px of [-3.6, -1.45, 1.45, 3.6]) {
    R.prism('bluestone', px, 0.52, 3.7, 0.62, 0.85, 0.66); // 夹杆石鼓墩
    R.cylinder('redlacquer', px, 1.32, 3.7, 0.18, 0.16, Math.abs(px) < 2 ? 3.85 : 2.95, 8);
  }
  // 牌坊额枋与鎏金「武当山」大匾
  R.prism('timber', 0, 4.05, 3.7, 7.6, 0.42, 0.36, { tint: [0.95, 0.85, 0.72] });
  R.prism('redlacquer', 0, 4.55, 3.7, 3.3, 0.58, 0.32);
  R.prism('gold_plaque', 0, 4.72, 3.88, 2.15, 0.48, 0.08);
  // 中央主楼 + 两侧次楼孔雀绿/青琉璃重檐飞檐
  R.chineseRoof(0, 5.15, 3.7, 4.6, 1.95, 1.32, { mat: 'glaze_green', style: 'hip' });
  R.chineseRoof(-2.65, 4.22, 3.7, 2.85, 1.65, 0.92, { mat: 'glaze_green', style: 'hip' });
  R.chineseRoof(2.65, 4.22, 3.7, 2.85, 1.65, 0.92, { mat: 'glaze_green', style: 'hip' });
  R.lantern(-1.45, 3.65, 4.05, 1.05); R.lantern(1.45, 3.65, 4.05, 1.05);

  // 道观青石围墙（朱红墙面+青瓦压顶，留出前庭开阔视野）
  for (const sx of [-5.5, 5.5]) {
    R.prism('vermilion_wall', sx, 0.52, -0.9, 0.42, 2.15, 9.2);
    R.prism('claytile', sx, 2.66, -0.9, 0.68, 0.24, 9.4);
  }
  R.prism('vermilion_wall', 0, 0.52, -5.5, 11.4, 2.35, 0.44);
  R.prism('claytile', 0, 2.86, -5.5, 11.6, 0.26, 0.72);

  // 中庭青铜道家香炉与拜石
  R.prism('bluestone', 0, 0.56, 0.9, 1.5, 0.26, 1.5);
  R.cylinder('metal', 0, 0.82, 0.9, 0.46, 0.56, 0.72, 8, { tint: [0.82, 0.78, 0.65] });
  R.prism('ember_forge', 0, 1.52, 0.9, 0.56, 0.14, 0.56);

  // 抬高台基上的玄帝/真武正殿（重檐明黄/孔雀绿道观主殿）
  R.prism('bluestone', 0, 0.52, -2.55, 8.2, 0.95, 5.2, { wTop: 7.8, dTop: 4.8 });
  R.prism('bluestone', 0, 0.56, 0.15, 2.8, 0.45, 0.95);
  R.prism('vermilion_wall', 0, 1.46, -2.6, 6.8, 2.85, 3.9);
  for (const cx of [-2.9, -1.0, 1.0, 2.9]) {
    R.cylinder('redlacquer', cx, 1.46, -0.45, 0.15, 0.14, 2.75, 8);
  }
  R.prism('redlacquer', 0, 1.46, -0.64, 1.75, 2.2, 0.12);
  R.prism('gold_plaque', 0, 3.85, -0.54, 1.8, 0.44, 0.08);
  // 重檐道观殿顶（下檐绿琉璃 + 上檐金顶重檐）
  R.chineseRoof(0, 4.25, -2.55, 8.6, 5.5, 1.55, { mat: 'glaze_green', style: 'hip' });
  R.prism('vermilion_wall', 0, 5.15, -2.55, 5.2, 1.05, 2.8);
  R.chineseRoof(0, 6.18, -2.55, 6.6, 4.1, 1.48, { mat: 'glaze_gold', style: 'hip' });

  // 两侧钟鼓亭与苍松
  for (const sx of [-4.2, 4.2]) {
    R.prism('bluestone', sx, 0.52, 1.25, 1.7, 0.35, 1.7);
    for (const dx of [-0.62, 0.62]) for (const dz of [-0.62, 0.62]) {
      R.cylinder('redlacquer', sx + dx, 0.86, 1.25 + dz, 0.08, 0.08, 1.95, 6);
    }
    R.chineseRoof(sx, 2.80, 1.25, 2.25, 2.25, 0.95, { mat: 'glaze_green', style: 'hip' });
    R.pineTree(sx * 1.08, 0.52, -4.3, 1.15);
  }
  return A;
}

// 2. 全庄村委会（quanzhuang）— 村级办公院落、入口牌匾
function buildQuanzhuang() {
  const A = new Asset('SM_JZG_Econ_Quanzhuang'), R = A.root;
  // 院落混凝土地坪
  R.prism('bluestone', 0, -0.35, 0, 12.6, 0.45, 11.8);
  R.prism('slate_plaza', 0, 0.10, 0, 12.1, 0.06, 11.3, { tint: [1.06, 1.05, 1.02] });

  // 两层乡村便民村委办公主楼（北侧）
  R.prism('concrete_modern', 0, 0.16, -2.5, 9.8, 0.38, 4.8, { tint: [0.82, 0.84, 0.86] });
  R.prism('plaster', 0, 0.54, -2.5, 9.6, 5.2, 4.5, { tint: [1.04, 1.03, 1.0] });
  // 浅灰外墙腰线与女儿墙挑檐
  R.prism('concrete_modern', 0, 3.02, -2.5, 9.8, 0.24, 4.7, { tint: [0.85, 0.87, 0.90] });
  R.prism('concrete_modern', 0, 5.74, -2.5, 10.0, 0.42, 4.9, { tint: [0.92, 0.94, 0.96] });
  // 坡屋顶（乡村蓝灰彩钢/青瓦屋顶）
  R.pitchedRoof(0, 6.12, -2.5, 10.2, 5.1, 1.35, 'glaze_blue', [0.86, 0.92, 1.04]);

  // 入口雨棚门厅 + 醒目大红鎏金「全庄村委会」牌匾
  R.prism('bluestone', 0, 0.16, 0.05, 3.6, 0.36, 1.35);
  for (const cx of [-1.45, 1.45]) R.prism('concrete_modern', cx, 0.52, 0.55, 0.26, 2.45, 0.26);
  R.prism('concrete_modern', 0, 2.95, 0.15, 3.8, 0.34, 1.5, { tint: [0.92, 0.94, 0.96] });
  R.prism('redlacquer', 0, 3.30, 0.82, 3.55, 0.62, 0.14);
  R.prism('gold_plaque', 0, 3.42, 0.91, 2.85, 0.38, 0.06);
  R.prism('glass_modern', 0, 0.52, -0.22, 1.9, 2.25, 0.10);

  // 两层办公窗户
  R.windowRow(-3.15, 1.15, -0.22, 2.6, 1.35, 2);
  R.windowRow(3.15, 1.15, -0.22, 2.6, 1.35, 2);
  R.windowRow(0, 3.72, -0.22, 8.6, 1.38, 5);

  // 左侧村务公开栏 / 宣传橱窗 + 右侧国旗台
  R.prism('metal', -4.3, 0.16, 2.2, 0.14, 2.15, 0.14);
  R.prism('metal', -1.9, 0.16, 2.2, 0.14, 2.15, 0.14);
  R.prism('redlacquer', -3.1, 0.88, 2.2, 2.55, 1.25, 0.18);
  R.prism('plaster', -3.1, 0.96, 2.31, 2.25, 0.98, 0.05);
  R.pitchedRoof(-3.1, 2.25, 2.2, 2.85, 0.72, 0.28, 'glaze_blue');

  R.prism('bluestone', 3.4, 0.16, 2.3, 1.35, 0.38, 1.35);
  R.cylinder('steel_blade', 3.4, 0.54, 2.3, 0.06, 0.04, 5.4, 8);
  R.prism('redlacquer', 4.02, 4.95, 2.3, 1.15, 0.72, 0.05, { tint: [1.22, 0.62, 0.55] });

  // 前院矮围墙与双砖柱院门（院门挂村委铭牌）
  for (const sx of [-5.95, 5.95]) {
    R.prism('greybrick', sx, 0.16, 0.6, 0.34, 1.45, 9.6);
  }
  for (const sx of [-3.95, 3.95]) {
    R.prism('greybrick', sx, 0.16, 5.35, 3.9, 1.42, 0.34);
  }
  for (const gx of [-1.95, 1.95]) {
    R.prism('greybrick', gx, 0.16, 5.35, 0.56, 2.35, 0.56);
    R.prism('bluestone', gx, 2.51, 5.35, 0.68, 0.16, 0.68);
  }
  // 院门外挂竖牌
  R.prism('plaster', -1.95, 1.02, 5.65, 0.32, 1.15, 0.06);
  R.prism('redlacquer', -1.95, 1.12, 5.69, 0.18, 0.92, 0.03);

  // 院角绿化松树
  R.pineTree(-4.9, 0.16, 4.2, 0.82);
  R.pineTree(4.9, 0.16, 4.2, 0.82);
  return A;
}

// 3. 会沟完全小学（huigou）— 乡村完小：二层外廊红砖白墙教学楼、铁艺拱门校门与篮球小操场
function buildHuigouSchool() {
  const A = new Asset('SM_JZG_Econ_HuigouSchool'), R = A.root;
  R.prism('bluestone', 0, -0.35, 0, 14.2, 0.45, 13.0);
  R.prism('concrete_modern', 0, 0.10, 0, 13.8, 0.06, 12.6, { tint: [1.04, 1.02, 0.98] });

  // 二层一字形外廊教学楼（北侧，暖白墙+红砖柱/外廊，极具乡村完小辨识度）
  R.prism('greybrick', 0, 0.16, -3.55, 11.6, 0.45, 4.3, { tint: [1.08, 0.84, 0.78] });
  R.prism('plaster_ochre', 0, 0.60, -3.95, 11.2, 5.15, 3.25, { tint: [1.06, 1.02, 0.96] });
  // 外廊平台与护栏（一二层）
  R.prism('concrete_modern', 0, 3.15, -2.0, 11.4, 0.22, 1.25);
  R.prism('redlacquer', 0, 3.37, -1.42, 11.4, 0.78, 0.12, { tint: [0.98, 0.65, 0.56] });
  for (let i = -5; i <= 5; i += 2) {
    R.prism('greybrick', i * 1.04, 0.60, -1.45, 0.24, 5.15, 0.24, { tint: [1.1, 0.8, 0.72] });
  }
  // 坡屋顶与教学楼顶标语红牌
  R.pitchedRoof(0, 5.75, -3.55, 11.9, 4.8, 1.45, 'claytile', [0.96, 0.82, 0.76]);
  R.prism('redlacquer', 0, 6.25, -1.42, 6.4, 0.62, 0.12);
  R.prism('gold_plaque', 0, 6.38, -1.34, 5.4, 0.34, 0.05);

  // 教室窗户排布
  R.windowRow(0, 1.25, -2.30, 10.2, 1.38, 6);
  R.windowRow(0, 3.85, -2.30, 10.2, 1.38, 6);

  // 操场（前院：水泥篮球场 + 双篮球架 + 红土边缘跑道）
  R.prism('rammed_earth', 0, 0.16, 2.25, 11.4, 0.06, 5.2, { tint: [1.14, 0.76, 0.62] });
  R.prism('concrete_modern', 0, 0.20, 2.25, 7.6, 0.05, 3.9, { tint: [0.76, 0.92, 0.82] });
  // 两侧篮球架
  for (const sx of [-3.65, 3.65]) {
    const dir = sx < 0 ? 1 : -1;
    R.cylinder('steel_blade', sx, 0.24, 2.25, 0.07, 0.06, 2.55, 6);
    R.prism('steel_blade', sx + dir * 0.32, 2.48, 2.25, 0.64, 0.08, 0.08);
    R.prism('plaster', sx + dir * 0.62, 2.22, 2.25, 0.08, 0.76, 1.05);
    R.prism('redlacquer', sx + dir * 0.74, 2.34, 2.25, 0.24, 0.05, 0.26);
  }

  // 升旗台（操场北中）
  R.prism('bluestone', 0, 0.22, -0.55, 1.4, 0.32, 1.1);
  R.cylinder('steel_blade', 0, 0.54, -0.55, 0.06, 0.04, 5.2, 8);
  R.prism('redlacquer', 0.58, 4.82, -0.55, 1.08, 0.66, 0.05, { tint: [1.22, 0.6, 0.54] });

  // 校园围墙、独立拱门校门与传达室（南侧）
  for (const sx of [-6.75, 6.75]) R.prism('plaster', sx, 0.16, 0.3, 0.30, 1.55, 11.4);
  R.prism('plaster', -4.25, 0.16, 5.95, 5.0, 1.55, 0.30);
  R.prism('plaster', 4.55, 0.16, 5.95, 4.4, 1.55, 0.30);
  // 校门双砖柱 + 铁艺拱门横梁
  for (const gx of [-1.75, 2.15]) {
    R.prism('greybrick', gx, 0.16, 5.95, 0.62, 2.75, 0.62, { tint: [1.1, 0.82, 0.74] });
    R.prism('bluestone', gx, 2.91, 5.95, 0.74, 0.18, 0.74);
  }
  R.prism('redlacquer', 0.20, 2.75, 5.95, 4.35, 0.48, 0.24);
  R.prism('gold_plaque', 0.20, 2.84, 6.09, 3.25, 0.30, 0.05);
  // 传达室（校门右侧）
  R.prism('plaster', 3.45, 0.16, 5.05, 2.15, 2.25, 1.85);
  R.pitchedRoof(3.45, 2.41, 5.05, 2.45, 2.15, 0.58, 'claytile');
  R.prism('glass_modern', 3.45, 0.95, 5.98, 1.15, 0.85, 0.06);

  R.pineTree(-5.6, 0.16, 4.8, 0.88);
  R.pineTree(5.6, 0.16, 4.8, 0.88);
  return A;
}

// 4. 第四中心小学（school4）— 共享教学楼模块，L形双翼三层中心综合楼 + 气派石柱校门 + 标准操场主席台
function buildSchool4() {
  const A = new Asset('SM_JZG_Econ_School4'), R = A.root;
  R.prism('bluestone', 0, -0.35, 0, 15.6, 0.45, 14.4);
  R.prism('concrete_modern', 0, 0.10, 0, 15.2, 0.06, 14.0, { tint: [1.03, 1.02, 1.0] });

  // 主教学楼（北翼 3 层，共享暖白+赭黄模块但更高更气派）
  R.prism('bluestone', -0.8, 0.16, -4.15, 12.2, 0.45, 4.2);
  R.prism('plaster_ochre', -0.8, 0.60, -4.15, 11.8, 7.65, 3.85, { tint: [1.04, 1.0, 0.94] });
  // 居中玻璃门厅与钟楼坡顶
  R.prism('concrete_modern', -0.8, 0.60, -2.05, 3.4, 8.2, 0.65, { tint: [0.95, 0.96, 0.98] });
  R.prism('glass_modern', -0.8, 0.95, -1.72, 2.55, 6.85, 0.10);
  R.pitchedRoof(-0.8, 8.25, -4.15, 12.2, 4.4, 1.55, 'glaze_blue', [0.85, 0.94, 1.05]);
  R.prism('redlacquer', -0.8, 8.75, -1.70, 3.35, 0.56, 0.14);
  R.prism('gold_plaque', -0.8, 8.86, -1.61, 2.55, 0.34, 0.05);
  // 主楼三层窗户
  for (let fl = 0; fl < 3; fl++) {
    const wy = 1.25 + fl * 2.42;
    R.windowRow(-4.75, wy, -2.20, 3.7, 1.35, 3);
    R.windowRow(3.15, wy, -2.20, 3.7, 1.35, 3);
  }

  // 东侧 L 形实验副楼（2 层）
  R.prism('plaster_ochre', 5.15, 0.16, -0.35, 3.45, 5.45, 6.2, { tint: [1.02, 0.98, 0.92] });
  R.pitchedRoof(5.15, 5.61, -0.35, 3.85, 6.55, 1.15, 'glaze_blue', [0.85, 0.94, 1.05]);
  R.prism('glass_modern', 3.40, 1.25, -0.35, 0.10, 1.4, 4.6);
  R.prism('glass_modern', 3.40, 3.65, -0.35, 0.10, 1.4, 4.6);

  // 塑胶红跑道绿茵操场（西南侧）
  R.prism('vermilion_wall', -2.0, 0.16, 2.25, 8.8, 0.07, 5.4, { tint: [1.12, 0.70, 0.62] });
  R.prism('pine_foliage', -2.0, 0.21, 2.25, 6.8, 0.06, 3.6, { tint: [1.15, 1.32, 0.95] });
  // 带遮阳棚主席台 + 旗杆
  R.prism('bluestone', -2.0, 0.22, -0.85, 3.8, 0.42, 1.25);
  for (const cx of [-3.6, -0.4]) R.cylinder('steel_blade', cx, 0.64, -0.85, 0.07, 0.06, 2.2, 6);
  R.prism('glaze_blue', -2.0, 2.82, -0.85, 4.1, 0.18, 1.55);
  R.cylinder('steel_blade', -2.0, 0.64, 0.05, 0.06, 0.04, 5.6, 8);
  R.prism('redlacquer', -1.38, 5.25, 0.05, 1.15, 0.72, 0.05, { tint: [1.22, 0.6, 0.54] });

  // 气派中心小学校门与迎宾花坛（南侧）
  for (const sx of [-7.4, 7.4]) R.prism('concrete_modern', sx, 0.16, 0.5, 0.32, 1.7, 12.2);
  R.prism('concrete_modern', -5.2, 0.16, 6.6, 4.4, 1.7, 0.32);
  R.prism('concrete_modern', 5.2, 0.16, 6.6, 4.4, 1.7, 0.32);
  for (const gx of [-2.85, -1.95, 1.95, 2.85]) {
    R.prism('bluestone', gx, 0.16, 6.6, 0.64, Math.abs(gx) < 2.2 ? 3.25 : 2.45, 0.68, { tint: [1.08, 1.06, 1.02] });
  }
  R.prism('concrete_modern', 0, 3.15, 6.6, 5.4, 0.55, 0.62, { tint: [1.06, 1.05, 1.02] });
  R.prism('redlacquer', 0, 3.22, 6.92, 4.2, 0.42, 0.08);
  R.prism('gold_plaque', 0, 3.30, 6.97, 3.4, 0.26, 0.04);
  // 校门迎宾花坛
  R.prism('bluestone', 4.6, 0.16, 4.6, 2.4, 0.42, 1.8);
  R.ellipsoid('pine_foliage', 4.6, 0.85, 4.6, 0.85, 0.42, 0.62, 4, 7, [1.18, 1.28, 0.92]);
  R.pineTree(-6.2, 0.16, 5.3, 0.92);
  R.pineTree(6.2, 0.16, 5.3, 0.92);
  return A;
}

// 5. 冯营广场（fengying）— 开敞铺地广场 + 入口牌坊告示栏 + 中心可辨认文化设施
function buildFengyingPlaza() {
  const A = new Asset('SM_JZG_Econ_FengyingPlaza'), R = A.root;
  // 大面积开阔青石/花岗岩广场地坪（四周开敞留白）
  R.prism('bluestone', 0, -0.35, 0, 14.8, 0.44, 14.8);
  R.prism('slate_plaza', 0, 0.09, 0, 14.2, 0.06, 14.2, { tint: [1.06, 1.04, 1.0] });
  // 广场中央八角形拼花微抬中心圈（保留大面积开阔地面）
  R.cylinder('bluestone', 0, 0.15, -0.8, 3.85, 3.72, 0.14, 8, { tint: [1.1, 1.07, 1.02] });
  R.cylinder('slate_plaza', 0, 0.29, -0.8, 3.15, 3.10, 0.06, 8, { tint: [0.92, 0.94, 0.98] });

  // 中心可辨认标志物：冯营文化石碑雕塑亭台（位于广场中偏北）
  R.cylinder('bluestone', 0, 0.35, -0.8, 1.35, 1.15, 0.55, 8);
  R.prism('redlacquer', 0, 0.90, -0.8, 0.72, 2.55, 0.72, { wTop: 0.48, dTop: 0.48 });
  R.prism('gold_plaque', 0, 1.45, -0.42, 0.52, 1.45, 0.08);
  // 雕塑顶部祥云金环/宝顶
  R.cylinder('gold_plaque', 0, 3.45, -0.8, 0.62, 0.62, 0.18, 10);
  R.ellipsoid('gold_plaque', 0, 4.05, -0.8, 0.42, 0.46, 0.42, 5, 8);

  // 北侧乡村文化小戏台 / 凉廊背屏
  R.prism('bluestone', 0, 0.15, -5.65, 7.6, 0.55, 2.4);
  for (const cx of [-3.3, -1.1, 1.1, 3.3]) {
    R.cylinder('redlacquer', cx, 0.70, -4.65, 0.14, 0.13, 2.85, 8);
    R.cylinder('redlacquer', cx, 0.70, -6.55, 0.14, 0.13, 2.85, 8);
  }
  R.prism('plaster', 0, 0.70, -6.55, 6.8, 2.65, 0.26);
  R.prism('redlacquer', 0, 1.25, -6.38, 4.2, 1.55, 0.08);
  R.prism('gold_plaque', 0, 1.65, -6.32, 3.2, 0.72, 0.05);
  R.chineseRoof(0, 3.55, -5.60, 8.6, 3.4, 1.38, { mat: 'claytile', style: 'hip' });

  // 南向入口文化门楼牌匾 + 两侧乡村告示栏
  for (const px of [-2.45, 2.45]) {
    R.prism('bluestone', px, 0.15, 6.25, 0.62, 0.78, 0.62);
    R.cylinder('redlacquer', px, 0.92, 6.25, 0.16, 0.15, 3.05, 8);
  }
  R.prism('timber', 0, 3.45, 6.25, 5.4, 0.36, 0.30);
  R.prism('gold_plaque', 0, 3.68, 6.42, 2.35, 0.46, 0.08);
  R.chineseRoof(0, 4.02, 6.25, 6.2, 1.65, 0.98, { mat: 'claytile', style: 'hip' });
  R.lantern(-2.45, 3.25, 6.55, 0.95); R.lantern(2.45, 3.25, 6.55, 0.95);

  for (const sx of [-4.85, 4.85]) {
    R.prism('timber', sx - 0.85, 0.15, 6.15, 0.14, 2.05, 0.14);
    R.prism('timber', sx + 0.85, 0.15, 6.15, 0.14, 2.05, 0.14);
    R.prism('redlacquer', sx, 0.88, 6.15, 1.85, 1.12, 0.16);
    R.prism('plaster', sx, 0.96, 6.25, 1.62, 0.88, 0.05);
    R.chineseRoof(sx, 2.18, 6.15, 2.25, 0.85, 0.36, { mat: 'claytile', style: 'gable' });
  }

  // 四角绿化树池、石条凳与景观灯（保持中间大块开敞地面）
  for (const sx of [-5.85, 5.85]) {
    for (const sz of [-3.6, 3.2]) {
      R.prism('bluestone', sx, 0.15, sz, 1.7, 0.38, 1.7);
      R.pineTree(sx, 0.45, sz, 0.78);
    }
    R.prism('bluestone', sx * 0.94, 0.15, -0.2, 0.56, 0.48, 2.35);
    R.cylinder('metal', sx * 0.88, 0.15, 1.8, 0.08, 0.06, 2.85, 6);
    R.ellipsoid('ember_forge', sx * 0.88, 3.08, 1.8, 0.18, 0.22, 0.18, 4, 6);
  }
  return A;
}

/* ================================================================
 * 3. 模块化桥梁 4 件套（支持任意长度拼装）
 * ================================================================ */

// 6. 青石桥面节段（bridge_deck）— 标准 4.0m 长度，含弧拱底托、桥面石板与两侧雕花栏杆
function buildBridgeDeck() {
  const A = new Asset('SM_JZG_Bridge_Deck_01'), R = A.root;
  const L = 4.0, W = 3.8;
  // 主桥面板与两侧弧形拱肋
  R.prism('bluestone', 0, -0.35, 0, L, 0.48, W);
  R.prism('slate_plaza', 0, 0.13, 0, L, 0.08, W - 0.42, { tint: [1.05, 1.04, 1.0] });
  // 桥下微拱券承托结构（无缝衔接相邻节段与桥墩）
  for (const sx of [-1.45, 1.45]) {
    R.prism('bluestone', sx, -0.82, 0, 1.10, 0.52, W - 0.16, { wTop: 0.78, tint: [0.90, 0.90, 0.92] });
  }
  R.prism('bluestone', 0, -0.58, 0, L, 0.24, W - 0.24, { tint: [0.88, 0.88, 0.90] });
  // 两侧石栏杆、扶手与莲花望柱
  for (const sz of [-W / 2 + 0.16, W / 2 - 0.16]) {
    R.prism('bluestone', 0, 0.13, sz, L, 0.18, 0.30);
    R.prism('bluestone', 0, 0.31, sz, L - 0.12, 0.52, 0.14, { tint: [1.06, 1.05, 1.02] });
    R.prism('bluestone', 0, 0.83, sz, L, 0.12, 0.24);
    for (const px of [-1.85, 0, 1.85]) {
      R.prism('bluestone', px, 0.13, sz, 0.28, 0.96, 0.28);
      R.ellipsoid('bluestone', px, 1.18, sz, 0.14, 0.15, 0.14, 4, 6, [1.08, 1.06, 1.02]);
    }
  }
  return A;
}

// 7. 分水青石桥墩（bridge_pier）— 深入河床、双面尖头分水堰与帽石
function buildBridgePier() {
  const A = new Asset('SM_JZG_Bridge_Pier_01'), R = A.root;
  // 沉入河床的宽大基础承台
  R.prism('bluestone', 0, -2.2, 0, 1.75, 0.55, 5.2, { wTop: 1.55, dTop: 4.9, tint: [0.82, 0.84, 0.86] });
  // 主墩身（微微收分）
  R.prism('bluestone', 0, -1.65, 0, 1.45, 2.25, 4.4, { wTop: 1.28, dTop: 4.15 });
  // 上下游三角形分水尖（抵御丹江水流）
  for (const dir of [-1, 1]) {
    R.cylinder('bluestone', 0, -1.65, dir * 2.15, 0.72, 0.62, 2.15, 4, { tint: [0.92, 0.92, 0.94] });
    R.cylinder('bluestone', 0, 0.50, dir * 2.15, 0.68, 0.08, 0.42, 4);
  }
  // 外挑青石帽石（承托桥面节段）
  R.prism('bluestone', 0, 0.58, 0, 1.62, 0.34, 4.55, { tint: [1.06, 1.05, 1.02] });
  R.prism('slate_plaza', 0, 0.92, 0, 1.48, 0.10, 4.35);
  return A;
}

// 8. 石桥望柱栏杆节段（bridge_railing）— 独立可复用 4.0m 雕花石栏
function buildBridgeRailing() {
  const A = new Asset('SM_JZG_Bridge_Railing_01'), R = A.root;
  R.prism('bluestone', 0, -0.15, 0, 4.0, 0.32, 0.34);
  R.prism('bluestone', 0, 0.17, 0, 3.85, 0.58, 0.14, { tint: [1.06, 1.05, 1.02] });
  // 栏板浮雕方框纹
  for (const bx of [-0.95, 0.95]) {
    R.prism('slate_plaza', bx, 0.27, 0, 1.35, 0.36, 0.18);
  }
  R.prism('bluestone', 0, 0.75, 0, 4.0, 0.14, 0.26);
  for (const px of [-1.85, 0, 1.85]) {
    R.prism('bluestone', px, -0.15, 0, 0.30, 1.18, 0.30);
    R.prism('bluestone', px, 1.03, 0, 0.36, 0.09, 0.36);
    R.ellipsoid('bluestone', px, 1.22, 0, 0.15, 0.17, 0.15, 4, 7, [1.08, 1.06, 1.02]);
  }
  return A;
}

// 9. 桥头引桥坡道（bridge_ramp）— 缓坡台阶 + 八字外扩石护墙 + 桥头石墩
function buildBridgeRamp() {
  const A = new Asset('SM_JZG_Bridge_Ramp_01'), R = A.root;
  // 从 +Z (地面 0m) 缓慢爬升到 -Z (桥面 0.85m)
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const u = i / (steps - 1);
    const z = 1.9 - i * 0.76;
    const h = 0.22 + u * 0.68;
    const w = 3.8 + (1 - u) * 0.9; // 桥头呈八字形向道路微扩
    R.prism('bluestone', 0, -0.35, z, w, h + 0.35, 0.82);
    R.prism('slate_plaza', 0, h, z, w - 0.5, 0.06, 0.78, { tint: [1.05, 1.04, 1.0] });
    // 两侧随坡拾级石护墙
    for (const sx of [-1, 1]) {
      const wx = sx * (w / 2 - 0.16);
      R.prism('bluestone', wx, h, z, 0.30, 0.72, 0.80);
    }
  }
  // 桥头入口双尊高大望柱石墩
  for (const sx of [-2.22, 2.22]) {
    R.prism('bluestone', sx, -0.25, 2.25, 0.54, 1.38, 0.54);
    R.prism('bluestone', sx, 1.13, 2.25, 0.64, 0.14, 0.64);
    R.ellipsoid('bluestone', sx, 1.48, 2.25, 0.24, 0.28, 0.24, 5, 7, [1.08, 1.05, 1.0]);
  }
  return A;
}

/* ================================================================
 * 4. 渡口与河船 3 件套（ferry_steps / ferry_pier / river_boat）
 * ================================================================ */

// 10. 靠岸台阶（ferry_steps）— 临江青石踏步码头与系缆石桩
function buildFerrySteps() {
  const A = new Asset('SM_JZG_Ferry_Steps_01'), R = A.root;
  // 后部码头平岸平台
  R.prism('bluestone', 0, -0.55, -1.55, 5.2, 1.55, 2.2);
  R.prism('slate_plaza', 0, 1.00, -1.55, 4.9, 0.07, 2.0);
  // 7 级探入江水的青石宽踏步
  for (let i = 0; i < 7; i++) {
    const z = -0.32 + i * 0.48;
    const topY = 0.88 - i * 0.18;
    R.prism('bluestone', 0, -0.75, z, 4.2, topY + 0.75, 0.52);
  }
  // 两侧斜坡石砌挡墙与系缆石桩
  for (const sx of [-2.35, 2.35]) {
    R.prism('bluestone', sx, -0.65, 0.4, 0.52, 1.65, 4.8, { dTop: 3.6 });
    R.cylinder('bluestone', sx, 0.95, -0.85, 0.18, 0.16, 0.62, 8);
    R.cylinder('bluestone', sx, 0.55, 1.65, 0.16, 0.14, 0.58, 8);
  }
  // 渡口石碑
  R.prism('bluestone', -1.85, 1.06, -2.05, 0.68, 1.55, 0.24);
  R.prism('gold_plaque', -1.85, 1.35, -1.91, 0.42, 0.95, 0.05);
  return A;
}

// 11. 栈桥模块（ferry_pier）— 可拼接圆木桩栈桥、木跳板、麻绳护柱与码头红灯笼
function buildFerryPier() {
  const A = new Asset('SM_JZG_Ferry_Pier_01'), R = A.root;
  // 深入河床的 4 对粗木桩
  for (let i = 0; i < 4; i++) {
    const z = -2.1 + i * 1.4;
    for (const sx of [-1.25, 1.25]) {
      R.cylinder('timber', sx, -1.65, z, 0.14, 0.12, 2.95, 7, { tint: [0.85, 0.78, 0.72] });
      // 桩顶系缆麻绳圈
      R.cylinder('thatch', sx, 1.05, z, 0.16, 0.16, 0.14, 7);
    }
    // 横向承重木梁
    R.prism('timber', 0, 0.18, z, 2.85, 0.20, 0.20);
  }
  // 纵向主木梁
  for (const sx of [-0.95, 0, 0.95]) R.prism('timber', sx, 0.34, 0, 0.18, 0.16, 5.4);
  // 交错厚木栈道跳板（带自然色差）
  for (let i = 0; i < 14; i++) {
    const z = -2.45 + i * 0.38;
    const k = i % 2 ? [1.06, 1.0, 0.92] : [0.94, 0.88, 0.80];
    R.prism('timber', 0, 0.50, z, 2.75, 0.10, 0.32, { tint: k });
  }
  // 两侧护绳横缆
  for (const sx of [-1.25, 1.25]) {
    R.limb('thatch', [sx, 1.10, -2.1], [sx, 1.10, 2.1], 0.035, 0.035, 6);
  }
  // 栈桥前端木灯杆与红灯笼
  R.cylinder('timber', 1.25, 1.25, 2.1, 0.08, 0.06, 1.65, 6);
  R.prism('timber', 0.95, 2.72, 2.1, 0.72, 0.08, 0.08);
  R.lantern(0.65, 2.42, 2.1, 0.95);
  return A;
}

// 12. 丹江木质乌篷渡船（river_boat）— 多节点（boat_hull + oar_l + oar_r），支持划桨与起伏动画
function buildRiverBoat() {
  const A = new Asset('SM_JZG_RiverBoat_01');
  const hull = A.addPart('boat_hull', [0, 0, 0]);
  // 船底与流线型翘首尖尾船体（沿 +Z 航向）
  hull.prism('timber', 0, -0.14, 0, 1.55, 0.26, 4.4, { wTop: 1.85, dTop: 4.9, tint: [0.82, 0.72, 0.62] });
  // 尖船头与翘船尾
  hull.prism('timber', 0, -0.06, 2.72, 1.35, 0.38, 1.15, { wTop: 0.36, dTop: 0.95, tint: [0.85, 0.74, 0.64] });
  hull.prism('timber', 0, -0.06, -2.72, 1.35, 0.36, 1.15, { wTop: 0.48, dTop: 0.95, tint: [0.85, 0.74, 0.64] });
  // 两侧船舷帮板
  for (const sx of [-0.88, 0.88]) {
    hull.prism('timber', sx, 0.12, 0, 0.12, 0.38, 4.65, { tint: [0.96, 0.88, 0.78] });
  }
  // 船舱木甲板
  hull.prism('timber', 0, 0.12, 0, 1.66, 0.08, 4.45, { tint: [1.08, 1.0, 0.88] });
  // 传统拱形乌篷（深褐竹篾篷顶，分 5 段拱形弯折）
  const archSegs = 6;
  for (let i = 0; i < archSegs; i++) {
    const a0 = (i / archSegs) * Math.PI, a1 = ((i + 1) / archSegs) * Math.PI;
    const x0 = Math.cos(a0) * 0.94, y0 = 0.44 + Math.sin(a0) * 0.92;
    const x1 = Math.cos(a1) * 0.94, y1 = 0.44 + Math.sin(a1) * 0.92;
    hull.quad('claytile', [x0, y0, -1.15], [x1, y1, -1.15], [x1, y1, 1.15], [x0, y0, 1.15], [0, 0], [1, 0], [1, 2], [0, 2], 0.92, 0.92, 0.96, 0.96, [0.82, 0.74, 0.64]);
    hull.quad('timber', [x1, y1, -1.15], [x0, y0, -1.15], [x0, y0, 1.15], [x1, y1, 1.15], [0, 0], [1, 0], [1, 2], [0, 2], 0.7, 0.7, 0.7, 0.7);
  }
  // 船舱长凳、货包、船头系缆桩与船头红灯笼
  hull.prism('timber', 0, 0.20, 1.65, 1.38, 0.22, 0.36);
  hull.ellipsoid('cloth_awning', -0.25, 0.42, -1.65, 0.32, 0.22, 0.44, 4, 6, [1.05, 0.98, 0.86]);
  hull.ellipsoid('cloth_awning', 0.28, 0.40, -1.55, 0.28, 0.20, 0.38, 4, 6, [0.95, 0.88, 0.76]);
  hull.cylinder('timber', 0, 0.22, 2.55, 0.08, 0.07, 0.42, 6);
  hull.cylinder('timber', 0, 0.22, 2.05, 0.05, 0.04, 1.25, 6);
  hull.lantern(0, 1.28, 2.28, 0.72);

  // 左右独立可动木桨
  for (const side of [-1, 1]) {
    const oar = A.addPart(side < 0 ? 'oar_l' : 'oar_r', [side * 0.94, 0.48, 1.45]);
    oar.limb('timber', [0, 0, 0], [side * 1.15, -0.52, -0.35], 0.04, 0.035, 6);
    oar.beam('timber', side * 1.32, -0.60, -0.42, 0.62, 0.04, 0.22, 0, side * 0.32, -side * 0.42, { tint: [1.1, 1.0, 0.88] });
  }
  return A;
}

/* ================================================================
 * 5. 街巷与河岸 4 件套（street_archway / street_lamp / tree_willow / tree_broadleaf）
 * ================================================================ */

// 13. 古街牌楼（street_archway）— 跨街四柱三间三楼木石牌坊
function buildStreetArchway() {
  const A = new Asset('SM_JZG_Street_Archway_01'), R = A.root;
  // 四座青石夹杆石鼓墩与朱漆立柱（宽 8.4m 跨过古街）
  for (const px of [-3.9, -1.75, 1.75, 3.9]) {
    R.prism('bluestone', px, -0.35, 0, 0.76, 1.18, 0.86);
    R.prism('bluestone', px, 0.15, 0, 0.48, 0.72, 1.48, { tint: [1.06, 1.05, 1.02] });
    const h = Math.abs(px) < 2.2 ? 4.65 : 3.45;
    R.cylinder('redlacquer', px, 0.82, 0, 0.20, 0.18, h, 8);
  }
  // 雕梁额枋、雀替与鎏金「荆紫关古街」大牌匾
  R.prism('timber', 0, 4.35, 0, 8.2, 0.42, 0.38);
  R.prism('redlacquer', 0, 4.88, 0, 3.85, 0.62, 0.34);
  R.prism('gold_plaque', 0, 5.04, 0.19, 2.45, 0.48, 0.06);
  R.prism('gold_plaque', 0, 5.04, -0.19, 2.45, 0.48, 0.06);
  // 边间花板
  for (const sx of [-2.82, 2.82]) {
    R.prism('redlacquer', sx, 3.72, 0, 1.85, 0.46, 0.24);
  }
  // 主楼 + 双次楼歇山翘角瓦顶
  R.chineseRoof(0, 5.50, 0, 5.1, 2.15, 1.42, { mat: 'glaze_green', style: 'hip' });
  R.chineseRoof(-2.95, 4.25, 0, 3.1, 1.75, 0.95, { mat: 'claytile', style: 'hip' });
  R.chineseRoof(2.95, 4.25, 0, 3.1, 1.75, 0.95, { mat: 'claytile', style: 'hip' });
  // 成对红灯笼
  R.lantern(-1.75, 3.95, 0.38, 1.12);
  R.lantern(1.75, 3.95, 0.38, 1.12);
  return A;
}

// 14. 街巷仿古灯杆（street_lamp）
function buildStreetLamp() {
  const A = new Asset('SM_JZG_Street_Lamp_01'), R = A.root;
  // 八角青石灯座
  R.cylinder('bluestone', 0, -0.25, 0, 0.42, 0.34, 0.68, 8);
  R.cylinder('bluestone', 0, 0.43, 0, 0.28, 0.22, 0.24, 8);
  // 深色铸铁/红木灯杆与中式悬臂
  R.cylinder('metal', 0, 0.65, 0, 0.10, 0.065, 3.35, 8);
  R.prism('metal', 0.42, 3.62, 0, 0.92, 0.09, 0.09);
  R.beam('metal', 0.28, 3.35, 0, 0.62, 0.07, 0.07, 0, 0, 0.62);
  R.ellipsoid('gold_plaque', 0, 4.10, 0, 0.10, 0.14, 0.10, 4, 6);
  // 六角仿古宫灯（带暖光灯芯自发光）
  R.cylinder('redlacquer', 0.80, 3.38, 0, 0.34, 0.06, 0.24, 6);
  R.cylinder('ember_forge', 0.80, 2.84, 0, 0.22, 0.26, 0.54, 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    R.cylinder('redlacquer', 0.80 + Math.cos(a) * 0.25, 2.84, Math.sin(a) * 0.25, 0.025, 0.025, 0.56, 4);
  }
  R.cylinder('redlacquer', 0.80, 2.74, 0, 0.18, 0.24, 0.10, 6);
  R.prism('gold_plaque', 0.80, 2.52, 0, 0.06, 0.22, 0.06);
  return A;
}

// 15. 河岸垂柳（tree_willow）— 多节点风动垂丝柳（willow_trunk + frond_0..5）
function buildTreeWillow() {
  const A = new Asset('SM_JZG_Tree_Willow_01');
  const trunk = A.addPart('willow_trunk', [0, 0, 0]);
  // 临水微倾的老柳主干与舒展大枝桠
  trunk.limb('timber', [0, -0.30, 0], [0.22, 1.45, 0.14], 0.34, 0.24, 8, { tint: [0.85, 0.78, 0.68] });
  trunk.limb('timber', [0.22, 1.45, 0.14], [0.42, 2.85, 0.26], 0.24, 0.16, 7);
  const branches = [
    [[0.26, 2.1, 0.18], [-1.35, 3.35, -0.75]],
    [[0.34, 2.4, 0.20], [1.45, 3.55, -0.55]],
    [[0.38, 2.6, 0.24], [1.25, 3.45, 1.15]],
    [[0.30, 2.3, 0.22], [-1.15, 3.25, 1.15]],
    [[0.40, 2.8, 0.26], [0.15, 4.15, -1.10]],
    [[0.40, 2.8, 0.26], [0.25, 4.05, 1.25]]
  ];
  for (const [b0, b1] of branches) {
    trunk.limb('timber', b0, b1, 0.12, 0.06, 6);
  }
  // 伞形顶冠（嫩绿柳叶）
  const willowTint = [1.18, 1.42, 0.88];
  const willowBright = [1.28, 1.52, 0.94];
  trunk.ellipsoid('pine_foliage', 0.28, 4.35, 0.20, 1.75, 0.95, 1.65, 5, 8, willowTint);
  trunk.ellipsoid('pine_foliage', -0.95, 3.75, 0.25, 1.25, 0.78, 1.20, 4, 7, willowBright);
  trunk.ellipsoid('pine_foliage', 1.25, 3.85, 0.15, 1.30, 0.80, 1.25, 4, 7, willowTint);

  // 6 组独立挂垂柳丝节点（展台随微风轻柔摆动）
  branches.forEach(([, tip], idx) => {
    const frond = A.addPart('frond_' + idx, tip);
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2 + idx * 0.7;
      const ox = Math.cos(ang) * 0.42, oz = Math.sin(ang) * 0.42;
      const len = 1.85 + (k % 3) * 0.42;
      const tCol = k % 2 ? willowBright : willowTint;
      frond.prism('pine_foliage', ox, -len, oz, 0.14, len, 0.14, { wTop: 0.26, dTop: 0.26, ry: ang, tint: tCol });
    }
  });
  return A;
}

// 16. 阔叶行道树（tree_broadleaf）— 石砌树池 + 挺拔主干 + 蓬松分层阔叶冠
function buildTreeBroadleaf() {
  const A = new Asset('SM_JZG_Tree_Broadleaf_01'), R = A.root;
  // 方形青石树池围框与护土
  R.prism('bluestone', 0, -0.25, 0, 1.85, 0.42, 1.85);
  R.prism('rammed_earth', 0, 0.08, 0, 1.48, 0.12, 1.48, { tint: [0.76, 0.68, 0.56] });
  // 主干与四向树杈
  R.cylinder('timber', 0, 0.15, 0, 0.24, 0.17, 2.35, 8, { tint: [0.84, 0.76, 0.68] });
  R.limb('timber', [0, 2.1, 0], [-0.95, 3.25, -0.45], 0.12, 0.06, 6);
  R.limb('timber', [0, 2.2, 0], [0.95, 3.35, 0.35], 0.12, 0.06, 6);
  R.limb('timber', [0, 2.15, 0], [0.25, 3.40, -0.92], 0.11, 0.05, 6);
  R.limb('timber', [0, 2.15, 0], [-0.30, 3.30, 0.92], 0.11, 0.05, 6);
  // 蓬松多层阔叶树冠（古槐/梧桐色感）
  const leafA = [1.05, 1.32, 0.85], leafB = [1.18, 1.44, 0.92], leafC = [0.92, 1.22, 0.78];
  R.ellipsoid('pine_foliage', 0, 4.15, 0, 1.55, 1.22, 1.55, 5, 9, leafA);
  R.ellipsoid('pine_foliage', -1.08, 3.55, -0.42, 1.12, 0.92, 1.08, 5, 8, leafB);
  R.ellipsoid('pine_foliage', 1.12, 3.65, 0.38, 1.15, 0.95, 1.12, 5, 8, leafA);
  R.ellipsoid('pine_foliage', 0.28, 3.58, -1.02, 1.05, 0.88, 1.05, 5, 8, leafC);
  R.ellipsoid('pine_foliage', -0.32, 3.48, 1.02, 1.08, 0.90, 1.05, 5, 8, leafB);
  R.ellipsoid('pine_foliage', 0.10, 4.88, -0.08, 1.02, 0.82, 1.02, 5, 8, leafB);
  return A;
}

/* ================================================================
 * 6. 农作物生长阶段 10 件套（共享幼苗 + 共享生长期 + 8 种成熟作物）
 * ================================================================ */
function addSoilPlot(R, ridges = 3) {
  R.prism('rammed_earth', 0, -0.18, 0, 3.4, 0.24, 3.4, { tint: [0.68, 0.56, 0.44] });
  for (let i = 0; i < ridges; i++) {
    const rz = -1.05 + i * 1.05;
    R.prism('rammed_earth', 0, 0.04, rz, 3.15, 0.14, 0.74, { wTop: 2.95, dTop: 0.48, tint: [0.76, 0.62, 0.48] });
  }
}

function buildCropSeedling() {
  const A = new Asset('SM_JZG_Crop_Seedling'), R = A.root;
  addSoilPlot(R);
  const sproutCol = [1.35, 1.62, 0.86];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    R.cylinder('pine_foliage', px, 0.16, pz, 0.028, 0.022, 0.22, 5, { tint: sproutCol });
    R.leafBlade('pine_foliage', px, 0.34, pz, 0.18, 0.28, 0.45, 0.4 + ix, 0.12, sproutCol);
    R.leafBlade('pine_foliage', px, 0.34, pz, 0.18, 0.28, 0.45, 3.54 + ix, 0.12, sproutCol);
  }
  return A;
}

function buildCropSprout() {
  const A = new Asset('SM_JZG_Crop_Sprout'), R = A.root;
  addSoilPlot(R);
  const leafCol = [1.18, 1.48, 0.84];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    R.cylinder('pine_foliage', px, 0.16, pz, 0.04, 0.03, 0.48, 5, { tint: leafCol });
    for (let k = 0; k < 5; k++) {
      R.leafBlade('pine_foliage', px, 0.28 + (k % 2) * 0.16, pz, 0.24, 0.48, 0.55, k * 1.25 + iz, 0.26, leafCol);
    }
  }
  return A;
}

function buildCropRadish() {
  const A = new Asset('SM_JZG_Crop_Radish'), R = A.root;
  addSoilPlot(R);
  const leafCol = [1.15, 1.52, 0.85];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    // 半露土面的饱满白玉萝卜根
    R.ellipsoid('plaster', px, 0.24, pz, 0.18, 0.22, 0.18, 4, 7, [1.08, 1.08, 1.04]);
    R.ellipsoid('pine_foliage', px, 0.36, pz, 0.14, 0.08, 0.14, 3, 6, [1.2, 1.45, 0.95]);
    // 翠绿羽状萝卜缨
    for (let k = 0; k < 6; k++) {
      R.leafBlade('pine_foliage', px, 0.38, pz, 0.24, 0.56, 0.72, (k / 6) * Math.PI * 2 + ix, 0.32, leafCol);
    }
  }
  return A;
}

function buildCropTomato() {
  const A = new Asset('SM_JZG_Crop_Tomato'), R = A.root;
  addSoilPlot(R);
  const leafCol = [0.96, 1.32, 0.78];
  const fruitCol = [1.35, 0.45, 0.35];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    // 竹木支撑攀援架
    R.cylinder('timber', px, 0.16, pz, 0.04, 0.032, 1.38, 5, { tint: [1.12, 1.02, 0.82] });
    // 繁茂番茄藤叶
    R.ellipsoid('pine_foliage', px, 0.65, pz, 0.34, 0.42, 0.34, 4, 7, leafCol);
    R.ellipsoid('pine_foliage', px + 0.06, 1.02, pz - 0.04, 0.26, 0.30, 0.26, 4, 6, leafCol);
    // 4 颗饱满红番茄
    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2 + ix + iz;
      R.ellipsoid('redlacquer', px + Math.cos(a) * 0.28, 0.52 + (f % 2) * 0.34, pz + Math.sin(a) * 0.28, 0.11, 0.10, 0.11, 4, 6, fruitCol);
    }
  }
  return A;
}

function buildCropPoppy() {
  const A = new Asset('SM_JZG_Crop_Poppy'), R = A.root;
  addSoilPlot(R);
  const stemCol = [1.05, 1.28, 1.02];
  const petalCol = [1.38, 0.38, 0.42];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    for (let k = 0; k < 2; k++) {
      const ox = (k ? 0.16 : -0.14), oz = (k ? -0.12 : 0.14);
      const h = 0.88 + (k ? 0.18 : 0);
      R.cylinder('pine_foliage', px + ox, 0.16, pz + oz, 0.03, 0.022, h, 5, { tint: stemCol });
      R.leafBlade('pine_foliage', px + ox, 0.32, pz + oz, 0.20, 0.42, 0.52, k * 2.5 + ix, 0.25, stemCol);
      // 4 片艳红宽花瓣 + 中心青绿蒴果
      for (let p = 0; p < 4; p++) {
        R.leafBlade('redlacquer', px + ox, 0.16 + h, pz + oz, 0.24, 0.26, 0.48, (p / 4) * Math.PI * 2 + iz, -0.05, petalCol);
      }
      R.ellipsoid('pine_foliage', px + ox, 0.22 + h, pz + oz, 0.09, 0.10, 0.09, 4, 6, [1.02, 1.22, 0.94]);
    }
  }
  return A;
}

function buildCropBerry() {
  const A = new Asset('SM_JZG_Crop_Berry'), R = A.root;
  addSoilPlot(R);
  const bushCol = [0.92, 1.30, 0.82];
  const berryCol = [1.32, 0.42, 0.56];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    R.ellipsoid('pine_foliage', px, 0.44, pz, 0.40, 0.32, 0.40, 4, 7, bushCol);
    R.ellipsoid('pine_foliage', px + 0.10, 0.58, pz - 0.08, 0.28, 0.24, 0.28, 4, 6, [1.02, 1.38, 0.88]);
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2 + ix;
      R.ellipsoid('redlacquer', px + Math.cos(a) * 0.32, 0.44 + (b % 2) * 0.18, pz + Math.sin(a) * 0.32, 0.08, 0.08, 0.08, 3, 5, berryCol);
    }
  }
  return A;
}

function buildCropMelon() {
  const A = new Asset('SM_JZG_Crop_Melon'), R = A.root;
  addSoilPlot(R);
  const vineCol = [0.95, 1.32, 0.80];
  const melonCol = [0.76, 1.18, 0.72];
  for (let iz = -1; iz <= 1; iz++) {
    const pz = iz * 1.05;
    R.limb('pine_foliage', [-1.35, 0.20, pz], [1.35, 0.20, pz + 0.15 * iz], 0.04, 0.04, 5, { tint: vineCol });
    for (let ix = -1; ix <= 1; ix++) {
      const px = ix * 0.96;
      R.leafBlade('pine_foliage', px - 0.22, 0.24, pz, 0.34, 0.46, 0.28, 0.6 + ix, 0.22, vineCol);
      R.leafBlade('pine_foliage', px + 0.22, 0.24, pz, 0.34, 0.46, 0.28, 3.6 + iz, 0.22, vineCol);
      // 饱满圆润大西瓜/甜瓜
      if ((ix + iz + 4) % 2 === 0 || (ix === 0 && iz === 0)) {
        R.ellipsoid('glaze_green', px, 0.36, pz + 0.05, 0.30, 0.25, 0.28, 5, 8, melonCol);
      }
    }
  }
  return A;
}

function buildCropChrysanthemum() {
  const A = new Asset('SM_JZG_Crop_Chrysanthemum'), R = A.root;
  addSoilPlot(R);
  const leafCol = [1.0, 1.36, 0.82];
  const goldCol = [1.38, 1.18, 0.48];
  const warmCol = [1.32, 1.02, 0.42];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    R.ellipsoid('pine_foliage', px, 0.38, pz, 0.34, 0.24, 0.34, 4, 7, leafCol);
    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2 + ix;
      const fx = px + Math.cos(a) * 0.18, fz = pz + Math.sin(a) * 0.18, fh = 0.56 + (f % 2) * 0.14;
      R.cylinder('pine_foliage', fx, 0.24, fz, 0.025, 0.02, fh - 0.2, 4, { tint: leafCol });
      R.ellipsoid('gold_plaque', fx, fh + 0.08, fz, 0.16, 0.12, 0.16, 4, 7, f % 2 ? goldCol : warmCol);
    }
  }
  return A;
}

function buildCropCorn() {
  const A = new Asset('SM_JZG_Crop_Corn'), R = A.root;
  addSoilPlot(R);
  const stalkCol = [1.08, 1.38, 0.80];
  const cobCol = [1.36, 1.18, 0.48];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    const h = 1.68 + ((ix + iz + 4) % 2) * 0.16;
    // 高挑挺拔玉米秸秆
    R.cylinder('pine_foliage', px, 0.16, pz, 0.055, 0.032, h, 6, { tint: stalkCol });
    // 宽长披垂玉米叶
    for (let k = 0; k < 4; k++) {
      R.leafBlade('pine_foliage', px, 0.48 + k * 0.30, pz, 0.22, 0.72, 0.58, k * 1.55 + ix, 0.42, stalkCol);
    }
    // 金黄玉米棒
    R.ellipsoid('gold_plaque', px + 0.11, 0.92, pz + 0.05, 0.09, 0.24, 0.09, 4, 6, cobCol);
    R.ellipsoid('gold_plaque', px - 0.10, 1.12, pz - 0.05, 0.08, 0.20, 0.08, 4, 6, cobCol);
    // 顶部雄穗
    R.cylinder('thatch', px, 0.16 + h, pz, 0.07, 0.02, 0.28, 5, { tint: [1.22, 1.10, 0.78] });
  }
  return A;
}

function buildCropTobacco() {
  const A = new Asset('SM_JZG_Crop_Tobacco'), R = A.root;
  addSoilPlot(R);
  const leafLower = [1.24, 1.28, 0.72]; // 成熟微金黄烟叶
  const leafUpper = [1.12, 1.38, 0.78];
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const px = ix * 0.98, pz = iz * 1.05;
    R.cylinder('pine_foliage', px, 0.16, pz, 0.05, 0.035, 1.25, 6, { tint: [1.05, 1.22, 0.74] });
    // 三层肥厚宽大烟叶
    for (let layer = 0; layer < 3; layer++) {
      const ly = 0.38 + layer * 0.30;
      const lLen = 0.62 - layer * 0.08;
      const lCol = layer < 2 ? leafLower : leafUpper;
      for (let k = 0; k < 4; k++) {
        R.leafBlade('pine_foliage', px, ly, pz, 0.34, lLen, 0.42, (k / 4) * Math.PI * 2 + layer * 0.78 + ix, 0.34, lCol);
      }
    }
    // 顶部淡粉花苞簇
    R.ellipsoid('plaster', px, 1.46, pz, 0.12, 0.10, 0.12, 4, 6, [1.22, 0.95, 1.05]);
  }
  return A;
}

/* ================================================================
 * 7. 行人与飞鸟（远景轮廓优先，独立骨骼节点支持步行 / 拍翅动画）
 * ================================================================ */

// 27. 古镇行人（actor_pedestrian）— 独立四肢与躯干节点，展台支持实时步行动作
function buildActorPedestrian() {
  const A = new Asset('SM_JZG_Actor_Pedestrian');
  const robeTint = [0.46, 0.64, 0.84]; // 醒目蓝青粗布长衫（远景轮廓极易辨认）
  const beltTint = [0.85, 0.68, 0.42];
  const pantsTint = [0.32, 0.34, 0.38];

  // 躯干（带步态轻微起伏）
  const body = A.addPart('ped_body', [0, 0.95, 0]);
  body.cylinder('faction_cloth', 0, -0.18, 0, 0.25, 0.21, 0.64, 8, { tint: robeTint }); // 上衣/长衫
  body.cylinder('leather_armor', 0, -0.02, 0, 0.24, 0.24, 0.11, 8, { tint: beltTint }); // 腰带
  body.cylinder('faction_cloth', 0, -0.34, 0, 0.29, 0.25, 0.22, 8, { tint: robeTint }); // 下摆
  // 斜挎行囊布包
  body.ellipsoid('cloth_awning', 0.24, -0.06, -0.06, 0.10, 0.14, 0.15, 4, 6, [1.05, 0.96, 0.82]);

  // 头部与宽檐竹编斗笠（远景极具中式古镇剪影辨识度）
  const head = A.addPart('ped_head', [0, 1.46, 0]);
  head.cylinder('skin_warm', 0, -0.04, 0, 0.08, 0.08, 0.12, 6);
  head.ellipsoid('skin_warm', 0, 0.16, 0, 0.16, 0.18, 0.16, 5, 8);
  head.cylinder('thatch', 0, 0.24, 0, 0.42, 0.05, 0.20, 10, { tint: [1.14, 1.02, 0.78] }); // 斗笠

  // 左右独立摆动手臂
  for (const side of [-1, 1]) {
    const arm = A.addPart(side < 0 ? 'arm_l' : 'arm_r', [side * 0.27, 1.36, 0]);
    arm.limb('faction_cloth', [0, 0, 0], [side * 0.05, -0.44, 0.04], 0.08, 0.065, 6, { tint: robeTint });
    arm.ellipsoid('skin_warm', side * 0.05, -0.48, 0.05, 0.06, 0.065, 0.06, 4, 6);
  }

  // 左右独立迈步双腿
  for (const side of [-1, 1]) {
    const leg = A.addPart(side < 0 ? 'leg_l' : 'leg_r', [side * 0.12, 0.78, 0]);
    leg.limb('leather_armor', [0, 0, 0], [0, -0.70, 0], 0.095, 0.07, 6, { tint: pantsTint });
    leg.prism('leather_armor', 0, -0.78, 0.05, 0.13, 0.10, 0.26, { tint: [0.24, 0.22, 0.20] });
  }
  return A;
}

// 28. 丹江飞鸟（actor_bird）— 大翼展远景剪影，左右独立翅膀节点支持拍翅动作
function buildActorBird() {
  const A = new Asset('SM_JZG_Actor_Bird', { allowFloating: true });
  const whiteFeather = [1.06, 1.05, 1.02];
  const slateWing = [0.42, 0.48, 0.56];

  const body = A.addPart('bird_body', [0, 1.0, 0]);
  // 流线身躯（白鹭/丹江水鸟造型，朝向 +Z）
  body.ellipsoid('plaster', 0, 0, 0, 0.22, 0.18, 0.56, 5, 8, whiteFeather);
  // 舒展颈部、头部与金黄尖喙
  body.limb('plaster', [0, 0.06, 0.44], [0, 0.22, 0.86], 0.11, 0.08, 6, { tint: whiteFeather });
  body.ellipsoid('plaster', 0, 0.24, 0.94, 0.11, 0.10, 0.14, 4, 7, whiteFeather);
  body.limb('gold_plaque', [0, 0.22, 1.04], [0, 0.18, 1.38], 0.045, 0.008, 5, { tint: [1.28, 1.04, 0.46] });
  // 分叉扇形尾羽
  body.leafBlade('plaster', -0.06, 0.02, -0.45, 0.24, 0.62, 0.06, Math.PI + 0.18, 0.04, slateWing);
  body.leafBlade('plaster', 0.06, 0.02, -0.45, 0.24, 0.62, 0.06, Math.PI - 0.18, 0.04, slateWing);

  // 左右独立大展翼节点（围绕肩关节振翅拍打）
  for (const side of [-1, 1]) {
    const wing = A.addPart(side < 0 ? 'wing_l' : 'wing_r', [side * 0.18, 1.06, 0.08]);
    // 内翼段 + 外翼飞羽（大剪影，高空远景清晰可辨）
    wing.beam('plaster', side * 0.52, 0.04, 0.0, 1.02, 0.06, 0.48, 0, -side * 0.14, side * 0.08, { tint: whiteFeather });
    wing.beam('plaster', side * 1.22, 0.06, -0.14, 0.82, 0.045, 0.34, 0, -side * 0.30, side * 0.04, { tint: slateWing });
    wing.beam('plaster', side * 1.65, 0.05, -0.28, 0.38, 0.035, 0.18, 0, -side * 0.42, 0, { tint: slateWing });
  }
  return A;
}

/* ================================================================
 * 8. glTF 2.0 多节点 GLB 导出与自动 QA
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
        const isEmissive = matName === 'ember_forge';
        matIdx = materials.length;
        materials.push({
          name: 'M_' + matName,
          doubleSided: matName === 'pine_foliage' || matName === 'faction_cloth' || matName === 'plaster' || matName === 'redlacquer',
          emissiveFactor: isEmissive ? [0.95, 0.56, 0.20] : [0, 0, 0],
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
    asset: { version: '2.0', generator: 'Jingziguan Map Model Gaps PBR Pipeline' },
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
    nodes: nodes.length, dimsM: dims, minY: +minY.toFixed(2),
    pass: nanCount === 0 && (asset.allowFloating || minY <= 0.10)
  };
}

const matSets = TEX.generateAllMaterialSets();
const jobs = [
  // 5 优先补齐经济地标
  { id: 'wudang', file: 'SM_JZG_Econ_Wudang.glb', b: buildWudang() },
  { id: 'quanzhuang', file: 'SM_JZG_Econ_Quanzhuang.glb', b: buildQuanzhuang() },
  { id: 'huigou', file: 'SM_JZG_Econ_HuigouSchool.glb', b: buildHuigouSchool() },
  { id: 'school4', file: 'SM_JZG_Econ_School4.glb', b: buildSchool4() },
  { id: 'fengying', file: 'SM_JZG_Econ_FengyingPlaza.glb', b: buildFengyingPlaza() },

  // 4 模块化桥梁部件
  { id: 'bridge_deck', file: 'SM_JZG_Bridge_Deck_01.glb', b: buildBridgeDeck() },
  { id: 'bridge_pier', file: 'SM_JZG_Bridge_Pier_01.glb', b: buildBridgePier() },
  { id: 'bridge_railing', file: 'SM_JZG_Bridge_Railing_01.glb', b: buildBridgeRailing() },
  { id: 'bridge_ramp', file: 'SM_JZG_Bridge_Ramp_01.glb', b: buildBridgeRamp() },

  // 3 渡口与河船
  { id: 'ferry_steps', file: 'SM_JZG_Ferry_Steps_01.glb', b: buildFerrySteps() },
  { id: 'ferry_pier', file: 'SM_JZG_Ferry_Pier_01.glb', b: buildFerryPier() },
  { id: 'river_boat', file: 'SM_JZG_RiverBoat_01.glb', b: buildRiverBoat() },

  // 4 街巷与河岸
  { id: 'street_archway', file: 'SM_JZG_Street_Archway_01.glb', b: buildStreetArchway() },
  { id: 'street_lamp', file: 'SM_JZG_Street_Lamp_01.glb', b: buildStreetLamp() },
  { id: 'tree_willow', file: 'SM_JZG_Tree_Willow_01.glb', b: buildTreeWillow() },
  { id: 'tree_broadleaf', file: 'SM_JZG_Tree_Broadleaf_01.glb', b: buildTreeBroadleaf() },

  // 10 农作物（共享幼苗 + 共享生长期 + 8 种成熟作物）
  { id: 'crop_seedling', file: 'SM_JZG_Crop_Seedling.glb', b: buildCropSeedling() },
  { id: 'crop_sprout', file: 'SM_JZG_Crop_Sprout.glb', b: buildCropSprout() },
  { id: 'crop_radish', file: 'SM_JZG_Crop_Radish.glb', b: buildCropRadish() },
  { id: 'crop_tomato', file: 'SM_JZG_Crop_Tomato.glb', b: buildCropTomato() },
  { id: 'crop_poppy', file: 'SM_JZG_Crop_Poppy.glb', b: buildCropPoppy() },
  { id: 'crop_berry', file: 'SM_JZG_Crop_Berry.glb', b: buildCropBerry() },
  { id: 'crop_melon', file: 'SM_JZG_Crop_Melon.glb', b: buildCropMelon() },
  { id: 'crop_chrys', file: 'SM_JZG_Crop_Chrysanthemum.glb', b: buildCropChrysanthemum() },
  { id: 'crop_corn', file: 'SM_JZG_Crop_Corn.glb', b: buildCropCorn() },
  { id: 'crop_tobacco', file: 'SM_JZG_Crop_Tobacco.glb', b: buildCropTobacco() },

  // 2 行人与飞鸟
  { id: 'actor_pedestrian', file: 'SM_JZG_Actor_Pedestrian.glb', b: buildActorPedestrian() },
  { id: 'actor_bird', file: 'SM_JZG_Actor_Bird.glb', b: buildActorBird() }
];

console.log('=== MAP-MODEL-GAPS 28 PBR ASSETS QA ===');
let fail = 0;
const report = [];
for (const j of jobs) {
  const out = path.join(PBR_ASSETS_DIR, j.file);
  const res = exportGlb(j.b, matSets, out);
  res.id = j.id;
  fs.copyFileSync(out, path.join(ART_ASSETS_DIR, j.file));
  report.push(res);
  if (!res.pass) fail++;
  console.log(`  [${res.pass ? 'PASS' : 'FAIL'}] ${res.file.padEnd(44)} ${String(res.triangles).padStart(5)} tris  ${String(res.kb).padStart(7)} KB  nodes=${res.nodes}  mats=${res.materials}  dims=${res.dimsM.join('x')}m  minY=${res.minY}`);
}
fs.writeFileSync(path.join(PBR_ASSETS_DIR, 'gaps-qa-report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), assets: report }, null, 2), 'utf8');
if (fail > 0) process.exit(1);
console.log(`\nALL ${report.length} MAP-MODEL-GAPS PBR ASSETS PASSED!`);
