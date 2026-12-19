/* WebIDE Developer Toolbox — Embedded Web Android Emulator (wasmdroid / LineageOS 24 on Wasm) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const WISP_STORAGE_KEY = 'webide.toolbox.android.wisp.v1';
  const MEM_STORAGE_KEY = 'webide.toolbox.android.mem.v1';
  const MEM_ALLOWED = new Set(['4096', '3072', '2048']);
  const MAX_CD_BYTES = 32 * 1024 * 1024;
  const ZIP_TD = new TextDecoder('utf-8', { fatal: false });

  function isValidWispUrl(raw) {
    const s = String(raw || '').trim();
    if (!s || s === '0') return s;
    try {
      const u = new URL(s);
      return (u.protocol === 'ws:' || u.protocol === 'wss:') ? u.href : '';
    } catch { return ''; }
  }

  function findSigRev(u8, sig) {
    const b0 = sig & 0xff, b1 = (sig >>> 8) & 0xff, b2 = (sig >>> 16) & 0xff, b3 = (sig >>> 24) & 0xff;
    for (let i = u8.length - 4; i >= 0; i--) {
      if (u8[i] === b0 && u8[i + 1] === b1 && u8[i + 2] === b2 && u8[i + 3] === b3) return i;
    }
    return -1;
  }

  /**
   * Streaming ZIP Central Directory reader using File.slice() only.
   * Never loads the full APK/XAPK payload into memory.
   */
  async function readZipEntries(file) {
    const size = Number(file?.size || 0);
    if (size < 22) throw new Error('File too small to be a ZIP/APK package');

    const tailLen = Math.min(size, 65557);
    const tailStart = size - tailLen;
    const tailBuf = await file.slice(tailStart, size).arrayBuffer();
    const tailU8 = new Uint8Array(tailBuf);
    const tailDv = new DataView(tailBuf);

    let eocdPos = -1;
    for (let i = tailU8.length - 22; i >= 0; i--) {
      if (tailU8[i] === 0x50 && tailU8[i + 1] === 0x4b && tailU8[i + 2] === 0x05 && tailU8[i + 3] === 0x06) {
        const commentLen = tailDv.getUint16(i + 20, true);
        if (i + 22 + commentLen === tailU8.length) { eocdPos = i; break; }
      }
    }
    if (eocdPos < 0) eocdPos = findSigRev(tailU8, 0x06054b50);
    if (eocdPos < 0) throw new Error('ZIP End of Central Directory not found');

    let cdSize = tailDv.getUint32(eocdPos + 12, true);
    let cdOffset = tailDv.getUint32(eocdPos + 16, true);
    let totalEntries = tailDv.getUint16(eocdPos + 10, true);

    if (cdSize === 0xffffffff || cdOffset === 0xffffffff || totalEntries === 0xffff) {
      const locPos = eocdPos >= 20 ? eocdPos - 20 : findSigRev(tailU8.subarray(0, eocdPos), 0x07064b50);
      if (locPos >= 0 && tailDv.getUint32(locPos, true) === 0x07064b50) {
        const z64Off = Number(tailDv.getBigUint64(locPos + 8, true));
        if (z64Off >= 0 && z64Off + 56 <= size) {
          const z64Buf = await file.slice(z64Off, z64Off + 56).arrayBuffer();
          const z64Dv = new DataView(z64Buf);
          if (z64Dv.getUint32(0, true) === 0x06064b50) {
            totalEntries = Number(z64Dv.getBigUint64(32, true));
            cdSize = Number(z64Dv.getBigUint64(40, true));
            cdOffset = Number(z64Dv.getBigUint64(48, true));
          }
        }
      }
    }

    if (cdSize <= 0 || cdSize > MAX_CD_BYTES || cdOffset < 0 || cdOffset + cdSize > size) {
      throw new Error(`Invalid or oversized ZIP Central Directory (${cdSize} bytes)`);
    }

    const cdBuf = await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer();
    const cdU8 = new Uint8Array(cdBuf);
    const cdDv = new DataView(cdBuf);
    const names = [];
    let pos = 0;
    while (pos + 46 <= cdU8.length) {
      if (cdDv.getUint32(pos, true) !== 0x02014b50) break;
      const fnLen = cdDv.getUint16(pos + 28, true);
      const exLen = cdDv.getUint16(pos + 30, true);
      const cmLen = cdDv.getUint16(pos + 32, true);
      if (pos + 46 + fnLen > cdU8.length) break;
      names.push(ZIP_TD.decode(cdU8.subarray(pos + 46, pos + 46 + fnLen)));
      pos += 46 + fnLen + exLen + cmLen;
    }
    return { entryCount: names.length || totalEntries, names };
  }

  function analyzePackage(fileName, fileSize, parsed) {
    const extMatch = String(fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    const ext = extMatch ? extMatch[1] : 'apk';
    const abis = new Set();
    const apks = [];
    const obbs = [];
    let dexCount = 0;
    let hasManifest = false;

    for (const raw of parsed.names) {
      const name = raw.replace(/^\/+/, '');
      if (name === 'AndroidManifest.xml') hasManifest = true;
      if (/^classes\d*\.dex$/i.test(name)) dexCount++;
      const libMatch = name.match(/^lib\/([^/]+)\/[^/]+\.so$/i);
      if (libMatch) abis.add(libMatch[1]);
      if (/\.obb$/i.test(name)) obbs.push(name);
      if (/\.apk$/i.test(name)) {
        apks.push(name);
        if (/arm64[-_]?v8a/i.test(name)) abis.add('arm64-v8a');
        if (/armeabi[-_]?v7a/i.test(name)) abis.add('armeabi-v7a');
        if (/x86_64/i.test(name)) abis.add('x86_64');
        if (/(?:^|[^0-9_])x86(?:[^_]|$)/i.test(name) && !/x86_64/i.test(name)) abis.add('x86');
      }
    }

    const abiList = [...abis];
    const hasArm64 = abis.has('arm64-v8a');
    const isBundle = ext === 'apks' || ext === 'xapk' || ext === 'apkm' || apks.length > 0;
    let compat = 'unknown';
    if (hasArm64) compat = 'compatible';
    else if (!abiList.length && (hasManifest || dexCount > 0) && !isBundle) compat = 'pure-dex';
    else if (abiList.length > 0 && !hasArm64) compat = 'incompatible';

    return { fileName, fileSize, ext, isBundle, entryCount: parsed.entryCount, abiList, hasArm64, hasManifest, dexCount, apks, obbs, compat };
  }

  function detectBrowserInfo() {
    const ua = navigator.userAgent || '';
    const isIOS = /iP(hone|ad|od)/i.test(ua) || (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1);
    const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua);
    return { isIOS, isSafari };
  }

  function probeWebGL2() {
    const canvas = document.createElement('canvas');
    try {
      const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' }) || canvas.getContext('webgl2');
      if (!gl) return { ok: false, renderer: '' };
      let renderer = '';
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String((dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext?.();
      return { ok: true, renderer };
    } catch {
      return { ok: false, renderer: '' };
    }
  }

  M.android = async function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText, formatBytes } = ctx;
    const browser = detectBrowserInfo();
    const ac = new AbortController();
    let alive = true;
    ctx.onUnmount(() => {
      alive = false;
      ac.abort();
    });

    root.style.display = 'flex';
    root.style.flexDirection = 'column';
    root.style.gap = '8px';
    root.style.minHeight = '0';

    const badge = (cls, txt) => el('span', 'tb-badge ' + cls, txt);

    // ---------- Top Compact Toolbar ----------
    const bar = el('div', 'tb-row');
    bar.style.flex = 'none';
    const vmBadge = badge('ok', zh ? 'Android 17 · LineageOS 24 (上限 4 GB)' : 'Android 17 · LineageOS 24 (Max 4 GB)');
    const netBadge = badge('', zh ? '网络检测中…' : 'Checking network…');
    const memSel = el('select', 'tb-sel');
    memSel.style.width = 'auto';
    memSel.style.height = '24px';
    memSel.style.fontSize = '11px';
    memSel.style.padding = '0 8px';
    memSel.title = zh ? '选择模拟器分配内存（4 GB / 3 GB 为冷启动，2 GB 为 2.6s 预置快照）' : 'Select guest RAM (4 GB / 3 GB fresh boot, 2 GB 2.6s pre-built snapshot)';
    let savedMem = '4096';
    try {
      const m = localStorage.getItem(MEM_STORAGE_KEY) || '';
      if (MEM_ALLOWED.has(m)) savedMem = m;
    } catch {}
    for (const [val, lbl] of [
      ['4096', zh ? '4 GB 内存 (冷启动 · 上限)' : '4 GB RAM (fresh boot)'],
      ['3072', zh ? '3 GB 内存 (冷启动)' : '3 GB RAM (fresh boot)'],
      ['2048', zh ? '2 GB 内存 (2.6s 预置快照)' : '2 GB RAM (2.6s snapshot)'],
    ]) {
      const o = el('option', '', lbl);
      o.value = val;
      o.selected = val === savedMem;
      memSel.append(o);
    }
    const apkBtn = el('button', 'tb-btn sec sm', zh ? '📦 APK 预检' : '📦 APK Check');
    const wispBtn = el('button', 'tb-btn sec sm', zh ? '🌐 Wisp 中继' : '🌐 Wisp Relay');
    const reloadBtn = el('button', 'tb-btn sec sm', zh ? '↻ 重载' : '↻ Reload');
    const fsBtn = el('button', 'tb-btn sec sm', zh ? '⛶ 全屏' : '⛶ Fullscreen');
    apkBtn.type = wispBtn.type = reloadBtn.type = fsBtn.type = 'button';
    bar.append(vmBadge, netBadge, el('span', 'sp'), memSel, apkBtn, wispBtn, reloadBtn, fsBtn);

    // ---------- Collapsible APK arm64 Inspector Drawer ----------
    const apkDrawer = el('div', 'tb-card');
    apkDrawer.hidden = true;
    apkDrawer.style.flex = 'none';
    const apkDrop = el('div', 'tb-drop', zh
      ? '拖拽 .apk / .apks / .xapk / .apkm 到此处（或点击选择）检查 arm64-v8a 兼容性 — 仅读取 ZIP 索引，零上传；验证通过后可直接拖进下方手机屏幕安装'
      : 'Drop .apk / .apks / .xapk / .apkm here (or click) to check arm64-v8a compatibility locally — then drop the file onto the Android screen below to sideload');
    apkDrop.style.padding = '12px';
    const apkInp = el('input');
    apkInp.type = 'file';
    apkInp.accept = '.apk,.apks,.xapk,.apkm,.zip';
    apkInp.hidden = true;
    const apkOut = el('div', 'tb-col');
    apkOut.hidden = true;
    apkDrawer.append(apkDrop, apkInp, apkOut);

    async function inspectApkFile(file) {
      if (!file) return;
      apkOut.hidden = false;
      apkOut.replaceChildren(el('div', 'tb-lbl', zh ? `正在解析 ${file.name} (${formatBytes(file.size)})…` : `Inspecting ${file.name} (${formatBytes(file.size)})…`));
      try {
        const parsed = await readZipEntries(file);
        if (!alive) return;
        const info = analyzePackage(file.name, file.size, parsed);
        let cls = 'warn', txt = zh ? '架构未明确' : 'ABI unclear';
        if (info.compat === 'compatible') { cls = 'ok'; txt = zh ? '✓ 包含 arm64-v8a，可直接拖入模拟器安装' : '✓ Includes arm64-v8a — ready to drag into emulator'; }
        else if (info.compat === 'pure-dex') { cls = 'ok'; txt = zh ? '✓ 纯 DEX（无原生库），通常兼容' : '✓ Pure DEX APK — usually compatible'; }
        else if (info.compat === 'incompatible') { cls = 'err'; txt = zh ? `✕ 仅 [${info.abiList.join(', ')}]，缺少 arm64-v8a` : `✕ Only [${info.abiList.join(', ')}], missing arm64-v8a`; }
        const row = el('div', 'tb-row');
        row.append(el('strong', '', `${info.fileName} (${formatBytes(info.fileSize)})`), badge('', `${info.entryCount} entries`), badge(cls, txt));
        const meta = el('div', 'tb-lbl', `ABIs: ${info.abiList.length ? info.abiList.join(', ') : 'pure DEX'} · DEX: ${info.dexCount}${info.apks.length ? ` · Split APKs: ${info.apks.length}` : ''}${info.obbs.length ? ` · OBB: ${info.obbs.length}` : ''}`);
        meta.style.whiteSpace = 'normal';
        apkOut.replaceChildren(row, meta);
      } catch (e) {
        if (!alive) return;
        apkOut.replaceChildren(badge('err', `${zh ? '解析失败' : 'Failed'}: ${e.message}`));
      }
    }
    apkDrop.onclick = () => apkInp.click();
    apkInp.onchange = () => { if (apkInp.files?.[0]) inspectApkFile(apkInp.files[0]); apkInp.value = ''; };
    apkDrop.ondragover = (e) => { e.preventDefault(); apkDrop.classList.add('drag'); };
    apkDrop.ondragleave = () => apkDrop.classList.remove('drag');
    apkDrop.ondrop = (e) => { e.preventDefault(); apkDrop.classList.remove('drag'); if (e.dataTransfer?.files?.[0]) inspectApkFile(e.dataTransfer.files[0]); };

    // ---------- Collapsible Wisp Network Relay Drawer ----------
    const wispDrawer = el('div', 'tb-card');
    wispDrawer.hidden = true;
    wispDrawer.style.flex = 'none';
    const wispTitle = el('div', 'tb-lbl', zh
      ? '配置手机上网的 Wisp WebSocket 中继（留空默认保留虚拟网卡以秒开快照；公网未设 WEBIDE_ANDROID_WISP=1 时自动离线；填 0 将禁用网卡并强制冷启动；也可填私有中继 ws://127.0.0.1:6001/）'
      : 'Configure Wisp WebSocket relay (leave empty to keep virtual NIC for snapshot boot — offline on public hosts unless WEBIDE_ANDROID_WISP=1; 0 disables NIC & forces cold boot; or ws://127.0.0.1:6001/)');
    wispTitle.style.whiteSpace = 'normal';
    const wispRow = el('div', 'tb-row');
    const wispInp = el('input', 'tb-inp tb-mono');
    wispInp.style.flex = '1';
    wispInp.placeholder = 'auto (/android-vm/wisp/) | 0 | ws://127.0.0.1:6001/';
    try { wispInp.value = localStorage.getItem(WISP_STORAGE_KEY) || ''; } catch {}
    const wispApply = el('button', 'tb-btn sm', zh ? '应用并重启模拟器' : 'Apply & Reload');
    const wispReset = el('button', 'tb-btn sec sm', zh ? '恢复自动' : 'Auto');
    const relayCmd = /win/i.test(navigator.userAgent || '')
      ? 'irm https://wasmdroid.dev/relay.ps1 | iex'
      : 'curl -fsSL https://wasmdroid.dev/relay.sh | sh';
    const relayCp = el('button', 'tb-btn sec sm', zh ? '复制私有中继命令 (UDP/不限速)' : 'Copy Private Relay Cmd');
    wispApply.type = wispReset.type = relayCp.type = 'button';
    relayCp.onclick = () => copyText(relayCmd);
    wispRow.append(wispInp, wispApply, wispReset, relayCp);
    wispDrawer.append(wispTitle, wispRow);

    apkBtn.onclick = () => {
      apkDrawer.hidden = !apkDrawer.hidden;
      if (!apkDrawer.hidden) wispDrawer.hidden = true;
    };
    wispBtn.onclick = () => {
      wispDrawer.hidden = !wispDrawer.hidden;
      if (!wispDrawer.hidden) apkDrawer.hidden = true;
    };

    // ---------- Main Embedded Emulator Stage ----------
    const stage = el('div', '');
    stage.style.position = 'relative';
    stage.style.flex = '1';
    stage.style.minHeight = '420px';
    stage.style.borderRadius = '10px';
    stage.style.overflow = 'hidden';
    stage.style.border = '1px solid var(--border)';
    stage.style.background = '#050509';
    stage.style.display = 'flex';
    stage.style.flexDirection = 'column';

    root.append(bar, apkDrawer, wispDrawer, stage);

    // Fetch backend Wisp capability status
    let serverStatus = { ok: false, wispEnabled: false, wispPath: '/android-vm/wisp/' };
    try {
      const r = await fetch('/android-vm/status', { signal: ac.signal });
      if (r.ok) serverStatus = await r.json();
    } catch {}
    if (!alive) return;

    const customWisp = (() => { try { return localStorage.getItem(WISP_STORAGE_KEY) || ''; } catch { return ''; } })();
    const builtInWisp = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${serverStatus.wispPath || '/android-vm/wisp/'}`;

    function effectiveWispParam() {
      const raw = (wispInp.value || customWisp || '').trim();
      if (raw === '0') return '0';
      const valid = isValidWispUrl(raw);
      return valid || builtInWisp;
    }

    function syncNetBadge(param) {
      if (param === '0') {
        netBadge.className = 'tb-badge warn';
        netBadge.textContent = zh ? '○ 已禁用网卡 (将跳过快照冷启动)' : '○ NIC disabled (cold boot)';
      } else if (param === builtInWisp) {
        if (serverStatus.wispEnabled) {
          netBadge.className = 'tb-badge ok';
          netBadge.textContent = zh ? '● 内置 Wisp 联网就绪' : '● Built-in Wisp Network';
        } else {
          netBadge.className = 'tb-badge warn';
          netBadge.textContent = zh ? '○ 离线模式 (快照正常启动，可本地装 APK)' : '○ Offline (snapshot boots, local APKs work)';
        }
      } else {
        netBadge.className = 'tb-badge ok';
        netBadge.textContent = zh ? '● 自定义 Wisp 中继' : '● Custom Wisp Relay';
      }
    }

    // Check browser capabilities required to run wasmdroid inside current page
    const isolated = Boolean(window.crossOriginIsolated);
    const hasJspi = typeof WebAssembly === 'object' && typeof WebAssembly.Suspending === 'function';
    const gl = probeWebGL2();
    const hasOpfs = typeof navigator.storage?.getDirectory === 'function';
    const canEmbedRun = isolated && hasJspi && gl.ok && hasOpfs && !browser.isIOS && !browser.isSafari;

    function mountEmulator() {
      const wispParam = effectiveWispParam();
      syncNetBadge(wispParam);
      const mem = MEM_ALLOWED.has(memSel.value) ? Number(memSel.value) : 4096;
      const freshQs = mem > 2048 ? 'fresh=1&' : '';

      const url = `/android-vm/?${freshQs}mem=${mem}&dark=1&wisp=${encodeURIComponent(wispParam)}`;
      const overlay = el('div', '');
      overlay.style.cssText = 'position:absolute;inset:0;display:grid;place-content:center;gap:10px;padding:24px;text-align:center;background:#07070d;z-index:2;';
      const oTitle = el('div', 'tb-head-title', zh
        ? `正在当前页面加载 Android 17 (${Math.round(mem / 1024)} GB 内存 · wasmdroid Wasm)…`
        : `Loading Android 17 (${Math.round(mem / 1024)} GB RAM · wasmdroid Wasm) inside this tab…`);
      const oSub = el('div', 'tb-lbl', zh
        ? (mem > 2048
          ? `当前为 ${Math.round(mem / 1024)} GB 内存冷启动模式（首次约 45–60 秒；进入后在系统内 Save my phone 保存到 OPFS 下次可秒开；如需立即体验预置快照，可在右上角切回 2 GB）。`
          : '首次打开服务端将从 GitHub Releases 流式拉取约 15 MB 网页内核包（之后缓存在内存与浏览器 OPFS 中）；进入后点击 Start 即可使用，支持直接拖拽 arm64 .apk 安装。')
        : (mem > 2048
          ? `${Math.round(mem / 1024)} GB RAM uses fresh cold boot (~45–60s first time; save your phone to OPFS for fast resume later, or pick 2 GB above for the 2.6s pre-built snapshot).`
          : 'On first open, the stateless host fetches the 15 MB Wasm page bundle cleanly in memory and streams system snapshots to browser OPFS; press Start inside Android once loaded.'));
      oSub.style.whiteSpace = 'normal';
      oSub.style.maxWidth = '560px';
      oSub.style.justifyContent = 'center';
      overlay.append(oTitle, oSub);

      const frame = document.createElement('iframe');
      frame.style.cssText = 'width:100%;height:100%;flex:1;border:0;background:#000;';
      frame.allow = 'cross-origin-isolated; clipboard-read; clipboard-write; autoplay';
      frame.title = zh ? 'Web 安卓模拟器 (wasmdroid)' : 'Web Android Emulator (wasmdroid)';
      frame.onload = () => {
        overlay.hidden = true;
      };
      frame.onerror = () => {
        oTitle.textContent = zh ? '模拟器运行时加载失败' : 'Failed to load Android runtime';
      };
      frame.src = url;
      stage.replaceChildren(overlay, frame);
    }

    function showPreflightFallback() {
      const wispParam = effectiveWispParam();
      syncNetBadge(wispParam);
      const wrap = el('div', '');
      wrap.style.cssText = 'padding:20px;overflow:auto;display:grid;gap:12px;align-content:start;';
      const card = el('div', 'tb-card');
      const title = el('div', 'tb-head-title', zh ? '当前浏览器上下文无法直接运行 Wasm 安卓虚拟机' : 'Current Browser Context Missing Required Capabilities');
      const grid = el('div', 'tb-grid3');
      const item = (k, ok, msg) => {
        const c = el('div', 'tb-kpi');
        const r = el('div', 'tb-row');
        r.append(el('span', 'tb-kpi-k', k), el('span', 'sp'), badge(ok ? 'ok' : 'err', ok ? 'OK' : (zh ? '缺失' : 'Missing')));
        const v = el('div', 'tb-kpi-v', msg);
        v.style.fontSize = '12.5px';
        c.append(r, v);
        return c;
      };
      grid.append(
        item('Cross-Origin Isolated', isolated, isolated ? 'SharedArrayBuffer ready' : (zh ? '需要 HTTPS 或 localhost 访问以启用 SharedArrayBuffer' : 'Requires HTTPS or localhost for SharedArrayBuffer')),
        item('WebAssembly JSPI', hasJspi, hasJspi ? 'WebAssembly.Suspending()' : (zh ? '请使用桌面 Chrome / Edge / Firefox 或 Android Chrome' : 'Use Chrome, Edge, Firefox, or Android Chrome')),
        item('WebGL2 + OPFS', gl.ok && hasOpfs, (gl.ok && hasOpfs) ? (gl.renderer || 'WebGL2 + OPFS ready') : (zh ? '需要开启 WebGL2 硬件加速与 OPFS 存储' : 'Requires WebGL2 and OPFS storage'))
      );
      const hint = el('div', 'tb-lbl', zh
        ? '提示：Safari / iPhone / iPad 暂不支持 WebAssembly JSPI；若当前通过明文 http://<VPS-IP> 访问，浏览器会禁用 SharedArrayBuffer，请改用 HTTPS 或 http://127.0.0.1:47321/。'
        : 'Note: Safari/iOS lacks WebAssembly JSPI, and plain http://<IP> disables SharedArrayBuffer. Use Chrome/Edge/Firefox over HTTPS or localhost.');
      hint.style.whiteSpace = 'normal';
      const tryBtn = el('button', 'tb-btn sm', zh ? '仍尝试在当前页面加载' : 'Attempt Load Anyway');
      tryBtn.type = 'button';
      tryBtn.onclick = () => mountEmulator();
      card.append(title, grid, hint, tryBtn);
      wrap.append(card);
      stage.replaceChildren(wrap);
    }

    wispApply.onclick = () => {
      const v = wispInp.value.trim();
      if (v && v !== '0' && !isValidWispUrl(v)) {
        ctx.host?.toast?.(zh ? '请输入有效的 ws:// 或 wss:// 地址，或填 0 表示离线' : 'Enter a valid ws:// or wss:// URL, or 0 for offline', 'warn');
        return;
      }
      try {
        if (v) localStorage.setItem(WISP_STORAGE_KEY, v);
        else localStorage.removeItem(WISP_STORAGE_KEY);
      } catch {}
      wispDrawer.hidden = true;
      mountEmulator();
    };
    wispReset.onclick = () => {
      wispInp.value = '';
      try { localStorage.removeItem(WISP_STORAGE_KEY); } catch {}
      wispDrawer.hidden = true;
      mountEmulator();
    };
    memSel.onchange = () => {
      try { localStorage.setItem(MEM_STORAGE_KEY, memSel.value); } catch {}
      mountEmulator();
    };
    reloadBtn.onclick = () => mountEmulator();
    fsBtn.onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else stage.requestFullscreen?.().catch(() => {});
    };

    if (canEmbedRun) mountEmulator();
    else showPreflightFallback();
  };
})();
