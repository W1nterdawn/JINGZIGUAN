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

/* 修补干地上的路口，以及更远但方向相对的同类路段。 */
function snapRoadEndpoints(roadList, mapGrid) {
  const dryLine = (a, b) => {
    const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.14));
    for (let i = 0; i <= steps; i++) {
      const gx = Math.floor(a[0] + (b[0] - a[0]) * i / steps);
      const gy = Math.floor(a[1] + (b[1] - a[1]) * i / steps);
      if (gx < 0 || gy < 0 || gx >= W || gy >= H) return false;
      const ch = mapGrid[gy][gx];
      if (ch === '~' || ch === 'M') return false;
    }
    return true;
  };
  const nearestOnRoad = (pts, px, py) => {
    let bestD = Infinity, bestP = null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));
      const q = [Number((a[0] + dx * u).toFixed(2)), Number((a[1] + dy * u).toFixed(2))];
      const d = Math.hypot(px - q[0], py - q[1]);
      if (d < bestD) { bestD = d; bestP = q; }
    }
    return { d: bestD, p: bestP };
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let ri = 0; ri < roadList.length; ri++) {
      const rd = roadList[ri];
      for (const start of [true, false]) {
        const endIdx = start ? 0 : rd.pts.length - 1;
        const ep = rd.pts[endIdx];
        const inside = rd.pts[start ? 1 : endIdx - 1];
        if (ep[0] < 0.8 || ep[1] < 0.8 || ep[0] > W - 0.8 || ep[1] > H - 0.8) continue;
        let best = null;
        for (let oi = 0; oi < roadList.length; oi++) {
          if (oi === ri) continue;
          const n = nearestOnRoad(roadList[oi].pts, ep[0], ep[1]);
          if (n.d <= 0.04) { best = null; break; } // 已精确连通
          const angle = n.p && ((ep[0] - inside[0]) * (n.p[0] - ep[0]) + (ep[1] - inside[1]) * (n.p[1] - ep[1])) /
            (Math.hypot(ep[0] - inside[0], ep[1] - inside[1]) * n.d || 1);
          if (n.d <= 2.15 && angle >= -0.17 && (!best || n.d < best.d) && dryLine(ep, n.p)) {
            best = n;
          }
        }
        if (best && best.p) {
          if (start) rd.pts.unshift(best.p);
          else rd.pts.push(best.p);
        }
      }
    }
  }
  const ends = roadList.flatMap(rd => [true, false].map(start => {
    const p = rd.pts[start ? 0 : rd.pts.length - 1];
    const inside = rd.pts[start ? 1 : rd.pts.length - 2];
    const dx = p[0] - inside[0], dy = p[1] - inside[1], len = Math.hypot(dx, dy) || 1;
    return { rd, start, p, dx: dx / len, dy: dy / len };
  }));
  const continuations = [];
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i], b = ends[j];
    if (a.rd === b.rd || a.rd.kind !== b.rd.kind ||
        (a.rd.name && b.rd.name && a.rd.name !== b.rd.name)) continue;
    const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1], gap = Math.hypot(dx, dy);
    if (gap <= 2.15 || gap > 3.8 || a.dx * dx + a.dy * dy < gap * 0.8 ||
        b.dx * dx + b.dy * dy > -gap * 0.8 || !dryLine(a.p, b.p)) continue;
    continuations.push({ a, b, gap });
  }
  const used = new Set();
  continuations.sort((a, b) => a.gap - b.gap);
  for (const { a, b } of continuations) {
    if (used.has(a) || used.has(b)) continue;
    if (a.start) a.rd.pts.unshift(b.p);
    else a.rd.pts.push(b.p);
    used.add(a);
    used.add(b);
  }
}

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

// 补全所有断头支路与干道的衔接，消除路网细微断口
snapRoadEndpoints(CLEAN_ROADS, grid);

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
const economy = { plots: town.blankPlots() };
economy.part = town.buildParcels(economy);
// A surveyed road may occupy only part of an economy cell. Its actual width
// below governs the buildable frontage, even where the connector was marked.
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (grid[y][x] === '-' && map[y][x] === '.' && economy.part[y * W + x] >= 0) grid[y][x] = '.';
}
const frontage = new Array(W * H);
const roadSegmentsByCell = new Map();
for (const [roadId, road] of CLEAN_ROADS.entries()) {
  const halfWidth = (ROAD_WIDTH[road.kind] || 0.44) / 2;
  let axis = null, travelled = 0;
  for (let i = 1; i < road.pts.length; i++) {
    const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i];
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    const tx = dx / length, ty = dy / length;
    if (!axis || tx * axis[2] + ty * axis[3] < 0.991 ||
        Math.abs((bx - axis[0]) * axis[3] - (by - axis[1]) * axis[2]) > 0.18) axis = [ax, ay, tx, ty, i];
    const left = Math.max(0, Math.floor(Math.min(ax, bx) - 3)), right = Math.min(W - 1, Math.floor(Math.max(ax, bx) + 3));
    const top = Math.max(0, Math.floor(Math.min(ay, by) - 3)), bottom = Math.min(H - 1, Math.floor(Math.max(ay, by) + 3));
    const segment = { ax, ay, bx, by, halfWidth };
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const key = y * W + x, vx = x + 0.5 - ax, vy = y + 0.5 - ay;
      const u = Math.max(0, Math.min(1, (vx * dx + vy * dy) / length ** 2));
      const sx = vx - u * dx, sy = vy - u * dy, distance = Math.hypot(sx, sy);
      if (distance < 1.32) {
        if (!roadSegmentsByCell.has(key)) roadSegmentsByCell.set(key, []);
        roadSegmentsByCell.get(key).push(segment);
      }
      if (economy.part[key] < 0 || !'.^'.includes(grid[y][x]) ||
          distance > 2.65 || distance >= (frontage[key]?.distance ?? Infinity)) continue;
      const side = axis[2] * (y + 0.5 - axis[1]) - axis[3] * (x + 0.5 - axis[0]) >= 0 ? 1 : -1;
      const nx = -axis[3] * side, ny = axis[2] * side;
      const face = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 3 : 1) : (ny > 0 ? 0 : 2);
      frontage[key] = { distance, key: `${roadId}:${axis[4]}:${side}`, face, roadId, station: travelled + u * length,
        axis: [...axis.slice(0, 4), side, halfWidth] };
    }
    travelled += length;
  }
}
// 让同一经济临街街区（2×2 / 3×2 / 2×3）的前后排共用同一路轴，防止弯道把完整大临街块切碎。
const economyGroups = new Map();
for (let i = 0; i < W * H; i++) {
  const epid = economy.part[i];
  if (epid < 0) continue;
  if (!economyGroups.has(epid)) economyGroups.set(epid, []);
  economyGroups.get(epid).push(i);
}
for (const cells of economyGroups.values()) {
  let best = null;
  for (const key of cells) {
    const f = frontage[key];
    if (f && f.distance <= 1.85 && (!best || f.distance < best.distance)) best = f;
  }
  if (!best || cells.length > 6) {
    // 只有距路 <=1.85 的腹地边缘或 <=6 格临街街区才统一为临街，保护 3×3/4×4 大城址地块
    for (const key of cells) {
      if (frontage[key] && frontage[key].distance > (cells.length > 6 ? 1.25 : 1.85)) frontage[key] = undefined;
    }
    continue;
  }
  for (const key of cells) {
    if (!'.^'.includes(grid[Math.floor(key / W)][key % W])) continue;
    const f = frontage[key];
    if (!f || f.distance <= 2.75) {
      frontage[key] = { ...best, distance: f ? f.distance : best.distance + 1, station: f ? f.station : best.station };
    }
  }
}
const checkpointCells = new Set();
for (const { checkpoint: gate } of LANDMARKS.filter(lm => lm.checkpoint)) {
  const { x, y, angle } = gate;
  // Reserve the ground along both wall wings and the depth of the gate house.
  for (let cy = Math.floor(y) - 3; cy <= Math.floor(y) + 3; cy++) for (let cx = Math.floor(x) - 3; cx <= Math.floor(x) + 3; cx++) {
    const dx = cx + 0.5 - x, dy = cy + 0.5 - y;
    if (cx >= 0 && cy >= 0 && cx < W && cy < H &&
        Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) < 3.05 &&
        Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) < 1.16) checkpointCells.add(cy * W + cx);
  }
}

function segmentIntersectsFrame(a, b, bounds, margin) {
  let near = 0, far = 1;
  for (let axis = 0; axis < 2; axis++) {
    const lo = bounds[axis] - margin, hi = bounds[axis + 2] + margin;
    const slope = b[axis] - a[axis];
    if (Math.abs(slope) < 1e-7) {
      if (a[axis] < lo || a[axis] > hi) return false;
    } else {
      const t0 = (lo - a[axis]) / slope, t1 = (hi - a[axis]) / slope;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
      if (near > far) return false;
    }
  }
  return true;
}

function fitStreetFrame(ax, ay, pw, ph, front, roomy = false) {
  const [ox, oy, tx, ty, side, halfWidth] = front.axis;
  const nx = -ty * side, ny = tx * side;
  const local = (x, y) => [(x - ox) * tx + (y - oy) * ty, (x - ox) * nx + (y - oy) * ny];
  const world = (u, v) => [ox + tx * u + nx * v, oy + ty * u + ny * v];
  const lo = [ax + 0.04, ay + 0.04], hi = [ax + pw - 0.04, ay + ph - 0.04];
  const limits = [local(lo[0], lo[1]), local(hi[0], lo[1]), local(hi[0], hi[1]), local(lo[0], hi[1])];
  const near = Math.min(...limits.map((p) => p[1]));
  const far = Math.max(...limits.map((p) => p[1]));
  const segments = new Set();
  for (let y = ay; y < ay + ph; y++) for (let x = ax; x < ax + pw; x++) {
    for (const segment of roadSegmentsByCell.get(y * W + x) || []) segments.add(segment);
  }
  const constraints = Array.from(segments, (s) => [local(s.ax, s.ay), local(s.bx, s.by), s.halfWidth]);
  const curbGapAt = (left, right, v) => Math.max(...[0.20, 0.5, 0.80].map(t => {
    const u = left + (right - left) * t;
    return Math.min(...constraints.map(([a, b, roadHalf]) => segDist(u, v, a, b) - roadHalf));
  }));
  const spanAt = (v, interval) => {
    for (const [axis, t, n, origin] of [[0, tx, nx, ox], [1, ty, ny, oy]]) {
      const start = origin + n * v;
      if (Math.abs(t) < 1e-7) {
        if (start < lo[axis] || start > hi[axis]) return false;
      } else {
        const a = (lo[axis] - start) / t, b = (hi[axis] - start) / t;
        interval[0] = Math.max(interval[0], Math.min(a, b));
        interval[1] = Math.min(interval[1], Math.max(a, b));
      }
    }
    return interval[1] - interval[0] >= 0.30;
  };
  const verge = halfWidth + 0.115;
  const bandDepth = 0.43;
  let best;
  const consider = (v, regular) => {
    for (const depth of [2.65, 2.30, 1.98, 1.72, 1.50, 1.32, 1.16, 1.02, 0.90, 0.82, 0.72, 0.64, 0.54, 0.42, 0.32]) {
      const end = v + depth;
      if (end > far) continue;
      const span = [-Infinity, Infinity];
      if (!spanAt(v, span) || !spanAt(end, span)) continue;
      for (const share of [1, 0.86, 0.72, 0.56, 0.44]) {
        const width = (span[1] - span[0]) * share;
        if (width < 0.32) continue;
        const curbRow = v <= verge + 0.24;
        const balanced = Math.min(width, depth);
        const score = roomy ? balanced ** 2 + width * depth * 0.36
          : (width * depth + balanced ** 2 * 0.45) * (regular ? 1.32 : 1) * (curbRow ? 1.65 : 1) / (1 + 0.55 * Math.max(0, v - verge));
        const rowScore = score + (!roomy && Math.abs(v - verge) < 0.001 && balanced >= 0.76 && width * depth >= 0.80 ? 6 : 0);
        if (rowScore <= (best?.score ?? 0)) continue;
        for (const offset of [0.5, 0.15, 0.85]) {
          const left = span[0] + (span[1] - span[0] - width) * offset;
          const right = left + width;
          const bounds = [left, v, right, end];
          if (constraints.some(([a, b, roadHalf]) => segmentIntersectsFrame(a, b, bounds, roadHalf + 0.105))) continue;
          const curbGap = curbGapAt(left, right, v);
          if (roomy && curbGap > 0.41) continue;
          const points = side > 0
            ? [world(left, v), world(right, v), world(right, end), world(left, end)]
            : [world(right, v), world(left, v), world(left, end), world(right, end)];
          best = { score: rowScore, points: points.map((_, i) => points[(i - front.face + 4) % 4]), width, depth, curbGap };
          break;
        }
      }
    }
  };
  // The near edges of consecutive lots share the same setback bands. Only
  // tight corners and small remnants use a different setback.
  const firstBand = Math.max(0, Math.ceil((near - verge) / bandDepth));
  for (let v = verge + firstBand * bandDepth; v <= far - 0.29; v += bandDepth) consider(v, true);
  for (let v = Math.max(near + 0.015, verge); v <= far - 0.29; v += 0.085) consider(v, false);
  // At a bend or a road's end the extended axis can pass through a dry lot;
  // keep inside parcelBoundary's street half-plane (halfWidth + 0.075).
  if (!best) for (let v = Math.max(near + 0.005, halfWidth + 0.075); v <= far - 0.29; v += 0.075) consider(v, false);
  return best;
}

function cellHash(x, y) {
  const h = Math.sin(x * 157.31 + y * 271.97 + 13.7) * 43758.5453;
  return h - Math.floor(h);
}

function buyClass(x, y) {
  const key = y * W + x;
  if (!opened(x, y) || economy.part[key] < 0 || checkpointCells.has(key)) return null;
  const c = grid[y]?.[x];
  if ((c === '.' || c === '^') && frontage[key]) return 'lot';
  if (c === '.') return 'field';
  return c === '^' ? 'hill' : null;
}

const part = new Array(W * H).fill(-1);
function allocate(x, y, cls, shapes, front, economyPid) {
  for (const [width, height] of shapes) {
    const pid = y * W + x, members = [];
    for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
      const gx = x + dx, gy = y + dy;
      if (gx >= W || gy >= H || buyClass(gx, gy) !== cls) continue;
      const key = gy * W + gx, other = frontage[key];
      if (part[key] === -1 && (economyPid == null || economy.part[key] === economyPid) &&
          (!front || (other?.key === front.key && other.face === front.face))) members.push(key);
    }
    if (members.length !== width * height) continue;
    if (cls === 'lot' && front && !fitStreetFrame(x, y, width, height, front)) continue;
    for (const key of members) part[key] = pid;
    return true;
  }
  return false;
}

// Keep the original economy parcel identity, including the 2-cell-deep street blocks.
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const key = y * W + x, front = frontage[key];
  if (!front || part[key] >= 0 || buyClass(x, y) !== 'lot') continue;
  const streetShapes = [[3, 2], [2, 3], [2, 2], [3, 1], [1, 3], [2, 1], [1, 2], [1, 1]];
  if (!allocate(x, y, 'lot', front.face % 2 ? streetShapes.map(([w, h]) => [h, w]) : streetShapes, front, economy.part[key])) {
    // 距路面 >=0.46 且无法切出临街框的格退回腹地，确保干地不漏格
    if (front.distance >= 0.46) frontage[key] = undefined;
  }
}
// 腹地沿用经济地块的锚格和尺寸。被新路或城址截断时，用同一原地块的剩余格划规整地块。
const inlandShapes = [[4, 4], [4, 3], [3, 4], [3, 3], [4, 2], [2, 4], [3, 2], [2, 3],
  [2, 2], [4, 1], [1, 4], [3, 1], [1, 3], [2, 1], [1, 2], [1, 1]];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const key = y * W + x, cls = buyClass(x, y);
  if (part[key] >= 0 || (cls !== 'field' && cls !== 'hill')) continue;
  allocate(x, y, cls, inlandShapes, null, economy.part[key]);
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
  pm.economyPid = economy.part[pm.pid];
  if (pm.cls === 'lot') {
    const front = frontage[pm.pid];
    pm.frame = fitStreetFrame(pm.ax, pm.ay, pm.pw, pm.ph, front) || front.frame;
    if (pm.n > 1) pm.roomyFrame = fitStreetFrame(pm.ax, pm.ay, pm.pw, pm.ph, front, true);
  }
});

// A road can clip an otherwise regular economic lot. Reserve fragments as
// public verge on the war map instead of offering an undersized building site.
const streetVerges = economy.part.flatMap((pid, i) => pid === town.STREET_VERGE && opened(i % W, Math.floor(i / W)) ? [i] : []);
const fitsFrontage = f => f && Math.min(f.width, f.depth) >= 0.76 && f.width * f.depth >= 0.80;
for (const pm of Object.values(parcelMeta)) {
  if (pm.cls !== 'lot') continue;
  if (fitsFrontage(pm.frame)) continue;
  if (fitsFrontage(pm.roomyFrame)) {
    pm.frame = pm.roomyFrame;
    continue;
  }
  for (let y = pm.ay; y <= pm.y1; y++) for (let x = pm.ax; x <= pm.x1; x++) {
    const i = y * W + x;
    part[i] = -1;
    streetVerges.push(i);
  }
  delete parcelMeta[pm.pid];
}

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
const LARGE_SITE_FIT = {
  fort: [1.75, 1.40], muster: [1.65, 1.35], camp: [1.55, 1.25], waterfort: [1.50, 1.20],
  bastion: [1.40, 1.15], granary: [1.68, 1.36], village: [1.35, 1.15], workshop: [1.40, 1.10]
};
function siteFrame(pm, shop) {
  const target = LARGE_SITE_FIT[shop];
  let best = null;
  for (const frame of [pm.frame, target && pm.roomyFrame]) {
    if (!fitsFrontage(frame) || frame.curbGap > 0.41) continue;
    const fit = target ? Math.min(frame.width / target[0], frame.depth / target[1]) : Math.min(1.3, Math.sqrt(frame.width * frame.depth));
    if (!best || fit > best.fit) best = { frame, fit };
  }
  return best;
}
function footprintPenalty(fit, shop) {
  const importance = shop === 'fort' || shop === 'muster' ? 30 : shop === 'granary' ? 42 : 18;
  return importance * Math.max(0, 1 - fit) - 2.2 * Math.min(fit, 1.5);
}
const gapToLandmark = (pm, lm) => Math.hypot(Math.max(lm.x - pm.x1 - 1, pm.ax - lm.x - lm.w, 0),
  Math.max(lm.y - pm.y1 - 1, pm.ay - lm.y - lm.h, 0));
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
    if (pm.pw > 4 || pm.ph > 4) continue;
    const placement = siteFrame(pm, spec.shop);
    if (!placement) continue;
    const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
    const d = Math.hypot(x - spec.tx, y - spec.ty);
    if (d > (spec.shop === 'waterfort' ? 18 : 12)) continue;
    const relief = demRelief(pm);
    if (relief > (spec.shop === 'watchtower' ? 140 : 65)) continue;
    const protectedSite = LANDMARKS.some(lm => gapToLandmark(pm, lm) < 0.4);
    if (protectedSite) continue;
    const river = spec.shop === 'waterfort' ? Math.min(...water.map(([wx, wy]) => Math.hypot(x - wx, y - wy))) : 0;
    if (river > 3.8) continue;
    const footprint = Math.max(0, spec.minW * spec.minH - pm.n);
    const score = d + 3 * placement.frame.curbGap + 0.03 * relief + 1.5 * river + footprint * 2.2 +
      footprintPenalty(placement.fit, spec.shop);
    if (score < bestScore) { bestScore = score; best = { pm, frame: placement.frame }; }
  }
  if (best) {
    const { pm, frame } = best;
    pm.frame = frame;
    usedPids.add(pm.pid);
    PRESET_PLOTS.push({
      pid: pm.pid,
      ax: pm.ax,
      ay: pm.ay,
      pw: pm.pw,
      ph: pm.ph,
      name: spec.name,
      shop: spec.shop,
      faction: spec.faction,
      district: spec.faction === 'qinchuan' ? 'hexi' : spec.faction === 'shangluo' || spec.name === '会沟冶铁坊' ? 'hedong' : 'guzhen'
    });
  } else console.warn('No suitable parcel:', spec.name);
});

// Use the district and neighborhood names for both military sites and ordinary parcels.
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

const neighborhoods = districts.flatMap(({ id, faction, points }) => points.map(([x, y, radius, name, role]) =>
  ({ x, y, radius, district: id, name, role, faction, architecture: archOf(name), sites: [] })));
const survey = Object.values(parcelMeta).map(pm => {
  const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
  const front = frontage[pm.pid];
  const area = neighborhoods.reduce((best, zone) => {
    const distance = Math.hypot(zone.x - x, zone.y - y);
    return distance < best.distance ? { zone, distance } : best;
  }, { zone: null, distance: Infinity });
  return { ...pm, x, y, front, ...area };
});
const assignedPids = new Set(PRESET_PLOTS.map(p => p.pid));
const availableSurvey = [];
for (const pm of survey) {
  if (assignedPids.has(pm.pid) || !pm.frame || demRelief(pm) > 54) continue;
  if (pm.frame.curbGap > 0.41 && !pm.roomyFrame) continue;
  if (LANDMARKS.some(lm => gapToLandmark(pm, lm) < 0.4)) continue;
  availableSurvey.push(pm);
  if (pm.distance <= pm.zone.radius + 14 && pm.frame.curbGap <= 0.41 &&
      pm.frame.width >= 0.68 && pm.frame.depth >= 0.62 && pm.frame.width * pm.frame.depth >= 0.48) pm.zone.sites.push(pm);
}

const clusterBuildings = {
  street: [['商栈', 'relay'], ['望楼', 'watchtower'], ['常平仓', 'granary'], ['巡防营', 'camp']],
  ferry: [['渡口哨楼', 'watchtower'], ['水防寨', 'bastion'], ['转运粮仓', 'granary']],
  workshops: [['冶铁坊', 'workshop'], ['护卫营', 'camp'], ['山驿', 'relay']],
  village: [['村口望楼', 'watchtower'], ['社仓', 'granary'], ['田庄', 'village']]
};
const settlementPlots = [];
for (const area of neighborhoods) {
  for (const [suffix, shop] of clusterBuildings[area.role]) {
    let best = null;
    for (const pm of availableSurvey) {
      if (assignedPids.has(pm.pid) || pm.zone.district !== area.district || (LARGE_SITE_FIT[shop] && pm.n < 2)) continue;
      const distance = Math.hypot(area.x - pm.x, area.y - pm.y);
      if (distance > area.radius + 10) continue;
      const placement = siteFrame(pm, shop);
      if (!placement) continue;
      const score = distance + 3 * placement.frame.curbGap + footprintPenalty(placement.fit, shop) +
        (pm.zone === area ? 0 : 6);
      if (!best || score < best.score) best = { pm, frame: placement.frame, score };
    }
    if (!best) continue;
    const { pm: chosen, frame } = best;
    chosen.frame = frame;
    assignedPids.add(chosen.pid);
    PRESET_PLOTS.push({ pid: chosen.pid, ax: chosen.ax, ay: chosen.ay, pw: chosen.pw, ph: chosen.ph,
      name: area.name + suffix, neighborhood: area.name, district: area.district, shop, faction: area.faction });
  }
}

function addSettlement(pm, neighborhood = pm.zone.name) {
  const area = pm.zone;
  assignedPids.add(pm.pid);
  const variety = cellHash(pm.ax + 17, pm.ay - 31);
  const shop = variety > (area.role === 'street' ? 0.26 : 0.62) ? 'streetfront' : 'homestead';
  const gate = WAR_LANDMARKS.find(lm => lm.kind === 'pass' && lm.sector === area.district && gapToLandmark(pm, lm) < 3.6);
  const city = WAR_LANDMARKS.find(lm => lm.kind === 'capital' && lm.sector === area.district && gapToLandmark(pm, lm) < 2.8);
  const warRole = gate ? 'outpost' : city && pm.n >= 2 && shop === 'homestead' ? 'granary' : undefined;
  const name = warRole === 'outpost' ? gate.name + '前哨' : warRole === 'granary' ? city.name + '粮站'
    : neighborhood + (shop === 'streetfront' ? '商坊' : '院落');
  settlementPlots.push({ pid: pm.pid, shop, warRole, faction: area.faction, district: area.district,
    neighborhood, architecture: area.architecture, name });
}

// Leave a consecutive pair of surveyed shopfronts in each district for players.
const playerFronts = new Set();
for (const district of districts) {
  const rows = new Map();
  for (const pm of availableSurvey) {
    if (pm.zone.district !== district.id || assignedPids.has(pm.pid) || pm.frame.width < 0.85) continue;
    const [ox, oy, tx, ty, side, half] = pm.front.axis;
    const [x, y] = pm.frame.points[pm.front.face];
    if (Math.abs(side * (tx * (y - oy) - ty * (x - ox)) - half - 0.115) > 0.002) continue;
    const row = rows.get(pm.front.key) || [];
    const neighbor = row.find(q => Math.hypot(q.ax - pm.ax, q.ay - pm.ay) <= 3.5);
    if (neighbor) { playerFronts.add(neighbor.pid); playerFronts.add(pm.pid); break; }
    row.push(pm);
    rows.set(pm.front.key, row);
  }
}

const settlementRows = [];
for (const area of neighborhoods) {
  const available = area.sites.sort((a, b) => {
    const bigA = a.frame.width >= 0.82 && a.frame.depth >= 0.70 ? 0 : 4;
    const bigB = b.frame.width >= 0.82 && b.frame.depth >= 0.70 ? 0 : 4;
    return (a.distance + a.frame.curbGap * 2 + bigA) - (b.distance + b.frame.curbGap * 2 + bigB);
  });
  // Dress the actual street rows first, with breaks between groups at smaller villages.
  const streetRows = new Map();
  for (const pm of available) {
    if (assignedPids.has(pm.pid) || playerFronts.has(pm.pid)) continue;
    if (!streetRows.has(pm.front.key)) streetRows.set(pm.front.key, []);
    streetRows.get(pm.front.key).push(pm);
  }
  const ordered = [...streetRows.values()].flat();
  const limit = area.role === 'street' ? 18 : area.role === 'village' ? 10 : 13;
  ordered.slice(0, limit).forEach(pm => addSettlement(pm));
  settlementRows.push(ordered.slice(limit));
}
// Refill the remaining sites across the available street rows instead of
// packing them into a few central blocks.
const settlementCount = 260;
for (let rowOffset = 0; settlementPlots.length < settlementCount; rowOffset++) {
  const plots = settlementRows.map(row => row[rowOffset]).filter(Boolean);
  if (!plots.length) break;
  plots.slice(0, settlementCount - settlementPlots.length).forEach(pm => addSettlement(pm));
}
if (settlementPlots.length < 248) {
  const extras = availableSurvey
    .filter(pm => !assignedPids.has(pm.pid) && !playerFronts.has(pm.pid) && pm.frame.curbGap <= 0.41 &&
      pm.frame.width >= 0.66 && pm.frame.depth >= 0.60 && pm.frame.width * pm.frame.depth >= 0.46)
    .sort((a, b) => (b.frame.width * b.frame.depth - a.frame.width * a.frame.depth) + (a.distance - b.distance) * 0.08);
  extras.slice(0, 248 - settlementPlots.length).forEach(pm => addSettlement(pm));
}

// Fill sparse bridge approaches on both sides of the actual through road.
// The gate and its wall wings already reserve their own parcels above.
for (const lm of LANDMARKS.filter(lm => lm.checkpoint)) {
  const gate = lm.checkpoint;
  const candidates = availableSurvey.flatMap(pm => {
    const road = CLEAN_ROADS[Number(pm.front.key.split(':')[0])];
    const distance = Math.hypot(pm.x - gate.x, pm.y - gate.y);
    if (road.name !== gate.road || distance > 6.3 || distance < 1.6 ||
        pm.frame.curbGap > 0.41 || pm.frame.width < 0.58 || pm.frame.depth < 0.52) return [];
    const side = Math.sign(Math.cos(gate.angle) * (pm.x - gate.x) - Math.sin(gate.angle) * (pm.y - gate.y));
    return [{ pm, side, distance }];
  });
  candidates.sort((a, b) => a.distance - b.distance);
  for (const side of [-1, 1]) {
    const row = candidates.filter(item => item.side === side);
    const occupied = row.filter(({ pm }) => assignedPids.has(pm.pid)).length;
    row.filter(({ pm }) => !assignedPids.has(pm.pid) && !playerFronts.has(pm.pid)).slice(0, Math.max(0, 3 - occupied))
      .forEach(({ pm }) => addSettlement(pm, lm.name));
  }
}

const surveyByPid = new Map(survey.map(pm => [pm.pid, pm]));
for (const plot of PRESET_PLOTS) {
  const area = surveyByPid.get(plot.pid).zone;
  plot.neighborhood ||= area.name;
  plot.architecture = archOf(plot.neighborhood);
}

// 空着的沿街地也可以有民居和铺面。它们按道路两侧分别补齐，玩家营建时让位。
const streetBuildings = {};
for (const area of neighborhoods) {
  const rows = new Map();
  const street = area.role === 'street';
  for (const pm of survey) {
    if (pm.zone !== area || !pm.frame || pm.n >= 9 || pm.distance > area.radius + 12) continue;
    if (pm.frame.width < 0.68 || pm.frame.depth < 0.60 || pm.frame.width * pm.frame.depth < 0.48 || demRelief(pm) > 64) continue;
    if (LANDMARKS.some(lm => gapToLandmark(pm, lm) < (lm.checkpoint ? 0.60 : 0.40))) continue;
    const road = CLEAN_ROADS[pm.front.roadId], { face, axis } = pm.front;
    const a = pm.frame.points[face], b = pm.frame.points[(face + 1) % 4];
    const gap = Math.max(...[0.20, 0.50, 0.80].map(t => {
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      return Math.min(...road.pts.slice(1).map((p, i) => segDist(x, y, road.pts[i], p))) - axis[5];
    }));
    if (gap > (street ? 0.76 : 0.56)) continue;
    const key = `${pm.front.roadId}:${pm.front.axis[4]}`;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push({ pm, gap });
  }
  for (const row of rows.values()) {
    if (row.length < 2 && !street) continue;
    row.sort((a, b) => a.pm.front.station - b.pm.front.station);
    const road = CLEAN_ROADS[row[0].pm.front.roadId];
    const mainStreet = ['old', 'main', 'vmain'].includes(road.kind);
    const density = street ? (mainStreet ? 0.94 : 0.82) : area.role === 'village' ? 0.66 : 0.76;
    const occupied = row.map(({ pm }) => assignedPids.has(pm.pid));
    let remaining = Math.round(row.length * density) - occupied.filter(Boolean).length;
    while (remaining > 0) {
      let bestIndex = -1, bestScore = -Infinity;
      row.forEach(({ pm, gap }, i) => {
        if (occupied[i]) return;
        const neighbors = [i - 1, i + 1].filter(j => occupied[j] && Math.abs(row[j].pm.front.station - pm.front.station) < 3.2).length;
        const score = 3 * neighbors - pm.distance * 0.20 - gap * 3 + Math.min(1.4, pm.frame.width * pm.frame.depth);
        if (score > bestScore) { bestIndex = i; bestScore = score; }
      });
      if (bestIndex < 0) break;
      const { pm } = row[bestIndex], variety = cellHash(pm.ax + 41, pm.ay - 19);
      streetBuildings[pm.pid] = street && variety > 0.27 ? 'streetfront'
        : area.role === 'village' && variety > 0.52 ? 'farmstead' : 'homestead';
      occupied[bestIndex] = true;
      remaining--;
    }
  }
}

// All eligible economy cells belong to either a strategic site, a street building or a buildable parcel.
const playerPlots = survey.filter(pm => !assignedPids.has(pm.pid)).map(pm => ({
  pid: pm.pid, ax: pm.ax, ay: pm.ay, pw: pm.pw, ph: pm.ph, area: pm.n, city: pm.n >= 9,
  district: pm.zone.district, neighborhood: pm.zone.name, architecture: pm.zone.architecture
}));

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
    if (segment.length >= 2) dryRoads.push({ ...road, pts: simplifyPolyline(segment, 0.00005) });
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
  layout: 'districts-14',
  streetVerges,
  regions,
  districts: districts.map(({ id, name, x, y }) => ({ id, name, x, y })),
  places,
  roads: dryRoads,
  bridgeCells,
  roadLabels: ROAD_LABELS,
  landmarks: LANDMARKS,
  part,
  economyParcelIds: Object.fromEntries(survey.filter(pm => pm.economyPid >= 0 && pm.economyPid !== pm.pid)
    .map(pm => [pm.pid, pm.economyPid])),
  fronts: Object.fromEntries(survey.filter(pm => pm.cls === 'lot').map(pm => [pm.pid, pm.front.face])),
  streetAxes: Object.fromEntries(survey.filter(pm => pm.cls === 'lot')
    .map(pm => [pm.pid, pm.front.axis.map(value => Number(value.toFixed(5)))])),
  parcelFrames: Object.fromEntries(survey.filter(pm => pm.frame)
    .map(pm => [pm.pid, pm.frame.points.map(point => point.map(value => Number(value.toFixed(5))))])),
  presetPlots: PRESET_PLOTS,
  playerPlots,
  npcPlots: settlementPlots,
  streetBuildings,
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
  '| economy parcels represented:', new Set(survey.map(pm => pm.economyPid)).size,
  '| street frames:', Object.keys(payload.parcelFrames).length,
  '| landmarks:', LANDMARKS.length,
  '| strategic sites:', PRESET_PLOTS.length,
  '| NPC lots:', settlementPlots.length,
  '| street buildings:', Object.keys(streetBuildings).length,
  '| player lots:', playerPlots.length
);
