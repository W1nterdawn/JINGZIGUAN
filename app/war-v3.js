'use strict';

const { randomInt, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { battle, UNITS, KINDS, GRID, ENV_TAGS, zero, total, addTo, defRows, groupSlots, gridRows, validRow, validCell } = require('./war-v3-battle');

const HOUR = 3600000;
const WEEK = 168 * HOUR;
const MONDAY = Date.UTC(1970, 0, 4, 16);
const CAMP_COST = 220;
const BUILD = {
  camp: { name: '营地', gold: CAMP_COST, model: 'camp', minArea: 2 },
  granary: { name: '粮仓', gold: 180, model: 'granary', minArea: 1 },
  outpost: { name: '哨塔', gold: 140, model: 'watchtower', minArea: 1 },
  fort: { name: '要塞', gold: 340, model: 'fort', minArea: 4 },
  city: { name: '城池', gold: 600, model: 'city', minArea: 6 }
};
const TYPES = {
  camp: { name: '营地', weight: 1, wall: 50, cap: 75, train: 40_000, storage: 1_000 },
  city: { name: '城池', weight: 3, wall: 125, cap: 160, train: 24_000, storage: 1_600 },
  fort: { name: '要塞', weight: 2, wall: 85 },
  pass: { name: '关隘', weight: 2, wall: 105 },
  farm: { name: '农庄', weight: 1, wall: 15, grain: 48 },
  granary: { name: '粮仓', weight: 1, wall: 35, storage: 2_400 },
  outpost: { name: '据点', weight: 1, wall: 30 }
};
const SITE_TYPES = {
  camp: 'camp', village: 'farm', granary: 'granary', workshop: 'outpost',
  watchtower: 'outpost', outpost: 'outpost', bastion: 'outpost', waterfort: 'outpost',
  fort: 'fort', muster: 'outpost', relay: 'outpost', hamlet: 'farm', courtyard: 'outpost', shop: 'outpost'
};
const foodCost = { spear: 3, cav: 5, arch: 3, siege: 6 };
const battleModeFor = (type) => ['city', 'pass', 'fort'].includes(type) ? 'siege' : 'camp';
const defenseRows = (site) => gridRows('d', battleModeFor(site.type));
const seasonAt = (now) => MONDAY + Math.floor((now - MONDAY) / WEEK) * WEEK;
const sum = (sites, key) => sites.reduce((n, site) => n + (TYPES[site.type][key] || 0), 0);
const publicSite = ({ id, name, type, x, y, pid, landmark, district, neighborhood, built, owner, npc, wall, troops, training }) =>
  ({ id, name, type, x, y, pid, landmark, district, neighborhood, built, owner, npc, wall, troops, training });

function readMap() {
  const file = fs.readFileSync(path.join(__dirname, 'public', 'war-v3', 'war-base-map.js'), 'utf8');
  const marker = 'window.WAR_BASE_MAP = ';
  return JSON.parse(file.slice(file.indexOf(marker) + marker.length).trim().replace(/;$/, ''));
}

module.exports = function createWar({ getDb, save, book, crops, demo = false, testUserId = null, map = readMap(),
  clock = Date.now, makeSeed = () => randomInt(0x100000000) }) {
  function parcel(plot) {
    const pw = plot.pw || 1, ph = plot.ph || 1;
    const area = plot.area != null ? plot.area : 9;
    return {
      pid: plot.pid,
      x: plot.ax ?? plot.pid % map.w,
      y: plot.ay ?? Math.floor(plot.pid / map.w),
      pw, ph, area,
      city: plot.city != null ? !!plot.city : area >= 6,
      district: plot.district,
      neighborhood: plot.neighborhood
    };
  }

  const landmarks = map.landmarks.filter((item) => item.kind === 'capital' || item.kind === 'pass');
  const presets = map.presetPlots.map((plot) => ({ ...parcel(plot), id: 'p-' + plot.pid, name: plot.name,
    type: SITE_TYPES[plot.shop], npc: plot.faction }));
  const npcSites = presets.concat(landmarks.map((item) => ({ id: 'l-' + item.id, landmark: item.id,
    name: item.name, x: item.x, y: item.y, district: item.sector, type: item.kind === 'capital' ? 'city' : 'pass', npc: item.faction })));
  const districts = map.districts || [];
  const blockedPlots = new Set(map.presetPlots.concat(map.npcPlots).map((plot) => plot.pid));
  const plots = new Map(map.playerPlots.filter((plot) => !blockedPlots.has(plot.pid)).map((plot) => [plot.pid, parcel(plot)]));
  function travelTime(from, to, side) {
    if (demo) return 4500;
    const distance = Math.hypot(from.x - to.x, from.y - to.y);
    const controlsPass = [from, to].some((site) => site.type === 'pass' && site.owner === side);
    return Math.round((90_000 + 7500 * distance) * (controlsPass ? 0.75 : 1));
  }
  const own = (war, id) => Object.values(war.sites).filter((site) => site.owner === id);
  const storage = (war, id) => 600 + sum(own(war, id), 'storage');
  const siteAt = (war, id) => typeof id === 'string' && Object.hasOwn(war.sites, id) ? war.sites[id] : null;
  const armyAt = (war, id) => typeof id === 'string' && Object.hasOwn(war.armies, id) ? war.armies[id] : null;

  function newSite(spec, troops, owner, since) {
    return { ...spec, owner, since, wall: TYPES[spec.type].wall, troops, rows: defRows(), slots: null, training: null };
  }

  function initialSite(spec, start) {
    const strong = spec.type === 'city' ? 3 : spec.type === 'pass' ? 2 : 1;
    return newSite(spec, { spear: 5 * strong, cav: 2 * strong, arch: 3 * strong, siege: 0 }, null, start);
  }

  function fresh(start, history) {
    const sites = Object.fromEntries(npcSites.map((spec) => [spec.id, initialSite(spec, start)]));
    return { start, ends: start + WEEK, nextSupply: start + HOUR, layout: map.layout, sites, sides: {}, armies: {}, reports: [], receipts: [], history };
  }

  function newSide(chamber) {
    return { id: 'c-' + chamber.id, name: chamber.name, gold: 0, grain: 0, held: 0, hungry: false, merit: {}, captures: [] };
  }

  function seedPlaytest(war, now) {
    if (!testUserId) return false;
    const player = getDb().users?.find((user) => user.id === testUserId);
    const chamber = membership(player);
    if (!chamber || war.sides['c-' + chamber.id]) return false;
    const side = newSide(chamber);
    const open = [...plots.values()].filter((plot) => !war.sites['p-' + plot.pid]);
    const plot = open.filter((item) => item.district === 'guzhen' && item.area >= 2 && item.area <= 4).sort((a, b) =>
      Math.hypot(a.x - 62, a.y - 33) - Math.hypot(b.x - 62, b.y - 33))[0] ||
      open.filter((item) => item.district === 'guzhen' && item.area >= 2)[0] || open[0];
    side.gold = 4200;
    side.grain = plot ? 720 : 600;
    war.sides[side.id] = side;
    if (plot) {
      const id = 'p-' + plot.pid;
      war.sites[id] = newSite({ ...plot, id, name: chamber.name + '营地', type: 'camp', npc: null, built: true },
        { spear: 28, cav: 10, arch: 15, siege: 5 }, side.id, now);
    }
    return true;
  }

  function updateLayout(war) {
    if (!map.layout || war.layout === map.layout) return false;
    const npcIds = new Set(npcSites.map((s) => s.id));
    const validAnchor = (pid) => !Array.isArray(map.part) || map.part[pid] === pid;
    for (const site of Object.values(war.sites)) {
      const build = BUILD[site.type];
      if (build && Object.values(war.sides).some((side) => side.name + build.name === site.name)) site.built = true;
      if (!site.built && !npcIds.has(site.id)) {
        delete war.sites[site.id];
        continue;
      }
      if (site.built && site.pid != null && !validAnchor(site.pid)) {
        const replacement = [...plots.values()].filter((p) => !war.sites['p-' + p.pid])
          .sort((a, b) => Math.hypot(a.x - site.x, a.y - site.y) - Math.hypot(b.x - site.x, b.y - site.y))[0];
        delete war.sites[site.id];
        if (replacement) {
          const nextId = 'p-' + replacement.pid;
          war.sites[nextId] = { ...site, ...replacement, id: nextId };
        }
        continue;
      }
      const district = [...districts].sort((a, b) => Math.hypot(a.x - site.x, a.y - site.y) -
        Math.hypot(b.x - site.x, b.y - site.y))[0];
      site.district ||= district?.id;
    }
    for (const spec of npcSites) {
      const site = war.sites[spec.id];
      if (!site) war.sites[spec.id] = initialSite(spec, war.start);
      else if (!site.built) {
        const { npc, ...details } = spec;
        Object.assign(site, details);
        if (site.npc && !site.owner && npc) site.npc = npc;
        site.wall = Math.min(site.wall, TYPES[site.type].wall);
      }
    }
    war.layout = map.layout;
    return true;
  }

  function score(war, at) {
    return Object.values(war.sides).map((side) => {
      const holding = own(war, side.id).reduce((n, site) => n + (at - site.since) * TYPES[site.type === 'mine' ? 'outpost' : site.type].weight, 0);
      const merits = Object.values(side.merit).reduce((a, b) => a + b, 0);
      return { id: side.id, name: side.name, points: Math.floor((side.held + holding) / 60_000) + merits,
        holdings: Math.floor((side.held + holding) / 60_000), contribution: merits };
    }).sort((a, b) => b.points - a.points || b.holdings - a.holdings || a.id.localeCompare(b.id));
  }

  function mark(side, uid, points) {
    side.merit[uid] = (side.merit[uid] || 0) + points;
  }

  function returnArmy(war, army, from, at) {
    const home = siteAt(war, army.from);
    const base = home?.owner === army.side ? home : own(war, army.side)
      .filter((site) => TYPES[site.type].cap)
      .sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
    if (!base || !total(army.troops)) {
      delete war.armies[army.id];
      return;
    }
    army.from = from.id;
    army.to = base.id;
    army.status = 'returning';
    army.departed = at;
    army.at = at + travelTime(from, base, army.side);
  }

  function supply(war) {
    for (const side of Object.values(war.sides)) {
      const sites = own(war, side.id);
      const capacity = storage(war, side.id);
      const produced = Math.min(sum(sites, 'grain'), Math.max(0, capacity - side.grain));
      side.grain += produced;
      const groups = sites.concat(Object.values(war.armies).filter((army) => army.side === side.id));
      const demand = Math.ceil(groups.reduce((n, group) => n + total(group.troops), 0) / 12);
      side.hungry = side.grain < demand;
      side.grain = Math.max(0, side.grain - demand);
      if (!side.hungry) continue;
      for (const group of groups) {
        for (const kind of KINDS) group.troops[kind] -= Math.ceil(group.troops[kind] * 0.05);
        if (group.status && !total(group.troops)) delete war.armies[group.id];
      }
    }
  }

  function advance(war, limit) {
    let changed = false;
    for (;;) {
      const sites = Object.values(war.sites);
      const armies = Object.values(war.armies);
      const at = Math.min(war.nextSupply, ...sites.map((site) => site.training?.at ?? Infinity), ...armies.map((army) => army.at));
      if (at > limit) return changed;
      changed = true;
      for (const site of sites) {
        if (site.training?.at !== at) continue;
        addTo(site.troops, site.training.troops);
        site.training = null;
      }
      for (const army of armies) {
        if (army.at !== at) continue;
        const target = siteAt(war, army.to);
        if (army.status === 'marching' && target.owner !== army.side) {
          army.status = 'ready';
          army.at = at + 12 * HOUR;
        } else if (['marching', 'transferring', 'returning'].includes(army.status) && target.owner === army.side) {
          addTo(target.troops, army.troops);
          delete war.armies[army.id];
        } else {
          returnArmy(war, army, target, at);
        }
      }
      if (war.nextSupply === at) {
        supply(war);
        war.nextSupply += HOUR;
      }
    }
  }

  function tick(now = clock()) {
    const db = getDb();
    const start = seasonAt(now);
    const old = db.warV3;
    if (old && old.start === start) {
      let migrated = false;
      for (const site of Object.values(old.sites)) {
        if (site.type !== 'mine') continue;
        site.type = 'outpost';
        migrated = true;
      }
      for (const side of Object.values(old.sides)) {
        if (!Object.hasOwn(side, 'ore')) continue;
        delete side.ore;
        migrated = true;
      }
      const mapped = updateLayout(old);
      const progressed = advance(old, now);
      return seedPlaytest(old, now) || progressed || mapped || migrated;
    }
    if (old && old.start > start) return false;
    const history = old ? [{ start: old.start, ended: old.ends, ranking: score(old, old.ends) }, ...old.history] : [];
    db.warV3 = fresh(start, history);
    db.warV3.nextSupply = start + (Math.floor((now - start) / HOUR) + 1) * HOUR;
    seedPlaytest(db.warV3, now);
    return true;
  }

  function settle(now) {
    if (tick(now)) save();
    return getDb().warV3;
  }

  function membership(me) {
    return me && (getDb().chambers || []).find((chamber) => chamber.id === me.chamber && chamber.members.includes(me.id));
  }

  function view(me, war, now) {
    const chamber = membership(me);
    const side = chamber && war.sides['c-' + chamber.id];
    return {
      start: war.start, ends: war.ends, now, demo, playtest: !!testUserId, districts,
      rules: { types: TYPES, units: UNITS, foodCost, build: BUILD, grid: GRID, envTags: ENV_TAGS },
      sites: Object.values(war.sites).map((site) => {
        const item = publicSite(site);
        if (site.owner === side?.id) {
          item.rows = site.rows;
          item.slots = reconcileSlots(site.slots, site.troops, site.rows, defenseRows(site));
        } else {
          item.training = null;
        }
        return item;
      }),
      plots: [...plots.values()], sides: Object.values(war.sides).map(({ id, name }) => ({ id, name })),
      armies: side ? Object.values(war.armies).filter((army) => army.side === side.id ||
        siteAt(war, army.to)?.owner === side.id && ['marching', 'ready'].includes(army.status))
        .map((army) => {
          const { seed, uid, ...order } = army;
          return { ...order, canOrder: army.side === side.id && uid === me.id };
        }) : [],
      reports: side ? war.reports.filter((report) => report.attacker === side.id || report.defender === side.id) : [],
      ranking: score(war, Math.min(now, war.ends)), history: war.history,
      me: me ? { name: me.name, gold: me.gold || 0, chamber: chamber?.name ?? null, leader: chamber?.leader === me.id,
        crops: Object.entries(crops).filter(([id, crop]) => crop.food && me.bag?.[id] > 0)
          .map(([id, crop]) => ({ id, name: crop.name, food: crop.food, quantity: me.bag[id] })),
        side: side ? { id: side.id, gold: side.gold, grain: side.grain,
          hungry: side.hungry, storage: storage(war, side.id), merit: side.merit[me.id] || 0 } : null } : null
    };
  }

  function counts(input) {
    if (!input || Array.isArray(input) || typeof input !== 'object') return null;
    if (Object.keys(input).some((kind) => !KINDS.includes(kind) || !Number.isSafeInteger(input[kind]) ||
      input[kind] < 0 || input[kind] > 180)) return null;
    const troops = addTo(zero(), input);
    return total(troops) > 0 && total(troops) <= 180 ? troops : null;
  }

  function formation(input, rowCount = GRID.rows) {
    return input && KINDS.every((kind) => validRow(input[kind], rowCount))
      ? Object.fromEntries(KINDS.map((kind) => [kind, input[kind]])) : null;
  }

  function validateSlots(input, troops, rowCount = GRID.rows) {
    if (!Array.isArray(input) || input.length > rowCount * GRID.cols) return null;
    const sum = zero();
    const seen = new Set();
    const clean = [];
    for (const item of input) {
      if (!item || typeof item !== 'object' || !KINDS.includes(item.kind)) return null;
      if (!Number.isSafeInteger(item.count) || item.count <= 0) return null;
      if (!validCell(item.row, item.col, rowCount)) return null;
      const cellKey = item.row + ':' + item.col;
      if (seen.has(cellKey)) return null;
      seen.add(cellKey);
      sum[item.kind] += item.count;
      clean.push({ kind: item.kind, count: item.count, row: item.row, col: item.col });
    }
    if (!KINDS.every((kind) => sum[kind] === (troops[kind] || 0))) return null;
    return clean;
  }

  function rowsFromSlots(slots, fallback) {
    const out = { ...defRows(), ...fallback };
    for (const kind of KINDS) {
      const list = slots.filter((s) => s.kind === kind);
      if (!list.length) continue;
      let weighted = 0, cnt = 0;
      for (const s of list) { weighted += s.row * s.count; cnt += s.count; }
      out[kind] = Math.round(weighted / Math.max(1, cnt));
    }
    return out;
  }

  function reconcileSlots(slots, troops, rows, rowCount) {
    const regroup = () => groupSlots(troops, { rows, rowCount });
    if (!Array.isArray(slots) || !slots.length) return regroup();
    const valid = slots.filter((s) => s && KINDS.includes(s.kind) && s.count > 0 &&
      validCell(s.row, s.col, rowCount));
    const out = [];
    for (const kind of KINDS) {
      const target = troops[kind] || 0;
      if (!target) continue;
      const positions = valid.filter((s) => s.kind === kind);
      if (!positions.length) continue;
      const oldTotal = positions.reduce((n, s) => n + s.count, 0);
      let cumulative = 0, assigned = 0;
      for (const slot of positions) {
        cumulative += slot.count;
        const next = Math.round(target * cumulative / oldTotal);
        if (next > assigned) out.push({ ...slot, count: next - assigned });
        assigned = next;
      }
    }
    // 增援兵种先用空格。棋盘已满时重新编组，确保结算不丢兵。
    const used = new Set(out.map((s) => s.row + ':' + s.col));
    const free = Array.from({ length: rowCount * GRID.cols }, (_, i) => ({
      row: Math.floor(i / GRID.cols), col: i % GRID.cols
    })).filter((s) => !used.has(s.row + ':' + s.col));
    for (const kind of KINDS) {
      if (!troops[kind] || out.some((s) => s.kind === kind)) continue;
      const cell = free.shift();
      if (!cell) return regroup();
      out.push({ ...cell, kind, count: troops[kind] });
    }
    return validateSlots(out, troops, rowCount) || regroup();
  }

  function settleBattle(war, side, army, target, rows, now, me, slots) {
    const defender = war.sides[target.owner];
    const aSlots = slots || groupSlots(army.troops, { rows });
    const dSlots = reconcileSlots(target.slots, target.troops, target.rows, defenseRows(target));
    const battleMode = battleModeFor(target.type);
    const inputs = {
      a: { troops: army.troops, rows, slots: aSlots, hungry: side.hungry },
      d: { troops: target.troops, rows: target.rows, slots: dSlots, wall: target.wall,
        mode: battleMode, def: target.type === 'pass' ? 0.85 : 1, hungry: !!defender?.hungry }
    };
    const result = battle(inputs.a, inputs.d, army.seed);
    const report = structuredClone({ id: army.id, at: now, target: target.name, type: target.type, battleMode, attacker: side.id,
      defender: defender?.id ?? null, seed: army.seed, inputs, ...result });
    army.troops = result.left.a;
    target.troops = result.left.d;
    target.wall = result.wallLeft;
    if (result.win === 'a') {
      if (defender) {
        defender.held += (now - target.since) * TYPES[target.type].weight;
        const retreat = { id: randomUUID(), side: defender.id, troops: target.troops };
        target.owner = null;
        returnArmy(war, retreat, target, now);
        if (retreat.status) war.armies[retreat.id] = retreat;
      }
      target.owner = side.id;
      if (defender) defender.grain = Math.min(defender.grain, storage(war, defender.id));
      target.npc = null;
      target.since = now;
      target.troops = zero();
      target.rows = defRows();
      target.slots = null;
      target.training = null;
      army.status = 'victory';
      army.at = now + 12 * HOUR;
      if (!side.captures.includes(target.id)) {
        side.captures.push(target.id);
        mark(side, me.id, 10 * TYPES[target.type].weight);
      }
    } else {
      target.slots = reconcileSlots(dSlots, target.troops, target.rows, defenseRows(target));
      returnArmy(war, army, target, now);
    }
    war.reports.unshift(report);
    war.reports.length = Math.min(war.reports.length, 100);
  }

  function command(me, body, now = clock()) {
    if (!me || !me.claimed || me.tourist || !body) return { error: '请先登录居民账号', status: 401 };
    const war = settle(now);
    if (body.season !== war.start) return { error: '赛季已轮换，请先刷新战况', status: 409 };
    const retryable = typeof body.requestId === 'string' && /^[a-z0-9]{8,32}$/.test(body.requestId);
    const receipts = war.receipts || (war.receipts = []);
    const receipt = retryable && me.id + ':' + body.requestId;
    if (receipt && receipts.includes(receipt)) {
      save();
      return view(me, war, now);
    }
    const chamber = membership(me);
    const fail = (error) => ({ error, status: 400 });
    if (!chamber) return fail('请先加入经济地图的商会');
    const id = 'c-' + chamber.id;
    const side = war.sides[id];
    const target = siteAt(war, body.site);
    const isMine = target?.owner === id;
    const amount = body.amount;
    switch (body.action) {
      case 'join':
        if (chamber.leader !== me.id || side) return fail('仅会长可为尚未参战的商会报名');
        war.sides[id] = newSide(chamber);
        break;
      case 'gold':
        if (!side || !Number.isSafeInteger(amount) || amount <= 0 || amount > (me.gold || 0)) return fail('商会未报名或金币数量无效');
        me.gold -= amount;
        side.gold += amount;
        book(me, 'out', 'warV3', amount, '商会战争捐献');
        break;
      case 'grain': {
        const crop = typeof body.crop === 'string' && Object.hasOwn(crops, body.crop) && crops[body.crop];
        if (!side || !crop?.food || !Number.isSafeInteger(amount) || amount <= 0 ||
          amount > (me.bag?.[body.crop] || 0) || side.grain + amount * crop.food > storage(war, id)) {
          return fail('作物库存不足、数量无效或军粮超过储粮上限');
        }
        me.bag[body.crop] -= amount;
        if (!me.bag[body.crop]) delete me.bag[body.crop];
        side.grain += amount * crop.food;
        break;
      }
      case 'build': {
        const plot = plots.get(body.pid);
        const place = 'p-' + body.pid;
        const type = body.type ?? 'camp';
        const rule = typeof type === 'string' && Object.hasOwn(BUILD, type) && BUILD[type];
        if (!side || !plot || siteAt(war, place) || !rule) return fail('请在未占领的战争空地选择可建建筑');
        if ((plot.area || 1) < (rule.minArea || 1)) return fail(`${rule.name}需至少 ${rule.minArea} 格空地（当前 ${plot.area || 1} 格）`);
        const buildings = own(war, id);
        if (type !== 'camp' && !buildings.some((site) => TYPES[site.type].cap)) return fail('须先拥有一座营地或城池');
        if (side.gold < rule.gold) return fail(`建筑需要 ${rule.gold} 金币`);
        side.gold -= rule.gold;
        war.sites[place] = newSite({ ...plot, id: place, name: chamber.name + rule.name, type, npc: null, built: true }, zero(), id, now);
        break;
      }
      case 'recruit': {
        const troops = counts(body.troops);
        if (!side || !isMine || !TYPES[target.type].cap) return fail('此据点不可募兵');
        if (!troops) return fail('请输入有效兵数');
        const rule = TYPES[target.type];
        const gold = KINDS.reduce((n, kind) => n + UNITS[kind].cost * troops[kind], 0);
        const grain = KINDS.reduce((n, kind) => n + foodCost[kind] * troops[kind], 0);
        if (target.training) return fail('已有部队在训练');
        if (total(target.troops) + total(troops) > rule.cap) return fail('驻军已达容量上限');
        if (gold > side.gold) return fail('战金不足');
        if (grain > side.grain) return fail('军粮不足');
        side.gold -= gold;
        side.grain -= grain;
        target.training = { troops, at: now + (demo ? 3000 : rule.train * total(troops)) };
        break;
      }
      case 'march':
      case 'transfer': {
        const from = siteAt(war, body.from);
        const troops = counts(body.troops);
        const friendly = body.action === 'transfer';
        if (!side || !from || from.owner !== id || !target || target === from || friendly !== isMine || !troops ||
          KINDS.some((kind) => troops[kind] > from.troops[kind])) return fail('出发地、目的地或兵力无效');
        if (Object.values(war.armies).some((army) => army.side === id && army.uid === me.id)) return fail('每位成员同时只能指挥一支部队');
        addTo(from.troops, troops, -1);
        const key = randomUUID();
        const instant = demo && !friendly && Boolean(body.instant);
        war.armies[key] = {
          id: key, side: id, uid: me.id, from: from.id, to: target.id, troops,
          status: instant ? 'ready' : friendly ? 'transferring' : 'marching',
          departed: now,
          at: instant ? now + 12 * HOUR : now + travelTime(from, target, id),
          seed: makeSeed()
        };
        break;
      }
      case 'defend': {
        if (!isMine) return fail('只能调整己方建筑的守备阵型');
        if (body.slots !== undefined) {
          const validSlots = validateSlots(body.slots, target.troops, defenseRows(target));
          if (!validSlots) return fail('守备阵位与兵力不符或格位重复');
          target.slots = validSlots;
          target.rows = rowsFromSlots(validSlots, target.rows);
        } else {
          const rows = formation(body.rows, defenseRows(target));
          if (!rows) return fail('守备阵型无效');
          target.rows = rows;
          target.slots = groupSlots(target.troops, { rows, rowCount: defenseRows(target) });
        }
        break;
      }
      case 'repair': {
        if (!side || !isMine || target.wall >= TYPES[target.type].wall || side.gold < 40) return fail('修缮需要受损建筑和 40 金币');
        target.wall = Math.min(TYPES[target.type].wall, target.wall + 30);
        side.gold -= 40;
        break;
      }
      case 'fight':
      case 'station':
      case 'withdraw': {
        const army = armyAt(war, body.army);
        if (!side || !army || army.uid !== me.id || army.side !== id || !['ready', 'victory'].includes(army.status)) {
          return fail('部队尚未到达，或你无权指挥这支部队');
        }
        const site = siteAt(war, army.to);
        if (body.action === 'fight') {
          if (army.status !== 'ready' || site.owner === id) return fail('目标已易主或部队尚未待战');
          let rows, slots = null;
          if (body.slots !== undefined) {
            slots = validateSlots(body.slots, army.troops);
            if (!slots) return fail('出征阵位与兵力不符或格位重复');
            rows = rowsFromSlots(slots, defRows());
          } else {
            rows = formation(body.rows);
            if (!rows) return fail('布阵无效');
          }
          settleBattle(war, side, army, site, rows, now, me, slots);
        } else if (body.action === 'station') {
          if (site.owner !== id) return fail('只能进驻己方建筑');
          addTo(site.troops, army.troops);
          delete war.armies[army.id];
        } else {
          returnArmy(war, army, site, now);
        }
        break;
      }
      default:
        return fail('无效的战争指令');
    }
    if (receipt) {
      receipts.push(receipt);
      if (receipts.length > 3000) receipts.shift();
    }
    save();
    return view(me, war, now);
  }

  return { command, tick, state(me, now = clock()) { return view(me, settle(now), now); } };
};
