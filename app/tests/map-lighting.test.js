const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('../public/vendor/three.min.js');

const window = { THREE };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/map-lighting.js'), 'utf8'), { window });
const lighting = window.JZGMapLighting;

test('两张地图按北京时间采样，午夜衔接且清晨和傍晚逐步过渡', () => {
  assert.equal(lighting.hourAt(Date.UTC(2026, 10, 24, 16)), 0);
  assert.equal(lighting.hourAt(Date.UTC(2026, 10, 24, 22, 30)), 6.5);
  const night = lighting.sample(0, 'sun'), dawn = lighting.sample(6.5, 'sun');
  const noon = lighting.sample(12, 'sun'), sunset = lighting.sample(18, 'sun');
  assert.equal(night.top, lighting.sample(24, 'sun').top);
  assert.ok(night.sunPower < dawn.sunPower && dawn.sunPower < noon.sunPower);
  assert.ok(sunset.sun.r > sunset.sun.b && sunset.glow > noon.glow);
});

test('雨雪叠加在当前时段的色调上，晴雨切换保留同一日照时段', () => {
  const clear = lighting.sample(12, 'sun'), rain = lighting.sample(12, 'rain');
  const snow = lighting.sample(12, 'snow'), nightRain = lighting.sample(23, 'rain');
  assert.ok(rain.sunPower < clear.sunPower && rain.far < clear.far);
  assert.equal(rain.glow, clear.glow);
  assert.notEqual(snow.ground.getHex(), clear.ground.getHex());
  assert.notEqual(nightRain.top, rain.top);
});
