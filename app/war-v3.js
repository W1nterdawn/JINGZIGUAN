'use strict';

const { randomInt, randomUUID } = require('node:crypto');
const fs = require('fs');
const path = require('node:path');
const createRoads = require('./war-v3-roads');
const { battle, UNITS, KINDS, GRID, ENV_TAGS, zero, total, addTo, marchPace, defRows, groupSlots, gridRows, validRow, validCell } = require('./war-v3-battle');

const HOUR = 3600000;
const WEEK = 168 * HOUR;
const MONDAY = Date.UTC(1970, 0, 4, 16);
const CAMP_COST = 220;
const SEASON_REWARD = 500_000;
const TRAIN_BASE = 10_000;
const NPC_CYCLE = 2 * HOUR;
const NPC_FACTIONS = {
  qinchuan: { name: '秦川商会', district: 'hexi' },
  chushui: { name: '楚水商会', district: 'guzhen' },
  shangluo: { name: '商洛盟', district: 'hedong' }
};
const SHORT_MARCH = 40;
const OCCUPATION_WAIT = 2 * HOUR;
const MAX_RALLY_SOURCES = 12;
const BUILD = {
  camp: { name: '营地', gold: CAMP_COST, model: 'camp', minArea: 2 },
  granary: { name: '粮仓', gold: 180, model: 'granary', minArea: 1 },
  outpost: { name: '哨塔', gold: 140, model: 'watchtower', minArea: 1 },
  fort: { name: '要塞', gold: 340, model: 'fort', minArea: 4 },
  city: { name: '城池', gold: 600, model: 'city', minArea: 9 }
};
const TYPES = {
  camp: { name: '营地', weight: 1, wall: 50, cap: 75, train: 4000, control: 7, storage: 1_000 },
  city: { name: '城池', weight: 3, wall: 240, breachLimit: 84, cap: 160, train: 2500, control: 12, storage: 1_600 },
  fort: { name: '要塞', weight: 2, wall: 145, breachLimit: 61, cap: 110, train: 3500, control: 9, sight: 9 },
  pass: { name: '关隘', weight: 2, wall: 180, breachLimit: 72, cap: 100, control: 9 },
  farm: { name: '农庄', weight: 1, wall: 0, cap: 24, grain: 48 },
  granary: { name: '粮仓', weight: 1, wall: 0, cap: 24, storage: 2_400 },
  outpost: { name: '据点', weight: 1, wall: 30, cap: 35, control: 6, sight: 6 },
  market: { name: '商坊', weight: 0, wall: 0, cap: 30, gold: 12 },
  hamlet: { name: '民居', weight: 0, wall: 0, cap: 16, grain: 12 },
  guild: { name: '地标', weight: 0, wall: 0, cap: 24, gold: 16 }
};
const MAX_GARRISON = Math.max(...Object.values(TYPES).map((type) => type.cap));
const OLD_WALLS = { city: 125, fort: 85, pass: 105 };
const SITE_TYPES = {
  camp: 'camp', village: 'farm', granary: 'granary', workshop: 'outpost',
  watchtower: 'outpost', outpost: 'outpost', bastion: 'outpost', waterfort: 'outpost',
  fort: 'fort', muster: 'outpost', relay: 'outpost', hamlet: 'farm', courtyard: 'outpost', shop: 'outpost'
};
const grainValue = (crop) => typeof crop?.sell === 'number' && crop.sell > 0
  ? Math.max(1, Math.round(5 * Math.sqrt(crop.sell))) : Math.max(0, crop?.food || 0);
const queued = (site) => (site.training ? total(site.training.troops) : 0) +
  (site.trainingQueue || []).reduce((sum, job) => sum + total(job.troops), 0);
// 旧档的 site.troops 继续守备，可调驻军独立保存。
const stationed = (site) => total(site.troops) + total(site.reserve);
const addReserve = (site, troops) => addTo(site.reserve ||= zero(), troops);
const foodCost = { spear: 5, cav: 8, arch: 5, siege: 10 };
const troopCosts = (troops) => ({
  gold: KINDS.reduce((n, kind) => n + UNITS[kind].cost * troops[kind], 0),
  grain: KINDS.reduce((n, kind) => n + foodCost[kind] * troops[kind], 0)
});
const armyUpkeep = (count) => Math.ceil(count / 12);
const repairFor = (site) => {
  const points = Math.max(0, TYPES[site.type].wall - site.wall);
  return { points, gold: Math.ceil(points * 40 / 30) };
};
const battleModeFor = (type) => ['city', 'pass', 'fort'].includes(type) ? 'siege' : 'camp';
const defenseRows = (site) => gridRows('d', battleModeFor(site.type));
const seasonAt = (now) => MONDAY + Math.floor((now - MONDAY) / WEEK) * WEEK;
const sum = (sites, key) => sites.reduce((n, site) => n + (TYPES[site.type][key] || 0), 0);
const publicSite = ({ id, name, type, x, y, pid, landmark, district, neighborhood, built, owner, npc, wall, troops, training, secondary }) =>
  ({ id, name, type, x, y, pid, landmark, district, neighborhood, built, owner, npc, wall, troops, training, secondary });
const fieldArmy = (army) => ['marching', 'ready', 'victory'].includes(army.status);
const arrivalArmy = (army) => ['transferring', 'returning'].includes(army.status);

function troopPortion(troops, limit) {
  const size = total(troops);
  if (limit >= size) return { ...troops };
  let prefix = 0, selected = 0;
  const portion = zero();
  for (const kind of KINDS) {
    prefix += troops[kind] || 0;
    const next = Math.round(prefix * Math.max(0, limit) / size);
    portion[kind] = next - selected;
    selected = next;
  }
  return portion;
}

function npcTroops(type, count) {
  const weights = type === 'camp' ? { spear: 500, cav: 220, arch: 250, siege: 30 }
    : ['city', 'fort', 'pass'].includes(type) ? { spear: 500, cav: 100, arch: 350, siege: 50 }
      : { spear: 650, cav: 0, arch: 350, siege: 0 };
  return troopPortion(weights, count);
}

function legacyNpcTroops(site) {
  const strong = site.type === 'city' ? 3 : site.type === 'pass' ? 2 : 1;
  return site.secondary ? { spear: 2, cav: 0, arch: 1, siege: 0 }
    : { spear: 5 * strong, cav: 2 * strong, arch: 3 * strong, siege: 0 };
}

function readMap() {
  const file = fs.readFileSync(path.join(__dirname, 'public', 'war-v3', 'war-base-map.js'), 'utf8');
  const marker = 'window.WAR_BASE_MAP = ';
  return JSON.parse(file.slice(file.indexOf(marker) + marker.length).trim().replace(/;$/, ''));
}

module.exports = function createWar({ getDb, save, book, crops, demo = false, testUserId = null, lab = false, map = readMap(),
  clock = Date.now, makeSeed = () => randomInt(0x100000000) }) {
  function parcel(plot) {
    const pw = plot.pw || 1, ph = plot.ph || 1;
    const area = plot.area != null ? plot.area : 9;
    return {
      pid: plot.pid,
      x: plot.ax ?? plot.pid % map.w,
      y: plot.ay ?? Math.floor(plot.pid / map.w),
      pw, ph, area,
      city: plot.city != null ? !!plot.city : area >= BUILD.city.minArea,
      district: plot.district,
      neighborhood: plot.neighborhood
    };
  }

  const landmarks = map.landmarks.filter((item) => item.kind === 'capital' || item.kind === 'pass');
  const presets = map.presetPlots.map((plot) => ({ ...parcel(plot), id: 'p-' + plot.pid, name: plot.name,
    type: SITE_TYPES[plot.shop], npc: plot.faction }));
  const primarySites = presets.concat(landmarks.map((item) => ({ id: 'l-' + item.id, landmark: item.id,
    name: item.name, x: item.x, y: item.y, pw: item.w, ph: item.h, district: item.sector, type: item.kind === 'capital' ? 'city' : 'pass', npc: item.faction })));
  const primaryIds = new Set(primarySites.map((site) => site.id));
  const secondarySites = (map.npcPlots || []).map((plot) => ({
    ...parcel(plot), id: 'p-' + plot.pid, name: plot.name,
    type: plot.warRole || (plot.shop === 'streetfront' ? 'market' : 'hamlet'), npc: plot.faction, secondary: true
  })).concat(map.landmarks.filter((item) => !primaryIds.has('l-' + item.id)).map((item) => ({
    id: 'l-' + item.id, landmark: item.id, name: item.name, x: item.x, y: item.y,
    district: item.sector, npc: item.faction, secondary: true, type: item.kind === 'market' ? 'market' : 'guild'
  }))).filter((site) => !primaryIds.has(site.id));
  const npcSites = primarySites.concat(secondarySites);
  const roadNetwork = createRoads(map);
  const districts = map.districts || [];
  const blockedPlots = new Set(map.presetPlots.concat(map.npcPlots).map((plot) => plot.pid));
  const plots = new Map(map.playerPlots.filter((plot) => !blockedPlots.has(plot.pid)).map((plot) => [plot.pid, parcel(plot)]));
  const marchBase = (distance) => demo ? 4500 : Math.round(12_000 + 1400 * distance);
  const marchExtra = (distance) => demo ? 0 : 1050 * Math.max(0, distance - SHORT_MARCH) ** 1.2;
  const travelTime = (route, troops) => route.baseTime + Math.round(route.extraTime / marchPace(troops));
  const checkpoints = new Map(landmarks.filter(l => l.checkpoint).map(l => ['l-' + l.id, l.checkpoint]));
  function blockade(war, from, to, side, path) {
    const hostile = Object.values(war.sites).filter((site) =>
      ['city', 'pass'].includes(site.type) && site.id !== from.id && site.id !== to.id && site.owner !== side);
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i], [ax, ay] = path[Math.max(0, i - 1)];
      const gate = hostile.find((site) => {
        const checkpoint = checkpoints.get(site.id);
        if (checkpoint) {
          // March paths use cell indices. The rendered gate uses cell-edge coordinates.
          const gx = checkpoint.x - 0.5, gy = checkpoint.y - 0.5;
          const dx = x - ax, dy = y - ay;
          const t = Math.max(0, Math.min(1, ((gx-ax)*dx + (gy-ay)*dy)/(dx*dx + dy*dy || 1)));
          return Math.hypot(ax + dx*t - gx, ay + dy*t - gy) <= 1.05;
        }
        return Math.hypot(x - (site.x + ((site.pw || 1) - 1) / 2), y - (site.y + ((site.ph || 1) - 1) / 2)) <=
        2 + Math.max(site.pw || 1, site.ph || 1) / 2;
      });
      if (gate) return gate;
    }
    return null;
  }
  function marchRoutes(war, from, to, side) {
    if (from.id === to.id && from.x === to.x && from.y === to.y) {
      return [{ id: '0', distance: 0, path: [[to.x, to.y]], baseTime: 0, extraTime: 0, time: 0, blocked: null, grainPerSoldier: [0, 0] }];
    }
    const holdings = own(war, side);
    return roadNetwork.options(from, to).map((route) => {
      const guard = blockade(war, from, to, side, route.path);
      let foreign = 0;
      if (!demo) {
        for (let i = 1; i < route.path.length; i++) {
          const [ax, ay] = route.path[i - 1], [bx, by] = route.path[i];
          const x = (ax + bx) / 2, y = (ay + by) / 2;
          if (!holdings.some((site) => Math.hypot(x - site.x, y - site.y) <= (TYPES[site.type].control || 3))) {
            foreign += Math.hypot(ax - bx, ay - by);
          }
        }
      }
      const baseTime = marchBase(route.distance), extraTime = marchExtra(route.distance);
      const grainRate = foreign * 0.04;
      return { ...route, baseTime, extraTime, time: baseTime + Math.round(extraTime),
        blocked: guard ? { id: guard.id, name: guard.name } : null,
        grainPerSoldier: [grainRate, grainRate] };
    });
  }
  const own = (war, id) => Object.values(war.sites).filter((site) => site.owner === id);
  const storage = (war, id) => 600 + sum(own(war, id), 'storage');
  const siteAt = (war, id) => typeof id === 'string' && Object.hasOwn(war.sites, id) ? war.sites[id] : null;
  const armyAt = (war, id) => typeof id === 'string' && Object.hasOwn(war.armies, id) ? war.armies[id] : null;
  const chamberFor = (id) => getDb().chambers?.find((c) => 'c-' + c.id === id);
  const currentController = (side, uid) => {
    const chamber = chamberFor(side);
    return chamber?.members.includes(uid) ? uid : chamber?.leader;
  };
  const controllerOf = (site) => currentController(site.owner, site.controller);
  const commanderOf = (army) => currentController(army.side, army.uid);
  const canAttack = (site, side, uid) => site.owner !== side || (controllerOf(site) && controllerOf(site) !== uid);
  function reservations(war, except) {
    const sites = new Map();
    for (const army of Object.values(war.armies)) {
      if (army.id === except) continue;
      const arriving = arrivalArmy(army);
      const id = arriving ? army.to : (army.home || army.from);
      if ((!arriving && !fieldArmy(army)) || siteAt(war, id)?.owner !== army.side) continue;
      const booked = sites.get(id) || { inbound: 0, deployed: 0 };
      booked[arriving ? 'inbound' : 'deployed'] += total(army.troops);
      sites.set(id, booked);
    }
    return sites;
  }
  function troopSpace(site, reserved) {
    const cap = TYPES[site.type].cap;
    const { inbound = 0, deployed = 0 } = reserved.get(site.id) || {};
    const training = queued(site);
    const used = stationed(site) + training + inbound + deployed;
    return { cap, training, inbound, deployed, free: Math.max(0, cap - used), over: Math.max(0, used - cap) };
  }
  function sideTroopSpace(war, id) {
    const sites = own(war, id);
    const cap = sum(sites, 'cap');
    let used = sites.reduce((n, site) => n + stationed(site) + queued(site), 0);
    for (const army of Object.values(war.armies)) if (army.side === id) used += total(army.troops);
    return { cap, used, free: Math.max(0, cap - used) };
  }
  function personalGold(side, uid) {
    if (!side.balances) return chamberFor(side.id)?.leader === uid ? side.gold : 0;
    return side.balances[uid] || 0;
  }
  function changeGold(side, uid, amount) {
    if (!side.balances) {
      const leader = chamberFor(side.id)?.leader || uid;
      side.balances = { [leader]: side.gold };
    }
    side.balances[uid] = (side.balances[uid] || 0) + amount;
    side.gold += amount;
  }
  function grainAt(war, site) {
    const side = war.sides[site.owner];
    return side ? Math.floor(side.grain * (TYPES[site.type].storage || 0) / storage(war, side.id)) : 0;
  }

  function newSite(spec, troops, owner, since) {
    return { ...spec, owner, since, wall: TYPES[spec.type].wall, troops, rows: defRows(), slots: null, training: null };
  }

  function initialSite(spec, start) {
    return newSite(spec, npcTroops(spec.type, TYPES[spec.type].cap), null, start);
  }

  function fresh(start, history) {
    const sites = Object.fromEntries(npcSites.map((spec) => [spec.id, initialSite(spec, start)]));
    return { start, ends: start + WEEK, nextSupply: start + HOUR, layout: map.layout, fortificationRules: 2, npcCapacityRules: 1,
      sites, sides: {}, armies: {}, reports: [], receipts: [], history };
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
      const camp = newSite({ ...plot, id, name: chamber.name + '营地', type: 'camp', npc: null, built: true },
        { spear: 12, cav: 0, arch: 6, siege: 0 }, side.id, now);
      addReserve(camp, { spear: 16, cav: 10, arch: 9, siege: 5 });
      war.sites[id] = camp;
    }
    if (lab && demo) {
      const city = war.sites['l-jzg_city'];
      if (city) {
        city.owner = side.id;
        city.npc = null;
        city.controller = player.id;
        city.troops = { spear: 18, arch: 12, cav: 6, siege: 2 };
        city.reserve = zero();
        city.wall = 165;
        city.slots = null;
        city.training = null;
        delete city.trainingQueue;
      }
      for (const [district, x, y] of [['guzhen', 56, 21], ['guzhen', 80, 46], ['hexi', 34, 20], ['hedong', 106, 80]]) {
        const land = open.filter((item) => item.district === district && item.area >= 2 && !war.sites['p-' + item.pid])
          .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
        if (!land) continue;
        const id = 'p-' + land.pid;
        war.sites[id] = newSite({ ...land, id, name: (land.neighborhood || '试玩') + '集结营地', type: 'camp',
          npc: null, built: true, controller: player.id }, { spear: 8, arch: 4, cav: 0, siege: 0 }, side.id, now);
        addReserve(war.sites[id], { spear: 12, arch: 8, cav: 6, siege: 2 });
      }
      side.gold = 25000;
      side.grain = Math.min(4800, storage(war, side.id));
    }
    return true;
  }

  function relocateBattlefield(war, now) {
    const previous = war.sites;
    const activeSites = new Set(Object.values(war.armies).flatMap(army => [army.from, army.to, army.home]));
    const moved = new Map();
    const displaced = [];
    war.sites = {};
    const prior = Object.values(previous);
    const nearby = (a, b, from) => Number(b.district === from.district) - Number(a.district === from.district) ||
      Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y);
    const built = prior.filter(site => site.built).sort((a, b) => Number(Boolean(b.owner)) - Number(Boolean(a.owner)) ||
      (BUILD[b.type]?.minArea || 1) - (BUILD[a.type]?.minArea || 1));
    const verge = new Set(map.streetVerges || []);
    function replanned(site) {
      if (!site.owner || site.pid == null || map.layout !== 'districts-14') return false;
      for (let y = site.y; y < site.y + (site.ph || 1); y++) for (let x = site.x; x < site.x + (site.pw || 1); x++) {
        const cell = y * map.w + x;
        if (verge.has(cell) || map.fronts[map.part[cell]] != null) return true;
      }
      // All existing non-landmark NPC holdings were surveyed street properties.
      return !site.built;
    }
    const freePlots = new Map(plots);
    const placeBuilt = (site, plot) => {
      const id = 'p-' + plot.pid;
      war.sites[id] = { ...site, ...plot, id };
      freePlots.delete(plot.pid);
      moved.set(site.id, id);
    };
    // Keep valid existing anchors before searching for replacements elsewhere.
    for (const site of built) {
      const plot = freePlots.get(site.pid);
      const minArea = site.type === 'city' ? 6 : BUILD[site.type]?.minArea || 1;
      if (plot?.area >= minArea && (!replanned(site) || (plot.pw === site.pw && plot.ph === site.ph))) placeBuilt(site, plot);
    }
    for (const site of built) {
      if (moved.has(site.id)) continue;
      const minArea = BUILD[site.type]?.minArea || 1;
      if (replanned(site)) { displaced.push(site); continue; }
      const available = [...freePlots.values()].sort((a, b) => nearby(a, b, site));
      const plot = available.find(plot => plot.area >= minArea) ||
        (site.type === 'city' && available.find(plot => plot.area >= 6));
      if (plot) placeBuilt(site, plot);
      else displaced.push(site);
    }
    const pending = new Set(npcSites);
    // Match named forts and landmarks before using nearby equivalent sites.
    const established = prior.filter(site => !site.built).sort((a, b) => Number(Boolean(b.owner)) - Number(Boolean(a.owner)));
    for (const matchName of [true, false]) for (const site of established) {
      if (moved.has(site.id) || (!matchName && !site.owner && !activeSites.has(site.id))) continue;
      const next = [...pending].filter(spec => (!replanned(site) || (spec.id === site.id && spec.name === site.name &&
        spec.pw === site.pw && spec.ph === site.ph)) && site.type === spec.type && (matchName
        ? (site.landmark ? site.landmark === spec.landmark : site.name === spec.name && !spec.landmark)
        : site.secondary === spec.secondary && !spec.landmark)).sort((a, b) => nearby(a, b, site))[0];
      if (!next) continue;
      pending.delete(next);
      const { npc, ...details } = next;
      war.sites[next.id] = { ...site, ...details, npc: site.owner ? null : npc };
      moved.set(site.id, next.id);
    }
    for (const spec of pending) war.sites[spec.id] = initialSite(spec, war.start);
    for (const site of established) if (site.owner && !moved.has(site.id)) displaced.push(site);
    for (const side of Object.values(war.sides)) side.captures = (side.captures || []).flatMap(id => moved.has(id) ? [moved.get(id)] : []);
    for (const army of Object.values(war.armies)) {
      const oldTarget = previous[army.to];
      for (const key of ['from', 'to', 'home']) {
        if (previous[army[key]]) army[key] = moved.get(army[key]);
      }
      const target = siteAt(war, army.to);
      if (!oldTarget || (target && oldTarget.x === target.x && oldTarget.y === target.y)) continue;
      const path = army.path || [];
      const progress = Math.max(0, Math.min(1, (now - army.departed) / Math.max(1, army.at - army.departed)));
      const [x, y] = path[Math.round((path.length - 1) * progress)] || army.anchor || [oldTarget.x, oldTarget.y];
      const origin = { id: army.from, x, y };
      if (!target) { returnArmy(war, army, origin, now); continue; }
      if (army.status === 'ready' || army.status === 'victory' || army.status === 'reserve') {
        army.anchor = [target.x, target.y];
        continue;
      }
      const route = marchRoutes(war, origin, target, army.side).find(candidate => !candidate.blocked);
      if (!route) { returnArmy(war, army, origin, now); continue; }
      Object.assign(army, { anchor: [x, y], path: route.path, distance: route.distance, departed: now,
        at: now + travelTime(route, army.troops) });
    }
    for (const site of displaced) {
      const side = war.sides[site.owner];
      if (!side) continue;
      const uid = controllerOf(site);
      if (replanned(site)) {
        // Personal donations exchange one coin for one war gold. Where a
        // captured holding has no build price use the basic outpost price.
        const value = (BUILD[site.type] || BUILD.outpost).gold;
        const owner = getDb().users?.find(user => user.id === uid);
        if (owner) {
          owner.gold = (owner.gold || 0) + value;
          book(owner, 'in', 'refund', value, site.name + '沿街拆迁');
        } else if (uid) changeGold(side, uid, value);
        else side.gold += value;
        (war.streetRefunds ||= []).push({ at: now, uid, site: site.id, name: site.name, gold: value, wallet: owner ? 'town' : 'war' });
        side.held += Math.max(0, now - site.since) * TYPES[site.type].weight;
      } else if (site.built && uid && BUILD[site.type]) changeGold(side, uid, BUILD[site.type].gold);
      const troops = addTo({ ...site.troops }, site.reserve);
      if (site.training) addTo(troops, site.training.troops);
      for (const job of site.trainingQueue || []) addTo(troops, job.troops);
      const home = own(war, side.id).sort((a, b) => nearby(a, b, site))[0];
      parkArmy(war, { id: randomUUID(), side: side.id, uid, home: home?.id, troops }, home || { x: site.x, y: site.y }, now);
    }
  }

  function updateLayout(war, now) {
    if (!map.layout || war.layout === map.layout) return false;
    if (map.fronts && Array.isArray(map.part)) {
      relocateBattlefield(war, now);
      war.layout = map.layout;
      return true;
    }
    const npcIds = new Set(npcSites.map((s) => s.id));
    const activeSites = new Set(Object.values(war.armies || {}).flatMap(army => [army.from, army.to, army.home]));
    const validAnchor = (pid) => !Array.isArray(map.part) || map.part[pid] === pid;
    for (const site of Object.values(war.sites)) {
      const build = BUILD[site.type];
      if (build && Object.values(war.sides).some((side) => side.name + build.name === site.name)) site.built = true;
      if (!site.built && !npcIds.has(site.id) && !(site.secondary && (site.owner || activeSites.has(site.id)))) {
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

  function includeSecondarySites(war) {
    const version = (map.layout || 'default') + ':military-1';
    if (war.secondaryLayout === version) return false;
    for (const spec of secondarySites) {
      const old = war.sites[spec.id];
      if (!old) war.sites[spec.id] = initialSite(spec, war.start);
      else if (!old.owner && old.secondary) {
        Object.assign(old, spec);
        old.wall = Math.min(old.wall, TYPES[spec.type].wall);
      }
    }
    war.secondaryLayout = version;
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

  function armyOrigin(war, army) {
    if (army.status === 'ready' || army.status === 'victory' || army.status === 'reserve') {
      const point = army.anchor || army.path?.at(-1);
      if (point) return { id: army.to, x: point[0], y: point[1] };
    }
    const point = army.anchor || army.path?.[0];
    return siteAt(war, army.from) || (point && { id: army.from, x: point[0], y: point[1] }) || siteAt(war, army.home);
  }

  function parkArmy(war, army, from, at) {
    if (!total(army.troops)) { delete war.armies[army.id]; return; }
    // 旧版也会用 at 排序。待安置部队使用远期时间，避免空值被当成已到期。
    war.armies[army.id] = { ...army, home: army.home || army.from, from: from?.id, to: from?.id,
      anchor: from && [from.x, from.y], status: 'reserve', path: [], distance: 0, departed: at, at: Number.MAX_SAFE_INTEGER };
  }

  function returnArmy(war, army, from, at) {
    if (!total(army.troops)) { delete war.armies[army.id]; return; }
    const home = siteAt(war, army.home || army.from);
    if (from && home?.owner === army.side && troopSpace(home, reservations(war, army.id)).free >= total(army.troops)) {
      const route = marchRoutes(war, from, home, army.side).find((candidate) => !candidate.blocked);
      if (route?.time === 0) { stationArmy(war, army, home, at); return; }
      if (route) {
        war.armies[army.id] = { ...army, home: home.id, from: from.id, to: home.id, grainSpent: 0,
          anchor: [from.x, from.y], status: 'returning', path: route.path, distance: route.distance,
          departed: at, at: at + travelTime(route, army.troops) };
        return;
      }
    }
    parkArmy(war, army, from, at);
  }

  function stationArmy(war, army, site, at) {
    const room = troopSpace(site, reservations(war, army.id)).free;
    const admitted = troopPortion(army.troops, room);
    if (total(admitted)) addReserve(site, admitted);
    addTo(army.troops, admitted, -1);
    parkArmy(war, army, site, at);
  }

  function separateOverflow(war) {
    let changed = false;
    for (const site of Object.values(war.sites)) {
      const cap = TYPES[site.type].cap;
      if (!site.owner || total(site.troops) <= cap) continue;
      const guards = troopPortion(site.troops, cap);
      addReserve(site, addTo(site.troops, guards, -1));
      site.troops = guards;
      changed = true;
    }
    return changed;
  }

  function feedingGroups(war, id, sites) {
    return sites.flatMap((site) => site.reserve ? [site, { troops: site.reserve }] : [site])
      .concat(Object.values(war.armies).filter((army) => army.side === id));
  }

  function supply(war) {
    for (const side of Object.values(war.sides)) {
      const sites = own(war, side.id);
      const capacity = storage(war, side.id);
      for (const site of sites) {
        const recipient = controllerOf(site);
        if (recipient && TYPES[site.type].gold) changeGold(side, recipient, TYPES[site.type].gold);
      }
      const available = side.grain + sum(sites, 'grain');
      const groups = feedingGroups(war, side.id, sites);
      const count = groups.reduce((n, group) => n + total(group.troops), 0);
      const demand = armyUpkeep(count);
      side.hungry = available < demand;
      side.grain = Math.min(capacity, Math.max(0, available - demand));
      if (!side.hungry) continue;
      // Share the hourly loss across the whole force so each squad does not incur its own rounding penalty.
      const loss = Math.ceil(count * 0.05 * (demand - available) / demand);
      let seen = 0, applied = 0;
      for (const group of groups) {
        seen += total(group.troops);
        const next = Math.round(seen * loss / count);
        if (next > applied) addTo(group.troops, troopPortion(group.troops, next - applied), -1);
        applied = next;
        if (group.status && !total(group.troops)) delete war.armies[group.id];
      }
    }
  }

  function advance(war, limit) {
    let changed = false;
    for (;;) {
      const sites = Object.values(war.sites);
      const armies = Object.values(war.armies).filter((army) => army.status !== 'reserve' && Number.isFinite(army.at));
      const at = Math.min(war.nextSupply, ...sites.map((site) => site.training?.at ?? Infinity), ...armies.map((army) => army.at));
      if (at > limit) return changed;
      changed = true;
      for (const site of sites) {
        if (site.training?.at !== at) continue;
        const trained = site.training.troops;
        site.training = site.trainingQueue?.shift() || null;
        if (!site.trainingQueue?.length) delete site.trainingQueue;
        if (site.owner) stationArmy(war, { id: randomUUID(), uid: controllerOf(site), side: site.owner,
          home: site.id, troops: trained }, site, at);
        else addTo(site.troops, troopPortion(trained, Math.max(0, TYPES[site.type].cap - total(site.troops))));
      }
      for (const army of armies) {
        if (army.at !== at) continue;
        let target = siteAt(war, army.to);
        if (!target) {
          const end = army.path?.at(-1);
          returnArmy(war, army, end ? { id: army.to, x: end[0], y: end[1] } : armyOrigin(war, army), at);
          continue;
        }
        if ((army.status === 'marching' || arrivalArmy(army)) && army.path) {
          const from = armyOrigin(war, army);
          const guard = from && blockade(war, from, target, army.side, army.path);
          if (guard) {
            if (arrivalArmy(army)) { returnArmy(war, army, guard, at); continue; }
            target = guard;
            army.to = guard.id;
          }
        }
        const attack = canAttack(target, army.side, commanderOf(army));
        if (army.status === 'marching' && attack) {
          army.status = 'ready';
          army.anchor = [target.x, target.y];
          army.at = at + OCCUPATION_WAIT;
        } else if ((arrivalArmy(army) && target.owner === army.side) ||
            (fieldArmy(army) && !attack)) {
          stationArmy(war, army, target, at);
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
      if (old.fortificationRules !== 2) {
        for (const site of Object.values(old.sites)) {
          const before = OLD_WALLS[site.type];
          if (before && site.wall <= before) site.wall = Math.ceil(site.wall * TYPES[site.type].wall / before);
        }
        old.fortificationRules = 2;
        migrated = true;
      }
      for (const site of Object.values(old.sites)) {
        if (site.type === 'mine') {
          site.type = 'outpost';
          migrated = true;
        }
        if (TYPES[site.type]?.wall === 0 && site.wall !== 0) {
          site.wall = 0;
          migrated = true;
        }
      }
      for (const side of Object.values(old.sides)) {
        if (!Object.hasOwn(side, 'ore')) continue;
        delete side.ore;
        migrated = true;
      }
      const mapped = updateLayout(old, now);
      const populated = includeSecondarySites(old);
      if (old.npcCapacityRules !== 1) {
        for (const spec of npcSites) {
          const site = old.sites[spec.id];
          if (!site || site.owner || site.built || site.npc !== spec.npc || site.wall !== TYPES[site.type].wall || site.slots) continue;
          const previous = legacyNpcTroops(site);
          if (KINDS.every((kind) => site.troops[kind] === previous[kind])) site.troops = npcTroops(site.type, TYPES[site.type].cap);
        }
        old.npcCapacityRules = 1;
        migrated = true;
      }
      for (const army of Object.values(old.armies)) {
        if ((army.status === 'ready' || army.status === 'victory') && army.at > now + OCCUPATION_WAIT) {
          army.at = now + OCCUPATION_WAIT;
          migrated = true;
        }
      }
      const separated = separateOverflow(old);
      const progressed = advance(old, now);
      return seedPlaytest(old, now) || separated || progressed || mapped || populated || migrated;
    }
    if (old && old.start > start) return false;
    const history = old ? old.history.slice() : [];
    if (old) {
      advance(old, old.ends);
      const ranking = score(old, old.ends);
      const winner = ranking[0]?.points > 0 && chamberFor(ranking[0].id);
      if (winner) winner.fund = (winner.fund || 0) + SEASON_REWARD;
      history.unshift({ start: old.start, ended: old.ends, ranking });
    }
    db.warV3 = fresh(start, history);
    db.warV3.secondaryLayout = (map.layout || 'default') + ':military-1';
    db.warV3.nextSupply = start + (Math.floor((now - start) / HOUR) + 1) * HOUR;
    seedPlaytest(db.warV3, now);
    return true;
  }

  function settle(now) {
    if (tick(now)) save();
    return getDb().warV3;
  }

  function npcPlan(war, now, faction) {
    const { name, district } = NPC_FACTIONS[faction];
    const holdings = Object.values(war.sites).filter((site) => !site.owner && site.npc === faction);
    const hubs = holdings.filter((site) => TYPES[site.type].train);
    const previous = war.npcDevelopment?.factions[faction] || { gold: 650, grain: 500, built: 0, lastBuild: 0 };
    const budget = {
      ...previous,
      gold: Math.min(1800, previous.gold + Math.min(140, 45 + sum(holdings, 'gold'))),
      grain: Math.min(1200 + sum(holdings, 'storage'), previous.grain + Math.min(220, 40 + sum(holdings, 'grain')))
    };
    const options = [];
    for (const site of hubs) {
      const rule = TYPES[site.type];
      const missing = rule.cap - total(site.troops);
      if (site.training || missing <= 0) continue;
      for (let count = Math.min(16, missing); count > 0; count--) {
        const troops = npcTroops(site.type, count);
        const cost = troopCosts(troops);
        if (cost.gold > budget.gold || cost.grain > budget.grain) continue;
        options.push({ id: 'train:' + site.id, action: '募兵', name: site.name, type: site.type, amount: count, missing, ...cost,
          priority: 80 + 25 * missing / rule.cap + rule.weight,
          apply() { site.training = { troops, at: now + TRAIN_BASE + rule.train * count }; } });
        break;
      }
    }
    for (const site of holdings) {
      const rule = TYPES[site.type];
      const missing = rule.wall - site.wall;
      if (rule.wall < 50 || missing < 8 || budget.gold < 16) continue;
      const amount = Math.min(missing, 28, Math.floor(budget.gold / 2));
      options.push({ id: 'repair:' + site.id, action: '修城', name: site.name, type: site.type, amount, missing,
        gold: amount * 2, grain: 0, priority: 70 + 38 * missing / rule.wall + rule.weight,
        apply() { site.wall += amount; } });
    }
    if (budget.built < 2 && now - budget.lastBuild >= 12 * HOUR) {
      const open = [...plots.values()].filter((plot) => plot.district === district && !war.sites['p-' + plot.pid])
        .map((plot) => ({ plot, distance: Math.min(...hubs.map((site) => Math.hypot(site.x - plot.x, site.y - plot.y))) }))
        .filter(({ distance }) => distance <= 8).sort((a, b) => a.distance - b.distance);
      for (const type of ['camp', 'granary', 'fort']) {
        const rule = BUILD[type];
        const plot = open.find(({ plot }) => plot.area >= rule.minArea)?.plot;
        if (!plot || rule.gold > budget.gold) continue;
        const id = 'p-' + plot.pid;
        const title = name + rule.name;
        options.push({ id: type + ':' + id, action: '建造', name: title, type, amount: 1, gold: rule.gold, grain: 0,
          priority: type === 'granary' ? 40 : type === 'fort' ? 45 : 50,
          apply() {
            war.sites[id] = newSite({ ...plot, id, name: title, type, npc: faction, built: true }, zero(), null, now);
            budget.built++;
            budget.lastBuild = now;
          } });
      }
    }
    // Keep the model input small and retain a representative choice for each available action.
    options.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
    const visible = options.filter((action, index) => options.findIndex((other) => other.action === action.action) === index);
    for (const action of options) {
      if (visible.length === 6) break;
      if (!visible.includes(action)) visible.push(action);
    }
    return { budget, options, visible };
  }

  let npcPending = false;
  async function developNpc(choose) {
    if (npcPending) return false;
    const now = clock(), war = settle(now);
    const cycle = Math.floor((now - war.start) / NPC_CYCLE);
    if (war.npcDevelopment?.cycle >= cycle) return false;
    npcPending = true;
    try {
      const factions = Object.keys(NPC_FACTIONS);
      const plans = factions.map((faction) => npcPlan(war, now, faction));
      let answer;
      if (choose && plans.some((plan) => plan.visible.length)) {
        const input = Object.fromEntries(factions.map((faction, i) => [faction, plans[i].visible.map(
          ({ action, name, type, amount, missing, gold, grain }) => ({ action, name, type, amount, missing, gold, grain }))]));
        try { answer = await choose(input); } catch { /* Rule-based development also runs when inference is unavailable. */ }
      }
      const at = clock(), current = settle(at);
      if (current.start !== war.start || current.npcDevelopment?.cycle >= cycle || Math.floor((at - war.start) / NPC_CYCLE) !== cycle) return false;
      const results = {};
      let aiPicks = 0, actions = 0;
      for (const [i, faction] of factions.entries()) {
        const plan = npcPlan(current, at, faction);
        const pick = answer?.[faction];
        const id = Number.isInteger(pick) ? plans[i].visible[pick]?.id : null;
        const chosen = plan.options.find((option) => option.id === id);
        const option = chosen || plan.options[0];
        if (option) {
          option.apply();
          plan.budget.gold -= option.gold;
          plan.budget.grain -= option.grain;
          actions++;
          if (chosen) aiPicks++;
        }
        results[faction] = plan.budget;
      }
      current.npcDevelopment = { cycle, at, actions, aiPicks, factions: results };
      save();
      return true;
    } finally {
      npcPending = false;
    }
  }

  function membership(me) {
    return me && (getDb().chambers || []).find((chamber) => chamber.id === me.chamber && chamber.members.includes(me.id));
  }

  function reportSummary(war, report) {
    const { id, at, target, type, battleMode, attacker, defender, win, lossA, lossD, left } = report;
    return { id, at, target, type, battleMode, attacker, defender, win, lossA, lossD, left,
      attackerName: report.attackerName || war.sides[attacker]?.name || '攻方',
      defenderName: report.defenderName || war.sides[defender]?.name || '地方守备' };
  }

  function view(me, war, now, fought) {
    const chamber = membership(me);
    const side = chamber && war.sides['c-' + chamber.id];
    const scouts = side ? own(war, side.id).filter((site) => TYPES[site.type].sight) : [];
    const reserved = side ? reservations(war) : null;
    const sites = [], locations = [];
    for (const site of Object.values(war.sites)) {
      const item = publicSite(site);
      const guards = troopPortion(site.troops, TYPES[site.type].cap);
      if (total(site.reserve)) item.troops = addTo({ ...site.troops }, site.reserve);
      if (total(item.troops) !== total(guards)) item.fieldTroops = guards;
      if (side && site.owner === side.id) {
        item.guards = guards;
        item.reserve = site.reserve || zero();
        item.rows = site.rows;
        item.slots = reconcileSlots(site.slots, guards, site.rows, defenseRows(site));
        item.queued = queued(site);
        item.canAttack = canAttack(site, side.id, me.id);
        item.canManage = controllerOf(site) === me.id;
        item.space = troopSpace(site, reserved);
        item.canRecruit = item.canManage && Boolean(TYPES[site.type].train);
        if (TYPES[site.type].wall > 0) item.repair = repairFor(site);
        item.trainingEnds = site.trainingQueue?.at(-1)?.at || site.training?.at || 0;
        if (TYPES[site.type].storage) item.grainStored = grainAt(war, site);
      } else item.training = null;
      (site.secondary ? locations : sites).push(item);
    }
    const holdings = side && own(war, side.id);
    return {
      start: war.start, ends: war.ends, now, demo, playtest: !!testUserId, districts,
      rules: { types: TYPES, units: UNITS, foodCost, build: BUILD, grid: GRID, envTags: ENV_TAGS,
        trainingBase: TRAIN_BASE, rallySources: MAX_RALLY_SOURCES },
      sites, locations,
      plots: [...plots.values()], sides: Object.values(war.sides).map(({ id, name }) => ({ id, name })),
      armies: side ? Object.values(war.armies).filter((army) => {
        if (army.side === side.id) return true;
        if (siteAt(war, army.to)?.owner === side.id && ['marching', 'ready'].includes(army.status)) return true;
        if (army.status !== 'marching' || !army.path?.length || !scouts.length) return false;
        const progress = Math.max(0, Math.min(1, (now - army.departed) / Math.max(1, army.at - army.departed)));
        const [x, y] = army.path[Math.round((army.path.length - 1) * progress)];
        return scouts.some((site) => Math.hypot(site.x - x, site.y - y) <= TYPES[site.type].sight);
      })
        .map((army) => {
          const { seed, uid, ...order } = army;
          return { ...order, canOrder: army.side === side.id && commanderOf(army) === me.id };
        }) : [],
      reports: war.reports.map((report) => report === fought ? report : reportSummary(war, report)),
      npcDevelopment: war.npcDevelopment ? { at: war.npcDevelopment.at, actions: war.npcDevelopment.actions, aiPicks: war.npcDevelopment.aiPicks } : null,
      ranking: score(war, Math.min(now, war.ends)), history: war.history,
      me: me ? { name: me.name, gold: me.gold || 0, chamber: chamber?.name ?? null, leader: chamber?.leader === me.id,
        crops: Object.entries(crops).filter(([id, crop]) => grainValue(crop) && me.bag?.[id] > 0)
          .map(([id, crop]) => ({ id, name: crop.name, food: grainValue(crop), quantity: me.bag[id] })),
        side: side ? { id: side.id, gold: side.gold, personalGold: personalGold(side, me.id), grain: side.grain,
          hungry: side.hungry, storage: storage(war, side.id), merit: side.merit[me.id] || 0,
          grainIncome: sum(holdings, 'grain'),
          grainUpkeep: armyUpkeep(feedingGroups(war, side.id, holdings).reduce((n, group) => n + total(group.troops), 0)),
          troopSpace: sideTroopSpace(war, side.id) } : null } : null
    };
  }

  function counts(input, allowEmpty = false) {
    if (!input || Array.isArray(input) || typeof input !== 'object') return null;
    if (Object.keys(input).some((kind) => !KINDS.includes(kind) || !Number.isSafeInteger(input[kind]) ||
      input[kind] < 0 || input[kind] > MAX_GARRISON)) return null;
    const troops = addTo(zero(), input);
    return (allowEmpty || total(troops) > 0) && total(troops) <= MAX_GARRISON ? troops : null;
  }

  const sameTroops = (left, right) => KINDS.every((kind) => left[kind] === right[kind]);

  function canPlace(army, side, uid) {
    return army?.status === 'reserve' && army.side === side && commanderOf(army) === uid;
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
      if (!Number.isSafeInteger(item.count) || item.count <= 0 || item.count > GRID.maxSquad) return null;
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
    const committedDefense = troopPortion(target.troops, TYPES[target.type].cap);
    const reserveDefense = addTo(addTo({ ...target.troops }, committedDefense, -1), target.reserve);
    const dSlots = reconcileSlots(target.slots, committedDefense, target.rows, defenseRows(target));
    const battleMode = battleModeFor(target.type);
    const inputs = {
      a: { troops: army.troops, rows, slots: aSlots, hungry: side.hungry },
      d: { troops: committedDefense, rows: target.rows, slots: dSlots, wall: target.wall,
        maxWall: TYPES[target.type].wall, breachLimit: TYPES[target.type].breachLimit,
        mode: battleMode, def: target.type === 'pass' ? 0.85 : 1, hungry: !!defender?.hungry }
    };
    const result = battle(inputs.a, inputs.d, army.seed);
    const report = structuredClone({ id: army.id, at: now, target: target.name, type: target.type, battleMode, attacker: side.id,
      defender: defender?.id ?? null, attackerName: side.name,
      defenderName: defender?.name || NPC_FACTIONS[target.npc]?.name || '地方守备', seed: army.seed, inputs, ...result });
    army.troops = result.left.a;
    target.troops = { ...result.left.d };
    if (total(reserveDefense)) target.reserve = reserveDefense;
    target.wall = result.wallLeft;
    if (result.win === 'a') {
      const external = defender !== side;
      const seizedGrain = defender && external ? grainAt(war, target) : 0;
      if (defender) {
        if (external) defender.held += (now - target.since) * TYPES[target.type].weight;
        const retreat = { id: randomUUID(), uid: controllerOf(target), side: defender.id,
          troops: addTo({ ...target.troops }, reserveDefense) };
        parkArmy(war, retreat, target, now);
      }
      target.owner = side.id;
      target.controller = army.uid;
      if (defender && external) {
        defender.grain = Math.min(defender.grain - seizedGrain, storage(war, defender.id));
        side.grain = Math.min(side.grain + seizedGrain, storage(war, side.id));
      }
      target.npc = null;
      if (external) target.since = now;
      target.troops = zero();
      delete target.reserve;
      target.rows = defRows();
      target.slots = null;
      target.training = null;
      delete target.trainingQueue;
      army.status = 'victory';
      army.at = now + OCCUPATION_WAIT;
      if (external && TYPES[target.type].weight && !side.captures.includes(target.id)) {
        side.captures.push(target.id);
        mark(side, me.id, 10 * TYPES[target.type].weight);
      }
    } else {
      target.slots = reconcileSlots(dSlots, target.troops, target.rows, defenseRows(target));
      returnArmy(war, army, target, now);
    }
    war.reports.unshift(report);
    war.reports.length = Math.min(war.reports.length, 100);
    return report;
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
      const fought = body.action === 'fight' && war.reports.find((report) => report.id === body.army && report.attacker === 'c-' + membership(me)?.id);
      return view(me, war, now, fought);
    }
    const chamber = membership(me);
    const fail = (error) => ({ error, status: 400 });
    if (!chamber) return fail('请先加入经济地图的商会');
    const id = 'c-' + chamber.id;
    const side = war.sides[id];
    const target = siteAt(war, body.site);
    const isMine = target?.owner === id;
    const amount = body.amount;
    let fought;
    switch (body.action) {
      case 'join':
        if (chamber.leader !== me.id || side) return fail('仅会长可为尚未参战的商会报名');
        war.sides[id] = newSide(chamber);
        break;
      case 'gold':
        if (!side || !Number.isSafeInteger(amount) || amount <= 0 || amount > (me.gold || 0)) return fail('商会未报名或金币数量无效');
        me.gold -= amount;
        changeGold(side, me.id, amount);
        book(me, 'out', 'warV3', amount, '商会战争捐献');
        break;
      case 'grain': {
        const crop = typeof body.crop === 'string' && Object.hasOwn(crops, body.crop) && crops[body.crop];
        const value = grainValue(crop);
        if (!side || !value || !Number.isSafeInteger(amount) || amount <= 0 || amount > (me.bag?.[body.crop] || 0)) {
          return fail('作物库存不足或数量无效');
        }
        if (side.grain + amount * value > storage(war, id)) return fail('军粮库容不足，请减少兑换数量');
        me.bag[body.crop] -= amount;
        if (!me.bag[body.crop]) {
          delete me.bag[body.crop];
          if (me.bagRot) delete me.bagRot[body.crop];
        }
        side.grain += amount * value;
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
        if (type !== 'camp' && !buildings.some((site) => ['camp', 'city'].includes(site.type))) return fail('须先拥有一座营地或城池');
        if (personalGold(side, me.id) < rule.gold) return fail(`建筑需要 ${rule.gold} 战金`);
        changeGold(side, me.id, -rule.gold);
        war.sites[place] = newSite({ ...plot, id: place, name: chamber.name + rule.name, type, npc: null, built: true,
          controller: me.id }, zero(), id, now);
        break;
      }
      case 'recruit': {
        const troops = counts(body.troops);
        if (!side || !isMine || controllerOf(target) !== me.id || !TYPES[target.type].train) return fail('此据点不可募兵');
        if (!troops) return fail('请输入有效兵数');
        const rule = TYPES[target.type];
        const { gold, grain } = troopCosts(troops);
        if (total(troops) > troopSpace(target, reservations(war)).free) return fail('此据点剩余兵位不足');
        if (total(troops) > sideTroopSpace(war, id).free) return fail('商会建筑总兵位不足');
        if (gold > personalGold(side, me.id)) return fail('个人战金不足');
        if (grain > side.grain) return fail('军粮不足');
        changeGold(side, me.id, -gold);
        side.grain -= grain;
        const starts = target.trainingQueue?.at(-1)?.at || target.training?.at || now;
        const training = { troops, at: starts + (demo ? 3000 : TRAIN_BASE + rule.train * total(troops)) };
        if (!target.training) target.training = training;
        else (target.trainingQueue ||= []).push(training);
        break;
      }
      case 'march':
      case 'transfer': {
        const friendly = body.action === 'transfer';
        const waiting = armyAt(war, body.army);
        const from = body.army === undefined ? siteAt(war, body.from)
          : friendly && canPlace(waiting, id, me.id) ? armyOrigin(war, waiting) : null;
        const troops = counts(body.troops);
        if (!side || !from || !target || (friendly ? !isMine : !canAttack(target, id, me.id)) ||
          (!waiting && (from === target || from.owner !== id || controllerOf(from) !== me.id))) {
          return fail('出发地或目的地无效');
        }
        const available = waiting ? waiting.troops : from.reserve;
        if (!troops || KINDS.some((kind) => troops[kind] > (available?.[kind] || 0))) return fail('可调兵力不足或兵数无效');
        const size = total(troops), booked = reservations(war);
        if (friendly && size > troopSpace(target, booked).free) return fail('目的地剩余兵位不足');
        if (!friendly && size + troopSpace(from, booked).deployed > TYPES[from.type].cap) {
          return fail('出征兵力超过出发地的可用兵位');
        }
        const routes = marchRoutes(war, from, target, id);
        if (!routes.length) return fail('两处据点之间没有可通行的道路');
        const open = routes.filter((item) => !item.blocked);
        const route = body.route === undefined ? (open.length === 1 ? open[0] : null) : routes.find((item) => item.id === body.route);
        if (!route) return fail(open.length ? '请选择可通行的路线' : '路线被封锁');
        if (route.blocked) return fail('此路线受 ' + route.blocked.name + ' 封锁，请先夺取据点或改道');
        const grainSpent = Math.ceil(route.grainPerSoldier[0] * size);
        if (side.grain < grainSpent) return fail('行军需 ' + grainSpent + ' 军粮');
        const seed = friendly ? undefined : makeSeed();
        side.grain -= grainSpent;
        addTo(available, troops, -1);
        if (waiting && !total(waiting.troops)) delete war.armies[waiting.id];
        if (route.time === 0) { addReserve(target, troops); break; }
        const key = randomUUID();
        const instant = demo && !friendly && Boolean(body.instant);
        war.armies[key] = {
          id: key, side: id, uid: me.id, from: from.id, home: waiting ? waiting.home : from.id, to: target.id, troops, grainSpent,
          status: instant ? 'ready' : friendly ? 'transferring' : 'marching',
          departed: now,
          at: instant ? now + OCCUPATION_WAIT : now + travelTime(route, troops),
          path: route.path, distance: route.distance,
          anchor: instant ? [target.x, target.y] : [from.x, from.y],
          seed
        };
        break;
      }
      case 'rally': {
        const sources = body.sources;
        if (!side || !isMine || controllerOf(target) !== me.id) return fail('请选择自己管理的集结据点');
        if (!Array.isArray(sources) || sources.length < 2 || sources.length > MAX_RALLY_SOURCES) {
          return fail(`请选择 2 至 ${MAX_RALLY_SOURCES} 处出发地`);
        }
        const chosen = new Set();
        const legs = [];
        let soldiers = 0, grain = 0;
        for (const entry of sources) {
          const from = entry && siteAt(war, entry.from);
          if (!from || from === target || from.owner !== id || controllerOf(from) !== me.id || chosen.has(from.id)) {
            return fail('集结出发地重复、已易主或不归你管理');
          }
          chosen.add(from.id);
          const troops = counts(entry.troops);
          if (!troops || KINDS.some((kind) => troops[kind] > (from.reserve?.[kind] || 0))) {
            return fail(from.name + ' 的可调兵力不足或兵数无效');
          }
          const route = marchRoutes(war, from, target, id).find((item) =>
            !item.blocked && (entry.route === undefined || item.id === entry.route));
          if (!route) return fail(from.name + ' 暂无可通行路线');
          const size = total(troops);
          const grainSpent = Math.ceil(route.grainPerSoldier[0] * size);
          soldiers += size;
          grain += grainSpent;
          legs.push({ from, troops, route, grainSpent });
        }
        const room = troopSpace(target, reservations(war)).free;
        if (soldiers > room) return fail(`集结点剩余 ${room} 个兵位，当前选择了 ${soldiers} 人`);
        if (grain > side.grain) return fail(`集结需 ${grain} 军粮`);

        const rally = randomUUID();
        const orders = legs.map(({ from, troops, route, grainSpent }) => ({
          id: randomUUID(), side: id, uid: me.id, rally, from: from.id, home: from.id, to: target.id,
          troops, grainSpent, status: 'transferring', departed: now, at: now + travelTime(route, troops),
          path: route.path, distance: route.distance, anchor: [from.x, from.y]
        }));
        side.grain -= grain;
        legs.forEach(({ from, troops }) => addTo(from.reserve, troops, -1));
        for (const order of orders) war.armies[order.id] = order;
        break;
      }
      case 'garrison': {
        if (!isMine || controllerOf(target) !== me.id) return fail('只能调整自己管理的守军');
        const troops = counts(body.troops, true), previous = counts(body.previous, true);
        if (!previous || !sameTroops(previous, target.troops)) return fail('守军已变动，请刷新后重试');
        const all = addTo({ ...target.troops }, target.reserve);
        if (!troops || total(troops) > TYPES[target.type].cap || KINDS.some((kind) => troops[kind] > all[kind])) {
          return fail('守军数量超出据点的兵力或容量');
        }
        target.troops = troops;
        target.reserve = addTo(all, troops, -1);
        break;
      }
      case 'defend': {
        if (!isMine || controllerOf(target) !== me.id) return fail('只能调整自己管理的建筑阵型');
        const fieldTroops = troopPortion(target.troops, TYPES[target.type].cap);
        if (body.slots !== undefined) {
          const validSlots = validateSlots(body.slots, fieldTroops, defenseRows(target));
          if (!validSlots) return fail('守备阵位与兵力不符或格位重复');
          target.slots = validSlots;
          target.rows = rowsFromSlots(validSlots, target.rows);
        } else {
          const rows = formation(body.rows, defenseRows(target));
          if (!rows) return fail('守备阵型无效');
          target.rows = rows;
          target.slots = groupSlots(fieldTroops, { rows, rowCount: defenseRows(target) });
        }
        break;
      }
      case 'repair': {
        if (!side || !isMine || controllerOf(target) !== me.id) return fail('只能修缮自己管理的建筑');
        if (!TYPES[target.type].wall) return fail('此据点没有可修缮的防御工事');
        const { points, gold } = repairFor(target);
        if (!points) return fail('防御已完好');
        if (personalGold(side, me.id) < gold) return fail(`修缮需要 ${gold} 战金`);
        target.wall += points;
        changeGold(side, me.id, -gold);
        break;
      }
      case 'fight':
      case 'station':
      case 'withdraw': {
        const army = armyAt(war, body.army);
        if (!side || !army || army.side !== id || commanderOf(army) !== me.id || !['ready', 'victory'].includes(army.status)) {
          return fail('部队尚未到达，或你无权指挥这支部队');
        }
        const site = siteAt(war, army.to);
        if (!site) return fail('此据点已不存在');
        if (body.action === 'fight') {
          if (army.status !== 'ready' || !canAttack(site, id, me.id)) return fail('目标已易主或部队尚未待战');
          let rows, slots = null;
          if (body.slots !== undefined) {
            slots = validateSlots(body.slots, army.troops);
            if (!slots) return fail('出征阵位与兵力不符或格位重复');
            rows = rowsFromSlots(slots, defRows());
          } else {
            rows = formation(body.rows);
            if (!rows) return fail('布阵无效');
          }
          fought = settleBattle(war, side, army, site, rows, now, me, slots);
        } else if (body.action === 'station') {
          if (canAttack(site, id, me.id)) return fail('须先夺取据点才能进驻');
          stationArmy(war, army, site, now);
        } else {
          returnArmy(war, army, site, now);
        }
        break;
      }
      default:
        return fail('无效的战争指令');
    }
    if (!demo && !testUserId) require('./tasks').milestone(me, 'war');
    if (receipt) {
      receipts.push(receipt);
      if (receipts.length > 3000) receipts.shift();
    }
    save();
    return view(me, war, now, fought);
  }

  function routes(me, fromId, toId, now = clock()) {
    const chamber = membership(me);
    if (!chamber) return { routes: [] };
    const war = settle(now), side = 'c-' + chamber.id;
    const to = siteAt(war, toId), site = siteAt(war, fromId), army = armyAt(war, fromId);
    const from = site && site !== to && site.owner === side && controllerOf(site) === me.id ? site
      : to?.owner === side && canPlace(army, side, me.id) ? armyOrigin(war, army) : null;
    if (!from || !to) return { routes: [] };
    return { routes: marchRoutes(war, from, to, side) };
  }

  function report(id, now = clock()) {
    const war = settle(now);
    const item = war.reports.find((entry) => entry.id === id);
    if (!item) return { error: '战报已过期或不存在', status: 404 };
    return { report: { ...reportSummary(war, item), inputs: item.inputs, rounds: item.rounds,
      rulesVersion: item.rulesVersion, env: item.env, wallLeft: item.wallLeft, outcome: item.outcome } };
  }

  return { command, tick, routes, report, developNpc, state(me, now = clock()) { return view(me, settle(now), now); } };
};
