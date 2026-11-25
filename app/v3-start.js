'use strict';

const { randomBytes } = require('crypto');

const START_TREASURY = 100_000;
const ADMIN_IDENTITY = ['id', 'username', 'name', 'salt', 'passHash', 'bg', 'fg', 'createdAt', 'email', 'emailAt'];

module.exports = function newV3Save(admin, previous = {}) {
  const now = Date.now();
  const identity = Object.fromEntries(ADMIN_IDENTITY.filter((key) => Object.hasOwn(admin, key)).map((key) => [key, admin[key]]));
  return {
    version: 2,
    secret: previous.secret || randomBytes(32).toString('hex'),
    group: previous.group || { name: '小马顶点发型理发店' },
    users: [{ ...identity, claimed: true, isAdmin: true, bag: {}, plots: [], hunger: 100 }],
    checkins: {},
    posts: [],
    market: [],
    marketWanted: [],
    townLog: [],
    gov: {
      treasury: START_TREASURY,
      ledger: [{ at: now, kind: 'fund', amount: START_TREASURY, text: '镇政府启动资金' }],
      seedFund: true,
      seedFund2: true,
      subsidy1113: { at: now, users: 0, farmers: 0, total: 0 },
      adj1115: { at: now, unseal: 0, before: START_TREASURY }
    }
  };
};
