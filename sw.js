/* 错字本 · App Shell Service Worker
 * 关键原则：任何一条路径都必须在有限时间内 respondWith，绝不挂起 HTML。
 * iOS 从主屏冷启动 + 长时间不用会清 Cache Storage 并冻结 SW，旧的
 * e.preloadResponse 无超时会永久挂起 → 系统白色启动图一直盖着 = 白屏进不去。
 */
var CACHE = 'cuotiben-shell-v5';
var SC = '';
try { SC = new URLSearchParams(self.location.search).get('sharecode') || ''; } catch (e) {}

var ASSETS = ['./', './app.js', './sdk.js', './icons.js'];

function withSC(path) {
  return path + (SC ? (path.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(SC) : '');
}
function shellKey() { return withSC('./'); }
function norm(u) {
  var x = new URL(u, self.location.href);
  var q = x.searchParams.get('sharecode');
  var k = x.origin + x.pathname + (q ? '?sharecode=' + encodeURIComponent(q) : '');
  return k;
}
function refresh(key, res) {
  if (!res || !res.ok) return;
  try { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }).catch(function () {}); } catch (e) {}
}
/* 通用超时竞速：promise 在 ms 内未 settle 就用 fallback 值兑现，杜绝永久挂起 */
function race(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise),
    new Promise(function (resolve) { setTimeout(function () { resolve(typeof fallback === 'function' ? fallback() : fallback); }, ms); })
  ]);
}
/* 内联兜底启动页：网络彻底失败且缓存为空时返回，浅蓝底 + 重试，绝不让浏览器白屏 */
function fallbackShell() {
  var html = '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
    + '<meta name="theme-color" content="#6c63ff"><title>错题本 · 每日一练</title>'
    + '<style>*{margin:0;padding:0;box-sizing:border-box}'
    + 'body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f0f4ff;color:#333;min-height:100vh}'
    + '.h{background:linear-gradient(135deg,#4f9fff,#6c63ff);color:#fff;padding:18px 20px;font-size:18px;font-weight:700;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 12px rgba(79,159,255,.3)}'
    + '.h span{font-size:12px;font-weight:400;opacity:.9}'
    + '.c{max-width:560px;margin:0 auto;padding:28px 20px;text-align:center;color:#8a8fa8;font-size:13px;line-height:1.9}'
    + '.c b{display:block;font-size:15px;color:#333;margin-bottom:10px}'
    + 'a{display:inline-block;margin-top:18px;background:#6c63ff;color:#fff;padding:11px 26px;border-radius:22px;text-decoration:none;font-weight:700}'
    + '</style></head><body>'
    + '<div class="h">错题本<span>📝 每日一练</span></div>'
    + '<div class="c"><b>正在准备今日练习…</b>网络暂时不可用，请检查连接后重试。'
    + '<br><a href="javascript:location.reload()">点此重试</a></div>'
    + '<script>(function(){try{var n=parseInt(sessionStorage.__cbRetry||"0",10);if(n<3){sessionStorage.__cbRetry=(n+1)+"";setTimeout(function(){location.reload()},6000)}}catch(e){}})()<\/script>'
    + '</body></html>';
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

self.addEventListener('install', function (event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then(function (c) {
      /* 逐个 add，单个失败不影响其余；全部带超时，避免 install 挂起 */
      return Promise.all(ASSETS.map(function (p) {
        return race(c.add(withSC(p)), 8000, null).catch(function () { return null; });
      }));
    }).catch(function () {})
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    Promise.resolve()
      .then(function () {
        try {
          if (self.registration.navigationPreload && self.registration.navigationPreload.enable) {
            return self.registration.navigationPreload.enable().catch(function () {});
          }
        } catch (e) {}
      })
      .then(function () { return caches.keys(); })
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) {
          return String(k).indexOf('cuotiben-shell-') === 0 && k !== CACHE;
        }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
      .catch(function () {})
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;   // 跨域（云 API）不接管

  var isUpdate = url.searchParams.has('_cv') || url.searchParams.has('_v');

  /* 版本检测/更新重载：强制网络，带超时兜底到缓存，绝不挂起 */
  if (isUpdate) {
    event.respondWith(
      race(fetch(req), 6000, null)
        .then(function (res) {
          if (res && res.ok) refresh(norm(req.url), res);
          return res || caches.match(norm(req.url)).then(function (c) { return c || fallbackShell(); });
        })
        .catch(function () { return caches.match(norm(req.url)).then(function (c) { return c || fallbackShell(); }); })
    );
    return;
  }

  /* 导航（主屏冷启动的关键路径）：绝不允许永久挂起 */
  if (req.mode === 'navigate') {
    event.respondWith((async function () {
      var key = shellKey();
      // 1) 缓存命中：立即返回（秒开），后台静默刷新，不阻塞首帧
      var cached = null;
      try { cached = await race(caches.match(key), 1500, null); } catch (e) {}
      if (cached) {
        var bg = [];
        try { if (event.preloadResponse) bg.push(event.preloadResponse); } catch (e) {}
        try { bg.push(fetch(req)); } catch (e) {}
        Promise.race(bg.map(function (p) { return Promise.resolve(p).catch(function () { return null; }); }))
          .then(function (res) { if (res && res.ok) refresh(key, res); })
          .catch(function () {});
        return cached;
      }
      // 2) 无缓存：preload 与 fetch 竞速，双路并发，取最先成功者；整体 3s 硬超时
      //    3s 足够覆盖 5G/弱网（0.3Mbps 实测 1~2s）真实网络；真卡死时 3s 即出兜底页，不再让用户干等 6s
      var attempts = [];
      try { if (event.preloadResponse) attempts.push(event.preloadResponse); } catch (e) {}
      try { attempts.push(fetch(req)); } catch (e) {}
      var res = null;
      try {
        res = await race(
          attempts.length ? Promise.any(attempts.map(function (p) { return Promise.resolve(p); })).catch(function () { return null; }) : Promise.resolve(null),
          3000,
          null
        );
      } catch (e) {}
      if (res && res.ok) { refresh(key, res); return res; }
      // 3) 网络失败/超时：最后再查一次缓存（后台可能刚写入）
      try { var again = await race(caches.match(key), 800, null); if (again) return again; } catch (e) {}
      // 4) 兜底：内联浅蓝启动页（带有限次数自动重试），绝不白屏
      return fallbackShell();
    })());
    return;
  }

  /* 同源静态资源（app.js / sdk.js / icons.js）：缓存优先 + 后台刷新，带超时 */
  var key = norm(req.url);
  event.respondWith(
    race(caches.match(key), 1500, null).then(function (cached) {
      var network = race(fetch(req), 8000, null)
        .then(function (res) { if (res && res.ok) refresh(key, res); return res; })
        .catch(function () { return null; });
      if (cached) { network.catch(function () {}); return cached; }
      return network.then(function (r) {
        return r || new Response('', { status: 503, statusText: 'Asset unavailable' });
      });
    })
  );
});
