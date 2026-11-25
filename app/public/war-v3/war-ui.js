/* 荆紫关 V3 · 深墨鎏金战略指挥台可复用 UI 组件库 */
(function (root) {
  'use strict';

  var esc = function (text) {
    return String(text ?? '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var ico = function (name, cls) {
    return root.WAR_ICONS ? root.WAR_ICONS.get(name, cls) : '';
  };

  var UNIT_META = {
    spear: { name: '枪兵', tag: '克骑', row: 0 },
    cav: { name: '骑兵', tag: '克弓', row: 0 },
    arch: { name: '弓兵', tag: '克枪', row: 2 },
    siege: { name: '攻城车', tag: '破城', row: 1 }
  };
  var KINDS = ['spear', 'cav', 'arch', 'siege'];

  /** 可视化进度条指标格 */
  function statGrid(items, cols) {
    var style = cols ? ' style="--cols:' + cols + '"' : '';
    return '<div class="w-stats"' + style + '>' + items.map(function (it) {
      var bar = it.pct != null
        ? '<div class="w-meter"><i style="width:' + Math.max(0, Math.min(100, it.pct)) + '%"></i></div>'
        : '';
      return '<div class="w-stat' + (it.tone ? ' is-' + it.tone : '') + '">' +
        '<div class="w-stat-k">' + ico(it.icon) + '<span>' + esc(it.label) + '</span></div>' +
        '<strong class="w-stat-v">' + esc(it.value) + '</strong>' + bar +
        '</div>';
    }).join('') + '</div>';
  }

  /** 分段胶囊 Tabs */
  function tabs(items, activeId, action, extraClass) {
    return '<nav class="w-tabs ' + (extraClass || '') + '">' + items.map(function (it) {
      var selected = it.id === activeId;
      var active = selected ? ' active' : '';
      var badge = it.badge ? '<em class="w-tab-badge">' + esc(it.badge) + '</em>' : '';
      return '<button type="button" class="w-tab' + active + '" aria-pressed="' + selected + '" data-war-action="' + esc(action) + '" data-id="' + esc(it.id) + '">' +
        (it.icon ? ico(it.icon) : '') + '<span>' + esc(it.label) + '</span>' + badge + '</button>';
    }).join('') + '</nav>';
  }

  /** 紧凑 4 兵种徽章方块 */
  function unitChips(troops, opts) {
    opts = opts || {};
    var active = KINDS.filter(function (k) { return (troops && troops[k] > 0) || opts.showZero; });
    if (!active.length) return '<div class="w-empty-inline">' + ico('shield') + '<span>暂无驻军</span></div>';
    return '<div class="w-unit-chips">' + active.map(function (k) {
      return '<span class="w-uchip" title="' + UNIT_META[k].name + ' · ' + UNIT_META[k].tag + '">' +
        ico(k) + '<span class="w-uchip-meta"><small>' + UNIT_META[k].name + '</small><b>' + Number(troops[k] || 0) + '</b></span></span>';
    }).join('') + '</div>';
  }

  /** 统一 LOGO + 按钮 */
  function actionBtn(o) {
    var cls = 'w-btn' + (o.tone ? ' is-' + o.tone : '') + (o.full ? ' is-full' : '') + (o.tile ? ' is-tile' : '') + (o.extra ? ' ' + o.extra : '');
    var dis = o.disabled ? ' disabled' : '';
    var sub = o.sub ? '<small>' + esc(o.sub) + '</small>' : '';
    return '<button type="' + (o.type || 'button') + '" class="' + cls + '" ' +
      (o.action ? 'data-war-action="' + esc(o.action) + '" ' : '') +
      (o.id != null ? 'data-id="' + esc(o.id) + '" ' : '') + dis + '>' +
      (o.icon ? ico(o.icon) : '') +
      '<span class="w-btn-t"><strong>' + esc(o.label) + '</strong>' + sub + '</span></button>';
  }

  /** 统一列表行 */
  function listRow(o) {
    var tag = o.action ? 'button' : 'div';
    var attrs = o.action ? ' type="button" data-war-action="' + esc(o.action) + '" data-id="' + esc(o.id) + '"' : '';
    var dot = o.color ? '<i class="w-faction-dot" style="background:' + esc(o.color) + '"></i>' : '';
    return '<' + tag + ' class="w-row' + (o.tone ? ' is-' + o.tone : '') + '"' + attrs + '>' +
      '<span class="w-row-ico">' + ico(o.icon) + '</span>' +
      '<span class="w-row-main"><span class="w-row-top">' + dot + '<strong>' + esc(o.title) + '</strong>' +
      (o.badge ? '<em class="w-pill">' + esc(o.badge) + '</em>' : '') + '</span>' +
      (o.meta ? '<small class="w-row-meta">' + esc(o.meta) + '</small>' : '') + '</span>' +
      (o.right ? '<span class="w-row-right">' + o.right + '</span>' : '') +
      '</' + tag + '>';
  }

  function unitRows(opts) {
    const kinds = KINDS.filter((kind) => opts.maxMap[kind] > 0);
    const fieldName = opts.fieldName || '数量';
    return '<div class="w-urows' + (opts.compact ? ' w-urows-compact' : '') + '">' + kinds.map((kind) => {
      const name = UNIT_META[kind].name;
      const value = opts.values?.[kind] ?? '';
      const input = opts.readOnly ? '' : `<input type="number" name="${kind}" inputmode="numeric" min="0"
        max="${opts.maxMap[kind]}" step="1" value="${value}" placeholder="0" aria-label="${name}${fieldName}">`;
      return `<div class="w-urow">
        <span class="w-urow-ico">${ico(kind)}</span>
        <span class="w-urow-name"><strong>${name}</strong><small>${esc(opts.detail(kind))}</small></span>
        ${input}
      </div>`;
    }).join('') + '</div>';
  }

  function unitGuide(units, troops, previous) {
    const totals = KINDS.map((kind) => {
      const counts = [troops.guards[kind], troops.reserve[kind], troops.orders[kind]];
      return '<tr><th scope="row">' + ico(kind) + esc(units[kind].name) + '</th>' +
        counts.map((value) => '<td>' + value + '</td>').join('') +
        '<td><strong>' + counts.reduce((sum, value) => sum + value, 0) + '</strong></td></tr>';
    }).join('');
    const armySize = KINDS.reduce((sum, kind) => sum + troops.guards[kind] + troops.reserve[kind] + troops.orders[kind], 0);
    return '<details class="w-unit-guide w-army-overview"' + (previous?.open ? ' open' : '') + '><summary>' +
      ico('sword') + '军队总览<small class="w-unit-guide-total">' + armySize + ' 兵</small></summary>' +
      '<table><thead><tr><th scope="col">兵种</th><th scope="col">守军</th><th scope="col">可调</th>' +
      '<th scope="col" title="包含在途、待战和待安置">军令</th><th scope="col">合计</th></tr></thead><tbody>' +
      totals + '</tbody></table><details class="w-unit-attributes"' +
      (previous?.querySelector('.w-unit-attributes')?.open ? ' open' : '') + '><summary>兵种属性</summary>' +
      '<table><thead><tr><th scope="col">兵种</th><th scope="col">攻击</th><th scope="col">生命</th>' +
      '<th scope="col">射程</th><th scope="col">速度</th><th scope="col">破防</th></tr></thead><tbody>' +
      KINDS.map(function (kind) {
        var unit = units[kind];
        return '<tr><th scope="row">' + ico(kind) + '<span>' + esc(unit.name) + '<small>' + UNIT_META[kind].tag + '</small></span></th><td>' + unit.atk + '</td><td>' + unit.hp +
          '</td><td>' + unit.range + ' 格</td><td>' + unit.speed + '×</td><td>' + unit.wall + '</td></tr>';
      }).join('') + '</tbody></table></details></details>';
  }

  root.WAR_UI = Object.freeze({
    UNIT_META: UNIT_META,
    KINDS: KINDS,
    esc: esc,
    ico: ico,
    statGrid: statGrid,
    tabs: tabs,
    unitChips: unitChips,
    actionBtn: actionBtn,
    listRow: listRow,
    unitRows: unitRows,
    unitGuide: unitGuide
  });
})(typeof window !== 'undefined' ? window : globalThis);
