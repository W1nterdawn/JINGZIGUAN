const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const T = require('../public/vendor/three.min.js');
const test = require('node:test');
test('两张地图的模型可解码，营地和攻城场景能部署四个兵种', () => {
  const noop = () => {};
  const el = () => ({ style: {}, classList: {toggle:noop, add:noop}, setAttribute:noop, append:noop,
    replaceChildren:noop, appendChild:noop, remove:noop, addEventListener:noop, removeEventListener:noop,
    getBoundingClientRect: () => ({width:390,height:844}), getContext: () => ({fillRect:noop}) });
  class Renderer { constructor(){ this.shadowMap = {}; } setSize(){} setPixelRatio(){} dispose(){} }
  const ctx = { THREE:{...T,WebGLRenderer:Renderer,TextureLoader:class {
    load(url) {
      assert.ok(fs.existsSync(path.join(__dirname, '../public', url)), url);
      const texture = new T.Texture();
      texture.name = url;
      return texture;
    }
  }}, atob, console, document:{ createElement:el }, performance,
    requestAnimationFrame:()=>1, cancelAnimationFrame:noop, addEventListener:noop, removeEventListener:noop };
  ctx.window = ctx;
  vm.createContext(ctx);
  const load = name => vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/war-v3', name), 'utf8'), ctx);
  for (const mode of ['econ','war']) {
    load(mode + '-model-data.js');
    load('map-models.js');
    if (mode === 'econ') {
      for (const id of ['wudang', 'huigou', 'quanzhuang', 'school4', 'fengying']) {
        assert.ok(ctx.JZGMapModels.size(ctx.JZGMapModels.landmark(id)), id);
      }
    } else {
      for (const [id, name] of Object.entries({
        Road_Main_Straight: 'M_asphalt_road', Road_Vmain_Straight: 'M_concrete_modern',
        Road_Old_Straight: 'M_slate_plaza', Road_Lane_Straight: 'M_slate_plaza',
        Road_Track_Straight: 'M_rammed_earth', Bridge_Deck_01: 'M_slate_plaza'
      })) {
        const material = ctx.JZGMapModels.material(id, name);
        assert.ok(material?.map && material.normalMap, id);
        assert.equal(ctx.JZGMapModels.material(id, name), material, id);
      }
    }
    for (const id of Object.keys(ctx.JZG_MAP_DATA)) {
      const model = ctx.JZGMapModels.object(id, {x:2,y:0,z:3,r:0,sx:1,sz:2});
      const g = model.geometry;
      assert.equal(g.attributes.uv.count, g.attributes.position.count, id);
      assert.equal(g.groups.reduce((sum, group) => sum + group.count, 0), g.index.count, id);
      for (const group of g.groups) {
        const mat = model.material[group.materialIndex];
        assert.ok(mat.isMeshStandardMaterial && mat.map && mat.normalMap && mat.aoMap, id);
        assert.equal(mat.map.colorSpace, T.SRGBColorSpace);
        assert.equal(mat.normalMap.colorSpace, T.NoColorSpace);
        assert.equal(mat.roughnessMap, mat.metalnessMap);
      }
      const box = new T.Box3().setFromObject(model);
      assert.ok(box.min.x >= 1.499 && box.max.x <= 2.501 && box.min.z >= 1.999 && box.max.z <= 4.001, id);
    }
  }
  load('war-battle.js');
  load('war-field.js');
  const field = ctx.WarField.create(el(), {});
  const slots = ['spear','cav','arch','siege'].map((kind,col)=>({kind,row:0,col,count:4}));
  for (const battleMode of ['camp','siege']) field.setData({battleMode, aSlots:slots, dSlots:slots});
  field.dispose();
});
