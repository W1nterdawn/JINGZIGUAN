'use strict';

/* 自动使用本机 Chrome/Edge 无头渲染多角度 QA 验收图（正面 / 侧面 / 45° / 俯视 / 材质特写 / 游戏实战镜头） */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.argv[2] || 3090);
const OUT_DIR = path.resolve(__dirname, '..', 'renders');
fs.mkdirSync(OUT_DIR, { recursive: true });

const BROWSER = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find(p => fs.existsSync(p));

if (!BROWSER) {
  console.error('No Chrome or Edge executable found.');
  process.exit(1);
}

const SHOTS = [
  // 1. 荆紫关城门（四视角 + 材质特写）
  { file: 'gate_45.png', url: `/viewer/?capture=1&asset=gate&cam=hero45&stamp=CityGate%2045deg%20Hero` },
  { file: 'gate_front.png', url: `/viewer/?capture=1&asset=gate&cam=front&stamp=CityGate%20Front` },
  { file: 'gate_side.png', url: `/viewer/?capture=1&asset=gate&cam=side&stamp=CityGate%20Side` },
  { file: 'gate_top.png', url: `/viewer/?capture=1&asset=gate&cam=top&stamp=CityGate%20Top` },
  { file: 'gate_closeup.png', url: `/viewer/?capture=1&asset=gate&cam=closeup&stamp=CityGate%20Material%20CloseUp` },
  // 2. 豫鄂陕马头墙民居（主视 + 侧面 + 俯视 + 材质特写）
  { file: 'house_45.png', url: `/viewer/?capture=1&asset=house&cam=hero45&stamp=CourtyardHouse%2045deg%20Hero` },
  { file: 'house_front.png', url: `/viewer/?capture=1&asset=house&cam=front&stamp=CourtyardHouse%20Front` },
  { file: 'house_side.png', url: `/viewer/?capture=1&asset=house&cam=side&stamp=CourtyardHouse%20Side` },
  { file: 'house_top.png', url: `/viewer/?capture=1&asset=house&cam=top&stamp=CourtyardHouse%20Top` },
  // 3. 8m 模块城墙（双段无缝拼接 + 材质特写）
  { file: 'wall_45.png', url: `/viewer/?capture=1&asset=wall&cam=hero45&stamp=CityWall%208m%20x2%20SeamCheck` },
  { file: 'wall_closeup.png', url: `/viewer/?capture=1&asset=wall&cam=closeup&stamp=CityWall%20Material%20CloseUp` },
  // 4. 秦岭山地河谷地形
  { file: 'terrain_45.png', url: `/viewer/?capture=1&asset=terrain&cam=hero45&light=exterior&stamp=QinlingTerrain%2064m%2045deg` },
  { file: 'terrain_top.png', url: `/viewer/?capture=1&asset=terrain&cam=top&light=exterior&stamp=QinlingTerrain%20TopDown` },
  // 5. 实战游戏场景联检（全资产真实比例 + InstancedMesh + LOD）
  { file: 'scene_ingame.png', url: `/viewer/?capture=1&asset=scene&cam=ingame&light=exterior&stamp=InGame%20Strategic%20Camera%2040deg` },
  { file: 'scene_closeup.png', url: `/viewer/?capture=1&asset=scene&cam=closeup&light=exterior&stamp=InGame%20Close%20Scale%20Check` }
];

console.log('Capturing', SHOTS.length, 'review renders using:', BROWSER);
for (const s of SHOTS) {
  const outPath = path.join(OUT_DIR, s.file);
  const fullUrl = `http://127.0.0.1:${PORT}${s.url}`;
  const args = [
    '--headless=new',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--hide-scrollbars',
    '--window-size=1024,640',
    '--virtual-time-budget=4500',
    `--screenshot=${outPath}`,
    fullUrl
  ];
  const res = spawnSync(BROWSER, args, { stdio: 'pipe', timeout: 25000 });
  const ok = fs.existsSync(outPath) && fs.statSync(outPath).size > 8000;
  console.log(`  [${ok ? 'OK' : 'FAIL'}] ${s.file} (${ok ? (fs.statSync(outPath).size / 1024).toFixed(1) + ' KB' : 'err ' + res.status})`);
}
