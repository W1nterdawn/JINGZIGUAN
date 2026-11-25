# 荆紫关 V3 本地可复用建筑与街巷资产包

本目录沉淀了可跨场景直接复用的两部分资产：

## 1. 街巷与战场工事原语（`settlement-props.js`）
含八角石井、布棚货摊、柴垛、青石矮围，以及战场可复用的拒马鹿砦（`tactical_barricade`）与烽火铜盆（`beacon_brazier`）。模型沿本地 XZ 平面摆放，Y 轴向上，原点位于地面中心，正面朝向 +Z。

- [原语清单](manifest.json)
- [可移植建模源码](settlement-props.js)

```js
pack.draw('tactical_barricade', {
  box(x, y, z, width, height, depth, color, yaw) {},
  cyl(x, y, z, radius, height, color, sides) {},
  roof(x, y, z, width, depth, rise, color, eaveLift) {}
});
```

## 2. 高精度 PBR 建筑、兵种、路网与生态资产（`building-assets.js`）
将 `../pbr-assets/` 与 `../assets/` 下的 **123 组标准 glTF 2.0（`.glb`）** 资产（内嵌 33 套程序化 BaseColor / Normal / ORM 贴图）封装为统一注册表，供 V3 资产展台（`?mode=viewer`，含 64m 地形样本共 **124 项全量 PBR 模型**）、主战争地图与经济地图复用：

- 原有 10 组标杆 PBR 建筑与生态模型
- 14 组战场据点 + 8 组营建建筑 + 14 组古镇地标与主城雄关（36 组全面升级，主城/雄关/会馆/营寨等已扩容优化内部建筑间距）
- 5 组多节点骨骼化作战兵种（展台支持实时战斗动作与 3D 粒子/光效预览）
- 6 组街巷工事小模型 PBR 升级版（八角石井、布棚货摊、柴垛、青石矮围、拒马鹿砦、烽火铜盆）
- 24 组原经济地图现代地标、现代/新中式楼房与玩家经营建筑
- 28 组 `MAP-MODEL-GAPS.md` 地图补齐资产：5 组缺失经济地标（`wudang`/`quanzhuang`/`huigou`/`school4`/`fengying`）、模块化桥梁 4 件套、渡口与乌篷河船 3 件套、街巷牌楼/灯杆/垂柳/阔叶树 4 件套、农作物共享幼苗/生长期与 8 种成熟作物 10 件套、骨骼化行人与飞鸟 2 件套
- 14 组多类型模块化路网与基础设施套件：古街青石板/省道沥青/村镇水泥/古镇里巷/乡野夯土 5 类直道、古街/省道十字/丁字/90°弯道、秦岭盘山阶梯、石拱涵洞、沿江驳岸、交通指路里程牌与公路防撞护栏

- [PBR 建筑清单](buildings-manifest.json)
- [建筑注册与姿态适配源码](building-assets.js)

```js
// 按角色查找建筑资产并计算贴合地块的变换矩阵
var spec = window.WAR_BUILDING_ASSETS.forRole('camp'); // pbr_camp -> SM_JZG_CampCompound_01.glb
var matrix = window.WAR_BUILDING_ASSETS.computePose(THREE, spec.id, {
  x: worldX, y: groundY, z: worldZ, r: yaw, sx: lotWidth, sz: lotDepth
});
```

## 校验

- [模型完整性验证](verify.cjs)
- [工作记录](records/)

```powershell
node app/public/war-v3/asset-pack/verify.cjs
```
