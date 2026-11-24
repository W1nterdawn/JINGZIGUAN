/* 荆紫关 V3 · 商会战争战略数据与地块营建目录 */
(function (root) {
  'use strict';

  var FACTIONS = {
    qinchuan: {
      id: 'qinchuan',
      name: '秦川商会',
      short: '秦川',
      color: 0xb83728,
      css: '#b83728',
      emblem: '秦',
      desc: '踞守河西白浪与秦岭西麓，善骑兵机动与雄关扼守'
    },
    chushui: {
      id: 'chushui',
      name: '楚水商会',
      short: '楚水',
      color: 0x2a669e,
      css: '#2a669e',
      emblem: '楚',
      desc: '控扼荆紫关古街与丹江三桥，水陆兼备'
    },
    shangluo: {
      id: 'shangluo',
      name: '商洛盟',
      short: '商洛',
      color: 0xbf841d,
      css: '#bf841d',
      emblem: '商',
      desc: '坐拥河东吴村平川粮仓与工坊，兵精粮足善攻城'
    },
    neutral: {
      id: 'neutral',
      name: '丹江地方守备',
      short: '守备',
      color: 0x5c6e7e,
      css: '#5c6e7e',
      emblem: '守',
      desc: '扼守桥头渡口与山野村堡的地方守军'
    }
  };

  /* 玩家营建目录。城池只在预留的大块平地开放。 */
  var BUILD_CATALOG = [
    { id: 'camp', name: '军营寨堡', icon: '⛺', cost: 220, desc: '沿地块围合尖桩木栅，立双望楼寨门、中军大帐与行军营帐，可屯兵出征' },
    { id: 'watchtower', name: '箭楼哨塔', icon: '🗼', cost: 140, desc: '青石收分台基配三层木构飞檐箭楼，扼守路口与渡口视野' },
    { id: 'fort', name: '要塞军堡', icon: '🏰', cost: 340, desc: '青砖垛口防城垣、角楼与军议正厅（大块临街地尤佳）' },
    { id: 'city', name: '城池', cityOnly: true, desc: '四角城楼、城门、兵廊与帅殿' },
    { id: 'granary', name: '粮仓', icon: '🌾', cost: 180, desc: '储存军粮的圆筒仓廒与护仓房' },
    { id: 'workshop', name: '兵甲铁坊', icon: '⚒️', cost: 240, desc: '石砌高炉与锻造大棚，打造军械、长枪与攻城冲车' },
    { id: 'shop', name: '古镇商铺', icon: '🏮', cost: 160, desc: '沿街敞开铺面与后院天井，自动按地块面阔分间排布，繁荣商会税赋' },
    { id: 'courtyard', name: '中式合院', icon: '🏯', cost: 190, desc: '青砖白墙三进合院民居，配马头墙、庭树与厢房，供兵员民户安居' }
  ];
  var SITE_MODELS = {
    waterfort: { name: '水寨', model: 'waterfort', desc: '临江栈台与水师箭楼' },
    village: { name: '屯粮庄', model: 'village', desc: '平川粮仓与运输场' },
    relay: { name: '驿站', model: 'town', desc: '沿街行栈与转运院' },
    hamlet: { name: '村落', model: 'house_cluster', desc: '乡道旁的农家院落' },
    workshop: { name: '兵甲铁坊', model: 'mine', desc: '石砌高炉与锻造棚' },
    camp: { name: '行军大营', model: 'camp', desc: '围栅中军帐与双望楼' },
    city: { name: '帅府城池', model: 'capital', desc: '四角城楼、兵廊与帅殿' },
    outpost: { name: '山寨烽燧', model: 'outpost', desc: '石台瞭望楼与烽火台' },
    bastion: { name: '双楼戍寨', model: 'bastion', desc: '守路双箭楼与回护城墙' },
    muster: { name: '集结校场', model: 'muster', desc: '持盾列队的守军与两侧军帐' },
    streetfront: { name: '沿街铺面', model: 'streetfront', desc: '高低错落的铺面与木构雨棚' },
    homestead: { name: '村居合院', model: 'homestead', desc: '白墙黛瓦的村居院落' },
    farmstead: { name: '田边农舍', model: 'farmstead', desc: '土墙农居与苫草偏棚' }
  };

  var BUILD_BY_ID = {};
  BUILD_CATALOG.forEach(function (b) { BUILD_BY_ID[b.id] = b; });
  Object.keys(SITE_MODELS).forEach(function (key) {
    if (!BUILD_BY_ID[key]) BUILD_BY_ID[key] = SITE_MODELS[key];
  });

  /* 统一 PBR 3D 资产展台清单（保留独立展台审阅入口） */
  var ASSET_CATALOG = [
    { id: 'pbr_gate', kind: 'glb', file: 'pbr-assets/SM_JZG_CityGate_01_LOD0.glb', fileLod1: 'pbr-assets/SM_JZG_CityGate_01_LOD1.glb', name: '荆紫关石拱城门 (PBR)', category: 'PBR 城防', desc: '收分青砖城台、贯通石券拱门、铁钉朱漆大门与二层重檐歇山关楼' },
    { id: 'pbr_wall', kind: 'glb', file: 'pbr-assets/SM_JZG_CityWall_8m_LOD0.glb', fileLod1: 'pbr-assets/SM_JZG_CityWall_8m_LOD1.glb', name: '8m 模块化城墙 (PBR)', category: 'PBR 城防', desc: '标准 8m 无缝模数、收分墙身、穿透箭窗垛口、马道与排水石槽' },
    { id: 'pbr_watchtower', kind: 'glb', file: 'pbr-assets/SM_JZG_Watchtower_01.glb', name: '木构飞檐哨塔箭楼 (PBR)', category: 'PBR 城防', desc: '三层收分石砖底座 + 悬挑暗木箭楼 + 翘角黛瓦顶，守桥扼道' },
    { id: 'pbr_camp', kind: 'glb', file: 'pbr-assets/SM_JZG_CampCompound_01.glb', name: '军营大寨群 (PBR)', category: 'PBR 营寨', desc: '原木尖桩栅栏、营门双望楼、八角帆布中军大帐与四顶行军营帐' },
    { id: 'pbr_house', kind: 'glb', file: 'pbr-assets/SM_JZG_CourtyardHouse_01_LOD0.glb', fileLod1: 'pbr-assets/SM_JZG_CourtyardHouse_01_LOD1.glb', name: '豫鄂陕马头墙民居 (PBR)', category: 'PBR 建筑', desc: '抬高青石台基、青砖勒脚、暖米白灰墙、二层挑廊与三叠马头墙' },
    { id: 'pbr_shop', kind: 'glb', file: 'pbr-assets/SM_JZG_ShopRow_01.glb', name: '古街二层商铺楼 (PBR)', category: 'PBR 建筑', desc: '沿街敞开式木构铺面、挑檐雨篷、金字招牌与红灯笼，专用于古街与商镇' },
    { id: 'pbr_cottage', kind: 'glb', file: 'pbr-assets/SM_JZG_Cottage_01.glb', name: '秦岭乡野农舍 (PBR)', category: 'PBR 建筑', desc: '单层砖墙白灰农居配侧耳柴房与低矮院墙，用于乡道散落村落' },
    { id: 'pbr_granary', kind: 'glb', file: 'pbr-assets/SM_JZG_Granary_01.glb', name: '双气楼屯粮仓 (PBR)', category: 'PBR 建筑', desc: '双座圆筒砖灰大粮仓、通风尖顶气楼与护仓值房，分布田野农庄' },
    { id: 'pbr_terrain', kind: 'glb', file: 'pbr-assets/SM_JZG_QinlingTerrain_64m_LOD0.glb', name: '秦岭山地河谷样板 (PBR)', category: 'PBR 地形', desc: '脊线山脉 + 33° 热侵蚀 + 河谷梯田 + 丹江河道多通道 PBR 地表' },
    { id: 'pbr_pine', kind: 'glb', file: 'pbr-assets/SM_JZG_QinlingPine.glb', name: '秦岭老松 (Instanced PBR)', category: '自然生态', desc: '五层丰满松针冠与微曲老松干，全图松林实例化批处理渲染' },
    { id: 'pbr_rock', kind: 'glb', file: 'pbr-assets/SM_JZG_LimestoneRock.glb', name: '秦岭天然灰岩 (Instanced PBR)', category: '自然生态', desc: '多面切角天然原岩与青苔，用于山坡与河岸点缀' },
    { id: 'unit_spear', kind: 'proc', glb: 'assets/unit_spear.glb', name: '枪兵方阵', category: '作战兵种', desc: '3×2 重甲长枪兵（肩甲、圆盾、红缨长枪、队正小旗）' },
    { id: 'unit_cavalry', kind: 'proc', glb: 'assets/unit_cavalry.glb', name: '骑兵突击队', category: '作战兵种', desc: '披甲战马与执红缨长槊、飞扬披风骑手' },
    { id: 'unit_archer', kind: 'proc', glb: 'assets/unit_archer.glb', name: '弓兵射阵', category: '作战兵种', desc: '3×2 斗笠皮甲弓手（弯弧长弓搭箭、满羽箭囊）' },
    { id: 'unit_siege', kind: 'proc', glb: 'assets/unit_siege.glb', name: '攻城冲车', category: '作战兵种', desc: '铁箍四轮防箭木棚、铁链悬吊包铁撞木' },
    { id: 'unit_banner', kind: 'proc', glb: 'assets/unit_banner.glb', name: '行军军旗', category: '作战兵种', desc: '金顶红缨燕尾大帅旗与执旗护旗兵' }
  ];

  [['pass', '桥头关隘', '收分石台、双翼敌台与重檐关楼']].concat(Object.values(SITE_MODELS).map(function (site) { return [site.model, site.name, site.desc]; }))
    .forEach(function (item) {
      ASSET_CATALOG.push({ id: item[0], kind: 'proc', glb: 'assets/' + item[0] + '.glb', name: item[1],
        category: '战场据点', desc: item[2] || '' });
    });

  // 全部玩家地块营建建筑（围栅军营/箭楼/要塞军堡/粮仓/兵甲铁坊/连排商铺/三进合院）
  [
    { id: 'scene_camp', buildId: 'camp', pw: 2, ph: 2, name: '军营寨堡（地块营建）', desc: '尖桩木栅围合、双望楼寨门与中军大帐' },
    { id: 'scene_fort', buildId: 'fort', pw: 2, ph: 2, name: '要塞军堡（地块营建）', desc: '青砖垛口城垣、四角碉台与军议正厅' },
    { id: 'scene_watchtower', buildId: 'watchtower', pw: 1, ph: 1, name: '箭楼哨塔（地块营建）', desc: '青石台基配三层木构飞檐瞭望楼' },
    { id: 'scene_granary', buildId: 'granary', pw: 2, ph: 2, name: '屯粮仓廒（地块营建）', desc: '双座圆筒仓廒配护仓值房' },
    { id: 'scene_workshop', buildId: 'workshop', pw: 2, ph: 1, name: '兵甲铁坊（地块营建）', desc: '石砌高炉与军械锻造大棚' },
    { id: 'scene_shop', buildId: 'shop', pw: 2, ph: 1, name: '古镇连排商铺（地块营建）', desc: '分间敞开式铺面、挑檐雨棚与后院天井' },
    { id: 'scene_courtyard', buildId: 'courtyard', pw: 2, ph: 2, name: '三进中式合院（地块营建）', desc: '白墙黛瓦马头墙、门楼与东西厢房' },
    { id: 'scene_city', buildId: 'city', pw: 3, ph: 3, name: '玩家筑城重镇（大型地块）', desc: '6格以上大型空地可筑四角城楼、城门与帅殿' }
  ].forEach(function (b) {
    ASSET_CATALOG.push({ id: b.id, buildId: b.buildId, pw: b.pw, ph: b.ph, kind: 'scene_build', name: b.name, category: '营建建筑', desc: b.desc });
  });

  // 全部主城、雄关与古镇历史文化地标（会馆/庙宇/集市/三省碑）
  if (root.WAR_BASE_MAP) {
    root.WAR_BASE_MAP.landmarks.forEach(function (lm) {
      var cat = (lm.kind === 'capital' || lm.kind === 'pass') ? '主城雄关' : '古镇地标';
      ASSET_CATALOG.push({ id: 'town_' + lm.id, kind: 'landmark', landmark: lm, name: lm.name, category: cat, desc: lm.desc || '' });
    });
  }

  // 本地资产包可复用街巷与战场工事组件
  if (root.WAR_SETTLEMENT_PROPS && root.WAR_SETTLEMENT_PROPS.models) {
    Object.keys(root.WAR_SETTLEMENT_PROPS.models).forEach(function (pid) {
      var p = root.WAR_SETTLEMENT_PROPS.models[pid];
      ASSET_CATALOG.push({ id: 'prop_' + pid, propId: pid, kind: 'prop', name: p.name, category: '街巷工事组件', desc: '本地可复用场景原语组件' });
    });
  }

  var REGIONS = {
    hexi: { name: '河西区', districts: ['hexi'] },
    guzhen: { name: '古镇区', districts: ['guzhen'] },
    hedong: { name: '河东区', districts: ['hedong'] }
  };
  function regionId(id) {
    if (id === 'all' || Object.hasOwn(REGIONS, id)) return id;
    return id === 'east' ? 'hedong' : 'guzhen';
  }

  var WAR_DATA = {
    REGIONS: REGIONS,
    regionId: regionId,
    FACTIONS: FACTIONS,
    BUILD_CATALOG: BUILD_CATALOG,
    BUILD_BY_ID: BUILD_BY_ID,
    SITE_MODELS: SITE_MODELS,
    ASSET_CATALOG: ASSET_CATALOG
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = WAR_DATA;
  } else {
    root.WAR_DATA = WAR_DATA;
  }
})(typeof window !== 'undefined' ? window : globalThis);
