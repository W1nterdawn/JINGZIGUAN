# 荆紫关 · 小马顶点理发店打卡站

站点入口是 **https://jingziguan.vip**。`main` 是日常开发和正式发布分支，推送后自动部署到 `jingziguan-v3`，`V2` 留存历史代码，`data` 保留 V2 历史备份并接续 V3 数据。本地启动见 [商会战争](WAR.md)，部署与开发入口见 [V3 开发交接](V3-HANDOFF.md)。

## 目录

| 目录 | 内容 |
|---|---|
| `app/` | 全部源码：后端 `server.js`、地图 `world.js`、前端 `public/`。改代码只看这里，说明见 `app/README.md` |
| `cf/` | Cloudflare 适配层，让 `server.js` 原样跑在 Workers 上，说明见 `cf/README.md` |
| `wrangler.toml` | Cloudflare 部署配置 |
| `WAR.md` | V3 本地商会战争玩法和启动方式，附 V2 旧方案留档 |
| `.github/workflows/data-backup.yml` | 每天把线上数据备份到 `data` 分支 |

## 维护流程

线上数据一直在 Cloudflare 里，部署新代码不会动它。每天北京时间 04:30，GitHub 自动把线上数据和图片备份到 `data` 分支（同时在 V3 的 R2 备份桶保存一份）。

```bash
git clone https://github.com/Gnep-AiJ/JINGZIGUAN.git     # 第一次；以后 git pull
cd JINGZIGUAN/app
node scripts/pull-data.js        # 拉数据到本地：来自 data 分支（每天 04:30 的备份，最多晚一天）
# 要此刻的线上数据：IMPORT_KEY=导入密钥 node scripts/pull-data.js --live
node server.js                   # 打开 http://localhost:3000 本地调试，零依赖
```

V3 部署使用仓库根目录的 Wrangler 配置。先在目标环境验证战争 API、管理员账号及数据库，再更新主站。V3 的 Worker 与媒体、备份存储独立，部署更新沿用该 V3 数据库。

- 本地的 `data.json`、图片不会进仓库（`.gitignore` 挡住了），本地改的数据也不会传回线上。
- 想马上备份一次线上数据：GitHub → Actions →「数据备份」→ Run workflow。
- 改了数据结构（比如给帖子加字段）：在 `server.js` 读数据的地方给老数据补默认值。线上启动时会照样跑一遍，老数据自动升级。
- 首页直接进小镇，不登录也能逛（只读）；打卡、广场、图片和小镇里的操作都要登录。
- 注册要邀请码：管理员在「我 → 邀请码」里看，每 24 小时自动换，也能手动换新（旧码立刻作废）。
- 背景音乐：免费可商用的曲子（Pixabay 等），放在 R2 `jingziguan-v3-media` 的 `music/` 下，经 `/music/u-xxxx.mp3` 播放；曲子由管理员在「我的账号 → 管理 → 背景音乐」上传并分类（晴天轻柔 / 伤感雨天 / 夜晚安静 / 热闹集市）。本地调试上传的文件存进 `app/public/music/`（不进仓库）。
- 地图数据：`app/scripts/gen-map.py` 用 OSM + 高德（`app/scripts/amap-data.json`：路名、真实地点、村道走向）生成 `world.js` 里的 MAP / ROADS。

## 数据会不会越来越大

- 地图固定 38×28 格，小镇动态只留最近几百条，这两块不会涨。
- 帖子、打卡记录会一直累积：一条帖子约 0.5KB，一年几千条也就几 MB。线上存储会把大文件自动分块，单个文件不再受 2MB 限制；总空间是 GB 级，按现在的速度很多年都够用。
- 图片在实例存储和 R2 各一份，视频只在 R2；R2 按用量计费，量很小。
- 备份：R2 留 30 天；`data` 分支留 60 天的每日快照，图片只增量下载。
