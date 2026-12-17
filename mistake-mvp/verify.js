/* 闭环回归测试：无需浏览器，node verify.js 即可跑一遍完整状态机 */
const fs = require('fs');
const path = require('path');
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const KEY = 'mistake_mvp_u1_v1';
const els = {};
function makeEl() {
  const classes = new Set();
  return {
    _attrs: {}, textContent: '', innerHTML: '', value: '', files: [], style: {}, disabled: false,
    classList: {
      _classes: classes,
      toggle(n, on) { if (on === undefined) on = !classes.has(n); if (on) classes.add(n); else classes.delete(n); },
      add(n) { classes.add(n); },
      remove(n) { classes.delete(n); }
    },
    getAttribute(n) { return this._attrs[n] === undefined ? null : this._attrs[n]; },
    focus() {}, addEventListener() {}
  };
}
const listeners = {};
global.document = {
  body: { classList: { add() {}, remove() {} }, appendChild() {}, removeChild() {} },
  getElementById(id) { return els[id] || (els[id] = makeEl()); },
  querySelectorAll() { return []; },
  addEventListener(t, fn) { listeners[t] = fn; },
  createElement() { return { getContext() { return { drawImage() {} }; }, toDataURL() { return ''; }, style: {} }; }
};
global.btoa = s => Buffer.from(s, 'binary').toString('base64');
global.atob = s => Buffer.from(s, 'base64').toString('binary');
global.window = { confirm: () => true };
global.Image = function () {};
global.FileReader = function () {
  this.readAsText = function (file) {
    var self = this;
    setTimeout(function () { if (self.onload) self.onload({ target: { result: file._text } }); }, 0);
  };
};
global.Blob = function () {};
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL() {} };
/* 提示音 mock：记录每次答对/答错触发的音调序列 */
const toneLog = [];
global.__toneLog = toneLog;
global.__tonePeak = [];
global.__audioSuspended = false;
global.__audioResumeCalls = 0;
function mockAudio() {
  return {
    currentTime: 0, destination: {},
    get state() { return global.__audioSuspended ? 'suspended' : 'running'; },
    /* 返回同步 thenable：验证 app.js 在 resume 后才调度音符（真实浏览器是 Promise） */
    resume() { global.__audioResumeCalls++; return { then(fn) { fn(); return this; } }; },
    close() {},
    createOscillator() {
      const o = {
        frequency: { value: 0 }, type: '', connect() {},
        start() { toneLog.push(o.frequency.value); },
        stop() {}
      };
      return o;
    },
    createGain() {
      const g = {
        gain: {
          value: 0, setValueAtTime() {},
          exponentialRampToValueAtTime(v) { if (v > 0.01) global.__tonePeak.push(v); }
        },
        connect() {}
      };
      return g;
    }
  };
}
global.AudioContext = function () { return mockAudio(); };
global.webkitAudioContext = global.AudioContext;
global.window.AudioContext = global.AudioContext;
global.window.webkitAudioContext = global.AudioContext;

require('./data.js');
require('./data-io.js');
require('./sheet.js');
require('./ocr.js');
require('./sync.js');
require('./app.js');
const D = global.window.MVP_DATA;
const OCR = global.window.MVP_OCR;

const st = () => JSON.parse(store[KEY]);
function click(attrs) {
  const el = { getAttribute: n => (attrs[n] === undefined ? null : attrs[n]) };
  listeners.click({ target: { closest: () => el } });
}
function answerCurrent(correct) {
  const s = st();
  if (!s.active || s.active.feedback) return false;
  const item = D.itemById(s.active.current.itemId);
  if (item.type === 'choice') {
    click({ 'data-action': 'choice', 'data-value': correct ? item.answer : item.choices.find(c => c !== item.answer) });
  } else {
    listeners.input({ target: { id: 'answerInput', value: correct ? item.answer : 'zzz' } });
  }
  click({ 'data-action': 'submit' });
  return true;
}
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra ? '  ' + extra : ''));
  if (!cond) failures++;
}

const ids = new Set();
let dup = 0, hintBad = 0, choiceBad = 0, tagBad = 0;
D.ITEMS.forEach(i => {
  if (ids.has(i.id)) dup++; ids.add(i.id);
  if (!i.hints || i.hints.length !== 5) hintBad++;
  if (i.type === 'choice' && (!i.choices || i.choices.indexOf(i.answer) < 0)) choiceBad++;
  if (!D.skillById(i.skill)) tagBad++;
});
D.SEED_MISTAKES.forEach(m => { if (!D.tagById(m.tag) || !D.skillById(m.skill)) tagBad++; });
check('题目 ID 无重复', dup === 0, '共 ' + D.ITEMS.length + ' 题');
check('每题 5 级提示齐全', hintBad === 0);
check('提示语精简无啰嗦长句', D.ITEMS.every(i =>
  i.hints[0].length <= 14 && i.hints[1].length <= 12));
check('选择题包含正确答案', choiceBad === 0);
check('错因标签与技能映射有效', tagBad === 0);
check('种子错题已载入', st().mistakes.length === D.SEED_MISTAKES.length, st().mistakes.length + ' 条');
check('初始视图渲染成功', els.main.innerHTML.indexOf('开始今日练习') >= 0);
check('首页精简说明且保留单元标题', els.main.innerHTML.indexOf(D.UNIT.subtitle) >= 0 &&
  els.main.innerHTML.indexOf(D.UNIT.seedNote) < 0);

click({ 'data-action': 'start' });
check('练习会话已创建', !!st().active && st().view === 'practice');
let guard = 0;
while (st().active && guard++ < 20) { answerCurrent(true); click({ 'data-action': 'next' }); }
const afterB = st();
check('会话正常结束并回到首页', !afterB.active && afterB.view === 'home');
check('作答记录已落盘', afterB.responses.length >= 2, afterB.responses.length + ' 次');
check('全部无提示正确', afterB.responses.every(r => r.correct && r.hintsUsed === 0));
check('答对触发上行提示音', toneLog.some(f => f >= 600), toneLog.slice(0, 4).join(','));
check('提示音音量足够大', global.__tonePeak.some(v => v >= 0.4), global.__tonePeak.slice(0, 2).join(','));
check('至少 1 个技能达到掌握', D.SKILLS.some(s => afterB.skills[s.id].mastered),
  D.SKILLS.filter(s => afterB.skills[s.id].mastered).map(s => s.id).join(','));
const masteredId = D.SKILLS.find(s => afterB.skills[s.id].mastered).id;
check('掌握后进入 1 天复习排程', afterB.skills[masteredId].dueDay === 1);

click({ 'data-action': 'advance-day' });
click({ 'data-action': 'start-review' });
check('复习会话可启动', !!st().active && st().active.isReview === true);
guard = 0;
while (st().active && guard++ < 20) { answerCurrent(true); click({ 'data-action': 'next' }); }
const afterC = st();
check('复习会话正常结束', !afterC.active);
check('复习成功推进到 3 天间隔', afterC.skills[masteredId].dueDay === 4);
check('复习含迁移题', afterC.responses.some(r => r.transfer));

click({ 'data-action': 'reset' });
click({ 'data-action': 'start' });
const firstItemId = st().active.current.itemId;
const queueBefore = st().active.queue.length;
const toneBeforeWrong = toneLog.length;
answerCurrent(false);
const afterWrong = st();
check('答错被记录为同类错', afterWrong.responses[0].correct === false && !!afterWrong.responses[0].tag);
check('答错触发下行提示音', toneLog.slice(toneBeforeWrong).some(f => f < 400),
  toneLog.slice(toneBeforeWrong).join(','));
check('答错后插入降级题', afterWrong.active.queue.length === queueBefore + 1);
check('答错后提示上调一级', afterWrong.active.autoHintNext >= 1);
click({ 'data-action': 'next' });
check('下一题自动展开提示', st().active.current.revealed >= 1);
check('降级题与原題不同', st().active.current.itemId !== firstItemId);

/* 反馈要区分「系统自动展开的提示」和「孩子自己点的提示」 */
(function () {
  check('降级题自动提示已单独记账', st().active.current.autoRevealed >= 1 &&
    st().active.current.autoRevealed === st().active.current.revealed);
  answerCurrent(true);
  const fb = st().active && st().active.feedback;
  check('自动提示不写成孩子用了提示', !!fb && fb.text.indexOf('自动给了') >= 0 &&
    fb.text.indexOf('用了 1 级提示') < 0, fb ? fb.text : 'no feedback');
  if (st().active) click({ 'data-action': 'next' });
})();
(function () {
  click({ 'data-action': 'quit' });
  click({ 'data-action': 'start', 'data-skill': 'S1' });
  click({ 'data-action': 'hint' });
  answerCurrent(true);
  const fb = st().active && st().active.feedback;
  check('手动点提示仍提示下次少用一级', !!fb && fb.text.indexOf('用了 1 级提示') >= 0,
    fb ? fb.text : 'no feedback');
})();
(function () {
  click({ 'data-action': 'quit' });
  click({ 'data-action': 'start', 'data-skill': 'S1' });
  answerCurrent(false);
  click({ 'data-action': 'next' });
  click({ 'data-action': 'hint' }); // 系统自动 1 级 + 自己点 1 级
  answerCurrent(true);
  const fb = st().active && st().active.feedback;
  check('自动与手动混合提示分别说明', !!fb && fb.text.indexOf('自己点了 1 级提示') >= 0 &&
    fb.text.indexOf('系统另给了 1 级') >= 0, fb ? fb.text : 'no feedback');
})();

/* 空提交：不判分，但要给显眼提醒和独立单音；选中选项要有明显勾选态 */
(function () {
  click({ 'data-action': 'quit' });
  click({ 'data-action': 'start', 'data-skill': 'S1' });
  let guard = 0, item = null;
  while (st().active && guard++ < 10) {
    item = D.itemById(st().active.current.itemId);
    if (item.type === 'choice') break;
    click({ 'data-action': 'next' });
  }
  check('找到选择题用于空提交测试', !!item && item.type === 'choice');
  const responsesBefore = st().responses.length;
  const toneBefore = toneLog.length;
  click({ 'data-action': 'submit' }); // 什么都没选
  const empty = st();
  const afterTones = toneLog.slice(toneBefore);
  check('空提交不判分也不生成反馈', !empty.active.feedback && empty.responses.length === responsesBefore);
  check('空提交给出显眼文字提醒', els.msg.textContent.indexOf('还没选答案') >= 0 &&
    els.msg.classList._classes.has('warn'), els.msg.textContent);
  check('空提交给独立提醒音且不误判对错', afterTones.some(f => Math.abs(f - 440) < 1) &&
    !afterTones.some(f => f >= 600 || f < 400), afterTones.join(','));
  const wrongChoice = item.choices.find(c => c !== item.answer);
  click({ 'data-action': 'choice', 'data-value': wrongChoice });
  check('点选项后显示勾选态', els.main.innerHTML.indexOf('class="choice selected"') >= 0 &&
    els.main.innerHTML.indexOf('✓') >= 0);
  const toneBeforeGrade = toneLog.length;
  click({ 'data-action': 'submit' });
  check('选中后提交正常判分并播对错音', !!st().active.feedback && toneLog.length > toneBeforeGrade);
})();

/* 大小写校验：首字母大写专项，写小写应判错；普通拼写题大小写不敏感。
   通过真实「start 指定技能 → 逐题提交」流程，确保测的是 app.js 内部 state。 */
(function () {
  // 在指定技能的一次会话里，找到符合 cond 的 fill 题并用给定输入提交，返回反馈
  function submitOn(skill, cond, value) {
    click({ 'data-action': 'quit' });
    click({ 'data-action': 'start', 'data-skill': skill });
    let guard = 0;
    while (st().active && guard++ < 10) {
      const it = D.itemById(st().active.current.itemId);
      if (it.type === 'fill' && cond(it)) {
        const v = typeof value === 'function' ? value(it) : value;
        listeners.input({ target: { id: 'answerInput', value: v } });
        click({ 'data-action': 'submit' });
        return st().active && st().active.feedback;
      }
      click({ 'data-action': 'next' });
    }
    return null;
  }
  // 首字母大写题答案首字母大写：输全小写应判错，且反馈提示大写
  const capFb = submitOn('S5', it => /^[A-Z]/.test(it.answer) && it.tag === 'mechanics.capital',
    it => it.answer.toLowerCase());
  check('首字母大写题写小写判错并提示大写', !!capFb && capFb.ok === false,
    capFb ? capFb.lead + '/' + capFb.text : 'no capital fill in session');
  check('大小写错误反馈明确提示大写', !!capFb && els.main.innerHTML.indexOf('大写') >= 0);
  // 普通拼写题：首字母写成大写仍算对
  const spellFb = submitOn('S1', it => /^[a-z]/.test(it.answer),
    it => it.answer.charAt(0).toUpperCase() + it.answer.slice(1));
  check('普通拼写题大小写不敏感', !!spellFb && spellFb.ok === true,
    spellFb ? spellFb.lead : 'no spell fill in session');
})();

/* 选择题选项本身区分大小写：点 yes, it is. 必须判错、播错误提示音（S5-01） */
(function () {
  click({ 'data-action': 'quit' });
  click({ 'data-action': 'start', 'data-skill': 'S5' });
  let guard = 0, found = false;
  while (st().active && guard++ < 10) {
    const it = D.itemById(st().active.current.itemId);
    if (it.type === 'choice' && (it.choices || []).some(c => c !== it.answer && c.toLowerCase() === it.answer.toLowerCase())) {
      const wrong = it.choices.find(c => c !== it.answer && c.toLowerCase() === it.answer.toLowerCase());
      const before = toneLog.length;
      click({ 'data-action': 'choice', 'data-value': wrong });
      click({ 'data-action': 'submit' });
      const fb = st().active && st().active.feedback;
      check('选择题选错大小写判错', !!fb && fb.ok === false,
        fb ? fb.lead + '/' + fb.text : 'no feedback');
      check('选择题选错大小写播放错误提示音', toneLog.slice(before).some(f => f < 400),
        'tones=' + toneLog.slice(before).join(','));
      check('选择题大小写错误反馈提示大写', els.main.innerHTML.indexOf('大写') >= 0);
      found = true;
      break;
    }
    click({ 'data-action': 'next' });
  }
  if (!found) check('选择题选错大小写判错', false, 'S5 会话未遇到大小写差异选择题');
})();

/* 提示音全覆盖排查：选择题/填空题 × 答对/答错 × 按钮/回车，
   逐次记录提交后新增的音调，确认没有漏播、音向与判定一致 */
(function () {
  function tonesOn(skill, typeWanted, correct, viaEnter) {
    click({ 'data-action': 'quit' });
    click({ 'data-action': 'start', 'data-skill': skill });
    let guard = 0;
    while (st().active && guard++ < 12) {
      const it = D.itemById(st().active.current.itemId);
      if (it.type === typeWanted) {
        const before = toneLog.length;
        if (it.type === 'choice') {
          click({ 'data-action': 'choice', 'data-value': correct ? it.answer : it.choices.find(c => c !== it.answer) });
          click({ 'data-action': 'submit' });
        } else {
          listeners.input({ target: { id: 'answerInput', value: correct ? it.answer : 'zzz' } });
          if (viaEnter) listeners.keydown({ key: 'Enter', target: { id: 'answerInput' }, preventDefault() {} });
          else click({ 'data-action': 'submit' });
        }
        return toneLog.slice(before);
      }
      click({ 'data-action': 'next' });
    }
    return null;
  }
  [
    ['选择题答对', 'S4', 'choice', true, false, true],
    ['选择题答错', 'S4', 'choice', false, false, false],
    ['填空题答对', 'S1', 'fill', true, false, true],
    ['填空题答错', 'S1', 'fill', false, false, false],
    ['回车提交也播提示音', 'S1', 'fill', true, true, true]
  ].forEach(([name, skill, type, correct, viaEnter, expectHigh]) => {
    const tones = tonesOn(skill, type, correct, viaEnter);
    const ok = !!tones && tones.length === 2 &&
      (expectHigh ? tones.every(f => f >= 500) : tones.every(f => f < 400));
    check(name + '音向正确', ok, tones ? tones.join(',') : 'no matching item');
  });
  /* 浏览器挂起音频上下文时，恢复后仍必须调度音符，不能漏播 */
  global.__audioSuspended = true;
  const resumeBefore = global.__audioResumeCalls;
  const suspendedTones = tonesOn('S1', 'fill', true, false);
  check('音频挂起恢复后仍播提示音',
    !!suspendedTones && suspendedTones.length === 2 &&
    suspendedTones.every(f => f >= 500) && global.__audioResumeCalls > resumeBefore,
    suspendedTones ? suspendedTones.join(',') : 'no tone');
  global.__audioSuspended = false;
})();

/* 答错反馈要明确：说出错在哪和正确写法，不能有「换一道更简单的」空话 */
(function () {
  function feedbackFor(cond, submitFn, skill) {
    for (let attempt = 0; attempt < 8; attempt++) {
      click({ 'data-action': 'quit' });
      click({ 'data-action': 'start', 'data-skill': skill || 'S5' });
      let guard = 0;
      while (st().active && guard++ < 12) {
        const it = D.itemById(st().active.current.itemId);
        if (cond(it)) {
          submitFn(it);
          click({ 'data-action': 'submit' });
          return st().active && st().active.feedback;
        }
        click({ 'data-action': 'next' });
      }
    }
    return null;
  }
  // 空格专项题写成 it is（答案 Is it）：词序写反，不是漏空格
  const orderFb = feedbackFor(
    it => it.type === 'fill' && it.tag === 'mechanics.spacing' && /\s/.test(it.answer),
    it => listeners.input({ target: { id: 'answerInput', value: it.answer.toLowerCase().split(/\s+/).reverse().join(' ') } }), 'S5');
  check('词序写反给明确提示', !!orderFb && orderFb.text.indexOf('词序') >= 0 &&
    orderFb.text.indexOf('正确写法') >= 0, orderFb ? orderFb.text : 'no spacing fill');
  // 缩写选择题选 Whats（答案 What's）：要点明撇号
  const aposFb = feedbackFor(
    it => it.type === 'choice' && it.tag === 'syntax.contraction',
    it => click({ 'data-action': 'choice', 'data-value': it.choices.find(c => c !== it.answer) }));
  const aposAns = aposFb && (aposFb.text.match(/「(.+?)」/) || [])[1];
  check('缩写漏撇号给明确提示', !!aposFb && aposFb.text.indexOf('撇号') >= 0 &&
    !!aposAns && aposAns.indexOf("'") >= 0, aposFb ? aposFb.text : 'no contraction choice');
  check('答错反馈无无关空话', [orderFb, aposFb].every(f => f && f.text.indexOf('换一道') < 0));
  // 8 类错因各有专属反馈，答错都能说明错因、给出正确写法
  const wrongSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  check('8 类错因均有专属答错反馈', D.ERROR_TAGS.every(t =>
    wrongSrc.indexOf("'" + t.id + "':") >= 0), D.ERROR_TAGS.map(t => t.id).join(','));
})();

click({ 'data-action': 'nav', 'data-view': 'report' });
check('周报视图渲染成功', els.main.innerHTML.indexOf('同类错误二次发生率') >= 0);
check('周报含四项指标', (els.main.innerHTML.match(/class="metric"/g) || []).length === 4);
click({ 'data-action': 'nav', 'data-view': 'capture' });
check('录入页渲染种子错题', els.main.innerHTML.indexOf('已录入') >= 0);
check('录入页无导入样例按钮', els.main.innerHTML.indexOf('import-seed') < 0 && els.main.innerHTML.indexOf('导入样例') < 0);
check('录入页无照片附件控件与说明', els.main.innerHTML.indexOf('fPhoto') < 0 && els.main.innerHTML.indexOf('附上作业照片') < 0 && els.main.innerHTML.indexOf('type="file"') < 0);

/* ---------- OCR 切题 / 识错回归（参考语文生字拍照识错方案） ---------- */
check('OCR 模块已加载', !!OCR && typeof OCR.normalizeCandidates === 'function');
check('提示词含红勾铁律', OCR.SCAN_PROMPT.indexOf('红色长勾') >= 0 && OCR.SCAN_PROMPT.indexOf('一律不报') >= 0);
check('提示词含反面案例与严格 JSON', OCR.SCAN_PROMPT.indexOf('反面案例') >= 0 && OCR.SCAN_PROMPT.indexOf('只输出 JSON') >= 0);
check('提示词含无红笔按答案比对给结论的分支', OCR.SCAN_PROMPT.indexOf('情况B 整题没有任何红笔批改') >= 0 &&
  OCR.SCAN_PROMPT.indexOf('逐字母比对孩子手写') >= 0 && OCR.SCAN_PROMPT.indexOf('answer-compare') >= 0 &&
  OCR.SCAN_PROMPT.indexOf('"basis":"red-mark 或 answer-compare"') >= 0);
check('无红笔判错强制低置信且待确认', (function () {
  var r = OCR.normalizeCandidates([{ child: 'fond', correct: 'find', tag: 'spell.substitution',
    confidence: 'high', basis: 'answer-compare' }]);
  return r.length === 1 && r[0].basis === 'answer-compare' && r[0].confidence === 'low' &&
    r[0].needConfirm === true && r[0].mark.indexOf('无红笔') >= 0;
})());
check('有红笔判错保持原置信度', (function () {
  var r = OCR.normalizeCandidates([{ child: 'fond', correct: 'find', tag: 'spell.substitution',
    confidence: 'high', basis: 'red-mark', mark: '红圈' }]);
  return r.length === 1 && r[0].basis === 'red-mark' && r[0].confidence === 'high' &&
    r[0].needConfirm === false && r[0].mark === '红圈';
})());
check('视觉模型优先级沿用实测结论', OCR.VISION_PRIORITY[0] === 'glm-5.3-flash');
check('JSON 可从包裹文本提取', OCR.extractJSON('好的\n{"errors":[],"skip":"x"}\n完毕').errors.length === 0);
check('近方形照片不切片', OCR.cutCountFor(1000, 900) === 1);
check('长条照片切 2-3 片', OCR.cutCountFor(1000, 1900) >= 2 && OCR.cutCountFor(1000, 1900) <= 3);

const bad = OCR.normalizeCandidates([
  { child: 'pen', correct: '正确答案', tag: 'spell.omission', confidence: 'high' },
  { child: 'pen', correct: 'pen', tag: 'spell.omission' },
  { child: 'pen', correct: 'a pen', tag: '不存在的标签' },
  { child: '', correct: 'pencil' }
]);
check('脏候选被过滤', bad.length === 1, bad.length + ' 条保留');
check('非法标签归一并回填技能', bad[0] && bad[0].tag === 'spell.substitution' && bad[0].skill === 'S1');
check('AI 把错拼当正确答案时不入库',
  OCR.normalizeCandidates([{ child: 'penell', correct: 'penell', tag: 'spell.substitution', confidence: 'high' }]).length === 0);
const near = OCR.reconcile({ child: 'penen', correct: 'pencill', tag: 'spell.substitution', confidence: 'high', note: '' });
check('词表近形可校正', D.inWordBank(near.correct), near.correct);

const off = OCR.normalizeCandidates(OCR.offlineCandidates());
check('离线样本可完整导入核对页', off.length === D.SEED_MISTAKES.length, off.length + '/' + D.SEED_MISTAKES.length);
check('低置信条目标记待确认', off.filter(x => x.needConfirm).length >= 4);
check('识别结果错因与技能映射有效', off.every(x => D.tagById(x.tag) && D.skillById(x.skill)));
check('红勾题未被误收进种子', D.SEED_MISTAKES.every(m => m.child !== "What's" && m.child !== "Let's" && m.tag !== 'qa.mismatch'));
check('排除清单记录了红勾样本', D.OCR_EXCLUDED.length >= 4);
check('种子含重新识别的元音错',
  D.SEED_MISTAKES.some(m => m.child === 'fond' && m.correct === 'find') &&
  D.SEED_MISTAKES.some(m => m.child === 'thire' && m.correct === 'there'));
check('无错题技能仍保留在知识图谱', D.SKILLS.some(s => !D.SEED_MISTAKES.some(m => m.skill === s.id)));
check('录入页单独成页且不含拍照识别功能', els.main.innerHTML.indexOf('已录入') >= 0 &&
  els.main.innerHTML.indexOf('ocrHost') < 0 && els.main.innerHTML.indexOf('去拍照识别') < 0 &&
  els.main.innerHTML.indexOf('data-view="ocr"') < 0 && els.main.innerHTML.indexOf('拍照切题') < 0);
click({ 'data-action': 'nav', 'data-view': 'ocr' });
check('拍照识别独立页含 OCR 容器且无手动录入按钮', st().view === 'ocr' &&
  els.main.innerHTML.indexOf('ocrHost') >= 0 && els.main.innerHTML.indexOf('手动录入') < 0 &&
  els.main.innerHTML.indexOf('data-view="capture"') < 0);
check('拍照识别页无本机样本导入按钮与演示文案', els.ocrHost.innerHTML.indexOf('data-ocr="scan"') >= 0 &&
  els.ocrHost.innerHTML.indexOf('data-ocr="offline"') < 0 &&
  els.ocrHost.innerHTML.indexOf('导入本机已识别样本') < 0 &&
  els.ocrHost.innerHTML.indexOf('本机演示') < 0);
check('拍照页说明含无红笔结论逻辑', els.ocrHost.innerHTML.indexOf('无红笔时按答案比对给结论') >= 0);
check('核对页显示判定依据且区分两种结论', (function () {
  OCR.loadOffline();
  var h = els.ocrResults.innerHTML;
  return h.indexOf('红笔批改') >= 0 && h.indexOf('无红笔的结论一律待确认') >= 0 &&
    h.indexOf('红笔：无红笔') < 0;
})());

/* 核对页 → 勾选确认 → 入库（含重复项跳过）的完整人在回路闭环 */
const origQSA = global.document.querySelectorAll;
global.document.querySelectorAll = function (sel) {
  if (sel === '.ocr-pick') return [{ checked: true, getAttribute: () => '0' }];
  return [];
};
const beforeAdd = st().mistakes.length;
OCR.loadOffline();
OCR.confirm();
check('重复候选不会二次入库', st().mistakes.length === beforeAdd, st().mistakes.length + ' 条');
click({ 'data-action': 'delete-mistake', 'data-id': 'R01' });
const afterDelete = st().mistakes.length;
OCR.loadOffline();
OCR.confirm();
const afterAdd = st();
check('核对确认后新错题入库', afterAdd.mistakes.length === afterDelete + 1, afterDelete + ' → ' + afterAdd.mistakes.length);
check('入库条目标记识别来源', afterAdd.mistakes.some(m => m.source === 'ocr' && m.child === 'eraxer'));
global.document.querySelectorAll = origQSA;

/* ---------- 数据备份 / 导入合并 / 去重 ---------- */
const IO = global.window.MVP_IO;
click({ 'data-action': 'nav', 'data-view': 'data' });
check('数据备份页渲染成功', els.main.innerHTML.indexOf('导出备份 JSON') >= 0 && els.main.innerHTML.indexOf('确认导入并合并') >= 0);
check('备份页显示云同步降级说明', els.main.innerHTML.indexOf('离线模式') >= 0);
click({ 'data-action': 'export-data' });
check('导出包含应用标识与数据', global.window.MVP_IO.lastExport.indexOf('mistake-mvp-u1') >= 0 &&
  JSON.parse(global.window.MVP_IO.lastExport).data.mistakes.length === st().mistakes.length);
check('非法 JSON 被拒绝', IO.parseImport('not json').ok === false);
check('非本应用备份被拒绝', IO.parseImport('{"version":2,"skills":{},"mistakes":[]}').ok === false);

const snap = JSON.parse(IO.exportJSON(st()));
const incoming = JSON.parse(JSON.stringify(snap));
const base = JSON.parse(JSON.stringify(snap.data));
base.skills.S1 = { p: 0.93, streak: 2, mastered: true, reviewStage: 1, dueDay: 3, sessions: 4 };
incoming.data.skills.S1 = { p: 0.2, mastered: false, dueDay: 99 };
incoming.data.mistakes.push({ id: 'X1', page: '第2页 4(1)', child: 'fond', correct: 'find', tag: 'spell.omission', skill: 'S1' });
incoming.data.mistakes.push({ id: 'X2', page: '第99页', child: 'brandnew', correct: 'brand new', tag: 'spell.substitution', skill: 'S1' });
const merged = IO.merge(base, incoming.data);
check('导入合并按错拼去重', merged.mistakes.filter(m => m.child === 'fond' && m.correct === 'find').length === 1);
check('导入合并保留新错题', merged.mistakes.some(m => m.child === 'brandnew'));
check('导入合并不回退掌握进度', merged.skills.S1.mastered === true && merged.skills.S1.p === 0.93 && merged.skills.S1.dueDay === 3);

const beforeImport = st().mistakes.length;
listeners.change({ target: { id: 'importFile', files: [{ _text: JSON.stringify(snap) }] } });
setTimeout(function () {
  click({ 'data-action': 'import-data' });
  const afterImport = st();
  check('备份文件读取并合并闭环', afterImport.mistakes.length === beforeImport && !!IO.lastExport);
  check('导入后回到数据页', afterImport.view === 'data');

  /* 数据级去重：纯函数层验证（同一错题两条应合并为一条） */
  const sample = st().mistakes[0];
  const dupResult = IO.dedupeMistakes([sample, Object.assign({}, sample, { id: 'DUP' })]);
  check('重复检查能发现问题', dupResult.groups === 1 && dupResult.removed === 1);
  check('数据级去重保留最全记录', dupResult.items.length === 1 && dupResult.items[0].id === sample.id);

  /* ---------- 四线三格练习纸与分享链接 ---------- */
  const SH = global.window.MVP_SHEET;
  const rows = SH.dueRows(st());
  check('练习纸从待练技能生成行', rows.length > 0 && rows[0].name && rows[0].answer);
  check('练习纸行携带示意图标识', rows.some(r => r.visual));
  const code = SH.packSheet(rows, '2026-12-03');
  const unpacked = SH.unpackSheet(code);
  check('练习纸打包解包还原', unpacked.date === '2026-12-03' && unpacked.rows.length === rows.length &&
    unpacked.rows[0].answer === rows[0].answer);
  check('示意图标识随分享链接保留', unpacked.rows.some(r => r.visual));
  check('每行按题型生成专项小题', rows.every(r => r.kind && r.kindName && r.exercises && r.exercises.length > 0));
  check('不同技能呈现不同题型', new Set(rows.map(r => r.kind)).size >= 2);
  /* 练习纸必须覆盖错因体系全部 8 类，不能有错因只被识别却没有对应练习 */
  const tagIds = D.ERROR_TAGS.map(t => t.id);
  const tagSet = new Set(rows.map(r => r.id));
  check('练习纸覆盖全部错因类型', tagIds.every(t => tagSet.has(t)) && rows.length === D.ERROR_TAGS.length &&
    rows.every(r => r.exercises.length > 0 && r.kindName.indexOf('专项') >= 0));
  check('每道练习题都标注了精确错因', D.ITEMS.every(it => tagIds.indexOf(it.tag) >= 0) &&
    tagIds.every(t => D.itemsByTag(t).some(it => it.type === 'fill' && it.frame)));
  /* 同一专项按句型框去重：归一化去掉挖空下划线与空格后，句子骨架不能重复。
     只按答案去重会漏掉「Is it _ pencil?」与「Is it ___ pencil?」这类视觉重复题 */
  check('同一专项内练习题句型不重复', rows.every(r => {
    const keys = r.exercises.map(e => e.frame.replace(/[＿_\s]/g, '').toLowerCase());
    return new Set(keys).size === keys.length;
  }));
  const vocab = D.ITEMS.filter(it => it.fromVocab);
  check('词汇题都有可读的英文句子语境', vocab.length > 0 && vocab.every(it =>
    it.prompt.indexOf('@@') < 0 && /读句子[，：]/.test(it.prompt) &&
    /[A-Za-z]/.test(it.prompt) && it.prompt.indexOf('（') > 0));
  check('词汇题题干不再是纯中文无语境填空', vocab.every(it =>
    it.prompt.indexOf('补全答语：___（') < 0 && it.prompt.indexOf('补全词组：') < 0 &&
    it.prompt.indexOf('补全单词：') !== 0 && it.prompt.indexOf('填入合适的冠词：___ ') < 0));
  check('冠词题答案与空格匹配', vocab.filter(it => it.tag === 'syntax.article').every(it =>
    it.answer === 'a' || it.answer === 'an') &&
    vocab.some(it => it.tag === 'syntax.article' && it.acceptable && it.acceptable.length > 0));
  check('词汇选择题选项含正确答案且无@@', vocab.filter(it => it.type === 'choice').every(it =>
    it.choices && it.choices.indexOf(it.answer) >= 0 && it.choices.every(c => c.indexOf('@@') < 0)));
  check('练习纸词汇题框为完整句子', rows.every(r => r.exercises.every(e =>
    e.frame && e.frame.indexOf('@@') < 0 && /[A-Za-z_]/.test(e.frame) &&
    e.frame.replace(/[＿_\s]/g, '').length > 0)));
  /* 整句选择题进题库时必须给定型框：只挖目标词，不能整句逐字母挖空；
     提示给中文释义，不能是脱敏后看不懂的英文残句（该题若被句型去重换掉，仍校验题库定义） */
  check('整句选择题用句型框且提示为中文释义', (() => {
    const it = D.itemById('S3-02');
    return it && it.frame === 'Is it ___ pencil?' && /[\u4e00-\u9fa5]/.test(it.explain) &&
      !/[A-Za-z]/.test(it.explain);
  })());
  check('答题错因归类覆盖 8 类而非技能默认', D.ITEMS.some(it => it.tag === 'spell.omission') &&
    D.ITEMS.some(it => it.tag === 'syntax.contraction') &&
    D.ITEMS.some(it => it.tag === 'mechanics.capital') &&
    D.ITEMS.filter(it => it.skill === 'S5').some(it => it.tag === 'mechanics.spacing') &&
    D.ITEMS.filter(it => it.skill === 'S5').some(it => it.tag === 'mechanics.capital'));
  const st0 = { mistakes: D.SEED_MISTAKES, skills: {}, demoDay: 0 };
  D.SKILLS.forEach(s => st0.skills[s.id] = { p: 0.2, streak: 0, mastered: false, reviewStage: 0, dueDay: null, sessions: 0 });
  const bySkill = {};
  ['S1', 'S2', 'S3', 'S4', 'S5'].forEach(sid => {
    bySkill[sid] = SH.dueRows(st0, sid);
  });
  const sig = sid => bySkill[sid].map(r => r.id + ':' + r.exercises.map(e => e.answer).join(',')).join('|');
  check('各专项练习纸按专项区分而不同', Object.keys(bySkill).every(sid =>
    bySkill[sid].length > 0 && bySkill[sid].every(r => r.exercises.length > 0)) &&
    sig('S1') !== sig('S2') && sig('S2') !== sig('S3') && sig('S3') !== sig('S4') &&
    sig('S4') !== sig('S5') && sig('S1') !== sig('S5'));
  check('专项练习纸各组题量补足不为空', ['S1', 'S2', 'S3', 'S4', 'S5'].every(sid =>
    bySkill[sid].every(r => r.exercises.length >= 1)) &&
    SH.dueRows(st0, 'S3').every(r => r.exercises.length >= 3));
  /* 专项选题必须本技能专属题优先，不能全用雷同的教材造句（否则三个专项看着像一套） */
  const ownCount = sid => {
    const ownAns = {};
    D.ITEMS.filter(it => it.skill === sid).forEach(it => { ownAns[it.answer] = 1; });
    return bySkill[sid].flatMap(r => r.exercises).filter(e => ownAns[e.answer]).length;
  };
  check('专项题以本技能专属题为主', ['S1', 'S3', 'S4', 'S5'].every(sid => {
    const total = bySkill[sid].reduce((n, r) => n + r.exercises.length, 0);
    return ownCount(sid) >= Math.ceil(total / 2);
  }));
  const u1Sig = SH.dueRows(st0, 'U1').map(r => r.exercises.map(e => e.answer).join(',')).join('|');
  const u3Sig = SH.dueRows(st0, 'U3').map(r => r.exercises.map(e => e.answer).join(',')).join('|');
  check('教材单元专项生成独立练习纸', SH.dueRows(st0, 'U1').length === 1 &&
    SH.dueRows(st0, 'U1')[0].exercises.length >= 3 && u1Sig !== u3Sig);
  const scopedPaper = SH.paperHTML(SH.dueRows(st0, 'S3'), '2026-12-04', '疑问句专项');
  check('练习纸标题标注当前专项', scopedPaper.indexOf('每日英语练习纸 · 疑问句专项') >= 0);
  const scopedCode = SH.packSheet(SH.dueRows(st0, 'S3'), '2026-12-04', '疑问句专项');
  check('分享链接携带专项名', SH.unpackSheet(scopedCode).scope === '疑问句专项');

  /* ---------- 外研三上 Welcome + U1-6 教材词覆盖 ---------- */
  const C = D.CURRICULUM;
  check('教材词表覆盖 Welcome 与 Unit1-6 全册', C.units.length === 7 &&
    C.units.map(u => u.id).join(',') === 'W,U1,U2,U3,U4,U5,U6' &&
    C.units.every(u => u.words.length >= 25));
  const vocabWords = D.CURRICULUM_WORDS;
  const answered = new Set(D.ITEMS.filter(it => it.fromVocab).map(it => it.answer));
  const wordCovered = vocabWords.filter(w =>
    answered.has(w) || D.ITEMS.some(it => it.fromVocab && String(it.answer).endsWith(' ' + w)));
  check('每个必掌握单词都有练习题', wordCovered.length === vocabWords.length,
    wordCovered.length + '/' + vocabWords.length + ' 词');
  check('8 类错因均覆盖教材词', tagIds.every(t =>
    D.ITEMS.some(it => it.fromVocab && it.tag === t)));
  check('七个单元词都进入题库', C.units.every(u =>
    D.ITEMS_BY_UNIT(u.id).length >= u.words.length));
  const rotatedA = SH.dueRows(Object.assign({}, st(), { paperBatch: 0 }));
  const rotatedB = SH.dueRows(Object.assign({}, st(), { paperBatch: 1 }));
  check('换一批可覆盖不同教材词', JSON.stringify(rotatedA[0].exercises) !== JSON.stringify(rotatedB[0].exercises));
  check('专项小题含句型框与答案', rows.every(r => r.exercises.every(e => e.frame && e.answer)));
  check('题型与分享链接一致保留', unpacked.rows.every(r => r.kind && r.exercises && r.exercises.length > 0));
  const paper = SH.paperHTML(rows, '2026-12-03');
  const writingBlocks = paper.split('<div class="lines4">').slice(1);
  check('纸面四线三格留白且不含答案描红', paper.indexOf('fourline') >= 0 &&
    paper.indexOf('class="trace"') < 0 &&
    rows.every(r => r.exercises.every(e => paper.indexOf('>' + e.answer + '<') < 0)));
  check('每题只保留一行练习格', writingBlocks.length > 0 &&
    writingBlocks.every(b => (b.match(/class="fourline"/g) || []).length === 1) &&
    paper.indexOf('照题写一遍') >= 0 && paper.indexOf('照题写三遍') < 0);
  const css = require('fs').readFileSync(__dirname + '/styles.css', 'utf8');
  check('书写区格距调小一半且题干空保留', /\.fourline\s*\{[^}]*--flh:\s*13mm/.test(css) &&
    /\.fourline\s*\{\s*--flh:\s*11mm/.test(css) &&
    /\.lines4\s*\{[^}]*width:\s*100%/.test(css) &&
    /\.exblank\s*\{[^}]*min-width:\s*5ch/.test(css));
  check('各题间距收紧', /#sheet \.grp \{[^}]*margin-bottom: 5mm/.test(css) &&
    /#sheet \.ex \{[^}]*margin: 1mm 0 1\.5mm/.test(css));
  const fourBlock = (css.match(/\.fourline\s*\{\s*--flh: 13mm[^}]*\}/) || [''])[0];
  check('四线三格按样张：红色上下实线中间虚线且三格等高',
    /--xh:\s*calc\(var\(--flh\) \/ 3\)/.test(fourBlock) &&
    (fourBlock.match(/linear-gradient\(#E28D9A, #E28D9A\)/g) || []).length === 2 &&
    (fourBlock.match(/repeating-linear-gradient/g) || []).length === 2 &&
    /background-position:\s*0 0,\s*0 calc\(var\(--xh\)/.test(fourBlock) &&
    /var\(--xh\) \* 2/.test(fourBlock));
  check('纸面渲染题型标签与专项小题', paper.indexOf('class="kindtag"') >= 0 &&
    paper.indexOf('class="exblank"') >= 0 && (paper.match(/class="ex"/g) || []).length > 1);
  const gapPaper = SH.paperHTML([
    { id: 'G1', name: '拼写', answer: 'pen', kind: 'spell', exercises: [
      { frame: 'I have a ___.', answer: 'pen', hint: '提示' },
      { frame: 'p _ n c _ l', answer: 'pencil', hint: '提示' }] }
  ], '2026-12-04');
  check('整词空拉长而字母空保持窄', /class="exblank exblank-word"/.test(gapPaper) &&
    (gapPaper.match(/class="exblank"/g) || []).length === 2 &&
    /\.exblank-word\s*\{[^}]*min-width:\s*12ch/.test(css) &&
    /\.exblank\s*\{[^}]*min-width:\s*5ch/.test(css));
  /* 提示只给线索：脱敏后不含完整答案，旧链接带的 explain 也要现场脱敏 */
  const hintSpans = (paper.match(/<span class="exhint">([^<]*)<\/span>/g) || []).map(s => s.replace(/<[^>]+>/g, ''));
  check('练习纸提示已脱敏且仍有内容', hintSpans.length > 0 && hintSpans.every(h => h.trim().length > 1) &&
    rows.every(r => r.exercises.every(e => !e.hint || String(e.answer).length <= 2 ||
      e.hint.toLowerCase().indexOf(String(e.answer).toLowerCase()) < 0)));
  const leakPaper = SH.paperHTML([{ id: 'L1', name: '拼写', answer: 'find', kind: 'phrase', exercises: [
    { frame: 'f _ n d', answer: 'find', explain: 'find 中间是 -in-。' }
  ] }], '2026-12-04');
  check('残留答案片段的提示整条去掉', leakPaper.indexOf('中间是') < 0 &&
    (leakPaper.match(/class="exhint"/g) || []).length === 0);
  const oldLinkPaper = SH.paperHTML([{ id: 'O1', name: '拼写', answer: 'pencil', word: '', focus: '', kind: 'spell',
    exercises: [{ frame: 'p _ n c _ l', answer: 'pencil', explain: 'pencil 有 6 个字母。' }] }], '2026-12-04');
  check('旧分享链接的答案解析也脱敏', oldLinkPaper.indexOf('pencil 有 6 个字母') < 0 &&
    oldLinkPaper.indexOf('＿＿ 有 6 个字母') >= 0);
  const capPaper = SH.paperHTML([
    { id: 'C1', name: '书写规范', answer: 'This', kind: 'mechanic', exercises: [
      { frame: '___ is a pen.', answer: 'This', explain: '句首 This 的 T 要大写。' }
    ] }
  ], '2026-12-04');
  check('点出具体字母的大写提示改成首字母要大写', capPaper.indexOf('首字母要大写') >= 0 &&
    capPaper.indexOf('的 T 要大写') < 0 && capPaper.indexOf(' T ') < 0 &&
    D.itemById('S5-05').explain === '句首字母要大写。');
  const aMask = SH.maskAnswer('Is it a pen?');
  const aPaper = SH.paperHTML([{ id: 'A1', name: '问答专项', answer: 'Is it a pen?', kind: 'qa',
    exercises: [{ frame: aMask, answer: 'Is it a pen?', explain: '猜东西要用疑问句，还要带 a。' }] }], '2026-12-04');
  check('冠词 a 挖空且提示不直接出现冠词',
    aMask.indexOf('＿') >= 0 && aMask.indexOf(' a ') < 0 &&
    D.itemById('S4-03').explain.indexOf('带 a') < 0 &&
    aPaper.indexOf('还要带 a') < 0 && aPaper.indexOf('带 a。') < 0 &&
    aPaper.indexOf('＿＿。') >= 0);
  check('冠词空单独成空不跟相邻空合并',
    aPaper.indexOf('<span class="exblank">　</span>') >= 0);
  const iconPaper = SH.paperHTML([
    { id: 'X1', name: '文具名词拼写', answer: 'eraser', word: 'This is ____（橡皮图）', focus: '', visual: 'eraser' },
    { id: 'X2', name: 'Is it a ...? 疑问句', answer: 'a book', word: 'This is ____（书图）', focus: '疑问句 + 不定冠词 a', visual: 'book' }
  ], '2026-12-04');
  check('练习纸用示意图替换图注占位', (iconPaper.match(/class="picon"/g) || []).length === 2 &&
    iconPaper.indexOf('<svg') >= 0 && iconPaper.indexOf('（橡皮图）') < 0 && iconPaper.indexOf('（书图）') < 0);
  check('旧格式链接同样只保留一行练习格',
    (oldLinkPaper.match(/class="fourline"/g) || []).length === 1 &&
    (iconPaper.match(/class="fourline"/g) || []).length === 2);
  check('示意图全部为彩色具象图', Object.keys(D.VISUALS).every(k => D.VISUALS[k].indexOf('fill=') >= 0) &&
    D.VISUALS.eraser.indexOf('#F26D8B') >= 0 && D.VISUALS.eraser.indexOf('#F1EFE8') < 0);
  check('练习纸不含红叉分数', paper.indexOf('扣分') < 0 && paper.indexOf('分数') < 0);
  click({ 'data-action': 'nav', 'data-view': 'home' });
  check('首页不再放生成练习纸入口', els.main.innerHTML.indexOf('open-sheet') < 0);
  click({ 'data-action': 'start' });
  check('练一练答题页含返回首页按钮', st().view === 'practice' && els.main.innerHTML.indexOf('data-action="practice-back"') >= 0);
  check('答题页进度条走样式类布局', els.main.innerHTML.indexOf('class="track"><div class="fill"') >= 0 &&
    els.main.innerHTML.indexOf('sheet-btn') >= 0 && els.main.innerHTML.indexOf('min-width:120px') < 0);
  check('答题按钮文案已统一', els.main.innerHTML.indexOf('提交答案') >= 0 && els.main.innerHTML.indexOf('退出练习') >= 0 &&
    els.main.innerHTML.indexOf('我写好了') < 0 && els.main.innerHTML.indexOf('先休息一下') < 0);
  click({ 'data-action': 'practice-back' });
  check('练一练返回按钮回到首页', st().view === 'home' && !st().active);
  click({ 'data-action': 'start' });
  check('练一练答题页含生成练习纸入口', st().view === 'practice' && els.main.innerHTML.indexOf('open-sheet') >= 0);
  click({ 'data-action': 'open-sheet' });
  check('练习纸视图可打开', st().view === 'sheet' && els.paperHost.innerHTML.indexOf('四线三格练习纸') >= 0);
  check('练习纸工具栏含换一批按钮', els.paperHost.innerHTML.indexOf('sheet-refresh') >= 0);
  const batchBefore = st().paperBatch;
  const paperBefore = els.paperHost.innerHTML;
  click({ 'data-action': 'sheet-refresh' });
  check('换一批递增批次且仍停在练习纸', st().view === 'sheet' && st().paperBatch === batchBefore + 1);
  check('换一批后题目内容改变', els.paperHost.innerHTML !== paperBefore);
  click({ 'data-action': 'sheet-back' });
  check('从练习页生成纸后返回练习现场', st().view === 'practice' && !!st().active);
  click({ 'data-action': 'quit' });

  /* ---------- 云同步：默认离线 / 可配置 / 失败降级 ---------- */
  const SYNC = global.window.MVP_SYNC;
  check('云同步模块已加载', !!SYNC && typeof SYNC.configure === 'function');
  check('默认离线且文案明确', SYNC.configured() === false && SYNC.status().text.indexOf('离线模式') >= 0);
  let pushed = null;
  global.fetch = (url, opt) => {
    if (opt && opt.method === 'POST') { pushed = JSON.parse(opt.body); return Promise.resolve({ ok: true, status: 200 }); }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data: st() }) });
  };
  SYNC.configure({ endpoint: 'https://example.invalid/sync', token: 't' });
  check('配置后端点生效', SYNC.configured() === true && SYNC.status().on === true);
  SYNC.push(st()).then(() => {
    check('同步上传完整快照', pushed && pushed.version === 1 && pushed.data.mistakes.length === st().mistakes.length);
    return SYNC.pull();
  }).then((data) => {
    check('同步下载可还原数据', !!data && Array.isArray(data.mistakes));
    global.fetch = () => Promise.resolve({ ok: false, status: 500 });
    const beforeFail = st().mistakes.length;
    return SYNC.push(st()).then(
      () => { check('同步失败应被捕获', false); },
      () => {
        check('同步失败不改动本地数据', st().mistakes.length === beforeFail && SYNC.status().text.indexOf('上次失败') >= 0);
      }
    );
  }).then(() => {
    /* 出题单元范围开关：默认全册；自选后练习与练习纸只出所选单元 */
    (function () {
      click({ 'data-action': 'quit' });
      click({ 'data-action': 'nav', 'data-view': 'home' });
      check('首页含单元范围开关', els.main.innerHTML.indexOf('data-action="toggle-range"') >= 0 &&
        els.main.innerHTML.indexOf('全部单元') >= 0);
      check('默认范围取全册 7 单元', st().unitScope.mode === 'all' &&
        D.scopeUnits(st()).length === D.ALL_UNITS.length);
      check('全册时技能描述源数据未改', D.SKILLS[0].desc.indexOf('pencil / ruler') >= 0);

      click({ 'data-action': 'toggle-range' });
      check('开关可切到自选单元', st().unitScope.mode === 'custom' &&
        els.main.innerHTML.indexOf('unit-chip') >= 0 &&
        els.main.innerHTML.indexOf('Unit 6 My sweet home') >= 0);

      D.ALL_UNITS.filter(u => u !== 'U6').forEach(u => click({ 'data-action': 'toggle-unit', 'data-unit': u }));
      check('自选后只保留所选单元', st().unitScope.units.join(',') === 'U6');
      /* 技能行提示随所选单元变化：不再显示 pencil/ruler 老词，改用所选单元单词 */
      check('技能提示去掉全册老词', els.main.innerHTML.indexOf('pencil / ruler') < 0);
      check('技能提示改用所选单元词', els.main.innerHTML.indexOf('拼写专项') >= 0 &&
        els.main.innerHTML.indexOf('sweet') >= 0 &&
        els.main.innerHTML.indexOf('按所选单元出题') >= 0);

      /* 真实路径：自选 U6 后点「开始今日练习」（不指定技能）。
         修复前按错题数会挑中 S5 的 ALL 通用题（Yes/No、pencil），
         修复后 S5 通用题在自选模式被排除，必须全部落在 U6 单词。 */
      click({ 'data-action': 'start' });
      let dguard = 0, dseen = [];
      while (st().active && dguard++ < 10) {
        dseen.push(D.itemById(st().active.current.itemId));
        answerCurrent(true);
        click({ 'data-action': 'next' });
      }
      check('默认开始也只出所选单元单词题', dseen.length > 0 && dseen.every(it => it.unit === 'U6'),
        dseen.map(it => (it.unit || '-') + ':' + it.answer).join(','));
      click({ 'data-action': 'quit' });

      /* 错因专项的「练一练」（S1 拼写等）：自选单元后也要用所选单元的单词出题，
         不能只出 pencil/ruler 老词。逐个专项点进去验证题目都落在所选单元。 */
      ['S1', 'S2', 'S3', 'S4', 'S5'].forEach(sk => {
        click({ 'data-action': 'start', 'data-skill': sk });
        const seen = [];
        let gg = 0;
        while (st().active && gg++ < 6) {
          const it = D.itemById(st().active.current.itemId);
          seen.push(it);
          if (it.type === 'choice') click({ 'data-action': 'choice', 'data-value': it.answer });
          else listeners.input({ target: { id: 'answerInput', value: it.answer } });
          click({ 'data-action': 'submit' });
          click({ 'data-action': 'next' });
        }
        check('专项' + sk + '练一练按所选单元出题', seen.length > 0 && seen.every(it => it.unit === 'U6'),
          seen.map(it => (it.unit || '-') + ':' + it.answer).join(','));
        click({ 'data-action': 'quit' });
      });

      const pool = D.itemsInScope(D.ITEMS, D.scopeUnits(st()));
      check('范围筛选只留所选单元与通用题', pool.length > 0 && pool.every(it =>
        !it.unit || it.unit === 'ALL' || it.unit === 'U6'));

      click({ 'data-action': 'start', 'data-skill': 'U6' });
      let guard = 0, seen = [];
      while (st().active && guard++ < 10) {
        seen.push(D.itemById(st().active.current.itemId));
        answerCurrent(true);
        click({ 'data-action': 'next' });
      }
      check('按范围出题全部落在 U6', seen.length > 0 && seen.every(it => it.unit === 'U6'),
        seen.map(it => it.unit + ':' + it.answer).join(','));

      const sheetRows = SH.dueRows(st(), 'U6');
      check('练习纸按所选单元生成', sheetRows.length === 1 && sheetRows[0].exercises.length >= 3 &&
        D.ITEMS_BY_UNIT('U6').some(it => sheetRows[0].exercises.some(e => e.answer === it.answer)));

      click({ 'data-action': 'toggle-range' });
      check('关掉开关恢复全册出题', st().unitScope.mode === 'all' &&
        D.scopeUnits(st()).length === D.ALL_UNITS.length);
    })();
    /* 全业务逻辑审计修复项 */
    (function () {
      click({ 'data-action': 'quit' });
      click({ 'data-action': 'nav', 'data-view': 'home' });
      /* 1) 错因专项全部掌握后，待练目标变成教材单元技能，建议文案不能拼出 undefined */
      D.SKILLS.filter(s => /^S[1-5]$/.test(s.id)).forEach(function (sk) {
        click({ 'data-action': 'start', 'data-skill': sk.id });
        let g = 0;
        while (st().active && !st().skills[sk.id].mastered && g++ < 20) {
          answerCurrent(true);
          if (st().active && st().active.feedback) click({ 'data-action': 'next' });
        }
        if (st().active) click({ 'data-action': 'quit' });
      });
      click({ 'data-action': 'nav', 'data-view': 'report' });
      const adviceHTML = els.main.innerHTML;
      check('周报建议无 undefined（专项全掌握后）', adviceHTML.indexOf('undefined') < 0 &&
        adviceHTML.indexOf('这周只做一件事') >= 0);

      /* 2) 分享链接保留原地址的 sharecode，否则家人打开正式域名会因缺凭证进不去 */
      global.window.location = { href: 'https://english-mistake-07273.app.workbuddy.host/?sharecode=GOKAEGMAB4', search: '' };
      click({ 'data-action': 'nav', 'data-view': 'home' });
      click({ 'data-action': 'open-sheet' });
      const sheetHTML = els.paperHost.innerHTML;
      check('分享链接保留 sharecode', sheetHTML.indexOf('sharecode=GOKAEGMAB4') >= 0 &&
        sheetHTML.indexOf('sheet=') >= 0);
      check('分享链接未残留旧 sheet 参数', (sheetHTML.match(/sheet=/g) || []).length === 1);
    })();
    /* 首屏秒开 v4.1：轻量入口 + 资产指纹校验 + 缓存自愈 + 首帧点击排队 */
    (function () {
      const buildSrc = fs.readFileSync(path.join(__dirname, 'build_single.py'), 'utf8');
      const tpl = fs.readFileSync(path.join(__dirname, '_template.html.txt'), 'utf8');
      check('构建脚本改为首帧后按需拉取业务脚本',
        buildSrc.indexOf('asset_loader') >= 0 &&
        buildSrc.indexOf("fetch(url, { cache: 'force-cache' })") >= 0);
      check('业务脚本优先 jsDelivr 并回落 GitHub Pages',
        buildSrc.indexOf('cdn.jsdelivr.net/gh/meedy2023/cuotiben@main/mistake-mvp/') >= 0 &&
        buildSrc.indexOf('meedy2023.github.io/cuotiben/mistake-mvp/') >= 0 &&
        buildSrc.indexOf('fetchSet(BASES[0]).catch(function () { return fetchSet(BASES[1]); })') >= 0);
      check('业务脚本按版本缓存并固定注入顺序',
        buildSrc.indexOf("var CACHE_KEY = 'mistake_mvp_assets_' + VERSION") >= 0 &&
        buildSrc.indexOf("FILES.forEach(function (f, i) { obj[f] = codes[i]; })") >= 0 &&
        buildSrc.indexOf("s.textContent = codes[i]") >= 0);
      check('CDN 返回旧版本脚本时校验失败并回落',
        buildSrc.indexOf('function validCodes(codes) { return hashCodes(codes) === VERSION; }') >= 0 &&
        buildSrc.indexOf("throw new Error('VERSION_MISMATCH')") >= 0);
      check('localStorage 缓存损坏或版本不符时自动重取',
        buildSrc.indexOf('if (codes.every(function (x) { return typeof x === \'string\' && x.length > 100; }) && validCodes(codes)) return c;') >= 0);
      check('首帧未就绪时点击排队且加载后回放',
        buildSrc.indexOf("m.textContent = '正在加载，马上就好…'") >= 0 &&
        buildSrc.indexOf('pendingClicks.push(attrs)') >= 0 &&
        buildSrc.indexOf('function replayClicks()') >= 0 &&
        buildSrc.indexOf('stopCapture();') >= 0);
      check('首帧后加载且幂等守卫防重复执行',
        buildSrc.indexOf('requestAnimationFrame(function () { setTimeout(load, 0); })') >= 0 &&
        buildSrc.indexOf('if (started) return;') >= 0 &&
        buildSrc.indexOf('setTimeout(load, 400)') >= 0);
      check('多文件模板仍有静态骨架兜底', tpl.indexOf('正在打开今日练习') >= 0 &&
        tpl.indexOf('<main id="main"') >= 0 &&
        tpl.indexOf('<script src="data.js">') > tpl.indexOf('正在打开今日练习'));
      check('构建期调用真实 render 预渲染首页',
        buildSrc.indexOf('prerender_home') >= 0 && buildSrc.indexOf('_prerender.js') >= 0);
      /* 产物结构：轻量入口 + 完整首页；业务源码/SDK 均不进首屏 HTML */
      const built = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
      check('单文件入口小于 60KB（首屏不再携带业务源码）',
        Buffer.byteLength(built, 'utf8') < 60 * 1024,
        'bytes=' + Buffer.byteLength(built, 'utf8'));
      check('首屏 HTML 不含业务源码与内联云 SDK',
        built.indexOf('data-mvp-boot') < 0 &&
        built.indexOf('window.MVP_DATA') < 0 &&
        built.indexOf('data-mvp-sdk>') < 0 &&
        built.indexOf('sdk.bundle.js') < 0);
      const versionMatch = built.match(/var VERSION = '([0-9a-f]{8})'/);
      check('业务资产版本随源码变化', !!versionMatch, 'version=' + (versionMatch && versionMatch[1]));
      check('关键样式先于 manifest/图标数据 URI',
        built.indexOf('<style>') > 0 &&
        built.indexOf('<style>') < built.indexOf('rel="manifest"'));
      const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
      check('预渲染 main 带标记且接管后跳过重复首页渲染',
        built.indexOf('<main id="main" tabindex="-1" data-prerender="1">') >= 0 &&
        appSrc.indexOf("getAttribute('data-prerender') === '1'") >= 0 &&
        appSrc.indexOf("main.removeAttribute('data-prerender')") >= 0);
      /* SDK 不内联后，拍照识别必须仍能从 CDN 按需加载；
         旧缓存版本里的内联加载函数保留兼容分支。 */
      const ocrSrc = fs.readFileSync(path.join(__dirname, 'ocr.js'), 'utf8');
      check('拍照识别从 CDN 按需加载 SDK',
        ocrSrc.indexOf('cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk') >= 0 &&
        ocrSrc.indexOf('s.src = CONFIG.sdkUrl') >= 0 &&
        ocrSrc.indexOf('s.onerror') >= 0);
      check('旧缓存版本的内联 SDK 加载函数仍兼容',
        ocrSrc.indexOf('if (window.__loadWorkBuddyCloudSDK)') >= 0 &&
        ocrSrc.indexOf('return window.__loadWorkBuddyCloudSDK()') >= 0);
      const homePos = built.indexOf('data-action="start"');
      const loaderPos = built.indexOf('首屏秒开 v4.1');
      check('预渲染完整首页（含开始按钮与技能行）先于业务加载器',
        homePos > 0 && homePos < loaderPos &&
        built.indexOf('skill-row') > 0 && built.indexOf('skill-row') < loaderPos,
        'home=' + homePos + ' loader=' + loaderPos);
      check('预渲染填充单元标题与演示标记',
        built.indexOf('<p id="unitLine">外研三上') >= 0 &&
        built.indexOf('id="demoBadge">演示：今天') >= 0);
    })();
    /* 冷启动白屏致命缺陷：iOS 冻结 SW + Cache Storage 被清 → respondWith 永不兑现。
       修复三件套：SW 导航硬超时竞速 + 内联兜底壳 + 页面自愈注销遗留 SW。 */
    (function () {
      const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
      const buildSrc = fs.readFileSync(path.join(__dirname, 'build_single.py'), 'utf8');
      const built = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

      check('SW 导航请求走带硬超时的独立分支',
        sw.indexOf("if (req.mode === 'navigate')") >= 0 &&
        sw.indexOf('navigateWithDeadline(req, e.preloadResponse)') >= 0);
      check('SW 有通用硬超时封装（Promise.race + 定时器兑现兜底值）',
        sw.indexOf('function withTimeout(promise, ms, fallback)') >= 0 &&
        sw.indexOf('resolve(fallback)') >= 0 &&
        sw.indexOf('clearTimeout(timer)') >= 0);
      check('SW 对缓存/网络/preloadResponse 三条链路分别限时',
        sw.indexOf('fromNetwork = withTimeout(') >= 0 &&
        sw.indexOf('fromCache = withTimeout(') >= 0 &&
        sw.indexOf('fromPreload') >= 0 && sw.indexOf('preloadPromise') >= 0);
      check('SW 等首个有效 HTML 而非被先落空的链路拖累',
        sw.indexOf('var firstHTML = new Promise(function (resolve)') >= 0 &&
        sw.indexOf('if (--pending === 0)') >= 0 &&
        sw.indexOf('function offer(res)') >= 0);
      check('SW 内置完整自包含兜底壳 HTML（非白屏）',
        sw.indexOf('var FALLBACK_HTML') >= 0 &&
        sw.indexOf('theme-color') >= 0 && sw.indexOf('错题小台阶') >= 0 &&
        sw.indexOf('<style>') >= 0 && sw.indexOf('function htmlResponse') >= 0);
      check('SW 兜底壳脚本会注销遗留 SW 并自动重载',
        sw.indexOf('getRegistrations().then(function(rs)') >= 0 &&
        sw.indexOf('location.reload()') >= 0);
      check('SW 总硬闸门保证到点必定交出 HTML',
        sw.indexOf('withTimeout(firstHTML, NAV_TIMEOUT, fallbackResponse())') >= 0 &&
        /var NAV_TIMEOUT = \d+;/.test(sw));
      check('SW 支持页面侧自愈消息并注销自身',
        sw.indexOf("d.type !== 'SW_SELF_DESTROY'") >= 0 &&
        sw.indexOf('self.registration.unregister()') >= 0);
      check('SW 激活时清理旧版本缓存',
        sw.indexOf('keys.filter(function (k) { return k !== CACHE; })') >= 0 &&
        sw.indexOf('caches.delete(k)') >= 0);
      check('SW 缓存版本已升级以淘汰有缺陷的旧 SW',
        /var CACHE = 'cuotibeng-u1-v3'/.test(sw));
      /* 单文件入口：页面加载即自愈，注销遗留 SW + 清缓存，让后续冷启动直达网络 */
      check('构建脚本注入 SW 自愈脚本且位于 <head> 最前',
        buildSrc.indexOf('def sw_self_heal()') >= 0 &&
        buildSrc.indexOf("html.replace('<head>', '<head>\\n' + sw_self_heal(), 1)") >= 0);
      check('单文件首屏含 SW 自愈注销逻辑且早于首页内容',
        built.indexOf('冷启动自愈') >= 0 &&
        built.indexOf('getRegistrations()') >= 0 &&
        built.indexOf('caches.delete(k)') >= 0 &&
        built.indexOf('冷启动自愈') < built.indexOf('data-action="start"'));
      check('单文件首屏不注册新 SW（避免重新引入冻结风险）',
        built.indexOf('navigator.serviceWorker.register') < 0);
    })();
    /* 独立子进程：预置「已掌握、无错题」的旧存档，模拟退出后再次打开程序 */
    const { execFileSync } = require('child_process');
    const bootScript = [
      "const KEY='mistake_mvp_u1_v1';",
      "const store={}; store[KEY]=JSON.stringify({version:1,view:'data',demoDay:99,paperBatch:9,mistakes:[],responses:[],skills:{S1:{p:0.9,streak:5,mastered:true,reviewStage:3,dueDay:99,sessions:9}},sessions:[],active:null});",
      "global.localStorage={getItem:k=>(k in store?store[k]:null),setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};",
      "const els={};function mk(){return {_attrs:{},textContent:'',innerHTML:'',value:'',files:[],style:{},disabled:false,classList:{toggle(){}},getAttribute(n){return this._attrs[n]===undefined?null:this._attrs[n]},focus(){},addEventListener(){}}};",
      "global.document={body:{classList:{add(){},remove(){}},appendChild(){},removeChild(){}},getElementById(id){return els[id]||(els[id]=mk())},querySelectorAll(){return []},addEventListener(){},createElement(){return {getContext(){return {drawImage(){}}},toDataURL(){return ''},style:{}}}};",
      "global.btoa=s=>Buffer.from(s,'binary').toString('base64');global.atob=s=>Buffer.from(s,'base64').toString('binary');",
      "global.window={confirm:()=>true};global.Image=function(){};global.Blob=function(){};",
      "global.FileReader=function(){this.readAsText=function(f){setTimeout(()=>{if(this.onload)this.onload({target:{result:f._text}})},0)}};",
      "global.URL={createObjectURL:()=>'blob:mock',revokeObjectURL(){}};",
      "require('./data.js');require('./data-io.js');require('./sheet.js');require('./ocr.js');require('./sync.js');require('./app.js');",
      "const s=JSON.parse(store[KEY]);",
      "console.log(JSON.stringify({view:s.view,demoDay:s.demoDay,paperBatch:s.paperBatch,mistakes:s.mistakes.length,mastered:s.skills.S1.mastered,p:s.skills.S1.p}));"
    ].join('\n');
    const boot = JSON.parse(execFileSync(process.execPath, ['-e', bootScript], { cwd: __dirname, encoding: 'utf8' }).trim());
    /* 进度重置为初始，换批计数也归零（旧存档 paperBatch=9 被覆盖），
       选题不再按天，完全由「换一批」按钮手动控制 */
    check('带旧存档重新启动会重置为初始', boot.view === 'home' && boot.demoDay === 0 &&
      boot.mistakes === 14 && boot.mastered === false && boot.p === 0.20);
    check('重新启动换批计数归零', boot.paperBatch === 0 && boot.paperBatch !== 9);
    console.log(failures === 0 ? '\nALL CHECKS PASSED' : '\n' + failures + ' CHECK(S) FAILED');
    process.exit(failures === 0 ? 0 : 1);
  });
}, 5);
