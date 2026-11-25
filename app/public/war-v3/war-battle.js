/* 荆紫关 V3 · 战场格子布阵（8人编组 / 攻城内外防线）与可复现随机战斗引擎（前后端同构） */
(function (root) {
  'use strict';

  const GRID = { rows: 4, cols: 5, maxSquad: 24 };
  // 城墙是守方第 2 排。兵阵坐标沿用旧存档的连续行号，不包含墙位。
  const gridRows = (side, mode) => GRID.rows - (side === 'd' && mode === 'siege' ? 1 : 0);
  const validRow = (row, rows = GRID.rows) => Number.isInteger(row) && row >= 0 && row < rows;
  const validCell = (row, col, rows = GRID.rows) => validRow(row, rows) && validRow(col, GRID.cols);
  const SQUAD_SIZE = 8;
  const SIEGE_WALL_ROUNDS = 10;
  const MAX_ROUNDS = 64;
  const UNITS = {
    spear: { name: '枪兵', cost: 25, atk: 3, hp: 12, range: 1, speed: 1, wall: 0.42, row: 0 },
    cav: { name: '骑兵', cost: 50, atk: 4.5, hp: 14, range: 2, speed: 1.4, wall: 0.28, row: 0 },
    arch: { name: '弓兵', cost: 32, atk: 3.5, hp: 8, range: 4, speed: 1, wall: 0.32, row: 2 },
    siege: { name: '攻城车', cost: 100, atk: 1.1, hp: 16, range: 1, speed: 0.7, wall: 9.5, row: 1 }
  };
  const KINDS = Object.keys(UNITS);
  const BEATS = { spear: 'cav', cav: 'arch', arch: 'spear' };
  const COL_ORDER = [2, 1, 3, 0, 4];
  const WING_ORDER = [0, 4, 1, 3, 2];
  const ENV_TAGS = [
    { id: 'flat', name: '平川列阵', tip: '地势平坦 · 常规交锋' },
    { id: 'tailwind', name: '顺风利矢', tip: '风助箭势 · 弓兵伤害 +10%' },
    { id: 'mud', name: '湿土滞骑', tip: '泥泞阻马 · 骑兵 -8% / 枪兵 +6%' },
    { id: 'highland', name: '险隘固守', tip: '有工事时，攻方命中率下降' },
    { id: 'drum', name: '擂鼓助威', tip: '军鼓震天 · 双方初始士气 +10' }
  ];

  const zero = () => ({ spear: 0, cav: 0, arch: 0, siege: 0 });
  const total = (o) => KINDS.reduce((s, k) => s + ((o && o[k]) || 0), 0);
  function marchPace(troops) {
    const speeds = KINDS.filter((kind) => troops?.[kind] > 0).map((kind) => UNITS[kind].speed);
    return speeds.length ? Math.min(...speeds) : 1;
  }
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

  // 独立命中检定。四次检定用平均火力折算，避免整队伤害单次归零。
  function strikeMultiplier(random, hitChance) {
    let hits = 0;
    for (let strike = 0; strike < 4; strike++) {
      if (random() < hitChance) hits++;
    }
    return 0.82 + hits * 0.075;
  }

  function mult(a, t) {
    if (a === 'siege') return 0.5;
    if (t === 'siege') return 1.2;
    return BEATS[a] === t ? 1.65 : BEATS[t] === a ? 0.68 : 1;
  }

  // 每排的出手力度：前排全力；中排六成（攻城车全力，守城方城内第1排弓兵凭城头全力）；后排弓兵全力，其余三成
  function rowPow(k, r, isSiegeInnerArch) {
    if (r === 0) return 1;
    if (r === 1) return (k === 'siege' || isSiegeInnerArch) ? 1 : 0.62;
    return k === 'arch' ? (r === 2 ? 1 : 0.85) : (r === 2 ? 0.3 : 0.2);
  }

  function defaultSlots(troops, rows) {
    return groupSlots(troops, { rows, capacity: Infinity });
  }

  function groupCapacity(troops, maxCells) {
    let capacity = Math.max(SQUAD_SIZE, Math.ceil(total(troops) / maxCells));
    while (KINDS.reduce((count, kind) => count + Math.ceil((troops?.[kind] || 0) / capacity), 0) > maxCells) {
      capacity++;
    }
    return capacity;
  }

  function groupSlots(troops, opts = {}) {
    if (total(troops) <= 0) return [];
    const mode = opts.mode || 'default';
    const rowCount = opts.rowCount ?? (mode === 'inner' || mode === 'outer' || opts.innerOnly ? 3 : GRID.rows);
    const availableRows = Array.from({ length: rowCount }, (_, row) => row)
      .filter((row) => row !== 0 || (mode !== 'inner' && !opts.innerOnly));
    const unitCap = opts.capacity ?? groupCapacity(troops, availableRows.length * GRID.cols);
    const rMap = {
      ...defRows(),
      ...(mode === 'inner' ? { spear: 1, cav: 1, arch: 2, siege: 1 } : {}),
      ...(mode === 'outer' ? { spear: 0, cav: 0, arch: 1, siege: 1 } : {}),
      ...(opts.rows || {})
    };

    const chunks = [];
    for (const kind of ['spear', 'cav', 'siege', 'arch']) {
      let rem = Math.round((troops && troops[kind]) || 0);
      while (rem > 0) {
        const take = Math.min(unitCap, rem);
        chunks.push({ kind, count: take });
        rem -= take;
      }
    }

    const used = new Set();
    const out = [];
    const rng = opts.seed != null ? mulberry32(opts.seed >>> 0) : Math.random;

    if (mode === 'random') {
      const cells = [];
      for (const r of availableRows) for (let c = 0; c < GRID.cols; c++) cells.push([r, c]);
      for (let i = cells.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [cells[i], cells[j]] = [cells[j], cells[i]];
      }
      chunks.forEach((ch, idx) => {
        const [row, col] = cells[idx];
        out.push({ kind: ch.kind, count: ch.count, row, col });
      });
      return out;
    }

    const rowOrderFor = (kind) => {
      const preferred = validRow(rMap[kind], rowCount) ? rMap[kind] : UNITS[kind].row;
      return [...availableRows].sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
    };

    for (const ch of chunks) {
      const cols = ch.kind === 'cav' ? WING_ORDER : COL_ORDER;
      const rows = rowOrderFor(ch.kind);
      let placed = false;
      for (const r of rows) {
        for (const c of cols) {
          const key = r + ':' + c;
          if (!used.has(key)) {
            used.add(key);
            out.push({ kind: ch.kind, count: ch.count, row: r, col: c });
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }
    return out;
  }

  function normalizeSlots(side, rowCount = GRID.rows) {
    const troops = addTo(zero(), side && side.troops);
    const rows = { ...defRows(), ...(side && side.rows) };
    if (Array.isArray(side && side.slots) && side.slots.length) {
      const clean = side.slots
        .filter((s) => s && KINDS.includes(s.kind) && Number(s.count) > 0 &&
          validCell(s.row, s.col, rowCount))
        .map((s) => ({ kind: s.kind, count: Number(s.count), row: s.row, col: s.col }));
      if (clean.length) return clean;
    }
    return groupSlots(troops, { rows, rowCount, capacity: Infinity });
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
   * d 另有 wall（城墙耐久）、mode（'camp'|'siege'）、def（地形减伤，1=常规）
   * 攻城模式 (siege)：
   *   - 守方 row 0 视作「城外迎敌阵地」，row 1/2 视作「城内固守阵地」；
   *   - 城墙完好时城内守军受掩护。攻城车从未被城外守军占据的路线推近城墙撞击；
   *   - 破墙后继续交战，直到一方没有可作战编队。守军无法接战时，未破城的攻方撤军。
   */
  function battle(a, d, seed) {
    const R = mulberry32(seed >>> 0);
    const env = pickEnv(R);
    const battleMode = d.mode || ((d.wall || 0) >= 80 ? 'siege' : 'camp');
    const moraleBoost = env.id === 'drum' ? 10 : 0;
    const deploy = (slots) => slots.map((s) => ({ ...s, line: s.row, t: s.count }));
    const initSlotsA = deploy(normalizeSlots(a));
    const initSlotsD = deploy(normalizeSlots(d, gridRows('d', battleMode)));
    const A = { slots: initSlotsA, supply: a.hungry ? 0.7 : 1, morale: (a.hungry ? 78 : 100) + moraleBoost };
    const Dd = { slots: initSlotsD, supply: d.hungry ? 0.7 : 1, morale: (d.hungry ? 78 : 100) + moraleBoost };
    const a0 = total(sumSlotTroops(A.slots));
    const d0 = total(sumSlotTroops(Dd.slots));
    let wall = Math.max(0, d.wall || 0);
    const def = d.def || 1;
    const rounds = [];

    const frontRow = (S) => {
      for (let r = 0; r < GRID.rows; r++) {
        if (S.slots.some((s) => s.line === r && s.t >= 0.5)) return r;
      }
      return -1;
    };
    const nextRow = (S, r) => {
      for (let q = r + 1; q < GRID.rows; q++) {
        if (S.slots.some((s) => s.line === q && s.t >= 0.5)) return q;
      }
      return -1;
    };

    const rangedUnit = (s) => s.kind === 'arch';
    function inRange(s, target, sf, tf, crossingWall) {
      const depth = 1 + s.line - sf + target.line - tf + Number(crossingWall);
      if (rangedUnit(s)) return Math.max(depth, Math.abs(target.col - s.col)) <= UNITS[s.kind].range;
      return !crossingWall && depth <= UNITS[s.kind].range;
    }

    function closestTarget(unit, candidates, engaged) {
      // Prefer the shortest approach. Use the less crowded target when two
      // formations are equally close across the line.
      return candidates.reduce((best, target) => {
        if (!best) return target;
        const distance = Math.abs(target.col - unit.col) - Math.abs(best.col - unit.col);
        return distance < 0 || (distance === 0 && (engaged.get(target) || 0) < (engaged.get(best) || 0))
          ? target : best;
      }, null);
    }

    function reinforce(S, front) {
      if (front < 0) return;
      const living = S.slots.filter((s) => s.t >= 0.5);
      const occupied = new Set(living.filter((s) => s.line === front).map((s) => s.col));
      const reserves = living.filter((s) => s.line > front && !rangedUnit(s)).sort((a, b) => a.line - b.line);
      for (const s of reserves) {
        if (occupied.has(s.col)) continue;
        s.line = front;
        occupied.add(s.col);
      }
    }

    function hit(S, T, sideTag, attackingWall) {
      const dmg = new Array(T.slots.length).fill(0);
      let wallDmg = 0;
      const events = [];
      const shots = [];
      const contacts = [];
      const sf = frontRow(S);
      const tf = frontRow(T);
      const intactSiege = battleMode === 'siege' && wall > 0;
      const outerDefAlive = attackingWall && intactSiege && tf === 0;
      const wallBlocksMelee = attackingWall && intactSiege && !outerDefAlive;

      const moraleMul = 0.92 + ((S.morale - 40) / 80) * 0.16;
      const frontEnemies = tf >= 0 ? T.slots.filter((e) => e.line === tf && e.t >= 0.5) : [];
      const frontAllies = new Set(S.slots.filter((s) => s.line === sf && s.t >= 0.5).map((s) => s.col));
      const rear = tf < 0 ? -1 : nextRow(T, tf);
      const engaged = new Map();
      const leadRams = new Map();
      if (attackingWall && intactSiege) {
        for (const s of S.slots) {
          if (s.kind !== 'siege' || s.t < 0.5) continue;
          if (!leadRams.has(s.col) || s.line < leadRams.get(s.col).line) leadRams.set(s.col, s);
        }
      }

      for (const s of S.slots) {
        const n = s.t;
        if (n < 0.5) continue;
        const unit = UNITS[s.kind];
        const ranged = rangedUnit(s);
        const depth = s.line - sf;
        const highGround = attackingWall && env.id === 'highland' && (d.wall > 0 || def < 1);
        const variance = strikeMultiplier(R, highGround ? 0.45 : 0.60);
        const envMul = (env.id === 'tailwind' && s.kind === 'arch') ? 1.10
          : (env.id === 'mud' && s.kind === 'cav') ? 0.92
          : (env.id === 'mud' && s.kind === 'spear') ? 1.06 : 1;

        const crossesWall = (e) => intactSiege && (attackingWall ? e.row > 0 : s.row > 0);
        const canReach = (e) => inRange(s, e, sf, tf, crossesWall(e));
        const laneBlocked = frontEnemies.some((e) => e.col === s.col);
        const rearTarget = s.kind === 'cav' && depth === 0 && !laneBlocked && rear >= 0
          ? closestTarget(s, T.slots.filter((e) => e.line === rear && e.t >= 0.5 && Math.abs(e.col - s.col) <= 1 && canReach(e)), engaged)
          : null;
        const meleeTarget = ranged ? null : rearTarget || closestTarget(s, frontEnemies
          .filter(e => canReach(e) && (!depth || (!frontAllies.has(s.col) && !frontAllies.has(e.col)))), engaged);
        const onWing = s.col === 0 || s.col === 4;
        const isFlank = !!rearTarget || (!wallBlocksMelee && !!meleeTarget && !laneBlocked &&
          (s.kind === 'cav' || (s.kind === 'spear' && onWing)));
        const flankMul = s.kind === 'cav' && isFlank ? 1.18 : isFlank ? 1.08 : 1;

        const isSiegeInnerArch = sideTag === 'd' && battleMode === 'siege' && wall > 0 && s.kind === 'arch' && s.row >= 1;
        const critRate = (s.kind === 'cav' && isFlank ? 0.22 : s.kind === 'arch' && (s.row === 2 || isSiegeInnerArch) ? 0.18 : 0.12) * (S.morale / 100);
        const isCrit = R() < critRate;
        const critMul = isCrit ? 1.38 : 1;

        const rPow = rowPow(s.kind, s.row, isSiegeInnerArch);
        const f = n * unit.atk * rPow * S.supply * variance * envMul * flankMul * critMul * moraleMul;

        const ram = s.kind === 'siege' && intactSiege;
        // 撞车能从相邻梯队推到城脚。能否进场取决于该路线上有没有迎敌部队。
        const wallApproach = ram ? leadRams.get(s.col) === s && (!outerDefAlive || !laneBlocked) && depth <= (outerDefAlive ? 1 : 2)
          : unit.range >= 1 + depth + Number(outerDefAlive);
        const hitsWall = attackingWall && wall > 0 && wallApproach;
        if (hitsWall) {
          // 城外无敌军阻拦时，近战兵力直抵城门下集中撞击/登城破防；若有城外守军迎战则部分火力受阻
          const focusWall = wallBlocksMelee && s.kind !== 'arch' ? 1.65 : (outerDefAlive && s.kind !== 'siege' ? 0.72 : 1);
          const posWallMul = s.kind === 'siege' ? (s.row <= 1 ? 1 : 0.65) : rPow;
          wallDmg += n * unit.wall * posWallMul * focusWall * S.supply * (0.85 + 0.3 * R()) * (isCrit && s.kind === 'siege' ? 1.25 : 1);
          if (ram) {
            contacts.push([sideTag, s.row, s.col, -1, s.col]);
            continue;
          }
        }

        let bestTarget = null;
        const targets = ranged ? frontEnemies.filter(canReach) : meleeTarget ? [meleeTarget] : [];
        const weighted = targets.map(e => ({ e, weight: e.t / (1 + Math.abs(e.col - s.col) * 0.65) }));
        const weightSum = weighted.reduce((sum, item) => sum + item.weight, 0);
        for (const { e, weight } of weighted) {
          const overWallFactor = attackingWall && intactSiege && e.row > 0 ? 0.76 : 1;
          let braceMul = 1;
          const braced = e.kind === 'spear' && e.row === 0 && (s.kind === 'spear' || s.kind === 'cav') && R() < 0.16;
          if (braced) {
            braceMul = 0.75;
            if (events.length < 6) events.push({ side: sideTag === 'a' ? 'd' : 'a', tag: 'brace', kind: e.kind, row: e.row, col: e.col, dmg: 0 });
          }
          const deal = (f * overWallFactor * (weight / weightSum) * mult(s.kind, e.kind) * braceMul) / UNITS[e.kind].hp;
          dmg[T.slots.indexOf(e)] += deal;
          if (!bestTarget || deal > bestTarget.deal) bestTarget = { e, deal };
        }
        if (hitsWall && intactSiege && !bestTarget && (ranged || wallBlocksMelee)) {
          (ranged ? shots : contacts).push([sideTag, s.row, s.col, -1, s.col]);
        } else if (bestTarget) {
          const target = bestTarget.e;
          const trace = [sideTag, s.row, s.col, target.row, target.col];
          if (rearTarget) trace.push(s.col);
          (ranged ? shots : contacts).push(trace);
          if (!ranged) engaged.set(target, (engaged.get(target) || 0) + 1);
        }
        const volley = tf >= 0 && s.kind === 'arch' && (s.row === 2 || isSiegeInnerArch) && !isCrit && R() < 0.16;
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
      return { dmg, wallDmg, events, shots, contacts };
    }

    let win = 'd', outcome = 'attacker-withdrew';
    for (let i = 0; i < MAX_ROUNDS; i++) {
      const frontA = frontRow(A), frontD = frontRow(Dd);
      const ranks = [['a', A], ['d', Dd]].flatMap(([side, S]) => S.slots
        .filter((s) => s.t >= 0.5 && s.line !== s.row).map((s) => [side, s.row, s.col, s.line]));
      const ha = hit(A, Dd, 'a', true);
      const hd = hit(Dd, A, 'd', false);
      const curD = sumSlotTroops(Dd.slots);
      const curDTotal = Math.max(1, total(curD));
      const wallArchBonus = (battleMode === 'siege' && wall > 0 && curD.arch >= 0.5)
        ? 1 + 0.12 * (curD.arch / curDTotal) : 1;

      const wallBefore = wall;
      wall = Math.max(0, wall - Math.min(ha.wallDmg, d.breachLimit ?? Infinity));
      const events = ha.events.concat(hd.events);
      if (wallBefore > 0 && wall === 0) {
        events.unshift({ side: 'a', tag: 'siege_break', kind: 'siege', row: 1, col: 2, targetRow: 1, targetCol: 2, dmg: Math.round(wallBefore) });
        Dd.morale = Math.max(40, Dd.morale - 10);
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
        const slotD = Dd.slots[ti];
        // 攻城战：城外迎敌 (row 0) 仅受城下地利轻度掩护；城内固守 (row >= 1) 在城破前受坚城大幅减伤
        let slotWallShield = 1;
        if (wallBefore > 0) {
          if (battleMode === 'siege') {
            slotWallShield = slotD.row === 0 ? 0.88 : 0.68;
          } else {
            slotWallShield = 0.93;
          }
        }
        slotD.t = Math.max(0, slotD.t - ha.dmg[ti] * slotWallShield * def);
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
        wall: Math.ceil(wall),
        moraleA: A.morale, moraleD: Dd.morale,
        slotsA: snapshotSlots(A.slots),
        slotsD: snapshotSlots(Dd.slots),
        events: events.slice(0, 4),
        shots: ha.shots.concat(hd.shots),
        contacts: ha.contacts.concat(hd.contacts),
        ranks
      });

      const wallIntact = battleMode === 'siege' && wall > 0;
      if (!sumA) {
        outcome = 'attacker-defeated';
        break;
      }
      if (!sumD && !wallIntact) {
        win = 'a';
        outcome = d0 ? 'defender-defeated' : 'unguarded';
        break;
      }
      reinforce(A, frontA);
      if (!wallIntact) reinforce(Dd, frontD);
      const troopsInContact = ha.dmg.some((damage) => damage > 0) || hd.dmg.some((damage) => damage > 0);
      if (wallIntact && i + 1 >= SIEGE_WALL_ROUNDS && !troopsInContact) {
        outcome = 'wall-held';
        break;
      }
    }

    if (outcome === 'attacker-withdrew' && battleMode === 'siege' && wall > 0) outcome = 'wall-held';
    const leftA = sumSlotTroops(A.slots);
    const leftD = sumSlotTroops(Dd.slots);
    if (!total(leftA)) { win = 'd'; outcome = 'attacker-defeated'; }
    return {
      win,
      outcome,
      rulesVersion: 8,
      battleMode,
      env,
      rounds,
      lossA: a0 - total(leftA),
      lossD: d0 - total(leftD),
      left: { a: leftA, d: leftD },
      wallLeft: Math.ceil(wall)
    };
  }

  const api = {
    GRID, gridRows, validRow, validCell, groupCapacity, SQUAD_SIZE, UNITS, KINDS, ENV_TAGS,
    zero, total, addTo, marchPace, defRows, defaultSlots, groupSlots, normalizeSlots, battle
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WAR_BATTLE = api;
})(typeof window === 'undefined' ? globalThis : window);
