/* Shared Beijing-time lighting and weather for the town and war maps. */
(function (root) {
  'use strict';
  const T = root.THREE;
  // Hour, sun color and strength, sky strength, fog, sky top/bottom, lantern glow, sky/ground light.
  const sky = [
    [0, 0x8fa3e0, 0.36, 0.66, 0x27334f, 0x161f38, 0x333f5c, 1, 0x7f93cc, 0x343a50],
    [5, 0xb7a6d8, 0.48, 0.7, 0x6f7898, 0x5f6e98, 0xc0a8ac, 0.75, 0x9a9fc8, 0x4a4652],
    [6.5, 0xffc9a0, 0.95, 0.9, 0xe9d6c6, 0xf3d9c4, 0xefe4cf, 0.1, 0xffe8d0, 0x9a8c74],
    [9, 0xfff0d6, 1.35, 1.1, 0xdde5dc, 0xdfe8e4, 0xe9e2cc, 0, 0xfff6e2, 0xa89c7e],
    [16, 0xfff0d6, 1.3, 1.05, 0xdde5dc, 0xdfe8e4, 0xe9e2cc, 0, 0xfff6e2, 0xa89c7e],
    [18, 0xffa868, 1.05, 0.8, 0xe8c4a0, 0xf0b98e, 0xe8d2b2, 0.35, 0xffd2a8, 0x8a6c50],
    [19.5, 0xa88ac0, 0.48, 0.68, 0x5a5878, 0x4d5078, 0x9a8290, 0.9, 0x9a96c8, 0x443e50],
    [21, 0x8fa3e0, 0.36, 0.66, 0x27334f, 0x161f38, 0x333f5c, 1, 0x7f93cc, 0x343a50],
    [24, 0x8fa3e0, 0.36, 0.66, 0x27334f, 0x161f38, 0x333f5c, 1, 0x7f93cc, 0x343a50]
  ];
  const weather = {
    sun: { sun: 1, hemi: 1, grey: 0, near: 40, far: 120 },
    cloud: { sun: 0.6, hemi: 0.96, grey: 0.28, tint: 0xc9cfd3, near: 38, far: 115 },
    rain: { sun: 0.32, hemi: 0.84, grey: 0.5, tint: 0x9aa6ae, near: 26, far: 95 },
    snow: { sun: 0.5, hemi: 1.02, grey: 0.42, tint: 0xe6ecf2, ground: 0xe8ebee, near: 30, far: 100 }
  };

  function hourAt(time) {
    const local = new Date(time + 8 * 3600000);
    return local.getUTCHours() + local.getUTCMinutes() / 60;
  }

  function supportsWeather(kind) {
    return Object.hasOwn(weather, kind);
  }

  function sample(hour, kind) {
    let i = 0;
    while (i < sky.length - 2 && sky[i + 1][0] <= hour) i++;
    const a = sky[i], b = sky[i + 1];
    const t = (hour - a[0]) / (b[0] - a[0]);
    const mix = i => a[i] + (b[i] - a[i]) * t;
    const color = i => new T.Color(a[i]).lerp(new T.Color(b[i]), t);
    const wx = supportsWeather(kind) ? weather[kind] : weather.sun;
    const fog = color(4), top = color(5), bottom = color(6), hemi = color(8), ground = color(9);
    if (wx.grey) {
      const tint = new T.Color(wx.tint);
      fog.lerp(tint, wx.grey);
      top.lerp(tint, wx.grey);
      bottom.lerp(tint, wx.grey * 0.8);
      hemi.lerp(tint, wx.grey * 0.5);
      if (wx.ground) ground.lerp(new T.Color(wx.ground), 0.45);
    }
    return {
      sun: color(1), sunPower: mix(2) * wx.sun, hemi, hemiPower: mix(3) * wx.hemi, ground, fog,
      top: '#' + top.getHexString(), bottom: '#' + bottom.getHexString(), near: wx.near, far: wx.far, glow: mix(7)
    };
  }

  function updateReflections(scene, hemi) {
    const top = hemi.color.clone().multiplyScalar(Math.min(1, hemi.intensity));
    const bottom = hemi.groundColor.clone().multiplyScalar(Math.min(0.7, hemi.intensity * 0.6));
    const key = top.getHex() + ':' + bottom.getHex();
    if (scene.environment?.userData.mapLighting === key) return;
    const width = 128, height = 64, pixels = new Uint8Array(width * height * 4);
    const color = new T.Color();
    for (let y = 0; y < height; y++) {
      color.copy(bottom).lerp(top, Math.max(0, Math.min(1, (y / (height - 1) - 0.42) * 6)));
      const row = [Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255), 255];
      for (let x = 0; x < width; x++) pixels.set(row, (y * width + x) * 4);
    }
    const texture = new T.DataTexture(pixels, width, height);
    texture.mapping = T.EquirectangularReflectionMapping;
    texture.userData.mapLighting = key;
    texture.needsUpdate = true;
    scene.environment?.dispose();
    scene.environment = texture;
  }

  root.JZGMapLighting = { hourAt, supportsWeather, sample, updateReflections };
})(window);
