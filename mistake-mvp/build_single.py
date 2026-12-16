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
import subprocess
import sys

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


def main():
    css = text("styles.css")
    sdk = text("sdk.bundle.js")
    scripts = [text(n) for n in (
        "data.js", "data-io.js", "sheet.js", "ocr.js", "sync.js", "app.js"
    )]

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

    # 云 SDK 71KB：存成独立 text/plain 数据块，首次连字符串字面量都不构造，
    # 彻底移出首屏关键路径；点拍照识别时才读 textContent 注入执行。
    # 用 data-mvp-sdk 标记，注入器会跳过它（只注入 data-mvp-boot 业务脚本）。
    sdk_block = (
        '<script type="text/plain" data-mvp-sdk>\n%s\n</script>' % safe_script(sdk)
    )
    sdk_boot = (
        "(function(){"
        "window.__loadWorkBuddyCloudSDK=function(){"
        "if(window.WorkBuddyCloud)return Promise.resolve();"
        "if(window.__wbSdkPromise)return window.__wbSdkPromise;"
        "window.__wbSdkPromise=new Promise(function(resolve,reject){"
        "try{var el=document.querySelector('script[data-mvp-sdk]');"
        "if(!el)throw new Error('SDK_BLOCK_MISSING');"
        "var s=document.createElement('script');"
        "s.textContent=el.textContent;document.head.appendChild(s);"
        "window.WorkBuddyCloud?resolve():reject(new Error('SDK_LOAD'));}"
        "catch(e){reject(e);}});"
        "return window.__wbSdkPromise;};})();"
    )

    # 首屏秒开：业务脚本不在解析阶段同步执行，改用 type="text/plain" 数据块
    # 承载源码（浏览器只当文本扫描，不编译、不执行），等静态预渲染首页完成
    # 一次绘制后再按顺序注入执行。71KB SDK 不在这 6 段里，首次完全不解析。
    sources = scripts  # 只注入 6 段业务脚本；sdk_boot 单独拼在注入器前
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
    # sdk_boot 是定义按需加载函数的小脚本（不含 71KB 源码），可立即执行；
    # SDK 源码块放最后，type=text/plain 浏览器只当文本扫描，不构造字符串对象。
    sdk_definer = '<script>\n%s\n</script>' % sdk_boot
    injection = sdk_definer + '\n' + data_blocks + '\n' + boot_loader + '\n' + sdk_block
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
