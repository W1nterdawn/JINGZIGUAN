'use strict';

/* Jingziguan V3 Art Lab — 专业程序化 PBR 贴图烘焙器
 * 输出严格符合 glTF 2.0 & blender-pbr-materials 规范的 PNG 贴图组：
 *   - *_basecolor.png (sRGB, 无烘焙光照, 非金属亮度严控在 55~225)
 *   - *_normal.png    (Linear/Non-Color, OpenGL Y+ 切线空间法线, 均值约 128,128,255)
 *   - *_orm.png       (Linear/Non-Color, R=AmbientOcclusion, G=Roughness, B=Metallic)
 *
 * 零外部依赖：内置标准 zlib PNG 编码器 + 分形值噪声 / 砖石 / 筒瓦 / 木纹 / 秦岭山地高度场生成器。
 */
const zlib = require('zlib');

/* ---------------- 确定性哈希与分形噪声 ---------------- */
function hash2(x, y, seed) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed || 0, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(u, v, freqX, freqY, seed) {
  const x = ((u % 1) + 1) % 1 * freqX;
  const y = ((v % 1) + 1) % 1 * freqY;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = (x0 + 1) % freqX, y1 = (y0 + 1) % freqY;
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

function fbmTile(u, v, baseFreq, octaves, seed) {
  let sum = 0, amp = 0.5, norm = 0, f = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, f, f, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

/* ---------------- 轻量级标准 PNG 编码器 ---------------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  // 使用 RGB (colorType=2) 编码不透明 PBR 贴图，直接减少 25%+ GLB 体积
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      const di = rowOff + 1 + x * 3;
      raw[di] = rgba[si];
      raw[di + 1] = rgba[si + 1];
      raw[di + 2] = rgba[si + 2];
    }
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

/* ---------------- 从高度场计算 OpenGL Y+ 切线空间法线 ---------------- */
function heightToNormalRGBA(w, h, heightField, strength, tileable) {
  const out = Buffer.alloc(w * h * 4);
  const sample = (x, y) => {
    const xx = tileable ? ((x % w) + w) % w : clamp(x, 0, w - 1);
    const yy = tileable ? ((y % h) + h) % h : clamp(y, 0, h - 1);
    return heightField[yy * w + xx];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Sobel 3x3 梯度，抗锯齿且细腻
      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y), r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      // OpenGL Y+: 图像 Y 向下增加，对应 UV 的 V 向上需反向
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const i = (y * w + x) * 4;
      out[i] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
      out[i + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
      out[i + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

/* ---------------- PBR 贴图 QA 体检 ---------------- */
function inspectTextureSet(name, w, h, bc, nor, orm, isMetal) {
  let lumSum = 0, rSum = 0, rSq = 0, bSum = 0;
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const lum = 0.2126 * bc[o] + 0.7152 * bc[o + 1] + 0.0722 * bc[o + 2];
    lumSum += lum;
    const rough = orm[o + 1] / 255;
    rSum += rough;
    rSq += rough * rough;
    bSum += nor[o + 2];
  }
  const lumAvg = lumSum / n;
  const roughMean = rSum / n;
  const roughStd = Math.sqrt(Math.max(0, rSq / n - roughMean * roughMean));
  const normalBlueAvg = bSum / n;
  const issues = [];
  if (!isMetal && (lumAvg < 45 || lumAvg > 230)) issues.push(`albedo_lum=${lumAvg.toFixed(1)}`);
  if (roughStd < 0.03) issues.push(`flat_roughness_std=${roughStd.toFixed(3)}`);
  if (normalBlueAvg < 195) issues.push(`bad_normal_blue=${normalBlueAvg.toFixed(1)}`);
  return {
    name, size: `${w}x${h}`,
    albedoLum: +lumAvg.toFixed(1),
    roughMean: +roughMean.toFixed(3),
    roughStd: +roughStd.toFixed(3),
    normalBlue: +normalBlueAvg.toFixed(1),
    pass: issues.length === 0,
    issues
  };
}

function finalizeSet(name, w, h, bc, hf, orm, normalStrength, tileable, isMetal) {
  const nor = heightToNormalRGBA(w, h, hf, normalStrength, tileable);
  const qa = inspectTextureSet(name, w, h, bc, nor, orm, isMetal);
  return {
    name,
    width: w,
    height: h,
    baseColorPng: encodePNG(w, h, bc),
    normalPng: encodePNG(w, h, nor),
    ormPng: encodePNG(w, h, orm),
    qa
  };
}

/* ================================================================
 * 材质 1：青石条石砌筑（城门台基 / 拱券 / 城墙勒脚 / 民居石基）
 * ================================================================ */
function genBluestone(size = 512) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  const rows = 6, cols = 3;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const rowF = v * rows;
      const rowI = Math.floor(rowF);
      const ry = rowF - rowI;
      const offset = (rowI % 2) * 0.5;
      const colF = ((u * cols + offset) % cols);
      const colI = Math.floor(colF);
      const rx = colF - colI;

      const blockSeed = rowI * 31 + colI * 17;
      const tone = hash2(colI, rowI, 11);
      const micro = fbmTile(u, v, 16, 4, 23);
      const chisel = fbmTile(u * 2, v, 32, 3, 47);
      const mossMask = smoothstep(0.60, 0.88, fbmTile(u, v, 6, 3, 91)) * smoothstep(0.55, 0.95, v);

      // 灰浆凹缝与条石倒角
      const edgeNoise = (micro - 0.5) * 0.03;
      const gx = Math.min(rx, 1 - rx) + edgeNoise;
      const gy = Math.min(ry, 1 - ry) + edgeNoise * 1.3;
      const mortar = 1 - smoothstep(0.018, 0.055, Math.min(gx * 1.4, gy));

      // 高度场：条石微鼓 + 凿纹 + 倒角灰缝
      const bevel = smoothstep(0.02, 0.09, gx) * smoothstep(0.02, 0.11, gy);
      const hVal = (1 - mortar) * (0.58 + 0.18 * tone + 0.14 * chisel + 0.10 * bevel) + mortar * (0.14 + 0.06 * micro);
      hf[y * w + x] = hVal;

      // Albedo：冷灰青石 + 暖土灰浆 + 缝隙微苔
      let r = lerp(116, 152, tone) + (micro - 0.5) * 24 + (chisel - 0.5) * 14;
      let g = lerp(119, 151, tone) + (micro - 0.5) * 22 + (chisel - 0.5) * 13;
      let b = lerp(114, 144, tone) + (micro - 0.5) * 20 + (chisel - 0.5) * 12;
      // 灰浆色
      r = lerp(r, 94 + micro * 16, mortar);
      g = lerp(g, 92 + micro * 16, mortar);
      b = lerp(b, 84 + micro * 14, mortar);
      // 苔藓与墙脚潮湿返暗
      const damp = smoothstep(0.65, 1.0, v) * 0.22;
      r = lerp(r, 76, mossMask * 0.65) * (1 - damp);
      g = lerp(g, 92, mossMask * 0.65) * (1 - damp * 0.85);
      b = lerp(b, 64, mossMask * 0.65) * (1 - damp);

      // ORM: AO 在灰缝与凹槽处变暗，Roughness 在凿面/苔藓/潮湿处拉开层次
      const ao = clamp(lerp(0.88 + 0.12 * micro, 0.34, mortar) * (1 - damp * 0.4), 0.2, 1.0);
      const rough = clamp(lerp(0.76 + (micro - 0.5) * 0.22 - damp * 0.18, 0.94, mortar), 0.52, 0.97);

      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 225);
      bc[i + 1] = clamp(Math.round(g), 48, 225);
      bc[i + 2] = clamp(Math.round(b), 48, 225);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255);
      orm[i + 1] = Math.round(rough * 255);
      orm[i + 2] = 0; // dielectric
      orm[i + 3] = 255;
    }
  }
  return finalizeSet('bluestone', w, h, bc, hf, orm, 2.8, true, false);
}

/* ================================================================
 * 材质 2：豫鄂陕古建青砖墙（城墙墙身 / 关台 / 民居砖墙）
 * ================================================================ */
function genGreyBrick(size = 512) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  const rows = 16, cols = 8;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const rowF = v * rows;
      const rowI = Math.floor(rowF);
      const ry = rowF - rowI;
      const offset = (rowI % 2) * 0.5;
      const colF = (u * cols + offset) % cols;
      const colI = Math.floor(colF);
      const rx = colF - colI;

      const tone = hash2(colI, rowI, 107);
      const tintWarm = hash2(colI + 13, rowI + 7, 131);
      const fine = fbmTile(u, v, 24, 4, 59);
      const streak = fbmTile(u * 1.5, v * 0.25, 8, 3, 173); // 纵向雨水挂灰

      const j = (fine - 0.5) * 0.04;
      const mortar = 1 - smoothstep(0.03, 0.09, Math.min((Math.min(rx, 1 - rx) + j) * 1.5, Math.min(ry, 1 - ry) + j));
      const hVal = (1 - mortar) * (0.64 + 0.16 * tone + 0.12 * fine) + mortar * (0.18 + 0.05 * fine);
      hf[y * w + x] = hVal;

      let r = lerp(98, 136, tone) + (tintWarm - 0.5) * 14 + (fine - 0.5) * 20;
      let g = lerp(103, 139, tone) + (tintWarm - 0.5) * 10 + (fine - 0.5) * 18;
      let b = lerp(109, 145, tone) + (fine - 0.5) * 18;
      // 浅白灰浆缝
      r = lerp(r, 152 + fine * 14, mortar);
      g = lerp(g, 149 + fine * 14, mortar);
      b = lerp(b, 141 + fine * 12, mortar);
      // 纵向雨水风化渍 + 底部返潮
      const grime = smoothstep(0.52, 0.85, streak) * 0.18 + smoothstep(0.75, 1.0, v) * 0.18;
      r *= (1 - grime); g *= (1 - grime * 0.95); b *= (1 - grime * 0.9);

      const ao = clamp(lerp(0.90 + 0.10 * fine, 0.42, mortar) * (1 - grime * 0.4), 0.25, 1.0);
      const rough = clamp(0.80 + (fine - 0.5) * 0.22 + mortar * 0.12 - grime * 0.12, 0.60, 0.98);

      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 220);
      bc[i + 1] = clamp(Math.round(g), 48, 220);
      bc[i + 2] = clamp(Math.round(b), 48, 220);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255);
      orm[i + 1] = Math.round(rough * 255);
      orm[i + 2] = 0;
      orm[i + 3] = 255;
    }
  }
  return finalizeSet('greybrick', w, h, bc, hf, orm, 2.4, true, false);
}

/* ================================================================
 * 材质 3：中式筒瓦/板瓦屋面（真实弧形瓦垄 + 横向瓦缝 + 包浆磨损）
 * ================================================================ */
function genClayTile(size = 512) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  const flutes = 16; // U 向 16 列筒瓦
  const courses = 10; // V 向 10 排叠瓦

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const colF = u * flutes;
      const colI = Math.floor(colF);
      const cu = colF - colI;
      const rowF = v * courses;
      const rowI = Math.floor(rowF);
      const cv = rowF - rowI;

      // 半圆筒瓦高度剖面 + 阶梯搭接
      const arch = Math.sin(cu * Math.PI);
      const archSharp = Math.pow(arch, 0.65);
      const stepOverlap = 1 - cv * 0.32;
      const groove = 1 - smoothstep(0.04, 0.14, Math.min(cu, 1 - cu));
      const seam = 1 - smoothstep(0.02, 0.08, cv);
      const weather = fbmTile(u, v, 12, 4, 211);
      const tone = hash2(colI, rowI, 229);

      const hVal = clamp(archSharp * 0.72 * stepOverlap + (weather - 0.5) * 0.08 - seam * 0.25, 0, 1);
      hf[y * w + x] = hVal;

      // 黛青瓦色：瓦脊略亮微带暖灰尘，瓦沟略深微青苔
      let r = lerp(64, 88, tone) + archSharp * 14 + (weather - 0.5) * 18;
      let g = lerp(70, 94, tone) + archSharp * 14 + (weather - 0.5) * 18;
      let b = lerp(78, 102, tone) + archSharp * 12 + (weather - 0.5) * 16;
      const dust = smoothstep(0.55, 0.88, weather) * 0.25;
      r = lerp(r, 118, dust * (1 - groove * 0.5));
      g = lerp(g, 116, dust * (1 - groove * 0.5));
      b = lerp(b, 104, dust * (1 - groove * 0.5));
      // 瓦沟深色积垢
      const dark = Math.max(groove * 0.32, seam * 0.38);
      r *= (1 - dark); g *= (1 - dark); b *= (1 - dark);

      const ao = clamp(1 - groove * 0.58 - seam * 0.35, 0.22, 1.0);
      // 筒瓦脊被雨水冲刷略润（rough ~0.58），瓦沟灰尘粗糙（~0.88）
      const rough = clamp(0.62 + (1 - archSharp) * 0.22 + (weather - 0.5) * 0.18 + dust * 0.14, 0.46, 0.94);

      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 42, 195);
      bc[i + 1] = clamp(Math.round(g), 45, 195);
      bc[i + 2] = clamp(Math.round(b), 48, 200);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255);
      orm[i + 1] = Math.round(rough * 255);
      orm[i + 2] = 0;
      orm[i + 3] = 255;
    }
  }
  return finalizeSet('claytile', w, h, bc, hf, orm, 3.6, true, false);
}

/* ================================================================
 * 材质 4：风化白灰抹面墙（民居墙体 & 马头墙，拒绝死白塑料）
 * ================================================================ */
function genPlaster(size = 512) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const broad = fbmTile(u, v, 6, 4, 307);
      const trowel = fbmTile(u, v, 20, 4, 313);
      const streak = fbmTile(u * 2, v * 0.3, 8, 3, 331);
      const baseDamp = smoothstep(0.68, 1.0, v) * (0.45 + 0.55 * broad);
      const eaveStain = smoothstep(0.18, 0.0, v) * smoothstep(0.35, 0.78, streak) * 0.35;

      hf[y * w + x] = 0.55 + (broad - 0.5) * 0.14 + (trowel - 0.5) * 0.12 - baseDamp * 0.08;

      // 暖米白灰泥（严控 sRGB ~185-222，细腻温润无“泡沫粗糙感”）
      let r = 216 + (broad - 0.5) * 18 + (trowel - 0.5) * 8;
      let g = 210 + (broad - 0.5) * 16 + (trowel - 0.5) * 8;
      let b = 197 + (broad - 0.5) * 15 + (trowel - 0.5) * 7;
      // 墙脚返潮泥灰 + 檐下水痕
      r = lerp(r, 148, baseDamp * 0.52) * (1 - eaveStain * 0.22);
      g = lerp(g, 142, baseDamp * 0.50) * (1 - eaveStain * 0.22);
      b = lerp(b, 130, baseDamp * 0.48) * (1 - eaveStain * 0.20);

      const ao = clamp(1 - baseDamp * 0.34 - eaveStain * 0.24 - (0.5 - trowel) * 0.10, 0.48, 1.0);
      const rough = clamp(0.84 + (trowel - 0.5) * 0.18 + (broad - 0.5) * 0.16 - baseDamp * 0.16, 0.62, 0.98);

      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 95, 224);
      bc[i + 1] = clamp(Math.round(g), 90, 220);
      bc[i + 2] = clamp(Math.round(b), 82, 208);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255);
      orm[i + 1] = Math.round(rough * 255);
      orm[i + 2] = 0;
      orm[i + 3] = 255;
    }
  }
  return finalizeSet('plaster', w, h, bc, hf, orm, 0.95, true, false);
}

/* ================================================================
 * 材质 5：风化老杉木（梁柱/门窗/檐椽）& 材质 6：沉稳古建朱漆
 * ================================================================ */
function genWood(name, baseRGB, roughBase, seed, size = 512) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  const planks = 6;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const pF = u * planks;
      const pI = Math.floor(pF);
      const pu = pF - pI;
      const plankTone = hash2(pI, 0, seed);
      const seam = 1 - smoothstep(0.015, 0.045, Math.min(pu, 1 - pu));

      // 纵向拉长木纤维纹理
      const warp = fbmTile(u, v, 8, 3, seed + 19) * 0.18;
      const grain = Math.sin((u * 48 + warp * 12) * Math.PI * 2) * 0.5 + 0.5;
      const fine = fbmTile(u * 4, v * 0.5, 16, 4, seed + 41);
      const wear = smoothstep(0.62, 0.90, fbmTile(u, v, 8, 3, seed + 73));

      hf[y * w + x] = clamp(0.55 + grain * 0.18 + (fine - 0.5) * 0.16 - seam * 0.42, 0, 1);

      const mul = 0.84 + plankTone * 0.24 + (grain - 0.5) * 0.14 + (fine - 0.5) * 0.12;
      let r = baseRGB[0] * mul;
      let g = baseRGB[1] * mul;
      let b = baseRGB[2] * mul;
      // 磨损处微露原木底色
      r = lerp(r, 128, wear * 0.22) * (1 - seam * 0.45);
      g = lerp(g, 92, wear * 0.22) * (1 - seam * 0.45);
      b = lerp(b, 64, wear * 0.22) * (1 - seam * 0.45);

      const ao = clamp(1 - seam * 0.65 - (1 - grain) * 0.12, 0.25, 1.0);
      const rough = clamp(roughBase + (fine - 0.5) * 0.22 + (1 - grain) * 0.10 + wear * 0.14, 0.34, 0.95);

      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 40, 215);
      bc[i + 1] = clamp(Math.round(g), 32, 200);
      bc[i + 2] = clamp(Math.round(b), 26, 185);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255);
      orm[i + 1] = Math.round(rough * 255);
      orm[i + 2] = 0;
      orm[i + 3] = 255;
    }
  }
  return finalizeSet(name, w, h, bc, hf, orm, 1.9, true, false);
}

/* ================================================================
 * 材质 7：锻铁 / 古铜金属（门钉、兽环、包铁箍、顶刹 — 真实 Metallic=1）
 * ================================================================ */
function genForgedMetal(size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const hammer = fbmTile(u, v, 14, 4, 503);
      const rust = smoothstep(0.68, 0.88, fbmTile(u, v, 8, 3, 521));
      hf[y * w + x] = 0.55 + (hammer - 0.5) * 0.32 - rust * 0.14;

      // 古铜铁器：裸金属 F0 sRGB ~192-218，氧化锈斑转非金属棕褐
      const r = lerp(204 + (hammer - 0.5) * 20, 126, rust);
      const g = lerp(182 + (hammer - 0.5) * 18, 84, rust);
      const b = lerp(142 + (hammer - 0.5) * 14, 58, rust);
      const ao = clamp(0.84 + hammer * 0.16 - rust * 0.2, 0.4, 1.0);
      const rough = clamp(lerp(0.34 + (hammer - 0.5) * 0.18, 0.88, rust), 0.24, 0.94);
      const metal = rust > 0.55 ? 0 : 255; // 严格二值化金属度

      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 50, 235);
      bc[i + 1] = clamp(Math.round(g), 45, 225);
      bc[i + 2] = clamp(Math.round(b), 40, 210);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255);
      orm[i + 1] = Math.round(rough * 255);
      orm[i + 2] = metal;
      orm[i + 3] = 255;
    }
  }
  return finalizeSet('forged_metal', w, h, bc, hf, orm, 2.0, true, true);
}

/* ================================================================
 * 材质 8：秦岭山地河谷 PBR 烘焙地表（按高度场 + 坡度 + 河道实时混合）
 * ================================================================ */
function genTerrainSplat(size, sampleFn) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const s = sampleFn(u, v); // { elev, slopeDeg, riverDist, terraceEdge, roadMask }
      const n1 = fbmTile(u, v, 10, 4, 701);
      const n2 = fbmTile(u, v, 32, 3, 733);
      const strata = Math.sin(s.elev * 2.2 + n1 * 4.5) * 0.5 + 0.5; // 秦岭灰岩水平层理

      // 四大地貌图层权重（全部带噪点破边，杜绝生硬色带）
      const noiseBreak = (n1 - 0.5) * 8.0;
      const rockW = smoothstep(26, 40, s.slopeDeg + noiseBreak);
      const ridgeRockW = smoothstep(13.5, 19.5, s.elev + (n1 - 0.5) * 3.0) * 0.65;
      const cliff = clamp(Math.max(rockW, ridgeRockW), 0, 1);
      const bankW = 1 - smoothstep(0.0, 4.5, s.riverDist + (n1 - 0.5) * 1.4);
      const wetW = 1 - smoothstep(-0.2, 1.4, s.riverDist);
      const roadW = s.roadMask || 0;

      // 1) 河谷温润青草与梯田黄土
      const grassPatch = smoothstep(0.32, 0.68, n1 + (s.elev > 3.5 ? 0.12 : -0.05));
      let r = lerp(146, 102, grassPatch) + (n2 - 0.5) * 18;
      let g = lerp(136, 124, grassPatch) + (n2 - 0.5) * 18;
      let b = lerp(98, 74, grassPatch) + (n2 - 0.5) * 14;
      // 梯田田埂微暗
      if (s.terraceEdge > 0.05) {
        r = lerp(r, 118, s.terraceEdge * 0.55);
        g = lerp(g, 106, s.terraceEdge * 0.55);
        b = lerp(b, 78, s.terraceEdge * 0.55);
      }

      // 2) 河滩卵石湿沙
      const pebble = fbmTile(u, v, 48, 3, 769);
      const sandR = 166 + (pebble - 0.5) * 26;
      const sandG = 152 + (pebble - 0.5) * 24;
      const sandB = 122 + (pebble - 0.5) * 20;
      r = lerp(r, sandR, bankW);
      g = lerp(g, sandG, bankW);
      b = lerp(b, sandB, bankW);

      // 3) 秦岭天然灰岩山壁（多频岩纹碎裂，柔和自然，杜绝斑马条纹）
      const crag = fbmTile(u * 2, v * 2, 14, 4, 787);
      const rockTone = (crag - 0.5) * 34 + (strata - 0.5) * 10 + (n2 - 0.5) * 18;
      const rockR = 116 + rockTone;
      const rockG = 117 + rockTone * 0.95;
      const rockB = 109 + rockTone * 0.9;
      const mossCliff = smoothstep(0.48, 0.80, n1) * (1 - smoothstep(38, 56, s.slopeDeg));
      r = lerp(r, lerp(rockR, 80, mossCliff * 0.52), cliff);
      g = lerp(g, lerp(rockG, 98, mossCliff * 0.52), cliff);
      b = lerp(b, lerp(rockB, 66, mossCliff * 0.52), cliff);

      // 4) 商道石土官道
      if (roadW > 0.01) {
        r = lerp(r, 168 + (n2 - 0.5) * 18, roadW);
        g = lerp(g, 155 + (n2 - 0.5) * 16, roadW);
        b = lerp(b, 128 + (n2 - 0.5) * 14, roadW);
      }

      // 湿润河岸变暗变润
      r *= (1 - wetW * 0.28);
      g *= (1 - wetW * 0.26);
      b *= (1 - wetW * 0.24);

      const detailH = lerp(n2 * 0.35 + pebble * bankW * 0.45, crag * 0.70 + n2 * 0.30, cliff);
      hf[y * w + x] = detailH;

      const ao = clamp(0.86 + n2 * 0.14 - cliff * (1 - crag) * 0.28 - s.terraceEdge * 0.20, 0.35, 1.0);
      const rough = clamp(
        lerp(0.84 + (n2 - 0.5) * 0.14, 0.74 + (1 - crag) * 0.18, cliff) - wetW * 0.38,
        0.36, 0.97
      );

      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 215);
      bc[i + 1] = clamp(Math.round(g), 48, 215);
      bc[i + 2] = clamp(Math.round(b), 45, 210);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255);
      orm[i + 1] = Math.round(rough * 255);
      orm[i + 2] = 0;
      orm[i + 3] = 255;
    }
  }
  return finalizeSet('qinling_terrain', w, h, bc, hf, orm, 2.2, false, false);
}

/* 材质 9：天然原岩（山石巨砾，无任何砖缝） */
function genRawRock(size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const n1 = fbmTile(u, v, 8, 4, 601);
      const n2 = fbmTile(u, v, 24, 3, 617);
      const crack = 1 - smoothstep(0.0, 0.10, Math.abs(fbmTile(u, v, 6, 3, 641) - 0.5));
      const moss = smoothstep(0.56, 0.82, n1) * smoothstep(0.55, 0.15, v);
      hf[y * w + x] = clamp(0.55 + (n1 - 0.5) * 0.42 + (n2 - 0.5) * 0.25 - crack * 0.35, 0, 1);
      let r = lerp(112, 144, n1) + (n2 - 0.5) * 22 - crack * 38;
      let g = lerp(115, 145, n1) + (n2 - 0.5) * 20 - crack * 36;
      let b = lerp(108, 136, n1) + (n2 - 0.5) * 18 - crack * 32;
      r = lerp(r, 76, moss * 0.58); g = lerp(g, 96, moss * 0.58); b = lerp(b, 62, moss * 0.58);
      const ao = clamp(0.88 + n2 * 0.12 - crack * 0.48, 0.28, 1.0);
      const rough = clamp(0.78 + (n2 - 0.5) * 0.20 + moss * 0.10, 0.56, 0.97);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 200);
      bc[i + 1] = clamp(Math.round(g), 48, 200);
      bc[i + 2] = clamp(Math.round(b), 45, 195);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('raw_rock', w, h, bc, hf, orm, 3.0, true, false);
}

/* 材质 10：秦岭松针树冠（深浅松青 + 针叶团簇法线） */
function genPineFoliage(size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const clump = fbmTile(u, v, 12, 4, 653);
      const needle = fbmTile(u * 2, v * 2, 32, 3, 661);
      hf[y * w + x] = clamp(clump * 0.6 + needle * 0.4, 0, 1);
      const r = lerp(52, 92, clump) + (needle - 0.5) * 20;
      const g = lerp(78, 126, clump) + (needle - 0.5) * 24;
      const b = lerp(46, 74, clump) + (needle - 0.5) * 16;
      const ao = clamp(0.60 + clump * 0.40, 0.35, 1.0);
      const rough = clamp(0.76 + (needle - 0.5) * 0.22, 0.56, 0.96);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 40, 145);
      bc[i + 1] = clamp(Math.round(g), 55, 165);
      bc[i + 2] = clamp(Math.round(b), 36, 120);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('pine_foliage', w, h, bc, hf, orm, 2.8, true, false);
}

/* 材质 11：战旗锦布（织物肌理，消除木纹感） */
function genBannerCloth(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const weave = (Math.sin(u * 120) * Math.sin(v * 120)) * 0.08;
      const fold = Math.sin(u * Math.PI * 4 + v * 1.4) * 0.25 + 0.5;
      const border = (u < 0.08 || v < 0.10 || v > 0.90) ? 1 : 0;
      hf[y * w + x] = clamp(fold + weave, 0, 1);
      const r = border ? 204 : 158 + (fold - 0.5) * 24;
      const g = border ? 164 : 46 + (fold - 0.5) * 12;
      const b = border ? 72 : 38 + (fold - 0.5) * 10;
      const ao = clamp(0.84 + fold * 0.16, 0.6, 1.0);
      const rough = clamp(0.82 + (fold - 0.5) * 0.30 + weave * 0.6 - border * 0.14, 0.58, 0.98);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 40, 220);
      bc[i + 1] = clamp(Math.round(g), 32, 195);
      bc[i + 2] = clamp(Math.round(b), 28, 140);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('banner_cloth', w, h, bc, hf, orm, 1.6, true, false);
}

/* 材质 12：琉璃筒瓦（孔雀绿 / 霁蓝 / 明黄 / 朱红，带真实釉面高光与瓦沟积尘） */
function genGlazedTile(name, baseRGB, dustRGB, seed, size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  const flutes = 10, courses = 8;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const colF = u * flutes, colI = Math.floor(colF), cu = colF - colI;
      const rowF = v * courses, rowI = Math.floor(rowF), cv = rowF - rowI;
      const arch = Math.pow(Math.sin(cu * Math.PI), 0.65);
      const stepOverlap = 1 - cv * 0.28;
      const groove = 1 - smoothstep(0.04, 0.15, Math.min(cu, 1 - cu));
      const seam = 1 - smoothstep(0.02, 0.08, cv);
      const glazeVar = fbmTile(u, v, 10, 4, seed);
      const tone = hash2(colI, rowI, seed + 19);
      hf[y * w + x] = clamp(arch * 0.72 * stepOverlap + (glazeVar - 0.5) * 0.06 - seam * 0.22, 0, 1);

      const mul = 0.84 + tone * 0.22 + arch * 0.14 + (glazeVar - 0.5) * 0.12;
      let r = baseRGB[0] * mul;
      let g = baseRGB[1] * mul;
      let b = baseRGB[2] * mul;
      const dust = smoothstep(0.56, 0.88, glazeVar) * 0.24 + groove * 0.22;
      r = lerp(r, dustRGB[0], dust * 0.48);
      g = lerp(g, dustRGB[1], dust * 0.48);
      b = lerp(b, dustRGB[2], dust * 0.48);
      const dark = Math.max(groove * 0.30, seam * 0.36);
      r *= (1 - dark); g *= (1 - dark); b *= (1 - dark);

      const ao = clamp(1 - groove * 0.56 - seam * 0.34, 0.24, 1.0);
      // 琉璃釉面微润（rough 0.30~0.48），瓦沟和积灰哑光（~0.82）
      const rough = clamp(0.32 + (1 - arch) * 0.24 + dust * 0.34 + (glazeVar - 0.5) * 0.14, 0.24, 0.88);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 42, 224);
      bc[i + 1] = clamp(Math.round(g), 42, 224);
      bc[i + 2] = clamp(Math.round(b), 42, 224);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet(name, w, h, bc, hf, orm, 1.65, true, false);
}

/* 材质 13：苫草茅顶 / 稻草垛（纵向束草法线 + 暖金干草色） */
function genThatch(size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const tier = (v * 6) % 1;
      const tierEdge = 1 - smoothstep(0.0, 0.12, tier);
      const straw = fbmTile(u * 4, v * 0.7, 24, 3, 709);
      const fine = fbmTile(u * 8, v * 1.2, 32, 2, 727);
      const patch = fbmTile(u, v, 6, 3, 743);
      hf[y * w + x] = clamp(0.42 + straw * 0.34 + fine * 0.20 - tierEdge * 0.26, 0, 1);

      let r = lerp(148, 198, straw) + (patch - 0.5) * 26 - tierEdge * 32;
      let g = lerp(124, 170, straw) + (patch - 0.5) * 22 - tierEdge * 28;
      let b = lerp(74, 108, straw) + (patch - 0.5) * 16 - tierEdge * 18;
      const ao = clamp(0.68 + straw * 0.30 - tierEdge * 0.34, 0.28, 1.0);
      const rough = clamp(0.84 + (fine - 0.5) * 0.18 + tierEdge * 0.08, 0.70, 0.98);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 55, 218);
      bc[i + 1] = clamp(Math.round(g), 48, 198);
      bc[i + 2] = clamp(Math.round(b), 38, 150);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('thatch', w, h, bc, hf, orm, 2.8, true, false);
}

/* 材质 14：夯土黄地 / 乡野土院（夯筑水平层理与砂砾微颗粒） */
function genRammedEarth(size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const strata = Math.sin(v * Math.PI * 10 + fbmTile(u, v, 6, 3, 761) * 2.2) * 0.5 + 0.5;
      const broad = fbmTile(u, v, 8, 4, 773);
      const grit = fbmTile(u, v, 32, 3, 797);
      hf[y * w + x] = clamp(0.45 + strata * 0.18 + (broad - 0.5) * 0.22 + (grit - 0.5) * 0.20, 0, 1);

      let r = lerp(142, 182, broad) + (strata - 0.5) * 16 + (grit - 0.5) * 18;
      let g = lerp(122, 158, broad) + (strata - 0.5) * 14 + (grit - 0.5) * 16;
      let b = lerp(90, 120, broad) + (strata - 0.5) * 10 + (grit - 0.5) * 12;
      const ao = clamp(0.78 + grit * 0.22 - (1 - strata) * 0.14, 0.42, 1.0);
      const rough = clamp(0.84 + (grit - 0.5) * 0.18 + (broad - 0.5) * 0.12, 0.66, 0.98);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 55, 215);
      bc[i + 1] = clamp(Math.round(g), 48, 200);
      bc[i + 2] = clamp(Math.round(b), 40, 170);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('rammed_earth', w, h, bc, hf, orm, 2.0, true, false);
}

/* 材质 15：青石方砖广场 / 御道石板 */
function genSlatePlaza(size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  const grid = 6;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const gx = u * grid, gy = v * grid;
      const ix = Math.floor(gx), iy = Math.floor(gy);
      const fx = gx - ix, fy = gy - iy;
      const tone = hash2(ix, iy, 821);
      const wear = fbmTile(u, v, 14, 4, 829);
      const seam = 1 - smoothstep(0.02, 0.065, Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy)));
      hf[y * w + x] = clamp((1 - seam) * (0.64 + tone * 0.14 + (wear - 0.5) * 0.14) + seam * 0.15, 0, 1);

      let r = lerp(136, 168, tone) + (wear - 0.5) * 20;
      let g = lerp(134, 164, tone) + (wear - 0.5) * 18;
      let b = lerp(124, 152, tone) + (wear - 0.5) * 16;
      r = lerp(r, 84, seam); g = lerp(g, 84, seam); b = lerp(b, 76, seam);
      const ao = clamp(lerp(0.88 + wear * 0.12, 0.36, seam), 0.25, 1.0);
      const rough = clamp(lerp(0.72 + (wear - 0.5) * 0.24, 0.94, seam), 0.50, 0.97);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 50, 210);
      bc[i + 1] = clamp(Math.round(g), 50, 208);
      bc[i + 2] = clamp(Math.round(b), 48, 198);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('slate_plaza', w, h, bc, hf, orm, 2.2, true, false);
}

/* 材质 16：古铜鎏金（牌坊金匾 / 殿顶宝刹 / 门环金属） */
function genGoldPlaque(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const brush = fbmTile(u * 2, v * 0.6, 16, 3, 853);
      const patina = smoothstep(0.68, 0.90, fbmTile(u, v, 8, 3, 863));
      const border = (u < 0.07 || u > 0.93 || v < 0.10 || v > 0.90) ? 1 : 0;
      hf[y * w + x] = clamp(0.55 + border * 0.22 + (brush - 0.5) * 0.16, 0, 1);

      const r = lerp(226 + (brush - 0.5) * 18, 146, patina * 0.55);
      const g = lerp(186 + (brush - 0.5) * 16, 118, patina * 0.55);
      const b = lerp(96 + (brush - 0.5) * 14, 62, patina * 0.55);
      const ao = clamp(0.84 + border * 0.12 - patina * 0.22, 0.45, 1.0);
      const rough = clamp(lerp(0.28 + (brush - 0.5) * 0.16, 0.72, patina), 0.20, 0.85);
      const metal = patina > 0.65 ? 0 : 255;
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 60, 245);
      bc[i + 1] = clamp(Math.round(g), 50, 225);
      bc[i + 2] = clamp(Math.round(b), 36, 160);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = metal; orm[i + 3] = 255;
    }
  }
  return finalizeSet('gold_plaque', w, h, bc, hf, orm, 1.8, true, true);
}

/* 材质 17：炭火余烬（高炉炉口 / 烽火盆 / 营地篝火） */
function genEmberForge(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const coal = fbmTile(u, v, 10, 4, 881);
      const glow = smoothstep(0.36, 0.78, fbmTile(u, v, 8, 3, 887));
      hf[y * w + x] = clamp(coal * 0.7 + (1 - glow) * 0.25, 0, 1);

      const r = lerp(86, 238, glow);
      const g = lerp(52, 146, glow * glow);
      const b = lerp(42, 48, glow);
      const ao = clamp(0.55 + glow * 0.45, 0.35, 1.0);
      const rough = clamp(lerp(0.92, 0.48, glow) + (coal - 0.5) * 0.12, 0.42, 0.98);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 240);
      bc[i + 1] = clamp(Math.round(g), 40, 200);
      bc[i + 2] = clamp(Math.round(b), 34, 110);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('ember_forge', w, h, bc, hf, orm, 2.2, true, false);
}

/* 材质 18：可动态着色阵营锦布（中性浅米丝绸底，配合 baseColorFactor 与运行时阵营色） */
function genFactionCloth(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const weave = (Math.sin(u * 128) * Math.sin(v * 128)) * 0.08;
      const fold = Math.sin(u * Math.PI * 4 + v * 1.6) * 0.25 + 0.5;
      const fine = fbmTile(u, v, 14, 3, 911);
      hf[y * w + x] = clamp(fold + weave, 0, 1);

      const base = 204 + (fold - 0.5) * 24 + (fine - 0.5) * 14;
      const ao = clamp(0.80 + fold * 0.20, 0.58, 1.0);
      const rough = clamp(0.76 + (fold - 0.5) * 0.24 + (fine - 0.5) * 0.14, 0.54, 0.96);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(base), 140, 226);
      bc[i + 1] = clamp(Math.round(base * 0.98), 136, 224);
      bc[i + 2] = clamp(Math.round(base * 0.95), 130, 220);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('faction_cloth', w, h, bc, hf, orm, 1.8, true, false);
}

/* 材质 19：粗布货棚 / 帆布营帐 / 船帆 */
function genClothAwning(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const weave = (Math.sin(u * 140) + Math.sin(v * 140)) * 0.04;
      const sag = Math.sin(u * Math.PI * 6) * 0.18 + 0.5;
      const seam = 1 - smoothstep(0.015, 0.045, Math.min((u * 4) % 1, 1 - ((u * 4) % 1)));
      const dirt = fbmTile(u, v, 8, 3, 937);
      hf[y * w + x] = clamp(sag + weave - seam * 0.18, 0, 1);

      let r = 208 + (dirt - 0.5) * 24 - seam * 22;
      let g = 196 + (dirt - 0.5) * 22 - seam * 20;
      let b = 170 + (dirt - 0.5) * 18 - seam * 18;
      const ao = clamp(0.84 + sag * 0.14 - seam * 0.26, 0.45, 1.0);
      const rough = clamp(0.84 + (dirt - 0.5) * 0.18 + seam * 0.08, 0.66, 0.98);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 95, 224);
      bc[i + 1] = clamp(Math.round(g), 88, 218);
      bc[i + 2] = clamp(Math.round(b), 75, 200);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('cloth_awning', w, h, bc, hf, orm, 1.6, true, false);
}

/* 材质 20：会馆暖赭灰墙 & 庙宇朱红墙 */
function genTintedPlaster(name, baseRGB, seed, size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const broad = fbmTile(u, v, 6, 4, seed);
      const trowel = fbmTile(u, v, 20, 4, seed + 17);
      const baseDamp = smoothstep(0.68, 1.0, v) * (0.45 + 0.55 * broad);
      hf[y * w + x] = 0.55 + (broad - 0.5) * 0.16 + (trowel - 0.5) * 0.14 - baseDamp * 0.08;

      let r = baseRGB[0] + (broad - 0.5) * 20 + (trowel - 0.5) * 10;
      let g = baseRGB[1] + (broad - 0.5) * 16 + (trowel - 0.5) * 9;
      let b = baseRGB[2] + (broad - 0.5) * 14 + (trowel - 0.5) * 8;
      r *= (1 - baseDamp * 0.24); g *= (1 - baseDamp * 0.24); b *= (1 - baseDamp * 0.22);
      const ao = clamp(1 - baseDamp * 0.34 - (0.5 - trowel) * 0.12, 0.45, 1.0);
      const rough = clamp(0.82 + (trowel - 0.5) * 0.18 + (broad - 0.5) * 0.16 - baseDamp * 0.14, 0.60, 0.98);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 224);
      bc[i + 1] = clamp(Math.round(g), 44, 218);
      bc[i + 2] = clamp(Math.round(b), 40, 208);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet(name, w, h, bc, hf, orm, 1.2, true, false);
}

/* 材质 21：古代铁札甲（层叠甲片法线 + 金属甲叶与深色革绳交替） */
function genLamellarArmor(size = 256) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  const rows = 10, cols = 12;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const rf = v * rows, ri = Math.floor(rf), rv = rf - ri;
      const cf = (u * cols + (ri % 2) * 0.5) % cols, ci = Math.floor(cf), cu = cf - ci;
      const edgeX = 1 - smoothstep(0.03, 0.11, Math.min(cu, 1 - cu));
      const edgeY = 1 - smoothstep(0.04, 0.14, rv);
      const lace = (Math.abs(rv - 0.50) < 0.085 && (Math.abs(cu - 0.28) < 0.09 || Math.abs(cu - 0.72) < 0.09)) ? 1 : 0;
      const tone = hash2(ci, ri, 1009);
      const wear = fbmTile(u, v, 18, 3, 1019);
      const dome = Math.sin(cu * Math.PI) * 0.25 + (1 - rv) * 0.25;
      hf[y * w + x] = clamp(0.50 + dome - edgeX * 0.34 - edgeY * 0.38 + lace * 0.14, 0, 1);

      const isGap = edgeX > 0.55 || edgeY > 0.55;
      let r = lerp(164, 206, tone) + (wear - 0.5) * 20;
      let g = lerp(168, 210, tone) + (wear - 0.5) * 18;
      let b = lerp(176, 218, tone) + (wear - 0.5) * 18;
      if (lace) { r = 138; g = 52; b = 38; }
      else if (isGap) { r = 68; g = 64; b = 60; }
      const ao = clamp(lerp(0.86 + wear * 0.14, 0.32, Math.max(edgeX, edgeY)), 0.24, 1.0);
      const rough = clamp((lace || isGap) ? 0.84 : 0.30 + (wear - 0.5) * 0.18 + (1 - dome) * 0.12, 0.22, 0.94);
      const metal = (lace || isGap) ? 0 : 255;
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 45, 232);
      bc[i + 1] = clamp(Math.round(g), 42, 232);
      bc[i + 2] = clamp(Math.round(b), 40, 236);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = metal; orm[i + 3] = 255;
    }
  }
  return finalizeSet('lamellar_armor', w, h, bc, hf, orm, 2.2, true, true);
}

/* 材质 22：牛皮甲 / 战具皮革（缝线压纹 + 铜钉） */
function genLeatherArmor(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const grain = fbmTile(u, v, 20, 4, 1031);
      const broad = fbmTile(u, v, 6, 3, 1039);
      const rowS = 1 - smoothstep(0.02, 0.08, Math.min((v * 4) % 1, 1 - ((v * 4) % 1)));
      const colS = 1 - smoothstep(0.02, 0.08, Math.min((u * 4) % 1, 1 - ((u * 4) % 1)));
      const seam = Math.max(rowS, colS);
      hf[y * w + x] = clamp(0.55 + (grain - 0.5) * 0.22 - seam * 0.30, 0, 1);

      let r = lerp(88, 128, broad) + (grain - 0.5) * 20 - seam * 26;
      let g = lerp(58, 86, broad) + (grain - 0.5) * 16 - seam * 18;
      let b = lerp(40, 58, broad) + (grain - 0.5) * 12 - seam * 12;
      const ao = clamp(0.84 + grain * 0.16 - seam * 0.36, 0.32, 1.0);
      const rough = clamp(0.64 + (grain - 0.5) * 0.22 + seam * 0.18, 0.46, 0.94);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 44, 185);
      bc[i + 1] = clamp(Math.round(g), 34, 155);
      bc[i + 2] = clamp(Math.round(b), 28, 125);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('leather_armor', w, h, bc, hf, orm, 1.9, true, false);
}

/* 材质 23：百炼精钢（兜鍪 / 枪尖 / 马面甲 / 刀刃 — 亮银锻钢） */
function genSteelBlade(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const brush = fbmTile(u * 3, v * 0.5, 16, 3, 1051);
      const forge = fbmTile(u, v, 10, 3, 1061);
      hf[y * w + x] = clamp(0.55 + (brush - 0.5) * 0.18 + (forge - 0.5) * 0.14, 0, 1);

      const base = 204 + (brush - 0.5) * 20 + (forge - 0.5) * 14;
      const ao = clamp(0.86 + forge * 0.14, 0.65, 1.0);
      const rough = clamp(0.28 + (brush - 0.5) * 0.30 + (1 - forge) * 0.16, 0.14, 0.56);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(base * 0.96), 150, 240);
      bc[i + 1] = clamp(Math.round(base * 0.99), 155, 244);
      bc[i + 2] = clamp(Math.round(base * 1.04), 165, 250);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 255; orm[i + 3] = 255;
    }
  }
  return finalizeSet('steel_blade', w, h, bc, hf, orm, 1.5, true, true);
}

/* 材质 24：枣红战马皮毛（细密顺毛质感 + 肌肉微光泽） */
function genHorseCoat(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const fur = fbmTile(u * 4, v * 1.2, 24, 3, 1087);
      const sheen = fbmTile(u, v, 6, 3, 1093);
      hf[y * w + x] = clamp(0.50 + (fur - 0.5) * 0.24 + (sheen - 0.5) * 0.12, 0, 1);

      const r = lerp(94, 134, sheen) + (fur - 0.5) * 18;
      const g = lerp(54, 82, sheen) + (fur - 0.5) * 14;
      const b = lerp(34, 52, sheen) + (fur - 0.5) * 10;
      const ao = clamp(0.80 + fur * 0.20, 0.52, 1.0);
      const rough = clamp(0.58 + (fur - 0.5) * 0.22 + (1 - sheen) * 0.14, 0.42, 0.88);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 175);
      bc[i + 1] = clamp(Math.round(g), 32, 130);
      bc[i + 2] = clamp(Math.round(b), 24, 95);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('horse_coat', w, h, bc, hf, orm, 1.6, true, false);
}

/* 材质 25：暖调士兵肤色（哑光细腻） */
function genSkinWarm(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const pore = fbmTile(u, v, 16, 3, 1103);
      const tone = fbmTile(u, v, 6, 3, 1117);
      hf[y * w + x] = clamp(0.50 + (pore - 0.5) * 0.14, 0, 1);

      const r = 204 + (tone - 0.5) * 18 + (pore - 0.5) * 8;
      const g = 158 + (tone - 0.5) * 16 + (pore - 0.5) * 7;
      const b = 126 + (tone - 0.5) * 14 + (pore - 0.5) * 6;
      const ao = clamp(0.86 + pore * 0.14, 0.65, 1.0);
      const rough = clamp(0.74 + (pore - 0.5) * 0.28 + (tone - 0.5) * 0.18, 0.54, 0.94);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 140, 226);
      bc[i + 1] = clamp(Math.round(g), 105, 195);
      bc[i + 2] = clamp(Math.round(b), 82, 165);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('skin_warm', w, h, bc, hf, orm, 0.85, true, false);
}

/* 材质 26：现代建筑玻璃幕墙 / 橱窗（低粗糙度镜面微反光 + 窗格微起伏） */
function genGlassModern(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const gx = (u * 4) % 1, gy = (v * 4) % 1;
      const frame = (gx < 0.05 || gx > 0.95 || gy < 0.05 || gy > 0.95) ? 1 : 0;
      const sky = smoothstep(0.0, 1.0, 1 - v) * 0.6 + fbmTile(u, v, 4, 3, 1151) * 0.4;
      hf[y * w + x] = frame ? 0.78 : 0.48 + (sky - 0.5) * 0.04;

      let r = frame ? 58 : lerp(92, 148, sky);
      let g = frame ? 64 : lerp(124, 178, sky);
      let b = frame ? 72 : lerp(146, 198, sky);
      const ao = frame ? 0.72 : 0.96;
      const rough = frame ? 0.52 : clamp(0.12 + (1 - sky) * 0.14, 0.10, 0.30);
      const metal = frame ? 255 : 0;
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 215);
      bc[i + 1] = clamp(Math.round(g), 50, 220);
      bc[i + 2] = clamp(Math.round(b), 54, 226);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = metal; orm[i + 3] = 255;
    }
  }
  return finalizeSet('glass_modern', w, h, bc, hf, orm, 1.2, true, false);
}

/* 材质 27：现代浅米建筑涂料墙（细颗粒真石漆 + 楼层接缝） */
function genConcreteModern(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const grain = fbmTile(u, v, 24, 3, 1171);
      const broad = fbmTile(u, v, 6, 3, 1181);
      const panel = 1 - smoothstep(0.015, 0.045, Math.min((u * 4) % 1, (v * 4) % 1));
      hf[y * w + x] = clamp(0.55 + (grain - 0.5) * 0.16 - panel * 0.24, 0, 1);

      let r = 212 + (broad - 0.5) * 16 + (grain - 0.5) * 10 - panel * 22;
      let g = 208 + (broad - 0.5) * 15 + (grain - 0.5) * 10 - panel * 20;
      let b = 200 + (broad - 0.5) * 14 + (grain - 0.5) * 9 - panel * 18;
      const ao = clamp(0.90 + grain * 0.10 - panel * 0.32, 0.45, 1.0);
      const rough = clamp(0.76 + (grain - 0.5) * 0.20 + panel * 0.10, 0.56, 0.96);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 100, 224);
      bc[i + 1] = clamp(Math.round(g), 98, 222);
      bc[i + 2] = clamp(Math.round(b), 92, 218);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('concrete_modern', w, h, bc, hf, orm, 1.4, true, false);
}

/* 材质 28：工业压型彩钢板（纵向瓦楞肋法线 + 金属涂装光泽） */
function genCorrugatedSteel(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const rib = Math.sin(u * Math.PI * 24) * 0.5 + 0.5;
      const weather = fbmTile(u, v, 10, 3, 1201);
      hf[y * w + x] = clamp(0.25 + rib * 0.65 + (weather - 0.5) * 0.08, 0, 1);

      let r = lerp(128, 168, rib) + (weather - 0.5) * 16;
      let g = lerp(142, 180, rib) + (weather - 0.5) * 16;
      let b = lerp(154, 192, rib) + (weather - 0.5) * 14;
      const ao = clamp(0.68 + rib * 0.32, 0.45, 1.0);
      const rough = clamp(0.38 + (1 - rib) * 0.22 + (weather - 0.5) * 0.14, 0.26, 0.72);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 60, 215);
      bc[i + 1] = clamp(Math.round(g), 65, 220);
      bc[i + 2] = clamp(Math.round(b), 70, 225);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 255; orm[i + 3] = 255;
    }
  }
  return finalizeSet('corrugated_steel', w, h, bc, hf, orm, 1.5, true, true);
}

/* 材质 29：清澈翡翠池水 / 井水（微涟漪法线 + 低粗糙镜面反射） */
function genWaterJade(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const rip1 = Math.sin((u * 8 + v * 3) * Math.PI * 2) * 0.25;
      const rip2 = fbmTile(u, v, 10, 3, 1223);
      hf[y * w + x] = clamp(0.50 + rip1 * 0.35 + (rip2 - 0.5) * 0.35, 0, 1);

      const r = lerp(52, 86, rip2);
      const g = lerp(112, 152, rip2);
      const b = lerp(118, 156, rip2);
      const ao = 0.92;
      const rough = clamp(0.18 + (rip2 - 0.5) * 0.26 + Math.abs(rip1) * 0.22, 0.08, 0.42);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 40, 140);
      bc[i + 1] = clamp(Math.round(g), 80, 185);
      bc[i + 2] = clamp(Math.round(b), 85, 190);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('water_jade', w, h, bc, hf, orm, 1.2, true, false);
}

/* 材质 30：省道深灰沥青柏油路面（细骨料颗粒感 + 轮迹磨损粗糙度差异） */
function genAsphaltRoad(size = 128) {
  const w = size, h = size;
  const bc = Buffer.alloc(w * h * 4);
  const orm = Buffer.alloc(w * h * 4);
  const hf = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const pebble = fbmTile(u, v, 36, 3, 1301);
      const broad = fbmTile(u, v, 7, 3, 1319);
      const wheelWear = Math.exp(-Math.pow((u - 0.28) / 0.14, 2)) + Math.exp(-Math.pow((u - 0.72) / 0.14, 2));
      const grit = hash2(x, y, 1327);
      hf[y * w + x] = clamp(0.48 + (pebble - 0.5) * 0.34 + (grit - 0.5) * 0.18 + (broad - 0.5) * 0.12, 0, 1);

      const base = lerp(66, 94, broad) + (pebble - 0.5) * 20 + (grit - 0.5) * 14 - wheelWear * 8;
      const r = base;
      const g = base + 2;
      const b = base + 5;
      const ao = clamp(0.80 + pebble * 0.20 - (1 - grit) * 0.08, 0.56, 1.0);
      const rough = clamp(0.84 - wheelWear * 0.14 + (pebble - 0.5) * 0.16 + (broad - 0.5) * 0.10, 0.58, 0.96);
      const i = (y * w + x) * 4;
      bc[i] = clamp(Math.round(r), 48, 128);
      bc[i + 1] = clamp(Math.round(g), 50, 130);
      bc[i + 2] = clamp(Math.round(b), 54, 136);
      bc[i + 3] = 255;
      orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = 0; orm[i + 3] = 255;
    }
  }
  return finalizeSet('asphalt_road', w, h, bc, hf, orm, 1.8, true, false);
}

function generateAllMaterialSets() {
  return {
    bluestone: genBluestone(256),
    greybrick: genGreyBrick(256),
    claytile: genClayTile(256),
    plaster: genPlaster(256),
    timber: genWood('timber', [118, 82, 56], 0.76, 401, 256),
    redlacquer: genWood('redlacquer', [148, 52, 40], 0.52, 439, 256),
    metal: genForgedMetal(128),
    raw_rock: genRawRock(256),
    pine_foliage: genPineFoliage(256),
    banner_cloth: genBannerCloth(128),
    glaze_green: genGlazedTile('glaze_green', [54, 122, 86], [108, 120, 102], 953, 128),
    glaze_blue: genGlazedTile('glaze_blue', [50, 96, 138], [102, 114, 124], 967, 128),
    glaze_gold: genGlazedTile('glaze_gold', [186, 136, 46], [148, 126, 86], 977, 128),
    glaze_crimson: genGlazedTile('glaze_crimson', [152, 54, 44], [122, 84, 72], 983, 128),
    thatch: genThatch(128),
    rammed_earth: genRammedEarth(128),
    slate_plaza: genSlatePlaza(128),
    gold_plaque: genGoldPlaque(128),
    ember_forge: genEmberForge(128),
    faction_cloth: genFactionCloth(128),
    cloth_awning: genClothAwning(128),
    plaster_ochre: genTintedPlaster('plaster_ochre', [206, 182, 138], 991, 128),
    vermilion_wall: genTintedPlaster('vermilion_wall', [168, 76, 58], 997, 128),
    lamellar_armor: genLamellarArmor(128),
    leather_armor: genLeatherArmor(128),
    steel_blade: genSteelBlade(128),
    horse_coat: genHorseCoat(128),
    skin_warm: genSkinWarm(128),
    glass_modern: genGlassModern(128),
    concrete_modern: genConcreteModern(128),
    corrugated_steel: genCorrugatedSteel(128),
    water_jade: genWaterJade(128),
    asphalt_road: genAsphaltRoad(128)
  };
}

module.exports = {
  hash2,
  fbmTile,
  clamp,
  lerp,
  smoothstep,
  encodePNG,
  genTerrainSplat,
  generateAllMaterialSets
};
