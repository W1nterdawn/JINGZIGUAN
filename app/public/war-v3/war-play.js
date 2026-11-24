/* 荆紫关 V3 · 商会战争多层级交互指挥台与全屏战术战场控制器 */
(function () {
  'use strict';

  const get = (id) => document.getElementById(id);
  const UI = window.WAR_UI;
  const B = window.WAR_BATTLE;
  const html = UI.esc;
  const ico = UI.ico;
  const KINDS = UI.KINDS;
  const total = (troops) => Object.values(troops || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const number = (n) => Number(n || 0).toLocaleString('zh-CN');

  const TITLES = { spear: '枪兵', cav: '骑兵', arch: '弓兵', siege: '攻城车' };
  const ROWS_DEFAULT = { spear: 0, cav: 0, arch: 2, siege: 1 };
  const ROW_NAMES = ['前锋', '中军', '后阵'];
  const COL_NAMES = ['上翼', '上中', '中路', '下中', '下翼'];
  const STATUSES = { marching: '行军', transferring: '调兵', returning: '撤回', ready: '待战', victory: '占领待驻' };
  const SITE_ICONS = {
    city: 'city', camp: 'camp', pass: 'pass', fort: 'fort',
    mine: 'mine', farm: 'farm', granary: 'granary', outpost: 'watchtower',
    streetfront: 'shop', homestead: 'hall', farmstead: 'farm',
    waterfort: 'pass', bastion: 'fort', muster: 'camp', relay: 'shop',
    village: 'farm', hamlet: 'hall', workshop: 'mine', courtyard: 'hall', shop: 'shop'
  };
  const OFFICE_TITLE = { fund: '商会战资', territory: '战区据点', orders: '军令调度', reports: '战报档案', ranking: '赛季排行' };
  const OFFICE_ICONS = { fund: 'hall', territory: 'compass', orders: 'flag', reports: 'scroll', ranking: 'trophy' };
  const EVENT_LABELS = {
    crit: { text: '暴击', cls: 'is-crit', icon: 'crit' },
    flank: { text: '侧翼突袭', cls: 'is-flank', icon: 'flank' },
    brace: { text: '枪阵格挡', cls: 'is-brace', icon: 'brace' },
    volley: { text: '齐射压制', cls: 'is-volley', icon: 'volley' },
    rally: { text: '鼓舞士气', cls: 'is-rally', icon: 'rally' },
    siege_break: { text: '城防破毁', cls: 'is-siege_break', icon: 'siege' }
  };

  const localDate = (time) => new Date(time).toLocaleString('zh-CN', {
    timeZone: 'Asia/Singapore', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  });
  const endpoint = '/api/war-v3';
  const economyLink = '<a class="w-btn is-primary is-full" href="/"><span class="w-btn-t"><strong>前往经济地图</strong><small>加入或创建商会后参战</small></span></a>';

  // Build quick index of all settlement parcels from WAR_BASE_MAP so all 700+ buildings are interactive
  const BASE = window.WAR_BASE_MAP || {};
  const NPC_META = new Map((BASE.npcPlots || []).map((p) => [p.pid, p]));
  const PRESET_META = new Map((BASE.presetPlots || []).map((p) => [p.pid, p]));

  let state, app, selected, page = 'fund', plotView = 'overview', field, encounter, playback, busy = false, timer;
  let district = 'guzhen', directory = 'sites';
  let selectedCell = null;
  let activeBrush = 'spear';
  let replaySpeed = 1, replayPaused = false, replayIndex = 0, activeReport = null;
  let transport = 0;

  function notice(text) {
    if (get('warBattle').open) {
      const hint = get('warFieldHint');
      if (hint && text) { hint.hidden = false; hint.textContent = text; }
      return;
    }
    const targetId = get('warOffice').open ? 'warOfficeNotice' : 'warNotice';
    const el = get(targetId);
    if (el) el.textContent = text || '';
  }

  function cloneSlots(slots) {
    return (slots || []).map((s) => ({ kind: s.kind, row: s.row, col: s.col, count: s.count }));
  }

  function slotsToTroops(slots) {
    const t = B.zero();
    for (const s of (slots || [])) {
      if (KINDS.includes(s.kind) && s.count > 0) t[s.kind] += s.count;
    }
    return t;
  }

  function applyPreset(preset, troops) {
    if (!total(troops)) return [];
    if (preset === 'inner') return B.groupSlots(troops, { mode: 'inner' });
    if (preset === 'outer') return B.groupSlots(troops, { mode: 'outer' });
    if (preset === 'random') return B.groupSlots(troops, { mode: 'random' });
    return B.groupSlots(troops, { mode: 'default', rows: ROWS_DEFAULT });
  }

  function defaultBrushFor(pool, slots) {
    const placed = slotsToTroops(slots);
    const order = ['spear', 'arch', 'cav', 'siege'];
    return order.find((k) => (pool[k] || 0) - (placed[k] || 0) > 0) ||
      order.find((k) => (pool[k] || 0) > 0) || 'spear';
  }

  function fillRemainingGroups(slots, pool) {
    const out = cloneSlots(slots);
    const placed = slotsToTroops(out);
    const remTroops = B.zero();
    let hasRem = false;
    for (const k of KINDS) {
      remTroops[k] = Math.max(0, (pool[k] || 0) - (placed[k] || 0));
      if (remTroops[k] > 0) hasRem = true;
    }
    if (!hasRem) return out;
    const maxCells = B.GRID.rows * B.GRID.cols;
    const cap = Math.max(B.SQUAD_SIZE || 8, Math.ceil(total(pool) / (maxCells - 2)));
    const used = new Set(out.map((s) => s.row + ':' + s.col));
    for (const k of ['spear', 'cav', 'siege', 'arch']) {
      let rem = remTroops[k];
      while (rem > 0) {
        const take = Math.min(cap, rem);
        let put = false;
        for (const r of [ROWS_DEFAULT[k] ?? 1, 1, 2, 0]) {
          for (const c of [2, 1, 3, 0, 4]) {
            if (!used.has(r + ':' + c)) {
              used.add(r + ':' + c);
              out.push({ kind: k, count: take, row: r, col: c });
              put = true;
              break;
            }
          }
          if (put) break;
        }
        if (!put) {
          const same = out.find((s) => s.kind === k);
          if (same) same.count += take;
        }
        rem -= take;
      }
    }
    return out;
  }

  function factionObj(fid) {
    const D = window.WAR_DATA;
    return (D && D.FACTIONS && (D.FACTIONS[fid] || D.FACTIONS.neutral)) || { short: '守备', name: '丹江地方守备', css: '#5c6e7e' };
  }

  function sideColor(sideId) {
    if (!state || !sideId) return '#5c6e7e';
    const palette = ['#2c7cb8', '#cf4636', '#bf841d', '#2ea37b', '#8b5cf6'];
    const idx = state.sides.findIndex((s) => s.id === sideId);
    return idx >= 0 ? palette[idx % palette.length] : '#5c6e7e';
  }

  const timeLeft = (time) => `<span data-war-at="${time}"></span>`;
  const siteFor = (id) => state?.sites?.find((site) => site.id === id);
  const districtName = (id) => state?.districts?.find((area) => area.id === id)?.name || (id === 'all' ? '全图' : id === 'guzhen' ? '古镇区' : id === 'hexi' ? '河西区' : id === 'hedong' ? '河东区' : '');
  const ownerName = (site) => {
    const s = state.sides.find((side) => side.id === site.owner);
    if (s) return s.name;
    if (site.npc) return factionObj(site.npc).name;
    return '丹江地方守备';
  };
  const ownerColor = (site) => site.owner ? sideColor(site.owner) : factionObj(site.npc).css;
  const mySide = () => state?.me?.side?.id;
  const battleModeFor = (type) => ['city', 'pass', 'fort'].includes(type) ? 'siege' : 'camp';
  const terrainLabel = (t) => t === 'lot' ? '临街铺地' : t === 'field' ? '平川耕地' : '山麓坡地';

  function update(data, force) {
    state = data;
    const side = state.me?.side;
    const chip = (key, label, value, warn = false) =>
      `<span class="war-chip${warn ? ' warn' : ''}" title="${label}">${ico(key)}<small>${label}</small><b>${html(value)}</b></span>`;
    get('warBalance').innerHTML = side
      ? chip('gold', '战金', number(side.gold)) +
        chip('grain', side.hungry ? '断粮' : '军粮', number(side.grain) + '/' + number(side.storage), side.hungry) +
        chip('ore', '矿石', number(side.ore))
      : chip('hall', '', state.me?.chamber || '访客');

    const readyArmies = state.armies.filter((army) => army.canOrder && army.status === 'ready');
    const active = state.armies.filter((army) => army.canOrder || army.side !== side?.id).length;
    get('warArmyCount').textContent = active || '';
    get('warSeason').textContent = '赛季至 ' + localDate(state.ends);

    const readyBanner = get('warReadyBanner');
    if (readyArmies.length) {
      const first = readyArmies[0];
      const target = siteFor(first.to);
      readyBanner.hidden = false;
      readyBanner.innerHTML = `<button type="button" class="war-ready-pill" data-war-action="battle" data-id="${html(first.id)}">${ico('sword')}<span>${html(target?.name || '目标')} · 部队待战 · 进入战场</span></button>`;
    } else {
      readyBanner.hidden = true;
      readyBanner.innerHTML = '';
    }

    app?.setWarSites(state);
    if (selected && (force || !get('warPlot').contains(document.activeElement))) renderPlot();
    if (get('warOffice').open && (force || !get('warOfficeBody').contains(document.activeElement))) renderOffice(page);
    if (encounter?.army && !busy && !state.armies.some((army) => army.id === encounter.army.id && army.status === 'ready')) {
      get('warFieldNotice').textContent = '部队状态已变更，请返回地图。';
      const launch = get('warFieldControls').querySelector('[data-war-action="submitBattle"]');
      if (launch) launch.disabled = true;
    }
    countdowns();
  }

  async function request(url, opts) {
    const response = await fetch(url, { cache: 'no-store', ...opts });
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('本地战争服务不可用');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '请求未成功');
    return data;
  }

  async function refresh(force) {
    const stamp = ++transport;
    const data = await request(endpoint);
    if (stamp === transport) update(data, force);
  }

  async function send(action, fields) {
    if (busy) return null;
    busy = true;
    ++transport;
    try {
      const options = {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-req-id': crypto.randomUUID().replaceAll('-', '') },
        body: JSON.stringify({ ...fields, action, season: state.start })
      };
      let data;
      try {
        data = await request(endpoint, options);
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        data = await request(endpoint, options);
      }
      if (data.replay) {
        await refresh(true);
        data = state;
      } else {
        update(data, true);
      }
      notice('');
      return data;
    } catch (error) {
      notice(error.message);
      return null;
    } finally {
      busy = false;
    }
  }

  function poll() {
    clearTimeout(timer);
    const active = state.armies.length || state.sites.some((site) => site.training);
    timer = setTimeout(async () => {
      if (!document.hidden && !busy) {
        try { await refresh(false); } catch (error) { notice(error.message); }
      }
      poll();
    }, active ? 3000 : 15000);
  }

  function countdowns() {
    for (const el of document.querySelectorAll('[data-war-at]')) {
      const sec = Math.max(0, Math.ceil((Number(el.dataset.warAt) - Date.now()) / 1000));
      el.textContent = sec >= 3600 ? Math.floor(sec / 3600) + '时' + Math.floor(sec / 60) % 60 + '分'
        : sec >= 60 ? Math.floor(sec / 60) + '分' + (sec % 60) + '秒' : sec + '秒';
    }
  }

  /* ================================================================
   * Slider & Cost Calculator
   * ================================================================ */
  function setStepperValue(form, kind, nextVal, maxOverride) {
    const range = form.elements[kind];
    if (!range) return;
    const card = range.closest('[data-step-kind]');
    const max = maxOverride != null ? maxOverride : Number(range.max || 0);
    const clamped = Math.max(0, Math.min(max, Math.round(Number(nextVal) || 0)));
    range.max = max;
    range.value = clamped;
    range.disabled = max <= 0;
    if (card) {
      card.classList.toggle('is-zero', max <= 0);
      for (const b of card.querySelectorAll('button')) b.disabled = max <= 0;
      const readout = card.querySelector(`[data-step-readout="${kind}"]`);
      if (readout) readout.textContent = clamped;
      const maxEl = card.querySelector(`[data-war-max="${kind}"]`);
      if (maxEl) maxEl.textContent = max;
    }
  }

  function setMax(form) {
    const site = siteFor(form.elements.from?.value);
    const box = form.querySelector('[data-unit-rows]');
    if (!site || !box) return;
    box.innerHTML = marchRows(site, form.dataset.warForm === 'transfer' ? 0 : 1);
    syncFormSummary(form);
  }

  const MARCH_CAP = 180;
  function subhead(title, right) {
    return `<div class="w-subhead">
      <button type="button" class="w-back-chip" data-war-action="plotView" data-id="overview">${ico('back')}<span>返回</span></button>
      <span class="w-subhead-title">${html(title)}</span>
      <span class="w-subhead-right">${right || ''}</span>
    </div>`;
  }
  // 按比例取兵，总数不超过单队上限
  function ratioValues(troops, ratio) {
    const want = Object.fromEntries(KINDS.map((k) => [k, Math.floor((troops[k] || 0) * ratio)]));
    const sum = total(want);
    if (sum <= MARCH_CAP) return want;
    const k2 = MARCH_CAP / sum;
    return Object.fromEntries(KINDS.map((k) => [k, Math.floor(want[k] * k2)]));
  }
  function marchRows(site, ratio) {
    const maxMap = Object.fromEntries(KINDS.map((k) => [k, Math.min(MARCH_CAP, site.troops[k] || 0)]));
    return UI.unitRows({ maxMap, values: ratioValues(site.troops, ratio), capLimit: MARCH_CAP });
  }
  function applyRatio(form, ratio) {
    const site = siteFor(form.elements.from?.value);
    if (form.dataset.warForm === 'recruit') {
      for (const k of KINDS) if (form.elements[k]) form.elements[k].value = 0;
    } else if (site) {
      const vals = ratioValues(site.troops, ratio);
      for (const k of KINDS) if (form.elements[k]) form.elements[k].value = vals[k];
    }
    syncFormSummary(form);
  }

  function syncFormSummary(form) {
    if (!form) return;
    let sumTroops = 0, gold = 0, grain = 0;
    for (const id of KINDS) {
      const inp = form.elements[id];
      const n = Math.max(0, Number(inp?.value || 0));
      const readout = form.querySelector(`[data-step-readout="${id}"]`);
      if (readout) readout.textContent = n;
      sumTroops += n;
      gold += n * state.rules.units[id].cost;
      grain += n * state.rules.foodCost[id];
    }
    const summary = form.querySelector('[data-form-summary]');
    if (!summary) return;
    const mode = form.dataset.warForm;
    if (mode === 'recruit') {
      summary.innerHTML = `<span>合计 <b>${sumTroops}</b> 兵</span><span>${ico('gold')}${number(gold)} ${ico('grain')}${number(grain)}</span>`;
      return;
    }
    const over = sumTroops > MARCH_CAP;
    const label = mode === 'transfer' ? '调兵' : form.dataset.instant === '1' ? '开战' : '出发';
    summary.disabled = !sumTroops || over;
    const text = summary.querySelector('span:last-child');
    if (text) text.textContent = over ? `单队最多 ${MARCH_CAP} 兵` : sumTroops ? `${label} · ${sumTroops} 兵` : '先选兵力';
  }

  /* ================================================================
   * Minimalist V2 .tile-card Popup (#plotCard) — 1 Header + 1 Button Row
   * ================================================================ */
  function renderPlot() {
    const area = get('warPlot');
    if (!selected) {
      get('plotCard').classList.remove('open');
      document.body.classList.remove('card-open');
      return;
    }
    get('pBuildArea').style.display = 'none';
    get('plotCard').classList.add('open');
    document.body.classList.add('card-open');

    const title = get('pTitle'), pill = get('pPill'), meta = get('pMeta'), desc = get('pDesc');
    desc.textContent = '';

    // Case A: Cultural Landmark (会馆 / 庙宇 / 集市 / 界碑) — 极简两行
    if (selected.hist) {
      const lm = selected.hist;
      const fac = factionObj(lm.faction || 'chushui');
      const iconKey = lm.kind === 'market' ? 'shop' : lm.kind === 'stele' ? 'stele' : 'guild';
      title.textContent = lm.name;
      get('pIcon').innerHTML = ico(iconKey);
      pill.textContent = fac.short;
      pill.style.background = fac.css;
      meta.textContent = `${districtName(lm.sector || 'guzhen')} · 古镇地标`;
      area.innerHTML = `<div class="w-acts">
        ${UI.actionBtn({ icon: 'drill', label: '演武', action: 'drillContext', id: 'guzhen/pass', tone: 'primary' })}
        ${UI.actionBtn({ icon: 'compass', label: '本区据点', action: 'openDistrict', id: 'guzhen', tone: 'neutral' })}
      </div>`;
      return;
    }

    // Case B: Town / Village Building (719+ 商坊/院落/农舍) — 极简两行
    if (selected.town) {
      const c = selected.town;
      const m = selected.npcMeta || {};
      const shop = c.shop || m.shop || 'homestead';
      const fac = factionObj(c.faction || m.faction || 'chushui');
      const bMeta = window.WAR_DATA?.BUILD_BY_ID[shop];
      const dist = m.district || c.district || 'guzhen';
      title.textContent = c.title || m.name || bMeta?.name || '古镇民居';
      get('pIcon').innerHTML = ico(SITE_ICONS[shop] || 'hall');
      pill.textContent = fac.short;
      pill.style.background = fac.css;
      meta.textContent = [districtName(dist), m.neighborhood, `${c.pw || 1}×${c.ph || 1}`].filter(Boolean).join(' · ');
      area.innerHTML = `<div class="w-acts">
        ${UI.actionBtn({ icon: 'drill', label: '演练', action: 'drillContext', id: `${dist}/${shop}`, tone: 'primary' })}
        ${UI.actionBtn({ icon: 'compass', label: '本区据点', action: 'openDistrict', id: dist, tone: 'neutral' })}
      </div>`;
      return;
    }

    const site = siteFor(selected.id);
    const plot = selected.plot;

    // Case C: Empty Buildable Plot (按格数显示紧凑建造按钮)
    if (!site && plot) {
      const size = plot.area || (plot.pw * plot.ph) || 1;
      const tierName = size >= 6 ? '大型城池地' : size >= 4 ? '中型要塞地' : size >= 2 ? '营地空地' : '前哨小地';
      title.textContent = (plot.neighborhood || '') + tierName;
      get('pIcon').innerHTML = ico('plot');
      pill.textContent = `${plot.pw || 1}×${plot.ph || 1} (${size}格)`;
      pill.style.background = size >= 6 ? '#c98a12' : '#2f9e78';
      meta.textContent = `${districtName(plot.district)} · 坐标 (${plot.x}, ${plot.y})`;

      const mine = state.sites.filter((s) => s.owner === mySide());
      const hasBase = mine.some((s) => state.rules.types[s.type]?.cap);
      const hasCamp = mine.some((s) => s.type === 'camp');

      if (!mySide()) {
        area.innerHTML = state.me
          ? UI.actionBtn({ icon: 'hall', label: '商会报名参战', action: 'office', id: 'fund', tone: 'primary', full: true })
          : economyLink;
        return;
      }

      const order = ['city', 'fort', 'camp', 'granary', 'outpost'];
      const btns = order.filter((id) => state.rules.build[id]).map((id) => {
        const spec = state.rules.build[id];
        const minArea = spec.minArea || 1;
        const ore = id === 'camp' && !hasCamp ? 0 : spec.ore;
        const small = size < minArea;
        const needBase = id !== 'camp' && !hasBase;
        const disabled = small || needBase;
        const costStr = small ? `需≥${minArea}格` : needBase ? '先建营地' : `${spec.gold}金${ore ? ' ' + ore + '矿' : ''}`;
        return `<button type="button" class="w-bp-btn" data-war-action="build" data-id="${plot.pid}/${id}"${disabled ? ' disabled' : ''}>
          ${ico(spec.model || id)}
          <span><b>${html(spec.name)}</b><small>${html(costStr)}</small></span>
        </button>`;
      }).join('');
      area.innerHTML = `<div class="w-bp-grid">${btns}</div>`;
      return;
    }

    if (!site) return;

    // Case D: Strategic Stronghold (营地 / 城池 / 要塞 / 关隘 / 粮仓 / 矿场)
    const rule = state.rules.types[site.type];
    const friendly = site.owner === mySide();
    const bMode = battleModeFor(site.type);

    title.textContent = site.name;
    get('pIcon').innerHTML = ico(SITE_ICONS[site.type] || 'hall');
    pill.textContent = friendly ? '我方' : rule.name;
    pill.style.background = friendly ? '#2f9e78' : ownerColor(site);
    meta.textContent = `${ownerName(site)} · 兵 ${total(site.troops)}${rule.cap ? '/' + rule.cap : ''} · 城防 ${site.wall}/${rule.wall}`;

    const candidates = state.sites.filter((s) => s.owner === mySide() && s.id !== site.id && total(s.troops) > 0);
    const activeArmy = state.armies.find((a) => a.canOrder);
    const readyAtSite = state.armies.filter((a) => a.to === site.id && a.canOrder);

    // Layer 2: Recruit
    if (plotView === 'recruit' && friendly && rule.cap) {
      const remCap = Math.max(0, rule.cap - total(site.troops));
      const maxMap = Object.fromEntries(KINDS.map((k) => [k, remCap]));
      area.innerHTML = subhead('募兵', `可募 ${remCap}`) +
        (site.training
          ? `<div class="w-cost-bar"><span>训练中</span><span>${timeLeft(site.training.at)}</span></div>`
          : `<form data-war-form="recruit" class="w-march">
              ${UI.unitRows({ maxMap, costs: state.rules.units, capLimit: remCap, showAll: true })}
              <div class="w-cost-bar" data-form-summary></div>
              <button type="submit" class="w-btn is-primary is-full">${ico('recruit')}<span>开始募兵</span></button>
            </form>`);
      const form = area.querySelector('form');
      if (form) syncFormSummary(form);
      countdowns();
      return;
    }

    // Layer 2: Dispatch / Instant Battle / Transfer
    if ((plotView === 'transfer' || plotView === 'march' || plotView === 'instantMarch') && candidates.length && !activeArmy) {
      const isInstant = plotView === 'instantMarch';
      const isTransfer = plotView === 'transfer';
      const bestSource = [...candidates].sort((a, b) => total(b.troops) - total(a.troops))[0];
      const modePill = isTransfer ? '' : `<em class="w-pill ${bMode === 'siege' ? 'is-siege' : 'is-camp'}">${bMode === 'siege' ? '攻城' : '野战'}</em>`;
      const source = candidates.length > 1
        ? `<label class="w-src">${ico('flag')}<select name="from">${candidates.map((s) => `<option value="${html(s.id)}"${s.id === bestSource.id ? ' selected' : ''}>${html(s.name)} · ${total(s.troops)} 兵</option>`).join('')}</select></label>`
        : `<div class="w-src">${ico('flag')}<span>${html(bestSource.name)} · ${total(bestSource.troops)} 兵</span><input type="hidden" name="from" value="${html(bestSource.id)}"></div>`;
      area.innerHTML = subhead(isTransfer ? '调兵' : '出征', modePill) +
        `<form data-war-form="${isTransfer ? 'transfer' : 'march'}" data-instant="${isInstant ? '1' : '0'}" class="w-march">
          <div class="w-src-row">${source}${UI.ratioChips()}</div>
          <div data-unit-rows>${marchRows(bestSource, isTransfer ? 0 : 1)}</div>
          <button type="submit" class="w-btn ${isTransfer ? 'is-primary' : 'is-attack'} is-full" data-form-summary>
            ${ico(isTransfer ? 'transfer' : 'sword')}<span>${isTransfer ? '调兵' : isInstant ? '开战' : '出发'}</span>
          </button>
        </form>`;
      syncFormSummary(area.querySelector('form'));
      return;
    }

    // Layer 1: Minimalist Chips + 2~3 Tactile Buttons
    const chipsHtml = total(site.troops) > 0 ? UI.unitChips(site.troops) : '';
    const readyHtml = readyAtSite.map((a) => armyCard(a, false)).join('');
    let acts = '';

    if (friendly) {
      const btns = [
        rule.cap ? UI.actionBtn({ icon: 'recruit', label: '募兵', action: 'plotView', id: 'recruit', tone: 'primary' }) : '',
        UI.actionBtn({ icon: 'defend', label: '布阵', action: 'defense', id: site.id }),
        candidates.length && !activeArmy ? UI.actionBtn({ icon: 'transfer', label: '调兵', action: 'plotView', id: 'transfer', tone: 'neutral' }) : '',
        site.wall < rule.wall ? UI.actionBtn({ icon: 'repair', label: '修缮', action: 'repair', id: site.id, tone: 'gold' }) : ''
      ].filter(Boolean);
      acts = `<div class="w-acts">${btns.join('')}</div>`;
    } else if (!mySide()) {
      acts = state.me ? UI.actionBtn({ icon: 'hall', label: '报名参战', action: 'office', id: 'fund', tone: 'primary', full: true }) : economyLink;
    } else if (!readyAtSite.length) {
      if (activeArmy) {
        acts = `<div class="w-acts">
          ${activeArmy.status === 'ready' ? UI.actionBtn({ icon: 'sword', label: '进入待战战场', action: 'battle', id: activeArmy.id, tone: 'attack' }) : ''}
          ${['ready', 'victory'].includes(activeArmy.status) ? UI.actionBtn({ icon: 'back', label: '撤回部队', action: 'withdraw', id: activeArmy.id, tone: 'neutral' }) : ''}
        </div>`;
      } else if (!candidates.length) {
        acts = UI.actionBtn({ icon: 'drill', label: '演练攻防', action: 'drillContext', id: `${site.district}/${site.type}`, tone: 'primary', full: true });
      } else {
        acts = `<div class="w-acts">
          ${(state.demo || state.playtest) ? UI.actionBtn({ icon: 'sword', label: bMode === 'siege' ? '攻城开战' : '立即开战', action: 'plotView', id: 'instantMarch', tone: 'attack' }) : ''}
          ${UI.actionBtn({ icon: 'march', label: '行军', action: 'plotView', id: 'march', tone: (state.demo || state.playtest) ? 'neutral' : 'attack' })}
        </div>`;
      }
    }

    area.innerHTML = [chipsHtml, readyHtml, acts].filter(Boolean).join('');
    countdowns();
  }

  function select(entry) {
    selected = entry;
    plotView = 'overview';
    renderPlot();
  }

  function armyCard(army, showName = true) {
    const target = siteFor(army.to);
    const mine = army.side === mySide();
    const btns = [];
    if (army.canOrder && army.status === 'ready') {
      btns.push(UI.actionBtn({ icon: 'sword', label: '进入战场', action: 'battle', id: army.id, tone: 'attack' }));
    }
    if (army.canOrder && ['ready', 'victory'].includes(army.status)) {
      if (target?.owner === mySide()) btns.push(UI.actionBtn({ icon: 'flag', label: '进驻据点', action: 'station', id: army.id, tone: 'primary' }));
      btns.push(UI.actionBtn({ icon: 'back', label: '撤回', action: 'withdraw', id: army.id }));
    }
    return `<div class="war-order">
      <div class="war-order-head">
        <span class="war-order-title">${ico(mine ? 'sword' : 'flag')}<span>${html(showName ? (target?.name || '') : '前沿待战部队')}</span></span>
        <span class="war-status-tag ${army.status === 'ready' ? 'is-ready' : ''}">${mine ? '' : '敌军 · '}${STATUSES[army.status]} · ${timeLeft(army.at)}</span>
      </div>
      ${UI.unitChips(army.troops)}
      ${btns.length ? `<div class="w-acts">${btns.join('')}</div>` : ''}
    </div>`;
  }

  /* ================================================================
   * War Office Dialog (#warOffice)
   * ================================================================ */
  function renderDirectory() {
    const areas = [{ id: 'all', name: '全图' }, ...state.districts];
    const visible = (item) => district === 'all' || item.district === district;
    const sites = state.sites.filter(visible).sort((a, b) =>
      Number(b.owner === mySide()) - Number(a.owner === mySide()) ||
      Number(b.type === 'city') - Number(a.type === 'city')
    );
    const empty = state.plots.filter((plot) => visible(plot) && !siteFor('p-' + plot.pid));
    const typeCounts = Object.entries(state.rules.types)
      .map(([id, type]) => [type.name, sites.filter((site) => site.type === id).length])
      .filter(([, count]) => count)
      .map(([name, count]) => `<span>${html(name)} ${count}</span>`).join('');

    const rows = directory === 'sites'
      ? sites.map((site) => UI.listRow({
          icon: SITE_ICONS[site.type] || 'hall',
          color: ownerColor(site),
          title: site.name,
          badge: state.rules.types[site.type].name,
          meta: `${ownerName(site)} · 兵力 ${total(site.troops)} · 城防 ${site.wall}`,
          right: '定位 ›',
          action: 'focusSite',
          id: site.id,
          tone: site.owner === mySide() ? 'mine' : 'enemy'
        })).join('')
      : empty.map((plot) => UI.listRow({
          icon: 'plot',
          title: (plot.neighborhood || '可建空地') + ` (${plot.pw || 1}×${plot.ph || 1})`,
          badge: (plot.area || 1) >= 6 ? '可筑城池' : (plot.area || 1) >= 4 ? '可建要塞' : '可建营地',
          meta: `${districtName(plot.district)} · ${plot.area || 1}格 · (${plot.x}, ${plot.y})`,
          right: '选址 ›',
          action: 'focusPlot',
          id: plot.pid
        })).join('');

    return UI.tabs(areas, district, 'district') +
      UI.tabs([
        { id: 'sites', label: '据点 ' + sites.length, icon: 'city' },
        { id: 'plots', label: '空地 ' + empty.length, icon: 'plot' }
      ], directory, 'directory') +
      (directory === 'sites' ? `<div class="war-site-counts">${typeCounts}</div>` : '') +
      `<div class="war-directory">${rows || '<p class="war-muted">本区暂无地块</p>'}</div>`;
  }

  function renderOffice(tab) {
    page = tab;
    const office = get('warOfficeBody');
    const side = state.me?.side;
    get('warOfficeTitle').textContent = OFFICE_TITLE[tab];
    get('warOfficeIcon').innerHTML = ico(OFFICE_ICONS[tab] || 'hall');
    const role = state.playtest && state.me ? (state.me.name || '指挥官') : '';
    get('warOfficeSubtitle').textContent = tab === 'territory' ? districtName(district)
      : [state.me?.chamber, role].filter(Boolean).join(' · ');
    for (const tabButton of get('warOfficeTabs').querySelectorAll('button')) {
      tabButton.classList.toggle('active', tabButton.dataset.id === tab);
    }

    if (tab === 'fund' && !state.me) {
      office.innerHTML = `<div class="w-card"><p class="war-muted">访客浏览模式 · 参战须在经济地图登录商会角色</p>${economyLink}</div>`;
    } else if (tab === 'fund' && !side) {
      office.innerHTML = state.me.chamber
        ? `<div class="w-card"><div class="w-card-head"><span>${html(state.me.chamber)}</span><span class="w-pill">未参战</span></div>
           ${state.me.leader ? UI.actionBtn({ icon: 'flag', label: '报名本季商会战', action: 'join', id: '', tone: 'primary', full: true }) : '<p class="war-muted">需由商会会长报名</p>'}</div>`
        : `<div class="w-card"><p class="war-muted">需先加入或创建商会</p>${economyLink}</div>`;
    } else if (tab === 'fund') {
      const resGrid = UI.statGrid([
        { icon: 'gold', label: '战金', value: number(side.gold), tone: 'gold' },
        { icon: 'grain', label: side.hungry ? '断粮警报' : '军粮/库容', value: `${number(side.grain)}/${number(side.storage)}`, pct: Math.round((side.grain / Math.max(1, side.storage)) * 100), tone: side.hungry ? 'warn' : 'good' },
        { icon: 'ore', label: '矿石', value: number(side.ore) }
      ], 3);
      const quickGold = [200, 500, 1000].map((v) =>
        UI.actionBtn({ icon: 'gold', label: `+${v} 金`, sub: '一键入库', action: 'quickGold', id: v, tone: 'gold', disabled: state.me.gold < v })
      ).join('');

      const spaceLeft = Math.max(0, side.storage - side.grain);
      const cropCards = state.me.crops.length
        ? `<div class="w-crop-grid">${state.me.crops.map((c) => {
            const fit = Math.min(c.quantity, Math.floor(spaceLeft / Math.max(1, c.food)));
            const qty = Math.max(1, Math.min(c.quantity, Math.max(1, Math.min(fit, 10))));
            return UI.actionBtn({
              icon: 'grain',
              label: `${c.name} ×${qty}`,
              sub: `+${qty * c.food} 军粮（存${c.quantity}）`,
              action: 'quickGrain',
              id: `${c.id}/${qty}`,
              disabled: fit <= 0
            });
          }).join('')}</div>`
        : '<p class="war-muted">行囊中暂无可转军粮的作物</p>';

      office.innerHTML = resGrid +
        `<form data-war-form="gold" class="w-card">
          <div class="w-card-head"><span>商会战金库</span><span class="w-pill">私金 ${number(state.me.gold)}</span></div>
          <div class="w-quick-row">${quickGold}</div>
          <div class="w-input-row"><input name="amount" type="number" min="1" max="${state.me.gold}" placeholder="自定义捐献金币数" required><button class="w-btn is-primary" type="submit">捐献</button></div>
        </form>
        <div class="w-card">
          <div class="w-card-head"><span>作物转军粮</span><span class="w-pill">余容 ${number(spaceLeft)}</span></div>
          ${cropCards}
        </div>`;
    } else if (tab === 'orders') {
      const drillBanner = `<div class="w-card"><div class="w-card-head"><span>沙盘演练</span><span class="w-pill">不耗实兵</span></div>
        <div class="w-acts">
          ${UI.actionBtn({ icon: 'camp', label: '营地野战', action: 'drillContext', id: 'guzhen/camp', tone: 'primary' })}
          ${UI.actionBtn({ icon: 'city', label: '城池攻防', action: 'drillContext', id: 'guzhen/city', tone: 'attack' })}
        </div></div>`;
      office.innerHTML = drillBanner + (state.armies.map((army) => armyCard(army)).join('') || '<div class="w-card"><p class="war-muted">暂无行军或待战部队，点击地图据点可立即开战。</p></div>');
    } else if (tab === 'territory') {
      office.innerHTML = renderDirectory();
    } else if (tab === 'reports') {
      office.innerHTML = state.reports.map((r) => `<div class="war-order">
        <div class="war-order-head">
          <span class="war-order-title">${ico('scroll')}<span>${html(r.target)}</span><em class="w-pill ${r.battleMode === 'siege' ? 'is-siege' : 'is-camp'}">${r.battleMode === 'siege' ? '城池战' : '营地战'}</em></span>
          <span class="war-status-tag ${r.win === 'a' ? 'is-win' : 'is-loss'}">${r.win === 'a' ? '攻方胜' : '守方胜'}</span>
        </div>
        <div class="w-acts">
          <small class="war-muted">${localDate(r.at)} · 攻损 ${r.lossA} · 守损 ${r.lossD}${r.env ? ' · ' + r.env.name : ''}</small>
          ${UI.actionBtn({ icon: 'play', label: '战况回放', action: 'report', id: r.id, tone: 'primary' })}
        </div>
      </div>`).join('') || '<div class="w-card"><p class="war-muted">暂无战报记录</p></div>';
    } else if (tab === 'ranking') {
      const table = (entries) => entries.length
        ? `<ol class="w-rank-list">${entries.map((row, idx) => `<li class="w-rank-row">
            <span class="w-rank-num">${idx + 1}</span>
            <div><strong>${html(row.name)}</strong><small class="w-row-meta">占地 ${number(row.holdings)} · 战功 ${number(row.contribution)}</small></div>
            <strong>${number(row.points)} 分</strong>
          </li>`).join('')}</ol>`
        : '<p class="war-muted">暂无参战商会</p>';
      office.innerHTML = `<div class="w-card"><div class="w-card-head"><span>本赛季积分榜</span><span class="w-pill">周一 00:00 结算</span></div>${table(state.ranking)}</div>` +
        state.history.map((season) => `<details class="w-card"><summary>${localDate(season.start)} 赛季</summary>${table(season.ranking)}</details>`).join('');
    }
    countdowns();
  }

  function openOffice(tab) {
    renderOffice(tab);
    if (!get('warOffice').open) get('warOffice').showModal();
  }

  /* ================================================================
   * 全屏《幻想之城》式一体化 3×5 战场控制器 (#warBattle + WarField)
   * ================================================================ */
  function showField(opts) {
    if (get('warOffice').open) get('warOffice').close();
    clearTimeout(playback);
    field?.dispose();
    get('warFieldPopups').innerHTML = '';
    const resEl = get('warFieldResult');
    resEl.hidden = true;
    resEl.innerHTML = '';
    get('warFieldEnv').hidden = true;
    get('warFieldNotice').textContent = '';
    if (!get('warBattle').open) get('warBattle').showModal();
    app?.setSuspended(true);

    field = window.WarField.create(get('warFieldViewport'), {
      battleMode: opts.battleMode || 'camp',
      editable: !!opts.editable,
      editableSide: opts.editableSide || 'a',
      initialBrush: activeBrush,
      onSlotsChange(nextSlots, nextBrush) {
        if (!encounter) return;
        const sideKey = encounter.editSide || (encounter.mode === 'defend' ? 'd' : 'a');
        encounter[sideKey].slots = nextSlots;
        encounter[sideKey].troops = slotsToTroops(nextSlots);
        if (nextBrush) activeBrush = nextBrush;
        syncFieldTopStats(
          { troops: encounter.a.pool || encounter.a.troops },
          { troops: encounter.d.pool || encounter.d.troops },
          encounter.target.wall, 0, 100, 100,
          { battleMode: encounter.battleMode, maxWall: encounter.maxWall, atkName: encounter.atkName, defName: encounter.target.name }
        );
        if (encounter.mode !== 'replay') renderPlacementDock();
      },
      onSelectionChange(cell, hintText) {
        selectedCell = cell;
        const hintEl = get('warFieldHint');
        if (hintText) {
          hintEl.hidden = false;
          hintEl.textContent = hintText;
        } else {
          hintEl.hidden = true;
        }
      }
    });
  }

  function setEnvPill(env) {
    const pill = get('warFieldEnv');
    if (!env) { pill.hidden = true; return; }
    pill.hidden = false;
    pill.innerHTML = ico('dice') + `<span>${html(env.name)} · ${html(env.tip)}</span>`;
  }

  function renderEventPopups(events) {
    const box = get('warFieldPopups');
    if (!events || !events.length) { box.innerHTML = ''; return; }
    box.innerHTML = events.map((ev) => {
      const cfg = EVENT_LABELS[ev.tag] || { text: ev.tag, cls: '', icon: 'dice' };
      const who = ev.side === 'a' ? '攻方' : '守方';
      const uName = TITLES[ev.kind] || '';
      const val = ev.dmg ? ` · -${ev.dmg}` : '';
      return `<span class="w-event-badge ${cfg.cls}">${ico(cfg.icon)}<span>${who}${uName} ${cfg.text}${val}</span></span>`;
    }).join('');
  }

  function syncFieldTopStats(a, d, wall, round = 0, moraleA = 100, moraleD = 100, meta = {}) {
    const target = encounter?.target || meta.target;
    const type = meta.type || target?.type || 'camp';
    const bMode = meta.battleMode || battleModeFor(type);
    const maxWall = meta.maxWall || (state?.rules?.types[type]?.wall) || Math.max(wall || 0, 1);
    const wallPct = Math.max(0, Math.min(100, Math.round(((wall || 0) / Math.max(1, maxWall)) * 100)));
    const atkName = meta.atkName || '攻方阵营';
    const defName = meta.defName || target?.name || '守方阵地';
    const aCount = total(a?.troops || slotsToTroops(a?.slots));
    const dCount = total(d?.troops || slotsToTroops(d?.slots));

    get('warFieldStats').innerHTML = `
      <div class="w-bf-side is-atk">
        <div class="w-bf-side-top">${ico('sword')}<b>${html(atkName)} · ${aCount}兵</b><span class="w-pill">${ico('morale')}${moraleA}</span></div>
        <div class="w-bf-bar is-morale"><i style="width:${Math.min(100, Math.round(moraleA / 1.2))}%"></i></div>
      </div>
      <div class="w-bf-center">
        <div class="w-bf-mode-row">
          <span class="w-pill ${bMode === 'siege' ? 'is-siege' : 'is-camp'}">${bMode === 'siege' ? '城池攻防' : '营地野战'}</span>
          <span class="w-bf-round">${round ? `第 ${round} 回合` : '战前布阵'}</span>
        </div>
        <div class="w-bf-bar is-wall"><i style="width:${wallPct}%"></i></div>
        <small style="color:var(--ink-dim);font-size:11px">${bMode === 'siege' ? '城墙耐久' : '营寨工事'} ${wall || 0}/${maxWall}</small>
      </div>
      <div class="w-bf-side is-def">
        <div class="w-bf-side-top"><span class="w-pill">${ico('morale')}${moraleD}</span><b>${html(defName)} · ${dCount}兵</b>${ico('shield')}</div>
        <div class="w-bf-bar is-morale"><i style="width:${Math.min(100, Math.round(moraleD / 1.2))}%"></i></div>
      </div>`;
  }

  function renderPlacementDock() {
    if (!encounter) return;
    const editSide = encounter.editSide || (encounter.mode === 'defend' ? 'd' : 'a');
    const isDefend = encounter.mode === 'defend';
    const sideObj = encounter[editSide];
    const pool = sideObj.pool || sideObj.troops;
    const slots = sideObj.slots || [];
    const placed = slotsToTroops(slots);
    const bMode = encounter.battleMode || battleModeFor(encounter.target?.type);

    const pickOrder = ['spear', 'arch', 'cav', 'siege'].filter((k) => (pool[k] || 0) > 0);
    if (pickOrder.length && !pickOrder.includes(activeBrush)) activeBrush = pickOrder[0];
    field?.setBrush?.(activeBrush);

    const unitCards = pickOrder.map((k) => {
      const rem = Math.max(0, (pool[k] || 0) - (placed[k] || 0));
      const isAct = activeBrush === k;
      return `<button type="button" class="w-unit-pick${isAct ? ' is-active' : ''}${rem === 0 ? ' is-full-placed' : ''}" data-war-action="pickBrush" data-id="${k}">
        ${ico(k)}
        <strong>${TITLES[k]}</strong>
        <em>×${rem > 0 ? rem : pool[k]}</em>
      </button>`;
    }).join('');

    const siegeDefBtns = (bMode === 'siege' && editSide === 'd')
      ? `<button type="button" class="w-dock-link" data-war-action="preset" data-id="inner">城内固守</button>
         <button type="button" class="w-dock-link" data-war-action="preset" data-id="outer">出城迎敌</button>`
      : '';

    const drillExtras = encounter.mode === 'drill'
      ? `<button type="button" class="w-dock-link" data-war-action="toggleDrillMode" data-id="${bMode === 'siege' ? 'camp' : 'siege'}">${bMode === 'siege' ? '营地野战' : '城池攻防'}</button>
         <button type="button" class="w-dock-link is-side" data-war-action="toggleDrillSide" data-id="">布阵:${editSide === 'a' ? '攻方' : '守方'}</button>`
      : '';

    const submitLabel = encounter.mode === 'drill' ? '开始战斗'
      : isDefend ? '保存布阵' : '开始战斗';
    const submitIcon = isDefend ? 'defend' : 'sword';
    const submitTone = isDefend ? 'primary' : 'attack';

    get('warFieldControls').innerHTML = `<div class="w-bf-dock">
      <div class="w-dock-left">
        ${UI.actionBtn({ icon: 'grid', label: '默认', action: 'preset', id: 'default' })}
        ${siegeDefBtns}
        <div class="w-unit-bar" role="group" aria-label="选择兵种按组布阵">${unitCards}</div>
      </div>
      <div class="w-dock-right">
        ${drillExtras}
        <button type="button" class="w-dock-link" data-war-action="clearBoard" data-id="">× 清空</button>
        <button type="button" class="w-dock-link" data-war-action="preset" data-id="random">⇄ 自动布阵</button>
        ${UI.actionBtn({ icon: submitIcon, label: submitLabel, action: 'submitBattle', id: '', tone: submitTone, disabled: !total(pool) })}
      </div>
    </div>`;

    const hintEl = get('warFieldHint');
    if (hintEl && hintEl.hidden) {
      hintEl.hidden = false;
      hintEl.textContent = (bMode === 'siege' && editSide === 'd')
        ? '选中兵种点击城外或城内大格，每格放置一组 8 人 · 城池耐久归零前城墙掩护城内守军'
        : '选中下方兵种点击战场大格（一组 8 人）· 点击已有兵组收回，拖拽可互换阵位';
    }
  }

  function enterBattle(army) {
    if (!army || army.status !== 'ready' || !army.canOrder) return;
    const target = siteFor(army.to);
    const bMode = battleModeFor(target.type);
    selectedCell = null;
    const aPool = { ...army.troops };
    const dPool = { ...target.troops };
    const aSlots = B.groupSlots(aPool, { mode: 'default', rows: ROWS_DEFAULT });
    const dSlots = B.groupSlots(dPool, { mode: bMode === 'siege' ? 'outer' : 'default', rows: ROWS_DEFAULT });
    const maxWall = state?.rules?.types[target.type]?.wall || Math.max(target.wall || 1, 1);
    const atkName = state.me?.chamber || '攻方';
    activeBrush = defaultBrushFor(aPool, []);

    encounter = {
      mode: 'fight',
      editSide: 'a',
      battleMode: bMode,
      atkName,
      army,
      target,
      maxWall,
      a: { pool: aPool, troops: slotsToTroops(aSlots), rows: { ...ROWS_DEFAULT }, slots: aSlots },
      d: { pool: dPool, troops: slotsToTroops(dSlots), rows: { ...ROWS_DEFAULT }, slots: dSlots }
    };
    showField({ battleMode: bMode, editable: true, editableSide: 'a' });
    syncFieldTopStats({ troops: aPool }, { troops: dPool }, target.wall, 0, 100, 100, { battleMode: bMode, maxWall, atkName });
    field.setData({
      aSlots: encounter.a.slots, dSlots: encounter.d.slots,
      totalPool: aPool, activeBrush,
      wall: target.wall, maxWall, moraleA: 100, moraleD: 100,
      targetName: target.name, battleMode: bMode, round: 0
    });
    renderPlacementDock();
  }

  function defend(target) {
    if (!target?.rows) return;
    const bMode = battleModeFor(target.type);
    selectedCell = null;
    const dPool = { ...target.troops };
    const dSlots = cloneSlots(target.slots && target.slots.length
      ? target.slots
      : B.groupSlots(dPool, { mode: bMode === 'siege' ? 'inner' : 'default', rows: target.rows }));
    const maxWall = state?.rules?.types[target.type]?.wall || Math.max(target.wall || 1, 1);
    const sampleAtk = bMode === 'siege' ? { spear: 16, cav: 8, arch: 8, siege: 4 } : { spear: 16, cav: 8, arch: 8, siege: 0 };
    const previewASlots = B.groupSlots(sampleAtk);
    activeBrush = defaultBrushFor(dPool, []);

    encounter = {
      mode: 'defend',
      editSide: 'd',
      battleMode: bMode,
      atkName: '假想敌军',
      target,
      maxWall,
      a: { pool: sampleAtk, troops: sampleAtk, rows: { ...ROWS_DEFAULT }, slots: previewASlots },
      d: { pool: dPool, troops: slotsToTroops(dSlots), rows: { ...target.rows }, slots: dSlots }
    };
    showField({ battleMode: bMode, editable: true, editableSide: 'd' });
    syncFieldTopStats({ troops: sampleAtk }, { troops: dPool }, target.wall, 0, 100, 100, { battleMode: bMode, maxWall, atkName: '假想敌军', defName: target.name });
    field.setData({
      aSlots: previewASlots, dSlots: encounter.d.slots,
      totalPool: dPool, activeBrush,
      wall: target.wall, maxWall, moraleA: 100, moraleD: 100,
      targetName: target.name, battleMode: bMode, round: 0
    });
    renderPlacementDock();
  }

  function openSandDrill(modeOverride) {
    selectedCell = null;
    const bMode = modeOverride === 'siege' ? 'siege' : 'camp';
    const sampleA = bMode === 'siege'
      ? { spear: 24, arch: 16, cav: 12, siege: 4 }
      : { spear: 24, arch: 16, cav: 16, siege: 0 };
    const sampleD = bMode === 'siege'
      ? { spear: 24, arch: 16, cav: 8, siege: 0 }
      : { spear: 24, arch: 16, cav: 8, siege: 0 };
    const wall = bMode === 'siege' ? 100 : 40;
    const target = bMode === 'siege'
      ? { id: 'drill', name: '荆紫关雄城', type: 'city', district: 'guzhen', wall, def: 0.95 }
      : { id: 'drill', name: '丹江岸畔大营', type: 'camp', district: 'guzhen', wall, def: 1.0 };

    const aSlots = B.groupSlots(sampleA, { mode: 'default' });
    const dSlots = B.groupSlots(sampleD, { mode: bMode === 'siege' ? 'outer' : 'default' });
    activeBrush = 'spear';

    encounter = {
      mode: 'drill',
      editSide: 'a',
      battleMode: bMode,
      atkName: '攻方',
      target,
      maxWall: wall,
      a: { pool: sampleA, troops: { ...sampleA }, rows: { ...ROWS_DEFAULT }, slots: aSlots },
      d: { pool: sampleD, troops: { ...sampleD }, rows: { ...ROWS_DEFAULT }, slots: dSlots }
    };
    showField({ battleMode: bMode, editable: true, editableSide: 'a' });
    syncFieldTopStats({ troops: sampleA }, { troops: sampleD }, wall, 0, 100, 100, { battleMode: bMode, maxWall: wall, atkName: '攻方', defName: target.name });
    field.setData({
      aSlots: encounter.a.slots, dSlots: encounter.d.slots,
      totalPool: sampleA, activeBrush,
      wall, maxWall: wall, moraleA: 100, moraleD: 100,
      targetName: target.name, battleMode: bMode, round: 0
    });
    renderPlacementDock();
  }

  function runSandDrill() {
    if (!encounter || encounter.mode !== 'drill') return;
    if (!encounter.a.slots.length) encounter.a.slots = B.groupSlots(encounter.a.pool);
    if (!encounter.d.slots.length) encounter.d.slots = B.groupSlots(encounter.d.pool, { mode: encounter.battleMode === 'siege' ? 'inner' : 'default' });
    const seed = (crypto.getRandomValues(new Uint32Array(1))[0]) >>> 0;
    const aTroops = slotsToTroops(encounter.a.slots);
    const dTroops = slotsToTroops(encounter.d.slots);
    const inputs = {
      a: { troops: aTroops, slots: cloneSlots(encounter.a.slots), hungry: false },
      d: {
        troops: dTroops,
        slots: cloneSlots(encounter.d.slots),
        wall: encounter.target.wall,
        mode: encounter.battleMode,
        def: encounter.target.def,
        hungry: false
      }
    };
    const res = B.battle(inputs.a, inputs.d, seed);
    const report = {
      id: 'drill-' + seed,
      at: Date.now(),
      target: encounter.target.name,
      type: encounter.target.type,
      battleMode: encounter.battleMode,
      drill: true,
      seed,
      inputs,
      ...res
    };
    replay(report);
  }

  function replay(report) {
    if (!report) return;
    const type = report.type || encounter?.target?.type || state.sites.find((s) => s.name === report.target)?.type || 'camp';
    const bMode = report.battleMode || battleModeFor(type);
    const maxWall = report.inputs?.d?.wall || state?.rules?.types[type]?.wall || 80;
    encounter = null;
    activeReport = report;
    replayPaused = false;
    replayIndex = 0;
    selectedCell = null;

    showField({ battleMode: bMode, editable: false });
    get('warFieldHint').hidden = true;
    setEnvPill(report.env);
    renderReplayDock();

    const { a, d } = report.inputs;
    syncFieldTopStats(a, d, d.wall, 0, 100, 100, { type, battleMode: bMode, maxWall, atkName: '攻方', defName: report.target });
    field.setData({
      aSlots: B.normalizeSlots(a),
      dSlots: B.normalizeSlots(d),
      wall: d.wall,
      maxWall,
      moraleA: 100,
      moraleD: 100,
      targetName: report.target,
      battleMode: bMode,
      env: report.env,
      round: 0
    });
    scheduleReplayStep();
  }

  function renderReplayDock() {
    if (!activeReport) return;
    get('warFieldControls').innerHTML = `<div class="w-bf-dock">
      <span class="w-board-hint">${ico('dice')}<span>种子 #${activeReport.seed >>> 0} · 第 ${replayIndex}/${activeReport.rounds.length} 回合</span></span>
      <div class="w-board-presets">
        ${UI.actionBtn({ icon: replayPaused ? 'play' : 'pause', label: replayPaused ? '继续' : '暂停', action: 'togglePause', id: '' })}
        ${UI.actionBtn({ icon: 'fast', label: replaySpeed + '× 倍速', action: 'toggleSpeed', id: '' })}
        ${UI.actionBtn({ icon: 'skip', label: '直达战果', action: 'skip', id: activeReport.id, tone: 'primary' })}
      </div>
    </div>`;
  }

  function scheduleReplayStep() {
    clearTimeout(playback);
    if (!activeReport || replayPaused) return;
    const round = activeReport.rounds[replayIndex];
    if (!round) {
      finishReplay(activeReport);
      return;
    }
    const { a, d } = activeReport.inputs;
    const prevRound = replayIndex > 0 ? activeReport.rounds[replayIndex - 1] : null;
    const prevA = prevRound ? prevRound.slotsA : B.normalizeSlots(a);
    const prevD = prevRound ? prevRound.slotsD : B.normalizeSlots(d);
    const type = activeReport.type || 'camp';
    const bMode = activeReport.battleMode || battleModeFor(type);
    const maxWall = d.wall || state?.rules?.types[type]?.wall || 80;

    replayIndex++;
    renderReplayDock();
    syncFieldTopStats(
      { troops: round.troopsA },
      { troops: round.troopsD },
      round.wall,
      replayIndex,
      round.moraleA ?? 100,
      round.moraleD ?? 100,
      { type, battleMode: bMode, maxWall, atkName: '攻方', defName: activeReport.target }
    );
    renderEventPopups(round.events || []);

    const duration = Math.round(920 / replaySpeed);
    field.animateRound({
      roundIndex: replayIndex,
      prevA,
      prevD,
      nextA: round.slotsA,
      nextD: round.slotsD,
      wall: round.wall,
      maxWall,
      moraleA: round.moraleA ?? 100,
      moraleD: round.moraleD ?? 100,
      events: round.events || [],
      duration
    });

    playback = setTimeout(scheduleReplayStep, duration + 140);
  }

  function finishReplay(report) {
    clearTimeout(playback);
    activeReport = report;
    const { a, d } = report.inputs;
    const lastRound = report.rounds[report.rounds.length - 1];
    const type = report.type || 'camp';
    const bMode = report.battleMode || battleModeFor(type);
    const maxWall = d.wall || state?.rules?.types[type]?.wall || 80;

    syncFieldTopStats(
      { troops: report.left.a },
      { troops: report.left.d },
      report.wallLeft,
      report.rounds.length,
      lastRound?.moraleA ?? 100,
      lastRound?.moraleD ?? 100,
      { type, battleMode: bMode, maxWall, atkName: '攻方', defName: report.target }
    );
    field.setData({
      aSlots: lastRound?.slotsA || [],
      dSlots: lastRound?.slotsD || [],
      wall: report.wallLeft,
      maxWall,
      moraleA: lastRound?.moraleA ?? 100,
      moraleD: lastRound?.moraleD ?? 100,
      targetName: report.target,
      battleMode: bMode,
      round: report.rounds.length
    });
    renderEventPopups(lastRound?.events || []);

    const army = !report.drill && state.armies.find((item) => item.id === report.id);
    let actions = '';
    if (report.drill) {
      actions = `<div class="w-acts">
        ${UI.actionBtn({ icon: 'dice', label: '换种子再战', action: 'drillContext', id: `guzhen/${bMode === 'siege' ? 'city' : 'camp'}`, tone: 'primary' })}
        ${UI.actionBtn({ icon: 'back', label: '返回地图', action: 'exitBattle', id: '' })}
      </div>`;
    } else if (army?.canOrder && army.status === 'victory') {
      actions = armyCard(army, false);
    } else {
      actions = `<div class="w-acts">
        ${UI.actionBtn({ icon: 'play', label: '再看一遍', action: 'report', id: report.id })}
        ${UI.actionBtn({ icon: 'back', label: '返回地图', action: 'exitBattle', id: '', tone: 'primary' })}
      </div>`;
    }

    const headline = report.win === 'a'
      ? (report.drill ? '攻方演练破阵' : '大胜占领 · 据点易主')
      : (report.drill ? '守方演练固守' : '守军击退来犯');

    const resEl = get('warFieldResult');
    resEl.hidden = false;
    resEl.innerHTML = `<div class="w-result-head">
        <span class="w-result-title ${report.win === 'a' ? 'is-win' : 'is-loss'}">${ico(report.win === 'a' ? 'trophy' : 'shield')}<span>${headline}</span></span>
        <span class="w-pill">种子 #${report.seed >>> 0}</span>
      </div>
      ${UI.statGrid([
        { icon: 'sword', label: '攻方余兵', value: `${total(report.left.a)} (损${report.lossA})` },
        { icon: 'shield', label: '守方余兵', value: `${total(report.left.d)} (损${report.lossD})` },
        { icon: bMode === 'siege' ? 'city' : 'camp', label: '剩余城防', value: `${report.wallLeft}` }
      ], 3)}
      ${actions}`;

    get('warFieldControls').innerHTML = `<div class="w-bf-dock">
      <span class="w-board-hint">${ico('scroll')}<span>战斗已结算 · 共 ${report.rounds.length} 回合</span></span>
      <div class="w-board-presets">${UI.actionBtn({ icon: 'back', label: '返回地图', action: 'exitBattle', id: '', tone: 'primary' })}</div>
    </div>`;
  }

  /* ================================================================
   * Event Delegation
   * ================================================================ */
  async function onAction(event) {
    const ratioBtn = event.target.closest('[data-step-ratio]');
    if (ratioBtn) {
      applyRatio(ratioBtn.closest('form'), Number(ratioBtn.dataset.stepRatio));
      return;
    }
    const stepDelta = event.target.closest('[data-step-delta]');
    if (stepDelta) {
      const form = stepDelta.closest('form');
      const kind = stepDelta.dataset.stepFor;
      const cur = Number(form.elements[kind]?.value || 0);
      setStepperValue(form, kind, cur + Number(stepDelta.dataset.stepDelta));
      syncFormSummary(form);
      return;
    }
    const stepMax = event.target.closest('[data-step-max]');
    if (stepMax) {
      const form = stepMax.closest('form');
      const kind = stepMax.dataset.stepMax;
      setStepperValue(form, kind, Number(form.elements[kind]?.max || 0));
      syncFormSummary(form);
      return;
    }

    const clicked = event.target.closest('[data-war-action]');
    if (!clicked || !state) return;
    const { warAction: action, id } = clicked.dataset;

    if (action === 'office') openOffice(id);
    if (action === 'openDistrict') { district = id || district; openOffice('territory'); return; }
    if (action === 'toggleBuildPlots') { get('btnBuildPlots')?.click(); return; }
    if (action === 'plotView') { plotView = id || 'overview'; renderPlot(); return; }
    if (action === 'district') {
      district = id;
      app?.focusView(id);
      for (const view of get('mapControls').querySelectorAll('[data-view]')) {
        view.classList.toggle('active', view.dataset.view === id);
        view.setAttribute('aria-pressed', String(view.dataset.view === id));
      }
      renderOffice('territory');
    }
    if (action === 'directory') { directory = id; renderOffice('territory'); }
    if (action === 'exitBattle') { get('warBattle').close(); return; }
    if (action === 'sandDrill') { openSandDrill(); return; }
    if (action === 'drillContext') {
      const [, typePart] = String(id || '').split('/');
      openSandDrill(battleModeFor(typePart || 'camp'));
      return;
    }
    if (action === 'toggleDrillMode' && encounter?.mode === 'drill') {
      openSandDrill(id === 'siege' ? 'siege' : 'camp');
      return;
    }
    if (action === 'toggleDrillSide' && encounter?.mode === 'drill') {
      encounter.editSide = encounter.editSide === 'a' ? 'd' : 'a';
      const nextSideObj = encounter[encounter.editSide];
      activeBrush = defaultBrushFor(nextSideObj.pool, nextSideObj.slots);
      field?.setData({
        editableSide: encounter.editSide,
        totalPool: nextSideObj.pool,
        activeBrush
      });
      const hintEl = get('warFieldHint');
      if (hintEl) {
        hintEl.hidden = false;
        hintEl.textContent = encounter.editSide === 'd' && encounter.battleMode === 'siege'
          ? '已切至守城方布阵 · 可在「城外」与「城内」格子自由点选摆放（一组 8 人）'
          : `已切至${encounter.editSide === 'a' ? '攻方' : '守方'}布阵 · 选中兵种点格摆放`;
      }
      renderPlacementDock();
      return;
    }
    if (action === 'pickBrush' && encounter) {
      activeBrush = id;
      field?.setBrush?.(id);
      renderPlacementDock();
      return;
    }
    if (action === 'clearBoard' && encounter) {
      selectedCell = null;
      const editSide = encounter.editSide || (encounter.mode === 'defend' ? 'd' : 'a');
      const targetSide = encounter[editSide];
      targetSide.slots = [];
      targetSide.troops = B.zero();
      activeBrush = defaultBrushFor(targetSide.pool, []);
      field?.setData({
        aSlots: encounter.a.slots, dSlots: encounter.d.slots,
        totalPool: targetSide.pool, activeBrush,
        wall: encounter.target.wall, maxWall: encounter.maxWall,
        moraleA: 100, moraleD: 100,
        targetName: encounter.target.name, battleMode: encounter.battleMode, round: 0
      });
      const hintEl = get('warFieldHint');
      if (hintEl) {
        hintEl.hidden = false;
        hintEl.textContent = `已清空 · 选中下方兵种点击战场大格，每次放置一组 8 人`;
      }
      renderPlacementDock();
      return;
    }
    if (action === 'preset' && encounter) {
      selectedCell = null;
      const editSide = encounter.editSide || (encounter.mode === 'defend' ? 'd' : 'a');
      const targetSide = encounter[editSide];
      const pool = targetSide.pool || targetSide.troops;
      targetSide.slots = applyPreset(id, pool);
      targetSide.troops = slotsToTroops(targetSide.slots);
      field?.setData({
        aSlots: encounter.a.slots, dSlots: encounter.d.slots,
        totalPool: pool, activeBrush,
        wall: encounter.target.wall, maxWall: encounter.maxWall,
        moraleA: 100, moraleD: 100,
        targetName: encounter.target.name, battleMode: encounter.battleMode, round: 0
      });
      renderPlacementDock();
      return;
    }
    if (action === 'submitBattle' && encounter) {
      if (encounter.mode === 'drill') { runSandDrill(); return; }
      const isDefend = encounter.mode === 'defend';
      const armyId = encounter.army?.id;
      const sideObj = isDefend ? encounter.d : encounter.a;
      const slots = fillRemainingGroups(sideObj.slots, sideObj.pool || sideObj.troops);
      sideObj.slots = slots;
      const payload = { site: encounter.target.id, army: armyId, slots };
      const result = await send(isDefend ? 'defend' : 'fight', payload);
      if (result && !isDefend) replay(result.reports.find((item) => item.id === armyId) || result.reports[0]);
      if (result && isDefend) get('warBattle').close();
      poll();
      return;
    }
    if (action === 'togglePause' && activeReport) {
      replayPaused = !replayPaused;
      renderReplayDock();
      if (!replayPaused) scheduleReplayStep();
      return;
    }
    if (action === 'toggleSpeed' && activeReport) {
      replaySpeed = replaySpeed === 1 ? 2 : 1;
      renderReplayDock();
      return;
    }
    if (action === 'focusSite' || action === 'focusPlot') {
      const site = action === 'focusSite' ? siteFor(id) : state.plots.find((p) => p.pid === Number(id));
      if (!site) return;
      get('warOffice').close();
      if (app) {
        if (document.body.dataset.mode === 'viewer') get('btnModeMap').click();
        app.focusAt(site.x, site.y, 17);
        app.selectSite(site);
      } else {
        select(site.id ? { id: site.id } : { id: 'p-' + site.pid, plot: site });
      }
    }
    if (action === 'quickGold') {
      await send('gold', { amount: Number(id) });
      poll();
    }
    if (action === 'quickGrain') {
      const [crop, qty] = String(id).split('/');
      await send('grain', { crop, amount: Number(qty) });
      poll();
    }
    if (action === 'battle') enterBattle(state.armies.find((a) => a.id === id));
    if (action === 'defense') defend(siteFor(id));
    if (action === 'report') {
      const report = state.reports.find((item) => item.id === id);
      if (report) replay(report);
    }
    if (action === 'skip') {
      const report = (activeReport && activeReport.id === id) ? activeReport : state.reports.find((item) => item.id === id);
      if (report) finishReplay(report);
    }
    if (['build', 'join', 'repair', 'station', 'withdraw'].includes(action)) {
      const [pid, type] = String(id || '').split('/');
      const result = await send(action, { pid: Number(pid), type, site: id, army: id });
      if (result && get('warBattle').open) get('warBattle').close();
      poll();
    }
  }

  async function onSubmit(event) {
    const action = event.target.dataset.warForm;
    if (!action || !state) return;
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.target));
    const choices = Object.fromEntries(KINDS.map((id) => [id, Number(fields[id] || 0)]));
    const instant = event.target.dataset.instant === '1' && action === 'march';
    const targetId = encounter?.target?.id || selected?.id;
    const result = await send(action, {
      site: targetId,
      troops: choices,
      amount: Number(fields.amount),
      crop: fields.crop,
      from: fields.from,
      instant
    });
    if (result) {
      if (instant) {
        const readyArmy = result.armies?.find((a) => a.canOrder && a.to === targetId && a.status === 'ready');
        if (readyArmy) {
          plotView = 'overview';
          renderPlot();
          enterBattle(readyArmy);
          poll();
          return;
        }
      }
      if (action === 'recruit' || action === 'march' || action === 'transfer') {
        plotView = 'overview';
        renderPlot();
      }
    }
    poll();
  }

  async function start() {
    for (const item of document.querySelectorAll('[data-icon]')) {
      item.innerHTML = window.WAR_ICONS ? window.WAR_ICONS.get(item.dataset.icon) : window.TownIcon(item.dataset.icon);
    }
    try { await refresh(true); } catch { return false; }
    get('warPlay').hidden = false;
    get('warBack').hidden = false;
    get('warPlot').hidden = false;
    get('btnSandDrill')?.addEventListener('click', () => openSandDrill('camp'));

    document.addEventListener('click', (event) => {
      onAction(event).catch((error) => { notice(error.message); });
    });
    document.addEventListener('submit', onSubmit);
    document.addEventListener('input', (event) => {
      const form = event.target.closest('[data-war-form]');
      if (form) syncFormSummary(form);
    });
    document.addEventListener('change', (event) => {
      const form = event.target.closest('[data-war-form]');
      if (!form) return;
      if (event.target.name === 'from') setMax(form);
      syncFormSummary(form);
    });

    get('warBattle').addEventListener('close', () => {
      clearTimeout(playback);
      field?.dispose();
      field = null;
      encounter = null;
      activeReport = null;
      selectedCell = null;
      app?.setSuspended(false);
    });
    get('pClose').addEventListener('click', () => { select(null); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !busy) refresh(false).catch(() => {});
    });
    setInterval(countdowns, 1000);
    poll();
    return true;
  }

  window.WarPlay = {
    ready: start(),
    attach(scene) { app = scene; app.setWarSites(state); },
    isPlaytest() { return Boolean(state?.playtest); },
    closePlot() { select(null); },
    setDistrict(id) { district = id; },
    onParcel(cell) {
      if (!cell || !state) {
        select(null);
        return false;
      }
      if (siteFor('p-' + cell.pid)) {
        select({ id: 'p-' + cell.pid, cell });
        return true;
      }
      const plot = state.plots.find((p) => p.pid === cell.pid);
      if (plot) {
        select({ id: 'p-' + cell.pid, plot, cell });
        return true;
      }
      const npcMeta = NPC_META.get(cell.pid) || PRESET_META.get(cell.pid);
      if (cell.npc || cell.owner || cell.shop || npcMeta) {
        select({ id: 't-' + cell.pid, town: cell, npcMeta });
        return true;
      }
      select(null);
      return false;
    },
    onLandmark(lm) {
      if (!lm || !state) {
        select(null);
        return false;
      }
      if (siteFor('l-' + lm.id)) {
        select({ id: 'l-' + lm.id, lm });
        return true;
      }
      select({ id: 'h-' + lm.id, hist: lm });
      return true;
    }
  };
})();
