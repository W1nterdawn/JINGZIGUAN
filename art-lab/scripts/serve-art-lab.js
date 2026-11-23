'use strict';

/* Jingziguan V3 Art Lab — 独立 Lookdev & QA 预览服务（纯静态，不碰主项目代码与数据） */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.argv[2] || 3090);
const LAB_ROOT = path.resolve(__dirname, '..');
const VENDOR_ROOT = path.resolve(__dirname, '..', '..', 'app', 'public', 'vendor');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function serveFile(res, filePath) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/' || urlPath === '/viewer') {
    res.writeHead(302, { Location: '/viewer/' }); res.end(); return;
  }
  if (urlPath.startsWith('/vendor/')) {
    const p = path.resolve(VENDOR_ROOT, urlPath.slice('/vendor/'.length));
    if (!p.startsWith(VENDOR_ROOT)) { res.writeHead(403); res.end(); return; }
    return serveFile(res, p);
  }
  if (urlPath.startsWith('/art-assets/')) {
    const p = path.resolve(LAB_ROOT, 'assets', urlPath.slice('/art-assets/'.length));
    if (!p.startsWith(LAB_ROOT)) { res.writeHead(403); res.end(); return; }
    return serveFile(res, p);
  }
  let rel = urlPath.replace(/^\/+/, '');
  if (rel.endsWith('/')) rel += 'index.html';
  const p = path.resolve(LAB_ROOT, rel);
  if (!p.startsWith(LAB_ROOT)) { res.writeHead(403); res.end(); return; }
  serveFile(res, p);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Art Lab Lookdev Studio listening on 0.0.0.0:${PORT}`);
  console.log(`  Local: http://127.0.0.1:${PORT}/viewer/`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) {
        console.log(`  LAN (${name}): http://${ni.address}:${PORT}/viewer/`);
      }
    }
  }
});
