/* Map geometry and material groups share the original GLB textures across instances. */
(function (root) {
  'use strict';
  const T = root.THREE, records = root.JZG_MAP_DATA;
  const geometries = new Map();
  const textures = new Map(), materials = new Map(), palettes = new Map();
  const listeners = new Set(), waiters = [];
  const loader = new T.TextureLoader();
  const trackAsync = typeof Image !== 'undefined' && loader.load === T.TextureLoader.prototype.load;
  let pending = 0;
  function flushWaiters() {
    if (pending > 0 || !waiters.length) return;
    const list = waiters.splice(0, waiters.length);
    list.forEach(fn => { try { fn(); } catch (e) {} });
  }
  function onTextureLoad(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  function whenTexturesReady(cb, timeoutMs = 2500) {
    if (typeof cb !== 'function') return;
    if (pending <= 0) { cb(); return; }
    let called = false;
    const done = () => {
      if (called) return;
      called = true;
      clearTimeout(timer);
      cb();
    };
    const timer = setTimeout(done, timeoutMs);
    waiters.push(done);
  }
  function texture(name, srgb = false) {
    const key = name + (srgb ? ':srgb' : ':linear');
    if (!textures.has(key)) {
      if (trackAsync) pending++;
      let settled = false;
      const onDone = () => {
        if (settled) return;
        settled = true;
        if (trackAsync) pending = Math.max(0, pending - 1);
        listeners.forEach(fn => { try { fn(); } catch (e) {} });
        flushWaiters();
      };
      const map = loader.load('/war-v3/pbr-textures/' + name, onDone, undefined, onDone);
      map.flipY = false;
      map.wrapS = map.wrapT = T.RepeatWrapping;
      map.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
      map.anisotropy = 8;
      textures.set(key, map);
    }
    return textures.get(key);
  }
  function materialFromSpec(spec) {
    const key = JSON.stringify(spec);
    if (!materials.has(key)) {
      materials.set(key, new T.MeshStandardMaterial({
        name: spec.name, vertexColors: true, color: new T.Color(...spec.color),
        emissive: new T.Color(...spec.emissive), map: texture(spec.base, true),
        normalMap: texture(spec.normal), normalScale: new T.Vector2(spec.scale, spec.scale),
        roughnessMap: texture(spec.orm), metalnessMap: texture(spec.orm),
        metalness: spec.metallic, roughness: spec.rough,
        aoMap: texture(spec.ao), aoMapIntensity: spec.strength
      }));
    }
    return materials.get(key);
  }
  function palette(id) {
    if (palettes.has(id)) return palettes.get(id);
    const list = records[id][7].map(([index]) => materialFromSpec(records[id][8][index]));
    palettes.set(id, list);
    return list;
  }
  function decode(Type, encoded) {
    let bytes;
    if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(encoded);
    else {
      const raw = atob(encoded);
      bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    }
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
    g.setAttribute('uv', new T.BufferAttribute(decode(Float32Array, records[id][6]), 2));
    let start = 0;
    records[id][7].forEach(([, count], slot) => {
      g.addGroup(start, count, slot);
      start += count;
    });
    g.userData.mapModel = true;
    g.computeBoundingSphere();
    geometries.set(id, g);
    return g;
  }
  function pose(id, f) {
    const size = records[id][0];
    const scaleX = f.sx / size[0], scaleZ = f.sz / size[2];
    const scale = f.fitWidth ? scaleZ : Math.min(scaleX, scaleZ);
    const m = new T.Matrix4().makeRotationY(f.r || 0);
    m.scale(new T.Vector3(f.fitWidth ? scaleX : scale, f.sy == null ? scale : f.sy / size[1], scale));
    return m.setPosition(f.x, f.y, f.z);
  }
  function place(batch, id, frame, pickTarget) {
    if (!records[id]) return false;
    if (!batch.models) batch.models = new Map();
    if (!batch.models.has(id)) batch.models.set(id, []);
    const matrix = pose(id, frame);
    if (pickTarget) matrix.pickTarget = pickTarget;
    batch.models.get(id).push(matrix);
    return true;
  }
  function attach(parent, batch) {
    if (batch.models) batch.models.forEach((poses, id) => {
      const mesh = new T.InstancedMesh(geometry(id), palette(id), poses.length);
      poses.forEach((m, i) => mesh.setMatrixAt(i, m));
      if (poses.some(m => m.pickTarget)) mesh.userData.pickTargets = poses.map(m => m.pickTarget);
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    });
    return parent;
  }
  function object(id, frame) {
    const mesh = new T.Mesh(geometry(id), palette(id));
    mesh.applyMatrix4(pose(id, frame));
    mesh.receiveShadow = mesh.castShadow = true;
    return mesh;
  }
  function material(id, name) {
    const spec = records[id]?.[8].find(entry => entry.name === name);
    return spec ? materialFromSpec(spec) : null;
  }
  function pedestrians(count) {
    const names = ['ped_body', 'ped_head', 'arm_l', 'arm_r', 'leg_l', 'leg_r'];
    const swing = [0, 0, -0.46, 0.46, 0.63, -0.63];
    const group = new T.Group();
    group.name = 'actor_pedestrian';
    const parts = names.map((name, i) => {
      const id = 'Actor_Pedestrian_' + name;
      const record = records[id], pivot = record[9], origin = record[5];
      const inst = new T.InstancedMesh(geometry(id), palette(id), count);
      inst.name = name;
      inst.count = 0;
      inst.frustumCulled = false;
      inst.receiveShadow = true;
      inst.instanceMatrix.setUsage(T.DynamicDrawUsage);
      group.add(inst);
      return { inst, pivot, origin, swing: swing[i] };
    });
    const floor = Math.min(...parts.map(part => part.origin[1]));
    const height = Math.max(...names.map(name => {
      const record = records['Actor_Pedestrian_' + name];
      return record[5][1] + record[0][1];
    })) - floor;
    const scale = 0.14 / height;
    const scaleVector = new T.Vector3(scale, scale, scale);
    const placement = new T.Matrix4(), joint = new T.Matrix4(), offset = new T.Matrix4();
    return {
      group,
      setPose(i, x, y, z, yaw, cycle) {
        const step = Math.sin(cycle);
        placement.makeRotationY(yaw).scale(scaleVector).setPosition(x, y + Math.abs(step) * 0.0028, z);
        for (const { inst, pivot, origin, swing } of parts) {
          joint.makeRotationX(step * swing).setPosition(pivot[0], pivot[1] - floor, pivot[2]);
          offset.makeTranslation(origin[0] - pivot[0], origin[1] - pivot[1], origin[2] - pivot[2]);
          inst.setMatrixAt(i, joint.multiply(offset).premultiply(placement));
        }
      },
      commit() {
        for (const { inst } of parts) {
          inst.count = count;
          inst.instanceMatrix.needsUpdate = true;
        }
      }
    };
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
  const economicLandmarks = {wudang:'Wudang', quanzhuang:'Quanzhuang', huigou:'HuigouSchool',
    school4:'School4', fengying:'FengyingPlaza'};
  function landmark(id) {
    if (economicLandmarks[id]) return 'Econ_' + economicLandmarks[id];
    if (econ[id]) return 'Econ_' + econ[id];
    const name = id.split('_').map(s => s[0].toUpperCase() + s.slice(1)).join('');
    return 'Landmark_' + name;
  }
  function bridgeSegments(points, isBridge) {
    return points.slice(1).map((b, i) => {
      const a = points[i];
      return isBridge(a.x, a.y) || isBridge(b.x, b.y) || isBridge((a.x + b.x) / 2, (a.y + b.y) / 2);
    });
  }
  function bridgeGradeOffsets(points, spans) {
    const offsets = new Float32Array(points.length);
    for (let i = 0; i < spans.length; i++) {
      if (!spans[i]) continue;
      const start = i, distance = [0];
      do {
        const a = points[i], b = points[i + 1];
        distance.push(distance[distance.length - 1] + Math.hypot(a.x - b.x, a.y - b.y));
        i++;
      } while (spans[i]);
      const length = distance[distance.length - 1];
      for (let k = start + 1; k < i && length > 0; k++) {
        const t = distance[k - start] / length;
        offsets[k] = points[start].h * (1 - t) + points[i].h * t - points[k].h;
      }
    }
    return offsets;
  }
  function bridgeSides(batch, points, spans, width, lift, offsetLine, vertexAt, colors) {
    const face = (a, b, c, d, color) => {
      batch.tri(a, b, c, color); batch.tri(a, c, d, color);
      batch.tri(a, c, b, color); batch.tri(a, d, c, color);
    };
    for (const side of [-1, 1]) {
      const outer = offsetLine(points, side * width / 2);
      const inner = offsetLine(points, side * (width / 2 - 0.037));
      const row = (line, i, height) => vertexAt(line[i][0], line[i][1], lift + height, i);
      for (let i = 0; i < spans.length; i++) {
        if (!spans[i]) continue;
        const a = row(outer, i, 0.078), b = row(outer, i + 1, 0.078);
        const c = row(inner, i + 1, 0.078), d = row(inner, i, 0.078);
        face(a, b, c, d, colors.railTop);
        face(a, b, row(outer, i + 1, -0.065), row(outer, i, -0.065), colors.rail);
        face(d, c, row(inner, i + 1, 0), row(inner, i, 0), colors.rail);
        if (!spans[i - 1]) face(a, d, row(inner, i, 0), row(outer, i, -0.065), colors.rail);
        if (!spans[i + 1]) face(b, c, row(inner, i + 1, 0), row(outer, i + 1, -0.065), colors.rail);
      }
    }
  }
  root.JZGMapModels = { place, attach, object, material, pedestrians, shop, landmark, bridgeSegments, bridgeGradeOffsets, bridgeSides, onTextureLoad, whenTexturesReady, size: id => records[id]?.[0],
    origin: id => records[id]?.[5] };
})(window);
