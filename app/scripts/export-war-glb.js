'use strict';

/* 导出商会战争 V3 所有 14 个独立 3D 模型为标准二进制 glTF 2.0 (.glb) 文件
 * 用法：node app/scripts/export-war-glb.js
 * 输出目录：app/public/war-v3/assets/*.glb + manifest.json
 */
const fs = require('fs');
const path = require('path');
const WAR_DATA = require('../public/war-v3/war-data.js');
const WAR_MODELS = require('../public/war-v3/war-models.js');

function packGlb(name, raw) {
  const posArr = new Float32Array(raw.pos);
  const norArr = new Float32Array(raw.nor);
  const colArr = new Float32Array(raw.col);
  const vCount = posArr.length / 3;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < posArr.length; i += 3) {
    if (posArr[i] < minX) minX = posArr[i];
    if (posArr[i + 1] < minY) minY = posArr[i + 1];
    if (posArr[i + 2] < minZ) minZ = posArr[i + 2];
    if (posArr[i] > maxX) maxX = posArr[i];
    if (posArr[i + 1] > maxY) maxY = posArr[i + 1];
    if (posArr[i + 2] > maxZ) maxZ = posArr[i + 2];
  }

  const posBuf = Buffer.from(posArr.buffer, posArr.byteOffset, posArr.byteLength);
  const norBuf = Buffer.from(norArr.buffer, norArr.byteOffset, norArr.byteLength);
  const colBuf = Buffer.from(colArr.buffer, colArr.byteOffset, colArr.byteLength);
  const binRaw = Buffer.concat([posBuf, norBuf, colBuf]);
  const binPadLen = (4 - (binRaw.length % 4)) % 4;
  const binBuf = binPadLen ? Buffer.concat([binRaw, Buffer.alloc(binPadLen)]) : binRaw;

  const gltf = {
    asset: { version: '2.0', generator: 'Jingziguan V3 War Asset Exporter' },
    scene: 0,
    scenes: [{ name: name, nodes: [0] }],
    nodes: [{ name: name, mesh: 0 }],
    materials: [{
      name: 'LowPolyVertexColor',
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        metallicFactor: 0.05,
        roughnessFactor: 0.85
      }
    }],
    meshes: [{
      name: name,
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 },
        material: 0,
        mode: 4
      }]
    }],
    buffers: [{ byteLength: binRaw.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBuf.length, target: 34962 },
      { buffer: 0, byteOffset: posBuf.length, byteLength: norBuf.length, target: 34962 },
      { buffer: 0, byteOffset: posBuf.length + norBuf.length, byteLength: colBuf.length, target: 34962 }
    ],
    accessors: [
      {
        bufferView: 0, componentType: 5126, count: vCount, type: 'VEC3',
        min: [minX, minY, minZ], max: [maxX, maxY, maxZ]
      },
      { bufferView: 1, componentType: 5126, count: vCount, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: vCount, type: 'VEC3' }
    ]
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPadLen = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPadLen) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPadLen, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLen, 8);

  const jsonChunkHeader = Buffer.alloc(8);
  jsonChunkHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binChunkHeader = Buffer.alloc(8);
  binChunkHeader.writeUInt32LE(binBuf.length, 0);
  binChunkHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return {
    glb: Buffer.concat([header, jsonChunkHeader, jsonBuf, binChunkHeader, binBuf]),
    vertices: vCount,
    triangles: Math.floor(vCount / 3)
  };
}

const outDir = path.join(__dirname, '..', 'public', 'war-v3', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const manifestPath = path.join(outDir, 'manifest.json');
const existingManifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : [];
const preservedPbr = existingManifest.filter((m) => m.pbr);
const manifest = [];
for (const item of WAR_DATA.ASSET_CATALOG) {
  if (item.kind !== 'proc') continue; // PBR 建筑 GLB 由 art-lab/scripts/upgrade-pbr-buildings.js 与 build-benchmark-assets.js 输出
  const raw = WAR_MODELS.buildRaw(item.id, WAR_DATA.FACTIONS.qinchuan.color);
  const res = packGlb(item.id, raw);
  const outPath = path.join(outDir, item.id + '.glb');
  fs.writeFileSync(outPath, res.glb);
  manifest.push({
    id: item.id,
    name: item.name,
    category: item.category,
    file: 'assets/' + item.id + '.glb',
    bytes: res.glb.length,
    vertices: res.vertices,
    triangles: res.triangles
  });
}

const fullManifest = manifest.concat(preservedPbr);
fs.writeFileSync(manifestPath, JSON.stringify(fullManifest, null, 2), 'utf8');
console.log('Exported', manifest.length, 'procedural unit GLB assets (preserved', preservedPbr.length, 'PBR building GLBs) to', outDir);
manifest.forEach(m => console.log(`  - ${m.file} (${m.triangles} tris, ${(m.bytes / 1024).toFixed(1)} KB)`));
