/* 商会战争前端：3D 大地图（豫西南 + 十堰 + 商南，51 块大区域，每块一座小城池）+ 兵营、出征、战报、排行、规则。
 * 只在打开战场时建 3D 场景、离开就销毁；平时不占手机资源。规则全在服务器（app/war.js），这里只显示和点按钮。
 */
(function () {
  'use strict';
  var UI = window.TownUI;
  if (!UI) return;
  var esc = UI.esc, fmt = function (n) { return UI.gold ? UI.gold(Math.round(n || 0)) : String(Math.round(n || 0)); };
  function $(id) { return document.getElementById(id); }
  function err(e) { UI.toast((e && e.message) || '网络不好，再试一次'); }
  // 地图、地形文件跟着脚本的版本号走：发新版就换地址，不会读到旧缓存
  var VER = ((document.currentScript && document.currentScript.src || '').match(/[?&]v=([^&]+)/) || [])[1] || '';
  var Q = VER ? '?v=' + VER : '';
  var MAP = null, TER = null, ST = null, SEL = null, CAM = null, G = null, TICK = 0;
  var KINDS = ['spear', 'cav', 'arch', 'siege'], GLYPH = { spear: '枪', cav: '骑', arch: '弓', siege: '车' };
  var HINT = { spear: '克骑兵，怕弓兵', cav: '克弓兵，怕枪兵；三成冲后排', arch: '克枪兵，怕骑兵；站后排全力', siege: '专拆城墙，打人很弱' };
  var MINE = '#b23a2a', NPC = { '河南': '#dccaa0', '湖北': '#cfd3ad', '陕西': '#dbc4ac' };
  var PAL = ['#3d6b8a', '#5f8a37', '#7d5a96', '#bf7d2a', '#2c7a70', '#96506a', '#556070', '#8a7a2a'];

  /* ---------------- 样式（现代、干净：毛玻璃浮层 + 一个朱红强调色） ---------------- */
  // 图标：统一线条风格，跟小镇工具栏一样
  var ICON = {
    swords: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l9.2 9.2M20 4l-9.2 9.2M10 16.6l6.6-6.6M14 16.6L7.4 10M14.6 15.2l4.6 4.6M9.4 15.2l-4.6 4.6"/></svg>',
    camp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 20 12 5l9 15zM9.5 20 12 15.5l2.5 4.5M2 20h20"/></svg>',
    report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M9 8.5h6M9 12h6M9 15.5h3.5"/></svg>',
    rank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 20h16M7 20v-6M12 20V6M17 20v-9"/></svg>',
    rule: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/></svg>'
  };
  window.TownWarIcon = ICON.swords;
  function css() {
    if ($('wzCss')) return;
    var s = document.createElement('style'); s.id = 'wzCss';
    var SANS = '-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';
    var GLASS = 'background:rgba(255,252,246,.86);-webkit-backdrop-filter:blur(16px) saturate(1.2);backdrop-filter:blur(16px) saturate(1.2);box-shadow:0 6px 24px rgba(30,20,10,.14),0 0 0 .5px rgba(0,0,0,.06)';
    s.textContent = [
      '.wz{position:relative;display:flex;flex-direction:column;flex:1;min-height:0;background:#e8e2d4;color:#1f1a14;font-family:' + SANS + '}',
      '.wz-map{position:relative;flex:1;min-height:0;overflow:hidden;background:linear-gradient(180deg,#e9e4d8,#dcd4c2);touch-action:none}',
      '.wz-map canvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
      '.wz-top{position:absolute;z-index:3;left:10px;right:10px;top:10px;display:flex;align-items:center;gap:10px;padding:9px 14px;border-radius:16px;' + GLASS + '}',
      '.wz-top .wz-s{flex:1;min-width:0}.wz-top b{font-size:15px;font-weight:700}.wz-top em{display:block;font-style:normal;font-size:12px;color:#7a7266;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.wz-pool{text-align:right}.wz-pool em{font-style:normal;font-size:11px;color:#7a7266;display:block}.wz-pool b{font-size:16px;font-weight:700;color:#c8442f;font-variant-numeric:tabular-nums}',
      '.wz-legend{position:absolute;z-index:2;left:10px;top:84px;display:flex;flex-wrap:wrap;gap:5px;max-width:80%;pointer-events:none}',
      '.wz-legend span{display:flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:11.5px;color:#3a332a;' + GLASS + '}.wz-legend i{width:8px;height:8px;border-radius:50%}',
      '.wz-lb{position:absolute;inset:0;pointer-events:none;overflow:hidden}',
      '.wz-tag{position:absolute;left:0;top:0;display:flex;align-items:center;gap:5px;white-space:nowrap;padding:3px 9px 3px 7px;border-radius:999px;font-size:11.5px;font-weight:600;color:#2a2218;background:rgba(255,252,246,.9);box-shadow:0 2px 8px rgba(30,20,10,.18);will-change:transform}',
      '.wz-tag i{width:7px;height:7px;border-radius:50%;flex:0 0 7px}',
      '.wz-tag.w2{font-size:12.5px}.wz-tag.w3{font-size:13.5px;font-weight:700}',
      '.wz-tag.wz-me{color:#c8442f}.wz-tag.wz-sel{background:#1f1a14;color:#fff}',
      '.wz-zoom{position:absolute;z-index:2;right:10px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;border-radius:14px;overflow:hidden;' + GLASS + '}',
      '.wz-zoom button{width:40px;height:40px;border:0;background:transparent;color:#3a332a;font:500 20px/1 ' + SANS + '}.wz-zoom button+button{box-shadow:inset 0 .5px 0 rgba(0,0,0,.12)}.wz-zoom button svg{width:18px;height:18px}',
      '.wz-sheet{position:absolute;z-index:3;left:10px;right:10px;bottom:calc(74px + env(safe-area-inset-bottom,0px));max-height:42%;overflow:auto;padding:12px 14px 8px;border-radius:20px;' + GLASS + '}',
      '.wz-h{display:flex;align-items:center;gap:10px}.wz-h b{font-size:18px;font-weight:700}.wz-h em{font-style:normal;font-size:12px;color:#7a7266}',
      '.wz-seal{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex:0 0 30px;border-radius:9px;color:#fff;font-size:14px;font-weight:700}',
      '.wz-own{margin-left:auto;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;background:rgba(0,0,0,.05)}',
      '.wz-row{display:flex;gap:8px;margin:10px 0}.wz-row>div{flex:1;min-width:0;padding:8px 10px;border-radius:12px;background:rgba(0,0,0,.04)}',
      '.wz-row em{display:block;font-style:normal;font-size:11.5px;color:#7a7266}.wz-row b{font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}',
      '.wz-bar{height:4px;border-radius:2px;background:rgba(0,0,0,.08);overflow:hidden;margin-top:6px}.wz-bar i{display:block;height:100%;background:#1f1a14}',
      '.wz-acts{display:flex;gap:8px;margin:4px 0 6px}.wz-acts button{flex:1;height:44px;border-radius:12px;border:0;font:600 15px ' + SANS + '}',
      '.wz-btn{background:#c8442f;color:#fff}.wz-btn:disabled{background:#d9d2c6;color:#8a8276}',
      '.wz-btn2{background:rgba(0,0,0,.06);color:#1f1a14}',
      '.wz-dock{position:absolute;z-index:3;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));display:grid;grid-template-columns:repeat(4,1fr);padding:4px;border-radius:18px;' + GLASS + '}',
      '.wz-dock button{display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 0 5px;border:0;border-radius:14px;background:transparent;color:#3a332a;font:500 11px ' + SANS + '}',
      '.wz-dock button:active{background:rgba(0,0,0,.06)}.wz-dock button svg{width:22px;height:22px}',
      '.wz-note{font-size:12.5px;color:#7a7266;line-height:1.6;margin:4px 0 8px}',
      '.wz-mar{display:flex;align-items:center;gap:8px;padding:8px 10px;margin:6px 0;border-radius:12px;background:rgba(0,0,0,.04);font-size:13px}.wz-mar b{color:#c8442f}',
      '.wzp{font-family:' + SANS + ';color:#1f1a14}',
      '.wzp h4{margin:18px 0 8px;font-size:13px;font-weight:600;color:#7a7266;letter-spacing:.5px}',
      '.wzp .wz-u{display:flex;align-items:center;gap:12px;padding:12px;margin:8px 0;border-radius:14px;background:#fff;box-shadow:0 1px 3px rgba(30,20,10,.08)}',
      '.wz-u .wz-g{width:40px;height:40px;flex:0 0 40px;border-radius:12px;background:#f6e6e1;color:#c8442f;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:700}',
      '.wz-u .wz-m{flex:1;min-width:0}.wz-u .wz-m b{font-size:15px;font-weight:600}.wz-u .wz-m em{display:block;font-style:normal;font-size:12px;color:#7a7266;margin-top:1px}',
      '.wz-step{display:flex;align-items:center;gap:6px}.wz-step button{width:32px;height:32px;border-radius:10px;border:0;background:rgba(0,0,0,.06);font:600 16px ' + SANS + ';color:#1f1a14}',
      '.wz-step input{width:56px;height:32px;text-align:center;border-radius:10px;border:0;background:rgba(0,0,0,.05);font:600 15px ' + SANS + ';color:#1f1a14}',
      '.wz-rows{display:flex;gap:4px;margin-top:6px}.wz-rows button{padding:3px 10px;border-radius:999px;border:0;background:rgba(0,0,0,.05);font:500 12px ' + SANS + ';color:#3a332a}.wz-rows button.on{background:#1f1a14;color:#fff}',
      '.wz-kv{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0}.wz-kv div{padding:10px 12px;border-radius:14px;background:#fff;box-shadow:0 1px 3px rgba(30,20,10,.08)}.wz-kv em{display:block;font-style:normal;font-size:11.5px;color:#7a7266}.wz-kv b{font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}',
      '.wz-rep{display:flex;align-items:center;gap:10px;padding:12px;margin:8px 0;border-radius:14px;background:#fff;box-shadow:0 1px 3px rgba(30,20,10,.08);width:100%;border:0;font:inherit;text-align:left;color:inherit}',
      '.wz-rep .wz-m{flex:1;min-width:0}.wz-rep b{font-size:14px;font-weight:600}.wz-rep em{display:block;font-style:normal;font-size:12px;color:#7a7266;margin-top:2px}',
      '.wz-win{background:#c8442f}.wz-lose{background:#8a8276}',
      '.wz-rd{display:grid;grid-template-columns:44px 1fr 1fr;gap:8px;align-items:center;font-size:12px;margin:6px 0}.wz-rd .wz-bar{height:6px}.wz-rd .a i{background:#c8442f}.wz-rd .d i{background:#3d6b8a}',
      '.wz-rk{display:flex;align-items:center;gap:12px;padding:12px;margin:8px 0;border-radius:14px;background:#fff;box-shadow:0 1px 3px rgba(30,20,10,.08)}.wz-rk.me{box-shadow:0 0 0 1.5px #c8442f}',
      '.wz-rk .n{width:20px;text-align:center;font-weight:700;color:#7a7266}.wz-rk .wz-m{flex:1}.wz-rk em{font-style:normal;font-size:12px;color:#7a7266;display:block}',
      '.wzp .wz-food{display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:.5px solid rgba(0,0,0,.1)}.wzp .wz-food span{flex:1}.wzp .wz-food em{font-style:normal;font-size:12px;color:#7a7266}',
      '.wzp p{line-height:1.7;font-size:14px;margin:6px 0;color:#3a332a}',
      '.wzp .wz-full{width:100%;height:46px;border:0;border-radius:14px;font:600 15px ' + SANS + ';margin-top:8px}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------------- 数据 ---------------- */
  function loadMap() { return MAP ? Promise.resolve(MAP) : fetch('/warmap.json' + Q, { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (m) { MAP = m; MAP.byId = {}; m.towns.forEach(function (t) { MAP.byId[t.id] = t; }); return m; }); }
  function load() { return UI.api('/api/war').then(function (d) { ST = d; return d; }); }
  function act(body) { return UI.api('/api/war', body, 'POST').then(function (d) { ST = d; if (d.msg) UI.toast(d.msg); return d; }); }
  function colorOf(sid) {
    if (!sid) return null;
    if (ST && ST.me && sid === ST.me.side) return MINE;
    var h = 0; for (var i = 0; i < sid.length; i++) h = (h * 31 + sid.charCodeAt(i)) >>> 0;
    return PAL[h % PAL.length];
  }
  function cnum(n) { var D = '〇一二三四五六七八九'; return n < 10 ? D[n] : n < 20 ? '十' + (n % 10 ? D[n % 10] : '') : n < 100 ? D[Math.floor(n / 10)] + '十' + (n % 10 ? D[n % 10] : '') : String(n); }
  function sealOf(name) { return esc(String(name || '寨').replace(/ 一队$/, '').slice(0, 1)); }
  function left(ms) { if (ms <= 0) return '马上'; var m = Math.ceil(ms / 60000); return m >= 1440 ? Math.floor(m / 1440) + ' 天 ' + Math.floor(m % 1440 / 60) + ' 时' : m >= 60 ? Math.floor(m / 60) + ' 时 ' + (m % 60) + ' 分' : m + ' 分'; }
  function tsum(o) { return KINDS.reduce(function (s, k) { return s + Math.round((o && o[k]) || 0); }, 0); }
  function troopsTxt(o) { return KINDS.filter(function (k) { return Math.round((o && o[k]) || 0) > 0; }).map(function (k) { return GLYPH[k] + ' ' + Math.round(o[k]); }).join(' · ') || '无'; }
  function uname(k) { return ((ST && ST.units) || {})[k] ? ST.units[k].name : k; }

  /* ---------------- 3D 大地图 ---------------- */
  /* ---------------- 3D 沙盘：真实地形 + 丹江口水库 + 一镇一城 ---------------- */
  var VS = 4;   // 高度夸张倍数（公里 → 场景单位再乘这个），山才看得出来
  function loadTerrain() {
    if (TER) return Promise.resolve(TER);
    return fetch('/warterrain.bin' + Q, { credentials: 'same-origin' }).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
      var dv = new DataView(buf), C = dv.getUint32(0, true), R = dv.getUint32(4, true);
      var H = new Uint16Array(buf.slice(8, 8 + C * R * 2)), W = new Uint8Array(buf, 8 + C * R * 2, C * R);
      TER = { C: C, R: R, H: H, W: W };
      return TER;
    });
  }
  function hAt(x, z) {   // 地形高度（场景单位），双线性
    var C = TER.C, R = TER.R, i = Math.max(0, Math.min(C - 1.001, x)), j = Math.max(0, Math.min(R - 1.001, z)), i0 = Math.floor(i), j0 = Math.floor(j), a = i - i0, b = j - j0, H = TER.H;
    var v = (H[j0 * C + i0] * (1 - a) + H[j0 * C + i0 + 1] * a) * (1 - b) + (H[(j0 + 1) * C + i0] * (1 - a) + H[(j0 + 1) * C + i0 + 1] * a) * b;
    return v / 1000 * VS;
  }
  var WATER_Y = 0.168 * VS + 0.03;
  // 城池摆在哪：区域中心（真实镇区有几对挨得太近会叠在一起）；中心落在水里就用真实位置
  function posOf(t) { if (!t.c) return t.at; var i = Math.round(t.c[0]), j = Math.round(t.c[1]); return TER && TER.W[j * TER.C + i] ? t.at : t.c; }
  // 把几块几何体合成一块（带顶点颜色），城池用它拼
  function Kit(T) {
    var parts = [];
    function add(geo, color, m) {
      var g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (m) g.applyMatrix4(m);
      var n = g.attributes.position.count, col = new Float32Array(n * 3), c = new T.Color(color);
      for (var i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      if (g.attributes.uv) g.deleteAttribute('uv');
      parts.push(g);
    }
    var mtx = function (x, y, z, sx, sy, sz, ry) { var m = new T.Matrix4(), q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), ry || 0); m.compose(new T.Vector3(x, y, z), q, new T.Vector3(sx, sy, sz)); return m; };
    var BOX = new T.BoxGeometry(1, 1, 1), CYL4 = new T.CylinderGeometry(0.5, 0.5, 1, 4, 1), CYL8 = new T.CylinderGeometry(0.5, 0.5, 1, 8, 1);
    return {
      box: function (w, h, d, x, y, z, color) { add(BOX, color, mtx(x, y + h / 2, z, w, h, d)); },
      // 中式屋顶：下面一层平缓宽出檐，上面一层陡，四角略翘的样子
      roof: function (w, d, h, x, y, z, color) {
        var low = new T.CylinderGeometry(0.4, 0.62, 1, 4, 1), top = new T.CylinderGeometry(0.05, 0.4, 1, 4, 1);
        add(low, color, mtx(x, y + h * 0.15, z, w * 1.2, h * 0.3, d * 1.2, Math.PI / 4));
        add(top, color, mtx(x, y + h * 0.3 + h * 0.3, z, w * 1.2, h * 0.6, d * 1.2, Math.PI / 4));
        add(BOX, '#3a414b', mtx(x, y + h * 0.9, z, w * 0.45, h * 0.06, d * 0.07));   // 正脊
      },
      cyl: function (r, h, x, y, z, color, seg) { add(seg === 8 ? CYL8 : CYL4, color, mtx(x, y + h / 2, z, r * 2, h, r * 2)); },
      build: function () {
        var n = 0; parts.forEach(function (g) { n += g.attributes.position.count; });
        var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), o = 0;
        parts.forEach(function (g) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; g.dispose(); });
        var out = new T.BufferGeometry();
        out.setAttribute('position', new T.BufferAttribute(pos, 3)); out.setAttribute('normal', new T.BufferAttribute(nor, 3)); out.setAttribute('color', new T.BufferAttribute(col, 3));
        out.computeBoundingSphere();
        return out;
      }
    };
  }
  // 「一镇一城」：每块区域按比例缩成一座城——城墙沿着这块地的真实边界走（往中心缩到六成），
  // 拐角有角楼，朝南的那段墙开城门、立城楼，城里按地块大小铺满民居；县城加县衙，重镇再加一座塔。
  // 全部用 InstancedMesh 画（几千栋房子也只是几次绘制），城墙顶的颜色和旗子按归属上色。
  var SHRINK = 0.62, WALL_H = 0.55, WALL_T = 0.32;
  function simplify(ring, eps) {
    function dp(pts) {
      if (pts.length < 3) return pts;
      var a = pts[0], b = pts[pts.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9, im = 0, dm = 0;
      for (var k = 1; k < pts.length - 1; k++) { var d = Math.abs(dy * pts[k][0] - dx * pts[k][1] + b[0] * a[1] - b[1] * a[0]) / L; if (d > dm) { im = k; dm = d; } }
      return dm > eps ? dp(pts.slice(0, im + 1)).slice(0, -1).concat(dp(pts.slice(im))) : [a, b];
    }
    var h = Math.floor(ring.length / 2);
    return dp(ring.slice(0, h + 1)).slice(0, -1).concat(dp(ring.slice(h).concat([ring[0]])).slice(0, -1));
  }
  function cityOf(t) {
    if (t._city) return t._city;
    var c = t.c, f = SHRINK, wall = simplify(t.poly.map(function (p) { return [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]; }), Math.max(0.35, Math.sqrt(t.km2) * 0.03));
    var inner = wall.map(function (p) { return [c[0] + (p[0] - c[0]) * 0.86, c[1] + (p[1] - c[1]) * 0.86]; });
    t._city = { wall: wall, inner: inner };
    return t._city;
  }
  function rnd(seed) { var s = seed >>> 0 || 1; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function pieceGeos(T) {
    var TILE = '#56606c', WHITE = '#f2ead8', RED = '#b4482f', STONE = '#bdb29b';
    var house = Kit(T); house.box(1, 0.45, 0.7, 0, 0, 0, WHITE); house.roof(1, 0.7, 0.42, 0, 0.45, 0, TILE);
    var house2 = Kit(T); house2.box(1.3, 0.4, 0.6, 0, 0, 0, '#e8dcc4'); house2.roof(1.3, 0.6, 0.38, 0, 0.4, 0, '#4d5560');
    var tower = Kit(T); tower.box(1, 1.25, 1, 0, 0, 0, STONE); tower.box(0.75, 0.3, 0.75, 0, 1.25, 0, RED); tower.roof(0.95, 0.95, 0.55, 0, 1.55, 0, TILE);
    var gate = Kit(T); gate.box(3, 1.15, 1.2, 0, 0, 0, '#a99d86'); gate.box(0.8, 0.75, 1.3, 0, 0, 0, '#3a2a1c');
    gate.box(2.3, 0.55, 0.85, 0, 1.15, 0, RED); gate.roof(2.6, 1.1, 0.7, 0, 1.7, 0, TILE); gate.box(1.6, 0.4, 0.6, 0, 2.2, 0, RED); gate.roof(1.9, 0.85, 0.6, 0, 2.6, 0, TILE);
    var hall = Kit(T); hall.box(2.4, 0.15, 1.8, 0, 0, 0, STONE); hall.box(2, 0.6, 1.2, 0, 0.15, 0, RED); hall.roof(2.3, 1.4, 0.75, 0, 0.75, 0, TILE);
    var pagoda = Kit(T), base = 0; for (var k = 0; k < 7; k++) { var rr = 0.55 - k * 0.055, hh = 0.42 - k * 0.025; pagoda.cyl(rr, hh, 0, base, 0, '#e2d6bc', 8); pagoda.cyl(rr * 1.4, 0.1, 0, base + hh, 0, TILE, 8); base += hh + 0.1; } pagoda.cyl(0.06, 0.5, 0, base, 0, '#b08a3a', 8);
    return { house: house.build(), house2: house2.build(), tower: tower.build(), gate: gate.build(), hall: hall.build(), pagoda: pagoda.build() };
  }
  function build3d(host) {
    var T = window.THREE; if (!T || !TER) return null;
    var canvas = document.createElement('canvas'); host.insertBefore(canvas, host.firstChild);
    var R;
    try { R = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); } catch (e) { return null; }
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    var scene = new T.Scene(), cam = new T.PerspectiveCamera(36, 1, 0.5, 1500);
    scene.fog = new T.Fog(0xe9e4d8, 280, 650);
    scene.add(new T.HemisphereLight(0xffffff, 0x9a8c70, 1.0));
    var sun = new T.DirectionalLight(0xfff4e4, 1.1); sun.position.set(-220, 170, -90); scene.add(sun);
    var g = { T: T, R: R, scene: scene, cam: cam, canvas: canvas, host: host, dirty: true, raf: 0, disposables: [] };
    var keep = function (x) { g.disposables.push(x); return x; };
    var C = TER.C, Rr = TER.R, i, j, k;
    // 地形
    var pos = new Float32Array(C * Rr * 3), col = new Float32Array(C * Rr * 3), idx = [];
    for (j = 0; j < Rr; j++) for (i = 0; i < C; i++) { k = j * C + i; pos[k * 3] = i; pos[k * 3 + 1] = TER.H[k] / 1000 * VS; pos[k * 3 + 2] = j; }
    for (j = 0; j < Rr - 1; j++) for (i = 0; i < C - 1; i++) { var a = j * C + i; idx.push(a, a + C, a + 1, a + 1, a + C, a + C + 1); }
    var tg = keep(new T.BufferGeometry());
    tg.setAttribute('position', new T.BufferAttribute(pos, 3)); tg.setAttribute('color', new T.BufferAttribute(col, 3));
    tg.setIndex(idx); tg.computeVertexNormals();
    var terr = new T.Mesh(tg, keep(new T.MeshLambertMaterial({ vertexColors: true })));
    scene.add(terr); g.terr = terr;
    var own = new Int16Array(C * Rr).fill(-1);
    MAP.towns.forEach(function (t, ti) {
      var xs = t.poly.map(function (p) { return p[0]; }), zs = t.poly.map(function (p) { return p[1]; });
      var x0 = Math.max(0, Math.floor(Math.min.apply(null, xs))), x1 = Math.min(C - 1, Math.ceil(Math.max.apply(null, xs))), z0 = Math.max(0, Math.floor(Math.min.apply(null, zs))), z1 = Math.min(Rr - 1, Math.ceil(Math.max.apply(null, zs)));
      for (var jj = z0; jj <= z1; jj++) for (var ii = x0; ii <= x1; ii++) if (own[jj * C + ii] < 0 && inPoly(ii, jj, t.poly)) own[jj * C + ii] = ti;
    });
    g.own = own;
    // 水库
    var wd = new Uint8Array(C * Rr * 4);
    for (j = 0; j < Rr; j++) for (i = 0; i < C; i++) { var sm = 0, cnt = 0; for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) { var jj2 = j + dj, ii2 = i + di; if (jj2 >= 0 && ii2 >= 0 && jj2 < Rr && ii2 < C) { var wgt = di || dj ? 1 : 4; sm += TER.W[jj2 * C + ii2] * wgt; cnt += wgt; } } k = j * C + i; var v2 = Math.round(255 * Math.min(1, sm / cnt * 1.5)); wd[k * 4] = wd[k * 4 + 1] = wd[k * 4 + 2] = wd[k * 4 + 3] = v2; }
    var wtx = keep(new T.DataTexture(wd, C, Rr, T.RGBAFormat)); wtx.magFilter = T.LinearFilter; wtx.minFilter = T.LinearFilter; wtx.flipY = false; wtx.needsUpdate = true;
    var wg = keep(new T.BufferGeometry());
    wg.setAttribute('position', new T.BufferAttribute(new Float32Array([0, WATER_Y, 0, C - 1, WATER_Y, 0, 0, WATER_Y, Rr - 1, C - 1, WATER_Y, Rr - 1]), 3)); wg.setAttribute('uv', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2)); wg.setIndex([0, 2, 1, 1, 2, 3]); wg.computeVertexNormals();
    var water = new T.Mesh(wg, keep(new T.MeshPhongMaterial({ color: 0x4d8ea6, specular: 0xbfe4f0, shininess: 60, transparent: true, alphaMap: wtx, opacity: 0.92, depthWrite: false })));
    water.renderOrder = 1; scene.add(water);
    var isWater = function (x, z) { var ii = Math.round(x), jj = Math.round(z); return ii < 0 || jj < 0 || ii >= C || jj >= Rr ? false : !!TER.W[jj * C + ii]; };
    var gy = function (x, z) { return Math.max(hAt(x, z), WATER_Y); };
    // 县界（贴地细墨线），区域边界不再画：城墙就是边界
    function drape(poly, step, lift) {
      var out = [];
      for (var q = 0; q < poly.length; q++) {
        var p0 = poly[q], p1 = poly[(q + 1) % poly.length], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), n = Math.max(1, Math.ceil(L / step));
        for (var s = 0; s < n; s++) { var xa = p0[0] + (p1[0] - p0[0]) * s / n, za = p0[1] + (p1[1] - p0[1]) * s / n, xb = p0[0] + (p1[0] - p0[0]) * (s + 1) / n, zb = p0[1] + (p1[1] - p0[1]) * (s + 1) / n; out.push(xa, gy(xa, za) + lift, za, xb, gy(xb, zb) + lift, zb); }
      }
      return out;
    }
    var cl = []; MAP.counties.forEach(function (c) { cl = cl.concat(drape(c.ring, 0.5, 0.08)); });
    var cg = keep(new T.BufferGeometry()); cg.setAttribute('position', new T.Float32BufferAttribute(cl, 3));
    scene.add(new T.LineSegments(cg, keep(new T.LineBasicMaterial({ color: 0x6a5238, transparent: true, opacity: 0.55 }))));
    // ---- 一镇一城 ----
    var P = pieceGeos(T); Object.keys(P).forEach(function (n) { keep(P[n]); });
    var vmat = keep(new T.MeshLambertMaterial({ vertexColors: true })), m4 = new T.Matrix4(), q4 = new T.Quaternion(), up = new T.Vector3(0, 1, 0), v3 = new T.Vector3(), s3 = new T.Vector3();
    var L = { wall: [], cap: [], tower: [], gate: [], house: [], house2: [], hall: [], pagoda: [] };   // 每种零件：[x,y,z,rotY,sx,sy,sz,townIndex]
    MAP.towns.forEach(function (t, ti) {
      var cy = cityOf(t), w = cy.wall, n = w.length, R0 = rnd(ti * 7919 + 13);
      // 城墙：每段再切成 ≤1.5 公里的小段，好贴着山势起伏；两头都在水里的不砌
      var gateEdge = 0, gz = -1e9;
      for (var e = 0; e < n; e++) {
        var p0 = w[e], p1 = w[(e + 1) % n], len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), m = Math.max(1, Math.ceil(len / 1.5)), ry = -Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
        var mz = (p0[1] + p1[1]) / 2; if (mz > gz && len > 2.2 && !isWater((p0[0] + p1[0]) / 2, mz)) { gz = mz; gateEdge = e; }
        for (var s = 0; s < m; s++) {
          var xa = p0[0] + (p1[0] - p0[0]) * s / m, za = p0[1] + (p1[1] - p0[1]) * s / m, xb = p0[0] + (p1[0] - p0[0]) * (s + 1) / m, zb = p0[1] + (p1[1] - p0[1]) * (s + 1) / m;
          if (isWater(xa, za) && isWater(xb, zb)) continue;
          var ha = gy(xa, za), hb = gy(xb, zb), lo = Math.min(ha, hb) - 0.15, hgt = WALL_H + Math.abs(ha - hb) + 0.15, seg = len / m + 0.2;
          L.wall.push([(xa + xb) / 2, lo, (za + zb) / 2, ry, seg, hgt, WALL_T, ti]);
          L.cap.push([(xa + xb) / 2, lo + hgt, (za + zb) / 2, ry, seg, 0.12, WALL_T * 1.25, ti]);
        }
      }
      // 角楼：每个拐角
      w.forEach(function (p) { if (!isWater(p[0], p[1])) L.tower.push([p[0], gy(p[0], p[1]) - 0.1, p[1], 0, 0.75, 0.75, 0.75, ti]); });
      // 城门城楼：朝南那段墙的中点
      var g0 = w[gateEdge], g1 = w[(gateEdge + 1) % n], gx = (g0[0] + g1[0]) / 2, gz2 = (g0[1] + g1[1]) / 2, kz = Math.sqrt(t.km2), gs = Math.min(0.8 + 0.15 * t.w, kz * 0.07);
      L.gate.push([gx, gy(gx, gz2) - 0.1, gz2, -Math.atan2(g1[1] - g0[1], g1[0] - g0[0]), gs, gs, gs, ti]);
      // 民居：按地块大小定间距，每座城差不多 25~45 栋
      var xs = cy.inner.map(function (p) { return p[0]; }), zs = cy.inner.map(function (p) { return p[1]; });
      var sp = Math.max(1.1, Math.sqrt(t.km2 * SHRINK * SHRINK) / (7 + t.w)), hs = Math.min(1.5, sp * 0.52), cnt2 = 0;
      for (var zz = Math.min.apply(null, zs) + sp / 2; zz < Math.max.apply(null, zs); zz += sp) for (var xx = Math.min.apply(null, xs) + sp / 2; xx < Math.max.apply(null, xs); xx += sp) {
        var jx = xx + (R0() - 0.5) * sp * 0.35, jz = zz + (R0() - 0.5) * sp * 0.35;
        if (cnt2 > 90 || !inPoly(jx, jz, cy.inner) || isWater(jx, jz) || Math.hypot(jx - t.c[0], jz - t.c[1]) < sp * 0.9) continue;
        var sc = hs * (0.8 + R0() * 0.45);
        (R0() < 0.65 ? L.house : L.house2).push([jx, gy(jx, jz) - 0.05, jz, R0() < 0.5 ? 0 : Math.PI / 2, sc, sc, sc, ti]); cnt2++;
      }
      // 县衙、塔
      var cxp = t.c[0], czp = t.c[1];
      if (!isWater(cxp, czp)) {
        var hsz = Math.min(0.9 + 0.2 * t.w, kz * 0.075); if (t.w >= 2) L.hall.push([cxp, gy(cxp, czp) - 0.05, czp, 0, hsz, hsz, hsz, ti]);
        else L.house2.push([cxp, gy(cxp, czp) - 0.05, czp, 0, hs * 1.3, hs * 1.3, hs * 1.3, ti]);
        var psz = Math.min(1.3, kz * 0.09), pdx = kz * 0.16; if (t.w >= 3) L.pagoda.push([cxp - pdx, gy(cxp - pdx, czp + pdx * 0.4) - 0.05, czp + pdx * 0.4, 0, psz, psz, psz, ti]);
      }
    });
    function inst(geo, mat, list, colored) {
      var im = new T.InstancedMesh(geo, mat, Math.max(1, list.length));
      list.forEach(function (it, n) { q4.setFromAxisAngle(up, it[3]); m4.compose(v3.set(it[0], it[1], it[2]), q4, s3.set(it[4], it[5], it[6])); im.setMatrixAt(n, m4); });
      im.count = list.length; im.instanceMatrix.needsUpdate = true;
      if (colored) { var c0 = new T.Color('#9c917c'); list.forEach(function (it, n) { im.setColorAt(n, c0); }); if (im.instanceColor) im.instanceColor.needsUpdate = true; }
      scene.add(im); return im;
    }
    var BOX = keep(new T.BoxGeometry(1, 1, 1)); BOX.translate(0, 0.5, 0);
    inst(BOX, keep(new T.MeshLambertMaterial({ color: 0xb9ae96 })), L.wall);
    g.cap = inst(BOX, keep(new T.MeshLambertMaterial({ color: 0xffffff })), L.cap, true); g.capTown = L.cap.map(function (x) { return x[7]; });
    inst(P.tower, vmat, L.tower); inst(P.gate, vmat, L.gate); inst(P.house, vmat, L.house); inst(P.house2, vmat, L.house2); inst(P.hall, vmat, L.hall); inst(P.pagoda, vmat, L.pagoda);
    // 旗：城楼上一面大旗，按归属上色
    var flagG = keep(new T.PlaneGeometry(1.6, 1)); flagG.translate(0.8, 0, 0);
    var poleG = keep(new T.CylinderGeometry(0.05, 0.05, 2.6, 5)); poleG.translate(0, 1.3, 0);
    var flags = L.gate.map(function (gt) { var s = gt[4]; return [gt[0], gt[1] + 3.1 * s, gt[2], gt[3] - 0.6, s, s, s, gt[7]]; });
    inst(poleG, keep(new T.MeshLambertMaterial({ color: 0x4a3018 })), L.gate.map(function (gt) { var s = gt[4]; return [gt[0], gt[1] + 2.9 * s, gt[2], 0, s, s, s, gt[7]]; }));
    g.flag = inst(flagG, keep(new T.MeshLambertMaterial({ color: 0xffffff, side: T.DoubleSide })), flags.map(function (f) { return [f[0], f[1] + 2.0 * f[4], f[2], f[3], f[4], f[5], f[6], f[7]]; }), true);
    g.flagTown = flags.map(function (f) { return f[7]; });
    // 选中：沿城墙描一圈亮线
    g.selLine = new T.LineLoop(keep(new T.BufferGeometry()), keep(new T.LineBasicMaterial({ color: 0xff5a2a, depthTest: false, transparent: true })));
    g.selLine.renderOrder = 4; g.selLine.visible = false; scene.add(g.selLine);
    g.marchGrp = new T.Group(); scene.add(g.marchGrp);
    // 镜头
    if (!CAM) { var home = posOf(MAP.byId.xc || MAP.towns[0]); CAM = { x: home[0] - 6, z: home[1] + 2, d: 85 }; }
    function size() { var ww = host.clientWidth || 1, hh = host.clientHeight || 1; R.setSize(ww, hh, false); cam.aspect = ww / hh; cam.updateProjectionMatrix(); g.dirty = true; }
    g.size = size; size();
    function place() {
      CAM.x = Math.max(0, Math.min(MAP.w, CAM.x)); CAM.z = Math.max(0, Math.min(MAP.h, CAM.z)); CAM.d = Math.max(14, Math.min(330, CAM.d));
      var tilt = 0.66 + 0.5 * Math.min(1, CAM.d / 300), gyc = hAt(CAM.x, CAM.z);
      cam.position.set(CAM.x, gyc + CAM.d * Math.sin(tilt) * 1.05, CAM.z + CAM.d * Math.cos(tilt)); cam.lookAt(CAM.x, gyc, CAM.z);
    }
    g.place = place;
    function frame() { g.raf = 0; if (!g.dirty) return; g.dirty = false; place(); R.render(scene, cam); labels(); }
    g.redraw = function () { g.dirty = true; if (!g.raf) g.raf = requestAnimationFrame(frame); };
    // 城名牌：挂在城中心上方；远看只挂县城以上和自家的城
    var lb = host.querySelector('.wz-lb'), spans = {};
    MAP.towns.forEach(function (t) { var sp2 = document.createElement('span'); sp2.className = 'wz-tag w' + t.w; sp2.innerHTML = '<i></i>' + esc(t.name); lb.appendChild(sp2); spans[t.id] = sp2; });
    var v = new T.Vector3();
    function labels() {
      var ww = host.clientWidth, hh = host.clientHeight, taken = [], far = CAM.d > 150;
      MAP.towns.slice().sort(function (a2, b2) { return (b2.id === SEL) - (a2.id === SEL) || b2.w - a2.w; }).forEach(function (t) {
        var sp2 = spans[t.id], p = posOf(t);
        v.set(p[0], gy(p[0], p[1]) + 4.5, p[1]).project(cam);
        var x = (v.x + 1) / 2 * ww, y = (1 - v.y) / 2 * hh, bw = t.name.length * 13 + 24;
        var mine = ST && ST.me && ST.towns[t.id] && ST.towns[t.id].owner === ST.me.side;
        var hide = v.z > 1 || x < -40 || x > ww + 40 || y < -20 || y > hh + 30 || (far && t.w < 2 && t.id !== SEL && !mine) || taken.some(function (r) { return Math.abs(r[0] - x) < (r[2] + bw) / 2 && Math.abs(r[1] - y) < 22; });
        if (hide && t.id !== SEL) { sp2.style.display = 'none'; return; }
        taken.push([x, y, bw]); sp2.style.display = ''; sp2.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translate(-50%,-100%)';
      });
    }
    g.spans = spans;
    // 手势
    var pts = {}, start = null, pinch = null, ray = new T.Raycaster(), ndc = new T.Vector2();
    function pick(cxp, cyp) {
      var rc = canvas.getBoundingClientRect(); ndc.set((cxp - rc.left) / rc.width * 2 - 1, -((cyp - rc.top) / rc.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      var ht = ray.intersectObject(terr, false)[0]; if (!ht) return null;
      var ci = Math.round(ht.point.x), cj = Math.round(ht.point.z);
      if (ci < 0 || cj < 0 || ci >= C || cj >= Rr) return null;
      var ti = own[cj * C + ci]; return ti >= 0 ? MAP.towns[ti].id : null;
    }
    canvas.addEventListener('pointerdown', function (e) { canvas.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY }; var ids = Object.keys(pts); if (ids.length === 1) start = { x: e.clientX, y: e.clientY, cx: CAM.x, cz: CAM.z, moved: false }; else { start = null; var a2 = pts[ids[0]], b2 = pts[ids[1]]; pinch = { d0: Math.hypot(a2.x - b2.x, a2.y - b2.y), cd: CAM.d }; } });
    canvas.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return; pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length >= 2 && pinch) { var a2 = pts[ids[0]], b2 = pts[ids[1]]; CAM.d = pinch.cd * pinch.d0 / Math.max(10, Math.hypot(a2.x - b2.x, a2.y - b2.y)); g.redraw(); return; }
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y; if (Math.abs(dx) + Math.abs(dy) > 6) start.moved = true;
      var kk = CAM.d / (host.clientHeight || 400) * 1.1; CAM.x = start.cx - dx * kk; CAM.z = start.cz - dy * kk * 1.4; g.redraw();
    });
    function upEv(e) { if (start && !start.moved && Object.keys(pts).length === 1) select(pick(e.clientX, e.clientY)); delete pts[e.pointerId]; if (Object.keys(pts).length < 2) pinch = null; if (!Object.keys(pts).length) start = null; }
    canvas.addEventListener('pointerup', upEv); canvas.addEventListener('pointercancel', function (e) { delete pts[e.pointerId]; pinch = null; start = null; });
    canvas.addEventListener('wheel', function (e) { e.preventDefault(); CAM.d *= e.deltaY > 0 ? 1.12 : 0.89; g.redraw(); }, { passive: false });
    g.onResize = function () { size(); g.redraw(); };
    window.addEventListener('resize', g.onResize);
    g.gyAt = gy;
    return g;
  }
  function inPoly(x, y, poly) {
    var c = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) { var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
    return c;
  }
  var RAMP = [[90, [0.93, 0.89, 0.76]], [220, [0.90, 0.87, 0.72]], [450, [0.80, 0.83, 0.64]], [800, [0.68, 0.76, 0.56]], [1300, [0.62, 0.66, 0.52]], [1900, [0.70, 0.66, 0.58]], [2600, [0.92, 0.91, 0.88]]];
  function ramp(h) { for (var i = 1; i < RAMP.length; i++) if (h <= RAMP[i][0]) { var a = RAMP[i - 1], b = RAMP[i], t = (h - a[0]) / (b[0] - a[0]); return [a[1][0] + (b[1][0] - a[1][0]) * t, a[1][1] + (b[1][1] - a[1][1]) * t, a[1][2] + (b[1][2] - a[1][2]) * t]; } return RAMP[RAMP.length - 1][1]; }
  function paint() {
    if (!G || !ST) return;
    var T = G.T, C = TER.C, N = C * TER.R, col = G.terr.geometry.attributes.color.array, tint = {}, sel = SEL ? MAP.towns.findIndex(function (t) { return t.id === SEL; }) : -1;
    MAP.towns.forEach(function (t, ti) { var c = colorOf((ST.towns[t.id] || {}).owner); tint[ti] = c ? new T.Color(c) : null; });
    for (var k = 0; k < N; k++) {
      var b = ramp(TER.H[k]), ti = G.own[k], t = ti >= 0 ? tint[ti] : null, m = t ? 0.38 : 0, out = ti < 0 ? 0.82 : 1;
      var r = (b[0] * (1 - m) + (t ? t.r : 0) * m) * out, gg = (b[1] * (1 - m) + (t ? t.g : 0) * m) * out, bb = (b[2] * (1 - m) + (t ? t.b : 0) * m) * out;
      if (ti >= 0 && ti === sel) { r = r * 0.88 + 0.12; gg = gg * 0.88 + 0.09; bb = bb * 0.88 + 0.05; }
      col[k * 3] = r; col[k * 3 + 1] = gg; col[k * 3 + 2] = bb;
    }
    G.terr.geometry.attributes.color.needsUpdate = true;
    // 城墙顶、城楼大旗：按归属上色（山寨是石灰色）
    var stone = new T.Color('#a49a84'), flagNpc = new T.Color('#d8cfb8'), hot = new T.Color('#ff6a3a');
    G.capTown.forEach(function (ti, n) { G.cap.setColorAt(n, ti === sel ? hot : (tint[ti] || stone)); }); G.cap.instanceColor.needsUpdate = true;
    G.flagTown.forEach(function (ti, n) { G.flag.setColorAt(n, tint[ti] || flagNpc); }); G.flag.instanceColor.needsUpdate = true;
    MAP.towns.forEach(function (t) {
      var s = ST.towns[t.id] || {}, c = colorOf(s.owner), mine = ST.me && s.owner === ST.me.side, sp = G.spans[t.id];
      if (sp) { sp.className = 'wz-tag w' + t.w + (mine ? ' wz-me' : '') + (t.id === SEL ? ' wz-sel' : ''); sp.firstChild.style.background = c || '#a49a84'; }
    });
    if (SEL && MAP.byId[SEL]) {
      var cy = cityOf(MAP.byId[SEL]), ps = cy.wall.map(function (p) { return new T.Vector3(p[0], G.gyAt(p[0], p[1]) + WALL_H + 0.35, p[1]); });
      G.selLine.geometry.dispose(); G.selLine.geometry = new T.BufferGeometry().setFromPoints(ps); G.selLine.visible = true;
    } else G.selLine.visible = false;
    marches();
    G.redraw();
  }
  // 我的行军：从出发城到目标城一条弧线，线上一个小旗按时间往前走
  function marches() {
    var T = G.T, grp = G.marchGrp;
    while (grp.children.length) { var c = grp.children.pop(); if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }
    ((ST.me && ST.me.march) || []).forEach(function (m) {
      var to = MAP.byId[m.to]; if (!to) return;
      var from = m.from ? MAP.byId[m.from] : null;
      if (!from) {
        var mine = Object.keys(ST.towns).filter(function (k) { return ST.towns[k].owner === ST.me.side && k !== m.to; }).map(function (k) { return MAP.byId[k]; });
        mine.sort(function (a, b) { return Math.hypot(a.at[0] - to.at[0], a.at[1] - to.at[1]) - Math.hypot(b.at[0] - to.at[0], b.at[1] - to.at[1]); });
        from = mine[0] || { at: [to.at[0] - 14, to.at[1] + 10] };
      }
      var fa = from.id ? posOf(from) : from.at, tb = posOf(to);
      var ya = G.gyAt(fa[0], fa[1]) + 3, yb = G.gyAt(tb[0], tb[1]) + 3;
      var a = new T.Vector3(fa[0], ya, fa[1]), b = new T.Vector3(tb[0], yb, tb[1]), mid = a.clone().lerp(b, 0.5); mid.y = Math.max(ya, yb) + a.distanceTo(b) * 0.22;
      var curve = new T.QuadraticBezierCurve3(a, mid, b), colr = m.kind === 'attack' ? 0xd0301c : 0x2a6a8a;
      var line = new T.Line(new T.BufferGeometry().setFromPoints(curve.getPoints(48)), new T.LineDashedMaterial({ color: colr, dashSize: 1.4, gapSize: 0.8 })); line.computeLineDistances(); grp.add(line);
      var p = Math.max(0, Math.min(1, (Date.now() - m.start) / Math.max(1, m.arrive - m.start)));
      var tok = new T.Mesh(new T.ConeGeometry(0.7, 1.8, 6), new T.MeshLambertMaterial({ color: colr })); tok.position.copy(curve.getPoint(p)); tok.rotation.x = Math.PI; grp.add(tok);
    });
  }
  function destroy() {
    if (TICK) { clearInterval(TICK); TICK = 0; }
    if (!G) return;
    if (G.raf) cancelAnimationFrame(G.raf);
    window.removeEventListener('resize', G.onResize);
    G.scene.traverse(function (o) { if (o.isInstancedMesh) o.dispose(); });
    G.disposables.forEach(function (x) { try { x.dispose(); } catch (e) {} });
    G.marchGrp.children.forEach(function (c) { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); });
    try { G.R.dispose(); G.R.forceContextLoss && G.R.forceContextLoss(); } catch (e) {}
    G = null;
  }

  /* ---------------- 主页面 ---------------- */
  function open() {
    css();
    Promise.all([loadMap(), loadTerrain(), load()]).then(home).catch(err);
  }
  function home() {
    destroy();
    var s = ST.season || {}, leftMs = s.end - Date.now();
    var html = '<div class="wz"><div class="wz-map" id="wzMap"><div class="wz-lb"></div>'
      + '<div class="wz-top"><div class="wz-s"><b>第 ' + (s.no || 1) + ' 季</b><em>' + (ST.live ? '还剩 ' + left(leftMs) + ' · 周日 21:00 收兵' : '已收兵，下周一 0 点开新一季') + '</em></div>'
      + '<div class="wz-pool"><em>奖池</em><b>' + fmt(ST.pool) + '</b></div></div>'
      + '<div class="wz-legend" id="wzLeg"></div>'
      + '<div class="wz-zoom"><button id="wzIn" aria-label="放大">+</button><button id="wzOut" aria-label="缩小">−</button><button id="wzHome" aria-label="回到我的城"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/></svg></button></div>'
      + '<div class="wz-sheet" id="wzCard"></div>'
      + '<div class="wz-dock"><button data-wz="camp">' + ICON.camp + '兵营</button><button data-wz="rep">' + ICON.report + '战报</button><button data-wz="rank">' + ICON.rank + '排行</button><button data-wz="rule">' + ICON.rule + '规则</button></div>'
      + '</div></div>';
    UI.page(html, { title: '商会战争', game: true, onLeave: destroy });
    var host = $('wzMap');
    G = build3d(host);
    if (!G) host.insertAdjacentHTML('beforeend', '<p class="wz-note" style="padding:20px">这台手机画不了 3D 地图，可以点下面的兵营、战报、排行</p>');
    legend(); card(); paint();
    $('wzIn').onclick = function () { if (G) { CAM.d *= 0.75; G.redraw(); } };
    $('wzOut').onclick = function () { if (G) { CAM.d *= 1.33; G.redraw(); } };
    $('wzHome').onclick = function () { if (!G) return; var mine = ST.me ? Object.keys(ST.towns).filter(function (k) { return ST.towns[k].owner === ST.me.side; }) : []; var t = posOf(MAP.byId[mine[0]] || MAP.byId.xc); CAM.x = t[0]; CAM.z = t[1]; CAM.d = 90; G.redraw(); };
    document.querySelectorAll('[data-wz]').forEach(function (b) { b.addEventListener('click', function () { sub(b.getAttribute('data-wz')); }); });
    // 有行军时每 5 秒挪一下小旗、倒计时；每分钟拉一次最新战况
    var n = 0;
    TICK = setInterval(function () {
      if (!$('wzMap')) return destroy();
      n++;
      if (ST.me && ST.me.march && ST.me.march.length && G) { marches(); G.redraw(); card(true); }
      if (n % 12 === 0) load().then(function () { if ($('wzMap')) { legend(); paint(); card(true); } }).catch(function () {});
    }, 5000);
  }
  function legend() {
    var el = $('wzLeg'); if (!el) return;
    var sides = (ST.sides || []).filter(function (x) { return x.towns > 0; }).slice(0, 6);
    el.innerHTML = '<span><i style="background:#c9b68a"></i>山寨</span>' + sides.map(function (x) { return '<span><i style="background:' + colorOf(x.id) + '"></i>' + esc(x.name) + ' ' + x.towns + '</span>'; }).join('');
  }
  function select(id) {
    SEL = id && SEL !== id ? id : (id ? id : null);
    if (SEL && G && MAP.byId[SEL]) { var tt = posOf(MAP.byId[SEL]); CAM.x = tt[0]; CAM.z = tt[1]; if (CAM.d > 120) CAM.d = 90; }
    paint(); card();
  }
  function card(soft) {
    var el = $('wzCard'); if (!el) return;
    if (soft && el.querySelector('input')) return;
    var me = ST.me, html = '';
    if (SEL && MAP.byId[SEL]) {
      var t = MAP.byId[SEL], s = ST.towns[SEL] || {}, mine = me && s.owner === me.side, c = colorOf(s.owner) || '#8a7a5a';
      html += '<div class="wz-h"><span class="wz-seal" style="background:' + c + '">' + sealOf(s.ownerName) + '</span><b>' + esc(t.name) + '</b><em>' + esc(t.prov + ' · ' + t.county) + (t.w > 1 ? ' · ' + (t.w === 3 ? '重镇' : '县城') + ' ×' + t.w : '') + '</em>'
        + '<span class="wz-own" style="color:' + c + '">' + esc(s.ownerName || '山寨') + '</span></div>';
      html += '<div class="wz-row"><div><em>城墙</em><b>' + (s.wall || 0) + ' / ' + (s.wallMax || 0) + '</b><div class="wz-bar"><i style="width:' + Math.round(100 * (s.wall || 0) / Math.max(1, s.wallMax)) + '%"></i></div></div>'
        + '<div><em>守军</em><b>' + (mine ? tsum(s.gar) + ' 人' : esc(s.about || '?')) + '</b></div>'
        + '<div><em>' + (mine ? '我在这' : '占了') + '</em><b>' + (mine ? tsum(s.myGar) + ' 人' : s.owner && s.since ? left(Date.now() - s.since) : '—') + '</b></div></div>';
      if (mine && s.gar) html += '<p class="wz-note">守军：' + troopsTxt(s.gar) + '</p>';
      if (me && ST.live) {
        var reach = (ST.reachable || []).indexOf(SEL) > -1;
        if (mine) html += '<div class="wz-acts"><button class="wz-btn" data-op="move">派兵驻守</button><button class="wz-btn2" data-op="patrol"' + (s.patrolled || me.patrolToday ? '' : '') + '>巡城补墙</button>' + (tsum(s.myGar) ? '<button class="wz-btn2" data-op="back">撤回</button>' : '') + '</div>';
        else html += '<div class="wz-acts"><button class="wz-btn" data-op="attack"' + (reach ? '' : ' disabled') + '>' + (reach ? '出征' : '不相邻，打不到') + '</button></div>';
      } else if (!me) html += '<p class="wz-note">报名后才能出征。</p>';
      html += '<p class="wz-note" style="font-size:11.5px">相邻：' + t.adj.map(function (a) { return esc(MAP.byId[a].name); }).join('、') + '</p>';
    } else if (me) {
      var foodDays = me.eat ? Math.floor(me.food / me.eat * 10) / 10 : null;
      var myName = (ST.sides.find(function (x) { return x.id === me.side; }) || {}).name || '我的队';
      html += '<div class="wz-h"><span class="wz-seal" style="background:' + MINE + '">' + sealOf(myName) + '</span><b>' + esc(myName) + '</b><em>战功 ' + me.merit + '</em></div>'
        + '<div class="wz-row"><div><em>兵</em><b>' + me.ownN + ' / ' + me.cap + '</b></div><div><em>粮</em><b>' + fmt(me.food) + '</b>' + (foodDays != null ? '<em>够 ' + foodDays + ' 天</em>' : '') + '</div><div><em>出勤</em><b>' + me.days + ' 天</b></div></div>';
      if (me.hungry) html += '<p class="wz-note" style="color:#b23a2a">断粮了！兵在跑，去兵营运粮</p>';
      (me.march || []).forEach(function (m) { html += '<div class="wz-mar">' + (m.kind === 'attack' ? '⚔' : '⛺') + ' <span style="flex:1">' + (m.kind === 'attack' ? '出征' : '驻守') + ' <b>' + esc(MAP.byId[m.to].name) + '</b> · ' + tsum(m.troops) + ' 人</span><em>' + left(m.arrive - Date.now()) + '后到</em></div>'; });
      html += '<div class="wz-acts">' + (me.rollToday ? '' : '<button class="wz-btn" data-op="roll">点卯</button>') + '<button class="wz-btn2" data-wzs="camp">募兵运粮</button></div>'
        + '<p class="wz-note">点地图上的城：相邻的能出征，自家的能驻守、巡城。</p>';
    } else if (ST.live) {
      var c2 = ST.can || {};
      html += '<div class="wz-h"><b>报名参战</b><em>第 ' + ST.season.no + ' 季</em></div>'
        + '<p class="wz-note">报名费 ' + fmt(ST.rule.fee) + ' 金币，全部进奖池。' + (c2.solo ? '你不在商会，身家满 ' + fmt(ST.rule.soloWealth) + ' 可以自己一队（你现在 ' + fmt(c2.wealth) + '）。' : '你跟「' + esc(c2.sideName || '') + '」一队。')
        + '<br>占城越久，收兵时分得越多；出勤满 ' + ST.rule.minDays + ' 天人人有参与奖。</p>'
        + '<div class="wz-acts"><button class="wz-btn" data-op="join"' + (c2.solo && c2.wealth < ST.rule.soloWealth ? ' disabled' : '') + '>报名 · ' + fmt(ST.rule.fee) + ' 金币</button></div>';
    } else html += '<div class="wz-h"><b>已收兵</b></div><p class="wz-note">下周一 0 点开新一季，到时再来报名。</p>';
    el.innerHTML = html;
    el.querySelectorAll('[data-op]').forEach(function (b) { b.addEventListener('click', function () { onOp(b.getAttribute('data-op')); }); });
    el.querySelectorAll('[data-wzs]').forEach(function (b) { b.addEventListener('click', function () { sub(b.getAttribute('data-wzs')); }); });
  }
  function onOp(op) {
    if (op === 'attack' || op === 'move') return march(op, SEL);
    var body = { op: op };
    if (op === 'patrol') body.to = SEL;
    if (op === 'back') body.from = SEL;
    act(body).then(function () { legend(); paint(); card(); }).catch(err);
  }
  function sub(k) {
    if (k === 'camp') return ST.me ? camp() : UI.toast('先报名');
    if (k === 'rep') return reports();
    if (k === 'rank') return rank();
    if (k === 'rule') return rules();
  }
  var BACK = { back: function () { open(); } };
  function page(html, title) { destroy(); UI.page('<div class="wzp">' + html + '</div>', Object.assign({ title: title }, BACK)); }

  /* ---------------- 兵营：点卯、募兵、运粮 ---------------- */
  function camp() {
    var me = ST.me, U = ST.units, R = ST.rule, html = '';
    html += '<div class="wz-kv"><div><em>兵 / 上限</em><b>' + me.ownN + ' / ' + me.cap + '</b></div><div><em>今天还能募</em><b>' + me.recruitLeft + '</b></div><div><em>出勤</em><b>' + me.days + ' 天</b></div></div>'
      + (me.rollToday ? '' : '<button class="wz-btn wz-full" id="wzRoll">点卯（出勤 +1，带兵上限 +' + R.capPerDay + '）</button>')
      + '<h4>营中</h4><p class="wz-note">' + troopsTxt(me.camp) + (me.train && me.train.length ? '<br>训练中：' + me.train.map(function (x) { return GLYPH[x.k] + ' ' + x.n + '（' + left(x.ready - Date.now()) + '）'; }).join('，') : '') + '</p>'
      + '<h4>募兵</h4><p class="wz-note">每天前 ' + R.recruitCheap + ' 个原价，再多贵一半；练 2 小时。募兵费六成进奖池。</p>';
    KINDS.forEach(function (k) {
      html += '<div class="wz-u"><span class="wz-g">' + GLYPH[k] + '</span><span class="wz-m"><b>' + U[k].name + '</b><em>' + U[k].cost + ' 金币 · ' + HINT[k] + '</em></span>'
        + '<span class="wz-step"><button data-dn="' + k + '">−</button><input id="wzN_' + k + '" type="number" inputmode="numeric" min="0" value="0"><button data-up="' + k + '">＋</button></span></div>';
    });
    html += '<button class="wz-btn wz-full" id="wzRec">募兵</button>';
    html += '<h4>军粮</h4><p class="wz-note">粮仓 <b>' + fmt(me.food) + '</b>，每天吃 ' + fmt(me.eat) + '（每个兵 ' + R.eat + '）。仓库里吃的都能运，按行情折成粮；断粮一天跑三成兵。</p>';
    var fi = ST.foodItems || [];
    html += fi.length ? fi.map(function (x) { return '<div class="wz-food"><span>' + esc(x.name) + '<em> · 有 ' + x.n + ' · 1 份 = ' + x.per + ' 粮</em></span><span class="wz-step" style="flex:0 0 auto"><input id="wzF_' + x.k + '" type="number" inputmode="numeric" min="0" max="' + x.n + '" value="0"><button data-all="' + x.k + '" data-n="' + x.n + '">全</button></span></div>'; }).join('')
      + '<button class="wz-btn2 wz-full" id="wzFood">运粮</button>'
      : '<p class="wz-note">仓库里没有吃的。种点萝卜、去集市买都行。</p>';
    page(html, '兵营');
    if ($('wzRoll')) $('wzRoll').onclick = function () { act({ op: 'roll' }).then(camp).catch(err); };
    document.querySelectorAll('[data-up],[data-dn]').forEach(function (b) {
      b.addEventListener('click', function () { var k = b.getAttribute('data-up') || b.getAttribute('data-dn'), inp = $('wzN_' + k), v = Math.max(0, (+inp.value || 0) + (b.hasAttribute('data-up') ? 5 : -5)); inp.value = Math.min(v, me.recruitLeft); });
    });
    $('wzRec').onclick = function () {
      var list = KINDS.map(function (k) { return { k: k, n: Math.floor(+$('wzN_' + k).value || 0) }; }).filter(function (x) { return x.n > 0; });
      if (!list.length) return UI.toast('填要募几个');
      list.reduce(function (p, x) { return p.then(function () { return act({ op: 'recruit', k: x.k, n: x.n }); }); }, Promise.resolve()).then(camp).catch(function (e) { err(e); camp(); });
    };
    document.querySelectorAll('[data-all]').forEach(function (b) { b.addEventListener('click', function () { $('wzF_' + b.getAttribute('data-all')).value = b.getAttribute('data-n'); }); });
    if ($('wzFood')) $('wzFood').onclick = function () {
      var items = fi.map(function (x) { return { k: x.k, n: Math.floor(+$('wzF_' + x.k).value || 0) }; }).filter(function (x) { return x.n > 0; });
      if (!items.length) return UI.toast('填要运多少');
      act({ op: 'food', items: items }).then(camp).catch(err);
    };
  }

  /* ---------------- 出征 / 驻守：选兵、布阵 ---------------- */
  function march(op, to) {
    var me = ST.me, t = MAP.byId[to], s = ST.towns[to] || {};
    var srcs = [{ id: '', name: '兵营', troops: me.camp }].concat(Object.keys(ST.towns).filter(function (k) { return k !== to && ST.towns[k].myGar && tsum(ST.towns[k].myGar) > 0; }).map(function (k) { return { id: k, name: MAP.byId[k].name + '驻军', troops: ST.towns[k].myGar }; }));
    var src = srcs[0], rows = {}; KINDS.forEach(function (k) { rows[k] = ST.units[k].row; });
    function eta() {
      if (op === 'move') return ST.rule.moveMin;
      var mine = Object.keys(ST.towns).filter(function (k) { return ST.towns[k].owner === me.side && t.adj.indexOf(k) > -1; });
      if (!mine.length) return ST.rule.firstMarch;
      var km = Math.min.apply(null, mine.map(function (k) { var a = MAP.byId[k]; return Math.hypot(a.at[0] - t.at[0], a.at[1] - t.at[1]); }));
      return Math.min(ST.rule.marchMax, Math.round(ST.rule.marchBase + km * ST.rule.marchPerKm));
    }
    function draw() {
      var html = '<div class="wz-kv"><div><em>目标</em><b>' + esc(t.name) + '</b></div><div><em>' + (op === 'move' ? '城墙' : '守军') + '</em><b>' + (op === 'move' ? s.wall + '/' + s.wallMax : esc(s.about || '?')) + '</b></div><div><em>路上</em><b>' + left(eta() * 60000) + '</b></div></div>';
      if (srcs.length > 1) html += '<h4>从哪调兵</h4><div class="wz-rows">' + srcs.map(function (x, i) { return '<button data-src="' + i + '" class="' + (x === src ? 'on' : '') + '">' + esc(x.name) + '</button>'; }).join('') + '</div>';
      html += '<h4>派多少兵' + (op === 'attack' ? '、怎么布阵' : '') + '</h4>';
      KINDS.forEach(function (k) {
        var have = Math.floor((src.troops && src.troops[k]) || 0);
        html += '<div class="wz-u"><span class="wz-g">' + GLYPH[k] + '</span><span class="wz-m"><b>' + ST.units[k].name + '</b><em>可派 ' + have + '</em>'
          + (op === 'attack' ? '<span class="wz-rows">' + ST.rows.map(function (r, i) { return '<button data-row="' + k + ':' + i + '" class="' + (rows[k] === i ? 'on' : '') + '">' + r + '</button>'; }).join('') + '</span>' : '') + '</span>'
          + '<span class="wz-step"><input id="wzT_' + k + '" type="number" inputmode="numeric" min="0" max="' + have + '" value="' + have + '"></span></div>';
      });
      if (op === 'attack') html += '<p class="wz-note">前排先挨打；后排的弓兵在前面垮之前打不到，攻城车放中排专拆城墙。打之前看不到对面怎么布阵，打完战报里才公开。</p>';
      html += '<button class="wz-btn wz-full" id="wzGo">' + (op === 'attack' ? '出征' : '派去驻守') + '</button>';
      page(html, (op === 'attack' ? '出征 · ' : '驻守 · ') + t.name);
      document.querySelectorAll('[data-src]').forEach(function (b) { b.addEventListener('click', function () { src = srcs[+b.getAttribute('data-src')]; draw(); }); });
      document.querySelectorAll('[data-row]').forEach(function (b) { b.addEventListener('click', function () { var p = b.getAttribute('data-row').split(':'); rows[p[0]] = +p[1]; b.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); }); });
      $('wzGo').onclick = function () {
        var troops = {}; KINDS.forEach(function (k) { troops[k] = Math.floor(+$('wzT_' + k).value || 0); });
        act({ op: op, to: to, from: src.id || undefined, troops: troops, rows: rows }).then(function () { SEL = null; open(); }).catch(err);
      };
    }
    draw();
  }

  /* ---------------- 战报 ---------------- */
  function reports() {
    var list = ST.reports || [];
    var html = list.length ? list.map(function (r) {
      var t = MAP.byId[r.town] || { name: r.town }, dt = new Date(r.at);
      return '<button class="wz-rep" data-rep="' + r.id + '"><span class="wz-seal ' + (r.win === 'a' ? 'wz-win' : 'wz-lose') + '">' + (r.win === 'a' ? '破' : '守') + '</span><span class="wz-m"><b>' + esc(r.a) + ' 攻 ' + esc(t.name) + '</b><em>'
        + (dt.getMonth() + 1) + '/' + dt.getDate() + ' ' + ('0' + dt.getHours()).slice(-2) + ':' + ('0' + dt.getMinutes()).slice(-2) + ' · 守方 ' + esc(r.d) + ' · ' + (r.win === 'a' ? '城破' : '守住') + ' · 攻损 ' + r.lossA + ' 守损 ' + r.lossD + '</em></span>' + (r.mine ? '<span class="wz-seal" style="background:' + MINE + '">我</span>' : '') + '</button>';
    }).join('') : '<p class="wz-note">还没开打。</p>';
    page(html, '战报');
    document.querySelectorAll('[data-rep]').forEach(function (b) { b.addEventListener('click', function () { report(b.getAttribute('data-rep')); }); });
  }
  function report(id) {
    UI.api('/api/war?report=' + encodeURIComponent(id)).then(function (d) {
      var r = d.report, a0 = tsum(r.a.troops), d0 = tsum(r.d.troops);
      var html = '<div class="wz-h"><span class="wz-seal ' + (r.win === 'a' ? 'wz-win' : 'wz-lose') + '">' + (r.win === 'a' ? '破' : '守') + '</span><b>' + esc(r.townName) + '之战</b><em>' + (r.win === 'a' ? esc(r.aName) + ' 破城' : esc(r.dName) + ' 守住') + '</em></div>'
        + '<div class="wz-kv"><div><em>攻 · ' + esc(r.aName) + '</em><b>' + a0 + '</b></div><div><em>守 · ' + esc(r.dName) + '</em><b>' + d0 + '</b></div><div><em>城墙</em><b>' + (r.d.wall != null ? r.d.wall : '—') + '</b></div></div>'
        + '<h4>阵</h4><p class="wz-note">攻方：' + KINDS.filter(function (k) { return r.a.troops[k]; }).map(function (k) { return GLYPH[k] + ' ' + r.a.troops[k] + '（' + ST.rows[(r.a.rows || {})[k] != null ? r.a.rows[k] : ST.units[k].row] + '）'; }).join('、') + '<br>守方：' + troopsTxt(r.d.troops) + '</p>'
        + '<h4>每回合</h4>' + r.rounds.map(function (x, i) {
          return '<div class="wz-rd"><b>第' + (i + 1) + '合</b><div class="a"><em style="font-size:11px">攻 ' + x.a + '（-' + x.la + '）</em><div class="wz-bar"><i style="width:' + Math.round(100 * x.a / Math.max(1, a0)) + '%"></i></div></div>'
            + '<div class="d"><em style="font-size:11px">守 ' + x.d + '（-' + x.ld + '）墙 ' + x.wall + '</em><div class="wz-bar"><i style="width:' + Math.round(100 * x.d / Math.max(1, d0)) + '%"></i></div></div></div>';
        }).join('')
        + '<p class="wz-note">每场仗有固定的种子（' + r.seed + '），同样的兵、同样的阵、同样的种子，结果永远一样。</p>';
      destroy(); UI.page('<div class="wzp">' + html + '</div>', { title: '战报', back: reports });
    }).catch(err);
  }

  /* ---------------- 排行 ---------------- */
  function rank() {
    var me = ST.me, html = '<p class="wz-note">按占城时长算分：占一座城一小时 1 分，县城 2 分，十堰张湾、淅川县城 3 分。</p>';
    html += (ST.sides || []).length ? ST.sides.map(function (x, i) { return '<div class="wz-rk' + (x.me ? ' me' : '') + '"><span class="n">' + (i + 1) + '</span><span class="wz-seal" style="background:' + colorOf(x.id) + '">' + sealOf(x.name) + '</span><span class="wz-m"><b>' + esc(x.name) + '</b><em>' + x.n + ' 人 · 占 ' + x.towns + ' 城</em></span><b>' + fmt(x.score) + ' 分</b></div>'; }).join('') : '<p class="wz-note">还没有队伍报名。</p>';
    if (me) {
      var by = me.meritBy || {}, NM = { att: '点卯', patrol: '巡城', gar: '驻守', dmg: '杀敌', cap: '攻城', def: '守城' };
      html += '<h4>我的战功 ' + me.merit + '</h4><p class="wz-note">' + Object.keys(NM).filter(function (k) { return by[k]; }).map(function (k) { return NM[k] + ' ' + Math.round(by[k]); }).join(' · ') + '<br>收兵时队里按战功分三档（前两成、再三成、其余），出勤满 ' + ST.rule.minDays + ' 天才有份。</p>';
    }
    if ((ST.hist || []).length) html += '<h4>往季</h4>' + ST.hist.map(function (h) { return '<p class="wz-note">第 ' + h.no + ' 季：' + h.rank.slice(0, 3).map(function (x, i) { return (i + 1) + '. ' + esc(x.name) + ' ' + x.score + ' 分'; }).join('　') + (h.mine ? '<br>我领了 ' + fmt(h.mine) + ' 金币' : '') + '</p>'; }).join('');
    page(html, '排行');
  }

  /* ---------------- 规则 ---------------- */
  function rules() {
    var R = (ST && ST.rule) || {};
    var html = '<h4>一季</h4><p>北京时间周一 0 点开打，周日 21 点收兵。开季时 51 座城都被山寨占着，城池、兵、粮每季重来。打输只损兵，小镇的地、铺子、金币一样不动。</p>'
      + '<h4>报名</h4><p>报名费 ' + fmt(R.fee) + ' 金币进奖池。在商会里的跟商会一队；不在商会的，身家满 ' + fmt(R.soloWealth) + ' 可以自己一队。</p>'
      + '<h4>兵</h4><p>枪兵克骑兵，骑兵克弓兵，弓兵克枪兵；攻城车专拆城墙。每人每天最多募 ' + R.recruitDay + ' 个，练 2 小时。带兵上限 ' + R.capBase + '，每天点卯 +' + R.capPerDay + '，最多 ' + R.capMax + '——钱再多也得天天来。</p>'
      + '<h4>粮</h4><p>每个兵每天吃 ' + R.eat + ' 粮。仓库里的萝卜、西瓜、鱼肉……都能运进粮仓，按行情折算。断粮会跑兵。</p>'
      + '<h4>打</h4><p>只能打跟自家城相邻的城（一座都没有时哪都能打，路上 2 小时）。一人同时只能带一队出征，人多才能多线开打。到了城下按兵力、相克、布阵、城墙打最多 8 个回合，一方折损过六成就溃。</p>'
      + '<h4>守</h4><p>派兵进城驻守；城墙每天塌一成，每人每天能巡一次城补墙。山寨每天 10 点后会来打相邻的城，没人守的城很容易丢。</p>'
      + '<h4>赏</h4><p>奖池 = 报名费 + 募兵费六成 + 收兵时金库添的一笔（最多 2 万）。两成平分给出勤满 ' + R.minDays + ' 天的人；八成按各队占城分数分，队里再按战功分档。每人最多拿奖池的三成，没发完的留到下一季。</p>';
    page(html, '规则');
  }

  window.TownWar = { open: open };
})();
