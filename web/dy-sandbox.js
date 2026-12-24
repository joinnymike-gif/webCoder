/* WebIDE Douyin Xiaozhan AI Mini-Game Sandbox Runtime
 * Shadow-DOM isolated chrome + pure user document.body, calibrated real-device safe areas & DPR,
 * ESM importmap & CommonJS require, XHR/fetch/Audio/Worker/localStorage shims,
 * touch-to-click synthesis, hardware multi-touch passthrough, Feed gesture conflict guard,
 * simulated soft keyboard & local Ad overlays, full local tt.* SDK, composite DOM+Canvas capture,
 * and deterministic Agent automation primitives.
 * Strictly 100% browser-local: zero server interaction, zero dynamic code compilation, zero CDN. */
(function () {
  'use strict';

  const origShell = document.getElementById('dy-shell');
  const outerCssLink = document.querySelector('link[href*="/dy-sandbox.css"]');
  const origRaf = window.requestAnimationFrame.bind(window);
  const origCaf = window.cancelAnimationFrame.bind(window);
  const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  const origAudioCtor = window.Audio;
  const origAudioCtxCtor = window.AudioContext || window.webkitAudioContext || null;
  const origWorkerCtor = typeof window.Worker === 'function' ? window.Worker : null;
  const origXhrOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;
  const origXhrSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  const origDocGetById = document.getElementById.bind(document);
  const origDocQuery = document.querySelector.bind(document);
  const origDocReadyStateDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'readyState');

  // ---------- Shadow-DOM Chrome Host Isolation ----------
  const chromeHost = document.createElement('div');
  chromeHost.id = 'dy-chrome-host';
  chromeHost.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;overflow:hidden;';
  const shadow = chromeHost.attachShadow({ mode: 'open' });
  if (outerCssLink) {
    const clonedCss = document.createElement('link');
    clonedCss.rel = 'stylesheet';
    clonedCss.href = outerCssLink.href;
    shadow.append(clonedCss);
    outerCssLink.disabled = true;
  }
  const shell = origShell || document.createElement('div');
  shell.id = 'dy-shell';
  shadow.append(shell);
  document.documentElement.append(chromeHost);

  const baseStyle = document.createElement('style');
  baseStyle.id = 'dy-base-style';
  document.head.append(baseStyle);

  const viewport = document.body;
  let sessionToken = '';
  let simReadyState = 'complete';
  let isGameJsMode = false;
  let warnedDomInGameJs = false;

  const state = {
    files: {},
    device: { id: 'iphone15', name: 'iPhone 15 / 15 Pro', width: 393, height: 852, dpr: 3, notch: 'island', platform: 'ios' },
    orientation: 'portrait',
    controlMode: 'multitouch',
    feedChrome: true,
    safeOverlay: false,
    vpad: false,
    pinchLock: false,
    pinMode: false,
    recording: false,
    userGestureUnlocked: false,
    gestureConflicts: 0,
    coldStartAdViolation: false,
    keyboardHeight: 0,
    activeKbdTarget: null,
    activeKbdOpts: null,
    isHidden: false,
    scene: 'feed', // feed | detail
    openplay: { feed_only: false, customDetailEntryButton: false, feedOrientation: null, deviceOrientation: null, feedEntry: '', detailEntry: '' },
    platformBtnVisible: true,
    feedReady: false,
    feedReadyMs: 0,
    preferredFps: 0,
    archiveText: '',
    dyCliViolations: [],
    lastUserRafTs: 0,
    didUseRafBeforeHide: false,
    clipboardText: '',
    store: new Map(),
    lsStore: new Map(),
    ssStore: new Map(),
    virtualFs: new Map(),
    rankData: new Map(),
    activeAudioEls: new Set(),
    activeAudioCtxs: new Set(),
    activeInnerAudios: new Set(),
    webglContexts: new Set(),
    gameState: {},
    reportedHitBoxes: [],
    env: {
      network: 'wifi', // wifi | 4g | 3g | none
      strictHttps: true,
      allowlist: [],
      mockRules: [],
      autoplayGuard: true,
      feedGestureGuard: true,
      strictWebgl: false,
      perfProfile: 'native', // native | 60fps | 30fps-lowend | janky-thermal
      sdkMode: 'hybrid', // hybrid | xiaozhan3 | minigame-tt
      loggedIn: true,
      launchScene: 'xiaozhan_feed',
      mockUser: { nickName: '抖音测试玩家', avatarUrl: '' },
    },
    sensors: {
      accelActive: false,
      gyroActive: false,
      ax: 0, ay: -9.8, az: 0,
      alpha: 0, beta: 0, gamma: 0,
    },
    listeners: {
      touchStart: new Set(), touchMove: new Set(), touchEnd: new Set(), touchCancel: new Set(),
      keyDown: new Set(), keyUp: new Set(),
      show: new Set(), hide: new Set(), error: new Set(),
      memoryWarning: new Set(), windowResize: new Set(),
      audioInterruptBegin: new Set(), audioInterruptEnd: new Set(),
      networkStatus: new Set(),
      keyboardInput: new Set(), keyboardConfirm: new Set(), keyboardComplete: new Set(), keyboardHeight: new Set(),
      accel: new Set(), gyro: new Set(),
      share: new Set(),
      privacyAuth: new Set(),
      dyReady: new Set(), dyLifecycle: new Set(), dyScene: new Set(), dySafeArea: new Set(),
    },
    runSeq: 0,
    bootStartMs: performance.now(),
    bootMs: 0,
    errorCount: 0,
    frameTimes: [],
    allFps: [],
    minFps: 999,
    jankFrames: 0,
    lastRafTs: 0,
    lastMetricsEmit: 0,
    lastInputTs: 0,
    inputLatencyMs: 0,
    maxMultiTouch: 0,
    frameHash: '',
    prevFrameHash: '',
    frozenTicks: 0,
    isBlank: false,
    isFrozen: false,
    nonBlackRatio: 1,
    warnedAndroidCanvasApis: new Set(),
    mountedHtmlEntry: '',
    lastPixelSampleTs: 0,
    lastCanvasSize: '0×0',
    blobUrls: [],
    assetBytesCache: new Map(),
    assetUrlCache: new Map(),
    esmUrlMap: new Map(),
    cjsRegistry: new Map(),
    cjsCache: new Map(),
    subpackages: [],
    loadedSubpkgs: new Set(),
  };

  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
    woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
    json: 'application/json', wasm: 'application/wasm', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', txt: 'text/plain',
  };

  const STORAGE_MAX_KEY_BYTES = 1024 * 1024;
  const STORAGE_MAX_TOTAL_BYTES = 10 * 1024 * 1024;
  const ARCHIVE_MAX_BYTES = 512000; // Official Douyin Xiaozhan 500 KB cloud archive cap

  function utf8Bytes(str) {
    return new TextEncoder().encode(String(str ?? '')).length;
  }

  function recordCliViolation(code, message) {
    const msg = String(message || code);
    if (!state.dyCliViolations.some(v => v.code === code && v.message === msg)) {
      state.dyCliViolations.push({ code, message: msg, time: Date.now() });
    }
    emitEvent(`cli:${code}`, { message: msg });
    emitConsole('warn', [`[CLI规则 ${code}] ${msg}`]);
  }

  function dataUrlToBytes(dataUrl) {
    const idx = dataUrl.indexOf(';base64,');
    if (idx < 0) return new Uint8Array(0);
    const bin = atob(dataUrl.slice(idx + 8));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function normPath(p) {
    const raw = String(p || '').replace(/\\/g, '/').split(/[?#]/)[0];
    const parts = [];
    for (const seg of raw.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (parts.length) parts.pop(); continue; }
      parts.push(seg);
    }
    return parts.join('/');
  }

  function resolveRelPath(ref, baseFile = '') {
    const s = String(ref || '').trim();
    if (!s || /^(https?:|data:|blob:|#|ttfile:|dy-mod\/)/i.test(s)) return s;
    const clean = s.split(/[?#]/)[0].replace(/\\/g, '/');
    if (clean.startsWith('/')) return normPath(clean);
    const dirParts = baseFile ? normPath(baseFile).split('/').slice(0, -1) : [];
    return normPath([...dirParts, clean].join('/'));
  }

  function resolveBundleKey(ref, baseFile = '') {
    const cand = resolveRelPath(ref, baseFile);
    if (cand in state.files) return cand;
    for (const ext of ['.js', '.mjs', '.json', '/index.js', '/index.mjs']) {
      if ((cand + ext) in state.files) return cand + ext;
    }
    return null;
  }

  function fileToBytes(val, cacheKey = '') {
    if (cacheKey && state.assetBytesCache.has(cacheKey)) return state.assetBytesCache.get(cacheKey);
    const bytes = (typeof val === 'string' && val.startsWith('data:'))
      ? dataUrlToBytes(val)
      : new TextEncoder().encode(String(val ?? ''));
    if (cacheKey) state.assetBytesCache.set(cacheKey, bytes);
    return bytes;
  }

  function fileMime(key) {
    const ext = (String(key).split('.').pop() || '').toLowerCase();
    return MIME_BY_EXT[ext] || 'application/octet-stream';
  }

  function checkAbsoluteLocalPath(ref, context) {
    const s = String(ref || '').trim();
    if (s.startsWith('/') && !s.startsWith('//') && !/^\/dy-sandbox\./.test(s)) {
      emitEvent('compat.absolutePath', { path: s, context });
      emitConsole('warn', [`[真机兼容] 检测到根绝对路径 "${s}" (${context})，小站子路径部署时可能 404，请改用相对路径 "./..."`]);
    }
  }

  function safeClone(val, depth = 0, seen = new WeakSet()) {
    if (depth > 6 || val === null || val === undefined) return val;
    const t = typeof val;
    if (t === 'string' || t === 'number' || t === 'boolean') return val;
    if (t === 'function') return '[Function]';
    if (t === 'symbol' || t === 'bigint') return String(val);
    if (val instanceof Error) return val.message || String(val);
    if (seen.has(val)) return '[Circular]';
    seen.add(val);
    if (Array.isArray(val)) return val.slice(0, 100).map(v => safeClone(v, depth + 1, seen));
    const out = {};
    let n = 0;
    for (const k of Object.keys(val)) {
      if (n++ >= 80) break;
      out[k] = safeClone(val[k], depth + 1, seen);
    }
    return out;
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function svgEl(tag, attrs, parent) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (parent) parent.appendChild(n);
    return n;
  }

  function send(type, payload) {
    try {
      window.parent.postMessage({ __dySandbox: 1, token: sessionToken, type, payload }, '*');
    } catch {}
  }

  function emitConsole(level, args) {
    if (level === 'error') state.errorCount++;
    const text = args.map((a) => {
      if (typeof a === 'string') return a;
      try { return JSON.stringify(safeClone(a)); } catch { return String(a); }
    }).join(' ');
    send('console', { level, text, time: Date.now() });
    if (level === 'error') {
      for (const fn of state.listeners.error) { try { fn(text); } catch {} }
    }
  }

  function emitEvent(name, data) {
    send('event', { name, data: safeClone(data), time: Date.now() });
  }

  function emitStorage() {
    const items = [];
    for (const [key, entry] of state.store.entries()) {
      const value = typeof entry === 'string' ? entry : String(entry?.raw ?? '');
      const type = typeof entry === 'string' ? 'string' : (entry?.type === 'json' ? 'json' : 'string');
      items.push({ key, value, type });
    }
    const lsItems = [];
    for (const [key, value] of state.lsStore.entries()) lsItems.push({ key, value });
    send('storage', { items, localStorage: lsItems });
  }

  let netReqSeq = 0;
  function emitNetwork(entry) {
    send('network', { id: ++netReqSeq, time: Date.now(), ...safeClone(entry) });
  }

  function unlockUserGesture() {
    if (state.userGestureUnlocked) return;
    state.userGestureUnlocked = true;
    emitEvent('audio.gestureUnlocked', {});
    for (const ac of state.activeAudioCtxs) {
      try { if (ac.state === 'suspended') ac.resume(); } catch {}
    }
  }

  let camReqSeq = 0;
  const pendingCamera = new Map();
  function requestHostCamera(mode = 'photo', facing = 'environment') {
    const reqId = ++camReqSeq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingCamera.delete(reqId);
        resolve({ ok: false, error: 'timeout' });
      }, 120000);
      pendingCamera.set(reqId, { resolve, timer });
      send('requestCamera', { reqId, mode, facing });
    });
  }

  // ---------- Console / Error Capture ----------
  for (const level of ['log', 'info', 'warn', 'error']) {
    const orig = console[level]?.bind(console);
    console[level] = (...args) => {
      orig?.(...args);
      emitConsole(level, args);
    };
  }
  window.addEventListener('error', (e) => {
    emitConsole('error', [e.message || 'Script error', e.lineno ? `(line ${e.lineno})` : '']);
  });
  window.addEventListener('unhandledrejection', (e) => {
    emitConsole('error', ['UnhandledRejection:', e.reason?.message || String(e.reason || 'unknown')]);
  });

  // ---------- Shadow-DOM Chrome Elements ----------
  const intercept = el('div', 'dy-stage-intercept');

  const topbar = el('div', 'dy-topbar');
  const statusBar = el('div', 'dy-status');
  statusBar.append(el('span', '', '19:30'), el('span', '', '5G · 92%'));
  const notch = el('div', 'dy-notch');
  const capsuleRow = el('div', 'dy-capsule-row');
  const topLeft = el('div', 'dy-topbar-left');
  const detailBackBtn = el('button', 'dy-detail-back', '← 返回推荐流');
  detailBackBtn.type = 'button';
  detailBackBtn.setAttribute('aria-label', '返回推荐流');
  detailBackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.dy?.exitDetail?.();
  });
  const fpsPill = el('span', 'dy-fps-pill', '-- FPS');
  const sceneBadge = el('span', 'dy-scene-badge', 'FEED');
  topLeft.append(detailBackBtn, fpsPill, sceneBadge);
  const capsule = el('div', 'dy-capsule');
  const capMenuBtn = el('button', 'dy-capsule-btn', '···');
  capMenuBtn.type = 'button';
  capMenuBtn.title = '更多';
  capMenuBtn.setAttribute('aria-label', '更多菜单');
  const capCloseBtn = el('button', 'dy-capsule-btn', '⊗');
  capCloseBtn.type = 'button';
  capCloseBtn.title = '关闭/切后台';
  capCloseBtn.setAttribute('aria-label', '关闭小站');
  capsule.append(capMenuBtn, el('span', 'dy-capsule-div'), capCloseBtn);
  capsuleRow.append(topLeft, capsule);
  topbar.append(statusBar, notch, capsuleRow);

  const platformCta = el('button', 'dy-platform-cta', '进入全屏畅玩 ↗');
  platformCta.type = 'button';
  platformCta.addEventListener('click', (e) => {
    e.stopPropagation();
    window.dy?.enterDetail?.();
  });

  const feedLoading = el('div', 'dy-feed-loading');
  feedLoading.append(el('strong', '', '抖音小站 Feed 首帧加载中…'), el('span', '', '等待 dy.deferFeedReady() 通知就绪'));

  const feedRail = el('div', 'dy-feed-rail');
  const railAvatar = el('div', 'dy-feed-avatar', 'AI');
  const mkRailBtn = (ic, txt, evName) => {
    const b = el('button', 'dy-rail-btn');
    b.type = 'button';
    const icEl = el('span', 'dy-rail-ic', ic);
    const txEl = el('span', '', txt);
    b.append(icEl, txEl);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (evName === 'feed.like') b.classList.toggle('liked');
      if (evName === 'feed.favorite') b.classList.toggle('starred');
      emitEvent(evName, { active: b.classList.contains('liked') || b.classList.contains('starred') });
      showToast({ title: evName === 'feed.like' ? (b.classList.contains('liked') ? '已点赞 ♥' : '取消点赞') : evName === 'feed.favorite' ? '已收藏' : evName === 'feed.comment' ? '评论区模拟' : '已触发分享', duration: 900 });
    });
    return b;
  };
  feedRail.append(
    railAvatar,
    mkRailBtn('♥', '1.8w', 'feed.like'),
    mkRailBtn('💬', '926', 'feed.comment'),
    mkRailBtn('★', '4.2k', 'feed.favorite'),
    mkRailBtn('↗', '分享', 'feed.share'),
  );

  const feedBottom = el('div', 'dy-feed-bottom');
  feedBottom.append(
    el('div', 'dy-feed-author', '@AI创作者 · 抖音小站'),
    el('div', 'dy-feed-desc', '即点即玩 AI 原生小游戏 #抖音小站 #AI小游戏'),
    el('div', 'dy-feed-tag', '🎵 小站试玩 · 本地沙箱预览'),
  );

  const homeInd = el('div', 'dy-home-ind');

  const safeLayer = el('div', 'dy-safe-layer');
  const safeTopZone = el('div', 'dy-safe-zone', '顶部状态栏/胶囊');
  const safeLeftZone = el('div', 'dy-safe-zone', '左侧刘海');
  const safeRightZone = el('div', 'dy-safe-zone', '互动栏遮挡');
  const safeBottomZone = el('div', 'dy-safe-zone', '底部信息流区');
  const safeSymZone = el('div', 'dy-safe-sym', '对称居中区');
  safeLayer.append(safeTopZone, safeLeftZone, safeRightZone, safeBottomZone, safeSymZone);

  const hudLayer = el('div', 'dy-hud-layer');
  const hudSvg = svgEl('svg', { class: 'dy-hud-svg' }, hudLayer);
  const keyToast = el('div', 'dy-key-toast', '');
  keyToast.hidden = true;
  const gestureWarn = el('div', 'dy-gesture-warn', '');
  gestureWarn.hidden = true;

  // Virtual Twin-Stick Overlay
  const vpad = el('div', 'dy-vpad');
  const vStick = el('div', 'dy-vpad-stick');
  const vKnob = el('div', 'dy-vpad-knob');
  vStick.append(vKnob);
  const vBtns = el('div', 'dy-vpad-btns');
  const mkVbtn = (cls, label, touchId, normX, normY) => {
    const b = el('button', `dy-vpad-btn ${cls}`, label);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.dataset.tid = String(touchId);
    b.dataset.nx = String(normX);
    b.dataset.ny = String(normY);
    vBtns.append(b);
    return b;
  };
  const vBtnA = mkVbtn('btn-a', 'A', 4, 0.78, 0.80);
  const vBtnB = mkVbtn('btn-b', 'B', 5, 0.64, 0.78);
  const vBtnX = mkVbtn('btn-x', 'X', 6, 0.78, 0.64);
  const vBtnY = mkVbtn('btn-y', 'Y', 7, 0.64, 0.64);
  vpad.append(vStick, vBtns);

  // Simulated Exit / Background Banner
  const exitBanner = el('div', 'dy-exit-banner');
  exitBanner.append(
    el('h3', '', '小站已切至后台'),
    el('p', '', '已触发 tt.onHide() 并暂停活跃音频，模拟用户退出或上滑切走。'),
  );
  const reenterBtn = el('button', 'dy-reenter-btn', '重新进入小站');
  reenterBtn.type = 'button';
  reenterBtn.onclick = () => triggerLifecycle('show');
  exitBanner.append(reenterBtn);

  // Simulated Soft Keyboard Drawer
  const kbdDrawer = el('div', 'dy-kbd-drawer');
  const kbdBar = el('div', 'dy-kbd-bar');
  const kbdInp = el('input', 'dy-kbd-inp');
  kbdInp.type = 'text';
  kbdInp.placeholder = '模拟手机软键盘输入…';
  const kbdDone = el('button', 'dy-kbd-done', '完成');
  kbdDone.type = 'button';
  kbdBar.append(kbdInp, kbdDone);
  const kbdKeys = el('div', 'dy-kbd-keys');
  const KBD_ROWS = [
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
    ['Z', 'X', 'C', 'V', 'B', 'N', 'M', '⌫'],
    ['空格', '收起'],
  ];
  for (const row of KBD_ROWS) {
    const rEl = el('div', 'dy-kbd-row');
    for (const k of row) {
      const btn = el('button', 'dy-kbd-key' + (k.length > 1 ? ' wide' : ''), k);
      btn.type = 'button';
      btn.onclick = () => {
        if (k === '⌫') applyKeyboardValue(kbdInp.value.slice(0, -1));
        else if (k === '空格') applyKeyboardValue(kbdInp.value + ' ');
        else if (k === '收起') closeSoftKeyboard(false);
        else applyKeyboardValue(kbdInp.value + k.toLowerCase());
      };
      rEl.append(btn);
    }
    kbdKeys.append(rEl);
  }
  kbdDrawer.append(kbdBar, kbdKeys);
  kbdInp.addEventListener('input', () => applyKeyboardValue(kbdInp.value, false));
  kbdInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') closeSoftKeyboard(true); });
  kbdDone.onclick = () => closeSoftKeyboard(true);

  // Simulated Local Ad Overlay & Banner Slot
  const adOverlay = el('div', 'dy-ad-overlay');
  const adTop = el('div', 'dy-ad-top');
  const adBadge = el('span', 'dy-ad-badge', '本地模拟广告 · 3s');
  const adActions = el('div', 'dy-ad-actions');
  const adSkipBtn = el('button', 'dy-ad-btn', '跳过 (无奖励)');
  adSkipBtn.type = 'button';
  const adCloseBtn = el('button', 'dy-ad-btn primary', '领奖关闭');
  adCloseBtn.type = 'button';
  adActions.append(adSkipBtn, adCloseBtn);
  adTop.append(adBadge, adActions);
  const adBody = el('div', 'dy-ad-body');
  const adTitle = el('strong', '', '激励视频广告模拟');
  const adDesc = el('span', '', '100% 本地模拟，不产生任何网络请求。');
  adBody.append(adTitle, adDesc);
  adOverlay.append(adTop, adBody);

  const bannerAdEl = el('div', 'dy-banner-ad');
  bannerAdEl.append(el('span', '', '📢 抖音小站 Banner 广告占位 (本地模拟)'));
  const bannerAdClose = el('button', '', '×');
  bannerAdClose.type = 'button';
  bannerAdClose.onclick = () => bannerAdEl.classList.remove('on');
  bannerAdEl.append(bannerAdClose);

  shell.append(intercept, safeLayer, topbar, feedRail, feedBottom, platformCta, homeInd, vpad, bannerAdEl, feedLoading, hudLayer, keyToast, gestureWarn, kbdDrawer, exitBanner, adOverlay);

  // Capsule Interactive Handlers
  capCloseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerLifecycle('hide');
  });
  capMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showActionSheet({
      itemList: [state.scene === 'feed' ? '进入全屏详情页 (dy.enterDetail)' : '返回推荐流 (dy.exitDetail)', '转发给好友 (模拟)', '添加到桌面 (模拟)', '触发内存告警 (onMemoryWarning)', '重新加载小站'],
      success(res) {
        if (res.tapIndex === 0) { if (state.scene === 'feed') window.dy?.enterDetail?.(); else window.dy?.exitDetail?.(); }
        else if (res.tapIndex === 1) window.tt ? window.tt.shareAppMessage({ title: '抖音小站试玩' }) : showToast({ title: '分享模拟：抖音小站' });
        else if (res.tapIndex === 2) window.tt ? window.tt.addShortcut({}) : showToast({ title: '已模拟添加到桌面' });
        else if (res.tapIndex === 3) triggerLifecycle('memoryWarning');
        else if (res.tapIndex === 4) mountProject(state.files);
      },
    });
  });

  // ---------- Calibrated Real-Device Safe Area & DPR ----------
  function getMenuButtonRect() {
    const w = window.innerWidth || state.device.width || 393;
    const isPc = state.device.platform === 'pc';
    const isLand = state.orientation === 'landscape';
    const statusH = isPc || isLand ? 0 : (state.device.notch === 'island' ? 59 : state.device.notch === 'notch' ? 47 : state.device.notch === 'punch' ? 36 : 20);
    const width = 87;
    const height = 32;
    const right = Math.max(width, w - 10);
    const left = Math.max(0, right - width);
    const top = isPc ? 6 : isLand ? 8 : statusH + 4;
    return { width, height, top, right, bottom: top + height, left };
  }

  function getSafeAreaMetrics() {
    const w = window.innerWidth || state.device.width || 393;
    const h = window.innerHeight || state.device.height || 852;
    const isPc = state.device.platform === 'pc';
    const isLand = state.orientation === 'landscape';
    const inFeed = state.scene === 'feed' && state.feedChrome && !isPc;
    const hasNotch = !isPc && state.device.notch !== 'none';
    const statusBarHeight = isPc || isLand ? 0 : (state.device.notch === 'island' ? 59 : state.device.notch === 'notch' ? 47 : state.device.notch === 'punch' ? 36 : 20);
    const capsule = getMenuButtonRect();
    const top = isPc ? 44 : isLand ? 0 : capsule.bottom + 4;
    const left = (isLand && hasNotch) ? 44 : 0;
    const right = inFeed ? (isLand ? 62 : 68) : (isLand && hasNotch ? 16 : 0);
    const bottom = isPc ? 0 : inFeed
      ? (isLand ? 48 : 148)
      : (isLand ? (hasNotch && state.device.platform === 'ios' ? 21 : hasNotch ? 12 : 0) : (hasNotch ? 34 : 12));
    const symMargin = Math.max(left, right);
    const symWidth = Math.max(0, w - symMargin * 2);
    return {
      width: w, height: h,
      statusBarHeight,
      capsule,
      keyboardHeight: state.keyboardHeight,
      top, right, bottom, left,
      symLeft: symMargin,
      symRight: Math.max(symMargin, w - symMargin),
      symWidth,
      safeArea: {
        left,
        right: Math.max(left, w - right),
        top,
        bottom: Math.max(top, h - bottom - state.keyboardHeight),
        width: Math.max(0, w - left - right),
        height: Math.max(0, h - top - bottom - state.keyboardHeight),
      },
    };
  }

  function applyDprOverride() {
    try {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        get: () => Number(state.device.dpr) || 1,
      });
    } catch {}
  }

  let lastViewportKey = '';

  function syncChrome(emitResize = false) {
    applyDprOverride();
    const isPc = state.device.platform === 'pc';
    const isLand = state.orientation === 'landscape';
    const inFeedVisual = state.scene === 'feed' && state.feedChrome && !isPc;
    shell.classList.toggle('dy-pc', isPc);
    shell.classList.toggle('dy-landscape', isLand);
    shell.classList.toggle('dy-feed-on', inFeedVisual);
    shell.classList.toggle('dy-safe-on', state.safeOverlay);
    vpad.classList.toggle('on', state.vpad);
    intercept.classList.toggle('active', state.controlMode === 'mobile' || state.controlMode === 'multitouch' || state.controlMode === 'hybrid');

    sceneBadge.textContent = state.scene === 'feed' ? 'FEED' : 'DETAIL';
    sceneBadge.classList.toggle('detail', state.scene === 'detail');
    detailBackBtn.classList.toggle('on', state.scene === 'detail' && !isPc && !state.openplay.feed_only);

    const showCta = inFeedVisual
      && !state.openplay.feed_only
      && !state.openplay.customDetailEntryButton
      && state.platformBtnVisible;
    platformCta.classList.toggle('on', showCta);

    const notchCls = state.device.notch === 'punch' ? 'notch-punch' : state.device.notch === 'notch' ? 'notch-notch' : state.device.notch === 'none' ? 'notch-none' : 'notch-island';
    notch.className = 'dy-notch ' + notchCls;

    const m = getSafeAreaMetrics();
    statusBar.style.height = m.statusBarHeight + 'px';
    const vars = `--dy-safe-top:${m.top}px;--dy-safe-right:${m.right}px;--dy-safe-bottom:${m.bottom}px;--dy-safe-left:${m.left}px;--dy-keyboard-height:${m.keyboardHeight}px;`;
    chromeHost.style.cssText = `position:fixed;inset:0;z-index:2147483647;pointer-events:none;overflow:hidden;${vars}`;
    baseStyle.textContent = `:root{${vars}}html,body{margin:0;width:100%;height:100%;}`;

    const capH = m.capsule.bottom + 4;
    safeTopZone.style.cssText = m.top > 0
      ? `top:0;left:${m.left}px;right:0;height:${m.top}px;`
      : `top:0;right:0;width:${Math.max(96, m.width - m.capsule.left)}px;height:${capH}px;`;
    safeTopZone.textContent = m.top > 0 ? '顶部状态栏/胶囊' : '胶囊区';
    safeLeftZone.style.cssText = m.left > 0 ? `top:0;left:0;bottom:0;width:${m.left}px;` : 'display:none;';
    safeBottomZone.style.cssText = m.bottom > 0 ? `bottom:0;left:${m.left}px;right:0;height:${m.bottom}px;` : 'display:none;';
    safeRightZone.style.cssText = m.right > 0
      ? `right:0;bottom:${m.bottom}px;width:${m.right}px;height:${Math.min(280, Math.max(120, m.height - m.top - m.bottom - 16))}px;`
      : 'display:none;';
    safeSymZone.style.cssText = (m.left !== m.right && m.symWidth > 40)
      ? `top:${m.top}px;left:${m.symLeft}px;width:${m.symWidth}px;bottom:${m.bottom}px;`
      : 'display:none;';

    if (emitResize) {
      lastViewportKey = `${window.innerWidth}x${window.innerHeight}`;
      try { window.dispatchEvent(new Event('resize')); } catch {}
      const info = { windowWidth: m.width, windowHeight: m.height - m.keyboardHeight };
      for (const fn of state.listeners.windowResize) { try { fn({ size: info }); } catch {} }
      for (const fn of state.listeners.dySafeArea) { try { fn({ ...m.safeArea }); } catch {} }
    }
  }

  window.addEventListener('resize', () => {
    const key = `${window.innerWidth}x${window.innerHeight}`;
    if (key === lastViewportKey) return;
    lastViewportKey = key;
    syncChrome(false);
    const m = getSafeAreaMetrics();
    const info = { windowWidth: m.width, windowHeight: m.height - m.keyboardHeight };
    for (const fn of state.listeners.windowResize) { try { fn({ size: info }); } catch {} }
    for (const fn of state.listeners.dySafeArea) { try { fn({ ...m.safeArea }); } catch {} }
  });

  // ---------- Native-style Toast / Modal / Sheet ----------
  let toastTimer = null;
  function showToast(opts = {}) {
    clearTimeout(toastTimer);
    shell.querySelector('.dy-toast')?.remove();
    const t = el('div', 'dy-toast', String(opts.title || ''));
    shell.append(t);
    toastTimer = setTimeout(() => t.remove(), Math.max(400, Number(opts.duration) || 1500));
  }

  function showModal(opts = {}) {
    const mask = el('div', 'dy-mask');
    const box = el('div', 'dy-modal');
    if (opts.title) box.append(el('div', 'dy-modal-hd', String(opts.title)));
    if (opts.content) box.append(el('div', 'dy-modal-bd', String(opts.content)));
    const ft = el('div', 'dy-modal-ft');
    const finish = (confirm) => {
      mask.remove();
      const res = { confirm, cancel: !confirm };
      opts.success?.(res);
      opts.complete?.(res);
    };
    if (opts.showCancel !== false) {
      const c = el('button', 'dy-modal-btn', String(opts.cancelText || '取消'));
      c.type = 'button';
      c.onclick = () => finish(false);
      ft.append(c);
    }
    const ok = el('button', 'dy-modal-btn primary', String(opts.confirmText || '确定'));
    ok.type = 'button';
    ok.onclick = () => finish(true);
    ft.append(ok);
    box.append(ft);
    mask.append(box);
    shell.append(mask);
  }

  function showActionSheet(opts = {}) {
    const mask = el('div', 'dy-mask sheet');
    const sheet = el('div', 'dy-sheet');
    const list = Array.isArray(opts.itemList) ? opts.itemList : [];
    const finish = (idx) => {
      mask.remove();
      if (idx >= 0) {
        const res = { tapIndex: idx };
        opts.success?.(res);
        opts.complete?.(res);
      } else {
        const err = { errMsg: 'showActionSheet:fail cancel' };
        opts.fail?.(err);
        opts.complete?.(err);
      }
    };
    list.forEach((lbl, i) => {
      const b = el('button', 'dy-sheet-item', String(lbl));
      b.type = 'button';
      b.onclick = () => finish(i);
      sheet.append(b);
    });
    const cancel = el('button', 'dy-sheet-item cancel', '取消');
    cancel.type = 'button';
    cancel.onclick = () => finish(-1);
    sheet.append(cancel);
    mask.onclick = (e) => { if (e.target === mask) finish(-1); };
    mask.append(sheet);
    shell.append(mask);
  }

  // ---------- Simulated Soft Keyboard ----------
  function applyKeyboardValue(val, syncInput = true) {
    if (syncInput) kbdInp.value = val;
    if (state.activeKbdTarget && 'value' in state.activeKbdTarget) {
      state.activeKbdTarget.value = val;
      try { state.activeKbdTarget.dispatchEvent(new Event('input', { bubbles: true })); } catch {}
    }
    for (const fn of state.listeners.keyboardInput) { try { fn({ value: val }); } catch {} }
  }

  function openSoftKeyboard(opts = {}) {
    state.activeKbdTarget = opts.targetEl || null;
    state.activeKbdOpts = opts;
    const initVal = state.activeKbdTarget && 'value' in state.activeKbdTarget
      ? String(state.activeKbdTarget.value || '')
      : String(opts.defaultValue || '');
    kbdInp.value = initVal;
    kbdDone.textContent = String(opts.confirmText || '完成');
    kbdDrawer.classList.add('on');
    state.keyboardHeight = 260;
    syncChrome(true);
    for (const fn of state.listeners.keyboardHeight) { try { fn({ height: state.keyboardHeight }); } catch {} }
    emitEvent('keyboard.show', { height: state.keyboardHeight });
    setTimeout(() => { try { kbdInp.focus(); } catch {} }, 20);
  }

  function closeSoftKeyboard(confirmed = false) {
    const val = kbdInp.value;
    kbdDrawer.classList.remove('on');
    if (state.keyboardHeight === 0) return;
    state.keyboardHeight = 0;
    syncChrome(true);
    for (const fn of state.listeners.keyboardHeight) { try { fn({ height: 0 }); } catch {} }
    if (confirmed) {
      for (const fn of state.listeners.keyboardConfirm) { try { fn({ value: val }); } catch {} }
    }
    for (const fn of state.listeners.keyboardComplete) { try { fn({ value: val }); } catch {} }
    if (state.activeKbdTarget) { try { state.activeKbdTarget.blur(); } catch {} }
    state.activeKbdTarget = null;
    state.activeKbdOpts = null;
    emitEvent('keyboard.hide', { confirmed });
  }

  // ---------- Simulated Local Ad Player ----------
  let adTimer = null;
  function showSimulatedAd({ kind = 'rewarded', adUnitId = 'mock-unit', onClose } = {}) {
    clearInterval(adTimer);
    const elapsedSec = (performance.now() - state.bootStartMs) / 1000;
    if (elapsedSec < 30) {
      state.coldStartAdViolation = true;
      emitEvent('ad.coldStartViolation', { elapsedSec: Number(elapsedSec.toFixed(1)), kind, adUnitId });
      emitConsole('warn', [`[合规告警] 冷启动后 ${elapsedSec.toFixed(1)}s 内弹出${kind === 'rewarded' ? '激励视频' : '插屏'}广告（真机审核要求避免前 30s 强弹）`]);
    }
    let remain = kind === 'rewarded' ? 3 : 2;
    adTitle.textContent = kind === 'rewarded' ? '激励视频广告 (本地模拟)' : '插屏广告 (本地模拟)';
    adDesc.textContent = `adUnitId: ${adUnitId} · 不连接任何外部广告服务器`;
    adBadge.textContent = `本地模拟广告 · ${remain}s`;
    adCloseBtn.disabled = kind === 'rewarded';
    adSkipBtn.hidden = kind !== 'rewarded';
    adOverlay.classList.add('on');
    adTimer = setInterval(() => {
      remain--;
      if (remain <= 0) {
        clearInterval(adTimer);
        adBadge.textContent = '模拟广告播放完成';
        adCloseBtn.disabled = false;
      } else {
        adBadge.textContent = `本地模拟广告 · ${remain}s`;
      }
    }, 1000);
    const closeWith = (ended) => {
      clearInterval(adTimer);
      adOverlay.classList.remove('on');
      onClose?.({ isEnded: ended });
      emitEvent('ad.close', { kind, isEnded: ended });
    };
    adSkipBtn.onclick = () => closeWith(false);
    adCloseBtn.onclick = () => closeWith(true);
  }

  // ---------- Unified Lifecycle Trigger ----------
  function emitDyLifecycle(type, extra = {}) {
    const payload = { type, scene: state.scene, sceneName: state.scene, visible: !state.isHidden, ...extra };
    for (const fn of state.listeners.dyLifecycle) { try { fn(payload); } catch {} }
  }

  let resumeRafCheckTimer = null;
  function triggerLifecycle(type) {
    emitEvent('lifecycle', { type });
    if (type === 'hide' || type === 'feedSwipeAway') {
      clearTimeout(resumeRafCheckTimer);
      state.didUseRafBeforeHide = (performance.now() - state.lastUserRafTs) < 2000 && state.lastUserRafTs > 0;
      state.isHidden = true;
      exitBanner.classList.toggle('on', type === 'hide');
      for (const a of state.activeAudioEls) { try { a.pause(); } catch {} }
      for (const ia of state.activeInnerAudios) { try { ia.pause(); } catch {} }
      for (const ac of state.activeAudioCtxs) { try { if (ac.state === 'running') ac.suspend(); } catch {} }
      for (const fn of state.listeners.hide) { try { fn({ mode: type }); } catch {} }
      emitDyLifecycle('hide', { mode: type });
      if (type === 'feedSwipeAway') {
        showToast({ title: '已模拟 Feed 上滑切走 (onHide)', duration: 1100 });
        setTimeout(() => triggerLifecycle('feedReturn'), 1600);
      }
    } else if (type === 'show' || type === 'feedReturn') {
      const showTs = performance.now();
      state.isHidden = false;
      exitBanner.classList.remove('on');
      if (state.userGestureUnlocked) {
        for (const ac of state.activeAudioCtxs) { try { if (ac.state === 'suspended') ac.resume(); } catch {} }
      }
      for (const fn of state.listeners.show) { try { fn({ scene: state.env.launchScene, mode: type }); } catch {} }
      emitDyLifecycle('show', { mode: type });
      if (state.didUseRafBeforeHide) {
        clearTimeout(resumeRafCheckTimer);
        resumeRafCheckTimer = setTimeout(() => {
          if (!state.isHidden && state.lastUserRafTs < showTs) {
            recordCliViolation('compat.rafStoppedAfterResume', '切回前台后 1.5s 内未重新调度 requestAnimationFrame（真机易卡死，请在 dy.onLifecycleChange show 中重启帧循环）');
          }
        }, 1500);
      }
      if (type === 'feedReturn') showToast({ title: '已回到小站 (onShow)', duration: 1000 });
    } else if (type === 'disconnected') {
      clearTimeout(resumeRafCheckTimer);
      state.isHidden = true;
      exitBanner.classList.add('on');
      for (const a of state.activeAudioEls) { try { a.pause(); } catch {} }
      for (const ia of state.activeInnerAudios) { try { ia.pause(); } catch {} }
      for (const ac of state.activeAudioCtxs) { try { if (ac.state === 'running') ac.suspend(); } catch {} }
      emitDyLifecycle('disconnected', { mode: 'disconnected' });
      showToast({ title: '已触发断开销毁 (EVENT_DISCONNECTED)', duration: 1200 });
    } else if (type === 'audioInterrupt') {
      for (const a of state.activeAudioEls) { try { a.pause(); } catch {} }
      for (const ia of state.activeInnerAudios) { try { ia.pause(); } catch {} }
      for (const ac of state.activeAudioCtxs) { try { if (ac.state === 'running') ac.suspend(); } catch {} }
      for (const fn of state.listeners.audioInterruptBegin) { try { fn(); } catch {} }
      showToast({ title: '音频中断模拟 (2s后恢复)', duration: 1100 });
      setTimeout(() => {
        for (const fn of state.listeners.audioInterruptEnd) { try { fn(); } catch {} }
      }, 2000);
    } else if (type === 'memoryWarning') {
      for (const fn of state.listeners.memoryWarning) { try { fn({ level: 15 }); } catch {} }
      emitConsole('warn', ['[系统告警] 触发 onMemoryWarning (level: 15)']);
      showToast({ title: '已触发内存告警 level=15', duration: 1200 });
    } else if (type === 'webglLost') {
      let n = 0;
      for (const gl of state.webglContexts) {
        try {
          const ext = gl.getExtension('WEBGL_lose_context');
          if (ext) {
            ext.loseContext();
            n++;
            setTimeout(() => { try { ext.restoreContext(); } catch {} }, 1500);
          }
        } catch {}
      }
      showToast({ title: n > 0 ? `已模拟 ${n} 个 WebGL 上下文丢失 (1.5s后恢复)` : '当前无活跃 WebGL 上下文', duration: 1400 });
    } else if (type === 'shake') {
      for (const fn of state.listeners.accel) { try { fn({ x: 14.2, y: -12.8, z: 9.6 }); } catch {} }
      setTimeout(() => {
        for (const fn of state.listeners.accel) { try { fn({ x: state.sensors.ax, y: state.sensors.ay, z: state.sensors.az }); } catch {} }
      }, 220);
      emitEvent('sensor.shake', {});
      showToast({ title: '摇一摇脉冲已发送', duration: 900 });
    }
  }

  // ---------- Unified Local-First Network Handler ----------
  function matchMockRule(url) {
    const rules = Array.isArray(state.env.mockRules) ? state.env.mockRules : [];
    for (const r of rules) {
      if (!r || !r.match) continue;
      if (url.includes(String(r.match))) return r;
    }
    return null;
  }

  function checkExternalPolicy(url) {
    if (state.env.network === 'none') {
      return { ok: false, reason: 'network_offline', errMsg: 'request:fail network unavailable' };
    }
    let parsed;
    try { parsed = new URL(url, 'https://local.invalid'); } catch {
      return { ok: false, reason: 'invalid_url', errMsg: 'request:fail invalid url' };
    }
    const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (state.env.strictHttps && parsed.protocol === 'http:' && !isLoopback) {
      return { ok: false, reason: 'non_https', errMsg: 'request:fail url scheme must be https' };
    }
    const list = Array.isArray(state.env.allowlist) ? state.env.allowlist.map(x => String(x || '').trim().toLowerCase()).filter(Boolean) : [];
    if (list.length > 0 && !isLoopback) {
      const host = parsed.hostname.toLowerCase();
      const allowed = list.some(pat => host === pat || host.endsWith('.' + pat));
      if (!allowed) {
        return { ok: false, reason: 'domain_not_allowed', errMsg: `request:fail url not in domain list (${host})` };
      }
    }
    return { ok: true };
  }

  function netDelayMs() {
    if (state.env.network === '3g') return 350;
    if (state.env.network === '4g') return 80;
    return 0;
  }

  async function executeLocalOrExternalRequest({ url, method = 'GET', data, headers, responseType = 'text' }) {
    const t0 = performance.now();
    const rawUrl = String(url || '');
    // 1. Local bundle file
    if (rawUrl && !/^(https?:|data:|blob:|about:)/i.test(rawUrl)) {
      const key = resolveBundleKey(rawUrl);
      if (key) {
        const bytes = fileToBytes(state.files[key], key);
        const mime = fileMime(key);
        emitNetwork({ method, url: rawUrl, status: 200, ms: Math.round(performance.now() - t0), source: 'local-bundle', size: bytes.length });
        return { ok: true, status: 200, bytes, text: new TextDecoder().decode(bytes), mime, headers: { 'content-type': mime }, source: 'local-bundle' };
      }
    }
    // 2. Local Mock Rule (zero network traffic)
    const mock = matchMockRule(rawUrl);
    if (mock) {
      const d = netDelayMs();
      if (d > 0) await sleep(d);
      const status = Number(mock.status) || 200;
      const bodyStr = typeof mock.body === 'string' ? mock.body : JSON.stringify(mock.body ?? {});
      const bytes = new TextEncoder().encode(bodyStr);
      emitNetwork({ method, url: rawUrl, status, ms: Math.round(performance.now() - t0), source: 'local-mock', size: bytes.length });
      return { ok: true, status, bytes, text: bodyStr, mime: 'application/json', headers: { 'content-type': 'application/json', ...(mock.headers || {}) }, source: 'local-mock' };
    }
    // 3. Policy checks (strict Xiaozhan SDK 3.0 forbids external runtime network)
    if (state.env.sdkMode === 'xiaozhan3') {
      recordCliViolation('h5.runtime-network', `小站 SDK 3.0 禁止运行时外部网络请求: ${rawUrl}`);
      emitNetwork({ method, url: rawUrl, status: 0, ms: Math.round(performance.now() - t0), source: 'blocked', blockedReason: 'h5.runtime-network' });
      return { ok: false, errMsg: 'request:fail h5.runtime-network forbidden in Douyin Xiaozhan SDK 3.0', reason: 'h5.runtime-network' };
    }
    const pol = checkExternalPolicy(rawUrl);
    if (!pol.ok) {
      emitNetwork({ method, url: rawUrl, status: 0, ms: Math.round(performance.now() - t0), source: 'blocked', blockedReason: pol.reason });
      emitConsole('warn', [`[网络拦截] ${pol.errMsg}: ${rawUrl}`]);
      return { ok: false, errMsg: pol.errMsg, reason: pol.reason };
    }
    const d = netDelayMs();
    if (d > 0) await sleep(d);
    if (!origFetch) return { ok: false, errMsg: 'fetch_unavailable' };
    try {
      const fetchInit = { method, headers: headers || undefined };
      if (data !== undefined && method !== 'GET' && method !== 'HEAD') {
        fetchInit.body = (typeof data === 'string' || data instanceof ArrayBuffer || data instanceof Uint8Array || data instanceof FormData)
          ? data : JSON.stringify(data);
      }
      const res = await origFetch(rawUrl, fetchInit);
      const ab = await res.arrayBuffer();
      const bytes = new Uint8Array(ab);
      const hdrs = {};
      res.headers.forEach((v, k) => { hdrs[k] = v; });
      emitNetwork({ method, url: rawUrl, status: res.status, ms: Math.round(performance.now() - t0), source: 'network', size: bytes.length });
      return { ok: true, status: res.status, bytes, text: responseType === 'arraybuffer' ? '' : new TextDecoder().decode(bytes), mime: res.headers.get('content-type') || 'application/octet-stream', headers: hdrs, source: 'network' };
    } catch (err) {
      emitNetwork({ method, url: rawUrl, status: 0, ms: Math.round(performance.now() - t0), source: 'error', blockedReason: err?.message || 'network_error' });
      return { ok: false, errMsg: err?.message || 'request:fail' };
    }
  }

  // ---------- Storage Proxy (Opaque-Origin Safe, Browser-Local Persisted) ----------
  function makeStorageProxy(backingMap, kind) {
    const emit = () => { if (kind === 'local') emitStorage(); };
    const api = {
      get length() { return backingMap.size; },
      key(i) { return [...backingMap.keys()][Number(i)] ?? null; },
      getItem(k) { return backingMap.has(String(k)) ? backingMap.get(String(k)) : null; },
      setItem(k, v) { backingMap.set(String(k), String(v)); emit(); },
      removeItem(k) { backingMap.delete(String(k)); emit(); },
      clear() { backingMap.clear(); emit(); },
    };
    return new Proxy(api, {
      get(target, prop) {
        if (prop in target) return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
        if (typeof prop === 'string') return backingMap.has(prop) ? backingMap.get(prop) : undefined;
      },
      set(target, prop, value) {
        if (typeof prop === 'string' && !(prop in target)) {
          backingMap.set(prop, String(value));
          emit();
          return true;
        }
        return false;
      },
      deleteProperty(target, prop) {
        if (typeof prop === 'string') { backingMap.delete(prop); emit(); return true; }
        return false;
      },
      ownKeys() { return [...backingMap.keys()]; },
      getOwnPropertyDescriptor(target, prop) {
        if (backingMap.has(String(prop))) {
          return { enumerable: true, configurable: true, writable: true, value: backingMap.get(String(prop)) };
        }
      },
    });
  }

  // ---------- Asset, XHR, Audio, Worker, WebGL & rAF Interceptors ----------
  function installAssetInterceptors() {
    if (globalThis.__dyInterceptorsReady) return;
    globalThis.__dyInterceptorsReady = true;

    // 1. Safe localStorage / sessionStorage proxies (avoids SecurityError in opaque iframe)
    try {
      Object.defineProperty(window, 'localStorage', { configurable: true, value: makeStorageProxy(state.lsStore, 'local') });
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: makeStorageProxy(state.ssStore, 'session') });
    } catch {}

    // 2. Managed document.readyState for DOMContentLoaded/load lifecycle
    if (origDocReadyStateDesc) {
      try {
        Object.defineProperty(document, 'readyState', { configurable: true, get: () => simReadyState });
      } catch {}
    }

    // 3. fetch interceptor (local bundle + mock + strict HTTPS + allowlist + waterfall)
    if (origFetch) {
      window.fetch = async (input, init = {}) => {
        const rawUrl = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
        const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        if (rawUrl && !/^(data:|blob:|about:)/i.test(rawUrl)) {
          const isLocal = !/^(https?:)/i.test(rawUrl);
          if (isLocal && rawUrl.startsWith('/')) checkAbsoluteLocalPath(rawUrl, 'fetch');
          const res = await executeLocalOrExternalRequest({ url: rawUrl, method, data: init.body, headers: init.headers });
          if (res.ok) {
            return new Response(res.bytes, { status: res.status, headers: res.headers });
          }
          if (isLocal) return origFetch(input, init);
          throw new TypeError(res.errMsg || 'Failed to fetch');
        }
        return origFetch(input, init);
      };
    }

    // 4. XMLHttpRequest interceptor (PixiJS / Cocos / Three.js legacy loaders)
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__dyMethod = String(method || 'GET').toUpperCase();
      this.__dyUrl = String(url || '');
      return origXhrOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
      this.__dyHeaders = this.__dyHeaders || {};
      this.__dyHeaders[k] = v;
      return origXhrSetHeader.call(this, k, v);
    };
    XMLHttpRequest.prototype.send = function (body) {
      const url = this.__dyUrl || '';
      const isLocal = url && !/^(https?:|data:|blob:|about:)/i.test(url);
      const mock = matchMockRule(url);
      if (isLocal || mock || state.env.network === 'none') {
        const xhr = this;
        if (isLocal && url.startsWith('/')) checkAbsoluteLocalPath(url, 'XMLHttpRequest');
        executeLocalOrExternalRequest({ url, method: xhr.__dyMethod || 'GET', data: body, headers: xhr.__dyHeaders, responseType: xhr.responseType }).then((res) => {
          const define = (k, v) => { try { Object.defineProperty(xhr, k, { configurable: true, get: () => v }); } catch {} };
          if (!res.ok) {
            define('readyState', 4);
            define('status', 0);
            xhr.dispatchEvent(new ProgressEvent('error'));
            xhr.dispatchEvent(new ProgressEvent('loadend'));
            return;
          }
          define('readyState', 4);
          define('status', res.status);
          define('responseText', res.text);
          if (xhr.responseType === 'arraybuffer') define('response', res.bytes.buffer);
          else if (xhr.responseType === 'blob') define('response', new Blob([res.bytes], { type: res.mime }));
          else if (xhr.responseType === 'json') { try { define('response', JSON.parse(res.text)); } catch { define('response', null); } }
          else define('response', res.text);
          xhr.dispatchEvent(new Event('readystatechange'));
          xhr.dispatchEvent(new ProgressEvent('load'));
          xhr.dispatchEvent(new ProgressEvent('loadend'));
        });
        return;
      }
      return origXhrSend.call(this, body);
    };

    // 5. Image src interceptor
    const imgDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (imgDesc && imgDesc.set && imgDesc.get) {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: imgDesc.enumerable,
        get() { return imgDesc.get.call(this); },
        set(val) {
          const s = String(val ?? '');
          if (s && !/^(https?:|data:|blob:|about:)/i.test(s)) {
            if (s.startsWith('/')) checkAbsoluteLocalPath(s, 'img.src');
            const resolved = resolveAssetUrl(s);
            if (resolved) { imgDesc.set.call(this, resolved); return; }
          }
          imgDesc.set.call(this, val);
        },
      });
    }

    // 6. HTMLMediaElement (Audio/Video) src & Autoplay guard
    const mediaDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
    if (mediaDesc && mediaDesc.set && mediaDesc.get) {
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        configurable: true,
        enumerable: mediaDesc.enumerable,
        get() { return mediaDesc.get.call(this); },
        set(val) {
          const s = String(val ?? '');
          if (s && !/^(https?:|data:|blob:|about:)/i.test(s)) {
            if (s.startsWith('/')) checkAbsoluteLocalPath(s, 'media.src');
            const resolved = resolveAssetUrl(s);
            if (resolved) { mediaDesc.set.call(this, resolved); return; }
          }
          mediaDesc.set.call(this, val);
        },
      });
    }
    const origMediaPlay = HTMLMediaElement.prototype.play;
    if (typeof origMediaPlay === 'function') {
      HTMLMediaElement.prototype.play = function () {
        state.activeAudioEls.add(this);
        if (state.env.autoplayGuard && !state.userGestureUnlocked) {
          emitEvent('audio.autoplayBlocked', { src: this.src || '' });
          emitConsole('warn', ['[音频策略] 移动端首触前禁止自动播放 (autoplayGuard)，请等待用户点击/触摸后调用 play()']);
          return Promise.reject(new DOMException('Autoplay blocked before first user gesture', 'NotAllowedError'));
        }
        return origMediaPlay.call(this);
      };
    }
    if (typeof origAudioCtor === 'function') {
      window.Audio = function (src) {
        const a = new origAudioCtor();
        if (src) a.src = src;
        return a;
      };
      window.Audio.prototype = origAudioCtor.prototype;
    }
    if (origAudioCtxCtor) {
      const WrappedAudioCtx = function (...args) {
        const ctx = new origAudioCtxCtor(...args);
        state.activeAudioCtxs.add(ctx);
        if (state.env.autoplayGuard && !state.userGestureUnlocked) {
          try { ctx.suspend(); } catch {}
          emitEvent('audio.contextSuspended', {});
        }
        const origResume = ctx.resume?.bind(ctx);
        if (origResume) {
          ctx.resume = () => {
            if (state.env.autoplayGuard && !state.userGestureUnlocked) {
              emitConsole('warn', ['[音频策略] AudioContext.resume() 在首触前被挂起']);
              return Promise.resolve();
            }
            return origResume();
          };
        }
        return ctx;
      };
      WrappedAudioCtx.prototype = origAudioCtxCtor.prototype;
      window.AudioContext = WrappedAudioCtx;
      if (window.webkitAudioContext) window.webkitAudioContext = WrappedAudioCtx;
    }

    // 7. Web Worker local script resolver
    if (origWorkerCtor) {
      window.Worker = function (scriptUrl, options) {
        let target = scriptUrl;
        if (typeof scriptUrl === 'string' && !/^(https?:|data:|blob:)/i.test(scriptUrl)) {
          const resolved = resolveAssetUrl(scriptUrl);
          if (resolved) target = resolved;
        }
        return new origWorkerCtor(target, options);
      };
      window.Worker.prototype = origWorkerCtor.prototype;
    }

    // 8. Safe pointer capture for synthetic pointers
    const origSetCapture = Element.prototype.setPointerCapture;
    if (typeof origSetCapture === 'function') {
      Element.prototype.setPointerCapture = function (pointerId) {
        try { return origSetCapture.call(this, pointerId); }
        catch (err) { emitEvent('synthetic.pointerCapture', { pointerId, name: err?.name || 'Error' }); }
      };
    }
    const origRelCapture = Element.prototype.releasePointerCapture;
    if (typeof origRelCapture === 'function') {
      Element.prototype.releasePointerCapture = function (pointerId) {
        try { return origRelCapture.call(this, pointerId); } catch {}
      };
    }

    // 9. WebGL context tracking & strictWebgl fidelity toggle
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    if (typeof origGetContext === 'function') {
      HTMLCanvasElement.prototype.getContext = function (type, attrs) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
          const finalAttrs = state.env.strictWebgl
            ? attrs
            : ((attrs && typeof attrs === 'object') ? { ...attrs, preserveDrawingBuffer: true } : { preserveDrawingBuffer: true });
          const gl = origGetContext.call(this, type, finalAttrs);
          if (gl) state.webglContexts.add(gl);
          return gl;
        }
        const ctx = origGetContext.call(this, type, attrs);
        if (type === '2d' && ctx && !ctx.__dyCompatWrapped) {
          ctx.__dyCompatWrapped = true;
          const warnCanvasApi = (api, detail) => {
            if (state.warnedAndroidCanvasApis.has(api)) return;
            state.warnedAndroidCanvasApis.add(api);
            recordCliViolation('h5.android-canvas-compat', detail);
            emitEvent('compat.androidCanvasApi', { api });
          };
          for (const method of ['reset', 'isContextLost']) {
            if (typeof ctx[method] === 'function') {
              const origFn = ctx[method].bind(ctx);
              ctx[method] = (...args) => {
                warnCanvasApi(`ctx.${method}`, `安卓小站容器可能静默失效或不支持 ctx.${method}()`);
                return origFn(...args);
              };
            }
          }
          const proto = typeof CanvasRenderingContext2D === 'function' ? CanvasRenderingContext2D.prototype : null;
          if (proto) {
            for (const [prop, emptyVal] of [['filter', 'none'], ['letterSpacing', '0px']]) {
              const desc = Object.getOwnPropertyDescriptor(proto, prop);
              if (!desc || !desc.set || !desc.get) continue;
              try {
                Object.defineProperty(ctx, prop, {
                  configurable: true,
                  get() { return desc.get.call(this); },
                  set(val) {
                    const s = String(val ?? '').trim();
                    if (s && s !== emptyVal) {
                      warnCanvasApi(`ctx.${prop}`, `安卓小站容器可能忽略 ctx.${prop}="${s}"，建议改用兼容绘制方案`);
                    }
                    return desc.set.call(this, val);
                  },
                });
              } catch {}
            }
          }
        }
        return ctx;
      };
    }

    // 10. Performance profile pacing + dy.setPreferredFramesPerSecond + resume rAF tracking
    let rafTimerSeq = 0;
    const rafTimers = new Map();
    let perfFrameCount = 0;
    let lastPacedTs = 0;
    window.requestAnimationFrame = function (cb) {
      state.lastUserRafTs = performance.now();
      const profile = state.env.perfProfile;
      const prefFps = state.preferredFps > 0 ? state.preferredFps : 0;
      if ((!profile || profile === 'native') && !prefFps) return origRaf(cb);
      let interval = profile === '60fps' ? 16.67 : (profile === '30fps-lowend' || profile === 'janky-thermal') ? 33.33 : (1000 / prefFps);
      if (profile === 'janky-thermal') {
        perfFrameCount++;
        if (perfFrameCount % 25 === 0) interval = 95;
      }
      const now = performance.now();
      const wait = Math.max(0, lastPacedTs + interval - now);
      const id = ++rafTimerSeq;
      const tid = setTimeout(() => {
        rafTimers.delete(id);
        lastPacedTs = performance.now();
        origRaf(cb);
      }, wait);
      rafTimers.set(id, tid);
      return id;
    };
    window.cancelAnimationFrame = function (id) {
      if (rafTimers.has(id)) {
        clearTimeout(rafTimers.get(id));
        rafTimers.delete(id);
        return;
      }
      return origCaf(id);
    };

    // 10b. WebSocket guard for strict Xiaozhan SDK 3.0 (h5.socket)
    if (typeof window.WebSocket === 'function') {
      const OrigWs = window.WebSocket;
      const WrappedWs = function (url, protocols) {
        const u = String(url || '');
        if (state.env.sdkMode === 'xiaozhan3') {
          recordCliViolation('h5.socket', `小站 SDK 3.0 禁止 WebSocket 连接: ${u}`);
          emitNetwork({ method: 'WS', url: u, status: 0, ms: 0, source: 'blocked', blockedReason: 'h5.socket' });
          throw new Error('WebSocket blocked: h5.socket forbidden in Douyin Xiaozhan SDK 3.0');
        }
        emitNetwork({ method: 'WS', url: u, status: 101, ms: 0, source: 'network', size: 0 });
        return protocols !== undefined ? new OrigWs(url, protocols) : new OrigWs(url);
      };
      WrappedWs.prototype = OrigWs.prototype;
      WrappedWs.CONNECTING = OrigWs.CONNECTING;
      WrappedWs.OPEN = OrigWs.OPEN;
      WrappedWs.CLOSING = OrigWs.CLOSING;
      WrappedWs.CLOSED = OrigWs.CLOSED;
      window.WebSocket = WrappedWs;
    }

    // 11. Non-fatal DOM warning when running pure game.js mode
    const warnDom = (api) => {
      if (isGameJsMode && !warnedDomInGameJs) {
        warnedDomInGameJs = true;
        emitEvent('compat.domInGameJs', { api });
        emitConsole('warn', [`[真机兼容] game.js 原生小游戏模式下调用了 ${api}，抖音真机小游戏运行时无 DOM/BOM，请改用 tt.* API`]);
      }
    };
    document.getElementById = (id) => { warnDom('document.getElementById'); return origDocGetById(id); };
    document.querySelector = (sel) => { warnDom('document.querySelector'); return origDocQuery(sel); };
  }

  function rewriteCssUrls(cssText, baseFile = '') {
    let out = String(cssText || '').replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, q, ref) => {
      if (!ref || /^(https?:|data:|blob:|#)/i.test(ref)) return full;
      if (ref.startsWith('/')) checkAbsoluteLocalPath(ref, baseFile || 'style.css');
      const resolved = resolveAssetUrl(ref, baseFile);
      return resolved ? `url("${resolved}")` : full;
    });
    // Rewrite standard CSS env(safe-area-inset-*) to simulated safe-area vars
    out = out.replace(/env\(\s*safe-area-inset-(top|right|bottom|left)(\s*,[^)]*)?\)/gi, (full, side, fb) => {
      return `var(--dy-safe-${side.toLowerCase()}${fb || ', 0px'})`;
    });
    return out;
  }

  // ---------- Multi-Touch Synthesis, Click Synthesis, Feed Gesture Guard & HUD ----------
  const activeTouches = new Map(); // id -> { id, clientX, clientY, startX, startY, startTs, target, pinned, startPrevented, movePrevented }
  const hwTouchPointers = new Map(); // pointerId -> touchId
  let primaryCanvas = null;

  function findPrimaryCanvas() {
    if (primaryCanvas && primaryCanvas.isConnected) return primaryCanvas;
    let best = null;
    let bestArea = 0;
    for (const c of viewport.querySelectorAll('canvas')) {
      const r = c.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) { best = c; bestArea = area; }
    }
    return best;
  }

  function resolveCoord(x, y, norm = true) {
    const w = Math.max(1, window.innerWidth || state.device.width || 393);
    const h = Math.max(1, window.innerHeight || state.device.height || 852);
    const vx = norm ? Math.max(0, Math.min(1, Number(x) || 0)) * w : (Number(x) || 0);
    const vy = norm ? Math.max(0, Math.min(1, Number(y) || 0)) * h : (Number(y) || 0);
    const prevHostPe = chromeHost.style.pointerEvents;
    const prevIntPe = intercept.style.pointerEvents;
    chromeHost.style.pointerEvents = 'none';
    intercept.style.pointerEvents = 'none';
    const hit = document.elementFromPoint(vx, vy);
    chromeHost.style.pointerEvents = prevHostPe;
    intercept.style.pointerEvents = prevIntPe;
    const target = (hit && hit !== chromeHost && hit !== document.documentElement) ? hit : (findPrimaryCanvas() || viewport);
    return { clientX: vx, clientY: vy, vx, vy, target };
  }

  function makeTouchObj(t) {
    const info = {
      identifier: t.id,
      target: t.target,
      clientX: t.clientX,
      clientY: t.clientY,
      pageX: t.clientX,
      pageY: t.clientY,
      screenX: t.clientX,
      screenY: t.clientY,
      radiusX: 14,
      radiusY: 14,
      rotationAngle: 0,
      force: 0.8,
    };
    try { if (typeof Touch === 'function') return new Touch(info); } catch {}
    return info;
  }

  function spawnRipple(clientX, clientY) {
    const r = el('div', 'dy-ripple');
    r.style.left = clientX + 'px';
    r.style.top = clientY + 'px';
    hudLayer.append(r);
    setTimeout(() => r.remove(), 420);
  }

  let gestureWarnTimer = null;
  function flashGestureWarn(msg) {
    clearTimeout(gestureWarnTimer);
    gestureWarn.textContent = msg;
    gestureWarn.hidden = false;
    gestureWarnTimer = setTimeout(() => { gestureWarn.hidden = true; }, 1900);
  }

  function renderTouchHud() {
    for (const d of hudLayer.querySelectorAll('.dy-finger-dot')) d.remove();
    hudSvg.textContent = '';
    const list = [...activeTouches.values()];
    if (list.length >= 2) {
      for (let i = 0; i < list.length - 1; i++) {
        const a = list[i], b = list[i + 1];
        svgEl('line', {
          x1: a.clientX, y1: a.clientY, x2: b.clientX, y2: b.clientY,
          stroke: 'rgba(37,244,238,0.65)', 'stroke-width': 1.5, 'stroke-dasharray': '4 4',
        }, hudSvg);
        const dist = Math.round(Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY));
        const tx = svgEl('text', {
          x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 - 6,
          fill: '#25f4ee', 'font-size': 10, 'text-anchor': 'middle',
          'font-family': 'ui-monospace,monospace',
        }, hudSvg);
        tx.textContent = `${dist}px`;
      }
    }
    for (const t of list) {
      const dot = el('div', 'dy-finger-dot' + (t.pinned ? ' pinned' : ''), t.pinned ? `P${t.id}` : `#${t.id}`);
      dot.style.left = t.clientX + 'px';
      dot.style.top = t.clientY + 'px';
      hudLayer.append(dot);
    }
  }

  let keyToastTimer = null;
  function flashKeyToast(label) {
    clearTimeout(keyToastTimer);
    keyToast.textContent = label;
    keyToast.hidden = false;
    keyToastTimer = setTimeout(() => { keyToast.hidden = true; }, 750);
  }

  function dispatchTouchPhase(phase, changedList) {
    if (!changedList.length) return { prevented: false };
    state.lastInputTs = performance.now();
    const allList = [...activeTouches.values()];
    if (allList.length > state.maxMultiTouch) state.maxMultiTouch = allList.length;

    const changedObjs = changedList.map(makeTouchObj);
    const allObjs = (phase === 'end' || phase === 'cancel')
      ? allList.filter(t => !changedList.some(c => c.id === t.id)).map(makeTouchObj)
      : allList.map(makeTouchObj);
    const primaryTarget = changedList[0].target || findPrimaryCanvas() || viewport;
    const evName = 'touch' + phase;
    let prevented = false;

    try {
      const te = new TouchEvent(evName, {
        bubbles: true,
        cancelable: true,
        touches: allObjs,
        targetTouches: allObjs.filter(t => t.target === primaryTarget),
        changedTouches: changedObjs,
      });
      prevented = !primaryTarget.dispatchEvent(te);
    } catch {
      const fallbackEv = new CustomEvent(evName, { bubbles: true, cancelable: true });
      Object.defineProperty(fallbackEv, 'touches', { value: allObjs });
      Object.defineProperty(fallbackEv, 'targetTouches', { value: allObjs });
      Object.defineProperty(fallbackEv, 'changedTouches', { value: changedObjs });
      prevented = !primaryTarget.dispatchEvent(fallbackEv);
    }

    const pType = phase === 'start' ? 'pointerdown' : phase === 'move' ? 'pointermove' : phase === 'end' ? 'pointerup' : 'pointercancel';
    for (const c of changedList) {
      try {
        const pe = new PointerEvent(pType, {
          bubbles: true,
          cancelable: true,
          pointerId: c.id + 10,
          pointerType: 'touch',
          isPrimary: c.id === 0,
          clientX: c.clientX,
          clientY: c.clientY,
          buttons: (phase === 'end' || phase === 'cancel') ? 0 : 1,
        });
        if (!c.target.dispatchEvent(pe)) prevented = true;
      } catch {}
    }

    const toTtPoint = (t) => ({
      identifier: t.id,
      clientX: t.clientX,
      clientY: t.clientY,
      pageX: t.clientX,
      pageY: t.clientY,
      force: 0.8,
    });
    const ttPayload = {
      touches: (phase === 'end' || phase === 'cancel' ? allList.filter(t => !changedList.some(c => c.id === t.id)) : allList).map(toTtPoint),
      changedTouches: changedList.map(toTtPoint),
      timeStamp: Date.now(),
    };
    const set = phase === 'start' ? state.listeners.touchStart : phase === 'move' ? state.listeners.touchMove : phase === 'end' ? state.listeners.touchEnd : state.listeners.touchCancel;
    if (set) {
      for (const fn of set) { try { fn(ttPayload); } catch {} }
    }
    if (phase === 'start') {
      for (const c of changedList) spawnRipple(c.clientX, c.clientY);
    }
    renderTouchHud();
    return { prevented };
  }

  function synthesizeClickIfTap(t, endPrevented) {
    if (endPrevented || t.startPrevented) return;
    const dist = Math.hypot(t.clientX - t.startX, t.clientY - t.startY);
    const dur = performance.now() - t.startTs;
    if (dist >= 12 || dur >= 600) return;
    const target = t.target;
    if (!target || !target.dispatchEvent) return;
    const tag = (target.tagName || '').toUpperCase();
    const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    if (isEditable) {
      try { target.focus(); } catch {}
      if ((tag === 'INPUT' || tag === 'TEXTAREA') && state.device.platform !== 'pc' && state.controlMode !== 'pc') {
        openSoftKeyboard({ targetEl: target });
      }
    }
    const opts = { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY, button: 0, buttons: 0 };
    try {
      target.dispatchEvent(new MouseEvent('mousedown', { ...opts, buttons: 1 }));
      target.dispatchEvent(new MouseEvent('mouseup', opts));
      target.dispatchEvent(new MouseEvent('click', opts));
    } catch {}
  }

  function checkFeedGestureConflict(t) {
    if (state.scene !== 'feed' || !state.feedChrome || !state.env.feedGestureGuard || state.device.platform === 'pc') return;
    if (t.movePrevented) return;
    const dx = t.clientX - t.startX;
    const dy = t.clientY - t.startY;
    const isVertSwipe = Math.abs(dy) > 64 && Math.abs(dy) > 1.5 * Math.abs(dx);
    const isEdgeBack = t.startX < 28 && dx > 52;
    if (isVertSwipe || isEdgeBack) {
      state.gestureConflicts++;
      const kind = isEdgeBack ? '左侧边缘右滑返回' : '竖向滑动切视频';
      const msg = `⚠ Feed 手势冲突风险：${kind}（未在 touchmove 调用 e.preventDefault()）`;
      flashGestureWarn(msg);
      emitEvent('gesture.feedConflict', { kind, dx: Math.round(dx), dy: Math.round(dy) });
      emitConsole('warn', [msg]);
    }
  }

  function touchDown(id, x, y, norm = true, pinned = false) {
    unlockUserGesture();
    const r = resolveCoord(x, y, norm);
    const t = {
      id,
      clientX: r.clientX, clientY: r.clientY,
      startX: r.clientX, startY: r.clientY,
      startTs: performance.now(),
      target: r.target,
      pinned,
      startPrevented: false,
      movePrevented: false,
    };
    activeTouches.set(id, t);
    const res = dispatchTouchPhase('start', [t]);
    t.startPrevented = res.prevented;
    if (state.recording) {
      const w = Math.max(1, window.innerWidth || state.device.width || 393);
      const h = Math.max(1, window.innerHeight || state.device.height || 852);
      send('recorded', { action: 'multiTouch', touches: [{ id, action: 'down', x: Number((r.clientX / w).toFixed(3)), y: Number((r.clientY / h).toFixed(3)), norm: true }] });
    }
    return t;
  }

  function touchMove(id, x, y, norm = true) {
    const existing = activeTouches.get(id);
    if (!existing) return null;
    const r = resolveCoord(x, y, norm);
    existing.clientX = r.clientX;
    existing.clientY = r.clientY;
    const res = dispatchTouchPhase('move', [existing]);
    if (res.prevented) existing.movePrevented = true;
    return existing;
  }

  function touchUp(id) {
    const existing = activeTouches.get(id);
    if (!existing) return null;
    const wasSingle = activeTouches.size === 1;
    const res = dispatchTouchPhase('end', [existing]);
    activeTouches.delete(id);
    renderTouchHud();
    if (wasSingle) {
      checkFeedGestureConflict(existing);
      synthesizeClickIfTap(existing, res.prevented);
    }
    return existing;
  }

  function clearAllTouches() {
    if (!activeTouches.size) return;
    const all = [...activeTouches.values()];
    dispatchTouchPhase('cancel', all);
    activeTouches.clear();
    hwTouchPointers.clear();
    renderTouchHud();
  }

  function dispatchKey(type, codeOrKey) {
    unlockUserGesture();
    state.lastInputTs = performance.now();
    const map = {
      ' ': { key: ' ', code: 'Space', keyCode: 32 },
      Space: { key: ' ', code: 'Space', keyCode: 32 },
      ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
      ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
      ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
      ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
      Enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
    };
    const info = map[codeOrKey] || {
      key: codeOrKey,
      code: codeOrKey.length === 1 && /[a-z]/i.test(codeOrKey) ? 'Key' + codeOrKey.toUpperCase() : codeOrKey,
      keyCode: codeOrKey.length === 1 ? codeOrKey.toUpperCase().charCodeAt(0) : 0,
    };
    const ev = new KeyboardEvent(type, { bubbles: true, cancelable: true, key: info.key, code: info.code, keyCode: info.keyCode, which: info.keyCode });
    document.dispatchEvent(ev);
    window.dispatchEvent(ev);
    const ls = type === 'keydown' ? state.listeners.keyDown : state.listeners.keyUp;
    for (const fn of ls) { try { fn({ key: info.key, code: info.code, timeStamp: Date.now() }); } catch {} }
    if (type === 'keydown') flashKeyToast(`KEY ${info.code}`);
  }

  function dispatchMouse(action, x, y, norm = true, deltaY = 0) {
    unlockUserGesture();
    state.lastInputTs = performance.now();
    const r = resolveCoord(x, y, norm);
    const opts = { bubbles: true, cancelable: true, clientX: r.clientX, clientY: r.clientY, button: 0, buttons: action === 'down' ? 1 : 0 };
    if (action === 'click') {
      r.target.dispatchEvent(new MouseEvent('mousedown', { ...opts, buttons: 1 }));
      r.target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
      r.target.dispatchEvent(new MouseEvent('click', opts));
      spawnRipple(r.clientX, r.clientY);
    } else if (action === 'wheel') {
      r.target.dispatchEvent(new WheelEvent('wheel', { ...opts, deltaY: Number(deltaY) || 120 }));
    } else {
      const m = action === 'down' ? 'mousedown' : action === 'move' ? 'mousemove' : 'mouseup';
      r.target.dispatchEvent(new MouseEvent(m, opts));
    }
  }

  // ---------- Desktop-to-Mobile Multi-Touch + True Hardware Touch Passthrough ----------
  let mouseDragging = false;
  let shiftMirrored = false;
  let pinSeq = 2;

  intercept.addEventListener('pointerdown', (e) => {
    if (state.controlMode === 'pc') return;
    unlockUserGesture();
    e.preventDefault();
    const w = Math.max(1, window.innerWidth || state.device.width || 393);
    const h = Math.max(1, window.innerHeight || state.device.height || 852);
    const nx = e.clientX / w;
    const ny = e.clientY / h;

    // Hardware multi-touch passthrough
    if (e.pointerType === 'touch') {
      let tid = 0;
      while (activeTouches.has(tid) && tid < 10) tid++;
      hwTouchPointers.set(e.pointerId, tid);
      intercept.setPointerCapture?.(e.pointerId);
      touchDown(tid, nx, ny, true, false);
      return;
    }

    if (state.controlMode !== 'mobile' && (e.altKey || state.pinMode)) {
      for (const [id, t] of activeTouches.entries()) {
        if (t.pinned && Math.hypot(t.clientX - e.clientX, t.clientY - e.clientY) < 28) {
          touchUp(id);
          return;
        }
      }
      const pid = pinSeq++;
      if (pinSeq > 7) pinSeq = 2;
      touchDown(pid, nx, ny, true, true);
      return;
    }
    mouseDragging = true;
    intercept.setPointerCapture?.(e.pointerId);
    touchDown(0, nx, ny, true, false);
    if (state.controlMode !== 'mobile' && (e.shiftKey || state.pinchLock)) {
      shiftMirrored = true;
      touchDown(1, 1 - nx, 1 - ny, true, false);
    }
  });

  intercept.addEventListener('pointermove', (e) => {
    const w = Math.max(1, window.innerWidth || state.device.width || 393);
    const h = Math.max(1, window.innerHeight || state.device.height || 852);
    if (e.pointerType === 'touch' && hwTouchPointers.has(e.pointerId)) {
      e.preventDefault();
      touchMove(hwTouchPointers.get(e.pointerId), e.clientX / w, e.clientY / h, true);
      return;
    }
    if (!mouseDragging) return;
    e.preventDefault();
    const nx = e.clientX / w;
    const ny = e.clientY / h;
    touchMove(0, nx, ny, true);
    if (shiftMirrored && activeTouches.has(1)) {
      touchMove(1, 1 - nx, 1 - ny, true);
    }
  });

  const endInterceptPointer = (e) => {
    if (e.pointerType === 'touch' && hwTouchPointers.has(e.pointerId)) {
      const tid = hwTouchPointers.get(e.pointerId);
      hwTouchPointers.delete(e.pointerId);
      touchUp(tid);
      return;
    }
    if (!mouseDragging) return;
    mouseDragging = false;
    touchUp(0);
    if (shiftMirrored) {
      shiftMirrored = false;
      touchUp(1);
    }
  };
  intercept.addEventListener('pointerup', endInterceptPointer);
  intercept.addEventListener('pointercancel', endInterceptPointer);

  // ---------- Virtual Twin-Stick & Keyboard Bridge ----------
  const heldVKeys = new Set();
  function syncVpadStickFromKeys() {
    if (!state.vpad) return;
    let dx = 0, dy = 0;
    if (heldVKeys.has('KeyA')) dx -= 1;
    if (heldVKeys.has('KeyD')) dx += 1;
    if (heldVKeys.has('KeyW')) dy -= 1;
    if (heldVKeys.has('KeyS')) dy += 1;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      dx /= len; dy /= len;
      vKnob.style.transform = `translate(${Math.round(dx * 28)}px, ${Math.round(dy * 28)}px)`;
      const nx = 0.22 + dx * 0.12;
      const ny = 0.78 + dy * 0.08;
      if (!activeTouches.has(8)) touchDown(8, nx, ny, true, false);
      else touchMove(8, nx, ny, true);
    } else {
      vKnob.style.transform = 'translate(0px, 0px)';
      if (activeTouches.has(8)) touchUp(8);
    }
  }

  let stickDrag = false;
  vStick.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    unlockUserGesture();
    stickDrag = true;
    vStick.setPointerCapture?.(e.pointerId);
    const r = vStick.getBoundingClientRect();
    const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 36));
    const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 36));
    vKnob.style.transform = `translate(${Math.round(dx * 28)}px, ${Math.round(dy * 28)}px)`;
    touchDown(8, 0.22 + dx * 0.12, 0.78 + dy * 0.08, true, false);
  });
  vStick.addEventListener('pointermove', (e) => {
    if (!stickDrag) return;
    e.preventDefault(); e.stopPropagation();
    const r = vStick.getBoundingClientRect();
    const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 36));
    const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 36));
    vKnob.style.transform = `translate(${Math.round(dx * 28)}px, ${Math.round(dy * 28)}px)`;
    touchMove(8, 0.22 + dx * 0.12, 0.78 + dy * 0.08, true);
  });
  const endStick = () => {
    if (!stickDrag) return;
    stickDrag = false;
    vKnob.style.transform = 'translate(0px, 0px)';
    touchUp(8);
  };
  vStick.addEventListener('pointerup', endStick);
  vStick.addEventListener('pointercancel', endStick);

  for (const vb of [vBtnA, vBtnB, vBtnX, vBtnY]) {
    vb.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      unlockUserGesture();
      vb.classList.add('active');
      touchDown(Number(vb.dataset.tid), Number(vb.dataset.nx), Number(vb.dataset.ny), true, false);
    });
    const upFn = (e) => {
      e.stopPropagation();
      vb.classList.remove('active');
      touchUp(Number(vb.dataset.tid));
    };
    vb.addEventListener('pointerup', upFn);
    vb.addEventListener('pointercancel', upFn);
  }

  window.addEventListener('keydown', (e) => {
    if (e.isTrusted) {
      unlockUserGesture();
      state.lastInputTs = performance.now();
      for (const fn of state.listeners.keyDown) { try { fn({ key: e.key, code: e.code, timeStamp: Date.now() }); } catch {} }
    }
    if (!state.vpad) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) { heldVKeys.add(e.code); syncVpadStickFromKeys(); }
    else if (e.code === 'KeyJ') { vBtnA.classList.add('active'); if (!activeTouches.has(4)) touchDown(4, 0.78, 0.80, true, false); }
    else if (e.code === 'KeyK') { vBtnB.classList.add('active'); if (!activeTouches.has(5)) touchDown(5, 0.64, 0.78, true, false); }
    else if (e.code === 'KeyL') { vBtnX.classList.add('active'); if (!activeTouches.has(6)) touchDown(6, 0.78, 0.64, true, false); }
    else if (e.code === 'Space') { vBtnY.classList.add('active'); if (!activeTouches.has(7)) touchDown(7, 0.64, 0.64, true, false); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.isTrusted) {
      for (const fn of state.listeners.keyUp) { try { fn({ key: e.key, code: e.code, timeStamp: Date.now() }); } catch {} }
    }
    if (!state.vpad) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) { heldVKeys.delete(e.code); syncVpadStickFromKeys(); }
    else if (e.code === 'KeyJ') { vBtnA.classList.remove('active'); touchUp(4); }
    else if (e.code === 'KeyK') { vBtnB.classList.remove('active'); touchUp(5); }
    else if (e.code === 'KeyL') { vBtnX.classList.remove('active'); touchUp(6); }
    else if (e.code === 'Space') { vBtnY.classList.remove('active'); touchUp(7); }
  });

  // ---------- CommonJS Module Registry (for game.js require()) ----------
  function makeRequire(baseFile) {
    return function requireFn(id) {
      const key = resolveBundleKey(id, baseFile);
      if (!key) throw new Error(`Cannot find module '${id}' (from '${baseFile || 'root'}')`);
      if (key.endsWith('.json')) {
        try { return JSON.parse(String(state.files[key] || '{}')); } catch { return {}; }
      }
      if (state.cjsCache.has(key)) return state.cjsCache.get(key).exports;
      const factory = state.cjsRegistry.get(key);
      if (!factory) throw new Error(`Module '${key}' is not registered`);
      const mod = { exports: {} };
      state.cjsCache.set(key, mod);
      factory(makeRequire(key), mod, mod.exports);
      return mod.exports;
    };
  }
  window.__dyRegisterCjs = (path, factory) => {
    if (typeof factory === 'function') state.cjsRegistry.set(normPath(path), factory);
  };
  window.require = makeRequire('');

  // ---------- Full Local Douyin tt.* & DouyinXiaozhan SDK Shim ----------
  function addOff(addName, offName, setKey) {
    return {
      [addName](fn) { if (typeof fn === 'function') state.listeners[setKey].add(fn); },
      [offName](fn) { if (fn) state.listeners[setKey].delete(fn); else state.listeners[setKey].clear(); },
    };
  }

  function encodeStorageEntry(v) {
    if (typeof v === 'string') return { type: 'string', raw: v };
    if (v === undefined) return { type: 'string', raw: '' };
    const raw = JSON.stringify(v);
    if (raw === undefined) return { type: 'string', raw: '' };
    return { type: 'json', raw };
  }

  function decodeStorageEntry(entry) {
    if (entry === undefined || entry === null) return '';
    if (typeof entry === 'string') return entry;
    if (entry.type === 'json') {
      try { return JSON.parse(entry.raw); } catch { return entry.raw; }
    }
    return entry.raw;
  }

  function storageTotalBytes() {
    let total = 0;
    for (const [k, entry] of state.store.entries()) {
      const raw = typeof entry === 'string' ? entry : String(entry?.raw ?? '');
      total += k.length + raw.length;
    }
    return total;
  }

  function installSdk() {
    const sysInfo = () => {
      const m = getSafeAreaMetrics();
      const dpr = Number(state.device.dpr) || 1;
      return {
        windowWidth: m.width,
        windowHeight: m.height - m.keyboardHeight,
        screenWidth: m.width,
        screenHeight: m.height,
        pixelRatio: dpr,
        statusBarHeight: m.statusBarHeight,
        safeArea: m.safeArea,
        platform: state.device.platform,
        brand: state.device.platform === 'ios' ? 'Apple' : state.device.platform === 'pc' ? 'PC' : (state.device.brand || 'Android'),
        model: state.device.name,
        hostName: 'Douyin',
        xiaozhan: true,
        SDKVersion: '3.12.0',
        language: 'zh_CN',
        version: '32.0.0',
      };
    };

    const tt = {
      getSystemInfoSync: sysInfo,
      getSystemInfo(opts = {}) { const r = sysInfo(); opts.success?.(r); opts.complete?.(r); },
      getWindowInfo() { const s = sysInfo(); return { pixelRatio: s.pixelRatio, screenWidth: s.screenWidth, screenHeight: s.screenHeight, windowWidth: s.windowWidth, windowHeight: s.windowHeight, statusBarHeight: s.statusBarHeight, safeArea: s.safeArea }; },
      getDeviceInfo() { const s = sysInfo(); return { brand: s.brand, model: s.model, platform: s.platform, system: s.platform === 'ios' ? 'iOS 18.0' : 'Android 15' }; },
      getAppBaseInfo() { return { hostName: 'Douyin', SDKVersion: '3.12.0', language: 'zh_CN', version: '32.0.0' }; },
      getMenuButtonBoundingClientRect: getMenuButtonRect,
      canIUse(schema) { return typeof schema === 'string' && (schema.split('.')[0] in tt); },
      getLaunchOptionsSync() { return { scene: state.env.launchScene, query: { mode: state.controlMode } }; },
      createCanvas() {
        const m = getSafeAreaMetrics();
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, m.width);
        cv.height = Math.max(1, m.height);
        if (!primaryCanvas || !primaryCanvas.isConnected) {
          primaryCanvas = cv;
          cv.id = 'dy-game-canvas';
          viewport.append(cv);
        }
        return cv;
      },
      createImage() { return new Image(); },
      setStorageSync(k, v) {
        const key = String(k);
        const entry = encodeStorageEntry(v);
        if (entry.raw.length > STORAGE_MAX_KEY_BYTES) throw new Error('setStorageSync:fail single item exceeds 1MB limit');
        const prev = state.store.get(key);
        const prevLen = prev ? (key.length + (typeof prev === 'string' ? prev.length : String(prev.raw ?? '').length)) : 0;
        const nextTotal = storageTotalBytes() - prevLen + key.length + entry.raw.length;
        if (nextTotal > STORAGE_MAX_TOTAL_BYTES) throw new Error('setStorageSync:fail storage exceeds 10MB limit');
        state.store.set(key, entry);
        emitStorage();
      },
      getStorageSync(k) {
        return decodeStorageEntry(state.store.get(String(k)));
      },
      removeStorageSync(k) { state.store.delete(String(k)); emitStorage(); },
      clearStorageSync() { state.store.clear(); emitStorage(); },
      getStorageInfoSync() {
        return { keys: [...state.store.keys()], currentSize: Math.ceil(storageTotalBytes() / 1024), limitSize: 10240 };
      },
      setStorage(opts = {}) {
        try { tt.setStorageSync(opts.key, opts.data); const r = { errMsg: 'setStorage:ok' }; opts.success?.(r); opts.complete?.(r); }
        catch (err) { const e = { errMsg: err.message }; opts.fail?.(e); opts.complete?.(e); }
      },
      getStorage(opts = {}) { const d = tt.getStorageSync(opts.key); const r = { data: d, errMsg: 'getStorage:ok' }; opts.success?.(r); opts.complete?.(r); },
      removeStorage(opts = {}) { tt.removeStorageSync(opts.key); opts.success?.({}); opts.complete?.({}); },
      clearStorage(opts = {}) { tt.clearStorageSync(); opts.success?.({}); opts.complete?.({}); },
      showToast(opts = {}) { showToast(opts); emitEvent('tt.showToast', { title: opts.title }); opts.success?.({}); },
      hideToast() { shell.querySelector('.dy-toast')?.remove(); },
      showLoading(opts = {}) { showToast({ title: opts.title || '加载中…', duration: 8000 }); },
      hideLoading() { shell.querySelector('.dy-toast')?.remove(); },
      showModal,
      showActionSheet,
      setClipboardData(opts = {}) { state.clipboardText = String(opts.data ?? ''); emitEvent('tt.setClipboardData', { length: state.clipboardText.length }); opts.success?.({}); opts.complete?.({}); },
      getClipboardData(opts = {}) { const r = { data: state.clipboardText }; opts.success?.(r); opts.complete?.(r); },
      showKeyboard(opts = {}) { openSoftKeyboard(opts); opts.success?.({}); opts.complete?.({}); },
      hideKeyboard(opts = {}) { closeSoftKeyboard(false); opts.success?.({}); opts.complete?.({}); },
      updateKeyboard(opts = {}) { applyKeyboardValue(String(opts.value ?? '')); opts.success?.({}); opts.complete?.({}); },
      ...addOff('onTouchStart', 'offTouchStart', 'touchStart'),
      ...addOff('onTouchMove', 'offTouchMove', 'touchMove'),
      ...addOff('onTouchEnd', 'offTouchEnd', 'touchEnd'),
      ...addOff('onTouchCancel', 'offTouchCancel', 'touchCancel'),
      ...addOff('onKeyDown', 'offKeyDown', 'keyDown'),
      ...addOff('onKeyUp', 'offKeyUp', 'keyUp'),
      ...addOff('onShow', 'offShow', 'show'),
      ...addOff('onHide', 'offHide', 'hide'),
      ...addOff('onError', 'offError', 'error'),
      ...addOff('onMemoryWarning', 'offMemoryWarning', 'memoryWarning'),
      ...addOff('onWindowResize', 'offWindowResize', 'windowResize'),
      ...addOff('onAudioInterruptionBegin', 'offAudioInterruptionBegin', 'audioInterruptBegin'),
      ...addOff('onAudioInterruptionEnd', 'offAudioInterruptionEnd', 'audioInterruptEnd'),
      ...addOff('onNetworkStatusChange', 'offNetworkStatusChange', 'networkStatus'),
      ...addOff('onKeyboardInput', 'offKeyboardInput', 'keyboardInput'),
      ...addOff('onKeyboardConfirm', 'offKeyboardConfirm', 'keyboardConfirm'),
      ...addOff('onKeyboardComplete', 'offKeyboardComplete', 'keyboardComplete'),
      ...addOff('onKeyboardHeightChange', 'offKeyboardHeightChange', 'keyboardHeight'),
      ...addOff('onAccelerometerChange', 'offAccelerometerChange', 'accel'),
      ...addOff('onGyroscopeChange', 'offGyroscopeChange', 'gyro'),
      ...addOff('onShareAppMessage', 'offShareAppMessage', 'share'),
      ...addOff('onNeedPrivacyAuthorization', 'offNeedPrivacyAuthorization', 'privacyAuth'),
      vibrateShort(opts = {}) {
        try { document.body.animate?.([{ transform: 'translate(0,0)' }, { transform: 'translate(-2px,1px)' }, { transform: 'translate(2px,-1px)' }, { transform: 'translate(0,0)' }], { duration: 180, iterations: 2 }); } catch {}
        emitEvent('tt.vibrateShort', {}); opts.success?.({});
      },
      vibrateLong(opts = {}) {
        try { document.body.animate?.([{ transform: 'translate(0,0)' }, { transform: 'translate(-3px,2px)' }, { transform: 'translate(3px,-2px)' }, { transform: 'translate(0,0)' }], { duration: 240, iterations: 2 }); } catch {}
        emitEvent('tt.vibrateLong', {}); opts.success?.({});
      },
      shareAppMessage(opts = {}) {
        showToast({ title: `分享模拟：${opts.title || '抖音小站小游戏'}` });
        emitEvent('tt.shareAppMessage', opts);
        opts.success?.({});
      },
      showShareMenu(opts = {}) { emitEvent('tt.showShareMenu', opts); opts.success?.({}); },
      hideShareMenu(opts = {}) { emitEvent('tt.hideShareMenu', opts); opts.success?.({}); },
      navigateToScene(opts = {}) { emitEvent('tt.navigateToScene', opts); opts.success?.({}); opts.complete?.({}); },
      checkShortcut(opts = {}) { const r = { status: { exist: false, needUpdate: false } }; opts.success?.(r); opts.complete?.(r); },
      addShortcut(opts = {}) { showToast({ title: '已模拟添加到桌面' }); emitEvent('tt.addShortcut', {}); opts.success?.({}); opts.complete?.({}); },
      setImRankData(opts = {}) { state.rankData.set(String(opts.dataType ?? 0), String(opts.value ?? '0')); emitEvent('tt.setImRankData', opts); opts.success?.({}); },
      getImRankList(opts = {}) {
        const list = [{ nickName: state.env.mockUser?.nickName || '抖音测试玩家', score: state.rankData.get('0') || '100', rank: 1 }];
        opts.success?.({ list }); opts.complete?.({ list });
      },
      reportAnalytics(name, data) { emitEvent(`analytics:${name}`, data); },
      // Audio
      createInnerAudioContext() {
        const a = origAudioCtor ? new origAudioCtor() : document.createElement('audio');
        const cbs = { play: new Set(), pause: new Set(), stop: new Set(), ended: new Set(), error: new Set(), canplay: new Set() };
        const fire = (k, arg) => { for (const fn of cbs[k]) { try { fn(arg); } catch {} } };
        const ctx = {
          get src() { return a.src; },
          set src(v) { a.src = v; },
          get loop() { return a.loop; },
          set loop(v) { a.loop = !!v; },
          get volume() { return a.volume; },
          set volume(v) { a.volume = Math.max(0, Math.min(1, Number(v))); },
          get autoplay() { return a.autoplay; },
          set autoplay(v) { a.autoplay = !!v; },
          get currentTime() { return a.currentTime || 0; },
          get duration() { return a.duration || 0; },
          get paused() { return a.paused; },
          play() {
            const p = a.play();
            if (p && typeof p.then === 'function') p.then(() => fire('play')).catch(err => fire('error', { errMsg: err?.message || 'autoplay blocked' }));
            else fire('play');
          },
          pause() { a.pause(); fire('pause'); },
          stop() { a.pause(); a.currentTime = 0; fire('stop'); },
          seek(t) { try { a.currentTime = Number(t) || 0; } catch {} },
          destroy() { a.pause(); state.activeInnerAudios.delete(ctx); },
          onPlay(fn) { cbs.play.add(fn); },
          onPause(fn) { cbs.pause.add(fn); },
          onStop(fn) { cbs.stop.add(fn); },
          onEnded(fn) { cbs.ended.add(fn); },
          onError(fn) { cbs.error.add(fn); },
          onCanplay(fn) { cbs.canplay.add(fn); },
        };
        a.addEventListener('ended', () => fire('ended'));
        a.addEventListener('canplay', () => fire('canplay'));
        state.activeInnerAudios.add(ctx);
        return ctx;
      },
      // Voice & Game Screen Recorder (local MediaRecorder when available)
      getRecorderManager() {
        const cbs = { start: new Set(), stop: new Set(), error: new Set() };
        let timer = null;
        return {
          start() { for (const f of cbs.start) f(); timer = setTimeout(() => {}, 60000); emitEvent('recorder.start', {}); },
          stop() { clearTimeout(timer); const r = { tempFilePath: 'ttfile://user/voice-mock.mp3', duration: 1500 }; for (const f of cbs.stop) f(r); emitEvent('recorder.stop', r); },
          onStart(fn) { cbs.start.add(fn); },
          onStop(fn) { cbs.stop.add(fn); },
          onError(fn) { cbs.error.add(fn); },
        };
      },
      getGameRecorderManager() {
        const cbs = { start: new Set(), stop: new Set(), pause: new Set(), resume: new Set(), error: new Set() };
        let mr = null;
        let chunks = [];
        let startTs = 0;
        return {
          start(opts = {}) {
            startTs = Date.now();
            chunks = [];
            try {
              const cv = findPrimaryCanvas();
              if (cv && typeof cv.captureStream === 'function' && typeof MediaRecorder === 'function') {
                const stream = cv.captureStream(30);
                mr = new MediaRecorder(stream);
                mr.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
                mr.onstop = () => {
                  const blob = new Blob(chunks, { type: 'video/webm' });
                  const url = URL.createObjectURL(blob);
                  state.blobUrls.push(url);
                  for (const f of cbs.stop) f({ videoPath: url, duration: Date.now() - startTs });
                };
                mr.start();
              }
            } catch {}
            for (const f of cbs.start) f();
            emitEvent('gameRecorder.start', opts);
          },
          pause() { try { mr?.pause(); } catch {} for (const f of cbs.pause) f(); },
          resume() { try { mr?.resume(); } catch {} for (const f of cbs.resume) f(); },
          stop() {
            if (mr && mr.state !== 'inactive') { try { mr.stop(); return; } catch {} }
            const r = { videoPath: 'ttfile://user/record-mock.mp4', duration: Date.now() - startTs };
            for (const f of cbs.stop) f(r);
            emitEvent('gameRecorder.stop', r);
          },
          onStart(fn) { cbs.start.add(fn); },
          onStop(fn) { cbs.stop.add(fn); },
          onPause(fn) { cbs.pause.add(fn); },
          onResume(fn) { cbs.resume.add(fn); },
          onError(fn) { cbs.error.add(fn); },
        };
      },
      // Network
      request(opts = {}) {
        const method = String(opts.method || 'GET').toUpperCase();
        executeLocalOrExternalRequest({ url: opts.url, method, data: opts.data, headers: opts.header, responseType: opts.responseType }).then((res) => {
          if (!res.ok) {
            const e = { errMsg: res.errMsg };
            opts.fail?.(e); opts.complete?.(e);
            return;
          }
          let outData = res.text;
          if (opts.dataType === 'json' || (!opts.dataType && /json/i.test(res.mime))) {
            try { outData = JSON.parse(res.text); } catch {}
          }
          if (opts.responseType === 'arraybuffer') outData = res.bytes.buffer;
          const okRes = { data: outData, statusCode: res.status, header: res.headers, errMsg: 'request:ok' };
          opts.success?.(okRes); opts.complete?.(okRes);
        });
        return { abort() {} };
      },
      downloadFile(opts = {}) {
        executeLocalOrExternalRequest({ url: opts.url, method: 'GET', headers: opts.header }).then((res) => {
          if (!res.ok) { const e = { errMsg: res.errMsg }; opts.fail?.(e); opts.complete?.(e); return; }
          const url = URL.createObjectURL(new Blob([res.bytes], { type: res.mime }));
          state.blobUrls.push(url);
          const okRes = { tempFilePath: url, statusCode: res.status, errMsg: 'downloadFile:ok' };
          opts.success?.(okRes); opts.complete?.(okRes);
        });
        return { abort() {}, onProgressUpdate() {} };
      },
      uploadFile(opts = {}) {
        emitNetwork({ method: 'POST', url: String(opts.url || ''), status: 200, ms: 40, source: 'local-mock', size: 0 });
        const okRes = { data: JSON.stringify({ ok: true, localMock: true }), statusCode: 200, errMsg: 'uploadFile:ok' };
        setTimeout(() => { opts.success?.(okRes); opts.complete?.(okRes); }, netDelayMs() + 20);
        return { abort() {}, onProgressUpdate() {} };
      },
      connectSocket(opts = {}) {
        const pol = checkExternalPolicy(String(opts.url || ''));
        const cbs = { open: new Set(), msg: new Set(), close: new Set(), err: new Set() };
        let ws = null;
        if (pol.ok) {
          try {
            ws = new WebSocket(opts.url, opts.protocols);
            ws.onopen = (e) => { for (const f of cbs.open) f(e); };
            ws.onmessage = (e) => { for (const f of cbs.msg) f({ data: e.data }); };
            ws.onclose = (e) => { for (const f of cbs.close) f(e); };
            ws.onerror = (e) => { for (const f of cbs.err) f(e); };
          } catch (err) { setTimeout(() => { for (const f of cbs.err) f({ errMsg: err.message }); }, 0); }
        } else {
          setTimeout(() => { for (const f of cbs.err) f({ errMsg: pol.errMsg }); }, 0);
        }
        return {
          send(o = {}) { try { ws?.send(o.data); o.success?.({}); } catch (err) { o.fail?.({ errMsg: err.message }); } },
          close(o = {}) { try { ws?.close(); o.success?.({}); } catch {} },
          onOpen(fn) { cbs.open.add(fn); },
          onMessage(fn) { cbs.msg.add(fn); },
          onClose(fn) { cbs.close.add(fn); },
          onError(fn) { cbs.err.add(fn); },
        };
      },
      getNetworkType(opts = {}) {
        const r = { networkType: state.env.network || 'wifi', isConnected: state.env.network !== 'none' };
        opts.success?.(r); opts.complete?.(r);
      },
      // Auth & Privacy
      login(opts = {}) {
        if (!state.env.loggedIn) {
          const e = { errMsg: 'login:fail user not logged in (simulated)' };
          opts.fail?.(e); opts.complete?.(e); return;
        }
        const r = { code: 'local-mock-code-' + Math.random().toString(36).slice(2, 10), isLogin: true, errMsg: 'login:ok' };
        emitEvent('tt.login', { isLogin: true });
        opts.success?.(r); opts.complete?.(r);
      },
      checkSession(opts = {}) {
        if (state.env.loggedIn) { opts.success?.({ errMsg: 'checkSession:ok' }); opts.complete?.({}); }
        else { opts.fail?.({ errMsg: 'checkSession:fail' }); opts.complete?.({}); }
      },
      getUserInfo(opts = {}) {
        const r = { userInfo: { nickName: state.env.mockUser?.nickName || '抖音测试玩家', avatarUrl: state.env.mockUser?.avatarUrl || '', gender: 0 }, errMsg: 'getUserInfo:ok' };
        opts.success?.(r); opts.complete?.(r);
      },
      authorize(opts = {}) { emitEvent('tt.authorize', { scope: opts.scope }); opts.success?.({}); opts.complete?.({}); },
      getSetting(opts = {}) { const r = { authSetting: { 'scope.userInfo': true, 'scope.camera': true, 'scope.record': true } }; opts.success?.(r); opts.complete?.(r); },
      openSetting(opts = {}) { const r = { authSetting: { 'scope.userInfo': true, 'scope.camera': true, 'scope.record': true } }; opts.success?.(r); opts.complete?.(r); },
      requirePrivacyAuthorize(opts = {}) {
        showModal({
          title: '隐私保护提示',
          content: '本小站为本地沙箱模拟环境，所有数据仅保留在您的设备浏览器中，不会上传至任何服务器。',
          confirmText: '同意',
          cancelText: '拒绝',
          success(res) {
            if (res.confirm) { opts.success?.({ errMsg: 'requirePrivacyAuthorize:ok' }); }
            else { opts.fail?.({ errMsg: 'requirePrivacyAuthorize:fail privacy permission is not authorized' }); }
            opts.complete?.(res);
          },
        });
        emitEvent('tt.requirePrivacyAuthorize', {});
      },
      // Ads
      createRewardedVideoAd(opts = {}) {
        const cbs = { load: new Set(), err: new Set(), close: new Set() };
        return {
          load() { for (const f of cbs.load) f(); return Promise.resolve(); },
          show() {
            return new Promise((resolve) => {
              showSimulatedAd({ kind: 'rewarded', adUnitId: opts.adUnitId, onClose: (r) => { for (const f of cbs.close) f(r); } });
              resolve();
            });
          },
          destroy() {},
          onLoad(fn) { cbs.load.add(fn); },
          onError(fn) { cbs.err.add(fn); },
          onClose(fn) { cbs.close.add(fn); },
        };
      },
      createInterstitialAd(opts = {}) {
        const cbs = { load: new Set(), err: new Set(), close: new Set() };
        return {
          load() { for (const f of cbs.load) f(); return Promise.resolve(); },
          show() {
            return new Promise((resolve) => {
              showSimulatedAd({ kind: 'interstitial', adUnitId: opts.adUnitId, onClose: () => { for (const f of cbs.close) f(); } });
              resolve();
            });
          },
          destroy() {},
          onLoad(fn) { cbs.load.add(fn); },
          onError(fn) { cbs.err.add(fn); },
          onClose(fn) { cbs.close.add(fn); },
        };
      },
      createBannerAd() {
        return {
          show() { bannerAdEl.classList.add('on'); return Promise.resolve(); },
          hide() { bannerAdEl.classList.remove('on'); },
          destroy() { bannerAdEl.classList.remove('on'); },
          onLoad() {}, onError() {}, onResize() {},
        };
      },
      // Sensors
      startAccelerometer(opts = {}) { state.sensors.accelActive = true; opts.success?.({}); opts.complete?.({}); },
      stopAccelerometer(opts = {}) { state.sensors.accelActive = false; opts.success?.({}); opts.complete?.({}); },
      startGyroscope(opts = {}) { state.sensors.gyroActive = true; opts.success?.({}); opts.complete?.({}); },
      stopGyroscope(opts = {}) { state.sensors.gyroActive = false; opts.success?.({}); opts.complete?.({}); },
      // Virtual Local Filesystem (ttfile://user/*)
      getFileSystemManager() {
        return {
          writeFileSync(p, data) { state.virtualFs.set(String(p), typeof data === 'string' ? data : new Uint8Array(data)); },
          readFileSync(p, enc) {
            if (!state.virtualFs.has(String(p))) throw new Error(`readFileSync:fail no such file ${p}`);
            const v = state.virtualFs.get(String(p));
            return enc === 'utf8' && v instanceof Uint8Array ? new TextDecoder().decode(v) : v;
          },
          unlinkSync(p) { state.virtualFs.delete(String(p)); },
          accessSync(p) { if (!state.virtualFs.has(String(p))) throw new Error(`accessSync:fail no such file ${p}`); },
          readdirSync() { return [...state.virtualFs.keys()]; },
          mkdirSync() {},
          writeFile(o = {}) { try { this.writeFileSync(o.filePath, o.data); o.success?.({}); } catch (e) { o.fail?.({ errMsg: e.message }); } o.complete?.({}); },
          readFile(o = {}) { try { o.success?.({ data: this.readFileSync(o.filePath, o.encoding) }); } catch (e) { o.fail?.({ errMsg: e.message }); } o.complete?.({}); },
        };
      },
      // Subpackages
      loadSubpackage(opts = {}) {
        const name = String(opts.name || '');
        const sub = state.subpackages.find(s => s.name === name || s.root === name);
        if (!sub) {
          const e = { errMsg: `loadSubpackage:fail subpackage "${name}" not found in game.json` };
          opts.fail?.(e); opts.complete?.(e); return { onProgressUpdate() {} };
        }
        const entry = resolveBundleKey(normPath((sub.root || sub.name) + '/game.js'));
        if (!entry || state.loadedSubpkgs.has(entry)) {
          const r = { errMsg: 'loadSubpackage:ok' };
          setTimeout(() => { opts.success?.(r); opts.complete?.(r); }, 0);
          return { onProgressUpdate() {} };
        }
        state.loadedSubpkgs.add(entry);
        runBlobScript(state.files[entry], entry).then(() => {
          const r = { errMsg: 'loadSubpackage:ok' };
          opts.success?.(r); opts.complete?.(r);
        });
        return { onProgressUpdate(fn) { fn?.({ progress: 100, totalBytesWritten: 0, totalBytesExpectedToWrite: 0 }); } };
      },
      // Camera
      createCameraContext() {
        return {
          takePhoto(opts = {}) {
            requestHostCamera('photo', 'environment').then((r) => {
              if (r.ok && r.dataUrl) opts.success?.({ tempImagePath: r.dataUrl });
              else opts.fail?.({ errMsg: r.error || 'cancel' });
              opts.complete?.(r);
            });
          },
        };
      },
    };

    window.tt = state.env.sdkMode === 'xiaozhan3' ? undefined : tt;

    // ---------- Official Douyin Xiaozhan Bridge SDK 3.0 (window.dy) ----------
    let feedLoadingTimer = null;
    function dismissFeedLoading() {
      clearTimeout(feedLoadingTimer);
      feedLoading.classList.remove('on');
    }

    async function switchScene(nextScene) {
      const target = nextScene === 'detail' ? 'detail' : 'feed';
      if (target === state.scene) return true;
      const prev = state.scene;
      clearAllTouches();
      state.scene = target;
      if (target === 'detail' && state.openplay.deviceOrientation) {
        state.orientation = state.openplay.deviceOrientation;
      } else if (target === 'feed' && state.openplay.feedOrientation) {
        state.orientation = state.openplay.feedOrientation;
      }
      const targetHtmlRef = target === 'detail' ? state.openplay.detailEntry : state.openplay.feedEntry;
      if (targetHtmlRef && /\.html?$/i.test(targetHtmlRef)) {
        const htmlKey = resolveBundleKey(targetHtmlRef);
        if (htmlKey && htmlKey !== state.mountedHtmlEntry) {
          await mountProject(state.files, { preserveScene: true });
          const payload = { scene: target, sceneName: target, from: prev };
          send('sceneChanged', { scene: target, orientation: state.orientation, openplay: state.openplay });
          return true;
        }
      }
      if (target === 'detail' && state.openplay.detailEntry && /\.m?js$/i.test(state.openplay.detailEntry)) {
        const entryKey = resolveBundleKey(state.openplay.detailEntry);
        if (entryKey && !state.loadedSubpkgs.has(entryKey)) {
          state.loadedSubpkgs.add(entryKey);
          await runBlobScript(state.files[entryKey], entryKey, /\.mjs$/i.test(entryKey));
        }
      }
      syncChrome(true);
      const payload = { scene: target, sceneName: target, from: prev };
      for (const fn of state.listeners.dyScene) { try { fn(payload); } catch {} }
      emitDyLifecycle('scene', payload);
      emitEvent('dy.scene', payload);
      send('sceneChanged', { scene: target, orientation: state.orientation, openplay: state.openplay });
      return true;
    }

    const dy = {
      version: '3.0.0',
      ready(fn) {
        if (typeof fn === 'function') {
          if (simReadyState === 'complete') { try { fn(); } catch {} }
          else state.listeners.dyReady.add(fn);
        }
        return Promise.resolve(true);
      },
      deferFeedReady() {
        if (!state.feedReady) {
          state.feedReady = true;
          state.feedReadyMs = Math.round(performance.now() - state.bootStartMs);
          dismissFeedLoading();
          emitEvent('dy.deferFeedReady', { feedReadyMs: state.feedReadyMs });
        }
      },
      feedReady() { dy.deferFeedReady(); },
      getScene: () => state.scene,
      isInFeed: () => state.scene === 'feed',
      enterDetail() {
        if (state.openplay.feed_only && state.openplay.customDetailEntryButton) {
          recordCliViolation('package.enter-detail-forbidden', 'openplay.json 开启 feed_only + customDetailEntryButton 时禁止调用 dy.enterDetail()');
          return Promise.resolve(false);
        }
        return switchScene('detail');
      },
      exitDetail() {
        return switchScene('feed');
      },
      setBtnVisibility(show) {
        const isLandFeed = (state.scene === 'feed' && state.orientation === 'landscape') || state.openplay.feedOrientation === 'landscape';
        if (isLandFeed) {
          recordCliViolation('package.landscape-btn-visibility-forbidden', '横屏 Feed 态严禁调用 dy.setBtnVisibility() 隐藏平台主按钮');
          return false;
        }
        state.platformBtnVisible = !!show;
        syncChrome(false);
        emitEvent('dy.setBtnVisibility', { visible: state.platformBtnVisible });
        return true;
      },
      onSceneChange(fn) {
        if (typeof fn !== 'function') return () => {};
        state.listeners.dyScene.add(fn);
        return () => state.listeners.dyScene.delete(fn);
      },
      offSceneChange(fn) { if (fn) state.listeners.dyScene.delete(fn); else state.listeners.dyScene.clear(); },
      onLifecycleChange(fn) {
        if (typeof fn !== 'function') return () => {};
        state.listeners.dyLifecycle.add(fn);
        return () => state.listeners.dyLifecycle.delete(fn);
      },
      offLifecycleChange(fn) { if (fn) state.listeners.dyLifecycle.delete(fn); else state.listeners.dyLifecycle.clear(); },
      getSafeArea: () => ({ ...getSafeAreaMetrics().safeArea }),
      watchSafeArea(fn) {
        if (typeof fn !== 'function') return () => {};
        state.listeners.dySafeArea.add(fn);
        try { fn({ ...getSafeAreaMetrics().safeArea }); } catch {}
        return () => state.listeners.dySafeArea.delete(fn);
      },
      async saveArchive(data) {
        const text = typeof data === 'string' ? data : JSON.stringify(data ?? '');
        const bytes = utf8Bytes(text);
        if (bytes > ARCHIVE_MAX_BYTES) {
          recordCliViolation('h5.archive-limit', `存档大小 ${bytes}B 超过官方 500KB (${ARCHIVE_MAX_BYTES}B) 上限`);
          return { ok: false, code: 413, bytes, errMsg: 'saveArchive:fail exceeds 500KB limit' };
        }
        state.archiveText = text;
        send('archive', { text, bytes });
        emitEvent('dy.saveArchive', { bytes });
        return { ok: true, code: 0, bytes };
      },
      async loadArchive() {
        const exist = state.archiveText.length > 0;
        emitEvent('dy.loadArchive', { exist, bytes: utf8Bytes(state.archiveText) });
        return { ok: true, exist, archive: state.archiveText };
      },
      async deleteArchive() {
        state.archiveText = '';
        send('archive', { text: '', bytes: 0 });
        emitEvent('dy.deleteArchive', {});
        return { ok: true, code: 0 };
      },
      async clearArchive() { return dy.deleteArchive(); },
      async loadFont(familyOrPath, maybePath) {
        let family = 'DyFont';
        let srcPath = '';
        if (familyOrPath && typeof familyOrPath === 'object') {
          family = String(familyOrPath.family || 'DyFont');
          srcPath = String(familyOrPath.src || familyOrPath.url || '');
        } else if (maybePath) {
          family = String(familyOrPath);
          srcPath = String(maybePath);
        } else {
          srcPath = String(familyOrPath || '');
          family = (srcPath.split('/').pop() || 'DyFont').replace(/\.[^.]+$/, '');
        }
        if (/\.woff2(\?|#|$)/i.test(srcPath)) {
          recordCliViolation('h5.font-woff2', `检测到 .woff2 字体 "${srcPath}"，抖音小站容器建议使用 .ttf/.otf 子集字体`);
        }
        if (state.scene === 'feed' && !state.feedReady) {
          emitConsole('warn', [`[性能提示] Feed 首帧就绪前调用了 dy.loadFont("${srcPath}")，建议在 dy.deferFeedReady() 后异步加载`]);
        }
        const resolved = resolveAssetUrl(srcPath) || srcPath;
        if (typeof FontFace === 'function' && resolved) {
          const face = new FontFace(family, `url("${resolved}")`);
          await face.load();
          document.fonts.add(face);
        }
        emitEvent('dy.loadFont', { family, src: srcPath });
        return family;
      },
      setPreferredFramesPerSecond(fps) {
        const n = Math.max(15, Math.min(120, Math.round(Number(fps) || 60)));
        state.preferredFps = n;
        emitEvent('dy.setPreferredFramesPerSecond', { fps: n });
      },
      vibrateShort(opts = {}) { tt.vibrateShort(opts); },
      vibrateLong(opts = {}) { tt.vibrateLong(opts); },
      vibrate(opts = {}) {
        if (opts && opts.type === 'heavy') tt.vibrateLong(opts);
        else tt.vibrateShort(opts);
      },
      createInnerAudioContext: () => tt.createInnerAudioContext(),
      getSystemInfoSync() {
        const base = sysInfo();
        return { ...base, SDKVersion: '3.0.0', scene: state.scene, orientation: state.orientation, openplay: { ...state.openplay } };
      },
      getSystemInfo(opts = {}) { const r = dy.getSystemInfoSync(); opts.success?.(r); opts.complete?.(r); return Promise.resolve(r); },
      report(metric, data) { emitEvent(`dy.report:${metric}`, data); },
      reportEvent(name, data) { emitEvent(`dy.report:${name}`, data); },
    };

    window.dy = dy;
    window.__dySwitchScene = switchScene;
    window.__dyDismissFeedLoading = dismissFeedLoading;
    window.__dyFireReady = () => {
      for (const fn of state.listeners.dyReady) { try { fn(); } catch {} }
      state.listeners.dyReady.clear();
      emitDyLifecycle('init', { scene: state.scene });
    };

    window.DouyinXiaozhan = {
      version: '2.0.0',
      mode: () => state.controlMode,
      reportScore(score) {
        state.gameState = { ...state.gameState, score: Number(score) };
        emitEvent('game.score', { score: state.gameState.score });
      },
      reportState(obj) {
        if (obj && typeof obj === 'object') {
          state.gameState = { ...state.gameState, ...safeClone(obj) };
        }
      },
      reportHitBoxes(boxes) {
        if (!Array.isArray(boxes)) { state.reportedHitBoxes = []; return; }
        const out = [];
        for (const b of boxes.slice(0, 120)) {
          if (!b || typeof b !== 'object') continue;
          const x = Number(b.x), y = Number(b.y), w = Number(b.w ?? b.width), h = Number(b.h ?? b.height);
          if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) continue;
          out.push({ id: String(b.id || '').slice(0, 48), label: String(b.label || b.id || 'button').slice(0, 40), x, y, w, h });
        }
        state.reportedHitBoxes = out;
      },
      getSafeArea: () => getSafeAreaMetrics(),
      getMetrics: () => buildMetricsSnapshot(),
    };
  }

  // ---------- Composite DOM + Canvas Frame Sampler ----------
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 64;
  sampleCanvas.height = 64;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  function listVisibleCanvases() {
    const out = [];
    for (const c of viewport.querySelectorAll('canvas')) {
      const r = c.getBoundingClientRect();
      if (c.width > 0 && c.height > 0 && r.width > 0 && r.height > 0) {
        const z = parseFloat(getComputedStyle(c).zIndex) || 0;
        out.push({ c, z, idx: out.length });
      }
    }
    out.sort((a, b) => a.z - b.z || a.idx - b.idx);
    return out.map(x => x.c);
  }

  function paintDomToContext(ctx, scaleX, scaleY) {
    const bodyCs = getComputedStyle(document.body);
    if (bodyCs.backgroundColor && bodyCs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      ctx.fillStyle = bodyCs.backgroundColor;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walker.nextNode())) {
      const tag = node.tagName;
      if (tag === 'CANVAS' || tag === 'SCRIPT' || tag === 'STYLE') continue;
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.02) continue;
      const r = node.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const x = r.left * scaleX, y = r.top * scaleY, w = r.width * scaleX, h = r.height * scaleY;
      if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
        ctx.fillStyle = cs.backgroundColor;
        const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, Math.min(r.width, r.height) / 2) * scaleX;
        if (rad > 0.5 && ctx.roundRect) {
          ctx.beginPath(); ctx.roundRect(x, y, w, h, rad); ctx.fill();
        } else {
          ctx.fillRect(x, y, w, h);
        }
      }
      if (tag === 'IMG' && node.complete && node.naturalWidth > 0) {
        try { ctx.drawImage(node, x, y, w, h); } catch {}
      }
      const bw = parseFloat(cs.borderTopWidth) || 0;
      if (bw > 0 && cs.borderTopColor && cs.borderTopColor !== 'rgba(0, 0, 0, 0)') {
        ctx.strokeStyle = cs.borderTopColor;
        ctx.lineWidth = Math.max(1, bw * scaleX);
        ctx.strokeRect(x, y, w, h);
      }
      // Direct text children
      for (const ch of node.childNodes) {
        if (ch.nodeType === 3) {
          const txt = ch.nodeValue.trim();
          if (!txt) continue;
          const range = document.createRange();
          range.selectNodeContents(ch);
          const tr = range.getBoundingClientRect();
          if (tr.width < 1 || tr.height < 1) continue;
          const fs = Math.max(8, (parseFloat(cs.fontSize) || 13) * scaleY);
          ctx.font = `${cs.fontWeight || '400'} ${fs.toFixed(1)}px ${cs.fontFamily || 'sans-serif'}`;
          ctx.fillStyle = cs.color || '#ffffff';
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          ctx.fillText(txt.slice(0, 80), tr.left * scaleX, tr.top * scaleY, Math.max(10, tr.width * scaleX + 6));
        }
      }
    }
  }

  function sampleCanvasMetrics(includeJpeg = false) {
    const canvases = listVisibleCanvases();
    const vw = Math.max(1, window.innerWidth || state.device.width || 393);
    const vh = Math.max(1, window.innerHeight || state.device.height || 852);
    const hasDom = viewport.textContent.trim().length > 0 || viewport.children.length > 0;

    if (!canvases.length && !hasDom) {
      state.isBlank = true;
      state.nonBlackRatio = 0;
      state.lastCanvasSize = '0×0';
      return { hasCanvas: false, canvasSize: '0×0', isBlank: true, isFrozen: false, nonBlackRatio: 0, frameHash: 'empty', luminance: 0, dataUrl: '' };
    }

    // Lightweight O(1) liveness hash for periodic DOM-only telemetry (avoid full layout/style walk)
    if (!canvases.length && !includeJpeg) {
      const txt = viewport.textContent || '';
      const sig = `${viewport.childElementCount}:${txt.length}:${txt.slice(0, 32)}:${txt.slice(-32)}`;
      let h = 2166136261;
      for (let i = 0; i < sig.length; i++) {
        h ^= sig.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      const fh = h.toString(16).padStart(8, '0');
      state.frameHash = fh;
      state.isBlank = false;
      state.isFrozen = false;
      state.nonBlackRatio = 1;
      state.lastCanvasSize = `${vw}×${vh}(DOM)`;
      return { hasCanvas: false, canvasSize: state.lastCanvasSize, isBlank: false, isFrozen: false, nonBlackRatio: 1, frameHash: fh, luminance: 0, dataUrl: '' };
    }

    let isBlank = false;
    let nonBlackRatio = 1;
    let hash = 2166136261;
    let mean = 0;
    let dataUrl = '';
    try {
      sampleCtx.clearRect(0, 0, 64, 64);
      if (canvases.length) {
        for (const layer of canvases) { try { sampleCtx.drawImage(layer, 0, 0, 64, 64); } catch {} }
      } else {
        paintDomToContext(sampleCtx, 64 / vw, 64 / vh);
      }
      const data = sampleCtx.getImageData(0, 0, 64, 64).data;
      let sum = 0, sumSq = 0, nonBlack = 0;
      const n = 64 * 64;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        sum += lum;
        sumSq += lum * lum;
        if (Math.max(r, g, b) > 12) nonBlack++;
        if ((i & 31) === 0) {
          hash ^= r + (g << 8) + (b << 16);
          hash = Math.imul(hash, 16777619) >>> 0;
        }
      }
      nonBlackRatio = Number((nonBlack / n).toFixed(3));
      mean = sum / n;
      const variance = Math.max(0, sumSq / n - mean * mean);
      isBlank = !hasDom && variance < 1.5;
      if (canvases.length && variance < 1.5 && viewport.innerText.trim().length === 0) isBlank = true;

      if (includeJpeg) {
        const outW = Math.min(480, vw);
        const outH = Math.max(1, Math.round(vh * (outW / vw)));
        const exp = document.createElement('canvas');
        exp.width = outW;
        exp.height = outH;
        const ec = exp.getContext('2d');
        const sx = outW / vw, sy = outH / vh;
        // Paint body background, then canvases in z-order, then DOM overlay
        const bodyCs = getComputedStyle(document.body);
        if (bodyCs.backgroundColor && bodyCs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
          ec.fillStyle = bodyCs.backgroundColor;
          ec.fillRect(0, 0, outW, outH);
        }
        for (const layer of canvases) {
          const r = layer.getBoundingClientRect();
          try { ec.drawImage(layer, r.left * sx, r.top * sy, r.width * sx, r.height * sy); } catch {}
        }
        if (hasDom) paintDomToContext(ec, sx, sy);
        dataUrl = exp.toDataURL('image/jpeg', 0.82);
      }
    } catch {
      const cv = canvases[canvases.length - 1];
      return { hasCanvas: !!cv, canvasSize: cv ? `${cv.width}×${cv.height}` : `${vw}×${vh}`, isBlank: false, isFrozen: false, frameHash: 'tainted', luminance: 0, dataUrl: '' };
    }

    const fh = hash.toString(16).padStart(8, '0');
    if (!includeJpeg) {
      if (fh === state.prevFrameHash) state.frozenTicks++;
      else { state.prevFrameHash = fh; state.frozenTicks = 0; }
      state.isFrozen = canvases.length > 0 && state.frozenTicks >= 12;
    }
    state.frameHash = fh;
    state.isBlank = isBlank;
    state.nonBlackRatio = nonBlackRatio;
    const cv = canvases[canvases.length - 1];
    return {
      hasCanvas: canvases.length > 0,
      canvasSize: cv ? `${cv.width}×${cv.height}` : `${vw}×${vh}(DOM)`,
      isBlank: state.isBlank,
      isFrozen: state.isFrozen,
      nonBlackRatio,
      frameHash: fh,
      luminance: Math.round(mean),
      dataUrl,
    };
  }

  function captureFirstScreenPng() {
    const metrics = sampleCanvasMetrics(false);
    const vw = Math.max(1, window.innerWidth || state.device.width || 393);
    const vh = Math.max(1, window.innerHeight || state.device.height || 852);
    const canvases = listVisibleCanvases();
    const hasDom = viewport.textContent.trim().length > 0 || viewport.children.length > 0;
    const exp = document.createElement('canvas');
    exp.width = vw;
    exp.height = vh;
    const ec = exp.getContext('2d');
    const bodyCs = getComputedStyle(document.body);
    if (bodyCs.backgroundColor && bodyCs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      ec.fillStyle = bodyCs.backgroundColor;
      ec.fillRect(0, 0, vw, vh);
    }
    for (const layer of canvases) {
      const r = layer.getBoundingClientRect();
      try { ec.drawImage(layer, r.left, r.top, r.width, r.height); } catch {}
    }
    if (hasDom) paintDomToContext(ec, 1, 1);
    let dataUrl = '';
    try { dataUrl = exp.toDataURL('image/png'); } catch {}
    return {
      filename: state.scene === 'detail' ? 'dpr-1-detail-first-screen.png' : 'dpr-1-feed-first-screen.png',
      width: vw,
      height: vh,
      nonBlackRatio: metrics.nonBlackRatio,
      isBlank: metrics.isBlank,
      frameHash: metrics.frameHash,
      dataUrl,
    };
  }

  function buildMetricsSnapshot() {
    const times = state.frameTimes;
    const avgMs = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 16.7;
    const sorted = [...times].sort((a, b) => a - b);
    const p95Ms = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : avgMs;
    const curFps = avgMs > 0 ? Math.min(120, Math.round(1000 / avgMs)) : 60;
    const avgFps = state.allFps.length ? Math.round(state.allFps.reduce((a, b) => a + b, 0) / state.allFps.length) : curFps;
    return {
      fps: curFps,
      avgFps,
      minFps: state.minFps === 999 ? curFps : state.minFps,
      frameMs: Number(avgMs.toFixed(1)),
      p95FrameMs: Number(p95Ms.toFixed(1)),
      jankFrames: state.jankFrames,
      bootMs: Math.round(state.bootMs),
      inputLatencyMs: Number(state.inputLatencyMs.toFixed(1)),
      touchCount: activeTouches.size,
      maxMultiTouch: state.maxMultiTouch,
      errorCount: state.errorCount,
      gestureConflicts: state.gestureConflicts,
      coldStartAdViolation: state.coldStartAdViolation,
      dpr: Number(state.device.dpr) || 1,
      scene: state.scene,
      feedReady: state.feedReady,
      feedReadyMs: state.feedReadyMs,
      preferredFps: state.preferredFps,
      nonBlackRatio: state.nonBlackRatio,
      archiveBytes: utf8Bytes(state.archiveText),
      dyCliViolations: state.dyCliViolations.slice(-20),
      openplay: { ...state.openplay },
      frameHash: state.frameHash,
      isBlank: state.isBlank,
      isFrozen: state.isFrozen,
      controlMode: state.controlMode,
      orientation: state.orientation,
      feedChrome: state.feedChrome,
      gameState: safeClone(state.gameState),
    };
  }

  // ---------- 3-Source Safe-Area Audit ----------
  const auditCanvas = document.createElement('canvas');
  auditCanvas.width = 160;
  auditCanvas.height = 160;
  const auditCtx = auditCanvas.getContext('2d', { willReadFrequently: true });

  function auditSafeArea() {
    const m = getSafeAreaMetrics();
    const cap = m.capsule;
    const capBottom = Math.max(m.top, cap.bottom + 4);
    const zones = [
      { id: 'capsule', name: '右上胶囊区', x1: cap.left, y1: 0, x2: m.width, y2: capBottom, pctThresh: 4 },
    ];
    if (m.top > 0) {
      zones.push({ id: 'top', name: '顶部状态栏/安全区', x1: m.left, y1: 0, x2: cap.left, y2: m.top, pctThresh: 6 });
    }
    if (m.left > 0) {
      zones.push({ id: 'left', name: '横屏左侧刘海区', x1: 0, y1: 0, x2: m.left, y2: m.height, pctThresh: 6 });
    }
    if (m.bottom > 0) {
      zones.push({ id: 'bottom', name: '底部信息流遮挡区', x1: m.left, y1: m.height - m.bottom, x2: m.width, y2: m.height, pctThresh: 6 });
    }
    if (m.right > 0) {
      zones.push({ id: 'right', name: '右侧互动栏遮挡区', x1: m.width - m.right, y1: Math.max(m.top, m.height - m.bottom - 280), x2: m.width, y2: m.height - m.bottom, pctThresh: 6 });
    }
    const collisions = [];

    // 1. DOM interactive controls
    for (const node of viewport.querySelectorAll('button, a, input, [role="button"], [data-interactive]')) {
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = node.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      for (const z of zones) {
        const ox = Math.max(0, Math.min(r.right, z.x2) - Math.max(r.left, z.x1));
        const oy = Math.max(0, Math.min(r.bottom, z.y2) - Math.max(r.top, z.y1));
        if (ox * oy > 36) {
          collisions.push({
            source: 'dom',
            zone: z.name,
            label: (node.textContent || node.getAttribute('aria-label') || node.tagName).trim().slice(0, 32),
            overlapPx: Math.round(ox * oy),
          });
        }
      }
    }

    // 2. Game-reported Canvas hitboxes via DouyinXiaozhan.reportHitBoxes([...])
    for (const hb of state.reportedHitBoxes) {
      const x1 = hb.x, y1 = hb.y, x2 = hb.x + hb.w, y2 = hb.y + hb.h;
      let hitCapsule = false;
      for (const z of zones) {
        if (z.id === 'top' && hitCapsule) continue;
        const ox = Math.max(0, Math.min(x2, z.x2) - Math.max(x1, z.x1));
        const oy = Math.max(0, Math.min(y2, z.y2) - Math.max(y1, z.y1));
        if (ox * oy > 36) {
          if (z.id === 'capsule') hitCapsule = true;
          collisions.push({ source: 'hitbox', zone: z.name, label: hb.label, overlapPx: Math.round(ox * oy) });
        }
      }
    }

    // 3. Automatic alpha pixel scan for transparent Canvas UI overlay layers (e.g. #ui-canvas)
    if (m.width > 0 && m.height > 0) {
      const canvases = listVisibleCanvases();
      for (const cv of canvases) {
        try {
          auditCtx.clearRect(0, 0, 160, 160);
          auditCtx.drawImage(cv, 0, 0, 160, 160);
          const pixels = auditCtx.getImageData(0, 0, 160, 160).data;
          let transparentCount = 0;
          const total = 160 * 160;
          for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 20) transparentCount++;
          if (transparentCount / total < 0.35) continue;
          for (const z of zones) {
            if (z.x2 <= z.x1 || z.y2 <= z.y1) continue;
            const px1 = Math.max(0, Math.floor((z.x1 / m.width) * 160));
            const py1 = Math.max(0, Math.floor((z.y1 / m.height) * 160));
            const px2 = Math.min(160, Math.ceil((z.x2 / m.width) * 160));
            const py2 = Math.min(160, Math.ceil((z.y2 / m.height) * 160));
            let uiPixels = 0, zTotal = 0;
            for (let py = py1; py < py2; py++) {
              for (let px = px1; px < px2; px++) {
                zTotal++;
                if (pixels[(py * 160 + px) * 4 + 3] > 48) uiPixels++;
              }
            }
            if (!zTotal) continue;
            const coveragePct = Math.round((uiPixels / zTotal) * 100);
            if (coveragePct >= z.pctThresh) {
              const zoneArea = (z.x2 - z.x1) * (z.y2 - z.y1);
              collisions.push({
                source: 'canvas-ui',
                zone: z.name,
                label: `画布 UI 像素侵入 (${coveragePct}%)`,
                overlapPx: Math.round((uiPixels / zTotal) * zoneArea),
                coveragePct,
              });
            }
          }
        } catch {}
      }
    }

    return { collisions, safeArea: m.safeArea, auditedSources: ['dom', 'hitbox', 'canvas-ui'] };
  }

  function rafLoop(ts) {
    if (state.lastRafTs > 0) {
      const dt = Math.min(250, ts - state.lastRafTs);
      state.frameTimes.push(dt);
      if (state.frameTimes.length > 60) state.frameTimes.shift();
      if (dt > 33.3) state.jankFrames++;
      if (state.lastInputTs > 0) {
        const lat = ts - state.lastInputTs;
        if (lat >= 0 && lat < 500) state.inputLatencyMs = lat;
        state.lastInputTs = 0;
      }
    }
    state.lastRafTs = ts;
    if (state.isHidden || document.hidden) {
      origRaf(rafLoop);
      return;
    }
    if (ts - state.lastMetricsEmit >= 500) {
      state.lastMetricsEmit = ts;
      const doPixel = ts - state.lastPixelSampleTs >= 1500;
      if (doPixel) state.lastPixelSampleTs = ts;
      const runSample = () => {
        const snap = doPixel ? sampleCanvasMetrics(false) : null;
        const metrics = buildMetricsSnapshot();
        state.allFps.push(metrics.fps);
        if (state.allFps.length > 120) state.allFps.shift();
        if (metrics.fps > 0 && metrics.fps < state.minFps) state.minFps = metrics.fps;
        if (snap) {
          state.lastCanvasSize = snap.canvasSize;
          metrics.canvasSize = snap.canvasSize;
          metrics.isBlank = snap.isBlank;
          metrics.isFrozen = snap.isFrozen;
          metrics.frameHash = snap.frameHash;
        } else {
          metrics.canvasSize = state.lastCanvasSize;
          metrics.isBlank = state.isBlank;
          metrics.isFrozen = state.isFrozen;
          metrics.frameHash = state.frameHash;
        }
        fpsPill.textContent = `${metrics.fps} FPS · ${metrics.frameMs}ms`;
        fpsPill.className = 'dy-fps-pill' + (metrics.fps >= 50 ? '' : metrics.fps >= 30 ? ' warn' : ' err');
        send('metrics', metrics);
      };
      if (typeof queueMicrotask === 'function') queueMicrotask(runSample);
      else setTimeout(runSample, 0);
    }
    origRaf(rafLoop);
  }
  origRaf(rafLoop);

  // ---------- Agent Action & Script Runner ----------
  const sleep = (ms) => new Promise(r => setTimeout(r, Math.max(0, Number(ms) || 0)));

  async function runAgentAction(act = {}) {
    const t0 = performance.now();
    const type = String(act.action || act.type || '');
    const norm = act.norm !== false;
    if (type === 'tap') {
      const id = Number(act.id ?? 0);
      touchDown(id, act.x ?? 0.5, act.y ?? 0.5, norm, false);
      await sleep(act.holdMs ?? 60);
      touchUp(id);
      return { ok: true, action: type, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'doubleTap') {
      for (let i = 0; i < 2; i++) {
        touchDown(0, act.x ?? 0.5, act.y ?? 0.5, norm, false);
        await sleep(50);
        touchUp(0);
        if (i === 0) await sleep(80);
      }
      return { ok: true, action: type, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'longPress') {
      const id = Number(act.id ?? 0);
      touchDown(id, act.x ?? 0.5, act.y ?? 0.5, norm, false);
      await sleep(act.durationMs ?? 650);
      touchUp(id);
      return { ok: true, action: type, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'swipe') {
      const id = Number(act.id ?? 0);
      const sx = Number(act.fromX ?? act.x1 ?? 0.5);
      const sy = Number(act.fromY ?? act.y1 ?? 0.72);
      const ex = Number(act.toX ?? act.x2 ?? 0.5);
      const ey = Number(act.toY ?? act.y2 ?? 0.28);
      const steps = Math.max(2, Math.min(40, Number(act.steps) || 12));
      const dur = Math.max(40, Number(act.durationMs) || 320);
      touchDown(id, sx, sy, norm, false);
      for (let i = 1; i <= steps; i++) {
        await sleep(dur / steps);
        const k = i / steps;
        touchMove(id, sx + (ex - sx) * k, sy + (ey - sy) * k, norm);
      }
      touchUp(id);
      return { ok: true, action: type, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'pinch') {
      const cx = Number(act.cx ?? 0.5);
      const cy = Number(act.cy ?? 0.5);
      const r0 = Number(act.startDist ?? 0.12);
      const r1 = Number(act.endDist ?? 0.34);
      const rot = ((Number(act.rotateDeg) || 0) * Math.PI) / 180;
      const steps = Math.max(3, Math.min(40, Number(act.steps) || 14));
      const dur = Math.max(60, Number(act.durationMs) || 450);
      const a0 = Number(act.angleRad) || 0;
      touchDown(0, cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0, true, false);
      touchDown(1, cx - Math.cos(a0) * r0, cy - Math.sin(a0) * r0, true, false);
      for (let i = 1; i <= steps; i++) {
        await sleep(dur / steps);
        const k = i / steps;
        const r = r0 + (r1 - r0) * k;
        const a = a0 + rot * k;
        touchMove(0, cx + Math.cos(a) * r, cy + Math.sin(a) * r, true);
        touchMove(1, cx - Math.cos(a) * r, cy - Math.sin(a) * r, true);
      }
      touchUp(0); touchUp(1);
      return { ok: true, action: type, maxMultiTouch: state.maxMultiTouch, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'rotate') {
      return runAgentAction({
        action: 'pinch', cx: act.cx ?? 0.5, cy: act.cy ?? 0.5,
        startDist: act.radius ?? 0.22, endDist: act.radius ?? 0.22,
        rotateDeg: act.deg ?? 90, steps: act.steps ?? 16, durationMs: act.durationMs ?? 500,
      });
    }
    if (type === 'multiTouch') {
      if (Array.isArray(act.steps)) {
        const sorted = [...act.steps].sort((a, b) => (Number(a.atMs) || 0) - (Number(b.atMs) || 0));
        let elapsed = 0;
        for (const st of sorted) {
          const waitMs = (Number(st.atMs) || 0) - elapsed;
          if (waitMs > 0) await sleep(waitMs);
          elapsed = Number(st.atMs) || elapsed;
          for (const tc of (st.touches || [])) {
            const id = Number(tc.id ?? 0);
            if (tc.action === 'down') touchDown(id, tc.x, tc.y, tc.norm !== false, !!tc.pinned);
            else if (tc.action === 'move') touchMove(id, tc.x, tc.y, tc.norm !== false);
            else if (tc.action === 'up') touchUp(id);
          }
        }
      } else {
        for (const tc of (act.touches || [])) {
          const id = Number(tc.id ?? 0);
          if (tc.action === 'down') touchDown(id, tc.x, tc.y, tc.norm !== false, !!tc.pinned);
          else if (tc.action === 'move') touchMove(id, tc.x, tc.y, tc.norm !== false);
          else if (tc.action === 'up') touchUp(id);
        }
      }
      return { ok: true, action: type, activeTouches: activeTouches.size, maxMultiTouch: state.maxMultiTouch, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'mouse') {
      dispatchMouse(act.op || 'click', act.x ?? 0.5, act.y ?? 0.5, norm, act.deltaY);
      return { ok: true, action: type, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'key') {
      const k = String(act.key || act.code || 'Space');
      if (act.op === 'down') dispatchKey('keydown', k);
      else if (act.op === 'up') dispatchKey('keyup', k);
      else { dispatchKey('keydown', k); await sleep(act.holdMs ?? 120); dispatchKey('keyup', k); }
      return { ok: true, action: type, key: k, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'wait') { await sleep(act.ms ?? 300); return { ok: true, action: type, ms: Math.round(performance.now() - t0) }; }
    if (type === 'snapshot') {
      const snap = sampleCanvasMetrics(act.includeImage !== false);
      return { ok: true, action: type, metrics: buildMetricsSnapshot(), frame: snap, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'assert') {
      const m = buildMetricsSnapshot();
      const failures = [];
      if (act.minFps != null && m.fps < Number(act.minFps)) failures.push(`fps ${m.fps} < ${act.minFps}`);
      if (act.maxErrors != null && m.errorCount > Number(act.maxErrors)) failures.push(`errors ${m.errorCount} > ${act.maxErrors}`);
      if (act.notBlank && m.isBlank) failures.push('canvas is blank');
      if (act.minTouches != null && m.maxMultiTouch < Number(act.minTouches)) failures.push(`maxMultiTouch ${m.maxMultiTouch} < ${act.minTouches}`);
      if (act.stateKey && !(act.stateKey in (m.gameState || {}))) failures.push(`missing gameState.${act.stateKey}`);
      return { ok: failures.length === 0, action: type, failures, metrics: m, ms: Math.round(performance.now() - t0) };
    }
    return { ok: false, action: type, error: 'unknown_action' };
  }

  // ---------- Project Mounting (ESM importmap + CommonJS + Lifecycle) ----------
  function resolveAssetUrl(ref, baseFile = '') {
    if (!ref || /^(https?:|data:|blob:|#)/i.test(ref)) return null;
    const key = resolveBundleKey(ref, baseFile);
    if (!key) return null;
    if (state.assetUrlCache.has(key)) return state.assetUrlCache.get(key);
    const val = state.files[key];
    if (typeof val === 'string' && val.startsWith('data:')) {
      state.assetUrlCache.set(key, val);
      return val;
    }
    const url = URL.createObjectURL(new Blob([val], { type: fileMime(key) }));
    state.blobUrls.push(url);
    state.assetUrlCache.set(key, url);
    return url;
  }

  function rewriteEsmImports(code, baseFile) {
    const mapRef = (spec) => {
      if (!spec || /^(https?:|data:|blob:|dy-mod\/)/i.test(spec)) return spec;
      const key = resolveBundleKey(spec, baseFile);
      return key ? `dy-mod/${key}` : spec;
    };
    let out = String(code || '');
    out = out.replace(/(\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?)(['"])([^'"]+)\2/g, (m, pre, q, spec) => `${pre}${q}${mapRef(spec)}${q}`);
    out = out.replace(/(\bimport\s*\(\s*)(['"])([^'"]+)\2(\s*\))/g, (m, pre, q, spec, post) => `${pre}${q}${mapRef(spec)}${q}${post}`);
    return out;
  }

  function injectEsmImportMap() {
    const imports = {};
    state.esmUrlMap.clear();
    for (const [k, v] of Object.entries(state.files)) {
      if (!/\.(js|mjs)$/i.test(k) || (typeof v === 'string' && v.startsWith('data:'))) continue;
      const rewritten = rewriteEsmImports(v, k);
      const url = URL.createObjectURL(new Blob([rewritten], { type: 'text/javascript' }));
      state.blobUrls.push(url);
      state.esmUrlMap.set(k, url);
      imports[`dy-mod/${k}`] = url;
    }
    if (!Object.keys(imports).length) return;
    const im = document.createElement('script');
    im.type = 'importmap';
    im.dataset.dyUser = 'importmap';
    im.textContent = JSON.stringify({ imports });
    document.head.append(im);
  }

  function cleanupProject() {
    clearAllTouches();
    closeSoftKeyboard(false);
    bannerAdEl.classList.remove('on');
    adOverlay.classList.remove('on');
    exitBanner.classList.remove('on');
    state.isHidden = false;
    for (const a of state.activeAudioEls) { try { a.pause(); } catch {} }
    state.activeAudioEls.clear();
    for (const ia of state.activeInnerAudios) { try { ia.destroy(); } catch {} }
    state.activeInnerAudios.clear();
    state.webglContexts.clear();
    for (const u of state.blobUrls) { try { URL.revokeObjectURL(u); } catch {} }
    state.blobUrls = [];
    state.assetBytesCache.clear();
    state.assetUrlCache.clear();
    state.lastPixelSampleTs = 0;
    state.lastCanvasSize = '0×0';
    for (const s of document.querySelectorAll('script[data-dy-user], style[data-dy-user], link[data-dy-user]')) s.remove();
    viewport.textContent = '';
    primaryCanvas = null;
    state.esmUrlMap.clear();
    state.cjsRegistry.clear();
    state.cjsCache.clear();
    state.subpackages = [];
    state.loadedSubpkgs.clear();
    state.gameState = {};
    state.reportedHitBoxes = [];
    state.errorCount = 0;
    state.gestureConflicts = 0;
    state.coldStartAdViolation = false;
    state.dyCliViolations = [];
    state.feedReady = false;
    state.feedReadyMs = 0;
    state.preferredFps = 0;
    state.platformBtnVisible = true;
    state.lastUserRafTs = 0;
    state.didUseRafBeforeHide = false;
    state.openplay = { feed_only: false, customDetailEntryButton: false, feedOrientation: null, deviceOrientation: null, feedEntry: '', detailEntry: '' };
    feedLoading.classList.remove('on');
    state.frameTimes = [];
    state.allFps = [];
    state.minFps = 999;
    state.jankFrames = 0;
    state.maxMultiTouch = 0;
    state.prevFrameHash = '';
    state.frozenTicks = 0;
    state.isBlank = false;
    state.isFrozen = false;
    state.nonBlackRatio = 1;
    state.warnedAndroidCanvasApis.clear();
    state.mountedHtmlEntry = '';
    isGameJsMode = false;
    warnedDomInGameJs = false;
    for (const k of Object.keys(state.listeners)) state.listeners[k].clear();
  }

  function runBlobScript(code, label, isModule = false, existingBlobUrl = '') {
    return new Promise((resolve) => {
      let url = existingBlobUrl;
      if (!url) {
        const finalCode = isModule ? rewriteEsmImports(code, label) : String(code || '');
        url = URL.createObjectURL(new Blob([finalCode], { type: 'text/javascript' }));
        state.blobUrls.push(url);
      }
      const sc = document.createElement('script');
      if (isModule) sc.type = 'module';
      sc.src = url;
      sc.dataset.dyUser = label || 'user.js';
      sc.onload = () => resolve();
      sc.onerror = () => { emitConsole('error', [`Failed to execute ${label}`]); resolve(); };
      document.body.append(sc);
    });
  }

  async function fireLifecycleEvents() {
    simReadyState = 'interactive';
    try { document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true })); } catch {}
    simReadyState = 'complete';
    try { document.dispatchEvent(new Event('readystatechange')); } catch {}
    try { window.dispatchEvent(new Event('load')); } catch {}
  }

  async function mountProject(files, opts = {}) {
    const seq = ++state.runSeq;
    state.bootStartMs = performance.now();
    cleanupProject();
    state.files = {};
    for (const [k, v] of Object.entries(files || {})) state.files[normPath(k)] = v;

    // Reset onload so we don't fire stale handlers
    try { window.onload = null; } catch {}

    installAssetInterceptors();
    installSdk();
    syncChrome();

    // Parse openplay.json / manifest.json / game.json for official Xiaozhan config
    const cfgFile = 'openplay.json' in state.files ? 'openplay.json' : ('manifest.json' in state.files ? 'manifest.json' : ('game.json' in state.files ? 'game.json' : ''));
    if (cfgFile) {
      try {
        const cfg = JSON.parse(String(state.files[cfgFile] || '{}'));
        const subs = Array.isArray(cfg.subPackages) ? cfg.subPackages : (Array.isArray(cfg.subpackages) ? cfg.subpackages : null);
        if (subs) state.subpackages = subs;
        state.openplay = {
          feed_only: !!cfg.feed_only,
          customDetailEntryButton: !!cfg.customDetailEntryButton,
          feedOrientation: cfg.feedOrientation || cfg.deviceOrientation || null,
          deviceOrientation: cfg.deviceOrientation || null,
          feedEntry: cfg.feedEntry || '',
          detailEntry: cfg.detailEntry || '',
        };
        if (state.openplay.feed_only) state.scene = 'feed';
        else if (opts.preserveScene) { /* keep caller-selected scene (e.g. coldStartDetail) */ }
        const wantOrient = state.scene === 'feed'
          ? (state.openplay.feedOrientation || state.orientation)
          : (state.openplay.deviceOrientation || state.orientation);
        if (wantOrient === 'landscape' || wantOrient === 'portrait') {
          state.orientation = wantOrient;
        }
        syncChrome();
        send('sceneChanged', { scene: state.scene, orientation: state.orientation, openplay: state.openplay });
      } catch {}
    }
    if ('game.json' in state.files && cfgFile !== 'game.json') {
      try {
        const gcfg = JSON.parse(String(state.files['game.json'] || '{}'));
        const gsubs = Array.isArray(gcfg.subPackages) ? gcfg.subPackages : (Array.isArray(gcfg.subpackages) ? gcfg.subpackages : null);
        if (gsubs) state.subpackages = gsubs;
      } catch {}
    }

    const usesDySdk = 'openplay.json' in state.files || Object.entries(state.files).some(([k, v]) => /\.(js|mjs|html?)$/i.test(k) && typeof v === 'string' && !v.startsWith('data:') && /\bdy\.(deferFeedReady|onLifecycleChange|saveArchive|loadArchive|watchSafeArea)\b/.test(v));
    if (usesDySdk && state.scene === 'feed' && state.feedChrome && state.device.platform !== 'pc') {
      feedLoading.classList.add('on');
      setTimeout(() => { if (!state.feedReady) window.__dyDismissFeedLoading?.(); }, 2500);
    }

    const detailHtmlCand = state.scene === 'detail' && state.openplay.detailEntry && /\.html?$/i.test(state.openplay.detailEntry)
      ? resolveBundleKey(state.openplay.detailEntry)
      : null;
    const feedHtmlCand = state.scene === 'feed' && state.openplay.feedEntry && /\.html?$/i.test(state.openplay.feedEntry)
      ? resolveBundleKey(state.openplay.feedEntry)
      : null;
    const htmlEntry = detailHtmlCand || feedHtmlCand || ('index.html' in state.files
      ? 'index.html'
      : Object.keys(state.files).find(k => k.toLowerCase().endsWith('.html')));
    state.mountedHtmlEntry = htmlEntry || '';

    simReadyState = 'loading';

    if (htmlEntry) {
      const doc = new DOMParser().parseFromString(String(state.files[htmlEntry] || ''), 'text/html');
      const scripts = [];
      let hasModule = false;

      for (const st of doc.querySelectorAll('style')) {
        const s = document.createElement('style');
        s.dataset.dyUser = 'inline';
        s.textContent = rewriteCssUrls(st.textContent || '', htmlEntry);
        document.head.append(s);
      }
      for (const lk of doc.querySelectorAll('link[rel="stylesheet"]')) {
        const href = lk.getAttribute('href') || '';
        if (href.startsWith('/')) checkAbsoluteLocalPath(href, htmlEntry);
        const key = resolveBundleKey(href, htmlEntry);
        if (key) {
          const s = document.createElement('style');
          s.dataset.dyUser = key;
          s.textContent = rewriteCssUrls(String(state.files[key] || ''), key);
          document.head.append(s);
        } else if (/^https?:/i.test(href)) {
          emitConsole('warn', [`Blocked external stylesheet in sandbox: ${href}`]);
        }
      }
      for (const sc of doc.querySelectorAll('script')) {
        const src = sc.getAttribute('src') || '';
        const isModule = (sc.getAttribute('type') || '').toLowerCase() === 'module';
        if (isModule) hasModule = true;
        if (src) {
          if (/douyin-interact-bridge-sdk(\.min)?\.js/i.test(src) && !resolveBundleKey(src, htmlEntry)) {
            continue; // Satisfied by built-in local window.dy SDK 3.0 runtime
          }
          if (src.startsWith('/')) checkAbsoluteLocalPath(src, htmlEntry);
          const key = resolveBundleKey(src, htmlEntry);
          if (key) scripts.push({ code: state.files[key], label: key, isModule });
          else if (/^https?:/i.test(src)) {
            recordCliViolation('h5.runtime-network', `沙箱拦截外部脚本 CDN: ${src}`);
            emitConsole('warn', [`Blocked external script in sandbox: ${src}`]);
          }
        } else {
          scripts.push({ code: sc.textContent || '', label: htmlEntry, isModule });
        }
        sc.remove();
      }
      if (hasModule) injectEsmImportMap();
      for (const node of doc.body.querySelectorAll('img, audio, video, source')) {
        const src = node.getAttribute('src');
        if (src && src.startsWith('/')) checkAbsoluteLocalPath(src, htmlEntry);
        const resolved = resolveAssetUrl(src, htmlEntry);
        if (resolved) node.setAttribute('src', resolved);
      }
      for (const ch of [...doc.body.childNodes]) {
        viewport.append(document.importNode(ch, true));
      }
      for (const sc of scripts) {
        if (seq !== state.runSeq) return;
        const url = sc.isModule && sc.label in state.files ? (state.esmUrlMap.get(sc.label) || '') : '';
        await runBlobScript(sc.code, sc.label, sc.isModule, url);
      }
      if (state.scene === 'detail' && state.openplay.detailEntry && /\.m?js$/i.test(state.openplay.detailEntry)) {
        const entryKey = resolveBundleKey(state.openplay.detailEntry);
        if (entryKey && !state.loadedSubpkgs.has(entryKey) && seq === state.runSeq) {
          state.loadedSubpkgs.add(entryKey);
          await runBlobScript(state.files[entryKey], entryKey, /\.mjs$/i.test(entryKey));
        }
      }
      await fireLifecycleEvents();
    } else if ('game.js' in state.files) {
      isGameJsMode = true;
      // Pre-register all JS helper modules for CommonJS require()
      for (const [k, v] of Object.entries(state.files)) {
        if (k === 'game.js' || !/\.js$/i.test(k) || (typeof v === 'string' && v.startsWith('data:'))) continue;
        const wrapped = `window.__dyRegisterCjs(${JSON.stringify(k)}, function(require, module, exports){\n${v}\n});`;
        await runBlobScript(wrapped, `cjs:${k}`);
      }
      window.tt.createCanvas();
      await runBlobScript(state.files['game.js'], 'game.js');
      await fireLifecycleEvents();
    } else {
      simReadyState = 'complete';
      showToast({ title: '未找到 index.html 或 game.js 入口文件', duration: 4000 });
    }

    state.bootMs = performance.now() - state.bootStartMs;
    primaryCanvas = findPrimaryCanvas();
    window.__dyFireReady?.();
    emitStorage();
    send('archive', { text: state.archiveText, bytes: utf8Bytes(state.archiveText) });
    send('booted', { bootMs: Math.round(state.bootMs), entry: htmlEntry || ('game.js' in state.files ? 'game.js' : '') });
  }

  // ---------- Inbound Host Messages ----------
  window.addEventListener('message', async (e) => {
    const m = e.data;
    if (!m || m.__dyHost !== 1) return;
    if (m.cmd === 'boot') {
      sessionToken = String(m.token || '');
      if (m.device) state.device = m.device;
      if (m.orientation) state.orientation = m.orientation;
      if (m.controlMode) state.controlMode = m.controlMode;
      if (typeof m.feedChrome === 'boolean') state.feedChrome = m.feedChrome;
      if (typeof m.safeOverlay === 'boolean') state.safeOverlay = m.safeOverlay;
      if (typeof m.vpad === 'boolean') state.vpad = m.vpad;
      if (typeof m.pinchLock === 'boolean') state.pinchLock = m.pinchLock;
      if (typeof m.pinMode === 'boolean') state.pinMode = m.pinMode;
      if (m.env && typeof m.env === 'object') state.env = { ...state.env, ...m.env };
      if (m.initialStorage && typeof m.initialStorage === 'object') {
        if (Array.isArray(m.initialStorage.tt)) {
          state.store.clear();
          for (const it of m.initialStorage.tt) {
            const type = it?.type === 'json' ? 'json' : 'string';
            state.store.set(String(it.key), { type, raw: String(it.value ?? '') });
          }
        }
        if (Array.isArray(m.initialStorage.ls)) {
          state.lsStore.clear();
          for (const it of m.initialStorage.ls) state.lsStore.set(String(it.key), String(it.value ?? ''));
        }
        if (typeof m.initialStorage.archive === 'string') {
          state.archiveText = m.initialStorage.archive;
        }
      }
      state.scene = m.scene === 'detail' ? 'detail' : (m.feedChrome === false ? 'detail' : 'feed');
      syncChrome();
      await mountProject(m.files || {});
      return;
    }
    if (!sessionToken || m.token !== sessionToken) return;
    if (m.cmd === 'reload') await mountProject(m.files || state.files);
    else if (m.cmd === 'setDevice') { state.device = m.device; syncChrome(true); }
    else if (m.cmd === 'setOrientation') { state.orientation = m.orientation === 'landscape' ? 'landscape' : 'portrait'; syncChrome(true); }
    else if (m.cmd === 'setMode') {
      state.controlMode = m.controlMode || 'multitouch';
      if (typeof m.pinchLock === 'boolean') state.pinchLock = m.pinchLock;
      if (typeof m.pinMode === 'boolean') state.pinMode = m.pinMode;
      syncChrome();
    } else if (m.cmd === 'setFeedChrome') {
      state.feedChrome = !!m.enabled;
      if (!state.feedChrome) state.scene = 'detail';
      else if (!state.openplay.feed_only) state.scene = 'feed';
      syncChrome(true);
    } else if (m.cmd === 'setScene') {
      if (m.scene === 'detail') window.dy?.enterDetail?.();
      else window.dy?.exitDetail?.();
    } else if (m.cmd === 'archiveOp') {
      if (m.op === 'clear') state.archiveText = '';
      else if (m.op === 'set') state.archiveText = String(m.text ?? '').slice(0, ARCHIVE_MAX_BYTES);
      send('archive', { text: state.archiveText, bytes: utf8Bytes(state.archiveText) });
    } else if (m.cmd === 'setSafeOverlay') { state.safeOverlay = !!m.enabled; syncChrome(); }
    else if (m.cmd === 'setVpad') { state.vpad = !!m.enabled; if (!state.vpad) { heldVKeys.clear(); syncVpadStickFromKeys(); } syncChrome(); }
    else if (m.cmd === 'setRecording') { state.recording = !!m.enabled; }
    else if (m.cmd === 'clearPinned') { clearAllTouches(); }
    else if (m.cmd === 'setEnv') {
      const prevNet = state.env.network;
      const prevSdk = state.env.sdkMode;
      state.env = { ...state.env, ...(m.env || {}) };
      if (prevSdk !== state.env.sdkMode) {
        installSdk();
      }
      if (prevNet !== state.env.network) {
        const payload = { isConnected: state.env.network !== 'none', networkType: state.env.network };
        for (const fn of state.listeners.networkStatus) { try { fn(payload); } catch {} }
      }
    } else if (m.cmd === 'triggerLifecycle') {
      triggerLifecycle(m.lifecycleType);
    } else if (m.cmd === 'setSensor') {
      Object.assign(state.sensors, m.sensor || {});
      for (const fn of state.listeners.accel) { try { fn({ x: state.sensors.ax, y: state.sensors.ay, z: state.sensors.az }); } catch {} }
      for (const fn of state.listeners.gyro) { try { fn({ x: state.sensors.alpha, y: state.sensors.beta, z: state.sensors.gamma }); } catch {} }
    } else if (m.cmd === 'toggleKeyboard') {
      if (m.open === true || (m.open === undefined && state.keyboardHeight === 0)) openSoftKeyboard({});
      else closeSoftKeyboard(false);
    } else if (m.cmd === 'storageOp') {
      if (m.bucket === 'localStorage') {
        if (m.op === 'set') state.lsStore.set(String(m.key), String(m.value ?? ''));
        else if (m.op === 'remove') state.lsStore.delete(String(m.key));
        else if (m.op === 'clear') state.lsStore.clear();
      } else {
        if (m.op === 'set') {
          const type = m.valueType === 'json' ? 'json' : 'string';
          state.store.set(String(m.key), { type, raw: String(m.value ?? '') });
        } else if (m.op === 'remove') state.store.delete(String(m.key));
        else if (m.op === 'clear') {
          state.store.clear();
          if (m.bucket === 'all') state.lsStore.clear();
        }
      }
      emitStorage();
    } else if (m.cmd === 'cameraResult') {
      const entry = pendingCamera.get(m.reqId);
      if (entry) { pendingCamera.delete(m.reqId); clearTimeout(entry.timer); entry.resolve(m); }
    } else if (m.cmd === 'captureFrame') {
      send('rpcReply', { reqId: m.reqId, ok: true, result: { ...sampleCanvasMetrics(true), metrics: buildMetricsSnapshot() } });
    } else if (m.cmd === 'captureFirstScreen') {
      send('rpcReply', { reqId: m.reqId, ok: true, result: captureFirstScreenPng() });
    } else if (m.cmd === 'coldStartDetail') {
      state.scene = 'detail';
      await mountProject(m.files || state.files, { preserveScene: true });
      send('rpcReply', { reqId: m.reqId, ok: true, result: { scene: state.scene, orientation: state.orientation, errorCount: state.errorCount } });
    } else if (m.cmd === 'getCompliance') {
      send('rpcReply', { reqId: m.reqId, ok: true, result: auditSafeArea() });
    } else if (m.cmd === 'agentAction') {
      try {
        const res = await runAgentAction(m.action || {});
        send('rpcReply', { reqId: m.reqId, ok: res.ok !== false, result: res });
      } catch (err) {
        send('rpcReply', { reqId: m.reqId, ok: false, error: err?.message || String(err) });
      }
    } else if (m.cmd === 'agentScript') {
      const steps = Array.isArray(m.steps) ? m.steps : [];
      const results = [];
      let allOk = true;
      for (let i = 0; i < steps.length; i++) {
        const beforeHash = sampleCanvasMetrics(false).frameHash;
        const r = await runAgentAction(steps[i]);
        const afterHash = sampleCanvasMetrics(false).frameHash;
        results.push({ step: i, ...r, beforeHash, afterHash, frameChanged: beforeHash !== afterHash });
        if (r.ok === false) { allOk = false; if (m.stopOnFail !== false) break; }
      }
      send('rpcReply', { reqId: m.reqId, ok: allOk, result: { ok: allOk, results, metrics: buildMetricsSnapshot() } });
    }
  });

  syncChrome();
  send('ready', {});
})();
