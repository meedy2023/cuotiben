#!/usr/bin/env python3
"""把多文件源码打包成 WorkBuddy 发布应用可用的单文件入口 HTML。

WorkBuddy 托管应用会拦截同站独立静态资源（js/css/图片外链 403）。
首屏策略：
1) CSS、图标、manifest、完整首页 HTML 内联，HTML 到达即可绘制首页；
2) 6 段业务 JS 不再内嵌到 HTML（体积占 160KB），首帧后从 jsDelivr /
   GitHub Pages 拉取并缓存到 localStorage，按顺序注入执行；
3) 71KB 云 SDK 完全不进首屏，拍照识别时再从 CDN 按需加载。

这样首次冷启动只下载约 30KB 入口 HTML，消除“白屏等待 JS 下载/解析”；
二次启动直接读 localStorage 里的业务代码，无需网络即可秒进。

用法：python build_single.py
输出：app.html（与 index.html 同目录，作为发布入口）
"""
from pathlib import Path
import base64
import json
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "app.html"
SCRIPT_NAMES = ("data.js", "data-io.js", "sheet.js", "ocr.js", "sync.js", "app.js")


def text(name):
    return (ROOT / name).read_text(encoding="utf-8")


def data_uri(name, mime):
    raw = (ROOT / name).read_bytes()
    return "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode("ascii"))


def fnv1a(codes):
    """与前端加载器一致的 FNV-1a 32 位资产指纹，防止 CDN 旧版本混入。"""
    h = 0x811c9dc5
    for byte in "\n".join(codes).encode("utf-8"):
        h = ((h ^ byte) * 0x01000193) & 0xffffffff
    return "%08x" % h


def prerender_home():
    """构建期用真实 app.js 的 render() 生成首屏首页 HTML。
    每次启动 initState() 重置，首屏状态确定，预渲染与 JS 接管后字节一致，无闪烁。
    这样首帧就是完整首页，而不是「正在打开…」一行字（视觉白屏）。"""
    node = "node"
    try:
        out = subprocess.run(
            [node, "_prerender.js"], cwd=str(ROOT),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True
        )
        data = json.loads(out.stdout.decode("utf-8"))
        return data["mainHTML"], data["unitLine"], data["demoBadge"]
    except Exception as exc:  # 预渲染失败则退回静态骨架，不影响构建
        sys.stderr.write("预渲染首页失败，退回静态骨架: %s\n" % exc)
        return None, None, None


def sw_self_heal():
    """冷启动白屏根治（v6）：单文件版不依赖 SW，却在老版本里注册过 sw.js。
    iOS 上已装的 SW 即使新版本不再注册也会继续控制页面、冻结后卡住导航 HTML。
    页面一旦拿到 HTML（热启动能进）就注销所有 SW + 清空 Cache Storage，并重载一次，
    之后冷启动不再经过任何 SW 门控，直达网络。sessionStorage 标记防止重载循环。
    这段脚本极短且放在 <head> 最前，不阻塞首帧绘制。"""
    return '''<script>
/* 冷启动白屏根治 · 一次性迁移：设备若被旧的冻结 SW 控制，页面一旦拿到 HTML
 * （热启动能进），立刻注销全部遗留 SW + 清空损坏缓存，并重载一次。
 * 之后冷启动不再经过任何 SW 门控，直达网络。sessionStorage 标记防重载循环。 */
(function () {
  try {
    if (sessionStorage.getItem('mvp_sw_migrated_v6') === '1') return;
    sessionStorage.setItem('mvp_sw_migrated_v6', '1');
    var hadSW = false;
    var needsReload = false;
    var tasks = [];
    try { hadSW = !!(navigator.serviceWorker && navigator.serviceWorker.controller); } catch (e) {}
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        try { navigator.serviceWorker.controller.postMessage({ type: 'SW_SELF_DESTROY' }); } catch (e) {}
      }
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        tasks.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
          if (regs.length) needsReload = true;
          regs.forEach(function (r) { try { r.unregister(); } catch (e) {} });
        }).catch(function () {}));
      }
    } catch (e) {}
    try {
      if (window.caches && caches.keys) {
        tasks.push(caches.keys().then(function (keys) {
          if (keys.length) needsReload = true;
          keys.forEach(function (k) { try { caches.delete(k); } catch (e) {} });
        }).catch(function () {}));
      }
    } catch (e) {}
    if (hadSW || needsReload) {
      Promise.all(tasks).then(function () { location.reload(); })
        .catch(function () { location.reload(); });
    }
  } catch (e) {}
})();
</script>'''


def asset_loader(version):
    """首帧后拉取业务脚本；校验资产指纹、回落备用 CDN、缓存损坏自动重取。"""
    return '''<script>
/* 首屏秒开 v4.1：轻量入口 + 完整首页；业务脚本校验后注入，首帧点击可排队。 */
(function () {
  var VERSION = '__VERSION__';
  var FILES = ['data.js', 'data-io.js', 'sheet.js', 'ocr.js', 'sync.js', 'app.js'];
  var BASES = [
    'https://cdn.jsdelivr.net/gh/meedy2023/cuotiben@main/mistake-mvp/',
    'https://meedy2023.github.io/cuotiben/mistake-mvp/'
  ];
  var CACHE_KEY = 'mistake_mvp_assets_' + VERSION;
  var started = false;
  var booting = true;
  var pendingClicks = [];

  function hashCodes(codes) {
    var s = codes.join('\\n');
    var bytes = unescape(encodeURIComponent(s));
    var h = 0x811c9dc5;
    for (var i = 0; i < bytes.length; i++) {
      h ^= bytes.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  function validCodes(codes) { return hashCodes(codes) === VERSION; }

  function captureClick(e) {
    if (!booting) return;
    var t = e.target;
    while (t && t !== document && (!t.getAttribute || !t.getAttribute('data-action'))) t = t.parentNode;
    if (!t || t === document) return;
    e.preventDefault();
    e.stopPropagation();
    var attrs = {};
    ['data-action', 'data-view', 'data-skill', 'data-tag', 'data-id'].forEach(function (k) {
      var v = t.getAttribute(k);
      if (v !== null && v !== undefined) attrs[k] = v;
    });
    pendingClicks.push(attrs);
    var m = document.getElementById('msg');
    if (m) { m.textContent = '正在加载，马上就好…'; }
  }
  document.addEventListener('click', captureClick, true);
  function stopCapture() {
    booting = false;
    document.removeEventListener('click', captureClick, true);
  }
  function replayClicks() {
    if (!pendingClicks.length) return;
    setTimeout(function () {
      pendingClicks.forEach(function (attrs) {
        var all = document.querySelectorAll('[data-action]');
        for (var i = 0; i < all.length; i++) {
          var el = all[i], ok = true;
          for (var k in attrs) {
            if (el.getAttribute(k) !== attrs[k]) { ok = false; break; }
          }
          if (ok) { el.click(); break; }
        }
      });
      pendingClicks = [];
    }, 0);
  }
  function injectAll(codes) {
    for (var i = 0; i < codes.length; i++) {
      var s = document.createElement('script');
      s.textContent = codes[i];
      document.head.appendChild(s);
    }
    stopCapture();
    replayClicks();
  }
  function readCache() {
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (!c) return null;
      var codes = FILES.map(function (f) { return c[f]; });
      if (codes.every(function (x) { return typeof x === 'string' && x.length > 100; }) && validCodes(codes)) return c;
    } catch (e) {}
    return null;
  }
  function fetchText(url) {
    return fetch(url, { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    });
  }
  function fetchSet(base) {
    return Promise.all(FILES.map(function (f) {
      return fetchText(base + f + '?v=' + VERSION);
    })).then(function (codes) {
      if (!validCodes(codes)) throw new Error('VERSION_MISMATCH');
      return codes;
    });
  }
  function load() {
    if (started) return;
    started = true;
    var cached = readCache();
    if (cached) {
      injectAll(FILES.map(function (f) { return cached[f]; }));
      return;
    }
    fetchSet(BASES[0]).catch(function () { return fetchSet(BASES[1]); }).then(function (codes) {
      var obj = {};
      FILES.forEach(function (f, i) { obj[f] = codes[i]; });
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(obj)); } catch (e) {}
      injectAll(codes);
    }).catch(function () {
      stopCapture();
      var m = document.getElementById('msg');
      if (m) { m.textContent = '脚本加载失败，请检查网络后重试'; m.classList.add('warn'); }
    });
  }
  if (window.requestAnimationFrame) {
    requestAnimationFrame(function () { setTimeout(load, 0); });
    setTimeout(load, 400);
  } else {
    setTimeout(load, 0);
  }
})();
</script>'''.replace("__VERSION__", version)


def main():
    css = text("styles.css")
    scripts = [text(n) for n in SCRIPT_NAMES]
    asset_version = fnv1a(scripts)

    home_html, unit_line, demo_badge = prerender_home()

    # manifest 内联为 data URI；图标同样内联。
    manifest = json.loads(text("manifest.webmanifest"))
    manifest["icons"] = [
        {
            "src": data_uri("icon-192.png", "image/png"),
            "sizes": "192x192",
            "type": "image/png",
            "purpose": "any",
        },
        {
            "src": data_uri("icon-512.png", "image/png"),
            "sizes": "512x512",
            "type": "image/png",
            "purpose": "any maskable",
        },
    ]
    manifest_uri = "data:application/manifest+json;base64," + base64.b64encode(
        json.dumps(manifest, ensure_ascii=False).encode("utf-8")
    ).decode("ascii")
    icon_uri = data_uri("icon-192.png", "image/png")

    html = text("_template.html.txt")
    # 冷启动自愈脚本放 <head> 最前：页面一加载就注销遗留 SW + 清缓存。
    # 注意必须早于任何样式/首页，确保即便旧 SW 命中缓存交付了旧页面，也能立即自愈。
    html = html.replace('<head>', '<head>\n' + sw_self_heal(), 1)
    # 构建期预渲染：把静态「正在打开」骨架替换成完整首页，首帧即可见内容。
    # 用 data-prerender 标记；JS 接管后 render() 生成完全相同的内容，无闪烁。
    if home_html:
        html = re.sub(
            r'(<main id="main"[^>]*>).*?(</main>)',
            lambda m: m.group(1) + home_html + m.group(2),
            html, count=1, flags=re.S
        )
        if unit_line:
            html = html.replace('<p id="unitLine"></p>',
                                '<p id="unitLine">%s</p>' % unit_line)
        if demo_badge:
            html = html.replace('<span class="badge" id="demoBadge"></span>',
                                '<span class="badge" id="demoBadge">%s</span>' % demo_badge)
        # 标记首屏内容已由真实 render() 生成：app.js 启动时跳过重复 innerHTML，
        # 避免首帧后再次整块重建首页造成二次布局/闪烁。
        html = html.replace('<main id="main" tabindex="-1">',
                            '<main id="main" tabindex="-1" data-prerender="1">', 1)
    # 外部资源改为内联
    html = html.replace('<link rel="manifest" href="manifest.webmanifest">',
                        '<link rel="manifest" href="%s">' % manifest_uri)
    html = html.replace('<link rel="icon" type="image/png" href="icon-192.png">',
                        '<link rel="icon" type="image/png" href="%s">' % icon_uri)
    html = html.replace('<link rel="apple-touch-icon" href="icon-192.png">',
                        '<link rel="apple-touch-icon" href="%s">' % icon_uri)
    html = html.replace('<link rel="stylesheet" href="styles.css">',
                        '<style>\n%s\n</style>' % css)

    # 移除模板里的全部外链 script 标签（业务脚本改由首帧后按需拉取）。
    html = re.sub(r'<script src="[^"]+"></script>\s*', '', html)

    # 单文件版不注册外部 sw.js（云平台会 403）；数据仍在 localStorage。
    html = re.sub(
        r'<script>\s*/\* 仅在 http\(s\) 下注册 Service Worker.*?</script>\s*',
        '', html, flags=re.S
    )

    injection = asset_loader(asset_version)
    shell = html.replace('</body>', '\n</body>')
    html = html.replace('</body>', injection + '\n</body>')
    OUT.write_text(html, encoding="utf-8")

    # 自检：HTML 外壳不能有外链静态资源（脚本内容里的字符串不算）
    leftovers = re.findall(r'(?:src|href)="(?!data:|https?:|#)([^"]+)"', shell)
    if leftovers:
        raise SystemExit("内联遗漏: " + ", ".join(leftovers[:10]))
    print("app.html 生成完毕: %.1f KB (资产版本 %s)" % (OUT.stat().st_size / 1024, asset_version))


if __name__ == "__main__":
    main()
