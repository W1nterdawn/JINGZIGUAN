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
    { id: 'unit_spear', kind: 'glb', file: 'assets/unit_spear.glb', glb: 'assets/unit_spear.glb', factionTint: true, combatFx: 'spear', name: '枪兵方阵 (PBR)', category: '作战兵种', desc: '3×2 铁札甲重枪兵方阵（披膊肩甲、鎏金圆盾、红缨精钢长枪、支持长枪突刺战斗演示）' },
    { id: 'unit_cavalry', kind: 'glb', file: 'assets/unit_cavalry.glb', glb: 'assets/unit_cavalry.glb', factionTint: true, combatFx: 'cavalry', name: '骑兵突击队 (PBR)', category: '作战兵种', desc: '双披甲战马与执红缨长槊重骑（马面甲、札甲马胸、飞扬披风、支持铁骑冲锋战斗演示）' },
    { id: 'unit_archer', kind: 'glb', file: 'assets/unit_archer.glb', glb: 'assets/unit_archer.glb', factionTint: true, combatFx: 'archer', name: '弓兵射阵 (PBR)', category: '作战兵种', desc: '3×2 斗笠皮甲弓手（反曲木弓搭箭、满羽箭囊、支持万箭齐发箭雨战斗演示）' },
    { id: 'unit_siege', kind: 'glb', file: 'assets/unit_siege.glb', glb: 'assets/unit_siege.glb', factionTint: true, combatFx: 'siege', name: '攻城冲车 (PBR)', category: '作战兵种', desc: '包铁辐条四轮、覆皮防箭棚、铁链悬吊兽首撞木与推车工兵（支持撞击破城战斗演示）' },
    { id: 'unit_banner', kind: 'glb', file: 'assets/unit_banner.glb', glb: 'assets/unit_banner.glb', factionTint: true, combatFx: 'banner', name: '行军军旗 (PBR)', category: '作战兵种', desc: '大帅执旗将官、飘扬燕尾大帅旗、刀盾护卫与战鼓（支持帅旗振奋光环演示）' }
  ];

  var SITE_FACTION_IDS = { pass: 1, waterfort: 1, village: 1, town: 1, mine: 1, camp: 1, capital: 1, outpost: 1, bastion: 1, muster: 1 };
  [['pass', '桥头关隘', '收分石台、贯通石券拱门、双翼敌台与重檐关楼 (PBR)']].concat(Object.values(SITE_MODELS).map(function (site) { return [site.model, site.name, site.desc]; }))
    .forEach(function (item) {
      ASSET_CATALOG.push({
        id: item[0],
        kind: 'glb',
        file: 'assets/' + item[0] + '.glb',
        glb: 'assets/' + item[0] + '.glb',
        factionTint: !!SITE_FACTION_IDS[item[0]],
        name: item[1] + ' (PBR)',
        category: '战场据点',
        desc: item[2] || ''
      });
    });

  // 全部玩家地块营建建筑（已全面升级为标准 PBR GLB：围栅军营/要塞军堡/箭楼/粮仓/兵甲铁坊/连排商铺/三进合院/重镇城池）
  [
    { id: 'scene_camp', buildId: 'camp', pw: 2, ph: 2, file: 'pbr-assets/SM_JZG_Build_Camp_01.glb', factionTint: true, name: '军营寨堡（地块营建 PBR）', desc: '尖桩木栅围合、双望楼寨门、八角中军大帐与篝火帅旗' },
    { id: 'scene_fort', buildId: 'fort', pw: 2, ph: 2, file: 'pbr-assets/SM_JZG_Build_Fort_01.glb', factionTint: true, name: '要塞军堡（地块营建 PBR）', desc: '收分青砖垛口城垣、四角碉台、石券门楼与军议正厅' },
    { id: 'scene_watchtower', buildId: 'watchtower', pw: 1, ph: 1, file: 'pbr-assets/SM_JZG_Build_Watchtower_01.glb', factionTint: true, name: '箭楼哨塔（地块营建 PBR）', desc: '收分青石台基配三层木构飞檐瞭望楼与拒马鹿砦' },
    { id: 'scene_granary', buildId: 'granary', pw: 2, ph: 2, file: 'pbr-assets/SM_JZG_Build_Granary_01.glb', factionTint: true, name: '屯粮仓廒（地块营建 PBR）', desc: '双座圆筒砖灰大粮仓、通风气楼、晒谷草垛与护仓值房' },
    { id: 'scene_workshop', buildId: 'workshop', pw: 2, ph: 1, file: 'pbr-assets/SM_JZG_Build_Workshop_01.glb', factionTint: true, name: '兵甲铁坊（地块营建 PBR）', desc: '石砌高炉、炽热炉膛高烟囱与军械锻造长棚' },
    { id: 'scene_shop', buildId: 'shop', pw: 2, ph: 1, file: 'pbr-assets/SM_JZG_Build_ShopRow2_01.glb', factionTint: true, name: '古镇连排商铺（地块营建 PBR）', desc: '高低错落分间铺面、马头山墙、挑廊雨棚与后院老松' },
    { id: 'scene_courtyard', buildId: 'courtyard', pw: 2, ph: 2, file: 'pbr-assets/SM_JZG_Build_Courtyard3_01.glb', factionTint: false, name: '三进中式合院（地块营建 PBR）', desc: '青砖白墙三叠马头墙、歇山门楼、东西厢房与庭院古松' },
    { id: 'scene_city', buildId: 'city', pw: 3, ph: 3, file: 'pbr-assets/SM_JZG_Build_City_01.glb', factionTint: true, name: '玩家筑城重镇（大型地块 PBR）', desc: '6格以上大型空地可筑四角角楼、石券瓮城门与重檐帅殿' }
  ].forEach(function (b) {
    ASSET_CATALOG.push({
      id: b.id, buildId: b.buildId, pw: b.pw, ph: b.ph, kind: 'glb', file: b.file, factionTint: b.factionTint,
      name: b.name, category: '营建建筑', desc: b.desc
    });
  });

  // 全部主城、雄关与古镇历史文化地标（已全面升级为标准 PBR GLB：会馆/庙宇/集市/三省碑/帅府主城/雄关）
  var LANDMARK_PBR_FILES = {
    shanshan: 'pbr-assets/SM_JZG_Landmark_Shanshan.glb',
    yuwang: 'pbr-assets/SM_JZG_Landmark_Yuwang.glb',
    wanshou: 'pbr-assets/SM_JZG_Landmark_Wanshou.glb',
    pinglang: 'pbr-assets/SM_JZG_Landmark_Pinglang.glb',
    henan: 'pbr-assets/SM_JZG_Landmark_Henan.glb',
    chenghuang: 'pbr-assets/SM_JZG_Landmark_Chenghuang.glb',
    market: 'pbr-assets/SM_JZG_Landmark_Market.glb',
    sanshengbei: 'pbr-assets/SM_JZG_Landmark_Sanshengbei.glb',
    bailang_city: 'pbr-assets/SM_JZG_Landmark_BailangCity.glb',
    jzg_city: 'pbr-assets/SM_JZG_Landmark_JzgCity.glb',
    danyang_city: 'pbr-assets/SM_JZG_Landmark_DanyangCity.glb',
    sansheng_pass: 'pbr-assets/SM_JZG_Landmark_SanshengPass.glb',
    hexi_pass: 'pbr-assets/SM_JZG_Landmark_HexiPass.glb',
    qiaotou_fort: 'pbr-assets/SM_JZG_Landmark_QiaotouFort.glb'
  };
  if (root.WAR_BASE_MAP) {
    root.WAR_BASE_MAP.landmarks.forEach(function (lm) {
      var cat = (lm.kind === 'capital' || lm.kind === 'pass') ? '主城雄关' : '古镇地标';
      var pbrFile = LANDMARK_PBR_FILES[lm.id];
      if (pbrFile) {
        ASSET_CATALOG.push({
          id: 'town_' + lm.id,
          kind: 'glb',
          file: pbrFile,
          landmark: lm,
          factionTint: !!(lm.kind === 'capital' || lm.kind === 'pass'),
          name: lm.name + ' (PBR)',
          category: cat,
          desc: lm.desc || ''
        });
      } else {
        ASSET_CATALOG.push({ id: 'town_' + lm.id, kind: 'landmark', landmark: lm, name: lm.name, category: cat, desc: lm.desc || '' });
      }
    });
  }

  // 本地资产包可复用街巷与战场工事组件（已全部升级为 PBR GLB）
  var PROP_PBR_META = {
    village_well: { file: 'pbr-assets/SM_JZG_Prop_VillageWell.glb', desc: '八角青石井栏、翡翠深井水、木架辘轳水桶与曲面青瓦井棚' },
    cloth_stall: { file: 'pbr-assets/SM_JZG_Prop_ClothStall.glb', desc: '实木货架、粗布斜棚、釉陶酒罐布匹与红灯笼' },
    wood_stack: { file: 'pbr-assets/SM_JZG_Prop_WoodStack.glb', desc: '青石垫底、分层原木柴垛、树桩与精钢劈柴斧' },
    dry_stone_edge: { file: 'pbr-assets/SM_JZG_Prop_DryStoneEdge.glb', desc: '错缝干砌青石矮围、压顶石板与两端石柱墩' },
    tactical_barricade: { file: 'pbr-assets/SM_JZG_Prop_Barricade.glb', desc: '包铁横梁、交叉削尖木桩与百炼精钢锋刺拒马' },
    beacon_brazier: { file: 'pbr-assets/SM_JZG_Prop_BeaconBrazier.glb', combatFx: 'brazier', desc: '八角青石座、四足青铜烽火大盆与跃动炽焰（支持火焰火星动态效果）' }
  };
  if (root.WAR_SETTLEMENT_PROPS && root.WAR_SETTLEMENT_PROPS.models) {
    Object.keys(root.WAR_SETTLEMENT_PROPS.models).forEach(function (pid) {
      var p = root.WAR_SETTLEMENT_PROPS.models[pid];
      var pm = PROP_PBR_META[pid];
      if (pm) {
        ASSET_CATALOG.push({
          id: 'prop_' + pid, propId: pid, kind: 'glb', file: pm.file, combatFx: pm.combatFx || null,
          name: p.name + ' (PBR)', category: '街巷工事组件', desc: pm.desc
        });
      } else {
        ASSET_CATALOG.push({ id: 'prop_' + pid, propId: pid, kind: 'prop', name: p.name, category: '街巷工事组件', desc: '本地可复用场景原语组件' });
      }
    });
  }

  // 原经济地图全部现代地标、现代/新中式楼房与玩家经营建筑（全面抽取并进化为 PBR GLB）
  [
    { id: 'econ_post', file: 'pbr-assets/SM_JZG_Econ_PostOffice.glb', category: '经济现代地标', name: '荆紫关邮局 (PBR)', desc: '两层现代涂料小楼、邮政绿门头金字牌匾与标志性圆柱绿邮筒' },
    { id: 'econ_teahouse', file: 'pbr-assets/SM_JZG_Econ_Teahouse.glb', category: '经济现代地标', name: '古镇三层茶楼 (PBR)', desc: '三层高耸木构茶楼、二楼回廊暖窗、大红「茶」字高杆幌子与露天茶桌' },
    { id: 'econ_barber', file: 'pbr-assets/SM_JZG_Econ_Barber.glb', category: '经济现代地标', combatFx: 'barber', name: '小马顶点理发店 (PBR)', desc: '两层玻璃橱窗现代理发店、红白条纹雨棚与旋转红白蓝转灯' },
    { id: 'econ_station', file: 'pbr-assets/SM_JZG_Econ_Station.glb', category: '经济现代地标', name: '荆紫关客车站 (PBR)', desc: '现代化客运站房、悬挑钢架候车雨棚与进站城际大客车' },
    { id: 'econ_gov', file: 'pbr-assets/SM_JZG_Econ_TownHall.glb', category: '经济现代地标', name: '镇政府大楼 (PBR)', desc: '三层规整办公主楼、青石台阶、广场国旗杆与松柏绿化' },
    { id: 'econ_clinic', file: 'pbr-assets/SM_JZG_Econ_Clinic.glb', category: '经济现代地标', name: '镇卫生院 (PBR)', desc: '洁白两层医务大楼、翡翠绿门厅与屋顶红十字标志' },
    { id: 'econ_school', file: 'pbr-assets/SM_JZG_Econ_School.glb', category: '经济现代地标', name: '第一小学 (PBR)', desc: '三层暖赭教学楼、塑胶红跑道绿茵操场与校园旗台' },

    { id: 'econ_modern_shop', file: 'pbr-assets/SM_JZG_Econ_ModernShop.glb', category: '现代与新中式', name: '现代临街商楼 (PBR)', desc: '三层现代商住楼、整面落地玻璃门脸、彩色雨棚、招牌与屋顶水箱空调' },
    { id: 'econ_modern_house', file: 'pbr-assets/SM_JZG_Econ_ModernHouse.glb', category: '现代与新中式', name: '现代小洋楼住宅 (PBR)', desc: '两层现代民居、悬挑玻璃阳台、前院矮墙与停放家用轿车' },
    { id: 'econ_modern_factory', file: 'pbr-assets/SM_JZG_Econ_ModernFactory.glb', category: '现代与新中式', name: '现代彩钢厂房 (PBR)', desc: '工业压型彩钢墙身与蓝灰坡顶、卷帘装卸门、高排烟囱与货箱' },
    { id: 'econ_xinzhong_shop', file: 'pbr-assets/SM_JZG_Econ_XinzhongShop.glb', category: '现代与新中式', name: '新中式商业楼 (PBR)', desc: '白墙石基、大落地窗配竖向暖木格栅、深灰金属坡顶与门前翠竹景石' },
    { id: 'econ_xinzhong_villa', file: 'pbr-assets/SM_JZG_Econ_XinzhongVilla.glb', category: '现代与新中式', name: '新中式合院别墅 (PBR)', desc: '退台两层白墙灰顶新中式院墅、落地窗、庭院老松与假山景石' },

    { id: 'econ_home', file: 'pbr-assets/SM_JZG_Econ_Home.glb', category: '经济玩家建筑', name: '古镇瓦房民居 (PBR)', desc: '白墙黛瓦马头墙瓦房、屋后砖烟囱、前院围墙、石水缸与庭树' },
    { id: 'econ_inn', file: 'pbr-assets/SM_JZG_Econ_Inn.glb', category: '经济玩家建筑', name: '古镇四合院民宿 (PBR)', desc: '正房东西厢房合院、朱漆门楼、红灯笼金字招牌与天井古松' },
    { id: 'econ_grocery', file: 'pbr-assets/SM_JZG_Econ_Grocery.glb', category: '经济玩家建筑', name: '古镇杂货铺 (PBR)', desc: '两层马头墙老杂货铺、敞口木柜台、金匾幌子与门前果蔬货箱' },
    { id: 'econ_flower', file: 'pbr-assets/SM_JZG_Econ_FlowerShop.glb', category: '经济玩家建筑', name: '古镇花店 (PBR)', desc: '暖粉白灰墙两层花铺、挑廊木窗与门前缤纷木盆花架' },
    { id: 'econ_cafe', file: 'pbr-assets/SM_JZG_Econ_Cafe.glb', category: '经济玩家建筑', name: '古镇咖啡馆 (PBR)', desc: '暖赭灰墙木构咖啡茶歇馆、深木雨棚与门前露天圆桌' },
    { id: 'econ_diner', file: 'pbr-assets/SM_JZG_Econ_Diner.glb', category: '经济玩家建筑', name: '古镇饭馆酒楼 (PBR)', desc: '两层临街酒楼、双红灯笼、后厨砖烟囱与门前蒸笼食桌' },
    { id: 'econ_farmshop', file: 'pbr-assets/SM_JZG_Econ_FarmShop.glb', category: '经济玩家建筑', name: '农产土特产店 (PBR)', desc: '绿瓦青檐农产铺、商旗幌子与门口满装土特产麻袋' },
    { id: 'econ_workshop', file: 'pbr-assets/SM_JZG_Econ_Workshop.glb', category: '经济玩家建筑', name: '手工作坊 (PBR)', desc: '暖赭长条工坊、高耸青砖烟囱、门口粮袋与包铁木桶' },
    { id: 'econ_depot', file: 'pbr-assets/SM_JZG_Econ_Depot.glb', category: '经济玩家建筑', name: '商贸货栈 (PBR)', desc: '高大青石仓房、双扇厚木大门、堆叠货箱麻袋与运货板车' },
    { id: 'econ_ranch_coop', file: 'pbr-assets/SM_JZG_Econ_Coop.glb', category: '经济玩家建筑', name: '生态养鸡场 (PBR)', desc: '红瓦木鸡舍、竹木围栏鸡场、五只红冠白鸡与鲜蛋篮' },
    { id: 'econ_ranch_pigpen', file: 'pbr-assets/SM_JZG_Econ_Pigpen.glb', category: '经济玩家建筑', name: '生态石砌猪圈 (PBR)', desc: '青石矮墙圈舍、后排瓦棚、粉猪群与木质食槽' },
    { id: 'econ_ranch_pond', file: 'pbr-assets/SM_JZG_Econ_FishPond.glb', category: '经济玩家建筑', name: '荷塘鱼塘 (PBR)', desc: '青石塘岸、翡翠反光水面、翠绿荷叶粉荷、亲水木栈台与鱼篓' }
  ].forEach(function (ec) {
    ASSET_CATALOG.push({
      id: ec.id, kind: 'glb', file: ec.file, combatFx: ec.combatFx || null,
      name: ec.name, category: ec.category, desc: ec.desc
    });
  });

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
