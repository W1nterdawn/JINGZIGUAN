'use strict';

/* Jingziguan V3 Art Lab — 4 大基准样板资产 + 植被石块实例资产生成器 & 自动化 QA 门禁
 * 输出至 art-lab/assets/*.glb（完全自包含标准 PBR glTF 2.0：内嵌 BaseColor / Normal / ORM PNG）
 * 严格遵循 art-lab/docs/ART_BIBLE.md：
 *   - 单位 1u = 1m，Y-up，正面 +Z，原点底面居中 (ground_z ≈ 0)
 *   - 城墙严格 8.0m 模数无缝拼接，城门翼墙截面与城墙 100% 吻合
 *   - 真实贯通半圆石券门洞、收分城台、曲面飞檐歇山顶、三叠马头墙、热侵蚀秦岭山地
 */
const fs = require('fs');
const path = require('path');
const TEX = require('./pbr-textures.js');

const OUT_DIR = path.resolve(__dirname, '..', 'assets');
const TEX_OUT_DIR = path.resolve(__dirname, '..', 'textures');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TEX_OUT_DIR, { recursive: true });

/* ================================================================
 * 1. 多材质、带世界像素密度 UV 与烘焙 AO 的专业 MeshBuilder
 * ================================================================ */
class AssetBuilder {
  constructor(name) {
    this.name = name;
    this.prims = new Map(); // matName -> { pos, nor, uv, col }
  }

  _bucket(mat) {
    if (!this.prims.has(mat)) {
      this.prims.set(mat, { pos: [], nor: [], uv: [], col: [] });
    }
    return this.prims.get(mat);
  }

  tri(mat, a, b, c, uva, uvb, uvc, aoA = 1, aoB = 1, aoC = 1, tint = [1, 1, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return; // 过滤退化三角形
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

  /* 带世界尺度自动 UV 映射的通用六面体（支持顶底收分 taperX / taperZ，拒绝死板直筒盒） */
  prism(mat, x, y, z, wBot, h, dBot, opt = {}) {
    const wTop = opt.wTop != null ? opt.wTop : wBot;
    const dTop = opt.dTop != null ? opt.dTop : dBot;
    const ry = opt.ry || 0;
    const tile = opt.uvScale || 0.35; // 每米 UV 重复率
    const aoBot = opt.aoBot != null ? opt.aoBot : 0.84;
    const aoTop = opt.aoTop != null ? opt.aoTop : 1.0;
    const tint = opt.tint || [1, 1, 1];
    const skip = opt.skip || {}; // { bottom, top, left, right, front, back }

    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];

    const hwb = wBot / 2, hdb = dBot / 2, hwt = wTop / 2, hdt = dTop / 2;
    const p0 = xf(-hwb, 0, -hdb), p1 = xf(hwb, 0, -hdb), p2 = xf(hwb, 0, hdb), p3 = xf(-hwb, 0, hdb);
    const p4 = xf(-hwt, h, -hdt), p5 = xf(hwt, h, -hdt), p6 = xf(hwt, h, hdt), p7 = xf(-hwt, h, hdt);

    const uw = wBot * tile, ud = dBot * tile, uh = h * tile;
    // Front (+Z)
    if (!skip.front) this.quad(mat, p3, p2, p6, p7, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    // Back (-Z)
    if (!skip.back) this.quad(mat, p1, p0, p4, p5, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    // Right (+X)
    if (!skip.right) this.quad(mat, p2, p1, p5, p6, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    // Left (-X)
    if (!skip.left) this.quad(mat, p0, p3, p7, p4, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    // Top (+Y)
    if (!skip.top) this.quad(mat, p4, p7, p6, p5, [0, 0], [0, ud], [uw, ud], [uw, 0], aoTop, aoTop, aoTop, aoTop, tint);
    // Bottom (-Y)
    if (!skip.bottom) this.quad(mat, p0, p1, p2, p3, [0, 0], [uw, 0], [uw, ud], [0, ud], aoBot, aoBot, aoBot, aoBot, tint);
  }

  /* 倾斜梁 / 椽子 / 杆件 */
  beam(mat, x, y, z, w, h, d, rx, ry, rz, opt = {}) {
    const tile = opt.uvScale || 0.5;
    const tint = opt.tint || [1, 1, 1];
    const ao = opt.ao != null ? opt.ao : 0.92;
    const cx = Math.cos(rx || 0), sx = Math.sin(rx || 0);
    const cy = Math.cos(ry || 0), sy = Math.sin(ry || 0);
    const cz = Math.cos(rz || 0), sz = Math.sin(rz || 0);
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
    const uw = w * tile, uh = h * tile, ud = d * tile;
    this.quad(mat, pts[3], pts[2], pts[6], pts[7], [0, uh], [uw, uh], [uw, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[1], pts[0], pts[4], pts[5], [0, uh], [uw, uh], [uw, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[2], pts[1], pts[5], pts[6], [0, uh], [ud, uh], [ud, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[0], pts[3], pts[7], pts[4], [0, uh], [ud, uh], [ud, 0], [0, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[4], pts[7], pts[6], pts[5], [0, 0], [0, ud], [uw, ud], [uw, 0], ao, ao, ao, ao, tint);
    this.quad(mat, pts[0], pts[1], pts[2], pts[3], [0, 0], [uw, 0], [uw, ud], [0, ud], ao * 0.85, ao * 0.85, ao * 0.85, ao * 0.85, tint);
  }

  /* 圆柱 / 柱础 / 轮毂（带周向平滑 UV） */
  cylinder(mat, x, y, z, rBot, rTop, h, segs = 12, opt = {}) {
    const aoBot = opt.aoBot != null ? opt.aoBot : 0.82;
    const aoTop = opt.aoTop != null ? opt.aoTop : 1.0;
    const tint = opt.tint || [1, 1, 1];
    const tileV = h * (opt.uvScale || 0.45);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b0 = [x + c0 * rBot, y, z + s0 * rBot];
      const b1 = [x + c1 * rBot, y, z + s1 * rBot];
      const t0 = [x + c0 * rTop, y + h, z + s0 * rTop];
      const t1 = [x + c1 * rTop, y + h, z + s1 * rTop];
      const u0 = i / segs, u1 = (i + 1) / segs;
      if (rTop > 1e-4) {
        // 严格朝外逆时针绕向 (b1 -> b0 -> t0 -> t1)，确保圆柱/松冠/山石法线 100% 朝外！
        this.quad(mat, b1, b0, t0, t1, [u1, tileV], [u0, tileV], [u0, 0], [u1, 0], aoBot, aoBot, aoTop, aoTop, tint);
        if (!opt.noCapTop) this.tri(mat, [x, y + h, z], t1, t0, [0.5, 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5], aoTop, aoTop, aoTop, tint);
      } else {
        this.tri(mat, b1, b0, [x, y + h, z], [u1, tileV], [u0, tileV], [(u0 + u1) * 0.5, 0], aoBot, aoBot, aoTop, tint);
      }
      if (rBot > 1e-4 && !opt.noCapBot) {
        this.tri(mat, [x, y, z], b0, b1, [0.5, 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5], aoBot, aoBot, aoBot, tint);
      }
    }
  }

  /* 真正的中式曲面反宇歇山 / 硬山屋顶（举折凹坡 + 四角飞檐起翘 + 纵向筒瓦 UV + 檐椽 + 正脊吻兽） */
  chineseRoof(x, y, z, w, d, rise, opt = {}) {
    const ry = opt.ry || 0;
    const isHip = opt.style !== 'gable'; // 'xieshan' 歇山 或 'gable' 硬山
    const steps = opt.steps || 6;
    const lift = opt.lift != null ? opt.lift : rise * 0.28;
    const cornerLift = opt.cornerLift != null ? opt.cornerLift : rise * 0.24;
    const tileU = opt.tileU || 0.42; // 筒瓦横向密度
    const tileV = opt.tileV || 0.48; // 瓦排纵向密度
    const hw = w / 2, hd = d / 2;
    const ridgeHW = isHip ? Math.max(0.25, hw - hd * 0.48) : hw;

    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];

    // 中式举折曲面函数：u=1(檐口中心) 紧贴 y=0 坐实于椽子与斗拱之上，消除任何悬空缝隙！
    // 仅在四角(kCorner->1)优雅起翘飞檐
    const surfY = (u, kCorner) => {
      const curve = rise * Math.pow(1 - u, 1.48);
      const flare = cornerLift * Math.pow(u, 2.8) * Math.pow(kCorner, 2.2);
      return curve + flare;
    };

    const gridCols = opt.cols || 8;
    // 前坡 (+Z) 与 后坡 (-Z) — 同时生成瓦面与贴合底面木望板（厚 0.08m，彻底无穿帮与悬空）
    for (const dir of [1, -1]) {
      for (let i = 0; i < steps; i++) {
        const u0 = i / steps, u1 = (i + 1) / steps;
        const xSpan0 = ridgeHW + (hw - ridgeHW) * u0;
        const xSpan1 = ridgeHW + (hw - ridgeHW) * u1;
        const z0 = dir * u0 * hd, z1 = dir * u1 * hd;
        const v0 = u0 * hd * tileV, v1 = u1 * hd * tileV;
        const ao0 = 1.0 - u0 * 0.08, ao1 = 1.0 - u1 * 0.14;

        for (let j = 0; j < gridCols; j++) {
          const t0 = -1 + (2 * j) / gridCols;
          const t1 = -1 + (2 * (j + 1)) / gridCols;
          const k0 = Math.abs(t0), k1 = Math.abs(t1);
          const p00 = xf(t0 * xSpan0, surfY(u0, k0), z0);
          const p10 = xf(t1 * xSpan0, surfY(u0, k1), z0);
          const p11 = xf(t1 * xSpan1, surfY(u1, k1), z1);
          const p01 = xf(t0 * xSpan1, surfY(u1, k0), z1);

          const uu0 = (t0 * xSpan0 + hw) * tileU;
          const uu1 = (t1 * xSpan0 + hw) * tileU;
          const uu0b = (t0 * xSpan1 + hw) * tileU;
          const uu1b = (t1 * xSpan1 + hw) * tileU;

          if (dir === 1) {
            this.quad('claytile', p01, p11, p10, p00, [uu0b, v1], [uu1b, v1], [uu1, v0], [uu0, v0], ao1, ao1, ao0, ao0);
            // 檐底木望板（反向绕向，从下往上看密实厚重）
            this.quad('timber', [p00[0], p00[1] - 0.08, p00[2]], [p10[0], p10[1] - 0.08, p10[2]], [p11[0], p11[1] - 0.08, p11[2]], [p01[0], p01[1] - 0.08, p01[2]], [0, 0], [1, 0], [1, 1], [0, 1], 0.48, 0.48, 0.42, 0.42);
          } else {
            this.quad('claytile', p11, p01, p00, p10, [uu1b, v1], [uu0b, v1], [uu0, v0], [uu1, v0], ao1, ao1, ao0, ao0);
            this.quad('timber', [p10[0], p10[1] - 0.08, p10[2]], [p00[0], p00[1] - 0.08, p00[2]], [p01[0], p01[1] - 0.08, p01[2]], [p11[0], p11[1] - 0.08, p11[2]], [0, 0], [1, 0], [1, 1], [0, 1], 0.48, 0.48, 0.42, 0.42);
          }
        }
      }
    }

    // 左右翼坡（歇山/庑殿）
    if (isHip) {
      for (const dir of [1, -1]) {
        for (let i = 0; i < steps; i++) {
          const u0 = i / steps, u1 = (i + 1) / steps;
          const x0 = dir * (ridgeHW + (hw - ridgeHW) * u0);
          const x1 = dir * (ridgeHW + (hw - ridgeHW) * u1);
          const zSpan0 = u0 * hd, zSpan1 = u1 * hd;
          const v0 = u0 * (hw - ridgeHW) * tileV, v1 = u1 * (hw - ridgeHW) * tileV;

          for (let j = 0; j < 4; j++) {
            const t0 = -1 + (2 * j) / 4;
            const t1 = -1 + (2 * (j + 1)) / 4;
            const k0 = Math.abs(t0), k1 = Math.abs(t1);
            const p00 = xf(x0, surfY(u0, k0), t0 * zSpan0);
            const p10 = xf(x0, surfY(u0, k1), t1 * zSpan0);
            const p11 = xf(x1, surfY(u1, k1), t1 * zSpan1);
            const p01 = xf(x1, surfY(u1, k0), t0 * zSpan1);
            const uu0 = (t0 * zSpan1 + hd) * tileU, uu1 = (t1 * zSpan1 + hd) * tileU;
            if (dir === 1) {
              this.quad('claytile', p11, p01, p00, p10, [uu1, v1], [uu0, v1], [uu0, v0], [uu1, v0], 0.9, 0.9, 1, 1);
            } else {
              this.quad('claytile', p01, p11, p10, p00, [uu0, v1], [uu1, v1], [uu1, v0], [uu0, v0], 0.9, 0.9, 1, 1);
            }
          }
        }
      }
    }

    // 紧贴屋檐下方的承重檐枋与木望板（坐实不留缝）
    this.prism('timber', x, y - 0.14, z, w * 0.88, 0.16, d * 0.86, { ry, aoBot: 0.45, aoTop: 0.62 });

    // 外露檐椽（LOD0 细节：紧贴檐底顺坡伸出，无任何悬空！）
    if (!opt.simpleRafters) {
      const nRafter = Math.max(6, Math.floor(w / 0.58));
      for (let i = 0; i <= nRafter; i++) {
        const lx = -hw * 0.88 + (i / nRafter) * (w * 0.88);
        const kC = Math.abs(lx) / hw;
        const rY = surfY(0.88, kC) - 0.06;
        for (const dir of [1, -1]) {
          const p = xf(lx, rY, dir * (hd * 0.84));
          this.beam('timber', p[0], p[1], p[2], 0.08, 0.08, 0.48, dir * 0.20, ry, 0, { ao: 0.62 });
        }
      }
    }

    // 厚实正脊 + 两端吻兽（鸱吻）
    const pRidge = xf(0, rise - 0.04, 0);
    this.prism('bluestone', pRidge[0], pRidge[1], pRidge[2], ridgeHW * 2 + 0.16, 0.26, 0.24, { ry, aoBot: 0.82, aoTop: 1.0, tint: [0.68, 0.70, 0.74] });
    for (const sx of [-1, 1]) {
      const pf = xf(sx * (ridgeHW + 0.04), rise + 0.12, 0);
      this.prism('bluestone', pf[0], pf[1], pf[2], 0.22, 0.36, 0.26, { ry, wTop: 0.12, dTop: 0.18, tint: [0.64, 0.67, 0.72] });
    }
  }

  /* 三叠马头墙（修复局部坐标偏移，确保瓦尾严格贴合每级阶梯顶部，零悬空！） */
  horseHeadWall(x, y, z, depth, baseH, ry, tiers = 3) {
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const thick = 0.28;
    // 底部青砖防潮勒脚 + 上部连续白灰山墙（单一体块，无任何横缝）
    this.prism('greybrick', x, y, z, thick + 0.04, 0.92, depth + 0.04, { ry, aoBot: 0.72, aoTop: 0.92 });
    this.prism('plaster', x, y + 0.92, z, thick, baseH - 0.92, depth, { ry, aoBot: 0.84, aoTop: 0.98 });
    // 逐级抬升阶梯 + 青瓦挑檐压顶 + 贴合两端翘起瓦尾
    for (let k = 0; k < tiers; k++) {
      const td = depth * (1 - k * 0.28);
      const th = 0.42;
      const relY = baseH + k * th; // 相对 y 的局部高度！
      this.prism('plaster', x, y + relY, z, thick, th, td, { ry, aoBot: 0.86, aoTop: 0.98 });
      this.prism('claytile', x, y + relY + th, z, thick + 0.24, 0.11, td + 0.24, { ry, wTop: thick + 0.10, aoBot: 0.70, aoTop: 1.0 });
      for (const ez of [-1, 1]) {
        const pt = xf(0, relY + th + 0.06, ez * (td / 2 + 0.08));
        this.prism('claytile', pt[0], pt[1], pt[2], thick + 0.22, 0.11, 0.16, { ry, tint: [0.84, 0.85, 0.88] });
      }
    }
  }
}

/* ================================================================
 * 2. 样板资产 1：模块化 8m 城墙段 (SM_JZG_CityWall_8m)
 * ================================================================ */
function buildCityWall(lod = 0) {
  const B = new AssetBuilder(`SM_JZG_CityWall_8m_LOD${lod}`);
  const len = 8.0;
  // 1. 埋地与露明青石大条石底座（收分）
  B.prism('bluestone', 0, -0.35, 0, len, 1.45, 4.60, { wTop: len, dTop: 4.35, aoBot: 0.62, aoTop: 0.90, skip: { left: true, right: true } });
  // 2. 城墙主体：豫鄂陕青砖收分墙身（底宽 4.30 -> 顶宽 3.25，高 3.30m）
  B.prism('greybrick', 0, 1.10, 0, len, 3.30, 4.30, { wTop: len, dTop: 3.25, aoBot: 0.76, aoTop: 0.96, skip: { left: true, right: true } });
  // 3. 城台顶部叠涩挑檐石带（外侧+内侧）
  B.prism('bluestone', 0, 4.22, 1.72, len, 0.22, 0.34, { aoBot: 0.68, aoTop: 1.0 });
  B.prism('bluestone', 0, 4.22, -1.68, len, 0.20, 0.28, { aoBot: 0.72, aoTop: 1.0 });
  // 4. 顶部青石马道（宽 2.55m，内凹于女儿墙之间）
  B.prism('bluestone', 0, 4.36, 0, len, 0.10, 3.16, { aoBot: 0.85, aoTop: 0.95 });
  // 5. 内侧宇墙（矮护墙）
  B.prism('greybrick', 0, 4.46, -1.42, len, 0.72, 0.34, { aoBot: 0.76, aoTop: 0.98 });
  B.prism('bluestone', 0, 5.18, -1.42, len, 0.10, 0.42, { aoBot: 0.85, aoTop: 1.0 });

  // 6. 外侧女墙底座 + 4 组带箭窗（射孔）的实体城垛
  B.prism('greybrick', 0, 4.46, 1.42, len, 0.46, 0.44, { aoBot: 0.74, aoTop: 0.95 });
  const merlonCount = 4;
  const pitch = len / merlonCount; // 2.0m 间距
  for (let i = 0; i < merlonCount; i++) {
    const mx = -len / 2 + pitch * (i + 0.5);
    if (lod === 0) {
      // 实心箭垛左右两翼 + 顶部过梁（中间留真实穿透箭窗！）
      B.prism('greybrick', mx - 0.40, 4.92, 1.42, 0.52, 0.76, 0.44, { aoBot: 0.82, aoTop: 0.98 });
      B.prism('greybrick', mx + 0.40, 4.92, 1.42, 0.52, 0.76, 0.44, { aoBot: 0.82, aoTop: 0.98 });
      B.prism('greybrick', mx, 5.38, 1.42, 0.28, 0.30, 0.44, { aoBot: 0.72, aoTop: 0.98 });
      B.prism('greybrick', mx, 4.92, 1.42, 0.28, 0.14, 0.44, { aoBot: 0.75, aoTop: 0.88 });
    } else {
      B.prism('greybrick', mx, 4.92, 1.42, 1.32, 0.76, 0.44, { aoBot: 0.82, aoTop: 0.98 });
    }
    // 斜坡青石压顶盖板
    B.prism('bluestone', mx, 5.68, 1.42, 1.44, 0.14, 0.54, { wTop: 1.36, dTop: 0.46, aoBot: 0.84, aoTop: 1.0 });
  }

  // 7. LOD0 结构细节：排水石槽（吐水嘴）+ 外侧扶壁石墩
  if (lod === 0) {
    for (const sx of [-2.0, 2.0]) {
      B.prism('bluestone', sx, 4.24, 2.05, 0.28, 0.18, 0.76, { aoBot: 0.65, aoTop: 0.95 });
    }
    // 中心扶壁（马面微凸，打破大平墙单调感）
    B.prism('bluestone', 0, -0.35, 2.22, 1.25, 1.45, 0.46, { wTop: 1.15, dTop: 0.34, aoBot: 0.62, aoTop: 0.90 });
    B.prism('greybrick', 0, 1.10, 1.98, 1.10, 3.12, 0.38, { wTop: 0.96, dTop: 0.22, aoBot: 0.76, aoTop: 0.95 });
  }
  return B;
}

/* ================================================================
 * 3. 样板资产 2：高质量荆紫关石拱城门与重檐歇山关楼 (SM_JZG_CityGate_01)
 * ================================================================ */
function buildCityGate(lod = 0) {
  const B = new AssetBuilder(`SM_JZG_CityGate_01_LOD${lod}`);
  const gateW = 14.0;     // 总宽 14m，左右各留 2.2m 翼墙与标准城墙无缝衔接
  const coreW = 10.6;     // 城门中心敌台宽
  const deckY = 5.60;     // 城台顶面标高
  const archR = 1.80;     // 半圆石券半径（净宽 3.6m）
  const springY = 2.35;   // 起券线高度（拱顶高 4.15m）
  const depthBot = 7.40;
  const depthTop = 6.20;

  // --- A. 城门两侧实心收分石砖墩（留出中央 3.6m 真实贯通门洞！）---
  const pierW = (coreW - archR * 2) / 2; // 3.5m 宽每侧
  const pierCX = archR + pierW / 2;      // ±3.55m
  for (const sx of [-1, 1]) {
    // 底部青石条石墩台（含 -0.35m 埋地裙边）
    B.prism('bluestone', sx * pierCX, -0.35, 0, pierW + 0.16, 1.65, depthBot + 0.24, {
      wTop: pierW + 0.06, dTop: depthBot - 0.12, aoBot: 0.58, aoTop: 0.90
    });
    // 上部青砖收分墙体
    B.prism('greybrick', sx * pierCX, 1.30, 0, pierW, deckY - 1.30, depthBot - 0.14, {
      wTop: pierW - 0.24, dTop: depthTop, aoBot: 0.76, aoTop: 0.96
    });
    // 左右衔接翼墙（与 SM_JZG_CityWall_8m 截面一致，方便无缝拼接！）
    const wingW = (gateW - coreW) / 2 + 0.15;
    const wingX = sx * (coreW / 2 + wingW / 2 - 0.10);
    B.prism('bluestone', wingX, -0.35, 0, wingW, 1.45, 4.60, { wTop: wingW, dTop: 4.35, aoBot: 0.62, aoTop: 0.90 });
    B.prism('greybrick', wingX, 1.10, 0, wingW, 3.30, 4.30, { wTop: wingW, dTop: 3.25, aoBot: 0.76, aoTop: 0.96 });
    B.prism('bluestone', wingX, 4.36, 0, wingW, 0.10, 3.16, { aoBot: 0.85, aoTop: 0.95 });
  }

  // --- B. 真实贯通半圆石券门洞 + 径向拱券条石 + 券上砖墙 ---
  const archSegs = lod === 0 ? 12 : 8;
  const tunnelHalfD = depthTop / 2 + 0.22;
  const archTopY = springY + archR; // 4.15m

  // 门洞下方青石地面通道（深色磨损车辙感）
  B.prism('bluestone', 0, -0.35, 0, archR * 2 + 0.2, 0.37, depthBot + 0.30, { aoBot: 0.45, aoTop: 0.62 });

  // 径向拱券条石（贯通前后）+ 拱券以上填充砖墙（spandrel），彻底做到真正镂空拱门！
  for (let i = 0; i < archSegs; i++) {
    const a0 = (i / archSegs) * Math.PI;
    const a1 = ((i + 1) / archSegs) * Math.PI;
    const x0 = Math.cos(a0) * archR, y0 = springY + Math.sin(a0) * archR;
    const x1 = Math.cos(a1) * archR, y1 = springY + Math.sin(a1) * archR;

    const rOuter = archR + 0.42;
    const ox0 = Math.cos(a0) * rOuter, oy0 = springY + Math.sin(a0) * rOuter;
    const ox1 = Math.cos(a1) * rOuter, oy1 = springY + Math.sin(a1) * rOuter;

    // 1) 门洞内部拱顶筒壁（暗部 AO 0.38，制造深邃洞深）
    B.quad('greybrick',
      [x0, y0, tunnelHalfD], [x1, y1, tunnelHalfD], [x1, y1, -tunnelHalfD], [x0, y0, -tunnelHalfD],
      [i * 0.25, 0], [(i + 1) * 0.25, 0], [(i + 1) * 0.25, 2.2], [i * 0.25, 2.2],
      0.55, 0.55, 0.48, 0.48
    );

    // 2) 前后立面径向青石拱券石（略微凸出墙面 0.08m，块间明暗区分）
    const isKey = (i === Math.floor(archSegs / 2) || i === Math.floor(archSegs / 2) - 1);
    const vBoost = isKey ? 0.14 : 0.08;
    const tone = (i % 2 === 0) ? [0.96, 0.96, 0.94] : [0.88, 0.89, 0.87];
    for (const dir of [1, -1]) {
      const zFace = dir * (tunnelHalfD + vBoost);
      const zBack = dir * (tunnelHalfD - 0.02);
      if (dir === 1) {
        B.quad('bluestone', [x1, y1, zFace], [x0, y0, zFace], [ox0, oy0, zFace], [ox1, oy1, zFace], [0, 0.5], [0.5, 0.5], [0.5, 0], [0, 0], 0.78, 0.78, 0.96, 0.96, tone);
        // 拱券外沿厚度面
        B.quad('bluestone', [ox1, oy1, zFace], [ox0, oy0, zFace], [ox0, oy0, zBack], [ox1, oy1, zBack], [0, 0], [0.5, 0], [0.5, 0.2], [0, 0.2], 0.95, 0.95, 0.78, 0.78, tone);
      } else {
        B.quad('bluestone', [x0, y0, zFace], [x1, y1, zFace], [ox1, oy1, zFace], [ox0, oy0, zFace], [0, 0.5], [0.5, 0.5], [0.5, 0], [0, 0], 0.78, 0.78, 0.96, 0.96, tone);
      }
      // 3) 拱肩砖墙：按世界坐标 (x, y) 投影 UV，保证每皮青砖严格水平笔直无拉伸！
      const topY = deckY;
      const zWall = dir * tunnelHalfD;
      const sx0 = Math.max(-archR - 0.1, Math.min(archR + 0.1, ox0));
      const sx1 = Math.max(-archR - 0.1, Math.min(archR + 0.1, ox1));
      const bScale = 0.35;
      if (dir === 1) {
        B.quad('greybrick', [ox1, oy1, zWall], [ox0, oy0, zWall], [sx0, topY, zWall - 0.20], [sx1, topY, zWall - 0.20],
          [ox1 * bScale, (topY - oy1) * bScale], [ox0 * bScale, (topY - oy0) * bScale], [sx0 * bScale, 0], [sx1 * bScale, 0], 0.86, 0.86, 0.96, 0.96);
      } else {
        B.quad('greybrick', [ox0, oy0, zWall], [ox1, oy1, zWall], [sx1, topY, zWall + 0.20], [sx0, topY, zWall + 0.20],
          [ox0 * bScale, (topY - oy0) * bScale], [ox1 * bScale, (topY - oy1) * bScale], [sx1 * bScale, 0], [sx0 * bScale, 0], 0.86, 0.86, 0.96, 0.96);
      }
    }
  }
  // 拱顶上方至城台实心封顶板
  B.prism('greybrick', 0, archTopY + 0.35, 0, archR * 2 + 0.5, deckY - (archTopY + 0.35), depthTop, { aoBot: 0.85, aoTop: 0.96 });
  // 门洞上方青石匾额框（券顶石匾）
  B.prism('bluestone', 0, 4.66, tunnelHalfD + 0.06, 2.25, 0.68, 0.22, { aoBot: 0.78, aoTop: 1.0, tint: [1.04, 1.03, 1.0] });
  B.prism('bluestone', 0, 4.74, tunnelHalfD + 0.14, 1.88, 0.50, 0.08, { aoBot: 0.72, aoTop: 0.82, tint: [0.68, 0.70, 0.72] });

  // --- C. 门洞内缩双扇朱漆铁钉城门（门扇高 4.02m 严密遮挡拱洞上方，微微半开 14°）---
  for (const sx of [-1, 1]) {
    const hingeX = sx * (archR - 0.04);
    const openAngle = sx * 0.22;
    const leafW = archR - 0.04;
    const leafH = 4.02;
    const cx = hingeX - sx * (leafW / 2) * Math.cos(openAngle);
    const cz = 1.45 - Math.abs(Math.sin(openAngle)) * (leafW / 2);
    B.prism('redlacquer', cx, 0.02, cz, leafW, leafH, 0.24, { ry: openAngle, aoBot: 0.60, aoTop: 0.88 });
    // 包铁横箍与 4×4 金属门钉（真实 Metallic=1）
    if (lod === 0) {
      for (let r = 0; r < 4; r++) {
        const my = 0.65 + r * 0.72;
        B.prism('metal', cx, my, cz + 0.08, leafW * 0.96, 0.09, 0.14, { ry: openAngle, aoBot: 0.82, aoTop: 1.0 });
        for (let k = -1; k <= 1; k++) {
          const lx = k * 0.44;
          const bx = cx + lx * Math.cos(openAngle);
          const bz = cz - lx * Math.sin(openAngle) + 0.14;
          B.cylinder('metal', bx, my + 0.24, bz, 0.055, 0.035, 0.06, 6);
        }
      }
      // 青铜铺首门环
      const rx = cx - sx * 0.48 * Math.cos(openAngle);
      const rz = cz + sx * 0.48 * Math.sin(openAngle) + 0.15;
      B.cylinder('metal', rx, 1.72, rz, 0.14, 0.11, 0.08, 8);
    }
  }

  // --- D. 城台顶面、叠涩出檐与四周女墙垛口 ---
  B.prism('bluestone', 0, deckY - 0.18, 0, coreW + 0.46, 0.22, depthTop + 0.50, { aoBot: 0.66, aoTop: 1.0 });
  B.prism('bluestone', 0, deckY, 0, coreW, 0.12, depthTop, { aoBot: 0.86, aoTop: 0.96 });
  // 前后左右女墙垛口
  const frontMerlons = 5;
  for (let i = 0; i < frontMerlons; i++) {
    const mx = -4.2 + i * 2.1;
    B.prism('greybrick', mx, deckY + 0.12, depthTop / 2 - 0.22, 1.38, 1.05, 0.42, { aoBot: 0.78, aoTop: 0.98 });
    B.prism('bluestone', mx, deckY + 1.17, depthTop / 2 - 0.22, 1.50, 0.13, 0.50, { wTop: 1.40, dTop: 0.42 });
    B.prism('greybrick', mx, deckY + 0.12, -depthTop / 2 + 0.22, 1.38, 0.82, 0.36, { aoBot: 0.78, aoTop: 0.98 });
  }
  // 城台四角排水石槽
  if (lod === 0) {
    for (const sx of [-4.2, 4.2]) {
      B.prism('bluestone', sx, deckY - 0.14, depthTop / 2 + 0.42, 0.28, 0.18, 0.82, { aoBot: 0.65, aoTop: 0.95 });
    }
  }

  // --- E. 城台之上：二层重檐歇山关楼（台明 + 回廊红柱 + 格扇门窗 + 双层飞檐黛瓦顶）---
  const pavY = deckY + 0.12;
  const pW = 8.4, pD = 4.2;
  // 1) 青石台明基座
  B.prism('bluestone', 0, pavY, 0, pW + 0.70, 0.36, pD + 0.70, { aoBot: 0.72, aoTop: 0.98 });
  const floor1Y = pavY + 0.36;

  // 2) 一层殿身与回廊红柱（柱础石 + 朱漆圆柱 + 额枋斗拱带）
  B.prism('plaster', 0, floor1Y, 0, pW - 1.2, 2.55, pD - 1.1, { aoBot: 0.74, aoTop: 0.94 });
  B.prism('redlacquer', 0, floor1Y + 2.15, 0, pW - 0.15, 0.40, pD - 0.15, { aoBot: 0.72, aoTop: 0.90 }); // 承重额枋层
  const colXs = [-3.9, -1.95, 0, 1.95, 3.9];
  const colZs = [-1.85, 1.85];
  for (const cx of colXs) {
    for (const cz of colZs) {
      if (cx === 0 && cz > 0) continue; // 正门留通口
      B.cylinder('bluestone', cx, floor1Y, cz, 0.24, 0.20, 0.18, 8); // 柱础石
      B.cylinder('redlacquer', cx, floor1Y + 0.18, cz, 0.16, 0.145, 2.38, lod === 0 ? 10 : 6, { aoBot: 0.72, aoTop: 0.95 });
    }
  }
  // 一层格扇红门与木格窗
  B.prism('redlacquer', 0, floor1Y, (pD - 1.1) / 2 + 0.04, 1.65, 2.05, 0.12, { aoBot: 0.65, aoTop: 0.88 });
  for (const wx of [-2.4, 2.4]) {
    B.prism('timber', wx, floor1Y + 0.65, (pD - 1.1) / 2 + 0.04, 1.35, 1.25, 0.10, { aoBot: 0.68, aoTop: 0.90 });
  }
  // 一层外廊低矮木栏杆
  for (const sx of [-2.9, 2.9]) {
    B.prism('redlacquer', sx, floor1Y + 0.56, 1.85, 1.85, 0.10, 0.10);
    B.prism('timber', sx, floor1Y + 0.14, 1.85, 1.85, 0.42, 0.07, { aoBot: 0.72, aoTop: 0.90 });
  }

  // 3) 下檐重檐歇山飞檐瓦顶
  const roof1Y = floor1Y + 2.52;
  B.chineseRoof(0, roof1Y, 0, pW + 2.2, pD + 2.1, 1.25, {
    style: 'xieshan', steps: lod === 0 ? 6 : 3, cols: lod === 0 ? 8 : 4, lift: 0.34, cornerLift: 0.36, simpleRafters: lod > 0
  });

  // 4) 二层明楼（平坐栏杆 + 朱漆木柱 + 格扇窗 + 上檐歇山大顶）
  const floor2Y = roof1Y + 0.98;
  const p2W = 5.6, p2D = 2.8;
  B.prism('timber', 0, floor2Y, 0, p2W + 0.70, 0.24, p2D + 0.70, { aoBot: 0.62, aoTop: 0.90 }); // 平坐
  B.prism('plaster', 0, floor2Y + 0.24, 0, p2W - 0.55, 1.68, p2D - 0.55, { aoBot: 0.76, aoTop: 0.95 });
  B.prism('redlacquer', 0, floor2Y + 1.62, 0, p2W + 0.10, 0.32, p2D + 0.10, { aoBot: 0.70, aoTop: 0.92 });
  // 二层四角与前廊红柱
  for (const cx of [-2.65, -0.9, 0.9, 2.65]) {
    for (const cz of [-1.25, 1.25]) {
      B.cylinder('redlacquer', cx, floor2Y + 0.24, cz, 0.125, 0.115, 1.65, 8);
    }
  }
  // 二层正中金匾与悬挑格扇窗
  B.prism('metal', 0, floor2Y + 1.50, 1.38, 1.38, 0.42, 0.10, { aoBot: 0.85, aoTop: 1.0 });
  B.prism('timber', 0, floor2Y + 0.56, p2D / 2 - 0.22, 1.55, 0.92, 0.10);
  // 上檐歇山主屋顶（最具辨识度的雄关天际线）
  B.chineseRoof(0, floor2Y + 1.92, 0, p2W + 2.3, p2D + 2.1, 1.68, {
    style: 'xieshan', steps: lod === 0 ? 7 : 3, cols: lod === 0 ? 8 : 4, lift: 0.46, cornerLift: 0.48, simpleRafters: lod > 0
  });

  // 5) LOD0 挂檐红灯笼 & 城台旗杆
  if (lod === 0) {
    for (const lx of [-2.8, 2.8]) {
      B.cylinder('redlacquer', lx, roof1Y - 0.48, pD / 2 + 0.52, 0.17, 0.17, 0.36, 8, { tint: [1.18, 0.92, 0.82] });
      B.cylinder('metal', lx, roof1Y - 0.12, pD / 2 + 0.52, 0.04, 0.04, 0.22, 6);
    }
    // 城台一侧战旗杆（专用织物锦布材质 + 飘扬两段折面）
    B.cylinder('timber', 4.55, pavY, 2.15, 0.09, 0.06, 5.2, 8);
    B.cylinder('metal', 4.55, pavY + 5.2, 2.15, 0.14, 0.02, 0.26, 6);
    B.prism('banner_cloth', 5.05, pavY + 3.92, 2.18, 0.96, 1.04, 0.05, { ry: 0.14, uvScale: 0.9 });
    B.prism('banner_cloth', 5.82, pavY + 3.88, 2.08, 0.78, 0.94, 0.04, { ry: -0.18, uvScale: 0.9 });
  }
  return B;
}

/* ================================================================
 * 4. 样板资产 3：豫鄂陕青砖黛瓦马头墙民居 (SM_JZG_CourtyardHouse_01)
 * ================================================================ */
function buildCourtyardHouse(lod = 0) {
  const B = new AssetBuilder(`SM_JZG_CourtyardHouse_01_LOD${lod}`);
  // 整体采用 L 形非对称商住合院：主楼两层（含前挑廊 + 三叠马头墙）+ 左侧耳房 + 右前围院与青石阶

  // 1. 整体抬高青石条石台基（含 -0.35m 埋地斜坡裙边，完美贴合山地河谷坡地）
  B.prism('bluestone', 0, -0.35, -0.4, 8.6, 0.90, 5.4, { aoBot: 0.62, aoTop: 0.96 });
  // 左侧耳房台基
  B.prism('bluestone', -2.75, -0.35, 3.05, 3.1, 0.82, 3.2, { aoBot: 0.62, aoTop: 0.95 });
  // 右前小院青石铺地
  B.prism('bluestone', 1.45, -0.35, 3.05, 5.3, 0.48, 3.2, { aoBot: 0.68, aoTop: 0.94 });
  // 三级青石入口台阶
  B.prism('bluestone', 0.4, 0.08, 2.58, 2.1, 0.16, 0.56, { aoBot: 0.74, aoTop: 0.96 });
  B.prism('bluestone', 0.4, 0.24, 2.40, 2.0, 0.16, 0.44, { aoBot: 0.78, aoTop: 0.98 });
  B.prism('bluestone', 0.4, 0.40, 2.24, 1.9, 0.16, 0.34, { aoBot: 0.82, aoTop: 1.0 });

  const baseY = 0.55;

  // 2. 主楼一层（下部青砖勒脚防潮 + 上部风化暖白灰墙 + 前檐廊木柱）
  const mW = 7.4, mD = 4.4, mZ = -0.5;
  B.prism('greybrick', 0, baseY, mZ, mW, 0.92, mD, { aoBot: 0.74, aoTop: 0.92 });
  B.prism('plaster', 0, baseY + 0.92, mZ, mW - 0.04, 1.96, mD - 0.04, { aoBot: 0.86, aoTop: 0.96 });
  // 前廊 4 根老木柱 + 石柱础
  for (const cx of [-3.35, -1.10, 1.65, 3.35]) {
    B.cylinder('bluestone', cx, baseY, 2.05, 0.18, 0.15, 0.14, 8);
    B.cylinder('timber', cx, baseY + 0.14, 2.05, 0.115, 0.105, 2.74, 8);
  }
  // 一层正门双扇木门 + 门槛 + 门楣匾额 + 商铺格扇窗
  B.prism('timber', 0.35, baseY, mZ + mD / 2 + 0.03, 1.56, 2.22, 0.12, { aoBot: 0.65, aoTop: 0.88 });
  B.prism('redlacquer', 0.35, baseY + 0.08, mZ + mD / 2 + 0.07, 1.32, 2.02, 0.06, { aoBot: 0.68, aoTop: 0.88 });
  B.prism('timber', 0.35, baseY + 2.28, mZ + mD / 2 + 0.14, 1.92, 0.22, 0.26, { aoBot: 0.72, aoTop: 0.92 });
  // 东侧铺面木格花窗
  B.prism('timber', 2.42, baseY + 0.86, mZ + mD / 2 + 0.04, 1.28, 1.18, 0.10);
  B.prism('timber', -2.18, baseY + 0.86, mZ + mD / 2 + 0.04, 1.12, 1.18, 0.10);

  // 3. 主楼二层（前出木构挑廊 + 栏杆 + 三开间花格窗）
  const f2Y = baseY + 2.88;
  // 挑廊底板梁架
  B.prism('timber', 0, f2Y - 0.16, 1.95, mW + 0.10, 0.20, 0.85, { aoBot: 0.56, aoTop: 0.86 });
  B.prism('plaster', 0, f2Y, mZ, mW - 0.06, 2.15, mD - 0.06, { aoBot: 0.82, aoTop: 0.96 });
  // 二层挑廊木栏杆与檐柱
  B.prism('timber', 0, f2Y + 0.66, 2.26, mW - 0.16, 0.10, 0.10);
  B.prism('timber', 0, f2Y + 0.10, 2.26, mW - 0.16, 0.52, 0.06, { aoBot: 0.74, aoTop: 0.90 });
  for (const cx of [-3.35, -1.10, 1.65, 3.35]) {
    B.cylinder('timber', cx, f2Y, 2.26, 0.095, 0.09, 2.12, 8);
  }
  // 二层三组木格窗
  for (const wx of [-2.15, 0.35, 2.45]) {
    B.prism('timber', wx, f2Y + 0.45, mZ + mD / 2 + 0.04, 1.38, 1.12, 0.10, { aoBot: 0.70, aoTop: 0.90 });
  }
  // 背面高窗（保证四面都有完整建筑逻辑，绝不留“大白板背面”）
  for (const wx of [-2.1, 0.2, 2.2]) {
    B.prism('timber', wx, f2Y + 0.62, mZ - mD / 2 - 0.04, 0.92, 0.82, 0.10);
  }

  // 4. 主楼曲面黛瓦硬山屋顶（收于两侧三叠马头墙之内，完全符合真实硬山封火山墙构造，绝不穿出山墙！）
  B.chineseRoof(0, f2Y + 2.12, mZ + 0.35, mW - 0.04, mD + 1.55, 1.65, {
    style: 'gable', steps: lod === 0 ? 6 : 3, cols: lod === 0 ? 7 : 4, lift: 0.30, cornerLift: 0.14, simpleRafters: lod > 0
  });
  B.horseHeadWall(-mW / 2 - 0.10, baseY, mZ + 0.18, mD + 1.12, 4.95, 0, 3);
  B.horseHeadWall(mW / 2 + 0.10, baseY, mZ + 0.18, mD + 1.12, 4.95, 0, 3);

  // 5. 左侧单层耳房（屋面同样严密收于耳房马头墙之内）
  const wY = 0.47;
  B.prism('greybrick', -2.75, wY, 3.05, 2.75, 0.75, 2.85, { aoBot: 0.72, aoTop: 0.92 });
  B.prism('plaster', -2.75, wY + 0.75, 3.05, 2.72, 1.62, 2.82, { aoBot: 0.85, aoTop: 0.96 });
  B.prism('timber', -1.38, wY + 0.15, 3.05, 0.10, 1.85, 0.98); // 面向小院的侧门
  B.chineseRoof(-2.75, wY + 2.36, 3.05, 2.78, 3.25, 0.95, {
    style: 'gable', ry: Math.PI / 2, steps: lod === 0 ? 5 : 3, cols: 5, lift: 0.20, cornerLift: 0.08, simpleRafters: lod > 0
  });
  B.horseHeadWall(-2.75, wY, 4.48, 2.95, 2.38, Math.PI / 2, 2);

  // 6. 右前院墙与瓦顶院门
  const wallY = 0.13;
  // 东侧院墙
  B.prism('greybrick', 4.02, wallY, 3.05, 0.32, 0.55, 3.25);
  B.prism('plaster', 4.02, wallY + 0.55, 3.05, 0.30, 1.45, 3.25);
  B.prism('claytile', 4.02, wallY + 2.00, 3.05, 0.54, 0.14, 3.38, { wTop: 0.28 });
  // 南侧院墙（中间留院门）
  B.prism('plaster', -0.45, wallY, 4.54, 1.65, 1.95, 0.30);
  B.prism('claytile', -0.45, wallY + 1.95, 4.54, 1.75, 0.14, 0.52, { dTop: 0.26 });
  B.prism('plaster', 3.12, wallY, 4.54, 1.95, 1.95, 0.30);
  B.prism('claytile', 3.12, wallY + 1.95, 4.54, 2.05, 0.14, 0.52, { dTop: 0.26 });
  // 院门小瓦罩与朱木门扉
  B.prism('timber', 1.25, wallY, 4.54, 1.78, 2.38, 0.36);
  B.prism('redlacquer', 1.25, wallY + 0.04, 4.54, 1.38, 2.15, 0.14);
  B.chineseRoof(1.25, wallY + 2.38, 4.54, 2.38, 1.15, 0.52, { style: 'gable', steps: 3, cols: 4, lift: 0.12, cornerLift: 0.08, simpleRafters: true });

  // 7. LOD0 生活化叙事细节（门前红灯笼 + 石水缸 + 墙边柴垛，克制且有功能逻辑）
  if (lod === 0) {
    for (const lx of [-0.65, 1.35]) {
      B.cylinder('redlacquer', lx, baseY + 2.18, 2.05, 0.14, 0.14, 0.28, 8, { tint: [1.18, 0.90, 0.80] });
    }
    // 院角石水缸
    B.cylinder('bluestone', 3.38, wallY + 0.02, 2.35, 0.28, 0.36, 0.62, 10, { tint: [0.80, 0.78, 0.74] });
    // 阶下整齐柴垛
    for (let r = 0; r < 2; r++) {
      for (let k = 0; k < 3 - r; k++) {
        B.beam('timber', -0.95 + k * 0.22 + r * 0.11, wallY + 0.10 + r * 0.18, 2.65, 0.16, 0.16, 0.78, 0, 0.08, 0, { ao: 0.78 });
      }
    }
  }
  return B;
}

/* ================================================================
 * 5. 样板资产 4：秦岭山地河谷地形样板 (SM_JZG_QinlingTerrain_64m)
 *    遵循 blender-environment-kits：脊线山脉 + 33° 热侵蚀 + 河谷梯田 + 丹江河道 + 建筑平地
 * ================================================================ */
function buildQinlingTerrain() {
  const size = 64.0;
  const res = 128; // 129x129 顶点 = 32,768 三角面
  const N = res + 1;
  const hs = new Float32Array(N * N);

  function ridged(u, v) {
    let sum = 0, amp = 0.55, freq = 1.6, weight = 1.0;
    for (let o = 0; o < 5; o++) {
      let n = TEX.fbmTile(u * freq * 0.35 + 0.17, v * freq * 0.35 + 0.29, 4, 2, 811 + o * 53);
      let r = 1.0 - Math.abs(n * 2 - 1);
      r = r * r * weight;
      weight = TEX.clamp(r * 1.6, 0.2, 1.0);
      sum += r * amp;
      amp *= 0.48;
      freq *= 2.05;
    }
    return sum;
  }

  // 河道中心线（沿南侧蜿蜒穿过河谷）
  const riverCenterZ = (wx) => 18.5 + Math.sin(wx * 0.085 + 0.4) * 4.2;

  // 1) 初始山脊与河谷高度场
  for (let j = 0; j < N; j++) {
    const v = j / res;
    const wz = (v - 0.5) * size;
    for (let i = 0; i < N; i++) {
      const u = i / res;
      const wx = (u - 0.5) * size;

      // 北西秦岭主峰 + 东北余脉，向丹江河谷倾斜
      const northRise = TEX.smoothstep(6.0, -32.0, wz);
      const westRise = TEX.smoothstep(10.0, -32.0, wx);
      const eastSpur = TEX.smoothstep(-4.0, 32.0, wx) * TEX.smoothstep(10.0, -24.0, wz) * 0.65;
      const mountainMask = TEX.clamp(Math.max(northRise * 0.95, westRise * 0.72, eastSpur), 0, 1);

      const ridge = ridged(u, v);
      let elev = 1.4 + mountainMask * (5.5 + ridge * 16.5) + (1 - mountainMask) * (ridge * 2.2);

      // 河谷阳坡轻微梯田阶地（海拔 2.0~6.2m 区域）
      if (elev > 1.8 && elev < 6.4 && mountainMask < 0.52) {
        const stepH = 0.85;
        const t = elev / stepH;
        const ti = Math.floor(t);
        const tf = t - ti;
        const stepped = (ti + TEX.smoothstep(0.18, 0.82, tf)) * stepH;
        elev = TEX.lerp(elev, stepped, 0.48);
      }

      // 雕刻丹江河道（柔和自然的河滩护坡，消除垂直切崖感）
      const rd = Math.abs(wz - riverCenterZ(wx)) - 4.2;
      if (rd < 0) {
        elev = -2.1 + Math.max(0, (rd + 4.2) / 4.2) * 0.7;
      } else if (rd < 9.5) {
        const k = TEX.smoothstep(0, 9.5, rd);
        elev = TEX.lerp(-1.4, elev, k);
      }

      hs[j * N + i] = elev;
    }
  }

  // 2) 30 轮热侵蚀（talus 33°），形成真实山麓碎石坡与自然冲沟
  const cellM = size / res;
  const talus = Math.tan((33 * Math.PI) / 180) * cellM;
  const next = new Float32Array(N * N);
  for (let iter = 0; iter < 28; iter++) {
    next.set(hs);
    for (let j = 1; j < N - 1; j++) {
      for (let i = 1; i < N - 1; i++) {
        const idx = j * N + i;
        const h0 = hs[idx];
        const nbrs = [idx - 1, idx + 1, idx - N, idx + N];
        let maxDiff = 0, maxIdx = -1;
        for (const ni of nbrs) {
          const d = h0 - hs[ni];
          if (d > maxDiff) { maxDiff = d; maxIdx = ni; }
        }
        if (maxDiff > talus && maxIdx >= 0) {
          const move = (maxDiff - talus) * 0.35;
          next[idx] -= move;
          next[maxIdx] += move;
        }
      }
    }
    hs.set(next);
  }

  // 3) Smoothstep 压平一处河谷关隘建筑台地（x ∈ [-14, +14], z ∈ [-4, +9], 海拔 2.45m）
  //    用于游戏实战镜头将城门、城墙与民居无缝落座于此！
  const padY = 2.45;
  for (let j = 0; j < N; j++) {
    const wz = (j / res - 0.5) * size;
    for (let i = 0; i < N; i++) {
      const wx = (i / res - 0.5) * size;
      const dx = Math.max(0, Math.abs(wx) - 12.5);
      const dz = Math.max(0, Math.abs(wz - 2.2) - 5.2);
      const dist = Math.hypot(dx, dz);
      if (dist < 7.5) {
        const w = 1 - TEX.smoothstep(0, 7.5, dist);
        hs[j * N + i] = TEX.lerp(hs[j * N + i], padY, w);
      }
    }
  }

  // 采样函数（供 1024² PBR 贴图烘焙与植被散布共用）
  function sampleAtUV(u, v) {
    const fx = TEX.clamp(u * res, 0, res - 0.001);
    const fy = TEX.clamp(v * res, 0, res - 0.001);
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const h00 = hs[y0 * N + x0], h10 = hs[y0 * N + x0 + 1];
    const h01 = hs[(y0 + 1) * N + x0], h11 = hs[(y0 + 1) * N + x0 + 1];
    const elev = (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
    const xL = Math.max(0, x0 - 1), xR = Math.min(res, x0 + 1);
    const yD = Math.max(0, y0 - 1), yU = Math.min(res, y0 + 1);
    const dhdx = (hs[y0 * N + xR] - hs[y0 * N + xL]) / ((xR - xL) * cellM);
    const dhdz = (hs[yU * N + x0] - hs[yD * N + x0]) / ((yU - yD) * cellM);
    const slopeDeg = (Math.atan(Math.hypot(dhdx, dhdz)) * 180) / Math.PI;
    const wx = (u - 0.5) * size, wz = (v - 0.5) * size;
    const riverDist = Math.abs(wz - riverCenterZ(wx)) - 4.4;
    // 穿过城门的古商道遮罩（从北关向南下河滩渡口）
    const roadDist = Math.abs(wx - Math.sin(wz * 0.09) * 2.2);
    const roadMask = (1 - TEX.smoothstep(1.3, 2.8, roadDist)) * TEX.smoothstep(-1.0, 0.5, riverDist) * (1 - TEX.smoothstep(12, 22, slopeDeg));
    const terraceFrac = ((elev / 0.85) % 1 + 1) % 1;
    const terraceEdge = (elev > 1.8 && elev < 6.4 && slopeDeg > 10 && slopeDeg < 28)
      ? (1 - TEX.smoothstep(0.0, 0.16, Math.min(terraceFrac, 1 - terraceFrac))) : 0;
    return { elev, slopeDeg, riverDist, terraceEdge, roadMask };
  }

  // 4) 烘焙 512×512 秦岭地表 PBR 贴图组（Web 预算最优，单资产 < 1.5MB）
  const terrainTex = TEX.genTerrainSplat(512, sampleAtUV);

  // 5) 构建地形网格（含计算平滑顶点法线与低洼河谷微 AO）
  const B = new AssetBuilder('SM_JZG_QinlingTerrain_64m');
  const bucket = B._bucket('terrain');
  const pos = bucket.pos, nor = bucket.nor, uv = bucket.uv, col = bucket.col;
  const indices = [];

  for (let j = 0; j < N; j++) {
    const v = j / res;
    const wz = (v - 0.5) * size;
    for (let i = 0; i < N; i++) {
      const u = i / res;
      const wx = (u - 0.5) * size;
      const y = hs[j * N + i];
      pos.push(wx, y, wz);
      uv.push(u, v);

      const xL = Math.max(0, i - 1), xR = Math.min(res, i + 1);
      const yD = Math.max(0, j - 1), yU = Math.min(res, j + 1);
      const dhdx = (hs[j * N + xR] - hs[j * N + xL]) / ((xR - xL) * cellM);
      const dhdz = (hs[yU * N + i] - hs[yD * N + i]) / ((yU - yD) * cellM);
      const inv = 1 / Math.hypot(-dhdx, 1, -dhdz);
      nor.push(-dhdx * inv, inv, -dhdz * inv);

      // 简易谷底微环境遮蔽
      const avgNbr = (hs[j * N + xL] + hs[j * N + xR] + hs[yD * N + i] + hs[yU * N + i]) * 0.25;
      const concavity = TEX.clamp((avgNbr - y) * 0.5, 0, 0.25);
      const ao = 1.0 - concavity;
      col.push(ao, ao, ao);
    }
  }
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  bucket.indices = indices;

  // 6) 生成泊松散布点位（松树 & 灰岩块，供 Three.js InstancedMesh 1 Draw Call 渲染）
  const treeInstances = [];
  const rockInstances = [];
  for (let k = 0; k < 1400; k++) {
    const u = TEX.hash2(k, 1, 901), v = TEX.hash2(k, 2, 907);
    const wx = (u - 0.5) * (size - 4), wz = (v - 0.5) * (size - 4);
    // 避开中间城池建筑台地
    if (Math.abs(wx) < 16.5 && wz > -7.5 && wz < 10.5) continue;
    const s = sampleAtUV(u, v);
    if (s.riverDist < 1.8 || s.roadMask > 0.25) continue;
    if (s.slopeDeg < 29 && s.elev > 1.2 && s.elev < 15.5) {
      // 泊松最小间距检查（2.6m）
      if (!treeInstances.some(p => Math.hypot(p.x - wx, p.z - wz) < 2.6)) {
        treeInstances.push({
          x: +wx.toFixed(2), y: +(s.elev - 0.15).toFixed(2), z: +wz.toFixed(2),
          ry: +(TEX.hash2(k, 3, 919) * Math.PI * 2).toFixed(2),
          sc: +(0.75 + TEX.hash2(k, 4, 929) * 0.72).toFixed(2)
        });
      }
    } else if (s.slopeDeg >= 24 && s.slopeDeg <= 62 && s.elev > 0.2) {
      if (!rockInstances.some(p => Math.hypot(p.x - wx, p.z - wz) < 2.8)) {
        rockInstances.push({
          x: +wx.toFixed(2), y: +(s.elev - 0.20).toFixed(2), z: +wz.toFixed(2),
          ry: +(TEX.hash2(k, 5, 941) * Math.PI * 2).toFixed(2),
          sc: +(0.65 + TEX.hash2(k, 6, 953) * 1.15).toFixed(2)
        });
      }
    }
  }

  return { builder: B, terrainTex, padY, treeInstances, rockInstances };
}

/* 配套植被与山石实例资产（专用松针冠 & 原岩材质，绝不借用砖石贴图！） */
function buildQinlingPine() {
  const B = new AssetBuilder('SM_JZG_QinlingPine');
  // 微曲老松干
  B.cylinder('timber', 0, -0.25, 0, 0.28, 0.16, 2.1, 7, { aoBot: 0.62, aoTop: 0.90 });
  B.cylinder('timber', 0.08, 1.75, -0.05, 0.16, 0.08, 1.8, 6, { aoBot: 0.78, aoTop: 0.95 });
  // 5 层丰满错落秦岭老松冠（专用 pine_foliage 针叶 PBR 贴图，含底部斜收立体体积）
  const tiers = [
    { x: 0.0, y: 1.55, z: 0.0, r: 2.15, h: 1.45, t: [0.88, 0.94, 0.86] },
    { x: 0.32, y: 2.35, z: -0.18, r: 1.85, h: 1.32, t: [0.94, 1.00, 0.92] },
    { x: -0.22, y: 3.10, z: 0.22, r: 1.50, h: 1.22, t: [0.98, 1.04, 0.95] },
    { x: 0.14, y: 3.85, z: -0.10, r: 1.08, h: 1.05, t: [1.02, 1.08, 0.98] },
    { x: 0.0, y: 4.55, z: 0.0, r: 0.64, h: 0.85, t: [1.06, 1.12, 1.02] }
  ];
  tiers.forEach(tr => {
    B.cylinder('pine_foliage', tr.x, tr.y, tr.z, tr.r, 0.14, tr.h, 8, { aoBot: 0.62, aoTop: 1.0, tint: tr.t });
    B.cylinder('pine_foliage', tr.x, tr.y - 0.28, tr.z, tr.r * 0.55, tr.r, 0.28, 8, { aoBot: 0.45, aoTop: 0.65, tint: tr.t, noCapTop: true });
  });
  return B;
}

function buildLimestoneRock() {
  const B = new AssetBuilder('SM_JZG_LimestoneRock');
  // 多面切角天然秦岭灰岩巨砾（专用 raw_rock 原岩 PBR 贴图，零砖缝）
  B.cylinder('raw_rock', 0, -0.20, 0, 1.65, 1.05, 0.82, 7, { aoBot: 0.56, aoTop: 0.96 });
  B.cylinder('raw_rock', 0.15, 0.55, -0.08, 1.08, 0.45, 0.58, 6, { aoBot: 0.78, aoTop: 1.0 });
  B.cylinder('raw_rock', 0.78, -0.18, 0.42, 0.95, 0.48, 0.65, 6, { aoBot: 0.58, aoTop: 0.94, tint: [0.92, 0.94, 0.90] });
  B.cylinder('raw_rock', -0.72, -0.15, -0.35, 0.82, 0.36, 0.52, 5, { aoBot: 0.60, aoTop: 0.94, tint: [0.95, 0.95, 0.92] });
  return B;
}

/* ================================================================
 * 扩展多样化 PBR 建筑套件（消除建筑单一感，沿真实路网成片生长）
 * ================================================================ */

/* 5. 古街临街二层商铺楼（下层铺面柜台 + 挑檐匾额 + 上层花窗外廊 + 歇山青瓦顶） */
function buildShopRow() {
  const B = new AssetBuilder('SM_JZG_ShopRow_01');
  B.prism('bluestone', 0, -0.35, 0, 7.6, 0.75, 5.2, { aoBot: 0.62, aoTop: 0.95 });
  const y0 = 0.40;
  // 一层商铺青砖侧墙 + 敞开木构铺面与柜台
  B.prism('greybrick', 0, y0, -0.35, 7.2, 2.75, 4.2, { aoBot: 0.74, aoTop: 0.94 });
  B.prism('timber', 0, y0, 1.82, 6.4, 2.55, 0.20, { aoBot: 0.66, aoTop: 0.88 });
  B.prism('redlacquer', 0, y0 + 0.04, 1.94, 2.2, 2.15, 0.10); // 中间朱漆铺门
  for (const cx of [-3.35, -1.35, 1.35, 3.35]) {
    B.cylinder('redlacquer', cx, y0, 2.25, 0.12, 0.11, 2.72, 8);
  }
  // 临街挑檐雨棚与金字牌匾
  B.chineseRoof(0, y0 + 2.55, 2.05, 7.5, 1.55, 0.48, { style: 'gable', steps: 3, cols: 5, lift: 0.12, cornerLift: 0.08, simpleRafters: true });
  B.prism('metal', 0, y0 + 2.22, 2.38, 1.85, 0.46, 0.08);
  // 二层暖白灰墙 + 木格窗 + 挑廊栏杆
  const y2 = y0 + 2.75;
  B.prism('plaster', 0, y2, -0.25, 7.0, 2.35, 4.1, { aoBot: 0.80, aoTop: 0.96 });
  B.prism('timber', 0, y2 + 0.56, 2.15, 6.9, 0.10, 0.10);
  B.prism('timber', 0, y2 + 0.08, 2.15, 6.9, 0.46, 0.06);
  for (const wx of [-2.2, 0, 2.2]) {
    B.prism('timber', wx, y2 + 0.42, 1.82, 1.45, 1.25, 0.10);
  }
  B.chineseRoof(0, y2 + 2.32, -0.10, 7.8, 5.5, 1.68, { style: 'xieshan', steps: 5, cols: 6, lift: 0.30, cornerLift: 0.28, simpleRafters: true });
  // 门前红灯笼与招牌幌子
  for (const lx of [-2.4, 2.4]) B.cylinder('redlacquer', lx, y0 + 1.95, 2.35, 0.14, 0.14, 0.30, 8, { tint: [1.18, 0.90, 0.80] });
  return B;
}

/* 6. 单层青瓦农舍小院（乡道/村落沿线最常见的质朴民居，与两层大宅形成高低错落） */
function buildCottage() {
  const B = new AssetBuilder('SM_JZG_Cottage_01');
  B.prism('bluestone', 0, -0.35, 0, 7.4, 0.68, 6.2, { aoBot: 0.62, aoTop: 0.94 });
  const y0 = 0.33;
  // 主屋（低矮质朴青砖勒脚 + 暖灰墙 + 宽大青瓦悬山顶）
  B.prism('greybrick', 0, y0, -0.85, 6.6, 0.82, 3.8, { aoBot: 0.72, aoTop: 0.92 });
  B.prism('plaster', 0, y0 + 0.82, -0.85, 6.56, 1.88, 3.76, { aoBot: 0.84, aoTop: 0.96 });
  B.prism('timber', 0, y0, 1.06, 1.35, 2.08, 0.12);
  for (const wx of [-2.05, 2.05]) B.prism('timber', wx, y0 + 0.85, 1.06, 1.15, 0.98, 0.10);
  B.chineseRoof(0, y0 + 2.68, -0.85, 7.4, 4.9, 1.52, { style: 'gable', steps: 4, cols: 5, lift: 0.22, cornerLift: 0.14, simpleRafters: true });
  // 侧边木构柴棚 + 矮石院墙
  B.prism('timber', -2.6, y0, 2.15, 1.9, 1.65, 1.65, { aoBot: 0.70, aoTop: 0.90 });
  B.chineseRoof(-2.6, y0 + 1.65, 2.15, 2.35, 2.05, 0.55, { style: 'gable', steps: 3, cols: 3, lift: 0.08, cornerLift: 0.04, simpleRafters: true });
  B.prism('greybrick', 1.65, y0, 2.85, 3.8, 1.15, 0.28);
  B.prism('claytile', 1.65, y0 + 1.15, 2.85, 3.9, 0.14, 0.46, { dTop: 0.22 });
  B.prism('greybrick', 3.45, y0, 1.15, 0.28, 1.15, 3.4);
  B.prism('claytile', 3.45, y0 + 1.15, 1.15, 0.46, 0.14, 3.5, { wTop: 0.22 });
  return B;
}

/* 7. 高大屯粮官仓（青石防潮台基 + 双座圆顶气楼粮仓 + 储粮仓房） */
function buildGranary() {
  const B = new AssetBuilder('SM_JZG_Granary_01');
  B.prism('bluestone', 0, -0.35, 0, 10.6, 0.85, 7.8, { aoBot: 0.62, aoTop: 0.96 });
  const y0 = 0.50;
  // 双座圆筒青砖灰泥大粮仓（带顶部透气气楼）
  for (const gx of [-2.45, 1.15]) {
    B.cylinder('greybrick', gx, y0, -1.15, 1.68, 1.65, 0.95, 12, { aoBot: 0.72, aoTop: 0.92 });
    B.cylinder('plaster', gx, y0 + 0.95, -1.15, 1.64, 1.58, 2.25, 12, { aoBot: 0.84, aoTop: 0.96 });
    B.cylinder('claytile', gx, y0 + 3.20, -1.15, 2.02, 0.34, 1.48, 12, { aoBot: 0.70, aoTop: 1.0 });
    B.cylinder('timber', gx, y0 + 4.60, -1.15, 0.46, 0.46, 0.42, 8);
    B.cylinder('claytile', gx, y0 + 5.02, -1.15, 0.68, 0.04, 0.46, 8);
  }
  // 东侧看守仓房与卸粮木棚
  B.prism('greybrick', 3.65, y0, 1.45, 2.6, 2.35, 3.6);
  B.chineseRoof(3.65, y0 + 2.35, 1.45, 3.2, 4.2, 1.05, { style: 'gable', ry: Math.PI / 2, steps: 3, cols: 4, lift: 0.16, cornerLift: 0.08, simpleRafters: true });
  // 矮石围墙与敞口大门
  B.prism('greybrick', -2.4, y0, 3.55, 5.2, 1.25, 0.32);
  B.prism('claytile', -2.4, y0 + 1.25, 3.55, 5.3, 0.14, 0.50, { dTop: 0.24 });
  return B;
}

/* 8. 三层木石敌楼/烽火望塔（收分青石墩台 + 悬挑木构箭楼 + 四角飞檐顶，用于桥头/路口/山隘） */
function buildWatchtower() {
  const B = new AssetBuilder('SM_JZG_Watchtower_01');
  B.prism('bluestone', 0, -0.35, 0, 5.2, 1.45, 5.2, { wTop: 4.8, dTop: 4.8, aoBot: 0.60, aoTop: 0.92 });
  B.prism('greybrick', 0, 1.10, 0, 4.75, 3.45, 4.75, { wTop: 3.95, dTop: 3.95, aoBot: 0.76, aoTop: 0.96 });
  B.prism('bluestone', 0, 4.45, 0, 4.35, 0.22, 4.35, { aoBot: 0.70, aoTop: 1.0 });
  // 木构二层悬挑箭楼
  const y2 = 4.67;
  B.prism('timber', 0, y2, 0, 4.55, 0.24, 4.55, { aoBot: 0.62, aoTop: 0.90 });
  B.prism('plaster', 0, y2 + 0.24, 0, 3.55, 2.25, 3.55, { aoBot: 0.78, aoTop: 0.95 });
  for (const cx of [-2.0, 2.0]) for (const cz of [-2.0, 2.0]) {
    B.cylinder('redlacquer', cx, y2 + 0.24, cz, 0.14, 0.13, 2.25, 8);
  }
  B.prism('redlacquer', 0, y2 + 2.15, 0, 4.35, 0.34, 4.35);
  B.prism('timber', 0, y2 + 0.85, 1.80, 1.45, 0.95, 0.10);
  B.prism('timber', 0, y2 + 0.85, -1.80, 1.45, 0.95, 0.10);
  B.chineseRoof(0, y2 + 2.48, 0, 6.2, 6.2, 1.75, { style: 'xieshan', steps: 5, cols: 6, lift: 0.38, cornerLift: 0.42, simpleRafters: true });
  return B;
}

/* 9. 精修 PBR 军营大寨（原木尖桩寨墙 + 双望楼 + 中军锦布大帐 + 行军营帐，彻底告别塑料发白！） */
function buildPbrCamp() {
  const B = new AssetBuilder('SM_JZG_CampCompound_01');
  const R = 5.4;
  B.prism('bluestone', 0, -0.35, 0, R * 2 + 1.4, 0.45, R * 2 + 1.4, { aoBot: 0.62, aoTop: 0.85, tint: [0.85, 0.80, 0.70] });
  // 原木尖桩寨墙
  for (let i = -5; i <= 5; i++) {
    const p = i * 1.02;
    B.cylinder('timber', p, 0.08, -R, 0.20, 0.06, 1.95, 6);
    B.cylinder('timber', -R, 0.08, p, 0.20, 0.06, 1.95, 6);
    B.cylinder('timber', R, 0.08, p, 0.20, 0.06, 1.95, 6);
    if (Math.abs(i) > 1) B.cylinder('timber', p, 0.08, R, 0.20, 0.06, 1.95, 6);
  }
  // 营门木构双望楼
  B.prism('timber', 0, 2.35, R, 3.8, 0.32, 0.32);
  for (const wx of [-2.05, 2.05]) {
    B.prism('timber', wx, 0.08, R, 1.45, 3.15, 1.45, { aoBot: 0.70, aoTop: 0.92 });
    B.chineseRoof(wx, 3.22, R, 2.45, 2.45, 0.88, { style: 'xieshan', steps: 3, cols: 4, lift: 0.16, cornerLift: 0.16, simpleRafters: true });
  }
  // 居中八角中军大帐（布艺锦顶 + 暖灰帆布帐身）
  B.cylinder('plaster', 0, 0.10, -0.65, 2.45, 2.25, 1.65, 8, { aoBot: 0.74, aoTop: 0.94, tint: [0.96, 0.93, 0.86] });
  B.cylinder('banner_cloth', 0, 1.75, -0.65, 2.75, 0.16, 1.85, 8, { aoBot: 0.78, aoTop: 1.0 });
  B.cylinder('metal', 0, 3.55, -0.65, 0.24, 0.04, 0.45, 6);
  // 四顶行军副帐
  [[-3.2, -3.0, 0.2], [3.2, -3.0, -0.2], [-3.2, 2.2, 1.4], [3.2, 2.2, -1.4]].forEach(([tx, tz, tr]) => {
    B.prism('plaster', tx, 0.10, tz, 1.85, 1.02, 2.25, { ry: tr, tint: [0.94, 0.91, 0.84] });
    B.chineseRoof(tx, 1.12, tz, 2.15, 2.45, 0.92, { style: 'gable', ry: tr, steps: 3, cols: 3, lift: 0.08, cornerLift: 0.04, simpleRafters: true });
  });
  // 中军帅旗
  B.cylinder('timber', 2.05, 0.10, -2.65, 0.11, 0.07, 6.2, 7);
  B.cylinder('metal', 2.05, 6.30, -2.65, 0.16, 0.03, 0.28, 6);
  B.prism('banner_cloth', 3.05, 4.75, -2.65, 1.85, 1.25, 0.06, { ry: 0.10, uvScale: 0.8 });
  return B;
}

/* ================================================================
 * 6. 标准 PBR glTF 2.0 (.glb) 打包器（内嵌 PNG BaseColor / Normal / ORM）
 *    + 自动化 Asset QA 门禁
 * ================================================================ */
function exportPbrGlb(builder, materialSets, outPath) {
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

  const bufferViews = [];
  const accessors = [];
  const images = [];
  const textures = [];
  const materials = [];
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

  const primitives = [];
  let totalVerts = 0, totalTris = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let nanCount = 0;

  for (const [matName, data] of builder.prims.entries()) {
    if (!data.pos.length) continue;
    let matIdx = matIndexByName.get(matName);
    if (matIdx == null) {
      const mSet = materialSets[matName];
      const bcTex = addImageTex(mSet.baseColorPng, `${matName}_bc`);
      const norTex = addImageTex(mSet.normalPng, `${matName}_nor`);
      const ormTex = addImageTex(mSet.ormPng, `${matName}_orm`);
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

    const posArr = new Float32Array(data.pos);
    const norArr = new Float32Array(data.nor);
    const uvArr = new Float32Array(data.uv);
    const colArr = new Float32Array(data.col);
    const vCount = posArr.length / 3;
    totalVerts += vCount;

    let pMinX = Infinity, pMinY = Infinity, pMinZ = Infinity;
    let pMaxX = -Infinity, pMaxY = -Infinity, pMaxZ = -Infinity;
    for (let i = 0; i < posArr.length; i += 3) {
      const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) nanCount++;
      if (x < pMinX) pMinX = x; if (y < pMinY) pMinY = y; if (z < pMinZ) pMinZ = z;
      if (x > pMaxX) pMaxX = x; if (y > pMaxY) pMaxY = y; if (z > pMaxZ) pMaxZ = z;
    }
    if (pMinX < minX) minX = pMinX; if (pMinY < minY) minY = pMinY; if (pMinZ < minZ) minZ = pMinZ;
    if (pMaxX > maxX) maxX = pMaxX; if (pMaxY > maxY) maxY = pMaxY; if (pMaxZ > maxZ) maxZ = pMaxZ;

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

    const prim = {
      attributes: { POSITION: accPos, NORMAL: accNor, TEXCOORD_0: accUv, COLOR_0: accCol },
      material: matIdx,
      mode: 4
    };
    if (data.indices && data.indices.length) {
      const idxArr = new Uint32Array(data.indices);
      const bvIdx = addBufferView(Buffer.from(idxArr.buffer, idxArr.byteOffset, idxArr.byteLength), 34963);
      const accIdx = accessors.length;
      accessors.push({ bufferView: bvIdx, componentType: 5125, count: idxArr.length, type: 'SCALAR' });
      prim.indices = accIdx;
      totalTris += Math.floor(idxArr.length / 3);
    } else {
      totalTris += Math.floor(vCount / 3);
    }
    primitives.push(prim);
  }

  const binBuf = Buffer.concat(binParts);
  const gltf = {
    asset: { version: '2.0', generator: 'Jingziguan V3 Art Lab PBR Exporter' },
    scene: 0,
    scenes: [{ name: builder.name, nodes: [0] }],
    nodes: [{ name: builder.name, mesh: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images,
    textures,
    materials,
    meshes: [{ name: builder.name, primitives }],
    buffers: [{ byteLength: binBuf.length }],
    bufferViews,
    accessors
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
  const qaIssues = [];
  if (nanCount > 0) qaIssues.push(`nan_verts=${nanCount}`);
  if (minY > 0.05) qaIssues.push(`floating_ground_y=${minY.toFixed(2)}`);

  return {
    name: builder.name,
    file: path.basename(outPath),
    bytes: glb.length,
    kb: +(glb.length / 1024).toFixed(1),
    vertices: totalVerts,
    triangles: totalTris,
    materials: materials.length,
    dimsM: dims,
    minY: +minY.toFixed(2),
    pass: qaIssues.length === 0,
    issues: qaIssues
  };
}

/* ================================================================
 * 7. 主执行流程：生成 PBR 贴图 -> 导出 4 大样板(含 LOD) + 生态实例 -> 输出 QA 报告
 * ================================================================ */
console.log('1) Generating measured PBR texture sets...');
const matSets = TEX.generateAllMaterialSets();
const texReport = [];
for (const key of Object.keys(matSets)) {
  const m = matSets[key];
  fs.writeFileSync(path.join(TEX_OUT_DIR, `${m.name}_basecolor.png`), m.baseColorPng);
  fs.writeFileSync(path.join(TEX_OUT_DIR, `${m.name}_normal.png`), m.normalPng);
  fs.writeFileSync(path.join(TEX_OUT_DIR, `${m.name}_orm.png`), m.ormPng);
  texReport.push(m.qa);
}

console.log('2) Building & exporting benchmark PBR GLB assets...');
const terrainData = buildQinlingTerrain();
const allMatSets = Object.assign({}, matSets, { terrain: terrainData.terrainTex });
fs.writeFileSync(path.join(TEX_OUT_DIR, 'qinling_terrain_basecolor.png'), terrainData.terrainTex.baseColorPng);
fs.writeFileSync(path.join(TEX_OUT_DIR, 'qinling_terrain_normal.png'), terrainData.terrainTex.normalPng);
fs.writeFileSync(path.join(TEX_OUT_DIR, 'qinling_terrain_orm.png'), terrainData.terrainTex.ormPng);
texReport.push(terrainData.terrainTex.qa);

const jobs = [
  { b: buildCityGate(0), file: 'SM_JZG_CityGate_01_LOD0.glb' },
  { b: buildCityGate(1), file: 'SM_JZG_CityGate_01_LOD1.glb' },
  { b: buildCourtyardHouse(0), file: 'SM_JZG_CourtyardHouse_01_LOD0.glb' },
  { b: buildCourtyardHouse(1), file: 'SM_JZG_CourtyardHouse_01_LOD1.glb' },
  { b: buildCityWall(0), file: 'SM_JZG_CityWall_8m_LOD0.glb' },
  { b: buildCityWall(1), file: 'SM_JZG_CityWall_8m_LOD1.glb' },
  { b: terrainData.builder, file: 'SM_JZG_QinlingTerrain_64m_LOD0.glb' },
  { b: buildQinlingPine(), file: 'SM_JZG_QinlingPine.glb' },
  { b: buildLimestoneRock(), file: 'SM_JZG_LimestoneRock.glb' },
  { b: buildShopRow(), file: 'SM_JZG_ShopRow_01.glb' },
  { b: buildCottage(), file: 'SM_JZG_Cottage_01.glb' },
  { b: buildGranary(), file: 'SM_JZG_Granary_01.glb' },
  { b: buildWatchtower(), file: 'SM_JZG_Watchtower_01.glb' },
  { b: buildPbrCamp(), file: 'SM_JZG_CampCompound_01.glb' }
];

const assetReport = jobs.map(j => exportPbrGlb(j.b, allMatSets, path.join(OUT_DIR, j.file)));

const scatterPath = path.join(OUT_DIR, 'terrain-scatter.json');
fs.writeFileSync(scatterPath, JSON.stringify({
  padY: terrainData.padY,
  trees: terrainData.treeInstances,
  rocks: terrainData.rockInstances
}, null, 2), 'utf8');

const qaReport = {
  generatedAt: new Date().toISOString(),
  pbrTextures: texReport,
  assets: assetReport,
  scatter: { trees: terrainData.treeInstances.length, rocks: terrainData.rockInstances.length }
};
fs.writeFileSync(path.join(OUT_DIR, 'qa-report.json'), JSON.stringify(qaReport, null, 2), 'utf8');

console.log('\n=== PBR TEXTURE QA ===');
texReport.forEach(t => console.log(`  [${t.pass ? 'PASS' : 'FAIL'}] ${t.name.padEnd(16)} ${t.size}  lum=${t.albedoLum}  rough=${t.roughMean}±${t.roughStd}  norB=${t.normalBlue}`));

console.log('\n=== GLB ASSET QA ===');
assetReport.forEach(a => console.log(`  [${a.pass ? 'PASS' : 'FAIL'}] ${a.file.padEnd(36)} ${String(a.triangles).padStart(6)} tris  ${String(a.kb).padStart(7)} KB  mats=${a.materials}  dims=${a.dimsM.join('x')}m  minY=${a.minY}`));
console.log(`  Scatter instances: ${terrainData.treeInstances.length} pines, ${terrainData.rockInstances.length} rocks`);
