/* WebIDE Mobile Telegram Mini App Sandbox Runtime (Bot API 9.0)
 * Architecture inspired by tma.js (mockTelegramEnv), tma-devkit (event bridge),
 * and TMA-Studio (mobile sheet/expanded/fullscreen chrome & native buttons).
 * Strictly zero eval / zero dynamic Function / zero CDN / safe DOM APIs only. */
(function () {
  'use strict';

  const shell = document.getElementById('tg-shell');
  let sessionToken = '';

  const DEFAULT_THEME = {
    bg_color: '#ffffff',
    text_color: '#000000',
    hint_color: '#999999',
    link_color: '#2481cc',
    button_color: '#2481cc',
    button_text_color: '#ffffff',
    secondary_bg_color: '#efeff3',
    header_bg_color: '#ffffff',
    bottom_bar_bg_color: '#f4f4f5',
    accent_text_color: '#2481cc',
    section_bg_color: '#ffffff',
    section_header_text_color: '#6d6d71',
    subtitle_text_color: '#999999',
    destructive_text_color: '#ff3b30',
    section_separator_color: '#e5e5ea',
  };

  const state = {
    files: {},
    device: { id: 'iphone15', name: 'iPhone 15 Pro', width: 393, height: 852, notch: 'island', platform: 'ios' },
    mode: 'expanded', // compact | expanded | fullscreen
    colorScheme: 'light',
    themeParams: { ...DEFAULT_THEME },
    initData: '',
    initDataUnsafe: {},
    safeOverlay: false,
    keyboardOpen: false,
    headerColor: '',
    bgColor: '',
    bottomBarColor: '',
    closingConfirmation: false,
    verticalSwipes: true,
    orientationLocked: false,
    clipboard: 'https://t.me/WebIDEDemoBot',
    appTitle: 'Mini App',
    events: new Map(), // eventName -> Set<fn>
    stores: {
      cloud: new Map(),
      device: new Map(),
      secure: new Map(),
    },
    mainBtn: {
      text: 'CONTINUE', color: '#2481cc', textColor: '#ffffff',
      isVisible: false, isActive: true, isProgressVisible: false, hasShineEffect: false,
      clicks: new Set(),
    },
    secBtn: {
      text: 'CANCEL', color: '#efeff3', textColor: '#2481cc',
      isVisible: false, isActive: true, isProgressVisible: false, hasShineEffect: false, position: 'left',
      clicks: new Set(),
    },
    backBtn: { isVisible: false, clicks: new Set() },
    settingsBtn: { isVisible: false, clicks: new Set() },
    biometric: {
      isInited: false, isBiometricAvailable: true, biometricType: 'face',
      isAccessRequested: false, isAccessGranted: false, isBiometricTokenSaved: false,
      deviceId: 'sim-device-001', token: '',
    },
    runSeq: 0,
    blobUrls: [],
  };

  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
  };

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
      window.parent.postMessage({ __tgSandbox: 1, token: sessionToken, type, payload }, '*');
    } catch {}
  }

  let camReqSeq = 0;
  const pendingCamera = new Map();
  function requestHostCamera(mode = 'qr', facing = 'environment', title = '') {
    const reqId = ++camReqSeq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingCamera.delete(reqId);
        resolve({ ok: false, error: 'timeout' });
      }, 120000);
      pendingCamera.set(reqId, { resolve, timer });
      send('requestCamera', { reqId, mode, facing, title });
    });
  }

  function logEvent(name, data) {
    send('event', { name, data: safeClone(data), time: Date.now() });
  }

  function safeClone(val, depth = 0, seen = new WeakSet()) {
    if (depth > 6 || val === null || val === undefined) return val;
    const t = typeof val;
    if (t === 'string' || t === 'number' || t === 'boolean') return val;
    if (t === 'function') return '[Function]';
    if (val instanceof Error) return val.message || String(val);
    if (seen.has(val)) return '[Circular]';
    seen.add(val);
    if (Array.isArray(val)) return val.slice(0, 100).map(x => safeClone(x, depth + 1, seen));
    const o = {};
    for (const k of Object.keys(val).slice(0, 80)) o[k] = safeClone(val[k], depth + 1, seen);
    return o;
  }

  function emitConsole(level, args) {
    const text = args.map(a => {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.stack || a.message;
      try { return JSON.stringify(safeClone(a)); } catch { return String(a); }
    }).join(' ');
    send('console', { level, text, time: Date.now() });
  }

  const origConsole = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  };
  console.log = (...a) => { origConsole.log(...a); emitConsole('log', a); };
  console.info = (...a) => { origConsole.info(...a); emitConsole('info', a); };
  console.warn = (...a) => { origConsole.warn(...a); emitConsole('warn', a); };
  console.error = (...a) => { origConsole.error(...a); emitConsole('error', a); };
  window.addEventListener('error', (e) => {
    emitConsole('error', [`${e.message || 'Error'} (${e.filename || 'inline'}:${e.lineno || 0})`]);
  });
  window.addEventListener('unhandledrejection', (e) => {
    emitConsole('error', ['Unhandled Promise Rejection:', e.reason?.message || String(e.reason)]);
  });

  function normPath(p) {
    const parts = [];
    for (const seg of String(p || '').replace(/\\/g, '/').split('?')[0].split('#')[0].split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    return parts.join('/');
  }

  function resolveRel(base, rel) {
    const s = String(rel || '').trim();
    if (/^(https?:|data:|blob:)/i.test(s)) return s;
    if (s.startsWith('/')) return normPath(s);
    const dir = base ? normPath(base).split('/').slice(0, -1).join('/') : '';
    return normPath((dir ? dir + '/' : '') + s);
  }

  function resolveAsset(src, baseFile) {
    const s = String(src || '').trim();
    if (!s || /^(https?:|data:|blob:)/i.test(s)) return s;
    const p = resolveRel(baseFile, s);
    if (p in state.files) {
      const val = state.files[p];
      if (typeof val === 'string') {
        if (val.startsWith('data:')) return val;
        if (p.endsWith('.svg')) return 'data:image/svg+xml;utf8,' + encodeURIComponent(val);
      }
    }
    return s;
  }

  // ---------- Mobile Chrome DOM ----------
  const chatBg = el('div', 'tg-chat-bg');
  chatBg.append(
    el('div', 'tg-chat-bubble', '👋 Welcome to Mobile Telegram Mini App Sandbox'),
    el('div', 'tg-chat-bubble out', '/start'),
    el('div', 'tg-chat-bubble', 'Tap the menu button below to launch the Mini App in Compact, Expanded, or Fullscreen 8.0 mode.'),
  );

  const statusBar = el('div', 'tg-status notch-island');
  const statusTime = el('span', '', '09:41');
  const statusCutout = el('div', 'tg-status-cutout');
  const statusRight = el('div', 'tg-status-right');
  const sig = svgEl('svg', { width: 15, height: 11, viewBox: '0 0 15 11', fill: 'currentColor' }, statusRight);
  svgEl('rect', { x: 0, y: 7, width: 2.5, height: 4, rx: 0.7 }, sig);
  svgEl('rect', { x: 4, y: 5, width: 2.5, height: 6, rx: 0.7 }, sig);
  svgEl('rect', { x: 8, y: 2.5, width: 2.5, height: 8.5, rx: 0.7 }, sig);
  svgEl('rect', { x: 12, y: 0, width: 2.5, height: 11, rx: 0.7 }, sig);
  const bat = svgEl('svg', { width: 20, height: 10, viewBox: '0 0 22 11', fill: 'none' }, statusRight);
  svgEl('rect', { x: 0.5, y: 0.5, width: 18, height: 10, rx: 2.2, stroke: 'currentColor' }, bat);
  svgEl('rect', { x: 2.2, y: 2.2, width: 13.5, height: 6.6, rx: 1, fill: 'currentColor' }, bat);
  svgEl('rect', { x: 19.8, y: 3.3, width: 1.6, height: 4.4, rx: 0.8, fill: 'currentColor' }, bat);
  statusBar.append(statusTime, statusCutout, statusRight);

  const sheetFrame = el('div', 'tg-sheet-frame');
  const grabber = el('div', 'tg-grabber');
  grabber.appendChild(el('i'));

  const header = el('div', 'tg-header');
  const leftPill = el('div', 'tg-hdr-pill');
  const backBtn = el('button', 'tg-hdr-btn', '‹');
  backBtn.type = 'button';
  backBtn.title = 'Back';
  backBtn.hidden = true;
  backBtn.onclick = () => {
    logEvent('backButtonClicked', {});
    fireEvent('backButtonClicked');
    for (const fn of state.backBtn.clicks) try { fn(); } catch (e) { console.error(e); }
  };
  const closeBtn = el('button', 'tg-hdr-btn', '✕');
  closeBtn.type = 'button';
  closeBtn.title = 'Close Mini App';
  closeBtn.onclick = () => webApp.close();
  leftPill.append(backBtn, closeBtn);

  const hdrMid = el('div', 'tg-hdr-mid');
  const hdrTitle = el('div', 'tg-hdr-title', state.appTitle);
  const hdrSub = el('div', 'tg-hdr-sub', 'mini app');
  hdrMid.append(hdrTitle, hdrSub);

  const rightPill = el('div', 'tg-hdr-pill');
  const settingsBtn = el('button', 'tg-hdr-btn', '⚙');
  settingsBtn.type = 'button';
  settingsBtn.title = 'Settings';
  settingsBtn.hidden = true;
  settingsBtn.onclick = () => {
    logEvent('settingsButtonClicked', {});
    fireEvent('settingsButtonClicked');
    for (const fn of state.settingsBtn.clicks) try { fn(); } catch (e) { console.error(e); }
  };
  const moreBtn = el('button', 'tg-hdr-btn', '⋮');
  moreBtn.type = 'button';
  moreBtn.title = 'More';
  moreBtn.onclick = () => {
    showPopup({
      title: state.appTitle,
      message: `Mode: ${state.mode} · Platform: ${state.device.platform} · API v9.0`,
      buttons: [
        { id: 'reload', type: 'default', text: 'Reload App' },
        { id: 'fs', type: 'default', text: state.mode === 'fullscreen' ? 'Exit Fullscreen' : 'Fullscreen 8.0' },
        { id: 'close', type: 'cancel' },
      ],
    }, (id) => {
      if (id === 'reload') send('requestReload', {});
      else if (id === 'fs') setMode(state.mode === 'fullscreen' ? 'expanded' : 'fullscreen');
    });
  };
  rightPill.append(settingsBtn, moreBtn);
  header.append(leftPill, hdrMid, rightPill);

  const appWrap = el('div', 'tg-app-wrap');
  const bottomBar = el('div', 'tg-bottom-bar pos-left');
  bottomBar.hidden = true;
  const mainBtnEl = el('button', 'tg-native-btn');
  mainBtnEl.type = 'button';
  mainBtnEl.onclick = () => {
    if (!state.mainBtn.isActive || state.mainBtn.isProgressVisible) return;
    logEvent('mainButtonClicked', {});
    fireEvent('mainButtonClicked');
    for (const fn of state.mainBtn.clicks) try { fn(); } catch (e) { console.error(e); }
  };
  const secBtnEl = el('button', 'tg-native-btn');
  secBtnEl.type = 'button';
  secBtnEl.onclick = () => {
    if (!state.secBtn.isActive || state.secBtn.isProgressVisible) return;
    logEvent('secondaryButtonClicked', {});
    fireEvent('secondaryButtonClicked');
    for (const fn of state.secBtn.clicks) try { fn(); } catch (e) { console.error(e); }
  };
  bottomBar.append(secBtnEl, mainBtnEl);

  const keyboardEl = el('div', 'tg-keyboard');
  keyboardEl.hidden = true;
  const kbRows = el('div', 'tg-kb-rows');
  for (const rowKeys of ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']) {
    const r = el('div', 'tg-kb-row');
    for (const ch of rowKeys) r.appendChild(el('span', 'tg-kb-key', ch));
    kbRows.appendChild(r);
  }
  keyboardEl.append(el('span', '', 'Simulated Mobile Soft Keyboard'), kbRows);

  const homeInd = el('div', 'tg-home-ind');
  homeInd.appendChild(el('i'));

  const safeOverlayEl = el('div', 'tg-safe-overlay');
  safeOverlayEl.hidden = true;

  sheetFrame.append(grabber, header, appWrap, bottomBar, keyboardEl, homeInd);
  shell.append(chatBg, statusBar, sheetFrame, safeOverlayEl);

  function updateClock() {
    const d = new Date();
    statusTime.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  updateClock();
  setInterval(updateClock, 30000);

  // ---------- Theme, Insets & Viewport ----------
  function computeInsets() {
    const notch = state.device.notch || 'island';
    const sysTop = state.mode === 'fullscreen' ? (notch === 'island' ? 50 : notch === 'punch' ? 32 : 24) : 0;
    const sysBot = state.keyboardOpen ? 0 : (notch === 'none' ? 0 : 20);
    const contentTop = state.mode === 'fullscreen' ? 44 : 0;
    const contentBot = 0;
    return {
      safe: { top: sysTop, bottom: sysBot, left: 0, right: 0 },
      content: { top: contentTop, bottom: contentBot, left: 0, right: 0 },
    };
  }

  function applyThemeCss() {
    const r = document.documentElement.style;
    r.setProperty('--tg-color-scheme', state.colorScheme);
    for (const [k, v] of Object.entries(state.themeParams)) {
      r.setProperty(`--tg-theme-${k.replace(/_/g, '-')}`, v);
    }
    const hCol = state.headerColor === 'bg_color' ? state.themeParams.bg_color
      : state.headerColor === 'secondary_bg_color' ? state.themeParams.secondary_bg_color
      : (state.headerColor || state.themeParams.header_bg_color || state.themeParams.bg_color);
    const bCol = state.bgColor === 'bg_color' ? state.themeParams.bg_color
      : state.bgColor === 'secondary_bg_color' ? state.themeParams.secondary_bg_color
      : (state.bgColor || state.themeParams.bg_color);
    const botCol = state.bottomBarColor || state.themeParams.bottom_bar_bg_color || state.themeParams.secondary_bg_color;
    header.style.background = state.mode === 'fullscreen' ? 'transparent' : hCol;
    grabber.style.background = hCol;
    appWrap.style.background = bCol;
    bottomBar.style.background = botCol;
    homeInd.style.background = botCol;
  }

  function syncViewportVars(isStateChanged = false) {
    const h = appWrap.clientHeight || Math.max(200, (state.device.height || 852) - 120);
    const stableH = state.keyboardOpen ? h + 220 : h;
    const insets = computeInsets();
    const r = document.documentElement.style;
    r.setProperty('--tg-viewport-height', `${h}px`);
    r.setProperty('--tg-viewport-stable-height', `${stableH}px`);
    for (const side of ['top', 'bottom', 'left', 'right']) {
      r.setProperty(`--tg-safe-area-inset-${side}`, `${insets.safe[side]}px`);
      r.setProperty(`--tg-content-safe-area-inset-${side}`, `${insets.content[side]}px`);
    }
    webApp.viewportHeight = h;
    webApp.viewportStableHeight = stableH;
    webApp.safeAreaInset = insets.safe;
    webApp.contentSafeAreaInset = insets.content;
    renderSafeOverlay(insets);
    if (isStateChanged) {
      fireEvent('viewportChanged', { isStateStable: !state.keyboardOpen });
      fireEvent('safeAreaChanged');
      fireEvent('contentSafeAreaChanged');
    }
  }

  function renderSafeOverlay(insets) {
    safeOverlayEl.hidden = !state.safeOverlay;
    if (!state.safeOverlay) return;
    safeOverlayEl.textContent = '';
    if (insets.safe.top > 0) {
      const b = el('div', 'tg-safe-band sys', `safeAreaInset.top: ${insets.safe.top}px`);
      b.style.top = '0px';
      b.style.height = `${insets.safe.top}px`;
      safeOverlayEl.appendChild(b);
    }
    if (insets.content.top > 0) {
      const b = el('div', 'tg-safe-band content', `contentSafeAreaInset.top: ${insets.content.top}px`);
      b.style.top = `${insets.safe.top}px`;
      b.style.height = `${insets.content.top}px`;
      safeOverlayEl.appendChild(b);
    }
    if (insets.safe.bottom > 0) {
      const b = el('div', 'tg-safe-band sys', `safeAreaInset.bottom: ${insets.safe.bottom}px`);
      b.style.bottom = '0px';
      b.style.height = `${insets.safe.bottom}px`;
      safeOverlayEl.appendChild(b);
    }
  }

  function applyDevice(dev) {
    if (dev && typeof dev === 'object') state.device = { ...state.device, ...dev };
    statusBar.className = 'tg-status notch-' + (state.device.notch || 'island');
    header.classList.toggle('android', state.device.platform === 'android');
    homeInd.hidden = state.device.notch === 'none' || state.keyboardOpen;
    webApp.platform = state.device.platform || 'ios';
    syncViewportVars(true);
  }

  function setMode(mode) {
    const next = ['compact', 'expanded', 'fullscreen'].includes(mode) ? mode : 'expanded';
    const wasFs = state.mode === 'fullscreen';
    state.mode = next;
    shell.className = `mode-${next}`;
    chatBg.hidden = next !== 'compact';
    webApp.isExpanded = next !== 'compact';
    webApp.isFullscreen = next === 'fullscreen';
    applyThemeCss();
    setTimeout(() => {
      syncViewportVars(true);
      if (wasFs !== webApp.isFullscreen) {
        logEvent('fullscreenChanged', { isFullscreen: webApp.isFullscreen });
        fireEvent('fullscreenChanged');
      }
    }, 30);
    send('mode', { mode: next });
  }

  function renderButtons() {
    backBtn.hidden = !state.backBtn.isVisible;
    settingsBtn.hidden = !state.settingsBtn.isVisible;
    const m = state.mainBtn;
    const s = state.secBtn;
    bottomBar.hidden = !m.isVisible && !s.isVisible;
    bottomBar.className = `tg-bottom-bar pos-${s.position || 'left'}`;

    const paintBtn = (btnEl, cfg, isMain) => {
      btnEl.hidden = !cfg.isVisible;
      if (!cfg.isVisible) return;
      btnEl.disabled = !cfg.isActive || cfg.isProgressVisible;
      btnEl.style.background = cfg.color || (isMain ? state.themeParams.button_color : state.themeParams.secondary_bg_color);
      btnEl.style.color = cfg.textColor || (isMain ? state.themeParams.button_text_color : state.themeParams.accent_text_color);
      btnEl.classList.toggle('shine', !!cfg.hasShineEffect);
      btnEl.textContent = '';
      if (cfg.isProgressVisible) btnEl.appendChild(el('span', 'tg-btn-spin'));
      btnEl.appendChild(el('span', '', cfg.text || ''));
    };
    paintBtn(mainBtnEl, m, true);
    paintBtn(secBtnEl, s, false);
    syncViewportVars(false);
  }

  function fireEvent(name, ...args) {
    const set = state.events.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn.apply(webApp, args); } catch (e) { console.error(`[Event ${name}]`, e); }
    }
  }

  function emitStorage() {
    const dump = {};
    for (const [k, m] of Object.entries(state.stores)) {
      dump[k] = [...m.entries()].map(([key, value]) => ({ key, value }));
    }
    send('storage', dump);
  }

  // ---------- Native Overlays ----------
  let hapticTimer = null;
  function pulseHaptic(label) {
    shell.classList.remove('tg-haptic');
    void shell.offsetWidth;
    shell.classList.add('tg-haptic');
    clearTimeout(hapticTimer);
    document.querySelectorAll('.tg-haptic-hud').forEach(n => n.remove());
    const hud = el('div', 'tg-haptic-hud', `Haptic: ${label}`);
    shell.appendChild(hud);
    hapticTimer = setTimeout(() => hud.remove(), 900);
    logEvent('haptic', { label });
  }

  function showPopup(params = {}, cb) {
    const mask = el('div', 'tg-mask');
    const dlg = el('div', 'tg-dialog');
    if (params.title) dlg.appendChild(el('div', 'tg-dialog-hd', String(params.title)));
    dlg.appendChild(el('div', 'tg-dialog-bd', String(params.message || '')));
    const ft = el('div', 'tg-dialog-ft');
    const btns = Array.isArray(params.buttons) && params.buttons.length ? params.buttons : [{ id: 'ok', type: 'ok' }];
    for (const b of btns) {
      const lbl = b.text || (b.type === 'cancel' ? 'Cancel' : b.type === 'close' ? 'Close' : 'OK');
      const be = el('button', 'tg-dialog-btn' + (b.type === 'destructive' ? ' destructive' : ''), lbl);
      be.type = 'button';
      be.onclick = () => {
        mask.remove();
        const bid = b.id ?? b.type ?? '';
        logEvent('popupClosed', { button_id: bid });
        fireEvent('popupClosed', { button_id: bid });
        cb?.(bid);
      };
      ft.appendChild(be);
    }
    dlg.appendChild(ft);
    mask.appendChild(dlg);
    shell.appendChild(mask);
  }

  let activeQrMask = null;
  function showScanQrPopup(params = {}, cb) {
    activeQrMask?.remove();
    const mask = el('div', 'tg-mask');
    const dlg = el('div', 'tg-dialog');
    dlg.appendChild(el('div', 'tg-dialog-hd', 'QR Code Scanner'));
    const bd = el('div', 'tg-dialog-bd', String(params.text || 'Simulate scanning a QR code payload:'));
    const inp = el('input', 'tg-dialog-inp');
    inp.value = 'https://t.me/WebIDEDemoBot?start=qr_ok';
    bd.appendChild(inp);
    const ft = el('div', 'tg-dialog-ft');
    const cancel = el('button', 'tg-dialog-btn', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => { mask.remove(); activeQrMask = null; logEvent('scanQrPopupClosed', {}); fireEvent('scanQrPopupClosed'); };
    const camBtn = el('button', 'tg-dialog-btn', '📷 Camera');
    camBtn.type = 'button';
    camBtn.onclick = () => {
      requestHostCamera('qr', 'environment', String(params.text || 'QR Code Scanner')).then((res) => {
        if (res.ok && res.text) {
          inp.value = res.text;
          logEvent('qrTextReceived', { data: res.text });
          fireEvent('qrTextReceived', { data: res.text });
          const shouldClose = cb ? cb(res.text) : true;
          if (shouldClose !== false) { mask.remove(); activeQrMask = null; }
        }
      });
    };
    const scan = el('button', 'tg-dialog-btn', 'Scan');
    scan.type = 'button';
    scan.onclick = () => {
      const txt = inp.value;
      logEvent('qrTextReceived', { data: txt });
      fireEvent('qrTextReceived', { data: txt });
      const shouldClose = cb ? cb(txt) : true;
      if (shouldClose !== false) { mask.remove(); activeQrMask = null; }
    };
    ft.append(cancel, camBtn, scan);
    dlg.append(bd, ft);
    mask.appendChild(dlg);
    shell.appendChild(mask);
    activeQrMask = mask;
  }

  function openInvoiceSheet(url, cb) {
    const mask = el('div', 'tg-mask sheet');
    const sheet = el('div', 'tg-pay-sheet');
    const done = (status) => {
      mask.remove();
      logEvent('invoiceClosed', { url, status });
      fireEvent('invoiceClosed', { url, status });
      cb?.(status);
    };
    sheet.append(
      el('div', 'tg-stars-badge', '⭐'),
      el('div', '', 'Telegram Stars Invoice (Simulation)'),
      el('div', 'tg-hdr-sub', String(url || 'invoice://stars')),
    );
    const pay = el('button', 'tg-pay-btn', 'Pay with Stars (Simulate Paid)');
    pay.type = 'button';
    pay.onclick = () => done('paid');
    const cancel = el('button', 'tg-pay-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => done('cancelled');
    sheet.append(pay, cancel);
    mask.appendChild(sheet);
    mask.onclick = (e) => { if (e.target === mask) done('cancelled'); };
    shell.appendChild(mask);
  }

  // ---------- Storage Factory ----------
  function makeStorageApi(bucketName, label) {
    const store = state.stores[bucketName];
    return {
      setItem(key, value, cb) {
        store.set(String(key), String(value));
        emitStorage();
        logEvent(`${label}.setItem`, { key: String(key) });
        cb?.(null, true);
        return this;
      },
      getItem(key, cb) {
        const v = store.has(String(key)) ? store.get(String(key)) : '';
        cb?.(null, v);
        return this;
      },
      getItems(keys, cb) {
        const out = {};
        for (const k of keys || []) out[k] = store.has(String(k)) ? store.get(String(k)) : '';
        cb?.(null, out);
        return this;
      },
      removeItem(key, cb) {
        store.delete(String(key));
        emitStorage();
        logEvent(`${label}.removeItem`, { key: String(key) });
        cb?.(null, true);
        return this;
      },
      removeItems(keys, cb) {
        for (const k of keys || []) store.delete(String(k));
        emitStorage();
        cb?.(null, true);
        return this;
      },
      getKeys(cb) {
        cb?.(null, [...store.keys()]);
        return this;
      },
      clear(cb) {
        store.clear();
        emitStorage();
        cb?.(null, true);
        return this;
      },
    };
  }

  function makeButtonApi(cfg, eventName) {
    const api = {
      get text() { return cfg.text; },
      get color() { return cfg.color; },
      get textColor() { return cfg.textColor; },
      get isVisible() { return cfg.isVisible; },
      get isActive() { return cfg.isActive; },
      get isProgressVisible() { return cfg.isProgressVisible; },
      get hasShineEffect() { return cfg.hasShineEffect; },
      get position() { return cfg.position; },
      setText(t) { cfg.text = String(t ?? ''); renderButtons(); return api; },
      onClick(fn) { if (typeof fn === 'function') cfg.clicks.add(fn); return api; },
      offClick(fn) { cfg.clicks.delete(fn); return api; },
      show() { cfg.isVisible = true; renderButtons(); logEvent(`${eventName}.show`, { text: cfg.text }); return api; },
      hide() { cfg.isVisible = false; renderButtons(); return api; },
      enable() { cfg.isActive = true; renderButtons(); return api; },
      disable() { cfg.isActive = false; renderButtons(); return api; },
      showProgress(leaveActive) {
        cfg.isProgressVisible = true;
        if (!leaveActive) cfg.isActive = false;
        renderButtons();
        return api;
      },
      hideProgress() { cfg.isProgressVisible = false; cfg.isActive = true; renderButtons(); return api; },
      setParams(p = {}) {
        if (p.text !== undefined) cfg.text = String(p.text);
        if (p.color !== undefined) cfg.color = p.color;
        if (p.text_color !== undefined) cfg.textColor = p.text_color;
        if (p.is_active !== undefined) cfg.isActive = !!p.is_active;
        if (p.is_visible !== undefined) cfg.isVisible = !!p.is_visible;
        if (p.has_shine_effect !== undefined) cfg.hasShineEffect = !!p.has_shine_effect;
        if (p.position !== undefined) cfg.position = p.position;
        renderButtons();
        logEvent(`${eventName}.setParams`, p);
        return api;
      },
    };
    return api;
  }

  const mainBtnApi = makeButtonApi(state.mainBtn, 'MainButton');
  const secBtnApi = makeButtonApi(state.secBtn, 'SecondaryButton');

  const webApp = {
    version: '9.0',
    platform: 'ios',
    get initData() { return state.initData; },
    get initDataUnsafe() { return state.initDataUnsafe; },
    get colorScheme() { return state.colorScheme; },
    get themeParams() { return { ...state.themeParams }; },
    isExpanded: true,
    isFullscreen: false,
    isActive: true,
    viewportHeight: 700,
    viewportStableHeight: 700,
    safeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
    contentSafeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
    get isClosingConfirmationEnabled() { return state.closingConfirmation; },
    get isVerticalSwipesEnabled() { return state.verticalSwipes; },
    get isOrientationLocked() { return state.orientationLocked; },
    isVersionAtLeast(v) {
      const a = '9.0'.split('.').map(Number);
      const b = String(v || '0').split('.').map(Number);
      return a[0] > b[0] || (a[0] === b[0] && a[1] >= (b[1] || 0));
    },
    ready() { logEvent('ready', {}); },
    expand() { setMode('expanded'); logEvent('expand', {}); },
    close() {
      if (state.closingConfirmation) {
        showPopup({
          title: 'Close Mini App?',
          message: 'Closing confirmation is enabled.',
          buttons: [{ id: 'cancel', type: 'cancel' }, { id: 'close', type: 'destructive', text: 'Close Anyway' }],
        }, (id) => { if (id === 'close') logEvent('close', {}); });
        return;
      }
      logEvent('close', {});
      pulseHaptic('close() called');
    },
    requestFullscreen() { setMode('fullscreen'); },
    exitFullscreen() { setMode('expanded'); },
    setHeaderColor(c) { state.headerColor = c; applyThemeCss(); logEvent('setHeaderColor', { color: c }); },
    setBackgroundColor(c) { state.bgColor = c; applyThemeCss(); logEvent('setBackgroundColor', { color: c }); },
    setBottomBarColor(c) { state.bottomBarColor = c; applyThemeCss(); logEvent('setBottomBarColor', { color: c }); },
    enableClosingConfirmation() { state.closingConfirmation = true; logEvent('enableClosingConfirmation', {}); },
    disableClosingConfirmation() { state.closingConfirmation = false; },
    enableVerticalSwipes() { state.verticalSwipes = true; },
    disableVerticalSwipes() { state.verticalSwipes = false; },
    lockOrientation() { state.orientationLocked = true; logEvent('lockOrientation', {}); },
    unlockOrientation() { state.orientationLocked = false; },
    onEvent(name, fn) {
      if (typeof fn !== 'function') return;
      if (!state.events.has(name)) state.events.set(name, new Set());
      state.events.get(name).add(fn);
    },
    offEvent(name, fn) { state.events.get(name)?.delete(fn); },
    MainButton: mainBtnApi,
    BottomButton: mainBtnApi,
    SecondaryButton: secBtnApi,
    BackButton: {
      get isVisible() { return state.backBtn.isVisible; },
      onClick(fn) { if (typeof fn === 'function') state.backBtn.clicks.add(fn); },
      offClick(fn) { state.backBtn.clicks.delete(fn); },
      show() { state.backBtn.isVisible = true; renderButtons(); },
      hide() { state.backBtn.isVisible = false; renderButtons(); },
    },
    SettingsButton: {
      get isVisible() { return state.settingsBtn.isVisible; },
      onClick(fn) { if (typeof fn === 'function') state.settingsBtn.clicks.add(fn); },
      offClick(fn) { state.settingsBtn.clicks.delete(fn); },
      show() { state.settingsBtn.isVisible = true; renderButtons(); },
      hide() { state.settingsBtn.isVisible = false; renderButtons(); },
    },
    HapticFeedback: {
      impactOccurred(style = 'medium') { pulseHaptic(`impact(${style})`); return this; },
      notificationOccurred(type = 'success') { pulseHaptic(`notify(${type})`); return this; },
      selectionChanged() { pulseHaptic('selectionChanged'); return this; },
    },
    showPopup,
    showAlert(message, cb) { showPopup({ message: String(message || ''), buttons: [{ id: 'ok', type: 'ok' }] }, () => cb?.()); },
    showConfirm(message, cb) {
      showPopup({
        message: String(message || ''),
        buttons: [{ id: 'cancel', type: 'cancel' }, { id: 'ok', type: 'ok' }],
      }, (id) => cb?.(id === 'ok'));
    },
    showScanQrPopup,
    closeScanQrPopup() { activeQrMask?.remove(); activeQrMask = null; },
    openInvoice: openInvoiceSheet,
    openLink(url) { logEvent('openLink', { url }); showPopup({ title: 'openLink', message: String(url), buttons: [{ id: 'ok', type: 'ok' }] }); },
    openTelegramLink(url) { logEvent('openTelegramLink', { url }); showPopup({ title: 'openTelegramLink', message: String(url), buttons: [{ id: 'ok', type: 'ok' }] }); },
    sendData(data) { logEvent('sendData', { data: String(data) }); pulseHaptic('sendData() sent'); },
    switchInlineQuery(query, types) { logEvent('switchInlineQuery', { query, types }); },
    requestWriteAccess(cb) {
      showPopup({
        title: 'Write Access',
        message: 'Allow this bot to send you messages?',
        buttons: [{ id: 'deny', type: 'cancel', text: 'Decline' }, { id: 'allow', type: 'ok', text: 'Allow' }],
      }, (id) => {
        const ok = id === 'allow';
        logEvent('writeAccessRequested', { status: ok ? 'allowed' : 'cancelled' });
        fireEvent('writeAccessRequested', { status: ok ? 'allowed' : 'cancelled' });
        cb?.(ok);
      });
    },
    requestContact(cb) {
      showPopup({
        title: 'Share Contact',
        message: 'Share simulated phone number (+1 555-0100)?',
        buttons: [{ id: 'deny', type: 'cancel', text: 'Cancel' }, { id: 'allow', type: 'ok', text: 'Share' }],
      }, (id) => {
        const ok = id === 'allow';
        logEvent('contactRequested', { status: ok ? 'sent' : 'cancelled' });
        cb?.(ok);
      });
    },
    readTextFromClipboard(cb) { logEvent('readTextFromClipboard', {}); cb?.(state.clipboard); },
    CloudStorage: makeStorageApi('cloud', 'CloudStorage'),
    DeviceStorage: makeStorageApi('device', 'DeviceStorage'),
    SecureStorage: makeStorageApi('secure', 'SecureStorage'),
    BiometricManager: {
      get isInited() { return state.biometric.isInited; },
      get isBiometricAvailable() { return state.biometric.isBiometricAvailable; },
      get biometricType() { return state.biometric.biometricType; },
      get isAccessRequested() { return state.biometric.isAccessRequested; },
      get isAccessGranted() { return state.biometric.isAccessGranted; },
      get isBiometricTokenSaved() { return state.biometric.isBiometricTokenSaved; },
      get deviceId() { return state.biometric.deviceId; },
      init(cb) { state.biometric.isInited = true; logEvent('biometricManagerUpdated', {}); fireEvent('biometricManagerUpdated'); cb?.(); return this; },
      requestAccess(params, cb) {
        showPopup({
          title: 'Face ID / Touch ID',
          message: params?.reason || 'Allow biometric authentication?',
          buttons: [{ id: 'no', type: 'cancel' }, { id: 'yes', type: 'ok', text: 'Allow' }],
        }, (id) => {
          state.biometric.isAccessRequested = true;
          state.biometric.isAccessGranted = id === 'yes';
          cb?.(state.biometric.isAccessGranted);
        });
        return this;
      },
      authenticate(params, cb) {
        showPopup({
          title: 'Biometric Prompt',
          message: params?.reason || 'Confirm your identity',
          buttons: [{ id: 'no', type: 'cancel', text: 'Cancel' }, { id: 'yes', type: 'ok', text: 'Authenticate' }],
        }, (id) => {
          const ok = id === 'yes';
          logEvent('biometricAuthRequested', { isAuthenticated: ok });
          cb?.(ok, ok ? state.biometric.token || 'bio_tok_sim' : '');
        });
        return this;
      },
      updateBiometricToken(token, cb) {
        state.biometric.token = String(token || '');
        state.biometric.isBiometricTokenSaved = !!state.biometric.token;
        cb?.(true);
        return this;
      },
    },
  };

  window.Telegram = { WebApp: webApp };
  window.TelegramWebviewProxy = {
    postEvent(eventType, eventData) {
      logEvent(`proxy:${eventType}`, eventData);
    },
  };

  // ---------- Safe Virtual Project Mounter ----------
  function cleanupProject() {
    for (const u of state.blobUrls) URL.revokeObjectURL(u);
    state.blobUrls = [];
    document.querySelectorAll('style[data-tg-user-style], script[data-tg-user-script]').forEach(n => n.remove());
    state.events.clear();
    state.mainBtn.clicks.clear(); state.mainBtn.isVisible = false; state.mainBtn.isProgressVisible = false; state.mainBtn.isActive = true;
    state.secBtn.clicks.clear(); state.secBtn.isVisible = false; state.secBtn.isProgressVisible = false; state.secBtn.isActive = true;
    state.backBtn.clicks.clear(); state.backBtn.isVisible = false;
    state.settingsBtn.clicks.clear(); state.settingsBtn.isVisible = false;
    renderButtons();
    appWrap.textContent = '';
  }

  async function runBlobScript(code, label) {
    const wrapped = `// ${label}\n${code}`;
    const url = URL.createObjectURL(new Blob([wrapped], { type: 'text/javascript;charset=utf-8' }));
    state.blobUrls.push(url);
    await new Promise((resolve) => {
      const s = document.createElement('script');
      s.dataset.tgUserScript = label;
      s.src = url;
      s.onload = () => resolve();
      s.onerror = () => { emitConsole('error', [`Script failed: ${label}`]); resolve(); };
      document.head.appendChild(s);
    });
  }

  async function mountProject(rawFiles) {
    const seq = ++state.runSeq;
    cleanupProject();
    state.files = {};
    for (const [k, v] of Object.entries(rawFiles || {})) state.files[normPath(k)] = v;

    const entry = ('index.html' in state.files) ? 'index.html' : Object.keys(state.files).find(k => k.endsWith('.html'));
    if (!entry) {
      appWrap.appendChild(el('div', 'tg-dialog-bd', 'No index.html found in project.'));
      return;
    }

    const doc = new DOMParser().parseFromString(String(state.files[entry] || ''), 'text/html');
    state.appTitle = doc.title?.trim() || 'Mini App';
    hdrTitle.textContent = state.appTitle;

    // Collect CSS from <style> and local <link rel="stylesheet">
    const cssParts = [];
    for (const lnk of doc.querySelectorAll('link[rel="stylesheet"][href]')) {
      const href = lnk.getAttribute('href') || '';
      const p = resolveRel(entry, href);
      if (p in state.files) cssParts.push(String(state.files[p] || ''));
    }
    for (const st of doc.querySelectorAll('style')) {
      cssParts.push(st.textContent || '');
    }
    if (cssParts.length) {
      const styleEl = document.createElement('style');
      styleEl.dataset.tgUserStyle = '1';
      styleEl.textContent = cssParts.join('\n');
      document.head.appendChild(styleEl);
    }

    // Extract scripts before importing DOM
    const scripts = [];
    for (const sc of doc.querySelectorAll('script')) {
      const src = sc.getAttribute('src');
      if (src) {
        if (/telegram\.org\/js\/telegram-web-app\.js/i.test(src)) {
          emitConsole('info', ['Using built-in mobile Telegram.WebApp 9.0 sandbox SDK']);
        } else {
          const p = resolveRel(entry, src);
          if (p in state.files) scripts.push({ label: p, code: String(state.files[p] || '') });
          else if (/^https?:/i.test(src)) emitConsole('warn', [`Blocked external script in sandbox: ${src}`]);
        }
      } else if (sc.textContent?.trim()) {
        scripts.push({ label: 'inline.js', code: sc.textContent });
      }
      sc.remove();
    }

    // Import sanitized DOM nodes (no <script>)
    for (const img of doc.body.querySelectorAll('img[src]')) {
      img.setAttribute('src', resolveAsset(img.getAttribute('src'), entry));
    }
    const frag = document.createDocumentFragment();
    for (const node of [...doc.body.childNodes]) {
      frag.appendChild(document.importNode(node, true));
    }
    appWrap.appendChild(frag);
    applyThemeCss();
    syncViewportVars(false);

    for (const sc of scripts) {
      if (seq !== state.runSeq) return;
      await runBlobScript(sc.code, sc.label);
    }
    emitStorage();
    send('booted', { title: state.appTitle });
  }

  // ---------- Inbound Messages from Host ----------
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || m.__tgHost !== 1) return;
    if (m.cmd === 'boot') {
      sessionToken = String(m.token || '');
      if (m.initData !== undefined) state.initData = String(m.initData);
      if (m.initDataUnsafe) state.initDataUnsafe = m.initDataUnsafe;
      if (m.themeParams) state.themeParams = { ...DEFAULT_THEME, ...m.themeParams };
      if (m.colorScheme) state.colorScheme = m.colorScheme;
      if (m.device) applyDevice(m.device);
      if (m.mode) setMode(m.mode);
      state.safeOverlay = !!m.safeOverlay;
      applyThemeCss();
      syncViewportVars(false);
      mountProject(m.files || {});
      return;
    }
    if (!sessionToken || m.token !== sessionToken) return;
    if (m.cmd === 'reload') mountProject(m.files || state.files);
    else if (m.cmd === 'setDevice') applyDevice(m.device);
    else if (m.cmd === 'setMode') setMode(m.mode);
    else if (m.cmd === 'setTheme') {
      if (m.colorScheme) state.colorScheme = m.colorScheme;
      if (m.themeParams) state.themeParams = { ...DEFAULT_THEME, ...m.themeParams };
      state.headerColor = '';
      state.bgColor = '';
      state.bottomBarColor = '';
      applyThemeCss();
      fireEvent('themeChanged');
      logEvent('themeChanged', { colorScheme: state.colorScheme });
    } else if (m.cmd === 'setInitData') {
      if (m.initData !== undefined) state.initData = String(m.initData);
      if (m.initDataUnsafe) state.initDataUnsafe = m.initDataUnsafe;
    } else if (m.cmd === 'setSafeOverlay') {
      state.safeOverlay = !!m.enabled;
      syncViewportVars(false);
    } else if (m.cmd === 'setKeyboard') {
      state.keyboardOpen = !!m.open;
      keyboardEl.hidden = !state.keyboardOpen;
      homeInd.hidden = state.device.notch === 'none' || state.keyboardOpen;
      syncViewportVars(true);
    } else if (m.cmd === 'storageOp') {
      const store = state.stores[m.bucket];
      if (!store) return;
      if (m.op === 'set') store.set(String(m.key), String(m.value ?? ''));
      else if (m.op === 'remove') store.delete(String(m.key));
      else if (m.op === 'clear') store.clear();
      emitStorage();
    } else if (m.cmd === 'cameraResult') {
      const entry = pendingCamera.get(m.reqId);
      if (entry) {
        pendingCamera.delete(m.reqId);
        clearTimeout(entry.timer);
        entry.resolve(m);
      }
    }
  });

  applyDevice(state.device);
  setMode('expanded');
  send('ready', {});
})();
