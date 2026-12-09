#!/usr/bin/env python3
"""把多文件源码打包成 WorkBuddy 发布应用可用的单文件 HTML。

WorkBuddy 托管应用会拦截独立静态资源（js/css/图片外链 403），
所以发布版必须把 CSS、JS、图标、manifest、云 SDK 全部内联进一个 HTML。
多文件版本保留给本机 / GitHub Pages 使用，不改动。

用法：python build_single.py
输出：app.html（与 index.html 同目录，作为发布入口）
"""
from pathlib import Path
import base64
import json
import re

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "app.html"


def text(name):
    return (ROOT / name).read_text(encoding="utf-8")


def data_uri(name, mime):
    raw = (ROOT / name).read_bytes()
    return "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode("ascii"))


def safe_script(code):
    """避免内联 JS 里出现 </script> 提前闭合标签。"""
    return code.replace("</script", "<\\/script")


def main():
    css = text("styles.css")
    sdk = text("sdk.bundle.js")
    scripts = [text(n) for n in (
        "data.js", "data-io.js", "sheet.js", "ocr.js", "sync.js", "app.js"
    )]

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
    # 外部资源改为内联
    html = html.replace('<link rel="manifest" href="manifest.webmanifest">',
                        '<link rel="manifest" href="%s">' % manifest_uri)
    html = html.replace('<link rel="icon" type="image/png" href="icon-192.png">',
                        '<link rel="icon" type="image/png" href="%s">' % icon_uri)
    html = html.replace('<link rel="apple-touch-icon" href="icon-192.png">',
                        '<link rel="apple-touch-icon" href="%s">' % icon_uri)
    html = html.replace('<link rel="stylesheet" href="styles.css">',
                        '<style>\n%s\n</style>' % css)

    # 移除全部外链 script 标签
    html = re.sub(r'<script src="[^"]+"></script>\s*', '', html)

    # 单文件版不注册外部 sw.js（云平台会 403）；数据仍在 localStorage。
    html = re.sub(
        r'<script>\s*/\* 仅在 http\(s\) 下注册 Service Worker.*?</script>\s*',
        '', html, flags=re.S
    )

    # 云 SDK 只在拍照识别时使用：先存成字符串，首屏不解析这 71KB 代码。
    sdk_literal = json.dumps(sdk, ensure_ascii=True).replace('<', '\\u003c').replace('>', '\\u003e')
    sdk_boot = (
        "(function(){var CODE=%s;"
        "window.__loadWorkBuddyCloudSDK=function(){"
        "if(window.WorkBuddyCloud)return Promise.resolve();"
        "if(window.__wbSdkPromise)return window.__wbSdkPromise;"
        "window.__wbSdkPromise=new Promise(function(resolve,reject){"
        "try{var s=document.createElement('script');"
        "s.textContent=CODE;document.head.appendChild(s);"
        "window.WorkBuddyCloud?resolve():reject(new Error('SDK_LOAD'));}"
        "catch(e){reject(e);}});"
        "return window.__wbSdkPromise;};})();" % sdk_literal
    )

    # 首屏秒开：业务脚本不在解析阶段同步执行，改用 type="text/plain" 数据块
    # 承载源码（浏览器只当文本扫描，不编译、不执行），等静态骨架完成一次绘制后
    # 再按顺序注入执行。这样首屏只有 CSS + 骨架 HTML 参与关键渲染路径。
    sources = [sdk_boot] + scripts
    data_blocks = '\n'.join(
        '<script type="text/plain" data-mvp-boot="%d">\n%s\n</script>' % (i, safe_script(code))
        for i, code in enumerate(sources)
    )
    # rAF 回调在首次绘制前触发，回调里再排 setTimeout(0) 让注入落到绘制之后，
    # 保证骨架先真正上屏；后台标签页 rAF 被节流时用短定时器兜底。
    # inject 内幂等守卫防止两条路径重复执行。
    boot_loader = (
        '<script>\n'
        '/* 首屏秒开：先绘制静态骨架，再注入业务脚本 */\n'
        '(function () {\n'
        '  var started = false;\n'
        '  function inject() {\n'
        '    if (started) return;\n'
        '    started = true;\n'
        '    var blocks = document.querySelectorAll(\'script[data-mvp-boot]\');\n'
        '    for (var i = 0; i < blocks.length; i++) {\n'
        '      var s = document.createElement(\'script\');\n'
        '      s.textContent = blocks[i].textContent;\n'
        '      document.head.appendChild(s);\n'
        '    }\n'
        '  }\n'
        '  if (window.requestAnimationFrame) {\n'
        '    requestAnimationFrame(function () { setTimeout(inject, 0); });\n'
        '    setTimeout(inject, 300);\n'
        '  } else {\n'
        '    setTimeout(inject, 0);\n'
        '  }\n'
        '})();\n'
        '</script>'
    )
    injection = data_blocks + '\n' + boot_loader
    shell = html.replace('</body>', '\n</body>')
    html = html.replace('</body>', injection + '\n</body>')
    OUT.write_text(html, encoding="utf-8")

    # 自检：HTML 外壳不能有外链静态资源（脚本内容里的字符串不算）
    leftovers = re.findall(r'(?:src|href)="(?!data:|https?:|#)([^"]+)"', shell)
    if leftovers:
        raise SystemExit("内联遗漏: " + ", ".join(leftovers[:10]))
    print("app.html 生成完毕: %.1f KB" % (OUT.stat().st_size / 1024))


if __name__ == "__main__":
    main()
