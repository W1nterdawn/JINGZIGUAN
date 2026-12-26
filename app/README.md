# 小马顶点发型理发店 · 打卡站

零依赖 Node 服务：打卡、广场、小镇世界三块。单文件后端 `server.js` + 单页前端 `public/index.html` + Three.js 世界地图 `public/town3d.js`，不需要 `npm install`。

## 一分钟跑起来

```bash
node -v            # 需要 18 以上
cd salon
node server.js     # 或 npm start
```

打开 http://localhost:3000 。数据、头像、封面、帖子图片都在本地目录里，跑起来就是线上那一份完整状态。

**本地第一次运行前**，把 `site-config.json` 改成：

```json
{ "origin": "" }
```

线上的 `origin` 是自定义域名 `https://jingziguan.vip`，本地留着它会让页面按「正式域名入口」处理、并强制 https 相关逻辑，登录态容易出问题。置空后走通用入口，本地访问最省事。

## 目录结构

| 路径 | 说明 |
|---|---|
| `server.js` | 全部后端：路由、鉴权、打卡、帖子、小镇经济、静态文件、PWA 清单（2563 行） |
| `world.js` | **世界地图规则**：尺寸、地形、地价、饥饿、老数据迁移（289 行，前后端共用同一套算法） |
| `public/index.html` | 单页应用，HTML + CSS + 前端逻辑都在这一个文件里（3845 行） |
| `public/town3d.js` | 小镇 3D（Three.js）：古街、丹江、会馆、房子、作物程序化建模，文字用 HTML 叠层 |
| `public/townmap.js` | 2D 导览图，没有 WebGL 的手机自动用它，接口和 3D 一样 |
| `public/townicons.js` | 小镇全部物品、按钮的 SVG 图标 |
| `public/terrain.js` | 真实高程（生成文件，别手改） |
| `scripts/gen-map.py` `scripts/build-terrain.js` | 生成地图、地形 |
| `scripts/extend-map.py` `scripts/amap-routes.py` | 4.0 往东南扩图到吴村：老地图不动，按高德路线、OSM 水面接出新片区（步骤见脚本开头） |
| `public/vendor/three.min.js` | Three.js r158，本地化，不走 CDN |
| `public/assets/jzg-mark.*` | 荆紫关徽标（SVG 源 + 96/192/180 三档 PNG） |
| `data.json` | **全部业务数据**：用户、密码哈希、帖子、打卡、金币、`world`（地图地块）、集市 |
| `uploads/` | 帖子图片、视频 |
| `avatars/` `covers/` | 头像、主页封面 |
| `backups/` | 数据快照，`data-before-*.json` 是每次大改前的存档 |
| `logs/daily/` | 每日巡检日报 JSON（04:00 自动跑） |
| `scripts/github-backup.js` | 数据打包上传 GitHub |
| `scripts/code-backup.js` | 源码打包上传 GitHub（自动排除 token 和 data.json） |
| `scripts/push-source.js` | **源码推送到仓库 `app/`**，可以直接 clone 下来跑 |
| `scripts/pull-source.js` | 从仓库 `app/` 拉回源码（拉之前自动快照当前源码） |
| `scripts/autosync.js` | 源码变更 90 秒内自动推送，`AUTOSYNC=0` 可关 |
| `scripts/restore.js` | 从备份包还原 |
| `scripts/smoke.js` | 本地冒烟：复制一份到临时目录起服务，打几个关键接口；不碰本地数据和线上 |
| `scripts/watchdog.js` | 15 分钟自检 + 每日日报 |

## 三块玩法

**打卡** — 每人每天一次，连续天数上不封顶，断一天重算。打卡后刷新热力图、连续榜。

**广场** — 发帖（文字/图片/视频）、点赞、评论、表情回应。管理员可删帖、禁言。联名治理：普通用户可以发起「联名」，够票数自动生效；管理员也能投票（只排除自己发的帖子和管理员发的帖子）。

**小镇** — 按真实地图做的 3D 荆紫关（24×20 格，一格 200 米），所有人在同一张图上买地、种地、盖房。

- **地图是真实的**：`scripts/gen-map.py` 用 OpenStreetMap 的河道、桥、路和真实高程生成，再手工修顺，结果写在 `world.js` 的 `MAP`。丹江在古街西侧自北向南流，西岸码头村、魏村，西北白浪「一脚踏三省」，南北两座桥。只做三条主街和西边村落。
- **3D 背景**：`public/terrain.js` 是真实高程（`scripts/build-terrain.js` 生成），地图外的山按真实起伏用低多边形画出来，谷底是田、山腰是林、高处是岩，和小镇同一画风；树用实例化一次画几千棵。和地图用同一套坐标 `GEO` 对齐。
- **地块有大有小**：1×1、1×2、2×1、2×2，划分一次存进数据不再变。大块按格价打折（两格九二折、四格八五折），种子钱、收成、房子造价和日入都按格数算；四合院要 2×2。第一块地只有一格的免费。每人最多 8 块（按块算）。
- **地不分用途**：买下的地都能种、都能盖。古街门面最贵，西岸村里便宜，山（`M`）不能买。
- **视频和图片**：Cloudflare 上头像、图片、视频都放在 R2，Worker 直接发（边缘缓存）；视频不转码，原样存，封面由浏览器截第一帧。3D 脚本进小镇才加载。
- **找自己的地**：拉远看全镇时，自己的每块地上有图钉；右边「我家」按一次飞到下一块；仓库列表点哪块飞到哪块；「去哪儿」一点飞到古街三段、集市、西岸各村。
- **手势**：单指拖动时按住的地跟着手指走，松手有惯性；双指捏合以两指中点缩放，拧过 20° 才转视角；双击放大；电脑上滚轮以光标缩放、右键拖转视角。
- **起名**：自己的地和房子能起名（8 个字以内），地图上挂名牌。没起名的第一座住宅挂「某某家」。
- **盖房**：回本都在 25~28 天；商铺按地段加成（古街边 ×1.5、公路边 ×1.25、巷子 ×1.1），住宅不加成。
- **种菜 / 盖房 / 吃饭 / 集市**规则见游戏里的「指南」。平浪宫可以打卡（调原来的打卡接口）；游戏不挂广场。
- **金币**：打卡 +30、发帖 +8、被赞 +3、评论 +4；被联名禁言罚 200。
- **换地图**：`MAP_VERSION` 变了，启动时自动把每人的地连庄稼、房子搬到新图，搬之前存 `backups/data-before-map3-时间戳.json`。
- **数据来源**：地图 © OpenStreetMap 贡献者（ODbL）；古建筑位置参考高德地图 POI；高程 AWS Terrain Tiles。游戏「指南」底部有署名。

## 代码地图

改东西基本只看这几处。

**后端 `server.js`**

| 行号 | 内容 |
|---|---|
| 38–50 | `GOLD_RATE` 金币奖励表、`GOLD_CAP` 每日上限 |
| 53–92 | `CROPS` 作物（生长时长、卖价、**饱食度 `food`**）、`SHOPS` 建筑（造价、日入） |
| 136–140 | `dayIndex()` 把日期键换成「第几天」，饥饿按天结算要用 |
| 303–316 | `blankDb()` 新库结构 |
| 316–420 | `migrate()` 老数据迁移（**加字段都往这里加**），收尾调 `world.initWorld()` 搬老地块 |
| 717–760 | `statePayload()` 个人信息 |
| 776–805 | `settleShop` 商铺结算（最多攒 3 天）、`hungerDeps` 饥饿依赖 |
| 796–820 | `giveStarter()` 保底荒地、`settleMe()` **先结口粮再结商铺**（顺序别反，饿死后地已经没了） |
| 819–900 | `townAsset` 资产估值、`townRank` 排行榜、`worldPayload` 世界快照 |
| 966–1135 | 健康检查、注册登录、`/api/state`、改资料、打卡 |
| 1173–1400 | 发帖、评论、点赞、联名投票、管理员操作 |
| 1479–1700 | **小镇全部接口**：`/api/town`、`/api/world/buy|plant|harvest|build|collect|demolish`、`/api/food/eat`、背包卖、集市挂单/购买/撤单、转账 |
| 1700–1800 | 群信息、管理员备份、巡检、用户管理 |
| 1900–2260 | 静态文件、PWA 清单、分享码注入、页面外壳 |

**`world.js`**（规则都在这里，前后端各算各的但算法一致）

| 行号 | 内容 |
|---|---|
| 8–15 | 地图尺寸、每人上限、饥饿常量（`HUNGER_DAY=40` 改这里就能调节难度） |
| 18–43 | `riverRow` 河道曲线、`terrainAt` 地形、`priceAt` 地价 |
| 70–82 | `findFreeSpot` 从中心向外找空地 |
| 85–145 | `initWorld` 迁移：老 `users[].plots[]` 逐块搬到地图 |
| 147–215 | `settleHunger` 按天结算口粮，断粮扣饱食度，归零就饿死重来 |
| 217–240 | `grantStarterPlot` 保底荒地（挑最边上的一块） |
| 250–289 | `plotView` 单格视图 |

**前端 `public/index.html`**

| 行号 | 内容 |
|---|---|
| 960–990 | 小镇视图骨架：`#mapCard` 沙盘 + `#townTabs` 四个分页 |
| 1124–1260 | 状态应用、登录注册 |
| 1528–1710 | 广场增量渲染：`sigOf` / `swapNode` / `makePostNode` / `patchFeed`（**别改回 innerHTML 全量重建，会闪**） |
| 1797–1860 | 金币显示、汉字图标 `TOWNTAG` / `tagHTML` |
| 1862–1910 | `loadTown`、`townAct`、`renderTownHead`（含饱食度条） |
| 1909–2120 | `plotCardHTML`、`renderMinePane`、`renderMarketPane`、`renderRankPane`、`renderLogPane` |
| 2119–2222 | `renderTown`、`townSignature`（差异判断）、`ensure3D`（含无 WebGL 降级 `fallback2D`） |
| 2223–2470 | 点击地块后的各个面板：购买、种植、建房、收账、卖菜、挂单、转账 |
| 2466–2500 | `switchTownTab`、`startTownTick`（每秒刷新倒计时） |

**3D 场景 `public/town3d.js`**

| 行号 | 内容 |
|---|---|
| 10–40 | `PAL` 全部配色，改色调只改这里 |
| 50–170 | `Builder` 手写顶点合并（165 格必须一次画完，手机才不卡） |
| 171–216 | `buildGround` 沙盘台基 + 165 格地形 + 荒草点缀 |
| 217–243 | `buildRiver` 三层 ribbon：沙滩 / 水面 / 波纹 |
| 244–286 | `buildStreet` 老街 11 间房 + 灯笼柱 |
| 287–300 | `buildHills` 两层远山 |
| 423–451 | `cropMesh` 四阶段作物（刚种下 / 长苗 / 结果 / 可收） |
| 452–707 | `plotObjects` 单格：田垄、房子（按 `shop` 类型）、作物、旗子 |
| 708–760 | `pick` 射线拾取，反算格子坐标（水面和街道返回 null） |
| 760–789 | 相机 `S`（`theta/phi/r/target`），`S.baseR` 窄屏自动拉远 |

## `data.json` 说明

- `secret` 是会话签名密钥，**换了所有人会被登出**，别随手改。
- 密码是加盐哈希（`hashPass`），不是明文，忘了只能改库。
- 管理员由 `users[].isAdmin` 决定，当前是 `冬黎`。
- 现在是 6 位成员、19 条帖子。
- 这个文件含个人信息，不要提交到公开仓库、不要发给别人。`scripts/code-backup.js` 打包时会自动排除它。

## 本地开发的几条纪律

1. **别拿本地 `data.json` 覆盖线上**。线上还在跑，覆盖会丢真实打卡和金币。要测试就复制一份项目到别的目录，用 `PORT=3100 node server.js` 起第二个实例。
2. 前端改了 `index.html`，手机端要下拉硬刷新，否则还是旧缓存。
3. 广场列表只能走增量更新（`patchFeed`），插入新节点后要补偿滚动位置，否则会「跳一下」。
4. 小镇图标别用 emoji，部分安卓内核不渲染，统一用 `tagHTML` 的汉字色块。
5. 改金币/物价后，老用户数据不用手动补，`migrate()` 会在启动时补齐缺省字段。
6. **改了地图尺寸 `W/H` 就要同时改三处**：`world.js` 顶部的常量、`public/town3d.js` 的 `W/H`、以及会写进 `data.json` 的 `world.plots` 长度（`initWorld` 发现长度不对会重建，但用户的地会丢，改之前先备份）。
7. `settleHunger` 必须在 `settleShop` 之前跑，否则饿死后商铺还会入账。

## 部署与备份

线上入口：`https://af1a45e6dc630d9fa.app.workbuddy.host/?sharecode=UBGGJVGXH5`，自定义域名 `jingziguan.vip` 走 `site-config.json`。

备份到 GitHub 私有仓库 `W1nterdawn/JINGZIGUAN`：

```bash
node scripts/github-backup.js   # 数据（含 data.json 快照）
node scripts/code-backup.js     # 源码 zip 存档
node scripts/push-source.js     # 源码推到 app/，可 clone 直接跑
node scripts/pull-source.js     # 从 app/ 拉回源码（--dry 只看差异）
```

两个备份脚本都要读 `backup-config.json` 里的 token。**这个包里的 `backup-config.json` 是脱敏模板**（token 已抹掉），要恢复备份能力，去 GitHub 生成一个新的 fine-grained token（仓库 Contents 读写权限）填进去即可。

### 暂停进站（维护模式）

升级前把门关上，数据一条不动：

```bash
echo '{"on":true,"key":"自己定一串"}' > maintenance.json   # 开门营业 → 关门
rm maintenance.json                                       # 恢复营业
```

- 开门后外人拿到 **503** + 「小镇正在翻修」页，业务数据不写一次盘。
- 业主自己进去看：`https://域名/?peek=那串key`，会种一个 30 天的 cookie，之后直接进。
- `/api/health` 永远放行，巡检不会误报；本机 `127.0.0.1` 直连也放行（方便容器内 curl）。
- **注意**：平台网关和 Node 在同一台机器上转发，`req.socket.remoteAddress` 恒为 `127.0.0.1`，真实来源在 `x-forwarded-for` 里。所以「是不是本机」不能只看源地址，必须排除带转发头的请求，否则全站都当业主放行（踩过一次，门等于没关）。
- 通行 cookie 的值是 `sha256('salon-peek:' + key)` 的前 16 位，不是写死的 `1`，手动伪造 `salon_peek=1` 进不来。
- 改 `maintenance.json` **不用重启**，2 秒内生效（读文件带缓存）。
- `maintenance.json` 不在推送白名单里，key 不会进仓库。

### 换台机器继续开发

仓库里的 `app/` 是一份可直接运行的源码目录：

```bash
git clone https://github.com/W1nterdawn/JINGZIGUAN.git
cd JINGZIGUAN/app
node server.js          # 起在 :3000
```

数据在 `data.json`，不跟着 `app/` 走（避免把个人信息推上仓库）。需要真实数据就从线上 `backups/` 拷一份放进来。

### 自动同步

服务启动时会挂上 `scripts/autosync.js`：每 90 秒算一次源码指纹（`server.js` / `world.js` / `public/` / `scripts/` 的大小与修改时间），变了就推到 `app/`，两次推送最小间隔 2 分钟，避免打爆 GitHub 限流。

- 不想让它推：启动时加 `AUTOSYNC=0`。
- 推之前要看清楚：`data.json`、`backup-config.json` 已在白名单外，永远不会被推上去。
- 推送失败只打日志，不影响服务本身。

## 变更纪要

| 时间 | 内容 |
|---|---|
| 11-02 | 打卡站上线，打卡/连续天数/热力图 |
| 11-03 | 广场：发帖、图片视频、点赞评论、表情回应；管理员删帖禁言 |
| 11-03 | 联名治理：够票自动生效，管理员可投票（排除自己帖子和管理员帖子） |
| 11-03 | 修滚动失效（`html` 上的 `overflow-x:hidden` 去掉，只留 `body`） |
| 11-03 | 修广场闪烁（`renderFeed` 全量重建改增量 `patchFeed`，节点带 `data-sig`） |
| 11-03 | 每日 04:00 巡检日报 + 15 分钟 watchdog |
| 11-04 | 评论发送后清空输入框；金币体系（打卡 30/天、发帖、被赞、评论，带每日上限和防刷） |
| 11-04 | 小镇板块：买地、种植、建房、集市、转账、排行榜 |
| 11-04 | 小镇改 Three.js 3D 沙盘 + 荆紫关徽标 + 无 WebGL 降级；地块 4→6，建房拆成住宅/买卖两组 |
| 11-04 | **小镇换共享世界地图**：15×11 共 165 格、按坐标算地形与地价、每人上限 8 块、老地块自动搬迁 |
| 11-04 | **加饥饿制度**：每天消耗 1 份存粮，断粮掉饱食度，归零饿死重来（金币清到 80、土地收回），新号送保底荒地 |
| 11-04 | 小镇 UI 重做：沙盘 + 我的地/集市/资产/动态四页，弹层式操作面板，手机端适配 |
| 11-04 | 源码自动同步 GitHub `app/`（90 秒指纹检测），推/拉脚本成对提供，断线也能续开发 |
| 11-04 | 修广场评论区样式丢失（`.p-cmts` / `.c` / `.p-reacts` / `.empty` / `.mute-bar` 被小镇样式整块替换时误删，已按原样恢复） |
| 11-04 | **小镇改荆紫关 3D 古镇**：真实格局地图、地不分用途、「某某家」门牌、被联名禁言罚 200；游戏化界面（HUD、底部图标栏、地块卡、飘字和粒子） |
