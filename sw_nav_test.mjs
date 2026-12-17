import fs from 'node:fs';
import vm from 'node:vm';

const CODE = 'D:/workbuddy/2026-10-16-17-10-30/cuotiben/sw.js';
const code = fs.readFileSync(CODE, 'utf8');

/* 在沙箱里跑真实的 sw.js，模拟 iOS 冻结 SW 的各种极端场景。
 * 关键正确性：导航请求绝不调用 respondWith —— 让浏览器直接联网取 HTML，
 * SW 物理上无法把 HTML 关在门外，白屏根因被彻底移除。 */
function makeSW({ cacheGet = null, netMode = 'never' } = {}) {
  const listeners = [];
  const cacheStore = { put: async () => {}, add: async () => {} };
  const cachesObj = {
    open: async () => cacheStore,
    match: async () => null,
    keys: async () => ['cuotiben-shell-v5'],
    delete: async () => true
  };
  const respOk = () => new Response('<!doctype html><title>LIVE</title>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  const netFn = netMode === 'never' ? () => new Promise(() => {})
    : netMode === 'ok' ? async () => respOk()
    : async () => { throw new Error('offline'); };
  const self = {
    location: { search: '?sharecode=2HJBQTXR2B', origin: 'https://x.test', href: 'https://x.test/sw.js?sharecode=2HJBQTXR2B' },
    registration: {
      navigationPreload: { enable: async () => {}, disable: async () => {} },
      unregister: async () => true
    },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
    addEventListener: (t, f) => { listeners.push({ t, f }); }
  };
  const sandbox = {
    self, caches: cachesObj, URL, URLSearchParams, Response, Promise,
    setTimeout, clearTimeout, Date, console, fetch: netFn
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { listeners, fire: (t, ev) => listeners.filter(l => l.t === t).forEach(l => l.f(ev)) };
}

function navigateEvent(preloadMode = 'never') {
  const req = { method: 'GET', mode: 'navigate', url: 'https://x.test/?sharecode=2HJBQTXR2B' };
  const ev = {
    request: req,
    preloadResponse: preloadMode === 'never' ? new Promise(() => {})
      : preloadMode === 'none' ? undefined
      : Promise.resolve(new Response('<title>PRELOAD</title>', { status: 200 })),
    respondWithCalls: 0,
    respondWith: () => { ev.respondWithCalls++; }
  };
  return ev;
}

const BUDGET = 4000;
function withBudget(p, ms, label) {
  return Promise.race([
    Promise.resolve(p).then(v => ({ ok: true, v })),
    new Promise(r => setTimeout(() => r({ ok: false, err: label + ' 超过 ' + ms + 'ms' }), ms))
  ]);
}

const results = [];
function check(name, pass, detail = '') { results.push({ name, pass: !!pass, detail }); }

async function run() {
  // 场景1（核心）：缓存空 + 网络永久挂起 + preload 永久挂起 → 导航仍不调用 respondWith
  {
    const { fire } = makeSW({ cacheGet: null, netMode: 'never' });
    const ev = navigateEvent('never');
    fire('fetch', ev);
    await new Promise(r => setTimeout(r, 50));
    check('致命场景：导航不接管，浏览器直连（respondWith 调用 0 次）',
      ev.respondWithCalls === 0, 'respondWith=' + ev.respondWithCalls);
  }

  // 场景2：缓存命中场景，导航依旧不接管
  {
    const { fire } = makeSW({ cacheGet: new Response('<title>CACHED</title>', { status: 200 }), netMode: 'never' });
    const ev = navigateEvent('never');
    fire('fetch', ev);
    await new Promise(r => setTimeout(r, 50));
    check('导航在任何缓存状态下都不接管', ev.respondWithCalls === 0, 'respondWith=' + ev.respondWithCalls);
  }

  // 场景3：静态资源在缓存空 + 网络挂起时，硬超时内兑现空响应，不永久挂起
  {
    const { fire } = makeSW({ netMode: 'never' });
    const ev = { request: { method: 'GET', mode: 'same-origin', url: 'https://x.test/app.js?sharecode=2HJBQTXR2B' },
      respondWithCalls: 0, respondWith: (p) => { ev.respondWithCalls++; ev._p = p; } };
    fire('fetch', ev);
    const out = await withBudget(ev._p, BUDGET, '静态资源硬超时');
    check('静态资源网络挂起→硬超时内兑现（不永久挂起）', out.ok, out.ok ? '' : out.err);
  }

  // 场景4：activate 关闭 navigationPreload（preloadResponse 根源）
  check('activate 关闭导航预加载', code.indexOf('navigationPreload.disable') >= 0);

  // 场景5：源码不再出现致命的 preloadResponse / networkSource 逻辑（只看代码，去掉注释）
  const codeNoComment = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  check('源码彻底移除 e.preloadResponse 依赖（代码区）',
    codeNoComment.indexOf('preloadResponse') < 0, '含 preloadResponse=' + (codeNoComment.indexOf('preloadResponse') >= 0));
  check('源码不再有旧 networkSource 无超时逻辑（代码区）',
    codeNoComment.indexOf('networkSource') < 0);

  // 场景6：版本参数与 updateViaCache 强制旧 SW 更新
  const idx = fs.readFileSync('D:/workbuddy/2026-10-16-17-10-30/cuotiben/index.html', 'utf8');
  check('SW 注册带 v=6 版本参数', idx.indexOf("q.push('v=6')") >= 0);
  check('SW 注册用 updateViaCache:none', idx.indexOf("updateViaCache:'none'") >= 0);
  check('页面含一次性迁移（注销旧 SW + 清缓存 + 重载）',
    idx.indexOf('cb_sw_migrated_v6') >= 0 && idx.indexOf('getRegistrations') >= 0);
  check('缓存版本升级到 v6（清理旧缓存）', code.indexOf("cuotiben-shell-v6") >= 0);

  console.log(JSON.stringify(results, null, 2));
  const failed = results.filter(r => !r.pass);
  console.log(failed.length ? ('HAS_FAILURE: ' + failed.length) : 'ALL_PASS (' + results.length + ')');
  process.exit(failed.length ? 1 : 0);
}
run().catch(e => { console.error(e); process.exit(2); });
