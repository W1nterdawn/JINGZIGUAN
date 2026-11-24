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

  /** 滑动条 + 快捷按钮兵牌编组器（告别枯燥数字表单） */
  function unitStepper(opts) {
    var maxMap = opts.maxMap || {};
    var costs = opts.costs || null;
    var foodCost = opts.foodCost || null;
    var values = opts.values || {};
    var capLimit = opts.capLimit ?? 180;
    return '<div class="w-slider-list">' + KINDS.map(function (k) {
      var m = Math.max(0, Math.min(capLimit, maxMap[k] != null ? maxMap[k] : capLimit));
      var val = Math.max(0, Math.min(m, Number(values[k] || 0)));
      var step = m > 16 ? 5 : 1;
      var dis = m <= 0 ? ' disabled' : '';
      var sub = costs
        ? (ico('gold') + costs[k].cost + ' ' + ico('grain') + foodCost[k])
        : (UNIT_META[k].tag + ' · 可派 <b data-war-max="' + k + '">' + (maxMap[k] ?? 0) + '</b>');
      return '<div class="w-slider-card' + (m <= 0 ? ' is-zero' : '') + '" data-step-kind="' + k + '">' +
        '<div class="w-slider-top">' +
          '<div class="w-slider-name">' + ico(k) + '<div><strong>' + UNIT_META[k].name + '</strong><small>' + sub + '</small></div></div>' +
          '<div class="w-slider-val">' +
            '<button type="button" class="w-mini-btn" data-step-delta="-' + step + '" data-step-for="' + k + '" aria-label="减少"' + dis + '>−' + step + '</button>' +
            '<b class="w-num-badge" data-step-readout="' + k + '">' + val + '</b>' +
            '<button type="button" class="w-mini-btn" data-step-delta="' + step + '" data-step-for="' + k + '" aria-label="增加"' + dis + '>+' + step + '</button>' +
            '<button type="button" class="w-mini-btn is-max" data-step-max="' + k + '"' + dis + '>满</button>' +
          '</div>' +
        '</div>' +
        '<input class="w-range" type="range" name="' + k + '" min="0" max="' + m + '" step="1" value="' + val + '"' + dis + '>' +
      '</div>';
    }).join('') + '</div>';
  }

  /** 单列兵种行：只列出可用兵种，图标 + 名称 + 滑块 + 数量（出征 / 调兵 / 募兵共用） */
  function unitRows(opts) {
    var maxMap = opts.maxMap || {};
    var values = opts.values || {};
    var capLimit = opts.capLimit ?? 180;
    var costs = opts.costs || null;
    var kinds = KINDS.filter(function (k) { return opts.showAll || Number(maxMap[k] || 0) > 0; });
    if (!kinds.length) return '<div class="w-empty-inline">' + ico('shield') + '<span>没有可派兵力</span></div>';
    return '<div class="w-urows">' + kinds.map(function (k) {
      var m = Math.max(0, Math.min(capLimit, maxMap[k] != null ? maxMap[k] : capLimit));
      var val = Math.max(0, Math.min(m, Number(values[k] || 0)));
      var sub = costs ? (costs[k].cost + ' 金') : ('可派 ' + m);
      return '<div class="w-urow" data-step-kind="' + k + '">' +
        '<span class="w-urow-ico">' + ico(k) + '</span>' +
        '<span class="w-urow-name"><strong>' + UNIT_META[k].name + '</strong><small data-war-max="' + k + '">' + sub + '</small></span>' +
        '<input class="w-range" type="range" name="' + k + '" min="0" max="' + m + '" step="1" value="' + val + '" aria-label="' + UNIT_META[k].name + '数量">' +
        '<input class="w-urow-num" type="number" inputmode="numeric" enterkeyhint="done" min="0" max="' + m + '" step="1" value="' + val + '" data-step-readout="' + k + '" data-unit-number="' + k + '" aria-label="输入' + UNIT_META[k].name + '数量">' +
      '</div>';
    }).join('') + '</div>';
  }

  /** 快捷比例：全部 / 一半 / 清零 */
  function ratioChips() {
    return '<div class="w-ratio">' + [['1', '全部'], ['0.5', '一半'], ['0', '清零']].map(function (r) {
      return '<button type="button" class="w-ratio-btn" data-step-ratio="' + r[0] + '">' + r[1] + '</button>';
    }).join('') + '</div>';
  }

  function unitGuide(units) {
    return '<details class="w-unit-guide"><summary>' + ico('sword') + '兵种属性</summary>' +
      '<table><thead><tr><th scope="col">兵种</th><th scope="col">攻击</th><th scope="col">生命</th>' +
      '<th scope="col">射程</th><th scope="col">速度</th><th scope="col">破防</th></tr></thead><tbody>' +
      KINDS.map(function (kind) {
        var unit = units[kind];
        return '<tr><th scope="row">' + ico(kind) + esc(unit.name) + '</th><td>' + unit.atk + '</td><td>' + unit.hp +
          '</td><td>' + unit.range + ' 格</td><td>' + unit.speed + '×</td><td>' + unit.wall + '</td></tr>';
      }).join('') + '</tbody></table><p>远程行军按最慢兵种计速。未破城墙多占 1 格射程，近战无法越墙。</p></details>';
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
    unitStepper: unitStepper,
    unitRows: unitRows,
    ratioChips: ratioChips,
    unitGuide: unitGuide
  });
})(typeof window !== 'undefined' ? window : globalThis);
