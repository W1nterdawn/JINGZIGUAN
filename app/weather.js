/* 小镇天气：一天分 6 段（每 4 小时一段），每段随机一种天气，全镇看到的一样。
 * 按季节（北京时间月份）定概率；上一段的天气更容易延续（不会晴雨晴雨来回跳）。
 * 只按时间算，不用存：给同一个时刻，谁算都一样。
 */
const KINDS = {
  sun: { name: '晴', icon: '☀' },
  cloud: { name: '多云', icon: '⛅' },
  rain: { name: '小雨', icon: '🌧' },
  snow: { name: '雪', icon: '❄' }
};
const BLOCK = 4 * 3600000;
// 各月的概率（晴、多云、雨、雪）：冬天下雪，夏天多雨不下雪
function season(month) {
  if (month === 12 || month <= 2) return { sun: 35, cloud: 30, rain: 8, snow: 27 };
  if (month === 11 || month === 3) return { sun: 40, cloud: 30, rain: 18, snow: 12 };
  if (month >= 6 && month <= 8) return { sun: 42, cloud: 25, rain: 33, snow: 0 };
  return { sun: 45, cloud: 30, rain: 25, snow: 0 };
}
function rnd(seed) { let s = (seed * 2654435761) % 2147483647; if (s <= 0) s += 2147483646; s = s * 16807 % 2147483647; return s / 2147483647; }
const blockOf = (t) => Math.floor((t + 8 * 3600000) / BLOCK);
function monthOf(b) { return new Date(b * BLOCK).getUTCMonth() + 1; }   // b 已按北京时间算
function pick(b, prev) {
  const w = Object.assign({}, season(monthOf(b)));
  if (prev && w[prev] > 0) w[prev] *= 2.2;                            // 上一段的天气更容易延续
  const sum = Object.keys(w).reduce((a, k) => a + w[k], 0);
  let r = rnd(b * 31 + 7) * sum;
  for (const k of Object.keys(w)) { if ((r -= w[k]) < 0) return k; }
  return 'sun';
}
// 从 6 段前开始往后推（带延续），得到这一段的天气
function kindAt(t) {
  const b = blockOf(t);
  let k = null;
  for (let i = b - 6; i <= b; i++) k = pick(i, k);
  return k;
}
function at(t) {
  t = t || Date.now();
  const k = kindAt(t), b = blockOf(t), until = (b + 1) * BLOCK - 8 * 3600000;
  return { k: k, name: KINDS[k].name, icon: KINDS[k].icon, until: until, next: KINDS[kindAt(until + 1)].name };
}
module.exports = { at, kindAt, KINDS, BLOCK, season };
