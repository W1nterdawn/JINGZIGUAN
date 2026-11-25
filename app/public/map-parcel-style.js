/* The economic map's parcel surface and palette. */
(function (root) {
  'use strict';

  const fieldTones = Object.freeze([
    [0xc3cf8e, 0xa6b46e],
    [0xd9c983, 0xc2ae5e],
    [0xaebf7a, 0x8fa35a],
    [0xcbd59c, 0xb1bf7c],
    [0xb9c48a, 0x9aa96a]
  ].map(tone => Object.freeze(tone)));
  const roadsideGround = 0xd9c9a2;
  const builtFill = 0xd9ccb0;

  function fieldTone(x, y) {
    const seed = Math.sin(x * 1.7 * 127.1 + y * 2.3 * 311.7) * 43758.5453;
    return fieldTones[Math.floor((seed - Math.floor(seed)) * fieldTones.length)];
  }

  function roadsideFill(inCore) {
    return inCore ? 0xf0e4c4 : 0xdfd2a6;
  }

  function boundary(isField) {
    return isField ? 0x8d7a55 : 0xc2ad84;
  }
  const edges = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  function surfaceHeight(face, x, z) {
    const a = face[0];
    for (let k = 1; k < 3; k++) {
      const b = face[k], c = face[k + 1];
      const bx = b[0] - a[0], bz = b[2] - a[2], cx = c[0] - a[0], cz = c[2] - a[2];
      const det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-7) continue;
      const u = ((x - a[0]) * cz - (z - a[2]) * cx) / det;
      const v = (bx * (z - a[2]) - bz * (x - a[0])) / det;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) return a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
    }
    return null;
  }

  function drawTile(face, parcel, color, neighborAt, drawQuad) {
    drawQuad(face[0], face[1], face[2], face[3], color);
    if (parcel.owner || parcel.pid == null) return;
    for (const [k, [dx, dz]] of edges.entries()) {
      const other = neighborAt(dx, dz);
      if (other?.pid == null || other.owner || other.pid === parcel.pid ||
          !['lot', 'field', 'hill'].includes(other.terrain)) continue;
      const fieldBoundary = parcel.terrain === 'field' && other.terrain === 'field' &&
        (parcel.fieldId ?? parcel.pid) !== (other.fieldId ?? other.pid);
      if (!fieldBoundary && (parcel.height < other.height || (parcel.height === other.height && parcel.pid > other.pid))) continue;
      const a = face[k], b = face[(k + 1) % 4];
      const x = b[0] - a[0], z = b[2] - a[2], length = Math.hypot(x, z);
      if (length < 0.04) continue;
      const edge = boundary(parcel.terrain === 'field');
      const mix = shift => Math.round((color >> shift & 255) * 0.39 + (edge >> shift & 255) * 0.61);
      const seam = fieldBoundary ? edge : (mix(16) << 16) | (mix(8) << 8) | mix(0);
      // 田块两侧各画旧版经济地图的田埂宽度，临街边界和同一田块的分界保留细线。
      const width = fieldBoundary ? 0.07 : 0.028;
      const dx0 = x * 0.008 / length, dz0 = z * 0.008 / length;
      const u = a[0] + dx0, v = a[2] + dz0, s = b[0] - dx0, t = b[2] - dz0;
      const point = (px, pz, y) => [px, (surfaceHeight(face, px, pz) ?? y) + 0.002, pz];
      const inner = (px, pz, y, to) => {
        const ix = to[0] - px, iz = to[2] - pz;
        const fraction = Math.min(0.25, width * length / Math.max(1e-6, x * iz - z * ix));
        return point(px + ix * fraction, pz + iz * fraction, y);
      };
      drawQuad(point(u, v, a[1]), point(s, t, b[1]), inner(s, t, b[1], face[(k + 2) % 4]), inner(u, v, a[1], face[(k + 3) % 4]), seam);
    }
  }

  root.JZGParcelStyle = Object.freeze({ fieldTones, fieldTone, roadsideGround, roadsideFill, builtFill, boundary, surfaceHeight, drawTile });
})(window);
