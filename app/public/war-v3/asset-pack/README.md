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

## 2. 高精度 PBR 建筑与生态资产（`building-assets.js`）
将 `../pbr-assets/` 下的 10 组标准 glTF 2.0（`.glb`，内嵌 BaseColor / Normal / ORM 贴图）封装为统一注册表，供 V3 主战争地图与独立战场直接按 `InstancedMesh` 批处理复用。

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
