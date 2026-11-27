'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('商号股接口引导旧标签页刷新，新页面继续读写', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../cf/worker.js'), 'utf8');
  const client = fs.readFileSync(path.join(__dirname, '../public/townecon.js'), 'utf8');
  const worker = vm.runInNewContext(source.replace(/^import .*\r?\n|^export \{ Town \};\r?\n/gm, '')
    .replace('export default {', 'globalThis.worker = {') + '\nworker', { Request, Response, Headers, URL });
  const forwarded = [];
  const town = { fetch(request) {
    forwarded.push(request);
    return Response.json({ ok: true });
  } };
  const env = { TOWN: { idFromName: () => 'town', get: () => town }, VERSION: { id: 'version-two' } };
  const old = ['https://town.example/api/stock?id=example', 'https://town.example/api/stock?ui=3&id=example',
    'https://town.example/api/stock?ui=4&id=example', 'https://town.example/api/stock?ui=5&id=example'];
  const current = 'https://town.example' + client.match(/var stockApi = '([^']+)';/)[1];

  for (const path of old) for (const method of ['GET', 'POST']) {
    const legacy = await worker.fetch(new Request(path, { method }), env);
    assert.equal(legacy.status, 503);
    assert.match(legacy.headers.get('content-type'), /^text\/html/);
    assert.equal(legacy.headers.get('cache-control'), 'no-store');
    assert.match(await legacy.text(), /请刷新页面/);
    assert.equal(forwarded.length, 0);
  }

  const detail = await worker.fetch(new Request(current + '&id=example'), env);
  assert.equal(detail.status, 200);
  assert.equal(new URL(forwarded[0].url).searchParams.get('id'), 'example');
  const trade = await worker.fetch(new Request(current, { method: 'POST', body: '{}' }), env);
  assert.equal(trade.status, 200);
  assert.equal(forwarded[1].method, 'POST');
  assert.equal(await forwarded[1].text(), '{}');
});

test('worker 对带版本号的 3D 脚本与 PBR 贴图启用长缓存，未带版本号入口保持 no-cache', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../cf/worker.js'), 'utf8');
  const worker = vm.runInNewContext(source.replace(/^import .*\r?\n|^export \{ Town \};\r?\n/gm, '')
    .replace('export default {', 'globalThis.worker = {') + '\nworker', { Request, Response, Headers, URL });
  const env = {
    VERSION: { id: 'version-two-abcdef' },
    ASSETS: { fetch: async () => new Response('ok', { status: 200, headers: { 'Content-Type': 'application/javascript' } }) }
  };
  for (const p of ['/war-v3/econ-model-data.js?v=version-two-', '/war-v3/map-models.js?v=version-two-', '/town3d.js?v=version-two-']) {
    const res = await worker.fetch(new Request('https://town.example' + p), env);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable', p);
  }
  for (const p of ['/war-v3/', '/war-v3/index.html', '/war-v3/war-scene.js']) {
    const res = await worker.fetch(new Request('https://town.example' + p), env);
    assert.equal(res.headers.get('cache-control'), 'no-cache', p);
  }
  const tex = await worker.fetch(new Request('https://town.example/war-v3/pbr-textures/plaster_basecolor.png'), env);
  assert.equal(tex.headers.get('cache-control'), 'public, max-age=2592000, stale-while-revalidate=86400');
});
