/* SW 导航硬超时单元测试：在沙箱里跑真实 sw.js，模拟 iOS 冷启动致命缺陷。
 * 覆盖：缓存被清 + e.preloadResponse 永久挂起 + 网络永久挂起时，
 * respondWith 仍必须在有限时间内交出可见 HTML（内联兜底壳），绝不白屏。
 * 运行：node sw_test.mjs
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : ''));
  if (!ok) failures++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 构造一个隔离的 ServiceWorkerGlobalScope 沙箱，返回捕获到的事件处理器与可控依赖 */
function makeSandbox(opts = {}) {
  const handlers = {};
  const state = { unregistered: false, deleted: [], puts: 0 };
  class Resp {
    constructor(body, init = {}) {
      this.status = init.status === undefined ? 200 : init.status;
      this.headers = { get: k => (init.headers || {})[k] || null };
      this._body = String(body || '');
      this.authorized = true;
    }
    clone() { return new Resp(this._body, { status: this.status, headers: {} }); }
    static error() { return new Resp('', { status: 0 }); }
  }
  const self = {
    location: { origin: 'https://app.test' },
    skipWaiting() {},
    clients: { claim() {} },
    registration: { unregister() { state.unregistered = true; return Promise.resolve(true); } },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); }
  };
  const caches = {
    open() { return Promise.resolve({ add() {}, addAll() {}, put() { state.puts++; return Promise.resolve(); } }); },
    match(req) { return Promise.resolve(opts.cacheFn ? opts.cacheFn(req) : null); },
    keys() { return Promise.resolve(['cuotibeng-u1-v1', 'cuotibeng-u1-v2']); },
    delete(k) { state.deleted.push(k); return Promise.resolve(true); }
  };
  const fetchImpl = opts.fetchFn || (() => new Promise(() => {}));
  const ctx = {
    self, caches, Response: Resp, URL, Promise,
    setTimeout, clearTimeout, console,
    fetch: fetchImpl,
    __never: () => new Promise(() => {})
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'sw.js' });
  return { ctx, handlers, state, Resp };
}

/* 触发一个导航 fetch 事件，返回 respondWith 交出的 Promise 与耗时 */
async function navigate(sandbox, preloadPromise) {
  let responded;
  const evt = {
    request: { method: 'GET', mode: 'navigate', url: 'https://app.test/?sharecode=X' },
    preloadResponse: preloadPromise,
    respondWith(p) { responded = p; }
  };
  sandbox.handlers.fetch.forEach(fn => fn(evt));
  const t0 = Date.now();
  const res = await Promise.race([responded, sleep(5000).then(() => '__TIMEOUT__')]);
  return { res, ms: Date.now() - t0 };
}

const navTimeout = Number((SRC.match(/var NAV_TIMEOUT = (\d+);/) || [])[1] || 2200);
console.log('SW 导航硬超时配置 ' + navTimeout + 'ms');

/* 场景 1：致命缺陷现场——缓存清空 + preload 永久挂起 + 网络永久挂起 */
{
  const s = makeSandbox({ cacheFn: () => null, fetchFn: () => new Promise(() => {}) });
  const { res, ms } = await navigate(s, new Promise(() => {}));
  const html = res && res._body || '';
  check('致命场景：冻结 SW 仍在硬超时内交出 HTML',
    res !== '__TIMEOUT__' && res && res.status === 200 && html.indexOf('错题小台阶') >= 0,
    'elapsed=' + ms + 'ms');
  check('致命场景：交付耗时受硬超时约束（< NAV_TIMEOUT+800ms）',
    ms < navTimeout + 800, 'elapsed=' + ms + 'ms');
  check('兜底壳非白屏（含内联样式与可见标题）',
    html.indexOf('<style>') >= 0 && html.indexOf('<h1>错题小台阶</h1>') >= 0);
  check('兜底壳带重载与注销逻辑', html.indexOf('location.reload()') >= 0 && html.indexOf('getRegistrations()') >= 0);
}

/* 场景 2：缓存命中——直接用缓存 HTML，不等超时 */
{
  const cached = '<html><body>缓存首页</body></html>';
  const s = makeSandbox({ cacheFn: () => new s_Resp(cached), fetchFn: () => new Promise(() => {}) });
  function s_Resp(body) { return new s.Resp(body, { status: 200, headers: {} }); }
  const { res, ms } = await navigate(s, new Promise(() => {}));
  const html = res && res._body || '';
  check('缓存命中：返回真实缓存 HTML 而非兜底壳', html.indexOf('缓存首页') >= 0 && html.indexOf('错题小台阶') < 0, 'elapsed=' + ms + 'ms');
  check('缓存命中：快速返回（< 500ms）', ms < 500, 'elapsed=' + ms + 'ms');
}

/* 场景 3：preload 挂起但网络快速返回有效 HTML——网络胜出 */
{
  const net = '<html><body>网络首页</body></html>';
  const s = makeSandbox({ cacheFn: () => null, fetchFn: () => Promise.resolve(new s.Resp(net, { status: 200, headers: {} })) });
  const { res, ms } = await navigate(s, new Promise(() => {}));
  const html = res && res._body || '';
  check('网络胜出：preload 挂起不拖累有效网络响应', html.indexOf('网络首页') >= 0, 'elapsed=' + ms + 'ms');
  check('网络胜出：快速交付（< 500ms）', ms < 500, 'elapsed=' + ms + 'ms');
}

/* 场景 4：缓存先落空，网络稍慢也生效（验证不是先落空就 reject 整场竞速） */
{
  const net = '<html><body>稍慢网络首页</body></html>';
  const s = makeSandbox({
    cacheFn: () => null,
    fetchFn: () => sleep(250).then(() => new s.Resp(net, { status: 200, headers: {} }))
  });
  const { res } = await navigate(s, Promise.resolve(null));
  check('链路落空不拖累：稍慢网络响应仍被采用', (res && res._body || '').indexOf('稍慢网络首页') >= 0);
}

/* 场景 5：自愈消息——注销 SW + 删旧缓存 */
{
  const s = makeSandbox();
  s.handlers.message.forEach(fn => fn({ data: { type: 'SW_SELF_DESTROY' } }));
  await sleep(50);
  check('自愈消息：注销 SW', s.state.unregistered === true);
  check('自愈消息：清空旧版本缓存', s.state.deleted.length >= 2, 'deleted=' + s.state.deleted.length);
}

/* 场景 6：非导航资源挂起也被限时，不无限挂起 */
{
  const s = makeSandbox({ cacheFn: () => null, fetchFn: () => new Promise(() => {}) });
  let responded;
  const evt = { request: { method: 'GET', mode: 'no-cors', url: 'https://app.test/data.js' }, respondWith(p) { responded = p; } };
  s.handlers.fetch.forEach(fn => fn(evt));
  const t0 = Date.now();
  const res = await Promise.race([responded, sleep(5000).then(() => '__TIMEOUT__')]);
  check('静态资源挂起也被限时（不无限挂起）', res !== '__TIMEOUT__', 'elapsed=' + (Date.now() - t0) + 'ms');
}

console.log(failures === 0 ? '\nSW ALL CHECKS PASSED' : '\n' + failures + ' SW CHECK(S) FAILED');
process.exit(failures === 0 ? 0 : 1);
