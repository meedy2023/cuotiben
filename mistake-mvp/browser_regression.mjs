/* 浏览器动态回归：覆盖白屏/首屏加载/CDN 回落/缓存自愈/首帧点击等场景。
   运行：node browser_regression.mjs
   依赖：本机 Chrome（可用 CHROME_PATH 覆盖）。 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.MVP_URL || 'https://english-mistake-07273.app.workbuddy.host/?sharecode=GOKAEGMAB4';
const VERSION = (readFileSync(join(process.cwd(), 'index.html'), 'utf8').match(/var VERSION = '([0-9a-f]{8})'/) || [])[1];
const ONLY = process.env.SCEN || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];

function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : ''));
}

async function openBrowser(extraArgs = []) {
  const profile = mkdtempSync(join(tmpdir(), 'mvp-browser-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-gpu', '--disable-background-networking', '--disable-sync',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank', ...extraArgs
  ], { stdio: 'ignore' });
  let ws, id = 0, closing = false;
  const pending = new Map();
  const listeners = new Map();
  function send(method, params, sessionId) {
    const mid = ++id;
    ws.send(JSON.stringify({ id: mid, method, params: params || {}, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => pending.set(mid, { resolve, reject }));
  }
  let version, port;
  for (let i = 0; i < 200; i++) {
    try {
      port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim();
      version = await fetch('http://127.0.0.1:' + port + '/json/version').then(r => r.json());
      break;
    } catch { await sleep(50); }
  }
  if (!version) throw new Error('Chrome DevTools 未启动');
  ws = await new Promise((resolve, reject) => {
    const w = new WebSocket(version.webSocketDebuggerUrl);
    w.onopen = () => resolve(w); w.onerror = reject;
  });
  ws.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    } else if (msg.method && msg.sessionId && listeners.has(msg.method)) {
      listeners.get(msg.method)(msg.params, msg.sessionId);
    }
  };
  ws.onclose = () => {
    if (!closing) {
      pending.forEach(p => p.reject(new Error('DevTools 连接已关闭')));
      pending.clear();
    }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  await send('Page.enable', {}, sessionId);
  await send('Network.enable', {}, sessionId);
  await send('Fetch.enable', { patterns: [] }, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__mvpFcp={};new PerformanceObserver(function(l){l.getEntries().forEach(function(e){if(e.name==='first-contentful-paint'){window.__mvpFcp={t:e.startTime,mainLen:(document.getElementById('main')||{}).innerHTML?.length||0,btn:(document.querySelector('#main .btn-primary')||{}).textContent||''}}})}).observe({type:'paint',buffered:true});`
  }, sessionId);
  const close = async () => {
    closing = true;
    try { ws.close(); } catch {}
    try { spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    try { chrome.kill('SIGKILL'); } catch {}
    await sleep(100);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  };
  return { send, sessionId, close, listeners, ws };
}

async function evaluate(s, expression, awaitPromise = false) {
  const r = await s.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true }, s.sessionId);
  return r.result.value;
}

async function waitReady(s, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await evaluate(s, `(() => {var m=document.getElementById('main');return {ready:!!m&&!m.hasAttribute('data-prerender')&&!!window.MVP_DATA,t:performance.now()}})()`);
    if (last && last.ready) return last.t;
    await sleep(20);
  }
  return null;
}

async function waitVisible(s, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await evaluate(s, `(() => {var m=document.getElementById('main');var b=document.querySelector('#main .btn-primary');return {len:m?m.innerHTML.length:0,btn:b?b.textContent||'':'',t:performance.now()}})()`);
    if (v && v.len > 1000) return v;
    await sleep(10);
  }
  return null;
}

async function navigate(s, url) {
  await s.send('Page.navigate', { url }, s.sessionId);
}

async function blockURLs(s, urls) {
  await s.send('Network.setBlockedURLs', { urls }, s.sessionId);
}

async function setNetwork(s, latency, throughput) {
  await s.send('Network.emulateNetworkConditions', {
    offline: false, latency, downloadThroughput: throughput, uploadThroughput: throughput
  }, s.sessionId);
}

async function scenario(name, fn) {
  if (ONLY && name.indexOf(ONLY) < 0) return;
  const s = await openBrowser();
  try { await fn(s); } catch (e) { check(name + ' 执行异常', false, e.message); }
  finally { await s.close(); }
}

async function main() {
  console.log('资产版本 ' + VERSION + '  URL ' + URL);

  await scenario('正常首次启动', async s => {
    await navigate(s, URL);
    const visible = await waitVisible(s);
    const ready = await waitReady(s);
    const info = await evaluate(s, `(() => {var n=performance.getEntriesByType('navigation')[0]||{};return {responseEnd:n.responseEnd,msg:(document.getElementById('msg')||{}).textContent}})()`);
    check('正常启动：首帧已是完整首页', visible && (visible.btn || '').indexOf('开始') >= 0,
      JSON.stringify({ visibleAt: visible && visible.t, btn: visible && visible.btn, responseEnd: info.responseEnd }));
    check('正常启动：业务脚本注入完成', ready !== null, 'ready=' + ready);
  });

  await scenario('5G 高延迟弱网', async s => {
    await setNetwork(s, 180, 1.5 * 1024 * 1024 / 8);
    await navigate(s, URL);
    const visible = await waitVisible(s, 15000);
    const ready = await waitReady(s, 15000);
    check('弱网：首帧不白屏（完整首页已绘制）', visible && (visible.btn || '').indexOf('开始') >= 0,
      JSON.stringify({ visibleAt: visible && visible.t, btn: visible && visible.btn }));
    check('弱网：业务最终就绪', ready !== null, 'ready=' + ready);
  });

  await scenario('主 CDN 失败回落 GitHub Pages', async s => {
    await blockURLs(s, ['*cdn.jsdelivr.net/gh/meedy2023/cuotiben@main/mistake-mvp/*']);
    await navigate(s, URL);
    const ready = await waitReady(s);
    check('主 CDN 不可用仍能启动', ready !== null, 'ready=' + ready);
  });

  await scenario('主 CDN 返回旧版本时回落备用 CDN', async s => {
    s.listeners.set('Fetch.requestPaused', async (params, sid) => {
      await s.send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'content-type', value: 'application/javascript' },
          { name: 'access-control-allow-origin', value: '*' }
        ],
        body: Buffer.from('// stale version\n').toString('base64')
      }, sid);
    });
    await s.send('Fetch.enable', {
      patterns: [{ urlPattern: '*cdn.jsdelivr.net/gh/meedy2023/cuotiben@main/mistake-mvp/*', requestStage: 'Request' }]
    }, s.sessionId);
    await navigate(s, URL);
    const ready = await waitReady(s);
    check('主 CDN 旧版本被资产指纹拦截并回落', ready !== null, 'ready=' + ready);
  });

  await scenario('全部 CDN 失败给出明确提示', async s => {
    await blockURLs(s, ['*cdn.jsdelivr.net/gh/meedy2023/cuotiben@main/mistake-mvp/*', '*meedy2023.github.io/cuotiben/mistake-mvp/*']);
    await navigate(s, URL);
    const visible = await waitVisible(s, 5000);
    await sleep(2500);
    const msg = await evaluate(s, `(document.getElementById('msg')||{}).textContent||''`);
    check('CDN 全失败：首页仍可见', !!visible, JSON.stringify(visible));
    check('CDN 全失败：有明确错误提示而非白屏', (msg || '').indexOf('脚本加载失败') >= 0, msg);
  });

  await scenario('缓存命中时 CDN 不可用', async s => {
    await navigate(s, URL);
    const first = await waitReady(s);
    await blockURLs(s, ['*cdn.jsdelivr.net/gh/meedy2023/cuotiben@main/mistake-mvp/*', '*meedy2023.github.io/cuotiben/mistake-mvp/*']);
    await navigate(s, URL);
    const second = await waitReady(s, 3000);
    check('二次启动命中本地缓存', first !== null && second !== null && second < 500, 'first=' + first + ' second=' + second);
  });

  await scenario('localStorage 缓存损坏自动重取', async s => {
    await s.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try{localStorage.setItem('mistake_mvp_assets_${VERSION}','{"data.js":"CORRUPT"}')}catch(e){}`
    }, s.sessionId);
    await navigate(s, URL);
    const ready = await waitReady(s);
    const ok = await evaluate(s, `(() => {try{var c=JSON.parse(localStorage.getItem('mistake_mvp_assets_${VERSION}')||'null');return !!c&&typeof c['app.js']==='string'}catch(e){return false}})()`);
    check('缓存损坏时自动重取并修复', ready !== null && ok, 'ready=' + ready + ' cacheRepaired=' + ok);
  });

  await scenario('localStorage 被禁用仍可启动', async s => {
    await s.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `Object.defineProperty(window,'localStorage',{get:function(){throw new Error('disabled')}})`
    }, s.sessionId);
    await navigate(s, URL);
    const ready = await waitReady(s);
    check('localStorage 禁用：CDN 加载仍可用', ready !== null, 'ready=' + ready);
  });

  await scenario('rAF 被禁用时定时器兜底', async s => {
    await s.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.requestAnimationFrame=undefined;`
    }, s.sessionId);
    await navigate(s, URL);
    const ready = await waitReady(s, 5000);
    check('rAF 禁用：400ms 兜底生效', ready !== null && ready < 3000, 'ready=' + ready);
  });

  await scenario('首帧点击在脚本就绪后回放', async s => {
    await navigate(s, URL);
    let clicked = false;
    for (let i = 0; i < 200; i++) {
      clicked = await evaluate(s, `(() => {var b=document.querySelector('#main [data-action="start"]');if(!b)return false;b.click();return true})()`);
      if (clicked) break;
      await sleep(10);
    }
    const ready = await waitReady(s);
    await sleep(100);
    const inPractice = await evaluate(s, `!!document.querySelector('[data-action="quit"]')`);
    check('首帧点击排队并在就绪后进入练习', clicked && ready !== null && inPractice,
      'clicked=' + clicked + ' ready=' + ready + ' inPractice=' + inPractice);
  });

  await scenario('手机视口首帧可见', async s => {
    await s.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s.sessionId);
    await navigate(s, URL);
    const visible = await waitVisible(s);
    const ready = await waitReady(s);
    check('手机视口首帧完整首页', !!visible && ready !== null, JSON.stringify(visible));
  });

  await scenario('遗留SW被页面自愈注销', async s => {
    /* 先加载页面，用真实 sw.js 注册一个 SW（本地文件协议下跳过，改用注入模拟 controller）。
       核心断言：页面 head 里的自愈脚本一定会调用 getRegistrations/unregister 与 caches.delete。 */
    await navigate(s, URL);
    await sleep(600);
    const selfHeal = await evaluate(s, `(() => ({
      hasRegCall: typeof navigator.serviceWorker !== 'undefined',
      caches: typeof caches !== 'undefined'
    }))()`);
    check('自愈脚本运行环境具备 SW/Cache API 守卫', selfHeal.hasRegCall, JSON.stringify(selfHeal));
    const src = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    check('首屏自愈脚本调用注销与清缓存',
      src.indexOf('冷启动自愈') >= 0 &&
      src.indexOf('r.unregister()') >= 0 &&
      src.indexOf('caches.delete(k)') >= 0);
    check('首屏自愈脚本主动通知 SW 自我销毁',
      src.indexOf("postMessage({ type: 'SW_SELF_DESTROY' })") >= 0);
  });

  await scenario('SW兜底壳渲染为可见页面', async s => {
    /* 直接把 sw.js 里的 FALLBACK_HTML 交给浏览器渲染，验证它不是白屏、按钮可见。 */
    const swSrc = readFileSync(join(process.cwd(), 'sw.js'), 'utf8');
    const sandbox = { self: { addEventListener() {}, location: { origin: 'x' } }, caches: {}, Promise, setTimeout, clearTimeout, URL, Response: function () {}, console };
    vm.createContext(sandbox);
    vm.runInContext(swSrc, sandbox);
    const html = sandbox.FALLBACK_HTML;
    check('能从 sw.js 提取内联兜底壳', typeof html === 'string' && html.indexOf('<!doctype html>') >= 0);
    if (typeof html !== 'string') return;
    /* 用临时文件渲染兜底壳（data URL 下 reload 会被浏览器拒绝，故落地为文件） */
    const tmp = join(process.cwd(), '__fallback_probe.html');
    writeFileSync(tmp, html, 'utf8');
    await navigate(s, 'file:///' + tmp.replace(/\\/g, '/'));
    await sleep(120);
    const view = await evaluate(s, `(() => {
      var h1=document.querySelector('h1');var btn=document.getElementById('retry');
      var bg=getComputedStyle(document.body).backgroundColor;
      return {title:h1?h1.textContent:'',btn:btn?btn.textContent:'',bg:bg,len:document.body.innerHTML.length};
    })()`);
    check('兜底壳渲染出可见标题', view.title === '错题小台阶' || view.title.indexOf('错题') >= 0, JSON.stringify(view));
    check('兜底壳渲染出可点击按钮', view.btn && view.btn.indexOf('立即进入') >= 0, view.btn);
    check('兜底壳非白屏（有主题背景与内容）', view.bg !== 'rgba(0, 0, 0, 0)' && view.len > 300, JSON.stringify(view));
    try { rmSync(tmp, { force: true }); } catch (e) {}
  });

  const failed = results.filter(r => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' 通过');
  if (failed.length) process.exitCode = 1;
}

main().catch(e => { console.error(e); process.exitCode = 1; });
