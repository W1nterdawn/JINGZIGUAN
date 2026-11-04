'use strict';

// 数据恢复工具。两种来源：
//
//   本地快照（服务每 6 小时自动存一份，保留 7 天）
//     node scripts/restore.js --list
//     node scripts/restore.js --from backups/data-2026-11-03-13.json
//
//   GitHub 备份（每 7 天一份，含全部图片，适合整目录丢失后重建）
//     node scripts/restore.js --from-github              # 拉仓库里最新的一份
//     node scripts/restore.js --from-github salon-2026-11-03.zip
//
// 恢复前都会把当前 data.json 另存为 data.before-restore.json，可回退。

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data.json');
const BACKUP_DIR = path.join(ROOT, 'backups');
const IMG_DIRS = ['avatars', 'uploads', 'covers'];

function list() {
  let files = [];
  try {
    files = fs.readdirSync(BACKUP_DIR)
      .filter((f) => /^data-\d{4}-\d{2}-\d{2}(-\d{2})?\.json$/.test(f))
      .sort();
  } catch (e) {
    console.log('还没有任何快照。');
    return;
  }
  if (!files.length) {
    console.log('还没有任何快照。');
    return;
  }
  console.log('可用快照：');
  files.forEach((f) => {
    const p = path.join(BACKUP_DIR, f);
    let info = '';
    try {
      const d = JSON.parse(fs.readFileSync(p, 'utf8'));
      info = `成员 ${(d.users || []).length} · 帖子 ${(d.posts || []).length}`;
    } catch (e) {
      info = '文件损坏';
    }
    console.log('  ' + f + '   ' + (fs.statSync(p).size / 1024).toFixed(1) + ' KB   ' + info);
  });
  console.log('\n恢复：node scripts/restore.js --from backups/' + files[files.length - 1]);
  console.log('从 GitHub 恢复：node scripts/restore.js --from-github');
}

function keepCurrent() {
  if (fs.existsSync(DATA_FILE)) {
    fs.copyFileSync(DATA_FILE, path.join(ROOT, 'data.before-restore.json'));
    console.log('当前数据已另存：data.before-restore.json');
  }
}

function restoreLocal(rel) {
  const src = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!fs.existsSync(src)) {
    console.error('快照不存在：' + src);
    process.exit(1);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(src, 'utf8'));
  } catch (e) {
    console.error('快照文件损坏，无法恢复。');
    process.exit(1);
  }
  if (!parsed || !Array.isArray(parsed.users)) {
    console.error('快照内容不像有效数据，已中止。');
    process.exit(1);
  }
  keepCurrent();
  fs.writeFileSync(DATA_FILE, JSON.stringify(parsed));
  console.log('已恢复：' + path.basename(src));
  console.log(`成员 ${parsed.users.length} · 帖子 ${(parsed.posts || []).length}`);
  console.log('\n请重启服务使其生效：pkill -f "node server.js" 后重新启动。');
}

async function fromGithub(which) {
  const gh = require('./github-backup');
  const conf = gh.loadConf();
  if (!conf) throw new Error('未配置 backup-config.json，无法连接 GitHub');

  const [owner, repo] = String(conf.repo).split('/');
  const branch = conf.branch || 'main';
  const headers = {
    Authorization: 'Bearer ' + conf.token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'salon-restore'
  };
  const base = `https://api.github.com/repos/${owner}/${repo}`;

  const r = await fetch(`${base}/contents/backups?ref=${branch}`, { headers });
  if (!r.ok) throw new Error('读取仓库失败：HTTP ' + r.status + (r.status === 404 ? '（仓库或权限有问题）' : ''));
  const items = (await r.json())
    .filter((x) => /^salon-\d{4}-\d{2}-\d{2}\.zip$/.test(x.name))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  if (!items.length) throw new Error('仓库里还没有备份文件');

  if (!which) {
    console.log('仓库内备份：');
    items.forEach((x) => console.log('  ' + x.name + '   ' + Math.round(x.size / 1024) + ' KB'));
  }
  const pick = which ? items.find((x) => x.name === which) : items[items.length - 1];
  if (!pick) throw new Error('仓库里没有 ' + which);

  console.log('\n正在下载 ' + pick.name + ' …');
  const dl = await fetch(`${base}/contents/backups/${pick.name}?ref=${branch}`, {
    headers: Object.assign({}, headers, { Accept: 'application/vnd.github.raw' })
  });
  if (!dl.ok) throw new Error('下载失败：HTTP ' + dl.status);
  const buf = Buffer.from(await dl.arrayBuffer());
  console.log('已下载 ' + (buf.length / 1024).toFixed(1) + ' KB');

  const tmpZip = path.join('/tmp', 'salon-restore.zip');
  const tmpDir = path.join('/tmp', 'salon-restore');
  fs.writeFileSync(tmpZip, buf);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  execFileSync('unzip', ['-o', '-q', tmpZip, '-d', tmpDir]);

  const srcData = path.join(tmpDir, 'data.json');
  if (!fs.existsSync(srcData)) throw new Error('备份包里没有 data.json');
  const parsed = JSON.parse(fs.readFileSync(srcData, 'utf8'));
  if (!Array.isArray(parsed.users)) throw new Error('备份里的 data.json 不像有效数据');

  keepCurrent();
  fs.writeFileSync(DATA_FILE, JSON.stringify(parsed));

  let n = 0;
  IMG_DIRS.forEach((d) => {
    const from = path.join(tmpDir, d);
    if (!fs.existsSync(from)) return;
    const to = path.join(ROOT, d);
    fs.mkdirSync(to, { recursive: true });
    fs.readdirSync(from).forEach((f) => {
      fs.copyFileSync(path.join(from, f), path.join(to, f));
      n++;
    });
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });
  try { fs.unlinkSync(tmpZip); } catch (e) {}

  console.log('已恢复 ' + pick.name);
  console.log(`成员 ${parsed.users.length} · 帖子 ${(parsed.posts || []).length} · 图片 ${n} 张`);
  console.log('\n请重启服务使其生效：pkill -f "node server.js" 后重新启动。');
}

const args = process.argv.slice(2);
if (args.includes('--list') || args.length === 0) {
  list();
} else if (args.includes('--from-github')) {
  const i = args.indexOf('--from-github');
  const which = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
  fromGithub(which).catch((e) => {
    console.error('恢复失败：' + e.message);
    process.exit(1);
  });
} else {
  const i = args.indexOf('--from');
  if (i < 0 || !args[i + 1]) {
    console.log('用法：node scripts/restore.js --list | --from <快照> | --from-github [zip名]');
    process.exit(1);
  }
  restoreLocal(args[i + 1]);
}
