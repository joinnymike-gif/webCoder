/* WebIDE Developer Toolbox — Mobile Telegram Mini App Simulator Workbench
 * Embeds an opaque-origin sandbox (/tg-sandbox.html) implementing Telegram WebApp 9.0,
 * mobile themeParams, safe areas, Main/SecondaryButton, HMAC-SHA256 initData signer,
 * and 5-tab DevTools. */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  const FALLBACK_DEVICES = [
    { id: 'iphone15', name: 'iPhone 15 / 15 Pro', width: 393, height: 852, dpr: 3, notch: 'island', platform: 'ios' },
    { id: 'iphonese', name: 'iPhone SE (3rd Gen)', width: 375, height: 667, dpr: 2, notch: 'none', platform: 'ios' },
    { id: 'pixel8', name: 'Pixel 8 / 8a', width: 412, height: 915, dpr: 2.6, notch: 'punch', platform: 'android' },
    { id: 's25', name: 'Galaxy S25 / S24', width: 360, height: 780, dpr: 3, notch: 'punch', platform: 'android' },
  ];
  const CATALOG = window.WebIDEDeviceCatalog;
  const DEVICES = CATALOG ? CATALOG.getDevices({ includeTablet: false, includeLandscape: false, includePc: false }) : FALLBACK_DEVICES;

  const THEMES = {
    day: {
      labelZh: '日间 Day', labelEn: 'Day', scheme: 'light',
      params: {
        bg_color: '#ffffff', text_color: '#000000', hint_color: '#999999', link_color: '#2481cc',
        button_color: '#2481cc', button_text_color: '#ffffff', secondary_bg_color: '#efeff3',
        header_bg_color: '#ffffff', bottom_bar_bg_color: '#f4f4f5', accent_text_color: '#2481cc',
        section_bg_color: '#ffffff', section_header_text_color: '#6d6d71', subtitle_text_color: '#999999',
        destructive_text_color: '#ff3b30', section_separator_color: '#e5e5ea',
      },
    },
    night: {
      labelZh: '夜间 Night', labelEn: 'Night', scheme: 'dark',
      params: {
        bg_color: '#17212b', text_color: '#f5f5f5', hint_color: '#708499', link_color: '#6ab3f3',
        button_color: '#5288c1', button_text_color: '#ffffff', secondary_bg_color: '#232e3c',
        header_bg_color: '#17212b', bottom_bar_bg_color: '#17212b', accent_text_color: '#6ab3f3',
        section_bg_color: '#1e2a36', section_header_text_color: '#6ab3f3', subtitle_text_color: '#708499',
        destructive_text_color: '#ec3942', section_separator_color: '#0e1621',
      },
    },
    iosTinted: {
      labelZh: 'iOS 柔蓝', labelEn: 'iOS Tinted', scheme: 'dark',
      params: {
        bg_color: '#1c1c1e', text_color: '#ffffff', hint_color: '#98989e', link_color: '#3e88f7',
        button_color: '#3e88f7', button_text_color: '#ffffff', secondary_bg_color: '#000000',
        header_bg_color: '#1c1c1e', bottom_bar_bg_color: '#1c1c1e', accent_text_color: '#3e88f7',
        section_bg_color: '#2c2c2e', section_header_text_color: '#98989e', subtitle_text_color: '#98989e',
        destructive_text_color: '#ff453a', section_separator_color: '#38383a',
      },
    },
    androidClassic: {
      labelZh: 'Android 经典', labelEn: 'Android Classic', scheme: 'light',
      params: {
        bg_color: '#ffffff', text_color: '#222222', hint_color: '#8d969c', link_color: '#168acd',
        button_color: '#40a7e3', button_text_color: '#ffffff', secondary_bg_color: '#f0f0f0',
        header_bg_color: '#517da2', bottom_bar_bg_color: '#ffffff', accent_text_color: '#168acd',
        section_bg_color: '#ffffff', section_header_text_color: '#168acd', subtitle_text_color: '#8d969c',
        destructive_text_color: '#e53935', section_separator_color: '#e4e4e4',
      },
    },
    amoled: {
      labelZh: 'AMOLED 纯黑', labelEn: 'AMOLED Black', scheme: 'dark',
      params: {
        bg_color: '#000000', text_color: '#ffffff', hint_color: '#7d7d7d', link_color: '#2ea6ff',
        button_color: '#2ea6ff', button_text_color: '#ffffff', secondary_bg_color: '#121212',
        header_bg_color: '#000000', bottom_bar_bg_color: '#0a0a0a', accent_text_color: '#2ea6ff',
        section_bg_color: '#141414', section_header_text_color: '#7d7d7d', subtitle_text_color: '#7d7d7d',
        destructive_text_color: '#ff5252', section_separator_color: '#222222',
      },
    },
  };

  const TEXT_EXT_RE = /\.(html|htm|css|js|mjs|json|svg|txt|md)$/i;
  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
  };

  function makeToken() {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  }

  // ---------- Web Crypto HMAC-SHA256 Telegram initData Signer ----------
  async function hmacBytes(keyBytes, msgStr) {
    const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msgStr));
    return new Uint8Array(sig);
  }

  function toHex(u8) {
    return [...u8].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function buildSignedInitData(userObj, botToken, startParam = '') {
    const authDate = Math.floor(Date.now() / 1000);
    const queryId = 'AAHdF6IQAAAAAN0XohDhrOrc';
    const userJson = JSON.stringify(userObj);
    const pairs = [
      ['auth_date', String(authDate)],
      ['query_id', queryId],
      ['user', userJson],
    ];
    if (startParam) pairs.push(['start_param', startParam]);
    pairs.sort((a, b) => a[0].localeCompare(b[0]));
    const dataCheck = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
    let hash = 'demo_unsigned_hash';
    if (botToken && crypto?.subtle) {
      const secret = await hmacBytes(new TextEncoder().encode('WebAppData'), botToken);
      hash = toHex(await hmacBytes(secret, dataCheck));
    }
    const qs = new URLSearchParams(pairs);
    qs.set('hash', hash);
    return {
      initData: qs.toString(),
      initDataUnsafe: { query_id: queryId, user: userObj, auth_date: authDate, start_param: startParam || undefined, hash },
    };
  }

  // ---------- Pure-JS ZIP Reader / Writer ----------
  const CRC_TAB = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TAB[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function bytesToDataUrl(u8, path) {
    let bin = '';
    for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
    const ext = (String(path).split('.').pop() || '').toLowerCase();
    return `data:${MIME_BY_EXT[ext] || 'application/octet-stream'};base64,${btoa(bin)}`;
  }

  async function inflateRaw(u8) {
    if (typeof DecompressionStream !== 'function') throw new Error('Browser lacks DecompressionStream(deflate-raw)');
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }

  async function readZipFiles(arrayBuf) {
    const u8 = new Uint8Array(arrayBuf);
    const dv = new DataView(arrayBuf);
    const td = new TextDecoder('utf-8');
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Invalid ZIP file');
    const cdSize = dv.getUint32(eocd + 12, true);
    const cdOff = dv.getUint32(eocd + 16, true);
    const files = {};
    let pos = cdOff;
    while (pos + 46 <= cdOff + cdSize && pos + 46 <= u8.length) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const fnLen = dv.getUint16(pos + 28, true);
      const exLen = dv.getUint16(pos + 30, true);
      const cmLen = dv.getUint16(pos + 32, true);
      const lfhOff = dv.getUint32(pos + 42, true);
      const name = td.decode(u8.subarray(pos + 46, pos + 46 + fnLen)).replace(/\\/g, '/').replace(/^\/+/, '');
      pos += 46 + fnLen + exLen + cmLen;
      if (!name || name.endsWith('/') || name.includes('__MACOSX/')) continue;
      if (lfhOff + 30 > u8.length) continue;
      const dataStart = lfhOff + 30 + dv.getUint16(lfhOff + 26, true) + dv.getUint16(lfhOff + 28, true);
      const slice = u8.subarray(dataStart, dataStart + compSize);
      const raw = method === 0 ? slice : method === 8 ? await inflateRaw(slice) : null;
      if (!raw) continue;
      if (TEXT_EXT_RE.test(name)) files[name] = td.decode(raw);
      else if (MIME_BY_EXT[(name.split('.').pop() || '').toLowerCase()]) files[name] = bytesToDataUrl(raw, name);
    }
    if ('index.html' in files) return files;
    const htmlKey = Object.keys(files).find(k => k.endsWith('/index.html'));
    if (htmlKey) {
      const prefix = htmlKey.slice(0, -'index.html'.length);
      const out = {};
      for (const k of Object.keys(files)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = files[k];
      return out;
    }
    return files;
  }

  function buildZipBlob(filesMap) {
    const te = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const [rawName, val] of Object.entries(filesMap)) {
      const nameBytes = te.encode(String(rawName).replace(/^\/+/, ''));
      let dataBytes;
      if (typeof val === 'string' && val.startsWith('data:') && val.includes(';base64,')) {
        const bin = atob(val.slice(val.indexOf(';base64,') + 8));
        dataBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) dataBytes[i] = bin.charCodeAt(i);
      } else dataBytes = te.encode(String(val ?? ''));
      const crc = crc32(dataBytes);
      const lfh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lfh.buffer);
      ldv.setUint32(0, 0x04034b50, true); ldv.setUint16(4, 20, true);
      ldv.setUint32(14, crc, true); ldv.setUint32(18, dataBytes.length, true);
      ldv.setUint32(22, dataBytes.length, true); ldv.setUint16(26, nameBytes.length, true);
      lfh.set(nameBytes, 30);
      parts.push(lfh, dataBytes);
      const ch = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true);
      cdv.setUint32(16, crc, true); cdv.setUint32(20, dataBytes.length, true);
      cdv.setUint32(24, dataBytes.length, true); cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      central.push(ch);
      offset += lfh.length + dataBytes.length;
    }
    const cdSize = central.reduce((s, x) => s + x.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true); edv.setUint16(8, central.length, true);
    edv.setUint16(10, central.length, true); edv.setUint32(12, cdSize, true); edv.setUint32(16, offset, true);
    return new Blob([...parts, ...central, eocd], { type: 'application/zip' });
  }

  // ---------- 4 Built-in Mobile Telegram Templates ----------
  function createTemplates() {
    return {
      showcase: {
        nameZh: '移动端完整能力展示 (9.0)',
        nameEn: 'Mobile SDK 9.0 Showcase',
        files: {
          'index.html': `<!doctype html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>WebIDE TMA Demo</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <div class="app">\n    <div class="card hero">\n      <div class="avatar" id="avatar">TG</div>\n      <div>\n        <div class="name" id="userName">Loading...</div>\n        <div class="sub" id="meta">API 9.0 · theme adaptive</div>\n      </div>\n    </div>\n\n    <div class="card">\n      <div class="label">Viewport &amp; Fullscreen 8.0</div>\n      <div class="row">\n        <button class="btn" id="btnExpand">Expand</button>\n        <button class="btn" id="btnFs">Fullscreen</button>\n        <button class="btn" id="btnExitFs">Exit FS</button>\n      </div>\n    </div>\n\n    <div class="card">\n      <div class="label">Haptics &amp; Native Dialogs</div>\n      <div class="row">\n        <button class="btn" id="btnHaptic">Haptic</button>\n        <button class="btn" id="btnPopup">Popup</button>\n        <button class="btn" id="btnQr">Scan QR</button>\n        <button class="btn" id="btnBio">Face ID</button>\n      </div>\n    </div>\n\n    <div class="card">\n      <div class="label">Storage (Cloud / Device)</div>\n      <div class="row">\n        <button class="btn" id="btnSaveCloud">Save Cloud</button>\n        <button class="btn" id="btnSaveDevice">Save Device</button>\n      </div>\n      <div class="sub" id="out" style="margin-top:8px">Tap any button to test Telegram.WebApp SDK.</div>\n    </div>\n  </div>\n  <script src="app.js"></script>\n</body>\n</html>\n`,
          'style.css': `body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; background: var(--tg-theme-secondary-bg-color); color: var(--tg-theme-text-color); }\n.app { padding: calc(12px + var(--tg-safe-area-inset-top) + var(--tg-content-safe-area-inset-top)) 14px calc(20px + var(--tg-safe-area-inset-bottom)); display: grid; gap: 12px; }\n.card { background: var(--tg-theme-section-bg-color); border-radius: 14px; padding: 14px; border: 1px solid var(--tg-theme-section-separator-color); }\n.hero { display: flex; align-items: center; gap: 12px; }\n.avatar { width: 46px; height: 46px; border-radius: 50%; background: var(--tg-theme-button-color); color: var(--tg-theme-button-text-color); display: grid; place-items: center; font-weight: 700; font-size: 17px; }\n.name { font-weight: 700; font-size: 16px; }\n.sub { font-size: 12.5px; color: var(--tg-theme-subtitle-text-color); }\n.label { font-size: 12px; font-weight: 600; color: var(--tg-theme-section-header-text-color); margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.04em; }\n.row { display: flex; flex-wrap: wrap; gap: 8px; }\n.btn { border: 0; border-radius: 10px; padding: 9px 12px; font-size: 13px; font-weight: 600; background: var(--tg-theme-button-color); color: var(--tg-theme-button-text-color); cursor: pointer; }\n.btn:active { opacity: 0.82; }\n`,
          'app.js': `const tg = window.Telegram.WebApp;\ntg.ready();\nconst user = tg.initDataUnsafe.user || { first_name: 'Guest', username: 'demo' };\ndocument.getElementById('userName').textContent = (user.first_name || '') + ' ' + (user.last_name || '');\ndocument.getElementById('avatar').textContent = (user.first_name || 'T').slice(0, 1).toUpperCase();\ndocument.getElementById('meta').textContent = '@' + (user.username || 'user') + ' · ' + tg.platform + ' · v' + tg.version;\nconst out = (msg) => { document.getElementById('out').textContent = msg; console.log(msg); };\n\ntg.MainButton.setParams({ text: 'Continue →', is_visible: true, has_shine_effect: true });\ntg.MainButton.onClick(() => { tg.HapticFeedback.notificationOccurred('success'); out('MainButton clicked!'); tg.showAlert('MainButton action triggered!'); });\ntg.SecondaryButton.setParams({ text: 'Options', is_visible: true, position: 'left' });\ntg.SecondaryButton.onClick(() => { tg.showConfirm('Toggle SettingsButton?', (ok) => { if (ok) tg.SettingsButton.show(); }); });\ntg.BackButton.show();\ntg.BackButton.onClick(() => tg.showAlert('BackButton clicked'));\n\ndocument.getElementById('btnExpand').onclick = () => tg.expand();\ndocument.getElementById('btnFs').onclick = () => tg.requestFullscreen();\ndocument.getElementById('btnExitFs').onclick = () => tg.exitFullscreen();\ndocument.getElementById('btnHaptic').onclick = () => { tg.HapticFeedback.impactOccurred('heavy'); out('Haptic impact sent'); };\ndocument.getElementById('btnPopup').onclick = () => tg.showPopup({ title: 'Telegram Popup', message: 'Native mobile dialog test', buttons: [{ id: 'del', type: 'destructive', text: 'Delete' }, { id: 'ok', type: 'ok' }] }, (id) => out('Popup button: ' + id));\ndocument.getElementById('btnQr').onclick = () => tg.showScanQrPopup({ text: 'Scan demo QR' }, (data) => { out('QR: ' + data); return true; });\ndocument.getElementById('btnBio').onclick = () => tg.BiometricManager.init(() => tg.BiometricManager.authenticate({ reason: 'Verify purchase' }, (ok, tok) => out('Biometric: ' + ok + ' ' + tok)));\ndocument.getElementById('btnSaveCloud').onclick = () => tg.CloudStorage.setItem('profile_ts', new Date().toLocaleTimeString(), () => out('Saved to CloudStorage'));\ndocument.getElementById('btnSaveDevice').onclick = () => tg.DeviceStorage.setItem('theme_seen', tg.colorScheme, () => out('Saved to DeviceStorage'));\n`,
        },
      },

      stars: {
        nameZh: 'Telegram Stars 商店',
        nameEn: 'Telegram Stars Shop',
        files: {
          'index.html': `<!doctype html><html><head><meta charset="utf-8"><title>Stars Store</title><link rel="stylesheet" href="style.css"></head>\n<body><div class="wrap" id="list"></div><script src="app.js"></script></body></html>\n`,
          'style.css': `body{margin:0;font-family:-apple-system,sans-serif;background:var(--tg-theme-secondary-bg-color);color:var(--tg-theme-text-color)}.wrap{padding:14px;display:grid;gap:10px}.item{display:flex;align-items:center;justify-content:space-between;background:var(--tg-theme-section-bg-color);border-radius:14px;padding:14px;border:1px solid var(--tg-theme-section-separator-color)}.t{font-weight:700}.s{font-size:12px;color:var(--tg-theme-subtitle-text-color)}.add{border:0;border-radius:10px;padding:8px 14px;background:var(--tg-theme-button-color);color:var(--tg-theme-button-text-color);font-weight:600;cursor:pointer}\n`,
          'app.js': `const tg = window.Telegram.WebApp; tg.ready(); tg.expand();\nconst goods = [{id:1,name:'Pro Sticker Pack',stars:50},{id:2,name:'Custom Theme Slot',stars:120},{id:3,name:'Bot Boost (30d)',stars:300}];\nlet cart = [];\nfunction syncBtns(){\n  const total = cart.reduce((s,x)=>s+x.stars,0);\n  if(!cart.length){ tg.MainButton.hide(); tg.SecondaryButton.hide(); return; }\n  tg.MainButton.setParams({ text: 'Pay ⭐ ' + total + ' Stars', is_visible: true, has_shine_effect: true });\n  tg.SecondaryButton.setParams({ text: 'Clear ('+cart.length+')', is_visible: true, position: 'left' });\n}\ntg.MainButton.onClick(() => tg.openInvoice('invoice://stars/' + Date.now(), (st) => {\n  if(st === 'paid'){ cart = []; syncBtns(); tg.showAlert('Payment successful!'); tg.HapticFeedback.notificationOccurred('success'); }\n}));\ntg.SecondaryButton.onClick(() => { cart = []; syncBtns(); });\nconst host = document.getElementById('list');\ngoods.forEach(g => {\n  const card = document.createElement('div'); card.className = 'item';\n  const info = document.createElement('div');\n  const t = document.createElement('div'); t.className = 't'; t.textContent = g.name;\n  const s = document.createElement('div'); s.className = 's'; s.textContent = '⭐ ' + g.stars + ' Stars';\n  info.append(t, s);\n  const btn = document.createElement('button'); btn.className = 'add'; btn.textContent = '+ Add';\n  btn.onclick = () => { cart.push(g); tg.HapticFeedback.selectionChanged(); syncBtns(); };\n  card.append(info, btn); host.append(card);\n});\n`,
        },
      },

      layout: {
        nameZh: '安全区与移动端适配测试',
        nameEn: 'Safe-Area & Viewport Tester',
        files: {
          'index.html': `<!doctype html><html><head><meta charset="utf-8"><title>Safe Area Lab</title><link rel="stylesheet" href="style.css"></head>\n<body><div class="box"><div class="card"><h3>Live Viewport Metrics</h3><pre id="metrics"></pre></div><div class="card"><p>Toggle <b>Fullscreen 8.0</b>, <b>Safe-Area Ruler</b>, and <b>Keyboard</b> in the toolbar above to verify responsive layout.</p><button id="fs" class="btn">Toggle Fullscreen</button></div></div><script src="app.js"></script></body></html>\n`,
          'style.css': `body{margin:0;font-family:-apple-system,sans-serif;background:var(--tg-theme-bg-color);color:var(--tg-theme-text-color)}.box{min-height:var(--tg-viewport-height);padding:calc(12px + var(--tg-safe-area-inset-top) + var(--tg-content-safe-area-inset-top)) 14px calc(16px + var(--tg-safe-area-inset-bottom));display:grid;align-content:space-between;gap:12px}.card{background:var(--tg-theme-secondary-bg-color);border-radius:14px;padding:14px}pre{margin:0;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap}.btn{border:0;border-radius:10px;padding:10px 14px;background:var(--tg-theme-button-color);color:var(--tg-theme-button-text-color);font-weight:600}\n`,
          'app.js': `const tg = window.Telegram.WebApp; tg.ready(); tg.MainButton.setText('Sticky Bottom Test').show();\nfunction dump(){\n  document.getElementById('metrics').textContent = JSON.stringify({\n    platform: tg.platform,\n    isExpanded: tg.isExpanded,\n    isFullscreen: tg.isFullscreen,\n    viewportHeight: tg.viewportHeight,\n    viewportStableHeight: tg.viewportStableHeight,\n    safeAreaInset: tg.safeAreaInset,\n    contentSafeAreaInset: tg.contentSafeAreaInset,\n  }, null, 2);\n}\ntg.onEvent('viewportChanged', dump);\ntg.onEvent('safeAreaChanged', dump);\ntg.onEvent('contentSafeAreaChanged', dump);\ntg.onEvent('fullscreenChanged', dump);\ndocument.getElementById('fs').onclick = () => tg.isFullscreen ? tg.exitFullscreen() : tg.requestFullscreen();\ndump();\n`,
        },
      },

      blank: {
        nameZh: '空白起步模板',
        nameEn: 'Blank Starter',
        files: {
          'index.html': `<!doctype html><html><head><meta charset="utf-8"><title>Hello TMA</title></head>\n<body style="margin:0;padding:20px;font-family:-apple-system,sans-serif;background:var(--tg-theme-bg-color);color:var(--tg-theme-text-color)">\n  <h3>Hello Telegram Mini App</h3>\n  <p id="u">Loading user...</p>\n  <script>\n    const tg = window.Telegram.WebApp;\n    tg.ready();\n    document.getElementById('u').textContent = 'User: ' + (tg.initDataUnsafe.user?.first_name || 'Guest');\n  </script>\n</body></html>\n`,
        },
      },
    };
  }

  // ---------- Main Tool Module ----------
  M.telegram = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText, downloadBlob } = ctx;
    const templates = createTemplates();
    let files = { ...templates.showcase.files };
    let activeFile = 'index.html';
    let device = DEVICES[0];
    let zoom = 0.85;
    let mode = 'expanded';
    let themeKey = 'day';
    let themeParams = { ...THEMES.day.params };
    let colorScheme = THEMES.day.scheme;
    let safeOverlay = false;
    let keyboardOpen = false;
    let devTab = 'console';
    let sessionToken = makeToken();
    let frameReady = false;
    let bootSeq = 0;
    let consoleLogs = [];
    let eventLogs = [];
    let storageDump = { cloud: [], device: [], secure: [] };
    let storageBucket = 'cloud';
    let botToken = '123456:ABC-DEF-SimulatedBotToken';
    let userProfile = {
      id: 987654321,
      first_name: 'Alice',
      last_name: 'Dev',
      username: 'alice_tma',
      language_code: zh ? 'zh-hans' : 'en',
      is_premium: true,
    };
    let startParam = 'webide_demo';
    let currentInitData = { initData: '', initDataUnsafe: {} };
    let devRenderTimer = null;
    let devRenderNeedTabs = false;
    let devRenderNeedBody = false;
    let themeRafId = 0;

    const scheduleDevRender = ({ tabs = false, body = false } = {}) => {
      if (tabs) devRenderNeedTabs = true;
      if (body) devRenderNeedBody = true;
      if (devRenderTimer) return;
      devRenderTimer = setTimeout(() => {
        devRenderTimer = null;
        const doTabs = devRenderNeedTabs;
        const doBody = devRenderNeedBody;
        devRenderNeedTabs = false;
        devRenderNeedBody = false;
        if (doTabs) renderDevTabs();
        if (doBody) renderDevBody();
      }, 100);
    };

    const scheduleThemeSend = () => {
      if (themeRafId) return;
      themeRafId = requestAnimationFrame(() => {
        themeRafId = 0;
        sendToSandbox('setTheme', { colorScheme, themeParams });
      });
    };

    const sendToSandbox = (cmd, extra = {}) => {
      if (!frame.contentWindow || !frameReady) return;
      frame.contentWindow.postMessage({ __tgHost: 1, token: sessionToken, cmd, ...extra }, '*');
    };

    const refreshInitData = async (push = true) => {
      currentInitData = await buildSignedInitData(userProfile, botToken, startParam);
      if (push) sendToSandbox('setInitData', currentInitData);
    };

    const bootSandbox = async () => {
      await refreshInitData(false);
      sessionToken = makeToken();
      frameReady = false;
      frame.src = '/tg-sandbox.html?r=' + (++bootSeq);
    };

    const reloadSandbox = () => bootSandbox();

    // ---------- Toolbar ----------
    const bar = el('div', 'tb-row mp-toolbar');
    const tplSel = el('select', 'tb-sel mp-sel');
    for (const [k, v] of Object.entries(templates)) {
      const o = el('option', '', zh ? v.nameZh : v.nameEn); o.value = k; tplSel.append(o);
    }
    const devSel = el('select', 'tb-sel mp-sel');
    devSel.style.maxWidth = '240px';
    if (CATALOG) {
      CATALOG.populateDeviceSelect(devSel, { includeTablet: false, includeLandscape: false, includePc: false, selectedId: device.id, zh });
    } else {
      for (const d of DEVICES) {
        const o = el('option', '', `${d.name} ${d.width}×${d.height}`); o.value = d.id; devSel.append(o);
      }
    }
    const zoomSel = el('select', 'tb-sel mp-sel-sm');
    for (const z of [0.75, 0.85, 1]) {
      const o = el('option', '', `${Math.round(z * 100)}%`); o.value = String(z); if (z === zoom) o.selected = true; zoomSel.append(o);
    }
    const modeSel = el('select', 'tb-sel mp-sel-sm');
    for (const [id, lbl] of [
      ['compact', zh ? '半屏浮层' : 'Compact'],
      ['expanded', zh ? '展开' : 'Expanded'],
      ['fullscreen', zh ? '全屏 8.0' : 'Fullscreen'],
    ]) {
      const o = el('option', '', lbl); o.value = id; if (id === mode) o.selected = true; modeSel.append(o);
    }
    const themeSel = el('select', 'tb-sel mp-sel-sm');
    for (const [k, v] of Object.entries(THEMES)) {
      const o = el('option', '', zh ? v.labelZh : v.labelEn); o.value = k; themeSel.append(o);
    }

    const safeBtn = el('button', 'tb-btn sec sm', zh ? '📐 安全区' : '📐 Safe Area');
    const kbBtn = el('button', 'tb-btn sec sm', zh ? '⌨ 键盘' : '⌨ Keyboard');
    const camBtn = el('button', 'tb-btn sec sm', zh ? '📷 摄像头' : '📷 Camera');
    const runBtn = el('button', 'tb-btn sm', zh ? '▶ 运行' : '▶ Run');
    const wsBtn = el('button', 'tb-btn sec sm', zh ? '📂 导入工作区' : '📂 Workspace');
    const zipBtn = el('button', 'tb-btn sec sm', zh ? '📦 目录/ZIP' : '📦 Folder/ZIP');
    const expBtn = el('button', 'tb-btn sec sm', zh ? '💾 导出 ZIP' : '💾 Export');
    [safeBtn, kbBtn, camBtn, runBtn, wsBtn, zipBtn, expBtn].forEach(b => { b.type = 'button'; });

    const dirInp = el('input'); dirInp.type = 'file'; dirInp.webkitdirectory = true; dirInp.multiple = true; dirInp.hidden = true;
    const zipInp = el('input'); zipInp.type = 'file'; zipInp.accept = '.zip'; zipInp.hidden = true;

    bar.append(tplSel, devSel, zoomSel, modeSel, themeSel, safeBtn, kbBtn, camBtn, el('span', 'sp'), runBtn, wsBtn, zipBtn, expBtn, dirInp, zipInp);

    // ---------- Split Layout ----------
    const shell = el('div', 'mp-shell');
    const stageWrap = el('div', 'mp-stage-wrap');
    const infoBar = el('div', 'mp-route-bar');
    const infoTxt = el('span', 'mp-route-txt tb-mono', 'Telegram WebApp 9.0 · iOS · expanded');
    infoBar.append(infoTxt);

    const phoneFrameWrap = el('div', 'mp-phone-scroll');
    const phoneBezel = el('div', 'mp-bezel');
    const frame = document.createElement('iframe');
    frame.className = 'mp-iframe';
    frame.title = zh ? 'Telegram 小程序模拟器沙箱' : 'Telegram Mini App Sandbox';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms'); // opaque origin (no parent-origin access)
    frame.allow = 'camera; microphone';
    phoneBezel.append(frame);
    phoneFrameWrap.append(phoneBezel);
    stageWrap.append(infoBar, phoneFrameWrap);

    const applyPhoneSize = () => {
      phoneBezel.style.width = `${device.width}px`;
      phoneBezel.style.height = `${device.height}px`;
      phoneBezel.style.transform = `scale(${zoom})`;
      phoneBezel.style.marginBottom = `${Math.round(device.height * (zoom - 1))}px`;
      phoneBezel.style.marginRight = `${Math.round(device.width * (zoom - 1))}px`;
      infoTxt.textContent = `Telegram WebApp 9.0 · ${device.platform} · ${mode} · ${device.width}×${device.height}`;
    };
    applyPhoneSize();

    // Right: Editor + 5-Tab DevTools
    const rightCol = el('div', 'mp-right');
    const edCard = el('div', 'mp-editor-card');
    const edHead = el('div', 'mp-pane-head');
    const edTitle = el('span', 'mp-pane-title tb-mono', activeFile);
    const newFileBtn = el('button', 'tb-btn sec sm', zh ? '+ 新建' : '+ File');
    const delFileBtn = el('button', 'tb-btn sec sm', zh ? '删除' : 'Del');
    const saveRunBtn = el('button', 'tb-btn sm', zh ? '应用 (Ctrl+S)' : 'Apply (Ctrl+S)');
    [newFileBtn, delFileBtn, saveRunBtn].forEach(b => { b.type = 'button'; });
    edHead.append(el('span', '', zh ? '项目文件' : 'Files'), edTitle, el('span', 'sp'), newFileBtn, delFileBtn, saveRunBtn);

    const edSplit = el('div', 'mp-editor-split');
    const fileTree = el('div', 'mp-file-tree');
    const codeTa = el('textarea', 'mp-code-ta');
    codeTa.spellcheck = false;
    edSplit.append(fileTree, codeTa);
    edCard.append(edHead, edSplit);

    const renderFileTree = () => {
      fileTree.textContent = '';
      for (const p of Object.keys(files).sort()) {
        const b = el('button', 'mp-file-item' + (p === activeFile ? ' on' : ''), p);
        b.type = 'button';
        b.onclick = () => { activeFile = p; edTitle.textContent = p; renderFileTree(); };
        fileTree.append(b);
      }
      if (activeFile in files) {
        const v = files[activeFile];
        codeTa.disabled = typeof v === 'string' && v.startsWith('data:image/');
        codeTa.value = codeTa.disabled ? '[Binary image asset]' : String(v ?? '');
      }
    };

    const commitEditor = (andReload) => {
      if (activeFile && !codeTa.disabled) files[activeFile] = codeTa.value;
      if (andReload) reloadSandbox();
    };
    codeTa.addEventListener('input', () => { if (activeFile && !codeTa.disabled) files[activeFile] = codeTa.value; });
    codeTa.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); commitEditor(true); ctx.host?.toast?.(zh ? '已应用并重载' : 'Applied & reloaded'); }
    });
    saveRunBtn.onclick = () => commitEditor(true);
    newFileBtn.onclick = () => {
      const name = prompt(zh ? '新建文件路径：' : 'New file path:', 'helper.js');
      if (!name) return;
      const clean = name.replace(/\\/g, '/').replace(/^\/+/, '');
      if (clean && !(clean in files)) files[clean] = '';
      activeFile = clean; edTitle.textContent = clean; renderFileTree();
    };
    delFileBtn.onclick = () => {
      if (Object.keys(files).length <= 1) return;
      delete files[activeFile];
      activeFile = Object.keys(files).sort()[0] || '';
      edTitle.textContent = activeFile; renderFileTree();
    };

    // DevTools
    const dtCard = el('div', 'mp-dt-card');
    const dtTabs = el('div', 'mp-dt-tabs');
    const dtBody = el('div', 'mp-dt-body');
    const DT_DEFS = [
      ['console', 'Console'],
      ['events', 'Events'],
      ['initdata', 'initData'],
      ['theme', 'Theme'],
      ['storage', 'Storage'],
    ];

    const renderDevTabs = () => {
      dtTabs.textContent = '';
      for (const [id, lbl] of DT_DEFS) {
        const badge = id === 'console' && consoleLogs.length ? ` (${consoleLogs.length})`
          : id === 'events' && eventLogs.length ? ` (${eventLogs.length})` : '';
        const b = el('button', 'tb-tab' + (devTab === id ? ' on' : ''), lbl + badge);
        b.type = 'button';
        b.onclick = () => { devTab = id; renderDevTabs(); renderDevBody(); };
        dtTabs.append(b);
      }
      if (devTab === 'console' || devTab === 'events') {
        const clr = el('button', 'tb-btn sec sm', zh ? '清空' : 'Clear');
        clr.type = 'button'; clr.style.marginLeft = 'auto';
        clr.onclick = () => {
          if (devTab === 'console') consoleLogs = [];
          else eventLogs = [];
          renderDevTabs(); renderDevBody();
        };
        dtTabs.append(clr);
      }
    };

    const renderDevBody = () => {
      dtBody.textContent = '';
      if (devTab === 'console') {
        if (!consoleLogs.length) return dtBody.append(el('div', 'tb-lbl', zh ? '暂无日志输出' : 'No console logs yet'));
        for (const e of consoleLogs.slice(-120)) dtBody.append(el('div', `mp-log-row lvl-${e.level}`, `[${e.level.toUpperCase()}] ${e.text}`));
        dtBody.scrollTop = dtBody.scrollHeight;
      } else if (devTab === 'events') {
        if (!eventLogs.length) return dtBody.append(el('div', 'tb-lbl', zh ? '暂无 SDK 事件' : 'No SDK events yet'));
        for (const e of eventLogs.slice(-120).reverse()) {
          dtBody.append(el('div', 'mp-log-row tg-ev-row', `${new Date(e.time).toLocaleTimeString()}  ${e.name}  ${e.data ? JSON.stringify(e.data) : ''}`));
        }
      } else if (devTab === 'initdata') {
        const grid = el('div', 'tg-form-grid');
        const mkField = (lbl, val, onChange) => {
          const w = el('div', 'tb-col');
          const inp = el('input', 'tb-inp tb-mono'); inp.value = String(val ?? '');
          inp.oninput = () => onChange(inp.value);
          w.append(el('span', 'tb-lbl', lbl), inp);
          return w;
        };
        grid.append(
          mkField('User ID', userProfile.id, v => { userProfile.id = Number(v) || 0; }),
          mkField('First Name', userProfile.first_name, v => { userProfile.first_name = v; }),
          mkField('Last Name', userProfile.last_name, v => { userProfile.last_name = v; }),
          mkField('Username', userProfile.username, v => { userProfile.username = v; }),
          mkField('start_param', startParam, v => { startParam = v; }),
          mkField('Bot Token (HMAC-SHA256)', botToken, v => { botToken = v; }),
        );
        const rawTa = el('textarea', 'tb-ta tb-mono');
        rawTa.style.minHeight = '76px';
        rawTa.readOnly = true;
        rawTa.value = currentInitData.initData || '';
        const acts = el('div', 'tb-row');
        const signBtn = el('button', 'tb-btn sm', zh ? '重新签名并应用' : 'Re-sign & Apply');
        const cpBtn = el('button', 'tb-btn sec sm', zh ? '复制 initData' : 'Copy initData');
        signBtn.type = cpBtn.type = 'button';
        signBtn.onclick = async () => {
          await refreshInitData(true);
          rawTa.value = currentInitData.initData;
          ctx.host?.toast?.(zh ? 'HMAC-SHA256 签名已更新' : 'Signed initData updated');
        };
        cpBtn.onclick = () => copyText(rawTa.value);
        acts.append(signBtn, cpBtn);
        dtBody.append(grid, acts, rawTa);
      } else if (devTab === 'theme') {
        const grid = el('div', 'tg-theme-grid');
        for (const [k, val] of Object.entries(themeParams)) {
          const item = el('label', 'tg-theme-item');
          const pick = el('input');
          pick.type = 'color';
          pick.value = /^#[0-9a-f]{6}$/i.test(val) ? val : '#2481cc';
          pick.oninput = () => {
            themeParams[k] = pick.value;
            scheduleThemeSend();
          };
          item.append(pick, el('span', 'tb-mono', k));
          grid.append(item);
        }
        dtBody.append(grid);
      } else if (devTab === 'storage') {
        const tabs = el('div', 'tb-row');
        for (const b of ['cloud', 'device', 'secure']) {
          const bt = el('button', 'tb-tab' + (storageBucket === b ? ' on' : ''), `${b} (${(storageDump[b] || []).length})`);
          bt.type = 'button';
          bt.onclick = () => { storageBucket = b; renderDevBody(); };
          tabs.append(bt);
        }
        const addRow = el('div', 'tb-row');
        const kInp = el('input', 'tb-inp tb-mono'); kInp.placeholder = 'key'; kInp.style.width = '120px';
        const vInp = el('input', 'tb-inp tb-mono'); vInp.placeholder = 'value'; vInp.style.flex = '1';
        const sBtn = el('button', 'tb-btn sm', zh ? '写入' : 'Set');
        const cBtn = el('button', 'tb-btn danger sm', zh ? '清空' : 'Clear');
        sBtn.type = cBtn.type = 'button';
        sBtn.onclick = () => { if (!kInp.value.trim()) return; sendToSandbox('storageOp', { bucket: storageBucket, op: 'set', key: kInp.value.trim(), value: vInp.value }); kInp.value = ''; vInp.value = ''; };
        cBtn.onclick = () => sendToSandbox('storageOp', { bucket: storageBucket, op: 'clear' });
        addRow.append(kInp, vInp, sBtn, cBtn);
        const tbl = el('table', 'tb-table');
        const tbody = el('tbody');
        for (const it of storageDump[storageBucket] || []) {
          const tr = el('tr');
          const dBtn = el('button', 'tb-btn sec sm', '×'); dBtn.type = 'button';
          dBtn.onclick = () => sendToSandbox('storageOp', { bucket: storageBucket, op: 'remove', key: it.key });
          const td = el('td'); td.append(dBtn);
          tr.append(el('td', 'tb-mono', it.key), el('td', 'tb-mono', it.value), td);
          tbody.append(tr);
        }
        tbl.append(tbody);
        dtBody.append(tabs, addRow, tbl);
      }
    };

    dtCard.append(dtTabs, dtBody);
    rightCol.append(edCard, dtCard);
    shell.append(stageWrap, rightCol);
    root.append(bar, shell);

    // ---------- Toolbar Actions ----------
    tplSel.onchange = () => {
      const tpl = templates[tplSel.value];
      if (!tpl) return;
      files = { ...tpl.files };
      activeFile = 'index.html' in files ? 'index.html' : Object.keys(files).sort()[0];
      edTitle.textContent = activeFile;
      consoleLogs = []; eventLogs = [];
      renderFileTree(); renderDevTabs(); renderDevBody(); reloadSandbox();
    };
    devSel.onchange = () => { device = (CATALOG ? CATALOG.findDevice(devSel.value, DEVICES) : DEVICES.find(d => d.id === devSel.value)) || DEVICES[0]; applyPhoneSize(); sendToSandbox('setDevice', { device }); };
    zoomSel.onchange = () => { zoom = Number(zoomSel.value) || 0.85; applyPhoneSize(); };
    modeSel.onchange = () => { mode = modeSel.value; applyPhoneSize(); sendToSandbox('setMode', { mode }); };
    themeSel.onchange = () => {
      themeKey = themeSel.value;
      const t = THEMES[themeKey] || THEMES.day;
      colorScheme = t.scheme; themeParams = { ...t.params };
      sendToSandbox('setTheme', { colorScheme, themeParams });
      if (devTab === 'theme') renderDevBody();
    };
    safeBtn.onclick = () => { safeOverlay = !safeOverlay; safeBtn.classList.toggle('on', safeOverlay); sendToSandbox('setSafeOverlay', { enabled: safeOverlay }); };
    kbBtn.onclick = () => { keyboardOpen = !keyboardOpen; kbBtn.classList.toggle('on', keyboardOpen); sendToSandbox('setKeyboard', { open: keyboardOpen }); };
    runBtn.onclick = () => commitEditor(true);

    wsBtn.onclick = async () => {
      if (!ctx.host?.listWorkspaceFiles || !ctx.host?.readWorkspaceFile) return ctx.host?.toast?.(zh ? '无法读取工作区' : 'Workspace read unavailable', 'warn');
      try {
        const list = await ctx.host.listWorkspaceFiles();
        if (!list?.length) return ctx.host?.toast?.(zh ? '请先打开一个工作区' : 'Open a workspace first', 'warn');
        const next = {};
        for (const rel of list) {
          if (TEXT_EXT_RE.test(rel)) next[rel] = (await ctx.host.readWorkspaceFile(rel))?.text ?? '';
          else if (MIME_BY_EXT[(rel.split('.').pop() || '').toLowerCase()] && ctx.host.readWorkspaceBytes) {
            const u8 = await ctx.host.readWorkspaceBytes(rel);
            if (u8 && u8.length <= 2 * 1024 * 1024) next[rel] = bytesToDataUrl(u8, rel);
          }
        }
        if (!('index.html' in next)) return ctx.host?.toast?.(zh ? '未找到 index.html' : 'No index.html found', 'warn');
        files = next; activeFile = 'index.html'; edTitle.textContent = activeFile; renderFileTree(); reloadSandbox();
      } catch (e) { ctx.host?.toast?.(e.message, 'error'); }
    };

    zipBtn.onclick = () => (confirm(zh ? '确定导入 ZIP；取消导入本地文件夹' : 'OK for ZIP; Cancel for local folder') ? zipInp : dirInp).click();
    zipInp.onchange = async () => {
      const f = zipInp.files?.[0]; zipInp.value = ''; if (!f) return;
      try {
        const next = await readZipFiles(await f.arrayBuffer());
        if (!Object.keys(next).some(k => k.endsWith('.html'))) throw new Error('No HTML entry found');
        files = next; activeFile = Object.keys(files).sort()[0]; edTitle.textContent = activeFile; renderFileTree(); reloadSandbox();
      } catch (e) { ctx.host?.toast?.(e.message, 'error'); }
    };
    dirInp.onchange = async () => {
      const list = [...(dirInp.files || [])]; dirInp.value = ''; if (!list.length) return;
      const next = {};
      for (const f of list) {
        const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/').replace(/^[^/]+\//, '');
        if (!rel) continue;
        if (TEXT_EXT_RE.test(rel)) next[rel] = await f.text();
        else if (MIME_BY_EXT[(rel.split('.').pop() || '').toLowerCase()] && f.size <= 2 * 1024 * 1024) next[rel] = bytesToDataUrl(new Uint8Array(await f.arrayBuffer()), rel);
      }
      if (!Object.keys(next).some(k => k.endsWith('.html'))) return ctx.host?.toast?.('No HTML entry found', 'warn');
      files = next; activeFile = Object.keys(files).sort()[0]; edTitle.textContent = activeFile; renderFileTree(); reloadSandbox();
    };
    expBtn.onclick = () => { commitEditor(false); downloadBlob(buildZipBlob(files), 'telegram-mini-app.zip'); };

    // ---------- Parent-side Native <dialog> Browser Camera & QR Scanner ----------
    let activeCamDlg = null;
    function openCameraDialog({ mode = 'qr', facing = 'environment', title } = {}) {
      if (activeCamDlg) {
        try { activeCamDlg.close(); } catch {}
        activeCamDlg = null;
      }
      return new Promise((resolve) => {
        let settled = false;
        let stream = null;
        let scanTimer = null;
        let curFacing = facing === 'user' ? 'user' : 'environment';
        let curDeviceId = '';
        let mirror = curFacing === 'user';

        const finish = (res) => {
          if (settled) return;
          settled = true;
          resolve(res);
        };

        const dlg = document.createElement('dialog');
        dlg.className = 'cam-dlg';
        dlg.setAttribute('closedby', 'any');
        dlg.setAttribute('aria-labelledby', 'tg-cam-title');
        if (!('closedBy' in HTMLDialogElement.prototype)) {
          const outside = (e) => {
            const r = dlg.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
          };
          let pressedOut = false;
          dlg.addEventListener('pointerdown', (e) => { pressedOut = outside(e); });
          dlg.addEventListener('pointerup', (e) => { if (pressedOut && outside(e)) dlg.close(); });
        }

        const hd = el('div', 'tb-row');
        const h1 = el('h1', 'cam-title', title || (mode === 'qr' ? (zh ? 'Telegram 摄像头扫码' : 'Telegram QR Scanner') : (zh ? '浏览器摄像头测试' : 'Browser Camera Test')));
        h1.id = 'tg-cam-title';
        const statusEl = el('span', 'tb-badge warn', zh ? '请求权限中…' : 'Requesting…');
        hd.append(h1, el('span', 'sp'), statusEl);

        const stage = el('div', 'cam-stage');
        const video = document.createElement('video');
        video.className = 'cam-video' + (mirror ? ' mirror' : '');
        video.autoplay = true;
        video.playsInline = true;
        video.muted = true;
        stage.append(video);
        if (mode === 'qr') stage.append(el('div', 'cam-qr-frame'));
        const emptyEl = el('div', 'cam-empty', '');
        emptyEl.hidden = true;
        stage.append(emptyEl);

        const devRow = el('div', 'tb-row');
        const devSel = el('select', 'tb-sel');
        devSel.style.flex = '1';
        devSel.style.height = '26px';
        devSel.style.fontSize = '11px';
        devSel.hidden = true;
        const flipBtn = el('button', 'tb-btn sec sm', zh ? '🔄 切换镜头' : '🔄 Flip');
        const retryBtn = el('button', 'tb-btn sec sm', zh ? '重新请求权限' : 'Retry');
        const mirLbl = el('label', 'and-chk');
        const mirChk = document.createElement('input');
        mirChk.type = 'checkbox';
        mirChk.checked = mirror;
        mirLbl.append(mirChk, el('span', '', zh ? '镜像' : 'Mirror'));
        [flipBtn, retryBtn].forEach(b => { b.type = 'button'; });
        devRow.append(devSel, flipBtn, mirLbl, retryBtn);

        const stopStream = () => {
          if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
          if (stream) {
            try { stream.getTracks().forEach(t => t.stop()); } catch {}
            stream = null;
          }
          video.srcObject = null;
        };

        const startStream = async () => {
          stopStream();
          emptyEl.hidden = true;
          if (!navigator.mediaDevices?.getUserMedia) {
            statusEl.className = 'tb-badge err';
            statusEl.textContent = zh ? '不支持摄像头' : 'Unavailable';
            emptyEl.textContent = zh ? '当前上下文不支持 getUserMedia（需要 HTTPS 或 localhost）' : 'getUserMedia unavailable (requires HTTPS or localhost)';
            emptyEl.hidden = false;
            return;
          }
          statusEl.className = 'tb-badge warn';
          statusEl.textContent = zh ? '请求权限中…' : 'Requesting…';
          try {
            const constraint = curDeviceId
              ? { deviceId: { exact: curDeviceId } }
              : { facingMode: { ideal: curFacing } };
            const s = await navigator.mediaDevices.getUserMedia({ video: constraint, audio: false });
            if (!dlg.open) { s.getTracks().forEach(t => t.stop()); return; }
            stream = s;
            video.srcObject = s;
            const tr = s.getVideoTracks()[0];
            const st = tr?.getSettings?.() || {};
            if (st.deviceId) curDeviceId = st.deviceId;
            statusEl.className = 'tb-badge ok';
            statusEl.textContent = zh ? '● 摄像头就绪' : '● Camera live';
            try {
              const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
              if (devs.length) {
                devSel.replaceChildren();
                devs.forEach((d, idx) => {
                  const o = el('option', '', d.label || `${zh ? '摄像头' : 'Camera'} ${idx + 1}`);
                  o.value = d.deviceId;
                  o.selected = d.deviceId === curDeviceId;
                  devSel.append(o);
                });
                devSel.hidden = false;
              }
            } catch {}
            if (mode === 'qr' && typeof window.BarcodeDetector === 'function') {
              let detector = null;
              try {
                detector = new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39'] });
              } catch {
                try { detector = new window.BarcodeDetector(); } catch {}
              }
              if (detector) {
                scanTimer = setInterval(async () => {
                  if (!dlg.open || !stream || video.readyState < 2) return;
                  try {
                    const hits = await detector.detect(video);
                    const hit = hits?.find(h => h?.rawValue);
                    if (hit) {
                      finish({ ok: true, text: String(hit.rawValue), scanType: String(hit.format || 'QR_CODE').toUpperCase() });
                      dlg.close();
                    }
                  } catch {}
                }, 250);
              }
            }
          } catch (err) {
            statusEl.className = 'tb-badge err';
            statusEl.textContent = zh ? '权限拒绝/不可用' : 'Denied/Unavailable';
            emptyEl.textContent = `${err?.message || err?.name || (zh ? '无法打开摄像头' : 'Failed to open camera')}`;
            emptyEl.hidden = false;
          }
        };

        mirChk.onchange = () => {
          mirror = mirChk.checked;
          video.classList.toggle('mirror', mirror);
        };
        devSel.onchange = () => {
          curDeviceId = devSel.value;
          startStream();
        };
        flipBtn.onclick = () => {
          curDeviceId = '';
          curFacing = curFacing === 'user' ? 'environment' : 'user';
          mirror = curFacing === 'user';
          mirChk.checked = mirror;
          video.classList.toggle('mirror', mirror);
          startStream();
        };
        retryBtn.onclick = () => startStream();

        const foot = el('div', 'tb-row');
        if (mode === 'qr') {
          const hasBd = typeof window.BarcodeDetector === 'function';
          const hint = el('div', 'tb-lbl', hasBd
            ? (zh ? '对准二维码自动识别；无摄像头或需调试也可直接输入：' : 'Point camera at QR code to auto-scan, or enter text below:')
            : (zh ? '当前浏览器不支持原生 BarcodeDetector，请在下方输入二维码内容：' : 'BarcodeDetector unsupported here — enter QR text below:'));
          hint.style.whiteSpace = 'normal';
          const qrRow = el('div', 'tb-row');
          const qrInp = el('input', 'tb-inp tb-mono');
          qrInp.style.flex = '1';
          qrInp.value = 'https://t.me/WebIDEDemoBot?start=qr_ok';
          const okBtn = el('button', 'tb-btn sm', zh ? '确认文本' : 'Use Text');
          okBtn.type = 'button';
          okBtn.onclick = () => {
            finish({ ok: true, text: qrInp.value, scanType: 'QR_CODE' });
            dlg.close();
          };
          qrRow.append(qrInp, okBtn);
          const closeBtn = el('button', 'tb-btn sec sm', zh ? '关闭' : 'Close');
          closeBtn.type = 'button';
          closeBtn.onclick = () => dlg.close();
          foot.append(el('span', 'sp'), closeBtn);
          dlg.append(hd, stage, devRow, hint, qrRow, foot);
        } else {
          const snapBtn = el('button', 'tb-btn sm', zh ? '📸 拍照确认' : '📸 Capture Photo');
          snapBtn.type = 'button';
          snapBtn.autofocus = true;
          snapBtn.onclick = () => {
            if (!stream || !video.videoWidth) {
              ctx.host?.toast?.(zh ? '请等待摄像头画面就绪' : 'Wait for camera video frame', 'warn');
              return;
            }
            const cv = document.createElement('canvas');
            cv.width = video.videoWidth;
            cv.height = video.videoHeight;
            const cx = cv.getContext('2d');
            if (mirror) {
              cx.translate(cv.width, 0);
              cx.scale(-1, 1);
            }
            cx.drawImage(video, 0, 0, cv.width, cv.height);
            const dataUrl = cv.toDataURL('image/jpeg', 0.9);
            finish({ ok: true, dataUrl, size: Math.round(dataUrl.length * 0.75) });
            dlg.close();
          };
          const closeBtn = el('button', 'tb-btn sec sm', zh ? '关闭' : 'Close');
          closeBtn.type = 'button';
          closeBtn.onclick = () => dlg.close();
          foot.append(el('span', 'sp'), closeBtn, snapBtn);
          dlg.append(hd, stage, devRow, foot);
        }

        dlg.addEventListener('close', () => {
          stopStream();
          dlg.remove();
          if (activeCamDlg === dlg) activeCamDlg = null;
          finish({ ok: false, error: 'cancel' });
        });

        document.body.append(dlg);
        activeCamDlg = dlg;
        dlg.showModal();
        startStream();
      });
    }

    camBtn.onclick = async () => {
      const res = await openCameraDialog({
        mode: 'photo',
        facing: 'user',
        title: zh ? '浏览器摄像头测试' : 'Browser Camera Test',
      });
      if (res?.ok && res.dataUrl) {
        ctx.host?.toast?.(zh ? `已捕获照片 (~${Math.round((res.size || 0) / 1024)} KB)` : `Captured (~${Math.round((res.size || 0) / 1024)} KB)`);
      }
    };

    const onMsg = (e) => {
      if (e.source !== frame.contentWindow) return;
      const m = e.data;
      if (!m || m.__tgSandbox !== 1) return;
      if (m.type === 'ready') {
        frameReady = true;
        sendToSandbox('boot', {
          files, device, mode, colorScheme, themeParams, safeOverlay,
          initData: currentInitData.initData, initDataUnsafe: currentInitData.initDataUnsafe,
        });
        return;
      }
      if (m.token !== sessionToken) return;
      if (m.type === 'console') {
        consoleLogs.push(m.payload);
        if (consoleLogs.length > 300) consoleLogs.shift();
        scheduleDevRender({ tabs: true, body: devTab === 'console' });
      } else if (m.type === 'event') {
        eventLogs.push(m.payload);
        if (eventLogs.length > 300) eventLogs.shift();
        scheduleDevRender({ tabs: true, body: devTab === 'events' });
      } else if (m.type === 'storage') {
        storageDump = m.payload || { cloud: [], device: [], secure: [] };
        if (devTab === 'storage') scheduleDevRender({ body: true });
      } else if (m.type === 'mode') {
        mode = m.payload?.mode || mode;
        modeSel.value = mode;
        applyPhoneSize();
      } else if (m.type === 'requestReload') {
        bootSandbox();
      } else if (m.type === 'requestCamera') {
        const reqId = m.payload?.reqId;
        const mode = m.payload?.mode === 'photo' ? 'photo' : 'qr';
        const facing = m.payload?.facing === 'user' || m.payload?.facing === 'front' ? 'user' : 'environment';
        openCameraDialog({ mode, facing, title: m.payload?.title }).then((res) => {
          sendToSandbox('cameraResult', { reqId, ...res });
        });
      }
    };

    window.addEventListener('message', onMsg);
    ctx.onUnmount(() => {
      clearTimeout(devRenderTimer);
      if (themeRafId) cancelAnimationFrame(themeRafId);
      try { activeCamDlg?.close(); } catch {}
      window.removeEventListener('message', onMsg);
      frame.src = 'about:blank';
    });

    renderFileTree();
    renderDevTabs();
    renderDevBody();
    bootSandbox();
  };
})();
