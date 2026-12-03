/* 云同步：可配置端点的通用适配层。未配置时严格离线，不产生任何网络请求。
   配置方式：在浏览器控制台执行
     MVP_SYNC.configure({ endpoint: 'https://your-api.example/sync', token: '...' })
   端点约定：GET  ? → { version, data }   POST → { ok: true } (body = 完整快照)
*/
(function () {
  'use strict';

  var CFG = { endpoint: '', token: '' };
  var META_KEY = 'mistake_mvp_sync_meta_v1';

  function meta() {
    try { return JSON.parse(localStorage.getItem(META_KEY)) || {}; } catch (e) { return {}; }
  }
  function setMeta(patch) {
    try { var m = meta(); Object.assign(m, patch); localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) {}
  }

  function configured() { return !!(CFG.endpoint && String(CFG.endpoint).trim()); }

  function headers() {
    var h = { 'Content-Type': 'application/json' };
    if (CFG.token) h['Authorization'] = 'Bearer ' + CFG.token;
    return h;
  }

  function status() {
    var m = meta();
    if (!configured()) {
      return {
        on: false,
        text: '当前为离线模式：数据只在本机浏览器。正式发布后配置云端端点即可开启同步。'
      };
    }
    var when = m.last ? new Date(m.last).toLocaleString() : '尚未同步';
    return {
      on: true,
      text: '已配置云端端点，上次同步：' + when + '。' +
        (m.error ? '上次失败：' + m.error : '点「立即同步」上传当前快照。')
    };
  }

  /* 上传本地快照；对方下载后用 MVP_IO.merge 合并，不直接覆盖 */
  function push(state) {
    if (!configured()) return Promise.reject(new Error('未配置云端端点'));
    var body = JSON.stringify({ version: 1, updatedAt: Date.now(), data: state });
    return fetch(CFG.endpoint, { method: 'POST', headers: headers(), body: body })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        setMeta({ last: Date.now(), error: '' });
        return { ok: true };
      })
      .catch(function (e) {
        setMeta({ error: e.message });
        throw e;
      });
  }

  function pull() {
    if (!configured()) return Promise.reject(new Error('未配置云端端点'));
    return fetch(CFG.endpoint, { method: 'GET', headers: headers() })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (o) {
        setMeta({ last: Date.now(), error: '' });
        return o && o.data ? o.data : null;
      });
  }

  function configure(next) {
    Object.assign(CFG, next || {});
    return status();
  }

  window.MVP_SYNC = {
    configure: configure,
    status: status,
    push: push,
    pull: pull,
    configured: configured,
    /* 供 UI 使用：返回可直接显示的一段话 */
    statusText: function () { return status().text; }
  };
})();
