'use strict';
// 邮箱验证：发码、核对、过期、错几次作废、冷却、每天封顶、第一封发成功才「必须验证」、打码
const test = require('node:test');
const assert = require('node:assert/strict');
const dateKey = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);

function fixture(opts) {
  opts = opts || {};
  process.env.RESEND_API_KEY = 'k';
  process.env.EMAIL_FROM = '荆紫关 <noreply@example.com>';
  delete process.env.RESEND_TEST_BASE;
  const db = { users: [{ id: 'a', claimed: true, email: 'old@qq.com' }, { id: 'b', claimed: true }] };
  const sent = [];
  globalThis.fetch = async (url, o) => {
    const body = JSON.parse(o.body);
    sent.push({ url, auth: o.headers.Authorization, body });
    if (opts.fail) return { ok: false, status: 403, json: async () => ({ message: 'The domain is not verified' }) };
    return { ok: true, status: 200, json: async () => ({ id: 'x' }) };
  };
  const E = require('../email.js')({ getDb: () => db, save: () => {}, dateKey });
  const codeOf = (i) => /(\d{6})/.exec(sent[i == null ? sent.length - 1 : i].body.text)[1];
  return { db, E, sent, codeOf };
}

test('发码 → 核对：对了只能用一次；码只存哈希；发到 Resend 的格式对', async () => {
  const f = fixture();
  assert.equal(f.E.required(), false, '还没发成功过，不强制');
  const r = await f.E.send('reg', 'new@qq.com', { ip: '1.1.1.1' });
  assert.equal(r.ok, true);
  assert.equal(f.sent[0].url, 'https://api.resend.com/emails');
  assert.equal(f.sent[0].auth, 'Bearer k');
  assert.deepEqual(f.sent[0].body.to, ['new@qq.com']);
  const code = f.codeOf();
  assert.ok(!JSON.stringify(f.db.emailSys).includes(code), '库里不存明文码');
  assert.equal(f.E.required(), true, '第一封发成功后，注册必须验证');
  assert.ok(f.E.check('reg', 'new@qq.com', '000000').error || code === '000000');
  assert.equal(f.E.check('reg', 'new@qq.com', code).ok, true);
  assert.ok(f.E.check('reg', 'new@qq.com', code).error, '用过就作废');
});

test('错 5 次作废；过期作废；绑定码只认发码的那个账号', async () => {
  const f = fixture(), realNow = Date.now;
  try {
    await f.E.send('reg', 'x@qq.com');
    const code = f.codeOf();
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++) assert.ok(f.E.check('reg', 'x@qq.com', wrong).error);
    assert.ok(f.E.check('reg', 'x@qq.com', code).error, '错满 5 次，对的也不认了');
    let now = realNow(); Date.now = () => now;
    await f.E.send('bind', 'y@qq.com', { uid: 'b' });
    const c2 = f.codeOf();
    assert.ok(f.E.check('bind', 'y@qq.com', c2, 'a').error, '别的账号拿不走');
    now += 11 * 60000;
    assert.ok(f.E.check('bind', 'y@qq.com', c2, 'b').error, '10 分钟过期');
  } finally { Date.now = realNow; }
});

test('同一邮箱 60 秒冷却、每天 5 封；全站每天 90 封封顶', async () => {
  const f = fixture(), realNow = Date.now;
  try {
    let now = realNow(); Date.now = () => now;
    assert.equal((await f.E.send('reg', 'z@qq.com')).ok, true);
    assert.equal((await f.E.send('reg', 'z@qq.com')).status, 429, '60 秒内不能再发');
    for (let i = 0; i < 4; i++) { now += 61000; assert.equal((await f.E.send('reg', 'z@qq.com')).ok, true); }
    now += 61000;
    assert.equal((await f.E.send('reg', 'z@qq.com')).status, 429, '一个邮箱每天 5 封');
    f.db.emailSys.day.n = 90;
    assert.equal((await f.E.send('reg', 'w@qq.com')).status, 429, '全站每天 90 封');
  } finally { Date.now = realNow; }
});

test('Resend 拒发（域名没验证）：不算成功、不强制验证、记下原因给管理员看', async () => {
  const f = fixture({ fail: true });
  const r = await f.E.send('reg', 'n@qq.com');
  assert.equal(r.status, 502);
  assert.equal(f.E.required(), false);
  assert.equal(f.E.status().lastErr.status, 403);
  assert.ok(/not verified/.test(f.E.status().lastErr.msg));
  assert.ok(f.E.check('reg', 'n@qq.com', '123456').error, '没发出去的码不存在');
});

test('没配 Key 或发件人：邮件功能关闭', async () => {
  const f = fixture();
  delete process.env.RESEND_API_KEY;
  assert.equal(f.E.on(), false);
  assert.equal((await f.E.send('reg', 'a@qq.com')).status, 503);
  process.env.RESEND_API_KEY = 'k';
});

test('邮箱格式、归一化、打码；管理员状态里没有任何人的邮箱', () => {
  const f = fixture();
  assert.equal(f.E.norm('  Abc@QQ.com '), 'abc@qq.com');
  assert.ok(f.E.valid('a.b+c@mail.qq.com'));
  ['a@b', 'a b@qq.com', '@qq.com', 'x@qq.c', '<a>@qq.com'].forEach((e) => assert.ok(!f.E.valid(e), e));
  assert.equal(f.E.mask('zhangsan@qq.com'), 'z***n@qq.com');
  assert.equal(f.E.mask('ab@qq.com'), 'a*@qq.com');
  assert.equal(f.E.owner('old@qq.com').id, 'a');
  assert.ok(!JSON.stringify(f.E.status()).includes('old@qq.com'));
  assert.equal(f.E.status().bound, 1);
});
