/* WebIDE Douyin Xiaozhan AI Mini-Game Sandbox Runtime
 * Supports H5/Canvas/WebGL HTML bundles AND Douyin game.js/game.json starters.
 * Includes tt.* & window.DouyinXiaozhan SDK shim, PC + Mobile + True Multi-Touch synthesis,
 * virtual twin-stick controller, FPS/latency telemetry, frame sampling, safe-area audit,
 * and deterministic Agent automation primitives.
 * Strictly zero eval / zero dynamic Function / zero CDN / safe DOM APIs only. */
(function () {
  'use strict';

  const shell = document.getElementById('dy-shell');
  let sessionToken = '';

  const state = {
    files: {},
    device: { id: 'iphone15', name: 'iPhone 15 Pro', width: 393, height: 852, notch: 'island', platform: 'ios' },
    orientation: 'portrait', // portrait | landscape
    controlMode: 'multitouch', // pc | mobile | multitouch | hybrid | agent
    feedChrome: true,
    safeOverlay: false,
    vpad: false,
    pinchLock: false,
    pinMode: false,
    recording: false,
    store: new Map(),
    gameState: {},
    reportedHitBoxes: [],
    touchListeners: { start: new Set(), move: new Set(), end: new Set(), cancel: new Set() },
    keyListeners: { down: new Set(), up: new Set() },
    showListeners: new Set(),
    hideListeners: new Set(),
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
    blobUrls: [],
  };

  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
    json: 'application/json', wasm: 'application/wasm',
  };

  function dataUrlToBytes(dataUrl) {
    const idx = dataUrl.indexOf(';base64,');
    if (idx < 0) return new Uint8Array(0);
    const bin = atob(dataUrl.slice(idx + 8));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function installAssetInterceptors() {
    if (globalThis.__dyInterceptorsReady) return;
    globalThis.__dyInterceptorsReady = true;

    const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
    if (origFetch) {
      window.fetch = (input, init) => {
        try {
          const rawUrl = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
          if (rawUrl && !/^(https?:|data:|blob:|about:)/i.test(rawUrl)) {
            const key = normPath(rawUrl.split(/[?#]/)[0]);
            if (key in state.files) {
              const val = state.files[key];
              const ext = (key.split('.').pop() || '').toLowerCase();
              const mime = MIME_BY_EXT[ext] || (ext === 'css' ? 'text/css' : ext === 'js' ? 'text/javascript' : 'application/octet-stream');
              const body = (typeof val === 'string' && val.startsWith('data:')) ? dataUrlToBytes(val) : new TextEncoder().encode(String(val ?? ''));
              return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': mime } }));
            }
          }
        } catch {}
        return origFetch(input, init);
      };
    }

    const imgDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (imgDesc && imgDesc.set && imgDesc.get) {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: imgDesc.enumerable,
        get() { return imgDesc.get.call(this); },
        set(val) {
          const s = String(val ?? '');
          if (s && !/^(https?:|data:|blob:|about:)/i.test(s)) {
            const resolved = resolveAssetUrl(s.split(/[?#]/)[0]);
            if (resolved) { imgDesc.set.call(this, resolved); return; }
          }
          imgDesc.set.call(this, val);
        },
      });
    }

    const origSetCapture = Element.prototype.setPointerCapture;
    if (typeof origSetCapture === 'function') {
      Element.prototype.setPointerCapture = function (pointerId) {
        try { return origSetCapture.call(this, pointerId); }
        catch (err) {
          emitEvent('synthetic.pointerCapture', { pointerId, name: err?.name || 'Error' });
        }
      };
    }
    const origRelCapture = Element.prototype.releasePointerCapture;
    if (typeof origRelCapture === 'function') {
      Element.prototype.releasePointerCapture = function (pointerId) {
        try { return origRelCapture.call(this, pointerId); } catch {}
      };
    }

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    if (typeof origGetContext === 'function') {
      HTMLCanvasElement.prototype.getContext = function (type, attrs) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
          const merged = (attrs && typeof attrs === 'object') ? { ...attrs, preserveDrawingBuffer: true } : { preserveDrawingBuffer: true };
          return origGetContext.call(this, type, merged);
        }
        return origGetContext.call(this, type, attrs);
      };
    }
  }

  function rewriteCssUrls(cssText) {
    return String(cssText || '').replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, q, ref) => {
      if (!ref || /^(https?:|data:|blob:|#)/i.test(ref)) return full;
      const resolved = resolveAssetUrl(ref.split(/[?#]/)[0]);
      return resolved ? `url("${resolved}")` : full;
    });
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
  }

  function emitEvent(name, data) {
    send('event', { name, data: safeClone(data), time: Date.now() });
  }

  function emitStorage() {
    const items = [];
    for (const [key, value] of state.store.entries()) items.push({ key, value });
    send('storage', { items });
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

  // ---------- Persistent Sandbox Chrome ----------
  const viewport = el('div', 'dy-viewport');
  const intercept = el('div', 'dy-stage-intercept');

  const topbar = el('div', 'dy-topbar');
  const statusBar = el('div', 'dy-status');
  statusBar.append(el('span', '', '19:30'), el('span', '', '5G · 92%'));
  const notch = el('div', 'dy-notch');
  const capsuleRow = el('div', 'dy-capsule-row');
  const fpsPill = el('span', 'dy-fps-pill', '-- FPS');
  const capsule = el('div', 'dy-capsule');
  capsule.append(el('span', '', '···'), el('span', 'dy-capsule-div'), el('span', '', '⊗'));
  capsuleRow.append(fpsPill, capsule);
  topbar.append(statusBar, notch, capsuleRow);

  const feedRail = el('div', 'dy-feed-rail');
  const railAvatar = el('div', 'dy-feed-avatar', 'AI');
  const mkRail = (ic, txt) => {
    const b = el('div', 'dy-rail-btn');
    b.append(el('span', 'dy-rail-ic', ic), el('span', '', txt));
    return b;
  };
  feedRail.append(railAvatar, mkRail('♥', '1.8w'), mkRail('💬', '926'), mkRail('★', '4.2k'), mkRail('↗', '分享'));

  const feedBottom = el('div', 'dy-feed-bottom');
  feedBottom.append(
    el('div', 'dy-feed-author', '@AI创作者 · 抖音小站'),
    el('div', 'dy-feed-desc', '即点即玩 AI 原生小游戏 #抖音小站 #AI小游戏'),
    el('div', 'dy-feed-tag', '🎵 小站试玩 · 沙箱预览'),
  );

  const homeInd = el('div', 'dy-home-ind');

  const safeLayer = el('div', 'dy-safe-layer');
  const safeTopZone = el('div', 'dy-safe-zone', '顶部胶囊区');
  const safeRightZone = el('div', 'dy-safe-zone', '互动栏遮挡');
  const safeBottomZone = el('div', 'dy-safe-zone', '底部信息流区');
  safeLayer.append(safeTopZone, safeRightZone, safeBottomZone);

  const hudLayer = el('div', 'dy-hud-layer');
  const hudSvg = svgEl('svg', { class: 'dy-hud-svg' }, hudLayer);
  const keyToast = el('div', 'dy-key-toast', '');
  keyToast.hidden = true;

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

  shell.append(viewport, intercept, safeLayer, topbar, feedRail, feedBottom, homeInd, vpad, hudLayer, keyToast);

  function getSafeAreaMetrics() {
    const w = viewport.clientWidth || state.device.width || 393;
    const h = viewport.clientHeight || state.device.height || 852;
    const isPc = state.device.platform === 'pc';
    const isLand = state.orientation === 'landscape';
    const top = isPc ? 38 : isLand ? 38 : (state.device.notch !== 'none' ? 62 : 52);
    const right = state.feedChrome ? (isLand ? 68 : 66) : 0;
    const bottom = isPc ? 0 : state.feedChrome ? (isLand ? 70 : 112) : (state.device.notch !== 'none' ? 34 : 10);
    return {
      width: w, height: h,
      top, right, bottom, left: 0,
      safeArea: { left: 0, right: w - right, top, bottom: h - bottom, width: Math.max(0, w - right), height: Math.max(0, h - top - bottom) },
    };
  }

  function syncChrome() {
    const isPc = state.device.platform === 'pc';
    const isLand = state.orientation === 'landscape';
    shell.classList.toggle('dy-pc', isPc);
    shell.classList.toggle('dy-landscape', isLand);
    shell.classList.toggle('dy-feed-on', state.feedChrome && !isPc);
    shell.classList.toggle('dy-safe-on', state.safeOverlay);
    vpad.classList.toggle('on', state.vpad);
    intercept.classList.toggle('active', state.controlMode === 'mobile' || state.controlMode === 'multitouch' || state.controlMode === 'hybrid');

    const m = getSafeAreaMetrics();
    document.documentElement.style.setProperty('--dy-safe-top', m.top + 'px');
    document.documentElement.style.setProperty('--dy-safe-right', m.right + 'px');
    document.documentElement.style.setProperty('--dy-safe-bottom', m.bottom + 'px');
    document.documentElement.style.setProperty('--dy-safe-left', '0px');

    safeTopZone.style.cssText = `top:0;left:0;right:0;height:${m.top}px;`;
    safeBottomZone.style.cssText = `bottom:0;left:0;right:0;height:${m.bottom}px;`;
    safeRightZone.style.cssText = m.right > 0
      ? `right:0;bottom:${m.bottom}px;width:${m.right}px;height:${Math.min(280, Math.max(120, m.height - m.top - m.bottom - 20))}px;`
      : 'display:none;';
  }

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

  // ---------- Multi-Touch Synthesis & HUD Engine ----------
  const activeTouches = new Map(); // id -> { id, clientX, clientY, target, pinned }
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
    const rect = viewport.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const vx = norm ? Math.max(0, Math.min(1, Number(x) || 0)) * w : (Number(x) || 0);
    const vy = norm ? Math.max(0, Math.min(1, Number(y) || 0)) * h : (Number(y) || 0);
    const clientX = rect.left + vx;
    const clientY = rect.top + vy;
    // Temporarily bypass intercept to hit the actual game element underneath
    const prevPe = intercept.style.pointerEvents;
    intercept.style.pointerEvents = 'none';
    const hit = document.elementFromPoint(clientX, clientY);
    intercept.style.pointerEvents = prevPe;
    const target = (hit && viewport.contains(hit)) ? hit : (findPrimaryCanvas() || viewport);
    return { clientX, clientY, vx, vy, target };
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
    try {
      if (typeof Touch === 'function') return new Touch(info);
    } catch {}
    return info;
  }

  function spawnRipple(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    const r = el('div', 'dy-ripple');
    r.style.left = (clientX - rect.left) + 'px';
    r.style.top = (clientY - rect.top) + 'px';
    hudLayer.append(r);
    setTimeout(() => r.remove(), 420);
  }

  function renderTouchHud() {
    for (const d of hudLayer.querySelectorAll('.dy-finger-dot')) d.remove();
    hudSvg.textContent = '';
    const rect = viewport.getBoundingClientRect();
    const list = [...activeTouches.values()];
    if (list.length >= 2) {
      for (let i = 0; i < list.length - 1; i++) {
        const a = list[i], b = list[i + 1];
        const x1 = a.clientX - rect.left, y1 = a.clientY - rect.top;
        const x2 = b.clientX - rect.left, y2 = b.clientY - rect.top;
        svgEl('line', {
          x1, y1, x2, y2,
          stroke: 'rgba(37,244,238,0.65)', 'stroke-width': 1.5, 'stroke-dasharray': '4 4',
        }, hudSvg);
        const dist = Math.round(Math.hypot(x2 - x1, y2 - y1));
        const tx = svgEl('text', {
          x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 6,
          fill: '#25f4ee', 'font-size': 10, 'text-anchor': 'middle',
          'font-family': 'ui-monospace,monospace',
        }, hudSvg);
        tx.textContent = `${dist}px`;
      }
    }
    for (const t of list) {
      const dot = el('div', 'dy-finger-dot' + (t.pinned ? ' pinned' : ''), t.pinned ? `P${t.id}` : `#${t.id}`);
      dot.style.left = (t.clientX - rect.left) + 'px';
      dot.style.top = (t.clientY - rect.top) + 'px';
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
    if (!changedList.length) return;
    state.lastInputTs = performance.now();
    const allList = [...activeTouches.values()];
    if (allList.length > state.maxMultiTouch) state.maxMultiTouch = allList.length;

    const changedObjs = changedList.map(makeTouchObj);
    const allObjs = phase === 'end' || phase === 'cancel'
      ? allList.filter(t => !changedList.some(c => c.id === t.id)).map(makeTouchObj)
      : allList.map(makeTouchObj);
    const primaryTarget = changedList[0].target || findPrimaryCanvas() || viewport;
    const evName = 'touch' + phase;

    try {
      const te = new TouchEvent(evName, {
        bubbles: true,
        cancelable: true,
        touches: allObjs,
        targetTouches: allObjs.filter(t => t.target === primaryTarget),
        changedTouches: changedObjs,
      });
      primaryTarget.dispatchEvent(te);
    } catch {
      const fallbackEv = new CustomEvent(evName, { bubbles: true, cancelable: true });
      Object.defineProperty(fallbackEv, 'touches', { value: allObjs });
      Object.defineProperty(fallbackEv, 'targetTouches', { value: allObjs });
      Object.defineProperty(fallbackEv, 'changedTouches', { value: changedObjs });
      primaryTarget.dispatchEvent(fallbackEv);
    }

    const pType = phase === 'start' ? 'pointerdown' : phase === 'move' ? 'pointermove' : phase === 'end' ? 'pointerup' : 'pointercancel';
    for (const c of changedList) {
      try {
        c.target.dispatchEvent(new PointerEvent(pType, {
          bubbles: true,
          cancelable: true,
          pointerId: c.id + 10,
          pointerType: 'touch',
          isPrimary: c.id === 0,
          clientX: c.clientX,
          clientY: c.clientY,
          buttons: (phase === 'end' || phase === 'cancel') ? 0 : 1,
        }));
      } catch {}
    }

    const rect = viewport.getBoundingClientRect();
    const toTtPoint = (t) => ({
      identifier: t.id,
      clientX: t.clientX - rect.left,
      clientY: t.clientY - rect.top,
      pageX: t.clientX - rect.left,
      pageY: t.clientY - rect.top,
      force: 0.8,
    });
    const ttPayload = {
      touches: (phase === 'end' || phase === 'cancel' ? allList.filter(t => !changedList.some(c => c.id === t.id)) : allList).map(toTtPoint),
      changedTouches: changedList.map(toTtPoint),
      timeStamp: Date.now(),
    };
    const set = state.touchListeners[phase];
    if (set) {
      for (const fn of set) {
        try { fn(ttPayload); } catch {}
      }
    }
    if (phase === 'start') {
      for (const c of changedList) spawnRipple(c.clientX, c.clientY);
    }
    renderTouchHud();
  }

  function touchDown(id, x, y, norm = true, pinned = false) {
    const r = resolveCoord(x, y, norm);
    const t = { id, clientX: r.clientX, clientY: r.clientY, target: r.target, pinned };
    activeTouches.set(id, t);
    dispatchTouchPhase('start', [t]);
    if (state.recording) {
      const rect = viewport.getBoundingClientRect();
      send('recorded', { action: 'multiTouch', touches: [{ id, action: 'down', x: Number(((r.clientX - rect.left) / Math.max(1, rect.width)).toFixed(3)), y: Number(((r.clientY - rect.top) / Math.max(1, rect.height)).toFixed(3)), norm: true }] });
    }
    return t;
  }

  function touchMove(id, x, y, norm = true) {
    const existing = activeTouches.get(id);
    if (!existing) return null;
    const r = resolveCoord(x, y, norm);
    existing.clientX = r.clientX;
    existing.clientY = r.clientY;
    dispatchTouchPhase('move', [existing]);
    return existing;
  }

  function touchUp(id) {
    const existing = activeTouches.get(id);
    if (!existing) return null;
    dispatchTouchPhase('end', [existing]);
    activeTouches.delete(id);
    renderTouchHud();
    return existing;
  }

  function clearAllTouches() {
    if (!activeTouches.size) return;
    const all = [...activeTouches.values()];
    dispatchTouchPhase('cancel', all);
    activeTouches.clear();
    renderTouchHud();
  }

  function dispatchKey(type, codeOrKey) {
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
    const ls = type === 'keydown' ? state.keyListeners.down : state.keyListeners.up;
    for (const fn of ls) { try { fn({ key: info.key, code: info.code, timeStamp: Date.now() }); } catch {} }
    if (type === 'keydown') flashKeyToast(`KEY ${info.code}`);
  }

  function dispatchMouse(action, x, y, norm = true, deltaY = 0) {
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

  // ---------- Desktop-to-Mobile Multi-Touch Intercept ----------
  let mouseDragging = false;
  let shiftMirrored = false;
  let pinSeq = 2;

  intercept.addEventListener('pointerdown', (e) => {
    if (state.controlMode === 'pc') return;
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (state.controlMode !== 'mobile' && (e.altKey || state.pinMode)) {
      // Toggle pin near existing pin or create new pinned finger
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
    if (!mouseDragging) return;
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    touchMove(0, nx, ny, true);
    if (shiftMirrored && activeTouches.has(1)) {
      touchMove(1, 1 - nx, 1 - ny, true);
    }
  });

  const endMouseDrag = () => {
    if (!mouseDragging) return;
    mouseDragging = false;
    touchUp(0);
    if (shiftMirrored) {
      shiftMirrored = false;
      touchUp(1);
    }
  };
  intercept.addEventListener('pointerup', endMouseDrag);
  intercept.addEventListener('pointercancel', endMouseDrag);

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
    e.preventDefault();
    e.stopPropagation();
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
    e.preventDefault();
    e.stopPropagation();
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
      e.preventDefault();
      e.stopPropagation();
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
      state.lastInputTs = performance.now();
      for (const fn of state.keyListeners.down) { try { fn({ key: e.key, code: e.code, timeStamp: Date.now() }); } catch {} }
    }
    if (!state.vpad) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
      heldVKeys.add(e.code);
      syncVpadStickFromKeys();
    } else if (e.code === 'KeyJ') { vBtnA.classList.add('active'); if (!activeTouches.has(4)) touchDown(4, 0.78, 0.80, true, false); }
    else if (e.code === 'KeyK') { vBtnB.classList.add('active'); if (!activeTouches.has(5)) touchDown(5, 0.64, 0.78, true, false); }
    else if (e.code === 'KeyL') { vBtnX.classList.add('active'); if (!activeTouches.has(6)) touchDown(6, 0.78, 0.64, true, false); }
    else if (e.code === 'Space') { vBtnY.classList.add('active'); if (!activeTouches.has(7)) touchDown(7, 0.64, 0.64, true, false); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.isTrusted) {
      for (const fn of state.keyListeners.up) { try { fn({ key: e.key, code: e.code, timeStamp: Date.now() }); } catch {} }
    }
    if (!state.vpad) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
      heldVKeys.delete(e.code);
      syncVpadStickFromKeys();
    } else if (e.code === 'KeyJ') { vBtnA.classList.remove('active'); touchUp(4); }
    else if (e.code === 'KeyK') { vBtnB.classList.remove('active'); touchUp(5); }
    else if (e.code === 'KeyL') { vBtnX.classList.remove('active'); touchUp(6); }
    else if (e.code === 'Space') { vBtnY.classList.remove('active'); touchUp(7); }
  });

  // ---------- Douyin tt.* & DouyinXiaozhan SDK Shim ----------
  function installSdk() {
    window.tt = {
      getSystemInfoSync() {
        const m = getSafeAreaMetrics();
        return {
          windowWidth: m.width,
          windowHeight: m.height,
          screenWidth: m.width,
          screenHeight: m.height,
          pixelRatio: window.devicePixelRatio || 1,
          statusBarHeight: m.top,
          safeArea: m.safeArea,
          platform: state.device.platform,
          brand: state.device.platform === 'ios' ? 'Apple' : state.device.platform === 'pc' ? 'PC' : 'Android',
          model: state.device.name,
          hostName: 'Douyin',
          xiaozhan: true,
          SDKVersion: '3.8.0',
        };
      },
      getLaunchOptionsSync() {
        return { scene: 'xiaozhan_feed', query: { mode: state.controlMode } };
      },
      createCanvas() {
        if (!primaryCanvas || !primaryCanvas.isConnected) {
          primaryCanvas = document.createElement('canvas');
          primaryCanvas.id = 'dy-game-canvas';
          const m = getSafeAreaMetrics();
          primaryCanvas.width = Math.max(1, m.width);
          primaryCanvas.height = Math.max(1, m.height);
          viewport.append(primaryCanvas);
        }
        return primaryCanvas;
      },
      createImage() { return new Image(); },
      setStorageSync(k, v) { state.store.set(String(k), typeof v === 'string' ? v : JSON.stringify(v)); emitStorage(); },
      getStorageSync(k) {
        const raw = state.store.get(String(k));
        if (raw === undefined) return '';
        try { return JSON.parse(raw); } catch { return raw; }
      },
      removeStorageSync(k) { state.store.delete(String(k)); emitStorage(); },
      clearStorageSync() { state.store.clear(); emitStorage(); },
      setStorage(opts = {}) { window.tt.setStorageSync(opts.key, opts.data); opts.success?.({ errMsg: 'setStorage:ok' }); opts.complete?.({ errMsg: 'setStorage:ok' }); },
      getStorage(opts = {}) { const d = window.tt.getStorageSync(opts.key); opts.success?.({ data: d }); opts.complete?.({ data: d }); },
      removeStorage(opts = {}) { window.tt.removeStorageSync(opts.key); opts.success?.({}); opts.complete?.({}); },
      clearStorage(opts = {}) { window.tt.clearStorageSync(); opts.success?.({}); opts.complete?.({}); },
      showToast(opts = {}) { showToast(opts); emitEvent('tt.showToast', { title: opts.title }); opts.success?.({}); },
      hideToast() { shell.querySelector('.dy-toast')?.remove(); },
      showLoading(opts = {}) { showToast({ title: opts.title || '加载中…', duration: 8000 }); },
      hideLoading() { shell.querySelector('.dy-toast')?.remove(); },
      showModal,
      showActionSheet,
      shareAppMessage(opts = {}) {
        showToast({ title: `分享模拟：${opts.title || '抖音小站小游戏'}` });
        emitEvent('tt.shareAppMessage', opts);
        opts.success?.({});
      },
      vibrateShort(opts = {}) {
        shell.classList.remove('dy-vibrate');
        void shell.offsetWidth;
        shell.classList.add('dy-vibrate');
        setTimeout(() => shell.classList.remove('dy-vibrate'), 380);
        emitEvent('tt.vibrateShort', {});
        opts.success?.({});
      },
      vibrateLong(opts = {}) { window.tt.vibrateShort(opts); },
      onTouchStart(fn) { if (typeof fn === 'function') state.touchListeners.start.add(fn); },
      offTouchStart(fn) { state.touchListeners.start.delete(fn); },
      onTouchMove(fn) { if (typeof fn === 'function') state.touchListeners.move.add(fn); },
      offTouchMove(fn) { state.touchListeners.move.delete(fn); },
      onTouchEnd(fn) { if (typeof fn === 'function') state.touchListeners.end.add(fn); },
      offTouchEnd(fn) { state.touchListeners.end.delete(fn); },
      onTouchCancel(fn) { if (typeof fn === 'function') state.touchListeners.cancel.add(fn); },
      offTouchCancel(fn) { state.touchListeners.cancel.delete(fn); },
      onKeyDown(fn) { if (typeof fn === 'function') state.keyListeners.down.add(fn); },
      offKeyDown(fn) { state.keyListeners.down.delete(fn); },
      onKeyUp(fn) { if (typeof fn === 'function') state.keyListeners.up.add(fn); },
      offKeyUp(fn) { state.keyListeners.up.delete(fn); },
      onShow(fn) { if (typeof fn === 'function') state.showListeners.add(fn); },
      onHide(fn) { if (typeof fn === 'function') state.hideListeners.add(fn); },
      reportAnalytics(name, data) { emitEvent(`analytics:${name}`, data); },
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

    window.DouyinXiaozhan = {
      version: '1.0.0',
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

  // ---------- Frame Sampler & Quantitative Metrics ----------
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

  function sampleCanvasMetrics(includeJpeg = false) {
    const canvases = listVisibleCanvases();
    if (!canvases.length) {
      const hasDom = viewport.textContent.trim().length > 0 || viewport.children.length > 0;
      return {
        hasCanvas: false,
        canvasSize: '0×0',
        isBlank: !hasDom,
        isFrozen: false,
        frameHash: hasDom ? `dom:${viewport.innerText.slice(0, 48)}` : 'empty',
        luminance: 0,
        dataUrl: '',
      };
    }
    const cv = canvases[canvases.length - 1];
    let isBlank = false;
    let hash = 2166136261;
    let mean = 0;
    let dataUrl = '';
    try {
      sampleCtx.clearRect(0, 0, 64, 64);
      for (const layer of canvases) {
        try { sampleCtx.drawImage(layer, 0, 0, 64, 64); } catch {}
      }
      const data = sampleCtx.getImageData(0, 0, 64, 64).data;
      let sum = 0, sumSq = 0;
      const n = 64 * 64;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        sum += lum;
        sumSq += lum * lum;
        if ((i & 31) === 0) {
          hash ^= data[i] + (data[i + 1] << 8) + (data[i + 2] << 16);
          hash = Math.imul(hash, 16777619) >>> 0;
        }
      }
      mean = sum / n;
      const variance = Math.max(0, sumSq / n - mean * mean);
      isBlank = variance < 1.5;
      if (includeJpeg) {
        const outW = Math.min(480, cv.width);
        const outH = Math.max(1, Math.round(cv.height * (outW / cv.width)));
        const exp = document.createElement('canvas');
        exp.width = outW;
        exp.height = outH;
        const ec = exp.getContext('2d');
        for (const layer of canvases) {
          try { ec.drawImage(layer, 0, 0, outW, outH); } catch {}
        }
        dataUrl = exp.toDataURL('image/jpeg', 0.82);
      }
    } catch {
      return { hasCanvas: true, canvasSize: `${cv.width}×${cv.height}`, isBlank: false, isFrozen: false, frameHash: 'tainted', luminance: 0, dataUrl: '' };
    }
    const fh = hash.toString(16).padStart(8, '0');
    if (!includeJpeg) {
      if (fh === state.prevFrameHash) state.frozenTicks++;
      else { state.prevFrameHash = fh; state.frozenTicks = 0; }
      state.isFrozen = state.frozenTicks >= 12;
    }
    state.frameHash = fh;
    state.isBlank = isBlank;
    return {
      hasCanvas: true,
      canvasSize: `${cv.width}×${cv.height}`,
      isBlank: state.isBlank,
      isFrozen: state.isFrozen,
      frameHash: fh,
      luminance: Math.round(mean),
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
      frameHash: state.frameHash,
      isBlank: state.isBlank,
      isFrozen: state.isFrozen,
      controlMode: state.controlMode,
      orientation: state.orientation,
      feedChrome: state.feedChrome,
      gameState: safeClone(state.gameState),
    };
  }

  const auditCanvas = document.createElement('canvas');
  auditCanvas.width = 160;
  auditCanvas.height = 160;
  const auditCtx = auditCanvas.getContext('2d', { willReadFrequently: true });

  function auditSafeArea() {
    const m = getSafeAreaMetrics();
    const vRect = viewport.getBoundingClientRect();
    const capX1 = Math.max(0, m.width - 104);
    const zones = [
      { id: 'capsule', name: '右上胶囊区', x1: capX1, y1: 0, x2: m.width, y2: m.top, pctThresh: 4 },
      { id: 'top', name: '顶部状态栏/安全区', x1: 0, y1: 0, x2: capX1, y2: m.top, pctThresh: 6 },
    ];
    if (m.bottom > 0) {
      zones.push({ id: 'bottom', name: '底部信息流遮挡区', x1: 0, y1: m.height - m.bottom, x2: m.width, y2: m.height, pctThresh: 6 });
    }
    if (m.right > 0) {
      zones.push({ id: 'right', name: '右侧互动栏遮挡区', x1: m.width - m.right, y1: Math.max(m.top, m.height - m.bottom - 280), x2: m.width, y2: m.height - m.bottom, pctThresh: 6 });
    }
    const collisions = [];

    // 1. DOM interactive controls
    for (const node of viewport.querySelectorAll('button, a, input, [role="button"], [data-interactive]')) {
      const r = node.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const x1 = r.left - vRect.left, y1 = r.top - vRect.top, x2 = r.right - vRect.left, y2 = r.bottom - vRect.top;
      for (const z of zones) {
        const ox = Math.max(0, Math.min(x2, z.x2) - Math.max(x1, z.x1));
        const oy = Math.max(0, Math.min(y2, z.y2) - Math.max(y1, z.y1));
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
          collisions.push({
            source: 'hitbox',
            zone: z.name,
            label: hb.label,
            overlapPx: Math.round(ox * oy),
          });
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
          for (let i = 3; i < pixels.length; i += 4) {
            if (pixels[i] < 20) transparentCount++;
          }
          const transparentRatio = transparentCount / total;
          if (transparentRatio < 0.35) continue; // skip opaque 3D/background canvases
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
    if (ts - state.lastMetricsEmit >= 500) {
      state.lastMetricsEmit = ts;
      const runSample = () => {
        const snap = sampleCanvasMetrics(false);
        const metrics = buildMetricsSnapshot();
        state.allFps.push(metrics.fps);
        if (state.allFps.length > 120) state.allFps.shift();
        if (metrics.fps > 0 && metrics.fps < state.minFps) state.minFps = metrics.fps;
        metrics.canvasSize = snap.canvasSize;
        metrics.isBlank = snap.isBlank;
        metrics.isFrozen = snap.isFrozen;
        metrics.frameHash = snap.frameHash;
        fpsPill.textContent = `${metrics.fps} FPS · ${metrics.frameMs}ms`;
        fpsPill.className = 'dy-fps-pill' + (metrics.fps >= 50 ? '' : metrics.fps >= 30 ? ' warn' : ' err');
        send('metrics', metrics);
      };
      if (typeof queueMicrotask === 'function') queueMicrotask(runSample);
      else setTimeout(runSample, 0);
    }
    requestAnimationFrame(rafLoop);
  }
  requestAnimationFrame(rafLoop);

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
      touchUp(0);
      touchUp(1);
      return { ok: true, action: type, maxMultiTouch: state.maxMultiTouch, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'rotate') {
      return runAgentAction({
        action: 'pinch',
        cx: act.cx ?? 0.5,
        cy: act.cy ?? 0.5,
        startDist: act.radius ?? 0.22,
        endDist: act.radius ?? 0.22,
        rotateDeg: act.deg ?? 90,
        steps: act.steps ?? 16,
        durationMs: act.durationMs ?? 500,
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
      else {
        dispatchKey('keydown', k);
        await sleep(act.holdMs ?? 120);
        dispatchKey('keyup', k);
      }
      return { ok: true, action: type, key: k, ms: Math.round(performance.now() - t0) };
    }
    if (type === 'wait') {
      await sleep(act.ms ?? 300);
      return { ok: true, action: type, ms: Math.round(performance.now() - t0) };
    }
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

  // ---------- Project Mounting (HTML or game.js/game.json) ----------
  function normPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');
  }

  function resolveAssetUrl(ref) {
    if (!ref || /^(https?:|data:|blob:|#)/i.test(ref)) return null;
    const key = normPath(ref);
    if (!(key in state.files)) return null;
    const val = state.files[key];
    if (typeof val === 'string' && val.startsWith('data:')) return val;
    const ext = (key.split('.').pop() || '').toLowerCase();
    const mime = MIME_BY_EXT[ext] || (ext === 'css' ? 'text/css' : ext === 'js' ? 'text/javascript' : 'text/plain');
    const url = URL.createObjectURL(new Blob([val], { type: mime }));
    state.blobUrls.push(url);
    return url;
  }

  function cleanupProject() {
    clearAllTouches();
    for (const u of state.blobUrls) { try { URL.revokeObjectURL(u); } catch {} }
    state.blobUrls = [];
    for (const s of document.querySelectorAll('script[data-dy-user], style[data-dy-user], link[data-dy-user]')) s.remove();
    viewport.textContent = '';
    primaryCanvas = null;
    state.gameState = {};
    state.reportedHitBoxes = [];
    state.errorCount = 0;
    state.frameTimes = [];
    state.allFps = [];
    state.minFps = 999;
    state.jankFrames = 0;
    state.maxMultiTouch = 0;
    state.prevFrameHash = '';
    state.frozenTicks = 0;
    state.isBlank = false;
    state.isFrozen = false;
    state.touchListeners = { start: new Set(), move: new Set(), end: new Set(), cancel: new Set() };
    state.keyListeners = { down: new Set(), up: new Set() };
    state.showListeners = new Set();
    state.hideListeners = new Set();
  }

  function runBlobScript(code, label, isModule = false) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(new Blob([String(code || '')], { type: 'text/javascript' }));
      state.blobUrls.push(url);
      const sc = document.createElement('script');
      if (isModule) sc.type = 'module';
      sc.src = url;
      sc.dataset.dyUser = label || 'user.js';
      sc.onload = () => resolve();
      sc.onerror = () => { emitConsole('error', [`Failed to execute ${label}`]); resolve(); };
      document.body.append(sc);
    });
  }

  async function mountProject(files) {
    const seq = ++state.runSeq;
    state.bootStartMs = performance.now();
    cleanupProject();
    state.files = {};
    for (const [k, v] of Object.entries(files || {})) state.files[normPath(k)] = v;

    installAssetInterceptors();
    installSdk();
    syncChrome();

    const htmlEntry = 'index.html' in state.files
      ? 'index.html'
      : Object.keys(state.files).find(k => k.toLowerCase().endsWith('.html'));

    if (htmlEntry) {
      const doc = new DOMParser().parseFromString(String(state.files[htmlEntry] || ''), 'text/html');
      const scripts = [];

      for (const st of doc.querySelectorAll('style')) {
        const s = document.createElement('style');
        s.dataset.dyUser = 'inline';
        s.textContent = rewriteCssUrls(st.textContent || '');
        document.head.append(s);
      }
      for (const lk of doc.querySelectorAll('link[rel="stylesheet"]')) {
        const href = lk.getAttribute('href') || '';
        const key = normPath(href);
        if (key in state.files) {
          const s = document.createElement('style');
          s.dataset.dyUser = key;
          s.textContent = rewriteCssUrls(String(state.files[key] || ''));
          document.head.append(s);
        } else if (/^https?:/i.test(href)) {
          emitConsole('warn', [`Blocked external stylesheet in sandbox: ${href}`]);
        }
      }
      for (const sc of doc.querySelectorAll('script')) {
        const src = sc.getAttribute('src') || '';
        const isModule = (sc.getAttribute('type') || '').toLowerCase() === 'module';
        if (src) {
          const key = normPath(src);
          if (key in state.files) scripts.push({ code: state.files[key], label: key, isModule });
          else if (/^https?:/i.test(src)) emitConsole('warn', [`Blocked external script in sandbox: ${src}`]);
        } else {
          scripts.push({ code: sc.textContent || '', label: 'inline.js', isModule });
        }
        sc.remove();
      }
      for (const node of doc.body.querySelectorAll('img, audio, video, source')) {
        const src = node.getAttribute('src');
        const resolved = resolveAssetUrl(src);
        if (resolved) node.setAttribute('src', resolved);
      }
      for (const ch of [...doc.body.childNodes]) {
        viewport.append(document.importNode(ch, true));
      }
      for (const sc of scripts) {
        if (seq !== state.runSeq) return;
        await runBlobScript(sc.code, sc.label, sc.isModule);
      }
    } else if ('game.js' in state.files) {
      if ('game.json' in state.files) {
        try {
          const cfg = JSON.parse(String(state.files['game.json'] || '{}'));
          if (cfg.deviceOrientation === 'landscape') state.orientation = 'landscape';
          syncChrome();
        } catch {}
      }
      window.tt.createCanvas();
      await runBlobScript(state.files['game.js'], 'game.js');
    } else {
      const msg = el('div', 'dy-toast', '未找到 index.html 或 game.js 入口文件');
      viewport.append(msg);
    }

    state.bootMs = performance.now() - state.bootStartMs;
    primaryCanvas = findPrimaryCanvas();
    emitStorage();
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
      syncChrome();
      await mountProject(m.files || {});
      return;
    }
    if (!sessionToken || m.token !== sessionToken) return;
    if (m.cmd === 'reload') await mountProject(m.files || state.files);
    else if (m.cmd === 'setDevice') { state.device = m.device; syncChrome(); }
    else if (m.cmd === 'setOrientation') { state.orientation = m.orientation === 'landscape' ? 'landscape' : 'portrait'; syncChrome(); }
    else if (m.cmd === 'setMode') {
      state.controlMode = m.controlMode || 'multitouch';
      if (typeof m.pinchLock === 'boolean') state.pinchLock = m.pinchLock;
      if (typeof m.pinMode === 'boolean') state.pinMode = m.pinMode;
      syncChrome();
    } else if (m.cmd === 'setFeedChrome') { state.feedChrome = !!m.enabled; syncChrome(); }
    else if (m.cmd === 'setSafeOverlay') { state.safeOverlay = !!m.enabled; syncChrome(); }
    else if (m.cmd === 'setVpad') { state.vpad = !!m.enabled; if (!state.vpad) { heldVKeys.clear(); syncVpadStickFromKeys(); } syncChrome(); }
    else if (m.cmd === 'setRecording') { state.recording = !!m.enabled; }
    else if (m.cmd === 'clearPinned') { clearAllTouches(); }
    else if (m.cmd === 'storageOp') {
      if (m.op === 'set') state.store.set(String(m.key), String(m.value ?? ''));
      else if (m.op === 'remove') state.store.delete(String(m.key));
      else if (m.op === 'clear') state.store.clear();
      emitStorage();
    } else if (m.cmd === 'cameraResult') {
      const entry = pendingCamera.get(m.reqId);
      if (entry) {
        pendingCamera.delete(m.reqId);
        clearTimeout(entry.timer);
        entry.resolve(m);
      }
    } else if (m.cmd === 'captureFrame') {
      send('rpcReply', { reqId: m.reqId, ok: true, result: { ...sampleCanvasMetrics(true), metrics: buildMetricsSnapshot() } });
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
        if (r.ok === false) {
          allOk = false;
          if (m.stopOnFail !== false) break;
        }
      }
      send('rpcReply', { reqId: m.reqId, ok: allOk, result: { ok: allOk, results, metrics: buildMetricsSnapshot() } });
    }
  });

  syncChrome();
  send('ready', {});
})();
