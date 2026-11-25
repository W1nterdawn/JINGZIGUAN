/* 轻量级零依赖标准 glTF 2.0 (.glb) PBR 加载器（支持内嵌 PNG BaseColor / Normal / ORM） */
(function (root) {
  'use strict';

  function decodeBlobImage(bytes, mime) {
    return new Promise(function (resolve, reject) {
      var blob = new Blob([bytes], { type: mime || 'image/png' });
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function (e) { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  function makeTypedArray(compType, buf, byteOffset, count, itemSize) {
    var total = count * itemSize;
    if (compType === 5126) return new Float32Array(buf, byteOffset, total);
    if (compType === 5125) return new Uint32Array(buf, byteOffset, total);
    if (compType === 5123) return new Uint16Array(buf, byteOffset, total);
    if (compType === 5121) return new Uint8Array(buf, byteOffset, total);
    throw new Error('Unsupported componentType ' + compType);
  }

  var ITEM_SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

  async function loadGLB(THREE, url) {
    var resp = await fetch(url);
    if (!resp.ok) throw new Error('HTTP ' + resp.status + ' loading ' + url);
    var ab = await resp.arrayBuffer();
    var dv = new DataView(ab);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Invalid GLB header');

    var offset = 12;
    var json = null, binOffset = 0, binLen = 0;
    while (offset < ab.byteLength) {
      var cLen = dv.getUint32(offset, true);
      var cType = dv.getUint32(offset + 4, true);
      var cStart = offset + 8;
      if (cType === 0x4e4f534a) {
        json = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(ab, cStart, cLen)));
      } else if (cType === 0x004e4942) {
        binOffset = cStart; binLen = cLen;
      }
      offset = cStart + cLen;
    }

    // 解码全部内嵌 PNG 贴图
    var loadedImages = await Promise.all((json.images || []).map(function (imgDef) {
      var bv = json.bufferViews[imgDef.bufferView];
      var slice = new Uint8Array(ab, binOffset + (bv.byteOffset || 0), bv.byteLength);
      return decodeBlobImage(slice, imgDef.mimeType);
    }));

    function makeTexture(texIdx, isSRGB) {
      if (texIdx == null) return null;
      var tDef = json.textures[texIdx];
      var img = loadedImages[tDef.source];
      var tex = new THREE.Texture(img);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.flipY = false; // glTF 2.0 规范：UV 原点在左上，不翻转 Y
      tex.anisotropy = 8;
      if (isSRGB && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
      else if (THREE.NoColorSpace) tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    }

    var allMeshes = json.meshes || [];
    var matHasColor = new Map();
    allMeshes.forEach(function (m) {
      (m.primitives || []).forEach(function (p) {
        if (p.material != null && p.attributes.COLOR_0 != null) matHasColor.set(p.material, true);
      });
    });

    var mats = (json.materials || []).map(function (mDef, idx) {
      var pbr = mDef.pbrMetallicRoughness || {};
      var bcTex = pbr.baseColorTexture ? makeTexture(pbr.baseColorTexture.index, true) : null;
      var ormTex = pbr.metallicRoughnessTexture ? makeTexture(pbr.metallicRoughnessTexture.index, false) : null;
      var norTex = mDef.normalTexture ? makeTexture(mDef.normalTexture.index, false) : null;
      var matOpts = {
        name: mDef.name || '',
        map: bcTex,
        normalMap: norTex,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: ormTex,
        metalnessMap: ormTex,
        aoMap: ormTex,
        aoMapIntensity: mDef.occlusionTexture ? (mDef.occlusionTexture.strength || 0.75) : 0.75,
        roughness: pbr.roughnessFactor != null ? pbr.roughnessFactor : 1.0,
        metalness: pbr.metallicFactor != null ? pbr.metallicFactor : 1.0,
        vertexColors: !!matHasColor.get(idx)
      };
      if (Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length >= 3) {
        matOpts.color = new THREE.Color(pbr.baseColorFactor[0], pbr.baseColorFactor[1], pbr.baseColorFactor[2]);
      }
      if (Array.isArray(mDef.emissiveFactor) && mDef.emissiveFactor.length >= 3) {
        matOpts.emissive = new THREE.Color(mDef.emissiveFactor[0], mDef.emissiveFactor[1], mDef.emissiveFactor[2]);
      }
      return new THREE.MeshStandardMaterial(matOpts);
    });

    function readAccessor(idx) {
      var acc = json.accessors[idx];
      var bv = json.bufferViews[acc.bufferView];
      var itemSize = ITEM_SIZE[acc.type];
      var arr = makeTypedArray(acc.componentType, ab, binOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0), acc.count, itemSize);
      return { arr: arr, itemSize: itemSize };
    }

    function buildMeshPrimitives(meshDef, targetGroup) {
      (meshDef.primitives || []).forEach(function (p) {
        var geo = new THREE.BufferGeometry();
        if (p.attributes.POSITION != null) {
          var pos = readAccessor(p.attributes.POSITION);
          geo.setAttribute('position', new THREE.BufferAttribute(pos.arr, pos.itemSize));
        }
        if (p.attributes.NORMAL != null) {
          var nor = readAccessor(p.attributes.NORMAL);
          geo.setAttribute('normal', new THREE.BufferAttribute(nor.arr, nor.itemSize));
        }
        if (p.attributes.TEXCOORD_0 != null) {
          var uv = readAccessor(p.attributes.TEXCOORD_0);
          geo.setAttribute('uv', new THREE.BufferAttribute(uv.arr, uv.itemSize));
          geo.setAttribute('uv2', new THREE.BufferAttribute(uv.arr, uv.itemSize)); // aoMap 需要 uv2
        }
        if (p.attributes.COLOR_0 != null) {
          var col = readAccessor(p.attributes.COLOR_0);
          geo.setAttribute('color', new THREE.BufferAttribute(col.arr, col.itemSize));
        }
        if (p.indices != null) {
          var idxs = readAccessor(p.indices);
          geo.setIndex(new THREE.BufferAttribute(idxs.arr, 1));
        }
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
        var mesh = new THREE.Mesh(geo, mats[p.material] || new THREE.MeshStandardMaterial());
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        targetGroup.add(mesh);
      });
    }

    var group = new THREE.Group();
    group.name = (json.scenes && json.scenes[0] && json.scenes[0].name) || (allMeshes[0] && allMeshes[0].name) || 'GLB';
    var nodes = json.nodes || [];
    if (nodes.length > 1) {
      function buildNode(nodeIdx) {
        var nDef = nodes[nodeIdx];
        var g = new THREE.Group();
        g.name = nDef.name || ('node_' + nodeIdx);
        if (nDef.translation) g.position.set(nDef.translation[0], nDef.translation[1], nDef.translation[2]);
        if (nDef.rotation) g.quaternion.set(nDef.rotation[0], nDef.rotation[1], nDef.rotation[2], nDef.rotation[3]);
        if (nDef.scale) g.scale.set(nDef.scale[0], nDef.scale[1], nDef.scale[2]);
        if (nDef.mesh != null && allMeshes[nDef.mesh]) buildMeshPrimitives(allMeshes[nDef.mesh], g);
        (nDef.children || []).forEach(function (ci) { g.add(buildNode(ci)); });
        return g;
      }
      var roots = (json.scenes && json.scenes[json.scene || 0] && json.scenes[json.scene || 0].nodes) || [0];
      roots.forEach(function (ri) { group.add(buildNode(ri)); });
    } else if (allMeshes[0]) {
      buildMeshPrimitives(allMeshes[0], group);
    }
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    var size = new THREE.Vector3(), center = new THREE.Vector3();
    if (!bounds.isEmpty()) { bounds.getSize(size); bounds.getCenter(center); }
    return { group: group, materials: mats, bounds: bounds, size: size, center: center };
  }

  root.JZG_GLB = { loadGLB: loadGLB };
})(window);
