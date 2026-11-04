# 荆紫关 · 小马顶点理发店打卡站

线上：`https://af1a45e6dc630d9fa.app.workbuddy.host/?sharecode=UBGGJVGXH5`
自有域名：`jingziguan.vip`

## 目录

| 目录 | 内容 |
|---|---|
| `app/` | **源码工作副本**，clone 下来就能跑。要改代码只看这里 |
| `backups/` | 数据快照 zip（含 `data.json`，含成员信息，勿外传） |
| `code/` | 每次备份的源码 zip 存档，只做归档用 |

## 本地跑起来

```bash
git clone https://<你的token>@github.com/Gnep-AiJ/JINGZIGUAN.git
cd JINGZIGUAN/app
cp site-config.example.json site-config.json   # 本地 origin 留空，别用线上域名
node server.js                                  # 零依赖，打开 http://localhost:3000
```

`app/README.md` 里有项目结构、玩法说明和按行号排的代码地图。

## 双向往返

**本地改完 → 云端上线**

```bash
# 本地
git add -A && git commit -m "描述" && git push

# 云端（沙箱里 /workspace/salon）
node scripts/pull-source.js        # 拉回源码，自动快照到 backups/src-时间戳/
# 重启 node server.js
```

**云端改完 → 本地同步**

```bash
# 云端
node scripts/push-source.js

# 本地
git pull
```

`pull-source.js` 只覆盖源码，不碰 `data.json`、`uploads/`、`backups/`、`backup-config.json`。
数据永远以云端为准——本地跑的是 11-04 的快照，线上还在产生新的打卡和金币。

## 数据备份

```bash
node scripts/github-backup.js   # 数据 -> backups/salon-日期.zip
node scripts/code-backup.js     # 源码 -> code/salon-code-日期.zip
```

两个脚本都要读 `app/backup-config.json` 里的 token（这个文件不在仓库里，需要自己填）。
