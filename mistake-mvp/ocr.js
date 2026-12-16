/* 拍照切题与识错模块
   参考「语文生字拍照识错」已验证方案（cuotiben/index.html）：
   - 主识别用视觉大模型，本地 RapidOCR 只做版面定位，不承担手写体结论
   - 结构化提示词：三步判别 + 红笔语义 + 反面案例 + 严格 JSON
   - 一致性校正：词表锚点 + 禁止把孩子错拼当正确答案 + 合法性过滤
   - 人在回路：核对页只读、逐条勾选，家长确认后才入库
   - 工程稳健性：智能切片 / 流式 / 低思考强度 / 并发 / 45s 硬超时 abort
   本单元改成英语场景：错的是单词拼写、冠词、介词、缩写与书写规范。 */
(function () {
  'use strict';

  var D = window.MVP_DATA;

  /* 云配置：本应用（英语错题小台阶）专属的 WorkBuddy 云服务。
     AI 识别只允许在 endpoint 对应的正式域名下调用。
     publishableKey 是公开标识（本身无权限），服务端按 Origin 精确校验。
     单文件发布版不再内联 SDK：首屏只保留业务源码，拍照时从 sdkUrl 按需加载；
     __loadWorkBuddyCloudSDK 分支仅为兼容旧缓存版本保留。 */
  var CONFIG = {
    endpoint: 'https://english-mistake-07273.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_qrmvoK7yHBHTJIl4AqpDyX_CbsPNSSZJc2Cmzb31v7qMlpiUKa5UUs3',
    sdkUrl: 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js'
  };

  var VISION_PRIORITY = ['glm-5.3-flash', 'deepseek-v4.1-flash', 'deepseek-v4-flash', 'minimax-m3.1-flash'];

  var SCAN_PROMPT = [
    '小学三年级英语作业批改助手（Unit 1 School things & colours）。只输出 JSON，不要解释。',
    '第一步 判定图片：不是孩子手写的英语作业/练习 → {"errors":[],"skip":"原因"}，禁止编造。',
    '第二步 判定对错（分两种情况，每题必须输出 basis 字段）：',
    '情况A 有红笔批改：红色长勾 ✓ 或弧线 = 写对，一律不报，哪怕字迹看着不规范；',
    '  红叉 X 或红圈圈住某个字母/词 = 写错，才报；basis="red-mark"，mark 填实际红笔标记；',
    '  红笔写在旁边的订正示范不是孩子的答案；-2 / -4 之类扣分数字只用于定位，不要写进输出，也不要用来推断错因。',
    '情况B 整题没有任何红笔批改：改用答案比对给结论——按印刷题干、配图物品与中文释义推出本单元标准答案，',
    '  逐字母比对孩子手写，只有明确写错才报；basis="answer-compare"，mark 填"无红笔·答案比对"；',
    '  写得潦草但字母齐全且正确的不报；问答/造句等没有唯一答案的题不报；手写无法辨认的不报并在 skip 说明；',
    '  这类结论 confidence 一律填 low、needConfirm 填 true，绝不能给 high，也不自动入库。',
    '第三步 取正确答案（防串词、防把错拼当正确形式）：',
    '- 先照抄印刷题干（含图片物品与中文释义）到 prompt；child 逐字母还原孩子手写原样，保留连写、漏撇号、大小写。',
    '- correct 必须是教材里的正确形式，绝不能填 child，也不能填形近词或别的题的答案。',
    '- 单数可数名词前漏 a/an 记 syntax.article；固定搭配漏 at/for 记 syntax.preposition；',
    '  What\'s / Let\'s 漏撇号记 syntax.contraction；词间连写、句首小写记 mechanics.spacing；',
    '  漏字母记 spell.omission；拼错字母记 spell.substitution；答句与图不符记 qa.mismatch。',
    '- confidence 三档：high（逐字母可辨）/ medium（字迹潦草或错因需推断）/ low（须家长对照原图）。',
    '反面案例（务必避免）：',
    '- "Is it pen?" 被叉 → correct="a pen", tag="syntax.article"，不是拼写错误。',
    '- "What\'s your name?" 旁是红勾 → 不报，绝不能报成 Whats 缺撇号。',
    '- "f_nd" 里孩子填 o 被红圈 → child="fond", correct="find", tag="spell.omission"。',
    '- "This is my penellcase." 被叉 → correct="pencil case"（两个词中间要空格）。',
    '- "Issit a pencil?" 被叉 → correct="Is it a pencil?", tag="mechanics.spacing"。',
    '- 没有红笔时 "ruler" 写得潦草但字母齐全 → 不报，不能靠答案比对判成错；没有唯一答案的造句题也不报。',
    '- 没有红笔时 "I have a pencil." 与图中铅笔一致 → 不报，不要为了凑错题而报。',
    '输出格式：{"errors":[{"page":"第2页 4(1)","prompt":"印刷题干","child":"孩子原样","correct":"正确形式","tag":"标签","confidence":"high","basis":"red-mark 或 answer-compare","mark":"红笔标记或 无红笔·答案比对","needConfirm":false,"note":"一句话"}]}'
  ].join('\n');

  var TAG_IDS = D.ERROR_TAGS.map(function (t) { return t.id; });
  var TAG_SKILL = {};
  D.ERROR_TAGS.forEach(function (t) { TAG_SKILL[t.id] = t.skill; });

  /* ---------- 纯逻辑：可被 Node 直接回归测试 ---------- */

  function extractJSON(text) {
    var s = String(text || '').indexOf('{');
    var e = String(text || '').lastIndexOf('}');
    if (s < 0 || e <= s) return null;
    try { return JSON.parse(String(text).slice(s, e + 1)); } catch (err) { return null; }
  }

  function cutCountFor(w, h) {
    if (!w || !h) return 1;
    var ratio = Math.max(w, h) / Math.min(w, h);
    return ratio > 1.3 ? Math.min(3, Math.max(2, Math.round(ratio / 1.2))) : 1;
  }

  function lev(a, b) {
    a = String(a || '').toLowerCase(); b = String(b || '').toLowerCase();
    var row = [], i, j;
    for (j = 0; j <= b.length; j++) row[j] = j;
    for (i = 1; i <= a.length; i++) {
      var prev = row[0]; row[0] = i;
      for (j = 1; j <= b.length; j++) {
        var tmp = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return row[b.length];
  }

  /* 一致性校正：对应语文版 reconcileChar。
     AI 常在 note 里推对了、结构化字段却填了孩子错拼，这里用词表锚点兜底。 */
  function reconcile(it) {
    var marks = [];
    var basis = String(it.basis || '').trim() === 'answer-compare' ? 'answer-compare' : 'red-mark';
    var child = String(it.child || '').trim();
    var correct = String(it.correct || '').trim();
    var note = String(it.note || '').trim();
    var norm = D.normWord;

    // ① correct 与 child 一样 → 明显把错拼当正确答案，不采信
    if (correct && norm(correct) === norm(child)) {
      correct = ''; marks.push('清除与错拼相同的正确答案');
    }

    // ② correct 不在本单元词表 → 用「应为X / should be X」或最近词表词低置信校正
    if (correct && !D.inWordBank(correct)) {
      var m = note.match(/应为\s*([A-Za-z][A-Za-z' ]{1,24})/) ||
              note.match(/(?:correct|should be)\s*[：:]?\s*([A-Za-z][A-Za-z' ]{1,24})/i);
      var candidate = m ? norm(m[1]) : '';
      if (candidate && D.inWordBank(candidate)) { correct = candidate; marks.push('按说明'); }
      else {
        var best = '', bestD = 99;
        D.WORD_BANK.forEach(function (w) {
          var d = lev(norm(w), norm(correct));
          if (d < bestD) { bestD = d; best = w; }
        });
        if (bestD <= 2 && norm(best) !== norm(child)) { correct = best; marks.push('按词表近形'); }
      }
      if (!marks.length || !D.inWordBank(correct)) marks.push('词表外待确认');
    }

    // ③ 标签必须落在白名单；顺带按标签回填技能节点
    if (TAG_IDS.indexOf(it.tag) < 0) {
      it.tag = 'spell.substitution';
      marks.push('标签归一');
    }

      if (!correct) marks.push('无可靠正确答案');

      it.child = child.slice(0, 60);
      it.correct = correct.slice(0, 60);
    it.note = note.slice(0, 100);
    it.tag = it.tag;
    it.skill = TAG_SKILL[it.tag];
    it.basis = basis;
    /* 无红笔、按答案比对得出的结论：一律降级为 low + 待确认，绝不自动入库。
       有红笔仍按原置信度走，保持既有链路不变。 */
    if (basis === 'answer-compare') {
      it.confidence = 'low';
      it.needConfirm = true;
      if (!it.mark || it.mark.indexOf('无红笔') < 0) it.mark = '无红笔·答案比对';
      marks.push('无红笔按答案比对');
    }
    it._fixed = marks.join('+');
    it.needConfirm = it.needConfirm || it.confidence !== 'high' ||
      marks.some(function (x) { return x.indexOf('待确认') >= 0 || x.indexOf('清除') >= 0; });
    return it;
  }

  /* 合法性过滤：只收 ASCII 英文答案、标签合法、字段限长，杜绝幻觉串混进核对列表 */
  function normalizeCandidates(list) {
    var out = [], seen = {};
    (list || []).forEach(function (x) {
      if (!x || typeof x !== 'object') return;
      var child = String(x.child || '').trim();
      var correct = String(x.correct || '').trim();
      if (!child || !correct) return;
      if (!/^[\x20-\x7E’]+$/.test(correct)) return;   // correct 必须是英文/标点，不含中文
      if (D.normWord(child) === D.normWord(correct)) return;  // 两者相同 = 没写错
      var conf = ['high', 'medium', 'low'].indexOf(x.confidence) >= 0 ? x.confidence : 'medium';
      var it = reconcile({
        page: String(x.page || '未标位置').trim().slice(0, 24),
        skill: x.skill,
        prompt: String(x.prompt || '').trim().slice(0, 90),
        visual: String(x.visual || '').trim().slice(0, 24),
        child: child,
        correct: correct,
        tag: String(x.tag || '').trim(),
        confidence: conf,
        basis: String(x.basis || '').trim(),
        needConfirm: !!x.needConfirm,
        mark: String(x.mark || '').trim().slice(0, 24),
        note: String(x.note || '').trim()
      });
      // 校正后仍没有可靠正确答案 → 宁可漏收，也不把幻觉词放进核对列表
      if (!it.correct || D.normWord(it.correct) === D.normWord(it.child)) return;
      var key = it.page + '|' + D.normWord(it.child) + '|' + D.normWord(it.correct);
      if (seen[key]) return;
      seen[key] = true;
      it.id = 'O' + Date.now().toString(36) + '-' + out.length;
      out.push(it);
    });
    return out;
  }

  /* ---------- 云与视觉模型 ---------- */

  var _cloud = null, _visionCache, _visionNullAt = 0;

  function officialHost() {
    try { return new URL(CONFIG.endpoint).host; } catch (e) { return ''; }
  }
  function isOfficialHost() {
    return typeof location !== 'undefined' && location.host === officialHost();
  }

  function ensureSdk() {
    if (window.WorkBuddyCloud) return Promise.resolve();
    if (window.__loadWorkBuddyCloudSDK) return window.__loadWorkBuddyCloudSDK();
    return new Promise(function (resolve, reject) {
      if (!CONFIG.sdkUrl) { reject(new Error('NO_SDK')); return; }
      var s = document.createElement('script');
      s.src = CONFIG.sdkUrl;
      s.onload = function () { window.WorkBuddyCloud ? resolve() : reject(new Error('SDK_LOAD')); };
      s.onerror = function () { reject(new Error('SDK_LOAD')); };
      document.head.appendChild(s);
    });
  }

  function getCloud() {
    if (!_cloud && window.WorkBuddyCloud) {
      _cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: CONFIG.endpoint,
        oauthRelayBaseUrl: CONFIG.oauthRelayBaseUrl,
        publishableKey: CONFIG.publishableKey
      });
    }
    return _cloud;
  }

  function getVisionModel(cloud) {
    if (_visionCache !== undefined) {
      if (_visionCache && _visionCache.id) return Promise.resolve(_visionCache);
      if (_visionCache === null && _visionNullAt && Date.now() - _visionNullAt < 5 * 60 * 1000) return Promise.resolve(null);
    }
    return Promise.resolve(cloud.llm.models.list()).then(function (models) {
      var usable = (models || []).filter(function (m) {
        return m.enabled !== false && m.disabled !== true && m.supportsImages === true;
      });
      var pick = null;
      VISION_PRIORITY.forEach(function (id) {
        if (!pick) pick = usable.find(function (m) { return m.id === id; }) || null;
      });
      if (!pick) pick = usable[0] || null;
      _visionCache = pick ? { id: pick.id, effort: 'low' } : null;
      _visionNullAt = pick ? 0 : Date.now();
      return _visionCache;
    });
  }

  function friendlyError(err) {
    var code = err && err.error && err.error.code || '';
    if (!isOfficialHost()) return 'AI 识别只在正式发布域名可用。';
    if (code.indexOf('auth_') === 0) return '识别服务拒绝了本次请求（发布域名不匹配）。';
    if (code.indexOf('quota_') === 0) return '识别额度已用完或限流中，请稍后再试。';
    if (code.indexOf('gateway_') === 0 || code.indexOf('model_') === 0) return 'AI 服务暂时不可用，请稍后重试。';
    if (err && err.message === 'NO_SDK') return '未加载云 SDK，请检查网络后重试。';
    if (err && err.message === 'SDK_LOAD') return '云 SDK 加载失败，请检查网络。';
    return '识别失败：' + ((err && err.message) || '未知错误') + '，请重试。';
  }

  /* ---------- 智能切片（参考语文版：切点落在行间空白 + 8% 重叠 + 1280/JPEG0.72） ---------- */

  function blankRatios(canvas, ctx, w, h, landscape, n) {
    try {
      var probe = document.createElement('canvas');
      var pw = 240, ph = Math.max(1, Math.round(240 * h / w));
      probe.width = pw; probe.height = ph;
      var pc = probe.getContext('2d');
      pc.drawImage(canvas, 0, 0, pw, ph);
      var data = pc.getImageData(0, 0, pw, ph).data;
      var dark = [];
      var len = landscape ? pw : ph;
      for (var i = 0; i < len; i++) {
        var c = 0, total = 0;
        for (var j = 0; j < (landscape ? ph : pw); j++) {
          var x = landscape ? i : j, y = landscape ? j : i;
          var k = (y * pw + x) * 4;
          var v = (data[k] + data[k + 1] + data[k + 2]) / 3;
          if (v < 170) c++;
          total++;
        }
        dark.push(c / Math.max(total, 1));
      }
      var cuts = [];
      for (var s = 1; s < n; s++) {
        var target = s / n, best = target, bestV = 9;
        var lo = Math.max(0, Math.floor((target - 0.10) * len));
        var hi = Math.min(len - 1, Math.ceil((target + 0.10) * len));
        for (var t = lo; t <= hi; t++) { if (dark[t] < bestV) { bestV = dark[t]; best = t / len; } }
        cuts.push(best);
      }
      return cuts;
    } catch (e) {
      var out = []; for (var q = 1; q < n; q++) out.push(q / n); return out;
    }
  }

  function processPhoto(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var decode = img.decode ? img.decode().catch(function () {}) : Promise.resolve();
        decode.then(function () {
          var W = img.width, H = img.height;
          if (!W || !H) { reject(new Error('DECODE_BLANK')); return; }
          var landscape = W >= H;
          var n = cutCountFor(W, H);
          var fullLong = landscape ? W : H, shortSide = landscape ? H : W;
          var probe = document.createElement('canvas');
          probe.width = W; probe.height = H;
          var pctx = probe.getContext('2d');
          pctx.drawImage(img, 0, 0, W, H);
          var ratios = n > 1 ? blankRatios(probe, pctx, W, H, landscape, n) : [];
          var cuts = ratios.map(function (r) { return Math.round(r * fullLong); });
          var ov = Math.round(fullLong / n * 0.08);
          var tiles = [];
          for (var i = 0; i < n; i++) {
            var lo = i === 0 ? 0 : Math.max(0, cuts[i - 1] - ov);
            var hi = i === n - 1 ? fullLong : Math.min(fullLong, cuts[i] + ov);
            var span = hi - lo;
            var k = Math.min(1, 1280 / Math.max(span, shortSide));
            var c = document.createElement('canvas');
            var ctx = c.getContext('2d');
            if (landscape) {
              c.width = Math.round(span * k); c.height = Math.round(H * k);
              ctx.drawImage(img, -Math.round(lo * k), 0, Math.round(W * k), Math.round(H * k));
            } else {
              c.width = Math.round(W * k); c.height = Math.round(span * k);
              ctx.drawImage(img, 0, -Math.round(lo * k), Math.round(W * k), Math.round(H * k));
            }
            tiles.push(c.toDataURL('image/jpeg', 0.72));
            c.width = 0;
          }
          var pk = Math.min(1, 1200 / Math.max(W, H));
          var pc = document.createElement('canvas');
          pc.width = Math.round(W * pk); pc.height = Math.round(H * pk);
          pc.getContext('2d').drawImage(img, 0, 0, pc.width, pc.height);
          var preview = pc.toDataURL('image/jpeg', 0.75);
          pc.width = 0;
          resolve({ tiles: tiles, preview: preview });
        }).catch(reject);
      };
      img.onerror = function () { reject(new Error('DECODE_FAIL')); };
      img.src = src;
    });
  }

  /* ---------- UI 状态与人在回路 ---------- */

  var PHOTOS = [];      // 切片后的 dataURL，后台用
  var ORIGINALS = [];   // 原照片预览
  var PENDING = [];     // 待核对候选
  var controllers = new Set();
  var hostEl = null, onAdd = null, busy = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function status(text, kind) {
    var el = document.getElementById('ocrStatus');
    if (el) el.innerHTML = '<span class="' + (kind || '') + '">' + esc(text) + '</span>';
  }
  function configure(opts) {
    opts = opts || {};
    if (opts.onAdd) onAdd = opts.onAdd;
    if (opts.config) Object.assign(CONFIG, opts.config);
  }

  function offlineCandidates() {
    return D.SEED_MISTAKES.map(function (m) {
      return {
        page: m.page, prompt: m.prompt, visual: m.visual, child: m.child,
        correct: m.correct, tag: m.tag, confidence: m.confidence || 'medium',
        needConfirm: !!m.needConfirm, mark: m.mark || '', note: m.note || '',
        skill: m.skill
      };
    });
  }

  function renderResults() {
    var box = document.getElementById('ocrResults');
    if (!box) return;
    if (!PENDING.length) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    var need = PENDING.filter(function (p) { return p.needConfirm; }).length;
    box.innerHTML = '<h3>核对识别结果</h3>' +
      '<p class="small muted">勾选加入，取消跳过，内容不可改。无红笔的结论一律待确认。' +
      (need ? '<b>' + need + ' 条待确认</b>，请对照原图。' : '') + '</p>' +
      PENDING.map(function (p, i) {
        var t = D.tagById(p.tag);
        return '<label class="ocr-row' + (p.needConfirm ? ' ocr-row-warn' : '') + '">' +
          '<input type="checkbox" class="ocr-pick" data-i="' + i + '" checked>' +
          '<div class="ocr-body"><b>' + esc(p.page) + ' · ' + esc(p.prompt) + '</b>' +
          '<div class="line">写成「' + esc(p.child) + '」，应为「' + esc(p.correct) + '」' +
          (p.mark ? ' · ' + esc(p.mark) : '') + '</div>' +
          '<div class="line"><span class="pill">' + esc(t ? t.name : p.tag) + '</span> ' +
          '<span class="tiny ' + (p.basis === 'answer-compare' ? 'ocr-warn' : 'muted') + '">' +
          (p.basis === 'answer-compare' ? '无红笔·按答案比对' : '红笔批改') + '</span> ' +
          '<span class="tiny muted">置信度 ' + esc(p.confidence) + '</span>' +
          (p.needConfirm ? ' <span class="tiny ocr-warn">待确认</span>' : '') +
          (p._fixed ? ' <span class="tiny muted">已自动校正：' + esc(p._fixed) + '</span>' : '') + '</div>' +
          (p.note ? '<div class="tiny muted">' + esc(p.note) + '</div>' : '') +
          '</div></label>';
      }).join('') +
      '<div class="btn-row" style="margin-top:12px"><button class="btn btn-primary" data-ocr="confirm">加入错题库</button>' +
      '<button class="btn" data-ocr="clear">清空结果</button></div>';
  }

  function render() {
    if (!hostEl) return;
    hostEl.innerHTML =
      '<div class="card"><h3>拍照切题</h3>' +
      '<p class="small muted">整页作业自动切片后逐题识别。<b>红色长勾一律不收</b>，红叉/红圈算错；无红笔时按答案比对给结论，一律需家长确认。</p>' +
      '<input type="file" id="ocrFile" accept="image/*" multiple style="display:none">' +
      '<div class="btn-row"><button class="btn" data-ocr="choose">选择作业照片</button>' +
      '<button class="btn btn-primary" data-ocr="scan" id="ocrScan" disabled>开始 AI 识别</button>' +
      '</div>' +
      '<div id="ocrPrev" class="ocr-prev"></div>' +
      '<p class="form-msg" id="ocrStatus"></p></div>' +
      '<div class="card" id="ocrResults" style="display:none"></div>';
    renderPreviews();
    renderResults();
  }

  function renderPreviews() {
    var el = document.getElementById('ocrPrev');
    if (!el) return;
    el.innerHTML = ORIGINALS.map(function (p, i) {
      return '<div class="ocr-thumb"><img src="' + p + '" alt="作业照片 ' + (i + 1) + '"><span>图' + (i + 1) + '</span></div>';
    }).join('');
    var btn = document.getElementById('ocrScan');
    if (btn) btn.disabled = !PHOTOS.length || busy;
  }

  function addPhotos(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    var jobs = list.map(function (f) {
      return new Promise(function (resolve) {
        var r = new FileReader();
        r.onload = function (ev) {
          processPhoto(ev.target.result).then(function (out) {
            ORIGINALS.push(out.preview);
            out.tiles.forEach(function (t) { PHOTOS.push({ src: t, gid: 'g' + ORIGINALS.length }); });
            resolve(true);
          }).catch(function () { resolve(false); });
        };
        r.onerror = function () { resolve(false); };
        r.readAsDataURL(f);
      });
    });
    Promise.all(jobs).then(function (ok) {
      renderPreviews();
      status('已选 ' + ORIGINALS.length + ' 张照片，切成 ' + PHOTOS.length + ' 片' +
        (ok.indexOf(false) >= 0 ? '（有照片解码失败，已跳过）' : '') + '。');
    });
  }

  function callOnce(photo, vision, cloud, signal) {
    var answer = '';
    // SDK 的 create() 返回异步迭代器（不是 Promise），必须直接 for-await / it.next() 消费。
    // 这里手写递归读取以兼容老浏览器，同时保留 stream: true 的 SSE 流式响应。
    var stream = cloud.llm.chat.completions.create({
      model: vision.id,
      signal: signal,
      messages: [
        { role: 'system', content: SCAN_PROMPT },
        { role: 'user', content: [
          { type: 'image_url', image_url: { url: photo.src } },
          { type: 'text', text: '按约定输出 JSON。' }
        ] }
      ],
      stream: true,
      response_format: { type: 'json_object' },
      reasoning: { effort: vision.effort || 'low' }
    });
    return new Promise(function (resolve, reject) {
      if (!stream || !stream[Symbol.asyncIterator]) {
        reject(new Error('识别服务未返回流式结果'));
        return;
      }
      var it = stream[Symbol.asyncIterator]();
      function step() {
        Promise.resolve(it.next()).then(function (r) {
          if (r.done) { resolve(finish()); return; }
          var d = r.value && r.value.choices && r.value.choices[0] && r.value.choices[0].delta;
          if (d && d.content) answer += d.content;
          step();
        }).catch(reject);
      }
      step();
    });
    function finish() {
      var data = extractJSON(answer);
      if (!data || !Array.isArray(data.errors)) {
        var e = new Error('结果解析失败'); e.fast = true; throw e;
      }
      return { errors: normalizeCandidates(data.errors), skipped: !!data.skip };
    }
  }

  function scan() {
    if (!PHOTOS.length || busy) return;
    busy = true;
    var t0 = Date.now();
    PENDING = [];
    status('正在识别 0/' + ORIGINALS.length + ' 张照片…');
    ensureSdk().then(function () {
      var cloud = getCloud();
      if (!cloud) throw new Error('云服务组件未加载');
      return getVisionModel(cloud).then(function (vision) {
        if (!vision) throw new Error('当前环境没有可用的视觉模型');
        return { cloud: cloud, vision: vision };
      });
    }).then(function (ctx) {
      var results = new Array(PHOTOS.length).fill(null);
      var fails = new Array(PHOTOS.length).fill(null);
      var gids = {};
      PHOTOS.forEach(function (p, i) { (gids[p.gid] = gids[p.gid] || []).push(i); });
      var gidKeys = Object.keys(gids), flushed = {}, next = 0;
      var TIMEOUT = 45000;

      function recognizeOne(i) {
        var lastErr = null;
        function attempt(k) {
          if (k >= 2) return Promise.reject(lastErr || new Error('识别失败'));
          var ctrl = new AbortController(), timeoutTimer = null, abortTimer = null;
          controllers.add(ctrl);
          var slow = new Promise(function (_, rej) {
            timeoutTimer = setTimeout(function () { rej(new Error('单片超时')); }, TIMEOUT);
            abortTimer = setTimeout(function () { ctrl.abort(); }, TIMEOUT);
          });
          return Promise.race([
            callOnce(PHOTOS[i], ctx.vision, ctx.cloud, ctrl.signal), slow
          ]).then(function (v) {
            clearTimeout(timeoutTimer); clearTimeout(abortTimer); controllers.delete(ctrl);
            return v;
          }).catch(function (err) {
            clearTimeout(timeoutTimer); clearTimeout(abortTimer); controllers.delete(ctrl);
            lastErr = err;
            if (!err.fast) throw err;      // 网络/超时不重试，避免耗时翻倍
            return attempt(k + 1);         // 仅「结果解析失败」重试一次
          });
        }
        return attempt(0);
      }

      function flush(gid) {
        if (flushed[gid]) return;
        flushed[gid] = true;
        var seen = {};
        gids[gid].forEach(function (i) {
          (results[i] || []).forEach(function (x) {
            var key = D.normWord(x.child) + '|' + D.normWord(x.correct);
            if (seen[key]) return;         // 重叠区重复识别，按内容去重
            seen[key] = true;
            PENDING.push(x);
          });
        });
        renderResults();
      }

      function worker() {
        if (next >= PHOTOS.length) return Promise.resolve();
        var i = next++;
        return recognizeOne(i).then(function (out) {
          results[i] = out.skipped && !out.errors.length ? [] : out.errors;
        }, function (err) { fails[i] = err; }).then(function () {
          var gid = PHOTOS[i].gid;
          if (gids[gid].every(function (k) { return results[k] !== null || fails[k]; })) flush(gid);
          var done = {};
          PHOTOS.forEach(function (p, k) { if (results[k] !== null || fails[k]) done[p.gid] = 1; });
          status('正在识别 ' + Object.keys(done).length + '/' + gidKeys.length + ' 张照片…（已发现 ' + PENDING.length + ' 条候选）');
          return worker();
        });
      }
      return Promise.all(Array.from({ length: Math.min(6, PHOTOS.length) }, worker)).then(function () {
        gidKeys.forEach(flush);
        if (!results.some(function (r) { return r !== null; })) {
          throw (fails.find(function (f) { return f; }) || new Error('识别失败'));
        }
        var bad = fails.filter(function (f) { return f; }).length;
        status('识别完成（' + Math.round((Date.now() - t0) / 1000) + ' 秒），共 ' + PENDING.length + ' 条候选，请逐条核对' +
          (bad ? '；' + bad + ' 片失败，成功部分已列出' : ''), bad ? 'ocr-warn' : 'ok');
      });
    }).catch(function (err) {
      status(friendlyError(err), 'ocr-warn');
    }).then(function () {
      busy = false; renderPreviews();
    });
  }

  function loadOffline() {
    PENDING = normalizeCandidates(offlineCandidates());
    renderResults();
    status('已导入本机识别样本 ' + PENDING.length + ' 条（来自两页作业的逐题复核），请核对后入库。', 'ok');
  }

  function confirm() {
    var picks = [];
    Array.prototype.forEach.call(document.querySelectorAll('.ocr-pick'), function (c) {
      if (c.checked) {
        var p = PENDING[Number(c.getAttribute('data-i'))];
        if (p) picks.push(p);
      }
    });
    if (!picks.length) { status('还没有勾选任何候选。', 'ocr-warn'); return; }
    if (onAdd) onAdd(picks);
    PENDING = [];
    renderResults();
  }

  function mount(el) {
    hostEl = el;
    render();
    el.addEventListener('click', function (e) {
      var el2 = e.target.closest ? e.target.closest('[data-ocr]') : null;
      if (!el2) return;
      var a = el2.getAttribute('data-ocr');
      if (a === 'choose') document.getElementById('ocrFile').click();
      else if (a === 'scan') scan();
      else if (a === 'confirm') confirm();
      else if (a === 'clear') { PENDING = []; renderResults(); status('已清空本次结果。'); }
    });
    el.addEventListener('change', function (e) {
      if (e.target.id === 'ocrFile') addPhotos(e.target.files);
    });
  }

  window.MVP_OCR = {
    CONFIG: CONFIG,
    SCAN_PROMPT: SCAN_PROMPT,
    VISION_PRIORITY: VISION_PRIORITY,
    extractJSON: extractJSON,
    cutCountFor: cutCountFor,
    reconcile: reconcile,
    normalizeCandidates: normalizeCandidates,
    offlineCandidates: offlineCandidates,
    configure: configure,
    mount: mount,
    loadOffline: loadOffline,
    confirm: confirm
  };
})();
