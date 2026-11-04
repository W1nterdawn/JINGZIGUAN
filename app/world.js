'use strict';

/* ---------------- 世界地图 ----------------
 * 一张共享地图，所有人在同一张图上买地、种地、建房。
 * 地形不存库，由坐标算法决定，前后端一致（前端直接用 payload 里的 terrain 字段）。
 */

/* 荆紫关地图：由 scripts/gen-map.py 按 OpenStreetMap + 真实高程生成，再手工修顺。
 * 一格 200 米，左上角 110.982°E 33.264°N，和 3D 背景的地形、卫星图严格对齐（见 GEO）。
 *   丹江自北向南流，在第 4 行接上西边来的白浪河；古镇在东岸，古街（北街、中街、南街）紧贴东山；
 *   江西岸是码头村、魏村，西北白浪有「一脚踏三省」界碑；丹江南北两座桥，白浪河上一座小桥。
 *   山陕会馆在古街东侧坐东向西；平浪宫在南街东侧。禹王宫、江西会馆查不到准确位置，按「都在古街上」摆放。
 *   集市、码头是游戏里加的。
 *
 *   ^ 坡地（便宜，能买）  M 山（不能买）  . 空地（都能种、都能盖）
 *   = 古街   + 沿江路   - 巷子/村道   G 北街口   H 桥
 *   ~ 江河   , 河滩   D 码头
 *   S 山陕会馆  Y 禹王宫  J 集市  W 江西会馆  P 平浪宫  B 一脚踏三省
 */
const GEO = { lon0: 110.982, lat0: 33.264, dlon: 0.00216, dlat: 0.0018, cellM: 200 };
const MAP = [
  '^^^^^.....~~+..^^^^^MMMM',
  '^^^^......~~+..^^^^^^MMM',
  '^^^^.......~~+.^^^^^^^MM',
  '~^^^........~~-G^^^^^^^M',
  '~~H~~~~~~~~~~~.=YY^^^^^^',
  '^^...........~~=YY^^^^^^',
  'M^^BB.------HH-==JJ^^^^^',
  'MM^BB.........~.=JJ^^^^^',
  'MM^^..........~D=SS^^^^^',
  'MM^^........D~~.=SS^^^^^',
  'MMM^^.........~~=WW^^^^^',
  'MMMM^.........~~=WW^^^^.',
  'MMMM^...-.....~D=.......',
  'MMM^^^...--...~.==PP....',
  'MM^^^......--~~..=PP....',
  'MM^----------HH-==......',
  'M--^----....~~.--...---.',
  '--^--^^^--..~~...--...--',
  'M--^^^^^^^-.~~.....--.-.',
  'M-^^M^^M^^^-.~~......--.'
];

// 地名标注：按 OSM 里村子的真实位置（列、行）
const PLACES = [
  { name: '白浪', x: 2.9, y: 4.2, kind: 'village' },
  { name: '码头村', x: 7.4, y: 7.7, kind: 'village' },
  { name: '魏村', x: 10.5, y: 10.5, kind: 'village' },
  { name: '穆营村', x: 10.2, y: 2.6, kind: 'village' },
  { name: '白浪镇', x: 6.3, y: 16.4, kind: 'village' },
  { name: '荆紫关', x: 20.5, y: 9.6, kind: 'town' }
];

const W = MAP[0].length;   // 22
const H = MAP.length;      // 20
const MAP_VERSION = 3;     // 1 是 15x11 平地；3 是按真实方位画的荆紫关（2 是没上线的草稿）
const MAX_PLOTS = 8;   // 每人最多持有几块地
const NEWBIE_DAYS = 3; // 新成员保护期（这几天不扣口粮）
const HUNGER_MAX = 100;
const HUNGER_MEAL = 45;   // 吃一份回多少
const HUNGER_DAY = 40;    // 没粮每天掉多少（约 3 天见底）
const HUNGER_EAT_COST = 1; // 每天吃掉几份

const LANDMARKS = {
  // 西北白浪的界碑：豫、鄂、陕三省交界
  S: { id: 'shanshan', name: '山陕会馆', desc: '晋陕商人所建，坐东向西' },
  Y: { id: 'yuwang', name: '禹王宫', desc: '古街老会馆' },
  J: { id: 'market', name: '集市', desc: '挂单买卖，抽成 5%' },
  W: { id: 'jiangxi', name: '江西会馆', desc: '古街老会馆' },
  P: { id: 'pinglang', name: '平浪宫', desc: '船帮会馆，求风平浪静' },
  B: { id: 'sanshengbei', name: '一脚踏三省', desc: '豫、鄂、陕三省交界' }
};

// 路的名字：古街按段分北街/中街/南街，巷子按所在行
const LANES = { 6: '北码头巷', 15: '南码头巷' };
const BRIDGES = { 4: '白浪桥', 6: '丹江北桥', 15: '丹江南桥' };
function roadName(x, y) {
  const ch = charAt(x, y);
  if (ch === '=' || ch === 'G') return y <= 7 ? '北街' : (y <= 11 ? '中街' : '南街');
  if (ch === '#') return '村道';
  if (ch === '+') return '沿江路';
  // 江东岸古街边的短巷算码头巷，其余都是村道
  if (ch === '-') return (x >= 13 && LANES[y]) ? LANES[y] : (x >= 15 && y < 15 ? '巷子' : '村道');
  if (ch === 'H') return BRIDGES[y] || '桥';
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
const MARKET_C = { x: 17.5, y: 7 };
function priceAt(x, y) {
  const t = terrainAt(x, y);
  if (!canBuy(x, y)) return 0;
  const d = Math.min(1, Math.hypot(x - MARKET_C.x, (y - MARKET_C.y) * 0.8) / 13);
  let p = 2400 - d * 1900;            // 集市边 2400，最远 500
  if (x < 13) p *= 0.75;              // 江西岸的村子便宜一截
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

function plotsOf(world, userId) {
  return (world.plots || []).filter((p) => p && p.owner === userId);
}

// 从集市向外找一块可用的空地。want='build' 只要临街地，'farm' 优先田、没有再要临街地
function findFreeSpot(world, want) {
  let best = null;
  let bestD = Infinity;
  (world.plots || []).forEach(function (p) {
    if (!p || p.owner) return;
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
  const stale = !db.world || !Array.isArray(db.world.plots) || db.world.plots.length !== W * H
    || (db.world.version || 1) !== MAP_VERSION;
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
  (world.plots || []).forEach(function (p) {
    if (!p || p.owner) return;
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
function plotView(db, p, now, CROPS, SHOPS) {
  const t = terrainAt(p.x, p.y);
  if (!p.owner) {
    const v = { x: p.x, y: p.y, terrain: t, owner: null, kind: null };
    if (canBuy(p.x, p.y)) {
      v.price = priceAt(p.x, p.y);
      v.front = frontOf(p.x, p.y);
    } else if (t === 'road') v.road = roadName(p.x, p.y);
    else if (t === 'landmark') v.landmark = landmarkAt(p.x, p.y);
    return v;
  }
  const owner = (db.users || []).find((u) => u.id === p.owner);
  const out = {
    x: p.x, y: p.y, terrain: t, owner: p.owner, front: frontOf(p.x, p.y),
    starter: !!p.starter, title: p.title || '',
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
    out.daily = s.daily;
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
  W, H, GEO, MAP, MAP_VERSION, PLACES, MAX_PLOTS, HUNGER_MAX, HUNGER_MEAL, HUNGER_DAY, NEWBIE_DAYS, HUNGER_EAT_COST,
  riverRow, terrainAt, priceAt, canBuy, canBuild, frontOf, roadName, landmarkAt, landmarkList, clearPlot, blankPlots, index, plotAt, plotsOf, findFreeSpot,
  grantStarterPlot, initWorld, settleHunger, plotView
};
