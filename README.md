# 荆紫关 · 小马顶点理发店打卡站

线上：**https://jingziguan.vip**（Cloudflare Workers，代码推到 `main` 自动部署）

## 目录

| 目录 | 内容 |
|---|---|
| `app/` | 全部源码：后端 `server.js`、地图 `world.js`、前端 `public/`。改代码只看这里，说明见 `app/README.md` |
| `cf/` | Cloudflare 适配层，让 `server.js` 原样跑在 Workers 上，说明见 `cf/README.md` |
| `wrangler.toml` | Cloudflare 部署配置 |
| `.github/workflows/data-backup.yml` | 每天把线上数据备份到 `data` 分支 |
| `backups/`、`code/` | 搬上 Cloudflare 之前的历史快照，留作存档 |

## 维护流程

线上数据一直在 Cloudflare 里，部署新代码不会动它。每天北京时间 04:30，GitHub 自动把线上数据和图片备份到 `data` 分支（同时 R2 里也有一份）。

```bash
git clone https://github.com/Gnep-AiJ/JINGZIGUAN.git     # 第一次；以后 git pull
cd JINGZIGUAN/app
node scripts/pull-data.js        # 把线上最新数据拉到本地（来自 data 分支）
node server.js                   # 打开 http://localhost:3000 本地调试，零依赖
```

改完：

```bash
git add -A && git commit -m "说明改了什么" && git push origin main
```

推上去 Cloudflare 自动部署，几分钟后 jingziguan.vip 就是新版本，数据原样保留。

- 本地的 `data.json`、图片不会进仓库（`.gitignore` 挡住了），本地改的数据也不会传回线上。
- 想马上备份一次线上数据：GitHub → Actions →「数据备份」→ Run workflow。
