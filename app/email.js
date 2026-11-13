'use strict';
/* 邮箱验证：新用户注册验证、老用户绑定、忘记密码找回。走 Resend 发信。
 *
 * 开关：RESEND_API_KEY（Worker 机密）和 EMAIL_FROM（发件人，比如「荆紫关 <noreply@jingziguan.vip>」）都有才开。
 * 「必须验证」只在第一封信真正发出去之后才打开（sys.ok）：域名还没在 Resend 验证好时，注册不会被卡死。
 *
 * Resend 免费额度：每天 100 封、每月 3000 封。这里封顶每天 90、每月 2800，留余量给重发。
 * 验证码 6 位、10 分钟有效、最多错 5 次；同一邮箱 60 秒才能再发、每天最多 5 封；同一个 IP 每天最多 10 封。
 * 码只存哈希；邮箱地址只给本人看，管理员看到的是打码后的。
 */
const crypto = require('crypto');

const RULE = { ttl: 10 * 60000, tries: 5, gap: 60000, perAddr: 5, perIp: 10, perDay: 90, perMonth: 2800, timeout: 15000 };
const PURPOSE = {
  reg: { subject: '注册验证码', line: '你正在注册荆紫关小镇账号' },
  bind: { subject: '绑定邮箱验证码', line: '你正在给荆紫关小镇账号绑定这个邮箱' },
  reset: { subject: '找回密码验证码', line: '你正在找回荆紫关小镇账号的密码' }
};

module.exports = function (D) {
  const db = () => D.getDb();
  const key = () => process.env.RESEND_API_KEY || '';
  const from = () => process.env.EMAIL_FROM || '';
  const on = () => !!(key() && from());
  // 只给本地测试接假的 Resend；线上（CF_DEPLOY）不认这个变量
  const base = () => (process.env.RESEND_TEST_BASE && !process.env.CF_DEPLOY ? process.env.RESEND_TEST_BASE.replace(/\/$/, '') : 'https://api.resend.com');
  const ipDay = new Map();   // 只在内存里：重启清零也没关系

  function sys() {
    const d = db();
    if (!d.emailSys || typeof d.emailSys !== 'object') d.emailSys = {};
    const s = d.emailSys;
    if (!s.salt) s.salt = crypto.randomBytes(16).toString('hex');
    if (!s.codes || typeof s.codes !== 'object') s.codes = {};
    if (!s.addr || typeof s.addr !== 'object') s.addr = {};
    return s;
  }
  const required = () => on() && !!sys().ok;
  const today = () => D.dateKey(Date.now());
  const month = () => today().slice(0, 7);

  function norm(e) { return String(e || '').trim().toLowerCase(); }
  function valid(e) { return e.length <= 100 && /^[^\s@"'<>]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e); }
  function mask(e) {
    if (!e) return '';
    const i = e.indexOf('@');
    if (i < 1) return '***';
    const name = e.slice(0, i);
    return (name.length <= 2 ? name[0] + '*' : name[0] + '***' + name[name.length - 1]) + e.slice(i);
  }
  function owner(e) { return (db().users || []).find((u) => u.email === e) || null; }
  function hash(code) { return crypto.createHmac('sha256', sys().salt).update(String(code)).digest('hex'); }

  // 过期的码顺手清掉，免得越攒越多
  function sweep(now) {
    const s = sys();
    Object.keys(s.codes).forEach((k) => { if (s.codes[k].exp < now) delete s.codes[k]; });
    const d = today();
    Object.keys(s.addr).forEach((k) => { if (s.addr[k].d !== d) delete s.addr[k]; });
  }

  function html(code, p) {
    return '<div style="font-family:-apple-system,BlinkMacSystemFont,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;max-width:440px;margin:0 auto;padding:28px 24px;color:#3a2a1c">'
      + '<div style="font-size:18px;font-weight:800;letter-spacing:1px;color:#8a3a26">荆紫关</div>'
      + '<p style="font-size:14px;line-height:1.7;margin:18px 0 6px">' + p.line + '，验证码是：</p>'
      + '<div style="font-size:34px;font-weight:900;letter-spacing:8px;padding:14px 0;color:#1f7457">' + code + '</div>'
      + '<p style="font-size:13px;line-height:1.7;color:#8b7b66;margin:6px 0 0">10 分钟内有效。不是你本人操作的话，忽略这封邮件就行，账号不会有变化。</p>'
      + '</div>';
  }

  async function post(to, code, p) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), RULE.timeout) : null;
    try {
      const r = await fetch(base() + '/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: from(), to: [to], subject: '荆紫关 · ' + p.subject + ' ' + code,
          html: html(code, p),
          text: p.line + '，验证码：' + code + '\n10 分钟内有效。不是你本人操作的话，忽略这封邮件就行。'
        }),
        signal: ctl ? ctl.signal : undefined
      });
      if (r.ok) return { ok: true };
      let msg = '';
      try { const j = await r.json(); msg = String((j && (j.message || j.name)) || ''); } catch (e) { /* 读不出来就算了 */ }
      return { ok: false, status: r.status, msg: msg.slice(0, 160) };
    } catch (e) {
      return { ok: false, status: 0, msg: String((e && e.name) || 'error') };
    } finally { if (timer) clearTimeout(timer); }
  }

  /* 发验证码。purpose: reg | bind | reset；uid 只在 bind 时有（码和账号绑在一起）。
   * 返回 Promise<{ ok } | { error, status }> */
  async function send(purpose, email, opts) {
    opts = opts || {};
    const p = PURPOSE[purpose];
    if (!p) return { error: '不认识的操作', status: 400 };
    if (!on()) return { error: '邮件服务还没开通', status: 503 };
    const s = sys(), now = Date.now(), k = purpose + ':' + email;
    sweep(now);
    const old = s.codes[k];
    if (old && now - old.sentAt < RULE.gap) return { error: '刚发过，' + Math.ceil((RULE.gap - (now - old.sentAt)) / 1000) + ' 秒后再发', status: 429 };
    const a = s.addr[email] || { d: today(), n: 0 };
    if (a.n >= RULE.perAddr) return { error: '这个邮箱今天收到的验证码太多了，明天再试', status: 429 };
    if (opts.ip) {
      const ik = opts.ip + '|' + today(), n = ipDay.get(ik) || 0;
      if (n >= RULE.perIp) return { error: '今天发得太多了，明天再试', status: 429 };
      ipDay.set(ik, n + 1);
      if (ipDay.size > 5000) ipDay.clear();
    }
    if (!s.day || s.day.d !== today()) s.day = { d: today(), n: 0 };
    if (!s.month || s.month.m !== month()) s.month = { m: month(), n: 0 };
    if (s.day.n >= RULE.perDay || s.month.n >= RULE.perMonth) return { error: '今天的验证邮件发完了，明天再试', status: 429 };

    const code = String(crypto.randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, '0');
    const r = await post(email, code, p);
    if (!r.ok) {
      s.lastErr = { at: Date.now(), status: r.status, msg: r.msg };
      D.save();
      return { error: '验证邮件没发出去，稍后再试', status: 502 };
    }
    s.codes[k] = { h: hash(code), exp: Date.now() + RULE.ttl, tries: 0, sentAt: Date.now(), uid: opts.uid || null };
    a.n++; s.addr[email] = a;
    s.day.n++; s.month.n++;
    if (!s.ok) s.ok = Date.now();   // 第一封信发成功：从此注册必须验证邮箱
    s.lastOk = Date.now();
    D.save();
    return { ok: true };
  }

  // 核对验证码：对了就作废这个码（一个码只能用一次）
  function check(purpose, email, code, uid) {
    const s = sys(), k = purpose + ':' + email, rec = s.codes[k], now = Date.now();
    if (!rec || rec.exp < now) { if (rec) delete s.codes[k]; return { error: '验证码过期了，重新发一个' }; }
    if (purpose === 'bind' && rec.uid !== uid) return { error: '验证码不对' };
    if (rec.tries >= RULE.tries) { delete s.codes[k]; return { error: '错太多次了，重新发一个' }; }
    const got = hash(String(code || '').trim());
    if (got.length !== rec.h.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(rec.h))) {
      rec.tries++;
      D.save();
      return { error: rec.tries >= RULE.tries ? '错太多次了，重新发一个' : '验证码不对，还能试 ' + (RULE.tries - rec.tries) + ' 次' };
    }
    delete s.codes[k];
    D.save();
    return { ok: true };
  }

  // 给管理员看的状态（不含任何人的邮箱）
  function status() {
    const s = sys();
    return {
      on: on(), required: required(), from: from(),
      today: s.day && s.day.d === today() ? s.day.n : 0, month: s.month && s.month.m === month() ? s.month.n : 0,
      perDay: RULE.perDay, perMonth: RULE.perMonth,
      bound: (db().users || []).filter((u) => u.claimed && u.email).length, users: (db().users || []).filter((u) => u.claimed).length,
      lastOk: s.lastOk || 0, lastErr: s.lastErr || null
    };
  }

  return { RULE, on, required, norm, valid, mask, owner, send, check, status };
};
