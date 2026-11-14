/* 街坊来信：邮局每天给每个人送来几封街坊的信，只寄给你一个人。
 * - 故事线：同一个街坊连着几天来信（嫁闺女、开面馆、修船、学堂过冬、老汉生病），一步接一步，最后一封是请你吃席、送你东西
 * - 日常信：家里来客、腌咸菜、外地客人点名要……要一样货，几天内送到
 * - 交信：从仓库里拿货交给街坊，按行情的 1.3 倍给钱（金库出），人情 +1；同一个街坊人情越多给得越多（最多 1.6 倍）
 * - 过期：没按时送到，这封信就作废；故事线断了，街坊找别人帮了忙
 * - 伙计、托管都不会替你交信：要自己来
 * 每人存在 u.post 里：{ d: 今天, seq, list: [信], chain: { id, step, wait: 下一封哪天来 }, done: { 故事线: 'ok' | 'miss' }, rq: { 街坊: 人情 } }
 */
const RULE = { daily: 2, maxOpen: 5, mark: 1.3, perRq: 0.05, rqCap: 6, keepDone: 8, tickets: 2 };

// 故事线：每一步 { text, want: { 货: 数量 }, days: 几天内送到 }；最后一步没有 want，是「收下」/「赴宴」，给 gift
const CHAINS = {
  wed: { npc: '孙大娘', title: '孙大娘嫁闺女', steps: [
    { text: '后天闺女出嫁，摆酒的白萝卜还缺一大截，帮我凑 20 筐？', want: { radish: 20 }, days: 2 },
    { text: '萝卜收到了，真是帮了大忙！酒席还差道硬菜，想要 6 筐鸡蛋、2 扇猪肉。', want: { egg: 6, pork: 2 }, days: 2 },
    { text: '喜酒摆好了！你一定来吃席，喜糖给你留着呢。', gift: { hunger: 100, tickets: 2, rq: 2 }, act: '去吃喜酒', days: 2,
      done: '吃了一顿喜酒，饱饱的，孙大娘还塞给你两张福签券' }
  ] },
  noodle: { npc: '王掌柜', title: '王掌柜开面馆', steps: [
    { text: '老铺子想添个面馆，先送 10 筐番茄来熬汤底，我尝尝味道。', want: { tomato: 10 }, days: 2 },
    { text: '汤底成了！还想配点小菜，要 3 坛腌萝卜。', want: { pickle: 3 }, days: 3 },
    { text: '面馆后天开张，再备 15 筐白萝卜、5 筐鸡蛋。', want: { radish: 15, egg: 5 }, days: 2 },
    { text: '面馆开张啦！第一碗面请你吃，往后常来。', gift: { hunger: 100, tickets: 1, rq: 2, news: '王掌柜的面馆开张了，街坊们都去尝了第一碗面' }, act: '去吃面', days: 2,
      done: '吃了王掌柜的第一碗面，汤底是你送的番茄熬的' }
  ] },
  boat: { npc: '刘船工', title: '刘船工修船', steps: [
    { text: '船底漏了，下不了江。拿 8 筐玉米去换桐油补船，帮个忙？', want: { corn: 8 }, days: 2 },
    { text: '船补好了，想请木匠吃顿鱼，要 3 筐鲜鱼。码头那边能钓。', want: { fish: 3 }, days: 2 },
    { text: '船能下江了！今早打的鱼，给你留了两筐。', gift: { items: { fish: 2 }, rq: 2 }, act: '收下鲜鱼', days: 2,
      done: '刘船工送了你 2 筐鲜鱼' }
  ] },
  school: { npc: '周先生', title: '学堂过冬', steps: [
    { text: '天冷了，学堂的娃娃们中午要吃饭，想备 4 坛腌萝卜过冬。', want: { pickle: 4 }, days: 3 },
    { text: '过年想给娃娃们添个菜，要 2 挂腊鱼。', want: { lafish: 2 }, days: 3 },
    { text: '娃娃们写了感谢信贴在学堂墙上，第一个就是你的名字。', gift: { tickets: 2, rq: 3, news: '第一小学的娃娃们写了感谢信，谢谢街坊们帮学堂过冬' }, act: '去学堂看看', days: 2,
      done: '学堂墙上贴着娃娃们的感谢信，周先生送了你两张福签券' }
  ] },
  sick: { npc: '吴老汉', title: '吴老汉的老寒腿', steps: [
    { text: '老寒腿又犯了，躺了两天，想喝口番茄汤，要 5 筐番茄。', want: { tomato: 5 }, days: 2 },
    { text: '郎中说要补补身子，6 筐鸡蛋就够。', want: { egg: 6 }, days: 2 },
    { text: '好多了，能下地了！自家晒的菊花送你两捆，泡茶喝。', gift: { items: { chrys: 2 }, rq: 2 }, act: '收下菊花', days: 2,
      done: '吴老汉送了你 2 捆菊花' }
  ] }
};
const CHAIN_IDS = Object.keys(CHAINS);

// 日常信：谁、为什么、要什么（数量按 200~400 金币的行情折算）
const DAILY = [
  { npc: '冯婶', k: 'radish', why: '想腌一坛咸菜过冬' },
  { npc: '郑铁匠', k: 'corn', why: '家里喂的鸡没粮了' },
  { npc: '孙大娘', k: 'tomato', why: '孙子馋番茄炒蛋' },
  { npc: '赵货郎', k: 'egg', why: '外地客人点名要土鸡蛋' },
  { npc: '周先生', k: 'radish', why: '学堂食堂明天要做萝卜汤' },
  { npc: '王掌柜', k: 'tomato', why: '铺子里的番茄卖空了' },
  { npc: '刘船工', k: 'corn', why: '要带上船当干粮' },
  { npc: '冯婶', k: 'egg', why: '闺女坐月子要补身子' },
  { npc: '赵货郎', k: 'fish', why: '县城饭馆托我收丹江鲜鱼' },
  { npc: '郑铁匠', k: 'radish', why: '打铁出汗，想喝萝卜汤' },
  { npc: '吴老汉', k: 'chrys', why: '想给老伴坟前供一束菊花' },
  { npc: '赵货郎', k: 'berry', why: '城里人周末来摘草莓的没摘够' },
  { npc: '王掌柜', k: 'pickle', why: '面条的小菜没了' }
];

module.exports = function (D) {
  // D: getDb, save, json, withBody, dateKey, price(k), itemName(k), bu(k), ledger, book, treasury(), addTickets(u, n), townNote(t), worldPayload(me)
  const DAY = 864e5;
  const dayNo = (t) => Math.floor((t + 8 * 3600000) / DAY);          // 北京时间第几天
  const endOf = (n) => n * DAY + DAY - 8 * 3600000 - 1;                // 第 n 天的北京时间 23:59:59
  // 每人每天的随机：同一天、同一个人结果固定（刷新不会换信）
  function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; }
  const hash = (str) => { let h = 7; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return Math.abs(h); };

  function box(u) {
    if (!u.post || typeof u.post !== 'object') u.post = { d: '', seq: 0, list: [], chain: null, done: {}, rq: {} };
    const b = u.post;
    if (!Array.isArray(b.list)) b.list = [];
    b.done = b.done || {}; b.rq = b.rq || {};
    return b;
  }
  function valueOf(want) { return Object.keys(want || {}).reduce((a, k) => a + Math.max(1, D.price(k) || 0) * want[k], 0); }
  function mult(b, npc) { return RULE.mark + RULE.perRq * Math.min(RULE.rqCap, b.rq[npc] || 0); }
  function pay(b, l) { return l.want ? Math.round(valueOf(l.want) * mult(b, l.npc)) : 0; }

  // 一封故事线的信
  function chainLetter(b, id, step, now) {
    const c = CHAINS[id], s = c.steps[step];
    return { id: 'L' + (++b.seq) + now.toString(36).slice(-4), npc: c.npc, chain: id, step: step, steps: c.steps.length, title: c.title,
      text: s.text, want: s.want || null, gift: s.gift || null, act: s.act || '', at: now, due: endOf(dayNo(now) + (s.days || 2) - 1), state: 'open' };
  }
  function dailyLetter(b, tpl, now, r) {
    const p = Math.max(1, D.price(tpl.k) || 1), n = Math.max(1, Math.round((200 + r() * 200) / p));
    return { id: 'L' + (++b.seq) + now.toString(36).slice(-4), npc: tpl.npc, text: tpl.why + '，要 ' + n + ' ' + (D.bu(tpl.k) || '份') + D.itemName(tpl.k) + '，' + (r() < 0.5 ? '明天' : '后天') + '之前送来就行。',
      want: { [tpl.k]: n }, at: now, due: endOf(dayNo(now) + (r() < 0.5 ? 1 : 2)), state: 'open' };
  }

  // 每天第一次看：过期的作废、故事线往下走、送来今天的信
  function ensure(u, now) {
    now = now || Date.now();
    const b = box(u), dk = D.dateKey(now), today = dayNo(now);
    let ch = false;
    // 过期
    b.list.forEach((l) => {
      if (l.state === 'open' && now > l.due) {
        l.state = 'late'; ch = true; l.end = l.due;
        l.note = l.chain ? '没赶上，' + l.npc + '找别人帮了忙，这件事就算了' : '没赶上，' + l.npc + '去别处买了';
        if (l.chain && b.chain && b.chain.id === l.chain) { b.done[l.chain] = 'miss'; b.chain = null; }
      }
    });
    if (b.d === dk) { if (ch) trim(b); return ch; }
    b.d = dk; ch = true;
    const r = rng(hash(u.id + dk));
    // 故事线：没有进行中的就开一条没做过的（都做过了就重新轮一遍没做成的、再到全部）
    if (!b.chain) {
      let pool = CHAIN_IDS.filter((id) => !b.done[id]);
      if (!pool.length) pool = CHAIN_IDS.filter((id) => b.done[id] === 'miss');
      if (!pool.length) { b.done = {}; pool = CHAIN_IDS.slice(); }
      const id = pool[Math.floor(r() * pool.length)];
      b.chain = { id: id, step: 0, wait: today };
    }
    const c = b.chain, hasChain = b.list.some((l) => l.state === 'open' && l.chain === c.id);
    if (!hasChain && c.wait <= today && c.step < CHAINS[c.id].steps.length) b.list.push(chainLetter(b, c.id, c.step, now));
    // 日常信：每天 2 封，开着的信不超过 5 封
    const open = () => b.list.filter((l) => l.state === 'open').length;
    let guard = 0;
    for (let i = 0; i < RULE.daily && open() < RULE.maxOpen && guard++ < 10; i++) {
      const tpl = DAILY[Math.floor(r() * DAILY.length)];
      if (b.list.some((l) => l.state === 'open' && !l.chain && l.want && l.want[tpl.k])) { i--; continue; }
      b.list.push(dailyLetter(b, tpl, now, r));
    }
    trim(b);
    return ch;
  }
  // 只留开着的信 + 最近几封办完、过期的
  function trim(b) {
    const open = b.list.filter((l) => l.state === 'open'), old = b.list.filter((l) => l.state !== 'open').sort((x, y) => (y.end || y.due) - (x.end || x.due)).slice(0, RULE.keepDone);
    b.list = open.concat(old).sort((x, y) => x.at - y.at);
  }

  function view(u, now) {
    const b = box(u), bag = u.bag || {};
    return b.list.slice().reverse().map((l) => ({
      id: l.id, npc: l.npc, title: l.title || '', chain: !!l.chain, step: l.step, steps: l.steps, text: l.text, act: l.act || '', state: l.state, note: l.note || '',
      want: l.want ? Object.keys(l.want).map((k) => ({ k: k, n: l.want[k], have: bag[k] || 0 })) : null,
      pay: l.state === 'open' ? pay(b, l) : (l.paid || 0), gift: l.gift ? giftText(l.gift) : '', due: l.due, left: l.due - now, at: l.at
    }));
  }
  function giftText(g) {
    const out = [];
    if (g.hunger) out.push('吃饱一顿');
    Object.keys(g.items || {}).forEach((k) => out.push(g.items[k] + ' ' + (D.bu(k) || '份') + D.itemName(k)));
    if (g.tickets) out.push(g.tickets + ' 张福签券');
    return out.join('、');
  }
  // 给前端角标：开着的信几封、今天新来的几封
  function count(u, now) {
    now = now || Date.now();
    if (ensure(u, now)) D.save();
    const b = box(u), open = b.list.filter((l) => l.state === 'open');
    return { open: open.length, ready: open.filter((l) => !l.want || Object.keys(l.want).every((k) => ((u.bag || {})[k] || 0) >= l.want[k])).length };
  }

  function route(req, res, p, method, me) {
    const json = D.json, now = Date.now();
    const bad = (m, c) => json(res, c || 400, { error: m });
    if (p === '/api/lm/letters' && method === 'GET') {
      if (ensure(me, now)) D.save();
      const b = box(me);
      return json(res, 200, { ok: true, list: view(me, now), rq: Object.keys(b.rq).map((k) => ({ npc: k, n: b.rq[k], mult: Math.round(mult(b, k) * 100) / 100 })).sort((x, y) => y.n - x.n),
        chain: b.chain ? { title: CHAINS[b.chain.id].title, npc: CHAINS[b.chain.id].npc, step: b.chain.step, steps: CHAINS[b.chain.id].steps.length } : null,
        stories: CHAIN_IDS.map((id) => ({ title: CHAINS[id].title, npc: CHAINS[id].npc, state: b.done[id] || (b.chain && b.chain.id === id ? 'on' : '') })), rule: RULE });
    }
    if (p === '/api/lm/letters' && method === 'POST') return D.withBody(req, res, (body) => {
      ensure(me, now);
      const b = box(me), l = b.list.find((x) => x.id === String(body.id || ''));
      if (!l) return bad('这封信找不到了', 404);
      if (l.state !== 'open') return bad(l.state === 'late' ? '这封信已经过期了' : '这封信已经办完了');
      if (now > l.due) { ensure(me, now); D.save(); return bad('来晚了，这封信过期了'); }
      const bag = me.bag = me.bag || {};
      let msg = '';
      if (l.want) {
        const short = Object.keys(l.want).filter((k) => (bag[k] || 0) < l.want[k]);
        if (short.length) return bad('仓库里不够：' + short.map((k) => D.itemName(k) + ' 还差 ' + (l.want[k] - (bag[k] || 0))).join('、'));
        const gold = pay(b, l);
        if (D.treasury() < gold) return bad(l.npc + '今天手头紧（镇上金库见底了），过两天再来');
        Object.keys(l.want).forEach((k) => { bag[k] -= l.want[k]; if (!bag[k]) delete bag[k]; });
        D.ledger('wage', -gold, '街坊来信');
        me.gold = (me.gold || 0) + gold; D.book(me, 'in', 'contract', gold, '街坊来信 · ' + l.npc);
        l.paid = gold;
        b.rq[l.npc] = (b.rq[l.npc] || 0) + 1;
        msg = '送到了，' + l.npc + '给了 ' + gold + ' 金币，人情 +1';
      } else {
        const g = l.gift || {};
        if (g.hunger) me.hunger = Math.max(me.hunger || 0, g.hunger);
        Object.keys(g.items || {}).forEach((k) => { bag[k] = (bag[k] || 0) + g.items[k]; });
        if (g.tickets && D.addTickets) D.addTickets(me, g.tickets);
        b.rq[l.npc] = (b.rq[l.npc] || 0) + (g.rq || 1);
        if (g.news && D.townNote) D.townNote(g.news);
        msg = CHAINS[l.chain] && CHAINS[l.chain].steps[l.step].done ? CHAINS[l.chain].steps[l.step].done : '收下了';
        msg += '，人情 +' + (g.rq || 1);
      }
      l.state = 'done'; l.end = now;
      // 故事线：下一封明天来；这是最后一封就算做成了
      if (l.chain && b.chain && b.chain.id === l.chain) {
        b.chain.step = l.step + 1; b.chain.wait = dayNo(now) + 1;
        if (b.chain.step >= CHAINS[l.chain].steps.length) { b.done[l.chain] = 'ok'; b.chain = null; }
        else msg += '。' + l.npc + '说明天还有事找你';
      }
      trim(b);
      D.save();
      json(res, 200, { ok: true, msg: msg, list: view(me, now), town: D.worldPayload(me) });
    });
    return bad('not found', 404);
  }
  return { route, count, ensure, RULE, CHAINS, DAILY, _t: { dayNo, endOf, box } };
};
