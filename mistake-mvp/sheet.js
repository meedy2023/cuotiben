/* 四线三格练习纸：按所练题型生成专项练习，并把数据打包进 URL 供家人直接打开 */
(function () {
  'use strict';

  var D = window.MVP_DATA;

  /* 选题轮换种子：由「换一批」按钮驱动（paperBatch 递增），
     旧存档没有该字段时回退到 demoDay，保证兼容。 */
  function rotSeed(state) {
    return (state && typeof state.paperBatch === 'number')
      ? state.paperBatch : ((state && state.demoDay) || 0);
  }

  /* 题型：优先由错题的错因标签决定，回退到技能默认题型 */
  var KIND_BY_SKILL = { S1: 'spell', S2: 'phrase', S3: 'question', S4: 'qa', S5: 'mechanic' };
  var KIND_NAME = {
    spell: '拼写专项', article: '冠词专项', phrase: '固定搭配专项',
    question: '疑问句专项', qa: '问答专项', mechanic: '书写规范专项', copy: '抄写练习',
    contraction: '缩写撇号专项', capital: '首字母大写专项', spacing: '词间空格专项'
  };

  /* 错因专项：练习纸按错因体系逐类生成，保证 8 类错因都有对应练习 */
  var KIND_BY_TAG = {
    'spell.omission': { kind: 'spell', name: '漏字母' },
    'spell.substitution': { kind: 'spell', name: '拼写错误' },
    'syntax.article': { kind: 'article', name: '缺冠词 a' },
    'syntax.preposition': { kind: 'phrase', name: '缺介词 at' },
    'syntax.contraction': { kind: 'contraction', name: '缩写与撇号' },
    'qa.mismatch': { kind: 'qa', name: '问答与语境不符' },
    'mechanics.capital': { kind: 'capital', name: '首字母大写' },
    'mechanics.spacing': { kind: 'spacing', name: '词间空格' }
  };

  function tagKind(tag) {
    var t = String(tag || '');
    if (t.indexOf('spell.') === 0) return 'spell';
    if (t === 'syntax.article') return 'question';
    if (t === 'syntax.preposition' || t === 'syntax.contraction') return 'phrase';
    if (t === 'qa.mismatch') return 'qa';
    if (t.indexOf('mechanics.') === 0) return 'mechanic';
    return '';
  }

  function kindOf(skillId, mistakes) {
    var counts = {};
    (mistakes || []).forEach(function (m) {
      if (!m || m.skill !== skillId) return;
      var k = tagKind(m.tag);
      if (k) counts[k] = (counts[k] || 0) + 1;
    });
    var best = '', n = 0;
    Object.keys(counts).forEach(function (k) { if (counts[k] > n) { n = counts[k]; best = k; } });
    return best || KIND_BY_SKILL[skillId] || 'copy';
  }

  function itemKind(it) {
    var s = it.skill;
    if (s === 'S1') return 'spell';
    if (s === 'S2') return 'phrase';
    if (s === 'S4') return 'qa';
    if (s === 'S5') return 'mechanic';
    if (s === 'S3' || s === 'S4') return 'question';
    return 'copy';
  }

  /* 答案挖空：供没有 frame 的选择题生成书写框，逐词保留首尾字母提示句型 */
  function maskAnswer(answer) {
    return String(answer == null ? '' : answer).replace(/[A-Za-z']+/g, function (w) {
      if (w.length === 1) return w.toLowerCase() === 'a' ? '＿' : w;
      if (w.length === 2) return w.charAt(0) + '_';
      return w.charAt(0) + '___' + w.charAt(w.length - 1);
    });
  }

  /* 练习纸提示：题库 explain 是答案解析，含完整答案；这里只保留线索，不给答案 */
  var HINT_BY_KIND = {
    spell: '看图片和句型，补全单词里缺的字母。',
    article: '想想名词前该用哪个冠词。',
    phrase: '根据中文意思和句型，填出合适的词。',
    question: '注意疑问句的词序和冠词。',
    qa: '看清图片和问句，写出合适的答语。',
    mechanic: '注意大小写、空格和标点。',
    contraction: '注意缩写里的撇号，别丢掉。',
    capital: '注意句子第一个字母要大写。',
    spacing: '注意词与词之间要留空格。',
    copy: '看例句，把句子写规范。'
  };

  function paperHint(explain, answer, kind) {
    var fallback = HINT_BY_KIND[kind] || '';
    var text = String(explain || '').trim();
    var ans = String(answer || '').trim();
    /* 两字母答案（OK/no/to 等）的中文释义本身是合规线索，不该整条丢弃；
       只有单字母答案（a/an/I）或空文案才回退通用提示 */
    if (!text || !ans || ans.length <= 1) return fallback;
    var parts = ans.split(/[\s,.'!?]+/).filter(function (w) { return w.length > 1; });
    var forms = [ans].concat(parts).concat(parts.map(function (w) { return w.toLowerCase(); }));
    forms.forEach(function (w) {
      if (w.length > 1) text = text.split(w).join('＿＿');
    });
    /* 单字母冠词 a/an 太短，不能按词直接替换；只脱敏作为独立词出现的冠词，
       例如「答案是独立冠词」→「＿＿」，避免提示里点出答案 */
    if (/\ba\b|\ban\b/i.test(ans)) {
      text = text.replace(/(^|[\s，。、])(?:a|an)(?=$|[\s，。、])/gi, '$1＿＿');
    }
    text = text.replace(/\s+/g, ' ').replace(/[，。、]\s*[，。、]+/g, '。').trim();
    /* 点出具体字母的大小写写法，统一改成「首字母要大写」，不给字母线索 */
    text = text.replace(/(?:句首|开头)[^。；;]{0,10}的\s*[A-Za-z]\s*要大写/g, '首字母要大写');
    if (text.length < 5 || text.toLowerCase().indexOf(ans.toLowerCase()) >= 0) return fallback;
    /* 残留答案字母片段也算泄题，整条提示不显示 */
    var low = text.toLowerCase();
    var leak = parts.some(function (w) {
      var lw = w.toLowerCase();
      for (var i = 0; i + 2 <= lw.length; i++) {
        if (low.indexOf(lw.slice(i, i + 2)) >= 0) return true;
      }
      return false;
    });
    if (leak) return '';
    return text;
  }

  /* 按错因从变式题库挑同专项的小题：本技能专属题优先、按天轮换，最多 3 道。
     教材词题作补充，确保「文具拼写」专项出的是 pencil/ruler 而非通用造句。 */
  function pickExercises(tag, kind, offset, skillId, units, includeAll) {
    var scope = D.itemsInScope ? D.itemsInScope((D.ITEMS || []), units, includeAll) : (D.ITEMS || []);
    var byTag = D.itemsByTag ? D.itemsInScope(D.itemsByTag(tag), units, includeAll) : [];
    var pool = byTag.length ? byTag : scope.filter(function (it) { return itemKind(it) === kind; });
    if (!pool.length) pool = scope.slice();
    /* 同一专项里句型框相同的题只留一道：避免「Is it _ pencil?」和
       「Is it ___ pencil?」这种视觉重复的题同时出现在练习纸上。
       归一化时去掉挖空下划线与空格，只比对句子骨架 */
    function frameKey(it) {
      return String(it.frame || maskAnswer(it.answer || ''))
        .replace(/[＿_\s]/g, '').toLowerCase();
    }
    var seen = {}, unique = [];
    pool.forEach(function (it) {
      var key = frameKey(it);
      if (!seen[key]) { seen[key] = true; unique.push(it); }
    });
    /* 去重后不足 3 道时按答案不同的题补足，保证每组题量（句型相同但词不同的题可补） */
    if (unique.length < 3) {
      var seenAns = {};
      unique.forEach(function (it) { seenAns[String(it.answer || '').toLowerCase()] = true; });
      pool.forEach(function (it) {
        if (unique.length >= 3) return;
        var ak = String(it.answer || '').toLowerCase();
        if (!seenAns[ak]) { seenAns[ak] = true; unique.push(it); }
      });
    }
    /* 本技能专属题优先：让「文具拼写」出 pencil/ruler、「疑问句」出 Is it...、
       「书写规范」出大小写空格题，各专项一眼可区分；教材词题作补足。
       综合纸（无 skillId）仍沿用教材词优先以覆盖 U1-5 必掌握词。 */
    var own = skillId ? unique.filter(function (it) { return it.skill === skillId; }) : [];
    var vocab = unique.filter(function (it) { return it.fromVocab; });
    var base = own.length ? own.slice() : vocab.slice();
    if (base.length < 3) {
      var fill = skillId ? vocab : unique;
      fill.forEach(function (it) {
        if (base.length >= 3) return;
        if (base.indexOf(it) < 0) base.push(it);
      });
    }
    if (base.length < 3) {
      unique.forEach(function (it) {
        if (base.length >= 3) return;
        if (base.indexOf(it) < 0) base.push(it);
      });
    }
    if (!base.length) base = unique;
    /* 按天轮转起点，让不同日子练到不同单词，逐步覆盖全部教材词 */
    var start = base.length ? ((offset || 0) % base.length + base.length) % base.length : 0;
    var picked = [];
    for (var i = 0; i < Math.min(3, base.length); i++) {
      picked.push(base[(start + i) % base.length]);
    }
    return picked.map(function (it) {
      return {
        frame: it.frame || maskAnswer(it.answer),
        answer: it.answer || '',
        visual: it.visual || '',
        hint: paperHint(it.explain, it.answer, kind)
      };
    });
  }

  function b64encode(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }
  function b64decode(code) {
    return decodeURIComponent(escape(atob(code)));
  }

  /* 图注占位转成真正的线条示意图：优先用错题自带的 visual 标识 */
  function inferVisual(sample, answer) {
    var v = sample && sample.visual;
    if (v && D.VISUALS && D.VISUALS[v]) return v;
    var text = (((sample && sample.prompt) || '') + ' ' + (answer || '')).toLowerCase();
    var keys = ['pencilcase', 'pencil', 'eraser', 'ruler', 'schoolbag', 'bag', 'school',
      'book', 'pen', 'gift', 'guess', 'red'];
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (text.indexOf(key) >= 0) return key === 'schoolbag' ? 'bag' : key;
    }
    return '';
  }

  function cleanWord(word, hasVisual) {
    var s = String(word == null ? '' : word);
    var re = hasVisual ? /（[^）]*）|\([^)]*\)/g : /（[^）]*图[^）]*）|\([^)]*图[^)]*\)/g;
    return s.replace(re, '').replace(/\s+/g, ' ').trim();
  }

  function visualIcon(name) {
    var svg = D.VISUALS && D.VISUALS[name];
    return svg ? '<span class="picon">' + svg + '</span>' : '';
  }

  /* 按错因体系逐类生成专项：8 类错因各有练习，有错题的排前面。
     skillId 传入时只生成该专项对应的错因（如 S1→拼写、S3→冠词），实现各专项练习纸不同。 */
  function dueRows(state, skillId) {
    var mistakes = state.mistakes || [];
    var units = D.scopeUnits ? D.scopeUnits(state) : (D.ALL_UNITS || []);
    /* 自选单元时排除通用题，练习纸只出所选单元的单词 */
    var includeAll = !(state.unitScope && state.unitScope.mode === 'custom');
    var counts = {};
    mistakes.forEach(function (m) { if (m.tag) counts[m.tag] = (counts[m.tag] || 0) + 1; });
    var onlyTags = skillId ? D.ERROR_TAGS.filter(function (t) {
      return t.skill === skillId || (D.itemsByTag(t.id) || []).some(function (it) { return it.skill === skillId; });
    }).map(function (t) { return t.id; }) : null;
    var bank = D.ERROR_TAGS.filter(function (t) {
      return !!(D.itemsByTag && D.itemsInScope(D.itemsByTag(t.id), units, includeAll).length) &&
        (!onlyTags || onlyTags.indexOf(t.id) >= 0);
    });
    /* 教材单元专项：该单元的词直接作为一组练习，不套用 S1-S5 错因 */
    if (skillId && /^(W|U[1-6])$/.test(skillId)) {
      var unitItems = D.itemsInScope((D.ITEMS || []).filter(function (it) { return it.skill === skillId; }), units, includeAll);
      var seenAns = {}, uniq = [];
      unitItems.forEach(function (it) {
        var k = String(it.answer || '').toLowerCase();
        if (!seenAns[k]) { seenAns[k] = true; uniq.push(it); }
      });
      var off = rotSeed(state) % Math.max(1, uniq.length);
      var picks = [];
      for (var u = 0; u < Math.min(6, uniq.length); u++) picks.push(uniq[(off + u) % uniq.length]);
      var us = D.skillById(skillId) || {};
      return [{
        id: skillId, name: us.name || skillId, answer: '', word: '', visual: '',
        focus: us.desc || '', kind: 'spell', kindName: (us.name || '教材') + '专项',
        exercises: picks.map(function (it) {
          return {
            frame: it.frame || maskAnswer(it.answer),
            answer: it.answer || '',
            visual: it.visual || '',
            hint: paperHint(it.explain, it.answer, 'spell')
          };
        })
      }];
    }
    return bank.sort(function (a, b) {
      return (counts[b.id] || 0) - (counts[a.id] || 0) || a.skill.localeCompare(b.skill);
    }).map(function (t) {
      var cfg = KIND_BY_TAG[t.id] || { kind: 'copy', name: t.name };
      var related = mistakes.filter(function (m) { return m.tag === t.id; });
      var bank = D.itemsInScope(D.itemsByTag(t.id), units, includeAll);
      var sample = related[0] || bank[0] || {};
      var skill = D.skillById(t.skill) || {};
      var ans = sample.correct || sample.answer || '';
      return {
        id: t.id,
        name: (skill.name ? skill.name + ' · ' : '') + cfg.name,
        answer: ans,
        word: (sample.prompt || '').replace(/_{2,}/g, '____').slice(0, 60),
        visual: inferVisual(sample, ans),
        focus: skill.desc || '',
        kind: cfg.kind,
        kindName: cfg.name + '专项',
        exercises: pickExercises(t.id, cfg.kind, rotSeed(state), skillId, units, includeAll)
      };
    });
  }

  function packSheet(rows, date, scope) {
    var raw = JSON.stringify({ d: date || '', s: scope || '', r: rows.map(function (r) {
      return [r.id, r.name, r.answer, r.word, r.focus, r.visual || '',
        r.kind || '', r.kindName || '', r.exercises || []];
    }) });
    return b64encode(raw);
  }

  function unpackSheet(code) {
    try {
      var o = JSON.parse(b64decode(code));
      return {
        date: o.d || '',
        scope: o.s || '',
        rows: (o.r || []).map(function (r) {
          return { id: r[0], name: r[1], answer: r[2], word: r[3] || '',
            focus: r[4] || '', visual: r[5] || '',
            kind: r[6] || '', kindName: r[7] || '', exercises: r[8] || [] };
        })
      };
    } catch (e) { return null; }
  }

  /* 句型框里的下划线合并成一个书写空：___ 整词空拉长，单个 _ 字母空保持窄 */
  function frameHTML(frame) {
    return esc(String(frame == null ? '' : frame))
      .replace(/＿/g, '<span class="exblank">　</span>')
      .replace(/(?:_[\s]*){1,}/g, function (m) {
        var n = (m.match(/_/g) || []).length;
        return '<span class="exblank' + (n >= 2 ? ' exblank-word' : '') + '">　</span>';
      });
  }

  /* 四线三格：题干按专项题型呈现，格内全部留白，不显示答案 */
  function paperHTML(rows, date, scope) {
    var html = '<div class="shead"><h2>每日英语练习纸' +
      (scope ? ' · ' + esc(scope) : '') + '</h2>' +
      '<div class="sd">日期：' + esc(date) + '　姓名：＿＿＿＿　照题写一遍</div></div>';
    rows.forEach(function (r, i) {
      html += '<div class="grp"><div class="ghint">' +
        '<span class="no">' + (i + 1) + '.</span> ' + esc(r.name) +
        (r.kindName ? '　<span class="kindtag">' + esc(r.kindName) + '</span>' : '') +
        (!r.exercises && r.visual ? visualIcon(r.visual) : '') + '</div>';

      if (r.exercises && r.exercises.length) {
        r.exercises.forEach(function (ex, j) {
          /* 新链接带脱敏 hint；旧链接带 explain，现场脱敏后再显示 */
          var hint = ex.hint !== undefined ? ex.hint : paperHint(ex.explain, ex.answer, r.kind);
          html += '<div class="ex">' +
            '<div class="exq"><span class="exno">(' + (j + 1) + ')</span> ' +
            '<span class="exframe">' + frameHTML(ex.frame) + '</span>' +
            (ex.visual && D.VISUALS[ex.visual] ? visualIcon(ex.visual) : '') +
            (hint ? '<span class="exhint">' + esc(hint) + '</span>' : '') +
            '</div><div class="lines4">' +
            '<div class="fourline"></div></div></div>';
        });
      } else {
        /* 兼容旧分享链接：没有专项小题时按原来的看词书写呈现，同样不显示答案 */
        html += '<div class="ghint old">' +
          (cleanWord(r.word, !!r.visual) ? '<span class="wd">' + esc(cleanWord(r.word, !!r.visual)) + '</span>' : '') +
          '　<span class="gd">' + esc(r.focus) + '</span></div><div class="lines4">' +
          '<div class="fourline"></div></div>';
      }
      html += '</div>';
    });
    html += '<p class="noprint-tip">写完拍回来批改。</p>';
    return html;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  window.MVP_SHEET = {
    dueRows: dueRows,
    packSheet: packSheet,
    unpackSheet: unpackSheet,
    paperHTML: paperHTML,
    maskAnswer: maskAnswer
  };
})();
