/* 错题本 · 冷启动秒开 Service Worker v3
   单文件拆壳后需要缓存：HTML 壳 + app.js + sdk.js + icons.js
   策略：
   - 正常导航/资源：缓存优先（Cache Storage 毫秒返回），后台静默刷新
   - navigationPreload：进程被杀后 SW 冷启动时，浏览器并行发出导航请求，
     不再等 SW 启动完才发请求，消除 5G 下首次启动的纯白等待
   - 带 _cv（更新检测）/ _v（更新重载）的请求：强制走网络，并刷新对应缓存
   - 离线：无网络时回退缓存；数据都在 localStorage，应用照常可用 */
var CACHE = 'cuotiben-shell-v3';
var SC = '';
try { SC = new URLSearchParams(self.location.search).get('sharecode') || ''; } catch (e) {}

var ASSETS = ['app.js', 'sdk.js', 'icons.js'];

function withSC(path) {
  return './' + path + (SC ? '?sharecode=' + encodeURIComponent(SC) : '');
}
function shellKey() {
  return withSC('');
}
function norm(u) {
  var x = new URL(u, self.location.href);
  x.search = '';
  x.hash = '';
  if (SC) x.searchParams.set('sharecode', SC);
  return x.toString();
}
function refresh(url, res) {
  if (!res || !res.ok) return;
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { return c.put(url, copy); }).catch(function () {});
}

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      var urls = [shellKey()].concat(ASSETS.map(withSC));
      return Promise.all(urls.map(function (u) { return c.add(u).catch(function () {}); }));
    }).catch(function () {})
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    Promise.resolve()
      .then(function () {
        // 冷启动关键：SW 还在启动时就让浏览器并行发导航请求
        try {
          if (self.registration.navigationPreload && self.registration.navigationPreload.enable) {
            return self.registration.navigationPreload.enable().catch(function () {});
          }
        } catch (err) {}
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

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;   // 云 API 等跨域请求不接管

  var isUpdate = url.searchParams.has('_cv') || url.searchParams.has('_v');

  if (isUpdate) {
    // 版本检测/更新重载：强制走网络，成功则刷新对应缓存（穿透旧版）
    e.respondWith(
      fetch(req).then(function (res) {
        refresh(norm(req.url), res);
        return res;
      }).catch(function () { return caches.match(norm(req.url)); })
    );
    return;
  }

  if (req.mode === 'navigate') {
    // 导航：缓存优先，毫秒返回；后台用导航预加载/网络刷新 HTML 壳
    e.respondWith(
      caches.match(shellKey()).then(function (cached) {
        var networkSource = e.preloadResponse ? e.preloadResponse : fetch(req);
        var network = networkSource.then(function (res) {
          refresh(shellKey(), res);
          return res;
        }).catch(function () { return null; });
        return cached || network.then(function (r) {
          return r || caches.match(shellKey());
        });
      })
    );
    return;
  }

  // 同源静态资源（app.js / sdk.js / icons.js）：缓存优先 + 后台刷新
  var key = norm(req.url);
  e.respondWith(
    caches.match(key).then(function (cached) {
      var network = fetch(req).then(function (res) {
        refresh(key, res);
        return res;
      }).catch(function () { return null; });
      return cached || network.then(function (r) {
        return r || new Response('', { status: 503, statusText: 'Asset unavailable' });
      });
    })
  );
});
