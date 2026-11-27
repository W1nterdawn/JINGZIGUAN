const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const T = require('../public/vendor/three.min.js');
const test = require('node:test');
test('���ŵ�ͼ��ģ�Ϳɽ��룬Ӫ�غ͹��ǳ����ܲ����ĸ�����', async () => {
  const noop = () => {};
  const el = () => ({ style: {}, classList: {toggle:noop, add:noop}, setAttribute:noop, append:noop,
    replaceChildren:noop, appendChild:noop, remove:noop, addEventListener:noop, removeEventListener:noop,
    getBoundingClientRect: () => ({width:390,height:844}), getContext: () => ({fillRect:noop}),
    querySelector: () => ({style:{}}) });
  let now = 0, nextFrame;
  const squadPositions = {};
  let visibleArrows = 0;
  let archerDraws = [], spearThrust = 0, spearWalk = [], spearHeading = 0, arrowGap = Infinity;
  let ramLog = 0;
  let flankRider, rearArcher, frontSpears = {};
  class Renderer {
    constructor(){ this.shadowMap = {}; }
    setSize(){}
    setPixelRatio(){}
    dispose(){}
    render(scene) {
      visibleArrows = 0;
      archerDraws = [];
      spearThrust = 0;
      ramLog = 0;
      arrowGap = Infinity;
      const bowPositions = [], arrows = [];
      scene.updateMatrixWorld(true);
      scene.traverse((obj) => {
        if (obj.name === 'battle-arrow' && obj.visible) {
          visibleArrows++;
          arrows.push(obj.getWorldPosition(new T.Vector3()));
        }
        if (obj.userData.side === 'a' && obj.userData.kind === 'arch' && obj.userData.isPbr) {
          const nodes = obj.userData.nodes;
          archerDraws = [nodes.weapon_bow_0, nodes.weapon_bow_1].map(bow => bow.position.y - bow.userData._bp.y);
          for (let i = 0; i < 6; i++) {
            const bow = nodes['weapon_bow_' + i];
            bowPositions.push(bow.localToWorld(new T.Vector3(0, 0.02, 0.30)));
          }
        }
        if (obj.userData.side === 'a' && obj.userData.kind === 'spear' && obj.userData.isPbr) {
          const nodes = obj.userData.nodes;
          const weapon = nodes.weapon_spear_0;
          spearThrust = weapon.position.z - weapon.userData._bp.z;
          spearHeading = obj.rotation.y;
          spearWalk = [nodes.soldier_0, nodes.soldier_1].map(unit => ({
            side: unit.position.x - unit.userData._bp.x, stride: unit.position.z - unit.userData._bp.z
          }));
          assert.ok(Math.abs(spearWalk[0].side - (weapon.position.x - weapon.userData._bp.x)) < 1e-8,
            'a weapon travels sideways with its soldier');
        }
        if (obj.userData.side === 'a' && obj.userData.kind === 'siege' && obj.userData.isPbr) {
          const log = obj.userData.nodes.ram_log;
          ramLog = log.position.z - log.userData._bp.z;
        }
        if (obj.userData.side === 'a' && obj.userData.kind === 'cav') {
          flankRider = { x: obj.position.x, z: obj.position.z, yaw: obj.rotation.y };
        }
        if (obj.userData.side === 'd' && obj.userData.kind === 'arch') rearArcher = obj.position.clone();
        if (obj.userData.kind === 'spear' && obj.userData.side) frontSpears[obj.userData.side] = obj.position.clone();
        if (obj.userData.side === 'a' && obj.userData.kind) squadPositions[obj.userData.kind] = obj.position.x;
      });
      for (const arrow of arrows) for (const bow of bowPositions) arrowGap = Math.min(arrowGap, bow.distanceTo(arrow));
    }
  }
  const deferredTexLoads = [];
  const ctx = { THREE:{...T,WebGLRenderer:Renderer,TextureLoader:class {
    load(url, onLoad) {
      assert.ok(fs.existsSync(path.join(__dirname, '../public', url)), url);
      const texture = new T.Texture();
      texture.name = url;
      if (onLoad) deferredTexLoads.push(() => onLoad(texture));
      return texture;
    }
  }}, atob, console, document:{ createElement:el }, performance:{now:()=>now},
    requestAnimationFrame:(handler)=>{ nextFrame = handler; return 1; },
    cancelAnimationFrame:noop, addEventListener:noop, removeEventListener:noop };
  ctx.JZG_GLB = { async loadGLB(_, url) {
    const file = url.split('/').pop().replace('.glb', '');
    const names = { unit_spear: ['soldier', 'weapon_spear', 6], unit_cavalry: ['cav_unit', 'weapon_lance', 2],
      unit_archer: ['archer', 'weapon_bow', 6], unit_siege: ['crew', 'ram_log', 1] }[file];
    if (!names) throw new Error('Only unit assets are used in this fixture');
    const group = new T.Group();
    for (let i = 0; i < names[2]; i++) {
      for (const part of names.slice(0, 2)) {
        const figure = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial());
        figure.name = file === 'unit_siege' ? part : part + '_' + i;
        figure.position.set(i * 0.5, 0.5, 0); group.add(figure);
      }
    }
    return { group };
  } };
  ctx.window = ctx;
  vm.createContext(ctx);
  const load = name => vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3', name), 'utf8'), ctx);
  for (const mode of ['econ','war']) {
    load(mode + '-model-data.js');
    load('map-models.js');
    const walker = ctx.JZGMapModels.pedestrians(2);
    assert.equal(walker.group.name, 'actor_pedestrian');
    assert.deepEqual(walker.group.children.map(part => part.name),
      ['ped_body', 'ped_head', 'arm_l', 'arm_r', 'leg_l', 'leg_r']);
    walker.setPose(0, 2, 0.4, 4, 0, Math.PI / 2);
    walker.setPose(1, 3, 0.4, 4, 0.2, -Math.PI / 2);
    walker.commit();
    const first = new T.Matrix4(), second = new T.Matrix4();
    walker.group.getObjectByName('leg_l').getMatrixAt(0, first);
    walker.group.getObjectByName('leg_r').getMatrixAt(0, second);
    assert.ok(first.elements[6] * second.elements[6] < 0, 'the two asset legs swing in opposite directions');
    assert.ok(Math.abs(first.elements[12] - 2) < 0.04, 'asset joints follow the walker world position');
    if (mode === 'econ') {
      for (const id of ['wudang', 'huigou', 'quanzhuang', 'school4', 'fengying']) {
        assert.ok(ctx.JZGMapModels.size(ctx.JZGMapModels.landmark(id)), id);
      }
    } else {
      for (const [id, name] of Object.entries({
        Road_Main_Straight: 'M_asphalt_road', Road_Vmain_Straight: 'M_concrete_modern',
        Road_Old_Straight: 'M_slate_plaza', Road_Lane_Straight: 'M_slate_plaza',
        Road_Track_Straight: 'M_rammed_earth', Bridge_Deck_01: 'M_slate_plaza'
      })) {
        const material = ctx.JZGMapModels.material(id, name);
        assert.ok(material?.map && material.normalMap, id);
        assert.equal(ctx.JZGMapModels.material(id, name), material, id);
      }
    }
    for (const id of Object.keys(ctx.JZG_MAP_DATA)) {
      const model = ctx.JZGMapModels.object(id, {x:2,y:0,z:3,r:0,sx:1,sz:2});
      const g = model.geometry;
      assert.equal(g.attributes.uv.count, g.attributes.position.count, id);
      assert.equal(g.groups.reduce((sum, group) => sum + group.count, 0), g.index.count, id);
      for (const group of g.groups) {
        const mat = model.material[group.materialIndex];
        assert.ok(mat.isMeshStandardMaterial && mat.map && mat.normalMap && mat.aoMap, id);
        assert.equal(mat.map.image, null, id + ' keeps image undefined until PNG loads for WebGL2 texStorage2D');
        assert.equal(mat.map.colorSpace, T.SRGBColorSpace);
        assert.equal(mat.normalMap.colorSpace, T.NoColorSpace);
        assert.equal(mat.roughnessMap, mat.metalnessMap);
      }
      const box = new T.Box3().setFromObject(model);
      assert.ok(box.min.x >= 1.499 && box.max.x <= 2.501 && box.min.z >= 1.999 && box.max.z <= 4.001, id);
    }
  }
  let texEvents = 0, readySync = false;
  ctx.JZGMapModels.whenTexturesReady(() => { readySync = true; }, 500);
  assert.equal(readySync, true);
  const unsubTex = ctx.JZGMapModels.onTextureLoad(() => { texEvents++; });
  assert.ok(deferredTexLoads.length > 0);
  deferredTexLoads[deferredTexLoads.length - 1]();
  assert.equal(texEvents, 1);
  unsubTex();
  load('war-battle.js');
  load('war-field.js');
  const field = ctx.WarField.create(el(), {});
  await field.whenUnitsReady();
  const slots = ['spear','cav','arch','siege'].map((kind,col)=>({kind,row:0,col,count:4}));
  for (const battleMode of ['camp','siege']) field.setData({battleMode, aSlots:slots, dSlots:slots});
  const marchers = slots.map((slot) => slot.kind === 'siege' ? {...slot, row: 1} : slot);
  field.setData({battleMode:'camp', aSlots:marchers, dSlots:[], wall:0, round:0});
  const phases = new Set();
  let hits = 0, completed = 0;
  field.animateRound({
    roundIndex:1, prevA:marchers, prevD:[], nextA:marchers, nextD:[], wall:0, leadIn:200,
    onProgress:(_, phase)=>phases.add(phase), onImpact:()=>hits++, onComplete:()=>completed++
  });
  const runUntil = (time) => {
    while (now < time) {
      now = Math.min(time, now + 25);
      nextFrame(now);
    }
  };

  runUntil(300);
  const first = {...squadPositions};
  runUntil(310);
  const stride = (kind) => Math.abs(squadPositions[kind] - first[kind]);
  for (const kind of ['cav', 'arch', 'siege']) {
    assert.ok(Math.abs(stride(kind) / stride('spear') - ctx.WAR_BATTLE.UNITS[kind].speed) < 1e-6, kind);
  }
  assert.deepEqual([...phases], ['\u5217\u9635', '\u524d\u8fdb']);
  assert.equal(hits, 0);
  runUntil(440);
  assert.ok(Math.abs(spearWalk[0].side - spearWalk[1].side) > 0.007, 'individual soldiers travel in different lanes');
  assert.ok(Math.abs(spearWalk[0].stride - spearWalk[1].stride) > 0.025, 'individual strides differ at the same frame');
  runUntil(2400);
  assert.ok(spearWalk.every(unit => Math.abs(unit.side) + Math.abs(unit.stride) < 1e-8), 'figures settle back into formation');
  assert.deepEqual([...phases], ['\u5217\u9635', '\u524d\u8fdb', '\u4ea4\u6218']);
  assert.equal(hits, 1);
  assert.equal(completed, 1);

  phases.clear();
  field.showAftermath(null, {occupy:true, onProgress:(_, phase)=>phases.add(phase), onComplete:()=>completed++});
  runUntil(5400);
  assert.deepEqual([...phases], ['\u8fdb\u9a7b\u9635\u5730']);
  assert.ok(squadPositions.siege < squadPositions.cav);
  runUntil(8600);
  assert.deepEqual([...phases], ['\u8fdb\u9a7b\u9635\u5730', '\u5360\u9886\u9635\u5730']);
  assert.equal(completed, 2);
  const earlyArchers = [{ kind: "arch", row: 0, col: 0, count: 8 },
    { kind: "spear", row: 0, col: 2, count: 8 }, { kind: "siege", row: 3, col: 4, count: 8 }];
  const outerGuard = [{ kind: "spear", row: 0, col: 2, count: 8 }];
  field.setData({ battleMode: "siege", aSlots: earlyArchers, dSlots: outerGuard, wall: 145, round: 0 });
  let earlyComplete = false;
  const earlyImpact = hits;
  field.animateRound({ roundIndex: 1, prevA: earlyArchers, prevD: outerGuard, nextA: earlyArchers, nextD: outerGuard, wall: 145,
    shots: [["a", 0, 0, 0, 2]], contacts: [["a", 0, 2, 0, 2], ["d", 0, 2, 0, 2]],
    onImpact: () => hits++, onComplete: () => { earlyComplete = true; } });
  let shotWhileMoving = false, thrustWhileMoving = false, staggeredDraw = false, arrowLeavesBow = false;
  const earlyDeadline = now + 4500;
  while (now < earlyDeadline && !earlyComplete) {
    const previousCart = squadPositions.siege, previousArchers = squadPositions.arch;
    runUntil(now + 5);
    const cartMoves = Math.abs(squadPositions.siege - previousCart) > 0.003;
    if (visibleArrows > 0 && cartMoves) shotWhileMoving = true;
    if (arrowGap < 0.24) arrowLeavesBow = true;
    if (spearThrust > 0.22 && cartMoves) thrustWhileMoving = true;
    if (squadPositions.arch === previousArchers && Math.abs(archerDraws[0] - archerDraws[1]) > 0.01) staggeredDraw = true;
  }
  assert.ok(shotWhileMoving, "an archer releases an arrow before the distant cart arrives");
  assert.ok(thrustWhileMoving, "the front spear mesh strikes its guard while the cart is still moving");
  assert.ok(staggeredDraw, "stationary individual archers draw their bows at different times");
  assert.ok(arrowLeavesBow, "a released arrow starts at an individual bow");
  assert.ok(earlyComplete);
  assert.equal(hits - earlyImpact, 1);
  const gateSquad = [{ kind:'spear', row:0, col:4, count:8 }];
  field.setData({ battleMode:'siege', aSlots:gateSquad, dSlots:[], wall:0, round:0 });
  field.animateRound({ roundIndex:1, prevA:gateSquad, prevD:[], nextA:gateSquad, nextD:[], wall:0 });
  let narrowedAtGate = false, turnedAtGate = false;
  const gateDeadline = now + 5000;
  while (now < gateDeadline) {
    runUntil(now + 25);
    if (Math.abs(squadPositions.spear - 3.02) < 0.35 && spearWalk[1].side < -0.16) narrowedAtGate = true;
    if (Math.abs(spearHeading) > 0.30) turnedAtGate = true;
  }
  assert.ok(narrowedAtGate, 'soldiers narrow their marching lanes at the breach');
  assert.ok(turnedAtGate, 'soldiers turn into the breach instead of running sideways');

  const flankA = [{ kind: 'cav', row: 0, col: 0, count: 8 }, { kind: 'spear', row: 0, col: 2, count: 8 }];
  const flankD = [{ kind: 'spear', row: 0, col: 2, count: 8 }, { kind: 'arch', row: 1, col: 1, count: 8 }];
  field.setData({ battleMode: 'camp', aSlots: flankA, dSlots: flankD, wall: 0, round: 0 });
  let flankComplete = false;
  let wentAroundLine = false, facedIntoRear = false, centerFought = false;
  field.animateRound({
    roundIndex: 1, prevA: flankA, prevD: flankD, nextA: flankA, nextD: flankD, wall: 0, shots: [],
    contacts: [['a', 0, 0, 1, 1, 0], ['a', 0, 2, 0, 2], ['d', 0, 2, 0, 2]],
    onComplete: () => { flankComplete = true; }
  });
  const flankDeadline = now + 6500;
  while (now < flankDeadline && !flankComplete) {
    runUntil(now + 25);
    if (flankRider.x > frontSpears.d.x + 0.15 && flankRider.z < -2.9) wentAroundLine = true;
    if (flankRider.x > rearArcher.x && Math.cos(flankRider.yaw) < -0.4 &&
        Math.hypot(flankRider.x - rearArcher.x, flankRider.z - rearArcher.z) < 1.8) facedIntoRear = true;
    if (Math.abs(frontSpears.a.z) < 0.01 && Math.abs(frontSpears.d.z) < 0.01 && spearThrust > 0.14) centerFought = true;
  }
  assert.ok(wentAroundLine && facedIntoRear && centerFought && flankComplete,
    'the wing rides around the front line, turns into the rear target, and coexists with a frontal strike');

  for (const legacy of [false, true]) {
    const rams = [{ kind: 'siege', row: 1, col: 2, count: 8 }];
    const guards = [{ kind: 'spear', row: 1, col: 2, count: 8 }];
    field.setData({ battleMode: 'siege', aSlots: rams, dSlots: guards, wall: 145, round: 0 });
    let ramRoundComplete = false;
    field.animateRound({
      roundIndex: 1, prevA: rams, prevD: guards, nextA: rams, nextD: guards, wall: 116,
      shots: legacy ? [['a', 1, 2, 1, 2]] : [],
      contacts: legacy ? [] : [['a', 1, 2, -1, 2]],
      onComplete: () => { ramRoundComplete = true; }
    });
    let approached = false, pulled = false, struckWall = false, recoiled = false;
    const ramDeadline = now + 6000;
    while (now < ramDeadline && !ramRoundComplete) {
      const previous = squadPositions.siege;
      runUntil(now + 25);
      if (squadPositions.siege > previous + 0.01 && ramLog === 0) approached = true;
      if (ramLog < -0.25 && !struckWall) pulled = true;
      if (pulled && ramLog > 0.43 && squadPositions.siege > 1.72) struckWall = true;
      if (struckWall && ramLog < -0.10) recoiled = true;
      assert.equal(visibleArrows, 0, 'a ram spawns no projectile');
    }
    assert.ok(approached && pulled && struckWall && recoiled && ramRoundComplete,
      'the cart rolls to the wall, winds up, strikes and recovers in current and legacy replay');
  }
  const battle = ctx.WAR_BATTLE;
  const attackers = { spear: 36, arch: 20, cav: 16, siege: 8 };
  const defenders = { spear: 24, arch: 15, cav: 8, siege: 0 };
  const a = { troops: attackers, slots: battle.groupSlots(attackers) };
  const d = { troops: defenders, mode: 'siege', wall: 145, maxWall: 145, breachLimit: 61,
    slots: battle.groupSlots(defenders, { mode: 'inner', rowCount: battle.gridRows('d', 'siege') }) };
  const report = battle.battle(a, d, 91);
  field.setData({ battleMode: 'siege', aSlots: a.slots, dSlots: d.slots, wall: d.wall, maxWall: d.maxWall, round: 0 });
  let prevA = a.slots, prevD = d.slots;
  const initialHits = hits;
  for (const [i, round] of report.rounds.entries()) {
    let roundComplete = false;
    field.animateRound({
      roundIndex: i + 1, prevA, prevD, nextA: round.slotsA, nextD: round.slotsD, wall: round.wall,
      shots: round.shots, contacts: round.contacts, ranks: round.ranks,
      onImpact: () => hits++, onComplete: () => { roundComplete = true; }
    });
    const deadline = now + 15000;
    while (!roundComplete && now < deadline) runUntil(now + 50);
    assert.ok(roundComplete, 'siege round ' + (i + 1) + ' completes');
    prevA = round.slotsA;
    prevD = round.slotsD;
  }
  assert.equal(hits - initialHits, report.rounds.length);
  field.dispose();
});
