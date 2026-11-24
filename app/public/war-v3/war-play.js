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
  const ROWS_DEFAULT = B.defRows();
  const STATUSES = { marching: '行军', transferring: '调兵', returning: '撤回', reserve: '待分驻', ready: '待战', victory: '待驻' };
  const routeRequests = new WeakMap();
  const SITE_ICONS = {
    city: 'city', camp: 'camp', pass: 'pass', fort: 'fort',
    farm: 'farm', granary: 'granary', outpost: 'watchtower',
    streetfront: 'shop', homestead: 'hall', farmstead: 'farm',
    waterfort: 'pass', bastion: 'fort', muster: 'camp', relay: 'shop', market: 'shop', guild: 'guild',
    village: 'farm', hamlet: 'hall', workshop: 'workshop', courtyard: 'hall', shop: 'shop'
  };
  const OFFICE_TITLE = { fund: '商会战资', territory: '我的据点', orders: '军令', reports: '战报', ranking: '赛季排行' };
  const OFFICE_ICONS = { fund: 'hall', territory: 'compass', orders: 'flag', reports: 'scroll', ranking: 'trophy' };
  const OUTCOME_TEXT = {
    'defender-routed': '守军溃退', 'defender-defeated': '守军全灭', unguarded: '据点无驻军',
    'attacker-routed': '攻军溃退', 'attacker-defeated': '攻军全灭',
    'wall-held': '城墙未破', 'round-limit': '攻方未能限时攻克'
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

  let state, app, selected, page = 'fund', plotView = 'overview', field, encounter, busy = false, timer;
  let district = 'guzhen', switchMapRegion;
  let sourcePicker = null;
  let selectedCell = null;
  let activeBrush = 'spear';
  let replaySpeed = 1, replayPaused = false, replayIndex = 0, activeReport = null;
  let reportRequest = 0;
  let transport = 0;

  function notice(text) {
    if (get('warBattle').open) {
      const hint = get('warFieldHint');
      if (hint && text) { hint.hidden = false; hint.textContent = text; }
      return;
    }
    const targetId = get('warOffice').open ? 'warOfficeNotice'
      : get('plotCard').classList.contains('open') ? 'warPlotNotice' : 'warNotice';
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

  function applyPreset(preset, troops, rowCount) {
    const mode = ['inner', 'outer', 'random'].includes(preset) ? preset : 'default';
    return B.groupSlots(troops, { mode, rowCount });
  }

  function defaultBrushFor(pool, slots) {
    const placed = slotsToTroops(slots);
    const order = ['spear', 'arch', 'cav', 'siege'];
    return order.find((k) => (pool[k] || 0) - (placed[k] || 0) > 0) ||
      order.find((k) => (pool[k] || 0) > 0) || 'spear';
  }

  function fillRemainingGroups(slots, pool, rowCount) {
    const out = cloneSlots(slots);
    const placed = slotsToTroops(out);
    const remTroops = B.zero();
    let hasRem = false;
    for (const k of KINDS) {
      remTroops[k] = Math.max(0, (pool[k] || 0) - (placed[k] || 0));
      if (remTroops[k] > 0) hasRem = true;
    }
    if (!hasRem) return out;
    const cap = B.groupCapacity(pool, rowCount * B.GRID.cols);
    const rows = Array.from({ length: rowCount }, (_, row) => row);
    const used = new Set(out.map((s) => s.row + ':' + s.col));
    for (const k of ['spear', 'cav', 'siege', 'arch']) {
      let rem = remTroops[k];
      while (rem > 0) {
        const take = Math.min(cap, rem);
        let put = false;
        for (const r of [ROWS_DEFAULT[k], ...rows.filter((row) => row !== ROWS_DEFAULT[k])]) {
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
          return B.groupSlots(pool, { rowCount });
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

  const distanceLabel = (distance) => distance >= 20 ? (distance / 20).toFixed(1) + ' 公里' : Math.round(distance * 50) + ' 米';
  const durationLabel = (ms) => {
    const seconds = Math.ceil(ms / 1000);
    return seconds < 60 ? seconds + ' 秒' : Math.floor(seconds / 60) + ' 分 ' + seconds % 60 + ' 秒';
  };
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
  const canAttackSite = (site) => Boolean(site && mySide() && (site.owner !== mySide() || site.canAttack));
  const canStartBattle = (army) => Boolean(army?.canOrder && army.status === 'ready' && canAttackSite(siteFor(army.to)));
  const recruitRoom = (site) => Math.min(site?.space?.free || 0, state.me?.side?.troopSpace?.free ?? Infinity);
  const dispatchLimit = (site, mode, target) => mode === 'transfer' ? (target?.space?.free || 0)
    : Math.max(0, (state.rules.types[site?.type]?.cap || 0) - (site?.space?.deployed || 0));
  const battleModeFor = (type) => ['city', 'pass', 'fort'].includes(type) ? 'siege' : 'camp';
  const terrainLabel = (t) => t === 'lot' ? '临街铺地' : t === 'field' ? '平川耕地' : '山麓坡地';

  function update(data, force) {
    state = { ...data, sites: [...data.sites, ...(data.locations || [])] };
    const side = state.me?.side;
    const chip = (key, label, value, warn = false) =>
      `<span class="war-chip${warn ? ' warn' : ''}" title="${label}">${ico(key)}<small>${label}</small><b>${html(value)}</b></span>`;
    get('warBalance').innerHTML = side
      ? chip('gold', '个人战金', number(side.personalGold ?? side.gold)) +
        chip('grain', side.hungry ? '断粮' : '军粮', number(side.grain) + '/' + number(side.storage), side.hungry)
      : chip('hall', '', state.me?.chamber || '访客');

    const readyArmies = state.armies.filter(canStartBattle);
    const active = state.armies.filter((army) => army.canOrder || army.side !== side?.id).length;
    get('warArmyCount').textContent = active || '';
    get('warSeason').textContent = '赛季至 ' + localDate(state.ends);

    const readyBanner = get('warReadyBanner');
    if (readyArmies.length) {
      const first = readyArmies[0];
      const target = siteFor(first.to);
      readyBanner.hidden = false;
      readyBanner.innerHTML = readyArmies.length === 1
        ? `<button type="button" class="war-ready-pill" data-war-action="battle" data-id="${html(first.id)}">${ico('sword')}<span>${html(target.name)} · 待战</span></button>`
        : `<button type="button" class="war-ready-pill" data-war-action="office" data-id="orders">${ico('sword')}<span>${readyArmies.length} 支部队待战</span></button>`;
    } else {
      readyBanner.hidden = true;
      readyBanner.innerHTML = '';
    }

    app?.setWarSites(state);
    const editingUnits = get('warPlot').querySelector('[data-war-form] [name="spear"], [data-war-form] [name="arch"], [data-war-form] [name="cav"], [data-war-form] [name="siege"]');
    if (selected && (force || (!editingUnits && !get('warPlot').contains(document.activeElement)))) renderPlot();
    else if (editingUnits) syncFormSummary(editingUnits.form);
    if (get('warOffice').open && (force || !get('warOfficeBody').contains(document.activeElement))) renderOffice(page);
    if (encounter?.army && !busy && !canStartBattle(state.armies.find((army) => army.id === encounter.army.id))) {
      const fieldNotice = get('warFieldNotice');
      fieldNotice.textContent = '部队状态已变更，请返回地图。';
      fieldNotice.hidden = false;
      const launch = get('warFieldControls').querySelector('[data-war-action="submitBattle"]');
      if (launch) launch.disabled = true;
    }
    countdowns();
  }

  async function request(url, opts) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { cache: 'no-store', ...opts, signal: controller.signal });
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('商会战争暂不可用');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '请求未成功');
      return data;
    } finally {
      clearTimeout(timeout);
    }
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
    const mode = form.dataset.warForm;
    box.innerHTML = marchRows(site, mode === 'transfer' ? 0 : 1, dispatchLimit(site, mode, siteFor(selected?.id)));
    syncFormSummary(form);
  }

  function marchSources(targetId, mode = 'transfer') {
    const side = mySide();
    return side ? state.sites.filter((site) => site.owner === side && site.canManage !== false &&
      site.id !== targetId && total(site.troops) > 0 && (mode === 'transfer' || dispatchLimit(site, mode) > 0)) : [];
  }

  async function pickSourceOnMap(form) {
    if (!app || !form?.elements.from || sourcePicker) return;
    const mode = form.dataset.warForm;
    const target = siteFor(selected?.id);
    const sources = marchSources(selected?.id, mode);
    if (!sources.length) return;
    sourcePicker = form;
    get('plotCard').classList.add('is-picking-source');
    get('warSourcePicker').hidden = false;
    app.setMarchPreview(null);
    app.setSourcePins(sources.map((site) => ({ ...site, count: Math.min(total(site.troops), dispatchLimit(site, mode, target)) })));

    const current = sources.find((site) => site.id === form.elements.from.value);
    if (!current) return;
    const region = window.WAR_DATA.regionId(current.district);
    if (region !== district && district !== 'all' && !sources.some((site) => window.WAR_DATA.regionId(site.district) === district)) {
      await switchMapRegion?.(region);
    }
    if (app && sourcePicker === form && (region === district || district === 'all')) app.focusAt(current.x, current.y, 22);
  }

  function dismissSourcePicker() {
    const form = sourcePicker;
    if (!form) return null;
    sourcePicker = null;
    get('warSourcePicker').hidden = true;
    get('plotCard').classList.remove('is-picking-source');
    app?.setSourcePins([]);
    return form;
  }

  function finishPickingSource(id) {
    if (!sourcePicker) return;
    const source = sourcePicker.elements.from;
    if (id && (!marchSources(selected?.id, sourcePicker.dataset.warForm).some((site) => site.id === id) ||
        (source.value !== id && !Array.from(source.options || []).some((option) => option.value === id)))) {
      get('warSourcePrompt').textContent = '请选择有兵的己方据点';
      return;
    }
    const form = dismissSourcePicker();
    if (id && id !== source.value) {
      source.value = id;
      setMax(form);
      loadRoutes(form);
    } else {
      form.elements.route?.dispatchEvent(new Event('change'));
    }
    form.querySelector('[data-war-action="sourceMap"]')?.focus({ preventScroll: true });
  }

  async function loadRoutes(form) {
    const box = form?.querySelector('[data-march-routes]');
    if (!box || !selected?.id) return;
    const from = form.elements.from.value;
    const to = selected.id;
    const stamp = {};
    routeRequests.set(box, stamp);
    box.textContent = '正在查找路线…';
    app?.setMarchPreview?.(null);
    syncFormSummary(form);
    try {
      const query = new URLSearchParams({ from, to });
      const data = await request(endpoint + '?' + query);
      if (!box.isConnected || routeRequests.get(box) !== stamp) return;
      if (!data.routes.length) { box.textContent = '未找到连通路线'; syncFormSummary(form); return; }
      const select = document.createElement('select');
      select.name = 'route';
      select.setAttribute('aria-label', '选择行军路线');
      for (const route of data.routes) {
        const label = '路线 ' + (Number(route.id) + 1) + ' · ' + distanceLabel(route.distance) +
          (route.blocked ? ' · ' + route.blocked.name + '封锁' : '');
        const option = new Option(label, route.id);
        option.dataset.grainRates = (route.grainPerSoldier || [0, 0]).join(',');
        option.dataset.baseTime = route.baseTime ?? route.time;
        option.dataset.extraTime = route.extraTime || 0;
        option.disabled = Boolean(route.blocked);
        select.add(option);
      }
      select.value = data.routes.find((route) => !route.blocked)?.id ?? '';
      const preview = () => {
        if (!sourcePicker) app?.setMarchPreview?.(data.routes.find((route) => route.id === select.value)?.path);
      };
      select.addEventListener('change', preview);
      box.replaceChildren(select);
      preview();
      syncFormSummary(form);
    } catch (error) {
      if (box.isConnected && routeRequests.get(box) === stamp) box.textContent = '无法读取行军路线';
    }
  }
  function subhead(title, right) {
    return `<div class="w-subhead">
      <button type="button" class="w-back-chip" data-war-action="plotView" data-id="overview" aria-label="返回据点">${ico('back')}</button>
      <span class="w-subhead-title">${html(title)}</span>
      <span class="w-subhead-right">${right || ''}</span>
    </div>`;
  }
  // 按比例取兵，总数不超过单队上限
  function ratioValues(troops, ratio, limit) {
    const want = Object.fromEntries(KINDS.map((k) => [k, Math.floor((troops[k] || 0) * ratio)]));
    const sum = total(want);
    if (sum <= limit) return want;
    let prefix = 0, used = 0;
    return Object.fromEntries(KINDS.map((k) => {
      prefix += want[k];
      const next = Math.round(prefix * limit / sum);
      const count = next - used;
      used = next;
      return [k, count];
    }));
  }
  function marchRows(site, ratio, limit) {
    const maxMap = Object.fromEntries(KINDS.map((k) => [k, Math.min(limit, site.troops[k] || 0)]));
    return UI.unitRows({ maxMap, values: ratioValues(site.troops, ratio, limit), capLimit: limit });
  }
  function applyRatio(form, ratio) {
    const site = siteFor(form.elements.from?.value);
    if (form.dataset.warForm === 'recruit') {
      for (const k of KINDS) if (form.elements[k]) form.elements[k].value = 0;
    } else if (site) {
      const vals = ratioValues(site.troops, ratio, dispatchLimit(site, form.dataset.warForm, siteFor(selected?.id)));
      for (const k of KINDS) if (form.elements[k]) form.elements[k].value = vals[k];
    }
    syncFormSummary(form);
  }

  function syncFormSummary(form) {
    if (!form) return;
    let sumTroops = 0, gold = 0, grain = 0;
    const mode = form.dataset.warForm;
    const source = siteFor(form.elements.from?.value);
    const target = siteFor(selected?.id);
    let sourceShort = false;
    for (const id of KINDS) {
      const inp = form.elements[id];
      const n = Math.max(0, Number(inp?.value || 0));
      const readout = form.querySelector(`[data-step-readout="${id}"]`);
      if (readout) {
        if (readout.matches('input')) {
          if (document.activeElement !== readout) readout.value = n;
          readout.max = inp.max;
        } else readout.textContent = n;
      }
      sumTroops += n;
      if (source && n > (source.troops[id] || 0)) sourceShort = true;
      gold += n * state.rules.units[id].cost;
      grain += n * state.rules.foodCost[id];
    }
    const summary = form.querySelector('[data-form-summary]');
    if (!summary) return;
    if (mode === 'recruit') {
      const button = form.querySelector('button[type="submit"]');
      const capacity = recruitRoom(target);
      const rule = state.rules.types[target?.type];
      const reason = !sumTroops ? '选择兵力' : sumTroops > capacity ? `还可募 ${Math.max(0, capacity)} 兵`
        : gold > (state.me?.side?.personalGold ?? state.me?.side?.gold ?? 0) ? '个人战金不足'
        : grain > (mySide() ? state.me.side.grain : 0) ? '军粮不足' : '';
      button.disabled = Boolean(reason);
      button.lastElementChild.textContent = reason || '募兵';
      const eta = sumTroops && rule ? Math.max(0, (target.trainingEnds || 0) - Date.now()) +
        (state.demo ? 3000 : (state.rules.trainingBase || 0) + rule.train * sumTroops) : 0;
      summary.innerHTML = `<span><b>${sumTroops}</b> 兵${eta ? ' · ' + durationLabel(eta) : ''}</span><span>${ico('gold')}${number(gold)} ${ico('grain')}${number(grain)}</span>`;
      return;
    }
    const cap = dispatchLimit(source, mode, target);
    const route = form.elements.route?.selectedOptions?.[0];
    const rates = route?.dataset.grainRates?.split(',').map(Number) || [0, 0];
    const [minGrain, maxGrain] = rates.map((rate) => Math.ceil(rate * sumTroops));
    const etaLine = form.querySelector('[data-march-eta]');
    const routeSummary = form.querySelector('[data-route-summary]');
    if (etaLine) {
      const troops = Object.fromEntries(KINDS.map((kind) => [kind, Number(form.elements[kind]?.value || 0)]));
      const eta = route && !route.disabled ? Number(route.dataset.baseTime) + Math.round(Number(route.dataset.extraTime) / B.marchPace(troops)) : 0;
      etaLine.textContent = eta ? '预计 ' + durationLabel(eta) : '';
    }
    if (routeSummary) routeSummary.hidden = !route || route.disabled;
    const grainLine = form.querySelector('[data-march-grain]');
    if (grainLine) {
      grainLine.hidden = !maxGrain;
      const cost = minGrain === maxGrain ? number(maxGrain) : number(minGrain) + '–' + number(maxGrain);
      grainLine.textContent = maxGrain ? '预计军粮 ' + cost : '';
    }
    const label = mode === 'transfer' ? '调兵' : form.dataset.instant === '1' ? '开战' : '出发';
    const reason = !cap ? '暂无可用兵位' : sumTroops > cap ? '最多 ' + cap + ' 兵'
      : sourceShort ? '起点兵力已变动' : !sumTroops ? '先选兵力' : !route || route.disabled ? '路线不可用'
      : maxGrain > (state.me?.side?.grain || 0) ? '行军备粮不足' : '';
    summary.disabled = Boolean(reason);
    const text = summary.querySelector('span:last-child');
    if (text) text.textContent = reason || label + ' · ' + sumTroops + ' 兵';
  }

  /* ================================================================
   * Minimalist V2 .tile-card Popup (#plotCard) — 1 Header + 1 Button Row
   * ================================================================ */
  function renderPlot() {
    if (sourcePicker) return;
    app?.setMarchPreview?.(null);
    const area = get('warPlot');
    get('plotCard').classList.remove('is-dispatch');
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

        ${UI.actionBtn({ icon: 'compass', label: '我的据点', action: 'openDistrict', id: lm.sector || 'guzhen', tone: 'neutral' })}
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

        ${UI.actionBtn({ icon: 'compass', label: '我的据点', action: 'openDistrict', id: dist, tone: 'neutral' })}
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
      const hasBase = mine.some((s) => s.type === 'camp' || s.type === 'city');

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
        const small = size < minArea;
        const needBase = id !== 'camp' && !hasBase;
        const disabled = small || needBase;
        const costStr = small ? `需≥${minArea}格` : needBase ? '先建营地' : `${spec.gold} 金`;
        return `<button type="button" class="w-bp-btn" data-war-action="build" data-id="${plot.pid}/${id}"${disabled ? ' disabled' : ''}>
          ${ico(spec.model || id)}
          <span><b>${html(spec.name)}</b><small>${html(costStr)}</small></span>
        </button>`;
      }).join('');
      area.innerHTML = `<div class="w-bp-grid">${btns}</div>`;
      return;
    }

    if (!site) return;

    // Case D: Strategic Stronghold (营地 / 城池 / 要塞 / 关隘 / 粮仓)
    const rule = state.rules.types[site.type];
    const friendly = Boolean(mySide()) && site.owner === mySide();
    const canManage = friendly && site.canManage !== false;
    const bMode = battleModeFor(site.type);

    title.textContent = site.name;
    get('pIcon').innerHTML = ico(SITE_ICONS[site.type] || 'hall');
    pill.textContent = friendly ? '我方' : rule.name;
    pill.style.background = friendly ? '#2f9e78' : ownerColor(site);
    meta.textContent = `${ownerName(site)} · 兵 ${total(site.troops)}${rule.cap ? '/' + rule.cap : ''} · 城防 ${site.wall}/${rule.wall}`;

    const effect = [
      rule.storage ? '储粮 ' + number(site.grainStored || 0) + '/' + number(rule.storage) : '',
      rule.gold ? '每小时 +' + rule.gold + ' 战金' : '',
      rule.grain ? '每小时 +' + rule.grain + ' 军粮' : '',
      site.type === 'city' || site.type === 'pass' ? '封锁敌军道路' : '',
      rule.sight ? '侦察附近行军' : '',
      rule.train ? '可募兵' : ''
    ].filter(Boolean);
    desc.textContent = effect.join(' · ');
    const transfers = marchSources(site.id);
    const attackers = marchSources(site.id, 'march');
    const ordersAtSite = state.armies.filter((a) => a.to === site.id && a.side === mySide());
    const free = site.space?.free || 0;

    // Layer 2: Recruit
    if (plotView === 'recruit' && site.canRecruit) {
      const remCap = recruitRoom(site);
      const maxMap = Object.fromEntries(KINDS.map((k) => [k, remCap]));
      get('plotCard').classList.add('is-dispatch');
      area.innerHTML = subhead('募兵 · ' + site.name, `空位 ${remCap}`) +
        (site.queued ? '<div class="w-cost-bar"><span>待训 ' + site.queued + ' 兵</span><span>末批 ' + timeLeft(site.trainingEnds) + '</span></div>' : '') +
        (remCap ? `<form data-war-form="recruit" class="w-march">
              ${UI.unitRows({ maxMap, costs: state.rules.units, capLimit: remCap, showAll: true })}
              ${UI.unitGuide(B.UNITS)}
              <div class="w-cost-bar" data-form-summary></div>
              <button type="submit" class="w-btn is-primary is-full">${ico('recruit')}<span>募兵</span></button>
            </form>` : '<p class="war-muted">暂无可募兵位</p>');
      const form = area.querySelector('form');
      syncFormSummary(form);
      countdowns();
      return;
    }

    // Layer 2: Dispatch / Instant Battle / Transfer
    if ((plotView === 'transfer' && friendly && free && transfers.length) ||
        ((plotView === 'march' || plotView === 'instantMarch') && canAttackSite(site) && attackers.length)) {
      const isInstant = plotView === 'instantMarch';
      const isTransfer = plotView === 'transfer';
      const mode = isTransfer ? 'transfer' : 'march';
      const candidates = isTransfer ? transfers : attackers;
      const available = (source) => Math.min(total(source.troops), dispatchLimit(source, mode, site));
      const bestSource = [...candidates].sort((a, b) => available(b) - available(a))[0];
      const modePill = isTransfer ? '空位 ' + free : `<em class="w-pill ${bMode === 'siege' ? 'is-siege' : 'is-camp'}">${bMode === 'siege' ? '攻城' : '野战'}</em>`;
      const source = candidates.length > 1
        ? `<label class="w-src">${ico('flag')}<select name="from" aria-label="出发据点">${candidates.map((s) => `<option value="${html(s.id)}"${s.id === bestSource.id ? ' selected' : ''}>${html(s.name)} · 可派 ${available(s)}</option>`).join('')}</select></label>`
        : `<div class="w-src">${ico('flag')}<span>${html(bestSource.name)} · 可派 ${available(bestSource)}</span><input type="hidden" name="from" value="${html(bestSource.id)}"></div>`;
      get('plotCard').classList.add('is-dispatch');
      area.innerHTML = subhead((isTransfer ? '调兵 · ' : '出征 · ') + site.name, modePill) +
        `<form data-war-form="${mode}" data-instant="${isInstant ? '1' : '0'}" class="w-march">
          <div class="w-dispatch-route">
            <div class="w-src-row">${source}${app ? UI.actionBtn({ icon: 'pin', label: '地图选点', action: 'sourceMap', extra: 'w-source-map-btn' }) : ''}</div>
            <div class="w-march-routes" data-march-routes></div>
            <div class="w-dispatch-meta" data-route-summary hidden><b data-march-eta></b><small data-march-grain hidden></small></div>
          </div>
          <div data-unit-rows>${marchRows(bestSource, isTransfer ? 0 : 1, dispatchLimit(bestSource, mode, site))}</div>
          <div class="w-dispatch-tools">${UI.unitGuide(B.UNITS)}${UI.ratioChips()}</div>
          <div class="w-dispatch-footer">
            <button type="submit" class="w-btn ${isTransfer ? 'is-primary' : 'is-attack'} is-full" data-form-summary>
              ${ico(isTransfer ? 'transfer' : 'sword')}<span>${isTransfer ? '调兵' : isInstant ? '开战' : '出发'}</span>
            </button>
          </div>
        </form>`;
      loadRoutes(area.querySelector('form'));
      return;
    }

    // Layer 1: Minimalist Chips + 2~3 Tactile Buttons
    const chipsHtml = total(site.troops) > 0 ? UI.unitChips(site.troops) : '';
    const topOrder = ordersAtSite.find(canStartBattle) || ordersAtSite.find((army) => army.canOrder) || ordersAtSite[0];
    const ordersHtml = (topOrder ? armyCard(topOrder, false) : '') +
      (ordersAtSite.length > 1 ? UI.actionBtn({ icon: 'flag', label: '全部军令 · ' + ordersAtSite.length + ' 支', action: 'office', id: 'orders' }) : '');
    let acts = '';

    if (friendly) {
      const btns = [
        site.canRecruit ? UI.actionBtn({ icon: 'recruit', label: '募兵', action: 'plotView', id: 'recruit', tone: 'primary' }) : '',
        canManage && total(site.troops) ? UI.actionBtn({ icon: 'defend', label: '布阵', action: 'defense', id: site.id }) : '',
        transfers.length && free ? UI.actionBtn({ icon: 'transfer', label: '调兵', action: 'plotView', id: 'transfer', tone: 'neutral' }) : '',
        canAttackSite(site) && attackers.length ? UI.actionBtn({ icon: 'sword', label: '进攻', action: 'plotView', id: 'march', tone: 'attack' }) : '',
        canManage && site.wall < rule.wall ? UI.actionBtn({ icon: 'repair', label: '修缮', action: 'repair', id: site.id, tone: 'gold' }) : ''
      ].filter(Boolean);
      acts = `<div class="w-acts">${btns.join('')}</div>`;
    } else if (!mySide()) {
      acts = state.me ? UI.actionBtn({ icon: 'hall', label: '报名参战', action: 'office', id: 'fund', tone: 'primary', full: true }) : economyLink;
    } else if (attackers.length) {
      acts = `<div class="w-acts">
        ${(state.demo || state.playtest) ? UI.actionBtn({ icon: 'sword', label: bMode === 'siege' ? '攻城开战' : '立即开战', action: 'plotView', id: 'instantMarch', tone: 'attack' }) : ''}
        ${UI.actionBtn({ icon: 'march', label: ordersAtSite.length ? '再派部队' : '出征', action: 'plotView', id: 'march', tone: (state.demo || state.playtest) ? 'neutral' : 'attack' })}
      </div>`;
    } else if (!ordersAtSite.length) {
      acts = '<p class="war-muted">暂无可出征的驻军</p>';
    }

    const space = site.space;
    const capacity = space ? `<div class="w-capacity">${[
      [space.over ? '超编' : '空位', space.over || space.free], ['待训', space.training], ['在途', space.inbound], ['出征', space.deployed]
    ].filter(([, value], i) => i === 0 || value).map(([label, value]) => `<span>${label} <b>${value}</b></span>`).join('')}</div>` : '';
    area.innerHTML = [capacity, chipsHtml, acts, ordersHtml].filter(Boolean).join('');
    countdowns();
  }

  function select(entry) {
    dismissSourcePicker();
    get('warPlotNotice').textContent = '';
    selected = entry;
    plotView = 'overview';
    renderPlot();
  }

  function stationButton(army, target) {
    const troops = total(army.troops);
    const room = target.space?.free || 0;
    const label = !room ? '分驻' : room < troops ? '进驻并分流' : '进驻 ' + troops + ' 兵';
    return UI.actionBtn({ icon: 'flag', label, action: 'station', id: army.id, tone: 'primary' });
  }

  function armyCard(army, showName = true) {
    const target = siteFor(army.to);
    const mine = army.side === mySide();
    const from = siteFor(army.from);
    const readyToFight = canStartBattle(army);
    const status = army.status === 'returning' && army.redistributing ? '分驻途中'
      : army.status === 'ready' && mine && target && !canAttackSite(target) ? '待驻' : STATUSES[army.status];
    const btns = [];
    if (readyToFight) {
      btns.push(UI.actionBtn({ icon: 'sword', label: '进入战场', action: 'battle', id: army.id, tone: 'attack' }));
    }
    if (army.canOrder && ['ready', 'victory'].includes(army.status)) {
      if (target?.owner === mySide() && !canAttackSite(target)) btns.push(stationButton(army, target));
      btns.push(UI.actionBtn({ icon: 'back', label: '撤回', action: 'withdraw', id: army.id }));
    }
    return `<div class="war-order">
      <div class="war-order-head">
        <span class="war-order-title">${ico(army.status === 'transferring' || army.redistributing ? 'transfer' : mine ? 'sword' : 'flag')}<span>${html((showName ? target?.name : from?.name) || '前沿部队')}</span></span>
        <span class="war-status-tag ${readyToFight ? 'is-ready' : ''}">${mine ? '' : '敌军 · '}${status}${army.status === 'reserve' ? '' : ' · ' + timeLeft(army.at)}</span>
      </div>
      ${UI.unitChips(army.troops)}
      ${army.distance ? '<small class="war-muted">' + (showName && from ? html(from.name) + '出发 · ' : '') + distanceLabel(army.distance) + (army.grainSpent ? ' · 耗粮 ' + army.grainSpent : '') + '</small>' : ''}
      ${btns.length ? `<div class="w-acts">${btns.join('')}</div>` : ''}
    </div>`;
  }

  /* ================================================================
   * War Office Dialog (#warOffice)
   * ================================================================ */
  function renderDirectory(preferredDistrict) {
    const side = mySide();
    if (!side) return '<p class="war-muted w-empty-section">商会参战后可查看据点</p>';
    const sites = state.sites.filter((site) => site.owner === side && site.canManage !== false);
    if (!sites.length) return '<p class="war-muted w-empty-section">暂无我管理的据点</p>';

    const D = window.WAR_DATA;
    const groups = Object.entries(D.REGIONS).map(([id, region]) => ({
      id, name: region.name, sites: sites.filter((site) => D.regionId(site.district) === id)
    })).filter((group) => group.sites.length);
    const existing = [...get('warOfficeBody').querySelectorAll('details[data-war-district]')];
    const openRegions = new Set(preferredDistrict || !existing.length
      ? [groups.find((group) => group.id === (preferredDistrict || district))?.id || groups[0]?.id]
      : existing.filter((group) => group.open).map((group) => group.dataset.warDistrict));
    const troopsAt = (entries) => entries.reduce((sum, site) => sum + total(site.troops), 0);
    const roomAt = (entries) => Math.min(state.me.side.troopSpace?.free ?? Infinity,
      entries.reduce((sum, site) => sum + (site.canRecruit ? site.space.free : 0), 0));
    const chamberSpace = state.me.side.troopSpace;

    return `<div class="war-directory">
      <div class="w-directory-overview">
        <span>${ico('shield')} 商会兵位 <b>${chamberSpace ? number(chamberSpace.used) + '/' + number(chamberSpace.cap) : '—'}</b></span>
        <span>${ico('recruit')} 可募 <b>${number(roomAt(sites))}</b></span>
      </div>
      ${groups.map((group) => {
        const rows = group.sites.sort((a, b) => Number(b.canRecruit) - Number(a.canRecruit) || (b.space?.free || 0) - (a.space?.free || 0))
          .map((site) => {
            const space = site.space;
            const details = [total(site.troops) + '/' + (space?.cap || 0), space?.training ? '待训 ' + space.training : '',
              space?.inbound ? '在途 ' + space.inbound : '', space?.deployed ? '出征 ' + space.deployed : ''].filter(Boolean).join(' · ');
            const row = UI.listRow({ icon: SITE_ICONS[site.type] || 'hall', title: site.name, meta: details,
              right: space?.over ? '超编 ' + space.over : '空位 ' + (space?.free || 0), action: 'focusSite', id: site.id });
            const recruit = site.canRecruit && recruitRoom(site)
              ? UI.actionBtn({ icon: 'recruit', label: '募兵', action: 'focusRecruit', id: site.id }) : '';
            return `<div class="w-site-entry">${row}${recruit}</div>`;
          }).join('');
        return `<details class="w-directory-region" data-war-district="${group.id}"${openRegions.has(group.id) ? ' open' : ''}>
          <summary>${ico('compass')}<b>${html(group.name)}</b><small>${number(troopsAt(group.sites))} 驻军 · 可募 ${number(roomAt(group.sites))}</small></summary>
          <div class="w-directory-sites">${rows}</div>
        </details>`;
      }).join('')}
    </div>`;
  }

  function renderOffice(tab, preferredDistrict) {
    page = tab;
    const office = get('warOfficeBody');
    const side = state.me?.side;
    get('warOfficeTitle').textContent = OFFICE_TITLE[tab];
    get('warOfficeIcon').innerHTML = tab === 'fund'
      ? '<img src="./war-mark.svg" width="30" height="30" alt="">' : ico(OFFICE_ICONS[tab]);
    get('warOfficeSubtitle').textContent = tab === 'reports' ? '全局战报' : (state.me?.chamber || '');
    if (tab === 'fund' && !state.me) {
      office.innerHTML = `<div class="w-card"><p class="war-muted">加入商会后即可参战</p>${economyLink}</div>`;
    } else if (tab === 'fund' && !side) {
      office.innerHTML = state.me.chamber
        ? `<div class="w-card"><div class="w-card-head"><span>${html(state.me.chamber)}</span><span class="w-pill">未参战</span></div>
           ${state.me.leader ? UI.actionBtn({ icon: 'flag', label: '报名本季商会战', action: 'join', id: '', tone: 'primary', full: true }) : '<p class="war-muted">需由商会会长报名</p>'}</div>`
        : `<div class="w-card"><p class="war-muted">需先加入或创建商会</p>${economyLink}</div>`;
    } else if (tab === 'fund') {
      const resGrid = UI.statGrid([
        { icon: 'gold', label: '个人战金', value: number(side.personalGold ?? side.gold), tone: 'gold' },
        { icon: 'grain', label: side.hungry ? '断粮' : '军粮', value: `${number(side.grain)}/${number(side.storage)}`, pct: Math.round((side.grain / Math.max(1, side.storage)) * 100), tone: side.hungry ? 'warn' : 'good' }
      ], 2);
      const spaceLeft = Math.max(0, side.storage - side.grain);
      const cropCards = state.me.crops.map((c) => {
        const qty = Math.min(c.quantity, Math.floor(spaceLeft / Math.max(1, c.food)), 10);
        return qty > 0 ? UI.actionBtn({
          icon: window.TownIcon(c.id) ? c.id : 'grain',
          label: `${c.name} ×${qty}`,
          sub: `+${number(qty * c.food)}`,
          action: 'quickGrain',
          id: `${c.id}/${qty}`
        }) : '';
      }).join('');

      office.innerHTML = `<div class="w-fund">${resGrid}
        <form data-war-form="gold" class="w-card">
          <div class="w-card-head"><span class="w-section-title">${ico('gold')}捐献</span><span class="war-muted">个人金币 ${number(state.me.gold)}</span></div>
          ${state.me.gold > 0 ? `<div class="w-input-row"><input name="amount" type="number" inputmode="numeric" enterkeyhint="done" min="1" max="${state.me.gold}" placeholder="金币数量" aria-label="捐献金币数量" required><button class="w-btn is-primary" type="submit">入库</button></div>` : ''}
        </form>
        <div class="w-card">
          <div class="w-card-head"><span class="w-section-title">${ico('grain')}补给</span><span class="war-muted">余量 ${number(spaceLeft)}</span></div>
          ${cropCards ? `<div class="w-crop-grid">${cropCards}</div>`
            : `<p class="war-muted">${state.me.crops.length ? '库容不足' : '暂无作物'}</p>`}
        </div></div>`;
    } else if (tab === 'orders') {
      office.innerHTML = state.armies.map((army) => armyCard(army)).join('') ||
        '<div class="w-card"><p class="war-muted">暂无军令</p></div>';
    } else if (tab === 'territory') {
      office.innerHTML = renderDirectory(preferredDistrict);
    } else if (tab === 'reports') {
      office.innerHTML = state.reports.map((r) => UI.listRow({
        icon: (r.battleMode || battleModeFor(r.type)) === 'siege' ? 'city' : 'camp',
        title: r.target, badge: r.win === 'a' ? '攻方胜' : '守方胜',
        meta: `${r.attackerName} → ${r.defenderName} · ${localDate(r.at)} · 战损 ${r.lossA}/${r.lossD}`,
        right: ico('play'), action: 'report', id: r.id,
        tone: r.win === 'a' ? 'win' : 'loss'
      })).join('') || '<p class="war-muted w-empty-section">暂无战报</p>';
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

  function openOffice(tab, preferredDistrict) {
    renderOffice(tab, preferredDistrict);
    if (!get('warOffice').open) get('warOffice').showModal();
  }

  /* ================================================================
   * 全屏 4×5 战场控制器 (#warBattle + WarField)
   * ================================================================ */
  function showField(opts) {
    if (get('warOffice').open) get('warOffice').close();
    field?.dispose();
    const resEl = get('warFieldResult');
    resEl.hidden = true;
    resEl.innerHTML = '';
    get('warBattle').classList.remove('has-result');
    get('warBattle').classList.toggle('is-defense-edit', opts.editable && opts.editableSide === 'd');
    get('warFieldHint').hidden = true;
    get('warFieldNotice').hidden = true;
    if (!get('warBattle').open) get('warBattle').showModal();
    app?.setSuspended(true);

    try {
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
            encounter.target.wall, 100, 100,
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
    } catch (error) {
      get('warBattle').close();
      app?.setSuspended(false);
      throw new Error('此设备暂时无法打开 3D 战场', { cause: error });
    }
  }

  function syncFieldTopStats(a, d, wall, moraleA, moraleD, meta = {}) {
    const target = encounter?.target || meta.target;
    const type = meta.type || target?.type || 'camp';
    const bMode = meta.battleMode || battleModeFor(type);
    const maxWall = meta.maxWall || (state?.rules?.types[type]?.wall) || Math.max(wall || 0, 1);
    const atkName = meta.atkName || '攻方';
    const defName = meta.defName || target?.name || '守方';
    const aCount = total(a?.troops || slotsToTroops(a?.slots));
    const dCount = total(d?.troops || slotsToTroops(d?.slots));

    const env = activeReport?.env;
    const wallValue = (wall || 0) + '/' + maxWall;
    const faction = (icon, name, count, morale, side) => `<div class="w-bf-side is-${side}">
      <div class="w-bf-side-top">${ico(icon)}<b title="${html(name)}">${html(name)}</b></div>
      <div class="w-bf-counts"><strong>${count} 兵</strong>
        ${activeReport ? `<span title="士气 ${morale}" aria-label="士气 ${morale}">${ico('morale')}${morale}</span>` : ''}</div>
    </div>`;

    if (encounter?.mode === 'defend') {
      get('warFieldStats').innerHTML = faction('shield', defName, dCount, moraleD, 'def') +
        '<span class="w-bf-wall">' + ico(bMode === 'siege' ? 'city' : 'camp') + '城防 ' + wallValue + '</span>';
      return;
    }
    get('warFieldStats').innerHTML = `
      ${faction('sword', atkName, aCount, moraleA, 'atk')}
      <div class="w-bf-center">
        <span class="w-bf-mode" ${env ? `title="${html(env.name)} · ${html(env.tip)}"` : ''}>
          ${ico(bMode === 'siege' ? 'city' : 'camp')}${bMode === 'siege' ? '攻城' : '野战'}</span>
        <span class="w-bf-wall" aria-label="${bMode === 'siege' ? '城防' : '工事'} ${wallValue}">${wallValue}</span>
      </div>
      ${faction('shield', defName, dCount, moraleD, 'def')}`;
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
    const gridSize = B.gridRows(editSide, bMode) * B.GRID.cols;

    const pickOrder = ['spear', 'arch', 'cav', 'siege'].filter((k) => (pool[k] || 0) > 0);
    if (pickOrder.length && !pickOrder.includes(activeBrush)) activeBrush = pickOrder[0];
    field?.setBrush?.(activeBrush);

    const unitCards = pickOrder.map((k) => {
      const rem = Math.max(0, (pool[k] || 0) - (placed[k] || 0));
      const isAct = activeBrush === k;
      const label = TITLES[k] + '，射程 ' + B.UNITS[k].range + ' 格，待布阵 ' + rem + ' 人';
      return `<button type="button" class="w-unit-pick${isAct ? ' is-active' : ''}" data-war-action="pickBrush" data-id="${k}"
          aria-pressed="${isAct}" aria-label="${label}" title="${label}">
        ${ico(k)}
        <strong>${TITLES[k]}</strong>
        <em>${rem}</em>
      </button>`;
    }).join('');

    const siegeDefBtns = (bMode === 'siege' && editSide === 'd')
      ? `<button type="button" class="w-dock-link" data-war-action="preset" data-id="inner">城内固守</button>
         <button type="button" class="w-dock-link" data-war-action="preset" data-id="outer">出城迎敌</button>`
      : '';

    const submitLabel = isDefend ? '保存' : '开战';
    const submitIcon = isDefend ? 'defend' : 'sword';
    const submitTone = isDefend ? 'primary' : 'attack';

    get('warFieldControls').innerHTML = `<div class="w-bf-dock w-placement">
      ${unitCards ? `<div class="w-unit-bar" role="group" aria-label="布阵兵种，数字为待布阵人数">${unitCards}</div>` : ''}
      <details class="w-formation">
        <summary class="w-btn" aria-label="阵型，已用 ${slots.length} 格，共 ${gridSize} 格">${ico('grid')}${slots.length}/${gridSize}</summary>
        <div class="w-formation-panel">
          <p>每格最多 ${B.GRID.maxSquad} 兵 · 拖动换位</p>
          <button type="button" class="w-dock-link" data-war-action="preset" data-id="default">自动布阵</button>
          ${siegeDefBtns}
          <button type="button" class="w-dock-link" data-war-action="preset" data-id="random">随机布阵</button>
          <button type="button" class="w-dock-link" data-war-action="clearBoard" data-id="">清空</button>
        </div>
      </details>
      ${UI.actionBtn({ icon: submitIcon, label: submitLabel, action: 'submitBattle', id: '', tone: submitTone,
        disabled: !total(pool) || !get('warFieldNotice').hidden })}
    </div>`;
  }

  function enterBattle(army) {
    if (!canStartBattle(army)) return;
    const target = siteFor(army.to);
    if (!target) return;
    const bMode = battleModeFor(target.type);
    selectedCell = null;
    const aPool = { ...army.troops };
    const dPool = { ...(target.fieldTroops || target.troops) };
    const aSlots = B.groupSlots(aPool, { mode: 'default', rows: ROWS_DEFAULT });
    const dSlots = B.groupSlots(dPool, { mode: bMode === 'siege' ? 'outer' : 'default', rowCount: B.gridRows('d', bMode), rows: ROWS_DEFAULT });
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
    syncFieldTopStats({ troops: aPool }, { troops: dPool }, target.wall, 100, 100, { battleMode: bMode, maxWall, atkName });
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
    if (!total(target.troops)) { notice('请先募兵或调兵驻守'); return; }
    const bMode = battleModeFor(target.type);
    selectedCell = null;
    const dPool = { ...(target.fieldTroops || target.troops) };
    const dSlots = cloneSlots(target.slots && target.slots.length
      ? target.slots
      : B.groupSlots(dPool, { mode: bMode === 'siege' ? 'inner' : 'default', rowCount: B.gridRows('d', bMode), rows: target.rows }));
    const maxWall = state?.rules?.types[target.type]?.wall || Math.max(target.wall || 1, 1);
    const emptyAttack = B.zero();
    activeBrush = defaultBrushFor(dPool, []);

    encounter = {
      mode: 'defend',
      editSide: 'd',
      battleMode: bMode,
      target,
      maxWall,
      a: { pool: emptyAttack, troops: emptyAttack, rows: { ...ROWS_DEFAULT }, slots: [] },
      d: { pool: dPool, troops: slotsToTroops(dSlots), rows: { ...target.rows }, slots: dSlots }
    };
    showField({ battleMode: bMode, editable: true, editableSide: 'd' });
    syncFieldTopStats({ troops: emptyAttack }, { troops: dPool }, target.wall, 100, 100, { battleMode: bMode, maxWall, defName: target.name });
    field.setData({
      aSlots: [], dSlots: encounter.d.slots,
      totalPool: dPool, activeBrush,
      wall: target.wall, maxWall, moraleA: 100, moraleD: 100,
      targetName: target.name, battleMode: bMode, round: 0
    });
    renderPlacementDock();
  }

  function replay(report) {
    if (!report?.inputs || !Array.isArray(report.rounds)) return;
    const type = report.type || encounter?.target?.type || state.sites.find((s) => s.name === report.target)?.type || 'camp';
    const bMode = report.battleMode || battleModeFor(type);
    const maxWall = report.inputs?.d?.maxWall || report.inputs?.d?.wall || state?.rules?.types[type]?.wall || 80;
    encounter = null;
    activeReport = report;
    replayPaused = false;
    replayIndex = 0;
    selectedCell = null;

    showField({ battleMode: bMode, editable: false });
    if (!field) { activeReport = null; return; }
    replaySpeed = 1;

    const { a, d } = report.inputs;
    syncFieldTopStats(a, d, d.wall, 100, 100, { type, battleMode: bMode, maxWall,
      atkName: report.attackerName || '攻方', defName: report.defenderName || report.target });
    field.setData({
      aSlots: B.normalizeSlots(a),
      dSlots: B.normalizeSlots(d, B.gridRows('d', bMode)),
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

  function replayControl(action, icon, label, text = '') {
    return `<button type="button" class="w-btn w-transport-btn" data-war-action="${action}"
      aria-label="${label}" title="${label}">${ico(icon)}${text ? `<b>${text}</b>` : ''}</button>`;
  }

  function renderReplayDock() {
    if (!activeReport) return;
    const controls = get('warFieldControls');
    if (!controls.querySelector('.w-transport')) {
      controls.innerHTML = `<div class="w-bf-dock w-transport">
        ${replayControl('togglePause', 'pause', '暂停')}
        <span class="w-transport-progress"><b></b><progress aria-label="战斗进度"></progress></span>
        ${replayControl('toggleSpeed', 'fast', '切换倍速', '1×')}
        ${replayControl('skip', 'skip', '跳过至战果')}
      </div>`;
    }
    const pause = controls.querySelector('[data-war-action="togglePause"]');
    const label = replayPaused ? '继续' : '暂停';
    if (pause.title !== label) {
      pause.innerHTML = ico(replayPaused ? 'play' : 'pause');
      pause.title = label;
      pause.setAttribute('aria-label', label);
    }
    controls.querySelector('[data-war-action="toggleSpeed"] b').textContent = replaySpeed + '×';
    const totalRounds = activeReport.rounds.length;
    const counter = controls.querySelector('.w-transport-progress');
    counter.querySelector('b').textContent = `${replayIndex}/${totalRounds}`;
    const progress = counter.querySelector('progress');
    progress.max = totalRounds;
    progress.value = replayIndex;
  }

  function scheduleReplayStep() {
    if (!activeReport || replayPaused) return;
    const round = activeReport.rounds[replayIndex];
    if (!round) {
      finishReplay(activeReport);
      return;
    }
    const { a, d } = activeReport.inputs;
    const prevRound = replayIndex > 0 ? activeReport.rounds[replayIndex - 1] : null;
    const prevA = prevRound ? prevRound.slotsA : B.normalizeSlots(a);
    const type = activeReport.type || 'camp';
    const bMode = activeReport.battleMode || battleModeFor(type);
    const prevD = prevRound ? prevRound.slotsD : B.normalizeSlots(d, B.gridRows('d', bMode));
    const maxWall = d.maxWall || d.wall || state?.rules?.types[type]?.wall || 80;

    replayIndex++;
    renderReplayDock();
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
      shots: round.shots,
      contacts: round.contacts,
      duration: replayIndex === 1 ? 1420 : 1140,
      onImpact: () => syncFieldTopStats(
        { troops: round.troopsA },
        { troops: round.troopsD },
        round.wall,
        round.moraleA ?? 100,
        round.moraleD ?? 100,
        { type, battleMode: bMode, maxWall, atkName: activeReport.attackerName || '攻方',
          defName: activeReport.defenderName || activeReport.target }
      ),
      onComplete: scheduleReplayStep
    });
  }

  function finishReplay(report, skipMotion = false) {
    const { d } = report.inputs;
    const lastRound = report.rounds[report.rounds.length - 1];
    const type = report.type || 'camp';
    const bMode = report.battleMode || battleModeFor(type);
    const maxWall = d.maxWall || d.wall || state?.rules?.types[type]?.wall || 80;

    syncFieldTopStats(
      { troops: report.left.a },
      { troops: report.left.d },
      report.wallLeft,
      lastRound?.moraleA ?? 100,
      lastRound?.moraleD ?? 100,
      { type, battleMode: bMode, maxWall, atkName: report.attackerName || '攻方', defName: report.defenderName || report.target }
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
    field.setPlaybackRate(1);
    const aLeft = total(report.left.a), dLeft = total(report.left.d);
    const outcome = report.outcome || (report.win === 'a' && dLeft ? 'defender-routed' : '');
    if (outcome === 'defender-routed') field.showRetreat('d', skipMotion);
    if (outcome === 'attacker-routed') field.showRetreat('a', skipMotion);

    const army = state.armies.find((item) => item.id === report.id);
    const station = army?.canOrder && army.status === 'victory';
    const target = station ? siteFor(army.to) : null;
    const actions = station
      ? (target && !canAttackSite(target) ? stationButton(army, target) : '') +
        UI.actionBtn({ icon: 'back', label: '撤回', action: 'withdraw', id: army.id })
      : UI.actionBtn({ icon: 'play', label: '重播', action: 'report', id: report.id }) +
        UI.actionBtn({ icon: 'back', label: '回地图', action: 'exitBattle', tone: 'primary' });
    const winner = report.win === 'a';
    const resEl = get('warFieldResult');
    resEl.hidden = false;
    get('warBattle').classList.add('has-result');
    resEl.innerHTML = `<div class="w-result-head">
      <span class="w-result-title ${winner ? 'is-win' : 'is-loss'}">${ico(winner ? 'trophy' : 'shield')}
        <span>${winner ? '攻方占领' : '守方固守'}</span></span>
      <span class="war-muted">${html(report.target)}</span>
    </div>
    ${OUTCOME_TEXT[outcome] ? `<p class="w-result-reason">${OUTCOME_TEXT[outcome]}${outcome === 'defender-routed' ? ' · ' + dLeft + ' 兵离场' : outcome === 'attacker-routed' ? ' · ' + aLeft + ' 兵离场' : ''}</p>` : ''}
    <div class="w-result-metrics">
      <span>${ico('sword')}<small>攻方</small><b>${aLeft}</b><small>−${report.lossA}</small></span>
      <span>${ico('shield')}<small>守方</small><b>${dLeft}</b><small>−${report.lossD}</small></span>
      <span>${ico(bMode === 'siege' ? 'city' : 'camp')}<small>城防</small><b>${report.wallLeft}</b></span>
    </div>
    <div class="w-acts">${actions}</div>`;
    get('warFieldControls').replaceChildren();
    activeReport = null;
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
    if (action === 'openDistrict') {
      openOffice('territory', window.WAR_DATA.regionId(id));
      return;
    }
    if (action === 'toggleBuildPlots') { get('btnBuildPlots')?.click(); return; }
    if (action === 'sourceMap') {
      get('warSourcePrompt').textContent = '点选出发据点';
      await pickSourceOnMap(clicked.closest('form'));
      return;
    }
    if (action === 'useMapSource') { finishPickingSource(id); return; }
    if (action === 'cancelMapSource') { finishPickingSource(); return; }
    if (action === 'plotView') { plotView = id || 'overview'; renderPlot(); return; }
    if (action === 'exitBattle') { get('warBattle').close(); return; }
    if (action === 'pickBrush' && encounter) {
      activeBrush = id;
      renderPlacementDock();
      get('warFieldControls').querySelector('.w-unit-pick.is-active')?.focus({ preventScroll: true });
      get('warFieldHint').hidden = true;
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
        hintEl.textContent = '已清空 · 点格布阵';
      }
      renderPlacementDock();
      return;
    }
    if (action === 'preset' && encounter) {
      selectedCell = null;
      get('warFieldHint').hidden = true;
      const editSide = encounter.editSide || (encounter.mode === 'defend' ? 'd' : 'a');
      const targetSide = encounter[editSide];
      const pool = targetSide.pool || targetSide.troops;
      targetSide.slots = applyPreset(id, pool, B.gridRows(editSide, encounter.battleMode));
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
      const isDefend = encounter.mode === 'defend';
      const armyId = encounter.army?.id;
      const sideObj = isDefend ? encounter.d : encounter.a;
      const slots = fillRemainingGroups(sideObj.slots, sideObj.pool || sideObj.troops, B.gridRows(isDefend ? 'd' : 'a', encounter.battleMode));
      sideObj.slots = slots;
      const payload = { site: encounter.target.id, army: armyId, slots };
      const result = await send(isDefend ? 'defend' : 'fight', payload);
      if (result && !isDefend) replay(result.reports.find((item) => item.id === armyId));
      if (result && isDefend) get('warBattle').close();
      poll();
      return;
    }
    if (activeReport && ['togglePause', 'toggleSpeed', 'skip'].includes(action)) {
      if (action === 'skip') { finishReplay(activeReport, true); return; }
      if (action === 'togglePause') replayPaused = !replayPaused;
      if (action === 'toggleSpeed') replaySpeed = replaySpeed === 4 ? 1 : replaySpeed * 2;
      field.setPlaybackRate(replayPaused ? 0 : replaySpeed);
      renderReplayDock();
      return;
    }
    if (action === 'focusSite' || action === 'focusRecruit') {
      const site = siteFor(id);
      if (!site) return;
      get('warOffice').close();
      if (app) {
        const region = window.WAR_DATA.regionId(site.district);
        if (region !== district) await switchMapRegion?.(region);
        if (app && region === district) {
          app.focusAt(site.x, site.y, 17);
          app.selectSite(site);
          if (action === 'focusRecruit') { plotView = 'recruit'; renderPlot(); }
          return;
        }
      }
      select({ id: site.id });
      if (action === 'focusRecruit') { plotView = 'recruit'; renderPlot(); }
      return;
    }
    if (action === 'quickGrain') {
      const [crop, qty] = String(id).split('/');
      await send('grain', { crop, amount: Number(qty) });
      poll();
    }
    if (action === 'battle') enterBattle(state.armies.find((a) => a.id === id));
    if (action === 'defense') defend(siteFor(id));
    if (action === 'report') {
      const stamp = ++reportRequest;
      const fromResult = clicked.closest('#warFieldResult');
      const stillOpen = () => stamp === reportRequest && (fromResult
        ? clicked.isConnected && get('warBattle').open
        : page === 'reports' && get('warOffice').open);
      clicked.disabled = true;
      try {
        const { report } = await request(`${endpoint}?report=${encodeURIComponent(id)}`);
        if (stillOpen()) {
          notice('');
          replay(report);
        }
      } catch (error) {
        if (stillOpen()) notice(error.message);
      } finally {
        clicked.disabled = false;
      }
      return;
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
    const existingArmies = instant ? new Set(state.armies.map((army) => army.id)) : null;
    const targetId = encounter?.target?.id || selected?.id;
    const result = await send(action, {
      site: targetId,
      troops: choices,
      amount: Number(fields.amount),
      crop: fields.crop,
      from: fields.from,
      route: fields.route,
      instant
    });
    if (result) {
      if (instant) {
        const readyArmy = result.armies?.find((a) => a.to === targetId && !existingArmies.has(a.id) && canStartBattle(a));
        if (readyArmy) {
          plotView = 'overview';
          renderPlot();
          enterBattle(readyArmy);
          poll();
          return;
        }
      }
      if (action === 'transfer' && selected?.id === targetId) {
        if (!siteFor(targetId)?.space?.free || !marchSources(targetId).length) {
          plotView = 'overview';
          renderPlot();
        }
        notice('已发出 ' + total(choices) + ' 兵');
      }
      if ((action === 'recruit' || action === 'march') && selected?.id === targetId) {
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
    if (new URLSearchParams(location.search).get('mode') === 'viewer') return false;
    try { await refresh(true); }
    catch {
      get('warNotice').textContent = '连接战区失败，请重新加载';
      if (get('warPlay').hidden) document.body.append(get('warNotice'));
      return false;
    }
    get('warPlay').hidden = false;
    get('warBack').hidden = false;
    get('warPlot').hidden = false;

    document.addEventListener('click', (event) => {
      onAction(event).catch((error) => { notice(error.message); });
    });
    document.addEventListener('submit', onSubmit);
    document.addEventListener('input', (event) => {
      const form = event.target.closest('[data-war-form]');
      if (!form) return;
      const kind = event.target.dataset.unitNumber;
      if (kind) {
        const slider = form.elements[kind];
        slider.value = Math.max(0, Math.min(Number(slider.max), Math.round(Number(event.target.value) || 0)));
      }
      syncFormSummary(form);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && sourcePicker) {
        finishPickingSource();
        return;
      }
      if (event.key !== 'Enter' || !event.target.matches('[data-unit-number]')) return;
      event.preventDefault();
      event.target.blur();
    });
    document.addEventListener('change', (event) => {
      const form = event.target.closest('[data-war-form]');
      if (!form) return;
      const kind = event.target.dataset.unitNumber;
      if (kind) event.target.value = form.elements[kind].value;
      if (event.target.name === 'from') { setMax(form); loadRoutes(form); }
      syncFormSummary(form);
    });

    get('warBattle').addEventListener('close', () => {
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
    attach(scene, switchRegion) { app = scene; switchMapRegion = switchRegion; if (state) app.setWarSites(state); },
    detach() { app = null; switchMapRegion = null; finishPickingSource(); },
    openDirectory() { if (state) openOffice('territory'); },
    isPlaytest() { return Boolean(state?.playtest); },
    closePlot() { select(null); },
    isPickingSource() { return !!sourcePicker; },
    setDistrict(id) { district = id; },
    onParcel(cell) {
      if (sourcePicker) {
        if (cell) finishPickingSource('p-' + cell.pid);
        return true;
      }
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
      if (sourcePicker) {
        if (lm) finishPickingSource('l-' + lm.id);
        return true;
      }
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
