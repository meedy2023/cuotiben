/* 构建期预渲染：用真实 app.js 的 render() 生成首屏首页 HTML。
   每次启动 initState() 重置，首屏状态确定，预渲染与 JS 接管后字节一致，无闪烁。 */
const fs = require('fs');
const path = require('path');
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const els = {};
function makeEl() {
  const classes = new Set();
  return {
    _attrs: {}, textContent: '', innerHTML: '', value: '', files: [], style: {}, disabled: false,
    classList: {
      toggle(n, on) { if (on === undefined) on = !classes.has(n); if (on) classes.add(n); else classes.delete(n); },
      add(n) { classes.add(n); }, remove(n) { classes.delete(n); }
    },
    getAttribute(n) { return this._attrs[n] === undefined ? null : this._attrs[n]; },
    focus() {}, addEventListener() {}
  };
}
global.document = {
  body: { classList: { add() {}, remove() {} }, appendChild() {}, removeChild() {} },
  getElementById(id) { return els[id] || (els[id] = makeEl()); },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement() { return { getContext() { return { drawImage() {} }; }, toDataURL() { return ''; }, style: {} }; }
};
global.btoa = s => Buffer.from(s, 'binary').toString('base64');
global.atob = s => Buffer.from(s, 'base64').toString('binary');
global.window = { confirm: () => true };
global.Image = function () {};
global.FileReader = function () { this.readAsText = function () {}; };
global.Blob = function () {};
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL() {} };
global.AudioContext = function () { return {}; };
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

const out = {
  mainHTML: els.main.innerHTML,
  unitLine: els.unitLine.textContent,
  demoBadge: els.demoBadge.textContent
};
process.stdout.write(JSON.stringify(out));
