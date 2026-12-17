/* SW v6 导航隔离单元测试：在沙箱里跑真实 sw.js。
 * v6 核心正确性：导航请求【完全不调用 respondWith】，浏览器直连取 HTML，
 * 因此无论 SW 是否冻结、缓存是否被清、preloadResponse 是否永久挂起，
 * 都不可能把 HTML 关在门外——这是 iOS 冷启动白屏的唯一根治方案。
 * 静态资源虽仍 respondWith，但全部带硬超时，任何单条链路都不无限挂起。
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

/* 构造一个隔离的 ServiceWorkerGlobalScope 沙箱，返回事件处理器与可控依赖 */
function makeSandbox(opts = {}) {
  const handlers = {};
  const state = { unregistered: false, deleted: [], puts: 0, navPreloadDisabled: false };
  class Resp {
    constructor(body, init = {}) {
      this.status = init.status === undefined ? 200 : init.status;
      this.ok = this.status >= 200 && this.status < 300;
      this.headers = { get: k => (init.headers || {})[k] || null };
      this._body = String(body || '');
    }
    clone() { return new Resp(this._body, { status: this.status, headers: {} }); }
    static error() { return new Resp('', { status: 0 }); }
  }
  const self = {
    location: { origin: 'https://app.test', href: 'https://app.test/sw.js?sharecode=X&v=6', search: '?sharecode=X&v=6' },
    skipWaiting() {},
    clients: { claim() {} },
    registration: {
      unregister() { state.unregistered = true; return Promise.resolve(true); },
      navigationPreload: opts.noNavPreload ? undefined : {
        disable() { state.navPreloadDisabled = true; return Promise.resolve(); }
      }
    },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); }
  };
  const caches = {
    open() { return Promise.resolve({ add() {}, addAll() {}, put() { state.puts++; return Promise.resolve(); } }); },
    match(req) { return Promise.resolve(opts.cacheFn ? opts.cacheFn(req) : null); },
    keys() { return Promise.resolve(['cuotibeng-u1-v1', 'cuotibeng-u1-v3', 'cuotibeng-u1-v6', 'other-cache']); },
    delete(k) { state.deleted.push(k); return Promise.resolve(true); }
  };
  const fetchImpl = opts.fetchFn || (() => new Promise(() => {}));
  const ctx = {
    self, caches, Response: Resp, URL, URLSearchParams, Promise,
    setTimeout, clearTimeout, console, fetch: fetchImpl
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'sw.js' });
  return { ctx, handlers, state, Resp };
}

/* 触发一个 fetch 事件，统计 respondWith 调用次数，返回交出的 Promise */
function fire(sandbox, request, preloadPromise) {
  let responded = null;
  const evt = {
    request,
    preloadResponse: preloadPromise,
    respondWith(p) { responded = p; }
  };
  sandbox.handlers.fetch.forEach(fn => fn(evt));
  return responded;
}

/* ---- 场景 1（核心）：导航请求必须完全不接管 ---- */
{
  const s = makeSandbox();
  const navReq = { method: 'GET', mode: 'navigate', url: 'https://app.test/?sharecode=X' };
  const responded = fire(s, navReq, new Promise(() => {}));
  check('致命场景：导航请求绝不调用 respondWith（HTML 不被 SW 关在门外）',
    responded === null, 'respondWithCalled=' + (responded !== null));
}

/* ---- 场景 2：多种导航形态都不接管 ---- */
{
  const s = makeSandbox();
  const navs = [
    { method: 'GET', mode: 'navigate', url: 'https://app.test/index.html?sharecode=X' },
    { method: 'GET', mode: 'navigate', url: 'https://app.test/' }
  ];
  let called = 0;
  navs.forEach(req => {
    const before = s.handlers.fetch.length;
    const evt = { request: req, preloadResponse: new Promise(() => {}), respondWith() { called++; } };
    s.handlers.fetch.forEach(fn => fn(evt));
  });
  check('所有导航形态均不接管 respondWith', called === 0, 'called=' + called);
}

/* ---- 场景 3：源码彻底移除致命的 preloadResponse / networkSource 逻辑 ---- */
{
  /* 只看可执行代码，忽略注释里的说明文字 */
  const codeOnly = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  check('可执行代码不使用 e.preloadResponse',
    codeOnly.indexOf('preloadResponse') < 0);
  check('可执行代码不再有旧 networkSource 无超时逻辑',
    codeOnly.indexOf('networkSource') < 0);
  check('导航分支显式 return（不落入 respondWith）',
    /req\.mode === 'navigate'\)\s*return;/.test(codeOnly));
}

/* ---- 场景 4：activate 关闭 navigationPreload + 清理旧缓存 ---- */
{
  const s = makeSandbox();
  s.handlers.activate.forEach(fn => {
    const evt = { waitUntil(p) { s._activate = Promise.resolve(p); } };
    fn(evt);
  });
  await (s._activate || Promise.resolve());
  await sleep(20);
  check('activate 关闭 navigationPreload（斩断挂起根源）', s.state.navPreloadDisabled === true);
  check('activate 清理旧版本缓存、保留 v6',
    s.state.deleted.indexOf('cuotibeng-u1-v1') >= 0 &&
    s.state.deleted.indexOf('cuotibeng-u1-v3') >= 0 &&
    s.state.deleted.indexOf('cuotibeng-u1-v6') < 0,
    'deleted=' + JSON.stringify(s.state.deleted));
}

/* ---- 场景 5：自愈消息——注销 SW + 删旧缓存 ---- */
{
  const s = makeSandbox();
  s.handlers.message.forEach(fn => fn({ data: { type: 'SW_SELF_DESTROY' } }));
  await sleep(50);
  check('自愈消息：注销 SW', s.state.unregistered === true);
  check('自愈消息：清空所有版本缓存', s.state.deleted.length >= 2, 'deleted=' + s.state.deleted.length);
}

/* ---- 场景 6：静态资源挂起也被限时，绝不无限挂起 ---- */
{
  const s = makeSandbox({ cacheFn: () => null, fetchFn: () => new Promise(() => {}) });
  const responded = fire(s, { method: 'GET', mode: 'no-cors', url: 'https://app.test/data.js' });
  check('静态资源请求仍走 respondWith', responded !== null);
  const res = await Promise.race([responded, sleep(5000).then(() => '__TIMEOUT__')]);
  check('静态资源挂起也被硬超时兑现（不无限挂起）',
    res !== '__TIMEOUT__', 'elapsed budget 5s');
}

/* ---- 场景 7：缓存版本升级到 v6 ---- */
{
  check('缓存版本已升级到 v6（淘汰有缺陷的旧 SW）',
    SRC.indexOf("var CACHE = 'cuotibeng-u1-v6'") >= 0);
}

console.log(failures === 0 ? '\nSW ALL CHECKS PASSED' : '\n' + failures + ' SW CHECK(S) FAILED');
process.exit(failures === 0 ? 0 : 1);
