/* 离线缓存 + 导航硬超时兜底
 * 致命缺陷修复：iOS 主屏冷启动会清空 Cache Storage 并冻结 SW，
 * caches.match() 落空后只能等 e.preloadResponse，而它可能永远挂起；
 * 旧逻辑没有任何超时，respondWith() 永不兑现 → 系统白色启动图卡死。
 * 新逻辑：导航请求用 Promise.race 套硬超时，超时立即交出内联兜底壳 HTML，
 * 保证 SW 在有限时间内一定交出页面；壳脚本会自愈注销旧 SW 并重载。
 * 数据仍在 localStorage，不上传。
 */
var CACHE = 'cuotibeng-u1-v3';
var NAV_TIMEOUT = 2200; /* 导航硬超时（ms）：到点必定交出 HTML */
var ASSETS = [
  './', './index.html', './styles.css',
  './data.js', './data-io.js', './sheet.js', './ocr.js', './sync.js', './app.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png'
];

/* 内联兜底壳：完全自包含、无外链。iOS 冷启动即使缓存被清、网络极慢，
 * 也会在 NAV_TIMEOUT 内拿到这个可见页面（绿色主题 + 提示），而不是白屏。
 * 壳自身的脚本负责：注销所有旧 SW、清空旧缓存、然后强制联网重载真正首页。 */
var FALLBACK_HTML = '<!doctype html><html lang="zh-CN"><head>' +
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
  '<meta name="theme-color" content="#0F6E56"><title>错题小台阶</title>' +
  '<style>*{box-sizing:border-box}html,body{margin:0;height:100%;background:#F2F6F4;color:#173B33;' +
  'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}' +
  '.wrap{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px;text-align:center}' +
  '.mark{width:56px;height:56px;border-radius:16px;background:#0F6E56;color:#fff;display:flex;align-items:center;' +
  'justify-content:center;font-size:28px;font-weight:800;margin-bottom:18px}.wrap h1{font-size:20px;margin:0 0 10px}' +
  '.wrap p{font-size:14px;line-height:1.7;color:#4A6B61;margin:0 0 22px;max-width:280px}' +
  '.btn{border:0;border-radius:12px;background:#0F6E56;color:#fff;font-size:15px;padding:12px 26px;font-weight:600}</style>' +
  '</head><body><div class="wrap"><div class="mark">台</div><h1>错题小台阶</h1>' +
  '<p>正在重新准备今日练习，马上就好……</p><button class="btn" id="retry">点此立即进入</button></div>' +
  '<script>(function(){' +
  'function heal(){try{navigator.serviceWorker.getRegistrations().then(function(rs){' +
  'rs.forEach(function(r){try{r.unregister()}catch(e){}})}).catch(function(){})}catch(e){}' +
  'try{caches.keys().then(function(ks){ks.forEach(function(k){' +
  'try{caches.delete(k)}catch(e){}})}).catch(function(){})}catch(e){}}' +
  'heal();' +
  'var t=setTimeout(function(){location.reload()},900);' +
  'document.getElementById("retry").addEventListener("click",function(){clearTimeout(t);heal();location.reload()});' +
  '})();<\/script></body></html>';

/* 通用 Promise 硬超时：无论下游 Promise 挂起多久，ms 到点必定兑现 fallback。 */
function withTimeout(promise, ms, fallback) {
  return new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () {
      if (!done) { done = true; resolve(fallback); }
    }, ms);
    Promise.resolve(promise).then(function (value) {
      if (!done) { done = true; clearTimeout(timer); resolve(value); }
    }, function () {
      if (!done) { done = true; clearTimeout(timer); resolve(fallback); }
    });
  });
}

function htmlResponse(res) {
  return !!res && res.status === 200;
}

function fallbackResponse() {
  return new Response(FALLBACK_HTML, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(ASSETS.map(function (u) {
      return c.add(u).catch(function () {}); /* 单个资源失败不影响整体安装 */
    }));
  }).catch(function () {}));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k).catch(function () {}); }));
  }).then(function () { return self.clients.claim(); }).catch(function () {}));
});

/* 页面侧自愈通道：拿到页面后主动通知 SW 注销自身 + 清空缓存，
 * 让后续冷启动彻底不再经过这个可能冻结的 SW。 */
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

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (!req || req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  /* 导航请求：硬超时竞速，任何链路挂起都不阻塞 HTML 交付 */
  if (req.mode === 'navigate') {
    e.respondWith(navigateWithDeadline(req, e.preloadResponse));
    return;
  }
  /* 静态资源：缓存优先，网络兜底，同样带超时，失败给空响应而非挂起 */
  e.respondWith(withTimeout(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      });
    }).catch(function () { return Response.error(); }),
    NAV_TIMEOUT,
    Response.error()
  ));
});

function navigateWithDeadline(req, preloadPromise) {
  /* 三条获取路径各自限时，任何一条挂起都不会拖住整体竞速 */
  var fromNetwork = withTimeout(
    fetch(req).then(function (res) {
      if (htmlResponse(res)) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () { return null; }),
    NAV_TIMEOUT - 300,
    null
  );
  var fromCache = withTimeout(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return caches.match('./index.html');
    }).catch(function () { return null; }),
    700,
    null
  );
  var fromPreload = preloadPromise
    ? withTimeout(Promise.resolve(preloadPromise).catch(function () { return null; }), 700, null)
    : Promise.resolve(null);

  /* 谁先拿到有效 HTML 用谁；某条链路先落空不能拖累仍在等网络的其他链路。 */
  var firstHTML = new Promise(function (resolve) {
    var settled = false;
    var pending = 3;
    function offer(res) {
      if (settled) return;
      if (htmlResponse(res)) { settled = true; resolve(res); return; }
      if (--pending === 0) { settled = true; resolve(fallbackResponse()); }
    }
    fromNetwork.then(offer, function () { offer(null); });
    fromCache.then(offer, function () { offer(null); });
    fromPreload.then(offer, function () { offer(null); });
  });

  /* 总硬闸门：无论上面所有 Promise 是否永远挂起，到点必定交出 HTML。 */
  return withTimeout(firstHTML, NAV_TIMEOUT, fallbackResponse());
}
