'use strict';

/* V3 商会战争本地局域网预览服务器（纯静态，不碰任何线上/本地数据库）
 * 用法：node app/scripts/serve-war-v3.js [port]
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.argv[2] || process.env.WAR_PORT || 3080);
const ROOT = path.resolve(__dirname, '..', 'public');
const PREVIEW_ROOT = path.join(ROOT, 'war-v3');
const SHARED_ASSETS = new Set(['vendor/three.min.js', 'map-lighting.js', 'terrain.js', 'map-parcel-style.js', 'townicons.js', 'assets/jzg-mark.png']
  .map((name) => path.join(ROOT, name)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/' || urlPath === '/war-v3') {
    res.writeHead(302, { Location: '/war-v3/' });
    res.end();
    return;
  }
  let rel;
  try { rel = decodeURIComponent(urlPath); }
  catch { res.writeHead(400).end(); return; }
  if (rel.endsWith('/')) rel += 'index.html';
  const filePath = path.resolve(ROOT, '.' + rel);
  if (!filePath.startsWith(PREVIEW_ROOT + path.sep) && !SHARED_ASSETS.has(filePath)) {
    res.writeHead(404).end();
    return;
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`V3 War Preview Server listening on 0.0.0.0:${PORT}`);
  console.log(`  Local: http://127.0.0.1:${PORT}/war-v3/`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) {
        console.log(`  LAN (${name}): http://${ni.address}:${PORT}/war-v3/`);
      }
    }
  }
});
