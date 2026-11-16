'use strict';

// 生成小镇 3D 背景用的真实地形：下载荆紫关一带的高程瓦片，烤成 public/terrain.js。
// 只在改地图范围时手动跑一次：node scripts/build-terrain.js
// 数据：AWS Terrain Tiles（Terrarium 编码，源自 SRTM 等公开数据），https://registry.opendata.aws/terrain-tiles/
//
// 游戏地图一格 50 米（2.0）。背景是地图四周各 PAD 格，地图本身仍按 world.js 画，背景只管山和谷。

const https = require('https');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const Z = 13;                   // 13 级瓦片约 15 米一像素，够 50 米一格用
const PAD = 70;                 // 地图外每边多少格（3.5 公里）
// 和 scripts/gen-map.py 同一套坐标：地图左上角经纬度 + 每格跨度（50 米）
// 4.0 往东南扩到吴村：150×146。江面基准只按老地图（100×80）那片算，老镇区的高度一点不变
const GEO = { lon0: 110.984, lat0: 33.259, dlon: 0.00054, dlat: 0.00045, w: 150, h: 146, cellM: 50 };
const BASE_BOX = { w: 100, h: 80 };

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
  const W = GEO.w, H = GEO.h;
  const cols = W + PAD * 2, rows = H + PAD * 2;
  // 第 c 列 / 第 r 行格点（格子的角）的经纬度
  function lonOf(c) { return GEO.lon0 + (c - PAD) * GEO.dlon; }
  function latOf(r) { return GEO.lat0 - (r - PAD) * GEO.dlat; }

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
  // 基准：老地图（BASE_BOX）范围里最低处就是江面
  let base = Infinity;
  for (let r = PAD; r <= PAD + BASE_BOX.h; r++) for (let c = PAD; c <= PAD + BASE_BOX.w; c++) base = Math.min(base, data[r * (cols + 1) + c]);
  // 老地图南边：丹江往下游越走越低，游戏里江面是平的。每行按这一行最低处（江面）补到基准，
  // 整行一起抬，山的形状不变；前后 8 行取平均，抬的量慢慢变，老地图那几行不动
  const R0 = PAD + BASE_BOX.h, low = [], lift = [];
  for (let r = 0; r <= rows; r++) { let m = Infinity; for (let c = 0; c <= cols; c++) m = Math.min(m, data[r * (cols + 1) + c]); low.push(m); }
  for (let r = 0; r <= rows; r++) {
    if (r <= R0) { lift.push(0); continue; }
    let s = 0, n = 0;
    for (let k = r - 8; k <= r + 8; k++) if (k > R0 && k <= rows) { s += low[k]; n++; }
    const ramp = Math.min(1, (r - R0) / 8);
    lift.push(Math.max(0, Math.round((base - s / n) * ramp)));
  }
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) data[r * (cols + 1) + c] += lift[r];
  // 紧凑编码：每行第一个点存绝对值，之后存和左边一格的差；一个点一个字符，差太大才用 3 个字符存绝对值。
  // 页面里解码回 data 数组，读地形的代码不用改
  const A = []; for (let k = 35; k <= 126; k++) if (k !== 92) A.push(String.fromCharCode(k));   // 91 个字符，不含 \ 和 "
  const ESC = A[89];
  let enc = '';
  for (let r = 0; r <= rows; r++) {
    let prev = null;
    for (let c = 0; c <= cols; c++) {
      const v = data[r * (cols + 1) + c], d = prev == null ? 999 : v - prev;
      if (d >= -44 && d <= 44) enc += A[d + 44];
      else { if (v < 0 || v >= 91 * 91) throw new Error('海拔超出编码范围 ' + v); enc += ESC + A[Math.floor(v / 91)] + A[v % 91]; }
      prev = v;
    }
  }
  const meta = { cols: cols, rows: rows, pad: PAD, cellM: GEO.cellM, base: base, geo: GEO, note: '高程（米），AWS Terrain Tiles / SRTM；老地图以南按江面落差抬平' };
  const file = path.join(__dirname, '..', 'public', 'terrain.js');
  fs.writeFileSync(file, '/* 荆紫关一带真实地形，scripts/build-terrain.js 生成，别手改 */\n' +
    'window.JZG_TERRAIN=(function(t,s){var A=[],k,i=0,v=0,d=[];for(k=35;k<127;k++)if(k!==92)A.push(String.fromCharCode(k));' +
    'var m={};A.forEach(function(ch,j){m[ch]=j;});for(var r=0;r<=t.rows;r++)for(var c=0;c<=t.cols;c++){var j=m[s[i++]];' +
    'if(j===89){v=m[s[i]]*91+m[s[i+1]];i+=2;}else v+=j-44;d.push(v);}t.data=d;return t;})(' + JSON.stringify(meta) + ',"' + enc + '");\n');
  const min = Math.min.apply(null, data), max = Math.max.apply(null, data);
  console.log('写入 ' + file + '：' + (cols + 1) + 'x' + (rows + 1) + '，海拔 ' + min + '~' + max + ' 米，江面 ' + base + ' 米，南边最多抬 ' + Math.max.apply(null, lift) + ' 米');
})().catch(function (e) { console.error(e.message); process.exit(1); });
