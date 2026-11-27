'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { execFile } = require('child_process');
const world = require('./world');
const Tasks = require('./tasks');

const WAR_V3_DEMO = !process.env.CF_DEPLOY && process.argv.includes('--war-v3-demo');
const WAR_V3_LAB = !process.env.CF_DEPLOY && process.argv.includes('--war-v3-lab');
const WAR_V3_PLAYTEST = WAR_V3_LAB || (!process.env.CF_DEPLOY && process.argv.includes('--war-v3-playtest'));
const WAR_V3_TEST_USER = WAR_V3_PLAYTEST ? 'u-v3-player' : WAR_V3_DEMO ? 'u-v3-demo-1' : null;
const WAR_V3_LOCAL = WAR_V3_DEMO || WAR_V3_PLAYTEST || (!process.env.CF_DEPLOY && process.argv.includes('--war-v3'));
const WAR_V3_BETA = process.env.CF_DEPLOY === '1' && process.env.WAR_V3_BETA === '1';
const WAR_V3_ENABLED = WAR_V3_LOCAL || WAR_V3_BETA;
// 局域网仅用于带账号登录的本地 V3。试玩角色模式始终只监听回环地址。
const WAR_V3_LAN_IP = WAR_V3_LOCAL && !WAR_V3_TEST_USER ? process.env.WAR_V3_LAN_IP || '' : '';
let warLanMask = 0, warLanNetwork = 0;
function ipv4Number(address) {
  const octets = String(address || '').replace(/^::ffff:/, '').split('.');
  if (octets.length !== 4 || !octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return null;
  return octets.reduce((n, part) => n * 256 + Number(part), 0);
}
if (WAR_V3_LAN_IP) {
  const ip = ipv4Number(WAR_V3_LAN_IP);
  const prefix = Number(process.env.WAR_V3_LAN_PREFIX);
  const [first, second] = WAR_V3_LAN_IP.split('.').map(Number);
  const privatePrefix = first === 10 ? 8 : first === 172 && second >= 16 && second <= 31 ? 12
    : first === 192 && second === 168 ? 16 : 0;
  if (ip == null || !privatePrefix || !Number.isInteger(prefix) || prefix < privatePrefix || prefix > 30) {
    throw new Error('WAR_V3_LAN_IP 和 WAR_V3_LAN_PREFIX 须为实际私网网卡的 IPv4 地址和前缀');
  }
  warLanMask = -1 << (32 - prefix);
  warLanNetwork = ip & warLanMask;
}
const LISTEN_HOST = WAR_V3_LOCAL ? (WAR_V3_LAN_IP || '127.0.0.1') : '0.0.0.0';
const PORT = process.env.PORT || (WAR_V3_LAB ? 3084 : WAR_V3_PLAYTEST ? 3083 : WAR_V3_LOCAL ? 3081 : 3000);
const ROOT = __dirname;
const DATA_ROOT = WAR_V3_LOCAL
  ? path.join(ROOT, '.local', WAR_V3_LAB ? 'war-v3-lab' : WAR_V3_PLAYTEST ? 'war-v3-playtest' : WAR_V3_DEMO ? 'war-v3-demo' : 'war-v3')
  : ROOT;
const DATA_FILE = path.join(DATA_ROOT, 'data.json');
const PUBLIC_DIR = path.join(ROOT, 'public');
const AVATAR_DIR = path.join(DATA_ROOT, 'avatars');
const UPLOAD_DIR = path.join(DATA_ROOT, 'uploads');
const COVER_DIR = path.join(DATA_ROOT, 'covers');
const VIDEO_DIR = path.join(DATA_ROOT, 'videos');
const VIDEO_TMP = path.join(VIDEO_DIR, '.tmp');
const BACKUP_DIR = path.join(DATA_ROOT, 'backups');
const BACKUP_KEEP = 28;          // 每 6 小时一份，保留 7 天
const MAX_BODY = 4 * 1024 * 1024;
const MAX_VIDEO = 60 * 1024 * 1024;   // 60MB，再大手机端上传就不稳了
const MAX_VIDEO_SEC = 60;             // 时长上限，避免长视频拖垮转码
const SESSION_MS = 30 * 86400000;
const COOKIE = 'salon_session';

/* 联名治理：小群里够 4 个人点头就能删帖，被删满 5 条禁言一天 */
const VOTE_REMOVE = 4;            // 一条帖子收到 4 票即刻删除
const VOTE_RESTORE = 4;           // 4 票解除禁言
const STRIKE_MUTE = 5;            // 被投票删掉 5 条 → 禁言
const MUTE_MS = 24 * 3600 * 1000; // 禁言 24 小时
// 表情回应（参考 GitHub reactions），顺序即展示顺序
const REACTIONS = ['\u{1F44D}', '\u{1F525}', '\u{1F389}', '\u2764\uFE0F', '\u{1F602}'];

/* ---------------- 金币经济 ---------------- */
const GOLD_START = 10000;               // 新人开局资金：不送地，够买几块地、盖一间铺子起步
const GOLD_RATE = {
  checkin: 600,     // 打卡（再乘活跃倍数，见 boost）
  checkinStreak7: 300,  // 连签满 7 天额外
  checkinStreak30: 800, // 连签满 30 天额外
  muteFine: 200,    // 被联名禁言罚款（不够就扣到 0）
  post: 120,        // 发帖（再乘活跃倍数）
  likeGot: 20,      // 帖子被赞（每个赞一次）
  comment: 40,      // 自己评论（再乘活跃倍数）
  commentGot: 15    // 帖子收到评论
};
// 每日计数上限，防止刷金币
const GOLD_CAP = { post: 5, comment: 12, likeGot: 40, commentGot: 150 };
// 参与越多奖励越多：今天做过的不同活动越多、连续打卡越久，奖励倍数越高（最多 3 倍）；
// 一天做满 3 / 5 / 7 种活动，另发活跃奖。所有奖励都从金库出（金库可以为负）
const ACT = { per: 0.1, perMax: 10, streak: 0.03, streakMax: 30, cap: 3, bonus: [[3, 800], [5, 2000], [7, 4000]] };
const ACT_NAME = { checkin: '打卡', post: '发帖', comment: '评论', work: '车站零工', sign: '界碑打卡', pray: '祈福', fish: '钓鱼', letter: '街坊来信', freight: '货运单', fair: '赶集', cards: '茶馆牌桌' };

// 小镇
// 地块改成共享世界地图，尺寸与规则见 world.js
// 2.0 起一格 50 米，种子按一格算，一格收一件。sell 是基准价，真正的行情价由市场引擎（econ.js）按供需浮动。
// food：吃掉能回多少饱食度
const CROPS = {
  radish: { name: '白萝卜', seed: 3, grow: 5 * 60000, sell: 12, food: 30, icon: '🥕' },
  tomato: { name: '番茄', seed: 10, grow: 40 * 60000, sell: 60, food: 45, icon: '🍅' },
  // 玉米：人能吃，也是鸡、猪、鱼的饲料
  corn: { name: '玉米', seed: 4, grow: 60 * 60000, sell: 30, food: 25, icon: '' },
  berry: { name: '草莓', seed: 28, grow: 180 * 60000, sell: 200, food: 60, icon: '🍓' },
  melon: { name: '西瓜', seed: 70, grow: 480 * 60000, sell: 600, food: 85, icon: '🍉' },
  // 菊花：不能吃，花店、杂货铺收；荆紫关一带种得多
  chrys: { name: '菊花', seed: 14, grow: 120 * 60000, sell: 110, food: 0, icon: '' },
  // 烟叶：合法种，按专卖价卖给收购站；私自在作坊卷成私烟去码头黑市卖，违法，会被查
  tobacco: { name: '烟叶', seed: 15, grow: 240 * 60000, sell: 120, food: 0, icon: '' }
};
// kind：house 住人、shop 做买卖，3D 场景按 kind 决定房子长相
// 房子：建筑、经营用途、货架、伙计、合同、合伙都在 biz.js。这里的 SHOPS 只是给旧代码用的对照表（名字、长相、按默认建筑的每格造价）
let SHOPS = {};
const SHOP_SETTLE_CAP = 3;   // 最多攒 3 天收益，逼人回来看看
const MARKET_FEE = 0.05;     // 交易手续费，回收金币抑制通胀
const SELL_TO_SHOP = 0.6;    // 收购站（地板）按行情价六成收，每天有总预算；卖给铺子、集市、合同才是主要销路
const BIG_FIELD = 9;         // 9 格以上的田收成 +25%
const TOWN_LOG_MAX = 120;

// 市场引擎：全镇居民、游客、外地客商按预算买东西，价格由供需决定（见 econ.js）
const Econ = require('./econ.js')({ CROPS: CROPS, RECIPES: () => (typeof G2 !== 'undefined' ? G2.RECIPES : {}), getDb: () => db, world: world, Biz: () => Biz, Stock: () => Stock, dateKey: (ts) => dateKey(ts), townNote: (t) => townNote(t), book: (u, d, c, n) => G2.book(u, d, c, n) });
// 2.0 商业（建筑、铺子经营、伙计、供货合同、合伙）见 biz.js
// 非锚格不重复带的大字段（同一块地的锚格里都有）
const HEAVY_CELL_KEYS = ['sales', 'salesAll', 'hist', 'buy', 'shelf', 'demand', 'imports', 'partners', 'bplan', 'wplan', 'open', 'today', 'work', 'takeover'];
function payMarketSeller(seller, buyer, crop, qty, cost) {
  const fee = G2.tax('market', cost * G2.tradeRate(crop), '集市成交税', seller);
  const income = cost - fee;
  seller.gold = (seller.gold || 0) + income;
  G2.book(seller, 'in', 'market', income, buyer.name + ' 买' + G2.itemName(crop) + ' ' + qty + ' ' + G2.unitOf(crop));
}
const Wanted = require('./wanted.js')({
  getDb: () => db, uid, tradable: (k) => G2.tradable(k), itemName: (k) => G2.itemName(k),
  book: (...args) => G2.book(...args), paySeller: payMarketSeller
});

// 集市成交（玩家买、伙计按经营计划进货都走这里）：买家付钱、卖家收钱扣税、货进买家仓库、记账
function marketTrade(me, order, qty) {
  const idx = db.market.indexOf(order), seller = db.users.find((u) => u.id === order.sellerId);
  if (idx < 0 || !seller || qty <= 0) return 0;
  qty = Math.min(qty, order.qty);
  const cost = qty * order.price;
  if ((me.gold || 0) < cost) return 0;
  me.gold -= cost; G2.book(me, 'out', 'market', cost, '集市买' + G2.itemName(order.crop) + ' ' + qty + ' ' + G2.unitOf(order.crop));
  payMarketSeller(seller, me, order.crop, qty, cost);
  me.bag = me.bag || {};
  me.bag[order.crop] = (me.bag[order.crop] || 0) + qty;
  order.qty -= qty;
  if (order.qty <= 0) db.market.splice(idx, 1);
  townNote(me.name + ' 从 ' + seller.name + ' 那里买了 ' + qty + ' ' + G2.unitOf(order.crop) + G2.itemName(order.crop));
  return qty;
}
const Biz = require('./biz.js')({
  goldStart: GOLD_START,
  marketTrade: (u, o, q) => marketTrade(u, o, q),
  getDb: () => db, world: world, CROPS: CROPS, G2: () => G2, Econ: () => Econ, Stock: () => Stock, uid: (x) => uid(x), townNote: (t) => townNote(t),
  dateKey: (ts) => dateKey(ts), save: () => save(), clean: (a, b) => clean(a, b), json: (a, b, c) => json(a, b, c),
  withBody: (a, b, c) => withBody(a, b, c), worldPayload: (me) => worldPayload(me), statePayload: (me) => statePayload(me)
});
Object.keys(Biz.USES).forEach((k) => {
  const u = Biz.USES[k], bk = Object.keys(Biz.BUILDINGS).find((x) => Biz.BUILDINGS[x].uses.indexOf(k) > -1), b = Biz.BUILDINGS[bk];
  SHOPS[k] = { name: u.name, kind: u.kind, tone: u.tone, cost: b.cost + u.fit, min: b.min, daily: 0, bld: bk };
});
// 2.0 新玩法（财政、地产、执法、商会、加工…）见 game2.js
const G2 = require('./game2.js')({
  getDb: () => db, save: () => save(), townNote: (t) => townNote(t), addGold: (u, n, t) => addGold(u, n, t),
  uid: (x) => uid(x), clean: (a, b) => clean(a, b), json: (a, b, c) => json(a, b, c), withBody: (a, b, c) => withBody(a, b, c),
  worldPayload: (me) => worldPayload(me), statePayload: (me) => statePayload(me),
  payEnabled: () => Pay.enabled(),
  CROPS: CROPS, SHOPS: SHOPS, world: world, settleShop: (p, n) => settleShop(p, n),
  BIG_FIELD: BIG_FIELD, Biz: () => Biz, Econ: () => Econ, Stock: () => Stock, dayRoll: (u) => dayRoll(u), dateKey: (t) => dateKey(t)
});

const WarV3 = WAR_V3_ENABLED ? require('./war-v3')({
  getDb: () => db, save: () => {
    save();
    if (!flush()) throw new Error('V3 战争存档写入失败');
  }, book: G2.book, crops: CROPS, demo: !!WAR_V3_TEST_USER, testUserId: WAR_V3_TEST_USER, lab: WAR_V3_LAB
}) : null;

const Stock = require('./stock.js')({
  getDb: () => db, world, Biz: () => Biz, G2: () => G2, uid, townNote, dateKey, save, json, withBody
});
globalThis.__salonStockReview = async (choose) => {
  const review = Stock.fiscalReview();
  if (!review) return;
  flush();
  review.apply(await choose(review.choices));
  flush();
};
// 一人付：支付宝买积分、游戏里换金币（没配 opcpay_api_key 就整个关掉）。见 pay.js
const Pay = require('./pay.js')({
  getDb: () => db, save: () => save(), flush: () => flush(), json: (a, b, c) => json(a, b, c), withBody: (a, b, c) => withBody(a, b, c),
  book: (u, d, c, n, t) => G2.book(u, d, c, n, t), origin: () => SITE_ORIGIN, worldPayload: (me) => worldPayload(me)
});
globalThis.__salonPayRecover = function () { return Pay.recover(); };
// 地标互动：祈福、看诊、捐资、打零工、留言墙、界碑打卡。见 landmark.js
const Lm = require('./landmark.js')({
  act: (u, k) => activity(u, k), boost: (u) => boost(u),
  getDb: () => db, save: () => save(), json: (a, b, c) => json(a, b, c), withBody: (a, b, c) => withBody(a, b, c), clean: (a, b) => clean(a, b),
  book: (u, d, c, n, t) => G2.book(u, d, c, n, t), ledger: (k, n, t) => G2.ledger(k, n, t), treasury: () => (db.gov && db.gov.treasury) || 0,
  dateKey: (t) => dateKey(t), worldPayload: (me) => worldPayload(me),
  world: world, townNote: (t) => townNote(t), price: (k) => Econ.price(k),
  items: () => Object.keys(Econ.ITEMS).filter((k) => !Econ.ITEMS[k].noRetail),
  contraband: (k) => !!(Econ.ITEMS[k] && Econ.ITEMS[k].contraband)
});
// 街坊来信：邮局每天给每人送几封信（故事线 + 日常），自己交货拿钱攒人情。见 letters.js
const Letters = require('./letters.js')({
  act: (u, k) => activity(u, k), boost: (u) => boost(u),
  getDb: () => db, save: () => save(), json: (a, b, c) => json(a, b, c), withBody: (a, b, c) => withBody(a, b, c),
  book: (u, d, c, n, t) => G2.book(u, d, c, n, t), ledger: (k, n, t) => G2.ledger(k, n, t), treasury: () => (db.gov && db.gov.treasury) || 0,
  dateKey: (t) => dateKey(t), itemName: (k) => G2.itemName(k), price: (k) => Econ.price(k), bu: (k) => (Econ.ITEMS[k] || {}).bu || '份',
  addTickets: (u, n) => Lm.addTickets(u, n), townNote: (t) => townNote(t), worldPayload: (me) => worldPayload(me)
});
const Weather = require('./weather.js');   // 小镇天气：每 4 小时一段，随季节随机
// 集市事件：隔一两天办一场，摆摊、逛摊、游客来买，收市按榜发奖。见 fair.js
const Fair = require('./fair.js')({
  act: (u, k) => activity(u, k), boost: (u) => boost(u),
  getDb: () => db, save: () => save(), json: (a, b, c) => json(a, b, c), withBody: (a, b, c) => withBody(a, b, c),
  book: (u, d, c, n, t) => G2.book(u, d, c, n, t), ledger: (k, n, t) => G2.ledger(k, n, t), treasury: () => (db.gov && db.gov.treasury) || 0,
  dateKey: (t) => dateKey(t), itemName: (k) => G2.itemName(k), price: (k) => Econ.price(k), bu: (k) => (Econ.ITEMS[k] || {}).bu || '份',
  items: () => Object.keys(Econ.ITEMS).filter((k) => !Econ.ITEMS[k].noRetail),
  addTickets: (u, n) => Lm.addTickets(u, n), townNote: (t) => townNote(t), worldPayload: (me) => worldPayload(me)
});
// 茶馆牌桌：斗地主、炸金花，作物当筹码。见 cards.js
const Cards = require('./cards.js')({
  act: (u, k) => activity(u, k), boost: (u) => boost(u),
  getDb: () => db, save: () => save(), json: (a, b, c) => json(a, b, c), withBody: (a, b, c) => withBody(a, b, c),
  book: (u, d, c, n, t) => G2.book(u, d, c, n, t), ledger: (k, n, t) => G2.ledger(k, n, t), treasury: () => (db.gov && db.gov.treasury) || 0,
  dateKey: (t) => dateKey(t), itemName: (k) => G2.itemName(k), price: (k) => Econ.price(k),
  contraband: (k) => !!(Econ.ITEMS[k] && Econ.ITEMS[k].contraband)
});

// 邮箱验证：注册验证、老用户绑定、找回密码，走 Resend。见 email.js
const Email = require('./email.js')({ getDb: () => db, save: () => save(), dateKey: (t) => dateKey(t), origin: () => SITE_ORIGIN });

// 测试用：把生长时间整体缩放（生产不设这个变量，等于 1）
(function () {
  const s = Number(process.env.GROW_SCALE);
  if (!s || s === 1) return;
  Object.keys(CROPS).forEach((k) => {
    CROPS[k].grow = Math.max(800, Math.round(CROPS[k].grow * s));
  });
})();

// 对外的站点域名（分享卡片里的绝对地址用）。改域名只改 site-config.json
let SITE_ORIGIN = '';
let SITE_MODE = 'auto';   // auto | origin（强制按域名入口处理）| share（强制沙箱分享码）
try {
  const cfg = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, 'site-config.json'), 'utf8'));
  SITE_ORIGIN = String(cfg.origin || '').replace(/\/$/, '');
  if (cfg.mode === 'origin' || cfg.mode === 'share') SITE_MODE = cfg.mode;
} catch (e) {}

// 配了自定义域名后，域名本身就是公开入口：对外链接不再需要沙箱的 sharecode
const SITE_HOST = (function () {
  try { return SITE_ORIGIN ? new URL(SITE_ORIGIN).hostname.toLowerCase() : ''; } catch (e) { return ''; }
})();
function reqHost(req) {
  return String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
}
// 请求是否来自已配置的自定义域名（反代 / 域名映射过来的）
// 反代若改写了 Host，还有 x-wb-base-url 和配置里的 mode 两道兜底
function isSiteHost(req) {
  if (SITE_MODE === 'share') return false;
  if (!SITE_HOST) return false;
  if (SITE_MODE === 'origin') return true;
  if (reqHost(req) === SITE_HOST) return true;
  const base = String(req.headers['x-wb-base-url'] || '');
  if (base) {
    try { return new URL(base).hostname.toLowerCase() === SITE_HOST; } catch (e) {}
  }
  return false;
}
function reqIsHttps(req) {
  if (req.socket && req.socket.encrypted) return true;
  return /^https$/i.test(String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim());
}

const COLORS = [
  ['#FFE2D6', '#C2563A'],
  ['#DCE7FF', '#3F63B0'],
  ['#E7E2FF', '#6B58B8'],
  ['#DCF2E4', '#2F7D5B'],
  ['#FFEECB', '#A87A1E'],
  ['#FFDCE4', '#B24A68'],
  ['#E1F0FF', '#2C6C93'],
  ['#F3E5D8', '#8B5E3C']
];

/* ---------------- 基础工具 ---------------- */
function uid(prefix) {
  return prefix + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}
// 北京时间的日期。调用非常频繁：按「第几天」记住上一次的结果，同一天不重复格式化
let dkDay = -1, dkStr = '';
function dateKey(ts) {
  const t = (ts ? new Date(ts).getTime() : Date.now()) + 8 * 3600 * 1000, day = Math.floor(t / 864e5);
  if (day !== dkDay) { dkDay = day; dkStr = new Date(t).toISOString().slice(0, 10); }
  return dkStr;
}
// 'YYYY-MM-DD' -> 天数序号，用来算两个日期差几天
function dayIndex(key) {
  const t = Date.parse(String(key) + 'T00:00:00Z');
  return isNaN(t) ? Math.floor(Date.now() / 86400000) : Math.floor(t / 86400000);
}
function dayKeyList(n) {
  const out = [];
  const now = Date.now();
  for (let i = n - 1; i >= 0; i--) out.push(dateKey(now - i * 86400000));
  return out;
}
function clean(str, max) {
  return String(str == null ? '' : str).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}
function isImageData(v) {
  return typeof v === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 900000;
}

/* ---------------- 头像文件（不保留历史版本，同名覆盖） ---------------- */
function safeId(id) {
  return /^[A-Za-z0-9_-]{1,40}$/.test(String(id || ''));
}

function dropAvatar(userId) {
  if (!safeId(userId)) return;
  let files = [];
  try { files = fs.readdirSync(AVATAR_DIR); } catch (e) { return; }
  files.forEach((f) => {
    if (f.indexOf(userId + '.') === 0) {
      try { fs.unlinkSync(path.join(AVATAR_DIR, f)); } catch (e) {}
    }
  });
}

// dataURL 落成文件，返回文件名
function writeImage(dir, key, dataUrl) {
  if (!safeId(key)) return null;
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,/.exec(dataUrl);
  if (!m) return null;
  let ext = m[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  let buf;
  try {
    buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  } catch (e) { return null; }
  if (!buf.length || buf.length > 700000) return null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = key + '.' + ext;
    fs.writeFileSync(path.join(dir, file), buf);
    return file;
  } catch (e) {
    console.error('image save failed', e.message);
    return null;
  }
}

function dropImage(dir, key) {
  if (!safeId(key)) return;
  let files = [];
  try { files = fs.readdirSync(dir); } catch (e) { return; }
  files.forEach((f) => {
    if (f.indexOf(key + '.') === 0) {
      try { fs.unlinkSync(path.join(dir, f)); } catch (e) {}
    }
  });
}

// 头像 / 封面：同名覆盖，不留历史
function saveImage(dir, key, dataUrl) {
  if (!safeId(key)) return null;
  const file = writeImage(dir, key, dataUrl);
  if (!file) return null;
  // 清掉扩展名不同的旧图
  let files = [];
  try { files = fs.readdirSync(dir); } catch (e) {}
  files.forEach((f) => {
    if (f.indexOf(key + '.') === 0 && f !== file) {
      try { fs.unlinkSync(path.join(dir, f)); } catch (e) {}
    }
  });
  return file;
}
function saveAvatar(userId, dataUrl) {
  return saveImage(AVATAR_DIR, userId, dataUrl);
}
function saveCover(userId, dataUrl) {
  return saveImage(COVER_DIR, userId, dataUrl);
}

// 把历史 base64 头像迁到文件，避免 data.json 越滚越大
function extractAvatars() {
  let n = 0;
  db.users.forEach((u) => {
    const a = u.avatar;
    if (typeof a === 'string' && a.indexOf('data:') === 0) {
      const file = saveAvatar(u.id, a);
      if (file) { u.avatar = file; u.avatarAt = Date.now(); n++; }
      else u.avatar = null;
    } else if (typeof a === 'string' && a) {
      if (!u.avatarAt) u.avatarAt = Date.now();
    }
  });
  return n;
}

// 帖子图片同样迁到文件，让 data.json 保持很小
function extractImages() {
  let n = 0;
  db.posts.forEach((p) => {
    const a = p.image;
    if (typeof a === 'string' && a.indexOf('data:') === 0) {
      const file = writeImage(UPLOAD_DIR, p.id, a);
      if (file) { p.image = file; n++; }
      else p.image = null;
    }
  });
  return n;
}

/* ---------------- 每日快照（保留 7 天） ---------------- */
let snapDay = null;
function maybeSnapshot() {
  const now = Date.now();
  const slot = Math.floor(now / (6 * 3600 * 1000));   // 每 6 小时一个槽
  if (snapDay === slot) return;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const d = new Date(now);
    const hh = String(Math.floor((now + 8 * 3600000) / 3600000) % 24).padStart(2, '0');
    const name = 'data-' + dateKey() + '-' + hh + '.json';
    const dest = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(dest) && fs.existsSync(DATA_FILE)) {
      fs.copyFileSync(DATA_FILE, dest);
    }
    const list = fs.readdirSync(BACKUP_DIR)
      .filter((f) => /^data-\d{4}-\d{2}-\d{2}(-\d{2})?\.json$/.test(f))
      .sort();
    while (list.length > BACKUP_KEEP) {
      const old = list.shift();
      try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch (e) {}
    }
    snapDay = slot;
  } catch (e) {
    console.error('snapshot failed', e.message);
  }
}
function pickColor(n) {
  const c = COLORS[n % COLORS.length];
  return { bg: c[0], fg: c[1] };
}

/* ---------------- 密码与会话 ---------------- */
function hashPass(pw, salt) {
  return crypto.scryptSync(pw, salt, 64).toString('hex');
}
function makePass(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, passHash: hashPass(pw, salt) };
}
function checkPass(pw, u) {
  if (!u || !u.passHash || !u.salt) return false;
  const a = Buffer.from(hashPass(pw, u.salt), 'hex');
  const b = Buffer.from(u.passHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------------- 数据 ---------------- */
function blankDb() {
  if (WAR_V3_BETA) {
    const accounts = JSON.parse(process.env.WAR_V3_BETA_ACCOUNTS || 'null');
    const admin = Array.isArray(accounts) && accounts[0];
    if (admin?.username !== 'dongli' || typeof admin.name !== 'string' || !admin.name.length ||
        admin.name.length > 16 || !/^[a-f0-9]{32}$/.test(admin.salt || '') || !/^[a-f0-9]{128}$/.test(admin.passHash || '')) {
      throw new Error('V3 管理员账号配置缺失或无效');
    }
    return require('./v3-start')({ ...admin, id: uid('u'), ...pickColor(0), createdAt: Date.now() });
  }
  const d = {
    version: 2,
    secret: crypto.randomBytes(32).toString('hex'),
    group: { name: '小马顶点发型理发店' },
    users: [],
    checkins: {},
    posts: [],
    market: [],
    marketWanted: [],
    townLog: []
  };
  if (WAR_V3_PLAYTEST) {
    d.users.push({ id: 'u-v3-player', username: 'v3_tester', name: '商会指挥官',
      claimed: true, gold: 15000, bag: { radish: 100, melon: 20, corn: 40 }, chamber: 'v3-playtest' });
    d.chambers = [{ id: 'v3-playtest', name: '荆关商会', leader: 'u-v3-player', members: ['u-v3-player'], fund: 0, at: Date.now() }];
  } else if (WAR_V3_DEMO) {
    d.chambers = ['丹江商会', '白浪商会'].map((name, i) => {
      const id = 'v3-demo-' + (i + 1);
      const username = i === 0 ? 'demo_danjiang' : 'demo_bailang';
      const member = 'u-' + id;
      d.users.push({ id: member, username, name: i === 0 ? '丹江掌柜' : '白浪掌柜',
        claimed: true, gold: 12000, bag: { radish: 100, melon: 20 }, chamber: id });
      return { id, name, leader: member, members: [member], fund: 0, at: Date.now() };
    });
  }
  return d;
}

function G2_migrate(d) { G2.migrate(d); }
function Biz_migrate(d) { if (d.world && d.world.plots) Biz.migrate(d); }
function migrate(d) {
  if (!d || typeof d !== 'object') return blankDb();

  if (!d.version || d.version < 2) {
    const members = Array.isArray(d.members) ? d.members : [];
    const users = members.map((m, i) => ({
      id: m.id,
      username: null,
      name: m.name || ('成员' + (i + 1)),
      avatar: m.avatar || null,
      bg: m.bg || pickColor(i).bg,
      fg: m.fg || pickColor(i).fg,
      salt: null,
      passHash: null,
      isAdmin: false,
      claimed: false,
      createdAt: m.createdAt || Date.now()
    }));
    const posts = (Array.isArray(d.posts) ? d.posts : []).map((p) => ({
      id: p.id,
      userId: p.userId || p.memberId,
      text: p.text || '',
      image: p.image || null,
      createdAt: p.createdAt || Date.now(),
      likes: Array.isArray(p.likes) ? p.likes.slice() : [],
      comments: (Array.isArray(p.comments) ? p.comments : []).map((c) => ({
        id: c.id,
        userId: c.userId || c.memberId,
        text: c.text || '',
        createdAt: c.createdAt || Date.now()
      }))
    }));
    const next = {
      version: 2,
      secret: d.secret || crypto.randomBytes(32).toString('hex'),
      group: d.group || { name: '小马顶点发型理发店' },
      users,
      checkins: d.checkins || {},
      marketWanted: [],
      posts
    };
    console.log('migrated to v2: ' + users.length + ' users, ' + posts.length + ' posts');
    return next;
  }

  if (!d.secret) d.secret = crypto.randomBytes(32).toString('hex');
  if (!d.group) d.group = { name: '小马顶点发型理发店' };
  if (!Array.isArray(d.users)) d.users = [];
  if (!d.checkins) d.checkins = {};
  if (!Array.isArray(d.posts)) d.posts = [];
  d.users.forEach((u) => {
    if (typeof u.bio !== 'string') u.bio = '';
    if (!u.createdAt) u.createdAt = Date.now();
    if (typeof u.strike !== 'number') u.strike = 0;        // 被联名删掉的帖子计数
    if (typeof u.mutedUntil !== 'number') u.mutedUntil = 0; // 禁言到什么时候
    if (!Array.isArray(u.restoreVotes)) u.restoreVotes = [];
    if (typeof u.muteCount !== 'number') u.muteCount = 0;   // 历史被禁言次数

    // 金币：老成员按历史打卡天数补一点家底，免得开局就穷
    if (typeof u.gold !== 'number') {
      let days = 0;
      Object.keys(d.checkins || {}).forEach((k) => {
        if ((d.checkins[k] || []).indexOf(u.id) > -1) days++;
      });
      u.gold = GOLD_START + Math.min(600, days * 10);
    }
    if (!u.bag || typeof u.bag !== 'object') u.bag = {};
    if (!Array.isArray(u.plots)) u.plots = [];
    if (!u.daily || typeof u.daily !== 'object') u.daily = { d: '', post: 0, comment: 0, checkin: 0, gold: 0 };
  });
  d.posts.forEach((p) => {
    if (!Array.isArray(p.votes)) p.votes = [];
    if (!Array.isArray(p.likes)) p.likes = [];
    if (!Array.isArray(p.comments)) p.comments = [];
    if (!Array.isArray(p.likePaid)) p.likePaid = [];
  });
  if (!Array.isArray(d.market)) d.market = [];
  if (!Array.isArray(d.marketWanted)) d.marketWanted = [];
  if (!Array.isArray(d.townLog)) d.townLog = [];
  // 换地图之前留一份原样存档，万一搬家出问题还能回去
  if ((!d.world || (d.world.version || 1) !== world.MAP_VERSION) && fs.existsSync(DATA_FILE)) {
    try {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      const dest = path.join(BACKUP_DIR, 'data-before-map' + world.MAP_VERSION + '-' + Date.now() + '.json');
      fs.copyFileSync(DATA_FILE, dest);
    } catch (e) {}
  }
  G2_migrate(d);
  const hadPartV11 = !!(d.world && d.world.partVersion === 11);
  world.initWorld(d, CROPS, {
    dateKey: dateKey, SHOPS: SHOPS,
    compensateStreets(anchors) {
      // The valuation and ownership helpers must read the snapshot being loaded,
      // including during a hot import when db still points to the previous town.
      if (fs.existsSync(DATA_FILE)) {
        fs.mkdirSync(BACKUP_DIR, { recursive: true });
        const backup = path.join(BACKUP_DIR, 'data-before-roadside-v10.json');
        if (!fs.existsSync(backup)) fs.copyFileSync(DATA_FILE, backup);
      }
      const previous = db;
      db = d;
      try {
        Econ.state();
        G2.compensateStreets(anchors);
      } finally {
        db = previous;
        Econ.invalidate();
        Biz.invalidate();
      }
    },
    // 旧地图尺寸变更时的原价退款
    refund: function (ownerId, amount, part) {
      const u = (d.users || []).find((x) => x.id === ownerId);
      if (!u || !amount) return;
      u.gold = (u.gold || 0) + amount;
      if (!Array.isArray(d.townLog)) d.townLog = [];
      d.townLog.unshift({ at: Date.now(), text: '地图升级，' + u.name + (part
        ? ' 的地有一角划进了路或江，退还 ' + amount + ' 金币'
        : ' 的一块地被拆迁，退还 ' + amount + ' 金币') });
    },
    // 地图细化后锚格换了号：集市挂牌、收购、举报跟着改
    moved: function (map, ow) { G2.remap(d, map, ow); }
  });
  Biz_migrate(d);
  refundUpkeep1107(d);
  refundInn1107(d);
  subsidy1113(d);
  welcome1113(d);
  teaFix1114(d);
  musicScene1114(d);
  adj1115(d);
  warOff1116(d);
  restoreStockOperators1124(d);
  deductDemolish1127(d, hadPartV11);
  Tasks.migrateProgress(d);
  return d;
}

// 一次性补扣：11 月 27 日地标扩建与街区重划（PARCEL_VERSION=11）的拆迁补偿原先未从镇财政扣除，
// 这里按当天拆迁播报汇总一次性补扣金库（此后 compensateStreets 已直接记入财政支出，新升级不会重复扣）。
function deductDemolish1127(d, hadPartV11) {
  if (!d.gov || d.gov.demolishTreasury1127) return;
  const now = Date.now();
  if (!hadPartV11) {
    d.gov.demolishTreasury1127 = { at: now, skipped: true };
    return;
  }
  const ledgerRows = Array.isArray(d.gov.ledger) ? d.gov.ledger : [];
  const seen = new Set();
  const plots = [];
  let total = 0;
  for (const row of Array.isArray(d.townLog) ? d.townLog : []) {
    if (!row || typeof row.text !== 'string' || dateKey(row.at || now) !== '2026-11-27') continue;
    const m = row.text.match(/^(.+?) 的地产沿街拆迁（(\d+,\d+)），按估值补偿 (\d+) 金币$/);
    if (!m) continue;
    const xy = m[2], amt = Number(m[3]) || 0;
    if (!amt || seen.has(xy)) continue;
    if (ledgerRows.some((l) => l && l.kind === 'refund' && String(l.text || '').includes('沿街拆迁（' + xy + '）'))) continue;
    seen.add(xy);
    total += amt;
    plots.push({ owner: m[1], xy, amount: amt });
  }
  if (total > 0) {
    G2.ledger('refund', -total, '地标扩建与沿街拆迁补偿补扣（' + plots.length + ' 处）', d.gov);
    if (!Array.isArray(d.townLog)) d.townLog = [];
    d.townLog.unshift({ at: now, text: '镇财政结清本次地标扩建与沿街拆迁补偿 ' + plots.length + ' 处，共支出 ' + total + ' 金币' });
  }
  d.gov.demolishTreasury1127 = { at: now, count: plots.length, total, plots };
}

// V2 上市时按创办人命名，商号名称没有改名入口。旧版过户后，商号 ID 仍留在原资产上。
function restoreStockOperators1124(d) {
  if (!Array.isArray(d.stockCompanies)) return;
  const restored = d.gov.stockOperators1124 || [];
  const founders = new Map([['冬黎商号', 'm3'], ['马浩商号', 'm5']]);
  const fixes = [];
  for (const company of d.stockCompanies) {
    const to = founders.get(company.title);
    const original = to && d.users.find((u) => u.id === to);
    if (!original || !company.stock?.id || company.owner === to || restored.some((row) => row.id === company.stock.id)) continue;
    // 生产日志确认：冬黎商号仍由 m2 经营，旧版已无剩余发行单。
    const dongli = company.stock.id === 'co_mwt085785c8645' && to === 'm3';
    if (restored.length && !dongli) continue;
    const issuedBy = company.stock.orders?.find((order) => order.ipo)?.by;
    const issueEntry = (original.bookLog || []).some((entry) => entry.dir === 'in' && entry.cat === 'stock'
      && entry.at >= company.stock.listedAt && entry.note?.startsWith(company.title + ' · 发行 '));
    const confirmedRecovery = dongli && company.owner === 'm2' && !issuedBy;
    if (issuedBy ? issuedBy !== to : !issueEntry && !confirmedRecovery) {
      console.log('[stock-operators-1124] founder not confirmed:', company.stock.id, to, 'owner:', company.owner, 'issuer:', issuedBy || 'none');
      continue;
    }
    const assets = d.world.plots.filter((p) => p?.stockCompany === company.stock.id);
    if (!assets.length || assets.some((p) => world.parcelCells(d.world, world.index(p.x, p.y))
      .some((i) => d.world.plots[i]?.owner !== company.owner))) {
      console.log('[stock-operators-1124] parcels not confirmed:', company.stock.id, assets.length);
      continue;
    }
    fixes.push({ company, assets, from: company.owner, to });
  }
  if (!fixes.length) return;
  if (!process.argv.includes('--dry-run')) {
    const backup = path.join(BACKUP_DIR, restored.length
      ? 'data-before-stock-operators-1124-dongli.json' : 'data-before-stock-operators-1124.json');
    try {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      if (!fs.existsSync(backup)) fs.copyFileSync(DATA_FILE, backup);
    } catch (e) {
      console.error('[stock-operators-1124] backup failed:', e.message);
      return;
    }
  }
  for (const { company, assets, to } of fixes) {
    for (const plot of assets) world.setParcelOwner(d.world, world.index(plot.x, plot.y), to);
    company.owner = to;
  }
  const applied = fixes.map(({ company, assets, from, to }) => ({ id: company.stock.id, from, to, plots: assets.length }));
  d.gov.stockOperators1124 = restored.concat(applied);
  console.log('[stock-operators-1124]', JSON.stringify(applied));
}

// 一次性：发一条置顶的新人欢迎公告（和管理员在「公告 → 发公告」发的一样，发布人记管理员）。只发一次（gov.welcome1113）
// 一次性：11 月 14 日炸金花「萝卜不够跟就扣光判弃牌」的 bug（已改成孤注一掷），那一局按新规则本该赢：
// 补 564 筐白萝卜（这局 -284 → 应得 +280），金库按当时行情出钱，邮局给本人寄一份说明；茶馆排行同步改正
function teaFix1114(d) {
  if (!d.gov || d.gov.teaFix1114 || !Array.isArray(d.users)) return;
  const UID = 'm5', N = 564, now = Date.now(), u = d.users.find((x) => x.id === UID);
  if (!u) { d.gov.teaFix1114 = { at: now, skipped: true }; return; }
  let unit = 12; try { unit = Econ.price('radish') || unit; } catch (e) {}
  const cost = Math.round(N * unit);
  u.bag = u.bag || {}; u.bag.radish = (u.bag.radish || 0) + N;
  if (u.cardDay && u.cardDay.d === '2026-11-14') u.cardDay.net = (u.cardDay.net || 0) + N;
  if (u.cardAll != null) u.cardAll += N;
  u.mail = u.mail || []; u.mail.push({ from: 'gov', item: 'radish', n: N, note: '茶馆炸金花规则修正补偿：萝卜不够跟时改为孤注一掷，你那局金花本该赢', at: now });
  u.mailUnread = (u.mailUnread || 0) + 1;
  try { G2.ledger('grant', -cost, '茶馆规则修正补偿 1 人 · 白萝卜 ' + N + ' 筐（按行情 ' + unit + '）', d.gov); }
  catch (e) { d.gov.treasury = Math.max(0, (d.gov.treasury || 0) - cost); }
  d.gov.teaFix1114 = { at: now, users: 1, radish: N, cost: cost };
}
// 一次性（管理员要求）：解封冬黎（m3）的作坊；金库余额调到 5 万。不发公告、不记流水
function adj1115(d) {
  if (!d.gov || d.gov.adj1115 || !d.world || !Array.isArray(d.world.plots)) return;
  let n = 0;
  d.world.plots.forEach((p) => { if (p && p.owner === 'm3' && p.shopType === 'workshop' && p.sealedUntil) { delete p.sealedUntil; n++; } });
  const before = d.gov.treasury || 0;
  if (before > 50000) d.gov.treasury = 50000;
  d.gov.adj1115 = { at: Date.now(), unseal: n, before: before };
}
// 一次性：商会战争先撤下（记录见 WAR.md）。报过名的：退报名费 1000 + 手上兵按募兵价 + 粮仓里的粮（按金币），然后清掉 db.war
function warOff1116(d) {
  if (!d.gov || d.gov.warOff1116) return;
  const W = d.war, COST = { spear: 20, cav: 40, arch: 25, siege: 80 }, out = [];
  if (W && W.players) {
    Object.keys(W.players).forEach((uid) => {
      const u = (d.users || []).find((x) => x.id === uid), P = W.players[uid]; if (!u) return;
      let n = { spear: 0, cav: 0, arch: 0, siege: 0 };
      const add = (o) => { Object.keys(n).forEach((k) => { n[k] += Math.round((o && o[k]) || 0); }); };
      add(P.camp); (P.train || []).forEach((x) => { if (n[x.k] != null) n[x.k] += x.n; });
      Object.values(W.towns || {}).forEach((t) => add((t.gar || {})[uid])); (W.marches || []).forEach((m) => { if (m.uid === uid) add(m.troops); });
      const g = 1000 + Object.keys(n).reduce((a, k) => a + n[k] * COST[k], 0) + Math.round(P.food || 0);
      u.gold = (u.gold || 0) + g;
      try { G2.book(u, 'in', 'refund', g, '商会战争暂停，退报名费、募兵费和军粮'); } catch (e) {}
      out.push({ uid, g });
    });
  }
  delete d.war;
  d.gov.warOff1116 = { at: Date.now(), refunds: out };
}
// 一次性：已传的背景音乐按曲风重新分类（伤感 3、夜晚 2、晴天 1、热闹 1）
function musicScene1114(d) {
  if (!d.gov || d.gov.musicScene1114 || !Array.isArray(d.music)) return;
  const M = { 'u-dd05c19c94c6d342': 'sad', 'u-2ef7c46d0ed6447e': 'sad', 'u-f93ad950d1877a32': 'sad', 'u-fa022c373e352047': 'night', 'u-7c1c48e89e3b2377': 'night', 'u-b08f8d5a3e852285': 'calm', 'u-d6ed63d6a2c4804c': 'lively' };
  let n = 0;
  d.music.forEach((t) => { if (M[t.id] && t.scene !== M[t.id]) { t.scene = M[t.id]; n++; } });
  d.gov.musicScene1114 = { at: Date.now(), changed: n };
}
function welcome1113(d) {
  if (!d.gov || d.gov.welcome1113 || !Array.isArray(d.users)) return;
  if (!Array.isArray(d.notices)) d.notices = [];
  const admin = d.users.find((u) => u.isAdmin && u.claimed);
  const body = '一座建在丹江边的老镇子，种地、开店、做买卖，和街坊一起把小镇过热闹。\n\n你有 10000 金币起步：\n① 买一块地，种下第一茬菜\n② 熟了收进仓库，出口或卖给街坊\n③ 攒钱盖铺子、雇伙计，慢慢做大';
  d.notices.unshift({ id: uid('n_'), title: '欢迎来到古镇', body: body, at: Date.now(), by: admin ? admin.id : null, pinned: true });
  d.gov.welcome1113 = Date.now();
}

// 一次性补贴（2026-11-13，金库出，不印新钱、不推高物价）：新人开局资金改成 10000，老用户每人补 9000 拉到同一起跑线；
// 种过地的再补 1000。「种过地」= 现在有地、仓库里有作物，或者近两天账本里有买种子 / 出口 / 收获。只跑一次（gov.subsidy1113）
function subsidy1113(d) {
  if (!d.gov || d.gov.subsidy1113 || !Array.isArray(d.users)) return;
  const BASE = 9000, FARM = 1000, now = Date.now();
  const plots = (d.world && Array.isArray(d.world.plots)) ? d.world.plots : [];
  const owners = new Set(plots.filter((p) => p && p.owner).map((p) => p.owner));
  const farmed = (u) => owners.has(u.id)
    || Object.keys(u.bag || {}).some((k) => CROPS[k] && u.bag[k] > 0)
    || [u.book, u.bookPrev].some((bk) => bk && ['seed', 'harvest'].some((c) => ((bk.out || {})[c] || (bk.in || {})[c])) || (bk && (bk.in || {}).station));
  let n = 0, m = 0, total = 0;
  d.users.forEach((u) => {
    if (!u.claimed) return;
    let give = BASE; n++;
    u.gold = (u.gold || 0) + BASE;
    try { G2.book(u, 'in', 'grant', BASE, '开局资金补齐到 10000'); } catch (e) {}
    if (farmed(u)) {
      u.gold += FARM; give += FARM; m++;
      try { G2.book(u, 'in', 'grant', FARM, '种地补贴'); } catch (e) {}
    }
    total += give;
  });
  try { G2.ledger('grant', -total, '开局资金补齐 ' + n + ' 人 × ' + BASE + '，种地补贴 ' + m + ' 人 × ' + FARM, d.gov); }
  catch (e) { d.gov.treasury = Math.max(0, (d.gov.treasury || 0) - total); }
  d.gov.subsidy1113 = { at: now, users: n, farmers: m, total: total };
  if (!Array.isArray(d.townLog)) d.townLog = [];
  if (total) d.townLog.unshift({ at: now, text: '新人开局资金改成 10000：老街坊 ' + n + ' 人每人补 ' + BASE + '，种过地的 ' + m + ' 人再补 ' + FARM + '，共 ' + total + ' 金币，金库出' });
}

// 一次性补偿：民宿早餐每次结算强扣 1 份、一段房钱不到 1 金币就丢掉（11/7 盖好到修复上线）。
// 估算：结算次数按王杨民宿 12.3 小时记了 695 笔房钱算（约 56 次/小时），每次多吃 1 份货架上第一样吃的，按行情折钱；房钱零头王杨按一成、单爷按全丢算；往上取整
function refundInn1107(d) {
  if (!d.gov || d.gov.refundInn1107 || !Array.isArray(d.users)) return;
  const PAY = { m4: 2600, u_mw39brqhb1ebf6: 5200 }, per = {}; let total = 0;
  d.users.forEach((u) => {
    const n = PAY[u.id]; if (!n) return;
    u.gold = (u.gold || 0) + n;
    try { G2.book(u, 'in', 'refund', n, '补偿民宿早餐多扣和房钱零头'); } catch (e) {}
    per[u.id] = n; total += n;
  });
  d.gov.refundInn1107 = { at: Date.now(), total: total, per: per };
  if (!Array.isArray(d.townLog)) d.townLog = [];
  if (total) d.townLog.unshift({ at: Date.now(), text: '民宿早餐多扣、房钱零头丢失的问题修好了，' + Object.keys(per).length + ' 户民宿共补偿 ' + total + ' 金币（估算，偏宽）' });
}

// 一次性退款：铺子开支多扣（econ 每次结算向下取整、零头清零，2026-11-06 06:12 UTC 起到修复上线）
// 退 = 账上实扣 − 按规则应扣。11/6 那天的账在零点换天时会被冲掉，用修复前从线上快照算好的数（已封存的一整天）；
// 11/6 下午账本功能上线前那 5.7 小时没有记录，按同一天有记录那段的多扣速度估算。11/7 及之后按账本现算。
function refundUpkeep1107(d) {
  if (!d.gov || d.gov.refundUpkeep1107 || !Array.isArray(d.users) || !d.world || !Array.isArray(d.world.plots)) return;
  const DAY = 864e5, now = Date.now(), cpi = (d.econ && d.econ.cpi) || 1;
  const FIXED_1106 = { m1: [295, 416], m2: [181, 255], m3: [1414, 1996], m4: [1189, 1678], m5: [414, 584], m6: [302, 426], u_mw39brqhb1ebf6: [373, 526] };
  const dayStart = (dk) => Date.parse(dk + 'T00:00:00+08:00');
  const upkeepNow = (p) => { const U = Biz.useOf(p), B = Biz.bldOf(p); if (!U || U.res || !B) return 0; return Math.round((U.upkeep || 0) * Math.pow(p.size || 1, 0.85) * (B.up || 1) * cpi); };
  const per = {}; let total = 0;
  d.users.forEach((u) => {
    const mine = d.world.plots.filter((p) => p && p.owner === u.id && p.kind === 'shop');
    let over = 0;
    [u.book, u.bookPrev].forEach((bk) => {
      if (!bk || !bk.d || bk.d < '2026-11-07') return;   // 11/6 用固定数
      const act = ((bk.out || {}).upkeep) || 0, t0 = dayStart(bk.d), t1 = Math.min(now, t0 + DAY);
      let exp = 0;
      mine.forEach((p) => { const from = Math.max(t0, p.builtAt || 0); if (t1 > from) exp += upkeepNow(p) * (t1 - from) / DAY; });
      over += Math.max(0, Math.round(act - exp));
    });
    const f = FIXED_1106[u.id]; if (f) over += f[0] + f[1];
    if (over > 0) {
      u.gold = (u.gold || 0) + over;
      try { G2.book(u, 'in', 'refund', over, '退还多扣的铺子开支'); } catch (e) {}
      per[u.id] = over; total += over;
    }
  });
  d.gov.refundUpkeep1107 = { at: now, total: total, per: per };
  if (!Array.isArray(d.townLog)) d.townLog = [];
  if (total) d.townLog.unshift({ at: now, text: '铺子开支多扣的问题修好了，镇上 ' + Object.keys(per).length + ' 户共退还 ' + total + ' 金币（明细见各自账本「退还多扣开支」）' });
}

let db, newBetaDb = false;
try {
  db = migrate(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
} catch (e) {
  if (e.code !== 'ENOENT' || fs.existsSync(DATA_FILE)) throw e;
  // 全新的库也走一遍初始化（生成地图、金库等），否则空库下地图接口会报错
  db = migrate(blankDb());
  newBetaDb = WAR_V3_BETA;
}
// Cloudflare 上导入数据后热加载（Node 上用不到）：重新读 data.json，返回人数
// 后台时钟：没人上线也照常结算（伙计干活、收购到期、拘留到期、铺子卖货）。
// Cloudflare 上由 Durable Object 的定时唤醒每 5 分钟调一次；本机用 setInterval。
// 异常收入监测（防以后的新漏洞）：每次后台结算看一眼每个人的身家（金币 + 存款 + 仓库按行情折算），
// 比当天零点涨了超过 ALERT_GAIN 就记一条给管理员看（每人每天一条）。不拦、不扣，只提醒
const ALERT_GAIN = 50000;
function wealthOf(u) {
  let w = (u.gold || 0) + (u.bank || 0);
  Object.keys(u.bag || {}).forEach((k) => { const q = u.bag[k] || 0; if (q > 0) { let pr = 0; try { pr = Econ.price(k) || 0; } catch (e) {} w += q * pr; } });
  return Math.round(w);
}
function watchWealth(now) {
  const dk = dateKey(now);
  let ch = false;
  db.users.forEach((u) => {
    if (!u.claimed) return;
    const w = wealthOf(u);
    if (!u.wd || u.wd.d !== dk) { u.wd = { d: dk, w: w }; ch = true; return; }
    const gain = w - u.wd.w;
    if (gain > ALERT_GAIN && !u.wd.flag) {
      u.wd.flag = true; ch = true;
      db.alerts = db.alerts || [];
      // 今天进账最多的几项（账本里的分类），帮着看是从哪来的
      const inn = ((u.book || {}).in) || {}, top = Object.keys(inn).sort((a, b) => inn[b] - inn[a]).slice(0, 3).map((k) => k + ' ' + Math.round(inn[k]));
      db.alerts.unshift({ at: now, uid: u.id, d: dk, w0: u.wd.w, w: w, gain: gain, top: top, radish: (u.bag || {}).radish || 0 });
      if (db.alerts.length > 100) db.alerts.length = 100;
    }
  });
  return ch;
}
globalThis.__salonTick = function () {
  const now = Date.now();
  const before = econSig();
  let changed = G2.tick(now);
  if (WarV3?.tick(now)) changed = true;
  if (Econ.run(now, true)) changed = true;
  if (Lm.tick(now)) changed = true;
  if (Cards.tick(now)) changed = true;
  if (Fair.tick(now)) changed = true;   // 集市：游客逛摊、收市发奖
  if (watchWealth(now)) changed = true;   // 异常收入监测
  // 不上线的人也每小时结算一次：吃饭（断粮会饿死，饿死地全收归镇里）、存款利息。不靠别人上线顺带
  if (now - ((db.gov || {}).settleAllAt || 0) >= 3600000) {
    db.gov.settleAllAt = now; changed = true;
    (db.users || []).forEach(function (u) {
      if (!u || u.tourist || !u.claimed) return;
      try {
        const hr = world.settleHunger(db, u, now, CROPS, hungerDeps);
        if (hr && hr.starved) G2.onReset(u);
        G2.bankInterest(u, now);
      } catch (e) { console.error('[settleAll]', u.id, e); }
    });
  }   // 牌桌：托管、开下一局、清空桌   // 庙会福签开签、NPC 交租
  (db.world.plots || []).forEach(function (p, i) {
    if (!p || !p.owner || p.kind !== 'shop') return;
    if (db.world.part && db.world.part[i] >= 0 && db.world.part[i] !== i) return;
    settleShop(p, now);
  });
  if (Stock.tick(now)) changed = true;
  if (G2.reclaimIdle(now)) changed = true;
  if (changed || econSig() !== before) { save(); return true; }
  return false;
};
// 市场随机事件：有 AI（Cloudflare Workers AI）就让它从候选里挑一个、写一句话；平台层调用，这里只出题、收答案
globalThis.__salonEventAsk = function () { return Econ.eventAsk(); };
globalThis.__salonEventSet = function (pick, text) { if (Econ.chooseEvent(pick, text, 'ai')) { save(); return true; } return false; };
if (WarV3) globalThis.__salonWarNpc = (choose) => WarV3.developNpc(choose);
globalThis.__salonShopReviewTick = (askAi) => Biz.tickReviews(askAi);
if (!process.env.CF_DEPLOY && !process.argv.includes('--dry-run')) setInterval(function () {
  try { globalThis.__salonTick(); } catch (e) { console.error('[tick]', e); }
  WarV3?.developNpc().catch((e) => console.error('[war-npc]', e.message));
  Biz.tickReviews().catch((e) => console.error('[shop-review]', e.message));
}, Number(process.env.TICK_MS) || 300000).unref();

globalThis.__salonReload = function () {
  db = migrate(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  persist();
  return { users: db.users.length, posts: db.posts.length };
};

let saveTimer = null;
function save() {
  // 数据变了：铺子客流的缓存作废（会馆、商会、定价都会影响客流）
  if (typeof Biz !== 'undefined') Biz.invalidate();
  if (typeof Econ !== 'undefined') Econ.invalidate();
  world.invalidate();
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    persist();
  }, 30);
}
function persist() {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('save failed', e.message);
    return false;
  }
  maybeSnapshot();
  return true;
}
function flush() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  return persist();
}

/* ---------------- HTTP 工具 ---------------- */
// 统一出口：超过 1KB 且客户端支持就 gzip，顺带补齐安全头
function send(res, code, buf, headers) {
  const h = Object.assign({}, headers);
  const ct = String(h['Content-Type'] || '');
  const compressible = /^text\/|json|javascript|svg/.test(ct);
  if (res._ae && compressible && buf.length > 1024) {
    try {
      buf = zlib.gzipSync(buf, { level: 6 });
      h['Content-Encoding'] = 'gzip';
      h.Vary = 'Accept-Encoding';
    } catch (e) {}
  }
  h['Content-Length'] = buf.length;
  res.writeHead(code, h);
  res.end(buf);
}

/* ---------------- 小镇差量下发 ----------------
 * 地图数据整份 1.6MB（压缩后 ~130KB），每 10 秒轮询、每次操作都发一次。改成：
 * 每次下发记下每块地、每个字段的指纹和版本号；浏览器下次带上它手里那份的版本号（x-town-base），
 * 服务器认得这份（同一个人、最近 64 份以内）就只发变了的地块和字段，浏览器拼回完整数据再渲染；认不得就照旧发完整的。
 * 关掉：环境变量 TOWN_DELTA=0。测试：TOWN_DELTA_DEBUG=1 时差量里附带完整数据，用来逐份比对 */
const TD = { on: process.env.TOWN_DELTA !== '0', debug: process.env.TOWN_DELTA_DEBUG === '1', boot: crypto.randomBytes(3).toString('hex'), seq: 0, snaps: new Map(), byUser: new Map() };
function markTown(o) { Object.defineProperty(o, '__town', { value: true, enumerable: false }); return o; }
// 53 位字符串指纹（cyrb53），碰撞概率可以忽略
function tdHash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
// 常变的数字（每次结算都会动）：只变了这些时，只发这些字段，不发整块地
const TD_VOL = ['pending', 'value', 'sales', 'trade', 'shelfN', 'salesAll', 'open', 'today', 'shelf', 'buy', 'hist', 'demand'];
const TD_VOLSET = new Set(TD_VOL);
function townEncode(town, uid, base) {
  if (!TD.on || !Array.isArray(town.plots)) return town;
  // 指纹：ph 每块地一份（不含常变字段）；常变字段只有铺子这类地才有，按行紧凑存（row[i] = 第几行，-1 没有）
  const n = town.plots.length, NV = TD_VOL.length, ph = new Float64Array(n), row = new Int32Array(n).fill(-1), kh = {};
  let rows = 0; const tmp = [];
  for (let i = 0; i < n; i++) {
    const v = town.plots[i];
    if (!v || typeof v !== 'object') { ph[i] = tdHash(JSON.stringify(v) || 'u'); continue; }
    // 庄稼的 left / ready 每次都随时间变，但完全由 readyAt 和这份数据的 now 算出来：比较时不算它俩，浏览器自己补
    const st = {}; let hasVol = false;
    for (const k in v) { if (k === 'left' || k === 'ready') continue; if (TD_VOLSET.has(k)) hasVol = true; else st[k] = v[k]; }
    ph[i] = tdHash(JSON.stringify(st));
    if (hasVol) {
      row[i] = rows++;
      for (let j = 0; j < NV; j++) { const k = TD_VOL[j]; tmp.push(k in v ? tdHash(JSON.stringify(v[k]) || 'u') : 0); }
    }
  }
  const pf = Float64Array.from(tmp);
  Object.keys(town).forEach(function (k) { if (k === 'plots') return; const s = JSON.stringify(town[k]); if (s !== undefined) kh[k] = tdHash(s); });
  const now = Date.now(), ver = TD.boot + '.' + (++TD.seq);
  TD.snaps.set(ver, { uid: uid, at: now, ph: ph, row: row, pf: pf, kh: kh });
  // 每人留最近 3 份（多开页面、并发请求够用）；超过 15 分钟的、总数超过 900 份的从最旧的清
  const mine = TD.byUser.get(uid) || []; mine.push(ver);
  while (mine.length > 3) TD.snaps.delete(mine.shift());
  TD.byUser.set(uid, mine);
  for (const [v, sn] of TD.snaps) {
    if (TD.snaps.size <= 900 && now - sn.at <= 15 * 60000) break;
    TD.snaps.delete(v);
    const l = TD.byUser.get(sn.uid); if (l) { const x = l.indexOf(v); if (x > -1) l.splice(x, 1); if (!l.length) TD.byUser.delete(sn.uid); }
  }
  const b = base ? TD.snaps.get(base) : null;
  if (!b || b.uid !== uid || b.ph.length !== n) return Object.assign({ __ver: ver }, town);
  // [i, 整块地]；或 [i, 变了的常变字段, 1, 删掉的常变字段]
  const p = [];
  for (let i = 0; i < n; i++) {
    const v = town.plots[i];
    if (ph[i] !== b.ph[i]) { p.push([i, v === undefined ? null : v]); continue; }
    const r1 = row[i], r0 = b.row[i];
    if (r1 < 0 && r0 < 0) continue;
    let set = null, del = null;
    for (let j = 0; j < NV; j++) {
      const h1 = r1 < 0 ? 0 : pf[r1 * NV + j], h0 = r0 < 0 ? 0 : b.pf[r0 * NV + j];
      if (h1 === h0) continue;
      const k = TD_VOL[j];
      if (h1 === 0) (del = del || []).push(k); else (set = set || {})[k] = v[k];
    }
    if (set || del) p.push(del ? [i, set || {}, 1, del] : [i, set, 1]);
  }
  const k = {}, d = [];
  Object.keys(kh).forEach(function (key) { if (kh[key] !== b.kh[key]) k[key] = town[key]; });
  Object.keys(b.kh).forEach(function (key) { if (!(key in kh)) d.push(key); });
  const out = { __delta: 1, base: base, ver: ver, n: n, p: p, k: k, d: d };
  if (TD.debug) out.full = town;
  return out;
}

/* ---------------- 操作防重复（自动重试用） ----------------
 * 手机网络一抖，操作请求可能「服务器已经做完，但回复没送到」。浏览器会带着同一个请求号（x-req-id）自动重发：
 * 同一个人、同一个请求号，2 分钟内只真正执行一次，重发的直接拿第一次的结果，不会扣两次钱、种两遍地。
 * 第一次还在处理中（很少见）就回 409 + retry，浏览器稍等再问 */
const IDEM = new Map(), IDEM_TTL = 2 * 60000, IDEM_MAX = 400, IDEM_BODY = 400000;
function idemBegin(req, res, me) {
  const rid = String(req.headers['x-req-id'] || '');
  if (!me || !/^[a-z0-9]{8,32}$/.test(rid)) return false;
  const key = me.id + '|' + rid, now = Date.now(), hit = IDEM.get(key);
  if (hit && now - hit.at < IDEM_TTL) {
    if (hit.pending) { json(res, 409, { error: '上一次操作还在处理', retry: 1 }); return true; }
    if (hit.body == null) { json(res, hit.code, hit.code < 400 ? { ok: true, replay: 1 } : { error: '操作没成功' }); return true; }
    send(res, hit.code, Buffer.from(hit.body), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Replay': '1' });
    return true;
  }
  IDEM.set(key, { pending: true, at: now });
  res._idem = key;
  // 清旧的：按插入顺序，过期或超量就删
  for (const [k, v] of IDEM) { if (IDEM.size <= IDEM_MAX && now - v.at <= IDEM_TTL) break; IDEM.delete(k); }
  return false;
}
function idemEnd(res, code, body) {
  const key = res._idem; if (!key) return;
  res._idem = null;
  // 限流、服务器出错、维护：没执行，下次重发要真做，不记
  if (code === 429 || code >= 500) { IDEM.delete(key); return; }
  IDEM.set(key, { at: Date.now(), code: code, body: body.length <= IDEM_BODY ? body : null });
}

/* 小镇地块瘦身（浏览器请求头带 X-Town-Pack: 1 才做；没刷新的旧页面照旧拿完整的）：
 *   只有地形、没主人的格子（山、江、路、桥）发成字符串 "mountain" / "road|泰安街"；
 *   其他格子去掉能从格子编号推出来的字段：x、y，空的 owner / kind，锚格编号 pid、左上角 ax / ay，1×1 的尺寸，空地的空 front、shopRate 1。
 *   浏览器 unpackCell 按同一套规则补回来（index.html），渲染代码拿到的还是原样。 */
function packCell(v, i, w) {
  if (!v || typeof v !== 'object') return v;
  const x = i % w, y = (i - x) / w;
  if (v.x !== x || v.y !== y) return v;
  let n = 0, plain = v.owner == null && v.kind == null && typeof v.terrain === 'string' && v.terrain.indexOf('|') < 0;
  for (const k in v) { n++; if (k !== 'x' && k !== 'y' && k !== 'terrain' && k !== 'owner' && k !== 'kind' && !(k === 'road' && typeof v.road === 'string')) plain = false; }
  if (plain) return v.road != null ? v.terrain + '|' + v.road : v.terrain;
  const o = {};
  for (const k in v) {
    const val = v[k];
    if (k === 'x' || k === 'y') continue;
    if ((k === 'owner' || k === 'kind') && val == null) continue;
    if ('anchor' in v) {
      if (k === 'pid' && val === i) continue;
      if ((k === 'ax' || k === 'ay') && v.ax === x && v.ay === y) continue;
      if ((k === 'pw' || k === 'ph' || k === 'n') && v.pw === 1 && v.ph === 1 && v.n === 1) continue;
      if (v.owner == null && ((k === 'front' && val === '') || (k === 'shopRate' && val === 1))) continue;
    }
    o[k] = val;
  }
  return n ? o : v;
}
function packTown(town) {
  if (!town || !Array.isArray(town.plots) || !town.cfg || !town.cfg.w) return town;
  const w = town.cfg.w, out = Object.assign({}, town);
  out.plots = town.plots.map(function (v, i) { return packCell(v, i, w); });
  out.packed = 1;
  if (town.__town) markTown(out);
  return out;
}

function json(res, code, obj) {
  // 地块瘦身在差量之前：差量比的、发的都是瘦身后的格子
  if (obj && res && res._tdPack) {
    if (obj.__town) obj = packTown(obj);
    else if (obj.town && obj.town.__town) obj = Object.assign({}, obj, { town: packTown(obj.town) });
  }
  // 登录用户的小镇数据：浏览器带了上一版的版本号，就只发变了的地块和字段（见 townEncode）
  if (obj && res && res._tdUid) {
    if (obj.__town) obj = townEncode(obj, res._tdUid, res._tdBase);
    else if (obj.town && obj.town.__town) obj = Object.assign({}, obj, { town: townEncode(obj.town, res._tdUid, res._tdBase) });
  }
  const body = JSON.stringify(obj);
  if (res && res._idem) idemEnd(res, code, body);
  send(res, code, Buffer.from(body), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
}

function readBody(req, cb) {
  let size = 0;
  const chunks = [];
  let done = false;
  req.on('data', (c) => {
    if (done) return;
    size += c.length;
    if (size > MAX_BODY) {
      done = true;
      cb(null, 'too large');
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on('end', () => {
    if (done) return;
    done = true;
    try {
      cb(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
    } catch (e) {
      cb(null, 'bad json');
    }
  });
}

function withBody(req, res, fn) {
  readBody(req, (body, err) => {
    if (!body) return json(res, 400, { error: err || 'bad request' });
    try {
      fn(body);
    } catch (e) {
      console.error(e);
      json(res, 500, { error: 'server error' });
    }
  });
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
    }
  });
  return out;
}

function tokenOf(req) {
  const c = parseCookies(req)[COOKIE];
  if (c) return c;
  const h = req.headers.authorization;
  if (h && h.indexOf('Bearer ') === 0) return h.slice(7);
  return null;
}

function currentUser(req) {
  const t = tokenOf(req);
  if (!t) return null;
  const i = t.indexOf('.');
  if (i < 0) return null;
  const payload = t.slice(0, i);
  const mac = t.slice(i + 1);
  const expect = crypto.createHmac('sha256', db.secret).update(payload).digest('base64url');
  if (mac.length !== expect.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  let p;
  try {
    p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch (e) {
    return null;
  }
  if (!p || !p.exp || p.exp < Date.now()) return null;
  const u = db.users.find((x) => x.id === p.u);
  return u && u.claimed ? u : null;
}

function setCookie(res, value, maxAge, req) {
  const parts = [
    COOKIE + '=' + encodeURIComponent(value),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + Math.floor(maxAge / 1000)
  ];
  // 走 https（含反代）时补 Secure，避免被某些 CDN/网关丢弃或降级
  if (req && reqIsHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clientIp(req) {
  if (process.env.CF_DEPLOY && req.headers['cf-connecting-ip']) return req.headers['cf-connecting-ip'];
  const f = req.headers['x-forwarded-for'];
  if (typeof f === 'string' && f) return f.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

/* ---------------- 视图 ---------------- */
// 是否处于禁言期
function isMuted(u) {
  return !!(u && u.mutedUntil && u.mutedUntil > Date.now());
}

function muteText(u) {
  const mins = Math.max(0, Math.ceil(((u.mutedUntil || 0) - Date.now()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? (h + ' 小时 ' + m + ' 分') : (m + ' 分钟');
}

function pubUser(u) {
  return {
    id: u.id,
    name: u.name,
    username: u.username || '',
    bio: u.bio || '',
    avatar: u.avatar
      ? (String(u.avatar).indexOf('data:') === 0
        ? u.avatar
        : '/avatar/' + u.avatar + '?v=' + (u.avatarAt || 0))
      : null,
    cover: u.cover
      ? (String(u.cover).indexOf('data:') === 0
        ? u.cover
        : '/cover/' + u.cover + '?v=' + (u.coverAt || 0))
      : null,
    bg: u.bg,
    fg: u.fg,
    isAdmin: !!u.isAdmin,
    claimed: !!u.claimed,
    muted: isMuted(u),
    muteUntil: u.mutedUntil || 0,
    gold: u.gold || 0,
    createdAt: u.createdAt || 0
  };
}

function selfUser(u) {
  const p = pubUser(u);
  p.username = u.username || '';
  p.strike = u.strike || 0;
  p.muteCount = u.muteCount || 0;
  p.restoreVotes = (u.restoreVotes || []).slice();
  p.email = u.email || '';
  p.emailAt = u.emailAt || 0;
  return p;
}

// 当前连续打卡天数
function streakDays(userId) {
  const today = dateKey();
  let n = 0;
  let t = (db.checkins[today] || []).indexOf(userId) > -1 ? Date.now() : Date.now() - 86400000;
  for (let i = 0; i < 400; i++) {
    const k = dateKey(t);
    if ((db.checkins[k] || []).indexOf(userId) > -1) {
      n++;
      t -= 86400000;
    } else break;
  }
  return n;
}

// 帖子对外视图
// 一条帖子的图片列表：新结构用 images，老帖子回退到单个 image
function postImages(p) {
  const list = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
  if (list.length) return list;
  return p.image ? [p.image] : [];
}

// 删掉一条帖子名下的全部图片文件
function dropPostImages(post) {
  dropImage(UPLOAD_DIR, post.id);
  for (let i = 2; i <= 4; i++) dropImage(UPLOAD_DIR, post.id + '-' + i);
  // 视频和封面一起清掉
  if (post.video) fs.unlink(path.join(VIDEO_DIR, post.video), () => {});
  if (post.videoPoster) fs.unlink(path.join(VIDEO_DIR, post.videoPoster), () => {});
}

function pubPost(p) {
  const files = postImages(p);
  const urls = files.map((f) => (String(f).indexOf('data:') === 0 ? f : '/img/' + f));
  return {
    id: p.id,
    userId: p.userId,
    text: p.text,
    image: urls[0] || null,
    images: urls,
    video: p.video ? '/video/' + p.video : null,
    videoPoster: p.videoPoster ? '/video/' + p.videoPoster : null,
    videoDur: p.videoDur || 0,
    createdAt: p.createdAt,
    likes: (p.likes || []).slice(),
    votes: (p.votes || []).slice(),
    reactions: Object.assign({}, p.reactions || {}),
    comments: (p.comments || []).slice(-60)
  };
}

// 某个成员的主页数据：资料 + 统计 + 时间线 + 近 13 周活跃
function profilePayload(user, before, limit) {
  const uid = user.id;
  const posts = db.posts.filter((p) => p.userId === uid);
  let likesReceived = 0;
  posts.forEach((p) => { likesReceived += (p.likes || []).length; });

  let checkDays = 0;
  Object.keys(db.checkins).forEach((k) => {
    if ((db.checkins[k] || []).indexOf(uid) > -1) checkDays++;
  });

  let likesGiven = 0;
  db.posts.forEach((p) => {
    if ((p.likes || []).indexOf(uid) > -1) likesGiven++;
  });

  const active = [];
  const now = Date.now();
  for (let i = 90; i >= 0; i--) {
    const k = dateKey(now - i * 86400000);
    if ((db.checkins[k] || []).indexOf(uid) > -1) active.push(k);
  }

  const size = Math.min(40, Math.max(1, limit || 20));
  const sorted = posts.slice().sort((a, b) => b.createdAt - a.createdAt);
  const pool = before ? sorted.filter((p) => p.createdAt < before) : sorted;
  const page = pool.slice(0, size + 1);
  const hasMore = page.length > size;

  const u = pubUser(user);
  u.stats = {
    checkDays: checkDays,
    streak: streakDays(uid),
    posts: posts.length,
    likes: likesReceived,
    likesGiven: likesGiven,
    comments: posts.reduce((n, p) => n + (p.comments || []).length, 0)
  };
  return {
    user: u,
    posts: page.slice(0, size).map(pubPost),
    active: active,
    total: posts.length,
    hasMore: hasMore,
    strike: user.strike || 0,
    muteCount: user.muteCount || 0,
    mute: isMuted(user)
      ? {
        until: user.mutedUntil,
        left: user.mutedUntil - Date.now(),
        votes: (user.restoreVotes || []).slice(),
        need: VOTE_RESTORE
      }
      : null
  };
}

function statePayload(me) {
  const days = dayKeyList(45);
  const checkins = {};
  days.forEach((d) => { if (db.checkins[d]) checkins[d] = db.checkins[d]; });
  const sorted = db.posts.slice().sort((a, b) => b.createdAt - a.createdAt);
  const first = sorted.slice(0, 20);
  return {
    group: db.group,
    users: db.users.map(pubUser),
    checkins,
    posts: first.map(pubPost),
    hasMore: sorted.length > first.length,
    me: me ? selfUser(me) : null,
    setup: !db.users.some((u) => u.claimed),
    rules: { remove: VOTE_REMOVE, restore: VOTE_RESTORE, strike: STRIKE_MUTE },
    today: dateKey(),
    now: Date.now()
  };
}

/* ---------------- 金币 ---------------- */
// 每天的计数按自然日重置
function dayRoll(u) {
  const k = dateKey();
  if (!u.daily || u.daily.d !== k) {
    u.daily = { d: k, post: 0, comment: 0, checkin: 0, gold: 0 };
  }
  return u.daily;
}

// 经济数据的指纹：自动结算前后不一样，说明数据变了，要存盘（没变就不写，避免白写）
function econSig() {
  let s = '';
  db.users.forEach((u) => { s += u.id + ':' + (u.gold || 0) + ',' + (u.hunger || 0) + ',' + (u.deaths || 0) + ',' + (u.lastFedDay || '') + ',' + (u.bank || 0) + ',' + (u.bankDay || 0) + ',' + JSON.stringify(u.bag || {}) + ';'; });
  (db.world.plots || []).forEach((p) => { if (p && p.owner) s += p.x + '.' + p.y + ':' + p.owner + ',' + (p.pending || 0) + ',' + (p.lastSettle || 0) + ';'; });
  return s.length + ':' + crypto.createHash('md5').update(s).digest('hex');
}

// 小镇动态：最近发生的经济事件
function townNote(text) {
  if (!Array.isArray(db.townLog)) db.townLog = [];
  db.townLog.unshift({ at: Date.now(), text: String(text).slice(0, 120) });
  if (db.townLog.length > TOWN_LOG_MAX) db.townLog.length = TOWN_LOG_MAX;
}

// 记一种今天参与过的活动；第一次做满 3 / 5 / 7 种时发活跃奖（金库出）。返回发了多少
function activity(u, kind) {
  if (!u || u.tourist || !kind) return 0;
  const d = dayRoll(u); d.acts = d.acts || {};
  if (d.acts[kind]) return 0;
  d.acts[kind] = 1;
  const n = Object.keys(d.acts).length, hit = ACT.bonus.find((x) => x[0] === n);
  if (!hit) return 0;
  addGold(u, hit[1], '今日活跃：做了 ' + n + ' 种活动，+' + hit[1] + ' 金币');
  return hit[1];
}
// 活跃倍数：今天做过的不同活动（第一种不算）每种 +10%，连续打卡每天 +3%（最多 30 天），封顶 3 倍
function boost(u) {
  if (!u) return 1;
  const d = dayRoll(u), n = Object.keys(d.acts || {}).length, st = streakDays(u.id) || 0;
  return Math.min(ACT.cap, (1 + ACT.per * Math.min(ACT.perMax, Math.max(0, n - 1))) * (1 + ACT.streak * Math.min(ACT.streakMax, st)));
}
function addGold(u, n, text, category) {
  if (!u || !n) return 0;
  // 扣钱最多扣到 0；已经欠着的（管理员撤回交易留下的负数）不会被一笔进账清零，进账先还债
  const before = u.gold || 0;
  u.gold = Math.max(Math.min(0, before), before + n);
  const actual = u.gold - before;
  if (actual) G2.book(u, actual > 0 ? 'in' : 'out', category || (actual > 0 ? 'reward' : 'fine'), Math.abs(actual), text || '广场奖励');
  // 发给玩家的奖励从金库出（外销这类外面来的钱不算）
  if (actual > 0 && (!category || category === 'reward')) G2.ledger('reward', -actual, String(text || '广场奖励').slice(0, 60));
  const d = dayRoll(u);
  d.gold = (d.gold || 0) + n;
  if (text) townNote(text);
  return u.gold;
}

function goldLog(text) { townNote(text); }

// 剩余时间的中文写法（秒级也要准，不然刚种下就显示「1 分钟」很怪）
function waitText(ms) {
  if (ms <= 0) return '好了';
  const s = Math.ceil(ms / 1000);
  if (s < 60) return s + ' 秒';
  const m = Math.ceil(s / 60);
  if (m < 60) return m + ' 分钟';
  return Math.floor(m / 60) + ' 小时' + (m % 60 ? ' ' + (m % 60) + ' 分' : '');
}

/* ---------------- 小镇 ---------------- */
function settleShop(p, now) { Biz.settle(p, now); }

const hungerDeps = {
  get foods() { return Econ.ITEMS; },
  dateKey: (ts) => dateKey(ts),
  dayIndex: (k) => dayIndex(k),
  note: (t) => townNote(t),
  // 饿死重开：开局资金和新人一样，从金库出
  restartGold: GOLD_START,
  beforeReset: (u) => { Stock.onReset(u); Wanted.remove(u.id); },
  restartPay: (u, n) => { try { G2.ledger('grant', -n, '饿死重开的开局资金'); } catch (e) {} },
  starter: (u) => {
    const p = world.grantStarterPlot(db.world, u.id, Date.now());
    if (p) { u.gotStarter = true; u.freeUsed = true; }
    return p;
  }
};

// 一块保底荒地：没地的人才发，只发一次
// 开局不送地；这里只兜底：没地、身上加存款连最便宜的地（50）都买不起，才发一块救济荒地，免得卡死
function giveStarter(u, silent) {
  if (!u || u.gotStarter) return null;
  if (world.plotsOf(db.world, u.id).length) return null;
  if ((u.gold || 0) + (u.bank || 0) >= 50) return null;
  const p = world.grantStarterPlot(db.world, u.id, Date.now());
  u.gotStarter = true;
  // 保底地就是免费的那块：领了就不能再免费买（退掉再领也不行）
  if (p) u.freeUsed = true;
  if (p && !silent) townNote('有街坊领到一块救济荒地');
  return p;
}

// 结算自己：先结算口粮（可能饿死收回土地），再算商铺进账
function settleMe(me, now) {
  const hr = world.settleHunger(db, me, now, CROPS, hungerDeps);
  if (hr && hr.starved) G2.onReset(me);
  G2.bankInterest(me, now);
  giveStarter(me);   // 没地又买不起最便宜的地：发一块救济荒地
  const mine = world.plotsOf(db.world, me.id);
  mine.forEach(function (p) { settleShop(p, now); });
  return mine;
}

// 资产估值：现金 + 库存 + 地的投入
function townAsset(u) {
  let v = (u.gold || 0) + (u.bank || 0) + Wanted.locked(u.id);
  const bag = u.bag || {};
  Object.keys(bag).forEach(function (k) {
    if (Econ.ITEMS[k]) v += Econ.stationPrice(k) * Math.round(bag[k] || 0);
  });
  world.plotsOf(db.world, u.id).forEach(function (p) {
    if (p.stock || p.stockCompany) { v += Math.round(Biz.shelfValue(p) * 0.5); return; }
    v += Math.round((p.price || 0) * 0.6);
    if (p.kind === 'shop') {
      v += Math.round(Biz.buildValue(p) * 0.5) + Math.max(0, Math.floor(p.pending || 0));
    } else if (p.crop && CROPS[p.crop]) {
      v += Math.round(CROPS[p.crop].sell * (p.size || 1) * 0.5);
    }
  });
  for (const p of Biz.allShops()) {
    const held = p.stock ? Stock.shares(p, u.id) : 0;
    if (!held) continue;
    const bookValue = (p.price || 0) * 0.6 + (Biz.buildValue(p) - Biz.shelfValue(p)) * 0.5 + Math.max(0, p.pending || 0);
    v += Math.round(bookValue * held / 100);
  }
  for (const company of Stock.companies()) {
    const held = Stock.shares(company, u.id);
    if (!held) continue;
    const book = Stock.assetsOf(company).reduce((sum, p) => sum + (p.price || 0) * 0.6
      + (Biz.buildValue(p) - Biz.shelfValue(p)) * 0.5 + Math.max(0, p.pending || 0), 0);
    const val = Stock.valuation ? Stock.valuation(company) : book;
    v += val * held / Stock.total(company);
  }
  return Math.round(v);
}

// 排行榜里「每天大概赚多少」是估算，算一次要扫全部铺子：缓存 30 秒（金币、身家照常实时）
const rankDaily = { at: 0, m: new Map() };
// 整张榜要给每个人算身家（扫地块、估仓库），人多了很重：结果缓存 10 秒
const rankCache = { at: 0, list: null };
// 榜单：前 20 名；自己不在前 20 就把自己（带名次）接在最后
const RANK_TOP = 20;
function townRank(me) {
  const now = Date.now();
  if (!rankCache.list || now - rankCache.at >= 10000) { rankCache.at = now; rankCache.list = townRankRaw(now); }
  const all = rankCache.list, top = all.slice(0, RANK_TOP);
  if (!me) return top;
  const i = all.findIndex((r) => r.id === me.id);
  return i >= RANK_TOP ? top.concat([Object.assign({ no: i + 1 }, all[i])]) : top;
}
function townRankRaw(now) {
  if (now - rankDaily.at > 30000) { rankDaily.at = now; rankDaily.m = new Map(); }
  return db.users
    .map(function (u) {
      const mine = world.plotsOf(db.world, u.id);
      let daily = rankDaily.m.get(u.id);
      if (daily === undefined) {
        daily = 0;
        mine.forEach(function (p) {
          if (p.kind === 'shop') daily += Math.max(0, Biz.estDaily(p));
        });
        rankDaily.m.set(u.id, daily);
      }
      return {
        id: u.id, name: u.name, fg: u.fg,
        gold: u.gold || 0,
        asset: townAsset(u),
        plots: mine.length,
        daily: daily,
        hunger: Math.round(u.hunger == null ? 100 : u.hunger),
        deaths: u.deaths || 0,
        away: u.seenAt ? Math.floor((now - u.seenAt) / 86400000) : null   // 几天没来
      };
    })
    .sort(function (a, b) { return b.asset - a.asset; });
}

/* 版图分区（world.REGIONS）只分地图：服务器照旧发整张图的数据（整张图坐标），金币、仓库、我的地、集市、排行这些全镇通用；
 * 浏览器把当前区那一块切出来交给 3D 画（index.html 的 RegionView），点地图时再换回整张图坐标 */

// 小镇的固定配置（地图、作物、价格），登录和游客都一样
function townCfg() {
  return {
    crops: CROPS, shops: SHOPS, goods: G2.GOODS, recipes: G2.RECIPES, items: Object.assign({}, G2.OTHER, Econ.ITEMS),
    w: world.W, h: world.H,
    mapVersion: world.MAP_VERSION,
    landmarks: world.landmarkList(),
    places: world.PLACES,
    roads: world.ROADS,
    // 地图分区：浏览器只画当前区（整张图坐标的矩形 + 开场镜头），见 index.html RegionView
    regions: world.REGIONS.map(function (r) { return { id: r.id, name: r.name, x0: r.x0, y0: r.y0, w: r.w, h: r.h, home: r.home }; }),
    gold: GOLD_RATE, goldCap: GOLD_CAP,
    maxPlots: world.MAX_PLOTS,
    hungerMax: world.HUNGER_MAX,
    hungerMeal: world.HUNGER_MEAL,
    newbieDays: world.NEWBIE_DAYS,
    fee: MARKET_FEE, sellRate: SELL_TO_SHOP, settleCap: SHOP_SETTLE_CAP, bigField: BIG_FIELD
  };
}

/* 游客看小镇：地图、房子、庄稼、地名照常显示；谁家的地、金币、集市、排行、动态都不给 */
function guestWorldPayload() {
  const now = Date.now();
  const plots = db.world.plots.map(function (p) {
    const v = world.plotView(db, p, now, CROPS, SHOPS);
    if (v.owner && v.kind === 'shop') Biz.view(v, world.anchorAt(db.world, p.x, p.y), null);
    if (v.owner) {
      v.owner = '_';
      v.ownerName = '镇民';
      v.ownerFg = '#9a8f7d';
      delete v.pending;
      delete v.price;
    }
    delete v.boughtAt; delete v.builtAt; delete v.starter; delete v.plantedAt;
    return v;
  });
  return markTown(({
    ok: true, guest: true, gold: 0, bag: {}, plots: plots, mine: [],
    stats: { plots: 0, limit: world.MAX_PLOTS, daily: 0, pending: 0, growing: 0, food: 0, hunger: 100, deaths: 0, eatPerDay: world.HUNGER_NEED, starving: false },
    market: [], rank: [], log: [],
    // 游客：只给公告、金库余额和税率；收支明细里有人名，不给
    g2: { notices: (db.notices || []).filter((n) => n.title !== '执法公示' && n.title !== '财政拨款').slice(0, 20), treasury: (db.gov || {}).treasury || 0, tax: G2.TAX, ledger: [], estate: [], takeovers: [], jobs: [], chambers: [] },
    biz: { buildings: Biz.BUILDINGS, uses: Biz.USES, prices: Biz.PRICES, contracts: [], farmshops: [], offers: [] },
    econ: Econ.board(),
    cfg: townCfg(),
    weather: Weather.at(),
    now: now
  }));
}

let othersAt = 0;
function worldPayload(me) {
  const now = Date.now();
  if (me && !me.tourist) me.seenAt = now;   // 最近一次上线（排行里显示几天没来）
  const mine = settleMe(me, now);

  // 顺手结算其他人：榜单和地图上的状态才是当下真实的。人多时每个请求都扫一遍太重，全服 5 秒最多一次
  const settleAll = now - othersAt >= 5000;
  if (settleAll) othersAt = now;
  if (settleAll) (db.users || []).forEach(function (u) {
    if (u.id === me.id) return;
    const theirs = world.plotsOf(db.world, u.id);
    theirs.forEach(function (p) { settleShop(p, now); });
    const hr = world.settleHunger(db, u, now, CROPS, hungerDeps);
    if (hr && hr.starved) G2.onReset(u);
  });

  // 一块地只算一次（锚格）；同一块地的其他格复用锚格的结果，去掉货架、成交这些大字段（界面取地块时按锚格取）
  const W0 = world.W, part = db.world.part || [], full = new Array(db.world.plots.length);
  function viewAt(i) {
    if (full[i]) return full[i];
    const p = db.world.plots[i];
    const v = world.plotView(db, p, now, CROPS, SHOPS);
    if (v.owner) G2.plotExtra(v, world.anchorAt(db.world, p.x, p.y), me.id);
    full[i] = v;
    return v;
  }
  const plots = db.world.plots.map(function (p, i) {
    const a = part[i];
    if (a == null || a < 0 || a === i) return viewAt(i);
    const v = Object.assign({}, viewAt(a));
    HEAVY_CELL_KEYS.forEach(function (k) { delete v[k]; });
    v.x = p.x; v.y = p.y; v.anchor = false;
    return v;
  });
  // 家取最早落成的自住住宅；没有住宅时不显示家的标记。
  const homes = new Map();
  plots.forEach(function (v) {
    if (!v.owner || v.anchor === false || v.kind !== 'shop' || !Biz.USES[v.shop]?.res) return;
    const current = homes.get(v.owner);
    if (!current || (v.builtAt || 0) < (current.builtAt || 0)) homes.set(v.owner, v);
  });
  for (const home of homes.values()) home.home = true;
  // 前端用不到的字段不发（每块地都带，约占压缩后体积的五分之一）；builtAt 上面算住处还要用，所以放到最后删
  plots.forEach(function (v) { if (v) { delete v.boughtAt; delete v.builtAt; delete v.starter; delete v.plantedAt; } });

  let daily = 0;
  let pending = 0;
  let crops = 0;
  mine.forEach(function (p) {
    if (p.kind === 'shop') {
      daily += Biz.estDaily(p);
      pending += Math.max(0, Math.floor(p.pending || 0));
    } else if (p.crop) crops++;
  });

  let food = 0;
  Object.keys(me.bag || {}).forEach(function (k) {
    if (CROPS[k]) food += Math.round(me.bag[k] || 0);
  });

  const bag = Object.assign({}, me.bag || {});

  return markTown(({
    ok: true,
    gold: me.gold || 0,
    bag: bag,
    sysSold: (me.daily && me.daily.d === dateKey() && me.daily.sys) || 0,
    plots: plots,
    mine: mine.map(function (p) { return world.index(p.x, p.y); }),
    stats: {
      plots: mine.length,
      limit: world.MAX_PLOTS,
      daily: daily,
      pending: pending,
      growing: crops,
      food: food,
      hunger: Math.round(me.hunger == null ? 100 : me.hunger),
      deaths: me.deaths || 0,
      eatPerDay: world.HUNGER_NEED,
      starving: (me.hunger == null ? 100 : me.hunger) < 40
    },
    wanted: Wanted.payload(me),
    market: db.market.map(function (m) {
      const c = CROPS[m.crop] || G2.GOODS[m.crop] || {};
      const seller = db.users.find(function (u) { return u.id === m.sellerId; });
      return {
        id: m.id, crop: m.crop, name: G2.itemName(m.crop),
        qty: m.qty, price: m.price, sellerId: m.sellerId,
        seller: seller ? seller.name : '已注销',
        sellerFg: seller ? seller.fg : '#999',
        at: m.at, mine: m.sellerId === me.id,
        base: c.sell || 0
      };
    }),
    rank: townRank(me),
    log: db.townLog.slice(0, 40),
    g2: G2.payload(me),
    biz: Biz.payload(me),
    lm: Lm.payload(me), letters: me && !me.tourist ? Letters.count(me) : null, fair: Fair.info(), weather: Weather.at(),
    econ: Econ.board(),
    cfg: townCfg(),
    now: now
  }));
}

/* ---------------- 登录防爆破 ---------------- */
const fails = new Map();
const CLOG_RATE = new Map();   // 前端问题上报：每个 IP 每小时计数

/* ---------------- 认证 ---------------- */
/* ---------------- 邀请码 ----------------
 * 注册、认领老成员都要填邀请码（第一个账号除外）。码每 24 小时换一次，由数据里的密钥算出来，
 * 只有管理员在「邀请码」里能看到；管理员点「换一个」立刻作废旧码。刚换下来的上一个码再宽限 2 小时。
 */
const INVITE_MS = 24 * 3600 * 1000, INVITE_GRACE = 2 * 3600 * 1000;
const INVITE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // 去掉 0 O 1 I L，口头报也不会错
function inviteConf() {
  if (!db.invite || !db.invite.salt) {
    db.invite = { salt: crypto.randomBytes(12).toString('hex'), gen: 0, since: 0 };
    save();
  }
  return db.invite;
}
function inviteFor(gen, slot) {
  const h = crypto.createHmac('sha256', db.secret).update('invite:' + inviteConf().salt + ':' + gen + ':' + slot).digest();
  let out = '';
  for (let i = 0; i < 6; i++) out += INVITE_ABC[h[i] % INVITE_ABC.length];
  return out;
}
function inviteNow(now) {
  const c = inviteConf(), t = now || Date.now();
  const slot = Math.floor((t - (c.since || 0)) / INVITE_MS);
  return { code: inviteFor(c.gen, slot), expiresAt: (c.since || 0) + (slot + 1) * INVITE_MS, slot: slot };
}
function inviteOk(code) {
  code = String(code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (code.length !== 6) return false;
  const c = inviteConf(), now = Date.now(), cur = inviteNow(now);
  if (code === cur.code) return true;
  // 刚过期的上一个码：2 小时内还能用（发出去的人来不及注册）
  if (now - (cur.expiresAt - INVITE_MS) < INVITE_GRACE && code === inviteFor(c.gen, cur.slot - 1)) return true;
  return false;
}

function register(req, res, body) {
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  const claimId = body.claimId ? String(body.claimId) : null;

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return json(res, 400, { error: '用户名需 3-20 位字母、数字或下划线' });
  }
  if (password.length < 6) return json(res, 400, { error: '密码至少 6 位' });
  if (db.users.some((u) => u.username === username)) {
    return json(res, 409, { error: '这个用户名已被使用' });
  }

  let user = null;
  if (claimId) {
    user = db.users.find((u) => u.id === claimId);
    if (!user) return json(res, 404, { error: '成员不存在' });
    if (user.claimed) return json(res, 409, { error: '这个成员已经被认领了' });
  }

  const firstEver = !db.users.some((u) => u.claimed);
  if (!firstEver) {
    // 邀请码猜错太多次：和登录一样锁 5 分钟
    const ip = clientIp(req), rec = fails.get('inv:' + ip);
    if (rec && rec.until > Date.now()) return json(res, 429, { error: '尝试次数太多，5 分钟后再试' });
    if (!inviteOk(body.invite)) {
      const r = rec && rec.at > Date.now() - 600000 ? rec : { n: 0, at: Date.now(), until: 0 };
      r.n++; if (r.n >= 8) r.until = Date.now() + 300000;
      fails.set('inv:' + ip, r);
      return json(res, 403, { error: body.invite ? '邀请码不对，或者已经过期了' : '要填邀请码，找管理员要' });
    }
  }

  // 邮箱：邮件系统跑通以后必须验证；还没跑通时填了也照样核对，不填也能注册
  const email = Email.norm(body.email);
  if (Email.required() || email) {
    if (!email) return json(res, 400, { error: '要填邮箱，收验证码用' });
    if (!Email.valid(email)) return json(res, 400, { error: '邮箱格式不对' });
    if (Email.owner(email)) return json(res, 409, { error: '这个邮箱已经绑定了别的账号' });
    const ck = Email.check('reg', email, body.emailCode);
    if (ck.error) return json(res, 400, { error: ck.error });
  }

  if (!user) {
    const name = clean(body.name, 14);
    if (!name) return json(res, 400, { error: '昵称不能为空' });
    const c = pickColor(db.users.length);
    user = {
      id: uid('u_'),
      username: null,
      name,
      avatar: null,
      bg: c.bg,
      fg: c.fg,
      salt: null,
      passHash: null,
      isAdmin: false,
      claimed: false,
      gold: GOLD_START,     // 新成员的开局资金
      freeUsed: true,       // 不送地，第一块也照价买
      bag: {},
      plots: [],
      hunger: 100,
      deaths: 0,
      lastFedDay: dateKey(),
      createdAt: Date.now()
    };
    db.users.push(user);
  } else if (body.name) {
    const name = clean(body.name, 14);
    if (name) user.name = name;
  }

  const ph = makePass(password);
  user.username = username;
  user.salt = ph.salt;
  user.passHash = ph.passHash;
  user.claimed = true;
  if (firstEver) user.isAdmin = true;
  if (email) { user.email = email; user.emailAt = Date.now(); }

  save();
  setCookie(res, signToken(user.id), SESSION_MS, req);
  return json(res, 200, { ok: true, me: selfUser(user), state: statePayload(user) });
}

function login(req, res, body) {
  const ip = clientIp(req);
  const rec = fails.get(ip);
  if (rec && rec.until > Date.now()) {
    return json(res, 429, { error: '尝试次数太多，5 分钟后再试' });
  }

  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  const u = db.users.find((x) => x.username === username && x.claimed);

  if (!u || !checkPass(password, u)) {
    const r = fails.get(ip) || { n: 0, until: 0 };
    r.n += 1;
    if (r.n >= 6) {
      r.until = Date.now() + 5 * 60000;
      r.n = 0;
    }
    fails.set(ip, r);
    return json(res, 401, { error: '用户名或密码不对' });
  }

  fails.delete(ip);
  setCookie(res, signToken(u.id), SESSION_MS, req);
  return json(res, 200, { ok: true, me: selfUser(u), state: statePayload(u) });
}

function signToken(userId) {
  const payload = Buffer.from(
    JSON.stringify({ u: userId, exp: Date.now() + SESSION_MS })
  ).toString('base64url');
  const mac = crypto.createHmac('sha256', db.secret).update(payload).digest('base64url');
  return payload + '.' + mac;
}

/* ---------------- 业务接口 ---------------- */
// 限流：每人（游客按 IP）10 秒内最多 80 个请求、其中写操作最多 40 个；超了返回 429，不拖慢全镇
const RATE = new Map();
const RATE_N = Number(process.env.RATE_N) || 80, RATE_W = Number(process.env.RATE_W) || 40;
function rateKey(req, me) {
  if (me) return 'u:' + me.id;
  const h = req.headers || {};
  return 'ip:' + String(h['cf-connecting-ip'] || (h['x-forwarded-for'] || '').split(',')[0] || (req.socket && req.socket.remoteAddress) || '?').trim();
}
function rateLimited(req, me, write) {
  const now = Date.now(), k = rateKey(req, me);
  let r = RATE.get(k);
  if (!r || now - r.t > 10000) { r = { t: now, n: 0, w: 0 }; RATE.set(k, r); }
  r.n++; if (write) r.w++;
  if (RATE.size > 5000) { for (const [kk, v] of RATE) if (now - v.t > 10000) RATE.delete(kk); }
  return r.n > RATE_N || r.w > RATE_W;
}
// 游客看到的小镇人人一样：3 秒内共用一份，刷屏、爬虫都压不垮
let GUEST_CACHE = { at: 0, body: null };
function guestPayloadCached() {
  const now = Date.now();
  if (GUEST_CACHE.body && now - GUEST_CACHE.at < 3000) return GUEST_CACHE.body;
  GUEST_CACHE = { at: now, body: guestWorldPayload() };
  return GUEST_CACHE.body;
}
function api(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const localTestWar = p === '/api/war-v3' && WAR_V3_TEST_USER;
  if (localTestWar) {
    const host = req.headers.host || '';
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) || req.headers['sec-fetch-site'] === 'cross-site') {
      return json(res, 403, { error: '请从本机商会战争页面发起' });
    }
  }
  const me = localTestWar ? db.users.find((user) => user.id === WAR_V3_TEST_USER) : currentUser(req);
  res._tdPack = req.headers['x-town-pack'] === '1';
  if (me) { res._tdUid = me.id; res._tdBase = String(req.headers['x-town-base'] || '').slice(0, 40); }
  else {
    // 游客也走差量：浏览器每个标签页一个随机号，按它存底稿（总数有上限，见 townEncode）
    const gid = String(req.headers['x-town-gid'] || '');
    if (/^[a-z0-9]{8,24}$/.test(gid)) { res._tdUid = 'g:' + gid; res._tdBase = String(req.headers['x-town-base'] || '').slice(0, 40); }
  }
  // 自动重试的操作：同一个请求号只执行一次（见 idemBegin）；放在限流前，重发不算次数
  if (method !== 'GET' && method !== 'HEAD' && idemBegin(req, res, me)) return;
  if (p !== '/api/health' && rateLimited(req, me, method !== 'GET')) return json(res, 429, { error: '太快了，歇一下再点' });
  // 记一下今天来过（算活跃玩家，基础需求跟着涨）；一天只写一次
  if (me && !me.tourist) { const dk = dateKey(Date.now()); if (me.activeDay !== dk) { me.activeDay = dk; save(); } }

  /* --- 公开 --- */
  if (method === 'GET' && p === '/api/health') {
    return json(res, 200, { ok: true, users: db.users.length, posts: db.posts.length, ...(WAR_V3_BETA && { version: 'V3' }) });
  }
  if (WarV3 && p === '/api/war-v3') {
    if (method === 'GET') {
      const report = url.searchParams.get('report');
      if (report) {
        const out = WarV3.report(report);
        return json(res, out.status || 200, out);
      }
      const from = url.searchParams.get('from'), to = url.searchParams.get('to');
      if (from && to) return json(res, 200, WarV3.routes(me, from, to));
      return json(res, 200, { ...WarV3.state(me), weather: Weather.at() });
    }
    if (method !== 'POST') return json(res, 405, { error: '不支持的战争请求' });
    if (!me) return json(res, 401, { error: '请先在经济地图进入居民身份' });
    return withBody(req, res, (body) => {
      const out = WarV3.command(me, { ...body, requestId: req.headers['x-req-id'] });
      return json(res, out.status || 200, out);
    });
  }
  if ((WAR_V3_LOCAL && (p.startsWith('/api/pay/') || p === '/api/auth/email-code' || p === '/api/me/email-code')) ||
      (WAR_V3_ENABLED && p.startsWith('/api/admin/backup'))) {
    return json(res, 404, { error: '此服务暂未开放' });
  }
  // 背景音乐：管理员传上来的曲子（带场景标签），谁都能拿到列表；文件在 /music/ 下
  if (method === 'GET' && p === '/api/music') {
    return json(res, 200, { ok: true, tracks: (db.music || []).map((t) => ({ id: t.id, src: '/music/' + t.id + '.mp3', name: t.name, scene: t.scene })) });
  }
  // 本机（不在 Cloudflare 上）：管理员上传曲子存进 public/music；Cloudflare 上由 Worker 存 R2
  if (method === 'POST' && p === '/api/upload/music' && !process.env.CF_DEPLOY) {
    if (!me || !me.isAdmin) return json(res, 403, { error: '只有管理员能传背景音乐' });
    const chunks = []; let size = 0, over = false;
    req.on('data', (c) => { size += c.length; if (size > MUSIC_MAX) over = true; else chunks.push(c); });
    req.on('end', () => {
      if (over) return json(res, 413, { error: '曲子超过 15MB' });
      if (size < 2048) return json(res, 400, { error: '这个文件没有内容' });
      const id = 'u-' + crypto.randomBytes(8).toString('hex');
      fs.writeFileSync(path.join(PUBLIC_DIR, 'music', id + '.mp3'), Buffer.concat(chunks));
      musicAdd(id, url.searchParams.get('scene'), url.searchParams.get('name'), me.id);
      json(res, 200, { ok: true, id: id });
    });
    return;
  }
  if (method === 'GET' && p === '/api/setup') {
    return json(res, 200, {
      first: !db.users.some((u) => u.claimed),
      invite: db.users.some((u) => u.claimed),
      email: { on: Email.on(), required: Email.required() },
      claimable: db.users.filter((u) => !u.claimed).map((u) => ({ id: u.id, name: u.name })),
      me: me ? selfUser(me) : null,
      state: me ? statePayload(me) : null
    });
  }
  if (method === 'POST' && p === '/api/auth/register') {
    return withBody(req, res, (b) => register(req, res, b));
  }
  if (method === 'POST' && p === '/api/auth/login') {
    return withBody(req, res, (b) => login(req, res, b));
  }
  // 发验证码：注册（先核对邀请码，免得被人拿来乱发信）、找回密码
  if (method === 'POST' && p === '/api/auth/email-code') {
    return withBody(req, res, (b) => {
      const email = Email.norm(b.email), purpose = b.purpose === 'reset' ? 'reset' : 'reg';
      if (!Email.valid(email)) return json(res, 400, { error: '邮箱格式不对' });
      if (purpose === 'reg') {
        if (db.users.some((u) => u.claimed) && !inviteOk(b.invite)) return json(res, 403, { error: b.invite ? '邀请码不对，或者已经过期了' : '先填邀请码' });
        if (Email.owner(email)) return json(res, 409, { error: '这个邮箱已经绑定了别的账号，直接登录或找回密码' });
      } else if (!Email.owner(email)) {
        // 找回密码：不告诉别人这个邮箱有没有注册过
        return json(res, 200, { ok: true, msg: '如果这个邮箱绑定过账号，验证码已经发出' });
      }
      Email.send(purpose, email, { ip: clientIp(req) }).then((r) => {
        if (r.error) return json(res, r.status || 400, { error: r.error });
        json(res, 200, { ok: true, msg: purpose === 'reset' ? '如果这个邮箱绑定过账号，验证码已经发出' : '验证码已发到邮箱，10 分钟内有效' });
      }).catch(() => json(res, 500, { error: '验证邮件没发出去，稍后再试' }));
    });
  }
  // 找回密码：邮箱 + 验证码 + 新密码，改完直接登录
  if (method === 'POST' && p === '/api/auth/reset') {
    return withBody(req, res, (b) => {
      const email = Email.norm(b.email), pw = String(b.password || '');
      if (pw.length < 6) return json(res, 400, { error: '新密码至少 6 位' });
      const u = Email.owner(email);
      if (!u || !u.claimed) return json(res, 400, { error: '验证码不对' });
      const ck = Email.check('reset', email, b.code);
      if (ck.error) return json(res, 400, { error: ck.error });
      const ph = makePass(pw);
      u.salt = ph.salt; u.passHash = ph.passHash;
      fails.delete(clientIp(req));
      save();
      setCookie(res, signToken(u.id), SESSION_MS, req);
      return json(res, 200, { ok: true, me: selfUser(u), state: statePayload(u) });
    });
  }
  // 前端问题上报（游客也能报）：只存最近 300 条，每个 IP 每小时最多 30 条；只有管理员能看
  if (method === 'POST' && p === '/api/clientlog') {
    return withBody(req, res, (b) => {
      const ip = clientIp(req), hk = ip + ':' + Math.floor(Date.now() / 3600000), n = (CLOG_RATE.get(hk) || 0) + 1;
      if (CLOG_RATE.size > 5000) CLOG_RATE.clear();
      CLOG_RATE.set(hk, n);
      if (n > 30) return json(res, 200, { ok: true });
      if (!Array.isArray(db.clientLog)) db.clientLog = [];
      db.clientLog.unshift({ at: Date.now(), u: me ? me.id : null, k: String(b.k || '').slice(0, 20), m: String(b.m || '').slice(0, 300), s: String(b.s || '').slice(0, 200),
        v: String(b.v || '').slice(0, 20), view: String(b.view || '').slice(0, 20), ua: String(req.headers['user-agent'] || '').slice(0, 160) });
      if (db.clientLog.length > 300) db.clientLog.length = 300;
      save();
      return json(res, 200, { ok: true });
    });
  }
  if (method === 'POST' && p === '/api/auth/logout') {
    setCookie(res, '', 0, req);
    return json(res, 200, { ok: true });
  }

  // 小镇谁都能逛（只读）；打卡、广场和小镇里的所有操作都要登录
  if (method === 'GET' && p === '/api/town' && !me) {
    return json(res, 200, guestPayloadCached());
  }

  /* --- 以下全部需要登录 --- */
  if (!me) return json(res, 401, { error: '请先登录' });

  // 2.0：顺手结算到期的拘留、强制收购；拘留中不能生产；新玩法接口
  if (G2.tick(Date.now())) save();
  const blocked = G2.gate(me, p, method);
  if (blocked) return json(res, 403, { error: blocked });
  if (p === '/api/tasks' && (method === 'GET' || method === 'POST')) {
    if (me.tourist) return json(res, 403, { error: '请先登录' });
    const board = () => Tasks.list(me, dayRoll(me));
    if (method === 'GET') return json(res, 200, board());
    return withBody(req, res, body => {
      const tasks = board();
      const error = Tasks.claim(me, me.daily, tasks, body.id, body.day, (n, title) => addGold(me, n, title + ' · 任务奖励'));
      if (error) return json(res, 400, { error });
      save();
      if (!flush()) return json(res, 503, { error: '奖励保存中，请重试' });
      return json(res, 200, board());
    });
  }
  if (p.startsWith('/api/g2/')) return G2.route(req, res, p, method, me);
  if (p.startsWith('/api/pay/')) return Pay.route(req, res, p, method, me);
  if (p === '/api/lm/letters') return Letters.route(req, res, p, method, me);
  if (p === '/api/fair') return Fair.route(req, res, p, method, me);
  if (p.startsWith('/api/lm/')) return Lm.route(req, res, p, method, me);
  if (p === '/api/stock') return Stock.route(req, res, method, me);
  if (p === '/api/cards') return Cards.route(req, res, p, method, me);
  if (p.startsWith('/api/biz/')) return Biz.route(req, res, p, method, me);

  if (method === 'GET' && p === '/api/state') {
    const before = econSig();
    const out = statePayload(me);
    if (econSig() !== before) save();      // 自动结算改了数据就落盘
    return json(res, 200, out);
  }

  /* 看别人的主页（站内可见） */
  let mu = p.match(/^\/api\/users\/([^/]+)$/);
  if (mu && method === 'GET') {
    const u = db.users.find((x) => x.id === mu[1]);
    if (!u) return json(res, 404, { error: '成员不存在' });
    return json(res, 200, profilePayload(
      u,
      Number(url.searchParams.get('before')) || 0,
      Number(url.searchParams.get('limit')) || 20
    ));
  }

  /* 投票恢复：被禁言的人，其他人投满 4 票当场解禁 */
  mu = p.match(/^\/api\/users\/([^/]+)\/restore-vote$/);
  if (mu && method === 'POST') {
    const u = db.users.find((x) => x.id === mu[1]);
    if (!u) return json(res, 404, { error: '成员不存在' });
    if (u.id === me.id) return json(res, 400, { error: '不能给自己投票' });
    if (!isMuted(u)) return json(res, 400, { error: 'TA 现在没有被禁言' });

    u.restoreVotes = u.restoreVotes || [];
    const ri = u.restoreVotes.indexOf(me.id);
    if (ri > -1) u.restoreVotes.splice(ri, 1);
    else u.restoreVotes.push(me.id);

    let lifted = false;
    if (u.restoreVotes.length >= VOTE_RESTORE) {
      u.mutedUntil = 0;
      u.strike = 0;
      u.restoreVotes = [];
      lifted = true;
    }
    save();
    return json(res, 200, {
      ok: true,
      lifted: lifted,
      votes: (u.restoreVotes || []).slice(),
      need: VOTE_RESTORE,
      state: statePayload(me)
    });
  }

  /* 广场：翻更早的帖子 */
  if (method === 'GET' && p === '/api/posts') {
    const before = Number(url.searchParams.get('before')) || Date.now() + 1;
    const size = Math.min(40, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const pool = db.posts
      .filter((x) => x.createdAt < before)
      .sort((a, b) => b.createdAt - a.createdAt);
    const page = pool.slice(0, size + 1);
    return json(res, 200, {
      posts: page.slice(0, size).map(pubPost),
      hasMore: page.length > size
    });
  }

  /* 改自己的资料 */
  if (method === 'PATCH' && p === '/api/me') {
    return withBody(req, res, (body) => {
      if (body.name !== undefined) {
        const name = clean(body.name, 14);
        if (!name) return json(res, 400, { error: '名字不能为空' });
        me.name = name;
      }
      if (body.bio !== undefined) {
        me.bio = clean(body.bio, 90);
      }
      if (body.avatar !== undefined) {
        if (body.avatar === null) {
          dropAvatar(me.id);
          me.avatar = null;
          me.avatarAt = null;
        } else if (isImageData(body.avatar)) {
          const file = saveAvatar(me.id, body.avatar);
          if (!file) return json(res, 400, { error: '头像保存失败' });
          me.avatar = file;
          me.avatarAt = Date.now();
        } else return json(res, 400, { error: '头像格式不支持' });
      }
      if (body.cover !== undefined) {
        if (body.cover === null) {
          dropImage(COVER_DIR, me.id);
          me.cover = null;
          me.coverAt = null;
        } else if (isImageData(body.cover)) {
          const file = saveCover(me.id, body.cover);
          if (!file) return json(res, 400, { error: '封面保存失败' });
          me.cover = file;
          me.coverAt = Date.now();
        } else return json(res, 400, { error: '封面格式不支持' });
      }
      save();
      return json(res, 200, { ok: true, me: selfUser(me), state: statePayload(me) });
    });
  }

  /* 绑定 / 换邮箱：先发码到新邮箱，再填码确认。已经绑过的，换邮箱要输当前密码 */
  if (method === 'POST' && p === '/api/me/email-code') {
    return withBody(req, res, (b) => {
      const email = Email.norm(b.email);
      if (!Email.valid(email)) return json(res, 400, { error: '邮箱格式不对' });
      if (me.email === email) return json(res, 400, { error: '已经绑定的就是这个邮箱' });
      const o = Email.owner(email);
      if (o && o.id !== me.id) return json(res, 409, { error: '这个邮箱已经绑定了别的账号' });
      if (me.email && !checkPass(String(b.password || ''), me)) return json(res, 400, { error: '换邮箱要先输对当前密码' });
      Email.send('bind', email, { uid: me.id, ip: clientIp(req) }).then((r) => {
        if (r.error) return json(res, r.status || 400, { error: r.error });
        json(res, 200, { ok: true, msg: '验证码已发到 ' + email + '，10 分钟内有效' });
      }).catch(() => json(res, 500, { error: '验证邮件没发出去，稍后再试' }));
    });
  }
  if (method === 'POST' && p === '/api/me/email') {
    return withBody(req, res, (b) => {
      const email = Email.norm(b.email);
      if (!Email.valid(email)) return json(res, 400, { error: '邮箱格式不对' });
      const o = Email.owner(email);
      if (o && o.id !== me.id) return json(res, 409, { error: '这个邮箱已经绑定了别的账号' });
      const ck = Email.check('bind', email, b.code, me.id);
      if (ck.error) return json(res, 400, { error: ck.error });
      me.email = email; me.emailAt = Date.now();
      save();
      return json(res, 200, { ok: true, me: selfUser(me), state: statePayload(me) });
    });
  }

  /* 改自己的密码 */
  if (method === 'POST' && p === '/api/me/password') {
    return withBody(req, res, (body) => {
      if (!checkPass(String(body.oldPassword || ''), me)) {
        return json(res, 400, { error: '原密码不对' });
      }
      const np = String(body.newPassword || '');
      if (np.length < 6) return json(res, 400, { error: '新密码至少 6 位' });
      const ph = makePass(np);
      me.salt = ph.salt;
      me.passHash = ph.passHash;
      save();
      return json(res, 200, { ok: true });
    });
  }

  /* 打卡（只能给自己打） */
  if (method === 'POST' && p === '/api/checkin') {
    const today = dateKey();
    const list = db.checkins[today] || (db.checkins[today] = []);
    const i = list.indexOf(me.id);
    let checked;
    if (i > -1) { list.splice(i, 1); checked = false; }
    else { list.push(me.id); checked = true; }
    // 打卡是金币的主要来源：一天只发一次，连签越久给得越多
    let gain = 0;
    if (checked) {
      const d = dayRoll(me);
      if (!d.checkin) {
        d.checkin = 1;
        activity(me, 'checkin');
        gain = GOLD_RATE.checkin;
        const st = streakDays(me.id);
        if (st >= 30) gain += GOLD_RATE.checkinStreak30;
        else if (st >= 7) gain += GOLD_RATE.checkinStreak7;
        gain = Math.round(gain * boost(me));
        addGold(me, gain, me.name + ' 打卡，+' + gain + ' 金币');
      }
    }
    save();
    return json(res, 200, {
      ok: true, checked: checked, count: list.length, gain: gain, gold: me.gold || 0,
      state: statePayload(me)
    });
  }

  /* 视频上传：裸流直传，边收边写盘 */
  if (p === '/api/upload/video' && method === 'POST') {
    // Cloudflare 上没有 ffmpeg，先不收视频（图片、文字照常）
    if (process.env.NO_VIDEO) { req.resume(); return json(res, 400, { error: '暂时不支持发视频，发图片吧' }); }
    const id = 'v_' + crypto.randomBytes(8).toString('hex');
    const tmp = path.join(VIDEO_TMP, id);
    const len = Number(req.headers['content-length'] || 0);
    if (len && len > MAX_VIDEO) {
      return json(res, 413, { error: '视频超过 ' + Math.round(MAX_VIDEO / 1048576) + 'MB' });
    }
    return streamToFile(req, tmp, MAX_VIDEO, (size, err) => {
      if (err) return json(res, 400, { error: err });
      if (size < 2048) {
        fs.unlink(tmp, () => {});
        return json(res, 400, { error: '这个文件没有内容' });
      }
      videoJobs.set(id, { state: 'queued', at: Date.now(), by: me.id });
      videoQueue.push(id);
      pumpVideo();
      return json(res, 200, { ok: true, id: id });
    });
  }

  /* 转码进度 */
  if (method === 'GET' && /^\/api\/upload\/video\/[A-Za-z0-9_]+$/.test(p)) {
    const id = p.split('/').pop();
    const job = videoJobs.get(id);
    if (!job) return json(res, 404, { error: '视频不在了，请重新上传' });
    return json(res, 200, {
      id: id,
      state: job.state,
      error: job.error || null,
      url: job.name ? '/video/' + job.name : null,
      poster: job.poster ? '/video/' + job.poster : null,
      duration: job.duration || 0,
      size: job.size || 0
    });
  }

  /* 发帖 */
  if (method === 'POST' && p === '/api/posts') {
    if (isMuted(me)) {
      return json(res, 403, { error: '你正在禁言中（还剩 ' + muteText(me) + '），暂时不能发帖' });
    }
    return withBody(req, res, (body) => {
      const text = clean(body.text, 800);

      // 兼容两种传法：images 数组（最多 4 张）或老的单个 image
      let raws = [];
      if (Array.isArray(body.images)) raws = body.images.filter(Boolean);
      else if (typeof body.image === 'string' && body.image) raws = [body.image];
      if (raws.length > 4) return json(res, 400, { error: '一条帖子最多 4 张图' });
      for (const r of raws) {
        if (!isImageData(r)) return json(res, 400, { error: '图片格式不支持' });
      }


      // 视频：必须是刚才上传且已转码完成的成品
      let video = null;
      if (body.video && body.video.name) {
        const vn = String(body.video.name);
        const pn = String(body.video.poster || '');
        if (!/^v_[a-f0-9]{16}\.mp4$/.test(vn)) return json(res, 400, { error: '视频参数不对' });
        if (process.env.CF_DEPLOY) {
          // Cloudflare：文件在 R2，按上传记录核对是不是本人刚传的
          const job = videoJobs.get(vn.replace(/\.mp4$/, ''));
          if (!job || job.by !== me.id || job.state !== 'done') return json(res, 400, { error: '视频还没传好，稍等一下' });
          if (pn && pn !== job.poster) return json(res, 400, { error: '视频封面丢失，请重传' });
        } else {
          if (!fs.existsSync(path.join(VIDEO_DIR, vn))) return json(res, 400, { error: '视频还没处理好，稍等一下' });
          if (pn && !fs.existsSync(path.join(VIDEO_DIR, pn))) return json(res, 400, { error: '视频封面丢失，请重传' });
        }
        video = { name: vn, poster: pn || null, dur: Number(body.video.duration) || 0 };
      }
      if (!text && !raws.length && !video) return json(res, 400, { error: '写点什么吧' });

      const post = {
        id: uid('p_'),
        userId: me.id,
        text,
        image: null,
        images: [],
        video: video ? (videoJobs.delete(video.name.replace(/\.mp4$/, '')), video.name) : null,
        videoPoster: video ? video.poster : null,
        videoDur: video ? video.dur : 0,
        createdAt: Date.now(),
        likes: [],
        comments: []
      };
      if (raws.length) {
        for (let i = 0; i < raws.length; i++) {
          const key = i === 0 ? post.id : post.id + '-' + (i + 1);
          const file = writeImage(UPLOAD_DIR, key, raws[i]);
          if (!file) {
            postImages(post).forEach((_, j) => {
              dropImage(UPLOAD_DIR, j === 0 ? post.id : post.id + '-' + (j + 1));
            });
            return json(res, 400, { error: '图片保存失败，换一张小的试试' });
          }
          post.images.push(file);
        }
        post.image = post.images[0];
      }
      db.posts.push(post);
      // 发帖奖励，每天前几条有效，避免刷屏换钱
      const dd = dayRoll(me);
      let gain = 0;
      if (dd.post < GOLD_CAP.post) {
        dd.post++;
        activity(me, 'post');
        gain = Math.round(GOLD_RATE.post * boost(me));
        addGold(me, gain, me.name + ' 发帖，+' + gain + ' 金币');
      }
      save();
      return json(res, 200, { ok: true, post, gain: gain, gold: me.gold || 0, state: statePayload(me) });
    });
  }

  /* 删帖：本人或管理员 */
  let m = p.match(/^\/api\/posts\/([^/]+)$/);
  // 单条帖子：分享链接点进来时按 id 取
  if (m && method === 'GET') {
    const post = db.posts.find((x) => x.id === m[1]);
    if (!post) return json(res, 404, { error: '这条帖子不在了' });
    return json(res, 200, { post: pubPost(post) });
  }
  if (m && method === 'DELETE') {
    const i = db.posts.findIndex((x) => x.id === m[1]);
    if (i === -1) return json(res, 404, { error: '帖子不存在' });
    if (db.posts[i].userId !== me.id && !me.isAdmin) {
      return json(res, 403, { error: '只能删除自己的帖子' });
    }
    dropPostImages(db.posts[i]);
    db.posts.splice(i, 1);
    save();
    return json(res, 200, { ok: true, state: statePayload(me) });
  }

  /* 点赞 */
  m = p.match(/^\/api\/posts\/([^/]+)\/like$/);
  if (m && method === 'POST') {
    const post = db.posts.find((x) => x.id === m[1]);
    if (!post) return json(res, 404, { error: '帖子不存在' });
    post.likes = post.likes || [];
    post.likePaid = post.likePaid || [];
    const i = post.likes.indexOf(me.id);
    let authorGain = 0;
    if (i > -1) {
      post.likes.splice(i, 1);
    } else {
      post.likes.push(me.id);
      // 被赞的作者得金币；同一个人对同一帖只结算一次，反复取消再点刷不了
      if (post.userId !== me.id && post.likePaid.indexOf(me.id) === -1) {
        post.likePaid.push(me.id);
        const author = db.users.find((u) => u.id === post.userId);
        const ad2 = author ? dayRoll(author) : null;
        if (author && (ad2.likeGot || 0) < GOLD_CAP.likeGot) {
          ad2.likeGot = (ad2.likeGot || 0) + 1;
          authorGain = GOLD_RATE.likeGot;
          addGold(author, authorGain, me.name + ' 赞了 ' + author.name + ' 的帖子，+' + authorGain + ' 金币');
        }
      }
    }
    save();
    return json(res, 200, {
      ok: true, likes: post.likes, authorGain: authorGain, state: statePayload(me)
    });
  }

  /* 联名删帖：每人一票，够 4 票即删；作者被删满 5 条禁言 24 小时 */
  m = p.match(/^\/api\/posts\/([^/]+)\/vote$/);
  if (m && method === 'POST') {
    const post = db.posts.find((x) => x.id === m[1]);
    if (!post) return json(res, 404, { error: '帖子已经没了' });
    if (post.userId === me.id) return json(res, 400, { error: '不能给自己的帖子投票' });
    const author = db.users.find((x) => x.id === post.userId);
    // 管理员的帖子不接受联名（管理员本身就能直接删）
    if (author && author.isAdmin) return json(res, 403, { error: '管理员的帖子不参与投票' });

    post.votes = post.votes || [];
    const vi = post.votes.indexOf(me.id);
    if (vi > -1) post.votes.splice(vi, 1);
    else post.votes.push(me.id);

    if (post.votes.length < VOTE_REMOVE) {
      save();
      return json(res, 200, {
        ok: true, removed: false, votes: post.votes.slice(),
        need: VOTE_REMOVE, state: statePayload(me)
      });
    }

    // 票数够了：删帖 + 记账
    const idx = db.posts.findIndex((x) => x.id === post.id);
    if (idx > -1) {
      dropPostImages(db.posts[idx]);
      db.posts.splice(idx, 1);
    }
    let mutedNow = false;
    let fine = 0;
    if (author) {
      author.strike = (author.strike || 0) + 1;
      if (author.strike >= STRIKE_MUTE) {
        author.strike = 0;
        author.mutedUntil = Date.now() + MUTE_MS;
        author.restoreVotes = [];
        author.muteCount = (author.muteCount || 0) + 1;
        mutedNow = true;
        // 被街坊联名禁言要罚钱，罚到 0 为止
        fine = Math.max(0, Math.min(author.gold || 0, GOLD_RATE.muteFine));
        if (fine) { addGold(author, -fine, author.name + ' 被联名禁言 24 小时，罚款 ' + fine + ' 金币'); G2.ledger('fine', fine, author.name + ' 联名禁言罚款'); }
        else townNote(author.name + ' 被联名禁言 24 小时，身上没钱，罚款免了');
      }
    }
    save();
    return json(res, 200, {
      ok: true,
      removed: true,
      votes: [],
      author: author ? author.name : '',
      muted: mutedNow,
      fine: fine,
      mutedUntil: author ? author.mutedUntil : 0,
      state: statePayload(me)
    });
  }

  /* 表情回应：同一个人再点一次就取消 */
  m = p.match(/^\/api\/posts\/([^/]+)\/react$/);
  if (m && method === 'POST') {
    return withBody(req, res, (body) => {
      const post = db.posts.find((x) => x.id === m[1]);
      if (!post) return json(res, 404, { error: '帖子不存在' });
      const emoji = String(body.emoji || '');
      if (REACTIONS.indexOf(emoji) < 0) return json(res, 400, { error: '不支持的表情' });
      post.reactions = post.reactions || {};
      const arr = (post.reactions[emoji] || []).slice();
      const i = arr.indexOf(me.id);
      if (i > -1) arr.splice(i, 1);
      else arr.push(me.id);
      if (arr.length) post.reactions[emoji] = arr;
      else delete post.reactions[emoji];
      save();
      return json(res, 200, { ok: true, reactions: post.reactions });
    });
  }

  /* 评论 */
  m = p.match(/^\/api\/posts\/([^/]+)\/comments$/);
  if (m && method === 'POST') {
    if (isMuted(me)) {
      return json(res, 403, { error: '你正在禁言中（还剩 ' + muteText(me) + '），暂时不能评论' });
    }
    return withBody(req, res, (body) => {
      const post = db.posts.find((x) => x.id === m[1]);
      if (!post) return json(res, 404, { error: '帖子不存在' });
      const text = clean(body.text, 300);
      if (!text) return json(res, 400, { error: '评论不能为空' });
      const c = { id: uid('c_'), userId: me.id, text, createdAt: Date.now() };
      post.comments = post.comments || [];
      post.comments.push(c);
      // 评论奖励：自己得一份（有每日上限），被评论的作者也得一份
      const dd = dayRoll(me);
      let gain = 0;
      if (dd.comment < GOLD_CAP.comment) {
        dd.comment++;
        activity(me, 'comment'); gain = Math.round(GOLD_RATE.comment * boost(me));
        addGold(me, gain, null);
      }
      const author = db.users.find((u) => u.id === post.userId);
      if (author && author.id !== me.id) {
        post.commentPaid = Array.isArray(post.commentPaid) ? post.commentPaid : [];
        const ad = dayRoll(author);
        ad.commentGot = ad.commentGot || 0;
        if (post.commentPaid.indexOf(me.id) < 0 && post.commentPaid.length < 10 && ad.commentGot + GOLD_RATE.commentGot <= GOLD_CAP.commentGot) {
          post.commentPaid.push(me.id);
          ad.commentGot += GOLD_RATE.commentGot;
          addGold(author, GOLD_RATE.commentGot, me.name + ' 评论了 ' + author.name + ' 的帖子，+' + GOLD_RATE.commentGot + ' 金币');
        }
      }
      save();
      return json(res, 200, {
        ok: true, comment: c, gain: gain, gold: me.gold || 0, state: statePayload(me)
      });
    });
  }

  /* ---------------- 小镇 ---------------- */
  if (p === '/api/town' && method === 'GET') {
    const before = econSig();
    const out = worldPayload(me);
    if (econSig() !== before) save();      // 饿死、口粮、铺子进账、利息这些自动结算，改了就落盘
    return json(res, 200, out);
  }

  /* 给自己的地 / 房子起名，最多 8 个字；传空字符串就是去掉名字 */
  if (p === '/api/world/name' && method === 'POST') {
    return withBody(req, res, (body) => {
      const spot = world.anchorAt(db.world, Math.floor(Number(body.x)), Math.floor(Number(body.y)));
      if (!spot || spot.owner !== me.id) return json(res, 400, { error: '这块地不是你的' });
      if (spot.sealedUntil > Date.now()) return json(res, 400, { error: '这块地被查封了，' + Math.ceil((spot.sealedUntil - Date.now()) / 3600000) + ' 小时后解封' });
      const title = clean(body.name, 8);
      if (title) spot.title = title; else delete spot.title;
      save();
      return json(res, 200, { ok: true, msg: title ? '改名为「' + title + '」' : '名字去掉了', town: worldPayload(me) });
    });
  }

  /* 买地：x/y 是格子坐标，第一块免费 */
  if (p === '/api/world/buy' && method === 'POST') {
    return withBody(req, res, (body) => {
      const x = Math.floor(Number(body.x));
      const y = Math.floor(Number(body.y));
      const spot = world.anchorAt(db.world, x, y);
      if (!spot) return json(res, 400, { error: '这里没有地' });
      if (world.opened && !world.opened(x, y)) return json(res, 400, { error: '这片还没开放' });
      if (spot.owner) {
        const o = db.users.find((u) => u.id === spot.owner);
        return json(res, 400, { error: '这块地是' + (o ? o.name : '别人') + '的' });
      }
      if (!world.canBuy(x, y, db.world)) {
        const t = db.world.part?.[world.index(x, y)] === world.STREET_VERGE ? 'verge' : world.terrainAt(x, y);
        const why = { verge: '这是沿路公共空地，不卖', road: '这是路，不卖', water: '丹江里种不了地', bank: '河滩不能买', dock: '码头是公家的', landmark: '这是镇上的老建筑，不卖', far: '那是对岸，过不去' };
        return json(res, 400, { error: why[t] || '这里不能买' });
      }
      const mine = world.plotsOf(db.world, me.id);
      if (mine.length >= world.MAX_PLOTS) {
        return json(res, 400, { error: '最多 ' + world.MAX_PLOTS + ' 块地，先退一块再买' });
      }
      const ai = world.index(spot.x, spot.y);
      const n = world.parcelCells(db.world, ai).length;
      // 第一块地只有一格的才免费，大块照价；每个账号只免费一次
      const freeFirst = !me.freeUsed && mine.length === 0 && n === 1;
      const price = freeFirst ? 0 : world.parcelPrice(db.world, ai);
      if ((me.gold || 0) < price) {
        return json(res, 400, { error: '金币不够，还差 ' + (price - (me.gold || 0)) });
      }
      me.gold -= price; G2.book(me, 'out', 'land', price, '买地 ' + n + ' 格');
      if (price > 0) G2.ledger('land', price, me.name + ' 买系统土地');
      spot.landTreasury = price > 0;   // 只标记新交易，历史买地不补记
      if (freeFirst) me.freeUsed = true;
      world.setParcelOwner(db.world, ai, me.id);
      spot.size = n;
      spot.kind = 'farm';
      spot.crop = null;
      spot.plantedAt = 0;
      spot.readyAt = 0;
      spot.price = price;
      spot.boughtAt = Date.now();
      delete spot.reclaimAt;
      townNote(me.name + (freeFirst
        ? ' 领下了第一块地（免费）'
        : ' 花 ' + price + ' 金币买下' + (n > 1 ? '一块 ' + n + ' 格的大' : '一块') + '地'));
      save();
      return json(res, 200, {
        ok: true, msg: freeFirst ? '这块地归你了' : '买下了，花了 ' + price,
        town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  /* 种地 */
  if (p === '/api/world/plant' && method === 'POST') {
    return withBody(req, res, (body) => {
      const spot = world.anchorAt(db.world, Math.floor(Number(body.x)), Math.floor(Number(body.y)));
      if (!spot || spot.owner !== me.id) return json(res, 400, { error: '这块地不是你的' });
      if (spot.sealedUntil > Date.now()) return json(res, 400, { error: '这块地被查封了，' + Math.ceil((spot.sealedUntil - Date.now()) / 3600000) + ' 小时后解封' });
      if (spot.kind === 'shop') return json(res, 400, { error: '这里盖了房子，种不了' });
      if (spot.crop) return json(res, 400, { error: '地里还长着东西' });
      const c = CROPS[String(body.crop || '')];
      if (!c) return json(res, 400, { error: '没有这种作物' });
      const seed = Math.round(c.seed * (spot.size || 1) * Econ.cpi());
      if ((me.gold || 0) < seed) {
        return json(res, 400, { error: '买不起种子，还差 ' + (seed - (me.gold || 0)) });
      }
      me.gold -= seed; G2.book(me, 'out', 'seed', seed, '种' + c.name + ' ' + (spot.size || 1) + ' 格');
      delete spot.reclaimAt;
      spot.crop = String(body.crop);
      spot.plantedAt = Date.now();
      spot.readyAt = spot.plantedAt + c.grow;
      delete spot.fert; delete spot.order; delete spot.orderLeft; delete spot.orderGrowing;
      save();
      return json(res, 200, {
        ok: true, msg: '种下了' + c.name, town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  // 自己批量种：选好的空地一起种同一样（钱不够就种到够为止）
  if (p === '/api/world/plantMany' && method === 'POST') {
    return withBody(req, res, (body) => {
      const c = CROPS[String(body.crop || '')];
      if (!c || c.hidden) return json(res, 400, { error: '没有这种作物' });
      const now = Date.now(), seen = new Set();
      let n = 0, cells = 0, cost = 0, poor = 0, room = Biz.batchCap(me, 'farm'), over = 0;
      // 一次种一块不用伙计；一次种好几块要农工，每个农工一次管 8 块
      const want = (Array.isArray(body.plots) ? body.plots : []).length;
      if (want > 1 && !room) return json(res, 400, { error: '批量种要雇农工（每个管 8 块）；也可以一块块种' });
      if (want <= 1) room = 1;
      (Array.isArray(body.plots) ? body.plots : []).slice(0, 300).forEach((xy) => {
        const spot = world.anchorAt(db.world, Math.floor(Number(xy.x)), Math.floor(Number(xy.y)));
        if (!spot || seen.has(spot) || spot.owner !== me.id || spot.kind === 'shop' || spot.crop || spot.sealedUntil > now) return;
        seen.add(spot);
        if (room <= 0) { over++; return; }
        const seed = Math.round(c.seed * (spot.size || 1) * Econ.cpi());
        if ((me.gold || 0) < seed) { poor++; return; }
        me.gold -= seed; cost += seed; cells += spot.size || 1; n++; room--;
        const lk = me.luck && me.luck.d === dateKey(now) && me.luck.grow || 1;   // 城隍庙丰收签
        delete spot.reclaimAt;
        spot.crop = String(body.crop); spot.plantedAt = now; spot.readyAt = now + Math.round(c.grow * lk); delete spot.fert; delete spot.order; delete spot.orderLeft; delete spot.orderGrowing;
      });
      if (!n) return json(res, 400, { error: poor ? '买不起种子' : '没有能种的空地' });
      G2.book(me, 'out', 'seed', cost, '种' + c.name + ' ' + n + ' 块 ' + cells + ' 格');
      save();
      return json(res, 200, { ok: true, msg: '种下 ' + n + ' 块' + c.name + '，种子 ' + cost + (poor ? '（钱不够，' + poor + ' 块没种）' : '') + (over ? '（农工一次管不过来，' + over + ' 块没种）' : ''), town: worldPayload(me), state: statePayload(me) });
    });
  }

  /* 收菜 */
  // 一键收菜：所有熟了的地一起收（查封的跳过）
  if (p === '/api/world/harvestAll' && method === 'POST') {
    return withBody(req, res, () => {
      const now = Date.now(), got = {};
      let n = 0, stolen = 0, room = Biz.batchCap(me, 'farm');
      if (!room) return json(res, 400, { error: '一键收菜要雇农工（每个管 8 块）；也可以一块块点地收' });
      me.bag = me.bag || {};
      db.world.plots.forEach((spot, i) => {
        if (!spot || spot.owner !== me.id || !spot.crop || !CROPS[spot.crop] || now < spot.readyAt) return;
        if (db.world.part && db.world.part[i] >= 0 && db.world.part[i] !== i) return;
        if (spot.sealedUntil > now || room <= 0) return;
        room--;
        let g = spot.size || 1;
        if (g >= BIG_FIELD) g = Math.round(g * 1.25);
        stolen += spot.stolen || 0;
        g = Math.max(1, g - (spot.stolen || 0));
        me.bag[spot.crop] = (me.bag[spot.crop] || 0) + g;
        got[spot.crop] = (got[spot.crop] || 0) + g;
        delete spot.stolen; delete spot.stealers;
        spot.crop = null; spot.plantedAt = 0; spot.readyAt = 0; delete spot.fert;
        G2.finishFarmRound(spot);
        n++;
      });
      if (!n) return json(res, 400, { error: '没有熟了的地' });
      save();
      const txt = Object.keys(got).map((k) => got[k] + ' ' + G2.unitOf(k) + CROPS[k].name).join('、');
      return json(res, 200, { ok: true, msg: '收了 ' + n + ' 块地：' + txt + (stolen ? '（被街坊摘走 ' + stolen + '）' : ''), town: worldPayload(me), state: statePayload(me) });
    });
  }
  if (p === '/api/world/harvest' && method === 'POST') {
    return withBody(req, res, (body) => {
      const spot = world.anchorAt(db.world, Math.floor(Number(body.x)), Math.floor(Number(body.y)));
      if (!spot || spot.owner !== me.id) return json(res, 400, { error: '这块地不是你的' });
      if (spot.sealedUntil > Date.now()) return json(res, 400, { error: '这块地被查封了，' + Math.ceil((spot.sealedUntil - Date.now()) / 3600000) + ' 小时后解封' });
      if (!spot.crop || !CROPS[spot.crop]) return json(res, 400, { error: '这块地没有庄稼' });
      const c = CROPS[spot.crop], ck = spot.crop;
      if (Date.now() < spot.readyAt) {
        return json(res, 400, { error: '还没熟，再等 ' + waitText(spot.readyAt - Date.now()) });
      }
      me.bag = me.bag || {};
      let got = spot.size || 1;
      if (got >= BIG_FIELD) got = Math.round(got * 1.25);   // 大田多收 25%
      // 被街坊顺手摘走的扣掉
      got = Math.max(1, got - (spot.stolen || 0));
      me.bag[spot.crop] = (me.bag[spot.crop] || 0) + got;
      const seedMsg = spot.stolen ? '（被街坊摘走 ' + spot.stolen + ' ' + G2.unitOf(ck) + '）' : '';
      delete spot.stolen; delete spot.stealers;
      spot.crop = null;
      spot.plantedAt = 0;
      spot.readyAt = 0;
      delete spot.fert;
      G2.finishFarmRound(spot);
      save();
      return json(res, 200, {
        ok: true, msg: '收到 ' + got + ' ' + G2.unitOf(ck) + c.name + seedMsg, town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  /* 建房 */
  if (p === '/api/world/build' && method === 'POST') {
    return withBody(req, res, (body) => {
      const spot = world.anchorAt(db.world, Math.floor(Number(body.x)), Math.floor(Number(body.y)));
      if (!spot || spot.owner !== me.id) return json(res, 400, { error: '这块地不是你的' });
      if (spot.sealedUntil > Date.now()) return json(res, 400, { error: '这块地被查封了，' + Math.ceil((spot.sealedUntil - Date.now()) / 3600000) + ' 小时后解封' });
      if (spot.kind === 'shop') return json(res, 400, { error: '这里已经盖了房子' });
      if (spot.crop) return json(res, 400, { error: '先把地里的庄稼收了' });
      if (G2.openTakeover(spot)) return json(res, 400, { error: '正被收购，公示期间不能盖房' });
      if (!world.canBuild(spot.x, spot.y)) {
        return json(res, 400, { error: '这里不能盖房' });
      }
      const s = SHOPS[String(body.shop || '')];
      if (!s) return json(res, 400, { error: '没有这种房子' });
      const size = spot.size || 1;
      if (s.min && size < s.min) return json(res, 400, { error: s.name + '要 ' + s.min + ' 格的大块地' });
      const cost = Math.round(s.cost * size * Econ.cpi());
      if ((me.gold || 0) < cost) {
        return json(res, 400, { error: '金币不够，还差 ' + (cost - (me.gold || 0)) });
      }
      if (G2.openTakeover(spot)) return json(res, 400, { error: '正被收购，公示期间不能盖房' });
      me.gold -= cost; G2.book(me, 'out', 'build', cost);
      delete spot.reclaimAt;
      Tasks.milestone(me, 'build');
      spot.kind = 'shop';
      spot.shopType = String(body.shop);
      spot.bld = s.bld;
      spot.shelf = {};
      spot.price2 = 2;
      spot.builtAt = Date.now();
      spot.lastSettle = Date.now();
      spot.pending = 0;
      Biz.invalidate();
      townNote(me.name + ' 的' + s.name + '落成了');
      save();
      return json(res, 200, {
        ok: true, msg: s.name + '落成了', town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  /* 收租/收账 */
  if (p === '/api/world/collect' && method === 'POST') {
    return withBody(req, res, (body) => {
      const spot = world.anchorAt(db.world, Math.floor(Number(body.x)), Math.floor(Number(body.y)));
      if (!spot || spot.owner !== me.id) return json(res, 400, { error: '这块地不是你的' });
      if (spot.sealedUntil > Date.now()) return json(res, 400, { error: '这块地被查封了，' + Math.ceil((spot.sealedUntil - Date.now()) / 3600000) + ' 小时后解封' });
      if (spot.kind !== 'shop') return json(res, 400, { error: '这里没有铺子' });
      const receipt = {}, net = Biz.collect(me, spot, null, receipt);
      if (!net && !((spot.stock || spot.stockCompany) && receipt.collected)) return json(res, 400, { error: '还没进账' });
      const nm = spot.title || (SHOPS[spot.shopType] || {}).name || '铺子';
      townNote(me.name + ' 的' + nm + '进账 +' + net);
      save();
      return json(res, 200, {
        ok: true, msg: (spot.stock || spot.stockCompany) ? '已收账并分红，个人进账 ' + net : '进账 ' + net + '（已扣税）', gain: net,
        town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  /* 拆房 / 退地 */
  if (p === '/api/world/demolish' && method === 'POST') {
    return withBody(req, res, (body) => {
      const spot = world.anchorAt(db.world, Math.floor(Number(body.x)), Math.floor(Number(body.y)));
      if (!spot || spot.owner !== me.id) return json(res, 400, { error: '这块地不是你的' });
      if (spot.sealedUntil > Date.now()) return json(res, 400, { error: '这块地被查封了，' + Math.ceil((spot.sealedUntil - Date.now()) / 3600000) + ' 小时后解封' });
      if (G2.openTakeover(spot)) return json(res, 400, { error: '正被收购，公示期间不能拆、不能退' });
      const stockBlock = Stock.blockRestructure(spot);
      if (stockBlock) return json(res, 400, { error: stockBlock });
      if (spot.kind === 'shop') {
        const s = SHOPS[spot.shopType] || { cost: 0, name: '房子' };
        if ((spot.work || []).length) return json(res, 400, { error: '作坊里还有活没干完' });
        if ((spot.partners || []).length) return json(res, 400, { error: '有合伙人，先把股份回购了再拆' });
        // 养殖还在长：不让拆；熟了先收进仓库。出栏时间清掉，重建的从头开始
        const rc = Biz.ranchClear(me, spot, Date.now());
        if (rc !== true) return json(res, 400, { error: rc });
        Biz.importsHome(me, spot);
        const settled = G2.settlePendingTo(spot, me, '拆房');
        Biz.unshelf(spot, me);
        const back = Math.round((Biz.bldOf(spot).cost + ((Biz.useOf(spot) || {}).fit || 0)) * (spot.size || 1) * 0.3);   // 建筑加装修退三成
        me.gold += back; G2.book(me, 'in', 'refund', back, '拆房退款');
        delete spot.stock; delete spot.stockUntil; delete spot.stockFrom; delete spot.bld; delete spot.shelf; delete spot.price2; delete spot.offers; delete spot.today; delete spot.look;
        Biz.invalidate();
        delete spot.reclaimAt;
        spot.kind = 'farm';
        spot.shopType = null;
        spot.pending = 0;
        spot.builtAt = 0;
        spot.lastSettle = 0;
        townNote(me.name + ' 拆了' + s.name + '，退回 ' + back + ' 金币');
        save();
        return json(res, 200, {
          ok: true, msg: '拆了，退回 ' + back + (settled ? '，结清进账 ' + settled : ''),
          town: worldPayload(me), state: statePayload(me)
        });
      }
      if (spot.crop) return json(res, 400, { error: '先把地里的庄稼收了' });
      const back = Math.round((spot.price || 0) * 0.5);
      if (spot.landTreasury && back > 0) {
        G2.ledger('land', -back, me.name + ' 退系统土地');
      }
      me.gold += back; G2.book(me, 'in', 'refund', back, '退地退款');
      G2.dropDeals(spot);
      world.clearParcel(db.world, world.index(spot.x, spot.y));
      townNote(me.name + ' 退了一块地' + (back ? '，拿回 ' + back + ' 金币' : ''));
      save();
      return json(res, 200, {
        ok: true, msg: '退了，拿回 ' + back + ' 金币',
        town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  /* 吃自己囤的粮 */
  if (p === '/api/food/eat' && method === 'POST') {
    return withBody(req, res, (body) => {
      const crop = String(body.crop || '');
      const c = CROPS[crop] || G2.GOODS[crop] || Econ.ITEMS[crop];
      if (!c || !c.food) return json(res, 400, { error: '这个不能吃' });
      if ((me.bag[crop] || 0) < 1) return json(res, 400, { error: '背包里没有' });
      if ((me.hunger || 0) >= world.HUNGER_MAX) return json(res, 400, { error: '已经很饱了' });
      me.bag[crop] -= 1;
      if (!me.bag[crop]) delete me.bag[crop];
      me.hunger = Math.min(world.HUNGER_MAX, (me.hunger || 0) + (c.food || world.HUNGER_MEAL));
      townNote(me.name + ' 吃了一份' + c.name);
      save();
      return json(res, 200, {
        ok: true, msg: '吃掉一份' + c.name + '，饱食度 ' + Math.round(me.hunger),
        town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  /* 卖给出口：照收，行情价六成起，最近出口得越多收价越低 */
  m = p.match(/^\/api\/town\/bag\/sell$/);
  if (m && method === 'POST') {
    return withBody(req, res, (body) => {
      const crop = String(body.crop || '');
      if (!Econ.ITEMS[crop]) return json(res, 400, { error: '这个不能出口' });
      const have = (me.bag || {})[crop] || 0;
      let qty = Math.max(1, Math.floor(Number(body.qty) || 1));
      if (qty > have) qty = have;
      if (!qty) return json(res, 400, { error: '背包里没有' });
      const r = Econ.stationSell(crop, qty, undefined, me.id);
      if (!r.n) return json(res, 400, { error: r.why || '不能出口' });
      me.bag[crop] -= r.n;
      if (!me.bag[crop]) delete me.bag[crop];
      // 卖出去要交税：农产品 3%，加工品 6%（收购站代扣）
      const rate = G2.FARM_ITEMS[crop] ? G2.TAX.farm : G2.GOODS[crop] ? G2.TAX.goods : G2.TAX.market;
      // 每天额度外出口的那部分，税率至少 expTaxOut（5%）
      const tx = G2.tax('market', r.gold * rate + (r.over || 0) * Math.max(0, Econ.ECON.expTaxOut - rate), me.name + ' 的出口税', me);
      const net = r.gold - tx;
      const u = G2.unitOf(crop);
      addGold(me, net, me.name + ' 把 ' + r.n + ' ' + u + G2.itemName(crop) + '出口了 +' + net, 'station');
      save();
      return json(res, 200, {
        ok: true, msg: '出口了 ' + r.n + ' ' + u + '，均价 ' + r.unit + ' 一' + u + (r.n > 1 && r.first !== r.last ? '（头一' + u + ' ' + r.first + '，最后一' + u + ' ' + r.last + '）' : '') + '，到手 ' + net + '（税 ' + tx + '）', gain: net,
        town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  const wantedPath = p.match(/^\/api\/town\/wanted(?:\/([^/]+)(\/fill)?)?$/);
  if (wantedPath) {
    const respond = (result) => {
      if (result.error) return json(res, result.status || 400, { error: result.error });
      save();
      return json(res, 200, { ok: true, msg: result.msg, town: worldPayload(me), state: statePayload(me) });
    };
    const [, id, fill] = wantedPath;
    if (id && !fill && method === 'DELETE') return respond(Wanted.cancel(me, id));
    if ((!id || fill) && method === 'POST') return withBody(req, res, (body) =>
      respond(id ? Wanted.fill(me, id, body || {}) : Wanted.post(me, body || {})));
    return json(res, 405, { error: '操作不支持' });
  }

  /* 挂单到市场 */
  m = p.match(/^\/api\/town\/market$/);
  if (m && method === 'POST') {
    return withBody(req, res, (body) => {
      const crop = String(body.crop || '');
      if (!G2.tradable(crop)) return json(res, 400, { error: '这个不能挂到集市' });
      const c = { name: G2.itemName(crop) };
      const have = (me.bag || {})[crop] || 0;
      let qty = Math.max(1, Math.floor(Number(body.qty) || 1));
      if (qty > have) qty = have;
      if (!qty) return json(res, 400, { error: '背包里没有' });
      let price = Math.floor(Number(body.price) || 0);
      if (price < 1) return json(res, 400, { error: '单价至少 1 金币' });
      if (price > 99999) return json(res, 400, { error: '单价太高了' });
      if (db.market.filter((x) => x.sellerId === me.id).length >= 6) {
        return json(res, 400, { error: '最多同时挂 6 单' });
      }
      me.bag[crop] -= qty;
      if (!me.bag[crop]) delete me.bag[crop];
      db.market.push({
        id: uid('m_'), sellerId: me.id, crop: crop, qty: qty, price: price, at: Date.now()
      });
      dayRoll(me).marketTrade = true;
      townNote(me.name + ' 在集市挂了 ' + qty + ' ' + G2.unitOf(crop) + c.name + '，单价 ' + price);
      save();
      return json(res, 200, { ok: true, msg: '已挂单', town: worldPayload(me), state: statePayload(me) });
    });
  }

  // 批量撤单只处理当前用户仍持有的挂单；失效、重复 ID 不重复退货。
  if (p === '/api/town/market/cancelMany' && method === 'POST') {
    return withBody(req, res, (body) => {
      if (!Array.isArray(body.ids) || !body.ids.length) return json(res, 400, { error: '请选择挂单' });
      const ids = new Set(body.ids.filter((id) => typeof id === 'string'));
      const orders = db.market.filter((o) => ids.has(o.id) && o.sellerId === me.id);
      me.bag = me.bag || {};
      orders.forEach((o) => { me.bag[o.crop] = (me.bag[o.crop] || 0) + o.qty; });
      const removed = new Set(orders.map((o) => o.id));
      db.market = db.market.filter((o) => !removed.has(o.id));
      if (orders.length) save();
      return json(res, 200, { ok: true, msg: '撤回了 ' + orders.length + ' 单', count: orders.length, town: worldPayload(me) });
    });
  }

  /* 买下市场里的单子（可只买一部分） */
  m = p.match(/^\/api\/town\/market\/([^/]+)\/buy$/);
  if (m && method === 'POST') {
    return withBody(req, res, (body) => {
      const idx = db.market.findIndex((x) => x.id === m[1]);
      if (idx === -1) return json(res, 404, { error: '这单已经没了' });
      const order = db.market[idx];
      if (order.sellerId === me.id) return json(res, 400, { error: '不能买自己的单子' });
      const seller = db.users.find((u) => u.id === order.sellerId);
      if (!seller) return json(res, 404, { error: '卖家不在了' });
      let qty = Math.max(1, Math.floor(Number(body.qty) || order.qty));
      if (qty > order.qty) qty = order.qty;
      const cost = qty * order.price;
      if ((me.gold || 0) < cost) return json(res, 400, { error: '金币不够，需要 ' + cost });
      if (marketTrade(me, order, qty)) dayRoll(me).marketTrade = true;
      save();
      return json(res, 200, {
        ok: true, msg: '买到了 ' + qty + ' ' + G2.unitOf(order.crop) + '，花了 ' + cost,
        town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  m = p.match(/^\/api\/town\/market\/([^/]+)$/);
  if (m && method === 'DELETE') {
    const idx = db.market.findIndex((x) => x.id === m[1]);
    if (idx === -1) return json(res, 404, { error: '这单已经没了' });
    if (db.market[idx].sellerId !== me.id) {
      return json(res, 403, { error: '只能撤自己的单' });
    }
    const o = db.market[idx];
    me.bag = me.bag || {};
    me.bag[o.crop] = (me.bag[o.crop] || 0) + o.qty;
    db.market.splice(idx, 1);
    save();
    return json(res, 200, { ok: true, msg: '已撤单', town: worldPayload(me), state: statePayload(me) });
  }

  /* 成员之间转账 */
  m = p.match(/^\/api\/town\/transfer$/);
  if (m && method === 'POST') {
    return withBody(req, res, (body) => {
      const to = db.users.find((u) => u.id === String(body.to || ''));
      if (!to) return json(res, 404, { error: '找不到这个人' });
      if (to.id === me.id) return json(res, 400, { error: '不能转给自己' });
      const amount = Math.floor(Number(body.amount) || 0);
      if (amount < 1) return json(res, 400, { error: '金额至少 1' });
      if ((me.gold || 0) < amount) return json(res, 400, { error: '金币不够' });
      const d = dayRoll(me);
      d.sent = d.sent || 0;
      if (d.sent + amount > 5000) {
        return json(res, 400, { error: '每天最多转出 5000 金币（已转 ' + d.sent + '）' });
      }
      d.sent += amount;
      me.gold -= amount; G2.book(me, 'out', 'transfer', amount);
      to.gold = (to.gold || 0) + amount; G2.book(to, 'in', 'transfer', amount);
      townNote(me.name + ' 转了 ' + amount + ' 金币给 ' + to.name);
      save();
      return json(res, 200, {
        ok: true, msg: '已转给 ' + to.name, town: worldPayload(me), state: statePayload(me)
      });
    });
  }

  /* 删评论：本人或管理员 */
  m = p.match(/^\/api\/posts\/([^/]+)\/comments\/([^/]+)$/);
  if (m && method === 'DELETE') {
    const post = db.posts.find((x) => x.id === m[1]);
    if (!post) return json(res, 404, { error: '帖子不存在' });
    const c = (post.comments || []).find((x) => x.id === m[2]);
    if (!c) return json(res, 404, { error: '评论不存在' });
    if (c.userId !== me.id && !me.isAdmin) {
      return json(res, 403, { error: '只能删除自己的评论' });
    }
    post.comments = post.comments.filter((x) => x.id !== m[2]);
    save();
    return json(res, 200, { ok: true, state: statePayload(me) });
  }

  /* 改店名：仅管理员 */
  if (method === 'PATCH' && p === '/api/group') {
    if (!me.isAdmin) return json(res, 403, { error: '只有管理员能改店名' });
    return withBody(req, res, (body) => {
      const name = clean(body.name, 20);
      if (!name) return json(res, 400, { error: '店名不能为空' });
      db.group.name = name;
      save();
      return json(res, 200, { ok: true, group: db.group, state: statePayload(me) });
    });
  }

  /* ---------------- 管理员 ---------------- */
  if (p.indexOf('/api/admin/') === 0) {
    if (!me.isAdmin) return json(res, 403, { error: '仅管理员可操作' });

    /* 备份状态 */
    if (method === 'GET' && p === '/api/admin/backup') {
      const gh = require('./scripts/github-backup');
      const conf = gh.loadConf();
      let snaps = [];
      let lastDay = null;
      try {
        snaps = fs.readdirSync(BACKUP_DIR)
          .filter((f) => /^data-\d{4}-\d{2}-\d{2}(-\d{2})?\.json$/.test(f))
          .sort();
      } catch (e) {}
      try { lastDay = fs.readFileSync(path.join(BACKUP_DIR, '.last-github'), 'utf8').trim(); } catch (e) {}
      const payload = (token) => ({
        configured: !!conf,
        repo: conf ? conf.repo : null,
        everyDays: conf ? Math.max(1, Number(conf.everyDays) || 1) : 0,
        keep: conf ? Math.max(1, Number(conf.keep) || 7) : 0,
        gap: (function () { const g = gh.daysSinceLast(gh.today()); return isFinite(g) ? g : -1; })(),
        lastDay: lastDay,
        result: ghLast,
        busy: ghBusy,
        token: token,
        watch: (function () {
          try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'logs', 'watchdog.json'), 'utf8')); }
          catch (e) { return null; }
        })(),
        daily: (function () {
          let rep = null;
          try { rep = require('./scripts/watchdog').lastDaily(); } catch (e) {}
          return { hour: WD_DAILY_HOUR, report: rep };
        })(),
        snapshots: snaps.map((f) => f.slice(5).replace(/\.json$/, ''))
      });

      if (conf && !gh.tokenExpiry().at && typeof gh.probeToken === 'function') {
        return gh.probeToken()
          .then(() => json(res, 200, payload(gh.tokenExpiry())))
          .catch(() => json(res, 200, payload(gh.tokenExpiry())));
      }
      return json(res, 200, payload(gh.tokenExpiry()));
    }

    /* 立即备份 */
    if (method === 'POST' && p === '/api/admin/backup') {
      return githubBackup(true).then((r) => json(res, 200, { result: r }));
    }

    /* 立即跑一次每日巡检 */
    if (method === 'POST' && p === '/api/admin/watch/daily') {
      return wdDailyRun('manual').then((r) => json(res, 200, { ok: !!r, report: r }));
    }

    if (method === 'POST' && p.startsWith('/api/admin/music/')) {
      const id = p.slice('/api/admin/music/'.length), t = (db.music || []).find((x) => x.id === id);
      if (!t) return json(res, 404, { error: '没有这首' });
      return withBody(req, res, (b) => {
        if (MUSIC_SCENES.indexOf(b.scene) < 0) return json(res, 400, { error: '分类不对' });
        t.scene = b.scene; save();
        json(res, 200, { ok: true, msg: '改好了' });
      });
    }
    if (method === 'DELETE' && p.startsWith('/api/admin/music/')) {
      const id = p.slice('/api/admin/music/'.length);
      const before = (db.music || []).length;
      db.music = (db.music || []).filter((t) => t.id !== id);
      if (db.music.length === before) return json(res, 404, { error: '没有这首' });
      if (!process.env.CF_DEPLOY) fs.unlink(path.join(PUBLIC_DIR, 'music', id + '.mp3'), () => {});
      save();
      return json(res, 200, { ok: true, msg: '删掉了' });
    }
    if (method === 'GET' && p === '/api/admin/alerts') {
      const nameOf = (id) => { const u = db.users.find((x) => x.id === id); return u ? u.name : '已注销'; };
      return json(res, 200, { ok: true, line: ALERT_GAIN, list: (db.alerts || []).map((x) => Object.assign({}, x, { name: nameOf(x.uid) })) });
    }
    if (method === 'GET' && p === '/api/admin/clientlog') {
      const nameOf = (id) => { const u = id && db.users.find((x) => x.id === id); return u ? u.name : (id ? '?' : '游客'); };
      return json(res, 200, { ok: true, list: (db.clientLog || []).slice(0, 150).map((x) => Object.assign({}, x, { u: nameOf(x.u) })) });
    }
    if (method === 'GET' && p === '/api/admin/email') {
      return json(res, 200, Object.assign({ ok: true }, Email.status()));
    }
    if (method === 'GET' && p === '/api/admin/invite') {
      return json(res, 200, Object.assign({ ok: true }, inviteNow()));
    }
    if (method === 'POST' && p === '/api/admin/invite') {
      // 换一个：旧码立刻作废，新码从现在起算 24 小时
      const c = inviteConf();
      c.gen = (c.gen || 0) + 1;
      c.since = Date.now();
      save();
      return json(res, 200, Object.assign({ ok: true }, inviteNow()));
    }
    if (method === 'GET' && p === '/api/admin/users') {
      return json(res, 200, {
        users: db.users.map((u) => ({
          id: u.id,
          name: u.name,
          avatar: u.avatar,
          bg: u.bg,
          fg: u.fg,
          username: u.username,
          isAdmin: !!u.isAdmin,
          claimed: !!u.claimed,
          createdAt: u.createdAt,
          email: Email.mask(u.email || ''),
          posts: db.posts.filter((x) => x.userId === u.id).length,
          checkins: Object.keys(db.checkins).filter((k) => (db.checkins[k] || []).indexOf(u.id) > -1).length
        }))
      });
    }

    /* 新建账号 */
    if (method === 'POST' && p === '/api/admin/users') {
      return withBody(req, res, (body) => {
        const username = String(body.username || '').trim().toLowerCase();
        const password = String(body.password || '');
        const name = clean(body.name, 14);
        if (!/^[a-z0-9_]{3,20}$/.test(username)) {
          return json(res, 400, { error: '用户名需 3-20 位字母、数字或下划线' });
        }
        if (password.length < 6) return json(res, 400, { error: '密码至少 6 位' });
        if (!name) return json(res, 400, { error: '昵称不能为空' });
        if (db.users.some((u) => u.username === username)) {
          return json(res, 409, { error: '用户名已存在' });
        }
        const ph = makePass(password);
        const c = pickColor(db.users.length);
        const u = {
          id: uid('u_'),
          username,
          name,
          avatar: null,
          bg: c.bg,
          fg: c.fg,
          salt: ph.salt,
          passHash: ph.passHash,
          isAdmin: !!body.isAdmin,
          claimed: true,
          createdAt: Date.now()
        };
        db.users.push(u);
        save();
        return json(res, 200, { ok: true, state: statePayload(me) });
      });
    }

    /* 改别人资料 / 设为管理员 / 认领档案 */
    m = p.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (m && method === 'PATCH') {
      return withBody(req, res, (body) => {
        const u = db.users.find((x) => x.id === m[1]);
        if (!u) return json(res, 404, { error: '账号不存在' });

        if (body.name !== undefined) {
          const name = clean(body.name, 14);
          if (!name) return json(res, 400, { error: '名字不能为空' });
          u.name = name;
        }
        if (body.avatar !== undefined) {
          if (body.avatar === null) {
            dropAvatar(u.id);
            u.avatar = null;
            u.avatarAt = null;
          } else if (isImageData(body.avatar)) {
            const file = saveAvatar(u.id, body.avatar);
            if (!file) return json(res, 400, { error: '头像保存失败' });
            u.avatar = file;
            u.avatarAt = Date.now();
          } else return json(res, 400, { error: '头像格式不支持' });
        }
        if (body.isAdmin !== undefined) {
          const next = !!body.isAdmin;
          if (!next && u.isAdmin) {
            const admins = db.users.filter((x) => x.isAdmin && x.claimed).length;
            if (admins <= 1) return json(res, 400, { error: '至少要保留一个管理员' });
          }
          u.isAdmin = next;
        }
        save();
        return json(res, 200, { ok: true, state: statePayload(me) });
      });
    }

    /* 重置密码 */
    m = p.match(/^\/api\/admin\/users\/([^/]+)\/password$/);
    if (m && method === 'POST') {
      return withBody(req, res, (body) => {
        const u = db.users.find((x) => x.id === m[1]);
        if (!u) return json(res, 404, { error: '账号不存在' });
        const pw = String(body.password || '');
        if (pw.length < 6) return json(res, 400, { error: '密码至少 6 位' });

        const uname = String(body.username || '').trim().toLowerCase();
        if (uname) {
          if (!/^[a-z0-9_]{3,20}$/.test(uname)) {
            return json(res, 400, { error: '用户名需 3-20 位字母、数字或下划线' });
          }
          if (db.users.some((x) => x.id !== u.id && x.username === uname)) {
            return json(res, 409, { error: '这个用户名已被使用' });
          }
          u.username = uname;
        }
        if (!u.username) return json(res, 400, { error: '请设置用户名' });

        const ph = makePass(pw);
        u.salt = ph.salt;
        u.passHash = ph.passHash;
        u.claimed = true;
        save();
        return json(res, 200, { ok: true });
      });
    }

    /* 管理员直接禁言 / 解禁：绕开联名投票 */
    m = p.match(/^\/api\/admin\/users\/([^/]+)\/mute$/);
    if (m && method === 'POST') {
      return withBody(req, res, (body) => {
        const u = db.users.find((x) => x.id === m[1]);
        if (!u) return json(res, 404, { error: '账号不存在' });
        if (u.id === me.id) return json(res, 400, { error: '不能禁言自己' });
        const hours = Number(body.hours);
        if (body.clear) {
          u.mutedUntil = 0;
          u.restoreVotes = [];
          u.strike = 0;
        } else {
          const h = isFinite(hours) && hours > 0 ? Math.min(24 * 30, hours) : 24;
          u.mutedUntil = Date.now() + h * 3600000;
          u.restoreVotes = [];
          u.muteCount = (u.muteCount || 0) + 1;
        }
        save();
        return json(res, 200, {
          ok: true, muted: isMuted(u), muteUntil: u.mutedUntil || 0,
          state: statePayload(me)
        });
      });
    }

    /* 删除账号 */
    m = p.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (m && method === 'DELETE') {
      const u = db.users.find((x) => x.id === m[1]);
      if (!u) return json(res, 404, { error: '账号不存在' });
      if (u.id === me.id) return json(res, 400, { error: '不能删除自己' });
      if (u.isAdmin && db.users.filter((x) => x.isAdmin && x.claimed).length <= 1) {
        return json(res, 400, { error: '至少要保留一个管理员' });
      }
      G2.onReset(u, true); Wanted.remove(u.id); Lm.onDelete(u.id); Cards.onDelete(u.id);
      dropAvatar(u.id);
      dropImage(COVER_DIR, u.id);
      db.users = db.users.filter((x) => x.id !== u.id);
      db.posts = db.posts.filter((x) => x.userId !== u.id);
      Object.keys(db.checkins).forEach((k) => {
        db.checkins[k] = (db.checkins[k] || []).filter((id) => id !== u.id);
      });
      save();
      return json(res, 200, { ok: true, state: statePayload(me) });
    }
  }

  return json(res, 404, { error: 'not found' });
}

/* ---------------- 静态文件 ---------------- */
const MIME = {
  '.mp3': 'audio/mpeg',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

// PWA 清单按入口动态生成：域名下 start_url 用干净的 /，沙箱下才带 sharecode
function serveManifest(req, res) {
  fs.readFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8', (err, raw) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    let m;
    try { m = JSON.parse(raw); } catch (e) { m = {}; }
    if (isSiteHost(req)) {
      m.start_url = '/';
      m.id = '/';
    } else {
      const sc = String(req.headers['x-wb-share-code'] || '');
      if (sc) m.start_url = '/?sharecode=' + encodeURIComponent(sc);
    }
    send(res, 200, Buffer.from(JSON.stringify(m, null, 2)), {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'no-cache'
    });
  });
}

function serveStatic(req, res, url) {
  if (url.pathname === '/manifest.webmanifest') return serveManifest(req, res);
  // /u/:id、/p/:id 走服务端渲染的分享页（供微信等爬虫读 meta）
  const share = /^\/(u|p)\/([^/]+)\/?$/.exec(url.pathname);
  if (share) return serveSharePage(req, res, url, share[1], share[2]);

  let p = decodeURIComponent(url.pathname);
  if (WAR_V3_LOCAL && p === '/war-v3') {
    res.writeHead(302, { Location: '/war-v3/' + (url.search || '') });
    return res.end();
  }
  if (WAR_V3_LOCAL && p === '/war-v3/') p = '/war-v3/index.html';
  if (p === '/' || p === '') p = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('forbidden');
  }
  // 本地调试放背景音乐：mp3 支持 Range（拖动、接下一首前跳到结尾都要）
  if (/^\/music\/[a-z0-9-]+\.mp3$/.test(p)) {
    return fs.readFile(filePath, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      const m = /bytes=(\d*)-(\d*)/.exec(String(req.headers.range || ''));
      const head = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400' };
      if (!m) { head['Content-Length'] = buf.length; res.writeHead(200, head); return res.end(buf); }
      const start = m[1] ? +m[1] : buf.length - (+m[2]), end = m[1] && m[2] ? Math.min(+m[2], buf.length - 1) : buf.length - 1;
      head['Content-Range'] = 'bytes ' + start + '-' + end + '/' + buf.length;
      head['Content-Length'] = end - start + 1;
      res.writeHead(206, head);
      return res.end(buf.subarray(start, end + 1));
    });
  }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      if (p !== '/index.html') {
        return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) => {
          if (e2) { res.writeHead(404); return res.end('not found'); }
          send(res, 200, Buffer.from(withShareCode(req, html)), {
            'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache'
          });
        });
      }
      res.writeHead(404);
      return res.end('not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    if (WAR_V3_LOCAL && ext === '.glb') res._ae = false;
    const body = ext === '.html' ? Buffer.from(withShareCode(req, buf.toString('utf8'))) : buf;
    const localMapCode = WAR_V3_LOCAL && (p === '/town3d.js' || p === '/map-parcel-style.js' ||
      (p.startsWith('/war-v3/') && ['.js', '.css'].includes(ext)));
    send(res, 200, body, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || localMapCode ? 'no-cache' : 'public, max-age=600'
    });
  });
}

/* ---------------- 视频：流式落盘 + 串行转码 ---------------- */
try {
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  fs.mkdirSync(VIDEO_TMP, { recursive: true });
} catch (e) {}

const videoJobs = new Map();   // id -> { state, name, poster, duration, size, error, at }
const videoQueue = [];
let videoBusy = false;

function ff(args, timeout) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { timeout: timeout || 180000, maxBuffer: 1024 * 1024 }, (err, so, se) => {
      if (err) {
        const line = String(se || err.message || '').split('\n').filter(Boolean).pop() || '转码失败';
        return reject(new Error(line.slice(0, 120)));
      }
      resolve(true);
    });
  });
}

function probeVideo(file) {
  return new Promise((resolve, reject) => {
    execFile('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
      { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (err, so) => {
        if (err) return reject(new Error('读不出这个视频'));
        try { resolve(JSON.parse(so)); } catch (e) { reject(new Error('读不出这个视频')); }
      });
  });
}

// 边收边写盘，绝不整个读进内存
function streamToFile(req, dest, maxBytes, cb) {
  let size = 0;
  let done = false;
  const out = fs.createWriteStream(dest);
  function fail(msg) {
    if (done) return;
    done = true;
    try { out.destroy(); } catch (e) {}
    fs.unlink(dest, () => cb(0, msg));
  }
  req.on('data', (c) => {
    if (done) return;
    size += c.length;
    if (size > maxBytes) return fail('视频超过 ' + Math.round(maxBytes / 1048576) + 'MB');
    if (!out.write(c)) {
      req.pause();
      out.once('drain', () => { if (!done) req.resume(); });
    }
  });
  req.on('aborted', () => fail('上传中断'));
  req.on('error', () => fail('上传出错'));
  req.on('end', () => {
    if (done) return;
    out.end(() => { if (!done) { done = true; cb(size, null); } });
  });
}

function pumpVideo() {
  if (videoBusy) return;
  const id = videoQueue.shift();
  if (!id) return;
  const job = videoJobs.get(id);
  if (!job) { pumpVideo(); return; }

  videoBusy = true;
  job.state = 'working';

  const src = path.join(VIDEO_TMP, id);
  const name = id + '.mp4';
  const outFile = path.join(VIDEO_DIR, name);
  const posterName = id + '.jpg';
  const posterFile = path.join(VIDEO_DIR, posterName);

  probeVideo(src).then((info) => {
    const v = (info.streams || []).filter((x) => x.codec_type === 'video')[0] || {};
    const dur = Number(info.format && info.format.duration) || 0;
    const w = Number(v.width) || 0;
    const h = Number(v.height) || 0;
    const codec = String(v.codec_name || '');
    if (dur > MAX_VIDEO_SEC + 1.5) {
      throw new Error('视频超过 ' + MAX_VIDEO_SEC + ' 秒，剪短一点再发');
    }
    // 已经是 h264 且不超高：直接换封装，秒完成；否则压到 720p
    const copy = /^h264$/.test(codec) && h <= 720;
    const args = copy
      ? ['-y', '-i', src, '-c', 'copy', '-movflags', '+faststart', outFile]
      : ['-y', '-i', src]
        .concat(h > 720 ? ['-vf', 'scale=-2:720'] : [])
        .concat(['-c:v', 'libopenh264', '-b:v', '1000k', '-maxrate', '1300k', '-bufsize', '2600k',
          '-pix_fmt', 'yuv420p', '-r', '30', '-threads', '2', '-movflags', '+faststart',
          '-c:a', 'aac', '-b:a', '96k', '-ac', '1', outFile]);
    return ff(args).then(() => ({ dur, w, h }));
  }).then((meta) => {
    return ff(['-y', '-ss', '0.3', '-i', outFile, '-frames:v', '1',
      '-vf', 'scale=480:-2', '-q:v', '4', posterFile]).then(() => meta);
  }).then((meta) => {
    const st = fs.statSync(outFile);
    job.state = 'done';
    job.name = name;
    job.poster = posterName;
    job.duration = Math.round(meta.dur * 10) / 10;
    job.size = st.size;
    job.w = meta.w;
    job.h = meta.h;
    fs.unlink(src, () => {});
  }).catch((e) => {
    job.state = 'error';
    job.error = e.message || '处理失败';
    fs.unlink(src, () => {});
    fs.unlink(outFile, () => {});
    fs.unlink(posterFile, () => {});
  }).then(() => {
    videoBusy = false;
    setImmediate(pumpVideo);
  });
}

// 支持拖动进度条的播放（Range），不把整个文件读进内存
function serveVideo(req, res, name) {
  if (!/^v_[a-f0-9]{16}\.(mp4|jpg)$/.test(name)) {
    res.writeHead(404);
    return res.end('not found');
  }
  const file = path.join(VIDEO_DIR, name);
  fs.stat(file, (err, st) => {
    if (err) {
      res.writeHead(404);
      return res.end('not found');
    }
    const isJpg = /\.jpg$/.test(name);
    const type = isJpg ? 'image/jpeg' : 'video/mp4';
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=31536000, immutable' };
    const range = req.headers.range;
    if (!isJpg && range) {
      const m = /bytes=(\d*)-(\d*)/.exec(String(range));
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : st.size - 1;
      if (!isFinite(start) || start < 0) start = 0;
      if (!isFinite(end) || end >= st.size) end = st.size - 1;
      if (start > end) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + st.size });
        return res.end();
      }
      res.writeHead(206, Object.assign({}, base, {
        'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size,
        'Content-Length': end - start + 1
      }));
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, Object.assign({}, base, { 'Content-Length': st.size }));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// Cloudflare：视频不转码，Worker 把文件直接存进 R2，再用这几个钩子在这里登记
// 背景音乐登记：场景只认这四种（晴天轻柔 / 伤感雨天 / 夜晚安静 / 热闹集市）
const MUSIC_MAX = 15 * 1024 * 1024, MUSIC_SCENES = ['calm', 'sad', 'night', 'lively'];
function musicAdd(id, scene, name, uid) {
  db.music = db.music || [];
  db.music.push({ id: id, scene: MUSIC_SCENES.indexOf(scene) >= 0 ? scene : 'calm', name: clean(name || '', 40) || '未命名', by: uid, at: Date.now() });
  save();
  return true;
}
globalThis.__salonMusicAdd = function (id, scene, name, uid) {
  const u = db.users.find((x) => x.id === uid);
  if (!u || !u.isAdmin) return false;
  return musicAdd(id, scene, name, uid);
};
globalThis.__salonWho = function (cookie) {
  const u = currentUser({ headers: { cookie: cookie || '' } });
  return u ? { id: u.id, muted: isMuted(u), admin: !!u.isAdmin } : null;
};
globalThis.__salonVideoAdd = function (id, uid, size) {
  videoJobs.set(id, { state: 'done', at: Date.now(), by: uid, name: id + '.mp4', poster: null, size: size || 0, duration: 0 });
};
globalThis.__salonVideoPoster = function (id, uid) {
  const job = videoJobs.get(id);
  if (!job || job.by !== uid) return false;
  job.poster = id + '.jpg';
  return true;
};

// 上传后迟迟没发帖的成品，6 小时后清掉，别占盘（发出去的视频上传记录已经删了，不会被清）
setInterval(() => {
  const now = Date.now();
  videoJobs.forEach((job, id) => {
    if (now - job.at < 6 * 3600 * 1000) return;
    if (job.state === 'done') {
      fs.unlink(path.join(VIDEO_DIR, job.name), () => {});
      fs.unlink(path.join(VIDEO_DIR, job.poster), () => {});
    }
    if (job.state === 'queued' || job.state === 'working') return;
    videoJobs.delete(id);
  });
}, 30 * 60 * 1000).unref();

/* ---------------- 分享页（给微信/微博抓 meta） ---------------- */
function siteOrigin(req) {
  if (SITE_ORIGIN) return SITE_ORIGIN;
  const h = req.headers;
  // 平台会告诉我们对外可访问的基础地址，优先用它
  const base = String(h['x-wb-base-url'] || '');
  if (base) {
    try { return new URL(base).origin; } catch (e) {}
  }
  let proto = h['x-forwarded-proto']
    ? String(h['x-forwarded-proto']).split(',')[0].trim()
    : (req.socket && req.socket.encrypted ? 'https' : 'http');
  let host = String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim();
  // 回源到沙箱时 Host 会被改写成内部地址，这种不能用
  if (!host || /sandbox|cloudstudio|\.internal/i.test(host)) host = String(h.host || 'localhost');
  return proto + '://' + host;
}

function escHTML(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 把入口信息写进页面：走自定义域名时不再下发 sharecode（域名本身就是入口）
function withShareCode(req, html) {
  if (Buffer.isBuffer(html)) html = html.toString('utf8');
  if (WAR_V3_ENABLED) {
    html = html.replace('class="dock" id="townDock"', 'class="dock local-war" id="townDock"')
      .replace('<!-- v3-side-entry -->',
        '<button type="button" data-pane="log" aria-label="动态" title="动态"><span class="ti sm" data-icon="book"></span></button>' +
        '<button type="button" data-pane="rank" aria-label="排行" title="排行"><span class="ti sm" data-icon="trophy"></span></button>')
      .replace(/<!-- local-nav:start -->.*?<!-- local-nav:end -->/,
        '<button type="button" data-pane="guide"><span class="ti" data-icon="scroll"></span><span>公告</span><em class="badge" id="badge-guide"></em></button>' +
        '<button type="button" class="dock-war" aria-label="商会战争" onclick="location.assign(&quot;/war-v3/&quot;)"><img src="/war-v3/war-mark.svg" width="26" height="26" alt=""><span>商战</span></button>');
  }
  const site = isSiteHost(req);
  let tags = '';
  // 对外分享用的站点根地址：无论用户从哪个地址进来，分享出去的都是正式域名
  if (SITE_ORIGIN && html.indexOf('<meta name="wb-site"') < 0) {
    tags += '<meta name="wb-site" content="' + escHTML(SITE_ORIGIN) + '">\n';
  }
  if (site) {
    if (html.indexOf('<meta name="wb-entry"') < 0) tags += '<meta name="wb-entry" content="origin">\n';
  } else {
    const sc = String(req.headers['x-wb-share-code'] || '');
    if (sc && html.indexOf('<meta name="wb-sharecode"') < 0) {
      tags += '<meta name="wb-sharecode" content="' + escHTML(sc) + '">\n';
    }
    if (html.indexOf('<meta name="wb-entry"') < 0) tags += '<meta name="wb-entry" content="share">\n';
  }
  if (!tags) return html;
  return html.replace('</head>', tags + '</head>');
}

function serveSharePage(req, res, url, kind, id) {
  const origin = siteOrigin(req);
  const site = isSiteHost(req);
  // 页面自身记住入口（刷新不能丢 sharecode），但对外分享的链接必须干净
  const sc = site ? '' : (url.searchParams.get('sharecode') || String(req.headers['x-wb-share-code'] || ''));
  const suffix = sc ? '?sharecode=' + encodeURIComponent(sc) : '';
  const outSuffix = SITE_ORIGIN ? '' : suffix;

  let title = db.group.name;
  let desc = '登录后查看';
  let image = '/og-default.png';
  let target = '/';

  // 广场的内容只给登录的人看：分享卡片（微信等爬虫读的 meta）一律不带帖子文字、图片和人名，
  // 点开后先登录，再落到那条帖子 / 那个人
  desc = '登录后查看';
  if (kind === 'u' && db.users.some((x) => x.id === id)) target = '/#/u/' + id;
  if (kind === 'p' && db.posts.some((x) => x.id === id)) target = '/#/p/' + id;

  fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8', (err, html) => {
    if (err) { res.writeHead(500); return res.end('not found'); }
    const abs = (u) => (/^https?:/.test(u) ? u : origin + u);
    const meta = [
      '<title>' + escHTML(title) + '</title>',
      '<meta name="description" content="' + escHTML(desc) + '">',
      '<meta property="og:type" content="' + (kind === 'p' ? 'article' : 'profile') + '">',
      '<meta property="og:site_name" content="' + escHTML(db.group.name) + '">',
      '<meta property="og:title" content="' + escHTML(title) + '">',
      '<meta property="og:description" content="' + escHTML(desc) + '">',
      '<meta property="og:image" content="' + escHTML(abs(image)) + '">',
      (image === '/og-default.png' ? '<meta property="og:image:width" content="1200">' : ''),
      (image === '/og-default.png' ? '<meta property="og:image:height" content="630">' : ''),
      '<meta property="og:url" content="' + escHTML(origin + url.pathname + outSuffix) + '">',
      '<meta name="twitter:card" content="summary_large_image">',
      // canonical 用分享页真实路径（/#/xx 这种 hash 地址不能当 canonical）
      '<link rel="canonical" href="' + escHTML(origin + url.pathname + outSuffix) + '">'
    ].join('\n');

    let out = html
      .replace(/<meta property="og:(site_name|title|description)"[^>]*>\s*/g, '')
      .replace(/<meta name="description"[^>]*>\s*/g, '')
      .replace(/<title>[\s\S]*?<\/title>/, meta);
    if (out === html) out = html.replace('</head>', meta + '\n</head>');
    // 真人打开时挪到前端路由：分享码留在 query，hash 保持干净
    const pretty = suffix
      ? '/' + suffix + target.slice(1)   // /?sharecode=… #/u/xx
      : target;
    out = out.replace('</head>', '<script>try{history.replaceState(null,"",' +
      JSON.stringify(pretty) + ')}catch(e){}</script>\n</head>');
    send(res, 200, Buffer.from(withShareCode(req, out)), {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=60'
    });
  });
}

/* ---------------- 启动 ---------------- */
/* ---------------- 维护模式 ----------------
 * maintenance.json 存在且 on 为真时，外人只能看到「小镇翻修中」，
 * 数据完全不动。删掉这个文件或把 on 改成 false 立刻恢复。
 * 业主自己可以带通行码进：/?peek=<key>（会写一个 cookie，之后直接进）。
 * 本机（127.0.0.1）和 /api/health 不受影响，方便巡检。
 */
const MAINT_FILE = path.join(DATA_ROOT, 'maintenance.json');
let maintCache = { at: 0, conf: null };

function maintConf() {
  if (Date.now() - maintCache.at < 2000) return maintCache.conf;
  let conf = null;
  try {
    const j = JSON.parse(fs.readFileSync(MAINT_FILE, 'utf8'));
    if (j && j.on) conf = j;
  } catch (e) { conf = null; }
  maintCache = { at: Date.now(), conf: conf };
  return conf;
}

function isLoopback(ip) {
  const s = String(ip || '').trim();
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1' || s.indexOf('127.') === 0;
}

// 真正的本机直连：源地址是回环，且没有任何转发头。
// 经过平台网关的请求即使源地址显示 127.0.0.1，也一定带 x-forwarded-for / x-real-ip，
// 所以不能再单看 remoteAddress —— 那会把所有访客都当成业主放进来。
function isLocalReq(req) {
  const xff = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.headers['forwarded'];
  if (xff) return false;
  return isLoopback(req.socket.remoteAddress);
}

// 通行 cookie 的值不是写死的 1，而是由 key 派生，别人伪造 salon_peek=1 进不来
function peekToken(conf) {
  return crypto.createHash('sha256').update('salon-peek:' + conf.key).digest('hex').slice(0, 16);
}

function hasPeek(req, conf) {
  if (!conf) return false;
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)salon_peek=([^;\s]+)/);
  return !!(m && m[1] === peekToken(conf));
}

function maintenanceHTML(conf) {
  const tip = escHTML(conf.note || '升级完成后原样回来，不用重新注册。');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
    + '<meta name="robots" content="noindex">'
    + '<title>小镇翻修中 · 荆紫关</title><style>'
    + '*{box-sizing:border-box}'
    + 'html,body{height:100%}'
    + 'body{margin:0;display:grid;place-items:center;padding:24px;'
    + 'background:radial-gradient(120% 80% at 50% 0%,#f7f2e4 0%,#efe9d8 45%,#e6dfcb 100%);'
    + 'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;'
    + 'color:#4a3f2a;-webkit-font-smoothing:antialiased}'
    + '.box{width:100%;max-width:392px;background:rgba(255,253,246,.92);border:1px solid #e8dfc8;'
    + 'border-radius:24px;padding:34px 30px 28px;text-align:center;'
    + 'box-shadow:0 22px 50px rgba(96,78,44,.13)}'
    + '.mark{width:60px;height:60px;margin:0 auto 18px;border-radius:18px;display:grid;place-items:center;'
    + 'background:linear-gradient(160deg,#b0563f,#8d4530);color:#fff5e8;font-size:27px;font-weight:600;'
    + 'letter-spacing:1px;box-shadow:0 10px 22px rgba(140,70,45,.28)}'
    + 'h1{margin:0 0 8px;font-size:19px;font-weight:650;letter-spacing:.6px}'
    + '.lead{margin:0;font-size:13px;line-height:1.75;color:#8b8069}'
    + '.keep{list-style:none;margin:20px 0 0;padding:0;display:grid;gap:8px}'
    + '.keep li{display:flex;align-items:center;justify-content:space-between;'
    + 'padding:9px 13px;background:#faf7ed;border:1px solid #efe7d3;border-radius:12px;font-size:12.5px}'
    + '.keep b{font-weight:600;color:#6b5f49}'
    + '.keep span{color:#a89b84}'
    + '.foot{margin:20px 0 0;font-size:11.5px;line-height:1.7;color:#b0a691}'
    + '.dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:#c9a24a;'
    + 'margin-right:6px;vertical-align:1px;animation:blink 1.6s ease-in-out infinite}'
    + '@keyframes blink{0%,100%{opacity:.35}50%{opacity:1}}'
    + '@media(prefers-color-scheme:dark){body{background:#1c1a16}.box{background:rgba(38,35,29,.94);'
    + 'border-color:#3a352b}h1{color:#f0e7d2}.keep li{background:#252219;border-color:#3a352b}'
    + '.keep b{color:#d8cdb6}.keep span{color:#8d8471}}'
    + '</style></head><body><div class="box">'
    + '<div class="mark">关</div>'
    + '<h1>小镇正在翻修</h1>'
    + '<p class="lead">掌柜的去做升级了，门先关一会儿。</p>'
    + '<ul class="keep"><li><b>打卡记录</b><span>都在</span></li>'
    + '<li><b>金币余粮</b><span>一分没动</span></li>'
    + '<li><b>地块农舍</b><span>原样保留</span></li></ul>'
    + '<p class="foot"><span class="dot"></span>' + tip + '</p>'
    + '</div></body></html>';
}

function serveMaintenance(req, res, conf) {
  const body = Buffer.from(maintenanceHTML(conf), 'utf8');
  res.writeHead(503, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store, max-age=0',
    'Retry-After': '600'
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = http.createServer((req, res) => {
  if (WAR_V3_LAN_IP) {
    const peer = ipv4Number(req.socket?.remoteAddress);
    if (peer == null || (peer & warLanMask) !== warLanNetwork) {
      return json(res, 403, { error: 'V3 内测仅对当前局域网开放' });
    }
  }
  let url;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  } catch (e) {
    res.writeHead(400);
    return res.end('bad request');
  }
  res._ae = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');

  // 维护模式：外人只看到翻修页，业主带通行码 / 本机 / 健康检查不受影响
  const mc = maintConf();
  if (mc && !hasPeek(req, mc) && url.pathname !== '/api/health' && !isLocalReq(req)) {
    const peek = url.searchParams.get('peek') || '';
    if (peek && peek === mc.key) {
      res.setHeader('Set-Cookie', 'salon_peek=' + peekToken(mc) + '; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax');
    } else {
      // 维护期内每 60 秒记一条来访信息，方便排查「为什么还能进」
      if (Date.now() - (serveMaintenance._last || 0) > 60000) {
        serveMaintenance._last = Date.now();
        console.log('[maint] 拦截 ' + clientIp(req) + ' raw=' + (req.socket.remoteAddress || '-')
          + ' xff=' + (req.headers['x-forwarded-for'] || '-')
          + ' xri=' + (req.headers['x-real-ip'] || '-')
          + ' path=' + url.pathname);
      }
      return serveMaintenance(req, res, mc);
    }
  }

  // 头像、封面、帖子图片、视频都是群里的内容：没登录不给
  if (/^\/(video|avatar|img|cover)\//.test(url.pathname) && !currentUser(req)) {
    res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end('login required');
  }
  if (url.pathname.indexOf('/video/') === 0) {
    return serveVideo(req, res, decodeURIComponent(url.pathname.slice(7)));
  }
  const imgMatch = /^\/(avatar|img|cover)\/(.+)$/.exec(url.pathname);
  if (imgMatch) {
    const dir = imgMatch[1] === 'avatar' ? AVATAR_DIR
      : (imgMatch[1] === 'cover' ? COVER_DIR : UPLOAD_DIR);
    const name = decodeURIComponent(imgMatch[2]);
    if (!/^[A-Za-z0-9_-]{1,40}\.(png|jpe?g|webp|gif)$/.test(name)) {
      res.writeHead(404);
      return res.end('not found');
    }
    return fs.readFile(path.join(dir, name), (err, buf) => {
      if (err) {
        res.writeHead(404);
        return res.end('not found');
      }
      const ext = '.' + name.split('.').pop().toLowerCase();
      send(res, 200, buf, {
        'Content-Type': MIME[ext] || 'image/jpeg',
        'Cache-Control': 'private, max-age=31536000, immutable'
      });
    });
  }
  if (url.pathname.startsWith('/api/')) {
    try {
      api(req, res, url);
    } catch (e) {
      console.error(e);
      return json(res, 500, { error: 'server error' });
    }
    // 没走 json() 就结束的（极少）：别让请求号一直卡在「处理中」
    if (res._idem && res.headersSent) { IDEM.delete(res._idem); res._idem = null; }
    return;
  }
  serveStatic(req, res, url);
});

const av = extractAvatars();
const im = extractImages();
if (av || im) {
  persist();
  console.log('extracted avatars: ' + av + ', images: ' + im);
}
try { fs.mkdirSync(COVER_DIR, { recursive: true }); } catch (e) {}
maybeSnapshot();

/* ---------------- 上线前演练：node server.js --dry-run ----------------
 * 拿一份线上数据（放在本目录 data.json），只做启动迁移，不开服务：
 * 迁移后的数据写到 data-migrated.json，对比报告写到 migrate-report.json，然后退出。
 * 正式上线前先用最新的线上快照跑一遍，核对每个人的金币、地、房子。
 */
if (process.argv.includes('--dry-run')) {
  const before = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  const after = db;
  const W0 = before.world || { plots: [] }, W1 = after.world;
  const cells = (w, id) => (w.plots || []).filter((p) => p && p.owner === id).length;
  const anchors = (w, id) => (w.plots || []).filter((p, i) => p && p.owner === id && (!w.part || w.part[i] < 0 || w.part[i] === i)).length;
  const warn = [];
  const users = after.users.map((u) => {
    const b = (before.users || []).find((x) => x.id === u.id) || {};
    const r = {
      id: u.id, name: u.name, goldBefore: b.gold || 0, goldAfter: u.gold || 0, bank: u.bank || 0,
      parcelsBefore: anchors(W0, u.id), parcelsAfter: anchors(W1, u.id), cellsBefore: cells(W0, u.id), cellsAfter: cells(W1, u.id),
      shops: world.plotsOf(W1, u.id).filter((p) => p.kind === 'shop').map((p) => (p.title || '') + '[' + p.bld + ':' + p.shopType + ' ' + (p.size || 1) + '格]')
    };
    if (u.gold % 1) warn.push(u.name + ' 金币不是整数');
    if (r.cellsAfter && r.cellsAfter < r.cellsBefore * 4 && W0.w * 2 === W1.w) warn.push(u.name + ' 有地被新路占了一部分（已按比例退钱）');
    return r;
  });
  W1.plots.forEach((p, i) => {
    if (!p || !p.owner) return;
    if (!after.users.some((u) => u.id === p.owner)) warn.push('格子 ' + p.x + ',' + p.y + ' 的主人已不存在');
    const a = W1.part && W1.part[i] >= 0 ? W1.part[i] : i;
    if (a === i && p.size && p.size !== world.parcelCells(W1, i).length) warn.push('地块 ' + p.x + ',' + p.y + ' 格数对不上');
  });
  const sum = (l, k) => l.reduce((x, u) => x + (u[k] || 0), 0);
  const report = {
    at: new Date().toISOString(), mapBefore: (W0.version || 1) + ' ' + W0.w + 'x' + W0.h, mapAfter: W1.version + ' ' + W1.w + 'x' + W1.h,
    users: users.length, goldBefore: sum(users, 'goldBefore'), goldAfter: sum(users, 'goldAfter'),
    refunds: (after.townLog || []).filter((l) => /地图升级/.test(l.text)).map((l) => l.text),
    warnings: warn, detail: users
  };
  fs.writeFileSync(path.join(ROOT, 'data-migrated.json'), JSON.stringify(after));
  fs.writeFileSync(path.join(ROOT, 'migrate-report.json'), JSON.stringify(report, null, 2));
  console.log('迁移演练：' + report.mapBefore + ' → ' + report.mapAfter + '，' + report.users + ' 人，金币 ' + report.goldBefore + ' → ' + report.goldAfter
    + '，退款 ' + report.refunds.length + ' 笔，警告 ' + warn.length + ' 条。详见 migrate-report.json');
  process.exit(0);
}

server.listen(PORT, LISTEN_HOST, () => {
  const claimed = db.users.filter((u) => u.claimed).length;
  console.log('salon app listening on ' + PORT);
  console.log('users: ' + db.users.length + ' (claimed ' + claimed + '), posts: ' + db.posts.length);
  // 首次生成账号的 ID 和会话密钥在 Worker 接收请求前持久化。
  if (newBetaDb) {
    if (!persist()) throw new Error('V3 内测库初始化失败');
  } else save();
  if (WAR_V3_LOCAL) {
    console.log('V3 商会战争 http://' + LISTEN_HOST + ':' + PORT + '/war-v3/');
    return;
  }
  // 源码自动同步到 GitHub（AUTOSYNC=0 可关）
  try { require('./scripts/autosync').start(); } catch (e) { console.log('[autosync] 启动失败：' + e.message); }
});

// 每小时检查一次，跨天后补当天的快照（当天无人操作也有）
setInterval(maybeSnapshot, 3600 * 1000).unref();

/* ---------------- GitHub 异地备份（配置 backup-config.json 后生效） ---------------- */
let ghBusy = false;
let ghLast = null;

function githubBackup(force) {
  if (WAR_V3_LOCAL) return Promise.resolve({ ok: true, skipped: true });
  if (ghBusy) return Promise.resolve({ ok: false, busy: true });
  ghBusy = true;
  let p;
  try {
    p = require('./scripts/github-backup').run(force ? { force: true } : undefined);
  } catch (e) {
    ghBusy = false;
    ghLast = { ok: false, error: e.message, at: Date.now() };
    return Promise.resolve(ghLast);
  }
  return p.then((r) => {
    if (r.skipped) {
      ghLast = { ok: true, skipped: true, reason: r.reason, at: Date.now() };
    } else {
      console.log('[backup] ' + r.day + ' ' + (r.size / 1024).toFixed(1) + ' KB');
      ghLast = { ok: true, day: r.day, size: r.size, commit: r.commit, at: Date.now() };
    }
    return ghLast;
  }).catch((e) => {
    console.error('[backup] failed: ' + e.message);
    ghLast = { ok: false, error: e.message, at: Date.now() };
    return ghLast;
  }).then((r) => {
    ghBusy = false;
    return r;
  });
}
setTimeout(() => githubBackup(), 15000).unref();
setInterval(() => githubBackup(), 3600 * 1000).unref();

/* ---------------- 巡检：15 分钟一次，每小时顺带查一次公网 ---------------- */
let wdTick = 0;
function wdRun() {
  if (WAR_V3_LOCAL) return;
  wdTick++;
  try {
    require('./scripts/watchdog').run({ public: wdTick % 4 === 1 }).catch(() => {});
  } catch (e) {}
}
setTimeout(wdRun, 20000).unref();
setInterval(wdRun, 15 * 60 * 1000).unref();

/* ---------------- 每日巡检：每天 04:00 出一份日报，写 logs/daily ---------------- */
const WD_DAILY_HOUR = 4;
const WD_DAILY_MARK = path.join(ROOT, 'logs', 'daily', '.last');

function wdDailyRun(tag) {
  const wd = require('./scripts/watchdog');
  return wd.daily().then((r) => {
    try {
      fs.mkdirSync(path.dirname(WD_DAILY_MARK), { recursive: true });
      fs.writeFileSync(WD_DAILY_MARK, r.day);
    } catch (e) {}
    console.log('daily watch ' + r.day + ' ' + (r.ok ? 'OK' : 'FAIL') + ' ' + r.summary);
    return r;
  }).catch((e) => {
    console.error('daily watch failed', e && e.message);
    return null;
  });
}

// 每 10 分钟看一眼：过了当天 04:00 且今天还没出过日报，就补一份
function wdDailyCheck() {
  if (WAR_V3_LOCAL) return;
  try {
    const key = dateKey();
    let last = '';
    try { last = fs.readFileSync(WD_DAILY_MARK, 'utf8').trim(); } catch (e) {}
    if (last === key) return;
    const hour = Number(new Date(Date.now() + 8 * 3600000).toISOString().slice(11, 13));
    if (hour < WD_DAILY_HOUR) return;
    wdDailyRun('auto');
  } catch (e) {}
}
setTimeout(wdDailyCheck, 90 * 1000).unref();
setInterval(wdDailyCheck, 10 * 60 * 1000).unref();

process.on('SIGTERM', () => { flush(); process.exit(0); });
process.on('SIGINT', () => { flush(); process.exit(0); });

