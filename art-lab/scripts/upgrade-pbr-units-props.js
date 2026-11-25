'use strict';

/* Jingziguan V3 — 作战兵种（5组多节点可动 PBR 精模）+ 街巷工事组件（6组 PBR 精模）生成器
 * 输出：
 *   - app/public/war-v3/assets/unit_*.glb（直接覆盖原低模兵种，带骨骼式多节点层级供展台战斗演练动画）
 *   - app/public/war-v3/pbr-assets/SM_JZG_Prop_*.glb（升级截图全部 6 组街巷工事小模型）
 */
const fs = require('fs');
const path = require('path');
const TEX = require('./pbr-textures.js');

const WAR_V3_DIR = path.resolve(__dirname, '..', '..', 'app', 'public', 'war-v3');
const ASSETS_DIR = path.join(WAR_V3_DIR, 'assets');
const PBR_ASSETS_DIR = path.join(WAR_V3_DIR, 'pbr-assets');
const PBR_TEX_DIR = path.join(WAR_V3_DIR, 'pbr-textures');
const ART_ASSETS_DIR = path.resolve(__dirname, '..', 'assets');
const ART_TEX_DIR = path.resolve(__dirname, '..', 'textures');

[ASSETS_DIR, PBR_ASSETS_DIR, PBR_TEX_DIR, ART_ASSETS_DIR, ART_TEX_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const FACTION_RGB = {
  qinchuan: [0.76, 0.22, 0.16, 1.0],
  chushui: [0.18, 0.42, 0.66, 1.0],
  shangluo: [0.78, 0.54, 0.14, 1.0],
  neutral: [0.38, 0.45, 0.52, 1.0]
};

/* ================================================================
 * 1. 多节点 PBR 几何构建器（支持独立关节/武器/车轮/旗面节点）
 * ================================================================ */
class MeshPart {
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
    const tile = opt.uvScale || 0.7;
    const aoBot = opt.aoBot != null ? opt.aoBot : 0.84;
    const aoTop = opt.aoTop != null ? opt.aoTop : 1.0;
    const tint = opt.tint || [1, 1, 1];
    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const hwb = wBot / 2, hdb = dBot / 2, hwt = wTop / 2, hdt = dTop / 2;
    const p0 = xf(-hwb, 0, -hdb), p1 = xf(hwb, 0, -hdb), p2 = xf(hwb, 0, hdb), p3 = xf(-hwb, 0, hdb);
    const p4 = xf(-hwt, h, -hdt), p5 = xf(hwt, h, -hdt), p6 = xf(hwt, h, hdt), p7 = xf(-hwt, h, hdt);
    const uw = Math.max(0.2, wBot * tile), ud = Math.max(0.2, dBot * tile), uh = Math.max(0.2, h * tile);
    this.quad(mat, p3, p2, p6, p7, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p1, p0, p4, p5, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p2, p1, p5, p6, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p0, p3, p7, p4, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    this.quad(mat, p4, p7, p6, p5, [0, 0], [0, ud], [uw, ud], [uw, 0], aoTop, aoTop, aoTop, aoTop, tint);
    this.quad(mat, p0, p1, p2, p3, [0, 0], [uw, 0], [uw, ud], [0, ud], aoBot, aoBot, aoBot, aoBot, tint);
  }

  beam(mat, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, opt = {}) {
    const tile = opt.uvScale || 0.8;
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
    const uw = Math.max(0.2, w * tile), uh = Math.max(0.2, h * tile), ud = Math.max(0.2, d * tile);
    this.quad(mat, pts[3], pts[2], pts[6], pts[7], [0, uh], [uw, uh], [uw, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[1], pts[0], pts[4], pts[5], [0, uh], [uw, uh], [uw, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[2], pts[1], pts[5], pts[6], [0, uh], [ud, uh], [ud, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[0], pts[3], pts[7], pts[4], [0, uh], [ud, uh], [ud, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[4], pts[7], pts[6], pts[5], [0, 0], [0, ud], [uw, ud], [uw, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[0], pts[1], pts[2], pts[3], [0, 0], [uw, 0], [uw, ud], [0, ud], ao * 0.85, ao * 0.85, ao * 0.85, ao * 0.85, tint);
  }

  /* 任意两点间的圆管 / 肢体 / 枪杆 / 弓臂 */
  limb(mat, a, b, rA, rB, segs = 8, opt = {}) {
    const tint = opt.tint || [1, 1, 1];
    const aoA = opt.aoA != null ? opt.aoA : 0.86;
    const aoB = opt.aoB != null ? opt.aoB : 1.0;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) return;
    const dir = [dx / len, dy / len, dz / len];
    const up = Math.abs(dir[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
    // right = normalize(cross(dir, up))
    let rx = dir[1] * up[2] - dir[2] * up[1];
    let ry = dir[2] * up[0] - dir[0] * up[2];
    let rz = dir[0] * up[1] - dir[1] * up[0];
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    // fwd = cross(right, dir)
    const fx = ry * dir[2] - rz * dir[1];
    const fy = rz * dir[0] - rx * dir[2];
    const fz = rx * dir[1] - ry * dir[0];
    const tileV = Math.max(0.25, len * (opt.uvScale || 1.0));

    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const v0 = [rx * c0 + fx * s0, ry * c0 + fy * s0, rz * c0 + fz * s0];
      const v1 = [rx * c1 + fx * s1, ry * c1 + fy * s1, rz * c1 + fz * s1];
      const p0 = [a[0] + v0[0] * rA, a[1] + v0[1] * rA, a[2] + v0[2] * rA];
      const p1 = [a[0] + v1[0] * rA, a[1] + v1[1] * rA, a[2] + v1[2] * rA];
      const q0 = [b[0] + v0[0] * rB, b[1] + v0[1] * rB, b[2] + v0[2] * rB];
      const q1 = [b[0] + v1[0] * rB, b[1] + v1[1] * rB, b[2] + v1[2] * rB];
      const u0 = i / segs, u1 = (i + 1) / segs;
      if (rB > 1e-4) {
        this.quad(mat, p0, p1, q1, q0, [u0, tileV], [u1, tileV], [u1, 0], [u0, 0], aoA, aoA, aoB, aoB, tint);
        if (!opt.noCap) this.tri(mat, b, q0, q1, [0.5, 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5], aoB, aoB, aoB, tint);
      } else {
        this.tri(mat, p0, p1, b, [u0, tileV], [u1, tileV], [(u0 + u1) / 2, 0], aoA, aoA, aoB, tint);
      }
      if (rA > 1e-4 && !opt.noCap) {
        this.tri(mat, a, p1, p0, [0.5, 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5], aoA, aoA, aoA, tint);
      }
    }
  }

  /* 椭球 / 头部 / 头盔 / 马身曲面 */
  ellipsoid(mat, cx, cy, cz, rx, ry, rz, latSegs = 6, lonSegs = 10, opt = {}) {
    const tint = opt.tint || [1, 1, 1];
    const aoBot = opt.aoBot != null ? opt.aoBot : 0.78;
    const aoTop = opt.aoTop != null ? opt.aoTop : 1.0;
    const pt = (la, lo) => {
      const phi = (la / latSegs) * Math.PI;
      const theta = (lo / lonSegs) * Math.PI * 2;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      return [cx + Math.cos(theta) * sp * rx, cy + cp * ry, cz + Math.sin(theta) * sp * rz];
    };
    for (let la = 0; la < latSegs; la++) {
      const v0 = la / latSegs, v1 = (la + 1) / latSegs;
      const ao0 = aoTop + (aoBot - aoTop) * v0, ao1 = aoTop + (aoBot - aoTop) * v1;
      for (let lo = 0; lo < lonSegs; lo++) {
        const u0 = lo / lonSegs, u1 = (lo + 1) / lonSegs;
        const p00 = pt(la, lo), p10 = pt(la, lo + 1), p11 = pt(la + 1, lo + 1), p01 = pt(la + 1, lo);
        if (la === 0) this.tri(mat, p00, p11, p01, [u0, v0], [u1, v1], [u0, v1], ao0, ao1, ao1, tint);
        else if (la === latSegs - 1) this.tri(mat, p00, p10, p01, [u0, v0], [u1, v0], [u0, v1], ao0, ao0, ao1, tint);
        else this.quad(mat, p00, p10, p11, p01, [u0, v0], [u1, v0], [u1, v1], [u0, v1], ao0, ao0, ao1, ao1, tint);
      }
    }
  }

  cylinder(mat, x, y, z, rBot, rTop, h, segs = 10, opt = {}) {
    this.limb(mat, [x, y, z], [x, y + h, z], rBot, rTop, segs, { aoA: opt.aoBot, aoB: opt.aoTop, tint: opt.tint, uvScale: opt.uvScale });
  }

  /* 简洁曲面瓦顶 / 蓬顶（用于石井与货摊） */
  gableRoof(mat, x, y, z, w, d, rise, ry = 0, tint = [1, 1, 1]) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const hw = w / 2, hd = d / 2, steps = 4;
    for (const dir of [1, -1]) {
      for (let i = 0; i < steps; i++) {
        const u0 = i / steps, u1 = (i + 1) / steps;
        const y0 = rise * Math.pow(1 - u0, 1.35), y1 = rise * Math.pow(1 - u1, 1.35);
        const z0 = dir * u0 * hd, z1 = dir * u1 * hd;
        const p00 = xf(-hw, y0, z0), p10 = xf(hw, y0, z0), p11 = xf(hw, y1, z1), p01 = xf(-hw, y1, z1);
        if (dir === 1) {
          this.quad(mat, p01, p11, p10, p00, [0, u1], [w * 0.6, u1], [w * 0.6, u0], [0, u0], 0.85, 0.85, 1, 1, tint);
          this.quad('timber', [p00[0], p00[1] - 0.04, p00[2]], [p10[0], p10[1] - 0.04, p10[2]], [p11[0], p11[1] - 0.04, p11[2]], [p01[0], p01[1] - 0.04, p01[2]], [0, 0], [1, 0], [1, 1], [0, 1], 0.55, 0.55, 0.5, 0.5);
        } else {
          this.quad(mat, p11, p01, p00, p10, [w * 0.6, u1], [0, u1], [0, u0], [w * 0.6, u0], 0.85, 0.85, 1, 1, tint);
          this.quad('timber', [p10[0], p10[1] - 0.04, p10[2]], [p00[0], p00[1] - 0.04, p00[2]], [p01[0], p01[1] - 0.04, p01[2]], [p11[0], p11[1] - 0.04, p11[2]], [0, 0], [1, 0], [1, 1], [0, 1], 0.55, 0.55, 0.5, 0.5);
        }
      }
    }
    this.prism('bluestone', x, y + rise - 0.02, z, w + 0.08, 0.10, 0.10, { ry, tint: [0.7, 0.72, 0.75] });
  }
}

class MultiNodeAsset {
  constructor(name, defaultFaction = 'qinchuan') {
    this.name = name;
    this.defaultFaction = defaultFaction;
    this.parts = [];
  }

  addPart(name, pivot = [0, 0, 0]) {
    const p = new MeshPart(name, pivot);
    this.parts.push(p);
    return p;
  }
}

/* ================================================================
 * 2. 写实人体比例士兵 & 披甲战马雕刻辅助
 * ================================================================ */

/* 雕刻一名标准古代中国战士躯干+四肢+兜鍪（原点在脚底 y=0，身高 ~1.78m） */
function sculptSoldierBody(P, ox, oy, oz, opts = {}) {
  const armorMat = opts.armor || 'lamellar_armor';
  const helmMat = opts.helm || 'steel_blade';
  const isArcher = !!opts.archer;
  const stance = opts.stance || 0.16;

  // 双脚战靴 + 护胫 + 大腿（自然战斗分腿站姿）
  P.limb('leather_armor', [ox - stance, oy, oz - 0.06], [ox - stance * 0.85, oy + 0.44, oz - 0.02], 0.085, 0.095, 7);
  P.limb(armorMat, [ox - stance * 0.85, oy + 0.44, oz - 0.02], [ox - 0.11, oy + 0.86, oz], 0.105, 0.12, 7);
  P.limb('leather_armor', [ox + stance, oy, oz + 0.08], [ox + stance * 0.88, oy + 0.44, oz + 0.05], 0.085, 0.095, 7);
  P.limb(armorMat, [ox + stance * 0.88, oy + 0.44, oz + 0.05], [ox + 0.11, oy + 0.86, oz], 0.105, 0.12, 7);
  // 战靴脚掌
  P.prism('leather_armor', ox - stance, oy, oz - 0.01, 0.12, 0.08, 0.22);
  P.prism('leather_armor', ox + stance, oy, oz + 0.13, 0.12, 0.08, 0.22);

  // 战袍下摆 + 札甲裙甲（腿裙）
  P.cylinder('faction_cloth', ox, oy + 0.58, oz, 0.27, 0.21, 0.34, 8);
  P.prism(armorMat, ox - 0.15, oy + 0.62, oz + 0.14, 0.16, 0.28, 0.06, { ry: 0.12 });
  P.prism(armorMat, ox + 0.15, oy + 0.62, oz + 0.14, 0.16, 0.28, 0.06, { ry: -0.12 });

  // 躯干：阵营战袍衬底 + 收腰胸甲 + 鎏金束腰带
  P.prism('faction_cloth', ox, oy + 0.88, oz, 0.36, 0.56, 0.24, { wTop: 0.44, dTop: 0.28 });
  P.prism(armorMat, ox, oy + 0.94, oz, 0.38, 0.48, 0.26, { wTop: 0.46, dTop: 0.30 });
  P.prism('gold_plaque', ox, oy + 0.88, oz, 0.40, 0.08, 0.28);
  P.prism('gold_plaque', ox, oy + 1.15, oz + 0.15, 0.14, 0.14, 0.04); // 护心镜

  // 双肩披膊（层叠肩甲）
  if (!isArcher) {
    P.ellipsoid(armorMat, ox - 0.28, oy + 1.38, oz, 0.14, 0.12, 0.15, 5, 8);
    P.ellipsoid(armorMat, ox + 0.28, oy + 1.38, oz, 0.14, 0.12, 0.15, 5, 8);
    P.prism('gold_plaque', ox - 0.28, oy + 1.32, oz, 0.14, 0.04, 0.24);
    P.prism('gold_plaque', ox + 0.28, oy + 1.32, oz, 0.14, 0.04, 0.24);
  } else {
    P.ellipsoid('leather_armor', ox - 0.26, oy + 1.37, oz, 0.12, 0.10, 0.13, 4, 7);
    P.ellipsoid('leather_armor', ox + 0.26, oy + 1.37, oz, 0.12, 0.10, 0.13, 4, 7);
  }

  // 脖颈 + 雕刻头部 + 兜鍪/斗笠
  P.cylinder('skin_warm', ox, oy + 1.42, oz, 0.075, 0.07, 0.10, 7);
  P.ellipsoid('skin_warm', ox, oy + 1.60, oz + 0.01, 0.125, 0.145, 0.13, 6, 10);

  if (isArcher) {
    // 弓兵斗笠（宽檐竹编帽 + 铁顶）
    P.cylinder('thatch', ox, oy + 1.66, oz, 0.34, 0.04, 0.18, 12);
    P.cylinder('metal', ox, oy + 1.83, oz, 0.055, 0.015, 0.08, 6);
    // 背后满羽箭囊
    P.limb('leather_armor', [ox + 0.04, oy + 1.02, oz - 0.18], [ox + 0.18, oy + 1.48, oz - 0.22], 0.07, 0.085, 7);
    for (let k = -1; k <= 1; k++) {
      P.limb('timber', [ox + 0.14 + k * 0.03, oy + 1.44, oz - 0.21], [ox + 0.22 + k * 0.04, oy + 1.62, oz - 0.23], 0.014, 0.014, 5);
      P.prism('cloth_awning', ox + 0.22 + k * 0.04, oy + 1.56, oz - 0.23, 0.04, 0.07, 0.02);
    }
  } else {
    // 重甲钢盔兜鍪 + 护颈顿项 + 红缨盔顶
    P.ellipsoid(helmMat, ox, oy + 1.66, oz, 0.145, 0.125, 0.155, 5, 10);
    P.cylinder(helmMat, ox, oy + 1.56, oz - 0.04, 0.16, 0.145, 0.12, 8); // 顿项护耳
    P.cylinder('gold_plaque', ox, oy + 1.78, oz, 0.045, 0.015, 0.11, 6);
    P.limb('redlacquer', [ox, oy + 1.87, oz], [ox, oy + 1.78, oz - 0.16], 0.045, 0.025, 6, { tint: [1.2, 0.85, 0.8] });
  }

  // 可选背后飞扬披风
  if (opts.cloak) {
    P.beam('faction_cloth', ox, oy + 1.05, oz - 0.24, 0.44, 0.78, 0.05, -0.26, 0, 0);
  }
}

/* 雕刻圆盾（外凸弧面 + 金边 + 铁盾脐） */
function sculptRoundShield(P, x, y, z, r = 0.32, ry = 0.25) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
  P.limb('timber', xf(0, 0, -0.03), xf(0, 0, 0.03), r, r * 0.96, 12);
  P.limb('faction_cloth', xf(0, 0, 0.025), xf(0, 0, 0.055), r * 0.84, r * 0.72, 12);
  P.limb('gold_plaque', xf(0, 0, 0.02), xf(0, 0, 0.052), r * 1.02, r * 0.98, 12);
  P.ellipsoid('steel_blade', xf(0, 0, 0.065)[0], xf(0, 0, 0.065)[1], xf(0, 0, 0.065)[2], r * 0.28, r * 0.28, 0.06, 4, 8);
}

/* ================================================================
 * 3. 5 组英雄级 PBR 作战兵种（覆写 assets/unit_*.glb）
 * ================================================================ */

/* 1) 枪兵方阵：3×2 札甲重枪兵 + 独立可动持枪右臂与长枪节点 + 队正战旗 */
function buildUnitSpear() {
  const A = new MultiNodeAsset('SM_JZG_Unit_Spear', 'qinchuan');
  const base = A.addPart('base', [0, 0, 0]);
  base.prism('bluestone', 0, -0.14, 0, 3.6, 0.18, 2.75, { wTop: 3.45, dTop: 2.60 });
  base.prism('faction_cloth', 0, 0.02, 0, 3.32, 0.04, 2.48);

  let idx = 0;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const sx = (col - 1) * 1.05;
      const sz = (row - 0.5) * 1.15;
      const soldier = A.addPart(`soldier_${idx}`, [sx, 0.06, sz]);
      sculptSoldierBody(soldier, 0, 0, 0, { armor: 'lamellar_armor', cloak: row === 0 && col === 1 });
      // 左臂持盾
      soldier.limb('lamellar_armor', [-0.26, 1.32, 0.02], [-0.30, 1.02, 0.20], 0.075, 0.065, 7);
      sculptRoundShield(soldier, -0.34, 0.98, 0.28, 0.30, -0.25);

      // 独立可动长枪+右臂节点（用于战斗突刺动画）
      const spear = A.addPart(`weapon_spear_${idx}`, [sx + 0.26, 1.36, sz + 0.04]);
      spear.limb('lamellar_armor', [0, 0, 0], [0.06, -0.32, 0.22], 0.075, 0.065, 7);
      spear.limb('skin_warm', [0.06, -0.32, 0.22], [0.04, -0.36, 0.30], 0.055, 0.05, 6);
      // 2.6m 梣木长枪杆（斜向前上方戒备刺杀角）
      spear.limb('timber', [0.04, -0.78, -0.68], [0.04, 0.24, 1.72], 0.036, 0.030, 7);
      // 红缨枪穗
      spear.limb('redlacquer', [0.04, 0.14, 1.48], [0.04, 0.02, 1.56], 0.085, 0.025, 7, { tint: [1.22, 0.85, 0.8] });
      // 柳叶精钢枪头
      spear.limb('steel_blade', [0.04, 0.24, 1.72], [0.04, 0.34, 1.94], 0.048, 0.058, 6);
      spear.limb('steel_blade', [0.04, 0.34, 1.94], [0.04, 0.44, 2.24], 0.058, 0.006, 6);
      idx++;
    }
  }
  // 队正背旗（可随风摆动）
  const flagNode = A.addPart('squad_flag', [-1.28, 0.06, -0.58]);
  flagNode.cylinder('timber', 0, 0, 0, 0.045, 0.032, 2.85, 7);
  flagNode.cylinder('gold_plaque', 0, 2.85, 0, 0.075, 0.012, 0.18, 6);
  flagNode.prism('faction_cloth', 0.42, 2.10, 0, 0.82, 0.68, 0.04, { ry: 0.10 });
  return A;
}

/* 2) 骑兵突击队：双披甲战马 + 执长槊冲锋重骑（每骑独立可动节） */
function buildUnitCavalry() {
  const A = new MultiNodeAsset('SM_JZG_Unit_Cavalry', 'qinchuan');
  const base = A.addPart('base', [0, 0, 0]);
  base.prism('rammed_earth', 0, -0.14, 0, 3.6, 0.18, 3.3, { wTop: 3.42, dTop: 3.12 });
  base.prism('faction_cloth', 0, 0.02, 0, 3.28, 0.04, 2.98);

  [[-0.86, 0.24], [0.86, -0.24]].forEach(([sx, sz], i) => {
    const unit = A.addPart(`cav_unit_${i}`, [sx, 0.06, sz]);
    const coatTint = i === 0 ? [1.0, 1.0, 1.0] : [0.76, 0.72, 0.68];

    // 雕刻战马身躯（圆润胸膛 + 肌肉臀部 + 弓形马颈 + 马头马耳）
    unit.ellipsoid('horse_coat', 0, 1.06, 0.02, 0.34, 0.34, 0.78, 6, 10, { tint: coatTint });
    unit.ellipsoid('horse_coat', 0, 1.10, 0.56, 0.30, 0.32, 0.34, 5, 8, { tint: coatTint }); // 强壮马胸
    unit.ellipsoid('horse_coat', 0, 1.08, -0.56, 0.31, 0.31, 0.34, 5, 8, { tint: coatTint }); // 马臀
    // 札甲马胸铠与阵营马衣（马鞯）
    unit.ellipsoid('lamellar_armor', 0, 1.04, 0.68, 0.31, 0.26, 0.24, 5, 8);
    unit.prism('faction_cloth', 0, 0.86, -0.02, 0.74, 0.42, 0.88, { wTop: 0.66, dTop: 0.78 });
    unit.prism('gold_plaque', 0, 0.85, -0.02, 0.76, 0.05, 0.90);
    // 马颈与马头 + 精钢马面甲（当卢）
    unit.limb('horse_coat', [0, 1.24, 0.58], [0, 1.72, 0.92], 0.21, 0.14, 8, { tint: coatTint });
    unit.limb('horse_coat', [0, 1.72, 0.92], [0, 1.54, 1.28], 0.135, 0.085, 8, { tint: coatTint });
    unit.prism('steel_blade', 0, 1.60, 1.12, 0.16, 0.28, 0.08, { ry: 0 }); // 马面甲
    // 马耳、飞扬马鬃与奔跑马尾
    unit.limb('horse_coat', [-0.08, 1.82, 0.94], [-0.11, 1.96, 0.96], 0.035, 0.01, 5, { tint: coatTint });
    unit.limb('horse_coat', [0.08, 1.82, 0.94], [0.11, 1.96, 0.96], 0.035, 0.01, 5, { tint: coatTint });
    unit.beam('leather_armor', 0, 1.54, 0.68, 0.09, 0.54, 0.18, 0.58, 0, 0); // 马鬃
    unit.limb('leather_armor', [0, 1.16, -0.82], [0, 0.62, -1.26], 0.11, 0.04, 7); // 飘扬马尾

    // 四条奔驰姿态关节马腿（前腿腾跃、后腿蹬地）
    const legs = [
      // 前左、前右（前伸腾跃）
      [[-0.22, 0.92, 0.54], [-0.23, 0.50, 0.82], [-0.23, 0.14, 0.94]],
      [[0.22, 0.92, 0.54], [0.23, 0.48, 0.64], [0.23, 0.06, 0.58]],
      // 后左、后右（有力蹬伸）
      [[-0.22, 0.94, -0.54], [-0.23, 0.48, -0.78], [-0.23, 0.06, -0.88]],
      [[0.22, 0.94, -0.54], [0.23, 0.50, -0.56], [0.23, 0.12, -0.44]]
    ];
    legs.forEach(([hip, knee, hoof]) => {
      unit.limb('horse_coat', hip, knee, 0.11, 0.075, 7, { tint: coatTint });
      unit.limb('horse_coat', knee, hoof, 0.07, 0.055, 7, { tint: coatTint });
      unit.cylinder('metal', hoof[0], hoof[1] - 0.06, hoof[2], 0.065, 0.055, 0.07, 7);
    });

    // 高鞍桥战鞍 + 重甲骑手
    unit.prism('leather_armor', 0, 1.32, -0.02, 0.46, 0.16, 0.52);
    sculptSoldierBody(unit, 0, 0.68, -0.04, { armor: 'lamellar_armor', cloak: true, stance: 0.24 });
    // 左手勒缰持轻盾
    unit.limb('lamellar_armor', [-0.26, 2.00, 0.0], [-0.18, 1.72, 0.42], 0.07, 0.06, 7);
    sculptRoundShield(unit, -0.34, 1.78, 0.24, 0.24, -0.35);

    // 独立可动重骑马槊节点（冲锋前突）
    const lance = A.addPart(`weapon_lance_${i}`, [sx + 0.28, 1.98, sz + 0.02]);
    lance.limb('lamellar_armor', [0, 0, 0], [0.08, -0.26, 0.28], 0.075, 0.065, 7);
    lance.limb('timber', [0.10, -0.42, -1.05], [0.10, -0.10, 1.95], 0.040, 0.032, 7);
    lance.prism('faction_cloth', 0.10, -0.26, 1.35, 0.04, 0.34, 0.52, { ry: 0.08 }); // 枪幡
    lance.limb('redlacquer', [0.10, -0.14, 1.68], [0.10, -0.24, 1.76], 0.08, 0.025, 6);
    lance.limb('steel_blade', [0.10, -0.10, 1.95], [0.10, -0.04, 2.48], 0.058, 0.008, 6);
  });
  return A;
}

/* 3) 弓兵射阵：3×2 斗笠皮甲弓手 + 独立可动反曲弓搭箭节点 */
function buildUnitArcher() {
  const A = new MultiNodeAsset('SM_JZG_Unit_Archer', 'qinchuan');
  const base = A.addPart('base', [0, 0, 0]);
  base.prism('rammed_earth', 0, -0.14, 0, 3.6, 0.18, 2.75, { wTop: 3.45, dTop: 2.60 });
  base.prism('faction_cloth', 0, 0.02, 0, 3.32, 0.04, 2.48);

  let idx = 0;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const sx = (col - 1) * 1.05;
      const sz = (row - 0.5) * 1.15;
      const archer = A.addPart(`archer_${idx}`, [sx, 0.06, sz]);
      sculptSoldierBody(archer, 0, 0, 0, { armor: 'leather_armor', archer: true });

      // 独立弓臂+箭矢节点（齐射拉弦后坐动画）
      const bow = A.addPart(`weapon_bow_${idx}`, [sx, 1.32, sz + 0.12]);
      // 左持弓臂 + 右拉弦臂
      bow.limb('leather_armor', [-0.24, 0.04, -0.10], [-0.08, 0.04, 0.38], 0.065, 0.055, 7);
      bow.limb('leather_armor', [0.24, 0.04, -0.10], [0.10, 0.04, 0.06], 0.065, 0.055, 7);
      // 弯弧反曲木弓（5 段流畅曲线）
      const bowPts = [
        [-0.08, -0.52, 0.18], [-0.08, -0.28, 0.42], [-0.08, 0.04, 0.46],
        [-0.08, 0.36, 0.42], [-0.08, 0.60, 0.18]
      ];
      for (let k = 0; k < bowPts.length - 1; k++) {
        bow.limb('timber', bowPts[k], bowPts[k + 1], 0.028, 0.026, 6);
      }
      // 拉满弓弦
      bow.limb('cloth_awning', [-0.08, -0.52, 0.18], [0.06, 0.04, 0.06], 0.008, 0.008, 4);
      bow.limb('cloth_awning', [0.06, 0.04, 0.06], [-0.08, 0.60, 0.18], 0.008, 0.008, 4);
      // 搭弦羽箭
      bow.limb('timber', [0.06, 0.04, 0.06], [-0.08, 0.06, 0.74], 0.016, 0.015, 5);
      bow.limb('steel_blade', [-0.08, 0.06, 0.74], [-0.08, 0.07, 0.88], 0.032, 0.005, 5);
      bow.prism('redlacquer', 0.04, 0.04, 0.12, 0.05, 0.06, 0.09);
      idx++;
    }
  }
  return A;
}

/* 4) 攻城冲车：四轮辐条包铁轮 + 覆皮防箭棚 + 悬吊包铁撞木 + 攻城力士 */
function buildUnitSiege() {
  const A = new MultiNodeAsset('SM_JZG_Unit_Siege', 'qinchuan');
  const chassis = A.addPart('chassis', [0, 0, 0]);
  chassis.prism('rammed_earth', 0, -0.14, 0, 3.6, 0.18, 4.1, { wTop: 3.42, dTop: 3.92 });
  // 厚木主底盘纵梁与横梁
  chassis.prism('timber', -0.78, 0.56, 0, 0.24, 0.24, 3.15);
  chassis.prism('timber', 0.78, 0.56, 0, 0.24, 0.24, 3.15);
  chassis.prism('timber', 0, 0.58, -1.25, 1.85, 0.22, 0.26);
  chassis.prism('timber', 0, 0.58, 1.25, 1.85, 0.22, 0.26);
  // 六根承重立柱 + 覆皮防箭侧板
  for (const px of [-0.82, 0.82]) {
    for (const pz of [-1.20, 0, 1.20]) {
      chassis.prism('timber', px, 0.78, pz, 0.18, 1.45, 0.18);
    }
    chassis.prism('timber', px, 0.82, 0, 0.14, 1.25, 2.55);
    chassis.prism('leather_armor', px + (px > 0 ? 0.08 : -0.08), 0.86, 0, 0.05, 1.15, 2.45);
    chassis.prism('metal', px + (px > 0 ? 0.11 : -0.11), 1.38, 0, 0.04, 0.12, 2.52);
  }
  // 覆皮厚木双坡防箭棚 + 阵营脊饰
  chassis.gableRoof('leather_armor', 0, 2.22, 0, 2.55, 3.25, 0.95, Math.PI / 2);
  chassis.prism('faction_cloth', 0, 3.12, 0, 0.26, 0.22, 2.55);
  chassis.prism('metal', 0, 2.20, 1.35, 1.95, 0.16, 0.14);

  // 4 只独立可旋转铁箍辐条大车轮
  [[-1.08, 1.05], [1.08, 1.05], [-1.08, -1.05], [1.08, -1.05]].forEach(([wx, wz], wi) => {
    const wh = A.addPart(`wheel_${wi}`, [wx, 0.56, wz]);
    const dir = wx > 0 ? 1 : -1;
    // 铁箍外圈 + 木轮辋 + 轮毂
    wh.limb('metal', [-0.11, 0, 0], [0.11, 0, 0], 0.52, 0.52, 14);
    wh.limb('timber', [-0.13, 0, 0], [0.13, 0, 0], 0.44, 0.44, 14);
    wh.limb('metal', [-0.17, 0, 0], [0.17, 0, 0], 0.14, 0.14, 10);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI;
      wh.limb('timber', [dir * 0.04, Math.cos(a) * -0.42, Math.sin(a) * -0.42], [dir * 0.04, Math.cos(a) * 0.42, Math.sin(a) * 0.42], 0.042, 0.042, 5);
    }
  });

  // 独立可前后撞击的悬吊包铁巨型撞木节点！
  const ram = A.addPart('ram_log', [0, 2.20, 0]);
  // 前后双吊铁链
  for (const cz of [-0.68, 0.68]) {
    ram.limb('metal', [-0.18, 0, cz], [-0.18, -0.92, cz], 0.036, 0.036, 6);
    ram.limb('metal', [0.18, 0, cz], [0.18, -0.92, cz], 0.036, 0.036, 6);
  }
  // 粗壮原木撞杆 + 多道包铁箍 + 精钢兽首冲角撞头
  ram.limb('timber', [0, -0.98, -1.55], [0, -0.98, 1.85], 0.25, 0.29, 10);
  for (const bz of [-0.85, 0.0, 0.85, 1.45]) {
    ram.limb('metal', [0, -0.98, bz - 0.08], [0, -0.98, bz + 0.08], 0.31, 0.31, 10);
  }
  ram.limb('metal', [0, -0.98, 1.85], [0, -0.98, 2.38], 0.34, 0.22, 10);
  ram.limb('gold_plaque', [0, -0.98, 2.15], [0, -0.98, 2.52], 0.26, 0.10, 8);
  ram.limb('steel_blade', [0, -0.98, 2.48], [0, -0.98, 2.75], 0.14, 0.02, 6);

  // 两名后侧推车工兵
  const crew = A.addPart('crew', [0, 0.04, 0]);
  sculptSoldierBody(crew, -0.52, 0, -1.68, { armor: 'leather_armor' });
  sculptSoldierBody(crew, 0.52, 0, -1.68, { armor: 'leather_armor' });
  return A;
}

/* 5) 行军军旗：大帅执旗将官 + 多段可飘扬燕尾帅旗 + 双刀盾护卫 + 战鼓 */
function buildUnitBanner() {
  const A = new MultiNodeAsset('SM_JZG_Unit_Banner', 'qinchuan');
  const base = A.addPart('base', [0, 0, 0]);
  base.cylinder('bluestone', 0, -0.14, 0, 1.65, 1.50, 0.22, 12);
  base.cylinder('faction_cloth', 0, 0.08, 0, 1.38, 1.35, 0.04, 12);

  // 中军执旗将官 + 左右护旗刀盾兵
  const crew = A.addPart('crew', [0, 0.12, 0]);
  sculptSoldierBody(crew, -0.35, 0, -0.05, { armor: 'lamellar_armor', cloak: true });
  // 执旗双手
  crew.limb('lamellar_armor', [-0.09, 1.32, 0.0], [0.10, 1.25, 0.18], 0.075, 0.065, 7);
  crew.limb('lamellar_armor', [-0.61, 1.32, 0.0], [0.06, 1.04, 0.18], 0.075, 0.065, 7);

  // 右侧护旗刀盾手
  sculptSoldierBody(crew, 0.68, 0, 0.28, { armor: 'lamellar_armor' });
  sculptRoundShield(crew, 0.36, 0.98, 0.56, 0.32, -0.20);
  // 独立挥舞战刀节点
  const sword = A.addPart('guard_weapon_0', [0.94, 1.44, 0.30]);
  sword.limb('lamellar_armor', [0, 0, 0], [0.10, 0.18, 0.22], 0.07, 0.06, 7);
  sword.prism('gold_plaque', 0.12, 0.22, 0.26, 0.14, 0.05, 0.05);
  sword.beam('steel_blade', 0.14, 0.58, 0.32, 0.04, 0.72, 0.10, 0.18, 0, -0.12);

  // 左侧战鼓架与大鼓
  crew.prism('timber', -0.92, 0, 0.45, 0.62, 0.48, 0.24);
  crew.limb('redlacquer', [-0.92, 0.68, 0.26], [-0.92, 0.68, 0.64], 0.34, 0.34, 10);
  crew.limb('cloth_awning', [-0.92, 0.68, 0.24], [-0.92, 0.68, 0.66], 0.28, 0.28, 10);

  // 独立帅旗杆与三段动态飘扬燕尾旗面
  const pole = A.addPart('banner_pole', [0.10, 0.12, 0.18]);
  pole.cylinder('timber', 0, 0, 0, 0.065, 0.045, 4.15, 8);
  pole.cylinder('gold_plaque', 0, 4.15, 0, 0.14, 0.02, 0.36, 7);
  pole.limb('redlacquer', [0, 4.12, 0], [0, 3.75, 0], 0.12, 0.06, 7);
  pole.prism('gold_plaque', 0.12, 2.75, 0, 0.12, 1.25, 0.08);

  const f0 = A.addPart('flag_wave_0', [0.22, 3.48, 0.18]);
  f0.prism('faction_cloth', 0.34, -0.62, 0, 0.68, 1.24, 0.06);
  f0.prism('gold_plaque', 0.34, -0.62, 0, 0.68, 0.08, 0.07);
  f0.prism('gold_plaque', 0.34, 0.54, 0, 0.68, 0.08, 0.07);

  const f1 = A.addPart('flag_wave_1', [0.88, 3.48, 0.18]);
  f1.prism('faction_cloth', 0.34, -0.60, 0, 0.68, 1.20, 0.055);
  f1.prism('gold_plaque', 0.34, -0.60, 0, 0.68, 0.07, 0.065);
  f1.prism('gold_plaque', 0.34, 0.53, 0, 0.68, 0.07, 0.065);

  const f2 = A.addPart('flag_wave_2', [1.54, 3.48, 0.18]);
  f2.prism('faction_cloth', 0.32, 0.12, 0, 0.64, 0.44, 0.05); // 上燕尾
  f2.prism('faction_cloth', 0.32, -0.56, 0, 0.64, 0.44, 0.05); // 下燕尾
  return A;
}

/* ================================================================
 * 4. 6 组街巷工事小模型 PBR 全面升级（对应截图全部 6 项！）
 * ================================================================ */

function buildPropVillageWell() {
  const A = new MultiNodeAsset('SM_JZG_Prop_VillageWell', 'neutral');
  const P = A.addPart('main', [0, 0, 0]);
  // 八角青石井台与深邃井水
  P.cylinder('bluestone', 0, -0.18, 0, 1.48, 1.38, 0.34, 8);
  P.cylinder('water_jade', 0, 0.16, 0, 0.92, 0.92, 0.28, 10);
  // 八块切角青石井栏与压顶石
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bx = Math.cos(a) * 1.02, bz = Math.sin(a) * 1.02;
    P.prism('bluestone', bx, 0.16, bz, 0.36, 0.72, 0.84, { ry: -a, tint: i % 2 ? [0.95, 0.95, 0.93] : [1.03, 1.02, 0.98] });
    P.prism('slate_plaza', bx, 0.88, bz, 0.44, 0.12, 0.90, { ry: -a });
  }
  // 井架木柱、斜撑、辘轳摇把、麻绳与包铁木水桶
  for (const sx of [-1.25, 1.25]) {
    P.prism('bluestone', sx, 0.16, 0, 0.32, 0.24, 0.32);
    P.prism('timber', sx, 0.40, 0, 0.22, 2.05, 0.22);
    P.beam('timber', sx * 0.82, 2.08, 0, 0.12, 0.56, 0.12, 0, 0, sx > 0 ? 0.65 : -0.65);
  }
  P.limb('timber', [-1.30, 1.88, 0], [1.48, 1.88, 0], 0.11, 0.11, 8);
  P.limb('metal', [1.48, 1.88, 0], [1.48, 2.16, 0.22], 0.04, 0.04, 6); // 摇把
  P.limb('cloth_awning', [0.18, 1.88, 0], [0.18, 1.08, 0], 0.025, 0.025, 5); // 井绳
  P.cylinder('timber', 0.18, 0.72, 0, 0.20, 0.24, 0.36, 10);
  P.cylinder('metal', 0.18, 0.86, 0, 0.23, 0.23, 0.04, 10);
  // 微型曲面青瓦悬山井棚
  P.gableRoof('claytile', 0, 2.42, 0, 3.05, 1.95, 0.68, 0);
  return A;
}

function buildPropClothStall() {
  const A = new MultiNodeAsset('SM_JZG_Prop_ClothStall', 'neutral');
  const P = A.addPart('main', [0, 0, 0]);
  P.prism('slate_plaza', 0, -0.15, 0, 3.3, 0.22, 2.4);
  for (const px of [-1.32, 1.32]) for (const pz of [-0.84, 0.84]) {
    P.prism('bluestone', px, 0.07, pz, 0.22, 0.16, 0.22);
    P.cylinder('timber', px, 0.23, pz, 0.085, 0.08, 2.15, 7);
  }
  // 粗布货棚 + 垂帘布幔
  P.gableRoof('cloth_awning', 0, 2.35, 0, 3.45, 2.45, 0.56, 0, [0.90, 0.96, 0.92]);
  P.prism('cloth_awning', 0, 2.08, 1.18, 3.38, 0.28, 0.06, { tint: [1.0, 0.94, 0.80] });
  // 实木货柜 + 陶罐布匹货篮 + 红灯笼
  P.prism('timber', 0, 0.07, -0.15, 2.45, 0.92, 1.15);
  P.prism('timber', 0, 0.99, -0.15, 2.68, 0.12, 1.34, { tint: [1.14, 1.08, 0.98] });
  P.cylinder('glaze_crimson', -0.78, 1.11, -0.05, 0.24, 0.18, 0.42, 10);
  P.cylinder('glaze_gold', -0.12, 1.11, -0.12, 0.20, 0.16, 0.36, 10);
  P.cylinder('glaze_green', 0.58, 1.11, -0.18, 0.26, 0.22, 0.34, 10);
  P.prism('cloth_awning', 0.85, 1.11, 0.24, 0.52, 0.22, 0.36, { tint: [0.96, 0.78, 0.74] });
  P.cylinder('redlacquer', -1.25, 1.82, 1.12, 0.12, 0.12, 0.24, 8, { tint: [1.2, 0.9, 0.8] });
  P.cylinder('redlacquer', 1.25, 1.82, 1.12, 0.12, 0.12, 0.24, 8, { tint: [1.2, 0.9, 0.8] });
  return A;
}

function buildPropWoodStack() {
  const A = new MultiNodeAsset('SM_JZG_Prop_WoodStack', 'neutral');
  const P = A.addPart('main', [0, 0, 0]);
  // 青石防潮垫木与两侧木护架
  P.prism('bluestone', 0, -0.12, -0.62, 3.1, 0.24, 0.32);
  P.prism('bluestone', 0, -0.12, 0.62, 3.1, 0.24, 0.32);
  for (const sx of [-1.45, 1.45]) {
    P.prism('timber', sx, 0.08, -0.65, 0.16, 1.45, 0.16);
    P.prism('timber', sx, 0.08, 0.65, 0.16, 1.45, 0.16);
    P.prism('timber', sx, 0.72, 0, 0.14, 0.14, 1.42);
  }
  // 三层金字塔堆叠圆木柴垛（树皮外侧 + 浅色木截面）
  for (let row = 0; row < 4; row++) {
    const count = 6 - row;
    for (let col = 0; col < count; col++) {
      const lx = (col - (count - 1) / 2) * 0.44;
      const ly = 0.26 + row * 0.34;
      const zOff = (col % 2 ? 0.04 : -0.04);
      P.limb('timber', [lx, ly, -0.82 + zOff], [lx, ly, 0.82 + zOff], 0.19, 0.18, 7, { tint: (row + col) % 2 ? [1.0, 1.0, 1.0] : [0.85, 0.82, 0.78] });
      P.limb('plaster_ochre', [lx, ly, 0.81 + zOff], [lx, ly, 0.85 + zOff], 0.16, 0.15, 7);
    }
  }
  // 旁边劈柴树桩与嵌入柴斧
  P.cylinder('timber', 2.08, -0.10, 0.35, 0.38, 0.34, 0.62, 9);
  P.cylinder('plaster_ochre', 2.08, 0.52, 0.35, 0.32, 0.32, 0.03, 9);
  P.beam('steel_blade', 2.08, 0.62, 0.35, 0.05, 0.28, 0.24, 0.2, 0.3, -0.15);
  P.limb('timber', [2.08, 0.64, 0.35], [2.42, 1.15, 0.58], 0.035, 0.03, 6);
  return A;
}

function buildPropDryStoneEdge() {
  const A = new MultiNodeAsset('SM_JZG_Prop_DryStoneEdge', 'neutral');
  const P = A.addPart('main', [0, 0, 0]);
  P.prism('raw_rock', 0, -0.14, 0, 3.85, 0.28, 1.12);
  // 错缝干砌青石块三层
  for (let row = 0; row < 3; row++) {
    const n = row % 2 === 0 ? 5 : 4;
    const span = 3.1;
    for (let k = 0; k < n; k++) {
      const bx = -span / 2 + (k + 0.5) * (span / n);
      const bw = (span / n) - 0.06;
      const bz = (k % 2 ? 0.03 : -0.03);
      P.prism(k % 3 === 0 ? 'raw_rock' : 'bluestone', bx, 0.14 + row * 0.30, bz, bw, 0.28, 0.82 - row * 0.04, { ry: bz * 0.6 });
    }
  }
  // 顶部青石压顶与两端方柱石墩
  P.prism('slate_plaza', 0, 1.04, 0, 3.25, 0.14, 0.92, { wTop: 3.15, dTop: 0.78 });
  for (const sx of [-1.72, 1.72]) {
    P.prism('bluestone', sx, -0.14, 0, 0.62, 1.42, 1.02, { wTop: 0.54, dTop: 0.94 });
    P.prism('slate_plaza', sx, 1.28, 0, 0.68, 0.18, 1.08, { wTop: 0.36, dTop: 0.56 });
  }
  return A;
}

function buildPropBarricade() {
  const A = new MultiNodeAsset('SM_JZG_Prop_Barricade', 'neutral');
  const P = A.addPart('main', [0, 0, 0]);
  P.prism('rammed_earth', 0, -0.12, 0, 3.4, 0.16, 2.2);
  // 主横梁与包铁箍
  P.prism('timber', 0, 0.78, 0, 3.15, 0.26, 0.26);
  for (const bx of [-1.15, 0, 1.15]) {
    P.prism('metal', bx, 0.75, 0, 0.14, 0.32, 0.32);
    // 交叉尖桩 + 精钢枪刃尖刺
    P.limb('timber', [bx, 0.04, -0.82], [bx, 1.72, 0.86], 0.10, 0.065, 7);
    P.limb('steel_blade', [bx, 1.72, 0.86], [bx, 1.98, 1.12], 0.065, 0.008, 6);
    P.limb('timber', [bx, 0.04, 0.82], [bx, 1.62, -0.76], 0.10, 0.065, 7);
    P.limb('steel_blade', [bx, 1.62, -0.76], [bx, 1.84, -0.98], 0.065, 0.008, 6);
    // 正前突刺尖木
    P.limb('timber', [bx, 0.84, 0.10], [bx, 1.08, 1.18], 0.08, 0.05, 6);
    P.limb('steel_blade', [bx, 1.08, 1.18], [bx, 1.14, 1.48], 0.052, 0.006, 6);
  }
  return A;
}

function buildPropBeaconBrazier() {
  const A = new MultiNodeAsset('SM_JZG_Prop_BeaconBrazier', 'neutral');
  const base = A.addPart('base', [0, 0, 0]);
  // 二级八角青石座
  base.cylinder('bluestone', 0, -0.16, 0, 1.32, 1.22, 0.36, 8);
  base.cylinder('slate_plaza', 0, 0.20, 0, 1.02, 0.94, 0.26, 8);
  // 四足锻铁兽腿支架 + 鎏金环
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x0 = Math.cos(a) * 0.68, z0 = Math.sin(a) * 0.68;
    const x1 = Math.cos(a) * 0.56, z1 = Math.sin(a) * 0.56;
    base.limb('metal', [x0, 0.44, z0], [x1, 1.28, z1], 0.11, 0.09, 7);
  }
  base.cylinder('gold_plaque', 0, 0.86, 0, 0.66, 0.66, 0.09, 12);
  // 宽口青铜烽火大盆 + 鎏金口沿 + 炭床
  base.cylinder('metal', 0, 1.22, 0, 0.62, 1.06, 0.62, 14);
  base.cylinder('gold_plaque', 0, 1.80, 0, 1.12, 1.10, 0.10, 14);
  base.cylinder('ember_forge', 0, 1.84, 0, 0.88, 0.78, 0.18, 12);

  // 独立跃动火焰节点（展台支持动态摇曳火焰与火星）
  const flame = A.addPart('flame_core', [0, 1.98, 0]);
  flame.cylinder('ember_forge', 0, 0, 0, 0.56, 0.06, 0.85, 8);
  flame.cylinder('ember_forge', -0.24, 0, 0.16, 0.30, 0.04, 0.56, 7);
  flame.cylinder('ember_forge', 0.24, 0, -0.14, 0.32, 0.04, 0.62, 7);
  return A;
}

/* ================================================================
 * 5. 多节点标准 PBR glTF 2.0 (.glb) 导出器
 * ================================================================ */
function exportMultiNodeGlb(asset, materialSets, outPath) {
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

  const bufferViews = [], accessors = [], images = [], textures = [], materials = [];
  const meshes = [], nodes = [];
  const matIndexByName = new Map();

  function addBufferView(buf, target) {
    const { byteOffset: off, byteLength: len } = appendBuf(buf);
    const bv = { buffer: 0, byteOffset: off, byteLength: len };
    if (target) bv.target = target;
    const idx = bufferViews.length;
    bufferViews.push(bv);
    return idx;
  }

  function addImageTex(pngBuf, name) {
    const bvIdx = addBufferView(pngBuf);
    const imgIdx = images.length;
    images.push({ name, bufferView: bvIdx, mimeType: 'image/png' });
    const texIdx = textures.length;
    textures.push({ sampler: 0, source: imgIdx });
    return texIdx;
  }

  let totalVerts = 0, totalTris = 0, nanCount = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const part of asset.parts) {
    const primitives = [];
    for (const [matName, data] of part.prims.entries()) {
      if (!data.pos.length) continue;
      let matIdx = matIndexByName.get(matName);
      if (matIdx == null) {
        const mSet = materialSets[matName];
        if (!mSet) throw new Error('Unknown material: ' + matName);
        const bcTex = addImageTex(mSet.baseColorPng, `${matName}_bc`);
        const norTex = addImageTex(mSet.normalPng, `${matName}_nor`);
        const ormTex = addImageTex(mSet.ormPng, `${matName}_orm`);
        matIdx = materials.length;
        const matDef = {
          name: `M_${matName}`,
          pbrMetallicRoughness: {
            baseColorTexture: { index: bcTex },
            metallicRoughnessTexture: { index: ormTex },
            metallicFactor: 1.0,
            roughnessFactor: 1.0
          },
          normalTexture: { index: norTex, scale: 1.0 },
          occlusionTexture: { index: ormTex, strength: 0.72 }
        };
        if (matName === 'faction_cloth') {
          matDef.pbrMetallicRoughness.baseColorFactor = FACTION_RGB[asset.defaultFaction] || FACTION_RGB.qinchuan;
        }
        if (matName === 'ember_forge') {
          matDef.emissiveFactor = [0.65, 0.24, 0.05];
        }
        materials.push(matDef);
        matIndexByName.set(matName, matIdx);
      }

      const posArr = new Float32Array(data.pos);
      const norArr = new Float32Array(data.nor);
      const uvArr = new Float32Array(data.uv);
      const colArr = new Float32Array(data.col);
      const vCount = posArr.length / 3;
      totalVerts += vCount;
      totalTris += Math.floor(vCount / 3);

      let pMinX = Infinity, pMinY = Infinity, pMinZ = Infinity;
      let pMaxX = -Infinity, pMaxY = -Infinity, pMaxZ = -Infinity;
      const [px, py, pz] = part.pivot;
      for (let i = 0; i < posArr.length; i += 3) {
        const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) nanCount++;
        if (x < pMinX) pMinX = x; if (y < pMinY) pMinY = y; if (z < pMinZ) pMinZ = z;
        if (x > pMaxX) pMaxX = x; if (y > pMaxY) pMaxY = y; if (z > pMaxZ) pMaxZ = z;
        if (x + px < minX) minX = x + px; if (y + py < minY) minY = y + py; if (z + pz < minZ) minZ = z + pz;
        if (x + px > maxX) maxX = x + px; if (y + py > maxY) maxY = y + py; if (z + pz > maxZ) maxZ = z + pz;
      }

      const bvPos = addBufferView(Buffer.from(posArr.buffer, posArr.byteOffset, posArr.byteLength), 34962);
      const bvNor = addBufferView(Buffer.from(norArr.buffer, norArr.byteOffset, norArr.byteLength), 34962);
      const bvUv = addBufferView(Buffer.from(uvArr.buffer, uvArr.byteOffset, uvArr.byteLength), 34962);
      const bvCol = addBufferView(Buffer.from(colArr.buffer, colArr.byteOffset, colArr.byteLength), 34962);

      const accPos = accessors.length;
      accessors.push({ bufferView: bvPos, componentType: 5126, count: vCount, type: 'VEC3', min: [pMinX, pMinY, pMinZ], max: [pMaxX, pMaxY, pMaxZ] });
      const accNor = accessors.length;
      accessors.push({ bufferView: bvNor, componentType: 5126, count: vCount, type: 'VEC3' });
      const accUv = accessors.length;
      accessors.push({ bufferView: bvUv, componentType: 5126, count: vCount, type: 'VEC2' });
      const accCol = accessors.length;
      accessors.push({ bufferView: bvCol, componentType: 5126, count: vCount, type: 'VEC3' });

      primitives.push({
        attributes: { POSITION: accPos, NORMAL: accNor, TEXCOORD_0: accUv, COLOR_0: accCol },
        material: matIdx,
        mode: 4
      });
    }
    if (!primitives.length) continue;
    const meshIdx = meshes.length;
    meshes.push({ name: part.name, primitives });
    const nDef = { name: part.name, mesh: meshIdx };
    if (part.pivot[0] || part.pivot[1] || part.pivot[2]) nDef.translation = part.pivot;
    nodes.push(nDef);
  }

  const binBuf = Buffer.concat(binParts);
  const gltf = {
    asset: { version: '2.0', generator: 'Jingziguan V3 PBR Units & Props Pipeline' },
    scene: 0,
    scenes: [{ name: asset.name, nodes: nodes.map((_, i) => i) }],
    nodes,
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images, textures, materials, meshes,
    buffers: [{ byteLength: binBuf.length }],
    bufferViews, accessors
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jHead = Buffer.alloc(8);
  jHead.writeUInt32LE(jsonBuf.length, 0);
  jHead.writeUInt32LE(0x4e4f534a, 4);
  const bHead = Buffer.alloc(8);
  bHead.writeUInt32LE(binBuf.length, 0);
  bHead.writeUInt32LE(0x004e4942, 4);

  const glb = Buffer.concat([header, jHead, jsonBuf, bHead, binBuf]);
  fs.writeFileSync(outPath, glb);

  const dims = [+(maxX - minX).toFixed(2), +(maxY - minY).toFixed(2), +(maxZ - minZ).toFixed(2)];
  const issues = [];
  if (nanCount > 0) issues.push('nan=' + nanCount);
  if (minY > 0.08) issues.push('floating_minY=' + minY.toFixed(2));
  return {
    name: asset.name,
    file: path.relative(WAR_V3_DIR, outPath).replace(/\\/g, '/'),
    bytes: glb.length,
    kb: +(glb.length / 1024).toFixed(1),
    vertices: totalVerts,
    triangles: totalTris,
    nodes: nodes.length,
    materials: materials.length,
    dimsM: dims,
    minY: +minY.toFixed(2),
    pass: issues.length === 0,
    issues
  };
}

/* ================================================================
 * 6. 执行生成与 QA
 * ================================================================ */
const matSets = TEX.generateAllMaterialSets();
const texReport = [];
for (const key of Object.keys(matSets)) {
  const m = matSets[key];
  for (const dir of [ART_TEX_DIR, PBR_TEX_DIR]) {
    fs.writeFileSync(path.join(dir, `${m.name}_basecolor.png`), m.baseColorPng);
    fs.writeFileSync(path.join(dir, `${m.name}_normal.png`), m.normalPng);
    fs.writeFileSync(path.join(dir, `${m.name}_orm.png`), m.ormPng);
  }
  texReport.push(m.qa);
}

const unitJobs = [
  { id: 'unit_spear', name: '枪兵方阵 (PBR)', b: buildUnitSpear() },
  { id: 'unit_cavalry', name: '骑兵突击队 (PBR)', b: buildUnitCavalry() },
  { id: 'unit_archer', name: '弓兵射阵 (PBR)', b: buildUnitArcher() },
  { id: 'unit_siege', name: '攻城冲车 (PBR)', b: buildUnitSiege() },
  { id: 'unit_banner', name: '行军军旗 (PBR)', b: buildUnitBanner() }
];

const propJobs = [
  { id: 'prop_village_well', file: 'SM_JZG_Prop_VillageWell.glb', b: buildPropVillageWell() },
  { id: 'prop_cloth_stall', file: 'SM_JZG_Prop_ClothStall.glb', b: buildPropClothStall() },
  { id: 'prop_wood_stack', file: 'SM_JZG_Prop_WoodStack.glb', b: buildPropWoodStack() },
  { id: 'prop_dry_stone_edge', file: 'SM_JZG_Prop_DryStoneEdge.glb', b: buildPropDryStoneEdge() },
  { id: 'prop_tactical_barricade', file: 'SM_JZG_Prop_Barricade.glb', b: buildPropBarricade() },
  { id: 'prop_beacon_brazier', file: 'SM_JZG_Prop_BeaconBrazier.glb', b: buildPropBeaconBrazier() }
];

const results = [];
const unitMetrics = new Map();
for (const j of unitJobs) {
  const out = path.join(ASSETS_DIR, `${j.id}.glb`);
  const res = exportMultiNodeGlb(j.b, matSets, out);
  res.id = j.id;
  unitMetrics.set(j.id, res);
  results.push(res);
}
for (const j of propJobs) {
  const out = path.join(PBR_ASSETS_DIR, j.file);
  const res = exportMultiNodeGlb(j.b, matSets, out);
  res.id = j.id;
  fs.copyFileSync(out, path.join(ART_ASSETS_DIR, j.file));
  results.push(res);
}

// 刷新 assets/manifest.json（5 组兵种全部升级为 PBR + 保留 14 组 PBR 战场建筑）
const manifestPath = path.join(ASSETS_DIR, 'manifest.json');
const oldManifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : [];
const nonUnits = oldManifest.filter((m) => !String(m.id).startsWith('unit_'));
const unitEntries = unitJobs.map((j) => {
  const m = unitMetrics.get(j.id);
  return {
    id: j.id,
    name: j.name,
    category: '作战兵种 (PBR)',
    file: `assets/${j.id}.glb`,
    pbr: true,
    animatedNodes: m.nodes,
    materials: m.materials,
    dimsM: m.dimsM,
    minY: m.minY,
    bytes: m.bytes,
    vertices: m.vertices,
    triangles: m.triangles
  };
});
fs.writeFileSync(manifestPath, JSON.stringify(unitEntries.concat(nonUnits), null, 2), 'utf8');

console.log('=== NEW PBR TEXTURE QA ===');
let fail = 0;
texReport.slice(23).forEach((t) => {
  if (!t.pass) fail++;
  console.log(`  [${t.pass ? 'PASS' : 'FAIL'}] ${t.name.padEnd(18)} ${t.size}  lum=${t.albedoLum}  rough=${t.roughMean}±${t.roughStd}  norB=${t.normalBlue} ${t.issues.join(',')}`);
});
console.log('\n=== UPGRADED PBR UNITS (5) & PROPS (6) QA ===');
results.forEach((r) => {
  if (!r.pass) fail++;
  console.log(`  [${r.pass ? 'PASS' : 'FAIL'}] ${r.file.padEnd(42)} ${String(r.triangles).padStart(5)} tris  ${String(r.kb).padStart(7)} KB  nodes=${String(r.nodes).padStart(2)}  mats=${r.materials}  dims=${r.dimsM.join('x')}m  minY=${r.minY}`);
});
if (fail > 0) process.exit(1);
console.log('\nALL UNITS & PROPS QA PASSED!');
