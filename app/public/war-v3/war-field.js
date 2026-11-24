/* 荆紫关 V3 · 2.5D 立体沙盘战场（Three.js 正交斜俯视）
 * 营地野战 (camp)：同一片营地草场上攻守对垒；城池攻防 (siege)：中线立城墙、城门楼与角楼。
 * 支持直接在战场格上点选 / 拖拽摆兵，回合动画演绎冲锋、侧翼、齐射、破城。
 * 对外接口与旧版一致：create(container, opts) -> { setData, animateRound, splitSelected, selectCell, getSelected, dispose } */
(function (root) {
  'use strict';

  const ROWS = 3;
  const COLS = 5;
  const UNIT_SHORT = { spear: '枪', cav: '骑', arch: '弓', siege: '车' };
  const UNIT_NAME = { spear: '枪兵', cav: '骑兵', arch: '弓兵', siege: '攻城车' };
  const UNIT_MODEL = { spear: 'unit_spear', cav: 'unit_cavalry', arch: 'unit_archer', siege: 'unit_siege' };
  const ROW_LABEL = ['前锋', '中军', '后阵'];
  const COL_LABEL = ['上翼', '上中', '中路', '下中', '下翼'];
  const SIDE_HEX = { a: 0x2c7cb8, d: 0xcf4636 };
  const EVENT_META = {
    crit: { text: '暴击', color: '#d97706' },
    flank: { text: '侧翼突袭', color: '#e11d48' },
    brace: { text: '枪阵格挡', color: '#2563eb' },
    volley: { text: '齐射压制', color: '#059669' },
    rally: { text: '鼓舞士气', color: '#ca8a04' },
    siege_break: { text: '城墙破毁', color: '#ea580c' }
  };

  function cloneSlots(slots) {
    return (slots || []).map((s) => ({ kind: s.kind, row: s.row, col: s.col, count: s.count }));
  }
  function slotAt(slots, r, c) {
    return (slots || []).find((s) => s.row === r && s.col === c);
  }
  function seeded(n) {
    const h = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return h - Math.floor(h);
  }

  function create(container, opts = {}) {
    const T = root.THREE;
    const M = root.WAR_MODELS;

    const wrap = document.createElement('div');
    wrap.className = 'wf-wrap';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', '荆紫关立体战场');
    const overlay = document.createElement('div');
    overlay.className = 'wf-overlay';
    wrap.append(canvas, overlay);
    container.replaceChildren(wrap);

    let battleMode = opts.battleMode === 'siege' ? 'siege' : 'camp';
    const editable = !!opts.editable;
    const editableSide = opts.editableSide === 'd' ? 'd' : 'a';
    const onSlotsChange = typeof opts.onSlotsChange === 'function' ? opts.onSlotsChange : () => {};
    const onSelectionChange = typeof opts.onSelectionChange === 'function' ? opts.onSelectionChange : () => {};

    const state = { aSlots: [], dSlots: [], wall: 80, maxWall: 80, moraleA: 100, moraleD: 100, targetName: '战场', round: 0, env: null };
    const initialMax = { a: {}, d: {} };
    let selectedCell = null;
    let hoverCell = null;
    let dragState = null;
    let anim = null;
    let destroyed = false;
    let rafId = 0;
    let viewW = 1, viewH = 1;

    /* ---------------- 渲染器 / 相机 / 灯光 ---------------- */
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    if (T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;

    const scene = new T.Scene();
    scene.fog = new T.Fog(0xdfe6d2, 30, 70);
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const camTarget = new T.Vector3(0, 0, 0.35);
    const CAM_DIR = new T.Vector3(0.18, Math.sin(0.92), Math.cos(0.92)).normalize();

    scene.add(new T.HemisphereLight(0xfff6e2, 0x9c916f, 1.05));
    const sun = new T.DirectionalLight(0xfff0d6, 1.45);
    sun.position.set(-7, 14, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 });
    sun.shadow.bias = -0.0006;
    scene.add(sun);

    /* ---------------- 共享几何与材质 ---------------- */
    const GEO = {
      box: new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      cyl: new T.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0),
      cone: new T.ConeGeometry(1, 1, 7).translate(0, 0.5, 0),
      pyramid: new T.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0)
    };
    const matCache = new Map();
    function solid(hex) {
      if (!matCache.has(hex)) matCache.set(hex, new T.MeshLambertMaterial({ color: hex, flatShading: true }));
      return matCache.get(hex);
    }
    function prim(parent, geo, x, y, z, sx, sy, sz, hex, ry) {
      const m = new T.Mesh(GEO[geo], solid(hex));
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      if (ry) m.rotation.y = ry;
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    }
    const unitMat = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const unitGeo = new Map();
    function unitGeometry(kind, side) {
      const key = kind + side;
      if (!unitGeo.has(key)) {
        const g = M.buildThreeGeometry(T, UNIT_MODEL[kind], SIDE_HEX[side]);
        g.computeBoundingBox();
        unitGeo.set(key, g);
      }
      return unitGeo.get(key);
    }

    /* ---------------- 战场布局（攻方在左、守方在右，前锋相向） ---------------- */
    function gap() { return battleMode === 'siege' ? 1.8 : 1.15; }
    function cellPos(side, row, col) {
      const g = gap() / 2;
      return { x: side === 'a' ? -(g + row + 0.5) : g + row + 0.5, z: (col - 2) * 1.0 };
    }
    function cellFromPoint(p) {
      const g = gap() / 2;
      const col = Math.floor(p.z + 2.5);
      if (col < 0 || col >= COLS) return null;
      const ax = -p.x - g, dx = p.x - g;
      if (ax >= 0 && ax < ROWS) return { side: 'a', row: Math.floor(ax), col };
      if (dx >= 0 && dx < ROWS) return { side: 'd', row: Math.floor(dx), col };
      return null;
    }

    /* ---------------- 静态场景：草场底座、营寨 / 城墙、松林 ---------------- */
    let arena = null, wallGroup = null, gateDoor = null;
    const tiles = [];
    const staticLabels = [];

    function disposeGroup(g) {
      if (!g) return;
      scene.remove(g);
    }

    function pine(parent, x, z, s) {
      prim(parent, 'cyl', x, 0, z, 0.06 * s, 0.32 * s, 0.06 * s, 0x7a5a3e);
      prim(parent, 'cone', x, 0.22 * s, z, 0.34 * s, 0.55 * s, 0.34 * s, 0x5d8a4e);
      prim(parent, 'cone', x, 0.52 * s, z, 0.24 * s, 0.45 * s, 0.24 * s, 0x6f9a57);
    }
    function tent(parent, x, z, hex, ry) {
      prim(parent, 'box', x, 0, z, 0.62, 0.22, 0.5, 0xeee3c8, ry);
      prim(parent, 'pyramid', x, 0.22, z, 0.48, 0.32, 0.4, hex, ry);
    }
    function banner(parent, x, z, hex, h) {
      prim(parent, 'cyl', x, 0, z, 0.025, h, 0.025, 0x5c3c26);
      prim(parent, 'box', x + 0.17, h - 0.42, z, 0.32, 0.36, 0.02, hex);
      prim(parent, 'cyl', x, h, z, 0.04, 0.04, 0.04, 0xd9a944);
    }
    function brazier(parent, x, z) {
      prim(parent, 'cyl', x, 0, z, 0.1, 0.18, 0.1, 0x6c5d4a);
      prim(parent, 'cone', x, 0.18, z, 0.07, 0.16, 0.07, 0xf26b29);
    }
    function stakes(parent, x, z, len, ry) {
      const n = Math.max(2, Math.round(len / 0.18));
      const g = new T.Group();
      g.position.set(x, 0, z);
      g.rotation.y = ry || 0;
      for (let i = 0; i < n; i++) {
        const lz = -len / 2 + (i + 0.5) * (len / n);
        const s = prim(g, 'box', 0, 0, lz, 0.05, 0.42, 0.05, 0x8a5a3b);
        s.rotation.x = (i % 2 ? 0.5 : -0.5);
      }
      prim(g, 'box', 0, 0.12, 0, 0.05, 0.05, len, 0x5c3c26);
      parent.add(g);
    }

    function addStaticLabel(text, x, z, cls) {
      const el = document.createElement('div');
      el.className = 'wf-axis ' + (cls || '');
      el.textContent = text;
      overlay.appendChild(el);
      staticLabels.push({ el, p: new T.Vector3(x, 0.05, z) });
    }

    function buildArena() {
      disposeGroup(arena);
      staticLabels.forEach((l) => l.el.remove());
      staticLabels.length = 0;
      tiles.length = 0;
      arena = new T.Group();
      scene.add(arena);
      const g = gap() / 2;
      const boardW = 6 + gap() + 0.7;

      // 外围草场台地与后方溪流
      const ground = prim(arena, 'cyl', 0, -0.62, 0, 15, 0.5, 15, battleMode === 'siege' ? 0xb6c48c : 0xbfcd92);
      ground.castShadow = false;
      prim(arena, 'box', 0, -0.13, -5.6, 30, 0.02, 1.4, 0x7fb6b4).castShadow = false;
      prim(arena, 'box', 0, -0.14, -4.75, 30, 0.02, 0.35, 0xe6d6ad).castShadow = false;

      // 夯土战台（倒角感：两层台基）
      prim(arena, 'box', 0, -0.3, 0, boardW + 0.3, 0.18, 5.9, 0x9d8c69);
      prim(arena, 'box', 0, -0.14, 0, boardW, 0.14, 5.6, battleMode === 'siege' ? 0xd8ccb0 : 0xd9cba3);

      // 战场格：攻方偏青、守方偏赭
      for (const side of ['a', 'd']) {
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const p = cellPos(side, r, c);
            const base = side === 'a' ? (r === 0 ? 0xdfe3d0 : 0xe8e3cf) : (r === 0 ? 0xeedcc8 : 0xf0e5cf);
            const m = new T.Mesh(GEO.box, new T.MeshLambertMaterial({ color: base, flatShading: true }));
            m.position.set(p.x, -0.005, p.z);
            m.scale.set(0.9, 0.05, 0.9);
            m.receiveShadow = true;
            m.userData = { side, row: r, col: c, base };
            arena.add(m);
            tiles.push(m);
          }
        }
        // 前锋线色条
        const fx = side === 'a' ? -g + 0.02 : g - 0.02;
        prim(arena, 'box', fx, -0.01, 0, 0.05, 0.05, 5.0, SIDE_HEX[side]).castShadow = false;
        // 列头标签
        for (let r = 0; r < ROWS; r++) {
          const p = cellPos(side, r, 0);
          addStaticLabel(ROW_LABEL[r], p.x, -2.85, side === 'a' ? 'is-a' : 'is-d');
        }
      }

      wallGroup = null;
      gateDoor = null;
      if (battleMode === 'siege') {
        // 中线城墙：城墙 + 垛口 + 中央城门楼 + 两端角楼 + 火盆
        wallGroup = new T.Group();
        wallGroup.position.set(0.2, -0.08, 0);
        arena.add(wallGroup);
        const wallC = 0x9a9c9e, capC = 0x6f7377;
        prim(wallGroup, 'box', 0, 0, -1.9, 0.42, 0.62, 2.6, wallC);
        prim(wallGroup, 'box', 0, 0, 1.9, 0.42, 0.62, 2.6, wallC);
        for (let i = 0; i < 14; i++) {
          const z = -3.05 + i * 0.47;
          if (Math.abs(z) < 0.7) continue;
          prim(wallGroup, 'box', -0.15, 0.62, z, 0.12, 0.12, 0.2, capC);
        }
        // 城门楼（青砖墩台 + 朱红门 + 重檐）
        prim(wallGroup, 'box', 0, 0, 0, 0.62, 0.78, 1.25, 0x8f9295);
        gateDoor = prim(wallGroup, 'box', -0.32, 0, 0, 0.04, 0.46, 0.46, 0x8f3322);
        prim(wallGroup, 'box', 0, 0.78, 0, 0.48, 0.3, 0.9, 0xb5432c);
        prim(wallGroup, 'pyramid', 0, 1.08, 0, 0.62, 0.3, 0.8, 0x434d56);
        prim(wallGroup, 'pyramid', 0, 1.3, 0, 0.36, 0.22, 0.5, 0x434d56);
        [-3.2, 3.2].forEach((z) => {
          prim(wallGroup, 'box', 0, 0, z, 0.66, 0.92, 0.66, 0x8d8573);
          prim(wallGroup, 'box', 0, 0.92, z, 0.48, 0.22, 0.48, 0xb5432c);
          prim(wallGroup, 'pyramid', 0, 1.14, z, 0.55, 0.26, 0.55, 0x434d56);
        });
        brazier(arena, g + 0.15, -0.95);
        brazier(arena, g + 0.15, 0.95);
        banner(arena, 0.55, -3.2, SIDE_HEX.d, 1.7);
        banner(arena, 0.55, 3.2, SIDE_HEX.d, 1.7);
      } else {
        // 营地野战：中线踩出的土路 + 两端拒马
        prim(arena, 'box', 0, -0.02, 0, gap() - 0.2, 0.03, 5.2, 0xcdb88a).castShadow = false;
        stakes(arena, 0, -2.95, 0.9, Math.PI / 2);
        stakes(arena, 0, 2.95, 0.9, Math.PI / 2);
      }

      // 两军后方营帐与军旗
      for (const side of ['a', 'd']) {
        const sx = side === 'a' ? -1 : 1;
        const bx = sx * (g + 3.75);
        if (!(battleMode === 'siege' && side === 'd')) {
          tent(arena, bx, -1.6, SIDE_HEX[side], 0);
          tent(arena, bx, 1.6, SIDE_HEX[side], 0);
          stakes(arena, bx + sx * 0.55, 0, 5.4, 0);
        } else {
          // 守城方后方：城内民居屋顶
          [-1.8, -0.4, 1.1, 2.2].forEach((z, i) => {
            prim(arena, 'box', bx, 0, z, 0.7, 0.32, 0.55, 0xf3ecdc);
            prim(arena, 'pyramid', bx, 0.32, z, 0.6, 0.26, 0.5, i % 2 ? 0x5c6770 : 0x434d56);
          });
        }
        banner(arena, sx * (g + 3.2), -2.75, SIDE_HEX[side], 1.35);
        banner(arena, sx * (g + 3.2), 2.75, SIDE_HEX[side], 1.35);
        brazier(arena, sx * (g + 3.2), 0);
      }

      // 外围松林与岩石（避开战台）
      for (let i = 0; i < 64; i++) {
        const a = seeded(i) * Math.PI * 2, rad = 6.8 + seeded(i + 40) * 6.5;
        const x = Math.cos(a) * rad * 1.25, z = Math.sin(a) * rad * 0.8;
        if (Math.abs(x) < boardW / 2 + 1.6 && Math.abs(z) < 3.8) continue;
        if (z < -4.3 && z > -6.4) continue;
        if (seeded(i + 90) > 0.82) prim(arena, 'box', x, -0.05, z, 0.4, 0.22, 0.32, 0xa49d8c, a);
        else pine(arena, x, z, 0.9 + seeded(i + 7) * 0.7);
      }
      renderer.shadowMap.needsUpdate = true;
    }

    /* ---------------- 兵阵：3D 兵模 + HTML 兵牌 ---------------- */
    let squads = [];
    function clearSquads() {
      squads.forEach((q) => { arena.remove(q.group); q.tag.remove(); });
      squads = [];
    }
    function makeSquad(side, slot) {
      const group = new T.Group();
      const geo = unitGeometry(slot.kind, side);
      const mesh = new T.Mesh(geo, unitMat);
      const size = geo.boundingBox.getSize(new T.Vector3());
      const s = 0.82 / Math.max(size.x, size.z);
      mesh.scale.setScalar(s);
      mesh.castShadow = true;
      group.add(mesh);
      group.rotation.y = side === 'a' ? Math.PI / 2 : -Math.PI / 2;
      const p = cellPos(side, slot.row, slot.col);
      group.position.set(p.x, 0.02, p.z);
      arena.add(group);
      const tag = document.createElement('div');
      tag.className = 'wf-tag is-' + side;
      tag.innerHTML = `<b>${UNIT_SHORT[slot.kind]}</b><span></span><i><em></em></i>`;
      overlay.appendChild(tag);
      return { side, slot, group, tag, base: p, shown: slot.count, next: slot.count };
    }
    function rebuildSquads(aList, dList) {
      clearSquads();
      (aList || []).forEach((s) => squads.push(makeSquad('a', s)));
      (dList || []).forEach((s) => squads.push(makeSquad('d', s)));
    }

    /* ---------------- 交互：射线拾取地面 → 战场格 ---------------- */
    const raycaster = new T.Raycaster();
    const ndc = new T.Vector2();
    const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    const hitPoint = new T.Vector3();
    function groundAt(ev) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, cam);
      return raycaster.ray.intersectPlane(groundPlane, hitPoint) ? hitPoint.clone() : null;
    }
    function hitTest(ev) {
      const p = groundAt(ev);
      return p ? cellFromPoint(p) : null;
    }
    function mySlots() { return editableSide === 'a' ? state.aSlots : state.dSlots; }

    function tipForCell(side, row, col, slot) {
      const posName = `${side === 'a' ? '攻方' : '守方'} · ${ROW_LABEL[row]}${COL_LABEL[col]}`;
      if (!slot) {
        if (col === 0 || col === 4) return `${posName} · 两翼：骑兵可侧翼突袭`;
        if (row === 0) return `${posName} · 前锋：枪兵可格挡`;
        if (row === 2) return `${posName} · 后阵：弓兵可齐射`;
        return `${posName} · 中军：攻城车最佳位`;
      }
      const extras = [];
      if (slot.kind === 'cav' && (col === 0 || col === 4)) extras.push('侧翼突袭');
      if (slot.kind === 'spear' && row === 0) extras.push('枪阵格挡');
      if (slot.kind === 'arch' && row === 2) extras.push('后阵齐射');
      if (slot.kind === 'siege' && battleMode === 'siege') extras.push('破城');
      return `${posName} · ${UNIT_NAME[slot.kind]} ${slot.count}` + (extras.length ? ` · ${extras.join('、')}` : '') +
        (editable && side === editableSide ? ' · 拖到别的格子换位' : '');
    }

    function applyMoveOrSwap(from, to) {
      const key = editableSide === 'a' ? 'aSlots' : 'dSlots';
      const slots = cloneSlots(state[key]);
      const srcIdx = slots.findIndex((s) => s.row === from.row && s.col === from.col);
      if (srcIdx < 0) return;
      const dstIdx = slots.findIndex((s) => s.row === to.row && s.col === to.col);
      const src = slots[srcIdx];
      if (dstIdx >= 0) {
        const dst = slots[dstIdx];
        if (dst.kind === src.kind && slots.length > 1) {
          dst.count += src.count;
          slots.splice(srcIdx, 1);
        } else {
          dst.row = from.row; dst.col = from.col;
          src.row = to.row; src.col = to.col;
        }
      } else {
        src.row = to.row; src.col = to.col;
      }
      state[key] = slots;
      selectedCell = null;
      rebuildSquads(state.aSlots, state.dSlots);
      onSelectionChange(null, '阵位已调整');
      onSlotsChange(cloneSlots(slots));
    }

    function splitSelected() {
      if (!editable || !selectedCell) return false;
      const key = editableSide === 'a' ? 'aSlots' : 'dSlots';
      const slots = cloneSlots(state[key]);
      if (slots.length >= 12) return false;
      const src = slotAt(slots, selectedCell.row, selectedCell.col);
      if (!src || src.count < 2) return false;
      let empty = null;
      for (const rTry of [src.row, 0, 1, 2]) {
        for (const cTry of [0, 4, 1, 3, 2]) {
          if (!slotAt(slots, rTry, cTry)) { empty = { row: rTry, col: cTry }; break; }
        }
        if (empty) break;
      }
      if (!empty) return false;
      const half = Math.floor(src.count / 2);
      src.count -= half;
      slots.push({ kind: src.kind, row: empty.row, col: empty.col, count: half });
      state[key] = slots;
      selectedCell = empty;
      rebuildSquads(state.aSlots, state.dSlots);
      onSelectionChange(selectedCell, `已分出 ${UNIT_NAME[src.kind]} ${half} 到 ${ROW_LABEL[empty.row]}${COL_LABEL[empty.col]}`);
      onSlotsChange(cloneSlots(slots));
      return true;
    }

    function onPointerDown(ev) {
      if (!editable || anim) return;
      const hit = hitTest(ev);
      if (!hit || hit.side !== editableSide) return;
      const s = slotAt(mySlots(), hit.row, hit.col);
      if (!s) return;
      canvas.setPointerCapture?.(ev.pointerId);
      dragState = { pointerId: ev.pointerId, from: { row: hit.row, col: hit.col }, sx: ev.clientX, sy: ev.clientY, active: false, point: null };
    }
    function onPointerMove(ev) {
      if (dragState && ev.pointerId === dragState.pointerId) {
        if (!dragState.active && Math.hypot(ev.clientX - dragState.sx, ev.clientY - dragState.sy) >= 6) {
          dragState.active = true;
          canvas.style.cursor = 'grabbing';
        }
        dragState.point = groundAt(ev);
        hoverCell = hitTest(ev);
        return;
      }
      const hit = hitTest(ev);
      hoverCell = hit;
      const slot = hit ? slotAt(hit.side === 'a' ? state.aSlots : state.dSlots, hit.row, hit.col) : null;
      canvas.style.cursor = hit && editable && hit.side === editableSide ? (slot ? 'grab' : (selectedCell ? 'pointer' : 'default')) : 'default';
      if (hit && !anim) onSelectionChange(selectedCell, tipForCell(hit.side, hit.row, hit.col, slot));
    }
    function onPointerUp(ev) {
      const hit = hitTest(ev);
      if (dragState && ev.pointerId === dragState.pointerId) {
        const wasDrag = dragState.active, from = dragState.from;
        dragState = null;
        canvas.style.cursor = 'default';
        if (wasDrag) {
          if (hit && hit.side === editableSide && (hit.row !== from.row || hit.col !== from.col)) applyMoveOrSwap(from, hit);
          else rebuildSquads(state.aSlots, state.dSlots);
          return;
        }
      }
      if (!editable || anim) return;
      if (!hit || hit.side !== editableSide) {
        if (selectedCell) { selectedCell = null; onSelectionChange(null, ''); }
        return;
      }
      const target = slotAt(mySlots(), hit.row, hit.col);
      if (!selectedCell) {
        if (target) {
          selectedCell = { row: hit.row, col: hit.col };
          onSelectionChange(selectedCell, tipForCell(editableSide, hit.row, hit.col, target));
        }
      } else if (selectedCell.row === hit.row && selectedCell.col === hit.col) {
        selectedCell = null;
        onSelectionChange(null, '');
      } else {
        applyMoveOrSwap(selectedCell, hit);
      }
    }
    function onPointerLeave() { if (!dragState) hoverCell = null; }
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('pointercancel', () => { dragState = null; rebuildSquads(state.aSlots, state.dSlots); });

    /* ---------------- 尺寸与相机取景 ---------------- */
    function resize() {
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return;
      viewW = r.width; viewH = r.height;
      renderer.setSize(viewW, viewH, false);
      const aspect = viewW / viewH;
      const needW = (6 + gap() + 2.2) / 2;
      const halfH = Math.max(viewW < 640 ? 4.6 : 3.7, needW / aspect);
      const halfW = halfH * aspect;
      cam.left = -halfW; cam.right = halfW; cam.top = halfH * 1.04; cam.bottom = -halfH * 0.96;
      cam.updateProjectionMatrix();
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(wrap); else root.addEventListener('resize', resize);

    /* ---------------- 回合动画：冲锋、侧翼、齐射、破城 ---------------- */
    const arrows = [];
    const arrowGeo = new T.BoxGeometry(0.22, 0.025, 0.025);
    function clearArrows() { arrows.forEach((a) => arena.remove(a.mesh)); arrows.length = 0; }
    function spawnArrows(prevA, prevD) {
      clearArrows();
      for (const side of ['a', 'd']) {
        const list = side === 'a' ? prevA : prevD;
        for (const s of list.filter((x) => x.kind === 'arch')) {
          const src = cellPos(side, s.row, s.col);
          const dst = cellPos(side === 'a' ? 'd' : 'a', 0, s.col);
          for (let k = 0; k < 6; k++) {
            const mesh = new T.Mesh(arrowGeo, solid(side === 'a' ? 0x1e4f73 : 0x7a2418));
            arena.add(mesh);
            arrows.push({ mesh, src, dst, delay: k * 0.05, off: (seeded(k + s.col * 7) - 0.5) * 0.6 });
          }
        }
      }
    }
    let pops = [];
    function spawnPops(events) {
      pops.forEach((p) => p.el.remove());
      pops = (events || []).map((ev) => {
        const towardEnemy = ev.targetRow != null && ev.tag !== 'brace' && ev.tag !== 'rally';
        const side = towardEnemy ? (ev.side === 'a' ? 'd' : 'a') : ev.side;
        const p = cellPos(side, towardEnemy ? ev.targetRow : (ev.row ?? 0), towardEnemy ? ev.targetCol : (ev.col ?? 2));
        const meta = EVENT_META[ev.tag] || { text: ev.tag, color: '#a16207' };
        const el = document.createElement('div');
        el.className = 'wf-pop';
        el.style.setProperty('--c', meta.color);
        el.textContent = meta.text + (ev.dmg ? ` −${ev.dmg}` : '');
        el.style.opacity = '0';
        overlay.appendChild(el);
        return { el, p: new T.Vector3(p.x, 0.9, p.z) };
      });
    }

    /* ---------------- 主循环 ---------------- */
    const proj = new T.Vector3();
    function toScreen(v) {
      proj.copy(v).project(cam);
      return { x: (proj.x + 1) / 2 * viewW, y: (1 - proj.y) / 2 * viewH };
    }
    function place(el, v, dy) {
      const s = toScreen(v);
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${(s.y + (dy || 0)).toFixed(1)}px) translate(-50%, -50%)`;
    }

    function paintTiles(ts) {
      const pulse = 0.5 + 0.5 * Math.sin(ts * 0.006);
      for (const t of tiles) {
        const u = t.userData;
        let hex = u.base, lift = -0.005;
        const mine = editable && u.side === editableSide;
        if (selectedCell && mine && selectedCell.row === u.row && selectedCell.col === u.col) { hex = 0xf2c94c; lift = 0.02; }
        else if (hoverCell && hoverCell.side === u.side && hoverCell.row === u.row && hoverCell.col === u.col) {
          hex = dragState?.active ? (mine ? 0x8fd3a9 : 0xf0b4a8) : (mine ? 0xfff3d1 : 0xf6e9d6);
          lift = 0.01;
        } else if (dragState?.active && mine) {
          hex = new T.Color(u.base).lerp(new T.Color(0xd6efd9), 0.35 + pulse * 0.25).getHex();
        }
        t.material.color.setHex(hex);
        t.position.y = lift;
      }
    }

    function frame(ts) {
      if (destroyed) return;
      rafId = requestAnimationFrame(frame);
      let progress = 0;
      if (anim) progress = Math.min(1, (ts - anim.start) / Math.max(160, anim.duration));
      const swing = anim ? Math.sin(Math.PI * Math.min(1, progress * 1.12)) : 0;

      // 相机（重击时轻微震屏）
      let shake = 0;
      if (anim && anim.heavy && progress > 0.36 && progress < 0.62) shake = (1 - (progress - 0.36) / 0.26) * 0.06;
      cam.position.copy(camTarget).addScaledVector(CAM_DIR, 40);
      cam.position.x += Math.sin(ts * 0.09) * shake;
      cam.position.y += Math.cos(ts * 0.11) * shake;
      cam.lookAt(camTarget.x + Math.sin(ts * 0.09) * shake, camTarget.y, camTarget.z);

      // 城墙耐久：墙身随耐久降低、变暗，低于四分之一时城门洞开
      if (wallGroup) {
        const cur = anim ? anim.startWall + (anim.wall - anim.startWall) * Math.min(1, Math.max(0, (progress - 0.35) / 0.3)) : state.wall;
        const frac = Math.max(0, Math.min(1, cur / Math.max(1, state.maxWall || 1)));
        wallGroup.scale.y = 0.45 + 0.55 * frac;
        if (gateDoor) gateDoor.visible = frac > 0.25;
      }

      paintTiles(ts);

      // 兵阵位置与兵牌
      for (const q of squads) {
        let dx = 0, dz = 0, y = 0.02, shown = q.slot.count, alive = 1;
        const isDragged = dragState?.active && q.side === editableSide && q.slot.row === dragState.from.row && q.slot.col === dragState.from.col;
        if (isDragged && dragState.point) {
          q.group.position.set(dragState.point.x, 0.32, dragState.point.z);
        } else {
          if (anim) {
            const fwd = q.side === 'a' ? 1 : -1;
            if (q.slot.kind === 'spear' || q.slot.kind === 'cav') {
              dx = fwd * swing * (q.slot.row === 0 ? 0.62 : 0.34);
              if (q.slot.kind === 'cav' && (q.slot.col === 0 || q.slot.col === 4)) dz = (q.slot.col === 0 ? 1 : -1) * swing * 0.5;
              y += Math.abs(Math.sin(progress * Math.PI * 6)) * 0.04 * swing;
            } else if (q.slot.kind === 'siege') {
              dx = fwd * swing * 0.4;
            } else if (q.slot.kind === 'arch') {
              y += Math.max(0, Math.sin(progress * Math.PI * 4)) * 0.015;
            }
            if (progress > 0.42) {
              const fade = Math.min(1, (progress - 0.42) / 0.32);
              shown = q.slot.count + (q.next - q.slot.count) * fade;
              if (q.next === 0) alive = 1 - fade;
            }
          }
          q.group.position.set(q.base.x + dx, y - (1 - alive) * 0.3, q.base.z + dz);
          q.group.scale.setScalar(0.35 + 0.65 * Math.max(0, alive));
        }
        q.group.visible = alive > 0.02;
        const key = q.slot.kind + ':' + q.slot.row + ':' + q.slot.col;
        const max = initialMax[q.side][key] || q.slot.count || 1;
        const n = Math.max(0, Math.round(shown));
        q.tag.querySelector('span').textContent = n;
        q.tag.querySelector('em').style.width = Math.max(0, Math.min(100, (n / max) * 100)) + '%';
        q.tag.style.opacity = alive > 0.05 ? '1' : '0';
        q.tag.classList.toggle('is-sel', !!(selectedCell && q.side === editableSide && selectedCell.row === q.slot.row && selectedCell.col === q.slot.col));
        place(q.tag, q.group.position.clone().setY(0), 22);
      }

      // 箭雨弧线
      for (const a of arrows) {
        const t = anim ? Math.max(0, Math.min(1, (progress - a.delay) / 0.5)) : 1;
        a.mesh.visible = t > 0 && t < 1;
        if (!a.mesh.visible) continue;
        const x = a.src.x + (a.dst.x - a.src.x) * t;
        const z = a.src.z + (a.dst.z - a.src.z) * t + a.off * 0.3;
        const h = 0.4 + Math.sin(Math.PI * t) * 1.6;
        a.mesh.position.set(x, h, z);
        a.mesh.rotation.z = Math.atan2(Math.cos(Math.PI * t) * 1.6 * Math.PI, (a.dst.x - a.src.x)) * (a.dst.x > a.src.x ? 1 : -1);
        a.mesh.rotation.y = a.dst.x > a.src.x ? 0 : Math.PI;
      }

      // 战斗事件飘字
      for (const p of pops) {
        const t = anim ? (progress - 0.32) / 0.68 : 1;
        p.el.style.opacity = t <= 0 || t >= 1 ? '0' : String(Math.min(1, (1 - t) * 2.2));
        place(p.el, p.p, -t * 30);
      }

      staticLabels.forEach((l) => place(l.el, l.p, 0));

      if (anim && progress >= 1) {
        state.aSlots = cloneSlots(anim.nextA);
        state.dSlots = cloneSlots(anim.nextD);
        state.wall = anim.wall;
        anim = null;
        clearArrows();
        pops.forEach((p) => p.el.remove());
        pops = [];
        rebuildSquads(state.aSlots, state.dSlots);
      }

      renderer.render(scene, cam);
    }

    function recordInitial(slots, bag) {
      for (const s of (slots || [])) {
        const k = s.kind + ':' + s.row + ':' + s.col;
        if (!bag[k] || s.count > bag[k]) bag[k] = s.count;
      }
    }

    buildArena();
    resize();
    rafId = requestAnimationFrame(frame);

    return {
      setData(next) {
        anim = null;
        clearArrows();
        const nextMode = next.battleMode ? (next.battleMode === 'siege' ? 'siege' : 'camp') : battleMode;
        if (nextMode !== battleMode) {
          battleMode = nextMode;
          buildArena();
          resize();
        }
        if (next.aSlots) {
          state.aSlots = cloneSlots(next.aSlots);
          if ((next.round || 0) === 0) recordInitial(state.aSlots, initialMax.a);
        }
        if (next.dSlots) {
          state.dSlots = cloneSlots(next.dSlots);
          if ((next.round || 0) === 0) recordInitial(state.dSlots, initialMax.d);
        }
        ['wall', 'maxWall', 'moraleA', 'moraleD', 'round'].forEach((k) => { if (next[k] != null) state[k] = next[k]; });
        if (next.targetName) state.targetName = next.targetName;
        if (next.env !== undefined) state.env = next.env;
        rebuildSquads(state.aSlots, state.dSlots);
      },
      animateRound(round) {
        const prevA = cloneSlots(round.prevA), prevD = cloneSlots(round.prevD);
        anim = {
          start: performance.now(),
          startWall: state.wall,
          wall: round.wall,
          nextA: cloneSlots(round.nextA),
          nextD: cloneSlots(round.nextD),
          duration: round.duration || 860,
          heavy: (round.events || []).some((e) => e.tag === 'crit' || e.tag === 'siege_break')
        };
        if (round.maxWall) state.maxWall = round.maxWall;
        selectedCell = null;
        rebuildSquads(prevA, prevD);
        for (const q of squads) {
          const nxt = slotAt(q.side === 'a' ? anim.nextA : anim.nextD, q.slot.row, q.slot.col);
          q.next = nxt ? nxt.count : 0;
        }
        spawnArrows(prevA, prevD);
        spawnPops(round.events);
      },
      splitSelected,
      selectCell(cell) { selectedCell = cell; },
      getSelected() { return selectedCell; },
      dispose() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        ro?.disconnect();
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointerleave', onPointerLeave);
        tiles.forEach((t) => t.material.dispose());
        matCache.forEach((m) => m.dispose());
        Object.values(GEO).forEach((g) => g.dispose());
        arrowGeo.dispose();
        unitMat.dispose();
        renderer.dispose();
        wrap.remove();
      }
    };
  }

  root.WarField = { create };
})(typeof window === 'undefined' ? globalThis : window);
