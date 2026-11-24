/* Reusable PBR building and environment asset registry for Jingziguan V3 and external scenes. */
(function (root) {
  'use strict';

  var BASE_PATH = 'pbr-assets/';
  var ASSETS = [
    {
      id: 'pbr_camp', name: '军营大寨群', category: '军事营寨',
      file: BASE_PATH + 'SM_JZG_CampCompound_01.glb',
      roles: ['camp'], dimsM: [12.2, 6.93, 12.72], minY: -0.35, fitRatio: 0.94
    },
    {
      id: 'pbr_watchtower', name: '木构飞檐哨塔箭楼', category: '军事城防',
      file: BASE_PATH + 'SM_JZG_Watchtower_01.glb',
      roles: ['watchtower'], dimsM: [6.2, 9.73, 6.2], minY: -0.35, fitRatio: 0.88
    },
    {
      id: 'pbr_granary', name: '双气楼屯粮仓', category: '后勤仓廪',
      file: BASE_PATH + 'SM_JZG_Granary_01.glb',
      roles: ['granary'], dimsM: [11.05, 6.33, 7.8], minY: -0.35, fitRatio: 0.94
    },
    {
      id: 'pbr_city_gate', name: '荆紫关石拱城门', category: '城防关隘',
      file: BASE_PATH + 'SM_JZG_CityGate_01_LOD1.glb',
      fileLod0: BASE_PATH + 'SM_JZG_CityGate_01_LOD0.glb',
      roles: ['pass', 'capital_gate'], dimsM: [14.1, 14.01, 7.7], minY: -0.35, fitRatio: 0.96
    },
    {
      id: 'pbr_city_wall', name: '8m 模块化城墙', category: '城防关隘',
      file: BASE_PATH + 'SM_JZG_CityWall_8m_LOD1.glb',
      fileLod0: BASE_PATH + 'SM_JZG_CityWall_8m_LOD0.glb',
      roles: ['capital_wall', 'pass_wall'], dimsM: [8.0, 6.17, 4.6], minY: -0.35, fitRatio: 1.0
    },
    {
      id: 'pbr_shop_row', name: '古街二层商铺楼', category: '城镇街巷',
      file: BASE_PATH + 'SM_JZG_ShopRow_01.glb',
      roles: ['streetfront', 'relay', 'shop'], dimsM: [7.8, 7.98, 5.67], minY: -0.35, fitRatio: 0.94
    },
    {
      id: 'pbr_courtyard_house', name: '豫鄂陕马头墙民居', category: '城镇民居',
      file: BASE_PATH + 'SM_JZG_CourtyardHouse_01_LOD1.glb',
      fileLod0: BASE_PATH + 'SM_JZG_CourtyardHouse_01_LOD0.glb',
      roles: ['homestead', 'courtyard', 'hamlet'], dimsM: [8.69, 8.03, 8.35], minY: -0.35, fitRatio: 0.93
    },
    {
      id: 'pbr_cottage', name: '秦岭乡野农舍', category: '乡野农舍',
      file: BASE_PATH + 'SM_JZG_Cottage_01.glb',
      roles: ['farmstead', 'village'], dimsM: [7.77, 5.36, 6.47], minY: -0.35, fitRatio: 0.92
    },
    {
      id: 'pbr_pine', name: '秦岭老松', category: '自然生态',
      file: BASE_PATH + 'SM_JZG_QinlingPine.glb',
      roles: ['tree_pine'], dimsM: [4.32, 5.65, 4.3], minY: -0.25, fitRatio: 1.0
    },
    {
      id: 'pbr_rock', name: '秦岭天然灰岩', category: '自然生态',
      file: BASE_PATH + 'SM_JZG_LimestoneRock.glb',
      roles: ['rock_limestone'], dimsM: [3.22, 1.33, 3.22], minY: -0.2, fitRatio: 1.0
    }
  ];

  var BY_ID = Object.create(null);
  var BY_ROLE = Object.create(null);
  ASSETS.forEach(function (item) {
    item.roles.forEach(function (role) { BY_ROLE[role] = item; });
    Object.freeze(item.roles);
    Object.freeze(item.dimsM);
    Object.freeze(item);
    BY_ID[item.id] = item;
  });
  Object.freeze(ASSETS);

  function get(id) {
    return Object.hasOwn(BY_ID, id) ? BY_ID[id] : null;
  }

  function forRole(role) {
    return Object.hasOwn(BY_ROLE, role) ? BY_ROLE[role] : null;
  }

  /**
   * Compute a Three.js Matrix4 fitting a ground-centered GLB asset onto a target footprint.
   * frame: { x, y, z, r, sx, sz }, opts: { sink?: number, scaleMul?: number, uniformScale?: number }
   */
  function computePose(THREE, id, frame, opts) {
    var spec = get(id);
    if (!spec) return null;
    opts = opts || {};
    var sx = frame.sx || 1;
    var sz = frame.sz || 1;
    var scale = opts.uniformScale != null
      ? opts.uniformScale
      : spec.fitRatio * Math.min(sx / spec.dimsM[0], sz / spec.dimsM[2]) * (opts.scaleMul || 1);
    var mat = new THREE.Matrix4().makeRotationY(frame.r || 0);
    mat.scale(new THREE.Vector3(scale, scale, scale));
    var sink = opts.sink != null ? opts.sink : 0.025;
    mat.setPosition(frame.x, (frame.y || 0) - sink * scale, frame.z);
    return mat;
  }

  var api = Object.freeze({
    version: 1,
    basePath: BASE_PATH,
    assets: ASSETS,
    get: get,
    forRole: forRole,
    computePose: computePose
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WAR_BUILDING_ASSETS = api;
})(typeof window === 'undefined' ? globalThis : window);
