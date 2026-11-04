'use strict';

/* ---------------- 世界地图 ----------------
 * 一张共享地图，所有人在同一张图上买地、种地、建房。
 * 地形不存库，由坐标算法决定，前后端一致（前端直接用 payload 里的 terrain 字段）。
 */

/* 荆紫关地图：scripts/gen-map.py 用真实数据生成，一格 100 米，左上角 110.984°E 33.259°N（WGS-84）。
 *   丹江水域、白浪河、桥、省道、村道来自 OpenStreetMap；古街按高德上古建筑的坐标连成线；
 *   会馆、城隍庙也按高德坐标摆在古街两侧；坡地和山按真实高程。3D 背景的地形、卫星图用同一套坐标（GEO）。
 *   丹江呈 S 形自北向南，古街在东岸，泰安街（S330）在古街东边；西岸是码头村、魏村，西北白浪有「一脚踏三省」。
 *   集市、码头是游戏里加的。
 *
 *   ^ 坡地（便宜，能买）  M 山（不能买）  . 空地（都能种、都能盖）
 *   = 古街   + 公路（泰安街 / 白寺路）   G 古街关门   H 桥（村道不画，只留古街和主路）
 *   ~ 江河   , 河滩   D 码头
 *   S 山陕会馆  Y 禹王宫  W 万寿宫  P 平浪宫  N 河南会馆  C 城隍庙  J 集市  B 一脚踏三省
 */
const GEO = { lon0: 110.984, lat0: 33.259, dlon: 0.00108, dlat: 0.0009, cellM: 100 };
const MAP = [
  '^^^^^^^..............~~~.+..^^^^^^^^^^',
  '^^^^^^...............~~~..+..^^^^^^^^^',
  '^^^^^^................~~...++^^^^^^^^^',
  '~~++..............~~~..~~...+..^^^^^^^',
  '^~~~+++.......~~~~~.....~....+..^^^^^^',
  '^^^B~~~~HH~~~~~.........~H+++G+.^^^^^^',
  '^^^^.......++++........++HH.==+..^^^^^',
  'M^^^...........+++...++..~~.==+..^^^^^',
  'MM^^^^............+++.....~..=C+.^^.^^',
  'MM^^^^....................~~D==+...^^^',
  'MMMM^^^....................~.=.+...^^^',
  'MMMM^^^....................~.=.+..^^^^',
  'MMM^^^^....................~N=.+..^^^^',
  'M^^^^^^....................~~=.+JJ^^^^',
  'M^^^^^^....................~~=S+JJ^^^^',
  'MMMMM^^....................~~=W+..^^^^',
  'MMMMMM^^..................~~~Y=+.^^^^^',
  'MMMMMM^^..................~~~D=+.^^^^^',
  'MMMMMMM^^.................~~~..=P^^^^^',
  'MMMMMMM^^......+.........~~~~..=......',
  'MMMMMMM^^.......++.......~~~~D.=+.....',
  'MMMMMM^^^........++......~~~...G+.....',
  'MM^^^^^^^^.........++....~~~....+.....',
  'MM^^^^^^^............++..~~~....++....',
  'MMM^^^^^^..............+HH~~......++..',
  'MMMM^^+^+++............~HHH.........++',
  'MMM++++++.++...........~~~~++.........',
  '++M+^^+^....++........~~~~~..+++......'
];

// 道路中心线（格子坐标）：古街按高德古建筑连线，主路和桥来自 OSM
const ROADS = [
  { kind: 'old', name: '古街', pts: [[29.35,5.04],[28.87,7.01],[30.11,9.57],[29.41,12.12],[29.30,13.34],[29.81,14.72],[29.84,15.19],[30.05,15.95],[30.35,16.79],[31.27,18.67],[31.15,21.85]] },
  { kind: 'main', pts: [[9.15,5.56],[7.26,5.06],[4.99,4.40],[4.86,4.36],[3.54,3.95],[3.27,3.87],[-0.28,2.79],[-0.83,2.49],[-0.88,2.45],[-1.25,2.11],[-1.51,1.81],[-1.56,1.73],[-2.40,0.38],[-2.65,-0.26],[-2.85,-0.45]] },
  { kind: 'main', pts: [[-2.77,29.37],[-2.36,29.13],[-1.76,28.96],[-1.51,28.94],[-1.09,28.67],[-0.82,28.72],[-0.55,28.56],[-0.01,27.94],[0.44,27.71],[0.73,27.47],[0.83,27.15],[0.95,27.03],[1.06,27.11],[1.15,27.41],[1.18,27.64],[1.12,27.87],[0.95,27.99],[0.70,28.09],[0.65,28.18],[0.66,28.28],[0.93,28.52],[1.16,28.72],[1.20,28.84],[1.16,29.01],[1.02,29.14],[0.70,29.22],[0.52,29.26],[0.52,29.42],[0.62,29.46],[0.90,29.41],[1.65,29.46],[1.84,29.31],[1.87,29.18],[1.81,28.98],[1.51,28.54],[1.56,28.38],[2.10,28.12],[2.94,27.95],[3.23,27.27],[3.13,26.99],[3.17,26.88],[3.28,26.86],[3.52,27.14],[3.51,27.38],[3.39,27.62],[3.38,27.78],[3.41,28.16],[3.57,28.21],[3.63,28.10],[3.55,27.82],[3.66,27.58],[3.92,27.32],[3.95,26.84],[4.07,26.63],[4.30,26.56],[4.67,26.66],[4.91,26.57],[5.24,26.18],[5.43,26.07],[5.72,26.08],[5.97,25.72],[6.17,25.74],[6.59,26.03],[6.85,26.06],[6.92,26.18],[6.85,26.26],[6.69,26.29],[6.48,26.17],[6.29,26.18],[6.03,26.42],[5.97,26.73],[6.02,27.23],[6.14,27.40],[7.12,26.94],[7.60,26.81],[7.84,26.58],[8.77,25.39],[8.68,25.00],[8.83,24.89],[10.50,25.99],[10.54,26.01],[15.65,29.33],[17.46,30.27],[17.99,30.41]] },
  { kind: 'main', pts: [[26.57,5.75],[22.00,7.51]] },
  { kind: 'main', pts: [[29.99,4.99],[28.79,5.20],[28.03,5.33],[27.86,5.36],[26.62,5.74],[26.57,5.75]] },
  { kind: 'main', pts: [[31.71,19.30],[31.67,19.17],[31.63,19.05],[31.60,18.92],[31.57,18.77],[31.55,18.62],[31.54,18.46],[31.54,18.30],[31.54,18.13],[31.55,18.05],[31.56,17.96],[31.58,17.80],[31.75,16.38],[31.76,16.24],[31.76,16.11],[31.75,15.97],[31.74,15.85],[31.72,15.73],[31.46,13.98],[31.44,13.84],[31.42,13.70],[31.41,13.55],[31.41,13.42],[31.42,13.30],[31.44,13.17],[31.45,13.02],[31.61,11.79],[31.62,11.55],[31.62,11.31],[31.62,11.05],[31.61,10.79],[31.57,10.22]] },
  { kind: 'main', pts: [[40.56,27.31],[38.47,26.33],[37.72,25.98],[35.59,24.90],[33.58,23.85],[33.47,23.79],[33.36,23.72],[33.26,23.65],[33.16,23.57],[33.07,23.48],[32.98,23.38],[32.90,23.28],[32.83,23.17],[32.76,23.05],[32.68,22.90],[32.60,22.74],[32.53,22.58],[32.47,22.43],[32.44,22.36],[32.41,22.28],[32.38,22.18],[32.35,22.07],[32.33,21.97],[32.13,20.79],[32.06,20.40],[32.03,20.23],[31.99,20.05],[31.96,19.96],[31.94,19.88],[31.89,19.75],[31.85,19.62],[31.79,19.49],[31.71,19.30]] },
  { kind: 'main', pts: [[31.71,19.30],[31.85,19.47],[31.91,19.60],[31.96,19.73],[32.00,19.86],[32.03,19.94],[32.05,20.04],[32.09,20.21],[32.13,20.39],[32.19,20.78],[32.32,21.55],[32.39,21.96],[32.41,22.06],[32.44,22.16],[32.47,22.26],[32.50,22.33],[32.53,22.41],[32.59,22.56],[32.66,22.71],[32.74,22.87],[32.82,23.02],[32.88,23.13],[32.96,23.24],[33.03,23.34],[33.12,23.44],[33.20,23.52],[33.30,23.59],[33.40,23.67],[33.50,23.73],[33.61,23.80],[35.62,24.85],[37.75,25.92],[38.20,26.13],[40.59,27.25]] },
  { kind: 'main', pts: [[31.57,10.22],[31.53,10.00],[31.34,8.71],[31.14,7.99],[30.89,7.36],[30.40,6.08],[29.99,4.99],[29.46,4.21],[27.72,2.28],[27.53,2.07],[27.18,1.94],[26.23,1.29],[25.77,0.93],[25.53,0.67],[25.27,0.31],[24.86,-0.50],[24.40,-1.49]] },
  { kind: 'main', pts: [[23.77,24.37],[26.83,25.81]] },
  { kind: 'main', pts: [[14.92,19.16],[17.96,21.25],[18.38,21.54],[18.80,21.81],[19.24,22.08],[19.62,22.31],[20.00,22.53],[20.39,22.74],[20.90,23.01],[21.42,23.27],[21.93,23.52],[22.45,23.76],[22.98,24.00],[23.77,24.37]] },
  { kind: 'main', pts: [[26.83,25.81],[28.70,26.68],[30.56,27.57],[32.59,28.55],[33.00,28.72],[33.41,28.90],[33.82,29.08],[34.22,29.27],[34.57,29.45],[34.91,29.64],[36.00,30.24]] },
  { kind: 'main', pts: [[22.00,7.51],[21.59,7.70],[20.22,8.13],[19.78,8.12],[18.71,8.09],[9.63,5.69]] },
  { kind: 'main', pts: [[9.63,5.69],[9.15,5.56]] },
];


// 地名标注：OSM 里村子的真实位置（列、行）
const PLACES = [
  { name: '白浪', x: 4.0, y: 2.6, kind: 'village' },
  { name: '码头村', x: 12.9, y: 9.9, kind: 'village' },
  { name: '魏村', x: 19.0, y: 15.6, kind: 'village' },
  { name: '穆营村', x: 18.4, y: 1.4, kind: 'village' },
  { name: '白浪镇', x: 10.6, y: 25.6, kind: 'village' },
  { name: '荆紫关', x: 35.5, y: 10, kind: 'town' }
];

const W = MAP[0].length;   // 22
const H = MAP.length;      // 20
const MAP_VERSION = 4;     // 1 是 15x11 平地；4 是 100 米一格的真实荆紫关（2、3 是没上线的草稿）
const MAX_PLOTS = 8;   // 每人最多持有几块地
const NEWBIE_DAYS = 3; // 新成员保护期（这几天不扣口粮）
const HUNGER_MAX = 100;
const HUNGER_MEAL = 45;   // 吃一份回多少
const HUNGER_DAY = 40;    // 没粮每天掉多少（约 3 天见底）
const HUNGER_EAT_COST = 1; // 每天吃掉几份

const LANDMARKS = {
  S: { id: 'shanshan', name: '山陕会馆', desc: '晋陕商人所建，坐东向西' },
  Y: { id: 'yuwang', name: '禹王宫', desc: '湖广商人的会馆' },
  W: { id: 'wanshou', name: '万寿宫', desc: '江西会馆' },
  P: { id: 'pinglang', name: '平浪宫', desc: '船帮会馆，求风平浪静' },
  N: { id: 'henan', name: '河南会馆', desc: '古街老会馆' },
  C: { id: 'chenghuang', name: '城隍庙', desc: '北街的老庙' },
  J: { id: 'market', name: '集市', desc: '挂单买卖，抽成 5%' },
  B: { id: 'sanshengbei', name: '一脚踏三省', desc: '豫、鄂、陕三省交界' }
};

// 路的名字：古街按段分北街/中街/南街，巷子按所在行
const BRIDGES_NORTH_ROW = 12;
function roadName(x, y) {
  const ch = charAt(x, y);
  // 古街分段按真实位置：革命纪念馆以北是北街，平浪宫（中街村）以南是南街
  if (ch === '=' || ch === 'G') return y <= 11 ? '北街' : (y <= 18 ? '中街' : '南街');
  if (ch === '+') return x < 24 ? '白寺路' : '泰安街';
  if (ch === '-') return x >= 27 ? '巷子' : '村道';
  if (ch === 'H') return x < 12 ? '白浪桥' : (y < BRIDGES_NORTH_ROW ? '丹江桥' : '丹江南桥');
  if (ch === '#') return '村道';
  return '';
}
// 临哪条路决定地价倍数，挑最值钱的那条
const FRONT_RATE = { '=': 1.5, G: 1.5, '+': 1.25, '-': 1.1, '#': 1.0, H: 1.0 };

function charAt(x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return '';
  return MAP[y][x];
}
function isRoadChar(c) { return c === '=' || c === '#' || c === '+' || c === '-' || c === 'G'; }
function isBridgeChar(c) { return c === 'H'; }

// 临街：上下左右挨着路。返回最值钱那条路的字符
function frontChar(x, y) {
  let best = '';
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
    const c = charAt(x + d[0], y + d[1]);
    if (isRoadChar(c) && (!best || FRONT_RATE[c] > FRONT_RATE[best])) best = c;
  });
  return best;
}
function frontOf(x, y) {
  let best = '', bx = 0, by = 0;
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
    const c = charAt(x + d[0], y + d[1]);
    if (isRoadChar(c) && (!best || FRONT_RATE[c] > FRONT_RATE[best])) { best = c; bx = x + d[0]; by = y + d[1]; }
  });
  return best ? roadName(bx, by) : '';
}

/* 地形：
 *   lot 临街空地（能种能盖）  field 田（只能种）  hill 坡地（只能种，便宜）
 *   road 路  water 江  bank 河滩  dock 码头  far 对岸  landmark 地标
 */
function terrainAt(x, y) {
  const c = charAt(x, y);
  if (c === '^') return 'hill';
  if (c === 'M') return 'mountain';
  if (c === '.') return frontChar(x, y) ? 'lot' : 'field';
  if (isRoadChar(c)) return 'road';
  if (isBridgeChar(c)) return 'bridge';
  if (c === '~') return 'water';
  if (c === ',') return 'bank';
  if (c === 'D') return 'dock';
  if (c === 'e') return 'far';
  if (LANDMARKS[c]) return 'landmark';
  return 'far';
}
// 商铺的地段加成：古街门面生意最好，公路边次之，巷子里略好；住宅不加成
const SHOP_RATE = { '=': 1.5, G: 1.5, '+': 1.25, '-': 1.1, '#': 1.0, H: 1.0 };
function shopRate(x, y) { return SHOP_RATE[frontChar(x, y)] || 1; }
// 日入：房子的基础日入 × 地块格数（大块地盖的房子大）× 商铺的地段加成
function shopDaily(p, SHOPS) {
  const s = SHOPS[p.shopType];
  if (!s) return 0;
  const n = p.size || 1;
  return Math.round(s.daily * n * (s.kind === 'shop' ? shopRate(p.x, p.y) : 1));
}

function canBuy(x, y) {
  const t = terrainAt(x, y);
  return t === 'lot' || t === 'field' || t === 'hill';
}
// 地不分用途：买下的地都能种、都能盖
function canBuild(x, y) { return canBuy(x, y); }
function landmarkAt(x, y) {
  const l = LANDMARKS[charAt(x, y)];
  return l ? l.id : null;
}

// 地标的外框（给前端画图用）
function landmarkList() {
  const out = [];
  Object.keys(LANDMARKS).forEach(function (k) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (MAP[y][x] !== k) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    if (x1 < 0) return;
    const l = LANDMARKS[k];
    out.push({ id: l.id, name: l.name, desc: l.desc, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  });
  return out;
}

// 集市中心：地价按离这里多远算
const MARKET_C = { x: 33.5, y: 13.5 };
function priceAt(x, y) {
  const t = terrainAt(x, y);
  if (!canBuy(x, y)) return 0;
  const d = Math.min(1, Math.hypot(x - MARKET_C.x, (y - MARKET_C.y) * 0.8) / 26);
  let p = 2400 - d * 1900;            // 集市边 2400，最远 500
  if (x < 25) p *= 0.75;              // 江西岸的村子便宜一截
  if (t === 'lot') p *= FRONT_RATE[frontChar(x, y)] || 1;
  else if (t === 'field') p *= 0.55;
  else if (t === 'hill') p *= 0.4;
  return Math.max(200, Math.round(p / 50) * 50);
}

// 兼容老代码：河道已经不是横的了，这个函数只留着不报错
function riverRow() { return H + 10; }

// 把一格恢复成没人要的空地
function clearPlot(p) {
  p.owner = null; p.kind = null; p.crop = null;
  p.plantedAt = 0; p.readyAt = 0; p.price = 0; p.boughtAt = 0;
  delete p.shopType; delete p.builtAt; delete p.lastSettle; delete p.pending; delete p.starter; delete p.title;
}

function blankPlots() {
  const arr = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      arr.push({ x: x, y: y, owner: null, kind: null });
    }
  }
  return arr;
}

function index(x, y) {
  return y * W + x;
}

function plotAt(world, x, y) {
  if (!world || !Array.isArray(world.plots)) return null;
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  return world.plots[index(x, y)] || null;
}

/* ---------------- 地块：几格拼成一块 ----------------
 * 地图按格存，但买卖按「块」：1x1、1x2、2x1、2x2。world.part[格序号] = 这格所属地块的左上角格序号。
 * 划分只做一次、存进数据，以后不再变；划分时已经有主人的格子保持一格一块，谁的地都不会被并走。
 * 一块地的所有格子都记主人，庄稼、房子、名字这些只记在左上角那格（锚格）上。
 */
const PARCEL_VERSION = 1;
function cellHash(x, y) { const h = Math.sin(x * 157.31 + y * 271.97 + 13.7) * 43758.5453; return h - Math.floor(h); }
function buyClass(x, y) { const t = terrainAt(x, y); return (t === 'lot' || t === 'field' || t === 'hill') ? t : null; }
function buildParcels(world) {
  const part = new Array(W * H).fill(-1);
  (world.plots || []).forEach(function (p, i) { if (p && p.owner && buyClass(p.x, p.y)) part[i] = i; });
  function free(x, y, cls) {
    return x >= 0 && y >= 0 && x < W && y < H && part[index(x, y)] < 0 && buyClass(x, y) === cls && !world.plots[index(x, y)].owner;
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = index(x, y);
      if (part[i] >= 0) continue;
      const cls = buyClass(x, y);
      if (!cls) continue;
      const r = cellHash(x, y);
      // 临街门面多是小块；田和坡地常有大块
      let shapes;
      if (cls === 'lot') shapes = r < 0.16 ? [[2, 2], [2, 1], [1, 2]] : (r < 0.5 ? (r < 0.33 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]]) : []);
      else shapes = r < 0.34 ? [[2, 2], [1, 2], [2, 1]] : (r < 0.72 ? (r < 0.53 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]]) : []);
      let pick = [1, 1];
      for (const sh of shapes) {
        let ok = true;
        for (let dy = 0; dy < sh[1] && ok; dy++) for (let dx = 0; dx < sh[0] && ok; dx++) if (!free(x + dx, y + dy, cls)) ok = false;
        if (ok) { pick = sh; break; }
      }
      for (let dy = 0; dy < pick[1]; dy++) for (let dx = 0; dx < pick[0]; dx++) part[index(x + dx, y + dy)] = i;
    }
  }
  return part;
}
// 每块地的格子列表（不进存储，按需算一次）
const CELLS = new WeakMap();
function parcelCells(world, a) {
  let m = CELLS.get(world);
  if (!m || m.part !== world.part) {
    m = { part: world.part, map: {} };
    (world.part || []).forEach(function (k, i) { if (k >= 0) (m.map[k] = m.map[k] || []).push(i); });
    CELLS.set(world, m);
  }
  return m.map[a] || [a];
}
// 某格所在地块的锚格序号
function anchorIndex(world, x, y) {
  const i = index(x, y);
  const k = world.part ? world.part[i] : -1;
  return k >= 0 ? k : i;
}
function anchorAt(world, x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  return world.plots[anchorIndex(world, x, y)] || null;
}
// 地块外框：左上角 + 宽高（格）
function parcelBox(world, a) {
  const cells = parcelCells(world, a);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  cells.forEach(function (i) { const x = i % W, y = Math.floor(i / W); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n: cells.length };
}
// 大块打折：两格九二折，四格八五折
const PARCEL_DISCOUNT = { 1: 1, 2: 0.92, 3: 0.88, 4: 0.85 };
function parcelPrice(world, a) {
  const cells = parcelCells(world, a);
  let sum = 0;
  cells.forEach(function (i) { sum += priceAt(i % W, Math.floor(i / W)); });
  return Math.round(sum * (PARCEL_DISCOUNT[cells.length] || 0.85) / 50) * 50;
}
// 整块地过户 / 收回
function setParcelOwner(world, a, uid) {
  parcelCells(world, a).forEach(function (i) { world.plots[i].owner = uid; });
}
function clearParcel(world, a) {
  parcelCells(world, a).forEach(function (i) { clearPlot(world.plots[i]); });
}

// 某人的地（按块算，只返回锚格）
function plotsOf(world, userId) {
  return (world.plots || []).filter((p, i) => p && p.owner === userId && (!world.part || world.part[i] < 0 || world.part[i] === i));
}

// 从集市向外找一块可用的空地。want='build' 只要临街地，'farm' 优先田、没有再要临街地
function findFreeSpot(world, want) {
  let best = null;
  let bestD = Infinity;
  (world.plots || []).forEach(function (p, i) {
    if (!p || p.owner) return;
    if (world.part && world.part[i] >= 0 && parcelCells(world, world.part[i]).length > 1) return;
    const t = terrainAt(p.x, p.y);
    if (want === 'build' ? t !== 'lot' : (t !== 'field' && t !== 'lot')) return;
    let d = Math.hypot(p.x - MARKET_C.x, (p.y - MARKET_C.y) * 0.8);
    if (want !== 'build' && t === 'lot') d += 50;   // 种地的先占田，别把门面占了
    if (d < bestD) { bestD = d; best = p; }
  });
  return best;
}

/* ---------------- 迁移：老数据 -> 世界地图 ---------------- */
function initWorld(db, CROPS, deps) {
  const now = Date.now();
  // 地图换版（尺寸或布局变了）：先把每个人手上的地连同庄稼、房子记下来，换完图再按原样安置
  let carry = [];
  // 尺寸变了才整张重建、全员搬家；只是改了路和地标，就原地保留，下面只挪落在路、江上的地
  const stale = !db.world || !Array.isArray(db.world.plots) || db.world.plots.length !== W * H;
  if (stale) {
    if (db.world && Array.isArray(db.world.plots)) {
      carry = db.world.plots.filter(function (p) { return p && p.owner; });
    }
    db.world = { w: W, h: H, version: MAP_VERSION, plots: blankPlots(), since: now };
  }
  const world = db.world;
  world.w = W;
  world.h = H;
  world.version = MAP_VERSION;
  if (!world.since) world.since = now;

  // 补齐缺省字段
  world.plots.forEach(function (p, i) {
    if (!p) { world.plots[i] = { x: i % W, y: Math.floor(i / W), owner: null, kind: null }; return; }
    p.x = i % W;
    p.y = Math.floor(i / W);
    if (p.owner === undefined) p.owner = null;
    if (p.kind === undefined) p.kind = null;
    // 不能买的格子上不该有主人（地图改过以后可能残留）
    if (p.owner && !canBuy(p.x, p.y)) carry.push(Object.assign({}, p));
  });
  world.plots.forEach(function (p) {
    if (p.owner && !canBuy(p.x, p.y)) clearPlot(p);
  });

  // 搬家：房子先挑临街地，庄稼和空地优先进田；地价按原价记，退地时不吃亏
  carry.sort(function (a, b) { return (b.kind === 'shop') - (a.kind === 'shop'); });
  carry.forEach(function (old) {
    const spot = findFreeSpot(world, old.kind === 'shop' ? 'build' : 'farm');
    if (!spot) return;
    const keep = Object.assign({}, old);
    delete keep.x; delete keep.y;
    Object.assign(spot, keep);
    if (spot.kind === 'shop' && !canBuild(spot.x, spot.y)) spot.kind = 'farm';
  });

  // 老的每人 plots[] -> 地图上的空地
  (db.users || []).forEach(function (u) {
    const old = Array.isArray(u.plots) ? u.plots.filter(Boolean) : [];
    // 老数据里的空槽（[null,null,...]）直接丢掉，别再占着字段
    if (!old.length) { if (Array.isArray(u.plots) && u.plots.length) u.plots = []; return; }
    // 只在还没在地图上拥有地块时迁移
    if (plotsOf(world, u.id).length) { u.plots = []; return; }
    let moved = 0;
    old.forEach(function (op) {
      const spot = findFreeSpot(world, op.kind === 'shop' ? 'build' : 'farm');
      if (!spot) return;
      moved++;
      spot.owner = u.id;
      spot.boughtAt = op.builtAt || op.plantedAt || now;
      spot.price = 0;
      spot.kind = op.kind === 'shop' ? 'shop' : 'farm';
      if (spot.kind === 'shop') {
        spot.shopType = op.shopType || 'grocery';
        spot.builtAt = op.builtAt || now;
        spot.lastSettle = op.lastSettle || now;
        spot.pending = op.pending || 0;
      } else {
        spot.crop = op.crop || null;
        spot.plantedAt = op.plantedAt || 0;
        spot.readyAt = op.readyAt || 0;
      }
    });
    // 全部搬完才清空旧字段；万一地图满了没搬完，老数据还留着
    if (moved === old.length) u.plots = [];
  });

  // 地块划分：没有、尺寸不对或版本变了就重新划（有主人的格子保持一格一块）
  if (!Array.isArray(world.part) || world.part.length !== W * H || world.partVersion !== PARCEL_VERSION) {
    world.part = buildParcels(world);
    world.partVersion = PARCEL_VERSION;
  }

  (db.users || []).forEach(function (u) {
    if (typeof u.hunger !== 'number') u.hunger = HUNGER_MAX;
    if (typeof u.deaths !== 'number') u.deaths = 0;
    if (!u.lastFedDay) u.lastFedDay = deps.dateKey(now);
    if (!u.bag || typeof u.bag !== 'object') u.bag = {};
  });

  return world;
}

/* ---------------- 饥饿 ----------------
 * 每天消耗一份口粮，仓库里有就自动吃最便宜的那种，
 * 连续没粮会掉饱食度，掉到 0 就破产重来。
 */
function settleHunger(db, u, now, CROPS, deps) {
  if (!u) return null;
  const today = deps.dateKey(now);
  if (!u.lastFedDay) { u.lastFedDay = today; return null; }
  if (u.lastFedDay === today) return null;

  const from = deps.dayIndex(u.lastFedDay);
  const to = deps.dayIndex(today);
  let days = to - from;
  if (!(days > 0)) { u.lastFedDay = today; return null; }
  if (days > 30) days = 30;   // 长期不登录最多结算 30 天，别一上线就死透

  const ageDays = (now - (u.createdAt || now)) / 86400000;
  let shield = ageDays < NEWBIE_DAYS ? Math.ceil(NEWBIE_DAYS - ageDays) : 0;

  const order = ['radish', 'tomato', 'berry', 'melon'];
  let ate = 0;
  let starved = false;
  const notes = [];

  for (let d = 0; d < days; d++) {
    if (shield > 0) { shield--; continue; }
    let food = null;
    for (const k of order) {
      if ((u.bag[k] || 0) >= HUNGER_EAT_COST) { food = k; break; }
    }
    if (food) {
      u.bag[food] -= HUNGER_EAT_COST;
      if (!u.bag[food]) delete u.bag[food];
      const c = CROPS[food] || {};
      u.hunger = Math.min(HUNGER_MAX, (u.hunger || 0) + (c.food || HUNGER_MEAL));
      ate++;
    } else {
      u.hunger = (u.hunger || 0) - HUNGER_DAY;
      if (u.hunger <= 0) { starved = true; break; }
    }
  }

  u.lastFedDay = today;

  if (starved) {
    const lost = u.gold || 0;
    u.hunger = 50;
    u.gold = 80;
    u.bag = {};
    u.deaths = (u.deaths || 0) + 1;
    // 土地全部释放
    (db.world.plots || []).forEach(function (p) {
      if (p && p.owner === u.id) clearPlot(p);
    });
    db.market = (db.market || []).filter((m) => m.sellerId !== u.id);
    // 从零开始也得有块地，否则复活后连萝卜都种不上
    const back = deps.starter ? deps.starter(u) : null;
    deps.note(u.name + ' 断粮饿死了，家产散尽（-' + lost + ' 金币），从零开始'
      + (back ? '，村里分了块荒地（' + back.x + ',' + back.y + '）' : ''));
    return { starved: true, lost: lost, back: back };
  }

  if (ate) notes.push('吃掉 ' + ate + ' 份口粮');
  else notes.push('断粮 ' + days + ' 天');
  if (u.hunger < 30) deps.note(u.name + ' 快断粮了（饱食度 ' + Math.max(0, u.hunger) + '），记得收菜');
  return { ate: ate, starved: false };
}

/* ---------------- 保底地 ----------------
 * 新号只有 100 金币，最便宜的荒地也要 400，不送一块就会卡死。
 * 送最边上的一块（地价最低的地段），能立刻种萝卜把日子转起来。
 */
function grantStarterPlot(world, userId, now) {
  let best = null;
  let bestD = -1;
  (world.plots || []).forEach(function (p, i) {
    if (!p || p.owner) return;
    if (world.part && world.part[i] >= 0 && parcelCells(world, world.part[i]).length > 1) return;
    const t = terrainAt(p.x, p.y);
    if (t !== 'field' && t !== 'hill') return;
    const d = Math.hypot(p.x - MARKET_C.x, (p.y - MARKET_C.y) * 0.8);
    if (d > bestD) { bestD = d; best = p; }
  });
  if (!best) return null;
  best.owner = userId;
  best.kind = 'farm';
  best.price = 0;
  best.boughtAt = now || Date.now();
  best.starter = true;
  best.crop = null;
  best.plantedAt = 0;
  best.readyAt = 0;
  return best;
}

/* ---------------- 视图 ---------------- */
function plotView(db, cell, now, CROPS, SHOPS) {
  const world = db.world;
  const t = terrainAt(cell.x, cell.y);
  let p = cell, box = null;
  if (canBuy(cell.x, cell.y) && world.part) {
    const a = anchorIndex(world, cell.x, cell.y);
    p = world.plots[a];
    box = parcelBox(world, a);
  }
  const v0 = box ? { pid: index(p.x, p.y), ax: box.x, ay: box.y, pw: box.w, ph: box.h, n: box.n, anchor: p === cell } : {};
  const out0 = viewOf(db, p, now, CROPS, SHOPS, t, box);
  out0.x = cell.x; out0.y = cell.y;
  return Object.assign(out0, v0);
}
function viewOf(db, p, now, CROPS, SHOPS, t, box) {
  if (!p.owner) {
    const v = { x: p.x, y: p.y, terrain: t, owner: null, kind: null };
    if (canBuy(p.x, p.y)) {
      v.price = box ? parcelPrice(db.world, index(p.x, p.y)) : priceAt(p.x, p.y);
      v.front = frontOf(p.x, p.y);
      v.shopRate = shopRate(p.x, p.y);
    } else if (t === 'road' || t === 'bridge') {
      v.road = roadName(p.x, p.y);
      if (charAt(p.x, p.y) === 'G') v.gate = true;
    }
    else if (t === 'landmark') v.landmark = landmarkAt(p.x, p.y);
    return v;
  }
  const owner = (db.users || []).find((u) => u.id === p.owner);
  const out = {
    x: p.x, y: p.y, terrain: t, owner: p.owner, front: frontOf(p.x, p.y),
    starter: !!p.starter, title: p.title || '', shopRate: shopRate(p.x, p.y),
    ownerName: owner ? owner.name : '已注销',
    ownerFg: owner ? owner.fg : '#888',
    kind: p.kind || 'farm', price: p.price || 0, boughtAt: p.boughtAt || 0
  };
  if (p.kind === 'shop') {
    const s = SHOPS[p.shopType] || SHOPS.grocery;
    out.shop = p.shopType;
    out.name = s.name;
    out.buildKind = s.kind || 'shop';
    out.tone = s.tone;
    out.daily = shopDaily(p, SHOPS);
    out.rate = s.kind === 'shop' ? shopRate(p.x, p.y) : 1;
    out.pending = p.pending || 0;
    out.builtAt = p.builtAt || 0;
  } else {
    const c = CROPS[p.crop];
    out.crop = p.crop || null;
    if (c) {
      out.name = c.name;
      out.ready = now >= (p.readyAt || 0);
      out.left = Math.max(0, (p.readyAt || 0) - now);
      out.grow = c.grow;
      out.plantedAt = p.plantedAt || 0;
      out.readyAt = p.readyAt || 0;
      out.sell = c.sell;
    }
  }
  return out;
}

module.exports = {
  W, H, GEO, MAP, ROADS, MAP_VERSION, PLACES, MAX_PLOTS, HUNGER_MAX, HUNGER_MEAL, HUNGER_DAY, NEWBIE_DAYS, HUNGER_EAT_COST,
  riverRow, terrainAt, priceAt, canBuy, canBuild, shopRate, shopDaily,
  PARCEL_DISCOUNT, buildParcels, parcelCells, anchorIndex, anchorAt, parcelBox, parcelPrice, setParcelOwner, clearParcel, frontOf, roadName, landmarkAt, landmarkList, clearPlot, blankPlots, index, plotAt, plotsOf, findFreeSpot,
  grantStarterPlot, initWorld, settleHunger, plotView
};
