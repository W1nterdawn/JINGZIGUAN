/* Reusable low-poly settlement props. Dimensions are in local map units. */
(function (root) {
  'use strict';

  var wood = 0x826044, darkWood = 0x5d432f, endGrain = 0xc39b6d;
  var stone = 0x99958b, capstone = 0xbdb6a6, darkStone = 0x736e64;
  var models = {
    village_well: {
      name: '八角石井', radius: 0.61, height: 0.94,
      parts: [
        ['cyl', 0, 0, 0, 0.41, 0.055, capstone, 8],
        ['cyl', 0, 0.055, 0, 0.31, 0.055, 0x364b4b, 8],
        ['box', -0.39, 0.04, 0, 0.065, 0.65, 0.065, wood],
        ['box', 0.39, 0.04, 0, 0.065, 0.65, 0.065, wood],
        ['box', 0, 0.54, 0, 0.85, 0.043, 0.055, darkWood],
        ['box', 0.11, 0.27, 0, 0.016, 0.27, 0.016, 0xa3936b],
        ['cyl', 0.11, 0.19, 0, 0.055, 0.08, 0xaa8054, 6],
        ['roof', 0, 0.7, 0, 0.93, 0.57, 0.18, 0x586267, 0.04]
      ]
    },
    cloth_stall: {
      name: '布棚货摊', radius: 0.73, height: 0.92,
      parts: [
        ['box', -0.42, 0, -0.27, 0.054, 0.75, 0.054, darkWood],
        ['box', -0.42, 0, 0.27, 0.054, 0.75, 0.054, darkWood],
        ['box', 0.42, 0, -0.27, 0.054, 0.75, 0.054, darkWood],
        ['box', 0.42, 0, 0.27, 0.054, 0.75, 0.054, darkWood],
        ['box', 0, 0.06, -0.06, 0.69, 0.29, 0.37, wood],
        ['box', 0, 0.35, -0.06, 0.8, 0.055, 0.46, endGrain],
        ['cyl', -0.23, 0.405, 0, 0.076, 0.11, 0xac6752, 6],
        ['cyl', 0.0, 0.405, 0, 0.065, 0.09, 0xd0ad70, 6],
        ['cyl', 0.23, 0.405, -0.1, 0.09, 0.09, 0x75886c, 6],
        ['roof', 0, 0.75, 0, 1.1, 0.79, 0.12, 0x648279, 0.022],
        ['box', 0, 0.664, 0.39, 1.08, 0.084, 0.03, 0xd8c6a1]
      ]
    },
    wood_stack: {
      name: '柴垛', radius: 0.65, height: 0.46,
      parts: [
        ['box', -0.49, 0, 0, 0.065, 0.45, 0.65, darkWood],
        ['box', 0.49, 0, 0, 0.065, 0.45, 0.65, darkWood],
        ['box', 0, 0.015, 0, 1.02, 0.045, 0.63, darkWood]
      ]
    },
    dry_stone_edge: {
      name: '青石矮围', radius: 0.68, height: 0.38,
      parts: [
        ['box', 0, 0.015, 0, 1.22, 0.11, 0.36, darkStone],
        ['box', 0, 0.27, 0, 1.22, 0.065, 0.35, capstone],
        ['box', -0.55, 0.077, 0, 0.18, 0.3, 0.35, stone],
        ['box', 0.55, 0.077, 0, 0.18, 0.3, 0.35, stone]
      ]
    },
    tactical_barricade: {
      name: '拒马鹿砦', radius: 0.72, height: 0.62,
      parts: [
        ['box', 0, 0.18, 0, 1.06, 0.07, 0.07, darkWood],
        ['box', 0, 0.34, 0, 1.02, 0.06, 0.06, wood],
        ['box', -0.36, 0.02, 0, 0.065, 0.52, 0.065, wood, 0.48],
        ['box', -0.36, 0.02, 0, 0.065, 0.52, 0.065, darkWood, -0.48],
        ['box', 0, 0.02, 0, 0.065, 0.52, 0.065, wood, 0.48],
        ['box', 0, 0.02, 0, 0.065, 0.52, 0.065, darkWood, -0.48],
        ['box', 0.36, 0.02, 0, 0.065, 0.52, 0.065, wood, 0.48],
        ['box', 0.36, 0.02, 0, 0.065, 0.52, 0.065, darkWood, -0.48],
        ['box', -0.36, 0.22, 0.22, 0.055, 0.055, 0.26, endGrain],
        ['box', 0, 0.22, 0.22, 0.055, 0.055, 0.26, 0x454c54],
        ['box', 0.36, 0.22, 0.22, 0.055, 0.055, 0.26, endGrain]
      ]
    },
    beacon_brazier: {
      name: '烽火铜盆', radius: 0.56, height: 0.78,
      parts: [
        ['cyl', 0, 0, 0, 0.36, 0.08, darkStone, 8],
        ['cyl', 0, 0.08, 0, 0.27, 0.08, stone, 8],
        ['box', -0.17, 0.16, -0.17, 0.06, 0.24, 0.06, 0x454c54],
        ['box', 0.17, 0.16, -0.17, 0.06, 0.24, 0.06, 0x454c54],
        ['box', -0.17, 0.16, 0.17, 0.06, 0.24, 0.06, 0x454c54],
        ['box', 0.17, 0.16, 0.17, 0.06, 0.24, 0.06, 0x454c54],
        ['cyl', 0, 0.34, 0, 0.31, 0.16, 0x6b563c, 10],
        ['cyl', 0, 0.48, 0, 0.26, 0.07, 0x3b2820, 10],
        ['cyl', 0, 0.54, 0, 0.17, 0.08, 0xe86424, 7],
        ['cyl', 0, 0.61, 0, 0.09, 0.12, 0xf7b938, 6]
      ]
    }
  };

  for (var i = 0; i < 8; i++) {
    var angle = i * Math.PI / 4;
    models.village_well.parts.push(['box', Math.cos(angle) * 0.31, 0.055, Math.sin(angle) * 0.31,
      0.12, 0.16, 0.25, i % 2 ? stone : capstone, -angle]);
  }

  for (var row = 0; row < 3; row++) {
    for (var column = 0; column < 5 - row; column++) {
      var x = (column - (4 - row) / 2) * 0.17, y = 0.063 + row * 0.116;
      models.wood_stack.parts.push(['box', x, y, 0.003 * column, 0.153, 0.103, 0.55, (row + column) % 2 ? wood : darkWood]);
      models.wood_stack.parts.push(['box', x, y + 0.01, 0.281 + 0.003 * column,
        0.124, 0.087, 0.019, endGrain]);
    }
  }

  for (var block = 0; block < 4; block++) {
    var z = block % 2 ? 0.009 : -0.012;
    models.dry_stone_edge.parts.push(['box', -0.42 + 0.28 * block, 0.08, z, 0.265, 0.104, 0.3, stone, z * 2]);
    models.dry_stone_edge.parts.push(['box', -0.33 + 0.22 * block, 0.177, -z, 0.21, 0.094, 0.31, block % 2 ? stone : 0xa9a394]);
  }

  Object.values(models).forEach(function (model) {
    model.parts.forEach(Object.freeze);
    Object.freeze(model.parts);
    Object.freeze(model);
  });
  Object.freeze(models);

  function draw(id, sink) {
    if (!Object.hasOwn(models, id)) return false;
    for (var part of models[id].parts) {
      sink[part[0]].apply(sink, part.slice(1));
    }
    return true;
  }

  var pack = Object.freeze({ version: 1, models: models, draw: draw });
  if (typeof module !== 'undefined' && module.exports) module.exports = pack;
  else root.WAR_SETTLEMENT_PROPS = pack;
})(typeof window === 'undefined' ? globalThis : window);
