'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('原密钥只用于内部支付转发，用户及核销幂等编号原样传递', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../cf/payment-reuse.js'), 'utf8');
  const sent = [];
  const context = {
    DurableObject: class {},
    WorkerEntrypoint: class { constructor(env) { this.env = env; } },
    Response, AbortSignal,
    fetch(url, options) {
      sent.push({ url, options });
      return Promise.resolve(Response.json({ ok: true }));
    }
  };
  vm.createContext(context);
  vm.runInContext(source.replace(/^import .*\r?\n/m, '')
    .replaceAll('export class ', 'class ').replace('export default ', 'globalThis.endpoint = ') +
    '\nglobalThis.gateway = PaymentGateway;', context);
  const service = new context.gateway({ opcpay_api_key: 'fixture-key' });
  const body = { user_id: 'fixture-v3-user', idempotency_key: 'one-consumption', amount: 25, reason: '兑换金币' };
  assert.equal((await service.request('/consume', body)).status, 200);
  assert.equal(sent[0].url, 'https://ai6666.com/opcpay/api/pay/v1/consume');
  assert.equal(sent[0].options.headers.Authorization, 'Bearer fixture-key');
  assert.deepEqual(JSON.parse(sent[0].options.body), body);
  assert.equal(sent[0].options.redirect, 'manual');
  assert.equal((await service.request('https://other.example', body)).status, 400);
  assert.equal((await service.request('/product', body)).status, 400);
  assert.equal(sent.length, 1);
  assert.equal((await context.endpoint.fetch(new Request('https://fixture.example/consume'))).status, 404);
  assert.equal((await new context.gateway({}).request('/product')).status, 503);
});
