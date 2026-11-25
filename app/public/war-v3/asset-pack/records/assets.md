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
