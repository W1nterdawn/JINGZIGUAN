'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const world = require('../world.js');

const origin = 'https://jingziguan.vip';
const dir = path.join(__dirname, '../public/war-v3');
const sha = data => createHash('sha256').update(data).digest('hex');

async function get(route) {
  const response = await fetch(origin + route, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`${route}: HTTP ${response.status}`);
  return response.text();
}

async function main() {
  const [raw, terrain, renderer] = await Promise.all(['/api/town', '/terrain.js', '/town3d.js'].map(get));
  const { cfg, plots, weather, now, guest } = JSON.parse(raw);
  const { w, h, mapVersion, roads, landmarks, places, regions } = cfg;
  if (!guest || w !== world.W || h !== world.H || plots.length !== w * h) {
    throw new Error('Unexpected public town dimensions or payload');
  }
  const cells = new Array(w * h);
  const sourceLandmarks = Object.fromEntries(world.landmarkList().map(lm => [world.MAP[lm.y][lm.x], lm.id]));
  for (const { x, y, terrain, landmark } of plots) {
    const index = y * w + x;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= w || y >= h || cells[index]) {
      throw new Error('Invalid public map cell');
    }
    // The public API exposes terrain types. Use the matching source grid to retain road subtypes and historic symbols.
    if (world.terrainAt(x, y) !== terrain || (terrain === 'landmark' && sourceLandmarks[world.MAP[y][x]] !== landmark)) {
      throw new Error(`Public map differs from the source grid at ${x},${y}`);
    }
    cells[index] = true;
  }
  const terrainWindow = {};
  vm.runInNewContext(terrain, { window: terrainWindow }, { timeout: 2000 });
  const dem = terrainWindow.JZG_TERRAIN;
  if (!dem || dem.cols < w + 2 * dem.pad || dem.rows < h + 2 * dem.pad) throw new Error('Unexpected public elevation grid');
  if (!['sun', 'cloud', 'rain', 'snow'].includes(weather.k) || !Number.isFinite(now) || weather.until <= now) {
    throw new Error('Invalid public weather');
  }
  const source = {
    origin, mapVersion, capturedAt: new Date().toISOString(), reportedAt: new Date(now).toISOString(),
    terrainSha256: sha(terrain), rendererSha256: sha(renderer),
    rendererMatchesCheckout: sha(renderer.replace(/\r\n/g, '\n')) ===
      sha(fs.readFileSync(path.join(dir, '../town3d.js'), 'utf8').replace(/\r\n/g, '\n')),
    weather: { k: weather.k, name: weather.name, until: weather.until, next: weather.next }
  };
  const snapshot = { w, h, roads, landmarks, places, regions, map: world.MAP, source };
  fs.writeFileSync(path.join(dir, 'town-terrain.js'), terrain);
  fs.writeFileSync(path.join(dir, 'town-map.snapshot.json'), JSON.stringify(snapshot) + '\n');
  console.log(`Map ${mapVersion}: ${w}×${h}, ${roads.length} roads, ${landmarks.length} landmarks, ${weather.name}`);
  console.log(source);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
