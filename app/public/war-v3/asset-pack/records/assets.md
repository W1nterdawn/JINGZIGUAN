# 聚落场景资产工作记录

## 设计与实现

- 核对 V3 地块、道路偏移、静态场景批处理和原有高低模管线。新增八角石井、布棚货摊、柴垛和青石矮围四组独立模型，可跨场景复用。
- 资产只描述原语、颜色和边界。V3 场景复用原有几何体适配器与分块批处理。
- 仅在民居、铺面或农舍附近的安全空隙布置景物。地形、现有产权、建设地块、道路边界及变形后地块的包围检查参与选址。模型朝向道路，坐标种子固定。
- 建设空地高亮随占用变化刷新，滤掉已占用的格子并保持开关状态。

## 验证

- 运行 `node --check` 检查场景与资产入口。
- 运行 `node app/public/war-v3/asset-pack/verify.cjs` 核验清单、四组建模原语、有效尺寸、包围半径、调用重现性与非法标识行为。
- 浏览器画面复核由整合验收负责。


## PBR 建筑混搭与资产库全量恢复

- 新增 `buildings-manifest.json` 与 `building-assets.js`，注册 10 组标准 PBR GLB 资产，并补充拒马鹿砦（`tactical_barricade`）与烽火铜盆（`beacon_brazier`）两组可复用工事原语。
- 在 `war-scene.js` 中按秦川、楚水、商洛三大阵营比例将 PBR 建筑与原有连排商铺、合院、据点模型混搭渲染；修复 `rebuildLandmarks` 释放 `spatialMesh` 分组时的异常，确保主城、关隘、集市与 PBR 建筑完整可见。
- 在 `war-data.js` 恢复并补齐 58 项展台资产（PBR 精模、战场据点、地块营建建筑、主城雄关、古镇地标与街巷工事组件）。

## 非 PBR 建筑全面升级覆盖（36 组标准 PBR GLB）

- 扩充 `art-lab/scripts/pbr-textures.js` 至 23 套实测程序化 PBR 材质贴图（新增孔雀绿/霁蓝/明黄/朱红四色琉璃筒瓦、苫草茅顶、夯土、青石方砖广场、古铜鎏金、炭火余烬、可换色阵营锦布 `M_faction_cloth`、粗布货棚、暖赭/朱红灰墙），全部通过 PBR 自动化贴图 QA。
- 新增 `art-lab/scripts/upgrade-pbr-buildings.js`，将展台与资产包中全部 36 组非 PBR 建筑全面升级为自包含标准 PBR glTF 2.0 `.glb`：
  - 14 组战场据点直接覆盖 `app/public/war-v3/assets/*.glb` 并刷新 `assets/manifest.json`（保留 5 组作战兵种）。
  - 8 组营建建筑输出为 `app/public/war-v3/pbr-assets/SM_JZG_Build_*.glb`。
  - 8 组古镇地标与 6 组主城雄关输出为 `app/public/war-v3/pbr-assets/SM_JZG_Landmark_*.glb`。
- 同步更新 `buildings-manifest.json`、`building-assets.js`（共 46 组 PBR 资产）、`war-data.js`、`glb-loader.js`（支持 `baseColorFactor`/`emissiveFactor`）及展台阵营换色逻辑；在 `http://127.0.0.1:3083/war-v3/?mode=viewer` 完整预览全部 58 项模型资源。

## 兵种战斗特效、6 组小模型与 24 组经济地图建筑全量 PBR 进化（82 项 100% PBR）

- 扩充 `art-lab/scripts/pbr-textures.js` 至 32 套全通过 QA 的 PBR 贴图（新增扎甲、皮甲、精钢刃、战马毛皮、暖色人物皮肤、现代玻璃幕墙、现代水泥涂料、压型彩钢板、翡翠反光水面）。
- 新增 `art-lab/scripts/upgrade-pbr-units-props.js`：
  - 重塑全部 5 组作战兵种并覆盖 `app/public/war-v3/assets/unit_*.glb`（`unit_spear` / `unit_cavalry` / `unit_archer` / `unit_siege` / `unit_banner`），导出含武器、士兵、战马、撞木、分节战旗的多节点 glTF 层级；升级 `glb-loader.js` 支持多节点层级解析。
  - 在 `?mode=viewer` 展台新增「战斗效果」实时开关（`war-scene.js` + `index.html`），实现枪阵齐刺光弧与冲击波、骑兵奔袭挑枪与尘土、弓阵齐射 12 支抛物箭雨、冲车撞木轰击与火星碎屑、大纛波浪飘动与士气光环、烽火铜盆跃动火焰火星、理发店转灯旋转。
  - 将 6 组街巷工事小模型（八角石井、布棚货摊、柴垛、青石矮围、拒马鹿砦、烽火铜盆）全部升级为 PBR GLB（`SM_JZG_Prop_*.glb`），同时完整保留 `settlement-props.js` 原语兼容。
- 新增 `art-lab/scripts/upgrade-pbr-econ-buildings.js`：将原经济地图 `town3d.js` 中 7 组现代地标、5 组现代/新中式建筑与 12 组玩家经营建筑共 24 组模型全部抽取并进化为 PBR GLB（`SM_JZG_Econ_*.glb`）。
- 更新 `buildings-manifest.json` 与 `building-assets.js`（version 3，共 81 组 PBR 资产，新增项均标记 `mapPool: false` 不干扰主战场）与 `war-data.js`（共 82 项 100% `kind: 'glb'`），并通过 `verify.cjs`、全量 GLB 结构校验与 `npm --prefix app test`。

## MAP-MODEL-GAPS.md 全量缺口模型补齐（新增 28 组，共 110 项 100% PBR）

- 新增 `art-lab/scripts/upgrade-pbr-map-gaps.js`，按 `MAP-MODEL-GAPS.md` 清单一次性补齐 28 组 PBR GLB（QA 报告保存于 `pbr-assets/gaps-qa-report.json`）：
  - 5 组缺失经济地标：`wudang`（武当山道观山门）、`quanzhuang`（全庄村委会）、`huigou`（会沟完全小学）、`school4`（第四中心小学）、`fengying`（冯营广场）。
  - 4 组模块化桥梁部件：`bridge_deck`、`bridge_pier`、`bridge_railing`、`bridge_ramp`（支持任意长度无缝拼接）。
  - 3 组渡口与河船：`ferry_steps`、`ferry_pier`、`river_boat`（3 节点含独立双桨，支持随波划桨动效）。
  - 4 组街巷与河岸：`street_archway`、`street_lamp`、`tree_willow`（7 节点风动垂柳）、`tree_broadleaf`。
  - 10 组农作物生长阶段：`crop_seedling`（共享幼苗）、`crop_sprout`（共享生长期）及白萝卜/番茄/罂粟/浆果/瓜/菊花/玉米/烟草 8 种成熟作物。
  - 2 组远景轮廓骨骼角色：`actor_pedestrian`（6 节点步行摆臂迈腿动作）、`actor_bird`（3 节点大翼展振翅动作）。
- 扩展 `war-scene.js` 展台动画分支（`boat` / `willow` / `walk` / `flap`），同步更新 `war-data.js`（110 项全量展台目录）、`buildings-manifest.json` 与 `building-assets.js`（version 4，共 109 组注册 PBR 资产，`mapPool: false`）。

## 主城/会馆/营寨扩容去拥挤 + 14 组多类型路网 PBR 套件（共 124 项 100% PBR）

- 新增第 33 套 PBR 材质 `asphalt_road`（省道深灰沥青柏油细骨料 + 轮迹粗糙度变化），全部 33 套材质通过贴图 QA。
- 扩容优化 `art-lab/scripts/upgrade-pbr-buildings.js` 中 20 组偏小拥挤的复合建筑尺度与内部间距：三座主城（`白浪城`/`荆紫关城`/`丹阳城`）由 19.6m 扩展至 **32.4m × 32.4m**，`玩家筑城重镇` 扩至 **30.1m**，`帅府城池` 扩至 **29.2m**，三座雄关与桥头关扩至 **21.9m–23.2m**，六大会馆庙宇扩至 **18–21.6m**，军营/要塞/驿站/三进合院同步留足开敞广场与屋檐安全间距。
- 新增 `art-lab/scripts/upgrade-pbr-roads.js`，对齐地图 5 类真实路网输出 14 组模块化路网 PBR GLB（`SM_JZG_Road_*.glb`，QA 报告 `pbr-assets/roads-qa-report.json`）：5 类直道节段（古街/省道/村镇水泥/古镇里巷/乡野土路）、4 类路口弯道、秦岭盘山阶梯、石拱过水涵洞、沿江青石驳岸、省道指路里程牌、公路波形防撞护栏。
- 同步更新 `buildings-manifest.json`、`building-assets.js`（version 5，共 123 组注册资产，`mapPool: false`）与 `war-data.js`（124 项全量 PBR 展台目录），未改动任何游戏核心代码。
