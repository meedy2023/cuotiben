/* 错题本 · 冷启动秒开 Service Worker
   单文件应用（HTML/CSS/JS/图标全内联），SW 只需缓存这一个 HTML。
   策略：
   - 正常导航：缓存优先（Cache Storage 毫秒返回，无 TTFB/下载）→ 秒开；后台静默刷新缓存
   - 带 _cv（更新检测）/ _v（更新后重载）的请求：强制走网络，保证版本更新能穿透缓存
   - 离线：无网络时回退缓存，应用照常可用（数据都在 localStorage） */
var CACHE = 'cuotiben-shell-v1';
var SC = '';
try { SC = new URLSearchParams(self.location.search).get('sharecode') || ''; } catch (e) {}

function shellKey() {
  return './' + (SC ? '?sharecode=' + encodeURIComponent(SC) : '');
}
function norm(u) {
  var x = new URL(u, self.location.href);
  x.search = '';
  x.hash = '';
  if (SC) x.searchParams.set('sharecode', SC);
  return x.toString();
}

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.add(shellKey()).catch(function () {});
    }).catch(function () {})
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }).catch(function () {})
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
    // 版本检测/更新重载：强制走网络，成功则顺便刷新缓存
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(norm(req.url), copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return caches.match(norm(req.url)); })
    );
    return;
  }

  if (req.mode === 'navigate') {
    // 秒开核心：缓存优先，命中即毫秒返回；后台静默刷新
    e.respondWith(
      caches.match(norm(req.url)).then(function (cached) {
        var network = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(norm(req.url), copy); }).catch(function () {});
          }
          return res;
        }).catch(function () { return null; });
        if (cached) return cached;                     // 缓存命中 → 立即返回，秒开
        return network.then(function (r) {
          return r || caches.match(shellKey());
        });
      })
    );
  }
  // 其它同源请求（本应用无外部资源，理论上不会触发）：交给浏览器默认处理
});
