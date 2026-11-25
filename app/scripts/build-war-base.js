'use strict';

/* 从线上公开快照生成本地 V3 战场。 */
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');

const preview = path.join(__dirname, '../public/war-v3');
const source = require('../public/war-v3/town-map.snapshot.json');
const amapData = require('./amap-data.json');
const { w: W, h: H, roads, regions, places, landmarks, map } = source;
const town = require('../world.js');
const originalRoads = town.ROADS;
const terrainWindow = {};
const terrainFile = fs.readFileSync(path.join(preview, '../terrain.js'), 'utf8').replace(/\r\n/g, '\n');
if (createHash('sha256').update(terrainFile).digest('hex') !== source.source.terrainSha256) {
  throw new Error('Town terrain does not match the online snapshot');
}
vm.runInNewContext(terrainFile, { window: terrainWindow }, { timeout: 2000 });
const dem = terrainWindow.JZG_TERRAIN;
const opened = (x, y) => regions.some(r => x >= r.x0 && x < r.x0 + r.w && y >= r.y0 && y < r.y0 + r.h);

function clonePts(pts) {
  return pts.map(p => [Number(p[0].toFixed(2)), Number(p[1].toFixed(2))]);
}

function lineLen(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
  const u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L));
  return Math.hypot(px - a[0] - dx * u, py - a[1] - dy * u);
}

/* ================================================================
 * 1. 基于 V2 ROADS 与高德公开路线 (amap-data.json) 修复路网
 * ================================================================ */
const CLEAN_ROADS = [];
const hexiTrunkIdx = new Set([14, 15, 22]); // amap-data.json 河西 001乡道（白寺路-码头村-魏村-白浪镇干线）

roads.forEach(r => {
  // Apply the hand-verified edits only to the original route geometry they describe.
  const idx = originalRoads.findIndex(old => old.kind === r.kind && old.name === r.name &&
    JSON.stringify(old.pts) === JSON.stringify(r.pts));
  // (a) 剔除退化超短段与自环碎线（< 1 格或首尾折返闭合）
  if (idx === 18 || idx === 36 || idx === 48 || idx === 56) return;

  let pts = clonePts(r.pts);
  let kind = r.kind;
  let name = r.name || '';

  // (b) 剔除落入东北未开放高压山地 (!world.opened 或在 'M' 山区) 的碎小巷
  if (kind === 'lane') {
    let bad = 0;
    pts.forEach(p => {
      const gx = Math.max(0, Math.min(W - 1, Math.round(p[0])));
      const gy = Math.max(0, Math.min(H - 1, Math.round(p[1])));
      if (!opened(gx, gy) || map[gy][gx] === 'M') bad++;
    });
    if (bad / pts.length >= 0.45) return;
  }

  // (c) 修复 OSM 原始导入造成的回头尖刺、折返钩与端点重叠
  if (idx === 2) pts[pts.length - 1] = [19.27, 11.38];    // 白寺路西段端点对齐 idx 5 起点，消除回叠
  if (idx === 6) pts[pts.length - 1] = [44.91, 14.68];    // 东段连接桥头端点对齐 idx 2 起点
  if (idx === 11) pts = pts.slice(0, 2);                  // 码头村街停在 [35.43,25.02]，避免顺白浪路倒折
  if (idx === 13) pts = [[60.77, 55.16]].concat(pts.slice(1, 4)); // 对齐南关南延巷尾端并去折返点
  if (idx === 15) pts[0] = [29.84, 38.32];                // 白浪路南段起点紧接中段终点
  if (idx === 22) pts = [[35.43, 25.02]].concat(pts);     // 白浪路北段紧接中段起点 [35.43,25.02]
  if (idx === 26) pts = [pts[0], pts[2], pts[3]];         // 去掉折返尖角 [66.61,74.92]
  if (idx === 29) pts = pts.slice(1);                     // 去掉反向起点 [63.61,46.09]
  if (idx === 42) pts = pts.slice(0, -1);                 // 去掉末尾折返点 [93.67,25.59]
  if (idx === 53) {
    // 合并原索引 56 ([75.50,76.82] -> [76.97,77.37]) 到 53 开头，消除断头
    pts = [[75.50, 76.82]].concat(pts);
  }
  if (idx === 59) pts[pts.length - 1] = [127.95, 128.96]; // 001乡道中段对齐东段起点，消除 0.9 格回叠

  // (d) 依据 amap-data.json 河西干线，将码头村-魏村-白浪镇骨干通道升级为 vmain「白浪路」
  if (hexiTrunkIdx.has(idx)) {
    kind = 'vmain';
    if (!name) name = '白浪路';
  }

  if (pts.length >= 2 && lineLen(pts) >= 1.2) {
    CLEAN_ROADS.push({ kind, name, pts });
  }
});

/* ================================================================
 * 2. 清理 MAP 并布置贴合路网的三大主城 (4×4) 与桥头关隘 (2×2) 地标
 * ================================================================ */
// 保留古街核心历史文化地标 S Y W P N C J B G；清空现代理发店/客车站/小学等（K T Z Q X U E A F L O R -> '.'）
const KEEP_CHARS = new Set(['.', '^', 'M', '~', ',', 'D', 'H', '=', '+', '-', '#', 'e', 'S', 'Y', 'W', 'P', 'N', 'C', 'J', 'B', 'G']);
const grid = map.map(row => {
  const arr = new Array(row.length);
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    arr[i] = KEEP_CHARS.has(ch) ? ch : '.';
  }
  return arr;
});

// 将升级为「白浪路」(vmain) 沿线的空地 '.' 标记为路格 '-'，使其两侧生成可建临街地块 'lot'
CLEAN_ROADS.forEach(rd => {
  if (rd.name !== '白浪路') return;
  for (let i = 0; i < rd.pts.length - 1; i++) {
    const a = rd.pts[i], b = rd.pts[i + 1];
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - 1));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0]) + 1));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - 1));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1]) + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (grid[y][x] === '.' && segDist(x + 0.5, y + 0.5, a, b) < 0.45) {
          grid[y][x] = '-';
        }
      }
    }
  }
});

// 战场核心主城 & 关隘地标（全部选在平整且紧邻干道的干地格子，严格归属河西秦川/古镇楚水/河东商洛三大阵营）
const WAR_LANDMARKS = [
  // 三大战区主城（4×4 临街帅府城池，按街道边线自动对齐朝向）
  { ch: '1', id: 'bailang_city', name: '白浪城', kind: 'capital', sector: 'hexi', faction: 'qinchuan', x: 32, y: 16, w: 4, h: 4, desc: '秦川商会河西主城，正对白寺路，三进帅府与青砖城垣周全' },
  { ch: '2', id: 'jzg_city', name: '荆紫关城', kind: 'capital', sector: 'guzhen', faction: 'chushui', x: 64, y: 28, w: 4, h: 4, desc: '楚水商会古镇重城，面西临 330 省道与丹江，气势恢宏' },
  { ch: '3', id: 'danyang_city', name: '丹阳城', kind: 'capital', sector: 'hedong', faction: 'shangluo', x: 124, y: 122, w: 4, h: 4, desc: '商洛盟河东主城，扼守 001 乡道东南平川，营垒森严' },
  // 三大跨江/出秦桥头关隘（2×2 雄关要塞，按所属战区归属对应阵营）
  { ch: '4', id: 'sansheng_pass', name: '三省关', kind: 'pass', sector: 'hexi', faction: 'qinchuan', x: 15, y: 8, w: 2, h: 2, desc: '白浪桥畔三省交界雄关，秦川商会扼守西北咽喉' },
  { ch: '5', id: 'hexi_pass', name: '丹江西关', kind: 'pass', sector: 'hexi', faction: 'qinchuan', x: 46, y: 46, w: 2, h: 2, desc: '卡住丹江大桥西端桥头的石砌雄关，秦川河西东出重地' },
  { ch: '6', id: 'qiaotou_fort', name: '荆关桥头关', kind: 'pass', sector: 'hedong', faction: 'shangluo', x: 76, y: 85, w: 2, h: 2, desc: '扼守荆关大桥东岸官道的雄关要塞，商洛盟连通三区咽喉' }
];

WAR_LANDMARKS.forEach(lm => {
  for (let dy = 0; dy < lm.h; dy++) {
    for (let dx = 0; dx < lm.w; dx++) {
      if (!'.^'.includes(grid[lm.y + dy][lm.x + dx])) {
        throw new Error(`${lm.name} overlaps a protected map cell at ${lm.x + dx},${lm.y + dy}`);
      }
      grid[lm.y + dy][lm.x + dx] = lm.ch;
    }
  }
});

// 汇总 V3 全部地标（保留古街真实历史文化地标 + 新增战场主城与桥头关隘）
const BASE_HIST_KEYS = new Set(['S', 'Y', 'W', 'P', 'N', 'C', 'J', 'B']);
const LANDMARKS = landmarks.filter(l => BASE_HIST_KEYS.has(grid[l.y][l.x]))
  .map(l => Object.assign({}, l, { kind: l.id === 'market' ? 'market' : (l.id === 'sanshengbei' ? 'stele' : 'guild') }));

WAR_LANDMARKS.forEach(lm => {
  LANDMARKS.push({
    id: lm.id,
    name: lm.name,
    desc: lm.desc,
    kind: lm.kind,
    sector: lm.sector,
    faction: lm.faction,
    x: lm.x,
    y: lm.y,
    w: lm.w,
    h: lm.h
  });
});

const LM_CHAR_MAP = {};
LANDMARKS.forEach(lm => {
  if (lm.ch) LM_CHAR_MAP[lm.ch] = lm;
  else {
    const c = grid[lm.y][lm.x];
    LM_CHAR_MAP[c] = lm;
  }
});
WAR_LANDMARKS.forEach(lm => { LM_CHAR_MAP[lm.ch] = lm; });

/* 基于公开高德坐标与地形安全最短路，在三大战区内补充连村乡道/土路（不跨水域、不穿山峰、不占主城地标） */
function findDryPath(sx, sy, tx, ty) {
  const dist = new Float64Array(W * H).fill(1e9);
  const prev = new Int32Array(W * H).fill(-1);
  const vis = new Uint8Array(W * H);
  dist[sy * W + sx] = 0;
  const q = [[0, sx, sy]];
  while (q.length) {
    q.sort((a, b) => a[0] - b[0]);
    const [, x, y] = q.shift();
    const i = y * W + x;
    if (vis[i]) continue;
    vis[i] = 1;
    if (x === tx && y === ty) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || !opened(nx, ny)) continue;
      const c = grid[ny][nx];
      if ('~MDHSe123456SYWPNCJBG'.includes(c)) continue;
      if (dx && dy) {
        const c1 = grid[y][nx], c2 = grid[ny][x];
        if ('~M'.includes(c1) || '~M'.includes(c2)) continue;
      }
      const step = (dx && dy ? 1.414 : 1) * (c === '.' ? 1 : (c === '^' ? 2.1 : ('=#+-'.includes(c) ? 1.35 : 3)));
      const ni = ny * W + nx;
      if (dist[i] + step < dist[ni]) {
        dist[ni] = dist[i] + step;
        prev[ni] = i;
        q.push([dist[ni], nx, ny]);
      }
    }
  }
  if (prev[ty * W + tx] < 0) return null;
  const out = [];
  let cur = ty * W + tx;
  while (cur >= 0) {
    out.push([cur % W + 0.5, Math.floor(cur / W) + 0.5]);
    cur = prev[cur];
  }
  return out.reverse();
}

function simplifyPolyline(pts, tol) {
  if (pts.length <= 2) return pts;
  let maxD = 0, idx = 0;
  const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i][0], pts[i][1], a, b);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > tol) {
    const left = simplifyPolyline(pts.slice(0, idx + 1), tol);
    const right = simplifyPolyline(pts.slice(idx), tol);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

// 依据村庄与高德聚落分布补充河西/古镇/河东安全连村道
const ruralConnectors = [
  { name: '西岭山道', kind: 'track', wps: [[20, 13], [18, 32], [21, 52]] },
  { name: '南坡村道', kind: 'track', wps: [[29, 54], [36, 63], [41, 72]] },
  { name: '东山乡道', kind: 'track', wps: [[81, 50], [96, 65]] },
  { name: '麻坎北环道', kind: 'track', wps: [[93, 104], [116, 104], [136, 115]] },
  { name: '寺沟村道', kind: 'track', wps: [[92, 125], [80, 136]] }
];
if (Array.isArray(amapData.villages)) {
  const GEO = { lon0: 110.984, lat0: 33.259, dlon: 0.00054, dlat: 0.00045 };
  ruralConnectors.forEach(rc => {
    let raw = [];
    for (let i = 0; i < rc.wps.length - 1; i++) {
      const seg = findDryPath(rc.wps[i][0], rc.wps[i][1], rc.wps[i + 1][0], rc.wps[i + 1][1]);
      if (!seg) { raw = []; break; }
      raw = raw.concat(i ? seg.slice(1) : seg);
    }
    if (raw.length < 2) return;
    const pts = clonePts(simplifyPolyline(raw, 0.72));
    CLEAN_ROADS.push({ kind: rc.kind, name: rc.name, pts });
    // 将新乡道沿线空地 '.' 轻度标记为 '-'，使两侧形成临路地块，同时避开水体与山地
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - 1));
      const x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0]) + 1));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - 1));
      const y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1]) + 1));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (grid[y][x] === '.' && segDist(x + 0.5, y + 0.5, a, b) < 0.44) {
            grid[y][x] = '-';
          }
        }
      }
    }
  });
}


// Place the outer gate across the road. Its direction and position also govern passage.
for (const lm of LANDMARKS.filter(l => l.kind === 'pass')) {
  const cx = lm.x + lm.w / 2, cy = lm.y + lm.h / 2;
  let best = Infinity;
  for (const road of CLEAN_ROADS.filter(r => r.name)) for (let i = 1; i < road.pts.length; i++) {
    const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    if (len < 0.001) continue;
    const t = Math.max(0, Math.min(1, ((cx-ax)*dx + (cy-ay)*dy)/(len*len)));
    const x = ax+t*dx, y = ay+t*dy, d = Math.hypot(x-cx, y-cy);
    if (d >= best || /[~H]/.test(grid[Math.floor(y)][Math.floor(x)])) continue;
    best = d;
    lm.checkpoint = { x, y, angle: Math.atan2(dx, dy), road: road.name };
  }
  if (best > 3) throw new Error('No road for ' + lm.name);
}
/* ================================================================
 * 3. 战场地块。沿街先留路肩，再按同一路段、同一侧划成连贯的前排。
 * ================================================================ */
const ROAD_WIDTH = { old: 0.55, main: 0.62, vmain: 0.48, lane: 0.30, track: 0.23 };
const roadSegments = CLEAN_ROADS.flatMap(rd => rd.pts.slice(1).map((b, i) => [rd.pts[i], b, rd.kind]));
const frontage = new Array(W * H);
const roadMargins = new Uint8Array(W * H);
for (const [roadId, road] of CLEAN_ROADS.entries()) {
  const margin = (ROAD_WIDTH[road.kind] || 0.44) / 2 + 0.14;
  for (let i = 1; i < road.pts.length; i++) {
    const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i];
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    const left = Math.max(0, Math.floor(Math.min(ax, bx) - 2)), right = Math.min(W - 1, Math.floor(Math.max(ax, bx) + 2));
    const top = Math.max(0, Math.floor(Math.min(ay, by) - 2)), bottom = Math.min(H - 1, Math.floor(Math.max(ay, by) + 2));
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const key = y * W + x, vx = x + 0.5 - ax, vy = y + 0.5 - ay;
      const u = Math.max(0, Math.min(1, (vx * dx + vy * dy) / length ** 2));
      const sx = vx - u * dx, sy = vy - u * dy, distance = Math.hypot(sx, sy);
      // Leave a consistent verge even when the road skirts a cell corner.
      if (distance < margin + (Math.abs(dx) + Math.abs(dy)) / length * 0.35) roadMargins[key] = 1;
      if (!'.^'.includes(grid[y][x]) || distance > 1.85 || distance >= (frontage[key]?.distance ?? Infinity)) continue;
      const side = dx * vy - dy * vx >= 0 ? 1 : -1;
      const face = Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 3 : 1) : (sy > 0 ? 0 : 2);
      frontage[key] = { distance, key: roadId * 2 + (side > 0 ? 1 : 0), face,
        axis: [ax, ay, dx / length, dy / length, side, margin - 0.14] };
    }
  }
}
const checkpointCells = new Set();
for (const { checkpoint } of LANDMARKS.filter(lm => lm.checkpoint)) {
  const { x, y, angle } = checkpoint;
  // Reserve the ground along both wall wings and the depth of the gate house.
  for (let cy = Math.floor(y) - 3; cy <= Math.floor(y) + 3; cy++) for (let cx = Math.floor(x) - 3; cx <= Math.floor(x) + 3; cx++) {
    const dx = cx + 0.5 - x, dy = cy + 0.5 - y;
    if (Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) < 2.65 &&
        Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) < 0.95) checkpointCells.add(cy * W + cx);
  }
}

function cellHash(x, y) {
  const h = Math.sin(x * 157.31 + y * 271.97 + 13.7) * 43758.5453;
  return h - Math.floor(h);
}

function buyClass(x, y) {
  const key = y * W + x;
  if (!opened(x, y) || roadMargins[key] || checkpointCells.has(key)) return null;
  const c = grid[y]?.[x];
  if (c === '.') return frontage[key] ? 'lot' : 'field';
  return c === '^' ? 'hill' : null;
}

const part = new Array(W * H).fill(-1);
function allocate(x, y, cls, shapes, front) {
  for (const [width, height] of shapes) {
    const pid = y * W + x, members = [];
    for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
      const gx = x + dx, gy = y + dy;
      if (gx >= W || gy >= H || buyClass(gx, gy) !== cls) continue;
      const key = gy * W + gx, other = frontage[key];
      if (part[key] === -1 && (!front || (other.key === front.key && other.face === front.face))) members.push(key);
    }
    if (members.length !== width * height) continue;
    for (const key of members) part[key] = pid;
    return;
  }
}

// Most street parcels share two- or three-cell fronts. Leftover cells create breathing space.
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const key = y * W + x, front = frontage[key];
  if (!front || part[key] >= 0 || buyClass(x, y) !== 'lot') continue;
  const streetShapes = [[3, 1], [2, 1], [1, 1]];
  allocate(x, y, 'lot', front.face % 2 ? streetShapes.map(([w, h]) => [h, w]) : streetShapes, front);
}
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const key = y * W + x, cls = buyClass(x, y);
  if (part[key] >= 0 || (cls !== 'field' && cls !== 'hill')) continue;
  allocate(x, y, cls, [[3, 3], [3, 2], [2, 3], [2, 2], [2, 1], [1, 2], [1, 1]]);
}

// 收集地块外框索引，用于在要道旁自动挑选少量优质地块预置示范营寨/哨塔/粮仓/铁坊
const parcelMeta = {};
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const pid = part[i];
    if (pid < 0) continue;
    const pm = parcelMeta[pid] || (parcelMeta[pid] = { pid, ax: W, ay: H, x1: -1, y1: -1, n: 0, cls: buyClass(x, y) });
    pm.ax = Math.min(pm.ax, x);
    pm.ay = Math.min(pm.ay, y);
    pm.x1 = Math.max(pm.x1, x);
    pm.y1 = Math.max(pm.y1, y);
    pm.n++;
  }
}
Object.values(parcelMeta).forEach(pm => {
  pm.pw = pm.x1 - pm.ax + 1;
  pm.ph = pm.y1 - pm.ay + 1;
});

/* ================================================================
 * 4. 在三大战区挑选关键战略地块预置初始军事建筑（营寨/哨塔/粮仓/铁坊/水寨）
 * ================================================================ */
const PRESET_SPECS = [
  // 河西战区（秦川商会）
  { name: '穆营常平仓', shop: 'village', faction: 'qinchuan', tx: 33, ty: 6, minW: 2, minH: 2 },
  { name: '西岭铁冶坊', shop: 'workshop', faction: 'qinchuan', tx: 22, ty: 49, minW: 2, minH: 1 },
  { name: '白浪望楼', shop: 'watchtower', faction: 'qinchuan', tx: 42, ty: 17, minW: 1, minH: 1 },
  { name: '白浪转运栈', shop: 'relay', faction: 'qinchuan', tx: 35, ty: 25, minW: 2, minH: 1 },
  { name: '白寺村坞', shop: 'hamlet', faction: 'qinchuan', tx: 28, ty: 14, minW: 2, minH: 1 },
  { name: '白浪虎贲营', shop: 'camp', faction: 'qinchuan', tx: 30, ty: 20, minW: 2, minH: 2 },
  { name: '魏村烽燧', shop: 'outpost', faction: 'qinchuan', tx: 37, ty: 32, minW: 1, minH: 1 },
  { name: '西渡戍寨', shop: 'bastion', faction: 'qinchuan', tx: 44, ty: 48, minW: 2, minH: 1 },
  // 古镇战区（楚水商会）
  { name: '东山骠骑营', shop: 'camp', faction: 'chushui', tx: 81, ty: 50, minW: 2, minH: 2 },
  { name: '丹江水师坞', shop: 'waterfort', faction: 'chushui', tx: 55, ty: 51, minW: 2, minH: 2 },
  { name: '古街行栈', shop: 'relay', faction: 'chushui', tx: 60, ty: 22, minW: 1, minH: 1 },
  { name: '泰安商栈', shop: 'courtyard', faction: 'chushui', tx: 65, ty: 33, minW: 1, minH: 1 },
  { name: '北桥望台', shop: 'watchtower', faction: 'chushui', tx: 56, ty: 12, minW: 1, minH: 1 },
  { name: '张村军仓', shop: 'granary', faction: 'chushui', tx: 93, ty: 63, minW: 2, minH: 2 },
  { name: '古镇校军场', shop: 'muster', faction: 'chushui', tx: 65, ty: 34, minW: 2, minH: 2 },
  { name: '南街戍堡', shop: 'bastion', faction: 'chushui', tx: 64, ty: 40, minW: 2, minH: 1 },
  { name: '史村屯营', shop: 'camp', faction: 'chushui', tx: 83, ty: 76, minW: 2, minH: 2 },
  // 河东战区（商洛盟）
  { name: '北川中军营', shop: 'camp', faction: 'shangluo', tx: 125, ty: 77, minW: 2, minH: 2 },
  { name: '河湾水师寨', shop: 'waterfort', faction: 'shangluo', tx: 103, ty: 94, minW: 2, minH: 2 },
  { name: '全庄商肆', shop: 'shop', faction: 'shangluo', tx: 103, ty: 112, minW: 2, minH: 1 },
  { name: '会沟冶坊', shop: 'workshop', faction: 'shangluo', tx: 93, ty: 128, minW: 2, minH: 1 },
  { name: '麻坎大仓', shop: 'granary', faction: 'shangluo', tx: 136, ty: 116, minW: 2, minH: 2 },
  { name: '吴村太仓', shop: 'granary', faction: 'shangluo', tx: 128, ty: 122, minW: 2, minH: 2 },
  { name: '丹阳外堡', shop: 'fort', faction: 'shangluo', tx: 120, ty: 124, minW: 2, minH: 2 },
  { name: '吴村东望台', shop: 'watchtower', faction: 'shangluo', tx: 132, ty: 129, minW: 1, minH: 1 },
  { name: '吴村演武场', shop: 'muster', faction: 'shangluo', tx: 123, ty: 128, minW: 2, minH: 2 },
  { name: '全庄巡防堡', shop: 'bastion', faction: 'shangluo', tx: 106, ty: 115, minW: 2, minH: 1 },
  { name: '山根烽火台', shop: 'outpost', faction: 'shangluo', tx: 140, ty: 136, minW: 1, minH: 1 }
];

const usedPids = new Set();
const PRESET_PLOTS = [];
const water = map.flatMap((row, y) => Array.from(row).flatMap((ch, x) => ch === '~' ? [[x + 0.5, y + 0.5]] : []));
function demRelief(pm) {
  const heights = [];
  for (let y = pm.ay; y <= pm.y1 + 1; y++) {
    for (let x = pm.ax; x <= pm.x1 + 1; x++) {
      heights.push(dem.data[(y + dem.pad) * (dem.cols + 1) + x + dem.pad]);
    }
  }
  return Math.max(...heights) - Math.min(...heights);
}
PRESET_SPECS.forEach(spec => {
  let best = null, bestScore = 1e9;
  for (const pm of Object.values(parcelMeta)) {
    if (usedPids.has(pm.pid)) continue;
    if (pm.pw < spec.minW || pm.ph < spec.minH) continue;
    if (pm.pw > 3 || pm.ph > 3) continue;
    const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
    const d = Math.hypot(x - spec.tx, y - spec.ty);
    if (d > (spec.shop === 'waterfort' ? 18 : 12)) continue;
    const street = ['shop', 'relay', 'courtyard', 'hamlet'].includes(spec.shop);
    const supply = ['granary', 'village'].includes(spec.shop);
    if ((street && pm.cls !== 'lot') || (supply && pm.cls !== 'field')) continue;
    const relief = demRelief(pm);
    if (relief > (spec.shop === 'watchtower' ? 140 : 65)) continue;
    const road = Math.min(...roadSegments.map(([a, b]) => segDist(x, y, a, b)));
    if (road > (street ? 2.5 : 6)) continue;
    const protectedSite = WAR_LANDMARKS.some(lm =>
      Math.hypot(Math.max(lm.x - x, x - lm.x - lm.w, 0), Math.max(lm.y - y, y - lm.y - lm.h, 0)) < 1.2);
    if (protectedSite) continue;
    const river = spec.shop === 'waterfort' ? Math.min(...water.map(([wx, wy]) => Math.hypot(x - wx, y - wy))) : 0;
    if (river > 3.8) continue;
    const score = d + 0.65 * road + 0.03 * relief + 1.5 * river;
    if (score < bestScore) { bestScore = score; best = pm; }
  }
  if (best) {
    usedPids.add(best.pid);
    PRESET_PLOTS.push({
      pid: best.pid,
      ax: best.ax,
      ay: best.ay,
      pw: best.pw,
      ph: best.ph,
      name: spec.name,
      shop: spec.shop,
      faction: spec.faction,
      district: spec.faction === 'qinchuan' ? 'hexi' : spec.faction === 'shangluo' || spec.name === '会沟冶铁坊' ? 'hedong' : 'guzhen'
    });
  } else console.warn('No suitable parcel:', spec.name);
});

// Named towns and bridge approaches define settlement clusters. Reserve player lots before filling them in.
const districts = [
  { id: 'hexi', name: '河西区', faction: 'qinchuan', x: 32, y: 21, points: [
    [32, 19, 12, '白浪老街', 'street', true], [46, 47, 8, '西渡', 'ferry'], [22, 53, 9, '西岭', 'workshops', true],
    [18, 31, 8, '白寺', 'village'], [12, 9, 8, '三省桥', 'ferry'], [22, 69, 8, '南坡', 'village']] },
  { id: 'guzhen', name: '古镇区', faction: 'chushui', x: 60, y: 28, points: [
    [59, 13, 9, '北街', 'street'], [61, 25, 10, '中街', 'street'], [63, 36, 11, '南街', 'street', true],
    [59, 49, 9, '古码头', 'ferry'], [81, 50, 9, '东山', 'village', true], [80, 78, 8, '史村', 'village'],
    [96, 65, 9, '张村', 'village']] },
  { id: 'hedong', name: '河东区', faction: 'shangluo', x: 123, y: 122, points: [
    [123, 78, 9, '北川', 'village'], [103, 84, 9, '河东渡', 'ferry'], [106, 112, 11, '全庄', 'street', true],
    [125, 125, 12, '吴村', 'street', true], [136, 117, 9, '麻坎', 'village'], [139, 137, 8, '山根', 'village'],
    [93, 126, 9, '会沟', 'workshops'], [80, 136, 9, '寺沟', 'village', true]] }
];
// 建筑风格按区域集中：三大区主城区统一用 P3 贴图砖木建筑，其余村落、渡口、工坊统一用 P4 低多边形建筑。
const MAIN_CITY_QUARTERS = new Set([
  '白浪老街',            // 河西 · 白浪城
  '北街', '中街', '南街', // 古镇 · 荆紫关城
  '吴村'                 // 河东 · 丹阳城
]);
const archOf = (name) => MAIN_CITY_QUARTERS.has(name) ? 'pbr' : 'proc';

const neighborhoods = districts.flatMap(({ id, faction, points }) => points.map(([x, y, radius, name, role, develop]) =>
  ({ x, y, radius, district: id, name, role, develop, faction, architecture: archOf(name), sites: [] })));
for (const pm of Object.values(parcelMeta)) {
  if (usedPids.has(pm.pid)) continue;
  const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
  const area = neighborhoods.reduce((best, next) => {
    const distance = Math.hypot(next.x - x, next.y - y) / next.radius;
    return distance < best.distance ? { zone: next, distance } : best;
  }, { zone: null, distance: 1 });
  if (!area.zone || demRelief(pm) > 78) continue;
  if (WAR_LANDMARKS.some(lm => x >= lm.x - 0.65 && x <= lm.x + lm.w + 0.65 && y >= lm.y - 0.65 && y <= lm.y + lm.h + 0.65)) continue;
  let road = Infinity, kind = '';
  for (const [a, b, type] of roadSegments) {
    const distance = segDist(x, y, a, b);
    if (distance < road) { road = distance; kind = type; }
  }
  if (road > 4.2) continue;
  area.zone.sites.push({ ...pm, x, y, distance: area.distance, road, kind,
    rank: area.distance + road * 0.14 + cellHash(pm.ax, pm.ay) * 0.16 });
}

const playerPlots = [];
const npcPlots = [];
const assignedPids = new Set(PRESET_PLOTS.map(p => p.pid));
const clusterBuildings = {
  street: [['商栈', 'relay'], ['望楼', 'watchtower'], ['常平仓', 'granary'], ['巡防营', 'camp']],
  ferry: [['渡口哨楼', 'watchtower'], ['水防寨', 'bastion'], ['转运粮仓', 'granary']],
  workshops: [['冶铁坊', 'workshop'], ['护卫营', 'camp'], ['山驿', 'relay']],
  village: [['村口望楼', 'watchtower'], ['社仓', 'granary'], ['田庄', 'village']]
};
for (const area of neighborhoods) {
  const available = area.sites.sort((a, b) => a.rank - b.rank);
  let expansionAnchor;
  const reserve = (pm) => {
    assignedPids.add(pm.pid);
    playerPlots.push({
      pid: pm.pid,
      ax: pm.ax,
      ay: pm.ay,
      pw: pm.pw,
      ph: pm.ph,
      area: pm.n,
      city: pm.n >= 9,
      district: area.district,
      neighborhood: area.name,
      architecture: area.architecture
    });
  };
  if (area.develop) {
    const outer = available.filter(pm => !assignedPids.has(pm.pid) && pm.n >= 2 && pm.distance > 0.35 && pm.cls !== 'hill' && pm.road <= 4.8 && demRelief(pm) < 62);
    const anchor = outer.find(pm => pm.n >= 6) || outer.find(pm => pm.n >= 4) || outer.find(pm => pm.cls === 'field') || outer[0];
    if (anchor) {
      expansionAnchor = anchor;
      const grouped = [...outer].sort((a, b) => (b.n >= 4 ? 0 : 1) - (a.n >= 4 ? 0 : 1) ||
        Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y))
        .filter(pm => Math.hypot(pm.x - anchor.x, pm.y - anchor.y) < 6.4);
      for (const pm of grouped.slice(0, 10)) reserve(pm);
    }
  }
  for (const [suffix, shop] of clusterBuildings[area.role]) {
    const spacious = ['camp', 'granary', 'village', 'workshop', 'bastion'].includes(shop);
    const suitable = available.filter(pm => !assignedPids.has(pm.pid) && pm.cls !== 'hill' &&
      pm.road < (spacious ? 4.2 : 2.6) && demRelief(pm) < 65);
    const chosen = spacious ? suitable.find(pm => pm.pw >= 2 && pm.ph >= 2) : suitable[0];
    if (!chosen) continue;
    assignedPids.add(chosen.pid);
    PRESET_PLOTS.push({ pid: chosen.pid, ax: chosen.ax, ay: chosen.ay, pw: chosen.pw, ph: chosen.ph,
      name: area.name + suffix, neighborhood: area.name, district: area.district, shop, faction: area.faction });
  }
  const expansion = available.filter(pm => !assignedPids.has(pm.pid) && pm.n >= 2 && pm.distance >= 0.22 && pm.cls !== 'hill' &&
    pm.road <= 5.2 && demRelief(pm) < 62);
  expansionAnchor ||= expansion.find(pm => pm.n >= 4) || expansion.find(pm => pm.cls === 'field') || expansion[0];
  if (expansionAnchor) {
    const remaining = (area.develop ? 24 : 15) - playerPlots.filter(plot => plot.neighborhood === area.name).length;
    const nearby = expansion.map(pm => ({ pm, distance: Math.hypot(pm.x - expansionAnchor.x, pm.y - expansionAnchor.y) }))
      .filter(item => item.distance < 6.8)
      .sort((a, b) => (b.pm.n >= 4 ? 1 : 0) - (a.pm.n >= 4 ? 1 : 0) || a.distance - b.distance);
    for (const { pm } of nearby.slice(0, remaining)) reserve(pm);
  }
  const frontage = available.filter(pm => !assignedPids.has(pm.pid) && pm.cls === 'lot' && pm.road < 3.5);
  const outskirts = available.filter(pm => !assignedPids.has(pm.pid) && (pm.cls === 'field' || pm.cls === 'hill') && pm.road < 3.9);
  const lots = frontage.slice(0, Math.round(area.radius * 2.2)).concat(outskirts.slice(0, area.role === 'street' ? 14 : 12));
  for (const pm of lots) {
    assignedPids.add(pm.pid);
    const variety = cellHash(pm.ax + 17, pm.ay - 31);
    let shop;
    if (area.architecture === 'pbr') {
      // 主城区：临街连排二层商铺，内巷马头墙合院，不放农舍
      shop = pm.cls === 'lot' ? (variety > 0.22 ? 'streetfront' : 'homestead') : (variety > 0.3 ? 'homestead' : 'farmstead');
    } else if (area.role === 'ferry' || area.role === 'workshops' || area.role === 'street') {
      // 渡口、工坊、集镇：临街挑棚铺面，后排院落
      shop = pm.cls === 'lot' ? (variety > 0.3 ? 'streetfront' : 'homestead') : (variety > 0.4 ? 'homestead' : 'farmstead');
    } else {
      // 村落：院落和农舍为主
      shop = pm.cls === 'lot' && variety > 0.75 ? 'streetfront' : (variety > 0.4 ? 'homestead' : 'farmstead');
    }
    const titleSuffix = shop === 'streetfront' ? '商坊' : shop === 'homestead' ? '院落' : '农舍';
    npcPlots.push({ pid: pm.pid, shop, faction: area.faction, district: area.district, neighborhood: area.name, architecture: area.architecture, name: area.name + titleSuffix });
  }
}

// Named strategic lots follow the architecture of their nearest settlement.
for (const plot of PRESET_PLOTS) {
  const neighborhood = neighborhoods.find(area => area.name === plot.neighborhood) ||
    [...neighborhoods].sort((a, b) => Math.hypot(a.x - plot.ax, a.y - plot.ay) -
      Math.hypot(b.x - plot.ax, b.y - plot.ay))[0];
  plot.neighborhood = plot.neighborhood || neighborhood.name;
  plot.architecture = neighborhood.architecture;
}

// 将三大战区内其余平缓、靠路的闲置大片空地进一步划为可建地块（不扩地图，只细化空地划块，且保留呼吸间距避免拥挤）
const openExtras = Object.values(parcelMeta)
  .filter(pm => {
    if (assignedPids.has(pm.pid) || !opened(pm.ax, pm.ay)) return false;
    if (pm.cls === 'hill' && pm.n < 4) return false;
    if (demRelief(pm) > 65 || pm.n < 2) return false;
    const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
    if (WAR_LANDMARKS.some(lm => x >= lm.x - 0.8 && x <= lm.x + lm.w + 0.8 && y >= lm.y - 0.8 && y <= lm.y + lm.h + 0.8)) return false;
    const road = Math.min(...roadSegments.map(([a, b]) => segDist(x, y, a, b)));
    return road <= 6.5;
  })
  .map(pm => {
    const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
    const nearest = neighborhoods.reduce((best, area) => {
      const d = Math.hypot(area.x - x, area.y - y);
      return d < best.d ? { area, d } : best;
    }, { area: neighborhoods[0], d: Infinity }).area;
    return { pm, x, y, nearest };
  })
  .sort((a, b) => b.pm.n - a.pm.n || cellHash(b.pm.ax, b.pm.ay) - cellHash(a.pm.ax, a.pm.ay));

const districtPlotCounts = { hexi: 0, guzhen: 0, hedong: 0 };
playerPlots.forEach(p => { districtPlotCounts[p.district] = (districtPlotCounts[p.district] || 0) + 1; });
const districtCaps = { hexi: 215, guzhen: 230, hedong: 215 };
const extraCenters = [];

for (const item of openExtras) {
  if (playerPlots.length >= 660) break;
  const { pm, x, y, nearest } = item;
  if ((districtPlotCounts[nearest.district] || 0) >= (districtCaps[nearest.district] || 200)) continue;
  // 留白防拥挤：已有相邻增划地块超过 2 块则跳过
  let neighbors = 0;
  for (let k = 0; k < extraCenters.length; k++) {
    if (Math.hypot(extraCenters[k][0] - x, extraCenters[k][1] - y) < 4.5) {
      if (++neighbors >= 2) break;
    }
  }
  if (neighbors >= 2 && pm.n < 6) continue;
  assignedPids.add(pm.pid);
  extraCenters.push([x, y]);
  districtPlotCounts[nearest.district] = (districtPlotCounts[nearest.district] || 0) + 1;
  playerPlots.push({
    pid: pm.pid,
    ax: pm.ax,
    ay: pm.ay,
    pw: pm.pw,
    ph: pm.ph,
    area: pm.n,
    city: pm.n >= 9,
    district: nearest.district,
    neighborhood: nearest.name,
    architecture: nearest.architecture
  });
}

// 用同一地块地址组织城门防区、城郊粮站与沿路街坊，已占领地块由服务端保留。
for (const plot of npcPlots) {
  const pm = parcelMeta[plot.pid];
  const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
  const gate = WAR_LANDMARKS.filter((lm) => lm.kind === 'pass' && lm.sector === plot.district)
    .find((lm) => Math.hypot(x - lm.x, y - lm.y) <= 5);
  const city = WAR_LANDMARKS.filter((lm) => lm.kind === 'capital' && lm.sector === plot.district)
    .find((lm) => Math.hypot(x - lm.x, y - lm.y) <= 6);
  const road = Math.min(...roadSegments.map(([a, b]) => segDist(x, y, a, b)));
  if (gate && road <= 2.2) plot.warRole = 'outpost';
  else if (city && pm.n >= 2 && plot.shop !== 'streetfront') plot.warRole = 'granary';
  if (plot.warRole) plot.name = (plot.warRole === 'outpost' ? gate.name : city.name) + (plot.warRole === 'outpost' ? '前哨' : '粮站');
}

// Set back ordinary homes around strongpoints. Keep established street frontage continuous
// while leaving larger cultivation strips and open ground between rural compounds.
const retainedHousing = [];
const militaryYards = PRESET_PLOTS.filter(p => ['camp', 'bastion', 'muster', 'waterfort'].includes(p.shop));
for (const plot of npcPlots) {
  const pm = parcelMeta[plot.pid];
  const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
  const nearYard = militaryYards.some(p => Math.hypot(x - p.ax - p.pw / 2, y - p.ay - p.ph / 2) < 2.7);
  const spacing = plot.shop === 'farmstead' ? 2.7 : plot.shop === 'homestead' ? 1.7 : 0;
  if (!plot.warRole && (nearYard || (spacing && retainedHousing.some(other =>
    Math.hypot(x - other.x, y - other.y) < spacing)))) continue;
  retainedHousing.push({plot, x, y});
}
const settlementPlots = retainedHousing.map(entry => entry.plot);

const occupied = new Set([...playerPlots, ...PRESET_PLOTS, ...settlementPlots].map(p => p.pid));

// Grow buildable plots into unassigned land. The original origin and capacity
// of every occupied plot is also valid on the previous layout.
for (const plot of playerPlots) {
  const pm = parcelMeta[plot.pid];
  const front = frontage[plot.pid];
  if (pm.cls === 'hill' || pm.n >= 6) continue;
  const growY = front ? front.face % 2 === 1 : pm.ph < pm.pw;
  const wider = [pm.pw + 1, pm.ph], deeper = [pm.pw, pm.ph + 1];
  const shapes = growY ? [deeper, wider] : [wider, deeper];
  for (const [pw, ph] of shapes) {
    if (pw > 3 || ph > 3 || pw * ph > 6) continue;
    const added = [];
    for (let dy = 0; dy < ph; dy++) for (let dx = 0; dx < pw; dx++) {
      if (dx < pm.pw && dy < pm.ph) continue;
      const x = pm.ax + dx, y = pm.ay + dy, key = y * W + x;
      const cls = x < W && y < H ? buyClass(x, y) : null;
      const other = frontage[key];
      if (!occupied.has(part[key]) && (cls === 'field' ||
          cls === 'lot' && front && other.key === front.key && other.face === front.face)) added.push(key);
    }
    const x1 = pm.ax + pw - 1, y1 = pm.ay + ph - 1;
    if (added.length !== pw * ph - pm.n || demRelief({ ...pm, x1, y1 }) > 62) continue;
    for (const key of added) part[key] = pm.pid;
    Object.assign(pm, { pw, ph, x1, y1, n: pw * ph });
    Object.assign(plot, { pw, ph, area: pm.n });
    break;
  }
}

// Short game-only access tracks from the lot boundary to an existing surveyed road.
for (const site of PRESET_PLOTS) {
  const { ax, ay, pw, ph } = site;
  const edges = [[ax, ay + ph/2], [ax + pw, ay + ph/2], [ax + pw/2, ay], [ax + pw/2, ay + ph]];
  let best;
  let adjacent = false;
  for (const start of edges) for (const [a, b] of roadSegments) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const u = Math.min(1, Math.max(0, ((start[0]-a[0])*dx + (start[1]-a[1])*dy) / (dx*dx + dy*dy || 1)));
    const end = [a[0] + dx*u, a[1] + dy*u];
    const gap = Math.hypot(end[0]-start[0], end[1]-start[1]);
    if (gap <= 0.42) adjacent = true;
    if (gap <= 0.42 || gap > 3.6 || gap >= (best?.gap ?? Infinity)) continue;
    const steps = Math.ceil(gap / 0.12);
    let clear = true;
    for (let i = 1; i <= steps; i++) {
      const x = Math.floor(start[0] + (end[0]-start[0])*i/steps);
      const y = Math.floor(start[1] + (end[1]-start[1])*i/steps);
      if (!map[y]?.[x] || /[~M]/.test(map[y][x]) || occupied.has(part[y*W+x]) ||
          LANDMARKS.some(l => x >= l.x && x < l.x+l.w && y >= l.y && y < l.y+l.h)) {
        clear = false;
        break;
      }
    }
    if (clear) best = { gap, pts: [start, end] };
  }
  if (!adjacent && best) CLEAN_ROADS.push({ kind: 'track', name: '', accessFor: site.pid, pts: best.pts });
}

// 同时收集道路名与水名位置用于清晰标注
const ROAD_LABELS = [];
const seenRoads = new Set();
CLEAN_ROADS.forEach(rd => {
  if (!rd.name || seenRoads.has(rd.name)) return;
  const mid = rd.pts[Math.floor(rd.pts.length / 2)];
  ROAD_LABELS.push({ name: rd.name, x: mid[0], y: mid[1], main: rd.kind === 'old' || rd.kind === 'main' });
  seenRoads.add(rd.name);
});

// V2 原始桥线经过了这三个漏标的水格。只恢复对应桥面的连续路段。
const bridgeGaps = new Map([
  ['白寺路', [[20, 11]]], // 白浪桥东端
  ['荆关大桥', [[77, 93], [79, 95]]]
]);
const bridgeCells = Array.from(bridgeGaps.values()).flat();
for (const [x, y] of bridgeCells) {
  if (map[y][x] !== '~') throw new Error(`Bridge gap no longer matches the snapshot: ${x},${y}`);
}
const bridgeKeys = new Map(Array.from(bridgeGaps, ([name, cells]) =>
  [name, new Set(cells.map(([x, y]) => y * W + x))]));
const dryRoads = [];
for (const road of CLEAN_ROADS) {
  const bridge = bridgeKeys.get(road.name);
  let segment = [];
  const flush = () => {
    if (segment.length >= 2) dryRoads.push({ ...road, pts: segment });
    segment = [];
  };
  for (let i = 1; i < road.pts.length; i++) {
    const a = road.pts[i - 1], b = road.pts[i];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const cuts = [0, 1];
    for (const [start, end] of [[a[0], b[0]], [a[1], b[1]]]) {
      if (start === end) continue;
      for (let edge = Math.floor(Math.min(start, end)) + 1; edge < Math.max(start, end); edge++) {
        cuts.push((edge - start) / (end - start));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j++) {
      const left = cuts[j - 1], right = cuts[j];
      if (right - left < 1e-9) continue;
      const mid = (left + right) / 2;
      const x = Math.floor(a[0] + dx * mid), y = Math.floor(a[1] + dy * mid);
      if (x < 0 || y < 0 || x >= W || y >= H || (map[y][x] === '~' && !bridge?.has(y * W + x))) { flush(); continue; }
      const inset = Math.min(0.00001, (right - left) / 4);
      const start = left + inset, end = right - inset;
      segment.push([a[0] + dx * start, a[1] + dy * start], [a[0] + dx * end, a[1] + dy * end]);
    }
  }
  flush();
}
const CLEAN_MAP = grid.map(arr => arr.join(''));
const payload = {
  w: W,
  h: H,
  source: source.source,
  layout: 'districts-7',
  regions,
  districts: districts.map(({ id, name, x, y }) => ({ id, name, x, y })),
  places,
  roads: dryRoads,
  bridgeCells,
  roadLabels: ROAD_LABELS,
  landmarks: LANDMARKS,
  part: part.map(pid => occupied.has(pid) ? pid : -1),
  fronts: Object.fromEntries([...occupied].filter(pid => parcelMeta[pid].cls === 'lot').map(pid => [pid, frontage[pid].face])),
  streetAxes: Object.fromEntries([...occupied].filter(pid => parcelMeta[pid].cls === 'lot')
    .map(pid => [pid, frontage[pid].axis.map(value => Number(value.toFixed(5)))])),
  presetPlots: PRESET_PLOTS,
  playerPlots,
  npcPlots: settlementPlots,
  map: CLEAN_MAP
};

const outPath = path.join(preview, 'war-base-map.js');
fs.writeFileSync(
  outPath,
  '/* 由 scripts/build-war-base.js 生成：复用 V2 主城镇底座 + 高德/OSM 路网修复 + 贴合地块建筑与全图地块划分 */\n' +
  'window.WAR_BASE_MAP = ' + JSON.stringify(payload) + ';\n',
  'utf8'
);

console.log('Generated war-base-map.js:', W + 'x' + H,
  '| clean roads:', CLEAN_ROADS.length, '(from ' + roads.length + ')',
  '| parcels:', Object.keys(parcelMeta).length,
  '| landmarks:', LANDMARKS.length,
  '| strategic sites:', PRESET_PLOTS.length,
  '| NPC lots:', settlementPlots.length,
  '| player lots:', playerPlots.length
);
