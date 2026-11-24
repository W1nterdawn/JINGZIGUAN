/* 荆紫关 V3 · 3×5 战场格子布阵与可复现随机战斗引擎（前后端同构） */
(function (root) {
  'use strict';

  const GRID = { rows: 3, cols: 5 };
  const RULE = { rounds: 8, breakAt: 0.6 };
  const UNITS = {
    spear: { name: '枪兵', cost: 20, atk: 3, hp: 12, wall: 0.3, row: 0 },
    cav: { name: '骑兵', cost: 40, atk: 4.5, hp: 14, wall: 0.2, row: 0 },
    arch: { name: '弓兵', cost: 25, atk: 3.5, hp: 8, wall: 0.3, row: 2 },
    siege: { name: '攻城车', cost: 80, atk: 1, hp: 15, wall: 8, row: 1 }
  };
  const KINDS = Object.keys(UNITS);
  const BEATS = { spear: 'cav', cav: 'arch', arch: 'spear' };
  const COL_ORDER = [2, 1, 3, 0, 4];
  const ENV_TAGS = [
    { id: 'flat', name: '平川列阵', tip: '地势平坦 · 常规交锋' },
    { id: 'tailwind', name: '顺风利矢', tip: '风助箭势 · 弓兵伤害 +10%' },
    { id: 'mud', name: '湿土滞骑', tip: '泥泞阻马 · 骑兵 -8% / 枪兵 +6%' },
    { id: 'highland', name: '险隘固守', tip: '依险据守 · 守方减伤 +8%' },
    { id: 'drum', name: '擂鼓助威', tip: '军鼓震天 · 双方初始士气 +10' }
  ];

  const zero = () => ({ spear: 0, cav: 0, arch: 0, siege: 0 });
  const total = (o) => KINDS.reduce((s, k) => s + ((o && o[k]) || 0), 0);
  const addTo = (a, b, m) => { KINDS.forEach((k) => { a[k] = (a[k] || 0) + ((b && b[k]) || 0) * (m == null ? 1 : m); }); return a; };
  function defRows() { const r = {}; KINDS.forEach((k) => { r[k] = UNITS[k].row; }); return r; }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function mult(a, t) {
    if (a === 'siege') return 0.5;
    if (t === 'siege') return 1.2;
    return BEATS[a] === t ? 1.65 : BEATS[t] === a ? 0.68 : 1;
  }

  // 每排的出手力度：前排全力；中排六成（攻城车全力）；后排只有弓兵全力，其余三成
  const rowPow = (k, r) => (r === 0 ? 1 : r === 1 ? (k === 'siege' ? 1 : 0.6) : (k === 'arch' ? 1 : 0.3));

  function defaultSlots(troops, rows) {
    const rMap = { ...defRows(), ...rows };
    const used = new Set();
    const list = [];
    for (const kind of KINDS) {
      const count = Math.round((troops && troops[kind]) || 0);
      if (count <= 0) continue;
      const row = [0, 1, 2].includes(rMap[kind]) ? rMap[kind] : UNITS[kind].row;
      let col = COL_ORDER.find((c) => !used.has(row + ':' + c));
      if (col == null) {
        outer: for (let rr = 0; rr < GRID.rows; rr++) {
          for (const cc of COL_ORDER) {
            if (!used.has(rr + ':' + cc)) { col = cc; list.push({ kind, count, row: rr, col }); used.add(rr + ':' + cc); break outer; }
          }
        }
        continue;
      }
      used.add(row + ':' + col);
      list.push({ kind, count, row, col });
    }
    return list;
  }

  function normalizeSlots(side) {
    const troops = addTo(zero(), side && side.troops);
    const rows = { ...defRows(), ...(side && side.rows) };
    if (Array.isArray(side && side.slots) && side.slots.length) {
      const clean = side.slots
        .filter((s) => s && KINDS.includes(s.kind) && Number(s.count) > 0 &&
          [0, 1, 2].includes(s.row) && [0, 1, 2, 3, 4].includes(s.col))
        .map((s) => ({ kind: s.kind, count: Number(s.count), row: s.row, col: s.col }));
      if (clean.length) return clean;
    }
    return defaultSlots(troops, rows);
  }

  function sumSlotTroops(slots) {
    const out = zero();
    for (const s of slots) out[s.kind] += Math.round(s.t);
    return out;
  }

  function snapshotSlots(slots) {
    return slots.map((s) => ({ kind: s.kind, row: s.row, col: s.col, count: Math.round(s.t) }))
      .filter((s) => s.count > 0);
  }

  function pickEnv(R) {
    const roll = R();
    if (roll < 0.34) return ENV_TAGS[0];
    if (roll < 0.52) return ENV_TAGS[1];
    if (roll < 0.68) return ENV_TAGS[2];
    if (roll < 0.84) return ENV_TAGS[3];
    return ENV_TAGS[4];
  }

  /**
   * a / d：{ troops: {spear,cav,arch,siege}, rows?: {...}, slots?: [{kind,count,row,col},...] }
   * d 另有 wall（城墙）、mode（'camp'|'siege'）、def（守城减伤，1=没有）
   * 返回 { win: 'a'|'d', battleMode, env, rounds: [...], lossA, lossD, left: {a, d}, wallLeft }
   */
  function battle(a, d, seed) {
    const R = mulberry32(seed >>> 0);
    const env = pickEnv(R);
    const battleMode = d.mode || ((d.wall || 0) >= 80 ? 'siege' : 'camp');
    const moraleBoost = env.id === 'drum' ? 10 : 0;
    const initSlotsA = normalizeSlots(a).map((s) => ({ ...s, t: s.count }));
    const initSlotsD = normalizeSlots(d).map((s) => ({ ...s, t: s.count }));
    const A = { slots: initSlotsA, supply: a.hungry ? 0.7 : 1, morale: (a.hungry ? 78 : 100) + moraleBoost };
    const Dd = { slots: initSlotsD, supply: d.hungry ? 0.7 : 1, morale: (d.hungry ? 78 : 100) + moraleBoost };
    const a0 = total(sumSlotTroops(A.slots));
    const d0 = total(sumSlotTroops(Dd.slots));
    let wall = Math.max(0, d.wall || 0);
    const def = d.def || 1;
    const rounds = [];

    const frontRow = (S) => {
      for (let r = 0; r < GRID.rows; r++) {
        if (S.slots.some((s) => s.row === r && s.t >= 0.5)) return r;
      }
      return -1;
    };
    const nextRow = (S, r) => {
      for (let q = r + 1; q < GRID.rows; q++) {
        if (S.slots.some((s) => s.row === q && s.t >= 0.5)) return q;
      }
      return -1;
    };

    function hit(S, T, sideTag, onWall) {
      const dmg = new Array(T.slots.length).fill(0);
      let wallDmg = 0;
      const events = [];
      const tf = frontRow(T);
      if (tf < 0) return { dmg, wallDmg, events };

      const moraleMul = 0.92 + ((S.morale - 40) / 80) * 0.16;
      const frontEnemies = T.slots.filter((e) => e.row === tf && e.t >= 0.5);

      for (const s of S.slots) {
        const n = s.t;
        if (n < 0.5) continue;
        const unit = UNITS[s.kind];
        const variance = 0.82 + 0.2 * R() + 0.2 * R();
        const envMul = (env.id === 'tailwind' && s.kind === 'arch') ? 1.10
          : (env.id === 'mud' && s.kind === 'cav') ? 0.92
          : (env.id === 'mud' && s.kind === 'spear') ? 1.06 : 1;

        const laneBlocked = frontEnemies.some((e) => Math.abs(e.col - s.col) <= 0);
        const onWing = s.col === 0 || s.col === 4;
        const isFlank = (s.kind === 'cav' && (onWing || !laneBlocked)) || (s.kind !== 'siege' && onWing && !laneBlocked);
        const flankMul = s.kind === 'cav' && isFlank ? 1.18 : isFlank ? 1.08 : 1;

        const critRate = (s.kind === 'cav' && isFlank ? 0.22 : s.kind === 'arch' && s.row === 2 ? 0.18 : 0.12) * (S.morale / 100);
        const isCrit = R() < critRate;
        const critMul = isCrit ? 1.38 : 1;

        const f = n * unit.atk * rowPow(s.kind, s.row) * S.supply * variance * envMul * flankMul * critMul * moraleMul;
        if (onWall && wall > 0) {
          wallDmg += n * unit.wall * S.supply * (0.85 + 0.3 * R()) * (isCrit && s.kind === 'siege' ? 1.25 : 1);
        }

        const nr = nextRow(T, tf);
        const cavBypass = s.kind === 'cav' ? (isFlank ? 0.4 : 0.3) : 0;
        const split = cavBypass > 0 && nr >= 0 ? [[tf, 1 - cavBypass], [nr, cavBypass]] : [[tf, 1]];

        let bestTarget = null;
        for (const [row, part] of split) {
          const inRowIdx = [];
          let weightSum = 0;
          for (let ti = 0; ti < T.slots.length; ti++) {
            const e = T.slots[ti];
            if (e.row !== row || e.t < 0.5) continue;
            const laneWeight = e.t / (1 + Math.abs(e.col - s.col) * 0.65);
            inRowIdx.push({ ti, e, w: laneWeight });
            weightSum += laneWeight;
          }
          if (!weightSum) continue;
          for (const item of inRowIdx) {
            const e = item.e;
            let braceMul = 1;
            const braced = e.kind === 'spear' && e.row === 0 && (s.kind === 'spear' || s.kind === 'cav') && R() < 0.16;
            if (braced) {
              braceMul = 0.75;
              if (events.length < 6) events.push({ side: sideTag === 'a' ? 'd' : 'a', tag: 'brace', kind: e.kind, row: e.row, col: e.col, dmg: 0 });
            }
            const deal = (f * part * (item.w / weightSum) * mult(s.kind, e.kind) * braceMul) / UNITS[e.kind].hp;
            dmg[item.ti] += deal;
            if (!bestTarget || deal > bestTarget.deal) bestTarget = { e, deal };
          }
        }
        const volley = s.kind === 'arch' && s.row === 2 && !isCrit && R() < 0.16;
        if ((isCrit || (s.kind === 'cav' && isFlank) || volley) && bestTarget && events.length < 6) {
          events.push({
            side: sideTag,
            tag: isCrit ? 'crit' : volley ? 'volley' : 'flank',
            kind: s.kind,
            row: s.row,
            col: s.col,
            targetRow: bestTarget.e.row,
            targetCol: bestTarget.e.col,
            dmg: Math.max(1, Math.round(bestTarget.deal))
          });
        }
      }
      return { dmg, wallDmg, events };
    }

    let win = 'd';
    for (let i = 0; i < RULE.rounds; i++) {
      const ha = hit(A, Dd, 'a', true);
      const hd = hit(Dd, A, 'd', false);
      const envDef = env.id === 'highland' ? 0.92 : 1;
      const wallShield = wall > 0 ? (battleMode === 'siege' ? 0.35 : 0.82) : 1;
      const shield = wallShield * def * envDef;

      const curD = sumSlotTroops(Dd.slots);
      const curDTotal = Math.max(1, total(curD));
      const wallArchBonus = (battleMode === 'siege' && wall > 0 && curD.arch >= 0.5)
        ? 1 + 0.15 * Math.min(1, curD.arch / curDTotal) * 2 : 1;

      const wallBefore = wall;
      wall = Math.max(0, wall - ha.wallDmg);
      const events = ha.events.concat(hd.events);
      if (wallBefore > 0 && wall === 0) {
        events.unshift({ side: 'a', tag: 'siege_break', kind: 'siege', row: 1, col: 2, targetRow: 0, targetCol: 2, dmg: Math.round(wallBefore) });
      }
      if (R() < 0.14 && events.length < 6) {
        const rallySide = R() < 0.5 ? 'a' : 'd';
        const src = rallySide === 'a' ? A.slots : Dd.slots;
        const first = src.find((x) => x.t >= 0.5);
        if (first) {
          if (rallySide === 'a') A.morale = Math.min(120, A.morale + 6);
          else Dd.morale = Math.min(120, Dd.morale + 6);
          events.push({ side: rallySide, tag: 'rally', kind: first.kind, row: first.row, col: first.col, dmg: 0 });
        }
      }

      for (let ti = 0; ti < Dd.slots.length; ti++) {
        Dd.slots[ti].t = Math.max(0, Dd.slots[ti].t - ha.dmg[ti] * shield);
      }
      for (let ai = 0; ai < A.slots.length; ai++) {
        A.slots[ai].t = Math.max(0, A.slots[ai].t - hd.dmg[ai] * wallArchBonus);
      }

      const troopsA = sumSlotTroops(A.slots);
      const troopsD = sumSlotTroops(Dd.slots);
      const sumA = total(troopsA);
      const sumD = total(troopsD);
      const last = rounds[rounds.length - 1];
      const la = (last ? last.a : a0) - sumA;
      const ld = (last ? last.d : d0) - sumD;

      const critA = events.filter((ev) => ev.side === 'a' && ev.tag === 'crit').length;
      const critD = events.filter((ev) => ev.side === 'd' && ev.tag === 'crit').length;
      const ratioA = la / Math.max(1, a0);
      const ratioD = ld / Math.max(1, d0);
      A.morale = Math.max(40, Math.min(120, Math.round(A.morale + (ratioD > ratioA ? 4 : -6) + critA * 3)));
      Dd.morale = Math.max(40, Math.min(120, Math.round(Dd.morale + (ratioA > ratioD ? 4 : -6) + critD * 3)));

      rounds.push({
        la, ld, a: sumA, d: sumD, troopsA, troopsD,
        wall: Math.round(wall),
        moraleA: A.morale, moraleD: Dd.morale,
        slotsA: snapshotSlots(A.slots),
        slotsD: snapshotSlots(Dd.slots),
        events: events.slice(0, 4)
      });

      const aRem = A.slots.reduce((s, x) => s + x.t, 0);
      const dRem = Dd.slots.reduce((s, x) => s + x.t, 0);
      const aBroke = aRem < 0.5 || a0 - aRem > a0 * RULE.breakAt;
      const dBroke = dRem < 0.5 || (d0 > 0 && d0 - dRem > d0 * RULE.breakAt);
      if (d0 === 0 || (dBroke && !aBroke)) { win = 'a'; break; }
      if (aBroke) { win = 'd'; break; }
      if (dBroke) { win = 'a'; break; }
    }

    if (d0 === 0) win = 'a';
    const leftA = sumSlotTroops(A.slots);
    const leftD = sumSlotTroops(Dd.slots);
    if (!total(leftA)) win = 'd';
    return {
      win,
      battleMode,
      env,
      rounds,
      lossA: a0 - total(leftA),
      lossD: d0 - total(leftD),
      left: { a: leftA, d: leftD },
      wallLeft: Math.round(wall)
    };
  }

  const api = { GRID, UNITS, KINDS, ENV_TAGS, zero, total, addTo, defRows, defaultSlots, normalizeSlots, battle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WAR_BATTLE = api;
})(typeof window === 'undefined' ? globalThis : window);
