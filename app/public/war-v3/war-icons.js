/* 荆紫关 V3 · 图标库：100% 继承主版本 townicons.js (48×48 深褐描边扁平国风插画)，补齐兵种与城防图标 */
(function (root) {
  'use strict';

  var K = '#4a3420';
  function svg(body) {
    return '<svg viewBox="0 0 48 48" fill="none" stroke="' + K + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  // 直接复用主版本 TownIcon 的同源图标映射
  var TOWN_ALIAS = {
    hall: 'hall',
    guild: 'hall',
    compass: 'compass',
    flag: 'flag',
    scroll: 'scroll',
    trophy: 'trophy',
    pin: 'pin',
    barn: 'barn',
    view: 'barn',
    gold: 'coin',
    grain: 'bowl',
    ore: 'quality',
    repair: 'build',
    transfer: 'transfer',
    recruit: 'people',
    watchtower: 'tower',
    granary: 'depot',
    mine: 'workshop',
    workshop: 'workshop',
    farm: 'farmshop',
    farmstead: 'farmshop',
    village: 'farmshop',
    shop: 'grocery',
    streetfront: 'grocery',
    relay: 'inn',
    market: 'market',
    stele: 'stele',
    homestead: 'yard',
    courtyard: 'yard',
    hamlet: 'home',
    plot: 'lot'
  };

  // 与 townicons.js 完全同画风的战争专属 48×48 图标
  var WAR_EXTRA = {
    spear: svg('<circle cx="18" cy="29" r="10" fill="#e6d3a8"/><circle cx="18" cy="29" r="5" fill="#c9961e"/><path d="M10 39L34 15" stroke-width="3"/><path d="M40 9l-10 4 6 6 4-10z" fill="#e0553f"/><path d="M29 17c-3 1-5 3-5 6 3 0 5-1 7-3" fill="#ff6b5b"/>'),
    cav: svg('<path d="M9 38l4-13 8-7 9 3-3 7 6 10H9z" fill="#c9884a"/><path d="M25 18l4-7 5 2-2 7" fill="#f2c94c"/><circle cx="29" cy="21" r="1.6" fill="#4a3420" stroke="none"/><path d="M6 39h36"/><path d="M14 29L37 11" stroke-width="2.5"/><path d="M37 11l-7 1 4 4z" fill="#e0553f"/>'),
    arch: svg('<path d="M15 8c12 5 18 11 18 16s-6 11-18 16" stroke="#9a6440" stroke-width="3"/><path d="M15 8v32" stroke="#b39a72" stroke-width="1.8"/><path d="M9 24h30"/><path d="M33 19l7 5-7 5" fill="#2f9e78"/><path d="M9 21l5 3-5 3z" fill="#e0553f"/>'),
    siege: svg('<path d="M9 29l6-11h18l4 11H9z" fill="#d9b47c"/><path d="M6 23h34" stroke="#5f6b74" stroke-width="4"/><path d="M36 18l7 5-7 5z" fill="#e0553f"/><circle cx="16" cy="35" r="5" fill="#9a6440"/><circle cx="32" cy="35" r="5" fill="#9a6440"/>'),

    city: svg('<path d="M6 39h36"/><rect x="10" y="23" width="28" height="16" fill="#f3e7cc"/><path d="M6 23l18-9 18 9z" fill="#5f6b74"/><path d="M13 14l11-6 11 6z" fill="#4b5660"/><rect x="20" y="29" width="8" height="10" fill="#c95a46"/>'),
    pass: svg('<path d="M6 39h36"/><path d="M8 39V18h8v5h16v-5h8v21z" fill="#d8cfbd"/><path d="M19 39v-9a5 5 0 0 1 10 0v9z" fill="#b5432c"/><path d="M12 18l12-8 12 8z" fill="#5f6b74"/>'),
    fort: svg('<path d="M6 39h36"/><path d="M9 39V17h7v4h16v-4h7v22z" fill="#c9c0ab"/><path d="M19 39v-9a5 5 0 0 1 10 0v9z" fill="#9a6440"/><path d="M15 17v-5l9-5 9 5v5z" fill="#5f6b74"/>'),
    camp: svg('<path d="M6 39h36"/><path d="M9 39L24 15l15 24z" fill="#f6e7c8"/><path d="M24 15V7l9 3.5-9 3.5" fill="#e0624c"/><path d="M19 39l5-10 5 10z" fill="#9a6440"/>'),
    outpost: svg('<path d="M8 39h32"/><path d="M14 39l3-18h14l3 18z" fill="#e6dcc6"/><path d="M11 21h26l-3-7H14z" fill="#c95a46"/><path d="M9 14l15-7 15 7z" fill="#5f6b74"/>'),

    sword: svg('<path d="M29 34l9-9L19 6H10v9l19 19z" fill="#eef2f5"/><path d="M26 37l12-12M32 31l7 7M10 38l8-8" stroke="#c95a46" stroke-width="3"/>'),
    shield: svg('<path d="M24 6l14 6v11c0 9-6 15.5-14 19-8-3.5-14-10-14-19V12l14-6z" fill="#dcefe4"/><path d="M24 14v18M16 22h16" stroke="#2f9e78" stroke-width="2.8"/>'),
    defend: svg('<path d="M24 6l14 6v11c0 9-6 15.5-14 19-8-3.5-14-10-14-19V12l14-6z" fill="#dcebf2"/><path d="M18 24l4 4 8-8" stroke="#2f749e" stroke-width="3"/>'),
    march: svg('<path d="M12 40V8"/><path d="M12 9h22l-5 7 5 7H12z" fill="#ff6b5b"/><path d="M22 33h16M33 28l5 5-5 5" stroke="#2f9e78" stroke-width="2.8"/>'),
    drill: svg('<circle cx="24" cy="24" r="16" fill="#fbf3df"/><circle cx="24" cy="24" r="10" fill="#ffe7df" stroke="#e0624c"/><circle cx="24" cy="24" r="4" fill="#e0624c"/>'),

    morale: svg('<path d="M24 7c4 6 10 10 10 18a10 10 0 1 1-20 0c0-4.5 2.5-8 5-11 .6 3 2.4 4.4 4 5-.4-4 .4-8 1-12z" fill="#ff9248"/>'),
    weight: svg('<path d="M24 7l5 10.5 11.5 1.7-8.3 8.1 2 11.5L24 33.3 13.8 38.8l2-11.5-8.3-8.1L19 17.5z" fill="#f2c94c"/>'),
    crit: svg('<path d="M26 5L10 26h12l-3 17 18-23H25l1-15z" fill="#f2c94c"/>'),
    flank: svg('<path d="M10 34c2-12 12-18 26-18"/><path d="M29 10l8 6-6 8" fill="#ff6b5b"/><circle cx="12" cy="34" r="4" fill="#ff6b5b"/>'),
    brace: svg('<path d="M24 7l12 5v10c0 8-5 14-12 17-7-3-12-9-12-17V12l12-5z" fill="#dcebf2"/><path d="M18 24l4 4 8-8" stroke="#2f749e" stroke-width="2.8"/>'),
    volley: svg('<path d="M9 34L30 13M18 38L39 17"/><path d="M24 13h7v7M33 17h6v6" stroke="#2f9e78" stroke-width="2.6"/>'),
    rally: svg('<path d="M11 39V9l24 8-24 8" fill="#f2c94c"/>'),
    dice: svg('<rect x="8" y="8" width="32" height="32" rx="7" fill="#fbf3df"/><circle cx="17" cy="17" r="2.6" fill="#e0624c" stroke="none"/><circle cx="31" cy="17" r="2.6" fill="#4a3420" stroke="none"/><circle cx="24" cy="24" r="2.6" fill="#2f9e78" stroke="none"/><circle cx="17" cy="31" r="2.6" fill="#4a3420" stroke="none"/><circle cx="31" cy="31" r="2.6" fill="#e0624c" stroke="none"/>'),
    grid: svg('<rect x="7" y="9" width="34" height="30" rx="4" fill="#fbf3df"/><path d="M7 19h34M7 29h34M18 9v30M30 9v30" stroke="#b39a72"/>'),
    play: svg('<path d="M15 10l22 14-22 14V10z" fill="#2f9e78"/>'),
    pause: svg('<rect x="13" y="10" width="7" height="28" rx="2" fill="#5f6b74"/><rect x="28" y="10" width="7" height="28" rx="2" fill="#5f6b74"/>'),
    fast: svg('<path d="M9 12l14 12-14 12V12zM25 12l14 12-14 12V12z" fill="#f2c94c"/>'),
    skip: svg('<path d="M10 12l16 12-16 12V12zM28 12l9 12-9 12V12z" fill="#2f9e78"/><path d="M39 12v24" stroke-width="3"/>'),
    shuffle: svg('<path d="M31 9h8v8M9 35L39 9M39 31v8h-8M29 29l10 10M9 13l10 10"/>'),
    split: svg('<path d="M24 38V25M24 25L12 13M24 25l12-12M12 21v-8h8M36 21v-8h-8"/>'),
    back: svg('<path d="M29 36L17 24l12-12" stroke-width="3"/>'),
    close: svg('<path d="M34 14L14 34M14 14l20 20" stroke-width="3"/>')
  };

  WAR_EXTRA.waterfort = WAR_EXTRA.pass;
  WAR_EXTRA.bastion = WAR_EXTRA.fort;
  WAR_EXTRA.muster = WAR_EXTRA.camp;

  function get(name, extraClass) {
    var townKey = TOWN_ALIAS[name];
    var body = (townKey && root.TownIcon && root.TownIcon(townKey)) ||
      WAR_EXTRA[name] ||
      (root.TownIcon && root.TownIcon(name)) ||
      WAR_EXTRA.city;
    return '<span class="w-ico ' + (extraClass || '') + '" data-wicon="' + name + '" aria-hidden="true">' + body + '</span>';
  }

  root.WAR_ICONS = Object.freeze({ get: get });
})(typeof window !== 'undefined' ? window : globalThis);
