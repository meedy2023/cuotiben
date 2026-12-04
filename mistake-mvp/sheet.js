/* 四线三格练习纸：从待练技能生成可打印纸面，并把数据打包进 URL 供家人直接打开 */
(function () {
  'use strict';

  var D = window.MVP_DATA;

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

  /* 从 state 里挑出今天要练的技能，每项只带纸面需要的字段 */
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
        return {
          id: s.id,
          name: s.name,
          answer: sample.correct || '',
          word: (sample.prompt || '').replace(/_{2,}/g, '____').slice(0, 60),
          visual: inferVisual(sample, sample.correct || ''),
          focus: s.desc || ''
        };
      });
  }

  function packSheet(rows, date) {
    var raw = JSON.stringify({ d: date || '', r: rows.map(function (r) {
      return [r.id, r.name, r.answer, r.word, r.focus, r.visual || ''];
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
            focus: r[4] || '', visual: r[5] || '' };
        })
      };
    } catch (e) { return null; }
  }

  /* 四线三格：上中下三格由 CSS 画四条线；第 1 格淡显答案作描红，其余留白 */
  function paperHTML(rows, date) {
    var html = '<div class="shead"><h2>每日英语练习纸</h2>' +
      '<div class="sd">日期：' + esc(date) + '　姓名：＿＿＿＿　一题写三遍，先照淡字再自己写</div></div>';
    rows.forEach(function (r, i) {
      html += '<div class="grp"><div class="ghint">' +
        '<span class="no">' + (i + 1) + '.</span> ' + esc(r.name) +
        (cleanWord(r.word, !!r.visual) ? '　<span class="wd">' + esc(cleanWord(r.word, !!r.visual)) + '</span>' : '') +
        visualIcon(r.visual) +
        '　<span class="gd">' + esc(r.focus) + '</span></div>' +
        '<div class="lines4">';
      for (var j = 0; j < 3; j++) {
        html += '<div class="fourline"><span class="trace">' + (j === 0 ? esc(r.answer) : '') + '</span></div>';
      }
      html += '</div></div>';
    });
    html += '<p class="noprint-tip">写完后拍回来，或回到应用里逐项批改。</p>';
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
