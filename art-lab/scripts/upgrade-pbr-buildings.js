'use strict';

/* Jingziguan V3 — 全量非 PBR 建筑全面升级至标准 PBR glTF 2.0 (.glb) 生产管线
 * 覆盖：
 *   1) 14 组战场据点 (app/public/war-v3/assets/*.glb，直接覆盖原低模 GLB 并更新 manifest.json)
 *   2) 8 组地块营建建筑 (app/public/war-v3/pbr-assets/SM_JZG_Build_*.glb)
 *   3) 8 组古镇历史地标 (app/public/war-v3/pbr-assets/SM_JZG_Landmark_*.glb)
 *   4) 6 组主城雄关地标 (app/public/war-v3/pbr-assets/SM_JZG_Landmark_*.glb)
 * 严格遵循 art-lab/docs/ART_BIBLE.md：
 *   - Y-up，正面 +Z，原点底面居中，带 -0.35m 埋地裙边，零悬空、零退化面、零 NaN
 *   - 全资产内嵌 sRGB BaseColor + OpenGL Y+ Normal + ORM (R=AO, G=Roughness, B=Metallic)
 *   - 支持 M_faction_cloth 阵营动态换色与 ember_forge 炉火自发光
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

[ASSETS_DIR, PBR_ASSETS_DIR, PBR_TEX_DIR, ART_ASSETS_DIR, ART_TEX_DIR].forEach((dir) => {
  fs.mkdirSync(dir, { recursive: true });
});

const FACTION_RGB = {
  qinchuan: [0.76, 0.22, 0.16, 1.0],
  chushui: [0.18, 0.42, 0.66, 1.0],
  shangluo: [0.78, 0.54, 0.14, 1.0],
  neutral: [0.38, 0.45, 0.52, 1.0]
};

/* ================================================================
 * 1. 专业多材质 PBR 建筑建模器（带世界像素密度 UV + 烘焙 AO）
 * ================================================================ */
class PbrBuilder {
  constructor(name, defaultFaction = 'qinchuan') {
    this.name = name;
    this.defaultFaction = defaultFaction;
    this.prims = new Map();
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
    const aoBot = opt.aoBot != null ? opt.aoBot : 0.82;
    const aoTop = opt.aoTop != null ? opt.aoTop : 1.0;
    const tint = opt.tint || [1, 1, 1];
    const skip = opt.skip || {};

    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const hwb = wBot / 2, hdb = dBot / 2, hwt = wTop / 2, hdt = dTop / 2;
    const p0 = xf(-hwb, 0, -hdb), p1 = xf(hwb, 0, -hdb), p2 = xf(hwb, 0, hdb), p3 = xf(-hwb, 0, hdb);
    const p4 = xf(-hwt, h, -hdt), p5 = xf(hwt, h, -hdt), p6 = xf(hwt, h, hdt), p7 = xf(-hwt, h, hdt);

    const uw = Math.max(0.15, wBot * tile), ud = Math.max(0.15, dBot * tile), uh = Math.max(0.15, h * tile);
    if (!skip.front) this.quad(mat, p3, p2, p6, p7, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    if (!skip.back) this.quad(mat, p1, p0, p4, p5, [0, uh], [uw, uh], [uw, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    if (!skip.right) this.quad(mat, p2, p1, p5, p6, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    if (!skip.left) this.quad(mat, p0, p3, p7, p4, [0, uh], [ud, uh], [ud, 0], [0, 0], aoBot, aoBot, aoTop, aoTop, tint);
    if (!skip.top) this.quad(mat, p4, p7, p6, p5, [0, 0], [0, ud], [uw, ud], [uw, 0], aoTop, aoTop, aoTop, aoTop, tint);
    if (!skip.bottom) this.quad(mat, p0, p1, p2, p3, [0, 0], [uw, 0], [uw, ud], [0, ud], aoBot, aoBot, aoBot, aoBot, tint);
  }

  beam(mat, x, y, z, w, h, d, rx, ry, rz, opt = {}) {
    const tile = opt.uvScale || 0.5;
    const tint = opt.tint || [1, 1, 1];
    const ao = opt.ao != null ? opt.ao : 0.90;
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
    const uw = Math.max(0.1, w * tile), uh = Math.max(0.1, h * tile), ud = Math.max(0.1, d * tile);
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
    const tileU = opt.uvScaleU || Math.max(1, Math.round(rBot * 1.4));
    const tileV = Math.max(0.2, h * (opt.uvScale || 0.45));
    const rot = opt.ry || 0;
    for (let i = 0; i < segs; i++) {
      const a0 = rot + (i / segs) * Math.PI * 2;
      const a1 = rot + ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b0 = [x + c0 * rBot, y, z + s0 * rBot];
      const b1 = [x + c1 * rBot, y, z + s1 * rBot];
      const t0 = [x + c0 * rTop, y + h, z + s0 * rTop];
      const t1 = [x + c1 * rTop, y + h, z + s1 * rTop];
      const u0 = (i / segs) * tileU, u1 = ((i + 1) / segs) * tileU;
      if (rTop > 1e-4) {
        this.quad(mat, b1, b0, t0, t1, [u1, tileV], [u0, tileV], [u0, 0], [u1, 0], aoBot, aoBot, aoTop, aoTop, tint);
        if (!opt.noCapTop) {
          this.tri(mat, [x, y + h, z], t1, t0,
            [0.5, 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5],
            aoTop, aoTop, aoTop, tint);
        }
      } else {
        this.tri(mat, b1, b0, [x, y + h, z], [u1, tileV], [u0, tileV], [(u0 + u1) * 0.5, 0], aoBot, aoBot, aoTop, tint);
      }
      if (rBot > 1e-4 && !opt.noCapBot) {
        this.tri(mat, [x, y, z], b0, b1,
          [0.5, 0.5], [0.5 + c0 * 0.5, 0.5 + s0 * 0.5], [0.5 + c1 * 0.5, 0.5 + s1 * 0.5],
          aoBot, aoBot, aoBot, tint);
      }
    }
  }

  /* 曲面反宇中式歇山 / 硬山 / 攒尖屋顶（支持黛瓦 / 四色琉璃瓦 / 苫草 / 布棚） */
  chineseRoof(x, y, z, w, d, rise, opt = {}) {
    const mat = opt.mat || 'claytile';
    const ry = opt.ry || 0;
    const isHip = opt.style !== 'gable';
    const steps = opt.steps || 5;
    const cornerLift = opt.cornerLift != null ? opt.cornerLift : rise * 0.24;
    const tileU = opt.tileU || 0.44;
    const tileV = opt.tileV || 0.48;
    const tint = opt.tint || [1, 1, 1];
    const hw = w / 2, hd = d / 2;
    const ridgeHW = isHip ? Math.max(0.18, hw - hd * 0.46) : hw;

    const c = Math.cos(ry), s = Math.sin(ry);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const surfY = (u, kCorner) => rise * Math.pow(1 - u, 1.46) + cornerLift * Math.pow(u, 2.8) * Math.pow(kCorner, 2.1);

    const gridCols = opt.cols || 6;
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
          const uu0 = (t0 * xSpan0 + hw) * tileU, uu1 = (t1 * xSpan0 + hw) * tileU;
          const uu0b = (t0 * xSpan1 + hw) * tileU, uu1b = (t1 * xSpan1 + hw) * tileU;
          if (dir === 1) {
            this.quad(mat, p01, p11, p10, p00, [uu0b, v1], [uu1b, v1], [uu1, v0], [uu0, v0], ao1, ao1, ao0, ao0, tint);
            this.quad('timber', [p00[0], p00[1] - 0.07, p00[2]], [p10[0], p10[1] - 0.07, p10[2]],
              [p11[0], p11[1] - 0.07, p11[2]], [p01[0], p01[1] - 0.07, p01[2]],
              [0, 0], [1, 0], [1, 1], [0, 1], 0.48, 0.48, 0.42, 0.42);
          } else {
            this.quad(mat, p11, p01, p00, p10, [uu1b, v1], [uu0b, v1], [uu0, v0], [uu1, v0], ao1, ao1, ao0, ao0, tint);
            this.quad('timber', [p10[0], p10[1] - 0.07, p10[2]], [p00[0], p00[1] - 0.07, p00[2]],
              [p01[0], p01[1] - 0.07, p01[2]], [p11[0], p11[1] - 0.07, p11[2]],
              [0, 0], [1, 0], [1, 1], [0, 1], 0.48, 0.48, 0.42, 0.42);
          }
        }
      }
    }
    if (isHip) {
      for (const dir of [1, -1]) {
        for (let i = 0; i < steps; i++) {
          const u0 = i / steps, u1 = (i + 1) / steps;
          const x0 = dir * (ridgeHW + (hw - ridgeHW) * u0);
          const x1 = dir * (ridgeHW + (hw - ridgeHW) * u1);
          const zSpan0 = u0 * hd, zSpan1 = u1 * hd;
          const v0 = u0 * (hw - ridgeHW) * tileV, v1 = u1 * (hw - ridgeHW) * tileV;
          for (let j = 0; j < 4; j++) {
            const t0 = -1 + (2 * j) / 4, t1 = -1 + (2 * (j + 1)) / 4;
            const k0 = Math.abs(t0), k1 = Math.abs(t1);
            const p00 = xf(x0, surfY(u0, k0), t0 * zSpan0);
            const p10 = xf(x0, surfY(u0, k1), t1 * zSpan0);
            const p11 = xf(x1, surfY(u1, k1), t1 * zSpan1);
            const p01 = xf(x1, surfY(u1, k0), t0 * zSpan1);
            const uu0 = (t0 * zSpan1 + hd) * tileU, uu1 = (t1 * zSpan1 + hd) * tileU;
            if (dir === 1) this.quad(mat, p11, p01, p00, p10, [uu1, v1], [uu0, v1], [uu0, v0], [uu1, v0], 0.9, 0.9, 1, 1, tint);
            else this.quad(mat, p01, p11, p10, p00, [uu0, v1], [uu1, v1], [uu1, v0], [uu0, v0], 0.9, 0.9, 1, 1, tint);
          }
        }
      }
    }
    if (!opt.noSoffit) {
      this.prism('timber', x, y - 0.12, z, w * 0.86, 0.14, d * 0.84, { ry, aoBot: 0.45, aoTop: 0.62 });
    }
    if (opt.rafters) {
      const nRafter = Math.max(4, Math.min(12, Math.floor(w / 0.72)));
      for (let i = 0; i <= nRafter; i++) {
        const lx = -hw * 0.86 + (i / nRafter) * (w * 0.86);
        const kC = Math.abs(lx) / hw;
        const rY = surfY(0.88, kC) - 0.05;
        for (const dir of [1, -1]) {
          const p = xf(lx, rY, dir * (hd * 0.82));
          this.beam('timber', p[0], p[1], p[2], 0.07, 0.07, 0.36, dir * 0.20, ry, 0, { ao: 0.62 });
        }
      }
    }
    if (!opt.noRidge) {
      const ridgeMat = mat === 'thatch' ? 'timber' : (mat.startsWith('glaze_') ? 'gold_plaque' : 'bluestone');
      const ridgeTint = ridgeMat === 'bluestone' ? [0.68, 0.70, 0.74] : [1, 1, 1];
      const pRidge = xf(0, rise - 0.03, 0);
      this.prism(ridgeMat, pRidge[0], pRidge[1], pRidge[2], ridgeHW * 2 + 0.14, 0.22, 0.20, { ry, aoBot: 0.82, aoTop: 1.0, tint: ridgeTint });
      for (const sx of [-1, 1]) {
        const pf = xf(sx * (ridgeHW + 0.03), rise + 0.10, 0);
        this.prism(ridgeMat, pf[0], pf[1], pf[2], 0.18, 0.30, 0.22, { ry, wTop: 0.10, dTop: 0.15, tint: ridgeTint });
      }
    }
  }

  /* 三叠马头墙 */
  horseHeadWall(x, y, z, depth, baseH, ry, tiers = 3, wallMat = 'plaster') {
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const thick = 0.24;
    const skirtH = Math.min(0.75, baseH * 0.30);
    this.prism('greybrick', x, y, z, thick + 0.04, skirtH, depth + 0.04, { ry, aoBot: 0.72, aoTop: 0.92 });
    this.prism(wallMat, x, y + skirtH, z, thick, baseH - skirtH, depth, { ry, aoBot: 0.84, aoTop: 0.98 });
    for (let k = 0; k < tiers; k++) {
      const td = depth * (1 - k * 0.28);
      const th = 0.34;
      const relY = baseH + k * th;
      this.prism(wallMat, x, y + relY, z, thick, th, td, { ry, aoBot: 0.86, aoTop: 0.98 });
      this.prism('claytile', x, y + relY + th, z, thick + 0.20, 0.09, td + 0.20, { ry, wTop: thick + 0.08, aoBot: 0.70, aoTop: 1.0 });
      for (const ez of [-1, 1]) {
        const pt = xf(0, relY + th + 0.05, ez * (td / 2 + 0.06));
        this.prism('claytile', pt[0], pt[1], pt[2], thick + 0.18, 0.09, 0.14, { ry, tint: [0.84, 0.85, 0.88] });
      }
    }
  }

  /* 收分青砖城墙段（条石底座 + 砖墙身 + 马道 + 女墙垛口） */
  crenellatedWall(x, y, z, len, h, thick, ry, opt = {}) {
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const baseH = h * 0.28;
    this.prism('bluestone', x, y, z, len + 0.08, baseH, thick + 0.24, { ry, wTop: len, dTop: thick + 0.10, aoBot: 0.62, aoTop: 0.90 });
    this.prism('greybrick', x, y + baseH, z, len, h - baseH, thick + 0.08, { ry, wTop: len, dTop: thick * 0.82, aoBot: 0.76, aoTop: 0.96 });
    this.prism('bluestone', x, y + h - 0.10, z, len + 0.06, 0.12, thick * 0.92, { ry, aoBot: 0.78, aoTop: 1.0 });
    const count = Math.max(2, Math.floor(len / (opt.merlonPitch || 1.25)));
    const step = len / count;
    const outDir = opt.flipOut ? -1 : 1;
    const mz = outDir * (thick * 0.34);
    for (let i = 0; i < count; i++) {
      const lx = -len / 2 + step * (i + 0.5);
      const pm = xf(lx, h + 0.02, mz);
      this.prism('greybrick', pm[0], pm[1], pm[2], step * 0.60, 0.48, thick * 0.24, { ry, aoBot: 0.80, aoTop: 0.98 });
      this.prism('bluestone', pm[0], pm[1] + 0.48, pm[2], step * 0.66, 0.09, thick * 0.30, { ry, wTop: step * 0.58, dTop: thick * 0.24 });
    }
  }

  /* 真实贯通石券拱门 + 双扇铁钉朱漆城门 + 重檐关楼 */
  archedGatehouse(x, y, z, w, d, deckH, ry, opt = {}) {
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const roofMat = opt.roofMat || 'claytile';
    const doubleEave = opt.doubleEave !== false;
    const archR = Math.min(w * 0.22, deckH * 0.38);
    const springY = deckH * 0.36;
    const pierW = (w - archR * 2) / 2;
    const pierCX = archR + pierW / 2;

    // 两侧实心收分石砖墩
    for (const sx of [-1, 1]) {
      const p1 = xf(sx * pierCX, 0, 0);
      this.prism('bluestone', p1[0], p1[1], p1[2], pierW + 0.12, deckH * 0.28, d + 0.22, { ry, wTop: pierW + 0.04, dTop: d, aoBot: 0.60, aoTop: 0.90 });
      this.prism('greybrick', p1[0], p1[1] + deckH * 0.28, p1[2], pierW, deckH * 0.72, d, { ry, wTop: pierW - 0.14, dTop: d * 0.86, aoBot: 0.76, aoTop: 0.96 });
    }
    // 贯通半圆石券拱洞
    const segs = 8;
    const halfD = d * 0.45;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI, a1 = ((i + 1) / segs) * Math.PI;
      const x0 = Math.cos(a0) * archR, y0 = springY + Math.sin(a0) * archR;
      const x1 = Math.cos(a1) * archR, y1 = springY + Math.sin(a1) * archR;
      const rO = archR + 0.32;
      const ox0 = Math.cos(a0) * rO, oy0 = springY + Math.sin(a0) * rO;
      const ox1 = Math.cos(a1) * rO, oy1 = springY + Math.sin(a1) * rO;
      this.quad('greybrick', xf(x0, y0, halfD), xf(x1, y1, halfD), xf(x1, y1, -halfD), xf(x0, y0, -halfD),
        [i * 0.25, 0], [(i + 1) * 0.25, 0], [(i + 1) * 0.25, 1.5], [i * 0.25, 1.5], 0.48, 0.48, 0.44, 0.44);
      const tone = i % 2 === 0 ? [0.96, 0.96, 0.94] : [0.86, 0.88, 0.86];
      for (const dir of [1, -1]) {
        const zf = dir * (halfD + 0.08);
        if (dir === 1) {
          this.quad('bluestone', xf(x1, y1, zf), xf(x0, y0, zf), xf(ox0, oy0, zf), xf(ox1, oy1, zf),
            [0, 0.5], [0.5, 0.5], [0.5, 0], [0, 0], 0.78, 0.78, 0.96, 0.96, tone);
        } else {
          this.quad('bluestone', xf(x0, y0, zf), xf(x1, y1, zf), xf(ox1, oy1, zf), xf(ox0, oy0, zf),
            [0, 0.5], [0.5, 0.5], [0.5, 0], [0, 0], 0.78, 0.78, 0.96, 0.96, tone);
        }
      }
    }
    const archTop = springY + archR + 0.24;
    if (deckH > archTop) {
      this.prism('greybrick', x, y + archTop, z, archR * 2 + 0.45, deckH - archTop, d * 0.88, { ry, aoBot: 0.84, aoTop: 0.96 });
    }
    // 门洞内缩半开双扇朱漆铁钉城门
    for (const sx of [-1, 1]) {
      const leafW = archR - 0.05;
      const openA = sx * 0.20;
      const pd = xf(sx * (archR * 0.50), 0.02, halfD * 0.45);
      this.prism('redlacquer', pd[0], pd[1], pd[2], leafW, springY + archR * 0.88, 0.16, { ry: ry + openA, aoBot: 0.62, aoTop: 0.88 });
      this.prism('metal', pd[0], pd[1] + springY * 0.55, pd[2], leafW * 0.92, 0.08, 0.20, { ry: ry + openA });
    }
    // 券顶鎏金匾额
    const pplq = xf(0, deckH - 0.52, halfD + 0.10);
    this.prism('bluestone', pplq[0], pplq[1], pplq[2], Math.min(2.0, w * 0.34), 0.46, 0.16, { ry });
    this.prism('gold_plaque', pplq[0], pplq[1] + 0.07, pplq[2] + (Math.cos(ry) * 0.08), Math.min(1.65, w * 0.28), 0.32, 0.06, { ry });

    // 城台顶面与垛口
    this.prism('bluestone', x, y + deckH - 0.14, z, w + 0.32, 0.18, d * 0.94, { ry, aoBot: 0.68, aoTop: 1.0 });
    const nM = Math.max(3, Math.floor(w / 1.45));
    for (let i = 0; i < nM; i++) {
      const lx = -w * 0.40 + (i / (nM - 1)) * (w * 0.80);
      const pm = xf(lx, deckH + 0.04, d * 0.40);
      this.prism('greybrick', pm[0], pm[1], pm[2], 0.78, 0.52, 0.26, { ry });
      this.prism('bluestone', pm[0], pm[1] + 0.52, pm[2], 0.86, 0.09, 0.32, { ry });
    }

    // 城楼主体（红柱回廊 + 格扇门窗 + 重檐歇山顶）
    const pY = y + deckH + 0.04;
    const pW = w * 0.78, pD = d * 0.64, h1 = Math.max(1.55, deckH * 0.46);
    this.prism('plaster', x, pY, z, pW * 0.84, h1, pD * 0.78, { ry, aoBot: 0.74, aoTop: 0.94 });
    this.prism('redlacquer', x, pY + h1 - 0.28, z, pW, 0.28, pD, { ry });
    for (const cx of [-pW * 0.46, -pW * 0.16, pW * 0.16, pW * 0.46]) {
      for (const cz of [-pD * 0.44, pD * 0.44]) {
        const pc = xf(cx, deckH + 0.04, cz);
        this.cylinder('redlacquer', pc[0], pc[1], pc[2], 0.11, 0.10, h1, 7);
      }
    }
    this.chineseRoof(x, pY + h1, z, pW + 1.55, pD + 1.45, Math.max(0.85, pD * 0.34), {
      mat: doubleEave ? 'claytile' : roofMat, ry, style: 'xieshan', steps: 5, cols: 6, cornerLift: 0.28, rafters: true
    });
    if (doubleEave) {
      const f2Y = pY + h1 + Math.max(0.60, pD * 0.24);
      const p2W = pW * 0.68, p2D = pD * 0.66, h2 = h1 * 0.68;
      this.prism('timber', x, f2Y, z, p2W + 0.36, 0.16, p2D + 0.36, { ry });
      this.prism('redlacquer', x, f2Y + 0.16, z, p2W, h2, p2D, { ry });
      const pg2 = xf(0, f2Y - y + h2 * 0.68, p2D * 0.52);
      this.prism('gold_plaque', pg2[0], pg2[1], pg2[2], p2W * 0.32, 0.30, 0.08, { ry });
      this.chineseRoof(x, f2Y + 0.16 + h2, z, p2W + 1.55, p2D + 1.40, Math.max(0.95, p2D * 0.48), {
        mat: roofMat, ry, style: 'xieshan', steps: 5, cols: 6, cornerLift: 0.34
      });
    }
  }

  /* 三层收分木石角楼 / 哨塔 */
  watchtower(x, y, z, size, baseH, ry, opt = {}) {
    const roofMat = opt.roofMat || 'claytile';
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    const s1 = baseH * 0.34, s2 = baseH * 0.66;
    this.prism('bluestone', x, y, z, size + 0.26, s1, size + 0.26, { ry, wTop: size + 0.08, dTop: size + 0.08, aoBot: 0.60, aoTop: 0.92 });
    this.prism('greybrick', x, y + s1, z, size + 0.04, s2, size + 0.04, { ry, wTop: size * 0.84, dTop: size * 0.84, aoBot: 0.76, aoTop: 0.96 });
    this.prism('bluestone', x, y + baseH - 0.12, z, size * 0.94, 0.16, size * 0.94, { ry });
    const y2 = y + baseH + 0.04;
    const h2 = Math.max(1.35, size * 0.52);
    this.prism('timber', x, y2, z, size * 0.98, 0.16, size * 0.98, { ry });
    this.prism('plaster', x, y2 + 0.16, z, size * 0.76, h2, size * 0.76, { ry });
    for (const cx of [-size * 0.42, size * 0.42]) {
      for (const cz of [-size * 0.42, size * 0.42]) {
        const pc = xf(cx, baseH + 0.20, cz);
        this.cylinder('redlacquer', pc[0], pc[1], pc[2], 0.10, 0.09, h2, 7);
      }
    }
    this.prism('redlacquer', x, y2 + 0.16 + h2 - 0.24, z, size * 0.92, 0.24, size * 0.92, { ry });
    this.chineseRoof(x, y2 + 0.16 + h2, z, size * 1.45, size * 1.45, Math.max(0.82, size * 0.36), {
      mat: roofMat, ry, style: 'xieshan', steps: 4, cols: 5, cornerLift: 0.28
    });
  }

  /* 通用中式合院/民居/厅堂建筑（青石台基 + 青砖勒脚 + 灰墙 + 门窗 + 曲面瓦顶 + 马头墙） */
  houseUnit(x, y, z, w, d, h, ry, opt = {}) {
    const wallMat = opt.wallMat || 'plaster';
    const roofMat = opt.roofMat || 'claytile';
    const style = opt.roofStyle || 'gable';
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];

    const plinthH = opt.plinthH != null ? opt.plinthH : 0.32;
    if (plinthH > 0) {
      this.prism('bluestone', x, y, z, w + 0.32, plinthH, d + 0.32, { ry, aoBot: 0.66, aoTop: 0.95 });
    }
    const y0 = y + plinthH;
    const skirtH = Math.min(0.68, h * 0.32);
    this.prism('greybrick', x, y0, z, w, skirtH, d, { ry, aoBot: 0.74, aoTop: 0.92 });
    this.prism(wallMat, x, y0 + skirtH, z, w - 0.03, h - skirtH, d - 0.03, { ry, aoBot: 0.84, aoTop: 0.96 });

    // 正门与木格花窗 + 红灯笼
    const pd = xf(0, plinthH, d / 2 + 0.03);
    this.prism('timber', pd[0], pd[1], pd[2], Math.min(1.25, w * 0.30), Math.min(1.95, h * 0.72), 0.10, { ry });
    this.prism('redlacquer', pd[0], pd[1] + 0.04, pd[2], Math.min(1.02, w * 0.24), Math.min(1.78, h * 0.64), 0.13, { ry });
    if (w >= 3.0) {
      for (const sx of [-0.30, 0.30]) {
        const pw = xf(sx * w, plinthH + h * 0.34, d / 2 + 0.03);
        this.prism('timber', pw[0], pw[1], pw[2], Math.min(1.05, w * 0.20), Math.min(0.95, h * 0.36), 0.09, { ry });
      }
    }
    if (opt.pillars) {
      const nCol = opt.pillars;
      for (let i = 0; i < nCol; i++) {
        const lx = -w * 0.44 + (i / (nCol - 1)) * (w * 0.88);
        const pc = xf(lx, plinthH, d / 2 + 0.32);
        this.cylinder('bluestone', pc[0], pc[1], pc[2], 0.14, 0.11, 0.12, 7);
        this.cylinder('redlacquer', pc[0], pc[1] + 0.12, pc[2], 0.09, 0.085, h - 0.12, 7);
      }
    }
    if (opt.plaque) {
      const pp = xf(0, plinthH + h * 0.76, d / 2 + (opt.pillars ? 0.36 : 0.08));
      this.prism('gold_plaque', pp[0], pp[1], pp[2], Math.min(1.4, w * 0.32), 0.30, 0.07, { ry });
    }
    if (opt.lanterns) {
      for (const sx of [-0.26, 0.26]) {
        const pl = xf(sx * w, plinthH + h * 0.70, d / 2 + (opt.pillars ? 0.42 : 0.24));
        this.cylinder('redlacquer', pl[0], pl[1], pl[2], 0.11, 0.11, 0.22, 7, { tint: [1.18, 0.90, 0.80] });
      }
    }
    const roofW = style === 'gable' && opt.horseWalls ? w - 0.04 : w + 0.72;
    const roofD = d + (opt.pillars ? 1.35 : 0.78);
    const roofRise = opt.rise || Math.max(0.85, d * 0.32);
    this.chineseRoof(x, y0 + h, z, roofW, roofD, roofRise, {
      mat: roofMat, ry, style, steps: 4, cols: 5, cornerLift: style === 'gable' ? 0.10 : 0.24, rafters: !!opt.rafters
    });
    if (opt.horseWalls) {
      for (const sx of [-1, 1]) {
        const ph = xf(sx * (w / 2 + 0.08), plinthH, 0);
        this.horseHeadWall(ph[0], ph[1], ph[2], d + 0.55, h * 0.98, ry, opt.horseTiers || 2, wallMat);
      }
    }
    if (opt.doubleEave) {
      const y2 = y0 + h + roofRise * 0.68;
      const w2 = w * 0.66, d2 = d * 0.64, h2 = h * 0.54;
      this.prism('redlacquer', x, y2, z, w2, h2, d2, { ry });
      this.chineseRoof(x, y2 + h2, z, w2 + 1.15, d2 + 1.05, roofRise * 0.82, {
        mat: roofMat, ry, style: 'xieshan', steps: 4, cols: 5, cornerLift: 0.28
      });
    }
  }

  /* 四柱三间红漆飞檐大牌坊 */
  paifang(x, y, z, w, h, ry, opt = {}) {
    const roofMat = opt.roofMat || 'claytile';
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    [-0.48, -0.17, 0.17, 0.48].forEach((k) => {
      const outer = Math.abs(k) > 0.3;
      const ph = outer ? h * 0.78 : h;
      const p = xf(k * w, 0, 0);
      this.prism('bluestone', p[0], p[1], p[2], 0.44, 0.42, 0.48, { ry, wTop: 0.36, dTop: 0.40 });
      this.cylinder('redlacquer', p[0], p[1] + 0.42, p[2], 0.14, 0.125, ph - 0.42, 8);
    });
    const pb1 = xf(0, h * 0.72, 0);
    this.prism('redlacquer', pb1[0], pb1[1], pb1[2], w * 1.02, 0.26, 0.24, { ry });
    const pb2 = xf(0, h * 0.86, 0);
    this.prism('timber', pb2[0], pb2[1], pb2[2], w * 0.40, 0.22, 0.22, { ry });
    const pplq = xf(0, h * 0.82, 0.15);
    this.prism('gold_plaque', pplq[0], pplq[1], pplq[2], w * 0.28, 0.38, 0.08, { ry });
    // 正楼 + 左右次楼飞檐顶
    this.chineseRoof(x, y + h, z, w * 0.46, 1.05, 0.56, { mat: roofMat, ry, style: 'xieshan', steps: 3, cols: 4, cornerLift: 0.16 });
    for (const sx of [-1, 1]) {
      const ps = xf(sx * w * 0.34, h * 0.78, 0);
      this.chineseRoof(ps[0], ps[1], ps[2], w * 0.38, 0.92, 0.44, { mat: roofMat, ry, style: 'xieshan', steps: 3, cols: 4, cornerLift: 0.12 });
    }
  }

  /* 戏楼（重檐歇山戏台） */
  operaStage(x, y, z, w, d, ry, roofMat = 'glaze_green') {
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    this.prism('bluestone', x, y, z, w + 0.24, 0.92, d + 0.24, { ry, aoBot: 0.64, aoTop: 0.96 });
    const y0 = y + 0.92, h1 = 2.05;
    const pb = xf(0, 0.92, -d * 0.34);
    this.prism('redlacquer', pb[0], pb[1], pb[2], w * 0.92, h1, d * 0.24, { ry });
    for (const cx of [-w * 0.42, -w * 0.14, w * 0.14, w * 0.42]) {
      const pc = xf(cx, 0.92, d * 0.38);
      this.cylinder('redlacquer', pc[0], pc[1], pc[2], 0.11, 0.10, h1, 8);
    }
    const pBeam = xf(0, 0.92 + h1 - 0.22, d * 0.38);
    this.prism('gold_plaque', pBeam[0], pBeam[1], pBeam[2], w * 0.88, 0.22, 0.14, { ry });
    this.chineseRoof(x, y0 + h1, z, w + 1.25, d + 1.20, 0.85, { mat: roofMat, ry, style: 'xieshan', steps: 4, cols: 5, cornerLift: 0.24 });
    this.chineseRoof(x, y0 + h1 + 0.68, z, w * 0.72 + 0.95, d * 0.72 + 0.90, 0.72, { mat: roofMat, ry, style: 'xieshan', steps: 4, cols: 5, cornerLift: 0.22 });
  }

  /* 钟楼 / 鼓楼 */
  bellDrumTower(x, y, z, s, ry, isDrum, roofMat = 'glaze_green') {
    this.prism('bluestone', x, y, z, s * 1.15, s * 0.95, s * 1.15, { ry, wTop: s * 1.02, dTop: s * 1.02 });
    const y1 = y + s * 0.95;
    this.prism('redlacquer', x, y1, z, s * 0.84, s * 0.85, s * 0.84, { ry });
    if (isDrum) this.cylinder('redlacquer', x, y1 + s * 0.22, z + s * 0.22, s * 0.22, s * 0.22, s * 0.32, 8, { tint: [1.15, 0.88, 0.78] });
    else this.cylinder('gold_plaque', x, y1 + s * 0.28, z, s * 0.16, s * 0.10, s * 0.36, 8);
    this.chineseRoof(x, y1 + s * 0.85, z, s * 1.48, s * 1.48, s * 0.56, { mat: roofMat, ry, style: 'xieshan', steps: 3, cols: 4, cornerLift: 0.20 });
  }

  /* 六角攒尖亭 */
  hexPavilion(x, y, z, r, h, roofMat = 'glaze_green') {
    this.cylinder('bluestone', x, y, z, r * 1.18, r * 1.10, 0.42, 6);
    const y0 = y + 0.42;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.cylinder('redlacquer', x + Math.cos(a) * r * 0.84, y0, z + Math.sin(a) * r * 0.84, 0.09, 0.085, h, 7);
    }
    this.cylinder('redlacquer', x, y0 + h - 0.18, z, r * 0.96, r * 0.96, 0.20, 6);
    this.cylinder(roofMat, x, y0 + h, z, r * 1.46, 0.12, h * 0.74, 6, { aoBot: 0.72, aoTop: 1.0 });
    this.cylinder('gold_plaque', x, y0 + h + h * 0.74, z, 0.16, 0.02, 0.42, 6);
  }

  /* 烽火铜盆 / 篝火 */
  brazier(x, y, z, scale = 1.0) {
    this.cylinder('bluestone', x, y, z, 0.58 * scale, 0.46 * scale, 0.34 * scale, 8);
    this.cylinder('metal', x, y + 0.34 * scale, z, 0.44 * scale, 0.56 * scale, 0.38 * scale, 10);
    this.cylinder('ember_forge', x, y + 0.66 * scale, z, 0.42 * scale, 0.12 * scale, 0.48 * scale, 7, { aoBot: 1.0, aoTop: 1.0 });
  }

  /* 拒马鹿砦 */
  barricade(x, y, z, w, ry) {
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    this.prism('timber', x, y + 0.34, z, w, 0.16, 0.16, { ry });
    for (const lx of [-w * 0.36, 0, w * 0.36]) {
      const p = xf(lx, 0.48, 0);
      this.beam('timber', p[0], p[1], p[2], 0.11, 1.15, 0.11, 0.52, ry, 0.12);
      this.beam('timber', p[0], p[1], p[2], 0.11, 1.15, 0.11, -0.52, ry, -0.12);
    }
  }

  /* 燕尾阵营帅旗（支持动态换色 M_faction_cloth） */
  factionFlag(x, y, z, poleH, scale = 1.0) {
    this.cylinder('bluestone', x, y, z, 0.22 * scale, 0.16 * scale, 0.22 * scale, 7);
    this.cylinder('timber', x, y + 0.20 * scale, z, 0.08 * scale, 0.05 * scale, poleH, 7);
    this.cylinder('gold_plaque', x, y + poleH + 0.20 * scale, z, 0.13 * scale, 0.02 * scale, 0.28 * scale, 6);
    const fh = 1.05 * scale, fw = 1.65 * scale, fy = y + poleH - fh * 0.85;
    this.prism('gold_plaque', x + fw * 0.06, fy, z, 0.10 * scale, fh, 0.06 * scale);
    this.prism('faction_cloth', x + fw * 0.40, fy + 0.02 * scale, z + 0.04 * scale, fw * 0.62, fh, 0.05 * scale, { ry: 0.12, uvScale: 0.9 });
    this.prism('faction_cloth', x + fw * 0.82, fy + fh * 0.56, z - 0.08 * scale, fw * 0.38, fh * 0.40, 0.04 * scale, { ry: -0.18, uvScale: 0.9 });
    this.prism('faction_cloth', x + fw * 0.82, fy + fh * 0.04, z - 0.08 * scale, fw * 0.38, fh * 0.40, 0.04 * scale, { ry: -0.18, uvScale: 0.9 });
  }

  /* 行军帆布帐篷（带可换色阵营饰带） */
  campaignTent(x, y, z, scale, ry) {
    const w = 1.85 * scale, d = 2.25 * scale, h = 1.02 * scale;
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const xf = (lx, ly, lz) => [lx * c + lz * s + x, ly + y, -lx * s + lz * c + z];
    this.prism('cloth_awning', x, y, z, w, h, d, { ry, aoBot: 0.74, aoTop: 0.96 });
    this.chineseRoof(x, y + h, z, w * 1.14, d * 1.12, 0.88 * scale, {
      mat: 'cloth_awning', ry, style: 'gable', steps: 3, cols: 3, cornerLift: 0.04, noSoffit: true, noRidge: true
    });
    this.prism('faction_cloth', x, y + h + 0.74 * scale, z, w * 0.94, 0.16 * scale, 0.24 * scale, { ry });
    const pd = xf(0, 0, d / 2 + 0.03);
    this.prism('timber', pd[0], pd[1], pd[2], w * 0.34, h * 0.86, 0.08, { ry });
  }

  /* 秦岭老松（复用专用 pine_foliage 与 timber 材质） */
  pineTree(x, y, z, sc = 1.0) {
    this.cylinder('timber', x, y, z, 0.18 * sc, 0.10 * sc, 1.45 * sc, 7);
    const tiers = [
      { y: 1.05, r: 1.35, h: 0.95 },
      { y: 1.65, r: 1.08, h: 0.86 },
      { y: 2.25, r: 0.76, h: 0.72 },
      { y: 2.80, r: 0.44, h: 0.56 }
    ];
    tiers.forEach((tr) => {
      this.cylinder('pine_foliage', x, y + tr.y * sc, z, tr.r * sc, 0.08 * sc, tr.h * sc, 7, { aoBot: 0.62, aoTop: 1.0 });
    });
  }

  /* 尖桩木栅栏段 */
  palisadeSegment(x0, z0, x1, z1, y, h, step = 0.52) {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const n = Math.max(2, Math.round(len / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.cylinder('timber', x0 + dx * t, y, z0 + dz * t, 0.15, 0.04, h, 6, { aoBot: 0.65, aoTop: 0.96 });
    }
    const ry = Math.atan2(dx, dz) - Math.PI / 2;
    this.prism('timber', (x0 + x1) / 2, y + h * 0.52, (z0 + z1) / 2, len, 0.14, 0.16, { ry, aoBot: 0.70, aoTop: 0.90 });
  }
}

/* ================================================================
 * 2. 14 组战场据点 PBR 全面升级（覆盖 assets/*.glb）
 * ================================================================ */

function buildSitePass() {
  const B = new PbrBuilder('SM_JZG_Site_Pass', 'qinchuan');
  B.prism('bluestone', 0, -0.35, 0, 20.0, 0.48, 9.2, { aoBot: 0.58, aoTop: 0.92 });
  B.crenellatedWall(-6.55, 0.13, 0, 5.6, 4.0, 2.5, 0);
  B.crenellatedWall(6.55, 0.13, 0, 5.6, 4.0, 2.5, 0);
  B.archedGatehouse(0, 0.13, 0, 7.6, 4.8, 4.8, 0, { roofMat: 'claytile', doubleEave: true });
  B.watchtower(-8.95, 0.13, 0, 3.2, 4.6, 0, { roofMat: 'claytile' });
  B.watchtower(8.95, 0.13, 0, 3.2, 4.6, 0, { roofMat: 'claytile' });
  B.brazier(8.95, 4.73, 0.55, 1.0);
  B.barricade(-4.6, 0.13, 3.9, 2.8, 0.12);
  B.barricade(4.6, 0.13, 3.9, 2.8, -0.12);
  B.factionFlag(3.25, 4.93, 1.65, 4.2, 1.02);
  B.factionFlag(-3.25, 4.93, 1.65, 3.8, 0.94);
  return B;
}

function buildSiteWaterfort() {
  const B = new PbrBuilder('SM_JZG_Site_Waterfort', 'chushui');
  // 临江深水木桩栈台
  B.prism('timber', 0, 0.42, -0.45, 11.4, 0.46, 7.8, { aoBot: 0.62, aoTop: 0.94 });
  for (const px of [-5.0, -2.5, 0, 2.5, 5.0]) {
    for (const pz of [-3.8, -0.45, 2.9]) {
      B.cylinder('timber', px, -0.35, pz, 0.28, 0.24, 0.85, 7, { aoBot: 0.45, aoTop: 0.82 });
    }
  }
  // 栈台木护栏
  B.prism('timber', 0, 0.88, -4.15, 11.2, 0.68, 0.18);
  B.prism('timber', -5.55, 0.88, -0.45, 0.18, 0.68, 7.6);
  // 临江双层霁蓝琉璃水师箭楼
  B.watchtower(-2.05, 0.88, -1.15, 4.2, 3.4, 0, { roofMat: 'glaze_blue' });
  // 军械粮库
  B.houseUnit(3.15, 0.88, -1.25, 3.8, 3.0, 2.25, 0, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true, horseTiers: 2, lanterns: true });
  // 泊岸古代水师楼船（船体、双层歇山船楼、主桅杆与阵营风帆）
  const bX = 1.85, bZ = 4.65, bRy = 0.10;
  B.prism('timber', bX, -0.18, bZ, 6.4, 0.95, 2.35, { ry: bRy, wTop: 7.0, dTop: 2.65, aoBot: 0.56, aoTop: 0.90 });
  B.prism('redlacquer', bX - 0.2, 0.77, bZ, 3.2, 1.35, 1.75, { ry: bRy });
  B.chineseRoof(bX - 0.2, 2.12, bZ, 3.9, 2.35, 0.88, { mat: 'glaze_blue', ry: bRy, style: 'xieshan', steps: 4, cols: 4, cornerLift: 0.18 });
  B.cylinder('timber', bX + 1.85, 0.77, bZ, 0.14, 0.09, 4.8, 7);
  B.prism('cloth_awning', bX + 2.05, 2.25, bZ, 0.14, 2.65, 2.15, { ry: bRy });
  B.prism('faction_cloth', bX + 2.12, 3.25, bZ, 0.16, 0.58, 2.20, { ry: bRy });
  B.factionFlag(-4.45, 0.88, 2.25, 4.4, 0.92);
  return B;
}

function buildSiteVillage() {
  const B = new PbrBuilder('SM_JZG_Site_Village', 'shangluo');
  B.prism('rammed_earth', 0, -0.35, 0, 12.2, 0.45, 10.6, { aoBot: 0.65, aoTop: 0.92 });
  // 双座圆筒大粮仓 + 茅草锥顶 + 通风气楼
  for (const gx of [-2.75, 1.15]) {
    B.cylinder('bluestone', gx, 0.10, -1.95, 1.88, 1.82, 0.52, 12);
    B.cylinder('plaster', gx, 0.62, -1.95, 1.78, 1.72, 2.35, 12);
    B.cylinder('thatch', gx, 2.97, -1.95, 2.20, 0.24, 1.55, 12);
    B.cylinder('timber', gx, 4.45, -1.95, 0.46, 0.46, 0.42, 8);
    B.cylinder('claytile', gx, 4.87, -1.95, 0.68, 0.04, 0.44, 8);
  }
  // 两座马头墙农舍
  B.houseUnit(3.55, 0.10, 1.65, 3.8, 2.6, 2.05, -0.28, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true });
  B.houseUnit(-3.35, 0.10, 2.25, 3.6, 2.5, 1.95, 0.22, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true });
  // 晒谷草垛与运粮木车
  B.cylinder('thatch', 0.35, 0.10, 2.35, 0.95, 0.25, 1.25, 8);
  B.cylinder('thatch', 1.75, 0.10, 3.10, 0.76, 0.22, 1.02, 8);
  B.prism('timber', -0.75, 0.42, 3.55, 1.85, 0.52, 1.15, { ry: 0.22 });
  B.cylinder('timber', -1.55, 0.10, 3.95, 0.36, 0.36, 0.14, 8);
  B.cylinder('timber', 0.05, 0.10, 3.35, 0.36, 0.36, 0.14, 8);
  B.pineTree(-4.85, 0.10, -3.25, 0.92);
  B.factionFlag(3.95, 0.10, -3.10, 4.6, 0.90);
  return B;
}

function buildSiteTown() {
  const B = new PbrBuilder('SM_JZG_Site_Town', 'chushui');
  B.prism('slate_plaza', 0, -0.35, 0, 18.6, 0.45, 16.6, { aoBot: 0.64, aoTop: 0.94 });
  // 四柱红漆飞檐大牌坊（南口开阔迎宾）
  B.paifang(0, 0.10, 6.95, 6.4, 4.0, 0, { roofMat: 'claytile' });
  // 中轴商号大宅（北侧宽敞主宅）
  B.houseUnit(0, 0.10, -5.25, 6.6, 3.6, 3.25, 0, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true, horseTiers: 3, pillars: 4, plaque: true, lanterns: true, rafters: true });
  // 东西两侧舒展错落商铺与厢院（留出宽敞中心驿站广场）
  B.houseUnit(-5.85, 0.10, 3.05, 4.0, 2.8, 2.35, 0.06, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true, lanterns: true });
  B.houseUnit(5.85, 0.10, 3.05, 4.1, 2.8, 2.45, -0.06, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true, lanterns: true });
  B.houseUnit(-6.05, 0.10, -2.05, 4.2, 2.8, 2.60, Math.PI / 2, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true });
  B.houseUnit(6.05, 0.10, -2.05, 4.1, 2.8, 2.40, -Math.PI / 2, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true });
  B.pineTree(-7.65, 0.10, 6.25, 0.98);
  B.pineTree(7.65, 0.10, -6.15, 1.05);
  B.factionFlag(3.85, 0.10, -5.35, 5.4, 0.98);
  return B;
}

function buildSiteHouseCluster() {
  const B = new PbrBuilder('SM_JZG_Site_HouseCluster', 'neutral');
  B.prism('rammed_earth', 0, -0.35, 0, 11.4, 0.42, 9.8, { aoBot: 0.64, aoTop: 0.92 });
  B.houseUnit(-2.75, 0.07, -1.45, 3.6, 2.5, 2.15, 0.14, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true, lanterns: true });
  B.houseUnit(1.85, 0.07, -2.05, 3.8, 2.6, 2.35, -0.14, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true, horseTiers: 3 });
  B.houseUnit(-0.85, 0.07, 2.25, 3.4, 2.4, 1.95, 0.24, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true });
  B.houseUnit(3.35, 0.07, 1.65, 3.1, 2.2, 1.85, -0.36, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true });
  // 院落矮砖墙
  B.prism('greybrick', -0.45, 0.07, -3.65, 5.4, 0.42, 0.28);
  B.prism('plaster', -0.45, 0.49, -3.65, 5.4, 0.82, 0.24);
  B.prism('claytile', -0.45, 1.31, -3.65, 5.5, 0.12, 0.44, { dTop: 0.22 });
  B.pineTree(-4.65, 0.07, 1.85, 0.88);
  B.pineTree(4.75, 0.07, -1.55, 0.94);
  return B;
}

function buildSiteMine() {
  const B = new PbrBuilder('SM_JZG_Site_Mine', 'shangluo');
  B.prism('bluestone', 0, -0.35, 0, 11.6, 0.45, 9.8, { aoBot: 0.58, aoTop: 0.90 });
  // 双层石砌冶炼高炉 + 炽热炭火炉膛 + 收分青砖高烟囱
  B.prism('bluestone', -2.45, 0.10, -1.45, 4.1, 1.15, 3.8, { wTop: 3.8, dTop: 3.5 });
  B.prism('greybrick', -2.45, 1.25, -1.45, 3.5, 2.35, 3.3, { wTop: 2.9, dTop: 2.7 });
  B.cylinder('greybrick', -2.45, 3.60, -1.45, 1.15, 0.68, 3.25, 8);
  B.prism('metal', -2.45, 3.55, -1.45, 2.45, 0.16, 2.45);
  // 发光炭火炉口
  B.prism('bluestone', -2.45, 0.10, 0.42, 1.65, 1.55, 0.34);
  B.prism('ember_forge', -2.45, 0.28, 0.52, 1.15, 1.08, 0.22, { aoBot: 1, aoTop: 1 });
  // 兵甲锻造大棚
  B.houseUnit(2.65, 0.10, -0.85, 4.4, 3.1, 2.25, -0.14, { wallMat: 'timber', roofMat: 'claytile', pillars: 4, rafters: true });
  // 铁矿石堆与满载矿石木车
  B.cylinder('raw_rock', -1.85, 0.10, 2.55, 1.55, 0.35, 1.25, 7);
  B.cylinder('metal', -0.05, 0.10, 3.05, 1.15, 0.28, 0.92, 7);
  B.prism('timber', 2.95, 0.45, 2.55, 2.35, 0.85, 1.42, { ry: 0.28 });
  B.prism('metal', 2.95, 1.30, 2.55, 1.85, 0.46, 1.05, { ry: 0.28 });
  B.factionFlag(0.65, 0.10, -3.35, 4.9, 0.92);
  return B;
}

function buildSiteCamp() {
  const B = new PbrBuilder('SM_JZG_Site_Camp', 'qinchuan');
  const R = 8.4;
  B.prism('rammed_earth', 0, -0.35, 0, R * 2 + 1.6, 0.45, R * 2 + 1.6, { aoBot: 0.62, aoTop: 0.90 });
  // 宽阔尖桩木栅围合
  B.palisadeSegment(-R, -R, R, -R, 0.10, 2.25);
  B.palisadeSegment(-R, -R, -R, R, 0.10, 2.25);
  B.palisadeSegment(R, -R, R, R, 0.10, 2.25);
  B.palisadeSegment(-R, R, -2.5, R, 0.10, 2.25);
  B.palisadeSegment(2.5, R, R, R, 0.10, 2.25);
  // 营门木横梁 + 双望楼
  B.prism('timber', 0, 2.75, R, 5.4, 0.38, 0.38);
  B.prism('faction_cloth', 0, 3.16, R + 0.14, 2.5, 0.58, 0.12);
  for (const wx of [-2.85, 2.85]) {
    B.prism('timber', wx, 0.10, R, 1.75, 3.65, 1.75, { wTop: 1.50, dTop: 1.50 });
    B.chineseRoof(wx, 3.75, R, 2.95, 2.95, 1.05, { mat: 'thatch', style: 'xieshan', steps: 3, cols: 4, cornerLift: 0.14 });
  }
  // 居中宽大气派八角中军大帐（阵营华盖 + 金顶）
  B.cylinder('cloth_awning', 0, 0.10, -1.65, 3.15, 2.90, 2.05, 8);
  B.cylinder('faction_cloth', 0, 2.15, -1.65, 3.50, 0.24, 2.25, 8);
  B.cylinder('gold_plaque', 0, 4.38, -1.65, 0.30, 0.05, 0.58, 6);
  B.prism('timber', 0, 0.10, 1.15, 1.25, 1.65, 0.26);
  // 六顶行军营帐沿两翼舒展排列（留出宽敞中轴校场通道）
  [[-5.35, -4.9, 0.18], [5.35, -4.9, -0.18], [-5.55, -0.3, 1.52], [5.55, -0.3, -1.52], [-5.25, 4.1, 1.38], [5.25, 4.1, -1.38]].forEach(([tx, tz, tr]) => {
    B.campaignTent(tx, 0.10, tz, 0.96, tr);
  });
  B.brazier(0, 0.10, 4.15, 1.05);
  B.factionFlag(2.85, 0.10, -4.65, 6.4, 1.15);
  return B;
}

function buildSiteCapital() {
  const B = new PbrBuilder('SM_JZG_Site_Capital', 'qinchuan');
  const R = 12.2;
  B.prism('bluestone', 0, -0.35, 0, R * 2 + 2.2, 0.65, R * 2 + 2.2, { aoBot: 0.56, aoTop: 0.92 });
  B.prism('slate_plaza', 0, 0.30, 0, R * 2 + 0.4, 0.12, R * 2 + 0.4);
  // 中轴青石御道
  B.prism('bluestone', 0, 0.40, 1.0, 4.2, 0.08, R * 1.85, { tint: [1.06, 1.04, 1.00] });
  // 四面雄伟收分青砖城墙
  B.crenellatedWall(0, 0.40, -R, R * 2, 4.0, 1.75, 0, { flipOut: true });
  B.crenellatedWall(-R, 0.40, 0, R * 2, 4.0, 1.75, Math.PI / 2, { flipOut: true });
  B.crenellatedWall(R, 0.40, 0, R * 2, 4.0, 1.75, Math.PI / 2);
  B.crenellatedWall(-R * 0.64, 0.40, R, R * 0.72, 4.0, 1.75, 0);
  B.crenellatedWall(R * 0.64, 0.40, R, R * 0.72, 4.0, 1.75, 0);
  // 南门瓮城石拱关楼
  B.archedGatehouse(0, 0.40, R + 0.25, 7.2, 3.8, 4.5, 0, { roofMat: 'claytile', doubleEave: true });
  // 四角飞檐角楼
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    B.watchtower(sx * R, 0.40, sz * R, 3.3, 4.5, 0, { roofMat: 'claytile' });
  }
  // 两翼红柱兵廊（远离中轴大殿，互不挤压）
  for (const side of [-1, 1]) {
    const x = side * 8.15;
    B.prism('bluestone', x, 0.40, 0.95, 2.25, 0.36, 9.8);
    B.prism('plaster', x + side * 0.75, 0.76, 0.95, 0.36, 1.85, 9.4);
    for (const z of [-3.2, -0.4, 2.4, 5.2]) {
      B.cylinder('redlacquer', x - side * 0.75, 0.76, z, 0.13, 0.12, 1.85, 7);
    }
    B.chineseRoof(x, 2.61, 0.95, 10.4, 2.95, 0.88, { mat: 'claytile', ry: Math.PI / 2, style: 'gable', steps: 3, cols: 5, cornerLift: 0.12 });
  }
  // 中央须弥高台重檐帅府正殿（朱红琉璃上檐，坐北朝南俯瞰开阔校场）
  B.prism('bluestone', 0, 0.40, -4.65, 10.6, 1.18, 6.6, { aoBot: 0.64, aoTop: 0.96 });
  B.prism('bluestone', 0, 0.40, -0.75, 3.6, 0.60, 1.35);
  B.houseUnit(0, 1.58, -4.65, 8.4, 4.8, 3.05, 0, {
    plinthH: 0, wallMat: 'plaster', roofMat: 'glaze_crimson', roofStyle: 'xieshan',
    pillars: 4, plaque: true, lanterns: true, doubleEave: true, rafters: true
  });
  B.pineTree(-7.2, 0.40, -7.8, 1.08);
  B.pineTree(7.2, 0.40, -7.8, 1.08);
  B.factionFlag(5.25, 0.40, 7.65, 7.2, 1.18);
  B.factionFlag(-5.25, 0.40, 7.65, 7.2, 1.18);
  return B;
}

function buildSiteOutpost() {
  const B = new PbrBuilder('SM_JZG_Site_Outpost', 'qinchuan');
  B.cylinder('raw_rock', 0, -0.35, 0, 6.2, 5.4, 1.05, 8, { aoBot: 0.56, aoTop: 0.94 });
  // 环形木石混筑寨墙
  for (let i = 0; i < 12; i++) {
    if (i === 3) continue; // 正面寨门开口
    const a = (i / 12) * Math.PI * 2;
    const wx = Math.cos(a) * 4.55, wz = Math.sin(a) * 4.55;
    B.prism(i % 2 ? 'bluestone' : 'timber', wx, 0.70, wz, 1.95, 1.85, 0.78, { ry: -a + Math.PI / 2, wTop: 1.75, dTop: 0.62 });
  }
  // 三层高脚木构哨望箭塔 + 苫草飞檐顶
  B.prism('timber', -1.45, 0.70, -1.25, 2.45, 4.45, 2.45, { wTop: 2.05, dTop: 2.05 });
  B.prism('timber', -1.45, 5.15, -1.25, 3.15, 1.15, 3.15);
  B.chineseRoof(-1.45, 6.30, -1.25, 4.25, 4.25, 1.48, { mat: 'thatch', style: 'xieshan', steps: 4, cols: 4, cornerLift: 0.22 });
  // 聚义厅
  B.houseUnit(1.65, 0.70, 0.95, 3.4, 2.3, 1.85, -0.36, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true });
  // 烽火石台与炭火盆
  B.brazier(1.45, 0.70, -2.55, 1.18);
  B.factionFlag(-1.45, 7.20, -1.25, 3.8, 0.92);
  return B;
}

function buildSiteBastion() {
  const B = new PbrBuilder('SM_JZG_Site_Bastion', 'qinchuan');
  B.prism('bluestone', 0, -0.35, 0, 12.2, 0.55, 7.8, { aoBot: 0.58, aoTop: 0.92 });
  B.prism('slate_plaza', 0, 0.20, 0.15, 4.8, 0.14, 5.8);
  B.crenellatedWall(0, 0.20, -2.95, 10.6, 2.6, 1.15, 0, { flipOut: true });
  B.crenellatedWall(-5.05, 0.20, 0, 6.0, 2.4, 1.05, Math.PI / 2, { flipOut: true });
  B.crenellatedWall(5.05, 0.20, 0, 6.0, 2.4, 1.05, Math.PI / 2);
  B.watchtower(-3.85, 0.20, 1.15, 2.8, 3.4, 0, { roofMat: 'claytile' });
  B.watchtower(3.85, 0.20, 1.15, 2.8, 3.4, 0, { roofMat: 'claytile' });
  B.barricade(0, 0.20, 3.15, 2.8, 0);
  B.factionFlag(0, 2.80, -2.90, 4.6, 0.95);
  return B;
}

function buildSiteMuster() {
  const B = new PbrBuilder('SM_JZG_Site_Muster', 'qinchuan');
  B.prism('rammed_earth', 0, -0.35, 0, 12.4, 0.45, 10.4, { aoBot: 0.64, aoTop: 0.92 });
  B.prism('slate_plaza', 0, 0.10, 0.2, 5.4, 0.08, 9.2);
  // 两侧校场点将营帐
  B.campaignTent(-4.15, 0.10, -2.55, 1.05, 0.14);
  B.campaignTent(4.15, 0.10, -2.55, 1.05, -0.14);
  // 帅台与战鼓架
  B.prism('bluestone', 0, 0.10, -3.55, 3.6, 0.45, 2.2);
  B.cylinder('redlacquer', -1.15, 0.85, -3.35, 0.42, 0.42, 0.56, 10);
  B.prism('timber', -1.15, 0.55, -3.35, 0.72, 0.36, 0.22);
  B.factionFlag(0, 0.55, -3.85, 5.4, 1.02);
  // 两侧木兵器架
  for (const sx of [-4.15, 4.15]) {
    B.prism('timber', sx, 0.10, 1.85, 0.22, 1.55, 2.6);
    B.prism('metal', sx, 1.35, 1.85, 0.12, 0.18, 2.4);
  }
  // 2×3 持盾长枪列队守军（PBR 锻铁甲 + 阵营战袍 + 盾枪）
  for (let row = 0; row < 2; row++) {
    for (let col = -1; col <= 1; col++) {
      const sx = col * 1.25, sz = row * 1.45 - 0.45;
      B.prism('faction_cloth', sx, 0.18, sz, 0.48, 1.05, 0.34);
      B.cylinder('metal', sx, 1.22, sz, 0.22, 0.12, 0.34, 7);
      B.cylinder('timber', sx + 0.34, 0.18, sz, 0.05, 0.04, 2.15, 6);
      B.cylinder('metal', sx + 0.34, 2.33, sz, 0.08, 0.01, 0.32, 5);
      B.prism('timber', sx - 0.26, 0.52, sz + 0.24, 0.46, 0.58, 0.10);
      B.prism('metal', sx - 0.26, 0.70, sz + 0.29, 0.22, 0.22, 0.05);
    }
  }
  return B;
}

function buildSiteStreetfront() {
  const B = new PbrBuilder('SM_JZG_Site_Streetfront', 'neutral');
  B.prism('slate_plaza', 0, -0.35, 0, 9.8, 0.42, 7.2, { aoBot: 0.64, aoTop: 0.94 });
  [-1, 1].forEach((side) => {
    const x = side * 2.35;
    const h = side > 0 ? 3.45 : 2.35;
    B.houseUnit(x, 0.07, -0.75, 4.35, 3.6, h, 0, {
      wallMat: side > 0 ? 'plaster' : 'plaster_ochre',
      roofMat: 'claytile', horseWalls: true, horseTiers: side > 0 ? 3 : 2,
      plaque: true, lanterns: true, rafters: true
    });
    // 沿街木构挑檐雨棚与柜台
    B.chineseRoof(x, 0.07 + 2.05, 1.85, 4.15, 1.75, 0.52, {
      mat: 'claytile', style: 'gable', steps: 3, cols: 4, cornerLift: 0.06, noRidge: true
    });
    for (const px of [-1.65, 1.65]) {
      B.cylinder('timber', x + px, 0.07, 2.48, 0.10, 0.09, 1.98, 7);
    }
    B.prism('timber', x - 0.45, 0.07, 1.95, 1.75, 0.78, 0.62);
    B.cylinder('timber', x + 1.10, 0.07, 2.25, 0.34, 0.28, 0.68, 8);
  });
  return B;
}

function buildSiteHomestead() {
  const B = new PbrBuilder('SM_JZG_Site_Homestead', 'neutral');
  B.prism('bluestone', 0, -0.35, 0, 9.2, 0.45, 8.4, { aoBot: 0.64, aoTop: 0.95 });
  // 正房二层马头墙民居
  B.houseUnit(0, 0.10, -1.85, 7.2, 3.2, 2.85, 0, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true, horseTiers: 3, lanterns: true, rafters: true });
  // 西侧单层厢房
  B.houseUnit(-2.95, 0.10, 1.15, 3.4, 2.0, 1.95, Math.PI / 2, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true });
  // 东侧与南侧白灰青瓦院墙
  B.prism('greybrick', 3.95, 0.10, 1.25, 0.32, 0.55, 4.8);
  B.prism('plaster', 3.95, 0.65, 1.25, 0.28, 1.25, 4.8);
  B.prism('claytile', 3.95, 1.90, 1.25, 0.50, 0.12, 4.9, { wTop: 0.24 });
  for (const sx of [-2.45, 2.45]) {
    B.prism('plaster', sx, 0.10, 3.65, 2.65, 1.75, 0.28);
    B.prism('claytile', sx, 1.85, 3.65, 2.75, 0.12, 0.48, { dTop: 0.22 });
  }
  // 院门瓦罩
  B.prism('timber', 0, 0.10, 3.65, 2.1, 2.15, 0.38);
  B.prism('redlacquer', 0, 0.14, 3.65, 1.55, 1.92, 0.16);
  B.chineseRoof(0, 2.25, 3.65, 3.1, 1.35, 0.62, { mat: 'claytile', style: 'gable', steps: 3, cols: 4, cornerLift: 0.10 });
  B.pineTree(2.15, 0.10, 1.55, 0.72);
  return B;
}

function buildSiteFarmstead() {
  const B = new PbrBuilder('SM_JZG_Site_Farmstead', 'neutral');
  B.prism('rammed_earth', 0, -0.35, 0, 8.8, 0.42, 7.8, { aoBot: 0.64, aoTop: 0.92 });
  B.houseUnit(0, 0.07, -1.55, 6.2, 2.9, 2.05, 0, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true, horseTiers: 2 });
  // 苫草木构偏棚
  B.prism('timber', -2.85, 0.07, 1.55, 1.75, 1.55, 2.05);
  B.chineseRoof(-2.85, 1.62, 1.55, 2.35, 2.65, 0.68, { mat: 'thatch', style: 'gable', steps: 3, cols: 3, cornerLift: 0.05 });
  // 稻草垛与木栅栏
  B.cylinder('thatch', 1.75, 0.07, 1.55, 0.98, 0.84, 0.95, 8);
  B.cylinder('thatch', 1.75, 1.02, 1.55, 1.04, 0.18, 0.72, 8);
  B.palisadeSegment(-1.2, 3.25, 3.8, 3.25, 0.07, 0.92, 0.62);
  return B;
}

/* ================================================================
 * 3. 8 组地块营建建筑 PBR 全面升级 (SM_JZG_Build_*.glb)
 * ================================================================ */

function buildPlotCamp() {
  const B = new PbrBuilder('SM_JZG_Build_Camp_01', 'chushui');
  const R = 7.6;
  B.prism('rammed_earth', 0, -0.35, 0, R * 2 + 1.4, 0.45, R * 2 + 1.4);
  B.palisadeSegment(-R, -R, R, -R, 0.10, 2.15);
  B.palisadeSegment(-R, -R, -R, R, 0.10, 2.15);
  B.palisadeSegment(R, -R, R, R, 0.10, 2.15);
  B.palisadeSegment(-R, R, -2.35, R, 0.10, 2.15);
  B.palisadeSegment(2.35, R, R, R, 0.10, 2.15);
  B.prism('faction_cloth', 0, 2.65, R, 4.8, 0.50, 0.26);
  for (const wx of [-2.65, 2.65]) {
    B.prism('timber', wx, 0.10, R, 1.65, 3.45, 1.65);
    B.chineseRoof(wx, 3.55, R, 2.75, 2.75, 0.96, { mat: 'claytile', style: 'xieshan', steps: 3, cols: 4, cornerLift: 0.18 });
  }
  B.cylinder('cloth_awning', 0, 0.10, -1.55, 2.75, 2.55, 1.85, 8);
  B.cylinder('faction_cloth', 0, 1.95, -1.55, 3.05, 0.20, 2.05, 8);
  B.cylinder('gold_plaque', 0, 3.98, -1.55, 0.26, 0.04, 0.48, 6);
  [[-4.75, -3.65, 0.18], [4.75, -3.65, -0.18], [-4.85, 2.55, 1.45], [4.85, 2.55, -1.45]].forEach(([tx, tz, tr]) => {
    B.campaignTent(tx, 0.10, tz, 0.92, tr);
  });
  B.brazier(0, 0.10, 3.45, 0.96);
  B.factionFlag(3.25, 0.10, 4.95, 5.8, 1.04);
  return B;
}

function buildPlotFort() {
  const B = new PbrBuilder('SM_JZG_Build_Fort_01', 'chushui');
  const R = 8.2;
  B.prism('bluestone', 0, -0.35, 0, R * 2 + 1.6, 0.58, R * 2 + 1.6);
  B.prism('slate_plaza', 0, 0.23, 0, R * 2 - 0.2, 0.10, R * 2 - 0.2);
  B.crenellatedWall(0, 0.23, -R, R * 2, 3.5, 1.50, 0, { flipOut: true });
  B.crenellatedWall(-R, 0.23, 0, R * 2, 3.5, 1.50, Math.PI / 2, { flipOut: true });
  B.crenellatedWall(R, 0.23, 0, R * 2, 3.5, 1.50, Math.PI / 2);
  B.crenellatedWall(-R * 0.62, 0.23, R, R * 0.76, 3.5, 1.50, 0);
  B.crenellatedWall(R * 0.62, 0.23, R, R * 0.76, 3.5, 1.50, 0);
  // 四角青砖石墩碉台
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    B.prism('bluestone', sx * R, 0.23, sz * R, 2.85, 1.45, 2.85, { wTop: 2.60, dTop: 2.60 });
    B.prism('greybrick', sx * R, 1.68, sz * R, 2.55, 2.85, 2.55, { wTop: 2.35, dTop: 2.35 });
    B.prism('bluestone', sx * R, 4.53, sz * R, 2.70, 0.18, 2.70);
  }
  // 拱门门楼 + 开阔中庭 + 后院军议正厅
  B.archedGatehouse(0, 0.23, R, 5.4, 2.8, 3.8, 0, { roofMat: 'claytile', doubleEave: false });
  B.houseUnit(0, 0.30, -3.15, 7.2, 3.8, 2.85, 0, { wallMat: 'plaster_ochre', roofMat: 'claytile', pillars: 4, plaque: true, rafters: true });
  B.factionFlag(5.35, 0.23, 5.35, 6.2, 1.04);
  return B;
}

function buildPlotWatchtower() {
  const B = new PbrBuilder('SM_JZG_Build_Watchtower_01', 'chushui');
  B.prism('bluestone', 0, -0.35, 0, 6.8, 0.45, 6.8);
  B.watchtower(0, 0.10, -0.25, 4.2, 4.2, 0, { roofMat: 'claytile' });
  B.barricade(0, 0.10, 2.75, 3.4, 0.08);
  B.factionFlag(2.25, 0.10, 2.15, 5.4, 0.92);
  return B;
}

function buildPlotGranary() {
  const B = new PbrBuilder('SM_JZG_Build_Granary_01', 'chushui');
  B.prism('bluestone', 0, -0.35, 0, 11.4, 0.48, 9.6);
  for (const gx of [-2.55, 2.25]) {
    B.cylinder('bluestone', gx, 0.13, -1.25, 1.92, 1.85, 0.65, 12);
    B.cylinder('plaster', gx, 0.78, -1.25, 1.82, 1.74, 2.55, 12);
    B.cylinder('claytile', gx, 3.33, -1.25, 2.25, 0.30, 1.62, 12);
    B.cylinder('timber', gx, 4.88, -1.25, 0.50, 0.50, 0.46, 8);
    B.cylinder('claytile', gx, 5.34, -1.25, 0.72, 0.04, 0.48, 8);
  }
  B.cylinder('thatch', -2.65, 0.13, 2.65, 0.85, 0.22, 1.15, 8);
  B.cylinder('thatch', -1.05, 0.13, 2.95, 0.72, 0.18, 0.96, 8);
  B.houseUnit(2.35, 0.13, 2.65, 4.2, 2.4, 1.85, 0, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true });
  B.factionFlag(4.45, 0.13, 3.55, 4.6, 0.88);
  return B;
}

function buildPlotWorkshop() {
  const B = new PbrBuilder('SM_JZG_Build_Workshop_01', 'chushui');
  B.prism('bluestone', 0, -0.35, 0, 11.8, 0.45, 6.6);
  // 兵甲锻造长棚
  B.houseUnit(-1.85, 0.10, -0.35, 6.2, 3.6, 2.35, 0, { wallMat: 'timber', roofMat: 'claytile', pillars: 4, rafters: true });
  // 石砌高炉与烟囱 + 炽热炉膛
  B.prism('bluestone', 3.45, 0.10, -0.65, 2.65, 2.15, 2.55, { wTop: 2.35, dTop: 2.25 });
  B.prism('greybrick', 3.45, 2.25, -0.65, 1.55, 3.25, 1.55, { wTop: 1.05, dTop: 1.05 });
  B.prism('ember_forge', 3.45, 0.35, 0.65, 1.10, 1.05, 0.24, { aoBot: 1, aoTop: 1 });
  // 矿石堆与水冷木桶
  B.cylinder('metal', -3.65, 0.10, 2.25, 0.92, 0.24, 0.72, 7);
  B.cylinder('timber', 1.25, 0.10, 2.25, 0.56, 0.52, 0.92, 9);
  B.factionFlag(4.85, 0.10, 2.15, 4.8, 0.88);
  return B;
}

function buildPlotShopRow2() {
  const B = new PbrBuilder('SM_JZG_Build_ShopRow2_01', 'chushui');
  B.prism('slate_plaza', 0, -0.35, 0, 12.2, 0.42, 7.6);
  // 左右两间错落古镇连排铺面（一间二层挑廊 + 一间单层敞口铺）
  B.houseUnit(-2.85, 0.07, 0.85, 5.2, 3.6, 2.45, 0, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true, horseTiers: 2, plaque: true, lanterns: true });
  B.houseUnit(2.85, 0.07, 0.85, 5.2, 3.6, 3.55, 0, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true, horseTiers: 3, pillars: 4, plaque: true, lanterns: true, rafters: true });
  // 挑檐雨棚与挑廊木栏杆
  B.prism('timber', 2.85, 2.15, 2.95, 5.0, 0.52, 0.12);
  B.prism('timber', -2.85, 0.07, 2.95, 3.8, 0.76, 0.58);
  // 后院矮墙与庭院绿树
  B.prism('plaster', 0, 0.07, -3.45, 11.4, 1.65, 0.28);
  B.prism('claytile', 0, 1.72, -3.45, 11.6, 0.14, 0.48, { dTop: 0.22 });
  B.pineTree(-2.45, 0.07, -2.15, 0.75);
  B.factionFlag(-5.25, 0.07, 2.85, 4.6, 0.82);
  return B;
}

function buildPlotCourtyard3() {
  const B = new PbrBuilder('SM_JZG_Build_Courtyard3_01', 'chushui');
  const R = 7.4;
  B.prism('bluestone', 0, -0.35, 0, R * 2 + 1.0, 0.45, R * 2 + 1.0);
  B.prism('slate_plaza', 0, 0.10, 0, R * 2 - 0.2, 0.08, R * 2 - 0.2);
  // 四周白墙青瓦院墙
  B.prism('plaster', 0, 0.10, -R + 0.2, R * 2, 2.15, 0.32);
  B.prism('claytile', 0, 2.25, -R + 0.2, R * 2 + 0.2, 0.14, 0.56, { dTop: 0.24 });
  for (const sx of [-1, 1]) {
    B.prism('plaster', sx * (R - 0.2), 0.10, 0, 0.32, 2.15, R * 2);
    B.prism('claytile', sx * (R - 0.2), 2.25, 0, 0.56, 0.14, R * 2 + 0.2, { wTop: 0.24 });
    B.prism('plaster', sx * 4.35, 0.10, R - 0.2, 5.7, 1.95, 0.32);
    B.prism('claytile', sx * 4.35, 2.05, R - 0.2, 5.8, 0.14, 0.54, { dTop: 0.24 });
  }
  // 南门楼
  B.prism('redlacquer', 0, 0.10, R - 0.2, 2.65, 2.65, 0.62);
  B.chineseRoof(0, 2.75, R - 0.2, 3.85, 1.85, 0.80, { mat: 'claytile', style: 'xieshan', steps: 3, cols: 4, cornerLift: 0.16 });
  // 正房五间 + 宽敞东西厢房 + 开阔天井庭松
  B.houseUnit(0, 0.18, -4.15, 9.6, 3.6, 3.05, 0, { wallMat: 'plaster', roofMat: 'claytile', horseWalls: true, horseTiers: 3, pillars: 4, lanterns: true, rafters: true });
  for (const sx of [-1, 1]) {
    B.houseUnit(sx * 4.75, 0.18, 1.25, 4.6, 2.4, 2.25, sx > 0 ? -Math.PI / 2 : Math.PI / 2, { wallMat: 'plaster_ochre', roofMat: 'claytile', horseWalls: true });
  }
  B.pineTree(0, 0.18, 1.55, 0.92);
  return B;
}

function buildPlotCity() {
  const B = new PbrBuilder('SM_JZG_Build_City_01', 'chushui');
  const R = 12.6;
  B.prism('bluestone', 0, -0.35, 0, R * 2 + 2.2, 0.65, R * 2 + 2.2);
  B.prism('slate_plaza', 0, 0.30, 0, R * 2 + 0.4, 0.12, R * 2 + 0.4);
  B.prism('bluestone', 0, 0.40, 1.0, 4.4, 0.08, R * 1.85, { tint: [1.06, 1.04, 1.00] });
  B.crenellatedWall(0, 0.40, -R, R * 2, 4.1, 1.80, 0, { flipOut: true });
  B.crenellatedWall(-R, 0.40, 0, R * 2, 4.1, 1.80, Math.PI / 2, { flipOut: true });
  B.crenellatedWall(R, 0.40, 0, R * 2, 4.1, 1.80, Math.PI / 2);
  B.crenellatedWall(-R * 0.64, 0.40, R, R * 0.72, 4.1, 1.80, 0);
  B.crenellatedWall(R * 0.64, 0.40, R, R * 0.72, 4.1, 1.80, 0);
  B.archedGatehouse(0, 0.40, R + 0.25, 7.4, 3.8, 4.6, 0, { roofMat: 'glaze_blue', doubleEave: true });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    B.watchtower(sx * R, 0.40, sz * R, 3.4, 4.6, 0, { roofMat: 'claytile' });
  }
  for (const side of [-1, 1]) {
    B.houseUnit(side * 8.45, 0.40, 0.95, 8.6, 2.5, 2.25, side > 0 ? -Math.PI / 2 : Math.PI / 2, { wallMat: 'plaster_ochre', roofMat: 'claytile', pillars: 4, lanterns: true });
  }
  B.prism('bluestone', 0, 0.40, -4.85, 11.2, 1.25, 6.8);
  B.prism('bluestone', 0, 0.40, -0.85, 3.8, 0.62, 1.35);
  B.houseUnit(0, 1.65, -4.85, 8.8, 5.0, 3.15, 0, {
    plinthH: 0, wallMat: 'plaster', roofMat: 'glaze_blue', roofStyle: 'xieshan',
    pillars: 4, plaque: true, lanterns: true, doubleEave: true, rafters: true
  });
  B.pineTree(-7.6, 0.40, -8.2, 1.12);
  B.pineTree(7.6, 0.40, -8.2, 1.12);
  B.factionFlag(5.65, 0.40, 8.25, 7.4, 1.20);
  B.factionFlag(-5.65, 0.40, 8.25, 7.4, 1.20);
  return B;
}

/* ================================================================
 * 4. 8 组古镇历史地标 PBR 全面升级 (SM_JZG_Landmark_*.glb)
 * ================================================================ */

function buildGuildCompound(name, opts) {
  const B = new PbrBuilder(name, 'neutral');
  const W = opts.w || 13.0, D = opts.d || 14.0;
  const hw = W / 2, hd = D / 2;
  const wallMat = opts.wallMat || 'plaster';
  const roofMat = opts.roofMat || 'glaze_green';

  B.prism('bluestone', 0, -0.35, 0, W + 0.8, 0.65, D + 0.8, { aoBot: 0.60, aoTop: 0.95 });
  B.prism('slate_plaza', 0, 0.30, 0, W - 0.4, 0.08, D - 0.4);
  // 围墙与压顶瓦
  B.prism(wallMat, 0, 0.30, -hd + 0.25, W - 0.4, 2.35, 0.36);
  B.prism('claytile', 0, 2.65, -hd + 0.25, W - 0.2, 0.16, 0.62, { dTop: 0.28 });
  for (const sx of [-1, 1]) {
    B.prism(wallMat, sx * (hw - 0.25), 0.30, 0, 0.36, 2.35, D - 0.4);
    B.prism('claytile', sx * (hw - 0.25), 2.65, 0, 0.62, 0.16, D - 0.2, { wTop: 0.28 });
    B.prism(wallMat, sx * (hw * 0.62), 0.30, hd - 0.25, W * 0.34, 2.25, 0.36);
    B.prism('claytile', sx * (hw * 0.62), 2.55, hd - 0.25, W * 0.35, 0.16, 0.60, { dTop: 0.26 });
  }
  // 后院高台琉璃主殿
  const hz = -D * 0.22;
  const mainW = W * 0.64, mainD = D * 0.32;
  B.prism('bluestone', 0, 0.30, hz, mainW + 1.2, 0.85, mainD + 1.1);
  B.prism('bluestone', 0, 0.30, hz + mainD / 2 + 0.85, 2.6, 0.42, 0.95);
  B.houseUnit(0, 1.15, hz, mainW, mainD, 2.85, 0, {
    plinthH: 0, wallMat: opts.hallWall || wallMat, roofMat, roofStyle: 'xieshan',
    pillars: 4, plaque: true, lanterns: true, doubleEave: !!opts.big, rafters: true
  });

  if (opts.kind === 'shanshan') {
    B.paifang(0, 0.30, hd - 0.95, W * 0.50, 4.4, 0, { roofMat });
    B.operaStage(0, 0.30, D * 0.16, W * 0.38, D * 0.22, 0, roofMat);
    B.bellDrumTower(-W * 0.34, 0.30, D * 0.06, 2.15, 0, false, roofMat);
    B.bellDrumTower(W * 0.34, 0.30, D * 0.06, 2.15, 0, true, roofMat);
  } else {
    // 门楼
    B.prism('redlacquer', 0, 0.30, hd - 0.35, 3.0, 2.65, 1.25);
    B.prism('gold_plaque', 0, 2.35, hd + 0.32, 1.35, 0.42, 0.08);
    B.chineseRoof(0, 2.95, hd - 0.35, 4.3, 2.45, 0.96, { mat: roofMat, style: 'xieshan', steps: 4, cols: 5, cornerLift: 0.24 });
    if (opts.kind === 'yuwang' || opts.kind === 'henan') {
      B.operaStage(0, 0.30, D * 0.14, W * 0.34, D * 0.20, 0, roofMat);
    } else if (opts.kind === 'wanshou') {
      B.hexPavilion(0, 0.30, D * 0.16, 1.75, 2.25, roofMat);
    } else if (opts.kind === 'pinglang') {
      B.houseUnit(0, 0.30, D * 0.14, W * 0.52, D * 0.18, 2.15, 0, { wallMat: 'plaster_ochre', roofMat: 'claytile', pillars: 4 });
    } else if (opts.kind === 'chenghuang') {
      // 照壁 + 双金旗杆 + 青铜香炉
      B.prism('bluestone', 0, 0.30, D * 0.28, W * 0.44, 0.38, 0.72);
      B.prism('vermilion_wall', 0, 0.68, D * 0.28, W * 0.41, 2.05, 0.44);
      B.prism('gold_plaque', 0, 1.15, D * 0.28 + 0.25, W * 0.18, 0.95, 0.06);
      B.chineseRoof(0, 2.73, D * 0.28, W * 0.48, 1.05, 0.48, { mat: roofMat, style: 'xieshan', steps: 3, cols: 4, cornerLift: 0.12 });
      for (const sx of [-1, 1]) {
        B.cylinder('timber', sx * W * 0.32, 0.30, D * 0.30, 0.10, 0.07, 5.4, 7);
        B.cylinder('gold_plaque', sx * W * 0.32, 5.70, D * 0.30, 0.16, 0.03, 0.32, 6);
        B.prism('gold_plaque', sx * W * 0.32 + 0.55, 4.35, D * 0.30, 1.05, 0.85, 0.05);
      }
      B.cylinder('bluestone', 0, 0.30, D * 0.08, 0.68, 0.56, 0.38, 8);
      B.cylinder('metal', 0, 0.68, D * 0.08, 0.52, 0.60, 0.72, 10);
      B.cylinder('gold_plaque', 0, 1.40, D * 0.08, 0.66, 0.38, 0.35, 10);
    }
  }
  return B;
}

function buildLandmarkMarket() {
  const B = new PbrBuilder('SM_JZG_Landmark_Market', 'neutral');
  B.prism('slate_plaza', 0, -0.35, 0, 14.2, 0.45, 9.6, { aoBot: 0.64, aoTop: 0.94 });
  // 正面四柱红漆集市牌坊
  B.paifang(0, 0.10, 3.85, 6.2, 4.2, 0, { roofMat: 'claytile' });
  // 双排八座布棚货摊
  const tints = [[1.0, 0.88, 0.82], [0.85, 0.94, 0.98], [1.0, 0.96, 0.80], [0.88, 0.96, 0.86]];
  let n = 0;
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 4; k++) {
      const sx = -4.65 + k * 3.10, sz = -2.35 + row * 3.35;
      const t = tints[n++ % tints.length];
      for (const px of [-0.95, 0.95]) for (const pz of [-0.75, 0.75]) {
        B.cylinder('timber', sx + px, 0.10, sz + pz, 0.08, 0.075, 1.85, 6);
      }
      B.chineseRoof(sx, 1.95, sz, 2.55, 2.15, 0.58, { mat: 'cloth_awning', style: 'gable', steps: 3, cols: 3, cornerLift: 0.04, noRidge: true, tint: t });
      B.prism('timber', sx, 0.10, sz + 0.35, 1.85, 0.78, 0.68);
      B.cylinder('plaster_ochre', sx - 0.52, 0.88, sz + 0.35, 0.22, 0.18, 0.34, 7);
      B.cylinder('redlacquer', sx + 0.05, 0.88, sz + 0.35, 0.19, 0.17, 0.28, 7);
      B.cylinder('pine_foliage', sx + 0.55, 0.88, sz + 0.35, 0.24, 0.20, 0.26, 7);
    }
  }
  return B;
}

function buildLandmarkSanshengbei() {
  const B = new PbrBuilder('SM_JZG_Landmark_Sanshengbei', 'neutral');
  // 三级八角青石碑坛
  B.cylinder('bluestone', 0, -0.35, 0, 4.4, 4.1, 0.62, 8);
  B.cylinder('bluestone', 0, 0.27, 0, 3.6, 3.4, 0.32, 8);
  B.prism('bluestone', 0, -0.10, 3.65, 1.85, 0.68, 1.15);
  // 中央三省界碑（石龟座 + 碑身 + 碑首）
  B.prism('bluestone', 0, 0.59, 0, 1.35, 0.48, 0.92);
  B.prism('slate_plaza', 0, 1.07, 0, 0.98, 2.45, 0.42);
  B.prism('gold_plaque', 0, 1.45, 0.23, 0.56, 1.65, 0.04);
  B.prism('bluestone', 0, 3.52, 0, 1.12, 0.42, 0.54, { wTop: 0.72, dTop: 0.34 });
  // 四角红漆柱歇山碑亭
  for (const cx of [-2.05, 2.05]) for (const cz of [-2.05, 2.05]) {
    B.cylinder('bluestone', cx, 0.59, cz, 0.26, 0.21, 0.22, 8);
    B.cylinder('redlacquer', cx, 0.81, cz, 0.16, 0.15, 3.55, 8);
  }
  B.prism('redlacquer', 0, 4.05, 0, 4.35, 0.32, 4.35);
  B.chineseRoof(0, 4.36, 0, 6.2, 6.2, 1.85, { mat: 'claytile', style: 'xieshan', steps: 5, cols: 6, cornerLift: 0.42, rafters: true });
  B.cylinder('gold_plaque', 0, 6.25, 0, 0.22, 0.03, 0.55, 7);
  return B;
}

/* ================================================================
 * 5. 6 组主城雄关地标 PBR 全面升级 (SM_JZG_Landmark_*.glb)
 * ================================================================ */

function buildLandmarkCitadel(name, factionId, roofMat) {
  const B = new PbrBuilder(name, factionId);
  const R = 13.6;
  B.prism('bluestone', 0, -0.35, 0, R * 2 + 2.4, 0.72, R * 2 + 2.4);
  B.prism('slate_plaza', 0, 0.37, 0, R * 2 + 0.4, 0.12, R * 2 + 0.4);
  // 宽阔中轴御道（直通帅殿须弥台）
  B.prism('bluestone', 0, 0.46, 1.2, 4.6, 0.08, R * 1.82, { tint: [1.06, 1.04, 1.00] });
  // 四面雄伟收分青砖主城墙
  B.crenellatedWall(0, 0.37, -R, R * 2, 4.4, 1.90, 0, { flipOut: true });
  B.crenellatedWall(-R, 0.37, 0, R * 2, 4.4, 1.90, Math.PI / 2, { flipOut: true });
  B.crenellatedWall(R, 0.37, 0, R * 2, 4.4, 1.90, Math.PI / 2);
  B.crenellatedWall(-R * 0.64, 0.37, R, R * 0.72, 4.4, 1.90, 0);
  B.crenellatedWall(R * 0.64, 0.37, R, R * 0.72, 4.4, 1.90, 0);
  // 四角宏伟重檐角楼
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    B.watchtower(sx * R, 0.37, sz * R, 3.6, 5.0, 0, { roofMat: 'claytile' });
  }
  // 宏大瓮城主城门
  B.archedGatehouse(0, 0.37, R + 0.30, 8.2, 4.2, 4.9, 0, { roofMat, doubleEave: true });
  // 东西配殿厢房（宽裕退让至 ±9.1m，与城墙及正殿均留足开敞通道）
  for (const side of [-1, 1]) {
    B.houseUnit(side * 9.15, 0.46, 1.05, 9.2, 2.75, 2.45, side > 0 ? -Math.PI / 2 : Math.PI / 2, {
      wallMat: 'plaster_ochre', roofMat: 'claytile', pillars: 4, lanterns: true
    });
  }
  // 宽敞前庭广场中央青铜礼鼎
  B.cylinder('bluestone', 0, 0.46, 2.85, 0.85, 0.70, 0.42, 8);
  B.cylinder('metal', 0, 0.88, 2.85, 0.62, 0.74, 0.88, 8);
  // 后院宏伟双层须弥高台重檐帅府正殿
  B.prism('bluestone', 0, 0.46, -5.55, 12.2, 0.72, 7.6);
  B.prism('bluestone', 0, 1.18, -5.55, 11.2, 0.65, 6.8);
  B.prism('bluestone', 0, 0.46, -1.05, 4.2, 0.72, 1.65);
  B.houseUnit(0, 1.83, -5.55, 9.6, 5.2, 3.35, 0, {
    plinthH: 0, wallMat: 'plaster', roofMat, roofStyle: 'xieshan',
    pillars: 4, plaque: true, lanterns: true, doubleEave: true, rafters: true
  });
  // 后院四角苍松与前庭高耸帅旗
  B.pineTree(-8.8, 0.46, -8.8, 1.25);
  B.pineTree(8.8, 0.46, -8.8, 1.25);
  B.factionFlag(6.45, 0.37, 8.85, 7.8, 1.24);
  B.factionFlag(-6.45, 0.37, 8.85, 7.8, 1.24);
  return B;
}

function buildLandmarkPass(name, factionId, roofMat, variant) {
  const B = new PbrBuilder(name, factionId);
  B.prism('bluestone', 0, -0.35, 0, 20.8, 0.58, 9.8);
  B.archedGatehouse(0, 0.23, -0.35, 9.4, 5.4, 5.0, 0, { roofMat, doubleEave: true });
  B.crenellatedWall(-7.35, 0.23, -0.35, 5.2, 4.2, 2.7, 0);
  B.crenellatedWall(7.35, 0.23, -0.35, 5.2, 4.2, 2.7, 0);
  if (variant === 'flank_towers') {
    B.watchtower(-9.35, 0.23, 0.35, 3.1, 4.6, 0, { roofMat });
    B.watchtower(9.35, 0.23, 0.35, 3.1, 4.6, 0, { roofMat });
  } else {
    for (const sx of [-1, 1]) {
      B.prism('bluestone', sx * 9.45, 0.23, 0.55, 2.95, 1.85, 3.8, { wTop: 2.70, dTop: 3.55 });
      B.prism('greybrick', sx * 9.45, 2.08, 0.55, 2.65, 2.65, 3.4, { wTop: 2.40, dTop: 3.15 });
      B.prism('bluestone', sx * 9.45, 4.73, 0.55, 2.85, 0.18, 3.55);
    }
  }
  B.barricade(-4.2, 0.23, 4.15, 2.85, 0.25);
  B.barricade(4.2, 0.23, 4.15, 2.85, -0.25);
  B.brazier(7.65, 4.91, 0.55, 1.02);
  B.factionFlag(4.55, 5.23, 1.55, 4.6, 1.05);
  B.factionFlag(-4.55, 5.23, 1.55, 4.6, 1.05);
  return B;
}

/* ================================================================
 * 6. 标准 PBR glTF 2.0 (.glb) 导出器（支持 baseColorFactor / emissive）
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
      if (!mSet) throw new Error(`Unknown PBR material set: ${matName}`);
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
        matDef.pbrMetallicRoughness.baseColorFactor = FACTION_RGB[builder.defaultFaction] || FACTION_RGB.qinchuan;
      }
      if (matName === 'ember_forge') {
        matDef.emissiveFactor = [0.55, 0.20, 0.04];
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
    for (let i = 0; i < posArr.length; i += 3) {
      const vx = posArr[i], vy = posArr[i + 1], vz = posArr[i + 2];
      if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) nanCount++;
      if (vx < pMinX) pMinX = vx; if (vy < pMinY) pMinY = vy; if (vz < pMinZ) pMinZ = vz;
      if (vx > pMaxX) pMaxX = vx; if (vy > pMaxY) pMaxY = vy; if (vz > pMaxZ) pMaxZ = vz;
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

    primitives.push({
      attributes: { POSITION: accPos, NORMAL: accNor, TEXCOORD_0: accUv, COLOR_0: accCol },
      material: matIdx,
      mode: 4
    });
  }

  const binBuf = Buffer.concat(binParts);
  const gltf = {
    asset: { version: '2.0', generator: 'Jingziguan V3 PBR Building Upgrade Pipeline' },
    scene: 0,
    scenes: [{ name: builder.name, nodes: [0] }],
    nodes: [{ name: builder.name, mesh: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images, textures, materials,
    meshes: [{ name: builder.name, primitives }],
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
  const qaIssues = [];
  if (nanCount > 0) qaIssues.push(`nan_verts=${nanCount}`);
  if (minY > 0.05) qaIssues.push(`floating_ground_y=${minY.toFixed(2)}`);

  return {
    name: builder.name,
    file: path.relative(WAR_V3_DIR, outPath).replace(/\\/g, '/'),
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
 * 7. 主执行流程：烘焙 PBR 贴图 -> 全面导出 36 组 PBR 建筑 GLB -> QA 校验
 * ================================================================ */
console.log('1) Generating all 23 measured PBR material texture sets...');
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

console.log('2) Building & exporting 36 upgraded PBR building GLB assets...');

// A. 14 组战场据点（直接覆盖 app/public/war-v3/assets/*.glb）
const siteJobs = [
  { id: 'pass', name: '桥头关隘', b: buildSitePass() },
  { id: 'waterfort', name: '水寨', b: buildSiteWaterfort() },
  { id: 'village', name: '屯粮庄', b: buildSiteVillage() },
  { id: 'town', name: '驿站', b: buildSiteTown() },
  { id: 'house_cluster', name: '村落', b: buildSiteHouseCluster() },
  { id: 'mine', name: '兵甲铁坊', b: buildSiteMine() },
  { id: 'camp', name: '行军大营', b: buildSiteCamp() },
  { id: 'capital', name: '帅府城池', b: buildSiteCapital() },
  { id: 'outpost', name: '山寨烽燧', b: buildSiteOutpost() },
  { id: 'bastion', name: '双楼戍寨', b: buildSiteBastion() },
  { id: 'muster', name: '集结校场', b: buildSiteMuster() },
  { id: 'streetfront', name: '沿街铺面', b: buildSiteStreetfront() },
  { id: 'homestead', name: '村居合院', b: buildSiteHomestead() },
  { id: 'farmstead', name: '田边农舍', b: buildSiteFarmstead() }
];

// B. 8 组营建建筑 + 14 组古镇地标与主城雄关（输出至 app/public/war-v3/pbr-assets/）
const pbrJobs = [
  { id: 'scene_camp', file: 'SM_JZG_Build_Camp_01.glb', b: buildPlotCamp() },
  { id: 'scene_fort', file: 'SM_JZG_Build_Fort_01.glb', b: buildPlotFort() },
  { id: 'scene_watchtower', file: 'SM_JZG_Build_Watchtower_01.glb', b: buildPlotWatchtower() },
  { id: 'scene_granary', file: 'SM_JZG_Build_Granary_01.glb', b: buildPlotGranary() },
  { id: 'scene_workshop', file: 'SM_JZG_Build_Workshop_01.glb', b: buildPlotWorkshop() },
  { id: 'scene_shop', file: 'SM_JZG_Build_ShopRow2_01.glb', b: buildPlotShopRow2() },
  { id: 'scene_courtyard', file: 'SM_JZG_Build_Courtyard3_01.glb', b: buildPlotCourtyard3() },
  { id: 'scene_city', file: 'SM_JZG_Build_City_01.glb', b: buildPlotCity() },

  { id: 'town_shanshan', file: 'SM_JZG_Landmark_Shanshan.glb', b: buildGuildCompound('SM_JZG_Landmark_Shanshan', { kind: 'shanshan', wallMat: 'plaster_ochre', roofMat: 'glaze_green', big: true, w: 19.2, d: 20.8 }) },
  { id: 'town_yuwang', file: 'SM_JZG_Landmark_Yuwang.glb', b: buildGuildCompound('SM_JZG_Landmark_Yuwang', { kind: 'yuwang', wallMat: 'plaster', roofMat: 'glaze_blue', big: false, w: 17.6, d: 19.0 }) },
  { id: 'town_wanshou', file: 'SM_JZG_Landmark_Wanshou.glb', b: buildGuildCompound('SM_JZG_Landmark_Wanshou', { kind: 'wanshou', wallMat: 'plaster', roofMat: 'glaze_green', big: false, w: 17.6, d: 19.0 }) },
  { id: 'town_pinglang', file: 'SM_JZG_Landmark_Pinglang.glb', b: buildGuildCompound('SM_JZG_Landmark_Pinglang', { kind: 'pinglang', wallMat: 'plaster_ochre', roofMat: 'glaze_blue', big: true, w: 18.4, d: 19.8 }) },
  { id: 'town_henan', file: 'SM_JZG_Landmark_Henan.glb', b: buildGuildCompound('SM_JZG_Landmark_Henan', { kind: 'henan', wallMat: 'plaster', roofMat: 'glaze_green', big: false, w: 17.2, d: 18.6 }) },
  { id: 'town_chenghuang', file: 'SM_JZG_Landmark_Chenghuang.glb', b: buildGuildCompound('SM_JZG_Landmark_Chenghuang', { kind: 'chenghuang', wallMat: 'vermilion_wall', hallWall: 'vermilion_wall', roofMat: 'glaze_gold', big: true, w: 18.8, d: 20.2 }) },
  { id: 'town_market', file: 'SM_JZG_Landmark_Market.glb', b: buildLandmarkMarket() },
  { id: 'town_sanshengbei', file: 'SM_JZG_Landmark_Sanshengbei.glb', b: buildLandmarkSanshengbei() },

  { id: 'town_bailang_city', file: 'SM_JZG_Landmark_BailangCity.glb', b: buildLandmarkCitadel('SM_JZG_Landmark_BailangCity', 'qinchuan', 'glaze_crimson') },
  { id: 'town_jzg_city', file: 'SM_JZG_Landmark_JzgCity.glb', b: buildLandmarkCitadel('SM_JZG_Landmark_JzgCity', 'chushui', 'glaze_blue') },
  { id: 'town_danyang_city', file: 'SM_JZG_Landmark_DanyangCity.glb', b: buildLandmarkCitadel('SM_JZG_Landmark_DanyangCity', 'shangluo', 'glaze_gold') },
  { id: 'town_sansheng_pass', file: 'SM_JZG_Landmark_SanshengPass.glb', b: buildLandmarkPass('SM_JZG_Landmark_SanshengPass', 'qinchuan', 'claytile', 'bastion') },
  { id: 'town_hexi_pass', file: 'SM_JZG_Landmark_HexiPass.glb', b: buildLandmarkPass('SM_JZG_Landmark_HexiPass', 'qinchuan', 'claytile', 'flank_towers') },
  { id: 'town_qiaotou_fort', file: 'SM_JZG_Landmark_QiaotouFort.glb', b: buildLandmarkPass('SM_JZG_Landmark_QiaotouFort', 'chushui', 'glaze_blue', 'flank_towers') }
];

const report = [];
const siteMetrics = new Map();

for (const job of siteJobs) {
  const outPath = path.join(ASSETS_DIR, `${job.id}.glb`);
  const res = exportPbrGlb(job.b, matSets, outPath);
  res.id = job.id;
  siteMetrics.set(job.id, res);
  report.push(res);
}

for (const job of pbrJobs) {
  const outPath = path.join(PBR_ASSETS_DIR, job.file);
  const res = exportPbrGlb(job.b, matSets, outPath);
  res.id = job.id;
  fs.copyFileSync(outPath, path.join(ART_ASSETS_DIR, job.file));
  report.push(res);
}

// 更新 app/public/war-v3/assets/manifest.json（保留 5 组兵种，刷新 14 组升级后的 PBR 建筑元数据）
const assetsManifestPath = path.join(ASSETS_DIR, 'manifest.json');
const oldManifest = fs.existsSync(assetsManifestPath) ? JSON.parse(fs.readFileSync(assetsManifestPath, 'utf8')) : [];
const unitsOnly = oldManifest.filter((m) => String(m.id).startsWith('unit_'));
const updatedManifest = unitsOnly.concat(siteJobs.map((job) => {
  const m = siteMetrics.get(job.id);
  return {
    id: job.id,
    name: job.name,
    category: '战场建筑 (PBR)',
    file: `assets/${job.id}.glb`,
    pbr: true,
    materials: m.materials,
    dimsM: m.dimsM,
    minY: m.minY,
    bytes: m.bytes,
    vertices: m.vertices,
    triangles: m.triangles
  };
}));
fs.writeFileSync(assetsManifestPath, JSON.stringify(updatedManifest, null, 2), 'utf8');

// 写出升级 QA 报告
const qaPath = path.join(PBR_ASSETS_DIR, 'upgrade-qa-report.json');
fs.writeFileSync(qaPath, JSON.stringify({
  generatedAt: new Date().toISOString(),
  pbrTextures: texReport,
  upgradedBuildings: report
}, null, 2), 'utf8');

console.log('\n=== PBR TEXTURE QA ===');
let texFail = 0;
texReport.forEach((t) => {
  if (!t.pass) texFail++;
  console.log(`  [${t.pass ? 'PASS' : 'FAIL'}] ${t.name.padEnd(16)} ${t.size}  lum=${t.albedoLum}  rough=${t.roughMean}±${t.roughStd}  norB=${t.normalBlue}${t.issues.length ? '  ' + t.issues.join(',') : ''}`);
});

console.log('\n=== UPGRADED PBR BUILDING GLB QA (36 ASSETS) ===');
let assetFail = 0;
report.forEach((a) => {
  if (!a.pass) assetFail++;
  console.log(`  [${a.pass ? 'PASS' : 'FAIL'}] ${a.file.padEnd(46)} ${String(a.triangles).padStart(5)} tris  ${String(a.kb).padStart(7)} KB  mats=${a.materials}  dims=${a.dimsM.join('x')}m  minY=${a.minY}`);
});

if (texFail > 0 || assetFail > 0) {
  console.error(`\nQA FAILED: texFail=${texFail}, assetFail=${assetFail}`);
  process.exit(1);
}
console.log(`\nALL QA PASSED: ${texReport.length} PBR texture sets, ${report.length} upgraded PBR building GLBs.`);
