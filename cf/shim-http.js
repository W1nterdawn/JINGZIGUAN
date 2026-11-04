// Cloudflare 上的 http：server.js 里 http.createServer(handler).listen() 照常写，
// 这里把 handler 存起来，Town 收到请求时把 Request 转成 Node 风格的 req/res 交给它。
// http.get / request（巡检脚本用来自检）在 Cloudflare 上直接报错，脚本会自己吞掉。

let handler = null;
let onListen = null;

export function createServer(fn) {
  handler = fn;
  return {
    listen: function (port, host, cb) {
      if (typeof host === 'function') cb = host;
      onListen = cb || null;
      return this;
    },
    on: function () { return this; },
    close: function () {}
  };
}

// 启动完成：执行 server.listen 的回调（迁移落盘、打印启动日志）
export function __started() {
  const cb = onListen;
  onListen = null;
  if (cb) cb();
}

function fakeClientRequest() {
  const listeners = {};
  const r = {
    on: function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return r; },
    once: function (ev, fn) { return r.on(ev, fn); },
    setTimeout: function () { return r; },
    write: function () { return true; },
    end: function () {
      setTimeout(function () {
        (listeners.error || []).forEach(function (fn) { fn(new Error('Cloudflare 上不发内部 HTTP 请求')); });
      }, 0);
      return r;
    },
    destroy: function () {}
  };
  return r;
}
export function request() { return fakeClientRequest(); }
export function get() { const r = fakeClientRequest(); r.end(); return r; }

// 把 Request 交给 server.js，等它 res.end() 后拿到 Response
export async function dispatch(request, extra) {
  if (!handler) throw new Error('server.js 还没启动');
  const url = new URL(request.url);
  const body = (request.method === 'GET' || request.method === 'HEAD') ? null : new Uint8Array(await request.arrayBuffer());

  const headers = {};
  request.headers.forEach(function (v, k) { headers[k.toLowerCase()] = v; });
  const ip = request.headers.get('cf-connecting-ip') || '0.0.0.0';
  headers['x-forwarded-for'] = headers['x-forwarded-for'] || ip;
  headers['x-forwarded-proto'] = url.protocol.replace(':', '');
  headers.host = headers.host || url.host;
  // 压缩交给 Cloudflare 边缘做，server.js 别自己 gzip（不然不支持 gzip 的客户端拿到一堆乱码）
  delete headers['accept-encoding'];

  const evs = {};
  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers: headers,
    socket: { remoteAddress: ip, encrypted: url.protocol === 'https:' },
    connection: { remoteAddress: ip },
    on: function (ev, fn) { (evs[ev] = evs[ev] || []).push(fn); return req; },
    once: function (ev, fn) { return req.on(ev, fn); },
    pause: function () {}, resume: function () {},
    destroy: function () { req.destroyed = true; },
    pipe: function (dst) {
      if (body && body.length) dst.write(body);
      dst.end();
      return dst;
    }
  };

  return new Promise(function (resolve) {
    const out = { status: 200, headers: new Headers(), chunks: [], done: false };
    const res = {
      statusCode: 200,
      headersSent: false,
      setHeader: function (k, v) {
        if (Array.isArray(v)) { out.headers.delete(k); v.forEach(function (x) { out.headers.append(k, String(x)); }); }
        else out.headers.set(k, String(v));
      },
      getHeader: function (k) { return out.headers.get(k); },
      removeHeader: function (k) { out.headers.delete(k); },
      writeHead: function (code, h) {
        res.statusCode = code;
        if (h && typeof h === 'object') Object.keys(h).forEach(function (k) { res.setHeader(k, h[k]); });
        res.headersSent = true;
        return res;
      },
      write: function (c) { if (c != null) out.chunks.push(typeof c === 'string' ? new TextEncoder().encode(c) : new Uint8Array(c)); return true; },
      end: function (c) {
        if (out.done) return;
        out.done = true;
        if (c != null) res.write(c);
        // Content-Length 交给运行时算；gzip 过的正文要原样发出，不能再被压一遍
        out.headers.delete('Content-Length');
        let len = 0;
        out.chunks.forEach(function (u) { len += u.length; });
        const all = new Uint8Array(len);
        let o = 0;
        out.chunks.forEach(function (u) { all.set(u, o); o += u.length; });
        const status = res.statusCode || 200;
        const noBody = status === 204 || status === 304 || request.method === 'HEAD';
        const init = { status: status, headers: out.headers };
        if (out.headers.get('Content-Encoding')) init.encodeBody = 'manual';
        resolve(new Response(noBody ? null : all, init));
      },
      on: function () { return res; },
      once: function () { return res; }
    };
    try {
      handler(req, res);
    } catch (e) {
      console.error(e);
      resolve(new Response('server error', { status: 500 }));
      return;
    }
    // 正文分一次给 server.js（它按 data / end 事件读）
    setTimeout(function () {
      if (body && body.length) (evs.data || []).forEach(function (fn) { fn(Buffer.from(body)); });
      (evs.end || []).forEach(function (fn) { fn(); });
    }, 0);
  });
}

export default { createServer, request, get, dispatch, __started };
