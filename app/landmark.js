/* 地标互动：每个地标都能点进去做一件事。
 * 城隍庙祈福、卫生院看诊、小学捐资（功德榜）、客车站打零工、会馆留言墙、界碑打卡。
 * 钱的去向：玩家付的进镇政府金库；发给玩家的从金库出，金库没钱就不发。每日次数按北京时间换天。
 */
const HALLS = { shanshan: 1, yuwang: 1, wanshou: 1, pinglang: 1, henan: 1 };
const RULE = {
  pray: { cost: 20 },                              // 祈福：每天 1 次
  clinic: { per: 2, min: 10 },                     // 看诊：每点饱食 2 金币，至少 10
  donate: { min: 10, max: 1000000 },               // 捐资
  work: { pay: 25, perDay: 3, gap: 30 * 60000 },   // 打零工：每天 3 次，间隔 30 分钟
  board: { len: 40, keep: 30 },                    // 留言：40 字，每馆留最近 30 条，每人每天每馆 1 条
  sign: { pay: 5 }                                 // 界碑打卡：每天 1 次
};
// 祈福签：按权重抽；期望到手和香火钱大致相当
const SIGNS = [
  { k: 'none', w: 45, name: '平签', text: '心诚则灵' },
  { k: 'gold', w: 35, name: '财运签', text: '小有进账' },
  { k: 'food', w: 15, name: '口福签', text: '今日吃饱' },
  { k: 'big', w: 5, name: '上上签', text: '财神到' }
];

module.exports = function (D) {
  // D: getDb, save, json, withBody, book, ledger, treasury(), dateKey, worldPayload
  const db = () => D.getDb();
  function store() {
    const d = db();
    if (!d.lm || typeof d.lm !== 'object') d.lm = {};
    if (!d.lm.donate || typeof d.lm.donate !== 'object') d.lm.donate = {};
    if (!d.lm.boards || typeof d.lm.boards !== 'object') d.lm.boards = {};
    return d.lm;
  }
  // 今天的次数
  function day(u) {
    const dk = D.dateKey(Date.now());
    if (!u.lm || u.lm.d !== dk) u.lm = { d: dk, signDays: (u.lm && u.lm.signDays) || 0 };
    return u.lm;
  }
  const nameOf = (id) => { const u = db().users.find((x) => x.id === id); return u ? u.name : '已注销'; };
  // 从金库发钱：不够就不发
  function payFromTreasury(u, n, cat, note) {
    if (D.treasury() < n) return false;
    D.ledger(cat, -n, note);
    u.gold = (u.gold || 0) + n; D.book(u, 'in', 'reward', n, note);
    return true;
  }
  function charge(u, n, cat, note) {
    u.gold -= n; D.book(u, 'out', 'other', n, note); D.ledger(cat, n, note);
  }

  // 给前端：我今天做过什么、规则
  function payload(me) {
    if (!me) return { rule: RULE };
    const t = day(me);
    return { rule: RULE, pray: !!t.pray, work: t.work || 0, workAt: t.workAt || 0, sign: !!t.sign, signDays: t.signDays || 0, donated: store().donate[me.id] || 0, notes: t.notes || {} };
  }

  function route(req, res, p, method, me) {
    const json = D.json, now = Date.now();
    const bad = (msg, code) => json(res, code || 400, { error: msg });
    const ok = (msg, extra) => json(res, 200, Object.assign({ ok: true, msg: msg, town: D.worldPayload(me) }, extra || {}));
    const t = day(me);

    /* 城隍庙：祈福 */
    if (p === '/api/lm/pray' && method === 'POST') {
      if (t.pray) return bad('今天已祈福');
      if ((me.gold || 0) < RULE.pray.cost) return bad('香火钱 ' + RULE.pray.cost + '，金币不够');
      charge(me, RULE.pray.cost, 'fee', '城隍庙香火');
      t.pray = 1;
      let r = Math.random() * SIGNS.reduce((a, s) => a + s.w, 0), sign = SIGNS[0];
      for (const s of SIGNS) { if ((r -= s.w) < 0) { sign = s; break; } }
      let got = '';
      if (sign.k === 'gold' || sign.k === 'big') {
        const n = sign.k === 'big' ? 150 : 20 + Math.floor(Math.random() * 41);
        if (payFromTreasury(me, n, 'reward', '城隍庙' + sign.name)) got = '+' + n + ' 金币';
        else sign = SIGNS[0];
      } else if (sign.k === 'food') { me.hunger = 100; got = '饱食回满'; }
      D.save();
      return ok(sign.name + '：' + sign.text + (got ? '，' + got : ''), { sign: { name: sign.name, text: sign.text, got: got } });
    }

    /* 卫生院：看诊，把饱食补满 */
    if (p === '/api/lm/clinic' && method === 'POST') {
      const h = Math.round(me.hunger == null ? 100 : me.hunger);
      if (h >= 100) return bad('身体很好，不用看');
      const cost = Math.max(RULE.clinic.min, (100 - h) * RULE.clinic.per);
      if ((me.gold || 0) < cost) return bad('诊费 ' + cost + '，金币不够');
      charge(me, cost, 'fee', '卫生院诊费');
      me.hunger = 100;
      D.save();
      return ok('看好了，饱食回满，诊费 ' + cost);
    }

    /* 第一小学：捐资助学，累计上功德榜 */
    if (p === '/api/lm/donate' && method === 'POST') return D.withBody(req, res, (b) => {
      const n = Math.floor(Number(b.amount));
      if (!(n >= RULE.donate.min && n <= RULE.donate.max)) return bad('至少捐 ' + RULE.donate.min);
      if ((me.gold || 0) < n) return bad('金币不够');
      charge(me, n, 'donate', '捐资助学');
      const s = store(); s.donate[me.id] = (s.donate[me.id] || 0) + n;
      D.save();
      ok('捐了 ' + n + '，累计 ' + s.donate[me.id]);
    });
    if (p === '/api/lm/donors' && method === 'GET') {
      const dn = store().donate;
      const top = Object.keys(dn).map((id) => ({ name: nameOf(id), total: dn[id], me: id === me.id })).sort((a, b) => b.total - a.total).slice(0, 20);
      return json(res, 200, { ok: true, top: top, mine: dn[me.id] || 0 });
    }

    /* 客车站：打零工 */
    if (p === '/api/lm/work' && method === 'POST') {
      if ((t.work || 0) >= RULE.work.perDay) return bad('今天的活干完了');
      const wait = (t.workAt || 0) + RULE.work.gap - now;
      if (wait > 0) return bad('歇 ' + Math.ceil(wait / 60000) + ' 分钟再来');
      if (!payFromTreasury(me, RULE.work.pay, 'wage', '车站零工')) return bad('车站今天没活');
      t.work = (t.work || 0) + 1; t.workAt = now;
      D.save();
      return ok('搬了一趟行李，+' + RULE.work.pay + ' 金币');
    }

    /* 界碑：打卡 */
    if (p === '/api/lm/sign' && method === 'POST') {
      if (t.sign) return bad('今天已打卡');
      t.sign = 1; t.signDays = (t.signDays || 0) + 1;
      const paid = payFromTreasury(me, RULE.sign.pay, 'reward', '界碑打卡');
      D.save();
      return ok('一脚踏三省，第 ' + t.signDays + ' 天' + (paid ? '，+' + RULE.sign.pay + ' 金币' : ''));
    }

    /* 会馆：留言墙 */
    if (p === '/api/lm/board' && method === 'GET') {
      const id = String(new URL(req.url, 'http://x').searchParams.get('id') || '');
      if (!HALLS[id]) return bad('这里没有留言墙', 404);
      const list = (store().boards[id] || []).slice().reverse().map((n) => ({ id: n.id, name: nameOf(n.uid), text: n.text, at: n.at, mine: n.uid === me.id }));
      return json(res, 200, { ok: true, list: list, wrote: !!(t.notes && t.notes[id]), admin: !!me.isAdmin });
    }
    if (p === '/api/lm/board' && method === 'POST') return D.withBody(req, res, (b) => {
      const id = String(b.id || '');
      if (!HALLS[id]) return bad('这里没有留言墙', 404);
      const s = store(), list = s.boards[id] = s.boards[id] || [];
      if (b.del) {
        const i = list.findIndex((n) => n.id === String(b.del));
        if (i < 0) return bad('已经没了', 404);
        if (list[i].uid !== me.id && !me.isAdmin) return bad('只能删自己的', 403);
        list.splice(i, 1); D.save();
        return json(res, 200, { ok: true, msg: '删了' });
      }
      const text = D.clean(b.text, RULE.board.len);
      if (!text) return bad('写点什么');
      t.notes = t.notes || {};
      if (t.notes[id]) return bad('今天在这里留过言了');
      t.notes[id] = 1;
      list.push({ id: 'b' + now.toString(36) + Math.random().toString(36).slice(2, 6), uid: me.id, text: text, at: now });
      if (list.length > RULE.board.keep) list.splice(0, list.length - RULE.board.keep);
      D.save();
      json(res, 200, { ok: true, msg: '留言了' });
    });

    return bad('not found', 404);
  }

  // 删号：留言、功德一起清
  function onDelete(uid) {
    const s = store();
    delete s.donate[uid];
    Object.keys(s.boards).forEach((k) => { s.boards[k] = s.boards[k].filter((n) => n.uid !== uid); });
  }

  return { route, payload, onDelete, RULE, HALLS };
};
