'use strict';

/* ---------------- 世界地图 ----------------
 * 一张共享地图，所有人在同一张图上买地、种地、建房。
 * 地形不存库，由坐标算法决定，前后端一致（前端直接用 payload 里的 terrain 字段）。
 */

const W = 15;          // 横向格数
const H = 11;          // 纵向格数
const MAX_PLOTS = 8;   // 每人最多持有几块地
const NEWBIE_DAYS = 3; // 新成员保护期（这几天不扣口粮）
const HUNGER_MAX = 100;
const HUNGER_MEAL = 45;   // 吃一份回多少
const HUNGER_DAY = 40;    // 没粮每天掉多少（约 3 天见底）
const HUNGER_EAT_COST = 1; // 每天吃掉几份

// 河道走向：横向一条曲线，南北摆动
function riverRow(x) {
  return 10.4 + Math.sin((x / W) * Math.PI * 1.6) * 0.12;
}

function terrainAt(x, y) {
  // 河：曲线两侧各一格半是水面
  if (Math.abs(y - riverRow(x)) < 1.15) return 'water';
  // 老街：最上面一行是石板街，不可买卖；第二行是街边，贵一点
  if (y <= 0) return 'street';
  // 山脚：两端靠下是坡地，便宜但只能种
  if ((x <= 1 || x >= W - 2) && y >= H - 3) return 'hill';
  return 'grass';
}

function priceAt(x, y) {
  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  const dx = (x - cx) / cx;
  const dy = ((y - cy) / cy) * 0.85;
  const d = Math.min(1, Math.hypot(dx, dy));
  // 离镇中心越近越贵：中心 3000，最边上 500
  let p = 3000 - Math.round((d * 2500) / 50) * 50;
  if (y === 1) p = Math.round((p * 1.3) / 50) * 50;   // 临街
  if (terrainAt(x, y) === 'hill') p = Math.round((p * 0.8) / 50) * 50;
  return p;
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

// 从中心向外找一块可用的空地
function findFreeSpot(world) {
  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  let best = null;
  let bestD = Infinity;
  (world.plots || []).forEach(function (p) {
    if (!p || p.owner) return;
    if (terrainAt(p.x, p.y) !== 'grass') return;
    const d = Math.hypot(p.x - cx, (p.y - cy) * 0.9);
    if (d < bestD) { bestD = d; best = p; }
  });
  return best;
}

/* ---------------- 迁移：老数据 -> 世界地图 ---------------- */
function initWorld(db, CROPS, deps) {
  const now = Date.now();
  if (!db.world || !Array.isArray(db.world.plots) || db.world.plots.length !== W * H) {
    db.world = { w: W, h: H, plots: blankPlots(), since: now };
  }
  const world = db.world;
  world.w = W;
  world.h = H;
  if (!world.since) world.since = now;

  // 补齐缺省字段
  world.plots.forEach(function (p, i) {
    if (!p) { world.plots[i] = { x: i % W, y: Math.floor(i / W), owner: null, kind: null }; return; }
    if (typeof p.x !== 'number') p.x = i % W;
    if (typeof p.y !== 'number') p.y = Math.floor(i / W);
    if (p.owner === undefined) p.owner = null;
    if (p.kind === undefined) p.kind = null;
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
      const spot = findFreeSpot(world);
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
      if (p && p.owner === u.id) {
        p.owner = null; p.kind = null; p.crop = null;
        p.plantedAt = 0; p.readyAt = 0; p.price = 0;
        delete p.shopType; delete p.builtAt; delete p.lastSettle; delete p.pending;
      }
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
  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  let best = null;
  let bestD = -1;
  (world.plots || []).forEach(function (p) {
    if (!p || p.owner) return;
    if (terrainAt(p.x, p.y) !== 'grass') return;
    const d = Math.hypot(p.x - cx, (p.y - cy) * 0.9);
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
    return {
      x: p.x, y: p.y, terrain: t, owner: null, kind: null,
      price: priceAt(p.x, p.y), free: false
    };
  }
  const owner = (db.users || []).find((u) => u.id === p.owner);
  const out = {
    x: p.x, y: p.y, terrain: t, owner: p.owner,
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
  W, H, MAX_PLOTS, HUNGER_MAX, HUNGER_MEAL, HUNGER_DAY, NEWBIE_DAYS,
  riverRow, terrainAt, priceAt, blankPlots, index, plotAt, plotsOf, findFreeSpot,
  grantStarterPlot, initWorld, settleHunger, plotView
};
