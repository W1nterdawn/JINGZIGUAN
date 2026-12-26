# 部署到 Cloudflare

原来的 `app/server.js` 不用改，原样跑在 Cloudflare Workers 上：

| 原来（Node） | Cloudflare 上 |
|---|---|
| `data.json`、头像、封面、帖子图片写本地文件 | 写进一个 Durable Object 的存储（`cf/shim-fs.js`，超过 1MB 的文件自动分块；图片不常驻内存） |
| `http.createServer` | `cf/shim-http.js` 把请求转成 Node 风格的 req/res |
| 网页文件 `app/public/` | Workers 静态资源直接发 |
| ffmpeg 转码视频 | 没有 ffmpeg，**视频上传先关掉**（发图片、文字照常） |
| 自动推源码、GitHub 数据备份 | 不推源码；每天北京时间 04:17 备份到 R2（`jingziguan-backup`：`data/日期.json` 留 30 天），04:30 GitHub 工作流再备份到 `data` 分支 |

整站一个实例、请求串行处理，和原来一台机器一个 Node 进程一样。

## 现在的状态（11-04 已上线）

- Worker `jingziguan`，入口 `https://jingziguan.vip`、`https://www.jingziguan.vip`（临时地址 `https://jingziguan.c1oudf1are.workers.dev`）
- 数据已从 11-04 的备份导入；机密 `IMPORT_KEY` 已设置
- 手动备份一次：`curl -X POST https://jingziguan.vip/__backup -H "x-import-key: 导入密钥"`

## 数据回传 GitHub

GitHub 工作流「数据备份」（`.github/workflows/data-backup.yml`）每天北京时间 04:30 从 `https://jingziguan.vip/__export` 取数据，
写进仓库的 `data` 分支（`latest.json`、`backups/data/日期.json` 留 60 天、`media/` 图片）。不进 `main`，不触发部署。

- 不用配任何密钥：工作流用 GitHub 自带的身份令牌（OIDC），线上用 GitHub 公钥验证是这个仓库才给数据。
- 本地拿数据：`cd app && node scripts/pull-data.js`（要此刻的数据加 `--live`，带 `IMPORT_KEY`）。
- 想马上备份一次：GitHub → Actions → 数据备份 → Run workflow。
- Cloudflare 构建只需要 `main`：Worker → 设置 → 构建 → 关掉「非生产分支构建」，`data` 分支就不会跑预览构建。

## 一人付（充值）

Worker → 设置 → 变量和机密 → 添加**机密** `opcpay_api_key`（一人付项目控制台申请的 API Key）。只在 Cloudflare 里填，不进代码、不发给别人。
加好后自动重新部署，「我的」里出现「充值」；不配就整个关掉。代码在 `app/pay.js`。
支付宝付完会跳回 `https://jingziguan.vip/?pay=back`：一人付项目里填的网址要是这个域名。

## 小镇差量下发

地图数据整份约 1.6MB（压缩后 ~130KB）。浏览器带上手里那份的版本号（请求头 `X-Town-Base`），服务器就只发变了的地块和字段（一般 3–15KB），浏览器拼回完整数据再渲染。代码：`app/server.js` 的 `townEncode`，`app/public/index.html` 的 `TownDelta`。

- 总开关：Worker 变量 `TOWN_DELTA=0` → 一律发完整数据（老方式）
- 单台设备：打开 `?delta=1` 启用、`?delta=0` 关闭（记在浏览器里）；`index.html` 里 `DEFAULT_ON` 决定默认
- 认不得版本号（重启、换账号、太旧）就发完整的；拼装出错就丢掉重要完整的

## 部署后旧实例

每次部署后，Town 可能还在跑旧代码。入口会把本次部署的时间带给 Town，Town 发现自己更旧就自动重启，不用手动处理。

## 以后怎么维护

改代码 → 合进 GitHub 的 `main` → Cloudflare 自动部署（连好 GitHub 之后）。
**旧的 workbuddy 站别再开**：它的 autosync 会把旧源码推回 `main`，Cloudflare 跟着就部署了旧代码。

## 第一次上线（已做完，留作参考）

1. **连 GitHub**：Cloudflare 控制台 → Workers 和 Pages → 创建 → 导入存储库 → 选 `W1nterdawn/JINGZIGUAN`。
   根目录留空，构建命令留空，部署命令用默认的 `npx wrangler deploy`（会读仓库根目录的 `wrangler.toml`）。
   以后往这个分支推代码，Cloudflare 自动重新部署。
2. **设导入密钥**：Worker → 设置 → 变量和机密 → 添加机密 `IMPORT_KEY`，值随便一串长随机字符。
3. **导入数据**：主站先开维护模式停写，导出最新数据（或用 `data` 分支里的 `latest.json`），然后：
   ```bash
   IMPORT_KEY=刚才那串 node cf/import.js ./数据目录 https://jingziguan.你的子域.workers.dev
   ```
   看到「线上现在 N 人、M 条帖子」就是导好了。
4. **验收**：用 workers.dev 地址登录，打卡、广场、小镇都点一遍。
5. **切域名**：Worker → 设置 → 域和路由 → 添加自定义域 `jingziguan.vip`。
   然后在 Worker 变量里把 `SITE_ORIGIN` 设成 `https://jingziguan.vip`（分享卡片里的链接用它）。

## 本地调试

```bash
npx wrangler dev --var IMPORT_KEY:devkey
IMPORT_KEY=devkey node cf/import.js ./数据目录 http://localhost:8787
```
