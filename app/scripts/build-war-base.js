'use strict';

/* 从线上公开快照生成本地 V3 战场。 */
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');

const preview = path.join(__dirname, '../public/war-v3');
const source = require('../public/war-v3/town-map.snapshot.json');
const { w: W, h: H, roads, regions, places, landmarks, map } = source;
const originalRoads = require('../world.js').ROADS;
const terrainWindow = {};
const terrainFile = fs.readFileSync(path.join(preview, 'town-terrain.js'), 'utf8');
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
 * 2. 清理 MAP 并布置贴合路网的三大主城 (3×3) 与桥头关隘 (2×2) 地标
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

// 战场核心主城 & 关隘地标（全部选在平整且紧邻干道的干地格子，贴合街道与地块系统）
const WAR_LANDMARKS = [
  // 三大战区主城（3×3 临街帅府城池，按街道边线自动对齐朝向）
  { ch: '1', id: 'bailang_city', name: '白浪主城', kind: 'capital', sector: 'hexi', faction: 'qinchuan', x: 33, y: 16, w: 3, h: 3, desc: '秦川商会河西主城，正对白寺路，三进帅府与青砖城垣周全' },
  { ch: '2', id: 'jzg_city', name: '荆紫关主城', kind: 'capital', sector: 'guzhen', faction: 'chushui', x: 64, y: 28, w: 3, h: 3, desc: '楚水商会核心重镇，面西临 330 省道、古街与丹江，气势恢宏' },
  { ch: '3', id: 'danyang_city', name: '吴村丹阳主城', kind: 'capital', sector: 'hedong', faction: 'shangluo', x: 124, y: 123, w: 3, h: 3, desc: '商洛盟河东主城，扼守 001 乡道东南平川，营垒森严' },
  // 三大跨江/出秦桥头关隘（2×2 雄关要塞，紧贴桥头干道）
  { ch: '4', id: 'sansheng_pass', name: '三省雄关', kind: 'pass', sector: 'hexi', faction: 'qinchuan', x: 15, y: 8, w: 2, h: 2, desc: '白浪桥畔三省交界雄关，扼守白寺路西北咽喉' },
  { ch: '5', id: 'hexi_pass', name: '丹江大桥西关', kind: 'pass', sector: 'hexi', faction: 'neutral', x: 46, y: 46, w: 2, h: 2, desc: '卡住丹江大桥西端桥头的石砌雄关，跨江必争之地' },
  { ch: '6', id: 'qiaotou_fort', name: '荆关桥头关', kind: 'pass', sector: 'hedong', faction: 'neutral', x: 76, y: 85, w: 2, h: 2, desc: '扼守荆关大桥北端官道的雄关要塞，连通三区咽喉' }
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

/* ================================================================
 * 3. 基于修复后的 MAP 计算全图地块划分（与 V2 world.js 完全同构）
 * ================================================================ */
function charAt(x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return '';
  return grid[y][x];
}
function isRoadChar(c) { return c === '=' || c === '#' || c === '+' || c === '-' || c === 'G'; }
function frontChar(x, y) {
  let best = '';
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(d => {
    const c = charAt(x + d[0], y + d[1]);
    if (isRoadChar(c)) {
      const rate = c === '=' || c === 'G' ? 3 : (c === '+' ? 2 : 1);
      const bestR = best === '=' || best === 'G' ? 3 : (best === '+' ? 2 : (best ? 1 : 0));
      if (rate > bestR) best = c;
    }
  });
  return best;
}
function terrainAt(x, y) {
  const c = charAt(x, y);
  if (c === '^') return 'hill';
  if (c === 'M') return 'mountain';
  if (c === '.') return frontChar(x, y) ? 'lot' : 'field';
  if (isRoadChar(c)) return 'road';
  if (c === 'H') return 'bridge';
  if (c === '~') return 'water';
  if (c === ',') return 'bank';
  if (c === 'D') return 'dock';
  if (c === 'e') return 'far';
  if (LM_CHAR_MAP[c]) return 'landmark';
  return 'far';
}

function cellHash(x, y) {
  const h = Math.sin(x * 157.31 + y * 271.97 + 13.7) * 43758.5453;
  return h - Math.floor(h);
}

// 仅给在三大战区范围内的可建用地（lot / field / hill）划块，方便玩家点击建房与布防营寨
function buyClass(x, y) {
  if (!opened(x, y)) return null;
  const t = terrainAt(x, y);
  return (t === 'lot' || t === 'field' || t === 'hill') ? t : null;
}

const part = new Array(W * H).fill(-1);
function freeCell(x, y, cls) {
  return x >= 0 && y >= 0 && x < W && y < H && part[y * W + x] < 0 && buyClass(x, y) === cls;
}

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (part[i] >= 0) continue;
    const cls = buyClass(x, y);
    if (!cls) continue;
    const r = cellHash(x, y);
    let shapes;
    if (cls === 'lot') {
      shapes = r < 0.24 ? [[2, 2], [2, 1], [1, 2]] : (r < 0.62 ? (r < 0.42 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]]) : []);
    } else {
      shapes = r < 0.14 ? [[3, 3], [3, 2], [2, 3], [2, 2]]
        : r < 0.34 ? [[3, 2], [2, 3], [2, 2]]
          : r < 0.58 ? [[2, 2], [1, 2], [2, 1]]
            : r < 0.80 ? [[2, 1], [1, 2]] : [];
    }
    let pick = [1, 1];
    for (const sh of shapes) {
      let ok = true;
      for (let dy = 0; dy < sh[1] && ok; dy++) {
        for (let dx = 0; dx < sh[0] && ok; dx++) {
          if (!freeCell(x + dx, y + dy, cls)) ok = false;
        }
      }
      if (ok) { pick = sh; break; }
    }
    for (let dy = 0; dy < pick[1]; dy++) {
      for (let dx = 0; dx < pick[0]; dx++) {
        part[(y + dy) * W + (x + dx)] = i;
      }
    }
  }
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
  // 河西（秦川）
  { name: '穆营屯粮庄', shop: 'village', faction: 'qinchuan', tx: 33, ty: 6, minW: 2, minH: 2 },
  { name: '西岭冶铁坊', shop: 'workshop', faction: 'qinchuan', tx: 22, ty: 49, minW: 2, minH: 1 },
  { name: '白浪前哨塔', shop: 'watchtower', faction: 'qinchuan', tx: 42, ty: 17, minW: 1, minH: 1 },
  { name: '白浪驿站', shop: 'relay', faction: 'qinchuan', tx: 35, ty: 25, minW: 2, minH: 1 },
  { name: '白寺村落', shop: 'hamlet', faction: 'qinchuan', tx: 28, ty: 14, minW: 2, minH: 1 },
  { name: '白浪巡防营', shop: 'camp', faction: 'qinchuan', tx: 30, ty: 20, minW: 2, minH: 2 },
  { name: '魏村烽燧', shop: 'outpost', faction: 'qinchuan', tx: 37, ty: 32, minW: 1, minH: 1 },
  { name: '丹江西渡军寨', shop: 'bastion', faction: 'qinchuan', tx: 44, ty: 48, minW: 2, minH: 1 },
  // 古镇（楚水）
  { name: '东山演武大营', shop: 'camp', faction: 'chushui', tx: 81, ty: 50, minW: 2, minH: 2 },
  { name: '丹江码头水寨', shop: 'waterfort', faction: 'chushui', tx: 55, ty: 51, minW: 2, minH: 2 },
  { name: '古街行栈', shop: 'relay', faction: 'chushui', tx: 60, ty: 22, minW: 1, minH: 1 },
  { name: '泰安商埠客栈', shop: 'courtyard', faction: 'chushui', tx: 65, ty: 33, minW: 1, minH: 1 },
  { name: '北桥烽火台', shop: 'watchtower', faction: 'chushui', tx: 56, ty: 12, minW: 1, minH: 1 },
  { name: '张村军粮堡', shop: 'granary', faction: 'neutral', tx: 93, ty: 63, minW: 2, minH: 2 },
  { name: '古镇集结场', shop: 'muster', faction: 'chushui', tx: 65, ty: 34, minW: 2, minH: 2 },
  { name: '南街戍楼', shop: 'bastion', faction: 'chushui', tx: 64, ty: 40, minW: 2, minH: 1 },
  { name: '史村守备营', shop: 'camp', faction: 'chushui', tx: 83, ty: 76, minW: 2, minH: 2 },
  // 河东（商洛）
  { name: '北川中军大营', shop: 'camp', faction: 'shangluo', tx: 125, ty: 77, minW: 2, minH: 2 },
  { name: '河湾水师寨', shop: 'waterfort', faction: 'shangluo', tx: 103, ty: 94, minW: 2, minH: 2 },
  { name: '全庄兵站商坊', shop: 'shop', faction: 'shangluo', tx: 103, ty: 112, minW: 2, minH: 1 },
  { name: '会沟冶铁坊', shop: 'workshop', faction: 'neutral', tx: 93, ty: 128, minW: 2, minH: 1 },
  { name: '麻坎大粮仓', shop: 'village', faction: 'shangluo', tx: 136, ty: 116, minW: 2, minH: 2 },
  { name: '吴村屯田', shop: 'farm', faction: 'shangluo', tx: 128, ty: 122, minW: 2, minH: 2 },
  { name: '丹阳外堡', shop: 'fort', faction: 'shangluo', tx: 120, ty: 124, minW: 2, minH: 2 },
  { name: '吴村戍边哨塔', shop: 'watchtower', faction: 'shangluo', tx: 132, ty: 129, minW: 1, minH: 1 },
  { name: '吴村校场', shop: 'muster', faction: 'shangluo', tx: 123, ty: 128, minW: 2, minH: 2 },
  { name: '全庄巡防寨', shop: 'bastion', faction: 'shangluo', tx: 106, ty: 115, minW: 2, minH: 1 },
  { name: '山根烽燧', shop: 'outpost', faction: 'shangluo', tx: 140, ty: 136, minW: 1, minH: 1 }
];

const usedPids = new Set();
const PRESET_PLOTS = [];
const roadSegments = CLEAN_ROADS.flatMap(rd => rd.pts.slice(1).map((b, i) => [rd.pts[i], b, rd.kind]));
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
    const supply = ['granary', 'village', 'farm'].includes(spec.shop);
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
      faction: spec.faction
    });
  } else console.warn('No suitable parcel:', spec.name);
});

// Named towns and bridge approaches define settlement clusters. Reserve player lots before filling them in.
const sectors = [
  { faction: 'qinchuan', points: [[32, 19, 11], [46, 47, 7], [22, 53, 8], [18, 31, 7], [12, 9, 7], [22, 69, 7]] },
  { faction: 'chushui', points: [[59, 13, 8], [61, 25, 10], [63, 36, 10], [59, 49, 9], [81, 50, 8], [80, 78, 7], [96, 65, 8]] },
  { faction: 'shangluo', points: [[123, 78, 8], [103, 84, 8], [106, 112, 10], [125, 125, 11], [136, 117, 8], [139, 137, 8], [93, 126, 8], [81, 137, 7]] }
];
const areas = sectors.flatMap(({ faction, points }) => points.map(([x, y, radius]) => ({ x, y, radius, faction, sites: [] })));
for (const pm of Object.values(parcelMeta)) {
  if (usedPids.has(pm.pid)) continue;
  const x = pm.ax + pm.pw / 2, y = pm.ay + pm.ph / 2;
  const area = areas.reduce((best, next) => {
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
  area.zone.sites.push({ ...pm, road, kind, rank: area.distance + road * 0.11 + cellHash(pm.ax, pm.ay) * 0.28 });
}

const playerPlots = [];
const npcPlots = [];
const cropland = [];
for (const area of areas) {
  const available = area.sites.sort((a, b) => a.rank - b.rank);
  const city = available.find(pm => pm.cls !== 'hill' && pm.pw >= 2 && pm.ph >= 2 && demRelief(pm) <= 55);
  const reserved = available.filter(pm => pm !== city && pm.cls !== 'hill').slice(0, 4);
  if (city) reserved.unshift(city);
  const reservedIds = new Set(reserved.map(pm => pm.pid));
  playerPlots.push(...reserved.map(pm => ({ pid: pm.pid, city: pm === city })));
  const frontage = available.filter(pm => !reservedIds.has(pm.pid) && pm.cls === 'lot' && pm.road < 2.1);
  const outskirts = available.filter(pm => !reservedIds.has(pm.pid) && pm.cls === 'field' && pm.road < 3.2);
  const lots = frontage.slice(0, Math.round(area.radius * 1.45)).concat(outskirts.slice(0, 4));
  const occupied = new Set(lots.map(pm => pm.pid));
  for (const pm of lots) {
    const variety = cellHash(pm.ax + 17, pm.ay - 31);
    const shop = pm.kind === 'old' || (pm.cls === 'lot' && variety > 0.57)
      ? 'streetfront' : (variety > 0.38 ? 'homestead' : 'farmstead');
    npcPlots.push({ pid: pm.pid, shop, faction: area.faction });
  }
  cropland.push(...outskirts.filter(pm => !occupied.has(pm.pid)).slice(0, 14).map(pm => pm.pid));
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

const CLEAN_MAP = grid.map(arr => arr.join(''));
const payload = {
  w: W,
  h: H,
  source: source.source,
  regions,
  places,
  roads: CLEAN_ROADS,
  roadLabels: ROAD_LABELS,
  landmarks: LANDMARKS,
  part: part,
  presetPlots: PRESET_PLOTS,
  playerPlots,
  npcPlots,
  cropland,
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
  '| NPC lots:', npcPlots.length,
  '| player lots:', playerPlots.length,
  '| city sites:', playerPlots.filter(pm => pm.city).length
);
