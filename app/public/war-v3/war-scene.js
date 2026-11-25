/* 荆紫关 V3 · 商会战争 3D 战场地图与地块营建引擎
 * 直接复用 V2 town3d.js 成熟的真实路网与地块变形管线：
 *   - prepRoads() + buildWarp()：网格顶点自动贴合最近路边，地块/田野/道路严丝合缝
 *   - buildRoads()：共用路面高度场 roadH、防折角 offsetLine、路口自动裁切、断头/丁字路圆滑补缝
 *   - buildTerrain() + buildWater() + buildBoats() + buildWalkers() + updateSmoke()
 *   - 贴合地块的战场建筑：三大战区 4×4 三进帅府主城 (commandCitadel)、2×2 桥头雄关 (passGate)
 *   - 全图 4,600+ 可选可建地块：点击任意地块高亮四边形边界，支持实时建造/升级/拆除 军营寨堡、哨塔、要塞、粮仓、铁坊、商铺、合院、良田
 */
(function () {
  'use strict';
  if (!window.THREE || !window.WAR_DATA || !window.WAR_BASE_MAP) return;

  var T = window.THREE;
  var D = window.WAR_DATA;
  var M = window.WAR_MODELS;
  var BASE = window.WAR_BASE_MAP;
  var PARCEL_STYLE = window.JZGParcelStyle;
  var PROPS = window.WAR_SETTLEMENT_PROPS;
  var BLD = window.WAR_BUILDING_ASSETS;
  var DECORATIVE_LOTS = new Set(BASE.npcPlots.map(function (plot) { return plot.pid; }));
  var STREET_PROPS = ['cloth_stall', 'dry_stone_edge', 'village_well'];
  var VILLAGE_PROPS = ['village_well', 'wood_stack', 'dry_stone_edge'];
  var BUILDING_LOTS = new Map(BASE.playerPlots.map(function (plot) { return [plot.pid, plot]; }));
  var PARCEL_DISTRICTS = new Map(BASE.playerPlots.concat(BASE.npcPlots, BASE.presetPlots).map(function (plot) {
    return [plot.pid, plot.district];
  }));
  var PLAYER_BUILDINGS = new Map();
  var SAVE_KEY = 'jzg-war-v3:buildings:map-' + BASE.source.mapVersion;

  /* ---------------- 配色 ---------------- */
  var P = {
    loess: 0xd9c9a2, loessSide: 0xb9a57d, verge: 0xcdc49c, postRoad: 0xc2aa80, postRoadDark: 0xb7a27c,
    grass: 0xcdd6a0, grassDeep: 0xb5c287, field: 0xc3cf8e, furrow: 0xa6b46e, soil: 0xb9946a, soilDark: 0x9c7a52,
    slab: 0xa9a08c, slab2: 0x9a917c, slab3: 0xb6ad98, lane: 0xc4bba7, curb: 0x857b66,
    stone: 0xbab2a0, stoneDark: 0x8d8573,
    water: 0x6fb0b0, bed: 0x4f7f7c, sand: 0xe6d6ad,
    wall: 0xf3ecdc, wallWarm: 0xeadcc0, plaster: 0xe6dccb, brick: 0x8f9295, brickDark: 0x73777b,
    tile: 0x5c6770, tileDark: 0x434d56, ridge: 0x2f373f,
    wood: 0x8a5a3b, woodDark: 0x5c3c26, woodLight: 0xb48a5e,
    red: 0xb5432c, redDark: 0x8f3322, gold: 0xd9a944, straw: 0xd8be74,
    glazeG: 0x3f8466, glazeY: 0xd1a23e, glazeB: 0x3d6f8f,
    leaf: 0x6f9a57, leaf2: 0x87ad62, leaf3: 0x5d8a4e, pine: 0x4f7a55,
    trunk: 0x7a5a3e, hill: 0xa9b787, hill2: 0x93a676, hill3: 0x7f9468, rock: 0xa49d8c,
    iron: 0x464d54, fire: 0xf26b29,
    cloth: [0xc95a46, 0xd39a3a, 0x5f8f6a, 0x4f7aa0, 0xb56582]
  };
  var LOOKS = [null, { wall: 0xf4efe4, roof: 0x3f474f }, { wall: 0xb98a5a, roof: 0x8e3b2c }, { wall: 0x9a9da0, roof: 0x3a4046 }];
  var SHOPC = {
    home: { wall: P.wall, roof: P.tile }, courtyard: { wall: P.wall, roof: P.tile },
    shop: { wall: 0xeedbb0, roof: P.tile, flag: 0xd39a3a },
    camp: { wall: 0xe7d9be, roof: P.tileDark, flag: 0xb83728 },
    watchtower: { wall: P.brick, roof: P.tileDark, flag: 0xb83728 },
    fort: { wall: P.brick, roof: P.tileDark, flag: 0x2a669e },
    granary: { wall: 0xeadcc0, roof: P.tile, flag: 0xbf841d },
    workshop: { wall: 0xc79a6e, roof: 0x4f4a45, flag: 0x8a6a3a }
  };
  function lookOf(c) {
    var base = SHOPC[c.shop] || SHOPC.shop || SHOPC.home, lk = LOOKS[c.look || 0];
    return lk ? { wall: lk.wall, roof: lk.roof, flag: base.flag } : base;
  }

  function tint(color, k) {
    var r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
    return (Math.max(0, Math.min(255, Math.round(r * k))) << 16) |
      (Math.max(0, Math.min(255, Math.round(g * k))) << 8) |
      Math.max(0, Math.min(255, Math.round(b * k)));
  }

  /* ---------------- 合并几何体（顶点色，沿用 town3d.js Packed Batch） ---------------- */
  function Packed(Type) { this.Type = Type; this.array = new Type(4096); this.length = 0; }
  Packed.prototype.reserve = function (n) {
    if (n > this.array.length) { var a = new this.Type(Math.max(n, this.array.length * 2)); a.set(this.array); this.array = a; }
  };
  Packed.prototype.push = function () {
    this.reserve(this.length + arguments.length);
    for (var i = 0; i < arguments.length; i++) this.array[this.length++] = arguments[i];
  };
  function Batch() { this.p = new Packed(Float32Array); this.n = new Packed(Int8Array); this.c = new Packed(Uint8Array); }
  var _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3(), _col = new T.Color(), _nm = new T.Matrix3();
  var _c1 = new T.Color(), _c2 = new T.Color();
  function lerpHex(a, b, u) { return _c1.setHex(a).lerp(_c2.setHex(b), u).getHex(); }

  Batch.prototype.add = function (geo, m, color) {
    var g = geo.index ? (geo._ni || (geo._ni = geo.toNonIndexed())) : geo;
    var pos = g.attributes.position, nor = g.attributes.normal;
    var colors = color == null ? g.attributes.color.array : null;
    _nm.getNormalMatrix(m);
    _col.setHex(color);
    var e = m.elements, k = _nm.elements, pa = pos.array, na = nor.array;
    var o = this.p.length, end = o + pos.count * 3;
    this.p.reserve(end); this.n.reserve(end); this.c.reserve(end);
    this.p.length = this.n.length = this.c.length = end;
    var P0 = this.p.array, N0 = this.n.array, C0 = this.c.array;
    var cr = Math.round(_col.r * 255), cg = Math.round(_col.g * 255), cb = Math.round(_col.b * 255);
    for (var i = 0, j = 0; i < pos.count; i++, j += 3) {
      var x = pa[j], y = pa[j + 1], z = pa[j + 2], w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      P0[o + j] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      P0[o + j + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      P0[o + j + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      var nx = na[j], ny = na[j + 1], nz = na[j + 2];
      var qx = k[0] * nx + k[3] * ny + k[6] * nz, qy = k[1] * nx + k[4] * ny + k[7] * nz, qz = k[2] * nx + k[5] * ny + k[8] * nz;
      var l = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1;
      N0[o + j] = Math.round(qx / l * 127); N0[o + j + 1] = Math.round(qy / l * 127); N0[o + j + 2] = Math.round(qz / l * 127);
      C0[o + j] = colors ? Math.round(colors[j] * 255) : cr;
      C0[o + j + 1] = colors ? Math.round(colors[j + 1] * 255) : cg;
      C0[o + j + 2] = colors ? Math.round(colors[j + 2] * 255) : cb;
    }
  };
  Batch.prototype.tri = function (a, b, c, color) {
    var ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
    var nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux, l = Math.hypot(nx, ny, nz) || 1;
    nx = Math.round(nx / l * 127); ny = Math.round(ny / l * 127); nz = Math.round(nz / l * 127);
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    if (Array.isArray(color)) {
      for (var hex of color) {
        _col.setHex(hex);
        this.c.push(Math.round(_col.r * 255), Math.round(_col.g * 255), Math.round(_col.b * 255));
      }
    } else {
      _col.setHex(color);
      var cr = Math.round(_col.r * 255), cg = Math.round(_col.g * 255), cb = Math.round(_col.b * 255);
      this.c.push(cr, cg, cb, cr, cg, cb, cr, cg, cb);
    }
  };
  Batch.prototype.mesh = function (mat) {
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.p.array.slice(0, this.p.length), 3));
    g.setAttribute('normal', new T.BufferAttribute(this.n.array.slice(0, this.n.length), 3, true));
    g.setAttribute('color', new T.BufferAttribute(this.c.array.slice(0, this.c.length), 3, true));
    g.computeBoundingSphere();
    var me = new T.Mesh(g, mat);
    me.castShadow = true; me.receiveShadow = true;
    return me;
  };

  function spatialMesh(mesh, size) {
    var g = mesh.geometry, pos = g.attributes.position.array, bins = {}, keys = [], i;
    for (i = 0; i < pos.length; i += 9) {
      var key = Math.floor((pos[i] + pos[i + 3] + pos[i + 6]) / (3 * size)) + ',' + Math.floor((pos[i + 2] + pos[i + 5] + pos[i + 8]) / (3 * size));
      if (!bins[key]) { bins[key] = []; keys.push(key); }
      bins[key].push(i / 3);
    }
    var group = new T.Group();
    keys.forEach(function (key) {
      var starts = bins[key], part = new T.BufferGeometry();
      Object.keys(g.attributes).forEach(function (name) {
        var attr = g.attributes[name], n = attr.itemSize, data = new attr.array.constructor(starts.length * 3 * n), offset = 0;
        starts.forEach(function (start) { data.set(attr.array.subarray(start * n, (start + 3) * n), offset); offset += 3 * n; });
        part.setAttribute(name, new T.BufferAttribute(data, n, attr.normalized));
      });
      part.computeBoundingSphere();
      var child = new T.Mesh(part, mesh.material);
      child.castShadow = mesh.castShadow; child.receiveShadow = mesh.receiveShadow;
      group.add(child);
    });
    g.dispose();
    return group;
  }

  function mat(frame, lx, ly, lz, lr, sx, sy, sz) {
    var m = new T.Matrix4();
    if (frame) {
      m.makeRotationY(frame.r || 0);
      m.setPosition(frame.x, frame.y || 0, frame.z);
      if (frame.sx || frame.sz) m.multiply(new T.Matrix4().makeScale(frame.sx || 1, 1, frame.sz || 1));
    }
    _e.set(0, lr || 0, 0);
    _q.setFromEuler(_e);
    _v.set(lx || 0, ly || 0, lz || 0);
    _s.set(sx || 1, sy || 1, sz || 1);
    _m.compose(_v, _q, _s);
    return m.multiply(_m);
  }

  var GEO = {};
  function geoBox() { return GEO.box || (GEO.box = new T.BoxGeometry(1, 1, 1)); }
  function geoCyl(n) { var k = 'cyl' + n; return GEO[k] || (GEO[k] = new T.CylinderGeometry(0.5, 0.5, 1, n)); }
  function geoCone(n) { var k = 'cone' + n; return GEO[k] || (GEO[k] = new T.ConeGeometry(0.5, 1, n)); }
  function geoSph(n) { var k = 'sph' + n; return GEO[k] || (GEO[k] = new T.IcosahedronGeometry(0.5, n)); }

  function box(B, f, x, y, z, w, h, d, color, r) { B.add(geoBox(), mat(f, x, y + h / 2, z, r, w, h, d), color); }
  function cyl(B, f, x, y, z, rad, h, color, n) { B.add(geoCyl(n || 8), mat(f, x, y + h / 2, z, 0, rad * 2, h, rad * 2), color); }
  function cone(B, f, x, y, z, rad, h, color, n) { B.add(geoCone(n || 7), mat(f, x, y + h / 2, z, 0, rad * 2, h, rad * 2), color); }
  function ball(B, f, x, y, z, rad, color, sy) { B.add(geoSph(0), mat(f, x, y, z, 0, rad * 2, rad * 2 * (sy || 1), rad * 2), color); }

  var ROOFS = {};
  function roofGeo(w, d, rise, lift) {
    var k = [w.toFixed(2), d.toFixed(2), rise.toFixed(2), lift.toFixed(2)].join(',');
    if (ROOFS[k]) return ROOFS[k];
    var s = new T.Shape(), hw = w / 2, t = 0.05, N = 8, i, x, y;
    function top(xv) { var u = Math.abs(xv) / hw; return rise * (1 - Math.pow(u, 1.25)) + lift * Math.pow(u, 6); }
    s.moveTo(-hw, top(-hw));
    for (i = 1; i <= N * 2; i++) { x = -hw + (i / (N * 2)) * w; s.lineTo(x, top(x)); }
    for (i = N * 2; i >= 0; i--) { x = -hw + (i / (N * 2)) * w; y = top(x) - t; s.lineTo(x, y); }
    var g = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, steps: 1 });
    g.translate(0, 0, -d / 2);
    g.computeVertexNormals();
    ROOFS[k] = g;
    return g;
  }
  function roof(B, f, x, y, z, w, d, rise, color, lift) {
    var lf = lift == null ? rise * 0.35 : lift;
    B.add(roofGeo(d, w, rise, lf), mat(f, x, y, z, Math.PI / 2), color);
    var rc = tint(color, 0.62), eh = Math.min(0.1, w * 0.14);
    box(B, f, x, y + rise - 0.02, z, w * 0.98, 0.045, 0.05, rc);
    box(B, f, x - w * 0.49, y + rise - 0.02, z, 0.045, eh, 0.06, rc);
    box(B, f, x + w * 0.49, y + rise - 0.02, z, 0.045, eh, 0.06, rc);
    if (lf > 0.04 && w > 0.5) [-1, 1].forEach(function (sx) {
      [-1, 1].forEach(function (sz) {
        box(B, f, x + sx * (w * 0.5 + 0.015), y + lf - 0.045, z + sz * (d * 0.5 + 0.015), 0.05, 0.022, 0.05, rc, sx * sz * 0.785);
      });
    });
  }
  function horseWall(B, f, x, z, d, h, steps) {
    steps = steps || 2;
    box(B, f, x, 0, z, 0.045, h, d + 0.04, P.plaster);
    for (var k = 0; k < steps; k++) {
      var dd = (d + 0.04) * (1 - k * 0.32), top = h + 0.07 * (k + 1);
      box(B, f, x, h + 0.07 * k, z, 0.045, 0.07, dd, P.plaster);
      box(B, f, x, top, z, 0.07, 0.025, dd + 0.02, P.tileDark);
      [-1, 1].forEach(function (e) { box(B, f, x, top + 0.012, z + e * (dd / 2 + 0.01), 0.07, 0.03, 0.04, P.ridge); });
    }
  }
  function sub(f, lx, lz, k) {
    var ca = Math.cos(f.r), sa = Math.sin(f.r);
    return { x: f.x + ca * lx + sa * lz, y: f.y, z: f.z - sa * lx + ca * lz, r: f.r, sx: k || 1, sz: k || 1 };
  }

  /* ================================================================
   * 构建与 V2 town3d.js 一致的世界网格与地块数据结构
   * ================================================================ */
  var W = BASE.w, H = BASE.h;
  var VZ = 1.0;
  var bridgeKeys = new Set((BASE.bridgeCells || []).map(function (cell) { return cell[1] * W + cell[0]; }));

  var CELLS = new Array(W * H);
  var PARCEL_CELLS = {};
  var PARCEL_BOXES = {};
  var LM_BY_CH = {};
  var LM_MAP = {};

  BASE.landmarks.forEach(function (lm) {
    LM_MAP[lm.id] = lm;
    var ch = BASE.map[lm.y][lm.x];
    LM_BY_CH[ch] = lm;
  });

  // Road labels only query cell centres within 2.6 cells of a named segment.
  const roadNames = new Array(W * H);
  const nameDistances = new Float64Array(W * H).fill(2.6 ** 2);
  for (const road of BASE.roads) {
    if (!road.name) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i];
      const dx = bx - ax, dy = by - ay, length2 = dx*dx + dy*dy || 1;
      const left = Math.max(0, Math.ceil(Math.min(ax, bx) - 3.1));
      const right = Math.min(W - 1, Math.floor(Math.max(ax, bx) + 2.1));
      const top = Math.max(0, Math.ceil(Math.min(ay, by) - 3.1));
      const bottom = Math.min(H - 1, Math.floor(Math.max(ay, by) + 2.1));
      for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const vx = x + 0.5 - ax, vy = y + 0.5 - ay;
        const u = Math.max(0, Math.min(1, (vx*dx + vy*dy) / length2));
        const distance = (vx-u*dx)**2 + (vy-u*dy)**2, key = y*W+x;
        if (distance < nameDistances[key]) {
          nameDistances[key] = distance;
          roadNames[key] = road.name;
        }
      }
    }
  }
  function nearRoadNameAt(x, y) {
    var ch = BASE.map[y][x];
    if (ch === '=' || ch === 'G') return y <= 22 ? '北街' : (y <= 36 ? '中街' : '南街');
    return roadNames[y*W+x] || (ch === 'H' ? '石桥' : (ch === '+' ? '官道' : (ch === '-' ? '乡道' : '')));
  }

  function frontRoadAt(x, y) {
    var best = '';
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      var nx = x + d[0], ny = y + d[1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
      var ch = BASE.map[ny][nx];
      if ('=+-#G'.indexOf(ch) >= 0) best = nearRoadNameAt(nx, ny) || best;
    });
    return best;
  }

  function terrainOfChar(x, y) {
    var ch = BASE.map[y][x];
    if (ch === '^') return 'hill';
    if (ch === 'M') return 'mountain';
    if (ch === '.') return Object.hasOwn(BASE.fronts || {}, BASE.part[y * W + x]) ? 'lot' : 'field';
    if ('=+-#G'.indexOf(ch) >= 0) return 'road';
    if (ch === 'H' || bridgeKeys.has(y * W + x)) return 'bridge';
    if (ch === '~') return 'water';
    if (ch === ',') return 'bank';
    if (ch === 'D') return 'dock';
    if (ch === 'e') return 'far';
    if (LM_BY_CH[ch]) return 'landmark';
    return 'far';
  }

  function placeOnParcel(pid, buildId, factionId, name, npc, label, neighborhood) {
    var cells = PARCEL_CELLS[pid];
    if (!cells || !cells.length) return;
    var faction = D.FACTIONS[factionId];
    cells.forEach(function (index) {
      var c = CELLS[index];
      c.owner = faction ? faction.id : null;
      c.ownerFg = faction ? faction.css : '#888888';
      c.faction = faction ? faction.id : 'chushui';
      c.kind = buildId ? 'shop' : null;
      c.shop = c.kind === 'shop' ? buildId : null;
      c.title = name || '';
      if (neighborhood) c.neighborhood = neighborhood;
      c.npc = npc;
      c.buildLabel = label;
    });
  }

  function playerBuildAllowed(pid, id) {
    var lot = BUILDING_LOTS.get(pid);
    var item = D.BUILD_BY_ID[id];
    return !!(lot && D.BUILD_CATALOG.includes(item) && (!item.cityOnly || lot.city));
  }

  function plotBuilding(c) {
    if (c.owner) return c;
    var shop = BASE.streetBuildings?.[c.pid];
    return shop ? { ...c, shop: shop, npc: true } : null;
  }

  // 初始化所有格子的地形与地块关系
  (function initCells() {
    var part = BASE.part || [];
    for (var i = 0; i < part.length; i++) {
      var k = part[i];
      if (k >= 0) (PARCEL_CELLS[k] || (PARCEL_CELLS[k] = [])).push(i);
    }
    Object.keys(PARCEL_CELLS).forEach(function (pid) {
      var list = PARCEL_CELLS[pid];
      var x0 = W, y0 = H, x1 = -1, y1 = -1;
      list.forEach(function (idx) {
        var cx = idx % W, cy = Math.floor(idx / W);
        x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      });
      PARCEL_BOXES[pid] = { ax: x0, ay: y0, pw: x1 - x0 + 1, ph: y1 - y0 + 1, n: list.length };
    });

    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var idx = y * W + x;
        var ch = BASE.map[y][x];
        var t = terrainOfChar(x, y);
        var pid = part[idx] >= 0 ? part[idx] : -1;
        var boxInfo = pid >= 0 ? PARCEL_BOXES[pid] : null;
        CELLS[idx] = {
          x: x, y: y,
          terrain: t,
          road: (t === 'road' || t === 'bridge') ? nearRoadNameAt(x, y) : '',
          front: (t === 'lot' || t === 'field' || t === 'hill') ? frontRoadAt(x, y) : '',
          landmark: t === 'landmark' ? LM_BY_CH[ch].id : null,
          pid: pid,
          ax: boxInfo ? boxInfo.ax : x,
          ay: boxInfo ? boxInfo.ay : y,
          pw: boxInfo ? boxInfo.pw : 1,
          ph: boxInfo ? boxInfo.ph : 1,
          n: boxInfo ? boxInfo.n : 1,
          anchor: pid >= 0 ? (idx === pid) : true,
          area: boxInfo ? boxInfo.n : 1,
          district: PARCEL_DISTRICTS.get(pid),
          buildable: BUILDING_LOTS.has(pid),
          citySite: !!BUILDING_LOTS.get(pid)?.city,
          neighborhood: BUILDING_LOTS.get(pid)?.neighborhood || '',
          npc: false,
          owner: null,
          ownerName: '',
          ownerFg: '#888888',
          faction: 'neutral',
          kind: null,
          shop: null,
          title: '',
          crop: null
        };
      }
    }

    BASE.presetPlots.concat(BASE.npcPlots).forEach(function (plot) {
      placeOnParcel(plot.pid, plot.shop, plot.faction, plot.name, true, !!(plot.name && BASE.presetPlots.includes(plot)), plot.neighborhood);
    });
    try {
      var saved = JSON.parse(window.localStorage.getItem(SAVE_KEY));
      Object.entries(saved || {}).forEach(function ([key, record]) {
        var pid = Number(key);
        if (!Array.isArray(record) || !playerBuildAllowed(pid, record[0]) || !Object.hasOwn(D.FACTIONS, record[1])) return;
        PLAYER_BUILDINGS.set(pid, record);
        placeOnParcel(pid, record[0], record[1], D.BUILD_BY_ID[record[0]].name, false, true);
      });
    } catch (error) { /* Private browsing or an obsolete save can fall back to the preset map. */ }
  })();

  /* ---------------- 核心应用与场景状态 ---------------- */
  async function createApp(opts) {
    var canvas = opts.canvas;
    var mobile = Boolean(window.matchMedia?.('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
    var viewer = new URLSearchParams(location.search).get('mode') === 'viewer';
    async function yieldBuild(message) {
      if (S.failed) throw new Error('WebGL 上下文已丢失');
      opts.onProgress?.(message);
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
    }
    var labelLayer = opts.labelLayer;
    var onSelectParcel = opts.onSelectParcel || function () {};
    var onSelectLandmark = opts.onSelectLandmark || function () {};
    var appliedSites = '';
    var ownSitePids = new Set();
    var landmarkLabels = {};
    var routeLayer = new T.Group();
    var marchPins = [];

    var S = {
      W: W, H: H, me: 'player',
      renderer: null, scene: null, cam: null, mapRoot: new T.Group(), viewerRoot: new T.Group(),
      staticGroup: null, landmarkGroup: new T.Group(), plotGroup: null, pbrGroup: new T.Group(),
      pbrReady: false, pbrTemplates: {}, pbrPools: {}, pbrScatter: null,
      water: null, boats: [], walkers: null, birds: null, glow: null,
      winGlow: null, smoke: null, sel: null,
      labels: [], labelBox: labelLayer, homeLabels: [],
      winLights: [], chimneys: [], lamps: [], staticSmoke: [],
      target: new T.Vector3(0, 0, 0), dist: 24, yaw: 0.25, pitch: 0.84,
      vw: 1, vh: 1, dirty: true, failed: false, built: false, mode: 'map',
      selX: -1, selY: -1, chunks: {}, net: null, WARP: null, GY: {}, Tw: undefined,
      viewerAssetId: 'pbr_gate', viewerFactionId: 'qinchuan', viewerLod: 0, viewerWire: false, viewerCombat: true
    };

    function cell(x, y) {
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      return CELLS[y * W + x];
    }
    function terr(x, y) { var c = cell(x, y); return c ? c.terrain : ''; }
    function isRoad(x, y) { return terr(x, y) === 'road'; }
    function hash(x, y) { var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
    function cellX(x) { return x - W / 2 + 0.5; }
    function cellZ(y) { return y - H / 2 + 0.5; }
    function wx(cx) { return cx - W / 2; }
    function wz(cy) { return cy - H / 2; }

    function terrainWin() {
      if (S.Tw !== undefined) return S.Tw;
      var G = window.JZG_TERRAIN;
      if (!G) return (S.Tw = null);
      var gc = G.pad, gr = G.pad;
      var PV = Math.max(0, Math.min(36, gc, gr, G.cols - gc - W, G.rows - gr - H));
      var cols = W + 2 * PV, rows = H + 2 * PV, C1 = cols + 1, GC1 = G.cols + 1;
      var d = new Float32Array(C1 * (rows + 1));
      for (var r = 0; r <= rows; r++) for (var c = 0; c <= cols; c++) {
        d[r * C1 + c] = G.data[(r + gr - PV) * GC1 + (c + gc - PV)];
      }
      return (S.Tw = { cols: cols, rows: rows, pad: PV, cellM: G.cellM, base: G.base, data: d });
    }
    function demCell(x, y) {
      var T0 = terrainWin();
      if (!T0) return null;
      var C1 = T0.cols + 1, P0 = T0.pad, sum = 0;
      for (var a = 0; a < 2; a++) for (var b = 0; b < 2; b++) sum += T0.data[(y + P0 + b) * C1 + (x + P0 + a)];
      return (sum / 4 - T0.base) / T0.cellM * VZ;
    }
    function hillH(x, y) {
      var t = terr(x, y);
      if (t !== 'hill' && t !== 'mountain') return 0;
      var d = demCell(x, y);
      if (d != null) return Math.max(0.12, Math.min(t === 'hill' ? 1.2 : 6, d));
      return 0.2;
    }
    function landH(x, y) {
      var d = demCell(x, y);
      if (d == null) return 0.03;
      var h = Math.max(0, d) * 1.35;
      return Math.max(0.03, Math.round(h / 0.07) * 0.07);
    }
    function groundY(x, y) {
      var k = x + ',' + y;
      if (S.GY[k] != null) return S.GY[k];
      var t = terr(x, y), h;
      if (t === 'mountain') h = hillH(x, y);
      else if (t === 'water') h = -0.2;
      else if (t === 'bridge') {
        var m = 0.06;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
          var tt = terr(x + d[0], y + d[1]);
          if (tt && tt !== 'water' && tt !== 'bridge') m = Math.max(m, landH(x + d[0], y + d[1]));
        });
        h = m;
      } else if (t === 'bank' || t === 'dock') h = Math.max(-0.05, landH(x, y) - 0.05);
      else h = Math.min(t === 'hill' ? 2.2 : 1.4, landH(x, y));
      S.GY[k] = h;
      return h;
    }

    var ROADRANK = { '北街': 4, '中街': 4, '南街': 4, '330省道': 3, '白寺路': 3, '001乡道': 3, '白浪路': 2 };
    function faceOf(x, y, w, h) {
      w = w || 1; h = h || 1;
      var best = null, bestR = -1;
      function test(cx, cy, r) {
        var c = cell(cx, cy);
        if (!c || c.terrain !== 'road') return;
        var rank = ROADRANK[c.road] || 1;
        if (rank > bestR) { bestR = rank; best = r; }
      }
      for (var i = 0; i < h; i++) { test(x + w, y + i, Math.PI / 2); test(x - 1, y + i, -Math.PI / 2); }
      for (i = 0; i < w; i++) { test(x + i, y + h, 0); test(x + i, y - 1, Math.PI); }
      return best == null ? 0 : best;
    }

    /* ================================================================
     * 路网预处理（完全复用 V2 prepRoads：去回头点、断路合并、平顺圆弧）
     * ================================================================ */
    var ROADW = { old: 0.55, main: 0.62, vmain: 0.48, lane: 0.30, track: 0.23 };
    function segNear(px, py, a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
      var u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L));
      return [a[0] + dx * u, a[1] + dy * u];
    }
    var NC = 2, NR = 6.5;
    function gridOf(pts) {
      var g = pts._g;
      if (g && g.n === pts.length) return g;
      g = { n: pts.length, m: {} };
      for (var i = 1; i < pts.length; i++) {
        var a = pts[i - 1], b = pts[i];
        var x0 = Math.floor((Math.min(a[0], b[0]) - NR) / NC), x1 = Math.floor((Math.max(a[0], b[0]) + NR) / NC);
        var y0 = Math.floor((Math.min(a[1], b[1]) - NR) / NC), y1 = Math.floor((Math.max(a[1], b[1]) + NR) / NC);
        for (var gx = x0; gx <= x1; gx++) for (var gy = y0; gy <= y1; gy++) {
          var k = gx * 4096 + gy; (g.m[k] || (g.m[k] = [])).push(i);
        }
      }
      Object.defineProperty(pts, '_g', { value: g, configurable: true, writable: true, enumerable: false });
      return g;
    }
    function nearestOn(pts, px, py) {
      var best = null, bd = 1e9, bi = 1;
      var list = pts.length > 8 ? gridOf(pts).m[Math.floor(px / NC) * 4096 + Math.floor(py / NC)] : null;
      if (pts.length > 8 && !list) return { p: [px, py], d: 1e9, t: [1, 0] };
      if (list) for (var j = 0; j < list.length; j++) {
        var ii = list[j], qq = segNear(px, py, pts[ii - 1], pts[ii]), dd = Math.hypot(qq[0] - px, qq[1] - py);
        if (dd < bd) { bd = dd; best = qq; bi = ii; }
      }
      else for (var i = 1; i < pts.length; i++) {
        var q = segNear(px, py, pts[i - 1], pts[i]), d = Math.hypot(q[0] - px, q[1] - py);
        if (d < bd) { bd = d; best = q; bi = i; }
      }
      if (list && bd > NR) return { p: [px, py], d: 1e9, t: [1, 0] };
      var a = pts[bi - 1] || pts[0], b = pts[bi] || pts[0], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { p: best, d: bd, t: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
    }
    function dehairpin(pts) {
      pts = pts.slice();
      for (var again = true; again && pts.length > 2;) {
        again = false;
        for (var i = 1; i < pts.length - 1; i++) {
          var a = pts[i - 1], b = pts[i], c = pts[i + 1];
          var ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
          var nu = Math.hypot(ux, uy), nv = Math.hypot(vx, vy);
          if (nu < 0.05 || nv < 0.05 || (ux * vx + uy * vy) / (nu * nv) < Math.cos(100 * Math.PI / 180)) {
            pts.splice(i, 1); again = true; break;
          }
        }
      }
      return pts;
    }
    function smoothLine(pts) {
      if (pts.length < 3) return pts;
      var d = [];
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.2));
        for (var k = 0; k < n; k++) d.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
      d.push(pts[pts.length - 1].slice());
      for (var it = 0; it < 42; it++) {
        var nd = [d[0]];
        for (i = 1; i < d.length - 1; i++) nd.push([d[i][0] * 0.5 + (d[i - 1][0] + d[i + 1][0]) * 0.25, d[i][1] * 0.5 + (d[i - 1][1] + d[i + 1][1]) * 0.25]);
        nd.push(d[d.length - 1]);
        d = nd;
      }
      var out = [d[0]];
      for (i = 1; i < d.length - 1; i++) if (Math.hypot(d[i][0] - out[out.length - 1][0], d[i][1] - out[out.length - 1][1]) >= 0.25) out.push(d[i]);
      out.push(d[d.length - 1]);
      return out;
    }
    function roadOverlapJoin(a, b, width) {
      var end = a[a.length - 1], prev = a[a.length - 2], start = b[0], next = b[1];
      var ux = end[0] - prev[0], uy = end[1] - prev[1], vx = next[0] - start[0], vy = next[1] - start[1];
      var lenA = Math.hypot(ux, uy), lenB = Math.hypot(vx, vy);
      if (lenA < 0.05 || lenB < 0.05) return null;
      ux /= lenA; uy /= lenA; vx /= lenB; vy /= lenB;
      if (ux * vx + uy * vy < Math.cos(Math.PI / 10)) return null;
      var normalizer = Math.hypot(ux + vx, uy + vy), tx = (ux + vx) / normalizer, ty = (uy + vy) / normalizer;
      var dx = start[0] - end[0], dy = start[1] - end[1], along = dx * tx + dy * ty;
      if (along >= -0.035 || along <= -Math.min(lenA, lenB) * 0.65 || Math.abs(dx * ty - dy * tx) > width * 0.45) return null;
      var seam = [(end[0] + start[0]) / 2 + (ux - vx) * along / 4, (end[1] + start[1]) / 2 + (uy - vy) * along / 4];
      if (!dryRoadJoin(end, seam) || !dryRoadJoin(seam, start)) return null;
      return seam;
    }
    function trimTerminalHook(points) {
      if (points.length < 3) return points;
      var [a, b, c] = points.slice(-3);
      var dx = c[0] - b[0], dz = c[1] - b[1], hook = Math.hypot(dx, dz);
      var ux = b[0] - a[0], uz = b[1] - a[1], incoming = Math.hypot(ux, uz);
      return hook < 0.14 && incoming > 0.35 && dx * ux + dz * uz < hook * incoming * 0.45
        ? points.slice(0, -1) : points;
    }
    function prepRoads() {
      if (S.net) return S.net;
      var src = BASE.roads || [];
      var roads = src.map(function (rd) { return { kind: rd.kind, name: rd.name || '', w: ROADW[rd.kind] || 0.44, pts: rd.pts.map(function (p) { return [p[0], p[1]]; }) }; });
      for (var merged = true; merged;) {
        merged = false;
        for (var a = 0; a < roads.length && !merged; a++) for (var b2 = a + 1; b2 < roads.length && !merged; b2++) {
          var A = roads[a], Bq = roads[b2];
          if (A.kind !== Bq.kind || (A.name && Bq.name && A.name !== Bq.name)) continue;
          var ea = [A.pts[0], A.pts[A.pts.length - 1]], eb = [Bq.pts[0], Bq.pts[Bq.pts.length - 1]];
          for (var u = 0; u < 2 && !merged; u++) for (var v = 0; v < 2 && !merged; v++) {
            if (Math.hypot(ea[u][0] - eb[v][0], ea[u][1] - eb[v][1]) > 1.35 || !dryRoadJoin(ea[u], eb[v])) continue;
            var pa = u === 1 ? A.pts : A.pts.slice().reverse(), pb = v === 0 ? Bq.pts : Bq.pts.slice().reverse();
            // Trim overlapping ends before smoothing, including surveyed unnamed fragments.
            var seam = roadOverlapJoin(pa, pb, A.w);
            if (!seam) {
              var cleanA = trimTerminalHook(pa), reversed = pb.slice().reverse(), cleanB = trimTerminalHook(reversed);
              if (cleanA !== pa || cleanB !== reversed) {
                cleanB.reverse();
                seam = roadOverlapJoin(cleanA, cleanB, A.w);
                if (seam) { pa = cleanA; pb = cleanB; }
              }
            }
            if (!seam && A.name !== Bq.name) continue;
            var pA1 = pa[pa.length - 2], pA2 = pa[pa.length - 1], pB1 = pb[0], pB2 = pb[1];
            var ux = pA2[0] - pA1[0], uy = pA2[1] - pA1[1], vx = pB2[0] - pB1[0], vy = pB2[1] - pB1[1];
            var cs = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
            if (cs < Math.cos(70 * Math.PI / 180)) continue;
            A.pts = seam ? pa.slice(0, -1).concat([seam], pb.slice(1)) : pa.concat(pb);
            if (!A.name) A.name = Bq.name;
            roads.splice(b2, 1);
            merged = true;
          }
        }
      }
      roads.forEach(function (rd) {
        rd.pts = smoothLine(dehairpin(rd.pts));
        var b = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
        rd.pts.forEach(function (p) { b.left = Math.min(b.left, p[0]); b.right = Math.max(b.right, p[0]); b.top = Math.min(b.top, p[1]); b.bottom = Math.max(b.bottom, p[1]); });
        rd.bounds = b;
      });
      return (S.net = roads);
    }

    function nearestRoad(px, py, skip) {
      var best = null, roads = S.net || [];
      for (var k = 0; k < roads.length; k++) {
        if (k === skip) continue;
        var rd = roads[k], b = rd.bounds;
        if (best && (px < b.left - best.d || px > b.right + best.d || py < b.top - best.d || py > b.bottom + best.d)) continue;
        var n = nearestOn(rd.pts, px, py);
        if (!best || n.d < best.d) best = { d: n.d, p: n.p, t: n.t, rd: rd, k: k };
      }
      return best;
    }
    function roadGap(p, limit = 9) {
      var g = limit, roads = S.net || [];
      for (var k = 0; k < roads.length; k++) {
        var rd = roads[k], b = rd.bounds, margin = Math.min(2, rd.w / 2 + Math.max(0, g));
        if (p[0] < b.left - margin || p[0] > b.right + margin || p[1] < b.top - margin || p[1] > b.bottom + margin) continue;
        var n = nearestOn(rd.pts, p[0], p[1]);
        g = Math.min(g, n.d - rd.w / 2);
      }
      return g;
    }

    /* ================================================================
     * 土地沿路变形（buildWarp：格子自动贴合路边）
     * ================================================================ */
    function cornerFixed(i, j) {
      for (var a = -1; a <= 0; a++) for (var b = -1; b <= 0; b++) {
        var t = terr(i + a, j + b);
        if (!t || t === 'water' || t === 'bridge' || t === 'dock' || t === 'bank' || t === 'mountain' || t === 'far') return true;
      }
      return false;
    }
    function nearFeature(i, j) {
      for (var a = -2; a <= 1; a++) for (var b = -2; b <= 1; b++) {
        var t = terr(i + a, j + b);
        if (t === 'hill' || t === 'mountain' || t === 'landmark' || t === 'bank' || t === 'water') return true;
      }
      return false;
    }
    function buildWarp() {
      prepRoads();
      var C = W + 1, L = new Array(C * (H + 1)), O = new Array(C * (H + 1));
      for (var j = 0; j <= H; j++) for (var i = 0; i <= W; i++) {
        var k = j * C + i, x = i, y = j;
        O[k] = [i, j];
        // Round only bends of the natural bank. Quays, bridges and road ends
        // retain their surveyed corners and the water keeps its logical cells.
        var shore = [terr(i - 1, j - 1), terr(i, j - 1), terr(i, j), terr(i - 1, j)];
        var wetCount = shore.filter(function (t) { return t === 'water'; }).length;
        if ((wetCount === 1 || wetCount === 3) && shore.every(function (t) {
          return t && t !== 'dock' && t !== 'bridge' && t !== 'road' && t !== 'landmark' && t !== 'mountain';
        })) {
          var bend = shore.findIndex(function (t) { return (t === 'water') === (wetCount === 1); });
          x += bend === 0 || bend === 3 ? -0.24 : 0.24;
          y += bend < 2 ? -0.24 : 0.24;
        } else if (!cornerFixed(i, j)) {
          var n = nearestRoad(i, j);
          if (n && n.d < 0.95 && n.d > 1e-3) {
            var td = n.rd.w / 2 + 0.09, dx = (i - n.p[0]) / n.d, dy = (j - n.p[1]) / n.d;
            var nx = n.p[0] + dx * td, ny = n.p[1] + dy * td;
            var o = nearestRoad(nx, ny, n.k);
            if (!o || o.d > o.rd.w / 2 + 0.05) { x = nx; y = ny; }
          } else if ((!n || n.d > 2.3) && nearFeature(i, j)) {
            x = i + (hash(i * 1.3, j * 0.7) - 0.5) * 0.3;
            y = j + (hash(i * 0.9, j * 1.7) - 0.5) * 0.3;
          }
        }
        L[k] = [x, y];
      }
      // 单格会馆共用邻地的角点。沿可用陆地扩院，岸线和路肩限制外扩距离。
      for (const lm of BASE.landmarks.filter(site => site.kind === 'guild' && site.w === 1 && site.h === 1)) {
        for (const dx of [0, 1]) for (const dy of [0, 1]) {
          const x = lm.x + dx, y = lm.y + dy;
          const sx = dx * 2 - 1, sy = dy * 2 - 1;
          const fixed = type => ['water', 'bridge', 'dock', 'landmark'].includes(type);
          const px = x + (fixed(terr(lm.x + sx, lm.y)) ? 0 : sx * 0.32);
          const py = y + (fixed(terr(lm.x, lm.y + sy)) ? 0 : sy * 0.32);
          if (roadGap([px, py]) >= 0.075) L[y * C + x] = [px, py];
        }
      }
      function convex(q) {
        var sg = 0;
        for (var m = 0; m < 4; m++) {
          var a = q[m], b = q[(m + 1) % 4], c = q[(m + 2) % 4];
          var cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
          if (Math.abs(cr) < 0.06) return false;
          if (!sg) sg = cr > 0 ? 1 : -1; else if ((cr > 0 ? 1 : -1) !== sg) return false;
        }
        return true;
      }
      function area(q) { var s = 0; for (var m = 0; m < 4; m++) { var a = q[m], b = q[(m + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
      for (var pass = 0; pass < 12; pass++) {
        var bad = false;
        for (j = 0; j < H; j++) for (i = 0; i < W; i++) {
          var ks = [j * C + i, j * C + i + 1, (j + 1) * C + i + 1, (j + 1) * C + i];
          var q = ks.map(function (kk) { return L[kk]; });
          var ar = area(q), t = terr(i, j);
          if ((ar < 0.35 && t !== 'road') || ar < 0.12 || !convex(q)) {
            ks.forEach(function (kk) { if (L[kk][0] !== O[kk][0] || L[kk][1] !== O[kk][1]) { L[kk] = O[kk].slice(); bad = true; } });
          }
        }
        if (!bad) break;
      }
      S.WARP = { L: L, C: C };
    }
    function wc(i, j) {
      if (!S.WARP) return [i, j];
      i = Math.max(0, Math.min(W, i)); j = Math.max(0, Math.min(H, j));
      return S.WARP.L[j * S.WARP.C + i];
    }
    function wp(cx, cy) {
      if (!S.WARP) return [cx, cy];
      var i = Math.max(0, Math.min(W - 1, Math.floor(cx))), j = Math.max(0, Math.min(H - 1, Math.floor(cy)));
      var u = cx - i, v = cy - j;
      var a = wc(i, j), b = wc(i + 1, j), c = wc(i + 1, j + 1), d = wc(i, j + 1);
      return [
        a[0] * (1 - u) * (1 - v) + b[0] * u * (1 - v) + c[0] * u * v + d[0] * (1 - u) * v,
        a[1] * (1 - u) * (1 - v) + b[1] * u * (1 - v) + c[1] * u * v + d[1] * (1 - u) * v
      ];
    }
    function cc(x, y) { var p = wp(x + 0.5, y + 0.5); return [p[0] - W / 2, p[1] - H / 2]; }
    function cellQ(x, y) { return [wc(x, y), wc(x + 1, y), wc(x + 1, y + 1), wc(x, y + 1)]; }
    function insideConvexPolygon(px, py, q) {
      var sgn = 0;
      for (var m = 0; m < q.length; m++) {
        var a = q[m], b = q[(m + 1) % q.length], cr = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
        if (Math.abs(cr) > 1e-8) { if (sgn === 0) sgn = cr > 0 ? 1 : -1; else if ((cr > 0 ? 1 : -1) !== sgn) return false; }
      }
      return sgn !== 0;
    }
    function insetQ(q, edges, ins) {
      var cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      var out = q.map(function (p) { return [p[0], p[1]]; });
      for (var k = 0; k < 4; k++) {
        if (!edges[k]) continue;
        var a = q[k], b = q[(k + 1) % 4], ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1;
        var nx = -ey / L, ny = ex / L, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }
        out[k][0] += nx * ins; out[k][1] += ny * ins;
        out[(k + 1) % 4][0] += nx * ins; out[(k + 1) % 4][1] += ny * ins;
      }
      return out;
    }
    function quad(B, a, b, c, d, color) {
      var ny1 = (c[2] - b[2]) * (a[0] - b[0]) - (c[0] - b[0]) * (a[2] - b[2]);
      var ny2 = (d[2] - c[2]) * (a[0] - c[0]) - (d[0] - c[0]) * (a[2] - c[2]);
      if (Math.abs(ny1) <= 1e-7 && Math.abs(ny2) <= 1e-7) {
        B.tri(a, b, c, color); B.tri(a, c, d, color);
        return;
      }
      if (Math.abs(ny1) > 1e-7) { if (ny1 > 0) B.tri(a, b, c, color); else B.tri(a, c, b, color); }
      if (Math.abs(ny2) > 1e-7) { if (ny2 > 0) B.tri(a, c, d, color); else B.tri(a, d, c, color); }
    }
    function prism(B, q, y0, y1, color, sideColor, sides) {
      var P4 = q.map(function (p) { return [p[0] - W / 2, p[1] - H / 2]; });
      var cx = (P4[0][0] + P4[1][0] + P4[2][0] + P4[3][0]) / 4, cz = (P4[0][1] + P4[1][1] + P4[2][1] + P4[3][1]) / 4;
      quad(B, [P4[0][0], y1, P4[0][1]], [P4[1][0], y1, P4[1][1]], [P4[2][0], y1, P4[2][1]], [P4[3][0], y1, P4[3][1]], color);
      for (var k = 0; k < 4; k++) {
        if (sides != null && !(sides & (1 << k))) continue;
        var a = P4[k], b = P4[(k + 1) % 4];
        var mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz;
        var A1 = [a[0], y1, a[1]], A0 = [a[0], y0, a[1]], B0 = [b[0], y0, b[1]], B1 = [b[0], y1, b[1]];
        var ex = b[0] - a[0], ez = b[1] - a[1], hy = y1 - y0, nxo = -ez * hy, nzo = ex * hy, sideC = sideColor || color;
        if (nxo * mx + nzo * mz >= 0) { B.tri(A1, A0, B0, sideC); B.tri(A1, B0, B1, sideC); }
        else { B.tri(A1, B0, A0, sideC); B.tri(A1, B1, B0, sideC); }
      }
    }

    /* ================================================================
     * 静态地形、道路网络与跨江桥梁（100% 沿用 V2 town3d.js）
     * ================================================================ */
    function tree(B, x, y, z, s, kind) {
      if (kind === 'pine') {
        cyl(B, null, x, y, z, 0.04 * s, 0.25 * s, P.trunk, 5);
        cone(B, null, x, y + 0.18 * s, z, 0.26 * s, 0.42 * s, P.pine, 6);
        cone(B, null, x, y + 0.42 * s, z, 0.19 * s, 0.34 * s, P.leaf3, 6);
      } else if (kind === 'willow') {
        cyl(B, null, x, y, z, 0.05 * s, 0.4 * s, P.trunk, 5);
        ball(B, null, x, y + 0.55 * s, z, 0.3 * s, P.leaf2, 1.3);
        ball(B, null, x + 0.12 * s, y + 0.42 * s, z + 0.08 * s, 0.22 * s, P.leaf, 1.5);
      } else {
        cyl(B, null, x, y, z, 0.045 * s, 0.32 * s, P.trunk, 5);
        ball(B, null, x, y + 0.45 * s, z, 0.27 * s, P.leaf, 1);
        ball(B, null, x + 0.1 * s, y + 0.6 * s, z - 0.05 * s, 0.18 * s, P.leaf2, 1);
      }
    }
    function dock(B, X, Z, dir) {
      dir = dir || 1;
      if (window.JZGMapModels.place(B, 'Ferry_Pier_01', {
        x: X + dir * 0.67, y: -0.4, z: Z, r: dir * Math.PI / 2, sx: 0.78, sz: 1.54
      })) return;
      for (var i = 0; i < 5; i++) box(B, null, X + dir * (0.1 + i * 0.3), -0.06, Z, 0.27, 0.05, 0.5, i % 2 ? P.woodLight : 0xa47b52);
      for (i = 0; i < 4; i++) {
        cyl(B, null, X + dir * (0.25 + i * 0.4), -0.35, Z - 0.26, 0.035, 0.36, P.wood, 5);
        cyl(B, null, X + dir * (0.25 + i * 0.4), -0.35, Z + 0.26, 0.035, 0.36, P.wood, 5);
      }
    }
    function lantern(B, x, y, z) {
      var modeled = window.JZGMapModels.place(B, 'Street_Lamp_01', {
        x: x, y: y, z: z, r: 0, sx: 0.2, sz: 0.13
      });
      if (!modeled) {
        cyl(B, null, x, y, z, 0.025, 0.55, P.wood, 5);
        box(B, null, x, y + 0.5, z, 0.12, 0.03, 0.03, P.wood);
        ball(B, null, x + 0.05, y + 0.43, z, 0.055, P.red, 1.25);
      }
      S.lamps.push([x + 0.05, y + 0.43, z]);
    }
    // Use the same rim height on both sides of a cell or streamed band.
    var landCorners = new Map();
    function landCorner(x, y) {
      var key = y * (W + 1) + x;
      if (landCorners.has(key)) return landCorners.get(key);
      var total = 0, count = 0;
      for (var j = y - 1; j <= y; j++) for (var i = x - 1; i <= x; i++) {
        var t = terr(i, j);
        if (!t || t === 'mountain' || t === 'water' || t === 'bridge') continue;
        total += groundY(i, j);
        count++;
      }
      var height = count ? total / count : -0.3;
      landCorners.set(key, height);
      return height;
    }
    function surfaceHeight(x, z) {
      var i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j;
      return landCorner(i, j) * (1 - u) * (1 - v) + landCorner(i + 1, j) * u * (1 - v) +
        landCorner(i + 1, j + 1) * u * v + landCorner(i, j + 1) * (1 - u) * v;
    }
    function groundTone(t, x, y) {
      var meadow = 0.5 + 0.24 * Math.sin(x * 0.21 + y * 0.08) + 0.18 * Math.cos(y * 0.29 - x * 0.15) + (hash(x, y) - 0.5) * 0.12;
      if (t === 'lot' || t === 'field' || t === 'road' || t === 'landmark' ||
          (t === 'hill' && BASE.fronts?.[cell(x, y)?.pid] != null)) return PARCEL_STYLE.roadsideGround;
      return t === 'hill' || t === 'far' ? lerpHex(0x91ac7b, 0x739572, meadow)
        : t === 'bank' || t === 'dock' ? P.sand : lerpHex(0xb9c693, 0x93b588, meadow);
    }
    var shoulderMix = new Float32Array((W + 1) * (H + 1)).fill(-1);
    function shoulderTone(color, x, y, point) {
      var key = y * (W + 1) + x;
      var blend = shoulderMix[key];
      if (blend < 0) {
        var t = Math.max(0, Math.min(1, (1.26 - roadGap(point)) / 0.90));
        blend = shoulderMix[key] = t * t * (3 - 2 * t);
      }
      return lerpHex(color, PARCEL_STYLE.roadsideGround, blend);
    }
    function drawSettlementProp(B, c, ground) {
      var x = c.x, y = c.y;
      if (!PROPS || c.owner || c.buildable || (c.terrain !== 'lot' && c.terrain !== 'field') ||
          (x + y) % 2 || hash(x + 41, y - 17) < 0.25) return false;

      var neighbor = null;
      for (var dy = -2; dy <= 2 && !neighbor; dy++) {
        for (var dx = -2; dx <= 2 && !neighbor; dx++) {
          if (Math.abs(dx) + Math.abs(dy) > 2) continue;
          var other = cell(x + dx, y + dy);
          if (other && DECORATIVE_LOTS.has(other.pid)) neighbor = other;
        }
      }
      if (!neighbor) return false;

      var choices = neighbor.shop === 'streetfront' ? STREET_PROPS : VILLAGE_PROPS;
      var id = choices[Math.floor(hash(x - 15, y + 27) * choices.length)];
      var scale = 0.43 + hash(y + 9, x - 11) * 0.16;
      var clearance = PROPS.models[id].radius * scale + 0.07;
      var point = wp(x + 0.5, y + 0.5);
      var gap = roadGap(point);
      if (gap < clearance || gap > 1.48) return false;

      // Reject tight or warped cells before placing the model's full horizontal footprint.
      var corners = cellQ(x, y);
      for (var edge = 0; edge < corners.length; edge++) {
        var onEdge = segNear(point[0], point[1], corners[edge], corners[(edge + 1) % corners.length]);
        if (Math.hypot(point[0] - onEdge[0], point[1] - onEdge[1]) < clearance) return false;
      }
      var road = nearestRoad(point[0], point[1]);
      if (!road) return false;
      var rotation = Math.atan2(-road.t[1], road.t[0]);
      if ((road.p[0] - point[0]) * Math.sin(rotation) + (road.p[1] - point[1]) * Math.cos(rotation) < 0) {
        rotation += Math.PI;
      }
      var frame = { x: point[0] - W / 2, y: ground + 0.01, z: point[1] - H / 2, r: rotation };
      return PROPS.draw(id, {
        box: function (x, y, z, width, height, depth, color, angle) {
          box(B, frame, x * scale, y * scale, z * scale, width * scale, height * scale, depth * scale, color, angle);
        },
        cyl: function (x, y, z, radius, height, color, sides) {
          cyl(B, frame, x * scale, y * scale, z * scale, radius * scale, height * scale, color, sides);
        },
        roof: function (x, y, z, width, depth, rise, color, lift) {
          roof(B, frame, x * scale, y * scale, z * scale, width * scale, depth * scale, rise * scale, color, lift * scale);
        }
      });
    }
    function buildStatic(B, from, to, left, right) {
      var rightEnd = right == null ? W : right, x, y, t, c, X, Z, gy;
      left = left || 0;
      for (y = from; y < to; y++) for (x = left; x < rightEnd; x++) {
        t = terr(x, y); X = cellX(x); Z = cellZ(y);
        if (t === 'water' || t === 'bridge') { box(B, null, X, -0.6, Z, 1, 0.4, 1, P.bed); continue; }
        if (t === 'mountain' && terrainWin()) continue;
        var col = groundTone(t, x, y);
        var hillVerge = col !== PARCEL_STYLE.roadsideGround && (t === 'hill' || t === 'far');
        var colors = [];
        var corners = cellQ(x, y).map(function (p, k) {
          var sx = x + (k === 1 || k === 2 ? 1 : 0), sy = y + (k >= 2 ? 1 : 0);
          if (hillVerge) colors.push(shoulderTone(col, sx, sy, p));
          return [wx(p[0]), landCorner(sx, sy), wz(p[1])];
        });
        if (hillVerge) {
          B.tri(corners[0], corners[2], corners[1], [colors[0], colors[2], colors[1]]);
          B.tri(corners[0], corners[3], corners[2], [colors[0], colors[3], colors[2]]);
        } else quad(B, corners[0], corners[1], corners[2], corners[3], col);
        // Close the bank down to the riverbed. Inland neighbours already share an edge.
        var neighbors = [terr(x, y - 1), terr(x + 1, y), terr(x, y + 1), terr(x - 1, y)];
        for (var edge = 0; edge < 4; edge++) {
          var other = neighbors[edge];
          if (other && other !== 'water' && other !== 'bridge') continue;
          var a = corners[edge], b = corners[(edge + 1) % 4];
          quad(B, a, b, [b[0], -0.6, b[2]], [a[0], -0.6, a[2]], P.loessSide);
        }
      }
      for (y = from; y < to; y++) for (x = left; x < rightEnd; x++) {
        c = cell(x, y); t = c.terrain; X = cellX(x); Z = cellZ(y); gy = groundY(x, y);
        if (drawSettlementProp(B, c, gy)) continue;
        if (t === 'dock') dock(B, X, Z, terr(x - 1, y) === 'water' ? -1 : 1);
        else if (t === 'far') { if (hash(x, y) > 0.3) tree(B, X + (hash(y, x) - 0.5) * 0.5, 0.03, Z, 0.9 + hash(x, y + 3) * 0.4, 'pine'); }
        else if (t === 'bank') { if (hash(x, y) > 0.55) tree(B, X - 0.1, -0.05, Z + (hash(y, x) - 0.5) * 0.5, 0.8, 'willow'); }
        else if (t === 'hill' && !c.owner && !c.buildable && hash(x, y) > 0.72) tree(B, X + (hash(x + 1, y) - 0.5) * 0.4, gy, Z + (hash(x, y + 1) - 0.5) * 0.4, 0.75, 'pine');
        else if (t === 'field' && !c.owner && !c.buildable && hash(x, y) > 0.93 &&
          Math.sin(x * 0.23 + y * 0.17) + Math.cos(y * 0.27) > 0.9 && roadGap([x + 0.5, y + 0.5]) > 0.58) {
          tree(B, X, gy, Z, 0.52 + hash(y, x) * 0.42, 'round');
        }
      }
    }

    /* ---------------- 共用路面高度场 & 防折叠道路绘制 ---------------- */
    const RC = Object.create(null);
    function roadCellH(x, y) {
      var t = terr(x, y);
      if (!t) return null;
      if (t === 'water' || t === 'bridge') {
        var m = 0.06;
        for (var dx = -2; dx <= 2; dx++) for (var dy = -2; dy <= 2; dy++) {
          var tt = terr(x + dx, y + dy);
          if (tt && tt !== 'water' && tt !== 'bridge' && tt !== 'mountain') m = Math.max(m, groundY(x + dx, y + dy));
        }
        return m;
      }
      if (t === 'mountain') return Math.min(groundY(x, y), 1.4);
      return groundY(x, y);
    }
    function roadCorner(i, j) {
      var k = i + ',' + j;
      if (RC[k] != null) return RC[k];
      var m = -1e9;
      for (var a = -1; a <= 0; a++) for (var b = -1; b <= 0; b++) { var h = roadCellH(i + a, j + b); if (h != null) m = Math.max(m, h); }
      return (RC[k] = m > -1e8 ? m : 0.03);
    }
    function roadH(cx, cy) {
      var i = Math.floor(cx), j = Math.floor(cy), u = cx - i, v = cy - j;
      return roadCorner(i, j) * (1 - u) * (1 - v) + roadCorner(i + 1, j) * u * (1 - v) +
        roadCorner(i, j + 1) * (1 - u) * v + roadCorner(i + 1, j + 1) * u * v;
    }
    function baseH(cx, cy) { return roadLandHeightAt(cx, cy) ?? surfaceHeight(cx, cy); }
    function isWet(cx, cy) {
      var t = terr(Math.floor(cx), Math.floor(cy));
      return t === 'bridge' || t === 'water';
    }
    function dryRoadJoin(a, b) {
      var n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.15));
      for (var i = 0; i <= n; i++) {
        if (terr(Math.floor(a[0] + (b[0] - a[0]) * i / n), Math.floor(a[1] + (b[1] - a[1]) * i / n)) === 'water') return false;
      }
      return true;
    }
    function resample(pts, step) {
      var out = [];
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
        for (var k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
      out.push(pts[pts.length - 1]);
      return out.map(function (p, i) {
        var a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
        var dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
        return { x: p[0], y: p[1], h: roadH(p[0], p[1]), nx: -dy / L, ny: dx / L, wet: isWet(p[0], p[1]) };
      });
    }
    function roadLandHeightAt(x, y) {
      var fx = Math.floor(x), fy = Math.floor(y);
      for (var row = Math.max(0, fy - 1); row <= Math.min(H - 1, fy + 1); row++) {
        for (var col = Math.max(0, fx - 1); col <= Math.min(W - 1, fx + 1); col++) {
          var t = terr(col, row);
          if (t === 'water' || t === 'bridge' || t === 'mountain') continue;
          var q = cellQ(col, row);
          for (var k = 1; k <= 2; k++) {
            var a = q[0], b = q[k], c = q[k + 1];
            var bx = b[0] - a[0], by = b[1] - a[1], cx = c[0] - a[0], cy = c[1] - a[1];
            var dx = x - a[0], dy = y - a[1], det = bx * cy - by * cx;
            if (det < 1e-6) continue;
            var u = (dx * cy - dy * cx) / det, v = (bx * dy - by * dx) / det;
            if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue;
            var h = landCorner(col, row);
            var hb = landCorner(col + 1, row + k - 1), hc = landCorner(col + 2 - k, row + 1);
            return h + u * (hb - h) + v * (hc - h);
          }
        }
      }
      return null;
    }
    function rv(x, y, lift) {
      // The road height field is sampled on the grid, but land triangles use the warped corners.
      var grade = roadH(x, y), land = isWet(x, y) ? null : roadLandHeightAt(x, y);
      return [wx(x), Math.max(grade, land ?? grade) + lift, wz(y)];
    }
    function offsetLine(P2, o) {
      var out = [], last = null;
      for (var i = 0; i < P2.length; i++) {
        var p = P2[i], q = [p.x + p.nx * o, p.y + p.ny * o];
        if (last && i > 0) {
          var tx = P2[i].x - P2[i - 1].x, ty = P2[i].y - P2[i - 1].y;
          if ((q[0] - last[0]) * tx + (q[1] - last[1]) * ty <= 0) q = last;
        }
        out.push(q); last = q;
      }
      return out;
    }
    // 将最终路面多边形按原始地图格裁切，路宽和拐角都不能侵占水格。
    function roadSurface(B, points, lift, color) {
      var xs = points.map(function (p) { return p[0]; });
      var ys = points.map(function (p) { return p[1]; });
      function clip(poly, axis, bound, direction) {
        var result = [];
        for (var i = 0; i < poly.length; i++) {
          var a = poly[i], b = poly[(i + 1) % poly.length];
          var ai = (a[axis] - bound) * direction >= 0, bi = (b[axis] - bound) * direction >= 0;
          if (ai) result.push(a);
          if (ai !== bi) {
            var t = (bound - a[axis]) / (b[axis] - a[axis]);
            result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
          }
        }
        return result;
      }
      for (var y = Math.max(0, Math.floor(Math.min.apply(null, ys))); y < Math.min(H, Math.ceil(Math.max.apply(null, ys))); y++)
        for (var x = Math.max(0, Math.floor(Math.min.apply(null, xs))); x < Math.min(W, Math.ceil(Math.max.apply(null, xs))); x++) {
          if (terr(x, y) === 'water') continue;
          var poly = clip(clip(clip(clip(points, 0, x, 1), 0, x + 1, -1), 1, y, 1), 1, y + 1, -1);
          for (var i = 1; i < poly.length - 1; i++) {
            var a = rv(poly[0][0], poly[0][1], lift), b = rv(poly[i][0], poly[i][1], lift);
            var c = rv(poly[i + 1][0], poly[i + 1][1], lift);
            if ((b[2] - a[2]) * (c[0] - a[0]) >= (b[0] - a[0]) * (c[2] - a[2])) B.tri(a, b, c, color);
            else B.tri(a, c, b, color);
          }
        }
    }
    function strip(B, P2, w, lift, colorAt, off, bridge) {
      off = off || 0;
      var L1 = offsetLine(P2, off - w / 2), L2 = offsetLine(P2, off + w / 2);
      for (var i = 0; i < P2.length - 1; i++) {
        var a = P2[i], b = P2[i + 1], c = colorAt(i, a, b);
        if (c == null) continue;
        var polygon = [L1[i], L2[i], L2[i + 1], L1[i + 1]];
        if (bridge) quad(B, ...polygon.map(function (p, k) { return bridge(p[0], p[1], lift, i + (k >= 2 ? 1 : 0)); }), c);
        else roadSurface(B, polygon, lift, c);
      }
    }
    function skirt(B, P2, w, lift, color, skip) {
      [-w / 2, w / 2].forEach(function (o) {
        var OL = offsetLine(P2, o);
        var side = Math.sign(o);
        function toe(x, y, top, p) {
          var drop = Math.max(0, top - baseH(x, y)), width = Math.min(0.52, drop * 1.3);
          var px = x + p.nx * side * width, py = y + p.ny * side * width;
          if (!dryRoadJoin([x, y], [px, py])) { px = x; py = y; }
          return [wx(px), Math.min(top, baseH(px, py) - 0.012), wz(py)];
        }
        for (var i = 0; i < P2.length - 1; i++) {
          var a = P2[i], b = P2[i + 1];
          if (a.wet || b.wet || (skip && skip(i, o))) continue;
          var ax = OL[i][0], ay = OL[i][1], bx = OL[i + 1][0], by = OL[i + 1][1];
          if ((ax === bx && ay === by) || !dryRoadJoin([ax, ay], [bx, by])) continue;
          var A = rv(ax, ay, lift), Bt = rv(bx, by, lift), Ab = toe(ax, ay, A[1], a), Bb = toe(bx, by, Bt[1], b);
          if (A[1] - Ab[1] < 0.04 && Bt[1] - Bb[1] < 0.04) continue;
          var tx = Math.floor((Ab[0] + Bb[0]) / 2 + W / 2), ty = Math.floor((Ab[2] + Bb[2]) / 2 + H / 2);
          var shoulder = lerpHex(groundTone(terr(tx, ty), tx, ty), color, 0.18);
          quad(B, A, Bt, Bb, Ab, shoulder);
        }
      });
    }
    function pad(B, cx, cy, r, lift, color) {
      var n = 14;
      for (var i = 0; i < n; i++) {
        var a1 = i / n * Math.PI * 2, a2 = (i + 1) / n * Math.PI * 2;
        roadSurface(B, [[cx, cy], [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r], [cx + Math.cos(a2) * r, cy + Math.sin(a2) * r]], lift, color);
      }
    }
    function buildRoads(B) {
      var assets = window.JZGMapModels;
      var styles = {
        old: ['Road_Old_Straight', 'M_slate_plaza', 2.9],
        main: ['Road_Main_Straight', 'M_asphalt_road', 1.6],
        vmain: ['Road_Vmain_Straight', 'M_concrete_modern', 2.1],
        lane: ['Road_Lane_Straight', 'M_slate_plaza', 2.9],
        track: ['Road_Track_Straight', 'M_rammed_earth', 2.3],
        bridge: ['Bridge_Deck_01', 'M_slate_plaza', 2.9]
      };
      var surfaces = {};
      Object.keys(styles).forEach(function (kind) {
        var [id, name, repeats] = styles[kind];
        var material = assets.material(id, name);
        if (material) surfaces[kind] = { material: material, batch: new Batch(), repeats: repeats };
      });
      function paving(kind) {
        return { tri: function (a, b, c, color) {
          var surface = surfaces[kind];
          if (surface) surface.batch.tri(a, b, c, kind === 'vmain' ? 0xb8b8ae : 0xffffff);
          else B.tri(a, b, c, color);
        } };
      }
      var roads = prepRoads().map(function (r) { return { kind: r.kind, w: r.w, pts: r.pts.slice(), bounds: r.bounds }; });
      roads.forEach(function (rd, ri) {
        [true, false].forEach(function (start) {
          var k = start ? 0 : rd.pts.length - 1;
          var e = rd.pts[k], best = null;
          var inside = rd.pts[start ? 1 : k - 1];
          roads.forEach(function (o, oi) {
            if (oi === ri) return;
            var n = nearestOn(o.pts, e[0], e[1]);
            var streetGap = rd.w / 2 + o.w / 2 + 0.15;
            var along = n.p && (e[0] - inside[0]) * (n.p[0] - e[0]) + (e[1] - inside[1]) * (n.p[1] - e[1]);
            if (n.d < streetGap && along >= -0.17 * n.d * Math.hypot(e[0] - inside[0], e[1] - inside[1]) &&
                dryRoadJoin(e, n.p) && (!best || n.d < best.d)) best = n;
          });
          if (!best) return;
          if (best.d > 0.02) { if (start) rd.pts.unshift(best.p); else rd.pts.push(best.p); }
        });
      });
      roads.forEach(function (rd) {
        rd.P2 = resample(rd.pts, 0.25);
        rd.bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
        rd.pts.forEach(function (p) { var b = rd.bounds; b.left = Math.min(b.left, p[0]); b.right = Math.max(b.right, p[0]); b.top = Math.min(b.top, p[1]); b.bottom = Math.max(b.bottom, p[1]); });
      });
      function onOther(ri, x, y, extra) {
        for (var j = 0; j < roads.length; j++) {
          if (j === ri) continue;
          var rd = roads[j], margin = rd.w / 2 + extra, b = rd.bounds;
          if (x < b.left - margin || x > b.right + margin || y < b.top - margin || y > b.bottom + margin) continue;
          if (nearestOn(rd.pts, x, y).d < margin) return rd;
        }
        return null;
      }
      function roadLift(kind) { return { track: 0.023, lane: 0.027, vmain: 0.030, main: 0.034, old: 0.038 }[kind]; }
      function drawRoad(B, rd, ri) {
        var old = rd.kind === 'old', P2 = rd.P2, w = rd.w, surfaceBatch = paving(rd.kind);
        var lane = rd.kind === 'lane', track = rd.kind === 'track';
        var lift = roadLift(rd.kind);
        var bridge = assets.bridgeSegments(P2, function (x, y) {
          return terr(Math.floor(x), Math.floor(y)) === 'bridge';
        });
        var edgeIn = function (i, o) {
          if (bridge[i]) return true;
          var a = P2[i], b = P2[i + 1];
          return !!(onOther(ri, a.x + a.nx * o, a.y + a.ny * o, 0.04) || onOther(ri, b.x + b.nx * o, b.y + b.ny * o, 0.04));
        };
        if (!track) skirt(B, P2, w, lift, old ? P.stone : P.loessSide, edgeIn);
        if (track) {
          strip(surfaceBatch, P2, w, lift, function (i) { return bridge[i] ? null : i % 7 < 4 ? 0xc9b48a : 0xc2ac80; }, 0);
        } else if (lane) {
          strip(surfaceBatch, P2, w, lift, function (i) { return bridge[i] ? null : [P.slab2, P.slab3, P.slab][(i * 5 + 1) % 3]; }, 0);
          strip(B, P2, 0.04, lift + 0.01, function (i) { return edgeIn(i, -w / 2) ? null : P.curb; }, -w / 2);
          strip(B, P2, 0.04, lift + 0.01, function (i) { return edgeIn(i, w / 2) ? null : P.curb; }, w / 2);
        } else if (old) {
          strip(surfaceBatch, P2, w, lift, function (i) { return bridge[i] ? null : [P.slab, P.slab2, P.slab3][(i * 7 + 3) % 3]; }, 0);
          strip(B, P2, 0.06, lift + 0.014, function (i) { return edgeIn(i, -w / 2) ? null : P.curb; }, -w / 2);
          strip(B, P2, 0.06, lift + 0.014, function (i) { return edgeIn(i, w / 2) ? null : P.curb; }, w / 2);
          for (var i = 4; i < P2.length; i += 8) {
            var p = P2[i];
            if (p.wet) continue;
            var side = (i / 8) % 2 ? 1 : -1;
            var lx = p.x + p.nx * side * 0.42, ly = p.y + p.ny * side * 0.42;
            if (onOther(ri, lx, ly, 0.15) || onOther(ri, p.x, p.y, 0.3)) continue;
            if (!assets.place(B, 'Street_Lamp_01', { x: wx(lx), y: roadH(lx, ly), z: wz(ly), r: Math.atan2(-p.nx * side, -p.ny * side), sx: 0.24, sz: 0.24 })) {
              lantern(B, wx(lx), roadH(lx, ly), wz(ly));
            }
          }
        } else {
          var surface = rd.kind === 'main' ? P.slab3 : P.postRoad;
          var worn = rd.kind === 'main' ? P.slab : P.postRoadDark;
          strip(surfaceBatch, P2, w, lift, function (i) { return bridge[i] ? null : i % 7 < 5 ? surface : worn; }, 0);
          [-1, 1].forEach(function (side) {
            var edge = side * (w / 2 - 0.025);
            strip(B, P2, 0.025, lift + 0.002, function (i) { return edgeIn(i, edge) ? null : 0x686b68; }, edge);
          });
        }
        if (!bridge.some(Boolean)) return;
        var grade = assets.bridgeGradeOffsets(P2, bridge);
        function deckVertex(x, y, h, i) { return [wx(x), roadH(x, y) + h + grade[i], wz(y)]; }
        strip(paving('bridge'), P2, w, lift, function (i) { return bridge[i] ? P.stone : null; }, 0, deckVertex);
        assets.bridgeSides(B, P2, bridge, w, lift, offsetLine, deckVertex, { rail: P.stoneDark, railTop: P.stone });
        for (var k = 1; k < bridge.length; k++) {
          var q = P2[k];
          if (!bridge[k] || !bridge[k - 1] || k % 7 !== 0 || terr(Math.floor(q.x), Math.floor(q.y)) !== 'bridge') continue;
          var pierHeight = q.h + grade[k] + lift + 0.53;
          if (!assets.place(B, 'Bridge_Pier_01', { x: wx(q.x), y: -0.6, z: wz(q.y),
            r: Math.atan2(q.ny, q.nx) - Math.PI / 2, sx: 0.23, sz: w * 0.88, sy: pierHeight })) {
            box(B, null, wx(q.x), -0.6, wz(q.y), 0.16, pierHeight, w * 0.8, P.stoneDark);
          }
        }
      }
      function finishRoads(B) {
        roads.forEach(function (rd, ri) {
          var k = rd.kind, col = k === 'old' ? P.slab : (k === 'track' ? 0xc9b48a : (k === 'vmain' ? P.postRoad : P.slab3));
          var lf = roadLift(k);
          [rd.pts[0], rd.pts[rd.pts.length - 1]].forEach(function (e) {
            if (e[0] < 0.3 || e[1] < 0.3 || e[0] > W - 0.3 || e[1] > H - 0.3) return;
            if (isWet(e[0], e[1]) || onOther(ri, e[0], e[1], rd.w / 2)) return;
            pad(paving(k), e[0], e[1], rd.w / 2, lf - 0.0005, col);
          });
        });
      }
      roads.forEach(function (rd, ri) { drawRoad(B, rd, ri); });
      finishRoads(B);
      Object.values(surfaces).forEach(function (surface) {
        if (!surface.batch.p.length) return;
        var mesh = surface.batch.mesh(surface.material);
        var pos = mesh.geometry.attributes.position;
        var uv = new Float32Array(pos.count * 2);
        for (var i = 0; i < pos.count; i++) {
          uv[i * 2] = pos.getX(i) * surface.repeats;
          uv[i * 2 + 1] = pos.getZ(i) * surface.repeats;
        }
        var attribute = new T.BufferAttribute(uv, 2);
        mesh.geometry.setAttribute('uv', attribute);
        mesh.geometry.setAttribute('uv2', attribute);
        mesh.castShadow = false;
        S.staticGroup.add(spatialMesh(mesh, 24));
      });
    }

    /* ================================================================
     * 地块几何框架：pbox / bpt / fenceRing / frontEdge / streetFrame
     * 严格让每一座地标和玩家地块建筑 100% 贴合路网和地块边界
     * ================================================================ */
    var parcelBoxes = new Map();
    function pbox(c) {
      if (c.pid >= 0 && parcelBoxes.has(c.pid)) return parcelBoxes.get(c.pid);
      var ax = c.ax != null ? c.ax : c.x, ay = c.ay != null ? c.ay : c.y, pw = c.pw || 1, ph = c.ph || 1;
      var top = 0;
      for (var dy = 0; dy < ph; dy++) for (var dx = 0; dx < pw; dx++) top = Math.max(top, groundY(ax + dx, ay + dy));
      var aligned = BASE.parcelFrames?.[c.pid];
      var q = aligned || [[ax, ay], [ax + pw, ay], [ax + pw, ay + ph], [ax, ay + ph]];
      var X = (q[0][0] + q[2][0]) * 0.5 - W / 2, Z = (q[0][1] + q[2][1]) * 0.5 - H / 2;
      var box = { ax: ax, ay: ay, pw: pw, ph: ph, X: X, Z: Z, top: top, q: q, aligned: !!aligned,
        ang: Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]), frontage: BASE.fronts?.[c.pid], streetAxis: BASE.streetAxes?.[c.pid] };
      if (c.pid >= 0) parcelBoxes.set(c.pid, box);
      return box;
    }
    function parcelBoundary(bx) {
      if (!bx.streetAxis) return insetQ(bx.q, [true, true, true, true], 0.034);
      var [ox, oz, tx, tz, side, halfWidth] = bx.streetAxis;
      var fitEdge = Math.min(...bx.q.map(function (p) {
        return side * (tx * (p[1] - oz) - tz * (p[0] - ox));
      }));
      var clearance = Math.min(halfWidth + 0.065, fitEdge - 0.0005);
      var edge = [ox - tz * side * clearance, oz + tx * side * clearance];
      var { ax, ay, pw, ph } = bx;
      var outline = [[ax, ay], [ax + pw, ay], [ax + pw, ay + ph], [ax, ay + ph]];
      var clipped = clipParcelPolygon(outline, edge, [edge[0] + tx * side, edge[1] + tz * side]);
      clipped = clipped.filter(function (p, i) {
        var prev = clipped[(i + clipped.length - 1) % clipped.length];
        return Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.0001;
      });
      return clipped.length >= 3 ? clipped : insetQ(bx.q, [true, true, true, true], 0.018);
    }
    function parcelYard(c, bx) {
      bx = bx || pbox(c);
      var bottom = bx.top;
      for (var dy = 0; dy < bx.ph; dy++) for (var dx = 0; dx < bx.pw; dx++) {
        bottom = Math.min(bottom, groundY(bx.ax + dx, bx.ay + dy));
      }
      return { q: parcelBoundary(bx), bottom: bottom - 0.01, top: bx.top + 0.03 };
    }

    function clipParcelPolygon(polygon, a, b) {
      var clipped = [];
      var ex = b[0] - a[0], ez = b[1] - a[1];
      var prev = polygon[polygon.length - 1];
      var previousSide = ex * (prev[1] - a[1]) - ez * (prev[0] - a[0]);
      for (var point of polygon) {
        var side = ex * (point[1] - a[1]) - ez * (point[0] - a[0]);
        if ((side >= 0) !== (previousSide >= 0)) {
          var u = previousSide / (previousSide - side);
          clipped.push([prev[0] + (point[0] - prev[0]) * u, prev[1] + (point[1] - prev[1]) * u]);
        }
        if (side >= 0) clipped.push(point);
        prev = point;
        previousSide = side;
      }
      return clipped;
    }
    function joinedParcelInset(outline, width) {
      return outline.map(function (corner, i) {
        var before = outline[(i + outline.length - 1) % outline.length];
        var after = outline[(i + 1) % outline.length];
        var ax = corner[0] - before[0], az = corner[1] - before[1];
        var bx = after[0] - corner[0], bz = after[1] - corner[1];
        var aLen = Math.hypot(ax, az), bLen = Math.hypot(bx, bz);
        if (!aLen || !bLen) return corner;
        var nx = -az / aLen - bz / bLen, nz = ax / aLen + bx / bLen;
        var scale = Math.min(width / Math.max(0.15, 1 + (ax * bx + az * bz) / (aLen * bLen)),
          Math.min(aLen, bLen) * 0.24 / (Math.hypot(nx, nz) || 1));
        return [corner[0] + nx * scale, corner[1] + nz * scale];
      });
    }
    function drapeParcel(B, polygon, col, lift, sourceCell) {
      var xs = polygon.map(function (p) { return p[0]; });
      var zs = polygon.map(function (p) { return p[1]; });
      var x0 = sourceCell?.x ?? Math.max(0, Math.floor(Math.min(...xs)) - 1);
      var x1 = sourceCell ? x0 + 1 : Math.min(W, Math.ceil(Math.max(...xs)) + 1);
      var y0 = sourceCell?.y ?? Math.max(0, Math.floor(Math.min(...zs)) - 1);
      var y1 = sourceCell ? y0 + 1 : Math.min(H, Math.ceil(Math.max(...zs)) + 1);
      for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) {
        if (['water', 'bridge', 'mountain'].includes(terr(x, y))) continue;
        var q = cellQ(x, y);
        var heights = [landCorner(x, y), landCorner(x + 1, y), landCorner(x + 1, y + 1), landCorner(x, y + 1)];
        for (var triangle of [[0, 1, 2], [0, 2, 3]]) {
          var a = q[triangle[0]], b = q[triangle[1]], d = q[triangle[2]];
          var cut = polygon;
          for (var edge of [[a, b], [b, d], [d, a]]) {
            cut = clipParcelPolygon(cut, edge[0], edge[1]);
            if (cut.length < 3) break;
          }
          if (cut.length < 3) continue;
          var bx = b[0] - a[0], bz = b[1] - a[1], dx = d[0] - a[0], dz = d[1] - a[1];
          var det = bx * dz - bz * dx, base = heights[triangle[0]];
          if (det < 1e-6) continue;
          var vertices = cut.map(function (p) {
            var px = p[0] - a[0], pz = p[1] - a[1];
            var u = (px * dz - pz * dx) / det, v = (bx * pz - bz * px) / det;
            return [wx(p[0]), base + u * (heights[triangle[1]] - base) + v * (heights[triangle[2]] - base) + lift, wz(p[1])];
          });
          for (var i = 2; i < vertices.length; i++) B.tri(vertices[0], vertices[i], vertices[i - 1], col);
        }
      }
    }

    var parcelGround = null;
    var parcelPickCells = new Map();
    var parcelEdges = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    function eachParcelCell(c, draw) {
      for (var dy = 0; dy < c.ph; dy++) for (var dx = 0; dx < c.pw; dx++) {
        var piece = cell(c.ax + dx, c.ay + dy);
        if (piece?.pid === c.pid) draw(piece, cellQ(piece.x, piece.y));
      }
    }
    function paintSelectionEdge(B, c, q, k, width, color, lift) {
      var inner = joinedParcelInset(q, width);
      var next = (k + 1) % 4;
      drapeParcel(B, [q[k], q[next], inner[next], inner[k]], color, lift, c);
    }
    function indexParcel(c, corners) {
      var bounds = corners.reduce(function (box, p) {
        return [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[0]), Math.max(box[3], p[1])];
      }, [W, H, 0, 0]);
      for (var y = Math.max(0, Math.floor(bounds[1])); y < Math.min(H, Math.ceil(bounds[3])); y++) {
        for (var x = Math.max(0, Math.floor(bounds[0])); x < Math.min(W, Math.ceil(bounds[2])); x++) {
          var key = y * W + x;
          if (!parcelPickCells.has(key)) parcelPickCells.set(key, []);
          parcelPickCells.get(key).push({ cell: c, corners: corners });
        }
      }
    }
    function pickParcelAt(px, pz, active) {
      if (px < 0 || pz < 0 || px >= W || pz >= H) return null;
      var parcels = parcelPickCells.get(Math.floor(pz) * W + Math.floor(px));
      if (!parcels || roadGap([px, pz]) < 0) return null;
      return parcels?.find(function (parcel) {
        return active(parcel.cell.district) && insideConvexPolygon(px, pz, parcel.corners);
      })?.cell || null;
    }
    function economicParcelTile(c) {
      if (c?.pid < 0 || (!c?.buildable && !c?.npc)) return null;
      return { pid: c.pid, fieldId: BASE.economyParcelIds?.[c.pid] ?? c.pid, owner: c.owner,
        terrain: BASE.fronts[c.pid] == null ? 'field' : 'lot', height: groundY(c.x, c.y) };
    }
    function scatterField(B, bx, pid, color) {
      for (var i = 0, count = Math.min(4, Math.floor(bx.pw * bx.ph * 0.46)); i < count; i++) {
        var p = bpt(bx, 0.14 + 0.72 * hash(pid, i + 19), 0.14 + 0.72 * hash(i + 33, pid));
        var x = p[0] + W / 2, y = p[1] + H / 2;
        if (terr(Math.floor(x), Math.floor(y)) !== 'field') continue;
        ball(B, null, p[0], surfaceHeight(x, y) + 0.019, p[1], 0.036 + 0.012 * hash(pid, i), color, 0.48);
      }
    }
    function addParcelGround() {
      if (parcelGround) return;
      var batch = new Batch(), count = 0;
      var tiles = CELLS.map(economicParcelTile), painter = quad.bind(null, batch);
      var mainStreets = S.net.filter(function (r) { return r.kind === 'old'; });
      for (var pid of Object.keys(PARCEL_CELLS)) {
        var c = CELLS[pid], anchor = tiles[pid];
        if (!anchor) continue;
        var bx = pbox(c);
        var tone = PARCEL_STYLE.fieldTone(anchor.fieldId % W, Math.floor(anchor.fieldId / W));
        var street = anchor.terrain === 'lot';
        var inCore = street && mainStreets.some(function (rd) {
          return nearestOn(rd.pts, bx.ax + 0.5, bx.ay + 0.5).d < 3.2;
        });
        var fill = anchor.owner ? PARCEL_STYLE.builtFill : street ? PARCEL_STYLE.roadsideFill(inCore) : tone[0];
        eachParcelCell(c, function (piece, q) {
          var x = piece.x, y = piece.y;
          var face = q.map(function (p, i) {
            return [wx(p[0]), landCorner(x + (i === 1 || i === 2 ? 1 : 0), y + (i >= 2 ? 1 : 0)) + 0.012, wz(p[1])];
          });
          PARCEL_STYLE.drawTile(face, tiles[y * W + x], fill, function (dx, dy) {
            var nx = x + dx, ny = y + dy;
            return cell(nx, ny) ? tiles[ny * W + nx] : null;
          }, painter);
          indexParcel(c, q);
        });
        if (!street && !c.owner) scatterField(batch, bx, c.pid, tone[1]);
        count++;
      }
      var mesh = batch.mesh(S.mat);
      mesh.castShadow = false;
      parcelGround = spatialMesh(mesh, 18);
      S.staticGroup.add(parcelGround);
      canvas.dataset.parcelCount = String(count);
    }
    function bpt(bx, u, v, ins) {
      var q = bx.q, a = q[0], b = q[1], c = q[2], d = q[3];
      var x = a[0] * (1 - u) * (1 - v) + b[0] * u * (1 - v) + c[0] * u * v + d[0] * (1 - u) * v;
      var y = a[1] * (1 - u) * (1 - v) + b[1] * u * (1 - v) + c[1] * u * v + d[1] * (1 - u) * v;
      if (ins) {
        var cx = (a[0] + b[0] + c[0] + d[0]) / 4, cy = (a[1] + b[1] + c[1] + d[1]) / 4, L = Math.hypot(cx - x, cy - y) || 1;
        var k = Math.min(ins / L, 0.4);
        x += (cx - x) * k; y += (cy - y) * k;
      }
      return [x - W / 2, y - H / 2];
    }
    function fenceRing(B, bx, col, postH, top, open, noPosts) {
      var sides = [[0, 0, 1, 0, bx.pw], [1, 0, 1, 1, bx.ph], [1, 1, 0, 1, bx.pw], [0, 1, 0, 0, bx.ph]];
      sides.forEach(function (sd, k) {
        if (k === open) return;
        var a = bpt(bx, sd[0], sd[1], 0.06), b = bpt(bx, sd[2], sd[3], 0.06);
        var dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * 0.032, nz = dx / L * 0.032;
        quad(B, [a[0] - nx, top + 0.025, a[1] - nz], [a[0] + nx, top + 0.025, a[1] + nz], [b[0] + nx, top + 0.025, b[1] + nz], [b[0] - nx, top + 0.025, b[1] - nz], col);
        if (noPosts) return;
        var n = Math.max(2, Math.round(sd[4] * 3));
        for (var q = 0; q < n; q++) {
          var u = q / n;
          box(B, null, a[0] + dx * u, top, a[1] + dz * u, 0.032, postH, 0.032, P.wall);
        }
      });
    }
    var KRANK = { old: 5, main: 4, vmain: 3, lane: 2, track: 1 };
    function frontEdge(bx, avoidOld) {
      if (bx.frontage != null) return { k: bx.frontage };
      var best = null;
      for (var k = 0; k < 4; k++) {
        var n = k % 2 ? bx.ph : bx.pw, cnt = 0;
        for (var i = 0; i < n; i++) {
          var cx = k === 0 || k === 2 ? bx.ax + i : (k === 1 ? bx.ax + bx.pw : bx.ax - 1);
          var cy = k === 1 || k === 3 ? bx.ay + i : (k === 2 ? bx.ay + bx.ph : bx.ay - 1);
          if (isRoad(cx, cy) || terr(cx, cy) === 'bridge') cnt++;
        }
        if (!cnt) continue;
        var a = bx.q[k], b = bx.q[(k + 1) % 4], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        var nr = nearestRoad(m[0], m[1]), rank = nr ? (KRANK[nr.rd.kind] || 1) : 1, gap = nr ? Math.max(0, nr.d - nr.rd.w / 2) : 1;
        if (avoidOld && nr && nr.rd.kind === 'old') rank = 0.5;
        var sc = rank * 100 + cnt / n * 40 - gap * 30;
        if (!best || sc > best.sc) best = { k: k, sc: sc, gap: gap };
      }
      return best;
    }
    function towardRoad(bx) {
      var q = bx.q, cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      var nr = nearestRoad(cx, cy);
      if (!nr || nr.d > 6) return null;
      var dx = nr.p[0] - cx, dy = nr.p[1] - cy, best = null;
      for (var k = 0; k < 4; k++) {
        var a = q[k], b = q[(k + 1) % 4], mx = (a[0] + b[0]) / 2 - cx, my = (a[1] + b[1]) / 2 - cy;
        var dot = (mx * dx + my * dy) / ((Math.hypot(mx, my) * Math.hypot(dx, dy)) || 1);
        if (!best || dot > best.dot) best = { k: k, dot: dot, inner: true };
      }
      return best;
    }
    function roadLen(rd) {
      if (rd._cum) return rd._cum;
      var c = [0];
      for (var i = 1; i < rd.pts.length; i++) c.push(c[i - 1] + Math.hypot(rd.pts[i][0] - rd.pts[i - 1][0], rd.pts[i][1] - rd.pts[i - 1][1]));
      return (rd._cum = c);
    }
    function projS(rd, p) {
      var cum = roadLen(rd), best = null;
      for (var i = 1; i < rd.pts.length; i++) {
        var a = rd.pts[i - 1], b = rd.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
        var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
        var fx = a[0] + dx * t, fy = a[1] + dy * t, d = Math.hypot(p[0] - fx, p[1] - fy);
        if (!best || d < best.d) best = { d: d, s: cum[i - 1] + Math.sqrt(L2) * t, side: (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) >= 0 ? 1 : -1, end: (i === 1 && t === 0) || (i === rd.pts.length - 1 && t === 1) };
      }
      return best;
    }
    function atS(rd, s) {
      var cum = roadLen(rd), n = rd.pts.length;
      for (var i = 1; i < n; i++) if (cum[i] >= s || i === n - 1) {
        var a = rd.pts[i - 1], b = rd.pts[i], L = cum[i] - cum[i - 1] || 1e-9, t = Math.max(0, Math.min(1, (s - cum[i - 1]) / L));
        return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], t: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
      }
      return { p: rd.pts[0], t: [1, 0] };
    }
    function streetFrame(bx, fe, setback, axis) {
      var q = bx.q, a = q[fe.k], b = q[(fe.k + 1) % 4];
      var cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      var tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      var O = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], nx = -ty, ny = tx;
      if ((cx - O[0]) * nx + (cy - O[1]) * ny > 0) { nx = -nx; ny = -ny; }
      var nr = nearestRoad(O[0], O[1]);
      var streetFront;
      if (axis) {
        var [roadX, roadY, roadTX, roadTY, roadSide, roadHalf] = axis;
        nx = roadTY * roadSide; ny = -roadTX * roadSide;
        streetFront = (roadX - O[0]) * nx + (roadY - O[1]) * ny - roadHalf - 0.13;
      } else if (nr && nr.t && nr.d < 3.2) {
        // Average the road direction over a shopfront to avoid following tiny polyline kinks.
        var along = projS(nr.rd, O).s, cum = roadLen(nr.rd);
        var before = atS(nr.rd, Math.max(0, along - 0.8)).p;
        var after = atS(nr.rd, Math.min(cum[cum.length - 1], along + 0.8)).p;
        var dx = after[0] - before[0], dy = after[1] - before[1], length = Math.hypot(dx, dy);
        var rx = length ? -dy / length : -nr.t[1], ry = length ? dx / length : nr.t[0];
        if (rx * nx + ry * ny < 0) { rx = -rx; ry = -ry; }
        if (rx * nx + ry * ny > 0.25) { nx = rx; ny = ry; }
      }
      var r = Math.atan2(nx, ny), X = [Math.cos(r), -Math.sin(r)], F = [nx, ny];
      var L = q.map(function (p) { var dx = p[0] - O[0], dy = p[1] - O[1]; return [dx * X[0] + dy * X[1], dx * F[0] + dy * F[1]]; });
      function span(z) {
        var lo = 1e9, hi = -1e9;
        for (var m = 0; m < 4; m++) {
          var p1 = L[m], p2 = L[(m + 1) % 4], dz = p2[1] - p1[1];
          if (Math.abs(dz) < 1e-9) { if (Math.abs(z - p1[1]) < 1e-6) { lo = Math.min(lo, p1[0], p2[0]); hi = Math.max(hi, p1[0], p2[0]); } continue; }
          var u = (z - p1[1]) / dz;
          if (u < -1e-6 || u > 1 + 1e-6) continue;
          var x = p1[0] + (p2[0] - p1[0]) * u; lo = Math.min(lo, x); hi = Math.max(hi, x);
        }
        return [lo, hi];
      }
      function zTop(x) {
        var top = -1e9;
        for (var m = 0; m < 4; m++) {
          var p1 = L[m], p2 = L[(m + 1) % 4], dx = p2[0] - p1[0];
          if (Math.abs(dx) < 1e-9) continue;
          var u = (x - p1[0]) / dx;
          if (u < -1e-6 || u > 1 + 1e-6) continue;
          top = Math.max(top, p1[1] + (p2[1] - p1[1]) * u);
        }
        return top;
      }
      var zmin = 1e9, zmax = -1e9;
      L.forEach(function (p) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); });
      var best = null, mg = 0.03, Hbox = zmax - zmin;
      for (var i1 = 0; i1 <= 12; i1++) {
        var front = axis ? Math.min(streetFront, zmax - 0.04) : zmax - setback;
        var z1 = front - Hbox * 0.33 * i1 / 12;
        var s1 = span(z1);
        for (var i0 = 0; i0 <= 12; i0++) {
          var z0 = zmin + 0.03 + (z1 - 0.3 - zmin - 0.03) * i0 / 12;
          if (z0 > z1 - 0.3) break;
          var s0 = span(z0), lo = Math.max(s0[0], s1[0]) + mg, hi = Math.min(s0[1], s1[1]) - mg, w = hi - lo;
          if (w < 0.3) continue;
          var sc = w * (z1 - z0) * (1 - i1 / 24);
          if (!best || sc > best.sc) best = { sc: sc, lo: lo, hi: hi, z0: z0, z1: z1 };
        }
      }
      if (!best) return null;
      var Gp = function (u, v) { return [O[0] + X[0] * u + F[0] * v, O[1] + X[1] * u + F[1] * v]; };
      var roadMargin = bx.pw >= 3 ? 0.16 : (bx.pw >= 2 ? 0.10 : 0.03);
      var onRoad = function (u, v) { return roadGap(Gp(u, v)) < roadMargin; };
      var rectHit = function (b) {
        for (var t = 0; t <= 4; t++) {
          var u = b.lo + (b.hi - b.lo) * t / 4;
          if (onRoad(u, b.z1) || onRoad(u, b.z0)) return true;
        }
        return onRoad(b.lo, (b.z0 + b.z1) / 2) || onRoad(b.hi, (b.z0 + b.z1) / 2);
      };
      for (var guard = 0; guard < 40 && rectHit(best); guard++) {
        if (best.z1 - best.z0 > 0.36) best.z1 -= 0.03;
        else if (best.hi - best.lo > 0.36) { best.lo += 0.015; best.hi -= 0.015; }
        else return null;
      }
      if (rectHit(best)) return null;
      var lx = (best.lo + best.hi) / 2, lz = (best.z0 + best.z1) / 2;
      var toW = function (u, v) { return [O[0] + X[0] * u + F[0] * v - W / 2, O[1] + X[1] * u + F[1] * v - H / 2]; };
      var apronTo = function (u) { var z = Math.max(best.z1, zTop(u) - 0.02); while (z > best.z1 && onRoad(u, z)) z -= 0.03; return Math.max(best.z1, z); };
      var c0 = toW(lx, lz);
      return { x: c0[0], z: c0[1], r: r, w: best.hi - best.lo, d: best.z1 - best.z0,
        apron: [toW(best.lo, best.z1), toW(best.hi, best.z1), toW(best.hi, apronTo(best.hi)), toW(best.lo, apronTo(best.lo))],
        tan: X, nrm: F, len: best.hi - best.lo, zf: best.z1, lo: best.lo, hi: best.hi, toW: toW };
    }
    function streetApron(B, bx, sf) {
      if (!sf || !sf.apron) return;
      var y = bx.top + 0.036, A = sf.apron;
      var P3 = function (p, dy) { return [p[0], y + (dy || 0), p[1]]; };
      quad(B, P3(A[0]), P3(A[1]), P3(A[2]), P3(A[3]), 0xc9c0ab);
      var n = Math.max(2, Math.round(sf.len / 0.16));
      for (var i = 1; i < n; i++) {
        var u = i / n, lr = function (p, q2, t) { return [p[0] + (q2[0] - p[0]) * t, p[1] + (q2[1] - p[1]) * t]; };
        var e0 = lr(A[0], A[1], u), e1 = lr(A[3], A[2], u), ox = sf.tan[0] * 0.004, oz = sf.tan[1] * 0.004;
        quad(B, [e0[0] - ox, y + 0.002, e0[1] - oz], [e0[0] + ox, y + 0.002, e0[1] + oz], [e1[0] + ox, y + 0.002, e1[1] + oz], [e1[0] - ox, y + 0.002, e1[1] - oz], 0xa89f8a);
      }
      var k0 = A[3], k1 = A[2], bx2 = sf.nrm[0] * 0.025, bz2 = sf.nrm[1] * 0.025;
      quad(B, [k0[0] - bx2, y + 0.004, k0[1] - bz2], [k1[0] - bx2, y + 0.004, k1[1] - bz2], [k1[0], y + 0.004, k1[1]], [k0[0], y + 0.004, k0[1]], 0x8f8672);
    }

    function fitOf(bx) {
      var q = bx.q, ca = Math.cos(bx.ang || 0), sa = Math.sin(bx.ang || 0);
      var cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      var L = q.map(function (p) { var dx = p[0] - cx, dy = p[1] - cy; return [dx * ca + dy * sa, -dx * sa + dy * ca]; });
      var hx = Math.min(-L[0][0], -L[3][0], L[1][0], L[2][0]), hy = Math.min(-L[0][1], -L[1][1], L[2][1], L[3][1]);
      var m = 0.03;
      return { kx: Math.max(0.55, Math.min(1, (2 * hx - m) / bx.pw)), ky: Math.max(0.55, Math.min(1, (2 * hy - m) / bx.ph)) };
    }

    function hall(B, f, x, z, w, d, h, opt) {
      opt = opt || {};
      var y = opt.y || 0;
      box(B, f, x, y, z, w, h, d, opt.wall || P.wall);
      box(B, f, x, y - 0.01, z, w + 0.06, 0.04, d + 0.06, P.stone);
      box(B, f, x, y, z + d / 2 + 0.005, Math.min(0.18, w * 0.3), h * 0.68, 0.02, opt.door || P.wood);
      if (w > 0.45) {
        box(B, f, x - w * 0.3, y + h * 0.38, z + d / 2 + 0.005, w * 0.16, h * 0.28, 0.02, 0x5b4a3a);
        box(B, f, x + w * 0.3, y + h * 0.38, z + d / 2 + 0.005, w * 0.16, h * 0.28, 0.02, 0x5b4a3a);
      }
      roof(B, f, x, y + h, z, w + 0.14, d + 0.18, opt.rise || d * 0.42, opt.roof || P.tile, opt.lift);
    }

    /* ================================================================
     * 核心地标与贴合地块的战场建筑：
     *   1. 保留历史文化古建（会馆 / 庙 / 集市 / 界碑 / 关门）
     *   2. 三大战区 4×4 三进帅府主城 (commandCitadel) —— 完全贴合地块外框与街道
     *   3. 三大 2×2 桥头关隘要塞 (passGate)
     * ================================================================ */
    function lmBox(lm) {
      var top = 0;
      for (var dy = 0; dy < lm.h; dy++) for (var dx = 0; dx < lm.w; dx++) top = Math.max(top, groundY(lm.x + dx, lm.y + dy));
      var q = [wc(lm.x, lm.y), wc(lm.x + lm.w, lm.y), wc(lm.x + lm.w, lm.y + lm.h), wc(lm.x, lm.y + lm.h)];
      var ctr = wp(lm.x + lm.w / 2, lm.y + lm.h / 2);
      var ux = (q[1][0] - q[0][0]) + (q[2][0] - q[3][0]), uy = (q[1][1] - q[0][1]) + (q[2][1] - q[3][1]);
      return { ax: lm.x, ay: lm.y, pw: lm.w, ph: lm.h, X: ctr[0] - W / 2, Z: ctr[1] - H / 2, top: top, q: q, ang: Math.atan2(uy, ux) };
    }
    function lmStreet(lm, avoidOld) {
      var bx = lmBox(lm);
      var fe = frontEdge(bx, avoidOld) || towardRoad(bx);
      var sf = fe && streetFrame(bx, fe, lm.kind === 'capital' ? 0.12 : 0.04);
      if (!sf) return { bx: bx, f: { x: bx.X, y: bx.top, z: bx.Z, r: faceOf(lm.x, lm.y, lm.w, lm.h) }, w: lm.w, d: lm.h, sf: null };
      var f = { x: sf.x, y: bx.top, z: sf.z, r: sf.r };
      return { bx: bx, f: f, w: sf.w, d: sf.d, sf: sf };
    }

    function flagpole(B, f, x, z, color, height) {
      var h = height || 0.72;
      cyl(B, f, x, 0, z, 0.015, h, P.wood, 5);
      box(B, f, x + 0.08, h - 0.16, z, 0.15, 0.18, 0.008, color || P.red);
      ball(B, f, x, h + 0.015, z, 0.022, P.gold);
    }

    /* 三大战区主城：4×4 临街「三进帅府衙城」。 */
    function commandCitadel(B, lm) {
      var L = lmStreet(lm);
      var bx = L.bx, f = L.f, w = L.w, d = L.d;
      var fac = D.FACTIONS[lm.faction] || D.FACTIONS.chushui;
      var mainRoofColor = lm.faction === 'shangluo' ? P.glazeY : (lm.faction === 'chushui' ? P.glazeB : 0x9e3b28);
      if (L.sf) streetApron(B, bx, L.sf);

      // 1) 全地块青石大台基（向下延伸 -0.18m 确保山坡处严密接地不悬空）
      box(B, f, 0, -0.18, 0, w - 0.02, 0.28, d - 0.02, P.stone);
      var courtyard = { x: f.x, y: f.y + 0.10, z: f.z, r: f.r };
      // 地面深浅青砖中轴御路与演武方砖广场
      box(B, courtyard, 0, 0, 0, w - 0.14, 0.01, d - 0.14, P.slab3);
      box(B, courtyard, 0, 0.005, 0.02, Math.min(0.46, w * 0.22), 0.012, d - 0.24, P.slab);

      // 城墙、城门和角楼一起生成，与院内建筑共享同一地块。
      var wallH = 0.28, wallT = 0.08;
      var hw = w / 2 - wallT / 2 - 0.03, hd = d / 2 - wallT / 2 - 0.03;
      box(B, courtyard, 0, 0, -hd, w - 0.08, wallH, wallT, P.brick);
      box(B, courtyard, 0, wallH, -hd, w - 0.06, 0.025, wallT + 0.02, P.tileDark);
      [-1, 1].forEach(function (sx) {
        box(B, courtyard, sx * hw, 0, 0, wallT, wallH, d - 0.08, P.brick);
        box(B, courtyard, sx * hw, wallH, 0, wallT + 0.02, 0.025, d - 0.06, P.tileDark);
        var nm = Math.max(4, Math.floor(d / 0.34));
        for (var m = 0; m < nm; m++) {
          var mz = -hd + 0.22 + (m + 0.5) * ((d - 0.44) / nm);
          box(B, courtyard, sx * hw, wallH + 0.025, mz, wallT, 0.065, 0.14, P.brickDark);
        }
      });
      var nmBack = Math.max(4, Math.floor(w / 0.34));
      for (var mb = 0; mb < nmBack; mb++) {
        var mx = -hw + 0.22 + (mb + 0.5) * ((w - 0.44) / nmBack);
        box(B, courtyard, mx, wallH + 0.025, -hd, 0.14, 0.065, wallT, P.brickDark);
      }
      var gateGap = Math.min(0.68, w * 0.32);
      var wingW = Math.max(0.24, (w - 0.08 - gateGap) / 2);
      [-1, 1].forEach(function (sx) {
        var wxCenter = sx * (gateGap / 2 + wingW / 2);
        box(B, courtyard, wxCenter, 0, hd, wingW, wallH, wallT, P.brick);
        box(B, courtyard, wxCenter, wallH, hd, wingW + 0.02, 0.025, wallT + 0.02, P.tileDark);
        box(B, courtyard, wxCenter, wallH + 0.025, hd, wingW * 0.72, 0.065, wallT, P.brickDark);
      });
      [-1, 1].forEach(function (sx) {
        [-1, 1].forEach(function (sz) {
          var cx = sx * (hw - 0.02), cz = sz * (hd - 0.02);
          box(B, courtyard, cx, 0, cz, 0.24, wallH + 0.10, 0.24, P.stoneDark);
          box(B, courtyard, cx, wallH + 0.10, cz, 0.18, 0.16, 0.18, P.red);
          roof(B, courtyard, cx, wallH + 0.26, cz, 0.28, 0.28, 0.11, P.tileDark, 0.06);
        });
      });
      var gw = gateGap + 0.18, gd = 0.28, gh = 0.34;
      box(B, courtyard, 0, 0, hd, gw, gh, gd, P.stoneDark);
      box(B, courtyard, 0, 0.01, hd + gd * 0.36, gw * 0.44, gh * 0.68, gd * 0.32, 0x2a1b12);
      box(B, courtyard, -gw * 0.11, 0.01, hd + gd * 0.38, gw * 0.18, gh * 0.66, 0.03, P.doorRed || P.redDark);
      box(B, courtyard, gw * 0.11, 0.01, hd + gd * 0.38, gw * 0.18, gh * 0.66, 0.03, P.doorRed || P.redDark);
      box(B, courtyard, 0, gh, hd, gw * 0.74, 0.22, gd * 0.76, P.red);
      box(B, courtyard, 0, gh + 0.14, hd + gd * 0.4, gw * 0.36, 0.06, 0.015, 0x2d1e14);
      box(B, courtyard, 0, gh + 0.145, hd + gd * 0.41, gw * 0.28, 0.04, 0.008, P.gold);
      roof(B, courtyard, 0, gh + 0.22, hd, gw * 1.06, gd * 1.35, 0.16, P.tileDark, 0.09);
      roof(B, courtyard, 0, gh + 0.36, hd, gw * 0.76, gd * 0.96, 0.14, mainRoofColor, 0.08);
      [-gw * 0.32, gw * 0.32].forEach(function (lx) {
        ball(B, courtyard, lx, gh - 0.04, hd + gd * 0.56, 0.032, P.red, 1.3);
        var gp = sub(courtyard, lx, hd + gd * 0.56);
        S.lamps.push([gp.x, gp.y + gh - 0.04, gp.z]);
      });
      var flagZ = hd - 0.16, flagX = hw - 0.26;
      flagpole(B, courtyard, flagX, flagZ, fac.color, 1.05);
      flagpole(B, courtyard, -flagX, flagZ, fac.color, 1.05);

      // 4) 中庭对称东西厢房配殿 + 铜鼎香炉（与城墙内侧留出檐口间距）
      var wingRoomW = Math.min(0.28, w * 0.14), wingRoomD = Math.min(0.86, d * 0.34);
      var wingInset = hw - 0.12;
      [-1, 1].forEach(function (sx) {
        var wxPos = sx * (wingInset - wingRoomW / 2);
        var wf = sub(courtyard, wxPos, 0.02);
        wf.r = courtyard.r + (sx > 0 ? -Math.PI / 2 : Math.PI / 2);
        hall(B, wf, 0, 0, wingRoomD, wingRoomW, 0.20, { wall: P.wallWarm, roof: P.tile, rise: 0.10, lift: 0.04 });
      });
      // 中央青铜礼鼎
      cyl(B, courtyard, 0, 0.01, 0.14, 0.06, 0.09, 0x5d5244, 8);
      var sp = sub(courtyard, 0, 0.14);
      S.staticSmoke.push(sp.x, courtyard.y + 0.12, sp.z);

      // 5) 后院高台重檐帅堂正殿（主建筑端居正中、抬高须弥台基、气势庄严）
      var mainW = Math.min(1.55, w * 0.62), mainD = Math.min(0.68, d * 0.27);
      var hz = -hd + mainD / 2 + 0.24;
      box(B, courtyard, 0, 0, hz, mainW + 0.18, 0.12, mainD + 0.16, P.stoneDark);
      box(B, courtyard, 0, 0.12, hz - 0.01, mainW, 0.32, mainD, P.wallWarm);
      for (var ci = 0; ci < 4; ci++) cyl(B, courtyard, -mainW * 0.36 + ci * mainW * 0.24, 0.12, hz + mainD / 2 + 0.03, 0.02, 0.32, P.red, 6);
      box(B, courtyard, 0, 0.36, hz + mainD / 2 + 0.02, mainW * 0.28, 0.06, 0.02, 0x2b1d14);
      box(B, courtyard, 0, 0.368, hz + mainD / 2 + 0.032, mainW * 0.22, 0.035, 0.008, P.gold);
      roof(B, courtyard, 0, 0.44, hz, mainW + 0.24, mainD + 0.26, 0.20, mainRoofColor, 0.11);
      box(B, courtyard, 0, 0.56, hz, mainW * 0.64, 0.12, mainD * 0.56, P.redDark);
      roof(B, courtyard, 0, 0.68, hz, mainW * 0.78, mainD * 0.72, 0.18, mainRoofColor, 0.10);

      S.staticSmoke.push(sp.x, courtyard.y + 0.12, sp.z);
    }

    /* 2×2 雄关要塞 (passGate)：青石筑台 + 重檐关楼 + 侧翼箭楼 + 阵营旗 */
    function drawPropAt(B, frame, propId, lx, lz, scale) {
      if (!PROPS) return;
      var pf = sub(frame, lx, lz);
      PROPS.draw(propId, {
        box: function (x, y, z, w2, h2, d2, col, ang) {
          box(B, pf, x * scale, y * scale, z * scale, w2 * scale, h2 * scale, d2 * scale, col, ang);
        },
        cyl: function (x, y, z, rad, h2, col, sides) {
          cyl(B, pf, x * scale, y * scale, z * scale, rad * scale, h2 * scale, col, sides);
        },
        roof: function (x, y, z, w2, d2, rise, col, lift) {
          roof(B, pf, x * scale, y * scale, z * scale, w2 * scale, d2 * scale, rise * scale, col, lift * scale);
        }
      });
    }
    function passGate(B, lm) {
      var L = lmStreet(lm);
      var bx = L.bx, f = L.f, w = L.w, d = L.d;
      var fac = D.FACTIONS[lm.faction] || D.FACTIONS.neutral;
      if (L.sf) streetApron(B, bx, L.sf);

      box(B, f, 0, -0.18, 0, w - 0.04, 0.24, d - 0.04, P.stone);
      var base = { x: f.x, y: f.y + 0.06, z: f.z, r: f.r };
      var gw = w - 0.12, gd = d * 0.62, gh = 0.38;
      box(B, base, 0, 0, -0.02, gw, gh, gd, P.brick);
      box(B, base, 0, 0, -0.02, gw + 0.06, 0.12, gd + 0.06, P.stoneDark);
      box(B, base, 0, 0, gd / 2, gw * 0.34, gh * 0.72, 0.08, 0x261a12);
      box(B, base, 0, 0, gd / 2 + 0.01, gw * 0.28, gh * 0.68, 0.02, P.redDark);
      for (var k = -2; k <= 2; k++) {
        box(B, base, k * gw * 0.20, gh, gd / 2 - 0.04, gw * 0.12, 0.08, 0.06, P.brickDark);
        box(B, base, k * gw * 0.20, gh, -gd / 2 + 0.04, gw * 0.12, 0.08, 0.06, P.brickDark);
      }
      box(B, base, 0, gh, -0.02, gw * 0.72, 0.24, gd * 0.66, P.red);
      roof(B, base, 0, gh + 0.24, -0.02, gw * 0.94, gd * 0.92, 0.18, P.tileDark, 0.10);
      box(B, base, 0, gh + 0.38, -0.02, gw * 0.44, 0.12, gd * 0.40, P.redDark);
      roof(B, base, 0, gh + 0.50, -0.02, gw * 0.62, gd * 0.58, 0.14, P.tileDark, 0.08);
      [-gw * 0.32, gw * 0.32].forEach(function (px) {
        box(B, base, px, 0, gd / 2 + 0.18, 0.24, 0.08, 0.08, P.woodDark, 0.35);
      });
      flagpole(B, base, gw * 0.38, 0.12, fac.color, 0.96);
      flagpole(B, base, -gw * 0.38, 0.12, fac.color, 0.96);
    }

    /* 保留并复用 V2 古镇文化地标（会馆/庙/集市/界碑/跨街关门） */
    function stage(B, f, x, z, w, d, rc) {
      box(B, f, x, 0, z, w, 0.18, d, P.stoneDark);
      box(B, f, x, 0.18, z - d * 0.35, w * 0.96, 0.32, d * 0.25, P.redDark);
      [-1, -0.33, 0.33, 1].forEach(function (k) { cyl(B, f, x + k * w * 0.44, 0.18, z + d * 0.38, 0.022, 0.32, P.red, 6); });
      box(B, f, x, 0.46, z + d * 0.4, w * 0.92, 0.04, 0.03, P.gold);
      roof(B, f, x, 0.5, z, w * 1.12, d * 1.15, 0.14, rc || P.tileDark, 0.08);
      roof(B, f, x, 0.64, z, w * 0.7, d * 0.75, 0.12, rc || P.tile, 0.06);
    }
    function paifang(B, f, x, z, w, h, color) {
      var col = color || P.red;
      [-0.5, -0.17, 0.17, 0.5].forEach(function (k) { box(B, f, x + k * w, 0, z, 0.06, Math.abs(k) > 0.3 ? h * 0.78 : h, 0.06, col); box(B, f, x + k * w, 0, z, 0.1, 0.08, 0.1, P.stone); });
      box(B, f, x, h * 0.78, z, w * 1.04, 0.06, 0.07, P.redDark);
      box(B, f, x, h * 0.86, z + 0.04, w * 0.3, 0.1, 0.01, P.gold);
      roof(B, f, x, h, z, w * 0.42, 0.18, 0.1, P.tileDark, 0.06);
      roof(B, f, x - w * 0.34, h * 0.78, z, w * 0.36, 0.16, 0.08, P.tileDark, 0.05);
      roof(B, f, x + w * 0.34, h * 0.78, z, w * 0.36, 0.16, 0.08, P.tileDark, 0.05);
    }
    function bellTower(B, f, x, z, s, drum) {
      box(B, f, x, 0, z, 0.18 * s, 0.18 * s, 0.18 * s, P.stone);
      box(B, f, x, 0.18 * s, z, 0.13 * s, 0.14 * s, 0.13 * s, P.red);
      if (drum) cyl(B, f, x, 0.21 * s, z + 0.04 * s, 0.035 * s, 0.05 * s, 0xb8432e, 8);
      else ball(B, f, x, 0.25 * s, z, 0.03 * s, P.gold);
      roof(B, f, x, 0.32 * s, z, 0.22 * s, 0.22 * s, 0.08 * s, P.glazeG, 0.04 * s);
    }
    function pavilion(B, f, x, z, s) {
      box(B, f, x, 0, z, 0.24 * s, 0.04, 0.24 * s, P.stone);
      for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; cyl(B, f, x + Math.cos(a) * 0.1 * s, 0.04, z + Math.sin(a) * 0.1 * s, 0.012 * s, 0.2 * s, P.red, 5); }
      cone(B, f, x, 0.04 + 0.2 * s, z, 0.17 * s, 0.13 * s, P.tileDark, 6);
      ball(B, f, x, 0.04 + 0.34 * s, z, 0.018 * s, P.gold);
    }
    function screenWall(B, f, x, z, w) {
      box(B, f, x, 0, z, w, 0.04, 0.08, P.stone);
      box(B, f, x, 0.04, z, w * 0.94, 0.26, 0.05, P.red);
      box(B, f, x, 0.1, z + 0.027, w * 0.4, 0.12, 0.005, P.gold);
      roof(B, f, x, 0.3, z, w, 0.12, 0.06, P.tileDark, 0.04);
    }
    function incense(B, f, x, z) {
      cyl(B, f, x, 0, z, 0.05, 0.03, P.stoneDark, 8);
      cyl(B, f, x, 0.03, z, 0.045, 0.07, 0x6c5d4a, 8);
      cyl(B, f, x, 0.1, z, 0.06, 0.015, 0x5a4a3a, 8);
      cone(B, f, x, 0.115, z, 0.03, 0.05, 0x5a4a3a, 6);
    }
    function guildHall(B, lm) {
      var r = faceOf(lm.x, lm.y, lm.w, lm.h), L = lmStreet(lm);
      var f = { x: cellX(lm.x) + (lm.w - 1) / 2, y: groundY(lm.x, lm.y), z: cellZ(lm.y) + (lm.h - 1) / 2, r: r };
      var w = (r === 0 || r === Math.PI) ? lm.w : lm.h, d = (r === 0 || r === Math.PI) ? lm.h : lm.w;
      if (L.sf) { f = { x: L.f.x, y: f.y, z: L.f.z, r: L.f.r, sx: L.w, sz: L.d }; w = 1; d = 1; }
      var id = lm.id, temple = id === 'chenghuang';
      var GL = { shanshan: P.glazeG, yuwang: P.glazeB, wanshou: P.glazeG, pinglang: P.glazeB, henan: P.glazeG, chenghuang: P.glazeY }[id] || P.tile;
      var wallC = temple ? 0xb5503a : (id === 'shanshan' ? 0xd8b98a : id === 'pinglang' ? 0xe0cfa6 : P.plaster);
      box(B, f, 0, 0, 0, w - 0.04, 0.08, d - 0.04, P.stone);
      box(B, f, 0, 0.08, -d / 2 + 0.06, w - 0.1, 0.26, 0.06, wallC);
      box(B, f, -w / 2 + 0.06, 0.08, 0, 0.06, 0.26, d - 0.1, wallC);
      box(B, f, w / 2 - 0.06, 0.08, 0, 0.06, 0.26, d - 0.1, wallC);
      box(B, f, -w / 4 - 0.1, 0.08, d / 2 - 0.06, w / 2 - 0.26, 0.26, 0.06, wallC);
      box(B, f, w / 4 + 0.1, 0.08, d / 2 - 0.06, w / 2 - 0.26, 0.26, 0.06, wallC);
      [[0, -d / 2 + 0.06, w - 0.06, 0.1], [-w / 2 + 0.06, 0, 0.1, d - 0.06], [w / 2 - 0.06, 0, 0.1, d - 0.06]].forEach(function (q) { box(B, f, q[0], 0.34, q[1], q[2], 0.03, q[3], P.tileDark); });
      var hz = -d * 0.2, big = id === 'shanshan' || id === 'pinglang' || temple;
      box(B, f, 0, 0.08, hz, w * 0.66, 0.1, d * 0.34, P.stoneDark);
      box(B, f, 0, 0.18, hz - 0.02, w * 0.54, 0.34, d * 0.24, temple ? 0xc9523c : P.wallWarm);
      for (var i = 0; i < 4; i++) cyl(B, f, -w * 0.21 + i * w * 0.14, 0.18, hz + d * 0.11, 0.018, 0.34, P.red, 6);
      roof(B, f, 0, 0.52, hz, w * 0.7, d * 0.4, 0.17, GL, 0.1);
      if (big) { box(B, f, 0, 0.64, hz, w * 0.36, 0.1, d * 0.18, P.redDark); roof(B, f, 0, 0.74, hz, w * 0.5, d * 0.28, 0.17, GL, 0.09); }
      if (id === 'shanshan') {
        paifang(B, f, 0, d / 2 - 0.16, w * 0.46, 0.6, 0x9c3a26);
        stage(B, f, 0, d * 0.2, w * 0.34, d * 0.2, GL);
        bellTower(B, f, -w * 0.36, d * 0.08, 0.9, false);
        bellTower(B, f, w * 0.36, d * 0.08, 0.9, true);
      } else if (id === 'yuwang') {
        box(B, f, 0, 0.08, d / 2 - 0.08, 0.3, 0.3, 0.14, P.red);
        roof(B, f, 0, 0.38, d / 2 - 0.08, 0.42, 0.28, 0.1, GL, 0.08);
        stage(B, f, 0, d * 0.12, w * 0.3, d * 0.16, GL);
      } else if (id === 'wanshou') {
        box(B, f, 0, 0.08, d / 2 - 0.08, 0.32, 0.34, 0.14, P.red);
        roof(B, f, 0, 0.42, d / 2 - 0.08, 0.48, 0.28, 0.14, GL, 0.08);
        pavilion(B, f, 0, d * 0.14, 1);
      } else if (id === 'pinglang') {
        box(B, f, 0, 0.08, d / 2 - 0.08, 0.3, 0.3, 0.14, P.red);
        roof(B, f, 0, 0.38, d / 2 - 0.08, 0.46, 0.28, 0.13, GL, 0.08);
        hall(B, f, 0, d * 0.14, w * 0.48, d * 0.14, 0.24, { y: 0.08, rise: 0.12, wall: P.wallWarm, roof: P.tile });
      } else if (id === 'henan') {
        box(B, f, 0, 0.08, d / 2 - 0.08, 0.28, 0.3, 0.14, P.red);
        roof(B, f, 0, 0.38, d / 2 - 0.08, 0.42, 0.26, 0.12, GL, 0.08);
        stage(B, f, 0, d * 0.14, w * 0.26, d * 0.14, GL);
      } else if (temple) {
        box(B, f, 0, 0.08, d / 2 - 0.08, 0.3, 0.32, 0.14, P.redDark);
        roof(B, f, 0, 0.4, d / 2 - 0.08, 0.46, 0.28, 0.13, GL, 0.08);
        screenWall(B, f, 0, d * 0.26, w * 0.42);
        flagpole(B, f, -w * 0.32, d * 0.3, 0xd8b23a);
        flagpole(B, f, w * 0.32, d * 0.3, 0xd8b23a);
        incense(B, f, 0, d * 0.1);
      }
    }
    function market(B, lm) {
      var L = lmStreet(lm);
      var f = L.sf ? { x: L.f.x, y: L.bx.top, z: L.f.z, r: L.f.r, sx: L.w / lm.w, sz: L.d / lm.h }
        : { x: cellX(lm.x) + (lm.w - 1) / 2, y: L.bx.top, z: cellZ(lm.y) + (lm.h - 1) / 2, r: 0 };
      box(B, f, 0, 0, 0, lm.w - 0.04, 0.04, lm.h - 0.04, P.slab);
      var n = 0;
      for (var row = 0; row < 2; row++) for (var k = 0; k < 4; k++) {
        var sx = -lm.w / 2 + 0.55 + k * ((lm.w - 1.1) / 3), sz = -0.45 + row * 0.9;
        var cc = P.cloth[n++ % P.cloth.length];
        [[-0.22, -0.18], [0.22, -0.18], [-0.22, 0.18], [0.22, 0.18]].forEach(function (p) { cyl(B, f, sx + p[0], 0.04, sz + p[1], 0.015, 0.38, P.wood, 4); });
        roof(B, f, sx, 0.4, sz, 0.56, 0.5, 0.14, cc, 0.03);
        box(B, f, sx, 0.04, sz + 0.12, 0.42, 0.16, 0.14, P.woodLight);
      }
      var half = L.d / 2;
      var pf = { x: f.x + Math.sin(f.r) * (half - 0.25), y: f.y, z: f.z + Math.cos(f.r) * (half - 0.25), r: f.r };
      paifang(B, pf, 0, 0, 1.35, 0.82, P.red);
    }
    function steleSmall(B, f) {
      cyl(B, f, 0, 0, 0, 0.44, 0.05, P.stone, 14);
      box(B, f, 0, 0.05, 0, 0.16, 0.06, 0.1, P.stoneDark);
      box(B, f, 0, 0.11, 0, 0.11, 0.36, 0.05, 0x8f8a7c);
      [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]].forEach(function (p) { cyl(B, f, p[0], 0.05, p[1], 0.02, 0.42, P.red, 6); });
      roof(B, f, 0, 0.47, 0, 0.66, 0.66, 0.17, P.tileDark, 0.08);
    }
    function buildCheckpoint(B, gate, lot, pick) {
      var assets = window.JZGMapModels;
      var gateId = 'CityGate_01_OpenRoad', wallId = 'CityWall_8m_LOD1';
      var gateSize = assets.size(gateId), wallSize = assets.size(wallId);
      var nearby = nearestRoad(gate.x, gate.y);
      var road = nearby && nearby.d < 0.36 && nearby.rd.name === gate.road ? nearby : null;
      var [x, z] = road ? road.p : [gate.x, gate.y];
      var angle = gate.angle;
      if (road) {
        var candidate = Math.atan2(road.t[0], road.t[1]);
        angle = Math.cos(angle - candidate) < 0 ? candidate + Math.PI : candidate;
      }
      var roadWidth = road ? road.rd.w : 0.54;
      var gateWidth = (roadWidth + 0.14) * gateSize[0] / 3.60;
      var scale = Math.max(1.46, roadWidth * 2.8) / gateSize[0];
      var top = rv(x, z, 0.043)[1] - 0.37 * scale;
      var footprints = [];
      var place = function (id, cx, cz, width, depth) {
        var model = { x: wx(cx), z: wz(cz), y: top, r: angle, sx: width, sz: depth, fitWidth: true };
        assets.place(B, id, model, pick);
        footprints.push(model);
      };
      place(gateId, x, z, gateWidth, gateSize[2] * scale);
      for (var side of [-1, 1]) {
        var dx = Math.cos(angle) * side, dz = -Math.sin(angle) * side;
        for (var factor of [1, 0.75, 0.52]) {
          var wallWidth = wallSize[0] * scale * factor, depth = wallSize[2] * scale;
          var offset = (gateWidth + wallWidth) / 2 - 0.058;
          var cx = x + dx * offset, cz = z + dz * offset;
          var wing = { x: wx(cx), z: wz(cz), r: angle, sx: wallWidth, sz: depth };
          if (lot && footprintsOverlap(lot, wing)) continue;
          var endX = cx + dx * wallWidth / 2, endZ = cz + dz * wallWidth / 2;
          if ([terr(Math.floor(cx), Math.floor(cz)), terr(Math.floor(endX), Math.floor(endZ))]
              .some(function (t) { return t === 'water' || t === 'bridge'; })) continue;
          place(wallId, cx, cz, wallWidth, depth);
          stoneFooting(B, { x: wing.x, z: wing.z, y: top, r: angle }, wallWidth, depth * 0.83, 0x8c8a7d);
          break;
        }
      }
      return footprints;
    }
    function footprintsOverlap(a, b) {
      var axes = function (r) { return [[Math.cos(r), -Math.sin(r)], [Math.sin(r), Math.cos(r)]]; };
      var aa = axes(a.r), ba = axes(b.r), dot = function (v, v2) { return v[0] * v2[0] + v[1] * v2[1]; };
      var delta = [b.x - a.x, b.z - a.z];
      return aa.concat(ba).every(function (axis) {
        var reach = (Math.abs(dot(aa[0], axis)) * a.sx + Math.abs(dot(aa[1], axis)) * a.sz +
          Math.abs(dot(ba[0], axis)) * b.sx + Math.abs(dot(ba[1], axis)) * b.sz) / 2;
        return Math.abs(dot(delta, axis)) < reach + 0.04;
      });
    }
    function foundationPoint(f, x, z) {
      var ca = Math.cos(f.r), sa = Math.sin(f.r);
      return [f.x + x * ca + z * sa, f.z - x * sa + z * ca];
    }
    function footingHeight(f, width, depth) {
      var top = -Infinity;
      for (var i = -2; i <= 2; i++) for (var j = -2; j <= 2; j++) {
        var p = foundationPoint(f, i * width / 4, j * depth / 4);
        top = Math.max(top, surfaceHeight(p[0] + W / 2, p[1] + H / 2));
      }
      return top + 0.025;
    }
    function stoneFooting(B, f, width, depth, stone, margin) {
      margin = margin || 0;
      var corners = [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]];
      var outer = corners.map(function (p) { return [p[0] + Math.sign(p[0]) * margin, p[1] + Math.sign(p[1]) * margin]; });
      for (var edge = 0; edge < 4; edge++) {
        var a = corners[edge], b = corners[(edge + 1) % 4];
        var oa = outer[edge], ob = outer[(edge + 1) % 4];
        var stones = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.28);
        var previous;
        for (var i = 0; i <= stones; i++) {
          var t = i / stones;
          var x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
          var p = foundationPoint(f, x, z);
          var px = foundationPoint(f, oa[0] + (ob[0] - oa[0]) * t, oa[1] + (ob[1] - oa[1]) * t);
          var ground = Math.min(f.y, surfaceHeight(px[0] + W / 2, px[1] + H / 2) - 0.018);
          var rise = f.y - ground;
          var point = { top: [p[0], f.y, p[1]], ground: [px[0], ground, px[1]] };
          var step = Math.min(0.14, rise * 0.27);
          point.ledge = [p[0], f.y - step, p[1]];
          point.berm = [(p[0] + px[0]) * 0.5, ground + rise * 0.45, (p[1] + px[1]) * 0.5];
          if (previous && f.y - Math.min(ground, previous.ground[1]) > 0.018) {
            var tone = tint(stone, 0.92 + hash(edge, i) * 0.12);
            quad(B, previous.top, point.top, point.ledge, previous.ledge, tone);
            quad(B, previous.ledge, point.ledge, point.berm, previous.berm, lerpHex(tone, P.loess, 0.20));
            quad(B, previous.berm, point.berm, point.ground, previous.ground, lerpHex(tone, P.grassDeep, 0.36));
          }
          previous = point;
        }
      }
    }
    function landmarkRoad(lm, frame, depth) {
      var run = depth / 2 - 0.04;
      for (var step = 0.12; step <= 1.2; step += 0.12) {
        var p = foundationPoint(frame, 0, run + step);
        var x = p[0] + W / 2, z = p[1] + H / 2;
        var c = cell(Math.floor(x), Math.floor(z));
        if (!c || ['water', 'bridge', 'dock', 'mountain'].includes(c.terrain) || c.owner ||
            (c.landmark && c.landmark !== lm.id)) return null;
        if (roadGap([x, z]) <= 0.07) return roadH(x, z) + 0.038;
      }
      return null;
    }
    function compoundBesideGate(frame, size, gateParts) {
      var maxScale = Math.min(frame.sx / size[0], frame.sz / size[2]);
      for (var factor of [1, 0.91, 0.82, 0.73, 0.64]) {
        var sx = size[0] * maxScale * factor, sz = size[2] * maxScale * factor;
        var dx = (frame.sx - sx) / 2, dz = (frame.sz - sz) / 2;
        for (var [x, z] of [[0, 0], [-dx, 0], [dx, 0], [0, -dz], [0, dz], [-dx, -dz], [dx, -dz], [-dx, dz], [dx, dz]]) {
          var p = foundationPoint(frame, x, z);
          var candidate = { x: p[0], z: p[1], y: frame.y, r: frame.r, sx: sx, sz: sz };
          if (!gateParts.some(function (part) { return footprintsOverlap(part, candidate); })) return candidate;
        }
      }
      return null;
    }
    function buildLandmark(B, lm) {
      var street = lmStreet(lm), assets = window.JZGMapModels, model = assets.landmark(lm.id);
      var footprint = lm.kind === 'capital' ? 0.94 : lm.checkpoint ? 0.94 : 0.97;
      var frame = Object.assign({}, street.f, { sx: street.w * footprint, sz: street.d * footprint });
      var size = assets.size(model);
      if (size && lm.kind === 'guild') {
        frame = expandStreetFootprint(street.bx, frame);
        var hallFootprint = fitNpcFootprint(modelFootprint(model, size, frame.sx, frame.sz, Infinity), size, frame.sx, frame.sz);
        if (street.sf) [frame.x, frame.z] = foundationPoint(frame, 0, (frame.sz - hallFootprint.depth) / 2);
        frame.sx = hallFootprint.width;
        frame.sz = hallFootprint.depth;
        frame.fitWidth = true;
        frame.sy = hallFootprint.height;
      }
      var pick = { x: lm.x, y: lm.y, district: lm.sector };
      var checkpoint = lm.checkpoint && buildCheckpoint(B, lm.checkpoint, frame, pick);
      if (size) {
        if (checkpoint) {
          var compoundFrame = compoundBesideGate(frame, size, checkpoint);
          if (!compoundFrame) {
            model = 'Build_Watchtower_01';
            size = assets.size(model);
            compoundFrame = compoundBesideGate(frame, size, checkpoint);
          }
          frame = compoundFrame;
          if (!frame) return;
        }
        var scale = Math.min(frame.sx / size[0], frame.sz / size[2]);
        var width = frame.fitWidth ? frame.sx : size[0] * scale, depth = frame.fitWidth ? frame.sz : size[2] * scale;
        frame.y = footingHeight(frame, width, depth);
        var roadY = landmarkRoad(lm, frame, depth);
        if (roadY != null) frame.y = Math.max(frame.y, Math.min(frame.y + 0.35, roadY + 0.015));
        assets.place(B, model, frame, pick);
        var shoulder = lm.kind === 'capital' ? Math.min(0.40, Math.min(street.w - width, street.d - depth) * 0.4) : 0;
        stoneFooting(B, frame, width * 0.985, depth * 0.985, 0xa69d89, shoulder);
        return;
      }
      if (lm.kind === 'capital') commandCitadel(B, lm);
      else if (lm.kind === 'pass') passGate(B, lm);
      else if (lm.id === 'market') market(B, lm);
      else if (lm.id === 'sanshengbei') {
        var f = { x: cellX(lm.x) + (lm.w - 1) / 2, y: groundY(lm.x, lm.y), z: cellZ(lm.y) + (lm.h - 1) / 2, r: 0 };
        steleSmall(B, f);
      } else guildHall(B, lm);
    }
    function buildLandmarks(B) {
      var region = VIEW_PRESETS[activeRegion];
      BASE.landmarks.forEach(function (lm) {
        if (inActiveRegion(lm.sector) || (lm.x + lm.w >= region.minX - 8 && lm.x <= region.maxX + 8 &&
          lm.y + lm.h >= region.minY - 8 && lm.y <= region.maxY + 8)) buildLandmark(B, lm);
      });
    }
    function rebuildLandmarks() {
      while (S.landmarkGroup.children.length) {
        var old = S.landmarkGroup.children.pop();
        old.traverse(function (ch) {
          if (ch.isInstancedMesh) ch.dispose();
          else if (ch.isMesh && ch.geometry) ch.geometry.dispose();
        });
      }
      var B = new Batch();
      buildLandmarks(B);
      window.JZGMapModels.attach(S.landmarkGroup, B);
      if (B.p.length) S.landmarkGroup.add(spatialMesh(B.mesh(S.mat), 24));
      if (S.renderer) S.renderer.shadowMap.needsUpdate = true;
      S.dirty = true;
    }

    /* ================================================================
     * 玩家地块建筑建模（全部严密限定在变形地块帧 f.sx × f.sz 内，且子构件不变形压扁）
     *   - camp: 军营寨堡 / watchtower: 箭楼哨塔 / fort: 要塞军堡
     *   - granary: 屯粮仓廒 / workshop: 兵甲铁坊 / shop: 古镇商铺 / courtyard: 中式合院
     * ================================================================ */
    function rowBuilding(B, c, f, nw, nd) {
      box(B, f, 0, 0, 0, 0.94, 0.02, 0.94, 0xd9ccb0);
      var ux = f.sx / nw, uz = f.sz / nd;
      var front = (nd - 1) / 2;
      for (var i = 0; i < nw; i++) {
        var g = sub(f, (-(nw - 1) / 2 + i) * ux, front * uz);
        g.sx = ux; g.sz = uz;
        var cc = Object.assign({}, c, { _tall: i % 2 === 1 || nw === 1, _var: i });
        unitBuilding(B, cc, g);
        if (i > 0) {
          var hwFrame = sub(f, (-(nw - 1) / 2 + i - 0.5) * ux, front * uz);
          hwFrame.sx = ux; hwFrame.sz = uz;
          horseWall(B, hwFrame, 0, 0, 0.62, 0.6, 2);
        }
      }
      for (var j = 1; j < nd; j++) {
        var lz = front - j;
        for (i = 0; i < nw; i++) {
          var h = sub(f, (-(nw - 1) / 2 + i) * ux, lz * uz);
          h.sx = ux; h.sz = uz;
          box(B, h, 0, 0, 0, 0.96, 0.02, 0.96, 0xcfc3a6);
          if (j === nd - 1) {
            hall(B, h, 0, -0.18, 0.86, 0.46, 0.34, { rise: 0.2, wall: tint(P.wall, 0.97 + hash(i, j) * 0.05), roof: tint(P.tile, 0.92 + hash(j, i) * 0.14) });
            if (i === 0 || i === nw - 1) horseWall(B, h, (i === 0 ? -1 : 1) * 0.44, -0.18, 0.46, 0.34, 2);
          } else {
            if ((i + j) % 2 === 0) tree(B, h.x, h.y, h.z, 0.7, 'round');
            else { cyl(B, h, 0, 0, 0, 0.09, 0.08, P.stone, 8); cyl(B, h, 0, 0.08, 0, 0.06, 0.005, 0x3d5f6a, 8); }
          }
        }
      }
      if (nd >= 2) {
        var ca = Math.cos(f.r), sa = Math.sin(f.r), depth = (nd - 1) * f.sz / nd;
        [-1, 1].forEach(function (e) {
          var lx = e * (f.sx / 2 - 0.03), lz = -f.sz / 2 + depth / 2;
          box(B, { x: f.x + ca * lx + sa * lz, y: f.y, z: f.z - sa * lx + ca * lz, r: f.r }, 0, 0, 0, 0.04, 0.24, depth, P.plaster);
        });
        var bz = -f.sz / 2 + 0.03;
        box(B, { x: f.x + sa * bz, y: f.y, z: f.z + ca * bz, r: f.r }, 0, 0, 0, f.sx - 0.04, 0.24, 0.04, P.plaster);
        box(B, { x: f.x + sa * bz, y: f.y, z: f.z + ca * bz, r: f.r }, 0, 0.24, 0, f.sx, 0.025, 0.08, P.tileDark);
      }
    }

    function unitBuilding(B, c, f) {
      var Wb = f.sx || 1, Db = f.sz || 1;
      var g = { x: f.x, y: f.y, z: f.z, r: f.r }; // 非缩放坐标系：保证圆塔、帐篷、坡屋顶比例严谨不变形！
      var fac = D.FACTIONS[c.faction] || D.FACTIONS.neutral;
      var fCol = fac.color;
      var minDim = Math.min(Wb, Db);

      /* --- 1. 军营寨堡 (camp)：尖桩木栅 + 营门双望楼 + 八角中军大帐 + 行军营帐 + 篝火帅旗 --- */
      if (c.shop === 'camp') {
        box(B, g, 0, 0, 0, Wb - 0.04, 0.025, Db - 0.04, 0xcab892);
        var pw = Wb / 2 - 0.07, pd = Db / 2 - 0.07;
        // 木栅四面围合，正面中央留寨门
        var gap = Math.min(0.42, Wb * 0.34);
        var stakeStep = 0.11;
        // 后墙木栅
        for (var sx = -pw; sx <= pw; sx += stakeStep) cyl(B, g, sx, 0.02, -pd, 0.024, 0.20, P.woodDark, 5);
        box(B, g, 0, 0.12, -pd, pw * 2, 0.025, 0.03, P.wood);
        // 左右木栅
        for (var sz = -pd; sz <= pd; sz += stakeStep) {
          cyl(B, g, -pw, 0.02, sz, 0.024, 0.20, P.woodDark, 5);
          cyl(B, g, pw, 0.02, sz, 0.024, 0.20, P.woodDark, 5);
        }
        box(B, g, -pw, 0.12, 0, 0.03, 0.025, pd * 2, P.wood);
        box(B, g, pw, 0.12, 0, 0.03, 0.025, pd * 2, P.wood);
        // 前墙木栅 + 营门双望楼
        for (sx = -pw; sx <= pw; sx += stakeStep) {
          if (Math.abs(sx) < gap / 2) continue;
          cyl(B, g, sx, 0.02, pd, 0.024, 0.20, P.woodDark, 5);
        }
        [-gap / 2 - 0.04, gap / 2 + 0.04].forEach(function (tx) {
          box(B, g, tx, 0.02, pd, 0.14, 0.34, 0.14, P.wood);
          box(B, g, tx, 0.36, pd, 0.17, 0.03, 0.17, P.woodDark);
          roof(B, g, tx, 0.39, pd, 0.22, 0.22, 0.09, P.tileDark, 0.04);
        });
        box(B, g, 0, 0.28, pd, gap + 0.12, 0.05, 0.05, fCol);

        // 中军大帐（偏后正中）
        var tentR = Math.min(0.32, minDim * 0.24);
        var czTent = -Db * 0.12;
        cyl(B, g, 0, 0.02, czTent, tentR, 0.22, 0xf2ead6, 8);
        cyl(B, g, 0, 0.16, czTent, tentR + 0.015, 0.04, fCol, 8);
        cone(B, g, 0, 0.24, czTent, tentR + 0.05, 0.22, 0xeadcc0, 8);
        ball(B, g, 0, 0.47, czTent, 0.028, P.gold);

        // 左右行军小帐篷（按地块宽深排布）
        var sideX = Math.max(tentR + 0.18, Wb * 0.30);
        if (Wb > 1.25) {
          [-1, 1].forEach(function (s) {
            [-Db * 0.18, Db * 0.16].forEach(function (tz) {
              if (Math.abs(tz) + 0.18 > pd) return;
              box(B, g, s * sideX, 0.02, tz, 0.24, 0.11, 0.18, 0xe8dec6);
              roof(B, g, s * sideX, 0.13, tz, 0.28, 0.22, 0.10, tint(fCol, 0.85), 0.01);
            });
          });
        }
        // 中央篝火 + 营旗
        cyl(B, g, 0, 0.02, Db * 0.20, 0.07, 0.03, P.stoneDark, 7);
        cone(B, g, 0, 0.05, Db * 0.20, 0.04, 0.09, P.fire, 5);
        var sm = sub(g, 0, Db * 0.20); S.chimneys.push(sm.x, g.y + 0.16, sm.z);
        flagpole(B, g, gap / 2 + 0.14, pd - 0.10, fCol, 0.72);
        return;
      }

      /* --- 2. 箭楼哨塔 (watchtower)：收分砖石基座 + 三层木构飞檐箭楼 + 拒马旗 --- */
      if (c.shop === 'watchtower') {
        box(B, g, 0, 0, 0, Wb - 0.05, 0.025, Db - 0.05, P.stone);
        var tw = Math.min(0.62, minDim * 0.56);
        // 底层石基 + 中层青砖台 + 上层暗木飞檐箭楼
        box(B, g, 0, 0.02, 0, tw, 0.20, tw, P.stoneDark);
        box(B, g, 0, 0.22, 0, tw * 0.86, 0.26, tw * 0.86, P.brick);
        box(B, g, 0, 0.48, 0, tw * 0.96, 0.04, tw * 0.96, P.woodDark);
        box(B, g, 0, 0.52, 0, tw * 0.76, 0.24, tw * 0.76, P.red);
        [-1, 1].forEach(function (sx) {
          [-1, 1].forEach(function (sz) {
            cyl(B, g, sx * tw * 0.38, 0.52, sz * tw * 0.38, 0.02, 0.24, P.redDark, 5);
          });
        });
        roof(B, g, 0, 0.76, 0, tw * 1.15, tw * 1.15, 0.20, P.tileDark, 0.10);
        // 门口木拒马与哨旗
        box(B, g, 0, 0.02, Db / 2 - 0.12, Math.min(0.45, Wb * 0.55), 0.07, 0.07, P.woodDark, 0.15);
        flagpole(B, g, tw * 0.45, tw * 0.42, fCol, 0.86);
        return;
      }

      /* --- 3. 要塞军堡 (fort)：贴合地块的砖石堡垒（城垛围墙 + 四角碉台 + 军议正厅） --- */
      if (c.shop === 'fort') {
        box(B, g, 0, 0, 0, Wb - 0.03, 0.05, Db - 0.03, P.stone);
        var fw = Wb - 0.08, fd = Db - 0.08, wh = 0.24;
        box(B, g, 0, 0.05, -fd / 2 + 0.04, fw, wh, 0.08, P.brick);
        box(B, g, -fw / 2 + 0.04, 0.05, 0, 0.08, wh, fd, P.brick);
        box(B, g, fw / 2 - 0.04, 0.05, 0, 0.08, wh, fd, P.brick);
        var fg = Math.min(0.42, fw * 0.34);
        var wSide = Math.max(0.14, (fw - fg) / 2);
        box(B, g, -(fg + wSide) / 2, 0.05, fd / 2 - 0.04, wSide, wh, 0.08, P.brick);
        box(B, g, (fg + wSide) / 2, 0.05, fd / 2 - 0.04, wSide, wh, 0.08, P.brick);
        // 四角墩台
        [-1, 1].forEach(function (sx) {
          [-1, 1].forEach(function (sz) {
            box(B, g, sx * (fw / 2 - 0.07), 0.05, sz * (fd / 2 - 0.07), 0.18, wh + 0.08, 0.18, P.brickDark);
          });
        });
        // 门楼 + 内院军厅
        box(B, g, 0, 0.05, fd / 2 - 0.04, fg + 0.08, wh + 0.06, 0.12, P.stoneDark);
        box(B, g, 0, 0.05, fd / 2 - 0.01, fg * 0.6, wh * 0.72, 0.14, P.redDark);
        roof(B, g, 0, 0.05 + wh + 0.06, fd / 2 - 0.04, fg + 0.24, 0.24, 0.10, P.tileDark, 0.05);
        var innerW = Math.max(0.38, fw - 0.36), innerD = Math.max(0.32, fd * 0.36);
        hall(B, { x: g.x, y: g.y + 0.05, z: g.z, r: g.r }, 0, -fd * 0.16, innerW, innerD, 0.26, { wall: P.wallWarm, roof: P.tileDark, rise: 0.15 });
        flagpole(B, g, fw / 2 - 0.16, fd / 2 - 0.16, fCol, 0.80);
        return;
      }

      /* --- 4. 屯粮仓廒 (granary)：矮院墙 + 双座（或单座）圆筒大粮仓与通风气楼 --- */
      if (c.shop === 'granary') {
        box(B, g, 0, 0, 0, Wb - 0.04, 0.03, Db - 0.04, 0xd8cab0);
        var numC = Wb >= 1.25 ? 2 : 1;
        var rad = Math.min(0.28, minDim * 0.25);
        var xs = numC === 2 ? [-Wb * 0.24, Wb * 0.24] : [0];
        xs.forEach(function (cx) {
          cyl(B, g, cx, 0.03, -Db * 0.08, rad, 0.08, P.stoneDark, 12);
          cyl(B, g, cx, 0.11, -Db * 0.08, rad * 0.94, 0.28, P.wallWarm, 12);
          cone(B, g, cx, 0.39, -Db * 0.08, rad + 0.06, 0.18, P.tileDark, 12);
          // 顶部通风小气楼
          cyl(B, g, cx, 0.54, -Db * 0.08, rad * 0.28, 0.06, P.wood, 8);
          cone(B, g, cx, 0.60, -Db * 0.08, rad * 0.38, 0.07, P.tile, 8);
        });
        // 晒谷草垛 + 护仓小屋 + 旗帜
        [-0.22, -0.05].forEach(function (hx) { cyl(B, g, hx, 0.03, Db * 0.26, 0.07, 0.09, P.straw, 8); cone(B, g, hx, 0.12, Db * 0.26, 0.075, 0.06, tint(P.straw, 0.92), 8); });
        if (Db > 1.2) hall(B, { x: g.x, y: g.y + 0.03, z: g.z, r: g.r }, 0.24, Db * 0.24, Math.min(0.55, Wb * 0.38), 0.28, 0.18, { wall: P.plaster, roof: P.tile, rise: 0.10 });
        flagpole(B, g, Wb / 2 - 0.14, Db / 2 - 0.14, fCol, 0.66);
        return;
      }

      /* --- 5. 兵甲铁坊 (workshop)：锻造长棚 + 石砌冶炼高炉 + 发光炉膛与炊烟 --- */
      if (c.shop === 'workshop') {
        box(B, g, 0, 0, 0, Wb - 0.04, 0.03, Db - 0.04, 0x9b9282);
        var sw = Math.min(0.75, Wb * 0.58), sd = Math.min(0.46, Db * 0.48);
        hall(B, { x: g.x, y: g.y + 0.03, z: g.z, r: g.r }, -Wb * 0.10, -Db * 0.06, sw, sd, 0.26, { wall: 0xb98d5e, roof: P.tileDark, rise: 0.15 });
        // 石砌冶炼高炉
        var fx = Wb * 0.26, fz = -Db * 0.10;
        box(B, g, fx, 0.03, fz, 0.22, 0.22, 0.22, P.stoneDark);
        box(B, g, fx, 0.25, fz, 0.14, 0.36, 0.14, P.brickDark);
        box(B, g, fx, 0.05, fz + 0.115, 0.10, 0.10, 0.02, P.fire);
        var ch = sub(g, fx, fz); S.chimneys.push(ch.x, g.y + 0.64, ch.z);
        // 矿石堆与水冷木桶
        ball(B, g, -Wb * 0.24, 0.06, Db * 0.24, 0.07, P.iron, 0.7);
        cyl(B, g, 0.12, 0.03, Db * 0.24, 0.06, 0.11, P.wood, 8);
        flagpole(B, g, Wb / 2 - 0.12, Db / 2 - 0.12, fCol, 0.64);
        return;
      }

      /* --- 6. 中式合院 (courtyard)：三房合院 + 马头墙 + 院门绿树 --- */
      if (c.shop === 'courtyard') {
        var cw = Wb - 0.06, cd = Db - 0.06;
        box(B, g, 0, 0, 0, cw, 0.03, cd, 0xd9ccb0);
        // 四周青砖白灰院墙
        box(B, g, 0, 0.03, -cd / 2 + 0.03, cw, 0.20, 0.05, P.plaster);
        box(B, g, -cw / 2 + 0.03, 0.03, 0, 0.05, 0.20, cd, P.plaster);
        box(B, g, cw / 2 - 0.03, 0.03, 0, 0.05, 0.20, cd, P.plaster);
        box(B, g, 0, 0.03, cd / 2 - 0.03, cw, 0.16, 0.05, P.plaster);
        // 门楼
        box(B, g, 0, 0.03, cd / 2 - 0.03, 0.20, 0.24, 0.08, P.redDark);
        roof(B, g, 0, 0.27, cd / 2 - 0.03, 0.30, 0.14, 0.07, P.tileDark, 0.04);
        // 正房三间 + 左右厢房
        var hw = cw - 0.12, hd = Math.min(0.42, cd * 0.38);
        hall(B, { x: g.x, y: g.y + 0.03, z: g.z, r: g.r }, 0, -cd / 2 + hd / 2 + 0.08, hw, hd, 0.28, { wall: P.wall, roof: P.tile, rise: 0.16 });
        if (cd >= 1.1 && cw >= 1.1) {
          [-1, 1].forEach(function (s) {
            var wf = sub({ x: g.x, y: g.y + 0.03, z: g.z, r: g.r }, s * (cw / 2 - 0.18), 0.04);
            wf.r = g.r + (s > 0 ? -Math.PI / 2 : Math.PI / 2);
            hall(B, wf, 0, 0, cd * 0.36, 0.22, 0.22, { wall: P.wallWarm, roof: P.tile, rise: 0.10 });
          });
        }
        tree(B, g.x, g.y + 0.03, g.z + 0.08, 0.45, 'round');
        return;
      }

      /* --- 7. 古镇商铺 (shop / 默认铺面)：沿街敞开柜台、金字匾额、红灯笼、招幌、马头墙 --- */
      var sc = lookOf(c);
      var hk = hash(Math.round(f.x * 7), Math.round(f.z * 7));
      sc = Object.assign({}, sc, { roof: tint(sc.roof || P.tile, 0.9 + hk * 0.18), wall: tint(sc.wall || P.wall, 0.97 + hash(Math.round(f.z * 5), Math.round(f.x * 5)) * 0.05) });
      box(B, f, 0, 0, 0, 0.88, 0.02, 0.88, 0xd9ccb0);
      if (c._street) { var dz0 = 0.07 * (f.sz || 1); f = Object.assign({}, f, { x: f.x + Math.sin(f.r) * dz0, z: f.z + Math.cos(f.r) * dz0 }); }
      if (c._tall) {
        hall(B, f, 0, -0.06, 0.86, 0.6, 0.3, { wall: sc.wall, roof: sc.roof, rise: 0.08, lift: 0.05 });
        box(B, f, 0, 0.34, -0.06, 0.8, 0.3, 0.52, sc.wall);
        box(B, f, 0, 0.34, 0.215, 0.82, 0.03, 0.06, P.wood);
        box(B, f, 0, 0.4, 0.24, 0.82, 0.07, 0.015, P.woodLight);
        [-0.36, -0.12, 0.12, 0.36].forEach(function (px) { box(B, f, px, 0.34, 0.24, 0.025, 0.14, 0.025, P.wood); });
        [-0.24, 0, 0.24].forEach(function (px) { box(B, f, px, 0.44, 0.2, 0.12, 0.13, 0.015, 0x5b4a3a); });
        roof(B, f, 0, 0.64, -0.06, 0.94, 0.66, 0.24, sc.roof, 0.11);
        box(B, f, 0, 0.0, 0.27, 0.66, 0.12, 0.08, P.woodLight);
      } else {
        hall(B, f, 0, -0.08, 0.84, 0.56, 0.32, { wall: sc.wall, roof: sc.roof, rise: 0.14, lift: 0.07 });
        box(B, f, 0, 0.32, -0.1, 0.74, 0.26, 0.44, sc.wall);
        box(B, f, -0.2, 0.4, 0.125, 0.14, 0.1, 0.02, 0x5b4a3a);
        box(B, f, 0.2, 0.4, 0.125, 0.14, 0.1, 0.02, 0x5b4a3a);
        roof(B, f, 0, 0.58, -0.1, 0.86, 0.56, 0.22, sc.roof, 0.1);
        box(B, f, 0, 0.0, 0.25, 0.6, 0.12, 0.08, P.woodLight);
        cyl(B, f, -0.38, 0, 0.32, 0.016, 0.8, P.wood, 4);
        box(B, f, -0.3, 0.5, 0.32, 0.14, 0.3, 0.016, fCol || P.red);
        box(B, f, 0, 0.27, 0.205, 0.36, 0.06, 0.02, 0x3b2a1e);
        box(B, f, 0, 0.278, 0.214, 0.3, 0.04, 0.008, P.gold);
        horseWall(B, f, -0.43, -0.08, 0.56, 0.6, 2);
        horseWall(B, f, 0.43, -0.08, 0.56, 0.6, 2);
      }
      ball(B, f, 0.3, 0.3, 0.27, 0.045, P.red, 1.25);
    }

    var siteGeometries = new Map();
    function siteBuilding(B, c, f) {
      var model = D.SITE_MODELS[c.shop].model;
      var faction = /^(streetfront|homestead|farmstead)$/.test(model) ? 'neutral' : c.faction;
      var key = model + ':' + faction;
      var geo = siteGeometries.get(key);
      if (!geo) {
        geo = M.buildThreeGeometry(T, model, D.FACTIONS[faction].color);
        siteGeometries.set(key, geo);
      }
      var bounds = geo.boundingBox;
      var size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3());
      var scale = 0.95 * Math.min(f.sx / size.x, f.sz / size.z);
      var rotation = f.r;
      if (c.shop === 'waterfort') {
        var waterDistance = Infinity, shore = null;
        for (var y = c.ay - 5; y <= c.ay + c.ph + 5; y++) for (var x = c.ax - 5; x <= c.ax + c.pw + 5; x++) {
          if (terr(x, y) !== 'water') continue;
          var dx = cellX(x) - f.x, dz = cellZ(y) - f.z, distance = Math.hypot(dx, dz);
          if (distance < waterDistance) { waterDistance = distance; shore = [dx, dz]; }
        }
        if (shore && shore[0] * Math.sin(rotation) + shore[1] * Math.cos(rotation) < 0) rotation += Math.PI;
      }
      var pose = new T.Matrix4().makeRotationY(rotation);
      pose.scale(new T.Vector3(scale, scale, scale));
      var offset = new T.Vector3(-center.x, -bounds.min.y, -center.z).applyMatrix4(pose);
      pose.setPosition(f.x + offset.x, f.y + offset.y, f.z + offset.z);
      B.add(geo, pose);
    }

    // 建筑风格按区域集中：主城区 (pbr) 统一用 P3 贴图砖木模型，村落/渡口/工矿 (proc) 统一用 P4 低多边形模型。
    var parcelStyles = new Map(BASE.npcPlots.concat(BASE.presetPlots, BASE.playerPlots).map(function (plot) {
      return [plot.pid, plot.architecture];
    }));
    function styleOf(c) { return parcelStyles.get(c.pid) === 'pbr' ? 'pbr' : 'proc'; }
    function streetFootprintFits(outline, frame, rect) {
      var [left, back, right, front] = rect;
      var corners = [[left, back], [right, back], [right, front], [left, front]].map(function ([x, z]) {
        var p = foundationPoint(frame, x, z);
        return [p[0] + W / 2, p[1] + H / 2];
      });
      if (!corners.every(function (p) { return insideConvexPolygon(p[0], p[1], outline); })) return false;
      for (var i = 0; i < corners.length; i++) {
        var a = corners[i], b = corners[(i + 1) % corners.length];
        var steps = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.14));
        for (var j = 0; j <= steps; j++) {
          var t = j / steps;
          if (roadGap([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], 0.072) < 0.072) return false;
        }
      }
      return true;
    }
    function streetFootprintFrame(frame, bounds) {
      var point = foundationPoint(frame, (bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2);
      return Object.assign({}, frame, { x: point[0], z: point[1], sx: bounds[2] - bounds[0], sz: bounds[3] - bounds[1] });
    }
    function expandStreetFootprint(bx, frame) {
      var outline = joinedParcelInset(parcelBoundary(bx), 0.032);
      var bounds = [-frame.sx / 2, -frame.sz / 2, frame.sx / 2, frame.sz / 2];
      var fits = function (rect) { return streetFootprintFits(outline, frame, rect); };
      // 同一路段用相同的路缘净距。地块边缘卡住时，只采用能完整落地的门面线。
      if (bx.streetAxis) {
        var [ox, oz, tx, tz, roadSide, halfWidth] = bx.streetAxis;
        var curb = foundationPoint(frame, 0, bounds[3]);
        var gap = roadSide * (tx * (curb[1] + H / 2 - oz) - tz * (curb[0] + W / 2 - ox)) - halfWidth;
        var possibleAdvance = Math.min(0.15, gap - 0.115);
        if (possibleAdvance > 0.001) for (var share of [1, 0.5]) {
          var trial = [bounds[0], bounds[1], bounds[2], bounds[3] + possibleAdvance * share];
          if (fits(trial)) { bounds = trial; break; }
        }
      }
      if (!fits(bounds)) {
        var safe = null;
        // 在原门面线收宽、收进深，路口空间不足时才整体往后退。
        for (var setback of [0, 0.06, 0.12]) {
          var front = bounds[3] - setback;
          for (var factor of [1, 0.9, 0.8, 0.7, 0.6]) {
            for (var dx of [0, 0.08, -0.08]) {
              var trial = [bounds[0] * factor + dx, front - frame.sz * factor, bounds[2] * factor + dx, front];
              if (fits(trial)) { safe = trial; break; }
            }
            if (safe) break;
          }
          if (safe) break;
        }
        var center = outline.reduce(function (sum, p) {
          return [sum[0] + p[0] / outline.length, sum[1] + p[1] / outline.length];
        }, [-frame.x - W / 2, -frame.z - H / 2]);
        var centerX = center[0] * Math.cos(frame.r) - center[1] * Math.sin(frame.r);
        var centerZ = center[0] * Math.sin(frame.r) + center[1] * Math.cos(frame.r);
        for (var factor of [1, 0.91, 0.82, 0.73, 0.64, 0.55]) {
          if (safe) break;
          for (var [dx, dz] of [[0, 0], [0, -0.08], [0.08, 0], [-0.08, 0],
            [0, -0.17], [0.12, -0.14], [-0.12, -0.14], [0, -0.30],
            [centerX * 0.55, centerZ * 0.55], [centerX, centerZ]]) {
            var trial = bounds.map(function (edge, i) { return edge * factor + (i % 2 ? dz : dx); });
            if (fits(trial)) { safe = trial; break; }
          }
        }
        // At a fork the smoothed road may cut across the nominal frontage.
        // Search the rest of the same parcel for the largest safe rectangle.
        if (!safe) {
          var ca = Math.cos(frame.r), sa = Math.sin(frame.r);
          var candidates = [];
          for (var y = bx.ay + 0.06; y < bx.ay + bx.ph; y += 0.10) {
            for (var x = bx.ax + 0.06; x < bx.ax + bx.pw; x += 0.10) {
              var rx = wx(x) - frame.x, rz = wz(y) - frame.z;
              if (insideConvexPolygon(x, y, outline) && roadGap([x, y], 0.072) >= 0.072) {
                candidates.push([rx * ca - rz * sa, rx * sa + rz * ca]);
              }
            }
          }
          candidates.sort(function (a, b) { return Math.hypot(...a) - Math.hypot(...b); });
          for (var ratio of [1, 0.86, 0.72, 0.58, 0.44, 0.32]) {
            for (var [u, v] of candidates) {
              var trial = bounds.map(function (edge, i) { return edge * ratio + (i % 2 ? v : u); });
              if (fits(trial)) { safe = trial; break; }
            }
            if (safe) break;
          }
        }
        if (!safe) return frame;
        bounds = safe;
      }
      // 门面固定后，大建筑只向两侧与地块内部扩大。
      for (var [side, extra] of [[0, -bx.pw], [2, bx.pw], [1, -Math.max(bx.ph, bx.pw)]]) {
        var start = bounds[side], can = 0, cannot = 1;
        for (var i = 0; i < 6; i++) {
          var amount = (can + cannot) / 2, candidate = bounds.slice();
          candidate[side] = start + extra * amount;
          if (fits(candidate)) can = amount;
          else cannot = amount;
        }
        bounds[side] = start + extra * can;
      }
      return streetFootprintFrame(frame, bounds);
    }
    function buildingFrame(bx) {
      if (bx.aligned && bx.frontage != null) {
        var k = bx.frontage;
        if (!bx.streetFootprint) {
          var q = bx.q, a = q[k], b = q[(k + 1) % 4], c = q[(k + 2) % 4], d = q[(k + 3) % 4];
          bx.streetFootprint = expandStreetFootprint(bx, { x: bx.X, y: bx.top + 0.035, z: bx.Z,
            r: Math.atan2(a[0] + b[0] - c[0] - d[0], a[1] + b[1] - c[1] - d[1]),
            sx: Math.hypot(b[0] - a[0], b[1] - a[1]) - 0.08,
            sz: Math.hypot(d[0] - a[0], d[1] - a[1]) - 0.08 });
        }
        var f = { ...bx.streetFootprint };
        return { f: f, nw: Math.max(1, Math.round(f.sx)), nd: Math.max(1, Math.round(f.sz)), fe: { k: k }, street: true };
      }
      var fe = bx.streetAxis ? frontEdge(bx) : null;
      var sf = fe && streetFrame(bx, fe, 0.06, bx.streetAxis);
      var fit = sf ? null : fitOf(bx);
      var side = fe && fe.k % 2;
      var f = sf ? { x: sf.x, z: sf.z, r: sf.r, sx: sf.w, sz: sf.d }
        : { x: bx.X, z: bx.Z, r: fe ? Math.PI - fe.k * Math.PI / 2 : 0,
          sx: side ? bx.ph * fit.ky : bx.pw * fit.kx, sz: side ? bx.pw * fit.kx : bx.ph * fit.ky };
      f.y = bx.top + 0.035;
      return { f: f, nw: Math.max(1, Math.round(f.sx)), nd: Math.max(1, Math.round(f.sz)), sf: sf, fe: fe, street: !!sf };
    }

    function streetGrade(f, depth) {
      var door = foundationPoint(f, 0, depth / 2);
      var near = nearestRoad(door[0] + W / 2, door[1] + H / 2);
      if (!near || near.d < near.rd.w * 0.45 || near.d - near.rd.w / 2 > 0.75) return 0;
      var x = wx(near.p[0]), z = wz(near.p[1]);
      if ((x - door[0]) * Math.sin(f.r) + (z - door[1]) * Math.cos(f.r) < near.d * 0.72) return 0;
      var t = Math.min(0.99, near.rd.w * 0.48 / near.d);
      var edge = [x + (door[0] - x) * t, z + (door[1] - z) * t];
      if (!dryRoadJoin([edge[0] + W / 2, edge[1] + H / 2], [door[0] + W / 2, door[1] + H / 2])) return 0;
      return rv(edge[0] + W / 2, edge[1] + H / 2, 0.039)[1];
    }

    var serviceBuildings = {
      watchtower: 'homestead', outpost: 'homestead', granary: 'Build_Granary_01', village: 'farmstead',
      relay: 'streetfront', workshop: 'farmstead', streetfront: 'homestead', homestead: 'streetfront'
    };
    function modelFootprint(id, size, width, depth, maxSpan) {
      var scale = Math.min(width / size[0], depth / size[2], maxSpan / Math.max(size[0], size[2]));
      return { id: id, width: size[0] * scale, depth: size[2] * scale, offset: 0, setBack: 0 };
    }
    function fitNpcFootprint(part, size, width, depth) {
      var scale = part.width / size[0];
      var area = part.width * part.depth;
      part.width = Math.min(width, part.width * 1.32);
      part.depth = Math.min(depth, part.depth * 1.32);
      part.height = size[1] * scale * Math.min(1.18, 1.05 * Math.sqrt(part.width * part.depth / area));
      return part;
    }
    function roomierNpcFrontage(bx, c, info, id, size, assets) {
      bx.npcFrontages ||= new Map();
      if (bx.npcFrontages.has(id)) return bx.npcFrontages.get(id);
      var frame = info.f, original = buildingFootprints(c, info, id, size, assets);
      var originalArea = original[0].width * original[0].depth;
      function capacity(width, depth) {
        var fit = buildingFootprints(c, { street: true, f: { sx: width, sz: depth } }, id, size, assets);
        return fit.length < original.length ? 0 : fit[0].width * fit[0].depth;
      }
      var outline = joinedParcelInset(parcelBoundary(bx), 0.032);
      var ca = Math.cos(frame.r), sa = Math.sin(frame.r);
      var points = outline.map(function ([x, z]) {
        var dx = x - W / 2 - frame.x, dz = z - H / 2 - frame.z;
        return [dx * ca - dz * sa, dx * sa + dz * ca];
      });
      function span(z) {
        var xs = [];
        for (var i = 0; i < points.length; i++) {
          var a = points[i], b = points[(i + 1) % points.length];
          if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]));
        }
        return [Math.min(...xs) + 0.008, Math.max(...xs) - 0.008];
      }
      var best = frame, bestArea = originalArea * 1.06;
      var back = Math.min(...points.map(function (p) { return p[1]; })) + 0.025;
      for (var setback of [0, 0.08, 0.16, 0.24]) {
        var front = frame.sz / 2 - setback, face = span(front);
        for (var rear = back; rear < front - 0.28; rear += 0.08) {
          var end = span(rear), left = Math.max(face[0], end[0]), right = Math.min(face[1], end[1]);
          for (var trim of [0, 0.05, 0.10]) {
            var width = right - left - 2 * trim;
            if (width < 0.3) break;
            var score = capacity(width, front - rear) * (1 - 0.25 * setback);
            if (score <= bestArea) break;
            var bounds = [left + trim, rear, right - trim, front];
            if (!streetFootprintFits(outline, frame, bounds)) continue;
            best = streetFootprintFrame(frame, bounds);
            bestArea = score;
            break;
          }
        }
      }
      bx.npcFrontages.set(id, best);
      return best;
    }
    function buildingFootprints(c, info, id, size, assets) {
      var f = info.f, gap = 0.087;
      var limit = c.shop === 'watchtower' ? 1.36 : Infinity;
      var main = modelFootprint(id, size, f.sx, f.sz, limit);
      var fillMain = function (width, depth) {
        return c.npc ? fitNpcFootprint(main, size, Math.min(width, limit), Math.min(depth, limit)) : main;
      };
      var annexId = info.street && serviceBuildings[c.shop];
      var annexSize = annexId && assets.size(annexId);
      if (!annexSize) return [fillMain(f.sx, f.sz)];
      var annex = modelFootprint(annexId, annexSize, f.sx - main.width - gap, f.sz, 0.87);
      if (annex.width >= 0.46 && annex.depth >= 0.42) {
        fillMain(f.sx - annex.width - gap, f.sz);
        var side = hash(c.pid, 23) < 0.5 ? -1 : 1;
        main.offset = -side * (annex.width + gap) * 0.5;
        annex.offset = side * (main.width + gap) * 0.5;
        return [main, annex];
      }
      annex = modelFootprint(annexId, annexSize, f.sx, f.sz - main.depth - gap, 0.80);
      if (annex.width < 0.48 || annex.depth < 0.42) return [fillMain(f.sx, f.sz)];
      fillMain(f.sx, f.sz - annex.depth - gap);
      annex.setBack = main.depth + gap;
      return [main, annex];
    }

    function building(B, c, bx) {
      var info = buildingFrame(bx);
      var f = info.f, nw = info.nw, nd = info.nd;
      if (info.street) {
        c = Object.assign({}, c, { _street: true });
        bx.front = info.fe.k;
      }
      var built = {camp:'Camp', watchtower:'Watchtower', fort:'Fort', city:'City', granary:'Granary',
        workshop:'Workshop', courtyard:'Courtyard3', shop:'ShopRow2'};
      var id = built[c.shop] ? 'Build_' + built[c.shop] + '_01' : D.SITE_MODELS[c.shop]?.model || c.shop;
      var assets = window.JZGMapModels;
      var size = assets.size(id);
      if (size) {
        if (c.npc && info.street && bx.aligned && (Math.min(f.sx, f.sz) < 0.72 || f.sx * f.sz < 0.38 * c.n)) {
          f = info.f = roomierNpcFrontage(bx, c, info, id, size, assets);
        }
        var padColor = c.npc ? 0xd4c7a9 : lerpHex(0xd4c7a9, (D.FACTIONS[c.faction] || D.FACTIONS.neutral).color, 0.16);
        var pick = { x: bx.ax, y: bx.ay, district: c.district };
        var modelFrame = buildingFootprints(c, info, id, size, assets).map(function (part) {
          var advance = info.street ? (f.sz - part.depth) / 2 - part.setBack : 0;
          var [x, z] = foundationPoint(f, part.offset, advance);
          var pose = { x: x, z: z, r: f.r, sx: part.width, sz: part.depth };
          if (part.height != null) { pose.fitWidth = true; pose.sy = part.height; }
          var grade = info.street ? streetGrade(pose, part.depth) : 0;
          pose.y = Math.max(footingHeight(pose, part.width, part.depth), grade - 0.09);
          assets.place(B, part.id, pose, pick);
          stoneFooting(B, pose, part.width * 0.985, part.depth * 0.985, padColor, 0.012);
          return pose;
        })[0];
        if (!/^(streetfront|homestead|farmstead)$/.test(c.shop)) {
          var fac = D.FACTIONS[c.faction] || D.FACTIONS.neutral;
          flagpole(B, sub(modelFrame, 0, 0), -modelFrame.sx * 0.34, modelFrame.sz * 0.30, fac.color, 0.82);
          if (c.shop === 'camp') {
            var sm = sub({ x: f.x, y: f.y, z: f.z, r: f.r }, 0, f.sz * 0.18);
            S.chimneys.push(sm.x, modelFrame.y + 0.16, sm.z);
          }
        }
        return modelFrame;
      }
      var yard = parcelYard(c, bx);
      var grade = info.street ? streetGrade(f, f.sz) : 0;
      f.y = Math.max(f.y, grade - 0.09);
      prism(B, yard.q, yard.bottom, Math.max(yard.top, f.y - 0.012), 0xc7ba9c, 0xa48e67);
      // P4 区域：铺面类统一用低多边形沿街铺面，保持整片风格一致。
      if (styleOf(c) === 'proc' && /^(relay|shop)$/.test(c.shop)) {
        return siteBuilding(B, Object.assign({}, c, { shop: 'streetfront' }), f);
      }
      if (D.SITE_MODELS[c.shop] && M) return siteBuilding(B, c, f);
      // 商铺在 >=2 格连排门面上用 rowBuilding 分间；军事寨堡/哨塔/要塞/粮仓/铁坊/合院作为完整统一体适应地块宽高
      if (c.shop === 'shop' && (nw >= 2 || nd >= 2)) return rowBuilding(B, c, f, nw, nd);
      unitBuilding(B, c, f);
    }

    var activeRegion = D.regionId(opts.region || 'guzhen');
    var regionRevision = 0;
    var regionLoading = false;
    var regionGround = null;
    var plotAreas = [];
    var pendingGround = null;
    var VIEW_PRESETS = {
      all: { x: (W - 1) / 2, y: (H - 1) / 2, minX: 0, minY: 0, maxX: W, maxY: H, yaw: 0, pitch: 1.22 }
    };
    Object.keys(D.REGIONS).forEach(function (id) {
      var town = BASE.regions.find(function (region) { return region.id === id; });
      // 区域以经济地图为准，按跨区边缘的可玩地块扩展。
      var minX = town.x0, minY = town.y0, maxX = town.x0 + town.w, maxY = town.y0 + town.h;
      PARCEL_DISTRICTS.forEach(function (district, pid) {
        var plot = PARCEL_BOXES[pid];
        if (!plot || district !== id) return;
        minX = Math.min(minX, plot.ax);
        minY = Math.min(minY, plot.ay);
        maxX = Math.max(maxX, plot.ax + plot.pw);
        maxY = Math.max(maxY, plot.ay + plot.ph);
      });
      var capital = BASE.landmarks.find(function (lm) { return lm.sector === id && lm.kind === 'capital'; });
      var centerX = capital ? capital.x + (capital.w - 1) / 2 : town.home[0];
      var centerY = capital ? capital.y + (capital.h - 1) / 2 : town.home[1];
      VIEW_PRESETS[id] = { x: Math.round(0.75 * centerX + 0.25 * town.home[0]),
        y: Math.round(0.75 * centerY + 0.25 * town.home[1]),
        capitalX: centerX, capitalY: centerY,
        minX: Math.max(0, minX - 2), maxX: Math.min(W, maxX + 2),
        minY: Math.max(0, minY - 2), maxY: Math.min(H, maxY + 2),
        cameraBounds: {
          minX: minX - 1, maxX: maxX + 1, minY: minY - 1, maxY: maxY + 1
        }, yaw: 0, pitch: 0.95 };
    });
    function inActiveRegion(district) {
      return !district || activeRegion === 'all' || D.regionId(district) === activeRegion;
    }

    function buildPlots(x0, y0, x1, y1) {
      var B = new Batch();
      for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) {
        var c = cell(x, y);
        if (!c) continue;
        var t = c.terrain;
        if (t !== 'lot' && t !== 'field' && t !== 'hill') continue;
        var house = c.anchor && plotBuilding(c);
        // 相邻战区的建筑保留为接边远景。在自己的战区方可选择据点。
        if (!inActiveRegion(c.district) && !c.npc && !house?.npc) continue;
        // Small stands of trees occupy fallow ground until a player builds there.
        if (c.buildable && !c.owner && !BASE.streetBuildings?.[c.pid] && c.n >= 4 && hash(c.pid, 43) < 0.34) {
          var grove = wp(x + 0.5, y + 0.5);
          if (roadGap(grove) > 1.1 && hash(x, y) < 0.31) {
            tree(B, wx(grove[0]), groundY(x, y) - 0.03, wz(grove[1]),
              0.65 + hash(y, x) * 0.45, t === 'hill' ? 'pine' : 'round');
          }
        }
        if (!house) continue;
        var bx = pbox(c);
        var model = building(B, house, bx);
        if (c.buildLabel) homeLabel(c, model?.x ?? bx.X, model?.y ?? bx.top, model?.z ?? bx.Z);
      }
      if (!B.p.length && !B.models?.size) return null;
      return window.JZGMapModels.attach(B.p.length ? B.mesh(S.mat) : new T.Group(), B);
    }

    var CH = 12;
    function cellSig(p) {
      return p.x + ',' + p.y + ',' + (p.owner || '') + ',' + (p.kind || '') + ',' + (p.shop || '') + ',' + (p.title || '') + ',' + (p.ownerFg || '');
    }
    function chunkSig(x0, y0, x1, y1) {
      var s = [];
      for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) {
        var c = cell(x, y);
        if (c && c.owner) s.push(cellSig(c));
      }
      return s.join('|');
    }
    function rebuildPlots(force, addedArea) {
      if (!S.plotGroup) { S.plotGroup = new T.Group(); S.mapRoot.add(S.plotGroup); S.chunks = {}; }
      var changed = false;
      if (!addedArea) Object.keys(S.chunks).forEach(function (key) {
        var xy = key.split(',').map(Number);
        if (plotAreas.some(function (area) {
          return xy[0] >= area.minX && xy[0] < area.maxX && xy[1] >= area.minY && xy[1] < area.maxY;
        })) return;
        var chunk = S.chunks[key];
        if (chunk.mesh) { S.plotGroup.remove(chunk.mesh); chunk.mesh.children.forEach(model => model.dispose()); chunk.mesh.geometry?.dispose(); }
        chunk.homeLabels.forEach(function (label) { label.el.remove(); });
        delete S.chunks[key];
        changed = true;
      });
      (addedArea ? [addedArea] : plotAreas).forEach(function (pr) {
        for (var y0 = pr.minY; y0 < pr.maxY; y0 += CH) for (var x0 = pr.minX; x0 < pr.maxX; x0 += CH) {
          var x1 = Math.min(pr.maxX, x0 + CH), y1 = Math.min(pr.maxY, y0 + CH);
          var key = x0 + ',' + y0, sig = x1 + ',' + y1 + ':' + chunkSig(x0, y0, x1, y1), ch = S.chunks[key];
          if (!force && ch && ch.sig === sig) continue;
          if (ch) {
            if (ch.mesh) { S.plotGroup.remove(ch.mesh); ch.mesh.children.forEach(model => model.dispose()); ch.mesh.geometry?.dispose(); }
            ch.homeLabels.forEach(function (l) { l.el.remove(); });
          }
          S.winLights = []; S.chimneys = []; S.homeLabels = [];
          var mesh = buildPlots(x0, y0, x1, y1);
          if (mesh) S.plotGroup.add(mesh);
          S.chunks[key] = { sig: sig, mesh: mesh, homeLabels: S.homeLabels.slice(), winLights: S.winLights.slice(), chimneys: S.chimneys.slice() };
          changed = true;
        }
      });
      if (!changed) return;
      S.winLights = []; S.chimneys = []; S.homeLabels = [];
      Object.keys(S.chunks).forEach(function (k) {
        var c = S.chunks[k];
        Array.prototype.push.apply(S.winLights, c.winLights);
        Array.prototype.push.apply(S.chimneys, c.chimneys);
        Array.prototype.push.apply(S.homeLabels, c.homeLabels);
      });
      rebuildSmoke();
      if (S.renderer) S.renderer.shadowMap.needsUpdate = true;
      if (S.pbrReady) rebuildPbrLayer();
      S.dirty = true;
      return true;
    }

    function computeScatterPoses() {
      if (S.pbrScatter) return S.pbrScatter;
      var pines = [], rocks = [];
      var pr = VIEW_PRESETS[activeRegion];
      for (var y = Math.max(2, pr.minY); y < Math.min(H - 2, pr.maxY); y++) for (var x = Math.max(2, pr.minX); x < Math.min(W - 2, pr.maxX); x++) {
        var c = cell(x, y);
        if (!c || c.owner || c.buildable) continue;
        var t = c.terrain;
        if (t !== 'hill' && t !== 'far' && t !== 'mountain' && t !== 'bank') continue;
        var gy = groundY(x, y);
        if (gy > 4.2 || gy < -0.04) continue;
        if (roadGap([x + 0.5, y + 0.5]) < 0.72) continue;
        var ox = (hash(x * 1.7 + 3, y * 2.1) - 0.5) * 0.45;
        var oz = (hash(y * 1.9 + 5, x * 2.3) - 0.5) * 0.45;
        var px = cellX(x) + ox, pz = cellZ(y) + oz;
        if ((t === 'hill' || t === 'far' || t === 'mountain') && pines.length < 130 && hash(x * 2.9 + 7, y * 3.7 + 11) > 0.962) {
          var ps = 0.20 + hash(x + 9, y + 13) * 0.12;
          pines.push(BLD.computePose(T, 'pbr_pine', { x: px, y: gy, z: pz, r: hash(x, y) * Math.PI * 2 }, { uniformScale: ps, sink: 0.18 }));
        } else if ((t === 'hill' || t === 'bank' || t === 'mountain') && rocks.length < 110 && hash(x * 4.3 + 17, y * 2.7 + 23) > 0.968) {
          var rs = 0.18 + hash(y + 4, x + 8) * 0.14;
          rocks.push(BLD.computePose(T, 'pbr_rock', { x: px, y: gy, z: pz, r: hash(y, x) * Math.PI * 2 }, { uniformScale: rs, sink: 0.14 }));
        }
      }
      return (S.pbrScatter = { pbr_pine: pines, pbr_rock: rocks });
    }

    function syncPool(assetId, matrices) {
      var tpl = S.pbrTemplates[assetId];
      if (!tpl) return;
      var oldPool = S.pbrPools[assetId];
      var count = matrices.length;
      if (oldPool && oldPool.capacity >= count) {
        oldPool.meshes.forEach(function (inst) {
          for (var i = 0; i < count; i++) inst.setMatrixAt(i, matrices[i]);
          inst.count = count;
          inst.visible = count > 0;
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingSphere();
        });
        return;
      }
      if (oldPool) {
        oldPool.meshes.forEach(function (inst) { S.pbrGroup.remove(inst); inst.dispose(); });
      }
      var capacity = Math.max(count + 16, 16);
      var meshes = [];
      tpl.children.forEach(function (child) {
        if (!child.isMesh) return;
        var inst = new T.InstancedMesh(child.geometry, child.material, capacity);
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        for (var i = 0; i < count; i++) inst.setMatrixAt(i, matrices[i]);
        inst.count = count;
        inst.visible = count > 0;
        inst.instanceMatrix.needsUpdate = true;
        S.pbrGroup.add(inst);
        meshes.push(inst);
      });
      S.pbrPools[assetId] = { capacity: capacity, meshes: meshes };
    }

    function rebuildPbrLayer() {
      if (!S.pbrReady || !BLD) return;
      var buckets = Object.create(null);
      Object.keys(S.pbrTemplates).forEach(function (id) { buckets[id] = []; });

      var scatter = computeScatterPoses();
      buckets.pbr_pine = scatter.pbr_pine;
      buckets.pbr_rock = scatter.pbr_rock;

      Object.keys(buckets).forEach(function (assetId) {
        syncPool(assetId, buckets[assetId]);
      });
      if (S.renderer) S.renderer.shadowMap.needsUpdate = true;
      S.dirty = true;
    }

    var pbrLoadingStarted = false;
    async function loadMapPbrAssets() {
      if (pbrLoadingStarted || !BLD || !window.JZG_GLB || S.failed) return;
      pbrLoadingStarted = true;
      try {
        var mapAssets = BLD.assets.filter(function (spec) {
          return spec.id === 'pbr_pine' || spec.id === 'pbr_rock';
        });
        await Promise.all(mapAssets.map(function (spec) {
          return window.JZG_GLB.loadGLB(T, spec.file).then(function (res) {
            if (res.group.children.some(function (part) { return part.isMesh; })) S.pbrTemplates[spec.id] = res.group;
          }).catch(function () {});
        }));
        if (S.failed || !Object.keys(S.pbrTemplates).length) return;
        S.pbrReady = true;
        rebuildPbrLayer();
        var pbrCount = Object.values(S.pbrPools).reduce(function (n, pool) {
          return n + (pool.meshes[0] ? pool.meshes[0].count : 0);
        }, 0);
        canvas.dataset.pbrPools = String(Object.keys(S.pbrPools).length);
        canvas.dataset.pbrInstances = String(pbrCount);
      } catch (e) { console.warn('PBR layer fallback:', e); }
    }

    /* ================================================================
     * 真实四周群山地形与江水、柳苇、古船、行人、地名标签
     * ================================================================ */
    function buildTerrain(bounds, backdrop) {
      var T0 = terrainWin();
      if (!T0) return null;
      var pad0 = T0.pad, C1 = T0.cols + 1, R1 = T0.rows + 1;
      function isMapCell(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }
      function edgeHeight(mx, my) {
        var sum = 0, n = 0, wet = false;
        for (var a = -1; a <= 0; a++) for (var b = -1; b <= 0; b++) {
          var x = mx + a, y = my + b;
          if (!isMapCell(x, y)) continue;
          var t = terr(x, y);
          if (t === 'mountain') continue;
          if (t === 'water' || t === 'bridge') { wet = true; continue; }
          sum += groundY(x, y); n++;
        }
        if (wet && !n) return -0.3;
        return n ? sum / n : null;
      }
      function demHeight(c, r) { return (T0.data[r * C1 + c] - T0.base) / T0.cellM * VZ; }
      var wholeTerrain = backdrop || activeRegion === 'all';
      var fromRow = wholeTerrain ? 0 : bounds.minY + pad0;
      var toRow = wholeTerrain ? R1 - 1 : bounds.maxY + pad0;
      var fromCol = wholeTerrain ? 0 : bounds.minX + pad0;
      var toCol = wholeTerrain ? C1 - 1 : bounds.maxX + pad0;
      var hs = new Float32Array(C1 * R1);
      for (var r = fromRow; r <= toRow; r++) for (var c = fromCol; c <= toCol; c++) {
        var mx = c - pad0, my = r - pad0, dem = demHeight(c, r), eh = edgeHeight(mx, my), h;
        if (eh != null) h = eh;
        else if (mx >= 0 && my >= 0 && mx <= W && my <= H) h = Math.max(dem, 0.12);
        else {
          var ex = Math.min(W, Math.max(0, mx)), ey = Math.min(H, Math.max(0, my));
          var base = edgeHeight(ex, ey);
          if (base == null) base = Math.max(0.12, demHeight(ex + pad0, ey + pad0));
          var d = Math.max(Math.abs(mx - ex), Math.abs(my - ey));
          var w = Math.min(1, d / 4); w = w * w * (3 - 2 * w);
          h = base + (dem - base) * w;
          if (dem < 0.05) h = Math.min(h, -0.3);
        }
        hs[r * C1 + c] = h;
      }
      function H0(c, r) { return hs[r * C1 + c]; }
      var pos = [], col = [], nrm = new T.Vector3(), e1 = new T.Vector3(), e2v = new T.Vector3();
      var LOW = [P.field, 0xd2c98a, 0xb9c48a, 0xc8d29a, 0xaebf7a];
      function faceColor(cx, cy, hAvg, ny) {
        var slope = 1 - ny, n = hash(Math.floor(cx * 0.7), Math.floor(cy * 0.7));
        if (hAvg < -0.12) return _c1.setHex(P.bed);
        if (hAvg < 0.4 && slope < 0.12) return _c1.setHex(LOW[Math.floor(hash(Math.floor(cx / 3), Math.floor(cy / 3)) * LOW.length)]);
        if (hAvg < 1.4) return _c1.setHex(n > 0.5 ? P.hill : P.grassDeep).lerp(_c2.setHex(P.hill2), slope * 0.8);
        if (hAvg < 4.2) return _c1.setHex(n > 0.45 ? P.hill2 : P.hill3).lerp(_c2.setHex(0x6d8259), Math.min(1, slope * 1.2));
        return _c1.setHex(n > 0.5 ? 0x9a9884 : 0x878a76).lerp(_c2.setHex(0xb8b6a4), Math.max(0, (hAvg - 6) / 4));
      }
      function tri(ax, az, bx, bz, cx, cz) {
        var ya = H0(ax, az), yb = H0(bx, bz), yc = H0(cx, cz);
        var X = function (c2) { return c2 - pad0 - W / 2; }, Z = function (r2) { return r2 - pad0 - H / 2; };
        e1.set(X(bx) - X(ax), yb - ya, Z(bz) - Z(az));
        e2v.set(X(cx) - X(ax), yc - ya, Z(cz) - Z(az));
        nrm.crossVectors(e2v, e1).normalize();
        if (nrm.y < 0) nrm.negate();
        var k = faceColor((ax + bx + cx) / 3, (az + bz + cz) / 3, (ya + yb + yc) / 3, nrm.y);
        var offset = backdrop ? 0.09 : 0;
        pos.push(X(ax), ya - offset, Z(az), X(bx), yb - offset, Z(bz), X(cx), yc - offset, Z(cz));
        for (var q = 0; q < 3; q++) col.push(k.r, k.g, k.b);
      }
      var step = backdrop ? 2 : 1;
      for (r = fromRow; r < toRow; r += step) for (c = fromCol; c < toCol; c += step) {
        var x2 = c - pad0, y2 = r - pad0;
        if (!backdrop && isMapCell(x2, y2) && terr(x2, y2) !== 'mountain') continue;
        var bottom = Math.min(r + step, toRow), right = Math.min(c + step, toCol);
        if (backdrop) {
          var waterPatch = false;
          for (var yy = r; yy < bottom; yy++) for (var xx = c; xx < right; xx++) {
            var type = terr(xx - pad0, yy - pad0);
            if (type === 'water' || type === 'bridge') waterPatch = true;
          }
          if (waterPatch) {
            // A coarse tile may cross a narrow river. Keep every dry cell in
            // that tile, leaving only the actual channel open to the water.
            for (var yy = r; yy < bottom; yy++) for (var xx = c; xx < right; xx++) {
              var t = terr(xx - pad0, yy - pad0);
              if (t === 'water' || t === 'bridge') continue;
              tri(xx, yy, xx, yy + 1, xx + 1, yy + 1);
              tri(xx, yy, xx + 1, yy + 1, xx + 1, yy);
            }
            continue;
          }
        }
        if ((c + r) % 2) { tri(c, r, c, bottom, right, r); tri(right, r, c, bottom, right, bottom); }
        else { tri(c, r, c, bottom, right, bottom); tri(c, r, right, bottom, right, r); }
      }
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      var mesh = new T.Mesh(g, backdrop ? S.backdropMat : S.mat);
      mesh.receiveShadow = true;
      if (backdrop) return mesh;

      var TB = new Batch();
      cyl(TB, null, 0, 0, 0, 0.05, 0.3, P.trunk, 5);
      cone(TB, null, 0, 0.2, 0, 0.3, 0.5, 0xffffff, 6);
      cone(TB, null, 0, 0.48, 0, 0.22, 0.4, 0xeaf2e4, 6);
      var treeGeo = TB.mesh(S.mat).geometry;
      var spots = [];
      for (r = fromRow + (fromRow % 2 ? 0 : 1); r < toRow; r += 2)
        for (c = fromCol + (fromCol % 2 ? 0 : 1); c < toCol; c += 2) {
        var mx3 = c - pad0, my3 = r - pad0;
        var inside = isMapCell(mx3, my3) && terr(mx3, my3) === 'mountain';
        if (isMapCell(mx3, my3) && !inside) continue;
        var h3 = H0(c, r);
        if (h3 < 0.45 || h3 > 6.5) continue;
        var d3 = Math.max(0, -mx3, mx3 - W, -my3, my3 - H);
        var dens = ((h3 > 1 && h3 < 4.5 ? 0.65 : 0.45) - d3 * 0.004);
        if (hash(c * 3.1, r * 7.3) > dens) continue;
        spots.push([mx3 - W / 2 + (hash(c, r + 5) - 0.5) * 0.9, h3 - 0.04, my3 - H / 2 + (hash(c + 5, r) - 0.5) * 0.9, 0.9 + hash(r, c) * 0.9, h3]);
      }
      var grp = new T.Group();
      grp.add(spatialMesh(mesh, 20));
      if (spots.length) {
        var trees = new T.InstancedMesh(treeGeo, S.mat, spots.length);
        var m4 = new T.Matrix4(), tc = new T.Color(), GREENS = [0x5d8a4e, 0x4f7a55, 0x6f9a57, 0x587f4a, 0x48704a];
        spots.forEach(function (p, k) {
          _q.setFromEuler(_e.set(0, hash(k, 3) * 6.28, 0));
          m4.compose(_v.set(p[0], p[1], p[2]), _q, _s.set(p[3], p[3] * (0.9 + hash(k, 9) * 0.4), p[3]));
          trees.setMatrixAt(k, m4);
          tc.setHex(GREENS[Math.floor(hash(k, 7) * GREENS.length)]);
          if (p[4] > 4) tc.lerp(_c2.setHex(0x6f7d62), 0.4);
          trees.setColorAt(k, tc);
        });
        trees.instanceMatrix.needsUpdate = true;
        if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
        trees.castShadow = true;
        grp.add(trees);
      }
      return grp;
    }

    function riverside(B, bounds) {
      var D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var y = bounds.minY; y < bounds.maxY; y++) for (var x = bounds.minX; x < bounds.maxX; x++) {
        var t = terr(x, y);
        if (t === 'water') {
          D4.forEach(function (d, k) {
            var n = terr(x + d[0], y + d[1]);
            if (!n || n === 'water' || n === 'bridge') return;
            if (hash(x * 3 + k, y) > 0.62) {
              var rx = cellX(x) + d[0] * 0.36 + (hash(y, x + k) - 0.5) * 0.4 * Math.abs(d[1]);
              var rz = cellZ(y) + d[1] * 0.36 + (hash(x + k, y) - 0.5) * 0.4 * Math.abs(d[0]);
              for (var j = 0; j < 4; j++) cone(B, null, rx + (hash(j, x) - 0.5) * 0.12, -0.2, rz + (hash(y, j) - 0.5) * 0.12, 0.012, 0.24 + hash(j, y) * 0.1, j % 2 ? 0x8fa35a : 0xa6b46e, 4);
            }
          });
        } else if (t === 'field' || t === 'lot' || t === 'hill') {
          D4.forEach(function (d, k) {
            if (terr(x + d[0], y + d[1]) !== 'water') return;
            if (hash(x + k * 7, y * 3) > 0.5) tree(B, cellX(x) + d[0] * 0.5 + (hash(y, k) - 0.5) * 0.5 * Math.abs(d[1]), groundY(x, y) - 0.05, cellZ(y) + d[1] * 0.5 + (hash(k, x) - 0.5) * 0.5 * Math.abs(d[0]), 0.85 + hash(x, y) * 0.3, 'willow');
          });
        }
      }
    }

    function buildWater() {
      var Tt = terrainWin();
      var w = Tt ? Tt.cols : W + 16, h = Tt ? Tt.rows : H + 10;
      var g = new T.PlaneGeometry(w, h, 64, 60);
      g.rotateX(-Math.PI / 2);
      g.translate(0, -0.09, 0);
      var surface = document.createElement('canvas');
      surface.width = 128; surface.height = 256;
      var ink = surface.getContext('2d');
      ink.fillStyle = '#e0edef';
      ink.fillRect(0, 0, surface.width, surface.height);
      ink.strokeStyle = '#f8ffff'; ink.lineCap = 'round';
      for (var i = 0; i < 55; i++) {
        var x = 5 + hash(i, 11) * 108, y = 3 + hash(i, 17) * 248;
        ink.globalAlpha = 0.35 + hash(i, 23) * 0.6;
        ink.lineWidth = 0.8 + hash(i, 31);
        ink.beginPath(); ink.moveTo(x, y);
        ink.quadraticCurveTo(x + 3, y - 1.3, x + 4 + hash(i, 37) * 8, y - 0.4);
        ink.stroke();
      }
      var ripples = new T.CanvasTexture(surface);
      ripples.colorSpace = T.SRGBColorSpace;
      ripples.wrapS = ripples.wrapT = T.RepeatWrapping;
      ripples.repeat.set(w / 4, h / 8);
      var m = new T.MeshPhongMaterial({ color: P.water, map: ripples, shininess: 70, specular: 0x9fd2cf, transparent: true, opacity: 0.88, flatShading: true });
      var mesh = new T.Mesh(g, m);
      mesh.receiveShadow = true;
      S.waterBase = g.attributes.position.array.slice();
      return mesh;
    }

    function riverPath() {
      var c = [], prev = null;
      for (var y = 0; y < H; y++) {
        var runs = [], run = null;
        for (var x = 0; x <= W; x++) {
          var t = x < W ? terr(x, y) : '';
          var wet = t === 'water' || t === 'bridge' || t === 'dock';
          if (wet && t !== 'dock') { if (!run) run = [x, x]; else run[1] = x; }
          else if (run) { runs.push(run); run = null; }
        }
        var best = null, bd = 1e9, ref = prev ? prev.x : W * 0.42;
        runs.forEach(function (r) {
          var m = (r[0] + r[1] + 1) / 2, d = Math.abs(m - ref) - (prev ? 0 : (r[1] - r[0]) * 0.5);
          if (d < bd) { bd = d; best = r; }
        });
        if (best && prev && bd > 6) best = null;
        var v = best ? { x: (best[0] + best[1] + 1) / 2, w: best[1] - best[0] + 1, lo: best[0], hi: best[1] + 1 } : null;
        c.push(v); if (v) prev = v;
      }
      for (var i = 0; i < c.length; i++) if (!c[i]) c[i] = c[i - 1] || c.find(function (q) { return q; }) || { x: W / 2, w: 1, lo: W / 2 - 0.5, hi: W / 2 + 0.5 };
      return c.map(function (q, i) {
        var a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)];
        var x = Math.max(q.lo + 0.3, Math.min(q.hi - 0.3, (a.x + q.x * 2 + b.x) / 4));
        return { x: x, w: q.w, lo: q.lo, hi: q.hi };
      });
    }
    function buildBoats() {
      var list = [];
      for (var i = 0; i < 4; i++) {
        var B = new Batch();
        box(B, null, 0, 0, 0, 0.26, 0.08, 0.8, P.wood);
        box(B, null, 0, 0.08, 0, 0.18, 0.02, 0.6, P.woodLight);
        box(B, null, 0, 0.08, 0.05, 0.2, 0.14, 0.26, 0xd8c7a0);
        if (i % 2 === 1) { cyl(B, null, 0, 0.1, -0.15, 0.015, 0.7, P.wood, 4); box(B, null, 0.12, 0.25, -0.15, 0.22, 0.44, 0.01, 0xeee4cc); }
        var m = B.mesh(S.mat); m.castShadow = false;
        m.userData = { speed: 0.40 + i * 0.14, s0: 5 + i * 24, lane: ((i % 3) - 1) * 0.25 };
        list.push(m);
      }
      return list;
    }

    function buildWalkers() {
      var nodes = [], idx = {};
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
        var t = terr(x, y);
        if (t !== 'road' && t !== 'bridge') continue;
        idx[x + ',' + y] = nodes.length;
        nodes.push({ x: x, y: y, main: /^(北|中|南)街$/.test((cell(x, y) || {}).road || ''), nb: [] });
      }
      if (!nodes.length) return null;
      nodes.forEach(function (n) { [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { var j = idx[(n.x + d[0]) + ',' + (n.y + d[1])]; if (j != null) n.nb.push(j); }); });
      var main = nodes.map(function (n, i) { return n.main ? i : -1; }).filter(function (i) { return i >= 0; });
      var N = Math.min(140, Math.round(nodes.length * 0.15));
      var rig = window.JZGMapModels.pedestrians(N), Wk = [];
      for (var i = 0; i < N; i++) {
        var a = (i % 5 < 3 && main.length) ? main[Math.floor(hash(i, 7) * main.length)] : Math.floor(hash(i, 3) * nodes.length);
        var b = nodes[a].nb.length ? nodes[a].nb[Math.floor(hash(i, 11) * nodes[a].nb.length)] : a;
        Wk.push({ a: a, b: b, u: hash(i, 5), sp: 0.25 + hash(i, 9) * 0.3,
          off: (hash(i, 13) - 0.5) * 0.5, gait: hash(i, 19) * Math.PI * 2 });
      }
      rig.group.userData = { nodes: nodes, W: Wk, rig: rig };
      return rig.group;
    }

    var SMOKE_N = 4;
    function smokeTex() {
      if (S.smokeTex) return S.smokeTex;
      var cv = document.createElement('canvas'); cv.width = cv.height = 64;
      var g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      return (S.smokeTex = new T.CanvasTexture(cv));
    }
    function rebuildSmoke() {
      if (!S.scene) return;
      if (S.smoke) { S.mapRoot.remove(S.smoke); S.smoke.geometry.dispose(); S.smoke = null; }
      var src = (S.chimneys || []).concat(S.staticSmoke || []), n = src.length / 3;
      if (!n) return;
      var pos = new Float32Array(n * SMOKE_N * 3), col = new Float32Array(n * SMOKE_N * 3);
      var geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('color', new T.BufferAttribute(col, 3));
      var m = S.smokeMat || (S.smokeMat = new T.PointsMaterial({ size: 0.42, map: smokeTex(), transparent: true, depthWrite: false, opacity: 0.7, vertexColors: true }));
      S.smoke = new T.Points(geo, m);
      S.smoke.userData.src = src; S.smoke.frustumCulled = false;
      S.mapRoot.add(S.smoke);
    }

    /* ---------------- 清晰排布不重叠的地名、路名、据点标签 ---------------- */
    function addLabel(text, x, y, z, cls, minZoom, tag) {
      var el = document.createElement(tag || 'div');
      el.className = 't3-label ' + (cls || '');
      el.textContent = text;
      el.style.display = 'none';
      S.labelBox.appendChild(el);
      var l = { el: el, p: new T.Vector3(x, y, z), min: minZoom || 0, on: false };
      S.labels.push(l);
      return l;
    }
    var dispatchLabels = null;
    function setDispatchPins(pins) {
      if (dispatchLabels) dispatchLabels.forEach(function (label) { label.el.remove(); });
      dispatchLabels = pins && pins.map(function (pin) {
        var lot = LM_MAP[pin.landmark] || cell(pin.x, pin.y);
        var x = pin.x + ((lot?.w || lot?.pw || 1) - 1) / 2;
        var y = pin.y + ((lot?.h || lot?.ph || 1) - 1) / 2;
        var label = addLabel(pin.text, cellX(x), groundY(pin.x, pin.y) + 1.55, cellZ(y),
          'dispatch-pin map-pin', 0, 'button');
        S.labels.pop();
        label.district = pin.district;
        label.el.type = 'button';
        label.el.title = pin.name;
        label.el.setAttribute('aria-label', pin.name + ' · ' + pin.text);
        label.el.dataset.warAction = 'chooseDispatchPin';
        label.el.dataset.id = pin.id;
        var icon = window.WAR_ICONS?.get(pin.icon);
        if (icon) label.el.insertAdjacentHTML('afterbegin', icon);
        return label;
      });
      S.dirty = true;
    }
    function homeLabel(c, X, gy, Z) {
      var mine = ownSitePids.has(c.pid);
      var military = /^(city|camp|fort|outpost|watchtower|granary|bastion|waterfort)$/.test(c.shop || '');
      var l = addLabel(c.title, X, gy + 0.85, Z, 'home map-pin', mine ? 0.33 : military ? 0.62 : 1.25, 'button');
      l.el.style.setProperty('--pin-color', c.ownerFg || '#5c6e7e');
      if (mine) l.el.classList.add('allied');
      l.el.type = 'button';
      l.el.addEventListener('click', function () { selectCell(c.ax, c.ay); });
      l.district = c.district;
      l.pid = c.pid;
      l.prio = mine ? 0 : 3;
      S.labels.pop();
      S.homeLabels.push(l);
    }
    function buildLabels() {
      (BASE.districts || []).forEach(function (district) {
        var label = addLabel(district.name, cellX(district.x), groundY(district.x, district.y) + 3, cellZ(district.y), 'district', 0);
        label.max = 0.48;
        label.district = district.id;
      });
      (BASE.landmarks || []).forEach(function (lm) {
        var stronghold = lm.kind === 'capital' || lm.kind === 'pass';
        var topY = groundY(lm.x, lm.y) + (stronghold ? 1.45 : 1.15);
        var region = BASE.regions.find(function (area) {
          return lm.x >= area.x0 && lm.x < area.x0 + area.w && lm.y >= area.y0 && lm.y < area.y0 + area.h;
        });
        var l = addLabel(lm.name, cellX(lm.x) + (lm.w - 1) / 2, topY, cellZ(lm.y) + (lm.h - 1) / 2,
          'lm map-pin' + (stronghold ? ' capital' : ''), stronghold ? 0 : lm.kind === 'market' ? 0.9 : 0.64, 'button');
        l.el.type = 'button';
        l.el.addEventListener('click', function () { selectLm(LM_MAP[lm.id]); });
        if (lm.faction && D.FACTIONS[lm.faction]) l.el.style.borderLeft = '4px solid ' + D.FACTIONS[lm.faction].css;
        l.district = lm.sector || region?.id;
        landmarkLabels[lm.id] = l;
      });
      (BASE.roadLabels || []).forEach(function (rl) {
        addLabel(rl.name, wx(rl.x), groundY(Math.floor(rl.x), Math.floor(rl.y)) + 0.3, wz(rl.y),
          'road' + (rl.main ? ' main' : ''), rl.main ? 1.02 : 1.35);
      });
      (BASE.places || []).forEach(function (pl) {
        addLabel(pl.name, cellX(pl.x), groundY(Math.floor(pl.x), Math.floor(pl.y)) + 0.5, cellZ(pl.y), 'place', 1.1);
      });
      var rp = riverPath();
      [25, 92].forEach(function (row, i) {
        var r = rp[row];
        if (r) addLabel('丹江', r.x - W / 2, 0, row - H / 2 + 0.5, 'river', i ? 0.7 : 0);
      });
    }
    var _p = new T.Vector3();
    var PRIO = { district: -1, capital: 0, lm: 1, home: 2, place: 3, road: 4, river: 5 };
    function prioOf(l) {
      if (l.prio != null) return l.prio;
      var c = l.el.className, best = 6;
      Object.keys(PRIO).forEach(function (k) { if ((' ' + c + ' ').indexOf(' ' + k + ' ') >= 0) best = Math.min(best, PRIO[k]); });
      return (l.prio = best);
    }
    function placeLabels() {
      if (!S.dirty || S.mode !== 'map') return;
      S.dirty = false;
      var all = S.labels.concat(S.homeLabels);
      if (dispatchLabels) {
        for (var ordinary of all) {
          if (!ordinary.on) continue;
          ordinary.el.style.display = 'none';
          ordinary.on = false;
        }
        all = dispatchLabels.slice();
      }
      var selected = cell(S.selX, S.selY);
      all.sort(function (a, b) {
        var aSelected = selected && a.pid != null && a.pid === selected.pid;
        var bSelected = selected && b.pid != null && b.pid === selected.pid;
        return Number(Boolean(bSelected)) - Number(Boolean(aSelected)) || prioOf(a) - prioOf(b) ||
          a.p.distanceToSquared(S.target) - b.p.distanceToSquared(S.target);
      });
      var zoom = 18 / S.dist, taken = [];
      var labelLimit = dispatchLabels ? Infinity : Math.max(3, Math.min(mobile ? 6 : 10, Math.floor(S.vw * S.vh / 48000)));
      var top = 54, bottom = S.vh - 16;
      var rect = canvas.getBoundingClientRect();
      var topbar = document.querySelector('.topbar');
      var dock = document.querySelector('.war-hud');
      var tools = document.querySelector('.map-tools')?.getBoundingClientRect();
      var picker = dispatchLabels && document.getElementById('warMapPick')?.getBoundingClientRect();
      if (topbar) top = Math.max(top, topbar.getBoundingClientRect().bottom - rect.top + 6);
      if (dock && dock.getBoundingClientRect().height) bottom = Math.min(bottom, dock.getBoundingClientRect().top - rect.top - 8);
      if (tools?.height) taken.push({ x0: tools.left - rect.left, x1: tools.right - rect.left,
        y0: tools.top - rect.top, y1: tools.bottom - rect.top });
      if (picker?.height) taken.push({ x0: picker.left - rect.left, x1: picker.right - rect.left,
        y0: picker.top - rect.top, y1: picker.bottom - rect.top });
      var placedCount = 0;
      for (var i = 0; i < all.length; i++) {
        var l = all[i];
        _p.copy(l.p).project(S.cam);
        var isSelected = l.pid != null && selected && selected.pid === l.pid;
        var vis = _p.z < 1 && _p.x > -1.08 && _p.x < 1.08 && _p.y > -1.08 && _p.y < 1.08 && (isSelected || zoom >= l.min) && (!l.max || zoom <= l.max);
        var sx = (_p.x + 1) / 2 * S.vw, sy = (1 - _p.y) / 2 * S.vh;
        if (vis && !inActiveRegion(l.district)) vis = false;
        if (vis && (sy < top || sy > bottom || (!isSelected && placedCount >= labelLimit))) vis = false;
        if (vis) {
          if (!l.w) { l.el.style.display = ''; l.on = true; l.w = l.el.offsetWidth || 44; l.h = l.el.offsetHeight || 16; }
          var r = { x0: sx - l.w / 2 - 4, x1: sx + l.w / 2 + 4, y0: sy - l.h / 2 - 3, y1: sy + l.h / 2 + 3 };
          if (r.x0 < 4 || r.x1 > S.vw - 4 || r.y0 < top || r.y1 > bottom) vis = false;
          for (var k = 0; vis && k < taken.length; k++) {
            var t = taken[k];
            if (r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0) { vis = false; break; }
          }
          if (vis) { taken.push(r); placedCount++; }
        }
        if (!vis) { if (l.on !== false) { l.el.style.display = 'none'; l.on = false; } continue; }
        if (l.on !== true) { l.el.style.display = ''; l.on = true; }
        l.el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-50%)';
      }
    }

    /* ================================================================
     * 选中地块边框高亮 & 建造粒子反馈
     * ================================================================ */
    function buildSel() {
      var g = new T.Group();
      S.selMat = new T.MeshBasicMaterial({ color: 0xffd071, transparent: true, opacity: 0.88, depthWrite: false });
      S.selFill = new T.MeshBasicMaterial({ color: 0xf5c369, transparent: true, opacity: 0.095, depthWrite: false });
      g.visible = false;
      return g;
    }
    function selShape(outline, parcel) {
      var g = S.sel;
      for (var child of g.children.slice()) { g.remove(child); child.geometry.dispose(); }
      var line = new Batch(), fill = new Batch();
      if (parcel) {
        eachParcelCell(parcel, function (piece, q) {
          drapeParcel(fill, q, 0xffffff, 0.026, piece);
          parcelEdges.forEach(function ([dx, dy], k) {
            if (cell(piece.x + dx, piece.y + dy)?.pid !== piece.pid) paintSelectionEdge(line, piece, q, k, 0.032, 0xffffff, 0.029);
          });
        });
      } else {
        var inner = joinedParcelInset(outline, 0.032);
        drapeParcel(fill, outline, 0xffffff, 0.026);
        for (var k = 0; k < outline.length; k++) {
          var next = (k + 1) % outline.length;
          drapeParcel(line, [outline[k], outline[next], inner[next], inner[k]], 0xffffff, 0.029);
        }
      }
      for (var [batch, material, order] of [[fill, S.selFill, 9], [line, S.selMat, 10]]) {
        if (!batch.p.length) continue;
        var mesh = batch.mesh(material);
        mesh.renderOrder = order;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        g.add(mesh);
      }
      g.visible = true; S.dirty = true;
    }
    function selectCell(x, y) {
      S.selX = x; S.selY = y;
      var c = cell(x, y);
      if (!c || !inActiveRegion(c.district) || (!c.buildable && !c.npc && !c.owner)) { S.sel.visible = false; S.dirty = true; onSelectParcel(null); return; }
      var bx = pbox(c);
      S.selX = bx.ax; S.selY = bx.ay;
      selShape(null, c);
      onSelectParcel(cell(bx.ax, bx.ay));
    }
    function selectLm(lm) {
      if (!inActiveRegion(lm.sector)) return selectCell(-1, -1);
      S.selX = -1; S.selY = -1;
      selShape(lmBox(lm).q);
      onSelectLandmark(lm);
    }
    function burst(x, y) {
      var colors = [0xd9cfb4, 0xf2c94c, 0x87ad62], q0 = cc(x, y), g = new T.Group(), X = q0[0], Y = groundY(x, y) + 0.2, Z = q0[1];
      for (var i = 0; i < 16; i++) {
        var m = new T.Mesh(geoBox(), new T.MeshLambertMaterial({ color: colors[i % 3], transparent: true }));
        m.scale.setScalar(0.08); m.position.set(X, Y, Z);
        var a = Math.random() * Math.PI * 2, sp = 0.8 + Math.random() * 1.1;
        m.userData.v = new T.Vector3(Math.cos(a) * sp, 2.2 + Math.random() * 1.4, Math.sin(a) * sp);
        g.add(m);
      }
      g.userData.t0 = performance.now();
      S.mapRoot.add(g);
      (S.bursts || (S.bursts = [])).push(g);
    }

    function setPlotBuild(x, y, buildId, factionId) {
      var c = cell(x, y);
      if (!c || !c.buildable || c.npc) return null;
      if (buildId === 'clear') {
        if (!PLAYER_BUILDINGS.delete(c.pid)) return null;
        placeOnParcel(c.pid, null, null, '', false, false);
      } else {
        if (!playerBuildAllowed(c.pid, buildId)) return null;
        var chosen = Object.hasOwn(D.FACTIONS, factionId) ? factionId : 'chushui';
        PLAYER_BUILDINGS.set(c.pid, [buildId, chosen]);
        placeOnParcel(c.pid, buildId, chosen, D.BUILD_BY_ID[buildId].name, false, true);
      }
      try { window.localStorage.setItem(SAVE_KEY, JSON.stringify(Object.fromEntries(PLAYER_BUILDINGS))); }
      catch (error) { /* The current preview session can still keep its buildings in memory. */ }
      rebuildPlots(false);
      burst(c.ax, c.ay);
      selectCell(c.ax, c.ay);
      return cell(c.ax, c.ay);
    }

    function marchCurve(points) {
      var curve = new T.CurvePath();
      var vectors = points.map(function (point) {
        var x = point[0], y = point[1];
        return new T.Vector3(cellX(x), Math.max(groundY(x, y), roadH(x + 0.5, y + 0.5)) + 0.24, cellZ(y));
      });
      for (var i = 1; i < vectors.length; i++) curve.add(new T.LineCurve3(vectors[i - 1], vectors[i]));
      return curve;
    }

    var marchPreviews = [];
    function setMarchPreview(path) {
      setMarchPreviews(path ? [path] : []);
    }
    function setMarchPreviews(paths) {
      for (var old of marchPreviews) {
        S.mapRoot.remove(old);
        old.geometry.dispose();
        old.material.dispose();
      }
      marchPreviews = [];
      for (var path of paths) {
        if (path.length < 2) continue;
        var line = new T.Mesh(new T.TubeGeometry(marchCurve(path), Math.min(240, Math.max(16, path.length * 2)), 0.06, 5),
          new T.MeshBasicMaterial({ color: 0xf1ab3c, transparent: true, opacity: 0.78, depthTest: false }));
        line.renderOrder = 10;
        S.mapRoot.add(line);
        marchPreviews.push(line);
      }
      S.dirty = true;
    }

    function setWarSites(data) {
      if (data.weather) setWeather(data.weather);
      var factions = ['chushui', 'qinchuan', 'shangluo'];
      var colors = new Map(data.sides.map(function (s, i) { return [s.id, factions[i % factions.length]]; }));
      var owners = new Map(data.sides.map(function (s) { return [s.id, s.name]; }));
      ownSitePids = new Set(data.sites.filter(function (site) {
        return data.me?.side && site.owner === data.me.side.id;
      }).map(function (site) { return site.pid; }));
      var signature = JSON.stringify([data.me?.side?.id, data.sites.map(function (s) { return [s.id, s.owner, s.npc, s.name]; })]);
      if (signature !== appliedSites) {
        appliedSites = signature;
        var presets = new Map(BASE.presetPlots.map(function (p) { return [p.pid, p]; }));
        var defaults = new Map(BASE.npcPlots.concat(BASE.presetPlots).map(function (p) { return [p.pid, p]; }));
        PLAYER_BUILDINGS.forEach(function (_, pid) {
          var old = defaults.get(pid);
          placeOnParcel(pid, old?.shop, old?.faction, old?.name, !!old, !!old?.name);
        });
        PLAYER_BUILDINGS.clear();
        data.sites.forEach(function (site) {
          var faction = colors.get(site.owner) || site.npc || 'neutral';
          if (site.landmark) {
            if (LM_MAP[site.landmark]) LM_MAP[site.landmark].faction = faction;
            var label = landmarkLabels[site.landmark];
            if (label) {
              var facShort = owners.get(site.owner) || (D.FACTIONS[faction] ? D.FACTIONS[faction].short : '守备');
              label.el.textContent = label.el.classList.contains('capital') ? site.name + ' · ' + facShort : site.name;
              label.el.style.borderLeft = '4px solid ' + D.FACTIONS[faction].css;
              label.w = 0;
            }
          } else {
            var preset = presets.get(site.pid);
            var militarySecondary = site.secondary && ['outpost', 'granary'].includes(site.type);
            var model = site.built || militarySecondary ? (data.rules.build[site.type]?.model || site.type) : defaults.get(site.pid)?.shop;
            if (!model && site.secondary) model = site.type === 'market' ? 'streetfront' : 'homestead';
            if (!model) return;
            if (site.secondary && !site.owner && !militarySecondary && defaults.has(site.pid)) return;
            placeOnParcel(site.pid, model, faction, site.name,
              !!preset || !!site.npc || Boolean(site.secondary), !site.secondary);
            if (site.built) PLAYER_BUILDINGS.set(site.pid, [model, faction]);
          }
        });
        rebuildLandmarks();
        rebuildPlots(false);
      }
      var routes = JSON.stringify(data.armies.map(function (a) { return [a.id, a.status, a.from, a.to, a.at]; }));
      if (routes === routeLayer.userData.signature) return;
      routeLayer.userData.signature = routes;
      routeLayer.children.slice().forEach(function (mesh) {
        routeLayer.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      });
      marchPins = [];
      S.mapRoot.add(routeLayer);
      data.armies.forEach(function (army) {
        if (!['marching', 'transferring', 'returning'].includes(army.status)) return;
        var tint = army.side === data.me?.side?.id ? 0x29a7cb : 0xe2583e;
        if (!army.path || army.path.length < 2) return;
        var points = army.path;
        var curve = marchCurve(points);
        var track = new T.Mesh(new T.TubeGeometry(curve, Math.min(280, Math.max(20, points.length * 2)), 0.06, 5),
          new T.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.9, depthTest: false }));
        var pin = new T.Mesh(new T.ConeGeometry(0.28, 0.75, 6), new T.MeshBasicMaterial({ color: tint, depthTest: false }));
        track.renderOrder = 11; pin.renderOrder = 12;
        routeLayer.add(track, pin);
        marchPins.push({ pin: pin, curve: curve, start: army.departed, end: army.at });
      });
    }

    /* ================================================================
     * 资产展台（懒加载 GLB 库，仅在用户切到资产展台时加载）
     * ================================================================ */
    var pbrLoads = new Map(), viewerSubject = null, viewerRequest = 0, viewerCenterY = 2.2, viewerCombatState = null;
    function galleryGLB(file) {
      if (!pbrLoads.has(file)) {
        pbrLoads.set(file, window.JZG_GLB.loadGLB(T, file).then(function (result) {
          return result.group;
        }).catch(function (error) {
          pbrLoads.delete(file);
          throw error;
        }));
      }
      return pbrLoads.get(file);
    }

    function createViewerCombatFx(modelRoot, fxKind, facHex) {
      var nodes = Object.create(null);
      modelRoot.traverse(function (ch) {
        if (ch.name && ch !== modelRoot && !ch.isMesh) {
          nodes[ch.name] = ch;
          ch.userData._bp = ch.position.clone();
          ch.userData._br = ch.rotation.clone();
        }
      });
      var fxGroup = new T.Group();
      fxGroup.name = '_viewer_fx';
      modelRoot.add(fxGroup);

      function addFxMesh(geo, mat) {
        var m = new T.Mesh(geo, mat);
        m.userData.ownsGeo = true;
        fxGroup.add(m);
        return m;
      }

      var state = { kind: fxKind, nodes: nodes, fxGroup: fxGroup, items: [], t0: performance.now() * 0.001 };
      var glowCol = facHex || 0xffc857;

      if (fxKind === 'siege') state.ramBody = { object: modelRoot, z: modelRoot.position.z };
      if (fxKind === 'spear') {
        for (var i = 0; i < 6; i++) {
          var row = Math.floor(i / 3), col = i % 3;
          var gStreak = new T.ConeGeometry(0.11, 1.35, 8);
          gStreak.rotateX(Math.PI / 2);
          var streak = addFxMesh(gStreak, new T.MeshBasicMaterial({ color: 0xffe8a6, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
          streak.position.set((col - 1) * 1.05 + 0.30, 1.65, (row - 0.5) * 1.15 + 2.35);
          state.items.push({ type: 'streak', mesh: streak, row: row, idx: i });
        }
        var ring = addFxMesh(new T.RingGeometry(0.28, 0.56, 24), new T.MeshBasicMaterial({ color: glowCol, transparent: true, opacity: 0, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false }));
        ring.position.set(0, 1.55, 2.75);
        state.items.push({ type: 'ring', mesh: ring });
        for (var s = 0; s < 10; s++) {
          var sp = addFxMesh(new T.BoxGeometry(0.08, 0.08, 0.24), new T.MeshBasicMaterial({ color: s % 2 ? 0xfff0b3 : 0xff7b2e, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
          var a = (s / 10) * Math.PI * 2;
          state.items.push({ type: 'spark', mesh: sp, vx: Math.cos(a) * 1.4, vy: Math.sin(a) * 1.1 + 0.4, vz: 0.6 + (s % 3) * 0.35 });
        }
      } else if (fxKind === 'cavalry') {
        for (var w = 0; w < 6; w++) {
          var gWind = new T.ConeGeometry(0.09, 1.9, 6);
          gWind.rotateX(-Math.PI / 2);
          var wm = addFxMesh(gWind, new T.MeshBasicMaterial({ color: w % 2 ? glowCol : 0xfff2cc, transparent: true, opacity: 0.45, blending: T.AdditiveBlending, depthWrite: false }));
          state.items.push({ type: 'wind', mesh: wm, lane: (w % 2 === 0 ? -0.86 : 0.86) + ((w % 3) - 1) * 0.25, y: 1.05 + (w % 3) * 0.45, phase: w * 0.17 });
        }
        for (var d = 0; d < 12; d++) {
          var dm = addFxMesh(new T.IcosahedronGeometry(0.20, 0), new T.MeshBasicMaterial({ color: 0xd8c7a3, transparent: true, opacity: 0.5, depthWrite: false }));
          state.items.push({ type: 'dust', mesh: dm, lane: d % 2 === 0 ? -0.86 : 0.86, ox: ((d % 5) - 2) * 0.16, phase: d / 12 });
        }
      } else if (fxKind === 'archer') {
        for (var ar = 0; ar < 12; ar++) {
          var idxA = ar % 6, rA = Math.floor(idxA / 3), cA = idxA % 3;
          var ag = new T.Group();
          var shaft = new T.Mesh(new T.CylinderGeometry(0.018, 0.018, 0.92, 5).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffe08a }));
          shaft.userData.ownsGeo = true;
          var trail = new T.Mesh(new T.ConeGeometry(0.065, 1.15, 6).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffa630, transparent: true, opacity: 0.65, blending: T.AdditiveBlending, depthWrite: false }));
          trail.position.z = -0.70;
          trail.userData.ownsGeo = true;
          ag.add(shaft, trail);
          fxGroup.add(ag);
          state.items.push({ type: 'arrow', mesh: ag, sx: (cA - 1) * 1.05 - 0.06, sy: 1.42, sz: (rA - 0.5) * 1.15 + 0.55, phase: (ar / 12) });
        }
        for (var ir = 0; ir < 3; ir++) {
          var iring = addFxMesh(new T.RingGeometry(0.14, 0.34, 18).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffbe55, transparent: true, opacity: 0, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false }));
          iring.position.set((ir - 1) * 1.05, 0.12, 3.85);
          state.items.push({ type: 'hit_ring', mesh: iring, phase: ir * 0.33 });
        }
      } else if (fxKind === 'banner') {
        for (var br = 0; br < 3; br++) {
          var aura = addFxMesh(new T.RingGeometry(1.15, 1.48, 32).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: br % 2 ? 0xf5c851 : glowCol, transparent: true, opacity: 0, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false }));
          aura.position.y = 0.14;
          state.items.push({ type: 'aura', mesh: aura, phase: br / 3 });
        }
        for (var em = 0; em < 14; em++) {
          var ep = addFxMesh(new T.IcosahedronGeometry(0.06, 0), new T.MeshBasicMaterial({ color: em % 2 ? 0xffe27a : glowCol, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false }));
          state.items.push({ type: 'ember', mesh: ep, ang: (em / 14) * Math.PI * 2, rad: 0.8 + (em % 4) * 0.28, phase: em / 14 });
        }
      } else if (fxKind === 'brazier') {
        for (var bf = 0; bf < 12; bf++) {
          var bp = addFxMesh(new T.IcosahedronGeometry(0.055, 0), new T.MeshBasicMaterial({ color: bf % 2 ? 0xffb838 : 0xff5a1f, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false }));
          state.items.push({ type: 'brazier_spark', mesh: bp, ang: (bf / 12) * Math.PI * 2, rad: 0.18 + (bf % 3) * 0.18, phase: bf / 12 });
        }
      }
      return state;
    }

    function updateViewerCombat(t) {
      var st = viewerCombatState;
      if (!st) return;
      var active = !!S.viewerCombat;
      st.fxGroup.visible = active;
      var nodes = st.nodes;
      if (!active) {
        if (st.ramBody) st.ramBody.object.position.z = st.ramBody.z;
        Object.keys(nodes).forEach(function (k) {
          var n = nodes[k];
          if (n.userData._bp) n.position.copy(n.userData._bp);
          if (n.userData._br) n.rotation.copy(n.userData._br);
          n.scale.set(1, 1, 1);
        });
        return;
      }

      if (st.kind === 'spear') {
        var cyc = (t * 0.85) % 1;
        // 蓄力后撤 -> 爆发齐刺 -> 回位
        var thrust = cyc < 0.25 ? -Math.sin((cyc / 0.25) * Math.PI * 0.5) * 0.18
          : (cyc < 0.42 ? -0.18 + ((cyc - 0.25) / 0.17) * 0.88
          : (cyc < 0.62 ? 0.70 : 0.70 * (1 - (cyc - 0.62) / 0.38)));
        var hitK = cyc >= 0.38 && cyc <= 0.68 ? 1 - Math.abs((cyc - 0.50) / 0.18) : 0;
        for (var i = 0; i < 6; i++) {
          var sp = nodes['weapon_spear_' + i];
          var rowDelay = i < 3 ? 0 : 0.04;
          var localT = Math.max(-0.2, thrust - rowDelay);
          if (sp) {
            sp.position.z = sp.userData._bp.z + localT;
            sp.rotation.x = sp.userData._br.x + localT * 0.18;
          }
          var sol = nodes['soldier_' + i];
          if (sol) {
            sol.position.z = sol.userData._bp.z + localT * 0.26;
            sol.rotation.x = localT * 0.12;
          }
        }
        if (nodes.squad_flag) nodes.squad_flag.rotation.y = Math.sin(t * 4.5) * 0.16;
        st.items.forEach(function (it) {
          if (it.type === 'streak') {
            it.mesh.material.opacity = Math.max(0, hitK * 0.88);
            it.mesh.scale.set(1, 1, 0.5 + hitK * 1.15);
          } else if (it.type === 'ring') {
            var rp = cyc >= 0.38 && cyc <= 0.85 ? (cyc - 0.38) / 0.47 : 0;
            it.mesh.material.opacity = rp > 0 ? (1 - rp) * 0.85 : 0;
            it.mesh.scale.setScalar(0.5 + rp * 2.6);
          } else if (it.type === 'spark') {
            var spP = cyc >= 0.40 && cyc <= 0.88 ? (cyc - 0.40) / 0.48 : 0;
            it.mesh.material.opacity = spP > 0 ? (1 - spP) * 0.95 : 0;
            it.mesh.position.set(it.vx * spP, 1.55 + it.vy * spP - 1.4 * spP * spP, 2.55 + it.vz * spP);
          }
        });
      } else if (st.kind === 'cavalry') {
        for (var c = 0; c < 2; c++) {
          var ph = t * 7.8 + c * 1.9;
          var bounce = Math.abs(Math.sin(ph)) * 0.16;
          var pitch = Math.cos(ph) * 0.085;
          var cu = nodes['cav_unit_' + c];
          if (cu) {
            cu.position.y = cu.userData._bp.y + bounce;
            cu.rotation.x = pitch;
          }
          var ln = nodes['weapon_lance_' + c];
          if (ln) {
            var lunge = Math.max(0, Math.sin(t * 2.8 + c * 1.2)) * 0.42;
            ln.position.y = ln.userData._bp.y + bounce;
            ln.position.z = ln.userData._bp.z + lunge;
            ln.rotation.x = pitch * 0.7 + lunge * 0.12;
          }
        }
        st.items.forEach(function (it) {
          if (it.type === 'wind') {
            var u = (t * 2.2 + it.phase) % 1;
            it.mesh.position.set(it.lane, it.y, 2.5 - u * 4.4);
            it.mesh.material.opacity = Math.sin(u * Math.PI) * 0.58;
          } else if (it.type === 'dust') {
            var du = (t * 1.65 + it.phase) % 1;
            it.mesh.position.set(it.lane + it.ox * (1 + du), 0.16 + du * 0.72, -0.35 - du * 2.2);
            it.mesh.scale.setScalar(0.55 + du * 1.55);
            it.mesh.material.opacity = (1 - du) * 0.55;
          }
        });
      } else if (st.kind === 'archer') {
        var ac = (t * 0.65) % 1;
        var drawK = ac < 0.45 ? ac / 0.45 : (ac < 0.60 ? 1.0 : Math.max(0, 1 - (ac - 0.60) * 6));
        for (var a = 0; a < 6; a++) {
          var bw = nodes['weapon_bow_' + a];
          if (bw) {
            bw.rotation.x = -0.32 * drawK;
            bw.position.z = bw.userData._bp.z - 0.06 * drawK;
          }
        }
        st.items.forEach(function (it) {
          if (it.type === 'arrow') {
            var u = (t * 0.95 + it.phase) % 1;
            var dist = 3.25, apex = 1.65;
            var z = it.sz + u * dist;
            var y = it.sy + Math.sin(u * Math.PI) * apex - u * 1.25;
            var dy = Math.cos(u * Math.PI) * Math.PI * apex - 1.25;
            it.mesh.position.set(it.sx, Math.max(0.12, y), z);
            it.mesh.rotation.x = -Math.atan2(dy, dist);
            it.mesh.visible = u < 0.96;
          } else if (it.type === 'hit_ring') {
            var hu = (t * 0.95 + it.phase) % 1;
            it.mesh.material.opacity = hu < 0.35 ? (1 - hu / 0.35) * 0.78 : 0;
            it.mesh.scale.setScalar(0.4 + (hu / 0.35) * 1.9);
          }
        });
      } else if (st.kind === 'siege') {
        var sc = (Math.max(0, t - st.t0) * 0.48) % 1;
        var roll = Math.min(1, sc / 0.38, (1 - sc) / 0.25);
        var advance = 0.62 * roll * roll * (3 - 2 * roll);
        st.ramBody.object.position.z = st.ramBody.z + advance;
        for (var i = 0; i < 4; i++) {
          var wheel = nodes['wheel_' + i];
          if (wheel) wheel.rotation.x = wheel.userData._br.x + advance / 0.46;
        }
        var swing = sc < 0.35 ? 0 : sc < 0.52 ? -(sc - 0.35) / 0.17 * 0.44
          : sc < 0.64 ? -0.44 + (sc - 0.52) / 0.12 * 1.02
            : 0.58 * Math.exp(-(sc - 0.64) * 15) * Math.cos((sc - 0.64) * 18);
        if (nodes.ram_log) {
          nodes.ram_log.position.z = nodes.ram_log.userData._bp.z + swing;
          nodes.ram_log.rotation.x = nodes.ram_log.userData._br.x - swing * 0.12;
        }
      } else if (st.kind === 'banner') {
        for (var f = 0; f < 3; f++) {
          var fn = nodes['flag_wave_' + f];
          if (fn) {
            fn.rotation.y = Math.sin(t * 5.2 - f * 0.85) * (0.14 + f * 0.08);
          }
        }
        if (nodes.guard_weapon_0) {
          nodes.guard_weapon_0.rotation.x = -0.18 + Math.sin(t * 3.4) * 0.28;
        }
        st.items.forEach(function (it) {
          if (it.type === 'aura') {
            var au = (t * 0.55 + it.phase) % 1;
            it.mesh.scale.setScalar(0.75 + au * 2.1);
            it.mesh.material.opacity = (1 - au) * 0.75;
          } else if (it.type === 'ember') {
            var eu = (t * 0.45 + it.phase) % 1;
            var ang = it.ang + t * 0.9;
            it.mesh.position.set(Math.cos(ang) * it.rad, 0.25 + eu * 3.8, Math.sin(ang) * it.rad);
            it.mesh.material.opacity = Math.sin(eu * Math.PI) * 0.9;
          }
        });
      } else if (st.kind === 'brazier') {
        if (nodes.flame_core) {
          nodes.flame_core.scale.set(1 + Math.sin(t * 11) * 0.09, 1 + Math.sin(t * 15 + 0.7) * 0.16, 1 + Math.cos(t * 12) * 0.09);
          nodes.flame_core.rotation.y = t * 1.2;
        }
        st.items.forEach(function (it) {
          if (it.type === 'brazier_spark') {
            var bu = (t * 0.85 + it.phase) % 1;
            it.mesh.position.set(Math.cos(it.ang + t * 1.4) * it.rad * (1 + bu), 2.15 + bu * 1.85, Math.sin(it.ang + t * 1.4) * it.rad * (1 + bu));
            it.mesh.material.opacity = (1 - bu) * 0.95;
          }
        });
      } else if (st.kind === 'barber') {
        if (nodes.barber_pole) nodes.barber_pole.rotation.y = t * 2.4;
      } else if (st.kind === 'boat') {
        var bob = Math.sin(t * 2.2) * 0.08;
        var roll = Math.sin(t * 1.65) * 0.055;
        if (nodes.boat_hull) {
          nodes.boat_hull.position.y = nodes.boat_hull.userData._bp.y + bob;
          nodes.boat_hull.rotation.z = roll;
          nodes.boat_hull.rotation.x = Math.cos(t * 1.9) * 0.03;
        }
        var rowAng = Math.sin(t * 3.1) * 0.34, rowDip = Math.cos(t * 3.1) * 0.16;
        if (nodes.oar_l) {
          nodes.oar_l.position.y = nodes.oar_l.userData._bp.y + bob;
          nodes.oar_l.rotation.y = rowAng;
          nodes.oar_l.rotation.z = rowDip;
        }
        if (nodes.oar_r) {
          nodes.oar_r.position.y = nodes.oar_r.userData._bp.y + bob;
          nodes.oar_r.rotation.y = -rowAng;
          nodes.oar_r.rotation.z = -rowDip;
        }
      } else if (st.kind === 'willow') {
        for (var wf = 0; wf < 6; wf++) {
          var fnw = nodes['frond_' + wf];
          if (fnw) {
            fnw.rotation.z = Math.sin(t * 2.1 + wf * 0.85) * 0.12 + 0.04;
            fnw.rotation.x = Math.cos(t * 1.7 + wf * 1.1) * 0.08;
          }
        }
      } else if (st.kind === 'walk') {
        var stride = Math.sin(t * 6.2), strideB = Math.abs(Math.cos(t * 6.2)) * 0.06;
        if (nodes.ped_body) {
          nodes.ped_body.position.y = nodes.ped_body.userData._bp.y + strideB;
          nodes.ped_body.rotation.y = stride * 0.08;
        }
        if (nodes.ped_head) {
          nodes.ped_head.position.y = nodes.ped_head.userData._bp.y + strideB;
          nodes.ped_head.rotation.y = -stride * 0.06;
        }
        if (nodes.leg_l) nodes.leg_l.rotation.x = stride * 0.56;
        if (nodes.leg_r) nodes.leg_r.rotation.x = -stride * 0.56;
        if (nodes.arm_l) nodes.arm_l.rotation.x = -stride * 0.48;
        if (nodes.arm_r) nodes.arm_r.rotation.x = stride * 0.48;
      } else if (st.kind === 'flap') {
        var flap = Math.sin(t * 8.5);
        var hover = Math.sin(t * 8.5 - 0.6) * 0.16;
        if (nodes.bird_body) {
          nodes.bird_body.position.y = nodes.bird_body.userData._bp.y + hover;
          nodes.bird_body.rotation.x = Math.cos(t * 8.5) * 0.08;
        }
        if (nodes.wing_l) {
          nodes.wing_l.position.y = nodes.wing_l.userData._bp.y + hover;
          nodes.wing_l.rotation.z = -flap * 0.52;
        }
        if (nodes.wing_r) {
          nodes.wing_r.position.y = nodes.wing_r.userData._bp.y + hover;
          nodes.wing_r.rotation.z = flap * 0.52;
        }
      }
    }

    var viewerStdMat = new T.MeshStandardMaterial({ color: 0xd0c9bc, vertexColors: true, roughness: 0.88, metalness: 0.04, flatShading: true });
    var pedestal = new T.Mesh(new T.CylinderGeometry(7.2, 7.6, 0.45, 36), new T.MeshStandardMaterial({ color: 0x333c48, roughness: 0.90 }));
    pedestal.position.y = -0.23; pedestal.receiveShadow = true;
    S.viewerRoot.add(pedestal);
    var vGrid = new T.GridHelper(22, 22, 0x5c697a, 0x3d4654); vGrid.position.y = 0.005;
    S.viewerRoot.add(vGrid);

    async function setViewerAsset(assetId, factionId) {
      S.viewerAssetId = assetId || S.viewerAssetId;
      S.viewerFactionId = factionId || S.viewerFactionId;
      var request = ++viewerRequest;
      if (viewerSubject) {
        S.viewerRoot.remove(viewerSubject);
        viewerSubject.traverse(function (ch) {
          if (!ch.isMesh) return;
          ch.material.dispose();
          if (viewerSubject.userData.ownsGeometry || ch.userData.ownsGeo) ch.geometry.dispose();
        });
        viewerSubject = null;
        viewerCombatState = null;
      }
      var item = D.ASSET_CATALOG.find(function (a) { return a.id === S.viewerAssetId; });
      var obj = new T.Group();
      if (item.kind === 'glb') {
        var file = S.viewerLod === 1 && item.fileLod1 ? item.fileLod1 : item.file;
        try {
          var mesh = await galleryGLB(file);
          if (request !== viewerRequest) return null;
          obj.add(mesh.clone());
        } catch (error) {
          return request === viewerRequest ? { error: true } : null;
        }
      } else if (item.kind === 'landmark') {
        var batch = new Batch();
        var lmCopy = Object.assign({}, item.landmark, { faction: S.viewerFactionId || item.landmark.faction || 'chushui' });
        buildLandmark(batch, lmCopy);
        obj.add(batch.mesh(viewerStdMat));
        obj.userData.ownsGeometry = true;
      } else if (item.kind === 'scene_build') {
        var bBatch = new Batch();
        var pw = item.pw || 2, ph = item.ph || 2;
        var fMock = { x: 0, y: 0.03, z: 0, r: 0, sx: pw * 0.92, sz: ph * 0.92 };
        var cMock = { ax: 10, ay: 10, pw: pw, ph: ph, shop: item.buildId, faction: S.viewerFactionId || 'chushui', owner: true, npc: false, citySite: pw * ph >= 6 };
        box(bBatch, null, 0, 0, 0, pw, 0.03, ph, 0xd9ccb0);
        if (item.buildId === 'shop' && pw >= 2) rowBuilding(bBatch, cMock, fMock, pw, ph);
        else unitBuilding(bBatch, cMock, fMock);
        obj.add(bBatch.mesh(viewerStdMat));
        obj.userData.ownsGeometry = true;
      } else if (item.kind === 'prop' && PROPS) {
        var pBatch = new Batch();
        box(pBatch, null, 0, 0, 0, 1.4, 0.03, 1.4, 0xd9ccb0);
        drawPropAt(pBatch, { x: 0, y: 0.03, z: 0, r: 0 }, item.propId, 0, 0, 1);
        obj.add(pBatch.mesh(viewerStdMat));
        obj.userData.ownsGeometry = true;
      } else {
        var fac = D.FACTIONS[S.viewerFactionId] || D.FACTIONS.qinchuan;
        var geometry = M.buildThreeGeometry(T, item.id, fac.color);
        obj.add(new T.Mesh(geometry, viewerStdMat));
        obj.userData.ownsGeometry = true;
      }
      var bb = new T.Box3().setFromObject(obj), size = new T.Vector3(), center = new T.Vector3();
      bb.getSize(size); bb.getCenter(center);
      var scale = 6.6 / (Math.max(size.x, size.y, size.z) || 1);
      obj.scale.setScalar(scale);
      obj.position.set(-center.x * scale, -bb.min.y * scale + 0.02, -center.z * scale);
      viewerCenterY = size.y * scale / 2;
      var verts = 0, tris = 0;
      var facTint = item.factionTint ? (D.FACTIONS[S.viewerFactionId] || D.FACTIONS.qinchuan) : null;
      obj.traverse(function (ch) {
        if (ch.isMesh && ch.geometry) {
          ch.material = ch.material.clone();
          ch.material.wireframe = S.viewerWire;
          if (facTint && ch.material.name === 'M_faction_cloth') {
            ch.material.color.setHex(facTint.color);
          }
          verts += ch.geometry.attributes.position.count;
          tris += ch.geometry.index ? Math.floor(ch.geometry.index.count / 3) : Math.floor(ch.geometry.attributes.position.count / 3);
        }
      });
      if (item.combatFx && obj.children[0]) {
        viewerCombatState = createViewerCombatFx(obj.children[0], item.combatFx, facTint ? facTint.color : null);
      }
      viewerSubject = obj;
      S.viewerRoot.add(viewerSubject);
      pedestal.visible = item.id !== 'pbr_terrain';
      vGrid.visible = item.id !== 'pbr_terrain';
      return { vertices: verts, triangles: tris, kind: item.kind };
    }

    /* ================================================================
     * 初始化 WebGL 渲染器、太阳/天光与建图流程
     * ================================================================ */
    await yieldBuild('正在启动地图…');
    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true,
      preserveDrawingBuffer: !mobile && new URLSearchParams(location.search).get('capture') === '1',
      powerPreference: 'high-performance' });
    if (renderer.debug) renderer.debug.checkShaderErrors = false;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.localClippingEnabled = true;
    S.renderer = renderer;
    function failMap(error) {
      if (S.failed) return;
      S.failed = true;
      opts.onError?.(error);
    }
    canvas.addEventListener('webglcontextlost', function (event) {
      event.preventDefault();
      failMap(new Error('WebGL 上下文已丢失'));
    });

    var scene = new T.Scene();
    scene.fog = new T.Fog(0xdde5dc, 42, 165);
    S.scene = scene;
    var cam = new T.PerspectiveCamera(38, 1, 0.1, 900);
    S.cam = cam;

    var hemi = new T.HemisphereLight(0xfff6e2, 0xa89c7e, 1.1);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xfff0d6, 1.35);
    sun.position.set(-28, 48, 24);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -56; sun.shadow.camera.right = 56;
    sun.shadow.camera.top = 56; sun.shadow.camera.bottom = -56;
    sun.shadow.camera.near = 2; sun.shadow.camera.far = 160;
    sun.shadow.bias = -0.0007;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    scene.add(sun.target);

    S.mat = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    // The coarse DEM fills distant parts of the map. Hide it under the
    // detailed ground so a two-cell triangle cannot cut through a road or yard.
    S.backdropMat = S.mat.clone();
    S.backdropMat.clipIntersection = true;
    S.backdropMat.clippingPlanes = [
      new T.Plane(new T.Vector3(-1, 0, 0)), new T.Plane(new T.Vector3(1, 0, 0)),
      new T.Plane(new T.Vector3(0, 0, -1)), new T.Plane(new T.Vector3(0, 0, 1))
    ];
    function coverBackdrop(bounds) {
      var planes = S.backdropMat.clippingPlanes;
      planes[0].constant = wx(bounds.minX) + 0.5;
      planes[1].constant = -wx(bounds.maxX) + 0.5;
      planes[2].constant = wz(bounds.minY) + 0.5;
      planes[3].constant = -wz(bounds.maxY) + 0.5;
    }
    S.sel = buildSel();
    S.mapRoot.add(S.sel);
    scene.add(S.mapRoot);
    S.viewerRoot.visible = false;
    scene.add(S.viewerRoot);

    // 建图核心执行（快速完成路网变形、地面、古建地标、群山、水域、所有地块）
    await yieldBuild('正在铺设地形…');
    buildWarp();
    S.staticGroup = new T.Group();
    S.mapRoot.add(S.staticGroup);
    S.mapRoot.add(S.landmarkGroup);
    S.mapRoot.add(S.pbrGroup);
    var terrainBackdrop = null;

    function clearRegionGround() {
      if (!regionGround) return;
      S.staticGroup.remove(regionGround);
      regionGround.traverse(function (node) {
        if (node.isInstancedMesh) node.dispose();
        else if (node.geometry) node.geometry.dispose();
      });
      regionGround = null;
    }

    function appendRegionGround(bounds, includeRelief) {
      var batch = new Batch();
      buildStatic(batch, bounds.minY, bounds.maxY, bounds.minX, bounds.maxX);
      riverside(batch, bounds);
      window.JZGMapModels.attach(regionGround, batch);
      if (batch.p.length) regionGround.add(spatialMesh(batch.mesh(S.mat), 24));
      if (includeRelief) {
        var dem = buildTerrain(bounds);
        if (dem) regionGround.add(dem);
      }
    }

    async function buildRegionGround(revision) {
      var bounds = VIEW_PRESETS[activeRegion];
      pendingGround = null;
      clearRegionGround();
      regionGround = new T.Group();
      S.staticGroup.add(regionGround);
      addParcelGround();
      if (!terrainBackdrop) {
        terrainBackdrop = buildTerrain(bounds, true);
        if (terrainBackdrop) S.staticGroup.add(terrainBackdrop);
      }

      var near = activeRegion === 'all' ? bounds : {
        minX: Math.max(bounds.minX, bounds.x - 16), maxX: Math.min(bounds.maxX, bounds.x + 17),
        minY: Math.max(bounds.minY, bounds.y - 12), maxY: Math.min(bounds.maxY, bounds.y + 19)
      };
      var bands = [];
      function addBands(minX, maxX, minY, maxY) {
        if (minX >= maxX) return;
        for (var y = minY; y < maxY; y += 12) {
          bands.push({ minX: minX, maxX: maxX, minY: y, maxY: Math.min(y + 12, maxY) });
        }
      }
      addBands(bounds.minX, bounds.maxX, bounds.minY, near.minY);
      addBands(bounds.minX, near.minX, near.minY, near.maxY);
      addBands(near.maxX, bounds.maxX, near.minY, near.maxY);
      addBands(bounds.minX, bounds.maxX, near.maxY, bounds.maxY);
      bands.sort(function (a, b) {
        function distance(band) {
          var dx = Math.max(band.minX - bounds.x, 0, bounds.x - band.maxX);
          var dy = Math.max(band.minY - bounds.y, 0, bounds.y - band.maxY);
          return dx * dx + dy * dy;
        }
        return distance(a) - distance(b);
      });
      if (activeRegion === 'all') {
        for (var row = 0; row < H; row += 12) {
          await yieldBuild('正在铺设地形…');
          if (revision !== regionRevision) return false;
          appendRegionGround({ minX: 0, maxX: W, minY: row, maxY: Math.min(row + 12, H) }, false);
        }
        var dem = buildTerrain(bounds);
        if (dem) regionGround.add(dem);
      } else {
        await yieldBuild('正在铺设地形…');
        if (revision !== regionRevision) return false;
        appendRegionGround(near, true);
      }
      plotAreas = [near];
      coverBackdrop(near);
      rebuildLandmarks();
      S.pbrScatter = null;
      rebuildPlots(true);
      renderer.shadowMap.needsUpdate = true;
      if (bands.length) pendingGround = { bands: bands, scheduled: false };
      return true;
    }

    function scheduleRegionDetail() {
      var pending = pendingGround;
      if (!pending || pending.scheduled) return;
      pending.scheduled = true;
      function buildNextBand() {
        if (pending !== pendingGround || S.failed) return;
        try {
          var band = pending.bands.shift();
          appendRegionGround(band, true);
          plotAreas.push(band);
          rebuildPlots(false, band);
          renderer.shadowMap.needsUpdate = true;
          if (pending.bands.length) requestAnimationFrame(buildNextBand);
          else {
            pendingGround = null;
            coverBackdrop(VIEW_PRESETS[activeRegion]);
            loadMapPbrAssets();
          }
        } catch (error) { failMap(error); }
      }
      requestAnimationFrame(buildNextBand);
    }

    if (!viewer) await buildRegionGround(regionRevision);
    var detailBatch = new Batch();
    buildRoads(detailBatch);
    if (detailBatch.p.length) S.staticGroup.add(spatialMesh(detailBatch.mesh(S.mat), 24));
    window.JZGMapModels.attach(S.staticGroup, detailBatch);
    S.water = buildWater();
    S.mapRoot.add(S.water);

    S.boats = buildBoats();
    S.boats.forEach(function (b) { S.mapRoot.add(b); });
    S.walkers = buildWalkers();
    if (S.walkers) S.mapRoot.add(S.walkers);
    buildLabels();
    renderer.shadowMap.needsUpdate = true;
    S.built = true;

    /* ================================================================
     * 相机控制、手势拾取、交互与渲染循环
     * ================================================================ */

    var townStart = VIEW_PRESETS[activeRegion];
    var startAspect = (canvas.clientWidth || window.innerWidth || 1) / (canvas.clientHeight || window.innerHeight || 1);
    function entryTarget(preset, aspect) {
      var portrait = aspect < 0.8 && preset.capitalX != null;
      return { x: cellX(portrait ? preset.capitalX : preset.x), z: cellZ(portrait ? preset.capitalY : preset.y) };
    }
    var goal = Object.assign(entryTarget(townStart, startAspect), { dist: entryDistance(startAspect), yaw: townStart.yaw, pitch: townStart.pitch });
    S.target.set(goal.x, 0, goal.z);
    S.dist = goal.dist; S.yaw = goal.yaw; S.pitch = goal.pitch;
    var viewerCam = { yaw: 0.62, pitch: 0.36, dist: 15.5, autoSpin: true };

    function overviewDistance(aspect = cam.aspect) {
      var region = VIEW_PRESETS[activeRegion];
      var tan = Math.tan(T.MathUtils.degToRad(cam.fov / 2));
      return Math.max((region.maxY - region.minY) / 2, (region.maxX - region.minX) / (2 * aspect)) / tan + 24;
    }

    function entryDistance(aspect) {
      if (activeRegion === 'all') return overviewDistance(aspect);
      var need = aspect < 0.8 ? 17 : 30;
      // 首屏同时保留主城轮廓与附近可选据点。
      return need * 0.46 / (Math.tan(T.MathUtils.degToRad(cam.fov / 2)) * Math.max(0.9, Math.min(1.6, aspect)));
    }

    function clampCam() {
      var preset = VIEW_PRESETS[activeRegion];
      var bounds = preset.cameraBounds || preset;
      goal.x = T.MathUtils.clamp(goal.x, bounds.minX - W / 2, bounds.maxX - W / 2);
      goal.z = T.MathUtils.clamp(goal.z, bounds.minY - H / 2, bounds.maxY - H / 2);
      var maxDistance = activeRegion === 'all' ? overviewDistance() : Math.min(64, entryDistance(cam.aspect) * 2.25);
      goal.dist = Math.max(7.5, Math.min(maxDistance, goal.dist));
      goal.pitch = Math.max(0.45, Math.min(1.35, goal.pitch));
      // 太阳阴影跟着视野中心移动，全图每一寸地都有高清阴影！
      sun.target.position.set(S.target.x, 0, S.target.z);
      sun.target.updateMatrixWorld();
      sun.position.set(S.target.x - 28, 48, S.target.z + 24);
    }

    var pointers = new Map(), previous = null, dragged = false, startButton = 0;
    var motion = [], glide = null, lastTap = null, twist = 0, rotating = false;
    var raycaster = new T.Raycaster(), ndc = new T.Vector2();
    function setMapCamera() {
      var cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
      cam.position.set(S.target.x + S.dist * cp * Math.sin(S.yaw), S.dist * sp, S.target.z + S.dist * cp * Math.cos(S.yaw));
      cam.lookAt(S.target);
      cam.updateMatrixWorld();
    }
    function snapMapCamera() {
      clampCam();
      S.target.set(goal.x, 0, goal.z);
      S.dist = goal.dist;
      S.yaw = goal.yaw;
      S.pitch = goal.pitch;
      setMapCamera();
      S.dirty = true;
    }
    function groundAt(x, y) {
      var rect = canvas.getBoundingClientRect();
      ndc.set((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
      raycaster.setFromCamera(ndc, cam);
      var origin = raycaster.ray.origin, direction = raycaster.ray.direction;
      if (direction.y >= -0.0001) return null;
      var depth = -origin.y / direction.y;
      return { x: origin.x + direction.x * depth, z: origin.z + direction.z * depth };
    }
    function touchPoint() {
      var points = pointers.values(), a = points.next().value, b = points.next().value;
      if (!b) return a;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(4, Math.hypot(a.x - b.x, a.y - b.y)), angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    function moveMapCamera(from, to, scale) {
      var anchor = groundAt(from.x, from.y);
      goal.dist *= scale;
      snapMapCamera();
      var after = anchor && groundAt(to.x, to.y);
      if (!after) return;
      goal.x += anchor.x - after.x;
      goal.z += anchor.z - after.z;
      snapMapCamera();
    }
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('pointerdown', function (e) {
      if (S.failed) return;
      glide = null;
      motion = [];
      twist = 0; rotating = false;
      if (!pointers.size) {
        startButton = e.button;
        dragged = false;
        if (S.mode === 'map') {
          goal.x = S.target.x; goal.z = S.target.z; goal.dist = S.dist; goal.yaw = S.yaw; goal.pitch = S.pitch;
          snapMapCamera();
        }
      } else {
        dragged = true;
        lastTap = null;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      previous = touchPoint();
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!pointers.has(e.pointerId) || !previous || S.failed) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      var next = touchPoint();
      var dx = next.x - previous.x, dy = next.y - previous.y;
      if (!dragged && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 4)) return;
      dragged = true;
      var scale = next.distance ? previous.distance / next.distance : 1;
      if (S.mode === 'viewer') {
        viewerCam.autoSpin = false;
        if (next.distance) viewerCam.dist = Math.max(6, Math.min(28, viewerCam.dist * scale));
        else {
          viewerCam.yaw -= dx * 0.01;
          viewerCam.pitch = Math.max(0.08, Math.min(1.42, viewerCam.pitch - dy * 0.008));
        }
      } else if (!next.distance && (startButton === 2 || e.shiftKey)) {
        goal.yaw -= dx * 0.0065;
        goal.pitch -= dy * 0.0055;
        snapMapCamera();
      } else {
        var oldX = goal.x, oldZ = goal.z;
        moveMapCamera(previous, next, scale);
        if (next.distance) {
          var angle = next.angle - previous.angle;
          angle = Math.atan2(Math.sin(angle), Math.cos(angle));
          twist += angle;
          if (rotating || Math.abs(twist) > 0.35) {
            rotating = true;
            var pivot = groundAt(next.x, next.y);
            goal.yaw -= angle;
            snapMapCamera();
            var after = pivot && groundAt(next.x, next.y);
            if (after) {
              goal.x += pivot.x - after.x;
              goal.z += pivot.z - after.z;
              snapMapCamera();
            }
          }
        } else {
          motion.push({ t: performance.now(), x: goal.x - oldX, z: goal.z - oldZ });
          if (motion.length > 6) motion.shift();
        }
      }
      previous = next;
    });
    function pickCellAtScreen(sx, sy) {
      var rect = canvas.getBoundingClientRect();
      ndc.set(((sx - rect.left) / rect.width) * 2 - 1, -((sy - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, cam);
      var targets = (S.plotGroup ? S.plotGroup.children : [])
        .concat(S.pbrGroup ? S.pbrGroup.children : [])
        .concat(S.landmarkGroup ? S.landmarkGroup.children : [])
        .concat(S.staticGroup.children);
      var hits = raycaster.intersectObjects(targets, true);
      var hit = hits.find(function (item) {
        return item.object.material !== S.backdropMat ||
          !S.backdropMat.clippingPlanes.every(function (plane) { return plane.distanceToPoint(item.point) < 0; });
      });
      var model = hit?.object.userData.pickTargets?.[hit.instanceId];
      if (model && inActiveRegion(model.district)) return model;
      var pt = hit ? hit.point : null;
      if (!pt) {
        var o = raycaster.ray.origin, d = raycaster.ray.direction;
        if (Math.abs(d.y) < 1e-4) return null;
        var t = -o.y / d.y;
        pt = { x: o.x + d.x * t, z: o.z + d.z * t };
      }
      var px = pt.x + W / 2, py = pt.z + H / 2, fx = Math.floor(px), fy = Math.floor(py);
      var parcel = pickParcelAt(px, py, inActiveRegion);
      if (parcel) return parcel;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var gx = fx + dx, gy = fy + dy;
        var c = cell(gx, gy);
        if (c?.landmark && insideConvexPolygon(px, py, cellQ(gx, gy))) return c;
      }
      return null;
    }
    function releasePointer(e, cancelled) {
      if (!pointers.delete(e.pointerId)) return;
      if (cancelled) lastTap = null;
      previous = touchPoint();
      if (pointers.size) return;
      if (dragged && S.mode === 'map') {
        clampCam();
        renderer.shadowMap.needsUpdate = true;
        lastTap = null;
        if (!cancelled) {
          var now = performance.now();
          var recent = motion.filter(function (sample) { return now - sample.t < 150; });
          var elapsed = recent.length > 1 ? (now - recent[0].t) / 1000 : 0;
          if (elapsed > 0.008) {
            var vx = recent.reduce(function (sum, sample) { return sum + sample.x; }, 0) / elapsed;
            var vz = recent.reduce(function (sum, sample) { return sum + sample.z; }, 0) / elapsed;
            var speed = Math.hypot(vx, vz);
            if (speed > S.dist * 0.15) {
              var scale = Math.min(1, S.dist * 2.2 / speed);
              glide = { x: vx * scale, z: vz * scale };
            }
          }
        }
      }
      if (!cancelled && !dragged && !S.failed && S.mode === 'map' && startButton === 0) {
        var tapAt = performance.now();
        if (lastTap && tapAt - lastTap.at < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
          lastTap = null;
          var point = { x: e.clientX, y: e.clientY };
          moveMapCamera(point, point, 0.55);
          return;
        }
        lastTap = { at: tapAt, x: e.clientX, y: e.clientY };
        var hit = pickCellAtScreen(e.clientX, e.clientY);
        if (!hit) { selectCell(-1, -1); return; }
        var c = cell(hit.x, hit.y);
        if (!c) return;
        if (c.terrain === 'landmark' && LM_MAP[c.landmark]) {
          selectLm(LM_MAP[c.landmark]);
        } else if (c.buildable || c.npc || c.owner) {
          selectCell(hit.x, hit.y);
        } else {
          selectCell(-1, -1);
        }
      }
    }
    canvas.addEventListener('pointerup', function (e) { releasePointer(e, false); });
    canvas.addEventListener('pointercancel', function (e) { releasePointer(e, true); });
    canvas.addEventListener('lostpointercapture', function (e) { releasePointer(e, true); });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      glide = null;
      if (S.mode === 'viewer') viewerCam.dist = Math.max(6, Math.min(28, viewerCam.dist * (1 + e.deltaY * 0.001)));
      else {
        var point = { x: e.clientX, y: e.clientY };
        moveMapCamera(point, point, Math.exp(e.deltaY * 0.0018));
      }
    }, { passive: false });

    function resize() {
      var w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
      S.vw = w; S.vh = h;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      S.dirty = true;
    }
    window.addEventListener('resize', resize);
    resize();

    var lighting = window.JZGMapLighting;
    var currentWeather = opts.weather || { k: 'sun' };
    var precipitation = null, flakes = [], rainy, mapSky, lightingMinute;
    function rebuildPrecipitation(kind) {
      if (precipitation) {
        S.mapRoot.remove(precipitation);
        precipitation.geometry.dispose();
        precipitation.material.dispose();
        precipitation = null;
      }
      flakes = [];
      rainy = kind === 'rain';
      if (!rainy && kind !== 'snow') return;
      var count = rainy ? 520 : 350;
      var weatherGeometry = new T.BufferGeometry();
      weatherGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(count * (rainy ? 6 : 3)), 3).setUsage(T.DynamicDrawUsage));
      var particleStyle = { color: 0xe4ecf2, transparent: true, opacity: rainy ? 0.31 : 0.88, depthWrite: false, fog: false };
      precipitation = rainy ? new T.LineSegments(weatherGeometry, new T.LineBasicMaterial(particleStyle))
        : new T.Points(weatherGeometry, new T.PointsMaterial(Object.assign({ size: 0.17 }, particleStyle)));
      precipitation.frustumCulled = false;
      S.mapRoot.add(precipitation);
      for (var i = 0; i < count; i++) flakes.push([Math.random() - 0.5, Math.random(), Math.random() - 0.5, 0.7 + Math.random() * 0.6]);
    }

    function updatePrecipitation(time) {
      if (!precipitation) return;
      precipitation.visible = S.dist < 65;
      if (!precipitation.visible) return;
      var positions = precipitation.geometry.attributes.position;
      var span = Math.max(22, S.dist * 1.7);
      flakes.forEach(function (seed, index) {
        var y = (1 + seed[1] - (time * seed[3] * (rainy ? 0.74 : 0.08)) % 1) % 1 * 16;
        var x = S.target.x + seed[0] * span + (rainy ? y * 0.12 : Math.sin(time + index) * 0.22);
        var z = S.target.z + seed[2] * span;
        if (rainy) {
          positions.setXYZ(index * 2, x, y, z);
          positions.setXYZ(index * 2 + 1, x + 0.07, y + 0.55, z);
        } else positions.setXYZ(index, x, y, z);
      });
      positions.needsUpdate = true;
    }

    var skyFill = new T.Color(0xe1edf4);
    function applySky(now) {
      lightingMinute = Math.floor(now / 60000);
      if (opts.weatherLabel) opts.weatherLabel.hidden = S.mode === 'viewer';
      if (S.mode === 'viewer') {
        document.body.style.background = 'radial-gradient(circle at 50% 25%, #2a3444, #141a24)';
        renderer.setClearAlpha(0);
        scene.fog = null;
        sun.color.setHex(0xfff0d6);
        sun.intensity = 1.9;
        hemi.color.setHex(0xfff6e2);
        hemi.groundColor.setHex(0xa89c7e);
        hemi.intensity = 1.1;
      } else {
        var hour = lighting.hourAt(now);
        mapSky = lighting.sample(hour, currentWeather.k);
        document.body.style.background = '';
        renderer.setClearColor(mapSky.fog, 1);
        scene.fog ||= new T.Fog(mapSky.fog, mapSky.near, mapSky.far);
        scene.fog.color.copy(mapSky.fog);
        scene.fog.near = mapSky.near;
        scene.fog.far = mapSky.far;
        sun.color.copy(mapSky.sun);
        sun.intensity = mapSky.sunPower;
        // Cool diffuse skylight preserves the river and foliage under the warm evening sun.
        hemi.color.copy(mapSky.hemi).lerp(skyFill, 0.48);
        hemi.groundColor.copy(mapSky.ground);
        hemi.intensity = mapSky.hemiPower * 1.35;
        S.water.material.color.setHex(lerpHex(0x6fb0b0, 0x2f4f6a, mapSky.glow));
        S.water.material.emissive.copy(S.water.material.color).multiplyScalar(0.18);
        if (opts.weatherLabel) {
          var period = hour < 5 || hour >= 20 ? '夜间' : hour < 9 ? '清晨' : hour < 17 ? '白天' : '傍晚';
          opts.weatherLabel.textContent = [period, currentWeather.name].filter(Boolean).join(' · ');
          opts.weatherLabel.title = '游戏时间（北京时间）';
        }
      }
      if (ready) lighting.updateReflections(scene, hemi);
      renderer.shadowMap.needsUpdate = true;
    }

    function setWeather(weather) {
      if (weather.k === currentWeather.k && weather.name === currentWeather.name) return;
      if (weather.k !== currentWeather.k) rebuildPrecipitation(weather.k);
      currentWeather = weather;
      applySky(Date.now());
    }

    rebuildPrecipitation(currentWeather.k);
    applySky(Date.now());

    var lastTime = performance.now(), walkT = 0;
    var ready = false;
    function prepareReflections() {
      try { lighting.updateReflections(scene, hemi); } catch (error) { console.warn('地图环境光降级', error); }
    }
    function renderFrame() {
      var firstMapFrame = !ready && S.mode === 'map';
      if (firstMapFrame) prepareReflections();
      renderer.render(scene, cam);
      if (S.failed) return false;
      if (!ready) {
        ready = true;
        opts.onReady?.();
        setTimeout(function () {
          if (S.failed) return;
          if (!firstMapFrame) prepareReflections();
          if (S.mode === 'map' && !pendingGround) loadMapPbrAssets();
        }, 300);
      }
      if (S.mode === 'map') scheduleRegionDetail();
      return true;
    }
    var riverC = riverPath();
    function animate(now) {
      if (S.failed) return;
      requestAnimationFrame(animate);
      if (regionLoading || document.hidden || (mobile && ready && now - lastTime < 32)) return;
      try { draw(now); } catch (error) { failMap(error); }
    }
    function draw(now) {
      var dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      if (S.suspended) return;
      var t = now * 0.001;

      if (S.mode === 'map') {
        var clock = Date.now();
        if (Math.floor(clock / 60000) !== lightingMinute) applySky(clock);
        if (glide) {
          goal.x += glide.x * dt;
          goal.z += glide.z * dt;
          var friction = Math.exp(-6 * dt);
          glide.x *= friction; glide.z *= friction;
          snapMapCamera();
          if (Math.hypot(glide.x, glide.z) < S.dist * 0.02) {
            glide = null;
            renderer.shadowMap.needsUpdate = true;
          }
        }
        var moved = Math.abs(S.target.x - goal.x) > 0.005 || Math.abs(S.target.z - goal.z) > 0.005 ||
          Math.abs(S.dist - goal.dist) > 0.01 || Math.abs(S.yaw - goal.yaw) > 0.001 || Math.abs(S.pitch - goal.pitch) > 0.001;
        S.target.x += (goal.x - S.target.x) * 0.16;
        S.target.z += (goal.z - S.target.z) * 0.16;
        S.dist += (goal.dist - S.dist) * 0.16;
        S.yaw += (goal.yaw - S.yaw) * 0.16;
        S.pitch += (goal.pitch - S.pitch) * 0.16;

        setMapCamera();
        var fogOffset = Math.max(0, S.dist - 48);
        scene.fog.near = mapSky.near + fogOffset;
        scene.fog.far = mapSky.far + fogOffset;
        updatePrecipitation(t);
        if (moved) { S.dirty = true; clampCam(); }

        // 水波、江船、烟囱炊烟、街市行人、地块粒子
        var a = S.water.geometry.attributes.position, b = S.waterBase;
        for (var i = 0; i < a.count; i++) {
          a.array[i * 3 + 1] = b[i * 3 + 1] + Math.sin(b[i * 3 + 2] * 1.7 + t * 1.3) * 0.018 + Math.cos(b[i * 3] * 2.3 + t * 0.9) * 0.012;
        }
        a.needsUpdate = true;

        S.boats.forEach(function (bt, bi) {
          var d = bt.userData, fy = 0.5 + (d.s0 + t * d.speed) % (H - 1.2);
          var fi = Math.max(0, Math.min(riverC.length - 1, Math.floor(fy)));
          var fj = Math.min(riverC.length - 1, fi + 1), u = fy - fi;
          var rx = riverC[fi].x + (riverC[fj].x - riverC[fi].x) * u;
          var rw = riverC[fi].w;
          var x = Math.max(riverC[fi].lo + 0.25, Math.min(riverC[fi].hi - 0.25, rx + d.lane * Math.max(0, rw - 1) * 0.45));
          var rx2 = riverC[Math.min(riverC.length - 1, fi + 1)].x;
          bt.position.set(x - W / 2, -0.07 + Math.sin(t * 2 + bi) * 0.01, fy - H / 2);
          bt.rotation.y = Math.atan2(rx2 - rx, 0.8);
          var tt = terr(Math.floor(x), Math.floor(fy));
          bt.visible = (tt === 'water' || tt === 'bridge');
        });

        if (S.smoke) {
          var src = S.smoke.userData.src, spos = S.smoke.geometry.attributes.position.array, scol = S.smoke.geometry.attributes.color.array, n = src.length / 3;
          for (i = 0; i < n; i++) {
            var ph0 = (i * 0.6180339) % 1;
            for (var j = 0; j < SMOKE_N; j++) {
              var uu = (t * 0.18 + ph0 + j / SMOKE_N) % 1, k = (i * SMOKE_N + j) * 3;
              spos[k] = src[i * 3] + uu * 0.35 + Math.sin(t * 0.8 + i + uu * 4) * 0.04;
              spos[k + 1] = src[i * 3 + 1] + uu * 0.9;
              spos[k + 2] = src[i * 3 + 2] + uu * 0.12;
              var cval = 0.5 + uu * 0.42; scol[k] = scol[k + 1] = scol[k + 2] = cval;
            }
          }
          S.smoke.geometry.attributes.position.needsUpdate = true;
          S.smoke.geometry.attributes.color.needsUpdate = true;
        }

        if (S.walkers) {
          S.walkers.visible = S.dist < 32;
          if (S.walkers.visible && t - walkT > 0.03) {
            var wdt = Math.min(0.1, t - walkT); walkT = t;
            var D2 = S.walkers.userData, nodes = D2.nodes;
            D2.W.forEach(function (w, wi) {
              w.u += wdt * w.sp;
              if (w.u >= 1) {
                w.u -= 1; var prev = w.a; w.a = w.b;
                var nb = nodes[w.a].nb.filter(function (j2) { return j2 !== prev; });
                w.b = nb.length ? nb[Math.floor(Math.random() * nb.length)] : prev;
              }
              var A = nodes[w.a], Bn = nodes[w.b];
              var ax = cellX(A.x), az = cellZ(A.y), bx = cellX(Bn.x), bz = cellZ(Bn.y);
              var dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
              var px = ax + dx * w.u - dz / L * w.off * 0.5, pz = az + dz * w.u + dx / L * w.off * 0.5;
              var py = rv(px + W / 2, pz + H / 2, 0.055)[1];
              if (w.a !== w.b) w.gait += wdt * w.sp * 22;
              D2.rig.setPose(wi, px, py, pz, Math.atan2(dx, dz), w.gait);
            });
            D2.rig.commit();
          }
        }

        if (S.bursts && S.bursts.length) {
          var nowMs = performance.now();
          S.bursts = S.bursts.filter(function (bg) {
            var age = (nowMs - bg.userData.t0) / 1000;
            if (age > 1.0) { S.mapRoot.remove(bg); bg.children.forEach(function (m2) { m2.material.dispose(); }); return false; }
            bg.children.forEach(function (m2) {
              var v = m2.userData.v;
              m2.position.set(m2.position.x + v.x * 0.03, m2.position.y + v.y * 0.03, m2.position.z + v.z * 0.03);
              v.y -= 0.3;
              if (m2.position.y < 0.05) { m2.position.y = 0.05; v.y *= -0.35; }
              m2.material.opacity = Math.max(0, 1 - age);
            });
            return true;
          });
        }

        marchPins.forEach(function (item) {
          var u = T.MathUtils.clamp((Date.now() - item.start) / (item.end - item.start), 0, 1);
          item.curve.getPoint(u, item.pin.position);
          item.pin.quaternion.setFromUnitVectors(T.Object3D.DEFAULT_UP, item.curve.getTangent(u));
        });
        if (renderFrame()) placeLabels();
      } else {
        if (viewerCam.autoSpin) viewerCam.yaw += dt * 0.38;
        updateViewerCombat(t);
        var distance = viewerCam.dist / Math.min(1, Math.max(cam.aspect, 0.62));
        var centerY = viewerCenterY - (cam.aspect < 0.8 ? 2.1 : 0);
        var vch = Math.cos(viewerCam.pitch) * distance;
        cam.position.set(Math.sin(viewerCam.yaw) * vch, centerY + Math.sin(viewerCam.pitch) * distance, Math.cos(viewerCam.yaw) * vch);
        cam.lookAt(0, centerY, 0);
        renderFrame();
      }
    }
    requestAnimationFrame(animate);

    var api = {
      setMode: async function (mode) {
        S.mode = mode;
        S.mapRoot.visible = mode === 'map';
        S.viewerRoot.visible = mode === 'viewer';
        labelLayer.style.display = mode === 'map' ? 'block' : 'none';
        applySky(Date.now());
        if (mode === 'viewer') return await setViewerAsset(S.viewerAssetId, S.viewerFactionId);
        if (!regionGround) await buildRegionGround(regionRevision);
        if (!pendingGround) loadMapPbrAssets();
        S.dirty = true;
      },
      focusView: async function (name, instant) {
        glide = null; lastTap = null;
        var nextRegion = D.regionId(name);
        var changedRegion = activeRegion !== nextRegion;
        if (changedRegion) {
          activeRegion = nextRegion;
          var revision = ++regionRevision;
          regionLoading = true;
          try {
            if (!await buildRegionGround(revision)) return;
          } finally {
            if (regionRevision === revision) regionLoading = false;
          }
        }
        var pr = VIEW_PRESETS[activeRegion];
        Object.assign(goal, entryTarget(pr, cam.aspect));
        goal.dist = entryDistance(cam.aspect);
        goal.yaw = pr.yaw; goal.pitch = pr.pitch;
        S.dirty = true;
        if (instant || changedRegion) {
          snapMapCamera();
          renderer.shadowMap.needsUpdate = true;
        } else {
          clampCam();
        }
        if (changedRegion && S.mode === 'map') draw(performance.now());
      },
      focusAt: function (x, y, dist, pitch, yaw) {
        glide = null; lastTap = null;
        goal.x = cellX(x); goal.z = cellZ(y);
        if (dist != null) goal.dist = dist;
        if (pitch != null) goal.pitch = pitch;
        if (yaw != null) goal.yaw = yaw;
        snapMapCamera();
        renderer.shadowMap.needsUpdate = true;
      },
      selectCell: selectCell,
      selectSite: function (site) {
        if (site.landmark && LM_MAP[site.landmark]) return selectLm(LM_MAP[site.landmark]);
        selectCell(site.x, site.y);
      },
      setWarSites: setWarSites,
      setMarchPreview: setMarchPreview,
      setMarchPreviews: setMarchPreviews,
      setDispatchPins: setDispatchPins,
      setSuspended: function (value) { S.suspended = value; },
      setPlotBuild: setPlotBuild,
      getCellInfo: cell,
      setViewerAsset: setViewerAsset,
      setViewerOptions: async function (o) {
        if (o.lod != null) S.viewerLod = o.lod;
        if (o.wire != null) S.viewerWire = o.wire;
        if (o.combat != null) {
          S.viewerCombat = !!o.combat;
          updateViewerCombat(performance.now() * 0.001);
          return null;
        }
        if (o.camPreset) {
          viewerCam.autoSpin = false;
          if (o.camPreset === 'hero45') { viewerCam.yaw = 0.62; viewerCam.pitch = 0.36; viewerCam.dist = 15.5; }
          if (o.camPreset === 'front') { viewerCam.yaw = 0.0; viewerCam.pitch = 0.16; viewerCam.dist = 14.5; }
          if (o.camPreset === 'side') { viewerCam.yaw = Math.PI / 2; viewerCam.pitch = 0.16; viewerCam.dist = 14.5; }
          if (o.camPreset === 'top') { viewerCam.yaw = 0.0; viewerCam.pitch = 1.40; viewerCam.dist = 17.0; }
        }
        return await setViewerAsset(S.viewerAssetId, S.viewerFactionId);
      },
      getPerf: function () { return renderer.info.render; },
      getPbrStats: function () {
        var out = {};
        Object.keys(S.pbrPools).forEach(function (k) {
          var m = S.pbrPools[k].meshes[0];
          out[k] = m ? m.count : 0;
        });
        return { ready: S.pbrReady, pools: out };
      }
    };
    window.__WAR_APP = api;
    return api;
  }

  window.WAR_SCENE = { createApp: createApp };
})();
