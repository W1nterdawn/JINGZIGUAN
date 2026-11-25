/* Reusable PBR building and environment asset registry for Jingziguan V3 and external scenes. */
(function (root) {
  'use strict';

  var BASE_PATH = 'pbr-assets/';
  var ASSETS = [
    {
      id: 'pbr_camp', name: '军营大寨群', category: '军事营寨',
      file: BASE_PATH + 'SM_JZG_CampCompound_01.glb',
      roles: ['camp'], dimsM: [12.2, 6.93, 12.72], minY: -0.35, fitRatio: 0.94, mapPool: true
    },
    {
      id: 'pbr_watchtower', name: '木构飞檐哨塔箭楼', category: '军事城防',
      file: BASE_PATH + 'SM_JZG_Watchtower_01.glb',
      roles: ['watchtower'], dimsM: [6.2, 9.73, 6.2], minY: -0.35, fitRatio: 0.88, mapPool: true
    },
    {
      id: 'pbr_granary', name: '双气楼屯粮仓', category: '后勤仓廪',
      file: BASE_PATH + 'SM_JZG_Granary_01.glb',
      roles: ['granary'], dimsM: [11.05, 6.33, 7.8], minY: -0.35, fitRatio: 0.94, mapPool: true
    },
    {
      id: 'pbr_city_gate', name: '荆紫关石拱城门', category: '城防关隘',
      file: BASE_PATH + 'SM_JZG_CityGate_01_LOD1.glb',
      fileLod0: BASE_PATH + 'SM_JZG_CityGate_01_LOD0.glb',
      roles: ['pass', 'capital_gate'], dimsM: [14.1, 14.01, 7.7], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'pbr_city_wall', name: '8m 模块化城墙', category: '城防关隘',
      file: BASE_PATH + 'SM_JZG_CityWall_8m_LOD1.glb',
      fileLod0: BASE_PATH + 'SM_JZG_CityWall_8m_LOD0.glb',
      roles: ['capital_wall', 'pass_wall'], dimsM: [8, 6.17, 4.6], minY: -0.35, fitRatio: 1, mapPool: false
    },
    {
      id: 'pbr_shop_row', name: '古街二层商铺楼', category: '城镇街巷',
      file: BASE_PATH + 'SM_JZG_ShopRow_01.glb',
      roles: ['streetfront', 'relay', 'shop'], dimsM: [7.8, 7.98, 5.67], minY: -0.35, fitRatio: 0.94, mapPool: true
    },
    {
      id: 'pbr_courtyard_house', name: '豫鄂陕马头墙民居', category: '城镇民居',
      file: BASE_PATH + 'SM_JZG_CourtyardHouse_01_LOD1.glb',
      fileLod0: BASE_PATH + 'SM_JZG_CourtyardHouse_01_LOD0.glb',
      roles: ['homestead', 'courtyard', 'hamlet'], dimsM: [8.69, 8.03, 8.35], minY: -0.35, fitRatio: 0.93, mapPool: true
    },
    {
      id: 'pbr_cottage', name: '秦岭乡野农舍', category: '乡野农舍',
      file: BASE_PATH + 'SM_JZG_Cottage_01.glb',
      roles: ['farmstead', 'village'], dimsM: [7.77, 5.36, 6.47], minY: -0.35, fitRatio: 0.92, mapPool: true
    },
    {
      id: 'pbr_pine', name: '秦岭老松', category: '自然生态',
      file: BASE_PATH + 'SM_JZG_QinlingPine.glb',
      roles: ['tree_pine'], dimsM: [4.32, 5.65, 4.3], minY: -0.25, fitRatio: 1, mapPool: true
    },
    {
      id: 'pbr_rock', name: '秦岭天然灰岩', category: '自然生态',
      file: BASE_PATH + 'SM_JZG_LimestoneRock.glb',
      roles: ['rock_limestone'], dimsM: [3.22, 1.33, 3.22], minY: -0.2, fitRatio: 1, mapPool: true
    },
    {
      id: 'site_pass', name: '桥头关隘 (PBR)', category: '战场据点',
      file: 'assets/pass.glb',
      roles: ['site_pass'], dimsM: [22.54, 11.3, 9.2], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'site_waterfort', name: '水寨 (PBR)', category: '战场据点',
      file: 'assets/waterfort.glb',
      roles: ['waterfort'], dimsM: [11.4, 8.93, 10.67], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_village', name: '屯粮庄 (PBR)', category: '战场据点',
      file: 'assets/village.glb',
      roles: ['site_village'], dimsM: [12.23, 5.66, 10.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_town', name: '驿站 (PBR)', category: '战场据点',
      file: 'assets/town.glb',
      roles: ['town'], dimsM: [18.6, 6.32, 16.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_house_cluster', name: '村落 (PBR)', category: '战场据点',
      file: 'assets/house_cluster.glb',
      roles: ['house_cluster'], dimsM: [11.74, 4.34, 9.8], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'site_mine', name: '兵甲铁坊 (PBR)', category: '战场据点',
      file: 'assets/mine.glb',
      roles: ['mine'], dimsM: [11.6, 7.2, 9.8], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_camp', name: '行军大营 (PBR)', category: '战场据点',
      file: 'assets/camp.glb',
      roles: ['site_camp'], dimsM: [18.4, 7.4, 19.07], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_capital', name: '帅府城池 (PBR)', category: '战场据点',
      file: 'assets/capital.glb',
      roles: ['capital'], dimsM: [29.18, 10.88, 29.18], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'site_outpost', name: '山寨烽燧 (PBR)', category: '战场据点',
      file: 'assets/outpost.glb',
      roles: ['outpost'], dimsM: [12.4, 11.79, 12.4], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'site_bastion', name: '双楼戍寨 (PBR)', category: '战场据点',
      file: 'assets/bastion.glb',
      roles: ['bastion'], dimsM: [12.2, 8.21, 7.8], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_muster', name: '集结校场 (PBR)', category: '战场据点',
      file: 'assets/muster.glb',
      roles: ['muster'], dimsM: [12.4, 6.79, 10.4], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_streetfront', name: '沿街铺面 (PBR)', category: '战场据点',
      file: 'assets/streetfront.glb',
      roles: ['site_streetfront'], dimsM: [9.8, 5.74, 7.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_homestead', name: '村居合院 (PBR)', category: '战场据点',
      file: 'assets/homestead.glb',
      roles: ['site_homestead'], dimsM: [9.2, 5.04, 8.52], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'site_farmstead', name: '田边农舍 (PBR)', category: '战场据点',
      file: 'assets/farmstead.glb',
      roles: ['site_farmstead'], dimsM: [8.8, 4.12, 7.8], minY: -0.35, fitRatio: 0.92, mapPool: false
    },
    {
      id: 'build_camp', name: '军营寨堡（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Camp_01.glb',
      roles: ['build_camp'], dimsM: [16.6, 6.75, 17.28], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'build_fort', name: '要塞军堡（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Fort_01.glb',
      roles: ['fort'], dimsM: [19.25, 7.42, 19.45], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'build_watchtower', name: '箭楼哨塔（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Watchtower_01.glb',
      roles: ['build_watchtower'], dimsM: [7.18, 8.95, 6.8], minY: -0.35, fitRatio: 0.9, mapPool: false
    },
    {
      id: 'build_granary', name: '屯粮仓廒（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Granary_01.glb',
      roles: ['build_granary'], dimsM: [11.62, 6.17, 9.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'build_workshop', name: '兵甲铁坊（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Workshop_01.glb',
      roles: ['workshop'], dimsM: [12.22, 5.85, 6.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'build_shop', name: '古镇连排商铺（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_ShopRow2_01.glb',
      roles: ['build_shop'], dimsM: [12.2, 5.84, 7.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'build_courtyard', name: '三进中式合院（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Courtyard3_01.glb',
      roles: ['build_courtyard'], dimsM: [15.8, 5.45, 16.03], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'build_city', name: '玩家筑城重镇（大型地块 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_City_01.glb',
      roles: ['city'], dimsM: [30.13, 11.05, 30.13], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_shanshan', name: '山陕会馆 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Shanshan.glb',
      roles: ['landmark_shanshan'], dimsM: [20, 9.48, 21.6], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_yuwang', name: '禹王宫 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Yuwang.glb',
      roles: ['landmark_yuwang'], dimsM: [18.4, 6.7, 20.27], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_wanshou', name: '万寿宫 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Wanshou.glb',
      roles: ['landmark_wanshou'], dimsM: [18.4, 6.7, 20.27], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_pinglang', name: '平浪宫 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Pinglang.glb',
      roles: ['landmark_pinglang'], dimsM: [19.2, 9.33, 21.07], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_henan', name: '河南会馆 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Henan.glb',
      roles: ['landmark_henan'], dimsM: [18, 6.65, 19.88], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_chenghuang', name: '城隍庙 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Chenghuang.glb',
      roles: ['landmark_chenghuang'], dimsM: [19.6, 9.39, 21.48], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_market', name: '集市 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Market.glb',
      roles: ['landmark_market'], dimsM: [14.2, 5.61, 9.6], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_sanshengbei', name: '一脚踏三省 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Sanshengbei.glb',
      roles: ['landmark_sanshengbei'], dimsM: [8.8, 7.15, 8.8], minY: -0.35, fitRatio: 0.92, mapPool: false
    },
    {
      id: 'landmark_bailang_city', name: '白浪城 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_BailangCity.glb',
      roles: ['landmark_bailang_city'], dimsM: [32.42, 11.6, 32.42], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_jzg_city', name: '荆紫关城 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_JzgCity.glb',
      roles: ['landmark_jzg_city'], dimsM: [32.42, 11.6, 32.42], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_danyang_city', name: '丹阳城 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_DanyangCity.glb',
      roles: ['landmark_danyang_city'], dimsM: [32.42, 11.6, 32.42], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_sansheng_pass', name: '三省关 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_SanshengPass.glb',
      roles: ['landmark_sansheng_pass'], dimsM: [21.85, 11.97, 9.8], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_hexi_pass', name: '丹江西关 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_HexiPass.glb',
      roles: ['landmark_hexi_pass'], dimsM: [23.19, 11.97, 9.8], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_qiaotou_fort', name: '荆关桥头关 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_QiaotouFort.glb',
      roles: ['landmark_qiaotou_fort'], dimsM: [23.19, 11.97, 9.8], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'unit_spear', name: '枪兵方阵 (PBR)', category: '作战兵种',
      file: 'assets/unit_spear.glb',
      roles: ['unit_spear'], dimsM: [3.6, 3.23, 4.23], minY: -0.14, fitRatio: 1, mapPool: false
    },
    {
      id: 'unit_cavalry', name: '骑兵突击队 (PBR)', category: '作战兵种',
      file: 'assets/unit_cavalry.glb',
      roles: ['unit_cavalry'], dimsM: [3.6, 2.78, 4.39], minY: -0.14, fitRatio: 1, mapPool: false
    },
    {
      id: 'unit_archer', name: '弓兵射阵 (PBR)', category: '作战兵种',
      file: 'assets/unit_archer.glb',
      roles: ['unit_archer'], dimsM: [3.6, 2.11, 2.95], minY: -0.14, fitRatio: 1, mapPool: false
    },
    {
      id: 'unit_siege', name: '攻城冲车 (PBR)', category: '作战兵种',
      file: 'assets/unit_siege.glb',
      roles: ['unit_siege'], dimsM: [3.6, 3.48, 4.8], minY: -0.14, fitRatio: 1, mapPool: false
    },
    {
      id: 'unit_banner', name: '行军军旗 (PBR)', category: '作战兵种',
      file: 'assets/unit_banner.glb',
      roles: ['unit_banner'], dimsM: [3.83, 4.77, 3.3], minY: -0.14, fitRatio: 1, mapPool: false
    },
    {
      id: 'prop_village_well', name: '八角石井 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_VillageWell.glb',
      roles: ['prop_village_well'], dimsM: [3.13, 3.36, 2.96], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'prop_cloth_stall', name: '布棚货摊 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_ClothStall.glb',
      roles: ['prop_cloth_stall'], dimsM: [3.53, 3.14, 2.47], minY: -0.15, fitRatio: 1, mapPool: false
    },
    {
      id: 'prop_wood_stack', name: '柴垛 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_WoodStack.glb',
      roles: ['prop_wood_stack'], dimsM: [4, 1.65, 1.75], minY: -0.12, fitRatio: 1, mapPool: false
    },
    {
      id: 'prop_dry_stone_edge', name: '青石矮围 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_DryStoneEdge.glb',
      roles: ['prop_dry_stone_edge'], dimsM: [4.12, 1.6, 1.12], minY: -0.14, fitRatio: 1, mapPool: false
    },
    {
      id: 'prop_tactical_barricade', name: '拒马鹿砦 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_Barricade.glb',
      roles: ['prop_tactical_barricade'], dimsM: [3.4, 2.1, 2.58], minY: -0.12, fitRatio: 1, mapPool: false
    },
    {
      id: 'prop_beacon_brazier', name: '烽火铜盆 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_BeaconBrazier.glb',
      roles: ['prop_beacon_brazier'], dimsM: [2.64, 2.99, 2.64], minY: -0.16, fitRatio: 1, mapPool: false
    },
    {
      id: 'econ_post', name: '荆紫关邮局 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_PostOffice.glb',
      roles: ['econ_post'], dimsM: [10.2, 7.85, 9.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_teahouse', name: '古镇三层茶楼 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_Teahouse.glb',
      roles: ['econ_teahouse'], dimsM: [10.6, 11.75, 10.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_barber', name: '小马顶点理发店 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_Barber.glb',
      roles: ['econ_barber'], dimsM: [9.8, 7.62, 9.4], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_station', name: '荆紫关客车站 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_Station.glb',
      roles: ['econ_station'], dimsM: [12.6, 4.95, 11.4], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'econ_gov', name: '镇政府大楼 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_TownHall.glb',
      roles: ['econ_gov'], dimsM: [13.4, 9.77, 12.2], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'econ_clinic', name: '镇卫生院 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_Clinic.glb',
      roles: ['econ_clinic'], dimsM: [10.6, 8.9, 9.8], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_school', name: '第一小学 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_School.glb',
      roles: ['econ_school'], dimsM: [14.32, 9.74, 13.6], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'econ_modern_shop', name: '现代临街商楼 (PBR)', category: '现代与新中式',
      file: BASE_PATH + 'SM_JZG_Econ_ModernShop.glb',
      roles: ['econ_modern_shop'], dimsM: [11.6, 10.9, 9.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_modern_house', name: '现代小洋楼住宅 (PBR)', category: '现代与新中式',
      file: BASE_PATH + 'SM_JZG_Econ_ModernHouse.glb',
      roles: ['econ_modern_house'], dimsM: [10.6, 7.85, 10.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_modern_factory', name: '现代彩钢厂房 (PBR)', category: '现代与新中式',
      file: BASE_PATH + 'SM_JZG_Econ_ModernFactory.glb',
      roles: ['econ_modern_factory'], dimsM: [12.6, 9.07, 9.8], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'econ_xinzhong_shop', name: '新中式商业楼 (PBR)', category: '现代与新中式',
      file: BASE_PATH + 'SM_JZG_Econ_XinzhongShop.glb',
      roles: ['econ_xinzhong_shop'], dimsM: [11.6, 9, 9.6], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_xinzhong_villa', name: '新中式合院别墅 (PBR)', category: '现代与新中式',
      file: BASE_PATH + 'SM_JZG_Econ_XinzhongVilla.glb',
      roles: ['econ_xinzhong_villa'], dimsM: [11.4, 8.35, 11.4], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_home', name: '古镇瓦房民居 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Home.glb',
      roles: ['econ_home'], dimsM: [9.6, 6.65, 9.6], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'econ_inn', name: '古镇四合院民宿 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Inn.glb',
      roles: ['econ_inn'], dimsM: [11.4, 5.08, 11.4], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_grocery', name: '古镇杂货铺 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Grocery.glb',
      roles: ['econ_grocery'], dimsM: [9.8, 7.92, 9.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_flower', name: '古镇花店 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_FlowerShop.glb',
      roles: ['econ_flower'], dimsM: [9.8, 7.92, 9.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_cafe', name: '古镇咖啡馆 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Cafe.glb',
      roles: ['econ_cafe'], dimsM: [9.8, 7.92, 9.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_diner', name: '古镇饭馆酒楼 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Diner.glb',
      roles: ['econ_diner'], dimsM: [9.8, 8.44, 9.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_farmshop', name: '农产土特产店 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_FarmShop.glb',
      roles: ['econ_farmshop'], dimsM: [9.8, 7.92, 9.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_workshop', name: '手工作坊 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Workshop.glb',
      roles: ['econ_workshop'], dimsM: [10.6, 8.58, 9.4], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_depot', name: '商贸货栈 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Depot.glb',
      roles: ['econ_depot'], dimsM: [10.8, 6.78, 9.8], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'econ_ranch_coop', name: '生态养鸡场 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Coop.glb',
      roles: ['econ_ranch_coop'], dimsM: [9.6, 4.4, 9.6], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'econ_ranch_pigpen', name: '生态石砌猪圈 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_Pigpen.glb',
      roles: ['econ_ranch_pigpen'], dimsM: [9.6, 3.6, 9.6], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'econ_ranch_pond', name: '荷塘鱼塘 (PBR)', category: '经济玩家建筑',
      file: BASE_PATH + 'SM_JZG_Econ_FishPond.glb',
      roles: ['econ_ranch_pond'], dimsM: [10.2, 1.61, 10.2], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'wudang', name: '武当山道观山门 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_Wudang.glb',
      roles: ['wudang', 'econ_wudang'], dimsM: [12.6, 8.31, 13.4], minY: -0.45, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'quanzhuang', name: '全庄村委会 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_Quanzhuang.glb',
      roles: ['quanzhuang', 'econ_quanzhuang'], dimsM: [12.6, 7.82, 11.8], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'huigou', name: '会沟完全小学 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_HuigouSchool.glb',
      roles: ['huigou', 'econ_huigou'], dimsM: [14.2, 7.55, 13], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'school4', name: '第四中心小学 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_School4.glb',
      roles: ['school4', 'econ_school4'], dimsM: [15.6, 10.15, 14.4], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'fengying', name: '冯营广场 (PBR)', category: '经济现代地标',
      file: BASE_PATH + 'SM_JZG_Econ_FengyingPlaza.glb',
      roles: ['fengying', 'econ_fengying'], dimsM: [14.8, 5.55, 14.8], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'bridge_deck', name: '青石桥面节段 (PBR)', category: '桥梁渡口河船',
      file: BASE_PATH + 'SM_JZG_Bridge_Deck_01.glb',
      roles: ['bridge_deck'], dimsM: [4, 2.15, 3.8], minY: -0.82, fitRatio: 1, mapPool: false
    },
    {
      id: 'bridge_pier', name: '分水青石桥墩 (PBR)', category: '桥梁渡口河船',
      file: BASE_PATH + 'SM_JZG_Bridge_Pier_01.glb',
      roles: ['bridge_pier'], dimsM: [1.75, 3.22, 5.74], minY: -2.2, fitRatio: 1, mapPool: false
    },
    {
      id: 'bridge_railing', name: '石桥雕花栏杆节段 (PBR)', category: '桥梁渡口河船',
      file: BASE_PATH + 'SM_JZG_Bridge_Railing_01.glb',
      roles: ['bridge_railing'], dimsM: [4.06, 1.54, 0.36], minY: -0.15, fitRatio: 1, mapPool: false
    },
    {
      id: 'bridge_ramp', name: '桥头引道坡道 (PBR)', category: '桥梁渡口河船',
      file: BASE_PATH + 'SM_JZG_Bridge_Ramp_01.glb',
      roles: ['bridge_ramp'], dimsM: [5.08, 2.11, 4.88], minY: -0.35, fitRatio: 1, mapPool: false
    },
    {
      id: 'ferry_steps', name: '渡口靠岸台阶 (PBR)', category: '桥梁渡口河船',
      file: BASE_PATH + 'SM_JZG_Ferry_Steps_01.glb',
      roles: ['ferry_steps'], dimsM: [5.22, 3.36, 5.47], minY: -0.75, fitRatio: 1, mapPool: false
    },
    {
      id: 'ferry_pier', name: '木构栈桥模块 (PBR)', category: '桥梁渡口河船',
      file: BASE_PATH + 'SM_JZG_Ferry_Pier_01.glb',
      roles: ['ferry_pier'], dimsM: [2.85, 4.55, 5.4], minY: -1.65, fitRatio: 1, mapPool: false
    },
    {
      id: 'river_boat', name: '丹江乌篷木船 (PBR)', category: '桥梁渡口河船',
      file: BASE_PATH + 'SM_JZG_RiverBoat_01.glb',
      roles: ['river_boat'], dimsM: [5.14, 1.74, 6.59], minY: -0.26, fitRatio: 1, mapPool: false
    },
    {
      id: 'street_archway', name: '古街四柱牌楼 (PBR)', category: '街巷与河岸',
      file: BASE_PATH + 'SM_JZG_Street_Archway_01.glb',
      roles: ['street_archway'], dimsM: [9, 7.47, 2.15], minY: -0.35, fitRatio: 1, mapPool: false
    },
    {
      id: 'street_lamp', name: '古街仿古灯杆 (PBR)', category: '街巷与河岸',
      file: BASE_PATH + 'SM_JZG_Street_Lamp_01.glb',
      roles: ['street_lamp'], dimsM: [1.56, 4.49, 0.84], minY: -0.25, fitRatio: 1, mapPool: false
    },
    {
      id: 'tree_willow', name: '丹江河岸垂柳 (PBR)', category: '街巷与河岸',
      file: BASE_PATH + 'SM_JZG_Tree_Willow_01.glb',
      roles: ['tree_willow'], dimsM: [4.63, 5.65, 3.41], minY: -0.35, fitRatio: 1, mapPool: false
    },
    {
      id: 'tree_broadleaf', name: '阔叶行道树 (PBR)', category: '街巷与河岸',
      file: BASE_PATH + 'SM_JZG_Tree_Broadleaf_01.glb',
      roles: ['tree_broadleaf'], dimsM: [4.36, 5.95, 4.04], minY: -0.25, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_seedling', name: '农作物共享幼苗 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Seedling.glb',
      roles: ['crop_seedling'], dimsM: [3.4, 0.61, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_sprout', name: '农作物共享生长期 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Sprout.glb',
      roles: ['crop_sprout'], dimsM: [3.4, 0.82, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_radish', name: '白萝卜成熟田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Radish.glb',
      roles: ['crop_radish'], dimsM: [3.4, 0.75, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_tomato', name: '番茄架成熟田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Tomato.glb',
      roles: ['crop_tomato'], dimsM: [3.4, 1.72, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_poppy', name: '罂粟花田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Poppy.glb',
      roles: ['crop_poppy'], dimsM: [3.4, 1.56, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_berry', name: '浆果灌丛田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Berry.glb',
      roles: ['crop_berry'], dimsM: [3.4, 1, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_melon', name: '瓜藤成熟田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Melon.glb',
      roles: ['crop_melon'], dimsM: [3.4, 0.79, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_chrys', name: '菊花田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Chrysanthemum.glb',
      roles: ['crop_chrys', 'crop_chrysanthemum'], dimsM: [3.4, 1.08, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_corn', name: '玉米成熟田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Corn.glb',
      roles: ['crop_corn'], dimsM: [3.4, 2.46, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'crop_tobacco', name: '烟草成熟田 (PBR)', category: '农作物生长阶段',
      file: BASE_PATH + 'SM_JZG_Crop_Tobacco.glb',
      roles: ['crop_tobacco'], dimsM: [3.4, 1.74, 3.4], minY: -0.18, fitRatio: 1, mapPool: false
    },
    {
      id: 'actor_pedestrian', name: '古镇行人（步行动作 PBR）', category: '行人与飞鸟',
      file: BASE_PATH + 'SM_JZG_Actor_Pedestrian.glb',
      roles: ['actor_pedestrian', 'walker'], dimsM: [0.84, 1.9, 0.8], minY: 0, fitRatio: 1, mapPool: false
    },
    {
      id: 'actor_bird', name: '丹江飞鸟（拍翅动作 PBR）', category: '行人与飞鸟',
      file: BASE_PATH + 'SM_JZG_Actor_Bird.glb',
      roles: ['actor_bird', 'bird'], dimsM: [4.08, 0.52, 2.44], minY: 0.82, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_old_straight', name: '古街青石板直道 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Old_Straight.glb',
      roles: ['road_old', 'road_old_straight'], dimsM: [4.96, 1.36, 4], minY: -0.3, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_main_straight', name: '省道沥青双车道直段 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Main_Straight.glb',
      roles: ['road_main', 'road_main_straight'], dimsM: [7.52, 1.16, 4], minY: -0.32, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_vmain_straight', name: '村镇水泥主街直段 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Vmain_Straight.glb',
      roles: ['road_vmain', 'road_vmain_straight'], dimsM: [6.3, 0.52, 4], minY: -0.32, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_lane_straight', name: '古镇砖石里巷直段 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Lane_Straight.glb',
      roles: ['road_lane', 'road_lane_straight'], dimsM: [3.24, 0.46, 4], minY: -0.28, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_track_straight', name: '乡野夯土车辙道直段 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Track_Straight.glb',
      roles: ['road_track', 'road_track_straight'], dimsM: [4.13, 0.62, 4], minY: -0.28, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_old_cross', name: '古街青石十字路口 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Old_Cross.glb',
      roles: ['road_old_cross'], dimsM: [7.22, 1.08, 7.22], minY: -0.3, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_main_cross', name: '省道沥青十字路口 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Main_Cross.glb',
      roles: ['road_main_cross'], dimsM: [10.4, 1.12, 10.4], minY: -0.32, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_main_tee', name: '省道沥青丁字路口 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Main_Tee.glb',
      roles: ['road_main_tee'], dimsM: [10.4, 1.22, 10.4], minY: -0.32, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_main_curve', name: '省道沥青 90° 弯道 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Main_Curve.glb',
      roles: ['road_main_curve'], dimsM: [8.86, 1.26, 8.85], minY: -0.32, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_mountain_steps', name: '秦岭盘山青石阶梯 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Mountain_Steps.glb',
      roles: ['road_mountain_steps', 'road_stairs'], dimsM: [3.46, 3.52, 6.04], minY: -0.35, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_culvert', name: '石拱过水路涵洞 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Culvert.glb',
      roles: ['road_culvert'], dimsM: [5.5, 2.83, 5.2], minY: -1.35, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_embankment', name: '沿江青石护岸驳岸 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Embankment.glb',
      roles: ['road_embankment', 'river_wall'], dimsM: [4, 3.52, 2.35], minY: -1.85, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_signpost', name: '省道指路牌与里程碑 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Signpost.glb',
      roles: ['road_signpost'], dimsM: [3.38, 4.08, 0.95], minY: -0.25, fitRatio: 1, mapPool: false
    },
    {
      id: 'road_guardrail', name: '公路波形防撞护栏 (PBR)', category: '多类型路网套件',
      file: BASE_PATH + 'SM_JZG_Road_Guardrail.glb',
      roles: ['road_guardrail'], dimsM: [4, 1.22, 0.56], minY: -0.22, fitRatio: 1, mapPool: false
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
    version: 5,
    basePath: BASE_PATH,
    assets: ASSETS,
    get: get,
    forRole: forRole,
    computePose: computePose
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WAR_BUILDING_ASSETS = api;
})(typeof window === 'undefined' ? globalThis : window);
