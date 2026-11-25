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
      roles: ['capital_wall', 'pass_wall'], dimsM: [8.0, 6.17, 4.6], minY: -0.35, fitRatio: 1.0, mapPool: false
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
      roles: ['tree_pine'], dimsM: [4.32, 5.65, 4.3], minY: -0.25, fitRatio: 1.0, mapPool: true
    },
    {
      id: 'pbr_rock', name: '秦岭天然灰岩', category: '自然生态',
      file: BASE_PATH + 'SM_JZG_LimestoneRock.glb',
      roles: ['rock_limestone'], dimsM: [3.22, 1.33, 3.22], minY: -0.2, fitRatio: 1.0, mapPool: true
    },
    {
      id: 'site_pass', name: '桥头关隘 (PBR)', category: '战场据点',
      file: 'assets/pass.glb',
      roles: ['site_pass'], dimsM: [16.96, 10.48, 7.6], minY: -0.35, fitRatio: 0.95, mapPool: false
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
      roles: ['town'], dimsM: [13.75, 5.79, 12.0], minY: -0.35, fitRatio: 0.94, mapPool: false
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
      roles: ['site_camp'], dimsM: [13.0, 6.77, 13.63], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'site_capital', name: '帅府城池 (PBR)', category: '战场据点',
      file: 'assets/capital.glb',
      roles: ['capital'], dimsM: [18.42, 9.38, 18.45], minY: -0.35, fitRatio: 0.96, mapPool: false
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
      roles: ['build_camp'], dimsM: [11.6, 6.11, 12.23], minY: -0.35, fitRatio: 0.94, mapPool: false
    },
    {
      id: 'build_fort', name: '要塞军堡（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Fort_01.glb',
      roles: ['fort'], dimsM: [13.15, 6.61, 13.47], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'build_watchtower', name: '箭楼哨塔（地块营建 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_Watchtower_01.glb',
      roles: ['build_watchtower'], dimsM: [7.18, 8.95, 6.8], minY: -0.35, fitRatio: 0.90, mapPool: false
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
      roles: ['build_courtyard'], dimsM: [11.6, 5.02, 11.83], minY: -0.35, fitRatio: 0.93, mapPool: false
    },
    {
      id: 'build_city', name: '玩家筑城重镇（大型地块 PBR）', category: '营建建筑',
      file: BASE_PATH + 'SM_JZG_Build_City_01.glb',
      roles: ['city'], dimsM: [18.83, 9.56, 18.85], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_shanshan', name: '山陕会馆 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Shanshan.glb',
      roles: ['landmark_shanshan'], dimsM: [14.8, 8.56, 15.6], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_yuwang', name: '禹王宫 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Yuwang.glb',
      roles: ['landmark_yuwang'], dimsM: [13.4, 6.12, 14.67], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_wanshou', name: '万寿宫 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Wanshou.glb',
      roles: ['landmark_wanshou'], dimsM: [13.4, 6.12, 14.67], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_pinglang', name: '平浪宫 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Pinglang.glb',
      roles: ['landmark_pinglang'], dimsM: [14.2, 8.47, 15.47], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_henan', name: '河南会馆 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Henan.glb',
      roles: ['landmark_henan'], dimsM: [13.2, 6.1, 14.47], minY: -0.35, fitRatio: 0.95, mapPool: false
    },
    {
      id: 'landmark_chenghuang', name: '城隍庙 (PBR)', category: '古镇地标',
      file: BASE_PATH + 'SM_JZG_Landmark_Chenghuang.glb',
      roles: ['landmark_chenghuang'], dimsM: [14.4, 8.5, 15.67], minY: -0.35, fitRatio: 0.95, mapPool: false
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
      roles: ['landmark_bailang_city'], dimsM: [19.59, 10.25, 19.59], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_jzg_city', name: '荆紫关城 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_JzgCity.glb',
      roles: ['landmark_jzg_city'], dimsM: [19.59, 10.25, 19.59], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_danyang_city', name: '丹阳城 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_DanyangCity.glb',
      roles: ['landmark_danyang_city'], dimsM: [19.59, 10.25, 19.59], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_sansheng_pass', name: '三省关 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_SanshengPass.glb',
      roles: ['landmark_sansheng_pass'], dimsM: [15.35, 11.09, 8.2], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_hexi_pass', name: '丹江西关 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_HexiPass.glb',
      roles: ['landmark_hexi_pass'], dimsM: [16.47, 11.09, 8.2], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'landmark_qiaotou_fort', name: '荆关桥头关 (PBR)', category: '主城雄关',
      file: BASE_PATH + 'SM_JZG_Landmark_QiaotouFort.glb',
      roles: ['landmark_qiaotou_fort'], dimsM: [16.47, 11.09, 8.2], minY: -0.35, fitRatio: 0.96, mapPool: false
    },
    {
      id: 'unit_spear', name: '枪兵方阵 (PBR)', category: '作战兵种',
      file: 'assets/unit_spear.glb',
      roles: ['unit_spear'], dimsM: [3.6, 3.23, 4.23], minY: -0.14, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'unit_cavalry', name: '骑兵突击队 (PBR)', category: '作战兵种',
      file: 'assets/unit_cavalry.glb',
      roles: ['unit_cavalry'], dimsM: [3.6, 2.78, 4.39], minY: -0.14, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'unit_archer', name: '弓兵射阵 (PBR)', category: '作战兵种',
      file: 'assets/unit_archer.glb',
      roles: ['unit_archer'], dimsM: [3.6, 2.11, 2.95], minY: -0.14, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'unit_siege', name: '攻城冲车 (PBR)', category: '作战兵种',
      file: 'assets/unit_siege.glb',
      roles: ['unit_siege'], dimsM: [3.6, 3.48, 4.8], minY: -0.14, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'unit_banner', name: '行军军旗 (PBR)', category: '作战兵种',
      file: 'assets/unit_banner.glb',
      roles: ['unit_banner'], dimsM: [3.83, 4.77, 3.3], minY: -0.14, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'prop_village_well', name: '八角石井 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_VillageWell.glb',
      roles: ['prop_village_well'], dimsM: [3.13, 3.36, 2.96], minY: -0.18, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'prop_cloth_stall', name: '布棚货摊 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_ClothStall.glb',
      roles: ['prop_cloth_stall'], dimsM: [3.53, 3.14, 2.47], minY: -0.15, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'prop_wood_stack', name: '柴垛 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_WoodStack.glb',
      roles: ['prop_wood_stack'], dimsM: [4.0, 1.65, 1.75], minY: -0.12, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'prop_dry_stone_edge', name: '青石矮围 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_DryStoneEdge.glb',
      roles: ['prop_dry_stone_edge'], dimsM: [4.12, 1.6, 1.12], minY: -0.14, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'prop_tactical_barricade', name: '拒马鹿砦 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_Barricade.glb',
      roles: ['prop_tactical_barricade'], dimsM: [3.4, 2.1, 2.58], minY: -0.12, fitRatio: 1.0, mapPool: false
    },
    {
      id: 'prop_beacon_brazier', name: '烽火铜盆 (PBR)', category: '街巷工事组件',
      file: BASE_PATH + 'SM_JZG_Prop_BeaconBrazier.glb',
      roles: ['prop_beacon_brazier'], dimsM: [2.64, 2.99, 2.64], minY: -0.16, fitRatio: 1.0, mapPool: false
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
    version: 3,
    basePath: BASE_PATH,
    assets: ASSETS,
    get: get,
    forRole: forRole,
    computePose: computePose
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WAR_BUILDING_ASSETS = api;
})(typeof window === 'undefined' ? globalThis : window);
