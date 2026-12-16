/* MVP 逻辑层：闭环状态机、五级脚手架、简化 BKT、间隔复习、周报指标 */
(function () {
  'use strict';

  var D = window.MVP_DATA;
  var IO = window.MVP_IO;
  var SH = window.MVP_SHEET;
  var KEY = 'mistake_mvp_u1_v1';
  var INTERVALS = [1, 3, 7, 14];
  var state = null;
  var pendingImport = null;
  var sheetData = null;
  var sheetBackView = 'home';
  var sheetSkillId = null;
  var audioCtx = null;

  /* 答题提示音：答对上行两音、答错下行两音。用 Web Audio 实时合成，
     不依赖外部音频文件；浏览器策略或不支持时静默降级，不影响答题。 */
  function playTone(ok, nudge) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      /* nudge 是「还没作答」的提醒音（单音 440Hz），与答对/答错的双音明确区分 */
      var notes = nudge ? [440.00] : (ok ? [523.25, 659.25] : [392.00, 311.13]);
      var peak = nudge ? 0.28 : 0.42;
      var decay = nudge ? 0.10 : 0.22;
      function schedule() {
        /* 必须在上下文恢复后再取 currentTime：suspended 时时间是冻结的，
           提前按旧时间调度会让首音被漏掉 */
        var t = audioCtx.currentTime;
        notes.forEach(function (freq, i) {
          var osc = audioCtx.createOscillator();
          var gain = audioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          var at = t + i * (nudge ? 0 : 0.13);
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(peak, at + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(at);
          osc.stop(at + decay + 0.02);
        });
      }
      if (audioCtx.state === 'suspended' && audioCtx.resume) {
        var r = audioCtx.resume();
        if (r && typeof r.then === 'function') { r.then(schedule, function () {}); return; }
      }
      schedule();
    } catch (e) {}
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function load() { try { var r = localStorage.getItem(KEY); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').trim().toLowerCase()
      .replace(/[’`]/g, "'").replace(/\s+/g, ' ')
      .replace(/[.!?]+$/, '').trim();
  }
  /* 首字母大写专项用的判分：保留字母大小写，只统一引号/空格/句末标点 */
  function normCase(s) {
    return String(s || '').trim()
      .replace(/[’`]/g, "'").replace(/\s+/g, ' ')
      .replace(/[.!?]+$/, '').trim();
  }
  /* 是否需要校验大小写：
     1) 选择题选项本身就区分了 Yes/yes、Yes,itis/Yes, it is，必须按点选原文判分；
     2) 首字母大写专项或书写规范专项的填空题，写 no 不算对（答案 No）。
     其余题型仍大小写不敏感，避免 pencil/Pencil 被误判错。 */
  function needsCase(item) {
    return item.type === 'choice' || item.skill === 'S5' || item.tag === 'mechanics.capital';
  }
  function pct(n) { return Math.round(n * 100) + '%'; }
  function uniq(a) { return Array.from(new Set(a)); }
  /* 单元范围：练习、降级题、练习纸共用同一套筛选，避免开关只影响首页 */
  function scopeUnits() { return D.scopeUnits(state); }
  function scopeIsCustom() { return !!(state.unitScope && state.unitScope.mode === 'custom'); }
  /* 自选单元：排除 unit='ALL' 的通用题（S5 Yes/No、pencil 等），只练所选单词；
     全册模式：保留通用题，行为不变。 */
  function scopedItems(list) { return D.itemsInScope(list, scopeUnits(), !scopeIsCustom()); }

  /* 每个错因专项对应的错因标签：自选单元时，专项题也要用所选单元的单词来出，
     而不是只出 pencil/ruler 这些老词。全册模式保持原样。 */
  var SKILL_TAGS = {
    S1: ['spell.omission', 'spell.substitution'],
    S2: ['syntax.preposition', 'syntax.contraction'],
    S3: ['syntax.article'],
    S4: ['qa.mismatch'],
    S5: ['mechanics.capital', 'mechanics.spacing']
  };
  function skillPool(sid) {
    var base = scopedItems(D.itemsBySkill(sid));
    if (!scopeIsCustom() || !SKILL_TAGS[sid]) return base;
    var scoped = scopedItems(D.ITEMS);
    var tags = SKILL_TAGS[sid];
    var matched = scoped.filter(function (it) { return tags.indexOf(it.tag) >= 0; });
    return matched.length ? matched : (base.length ? base : scoped);
  }

  function initState() {
    var s = {
      version: 1,
      view: 'home',
      demoDay: 0,
      paperBatch: 0,
      unitScope: { mode: 'all', units: D.ALL_UNITS.slice() },
      mistakes: D.SEED_MISTAKES.map(function (m) { return Object.assign({ source: 'seed' }, m); }),
      responses: [],
      skills: {},
      sessions: [],
      active: null
    };
    D.SKILLS.forEach(function (k) {
      s.skills[k.id] = { p: 0.20, streak: 0, mastered: false, reviewStage: 0, dueDay: null, sessions: 0 };
    });
    return s;
  }

  /* 每次启动都重新初始化：退出后再次进入等价于全新开始，不保留上次进度与错题 */
  state = initState();
  save();

  /* 分享链接：?sheet=<code> 直接展示纸面，对方无需本地数据 */
  try {
    var qs = window.location && window.location.search ? window.location.search : '';
    var m = qs.match(/[?&]sheet=([^&]+)/);
    if (m) {
      var shared = SH.unpackSheet(decodeURIComponent(m[1]));
      if (shared && shared.rows.length) {
        sheetData = shared;
        state.view = 'sheet';
      }
    }
  } catch (e) {}

  function setMsg(t, warn) {
    var el = document.getElementById('msg');
    if (el) {
      el.textContent = t || '';
      if (el.classList) el.classList.toggle('warn', !!warn);
    }
  }

  /* ---------- 诊断与排程 ---------- */

  function seedCounts() {
    var c = {};
    state.mistakes.forEach(function (m) { c[m.skill] = (c[m.skill] || 0) + 1; });
    return c;
  }

  function pendingSkills() {
    var c = seedCounts();
    // 重新识别后个别技能可能没有真实错题（如 S4 全是红勾），但仍要能进练习与迁移题。
    // 排序仍按错题数加权，没错题的技能排后面，避免把「没采到错」误当成「已掌握」。
    return D.SKILLS.filter(function (s) {
      return !state.skills[s.id].mastered && skillPool(s.id).length > 0;
    }).sort(function (a, b) { return (c[b.id] || 0) - (c[a.id] || 0) || a.level - b.level; });
  }

  function dueSkills() {
    return D.SKILLS.filter(function (s) {
      var k = state.skills[s.id];
      return k.mastered && k.dueDay !== null && k.dueDay <= state.demoDay &&
        skillPool(s.id).length > 0;
    });
  }

  function pickSkill(isReview) {
    var due = dueSkills();
    if (isReview) return due.length ? due[0].id : null;
    var p = pendingSkills();
    return p.length ? p[0].id : null;
  }

  function makeCurrent(itemId, autoHint) {
    var auto = autoHint || 0;
    /* 答错后自动展开的提示单独记账：反馈里不能说成孩子「用了」提示 */
    return { itemId: itemId, revealed: auto, autoRevealed: auto, typed: '', selected: null, attempts: 0 };
  }

  function startSession(skillId, isReview) {
    var sid = skillId || pickSkill(isReview);
    if (!sid) { setMsg(isReview ? '现在还没有到期的复习，先去练一个新技能吧。' : '这个单元的技能都站稳了，等复习日期到了再来。'); return; }
    var pool = skillPool(sid).slice();
    var recent = state.responses.slice(-12).map(function (r) { return r.itemId; });
    var ordered = pool.filter(function (i) { return recent.indexOf(i.id) < 0; })
      .concat(pool.filter(function (i) { return recent.indexOf(i.id) >= 0; }));
    var pick;
    if (isReview) {
      ordered.sort(function (a, b) { return (b.transfer ? 1 : 0) - (a.transfer ? 1 : 0) || b.level - a.level; });
      pick = ordered.slice(0, 3);
      /* 复习一定要有一道跨情境迁移题：换个技能、换个题型再验一次 */
      var transferPool = scopedItems(D.ITEMS.filter(function (i) { return i.transfer && i.skill !== sid; }));
      if (!transferPool.length) transferPool = scopedItems(D.ITEMS.filter(function (i) { return i.transfer; }));
      if (transferPool.length) {
        var extra = transferPool[(state.sessions.length + state.demoDay) % transferPool.length];
        if (!pick.some(function (i) { return i.id === extra.id; })) pick.push(extra);
      }
    } else {
      var target = D.skillById(sid).level;
      ordered.sort(function (a, b) { return Math.abs(a.level - target) - Math.abs(b.level - target) || a.level - b.level; });
      pick = ordered.slice(0, D.UNIT.sessionSize);
    }
    if (!pick.length) { setMsg('这个技能暂时没有可练的题目。'); return; }
    state.active = {
      skillId: sid, isReview: !!isReview, queue: pick.map(function (i) { return i.id; }),
      idx: 0, current: makeCurrent(pick[0].id, 0), log: [], feedback: null, autoHintNext: 0
    };
    state.view = 'practice';
    save(); render();
  }

  function updateBKT(sk, ok, hints) {
    var G = 0.18, T = ok ? 0.28 : 0.10, S = hints > 0 ? 0.22 : 0.08;
    var p = sk.p;
    if (ok) p = (p * (1 - S)) / (p * (1 - S) + (1 - p) * G);
    else p = (p * S) / (p * S + (1 - p) * (1 - G));
    sk.p = Math.min(0.995, Math.max(0.01, p + (1 - p) * T));
    sk.streak = (ok && hints === 0) ? sk.streak + 1 : 0;
  }

  function inferTag(item) {
    /* 每题已带精确错因标签；旧数据没有时用技能默认兜底，保证 8 类错因都能被正确归类 */
    return item.tag || (D.inferItemTag && D.inferItemTag(item)) || 'spell.substitution';
  }

  function remediate(item, hints) {
    var ses = state.active;
    ses.autoHintNext = Math.min(3, hints + 1);
    if (ses.queue.length >= 8) return;
    var pool = skillPool(item.skill).filter(function (i) { return i.level < item.level && i.id !== item.id; });
    if (!pool.length) {
      var pre = D.skillById(item.skill).prereq || [];
      for (var k = 0; k < pre.length && !pool.length; k++) {
        pool = skillPool(pre[k]).filter(function (i) { return i.level <= 2; });
      }
    }
    if (!pool.length) pool = skillPool(item.skill).filter(function (i) { return i.id !== item.id; });
    if (!pool.length) return;
    var pick = pool[(state.responses.length + ses.log.length) % pool.length];
    ses.queue.splice(ses.idx + 1, 0, pick.id);
  }

  /* 答错反馈：说清错在哪、正确写法是什么，避免无关的空话 */
  var WRONG_FEEDBACK = {
    'spell.omission': '漏了字母，正确写法是「{a}」。',
    'spell.substitution': '拼错了，正确写法是「{a}」。',
    'syntax.article': '这里要加冠词，正确写法是「{a}」。',
    'syntax.preposition': '这里要用介词，正确写法是「{a}」。',
    'syntax.contraction': '缩写要加撇号，正确写法是「{a}」。',
    'qa.mismatch': '和题目对不上，正确写法是「{a}」。',
    'mechanics.capital': '句首字母要大写，正确写法是「{a}」。',
    'mechanics.spacing': '词与词之间要留空格，正确写法是「{a}」。'
  };
  /* 按实际输入差异挑错因，不盲信题目标签：
     例如空格专项题若写成 it is（答案 Is it），问题是大小写和词序，不是漏空格 */
  function wrongReason(item, val) {
    var a = String(item.answer || ''), v = String(val || '');
    var tag = inferTag(item);
    var noSpace = function (s) { return s.replace(/\s+/g, '').toLowerCase(); };
    if (tag === 'mechanics.spacing') {
      if (noSpace(a) !== noSpace(v)) return '词序写反了，正确写法是「{a}」。';
      return WRONG_FEEDBACK[tag];
    }
    return WRONG_FEEDBACK[tag] || '再看一下题目，正确写法是「{a}」。';
  }
  function buildFeedback(ok, hints, item, masteredNow, val, autoHints) {
    var f;
    if (ok && hints === 0) {
      f = { lead: '做对了！', text: '没用提示就写对了「' + item.answer + '」。' };
    } else if (ok) {
      var auto = Math.min(hints, autoHints || 0);
      var manual = hints - auto;
      if (manual === 0) {
        f = { lead: '做对了！', text: '这题自动给了 ' + auto + ' 级提示，下一题试试不用提示。' };
      } else if (auto === 0) {
        f = { lead: '做对了！', text: '用了 ' + manual + ' 级提示，下次试试少用一级。' };
      } else {
        f = { lead: '做对了！', text: '自己点了 ' + manual + ' 级提示（系统另给了 ' + auto + ' 级），下次试试少用一级。' };
      }
    } else {
      f = { lead: '这题错了，看清楚：', text: wrongReason(item, val).replace('{a}', item.answer) };
    }
    if (masteredNow) f.text += ' 这个技能已掌握，今天到这。';
    return f;
  }

  function submitAnswer() {
    var ses = state.active;
    if (!ses || ses.feedback) return;
    var cur = ses.current;
    var item = D.itemById(cur.itemId);
    var val = item.type === 'choice' ? (cur.selected || '') : (cur.typed || '');
    if (!String(val).trim()) {
      setMsg(item.type === 'choice' ? '还没选答案：先点一个选项，再提交。' : '还没写答案：先写一写，或点「提示」。', true);
      playTone(false, true); // 单音提醒，不和答对/答错的判定音混淆
      return;
    }

    var cmp = needsCase(item) ? normCase : norm;
    var ok = cmp(val) === cmp(item.answer) ||
      (item.acceptable || []).some(function (a) { return cmp(a) === cmp(val); });
    playTone(ok);
    var hints = cur.revealed;
    var sk = state.skills[item.skill];
    updateBKT(sk, ok, hints);

    var response = {
      day: state.demoDay, itemId: item.id, skillId: item.skill, level: item.level,
      transfer: item.transfer, correct: ok, hintsUsed: hints,
      tag: ok ? null : inferTag(item), answer: String(val)
    };
    state.responses.push(response);
    ses.log.push(response);

    var masteredNow = false;
    if (!sk.mastered && sk.p >= D.UNIT.masteryP && sk.streak >= D.UNIT.masteryStreak) {
      sk.mastered = true;
      sk.reviewStage = 0;
      sk.dueDay = state.demoDay + INTERVALS[0];
      masteredNow = true;
    }

    /* 只有大小写写错（其余都对）时，给精确提示，别让孩子以为是词写错了 */
    var caseOnlyMiss = !ok && needsCase(item) && norm(val) === norm(item.answer) &&
      normCase(val) !== normCase(item.answer);
    if (!ok && !caseOnlyMiss) remediate(item, hints);
    var f = caseOnlyMiss
      ? { lead: '词写对了，差一点。', text: (/^[A-Z]/.test(item.answer)
          ? '句首第一个字母要大写，写成「' + item.answer + '」就对了。'
          : '这里字母要小写，写成「' + item.answer + '」就对了。') }
      : buildFeedback(ok, hints, item, masteredNow, val, cur.autoRevealed || 0);
    ses.feedback = { ok: ok, lead: f.lead, text: f.text };
    save(); render();
  }

  function revealHint() {
    var ses = state.active;
    if (!ses || ses.feedback) return;
    var cur = ses.current;
    if (cur.revealed >= 5) { setMsg('提示已经全部给出来了，照着它写一遍就好。'); return; }
    cur.revealed += 1;
    save(); render();
  }

  function nextItem() {
    var ses = state.active;
    if (!ses) return;
    ses.feedback = null;
    ses.idx += 1;
    var answered = ses.log.length;
    var cap = ses.isReview ? Math.max(5, ses.queue.length) : D.UNIT.sessionSize + 3;
    var sk = state.skills[ses.skillId];
    if (ses.idx >= ses.queue.length || answered >= cap || (!ses.isReview && sk.mastered && answered >= 2)) {
      finishSession(); return;
    }
    var auto = ses.autoHintNext || 0;
    ses.autoHintNext = 0;
    ses.current = makeCurrent(ses.queue[ses.idx], auto);
    save(); render();
  }

  function finishSession() {
    var ses = state.active;
    var hints = ses.log.reduce(function (a, r) { return a + r.hintsUsed; }, 0);
    state.sessions.push({
      day: state.demoDay, skillId: ses.skillId, isReview: ses.isReview,
      count: ses.log.length, correct: ses.log.filter(function (r) { return r.correct; }).length,
      avgHints: ses.log.length ? hints / ses.log.length : 0
    });
    var sk = state.skills[ses.skillId];
    sk.sessions = (sk.sessions || 0) + 1;
    if (ses.isReview) {
      var clean = ses.log.length > 0 && ses.log.every(function (r) { return r.correct && r.hintsUsed === 0; });
      if (clean) {
        sk.reviewStage = (sk.reviewStage || 0) + 1;
        sk.dueDay = sk.reviewStage < INTERVALS.length ? state.demoDay + INTERVALS[sk.reviewStage] : null;
      } else {
        sk.reviewStage = 0;
        sk.dueDay = state.demoDay + 1;
      }
    }
    state.active = null;
    state.view = 'home';
    save(); render();
  }

  /* ---------- 周报指标 ---------- */

  function metrics() {
    var rs = state.responses;
    var total = rs.length;
    var noHintOk = rs.filter(function (r) { return r.correct && r.hintsUsed === 0; }).length;
    var avgHints = total ? rs.reduce(function (a, r) { return a + r.hintsUsed; }, 0) / total : 0;
    var last5 = rs.slice(-5);
    var prev = rs.slice(0, -5);
    function avg(list) { return list.length ? list.reduce(function (a, r) { return a + r.hintsUsed; }, 0) / list.length : 0; }
    var trs = rs.filter(function (r) { return r.transfer; });
    var practiced = uniq(rs.map(function (r) { return r.skillId; }));
    var relapsed = practiced.filter(function (s) {
      return rs.some(function (r) { return r.skillId === s && !r.correct; });
    });
    var masteredCount = D.SKILLS.filter(function (s) { return state.skills[s.id].mastered; }).length;
    return {
      total: total,
      noHintRate: total ? noHintOk / total : 0,
      avgHints: avgHints,
      hintTrend: prev.length ? avg(prev) - avg(last5) : 0,
      transferRate: trs.length ? trs.filter(function (r) { return r.correct; }).length / trs.length : null,
      transferCount: trs.length,
      recurrence: practiced.length ? relapsed.length / practiced.length : 0,
      relapsed: relapsed.length, practiced: practiced.length,
      mastered: masteredCount
    };
  }

  function tagDistribution() {
    var c = {};
    state.mistakes.forEach(function (m) { c[m.tag] = (c[m.tag] || 0) + 1; });
    return Object.keys(c).map(function (id) {
      var t = D.tagById(id);
      return { id: id, name: t ? t.name : id, count: c[id] };
    }).sort(function (a, b) { return b.count - a.count; });
  }

  function advice() {
    var c = seedCounts();
    var target = pendingSkills()[0];
    if (!target) return '这个单元的技能都站稳了。复习时只做 3 道迁移题就好，不用加量。';
    var map = {
      S1: '把文具摆在桌上玩「我说你拼」：只拼 pencil / ruler / pencil case，写完一起数字母，一次三个就够。',
      S2: '这周只练三个小词：Look at / What\'s / Let\'s。用家里的东西各说一句话，不要求写多。',
      S3: '把东西藏进书包玩猜一猜，家长只问 Is it a ...?，别急着纠正，等孩子自己补上 a。',
      S4: '猜对猜错都要说完整：Yes, it is. / No, it isn\'t. 先看图，再开口。',
      S5: '每次写完只检查三件事：大写、空格、句号。一次只看一件。'
    };
    /* 错因专项全掌握后，待练目标会变成教材单元技能（W / U1-U6），
       map 里没有这些 id，直接取会拼出「undefined」。给单元技能单独的建议。 */
    var text = map[target.id];
    if (!text) {
      var unitName = D.UNIT_NAMES[target.id];
      text = unitName ? ('把「' + unitName + '」里的单词读一遍，一天认三个就够。')
        : '把这个技能的例题读一遍，一天练三道就够。';
    }
    return text + '（当前该技能有 ' + (c[target.id] || 0) + ' 条错题。）';
  }

  /* ---------- 视图 ---------- */

  function visualHTML(name) {
    if (!name || !D.VISUALS[name]) return '';
    return '<div class="visual">' + D.VISUALS[name] +
      '<span class="cap">' + esc(D.VISUAL_LABELS[name] || '') + '</span></div>';
  }

  /* 自选单元时，错因专项的名称和示例词要跟着所选单元变：
     不能显示「文具名词拼写 pencil / ruler」却实际出 sweet / home 的题。 */
  var CUSTOM_SKILL_NAME = { S1: '拼写专项', S2: '搭配专项', S3: '疑问句专项', S4: '问答专项', S5: '书写规范' };
  function skillName(s) {
    return (scopeIsCustom() && CUSTOM_SKILL_NAME[s.id]) ? CUSTOM_SKILL_NAME[s.id] : s.name;
  }
  function skillDesc(s) {
    if (!scopeIsCustom() || !/^S[1-5]$/.test(s.id)) return s.desc;
    var pool = skillPool(s.id);
    var seen = {}, words = [];
    pool.forEach(function (it) {
      var a = String(it.answer || '').trim();
      var key = a.toLowerCase();
      if (a && !seen[key] && words.length < 6) { seen[key] = true; words.push(a); }
    });
    if (!words.length) return s.desc + ' · 按所选单元出题';
    if (s.id === 'S3' || s.id === 'S4' || s.id === 'S5') {
      return s.desc + ' · 例：' + words.slice(0, 3).join('/');
    }
    return words.join(' / ') + ' · 按所选单元出题';
  }

  function skillRow(s, count, showStart) {
    var k = state.skills[s.id];
    var bar = '<div class="track"><div class="fill ' + (k.mastered ? '' : 'blue') + '" style="width:' + pct(k.p) + '"></div></div>';
    return '<div class="skill-row"><div class="skill-name"><b>' + esc(skillName(s)) +
      (k.mastered ? ' <span class="pill ok">已站稳</span>' : '') + '</b><span>' + esc(skillDesc(s)) +
      (count ? ' · 错题 ' + count + ' 条' : '') + '</span>' + bar + '</div>' +
      (showStart ? '<button class="btn" data-action="start" data-skill="' + s.id + '">练一练</button>' : '') +
      '</div>';
  }

  function viewHome() {
    var counts = seedCounts();
    var pending = pendingSkills();
    var due = dueSkills();
    var mastered = D.SKILLS.filter(function (s) { return state.skills[s.id].mastered; });
    var html = '';

    html += '<div class="card tint"><h2>' + esc(D.UNIT.title) + '</h2>' +
      '<p class="small">' + esc(D.UNIT.subtitle) + '</p></div>';

    /* 出题单元范围开关：关=全册，开=自选单元；练习与练习纸都按此筛题 */
    var sc = state.unitScope || { mode: 'all', units: D.ALL_UNITS.slice() };
    var inScope = scopeUnits();
    html += '<div class="card"><div class="range-head"><h3>出题单元范围</h3>' +
      '<button class="switch' + (sc.mode === 'custom' ? ' on' : '') + '" data-action="toggle-range" ' +
      'aria-pressed="' + (sc.mode === 'custom' ? 'true' : 'false') + '">' +
      '<span class="knob"></span><span>' + (sc.mode === 'custom' ? '自选单元' : '全部单元') + '</span></button></div>' +
      (sc.mode === 'custom'
        ? '<div class="unit-chips">' + D.ALL_UNITS.map(function (u) {
            var on = inScope.indexOf(u) >= 0;
            return '<button class="unit-chip' + (on ? ' on' : '') + '" data-action="toggle-unit" ' +
              'data-unit="' + esc(u) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
              esc(D.UNIT_NAMES[u] || u) + '</button>';
          }).join('') + '</div>'
        : '<p class="tiny muted">练习与练习纸按全册 7 个单元出题。</p>') +
      '</div>';

    html += '<div class="card"><h2>今天只走一小步</h2>' +
      '<p class="muted">一次 ' + D.UNIT.sessionSize + ' 题，约 8 分钟，做对就收。</p>' +
      '<div class="btn-row">' +
      '<button class="btn btn-primary" data-action="start">开始今日练习</button>' +
      '<button class="btn" data-action="start-review"' + (due.length ? '' : ' disabled') + '>复习到期' +
      (due.length ? ' · ' + due.length + ' 个技能' : ' · 暂无') + '</button>' +
      '</div><p class="form-msg" id="msg"></p></div>';

    html += '<div class="card"><h3>需要练的技能（按错题条数排序）</h3>';
    if (pending.length) {
      html += pending.slice(0, 3).map(function (s) { return skillRow(s, counts[s.id], true); }).join('');
    } else {
      html += '<p class="muted">暂无待练技能，等复习日到或到「录入错题」添加。</p>';
    }
    html += '</div>';

    html += '<div class="card"><h3>已经站稳的技能</h3>';
    if (mastered.length) {
      html += mastered.map(function (s) {
        var k = state.skills[s.id];
        var when = k.dueDay === null ? '已完成四轮复习' : ('第 ' + k.dueDay + ' 天复习');
        return '<div class="skill-row"><div class="skill-name"><b>' + esc(skillName(s)) +
          ' <span class="pill ok">已站稳</span></b><span>' + esc(when) + ' · 掌握度 ' + pct(k.p) + '</span></div>' +
          (k.dueDay !== null && k.dueDay <= state.demoDay ? '<button class="btn" data-action="start-review" data-skill="' + s.id + '">现在复习</button>' : '') +
          '</div>';
      }).join('');
    } else {
      html += '<p class="muted">还没有。连续两次无提示做对即可移到这里。</p>';
    }
    html += '</div>';
    return html;
  }

  function viewPractice() {
    var ses = state.active;
    var item = D.itemById(ses.current.itemId);
    var cur = ses.current;
    var skill = D.skillById(ses.skillId);
    var step = Math.min(ses.idx + 1, ses.queue.length);
    var progress = Math.round(((ses.idx + 1) / Math.max(ses.queue.length, 1)) * 100);
    var html = '';

    html += '<div class="session-head">' +
      '<button class="btn btn-quiet" data-action="practice-back">← 返回首页</button>' +
      '<span class="pill info">' + esc(skillName(skill)) + '</span>' +
      '<span class="step">第 ' + step + ' / ' + ses.queue.length + ' 题' +
      (ses.isReview ? ' · 复习' : '') + '</span>' +
      (item.transfer ? '<span class="pill">迁移题</span>' : '') +
      '<div class="track"><div class="fill" style="width:' + progress + '%"></div></div>' +
      '<button class="btn btn-quiet sheet-btn" data-action="open-sheet">生成练习纸</button></div>';

    html += '<div class="card"><div class="question">' + visualHTML(item.visual) +
      '<p class="prompt"><span class="en">' + esc(item.prompt) + '</span></p>';

    if (item.type === 'choice') {
      html += '<div class="choices">' + item.choices.map(function (c) {
        var chosen = cur.selected === c;
        return '<button class="choice' + (chosen ? ' selected' : '') +
          '" data-action="choice" data-value="' + esc(c) + '" aria-pressed="' + (chosen ? 'true' : 'false') + '">' +
          (chosen ? '✓ ' : '') + esc(c) + '</button>';
      }).join('') + '</div>';
    } else {
      html += '<div class="lined"><input id="answerInput" type="text" autocomplete="off" spellcheck="false" ' +
        'placeholder="在这里写一写" value="' + esc(cur.typed) + '"' + (ses.feedback ? ' disabled' : '') + '></div>';
    }

    var hints = '';
    for (var i = 0; i < cur.revealed; i++) {
      hints += '<div class="hint-item"><span class="num">' + (i + 1) + '</span><span>' + esc(item.hints[i]) + '</span></div>';
    }
    html += '<div class="hints">' +
      (cur.revealed < 5 && !ses.feedback ? '<button class="btn btn-quiet" data-action="hint">提示' +
        (cur.revealed ? '（' + cur.revealed + '/5）' : '') + '</button>' : '') + hints + '</div>';
    html += '</div>';

    if (ses.feedback) {
      html += '<div class="feedback' + (ses.feedback.ok ? '' : ' retry') + '">' +
        '<span class="lead">' + esc(ses.feedback.lead) + '</span>' + esc(ses.feedback.text) + '</div>' +
        '<div class="submit-row"><button class="btn btn-primary" data-action="next">下一题</button>' +
        '<button class="btn" data-action="quit">退出练习</button></div>';
    } else {
      html += '<div class="submit-row"><button class="btn btn-primary" data-action="submit">提交答案</button>' +
        '<button class="btn" data-action="quit">退出练习</button></div>';
    }
    html += '<p class="form-msg" id="msg"></p></div>';
    return html;
  }

  function viewCapture() {
    var tags = D.ERROR_TAGS.map(function (t) {
      return '<option value="' + t.id + '">' + esc(t.name) + '</option>';
    }).join('');
    var skills = D.SKILLS.map(function (s) {
      return '<option value="' + s.id + '">' + esc(s.name) + '</option>';
    }).join('');

    var html = '<div class="card"><h2>录入一条错题</h2>' +
      '<p class="small muted">选好错因标签，自动匹配技能节点。</p>' +
      '<div class="grid-2">' +
      '<div class="field"><label>题目</label><input type="text" id="fPrompt" placeholder="例如：Is it ______ pencil?"></div>' +
      '<div class="field"><label>页码 / 位置</label><input type="text" id="fPage" placeholder="例如：第2页 3(2)"></div>' +
      '<div class="field"><label>孩子写的答案</label><input type="text" id="fChild" placeholder="例如：pen"></div>' +
      '<div class="field"><label>正确答案</label><input type="text" id="fCorrect" placeholder="例如：a pen"></div>' +
      '<div class="field"><label>错因标签</label><select id="fTag">' + tags + '</select></div>' +
      '<div class="field"><label>技能节点</label><select id="fSkill">' + skills + '</select></div>' +
      '</div>' +
      '<div class="btn-row"><button class="btn btn-primary" data-action="add-mistake">加入错题库</button></div>' +
      '<p class="form-msg" id="msg"></p></div>';

    html += '<div class="card"><h3>已录入 ' + state.mistakes.length + ' 条</h3>';
    html += state.mistakes.map(function (m) {
      var t = D.tagById(m.tag);
      return '<div class="mistake-item">' +
        (m.photo ? '<img src="' + m.photo + '" alt="作业照片">' : '') +
        '<div class="body"><b>' + esc(m.prompt) + '</b>' +
        '<div class="line">' + esc(m.page || '未标页码') + ' · 写成「' + esc(m.child) + '」，应为「' + esc(m.correct) + '」' +
        (m.mark ? ' · 红笔：' + esc(m.mark) : '') + '</div>' +
        '<div class="line"><span class="pill">' + esc(t ? t.name : m.tag) + '</span> ' +
        '<span class="tiny muted">' + esc(D.skillById(m.skill) ? D.skillById(m.skill).name : m.skill) + '</span>' +
        (m.needConfirm ? ' <span class="tiny ocr-warn">待确认</span>' : '') +
        (m.source === 'ocr' ? ' <span class="tiny muted">识别入库</span>' : '') + '</div></div>' +
        '<button class="btn btn-quiet btn-danger" data-action="delete-mistake" data-id="' + esc(m.id) + '">移除</button></div>';
    }).join('');
    html += '</div>';
    return html;
  }

  function viewOCR() {
    return '<div class="card"><h2>拍照识别</h2>' +
      '<p class="small muted">识别只给候选：<b>红色长勾一律不收</b>，红叉/红圈才进核对，勾选确认后入库。</p>' +
      '</div><div id="ocrHost"></div>';
  }

  function barRow(name, count, max) {
    var w = max ? Math.round((count / max) * 100) : 0;
    return '<div class="bar-row"><span class="name">' + esc(name) + '</span>' +
      '<span class="track"><span class="fill amber" style="display:block;width:' + w + '%"></span></span>' +
      '<span class="num">' + count + '</span></div>';
  }

  function viewReport() {
    var m = metrics();
    var dist = tagDistribution();
    var maxTag = dist.length ? dist[0].count : 1;
    var trendText = m.total < 5 ? '样本还少，再练几次才看得出趋势' :
      (m.hintTrend > 0.05 ? '最近 5 次提示依赖在下降' : (m.hintTrend < -0.05 ? '最近 5 次提示依赖上升' : '提示依赖基本持平'));

    var html = '<div class="card"><h2>家长周报</h2>' +
      '<p class="small muted">不看分数排名，只看四项：同类错复发、无提示做对、提示减少、换情境会做。</p></div>';

    html += '<div class="grid-4">' +
      '<div class="metric"><div class="label">同类错误二次发生率</div><div class="value">' + pct(m.recurrence) + '</div>' +
      '<div class="note">已练 ' + m.practiced + ' 个技能中，' + m.relapsed + ' 个再出现同类错</div></div>' +
      '<div class="metric"><div class="label">无提示正确率</div><div class="value">' + pct(m.noHintRate) + '</div>' +
      '<div class="note">共 ' + m.total + ' 次作答</div></div>' +
      '<div class="metric"><div class="label">平均提示级数</div><div class="value">' + m.avgHints.toFixed(1) + '</div>' +
      '<div class="note">' + esc(trendText) + '</div></div>' +
      '<div class="metric"><div class="label">迁移题正确率</div><div class="value">' +
      (m.transferRate === null ? '—' : pct(m.transferRate)) + '</div>' +
      '<div class="note">' + (m.transferCount ? '已做 ' + m.transferCount + ' 道对话题' : '还没做到对话题') + '</div></div>' +
      '</div>';

    html += '<div class="card"><h3>技能掌握度</h3>' +
      D.SKILLS.map(function (s) {
        var k = state.skills[s.id];
        return '<div class="bar-row"><span class="name">' + esc(s.name) + (k.mastered ? ' ✓' : '') + '</span>' +
          '<span class="track"><span class="fill" style="display:block;width:' + pct(k.p) + '"></span></span>' +
          '<span class="num">' + pct(k.p) + '</span></div>';
      }).join('') +
      '<p class="tiny muted" style="margin-top:12px">掌握：连续 2 次无提示做对且掌握度 ≥ 85%。已撤架 ' + m.mastered + ' / ' + D.SKILLS.length + '。</p></div>';

    html += '<div class="card"><h3>错因分布（来自采集的错题）</h3>' +
      (dist.length ? dist.map(function (d) { return barRow(d.name, d.count, maxTag); }).join('') : '<p class="muted">还没有错题。</p>') +
      '</div>';

    html += '<div class="advice"><b style="font-weight:500">这周只做一件事：</b>' + esc(advice()) + '</div>';

    html += '<div class="card soft" style="margin-top:16px"><h3>演示工具（跑通闭环用）</h3>' +
      '<p class="small muted">演示第 ' + state.demoDay + ' 天。「跳到明天」可验证 1 / 3 / 7 / 14 天复习排程。</p>' +
      '<div class="btn-row"><button class="btn" data-action="advance-day">跳到明天</button>' +
      '<button class="btn" data-action="reset">重置全部演示数据</button></div>' +
      '<p class="form-msg" id="msg"></p></div>';
    return html;
  }

  function viewSheet() {
    var d = sheetData || { date: todayStr(), rows: SH.dueRows(state), scope: '今日综合' };
    var code = SH.packSheet(d.rows, d.date, d.scope);
    /* 分享链接必须保留原地址上的查询参数（尤其正式域名的 sharecode），
       否则家人打开会因缺访问凭证而进不去；只把旧的 sheet 参数替换掉。 */
    var share = '';
    if (window.location && window.location.href) {
      var href = window.location.href;
      var q = href.indexOf('?');
      var base = q >= 0 ? href.slice(0, q) : href;
      var query = q >= 0 ? href.slice(q + 1) : '';
      var kept = query.split('&').filter(function (p) { return p && p.indexOf('sheet=') !== 0; });
      kept.push('sheet=' + encodeURIComponent(code));
      share = base + '?' + kept.join('&');
    }
    var bar = '<div class="sheetbar noprint">' +
      '<div><div class="sb-title">四线三格练习纸</div><div class="sb-tip">可直接打印 A4，或复制链接发给家人</div></div>' +
      '<div class="sb-acts">' +
      '<button class="btn btn-primary" data-action="sheet-refresh">换一批</button>' +
      '<button class="btn" data-action="sheet-print">打印 / 保存 PDF</button>' +
      '<button class="btn" data-action="sheet-share">复制链接</button>' +
      '<button class="btn" data-action="sheet-back">返回应用</button>' +
      '</div></div>';
    var paper = SH.paperHTML(d.rows, d.date, d.scope) +
      '<div class="sheetmodal" id="sheetModal"><div class="sm-box">' +
      '<div class="sm-title">分享链接</div>' +
      '<textarea id="shareText" rows="4" readonly>' + esc(share) + '</textarea>' +
      '<button class="btn btn-primary" data-action="sheet-copy" style="width:100%;margin-top:12px">复制链接</button>' +
      '<button class="btn" data-action="sheet-modal-close" style="width:100%;margin-top:8px">关闭</button>' +
      '</div></div><div id="sheettoast"></div>';
    document.body.classList.add('sheetmode');
    return bar + '<div id="sheet">' + paper + '</div>';
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function openSheet() {
    /* 从哪个专项练一练进来，就生成哪个专项的练习纸 */
    var skillId = (state.view === 'practice' && state.active) ? state.active.skillId : null;
    var skill = skillId ? D.skillById(skillId) : null;
    var rows = SH.dueRows(state, skillId);
    if (!rows.length) { setMsg('这个专项暂时没有可生成的练习题。'); return; }
    sheetSkillId = skillId;
    sheetData = { date: todayStr(), rows: rows, scope: skill ? skill.name : '今日综合' };
    sheetBackView = (state.view === 'practice' && state.active) ? 'practice' : 'home';
    state.view = 'sheet'; save(); render();
  }

  function refreshSheet() {
    /* 点「换一批」只换题目、不换专项：沿用当前纸的专项与技能，递增批次重新抽题 */
    var scope = sheetData ? sheetData.scope : '今日综合';
    var skillId = sheetSkillId;
    if (!skillId && scope && scope !== '今日综合') {
      var found = (D.SKILLS || []).filter(function (s) { return s.name === scope; })[0];
      if (found) skillId = found.id;
    }
    state.paperBatch = (state.paperBatch || 0) + 1;
    var rows = SH.dueRows(state, skillId);
    if (!rows.length) { state.paperBatch -= 1; setMsg('这个专项暂时没有可换的练习题。'); return; }
    sheetSkillId = skillId;
    sheetData = { date: todayStr(), rows: rows, scope: scope };
    save(); render();
  }

  function viewData() {
    var dup = IO.dedupeMistakes(state.mistakes);
    var html = '<div class="card"><h2>数据备份与迁移</h2>' +
      '<p class="small muted">数据只存本机。换设备前先导出；导入按「位置 + 错拼 + 正确形式」合并，不覆盖掌握进度。</p>' +
      '<div class="btn-row">' +
      '<button class="btn btn-primary" data-action="export-data">导出备份 JSON</button>' +
      '<label class="file-btn">选择备份文件<input type="file" id="importFile" accept=".json,application/json"></label>' +
      '<button class="btn" data-action="import-data"' + (pendingImport ? '' : ' disabled') + '>确认导入并合并</button>' +
      '</div>' +
      '<p class="small muted" id="importInfo">' +
      (pendingImport ? '已就绪：' + esc(pendingImport.meta.app || '备份文件') + '，' + pendingImport.data.mistakes.length + ' 条错题，点「确认导入并合并」生效。' :
        '当前 ' + state.mistakes.length + ' 条错题、' + state.responses.length + ' 次作答。') + '</p>' +
      '<p class="form-msg" id="msg"></p></div>';

    html += '<div class="card"><h3>重复错题检查</h3>' +
      '<p class="small muted">' + (dup.groups ?
        ('发现 ' + dup.groups + ' 组重复（' + dup.removed + ' 条多余）。合并保留最完整一条，进度不变。') :
        '没有重复记录。') + '</p>' +
      '<div class="btn-row"><button class="btn" data-action="dedupe-data"' + (dup.groups ? '' : ' disabled') + '>合并重复错题</button></div></div>';

    html += '<div class="card"><h3>添加到手机主屏</h3>' +
      '<p class="small muted">手机浏览器打开后：Safari「分享 → 添加到主屏幕」，Chrome「菜单 → 添加到主屏幕」。</p></div>';

    var sync = window.MVP_SYNC ? window.MVP_SYNC.status() : { on: false, text: '云同步模块未加载，当前为离线模式。' };
    html += '<div class="card soft"><h3>云同步</h3>' +
      '<p class="small muted" id="syncInfo">' + esc(sync.text) + '</p>' +
      '<div class="btn-row">' +
      '<button class="btn" data-action="sync-status">刷新状态</button>' +
      '<button class="btn" data-action="sync-push"' + (sync.on ? '' : ' disabled') + '>立即同步</button>' +
      '</div>' +
      '<p class="tiny muted" style="margin-top:8px">控制台执行 MVP_SYNC.configure({ endpoint, token }) 启用；未配置不发网络请求。</p></div>';
    return html;
  }

  function render() {
    document.getElementById('unitLine').textContent = D.UNIT.title + ' · ' + D.UNIT.subtitle;
    document.getElementById('demoBadge').textContent = state.demoDay > 0 ? ('演示第 ' + state.demoDay + ' 天') : '演示：今天';
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (b) {
      var v = b.getAttribute('data-view');
      b.classList.toggle('active', v === state.view || (state.view === 'practice' && v === 'home'));
    });
    var main = document.getElementById('main');
    if (state.view === 'sheet') {
      main.innerHTML = '';
      var host = document.getElementById('paperHost');
      if (host) host.innerHTML = viewSheet();
      document.body.classList.add('sheetmode');
      return;
    }
    var paper = document.getElementById('paperHost');
    if (paper) paper.innerHTML = '';
    if (document.body && document.body.classList) document.body.classList.remove('sheetmode');
    if (state.view === 'practice' && state.active) main.innerHTML = viewPractice();
    else if (state.view === 'capture') main.innerHTML = viewCapture();
    else if (state.view === 'ocr') main.innerHTML = viewOCR();
    else if (state.view === 'report') main.innerHTML = viewReport();
    else if (state.view === 'data') main.innerHTML = viewData();
    else {
      state.view = 'home';
      /* 构建期已用同一个 render() 预渲染首页：首次接管时直接复用，
         避免首帧刚绘制就整块重建 <main> 造成二次布局/闪烁。 */
      if (main.getAttribute && main.getAttribute('data-prerender') === '1') {
        if (main.removeAttribute) main.removeAttribute('data-prerender');
      } else {
        main.innerHTML = viewHome();
      }
    }
    if (state.view === 'ocr' && window.MVP_OCR) {
      window.MVP_OCR.mount(document.getElementById('ocrHost'));
    }
    if (state.view === 'practice' && state.active && !state.active.feedback) {
      var input = document.getElementById('answerInput');
      if (input) input.focus();
    }
  }

  /* ---------- 交互 ---------- */

  function addMistake() {
    var prompt = document.getElementById('fPrompt').value.trim();
    var correct = document.getElementById('fCorrect').value.trim();
    var child = document.getElementById('fChild').value.trim();
    var page = document.getElementById('fPage').value.trim();
    var tag = document.getElementById('fTag').value;
    var skill = document.getElementById('fSkill').value;
    if (!prompt || !correct) { setMsg('至少填一下题目和正确答案。'); return; }
    state.mistakes.push({
      id: 'U' + Date.now(), page: page, prompt: prompt, visual: '',
      child: child || '（未填）', correct: correct, tag: tag, skill: skill,
      source: 'user'
    });
    save(); render();
    setMsg('已加入错题库，今日练习会优先照顾这个技能。');
  }

  function exportData() {
    var text = IO.exportJSON(state);
    window.MVP_IO.lastExport = text;
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'cuotibeng-u1-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      if (document.body) document.body.appendChild(a);
      if (a.click) a.click();
      if (document.body && a.remove) a.remove();
      setTimeout(function () { if (URL.revokeObjectURL) URL.revokeObjectURL(url); }, 1000);
      setMsg('备份已导出。请在下载目录保存好这个 JSON 文件。');
    } catch (e) {
      setMsg('当前环境不支持自动下载，备份内容已生成，可在控制台用 MVP_IO.lastExport 取用。');
    }
  }

  function importData() {
    if (!pendingImport) { setMsg('请先选择备份文件。'); return; }
    var merged = IO.merge(state, pendingImport.data);
    var d = merged.dedupe || { groups: 0, removed: 0 };
    var keepView = state.view;
    state = merged;
    state.view = keepView;
    pendingImport = null;
    save(); render();
    setMsg('导入完成：合并 ' + state.mistakes.length + ' 条错题，自动合并重复 ' + d.removed + ' 条，掌握进度已保留较高值。');
  }

  function sheetToast(msg) {
    var t = document.getElementById('sheettoast');
    if (!t) return;
    t.textContent = msg;
    if (t.classList) t.classList.add('show');
    setTimeout(function () { if (t.classList) t.classList.remove('show'); }, 1800);
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    var a = el.getAttribute('data-action');
    switch (a) {
      case 'nav':
        state.view = el.getAttribute('data-view'); save(); render(); break;
      case 'toggle-range':
        if (!state.unitScope) state.unitScope = { mode: 'all', units: D.ALL_UNITS.slice() };
        state.unitScope.mode = state.unitScope.mode === 'custom' ? 'all' : 'custom';
        if (!state.unitScope.units || !state.unitScope.units.length) state.unitScope.units = D.ALL_UNITS.slice();
        save(); render(); break;
      case 'toggle-unit':
        var su = el.getAttribute('data-unit');
        if (!state.unitScope) state.unitScope = { mode: 'all', units: D.ALL_UNITS.slice() };
        if (D.ALL_UNITS.indexOf(su) < 0) break;
        state.unitScope.mode = 'custom';
        var ul = state.unitScope.units.slice();
        var ui = ul.indexOf(su);
        if (ui >= 0) {
          if (ul.length === 1) { setMsg('至少保留一个单元。'); break; }
          ul.splice(ui, 1);
        } else ul.push(su);
        state.unitScope.units = ul;
        save(); render(); break;
      case 'start':
        startSession(el.getAttribute('data-skill'), false); break;
      case 'start-review':
        startSession(el.getAttribute('data-skill'), true); break;
      case 'hint': revealHint(); break;
      case 'choice':
        if (state.active && !state.active.feedback) {
          state.active.current.selected = el.getAttribute('data-value');
          save(); render();
        }
        break;
      case 'submit': submitAnswer(); break;
      case 'next': nextItem(); break;
      case 'quit':
      case 'practice-back':
        state.active = null;
        state.view = 'home';
        save(); render(); break;
      case 'add-mistake': addMistake(); break;
      case 'delete-mistake':
        state.mistakes = state.mistakes.filter(function (m) { return m.id !== el.getAttribute('data-id'); });
        save(); render(); break;
      case 'advance-day':
        state.demoDay += 1; save(); render();
        setMsg('已推进到第 ' + state.demoDay + ' 天，首页会出现到期复习。'); break;
      case 'reset':
        if (window.confirm('清空本机所有练习记录并恢复初始样例？')) {
          try { localStorage.removeItem(KEY); } catch (err) {}
          state = initState(); save(); render();
        }
        break;
      case 'export-data': exportData(); break;
      case 'import-data': importData(); break;
      case 'dedupe-data':
        var dd = IO.dedupeMistakes(state.mistakes);
        state.mistakes = dd.items; save(); render();
        setMsg('已合并 ' + dd.groups + ' 组重复错题，删除 ' + dd.removed + ' 条多余记录。');
        break;
      case 'open-sheet': openSheet(); break;
      case 'sheet-refresh': refreshSheet(); break;
      case 'sheet-print': if (window.print) window.print(); break;
      case 'sheet-share':
        var mdl = document.getElementById('sheetModal');
        if (mdl) mdl.classList.add('show');
        break;
      case 'sheet-copy':
        var ta = document.getElementById('shareText');
        if (ta && ta.value) {
          try { navigator.clipboard.writeText(ta.value); sheetToast('链接已复制'); }
          catch (e) { ta.select && ta.select(); sheetToast('请手动复制选中的链接'); }
        }
        break;
      case 'sheet-modal-close':
        var md = document.getElementById('sheetModal');
        if (md) md.classList.remove('show');
        break;
      case 'sheet-back':
        sheetData = null;
        state.view = (sheetBackView === 'practice' && state.active) ? 'practice' : 'home';
        save(); render(); break;
      case 'sync-status':
        render();
        setMsg(window.MVP_SYNC ? window.MVP_SYNC.status().text : '云同步模块未加载。');
        break;
      case 'sync-push':
        if (!window.MVP_SYNC || !window.MVP_SYNC.configured()) {
          setMsg('尚未配置云端端点，当前为离线模式。'); break;
        }
        window.MVP_SYNC.push(state).then(function () {
          setMsg('已上传当前快照。'); render();
        }).catch(function (err) {
          setMsg('同步失败：' + err.message + '。本地数据未受影响。'); render();
        });
        break;
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target.id === 'fTag') {
      var t = D.tagById(e.target.value);
      var sel = document.getElementById('fSkill');
      if (t && sel) sel.value = t.skill;
    }
    if (e.target.id === 'importFile') {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        var r = IO.parseImport(ev.target.result);
        pendingImport = r.ok ? r : null;
        render();
        setMsg(r.ok ? '备份校验通过，点「确认导入并合并」生效。' : ('导入失败：' + r.error));
      };
      reader.readAsText(file);
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'answerInput' && state.active) {
      state.active.current.typed = e.target.value;
      save();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.id === 'answerInput' && state.active && !state.active.feedback) {
      e.preventDefault(); submitAnswer();
    }
  });

  /* 识别结果入库：只接收核对页勾选过的候选，按「位置+错拼+正确形式」去重。 */
  if (window.MVP_OCR) {
    window.MVP_OCR.configure({
      onAdd: function (picks) {
        var added = 0;
        picks.forEach(function (p) {
          var key = (p.page || '') + '|' + D.normWord(p.child) + '|' + D.normWord(p.correct);
          var exists = state.mistakes.some(function (m) {
            return (m.page || '') + '|' + D.normWord(m.child) + '|' + D.normWord(m.correct) === key;
          });
          if (exists) return;
          state.mistakes.push({
            id: 'O' + Date.now() + '-' + added,
            page: p.page, prompt: p.prompt, visual: p.visual || '',
            child: p.child, correct: p.correct, tag: p.tag, skill: p.skill,
            confidence: p.confidence || 'medium', needConfirm: !!p.needConfirm,
            basis: p.basis || 'red-mark',
            mark: p.mark || '', note: p.note || '',
            source: 'ocr', photo: null
          });
          added++;
        });
        save(); render();
        setMsg('已从识别结果加入 ' + added + ' 条错题（重复项自动跳过）。');
      }
    });
  }

  render();
})();
