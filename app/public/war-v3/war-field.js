/* 荆紫关 V3 · 立体战场、布阵与战报回放 */
(function (root) {
  'use strict';

  const { GRID, SQUAD_SIZE: GROUP_SIZE, UNITS, gridRows, groupCapacity } = root.WAR_BATTLE;
  const COLS = GRID.cols;
  const RELEASE_TIME = 0.36;
  const HIT_TIME = 0.62;
  const RETREAT_TIME = 1150;
  const UNIT_SHORT = { spear: '枪', cav: '骑', arch: '弓', siege: '车' };
  const UNIT_NAME = { spear: '枪兵', cav: '骑兵', arch: '弓兵', siege: '攻城车' };
  const ROW_LABEL_ATK = ['前锋', '中军', '后阵', '预备'];
  const ROW_LABEL_DEF_CAMP = ['前锋', '中军', '后阵', '预备'];
  const ROW_LABEL_DEF_SIEGE = ['城外', '城内前排', '城内后阵'];
  const COL_LABEL = ['左翼', '左中', '中路', '右中', '右翼'];
  const SIDE_HEX = { a: 0x2b6cb0, d: 0xc83e2b };
  const EVENT_META = {
    crit: { text: '暴击', color: '#d97706' },
    flank: { text: '突袭', color: '#e11d48' },
    brace: { text: '格挡', color: '#2563eb' },
    volley: { text: '齐射', color: '#059669' },
    rally: { text: '振奋', color: '#b45309' },
    siege_break: { text: '破城', color: '#dc2626' }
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
  function tintHex(hex, k) {
    const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * k)));
    const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * k)));
    const b = Math.min(255, Math.max(0, Math.round((hex & 255) * k)));
    return (r << 16) | (g << 8) | b;
  }

  // 全局缓存 PBR 战场环境模型，切模式或重开战场零重复请求
  const glbCache = new Map();
  function loadCachedGLB(THREE, file) {
    if (!root.JZG_GLB) return Promise.reject(new Error('no loader'));
    if (!glbCache.has(file)) {
      glbCache.set(file, root.JZG_GLB.loadGLB(THREE, file).then((r) => r.group).catch((err) => {
        glbCache.delete(file);
        throw err;
      }));
    }
    return glbCache.get(file);
  }

  function create(container, opts = {}) {
    const T = root.THREE;

    const wrap = document.createElement('div');
    wrap.className = 'wf-wrap';
    wrap.classList.toggle('is-replay', !opts.editable);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', '荆紫关斜向立体战场');
    const overlay = document.createElement('div');
    overlay.className = 'wf-overlay';
    wrap.append(canvas, overlay);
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

    /* ---------------- WebGL 渲染器 / 斜向等轴正交相机 / 暖阳天光 ---------------- */
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    if (T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;

    const scene = new T.Scene();
    scene.fog = new T.Fog(0xdce6d5, 36, 86);
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 220);

    const camTarget = new T.Vector3();
    const CAM_OFFSET = new T.Vector3();

    scene.add(new T.HemisphereLight(0xfff8e6, 0x8f8868, 1.12));
    const sun = new T.DirectionalLight(0xfff1d4, 1.52);
    sun.position.set(-14, 26, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 2, far: 68 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    /* ---------------- 共享几何与材质 ---------------- */
    const GEO = {
      box: new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      cyl: new T.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0),
      cone: new T.ConeGeometry(1, 1, 7).translate(0, 0.5, 0),
      pyramid: new T.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0),
      surface: new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      sphere: new T.SphereGeometry(0.5, 8, 6),
      ring: new T.RingGeometry(0.35, 0.5, 24).rotateX(-Math.PI / 2)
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
      for (let i = 0; i < 1100; i++) {
        ctx.fillStyle = i % 3 ? light : dark;
        ctx.globalAlpha = 0.18 + seeded(i + 1599) * 0.26;
        ctx.fillRect(seeded(i * 2) * 256, seeded(i * 3 + 1700) * 256, 1 + seeded(i * 5) * 3, 1 + seeded(i * 7) * 2);
      }
      const texture = new T.CanvasTexture(source);
      texture.colorSpace = T.SRGBColorSpace;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.repeat.set(2, 2);
      groundTextures.push(texture);
      const material = new T.MeshLambertMaterial({ map: texture });
      groundMaterials.push(material);
      return material;
    }

    const turf = groundMaterial('#aeb984', '#c2cb97', '#8f9b6d');
    const earth = groundMaterial('#ccbb95', '#decba1', '#ac946b');
    const stone = groundMaterial('#a39881', '#d2c7af', '#bfb39c', true);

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
      if (!matCache.has(hex)) matCache.set(hex, new T.MeshLambertMaterial({ color: hex, flatShading: true }));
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
    const CELL_X = 1.62;
    const CELL_Z = 1.52;
    const WALL_X = 1.10 + CELL_X; // 攻城模式下石城墙与重檐城门楼所在轴线（介于守方 row 0 城外 与 row 1/2 城内 之间）
    const COURTYARD_Y = 0.14;

    function cellPos(side, row, col) {
      const z = (col - 2) * CELL_Z;
      if (battleMode === 'siege') {
        if (side === 'a') {
          return { x: -(1.95 + row * CELL_X), y: 0, z };
        }
        // 守方：row 0 在城门外迎敌，row 1 / row 2 在城墙内侧城内台地自由布阵
        if (row === 0) return { x: 1.05, y: 0, z };
        return { x: WALL_X + row * CELL_X, y: COURTYARD_Y, z };
      }
      // 营地野战：两军直接在开阔谷地面对面对垒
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

    /* ---------------- 8 人编制 3D 士兵方阵生成器（按实际人数 1~8 动态显隐士兵） ---------------- */
    function makeSpearSoldier(hex) {
      const g = new T.Group();
      const dark = tintHex(hex, 0.72);
      prim(g, 'box', 0, 0, 0, 0.13, 0.18, 0.11, 0x3b3f46);       // 战靴腿甲
      prim(g, 'box', 0, 0.17, 0, 0.17, 0.21, 0.13, hex);         // 战袍胸甲
      prim(g, 'box', 0, 0.33, 0, 0.21, 0.06, 0.14, 0x737b84);    // 铁肩甲
      prim(g, 'box', 0, 0.39, 0, 0.11, 0.11, 0.11, 0xe8c39e);    // 面部
      prim(g, 'cone', 0, 0.49, 0, 0.085, 0.08, 0.085, 0x565e68); // 兜鍪铁盔
      prim(g, 'cone', 0, 0.56, 0, 0.025, 0.05, 0.025, 0xd63b2f); // 红缨顶
      // 镶铜圆盾
      prim(g, 'box', 0.06, 0.16, -0.09, 0.04, 0.21, 0.19, dark, 0.25);
      prim(g, 'box', 0.08, 0.22, -0.09, 0.02, 0.07, 0.07, 0xd9a944, 0.25);
      // 斜挺红缨长枪
      const spear = new T.Group();
      spear.position.set(0.05, 0.24, 0.09);
      spear.rotation.z = -0.48;
      prim(spear, 'cyl', 0, -0.14, 0, 0.014, 0.78, 0.014, 0xb68b58);
      prim(spear, 'cone', 0, 0.56, 0, 0.028, 0.06, 0.028, 0xd63b2f);
      prim(spear, 'cone', 0, 0.61, 0, 0.022, 0.11, 0.022, 0xcbd5e1);
      g.add(spear);
      g.userData.weapon = spear;
      return g;
    }

    function makeArcherSoldier(hex) {
      const g = new T.Group();
      prim(g, 'box', 0, 0, 0, 0.12, 0.17, 0.10, 0x5c4028);       // 绑腿
      prim(g, 'box', 0, 0.16, 0, 0.16, 0.20, 0.12, hex);         // 皮甲战衣
      prim(g, 'box', 0, 0.36, 0, 0.11, 0.11, 0.11, 0xe8c39e);
      prim(g, 'cone', 0, 0.45, 0, 0.13, 0.065, 0.13, 0xc79d63);  // 竹编斗笠
      // 背后箭壶
      const quiver = prim(g, 'box', -0.07, 0.20, -0.05, 0.05, 0.18, 0.05, 0x5c3c26);
      quiver.rotation.z = 0.22;
      // 弯弓搭箭
      const bow = new T.Group();
      bow.position.set(0.11, 0.26, 0.04);
      const u1 = prim(bow, 'box', 0, 0.02, 0, 0.022, 0.16, 0.022, 0x9c6b3b);
      u1.rotation.z = -0.28;
      const u2 = prim(bow, 'box', 0, -0.12, 0, 0.022, 0.16, 0.022, 0x9c6b3b);
      u2.rotation.z = 0.28;
      prim(bow, 'box', 0.04, -0.01, 0, 0.22, 0.014, 0.014, 0xdbe4ee);
      g.add(bow);
      g.userData.weapon = bow;
      return g;
    }

    function makeCavalryRider(hex, idx) {
      const g = new T.Group();
      const horseCol = idx % 2 === 0 ? 0x7c4d2b : 0x5a3a24;
      // 战马躯干与四蹄
      prim(g, 'box', 0, 0.18, 0, 0.38, 0.16, 0.16, horseCol);
      prim(g, 'box', 0.18, 0.20, 0, 0.07, 0.13, 0.17, 0x6c757d); // 马胸铁甲
      [[-0.13, -0.05], [0.13, -0.05], [-0.13, 0.05], [0.13, 0.05]].forEach(([lx, lz]) => {
        prim(g, 'box', lx, 0, lz, 0.045, 0.19, 0.045, tintHex(horseCol, 0.8));
      });
      const neck = prim(g, 'box', 0.16, 0.28, 0, 0.09, 0.18, 0.09, horseCol);
      neck.rotation.z = -0.38;
      prim(g, 'box', 0.24, 0.37, 0, 0.13, 0.08, 0.08, tintHex(horseCol, 0.92));
      // 鞍鞯与骑兵
      prim(g, 'box', -0.01, 0.33, 0, 0.18, 0.05, 0.19, hex);
      prim(g, 'box', -0.02, 0.37, 0, 0.13, 0.17, 0.11, hex);
      prim(g, 'box', -0.02, 0.54, 0, 0.095, 0.095, 0.095, 0xe8c39e);
      prim(g, 'cone', -0.02, 0.62, 0, 0.075, 0.07, 0.075, 0x565e68);
      // 骑枪
      const lance = new T.Group();
      lance.position.set(0.05, 0.44, 0.09);
      lance.rotation.z = -0.95;
      prim(lance, 'cyl', 0, -0.1, 0, 0.013, 0.72, 0.013, 0xc2955d);
      prim(lance, 'cone', 0, 0.55, 0, 0.026, 0.06, 0.026, 0xd63b2f);
      prim(lance, 'cone', 0, 0.60, 0, 0.02, 0.10, 0.02, 0xe2e8f0);
      g.add(lance);
      g.userData.weapon = lance;
      return g;
    }

    function makeSiegeEngine(hex) {
      const g = new T.Group();
      // 重型四轮木构投石攻城车（呼应草图攻城器械造型）
      prim(g, 'box', 0, 0.13, 0, 0.92, 0.10, 0.66, 0x6b472a);
      [[-0.32, -0.35], [0.32, -0.35], [-0.32, 0.35], [0.32, 0.35]].forEach(([wx, wz]) => {
        const wheel = prim(g, 'cyl', wx, 0.15, wz, 0.15, 0.06, 0.15, 0x4b331f);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.15, wz - 0.03);
      });
      // A字支架与横轴
      [[-0.18, -0.24], [-0.18, 0.24]].forEach(([, wz]) => {
        const p1 = prim(g, 'box', -0.16, 0.22, wz, 0.07, 0.46, 0.07, 0x7c5433);
        p1.rotation.z = -0.28;
        const p2 = prim(g, 'box', 0.12, 0.22, wz, 0.07, 0.46, 0.07, 0x7c5433);
        p2.rotation.z = 0.28;
      });
      prim(g, 'box', -0.02, 0.58, 0, 0.08, 0.08, 0.58, 0x464d54);
      // 抛石长臂与配重箱
      const arm = new T.Group();
      arm.position.set(-0.02, 0.60, 0);
      arm.rotation.z = 0.42;
      prim(arm, 'box', -0.18, -0.03, 0, 0.78, 0.055, 0.055, 0x9c6e44);
      prim(arm, 'box', 0.20, -0.16, 0, 0.16, 0.16, 0.16, 0x4b5563);
      prim(arm, 'box', -0.54, 0.01, 0, 0.13, 0.06, 0.13, 0x5c3c26);
      const rock = prim(arm, 'box', -0.54, 0.06, 0, 0.10, 0.09, 0.10, 0x9ca3af);
      g.add(arm);
      g.userData.arm = arm;
      g.userData.rock = rock;
      // 阵营战旗点缀
      prim(g, 'cyl', -0.38, 0.22, -0.26, 0.014, 0.52, 0.014, 0x5c3c26);
      prim(g, 'box', -0.46, 0.56, -0.26, 0.16, 0.14, 0.015, hex);
      return g;
    }

    // 组建「一组 8 个」方阵（2排 × 4列，面朝 +X 方向，守方整体旋转 Math.PI）
    function createSquadGroup(side, kind, count) {
      const rootGrp = new T.Group();
      const hex = SIDE_HEX[side];
      const figures = [];

      if (kind === 'siege') {
        const eng = makeSiegeEngine(hex);
        rootGrp.add(eng);
        figures.push(eng);
        // 两侧随车工兵
        [-0.44, 0.44].forEach((fz) => {
          const crew = makeSpearSoldier(hex);
          crew.scale.setScalar(0.85);
          crew.position.set(-0.18, 0, fz);
          rootGrp.add(crew);
          figures.push(crew);
        });
      } else {
        // 标准 8 人方阵：前后 2 排 (rx = +0.26, -0.26) × 左右 4 列 (rz = -0.45, -0.15, +0.15, +0.45)
        const ranks = [0.27, -0.27];
        const files = [-0.45, -0.15, 0.15, 0.45];
        let idx = 0;
        for (let r = 0; r < 2; r++) {
          for (let f = 0; f < 4; f++) {
            const fig = kind === 'spear'
              ? makeSpearSoldier(hex)
              : kind === 'arch'
                ? makeArcherSoldier(hex)
                : makeCavalryRider(hex, idx);
            const jitterX = (seeded(idx * 3 + 1) - 0.5) * 0.04;
            const jitterZ = (seeded(idx * 5 + 2) - 0.5) * 0.04;
            fig.position.set(ranks[r] + jitterX, 0, files[f] + jitterZ);
            if (kind === 'cav') fig.scale.setScalar(0.88);
            fig.userData.restX = fig.position.x;
            fig.userData.weaponRest = fig.userData.weapon.rotation.z;
            rootGrp.add(fig);
            figures.push(fig);
            idx++;
          }
        }
      }

      rootGrp.rotation.y = side === 'a' ? 0 : Math.PI;
      rootGrp.userData.figures = figures;
      rootGrp.userData.kind = kind;
      syncSquadFigureCount(rootGrp, count);
      return rootGrp;
    }

    function syncSquadFigureCount(rootGrp, count) {
      const figs = rootGrp.userData.figures || [];
      if (rootGrp.userData.kind === 'siege') {
        figs.forEach((f, i) => { f.visible = count > 0 && (i === 0 || count >= i + 1); });
        return;
      }
      // 1~8 人按真实人数逐个显示；超过 8 人（合编加强组）则 8 人满编齐整列阵
      const visCount = Math.max(0, Math.min(GROUP_SIZE, Math.ceil(count)));
      figs.forEach((f, i) => { f.visible = i < visCount; });
    }

    /* ---------------- 地形环境：草坡、黄土古道、左翼山崖松林、右翼丹江碧水、营寨与城关 ---------------- */
    let arena = null, waterMesh = null, wallGroup = null, gateDoorL = null, gateDoorR = null, breachRubble = null;
    const tiles = [];
    const staticLabels = [];
    const flags = [];
    let pbrDecorGroup = null;
    let buildToken = 0;

    function addFlag(parent, x, y, z, hex, labelChar, height = 1.65) {
      prim(parent, 'cyl', x, y, z, 0.03, height, 0.03, 0x5c3c26);
      prim(parent, 'sphere', x, y + height + 0.03, z, 0.09, 0.09, 0.09, 0xd9a944);
      const cloth = prim(parent, 'box', x, y + height - 0.56, z + 0.22, 0.025, 0.48, 0.40, hex);
      flags.push({ mesh: cloth, baseZ: z + 0.22, phase: x * 0.7 + z * 1.1 });
      if (labelChar) {
        const badge = document.createElement('div');
        badge.className = 'wf-banner-char ' + (hex === SIDE_HEX.a ? 'is-a' : 'is-d');
        badge.textContent = labelChar;
        overlay.appendChild(badge);
        staticLabels.push({ el: badge, p: new T.Vector3(x, y + height - 0.34, z + 0.22) });
      }
    }

    function addWatchtower(parent, x, y, z, hex) {
      const g = new T.Group();
      g.position.set(x, y, z);
      [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]].forEach(([px, pz]) => {
        prim(g, 'cyl', px, 0, pz, 0.05, 1.35, 0.05, 0x6c482b);
      });
      prim(g, 'box', 0, 0.55, 0, 0.82, 0.06, 0.82, 0x8a5a3b);
      prim(g, 'box', 0, 1.28, 0, 0.96, 0.10, 0.96, 0x7c5132);
      prim(g, 'box', 0, 1.38, 0, 0.92, 0.22, 0.92, 0xeee3c8);
      prim(g, 'pyramid', 0, 1.60, 0, 0.84, 0.42, 0.84, 0x434d56);
      if (hex) prim(g, 'box', 0.48, 1.02, 0, 0.03, 0.32, 0.26, hex);
      parent.add(g);
    }

    function addWarTent(parent, x, y, z, hex, ry = 0) {
      const g = new T.Group();
      g.position.set(x, y, z);
      g.rotation.y = ry;
      prim(g, 'box', 0, 0, 0, 1.25, 0.48, 1.55, 0xf2ead6);
      prim(g, 'box', 0.63, 0, 0, 0.04, 0.36, 0.44, 0x2c221b); // 帐门
      prim(g, 'pyramid', 0, 0.48, 0, 1.02, 0.56, 1.26, hex);
      prim(g, 'box', 0, 1.0, 0, 0.14, 0.08, 0.62, 0xd9a944);
      parent.add(g);
    }

    function addStakes(parent, x, y, z, len, ry = 0) {
      const g = new T.Group();
      g.position.set(x, y, z);
      g.rotation.y = ry;
      const n = Math.max(3, Math.round(len / 0.28));
      for (let i = 0; i < n; i++) {
        const lz = -len / 2 + (i + 0.5) * (len / n);
        const s = prim(g, 'box', 0, 0, lz, 0.06, 0.52, 0.06, 0x7a5132);
        s.rotation.z = i % 2 === 0 ? 0.46 : -0.46;
      }
      prim(g, 'box', 0, 0.20, 0, 0.06, 0.06, len, 0x5c3c26);
      parent.add(g);
    }

    function addPine(parent, x, y, z, s = 1) {
      prim(parent, 'cyl', x, y, z, 0.08 * s, 0.45 * s, 0.08 * s, 0x6e4f35);
      prim(parent, 'cone', x, y + 0.34 * s, z, 0.52 * s, 0.72 * s, 0.52 * s, 0x4f7a4e);
      prim(parent, 'cone', x, y + 0.76 * s, z, 0.38 * s, 0.62 * s, 0.38 * s, 0x639158);
      prim(parent, 'cone', x, y + 1.12 * s, z, 0.24 * s, 0.46 * s, 0.24 * s, 0x76a464);
    }

    function addRockCluster(parent, x, y, z, s = 1) {
      prim(parent, 'box', x, y, z, 1.1 * s, 0.65 * s, 0.9 * s, 0x9fa095, 0.3);
      prim(parent, 'box', x - 0.4 * s, y, z + 0.35 * s, 0.75 * s, 0.45 * s, 0.65 * s, 0x8d8e83, 0.9);
      prim(parent, 'box', x + 0.35 * s, y + 0.3 * s, z - 0.2 * s, 0.6 * s, 0.5 * s, 0.55 * s, 0xadb0a4, -0.4);
    }

    // 阵位只显示浅色四角，保留土地与石板的纹理。
    function addGroundCell(parent, side, r, c) {
      const p = cellPos(side, r, c);
      const grp = new T.Group();
      grp.position.set(p.x, p.y + 0.015, p.z);

      const cw = CELL_X * 0.90;
      const cd = CELL_Z * 0.90;
      const fillMat = basic(0xffefc7, 0.12);
      const pad = new T.Mesh(GEO.box, fillMat);
      pad.scale.set(cw, 0.012, cd);
      pad.receiveShadow = true;
      grp.add(pad);

      const lineMat = basic(0xfff2d3, 0.83);
      const length = 0.28, thick = 0.035;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const alongX = new T.Mesh(GEO.box, lineMat);
          alongX.position.set(sx * (cw - length) / 2, 0.014, sz * cd / 2);
          alongX.scale.set(length, 0.008, thick);
          const alongZ = new T.Mesh(GEO.box, lineMat);
          alongZ.position.set(sx * cw / 2, 0.014, sz * (cd - length) / 2);
          alongZ.scale.set(thick, 0.008, length);
          grp.add(alongX, alongZ);
        }
      }

      grp.userData = { side, row: r, col: c, pad, fillMat, lineMat, baseY: p.y + 0.015 };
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
      if (arena) scene.remove(arena);
      for (const tile of tiles) {
        tile.userData.fillMat.dispose();
        tile.userData.lineMat.dispose();
      }
      if (waterMesh) {
        waterMesh.geometry.dispose();
        waterMesh.material.dispose();
        waterMesh = null;
      }
    }

    function buildArena() {
      const myToken = ++buildToken;
      releaseArena();
      staticLabels.forEach((l) => l.el.remove());
      staticLabels.length = 0;
      flags.length = 0;
      tiles.length = 0;

      arena = new T.Group();
      scene.add(arena);
      pbrDecorGroup = new T.Group();
      arena.add(pbrDecorGroup);

      pave(arena, 0, 0, 0, 44, 40, turf);
      pave(arena, -4.55, 0.005, 0, 7.5, 7.95, earth);
      pave(arena, -0.85, 0.010, 0, 10.2, 2.25, earth, -0.07);
      if (battleMode === 'camp') {
        pave(arena, 4.55, 0.013, 0, 7.5, 7.95, earth);
      } else {
        pave(arena, 1.1, 0.013, 0, 2.35, 8.15, earth);
        const courtyardX = WALL_X + 3.37;
        prim(arena, 'box', courtyardX, -0.05, 0, 6.8, COURTYARD_Y + 0.05, 8.85, 0x98927e, 0, false);
        pave(arena, courtyardX, COURTYARD_Y + 0.002, 0, 6.8, 8.85, stone);
        for (const z of [-4.34, 4.34]) {
          prim(arena, 'box', courtyardX, COURTYARD_Y, z, 6.8, 0.075, 0.14, 0xdbcfb0);
        }
      }

      pave(arena, 0, 0.009, 5.28, 42, 1.55, earth, 0.014);
      const waterGeo = new T.PlaneGeometry(42, 8, 36, 8);
      waterGeo.rotateX(-Math.PI / 2);
      waterMesh = new T.Mesh(
        waterGeo,
        new T.MeshPhongMaterial({ color: 0x5ea9ad, shininess: 65, specular: 0xbbe5e3, flatShading: true })
      );
      waterMesh.position.set(0, 0.045, 9.6);
      waterMesh.userData.base = waterGeo.attributes.position.array.slice();
      arena.add(waterMesh);
      [-6.5, -3.2, 0.6, 3.8, 6.8].forEach((rx, i) => {
        addRockCluster(arena, rx, -0.08, 5.15 + (i % 2) * 0.35, 0.52 + (i % 3) * 0.14);
      });

      // 3. 左上背景：秦岭灰岩山崖、苍松与高地哨台（呼应参考图左上山石林木构图）
      prim(arena, 'box', -2.5, -0.05, -6.8, 16, 0.85, 3.6, 0x9aa87b, 0.08);
      addRockCluster(arena, -5.2, 0.2, -6.2, 1.55);
      addRockCluster(arena, -1.2, 0.1, -6.5, 1.25);
      addWatchtower(arena, -3.4, 0.75, -6.1, null);
      [[-7.2, -5.4], [-6.0, -4.9], [-4.2, -5.2], [-2.2, -5.4], [0.2, -5.6], [2.0, -5.5], [-7.8, -2.6], [-7.6, 2.4]].forEach(([px, pz], i) => {
        addPine(arena, px, 0, pz, 1.05 + (i % 3) * 0.22);
      });

      if (editable) {
        for (let r = 0; r < gridRows(editableSide, battleMode); r++) {
          for (let c = 0; c < COLS; c++) addGroundCell(arena, editableSide, r, c);
          const p = cellPos(editableSide, r, 0);
          const rows = editableSide === 'a' ? ROW_LABEL_ATK :
            battleMode === 'siege' ? ROW_LABEL_DEF_SIEGE : ROW_LABEL_DEF_CAMP;
          addZoneLabel(rows[r], p.x, p.y + 0.12, -4.13, 'is-' + editableSide);
        }
      }

      // 5. 左下近景：我方/攻方中军大营（蓝帐 + 望楼 + 拒马 +「攻」字帅旗）
      if (!editable || editableSide !== 'd') {
        addWarTent(arena, -8.8, 0, 1.95, SIDE_HEX.a, 0);
        addWatchtower(arena, -8.9, 0, -2.15, SIDE_HEX.a);
        addStakes(arena, -6.45, 0, 3.35, 1.4, Math.PI / 2);
        addFlag(arena, -6.15, 0, -3.95, SIDE_HEX.a, '攻');
        addFlag(arena, -6.15, 0, 3.95, SIDE_HEX.a, '攻');
        addFlag(arena, -1.25, 0, 4.05, SIDE_HEX.a, '攻', 1.45);
      }

      // 6. 右上远景：营地野战 vs 城池攻防
      wallGroup = null;
      gateDoorL = null;
      gateDoorR = null;
      breachRubble = null;

      if (battleMode === 'siege') {
        // 雄城重关：横亘于守军 row 0（城外）与 row 1-2（城内）之间
        wallGroup = new T.Group();
        wallGroup.position.set(WALL_X, 0, 0);
        arena.add(wallGroup);

        const stoneWall = 0x9a9ea2, stoneDark = 0x777b80, tileDark = 0x3b454e, redCol = 0xa93828;
        // 南北两翼高厚青砖石城墙
        prim(wallGroup, 'box', 0, 0, -2.85, 0.78, 1.12, 3.5, stoneWall);
        prim(wallGroup, 'box', 0, 0, 2.85, 0.78, 1.12, 3.5, stoneWall);
        for (let z = -4.35; z <= 4.35; z += 0.46) {
          if (Math.abs(z) < 1.15) continue;
          prim(wallGroup, 'box', -0.32, 1.12, z, 0.16, 0.18, 0.24, stoneDark);
        }

        // 中央收分城门墩台 + 双扇包铁朱红城门 + 二层重檐歇山城门楼
        prim(wallGroup, 'box', 0, 0, -0.82, 1.08, 1.32, 0.72, stoneDark);
        prim(wallGroup, 'box', 0, 0, 0.82, 1.08, 1.32, 0.72, stoneDark);
        prim(wallGroup, 'box', 0, 0.88, 0, 1.08, 0.44, 1.02, stoneDark);
        gateDoorL = prim(wallGroup, 'box', -0.44, 0, -0.23, 0.08, 0.88, 0.44, 0x8f291d);
        gateDoorR = prim(wallGroup, 'box', -0.44, 0, 0.23, 0.08, 0.88, 0.44, 0x8f291d);
        // 重檐城楼
        prim(wallGroup, 'box', 0, 1.32, 0, 0.88, 0.46, 2.05, redCol);
        prim(wallGroup, 'pyramid', 0, 1.78, 0, 0.92, 0.36, 1.75, tileDark);
        prim(wallGroup, 'box', 0, 2.05, 0, 0.62, 0.28, 1.35, redCol);
        prim(wallGroup, 'pyramid', 0, 2.33, 0, 0.70, 0.34, 1.22, tileDark);

        // 两翼高耸石砌角台敌楼 + 「守」字大旗
        [-4.55, 4.55].forEach((tz) => {
          prim(wallGroup, 'box', -0.06, 0, tz, 1.08, 1.42, 1.08, stoneDark);
          prim(wallGroup, 'box', -0.06, 1.42, tz, 0.76, 0.38, 0.76, redCol);
          prim(wallGroup, 'pyramid', -0.06, 1.80, tz, 0.72, 0.34, 0.72, tileDark);
          addFlag(arena, WALL_X - 0.42, 1.42, tz, SIDE_HEX.d, '守', 1.15);
        });

        // 破城碎石堆（城墙破毁后显现）
        breachRubble = new T.Group();
        breachRubble.position.set(WALL_X - 0.2, 0, 0);
        [-0.35, 0, 0.36].forEach((rz, idx) => {
          prim(breachRubble, 'box', (idx - 1) * 0.22, 0, rz, 0.36, 0.18, 0.32, stoneDark, idx * 0.6);
        });
        breachRubble.visible = false;
        arena.add(breachRubble);

        // 城内后景屋舍点缀（不遮挡 row 1/2 城内布阵格）
        const backX = WALL_X + 6.4;
        [-2.8, 0, 2.8].forEach((hz, idx) => {
          prim(arena, 'box', backX, COURTYARD_Y, hz, 1.05, 0.52, 1.35, 0xf3ecdc);
          prim(arena, 'pyramid', backX, COURTYARD_Y + 0.52, hz, 0.92, 0.38, 1.15, idx % 2 ? 0x4f5b66 : tileDark);
        });
      } else {
        // 营地野战：右上远景为守方连营辕门、大帐与木栅拒马，两军隔平川直接对决
        addWarTent(arena, 9.25, 0, -1.85, SIDE_HEX.d, Math.PI);
        addWarTent(arena, 9.25, 0, 1.85, SIDE_HEX.d, Math.PI);
        addWatchtower(arena, 9.45, 0, 0, SIDE_HEX.d);
        addStakes(arena, 6.45, 0, -3.35, 1.5, Math.PI / 2);
        addStakes(arena, 6.45, 0, 3.35, 1.5, Math.PI / 2);
        addFlag(arena, 6.15, 0, -3.95, SIDE_HEX.d, '守');
        addFlag(arena, 6.15, 0, 3.95, SIDE_HEX.d, '守');
      }

      // 布阵视图使用较低的实心城墙，腾出墙后的可点选空间。
      if (editable && wallGroup) wallGroup.scale.y = 0.46;

      // 异步点缀真实 PBR 松树与山岩资产，保持与大地图材质完全一致
      Promise.all([
        loadCachedGLB(T, 'pbr-assets/SM_JZG_QinlingPine.glb').catch(() => null),
        loadCachedGLB(T, 'pbr-assets/SM_JZG_LimestoneRock.glb').catch(() => null)
      ]).then(([pineTpl, rockTpl]) => {
        if (destroyed || myToken !== buildToken || !pbrDecorGroup) return;
        if (pineTpl) {
          [[-6.6, -6.8, 0.36], [3.6, -6.2, 0.34], [6.8, -5.8, 0.38], [-8.8, -0.5, 0.35]].forEach(([px, pz, sc], k) => {
            const p = pineTpl.clone();
            p.scale.setScalar(sc);
            p.position.set(px, -0.05, pz);
            p.rotation.y = k * 1.4;
            pbrDecorGroup.add(p);
          });
        }
        if (rockTpl) {
          [[-4.4, -7.2, 0.42], [2.4, 4.9, 0.32], [-2.2, 4.95, 0.28]].forEach(([rx, rz, sc], k) => {
            const r = rockTpl.clone();
            r.scale.setScalar(sc);
            r.position.set(rx, -0.06, rz);
            r.rotation.y = k * 2.1;
            pbrDecorGroup.add(r);
          });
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
      const rear = Math.max(0, depth) * 0.97 + standoff;
      if (battleMode !== 'siege') return { x: -direction * (0.65 + rear), y: base.y, z: base.z };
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

    function combatPos(side, slot) {
      return squads.find((q) => q.side === side && q.slot.row === slot.row && q.slot.col === slot.col)?.destination
        || cellPos(side, slot.row, slot.col);
    }
    function clearSquads() {
      squads.forEach((q) => {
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
      (aList || []).forEach((s) => {
        const b = bounceCell && bounceCell.side === 'a' && bounceCell.row === s.row && bounceCell.col === s.col;
        squads.push(makeSquad('a', s, b));
      });
      (dList || []).forEach((s) => {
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

    // 点选格子：空格放一组 8 人（若预备池已放满则自动调一组同兵种过来）；已有己方兵组则收回预备池
    function handleCellTap(hit) {
      const slots = cloneSlots(mySlots());
      const idx = slots.findIndex((s) => s.row === hit.row && s.col === hit.col);
      const cap = unitGroupCap();

      if (idx >= 0) {
        const existing = slots[idx];
        // 收回这一组士兵到下方兵种栏，并自动切到该兵种画笔，方便立即重摆
        slots.splice(idx, 1);
        activeBrush = existing.kind;
        state[myKey()] = slots;
        selectedCell = null;
        rebuildSquads(state.aSlots, state.dSlots);
        onSlotsChange(cloneSlots(slots), activeBrush);
        onSelectionChange(null, `已收回 ${UNIT_NAME[existing.kind]} ×${existing.count}，点击任意空格重新布阵`);
        return;
      }

      // 点击空格：优先从当前选中兵种预备池放置一组 8 个
      let kind = activeBrush;
      let rem = remainingOf(kind, slots);
      if (rem <= 0) {
        // 若当前选中兵种在场上已有编组，直接将该兵种末尾一组移驻到此格，免去先清空再摆的繁琐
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
        // 否则寻找其他仍有余兵的兵种
        const nextKind = ['spear', 'arch', 'cav', 'siege'].find((k) => remainingOf(k, slots) > 0);
        if (!nextKind) return;
        kind = nextKind;
        activeBrush = nextKind;
        rem = remainingOf(kind, slots);
      }

      const count = Math.min(cap, rem);
      slots.push({ kind, count, row: hit.row, col: hit.col });
      // 若该兵种余兵刚刚放完，自动顺延选中下一个还有余兵的兵种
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
      const portrait = aspect < 1;
      const defenseEdit = editable && editableSide === 'd';
      CAM_OFFSET.set(portrait ? -28 : -14, defenseEdit ? 31 : 25, portrait ? 8 : 27);
      const sides = defenseEdit ? ['d'] : ['a', 'd'];
      const cells = sides.flatMap((side) => {
        const last = gridRows(side, battleMode) - 1;
        return [0, last].flatMap((row) => [0, COLS - 1].map((col) => cellPos(side, row, col)));
      });
      const centerX = (Math.min(...cells.map((p) => p.x)) + Math.max(...cells.map((p) => p.x))) / 2;
      camTarget.set(centerX, 0.48, 0);
      cam.position.copy(camTarget).add(CAM_OFFSET);
      cam.lookAt(camTarget);
      cam.updateMatrixWorld();
      const right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const offsets = cells.flatMap((p) => [-0.5, 0.5].flatMap((dx) => [-0.5, 0.5].flatMap((dz) =>
        [0, 1.07].map((height) => new T.Vector3(p.x + dx * CELL_X, p.y + height, p.z + dz * CELL_Z).sub(camTarget)))));
      const spanX = Math.max(...offsets.map((p) => Math.abs(p.dot(right))));
      const spanY = Math.max(...offsets.map((p) => Math.abs(p.dot(up))));
      const halfH = Math.max(spanY + 0.55, (spanX + (defenseEdit ? 0.80 : 0.60)) / aspect);
      const halfW = halfH * aspect;
      cam.left = -halfW;
      cam.right = halfW;
      cam.top = halfH;
      cam.bottom = -halfH;
      cam.updateProjectionMatrix();
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(wrap); else root.addEventListener('resize', resize);

    /* ---------------- 对战动画特效：箭雨、投石破城、刀枪火星、震波环、烟尘 ---------------- */
    const projectiles = [];
    const fxParticles = [];
    const shockRings = [];
    let pops = [];
    let aftermath = null;

    function clearCombatFX() {
      projectiles.forEach((p) => arena?.remove(p.mesh));
      projectiles.length = 0;
      fxParticles.forEach((p) => arena?.remove(p.mesh));
      fxParticles.length = 0;
      shockRings.forEach((r) => { arena?.remove(r.mesh); r.mat.dispose(); });
      shockRings.length = 0;
      pops.forEach((p) => p.el.remove());
      pops = [];
    }

    function spawnBurst(x, y, z, colorHex, count = 12, scale = 0.09, ringEffect = true) {
      for (let i = 0; i < count && fxParticles.length < 85; i++) {
        const mesh = new T.Mesh(GEO.box, solid(i % 2 === 0 || !ringEffect ? colorHex : 0xfff3c4));
        mesh.scale.setScalar(scale * (0.7 + seeded(i * 7) * 0.6));
        mesh.position.set(x, y, z);
        arena.add(mesh);
        const ang = (i / count) * Math.PI * 2 + seeded(i) * 0.5;
        const spd = 1.4 + seeded(i + 19) * 2.4;
        fxParticles.push({
          mesh,
          vx: Math.cos(ang) * spd,
          vy: (2.2 + seeded(i + 31) * 2.6) * (ringEffect ? 1 : 0.48),
          vz: Math.sin(ang) * spd,
          born: sceneTime,
          life: 520 + seeded(i + 41) * 220
        });
      }
      if (!ringEffect) return;
      const mat = new T.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85, side: T.DoubleSide, depthWrite: false });
      const ring = new T.Mesh(GEO.ring, mat);
      ring.position.set(x, y + 0.04, z);
      arena.add(ring);
      shockRings.push({ mesh: ring, mat, born: sceneTime, life: 440 });
    }

    function spawnRoundProjectiles(prevA, prevD, wallBefore, shots) {
      clearCombatFX();
      // 旧战报缺少命中坐标，按当时的同列目标回放。
      const traces = shots || ['a', 'd'].flatMap((side) => {
        const list = side === 'a' ? prevA : prevD;
        const enemies = side === 'a' ? prevD : prevA;
        return list.filter((slot) => slot.kind === 'arch' || (side === 'a' && slot.kind === 'siege')).map((slot) => {
          const target = enemies.find((e) => e.col === slot.col) || enemies[0];
          const wall = side === 'a' && slot.kind === 'siege' && battleMode === 'siege' && wallBefore > 0;
          return [side, slot.row, slot.col, wall ? -1 : (target?.row ?? -1), target?.col ?? slot.col];
        });
      });
      for (const [side, row, col, targetRow, targetCol] of traces) {
        const s = slotAt(side === 'a' ? prevA : prevD, row, col);
        if (!s) continue;
        const src = combatPos(side, s);
        const hitWall = targetRow < 0 && side === 'a' && battleMode === 'siege' && wallBefore > 0;
        const dst = targetRow < 0
          ? { x: hitWall ? WALL_X - 0.25 : side === 'a' ? 1.8 : -1.9, y: hitWall ? 0.85 : 0.4, z: src.z }
          : combatPos(side === 'a' ? 'd' : 'a', { row: targetRow, col: targetCol });
        if (s.kind === 'arch') {
          const arrowCount = Math.min(3, Math.max(1, Math.ceil(s.count / 5)));
          for (let k = 0; k < arrowCount; k++) {
            const shaft = new T.Group();
            prim(shaft, 'box', 0, 0, 0, 0.34, 0.026, 0.026, side === 'a' ? 0x1d4ed8 : 0xb91c1c, 0, false);
            prim(shaft, 'box', -0.15, 0, 0, 0.08, 0.045, 0.045, 0xfef3c7, 0, false);
            arena.add(shaft);
            const delay = RELEASE_TIME + k * 0.018;
            projectiles.push({
              kind: 'arrow',
              mesh: shaft,
              src: { x: src.x, y: src.y + 0.42, z: src.z + (seeded(k * 3) - 0.5) * 0.7 },
              dst: { x: dst.x, y: dst.y + 0.25, z: dst.z + (seeded(k * 7 + 1) - 0.5) * 0.7 },
              arc: (battleMode === 'siege' ? 1.9 : 1.1) + k * 0.11,
              delay,
              span: HIT_TIME - delay + k * 0.014,
              impacted: false,
              lead: k === 0
            });
          }
        } else if (s.kind === 'siege') {
          const boulder = prim(arena, 'sphere', src.x, 0.8, src.z, 0.28, 0.26, 0.28, 0x57534e, 0, false);
          projectiles.push({ kind: 'boulder', mesh: boulder, src: { x: src.x, y: src.y + 0.82, z: src.z },
            dst, arc: 2.45, delay: RELEASE_TIME, span: HIT_TIME - RELEASE_TIME, impacted: false, hitWall });
        }
      }
    }

    function spawnPops(events) {
      pops = (events || []).map((ev) => {
        const towardEnemy = ev.targetRow != null && ev.tag !== 'brace' && ev.tag !== 'rally';
        const side = towardEnemy ? (ev.side === 'a' ? 'd' : 'a') : ev.side;
        const p = ev.tag === 'siege_break'
          ? { x: WALL_X, y: 1.9, z: 0 }
          : combatPos(side, { row: towardEnemy ? ev.targetRow : (ev.row ?? 0), col: towardEnemy ? ev.targetCol : (ev.col ?? 2) });
        const meta = EVENT_META[ev.tag] || { text: ev.tag, color: '#b45309' };
        const el = document.createElement('div');
        el.className = 'wf-pop';
        el.style.setProperty('--c', meta.color);
        el.innerHTML = root.WAR_ICONS.get(ev.tag === 'siege_break' ? 'city' : ev.tag);
        el.append(meta.text + (ev.dmg ? ` −${ev.dmg}` : ''));
        el.style.opacity = '0';
        overlay.appendChild(el);
        return { el, p: new T.Vector3(p.x, (p.y || 0) + 1.05, p.z) };
      });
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
    }

    function paintTiles() {
      for (const grp of tiles) {
        const u = grp.userData;
        const mine = editable && u.side === editableSide && !anim;
        const isSel = !!(selectedCell && mine && selectedCell.row === u.row && selectedCell.col === u.col);
        const isHov = !!(hoverCell && hoverCell.side === u.side && hoverCell.row === u.row && hoverCell.col === u.col);

        if (isSel) {
          u.fillMat.color.setHex(0xf2c94c);
          u.fillMat.opacity = 0.55;
          u.lineMat.color.setHex(0xfffbeb);
          grp.position.y = u.baseY + 0.02;
        } else if (isHov && mine) {
          u.fillMat.color.setHex(0x52c08f);
          u.fillMat.opacity = 0.48;
          u.lineMat.color.setHex(0xffffff);
          grp.position.y = u.baseY + 0.015;
        } else {
          u.fillMat.color.setHex(0xffefc7);
          u.fillMat.opacity = 0.12;
          u.lineMat.color.setHex(0xfff2d3);
          grp.position.y = u.baseY;
        }
      }
    }

    function frame(now) {
      if (destroyed) return;
      rafId = requestAnimationFrame(frame);
      const delta = Math.min(80, Math.max(0, now - realTime)) * playbackRate;
      realTime = now;
      if (!playbackRate || document.hidden) return;
      sceneTime += delta;
      const ts = sceneTime;
      const tSec = ts * 0.001;

      let progress = 0;
      if (anim) progress = Math.min(1, (ts - anim.start) / Math.max(180, anim.duration));
      anim?.onProgress?.(progress);
      const approach = Math.min(1, progress / RELEASE_TIME);
      const advance = approach * approach * (3 - 2 * approach);
      const thrust = progress <= HIT_TIME
        ? Math.max(0, (progress - RELEASE_TIME) / (HIT_TIME - RELEASE_TIME)) ** 2
        : Math.max(0, 1 - (progress - HIT_TIME) / 0.23) ** 2;
      const parry = 0.28 * Math.max(0, 1 - Math.abs(progress - 0.44) / 0.075);
      const strike = Math.min(1, thrust + parry);
      const drawBow = Math.sin(Math.PI * Math.min(1, progress / (RELEASE_TIME + 0.06)));
      if (anim?.onImpact && progress >= HIT_TIME) {
        const onImpact = anim.onImpact;
        anim.onImpact = null;
        onImpact();
      }

      // 1) 水波与旌旗迎风摆动
      if (waterMesh) {
        const pos = waterMesh.geometry.attributes.position;
        const base = waterMesh.userData.base;
        for (let i = 0; i < pos.count; i++) {
          pos.array[i * 3 + 1] = base[i * 3 + 1] + Math.sin(base[i * 3] * 0.7 + tSec * 2.0) * 0.035;
        }
        pos.needsUpdate = true;
      }
      for (const fl of flags) {
        fl.mesh.rotation.y = Math.sin(tSec * 3.4 + fl.phase) * 0.18;
      }

      // 2) 相机微震（投石撞城或重击瞬间）
      let shake = 0;
      if (anim && anim.heavy && progress > HIT_TIME && progress < HIT_TIME + 0.24) {
        shake = (1 - (progress - HIT_TIME) / 0.24) * 0.09;
      }
      cam.position.copy(camTarget).add(CAM_OFFSET);
      cam.position.x += Math.sin(ts * 0.11) * shake;
      cam.position.y += Math.cos(ts * 0.14) * shake;
      cam.lookAt(camTarget.x + Math.sin(ts * 0.11) * shake, camTarget.y, camTarget.z);
      cam.updateMatrixWorld();

      // 3) 破城后打开城门并显示碎石
      const curWall = anim
        ? anim.startWall + (anim.wall - anim.startWall) * Math.min(1, Math.max(0, (progress - HIT_TIME) / 0.21))
        : state.wall;
      const maxW = Math.max(1, state.maxWall || 1);
      const wallFrac = Math.max(0, Math.min(1, curWall / maxW));

      if (wallGroup) {
        const breached = curWall <= 0.5;
        if (gateDoorL && gateDoorR) {
          gateDoorL.rotation.y = breached ? -1.25 : 0;
          gateDoorR.rotation.y = breached ? 1.25 : 0;
          gateDoorL.visible = gateDoorR.visible = !breached || Boolean(anim?.startWall > 0 && progress < 0.85);
        }
        if (breachRubble) breachRubble.visible = breached;
        wallGroup.position.y = breached ? -0.14 : -(1 - wallFrac) * 0.08;
      }

      paintTiles();

      // 4) 两军兵阵冲锋短兵相接 + 按人数动态减员 + 放置弹跳
      for (const q of squads) {
        const start = q.position;
        const end = anim ? q.destination : start;
        const leaving = aftermath?.side === q.side ? Math.min(1, (ts - aftermath.start) / RETREAT_TIME) : 0;
        const away = q.side === 'a' ? -1 : 1;
        let x = start.x + (end.x - start.x) * advance + away * leaving * 4;
        let z = start.z + (end.z - start.z) * advance;
        let y = start.y + (end.y - start.y) * advance + 0.02, shown = q.slot.count, alive = 1;
        if (anim && q.throughGate) {
          const gateX = WALL_X - Math.sign(end.x - start.x) * 0.48;
          if (advance < 0.55) {
            x = start.x + (gateX - start.x) * advance / 0.55;
            z = start.z * (1 - advance / 0.55);
          } else {
            const pass = (advance - 0.55) / 0.45;
            x = gateX + (end.x - gateX) * pass;
            z = end.z * Math.max(0, (pass - 0.72) / 0.28);
          }
        }
        const isDragged = dragState?.active && q.side === editableSide &&
          q.slot.row === dragState.from.row && q.slot.col === dragState.from.col;

        if (isDragged && dragState.point) {
          q.group.position.set(dragState.point.x, 0.42, dragState.point.z);
        } else {
          // 刚放置时的清脆落地回弹
          let bounceScale = 1;
          if (q.bornAt && ts - q.bornAt < 260) {
            const bt = (ts - q.bornAt) / 260;
            y += Math.sin(bt * Math.PI) * 0.24;
            bounceScale = 0.86 + 0.14 * bt;
          }

          if (anim) {
            q.group.rotation.z = 0;
            if (q.slot.kind === 'spear' || q.slot.kind === 'cav') {
              const cav = q.slot.kind === 'cav';
              const distance = Math.hypot(end.x - start.x, end.z - start.z);
              if (distance > 0.05 && advance < 1) {
                const phase = (cav ? 15 : 11) * progress + q.slot.col * 0.18;
                y += Math.abs(Math.sin(phase * Math.PI)) * (cav ? 0.11 : 0.065) * (1 - advance);
                if (!q.dustShown && cav && q.slot.count >= 4 && distance > 0.7 && progress > 0.17) {
                  q.dustShown = true;
                  spawnBurst(x - (end.x - start.x) * 0.23, 0.05, z, 0xb09c72, 4, 0.10, false);
                }
              }
              if (q.contact) {
                const { dx, dz, reach, wall, aim } = q.contact;
                x += dx * strike * reach;
                z += dz * strike * reach;
                q.group.rotation.y = Math.atan2(-dz, dx);
                q.group.rotation.z = (q.side === 'a' ? -1 : 1) * strike * 0.12;
                for (const fig of q.group.userData.figures) {
                  fig.position.x = fig.userData.restX + strike * 0.17;
                  fig.userData.weapon.rotation.z = fig.userData.weaponRest - strike * (cav ? 0.30 : 0.66);
                }
                if (progress >= HIT_TIME && !q.clashShown) {
                  q.clashShown = true;
                  spawnBurst(wall ? aim.x : (x + aim.x) * 0.5, y + 0.34, (z + aim.z) * 0.5,
                    wall ? 0xb0a38b : 0xe7b86a, 5, 0.069, false);
                }
              }
            } else if (q.slot.kind === 'arch' && q.fires) {
              for (const fig of q.group.userData.figures) {
                fig.userData.weapon.rotation.z = fig.userData.weaponRest + drawBow * 0.28;
                fig.userData.weapon.position.x = 0.11 - drawBow * 0.085;
              }
            } else if (q.slot.kind === 'siege' && q.fires) {
              const eng = q.group.userData.figures?.[0];
              if (eng?.userData?.arm) {
                // 投石臂挥动抛射动作
                const whip = progress < RELEASE_TIME ? (progress / RELEASE_TIME) : Math.max(0, 1 - (progress - RELEASE_TIME) / 0.25);
                eng.userData.arm.rotation.z = 0.42 - whip * 1.35;
                if (eng.userData.rock) eng.userData.rock.visible = progress < RELEASE_TIME;
              }
            }

            if (progress > HIT_TIME) {
              const fade = Math.min(1, (progress - HIT_TIME) / 0.26);
              shown = q.slot.count + (q.next - q.slot.count) * fade;
              if (q.next < q.slot.count) {
                x += away * Math.sin(fade * Math.PI) * (1 - q.next / q.slot.count) * 0.24;
                if (!q.hitShown) {
                  q.hitShown = true;
                  spawnBurst(x, y + 0.05, z, 0xb69a70, 3, 0.06, false);
                }
              }
              if (q.next === 0) {
                alive = 1 - fade;
                q.group.rotation.z += (q.side === 'a' ? 1 : -1) * 0.72 * fade;
              }
            }
          }

          q.shown = shown;
          syncSquadFigureCount(q.group, shown);
          if (leaving) {
            y += Math.abs(Math.sin(leaving * Math.PI * 10)) * 0.06;
            q.group.rotation.y = q.side === 'a' ? Math.PI : 0;
          }
          q.group.position.set(x, y - (1 - alive) * 0.25, z);
          q.group.scale.setScalar(bounceScale * (0.45 + 0.55 * Math.max(0, alive)));
        }

        q.group.visible = leaving < 1 && alive > 0.03 && shown >= 0.4;
        const key = q.slot.kind + ':' + q.slot.row + ':' + q.slot.col;
        const max = initialMax[q.side][key] || q.slot.count || GROUP_SIZE;
        const n = Math.max(0, Math.round(shown));
        q.tag.querySelector('span').textContent = n;
        q.tag.querySelector('em').style.width = Math.max(0, Math.min(100, (n / max) * 100)) + '%';
        q.tag.style.opacity = q.group.visible && n > 0 ? String(Math.min(1, (1 - leaving) * 1.7)) : '0';
        q.tag.classList.toggle('is-sel', !!(selectedCell && q.side === editableSide && selectedCell.row === q.slot.row && selectedCell.col === q.slot.col));
        place(q.tag, q.group.position, 24);
      }

      // 5) 抛射箭雨与投石轨迹 + 命中碎石爆裂
      for (const p of projectiles) {
        const u = anim ? (progress - p.delay) / p.span : 2;
        p.mesh.visible = u > 0 && u < 1;
        if (u >= 1 && !p.impacted) {
          p.impacted = true;
          if (p.kind === 'boulder') {
            spawnBurst(p.dst.x, p.dst.y, p.dst.z, p.hitWall ? 0xbc8950 : 0xc39364, 12, 0.11);
          } else if (p.lead) {
            spawnBurst(p.dst.x, p.dst.y, p.dst.z, 0xc9a46d, 3, 0.044, false);
          }
        }
        if (!p.mesh.visible) continue;
        const x = p.src.x + (p.dst.x - p.src.x) * u;
        const z = p.src.z + (p.dst.z - p.src.z) * u;
        const y = p.src.y + (p.dst.y - p.src.y) * u + Math.sin(Math.PI * u) * p.arc;
        p.mesh.position.set(x, y, z);
        if (p.kind === 'arrow') {
          const vx = p.dst.x - p.src.x;
          const vy = (p.dst.y - p.src.y) + Math.cos(Math.PI * u) * Math.PI * p.arc;
          const vz = p.dst.z - p.src.z;
          p.mesh.rotation.y = -Math.atan2(vz, vx);
          p.mesh.rotation.z = Math.atan2(vy, Math.hypot(vx, vz));
        } else {
          p.mesh.rotation.x = u * 8;
          p.mesh.rotation.z = u * 6;
        }
      }

      // 6) 粒子与地面冲击波环衰减
      for (let i = fxParticles.length - 1; i >= 0; i--) {
        const fp = fxParticles[i];
        const age = ts - fp.born;
        if (age >= fp.life) {
          arena.remove(fp.mesh);
          fxParticles.splice(i, 1);
          continue;
        }
        const dt = Math.min(0.06, delta / 1000);
        fp.mesh.position.x += fp.vx * dt;
        fp.mesh.position.y += fp.vy * dt;
        fp.mesh.position.z += fp.vz * dt;
        fp.vy -= 9.5 * dt;
        if (fp.mesh.position.y < 0.03) { fp.mesh.position.y = 0.03; fp.vy *= -0.3; }
        fp.mesh.scale.multiplyScalar(Math.pow(0.96, dt * 60));
      }
      for (let i = shockRings.length - 1; i >= 0; i--) {
        const sr = shockRings[i];
        const u = (ts - sr.born) / sr.life;
        if (u >= 1) {
          arena.remove(sr.mesh);
          sr.mat.dispose();
          shockRings.splice(i, 1);
          continue;
        }
        const s = 0.4 + u * 2.1;
        sr.mesh.scale.set(s, 1, s);
        sr.mat.opacity = 0.85 * (1 - u);
      }

      // 7) 战斗事件飘字与列标签投影
      for (const p of pops) {
        const t = anim ? (progress - HIT_TIME) / (1 - HIT_TIME) : 1;
        p.el.style.opacity = t <= 0 || t >= 1 ? '0' : String(Math.min(1, (1 - t) * 2.3));
        place(p.el, p.p, -t * 34);
      }
      staticLabels.forEach((l) => place(l.el, l.p, 0));

      let onComplete;
      if (anim && progress >= 1) {
        onComplete = anim.onComplete;
        state.aSlots = cloneSlots(anim.nextA);
        state.dSlots = cloneSlots(anim.nextD);
        state.wall = anim.wall;
        state.round = anim.roundIndex;
        rememberPositions();
        anim = null;
        clearCombatFX();
        syncCombatSquads(state.aSlots, state.dSlots);
      }
      if (aftermath?.onComplete) {
        const elapsed = Math.min(1, (ts - aftermath.start) / aftermath.duration);
        aftermath.onProgress?.(elapsed);
        if (elapsed >= 1) {
          onComplete = aftermath.onComplete;
          aftermath.onComplete = null;
        }
      }

      renderer.render(scene, cam);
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
    resize();
    rafId = requestAnimationFrame(frame);

    return {
      setData(next) {
        aftermath = null;
        if (next.round === 0) positions.clear();
        else if (anim) rememberPositions();
        anim = null;
        clearCombatFX();
        const nextMode = next.battleMode ? (next.battleMode === 'siege' ? 'siege' : 'camp') : battleMode;
        const nextEditable = next.editable === undefined ? editable : Boolean(next.editable);
        const nextSide = next.editableSide ? (next.editableSide === 'd' ? 'd' : 'a') : editableSide;
        const reframe = nextMode !== battleMode || nextEditable !== editable || nextSide !== editableSide;
        battleMode = nextMode;
        editable = nextEditable;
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
        realTime = performance.now();
      },
      showAftermath(side, { skip = false, onProgress, onComplete } = {}) {
        const duration = side ? RETREAT_TIME + 270 : 620;
        aftermath = { side, start: sceneTime - (skip ? duration : 0), duration, onProgress, onComplete };
      },
      animateRound(round) {
        if (anim) {
          rememberPositions();
          state.wall = anim.wall;
        }
        const prevA = cloneSlots(round.prevA), prevD = cloneSlots(round.prevD);
        const wallBefore = state.wall;
        anim = {
          start: sceneTime,
          onImpact: round.onImpact,
          onComplete: round.onComplete,
          onProgress: round.onProgress,
          roundIndex: round.roundIndex,
          startWall: wallBefore,
          wall: round.wall,
          nextA: cloneSlots(round.nextA),
          nextD: cloneSlots(round.nextD),
          duration: round.duration || 920,
          heavy: (round.events || []).some((e) => e.tag === 'crit' || e.tag === 'siege_break') || round.wall < wallBefore
        };
        if (round.maxWall) state.maxWall = round.maxWall;
        selectedCell = null;
        syncCombatSquads(prevA, prevD);
        const outerGuard = prevD.some((slot) => slot.row === 0);
        const nearWall = battleMode === 'siege' && wallBefore > 0 && !outerGuard;
        const firing = new Set((round.shots || []).map(([side, row, col]) => slotKey(side, { row, col })));
        const contacts = new Map((round.contacts || []).map(([side, row, col, targetRow, targetCol]) =>
          [slotKey(side, { row, col }), { row: targetRow, col: targetCol }]));
        const ranks = new Map((round.ranks || []).map(([side, row, col, line]) => [slotKey(side, { row, col }), line]));
        const front = { a: GRID.rows, d: GRID.rows };
        for (const q of squads) {
          q.line = ranks.get(slotKey(q.side, q.slot)) ?? q.slot.row;
          front[q.side] = Math.min(front[q.side], q.line);
        }
        for (const q of squads) q.destination = nextCombatPosition(q, q.line - front[q.side], wallBefore, outerGuard);
        const positionsAtContact = new Map(squads.map((q) => [slotKey(q.side, q.slot), { ...q.destination }]));
        for (const q of squads) {
          const key = slotKey(q.side, q.slot);
          const target = contacts.get(key);
          if (!target || target.row < 0) continue;
          const aim = positionsAtContact.get(slotKey(q.side === 'a' ? 'd' : 'a', target));
          const p = q.destination;
          if (!aim || (battleMode === 'siege' && wallBefore > 0 && (p.x < WALL_X) !== (aim.x < WALL_X))) continue;
          const dx = aim.x - p.x, dz = aim.z - p.z;
          const gap = Math.hypot(dx, dz);
          if (gap <= 1.22) continue;
          const counter = contacts.get(slotKey(q.side === 'a' ? 'd' : 'a', target));
          const reciprocal = counter?.row === q.slot.row && counter.col === q.slot.col;
          const step = (gap - 1.22) * (reciprocal ? 0.48 : 0.85);
          p.x += dx * step / gap;
          p.z += dz * step / gap;
        }
        for (const q of squads) {
          q.clashShown = false;
          q.hitShown = false;
          q.dustShown = false;
          const key = slotKey(q.side, q.slot);
          const enemy = q.side === 'a' ? 'd' : 'a';
          const target = contacts.get(key);
          q.fires = !round.shots || firing.has(key);
          q.contact = null;
          q.throughGate = battleMode === 'siege' && wallBefore <= 0 &&
            (q.position.x < WALL_X) !== (q.destination.x < WALL_X);
          q.group.rotation.y = q.side === 'a' ? 0 : Math.PI;
          q.group.rotation.z = 0;
          const wall = target?.row === -1 || (!round.contacts && nearWall && q.side === 'a');
          const aim = wall ? { x: WALL_X - 0.22, z: q.destination.z }
            : target ? combatPos(enemy, target)
              : !round.contacts ? squads.find((other) => other.side === enemy &&
                Math.abs(other.destination.x - q.destination.x) < 1.65 &&
                Math.abs(other.destination.z - q.destination.z) < 1.2)?.destination : null;
          if (aim && (q.slot.kind === 'spear' || q.slot.kind === 'cav')) {
            const dx = aim.x - q.destination.x, dz = aim.z - q.destination.z;
            const distance = Math.hypot(dx, dz);
            if (distance > 0.02) q.contact = {
              dx: dx / distance, dz: dz / distance, reach: Math.min(0.42, distance * 0.37), wall, aim
            };
          }
          const nxt = slotAt(q.side === 'a' ? anim.nextA : anim.nextD, q.slot.row, q.slot.col);
          q.next = nxt ? nxt.count : 0;
        }
        spawnRoundProjectiles(prevA, prevD, wallBefore, round.shots);
        spawnPops((round.events || []).slice(0, 1));
      },
      selectCell(cell) { selectedCell = cell; },
      getSelected() { return selectedCell; },
      dispose() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        ro?.disconnect();
        clearCombatFX();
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
