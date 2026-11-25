/* 荆紫关 V3 · 战场布阵与战报回放 */
(function (root) {
  'use strict';

  const { GRID, SQUAD_SIZE: GROUP_SIZE, UNITS, gridRows, groupCapacity } = root.WAR_BATTLE;
  const COLS = GRID.cols;
  const MARCH_SPEED = 2.45;
  const TURN_SPEED = 0.011;
  const RELEASE_TIME = 0.33;
  const HIT_TIME = 0.62;
  const ACTION_DURATION = { spear: 760, cav: 690, arch: 920, siege: 1050 };
  const FIGURE_INTERVAL = { spear: 44, cav: 76, arch: 50, siege: 0 };
  const UNIT_SHORT = { spear: '枪', cav: '骑', arch: '弓', siege: '车' };
  const UNIT_NAME = { spear: '枪兵', cav: '骑兵', arch: '弓兵', siege: '攻城车' };
  const ROW_LABEL_ATK = ['前锋', '中军', '后阵', '预备'];
  const ROW_LABEL_DEF_CAMP = ['前锋', '中军', '后阵', '预备'];
  const ROW_LABEL_DEF_SIEGE = ['城外', '城内前排', '城内后阵'];
  const COL_LABEL = ['左翼', '左中', '中路', '右中', '右翼'];
  const SIDE_HEX = { a: 0x2a76cc, d: 0xcf3829 };
  const SIDE_GLOW = { a: 0x62baff, d: 0xff8a65 };

  // 资产包 PBR 兵种与战场动态道具 GLB 映射
  const UNIT_GLB = {
    spear: { file: 'assets/unit_spear.glb', targetSpan: 1.48, maxUnits: 6 },
    cav: { file: 'assets/unit_cavalry.glb', targetSpan: 1.56, maxUnits: 2 },
    arch: { file: 'assets/unit_archer.glb', targetSpan: 1.48, maxUnits: 6 },
    siege: { file: 'assets/unit_siege.glb', targetSpan: 1.62, maxUnits: 1 }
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

  // 全局缓存资产包 PBR GLB 模型，切模式或重开战场零重复请求
  const glbCache = new Map();
  const glbMetaCache = new Map();
  function loadCachedGLB(THREE, file) {
    if (!root.JZG_GLB) return Promise.reject(new Error('no loader'));
    if (!glbCache.has(file)) {
      glbCache.set(file, root.JZG_GLB.loadGLB(THREE, file).then((r) => {
        const g = r.group;
        const box = new THREE.Box3().setFromObject(g);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        glbMetaCache.set(file, { group: g, box, size, center });
        return g;
      }).catch((err) => {
        glbCache.delete(file);
        glbMetaCache.delete(file);
        throw err;
      }));
    }
    return glbCache.get(file);
  }

  function clonePbrAsset(THREE, file, factionHex, targetSpan, alignBottom = true) {
    const meta = glbMetaCache.get(file);
    if (!meta) return null;
    const holder = new THREE.Group();
    const cloned = meta.group.clone(true);
    const maxHoriz = Math.max(meta.size.x, meta.size.z, 0.01);
    const sc = targetSpan / maxHoriz;
    cloned.scale.setScalar(sc);
    cloned.position.set(
      -meta.center.x * sc,
      alignBottom ? -meta.box.min.y * sc : 0,
      -meta.center.z * sc
    );

    const nodes = {};
    const ownedMats = [];
    cloned.traverse((ch) => {
      if (ch.name) {
        nodes[ch.name] = ch;
        ch.userData._bp = ch.position.clone();
        ch.userData._br = ch.rotation.clone();
      }
      if (ch.isMesh && ch.material) {
        ch.castShadow = true;
        ch.receiveShadow = true;
        if (factionHex != null && ch.material.name === 'M_faction_cloth') {
          const m = ch.material.clone();
          m.color.setHex(factionHex);
          m.emissive = new THREE.Color(factionHex).multiplyScalar(0.10);
          ch.material = m;
          ownedMats.push(m);
        }
      }
    });

    holder.add(cloned);
    holder.userData.pbrNodes = nodes;
    holder.userData.ownedMats = ownedMats;
    return holder;
  }

  function disposeGroupMats(obj) {
    if (!obj) return;
    obj.traverse((ch) => {
      if (ch.userData && Array.isArray(ch.userData.ownedMats)) {
        ch.userData.ownedMats.forEach((m) => m.dispose());
        ch.userData.ownedMats.length = 0;
      }
    });
  }

  function create(container, opts = {}) {
    const T = root.THREE;

    const wrap = document.createElement('div');
    wrap.className = 'wf-wrap';
    wrap.classList.toggle('is-replay', !opts.editable);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', '荆紫关立体战场');
    wrap.setAttribute('aria-busy', 'true');
    const loading = document.createElement('div');
    loading.className = 'wf-loading';
    loading.setAttribute('role', 'status');
    loading.textContent = '正在准备战场…';
    const overlay = document.createElement('div');
    overlay.className = 'wf-overlay';
    wrap.append(canvas, overlay, loading);
    container.replaceChildren(wrap);

    let battleMode = opts.battleMode === 'siege' ? 'siege' : 'camp';
    let editable = !!opts.editable;
    let editableSide = opts.editableSide === 'd' ? 'd' : 'a';
    let activeBrush = opts.initialBrush || 'spear';
    let totalPool = { spear: 0, cav: 0, arch: 0, siege: 0 };

    const onSlotsChange = typeof opts.onSlotsChange === 'function' ? opts.onSlotsChange : () => {};
    const onSelectionChange = typeof opts.onSelectionChange === 'function' ? opts.onSelectionChange : () => {};

    const state = {
      aSlots: [], dSlots: [],
      wall: 80, maxWall: 80,
      moraleA: 100, moraleD: 100,
      targetName: '战场', round: 0, env: null
    };
    const initialMax = { a: {}, d: {} };
    let selectedCell = null;
    let hoverCell = null;
    let dragState = null;
    let anim = null;
    let destroyed = false;
    let rafId = 0;
    let viewW = 1, viewH = 1;
    let playbackRate = 1;
    let realTime = performance.now();
    let sceneTime = realTime;
    function resetFrameClock() { realTime = performance.now(); }
    document.addEventListener?.('visibilitychange', resetFrameClock);

    /* ---------------- WebGL 渲染器 / 三点 PBR 天光 / 柔和阴影 ---------------- */
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = editable;
    if (T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;
    if (T.ACESFilmicToneMapping) {
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
    }

    const scene = new T.Scene();
    scene.background = new T.Color(0xcad8cc);
    scene.fog = new T.Fog(0xcad8cc, 38, 92);
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 220);

    const camTarget = new T.Vector3();
    const CAM_OFFSET = new T.Vector3();

    const hemi = new T.HemisphereLight(0xfff5df, 0x626c53, 1.18);
    scene.add(hemi);
    const sun = new T.DirectionalLight(0xffebd0, 1.72);
    sun.position.set(-14, 28, 17);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, near: 2, far: 72 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);

    const rim = new T.DirectionalLight(0x9bc8f5, 0.56);
    rim.position.set(16, 14, -18);
    scene.add(rim);

    try {
      if (root.JZGMapLighting?.updateReflections) {
        root.JZGMapLighting.updateReflections(scene, hemi);
      }
    } catch (_) { /* 环境反射降级不影响主渲染 */ }

    /* ---------------- 共享几何与材质 ---------------- */
    const GEO = {
      box: new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      cyl: new T.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0),
      pyramid: new T.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0),
      surface: new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      ring: new T.RingGeometry(0.32, 0.5, 28).rotateX(-Math.PI / 2),
      arrow: new T.LatheGeometry([
        [0, -0.26], [0.013, -0.26], [0.026, -0.21], [0.013, -0.15],
        [0.013, 0.18], [0.028, 0.18], [0, 0.26]
      ].map(([r, y]) => new T.Vector2(r, y)), 5).rotateZ(-Math.PI / 2)
    };

    const groundTextures = [];
    const groundMaterials = [];
    function groundMaterial(base, light, dark, paved = false) {
      const source = document.createElement('canvas');
      source.width = source.height = 256;
      const ctx = source.getContext('2d');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 256, 256);
      if (paved) {
        for (let row = 0; row < 8; row++) {
          for (let col = -1; col < 8; col++) {
            const x = col * 32 + (row % 2) * 16;
            ctx.fillStyle = seeded(row * 17 + col) < 0.38 ? dark : light;
            ctx.fillRect(x + 1, row * 32 + 1, 30, 30);
          }
        }
      }
      for (let i = 0; i < 1200; i++) {
        ctx.fillStyle = i % 3 ? light : dark;
        ctx.globalAlpha = 0.18 + seeded(i + 1599) * 0.26;
        ctx.fillRect(seeded(i * 2) * 256, seeded(i * 3 + 1700) * 256, 1 + seeded(i * 5) * 3, 1 + seeded(i * 7) * 2);
      }
      const texture = new T.CanvasTexture(source);
      texture.colorSpace = T.SRGBColorSpace;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.repeat.set(2, 2);
      groundTextures.push(texture);
      const material = new T.MeshStandardMaterial({ map: texture, roughness: 0.92, metalness: 0.02 });
      groundMaterials.push(material);
      return material;
    }

    const turf = groundMaterial('#8ea36d', '#a4b77f', '#738856');
    const earth = groundMaterial('#bfa77e', '#d4be94', '#9c835b');
    const stone = groundMaterial('#8d8676', '#b8af9c', '#766f60', true);

    function pave(parent, x, y, z, w, d, material, yaw = 0) {
      const mesh = new T.Mesh(GEO.surface, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      mesh.scale.set(w, 1, d);
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    const matCache = new Map();
    function solid(hex) {
      if (!matCache.has(hex)) matCache.set(hex, new T.MeshStandardMaterial({ color: hex, roughness: 0.78, metalness: 0.08, flatShading: true }));
      return matCache.get(hex);
    }
    function basic(hex, opacity) {
      return new T.MeshBasicMaterial({
        color: hex,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 1
      });
    }
    function prim(parent, geo, x, y, z, sx, sy, sz, hex, ry, cast = true) {
      const m = new T.Mesh(GEO[geo], solid(hex));
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      if (ry) m.rotation.y = ry;
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    }

    /* ---------------- 大格棋盘坐标系统（攻守斜向对峙，攻城区分城外/城内） ---------------- */
    const CELL_X = 1.92;
    const CELL_Z = 1.78;
    const WALL_X = 1.10 + CELL_X;
    const COURTYARD_Y = 0.14;

    function cellPos(side, row, col) {
      const z = (col - 2) * CELL_Z;
      if (battleMode === 'siege') {
        if (side === 'a') {
          return { x: -(1.95 + row * CELL_X), y: 0, z };
        }
        if (row === 0) return { x: 1.05, y: 0, z };
        return { x: WALL_X + row * CELL_X, y: COURTYARD_Y, z };
      }
      const halfGap = 1.12;
      const x = side === 'a' ? -(halfGap + (row + 0.5) * CELL_X) : (halfGap + (row + 0.5) * CELL_X);
      return { x, y: 0, z };
    }

    function cellFromPoint(p) {
      const col = Math.floor((p.z + CELL_Z * 2.5) / CELL_Z);
      if (col < 0 || col >= COLS) return null;
      let best = null, bestDist = 1;
      for (const side of ['a', 'd']) {
        for (let r = 0; r < gridRows(side, battleMode); r++) {
          const cp = cellPos(side, r, col);
          if (Math.abs(p.y - cp.y) > 0.001) continue;
          const dx = Math.abs(p.x - cp.x) / (CELL_X * 0.52);
          const dz = Math.abs(p.z - cp.z) / (CELL_Z * 0.52);
          const d = Math.max(dx, dz);
          if (d <= 1 && d < bestDist) {
            bestDist = d;
            best = { side, row: r, col };
          }
        }
      }
      return best;
    }

    /* ---------------- 资产包 PBR 兵种模型装配与动态关节驱动 ---------------- */
    const models = root.JZGMapModels;
    function fieldAsset(parent, id, x, y, z, width, depth, rotation = 0) {
      const mesh = models.object(id, { x, y, z, r: rotation, sx: width, sz: depth });
      parent.add(mesh);
      return mesh;
    }

    // 快速回退方阵（仅在 GLB 首帧尚未解码完成时占位，解码完成立即无缝替换成真 PBR 兵阵）
    function createFallbackVisual(kind) {
      const g = new T.Group();
      const mapKind = kind === 'arch' ? 'archer' : kind === 'cav' ? 'cavalry' : kind;
      if (kind === 'siege') {
        fieldAsset(g, 'unit_siege', 0, 0, 0, 0.95, 1.32, Math.PI / 2);
      } else {
        const bodyId = 'unit_' + mapKind, weaponId = 'weapon_' + mapKind;
        const body = models.size(bodyId), weapon = models.size(weaponId);
        const bodyOrigin = models.origin(bodyId), weaponOrigin = models.origin(weaponId);
        const sc = (kind === 'cav' ? 0.85 : 0.60) / (body[1] || 1);
        const offsets = kind === 'cav' ? [[-0.25, -0.32], [0.25, 0.32]] : [
          [0.24, -0.38], [0.24, 0], [0.24, 0.38],
          [-0.24, -0.38], [-0.24, 0], [-0.24, 0.38]
        ];
        g.userData.figures = offsets.map(([ox, oz]) => {
          const figure = new T.Group();
          figure.position.set(ox, 0, oz);
          figure.rotation.y = Math.PI / 2;
          fieldAsset(figure, bodyId, 0, 0, 0, body[0] * sc, body[2] * sc);
          const [wx, wy, wz] = weaponOrigin.map((v, i) => (v - bodyOrigin[i]) * sc);
          fieldAsset(figure, weaponId, wx, wy, wz, weapon[0] * sc, weapon[2] * sc);
          g.add(figure);
          return figure;
        });
      }
      return g;
    }

    function attachPbrSquadVisual(rootGrp, side, kind) {
      const cfg = UNIT_GLB[kind];
      if (!cfg) return false;
      const pbr = clonePbrAsset(T, cfg.file, SIDE_HEX[side], cfg.targetSpan, true);
      if (!pbr) return false;
      // 资产包兵种默认朝向 +Z；内旋 +90° 后即与战场攻方 +X / 守方 -X 完美对齐
      pbr.rotation.y = Math.PI / 2;
      const base = pbr.userData.pbrNodes.base;
      if (base && !editable) {
        base.visible = false;
        pbr.position.y = -0.075;
      }
      if (!editable) pbr.traverse((node) => { if (node.isMesh) node.castShadow = false; });

      if (rootGrp.userData.visual) {
        disposeGroupMats(rootGrp.userData.visual);
        rootGrp.remove(rootGrp.userData.visual);
      }
      rootGrp.add(pbr);
      rootGrp.userData.visual = pbr;
      rootGrp.userData.isPbr = true;
      rootGrp.userData.nodes = pbr.userData.pbrNodes || {};
      return true;
    }

    function createSquadGroup(side, kind, count) {
      const rootGrp = new T.Group();
      // 底部阵营光环（辨识攻守双方位置与朝向）
      const baseRingMat = new T.MeshBasicMaterial({
        color: SIDE_GLOW[side],
        transparent: true,
        opacity: 0.16,
        side: T.DoubleSide,
        depthWrite: false
      });
      const baseRing = new T.Mesh(GEO.ring, baseRingMat);
      baseRing.position.y = 0.022;
      baseRing.scale.set(1.48, 1, 1.38);
      rootGrp.add(baseRing);
      rootGrp.userData.ownedMats = [baseRingMat];

      if (!attachPbrSquadVisual(rootGrp, side, kind)) {
        const fb = createFallbackVisual(kind);
        if (!editable) fb.traverse((node) => { if (node.isMesh) node.castShadow = false; });
        rootGrp.add(fb);
        rootGrp.userData.visual = fb;
        rootGrp.userData.isPbr = false;
        rootGrp.userData.nodes = {};
      }

      rootGrp.rotation.y = side === 'a' ? 0 : Math.PI;
      rootGrp.userData.side = side;
      rootGrp.userData.kind = kind;
      syncSquadFigureCount(rootGrp, count);
      return rootGrp;
    }

    function syncSquadFigureCount(rootGrp, count) {
      const nodes = rootGrp.userData.nodes;
      const kind = rootGrp.userData.kind;
      if (!rootGrp.userData.isPbr) {
        const vis = figureCount(kind, count);
        rootGrp.userData.visual?.userData.figures?.forEach((figure, i) => { figure.visible = i < vis; });
        return;
      }
      if (kind === 'spear' || kind === 'arch') {
        const vis = figureCount(kind, count);
        const wPrefix = kind === 'spear' ? 'weapon_spear_' : 'weapon_bow_';
        const figurePrefix = kind === 'spear' ? 'soldier_' : 'archer_';
        for (let i = 0; i < 6; i++) {
          const show = i < vis;
          if (nodes[figurePrefix + i]) nodes[figurePrefix + i].visible = show;
          if (nodes[wPrefix + i]) nodes[wPrefix + i].visible = show;
        }
      } else if (kind === 'cav') {
        const vis = figureCount(kind, count);
        for (let i = 0; i < 2; i++) {
          const show = i < vis;
          if (nodes['cav_unit_' + i]) nodes['cav_unit_' + i].visible = show;
          if (nodes['weapon_lance_' + i]) nodes['weapon_lance_' + i].visible = show;
        }
      }
    }

    // 预加载全部 4 个核心作战兵种 PBR GLB，就绪后自动升级场上已有方阵
    function preloadUnitGLBs() {
      const files = Object.values(UNIT_GLB).map((u) => u.file);
      return Promise.all(files.map((f) => loadCachedGLB(T, f).catch(() => null))).then(() => {
        if (destroyed) return;
        let upgraded = false;
        for (const q of squads) {
          if (!q.group.userData.isPbr && attachPbrSquadVisual(q.group, q.side, q.slot.kind)) {
            syncSquadFigureCount(q.group, q.shown);
            upgraded = true;
          }
        }
        if (upgraded) renderer.shadowMap.needsUpdate = true;
      });
    }

    /* ---------------- 地形、营寨和旗帜 ---------------- */
    let arena = null, waterMesh = null, wallGroup = null, gateModel = null, breachRubble = null;
    const tiles = [];
    const staticLabels = [];
    const envAnims = [];
    let pbrDecorGroup = null;
    let buildToken = 0;

    function addBannerLabel(x, y, z, side, labelChar) {
      if (!labelChar) return;
      const badge = document.createElement('div');
      badge.className = 'wf-banner-char is-' + side;
      badge.textContent = labelChar;
      overlay.appendChild(badge);
      staticLabels.push({ el: badge, p: new T.Vector3(x, y, z), side });
    }

    function addWatchtower(parent, x, y, z) {
      fieldAsset(parent, 'Build_Watchtower_01', x, y, z, 1.55, 1.55);
    }
    function addWarTent(parent, x, y, z, ry) {
      fieldAsset(parent, 'Build_Camp_01', x, y, z, 2.8, 2.8, ry + Math.PI / 2);
    }
    function addStakes(parent, x, y, z, len, ry) {
      fieldAsset(parent, 'Prop_Barricade', x, y, z, len, len, ry);
    }

    // 阵位采用鎏金/翡翠战术方框设计，保留土地与石板质感
    function addGroundCell(parent, side, r, c) {
      const p = cellPos(side, r, c);
      const grp = new T.Group();
      grp.position.set(p.x, p.y + 0.018, p.z);

      const cw = CELL_X * 0.90;
      const cd = CELL_Z * 0.90;
      const fillMat = basic(0xffe7a8, 0.14);
      const pad = new T.Mesh(GEO.box, fillMat);
      pad.scale.set(cw, 0.012, cd);
      pad.receiveShadow = true;
      grp.add(pad);

      const lineMat = basic(0xf5d47a, 0.85);
      const length = 0.34, thick = 0.042;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const alongX = new T.Mesh(GEO.box, lineMat);
          alongX.position.set(sx * (cw - length) / 2, 0.016, sz * cd / 2);
          alongX.scale.set(length, 0.010, thick);
          const alongZ = new T.Mesh(GEO.box, lineMat);
          alongZ.position.set(sx * cw / 2, 0.016, sz * (cd - length) / 2);
          alongZ.scale.set(thick, 0.010, length);
          grp.add(alongX, alongZ);
        }
      }

      grp.userData = { side, row: r, col: c, pad, fillMat, lineMat, baseY: p.y + 0.018 };
      parent.add(grp);
      tiles.push(grp);
    }

    function addZoneLabel(text, x, y, z, cls) {
      const el = document.createElement('div');
      el.className = 'wf-axis ' + (cls || '');
      el.textContent = text;
      overlay.appendChild(el);
      staticLabels.push({ el, p: new T.Vector3(x, y, z) });
    }

    function releaseArena() {
      if (arena) {
        disposeGroupMats(arena);
        scene.remove(arena);
      }
      for (const tile of tiles) {
        tile.userData.fillMat.dispose();
        tile.userData.lineMat.dispose();
      }
      if (waterMesh) {
        waterMesh.geometry.dispose();
        waterMesh.material.dispose();
        waterMesh = null;
      }
      envAnims.length = 0;
    }

    function buildArena() {
      const myToken = ++buildToken;
      releaseArena();
      staticLabels.forEach((l) => l.el.remove());
      staticLabels.length = 0;
      tiles.length = 0;

      arena = new T.Group();
      scene.add(arena);
      pbrDecorGroup = new T.Group();
      arena.add(pbrDecorGroup);

      pave(arena, 0, 0, 0, 46, 42, turf);
      pave(arena, -4.55, 0.005, 0, 7.6, 8.1, earth);
      pave(arena, -0.85, 0.010, 0, 10.6, 2.35, earth, -0.06);
      if (battleMode === 'camp') {
        pave(arena, 4.55, 0.013, 0, 7.6, 8.1, earth);
      } else {
        pave(arena, 1.1, 0.013, 0, 2.4, 8.2, earth);
        const courtyardX = WALL_X + 3.37;
        prim(arena, 'box', courtyardX, -0.05, 0, 6.9, COURTYARD_Y + 0.05, 8.95, 0x8a8370, 0, false);
        pave(arena, courtyardX, COURTYARD_Y + 0.002, 0, 6.9, 8.95, stone);
        for (const z of [-4.40, 4.40]) {
          prim(arena, 'box', courtyardX, COURTYARD_Y, z, 6.9, 0.085, 0.16, 0xd4c6a5);
        }
      }

      // 丹江水岸
      pave(arena, 0, 0.009, 5.28, 44, 1.65, earth, 0.014);
      const waterGeo = new T.PlaneGeometry(44, 9, 40, 10);
      waterGeo.rotateX(-Math.PI / 2);
      waterMesh = new T.Mesh(
        waterGeo,
        new T.MeshPhongMaterial({ color: 0x3f8f96, shininess: 92, specular: 0xcff5f2, flatShading: true })
      );
      waterMesh.position.set(0, 0.045, 9.8);
      waterMesh.userData.base = waterGeo.attributes.position.array.slice();
      arena.add(waterMesh);

      // 左上秦岭台地与高地哨台
      prim(arena, 'box', -2.5, -0.05, -6.9, 17, 0.85, 3.8, 0x7e9162, 0.08);
      addWatchtower(arena, -3.4, 0.78, -6.1);

      if (editable) {
        for (let r = 0; r < gridRows(editableSide, battleMode); r++) {
          for (let c = 0; c < COLS; c++) addGroundCell(arena, editableSide, r, c);
          const p = cellPos(editableSide, r, 0);
          const rows = editableSide === 'a' ? ROW_LABEL_ATK :
            battleMode === 'siege' ? ROW_LABEL_DEF_SIEGE : ROW_LABEL_DEF_CAMP;
          addZoneLabel(rows[r], p.x, p.y + 0.14, -4.16, 'is-' + editableSide);
        }
      }

      // 攻方中军大营（PBR 营寨、箭楼、拒马 + 帅旗标注）
      if (!editable || editableSide !== 'd') {
        addWarTent(arena, -8.9, 0, 1.95, 0);
        addWatchtower(arena, -9.0, 0, -2.15);
        addStakes(arena, -6.45, 0, 3.40, 1.45, Math.PI / 2);
        addBannerLabel(-6.2, 2.05, -4.0, 'a', '攻');
        addBannerLabel(-6.2, 2.05, 4.0, 'a', '攻');
      }

      // 守方：城池攻防 vs 营地野战
      wallGroup = null;
      gateModel = null;
      breachRubble = null;

      if (battleMode === 'siege') {
        wallGroup = new T.Group();
        wallGroup.position.set(WALL_X, 0, 0);
        arena.add(wallGroup);

        for (const z of [-3.72, -2.16, 2.16, 3.72]) {
          fieldAsset(wallGroup, 'CityWall_8m_LOD1', 0, 0, z, 1.72, 1.15, -Math.PI / 2);
        }
        gateModel = fieldAsset(wallGroup, 'CityGate_01_LOD1', 0, 0, 0, 2.95, 1.75, -Math.PI / 2);
        for (const z of [-4.60, 4.60]) {
          addWatchtower(wallGroup, 0, 0, z);
        }

        // 破城碎石堆与焦黑木梁
        breachRubble = new T.Group();
        breachRubble.position.set(WALL_X - 0.18, 0, 0);
        [-0.45, -0.1, 0.25, 0.52].forEach((rz, idx) => {
          prim(breachRubble, 'box', (idx - 1.5) * 0.22, 0, rz, 0.40, 0.22 + (idx % 2) * 0.10, 0.34, idx % 2 ? 0x6e6a62 : 0x4d3a2c, idx * 0.7);
        });
        breachRubble.visible = false;
        arena.add(breachRubble);

        // 城内后景古建群
        const backX = WALL_X + 6.5;
        [-2.9, 0, 2.9].forEach((hz, idx) => {
          fieldAsset(arena, ['Build_Granary_01', 'Build_Courtyard3_01', 'Build_Workshop_01'][idx],
            backX, COURTYARD_Y, hz, 1.9, 1.75, -Math.PI / 2);
        });
      } else {
        addWarTent(arena, 9.3, 0, -1.9, Math.PI);
        addWarTent(arena, 9.3, 0, 1.9, Math.PI);
        addWatchtower(arena, 9.5, 0, 0);
        addStakes(arena, 6.45, 0, -3.4, 1.55, Math.PI / 2);
        addStakes(arena, 6.45, 0, 3.4, 1.55, Math.PI / 2);
        addBannerLabel(6.2, 2.05, -4.0, 'd', '守');
        addBannerLabel(6.2, 2.05, 4.0, 'd', '守');
      }

      if (editable && wallGroup) wallGroup.scale.y = 0.46;

      // 高植被集中在远处台地，近岸留给编队、城门和单位标识。
      if (editable) return;
      Promise.all([
        loadCachedGLB(T, 'pbr-assets/SM_JZG_QinlingPine.glb').catch(() => null),
        loadCachedGLB(T, 'pbr-assets/SM_JZG_LimestoneRock.glb').catch(() => null),
        loadCachedGLB(T, 'assets/unit_banner.glb').catch(() => null),
        loadCachedGLB(T, 'pbr-assets/SM_JZG_Prop_BeaconBrazier.glb').catch(() => null),
        loadCachedGLB(T, 'pbr-assets/SM_JZG_RiverBoat_01.glb').catch(() => null)
      ]).then(() => {
        if (destroyed || myToken !== buildToken || !pbrDecorGroup) return;

        // 1) 秦岭苍松与灰岩山石
        [
          [-9.5, -7.2, 1.15]
        ].forEach(([px, pz, span], k) => {
          const p = clonePbrAsset(T, 'pbr-assets/SM_JZG_QinlingPine.glb', null, span, true);
          if (!p) return;
          p.position.set(px, 0.37, pz);
          p.rotation.y = k * 1.37;
          pbrDecorGroup.add(p);
        });
        [
          [-5.8, 0.37, -6.7, 0.85], [7.0, 0, 5.25, 0.56]
        ].forEach(([rx, ry, rz, span], k) => {
          const r = clonePbrAsset(T, 'pbr-assets/SM_JZG_LimestoneRock.glb', null, span, true);
          if (!r) return;
          r.position.set(rx, ry, rz);
          r.rotation.y = k * 1.9;
          pbrDecorGroup.add(r);
        });

        // 2) 攻守双方 PBR 帅旗方阵（带迎风飘扬的 flag_wave_* 动态节点）
        const bannerCoords = [];
        if (!editable || editableSide !== 'd') {
          bannerCoords.push({ x: -6.2, y: 0, z: -4.0, side: 'a', ry: Math.PI / 2 });
          bannerCoords.push({ x: -6.2, y: 0, z: 4.0, side: 'a', ry: Math.PI / 2 });
        }
        if (battleMode === 'camp') {
          bannerCoords.push({ x: 6.2, y: 0, z: -4.0, side: 'd', ry: -Math.PI / 2 });
          bannerCoords.push({ x: 6.2, y: 0, z: 4.0, side: 'd', ry: -Math.PI / 2 });
        } else {
          bannerCoords.push({ x: WALL_X + 1.15, y: COURTYARD_Y, z: -4.15, side: 'd', ry: -Math.PI / 2 });
          bannerCoords.push({ x: WALL_X + 1.15, y: COURTYARD_Y, z: 4.15, side: 'd', ry: -Math.PI / 2 });
        }
        bannerCoords.forEach((b, bi) => {
          const bn = clonePbrAsset(T, 'assets/unit_banner.glb', SIDE_HEX[b.side], 1.45, true);
          if (!bn) return;
          bn.position.set(b.x, b.y, b.z);
          bn.rotation.y = b.ry;
          pbrDecorGroup.add(bn);
          envAnims.push({ type: 'banner', obj: bn, side: b.side, nodes: bn.userData.pbrNodes, phase: bi * 1.3 });
        });

        // 3) 烽火铜盆
        const brazierPts = battleMode === 'siege'
          ? [[-7.2, 0, -1.6], [-7.2, 0, 1.6], [WALL_X - 0.9, 0, -1.55], [WALL_X - 0.9, 0, 1.55]]
          : [[-7.2, 0, -1.7], [-7.2, 0, 1.7], [7.2, 0, -1.7], [7.2, 0, 1.7]];
        brazierPts.forEach(([bx, by, bz], bi) => {
          const br = clonePbrAsset(T, 'pbr-assets/SM_JZG_Prop_BeaconBrazier.glb', null, 0.86, true);
          if (!br) return;
          br.position.set(bx, by, bz);
          pbrDecorGroup.add(br);
          envAnims.push({ type: 'brazier', nodes: br.userData.pbrNodes, phase: bi * 1.1 });
        });

        // 丹江乌篷木船（带划桨动效）
        const boat = clonePbrAsset(T, 'pbr-assets/SM_JZG_RiverBoat_01.glb', null, 2.6, false);
        if (boat) {
          boat.position.set(-2.5, 0.08, 7.6);
          boat.rotation.y = Math.PI / 2 + 0.06;
          pbrDecorGroup.add(boat);
          envAnims.push({ type: 'boat', obj: boat, nodes: boat.userData.pbrNodes, baseX: -2.5 });
        }

        renderer.shadowMap.needsUpdate = true;
      });

      renderer.shadowMap.needsUpdate = true;
    }

    /* ---------------- 兵阵管理与浮标 ---------------- */
    let squads = [];
    const positions = new Map();
    const slotKey = (side, slot) => `${side}:${slot.row}:${slot.col}`;

    function nextCombatPosition(q, depth, wall, outerGuard) {
      const { side, slot, base } = q;
      const attack = side === 'a', direction = attack ? 1 : -1;
      const standoff = slot.kind === 'arch' ? 0.9 : slot.kind === 'siege' ? 1.35 : 0;
      const rear = Math.max(0, depth) * 1.23 + standoff;
      if (battleMode !== 'siege') return { x: -direction * (0.82 + rear), y: base.y, z: base.z };
      if (!attack && wall > 0 && slot.row > 0) return { ...base };

      const pushThroughGate = !outerGuard && wall <= 0;
      if (!attack) {
        const line = pushThroughGate ? WALL_X + 1.8 : WALL_X - 1.35;
        return { x: line + rear, y: pushThroughGate ? COURTYARD_Y : 0, z: base.z };
      }
      const line = outerGuard ? WALL_X - 2.65 : wall > 0 ? WALL_X - 0.8 : WALL_X + 0.68;
      const x = line - rear;
      return { x, y: x > WALL_X ? COURTYARD_Y : 0, z: pushThroughGate && x > WALL_X - 0.5 ? base.z * 0.22 : base.z };
    }

    const clamp01 = (value) => Math.min(1, Math.max(0, value));
    const mix = (a, b, t) => a + (b - a) * t;

    function planMarch(start, end, kind, { throughGate = false, passageZ = 0, delay = 0, via = [] } = {}) {
      const direction = Math.sign(end.x - start.x);
      const points = throughGate ? [start,
        { x: WALL_X - direction * 1.05, y: start.y, z: passageZ },
        { x: WALL_X + direction * 0.85, y: end.y, z: passageZ },
        end] : [start, ...via, end];
      const legs = [];
      let distance = 0;
      for (let i = 1; i < points.length; i++) {
        const from = points[i - 1], to = points[i];
        const dx = to.x - from.x, dz = to.z - from.z;
        const length = Math.hypot(dx, dz);
        if (length < 0.015) continue;
        legs.push({ from, to, length, yaw: Math.atan2(-dz, dx) });
        distance += length;
      }
      const travelTime = distance / (MARCH_SPEED * UNITS[kind].speed) * 1000;
      return { start, end, legs, distance, travelTime, delay, throughGate, duration: travelTime ? delay + travelTime : 0 };
    }

    function marchPose(march, elapsed) {
      if (!march?.travelTime || elapsed >= march.duration) return {
        point: march?.end, moving: false, distance: march?.distance || 0
      };
      if (elapsed <= march.delay) return { point: march.start, moving: false, distance: 0 };
      const t = clamp01((elapsed - march.delay) / march.travelTime);
      // Gentler stops at the ends. Most of the path uses a steady pace.
      const ramp = 0.10;
      const fraction = (t < ramp ? t * t / (2 * ramp) : t > 1 - ramp
        ? 1 - ramp - (1 - t) ** 2 / (2 * ramp) : t - ramp / 2) / (1 - ramp);
      const travelled = fraction * march.distance;
      let remaining = travelled;
      for (let i = 0; i < march.legs.length; i++) {
        const leg = march.legs[i];
        if (remaining <= leg.length) {
          const step = remaining / leg.length;
          const point = { x: mix(leg.from.x, leg.to.x, step), y: mix(leg.from.y, leg.to.y, step), z: mix(leg.from.z, leg.to.z, step) };
          const passage = march.throughGate ? clamp01((1.65 - Math.abs(point.x - WALL_X)) / 0.7) : 0;
          let yaw = leg.yaw;
          const lookAhead = Math.min(0.36, leg.length * 0.45);
          if (i > 0 && remaining < lookAhead) {
            yaw += turnAngle(yaw, march.legs[i - 1].yaw) * (1 - ease(remaining / lookAhead)) * 0.5;
          }
          if (i + 1 < march.legs.length && leg.length - remaining < lookAhead) {
            yaw += turnAngle(yaw, march.legs[i + 1].yaw) * (1 - ease((leg.length - remaining) / lookAhead)) * 0.5;
          }
          return { point, moving: true, distance: travelled, progress: t, passage, yaw };
        }
        remaining -= leg.length;
      }
      return {
        point: march.end, moving: false, distance: march.distance
      };
    }

    function actionProgress(action, time, figure = 0) {
      if (!action) return 0;
      return clamp01((time - action.start - figure * FIGURE_INTERVAL[action.kind]) / action.duration);
    }

    function windUpAt(progress) {
      return progress > 0 && progress < RELEASE_TIME ? Math.sin(Math.PI * progress / RELEASE_TIME) : 0;
    }

    function strikeAt(progress) {
      const span = progress < HIT_TIME ? 0.15 : 0.22;
      return Math.max(0, 1 - Math.abs(progress - HIT_TIME) / span) ** 2;
    }

    function ramSwing(progress) {
      if (progress < 0.42) return -0.52 * ease(progress / 0.42);
      if (progress < HIT_TIME) return mix(-0.52, 0.60, ease((progress - 0.42) / (HIT_TIME - 0.42)));
      if (progress < 0.78) return mix(0.60, -0.16, ease((progress - HIT_TIME) / (0.78 - HIT_TIME)));
      return -0.16 * (1 - ease((progress - 0.78) / 0.22));
    }

    function ease(value) {
      const t = clamp01(value);
      return t * t * (3 - 2 * t);
    }

    function turnAngle(from, to) {
      return Math.atan2(Math.sin(to - from), Math.cos(to - from));
    }

    function figureWalk(q, pose, kind, i, base) {
      if (!pose.moving) return { side: 0, stride: 0, lift: 0, lean: 0, turn: 0 };
      const phase = q.slot.row * 1.3 + q.slot.col * 0.9 + i * 2.1;
      const gait = (q.walkDistance || 0) * (kind === 'cav' ? 8.6 : 12) + phase;
      const pace = ease(Math.min(pose.progress, 1 - pose.progress) * 9);
      const travel = Math.sin(Math.PI * pose.progress);
      const passage = ease(pose.passage);
      const lane = Math.sin(phase) * (kind === 'cav' ? 0.14 : 0.12);
      const side = lane * Math.sin(Math.PI * 2 * pose.progress) * travel * (1 - passage) - base.x * 0.54 * passage;
      const step = Math.sin(gait);
      const lead = Math.cos(phase) * 0.16 * travel + Math.sign(base.x) * 0.18 * passage;
      return {
        side, stride: lead + step * (kind === 'cav' ? 0.24 : 0.13) * pace,
        lift: Math.abs(step) * (kind === 'cav' ? 0.19 : 0.074) * pace,
        lean: Math.cos(gait) * pace,
        turn: lane * Math.cos(Math.PI * 2 * pose.progress) * travel * (1 - passage)
      };
    }

    function figureImpact(q, i, time) {
      if (!anim || !q.struck || time <= q.damageAt) return 0;
      const remaining = figureCount(q.slot.kind, q.next);
      const fallen = i >= remaining;
      if (!fallen && i !== 0) return 0;
      const delay = fallen ? (i - remaining) * 18 : 0;
      return Math.sin(Math.PI * clamp01((time - q.damageAt - delay) / 240)) * (fallen ? 0.28 : 0.10);
    }

    function firstTargetInReach(q, target, ranged) {
      if (!target) return q.march.duration;
      const settled = q.march.end;
      const destination = target.march.end;
      const finalGap = Math.hypot(settled.x - destination.x, settled.z - destination.z);
      const reach = ranged ? UNITS[q.slot.kind].range * CELL_X : q.slot.kind === 'cav' ? 2.02 : 1.82;
      // Rows, walls and spread are simulated in grid steps. A saved trace can
      // place the actual model a little beyond its nominal distance.
      const limit = Math.max(reach, finalGap + 0.025);
      const end = Math.max(q.march.duration, target.march.duration);
      for (let time = q.march.duration; time < end; time += 40) {
        const pos = marchPose(target.march, time).point;
        if (Math.hypot(settled.x - pos.x, settled.z - pos.z) <= limit) return time;
      }
      return end;
    }

    function planContacts(contacts, wall) {
      const bySlot = new Map(squads.map(q => [slotKey(q.side, q.slot), q]));
      const links = new Map();
      const acrossWall = (a, b) => battleMode === 'siege' && wall > 0 && (a.x < WALL_X) !== (b.x < WALL_X);
      const separation = 1.52;
      for (const [key, mark] of contacts) {
        const q = bySlot.get(key);
        if (!q || mark.row < 0) continue;
        const enemy = q.side === 'a' ? 'd' : 'a';
        const target = bySlot.get(slotKey(enemy, mark));
        if (target && !acrossWall(q.destination, target.destination)) links.set(q, { target, flankCol: mark.flankCol });
      }
      const resolved = new Set();
      for (const [q, { target, flankCol }] of links) {
        const incoming = links.get(target);
        if (q.side !== 'a' || incoming?.target !== q || flankCol != null || incoming.flankCol != null) continue;
        const a = q.destination, d = target.destination;
        const dx = d.x - a.x, dz = d.z - a.z, gap = Math.hypot(dx, dz);
        if (gap > separation) {
          const move = (gap - separation) / (2 * gap);
          a.x += dx * move; a.z += dz * move;
          d.x -= dx * move; d.z -= dz * move;
        }
        resolved.add(q);
        resolved.add(target);
      }

      function approach(q) {
        const encounter = links.get(q);
        if (!encounter || resolved.has(q)) return;
        resolved.add(q);
        const { target, flankCol } = encounter;
        approach(target);
        const point = target.destination, start = q.destination;
        const direction = q.side === 'a' ? 1 : -1;
        const flank = flankCol != null;
        const side = Math.sign((flankCol ?? q.slot.col) - target.slot.col) || (q.slot.col < 2 ? -1 : 1);
        const angle = flank ? Math.atan2(side * 0.72, direction) : Math.atan2(start.z - point.z, start.x - point.x);
        let candidate, bestGap = -1;
        for (const turn of [0, side * 0.36, -side * 0.36, side * 0.72, -side * 0.72, side * 1.04, -side * 1.04]) {
          const x = point.x + Math.cos(angle + turn) * separation;
          const z = point.z + Math.sin(angle + turn) * separation;
          const pad = { x, y: start.y, z };
          if (Math.abs(z) > 4.93 || acrossWall(start, pad)) continue;
          const gap = Math.min(...squads.filter(other => other !== q && other !== target)
            .map(other => Math.hypot(x - other.destination.x, z - other.destination.z)));
          if (gap > bestGap) { candidate = pad; bestGap = gap; }
          if (gap >= 1.14) break;
        }
        if (!candidate) return;
        if (battleMode === 'siege') candidate.y = candidate.x > WALL_X ? COURTYARD_Y : 0;
        q.destination = candidate;
        if (flank) {
          const lane = (flankCol - 2) * CELL_Z;
          const z = Math.max(-4.78, Math.min(4.78, lane + (flankCol === target.slot.col ? side * 0.9 : 0)));
          const front = squads.filter(other => other.side === target.side && other.line < target.line);
          const edge = Math.min(point.x * direction, ...front.map(other => other.destination.x * direction)) * direction;
          q.flankPath = [
            { x: edge - direction * 0.56, y: start.y, z },
            { x: point.x + direction * 0.44, y: candidate.y, z }
          ];
        }
      }
      for (const q of links.keys()) approach(q);
    }

    function figureCount(kind, count) {
      if (count <= 0) return 0;
      if (kind === 'cav') return count <= 2 ? 1 : 2;
      const capacity = UNIT_GLB[kind].maxUnits;
      return Math.min(capacity, Math.ceil(count * capacity / GROUP_SIZE));
    }

    function aimPoint(action, time) {
      return action.target ? marchPose(action.target.march, time).point : action.point;
    }

    function planRoundActions(round, firing, contacts, nearWall) {
      const bySlot = new Map(squads.map(q => [slotKey(q.side, q.slot), q]));
      const incoming = new Map();
      let lastAction = 0, firstAction = Infinity, latestImpact = 0, wallImpact = 0;

      for (const q of squads) {
        const { kind, row, col, count } = q.slot;
        const isRanged = kind === 'arch';
        const enemy = q.side === 'a' ? 'd' : 'a';
        const traces = isRanged ? firing : contacts;
        let mark = traces.get(slotKey(q.side, q.slot));
        if (!mark && !(isRanged ? round.shots : round.contacts || (kind === 'siege' && round.shots))) {
          const enemies = squads.filter(other => other.side === enemy);
          const nearby = enemies.find(other => other.slot.col === col) || enemies[0];
          if (nearWall && q.side === 'a' && kind !== 'siege' && (kind !== 'arch' || !nearby)) mark = { row: -1, col };
          else if (nearby && (isRanged ||
            Math.hypot(nearby.destination.x - q.destination.x, nearby.destination.z - q.destination.z) < 2.15)) {
            mark = nearby.slot;
          }
        }
        q.action = null;
        if (!mark) continue;
        const target = mark.row < 0 ? null : bySlot.get(slotKey(enemy, mark));
        if (!target && mark.row >= 0) continue;
        const point = target ? null : { x: WALL_X - 0.22, y: 0.95, z: q.destination.z };
        const ready = firstTargetInReach(q, target, isRanged);
        const start = ready + 55 + seeded(row * 19 + col * 3 + (q.side === 'a' ? 1 : 2)) * 120;
        const duration = ACTION_DURATION[kind] * anim.exchange / 1450;
        const lag = (figureCount(kind, count) - 1) * FIGURE_INTERVAL[kind];
        const impact = start + duration * HIT_TIME + lag;
        q.action = { start, duration, impact, kind, target, point };
        firstAction = Math.min(firstAction, start);
        lastAction = Math.max(lastAction, start + duration + lag);
        latestImpact = Math.max(latestImpact, impact);
        if (target) incoming.set(target, Math.max(incoming.get(target) || 0, impact));
        else wallImpact = Math.max(wallImpact, impact);
      }

      const movementEnd = Math.max(0, ...squads.map(q => q.march.duration));
      if (!Number.isFinite(firstAction)) firstAction = movementEnd;
      if (!latestImpact) latestImpact = firstAction + 200;
      for (const q of squads) {
        q.struck = incoming.has(q) || q.next < q.slot.count;
        q.damageAt = Math.max(incoming.get(q) || latestImpact, q.action?.impact || 0);
      }
      anim.firstAction = firstAction;
      anim.summaryAt = latestImpact;
      anim.wallAt = wallImpact || latestImpact;
      // The next report round starts only after every local movement and action ends.
      anim.duration = Math.max(movementEnd, lastAction, latestImpact + 320) + 160;
    }
    function clearSquads() {
      squads.forEach((q) => {
        disposeGroupMats(q.group);
        if (arena) arena.remove(q.group);
        q.tag.remove();
      });
      squads = [];
    }

    function makeSquad(side, slot, popBounce = false) {
      const group = createSquadGroup(side, slot.kind, slot.count);
      const p = cellPos(side, slot.row, slot.col);
      const position = positions.get(slotKey(side, slot)) || p;
      group.position.set(position.x, position.y + 0.02, position.z);
      arena.add(group);

      const tag = document.createElement('div');
      tag.className = 'wf-tag is-' + side;
      tag.style.opacity = '0';
      tag.innerHTML = `<b>${UNIT_SHORT[slot.kind]}</b><span>${slot.count}</span><i><em></em></i>`;
      overlay.appendChild(tag);

      return {
        side,
        slot,
        group,
        tag,
        base: p,
        position,
        shown: slot.count,
        next: slot.count,
        bornAt: popBounce ? sceneTime : 0
      };
    }

    function rebuildSquads(aList, dList, bounceCell = null) {
      clearSquads();
      (editable && editableSide === 'd' ? [] : aList || []).forEach((s) => {
        const b = bounceCell && bounceCell.side === 'a' && bounceCell.row === s.row && bounceCell.col === s.col;
        squads.push(makeSquad('a', s, b));
      });
      (editable && editableSide === 'a' ? [] : dList || []).forEach((s) => {
        const b = bounceCell && bounceCell.side === 'd' && bounceCell.row === s.row && bounceCell.col === s.col;
        squads.push(makeSquad('d', s, b));
      });
    }

    function syncCombatSquads(aSlots, dSlots) {
      const previous = new Map(squads.map((q) => [slotKey(q.side, q.slot), q]));
      const next = [];
      for (const [side, slots] of [['a', aSlots], ['d', dSlots]]) {
        for (const slot of slots) {
          const key = slotKey(side, slot);
          const squad = previous.get(key);
          if (!squad || squad.slot.kind !== slot.kind) {
            next.push(makeSquad(side, slot));
            continue;
          }
          previous.delete(key);
          squad.slot = slot;
          squad.position = positions.get(key) || squad.base;
          squad.next = slot.count;
          squad.shown = slot.count;
          next.push(squad);
        }
      }
      for (const squad of previous.values()) {
        disposeGroupMats(squad.group);
        arena.remove(squad.group);
        squad.tag.remove();
      }
      squads = next;
    }

    /* ---------------- 选中兵种 · 一组 8 个点格布阵 / 收回 / 拖拽换位 ---------------- */
    const raycaster = new T.Raycaster();
    const ndc = new T.Vector2();
    const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    const courtyardPlane = new T.Plane(new T.Vector3(0, 1, 0), -COURTYARD_Y);
    const hitPoint = new T.Vector3();

    function groundAt(ev) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, cam);
      return raycaster.ray.intersectPlane(groundPlane, hitPoint) ? hitPoint.clone() : null;
    }
    function hitTest(ev) {
      const p = groundAt(ev);
      if (!p) return null;
      if (battleMode === 'siege' && raycaster.ray.intersectPlane(courtyardPlane, hitPoint)) {
        const raised = cellFromPoint(hitPoint);
        if (raised) return raised;
      }
      return cellFromPoint(p);
    }
    function myKey() { return editableSide === 'a' ? 'aSlots' : 'dSlots'; }
    function mySlots() { return state[myKey()]; }

    function placedCounts(slots) {
      const out = { spear: 0, cav: 0, arch: 0, siege: 0 };
      for (const s of (slots || [])) out[s.kind] = (out[s.kind] || 0) + s.count;
      return out;
    }
    function remainingOf(kind, slots) {
      const placed = placedCounts(slots || mySlots());
      return Math.max(0, (totalPool[kind] || 0) - (placed[kind] || 0));
    }
    function unitGroupCap() {
      return groupCapacity(totalPool, gridRows(editableSide, battleMode) * COLS);
    }

    function tipForCell(side, row, col, slot) {
      const rNames = side === 'a'
        ? ROW_LABEL_ATK
        : (battleMode === 'siege' ? ROW_LABEL_DEF_SIEGE : ROW_LABEL_DEF_CAMP);
      const posName = `${side === 'a' ? '攻方' : '守方'} · ${rNames[row]}${COL_LABEL[col]}`;
      if (!slot) {
        if (editable && side === editableSide) {
          const rem = remainingOf(activeBrush);
          if (rem > 0) return `${posName} · 点击放置一组 ${UNIT_NAME[activeBrush]}（${Math.min(unitGroupCap(), rem)} 人）`;
          return `${posName} · 点击可将一组 ${UNIT_NAME[activeBrush]} 移驻此格`;
        }
        return posName;
      }
      return `${posName} · ${UNIT_NAME[slot.kind]} ×${slot.count}` +
        (editable && side === editableSide ? ' · 点击收回或拖拽换位' : '');
    }

    function applyMoveOrSwap(from, to) {
      const slots = cloneSlots(mySlots());
      const srcIdx = slots.findIndex((s) => s.row === from.row && s.col === from.col);
      if (srcIdx < 0) return;
      const dstIdx = slots.findIndex((s) => s.row === to.row && s.col === to.col);
      const src = slots[srcIdx];
      if (dstIdx >= 0) {
        const dst = slots[dstIdx];
        dst.row = from.row; dst.col = from.col;
        src.row = to.row; src.col = to.col;
      } else {
        src.row = to.row; src.col = to.col;
      }
      state[myKey()] = slots;
      selectedCell = { row: to.row, col: to.col };
      rebuildSquads(state.aSlots, state.dSlots, { side: editableSide, row: to.row, col: to.col });
      onSlotsChange(cloneSlots(slots), activeBrush);
      onSelectionChange(selectedCell, `已移驻 ${UNIT_NAME[src.kind]} ×${src.count}`);
    }

    function handleCellTap(hit) {
      const slots = cloneSlots(mySlots());
      const idx = slots.findIndex((s) => s.row === hit.row && s.col === hit.col);
      const cap = unitGroupCap();

      if (idx >= 0) {
        const existing = slots[idx];
        slots.splice(idx, 1);
        activeBrush = existing.kind;
        state[myKey()] = slots;
        selectedCell = null;
        rebuildSquads(state.aSlots, state.dSlots);
        onSlotsChange(cloneSlots(slots), activeBrush);
        onSelectionChange(null, `已收回 ${UNIT_NAME[existing.kind]} ×${existing.count}，点击任意空格重新布阵`);
        return;
      }

      let kind = activeBrush;
      let rem = remainingOf(kind, slots);
      if (rem <= 0) {
        const movableIdx = slots.map((s, i) => (s.kind === kind ? i : -1)).filter((i) => i >= 0).pop();
        if (movableIdx != null && movableIdx >= 0) {
          slots[movableIdx].row = hit.row;
          slots[movableIdx].col = hit.col;
          state[myKey()] = slots;
          selectedCell = { row: hit.row, col: hit.col };
          rebuildSquads(state.aSlots, state.dSlots, { side: editableSide, row: hit.row, col: hit.col });
          onSlotsChange(cloneSlots(slots), activeBrush);
          onSelectionChange(selectedCell, `已将一组 ${UNIT_NAME[kind]} 调至 ${COL_LABEL[hit.col]}`);
          return;
        }
        const nextKind = ['spear', 'arch', 'cav', 'siege'].find((k) => remainingOf(k, slots) > 0);
        if (!nextKind) return;
        kind = nextKind;
        activeBrush = nextKind;
        rem = remainingOf(kind, slots);
      }

      const count = Math.min(cap, rem);
      slots.push({ kind, count, row: hit.row, col: hit.col });
      if (rem - count <= 0) {
        const nextAvail = ['spear', 'arch', 'cav', 'siege'].find((k) => remainingOf(k, slots) > 0);
        if (nextAvail) activeBrush = nextAvail;
      }
      state[myKey()] = slots;
      selectedCell = { row: hit.row, col: hit.col };
      rebuildSquads(state.aSlots, state.dSlots, { side: editableSide, row: hit.row, col: hit.col });
      onSlotsChange(cloneSlots(slots), activeBrush);
      onSelectionChange(selectedCell, `已布阵 ${UNIT_NAME[kind]} ×${count}`);
    }

    function onPointerDown(ev) {
      if (!editable || anim || ev.button !== 0) return;
      const hit = hitTest(ev);
      if (!hit || hit.side !== editableSide) return;
      const s = slotAt(mySlots(), hit.row, hit.col);
      canvas.setPointerCapture?.(ev.pointerId);
      dragState = {
        pointerId: ev.pointerId,
        from: { row: hit.row, col: hit.col },
        hasSlot: !!s,
        sx: ev.clientX,
        sy: ev.clientY,
        active: false,
        point: null
      };
    }

    function onPointerMove(ev) {
      if (dragState && ev.pointerId === dragState.pointerId) {
        if (dragState.hasSlot && !dragState.active && Math.hypot(ev.clientX - dragState.sx, ev.clientY - dragState.sy) >= 7) {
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
      canvas.style.cursor = (hit && editable && hit.side === editableSide) ? (slot ? 'grab' : 'pointer') : 'default';
      if (editable && !anim && ev.pointerType === 'mouse') {
        onSelectionChange(selectedCell, hit ? tipForCell(hit.side, hit.row, hit.col, slot) : '');
      }
    }

    function onPointerUp(ev) {
      const hit = hitTest(ev);
      if (dragState && ev.pointerId === dragState.pointerId) {
        const wasDrag = dragState.active;
        const from = dragState.from;
        dragState = null;
        canvas.style.cursor = 'default';
        if (wasDrag) {
          if (hit && hit.side === editableSide && (hit.row !== from.row || hit.col !== from.col)) {
            applyMoveOrSwap(from, hit);
          } else {
            rebuildSquads(state.aSlots, state.dSlots);
          }
          return;
        }
      }
      if (!editable || anim) return;
      if (hit && hit.side === editableSide) handleCellTap(hit);
    }

    function onPointerLeave() { if (!dragState) hoverCell = null; }
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('pointercancel', () => { dragState = null; rebuildSquads(state.aSlots, state.dSlots); });

    /* ---------------- 视口取景：让斜向棋盘饱满居中 ---------------- */
    function resize() {
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return;
      viewW = r.width;
      viewH = r.height;
      renderer.setSize(viewW, viewH, false);
      const aspect = viewW / viewH;
      const focusBoard = editable;
      const facing = editable && editableSide === 'd' ? 1 : -1;
      CAM_OFFSET.set(facing * 26, editable ? 42 : (aspect < 1 ? 36 : 23), 0);
      const sides = editable ? [editableSide] : ['a', 'd'];
      const cells = sides.flatMap((side) => {
        const last = gridRows(side, battleMode) - 1;
        return [0, last].flatMap((row) => [0, COLS - 1].map((col) => cellPos(side, row, col)));
      });
      const centerX = (Math.min(...cells.map((p) => p.x)) + Math.max(...cells.map((p) => p.x))) / 2;
      camTarget.set(centerX, 0.52, 0);
      cam.position.copy(camTarget).add(CAM_OFFSET);
      cam.lookAt(camTarget);
      cam.updateMatrixWorld();
      const right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const offsets = cells.flatMap((p) => [-0.5, 0.5].flatMap((dx) => [-0.5, 0.5].flatMap((dz) =>
        [0, 1.15].map((height) => new T.Vector3(p.x + dx * CELL_X, p.y + height, p.z + dz * CELL_Z).sub(camTarget)))));
      const spanX = Math.max(...offsets.map((p) => Math.abs(p.dot(right))));
      const spanY = Math.max(...offsets.map((p) => Math.abs(p.dot(up))));
      const halfH = Math.max(spanY + 0.58, (spanX + (focusBoard ? 0.46 : 0.62)) / aspect);
      const halfW = halfH * aspect;
      cam.left = -halfW;
      cam.right = halfW;
      cam.top = halfH;
      cam.bottom = -halfH;
      cam.updateProjectionMatrix();
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(wrap); else root.addEventListener('resize', resize);

    const projectiles = [];
    const arrowOrigin = new T.Vector3();
    let aftermath = null;

    function clearProjectiles() {
      projectiles.forEach((p) => arena?.remove(p.mesh));
      projectiles.length = 0;
    }

    function spawnRoundProjectiles() {
      clearProjectiles();
      for (const q of squads) {
        const action = q.action;
        if (!action || q.slot.kind !== 'arch') continue;
        const { row, col, count } = q.slot;
        for (let k = 0; k < figureCount('arch', count); k++) {
          const arrow = new T.Mesh(GEO.arrow, solid(0xc1ab7e));
          arrow.name = 'battle-arrow';
          arrow.visible = false;
          arena.add(arrow);
          const delay = action.start + action.duration * RELEASE_TIME + k * FIGURE_INTERVAL.arch;
          const span = action.duration * (HIT_TIME - RELEASE_TIME);
          const src = marchPose(q.march, delay).point;
          const dst = aimPoint(action, delay + span);
          projectiles.push({
            mesh: arrow,
            owner: q,
            bowIndex: k,
            src: { x: src.x, y: src.y + 0.58, z: src.z + (seeded(k * 3 + col) - 0.5) * 0.68 },
            dst: { x: dst.x, y: dst.y + 0.35, z: dst.z + (seeded(k * 7 + row) - 0.5) * 0.62 },
            arc: (action.target ? 1.04 : 1.75) + (k % 3) * 0.08,
            delay, span
          });
        }
      }
    }

    /* ---------------- 主渲染循环 ---------------- */
    const proj = new T.Vector3();
    function toScreen(v) {
      proj.copy(v).project(cam);
      return { x: (proj.x + 1) / 2 * viewW, y: (1 - proj.y) / 2 * viewH };
    }
    function place(el, v, dy = 0) {
      const s = toScreen(v);
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${(s.y + dy).toFixed(1)}px) translate(-50%, -50%)`;
      return s;
    }

    function paintTiles(tSec) {
      const pulse = 0.04 * Math.sin(tSec * 3.8);
      for (const grp of tiles) {
        const u = grp.userData;
        const mine = editable && u.side === editableSide && !anim;
        const isSel = !!(selectedCell && mine && selectedCell.row === u.row && selectedCell.col === u.col);
        const isHov = !!(hoverCell && hoverCell.side === u.side && hoverCell.row === u.row && hoverCell.col === u.col);

        if (isSel) {
          u.fillMat.color.setHex(0xf5c84c);
          u.fillMat.opacity = 0.44 + pulse;
          u.lineMat.color.setHex(0xfff4c2);
          grp.position.y = u.baseY + 0.024;
        } else if (isHov && mine) {
          u.fillMat.color.setHex(0x36d69c);
          u.fillMat.opacity = 0.40 + pulse;
          u.lineMat.color.setHex(0xb3ffe2);
          grp.position.y = u.baseY + 0.018;
        } else {
          u.fillMat.color.setHex(0xffe7a8);
          u.fillMat.opacity = 0.14;
          u.lineMat.color.setHex(0xf5d47a);
          grp.position.y = u.baseY;
        }
      }
    }

    function updateEnvAnims(tSec, captured) {
      for (const ea of envAnims) {
        const n = ea.nodes;
        if (ea.type === 'banner' && n) {
          if (ea.side === 'd' && ea.obj.userData.captured !== captured) {
            ea.obj.userData.captured = captured;
            const color = SIDE_HEX[captured ? 'a' : 'd'];
            for (const material of ea.obj.userData.ownedMats) {
              material.color.setHex(color);
              material.emissive.copy(material.color).multiplyScalar(0.10);
            }
          }
          for (let f = 0; f < 3; f++) {
            const fn = n['flag_wave_' + f];
            if (fn) fn.rotation.y = Math.sin(tSec * 4.8 + ea.phase - f * 0.85) * (0.15 + f * 0.08);
          }
          if (n.guard_weapon_0) n.guard_weapon_0.rotation.x = -0.14 + Math.sin(tSec * 2.8 + ea.phase) * 0.18;
        } else if (ea.type === 'brazier' && n) {
          if (n.flame_core) {
            n.flame_core.scale.set(
              1 + Math.sin(tSec * 11 + ea.phase) * 0.11,
              1 + Math.sin(tSec * 15 + ea.phase) * 0.18,
              1 + Math.cos(tSec * 12 + ea.phase) * 0.11
            );
            n.flame_core.rotation.y = tSec * 1.4 + ea.phase;
          }
        } else if (ea.type === 'boat' && n) {
          const bob = Math.sin(tSec * 2.2) * 0.05;
          const rowAng = Math.sin(tSec * 2.9) * 0.34;
          const rowDip = Math.cos(tSec * 2.9) * 0.15;
          if (ea.obj) ea.obj.position.x = ea.baseX + Math.sin(tSec * 0.22) * 2.8;
          if (n.boat_hull && n.boat_hull.userData._bp) {
            n.boat_hull.position.y = n.boat_hull.userData._bp.y + bob;
            n.boat_hull.rotation.z = Math.sin(tSec * 1.65) * 0.05;
          }
          if (n.oar_l && n.oar_l.userData._bp) {
            n.oar_l.position.y = n.oar_l.userData._bp.y + bob;
            n.oar_l.rotation.y = rowAng;
            n.oar_l.rotation.z = rowDip;
          }
          if (n.oar_r && n.oar_r.userData._bp) {
            n.oar_r.position.y = n.oar_r.userData._bp.y + bob;
            n.oar_r.rotation.y = -rowAng;
            n.oar_r.rotation.z = -rowDip;
          }
        }
      }
    }

    function animatePbrUnitNodes(q, tSec, roundTime, pose) {
      const nodes = q.group.userData.nodes;
      if (!q.group.userData.isPbr || !nodes) return;
      const kind = q.slot.kind;
      const action = anim ? q.action : null;
      const phaseSeed = q.slot.row * 1.3 + q.slot.col * 0.9;
      const pace = (q.walkDistance || 0) * 12 + phaseSeed;

      if (nodes.squad_flag) {
        nodes.squad_flag.rotation.y = Math.sin(tSec * 4.6 + phaseSeed) * 0.18;
      }

      if (kind === 'spear') {
        for (let i = 0; i < 6; i++) {
          const sp = nodes['weapon_spear_' + i];
          const sol = nodes['soldier_' + i];
          const base = sol?.userData._bp || sp?.userData._bp;
          if (!base) continue;
          const walk = figureWalk(q, pose, kind, i, base);
          const progress = actionProgress(action, roundTime, i);
          const weightShift = ease((progress - 0.34) / 0.26) * (1 - ease((progress - 0.64) / 0.29));
          const thrust = strikeAt(progress) * 0.62 + weightShift * 0.18 - windUpAt(progress) * 0.25;
          const recoil = figureImpact(q, i, roundTime);
          if (sp && sp.userData._bp) {
            sp.position.x = sp.userData._bp.x + walk.side;
            sp.position.y = sp.userData._bp.y + walk.lift - recoil * 0.15;
            sp.position.z = sp.userData._bp.z + walk.stride + thrust - recoil * 0.16;
            sp.rotation.x = sp.userData._br.x + thrust * 0.20 + walk.lean * 0.09 - recoil * 0.26;
            sp.rotation.y = sp.userData._br.y + walk.turn;
          }
          if (sol && sol.userData._bp) {
            sol.position.x = sol.userData._bp.x + walk.side;
            sol.position.y = sol.userData._bp.y + walk.lift - recoil * 0.22;
            sol.position.z = sol.userData._bp.z + walk.stride + thrust * 0.33 - recoil * 0.16;
            sol.rotation.x = sol.userData._br.x + thrust * 0.17 + walk.lean * 0.07 - recoil * 0.32;
            sol.rotation.y = sol.userData._br.y + walk.turn;
            sol.rotation.z = sol.userData._br.z + walk.lean * 0.047 + recoil;
          }
        }
      } else if (kind === 'cav') {
        for (let c = 0; c < 2; c++) {
          const cu = nodes['cav_unit_' + c];
          const ln = nodes['weapon_lance_' + c];
          const base = cu?.userData._bp || ln?.userData._bp;
          if (!base) continue;
          const walk = figureWalk(q, pose, kind, c, base);
          const progress = actionProgress(action, roundTime, c);
          const settle = ease((progress - 0.29) / 0.20) * (1 - ease((progress - 0.63) / 0.24));
          const lunge = strikeAt(progress) * 0.58 + settle * 0.20 - windUpAt(progress) * 0.18;
          const recoil = figureImpact(q, c, roundTime);
          const pitch = walk.lean * 0.12 + settle * 0.064 - recoil * 0.20;
          const lift = walk.lift + settle * 0.08;
          if (cu && cu.userData._bp) {
            cu.position.x = cu.userData._bp.x + walk.side;
            cu.position.y = cu.userData._bp.y + lift;
            cu.position.z = cu.userData._bp.z + walk.stride + lunge * 0.26 - recoil * 0.12;
            cu.rotation.x = cu.userData._br.x + pitch;
            cu.rotation.y = cu.userData._br.y + walk.turn;
            cu.rotation.z = cu.userData._br.z + recoil * 0.65;
          }
          if (ln && ln.userData._bp) {
            ln.position.x = ln.userData._bp.x + walk.side;
            ln.position.y = ln.userData._bp.y + lift;
            ln.position.z = ln.userData._bp.z + walk.stride + lunge - recoil * 0.12;
            ln.rotation.x = ln.userData._br.x + pitch * 0.75 + lunge * 0.14;
            ln.rotation.y = ln.userData._br.y + walk.turn;
          }
        }
      } else if (kind === 'arch') {
        for (let a = 0; a < 6; a++) {
          const bw = nodes['weapon_bow_' + a];
          const archer = nodes['archer_' + a];
          const base = archer?.userData._bp || bw?.userData._bp;
          if (!base) continue;
          const walk = figureWalk(q, pose, kind, a, base);
          const progress = actionProgress(action, roundTime, a);
          const bow = action ? progress < RELEASE_TIME ? ease(progress / RELEASE_TIME)
            : 1 - ease((progress - RELEASE_TIME) / 0.16)
            : 0.10 + 0.05 * Math.sin(tSec * 2.1 + phaseSeed + a * 0.7);
          const release = Math.sin(Math.PI * clamp01((progress - RELEASE_TIME) / 0.23));
          const recoil = figureImpact(q, a, roundTime);
          if (bw && bw.userData._bp) {
            bw.position.x = bw.userData._bp.x + walk.side;
            bw.position.y = bw.userData._bp.y + walk.lift + bow * 0.12 - recoil * 0.14;
            bw.rotation.x = bw.userData._br.x - 0.42 * bow + walk.lean * 0.095 - release * 0.07;
            bw.rotation.y = bw.userData._br.y + walk.turn;
            bw.position.z = bw.userData._bp.z + walk.stride - 0.16 * bow + release * 0.07 - recoil * 0.12;
          }
          if (archer && archer.userData._bp) {
            archer.position.x = archer.userData._bp.x + walk.side;
            archer.position.y = archer.userData._bp.y + walk.lift - recoil * 0.22;
            archer.position.z = archer.userData._bp.z + walk.stride - bow * 0.05 + release * 0.022 - recoil * 0.12;
            archer.rotation.x = archer.userData._br.x + walk.lean * 0.09 - bow * 0.052 - recoil * 0.25;
            archer.rotation.y = archer.userData._br.y + walk.turn;
            archer.rotation.z = archer.userData._br.z + recoil;
          }
        }
      } else if (kind === 'siege') {
        const progress = actionProgress(action, roundTime);
        const swing = action?.point ? ramSwing(progress) : 0;
        if (nodes.ram_log && nodes.ram_log.userData._bp) {
          nodes.ram_log.position.z = nodes.ram_log.userData._bp.z + swing;
          nodes.ram_log.rotation.x = nodes.ram_log.userData._br.x - swing * 0.07;
        }
        if (nodes.crew?.userData._bp) {
          const push = pose.moving ? Math.sin(pace) : action?.point ? swing * 1.5 : strikeAt(progress);
          nodes.crew.position.y = nodes.crew.userData._bp.y + Math.abs(push) * 0.07;
          nodes.crew.position.z = nodes.crew.userData._bp.z + push * 0.10;
          nodes.crew.rotation.x = nodes.crew.userData._br.x + Math.abs(push) * 0.10;
        }
        for (let wh = 0; wh < 4; wh++) {
          const wn = nodes['wheel_' + wh];
          if (wn) wn.rotation.x = wn.userData._br.x + (q.walkDistance || 0) * 6.4;
        }
      }
    }

    function frame(now) {
      if (destroyed) return;
      rafId = requestAnimationFrame(frame);
      const delta = Math.max(0, now - realTime) * playbackRate;
      realTime = now;
      if (document.hidden || !initialUnitsReady || (!playbackRate && !firstFramePending)) return;
      sceneTime += delta;
      const ts = sceneTime;
      const tSec = ts * 0.001;

      const roundTime = anim ? ts - anim.start : 0;
      if (anim?.onProgress) {
        const phase = roundTime < 0 ? '列阵' : roundTime < anim.firstAction ? '前进' : '交战';
        anim.onProgress(clamp01(roundTime / anim.duration), phase);
      }
      const outroTime = aftermath ? ts - aftermath.start : 0;
      const occupationTime = aftermath?.occupy ? outroTime - aftermath.advanceAt : -1;
      const captured = occupationTime >= 0 && occupationTime >= aftermath.occupationDuration;
      if (anim?.onImpact && roundTime >= anim.summaryAt) {
        const onImpact = anim.onImpact;
        anim.onImpact = null;
        onImpact();
      }

      if (waterMesh) {
        const pos = waterMesh.geometry.attributes.position;
        const base = waterMesh.userData.base;
        for (let i = 0; i < pos.count; i++) {
          pos.array[i * 3 + 1] = base[i * 3 + 1] + Math.sin(base[i * 3] * 0.7 + tSec * 2.2) * 0.038;
        }
        pos.needsUpdate = true;
      }
      updateEnvAnims(tSec, captured);

      const curWall = anim ? mix(anim.startWall, anim.wall, clamp01((roundTime - anim.wallAt) / 320)) : state.wall;
      const maxW = Math.max(1, state.maxWall || 1);
      const wallFrac = Math.max(0, Math.min(1, curWall / maxW));

      if (wallGroup) {
        const breached = curWall <= 0.5;
        if (gateModel && gateModel.visible === breached) {
          gateModel.visible = !breached;
          renderer.shadowMap.needsUpdate = true;
        }
        if (breachRubble) breachRubble.visible = breached;
        wallGroup.position.y = breached ? -0.14 : -(1 - wallFrac) * 0.08;
      }

      paintTiles(tSec);

      const visibleTags = [];
      for (const q of squads) {
        const march = anim ? q.march : q.departure || q.occupation;
        const motionTime = anim ? roundTime : q.departure ? outroTime : occupationTime;
        const pose = marchPose(march, motionTime);
        const leaving = q.departure ? clamp01(outroTime / Math.max(1, march.duration)) : 0;
        const away = q.side === 'a' ? -1 : 1;
        let { x, y, z } = pose.point || q.position;
        y += 0.02;
        let shown = q.slot.count, alive = 1;
        if (march && q.activeMarch !== march) {
          q.activeMarch = march;
          q.marchOffset = q.walkDistance || 0;
        }
        if (march) q.walkDistance = q.marchOffset + pose.distance;
        const isDragged = dragState?.active && q.side === editableSide &&
          q.slot.row === dragState.from.row && q.slot.col === dragState.from.col;

        if (isDragged && dragState.point) {
          q.group.position.set(dragState.point.x, 0.45, dragState.point.z);
        } else {
          let bounceScale = 1;
          if (q.bornAt && ts - q.bornAt < 260) {
            const bt = (ts - q.bornAt) / 260;
            y += Math.sin(bt * Math.PI) * 0.26;
            bounceScale = 0.86 + 0.14 * bt;
          }

          let targetYaw = pose.yaw;
          if (!anim && q.occupation) {
            q.group.rotation.z = 0;
            if (!pose.moving && motionTime >= march.duration) targetYaw = 0;
          }
          if (anim) {
            q.group.rotation.z = 0;
            if (!pose.moving && roundTime >= q.march.duration) {
              targetYaw = q.side === 'a' ? 0 : Math.PI;
              if (q.action) {
                const aim = aimPoint(q.action, roundTime);
                const dx = aim.x - x, dz = aim.z - z;
                const distance = Math.hypot(dx, dz);
                if (distance > 0.025) {
                  targetYaw = Math.atan2(-dz, dx);
                  if (q.slot.kind === 'spear' || q.slot.kind === 'cav') {
                    const progress = actionProgress(q.action, roundTime);
                    const strike = strikeAt(progress), windUp = windUpAt(progress);
                    const lunge = strike * Math.min(0.21, distance * 0.13) - windUp * 0.07;
                    x += dx / distance * lunge;
                    z += dz / distance * lunge;
                    q.group.rotation.z = -away * (strike * 0.1 - windUp * 0.06);
                  } else if (q.slot.kind === 'siege' && !q.group.userData.isPbr && q.action.point) {
                    x += dx / distance * ramSwing(actionProgress(q.action, roundTime)) * 0.31;
                    z += dz / distance * ramSwing(actionProgress(q.action, roundTime)) * 0.31;
                  }
                }
              }
            }

            if (q.struck && roundTime > q.damageAt) {
              const fade = clamp01((roundTime - q.damageAt) / 320);
              shown = q.slot.count + (q.next - q.slot.count) * fade;
              const recoil = Math.sin(fade * Math.PI) * (q.next < q.slot.count ? 1 : 0.55);
              x += away * recoil * 0.10;
              q.group.rotation.z -= away * recoil * 0.12;
              if (q.next === 0) {
                alive = 1 - fade;
                q.group.rotation.z += (q.side === 'a' ? 1 : -1) * 0.72 * fade;
              }
            }
          }
          if (targetYaw !== undefined) {
            const current = q.group.rotation.y;
            const angle = turnAngle(current, targetYaw);
            const step = delta * TURN_SPEED;
            q.group.rotation.y = current + Math.max(-step, Math.min(step, angle));
          }

          animatePbrUnitNodes(q, tSec, roundTime, pose);

          q.shown = shown;
          syncSquadFigureCount(q.group, shown);
          q.group.position.set(x, y - (1 - alive) * 0.25, z);
          q.group.scale.setScalar(bounceScale * (0.45 + 0.55 * Math.max(0, alive)));
        }

        q.group.visible = leaving < 1 && alive > 0.03 && shown >= 0.4;
        const key = q.slot.kind + ':' + q.slot.row + ':' + q.slot.col;
        const max = initialMax[q.side][key] || q.slot.count || GROUP_SIZE;
        const n = Math.max(0, Math.round(shown));
        if (q.lastTagCount !== n) {
          q.lastTagCount = n;
          q.tag.querySelector('span').textContent = n;
        }
        q.tag.querySelector('em').style.width = Math.max(0, Math.min(100, (n / max) * 100)) + '%';
        let labelVisible = q.group.visible && n > 0;
        const anchor = place(q.tag, q.group.position, 26);
        if (labelVisible && !editable && viewW < 560) {
          labelVisible = !visibleTags.some(({ x: tx, y: ty }) => Math.abs(anchor.x - tx) < 34 && Math.abs(anchor.y - ty) < 18);
          if (labelVisible) visibleTags.push(anchor);
        }
        q.tag.style.opacity = labelVisible ? String(Math.min(1, (1 - leaving) * 1.7)) : '0';
        q.tag.classList.toggle('is-sel', !!(selectedCell && q.side === editableSide && selectedCell.row === q.slot.row && selectedCell.col === q.slot.col));
      }

      for (const p of projectiles) {
        const u = anim ? (roundTime - p.delay) / p.span : 2;
        p.mesh.visible = u > 0 && u < 1;
        if (!p.mesh.visible) continue;
        if (!p.launched) {
          p.launched = true;
          const bow = p.owner.group.userData.nodes?.['weapon_bow_' + p.bowIndex];
          if (bow) {
            bow.localToWorld(arrowOrigin.set(0, 0.02, 0.30));
            p.src.x = arrowOrigin.x;
            p.src.y = arrowOrigin.y;
            p.src.z = arrowOrigin.z;
          }
        }
        const x = p.src.x + (p.dst.x - p.src.x) * u;
        const z = p.src.z + (p.dst.z - p.src.z) * u;
        const y = p.src.y + (p.dst.y - p.src.y) * u + Math.sin(Math.PI * u) * p.arc;
        p.mesh.position.set(x, y, z);
        const vx = p.dst.x - p.src.x;
        const vy = (p.dst.y - p.src.y) + Math.cos(Math.PI * u) * Math.PI * p.arc;
        const vz = p.dst.z - p.src.z;
        p.mesh.rotation.y = -Math.atan2(vz, vx);
        p.mesh.rotation.z = Math.atan2(vy, Math.hypot(vx, vz));
      }

      for (const label of staticLabels) {
        if (label.side === 'd' && label.captured !== captured) {
          label.captured = captured;
          label.el.classList.toggle('is-a', captured);
          label.el.classList.toggle('is-d', !captured);
          label.el.textContent = captured ? '占' : '守';
        }
        place(label.el, label.p, 0);
      }

      let onComplete;
      if (anim && roundTime >= anim.duration) {
        onComplete = anim.onComplete;
        state.aSlots = cloneSlots(anim.nextA);
        state.dSlots = cloneSlots(anim.nextD);
        state.wall = anim.wall;
        state.round = anim.roundIndex;
        rememberPositions();
        anim = null;
        clearProjectiles();
        syncCombatSquads(state.aSlots, state.dSlots);
      }
      if (aftermath?.onComplete) {
        const elapsed = clamp01(outroTime / aftermath.duration);
        const phase = captured ? '占领阵地' : occupationTime >= 0 ? '进驻阵地'
          : aftermath.side && outroTime < aftermath.retreatDuration ? '败方撤离' : aftermath.occupy ? '列阵' : '战斗结束';
        aftermath.onProgress?.(elapsed, phase);
        if (elapsed >= 1) {
          onComplete = aftermath.onComplete;
          aftermath.onComplete = null;
        }
      }

      renderer.render(scene, cam);
      if (firstFramePending) {
        firstFramePending = false;
        loading.remove();
        wrap.setAttribute('aria-busy', 'false');
        resolveFirstFrame();
      }
      onComplete?.();
    }

    function rememberPositions() {
      for (const q of squads) {
        if (q.destination) positions.set(slotKey(q.side, q.slot), q.destination);
      }
    }

    function recordInitial(slots, bag) {
      for (const s of (slots || [])) {
        const k = s.kind + ':' + s.row + ':' + s.col;
        if (!bag[k] || s.count > bag[k]) bag[k] = s.count;
      }
    }

    buildArena();
    let initialUnitsReady = false, firstFramePending = true, resolveFirstFrame;
    const firstFrame = new Promise(resolve => { resolveFirstFrame = resolve; });
    const unitsReady = preloadUnitGLBs().then(() => { initialUnitsReady = true; });
    resize();
    rafId = requestAnimationFrame(frame);

    return {
      whenUnitsReady: () => unitsReady,
      whenFirstFrame: () => firstFrame,
      setData(next) {
        aftermath = null;
        if (next.round === 0) positions.clear();
        else if (anim) rememberPositions();
        anim = null;
        clearProjectiles();
        const nextMode = next.battleMode ? (next.battleMode === 'siege' ? 'siege' : 'camp') : battleMode;
        const nextEditable = next.editable === undefined ? editable : Boolean(next.editable);
        const nextSide = next.editableSide ? (next.editableSide === 'd' ? 'd' : 'a') : editableSide;
        const reframe = nextMode !== battleMode || nextEditable !== editable || nextSide !== editableSide;
        battleMode = nextMode;
        editable = nextEditable;
        renderer.shadowMap.autoUpdate = editable;
        editableSide = nextSide;
        wrap.classList.toggle('is-replay', !editable);
        if (next.totalPool) totalPool = { ...totalPool, ...next.totalPool };
        if (next.activeBrush) activeBrush = next.activeBrush;
        if (reframe) {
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
      setBrush(kind) {
        if (kind) activeBrush = kind;
      },
      getBrush() {
        return activeBrush;
      },
      setPlaybackRate(rate) {
        playbackRate = rate;
        resetFrameClock();
      },
      showAftermath(side, { occupy = false, leadIn = 0, skip = false, onProgress, onComplete } = {}) {
        const siege = battleMode === 'siege';
        let retreatDuration = 0, occupationDuration = 0;
        for (const q of squads) {
          if (q.side === side) {
            const origin = q.position;
            const x = origin.x + (side === 'a' ? -6.5 : 6.5);
            const throughGate = siege && (origin.x < WALL_X) !== (x < WALL_X);
            const end = { x, y: throughGate ? (side === 'a' ? 0 : COURTYARD_Y) : origin.y, z: origin.z };
            q.departure = planMarch(origin, end, q.slot.kind, { throughGate, passageZ: (q.slot.col - 2) * 0.15 });
            retreatDuration = Math.max(retreatDuration, q.departure.duration);
            continue;
          }
          if (!occupy || q.side !== 'a') continue;
          const end = {
            x: (siege ? WALL_X + 4.7 : 6.5) - q.slot.row * 1.17,
            y: siege ? COURTYARD_Y : 0,
            z: q.base.z * 0.83
          };
          const throughGate = siege && q.position.x < WALL_X;
          const delay = throughGate ? q.slot.row * 140 + Math.abs(q.slot.col - 2) * 85 : q.slot.row * 65;
          q.occupation = planMarch(q.position, end, q.slot.kind, { throughGate, passageZ: (q.slot.col - 2) * 0.15, delay });
          occupationDuration = Math.max(occupationDuration, q.occupation.duration);
        }
        const advanceAt = Math.max(leadIn, retreatDuration);
        const duration = advanceAt + (occupy ? occupationDuration + 620 : 480);
        aftermath = {
          side, occupy, advanceAt, retreatDuration, occupationDuration, duration,
          start: sceneTime - (skip ? duration : 0), onProgress, onComplete
        };
      },
      animateRound(round) {
        if (anim) {
          rememberPositions();
          state.wall = anim.wall;
        }
        const prevA = cloneSlots(round.prevA), prevD = cloneSlots(round.prevD);
        const wallBefore = state.wall;
        anim = {
          start: sceneTime + (round.leadIn || 0),
          onImpact: round.onImpact,
          onComplete: round.onComplete,
          onProgress: round.onProgress,
          roundIndex: round.roundIndex,
          startWall: wallBefore,
          wall: round.wall,
          nextA: cloneSlots(round.nextA),
          nextD: cloneSlots(round.nextD),
          exchange: round.exchange || 1450
        };
        if (round.maxWall) state.maxWall = round.maxWall;
        selectedCell = null;
        syncCombatSquads(prevA, prevD);
        const outerGuard = prevD.some((slot) => slot.row === 0);
        const nearWall = battleMode === 'siege' && wallBefore > 0 && !outerGuard;
        const firing = new Map();
        const contacts = new Map((round.contacts || []).map(([side, row, col, targetRow, targetCol, flankCol]) =>
          [slotKey(side, { row, col }), { row: targetRow, col: targetCol, flankCol }]));
        for (const [side, row, col, targetRow, targetCol] of round.shots || []) {
          const key = slotKey(side, { row, col });
          const shooter = slotAt(side === 'a' ? prevA : prevD, row, col);
          if (shooter?.kind === 'arch') {
            firing.set(key, { row: targetRow, col: targetCol });
          } else if (shooter?.kind === 'siege' && !contacts.has(key)) {
            // Older reports recorded distant ram shots. Reuse the result and
            // keep the replay motion on the near side of an intact wall.
            const intact = battleMode === 'siege' && wallBefore > 0;
            if (intact && side === 'a' && targetRow !== 0) contacts.set(key, { row: -1, col });
            else if (!intact || side === 'a' || row === 0) contacts.set(key, { row: targetRow, col: targetCol });
          }
        }
        const ranks = new Map((round.ranks || []).map(([side, row, col, line]) => [slotKey(side, { row, col }), line]));
        const front = { a: GRID.rows, d: GRID.rows };
        const ramsAtWall = new Map();
        for (const q of squads) {
          q.line = ranks.get(slotKey(q.side, q.slot)) ?? q.slot.row;
          front[q.side] = Math.min(front[q.side], q.line);
          if (battleMode !== 'siege' || wallBefore <= 0 || q.side !== 'a' || q.slot.kind !== 'siege') continue;
          const key = slotKey(q.side, q.slot);
          if (contacts.get(key)?.row !== -1 && !(nearWall && !round.shots && !round.contacts)) continue;
          const lead = ramsAtWall.get(q.slot.col);
          if (!lead || lead.line > q.line) ramsAtWall.set(q.slot.col, q);
        }
        for (const q of squads) {
          q.flankPath = [];
          q.destination = nextCombatPosition(q, q.line - front[q.side], wallBefore, outerGuard);
          const key = slotKey(q.side, q.slot);
          if (ramsAtWall.get(q.slot.col) === q) {
            q.destination.x = WALL_X - 1.23;
            contacts.set(key, { row: -1, col: q.slot.col });
          } else if (q.slot.kind === 'siege' && contacts.get(key)?.row === -1) {
            contacts.delete(key);
          }
        }
        planContacts(contacts, wallBefore);
        for (const q of squads) {
          const throughGate = battleMode === 'siege' && wallBefore <= 0 &&
            (q.position.x < WALL_X) !== (q.destination.x < WALL_X);
          q.march = planMarch(q.position, q.destination, q.slot.kind, {
            throughGate, passageZ: (q.slot.col - 2) * 0.15, via: q.flankPath,
            delay: throughGate ? Math.abs(q.slot.col - 2) * 70 : 0
          });
          const nxt = slotAt(q.side === 'a' ? anim.nextA : anim.nextD, q.slot.row, q.slot.col);
          q.next = nxt ? nxt.count : 0;
        }
        planRoundActions(round, firing, contacts, nearWall);
        spawnRoundProjectiles();
      },
      selectCell(cell) { selectedCell = cell; },
      getSelected() { return selectedCell; },
      dispose() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        ro?.disconnect();
        document.removeEventListener?.('visibilitychange', resetFrameClock);
        clearProjectiles();
        clearSquads();
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointerleave', onPointerLeave);
        releaseArena();
        matCache.forEach((m) => m.dispose());
        groundTextures.forEach((texture) => texture.dispose());
        groundMaterials.forEach((material) => material.dispose());
        Object.values(GEO).forEach((g) => g.dispose());
        renderer.dispose();
        wrap.remove();
      }
    };
  }

  root.WarField = { create, GROUP_SIZE };
})(typeof window === 'undefined' ? globalThis : window);
