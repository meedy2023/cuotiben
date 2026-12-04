/* 四线三格练习纸：按所练题型生成专项练习，并把数据打包进 URL 供家人直接打开 */
(function () {
  'use strict';

  var D = window.MVP_DATA;

  /* 题型：优先由错题的错因标签决定，回退到技能默认题型 */
  var KIND_BY_SKILL = { S1: 'spell', S2: 'phrase', S3: 'question', S4: 'qa', S5: 'mechanic' };
  var KIND_NAME = {
    spell: '拼写专项', article: '冠词专项', phrase: '固定搭配专项',
    question: '疑问句专项', qa: '问答专项', mechanic: '书写规范专项', copy: '抄写练习'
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
      if (w.length === 1) return w;
      if (w.length === 2) return w.charAt(0) + '_';
      return w.charAt(0) + '___' + w.charAt(w.length - 1);
    });
  }

  /* 按题型从变式题库挑同专项的小题：填空题优先，最多 3 道 */
  function pickExercises(skillId, kind) {
    var all = (D.ITEMS || []).filter(function (it) { return it.skill === skillId; });
    if (!all.length) return [];
    var matched = all.filter(function (it) { return itemKind(it) === kind; });
    var pool = matched.length ? matched : all;
    var fills = pool.filter(function (it) { return it.type === 'fill' && it.frame; });
    if (fills.length) pool = fills;
    return pool.slice(0, 3).map(function (it) {
      return {
        frame: it.frame || maskAnswer(it.answer),
        answer: it.answer || '',
        visual: it.visual || '',
        explain: it.explain || ''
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

  /* 从 state 里挑出今天要练的技能，按各自题型生成专项小题 */
  function dueRows(state) {
    var counts = {};
    (state.mistakes || []).forEach(function (m) { counts[m.skill] = (counts[m.skill] || 0) + 1; });
    return D.SKILLS.filter(function (s) {
      var k = state.skills[s.id];
      return k && !k.mastered;
    }).sort(function (a, b) { return (counts[b.id] || 0) - (counts[a.id] || 0); })
      .map(function (s) {
        var related = (state.mistakes || []).filter(function (m) { return m.skill === s.id; });
        var sample = related[0] || {};
        var kind = kindOf(s.id, state.mistakes || []);
        return {
          id: s.id,
          name: s.name,
          answer: sample.correct || '',
          word: (sample.prompt || '').replace(/_{2,}/g, '____').slice(0, 60),
          visual: inferVisual(sample, sample.correct || ''),
          focus: s.desc || '',
          kind: kind,
          kindName: KIND_NAME[kind] || KIND_NAME.copy,
          exercises: pickExercises(s.id, kind)
        };
      });
  }

  function packSheet(rows, date) {
    var raw = JSON.stringify({ d: date || '', r: rows.map(function (r) {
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
        rows: (o.r || []).map(function (r) {
          return { id: r[0], name: r[1], answer: r[2], word: r[3] || '',
            focus: r[4] || '', visual: r[5] || '',
            kind: r[6] || '', kindName: r[7] || '', exercises: r[8] || [] };
        })
      };
    } catch (e) { return null; }
  }

  /* 句型框里的下划线合并成一个书写空 */
  function frameHTML(frame) {
    return esc(String(frame == null ? '' : frame))
      .replace(/(?:_[\s]*){1,}/g, '<span class="exblank">　</span>');
  }

  /* 四线三格：题干按专项题型呈现，第一格淡显答案作描红，其余留白 */
  function paperHTML(rows, date) {
    var html = '<div class="shead"><h2>每日英语练习纸</h2>' +
      '<div class="sd">日期：' + esc(date) + '　姓名：＿＿＿＿　先描淡字，再自己写</div></div>';
    rows.forEach(function (r, i) {
      html += '<div class="grp"><div class="ghint">' +
        '<span class="no">' + (i + 1) + '.</span> ' + esc(r.name) +
        (r.kindName ? '　<span class="kindtag">' + esc(r.kindName) + '</span>' : '') +
        (!r.exercises && r.visual ? visualIcon(r.visual) : '') + '</div>';

      if (r.exercises && r.exercises.length) {
        r.exercises.forEach(function (ex, j) {
          html += '<div class="ex">' +
            '<div class="exq"><span class="exno">(' + (j + 1) + ')</span> ' +
            '<span class="exframe">' + frameHTML(ex.frame) + '</span>' +
            (ex.visual && D.VISUALS[ex.visual] ? visualIcon(ex.visual) : '') +
            (ex.explain ? '<span class="exhint">' + esc(ex.explain) + '</span>' : '') +
            '</div><div class="lines4">' +
            '<div class="fourline"><span class="trace">' + esc(ex.answer) + '</span></div>' +
            '<div class="fourline"></div><div class="fourline"></div></div></div>';
        });
      } else {
        /* 兼容旧分享链接：没有专项小题时按原来的看词描红呈现 */
        html += '<div class="ghint old">' +
          (cleanWord(r.word, !!r.visual) ? '<span class="wd">' + esc(cleanWord(r.word, !!r.visual)) + '</span>' : '') +
          '　<span class="gd">' + esc(r.focus) + '</span></div><div class="lines4">';
        for (var j2 = 0; j2 < 3; j2++) {
          html += '<div class="fourline"><span class="trace">' + (j2 === 0 ? esc(r.answer) : '') + '</span></div>';
        }
        html += '</div>';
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
    paperHTML: paperHTML
  };
})();
