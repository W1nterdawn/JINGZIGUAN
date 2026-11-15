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
  var MAP = null, ST = null, SEL = null, CAM = null, G = null, TICK = 0;
  var KINDS = ['spear', 'cav', 'arch', 'siege'], GLYPH = { spear: '枪', cav: '骑', arch: '弓', siege: '车' };
  var HINT = { spear: '克骑兵，怕弓兵', cav: '克弓兵，怕枪兵；三成冲后排', arch: '克枪兵，怕骑兵；站后排全力', siege: '专拆城墙，打人很弱' };
  var MINE = '#b23a2a', NPC = { '河南': '#dccaa0', '湖北': '#cfd3ad', '陕西': '#dbc4ac' };
  var PAL = ['#3d6b8a', '#5f8a37', '#7d5a96', '#bf7d2a', '#2c7a70', '#96506a', '#556070', '#8a7a2a'];

  /* ---------------- 样式（古风：宣纸、墨色、朱砂印） ---------------- */
  function css() {
    if ($('wzCss')) return;
    var s = document.createElement('style'); s.id = 'wzCss';
    s.textContent = [
      '.wz{display:flex;flex-direction:column;flex:1;min-height:0;background:#efe2c4;color:#3a2716;font-family:"Songti SC","STSong","Noto Serif SC","Source Han Serif SC",serif}',
      '.wz-top{display:flex;align-items:center;gap:10px;padding:8px 12px;background:linear-gradient(180deg,#5a2a1c,#46200f);color:#f3e2bd;box-shadow:inset 0 -2px 0 #2c150b}',
      '.wz-top .wz-s{flex:1;min-width:0}.wz-top b{font-size:15px;letter-spacing:2px}.wz-top em{display:block;font-style:normal;font-size:11.5px;color:#d9bf8c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.wz-pool{text-align:right}.wz-pool em{font-size:11px}.wz-pool b{font-size:16px;color:#ffd77a;letter-spacing:0}',
      '.wz-map{position:relative;flex:1;min-height:200px;overflow:hidden;background:radial-gradient(ellipse at 50% 40%,#efe4c8,#d7c49b);touch-action:none}',
      '.wz-map canvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
      '.wz-lb{position:absolute;inset:0;pointer-events:none;overflow:hidden}',
      '.wz-lb span{position:absolute;transform:translate(-50%,-135%);white-space:nowrap;font-size:11.5px;font-weight:700;color:#3a2716;text-shadow:0 0 3px #f6ecd3,0 0 3px #f6ecd3,0 0 2px #f6ecd3;letter-spacing:1px}',
      '.wz-lb span.w2{font-size:13px}.wz-lb span.w3{font-size:14.5px;color:#5a1a10}.wz-lb span.wz-me{color:#9a2a1c}.wz-lb span.wz-sel{color:#fff;text-shadow:0 0 3px #8a2a1a,0 0 6px #8a2a1a}',
      '.wz-lb span i{font-style:normal;display:inline-block;margin-left:3px;padding:0 3px;border-radius:3px;background:#b23a2a;color:#fff;font-size:10px;text-shadow:none}',
      '.wz-zoom{position:absolute;right:8px;bottom:8px;display:flex;flex-direction:column;gap:6px}',
      '.wz-zoom button{width:34px;height:34px;border-radius:8px;border:1px solid #8a6a40;background:rgba(246,236,211,.92);color:#4a2c14;font-size:17px;font-weight:900;font-family:inherit}',
      '.wz-legend{position:absolute;left:8px;bottom:8px;display:flex;flex-wrap:wrap;gap:4px;max-width:62%;pointer-events:none}',
      '.wz-legend span{display:flex;align-items:center;gap:4px;padding:2px 7px;border-radius:10px;background:rgba(246,236,211,.88);font-size:11px;color:#4a2c14}.wz-legend i{width:9px;height:9px;border-radius:2px}',
      '.wz-card{flex:0 0 auto;max-height:42%;overflow:auto;padding:10px 12px 4px;background:#f6ecd3;border-top:2px solid #8a5a2a;box-shadow:0 -4px 12px rgba(60,30,10,.12)}',
      '.wz-h{display:flex;align-items:center;gap:8px}.wz-h b{font-size:18px;letter-spacing:2px}.wz-h em{font-style:normal;font-size:12px;color:#7a5a3a}',
      '.wz-seal{display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 5px;border-radius:4px;color:#fff;font-size:13px;font-weight:900;box-shadow:inset 0 0 0 2px rgba(255,255,255,.35)}',
      '.wz-own{margin-left:auto;font-size:12.5px;font-weight:700}',
      '.wz-row{display:flex;gap:6px;margin:8px 0}.wz-row>div{flex:1;min-width:0;padding:6px 8px;border-radius:8px;background:#efe2c4;box-shadow:inset 0 0 0 1px #dcc69c}',
      '.wz-row em{display:block;font-style:normal;font-size:11px;color:#7a5a3a}.wz-row b{font-size:14px}',
      '.wz-bar{height:6px;border-radius:3px;background:#dcc69c;overflow:hidden;margin-top:3px}.wz-bar i{display:block;height:100%;background:linear-gradient(90deg,#7a4a22,#b07a3a)}',
      '.wz-acts{display:flex;gap:6px;margin:8px 0 6px}.wz-acts button{flex:1;height:40px;border-radius:8px;border:0;font:inherit;font-weight:900;font-size:14.5px;letter-spacing:2px}',
      '.wz-btn{background:linear-gradient(180deg,#b8432e,#8e2a1a);color:#fff3dc;box-shadow:0 2px 0 #5a1a0e}.wz-btn:disabled{opacity:.45}',
      '.wz-btn2{background:#e6d3ab;color:#4a2c14;box-shadow:inset 0 0 0 1px #c9ad78,0 2px 0 #c9ad78}',
      '.wz-dock{flex:0 0 auto;display:grid;grid-template-columns:repeat(4,1fr);background:#46200f;padding:4px 4px calc(4px + env(safe-area-inset-bottom,0px))}',
      '.wz-dock button{display:flex;flex-direction:column;align-items:center;gap:1px;padding:5px 0;border:0;background:transparent;color:#f3e2bd;font:inherit;font-size:11.5px}',
      '.wz-dock button i{font-style:normal;width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:6px;background:#8e2a1a;color:#ffe9c0;font-size:15px;font-weight:900;box-shadow:inset 0 0 0 2px #c9673f}',
      '.wz-note{font-size:12.5px;color:#6a4a2a;line-height:1.6;margin:4px 0 8px}',
      '.wz-mar{display:flex;align-items:center;gap:8px;padding:6px 8px;margin:4px 0;border-radius:8px;background:#efe2c4;font-size:12.5px}.wz-mar b{color:#8e2a1a}',
      '.wzp{font-family:"Songti SC","STSong","Noto Serif SC",serif;color:#3a2716}',
      '.wzp h4{margin:14px 0 6px;font-size:15px;letter-spacing:2px;color:#5a1a10;border-left:4px solid #b23a2a;padding-left:8px}',
      '.wzp .wz-u{display:flex;align-items:center;gap:10px;padding:9px 10px;margin:6px 0;border-radius:10px;background:#fbf4e3;box-shadow:inset 0 0 0 1px #e3cf9f}',
      '.wz-u .wz-g{width:36px;height:36px;flex:0 0 36px;border-radius:6px;background:#8e2a1a;color:#ffe9c0;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:900;box-shadow:inset 0 0 0 2px #c9673f}',
      '.wz-u .wz-m{flex:1;min-width:0}.wz-u .wz-m b{font-size:14.5px}.wz-u .wz-m em{display:block;font-style:normal;font-size:11.5px;color:#7a5a3a}',
      '.wz-step{display:flex;align-items:center;gap:4px}.wz-step button{width:30px;height:30px;border-radius:7px;border:1px solid #c9ad78;background:#efe2c4;font:inherit;font-weight:900;color:#4a2c14}',
      '.wz-step input{width:52px;height:30px;text-align:center;border-radius:7px;border:1px solid #c9ad78;background:#fff;font:inherit;font-weight:700;color:#3a2716}',
      '.wz-rows{display:flex;gap:3px;margin-top:4px}.wz-rows button{padding:2px 7px;border-radius:5px;border:1px solid #c9ad78;background:#f6ecd3;font:inherit;font-size:11.5px;color:#6a4a2a}.wz-rows button.on{background:#8e2a1a;color:#fff;border-color:#8e2a1a}',
      '.wz-kv{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0}.wz-kv div{padding:7px 8px;border-radius:8px;background:#fbf4e3;box-shadow:inset 0 0 0 1px #e3cf9f}.wz-kv em{display:block;font-style:normal;font-size:11px;color:#7a5a3a}.wz-kv b{font-size:15px}',
      '.wz-rep{display:flex;align-items:center;gap:8px;padding:8px 10px;margin:5px 0;border-radius:10px;background:#fbf4e3;box-shadow:inset 0 0 0 1px #e3cf9f;width:100%;border:0;font:inherit;text-align:left;color:inherit}',
      '.wz-rep .wz-m{flex:1;min-width:0}.wz-rep b{font-size:13.5px}.wz-rep em{display:block;font-style:normal;font-size:11.5px;color:#7a5a3a}',
      '.wz-win{background:#b23a2a}.wz-lose{background:#6a6a6a}',
      '.wz-rd{display:grid;grid-template-columns:42px 1fr 1fr;gap:6px;align-items:center;font-size:12px;margin:4px 0}.wz-rd .wz-bar{height:8px}.wz-rd .d i{background:linear-gradient(90deg,#3d6b8a,#5a8aa8)}',
      '.wz-rk{display:flex;align-items:center;gap:10px;padding:8px 10px;margin:5px 0;border-radius:10px;background:#fbf4e3;box-shadow:inset 0 0 0 1px #e3cf9f}.wz-rk.me{box-shadow:inset 0 0 0 2px #b23a2a}',
      '.wz-rk .n{width:22px;text-align:center;font-weight:900;color:#8e2a1a}.wz-rk .wz-m{flex:1}.wz-rk em{font-style:normal;font-size:11.5px;color:#7a5a3a;display:block}',
      '.wzp .wz-food{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed #dcc69c}.wzp .wz-food span{flex:1}.wzp .wz-food em{font-style:normal;font-size:11.5px;color:#7a5a3a}',
      '.wzp p{line-height:1.7;font-size:13.5px;margin:6px 0}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------------- 数据 ---------------- */
  function loadMap() { return MAP ? Promise.resolve(MAP) : fetch('/warmap.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (m) { MAP = m; MAP.byId = {}; m.towns.forEach(function (t) { MAP.byId[t.id] = t; }); return m; }); }
  function load() { return UI.api('/api/war').then(function (d) { ST = d; return d; }); }
  function act(body) { return UI.api('/api/war', body, 'POST').then(function (d) { ST = d; if (d.msg) UI.toast(d.msg); return d; }); }
  function colorOf(sid) {
    if (!sid) return null;
    if (ST && ST.me && sid === ST.me.side) return MINE;
    var h = 0; for (var i = 0; i < sid.length; i++) h = (h * 31 + sid.charCodeAt(i)) >>> 0;
    return PAL[h % PAL.length];
  }
  function sealOf(name) { return esc(String(name || '寨').replace(/ 一队$/, '').slice(0, 1)); }
  function left(ms) { if (ms <= 0) return '马上'; var m = Math.ceil(ms / 60000); return m >= 1440 ? Math.floor(m / 1440) + ' 天 ' + Math.floor(m % 1440 / 60) + ' 时' : m >= 60 ? Math.floor(m / 60) + ' 时 ' + (m % 60) + ' 分' : m + ' 分'; }
  function tsum(o) { return KINDS.reduce(function (s, k) { return s + Math.round((o && o[k]) || 0); }, 0); }
  function troopsTxt(o) { return KINDS.filter(function (k) { return Math.round((o && o[k]) || 0) > 0; }).map(function (k) { return GLYPH[k] + ' ' + Math.round(o[k]); }).join(' · ') || '无'; }
  function uname(k) { return ((ST && ST.units) || {})[k] ? ST.units[k].name : k; }

  /* ---------------- 3D 大地图 ---------------- */
  function build3d(host) {
    var T = window.THREE; if (!T) return null;
    var canvas = document.createElement('canvas'); host.insertBefore(canvas, host.firstChild);
    var R;
    try { R = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); } catch (e) { return null; }
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    var scene = new T.Scene(), cam = new T.PerspectiveCamera(38, 1, 1, 2000);
    scene.add(new T.HemisphereLight(0xfff6e0, 0xa08a62, 1.15));
    var sun = new T.DirectionalLight(0xffffff, 0.75); sun.position.set(-120, 260, 140); scene.add(sun);
    var cx = MAP.w / 2, cz = MAP.h / 2;
    var g = { T: T, R: R, scene: scene, cam: cam, canvas: canvas, host: host, regions: {}, castles: {}, flags: {}, mats: {}, geos: [], dirty: true, raf: 0, marks: null };
    // 底：宣纸色大地
    var ground = new T.Mesh(new T.PlaneGeometry(MAP.w + 160, MAP.h + 160), new T.MeshLambertMaterial({ color: 0xd8c59c }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.05, cz); scene.add(ground); g.geos.push(ground.geometry);
    // 各块区域：挤出一点厚度，像沙盘
    MAP.towns.forEach(function (t, i) {
      var sh = new T.Shape(); t.poly.forEach(function (p, k) { if (k) sh.lineTo(p[0], -p[1]); else sh.moveTo(p[0], -p[1]); });
      var geo = new T.ExtrudeGeometry(sh, { depth: 0.8 + t.w * 0.25, bevelEnabled: false });
      var mat = new T.MeshLambertMaterial({ color: 0xdccaa0 });
      var m = new T.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.userData.id = t.id; scene.add(m);
      g.regions[t.id] = m; g.geos.push(geo);
      // 区域边线（细）
      var pts = t.poly.map(function (p) { return new T.Vector3(p[0], 0.85 + t.w * 0.25 + 0.02, p[1]); }); pts.push(pts[0].clone());
      var lg = new T.BufferGeometry().setFromPoints(pts); g.geos.push(lg);
      scene.add(new T.Line(lg, new T.LineBasicMaterial({ color: 0x8a6a40, transparent: true, opacity: 0.55 })));
    });
    // 县界：粗一点的墨线（用窄条面片画）
    var inkMat = new T.MeshBasicMaterial({ color: 0x4a2a14 });
    MAP.counties.forEach(function (c) {
      var r = c.ring, pos = [], W = 0.45;
      for (var i = 0; i < r.length; i++) {
        var a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * W, ny = dx / L * W, y = 1.7;
        pos.push(a[0] - nx, y, a[1] - ny, a[0] + nx, y, a[1] + ny, b[0] + nx, y, b[1] + ny, a[0] - nx, y, a[1] - ny, b[0] + nx, y, b[1] + ny, b[0] - nx, y, b[1] - ny);
      }
      var bg = new T.BufferGeometry(); bg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.geos.push(bg);
      var mesh = new T.Mesh(bg, inkMat); mesh.material.side = T.DoubleSide; scene.add(mesh);
    });
    // 小城池：方城墙 + 四角楼 + 城楼（歇山顶）+ 旗杆（旗子按归属上色）
    var wallG = new T.BoxGeometry(1, 1, 1), roofG = new T.ConeGeometry(0.75, 0.55, 4), poleG = new T.CylinderGeometry(0.04, 0.04, 1, 5), flagG = new T.PlaneGeometry(1, 0.62);
    g.geos.push(wallG, roofG, poleG, flagG);
    var stone = new T.MeshLambertMaterial({ color: 0xc2b08e }), brick = new T.MeshLambertMaterial({ color: 0xa8432a }), tile = new T.MeshLambertMaterial({ color: 0x4e5664 }), wood = new T.MeshLambertMaterial({ color: 0x5a3a1e });
    MAP.towns.forEach(function (t) {
      var s = 1.4 + t.w * 0.75, grp = new T.Group(), top = 0.85 + t.w * 0.25;
      var box = function (w, h, d, x, y, z, mat) { var m = new T.Mesh(wallG, mat); m.scale.set(w, h, d); m.position.set(x, y + h / 2, z); grp.add(m); return m; };
      var hw = s, th = 0.32 * s, wt = 0.22 * s;
      box(2 * hw, th, wt, 0, 0, -hw, stone); box(2 * hw, th, wt, 0, 0, hw, stone); box(wt, th, 2 * hw, -hw, 0, 0, stone); box(wt, th, 2 * hw, hw, 0, 0, stone);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) { box(wt * 1.8, th * 1.5, wt * 1.8, q[0] * hw, 0, q[1] * hw, stone); });
      // 城楼
      box(hw * 0.9, th * 1.1, hw * 0.55, 0, th, hw, brick);
      var rf = new T.Mesh(roofG, tile); rf.scale.set(hw * 0.85, hw * 0.6, hw * 0.55); rf.rotation.y = Math.PI / 4; rf.position.set(0, th * 2.1 + hw * 0.16, hw); grp.add(rf);
      // 城里的主楼
      box(hw * 0.8, th * 1.6, hw * 0.8, 0, 0, -hw * 0.15, brick);
      var rf2 = new T.Mesh(roofG, tile); rf2.scale.set(hw * 0.95, hw * 0.75, hw * 0.95); rf2.rotation.y = Math.PI / 4; rf2.position.set(0, th * 1.6 + hw * 0.2, -hw * 0.15); grp.add(rf2);
      // 旗
      var pole = new T.Mesh(poleG, wood); pole.scale.set(s, s * 1.6, s); pole.position.set(hw * 0.7, s * 0.8, -hw * 0.7); grp.add(pole);
      var flag = new T.Mesh(flagG, new T.MeshLambertMaterial({ color: 0xc8b48a, side: T.DoubleSide })); flag.scale.set(s * 0.9, s * 0.9, 1); flag.position.set(hw * 0.7 + s * 0.45, s * 1.35, -hw * 0.7); grp.add(flag);
      grp.position.set(t.at[0], top, t.at[1]); grp.userData.id = t.id;
      scene.add(grp); g.castles[t.id] = grp; g.flags[t.id] = flag;
    });
    // 选中的城：一圈朱砂描边（贴在区域上面）
    g.selLine = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0xc8261a })); scene.add(g.selLine);
    g.marchGrp = new T.Group(); scene.add(g.marchGrp);
    // 镜头：默认对着淅川（家乡），能拖、能捏合缩放
    if (!CAM) { var home = MAP.byId.xc || MAP.towns[0]; CAM = { x: home.at[0] - 10, z: home.at[1] - 4, d: 120 }; }
    function size() { var w = host.clientWidth || 1, h = host.clientHeight || 1; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); g.dirty = true; }
    g.size = size; size();
    function place() {
      CAM.x = Math.max(-20, Math.min(MAP.w + 20, CAM.x)); CAM.z = Math.max(-20, Math.min(MAP.h + 20, CAM.z)); CAM.d = Math.max(28, Math.min(380, CAM.d));
      cam.position.set(CAM.x, CAM.d * 0.82, CAM.z + CAM.d * 0.62); cam.lookAt(CAM.x, 0, CAM.z);
    }
    g.place = place;
    function frame() {
      g.raf = 0;
      if (!g.dirty) return;
      g.dirty = false; place(); R.render(scene, cam); labels();
    }
    g.redraw = function () { g.dirty = true; if (!g.raf) g.raf = requestAnimationFrame(frame); };
    // 城名：HTML 叠在上面，按分量先摆，挤在一起的小城先不写
    var lb = host.querySelector('.wz-lb'), spans = {};
    MAP.towns.slice().sort(function (a, b) { return b.w - a.w; }).forEach(function (t) { var sp = document.createElement('span'); sp.className = 'w' + t.w; sp.textContent = t.name; lb.appendChild(sp); spans[t.id] = sp; });
    var v = new T.Vector3();
    function labels() {
      var w = host.clientWidth, h = host.clientHeight, taken = [];
      MAP.towns.slice().sort(function (a, b) { return (b.id === SEL) - (a.id === SEL) || b.w - a.w; }).forEach(function (t) {
        var sp = spans[t.id], grp = g.castles[t.id];
        v.set(grp.position.x, grp.position.y + 1.2 + t.w, grp.position.z).project(cam);
        var x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h, bw = t.name.length * 13 + 10;
        var hit = v.z > 1 || x < -40 || x > w + 40 || y < -20 || y > h + 30 || taken.some(function (r) { return Math.abs(r[0] - x) < (r[2] + bw) / 2 && Math.abs(r[1] - y) < 16; });
        if (hit && t.id !== SEL) { sp.style.display = 'none'; return; }
        taken.push([x, y, bw]); sp.style.display = ''; sp.style.left = x + 'px'; sp.style.top = y + 'px';
      });
    }
    g.spans = spans;
    // 手势：单指拖动平移、双指捏合 / 滚轮缩放、点一下选城
    var pts = {}, start = null, pinch = null, ray = new T.Raycaster(), ndc = new T.Vector2();
    function pick(cxp, cyp) {
      var rc = canvas.getBoundingClientRect(); ndc.set((cxp - rc.left) / rc.width * 2 - 1, -((cyp - rc.top) / rc.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      var hit = ray.intersectObjects(Object.keys(g.castles).map(function (k) { return g.castles[k]; }), true)[0] || ray.intersectObjects(Object.keys(g.regions).map(function (k) { return g.regions[k]; }), false)[0];
      if (!hit) return null;
      var o = hit.object; while (o && !o.userData.id) o = o.parent; return o ? o.userData.id : null;
    }
    canvas.addEventListener('pointerdown', function (e) { canvas.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY }; var ids = Object.keys(pts); if (ids.length === 1) start = { x: e.clientX, y: e.clientY, cx: CAM.x, cz: CAM.z, moved: false }; else { start = null; var a = pts[ids[0]], b = pts[ids[1]]; pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), cd: CAM.d }; } });
    canvas.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return; pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length >= 2 && pinch) { var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y); CAM.d = pinch.cd * pinch.d0 / Math.max(10, d); g.redraw(); return; }
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y; if (Math.abs(dx) + Math.abs(dy) > 6) start.moved = true;
      var k = CAM.d / (host.clientHeight || 400) * 1.15; CAM.x = start.cx - dx * k; CAM.z = start.cz - dy * k * 1.3; g.redraw();
    });
    function up(e) {
      if (start && !start.moved && Object.keys(pts).length === 1) { var id = pick(e.clientX, e.clientY); select(id); }
      delete pts[e.pointerId]; if (Object.keys(pts).length < 2) pinch = null; if (!Object.keys(pts).length) start = null;
    }
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', function (e) { delete pts[e.pointerId]; pinch = null; start = null; });
    canvas.addEventListener('wheel', function (e) { e.preventDefault(); CAM.d *= e.deltaY > 0 ? 1.12 : 0.89; g.redraw(); }, { passive: false });
    g.onResize = function () { size(); g.redraw(); };
    window.addEventListener('resize', g.onResize);
    return g;
  }
  function paint() {
    if (!G || !ST) return;
    var T = G.T;
    MAP.towns.forEach(function (t, i) {
      var s = ST.towns[t.id] || {}, m = G.regions[t.id], c = colorOf(s.owner);
      var base = new T.Color(c || NPC[t.prov] || '#dccaa0');
      if (!c) base.offsetHSL(0, 0, ((i * 37) % 7 - 3) * 0.012);   // 山寨地：同一省一个色，深浅略有不同
      else base.lerp(new T.Color('#efe2c4'), 0.35);
      m.material.color.copy(base);
      m.position.y = t.id === SEL ? 0.6 : 0;
      G.castles[t.id].position.y = 0.85 + t.w * 0.25 + (t.id === SEL ? 0.6 : 0);
      G.flags[t.id].material.color.set(c || '#c8b48a');
      var sp = G.spans[t.id]; if (sp) { sp.className = 'w' + t.w + (s.owner && ST.me && s.owner === ST.me.side ? ' wz-me' : '') + (t.id === SEL ? ' wz-sel' : ''); }
    });
    // 选中描边
    if (SEL && MAP.byId[SEL]) {
      var t = MAP.byId[SEL], y = 0.85 + t.w * 0.25 + 0.65, ps = t.poly.map(function (p) { return new T.Vector3(p[0], y, p[1]); }); ps.push(ps[0].clone());
      G.selLine.geometry.dispose(); G.selLine.geometry = new T.BufferGeometry().setFromPoints(ps); G.selLine.visible = true;
    } else G.selLine.visible = false;
    marches();
    G.redraw();
  }
  // 我的行军：从出发城到目标城一条朱砂虚线，线上一个小旗按时间往前走
  function marches() {
    var T = G.T, grp = G.marchGrp;
    while (grp.children.length) { var c = grp.children.pop(); if (c.geometry) c.geometry.dispose(); }
    var list = (ST.me && ST.me.march) || [];
    list.forEach(function (m) {
      var to = MAP.byId[m.to]; if (!to) return;
      var from = m.from ? MAP.byId[m.from] : null;
      if (!from) {   // 从离目标最近的自家城出发；一座都没有就从远处来
        var mine = Object.keys(ST.towns).filter(function (k) { return ST.towns[k].owner === ST.me.side && k !== m.to; }).map(function (k) { return MAP.byId[k]; });
        mine.sort(function (a, b) { return Math.hypot(a.at[0] - to.at[0], a.at[1] - to.at[1]) - Math.hypot(b.at[0] - to.at[0], b.at[1] - to.at[1]); });
        from = mine[0] || { at: [to.at[0] - 18, to.at[1] + 14], w: 1 };
      }
      var a = new T.Vector3(from.at[0], 3, from.at[1]), b = new T.Vector3(to.at[0], 3, to.at[1]), mid = a.clone().lerp(b, 0.5); mid.y = 3 + a.distanceTo(b) * 0.25;
      var curve = new T.QuadraticBezierCurve3(a, mid, b), geo = new T.BufferGeometry().setFromPoints(curve.getPoints(40));
      var line = new T.Line(geo, new T.LineDashedMaterial({ color: m.kind === 'attack' ? 0xb8261a : 0x2a5a7a, dashSize: 1.6, gapSize: 1 })); line.computeLineDistances(); grp.add(line);
      var p = Math.max(0, Math.min(1, (Date.now() - m.start) / Math.max(1, m.arrive - m.start)));
      var tok = new T.Mesh(new T.ConeGeometry(0.9, 2.2, 6), new T.MeshLambertMaterial({ color: m.kind === 'attack' ? 0xb8261a : 0x2a5a7a }));
      tok.position.copy(curve.getPoint(p)); tok.position.y += 1; grp.add(tok);
    });
  }
  function destroy() {
    if (TICK) { clearInterval(TICK); TICK = 0; }
    if (!G) return;
    if (G.raf) cancelAnimationFrame(G.raf);
    window.removeEventListener('resize', G.onResize);
    G.scene.traverse(function (o) { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.dispose(); }); } });
    G.geos.forEach(function (x) { x.dispose(); });
    G.marchGrp.children.forEach(function (c) { if (c.geometry) c.geometry.dispose(); });
    try { G.R.dispose(); G.R.forceContextLoss && G.R.forceContextLoss(); } catch (e) {}
    G = null;
  }

  /* ---------------- 主页面 ---------------- */
  function open() {
    css();
    Promise.all([loadMap(), load()]).then(home).catch(err);
  }
  function home() {
    destroy();
    var s = ST.season || {}, leftMs = s.end - Date.now();
    var html = '<div class="wz"><div class="wz-top"><div class="wz-s"><b>烽火 · 第 ' + (s.no || 1) + ' 季</b><em>' + (ST.live ? '还剩 ' + left(leftMs) + ' · 周日 21 点收兵' : '已收兵，下周一 0 点开新一季') + '</em></div>'
      + '<div class="wz-pool"><em>奖池</em><b>' + fmt(ST.pool) + '</b></div></div>'
      + '<div class="wz-map" id="wzMap"><div class="wz-lb"></div><div class="wz-legend" id="wzLeg"></div><div class="wz-zoom"><button id="wzIn">＋</button><button id="wzOut">－</button><button id="wzHome" aria-label="回到淅川">⌂</button></div></div>'
      + '<div class="wz-card" id="wzCard"></div>'
      + '<div class="wz-dock"><button data-wz="camp"><i>营</i>兵营</button><button data-wz="rep"><i>报</i>战报</button><button data-wz="rank"><i>榜</i>排行</button><button data-wz="rule"><i>规</i>规则</button></div></div>';
    UI.page(html, { title: '商会战争', game: true, onLeave: destroy });
    var host = $('wzMap');
    G = build3d(host);
    if (!G) host.insertAdjacentHTML('beforeend', '<p class="wz-note" style="padding:20px">这台手机画不了 3D 地图，可以点下面的兵营、战报、排行</p>');
    legend(); card(); paint();
    $('wzIn').onclick = function () { if (G) { CAM.d *= 0.75; G.redraw(); } };
    $('wzOut').onclick = function () { if (G) { CAM.d *= 1.33; G.redraw(); } };
    $('wzHome').onclick = function () { if (!G) return; var mine = ST.me ? Object.keys(ST.towns).filter(function (k) { return ST.towns[k].owner === ST.me.side; }) : []; var t = MAP.byId[mine[0]] || MAP.byId.xc; CAM.x = t.at[0]; CAM.z = t.at[1]; CAM.d = 120; G.redraw(); };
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
      + (me.rollToday ? '' : '<button class="wz-btn" style="width:100%;height:42px;border:0;border-radius:8px;font:inherit;font-weight:900" id="wzRoll">点卯（出勤 +1，带兵上限 +' + R.capPerDay + '）</button>')
      + '<h4>营中</h4><p class="wz-note">' + troopsTxt(me.camp) + (me.train && me.train.length ? '<br>训练中：' + me.train.map(function (x) { return GLYPH[x.k] + ' ' + x.n + '（' + left(x.ready - Date.now()) + '）'; }).join('，') : '') + '</p>'
      + '<h4>募兵</h4><p class="wz-note">每天前 ' + R.recruitCheap + ' 个原价，再多贵一半；练 2 小时。募兵费六成进奖池。</p>';
    KINDS.forEach(function (k) {
      html += '<div class="wz-u"><span class="wz-g">' + GLYPH[k] + '</span><span class="wz-m"><b>' + U[k].name + '</b><em>' + U[k].cost + ' 金币 · ' + HINT[k] + '</em></span>'
        + '<span class="wz-step"><button data-dn="' + k + '">−</button><input id="wzN_' + k + '" type="number" inputmode="numeric" min="0" value="0"><button data-up="' + k + '">＋</button></span></div>';
    });
    html += '<button class="wz-btn" style="width:100%;height:42px;border:0;border-radius:8px;font:inherit;font-weight:900;margin-top:4px" id="wzRec">募兵</button>';
    html += '<h4>军粮</h4><p class="wz-note">粮仓 <b>' + fmt(me.food) + '</b>，每天吃 ' + fmt(me.eat) + '（每个兵 ' + R.eat + '）。仓库里吃的都能运，按行情折成粮；断粮一天跑三成兵。</p>';
    var fi = ST.foodItems || [];
    html += fi.length ? fi.map(function (x) { return '<div class="wz-food"><span>' + esc(x.name) + '<em> · 有 ' + x.n + ' · 1 份 = ' + x.per + ' 粮</em></span><span class="wz-step" style="flex:0 0 auto"><input id="wzF_' + x.k + '" type="number" inputmode="numeric" min="0" max="' + x.n + '" value="0"><button data-all="' + x.k + '" data-n="' + x.n + '">全</button></span></div>'; }).join('')
      + '<button class="wz-btn2" style="width:100%;height:40px;border:0;border-radius:8px;font:inherit;font-weight:900;margin-top:8px" id="wzFood">运粮</button>'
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
      html += '<button class="wz-btn" style="width:100%;height:44px;border:0;border-radius:8px;font:inherit;font-weight:900;font-size:16px;letter-spacing:3px" id="wzGo">' + (op === 'attack' ? '出征' : '派去驻守') + '</button>';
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
          return '<div class="wz-rd"><b>第' + (i + 1) + '合</b><div><em style="font-size:11px">攻 ' + x.a + '（-' + x.la + '）</em><div class="wz-bar"><i style="width:' + Math.round(100 * x.a / Math.max(1, a0)) + '%"></i></div></div>'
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
