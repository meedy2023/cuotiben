/* 数据备份 / 导入合并 / 去重：纯函数模块，可在浏览器与 Node 回归中共用 */
(function () {
  'use strict';

  var D = window.MVP_DATA;

  function mistakeKey(m) {
    return [m && m.page || '', D.normWord(m && m.child), D.normWord(m && m.correct)].join('|');
  }

  function responseKey(r) {
    return JSON.stringify(r);
  }

  function skillBase() {
    return { p: 0.20, streak: 0, mastered: false, reviewStage: 0, dueDay: null, sessions: 0 };
  }

  /* 同一错题只留一条，保留信息最全的版本；掌握进度不由本函数改动 */
  function dedupeMistakes(list) {
    var seen = {}, out = [], groups = 0, removed = 0;
    (list || []).forEach(function (m) {
      var k = mistakeKey(m);
      if (!seen[k]) {
        seen[k] = Object.assign({}, m);
        out.push(seen[k]);
        return;
      }
      groups++; removed++;
      var main = seen[k];
      ['prompt', 'page', 'visual', 'mark', 'note', 'photo', 'tag', 'skill'].forEach(function (f) {
        if ((main[f] === undefined || main[f] === '' || main[f] === null) && m[f] !== undefined && m[f] !== '' && m[f] !== null) main[f] = m[f];
      });
      if (m.needConfirm === false) main.needConfirm = false;
      else if (m.needConfirm && main.needConfirm === undefined) main.needConfirm = true;
      if (m.confidence === 'high') main.confidence = 'high';
      if (m.source === 'user' || (m.source === 'ocr' && !main.source)) main.source = m.source;
    });
    return { items: out, groups: groups, removed: removed };
  }

  function normalizeState(raw) {
    var s = raw || {};
    var us = s.unitScope && Array.isArray(s.unitScope.units)
      ? s.unitScope.units.filter(function (u) { return D.ALL_UNITS.indexOf(u) >= 0; }) : [];
    var unitScope = (s.unitScope && s.unitScope.mode === 'custom' && us.length)
      ? { mode: 'custom', units: us.slice() }
      : { mode: 'all', units: D.ALL_UNITS.slice() };
    var out = {
      version: 1,
      view: 'home',
      demoDay: Math.max(0, Number(s.demoDay) || 0),
      paperBatch: Math.max(0, Number(s.paperBatch) || 0),
      unitScope: unitScope,
      mistakes: Array.isArray(s.mistakes) ? s.mistakes.slice() : [],
      responses: Array.isArray(s.responses) ? s.responses.slice() : [],
      skills: {},
      sessions: Array.isArray(s.sessions) ? s.sessions.slice(-50) : [],
      active: null
    };
    D.SKILLS.forEach(function (k) {
      var v = Object.assign(skillBase(), (s.skills && s.skills[k.id]) || {});
      v.p = Math.min(0.995, Math.max(0.01, Number(v.p) || 0.20));
      out.skills[k.id] = v;
    });
    return out;
  }

  /* 两份快照合并：错题按「位置+错拼+正确形式」去重；作答记录按完全相同内容去重；
     技能掌握取更乐观的一方，复习日期取更早的一方，避免导入后漏复习。 */
  function merge(current, incoming) {
    var a = normalizeState(current), b = normalizeState(incoming);
    var out = normalizeState(a);
    var dm = dedupeMistakes(a.mistakes.concat(b.mistakes));
    out.mistakes = dm.items;

    var seenR = {}, responses = [];
    a.responses.concat(b.responses).forEach(function (r) {
      var k = responseKey(r);
      if (seenR[k]) return;
      seenR[k] = 1; responses.push(r);
    });
    responses.sort(function (x, y) { return (x.day || 0) - (y.day || 0); });
    out.responses = responses;

    D.SKILLS.forEach(function (s) {
      var x = a.skills[s.id], y = b.skills[s.id], z = out.skills[s.id];
      z.p = Math.max(x.p, y.p);
      z.streak = Math.max(x.streak || 0, y.streak || 0);
      z.sessions = Math.max(x.sessions || 0, y.sessions || 0);
      z.reviewStage = Math.max(x.reviewStage || 0, y.reviewStage || 0);
      z.mastered = !!(x.mastered || y.mastered);
      var da = x.dueDay === null || x.dueDay === undefined ? null : x.dueDay;
      var db = y.dueDay === null || y.dueDay === undefined ? null : y.dueDay;
      z.dueDay = da === null ? db : (db === null ? da : Math.min(da, db));
    });
    out.dedupe = { groups: dm.groups, removed: dm.removed };
    return out;
  }

  function exportJSON(state) {
    return JSON.stringify({
      app: 'mistake-mvp-u1',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: normalizeState(state)
    }, null, 2);
  }

  function parseImport(text) {
    try {
      var o = JSON.parse(text);
      var data = o && o.data ? o.data : o;
      if (!data || data.version !== 1 || !data.skills || !Array.isArray(data.mistakes)) {
        return { ok: false, error: '不是本应用导出的备份（缺少 version / skills / mistakes）' };
      }
      return { ok: true, data: normalizeState(data), meta: { app: o.app || '', exportedAt: o.exportedAt || '' } };
    } catch (e) {
      return { ok: false, error: 'JSON 解析失败：' + e.message };
    }
  }

  window.MVP_IO = {
    mistakeKey: mistakeKey,
    dedupeMistakes: dedupeMistakes,
    normalizeState: normalizeState,
    merge: merge,
    exportJSON: exportJSON,
    parseImport: parseImport
  };
})();
