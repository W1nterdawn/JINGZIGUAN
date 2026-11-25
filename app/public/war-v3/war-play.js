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
  const STATUSES = { marching: '行军', transferring: '调兵', returning: '撤回', reserve: '待安置', ready: '待战', victory: '待驻' };
  const routeRequests = new WeakMap();
  const SITE_ICONS = {
    city: 'city', camp: 'camp', pass: 'pass', fort: 'fort',
    farm: 'farm', granary: 'granary', outpost: 'watchtower',
    streetfront: 'shop', homestead: 'hall', farmstead: 'farm',
    waterfort: 'pass', bastion: 'fort', muster: 'camp', relay: 'shop', market: 'shop', guild: 'guild',
    village: 'farm', hamlet: 'hall', workshop: 'workshop', courtyard: 'hall', shop: 'shop'
  };
  const OFFICE_TITLE = { fund: '商会战资', territory: '驻军', orders: '军令', reports: '战报', ranking: '赛季排行',
    garrison: '驻军', recruit: '募兵', transfer: '调兵', march: '出征', rally: '集结兵力' };
  const OFFICE_ICONS = { fund: 'hall', territory: 'shield', orders: 'flag', reports: 'scroll', ranking: 'trophy',
    garrison: 'shield', recruit: 'recruit', transfer: 'march', march: 'sword', rally: 'flag' };
  const mapOffices = new Set(['territory', 'garrison', 'recruit', 'transfer', 'march', 'rally']);
  const officeResumeLabel = { rally: '继续集结', transfer: '继续调兵', march: '继续出征', recruit: '返回募兵' };
  const rallyRequests = new WeakMap();
  const OUTCOME_TEXT = {
    'defender-routed': '守军溃退', 'defender-defeated': '守军全灭', unguarded: '据点无驻军',
    'attacker-routed': '攻军溃退', 'attacker-defeated': '攻军全灭',
    'wall-held': '城墙未破，攻方撤军', 'round-limit': '攻方未能限时攻克', 'attacker-withdrew': '交战未分胜负，攻方撤军'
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

  let state, app, selected, page = 'fund', officeSiteId, field, encounter, busy = false, timer;
  let district = 'guzhen', switchMapRegion, mapPick;
  let selectedCell = null;
  let activeBrush = 'spear';
  let replayPaused = false, replayIndex = 0, replayPhase = '', activeReport = null;
  let reportRequest = 0;
  let previewReport = null;
  let transport = 0;

  function notice(text, tone = '') {
    if (get('warBattle').open) {
      const hint = get('warFieldHint');
      if (hint && text) { hint.hidden = false; hint.textContent = text; }
      return;
    }
    const office = get('warOffice');
    const targetId = get('plotCard').classList.contains('open') ? 'warPlotNotice'
      : office.open && !office.classList.contains('is-collapsed') ? 'warOfficeNotice' : 'warNotice';
    const el = get(targetId);
    if (el) {
      el.textContent = text || '';
      el.dataset.tone = tone;
    }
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
  const coordinates = (site) => `${site.x},${site.y}`;
  const siteLabel = (site) => `${site.name}（${coordinates(site)}）`;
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
  const battleModeFor = (type) => ['city', 'pass', 'fort'].includes(type) ? 'siege' : 'camp';
  const defenseLabel = (mode) => mode === 'siege' ? '城防' : '工事';

  function update(data, force) {
    state = { ...data, weather: data.weather || state?.weather, sites: [...data.sites, ...(data.locations || [])] };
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
    if (mapPick) renderMapPicker();
    if (selected && (force || !get('warPlot').contains(document.activeElement))) renderPlot();
    if (get('warOffice').open) {
      const form = get('warOfficeBody').querySelector('.w-troop-form');
      const supplyForm = get('warOfficeBody').querySelector('.w-grain-form');
      const rally = get('warOfficeBody').querySelector('.w-rally-form');
      if (rally) syncRally(rally);
      else if (!force && form) syncFormSummary(form);
      else if (!force && supplyForm?.contains(document.activeElement)) syncGrainForm(supplyForm);
      else if (force || !get('warOfficeBody').contains(document.activeElement)) renderOffice(page);
    }
    const order = encounter?.army && state.armies.find((army) => army.id === encounter.army.id);
    const defense = encounter?.mode === 'defend' && siteFor(encounter.target.id);
    const stale = encounter && (encounter.army && (!canStartBattle(order) || KINDS.some((k) => order.troops[k] !== encounter.a.pool[k])) ||
      encounter.mode === 'defend' && (!defense?.canManage || KINDS.some((k) => defense.guards[k] !== encounter.d.pool[k])));
    if (!busy && stale) {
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
        if (!(error instanceof TypeError) && error.name !== 'AbortError') throw error;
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
    const active = state.armies.some((army) => army.status !== 'reserve') || state.sites.some((site) => site.training);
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

  function dispatchSource(id, mode) {
    const site = siteFor(id);
    if (site?.canManage && total(site.reserve)) return { name: siteLabel(site), troops: site.reserve, site };
    if (mode !== 'transfer') return null;
    const army = state.armies.find((item) => item.id === id && item.status === 'reserve' && item.canOrder);
    if (!army) return null;
    const origin = siteFor(army.to);
    const name = origin ? siteLabel(origin) : army.anchor ? `前线（${army.anchor.join(',')}）` : '前线';
    return { name, troops: army.troops, army };
  }

  function dispatchSources(mode, targetId) {
    const sites = state.sites.filter((site) => site.canManage && site.id !== targetId && total(site.reserve) &&
      (mode === 'transfer' || site.space.deployed < site.space.cap));
    const ids = sites.map((site) => site.id);
    if (mode === 'transfer') {
      ids.push(...state.armies.filter((army) => army.status === 'reserve' && army.canOrder).map((army) => army.id));
    }
    return ids;
  }

  const transferDestinations = (from) => state.sites.filter((site) =>
    site.owner === mySide() && site.space?.free && site.id !== from);

  function siteTransferRole(site) {
    if (site.space?.free && dispatchSources('transfer', site.id).length) return 'from';
    if (dispatchSource(site.id, 'transfer') && transferDestinations(site.id).length) return 'to';
    return null;
  }

  function dispatchDraft(form) {
    return { from: form.elements.from.value, to: form.elements.site.value,
      route: form.elements.route?.value, troops: troopInputs(form) };
  }

  function mapCandidates(role, draft) {
    const points = role === 'from' ? dispatchSources('transfer', draft.to).flatMap((id) => {
      if (!draft.to && !transferDestinations(id).length) return [];
      const source = dispatchSource(id, 'transfer');
      const site = source.site || siteFor(source.army?.to) || siteFor(source.army?.from);
      const [x, y] = source.army?.anchor || [site?.x, site?.y];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
      return [{ id, site, x, y, name: source.army ? '待安置 · ' + source.name : source.name, count: total(source.troops) }];
    }) : transferDestinations(draft.from).flatMap((site) =>
      draft.from || dispatchSources('transfer', site.id).length
        ? [{ id: site.id, site, x: site.x, y: site.y, name: siteLabel(site), count: site.space.free }] : []);
    return points.map((point) => {
      const { x, y, site } = point;
      const area = BASE.regions?.find((r) => x >= r.x0 && x < r.x0 + r.w && y >= r.y0 && y < r.y0 + r.h);
      return { ...point, district: window.WAR_DATA.regionId(site?.district || area?.id) };
    });
  }

  function renderMapPicker() {
    const picker = mapPick;
    const { draft } = picker;
    if (draft.from && !dispatchSource(draft.from, 'transfer')) {
      draft.from = '';
      delete draft.route;
      delete draft.troops;
    }
    if (draft.to && !transferDestinations(draft.from).some((site) => site.id === draft.to)) {
      draft.to = '';
      delete draft.route;
      delete draft.troops;
    }
    const groups = new Map();
    const points = mapCandidates(picker.role, picker.draft);
    const origin = picker.role === 'from';
    for (const point of points) {
      const key = coordinates(point);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(point);
    }
    picker.groups = groups;
    const visible = points.filter((point) => district === 'all' || point.district === district);
    const icon = origin ? 'flag' : 'pin';
    get('warMapPickTitle').textContent = origin ? '选出发地' : '选目的地';
    get('warMapPickStatus').textContent = visible.length ? `本区 ${visible.length} 处可选`
      : points.length ? '本区暂无可选据点，可切换战区' : '当前暂无可选据点';
    get('warMapPickIcon').innerHTML = ico(icon);
    const choices = groups.get(picker.choice) || [];
    const choiceBox = get('warMapPickOptions');
    choiceBox.hidden = choices.length < 2;
    const choiceRows = choiceBox.hidden ? '' : choices.map((point) => UI.listRow({
      icon, title: point.name, right: origin ? `${point.count} 兵` : `空位 ${point.count}`,
      action: 'chooseDispatchOption', id: point.id
    })).join('');
    if (picker.choiceRows !== choiceRows) {
      choiceBox.innerHTML = choiceRows;
      picker.choiceRows = choiceRows;
    }
    const pins = [...groups].map(([id, entries]) => {
      const { x, y, district: region, name, site, count } = entries[0];
      return { id, x, y, district: region, name: entries.length > 1 ? `${id} 有多个选项` : name,
        landmark: site?.x === x && site?.y === y ? site.landmark : undefined, icon,
        text: entries.length > 1 ? `${entries.length} 支` : origin ? `${count} 兵` : `空位 ${count}` };
    });
    const signature = JSON.stringify([pins, picker.choice]);
    if (picker.signature !== signature) {
      app?.setDispatchPins(pins);
      picker.signature = signature;
    }
    return visible[0] || points[0];
  }

  function closeMapPicker() {
    if (!mapPick) return;
    mapPick = null;
    get('warMapPick').hidden = true;
    app?.setDispatchPins(null);
  }

  async function pickOnMap(role, draft) {
    if (!app || !mapCandidates(role, draft).length) {
      openOffice('transfer', { draft });
      notice(app ? '当前没有符合条件的据点' : '地图尚未载入');
      return;
    }
    const picker = mapPick = { role, draft };
    get('warOffice').close();
    select(null);
    app.selectCell(-1, -1);
    get('warMapPick').hidden = false;
    const point = renderMapPicker();
    if (district !== 'all' && point.district !== district) await switchMapRegion?.(point.district);
    if (mapPick === picker) app?.focusAt(point.x, point.y, 21);
  }

  function chooseDispatchOption(id) {
    if (!mapPick) return;
    const { role, draft } = mapPick;
    if (!mapCandidates(role, draft).some((point) => point.id === id)) {
      renderMapPicker();
      return;
    }
    const next = { ...draft, [role]: id };
    if (draft[role] !== id) { delete next.route; delete next.troops; }
    if (next.from && next.to) openOffice('transfer', { draft: next });
    else return pickOnMap(role === 'from' ? 'to' : 'from', next);
  }

  function selectDispatchPin(key) {
    const choices = mapPick?.groups?.get(key);
    if (!choices?.length) return;
    if (choices.length === 1) return chooseDispatchOption(choices[0].id);
    mapPick.choice = key;
    renderMapPicker();
  }

  function selectDispatchSite(siteId) {
    if (!mapPick) return false;
    if (!siteId) return true;
    const entry = [...(mapPick.groups || [])].find(([, points]) =>
      points.some((point) => point.id === siteId || point.site?.id === siteId));
    if (entry) Promise.resolve(selectDispatchPin(entry[0])).catch((error) => notice(error.message));
    return true;
  }

  function dispatchRoom(mode, source, target) {
    if (!source || !target) return 0;
    const room = mode === 'transfer' ? target.space?.free || 0
      : source.site.space.cap - source.site.space.deployed;
    return Math.min(total(source.troops), Math.max(0, room));
  }

  function troopInputs(form) {
    return Object.fromEntries(KINDS.map((kind) => [kind, Number(form.elements[kind]?.value || 0)]));
  }

  function selectedRoute(form) {
    const box = form.querySelector('[data-march-routes]');
    return routeRequests.get(box)?.routes?.find((route) => route.id === form.elements.route?.value);
  }

  async function loadRoutes(form, previousRoute) {
    const box = form.querySelector('[data-march-routes]');
    const from = form.elements.from.value, to = form.elements.site.value;
    const stamp = {};
    routeRequests.set(box, stamp);
    box.hidden = !from || !to;
    box.textContent = box.hidden ? '' : '正在查找路线…';
    app?.setMarchPreview(null);
    syncFormSummary(form);
    if (!from || !to) return;
    try {
      const data = await request(endpoint + '?' + new URLSearchParams({ from, to }));
      if (!box.isConnected || !get('warOffice').open || routeRequests.get(box) !== stamp) return;
      const routes = data.routes.filter((route) => !route.blocked);
      stamp.routes = routes;
      if (routes.length === 1) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'route';
        input.value = routes[0].id;
        box.replaceChildren(input);
        box.hidden = true;
      } else if (routes.length) {
        box.innerHTML = `<label class="w-field"><span>行军路线</span><select name="route" required
          aria-label="行军路线"><option value="">选择路线</option>${routes.map((route) =>
            `<option value="${html(route.id)}">路线 ${Number(route.id) + 1} · ${distanceLabel(route.distance)}</option>`).join('')}</select></label>`;
        if (routes.some((route) => route.id === previousRoute)) form.elements.route.value = previousRoute;
      } else {
        const gate = data.routes.find((route) => route.blocked)?.blocked;
        box.textContent = gate ? `道路受${gate.name}封锁` : '两处据点之间没有通路';
      }
      app?.setMarchPreview(selectedRoute(form)?.path);
      syncFormSummary(form);
    } catch {
      if (box.isConnected && routeRequests.get(box) === stamp) box.textContent = '路线读取失败，请重选据点';
    }
  }

  function updateDispatch(form, draft) {
    const mode = form.dataset.warForm;
    const source = dispatchSource(form.elements.from.value, mode);
    const destination = form.elements.site;
    for (const option of destination.options || []) option.disabled = option.value === source?.site?.id;
    if (source?.site?.id === destination.value) destination.value = '';
    const target = siteFor(destination.value);
    const room = dispatchRoom(mode, source, target);
    const box = form.querySelector('[data-unit-rows]');
    box.hidden = !source || !target;
    box.innerHTML = box.hidden ? '' : room ? UI.unitRows({
      maxMap: Object.fromEntries(KINDS.map((kind) => [kind, Math.min(source.troops[kind], room)])),
      detail: (kind) => '可调 ' + source.troops[kind], values: draft?.troops
    }) : '<p class="war-muted">暂无可用兵位</p>';
    loadRoutes(form, draft?.route);
  }

  function syncFormSummary(form) {
    const status = form?.querySelector('[data-form-status]');
    if (!status) return;
    const mode = form.dataset.warForm;
    const site = siteFor(form.elements.site.value);
    const troops = troopInputs(form);
    const size = total(troops);
    const summary = form.querySelector('[data-form-summary]');
    const valid = KINDS.every((kind) => Number.isSafeInteger(troops[kind]) && troops[kind] >= 0);
    const side = state.me?.side;
    const money = side?.personalGold ?? 0;
    let reason = '', facts = '';
    if (mode === 'garrison') {
      const before = JSON.parse(form.dataset.before);
      const room = site?.space?.cap || 0;
      if (!site?.canManage || KINDS.some((kind) => before[kind] !== site.guards[kind])) reason = '守军已变动，重新打开据点后可编辑';
      else if (!valid || size > room || KINDS.some((kind) => troops[kind] > site.troops[kind])) reason = '守军数量超过兵位或库存';
      else if (KINDS.every((kind) => troops[kind] === before[kind])) reason = '调整守军数量后保存';
      facts = `<span>${ico('shield')}守军 <b>${number(size)}</b></span><span>${ico('march')}可调 <b>${number(Math.max(0, total(site?.troops) - size))}</b></span>`;
    } else if (mode === 'recruit') {
      const capacity = recruitRoom(site);
      const rule = state.rules.types[site?.type];
      const gold = KINDS.reduce((n, kind) => n + troops[kind] * state.rules.units[kind].cost, 0);
      const grain = KINDS.reduce((n, kind) => n + troops[kind] * state.rules.foodCost[kind], 0);
      const eta = size && rule ? Math.max(0, (site.trainingEnds || 0) - Date.now()) +
        (state.demo ? 3000 : state.rules.trainingBase + rule.train * size) : 0;
      if (!site?.canRecruit) reason = '此据点不可募兵';
      else if (!size || !valid) reason = '填写募兵数量';
      else if (size > capacity) reason = `还可募 ${capacity} 兵`;
      else if (gold > money) reason = '个人战金不足';
      else if (grain > side.grain) reason = '军粮不足';
      facts = `<span>${ico('recruit')}<b>${number(size)}</b> 兵${eta ? ' · ' + durationLabel(eta) : ''}</span>
        <span>${ico('gold')}${number(gold)} 战金</span><span>${ico('grain')}${number(grain)} 军粮</span>`;
    } else {
      const source = dispatchSource(form.elements.from.value, mode);
      const cap = dispatchRoom(mode, source, site);
      const route = selectedRoute(form);
      const grain = route ? Math.ceil(route.grainPerSoldier[0] * size) : 0;
      const eta = route ? route.baseTime + Math.round(route.extraTime / B.marchPace(troops)) : 0;
      if (!source || !site) reason = '选择出发地和目的地';
      else if (mode === 'transfer' ? site.owner !== mySide() : !canAttackSite(site)) reason = '目的地已变更';
      else if (!size || !valid) reason = '填写调度数量';
      else if (size > cap) reason = `最多可派 ${cap} 兵`;
      else if (KINDS.some((kind) => troops[kind] > source.troops[kind])) reason = '出发地可调兵力已变动';
      else if (!route) reason = form.elements.route?.matches('select') ? '选择行军路线' : '需有可通行路线';
      else if (grain > side.grain) reason = `需要 ${number(grain)} 军粮`;
      if (source && site) {
        facts = `<span>${ico('flag')}<b>${number(size)}</b> / ${number(cap)} 兵</span>` + (route
          ? `<span>${ico('march')}${eta ? durationLabel(eta) : '就地安置'}</span><span>${ico('grain')}${number(grain)} 军粮</span>` : '');
      }
    }
    summary.innerHTML = facts;
    summary.hidden = !facts;
    status.textContent = reason;
    for (const button of form.querySelectorAll('button[type="submit"]')) button.disabled = Boolean(reason);
  }

  function siteFeatures(site) {
    const rule = state.rules.types[site.type];
    return [
      rule.train && ['recruit', '募兵'],
      rule.storage && ['granary', site.grainStored === undefined ? `库容 ${number(rule.storage)}`
        : `储粮 ${number(site.grainStored)}/${number(rule.storage)}`],
      rule.grain && ['grain', `产粮 +${rule.grain}/时`],
      rule.gold && ['gold', `战金 +${rule.gold}/时`],
      ['city', 'pass'].includes(site.type) && ['flag', '封锁道路'],
      rule.sight && ['compass', '侦察行军'],
      site.type === 'pass' && ['defend', '守城减伤'],
      rule.wall > 0 && ['shield', battleModeFor(site.type) === 'siege' ? '城墙守备' : '工事减伤']
    ].filter(Boolean);
  }

  const guardTroops = (site) => site.guards || site.fieldTroops || site.troops;

  function repairButton(site) {
    const quote = site.repair;
    if (!site.canManage || !quote?.points) return '';
    return UI.actionBtn({ icon: 'repair', label: '修缮',
      action: 'repair', id: site.id, tone: 'gold', disabled: quote.gold > state.me.side.personalGold });
  }

  function repairQuote(site) {
    const quote = site.repair;
    if (!site.canManage || !quote?.points) return '';
    const name = defenseLabel(battleModeFor(site.type));
    const gold = quote.gold > state.me.side.personalGold ? ' · 战金不足' : '';
    return `<p class="war-muted w-repair-quote">恢复 ${number(quote.points)} 点${name} · ${number(quote.gold)} 战金${gold}</p>`;
  }

  function renderPlot() {
    const office = get('warOffice');
    const inspecting = office.open && office.classList.contains('is-inspecting-map');
    const visible = Boolean(selected) && (!office.open || inspecting);
    const resume = get('pResume');
    get('plotCard').classList.toggle('open', visible);
    resume.hidden = !inspecting;
    if (!visible) return;
    if (inspecting) resume.textContent = officeResumeLabel[page] || '返回驻军';

    const area = get('warPlot');
    get('pBuildArea').hidden = true;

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
      const cityArea = state.rules.build.city?.minArea ?? 9;
      const tierName = size >= cityArea ? '大型城池地' : size >= 4 ? '中型要塞地' : size >= 2 ? '营地地块' : '前哨小地';
      title.textContent = (plot.neighborhood || '') + tierName;
      get('pIcon').innerHTML = ico('plot');
      pill.textContent = `${plot.pw || 1}×${plot.ph || 1} (${size}格)`;
      pill.style.background = size >= cityArea ? '#c98a12' : '#2f9e78';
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
        const short = state.me.side.personalGold < spec.gold;
        const disabled = small || needBase || short;
        const costStr = small ? `需 ${minArea} 格` : needBase ? '先建营地' : `${spec.gold} 战金${short ? ' · 不足' : ''}`;
        return `<button type="button" class="w-bp-btn" data-war-action="build" data-id="${plot.pid}/${id}"${disabled ? ' disabled' : ''}>
          ${ico(spec.model || id)}
          <span><b>${html(spec.name)}</b><small>${html(costStr)}</small></span>
        </button>`;
      }).join('');
      area.innerHTML = `<div class="w-bp-grid">${btns}</div>`;
      return;
    }

    if (!site && selected.cell) {
      const cell = selected.cell;
      title.textContent = cell.title || '地块';
      get('pIcon').innerHTML = ico('plot');
      pill.textContent = `${cell.pw || 1}×${cell.ph || 1}`;
      pill.style.background = '#475569';
      meta.textContent = `${districtName(cell.district)} · 坐标 (${cell.ax}, ${cell.ay})`;
      area.innerHTML = '';
      return;
    }
    if (!site) { select(null); return; }

    const rule = state.rules.types[site.type];
    const friendly = Boolean(mySide()) && site.owner === mySide();
    const garrison = total(guardTroops(site));
    title.textContent = site.name;
    get('pIcon').innerHTML = ico(SITE_ICONS[site.type] || 'hall');
    pill.textContent = rule.name;
    pill.style.background = ownerColor(site);
    const defense = rule.wall > 0 ? ` · ${defenseLabel(battleModeFor(site.type))} ${site.wall}/${rule.wall}` : '';
    meta.textContent = ownerName(site) + defense;

    const facts = [
      ['shield', '守军', garrison],
      ...(friendly ? [
        ['march', '可调', total(site.reserve)],
        ['recruit', site.space?.over ? '超编' : '空位', site.space?.over || site.space?.free || 0]
      ] : [])
    ];
    const features = siteFeatures(site);
    const actions = [];
    const orders = state.armies.filter((army) => army.to === site.id && army.canOrder && army.status !== 'reserve');
    const ready = orders.find(canStartBattle);
    if (ready) {
      actions.push(UI.actionBtn({ icon: 'sword', label: '进入战场', action: 'battle', id: ready.id, tone: 'attack' }));
    }
    if (friendly) {
      actions.push(UI.actionBtn({ icon: 'shield', label: '驻军', action: 'manageSite', id: site.id, tone: 'primary' }));
      if (site.canRecruit) actions.push(UI.actionBtn({ icon: 'recruit', label: '募兵', action: 'recruitSite', id: site.id }));
      if (site.type === 'granary' || rule.grain) {
        actions.push(UI.actionBtn({ icon: 'grain', label: '补给', action: 'office', id: 'fund' }));
      }
      actions.push(repairButton(site));
    }
    if (canAttackSite(site) && dispatchSources('march', site.id).length) {
      actions.push(UI.actionBtn({ icon: 'march', label: '出征', action: 'marchSite', id: site.id, tone: 'attack' }));
    }
    if (orders.length > Number(Boolean(ready))) {
      actions.push(UI.actionBtn({ icon: 'flag', label: '军令', action: 'office', id: 'orders' }));
    }
    if (!mySide()) {
      actions.push(state.me ? UI.actionBtn({ icon: 'hall', label: '报名参战', action: 'office', id: 'fund', tone: 'primary' }) : economyLink);
    } else if (!actions.length) {
      actions.push(UI.actionBtn({ icon: 'shield', label: '查看可调驻军', action: 'office', id: 'territory' }));
    }
    area.innerHTML = `<div class="w-site-stats">${facts.map(([key, label, value]) =>
      `<span>${ico(key)}<small>${label}</small><b>${number(value)}</b></span>`).join('')}</div>` +
      (features.length ? `<div class="w-site-features">${features.map(([key, label]) => `<span>${ico(key)}${html(label)}</span>`).join('')}</div>` : '') +
      repairQuote(site) +
      `<div class="w-acts">${actions.join('')}</div>`;
  }

  function select(entry) {
    get('warPlotNotice').textContent = '';
    const office = get('warOffice');
    const inspecting = Boolean(entry) && office.open && mapOffices.has(page);
    if (inspecting) setOfficeCollapsed(true);
    office.classList.toggle('is-inspecting-map', inspecting);
    selected = entry;
    renderPlot();
  }

  function stationButton(army, target) {
    const troops = total(army.troops);
    const room = target.space?.free || 0;
    const label = !room ? '转为待安置' : room < troops ? '进驻 ' + room + ' 兵' : '进驻';
    return UI.actionBtn({ icon: 'flag', label, action: 'station', id: army.id, tone: 'primary' });
  }

  function armyCard(army) {
    const target = siteFor(army.to);
    const mine = army.side === mySide();
    const from = siteFor(army.from);
    const readyToFight = canStartBattle(army);
    const status = army.status === 'transferring' && army.rally ? '集结途中'
      : army.status === 'returning' && army.redistributing ? '分驻途中'
      : army.status === 'ready' && mine && target && !canAttackSite(target) ? '待驻' : STATUSES[army.status];
    const btns = [];
    if (readyToFight) {
      btns.push(UI.actionBtn({ icon: 'sword', label: '进入战场', action: 'battle', id: army.id, tone: 'attack' }));
    }
    if (army.canOrder && ['ready', 'victory'].includes(army.status)) {
      if (target?.owner === mySide() && !canAttackSite(target)) btns.push(stationButton(army, target));
      btns.push(UI.actionBtn({ icon: 'back', label: '撤回', action: 'withdraw', id: army.id }));
    }
    if (army.canOrder && army.status === 'reserve') {
      btns.push(UI.actionBtn({ icon: 'march', label: '调兵', action: 'office', id: 'transfer' }));
    }
    return `<div class="war-order">
      <div class="war-order-head">
        <span class="war-order-title">${ico(army.status === 'transferring' || army.redistributing ? 'march' : mine ? 'sword' : 'flag')}<span>${html(target ? siteLabel(target) : '前沿部队')}</span></span>
        <span class="war-status-tag ${readyToFight ? 'is-ready' : ''}">${mine ? '' : '敌军 · '}${status}${army.status === 'reserve' ? '' : ' · ' + timeLeft(army.at)}</span>
      </div>
      ${UI.unitChips(army.troops)}
      ${army.distance ? '<small class="war-muted">' + (from ? html(siteLabel(from)) + '出发 · ' : '') + distanceLabel(army.distance) + (army.grainSpent ? ' · 耗粮 ' + army.grainSpent : '') + '</small>' : ''}
      ${btns.length ? `<div class="w-acts">${btns.join('')}</div>` : ''}
    </div>`;
  }

  /* ================================================================
   * War Office Dialog (#warOffice)
   * ================================================================ */
  function renderDirectory(preferredDistrict) {
    if (!mySide()) return '<p class="war-muted w-empty-section">商会参战后可管理驻军</p>';
    const sites = managedSites();
    const waiting = state.armies.filter((army) => army.canOrder && army.status === 'reserve');
    const guards = sites.reduce((n, site) => n + total(site.guards), 0);
    const reserves = sites.reduce((n, site) => n + total(site.reserve), 0);
    const D = window.WAR_DATA;
    const groups = Object.entries(D.REGIONS).map(([id, region]) => ({
      id, name: region.name, sites: sites.filter((site) => D.regionId(site.district) === id)
    })).filter((group) => group.sites.length);
    const existing = [...get('warOfficeBody').querySelectorAll('details[data-war-district]')];
    const openRegions = new Set(preferredDistrict || !existing.length
      ? [groups.find((group) => group.id === (preferredDistrict || district))?.id || groups[0]?.id]
      : existing.filter((group) => group.open).map((group) => group.dataset.warDistrict));

    const entries = groups.map((group) => {
      const rows = group.sites.sort((a, b) => total(b.reserve) - total(a.reserve)).map((site) =>
        UI.listRow({ icon: SITE_ICONS[site.type] || 'hall', title: site.name,
          meta: `守军 ${total(site.guards)} · 可调 ${total(site.reserve)} · ${coordinates(site)}`,
          right: site.space.over ? '超编 ' + site.space.over : '空位 ' + site.space.free,
          action: 'manageSite', id: site.id })).join('');
      return `<details class="w-directory-region" data-war-district="${group.id}"${openRegions.has(group.id) ? ' open' : ''}>
        <summary>${ico('compass')}<b>${html(group.name)}</b><small>${group.sites.length} 处</small></summary>
        <div class="w-directory-sites">${rows}</div></details>`;
    }).join('');
    const queued = waiting.length ? `<section class="w-card">
      <h3 class="w-section-title">${ico('flag')}待安置</h3>
      ${waiting.map((army) => UI.listRow({ icon: 'march', title: dispatchSource(army.id, 'transfer').name,
        meta: `${total(army.troops)} 兵待调度` })).join('')}
      </section>` : '';

    const armyTotals = { guards: B.zero(), reserve: B.zero(), orders: B.zero() };
    for (const site of sites) {
      B.addTo(armyTotals.guards, site.guards);
      B.addTo(armyTotals.reserve, site.reserve);
    }
    for (const army of state.armies) if (army.canOrder) B.addTo(armyTotals.orders, army.troops);
    const overview = get('warOfficeBody').querySelector('.w-army-overview');
    return `<div class="war-directory">
      <div class="w-directory-overview">
        <span>${ico('shield')} 守军 <b>${number(guards)}</b></span>
        <span>${ico('march')} 可调 <b>${number(reserves)}</b></span>
      </div>
      <div class="w-directory-actions">
        ${UI.actionBtn({ icon: 'march', label: '调兵', action: 'office', id: 'transfer', tone: 'primary',
          disabled: !reserves && !waiting.length })}
        ${UI.actionBtn({ icon: 'flag', label: '集结', action: 'office', id: 'rally',
          disabled: sites.filter((site) => total(site.reserve) > 0).length < 2 })}
      </div>
      ${UI.unitGuide(state.rules.units, armyTotals, overview)}
      ${queued}
      ${entries || '<p class="war-muted w-empty-section">暂无我管理的据点</p>'}
    </div>`;
  }

  function formFooter(icon, label, tone = 'primary', drill = false) {
    return `<div class="w-form-footer">
      <div class="w-cost-bar" data-form-summary hidden></div>
      <p class="war-muted w-form-status" data-form-status></p>
      <div class="w-acts">
        ${UI.actionBtn({ icon, label, type: 'submit', tone, disabled: true })}
        ${drill ? '<button type="submit" class="w-btn" data-instant="1" disabled>' + ico('sword') + '即时开战</button>' : ''}
      </div>
    </div>`;
  }

  function renderGarrison(site) {
    if (!site || site.owner !== mySide()) return '<p class="war-muted">此据点已易主</p>';
    const space = site.space;
    const capacity = [space.over ? '超编 ' + space.over : '空位 ' + space.free,
      space.training && '待训 ' + space.training, space.inbound && '在途 ' + space.inbound,
      space.deployed && '出征 ' + space.deployed].filter(Boolean).join(' · ');
    const role = siteTransferRole(site);
    const actions = [
      site.canRecruit && UI.actionBtn({ icon: 'recruit', label: '募兵', action: 'recruitSite', id: site.id }),
      site.canManage && total(site.guards) && UI.actionBtn({ icon: 'grid', label: '守备布阵', action: 'defense', id: site.id }),
      repairButton(site),
      UI.actionBtn({ icon: 'march', label: '调兵', action: 'transferAtSite', id: site.id, disabled: !role,
        sub: role === 'from' ? '调入此处' : role === 'to' ? '从此处调出' : space.free ? '暂无出发地' : '兵位已满' })
    ].filter(Boolean).join('');
    const rows = UI.unitRows({ maxMap: site.troops, values: site.guards, readOnly: !site.canManage, compact: true,
      detail: (kind) => `守军 ${site.guards[kind]} · 可调 ${site.reserve[kind]}`, fieldName: '守军' });
    return `<div class="w-garrison">
      ${repairQuote(site)}
      <div class="w-acts">${actions}</div>
      <div class="w-card-head"><span>驻军分配</span><small class="war-muted">${capacity}</small></div>
      ${total(site.troops) ? site.canManage
        ? `<form class="w-troop-form" data-war-form="garrison" data-before="${html(JSON.stringify(site.guards))}">
          <input type="hidden" name="site" value="${html(site.id)}">
          <p class="war-muted">填写要留守的兵数，其余可调。</p>
          ${rows}${formFooter('shield', '保存守军')}
        </form>` : rows : '<p class="war-muted">暂无驻军</p>'}
    </div>`;
  }

  function renderRecruit(site) {
    if (!site?.canRecruit) return '<p class="war-muted">此据点不可募兵</p>';
    const room = recruitRoom(site);
    return `<div class="w-card-head"><span>可募 ${room} 兵</span>
      ${site.queued ? '<small class="war-muted">待训 ' + site.queued + ' · ' + timeLeft(site.trainingEnds) + '</small>' : ''}</div>
      ${room ? `<form class="w-troop-form" data-war-form="recruit">
        <input type="hidden" name="site" value="${html(site.id)}">
        ${UI.unitRows({ maxMap: Object.fromEntries(KINDS.map((kind) => [kind, room])),
          detail: (kind) => `${state.rules.units[kind].cost} 金 · ${state.rules.foodCost[kind]} 粮` })}
        ${formFooter('recruit', '募兵')}
      </form>` : ''}`;
  }

  function renderDispatch(mode, targetId, draft) {
    const target = siteFor(targetId);
    const transfer = mode === 'transfer';
    const destinations = transfer ? transferDestinations() : [];
    const sources = dispatchSources(mode, transfer ? undefined : targetId);
    if (!sources.length) return '<p class="war-muted">暂无可调驻军</p>';
    const eligibleSources = transfer ? sources.filter((id) => destinations.some((site) => site.id !== id)) : sources;
    if (!eligibleSources.length) return '<p class="war-muted">暂无可调入的据点</p>';
    if (!transfer && !canAttackSite(target)) return '<p class="war-muted">此据点已无法出征</p>';
    const field = (name, icon, label, options) => {
      const select = `<label class="w-field"><span>${ico(icon)}${label}</span><select name="${name}" required>
        <option value="">选择${label}</option>${options}</select></label>`;
      return transfer ? `<div class="w-map-select">${select}
        <button class="w-btn" type="button" data-war-action="pickDispatchOnMap" data-id="${name === 'from' ? 'from' : 'to'}"
          title="从地图选${label}" aria-label="从地图选${label}">${ico('pin')}</button></div>` : select;
    };
    const sourceOptions = eligibleSources.map((id) => {
      const source = dispatchSource(id, mode);
      return `<option value="${html(id)}"${draft?.from === id ? ' selected' : ''}>${source.army ? '待安置 · ' : ''}${html(source.name)} · ${total(source.troops)} 兵</option>`;
    }).join('');
    const destinationField = transfer ? field('site', 'pin', '目的地', destinations.map((site) =>
      `<option value="${html(site.id)}"${draft?.to === site.id ? ' selected' : ''}>${html(siteLabel(site))} · 空位 ${site.space.free}</option>`).join(''))
      : `<input type="hidden" name="site" value="${html(target.id)}">`;
    return `<form class="w-troop-form" data-war-form="${mode}">
      <div class="w-dispatch-endpoints">
        ${field('from', 'flag', '出发地', sourceOptions)}
        ${destinationField}
      </div>
      <div data-march-routes class="w-march-routes" hidden></div>
      <div data-unit-rows hidden></div>
      ${formFooter(transfer ? 'march' : 'sword', transfer ? '调兵' : '出征', transfer ? 'primary' : 'attack', !transfer && state.demo)}
      ${!transfer ? UI.actionBtn({ icon: 'flag', label: '集结多地部队', action: 'rallyFromMarch', id: target.id, full: true }) : ''}
    </form>`;
  }

  function managedSites() {
    return [...state.sites, ...(state.locations || [])].filter((site) => site.canManage);
  }

  function renderRally(attackTarget) {
    const sites = managedSites();
    const sources = sites.filter((site) => total(site.reserve) > 0 && site.space);
    const hubs = sites.filter((site) => site.space?.free > 0 && sources.filter((from) => from.id !== site.id).length >= 2)
      .sort((a, b) => b.space.free - a.space.free);
    if (!hubs.length) return '<p class="war-muted">集结需要两处有可调兵力的据点，以及一个有空位的集结点。</p>';
    return `<form class="w-rally-form" data-war-form="rally">
      ${attackTarget ? `<p class="war-muted">到齐后可出征 ${html(attackTarget.name)}</p>` : ''}
      <label class="w-field"><span>${ico('pin')}集结点</span><select name="site">
        ${hubs.map((site) => `<option value="${html(site.id)}">${html(siteLabel(site))} · 空位 ${site.space.free}</option>`).join('')}
      </select></label>
      <div class="w-rally-sources" role="group" aria-label="选择集结部队的出发地">
        ${sources.map((site, index) => `<div class="w-rally-source" data-from="${html(site.id)}">
          <div class="w-rally-row">
            <label class="w-rally-check">
              <input type="checkbox" data-rally-pick>
              <span><strong title="${html(siteLabel(site))}">${html(site.name)}</strong><small data-rally-line></small></span>
            </label>
            <button type="button" class="btn w-rally-adjust" data-war-action="editRallySource"
              aria-expanded="false" aria-controls="rallySource${index}" aria-label="调整${html(site.name)}兵力" hidden>调数量</button>
          </div>
          <fieldset id="rallySource${index}" class="w-rally-editor" disabled hidden aria-label="${html(site.name)}的兵力">
            ${UI.unitRows({ maxMap: site.reserve, values: site.reserve, fieldName: '集结数量', compact: true,
              detail: (kind) => `可调 ${site.reserve[kind]}` })}
          </fieldset>
        </div>`).join('')}
      </div>
      <div class="w-rally-footer">
        <p class="war-muted w-form-status" role="status" data-rally-status></p>
        ${UI.actionBtn({ icon: 'flag', label: '确认集结', type: 'submit', tone: 'primary', disabled: true })}
      </div>
    </form>`;
  }

  function setRallyEditor(row, open) {
    row.querySelector('.w-rally-editor').hidden = !open;
    row.querySelector('.w-rally-adjust').setAttribute('aria-expanded', String(open));
  }

  function syncRally(form) {
    const target = siteFor(form.elements.site.value);
    const batch = rallyRequests.get(form);
    const rows = [...form.querySelectorAll('.w-rally-source')];
    const candidates = [];
    const preview = [];
    let grain = 0, soldiers = 0, ready = !!target?.canManage, finding = false, blocked = false, invalid = false;
    for (const row of rows) {
      const pick = row.querySelector('[data-rally-pick]');
      const fields = row.querySelector('fieldset');
      const source = siteFor(row.dataset.from);
      const available = total(source?.reserve);
      const line = row.querySelector('[data-rally-line]');
      row.hidden = row.dataset.from === target?.id;
      pick.disabled = !source?.canManage || !available;
      if (row.hidden || pick.disabled) pick.checked = false;
      row.classList.toggle('is-picked', pick.checked);
      row.querySelector('.w-rally-adjust').hidden = fields.disabled = !pick.checked;
      if (!pick.checked) {
        setRallyEditor(row, false);
        line.textContent = `可调 ${number(available)} 兵`;
        continue;
      }
      const troops = troopInputs(fields);
      const num = total(troops);
      const route = batch?.target === target?.id ? batch?.paths.get(row.dataset.from) : undefined;
      line.textContent = `${number(num)} 兵 · ${route ? distanceLabel(route.distance) : route === null ? '无可通行路线' : '查找路线中'}`;
      if (route) {
        preview.push(route.path);
        grain += Math.ceil(route.grainPerSoldier[0] * num);
      }
      soldiers += num;
      const valid = num > 0 && source?.canManage && KINDS.every((kind) =>
        Number.isSafeInteger(troops[kind]) && troops[kind] >= 0 && troops[kind] <= (source.reserve?.[kind] || 0));
      if (!route || !valid) ready = false;
      finding ||= route === undefined;
      blocked ||= route === null;
      invalid ||= !valid;
      candidates.push({ from: row.dataset.from, troops, route: route?.id });
    }
    const cap = target?.space?.free || 0;
    const limit = state.rules.rallySources || 12;
    const availableGrain = state.me?.side?.grain || 0;
    const fit = soldiers <= cap && grain <= availableGrain;
    const allowed = ready && candidates.length >= 2 && candidates.length <= limit && fit;
    form.querySelector('[type=submit]').disabled = !allowed;
    const status = form.querySelector('[data-rally-status]');
    const summary = candidates.length < 2 ? '请选择至少两处出发地'
      : candidates.length > limit ? `最多选择 ${limit} 处出发地`
      : soldiers > cap ? `共 ${number(soldiers)} 兵 · 集结点剩 ${number(cap)} 位`
      : invalid ? '请检查各出发地的兵力数量'
      : blocked ? '有部队无法到达集结点'
      : finding ? '查找集结路线中…'
      : grain > availableGrain ? `需 ${number(grain)} 军粮 · 军粮不足`
      : `${candidates.length} 处 · ${number(soldiers)} 兵 · ${number(grain)} 军粮`;
    if (status.textContent !== summary) status.textContent = summary;
    if (batch?.preview?.length !== preview.length || preview.some((path, i) => path !== batch.preview[i])) {
      if (batch) batch.preview = preview;
      app?.setMarchPreviews(preview);
    }
    return allowed ? { site: target.id, sources: candidates } : null;
  }

  async function loadRallyRoutes(form) {
    syncRally(form);
    const target = form.elements.site.value;
    const old = rallyRequests.get(form);
    const batch = { target, paths: old?.target === target ? new Map(old.paths) : new Map() };
    rallyRequests.set(form, batch);
    const picks = [...form.querySelectorAll('[data-rally-pick]:checked')];
    await Promise.all(picks.map(async (pick) => {
      const from = pick.closest('[data-from]').dataset.from;
      if (batch.paths.get(from)) return;
      try {
        const data = await request(endpoint + '?' + new URLSearchParams({ from, to: target }));
        batch.paths.set(from, data.routes.find((route) => !route.blocked) || null);
      } catch { batch.paths.set(from, null); }
      if (form.isConnected && get('warOffice').open && rallyRequests.get(form) === batch) syncRally(form);
    }));
  }

  const grainRoom = (side) => Math.max(0, side.storage - side.grain);

  function grainExchangeLimit(crop, room) {
    return crop ? Math.min(crop.quantity, Math.floor(room / crop.food)) : 0;
  }

  function syncGrainForm(form) {
    const crop = state.me.crops.find((item) => item.id === form.elements.crop.value);
    const room = grainRoom(state.me.side);
    const limit = grainExchangeLimit(crop, room);
    const quantity = form.elements.amount;
    quantity.max = limit;
    const amount = quantity.valueAsNumber;
    const valid = Number.isSafeInteger(amount) && amount >= 1 && amount <= limit;
    const maximum = form.querySelector('[data-grain-max]');
    maximum.disabled = !limit;
    maximum.dataset.quantity = limit;
    maximum.querySelector('small').textContent = limit ? `×${number(limit)} · +${number(limit * crop.food)} 粮` : '';
    form.querySelector('[data-grain-submit]').disabled = !valid;
    form.querySelector('[data-grain-stock]').textContent = crop ? `库存 ${number(crop.quantity)} · 每个 +${number(crop.food)} 粮` : '作物已用完';
    form.querySelector('[data-grain-quote]').textContent = valid ? `+${number(amount * crop.food)} 军粮`
      : limit ? `最多可换 ${number(limit)} 个` : '剩余库容不足';
    form.closest('.w-card').querySelector('[data-grain-room]').textContent = number(room);
  }

  function renderOffice(tab, preferredDistrict, draft) {
    page = tab;
    const office = get('warOfficeBody');
    const side = state.me?.side;
    const site = siteFor(officeSiteId);
    const sitePage = tab === 'garrison' || tab === 'recruit' || tab === 'march';
    get('warOfficeTitle').textContent = tab === 'garrison' && site ? site.name : OFFICE_TITLE[tab];
    get('warOfficeIcon').innerHTML = tab === 'fund'
      ? '<img src="./war-mark.svg" width="30" height="30" alt="">' : ico(OFFICE_ICONS[tab]);
    get('warOfficeBack').hidden = !['garrison', 'transfer', 'recruit'].includes(tab);
    get('warOfficeSubtitle').textContent = tab === 'garrison' && site ? `${state.rules.types[site.type].name} · ${coordinates(site)}`
      : sitePage ? (site ? siteLabel(site) : '') : tab === 'reports' ? '全局战报' : (state.me?.chamber || '');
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
      const room = grainRoom(side);
      const crops = state.me.crops;
      const previousCrop = office.querySelector('.w-grain-form select')?.value;
      const choice = crops.find((crop) => crop.id === previousCrop && grainExchangeLimit(crop, room)) ||
        crops.find((crop) => grainExchangeLimit(crop, room)) || crops[0];

      office.innerHTML = `<div class="w-fund">${resGrid}
        <form data-war-form="gold" class="w-card">
          <div class="w-card-head"><span class="w-section-title">${ico('gold')}捐献</span><span class="war-muted">个人金币 ${number(state.me.gold)}</span></div>
          ${state.me.gold > 0 ? `<div class="w-input-row"><input name="amount" type="number" inputmode="numeric" enterkeyhint="done" min="1" max="${state.me.gold}" placeholder="金币数量" aria-label="捐献金币数量" required><button class="w-btn is-primary" type="submit">入库</button></div>` : ''}
        </form>
        <div class="w-card">
          <div class="w-card-head"><span class="w-section-title">${ico('grain')}作物补给</span><span class="war-muted">可存 <b data-grain-room>${number(room)}</b> 粮</span></div>
          <p class="war-muted">每小时产粮 ${number(side.grainIncome)} · 养兵 ${number(side.grainUpkeep)}</p>
          ${crops.length ? `<form data-war-form="grain" class="w-grain-form">
            <div class="w-grain-inputs">
              <select name="crop" aria-label="仓库作物">${crops.map((crop) =>
                `<option value="${html(crop.id)}"${crop === choice ? ' selected' : ''}>${html(crop.name)}</option>`).join('')}</select>
              <input name="amount" type="number" min="1" step="1" value="1" inputmode="numeric" aria-label="作物数量" required>
            </div>
            <div class="w-grain-quote"><span class="war-muted" data-grain-stock></span><output data-grain-quote></output></div>
            <div class="w-grain-actions">
              <button type="submit" class="w-btn is-primary" data-grain-submit>${ico('grain')}兑换</button>
              <button type="submit" class="w-btn" data-grain-max formnovalidate>${ico('granary')}<span class="w-btn-t"><strong>兑换最多</strong><small></small></span></button>
            </div>
          </form>` : '<p class="war-muted">仓库暂无可兑换作物</p>'}
        </div></div>`;
      const form = office.querySelector('.w-grain-form');
      if (form) syncGrainForm(form);
    } else if (tab === 'orders') {
      office.innerHTML = state.armies.map((army) => armyCard(army)).join('') ||
        '<div class="w-card"><p class="war-muted">暂无军令</p></div>';
    } else if (tab === 'territory') {
      office.innerHTML = renderDirectory(preferredDistrict);
    } else if (tab === 'garrison') {
      office.innerHTML = renderGarrison(site);
    } else if (tab === 'recruit') {
      office.innerHTML = renderRecruit(site);
    } else if (tab === 'transfer' || tab === 'march') {
      office.innerHTML = renderDispatch(tab, officeSiteId, draft);
      const dispatch = office.querySelector('.w-troop-form');
      if (dispatch) updateDispatch(dispatch, draft);
    } else if (tab === 'rally') {
      office.innerHTML = renderRally(site);
      if (office.firstElementChild?.matches('.w-rally-form')) syncRally(office.firstElementChild);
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
    syncFormSummary(office.querySelector('.w-troop-form'));
    countdowns();
  }

  function setOfficeCollapsed(collapsed) {
    const dialog = get('warOffice'), toggle = get('warOfficeToggle');
    dialog.classList.toggle('is-collapsed', collapsed);
    toggle.textContent = collapsed ? '展开' : '收起';
    toggle.setAttribute('aria-expanded', String(!collapsed));
  }

  function openOffice(tab, { site, district: region, draft } = {}) {
    closeMapPicker();
    const dialog = get('warOffice');
    const mapPanel = mapOffices.has(tab);
    if (dialog.open && dialog.classList.contains('is-map-office') !== mapPanel) dialog.close();
    dialog.classList.toggle('is-map-office', mapPanel);
    dialog.classList.toggle('is-rally-office', tab === 'rally');
    dialog.classList.remove('is-inspecting-map');
    get('warOfficeToggle').hidden = !mapPanel;
    setOfficeCollapsed(false);
    officeSiteId = site;
    app?.setMarchPreview(null);
    get('warOfficeNotice').textContent = '';
    renderOffice(tab, region, draft);
    if (!dialog.open) {
      if (mapPanel) dialog.show();
      else dialog.showModal();
    }
    else (get('warOfficeBack').hidden ? get('warOfficeClose') : get('warOfficeBack')).focus({ preventScroll: true });
    get('warOfficeBody').scrollTop = 0;
    renderPlot();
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
    const maxWall = meta.maxWall ?? state?.rules?.types[type]?.wall ?? wall ?? 0;
    const atkName = meta.atkName || '攻方';
    const defName = meta.defName || target?.name || '守方';
    const aCount = total(a?.troops || slotsToTroops(a?.slots));
    const dCount = total(d?.troops || slotsToTroops(d?.slots));
    const aMax = Math.max(1, total(activeReport?.inputs?.a?.troops || encounter?.a?.pool) || aCount);
    const dMax = Math.max(1, total(activeReport?.inputs?.d?.troops || encounter?.d?.pool) || dCount);
    const aPct = Math.max(0, Math.min(100, Math.round((aCount / aMax) * 100)));
    const dPct = Math.max(0, Math.min(100, Math.round((dCount / dMax) * 100)));
    const wallPct = maxWall > 0 ? Math.max(0, Math.min(100, Math.round(((wall || 0) / maxWall) * 100))) : 0;

    const env = activeReport?.env;
    const wallValue = (wall || 0) + '/' + maxWall;
    const defense = maxWall > 0
      ? `<span class="w-bf-wall">${defenseLabel(bMode)} <b>${wallValue}</b></span><span class="w-bf-wall-bar"><i style="width:${wallPct}%"></i></span>`
      : '';
    const faction = (icon, name, count, pct, morale, side) => `<div class="w-bf-side is-${side}">
      <div class="w-bf-side-top">${ico(icon)}<b title="${html(name)}">${html(name)}</b></div>
      <div class="w-bf-bar"><i style="width:${pct}%"></i></div>
      <div class="w-bf-counts"><strong>${count} 兵</strong>
        ${activeReport ? `<span title="士气 ${morale}" aria-label="士气 ${morale}">${ico('morale')}${morale}</span>` : ''}</div>
    </div>`;

    if (encounter?.mode === 'defend') {
      get('warFieldStats').innerHTML = faction('shield', defName, dCount, dPct, moraleD, 'def') + defense;
      return;
    }
    get('warFieldStats').innerHTML = `
      ${faction('sword', atkName, aCount, aPct, moraleA, 'atk')}
      <div class="w-bf-center">
        <span class="w-bf-mode" ${env ? `title="${html(env.name)} · ${html(env.tip)}"` : ''}>
          ${ico(bMode === 'siege' ? 'city' : 'camp')}${bMode === 'siege' ? '攻城' : '野战'}</span>
        ${defense}
      </div>
      ${faction('shield', defName, dCount, dPct, moraleD, 'def')}`;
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
      const unit = B.UNITS[k];
      const label = TITLES[k] + '，移速 ' + unit.speed + (k === 'arch' ? '，射程 ' : '，接战距离 ') + unit.range + ' 格，待布阵 ' + rem + ' 人';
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
    const dPool = { ...guardTroops(target) };
    const aSlots = B.groupSlots(aPool, { mode: 'default', rows: ROWS_DEFAULT });
    const dSlots = B.groupSlots(dPool, { mode: bMode === 'siege' ? 'outer' : 'default', rowCount: B.gridRows('d', bMode), rows: ROWS_DEFAULT });
    const maxWall = state?.rules?.types[target.type]?.wall ?? target.wall ?? 0;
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
    if (!target?.canManage) return;
    if (!total(guardTroops(target))) { notice('先分配守军，再设置阵型'); return; }
    const bMode = battleModeFor(target.type);
    selectedCell = null;
    const dPool = { ...guardTroops(target) };
    const dSlots = cloneSlots(target.slots && target.slots.length
      ? target.slots
      : B.groupSlots(dPool, { mode: bMode === 'siege' ? 'inner' : 'default', rowCount: B.gridRows('d', bMode), rows: target.rows }));
    const maxWall = state?.rules?.types[target.type]?.wall ?? target.wall ?? 0;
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

  const savedWallLimit = (defender, type) => defender.maxWall ?? (defender.wall || state?.rules?.types[type]?.wall || 0);

  function replay(report) {
    if (!report?.inputs || !Array.isArray(report.rounds)) return;
    const type = report.type || encounter?.target?.type || state.sites.find((s) => s.name === report.target)?.type || 'camp';
    const bMode = report.battleMode || battleModeFor(type);
    const maxWall = savedWallLimit(report.inputs.d, type);
    encounter = null;
    activeReport = report;
    replayPaused = false;
    replayIndex = 0;
    replayPhase = '列阵';
    selectedCell = null;

    showField({ battleMode: bMode, editable: false });
    if (!field) { activeReport = null; return; }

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
    renderReplayDock().value = 0;
    const currentField = field;
    currentField.whenFirstFrame().then(() => {
      if (field === currentField && activeReport === report) scheduleReplayStep();
    });
  }

  function openBattlePreview(mode) {
    if (!state?.playtest || !['camp', 'siege'].includes(mode)) return;
    const siege = mode === 'siege';
    const attackers = { spear: 36, arch: 20, cav: 16, siege: 8 };
    const defenders = { spear: 24, arch: 15, cav: 8, siege: 0 };
    const a = { troops: attackers, slots: B.groupSlots(attackers) };
    const d = { troops: defenders, mode, slots: B.groupSlots(defenders, {
      mode: siege ? 'inner' : 'default', rowCount: B.gridRows('d', mode)
    }), wall: siege ? 145 : 30, maxWall: siege ? 145 : 30, breachLimit: siege ? 61 : undefined };
    if (!siege) {
      // The open right wing lets the preview demonstrate a flank alongside frontal contact.
      const cavalry = a.slots.find(slot => slot.kind === 'cav' && slot.col === 4);
      const spear = a.slots.find(slot => slot.row === 0 && slot.col === 4);
      const archer = d.slots.find(slot => slot.kind === 'arch' && slot.col === 1);
      [cavalry.row, spear.row] = [spear.row, cavalry.row];
      Object.assign(archer, { row: 1, col: 3 });
    }
    previewReport = {
      id: 'local-battle-preview', at: Date.now(), inputs: { a, d },
      target: siege ? '城池预览' : '营地预览', type: siege ? 'fort' : 'camp',
      attackerName: '试玩攻方', defenderName: '试玩守方', ...B.battle(a, d, 91)
    };
    replay(previewReport);
  }

  function replayControl(action, icon, label) {
    return `<button type="button" class="w-btn w-transport-btn" data-war-action="${action}"
      aria-label="${label}" title="${label}">${ico(icon)}</button>`;
  }

  function renderReplayDock() {
    if (!activeReport) return;
    const controls = get('warFieldControls');
    if (!controls.querySelector('.w-transport')) {
      controls.innerHTML = `<div class="w-bf-dock w-transport">
        ${replayControl('togglePause', 'pause', '暂停')}
        <span class="w-transport-progress"><b></b><progress value="0" aria-label="战斗进度"></progress></span>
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
    const totalRounds = activeReport.rounds.length;
    const counter = controls.querySelector('.w-transport-progress');
    counter.querySelector('b').textContent = replayPhase;
    const progress = counter.querySelector('progress');
    progress.max = totalRounds + 1;
    return progress;
  }

  function replayOutcome(report) {
    return report.outcome || (report.win === 'a' && total(report.left.d) ? 'defender-routed' : '');
  }

  function retreatSide(report) {
    const defeated = report.win === 'a' ? 'd' : 'a';
    return total(report.left[defeated]) ? defeated : null;
  }

  function setReplayProgress(progress, value, phase) {
    progress.value = value;
    if (phase === replayPhase) return;
    replayPhase = phase;
    progress.previousElementSibling.textContent = phase;
  }

  function scheduleReplayStep() {
    if (!activeReport) return;
    const round = activeReport.rounds[replayIndex];
    if (!round) {
      const report = activeReport;
      const side = retreatSide(report);
      const progress = renderReplayDock();
      field.showAftermath(side, {
        occupy: report.win === 'a' && total(report.left.a) > 0,
        leadIn: report.rounds.length ? 0 : 900,
        onProgress: (fraction, phase) => setReplayProgress(progress, report.rounds.length + fraction, phase),
        onComplete: () => finishReplay(report)
      });
      return;
    }
    const { a, d } = activeReport.inputs;
    const prevRound = replayIndex > 0 ? activeReport.rounds[replayIndex - 1] : null;
    const prevA = prevRound ? prevRound.slotsA : B.normalizeSlots(a);
    const type = activeReport.type || 'camp';
    const bMode = activeReport.battleMode || battleModeFor(type);
    const prevD = prevRound ? prevRound.slotsD : B.normalizeSlots(d, B.gridRows('d', bMode));
    const maxWall = savedWallLimit(d, type);

    replayIndex++;
    const index = replayIndex;
    const progress = renderReplayDock();
    progress.value = index - 1;
    field.animateRound({
      roundIndex: index,
      prevA,
      prevD,
      nextA: round.slotsA,
      nextD: round.slotsD,
      wall: round.wall,
      maxWall,
      moraleA: round.moraleA ?? 100,
      moraleD: round.moraleD ?? 100,
      shots: round.shots,
      contacts: round.contacts,
      ranks: round.ranks,
      leadIn: index === 1 ? 900 : 0,
      exchange: index === 1 ? 1720 : activeReport.rounds.length > 16 ? 1290 : 1450,
      onProgress: (fraction, phase) => setReplayProgress(progress, index - 1 + fraction,
        index > 1 && phase === '前进' ? '补位' : phase),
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

  function finishReplay(report, skip = false) {
    if (activeReport !== report) return;
    const { a, d } = report.inputs;
    const lastRound = report.rounds[report.rounds.length - 1];
    const type = report.type || 'camp';
    const bMode = report.battleMode || battleModeFor(type);
    const maxWall = savedWallLimit(d, type);

    syncFieldTopStats(
      { troops: report.left.a },
      { troops: report.left.d },
      report.wallLeft,
      lastRound?.moraleA ?? 100,
      lastRound?.moraleD ?? 100,
      { type, battleMode: bMode, maxWall, atkName: report.attackerName || '攻方', defName: report.defenderName || report.target }
    );
    if (skip) {
      field.setData({
        aSlots: lastRound?.slotsA || (total(report.left.a) ? B.normalizeSlots(a) : []),
        dSlots: lastRound?.slotsD || (total(report.left.d) ? B.normalizeSlots(d, B.gridRows('d', bMode)) : []),
        wall: report.wallLeft,
        maxWall,
        moraleA: lastRound?.moraleA ?? 100,
        moraleD: lastRound?.moraleD ?? 100,
        targetName: report.target,
        battleMode: bMode,
        round: report.rounds.length
      });
      field.showAftermath(retreatSide(report), { skip: true, occupy: report.win === 'a' && total(report.left.a) > 0 });
    }
    field.setPlaybackRate(1);
    const aLeft = total(report.left.a), dLeft = total(report.left.d);
    const outcome = replayOutcome(report);
    const retreat = retreatSide(report);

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
    ${OUTCOME_TEXT[outcome] || retreat ? `<p class="w-result-reason">${[OUTCOME_TEXT[outcome],
      retreat && (retreat === 'a' ? aLeft : dLeft) + ' 兵离场'].filter(Boolean).join(' · ')}</p>` : ''}
    <div class="w-result-metrics">
      <span>${ico('sword')}<small>攻方</small><b>${aLeft}</b><small>−${report.lossA}</small></span>
      <span>${ico('shield')}<small>守方</small><b>${dLeft}</b><small>−${report.lossD}</small></span>
      ${maxWall > 0 ? `<span>${ico(bMode === 'siege' ? 'city' : 'camp')}<small>${defenseLabel(bMode)}</small><b>${report.wallLeft}</b></span>` : ''}
    </div>
    <div class="w-acts">${actions}</div>`;
    get('warFieldControls').replaceChildren();
    activeReport = null;
  }

  /* ================================================================
   * Event Delegation
   * ================================================================ */
  async function onAction(event) {
    const clicked = event.target.closest('[data-war-action]');
    if (!clicked || !state) return;
    const { warAction: action, id } = clicked.dataset;

    if (action === 'office') { openOffice(id); return; }
    if (action === 'rallyFromMarch') { openOffice('rally', { site: id }); return; }
    if (action === 'toggleMapOffice') {
      setOfficeCollapsed(!get('warOffice').classList.contains('is-collapsed'));
      return;
    }
    if (action === 'resumeMapOffice') {
      get('warOffice').classList.remove('is-inspecting-map');
      setOfficeCollapsed(false);
      renderPlot();
      get('warOfficeToggle').focus({ preventScroll: true });
      return;
    }
    if (action === 'editRallySource') {
      const row = clicked.closest('.w-rally-source');
      const open = clicked.getAttribute('aria-expanded') !== 'true';
      for (const entry of row.closest('form').querySelectorAll('.w-rally-source')) {
        setRallyEditor(entry, entry === row && open);
      }
      return;
    }
    if (action === 'officeBack') {
      if (page === 'recruit') openOffice('garrison', { site: officeSiteId });
      else openOffice('territory');
      return;
    }
    if (action === 'openDistrict') {
      openOffice('territory', { district: window.WAR_DATA.regionId(id) });
      return;
    }
    if (action === 'transferAtSite') {
      const site = siteFor(id);
      const role = site && siteTransferRole(site);
      if (role) await pickOnMap(role, role === 'from' ? { to: id } : { from: id });
      else notice('此据点暂无可用的调兵方向');
      return;
    }
    if (action === 'pickDispatchOnMap') {
      const form = clicked.closest('[data-war-form="transfer"]');
      if (form) await pickOnMap(id, dispatchDraft(form));
      return;
    }
    if (action === 'resumeDispatch' && mapPick) {
      openOffice('transfer', { draft: mapPick.draft });
      return;
    }
    if (action === 'chooseDispatchPin') { await selectDispatchPin(id); return; }
    if (action === 'chooseDispatchOption') { await chooseDispatchOption(id); return; }
    const sitePages = { manageSite: 'garrison', recruitSite: 'recruit', marchSite: 'march' };
    if (sitePages[action]) { openOffice(sitePages[action], { site: id }); return; }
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
    if (activeReport && (action === 'togglePause' || action === 'skip')) {
      if (action === 'skip') { finishReplay(activeReport, true); return; }
      replayPaused = !replayPaused;
      field.setPlaybackRate(replayPaused ? 0 : 1);
      renderReplayDock();
      return;
    }
    if (action === 'battle') enterBattle(state.armies.find((a) => a.id === id));
    if (action === 'defense') defend(siteFor(id));
    if (action === 'report') {
      if (previewReport && id === previewReport.id && state.playtest) { replay(previewReport); return; }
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
    if (action === 'repair') {
      if (await send('repair', { site: id })) notice('修缮完成', 'success');
      poll();
      return;
    }
    if (['build', 'join', 'station', 'withdraw'].includes(action)) {
      const [pid, type] = String(id || '').split('/');
      const result = await send(action, { pid: Number(pid), type, site: id, army: id });
      if (result && get('warBattle').open) get('warBattle').close();
      poll();
    }
  }

  async function onSubmit(event) {
    const form = event.target;
    const action = form.dataset.warForm;
    if (!action || !state) return;
    event.preventDefault();
    if (action === 'rally') {
      const order = syncRally(form);
      if (order && await send('rally', order)) {
        get('warOffice').close();
        notice('集结军令已下达，到齐后可从集结点出征', 'success');
      }
      poll();
      return;
    }
    if (action === 'gold') {
      if (await send('gold', { amount: Number(form.elements.amount.value) })) notice('战金已入库', 'success');
      return;
    }
    if (action === 'grain') {
      const crop = form.elements.crop.value;
      const amount = event.submitter?.hasAttribute('data-grain-max')
        ? Number(event.submitter.dataset.quantity) : form.elements.amount.valueAsNumber;
      if (Number.isSafeInteger(amount) && amount > 0 && await send('grain', { crop, amount })) {
        notice('军粮已入库', 'success');
      }
      poll();
      return;
    }

    const site = form.elements.site.value;
    const troops = troopInputs(form);
    const source = form.elements.from && dispatchSource(form.elements.from.value, action);
    const instant = event.submitter?.dataset.instant === '1' && action === 'march';
    const existingArmies = instant ? new Set(state.armies.map((army) => army.id)) : null;
    const result = await send(action, {
      site, troops, instant,
      from: source?.site?.id,
      army: source?.army?.id,
      route: form.elements.route?.value,
      previous: form.dataset.before ? JSON.parse(form.dataset.before) : undefined
    });
    if (result) {
      if (instant) {
        const ready = result.armies.find((army) => army.to === site && !existingArmies.has(army.id) && canStartBattle(army));
        if (ready) enterBattle(ready);
      } else {
        const success = { garrison: '守军已保存', recruit: `已排训 ${total(troops)} 兵`, transfer: '调兵军令已确认', march: '出征军令已确认' };
        notice(success[action], 'success');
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
      const form = event.target.closest('.w-troop-form');
      if (form) syncFormSummary(form);
      const supply = event.target.closest('.w-grain-form');
      if (supply) syncGrainForm(supply);
      const rally = event.target.closest('.w-rally-form');
      if (rally) syncRally(rally);
    });
    document.addEventListener('change', (event) => {
      const supply = event.target.closest('.w-grain-form');
      if (supply) syncGrainForm(supply);
      const rally = event.target.closest('.w-rally-form');
      if (rally && (event.target.name === 'site' || event.target.hasAttribute('data-rally-pick'))) loadRallyRoutes(rally);
      const form = event.target.closest('.w-troop-form');
      if (!form) return;
      if (event.target.name === 'from' || event.target.name === 'site') updateDispatch(form);
      else if (event.target.name === 'route') {
        app?.setMarchPreview(selectedRoute(form)?.path);
        syncFormSummary(form);
      }
    });

    get('warOffice').addEventListener('close', () => {
      if (get('warOffice').open) return;
      app?.setMarchPreview(null);
      renderPlot();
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
    currentWeather() { return state?.weather; },
    attach(scene, switchRegion) { app = scene; switchMapRegion = switchRegion; if (state) app.setWarSites(state); },
    detach() { closeMapPicker(); app = null; switchMapRegion = null; },
    openDirectory() { if (state) openOffice('territory'); },
    openBattlePreview,
    closePlot() { select(null); },
    setDistrict(id) {
      district = id;
      if (mapPick) { mapPick.choice = null; renderMapPicker(); }
    },
    onParcel(cell) {
      if (!cell || !state) {
        if (mapPick) return true;
        select(null);
        return false;
      }
      const id = 'p-' + cell.pid;
      if (selectDispatchSite(siteFor(id) ? id : 't-' + cell.pid)) return true;
      if (siteFor(id)) {
        select({ id, cell });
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
      if (cell.buildable) {
        select({ id, cell });
        return true;
      }
      select(null);
      return false;
    },
    onLandmark(lm) {
      if (selectDispatchSite(lm && 'l-' + lm.id)) return true;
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
