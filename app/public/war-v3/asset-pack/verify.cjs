'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('./manifest.json');
const pack = require('./settlement-props');
const buildingsManifest = require('./buildings-manifest.json');
const buildings = require('./building-assets');

function inspect(part) {
  const [kind, x, y, z, size, height, third, color, detail] = part;
  assert.ok(part.slice(1).every(Number.isFinite));
  assert.ok(size > 0 && height > 0);

  if (kind === 'cyl') {
    assert.ok(color >= 3 && Number.isInteger(color));
    return { radius: Math.hypot(x, z) + size, top: y + height, color: third };
  }
  const roof = kind === 'roof';
  assert.ok(roof || kind === 'box');
  assert.ok(third > 0);
  const depth = roof ? height : third;
  const rotation = roof ? 0 : detail || 0;
  let radius = 0;
  for (const dx of [-size / 2, size / 2]) {
    for (const dz of [-depth / 2, depth / 2]) {
      radius = Math.max(radius, Math.hypot(x + dx * Math.cos(rotation) + dz * Math.sin(rotation),
        z - dx * Math.sin(rotation) + dz * Math.cos(rotation)));
    }
  }
  return { radius, top: y + (roof ? Math.max(third, detail) : height), color };
}

assert.equal(pack.version, manifest.version);
assert.deepEqual(Object.keys(pack.models), manifest.assets.map(({ id }) => id));
for (const { id, name } of manifest.assets) {
  const model = pack.models[id];
  const received = [];
  const record = (kind) => (...args) => received.push([kind, ...args]);
  const sink = { box: record('box'), cyl: record('cyl'), roof: record('roof') };
  assert.equal(model.name, name);
  assert.ok(model.parts.length >= 8 && model.parts.length <= 28);
  assert.equal(pack.draw(id, sink), true);
  assert.deepEqual(received, model.parts);
  assert.ok(Object.isFrozen(model.parts));
  for (const part of received) {
    const bounds = inspect(part);
    assert.ok(bounds.radius <= model.radius, id + ' horizontal bounds');
    assert.ok(bounds.top <= model.height, id + ' vertical bounds');
    assert.ok(Number.isInteger(bounds.color) && bounds.color >= 0 && bounds.color <= 0xffffff);
  }
  console.log(id, received.length + ' primitives');
}
assert.equal(pack.draw('constructor', {}), false);

assert.equal(buildings.version, buildingsManifest.version);
assert.equal(buildings.assets.length, buildingsManifest.assets.length);
const pbrDir = path.resolve(__dirname, '..');
for (const spec of buildingsManifest.assets) {
  const registered = buildings.get(spec.id);
  assert.ok(registered, 'missing building asset ' + spec.id);
  assert.equal(registered.name, spec.name);
  assert.deepEqual(registered.dimsM, spec.dimsM);
  assert.ok(fs.existsSync(path.join(pbrDir, registered.file)), 'missing GLB ' + registered.file);
  if (registered.fileLod0) {
    assert.ok(fs.existsSync(path.join(pbrDir, registered.fileLod0)), 'missing LOD0 GLB ' + registered.fileLod0);
  }
  for (const role of spec.roles) {
    assert.equal(buildings.forRole(role).id, spec.id);
  }
  console.log(spec.id, '-> ' + registered.file);
}
assert.equal(buildings.get('constructor'), null);
assert.equal(buildings.forRole('constructor'), null);
