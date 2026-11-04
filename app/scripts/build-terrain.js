'use strict';

// 生成小镇 3D 背景用的真实地形：下载荆紫关一带的高程瓦片，烤成 public/terrain.js。
// 只在改地图范围时手动跑一次：node scripts/build-terrain.js
// 数据：AWS Terrain Tiles（Terrarium 编码，源自 SRTM 等公开数据），https://registry.opendata.aws/terrain-tiles/
//
// 游戏地图一格约 200 米。背景是地图四周各 PAD 格，地图本身仍按 world.js 画，背景只管山和谷。

const https = require('https');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const world = require('../world');

const Z = 12;
const PAD = 30;                 // 地图外每边多少格
const STEP_LON = 0.00216;       // 一格的经度（约 200 米）
const STEP_LAT = 0.0018;        // 一格的纬度（约 200 米）
// 地图的第 10.5 列对准丹江，第 10 行对准中街
const ANCHOR = { col: 10.5, row: 10, lon: 111.012, lat: 33.2466 };

function get(url) {
  return new Promise(function (ok, bad) {
    https.get(url, { headers: { 'User-Agent': 'jingziguan-town/1.0' } }, function (res) {
      if (res.statusCode !== 200) { bad(new Error(url + ' ' + res.statusCode)); res.resume(); return; }
      const parts = [];
      res.on('data', function (c) { parts.push(c); });
      res.on('end', function () { ok(Buffer.concat(parts)); });
    }).on('error', bad);
  });
}

// 最小的 PNG 解码：8 位 RGB / RGBA，不隔行
function decodePNG(buf) {
  let p = 8, w = 0, h = 0, ch = 3;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.slice(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('不支持的 PNG');
      ch = data[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i];
      const a = i >= ch ? out[y * stride + i - ch] : 0;
      const b = y ? out[(y - 1) * stride + i] : 0;
      const c = (y && i >= ch) ? out[(y - 1) * stride + i - ch] : 0;
      let v;
      if (f === 0) v = x;
      else if (f === 1) v = x + a;
      else if (f === 2) v = x + b;
      else if (f === 3) v = x + ((a + b) >> 1);
      else {
        const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v = x + (pa <= pb && pa <= pc ? a : (pb <= pc ? b : c));
      }
      out[y * stride + i] = v & 255;
    }
  }
  return { w: w, h: h, ch: ch, px: out };
}

function tileXY(lon, lat) {
  const n = Math.pow(2, Z);
  const x = (lon + 180) / 360 * n;
  const r = lat * Math.PI / 180;
  const y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  return { x: x, y: y };
}

(async function () {
  const W = world.W, H = world.H;
  const cols = W + PAD * 2, rows = H + PAD * 2;
  function lonOf(c) { return ANCHOR.lon + (c - PAD - ANCHOR.col) * STEP_LON; }
  function latOf(r) { return ANCHOR.lat - (r - PAD - ANCHOR.row) * STEP_LAT; }

  const a = tileXY(lonOf(0), latOf(0)), b = tileXY(lonOf(cols), latOf(rows));
  const tiles = {};
  for (let tx = Math.floor(a.x); tx <= Math.floor(b.x); tx++) {
    for (let ty = Math.floor(a.y); ty <= Math.floor(b.y); ty++) {
      const url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + Z + '/' + tx + '/' + ty + '.png';
      process.stdout.write('下载 ' + Z + '/' + tx + '/' + ty + ' … ');
      tiles[tx + ',' + ty] = decodePNG(await get(url));
      console.log('好');
    }
  }
  function elevAt(lon, lat) {
    const t = tileXY(lon, lat);
    const tx = Math.floor(t.x), ty = Math.floor(t.y);
    const tile = tiles[tx + ',' + ty];
    if (!tile) return 0;
    const fx = (t.x - tx) * tile.w, fy = (t.y - ty) * tile.h;
    const x0 = Math.min(tile.w - 1, Math.floor(fx)), y0 = Math.min(tile.h - 1, Math.floor(fy));
    const i = (y0 * tile.w + x0) * tile.ch;
    return tile.px[i] * 256 + tile.px[i + 1] + tile.px[i + 2] / 256 - 32768;
  }

  // 每格取 3x3 个点的平均，抹掉单个像素的噪点
  const data = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      let s = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        s += elevAt(lonOf(c + i * 0.33), latOf(r + j * 0.33));
      }
      data.push(Math.round(s / 9));
    }
  }
  // 基准：地图里江边的高度，算出来的 0 就是江面
  let base = Infinity;
  for (let r = PAD; r <= PAD + H; r++) for (let c = PAD + 8; c <= PAD + 12; c++) base = Math.min(base, data[r * (cols + 1) + c]);
  const out = {
    cols: cols, rows: rows, pad: PAD, cellM: 200, base: base,
    note: '高程（米），AWS Terrain Tiles / SRTM',
    data: data
  };
  const file = path.join(__dirname, '..', 'public', 'terrain.js');
  fs.writeFileSync(file, '/* 荆紫关一带真实地形，scripts/build-terrain.js 生成，别手改 */\nwindow.JZG_TERRAIN=' + JSON.stringify(out) + ';\n');
  const min = Math.min.apply(null, data), max = Math.max.apply(null, data);
  console.log('写入 ' + file + '：' + (cols + 1) + 'x' + (rows + 1) + '，海拔 ' + min + '~' + max + ' 米，江面 ' + base + ' 米');
})().catch(function (e) { console.error(e.message); process.exit(1); });
