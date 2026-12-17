import fs from 'node:fs';
import vm from 'node:vm';

const CODE = 'D:/workbuddy/2026-10-16-17-10-30/cuotiben/sw.js';
const code = fs.readFileSync(CODE, 'utf8');

function makeSW({ cachedHtml = null, netMode = 'never', preloadMode = 'none' }) {
  const listeners = {};
  const cacheStore = {
    put: async () => {}, add: async () => {}
  };
  const cachesObj = {
    open: async () => cacheStore,
    match: async () => cachedHtml,
    keys: async () => [],
    delete: async () => true
  };
  const respOk = () => new Response('<!doctype html><title>LIVE</title>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  const netFn = netMode === 'never' ? () => new Promise(() => {})
    : netMode === 'ok' ? async () => respOk()
    : async () => { throw new Error('offline'); };
  const self = {
    location: { search: '?sharecode=2HJBQTXR2B', origin: 'https://x.test', href: 'https://x.test/sw.js?sharecode=2HJBQTXR2B' },
    registration: { navigationPreload: { enable: async () => {} } },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
    addEventListener: (t, f) => { listeners[t] = f; }
  };
  const sandbox = {
    self, caches: cachesObj, URL, URLSearchParams, Response, Promise, setTimeout, clearTimeout, Date, console,
    fetch: netFn
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { listeners };
}

function navigateEvent(preloadMode) {
  let responder = null;
  const req = { method: 'GET', mode: 'navigate', url: 'https://x.test/?sharecode=2HJBQTXR2B' };
  const ev = {
    request: req,
    preloadResponse: preloadMode === 'never' ? new Promise(() => {})
      : preloadMode === 'none' ? undefined
      : Promise.resolve(new Response('<title>PRELOAD</title>', { status: 200 })),
    respondWith: (p) => { responder = p; }
  };
  return { ev, getResp: () => responder };
}

const BUDGET = 5500; // 测试自身保护：超过此时间视为永久挂起（失败）；导航硬超时已降到 3s
function withBudget(p, ms, label) {
  return Promise.race([
    p.then(v => ({ ok: true, v })),
    new Promise(r => setTimeout(() => r({ ok: false, err: label + ' 超过 ' + ms + 'ms 未兑现 = 永久挂起' }), ms))
  ]);
}

async function run() {
  const results = [];

  // 场景1：缓存命中 → 应立即返回缓存（秒开），不被网络挂起影响
  {
    const { listeners } = makeSW({ cachedHtml: new Response('<title>CACHED</title>', { status: 200 }), netMode: 'never' });
    const { ev, getResp } = navigateEvent('never');
    listeners.fetch(ev);
    const t0 = Date.now();
    const out = await withBudget(getResp(), BUDGET, '场景1 缓存命中');
    const ms = Date.now() - t0;
    const body = out.ok ? await out.v.text() : '';
    results.push({ name: '缓存命中立即返回', pass: out.ok && body.includes('CACHED') && ms < 2000, ms, detail: out.ok ? body.slice(0, 30) : out.err });
  }

  // 场景2：缓存空 + 网络永久挂起 + preload 永久挂起 → 应 3s 内返回内联兜底页
  {
    const { listeners } = makeSW({ cachedHtml: null, netMode: 'never' });
    const { ev, getResp } = navigateEvent('never');
    listeners.fetch(ev);
    const t0 = Date.now();
    const out = await withBudget(getResp(), BUDGET, '场景2 双挂起');
    const ms = Date.now() - t0;
    const body = out.ok ? await out.v.text() : '';
    results.push({ name: '缓存空+网络全挂起→兜底页(3s)', pass: out.ok && body.includes('点此重试') && ms < 4000, ms, detail: out.ok ? ('含兜底:' + body.includes('正在准备今日练习')) : out.err });
  }

  // 场景3：缓存空 + 网络失败 + 无 preload → 应立即兜底（不应等满 3s）
  {
    const { listeners } = makeSW({ cachedHtml: null, netMode: 'fail' });
    const { ev, getResp } = navigateEvent('none');
    listeners.fetch(ev);
    const t0 = Date.now();
    const out = await withBudget(getResp(), BUDGET, '场景3 网络失败');
    const ms = Date.now() - t0;
    const body = out.ok ? await out.v.text() : '';
    results.push({ name: '缓存空+网络失败→兜底页', pass: out.ok && body.includes('点此重试'), ms, detail: out.ok ? 'ok' : out.err });
  }

  // 场景4：缓存空 + 网络成功 → 应返回真实 HTML
  {
    const { listeners } = makeSW({ cachedHtml: null, netMode: 'ok' });
    const { ev, getResp } = navigateEvent('none');
    listeners.fetch(ev);
    const out = await withBudget(getResp(), BUDGET, '场景4 网络成功');
    const body = out.ok ? await out.v.text() : '';
    results.push({ name: '缓存空+网络成功→真实页', pass: out.ok && body.includes('LIVE'), ms: 0, detail: out.ok ? body.slice(0, 30) : out.err });
  }

  console.log(JSON.stringify(results, null, 2));
  const allPass = results.every(r => r.pass);
  console.log(allPass ? 'ALL_PASS' : 'HAS_FAILURE');
  process.exit(allPass ? 0 : 1);
}
run().catch(e => { console.error(e); process.exit(2); });
