# 小马顶点发型理发店 · 打卡站

零依赖 Node 服务：打卡、广场、小镇经营三块。单文件后端 `server.js` + 单页前端 `public/index.html` + Three.js 小镇场景 `public/town3d.js`，不需要 `npm install`。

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
| `server.js` | 全部后端：路由、鉴权、打卡、帖子、小镇经济、静态文件、PWA 清单（2414 行） |
| `public/index.html` | 单页应用，HTML + CSS + 前端逻辑都在这一个文件里（3609 行） |
| `public/town3d.js` | 小镇 3D 沙盘（Three.js），场景搭建、地块建模、拖拽交互（1002 行） |
| `public/vendor/three.min.js` | Three.js r158，本地化，不走 CDN |
| `public/assets/jzg-mark.*` | 荆紫关徽标（SVG 源 + 96/192/180 三档 PNG） |
| `data.json` | **全部业务数据**：用户、密码哈希、帖子、打卡、金币、地块、集市 |
| `uploads/` | 帖子图片、视频 |
| `avatars/` `covers/` | 头像、主页封面 |
| `backups/` | 数据快照，`data-before-*.json` 是每次大改前的存档 |
| `logs/daily/` | 每日巡检日报 JSON（04:00 自动跑） |
| `scripts/github-backup.js` | 数据打包上传 GitHub |
| `scripts/code-backup.js` | 源码打包上传 GitHub（自动排除 token 和 data.json） |
| `scripts/restore.js` | 从备份包还原 |
| `scripts/watchdog.js` | 15 分钟自检 + 每日日报 |

## 三块玩法

**打卡** — 每人每天一次，连续天数上不封顶，断一天重算。打卡后刷新热力图、连续榜。

**广场** — 发帖（文字/图片/视频）、点赞、评论、表情回应。管理员可删帖、禁言。联名治理：普通用户可以发起「联名」，够票数自动生效；管理员也能投票（只排除自己发的帖子和管理员发的帖子）。

**小镇** — 六块地，2 行 3 列。地价 `0 / 600 / 1500 / 3000 / 4500 / 6500`，第一块免费。地上可以种菜（萝卜/番茄/草莓/西瓜）或建房（瓦房、四合院、杂货铺、花店、咖啡馆）。作物成熟可收，进背包，可卖系统（八折）或挂集市（抽 5% 手续费），也可以直接转金币给街坊。

## 代码地图

改东西基本只看这几处。

**后端 `server.js`**

| 行号 | 内容 |
|---|---|
| 37–50 | `GOLD_RATE` 金币奖励表、`GOLD_CAP` 每日上限 |
| 52–92 | `CROPS` 作物（生长时长、卖价）、`SHOPS` 建筑（造价、日入） |
| 297–400 | `blankDb()` 新库结构、`migrate()` 老数据迁移（**加字段都往这里加**） |
| 603–655 | 连续天数、帖子序列化 |
| 734–760 | `dayRoll` 每日重置、`addGold` 发金币（带日志） |
| 771–830 | `settleShop` 商铺结算（最多攒 3 天）、`plotView` 地块视图、`townPayload` |
| 966–1135 | 健康检查、注册登录、`/api/state`、改资料、打卡 |
| 1173–1397 | 发帖、评论、点赞、联名投票、管理员操作 |
| 1398–1664 | **小镇全部接口**：`/api/town`、买地、种植、收获、建房、收账、拆、背包卖、集市挂单/购买/撤单、转账 |
| 1665–1780 | 群信息、管理员备份、巡检、用户管理 |
| 1900–2260 | 静态文件、PWA 清单、分享码注入、页面外壳 |

**前端 `public/index.html`**

| 行号 | 内容 |
|---|---|
| 870–1030 | 四个视图骨架：`view-checkin` / `view-square` / `view-town` / `view-profile` |
| 1124–1260 | 状态应用、登录注册 |
| 1528–1710 | 广场增量渲染：`sigOf` / `swapNode` / `makePostNode` / `patchFeed`（**别改回 innerHTML 全量重建，会闪**） |
| 1797–1830 | 金币显示、汉字图标 `TOWNTAG` / `tagHTML` |
| 1833–1948 | `loadTown`、`townAct`、`renderTown`、`ensure3D`（含无 WebGL 降级 `fallback2D`） |
| 1949–2085 | 地块网格、每秒进度 tick、背包、集市、榜单、动态 |
| 2086–2240 | 点击地块后的各个面板：种植、建房、收账、卖菜、转账 |

**3D 场景 `public/town3d.js`**

| 行号 | 内容 |
|---|---|
| 顶部 `PAL` | 全部配色，改色调只改这里 |
| `riverZ()` | 河道走向曲线 |
| `buildHouse()` | 房子：台基、墙、人字顶、门楣、窗、招牌、灯笼、炊烟 |
| `buildBridge()` | 河边木栈桥 |
| `plotMesh()` | 单块地：田埂、土面、作物、房子、小旗、价签 |
| `S` 对象 | 相机 `theta/phi/r/target`，改视角看这里 |
| `S.baseR` | 相机距离，窄屏自动拉远 |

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

## 部署与备份

线上入口：`https://af1a45e6dc630d9fa.app.workbuddy.host/?sharecode=UBGGJVGXH5`，自定义域名 `jingziguan.vip` 走 `site-config.json`。

备份到 GitHub 私有仓库 `Gnep-AiJ/JINGZIGUAN`：

```bash
node scripts/github-backup.js   # 数据
node scripts/code-backup.js     # 源码
```

两个脚本都要读 `backup-config.json` 里的 token。**这个包里的 `backup-config.json` 是脱敏模板**（token 已抹掉），要恢复备份能力，去 GitHub 生成一个新的 fine-grained token（仓库 Contents 读写权限）填进去即可。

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
