import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';

// 保留旧 SQLite 类的存储身份，旧游戏请求与定时结算已停止。
export class Town extends DurableObject {
  fetch() { return new Response('V2 已停服', { status: 410 }); }
  async alarm() { await this.ctx.storage.deleteAlarm(); }
}

// 只有绑定该命名入口的 Worker 可以调用，不通过公网接收支付请求。
export class PaymentGateway extends WorkerEntrypoint {
  async request(path, body) {
    const paths = new Set(['/product', '/access', '/purchase', '/consume', '/consumption']);
    if (!paths.has(path)) return Response.json({ error: '无效的支付请求' }, { status: 400 });
    if (!this.env.opcpay_api_key) return Response.json({ error: '充值暂未开通' }, { status: 503 });
    if ((path === '/product') !== (body === undefined)) {
      return Response.json({ error: '支付请求格式无效' }, { status: 400 });
    }
    return fetch('https://ai6666.com/opcpay/api/pay/v1' + path, {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'manual',
      headers: { Authorization: 'Bearer ' + this.env.opcpay_api_key, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });
  }
}

export default {
  fetch() { return new Response('not found', { status: 404 }); }
};
