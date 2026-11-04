# 部署到 Cloudflare

原来的 `app/server.js` 不用改，原样跑在 Cloudflare Workers 上：

| 原来（Node） | Cloudflare 上 |
|---|---|
| `data.json`、头像、封面、帖子图片写本地文件 | 写进一个 Durable Object 的存储（`cf/shim-fs.js`） |
| `http.createServer` | `cf/shim-http.js` 把请求转成 Node 风格的 req/res |
| 网页文件 `app/public/` | Workers 静态资源直接发 |
| ffmpeg 转码视频 | 没有 ffmpeg，**视频上传先关掉**（发图片、文字照常） |
| 自动推源码、GitHub 数据备份 | 不跑；改成每天北京时间 04:17 备份到 R2（`jingziguan-backup`：`data/日期.json` 留 30 天，图片在 `media/`） |

整站一个实例、请求串行处理，和原来一台机器一个 Node 进程一样。

## 现在的状态（11-04 已上线）

- Worker `jingziguan`，入口 `https://jingziguan.vip`、`https://www.jingziguan.vip`（临时地址 `https://jingziguan.c1oudf1are.workers.dev`）
- 数据已从 11-04 的备份导入；机密 `IMPORT_KEY` 已设置
- 手动备份一次：`curl -X POST https://jingziguan.vip/__backup -H "x-import-key: 导入密钥"`

## 数据回传 GitHub（可选）

每天备份时顺手把 `data.json` 存到仓库的 `data` 分支（`backups/data/日期.json`），不进 `main`，不会触发正式部署。开启方法：

1. GitHub → Settings → Developer settings → Fine-grained tokens → 新建，只选 `Gnep-AiJ/JINGZIGUAN`，权限 Contents 读写。
2. Cloudflare → Worker `jingziguan` → 设置 → 变量和机密 → 添加机密 `GITHUB_TOKEN`。
3. 手动触发一次看看：`curl -X POST https://jingziguan.vip/__backup -H "x-import-key: 导入密钥"`，返回里 `github.ok` 为 true 就好了。

Cloudflare 构建默认对所有分支都跑预览构建；想省掉 `data` 分支的构建，在「构建监视路径」的排除路径里加 `backups/**`。

## 以后怎么维护

改代码 → 合进 GitHub 的 `main` → Cloudflare 自动部署（连好 GitHub 之后）。
**旧的 workbuddy 站别再开**：它的 autosync 会把旧源码推回 `main`，Cloudflare 跟着就部署了旧代码。

## 第一次上线（已做完，留作参考）

1. **连 GitHub**：Cloudflare 控制台 → Workers 和 Pages → 创建 → 导入存储库 → 选 `Gnep-AiJ/JINGZIGUAN`。
   根目录留空，构建命令留空，部署命令用默认的 `npx wrangler deploy`（会读仓库根目录的 `wrangler.toml`）。
   以后往这个分支推代码，Cloudflare 自动重新部署。
2. **设导入密钥**：Worker → 设置 → 变量和机密 → 添加机密 `IMPORT_KEY`，值随便一串长随机字符。
3. **导入数据**：主站先开维护模式停写，导出最新数据（或解压 `backups/salon-日期.zip`），然后：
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
