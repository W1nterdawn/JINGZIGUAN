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
  '^^^^^^^-..-.......-..~~~.+..^^^^^^^^^^',
  '^^^^^^-....-.....--..~~~..++.^^^^^^^^^',
  '+^^^^^-.....-----.-...~~...++^^^^^^^^^',
  '~~++.-............~~~..~~...+..^^^^^^^',
  '^~~~+++.......~~~~~.-...~....+..^^^^^^',
  '^^^B~~~~HH~~~~~...-..-..~H+++G+.^^^^^^',
  '^^^^.--....++++....-.-.++HH-==+..^^^^^',
  'M^^^...--....-.+++.-+++..~~-==+..^^^^^',
  'MM^^^^...--..-....+++.....~D-=C+.^^.^^',
  'MM^^^^.....--......-......~~-==+...^^^',
  'MMMM^^^......--...-.......-~.=.+...^^^',
  'MMMM^^^........--.-.....--.~.=K+..^^^^',
  'MMM^^^^..........-....--...~N=T+..^^^^',
  'M^^^^^^..........--.--.....~~=Q+JJ^^^^',
  'M^^^^^^...........--.......~~=S+JJ^^^^',
  'MMMMM^^.........--.-.......~~=W+Z.^^^^',
  'MMMMMM^^........-..-......~~~Y=++X^^^^',
  'MMMMMM^^.......-..-.......~~~D=P.+^^^^',
  'MMMMMMM^^......-.-........~~~..=.+^^^^',
  'MMMMMMM^^.....---........~~~~..=-+....',
  'MMMMMMM^^.....-..........~~~~D.=.+----',
  'MMMMMM^^^....-...........~~~...G-+....',
  'MM^^^^^^^^..-.....+++....~~~.....+....',
  'MM^^^^^^^...-..+++...++..~~~....-+....',
  'MMM^^^^^^...-+++.......+HH~~...-..++..',
  'MMMM^^^^^.+++..........~HHH....-....++',
  'MMMM^^^++++............~~~~++.-.......',
  'MMMM+++^..............~~~~~..++.......'
];

// 道路中心线（格子坐标）：古街按高德古建筑连线，主路和桥来自 OSM（去重、合并、路口吸附、裁到地图内）
const ROADS = [
  { kind: 'old', name: '古街', pts: [[29.35,5.04],[28.87,7.01],[30.11,9.57],[29.41,12.12],[29.30,13.34],[29.81,14.72],[29.84,15.19],[30.05,15.95],[30.35,16.79],[31.27,18.67],[31.15,21.85]] },
  { kind: 'main', pts: [[2.10,28.12],[3.57,28.21],[6.14,27.40],[7.60,26.81],[10.54,26.01],[19.62,22.31],[24.21,24.58]] },
  { kind: 'main', name: '白寺路', pts: [[22.46,7.34],[20.22,8.13],[18.71,8.09],[9.15,5.56]] },
  { kind: 'main', pts: [[31.61,10.79],[31.14,7.99],[29.99,4.99],[27.53,2.07],[25.27,0.31]] },
  { kind: 'main', name: '白寺路', pts: [[9.63,5.69],[-0.28,2.79]] },
  { kind: 'main', pts: [[27.03,5.61],[22.00,7.51]] },
  { kind: 'main', name: '丹江大桥', pts: [[26.39,25.60],[30.56,27.57]] },
  { kind: 'main', name: '双白路', pts: [[29.30,5.26],[26.57,5.75]] },
  { kind: 'main', name: '丹江大桥', pts: [[23.77,24.37],[26.83,25.81]] },
  { kind: 'main', pts: [[31.57,10.22],[31.76,16.24],[32.90,17.00],[33.60,18.40],[33.60,20.30],[33.12,23.44],[38.20,26.13]] },
  { kind: 'lane', name: '平浪巷', pts: [[31.22,19.75],[33.60,19.75]] },
  { kind: 'lane', name: '南关巷', pts: [[31.15,21.85],[33.36,21.85]] },
  { kind: 'vmain', name: '码头村街', pts: [[5.31,6.16],[17.60,12.46],[18.51,13.11]] },
  { kind: 'track', pts: [[18.21,13.79],[17.39,13.61],[14.47,20.21],[12.31,23.38],[13.04,24.99]] },
  { kind: 'vmain', name: '穆营村街', pts: [[18.77,1.72],[13.93,2.47],[12.52,2.22],[10.12,-0.04]] },
  { kind: 'track', pts: [[18.78,5.31],[20.96,4.18],[21.48,6.57],[21.79,7.58]] },
  { kind: 'vmain', name: '魏村街', pts: [[18.91,14.11],[19.83,15.88],[16.37,19.96],[14.87,19.30]] },
  { kind: 'track', pts: [[5.15,4.38],[5.43,3.35],[7.94,0.17]] },
  { kind: 'lane', pts: [[29.92,10.26],[28.86,9.97],[27.17,6.77],[27.02,5.67]] },
  { kind: 'track', pts: [[17.60,12.46],[18.26,11.54],[19.27,9.21],[19.36,8.10]] },
  { kind: 'track', pts: [[19.36,8.10],[19.32,7.00],[18.78,5.31]] },
  { kind: 'lane', pts: [[33.12,23.44],[31.49,23.93],[30.94,26.44],[30.34,27.47]] },
  { kind: 'lane', pts: [[37.85,20.29],[35.37,20.86],[33.56,20.54]] },
  { kind: 'track', pts: [[18.91,14.11],[18.21,13.79],[18.51,13.11]] },
  { kind: 'track', name: '码头村巷', pts: [[14.37,6.94],[14.05,7.27],[12.69,9.94]] },
  { kind: 'track', name: '魏村巷', pts: [[26.92,10.43],[16.96,15.56],[16.57,15.46]] },
  { kind: 'track', name: '穆营村巷', pts: [[18.76,2.93],[18.18,-0.82]] },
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
const MAX_PLOTS = 9999;   // 2.0：不限块数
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
  B: { id: 'sanshengbei', name: '一脚踏三省', desc: '豫、鄂、陕三省交界' },
  // 高德里的真实地点
  K: { id: 'barber', name: '小马顶点理发店', desc: '进店打卡、逛广场' },
  T: { id: 'station', name: '客车站', desc: '荆紫关中心客车站' },
  Z: { id: 'gov', name: '镇政府', desc: '荆紫关镇人民政府' },
  Q: { id: 'clinic', name: '卫生院', desc: '荆紫关卫生院' },
  X: { id: 'school', name: '第一小学', desc: '荆紫关镇第一小学' }
};

// 路的名字：古街按段分北街/中街/南街，巷子按所在行
const BRIDGES_NORTH_ROW = 12;
function roadName(x, y) {
  const ch = charAt(x, y);
  // 古街分段按真实位置：革命纪念馆以北是北街，平浪宫（中街村）以南是南街
  if (ch === '=' || ch === 'G') return y <= 11 ? '北街' : (y <= 18 ? '中街' : '南街');
  if (ch === '+') {
    // 有高德路名的路：取离这一格最近的那条
    let best = null, bd = 1.2;
    ROADS.forEach(function (r) {
      if (!r.name || r.kind === 'old' || r.kind === 'track' || r.kind === 'lane') return;
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / L));
        const d = Math.hypot(x + 0.5 - a[0] - dx * u, y + 0.5 - a[1] - dy * u);
        if (d < bd) { bd = d; best = r.name; }
      }
    });
    if (best && best !== '丹江大桥') return best;
    return x < 24 ? '白寺路' : '泰安街';
  }
  if (ch === '-') {
    const ln = ROADS.filter(function (r) { return (r.kind === 'lane' || r.kind === 'track' || r.kind === 'vmain') && r.name; })
      .find(function (r) { return r.pts.some(function (p, i) { const q = r.pts[i + 1]; if (!q) return false; return Math.abs((y + 0.5) - p[1]) < 0.8 && x + 0.5 >= Math.min(p[0], q[0]) - 0.5 && x + 0.5 <= Math.max(p[0], q[0]) + 0.5; }); });
    if (ln) return ln.name;
    return x >= 27 ? '巷子' : '村道';
  }
  if (ch === 'H') return x < 12 ? '白浪桥' : (y < BRIDGES_NORTH_ROW ? '丹江桥' : '丹江大桥');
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
const PARCEL_VERSION = 6;   // 6：2.0 田里多分出 3×2、3×3 的大块（有主人的地不动）
function cellHash(x, y) { const h = Math.sin(x * 157.31 + y * 271.97 + 13.7) * 43758.5453; return h - Math.floor(h); }
function buyClass(x, y) { const t = terrainAt(x, y); return (t === 'lot' || t === 'field' || t === 'hill') ? t : null; }
function buildParcels(world) {
  const part = new Array(W * H).fill(-1);
  // 有主人的地原样保留（大块地还是同一块），其余重新划
  const prev = Array.isArray(world.part) && world.part.length === W * H ? world.part : null;
  (world.plots || []).forEach(function (p, i) {
    if (!p || !p.owner || !buyClass(p.x, p.y)) return;
    const a = prev ? prev[i] : -1, ap = a >= 0 && world.plots[a];
    part[i] = ap && ap.owner === p.owner && buyClass(ap.x, ap.y) ? a : i;
  });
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
      // 田、坡地：大小搭配更丰富，偶尔有 3×3、3×2 的大田
      else shapes = r < 0.08 ? [[3, 3], [3, 2], [2, 3], [2, 2]]
        : r < 0.2 ? [[3, 2], [2, 3], [2, 2]]
          : r < 0.42 ? [[2, 2], [1, 2], [2, 1]]
            : r < 0.72 ? (r < 0.57 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]]) : [];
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
const PARCEL_DISCOUNT = { 1: 1, 2: 0.92, 3: 0.88, 4: 0.85, 6: 0.8, 9: 0.75 };
function parcelPrice(world, a) {
  const cells = parcelCells(world, a);
  let sum = 0;
  cells.forEach(function (i) { sum += priceAt(i % W, Math.floor(i / W)); });
  const boost = clusterBoost(world, a % W, Math.floor(a / W));
  return Math.round(sum * (PARCEL_DISCOUNT[cells.length] || 0.75) * boost / 50) * 50;
}
// 商圈：附近（两格内）每多一家铺子，地价涨 8%，最多涨 50%
function clusterBoost(world, x, y) {
  let n = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const q = plotAt(world, x + dx, y + dy);
    if (q && q.owner && q.kind === 'shop' && q.shopType && q.shopType !== 'home' && q.shopType !== 'yard') n++;
  }
  return Math.min(1.5, 1 + 0.08 * n);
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
  });

  // 地图升级优先：哪块地有一格变成了路、江、地标（不能买了），整块拆迁，按原价全额退：
  // 地价 + 房子造价 + 种子钱。其他地原地不动。地图尺寸变了就全部按这个办法退。
  const oldPart = Array.isArray(world.part) && world.part.length === W * H ? world.part : null;
  const hit = {};
  world.plots.forEach(function (p, i) {
    if (!p.owner || canBuy(p.x, p.y)) return;
    hit[oldPart && oldPart[i] >= 0 ? oldPart[i] : i] = true;
  });
  carry.forEach(function (old) { hit['c' + carry.indexOf(old)] = old; });
  Object.keys(hit).forEach(function (k) {
    const anchor = k.charAt(0) === 'c' ? hit[k] : world.plots[+k];
    if (!anchor || !anchor.owner) return;
    const S = deps.SHOPS || {};
    const size = anchor.size || 1;
    let refund = anchor.price || 0;
    if (anchor.kind === 'shop' && S[anchor.shopType]) refund += S[anchor.shopType].cost * size + (anchor.pending || 0);
    else if (anchor.crop && CROPS[anchor.crop]) refund += (CROPS[anchor.crop].seed || 0) * size;
    const owner = anchor.owner;
    if (k.charAt(0) !== 'c') {
      world.plots.forEach(function (p, i) {
        if (p.owner === owner && (oldPart ? oldPart[i] === +k : i === +k)) clearPlot(p);
      });
    }
    if (deps.refund) deps.refund(owner, refund);
  });
  world.plots.forEach(function (p) {
    if (p.owner && !canBuy(p.x, p.y)) clearPlot(p);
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
  W, H, GEO, MAP, ROADS, MAP_VERSION, PLACES, MAX_PLOTS, clusterBoost, HUNGER_MAX, HUNGER_MEAL, HUNGER_DAY, NEWBIE_DAYS, HUNGER_EAT_COST,
  riverRow, terrainAt, priceAt, canBuy, canBuild, shopRate, shopDaily,
  PARCEL_DISCOUNT, buildParcels, parcelCells, anchorIndex, anchorAt, parcelBox, parcelPrice, setParcelOwner, clearParcel, frontOf, roadName, landmarkAt, landmarkList, clearPlot, blankPlots, index, plotAt, plotsOf, findFreeSpot,
  grantStarterPlot, initWorld, settleHunger, plotView
};
