'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const T = require('../public/vendor/three.min.js');

test('冲车展台通过车身、车轮和撞木演示接触攻击', () => {
  const scene = fs.readFileSync(path.join(__dirname, '../public/war-v3/war-scene.js'), 'utf8');
  const source = scene.slice(scene.indexOf('    function createViewerCombatFx('), scene.indexOf('    var viewerStdMat ='));
  const S = { viewerCombat: true };
  const ctx = vm.createContext({ T, S, performance: { now: () => 1000 } });
  vm.runInContext(source, ctx);

  const cart = new T.Group();
  const log = new T.Group();
  const wheel = new T.Group();
  cart.position.z = 1.5;
  log.name = 'ram_log';
  log.position.z = 0.3;
  wheel.name = 'wheel_0';
  cart.add(log, wheel);
  ctx.viewerCombatState = ctx.createViewerCombatFx(cart, 'siege');

  ctx.updateViewerCombat(1 + 0.52 / 0.48);
  assert.ok(cart.position.z > 1.5 && wheel.rotation.x > 0);
  assert.ok(log.position.z < 0.3);
  ctx.updateViewerCombat(1 + 0.64 / 0.48);
  assert.ok(log.position.z > 0.3);
  assert.equal(ctx.viewerCombatState.fxGroup.children.length, 0);
  S.viewerCombat = false;
  ctx.updateViewerCombat(10);
  assert.equal(cart.position.z, 1.5);
  assert.equal(log.position.z, 0.3);
  assert.equal(wheel.rotation.x, 0);
});
