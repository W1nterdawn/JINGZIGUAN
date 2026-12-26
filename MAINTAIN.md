# 维护手册

给接手的人（和下一个会话）看的一份「这台机器 + 这几个账号」的实况记录。
项目本身的规则写在 `README.md`、`app/README.md`、`V2.md`，这里只记环境、入口和验证过的东西。

## 三个入口

| 位置 | 是什么 | 本机现状 |
|---|---|---|
| GitHub | 私有仓库 `W1nterdawn/JINGZIGUAN`，`main` 是源码，`data` 是每天的数据备份 | `gh` 已登录 `W1nterdawn`，可直接 commit / push |
| Cloudflare | 账户 `7b853e673b94568d60a20ae3c2b6e771`（邮箱 `gnepaij666@gmail.com`）里的 Worker `jingziguan` | 已接上：账户级 API Token「jingziguan-local」存在 `~/.cloudflare/jingziguan.env`，并复制成仓库根 `.env`（`.gitignore` 挡着），wrangler 自动读；`npx wrangler whoami` 应显示这个账户 |
| 线上 | <https://jingziguan.vip>（`www` 同域），健康检查 `GET /api/health` | 2026-11-18 实测 200，返回 16 人、51 条帖子 |

## 本地跑起来（2026-11-18 验证通过）

```bash
git clone https://github.com/W1nterdawn/JINGZIGUAN.git
cd JINGZIGUAN/app
node scripts/pull-data.js     # 从 data 分支拉数据：16 人、51 帖、83 张图
node server.js                # http://localhost:3000
npm test                      # 133 个测试，约 11 秒，全过
```

- 零依赖，不用 `npm install`；Node 22 实测可用。
- 本地 `data.json`、图片都在 `.gitignore` 里，只在本地，不会回传线上。
- 自动同步源码（`scripts/autosync.js`）默认关闭，只有 `AUTOSYNC=1` 才会推 GitHub；本地调试不用管。
- 本地第一次跑之前 `site-config.json` 的 `origin` 要为空（`pull-data.js` 没文件时会自动写一份）。

## 改完怎么上线

```bash
git add -A && git commit -m "说明改了什么" && git push origin main
```

推上去 Cloudflare Workers Builds 自动构建部署（Worker `jingziguan-v3`，GitHub 提交上能看到 `Workers Builds: jingziguan-v3` 检查），几分钟后生效；
Town 发现入口版本比自己新会自己重启。业务数据在 Durable Object 里，部署不动它。

2026-11-18 走了一遍：提交 `87c549c` 推上 `main` → 构建 1 分半成功 → 版本 `b5892293` 上线，`X-App-Version` 跟着变，
`/api/health` 还是 16 人、51 条帖子，数据没动。

- 数据在 `main` 上不跟着走；`data` 分支只放备份，**别合进 main**。
- 提交历史里不写模型名。

## 数据在哪、怎么备份

- 线上：一个 Durable Object 的存储里放 `/app/data.json`（全部用户、金币、地块、帖子），头像/图片同步一份到 R2 `jingziguan-media`。
- R2 两个桶（2026-11-18 确认）：`jingziguan-backup`、`jingziguan-media`，都是 11-04 建的。
- Worker 机密（只看得到名字）：`IMPORT_KEY`、`opcpay_api_key`（一人付充值已配）、`RESEND_API_KEY`（邮箱验证码已配）。
- 每天北京时间 04:17，Worker 自己把数据写进 R2 `jingziguan-backup`（`data/日期.json`，留 30 天）；04:30 GitHub 工作流写进 `data` 分支（`latest.json`、`backups/data/` 留 60 天、`media/`）。
- 想马上备份：Actions →「数据备份」→ Run workflow（不需要密钥，用 OIDC 向线上证明身份）。
- `/__export`、`/__import`、`/__backup` 要 `IMPORT_KEY`；这串密钥只在 Cloudflare 的机密里，仓库和本机都没有。

## 本机连 Cloudflare（2026-11-18 接上）

在项目根目录直接跑 wrangler 就行（`.env` 里是 token + 账户 ID，wrangler 会自动读）：

```bash
npx --yes wrangler@4 whoami                       # 应显示 Gnepaij666@gmail.com's Account
npx --yes wrangler@4 deployments list --name jingziguan
npx --yes wrangler@4 tail jingziguan              # 实时日志，Ctrl+C 停
npx --yes wrangler@4 r2 bucket list
npx --yes wrangler@4 secret list --name jingziguan
```

- token 名 `jingziguan-local`，权限：Workers Scripts / Workers Routes / Workers KV / R2 Storage / Workers Tail / Account Settings Read。
- 要换 token：Cloudflare → 管理帐户 → 帐户 API 令牌，新建后覆盖 `~/.cloudflare/jingziguan.env` 和项目 `.env` 两处即可；`.env` 永远不进仓库。
- 本机 wrangler 登录态里还有另一个账户（`499780931@qq.com`），`.env` 里的 token 会盖过它，不用退出登录。

## 测试：改完先走本地

三层，按改动大小选，越往下越接近线上：

| 层 | 命令 | 覆盖什么 | 耗时 |
|---|---|---|---|
| 1 单元 | `cd app && npm test` | 经济、地块、账本、执法、天气、前端渲染…… 133 个用例，纯内存、不连网 | 约 11 秒 |
| 2 整站冒烟 | `cd app && node scripts/smoke.js` | 把源码复制到临时目录（带上 data.json），随机端口起一份，打 health / 首页 / 小镇快照 / manifest / 站点配置。**不碰你正在用的 data.json，也不碰线上** | 约 5 秒 |
| 3 Cloudflare 适配层 | `wrangler dev` + `cf/import.js` | 真正跑 `cf/worker.js`：Durable Object、R2 模拟、静态资源，和线上同一套入口 | 约 1 分钟 |

第 3 层（本机 wrangler 装在 `C:\Users\49978\jzg-tools`，比 BOTGO 里那份旧的好用）：

```powershell
cd D:\JINGZIGUAN
& "$env:USERPROFILE\jzg-tools\node_modules\.bin\wrangler.cmd" dev --port 8787 --var IMPORT_KEY:devkey --ip 127.0.0.1
# 另开一个窗口，把本地数据导进这个本地 worker
$env:IMPORT_KEY = "devkey"; node cf/import.js "D:\JINGZIGUAN\app" "http://127.0.0.1:8787"
# 浏览器开 http://127.0.0.1:8787
```

- 本地 dev 的数据存在 `.wrangler/state`，测完建议删掉（里面有导入过的真实数据副本）。
- `wrangler dev` 会把 `.env` 里的 token 也当成变量塞进本地 worker（只本地，不会上传线上）；介意就把 `.env` 临时改名。
- 数据/结构类改动（迁移、加字段）先演练：`cd app && node server.js --dry-run`，看 `migrate-report.json`。

推 `main` 时 GitHub 会自动跑「测试」工作流（`.github/workflows/test.yml`，就是 `npm test`），但它不拦部署，别把它当门禁。

纪律：本地怎么测都行，线上只有一条路 —— 合进 `main` 推上去让 Cloudflare 自动部署；不要拿本地 `data.json` 覆盖线上，也不要直接 `wrangler deploy`。

## 查线上 Cloudflare 状态（CI 备用）

Actions →「Cloudflare 运维」→ Run workflow，选 `info` / `deployments` / `versions` / `secrets` / `r2` / `tail`。
只读，不改线上。用仓库机密 `CLOUDFLARE_API_TOKEN` 访问正式站账户，本机没 token 时也能查。

## 本机环境要注意

1. **正式上线只走 push `main`**：本机能 `wrangler deploy`，但那样绕过 Workers Builds，版本记录和应用内版本号对不上；除非线上出问题要紧急回滚，否则别用。
2. `IMPORT_KEY` 不在本地仓库：要导数据 / 开维护模式（`cf/maint.js`、`cf/import.js`）得先从 Cloudflare 机密里拿（或换一个新的再 `wrangler secret put IMPORT_KEY`）。
3. `app/public/index.html` 是 449KB 的单页；3D 在 `town3d.js`（220KB）；改前端后手机端要下拉硬刷新。
4. 改地图尺寸 `W/H` 要同时改 `app/world.js`、`app/public/town3d.js` 和 `data.json` 里的 `world.plots` 长度，改前先备份。
5. `settleHunger` 必须在 `settleShop` 之前跑；`migrate()` 是加字段的唯一入口。
6. 本地 `data.json` 含真实用户密码哈希，不要发出去、不要提交。
