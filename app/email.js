'use strict';
/* 邮箱验证：新用户注册验证、老用户绑定、忘记密码找回。走 Resend 发信。
 *
 * 开关：RESEND_API_KEY（Worker 机密）和 EMAIL_FROM（发件人，比如「古镇 <noreply@jingziguan.vip>」）都有才开。
 * 「必须验证」只在第一封信真正发出去之后才打开（sys.ok）：域名还没在 Resend 验证好时，注册不会被卡死。
 *
 * Resend 免费额度：每天 100 封、每月 3000 封。这里封顶每天 90、每月 2800，留余量给重发。
 * 验证码 6 位、10 分钟有效、最多错 5 次；同一邮箱 60 秒才能再发、每天最多 5 封；同一个 IP 每天最多 10 封。
 * 码只存哈希；邮箱地址只给本人看，管理员看到的是打码后的。
 */
const crypto = require('crypto');

const RULE = { ttl: 10 * 60000, tries: 5, gap: 60000, perAddr: 5, perIp: 10, perDay: 90, perMonth: 2800, timeout: 15000 };
const PURPOSE = {
  reg: { subject: '注册验证码', title: '注册验证', line: '您正在注册古镇账号，验证码如下：' },
  bind: { subject: '绑定邮箱验证码', title: '绑定邮箱', line: '您正在为古镇账号绑定此邮箱，验证码如下：' },
  reset: { subject: '重置密码验证码', title: '重置密码', line: '您正在重置古镇账号的密码，验证码如下：' }
};

module.exports = function (D) {
  const db = () => D.getDb();
  const key = () => process.env.RESEND_API_KEY || '';
  const from = () => process.env.EMAIL_FROM || '';
  const origin = () => String((D.origin && D.origin()) || 'https://jingziguan.vip').replace(/\/$/, '');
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

  // 邮件正文：表格布局 + 内联样式（各家邮箱客户端都认）。
  // 头图（远山、屋脊、江水）和图标放在站点 /assets 下；邮箱默认不显示图片时，文字照样完整
  function html(code, p) {
    const F = "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;";
    const SERIF = "font-family:'Songti SC','STSong','Noto Serif SC','SimSun',serif;";
    const A = origin() + '/assets/';
    return '<!doctype html><html><body style="margin:0;padding:0;background:#f2ece0">'
      + '<div style="display:none;max-height:0;overflow:hidden;opacity:0">验证码 ' + code + '，10 分钟内有效。</div>'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2ece0"><tr><td align="center" style="padding:28px 12px">'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:460px;background:#fffdf8;border:1px solid #e6dac3;border-radius:16px;overflow:hidden">'
      // 头图
      + '<tr><td style="background:#f1e3c4;line-height:0;font-size:0"><img src="' + A + 'mail-banner.png" width="460" alt="" style="display:block;width:100%;max-width:460px;height:auto;border:0"></td></tr>'
      // 图标 + 古镇 + 印章
      + '<tr><td style="padding:22px 28px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>'
      + '<td width="40" style="vertical-align:middle"><img src="' + A + 'jzg-mark-2x.png" width="36" height="36" alt="古镇" style="display:block;border:0;border-radius:9px"></td>'
      + '<td style="vertical-align:middle;padding-left:10px;' + SERIF + 'font-size:20px;font-weight:700;letter-spacing:4px;color:#2f3c40">古镇</td>'
      + '<td align="right" style="vertical-align:middle"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="' + SERIF + 'border:1.5px solid #b5452f;border-radius:4px;color:#b5452f;font-size:12px;line-height:1.15;padding:4px 5px;text-align:center;font-weight:700">验<br>证</td></tr></table></td>'
      + '</tr></table></td></tr>'
      // 标题、说明
      + '<tr><td style="padding:18px 28px 0;' + F + 'font-size:18px;font-weight:700;color:#2b2520">' + p.title + '</td></tr>'
      + '<tr><td style="padding:8px 28px 0;' + F + 'font-size:14px;line-height:1.7;color:#5c5249">' + p.line + '</td></tr>'
      // 验证码：一整串，能长按复制、手机能自动识别
      + '<tr><td style="padding:16px 28px 0"><div style="' + F + 'background:#f3f6f2;border:1px solid #d9e4dc;border-left:4px solid #3d6b5c;border-radius:10px;padding:16px 0;text-align:center;font-size:32px;font-weight:700;letter-spacing:10px;text-indent:10px;color:#24443a">' + code + '</div></td></tr>'
      + '<tr><td style="padding:12px 28px 0;' + F + 'font-size:13px;line-height:1.7;color:#7a6f63">验证码 10 分钟内有效，仅可使用一次，请勿告知他人。</td></tr>'
      // 页脚
      + '<tr><td style="padding:22px 28px 0"><div style="height:1px;background:#eee5d4;font-size:0;line-height:0">&nbsp;</div></td></tr>'
      + '<tr><td style="padding:14px 28px 22px;' + F + 'font-size:12px;line-height:1.7;color:#a39888">如非本人操作，请忽略本邮件。<br>本邮件由系统自动发送，请勿回复。</td></tr>'
      + '</table>'
      + '<div style="' + F + 'font-size:11.5px;color:#b3a898;margin-top:14px;letter-spacing:1px">古镇 · ' + origin().replace(/^https?:\/\//, '') + '</div>'
      + '</td></tr></table></body></html>';
  }

  async function post(to, code, p) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), RULE.timeout) : null;
    try {
      const r = await fetch(base() + '/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: from(), to: [to], subject: '【古镇】' + p.subject + '：' + code,
          html: html(code, p),
          text: '古镇 · ' + p.title + '\n\n' + p.line + code + '\n\n验证码 10 分钟内有效，仅可使用一次，请勿告知他人。\n如非本人操作，请忽略本邮件。'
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
