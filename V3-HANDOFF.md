# 荆紫关 V3 开发交接

适用于接手本仓库的开发者与协作者。玩法和本地启动说明见 [WAR.md](WAR.md)。V3 在 `main` 分支开发。Cloudflare 的 `jingziguan-v3` 使用自身的 SQLite Durable Object 与 R2 桶。首次启动从 Worker 密钥 `WAR_V3_BETA_ACCOUNTS` 的首条记录创建管理员，镇财政起始余额为 100,000 金币。后续启动读取已有 V3 存档。

## 当前交接点

- 战争地图使用河西、古镇、河东三大战区。districts-14 有 97 处预置战略建筑、248 处聚落建筑和 2281 块玩家可建设用地。三座主城继续各用 4×4 格。地形、河道、道路及历史地标来自仓库中的地图快照。
- 本地试玩模式打开战争页即使用固定测试角色，初始已参战，并有一座营地、兵力和少量军需。试玩状态可持续修改、重启后复用。已有参战存档沿用自己的状态。常规 V3 模式沿用经济地图的会话和正式参战规则。
- 已实现捐资、营建、募兵、调兵、出征、4×5 布阵、战斗回放、占领、供给与赛季结算。地图、据点和战场沿用经济地图的米白界面和图标。

经济地图的第 10 版地块优先沿街排出 2×2 格的建筑用地，路口余角留作公共空地。升级时，边界改变的产权按拆迁前估值结算，个人账本可查。合伙铺面和上市资产按持有份额分款。战场沿路重划涉及的玩家建筑按同类建筑造价退金币，缺少营建价格的占领点按基础哨塔 140 金币计算。驻军和训练队列中的兵员转入待安置部队。

GitHub 的 `main` 分支通过 Cloudflare Workers Builds 的 `JINGZIGUAN V3 production` 触发器部署到 `jingziguan-v3`。正式站是 `jingziguan.vip`，发布时核对这个 Worker 的构建结果和主站地图版本。

## 接手后运行

```powershell
git status --short
node app/scripts/build-war-base.js
npm --prefix app test
node app/public/war-v3/asset-pack/verify.cjs
npm --prefix app run war:v3:playtest
```

试玩入口是 `http://127.0.0.1:3083/war-v3/`。模型入口是 `http://127.0.0.1:3083/war-v3/?mode=viewer`。地图生成只读仓库里的快照。通过「驻军」管理守军及可调部队，点地图右侧「空地」选址，在「战资」查看军需。试玩存档位于 `app/.local/war-v3-playtest/data.json`，其中的进度和测试角色都属于本机。开发其他测试场景时请用虚构内存 fixture 或单独的本地环境。

## 文件入口

V3 的支付由 PAYMENT 服务绑定调用 jingziguan 的 PaymentGateway 命名入口，复用该 Worker 原有的一人付密钥。入口代码与独立部署配置是 cf/payment-reuse.js 和 cf/payment-reuse.toml。该服务的公网入口关闭，旧 Town 类只保留存储身份并停止结算。部署顺序为先部署支付入口，再部署 V3。游戏账号、购买意图、积分核销与金币账本均由 V3 保存。

| 工作 | 文件 |
| --- | --- |
| 服务端启动、路由、存档、默认试玩身份 | [app/server.js](app/server.js) |
| 战争规则、赛季、地图升级、试玩初始数据 | [app/war-v3.js](app/war-v3.js) |
| 战斗计算和随机种子 | [app/war-v3-battle.js](app/war-v3-battle.js) |
| 战区与地块生成 | [app/scripts/build-war-base.js](app/scripts/build-war-base.js) |
| 3D 地图、场景交互 | [app/public/war-v3/war-scene.js](app/public/war-v3/war-scene.js) |
| 战争 UI、图层、独立战场 | [app/public/war-v3/](app/public/war-v3/) |
| 可复用素材和调用方式 | [资产包](app/public/war-v3/asset-pack/README.md) |
| 验证现有规则 | [app/tests/war-v3.test.js](app/tests/war-v3.test.js) |

修改布局时从地图生成器入手，再生成 `war-base-map.js`。据点 ID 与地块 ID 会写入存档，新增区划前检查旧据点、现有营地和军令的迁移。试玩注入只在本机 V3 战争 API 生效。正常玩法的报名、建设和募兵资源规则由服务端校验。

## 工作记录

- [地图与服务端](app/public/war-v3/asset-pack/records/integration.md)
- [界面](app/public/war-v3/asset-pack/records/ui.md)
- [场景资产](app/public/war-v3/asset-pack/records/assets.md)
- [测试与文档](app/public/war-v3/asset-pack/records/verification.md)

继续开发时，在自己的记录里追加变更文件、复现命令、实测结果和遗留问题。新增模型同时提供源码、用途、输入参数和复用示例。配置和测试请使用虚构数据，存档和凭据留在本机。线上部署、完整多人赛季平衡和低配置手机长时间性能均需要各自验证。
