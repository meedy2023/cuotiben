/* 错题本 · App Shell Service Worker v6 —— 根治 iOS 主屏冷启动白屏
 *
 * 旧版致命逻辑：
 *   var networkSource = e.preloadResponse ? e.preloadResponse : fetch(req);
 *   ... e.respondWith(...)
 * 无任何超时。iOS 长时间不用会清空 Cache Storage 并冻结 SW；缓存落空后只能
 * 靠 e.preloadResponse，而 iOS 冷启动这个 Promise 经常永久挂起 →
 * respondWith() 永不兑现 → 浏览器一直显示系统白色启动图，页面代码没机会执行。
 * 杀进程后是热启动，SW 还热、缓存还在，所以秒进。
 *
 * v6 根本性修复（不再与冻结 SW 赛跑，而是让它根本没有机会卡 HTML）：
 *  1)【核心】导航请求一律不调用 respondWith —— 浏览器直接联网取 HTML，
 *     SW 物理上无法把 HTML 关在门外。页面内联 critical CSS + 启动画面，
 *     HTML 一到立即绘制，不再有白屏。
 *  2) 静态资源(app.js/sdk.js/icons.js)仍缓存优先，带硬超时，失败给空响应，
 *     保证秒开的同时任何单条链路都不会挂起。
 *  3) SW 脚本带 ?v=6 且 updateViaCache:'none'（见 index.html），强制设备
 *     丢弃冻结的旧 SW、安装 v6；activate 清理 v5 及更早缓存。
 *  4) 页面顶部一次性迁移脚本会注销所有遗留 SW + 清缓存并重载一次，
 *     作为双保险，确保旧 SW 一定被替换掉。
 *
 * 数据始终在 localStorage，不上传。
 */
var CACHE = 'cuotiben-shell-v6';
var SC = '';
try { SC = new URLSearchParams(self.location.search).get('sharecode') || ''; } catch (e) {}

var ASSETS = ['./', './index.html', './app.js', './sdk.js', './icons.js'];

function withSC(path) {
  return path + (SC ? (path.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(SC) : '');
}
function norm(u) {
  var x = new URL(u, self.location.href);
  var q = x.searchParams.get('sharecode');
  return x.origin + x.pathname + (q ? '?sharecode=' + encodeURIComponent(q) : '');
}
function refresh(key, res) {
  if (!res || !res.ok) return;
  try { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }).catch(function () {}); } catch (e) {}
}

/* 通用硬超时：promise 在 ms 内未 settle 就用 fallback 兑现，杜绝永久挂起 */
function raceLimit(promise, ms, fallback) {
  return new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () {
      if (!done) { done = true; resolve(typeof fallback === 'function' ? fallback() : fallback); }
    }, ms);
    Promise.resolve(promise).then(function (v) {
      if (!done) { done = true; clearTimeout(timer); resolve(v); }
    }, function () {
      if (!done) { done = true; clearTimeout(timer); resolve(typeof fallback === 'function' ? fallback() : fallback); }
    });
  });
}

self.addEventListener('install', function (event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(ASSETS.map(function (p) {
        return raceLimit(c.add(withSC(p)), 8000, null).catch(function () { return null; });
      }));
    }).catch(function () {})
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    Promise.resolve()
      .then(function () {
        try {
          /* 关闭导航预加载：它的 preloadResponse 正是 iOS 冷启动永久挂起的根源 */
          if (self.registration.navigationPreload && self.registration.navigationPreload.disable) {
            return self.registration.navigationPreload.disable().catch(function () {});
          }
        } catch (e) {}
      })
      .then(function () { return caches.keys(); })
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) {
          return String(k).indexOf('cuotiben-shell-') === 0 && k !== CACHE;
        }).map(function (k) { return caches.delete(k).catch(function () {}); }));
      })
      .then(function () { return self.clients.claim(); })
      .catch(function () {})
  );
});

/* 页面侧自愈通道：页面拿到真实 HTML 后主动通知 SW 注销并清缓存 */
self.addEventListener('message', function (e) {
  var d = e.data;
  if (!d || d.type !== 'SW_SELF_DESTROY') return;
  try {
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return caches.delete(k).catch(function () {}); }));
    }).catch(function () {}).then(function () {
      return self.registration.unregister();
    }).catch(function () {});
  } catch (err) {}
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (!req || req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  /*【核心】导航请求完全不接管：不调用 respondWith，浏览器直接联网取 HTML。
   * 这样无论 SW 是否冻结、缓存是否被清、preloadResponse 是否挂起，都不可能
   * 卡住 HTML。HTML 自带内联 CSS + 启动画面，到达即绘制，杜绝白屏。 */
  if (req.mode === 'navigate') return;

  var key = norm(req.url);

  /* 版本检测/更新重载：强制网络，带超时兜底，绝不挂起 */
  if (url.searchParams.has('_cv') || url.searchParams.has('_v')) {
    event.respondWith(
      raceLimit(fetch(req), 6000, null).then(function (res) {
        if (res && res.ok) refresh(key, res);
        return res || new Response('', { status: 503 });
      }).catch(function () { return new Response('', { status: 503 }); })
    );
    return;
  }

  /* 同源静态资源：缓存优先 + 后台刷新，全部带硬超时，失败给空响应而非挂起 */
  event.respondWith(
    raceLimit(caches.match(key), 1200, null).then(function (cached) {
      var network = raceLimit(fetch(req), 3500, null)
        .then(function (res) { if (res && res.ok) refresh(key, res); return res; })
        .catch(function () { return null; });
      if (cached) { network.catch(function () {}); return cached; }
      return network.then(function (r) {
        return r || new Response('', { status: 503, statusText: 'Asset unavailable' });
      });
    }).catch(function () { return new Response('', { status: 503 }); })
  );
});
