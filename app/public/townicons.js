/* 小镇图标：统一 48x48、深褐描边、扁平上色带一点高光。
 * 用法：TownIcon('berry') 返回 <svg> 字符串。没有的 key 返回空字符串。
 * 不用 emoji：部分安卓内核不渲染，SVG 在哪都一样清楚。
 */
(function () {
  'use strict';
  var K = '#4a3420';   // 描边
  function svg(body) {
    return '<svg viewBox="0 0 48 48" fill="none" stroke="' + K + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }
  var I = {
    /* ---------- 作物 ---------- */
    radish: svg('<path d="M24 20c-7 0-10 5-9 11 1 5 5 10 9 13 4-3 8-8 9-13 1-6-2-11-9-11z" fill="#f6f2e8"/><path d="M19 27c2 1 3 1 5 0M21 34c1.5.8 3 .8 4.5 0" stroke="#d8cfbd"/><path d="M24 20c-1-5-4-9-8-11 3 4 3 7 4 11" fill="#7fbf5a"/><path d="M24 20c0-6 2-11 6-14-1 5-2 9-3 14" fill="#5fa648"/><path d="M24 20c3-4 7-6 11-6-3 3-6 5-8 7" fill="#7fbf5a"/>'),
    tomato: svg('<circle cx="24" cy="28" r="14" fill="#e8553f"/><path d="M14 24c2-5 6-7 10-7" stroke="#ff9a85" stroke-width="2.6" fill="none"/><path d="M24 14c-3 0-6 1-8 3 3 1 5 1 8 0 3 1 5 1 8 0-2-2-5-3-8-3z" fill="#5fa648"/><path d="M24 14v-5" />'),
    berry: svg('<path d="M24 16c-9 0-14 5-13 11 1 8 7 14 13 17 6-3 12-9 13-17 1-6-4-11-13-11z" fill="#e03a4e"/><g fill="#ffe08a" stroke="none"><circle cx="18" cy="24" r="1.3"/><circle cx="24" cy="22" r="1.3"/><circle cx="30" cy="24" r="1.3"/><circle cx="21" cy="30" r="1.3"/><circle cx="27" cy="30" r="1.3"/><circle cx="24" cy="36" r="1.3"/></g><path d="M14 16l5 3 5-6 5 6 5-3-3 5H17z" fill="#5fa648"/>'),
    melon: svg('<ellipse cx="24" cy="27" rx="17" ry="14" fill="#4f8a45"/><path d="M12 22c3 2 4 7 3 12M20 15c2 4 3 12 1 20M28 15c-2 4-3 12-1 20M36 22c-3 2-4 7-3 12" stroke="#2f5f2a" stroke-width="2.2"/><path d="M15 20c3-3 6-4 9-4" stroke="#8fc276" stroke-width="2.4"/><path d="M24 13c1-3 3-5 6-5" />'),

    /* ---------- 房子 ---------- */
    home: svg('<path d="M8 23l16-12 16 12" fill="#5f6b74"/><path d="M5 24c6-1 10-6 19-13 9 7 13 12 19 13" fill="#5f6b74"/><rect x="11" y="23" width="26" height="17" fill="#f3ecdc"/><rect x="21" y="29" width="7" height="11" fill="#9a6440"/><rect x="14" y="27" width="5" height="5" fill="#6f5a45"/><rect x="30" y="27" width="5" height="5" fill="#6f5a45"/><path d="M6 41h36"/>'),
    yard: svg('<rect x="6" y="10" width="36" height="30" rx="2" fill="#efe5cf"/><rect x="15" y="18" width="18" height="14" fill="#dcd0b0" stroke-width="1.6"/><path d="M6 10h36v7H6zM6 17h7v18H6zM35 17h7v18h-7z" fill="#5f6b74"/><path d="M6 35h12v5H6zM30 35h12v5H30z" fill="#5f6b74"/><rect x="20" y="34" width="8" height="6" fill="#b5432c"/><circle cx="24" cy="25" r="3.5" fill="#6f9a57" stroke-width="1.6"/>'),
    grocery: svg('<path d="M6 20l4-9h28l4 9z" fill="#5f6b74"/><rect x="9" y="20" width="30" height="20" fill="#f1dfb4"/><path d="M9 20h30v5H9z" fill="#d39a3a"/><rect x="13" y="28" width="9" height="12" fill="#9a6440"/><rect x="26" y="28" width="9" height="7" fill="#fff7e6"/><path d="M27 33h7" stroke="#b5432c"/><path d="M6 41h36"/>'),
    flower: svg('<path d="M6 21l4-9h28l4 9z" fill="#5f6b74"/><rect x="9" y="21" width="30" height="19" fill="#f6e0da"/><rect x="20" y="28" width="8" height="12" fill="#9a6440"/><g stroke-width="1.6"><circle cx="13" cy="33" r="3" fill="#e06c8c"/><circle cx="35" cy="33" r="3" fill="#f2c94c"/></g><path d="M11 40h5M33 40h5" /><path d="M10 37h6v3h-6zM32 37h6v3h-6z" fill="#b48a5e" stroke-width="1.6"/>'),
    cafe: svg('<path d="M6 21l4-9h28l4 9z" fill="#5d5148"/><rect x="9" y="21" width="30" height="19" fill="#e3cfb4"/><path d="M8 21h32l-2 5H10z" fill="#c95a46"/><path d="M14 31h12v4a6 6 0 0 1-12 0z" fill="#fff"/><path d="M26 32h2a2 2 0 0 1 0 4h-2"/><path d="M18 28c0-1.5 1-1.5 1-3M22 28c0-1.5 1-1.5 1-3" stroke-width="1.6"/><rect x="31" y="28" width="5" height="12" fill="#9a6440"/>'),

    /* ---------- 地 ---------- */
    lot: svg('<path d="M6 30l18-10 18 10-18 10z" fill="#eadfc3"/><path d="M6 30v3l18 10 18-10v-3" fill="#c9b78f"/><g fill="#a9a08a" stroke-width="1.6"><rect x="5" y="27" width="3" height="4"/><rect x="40" y="27" width="3" height="4"/><rect x="22.5" y="17" width="3" height="4"/></g><path d="M24 22v-9l8 3-8 3" fill="#ff6b5b" stroke-width="1.8"/>'),
    field: svg('<path d="M6 30l18-10 18 10-18 10z" fill="#c3cf8e"/><path d="M6 30v3l18 10 18-10v-3" fill="#9c7a52"/><path d="M12 27l18 10M17 24l18 10M22 21l16 9" stroke="#8a9b55" stroke-width="2.4"/>'),
    hill: svg('<path d="M4 38l12-18 8 9 6-8 14 17z" fill="#a9b787"/><path d="M16 20l-3 5 3-1 2 2z" fill="#eef0e2" stroke-width="1.4"/><path d="M33 26l3 6M28 32l2 4" stroke="#7f9468"/><path d="M4 38h40"/>'),
    soil: svg('<path d="M6 30l18-10 18 10-18 10z" fill="#c69e6e"/><path d="M6 30v3l18 10 18-10v-3" fill="#8f6c45"/><path d="M12 27l18 10M17 24l18 10M22 21l16 9" stroke="#9c7a52" stroke-width="2.4"/><path d="M24 25c0-4 0-6 0-8M24 19c-3 0-5-2-5-5 3 0 5 2 5 5zM24 19c3 0 5-2 5-5-3 0-5 2-5 5z" fill="#7fbf5a" stroke-width="1.8"/>'),

    /* ---------- 地标 ---------- */
    market: svg('<path d="M5 18l4-9h30l4 9z" fill="#e0624c"/><path d="M5 18c0 3 2 5 5 5s5-2 5-5c0 3 2 5 5 5s4-2 4-5c0 3 2 5 4 5s5-2 5-5c0 3 2 5 5 5s5-2 5-5" fill="#fff"/><path d="M15 9l-2 9M24 9v9M33 9l2 9" stroke-width="1.6"/><rect x="9" y="23" width="30" height="17" fill="#f6e7c8"/><path d="M14 31h20" /><circle cx="19" cy="28" r="2.5" fill="#e8553f" stroke-width="1.4"/><circle cx="26" cy="28" r="2.5" fill="#f2c94c" stroke-width="1.4"/><circle cx="31" cy="28" r="2.5" fill="#7fbf5a" stroke-width="1.4"/><path d="M5 41h38"/>'),
    hall: svg('<path d="M4 20c6 0 9-3 12-7h16c3 4 6 7 12 7z" fill="#4b5660"/><path d="M10 13c4 0 6-2 8-5h12c2 3 4 5 8 5" fill="#3a434b"/><rect x="10" y="20" width="28" height="18" fill="#efe3c8"/><path d="M14 20v18M20 20v18M28 20v18M34 20v18" stroke="#b5432c" stroke-width="2.6"/><rect x="21" y="26" width="6" height="12" fill="#8f3322" stroke-width="1.6"/><path d="M6 40h36"/>'),
    stele: svg('<ellipse cx="24" cy="38" rx="17" ry="5" fill="#ddd2b6"/><path d="M18 38V14a6 6 0 0 1 12 0v24z" fill="#8f8a7c"/><path d="M24 15v18" stroke="#f3eee0" stroke-width="1.6"/><path d="M8 38l-2-4M40 38l2-4M24 43v3" stroke="#b5432c"/>'),
    bridge: svg('<path d="M4 26h40v6H4z" fill="#bab2a0"/><path d="M8 32c0-6 7-6 7 0M20 32c0-6 8-6 8 0M33 32c0-6 7-6 7 0" fill="#7fb5b0"/><path d="M4 22h40M8 22v4M16 22v4M24 22v4M32 22v4M40 22v4" stroke-width="1.8"/><path d="M2 40c4-2 6-2 10 0s6 2 10 0 6-2 10 0 6 2 10 0" stroke="#5f9f9b"/>'),
    dock: svg('<path d="M2 34c4-2 6-2 10 0s6 2 10 0 6-2 10 0 6 2 10 0" stroke="#5f9f9b"/><path d="M6 24h24v4H6z" fill="#b48a5e"/><path d="M10 28v8M18 28v8M26 28v8" /><path d="M30 30h14l-3 5H33z" fill="#8a5a3b"/><path d="M37 30V16l6 10h-6" fill="#fff7e6" stroke-width="1.8"/>'),
    river: svg('<path d="M4 16c6-4 10-4 16 0s10 4 16 0 6-3 8-2M4 26c6-4 10-4 16 0s10 4 16 0 6-3 8-2M4 36c6-4 10-4 16 0s10 4 16 0 6-3 8-2" stroke="#4f9a96" stroke-width="2.6"/>'),
    road: svg('<path d="M16 4l-8 40M32 4l8 40" /><path d="M24 8v6M24 20v6M24 32v6" stroke="#b39a72" stroke-width="2.6"/>'),

    /* ---------- 资源 ---------- */
    coin: svg('<circle cx="24" cy="24" r="17" fill="#f2c94c"/><circle cx="24" cy="24" r="12" fill="#f7d978" stroke="#c9961e" stroke-width="1.6"/><rect x="20" y="20" width="8" height="8" fill="#c9961e" stroke="none" transform="rotate(45 24 24)"/><path d="M14 16a14 14 0 0 1 8-4" stroke="#fff6cf" stroke-width="2.4"/>'),
    bowl: svg('<path d="M6 23h36a18 18 0 0 1-36 0z" fill="#fff3df"/><path d="M6 23h36" /><path d="M12 28c3 5 8 8 12 8" stroke="#e0b27a" stroke-width="2.4"/><path d="M16 17c0-3 3-3 3-6M24 17c0-3 3-3 3-6" stroke="#c9a27a"/><path d="M30 9l12 9M34 7l10 8" stroke="#9a6440"/><path d="M18 41h12" />'),
    fert: svg('<path d="M12 14c0-3 2-5 5-5h14c3 0 5 2 5 5l2 26H10z" fill="#e8dcc0"/><path d="M14 9c3 2 17 2 20 0" /><path d="M10 40h28" /><path d="M24 20c-5 4-5 10 0 13 5-3 5-9 0-13z" fill="#7fbf5a"/><path d="M24 24v12" stroke="#4f8a45"/><path d="M15 16h18" stroke="#c9b78f"/>'),
    seed: svg('<path d="M14 18c0-6 4-10 10-10s10 4 10 10v18a6 6 0 0 1-6 6h-8a6 6 0 0 1-6-6z" fill="#e6d3a8"/><path d="M14 18h20" /><path d="M24 34c0-5 0-8 0-11M24 27c-4 0-6-2-6-6 4 0 6 2 6 6zM24 27c4 0 6-2 6-6-4 0-6 2-6 6z" fill="#7fbf5a" stroke-width="1.8"/>'),

    /* ---------- 图标栏 ---------- */
    guide: svg('<path d="M8 10h12a4 4 0 0 1 4 4v26a4 4 0 0 0-4-4H8z" fill="#fbf3df"/><path d="M40 10H28a4 4 0 0 0-4 4v26a4 4 0 0 1 4-4h12z" fill="#f3e3bd"/><path d="M12 17h7M12 23h7M29 17h7M29 23h7" stroke="#b39a72"/><path d="M30 28l3 3 5-6" stroke="#2f9e78" stroke-width="2.6"/>'),
    barn: svg('<path d="M6 20L24 8l18 12" fill="#c95a46"/><path d="M4 21L24 7l20 14" /><rect x="9" y="20" width="30" height="20" fill="#f6e7c8"/><path d="M18 40V28h12v12" fill="#c9a27a"/><path d="M18 28l12 12M30 28L18 40" stroke-width="1.8"/><path d="M20 16h8" /><path d="M5 41h38"/>'),
    trophy: svg('<path d="M15 8h18v10a9 9 0 0 1-18 0z" fill="#f2c94c"/><path d="M15 11H8a6 6 0 0 0 7 8M33 11h7a6 6 0 0 1-7 8" /><path d="M20 12c0 4 1 7 3 8" stroke="#fff6cf" stroke-width="2.4"/><path d="M24 27v6" /><path d="M16 40h16l-2-7H18z" fill="#c9961e"/>'),
    scroll: svg('<rect x="10" y="7" width="28" height="34" rx="3" fill="#fbf3df"/><path d="M16 15h16M16 21h16M16 27h10" stroke="#b39a72"/><circle cx="32" cy="33" r="5" fill="#ff6b5b" stroke-width="1.8"/><path d="M32 30v3l2 1.5" stroke="#fff" stroke-width="1.8"/>'),
    music: svg('<path d="M18 34V12l20-5v22" fill="none" stroke-width="2.6"/><ellipse cx="13.5" cy="34.5" rx="5.5" ry="4.5" fill="#e0624c"/><ellipse cx="33.5" cy="29.5" rx="5.5" ry="4.5" fill="#e0624c"/><path d="M18 17l20-5" stroke-width="2.6"/>'),
    mute: svg('<path d="M18 34V12l20-5v22" fill="none" stroke="#b5a888" stroke-width="2.6"/><ellipse cx="13.5" cy="34.5" rx="5.5" ry="4.5" fill="#d8ccb2" stroke="#b5a888"/><ellipse cx="33.5" cy="29.5" rx="5.5" ry="4.5" fill="#d8ccb2" stroke="#b5a888"/><path d="M8 8l32 32" stroke="#c2563a" stroke-width="3"/>'),
    view: svg('<path d="M6 30l18-10 18 10-18 10z" fill="#c3cf8e"/><path d="M14 26v-8l6-4 6 4v8" fill="#f3ecdc"/><path d="M12 19l8-6 8 6" fill="#5f6b74"/><circle cx="36" cy="12" r="6" fill="#fbf3df"/><circle cx="36" cy="12" r="2.4" fill="#4a3420" stroke="none"/>'),
    compass: svg('<circle cx="24" cy="24" r="17" fill="#fbf3df"/><path d="M24 11l5 13-5 13-5-13z" fill="#e0624c" stroke-width="1.8"/><path d="M24 24l5 0-5 13-5-13z" fill="#d8ccb2" stroke-width="1.8"/><circle cx="24" cy="24" r="2" fill="#4a3420" stroke="none"/>'),
    pin: svg('<path d="M24 44s-13-13-13-23a13 13 0 0 1 26 0c0 10-13 23-13 23z" fill="#ff6b5b"/><path d="M17 22l7-6 7 6v8H17z" fill="#fff"/><rect x="22" y="25" width="4" height="5" fill="#ff6b5b" stroke-width="1.4"/>'),

    /* ---------- 操作 ---------- */
    buy: svg('<rect x="9" y="7" width="26" height="34" rx="2" fill="#fbf3df"/><path d="M15 15h14M15 21h14M15 27h8" stroke="#b39a72"/><circle cx="33" cy="33" r="8" fill="#e0624c"/><path d="M30 33h6M33 30v6" stroke="#fff" stroke-width="2.4"/>'),
    plant: svg('<path d="M8 38h32l-3 6H11z" fill="#9c7a52"/><path d="M24 38V22" /><path d="M24 26c-7 0-11-4-11-11 7 0 11 4 11 11z" fill="#7fbf5a"/><path d="M24 22c6 0 10-4 10-10-6 0-10 4-10 10z" fill="#5fa648"/>'),
    harvest: svg('<path d="M8 22h32l-4 18H12z" fill="#d6a85f"/><path d="M8 22h32" /><path d="M12 29h24M14 35h20" stroke="#a87a3a"/><circle cx="18" cy="17" r="5" fill="#e8553f"/><circle cx="28" cy="16" r="5" fill="#e03a4e"/><path d="M14 22c0-8 4-12 10-12s10 4 10 12" stroke-width="2"/>'),
    build: svg('<path d="M8 40l18-18" stroke-width="4" stroke="#8a5a3b"/><path d="M22 10l10-4 10 10-4 10-8-8z" fill="#7d8890"/><path d="M8 40l18-18" /><path d="M24 30h16v10H24z" fill="#f1dfb4"/><path d="M28 30v10M36 30v10M24 35h16" stroke-width="1.6"/>'),
    collect: svg('<path d="M14 18c-5 5-7 10-7 14 0 6 7 10 17 10s17-4 17-10c0-4-2-9-7-14z" fill="#c9884a"/><path d="M14 18l3-8h14l3 8z" fill="#e0a35a"/><path d="M17 18h14" /><circle cx="24" cy="31" r="6" fill="#f2c94c"/><path d="M24 28v6" stroke="#8a6212"/>'),
    rename: svg('<path d="M10 38l4-12 18-18 8 8-18 18z" fill="#f2c94c"/><path d="M28 12l8 8" /><path d="M10 38l4-12 8 8z" fill="#f6e7c8"/><path d="M10 38l3-3" stroke-width="2.6"/>'),
    demolish: svg('<path d="M10 40L30 20" stroke="#8a5a3b" stroke-width="4"/><path d="M22 8c8 0 16 4 20 12-6-3-12-4-18-2z" fill="#7d8890"/><path d="M10 40L30 20" />'),
    eat: svg('<path d="M6 24h36a18 18 0 0 1-36 0z" fill="#fff3df"/><path d="M6 24h36" /><path d="M14 20c2-4 6-6 10-6s8 2 10 6" fill="#f6f2e8" stroke-width="1.8"/><path d="M28 6l10 14M33 5l8 13" stroke="#9a6440"/>'),
    sell: svg('<circle cx="18" cy="26" r="11" fill="#f2c94c"/><path d="M14 22a7 7 0 0 1 6-3" stroke="#fff6cf" stroke-width="2.4"/><path d="M30 14h12M37 9l5 5-5 5" stroke="#2f9e78" stroke-width="2.6"/><path d="M30 36h12M35 31l-5 5 5 5" stroke="#e0624c" stroke-width="2.6"/>'),
    transfer: svg('<circle cx="16" cy="28" r="10" fill="#f2c94c"/><circle cx="32" cy="20" r="10" fill="#f7d978"/><path d="M26 34h14l-4-4M40 34l-4 4" stroke="#2f9e78" stroke-width="2.4"/>'),
    lock: svg('<rect x="11" y="21" width="26" height="20" rx="4" fill="#d8ccb2"/><path d="M16 21v-5a8 8 0 0 1 16 0v5" /><circle cx="24" cy="30" r="2.5" fill="#4a3420"/>'),
    barber: svg('<rect x="19" y="8" width="10" height="32" rx="5" fill="#fff"/><path d="M19 14l10-4M19 22l10-4M19 30l10-4M19 38l10-4" stroke="#d23a2e" stroke-width="3"/><path d="M19 18l10-4M19 26l10-4M19 34l10-4" stroke="#2f5fa8" stroke-width="2"/><rect x="19" y="8" width="10" height="32" rx="5"/><rect x="17" y="5" width="14" height="4" rx="2" fill="#bdb6a6"/><rect x="17" y="39" width="14" height="4" rx="2" fill="#bdb6a6"/>'),
    bus: svg('<rect x="8" y="12" width="32" height="24" rx="5" fill="#f2f0ea"/><rect x="12" y="16" width="24" height="9" rx="2" fill="#8fb0c2"/><path d="M8 29h32" stroke="#3e8f5f" stroke-width="3"/><circle cx="16" cy="38" r="3.5" fill="#4a3420"/><circle cx="32" cy="38" r="3.5" fill="#4a3420"/>'),
    clinic: svg('<rect x="9" y="12" width="30" height="28" rx="4" fill="#fbfaf6"/><path d="M24 18v14M17 25h14" stroke="#d8382a" stroke-width="5"/>'),
    school: svg('<path d="M6 20 24 10l18 10-18 10z" fill="#f1e6cf"/><path d="M14 25v9c4 4 16 4 20 0v-9" fill="#d9824a"/><path d="M40 21v10"/>'),
    flag: svg('<path d="M14 6v36"/><path d="M15 9h20l-5 7 5 7H15z" fill="#d8382a"/>'),
    user: svg('<circle cx="24" cy="17" r="8" fill="#f1dfc0"/><path d="M9 41c1.5-8.5 7.5-13 15-13s13.5 4.5 15 13z" fill="#c2563a"/>')
  };
  window.TOWN_ICONS = I;
  window.TownIcon = function (k) { return I[k] || ''; };
})();
