// Cloudflare 上没有 ffmpeg / git：调用直接报错，server.js 和脚本里都有兜底
function fail(cb) { const e = new Error('Cloudflare 上不能运行外部程序'); if (typeof cb === 'function') setTimeout(function () { cb(e, '', ''); }, 0); else throw e; }
export function execFile(cmd, args, opt, cb) { if (typeof opt === 'function') cb = opt; fail(cb); return { on: function () {} }; }
export function execFileSync() { fail(); }
export function exec(cmd, opt, cb) { if (typeof opt === 'function') cb = opt; fail(cb); }
export function execSync() { fail(); }
export function spawn() { fail(); }
export default { execFile, execFileSync, exec, execSync, spawn };
