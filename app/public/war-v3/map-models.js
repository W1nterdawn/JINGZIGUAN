/* Indexed map meshes baked from the same GLBs used by the asset viewer. */
(function (root) {
  'use strict';
  const T = root.THREE, records = root.JZG_MAP_DATA;
  const geometries = new Map();
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  function decode(Type, encoded) {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    return new Type(bytes.buffer);
  }
  function geometry(id) {
    if (geometries.has(id)) return geometries.get(id);
    const [size, xyz, colors, normals, index] = records[id];
    const packed = decode(Int16Array, xyz), positions = new Float32Array(packed.length);
    for (let i = 0; i < packed.length; i++) {
      const axis = i % 3;
      positions[i] = (packed[i] / 32767 - (axis === 1 ? 0 : 0.5)) * size[axis];
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(positions, 3));
    g.setAttribute('normal', new T.BufferAttribute(decode(Int8Array, normals), 3, true));
    g.setAttribute('color', new T.BufferAttribute(decode(Uint8Array, colors), 3, true));
    g.setIndex(new T.BufferAttribute(decode(Uint16Array, index), 1));
    g.computeBoundingSphere();
    geometries.set(id, g);
    return g;
  }
  function pose(id, f) {
    const size = records[id][0];
    const scale = Math.min(f.sx / size[0], f.sz / size[2]);
    const m = new T.Matrix4().makeRotationY(f.r || 0);
    m.scale(new T.Vector3(scale, scale, scale));
    return m.setPosition(f.x, f.y, f.z);
  }
  function place(batch, id, frame) {
    if (!records[id]) return false;
    if (!batch.models) batch.models = new Map();
    if (!batch.models.has(id)) batch.models.set(id, []);
    batch.models.get(id).push(pose(id, frame));
    return true;
  }
  function attach(parent, batch) {
    if (batch.models) batch.models.forEach((poses, id) => {
      const mesh = new T.InstancedMesh(geometry(id), material, poses.length);
      poses.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    });
    return parent;
  }
  function object(id, frame) {
    const mesh = new T.Mesh(geometry(id), material);
    mesh.applyMatrix4(pose(id, frame));
    mesh.receiveShadow = mesh.castShadow = true;
    return mesh;
  }
  const econ = {post:'PostOffice', gov:'TownHall', teahouse:'Teahouse', barber:'Barber', station:'Station',
    clinic:'Clinic', school:'School', home:'Home', inn:'Inn', grocery:'Grocery', cafe:'Cafe', diner:'Diner',
    flower:'FlowerShop', farmshop:'FarmShop', workshop:'Workshop', depot:'Depot', coop:'Coop', pigpen:'Pigpen', pond:'FishPond'};
  function shop(c) {
    if (['coop','pigpen','pond'].includes(c.shop)) return 'Econ_' + econ[c.shop];
    const house = ['home','yard'].includes(c.shop), works = ['depot','workshop'].includes(c.shop);
    if (+c.look === 4 || +c.look === 5 && works) return 'Econ_Modern' + (works ? 'Factory' : house ? 'House' : 'Shop');
    if (+c.look === 5) return house ? 'Econ_XinzhongVilla' : 'Econ_XinzhongShop';
    if (c.shop === 'yard') return 'Build_Courtyard3_01';
    return 'Econ_' + (econ[c.shop] || 'Grocery');
  }
  function landmark(id) {
    if (econ[id]) return 'Econ_' + econ[id];
    const name = id.split('_').map(s => s[0].toUpperCase() + s.slice(1)).join('');
    return 'Landmark_' + name;
  }
  root.JZGMapModels = { place, attach, object, shop, landmark, size: id => records[id][0], origin: id => records[id][5] };
})(window);
