#!/usr/bin/env node
'use strict';

// 把主站的数据搬到 Cloudflare：data.json、头像、封面、帖子图片。
// 用法：
//   IMPORT_KEY=导入密钥 node cf/import.js <数据目录或 backups/salon-xxx.zip 解压后的目录> <站点地址>
// 例：
//   IMPORT_KEY=xxxx node cf/import.js ./salon-data https://jingziguan.xxx.workers.dev
// 导入会覆盖 Cloudflare 上已有的同名文件，最后重启实例让新数据生效。

const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
const site = String(process.argv[3] || '').replace(/\/$/, '');
const key = process.env.IMPORT_KEY;
if (!dir || !site || !key) {
  console.error('用法：IMPORT_KEY=密钥 node cf/import.js <数据目录> <站点地址>');
  process.exit(1);
}

const files = [];
if (fs.existsSync(path.join(dir, 'data.json'))) files.push('data.json');
for (const sub of ['avatars', 'covers', 'uploads']) {
  const d = path.join(dir, sub);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(f)) files.push(sub + '/' + f);
  }
}
if (!files.includes('data.json')) {
  console.error('目录里没有 data.json：' + dir);
  process.exit(1);
}

async function send(batch, restart) {
  const body = { files: {}, restart: !!restart };
  for (const rel of batch) body.files[rel] = fs.readFileSync(path.join(dir, rel)).toString('base64');
  const r = await fetch(site + '/__import', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-import-key': key },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('导入失败 ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

(async function () {
  // 图片分批传（每批不超过约 4MB），data.json 最后传并重启
  const media = files.filter((f) => f !== 'data.json');
  let batch = [], size = 0, n = 0;
  for (const f of media) {
    const s = fs.statSync(path.join(dir, f)).size;
    if (batch.length && size + s > 4 * 1024 * 1024) { n += (await send(batch)).files; batch = []; size = 0; }
    batch.push(f); size += s;
  }
  if (batch.length) n += (await send(batch)).files;
  await send(['data.json'], true);
  const h = await (await fetch(site + '/api/health')).json();
  console.log('导入完成：图片 ' + n + ' 张，data.json 1 份；线上现在 ' + h.users + ' 人、' + h.posts + ' 条帖子');
})().catch((e) => { console.error(e.message); process.exit(1); });
