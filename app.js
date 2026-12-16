'use strict';
const LV = ['L0 描红','L1 部件填空','L2 结构提示','L3 独立默写'];
const INTERVALS = [1,2,4,7,15,30];                 // 艾宾浩斯每日复习点：次日/隔2天/隔4天/隔7天/隔15天/隔30天
const ROUND_LABEL = ['第1轮·次日复习','第2轮·隔2天','第3轮·隔4天','第4轮·隔7天','第5轮·隔15天','第6轮·隔30天'];
const GRAD_AFTER = 6;                              // 撑过 6 轮 → 进入长期记忆（毕业）
const KEY = 'errorbook_v1';
/* APP_VERSION 由 index.html 内联定义，避免外置脚本重复声明 */
/* iOS 主屏 App（添加到主屏幕后独立窗口）：输入框弹不出键盘，登录面板只保留扫码；普通浏览器两种登录都保留 */
function isIOSStandalone(){
  try{
    const ua = navigator.userAgent || '';
    const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;  // iPadOS 13+ UA 伪装成 Mac
    if(!/iPhone|iPad|iPod/i.test(ua) && !iPadOS) return false;
    return navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }catch(e){ return false; }
}

function todayStr(off=0){
  const d = new Date(); d.setDate(d.getDate()+off);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function seed(){
  const t = todayStr();
  return [
    {id:1, char:'柔', pinyin:'róu', word:'温柔', comp:'矛 + 木', struct:'上下结构', strokes:9,
     etype:'部件缺失', level:0, streak:0, due:t, hist:[]},
    {id:2, char:'奏', pinyin:'zòu', word:'演奏', comp:'春字头 + 天（上半同"春"）', struct:'上下结构', strokes:9,
     etype:'部件缺失', level:0, streak:0, due:t, hist:[]},
    {id:3, char:'满', pinyin:'mǎn', word:'充满', comp:'氵 + 右上"艹" + 右下"两"', struct:'左右结构', strokes:13,
     etype:'部件缺失', level:0, streak:0, due:t, hist:[]},
    {id:4, char:'威', pinyin:'wēi', word:'威力', comp:'外面"戌"，里面藏"女"', struct:'半包围结构', strokes:9,
     etype:'部件缺失', level:0, streak:0, due:t, hist:[]},
    {id:5, char:'轻', pinyin:'qīng', word:'轻快', comp:'左"车"，右边同"经、劲"的右边', struct:'左右结构', strokes:9,
     etype:'部件缺失', level:0, streak:0, due:t, hist:[]}
  ];
}
/* 数据归一化：兼容旧备份/异常云端行，补齐 uid、due、graduated 等字段，避免字永远不到期或状态丢失 */
function normalizeItem(x){
  const o = (x && typeof x==='object') ? x : {};
  const streak = parseInt(o.streak,10)||0;
  const safeId = Number(o.id);
  const id = Number.isFinite(safeId) && safeId > 0 ? Math.floor(safeId) : (Date.now() + Math.floor(Math.random()*1000));
  return {
    id: id,                                 // 强制数字：id 会被拼进 onclick/onchange，杜绝字符串注入
    uid: o.uid || ('c' + id),
    char: String(o.char||'').slice(0,4),
    pinyin: String(o.pinyin||'').slice(0,12),
    word: String(o.word||'').slice(0,30),
    comp: String(o.comp||'').slice(0,40),
    struct: String(o.struct||'').slice(0,20),
    strokes: parseInt(o.strokes,10)||0,
    etype: String(o.etype||'其他'),
    level: Math.max(0,Math.min(3,parseInt(o.level,10)||0)),
    streak: streak,
    graduated: o.graduated===true || streak>=GRAD_AFTER,
    due: o.due || todayStr(),
    hist: Array.isArray(o.hist) ? o.hist : [],
    updated_ms: o.updated_ms || 0
  };
}
function load(){
  try{
    const raw = localStorage.getItem(KEY);
    if(raw !== null){                       // 键存在即视为已初始化；空数组=用户主动清空，不能回退到种子
      const v = JSON.parse(raw);
      if(Array.isArray(v)) return v.map(normalizeItem);
    }
  }catch(e){}
  return seed().map(normalizeItem);         // 仅首次访问（无此键）才载入示例字
}
function save(d){
  try{ localStorage.setItem(KEY, JSON.stringify(d)); }
  catch(e){ console.warn('本地存储写入失败（可能是无痕模式或配额已满）', e); }
  scheduleSync(d);                          // 即使存储失败也继续尝试云同步，避免批改后界面不刷新
}
let DATA = load();
let SYNC_SESSION = null;          // 当前登录会话（null = 未登录，纯本地模式）
let syncTimer = null;             // 上传防抖
let autoSyncTimer = null;         // 登录后定时同步
const AUTO_SYNC_MS = 5 * 60 * 1000; // 登录后每 5 分钟自动同步一次
let syncing = false;
let needPush = false;             // 同步进行中又发生本地改动，结束后补推
let lastSyncAt = 0;

function syncMeta(){ try{ return JSON.parse(localStorage.getItem(SYNC_META_KEY))||{}; }catch(e){ return {}; } }
function setSyncMeta(patch){ try{ const m = syncMeta(); Object.assign(m, patch); localStorage.setItem(SYNC_META_KEY, JSON.stringify(m)); }catch(e){ console.warn('同步状态写入失败', e); } }

/* 每条错字一个稳定 uid：老数据用 'c'+id 生成并回填，跨设备作为冲突合并的键 */
function ensureUid(d){
  let changed = false;
  (d||[]).forEach(x=>{ if(!x.uid){ x.uid = 'c' + x.id; changed = true; } });
  return changed;
}

/* 本地改动后防抖上传（1.2 秒），逐字 upsert，不覆盖别人刚改的字 */
function scheduleSync(d){
  if(!SYNC_SESSION) return;
  clearTimeout(syncTimer);
  if(syncing){ needPush = true; return; }   // 同步中先记账，结束后补推
  syncTimer = setTimeout(()=>{ pushLocal(d); }, 1200);
}
/* 同步期间发生的本地改动：等当前同步结束后补一次推送，避免拖到下一轮定时 */
function flushDeferredPush(){
  if(!needPush || !SYNC_SESSION) return;
  needPush = false;
  setTimeout(()=>{ pushLocal(DATA); }, 100);
}

/* 登录后定时同步：每 5 分钟拉取云端并合并；页面隐藏时跳过，回到前台补一次 */
function startAutoSync(){
  stopAutoSync();
  if(!SYNC_SESSION) return;
  autoSyncTimer = setInterval(()=>{
    if(!SYNC_SESSION){ stopAutoSync(); return; }
    if(document.hidden) return;
    syncAll();
  }, AUTO_SYNC_MS);
}
function stopAutoSync(){
  if(autoSyncTimer){ clearInterval(autoSyncTimer); autoSyncTimer = null; }
}
document.addEventListener('visibilitychange', ()=>{
  if(document.hidden || !SYNC_SESSION) return;
  if(Date.now() - (syncMeta().last || 0) >= AUTO_SYNC_MS) syncAll();
});

function setSyncBtn(text, cls){
  const b = document.getElementById('syncbtn');
  if(b){ b.textContent = text; b.className = 'help-btn' + (cls ? ' ' + cls : ''); }
}
/* 统一同步状态：一处调用，顶栏按钮 + 弹窗状态条 + 说明页三处同步更新 */
let syncState = 'off';
function setSyncUI(state, timeStr){
  const cfg = {
    off:     { btn:'☁️ 未登录',   cls:'',     text:'尚未登录，数据仅保存在本机。' },
    syncing: { btn:'🔄 同步中…',  cls:'busy',  text:'正在同步，请稍候…' },
    done:    { btn:'☁️ 已同步',   cls:'on',    text:'已同步' + (timeStr ? ' · '+timeStr : '') + '，每 5 分钟自动同步。' },
    error:   { btn:'⚠ 同步失败',  cls:'err',   text:'同步失败，请检查网络后点「立即同步」重试。' }
  }[state] || cfg.off;
  setSyncBtn(cfg.btn, cfg.cls);
  setSyncInfo(cfg.text);
  const st = document.getElementById('dlg_state');
  if(st){ st.textContent = cfg.text; st.className = 'dlg-state state-' + state; }
  syncState = state;
}
function setSyncInfo(html){
  const el = document.getElementById('sync_info');
  if(el) el.innerHTML = html;
}
/* 登录身份显示：微信/WorkBuddy 有 name 显示昵称；手机号登录无 name，显示脱敏手机号 */
function maskPhone(p){
  const s = String(p||'').replace(/\D/g,'');
  return s.length===11 ? s.slice(0,3)+'****'+s.slice(7) : '';
}
function sessionLabel(){
  const u = SYNC_SESSION && SYNC_SESSION.user;
  if(!u) return '';
  if(u.name) return u.name;
  const raw = u.raw || {};
  return maskPhone(u.phone || raw.phone_number || raw.phone || syncMeta().phone);
}

/* ---------- 微信登录 ---------- */
async function restoreAuth(){
  try{
    const cloud = getCloud();
    if(!cloud){ return continueStartup(); }
    const url = new URL(location.href);
    if(!url.searchParams.has('code') && !url.searchParams.has('error')) return continueStartup();
    const provider = url.searchParams.get('provider');
    if(provider !== 'wechat' && provider !== 'workbuddy'){
      return continueStartup();
    }
    const handler = provider === 'wechat' ? cloud.auth.handleWechatWebCallback : cloud.auth.handleWorkBuddyCallback;
    if(typeof handler !== 'function'){ return continueStartup(); }
    const { data: session, error } = await handler.call(cloud.auth);
    if(error){ console.warn('登录回调失败', error.message); return continueStartup(); }
    if(session){
      for(const k of ['code','state','provider']) url.searchParams.delete(k);
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    continueStartup(session);
  }catch(e){ console.warn('restoreAuth', e); continueStartup(); }
}

async function continueStartup(sessionArg){
  if(sessionArg){ SYNC_SESSION = sessionArg; }
  else{
    try{
      const cloud = getCloud();
      if(cloud){ const { data } = await cloud.auth.getSession(); SYNC_SESSION = data || null; }
    }catch(e){ SYNC_SESSION = null; }
  }
  if(ensureUid(DATA)) localStorage.setItem(KEY, JSON.stringify(DATA));
  if(SYNC_SESSION){
    await syncAll();            // 启动即同步：读+写并发，一次往返完成
    startAutoSync();            // 之后每 5 分钟自动同步
  }else{
    stopAutoSync();
    setSyncUI('off');
  }
}

async function signInWith(provider){
  try{
    const cloud = getCloud();
    if(!cloud) return alert('云同步组件未加载，请检查网络');
    setSyncUI('syncing');
    const back = new URL(location.href); back.pathname = '/';
    for(const k of ['code','state','provider']) back.searchParams.delete(k);
    const { data, error } = await cloud.auth.signInWithOAuth({ provider, redirectTo: back.toString() });
    if(error){ setSyncUI('off'); return alert('登录失败：'+error.message); }
    if(data && data.url) location.assign(data.url);   // 必须同标签页跳转
    else { setSyncUI('off'); alert('登录未返回跳转地址'); }
  }catch(e){ setSyncUI('off'); alert('登录异常：'+(e && e.message || e)); }
}
function signIn(){ return signInWith('wechat'); }          // 微信网页登录（平台统一扫码）

/* ---------- 手机号验证码登录：手机免扫码的唯一方式，无需WorkBuddy账号 ---------- */
let PENDING_PHONE_OTP = null;
let phoneResendTimer = null;

function setPhoneTip(msg, ok){
  const el = document.getElementById('phone_tip');
  if(el){ el.textContent = msg || ''; el.style.color = ok ? '#1D9E75' : '#C0392B'; }
}
async function sendPhoneCode(){
  const phoneEl = document.getElementById('phone_num');
  const phone = ((phoneEl && phoneEl.value) || '').replace(/\D/g, '');
  if(!/^1\d{10}$/.test(phone)){ setPhoneTip('请输入正确的 11 位手机号'); return; }
  const cloud = getCloud();
  if(!cloud){ setPhoneTip('云同步组件未加载，请检查网络'); return; }
  const btn = document.getElementById('btn_send_code');
  setPhoneTip('正在发送验证码…', true);
  if(btn) btn.disabled = true;
  try{
    const sent = await cloud.auth.sendOtp({ phone });
    if(sent.error){ setPhoneTip('发送失败：'+sent.error.message); if(btn) btn.disabled = false; return; }
    PENDING_PHONE_OTP = { phone, verificationId:sent.data.verificationId, isExistingUser:sent.data.isExistingUser };
    setPhoneTip('验证码已发送至 '+phone.slice(0,3)+'****'+phone.slice(7), true);
    let n = 60;
    clearInterval(phoneResendTimer);
    if(btn) btn.textContent = '60 秒后重发';
    phoneResendTimer = setInterval(()=>{
      n--;
      if(n<=0){ clearInterval(phoneResendTimer); if(btn){ btn.disabled=false; btn.textContent='重新获取'; } }
      else if(btn){ btn.textContent = n+' 秒后重发'; }
    }, 1000);
  }catch(e){ setPhoneTip('发送异常：'+(e && e.message || e)); if(btn) btn.disabled=false; }
}
async function submitPhoneLogin(){
  const pending = PENDING_PHONE_OTP;
  const phone = ((document.getElementById('phone_num')||{}).value||'').replace(/\D/g,'');
  const code = ((document.getElementById('phone_code')||{}).value||'').trim();
  if(!pending || pending.phone!==phone){ setPhoneTip('请先获取当前手机号的验证码'); return; }
  if(!code){ setPhoneTip('请输入短信验证码'); return; }
  const cloud = getCloud();
  if(!cloud){ setPhoneTip('云同步组件未加载，请检查网络'); return; }
  setPhoneTip('正在登录…', true);
  try{
    const completed = await cloud.auth.verifyOtp({
      phone: pending.phone, verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser, token: code
    });
    if(completed.error){ setPhoneTip('登录失败：'+completed.error.message); return; }
    setSyncMeta({ phone: pending.phone });   // 缓存手机号，供登录后显示脱敏号码
    PENDING_PHONE_OTP = null;
    clearInterval(phoneResendTimer);
    setPhoneTip('登录成功', true);
    const dlg = document.getElementById('syncdlg'); if(dlg) dlg.style.display = 'none';
    setSyncUI('syncing');
    await continueStartup(completed.data);
    renderSyncDlg();
  }catch(e){ setPhoneTip('登录异常：'+(e && e.message || e)); }
}

async function signOut(){
  if(!confirm('退出登录后本机数据仍保留，但不再自动同步。确定退出？')) return;
  try{ const cloud = getCloud(); if(cloud) await cloud.auth.signOut(); }catch(e){}
  SYNC_SESSION = null;
  clearTimeout(syncTimer);
  clearInterval(phoneResendTimer);           // 退出时停掉验证码倒计时，避免引用已隐藏的节点
  PENDING_PHONE_OTP = null;
  needPush = false;
  stopAutoSync();
  setSyncMeta({ phone: '' });
  setSyncUI('off');
  renderSyncDlg();                                  // 刷新弹窗为未登录状态，避免残留"已登录"
  const dlg = document.getElementById('syncdlg');
  if(dlg) dlg.style.display = 'none';               // 退出后关闭弹窗
}

/* ---------- 云同步面板 ---------- */
function openSync(){
  const box = document.getElementById('syncdlg');
  if(box){ box.style.display = 'flex'; return; }
  const d = document.createElement('div');
  d.id = 'syncdlg';
  d.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(15,15,35,.55);display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;-webkit-overflow-scrolling:touch';
  d.innerHTML = '<div style="background:#fff;border-radius:16px;padding:22px;max-width:420px;width:100%;max-height:calc(100vh - 40px);max-height:calc(100dvh - 40px);overflow-y:auto;-webkit-overflow-scrolling:touch;box-shadow:0 10px 40px rgba(0,0,0,.2)">'
    + '<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:17px">云同步</b>'
    + '<button class="dlg-close" onclick="document.getElementById(\'syncdlg\').style.display=\'none\'" aria-label="关闭">×</button></div>'
    + '<div id="syncdlg_body" style="font-size:14px;line-height:1.9;margin-top:12px"></div>'
    + '</div>';
  d.onclick = e=>{ if(e.target===d) d.style.display='none'; };
  document.body.appendChild(d);
  renderSyncDlg();
}

function renderSyncDlg(){
  const body = document.getElementById('syncdlg_body'); if(!body) return;
  const m = syncMeta();
  if(SYNC_SESSION){
    const name = sessionLabel() || '已登录用户';
    body.innerHTML = '<p style="color:#1D9E75;margin:0 0 8px">✓ 已登录：' + esc(name) + '</p>'
      + '<div id="dlg_state" class="dlg-state state-' + syncState + '"></div>'
      + '<div class="dlg-actions">'
      + '<button class="about-btn primary" onclick="manualSync()">🔄 立即同步</button>'
      + '<button class="about-btn" onclick="uploadAll()">📤 上传本机全部</button>'
      + '<button class="about-btn warn" onclick="downloadAll()">📥 用云端覆盖</button>'
      + '<button class="about-btn danger" onclick="signOut()">退出登录</button></div>';
    setSyncUI(syncState, m.last ? new Date(m.last).toLocaleTimeString() : '');
  }else{
    const iosHome = isIOSStandalone();
    const phoneBlock = iosHome ? '' : (
      '<div style="padding:12px;background:#f6f7fb;border-radius:12px">'
      + '<b style="font-size:13px;color:#555">手机号登录（一部手机用这个）</b>'
      + '<input id="phone_num" type="tel" inputmode="numeric" autocomplete="tel" maxlength="11" placeholder="请输入 11 位手机号" style="width:100%;box-sizing:border-box;margin-top:8px;padding:11px 12px;font-size:16px;border:1px solid #ddd;border-radius:9px;-webkit-user-select:text;user-select:text">'
      + '<div style="display:flex;gap:8px;margin-top:8px">'
      + '<input id="phone_code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="短信验证码" style="flex:1;min-width:0;padding:11px 12px;font-size:16px;border:1px solid #ddd;border-radius:9px;-webkit-user-select:text;user-select:text">'
      + '<button class="about-btn" id="btn_send_code" type="button" onclick="sendPhoneCode()" style="white-space:nowrap;padding:0 14px">获取验证码</button></div>'
      + '<button class="about-btn primary" type="button" onclick="submitPhoneLogin()" style="width:100%;margin-top:8px">✔ 登录</button>'
      + '<div id="phone_tip" style="font-size:12px;color:#C0392B;margin-top:6px;min-height:17px"></div>'
      + '</div>'
    );
    body.innerHTML = '<p style="color:#666;font-size:13px;margin:0 0 12px">登录后手机、平板每 5 分钟自动同步；未登录时数据只存在本机浏览器。</p>'
      + phoneBlock
      + '<div class="dlg-actions" style="grid-template-columns:1fr'+(iosHome?'':' margin-top:8px')+'">'
      + '<button class="about-btn'+(iosHome?' primary':'')+'" onclick="signIn()" style="min-height:48px">微信扫码登录（需另一台设备扫码）</button></div>'
      + '<p style="font-size:11px;color:#aaa;line-height:1.6;margin-top:8px">版本 '+APP_VERSION+(iosHome?' · 一部手机想登录：在微信里打开本页，用手机号验证码登录。':' · 微信里打开本页可直接打字登录。')+'</p>';
  }
}

async function manualSync(){ await syncAll(); renderSyncDlg(); }

/* 首次启用：把本机全部错字上传（即使云端已有旧副本，也以本机为准） */
async function uploadAll(){
  if(!SYNC_SESSION) return;
  if(!confirm('把本机全部 '+DATA.length+' 个错字上传到云端？云端同名字（同 uid）会被本机版本覆盖。')) return;
  const now = Date.now();
  (DATA||[]).forEach(x=>{ x.updated_ms = Math.max(now, x.updated_ms||0); });
  localStorage.setItem(KEY, JSON.stringify(DATA));
  await pushLocal(DATA, true);
  renderSyncDlg(); alert('已上传 '+DATA.length+' 个错字');
}

/* 用云端覆盖本机（用户明确选择时才执行） */
async function downloadAll(){
  if(!SYNC_SESSION) return;
  if(!confirm('用云端数据覆盖本机？本机未被上传的改动会丢失，建议先导出备份。')) return;
  await pullCloud(true);
  renderAll(); renderSyncDlg(); alert('已从云端恢复 '+DATA.length+' 个错字');
}

/* ---------- 逐字合并同步引擎 ---------- */
function payloadOf(x){
  return {
    char:x.char||'', pinyin:x.pinyin||'', word:x.word||'', comp:x.comp||'', struct:x.struct||'',
    strokes:x.strokes||0, etype:x.etype||'', level:x.level||0, streak:x.streak||0,
    graduated:x.graduated===true, due:x.due||'', hist:Array.isArray(x.hist)?x.hist:[]
  };
}

/* 合并云端行到 DATA（纯计算，无网络/无状态），供 pullCloud 与并发 syncAll 复用 */
function applyCloudRows(rows, force){
    // 待删除的 uid 即使被并发 SELECT 读到旧行，也不能重新合回本机（防删字复活）
    const pendingDeleted = force ? new Set() : new Set((syncMeta().deletedUids)||[]);  // 强制覆盖时忽略本机墓碑，完整恢复云端
    rows = (rows||[]).filter(r=>!(r && pendingDeleted.has(r.uid)));
    const cloudMap = {};
    rows.forEach(r=>{ if(r && r.uid && !r.deleted) cloudMap[r.uid] = r; });
    let changed = false;

    if(force){
      DATA = rows.filter(r=>r && !r.deleted).map(r=>{
        const p = r.payload||{};
        return { id:(p.id||uidToId(r.uid)), uid:r.uid, char:p.char||'', pinyin:p.pinyin||'', word:p.word||'',
          comp:p.comp||'', struct:p.struct||'', strokes:p.strokes||0, etype:p.etype||'',
          level:p.level||0, streak:p.streak||0, graduated:p.graduated===true || (p.streak||0)>=GRAD_AFTER,
          due:p.due||'', hist:mergeHist([], p.hist), updated_ms:r.updated_ms||0 };
      });
      changed = true;
    }else{
      DATA.forEach(x=>{
        if(!x.uid) x.uid = 'c'+x.id;
        const r = cloudMap[x.uid]; if(!r) return;
        const rm = r.updated_ms||0, lm = x.updated_ms||0;
        if(rm > lm){
          const p = r.payload||{};
          const merged = {
            id:x.id, uid:x.uid, char:p.char||'', pinyin:p.pinyin||'', word:p.word||'',
            comp:p.comp||'', struct:p.struct||'', strokes:p.strokes||0, etype:p.etype||'',
            level:p.level||0, streak:p.streak||0, graduated:p.graduated===true || (p.streak||0)>=GRAD_AFTER,
            due:p.due||'', hist:mergeHist(x.hist, p.hist), updated_ms:rm
          };
          Object.keys(merged).forEach(k=>{ x[k]=merged[k]; });
          changed = true;
        }else if(rm === lm && lm > 0){
          const h = mergeHist(x.hist, (r.payload||{}).hist);
          if(h.length !== (x.hist||[]).length){ x.hist = h; changed = true; }
        }
      });
      // 云端有、本机没有的字 → 补进来
      const localUids = {}; DATA.forEach(x=>localUids[x.uid]=true);
      rows.forEach(r=>{
        if(!r || r.deleted || !r.uid || localUids[r.uid]) return;
        const p = r.payload||{};
        DATA.push({ id:uidToId(r.uid), uid:r.uid, char:p.char||'', pinyin:p.pinyin||'', word:p.word||'',
          comp:p.comp||'', struct:p.struct||'', strokes:p.strokes||0, etype:p.etype||'',
          level:p.level||0, streak:p.streak||0, graduated:p.graduated===true || (p.streak||0)>=GRAD_AFTER,
          due:p.due||'', hist:mergeHist([], p.hist), updated_ms:r.updated_ms||0 });
        changed = true;
      });
    }
    return changed;
}

/* 下载包装：拉取 + 合并 + 收尾状态 */
async function pullCloud(force){
  if(!SYNC_SESSION || syncing) return;
  syncing = true;
  try{
    setSyncUI('syncing');
    const cloud = getCloud();
    const { data, error } = await cloud.database.from(SYNC_TABLE).select('uid,payload,updated_ms,deleted');
    if(error) throw error;
    const rows = Array.isArray(data) ? data : [];
    const changed = applyCloudRows(rows, force);
    if(changed || force){ localStorage.setItem(KEY, JSON.stringify(DATA)); renderDataOnly(); }
    setSyncMeta(force ? { last: Date.now(), deletedUids: [] } : { last: Date.now() });
    setSyncUI('done', new Date().toLocaleTimeString());   // force 也要复位，否则"用云端覆盖"后一直显示同步中
  }catch(e){
    console.warn('pullCloud', e);
    setSyncUI('error');
  }finally{
    syncing = false;
    if(force) needPush = false;   // 用云端覆盖：本机未上传改动按用户确认丢弃
    else flushDeferredPush();
  }
}

function uidToId(uid){
  const n = parseInt(String(uid).replace(/^c/,''),10);
  let id = isNaN(n) ? Date.now() + Math.floor(Math.random()*1000) : n;
  // 避免与本机已有 id 冲突（本机新字用 Date.now()，云端老字用 c+小序号）
  while(DATA.some(x=>x.id===id)){ id++; }
  return id;
}

/* hist 合并：以 日期+对错 为键去重，保留两边所有打卡记录 */
function mergeHist(a, b){
  const out = [], seen = {};
  [].concat(Array.isArray(a)?a:[], Array.isArray(b)?b:[]).forEach(h=>{
    if(!h) return;
    const key = (h.d||h.date||'') + '|' + (h.ok===true||h.ok===1 ? '1':'0');
    if(seen[key]) return;
    seen[key] = true; out.push(h);
  });
  return out.sort((x,y)=> String(x.d||x.date||'').localeCompare(String(y.d||y.date||'')));
}

/* 构造上传行（纯计算，无网络/无状态） */
function buildPushRows(d){
  const now = Date.now();
  const deletedUids = (syncMeta().deletedUids)||[];
  let dirty = false;
  const rows = (d||[]).map(x=>{
    if(!x.uid){ x.uid = 'c'+x.id; dirty = true; }
    if(!x.updated_ms){ x.updated_ms = now; dirty = true; }
    return { uid:x.uid, payload:payloadOf(x), updated_ms:x.updated_ms, deleted:false };
  });
  if(dirty) localStorage.setItem(KEY, JSON.stringify(d||[]));   // 时间戳/uid 只生成一次，避免每轮重复全量 upsert
  deletedUids.forEach(u=>{ rows.push({ uid:u, payload:{}, updated_ms:now, deleted:true }); });
  return rows;
}
/* 网络上传：一次 upsert 全部（原 5 条一批串行 → 并发单次），大幅减少往返 */
async function pushRowsNet(rows){
  if(!rows.length) return;
  const cloud = getCloud();
  if(!cloud) return;
  const BATCH = 100;   // 家庭数据量远小于此，通常一次请求搞定
  for(let i=0;i<rows.length;i+=BATCH){
    const { error } = await cloud.database.from(SYNC_TABLE).upsert(rows.slice(i,i+BATCH), { onConflict:'owner_id,uid' });
    if(error) throw error;
  }
}
/* 上传包装 */
async function pushLocal(d, force){
  if(!SYNC_SESSION) return;
  if(syncing){ needPush = true; return; }
  const rows = buildPushRows(d);
  if(!rows.length) return;
  syncing = true;
  try{
    setSyncUI('syncing');
    await pushRowsNet(rows);
    setSyncMeta({ last: Date.now(), deletedUids: [] });
    setSyncUI('done', new Date().toLocaleTimeString());
  }catch(e){
    console.warn('pushLocal', e);
    setSyncUI('error');
  }finally{
    syncing = false;
    flushDeferredPush();
  }
}

/* ---------- 并发同步：启动时读+写同时发出，一次往返完成（保持登录后立即同步） ---------- */
async function syncAll(){
  if(!SYNC_SESSION) return;
  if(syncing){ needPush = true; return; }
  syncing = true;
  setSyncUI('syncing');
  try{
    const cloud = getCloud();
    if(!cloud) throw new Error('云组件未加载');
    // 数据快照：上传用当前本地状态，不受随后 pull 合并影响
    const rows = buildPushRows(DATA.slice());
    // 读（SELECT）与写（UPSERT）并发发起，不再串行等待
    const readP = cloud.database.from(SYNC_TABLE).select('uid,payload,updated_ms,deleted');
    const writeP = rows.length ? pushRowsNet(rows) : Promise.resolve();
    const [readRes] = await Promise.all([readP, writeP]);
    if(readRes && readRes.error) throw readRes.error;
    const rowsIn = Array.isArray(readRes && readRes.data) ? readRes.data : [];
    const changed = applyCloudRows(rowsIn, false);
    if(changed){ localStorage.setItem(KEY, JSON.stringify(DATA)); renderDataOnly(); }
    setSyncMeta({ last: Date.now(), deletedUids: [] });
    setSyncUI('done', new Date().toLocaleTimeString());
  }catch(e){
    console.warn('syncAll', e);
    setSyncUI('error');
  }finally{
    syncing = false;
    flushDeferredPush();
  }
}

/* 删除时记录墓碑 uid，下次上传时通知云端删除 */
function tombstone(uid){
  if(!uid) return;
  const m = syncMeta();
  const arr = m.deletedUids || [];
  if(arr.indexOf(uid)<0) arr.push(uid);
  setSyncMeta({ deletedUids: arr });
}

/* ---------- 状态机：批改（艾宾浩斯六轮制） ---------- */
function dots(n){ n=Math.max(0,Math.min(n,GRAD_AFTER)); return '<span style="color:#1D9E75;letter-spacing:1px">'+'●'.repeat(n)+'</span>'+'<span style="color:#ccc;letter-spacing:1px">'+'○'.repeat(GRAD_AFTER-n)+'</span>'; }
function markResult(id, ok){
  const it = DATA.find(x=>x.id===id); if(!it) return;
  it.hist.push({d:todayStr(), ok:ok});
  if(ok){
    it.streak++;
    if(it.level>0) it.level--;                       // 记忆每巩固一轮，支架撤一级
    if(it.streak>=GRAD_AFTER){ it.graduated=true; it.due=todayStr(3650); }  // 毕业进长期记忆
    else it.due = todayStr(INTERVALS[Math.min(it.streak-1, INTERVALS.length-1)]);
  }else{
    it.level = Math.min(it.level+1, 3);              // 遗忘→支架加回
    it.streak = 0;                                   // 记忆周期重置，回第1轮
    it.graduated = false;
    it.due = todayStr(1);
  }
  it.updated_ms = Date.now();
  save(DATA); renderDataOnly();
}

/* ---------- 今日练习 ---------- */
function dueList(){ return DATA.filter(x=>x.due<=todayStr()); }
function renderToday(){
  const due = dueList().sort((a,b)=>a.level-b.level);
  const tb = document.getElementById('topbar_due');
  if(tb) tb.innerHTML = due.length ? '今日待练 <b>'+due.length+'</b> 字' : '今日 ☺ 无到期';
  let h = '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;flex-wrap:wrap">'
    + '<b>今天要练的字（'+due.length+' 个）</b>'
    + '<div><button class="btn-primary" style="padding:9px 18px;font-size:13px" onclick="openSheet()">🖨 生成今日练习纸</button></div></div>';
  if(!due.length) h += '<p style="font-size:13px;color:#888;padding:10px 0">今天没有到期的字，休息一天 ☺</p>';
  due.forEach(it=>{
    h += '<div class="due-char">'
      + '<div class="bigchar">'+esc(it.char)+'</div>'
      + '<div class="meta"><div class="py">'+esc(it.pinyin)+'　<span style="color:#444">'+esc(it.word)+'</span></div>'
      + '<div class="info"><span class="lv lv'+it.level+'">'+LV[it.level]+'</span>'
      + '错因：'+esc(it.etype)+'　·　艾宾浩斯 '+(ROUND_LABEL[Math.min(it.streak||0, GRAD_AFTER-1)])+'　'+dots(it.streak||0)+'　·　到期 '+esc(String(it.due||'').slice(5))+'</div></div>'
      + '<div class="btns"><button class="b-ok" onclick="markResult('+it.id+',true)">✔ 写对了</button>'
      + '<button class="b-no" onclick="markResult('+it.id+',false)">✘ 写错了</button></div>'
      + '</div>';
  });
  h += '</div><p class="noprint-tip">练习纸可打印成 A4，也可复制链接发给家人；写完在这里逐字批改。</p>';
  document.getElementById('today').innerHTML = h;
}

/* ---------- 错字本 ---------- */
function renderManage(){
  let h = '<div class="card"><b>新增错字</b><form class="addf" onsubmit="return addChar(event)" style="margin-top:8px">'
    + f('字','char',4,'ch') + f('拼音','pinyin',6,'py') + f('词语','word',8,'wd') + sel('错因','etype')
    + f('部件提示(如:矛 + 木)','comp',14,'cp') + f('结构','struct',6,'st') + f('笔画数','strokes',2,'sk','number')
    + '<div class="pri" style="text-align:right"><button class="btn-primary" style="padding:10px 24px;font-size:14px">＋ 添加</button></div>'
    + '</form></div><div id="managelist"></div>';
  document.getElementById('manage').innerHTML = h;
  renderManageList();
  function f(lb,name,ml,id,type){ return '<div><label>'+lb+'</label><input id="f_'+id+'" name="'+name+'" maxlength="'+ml+'"'+(type?' type="'+type+'"':'')+(name==='char'?' required style="font-family:KaiTi,楷体;font-size:16px"':'')+'></div>'; }
  function sel(lb,name){ return '<div><label>'+lb+'</label><select id="f_et" name="'+name+'">'
    + ['部件缺失','形近混淆','同音别字','笔顺/结构','其他'].map(x=>'<option>'+x+'</option>').join('')
    + '</select></div>'; }
}
function addChar(e){
  e.preventDefault();
  const v = id=>document.getElementById('f_'+id).value.trim();
  const ch = v('ch');
  if(!/^[\u4e00-\u9fa5]$/.test(ch)){ alert('「字」请只填一个汉字'); return false; }
  if(DATA.some(x=>x.char===ch)){ if(!confirm('「'+ch+'」已在错字本中。重复添加会产生两条记录，仍要添加吗？\n（可在「全部错字」里点「去除重复」合并）')) return false; }
  DATA.push(normalizeItem({ id:Date.now(), char:ch, pinyin:v('py')||'', word:v('wd')||'', comp:v('cp')||'',
    struct:v('st')||'', strokes:v('sk'), etype:document.getElementById('f_et').value,
    level:0, streak:0, due:todayStr(), hist:[] }));
  save(DATA); renderAll(); return false;
}
function delChar(id){
  if(confirm('确定删除这个错字吗？')){
    const it = DATA.find(x=>x.id===id);
    if(it) tombstone(it.uid || ('c'+it.id));
    DATA = DATA.filter(x=>x.id!==id); save(DATA); renderDataOnly();
  }
}
/* 一键清空全部错字：二次确认 + 建议先备份，防误删 */
function clearAllChars(){
  if(!DATA.length) return;
  if(!confirm('⚠️ 即将清空全部 '+DATA.length+' 个错字！\n\n复习进度会一起删除，无法撤销。建议先到「说明」页导出数据备份。\n\n确定要继续吗？')) return;
  const ans = window.prompt('为防止误操作，请输入「清空」两个字确认（输入其他内容将取消）：');
  if((ans||'').trim() !== '清空'){ alert('已取消，未删除任何错字。'); return; }
  DATA.forEach(x=>tombstone(x.uid || ('c'+x.id)));
  DATA = []; save(DATA); renderAll();
}
/* 按汉字去重（纯计算，便于测试）：同字合并为一条，保留进度最靠前/信息最全的一条 */
function dedupeItems(list){
  const groups = {};
  (list||[]).forEach(x=>{ const k = x.char||''; (groups[k] = groups[k]||[]).push(x); });
  const mainOf = {}, tombstones = [];
  let mergedGroups = 0, removed = 0;
  Object.keys(groups).forEach(k=>{
    const g = groups[k];
    if(g.length<=1) return;
    mergedGroups++;
    const infoScore = x => ['pinyin','word','comp','struct','etype'].filter(f=>(x[f]||'').trim()).length + (x.strokes?1:0);
    const sorted = g.slice().sort((a,b)=>{
      if(!!b.graduated !== !!a.graduated) return (b.graduated?1:0)-(a.graduated?1:0);
      if((b.streak||0)!==(a.streak||0)) return (b.streak||0)-(a.streak||0);
      if((b.level||0)!==(a.level||0)) return (b.level||0)-(a.level||0);
      return infoScore(b)-infoScore(a);
    });
    const main = Object.assign({}, sorted[0]);
    let hist = [];
    g.forEach(x=>{ hist = mergeHist(hist, x.hist); });       // 打卡历史全部合并，不丢记录
    main.hist = hist;
    main.streak = Math.max.apply(null, g.map(x=>x.streak||0));
    main.level  = Math.max.apply(null, g.map(x=>x.level||0));
    main.graduated = g.some(x=>x.graduated) || main.streak>=GRAD_AFTER;
    const dues = g.map(x=>x.due).filter(Boolean).sort();
    main.due = dues[0] || todayStr();                        // 取最早到期，避免漏复习
    ['pinyin','word','comp','struct','etype'].forEach(f=>{
      const best = sorted.find(x=>(x[f]||'').trim());
      if(best) main[f] = best[f];
    });
    if(!main.strokes){ const s=g.find(x=>x.strokes); if(s) main.strokes=s.strokes; }
    main.updated_ms = Math.max.apply(null, g.map(x=>x.updated_ms||0)) || Date.now();
    main.uid = main.uid || ('c'+main.id);
    mainOf[k] = main;
    g.forEach(x=>{ const u=x.uid||('c'+x.id); if(u && u!==main.uid) tombstones.push(u); });
    removed += g.length-1;
  });
  const out = [], seen = {};
  (list||[]).forEach(x=>{                                    // 保留原有顺序，主记录放在首次出现处
    const k = x.char||'';
    if(seen[k]) return;
    seen[k] = true;
    out.push(mainOf[k] || x);
  });
  return { items: out, tombstones, mergedGroups, removed };
}
/* 错字本去重入口：确认后合并，多余项打墓碑同步删除云端 */
function dedupeChars(){
  const r = dedupeItems(DATA);
  if(!r.mergedGroups){ alert('没有发现重复的错字。'); return; }
  if(!confirm('发现 '+r.mergedGroups+' 组重复错字，共 '+r.removed+' 条多余记录。\n\n将合并复习进度和打卡记录，每组只保留一个。确定继续吗？')) return;
  r.tombstones.forEach(tombstone);
  DATA = r.items; save(DATA); renderAll();
  alert('已合并 '+r.mergedGroups+' 组，删除 '+r.removed+' 条多余记录。复习进度已保留，云端会同步更新。');
}
function setLevel(id,lv){
  const it=DATA.find(x=>x.id===id); if(!it) return;
  it.level=+lv; it.streak=0; it.graduated=false; it.due=todayStr();   // 手动调级视为重新开始练习
  it.updated_ms=Date.now(); save(DATA); renderDataOnly();
}

/* ---------- 统计 ---------- */
function renderStats(){
  const byE = {}; DATA.forEach(x=>byE[x.etype]=(byE[x.etype]||0)+1);
  const right = DATA.reduce((s,x)=>s+(x.hist||[]).filter(r=>r.ok).length,0);
  const wrong = DATA.reduce((s,x)=>s+(x.hist||[]).filter(r=>!r.ok).length,0);
  const grads = DATA.filter(x=>x.graduated).length;
  const inTraining = DATA.length - grads;
  let h = '<div class="card"><b>整体</b><div style="margin-top:8px">'
    + '<span class="stat">在练错字 <b>'+inTraining+'</b></span>'
    + '<span class="stat">🎓 已进长期记忆 <b style="color:#1D9E75">'+grads+'</b></span>'
    + '<span class="stat">累计写对 <b style="color:#3B6D11">'+right+'</b></span>'
    + '<span class="stat">累计写错 <b style="color:#A32D2D">'+wrong+'</b></span>'
    + '<span class="stat">正确率 <b>'+(right+wrong?Math.round(right*100/(right+wrong)):0)+'%</b></span>'
    + '</div></div>';
  h += '<div class="card"><b>错因分布</b><div style="margin-top:8px">'
    + Object.entries(byE).map(([k,v])=>'<span class="stat">'+esc(k)+' <b>'+v+'</b></span>').join('')
    + '</div><p style="font-size:12px;color:#888;margin-top:6px">错因集中在"部件缺失"→ 说明是音→形提取问题，练部件比抄整字有效。</p></div>';
  h += '<div class="card"><b>每个字的记忆进度</b><table style="margin-top:6px"><tr><th>字</th><th>支架级</th><th>艾宾浩斯轮次</th><th>状态</th></tr>';
  DATA.forEach(it=>{
    h += '<tr><td style="font-family:KaiTi,楷体;font-size:18px">'+esc(it.char)+'</td><td>'+LV[it.level]+'</td>'
      + '<td>'+(it.graduated?'🎓 全部 6 轮完成':dots(it.streak)+' <span style="font-size:11px;color:#777">'+ROUND_LABEL[Math.min(it.streak||0,GRAD_AFTER-1)]+'</span>')+'</td>'
      + '<td>'+(it.graduated?'<span style="color:#1D9E75">长期记忆</span>':(it.due<=todayStr()?'<span style="color:#BA7517">待练</span>':'巩固中'))+'</td></tr>';
  });
  h += '</table></div>';
  document.getElementById('stats').innerHTML = h;
}

/* ---------- 练习纸 ---------- */
function hintOf(it){
  if(it.level===0) return '<span class="gd">第 1 格照浅灰字描，再空手写 3 个</span>';
  if(it.level===1) return esc(it.char)+' ＝ <b>'+esc(it.comp)+'</b>　<span class="gd">（先读部件，再写整字）</span>';
  if(it.level===2) return '<span class="gd">'+esc(it.struct||'')+' · '+(it.strokes||'?')+' 画</span>';
  return '<span class="gd">只看拼音默写</span>';
}
/* 练习纸数据打包进 URL（分享后对方无需本地数据也能生成同一张纸） */
function packSheet(due, date){
  const rows = due.map(it=>[it.char,it.pinyin,it.word,it.comp,it.struct,it.strokes,it.level,it.etype]);
  const raw = JSON.stringify({ d:date||todayStr(), r:rows });
  return btoa(unescape(encodeURIComponent(raw)));   // 中文安全 base64
}
function unpackSheet(code){
  try{
    const o = JSON.parse(decodeURIComponent(escape(atob(code))));
    const items = (o.r||[]).map((r,i)=>normalizeItem({ id:i+1, char:r[0], pinyin:r[1], word:r[2], comp:r[3], struct:r[4], strokes:r[5], level:r[6], etype:r[7] }));
    return { date:o.d||'', items:items };
  }catch(e){ return null; }
}
function buildSheet(items, date){
  const due = (items && items.length) ? items : dueList().sort((a,b)=>a.level-b.level);
  if(!due.length){ alert('今天没有到期的字'); return false; }
  const day = date || todayStr();
  let h = '<div class="shead"><h2>每日错字练习</h2><div class="sd">日期：'+esc(day)+'　姓名：＿＿＿＿　支架级随掌握程度自动调整</div></div>';
  due.forEach(it=>{
    h += '<div class="grp"><div class="ghint"><span class="py">'+esc(it.pinyin)+'</span>　<b style="font-size:13pt">'+esc(it.word)+'</b>'
      + '　'+hintOf(it)+'</div><div class="cells">';
    for(let i=0;i<4;i++){
      h += '<div class="cell">'+(it.level===0&&i===0?'<span class="trace">'+esc(it.char)+'</span>':'')+'</div>';
    }
    h += '</div></div>';
  });
  h += '<div class="noprint-tip" style="text-align:center">写完后拍照发回，或回到错字本逐字批改</div>';
  document.getElementById('sheet').innerHTML = h;
  return true;
}
/* 工具条：返回 / 复制分享链接（打印时隐藏） */
function renderSheetBar(code){
  let bar = document.getElementById('sheetbar');
  if(!bar){ bar = document.createElement('div'); bar.id='sheetbar'; bar.className='sheetbar noprint';
            document.body.insertBefore(bar, document.getElementById('sheet')); }
  // 修复：exitSheet() 会把工具条设为 display:none，再次打开必须恢复显示，否则返回按钮消失
  bar.style.display = '';
  bar.innerHTML = '<span class="sb-title">📄 今日练习纸 · A4</span>'
    + '<span class="sb-tip">分享链接已含练习内容，对方打开即可打印</span>'
    + '<span class="sb-acts">'
    + '<button class="sb-back" onclick="exitSheet()">← 返回错字本</button>'
    + '<button class="sb-copy" onclick="copySheetLink()">🔗 分享 / 复制链接</button>'
    + '</span>';
  bar.dataset.code = code||'';
}
function exitSheet(){
  document.body.classList.remove('sheetmode');
  const bar = document.getElementById('sheetbar'); if(bar) bar.style.display='none';
  const back = new URL(location.href);
  back.searchParams.delete('sheet'); back.searchParams.delete('d');   // 保留 sharecode
  history.replaceState(null,'',back.toString());
  // 分享链接打开时应用未初始化，退出时补一次初始化
  if(!window.__appReady){
    document.querySelectorAll('.tab-bar .tab-btn').forEach(b=>{ b.onclick = ()=>activateTab(b.dataset.t); });
    renderAll(); renderScan();
    window.__appReady = true;
  }
  activateTab('today');
}
function sheetShareUrl(code){
  const u = new URL(location.href);
  u.searchParams.set('sheet','1');                 // 保留 sharecode 等原有参数
  if(code) u.searchParams.set('d',code); else u.searchParams.delete('d');
  u.searchParams.delete('tab');
  return u.toString();
}
function sheetToast(msg){
  let t = document.getElementById('sheettoast');
  if(!t){ t = document.createElement('div'); t.id='sheettoast'; t.className='noprint'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._tm); t._tm = setTimeout(()=>t.classList.remove('show'), 2600);
}
function showSheetModal(title, bodyHtml){
  let m = document.getElementById('sheetmodal');
  if(!m){ m = document.createElement('div'); m.id='sheetmodal'; m.className='sheetmodal noprint'; document.body.appendChild(m); }
  m.innerHTML = '<div class="sm-box"><div class="sm-title">'+esc(title)+'</div><div class="sm-body">'+bodyHtml+'</div>'
    + '<button class="sm-close" onclick="closeSheetModal()">知道了</button></div>';
  m.classList.add('show');
}
function closeSheetModal(){ const m=document.getElementById('sheetmodal'); if(m) m.classList.remove('show'); }

/* 分享/复制：iOS Safari 的 clipboard API 常静默失败，改用「系统分享面板 → 剪贴板 → 手动选中」三级兜底 */
async function copySheetLink(){
  const bar = document.getElementById('sheetbar');
  const code = bar ? bar.dataset.code : '';
  const url = sheetShareUrl(code);
  // 1) 系统分享面板：iOS/微信内置浏览器都支持，可直接发微信、信息或选「拷贝」
  if(navigator.share){
    try{
      await navigator.share({ title:'每日错字练习', text:'打开即可打印这张练习纸', url:url });
      return;
    }catch(e){ if(e && e.name==='AbortError') return; }  // 用户主动取消
  }
  // 2) 剪贴板 API（https 下可用）
  try{
    if(navigator.clipboard && window.isSecureContext){
      await navigator.clipboard.writeText(url);
      sheetToast('链接已复制，发给家人即可');
      return;
    }
  }catch(e){}
  // 3) 手动兜底：弹出可长按选中的链接文本框
  showSheetModal('复制分享链接',
    '<p style="color:#666;font-size:13px;margin:0 0 10px;line-height:1.6">点一下下面的链接会自动全选，再点「拷贝」即可，发给家人打开这张练习纸。</p>'
    + '<textarea id="sheetlinkbox" readonly onclick="this.focus();this.select()" style="width:100%;height:86px;font-size:12px;padding:9px;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;line-height:1.5;color:#333;background:#fafafa;-webkit-user-select:text;user-select:text"></textarea>');
  const box = document.getElementById('sheetlinkbox');
  if(box){ box.value = url; try{ box.focus(); box.setSelectionRange(0, url.length); }catch(e){} }
}

function openSheet(){
  const due = dueList().sort((a,b)=>a.level-b.level);
  if(!due.length){ alert('今天没有到期的字'); return; }
  const code = packSheet(due, todayStr());
  document.body.classList.add('sheetmode');
  buildSheet(due, todayStr());
  renderSheetBar(code);
  history.replaceState(null,'',sheetShareUrl(code));
  window.scrollTo(0,0);
}

/* ---------- 导入导出 ---------- */
function exportData(){
  const blob = new Blob([JSON.stringify(DATA,null,1)],{type:'application/json'});
  const a = document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='错题本数据-'+todayStr()+'.json'; a.click();
}
function importData(inp){
  const f = inp.files[0]; if(!f) return;
  const r = new FileReader();
  r.onload = ()=>{ try{ const v=JSON.parse(r.result); if(Array.isArray(v)){ DATA=v.map(normalizeItem); save(DATA); renderAll(); alert('导入成功'); } }catch(e){ alert('文件格式不对'); } };
  r.readAsText(f);
}

/* ---------- 拍照识错（AI 视觉识别） ---------- */
const CLOUD_CONFIG = {
  endpoint: 'https://cuotiben-62421.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_lRLUsp3zRaa2koLXfaPk2g_1pDFw17IZoqEpL4Bg42WMPFlKgqTSxHm'
};
const SYNC_TABLE = 'errorbook_items';
const SYNC_META_KEY = 'errorbook_sync_meta_v1';
let _cloud = null;
function getCloud(){
  if(!_cloud && window.WorkBuddyCloud){
    _cloud = WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: CLOUD_CONFIG.endpoint,
      oauthRelayBaseUrl: CLOUD_CONFIG.oauthRelayBaseUrl,
      publishableKey: CLOUD_CONFIG.publishableKey
    });
  }
  return _cloud;
}
/* 常用字带调拼音表（GB2312 一级字库 3755 字，默认读音优先）：用于交叉校验 AI 给出的字/拼音是否匹配。
   格式 "音节:同音字串|…"；多音字会出现在多个音节下。 */
const PINYIN_TABLE = 'a:啊阿呵|ā:阿啊呵|āi:埃挨哎唉哀|ái:皑癌挨呆|ǎi:蔼矮唉乃奇|ài:艾碍爱隘唉|ān:鞍氨安厂广盒|ǎn:俺|àn:按暗岸胺案干|āng:肮|áng:昂仰|àng:盎|āo:凹熬棍|áo:敖熬翱傲嚣|ǎo:袄|ào:傲奥懊澳敖|bā:芭捌扒叭笆八疤巴吧|ba:吧叭罢|bá:拔跋八湃|bǎ:靶把|bà:耙坝霸罢爸靶把伯|bái:白拜|bǎi:柏百摆佰伯|bài:败拜稗扒啡排派|bān:斑班搬扳般颁卑彬|bǎn:板版般|bàn:扮拌伴瓣半办绊辨|bāng:邦帮梆彭|bǎng:榜膀绑|bàng:棒磅蚌镑傍谤榜膀旁|bāo:苞胞包褒剥炮|bō:剥玻菠播拨钵波拔般脖番潘|báo:薄雹|bǎo:保堡饱宝呆|bào:抱报暴豹鲍爆刨袍曝瀑|bēi:杯碑悲卑背波|běi:北|bèi:辈背贝钡倍狈备惫焙被拔跋北葡菩|bēn:奔本|běn:苯本|bèn:笨奔夯体|bēng:崩绷榜傍旁抨平|béng:甭|bèng:泵蹦迸蚌绷|bī:逼幅|bí:鼻|bǐ:比鄙笔彼卑肥|bì:碧蓖蔽毕毙毖币庇痹闭敝弊必壁臂避陛卑被比辟波佛拂服虑秘泌脾瞥|pì:辟僻屁譬被拂副脾扑|biān:鞭边编扁便|biǎn:贬扁辨封|biàn:便变卞辨辩辫遍|biāo:标彪膘苞漂|biǎo:表|biē:鳖憋蔽瘪撇|bié:别捌扒拔秘|biě:瘪|bīn:彬斌濒滨宾份|bìn:摈|bīng:兵冰并屏|bǐng:柄丙秉饼炳屏|bìng:病并丙拼平屏|bó:博勃搏铂箔伯帛舶脖膊渤驳白柏百薄暴爆泊簿佛服募怕拍跑魄菩蒲瀑|pō:泊坡泼颇朴|bǔ:捕哺补堡卜|bo:卜|bù:埠不布步簿部怖薄附埔|cā:擦蔡拆|cāi:猜|cái:裁材才财|cǎi:睬踩采彩|cài:菜蔡采|cān:餐参|cán:蚕残惭|cǎn:惨|càn:灿掺|cāng:苍舱仓沧|cáng:藏|cāo:操糙澡造|cáo:槽曹|cǎo:草|cè:厕策侧册测赦栅|céng:层曾蹭僧增|cèng:蹭|chā:插叉碴差接捷喳|chá:茬茶查碴搽察叉斜|chà:岔差诧叉刹|chāi:拆差搓|chái:柴豺查|chān:搀掺苫兔沾|chán:蝉馋谗缠单厘|chǎn:铲产阐|chàn:颤|chāng:昌猖倡|chǎng:场厂敞淌|cháng:尝常偿肠场长尚裳倘|zhǎng:长掌涨|chàng:畅唱倡昌淌|chāo:超抄钞吵绰剿|cháo:朝嘲潮巢|chǎo:吵炒超抄|chē:车|chě:扯尺|chè:撤掣彻澈拆池斥宅|chēn:郴|chén:臣辰尘晨忱沉陈趁橙帘沈填湛枕|chèn:趁衬称疹|chēng:撑称秤净棱|chéng:城橙成呈乘程惩澄诚承盯盛趟醒|chěng:逞骋呈|chèng:秤敞称|chī:吃痴离抬|chí:持池迟弛驰茬匙莉蛇她提治|shi:匙殖|chǐ:耻齿侈尺哆拖移|chì:赤翅斥炽拆哆喜|chōng:充冲涌盅|chóng:虫崇茧酮种重烛|chǒng:宠|chōu:抽|chóu:酬畴踌稠愁筹仇绸|chǒu:瞅丑扭|chòu:臭|chū:初出|chú:橱厨躇锄雏滁除涂著助|chǔ:楚础储处柠|chù:矗搐触处畜硫淑絮祝|chuāi:揣|chuān:川穿|chuán:椽传船|chuǎn:喘|chuàn:串穿|chuāng:疮窗创葱囱|chuáng:幢床|chuǎng:闯|chuàng:创|chuī:吹炊|chuí:捶锤垂椎|chūn:春椿|chún:醇唇淳纯|chǔn:蠢春|chuō:戳|chuò:绰躇簇促淖醛|cī:疵差柴刺|cí:茨磁雌辞慈瓷词次司兹滋|cǐ:此|cì:刺赐次伺措|cōng:聪葱囱匆窗|cóng:从丛|còu:凑簇奏揍族|cū:粗|cù:醋簇促戚趣卒|cuān:蹿|cuàn:篡窜|cuī:摧崔催衰|cuì:脆瘁粹淬翠察体卒|cūn:村|cún:存蹲浚|cùn:寸|cuō:磋撮搓差最|cuò:措挫错摧昔|dā:搭瘩答塌塔|dá:达答瘩打胆迭|dǎ:打|dà:大|dāi:呆歹待|dǎi:歹傣逮|dài:戴带殆代贷袋待怠大逮毒隶|dān:耽担丹单郸冉湛|dǎn:掸胆担|dàn:旦氮但惮淡诞弹蛋忱担憾石潭蜒詹|dāng:当|dǎng:挡党|dàng:荡档当挡|dāo:刀|dǎo:捣蹈岛祷导倒道|dào:倒到稻悼道盗敦受陶|dé:德得登|de:的得底地|dēng:蹬灯登|děng:等|dèng:瞪凳邓橙澄蹬|dī:堤低滴的提|dí:迪敌笛狄涤翟嫡的逐|dǐ:抵底堤提|dì:地蒂第帝弟递缔逮的隶芍勺蹄|diān:颠掂滇甸拈|diǎn:碘点典|diàn:靛垫电佃店惦奠淀殿甸涎沾|diāo:碉叼雕凋刁刀敦|diào:掉吊钓调稠挑跳|diē:跌爹|dié:碟蝶迭谍叠跌涉踢至窒|dīng:丁盯叮钉灯|dǐng:顶鼎|dìng:锭定订奠钉汀|diū:丢|dōng:东冬|dǒng:董懂|dòng:动栋侗恫冻洞桐酮筒|dōu:兜都|dǒu:抖陡斗|dòu:斗豆逗痘读投逾|dū:督都堵|dú:毒犊独读顿|dǔ:堵睹赌杜肚|dù:杜镀肚度渡妒土宅|duān:端|duǎn:短|duàn:锻段断缎|duī:堆敦追|duì:兑队对敦|dūn:墩吨蹲敦俊|dùn:顿囤钝盾遁敦|duō:掇哆多|duó:夺度兑掇|duǒ:垛躲朵揣捶杂|duò:跺舵剁惰堕哆垛隋陀驮|é:蛾峨鹅俄额讹娥蛤哦|è:恶厄扼遏鄂饿啊隘胺歹邑|ēn:恩|ér:而儿|ěr:耳尔饵洱|èr:二贰|fā:发|fá:罚筏伐乏阀拔泛|fǎ:法|fà:珐发|fān:藩帆番翻潘|fán:樊矾钒繁凡烦藩帆番|fǎn:反返|fàn:范贩犯饭泛帆樊反|fāng:坊芳方妨放|fáng:肪房防妨坊方|fǎng:仿访纺方放|fàng:放|fēi:菲非啡飞匪|féi:肥裴|fěi:匪诽菲非|fèi:吠肺废沸费菲拂|fēn:芬酚吩氛分纷扮匪汾|fén:坟焚汾分盼|fěn:粉扮|fèn:奋份忿愤粪奔分焚|fēng:丰封枫蜂峰锋风疯烽蚌方|féng:逢冯缝|fèng:缝奉凤讽捧|fěng:讽泛|fú:佛扶拂辐幅氟符伏俘服浮涪福袱弗包沸夫咐还市|fǒu:否不|fū:夫敷肤孵不甫傅附|fǔ:甫抚辅俯釜斧腑府腐哺脯父莆|pú:脯莆葡菩蒲扶仆|fù:赴副覆赋复傅付阜父腹负富讣附妇缚咐伏服福怀仅|gá:噶嘎轧|gā:嘎胳夹咖|gāi:该骸核咳|gǎi:改|gài:概钙盖溉芥汽|gàn:干赣杆竿个|gān:甘杆柑竿肝干汗奸乾|gǎn:赶感秆敢杆竿捍|gāng:冈刚钢缸肛纲杠肮岗扛抗亢|gǎng:岗港|gāo:篙皋高膏羔糕咎|gǎo:搞镐稿浩|gào:告高膏|gē:哥歌搁戈鸽胳疙割咯格菏可屹|gé:革葛格阁隔噶搁胳蛤浩假|há:蛤虾|gè:铬个各介|gěi:给|gēn:根跟|gēng:耕庚羹更亢|gèng:更|gěng:埂耿梗颈邢硬|gōng:工攻功恭龚供躬公宫弓杠共红|gǒng:巩汞拱共磺|gòng:贡共供虹|gōu:钩勾沟苟拘句|gǒu:苟狗|gòu:垢构购够勾句|gū:辜菇咕箍估沽孤姑皋骨家枯|gǔ:鼓古蛊骨谷股沽滑贾角苦|gù:故顾固雇告估古|guā:刮瓜括舌|guǎ:剐寡|guà:挂褂|guāi:乖|guǎi:拐|guài:怪|guān:棺关官冠观纶|guǎn:管馆斡|guàn:罐惯灌贯串棺冠观果|guāng:光横恍|guǎng:广|guàng:逛光横|guī:瑰规圭硅归龟闺傀哇洼|guǐ:轨鬼诡癸祈桅|guì:桂柜跪贵刽炔概撅娃|gǔn:辊滚棍混卷|gùn:棍|guō:锅郭过活涡|guó:国郭唬|guǒ:果裹划|guò:过划|hā:哈蛤呵|hái:骸孩还咳|hǎi:海|hài:氦亥害骇|hān:酣憨甘|hán:邯韩含涵寒函汗|hǎn:喊罕厂嵌|hàn:翰撼捍旱憾悍焊汗汉感酣邯含涵罕|hāng:夯炕|háng:杭航肮吭行|háo:壕嚎豪毫貉皋号唬|hǎo:郝好|hào:耗号浩镐好|hē:呵喝哈荷苛|hé:荷菏核禾和何合盒阂河涸哈害貉揭渴洽蝎|hè:赫褐鹤贺格硅喝荷和何呼霍吓|hēi:嘿黑|hén:痕掀|hěn:很狠|hèn:恨|hēng:哼亨|héng:横衡恒行|hōng:轰烘哄|hǒng:哄|hóng:虹鸿洪宏弘红共汪|hóu:喉侯猴|hǒu:吼|hòu:厚候后侯|hū:呼乎忽糊戏|hú:瑚壶葫胡蝴狐糊湖弧核和|hǔ:虎唬许|hù:护互沪户雇糊虎苦芦羽|huā:花哗华化|huá:华猾滑敌哗划豁哇找|huà:画划化话华|huái:槐徊怀淮|huài:坏坯|huān:欢|huán:环桓还|huǎn:缓|huàn:换患唤痪豢焕涣宦幻灌皖眩援|huāng:荒慌芒|huáng:黄磺蝗簧皇凰惶煌横荒|huǎng:晃幌恍谎荒慌芒茫|huī:灰挥辉徽恢堕|huí:蛔回徊|huǐ:毁悔虫|huì:慧卉惠晦贿秽会烩汇讳诲绘涣毁溃|hūn:荤昏婚|hún:魂浑混昆捆|hùn:混棍昏|huō:豁呵火|huó:活和越|huǒ:伙火扮|huò:获或惑霍货祸和化豁|jī:击圾基机畸稽积箕肌饥激讥鸡姬缉隔迹绩汲几妓居期其棋奇倚|jì:迹绩蓟技冀季伎祭剂悸济寄寂计记既忌际妓继纪疵肌其齐系|jí:吉极棘辑籍集及急疾汲即嫉级脊藉革圾秸洁蜡揖|jǐ:挤几己给脊济纪|jiā:嘉枷夹佳家加茄咖挟|jiá:荚颊夹揩|jiǎ:贾甲钾假暇夏押|jià:稼价架驾嫁枷家假|jiān:歼监坚尖笺间煎兼肩艰奸缄喊渐溅沮浅咸|jiǎn:茧检柬碱硷拣捡简俭剪减煎前咸|jiàn:荐鉴践贱见键箭件健舰剑饯渐溅涧建监间煎槛|kǎn:槛坎砍|jiāng:僵姜将浆江疆|jiǎng:蒋桨奖讲|jiàng:匠酱降虹将浆疆强|jiāo:蕉椒礁焦胶交郊浇骄娇激教咬|jué:嚼攫抉掘倔爵觉决诀绝脚角撅狂屈蛙穴乙|jiǎo:搅铰矫侥脚狡角饺缴绞剿校妖咬|jiào:教酵轿较叫窖激嚼觉校|jiē:揭接皆秸街阶差担亥节结楷祖|jié:截劫节杰捷睫竭洁结概圾桔渴契|jú:桔菊局拱拘屈|jiě:解姐她|jiè:戒芥界借介疥诫届籍价解藉楷拾|jīn:巾筋斤金今津襟禁肋|jǐn:紧锦仅谨尽|jìn:进靳晋禁近烬浸劲金仅尽吟湛|jīng:荆兢茎睛晶鲸京惊精粳经青氏醒|jǐng:井警景颈睛|jìng:静境敬镜径痉靖竟竞净劲精经井|jiǒng:炯窘|jiū:揪究纠愁九救|jiǔ:玖韭久灸九酒|jiù:厩救旧臼舅咎就疚究|jū:鞠拘狙疽居驹车仇告沮据锯俱且蛆娶租|jǔ:咀矩举沮柜拘疽拒|jù:聚拒据巨具距踞锯俱句惧炬剧姐沮渠足|juān:捐鹃娟圈身|juàn:倦眷绢卷圈眩甄|juǎn:卷圈蕊|juē:撅|jūn:均菌钧军君龟旬匀|jùn:峻俊竣浚郡骏卷菌|kā:喀咖咯|kǎ:卡咯|kāi:开揩|kǎi:楷凯慨岂|kān:刊堪勘看|kàn:看喊坎嵌|kāng:康慷糠杭荒|káng:扛|kàng:抗亢炕杭康坑|kǎo:考拷烤|kào:靠搞|kě:坷可渴棵磕|kē:苛柯棵磕颗科呵坷|ké:壳咳|kè:克刻客课喀科可|kěn:肯啃垦恳狠|kēng:坑吭|kōng:空控|kǒng:恐孔空|kòng:控空腔|kōu:抠挎|kǒu:口|kòu:扣寇|kū:枯哭窟古掘挎圣|kǔ:苦|kù:酷库裤跨|kuā:夸跨|kuǎ:垮夸跨胯|kuà:挎跨胯夸|kuài:块筷侩快会魁傀|kuān:宽完|kuǎn:款棵|kuāng:匡筐框|kuáng:狂呈逛框枉|kuàng:矿眶旷况磺框兄|kuī:亏盔岿窥|kuí:葵奎魁踩|kuì:馈愧溃|kūn:坤昆混卵|kǔn:捆|kùn:困昆|kuò:括扩廓阔适|lā:垃拉喇啦|lǎ:喇拉|là:蜡腊辣拉落|la:啦垃拉喇蓝|lái:莱来|lài:赖|lán:蓝婪栏拦篮阑兰澜谰郴|lǎn:揽览懒缆婪|làn:烂滥|láng:琅榔狼廊郎羹浪|lǎng:朗榔狼|làng:浪琅狼郎|lāo:捞|láo:劳牢潦|lǎo:老佬姥潦僚|lào:酪烙涝牢撩潦落络|lēi:勒擂|lè:乐勒肋|léi:雷镭擂累儡|lěi:蕾磊儡垒累|lèi:累类泪雷儡擂肋|lē:肋|léng:棱楞|lěng:冷|lí:厘梨犁黎篱狸离漓璃莉丽|lǐ:理李里鲤礼哩|lì:莉荔吏栗丽厉励砾历利傈例俐痢立粒沥隶力哩列泣位|lī:哩|liǎ:俩|lián:联莲连镰廉怜涟帘零令|liǎn:敛脸|liàn:链恋炼练|liáng:粮凉梁粱良惊量亮|liǎng:两俩良|liàng:辆量晾亮谅凉|liāo:撩|liáo:聊僚疗燎寥辽佬撩潦廖料|le:了|liào:撂镣廖料撩燎了|liè:列裂烈劣猎膊累栗例|lín:琳林磷霖临邻鳞淋|lǐn:凛磷|lìn:赁吝磷淋任|līn:拎|líng:玲菱零龄铃伶羚凌灵陵棱冷怜磷岭令|lǐng:岭领冷怜令|lìng:另令凌|liū:溜|liú:琉榴硫馏留刘瘤流泵聊溜游|liǔ:柳留|liù:六溜馏留碌陆|lóng:龙聋咙笼窿隆|lǒng:垄拢陇笼|lóu:楼娄牢漏|lǒu:搂篓|lòu:漏陋露|lú:芦卢颅庐炉|lǔ:掳卤虏鲁芦|lù:麓碌露路赂鹿潞禄录陆戮谷角酪六绿|lǘ:驴鹿|lǚ:吕铝侣旅履屡缕|lǜ:虑氯律率滤绿累|luán:峦挛孪滦|luǎn:卵|luàn:乱|lüè:掠略率|lūn:抡|lún:轮伦仑沦纶抡论|lùn:论|luó:萝螺罗逻锣箩骡|luǒ:裸果|luò:落洛骆络格咯酪烙碌路|mā:妈麻蚂摩抹|má:麻嘛吗靡|mǎ:玛码蚂马吗|mà:骂貉蚂|ma:嘛吗么|mái:埋哩|mǎi:买|mài:麦卖迈脉派|mán:瞒馒蛮谩埋蔓慢|mǎn:满|màn:蔓曼慢漫谩幕|máng:芒茫盲氓忙莽|mǎng:莽|māo:猫|máo:茅锚毛矛耗猫|mǎo:铆卯|mào:茂冒帽貌贸耗毛描牟|me:么没末|méi:玫枚梅酶霉煤没眉媒糜某|měi:镁每美|mèi:昧寐妹媚媒谜墨味|mén:门们|mèn:闷|men:们|méng:萌蒙檬盟氓|měng:锰猛蒙|mèng:梦孟盟明|mī:眯|mí:醚靡糜迷谜弥眯摩|mǐ:米辟眯靡|mì:秘觅泌蜜密幂眯迷|mián:棉眠绵|miǎn:冕免勉娩缅眠|miàn:面|miáo:苗描瞄猫|miǎo:藐秒渺吵妙|miào:庙妙|miè:蔑灭|mín:民|mǐn:抿皿敏悯闽眠|míng:明螟鸣铭名萌盟|mìng:命名|miù:谬|mō:摸摹|mó:摹蘑模膜磨摩魔么摸无|mǒ:抹|mò:末莫墨默沫漠寞陌百佰伯貉嘿脉冒貌没昧藐磨抹帕袜万勿|móu:谋牟件毋|mǒu:某|mǔ:拇牡亩姆母姥|mù:墓暮幕募慕木目睦牧穆嘿莫牟|ná:拿|nǎ:哪那|nà:呐钠那娜纳哪内絮|nǎi:氖乃奶哪那|nài:耐奈能|nán:南男难冉|náng:囊|náo:挠|nǎo:脑恼|nào:闹淖|ne:呢呐|něi:馁哪那|nèi:内那|nèn:嫩|néng:能而耐|nī:妮呢|ní:霓倪泥尼呢妮|nǐ:拟你呢泥尼|nì:匿腻逆溺倪泥|niān:蔫拈捻|nián:年粘|niǎn:碾撵捻辗趁拈|niàn:念|niáng:娘酿|niàng:酿|niǎo:鸟|niào:尿溺|niē:捏捻|niè:聂孽啮镊镍涅哪倪泥幸|nín:您|níng:柠狞凝宁拧冰攘疑|nìng:泞泥年宁拧|niú:牛|niǔ:扭钮纽|nóng:脓浓农|nòng:弄|nú:奴仅|nǔ:努|nù:怒褥|nǚ:女|nuǎn:暖|nüè:虐疟|nuó:挪掉哪那娜|nuò:懦糯诺呐那需|ó:哦|ōu:欧鸥殴沤呕区|ǒu:藕呕偶遇|pā:啪趴芭叭吧派|pá:爬琶扒把耙|pà:帕怕|pāi:拍|pái:排牌徘啡脾|pài:湃派|pān:攀潘扳拌番|pán:盘磐般卞番繁潘胖彦|pàn:盼畔判叛伴半番潘胖片|pāng:乓膀磅|páng:庞旁榜膀磅傍方房仿逢彭|pǎng:耪膀|pàng:胖|pāo:抛抱泡|páo:咆刨袍苞胞包炮跑泡|pào:炮泡胞|pǎo:跑|pēi:呸胚啡|péi:培裴赔陪倍坏|pèi:配佩沛啡肺|pēn:喷|pén:盆汾|pēng:砰抨烹澎亨旁彭硼苹|péng:彭蓬棚硼篷膨朋鹏榜傍逢澎庄|pěng:捧|pèng:碰砰蓬膨|pī:坯砒霹批披劈被辟坏培|pí:琵毗啤脾疲皮蚌卑比庇番批|pǐ:匹痞比庇否劈|piān:篇偏扁片|piàn:片骗辨|piāo:飘漂票|piáo:瓢朴|piào:票漂|piē:撇瞥蔽|pīn:拼|pín:频贫|pǐn:品|pìn:聘泵|pīng:乒砰|píng:坪苹萍平凭瓶评屏秤冯|pǒ:颇剖|pó:婆番繁|pò:破魄迫粕霸膊泊朴|pōu:剖|pū:扑仆剥卜铺朴|pù:铺曝瀑堡暴|pǔ:埔朴圃普浦谱甫|qī:期欺栖戚妻七凄漆柒沏吃缉宿溪|qí:其棋奇歧畦崎脐齐旗祈祁骑抵逗畸技伎七勤示枝支|qǐ:起岂乞企启稽己崎气|qì:契砌器气迄弃汽泣讫甭刺伎揭妻乞切吱|qiā:掐|qià:恰洽客|qiān:牵扦钎铅千迁签仟谦寨|qián:乾黔钱钳前潜柑赶筋|qiǎn:遣浅谴|qiàn:堑嵌欠歉遣纤|qiāng:枪呛腔羌将控抢|qiáng:墙蔷强|qiǎng:抢强|qiāo:橇锹敲悄搞蕉雀校|qiáo:桥瞧乔侨蕉焦翘招|qiǎo:巧愁悄雀|qiào:鞘撬翘峭俏窍壳悄捎硝削|qiè:切怯窃捷漆沏契砌|qiě:且|qīn:钦侵亲浸|qín:秦琴勤芹擒禽|qǐn:寝侵|qìn:沁|qīng:青轻氢倾卿清|qíng:擎晴氰情精|qǐng:顷请|qìng:庆亲清声胜|qióng:琼穷|qiū:秋丘邱龟|qiú:球求囚酋泅仇团|qū:趋区蛆曲躯屈驱鞠取趣去|qú:渠巨句|qǔ:取娶龋曲|qù:趣去蜡|quān:圈卷|quán:颧权醛泉全痊拳卷圈栓拴|quǎn:犬|quàn:券劝串|quē:缺炔|qué:瘸|què:却鹊榷确雀猎屈芍|qún:裙群|rán:然燃|rǎn:冉染|ráng:瓤|rǎng:壤攘嚷|ràng:让攘|ráo:饶|rǎo:扰绕|rào:绕|rě:惹若|rè:热若|rén:壬仁人儿任妊|rěn:忍|rèn:韧任认刃妊纫忍|rēng:扔戎|réng:仍耳|rì:日|róng:戎蓉荣融熔溶容绒茸|rōng:茸|rǒng:冗隔茸|róu:揉柔|ròu:肉|rú:茹蠕儒孺如需|rǔ:辱乳汝女|rù:入褥肉月|ruǎn:软阮需|ruǐ:蕊|ruì:瑞锐兑内|rùn:闰润|ruò:若弱溺惹|sā:撒|sǎ:洒撒|sà:萨蔡|sāi:腮鳃塞思|sài:赛塞|sān:三叁散|sǎn:伞散|sàn:散|sāng:桑丧|sǎng:嗓|sàng:丧|sāo:搔骚哨|sǎo:扫嫂|sè:瑟色涩泣塞寨|sēn:森|sēng:僧|shā:莎砂杀刹沙纱煞杉|shǎ:傻|shá:啥|shāi:筛|shài:晒|shān:珊苫杉山删煽衫邓扇栅|shǎn:闪陕掺|shàn:擅赡膳善汕扇缮单掸苫檀|shāng:墒伤商汤|shǎng:赏晌上|shàng:上尚|shang:裳|shāo:梢捎稍烧鞘|sháo:芍勺韶招|shǎo:少捎搜|shào:哨邵绍梢捎稍少削召|shē:奢赊|shé:蛇舌碟邪折|shě:舍|shè:赦摄射慑涉社设睫舍拾|shēn:砷申呻伸身深娠绅参神信震|shén:神什甚|shěn:沈审婶|shèn:甚肾慎渗湛|shēng:声生甥牲升胜姓|shéng:绳|shěng:省|shèng:盛剩胜圣乘甸|shī:师失狮施湿诗尸虱嘘|shí:十石拾时食蚀实识堤什示提汁|shǐ:史矢使屎驶始施斯|shì:式示士世柿事拭誓逝势是嗜噬适仕侍释饰氏市恃室视试似郝赫舍识寺液肢殖峙|shōu:收|shǒu:手首守|shòu:寿授售受瘦兽守|shū:蔬枢梳殊抒输叔舒淑疏书除娶透豫朱|shú:赎孰熟售术|shǔ:薯暑曙署蜀黍鼠属蔬数|shù:术述树束戍竖墅庶数漱恕嗽野俞|shuā:刷|shuǎ:耍|shuāi:摔衰|shuǎi:甩|shuài:帅率|shuān:栓拴|shuāng:霜双爽|shuǎng:爽|shuí:谁|shuǐ:水|shuì:睡税说|shǔn:吮盾|shùn:瞬顺舜俊巡|shuō:说|shuò:硕朔烁勺数嗽溯|sī:斯撕嘶思私司丝析|sǐ:死|sì:肆寺嗣四饲巳食司伺似台已以肄|sōng:松|sǒng:耸怂|sòng:颂送宋讼诵|sōu:搜艘|sǒu:擞族|sòu:嗽搜擞|sū:苏酥|sú:俗|sù:素速粟僳塑溯宿诉肃搬缩|suān:酸|suàn:蒜算撰|suī:虽尿莎蓑|suí:隋随绥遂|suǐ:髓|suì:碎岁穗遂隧祟粹|sūn:孙餐|sǔn:损笋|suō:蓑梭唆缩抄莎沙衰些|suǒ:琐索锁所霍|tā:塌他它她踏太|tǎ:塔獭|tà:挞蹋踏搭达哈拓|tāi:胎苔台|tái:苔抬台能|tài:泰酞太态汰大|tān:坍摊贪瘫滩舔|tán:坛檀痰潭谭谈胆淡弹沈炎湛|tǎn:坦毯袒胆但|tàn:碳探叹炭|tāng:汤膛趟|táng:塘搪堂棠膛唐糖|tǎng:倘躺淌|tàng:趟烫躺|tāo:掏涛滔绦|táo:萄桃逃淘陶掏挑跳姚|tǎo:讨套|tào:套|tè:特匿式|téng:藤腾疼誊|tī:梯剔踢锑体|tí:提题蹄啼堤是梯折|tǐ:体|tì:替嚏惕涕剃屉达狄弟肆剔|tiān:天添苫吞沾|tián:填田甜恬滇佃甸|tiǎn:舔腆蚕典填|tiāo:挑桃|tiáo:条迢稠调挑|tiào:眺跳超姚|tiē:贴帖蝶占|tiě:铁帖|tīng:厅听烃汀|tíng:廷停亭庭奠挺|tǐng:挺艇|tōng:通侗恫桐恿|tóng:桐酮瞳同铜彤童侗洞筒重|tǒng:桶捅筒统侗|tòng:痛通同|tōu:偷愉|tóu:投头逗|tòu:透|tū:凸秃突|tú:图徒途涂屠跌杜土兔余|tǔ:土吐|tù:兔吐|tuān:湍|tuán:团揣敦|tuī:推追|tuí:颓弟|tuǐ:腿|tuì:蜕褪退税脱|tūn:吞敦吴|tún:屯臀吨敦囤逐|tuō:拖托脱税隋|tuó:鸵陀驮驼池惰蛇他它|tuǒ:椭妥隋|tuò:拓唾魄|wā:挖蛙洼凹哇娃鞋|wa:哇|wá:娃哇|wǎ:瓦|wà:袜瓦|wāi:歪|wài:外|wān:豌弯湾|wán:玩顽丸烷完园|wǎn:碗挽晚皖惋宛婉免娩|wàn:万腕蔓|wāng:汪匡|wáng:王亡芒忘妄|wǎng:枉网往方皇汪|wàng:旺望忘妄王往|wēi:威巍微危萎委畏魏|wéi:韦违桅围唯惟潍维堤为魏于|wèi:为未蔚味畏胃喂魏位渭谓尉慰卫机立萎委遗|wěi:苇委伟伪尾纬唯惟萎畏有|wēn:瘟温|wén:蚊文闻纹|wěn:吻稳紊昧限眼|wèn:问免娩纹紊|wēng:嗡翁|wèng:瓮|wō:挝蜗涡窝|wǒ:我|wò:斡卧握沃瘟|wū:巫呜钨乌污诬屋恶|wú:无芜梧吾吴毋母亡捂|wǔ:武五捂午舞伍侮母|wù:坞戊雾晤物勿务悟误恶乌梧|xī:昔熙析西硒晰嘻吸锡牺稀息希悉膝夕惜熄烯溪汐犀腊猎卤栖屎撕矽喜|xì:矽系隙戏细既|xí:檄袭席习媳|xǐ:喜铣洗洒|xiā:瞎虾呀|xiá:匣霞辖暇峡侠狭假斜押|xià:下夏吓呼唬假暇厦|shà:厦哈接沙啥煞噎|xiān:掀锨先仙鲜纤|xián:咸贤衔舷闲涎弦嫌肩碱探矣|xiǎn:显险洒省铣洗仙鲜|xiàn:现献县腺馅羡宪陷限线捍见|xiāng:相厢镶香箱襄湘乡|xiáng:翔祥详降洋|xiǎng:想响享亨攘|xiàng:项巷橡像向象降相|xiāo:萧硝霄哮嚣销消宵号呼唬俏梢捎哨搜削肖|xuē:削靴薛哮|xiáo:淆胶|xiǎo:晓小|xiào:孝校肖啸笑效狡俏芍哨霄哮|xiē:楔些歇蝎|xié:鞋协挟携邪斜胁谐接桔耶叶汁|xiě:写血|xiè:械卸蟹懈泄泻谢屑溉解契楔写豫|xīn:薪芯锌欣辛新忻心款|xìn:信衅芯|xīng:星腥猩惺兴胜|xíng:刑型形邢行研|xǐng:醒省|xìng:幸杏性姓兴行|xiōng:兄凶胸匈汹|xióng:雄熊能|xiū:休修羞|xiǔ:朽宿|xiù:嗅锈秀袖绣臭宿|xū:墟戌需虚嘘须吁呼于芋|xú:徐邪余|xǔ:许|xù:蓄酗叙旭序恤絮婿绪续姐休畜|xuān:轩喧宣暖|xuán:悬旋玄滋|xuǎn:选癣喧撰|xuàn:眩绚券旋玄|xué:学穴|xuě:雪|xuè:血炔|xūn:勋熏荤|xún:循旬询寻巡遁潭驯|xùn:驯殉汛训讯逊迅浚洒梭熏|yā:压押鸦鸭丫呀雅哑|ya:呀|yá:芽牙蚜崖衙涯吾邪雅|yǎ:雅哑|yà:亚讶轧歇压牙御札|yān:焉阉烟淹蔫咽奄燕殷|yàn:咽艳堰燕厌砚雁唁彦焰宴谚验俺但淡蔫涎研蜒言炎沿掩演淫|yán:盐严研蜒岩延言颜阎炎沿癌厂狠铅羡巡衍|yǎn:奄掩眼衍演广淹沿|yāng:殃央鸯秧英|yáng:杨扬佯疡羊洋阳痒样|yǎng:氧仰痒养洋映|yàng:样漾昂|yāo:邀腰妖么咬要由约|yáo:瑶摇尧遥窑谣姚侥陶淫|yǎo:咬舀要|yào:药要耀钥疟姚幼|yē:椰噎掖耶|yé:耶爷涂邪斜|yě:野冶也墅|yè:页业叶曳腋夜液喝射咽掖拽|yī:一壹医揖铱依伊衣崎椅倚意|yí:颐夷遗移仪胰疑沂宜姨彝怠姬蛇它台听熙羡焉也一异|yǐ:椅蚁倚已乙矣以蛾奇汽巳叹尾依臆|yì:艺抑易邑屹亿役臆逸肄疫亦裔意毅忆义益溢诣议谊译异翼翌绎艾迭疙隶射失施食夕泄噎一医衣移乙印|yīn:茵荫因殷音阴姻烟壹|yín:吟银淫寅垦言沂湛众|yǐn:饮尹引隐潭听殷吟湛|yìn:印币荫饮|yīng:英樱婴鹰应缨哩央|yíng:莹萤营荧蝇迎赢盈逞|yǐng:影颖景|yìng:硬映甸应迎|yō:哟育|yōng:拥佣臃痈庸雍|yǒng:踊蛹咏泳涌永恿勇容|yòng:用佣|yōu:幽优悠忧奥泅|yóu:尤由邮铀犹油游优|yǒu:酉有友|yòu:右佑釉诱又幼扰叹忧犹油有|yū:迂淤于渝吁|yú:于盂榆虞愚舆余俞逾鱼愉渝渔隅娱亏吾衙予与芋喻|yǔ:予雨与屿禹宇语羽梧愉芋|yù:玉域芋郁遇喻峪御愈欲狱育誉浴寓裕预豫驭奥懊澳谷或舒宛王蔚尉衙余雨与语吁苑粥|yuān:鸳渊冤穿宛咽苑|yuán:元垣袁原援辕园员圆猿源缘捐阮允|yuǎn:远|yuàn:苑愿怨院|yuē:曰约|yuè:越跃岳粤月悦阅乐说蜕钥|yún:耘云郧匀尹员|yǔn:陨允盾宛运|yùn:运蕴酝韵孕均尉温员苑怨匀晕|yūn:晕瘟|zā:匝扎|zá:砸杂咱|zāi:栽哉灾才|zǎi:宰仔载|zài:载再在栽|zán:咱|zǎn:攒|zàn:暂赞|zāng:赃藏脏|zàng:脏葬藏|zāo:遭糟槽|záo:凿|zǎo:藻枣早澡蚤|zào:躁噪造皂灶燥草窖|zé:责择则泽措咋柞|zéi:贼|zěn:怎|zēng:增憎曾|zèng:赠增综|zhā:扎喳渣查咋|zhá:札铡闸扎轧炸|zhǎ:眨插扎|zhà:栅榨乍炸诈柞册哆蜡咋|zǎ:咋咱|zhāi:摘斋侧|zhái:宅翟度择|zhǎi:窄|zhài:债寨柴疵祭|zhān:瞻毡詹粘沾占站|zhǎn:盏斩崭展辗|zhàn:蘸栈占战站湛绽颤袒|zhāng:樟章彰漳张障|zhàng:杖丈帐账仗胀瘴障章涨|zhāo:招昭朝嘲著着|zhǎo:找沼爪蚤|zhào:赵照罩兆肇召淖桃昭|zhē:遮庶折|zhé:折哲蛰辙|zhě:者锗堵|zhè:蔗这浙斥|zhēn:珍斟真甄砧臻贞针侦帧趁唇滇鼎振|zhěn:枕疹诊趁振|zhèn:震振镇阵唇慎填甄|zhēng:蒸挣睁征狰争怔丁趟正政症|zhěng:整拯承|zhèng:正政症郑证敞承奠趟挣怔帧|zhī:芝枝支吱蜘知肢脂汁之织氏指只掷智|zhí:职直植殖执值侄拓指|zhǐ:址指止趾只旨纸抵积祁脂|zhì:志挚掷至致置帜峙制智秩稚质炙痔滞治窒埃伎识示恃支知之|zhōng:中盅忠钟衷终童|zhǒng:种肿董|zhòng:重仲众中衷种|zhōu:舟周州洲诌粥|zhóu:轴|zhǒu:肘帚扭|zhòu:咒皱宙昼骤扭育轴逐注祝啄|zhū:珠株蛛朱猪诸诛朝之|zhú:逐竹烛术筑茁|zhǔ:煮拄瞩嘱主斗属柱|zhù:著柱助蛀贮铸筑住注祝驻除逗柠宁泞庶予主阻|zhuā:抓挝|zhuāi:拽|zhuān:专砖湍|zhuǎn:转|zhuàn:撰赚篆传转|zhuāng:桩庄装妆|zhuàng:撞壮状幢|zhuī:锥追揣椎|zhuì:赘坠缀垂隧致|zhūn:谆淳屯|zhǔn:准淳敦|zhuō:捉拙桌掇淖卓|zhuó:卓茁酌啄灼浊缴勺著琢着|zuó:琢昨作|zhe:着著|zī:兹咨资姿滋淄孜疵次吱仔|zǐ:紫籽滓仔子|zi:子|zì:自渍字柴事姿|zōng:鬃棕踪宗综|zǒng:总|zòng:纵从|zōu:邹趣|zǒu:走|zòu:奏揍族|zū:租姐|zú:足卒族淬|zǔ:祖诅阻组沮|zuān:钻撮|zuǎn:纂|zuǐ:嘴咀|zuì:醉最罪摧撮|zūn:尊遵奠蹲|zuǒ:左佐撮|zuò:做作坐座醋挫凿乍柞|á:啊呵|ǎ:啊阿呵|à:啊阿呵|ē:阿|ě:阿恶厄|bò:柏薄|pǒu:抱部培|běng:绷|bei:臂|bian:边|pián:扁便平|piǎo:膘漂|biè:别|bǒ:播|bū:哺|fōu:不|bú:不|cēn:参|si:厕|zè:侧|chǎ:叉土|chài:差|chào:超抄巢吵|chòng:冲|chuǎi:揣|chuài:揣|chuì:吹|cǔn:寸蹲|chuā:撮|cuǒ:搓|da:瘩塔|děi:得|zuī:堆|tǔn:吨|zún:蹲|cuán:蹲攒|qǔn:蹲|qūn:遁|diě:哆|er:儿|pèn:吩喷|kǎng:奋|fó:佛|póu:涪|gǎ:嘎|gě:盖葛个各合|gàng:钢杠|hòng:港哄虹|gu:咕|gú:骨|hǎ:哈|hà:哈吓|kài:喝核渴|huo:和伙|gèn:痕|hǎng:狠狼|hng:哼|hèng:横|huàng:横晃|huai:划|tuǎn:痪|huang:慌|jia:家|jie:家假价|jiáo:嚼矫|qiōng:鞠|juè:撅倔|ke:喀|qiǎ:卡|lo:咯|chěn:堪湛|jiōng:坷|hāi:咳|kēi:刻|hàng:吭巷行|yué:块|kuǐ:奎魁傀缺|lá:拉喇|lei:勒|lēng:棱|lèng:棱楞|li:里哩|liǎo:撩僚燎潦了|liě:裂|līng:拎|lōng:隆|lōu:搂|lüě:掠|luō:罗落|mēn:闷|mēng:蒙|mǐng:皿|mú:模母|na:哪呐|né:哪那|nè:呐那|nā:那南|nàn:难|nāng:囊|nái:能|diǎo:鸟|nǐng:拧|lòng:弄|nǜ:女絮|ò:哦|òu:呕沤握|pǎi:排迫|piě:撇|pìng:聘|qiàng:呛|qiē:切|qié:茄|cú:且|cǒu:趣|rāng:嚷|rèng:扔|ré:若|sěn:洒|cuǐ:洒|sào:搔扫梢哨燥|shǎi:色|shuàn:汕栓|shóu:熟|shuà:刷唆|shéi:谁|tuàn:税|tiàn:添|tiǎo:挑|tiao:挑|tiè:帖|tìng:汀|tou:头|tùn:褪|wǎi:歪|wěng:嗡翁|xiòng:宪|suò:些|qu:戌|xín:寻|yo:哟|yóng:庸遇|zan:咱|cào:造|zha:喳|zhèi:这|zháo:著着|zhuǎ:爪|zhuài:拽|zhuǎi:转|zuàn:赚钻|zuō:作';
const PY_MAP = (function(){
  const m = {};
  String(PINYIN_TABLE).split('|').forEach(function(pair){
    const i = pair.indexOf(':'); if(i<0) return;
    const py = pair.slice(0,i), chars = pair.slice(i+1);
    for(let k=0;k<chars.length;k++){ const c=chars.charAt(k); (m[c]||(m[c]=[])).push(py); }
  });
  return m;
})();
function stripTone(s){
  return String(s||'').toLowerCase()
    .replace(/[āáǎà]/g,'a').replace(/[ēéěè]/g,'e').replace(/[īíǐì]/g,'i')
    .replace(/[ōóǒò]/g,'o').replace(/[ūúǔù]/g,'u').replace(/[ǖǘǚǜü]/g,'v');
}
const SCAN_SYS_PROMPT = '小学生听写批改助手（只认红笔圆圈；正确字必须来自印刷词语）。只输出JSON。\n'
  + '第一步 判定图片：不是孩子手写的汉字听写/作业 → {"errors":[],"skip":"原因"}，禁止编造。\n'
  + '第二步 读红笔：红色对勾√（敞开的勾）=写对，一律不报；红色圆圈○（封闭圈住整字）=写错，才报。老师红笔写在格子外的字/拼音是订正示范，不是错字。\n'
  + '第三步 取正确字（铁律，逐字执行，防串字、防把错字当正确字）：\n'
  + '- 先读出被圈字所在的完整印刷词语到 word：印刷体有几个字就写几个字（例："机帆船"三个字要写全，不能只写"帆船"）。\n'
  + '- 数出红圈圈住的是该词的第几个格子（从最左边第1格数起），写到 pos；空白格也占一个位置。\n'
  + '- 红圈圈住空白格（孩子漏写这个字）也必须报：正确字 = 该空格上方印刷拼音对应的字，pos = 空格的位置。绝不能因为空格没字就把红圈归到旁边写出来的字上。\n'
  + '- char 必须逐字照抄 word 里第 pos 个字。绝不能填孩子写错的字，也不能填形近字、同音字或别的词里的字。\n'
  + '- pinyin 照抄该字上方印刷的带调拼音。\n'
  + '- 每条错字单独一条；note 里的字必须与 char 是同一个字，不得把不同词的信息混进一条。\n'
  + '反面案例（务必避免）：\n'
  + '- 词"轻快"中孩子漏写"轻"（第一格空白、红圈在空白格）→ 正确字是"轻"、拼音 qīng、pos=1；绝不是旁边写出来的"快"(kuài)。\n'
  + '- 词"威力"中"威"被圈 → 正确字是"威"，不是孩子写的"微"；拼音 wēi。\n'
  + '- 词"机帆船"中"帆"被圈 → 正确字是"帆"，不是"船"或"帜"；拼音 fān。\n'
  + '- 词"街道"的"街"读 jiē，不能写成 jié；词"交界"的"界"读 jiè。\n'
  + '整页只有红勾没有红圈 → {"errors":[]}。\n'
  + '输出格式：{"errors":[{"char":"正确单字","pos":2,"pinyin":"带调拼音","word":"完整词语","etype":"部件缺失|形近混淆|同音别字|笔顺/结构|其他","comp":"部件提示","struct":"结构","note":"错因一句话"}]}';
/* 一致性校正：AI 有时在 note 里推理出了正确字，却把孩子写错的那个字形填进 char
   （实测案例：char=帜 / word=帆船 / note="拼音是fàn，应为帆"）。
   用 note 里的"应为X"交叉验证后覆盖 char，并同步拼音，避免把错字本身收进错题本。 */
function reconcileChar(it){
  const HAN = /[\u4e00-\u9fa5]/;
  const note = String(it.note||'').trim();
  const word = String(it.word||'').trim();
  const pos  = parseInt(it.pos,10);
  let ch     = String(it.char||'').trim();
  let py     = String(it.pinyin||'').trim();
  const marks = [];

  // ① 位置只作参考，不直接覆盖 char —— 实测 AI 的 pos 也会错（谷/pos=1 实为第2字、
  //    轻快/pos=2 实为漏写的"轻"）。无条件用 pos 覆盖会引入新误伤。
  //    char 与 pos 一起错时前端无从判断，靠核对页位置高亮 + 提示词空白格规则解决。
  const posValid = pos>=1 && pos<=word.length && HAN.test(word.charAt(pos-1));
  const posChar  = posValid ? word.charAt(pos-1) : '';

  // ② 词语锚点：仅在 char 不在 word 里时纠正（填了错字本身或串词）。
  //    优先级：读音匹配 > note 里的"应为X" > 位置对应字
  if(word && ch && word.indexOf(ch)<0){
    const pp = stripTone(py);
    let found = '';
    for(let k=0;k<word.length;k++){
      const c = word.charAt(k);
      if(HAN.test(c) && pp && (PY_MAP[c]||[]).some(p=>stripTone(p)===pp)){ found = c; break; }
    }
    if(!found){
      const pats = [
        /应为[\s'"“”]*([\u4e00-\u9fa5])/,
        /正确字?(?:是|为)[\s'"“”]*([\u4e00-\u9fa5])/,
        /本应(?:是|为|写)[\s'"“”]*([\u4e00-\u9fa5])/,
        /应该(?:是|写)[\s'"“”]*([\u4e00-\u9fa5])/,
        /应写([\u4e00-\u9fa5])/,
        /该写([\u4e00-\u9fa5])/
      ];
      for(const re of pats){ const m = note.match(re); if(m && word.indexOf(m[1])>=0){ found = m[1]; break; } }
    }
    if(!found) found = posChar;   // 最后才用位置
    if(found){ ch = found; marks.push(found===posChar?'按位置':'按词语'); }
  }

  // ③ 拼音校验：带调拼音必须严格匹配；只有无位置锚点时才可能按读音反推改字
  const pp2 = stripTone(py);
  const hasTone = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(py);
  const hasPos = posValid;
  if(pp2 && HAN.test(ch)){
    const reads = PY_MAP[ch]||[];
    const plainMismatch = reads.length && !reads.some(p=>stripTone(p)===pp2);
    const toneMismatch  = hasTone && reads.length && reads.indexOf(py)<0;
    if(plainMismatch || toneMismatch){
      let alt = '';
      if(!hasPos && word){
        for(let k=0;k<word.length;k++){
          const c = word.charAt(k);
          if(HAN.test(c) && (PY_MAP[c]||[]).some(p=>stripTone(p)===pp2)){ alt = c; break; }
        }
      }
      if(alt && alt!==ch){ ch = alt; marks.push('按读音'); }
      else {
        const prefer = reads.filter(p=>stripTone(p)===pp2);
        py = prefer[0] || reads[0] || py;
        marks.push('按拼音表');
      }
    }
  }
  it.char = ch; it.pinyin = py;
  if(marks.length) it._fixed = marks.join('+');
  return it;
}
/* 结果合法性过滤：AI 偶尔会返回词语/符号/空值，只保留单个汉字，杜绝脏数据混入核对列表 */
function normalizeErrors(list){
  const HAN = /^[\u4e00-\u9fa5]$/;
  const ETYPES = ['部件缺失','形近混淆','同音别字','笔顺/结构','其他'];
  const out = [];
  (list||[]).forEach(x=>{
    if(!x || typeof x!=='object') return;
    const ch = String(x.char||'').trim();
    if(!HAN.test(ch)) return;   // 只要单个汉字：过滤词语、标点、表情、空值、幻觉串
    const obj = {
      char: ch,
      pos: String(x.pos||'').trim().slice(0,4),
      pinyin: String(x.pinyin||'').trim().slice(0,12),
      word: String(x.word||'').trim().slice(0,30),
      etype: ETYPES.indexOf(x.etype)>=0 ? x.etype : '其他',
      comp: String(x.comp||'').trim().slice(0,40),
      struct: String(x.struct||'').trim().slice(0,20),
      note: String(x.note||'').trim().slice(0,80)
    };
    reconcileChar(obj);
    out.push(obj);
  });
  return out;
}

let PHOTOS = [];       // 切片后的 dataURL 列表（后台识别用，对用户不可见）
let ORIGINALS = [];    // 原照片预览列表（缩略图/看大图用；用户始终看到自己选了几张）
let PENDING = [];      // 待确认的识别结果
let SEEN_CHARS = {};   // 本批已出现的字（流式追加时判断"本批重复"）
const activeScanControllers = new Set();  // 进行中的 AI 请求，重置/删图时一并 abort，避免后台堆积

function renderScan(){
  const officialHost = (()=>{ try{ return new URL(CLOUD_CONFIG.endpoint).host; }catch(e){ return ''; } })();
  const isOfficial = location.host === officialHost;
  const banner = isOfficial ? '' :
    '<div class="card" style="border-color:#E24B4A;background:#FDF3F3">'
    + '<b style="color:#A32D2D">⚠️ 当前是备份版（GitHub Pages），AI 拍照识错在这里不可用</b>'
    + '<p style="font-size:13px;line-height:1.9;margin-top:6px">AI 识别只允许在正式版域名调用。请用正式版链接打开：'
    + '<a href="'+CLOUD_CONFIG.endpoint+'" style="color:#185FA5;word-break:break-all">'+CLOUD_CONFIG.endpoint+'</a></p></div>';
  document.getElementById('scan').innerHTML = banner +
    '<div class="card"><b>① 拍照或选择照片</b>'
    + '<p style="font-size:12px;color:#888;margin:8px 0 0;line-height:1.7">可拍多张或从相册一次多选（如整周听写纸一起识别），对准整张听写纸、光线充足、字迹清晰效果最好。<br>老师已用红笔批改过的作业也能识别：红色对勾表示写对、不会误报为错字，只找出真正写错的字。</p>'
    + '<input type="file" id="phfile_cam" accept="image/*" capture="environment" style="display:none" onchange="onPhoto(this)">'
    + '<input type="file" id="phfile_alb" accept="image/*" multiple style="display:none" onchange="onPhoto(this)">'
    + '<div class="srcline">'
    + '<button class="srcline-btn" onclick="document.getElementById(\'phfile_cam\').click()">📷 拍照</button>'
    + '<button class="srcline-btn" onclick="document.getElementById(\'phfile_alb\').click()">🖼 从相册选择（可多选）</button>'
    + '</div>'
    + '<div id="phprev"></div>'
    + '<div style="margin-top:20px">'
    + '<button id="btnscan" class="btn-primary" style="width:100%;padding:14px;font-size:16px;border-radius:13px" onclick="scanPhoto()" disabled>② 开始 AI 识别</button>'
    + '<span id="scanstatus"></span></div></div>'
    + '<div class="card" id="scanres" style="display:none"><b>③ 核对识别结果</b>'
    + '<p style="font-size:12px;color:#888;margin:4px 0 8px">AI 可能认错字，请逐条核对：勾选要加入的错字，取消勾选则跳过。识别内容不可修改，避免误操作</p>'
    + '<div id="scanlist"></div>'
    + '<div style="margin-top:10px;text-align:right"><button id="btnaddall" class="btn-primary" style="padding:11px 26px" onclick="confirmAdd()">✔ 加入错题本</button></div>'
    + '</div>';
}
function setStatus(msg, cls){
  const el = document.getElementById('scanstatus');
  if(el){ el.textContent = msg?'　'+msg:''; el.className = cls||''; }
}
let PHOTO_SEQ = 0;     // 原照片序号（切分后的切片共用同一序号）
function onPhoto(inp){
  const files = Array.from(inp.files || []); if(!files.length) return;
  setStatus('正在读取照片…');
  let done = 0;
  const base = PHOTO_SEQ;
  files.forEach((f, idx)=>{
    const gid = base + idx + 1;                  // 选文件时同步分配编号，不受解码快慢影响
    PHOTO_SEQ = Math.max(PHOTO_SEQ, gid);
    const slot = ORIGINALS.length + idx;         // 预留位置，显示顺序=相册选择顺序
    const label = '图' + (slot + 1);
    const r = new FileReader();
    r.onload = async ()=>{
      try{
        const out = await processPhoto(r.result);
        ORIGINALS[slot] = {src:out.preview, gid:gid, label:label};
        out.tiles.forEach((t,i)=>PHOTOS.push({src:t, gid:gid, label:label, tileNo:i+1, tileCnt:out.tiles.length}));
      }catch(e){
        const m = (e && e.message) || '';
        if(m === 'DECODE_BLANK'){
          setStatus('有一张照片无法正常解码（多为 iPhone 原图 HEIC 或超大像素），已跳过。请对该照片【截图】后选择截图，或直接用「📷 拍照」','err');
        }else{
          setStatus('有一张照片读取失败，已跳过。建议对该照片【截图】后再选，或直接用「📷 拍照」','err');
        }
      }
      done++;
      if(done === files.length){
        ORIGINALS = ORIGINALS.filter(Boolean);   // 移除解码失败的空位
        const okGids = {}; ORIGINALS.forEach(o=>{ okGids[o.gid]=true; });
        PHOTOS = PHOTOS.filter(p=>okGids[p.gid]);
        renderPhotoPreviews();
        document.getElementById('btnscan').disabled = !PHOTOS.length;
        document.getElementById('scanres').style.display = 'none';
        setStatus('已选 '+ORIGINALS.length+' 张照片');
      }
    };
    r.readAsDataURL(f);
  });
  inp.value = '';   // 允许再次选择同一文件
}
/* 照片编号按当前列表顺序重算：选 N 张就从图1排到图N，删除后自动前移。
   避免出现"当前只有一张却显示图2"（原因是旧代码用全局累加的 PHOTO_SEQ 当显示编号，删图后不回退）。
   gid 保持原值不变，仅重排对外显示的 label，不影响切片按原照片合并。 */
function renumberLabels(){
  ORIGINALS.forEach((o,i)=>{ o.label = '图'+(i+1); });
  PHOTOS.forEach(p=>{
    const idx = ORIGINALS.findIndex(o=>o.gid===p.gid);
    if(idx>=0) p.label = '图'+(idx+1);
  });
}
function renderPhotoPreviews(){
  renumberLabels();   // 每次渲染都按当前顺序重编号，保证编号与实际张数一致
  document.getElementById('phprev').innerHTML = ORIGINALS.map((p,i)=>
    '<div style="position:relative;flex:0 1 180px;max-width:100%">'
    + '<img class="ph-thumb" src="'+p.src+'" onclick="showBig('+i+')" style="display:block;width:100%;max-width:180px;max-height:140px;object-fit:cover;border:1px solid #ccc;border-radius:8px">'
    + '<span style="position:absolute;top:2px;left:4px;background:#0F6E56;color:#fff;font-size:11px;border-radius:8px;padding:1px 7px">'+p.label+'</span>'
    + '<button onclick="delPhoto('+i+')" style="position:absolute;top:2px;right:4px;background:#fff;border:1px solid #ccc;border-radius:50%;width:22px;height:22px;line-height:1;cursor:pointer;font-size:12px">✕</button>'
    + '</div>').join('')
    + (ORIGINALS.length?'<div style="font-size:11px;color:#999;margin-top:4px;line-height:1.7">点图片可看大图，点 ✕ 移除，可继续追加照片</div>':'');
}
function showBig(i){
  if(!ORIGINALS[i]) return;   // 索引防御：无照片时不打开，避免读 undefined 报错
  let lb = document.getElementById('lightbox');
  if(!lb){
    lb = document.createElement('div');
    lb.id = 'lightbox';
    lb.onclick = hideBig;
    document.body.appendChild(lb);
  }
  lb.innerHTML = '<div class="lb-tag">'+ORIGINALS[i].label+'（第 '+(i+1)+' / '+ORIGINALS.length+' 张）</div>'
    + '<img src="'+ORIGINALS[i].src+'" alt="大图">'
    + '<div class="lb-tip">点击任意位置返回缩略图</div>';
  lb.classList.add('show');
  document.body.style.overflow = 'hidden';   // 锁背景滚动，防止看大图时滚动穿透、关闭后位置错乱
}
function hideBig(){ const lb = document.getElementById('lightbox'); if(lb) lb.classList.remove('show'); document.body.style.overflow = ''; }
function delPhoto(i){
  if(!ORIGINALS[i]) return;
  const gid = ORIGINALS[i].gid;
  ORIGINALS.splice(i,1);
  PHOTOS = PHOTOS.filter(p=>p.gid!==gid);   // 同时移除该照片的所有后台切片
  PENDING = []; SEEN_CHARS = {};            // 照片变了，旧的识别结果整批作废，避免误加入
  const res = document.getElementById('scanres'); if(res) res.style.display='none';
  const list = document.getElementById('scanlist'); if(list) list.innerHTML='';
  renderPhotoPreviews();
  document.getElementById('btnscan').disabled = !PHOTOS.length;
}
/* 黑图检测：缩到 24x24 采样平均亮度，几乎纯黑判定为解码失败 */
function isBlankTile(canvas){
  try{
    const s = document.createElement('canvas'); s.width = 24; s.height = 24;
    const sx = s.getContext('2d');
    sx.drawImage(canvas, 0, 0, 24, 24);
    const d = sx.getImageData(0, 0, 24, 24).data;
    let sum = 0, cnt = d.length/4;
    for(let i=0;i<d.length;i+=4){ sum += (d[i]+d[i+1]+d[i+2])/3; }
    s.width = 0;
    return (sum/cnt) < 6;   // 平均亮度<6 ≈ 纯黑
  }catch(e){ return false; }
}
/* 找最佳切分点：在均分目标附近搜索"文字最少"的行/列（即行间空白），把切分线放在空白处，避免切断字。
   做法：缩到240px宽做投影统计深色像素比例；横版左右切→按列投影，竖版上下切→按行投影。
   返回 n-1 个切分位置的比例（0~1）；分析失败时退回均分。 */
function findCutRatios(img, W, H, landscape, n){
  if(n<=1) return [];
  try{
    const SW = 240, SH = Math.max(1, Math.round(SW*H/W));
    const c = document.createElement('canvas');
    c.width = SW; c.height = SH;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, SW, SH);
    const d = ctx.getImageData(0,0,SW,SH).data;
    c.width = 0;
    const len = landscape ? SW : SH;        // 横版按列、竖版按行找空白
    const outer = landscape ? SH : SW;
    const proj = new Float32Array(len);
    for(let a=0;a<len;a++){
      let dark = 0;
      for(let b=0;b<outer;b++){
        const i = landscape ? (b*SW+a)*4 : (a*SW+b)*4;
        if(d[i]<195 && d[i+1]<195 && d[i+2]<195) dark++;   // 深色像素≈笔画（含浅铅笔字）
      }
      proj[a] = dark/outer;
    }
    const ratios = [];
    for(let j=1;j<n;j++){
      const target = j/n;
      const a0 = Math.max(0, Math.round((target-0.1)*len));
      const a1 = Math.min(len-1, Math.round((target+0.1)*len));
      let best = Math.round(target*len), bestVal = Infinity;
      for(let a=a0;a<=a1;a++){
        if(proj[a] < bestVal){ bestVal = proj[a]; best = a; }   // 最暗像素占比最低=最可能是行间空白
      }
      ratios.push(best/len);
    }
    return ratios;
  }catch(e){
    return Array.from({length:n-1},(_,j)=>j/n);   // 分析失败退回均分
  }
}
/* 读取照片：按长宽比智能切分——横版切左右、竖版切上下；
   切分点自动落在行间/列间空白处（不切断字），每侧再留8%重叠双保险；
   近方形不切。每片缩放到长边≤1280px + JPEG0.72：视觉模型内部会降采样，更大的图只是徒增传输/推理耗时。 */
function processPhoto(src){
  return new Promise((res,rej)=>{
    const img = new Image();
    img.onload = async ()=>{
      try{
        // 关键：等待图片完全解码（手机浏览器 onload 后立即绘制常得到半解码黑图）
        if(img.decode){ try{ await img.decode(); }catch(e){ /* 部分浏览器不支持，忽略 */ } }
        const W = img.width, H = img.height;
        if(!W || !H){ rej(new Error('DECODE_BLANK')); return; }
        const landscape = W >= H;
        const ratio = Math.max(W,H)/Math.min(W,H);
        // 始终自动智能切分（用户无感）：近方形不切（字已大、切反而切断字）；长条形才切，最多3片
        const n = ratio > 1.3 ? Math.min(3, Math.max(2, Math.round(ratio/1.2))) : 1;
        const fullLong  = landscape ? W : H;               // 长边像素
        const shortSide = landscape ? H : W;               // 短边像素
        // 切分点落在行间/列间空白（n=1 时为 []），并留 8% 重叠双保险，确保不切断字
        const cutRatios = findCutRatios(img, W, H, landscape, n);
        const cuts = cutRatios.map(r=>Math.round(r*fullLong));
        const ov = Math.round(fullLong/n*0.08);
        const bounds = [];
        for(let i=0;i<n;i++){
          const lo = i===0 ? 0 : Math.max(0, cuts[i-1]-ov);
          const hi = i===n-1 ? fullLong : Math.min(fullLong, cuts[i]+ov);
          bounds.push([lo,hi]);
        }
        const tiles = [];
        for(let i=0;i<n;i++){
          const [lo,hi] = bounds[i];
          const span = hi-lo;                                    // 本片在长边方向的跨度
          const k = Math.min(1, 1280/Math.max(span, shortSide)); // 每片长边≤1280px，不放大（配合切分字仍够大）
          const pos = lo;                                        // 从 lo 开始截取
          const c = document.createElement('canvas');
          const ctx = c.getContext('2d');
          if(landscape){
            c.width = Math.round(span*k); c.height = Math.round(H*k);
            ctx.drawImage(img, -Math.round(pos*k), 0, Math.round(W*k), Math.round(H*k));
          }else{
            c.width = Math.round(W*k); c.height = Math.round(span*k);
            ctx.drawImage(img, 0, -Math.round(pos*k), Math.round(W*k), Math.round(H*k));
          }
          if(isBlankTile(c)){ c.width = 0; rej(new Error('DECODE_BLANK')); return; }   // 解码失败的黑图，直接报错不让它混进识别
          tiles.push(c.toDataURL('image/jpeg',0.72));
          c.width = 0;   // 及时释放，避免手机内存压力
        }
        // 整张原图预览（缩略图/看大图用，长边≤1200px），切分过程对用户完全无感
        const pk = Math.min(1, 1200/Math.max(W,H));
        const pc = document.createElement('canvas');
        pc.width = Math.round(W*pk); pc.height = Math.round(H*pk);
        pc.getContext('2d').drawImage(img, 0, 0, pc.width, pc.height);
        const preview = pc.toDataURL('image/jpeg',0.75);
        pc.width = 0;
        res({ tiles: tiles, preview: preview });
      }catch(err){ rej(err); }
    };
    img.onerror = ()=>rej(new Error('DECODE_FAIL'));
    img.src = src;
  });
}
function extractJSON(text){
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if(s<0 || e<=s) return null;
  try{ return JSON.parse(text.slice(s,e+1)); }catch(err){ return null; }
}
function fmtScanError(e){
  const officialHost = (()=>{ try{ return new URL(CLOUD_CONFIG.endpoint).host; }catch(err){ return ''; } })();
  const code = e && e.error && e.error.code || '';
  if(location.host !== officialHost) return '当前是备份版（GitHub Pages），AI 识别仅限正式版使用。请打开正式版链接：'+CLOUD_CONFIG.endpoint;
  if(code.indexOf('auth_')===0) return '识别服务拒绝了本次请求（发布域名不匹配）。请在正式发布的在线版中使用拍照识错。';
  if(code.indexOf('quota_')===0) return 'AI 识别额度已用完或限流中，请稍后再试。';
  if(code.indexOf('gateway_')===0 || code.indexOf('model_')===0) return 'AI 服务暂时不可用，请稍后点「开始识别」重试。';
  return '识别失败：' + ((e && e.message) || '未知错误') + '，请重试。';
}
let _visionCache;   // undefined=未查询；对象=已缓存模型；null=查过但暂时没有视觉模型
let _visionNullAt = 0;  // null 结果的时间戳，用于短 TTL 重试
/* 视觉模型优先级：真实对比测试（用一张有4个真错字+多红勾的已批改听写纸）发现，
   deepseek-v4.1-flash 虽快(≈2s)但会把红勾对字误认红圈、甚至幻觉出词语外的字(如"光"→"耀")；
   glm-5.3-flash(整图≈9s，切分后每片更快)能正确读出红勾/红圈、4/4命中真错字。准确率优先，故 glm 排首位。
   配合低思考强度(effort:low)与红笔语义提示词；若首选模型下架按序降级。 */
const VISION_PRIORITY = ['glm-5.3-flash','deepseek-v4.1-flash','deepseek-v4-flash','minimax-m3.1-flash'];
async function getVisionModel(cloud){
  // 查到模型就长期缓存；没查到(null)只缓存 5 分钟，避免模型临时不可用时永久锁死识别功能
  if(_visionCache !== undefined){
    if(_visionCache && _visionCache.id) return _visionCache;
    if(_visionCache === null && _visionNullAt && Date.now() - _visionNullAt < 5*60*1000) return null;
  }
  const models = await cloud.llm.models.list();
  try{ console.log('[错题本] 可用模型:', models.map(m=>({id:m.id, img:m.supportsImages, off:m.disabled}))); }catch(e){}
  const usable = models.filter(m=>m.enabled!==false && m.disabled!==true && m.supportsImages===true);
  let pick = null;
  for(const id of VISION_PRIORITY){ pick = usable.find(m=>m.id===id); if(pick) break; }
  if(!pick) pick = usable[0] || null;
  _visionCache = pick ? { id: pick.id, effort: 'low' } : null;
  _visionNullAt = pick ? 0 : Date.now();
  return _visionCache;
}
async function scanPhoto(){
  if(!PHOTOS.length) return;
  const btn = document.getElementById('btnscan');
  btn.disabled = true;
  const t0 = Date.now();
  try{
    const cloud = getCloud();
    if(!cloud) throw new Error('云服务组件未加载，请检查网络后刷新页面');
    const vision = await getVisionModel(cloud);
    if(!vision) throw new Error('当前环境没有可用的视觉模型');
    /* 并发识别：6 路并行；单片超时 45 秒硬截止（防慢请求挂死拖到 124 秒）；
       流式读取（云服务强制要求 stream:true）；仅「解析失败」这类快速错误才重试，网络超时不重试（重试大概率还是超时，只会翻倍耗时）。 */
    const CONC = 6;
    const TIMEOUT_MS = 45000;
    const results = new Array(PHOTOS.length).fill(null);
    const fails = new Array(PHOTOS.length).fill(null);
    const gidTiles = {};   // gid → 该照片的切片索引数组
    PHOTOS.forEach((p,i)=>{ (gidTiles[p.gid]=gidTiles[p.gid]||[]).push(i); });
    const totalGids = Object.keys(gidTiles).length;   // 原照片张数（切片不算新照片）
    const flushedGids = {};   // 已把结果追加到核对表的照片（防重复 flush）
    /* 流式展示：识别开始时先清空上一次结果、显示核对区、禁用加入按钮；
       每有一张原照片的所有切片识别完，就把该照片结果追加进核对表。 */
    PENDING = []; SEEN_CHARS = {};
    const scanlistEl = document.getElementById('scanlist');
    const scanresEl = document.getElementById('scanres');
    const addBtn = document.getElementById('btnaddall');
    if(scanlistEl) scanlistEl.innerHTML = '';
    if(scanresEl) scanresEl.style.display = 'block';
    if(addBtn) addBtn.disabled = true;
    let next = 0, doneN = 0;
    /* 追加一张照片的识别结果到核对表（保留此前已勾选状态）。
       同一照片内按字去重（切分重叠区可能重复识别），不同照片仍分别保留。 */
    const flushGid = (g)=>{
      if(flushedGids[g]) return;
      flushedGids[g] = true;
      const label = (PHOTOS[gidTiles[g][0]]||{}).label || ('图'+g);
      const merged = [];
      const seen = {};
      gidTiles[g].forEach(i=>{
        const errs = results[i];
        if(!errs) return;
        errs.forEach(x=>{
          const ch = (x.char||'').trim();
          if(!ch || seen[ch]) return;
          seen[ch] = true;
          x._src = label;   // 来源统一显示当前原照片编号「图N」
          merged.push(x);
        });
      });
      if(merged.length) appendScanResults(merged);
    };
    setStatus(totalGids>1?('正在识别 0/'+totalGids+' 张照片…'):'正在识别，一般 10~20 秒，最长 45 秒…');
    const callOnce = async (i, signal)=>{
      let answer = '';
      // 注意：本云服务强制要求 stream:true（非流式会被服务端拒绝），必须流式读取
      for await (const chunk of cloud.llm.chat.completions.create({
        model: vision.id,
        signal: signal,                    // 超时/取消时真正中止 HTTP 流，避免后台请求堆积拖慢整批
        messages: [
          { role:'system', content: SCAN_SYS_PROMPT },
          { role:'user', content: [
            { type:'image_url', image_url:{ url: PHOTOS[i].src } },
            { type:'text', text:'按约定输出 JSON。' }
          ]}
        ],
        stream: true,
        response_format: { type:'json_object' },
        // 低思考强度：听写识别是简单 OCR，无需高强度推理，可大幅缩短耗时
        reasoning: { effort: vision.effort || 'low' }
      })){
        const d = chunk.choices[0] && chunk.choices[0].delta;
        if(d && d.content) answer += d.content;
      }
      const data = extractJSON(answer);
      if(!data || !Array.isArray(data.errors)){ const e = new Error('结果解析失败'); e.fast = true; throw e; }
      return { errors: normalizeErrors(data.errors), skipped: !!data.skip };
    };
    const recognizeOne = async (i)=>{
      let lastErr = null;
      for(let attempt=0; attempt<2; attempt++){
        const ctrl = new AbortController();
        activeScanControllers.add(ctrl);
        let timer = null;
        try{
          // 45 秒硬超时：不仅 Promise.race 放行，还 abort 掉底层 HTTP 流，
          // 否则超时的请求仍在后台消费 token、占用连接，越扫越慢。
          return await Promise.race([
            callOnce(i, ctrl.signal),
            new Promise((_,rej)=>{ timer = setTimeout(()=>{ ctrl.abort(); rej(new Error('单片超时')); }, TIMEOUT_MS); })
          ]);
        }catch(err){
          lastErr = err;
          if(!err.fast) break;   // 网络/超时类错误不重试，避免耗时翻倍
        }finally{
          if(timer) clearTimeout(timer);
          activeScanControllers.delete(ctrl);
        }
      }
      throw lastErr || new Error('识别失败');
    };
    const skippedGids = new Set();   // 被 AI 判定为"非听写图"的原照片（干扰图），结果不采纳
    const worker = async ()=>{
      while(next < PHOTOS.length){
        const i = next++;
        try{
          const out = await recognizeOne(i);
          if(out.skipped && !out.errors.length){
            results[i] = [];                  // 干扰图=本片确定无错字，作为完成信号参与 every()
            skippedGids.add(PHOTOS[i].gid);   // 仅用于统计提示，不参与完成判断（防多切片照片提前 flush）
          }else{
            out.errors.forEach(x=>{ x._src = PHOTOS[i].label; x._gid = PHOTOS[i].gid; });
            results[i] = out.errors;
          }
        }catch(err){
          fails[i] = err;
        }
        doneN++;
        // 该照片的所有切片都回来了 → 立即把结果追加进核对表
        const g = PHOTOS[i].gid;
        if(gidTiles[g].every(idx=>results[idx]!==null || fails[idx]!==null)) flushGid(g);
        const doneGids = new Set();
        for(let k=0;k<PHOTOS.length;k++){ if(results[k]!==null || fails[k]) doneGids.add(PHOTOS[k].gid); }
        setStatus('正在识别 '+doneGids.size+'/'+totalGids+' 张照片…'+(PENDING.length?'（已发现 '+PENDING.length+' 个错字）':''));
      }
    };
    await Promise.all(Array.from({length:Math.min(CONC,PHOTOS.length)}, worker));
    // 兜底：确保所有照片都已 flush（正常流程 worker 里已逐个 flush）
    Object.keys(gidTiles).forEach(flushGid);
    /* 关键：只要有任何一片「成功返回」（哪怕是空的"没有错字"结果）就算识别成功。
       不能因为一次错字都没发现就报错——已批改全对的作业、或确实全对的作业，AI 正确返回空结果。
       仅当所有切片都真正调用失败时才判为识别失败。 */
    if(!results.some(r=>r!==null) && !skippedGids.size){
      throw (fails.find(f=>f) || new Error('识别失败'));
    }
    // 被判定为干扰图（非听写纸）的照片不计入失败
    const okGids = new Set([...Object.keys(gidTiles).filter(g=>flushedGids[g]), ...skippedGids]);
    const realFails = fails.filter(f=>f);   // 跳过片已写入 results[i]=[]，不会进入 fails
    renderScanResults([], skippedGids.size);   // 仅用于"零结果"兜底提示（有结果时函数内部直接返回）
    let msg = '识别完成（'+Math.round((Date.now()-t0)/1000)+' 秒），共发现 '+PENDING.length+' 个错字，请逐条核对';
    if(skippedGids.size) msg += '；'+skippedGids.size+' 张图非听写内容已忽略';
    setStatus(msg,'ok');
    if(realFails.length){
      setStatus('成功 '+okGids.size+' 张，'+realFails.length+' 片失败；成功部分已列出','err');
    }
    if(addBtn) addBtn.disabled = false;   // 全部识别完成，允许加入错题本
  }catch(e){
    setStatus(fmtScanError(e),'err');
    // 全部失败时若无任何结果，隐藏空的核对区；若已有部分成功结果则允许加入
    if(!PENDING.length && scanresEl) scanresEl.style.display = 'none';
    if(addBtn) addBtn.disabled = !PENDING.length;
  }finally{
    btn.disabled = !PHOTOS.length;
  }
}
/* 核对页词语展示：把 AI 认定被圈的位置（pos）用下划线标出，方便一眼看出定位是否对。
   AI 自洽但定位错时（漏写"轻"却报"快"），此处能让人眼立刻发现。 */
function markWord(it){
  const w = String(it.word||'');
  if(!w) return '—';
  const p = parseInt(it.pos,10);
  if(!(p>=1 && p<=w.length)) return esc(w);
  const at = w.charAt(p-1);
  let html = esc(w.slice(0,p-1)) + '<b style="color:#C0392B;border-bottom:2px solid #C0392B">'+esc(at)+'</b>' + esc(w.slice(p));
  if(at !== it.char) html += ' <span style="color:#C0392B;font-size:12px">⚠位置与结果不符</span>';
  return html;
}
/* 流式追加：把新识别的一批结果转成 PENDING 项并整表重绘。
   状态存在 PENDING 的 checked 里，重绘不会丢掉用户已勾选/取消的选择。 */
function appendScanResults(errs){
  errs.forEach(x=>{
    const ch = (x.char||'').slice(0,1);
    if(!ch) return;
    const dup = DATA.some(d=>d.char===ch);
    const dupInBatch = !!SEEN_CHARS[ch]; SEEN_CHARS[ch] = true;
    const defaultOn = !dup && !dupInBatch;
    PENDING.push({
      char:ch, pinyin:x.pinyin||'', word:x.word||'',
      etype:['部件缺失','形近混淆','同音别字','笔顺/结构','其他'].includes(x.etype)?x.etype:'其他',
      comp:x.comp||'', struct:x.struct||'', note:x.note||'', src:x._src||'', fixed:x._fixed||'', pos:x.pos||'',
      dup:dup, dupInBatch:dupInBatch, checked:defaultOn
    });
  });
  paintScanList();
}
/* 整表重绘（从 PENDING 渲染，保留每条 checked、dup、dupInBatch） */
function paintScanList(){
  const list = document.getElementById('scanlist'); if(!list) return;
  list.innerHTML = PENDING.map((it,i)=>{
    return '<div class="scanrow '+(it.checked?'row-on':'row-off')+'" id="row_'+i+'">'
      + '<input type="checkbox" class="sc-ck" id="ck_'+i+'"'+(it.checked?' checked':'')+(it.char?'':' disabled')+' onchange="toggleRow('+i+',this.checked)" aria-label="加入 '+esc(it.char||'该字')+'">'
      + '<span class="ro-field ro-char">'+(it.char?esc(it.char):'<span style="color:#bbb;font-size:13px">未识别</span>')+'</span>'
      + '<span class="ro-field ro-py">'+(it.pinyin?esc(it.pinyin):'—')+'</span>'
      + '<span class="ro-field ro-word">'+markWord(it)+'</span>'
      + '<span class="ro-field ro-etype">'+esc(it.etype)+'</span>'
      + '<span class="ro-field ro-comp">'+(it.comp?esc(it.comp):'—')+'</span>'
      + (it.src?'<span class="src-tag">'+esc(it.src)+'</span>':'')
      + (it.dup?'<span class="dup">已在错题本，默认不加入</span>':'')
      + (it.dupInBatch?'<span class="dup">本批重复出现，默认不加入</span>':'')
      + (it.note?'<div class="sc-note">AI 判断：'+esc(it.note)+(it.fixed?' <span style="color:#1a7f37">（已'+esc(it.fixed)+'校正）</span>':'')+'</div>':'')
      + (!it.note && it.fixed?'<div class="sc-note"><span style="color:#1a7f37">已'+esc(it.fixed)+'校正</span></div>':'')
      + '</div>';
  }).join('');
}
/* 零结果兜底：全部识别完仍没发现错字时显示说明。有结果时 PENDING 已由 appendScanResults 显示，此处不重复渲染。 */
function renderScanResults(errors, skippedN){
  if(PENDING.length) return;
  const list = document.getElementById('scanlist');
  const box = document.getElementById('scanres');
  if(box) box.style.display = 'block';
  if(!list) return;
  const skipTip = skippedN ? '<br>其中 '+skippedN+' 张图被识别为非听写内容（如风景/印刷品/截图），已自动忽略，不影响其他照片。' : '';
  list.innerHTML = '<p style="font-size:13px;color:#888;padding:8px 0;line-height:1.8">AI 识别完成，没有发现错字。'+skipTip+'如果这是老师已批改、全部打红勾的作业，说明确实全对，这是正常结果。<br>如果确定有错字：请只拍孩子手写的听写/作业区域（拍近一点、光线充足），重试；或在「错字本」手动录入。</p>';
}
/* 勾选/取消勾选：只更新状态与视觉，不改变识别内容 */
function toggleRow(i, on){
  PENDING[i].checked = on;
  const row = document.getElementById('row_'+i);
  if(row){ row.classList.toggle('row-on', on); row.classList.toggle('row-off', !on); }
}
function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function confirmAdd(){
  let added = 0, skipped = 0;
  PENDING.forEach((it,i)=>{
    if(!it.checked) return;
    const ch = (it.char||'').trim().slice(0,1);
    if(!ch){ skipped++; return; }
    if(DATA.some(x=>x.char===ch)){ skipped++; return; }
    DATA.push(normalizeItem({
      id:Date.now()+i, char:ch,
      pinyin:(it.pinyin||'').trim(),
      word:(it.word||'').trim(),
      comp:(it.comp||'').trim(),
      struct:it.struct||'', strokes:0,
      etype:it.etype||'其他',
      level:0, streak:0, due:todayStr(), hist:[]
    }));
    added++;
  });
  if(added){ save(DATA); renderAll(); }
  document.getElementById('scanres').style.display = 'none';
  PHOTO_RESET();
  setStatus(added?('已加入 '+added+' 个错字'+(skipped?('，跳过 '+skipped+' 个（重复或为空）'):'')):'没有加入任何错字','ok');
  if(added) document.querySelector('.tab-btn[data-t="today"]').click();
}
function PHOTO_RESET(){
  activeScanControllers.forEach(c=>{ try{ c.abort(); }catch(e){} }); activeScanControllers.clear();  // 中止仍在后台的识别请求
  PHOTOS = []; ORIGINALS = []; PENDING = []; SEEN_CHARS = {}; PHOTO_SEQ = 0;
  const addBtn = document.getElementById('btnaddall'); if(addBtn) addBtn.disabled = true;
  document.getElementById('phprev').innerHTML = '';
  const cam = document.getElementById('phfile_cam'), alb = document.getElementById('phfile_alb');
  if(cam) cam.value = '';
  if(alb) alb.value = '';
  document.getElementById('btnscan').disabled = true;
}


if(new URLSearchParams(location.search).has('sheet')){
  document.body.classList.add('sheetmode');
  const shared = new URLSearchParams(location.search).get('d');
  const packed = shared ? unpackSheet(shared) : null;
  buildSheet(packed ? packed.items : null, packed ? packed.date : null);
  renderSheetBar(shared || '');
  hideBoot();
}else{
  const btns = document.querySelectorAll('.tab-bar .tab-btn');
  btns.forEach(b=>{
    b.onclick = ()=>activateTab(b.dataset.t);
  });
  renderAll();
  renderScan();   // 拍照识错页只渲染一次，避免批改操作时重置识别状态
  window.__appReady = true;
  const wantTab = new URLSearchParams(location.search).get('tab');   // 支持 ?tab=scan / ?tab=about 直达
  if(wantTab) activateTab(wantTab);
}
function activateTab(t){
  document.querySelectorAll('.tab-bar .tab-btn').forEach(x=>x.classList.toggle('active', x.dataset.t===t));
  const hb = document.getElementById('helpbtn');
  if(hb) hb.classList.toggle('on', t==='about');
  const st = document.getElementById('subtip');
  if(st) st.style.display = (t==='about')?'none':'';   // 说明页已含复习节奏，隐藏顶部副标题避免重复
  ['today','manage','scan','stats','about'].forEach(v=>{
    document.getElementById(v).style.display = (v===t)?'':'none';
  });
  window.scrollTo({top:0});
}
/* 淡出并移除启动画面（全局，主流程与 sheet 快照页都会调用） */
function hideBoot(){
  try{
    var bs=document.getElementById('bootscreen');
    if(!bs) return;
    /* 长空闲冷启动时脚本编译缓存被回收：必须等启动画面真实绘制过一帧再淡出，避免用户看到白屏 */
    var elapsed = Date.now() - (window.__bootAt || Date.now());
    var wait = Math.max(0, 100 - elapsed);
    setTimeout(function(){
      var go = function(){ bs.style.transition='opacity .18s'; bs.style.opacity='0'; setTimeout(function(){ bs.remove(); },200); };
      if(window.requestAnimationFrame) requestAnimationFrame(function(){ requestAnimationFrame(go); });
      else go();
    }, wait);
  }catch(e){}
}
function renderAll(){ renderToday(); renderManage(); renderStats(); hideBoot(); }

/* ---------- 主屏幕 App 自动更新 ----------
   服务器未返回 Cache-Control，浏览器对 HTML 走启发式缓存，导致装到主屏后一直打开旧版。
   启动时用 no-store + 随机参数拉取线上最新 HTML，比对 APP_VERSION；发现新版则提示并自动重载。
   检测放在启动流程之后、延迟执行，不占用秒开的首屏时间；任何异常都静默失败，绝不影响离线使用。 */
function checkAppUpdate(){
  setTimeout(async ()=>{
    try{
      const u = new URL(location.href);
      u.searchParams.set('_cv', Date.now()+'');          // 破缓存参数，避免拿到缓存的旧 HTML
      const res = await fetch(u.toString(), { cache:'no-store' });
      if(!res || !res.ok) return;
      const html = await res.text();
      const m = html.match(/const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
      if(!m || m[1] === APP_VERSION) return;             // 取不到版本号或已是最新 → 不动
      // 发现新版本：轻量提示后自动重载（带破缓存参数），确保拿到新版
      let tip = document.getElementById('updatetip');
      if(!tip){
        tip = document.createElement('div');
        tip.id = 'updatetip';
        tip.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:20000;'
          + 'background:rgba(30,30,40,.92);color:#fff;padding:11px 20px;border-radius:22px;font-size:13px;'
          + 'box-shadow:0 6px 20px rgba(0,0,0,.25);white-space:nowrap';
        document.body.appendChild(tip);
      }
      tip.textContent = '发现新版本，正在自动更新…';
      setTimeout(async ()=>{
        try{
          if(window.caches && caches.keys){
            const ks = await caches.keys();
            await Promise.all(ks.filter(function(k){ return String(k).indexOf('cuotiben-shell-')===0; })
              .map(function(k){ return caches.delete(k); }));
          }
        }catch(e){}
        const r = new URL(location.href);
        r.searchParams.set('_v', m[1]);                  // 重载也带参数，绕过启发式缓存
        location.replace(r.toString());
      }, 1200);
    }catch(e){ /* 离线/失败：静默跳过，不影响使用 */ }
  }, 1500);                                             // 延迟 1.5 秒，避开首屏加载
}

/* 云同步会话恢复（微信回调 → 拉取云端 → 合并本地），失败也不影响本地使用 */
/* 启动调用已移到 SDK 加载之后（见下方启动脚本），让首屏渲染不被 SDK 解析阻塞 */
/* 只刷新数据展示区，不重建「新增错字」表单——避免批改/改级时把用户正在输入的内容清空、焦点丢失 */
function renderDataOnly(){ renderToday(); renderManageList(); renderStats(); }
/* 管理页拆两块：表单只渲染一次；列表单独刷新，避免频繁重建输入框 */
function renderManageList(){
  const box = document.getElementById('managelist'); if(!box) return;
  const dupCnt = Object.values(DATA.reduce((m,x)=>{const k=x.char||'';m[k]=(m[k]||0)+1;return m;},{})).filter(n=>n>1).length;
  let h = '<div class="card"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">'
    + '<b>全部错字（'+DATA.length+'）</b>'
    + '<span style="display:flex;gap:8px;flex-wrap:wrap">'
    + (dupCnt?'<button class="b-sm ghost btns" style="color:#1D9E75;border-color:#1D9E75" onclick="dedupeChars()">🔀 去除重复（'+dupCnt+'）</button>':'')
    + (DATA.length?'<button class="b-sm ghost btns" style="color:#999;background:transparent;border:1px solid #e0e0e0" onclick="clearAllChars()">清空全部</button>':'')
    + '</span></div><div class="zlist">';
  const etCls = {'部件缺失':'blue','形近混淆':'orange','同音别字':'orange','笔顺/结构':'','其他':'gray'};
  DATA.forEach(it=>{
    const hist = (it.hist||[]).map(r=>r.ok?'对':'<span style="color:#c0392b">错</span>').join(' ').slice(0,40) || '暂无';
    h += '<div class="zrow"><div class="zchar">'+esc(it.char)+'</div><div class="zbody">'
      + '<div class="zline1"><span class="zpy">'+esc(it.pinyin)+'</span><span class="zwd">'+esc(it.word)+'</span>'
      + '<span class="zet '+(etCls[it.etype]||'')+'">'+esc(it.etype)+'</span></div>'
      + '<div class="zline2"><select onchange="setLevel('+it.id+',this.value)">'
      + LV.map((n,i)=>'<option value="'+i+'"'+(i===it.level?' selected':'')+'>'+n+'</option>').join('')
      + '</select>' + (it.graduated
          ? '<span class="zprog" style="color:#1D9E75">🎓 已毕业</span>'
          : '<span class="zprog">'+dots(it.streak)+'　'+ROUND_LABEL[Math.min(it.streak||0,GRAD_AFTER-1)]+'</span>')
      + '</div>'
      + '<div class="zline3"><span>到期 <b>'+esc(it.due)+'</b></span><span>对错史 <b>'+hist+'</b></span></div>'
      + '</div><button class="zdel" onclick="delChar('+it.id+')">删除</button></div>';
  });
  h += '</div></div>';
  box.innerHTML = h;
}
