/* WebIDE Douyin Xiaozhan AI Mini-Game Simulator
 * Embeds an opaque-origin sandbox (/dy-sandbox.html) supporting H5/Canvas/WebGL/ESM/WASM & game.js/game.json,
 * Shadow-DOM isolated Douyin Feed/Fullscreen chrome, PC + Mobile + True Multi-Touch controls,
 * virtual twin-stick pad, calibrated real-device safe areas & DPR, lifecycle/sensor/network/mock Lab,
 * 12-point real-device compliance audit, browser-local-only persistence, and Agent API (window.__DOUYIN_SIM__).
 * Strictly 100% browser-local: zero server interaction, zero dynamic code compilation, zero CDN. */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  const PERSIST_KEY = 'webide_dy_sim_v1';

  const FALLBACK_DEVICES = [
    { id: 'iphone15', name: 'iPhone 15 / 15 Pro', width: 393, height: 852, dpr: 3, notch: 'island', platform: 'ios' },
    { id: 'redminote14', name: 'Redmi Note 14 / 13', width: 360, height: 800, dpr: 3, notch: 'punch', platform: 'android' },
    { id: 'iphonese', name: 'iPhone SE (3rd Gen)', width: 375, height: 667, dpr: 2, notch: 'none', platform: 'ios' },
    { id: 'landPhone', name: '横屏旗舰', width: 852, height: 393, dpr: 3, notch: 'island', platform: 'ios', orient: 'landscape' },
    { id: 'pc', name: 'PC 宽屏预览', width: 960, height: 540, dpr: 1, notch: 'none', platform: 'pc', orient: 'landscape' },
  ];
  const CATALOG = window.WebIDEDeviceCatalog;
  const DEVICES = CATALOG ? CATALOG.getDevices({ includeLandscape: true, includeTablet: true, includePc: true }) : FALLBACK_DEVICES;

  const CONTROL_MODES = [
    ['multitouch', '✌️ 多点触控', 'Multi-Touch'],
    ['mobile', '📱 手机单指', 'Mobile Touch'],
    ['hybrid', '🔀 混合 (键鼠+多指)', 'Hybrid'],
    ['pc', '🖥 PC 键鼠', 'PC Mouse/Key'],
    ['agent', '🤖 Agent 托管', 'Agent Driven'],
  ];

  const DEFAULT_ENV = {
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
  };

  const TEXT_EXT_RE = /\.(html?|css|js|mjs|json|txt|svg|md)$/i;
  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
    woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
    wasm: 'application/wasm',
  };

  function makeToken() {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function loadLocalPersist() {
    try {
      const raw = window.localStorage.getItem(PERSIST_KEY);
      if (!raw) return { env: {}, tt: [], ls: [], archive: '' };
      const parsed = JSON.parse(raw);
      return {
        env: parsed.env && typeof parsed.env === 'object' ? parsed.env : {},
        tt: Array.isArray(parsed.tt) ? parsed.tt : [],
        ls: Array.isArray(parsed.ls) ? parsed.ls : [],
        archive: typeof parsed.archive === 'string' ? parsed.archive : '',
      };
    } catch {
      return { env: {}, tt: [], ls: [], archive: '' };
    }
  }

  function saveLocalPersist(data) {
    try {
      window.localStorage.setItem(PERSIST_KEY, JSON.stringify(data));
    } catch {}
  }

  function clearLocalPersist() {
    try { window.localStorage.removeItem(PERSIST_KEY); } catch {}
  }

  function bytesToDataUrl(u8, path) {
    const ext = (path.split('.').pop() || '').toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) {
      bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    }
    return `data:${mime};base64,${btoa(bin)}`;
  }

  function stripCodeComments(text) {
    return String(text || '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  }

  // ---------- Self-Contained ZIP Reader/Writer ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  async function inflateRawBytes(u8) {
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(u8);
    w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }

  async function readZipFiles(buf) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Invalid ZIP archive');
    const cdOffset = dv.getUint32(eocd + 16, true);
    const cdSize = dv.getUint32(eocd + 12, true);
    const dec = new TextDecoder();
    const out = {};
    let pos = cdOffset;
    while (pos + 46 <= cdOffset + cdSize) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const fnLen = dv.getUint16(pos + 28, true);
      const exLen = dv.getUint16(pos + 30, true);
      const cmLen = dv.getUint16(pos + 32, true);
      const lfh = dv.getUint32(pos + 42, true);
      const name = dec.decode(u8.subarray(pos + 46, pos + 46 + fnLen)).replace(/\\/g, '/').replace(/^\/+/, '');
      pos += 46 + fnLen + exLen + cmLen;
      if (!name || name.endsWith('/')) continue;
      const lfn = dv.getUint16(lfh + 26, true);
      const lex = dv.getUint16(lfh + 28, true);
      const dataOff = lfh + 30 + lfn + lex;
      const slice = u8.subarray(dataOff, dataOff + compSize);
      const raw = method === 0 ? slice : method === 8 ? await inflateRawBytes(slice) : null;
      if (!raw) continue;
      if (TEXT_EXT_RE.test(name)) out[name] = dec.decode(raw);
      else if (MIME_BY_EXT[(name.split('.').pop() || '').toLowerCase()] && raw.length <= 4 * 1024 * 1024) {
        out[name] = bytesToDataUrl(raw, name);
      }
    }
    const keys = Object.keys(out);
    if (keys.length && !('index.html' in out) && !('game.js' in out)) {
      const firstSeg = keys[0].split('/')[0];
      if (firstSeg && keys.every(k => k.startsWith(firstSeg + '/'))) {
        const stripped = {};
        for (const k of keys) stripped[k.slice(firstSeg.length + 1)] = out[k];
        return stripped;
      }
    }
    return out;
  }

  const SHARED_ENCODER = new TextEncoder();

  function rawByteLen(val) {
    const s = String(val ?? '');
    if (s.startsWith('data:') && s.includes(';base64,')) {
      const b64 = s.slice(s.indexOf(';base64,') + 8);
      const len = b64.length;
      if (!len) return 0;
      let pad = 0;
      if (b64.charCodeAt(len - 1) === 61) pad++;
      if (len > 1 && b64.charCodeAt(len - 2) === 61) pad++;
      return Math.max(0, Math.floor((len * 3) / 4) - pad);
    }
    return SHARED_ENCODER.encode(s).length;
  }

  // Exact O(fileCount) STORE ZIP size calculation — zero atob(), zero Uint8Array, zero crc32()
  function estimateZipBytes(filesMap) {
    let total = 22; // EOCD
    for (const [name, content] of Object.entries(filesMap)) {
      const nameBytes = SHARED_ENCODER.encode(name).length;
      total += 30 + nameBytes + 46 + nameBytes + rawByteLen(content);
    }
    return total;
  }

  function buildZipBlob(files) {
    const enc = new TextEncoder();
    const locals = [];
    const central = [];
    let offset = 0;
    for (const [name, content] of Object.entries(files)) {
      const nb = enc.encode(name);
      let data;
      if (typeof content === 'string' && content.startsWith('data:') && content.includes(';base64,')) {
        const bin = atob(content.split(';base64,')[1]);
        data = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      } else {
        data = enc.encode(String(content ?? ''));
      }
      const c = crc32(data);
      const lh = new Uint8Array(30 + nb.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true); ldv.setUint16(4, 20, true);
      ldv.setUint32(14, c, true); ldv.setUint32(18, data.length, true); ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nb.length, true); lh.set(nb, 30);
      locals.push(lh, data);

      const ch = new Uint8Array(46 + nb.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true);
      cdv.setUint32(16, c, true); cdv.setUint32(20, data.length, true); cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nb.length, true); cdv.setUint32(42, offset, true); ch.set(nb, 46);
      central.push(ch);
      offset += lh.length + data.length;
    }
    const cdSize = central.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true); edv.setUint16(8, central.length, true);
    edv.setUint16(10, central.length, true); edv.setUint32(12, cdSize, true); edv.setUint32(16, offset, true);
    return new Blob([...locals, ...central, eocd], { type: 'application/zip' });
  }

  function buildSingleFileHtml(files) {
    const htmlEntry = 'index.html' in files ? 'index.html' : Object.keys(files).find(k => k.endsWith('.html'));
    if (!htmlEntry) {
      return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><title>Douyin Xiaozhan Preview</title></head><body style="margin:0;background:#090b16;"><script>${String(files['game.js'] || '')}</script></body></html>`;
    }
    let html = String(files[htmlEntry] || '');
    html = html.replace(/<link[^>]+href=["']([^"']+)["'][^>]*>/gi, (full, href) => {
      const key = href.replace(/^\.?\//, '');
      return key in files ? `<style>\n${files[key]}\n</style>` : full;
    });
    html = html.replace(/<script([^>]+)src=["']([^"']+)["'][^>]*><\/script>/gi, (full, attrs, src) => {
      const key = src.replace(/^\.?\//, '');
      return key in files ? `<script${attrs}>\n${files[key]}\n</script>` : full;
    });
    return html;
  }

  // ---------- 5 Built-in Douyin Xiaozhan Game Templates ----------
  function createTemplates() {
    return {
      xiaozhanSdk3: {
        nameZh: '小站 SDK 3.0 双场景 (外竖里横 · window.dy)',
        nameEn: 'Xiaozhan SDK 3.0 Dual-Scene (window.dy)',
        files: {
          'openplay.json': JSON.stringify({
            schema: 'douyin-interact-bridge',
            name: '星轨弹球 (SDK 3.0)',
            feed_only: false,
            feedOrientation: 'portrait',
            deviceOrientation: 'landscape',
            customDetailEntryButton: false,
          }, null, 2),
          'index.html': `<!doctype html>\n<html lang="zh-CN">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <canvas id="c"></canvas>\n  <script src="douyin-interact-bridge-sdk.js"></script>\n  <script src="app.js"></script>\n</body>\n</html>\n`,
          'style.css': `html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#080914;touch-action:none}\n#c{display:block;width:100%;height:100%}\n`,
          'app.js': `(() => {\n  const cv = document.getElementById('c');\n  const ctx = cv.getContext('2d');\n  let W = 393, H = 852, safe = { left: 0, top: 96, right: 325, bottom: 704, width: 325, height: 608 };\n  let scene = 'feed', score = 0, best = 0, visible = true, frameId = null, lastTs = 0;\n  const orb = { x: 180, y: 320, vx: 170, vy: 140, r: 16 };\n\n  function resize() {\n    const dpr = Math.min(3, window.devicePixelRatio || 1);\n    W = window.innerWidth; H = window.innerHeight;\n    cv.width = Math.max(1, Math.round(W * dpr));\n    cv.height = Math.max(1, Math.round(H * dpr));\n    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);\n  }\n  window.addEventListener('resize', resize);\n  resize();\n\n  async function loadBest() {\n    const res = await window.dy?.loadArchive?.();\n    if (res?.ok && res.exist) {\n      try { best = Number(JSON.parse(res.archive).best) || 0; } catch {}\n    }\n  }\n\n  async function saveBest() {\n    if (score > best) {\n      best = score;\n      await window.dy?.saveArchive?.(JSON.stringify({ best, scene, updatedAt: Date.now() }));\n    }\n  }\n\n  function draw(ts) {\n    if (!visible) { frameId = null; return; }\n    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;\n    lastTs = ts;\n\n    const bx1 = safe.left + orb.r, bx2 = Math.max(bx1 + 20, safe.right - orb.r);\n    const by1 = safe.top + orb.r + 36, by2 = Math.max(by1 + 20, safe.bottom - orb.r - 28);\n    orb.x += orb.vx * dt; orb.y += orb.vy * dt;\n    if (orb.x < bx1) { orb.x = bx1; orb.vx = Math.abs(orb.vx); }\n    if (orb.x > bx2) { orb.x = bx2; orb.vx = -Math.abs(orb.vx); }\n    if (orb.y < by1) { orb.y = by1; orb.vy = Math.abs(orb.vy); }\n    if (orb.y > by2) { orb.y = by2; orb.vy = -Math.abs(orb.vy); }\n\n    ctx.fillStyle = scene === 'detail' ? '#07111a' : '#0b0816';\n    ctx.fillRect(0, 0, W, H);\n    ctx.strokeStyle = 'rgba(37,244,238,0.22)';\n    ctx.lineWidth = 1;\n    ctx.strokeRect(safe.left + 8, safe.top + 8, Math.max(20, safe.width - 16), Math.max(20, safe.height - 16));\n\n    ctx.fillStyle = scene === 'detail' ? '#25f4ee' : '#fe2c55';\n    ctx.beginPath(); ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2); ctx.fill();\n\n    ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 16px system-ui';\n    ctx.fillText((scene === 'detail' ? 'DETAIL 横屏畅玩' : 'FEED 竖屏预览') + ' · 得分 ' + score, safe.left + 18, safe.top + 28);\n    ctx.fillStyle = '#94a3b8'; ctx.font = '12px system-ui';\n    ctx.fillText('云存档最高分: ' + best + ' · 点击弹球加分', safe.left + 18, safe.top + 48);\n    ctx.fillStyle = 'rgba(226,232,240,0.58)'; ctx.font = '10px system-ui';\n    ctx.fillText('健康游戏忠告：抵制不良游戏，拒绝盗版游戏，适度游戏益脑。', safe.left + 18, safe.bottom - 14);\n\n    window.DouyinXiaozhan?.reportState({ scene, score, best });\n    frameId = requestAnimationFrame(draw);\n  }\n\n  function ensureLoop() {\n    if (visible && frameId === null) { lastTs = 0; frameId = requestAnimationFrame(draw); }\n  }\n\n  cv.addEventListener('pointerdown', (e) => {\n    if (Math.hypot(e.clientX - orb.x, e.clientY - orb.y) <= orb.r + 36) {\n      score += 10;\n      orb.vx *= -1.04; orb.vy *= 1.02;\n      window.dy?.vibrateShort?.({ type: 'light' });\n      saveBest();\n    }\n  });\n\n  window.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });\n\n  window.dy?.ready?.(() => {\n    window.dy.setPreferredFramesPerSecond?.(60);\n    window.dy.watchSafeArea?.((s) => { safe = s; });\n    window.dy.onLifecycleChange?.((ev) => {\n      if (ev.type === 'hide') { visible = false; saveBest(); }\n      else if (ev.type === 'show') { visible = true; ensureLoop(); }\n      else if (ev.type === 'scene') { scene = ev.sceneName || ev.scene; resize(); ensureLoop(); }\n    });\n    loadBest();\n    ensureLoop();\n    window.dy.deferFeedReady?.();\n  });\n})();\n`,
        },
      },

      neonDodge: {
        nameZh: '霓虹星际闪避 (PC + 多点触控)',
        nameEn: 'Neon Dodge (PC + Multi-Touch)',
        files: {
          'game.json': JSON.stringify({ deviceOrientation: 'portrait', name: '霓虹星际闪避' }, null, 2),
          'index.html': `<!doctype html>\n<html lang="zh-CN">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <canvas id="c"></canvas>\n  <div id="hud">\n    <div class="stat">得分 <b id="sc">0</b></div>\n    <div class="stat">生命 <b id="hp">3</b></div>\n    <div class="stat">波次 <b id="wv">1</b></div>\n  </div>\n  <div id="overlay">\n    <h1>霓虹星际闪避</h1>\n    <p class="tip">PC：WASD / 方向键移动，空格释放脉冲<br>手机：左半屏拖动，右半屏连点激光，双指缩放 EMP</p>\n    <button id="startBtn" type="button">开始挑战</button>\n    <div class="notice">健康游戏忠告：抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。</div>\n  </div>\n  <script src="game.js"></script>\n</body>\n</html>\n`,
          'style.css': `html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#070812;font-family:-apple-system,"PingFang SC",sans-serif;color:#f8fafc;touch-action:none}\n#c{display:block;width:100%;height:100%}\n#hud{position:fixed;top:calc(var(--dy-safe-top,96px) + 8px);left:calc(var(--dy-safe-left,0px) + 12px);right:calc(var(--dy-safe-right,0px) + 12px);display:flex;gap:8px;pointer-events:none}\n.stat{padding:4px 10px;border-radius:999px;background:rgba(10,12,24,0.72);border:1px solid rgba(37,244,238,0.35);font-size:12px}\n.stat b{color:#25f4ee;margin-left:3px}\n#overlay{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:calc(var(--dy-safe-top,96px) + 16px) calc(var(--dy-safe-right,68px) + 16px) calc(var(--dy-safe-bottom,148px) + 16px) calc(var(--dy-safe-left,0px) + 16px);background:rgba(6,8,18,0.68);text-align:center}\n#overlay.hidden{display:none}\nh1{margin:0;font-size:26px;letter-spacing:0.06em;text-shadow:0 0 18px #25f4ee}\n.tip{margin:0;font-size:12px;line-height:1.6;color:#cbd5e1}\n#startBtn{border:0;border-radius:999px;padding:12px 32px;background:linear-gradient(135deg,#fe2c55,#25f4ee);color:#fff;font-size:15px;font-weight:800;cursor:pointer;box-shadow:0 8px 24px rgba(254,44,85,0.4)}\n.notice{max-width:260px;font-size:10px;line-height:1.45;color:rgba(226,232,240,0.62);margin-top:6px}\n`,
          'game.js': `(() => {\n  const cv = document.getElementById('c');\n  const ctx = cv.getContext('2d');\n  const scEl = document.getElementById('sc');\n  const hpEl = document.getElementById('hp');\n  const wvEl = document.getElementById('wv');\n  const ov = document.getElementById('overlay');\n  const startBtn = document.getElementById('startBtn');\n\n  let W = 393, H = 852, running = false, score = 0, hp = 3, wave = 1, emp = 0, lastPinch = 0;\n  const player = { x: 196, y: 500, r: 16 };\n  const keys = new Set();\n  const touches = new Map();\n  const stars = Array.from({ length: 65 }, () => ({ x: Math.random(), y: Math.random(), s: 1 + Math.random() * 2, v: 0.15 + Math.random() * 0.45 }));\n  let rocks = [], bolts = [], rings = [], lastTs = 0, spawnAcc = 0, boltAcc = 0, waveAcc = 0;\n\n  function resize() {\n    W = cv.width = window.innerWidth;\n    H = cv.height = window.innerHeight;\n    player.x = Math.min(Math.max(24, player.x), W - 24);\n    player.y = Math.min(Math.max(110, player.y), H - 160);\n  }\n  window.addEventListener('resize', resize);\n  resize();\n\n  function syncState() {\n    scEl.textContent = String(score);\n    hpEl.textContent = String(hp);\n    wvEl.textContent = String(wave);\n    window.DouyinXiaozhan?.reportState({ running, score, hp, wave, activeTouches: touches.size, empCount: emp });\n  }\n\n  function fireBolt() { bolts.push({ x: player.x, y: player.y - 18, vy: -600 }); }\n\n  function triggerEmp() {\n    emp++;\n    rings.push({ x: player.x, y: player.y, r: 18, max: Math.max(W, H) * 0.65 });\n    rocks = rocks.filter(r => Math.hypot(r.x - player.x, r.y - player.y) > 220);\n    score += 15;\n    window.tt?.vibrateShort({});\n    syncState();\n  }\n\n  function start() {\n    running = true; score = 0; hp = 3; wave = 1; rocks = []; bolts = []; rings = [];\n    spawnAcc = 0; boltAcc = 0; waveAcc = 0;\n    player.x = W / 2; player.y = Math.min(H * 0.6, H - 180);\n    ov.classList.add('hidden');\n    syncState();\n  }\n  startBtn.addEventListener('click', start);\n\n  window.addEventListener('keydown', (e) => {\n    keys.add(e.code);\n    if (e.code === 'Space') { if (!running) start(); else fireBolt(); }\n  });\n  window.addEventListener('keyup', (e) => keys.delete(e.code));\n\n  function handleTouches(e) {\n    if (e.type === 'touchmove' && running) e.preventDefault();\n    if (e.type === 'touchstart' || e.type === 'touchmove') {\n      for (const t of e.changedTouches) {\n        touches.set(t.identifier, { x: t.clientX, y: t.clientY });\n        if (t.clientX < W * 0.55) {\n          player.x = Math.min(Math.max(20, t.clientX), W - 20);\n          player.y = Math.min(Math.max(110, t.clientY), H - 160);\n        } else if (e.type === 'touchstart' && running) {\n          fireBolt();\n        }\n      }\n      if (touches.size >= 2) {\n        const arr = [...touches.values()];\n        const d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);\n        if (lastPinch > 0 && Math.abs(d - lastPinch) > 48 && running) {\n          triggerEmp(); lastPinch = d;\n        } else if (lastPinch === 0) lastPinch = d;\n      }\n    } else {\n      for (const t of e.changedTouches) touches.delete(t.identifier);\n      if (touches.size < 2) lastPinch = 0;\n    }\n    syncState();\n  }\n  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(ev => window.addEventListener(ev, handleTouches, { passive: false }));\n\n  function loop(ts) {\n    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;\n    lastTs = ts;\n    ctx.fillStyle = '#070812';\n    ctx.fillRect(0, 0, W, H);\n\n    for (const st of stars) {\n      st.y += st.v * 0.45 * dt * (running ? 1.8 : 0.7);\n      if (st.y > 1) { st.y = 0; st.x = Math.random(); }\n      ctx.fillStyle = st.s > 2 ? 'rgba(37,244,238,0.65)' : 'rgba(255,255,255,0.45)';\n      ctx.fillRect(st.x * W, st.y * H, st.s, st.s);\n    }\n\n    if (running) {\n      const spd = 310 * dt;\n      if (keys.has('ArrowLeft') || keys.has('KeyA')) player.x -= spd;\n      if (keys.has('ArrowRight') || keys.has('KeyD')) player.x += spd;\n      if (keys.has('ArrowUp') || keys.has('KeyW')) player.y -= spd;\n      if (keys.has('ArrowDown') || keys.has('KeyS')) player.y += spd;\n      player.x = Math.min(Math.max(20, player.x), W - 20);\n      player.y = Math.min(Math.max(106, player.y), H - 156);\n\n      spawnAcc += dt; boltAcc += dt; waveAcc += dt;\n      if (spawnAcc >= Math.max(0.3, 0.72 - wave * 0.05)) {\n        spawnAcc = 0;\n        rocks.push({ x: 24 + Math.random() * (W - 48), y: -24, r: 12 + Math.random() * 14, vy: 140 + wave * 22 + Math.random() * 80 });\n      }\n      if (boltAcc >= 0.26) { boltAcc = 0; fireBolt(); }\n      if (waveAcc >= 4.0) { waveAcc = 0; wave++; syncState(); }\n    }\n\n    for (let i = bolts.length - 1; i >= 0; i--) {\n      const b = bolts[i]; b.y += b.vy * dt;\n      ctx.fillStyle = '#25f4ee';\n      ctx.fillRect(b.x - 2, b.y - 8, 4, 14);\n      if (b.y < -20) bolts.splice(i, 1);\n    }\n\n    for (let i = rocks.length - 1; i >= 0; i--) {\n      const rk = rocks[i]; rk.y += rk.vy * dt;\n      ctx.strokeStyle = '#fe2c55'; ctx.lineWidth = 2;\n      ctx.beginPath(); ctx.arc(rk.x, rk.y, rk.r, 0, Math.PI * 2); ctx.stroke();\n      let hit = false;\n      for (let j = bolts.length - 1; j >= 0; j--) {\n        if (Math.hypot(bolts[j].x - rk.x, bolts[j].y - rk.y) < rk.r + 6) {\n          bolts.splice(j, 1); hit = true; score += 10; syncState(); break;\n        }\n      }\n      if (hit) { rocks.splice(i, 1); continue; }\n      if (running && Math.hypot(player.x - rk.x, player.y - rk.y) < rk.r + player.r - 4) {\n        rocks.splice(i, 1); hp--; window.tt?.vibrateShort({}); syncState();\n        if (hp <= 0) {\n          running = false;\n          const best = Math.max(score, Number(window.tt?.getStorageSync('best_score') || 0));\n          window.tt?.setStorageSync('best_score', best);\n          ov.classList.remove('hidden');\n          startBtn.textContent = '再来一局 (最高 ' + best + ')';\n        }\n      } else if (rk.y > H + 30) {\n        rocks.splice(i, 1);\n      }\n    }\n\n    for (let i = rings.length - 1; i >= 0; i--) {\n      const rg = rings[i]; rg.r += 960 * dt;\n      ctx.strokeStyle = 'rgba(37,244,238,' + Math.max(0, 1 - rg.r / rg.max) + ')';\n      ctx.lineWidth = 4;\n      ctx.beginPath(); ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2); ctx.stroke();\n      if (rg.r > rg.max) rings.splice(i, 1);\n    }\n\n    ctx.fillStyle = '#25f4ee';\n    ctx.beginPath();\n    ctx.moveTo(player.x, player.y - 18);\n    ctx.lineTo(player.x - 14, player.y + 14);\n    ctx.lineTo(player.x + 14, player.y + 14);\n    ctx.closePath(); ctx.fill();\n\n    for (const [id, pt] of touches.entries()) {\n      ctx.strokeStyle = 'rgba(37,244,238,0.4)';\n      ctx.beginPath(); ctx.arc(pt.x, pt.y, 22, 0, Math.PI * 2); ctx.stroke();\n      ctx.fillStyle = '#fff'; ctx.font = '10px monospace'; ctx.fillText('T' + id, pt.x - 6, pt.y + 3);\n    }\n\n    requestAnimationFrame(loop);\n  }\n  requestAnimationFrame(loop);\n  syncState();\n})();\n`,
        },
      },

      multiTouchLab: {
        nameZh: '多点触控 & 键鼠压力测试场',
        nameEn: 'Multi-Touch & Input Stress Lab',
        files: {
          'game.json': JSON.stringify({ deviceOrientation: 'portrait', name: '多点触控测试场' }, null, 2),
          'game.js': `(() => {\n  const cv = window.tt.createCanvas();\n  const ctx = cv.getContext('2d');\n  const pts = new Map();\n  const trails = [];\n  const keys = new Set();\n  let mouse = { x: 0, y: 0, down: false };\n  let maxCount = 0;\n\n  function resize() {\n    cv.width = window.innerWidth;\n    cv.height = window.innerHeight;\n  }\n  window.addEventListener('resize', resize);\n  resize();\n\n  function sync() {\n    window.DouyinXiaozhan?.reportState({ touches: pts.size, maxTouches: maxCount, keys: [...keys], mouseDown: mouse.down });\n  }\n\n  window.tt.onTouchStart((e) => {\n    for (const t of e.changedTouches) pts.set(t.identifier, { x: t.clientX, y: t.clientY });\n    if (pts.size > maxCount) maxCount = pts.size;\n    sync();\n  });\n  window.tt.onTouchMove((e) => {\n    for (const t of e.changedTouches) {\n      pts.set(t.identifier, { x: t.clientX, y: t.clientY });\n      trails.push({ x: t.clientX, y: t.clientY, life: 1, id: t.identifier });\n    }\n    if (trails.length > 180) trails.splice(0, trails.length - 180);\n  });\n  const endFn = (e) => { for (const t of e.changedTouches) pts.delete(t.identifier); sync(); };\n  window.tt.onTouchEnd(endFn);\n  window.tt.onTouchCancel(endFn);\n  window.addEventListener('keydown', (e) => { keys.add(e.code); sync(); });\n  window.addEventListener('keyup', (e) => { keys.delete(e.code); sync(); });\n  window.addEventListener('mousemove', (e) => { mouse.x = Math.round(e.clientX); mouse.y = Math.round(e.clientY); });\n  window.addEventListener('mousedown', () => { mouse.down = true; sync(); });\n  window.addEventListener('mouseup', () => { mouse.down = false; sync(); });\n\n  const colors = ['#25f4ee', '#fe2c55', '#facc15', '#a78bfa', '#34d399', '#fb923c'];\n  function draw() {\n    ctx.fillStyle = '#090b16';\n    ctx.fillRect(0, 0, cv.width, cv.height);\n    ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;\n    for (let x = 0; x < cv.width; x += 36) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cv.height); ctx.stroke(); }\n    for (let y = 0; y < cv.height; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cv.width, y); ctx.stroke(); }\n\n    for (let i = trails.length - 1; i >= 0; i--) {\n      const tr = trails[i]; tr.life -= 0.025;\n      if (tr.life <= 0) { trails.splice(i, 1); continue; }\n      ctx.fillStyle = colors[tr.id % colors.length];\n      ctx.globalAlpha = tr.life * 0.6;\n      ctx.beginPath(); ctx.arc(tr.x, tr.y, 4, 0, Math.PI * 2); ctx.fill();\n    }\n    ctx.globalAlpha = 1;\n\n    const arr = [...pts.entries()];\n    if (arr.length >= 2) {\n      const [, a] = arr[0], [, b] = arr[1];\n      const d = Math.round(Math.hypot(b.x - a.x, b.y - a.y));\n      const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI);\n      ctx.strokeStyle = '#25f4ee'; ctx.lineWidth = 2;\n      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();\n      ctx.fillStyle = '#fff'; ctx.font = 'bold 13px monospace';\n      ctx.fillText('dist=' + d + 'px angle=' + ang + '°', (a.x + b.x) / 2 - 58, (a.y + b.y) / 2 - 12);\n    }\n    for (const [id, p] of arr) {\n      const c = colors[id % colors.length];\n      ctx.strokeStyle = c; ctx.lineWidth = 3;\n      ctx.beginPath(); ctx.arc(p.x, p.y, 28, 0, Math.PI * 2); ctx.stroke();\n      ctx.fillStyle = c; ctx.font = 'bold 12px monospace';\n      ctx.fillText('#' + id + ' (' + Math.round(p.x) + ',' + Math.round(p.y) + ')', p.x - 36, p.y - 34);\n    }\n\n    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 14px system-ui';\n    ctx.fillText('当前触点: ' + pts.size + '  峰值: ' + maxCount, 18, 126);\n    ctx.font = '12px monospace';\n    ctx.fillText('Keys: ' + ([...keys].join(', ') || 'none'), 18, 148);\n    ctx.fillText('Mouse: ' + mouse.x + ',' + mouse.y + (mouse.down ? ' [DOWN]' : ''), 18, 168);\n    ctx.fillStyle = 'rgba(226,232,240,0.65)';\n    ctx.fillText('健康游戏忠告：抵制不良游戏，拒绝盗版游戏。', 18, cv.height - 165);\n    requestAnimationFrame(draw);\n  }\n  draw();\n})();\n`,
        },
      },

      puzzle2048: {
        nameZh: '滑动合成 2048 (信息流休闲)',
        nameEn: 'Swipe 2048 (Feed Casual)',
        files: {
          'index.html': `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><link rel="stylesheet" href="style.css"></head>\n<body><div class="wrap"><div class="hd"><h2>2048</h2><div class="scores"><span>分数 <b id="sc">0</b></span><span>最高 <b id="best">0</b></span></div></div><div id="grid"></div><button id="rst" type="button">重新开始</button><div class="nt">健康游戏忠告：抵制不良游戏，拒绝盗版游戏，适度游戏益脑。</div></div><script src="app.js"></script></body></html>\n`,
          'style.css': `body{margin:0;background:#11131f;color:#f8fafc;font-family:-apple-system,"PingFang SC",sans-serif;touch-action:none}.wrap{min-height:100vh;box-sizing:border-box;padding:calc(var(--dy-safe-top,96px) + 8px) calc(var(--dy-safe-right,68px) + 12px) calc(var(--dy-safe-bottom,148px) + 12px) calc(var(--dy-safe-left,0px) + 14px);display:flex;flex-direction:column;align-items:center;gap:12px}.hd{width:100%;max-width:290px;display:flex;align-items:center;justify-content:space-between}h2{margin:0;color:#25f4ee}.scores{display:flex;gap:10px;font-size:12px}.scores b{color:#fe2c55}#grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;width:100%;max-width:290px;aspect-ratio:1/1;background:#1e2235;padding:8px;border-radius:12px;box-sizing:border-box}.cell{border-radius:8px;background:#292f48;display:grid;place-items:center;font-weight:800;font-size:20px}#rst{border:0;border-radius:999px;padding:10px 24px;background:#fe2c55;color:#fff;font-weight:700;cursor:pointer}.nt{font-size:10px;color:#94a3b8;text-align:center}\n`,
          'app.js': `(() => {\n  const gEl = document.getElementById('grid'), scEl = document.getElementById('sc'), bEl = document.getElementById('best');\n  let b = [], sc = 0, best = Number(window.tt?.getStorageSync('best_2048') || 0), sx = 0, sy = 0;\n  const col = { 0:'#292f48',2:'#334155',4:'#475569',8:'#ea580c',16:'#f97316',32:'#ef4444',64:'#fe2c55',128:'#eab308',256:'#06b6d4',512:'#25f4ee',1024:'#8b5cf6',2048:'#10b981' };\n  function add() { const e=[]; b.forEach((v,i)=>{if(!v)e.push(i);}); if(e.length) b[e[Math.floor(Math.random()*e.length)]] = Math.random()<0.9?2:4; }\n  function render() {\n    gEl.textContent='';\n    b.forEach(v => { const d=document.createElement('div'); d.className='cell'; d.textContent=v||''; d.style.background=col[v]||'#10b981'; gEl.append(d); });\n    if (sc > best) { best = sc; window.tt?.setStorageSync('best_2048', best); }\n    scEl.textContent=sc; bEl.textContent=best;\n    window.DouyinXiaozhan?.reportState({ score: sc, maxTile: Math.max(...b) });\n  }\n  function slide(row) { const r=row.filter(Boolean); for(let i=0;i<r.length-1;i++) if(r[i]===r[i+1]){ r[i]*=2; sc+=r[i]; r.splice(i+1,1); } while(r.length<4) r.push(0); return r; }\n  function move(dir) {\n    const prev = b.join(',');\n    for (let i=0;i<4;i++) {\n      let line = dir==='L'||dir==='R' ? b.slice(i*4,i*4+4) : [b[i],b[i+4],b[i+8],b[i+12]];\n      if (dir==='R'||dir==='D') line.reverse();\n      line = slide(line);\n      if (dir==='R'||dir==='D') line.reverse();\n      for (let j=0;j<4;j++) b[dir==='L'||dir==='R' ? i*4+j : j*4+i] = line[j];\n    }\n    if (b.join(',') !== prev) { add(); render(); }\n  }\n  function reset() { b = Array(16).fill(0); sc = 0; add(); add(); render(); }\n  document.getElementById('rst').onclick = reset;\n  window.addEventListener('keydown', (e) => { const m={ArrowLeft:'L',ArrowRight:'R',ArrowUp:'U',ArrowDown:'D'}; if(m[e.key]) move(m[e.key]); });\n  window.addEventListener('touchstart', (e) => { const t=e.changedTouches[0]; sx=t.clientX; sy=t.clientY; }, { passive:true });\n  window.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive:false });\n  window.addEventListener('touchend', (e) => { const t=e.changedTouches[0]; const dx=t.clientX-sx, dy=t.clientY-sy; if(Math.max(Math.abs(dx),Math.abs(dy))<24) return; move(Math.abs(dx)>Math.abs(dy) ? (dx>0?'R':'L') : (dy>0?'D':'U')); }, { passive:true });\n  reset();\n})();\n`,
        },
      },

      blank: {
        nameZh: '空白抖音小站模板',
        nameEn: 'Blank Douyin Starter',
        files: {
          'game.json': JSON.stringify({ deviceOrientation: 'portrait', name: 'Hello Douyin Xiaozhan' }, null, 2),
          'index.html': `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><link rel="stylesheet" href="style.css"></head>\n<body><main class="box"><h2>抖音小站 AI 小游戏</h2><p id="info"></p><button id="btn" type="button">上报分数 +1</button><div class="nt">健康游戏忠告：抵制不良游戏，拒绝盗版游戏。</div></main><script src="game.js"></script></body></html>\n`,
          'style.css': `body{margin:0;background:#0a0b14;color:#fff;font-family:-apple-system,sans-serif}.box{padding:calc(var(--dy-safe-top,96px) + 16px) calc(var(--dy-safe-right,68px) + 14px) calc(var(--dy-safe-bottom,148px) + 14px) 16px;display:grid;gap:12px}button{border:0;border-radius:10px;padding:12px;background:#fe2c55;color:#fff;font-weight:700;cursor:pointer}.nt{font-size:11px;color:#94a3b8}\n`,
          'game.js': `let score = 0;\nconst sys = window.tt.getSystemInfoSync();\ndocument.getElementById('info').textContent = sys.model + ' · ' + sys.windowWidth + '×' + sys.windowHeight + ' @' + sys.pixelRatio + 'x';\ndocument.getElementById('btn').onclick = () => {\n  score++;\n  window.DouyinXiaozhan?.reportScore(score);\n  window.tt.showToast({ title: '分数: ' + score });\n};\n`,
        },
      },
    };
  }

  const AGENT_PRESETS = {
    smoke: {
      zh: '竖屏点击+滑屏冒烟测试',
      en: 'Tap + Swipe Smoke Test',
      steps: [
        { action: 'tap', x: 0.45, y: 0.50 },
        { action: 'wait', ms: 350 },
        { action: 'swipe', fromX: 0.25, fromY: 0.60, toX: 0.68, toY: 0.58, durationMs: 280 },
        { action: 'swipe', fromX: 0.68, fromY: 0.58, toX: 0.28, toY: 0.54, durationMs: 280 },
        { action: 'snapshot' },
        { action: 'assert', minFps: 20, maxErrors: 0, notBlank: true },
      ],
    },
    pinchRotate: {
      zh: '双指缩放+旋转多点触控测试',
      en: '2-Finger Pinch & Rotate Test',
      steps: [
        { action: 'pinch', cx: 0.5, cy: 0.5, startDist: 0.1, endDist: 0.3, durationMs: 420 },
        { action: 'rotate', cx: 0.5, cy: 0.5, radius: 0.2, deg: 120, durationMs: 480 },
        { action: 'snapshot' },
        { action: 'assert', minTouches: 2, maxErrors: 0, notBlank: true },
      ],
    },
    dualStick: {
      zh: '双指并发 (左摇杆拖动+右侧连点)',
      en: 'Dual-Finger (Move + Rapid Tap)',
      steps: [
        {
          action: 'multiTouch',
          steps: [
            { atMs: 0, touches: [{ id: 0, action: 'down', x: 0.25, y: 0.62 }, { id: 1, action: 'down', x: 0.72, y: 0.62 }] },
            { atMs: 140, touches: [{ id: 0, action: 'move', x: 0.38, y: 0.58 }, { id: 1, action: 'up' }] },
            { atMs: 260, touches: [{ id: 0, action: 'move', x: 0.45, y: 0.54 }, { id: 1, action: 'down', x: 0.74, y: 0.58 }] },
            { atMs: 400, touches: [{ id: 0, action: 'up' }, { id: 1, action: 'up' }] },
          ],
        },
        { action: 'snapshot' },
        { action: 'assert', minTouches: 2, maxErrors: 0 },
      ],
    },
    pcKeys: {
      zh: 'PC 键鼠控制测试',
      en: 'PC Keyboard & Mouse Test',
      steps: [
        { action: 'mouse', op: 'click', x: 0.45, y: 0.50 },
        { action: 'key', key: 'KeyD', holdMs: 220 },
        { action: 'key', key: 'KeyA', holdMs: 220 },
        { action: 'key', key: 'Space', holdMs: 120 },
        { action: 'snapshot' },
        { action: 'assert', maxErrors: 0, notBlank: true },
      ],
    },
  };

  // ---------- Main Tool Module ----------
  M.douyin = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText, downloadBlob } = ctx;
    const templates = createTemplates();
    const qs = new URLSearchParams(location.search);
    const persisted = loadLocalPersist();

    let files = { ...(templates[qs.get('tpl')] || templates.neonDodge).files };
    let activeFile = 'index.html' in files ? 'index.html' : Object.keys(files).sort()[0];
    let device = (CATALOG ? CATALOG.findDevice(qs.get('device'), DEVICES) : DEVICES.find(d => d.id === qs.get('device'))) || DEVICES.find(d => d.id === 'iphone15') || DEVICES[0];
    let orientation = qs.get('orient') === 'landscape' ? 'landscape' : (device.orient || 'portrait');
    let zoom = 0.78;
    let controlMode = CONTROL_MODES.some(m => m[0] === qs.get('mode')) ? qs.get('mode') : 'multitouch';
    let feedChrome = qs.get('feed') !== '0';
    let safeOverlay = qs.get('safe') === '1';
    let vpad = qs.get('vpad') === '1';
    let pinchLock = false;
    let pinMode = false;
    let recording = false;
    let devTab = 'qa';
    let sessionToken = makeToken();
    let frameReady = false;
    let bootSeq = 0;
    let rpcSeq = 0;
    const pendingRpc = new Map();

    let env = { ...DEFAULT_ENV, ...persisted.env };
    let persistEnabled = true;
    let scene = feedChrome ? 'feed' : 'detail';
    let archiveText = persisted.archive || '';
    let storageItems = persisted.tt || [];
    let localStorageItems = persisted.ls || [];
    let networkLogs = [];
    let consoleLogs = [];
    let eventLogs = [];
    let recordedSteps = [];
    let sensorState = { ax: 0, ay: -9.8, az: 0, alpha: 0, beta: 0, gamma: 0 };
    let latestMetrics = {
      fps: 0, avgFps: 0, minFps: 0, frameMs: 0, p95FrameMs: 0, jankFrames: 0,
      bootMs: 0, inputLatencyMs: 0, touchCount: 0, maxMultiTouch: 0, errorCount: 0,
      gestureConflicts: 0, coldStartAdViolation: false, dpr: device.dpr || 1,
      scene, feedReady: false, feedReadyMs: 0, preferredFps: 0, nonBlackRatio: 1, archiveBytes: 0, dyCliViolations: [],
      canvasSize: '0×0', isBlank: false, isFrozen: false, frameHash: '', gameState: {},
    };
    let lastSnapshot = null;
    let lastRoundtrip = null;
    let lastCollisions = [];
    let lastScriptLog = null;
    let auditTimer = null;
    let persistTimer = null;
    let devRenderTimer = null;
    let devRenderNeedTabs = false;
    let devRenderNeedBody = false;
    let editDirtyTimer = null;
    let filesVersion = 0;
    let staticAuditCache = null;
    let qaDom = null;

    const markFilesDirty = () => {
      filesVersion++;
      staticAuditCache = null;
    };

    const flushPersist = () => {
      clearTimeout(persistTimer);
      persistTimer = null;
      if (!persistEnabled) return;
      saveLocalPersist({ env, tt: storageItems, ls: localStorageItems, archive: archiveText });
    };

    const persistNow = () => {
      if (!persistEnabled) return;
      clearTimeout(persistTimer);
      persistTimer = setTimeout(() => {
        persistTimer = null;
        saveLocalPersist({ env, tt: storageItems, ls: localStorageItems, archive: archiveText });
      }, 300);
    };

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
      }, 120);
    };

    const scheduleComplianceAudit = (delayMs = 800) => {
      clearTimeout(auditTimer);
      auditTimer = setTimeout(async () => {
        if (!frameReady) return;
        const r = await callSandboxRpc('getCompliance');
        if (r?.ok && r.result) {
          lastCollisions = r.result.collisions || [];
          syncKpiStrip();
          if (devTab === 'qa') renderDevBody();
        }
      }, delayMs);
    };

    const sendToSandbox = (cmd, extra = {}) => {
      if (!frame.contentWindow || !frameReady) return;
      frame.contentWindow.postMessage({ __dyHost: 1, token: sessionToken, cmd, ...extra }, '*');
    };

    const callSandboxRpc = (cmd, extra = {}, timeoutMs = 20000) => {
      if (!frame.contentWindow || !frameReady) return Promise.resolve({ ok: false, error: 'sandbox_not_ready' });
      const reqId = ++rpcSeq;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingRpc.delete(reqId);
          resolve({ ok: false, error: 'timeout' });
        }, timeoutMs);
        pendingRpc.set(reqId, { resolve, timer });
        frame.contentWindow.postMessage({ __dyHost: 1, token: sessionToken, cmd, reqId, ...extra }, '*');
      });
    };

    const bootSandbox = () => {
      sessionToken = makeToken();
      frameReady = false;
      frame.src = '/dy-sandbox.html?r=' + (++bootSeq);
    };

    const reloadSandbox = () => bootSandbox();

    const applyEnvUpdate = (patch) => {
      env = { ...env, ...(patch || {}) };
      persistNow();
      sendToSandbox('setEnv', { env });
    };

    // ---------- Cached Static Audit & 12-Point Compliance Audit ----------
    function getStaticAudit() {
      if (staticAuditCache && staticAuditCache.version === filesVersion) return staticAuditCache;
      let rawBytes = 0;
      const codeParts = [];
      const strippedParts = [];
      const htmlParts = [];
      let hasWoff2File = false;
      const oversizedAudios = [];
      let hasWavAudio = false;
      for (const [k, v] of Object.entries(files)) {
        const b = rawByteLen(v);
        rawBytes += b;
        if (/\.woff2$/i.test(k)) hasWoff2File = true;
        if (/\.wav$/i.test(k)) hasWavAudio = true;
        if (/\.(mp3|wav|ogg|m4a)$/i.test(k) && b > 200 * 1024) oversizedAudios.push(k);
        if (TEXT_EXT_RE.test(k) && !(typeof v === 'string' && v.startsWith('data:'))) {
          const s = String(v || '');
          codeParts.push(s);
          strippedParts.push(stripCodeComments(s));
          if (k.toLowerCase().endsWith('.html')) htmlParts.push(s);
        }
      }
      const rawAll = codeParts.join('\n');
      const strippedAll = strippedParts.join('\n');
      const htmlAll = htmlParts.join('\n');
      const zipBytes = estimateZipBytes(files);
      const hasOpenplay = 'openplay.json' in files;
      let openplayCfg = {};
      let openplayParseError = false;
      const missingEntries = [];
      if (hasOpenplay) {
        try { openplayCfg = JSON.parse(String(files['openplay.json'] || '{}')); } catch { openplayParseError = true; }
        const fileKeys = Object.keys(files).map(p => p.replace(/^\.\//, ''));
        for (const field of ['feedEntry', 'detailEntry']) {
          const ref = openplayCfg[field] ? String(openplayCfg[field]).replace(/^\.\//, '') : '';
          if (ref && !fileKeys.includes(ref)) missingEntries.push(`${field}:${ref}`);
        }
        const subs = Array.isArray(openplayCfg.subPackages) ? openplayCfg.subPackages : (Array.isArray(openplayCfg.subpackages) ? openplayCfg.subpackages : []);
        for (const sub of subs) {
          const root = String(sub?.root || '').replace(/^\.\//, '').replace(/\/+$/, '');
          if (root && !fileKeys.some(fk => fk === root || fk.startsWith(root + '/'))) missingEntries.push(`subPackage:${root}`);
        }
      }
      staticAuditCache = {
        version: filesVersion,
        rawBytes,
        zipBytes,
        hasOpenplay,
        openplayCfg,
        openplayParseError,
        missingEntries,
        oversizedAudios,
        hasWavAudio,
        hasWoff2File,
        isSdk3Static: hasOpenplay || /\bdy\.(deferFeedReady|onLifecycleChange|saveArchive|loadArchive|watchSafeArea)\b/.test(strippedAll),
        staticNetHit: /\b(?:fetch|XMLHttpRequest)\s*\(\s*['"]https?:|<(?:script|link)[^>]+(?:src|href)\s*=\s*['"]https?:/i.test(strippedAll),
        staticWsHit: /\bnew\s+WebSocket\s*\(/.test(strippedAll),
        staticLegacyHit: /\btt\.\w+/.test(strippedAll) || /openplay\.sdk|openplay-sdk/i.test(strippedAll),
        staticLandBtnHit: openplayCfg.feedOrientation === 'landscape' && /\bdy\.setBtnVisibility\s*\(/.test(strippedAll),
        feedOnlyConflict: !!openplayCfg.feed_only && /\bdy\.enterDetail\s*\(/.test(strippedAll),
        disposeOnHideHit: /(?:hide|pagehide)[\s\S]{0,160}renderer\.dispose\s*\(/i.test(strippedAll),
        forbiddenUiHit: /<input[^>]+type\s*=\s*['"]?text|<textarea\b|\b(?:prompt|alert|confirm)\s*\(/i.test(htmlAll + '\n' + strippedAll),
        androidCanvasCompatHit: /\.\s*(?:filter|letterSpacing)\s*=|\.\s*(?:reset|isContextLost)\s*\(/.test(strippedAll),
        iosPayHit: /\btt\.(?:requestGamePayment|pay)\s*\(|\b(?:alipay|wxpay)\b|alipay:\/\/|weixin:\/\/wxpay/i.test(strippedAll),
        hasHealthNotice: /健康游戏忠告|抵制不良游戏/.test(rawAll),
        hasCashSymbol: /[￥¥]|\bCNY\b|\bRMB\b/.test(strippedAll),
        extLinkHit: /window\.open\s*\(|location\.href\s*=\s*['"]https?:|weixin:\/\/|加微信|微信号|公众号/.test(strippedAll),
        absPathHit: /(?:src|href)\s*=\s*['"]\/(?!\/)[^'"]+['"]|url\(\s*['"]?\/(?!\/)[^'")]+/i.test(strippedAll),
        usesAiOrCamera: /\b(OpenAI|DeepSeek|LLM|chatbot|AI对话|AI陪伴|createCameraContext|getUserMedia|requirePrivacyAuthorize)\b/i.test(strippedAll),
        hasAigcDisclosure: /AIGC|AI生成|人工智能生成|隐私政策|requirePrivacyAuthorize/.test(rawAll),
        unguardedShim: /(?<![?\w])DouyinXiaozhan\./.test(strippedAll.replace(/window\.DouyinXiaozhan\?\./g, '')),
        hasViewportFit: !htmlAll || /viewport-fit\s*=\s*cover/i.test(htmlAll),
      };
      return staticAuditCache;
    }

    // ---------- Official douyin-interact-bridge-cli check Rules ----------
    function runCliCheck(st) {
      const sa = st || getStaticAudit();
      const archBytes = SHARED_ENCODER.encode(String(archiveText || '')).length;
      const isSdk3Project = env.sdkMode === 'xiaozhan3' || sa.isSdk3Static;
      const rtViols = Array.isArray(latestMetrics.dyCliViolations) ? latestMetrics.dyCliViolations : [];

      const rules = [];
      const pushRule = (id, severity, ok, detail) => rules.push({ id, severity, ok, detail });

      pushRule('package.size-limit', 'error', sa.zipBytes <= 50 * 1024 * 1024, `${(sa.zipBytes / 1024).toFixed(1)} KB / 50 MiB`);
      pushRule('h5.runtime-network', 'error',
        !rtViols.some(v => v.code === 'h5.runtime-network') && !sa.staticNetHit,
        rtViols.some(v => v.code === 'h5.runtime-network') ? 'runtime blocked' : 'self-contained check');
      pushRule('h5.socket', 'error',
        !rtViols.some(v => v.code === 'h5.socket') && !sa.staticWsHit,
        'no WebSocket');
      pushRule('h5.legacy-sdk', isSdk3Project ? 'error' : 'warn',
        !(isSdk3Project && sa.staticLegacyHit),
        isSdk3Project ? 'no tt.*/openplay SDK' : 'n/a');
      pushRule('package.landscape-btn-visibility-forbidden', 'error',
        !rtViols.some(v => v.code === 'package.landscape-btn-visibility-forbidden') && !sa.staticLandBtnHit,
        'landscape CTA locked');
      pushRule('h5.archive-limit', 'error',
        archBytes <= 512000 && !rtViols.some(v => v.code === 'h5.archive-limit'),
        `${(archBytes / 1024).toFixed(1)} KB / 500 KB`);
      pushRule('package.openplay-schema', 'error',
        !sa.openplayParseError && sa.missingEntries.length === 0 && !sa.feedOnlyConflict,
        sa.openplayParseError ? 'invalid JSON' : sa.missingEntries.length ? `missing: ${sa.missingEntries.join(', ')}` : sa.feedOnlyConflict ? 'feed_only conflicts with dy.enterDetail()' : (sa.hasOpenplay ? 'openplay.json valid' : 'no openplay.json'));
      const nbRatio = typeof latestMetrics.nonBlackRatio === 'number' ? latestMetrics.nonBlackRatio : 1;
      const nbSev = latestMetrics.isBlank ? 'error' : 'warn';
      pushRule('h5.first-screen-non-black', nbSev,
        !latestMetrics.isBlank && nbRatio >= 0.05,
        `${Math.round(nbRatio * 100)}% non-black`);
      pushRule('h5.ios-virtual-pay', 'error', !sa.iosPayHit, sa.iosPayHit ? 'payment API detected' : 'iOS 禁虚拟支付/充值');
      pushRule('h5.android-canvas-compat', 'warn',
        !sa.androidCanvasCompatHit && !rtViols.some(v => v.code === 'h5.android-canvas-compat'),
        '避免 ctx.filter/letterSpacing/reset');
      pushRule('h5.audio-size', 'warn',
        sa.oversizedAudios.length === 0 && !sa.hasWavAudio,
        sa.oversizedAudios.length ? `>200KB: ${sa.oversizedAudios.length}` : sa.hasWavAudio ? 'prefer MP3/Opus over WAV' : '单音效≤200KB, 优先MP3/Opus');
      pushRule('h5.font-woff2', 'warn',
        !sa.hasWoff2File && !rtViols.some(v => v.code === 'h5.font-woff2'),
        'prefer .ttf/.otf');
      pushRule('h5.lifecycle-dispose', 'warn', !sa.disposeOnHideHit, 'no dispose on hide');
      pushRule('h5.forbidden-ui', 'warn', !(isSdk3Project && sa.forbiddenUiHit), 'canvas-only UI in SDK 3.0');

      const errors = rules.filter(r => r.severity === 'error' && !r.ok).length;
      const warnings = rules.filter(r => r.severity === 'warn' && !r.ok).length;
      return { ok: errors === 0, errors, warnings, rules, runtimeViolations: rtViols };
    }

    function computeComplianceReport() {
      const sa = getStaticAudit();
      const cliCheck = runCliCheck(sa);
      const { rawBytes, zipBytes } = sa;

      const coldAdBad = !!latestMetrics.coldStartAdViolation;
      const runtimeIssues = [];
      if (coldAdBad) runtimeIssues.push('冷启动30s内弹广告');
      if (sa.unguardedShim) runtimeIssues.push('未判空调用DouyinXiaozhan');
      if (!sa.hasViewportFit) runtimeIssues.push('缺少viewport-fit=cover');

      const fps = Number(latestMetrics.fps) || 0;
      const errors = Number(latestMetrics.errorCount) || 0;
      const gConflicts = Number(latestMetrics.gestureConflicts) || 0;

      const checks = [
        { id: 'bundle', label: zh ? 'ZIP 包体 (官方≤50MiB, 建议≤4MB)' : 'ZIP ≤ 50 MiB (fast ≤ 4MB)', ok: zipBytes <= 4 * 1024 * 1024, warn: zipBytes > 4 * 1024 * 1024 && zipBytes <= 50 * 1024 * 1024, pts: 10, detail: `ZIP ${(zipBytes / 1024).toFixed(1)}KB / Raw ${(rawBytes / 1024).toFixed(1)}KB` },
        { id: 'errors', label: zh ? '运行时零 JS 报错' : 'Zero JS errors', ok: errors === 0, pts: 15, detail: `${errors} errors` },
        { id: 'fps', label: zh ? '帧率稳定 (≥ 50 FPS)' : 'FPS ≥ 50', ok: fps >= 50, warn: fps >= 30 && fps < 50, pts: 12, detail: `${fps} FPS` },
        { id: 'alive', label: zh ? '画面非白屏/非卡死' : 'Not blank / frozen', ok: !latestMetrics.isBlank && !latestMetrics.isFrozen, pts: 10, detail: latestMetrics.isBlank ? 'blank' : latestMetrics.isFrozen ? 'frozen' : 'live' },
        { id: 'safearea', label: zh ? '校准真机安全区零遮挡' : 'No safe-area collision', ok: lastCollisions.length === 0, pts: 10, detail: `${lastCollisions.length} overlaps` },
        { id: 'gesture', label: zh ? '无 Feed 手势冲突' : 'No Feed gesture conflict', ok: gConflicts === 0, pts: 8, detail: `${gConflicts} conflicts` },
        { id: 'extlinks', label: zh ? '无外链/私域导流红线' : 'No external/private links', ok: !sa.extLinkHit, pts: 8, detail: sa.extLinkHit ? 'detected' : 'clean' },
        { id: 'relpath', label: zh ? '无根绝对路径资源引用' : 'Relative asset paths only', ok: !sa.absPathHit, pts: 7, detail: sa.absPathHit ? 'found /path' : 'clean' },
        { id: 'currency', label: zh ? '无禁用现金符号 (￥/CNY/RMB)' : 'No cash symbols', ok: !sa.hasCashSymbol, pts: 5, detail: sa.hasCashSymbol ? 'detected' : 'clean' },
        { id: 'health', label: zh ? '含《健康游戏忠告》' : 'Health notice present', ok: sa.hasHealthNotice, pts: 5, detail: sa.hasHealthNotice ? 'present' : 'missing' },
        { id: 'aigc', label: zh ? 'AIGC 标识 / 隐私合规' : 'AIGC / Privacy compliant', ok: !sa.usesAiOrCamera || sa.hasAigcDisclosure, pts: 5, detail: sa.usesAiOrCamera ? (sa.hasAigcDisclosure ? 'disclosed' : 'missing notice') : 'n/a' },
        { id: 'runtime', label: zh ? '真机兼容规范 (无冷启动强弹/判空/viewport)' : 'Runtime compat checks', ok: runtimeIssues.length === 0, pts: 5, detail: runtimeIssues.length ? runtimeIssues.join(', ') : 'ok' },
      ];
      let score = 0;
      for (const c of checks) {
        if (c.ok) score += c.pts;
        else if (c.warn) score += Math.round(c.pts * 0.5);
      }
      return { score, bytes: zipBytes, rawBytes, zipBytes, checks, cliCheck, collisions: lastCollisions, metrics: latestMetrics };
    }

    // ---------- Toolbar ----------
    const bar = el('div', 'tb-row mp-toolbar');
    const tplSel = el('select', 'tb-sel mp-sel');
    tplSel.dataset.agentId = 'dy-template-select';
    for (const [k, v] of Object.entries(templates)) {
      const o = el('option', '', zh ? v.nameZh : v.nameEn); o.value = k; tplSel.append(o);
    }
    if (qs.get('tpl') && templates[qs.get('tpl')]) tplSel.value = qs.get('tpl');

    const devSel = el('select', 'tb-sel mp-sel');
    devSel.style.maxWidth = '240px';
    if (CATALOG) {
      CATALOG.populateDeviceSelect(devSel, { includeLandscape: true, includeTablet: true, includePc: true, selectedId: device.id, zh });
    } else {
      for (const d of DEVICES) {
        const o = el('option', '', `${d.name} ${d.width}×${d.height}`); o.value = d.id; devSel.append(o);
      }
      devSel.value = device.id;
    }

    const modeSel = el('select', 'tb-sel mp-sel');
    modeSel.dataset.agentId = 'dy-mode-select';
    for (const [id, lZh, lEn] of CONTROL_MODES) {
      const o = el('option', '', zh ? lZh : lEn); o.value = id; modeSel.append(o);
    }
    modeSel.value = controlMode;

    const zoomSel = el('select', 'tb-sel mp-sel-sm');
    for (const z of [0.65, 0.78, 0.9, 1]) {
      const o = el('option', '', `${Math.round(z * 100)}%`); o.value = String(z); if (z === zoom) o.selected = true; zoomSel.append(o);
    }

    const orientBtn = el('button', 'tb-btn sec sm', orientation === 'landscape' ? (zh ? '⇄ 横屏' : '⇄ Land') : (zh ? '⇅ 竖屏' : '⇅ Port'));
    const sceneBtn = el('button', 'tb-btn sec sm' + (scene === 'detail' ? ' on' : ''), scene === 'feed' ? (zh ? '🎬 Feed态' : '🎬 Feed') : (zh ? '🖥 详情页' : '🖥 Detail'));
    const feedBtn = el('button', 'tb-btn sec sm' + (feedChrome ? ' on' : ''), '🎵 Feed');
    const safeBtn = el('button', 'tb-btn sec sm' + (safeOverlay ? ' on' : ''), zh ? '📐 安全区' : '📐 Safe');
    const vpadBtn = el('button', 'tb-btn sec sm' + (vpad ? ' on' : ''), zh ? '🎮 摇杆' : '🎮 Pad');
    const camBtn = el('button', 'tb-btn sec sm', zh ? '📷 摄像头' : '📷 Camera');
    const pasteBtn = el('button', 'tb-btn sec sm', zh ? '📋 粘贴HTML' : '📋 Paste HTML');
    const runBtn = el('button', 'tb-btn sm', zh ? '▶ 运行' : '▶ Run');
    const wsBtn = el('button', 'tb-btn sec sm', zh ? '📂 工作区' : '📂 WS');
    const zipBtn = el('button', 'tb-btn sec sm', zh ? '📦 目录/ZIP' : '📦 ZIP');
    const expBtn = el('button', 'tb-btn sec sm', zh ? '💾 导出' : '💾 Export');
    [orientBtn, sceneBtn, feedBtn, safeBtn, vpadBtn, camBtn, pasteBtn, runBtn, wsBtn, zipBtn, expBtn].forEach(b => { b.type = 'button'; });
    runBtn.dataset.agentId = 'dy-run-btn';

    const dirInp = el('input'); dirInp.type = 'file'; dirInp.webkitdirectory = true; dirInp.multiple = true; dirInp.hidden = true;
    const zipInp = el('input'); zipInp.type = 'file'; zipInp.accept = '.zip'; zipInp.hidden = true;

    bar.append(tplSel, devSel, modeSel, zoomSel, orientBtn, sceneBtn, feedBtn, safeBtn, vpadBtn, camBtn, pasteBtn, el('span', 'sp'), runBtn, wsBtn, zipBtn, expBtn, dirInp, zipInp);

    // ---------- Split Layout ----------
    const shell = el('div', 'mp-shell');
    const stageWrap = el('div', 'mp-stage-wrap');

    const kpiStrip = el('div', 'dy-kpi-strip');
    const kpiFps = el('span', 'tb-badge ok', 'FPS: --');
    const kpiDev = el('span', 'tb-badge', `${device.width}×${device.height} @${device.dpr || 1}x`);
    const kpiMs = el('span', 'tb-badge', 'ms: --');
    const kpiTouch = el('span', 'tb-badge', 'Touch: 0/0');
    const kpiNet = el('span', 'tb-badge', `Net: ${env.network}`);
    const kpiScore = el('span', 'tb-badge ok', zh ? '评分: --' : 'Score: --');
    const kpiErr = el('span', 'tb-badge ok', 'Err: 0');
    kpiStrip.append(kpiFps, kpiDev, kpiMs, kpiTouch, kpiNet, kpiScore, kpiErr);

    const hintBar = el('div', 'tb-row dy-hint-bar');
    const hintTxt = el('span', 'tb-lbl', '');
    const pinchLockBtn = el('button', 'tb-btn sec sm', zh ? '双指缩放锁' : 'Pinch Lock');
    const pinModeBtn = el('button', 'tb-btn sec sm', zh ? '固定触点模式' : 'Pin Finger');
    const clrPinBtn = el('button', 'tb-btn sec sm', zh ? '清空触点' : 'Clear');
    [pinchLockBtn, pinModeBtn, clrPinBtn].forEach(b => { b.type = 'button'; });
    hintBar.append(hintTxt, el('span', 'sp'), pinchLockBtn, pinModeBtn, clrPinBtn);

    const phoneFrameWrap = el('div', 'mp-phone-scroll');
    const phoneBezel = el('div', 'mp-bezel dy-bezel');
    const frame = document.createElement('iframe');
    frame.className = 'mp-iframe';
    frame.title = zh ? '抖音小站小游戏模拟器沙箱' : 'Douyin Xiaozhan Game Sandbox';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.allow = 'camera; microphone';
    phoneBezel.append(frame);
    phoneFrameWrap.append(phoneBezel);
    stageWrap.append(kpiStrip, hintBar, phoneFrameWrap);

    // Live machine-readable state node for Agent DOM inspection
    const agentStateNode = document.createElement('script');
    agentStateNode.type = 'application/json';
    agentStateNode.id = 'dy-agent-state';
    root.append(agentStateNode);

    const syncAgentStateDom = (report) => {
      const rep = report || computeComplianceReport();
      agentStateNode.textContent = JSON.stringify({
        controlMode, orientation, device: device.id, feedChrome, safeOverlay, vpad,
        env, score: rep.score, metrics: latestMetrics,
      });
    };

    const syncKpiStrip = () => {
      const fps = Number(latestMetrics.fps) || 0;
      kpiFps.className = 'tb-badge ' + (fps >= 50 ? 'ok' : fps >= 30 ? 'warn' : 'err');
      kpiFps.textContent = `FPS: ${fps}`;
      kpiMs.textContent = `${latestMetrics.frameMs || 0}ms / p95:${latestMetrics.p95FrameMs || 0}`;
      kpiTouch.textContent = `Touch: ${latestMetrics.touchCount || 0}/${latestMetrics.maxMultiTouch || 0}`;
      kpiNet.className = 'tb-badge ' + (env.network === 'none' ? 'err' : env.network === '3g' ? 'warn' : 'ok');
      kpiNet.textContent = `Net: ${env.network}`;
      const rep = computeComplianceReport();
      kpiScore.className = 'tb-badge ' + (rep.score >= 85 ? 'ok' : rep.score >= 60 ? 'warn' : 'err');
      kpiScore.textContent = `${zh ? '合规评分' : 'Score'}: ${rep.score}`;
      kpiErr.className = 'tb-badge ' + ((latestMetrics.errorCount || 0) === 0 ? 'ok' : 'err');
      kpiErr.textContent = `Err: ${latestMetrics.errorCount || 0}`;
      syncAgentStateDom(rep);
      return rep;
    };

    const applyFrameSize = () => {
      let w = device.width, h = device.height;
      if (device.platform !== 'pc') {
        const wantLand = orientation === 'landscape';
        if (wantLand && w < h) [w, h] = [h, w];
        else if (!wantLand && w > h) [w, h] = [h, w];
      }
      phoneBezel.classList.toggle('dy-pc-bezel', device.platform === 'pc');
      const bezelPad = device.platform === 'pc' ? 4 : 16;
      phoneBezel.style.width = `${w}px`;
      phoneBezel.style.height = `${h}px`;
      phoneBezel.style.transform = `scale(${zoom})`;
      phoneBezel.style.marginBottom = `${Math.round((h + bezelPad) * (zoom - 1))}px`;
      phoneBezel.style.marginRight = `${Math.round((w + bezelPad) * (zoom - 1))}px`;
      kpiDev.textContent = `${w}×${h} @${device.dpr || 1}x`;

      hintBar.hidden = controlMode === 'pc';
      hintTxt.textContent = controlMode === 'multitouch' || controlMode === 'hybrid'
        ? (zh ? '拖拽=单指 · 短按合成click · Shift+拖拽=缩放旋转 · Alt+点击=固定触点' : 'Drag=1 finger · Tap=click · Shift+Drag=Pinch/Rotate · Alt+Click=Pin')
        : controlMode === 'mobile'
          ? (zh ? '鼠标已映射为手机单指 TouchEvent / click' : 'Mouse mapped to single-finger touch + click')
          : (zh ? 'Agent 托管模式：通过脚本或 window.__DOUYIN_SIM__ 控制' : 'Agent mode: drive via script or window.__DOUYIN_SIM__');
    };
    applyFrameSize();

    // Right: Editor + 8-Tab DevTools
    const rightCol = el('div', 'mp-right');
    const edCard = el('div', 'mp-editor-card');
    const edHead = el('div', 'mp-pane-head');
    const edTitle = el('span', 'mp-pane-title tb-mono', activeFile);
    const newFileBtn = el('button', 'tb-btn sec sm', zh ? '+ 新建' : '+ File');
    const delFileBtn = el('button', 'tb-btn sec sm', zh ? '删除' : 'Del');
    const saveRunBtn = el('button', 'tb-btn sm', zh ? '应用 (Ctrl+S)' : 'Apply (Ctrl+S)');
    [newFileBtn, delFileBtn, saveRunBtn].forEach(b => { b.type = 'button'; });
    edHead.append(el('span', '', zh ? '小游戏文件' : 'Files'), edTitle, el('span', 'sp'), newFileBtn, delFileBtn, saveRunBtn);

    const edSplit = el('div', 'mp-editor-split');
    const fileTree = el('div', 'mp-file-tree');
    const codeTa = el('textarea', 'mp-code-ta');
    codeTa.spellcheck = false;
    edSplit.append(fileTree, codeTa);
    edCard.append(edHead, edSplit);

    const renderFileTree = () => {
      fileTree.replaceChildren();
      for (const p of Object.keys(files).sort()) {
        const b = el('button', 'mp-file-item' + (p === activeFile ? ' on' : ''), p);
        b.type = 'button';
        b.onclick = () => { activeFile = p; edTitle.textContent = p; renderFileTree(); };
        fileTree.append(b);
      }
      if (activeFile in files) {
        const v = files[activeFile];
        codeTa.disabled = typeof v === 'string' && v.startsWith('data:');
        codeTa.value = codeTa.disabled ? '[Binary asset]' : String(v ?? '');
      }
    };

    const commitEditor = (andReload) => {
      clearTimeout(editDirtyTimer);
      if (activeFile && !codeTa.disabled) { files[activeFile] = codeTa.value; markFilesDirty(); }
      if (andReload) reloadSandbox();
    };
    codeTa.addEventListener('input', () => {
      if (activeFile && !codeTa.disabled) {
        files[activeFile] = codeTa.value;
        clearTimeout(editDirtyTimer);
        editDirtyTimer = setTimeout(markFilesDirty, 250);
      }
    });
    codeTa.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); commitEditor(true); ctx.host?.toast?.(zh ? '已应用并重载' : 'Applied & reloaded'); }
    });
    saveRunBtn.onclick = () => commitEditor(true);
    newFileBtn.onclick = () => {
      const name = prompt(zh ? '新建文件路径：' : 'New file path:', 'helper.js');
      if (!name) return;
      const clean = name.replace(/\\/g, '/').replace(/^\/+/, '');
      if (clean && !(clean in files)) { files[clean] = ''; markFilesDirty(); }
      activeFile = clean; edTitle.textContent = clean; renderFileTree();
    };
    delFileBtn.onclick = () => {
      if (Object.keys(files).length <= 1) return;
      delete files[activeFile];
      markFilesDirty();
      activeFile = Object.keys(files).sort()[0] || '';
      edTitle.textContent = activeFile; renderFileTree();
    };

    // DevTools (8 Tabs)
    const dtCard = el('div', 'mp-dt-card');
    const dtTabs = el('div', 'mp-dt-tabs');
    const dtBody = el('div', 'mp-dt-body');
    const DT_DEFS = [
      ['qa', zh ? '📊 量化评估' : '📊 QA'],
      ['env', zh ? '⚙️ 真机环境' : '⚙️ Env'],
      ['network', zh ? '🌐 网络/Mock' : '🌐 Net'],
      ['agent', zh ? '🤖 Agent' : '🤖 Agent'],
      ['touch', zh ? '✌️ 触控' : '✌️ Touch'],
      ['console', 'Console'],
      ['events', 'Events'],
      ['storage', 'Storage'],
    ];

    let scriptText = JSON.stringify(AGENT_PRESETS.smoke.steps, null, 2);
    let mockRulesText = JSON.stringify(env.mockRules || [], null, 2);

    const renderDevTabs = () => {
      dtTabs.replaceChildren();
      for (const [id, lbl] of DT_DEFS) {
        const badge = id === 'console' && consoleLogs.length ? ` (${consoleLogs.length})`
          : id === 'events' && eventLogs.length ? ` (${eventLogs.length})`
          : id === 'network' && networkLogs.length ? ` (${networkLogs.length})` : '';
        const b = el('button', 'tb-tab' + (devTab === id ? ' on' : ''), lbl + badge);
        b.type = 'button';
        b.onclick = () => { devTab = id; renderDevTabs(); renderDevBody(); };
        dtTabs.append(b);
      }
    };

    const runScriptText = async (raw, stopOnFail = true) => {
      let steps;
      try {
        const parsed = JSON.parse(String(raw || '[]'));
        steps = Array.isArray(parsed) ? parsed : (parsed.steps || []);
      } catch (e) {
        ctx.host?.toast?.(zh ? `JSON 解析失败: ${e.message}` : `Invalid JSON: ${e.message}`, 'error');
        return { ok: false, error: e.message };
      }
      const res = await callSandboxRpc('agentScript', { steps, stopOnFail }, 60000);
      lastScriptLog = res.result || res;
      if (devTab === 'agent') renderDevBody();
      return lastScriptLog;
    };

    const agentDocText = () => [
      '# Douyin Xiaozhan Simulator Agent API (`window.__DOUYIN_SIM__`)',
      '',
      '100% browser-local execution. Zero server interaction.',
      'Available via `window.__DOUYIN_SIM__` or same-origin postMessage `{ __dyAgent: 1, id, method, args }`.',
      'Live state JSON is mirrored in `<script type="application/json" id="dy-agent-state">`.',
      '',
      'Methods:',
      '- `getState()` / `getMetrics()` / `getComplianceReport()` / `runCliCheck()` / `captureFrame()`',
      '- `getDevices()` / `sweepResolutions(deviceIds?)`',
      '- Official SDK 3.0: `enterDetail()` / `exitDetail()` / `getScene()` / `setSdkMode("hybrid"|"xiaozhan3"|"minigame-tt")`',
      '- Official Self-Test: `exportFirstScreenPng()` (`dpr-1-feed-first-screen.png`) / `coldStartDetail()` / `runRoundtripSelftest()`',
      '- Cloud Archive (500KB local): `getArchive()` / `setArchive(text)` / `clearArchive()`',
      '- `setEnv(patch)` / `getEnv()` / `triggerLifecycle(type)`',
      '- `setSensor({ ax, ay, az, alpha, beta, gamma })` / `shake()` / `toggleKeyboard(open?)`',
      '- `getNetworkLogs()` / `clearNetworkLogs()` / `setMockRules(rulesArray)`',
      '- Game-side Canvas hitboxes: `window.DouyinXiaozhan?.reportHitBoxes([{ id, label, x, y, w, h }])`',
      '- `setMode("pc"|"mobile"|"multitouch"|"hybrid"|"agent")`, `setOrientation("portrait"|"landscape")`',
      '- `setFeedChrome(bool)`, `setSafeOverlay(bool)`, `setVpad(bool)`',
      '- `loadFiles(fileMap)` / `loadHtml(htmlString)` / `loadTemplate(id)` / `reload()`',
      '- `tap`, `doubleTap`, `longPress`, `swipe`, `pinch`, `rotate`, `multiTouch`, `mouse`, `key`, `runScript`',
    ].join('\n');

    const patchQaLiveDom = (rep) => {
      if (!qaDom || devTab !== 'qa') return false;
      qaDom.scoreBadge.className = 'tb-badge ' + (rep.score >= 85 ? 'ok' : rep.score >= 60 ? 'warn' : 'err');
      qaDom.scoreBadge.textContent = `${zh ? '就绪度评分' : 'Readiness'}: ${rep.score} / 100`;
      qaDom.kpis.fps.textContent = `${latestMetrics.fps} / ${latestMetrics.avgFps}`;
      qaDom.kpis.p95.textContent = `${latestMetrics.p95FrameMs} ms`;
      qaDom.kpis.dpr.textContent = `${device.dpr || 1}x`;
      qaDom.kpis.boot.textContent = `${latestMetrics.bootMs} ms`;
      qaDom.kpis.gesture.textContent = String(latestMetrics.gestureConflicts || 0);
      qaDom.kpis.touch.textContent = String(latestMetrics.maxMultiTouch);
      if (qaDom.kpis.nonBlack) qaDom.kpis.nonBlack.textContent = `${Math.round((latestMetrics.nonBlackRatio ?? 1) * 100)}%`;
      qaDom.kpis.zip.textContent = `${(rep.zipBytes / 1024).toFixed(1)} KB`;
      qaDom.kpis.raw.textContent = `${(rep.rawBytes / 1024).toFixed(1)} KB`;
      for (const c of rep.checks) {
        const b = qaDom.checkBadges[c.id];
        if (b) {
          b.className = 'tb-badge ' + (c.ok ? 'ok' : c.warn ? 'warn' : 'err');
          b.textContent = c.ok ? 'PASS' : c.warn ? 'WARN' : 'FAIL';
        }
        const d = qaDom.checkDetails[c.id];
        if (d) d.textContent = c.detail;
      }
      qaDom.cliSummaryBadge.className = 'tb-badge ' + (rep.cliCheck.ok ? 'ok' : 'err');
      qaDom.cliSummaryBadge.textContent = rep.cliCheck.ok ? `PASS (${rep.cliCheck.warnings} warn)` : `${rep.cliCheck.errors} err / ${rep.cliCheck.warnings} warn`;
      for (const r of rep.cliCheck.rules) {
        const b = qaDom.cliBadges[r.id];
        if (b) {
          b.className = 'tb-badge ' + (r.ok ? 'ok' : r.severity === 'error' ? 'err' : 'warn');
          b.textContent = r.ok ? 'PASS' : r.severity.toUpperCase();
        }
        const d = qaDom.cliDetails[r.id];
        if (d) d.textContent = r.detail;
      }
      return true;
    };

    const renderDevBody = () => {
      qaDom = null;
      dtBody.replaceChildren();
      if (devTab === 'qa') {
        const rep = computeComplianceReport();
        const head = el('div', 'tb-row');
        const scoreBadge = el('span', 'tb-badge ' + (rep.score >= 85 ? 'ok' : rep.score >= 60 ? 'warn' : 'err'), `${zh ? '就绪度评分' : 'Readiness'}: ${rep.score} / 100`);
        const snapBtn = el('button', 'tb-btn sm', zh ? '📸 采帧快照' : '📸 Capture');
        const firstScreenBtn = el('button', 'tb-btn sec sm', zh ? '📷 首屏 PNG' : '📷 1x PNG');
        const rtBtn = el('button', 'tb-btn sec sm', zh ? '🔄 往返自检' : '🔄 Roundtrip');
        const auditBtn = el('button', 'tb-btn sec sm', zh ? '🔍 检测遮挡' : '🔍 Audit');
        const cpBtn = el('button', 'tb-btn sec sm', zh ? '📋 复制 JSON' : '📋 Copy JSON');
        const mdBtn = el('button', 'tb-btn sec sm', zh ? '📄 导出清单' : '📄 Export MD');
        [snapBtn, firstScreenBtn, rtBtn, auditBtn, cpBtn, mdBtn].forEach(b => { b.type = 'button'; });
        snapBtn.onclick = async () => {
          const r = await callSandboxRpc('captureFrame');
          if (r.ok && r.result) { lastSnapshot = r.result; renderDevBody(); }
        };
        firstScreenBtn.onclick = async () => {
          const r = await agentApi.exportFirstScreenPng();
          if (r?.ok && r.dataUrl) {
            lastSnapshot = { dataUrl: r.dataUrl, frameHash: r.frameHash, isBlank: r.isBlank, luminance: Math.round((r.nonBlackRatio ?? 1) * 255) };
            const bin = atob(r.dataUrl.split(',')[1] || '');
            const u8 = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
            downloadBlob(new Blob([u8], { type: 'image/png' }), r.filename || 'dpr-1-feed-first-screen.png');
            ctx.host?.toast?.(zh ? `已导出 ${r.filename} (${r.width}×${r.height})` : `Exported ${r.filename}`);
            renderDevBody();
          }
        };
        rtBtn.onclick = async () => {
          rtBtn.disabled = true;
          try {
            lastRoundtrip = await agentApi.runRoundtripSelftest();
            renderDevBody();
          } finally { rtBtn.disabled = false; }
        };
        auditBtn.onclick = async () => {
          const r = await callSandboxRpc('getCompliance');
          if (r.ok && r.result) { lastCollisions = r.result.collisions || []; syncKpiStrip(); renderDevBody(); }
        };
        cpBtn.onclick = () => copyText(JSON.stringify(computeComplianceReport(), null, 2));
        mdBtn.onclick = () => {
          const r = computeComplianceReport();
          const lines = [`# 抖音小站发布前合规评估 (${r.score}/100)`, '', ...r.checks.map(c => `- [${c.ok ? 'PASS' : c.warn ? 'WARN' : 'FAIL'}] ${c.label} (${c.pts}分) — ${c.detail}`)];
          downloadBlob(new Blob([lines.join('\n')], { type: 'text/markdown' }), 'douyin-compliance-report.md');
        };
        head.append(scoreBadge, el('span', 'sp'), snapBtn, firstScreenBtn, rtBtn, auditBtn, cpBtn, mdBtn);

        const kpis = el('div', 'dy-qa-grid');
        const kpiVals = {};
        const mkK = (id, k, v) => {
          const d = el('div', 'dy-qa-kpi');
          const strong = el('strong', 'tb-mono', String(v));
          kpiVals[id] = strong;
          d.append(el('span', 'tb-lbl', k), strong);
          return d;
        };
        kpis.append(
          mkK('fps', 'FPS / Avg', `${latestMetrics.fps} / ${latestMetrics.avgFps}`),
          mkK('p95', 'P95 Frame', `${latestMetrics.p95FrameMs} ms`),
          mkK('dpr', 'DPR', `${device.dpr || 1}x`),
          mkK('boot', 'Boot Time', `${latestMetrics.bootMs} ms`),
          mkK('gesture', 'Gesture Warn', latestMetrics.gestureConflicts || 0),
          mkK('touch', 'Max Touch', latestMetrics.maxMultiTouch),
          mkK('nonBlack', 'Non-Black', `${Math.round((latestMetrics.nonBlackRatio ?? 1) * 100)}%`),
          mkK('zip', 'ZIP Size', `${(rep.zipBytes / 1024).toFixed(1)} KB`),
          mkK('raw', 'Raw Size', `${(rep.rawBytes / 1024).toFixed(1)} KB`),
        );

        const tbl = el('table', 'tb-table');
        const tbody = el('tbody');
        const checkBadges = {};
        const checkDetails = {};
        for (const c of rep.checks) {
          const tr = el('tr');
          const b = el('span', 'tb-badge ' + (c.ok ? 'ok' : c.warn ? 'warn' : 'err'), c.ok ? 'PASS' : c.warn ? 'WARN' : 'FAIL');
          const tdB = el('td'); tdB.append(b);
          const tdD = el('td', 'tb-mono', c.detail);
          checkBadges[c.id] = b;
          checkDetails[c.id] = tdD;
          tr.append(tdB, el('td', '', `${c.label} (${c.pts})`), tdD);
          tbody.append(tr);
        }
        tbl.append(tbody);
        const cliHdr = el('div', 'tb-row');
        const cliSummaryBadge = el('span', 'tb-badge ' + (rep.cliCheck.ok ? 'ok' : 'err'), rep.cliCheck.ok ? `PASS (${rep.cliCheck.warnings} warn)` : `${rep.cliCheck.errors} err / ${rep.cliCheck.warnings} warn`);
        cliHdr.append(el('span', 'tb-lbl', 'douyin-interact-bridge-cli check'), cliSummaryBadge);
        const cliTbl = el('table', 'tb-table');
        const cliBody = el('tbody');
        const cliBadges = {};
        const cliDetails = {};
        for (const r of rep.cliCheck.rules) {
          const tr = el('tr');
          const b = el('span', 'tb-badge ' + (r.ok ? 'ok' : r.severity === 'error' ? 'err' : 'warn'), r.ok ? 'PASS' : r.severity.toUpperCase());
          const tdB = el('td'); tdB.append(b);
          const tdD = el('td', 'tb-mono', r.detail);
          cliBadges[r.id] = b;
          cliDetails[r.id] = tdD;
          tr.append(tdB, el('td', 'tb-mono', r.id), tdD);
          cliBody.append(tr);
        }
        cliTbl.append(cliBody);
        dtBody.append(head, kpis, tbl, cliHdr, cliTbl);
        qaDom = { scoreBadge, kpis: kpiVals, checkBadges, checkDetails, cliSummaryBadge, cliBadges, cliDetails };
        if (rep.collisions.length > 0) {
          dtBody.append(el('pre', 'tb-pre and-pre', rep.collisions.map(c => `[${c.source || 'dom'}] ${c.zone}: ${c.label} (${c.overlapPx}px²)`).join('\n')));
        }
        if (lastRoundtrip) {
          const rtBox = el('div', 'dy-snap-box');
          const rtB = el('span', 'tb-badge ' + (lastRoundtrip.ok ? 'ok' : 'err'), lastRoundtrip.ok ? 'ROUNDTRIP PASS' : 'ROUNDTRIP FAIL');
          const rtHdr = el('div', 'tb-row');
          rtHdr.append(rtB, el('span', 'tb-lbl', 'Feed → Detail → Feed'));
          rtBox.append(rtHdr, el('pre', 'tb-pre and-pre', (lastRoundtrip.stages || []).map(s => `${s.stage}: ${s.ok ? 'OK' : 'FAIL'}${s.skipped ? ' (skipped)' : ''} · err=${s.errorCount ?? 0} · nonBlack=${Math.round((s.nonBlackRatio ?? 1) * 100)}% · collisions=${s.collisions ?? 0}`).join('\n')));
          dtBody.append(rtBox);
        }
        if (lastSnapshot?.dataUrl) {
          const box = el('div', 'dy-snap-box');
          const img = document.createElement('img');
          img.src = lastSnapshot.dataUrl;
          img.alt = zh ? '游戏画面合成快照' : 'Composite snapshot';
          img.className = 'dy-snap-img';
          box.append(img, el('div', 'tb-lbl tb-mono', `hash=${lastSnapshot.frameHash} · blank=${lastSnapshot.isBlank} · lum=${lastSnapshot.luminance}`));
          dtBody.append(box);
        }
      } else if (devTab === 'env') {
        const lcBox = el('div', 'dy-env-box');
        lcBox.append(el('span', 'tb-lbl', zh ? '生命周期与宿主事件模拟 (100% 本地)' : 'Lifecycle & Host Events (Local)'));
        const lcRow = el('div', 'dy-pill-row');
        const mkLc = (lbl, type) => {
          const b = el('button', 'tb-btn sec sm', lbl); b.type = 'button';
          b.onclick = () => sendToSandbox('triggerLifecycle', { lifecycleType: type });
          lcRow.append(b);
        };
        mkLc(zh ? '切后台 (onHide)' : 'Hide', 'hide');
        mkLc(zh ? '回前台 (onShow)' : 'Show', 'show');
        mkLc(zh ? 'Feed 滑走→滑回' : 'Feed Swipe Cycle', 'feedSwipeAway');
        mkLc(zh ? '音频中断' : 'Audio Interrupt', 'audioInterrupt');
        mkLc(zh ? '内存告警' : 'Memory Warning', 'memoryWarning');
        mkLc(zh ? 'WebGL 丢失' : 'WebGL Lost', 'webglLost');
        mkLc(zh ? '断开销毁' : 'Disconnect', 'disconnected');
        mkLc(zh ? '摇一摇脉冲' : 'Shake', 'shake');
        const coldDetailBtn = el('button', 'tb-btn sec sm', zh ? '⚡ 冷启动详情页' : '⚡ Cold-Start Detail'); coldDetailBtn.type = 'button';
        coldDetailBtn.onclick = () => { agentApi.coldStartDetail(); };
        const kbdBtn = el('button', 'tb-btn sec sm', zh ? '⌨ 切换软键盘' : '⌨ Keyboard'); kbdBtn.type = 'button';
        kbdBtn.onclick = () => sendToSandbox('toggleKeyboard', {});
        lcRow.append(coldDetailBtn, kbdBtn);
        lcBox.append(lcRow);

        const fidBox = el('div', 'dy-env-box');
        fidBox.append(el('span', 'tb-lbl', zh ? '真机保真开关与性能档位' : 'Fidelity Switches & Perf Profile'));
        const chkRow = el('div', 'dy-chk-row');
        const mkChk = (lbl, key) => {
          const wrap = el('label');
          const inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = !!env[key];
          inp.onchange = () => applyEnvUpdate({ [key]: inp.checked });
          wrap.append(inp, el('span', '', lbl));
          chkRow.append(wrap);
        };
        mkChk(zh ? '音频首触解锁 (Autoplay Guard)' : 'Autoplay Guard', 'autoplayGuard');
        mkChk(zh ? 'Feed 手势冲突检测' : 'Feed Gesture Guard', 'feedGestureGuard');
        mkChk(zh ? '严格 WebGL (不强制保留缓冲)' : 'Strict WebGL', 'strictWebgl');
        mkChk(zh ? '模拟已登录态 (tt.login)' : 'Logged In', 'loggedIn');

        const selRow = el('div', 'dy-pill-row');
        const perfSel = el('select', 'tb-sel mp-sel');
        for (const [id, lbl] of [['native', '原生帧率 (Native)'], ['60fps', '稳定 60 FPS'], ['30fps-lowend', '低端机 30 FPS'], ['janky-thermal', '热降频卡顿 (Jank)']]) {
          const o = el('option', '', lbl); o.value = id; if (env.perfProfile === id) o.selected = true; perfSel.append(o);
        }
        perfSel.onchange = () => applyEnvUpdate({ perfProfile: perfSel.value });
        const sceneSel = el('select', 'tb-sel mp-sel');
        for (const [id, lbl] of [['xiaozhan_feed', '场景: Feed 推荐流'], ['profile', '场景: 个人主页'], ['search', '场景: 搜索直达'], ['share', '场景: 分享卡片']]) {
          const o = el('option', '', lbl); o.value = id; if (env.launchScene === id) o.selected = true; sceneSel.append(o);
        }
        sceneSel.onchange = () => applyEnvUpdate({ launchScene: sceneSel.value });
        const sdkSel = el('select', 'tb-sel mp-sel');
        for (const [id, lbl] of [['hybrid', 'SDK: 混合兼容 (dy + tt)'], ['xiaozhan3', 'SDK: 纯小站 3.0 (隔离 tt)'], ['minigame-tt', 'SDK: 传统小游戏 (tt)']]) {
          const o = el('option', '', lbl); o.value = id; if (env.sdkMode === id) o.selected = true; sdkSel.append(o);
        }
        sdkSel.onchange = () => applyEnvUpdate({ sdkMode: sdkSel.value });
        selRow.append(sdkSel, perfSel, sceneSel);
        fidBox.append(chkRow, selRow);

        const senBox = el('div', 'dy-env-box');
        senBox.append(el('span', 'tb-lbl', zh ? '传感器模拟 (加速度计 / 陀螺仪)' : 'Sensors (Accelerometer / Gyroscope)'));
        const mkSlider = (lbl, key, min, max, step) => {
          const row = el('div', 'dy-sensor-row');
          const inp = document.createElement('input');
          inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step);
          inp.value = String(sensorState[key]);
          const valEl = el('span', 'tb-mono', String(sensorState[key]));
          inp.oninput = () => {
            sensorState[key] = Number(inp.value);
            valEl.textContent = String(sensorState[key]);
            sendToSandbox('setSensor', { sensor: { ...sensorState } });
          };
          row.append(el('span', 'tb-mono', lbl), inp, valEl);
          senBox.append(row);
        };
        mkSlider('AX', 'ax', -15, 15, 0.2);
        mkSlider('AY', 'ay', -15, 15, 0.2);
        mkSlider('AZ', 'az', -15, 15, 0.2);
        mkSlider('α', 'alpha', 0, 360, 1);
        mkSlider('β', 'beta', -180, 180, 1);
        mkSlider('γ', 'gamma', -90, 90, 1);

        dtBody.append(lcBox, fidBox, senBox);
      } else if (devTab === 'network') {
        const top = el('div', 'dy-pill-row');
        const netSel = el('select', 'tb-sel mp-sel-sm');
        for (const [id, lbl] of [['wifi', 'Wi-Fi (0ms)'], ['4g', '4G (80ms)'], ['3g', '3G 弱网 (350ms)'], ['none', '断网 (Offline)']]) {
          const o = el('option', '', lbl); o.value = id; if (env.network === id) o.selected = true; netSel.append(o);
        }
        netSel.onchange = () => { applyEnvUpdate({ network: netSel.value }); syncKpiStrip(); };
        const httpsWrap = el('label');
        const httpsChk = document.createElement('input'); httpsChk.type = 'checkbox'; httpsChk.checked = !!env.strictHttps;
        httpsChk.onchange = () => applyEnvUpdate({ strictHttps: httpsChk.checked });
        httpsWrap.append(httpsChk, el('span', '', zh ? '强制 HTTPS' : 'Strict HTTPS'));
        const clrBtn = el('button', 'tb-btn sec sm', zh ? '清空日志' : 'Clear'); clrBtn.type = 'button';
        clrBtn.onclick = () => { networkLogs = []; renderDevTabs(); renderDevBody(); };
        top.append(netSel, httpsWrap, el('span', 'sp'), clrBtn);

        const allowInp = el('input', 'tb-inp tb-mono');
        allowInp.placeholder = zh ? '合法域名白名单 (逗号分隔，留空不限)' : 'Domain allowlist (comma separated)';
        allowInp.value = (env.allowlist || []).join(', ');
        allowInp.onchange = () => applyEnvUpdate({ allowlist: allowInp.value.split(',').map(x => x.trim()).filter(Boolean) });

        const mockBox = el('details', 'mp-mock-box');
        mockBox.append(el('summary', 'tb-lbl', zh ? '本地 Mock 规则 JSON（匹配后零网络交互直接返回）' : 'Local Mock Rules JSON (zero network)'));
        const mockTa = el('textarea', 'tb-ta tb-mono');
        mockTa.style.minHeight = '76px';
        mockTa.value = mockRulesText;
        mockTa.placeholder = '[{"match":"/api/rank","status":200,"body":{"list":[]}}]';
        const saveMockBtn = el('button', 'tb-btn sm', zh ? '应用 Mock 规则' : 'Apply Mocks'); saveMockBtn.type = 'button';
        saveMockBtn.onclick = () => {
          mockRulesText = mockTa.value;
          try {
            const parsed = JSON.parse(mockTa.value || '[]');
            if (!Array.isArray(parsed)) throw new Error('Must be JSON array');
            applyEnvUpdate({ mockRules: parsed });
            ctx.host?.toast?.(zh ? `已加载 ${parsed.length} 条本地 Mock 规则` : `Loaded ${parsed.length} mock rules`);
          } catch (err) { ctx.host?.toast?.(err.message, 'error'); }
        };
        mockBox.append(mockTa, saveMockBtn);

        const tbl = el('table', 'tb-table dy-net-tbl');
        const thead = el('thead'); const hr = el('tr');
        ['Method', 'URL', 'Status', 'ms', 'Source'].forEach(h => hr.append(el('th', '', h)));
        thead.append(hr);
        const tbody = el('tbody');
        for (const r of networkLogs.slice(-80).reverse()) {
          const tr = el('tr');
          const stBadge = el('span', 'tb-badge ' + (r.status >= 200 && r.status < 300 ? 'ok' : r.status === 0 ? 'err' : 'warn'), r.status || r.blockedReason || 'ERR');
          const tdS = el('td'); tdS.append(stBadge);
          const tdU = el('td', 'tb-mono dy-net-url', r.url); tdU.title = r.url;
          tr.append(el('td', 'tb-mono', r.method), tdU, tdS, el('td', 'tb-mono', String(r.ms)), el('td', 'tb-mono', r.source));
          tbody.append(tr);
        }
        tbl.append(thead, tbody);
        dtBody.append(top, allowInp, mockBox, tbl);
      } else if (devTab === 'agent') {
        const top = el('div', 'tb-row');
        const pSel = el('select', 'tb-sel mp-sel');
        for (const [k, v] of Object.entries(AGENT_PRESETS)) {
          const o = el('option', '', zh ? v.zh : v.en); o.value = k; pSel.append(o);
        }
        pSel.onchange = () => {
          const p = AGENT_PRESETS[pSel.value];
          if (p) { scriptText = JSON.stringify(p.steps, null, 2); ta.value = scriptText; }
        };
        const runScBtn = el('button', 'tb-btn sm', zh ? '▶ 执行脚本' : '▶ Run Script');
        runScBtn.dataset.agentId = 'dy-run-script';
        const recBtn = el('button', 'tb-btn sec sm' + (recording ? ' on' : ''), recording ? (zh ? '⏹ 停止录制' : '⏹ Stop Rec') : (zh ? '⏺ 录制操作' : '⏺ Record'));
        const docBtn = el('button', 'tb-btn sec sm', zh ? '📋 Agent API' : '📋 Agent API');
        [runScBtn, recBtn, docBtn].forEach(b => { b.type = 'button'; });
        runScBtn.onclick = () => runScriptText(ta.value);
        recBtn.onclick = () => {
          recording = !recording;
          if (recording) recordedSteps = [];
          else if (recordedSteps.length) { scriptText = JSON.stringify(recordedSteps, null, 2); ta.value = scriptText; }
          sendToSandbox('setRecording', { enabled: recording });
          renderDevBody();
        };
        docBtn.onclick = () => copyText(agentDocText());
        top.append(pSel, runScBtn, recBtn, docBtn);

        const ta = el('textarea', 'tb-ta tb-mono dy-script-ta');
        ta.dataset.agentId = 'dy-script-editor';
        ta.value = scriptText;
        ta.oninput = () => { scriptText = ta.value; };
        dtBody.append(top, ta);
        if (lastScriptLog) dtBody.append(el('pre', 'tb-pre and-pre', JSON.stringify(lastScriptLog, null, 2)));
      } else if (devTab === 'touch') {
        const grp = el('div', 'tb-row');
        const fire = (lbl, act) => {
          const b = el('button', 'tb-btn sec sm', lbl); b.type = 'button';
          b.onclick = () => callSandboxRpc('agentAction', { action: act });
          grp.append(b);
        };
        fire(zh ? '👆 单击中心' : 'Tap Center', { action: 'tap', x: 0.45, y: 0.50 });
        fire(zh ? '⬆ 上滑' : 'Swipe Up', { action: 'swipe', fromX: 0.5, fromY: 0.68, toX: 0.5, toY: 0.30, durationMs: 280 });
        fire(zh ? '⬇ 下滑' : 'Swipe Down', { action: 'swipe', fromX: 0.5, fromY: 0.30, toX: 0.5, toY: 0.68, durationMs: 280 });
        fire(zh ? '⬅ 左滑' : 'Swipe Left', { action: 'swipe', fromX: 0.72, fromY: 0.50, toX: 0.22, toY: 0.50, durationMs: 260 });
        fire(zh ? '➡ 右滑' : 'Swipe Right', { action: 'swipe', fromX: 0.22, fromY: 0.50, toX: 0.72, toY: 0.50, durationMs: 260 });
        fire(zh ? '🤏 双指放大' : 'Pinch Out', { action: 'pinch', cx: 0.5, cy: 0.50, startDist: 0.1, endDist: 0.3, durationMs: 420 });
        fire(zh ? '🤏 双指缩小' : 'Pinch In', { action: 'pinch', cx: 0.5, cy: 0.50, startDist: 0.3, endDist: 0.1, durationMs: 420 });
        fire(zh ? '↻ 双指旋转 90°' : 'Rotate 90°', { action: 'rotate', cx: 0.5, cy: 0.50, radius: 0.2, deg: 90, durationMs: 450 });
        fire(zh ? '🤟 三指并发' : '3-Finger Chord', {
          action: 'multiTouch',
          steps: [
            { atMs: 0, touches: [{ id: 0, action: 'down', x: 0.28, y: 0.48 }, { id: 1, action: 'down', x: 0.48, y: 0.62 }, { id: 2, action: 'down', x: 0.68, y: 0.48 }] },
            { atMs: 450, touches: [{ id: 0, action: 'up' }, { id: 1, action: 'up' }, { id: 2, action: 'up' }] },
          ],
        });
        ['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].forEach(k => fire(k, { action: 'key', key: k, holdMs: 140 }));
        dtBody.append(grp);
      } else if (devTab === 'console') {
        const clr = el('button', 'tb-btn sec sm', zh ? '清空日志' : 'Clear'); clr.type = 'button';
        clr.onclick = () => { consoleLogs = []; renderDevTabs(); renderDevBody(); };
        dtBody.append(clr);
        if (!consoleLogs.length) dtBody.append(el('div', 'tb-lbl', zh ? '暂无日志输出' : 'No logs yet'));
        for (const e of consoleLogs.slice(-120)) dtBody.append(el('div', `mp-log-row lvl-${e.level}`, `[${e.level.toUpperCase()}] ${e.text}`));
      } else if (devTab === 'events') {
        if (!eventLogs.length) dtBody.append(el('div', 'tb-lbl', zh ? '暂无事件' : 'No events yet'));
        for (const e of eventLogs.slice(-120).reverse()) {
          dtBody.append(el('div', 'mp-log-row tg-ev-row', `${new Date(e.time).toLocaleTimeString()}  ${e.name}  ${e.data ? JSON.stringify(e.data) : ''}`));
        }
      } else if (devTab === 'storage') {
        const note = el('div', 'tb-lbl', zh ? '所有缓存仅保存在当前浏览器 localStorage，不与服务器交互。' : 'Stored strictly in browser localStorage; never sent to server.');
        const row = el('div', 'tb-row');
        const bucketSel = el('select', 'tb-sel mp-sel-sm');
        const o1 = el('option', '', 'tt.*'); o1.value = 'tt';
        const o2 = el('option', '', 'localStorage'); o2.value = 'localStorage';
        bucketSel.append(o1, o2);
        const kInp = el('input', 'tb-inp tb-mono'); kInp.placeholder = 'key'; kInp.style.width = '110px';
        const vInp = el('input', 'tb-inp tb-mono'); vInp.placeholder = 'value'; vInp.style.flex = '1';
        const sBtn = el('button', 'tb-btn sm', zh ? '写入' : 'Set');
        const cBtn = el('button', 'tb-btn danger sm', zh ? '清空本地存储' : 'Clear All');
        [sBtn, cBtn].forEach(b => { b.type = 'button'; });
        sBtn.onclick = () => { if (!kInp.value.trim()) return; sendToSandbox('storageOp', { bucket: bucketSel.value, op: 'set', key: kInp.value.trim(), value: vInp.value }); kInp.value = ''; vInp.value = ''; };
        cBtn.onclick = () => { sendToSandbox('storageOp', { bucket: 'all', op: 'clear' }); clearLocalPersist(); ctx.host?.toast?.(zh ? '已清空本地持久缓存' : 'Cleared local persistence'); };
        row.append(bucketSel, kInp, vInp, sBtn, cBtn);

        const mkTbl = (title, items, bucket) => {
          const h = el('div', 'tb-lbl', `${title} (${items.length})`);
          const tbl = el('table', 'tb-table');
          const tbody = el('tbody');
          for (const it of items) {
            const tr = el('tr');
            const dBtn = el('button', 'tb-btn sec sm', '×'); dBtn.type = 'button';
            dBtn.onclick = () => sendToSandbox('storageOp', { bucket, op: 'remove', key: it.key });
            const td = el('td'); td.append(dBtn);
            tr.append(el('td', 'tb-mono', it.key), el('td', 'tb-mono', it.value), td);
            tbody.append(tr);
          }
          tbl.append(tbody);
          dtBody.append(h, tbl);
        };
        dtBody.append(note, row);
        const archBox = el('div', 'dy-env-box');
        const archBytes = new TextEncoder().encode(archiveText || '').length;
        archBox.append(el('span', 'tb-lbl', `dy.saveArchive / dy.loadArchive (${(archBytes / 1024).toFixed(1)} KB / 500 KB)`));
        const archTa = el('textarea', 'tb-ta tb-mono');
        archTa.style.minHeight = '64px';
        archTa.value = archiveText;
        const archBtns = el('div', 'dy-pill-row');
        const archSave = el('button', 'tb-btn sm', zh ? '保存存档' : 'Save Archive');
        const archClr = el('button', 'tb-btn danger sm', zh ? '清空存档' : 'Clear');
        [archSave, archClr].forEach(b => { b.type = 'button'; });
        archSave.onclick = () => { sendToSandbox('archiveOp', { op: 'set', text: archTa.value }); };
        archClr.onclick = () => { archTa.value = ''; sendToSandbox('archiveOp', { op: 'clear' }); };
        archBtns.append(archSave, archClr);
        archBox.append(archTa, archBtns);
        dtBody.append(archBox);
        mkTbl('tt.* Storage', storageItems, 'tt');
        mkTbl('window.localStorage Proxy', localStorageItems, 'localStorage');
      }
    };

    dtCard.append(dtTabs, dtBody);
    rightCol.append(edCard, dtCard);
    shell.append(stageWrap, rightCol);
    root.append(bar, shell);

    // ---------- Native <dialog> Camera & Paste HTML Modals ----------
    let activeDlg = null;
    function openCameraDialog({ facing = 'environment' } = {}) {
      if (activeDlg) { try { activeDlg.close(); } catch {} activeDlg = null; }
      return new Promise((resolve) => {
        let settled = false;
        let stream = null;
        const finish = (r) => { if (!settled) { settled = true; resolve(r); } };
        const dlg = document.createElement('dialog');
        dlg.className = 'cam-dlg';
        dlg.setAttribute('closedby', 'any');
        dlg.setAttribute('aria-labelledby', 'dy-cam-title');
        const hd = el('div', 'tb-row');
        const h1 = el('h1', 'cam-title', zh ? '抖音小站摄像头测试 (本地)' : 'Douyin Camera Test (Local)');
        h1.id = 'dy-cam-title';
        const st = el('span', 'tb-badge warn', zh ? '请求权限中…' : 'Requesting…');
        hd.append(h1, el('span', 'sp'), st);
        const box = el('div', 'cam-stage');
        const vid = document.createElement('video');
        vid.className = 'cam-video'; vid.autoplay = true; vid.playsInline = true; vid.muted = true;
        box.append(vid);
        const ft = el('div', 'tb-row');
        const snapBtn = el('button', 'tb-btn sm', zh ? '📸 拍照确认' : '📸 Capture');
        const closeBtn = el('button', 'tb-btn sec sm', zh ? '关闭' : 'Close');
        [snapBtn, closeBtn].forEach(b => { b.type = 'button'; });
        snapBtn.onclick = () => {
          if (!stream || !vid.videoWidth) return;
          const cv = document.createElement('canvas'); cv.width = vid.videoWidth; cv.height = vid.videoHeight;
          cv.getContext('2d').drawImage(vid, 0, 0, cv.width, cv.height);
          finish({ ok: true, dataUrl: cv.toDataURL('image/jpeg', 0.9) });
          dlg.close();
        };
        closeBtn.onclick = () => dlg.close();
        ft.append(el('span', 'sp'), closeBtn, snapBtn);
        dlg.append(hd, box, ft);
        dlg.addEventListener('close', () => {
          if (stream) { try { stream.getTracks().forEach(t => t.stop()); } catch {} stream = null; }
          dlg.remove(); if (activeDlg === dlg) activeDlg = null; finish({ ok: false, error: 'cancel' });
        });
        document.body.append(dlg); activeDlg = dlg; dlg.showModal();
        if (!navigator.mediaDevices?.getUserMedia) { st.className = 'tb-badge err'; st.textContent = zh ? '不支持摄像头' : 'Unavailable'; return; }
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing } }, audio: false })
          .then((s) => { if (!dlg.open) { s.getTracks().forEach(t => t.stop()); return; } stream = s; vid.srcObject = s; st.className = 'tb-badge ok'; st.textContent = zh ? '● 摄像头就绪' : '● Camera live'; })
          .catch(() => { st.className = 'tb-badge err'; st.textContent = zh ? '权限拒绝/不可用' : 'Denied'; });
      });
    }

    function openPasteHtmlDialog() {
      if (activeDlg) { try { activeDlg.close(); } catch {} activeDlg = null; }
      const dlg = document.createElement('dialog');
      dlg.className = 'cam-dlg'; dlg.setAttribute('closedby', 'any'); dlg.setAttribute('aria-labelledby', 'dy-paste-title');
      const h1 = el('h1', 'cam-title', zh ? '粘贴单文件 AI 小游戏 HTML' : 'Paste Single-File AI Game HTML');
      h1.id = 'dy-paste-title';
      const ta = el('textarea', 'tb-ta tb-mono'); ta.style.minHeight = '240px'; ta.placeholder = '<!doctype html>...';
      const ft = el('div', 'tb-row');
      const cancel = el('button', 'tb-btn sec sm', zh ? '取消' : 'Cancel');
      const apply = el('button', 'tb-btn sm', zh ? '载入并运行' : 'Load & Run');
      [cancel, apply].forEach(b => { b.type = 'button'; });
      cancel.onclick = () => dlg.close();
      apply.onclick = () => {
        if (!ta.value.trim()) return;
        files = { 'index.html': ta.value }; markFilesDirty(); activeFile = 'index.html'; edTitle.textContent = activeFile;
        renderFileTree(); reloadSandbox(); dlg.close();
      };
      ft.append(el('span', 'sp'), cancel, apply);
      dlg.append(h1, ta, ft);
      dlg.addEventListener('close', () => { dlg.remove(); if (activeDlg === dlg) activeDlg = null; });
      document.body.append(dlg); activeDlg = dlg; dlg.showModal();
    }

    // ---------- Toolbar Actions ----------
    const loadTemplateById = (id) => {
      const tpl = templates[id];
      if (!tpl) return false;
      tplSel.value = id;
      files = { ...tpl.files };
      markFilesDirty();
      activeFile = 'index.html' in files ? 'index.html' : Object.keys(files).sort()[0];
      edTitle.textContent = activeFile;
      consoleLogs = []; eventLogs = []; networkLogs = []; lastSnapshot = null; lastCollisions = [];
      renderFileTree(); renderDevTabs(); renderDevBody(); reloadSandbox();
      return true;
    };

    tplSel.onchange = () => loadTemplateById(tplSel.value);
    devSel.onchange = () => {
      device = (CATALOG ? CATALOG.findDevice(devSel.value, DEVICES) : DEVICES.find(d => d.id === devSel.value)) || DEVICES[0];
      if (device.orient) orientation = device.orient;
      orientBtn.textContent = orientation === 'landscape' ? (zh ? '⇄ 横屏' : '⇄ Land') : (zh ? '⇅ 竖屏' : '⇅ Port');
      applyFrameSize();
      sendToSandbox('setDevice', { device });
      sendToSandbox('setOrientation', { orientation });
      scheduleComplianceAudit(450);
    };
    modeSel.onchange = () => {
      controlMode = modeSel.value;
      applyFrameSize();
      sendToSandbox('setMode', { controlMode, pinchLock, pinMode });
      syncAgentStateDom();
    };
    zoomSel.onchange = () => { zoom = Number(zoomSel.value) || 0.78; applyFrameSize(); };
    orientBtn.onclick = () => {
      orientation = orientation === 'landscape' ? 'portrait' : 'landscape';
      orientBtn.textContent = orientation === 'landscape' ? (zh ? '⇄ 横屏' : '⇄ Land') : (zh ? '⇅ 竖屏' : '⇅ Port');
      applyFrameSize();
      sendToSandbox('setOrientation', { orientation });
      scheduleComplianceAudit(450);
    };
    const syncSceneBtn = () => {
      sceneBtn.textContent = scene === 'feed' ? (zh ? '🎬 Feed态' : '🎬 Feed') : (zh ? '🖥 详情页' : '🖥 Detail');
      sceneBtn.classList.toggle('on', scene === 'detail');
    };
    sceneBtn.onclick = () => {
      const next = scene === 'feed' ? 'detail' : 'feed';
      sendToSandbox('setScene', { scene: next });
    };
    feedBtn.onclick = () => { feedChrome = !feedChrome; feedBtn.classList.toggle('on', feedChrome); sendToSandbox('setFeedChrome', { enabled: feedChrome }); syncAgentStateDom(); scheduleComplianceAudit(450); };
    safeBtn.onclick = () => { safeOverlay = !safeOverlay; safeBtn.classList.toggle('on', safeOverlay); sendToSandbox('setSafeOverlay', { enabled: safeOverlay }); syncAgentStateDom(); };
    vpadBtn.onclick = () => { vpad = !vpad; vpadBtn.classList.toggle('on', vpad); sendToSandbox('setVpad', { enabled: vpad }); syncAgentStateDom(); };
    pinchLockBtn.onclick = () => { pinchLock = !pinchLock; pinchLockBtn.classList.toggle('on', pinchLock); sendToSandbox('setMode', { controlMode, pinchLock, pinMode }); };
    pinModeBtn.onclick = () => { pinMode = !pinMode; pinModeBtn.classList.toggle('on', pinMode); sendToSandbox('setMode', { controlMode, pinchLock, pinMode }); };
    clrPinBtn.onclick = () => sendToSandbox('clearPinned');
    camBtn.onclick = () => openCameraDialog({ facing: 'user' });
    pasteBtn.onclick = () => openPasteHtmlDialog();
    runBtn.onclick = () => commitEditor(true);

    wsBtn.onclick = async () => {
      if (!ctx.host?.listWorkspaceFiles || !ctx.host?.readWorkspaceFile) return ctx.host?.toast?.(zh ? '无法读取工作区' : 'Workspace unavailable', 'warn');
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
      if (!('index.html' in next) && !('game.js' in next)) return ctx.host?.toast?.(zh ? '未找到 index.html 或 game.js' : 'No index.html or game.js found', 'warn');
      files = next; markFilesDirty(); activeFile = 'index.html' in next ? 'index.html' : 'game.js'; edTitle.textContent = activeFile; renderFileTree(); reloadSandbox();
    };
    zipBtn.onclick = () => (confirm(zh ? '确定导入 ZIP；取消导入本地文件夹' : 'OK for ZIP; Cancel for local folder') ? zipInp : dirInp).click();
    zipInp.onchange = async () => {
      const f = zipInp.files?.[0]; zipInp.value = ''; if (!f) return;
      try {
        const next = await readZipFiles(await f.arrayBuffer());
        if (!('index.html' in next) && !('game.js' in next)) throw new Error('No index.html or game.js found');
        files = next; markFilesDirty(); activeFile = 'index.html' in next ? 'index.html' : 'game.js'; edTitle.textContent = activeFile; renderFileTree(); reloadSandbox();
      } catch (e) { ctx.host?.toast?.(e.message, 'error'); }
    };
    dirInp.onchange = async () => {
      const list = [...(dirInp.files || [])]; dirInp.value = ''; if (!list.length) return;
      const next = {};
      for (const f of list) {
        const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/').replace(/^[^/]+\//, '');
        if (!rel) continue;
        if (TEXT_EXT_RE.test(rel)) next[rel] = await f.text();
        else if (MIME_BY_EXT[(rel.split('.').pop() || '').toLowerCase()] && f.size <= 4 * 1024 * 1024) next[rel] = bytesToDataUrl(new Uint8Array(await f.arrayBuffer()), rel);
      }
      if (!('index.html' in next) && !('game.js' in next)) return ctx.host?.toast?.('No index.html or game.js found', 'warn');
      files = next; markFilesDirty(); activeFile = 'index.html' in next ? 'index.html' : 'game.js'; edTitle.textContent = activeFile; renderFileTree(); reloadSandbox();
    };
    expBtn.onclick = () => {
      commitEditor(false);
      if (confirm(zh ? '确定导出抖音小站 ZIP 包；取消导出单文件离线预览 HTML' : 'OK for ZIP package; Cancel for single-file HTML')) {
        downloadBlob(buildZipBlob(files), 'douyin-xiaozhan-game.zip');
      } else {
        downloadBlob(new Blob([buildSingleFileHtml(files)], { type: 'text/html' }), 'douyin-xiaozhan-preview.html');
      }
    };

    // ---------- Inbound Messages (Sandbox + Agent postMessage) ----------
    const onMsg = (e) => {
      if (e.source === frame.contentWindow && e.data?.__dySandbox === 1) {
        const m = e.data;
        if (m.type === 'ready') {
          frameReady = true;
          sendToSandbox('boot', {
            files, device, orientation, controlMode, feedChrome, safeOverlay, vpad, pinchLock, pinMode,
            scene, env,
            initialStorage: { tt: storageItems, ls: localStorageItems, archive: archiveText },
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
        } else if (m.type === 'network') {
          networkLogs.push(m.payload);
          if (networkLogs.length > 200) networkLogs.shift();
          scheduleDevRender({ tabs: true, body: devTab === 'network' });
        } else if (m.type === 'storage') {
          storageItems = m.payload?.items || [];
          localStorageItems = m.payload?.localStorage || [];
          persistNow();
          if (devTab === 'storage') scheduleDevRender({ body: true });
        } else if (m.type === 'archive') {
          archiveText = typeof m.payload?.text === 'string' ? m.payload.text : '';
          persistNow();
          if (devTab === 'storage') scheduleDevRender({ body: true });
        } else if (m.type === 'sceneChanged') {
          scene = m.payload?.scene === 'detail' ? 'detail' : 'feed';
          syncSceneBtn();
          if (m.payload?.orientation && m.payload.orientation !== orientation) {
            orientation = m.payload.orientation === 'landscape' ? 'landscape' : 'portrait';
            orientBtn.textContent = orientation === 'landscape' ? (zh ? '⇄ 横屏' : '⇄ Land') : (zh ? '⇅ 竖屏' : '⇅ Port');
            applyFrameSize();
          }
          syncAgentStateDom();
          scheduleComplianceAudit(450);
        } else if (m.type === 'booted') {
          scheduleComplianceAudit(900);
        } else if (m.type === 'metrics') {
          latestMetrics = m.payload || latestMetrics;
          const rep = syncKpiStrip();
          if (devTab === 'qa' && !patchQaLiveDom(rep)) renderDevBody();
        } else if (m.type === 'recorded') {
          recordedSteps.push(m.payload);
        } else if (m.type === 'rpcReply') {
          const p = m.payload || {};
          const entry = pendingRpc.get(p.reqId);
          if (entry) { pendingRpc.delete(p.reqId); clearTimeout(entry.timer); entry.resolve(p); }
        } else if (m.type === 'requestCamera') {
          const reqId = m.payload?.reqId;
          openCameraDialog({ facing: m.payload?.facing === 'user' ? 'user' : 'environment' }).then((res) => {
            sendToSandbox('cameraResult', { reqId, ...res });
          });
        }
        return;
      }

      if (e.origin === location.origin && e.data?.__dyAgent === 1) {
        const { id, method, args } = e.data;
        const fn = agentApi[method];
        if (typeof fn !== 'function') {
          e.source?.postMessage?.({ __dyAgentReply: 1, id, ok: false, error: 'unknown_method' }, location.origin);
          return;
        }
        Promise.resolve().then(() => fn(...(Array.isArray(args) ? args : [])))
          .then(result => e.source?.postMessage?.({ __dyAgentReply: 1, id, ok: true, result }, location.origin))
          .catch(err => e.source?.postMessage?.({ __dyAgentReply: 1, id, ok: false, error: err?.message || String(err) }, location.origin));
      }
    };

    // ---------- Public Agent Automation API (window.__DOUYIN_SIM__) ----------
    const agentApi = {
      help: () => agentDocText(),
      getSchema: () => ({
        version: '3.0.0',
        localOnly: true,
        sdkModes: ['hybrid', 'xiaozhan3', 'minigame-tt'],
        modes: CONTROL_MODES.map(m => m[0]),
        devices: DEVICES.map(d => d.id),
        templates: Object.keys(templates),
        actions: ['tap', 'doubleTap', 'longPress', 'swipe', 'pinch', 'rotate', 'multiTouch', 'mouse', 'key', 'wait', 'snapshot', 'assert'],
        lifecycles: ['hide', 'show', 'feedSwipeAway', 'feedReturn', 'audioInterrupt', 'memoryWarning', 'webglLost', 'disconnected', 'shake'],
      }),
      getState: () => ({
        controlMode, orientation, scene, device: device.id, feedChrome, safeOverlay, vpad, env,
        activeFile, fileCount: Object.keys(files).length, metrics: latestMetrics,
      }),
      getScene: () => scene,
      enterDetail: () => { sendToSandbox('setScene', { scene: 'detail' }); return true; },
      exitDetail: () => { sendToSandbox('setScene', { scene: 'feed' }); return true; },
      setSdkMode: (mode) => {
        if (!['hybrid', 'xiaozhan3', 'minigame-tt'].includes(mode)) return false;
        applyEnvUpdate({ sdkMode: mode });
        if (devTab === 'env') renderDevBody();
        return true;
      },
      getArchive: () => archiveText,
      setArchive: (text) => { sendToSandbox('archiveOp', { op: 'set', text: String(text ?? '') }); return true; },
      clearArchive: () => { sendToSandbox('archiveOp', { op: 'clear' }); return true; },
      runCliCheck: () => runCliCheck(),
      exportFirstScreenPng: async () => {
        const r = await callSandboxRpc('captureFirstScreen');
        if (!r?.ok || !r.result) return { ok: false, error: r?.error || 'capture_failed' };
        return { ok: true, ...r.result };
      },
      coldStartDetail: async () => {
        scene = 'detail';
        syncSceneBtn();
        const r = await callSandboxRpc('coldStartDetail', { files });
        if (r?.ok && r.result?.orientation && r.result.orientation !== orientation) {
          orientation = r.result.orientation === 'landscape' ? 'landscape' : 'portrait';
          orientBtn.textContent = orientation === 'landscape' ? (zh ? '⇄ 横屏' : '⇄ Land') : (zh ? '⇅ 竖屏' : '⇅ Port');
          applyFrameSize();
        }
        syncAgentStateDom();
        scheduleComplianceAudit(450);
        return r?.ok ? { ok: true, ...r.result } : { ok: false, error: r?.error || 'cold_start_failed' };
      },
      runRoundtripSelftest: async () => {
        const sa = getStaticAudit();
        const stages = [];
        const errors = [];
        const captureStage = async (stage) => {
          await new Promise(r => setTimeout(r, 320));
          const [snap, comp] = await Promise.all([callSandboxRpc('captureFrame'), callSandboxRpc('getCompliance')]);
          const errCount = Number(snap?.result?.metrics?.errorCount ?? latestMetrics.errorCount ?? 0);
          const nb = Number(snap?.result?.nonBlackRatio ?? latestMetrics.nonBlackRatio ?? 1);
          const colCount = comp?.result?.collisions?.length || 0;
          const ok = snap?.ok && errCount === 0 && !snap?.result?.isBlank;
          if (!ok) errors.push(`${stage}: err=${errCount} blank=${!!snap?.result?.isBlank}`);
          stages.push({ stage, ok, errorCount: errCount, nonBlackRatio: nb, collisions: colCount, frameHash: snap?.result?.frameHash || '' });
        };
        sendToSandbox('setScene', { scene: 'feed' });
        await captureStage('feed-initial');
        if (sa.openplayCfg?.feed_only) {
          stages.push({ stage: 'detail', ok: true, skipped: true, errorCount: 0, nonBlackRatio: 1, collisions: 0 });
        } else {
          sendToSandbox('setScene', { scene: 'detail' });
          await captureStage('detail');
          sendToSandbox('setScene', { scene: 'feed' });
          await captureStage('feed-return');
        }
        return { ok: errors.length === 0, stages, errors };
      },
      getEnv: () => ({ ...env }),
      setEnv: (patch) => { applyEnvUpdate(patch); syncKpiStrip(); return { ...env }; },
      triggerLifecycle: (type) => { sendToSandbox('triggerLifecycle', { lifecycleType: type }); return true; },
      setSensor: (vals = {}) => { Object.assign(sensorState, vals); sendToSandbox('setSensor', { sensor: { ...sensorState } }); return { ...sensorState }; },
      shake: () => { sendToSandbox('triggerLifecycle', { lifecycleType: 'shake' }); return true; },
      toggleKeyboard: (open) => { sendToSandbox('toggleKeyboard', { open }); return true; },
      getNetworkLogs: () => [...networkLogs],
      clearNetworkLogs: () => { networkLogs = []; renderDevTabs(); if (devTab === 'network') renderDevBody(); return true; },
      setMockRules: (rules) => {
        if (!Array.isArray(rules)) return false;
        applyEnvUpdate({ mockRules: rules });
        mockRulesText = JSON.stringify(rules, null, 2);
        if (devTab === 'network') renderDevBody();
        return true;
      },
      setMode: (m) => {
        if (!CONTROL_MODES.some(x => x[0] === m)) return false;
        controlMode = m; modeSel.value = m; applyFrameSize();
        sendToSandbox('setMode', { controlMode, pinchLock, pinMode }); syncAgentStateDom();
        return true;
      },
      setDevice: (id) => {
        const d = CATALOG ? CATALOG.findDevice(id, DEVICES) : DEVICES.find(x => x.id === id);
        if (!d) return false;
        device = d; devSel.value = d.id;
        if (d.orient) orientation = d.orient;
        applyFrameSize();
        sendToSandbox('setDevice', { device });
        sendToSandbox('setOrientation', { orientation });
        syncAgentStateDom();
        scheduleComplianceAudit(450);
        return true;
      },
      getDevices: () => DEVICES.map(d => ({
        id: d.id, brand: d.brand || '', name: d.name, year: d.year || 2025,
        width: d.width, height: d.height, dpr: d.dpr || 1, notch: d.notch, platform: d.platform, category: d.category || 'phone',
      })),
      sweepResolutions: async (deviceIds) => {
        const ids = Array.isArray(deviceIds) && deviceIds.length
          ? deviceIds
          : (CATALOG?.REPRESENTATIVE_MATRIX_IDS || DEVICES.slice(0, 6).map(d => d.id));
        const results = [];
        for (const rawId of ids) {
          if (!agentApi.setDevice(rawId)) { results.push({ id: rawId, ok: false, error: 'unknown_device' }); continue; }
          await new Promise(r => setTimeout(r, 500));
          const [snap, comp] = await Promise.all([callSandboxRpc('captureFrame'), callSandboxRpc('getCompliance')]);
          results.push({
            id: device.id, brand: device.brand || '', name: device.name,
            viewport: `${phoneBezel.style.width}×${phoneBezel.style.height}`, dpr: device.dpr || 1, orientation, ok: true,
            fps: latestMetrics.fps, p95FrameMs: latestMetrics.p95FrameMs, errorCount: latestMetrics.errorCount,
            isBlank: snap?.result?.isBlank ?? latestMetrics.isBlank, frameHash: snap?.result?.frameHash ?? latestMetrics.frameHash,
            collisions: comp?.result?.collisions || [],
          });
        }
        return { ok: true, total: results.length, results };
      },
      setOrientation: (o) => { orientation = o === 'landscape' ? 'landscape' : 'portrait'; applyFrameSize(); sendToSandbox('setOrientation', { orientation }); scheduleComplianceAudit(450); return true; },
      setFeedChrome: (v) => { feedChrome = !!v; feedBtn.classList.toggle('on', feedChrome); sendToSandbox('setFeedChrome', { enabled: feedChrome }); scheduleComplianceAudit(450); return true; },
      setSafeOverlay: (v) => { safeOverlay = !!v; safeBtn.classList.toggle('on', safeOverlay); sendToSandbox('setSafeOverlay', { enabled: safeOverlay }); return true; },
      setVpad: (v) => { vpad = !!v; vpadBtn.classList.toggle('on', vpad); sendToSandbox('setVpad', { enabled: vpad }); return true; },
      loadFiles: (f) => {
        if (!f || typeof f !== 'object') return false;
        files = { ...f }; markFilesDirty(); activeFile = 'index.html' in files ? 'index.html' : Object.keys(files).sort()[0];
        edTitle.textContent = activeFile; renderFileTree(); reloadSandbox(); return true;
      },
      loadHtml: (html) => agentApi.loadFiles({ 'index.html': String(html || '') }),
      loadTemplate: (id) => loadTemplateById(id),
      reload: () => { reloadSandbox(); return true; },
      tap: (x, y, opts = {}) => callSandboxRpc('agentAction', { action: { action: 'tap', x, y, ...opts } }),
      doubleTap: (x, y, opts = {}) => callSandboxRpc('agentAction', { action: { action: 'doubleTap', x, y, ...opts } }),
      longPress: (x, y, durationMs = 650) => callSandboxRpc('agentAction', { action: { action: 'longPress', x, y, durationMs } }),
      swipe: (fromX, fromY, toX, toY, durationMs = 300) => callSandboxRpc('agentAction', { action: { action: 'swipe', fromX, fromY, toX, toY, durationMs } }),
      pinch: (opts = {}) => callSandboxRpc('agentAction', { action: { action: 'pinch', ...opts } }),
      rotate: (opts = {}) => callSandboxRpc('agentAction', { action: { action: 'rotate', ...opts } }),
      multiTouch: (arg) => callSandboxRpc('agentAction', { action: Array.isArray(arg) ? { action: 'multiTouch', touches: arg } : { action: 'multiTouch', ...arg } }),
      mouse: (op, x, y, deltaY = 0) => callSandboxRpc('agentAction', { action: { action: 'mouse', op, x, y, deltaY } }),
      key: (k, holdMs = 120) => callSandboxRpc('agentAction', { action: { action: 'key', key: k, holdMs } }),
      runScript: (steps, stopOnFail = true) => callSandboxRpc('agentScript', { steps, stopOnFail }, 60000).then(r => r.result || r),
      captureFrame: () => callSandboxRpc('captureFrame').then(r => r.result || r),
      getMetrics: () => ({ ...latestMetrics }),
      getComplianceReport: () => computeComplianceReport(),
    };

    window.__DOUYIN_SIM__ = agentApi;
    window.webideDouyinSim = agentApi;

    window.addEventListener('message', onMsg);
    ctx.onUnmount(() => {
      clearTimeout(auditTimer);
      clearTimeout(devRenderTimer);
      clearTimeout(editDirtyTimer);
      flushPersist();
      try { activeDlg?.close(); } catch {}
      window.removeEventListener('message', onMsg);
      for (const e of pendingRpc.values()) clearTimeout(e.timer);
      pendingRpc.clear();
      if (window.__DOUYIN_SIM__ === agentApi) delete window.__DOUYIN_SIM__;
      if (window.webideDouyinSim === agentApi) delete window.webideDouyinSim;
      frame.src = 'about:blank';
    });

    renderFileTree();
    renderDevTabs();
    renderDevBody();
    syncKpiStrip();
    bootSandbox();
  };
})();
