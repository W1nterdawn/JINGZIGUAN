#!/usr/bin/env node
'use strict';

// 开关维护模式（Cloudflare 上）：开了以后访客只看到「小镇正在翻修」，数据不再变；业主带通行码能进。
// 用法：
//   IMPORT_KEY=导入密钥 node cf/maint.js on  <站点地址> [通行码] [说明]
//   IMPORT_KEY=导入密钥 node cf/maint.js off <站点地址>
// 例：
//   IMPORT_KEY=xxxx node cf/maint.js on https://jingziguan.vip 自己定的通行码 "小镇升级 2.0，半小时后回来"
//   业主进站：https://jingziguan.vip/?peek=自己定的通行码
// 原理：通过导入接口写 maintenance.json（server.js 每 2 秒读一次），不重启、不碰 data.json。

const [op, siteArg, peek, note] = process.argv.slice(2);
const site = String(siteArg || '').replace(/\/$/, '');
const key = process.env.IMPORT_KEY;
if (!key || !site || (op !== 'on' && op !== 'off')) {
  console.error('用法：IMPORT_KEY=密钥 node cf/maint.js on|off <站点地址> [通行码] [说明]');
  process.exit(1);
}
if (op === 'on' && !peek) {
  console.error('开维护要给一个通行码（业主自己进站用）');
  process.exit(1);
}
const conf = op === 'on' ? { on: true, key: peek, note: note || '小镇正在升级，稍后回来', at: new Date().toISOString() } : { on: false };

(async () => {
  const r = await fetch(site + '/__import', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-import-key': key },
    body: JSON.stringify({ files: { 'maintenance.json': Buffer.from(JSON.stringify(conf)).toString('base64') }, restart: false })
  });
  if (!r.ok) throw new Error('失败 ' + r.status + ' ' + (await r.text()).slice(0, 200));
  await new Promise((ok) => setTimeout(ok, 2500));
  const h = await fetch(site + '/');
  console.log(op === 'on'
    ? '维护模式已开（首页返回 ' + h.status + '）。业主进站：' + site + '/?peek=' + encodeURIComponent(peek)
    : '维护模式已关（首页返回 ' + h.status + '）');
})().catch((e) => { console.error(e.message); process.exit(1); });
