'use strict';

/* ---------------- 世界地图 ----------------
 * 一张共享地图，所有人在同一张图上买地、种地、建房。
 * 地形不存库，由坐标算法决定，前后端一致（前端直接用 payload 里的 terrain 字段）。
 */

/* 荆紫关地图：scripts/gen-map.py 用真实数据生成，一格 50 米（2.0 起；1.x 是 100 米），左上角 110.984°E 33.259°N（WGS-84）。
 *   丹江水域、白浪河、桥、省道、村道来自 OpenStreetMap；古街按高德上古建筑的坐标连成线；
 *   会馆、城隍庙也按高德坐标摆在古街两侧；坡地和山按真实高程。3D 背景的地形、卫星图用同一套坐标（GEO）。
 *   丹江呈 S 形自北向南，古街在东岸，泰安街（S330）在古街东边；西岸是码头村、魏村，西北白浪有「一脚踏三省」。
 *   集市、码头是游戏里加的。
 *
 *   ^ 坡地（便宜，能买）  M 山（不能买）  . 空地（都能种、都能盖）
 *   = 古街   + 公路（泰安街 / 白寺路）   G 古街关门   H 桥（村道不画，只留古街和主路）
 *   ~ 江河   , 河滩   D 码头
 *   S 山陕会馆  Y 禹王宫  W 万寿宫  P 平浪宫  N 河南会馆  C 城隍庙  J 集市  B 一脚踏三省
 */
const GEO = { lon0: 110.984, lat0: 33.259, dlon: 0.00054, dlat: 0.00045, cellM: 50 };
const MAP = [
  '^^^^^^^^^^^^^..-....--...............-....~~~~~...+^^^.^^^^^^^^^^MM^^^^^^^^^^^^^^^MM^^^MMMMMMMMMMMMM',
  '^^^^^^^^^^^^^.-......--..............-....~~~~~~..^+^....^^^^^^^^^MM^^^^^^^^^^^^^^MM^^^MMMMMMMMMMMMM',
  '^^^^^^^^^^^^^.-.......--...................~~~~~...^++...^^^^^^^^^MM^^^^^^^^^^^^^^^^^^^MMMMMMMMMMMMM',
  '^^^^^^^^^^^^^-..........-......------......~~~~~.....++.^^^^^^^^^^^^^^^^^^^^^^^M^^^^^^^^MMMMMMMMMMMM',
  '^^^^^^^^^^^^-............------.....-.......~~~~~......+^^^^^^^^^^^^^M^^^^^^^^^^^^^^^^^^^MMMMMMMMM^^',
  '^^^^^^^^^^^-........................-........~~~~......-+.^^^^^^^^^^^M^^^^^^^^^^^^^^^^^^^^MMMMMMM^^^',
  '~~^^^^^^^^.-........................-..~~.....~~~~......++....^^^^^^^^^^^^^^^^^^^^^^^^^^^MMMMMM^^^^M',
  '^~~...++^.-.........................-~~~......~~~~.....-.++...^^^^^^^^^^^^^^^^^^^^^^^^^^^MMM^^^^^^MM',
  '^..~~..++++........................~~~.........~~~~....-..+....^^^^^^^^^^^^^^^^^^^^^^^^^^MM^^^^^^MMM',
  '^....~~~...++++..............~~~~~~~............~~~....-...+...^^^^^^^^^^^^^^^^^^^^^^^^^MMM^^^^^^MMM',
  '^^.....~~~~...++++.~~~~~~~~~~~~.................~~~~....++G.+...^^^^^^^^^^^^^^^^^^^^^^^MMM^^^^^^MMMM',
  '^^^^^^.B--~~~~~~~~HH~+...........................~~H++++..=.+....^^^^^^^^^^^^^^^^^^^^MMMM^^^^^^^MMMM',
  '^^^^^^^...--..........+++........................+HHH-....=.+....^^^^^^^^^^^^^^^^^^^MMMMM^^^^^^^MMMM',
  '^^^^^^^^....--...........++++..................++.~~~.-..=..+....^^^^^^^^^^^^^^^^^^MMMMM^^^^^^^^MMMM',
  'MMM^^^^^^.....--..........-.-++++...........+++....~~~-..==..+...^^^^^^^^^^^^^^^^^MMMMMM^^^^^^^^MMMM',
  'MMM^^^^^^.......--.......-.-.....++++....+++.......~~~.-.-=..+....^^^^^^^^^^^^^^^^MMMMMM^^^^^^^MMMMM',
  'MMM^^^^^^^^.......--.....-.-.........++++...........~~~-.-==C+...^^^^^^^^^^^^^^^^^MMMM^^^^^^^^^MMMMM',
  'MMM^^^^^^^^^........--..-.-.........................~~~.---=..+..^^^^....^^^^^^^MMMMM^^^^^^^^^MM^^^^',
  'MMM^^^^^^^^^..........-.-.-...........-..............~~D---==.+..^^^....^^^^^^^MMMMM^^^^^^^^^^^^^^^^',
  'MM^^^MM^^^^^^..........---...........................~~..--.=.+..^^....^^^^^^^MMMM^^^^^^^-^^^^^^^^^^',
  'MMMMMMMM^^^^^............--..........-...............~~~...=..++......^^^^^^^^MM^^^^-^^^^^-^^^^^^^^^',
  'MMMMMMMM^^^^^^.............--........-..............-~~~...=...+.....^^^^^^^^^M^^^^-^^^^^^-^^^^^^^^^',
  'MMMMMMMM^^^^^^...............--.....-.............--..~~...=...+.....^^^^^^^^^M^^^-^^^^^^^^-^^^^^^^^',
  'MMMMMMMMM^^^^^.................--...-...........--....~~..==K..+...^^^^^^^^^^^^^^^^^^^^^^^^-^^^^^^^^',
  'MMMMMMMMM^^^^^^..................---..........--......~~.N=....+...^^^^^^^^^^^^^^-^^^^^^^^^^-^^^^^^^',
  '^^^^^^^^^^^^^^^^...................-........--........~~~.=...T+...^^^^^^^^^^^^^^-^^^^^^^^^^--^^^^^^',
  'M^^^^^^^^^^^^^^^....................-.....--..........~~~.=....+JJ..^^^^^^^^^^^^^-^^^^^^^^^--^^^^^^^',
  'M^^^^^^^^^^^^^^...................-.-...--............~~~.=...Q+JJ..^^^^^^^^^^^^-^^^^^^^^^-^^^^^^^^-',
  'M^^^^^^^^^^^^^....................-...--..............~~~~.=...+....^^^^^^^^^^^^-^^^^^^^^^^.^^^^^^-^',
  'MM^MMMM^^^^^^^...................-..---...............~~~~D=S..+Z...^^^^^^^^^^^^^^^^^^^^^-^.^^^^^-^^',
  'MMMMMMMM^^^^^^...................---...-..............~~~~Y=...+....^^^^^^^^^^^^^^^^^^^^^-..^^^^-^^^',
  'MMMMMMMMMMM^^^^.................-......-..............~~~~.==..+..U^^^^^^^^^^^^^^^^^^^^^^-.^^^^-^^.^',
  'MMMMMMMMMMMM^^^^................-.....--..............~~~~..=..+.X.^^^^^^^^^^^^^^^^^^^^^^-.^^^^-..^^',
  'MMMMMMMMMMMM^^^^......................-..............~~~~~..=W..++^^^^^^^^^^^^^^^-.^^^^^^-.^^^-...^^',
  'MMMMMMMMMMMMM^^^...............-.....-................~~~~...=...++^^^^^^^^^^^^^^-.^^^^^^-----...^^^',
  'MMMMMMMMMMMMM^^^...............-....-................~~~~~...=...^+^^^^^^^^^^^^^^-..^^^^^-......^^^^',
  'MMMMMMMMMMMMM^^^^.............-....-.................~~~~~....=.^^++^^^^^^^^^^^^^-..^^^^^-....^^^^^^',
  'MMMMMMMMMMMMMM^^^.............-...-..................~~~~~....=P^^^+^^^^^^^^^^^^^...^^^^-...^^^^^^^^',
  'MMMMMMMMMMMMMMM^^............++..--..................~~~~~....=....+^^^^.^^..^^^-..^^^^^-..^^^^^^^^^',
  'MMMMMMMMMMMMMMM^^^...........-.++-...................~~~~~....=----+...........-...^^^^-..^^^^^^^^^^',
  'MMMMMMMMMMMMMMM^^^..........-...++..................~~~~~.....=....+......----....^^^^-...^^^^^^^^^^',
  'MMMMMMMMMMMMMM^^^^..........-.....+.................~~~~~.....=....+-----.........^^^.-..^^^^^^^^^^^',
  'MMMMMMMMMMMM^^^^^..........-.......++..............~~~~~D-----=...+...............^^.-...^^^^^^^^^^^',
  'MMMMM^^^MMM^^^^^^^^.......-..........+.............~~~~~......G---+....................^^^^^^^^^^^^^',
  'MMMMM^^^^^^^^^^^^^^.......-...........++...........~~~~...........+.................-..^^^^^^^^^^^^^',
  'M^^^^^^^^^^^^^^^^^^......-..............++.........~~~~.......-...+.................-.^^^^^^^^^^^^^.',
  'MMM^^^^^^^^^^^^^^^^.....-.................++.......~~~.........---+.................-..^^^^^^^^^^^^.',
  'MMMMM^^^^^^^^^^^^^......-...................++.....~~~............++.............---......^^^^^^^^^.',
  'MMMMM^^^^^^^^^^^^......-......................++..~~~~.........-....++..........-.........^^..^^^^^-',
  'MMMMM^MM^^^^^^^^^......-........................+HH~~..........-......++.......--.........^....^^^^-',
  'MMMMMMMM^^^^^^^^^......-........................~~HHH.........-.........++...E-.................^^.-',
  'MMMMMMM^^^^^^^^^^.....-.........................~~~~++........-...........++.-.....................-',
  'MMMMMMM^^^^^^^^^^.....-.........................~~~~..+++...................++.....................-',
  'MMMMMMM+++^^^^++^..............................~~~~~~...+++..-..............-.++....................',
  'MMMMMM++^^++++^^+++..-........................~~~~~~~~....+++-..................++................-.',
  'MMMMMM+M^^^^^^^^^..++-^^......................~~~~~~~.......+++...................++..............-.',
  '++MM++M^^^^^^^^^.....+++^....................~~~~~~~~.......-.+++..................+++..............',
  'M+++MM^^^^^^^^^^^^^^^^^^++...................~~~~~~~~.......-...+++..................+++.........-..',
  'MMMMMM^^^^^^^^^^^^^^^^^^^^+++...............~~~~~~~~~.......-.....+++....-.............+++.......-..',
  'MMMMM^^^^^^^^^^^^^^^^^^^^^^^^++.............~~~~~~~~~.......-.......+++.-.....---.....-..+++....-...',
  'MMMM^^^^^^^^^^^^^^^^^^^^^^^^^^^+++...........~~~~~~~~~......-.........+++....-...--...-....+++..-...',
  'MM^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^..++.........~~~~~~~~~......-..........-+++.-.......--.......+++-...',
  'MM^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^+++.......~~~~~~~~.......--.......-...+++..................+++..',
  '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^.+.....~~~~~~~~~~........-......-.....++.................-.++.',
  '^^^^^MMM^^^^^^^^^^^^^^^^^^^MM^^^^^^^^^^.+.....~~~~~~~~..........-....-....-...++..............-.....',
  '^^^^MMMMMM^^^^^^^^^^^^MMMMMMMM^^^^^^^^^^++....~~~~~~~~...........-..-....-......++............-.....',
  '^^^^MMMMMMMMMMMM^^^^^^MMMMMMMMM^^^^^^^^^^+....~~~~~~~~............---...-.........++................',
  '^^^^MMMMMMMMMMMMMM^^^MMMMMMMMMMM^^^^^^^^^.+....~~~~~~~~.............-...-...........++.......-......',
  '^^^^^^MMMMMMMMMMMMMMMMMMMMMMMMMMMM^^^^^^^..+...~~~~~~~~~.............-.-.............+++............',
  '^^^^^^^MMMMMMMMMMMMMMMMMMMMMMMMMM^^^^^^^^^.+...~~~~~~~~~~.............--...............++...-......-',
  '^^^^^^^^MMMMMMMMMMMMMMMMMMMMMMMMM^^^^^^^^^^+...~~~~~~~~~~~...........-.--................++.-.......',
  '^^^^^^^^^MMMMMMMMMMMMMMMMMMMMMMMM^^MMMMM^^^.+...~~~~~~~~~~...........-.....................++.....-.',
  'M^^^^^^^MMMMMMMMMMMMMMMMMMMMMMMM^^MMMMMMM^^^+...~~~~~~~~~~~.........-......................-.++.....',
  'M^^^^^^MMMMMMMMMMMMMMMMMMMMMMMMM^MMMMMMMMM^^+....~~~~~~~~~~~.......-.-......-.............-....++-..',
  'M^^^^^MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM^^.....~~~~~~~~~~~......---.-......--...........-.....++..',
  'M^^^^^MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM^^^^......~~~~~~~~~~~..........-.......-................-.++',
  'M^^^^^MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM^^^^.......~~~~~~~~~~~..........-........--........--........',
  '^^^^^MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM^^^^^^.......~~~~~~~~~~~.........-....--....-..........-.-....',
  '^^^^MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM^^^^^^^......~~~~~~~~~~~~.......-........--..-..........-.....',
  '^^^MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM^^^......~~~~~~~~~~~~~........-.........---...............'
];

// 道路中心线（格子坐标）：古街按高德古建筑连线，主路和桥来自 OSM（去重、合并、路口吸附、裁到地图内）
const ROADS = [
  { kind: 'old', name: '古街', pts: [[58.70,10.07],[57.75,14.03],[60.23,19.13],[58.81,24.24],[58.60,26.68],[59.62,29.45],[59.68,30.37],[60.10,31.90],[60.70,33.59],[62.55,37.35],[62.31,43.70]] },
  { kind: 'main', pts: [[-0.01,55.89],[2.39,57.68],[5.89,55.91],[8.13,53.25],[12.29,54.81],[15.21,53.61],[39.16,63.21],[42.79,67.75],[44.63,73.04]] },
  { kind: 'main', name: '白寺路', pts: [[44.91,14.68],[40.45,16.25],[37.43,16.17],[18.30,11.12]] },
  { kind: 'main', pts: [[63.20,21.36],[59.97,9.99],[55.06,4.14],[50.54,0.62]] },
  { kind: 'main', pts: [[29.84,38.32],[39.24,44.61],[48.42,49.15]] },
  { kind: 'main', name: '白寺路', pts: [[19.27,11.38],[6.54,7.74]] },
  { kind: 'main', pts: [[53.91,11.27],[44.00,15.03]] },
  { kind: 'main', name: '双白路', pts: [[58.59,10.54],[53.14,11.51]] },
  { kind: 'main', name: '丹江大桥', pts: [[47.54,48.74],[53.65,51.62]] },
  { kind: 'lane', name: '平浪巷', pts: [[62.44,39.50],[67.20,39.50]] },
  { kind: 'lane', name: '南关巷', pts: [[62.30,43.70],[66.72,43.70]] },
  { kind: 'vmain', name: '码头村街', pts: [[7.85,11.11],[35.43,25.02],[36.21,23.83]] },
  { kind: 'lane', pts: [[63.61,46.09],[62.83,47.75],[63.40,48.76],[61.48,53.97],[60.77,55.16]] },
  { kind: 'lane', pts: [[61.22,55.38],[60.76,56.55],[60.43,61.13],[72.41,70.97],[71.40,68.58]] },
  { kind: 'track', pts: [[35.43,25.02],[35.09,26.49],[30.40,37.15],[29.84,38.32]] },
  { kind: 'track', pts: [[30.04,38.45],[29.33,39.58],[24.53,46.91],[20.97,55.92]] },
  { kind: 'vmain', name: '穆营村街', pts: [[36.89,3.59],[34.16,3.26],[27.84,4.90],[25.08,4.38],[20.68,0.15]] },
  { kind: 'lane', pts: [[67.65,67.06],[68.41,66.30],[71.23,61.73],[71.88,60.66]] },
  { kind: 'lane', pts: [[72.10,60.77],[72.66,59.48],[74.37,56.87],[72.32,60.88]] },
  { kind: 'vmain', name: '魏村街', pts: [[37.93,28.25],[39.66,31.76],[33.36,39.19],[32.70,40.23]] },
  { kind: 'track', pts: [[10.14,8.77],[10.41,7.48],[16.02,0.14]] },
  { kind: 'lane', pts: [[58.78,19.31],[57.75,20.03],[53.83,12.78],[53.61,11.42]] },
  { kind: 'track', pts: [[36.21,23.83],[38.90,17.60],[38.82,16.21]] },
  { kind: 'lane', pts: [[71.40,68.58],[75.01,63.78]] },
  { kind: 'lane', pts: [[58.07,14.69],[57.09,15.08],[58.78,19.31]] },
  { kind: 'lane', pts: [[55.86,5.09],[54.98,5.90],[55.79,9.76],[55.98,11.00]] },
  { kind: 'lane', pts: [[69.31,73.73],[66.61,74.92],[69.67,70.86],[70.69,69.56]] },
  { kind: 'track', pts: [[23.86,19.19],[24.60,17.98],[26.33,14.69],[26.67,13.33]] },
  { kind: 'lane', pts: [[69.31,73.73],[72.16,75.72],[70.70,78.57]] },
  { kind: 'lane', pts: [[63.61,46.09],[62.49,45.64],[64.96,46.64],[66.14,46.96]] },
  { kind: 'track', pts: [[37.93,28.25],[36.42,27.58],[37.10,26.03],[35.28,25.65]] },
  { kind: 'lane', pts: [[70.70,78.57],[73.06,79.93]] },
  { kind: 'track', name: '码头村巷', pts: [[28.74,13.88],[28.17,14.64],[25.46,19.99]] },
  { kind: 'track', name: '魏村巷', pts: [[52.98,21.69],[33.97,31.08],[33.16,30.86]] },
  { kind: 'track', name: '穆营村巷', pts: [[36.36,7.96],[37.42,-0.78]] },
  { kind: 'lane', name: '上码头巷', pts: [[56.00,18.50],[59.20,17.02]] },
  { kind: 'lane', name: '中码头巷', pts: [[59.00,29.50],[59.55,29.26]] },
  { kind: 'lane', name: '下码头巷', pts: [[57.00,42.50],[62.34,42.71]] },
  { kind: 'main', pts: [[52.78,51.21],[69.13,58.91],[99.94,75.91]] },
  { kind: 'main', name: '330省道', pts: [[63.13,20.44],[63.52,32.48],[65.80,34.00],[67.20,36.80],[67.20,40.60],[66.24,46.88],[66.73,47.44],[98.94,63.79]] },
  { kind: 'lane', pts: [[75.5,72.97],[79.02,75.28],[80.33,76.15]] },
  { kind: 'lane', pts: [[92.80,26.00],[89.92,19.79],[85.12,20.14],[82.39,22.39],[80.78,27.69],[81.41,36.72],[80.01,39.61],[70.62,41.64],[67.13,41.08]] },
  { kind: 'lane', pts: [[80.68,48.99],[81.24,47.64],[84.03,47.83],[84.36,44.45],[89.58,36.45],[89.96,27.34],[93.67,25.59],[92.80,26.00]] },
  { kind: 'lane', pts: [[75.5,54.99],[76.3,53.72],[76.95,52.63]] },
  { kind: 'lane', pts: [[100.10,46.34],[99.26,52.95],[96.39,60.88],[95.83,62.21]] },
  { kind: 'lane', pts: [[100.08,26.68],[93.66,34.15],[91.94,35.18],[90.95,34.45],[89.66,34.48]] },
  { kind: 'lane', pts: [[95.83,62.21],[95.26,63.48],[92.36,70.08],[91.64,71.32]] },
  { kind: 'lane', pts: [[91.86,71.44],[91.28,72.54],[89.96,75.56],[91.06,76.49]] },
  { kind: 'lane', pts: [[75.5,62.87],[75.69,62.52]] },
  { kind: 'lane', pts: [[76.13,62.76],[76.74,61.50],[78.46,59.23],[79.98,59.60]] },
  { kind: 'lane', pts: [[79.98,59.60],[85.45,61.84],[87.39,57.92]] },
  { kind: 'lane', pts: [[99.86,68.92],[97.73,73.10],[97.10,74.34]] },
  { kind: 'lane', pts: [[97.10,74.34],[96.50,75.50],[94.82,78.67],[93.92,77.49]] },
  { kind: 'lane', pts: [[76.97,77.37],[78.42,77.94],[85.51,80.22]] },
  { kind: 'lane', pts: [[76.72,52.51],[77.22,51.39],[80.68,48.99]] },
  { kind: 'lane', pts: [[80.33,76.15],[84.06,78.61],[83.62,79.62]] },
  { kind: 'lane', pts: [[75.5,76.82],[76.97,77.37]] },
  { kind: 'lane', pts: [[91.06,76.49],[93.92,77.49]] },
];


// 地名标注：OSM 里村子的真实位置（列、行）
const PLACES = [
  { name: '白浪', x: 8.0, y: 7.7, kind: 'village' },
  { name: '白浪镇', x: 21.2, y: 52.7, kind: 'village' },
  { name: '穆营村', x: 36.8, y: 3.5, kind: 'village' },
  { name: '魏村', x: 37.9, y: 31.3, kind: 'village' },
  { name: '汉王坪村', x: 56.4, y: 4.0, kind: 'village' },
  { name: '码头村', x: 25.8, y: 19.7, kind: 'village' },
];

const W = MAP[0].length;   // 100（3.1 起往东多 24 列，覆盖泰安街东段和 330 省道新镇区）
const H = MAP.length;      // 80（3.0 起往南多 24 行，1.2 公里）
const MAP_VERSION = 7;     // 7 往东扩到 100×80（宽度变了：老格子按坐标搬到新编号，地原地保留）；4 是 100 米一格（38×28），5 是 50 米一格（76×56），6 往南扩到 76×80（宽度不变，老格子编号不变，地原地保留）
const MAX_PLOTS = 9999;   // 2.0：不限块数
const NEWBIE_DAYS = 3; // 新成员保护期（这几天不扣口粮）
const HUNGER_MAX = 100;
const HUNGER_MEAL = 45;   // 吃一份回多少
const HUNGER_DAY = 40;    // 没粮每天掉多少（约 3 天见底）
const HUNGER_EAT_COST = 1; // 旧字段，保留兼容
const HUNGER_NEED = 80;    // 每天要吃够多少饱食点（约 3 个萝卜 / 1 个西瓜）
const unitCost = (c) => c.P0 || c.sell || 50;

const LANDMARKS = {
  S: { id: 'shanshan', name: '山陕会馆', desc: '晋陕商人所建，坐东向西' },
  Y: { id: 'yuwang', name: '禹王宫', desc: '湖广商人的会馆' },
  W: { id: 'wanshou', name: '万寿宫', desc: '江西会馆' },
  P: { id: 'pinglang', name: '平浪宫', desc: '船帮会馆，求风平浪静' },
  N: { id: 'henan', name: '河南会馆', desc: '古街老会馆' },
  C: { id: 'chenghuang', name: '城隍庙', desc: '北街的老庙' },
  J: { id: 'market', name: '集市', desc: '挂单买卖，抽成 5%' },
  B: { id: 'sanshengbei', name: '一脚踏三省', desc: '豫、鄂、陕三省交界' },
  // 高德里的真实地点
  K: { id: 'barber', name: '小马顶点理发店', desc: '进店打卡、逛广场' },
  T: { id: 'station', name: '客车站', desc: '荆紫关中心客车站' },
  Z: { id: 'gov', name: '镇政府', desc: '荆紫关镇人民政府' },
  Q: { id: 'clinic', name: '卫生院', desc: '荆紫关卫生院' },
  X: { id: 'school', name: '第一小学', desc: '荆紫关镇第一小学' },
  // 3.1 东扩新加：每个都有用处
  U: { id: 'post', name: '邮局', desc: '给街坊寄货' },
  E: { id: 'teahouse', name: '茶馆', desc: '棋牌，拿作物当筹码' }
};

// 点到线段的距离（格）
function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
  const u = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L));
  return Math.hypot(px - a[0] - dx * u, py - a[1] - dy * u);
}
// 路的名字：古街按段分北街/中街/南街，巷子取离得最近的那条
const BRIDGES_NORTH_ROW = 24;
function roadName(x, y) {
  const ch = charAt(x, y);
  // 古街分段按真实位置：革命纪念馆以北是北街，平浪宫（中街村）以南是南街
  if (ch === '=' || ch === 'G') return y <= 22 ? '北街' : (y <= 36 ? '中街' : '南街');
  if (ch === '+') {
    // 有高德路名的路：取离这一格最近的那条
    let best = null, bd = 2.4;
    ROADS.forEach(function (r) {
      if (!r.name || r.kind === 'old' || r.kind === 'track' || r.kind === 'lane') return;
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / L));
        const d = Math.hypot(x + 0.5 - a[0] - dx * u, y + 0.5 - a[1] - dy * u);
        if (d < bd) { bd = d; best = r.name; }
      }
    });
    if (best && best !== '丹江大桥') return best;
    return x < 48 ? '白寺路' : '泰安街';
  }
  if (ch === '-') {
    let ln = null, ld = 1.5;
    ROADS.forEach(function (r) {
      if (!r.name || (r.kind !== 'lane' && r.kind !== 'track' && r.kind !== 'vmain')) return;
      for (let i = 1; i < r.pts.length; i++) {
        const d = segDist(x + 0.5, y + 0.5, r.pts[i - 1], r.pts[i]);
        if (d < ld) { ld = d; ln = r.name; }
      }
    });
    if (ln) return ln;
    return x >= 54 ? '巷子' : '村道';
  }
  if (ch === 'H') return x < 24 ? '白浪桥' : (y < BRIDGES_NORTH_ROW ? '丹江桥' : '丹江大桥');
  if (ch === '#') return '村道';
  return '';
}
// 临哪条路决定地价倍数，挑最值钱的那条
const FRONT_RATE = { '=': 1.5, G: 1.5, '+': 1.25, '-': 1.1, '#': 1.0, H: 1.0 };

function charAt(x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return '';
  return MAP[y][x];
}
function isRoadChar(c) { return c === '=' || c === '#' || c === '+' || c === '-' || c === 'G'; }
function isBridgeChar(c) { return c === 'H'; }

// 临街：上下左右挨着路。返回最值钱那条路的字符
function frontChar(x, y) {
  let best = '';
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
    const c = charAt(x + d[0], y + d[1]);
    if (isRoadChar(c) && (!best || FRONT_RATE[c] > FRONT_RATE[best])) best = c;
  });
  return best;
}
function frontOf(x, y) {
  let best = '', bx = 0, by = 0;
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
    const c = charAt(x + d[0], y + d[1]);
    if (isRoadChar(c) && (!best || FRONT_RATE[c] > FRONT_RATE[best])) { best = c; bx = x + d[0]; by = y + d[1]; }
  });
  return best ? roadName(bx, by) : '';
}

/* 地形：
 *   lot 临街空地（能种能盖）  field 田（只能种）  hill 坡地（只能种，便宜）
 *   road 路  water 江  bank 河滩  dock 码头  far 对岸  landmark 地标
 */
function terrainAt(x, y) {
  const c = charAt(x, y);
  if (c === '^') return 'hill';
  if (c === 'M') return 'mountain';
  if (c === '.') return frontChar(x, y) ? 'lot' : 'field';
  if (isRoadChar(c)) return 'road';
  if (isBridgeChar(c)) return 'bridge';
  if (c === '~') return 'water';
  if (c === ',') return 'bank';
  if (c === 'D') return 'dock';
  if (c === 'e') return 'far';
  if (LANDMARKS[c]) return 'landmark';
  return 'far';
}
// 商铺的地段加成：古街门面生意最好，公路边次之，巷子里略好；住宅不加成
const SHOP_RATE = { '=': 1.5, G: 1.5, '+': 1.25, '-': 1.1, '#': 1.0, H: 1.0 };
function shopRate(x, y) { return SHOP_RATE[frontChar(x, y)] || 1; }
// 日入：房子的基础日入 × 地块格数（大块地盖的房子大）× 商铺的地段加成
function shopDaily(p, SHOPS) {
  const s = SHOPS[p.shopType];
  if (!s) return 0;
  const n = p.size || 1;
  return Math.round(s.daily * n * (s.kind === 'shop' ? shopRate(p.x, p.y) : 1));
}

function canBuy(x, y) {
  const t = terrainAt(x, y);
  return t === 'lot' || t === 'field' || t === 'hill';
}
// 地不分用途：买下的地都能种、都能盖
function canBuild(x, y) { return canBuy(x, y); }
function landmarkAt(x, y) {
  const l = LANDMARKS[charAt(x, y)];
  return l ? l.id : null;
}

// 地标的外框（给前端画图用）
function landmarkList() {
  const out = [];
  Object.keys(LANDMARKS).forEach(function (k) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (MAP[y][x] !== k) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    if (x1 < 0) return;
    const l = LANDMARKS[k];
    out.push({ id: l.id, name: l.name, desc: l.desc, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  });
  return out;
}

// 集市中心：地价按离这里多远算
const MARKET_C = { x: 65, y: 27 };
function priceAt(x, y) {
  const t = terrainAt(x, y);
  if (!canBuy(x, y)) return 0;
  const d = Math.min(1, Math.hypot(x - MARKET_C.x, (y - MARKET_C.y) * 0.8) / 52);
  let p = 600 - d * 475;              // 一格 50 米：集市边 600，最远 125
  if (x < 50) p *= 0.75;              // 江西岸的村子便宜一截
  if (t === 'lot') p *= FRONT_RATE[frontChar(x, y)] || 1;
  else if (t === 'field') p *= 0.55;
  else if (t === 'hill') p *= 0.4;
  return Math.max(50, Math.round(p / 10) * 10);
}

// 兼容老代码：河道已经不是横的了，这个函数只留着不报错
function riverRow() { return H + 10; }

// 把一格恢复成没人要的空地
function clearPlot(p) {
  p.owner = null; p.kind = null; p.crop = null;
  p.plantedAt = 0; p.readyAt = 0; p.price = 0; p.boughtAt = 0; delete p.landTreasury;
  delete p.shopType; delete p.builtAt; delete p.lastSettle; delete p.pending; delete p.starter; delete p.title;
}

function blankPlots() {
  const arr = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      arr.push({ x: x, y: y, owner: null, kind: null });
    }
  }
  return arr;
}

function index(x, y) {
  return y * W + x;
}

function plotAt(world, x, y) {
  if (!world || !Array.isArray(world.plots)) return null;
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  return world.plots[index(x, y)] || null;
}

/* ---------------- 地块：几格拼成一块 ----------------
 * 地图按格存，但买卖按「块」：1x1、1x2、2x1、2x2。world.part[格序号] = 这格所属地块的左上角格序号。
 * 划分只做一次、存进数据，以后不再变；划分时已经有主人的格子保持一格一块，谁的地都不会被并走。
 * 一块地的所有格子都记主人，庄稼、房子、名字这些只记在左上角那格（锚格）上。
 */
const PARCEL_VERSION = 7;   // 7：50 米一格，门面到 2×2，田到 4×4（有主人的地不动）
function cellHash(x, y) { const h = Math.sin(x * 157.31 + y * 271.97 + 13.7) * 43758.5453; return h - Math.floor(h); }
function buyClass(x, y) { const t = terrainAt(x, y); return (t === 'lot' || t === 'field' || t === 'hill') ? t : null; }
function buildParcels(world) {
  const part = new Array(W * H).fill(-1);
  // 有主人的地原样保留（大块地还是同一块），其余重新划
  const prev = Array.isArray(world.part) && world.part.length === W * H ? world.part : null;
  (world.plots || []).forEach(function (p, i) {
    if (!p || !p.owner || !buyClass(p.x, p.y)) return;
    const a = prev ? prev[i] : -1, ap = a >= 0 && world.plots[a];
    part[i] = ap && ap.owner === p.owner && buyClass(ap.x, ap.y) ? a : i;
  });
  function free(x, y, cls) {
    return x >= 0 && y >= 0 && x < W && y < H && part[index(x, y)] < 0 && buyClass(x, y) === cls && !world.plots[index(x, y)].owner;
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = index(x, y);
      if (part[i] >= 0) continue;
      const cls = buyClass(x, y);
      if (!cls) continue;
      const r = cellHash(x, y);
      // 临街门面多是小块；田和坡地常有大块
      let shapes;
      if (cls === 'lot') shapes = r < 0.22 ? [[2, 2], [2, 1], [1, 2]] : (r < 0.6 ? (r < 0.41 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]]) : []);
      // 田、坡地：大小搭配，常有 3×3、4×4 的大田
      else shapes = r < 0.07 ? [[4, 4], [4, 3], [3, 4], [3, 3]]
        : r < 0.18 ? [[3, 3], [3, 2], [2, 3], [2, 2]]
          : r < 0.32 ? [[3, 2], [2, 3], [2, 2]]
            : r < 0.55 ? [[2, 2], [1, 2], [2, 1]]
              : r < 0.8 ? (r < 0.67 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]]) : [];
      let pick = [1, 1];
      for (const sh of shapes) {
        let ok = true;
        for (let dy = 0; dy < sh[1] && ok; dy++) for (let dx = 0; dx < sh[0] && ok; dx++) if (!free(x + dx, y + dy, cls)) ok = false;
        if (ok) { pick = sh; break; }
      }
      for (let dy = 0; dy < pick[1]; dy++) for (let dx = 0; dx < pick[0]; dx++) part[index(x + dx, y + dy)] = i;
    }
  }
  return part;
}
// 每块地的格子列表（不进存储，按需算一次）
const CELLS = new WeakMap();
function parcelCells(world, a) {
  let m = CELLS.get(world);
  if (!m || m.part !== world.part) {
    m = { part: world.part, map: {} };
    (world.part || []).forEach(function (k, i) { if (k >= 0) (m.map[k] = m.map[k] || []).push(i); });
    CELLS.set(world, m);
  }
  return m.map[a] || [a];
}
// 某格所在地块的锚格序号
function anchorIndex(world, x, y) {
  const i = index(x, y);
  const k = world.part ? world.part[i] : -1;
  return k >= 0 ? k : i;
}
function anchorAt(world, x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  return world.plots[anchorIndex(world, x, y)] || null;
}
// 地块外框：左上角 + 宽高（格）
function parcelBox(world, a) {
  const cells = parcelCells(world, a);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  cells.forEach(function (i) { const x = i % W, y = Math.floor(i / W); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n: cells.length };
}
// 大块打折：两格九二折，四格八五折，越大越便宜，最低七折
const PARCEL_DISCOUNT = { 1: 1, 2: 0.92, 3: 0.88, 4: 0.85, 6: 0.8, 8: 0.78, 9: 0.76, 12: 0.72, 16: 0.7 };
function discountOf(n) {
  if (PARCEL_DISCOUNT[n]) return PARCEL_DISCOUNT[n];
  let d = 1;
  Object.keys(PARCEL_DISCOUNT).forEach(function (k) { if (+k <= n) d = PARCEL_DISCOUNT[k]; });
  return Math.max(0.7, d);
}
// 地价指数：小镇人口越多地越值钱（市场引擎每天换天时更新）。只影响买卖、估值，不影响地段好坏
let LAND_INDEX = 1;
function setLandIndex(k) { LAND_INDEX = Math.max(0.5, Math.min(6, Number(k) || 1)); }
function landIndex() { return LAND_INDEX; }
// 按地段分化：核心地段（基础地价高）涨得多，荒野偏僻涨得少。权重 = 基础地价/350，限 0.3–1.5
function cellIndex(base) { return Math.pow(LAND_INDEX, Math.max(0.3, Math.min(1.5, base / 350))); }
function parcelPrice(world, a) {
  const cells = parcelCells(world, a);
  let sum = 0;
  cells.forEach(function (i) { const b = priceAt(i % W, Math.floor(i / W)); sum += b * cellIndex(b); });
  const boost = clusterBoost(world, a % W, Math.floor(a / W));
  return Math.round(sum * discountOf(cells.length) * boost / 10) * 10;
}
// 商圈：附近（150 米内）每多一家铺子，地价涨 8%，最多涨 50%（按铺子算，不按格算）
function clusterBoost(world, x, y) {
  const g = clusterGrid(world);
  return Math.min(1.5, 1 + 0.08 * (g[y * W + x] || 0));
}
// 每格附近（地块外框往外 3 格内）有几家铺子：每 3 秒算一张表，算地价时直接查（原来每格都要扫 7×7）
let CLUSTER = { at: 0, world: null, grid: null };
function invalidate() { CLUSTER.grid = null; }
function clusterGrid(world) {
  const now = Date.now();
  if (CLUSTER.grid && CLUSTER.world === world && now - CLUSTER.at < 3000) return CLUSTER.grid;
  const grid = new Uint8Array(W * H), part = world.part || [];
  (world.plots || []).forEach(function (q, i) {
    if (!q || !q.owner || q.kind !== 'shop' || !q.shopType || q.shopType === 'home' || q.shopType === 'yard') return;
    if (part[i] >= 0 && part[i] !== i) return;
    const b = part.length ? parcelBox(world, i) : { x: q.x, y: q.y, w: 1, h: 1 };
    for (let yy = Math.max(0, b.y - 3); yy <= Math.min(H - 1, b.y + b.h - 1 + 3); yy++) {
      for (let xx = Math.max(0, b.x - 3); xx <= Math.min(W - 1, b.x + b.w - 1 + 3); xx++) grid[yy * W + xx]++;
    }
  });
  CLUSTER = { at: now, world: world, grid: grid };
  return grid;
}
// 整块地过户 / 收回
function setParcelOwner(world, a, uid) {
  parcelCells(world, a).forEach(function (i) { world.plots[i].owner = uid; });
}
function clearParcel(world, a) {
  parcelCells(world, a).forEach(function (i) { clearPlot(world.plots[i]); });
}

// 某人的地（按块算，只返回锚格）
function plotsOf(world, userId) {
  return (world.plots || []).filter((p, i) => p && p.owner === userId && (!world.part || world.part[i] < 0 || world.part[i] === i));
}

// 从集市向外找一块可用的空地。want='build' 只要临街地，'farm' 优先田、没有再要临街地
function findFreeSpot(world, want) {
  let best = null;
  let bestD = Infinity;
  (world.plots || []).forEach(function (p, i) {
    if (!p || p.owner) return;
    if (world.part && world.part[i] >= 0 && parcelCells(world, world.part[i]).length > 1) return;
    const t = terrainAt(p.x, p.y);
    if (want === 'build' ? t !== 'lot' : (t !== 'field' && t !== 'lot')) return;
    let d = Math.hypot(p.x - MARKET_C.x, (p.y - MARKET_C.y) * 0.8);
    if (want !== 'build' && t === 'lot') d += 50;   // 种地的先占田，别把门面占了
    if (d < bestD) { bestD = d; best = p; }
  });
  return best;
}

/* ---------------- 地图细化：100 米一格 -> 50 米一格 ----------------
 * 老图每一格对应新图的 2×2。每块有主人的地原地保留，格数 ×4，庄稼、房子、进账都不动；
 * 新图里变成路、江、地标的格子划出去，按比例退地价；整块都没了（或房子要的格数不够了）就按原价全额退。
 * 返回 老锚格序号 -> 新锚格序号，给集市挂牌、收购等按序号记地的数据改号。
 */
function upscaleWorld(db, CROPS, deps) {
  const ow = db.world.w, oh = db.world.h, old = db.world.plots;
  const oldPart = Array.isArray(db.world.part) && db.world.part.length === ow * oh ? db.world.part : null;
  const plots = blankPlots();
  const part = new Array(W * H).fill(-1);
  const S = deps.SHOPS || {};
  const groups = {};
  old.forEach(function (p, i) {
    if (!p || !p.owner) return;
    const a = oldPart && oldPart[i] >= 0 ? oldPart[i] : i;
    (groups[a] = groups[a] || []).push(i);
  });
  const moved = {};
  Object.keys(groups).sort(function (x, y) { return x - y; }).forEach(function (k) {
    const owner = old[groups[k][0]].owner;
    const anc = old[+k] && old[+k].owner === owner ? old[+k] : old[groups[k][0]];
    const cells = groups[k].filter(function (i) { return old[i].owner === owner; });
    const fresh = [];
    cells.forEach(function (i) {
      const ox = i % ow, oy = Math.floor(i / ow);
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const nx = ox * 2 + dx, ny = oy * 2 + dy;
        if (nx >= W || ny >= H || !canBuy(nx, ny)) continue;
        const ni = index(nx, ny);
        if (!plots[ni].owner) fresh.push(ni);
      }
    });
    const total = cells.length * 4;
    const shop = anc.kind === 'shop' && S[anc.shopType];
    const oldSize = anc.size || cells.length;
    if (!fresh.length || (shop && shop.min && fresh.length < shop.min)) {
      let refund = anc.price || 0;
      if (shop) refund += shop.cost * oldSize + (anc.pending || 0);
      else if (anc.crop && CROPS[anc.crop]) refund += (CROPS[anc.crop].seed || 0) * oldSize * 4;
      if (deps.refund) deps.refund(owner, refund);
      return;
    }
    fresh.sort(function (x, y) { return x - y; });
    const na = fresh[0];
    const np = plots[na];
    Object.keys(anc).forEach(function (f) { if (f !== 'x' && f !== 'y') np[f] = anc[f]; });
    np.size = fresh.length;
    fresh.forEach(function (ni) { plots[ni].owner = owner; part[ni] = na; });
    const lost = total - fresh.length;
    if (lost > 0 && anc.price) {
      const back = Math.round(anc.price * lost / total);
      np.price = anc.price - back;
      if (back && deps.refund) deps.refund(owner, back, true);
    }
    moved[+k] = na;
  });
  db.world = { w: W, h: H, version: MAP_VERSION, plots: plots, part: part, partVersion: 0, since: db.world.since || Date.now() };
  return { moved: moved, ow: ow };
}

/* ---------------- 迁移：老数据 -> 世界地图 ---------------- */
function initWorld(db, CROPS, deps) {
  const now = Date.now();
  // 100 米图 -> 50 米图：原地细化，不拆迁
  if (db.world && Array.isArray(db.world.plots) && db.world.w * 2 === W && db.world.h * 2 === H
    && db.world.plots.length === db.world.w * db.world.h) {
    const r = upscaleWorld(db, CROPS, deps);
    if (deps.moved) deps.moved(r.moved, r.ow);
  }
  // 往南扩图（宽度不变、只加行）：老格子编号不变，原样保留，后面补上空地；分块表也补齐
  if (db.world && Array.isArray(db.world.plots) && db.world.w === W && db.world.h < H
    && db.world.plots.length === db.world.w * db.world.h) {
    const add = blankPlots().slice(db.world.plots.length);
    db.world.plots = db.world.plots.concat(add);
    // 分块表补齐长度（有主人的大块地靠它保持原样），再标记重划：新加的空地按规则分块，有主人的地不动
    if (Array.isArray(db.world.part)) while (db.world.part.length < W * H) db.world.part.push(-1);
    db.world.partVersion = 0;
    db.world.h = H;
  }
  // 往东扩图（高度不变、加列）：每格按坐标搬到新编号（x、y 不变），右边补空地；分块表按坐标同样搬（锚格编号也换算）
  if (db.world && Array.isArray(db.world.plots) && db.world.h === H && db.world.w < W
    && db.world.plots.length === db.world.w * db.world.h) {
    const ow = db.world.w, fresh = blankPlots(), oldPart = Array.isArray(db.world.part) && db.world.part.length === ow * H ? db.world.part : null;
    const part = oldPart ? new Array(W * H).fill(-1) : null;
    db.world.plots.forEach(function (p, i) {
      const x = i % ow, y = Math.floor(i / ow), j = y * W + x;
      if (p) { p.x = x; p.y = y; fresh[j] = p; }
      if (part) { const a = oldPart[i]; part[j] = a >= 0 ? Math.floor(a / ow) * W + (a % ow) : -1; }
    });
    db.world.plots = fresh;
    if (part) db.world.part = part;
    db.world.partVersion = 0;   // 新加的空地按规则分块，有主人的地不动
    db.world.w = W;
    // 别处存的锚格编号一起换算：地产挂牌、收购（a）、商会会馆（hall）、合同指定的铺子（shop）
    const re = function (k) { return typeof k === 'number' && k >= 0 ? Math.floor(k / ow) * W + (k % ow) : k; };
    (db.estate || []).forEach(function (e) { e.a = re(e.a); });
    (db.takeovers || []).forEach(function (t) { t.a = re(t.a); });
    (db.chambers || []).forEach(function (c) { if (c.hall != null) c.hall = re(c.hall); });
    (db.contracts || []).forEach(function (c) { if (c.shop != null) c.shop = re(c.shop); });
  }
  // 地图换版（尺寸或布局变了）：先把每个人手上的地连同庄稼、房子记下来，换完图再按原样安置
  let carry = [];
  // 尺寸变了才整张重建、全员搬家；只是改了路和地标，就原地保留，下面只挪落在路、江上的地
  const stale = !db.world || !Array.isArray(db.world.plots) || db.world.plots.length !== W * H;
  if (stale) {
    if (db.world && Array.isArray(db.world.plots)) {
      carry = db.world.plots.filter(function (p) { return p && p.owner; });
    }
    db.world = { w: W, h: H, version: MAP_VERSION, plots: blankPlots(), since: now };
  }
  const world = db.world;
  world.w = W;
  world.h = H;
  world.version = MAP_VERSION;
  if (!world.since) world.since = now;

  // 补齐缺省字段
  world.plots.forEach(function (p, i) {
    if (!p) { world.plots[i] = { x: i % W, y: Math.floor(i / W), owner: null, kind: null }; return; }
    p.x = i % W;
    p.y = Math.floor(i / W);
    if (p.owner === undefined) p.owner = null;
    if (p.kind === undefined) p.kind = null;
  });

  // 地图升级优先：哪块地有一格变成了路、江、地标（不能买了），整块拆迁，按原价全额退：
  // 地价 + 房子造价 + 种子钱。其他地原地不动。地图尺寸变了就全部按这个办法退。
  const oldPart = Array.isArray(world.part) && world.part.length === W * H ? world.part : null;
  const hit = {};
  world.plots.forEach(function (p, i) {
    if (!p.owner || canBuy(p.x, p.y)) return;
    hit[oldPart && oldPart[i] >= 0 ? oldPart[i] : i] = true;
  });
  carry.forEach(function (old) { hit['c' + carry.indexOf(old)] = old; });
  Object.keys(hit).forEach(function (k) {
    const anchor = k.charAt(0) === 'c' ? hit[k] : world.plots[+k];
    if (!anchor || !anchor.owner) return;
    const S = deps.SHOPS || {};
    const size = anchor.size || 1;
    let refund = anchor.price || 0;
    if (anchor.kind === 'shop' && S[anchor.shopType]) refund += S[anchor.shopType].cost * size + (anchor.pending || 0);
    else if (anchor.crop && CROPS[anchor.crop]) refund += (CROPS[anchor.crop].seed || 0) * size;
    const owner = anchor.owner;
    if (k.charAt(0) !== 'c') {
      world.plots.forEach(function (p, i) {
        if (p.owner === owner && (oldPart ? oldPart[i] === +k : i === +k)) clearPlot(p);
      });
    }
    if (deps.refund) deps.refund(owner, refund);
  });
  world.plots.forEach(function (p) {
    if (p.owner && !canBuy(p.x, p.y)) clearPlot(p);
  });

  // 老的每人 plots[] -> 地图上的空地
  (db.users || []).forEach(function (u) {
    const old = Array.isArray(u.plots) ? u.plots.filter(Boolean) : [];
    // 老数据里的空槽（[null,null,...]）直接丢掉，别再占着字段
    if (!old.length) { if (Array.isArray(u.plots) && u.plots.length) u.plots = []; return; }
    // 只在还没在地图上拥有地块时迁移
    if (plotsOf(world, u.id).length) { u.plots = []; return; }
    let moved = 0;
    old.forEach(function (op) {
      const spot = findFreeSpot(world, op.kind === 'shop' ? 'build' : 'farm');
      if (!spot) return;
      moved++;
      spot.owner = u.id;
      spot.boughtAt = op.builtAt || op.plantedAt || now;
      spot.price = 0;
      spot.kind = op.kind === 'shop' ? 'shop' : 'farm';
      if (spot.kind === 'shop') {
        spot.shopType = op.shopType || 'grocery';
        spot.builtAt = op.builtAt || now;
        spot.lastSettle = op.lastSettle || now;
        spot.pending = op.pending || 0;
      } else {
        spot.crop = op.crop || null;
        spot.plantedAt = op.plantedAt || 0;
        spot.readyAt = op.readyAt || 0;
      }
    });
    // 全部搬完才清空旧字段；万一地图满了没搬完，老数据还留着
    if (moved === old.length) u.plots = [];
  });

  // 地块划分：没有、尺寸不对或版本变了就重新划（有主人的格子保持一格一块）
  if (!Array.isArray(world.part) || world.part.length !== W * H || world.partVersion !== PARCEL_VERSION) {
    world.part = buildParcels(world);
    world.partVersion = PARCEL_VERSION;
  }

  (db.users || []).forEach(function (u) {
    if (typeof u.hunger !== 'number') u.hunger = HUNGER_MAX;
    if (typeof u.deaths !== 'number') u.deaths = 0;
    if (!u.lastFedDay) u.lastFedDay = deps.dateKey(now);
    if (!u.bag || typeof u.bag !== 'object') u.bag = {};
  });

  return world;
}

/* ---------------- 饥饿 ----------------
 * 每天消耗一份口粮，仓库里有就自动吃最便宜的那种，
 * 连续没粮会掉饱食度，掉到 0 就破产重来。
 */
function settleHunger(db, u, now, CROPS, deps) {
  if (!u) return null;
  const today = deps.dateKey(now);
  if (!u.lastFedDay) { u.lastFedDay = today; return null; }
  if (u.lastFedDay === today) return null;

  const from = deps.dayIndex(u.lastFedDay);
  const to = deps.dayIndex(today);
  let days = to - from;
  if (!(days > 0)) { u.lastFedDay = today; return null; }
  if (days > 30) days = 30;   // 长期不登录最多结算 30 天，别一上线就死透

  const ageDays = (now - (u.createdAt || now)) / 86400000;
  let shield = ageDays < NEWBIE_DAYS ? Math.ceil(NEWBIE_DAYS - ageDays) : 0;

  // 每天要吃够 HUNGER_NEED 点：从仓库挑每点最便宜的吃（口粮自用，不收税）；
  // 吃够了饱食度回 20，差多少掉一半，一口没吃掉 40（和以前一样约 3 天见底）
  const table = deps.foods || CROPS;
  const kinds = Object.keys(table).filter((k) => (table[k].food || 0) > 0)
    .sort((a, b) => (unitCost(table[a]) / table[a].food) - (unitCost(table[b]) / table[b].food));
  let ate = 0;
  let starved = false;
  const notes = [];

  for (let d = 0; d < days; d++) {
    if (shield > 0) { shield--; continue; }
    let got = 0;
    for (const k of kinds) {
      while (got < HUNGER_NEED && (u.bag[k] || 0) >= 1) {
        u.bag[k] -= 1;
        got += table[k].food;
        ate++;
      }
      if (!u.bag[k]) delete u.bag[k];
      if (got >= HUNGER_NEED) break;
    }
    if (got >= HUNGER_NEED) u.hunger = Math.min(HUNGER_MAX, (u.hunger || 0) + 20);
    else {
      u.hunger = (u.hunger || 0) - Math.round((HUNGER_NEED - got) * 0.5);
      if (u.hunger <= 0) { starved = true; break; }
    }
  }

  u.lastFedDay = today;

  if (starved) {
    // 饿死 = 重开：金币回到新人开局资金（金库出）、0 块地、仓库清空、饱食回满
    const lost = u.gold || 0, start = deps.restartGold || 10000;
    u.hunger = 100;
    u.gold = start;
    if (deps.restartPay) deps.restartPay(u, start);
    u.bag = {};
    u.staff = [];   // 重开：伙计都散了（不然没地方住，第二天还要先从开局资金里扣一轮工钱）
    u.deaths = (u.deaths || 0) + 1;
    // 土地全部释放
    (db.world.plots || []).forEach(function (p) {
      if (p && p.owner === u.id) clearPlot(p);
    });
    db.market = (db.market || []).filter((m) => m.sellerId !== u.id);
    deps.note(u.name + ' 断粮饿死了，家产散尽、名下的地全部收归镇里，拿 ' + start + ' 金币从头再来');
    return { starved: true, lost: lost };
  }

  if (ate) notes.push('吃掉 ' + ate + ' 份口粮');
  else notes.push('断粮 ' + days + ' 天');
  if (u.hunger < 30) deps.note(u.name + ' 快断粮了（饱食度 ' + Math.max(0, u.hunger) + '），记得收菜');
  return { ate: ate, starved: false };
}

/* ---------------- 保底地 ----------------
 * 新号只有 100 金币，最便宜的荒地也要 400，不送一块就会卡死。
 * 送最边上的一块（地价最低的地段），能立刻种萝卜把日子转起来。
 */
function grantStarterPlot(world, userId, now) {
  let best = null;
  let bestD = -1;
  (world.plots || []).forEach(function (p, i) {
    if (!p || p.owner) return;
    if (world.part && world.part[i] >= 0 && parcelCells(world, world.part[i]).length > 1) return;
    const t = terrainAt(p.x, p.y);
    if (t !== 'field' && t !== 'hill') return;
    const d = Math.hypot(p.x - MARKET_C.x, (p.y - MARKET_C.y) * 0.8);
    if (d > bestD) { bestD = d; best = p; }
  });
  if (!best) return null;
  best.owner = userId;
  best.kind = 'farm';
  best.price = 0;
  best.boughtAt = now || Date.now();
  best.starter = true;
  best.crop = null;
  best.plantedAt = 0;
  best.readyAt = 0;
  return best;
}

/* ---------------- 视图 ---------------- */
function plotView(db, cell, now, CROPS, SHOPS) {
  const world = db.world;
  const t = terrainAt(cell.x, cell.y);
  let p = cell, box = null;
  if (canBuy(cell.x, cell.y) && world.part) {
    const a = anchorIndex(world, cell.x, cell.y);
    p = world.plots[a];
    box = parcelBox(world, a);
  }
  const v0 = box ? { pid: index(p.x, p.y), ax: box.x, ay: box.y, pw: box.w, ph: box.h, n: box.n, anchor: p === cell } : {};
  const out0 = viewOf(db, p, now, CROPS, SHOPS, t, box);
  out0.x = cell.x; out0.y = cell.y;
  return Object.assign(out0, v0);
}
function viewOf(db, p, now, CROPS, SHOPS, t, box) {
  if (!p.owner) {
    const v = { x: p.x, y: p.y, terrain: t, owner: null, kind: null };
    if (canBuy(p.x, p.y)) {
      v.price = box ? parcelPrice(db.world, index(p.x, p.y)) : Math.round(priceAt(p.x, p.y) * cellIndex(priceAt(p.x, p.y)) / 10) * 10;
      v.front = frontOf(p.x, p.y);
      v.shopRate = shopRate(p.x, p.y);
    } else if (t === 'road' || t === 'bridge') {
      v.road = roadName(p.x, p.y);
      if (charAt(p.x, p.y) === 'G') v.gate = true;
    }
    else if (t === 'landmark') v.landmark = landmarkAt(p.x, p.y);
    return v;
  }
  const owner = (db.users || []).find((u) => u.id === p.owner);
  const out = {
    x: p.x, y: p.y, terrain: t, owner: p.owner, front: frontOf(p.x, p.y),
    starter: !!p.starter, title: p.title || '', shopRate: shopRate(p.x, p.y),
    ownerName: owner ? owner.name : '已注销',
    ownerFg: owner ? owner.fg : '#888',
    kind: p.kind || 'farm', price: p.price || 0, boughtAt: p.boughtAt || 0
  };
  if (p.kind === 'shop') {
    const s = SHOPS[p.shopType] || SHOPS.grocery;
    out.shop = p.shopType;
    out.name = s.name;
    out.buildKind = s.kind || 'shop';
    out.tone = s.tone;
    out.daily = shopDaily(p, SHOPS);
    out.rate = s.kind === 'shop' ? shopRate(p.x, p.y) : 1;
    out.pending = p.pending || 0;
    out.builtAt = p.builtAt || 0;
  } else {
    const c = CROPS[p.crop];
    out.crop = p.crop || null;
    if (c) {
      out.name = c.name;
      out.ready = now >= (p.readyAt || 0);
      out.left = Math.max(0, (p.readyAt || 0) - now);
      out.grow = c.grow;
      out.plantedAt = p.plantedAt || 0;
      out.readyAt = p.readyAt || 0;
      out.sell = c.sell;
    }
  }
  return out;
}

module.exports = {
  W, H, GEO, MAP, ROADS, MAP_VERSION, PLACES, MAX_PLOTS, clusterBoost, HUNGER_MAX, HUNGER_MEAL, HUNGER_DAY, NEWBIE_DAYS, HUNGER_EAT_COST, HUNGER_NEED,
  invalidate, riverRow, terrainAt, priceAt, canBuy, canBuild, shopRate, shopDaily,
  setLandIndex, landIndex, cellIndex, PARCEL_DISCOUNT, buildParcels, parcelCells, anchorIndex, anchorAt, parcelBox, parcelPrice, setParcelOwner, clearParcel, frontOf, roadName, landmarkAt, landmarkList, clearPlot, blankPlots, index, plotAt, plotsOf, findFreeSpot,
  grantStarterPlot, initWorld, settleHunger, plotView
};

