/* WebIDE Developer Toolbox — Web Android Emulator (wasmdroid) Preflight, APK Inspector & Launcher */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const CUSTOM_URL_KEY = 'webide.toolbox.android.url.v1';
  const WASMDROID_URL = 'https://wasmdroid.dev/';
  const WASMDROID_LOCAL_URL = 'http://127.0.0.1:8497/';
  const MAX_CD_BYTES = 32 * 1024 * 1024;
  const ZIP_TD = new TextDecoder('utf-8', { fatal: false });

  function isValidCustomUrl(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      if (u.protocol === 'https:') return u.href;
      if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return u.href;
      return '';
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
    if (eocdPos < 0) throw new Error('ZIP End of Central Directory not found (not a valid APK/XAPK/APKS/APKM)');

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
    const isAndroid = /Android/i.test(ua);
    const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua);
    const isEdge = /Edg\//i.test(ua);
    const isOpera = /OPR\//i.test(ua);
    const isFirefox = /Firefox\//i.test(ua);
    const isChrome = /Chrome\//i.test(ua) && !isEdge && !isOpera;
    return { isIOS, isAndroid, isSafari, isEdge, isOpera, isFirefox, isChrome };
  }

  function probeWebGL2() {
    const canvas = document.createElement('canvas');
    let gl = null;
    try {
      gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' }) || canvas.getContext('webgl2');
      if (!gl) return { ok: false, renderer: '' };
      let renderer = '';
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      else renderer = String(gl.getParameter(gl.RENDERER) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext?.();
      return { ok: true, renderer };
    } catch {
      return { ok: false, renderer: '' };
    }
  }

  M.android = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText, formatBytes } = ctx;
    const browser = detectBrowserInfo();
    let localAbort = null;
    let alive = true;

    ctx.onUnmount(() => {
      alive = false;
      localAbort?.abort();
    });

    const badge = (cls, txt) => el('span', 'tb-badge ' + cls, txt);
    const linkBtn = (href, cls, txt) => {
      const a = el('a', cls, txt);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.textDecoration = 'none';
      return a;
    };

    // ---------- 1. Launch & Local Instance Card ----------
    const launchCard = el('div', 'tb-card');
    const launchHead = el('div', 'tb-row');
    launchHead.append(
      el('div', 'tb-head-title', zh ? '启动 wasmdroid 浏览器安卓模拟器' : 'Launch wasmdroid Browser Android'),
      badge('ok', 'Android 15 · 16 · 17 / LineageOS')
    );

    const intro = el('div', 'tb-lbl', zh
      ? 'wasmdroid 基于 unkernel (Linux → Wasm) + ARM64 JIT + virglrenderer WebGL2，直接在你当前浏览器的标签页内本地运行完整 Android 15–17 系统（非远程云手机）。'
      : 'wasmdroid runs real Android 15–17 (LineageOS arm64) locally in your browser via unkernel (Linux-to-Wasm) + virglrenderer WebGL2 — zero cloud phone.');
    intro.style.whiteSpace = 'normal';
    intro.style.lineHeight = '1.5';

    const isoNote = el('div', 'tb-lbl', zh
      ? '说明：wasmdroid 需要独立标签页开启 COOP/COEP 跨域隔离（SharedArrayBuffer）并完成首次人机校验，无法嵌入跨域 iframe，请通过下方按钮在独立窗口或标签页启动。'
      : 'Note: wasmdroid requires top-level COOP/COEP cross-origin isolation (SharedArrayBuffer) and cannot run inside a cross-origin iframe, so it opens in an isolated tab or app window.');
    isoNote.style.whiteSpace = 'normal';
    isoNote.style.lineHeight = '1.5';
    isoNote.style.color = 'var(--faint)';

    const btnRow = el('div', 'tb-row');
    const openOfficial = linkBtn(WASMDROID_URL, 'tb-btn', zh ? '🚀 启动官方实例 (wasmdroid.dev)' : '🚀 Open wasmdroid.dev');
    const openPopup = el('button', 'tb-btn sec', zh ? '📱 独立小窗启动' : '📱 App Window');
    openPopup.type = 'button';
    openPopup.onclick = () => {
      window.open(WASMDROID_URL, '_blank', 'noopener,noreferrer,width=1280,height=860');
    };
    const detectLocalBtn = el('button', 'tb-btn sec', zh ? '🔍 检测本地实例 (127.0.0.1:8497)' : '🔍 Detect Local (127.0.0.1:8497)');
    detectLocalBtn.type = 'button';
    btnRow.append(openOfficial, openPopup, detectLocalBtn);

    const localRow = el('div', 'tb-row');
    localRow.hidden = true;
    const localBadge = badge('', '');
    const openLocalLink = linkBtn(WASMDROID_LOCAL_URL, 'tb-btn sm', zh ? '打开本地实例 127.0.0.1:8497' : 'Open Local 127.0.0.1:8497');
    openLocalLink.hidden = true;
    localRow.append(localBadge, openLocalLink);

    const customRow = el('div', 'tb-row');
    const customInp = el('input', 'tb-inp tb-mono');
    customInp.style.flex = '1';
    customInp.placeholder = zh ? '自定义自托管地址（如 https://android.example.com 或 http://127.0.0.1:8497）' : 'Custom self-hosted URL (https://... or http://127.0.0.1:8497)';
    try { customInp.value = localStorage.getItem(CUSTOM_URL_KEY) || ''; } catch {}
    customInp.oninput = () => {
      try {
        const v = customInp.value.trim();
        if (v) localStorage.setItem(CUSTOM_URL_KEY, v);
        else localStorage.removeItem(CUSTOM_URL_KEY);
      } catch {}
    };
    const openCustomBtn = el('button', 'tb-btn sec', zh ? '打开自定义地址' : 'Open Custom URL');
    openCustomBtn.type = 'button';
    openCustomBtn.onclick = () => {
      const valid = isValidCustomUrl(customInp.value);
      if (!valid) {
        ctx.host?.toast?.(zh ? '请输入有效的 https:// 地址或本机 http://127.0.0.1 / localhost 地址' : 'Enter a valid https:// URL or local http://127.0.0.1 / localhost URL', 'warn');
        return;
      }
      window.open(valid, '_blank', 'noopener,noreferrer');
    };
    customRow.append(customInp, openCustomBtn);

    async function probeLocal(silent = false) {
      localAbort?.abort();
      localAbort = new AbortController();
      const timer = setTimeout(() => localAbort.abort(), 1500);
      localRow.hidden = false;
      localBadge.className = 'tb-badge';
      localBadge.textContent = zh ? '正在探测 http://127.0.0.1:8497 …' : 'Probing http://127.0.0.1:8497 …';
      openLocalLink.hidden = true;
      try {
        await fetch(WASMDROID_LOCAL_URL, { mode: 'no-cors', cache: 'no-store', signal: localAbort.signal });
        if (!alive) return;
        localBadge.className = 'tb-badge ok';
        localBadge.textContent = zh ? '● 已检测到本地 wasmdroid 实例 (127.0.0.1:8497)' : '● Local wasmdroid detected at 127.0.0.1:8497';
        openLocalLink.hidden = false;
      } catch {
        if (!alive) return;
        if (silent) {
          localRow.hidden = true;
        } else {
          localBadge.className = 'tb-badge warn';
          localBadge.textContent = zh ? '○ 未检测到本地 127.0.0.1:8497 实例（可先运行下方 node local/run.mjs）' : '○ No local instance on 127.0.0.1:8497 (run node local/run.mjs below)';
        }
      } finally {
        clearTimeout(timer);
      }
    }
    detectLocalBtn.onclick = () => probeLocal(false);
    if (!(browser.isSafari && location.protocol === 'https:')) probeLocal(true);

    launchCard.append(launchHead, intro, isoNote, btnRow, localRow, customRow);

    // ---------- 2. Live Browser Preflight Diagnostics Card ----------
    const preCard = el('div', 'tb-card');
    const preHead = el('div', 'tb-row');
    const preTitle = el('div', 'tb-head-title', zh ? '运行环境实时预检 (Browser Preflight)' : 'Live Browser Preflight Diagnostics');
    const preVerdict = badge('', zh ? '检测中…' : 'Checking…');
    const recheckBtn = el('button', 'tb-btn sec sm', zh ? '重新检测' : 'Re-check');
    recheckBtn.type = 'button';
    preHead.append(preTitle, preVerdict, el('span', 'sp'), recheckBtn);
    const preGrid = el('div', 'tb-grid3');
    const preNote = el('div', 'tb-lbl', '');
    preNote.style.whiteSpace = 'normal';
    preNote.style.lineHeight = '1.5';
    preCard.append(preHead, preGrid, preNote);

    function makeDiagCard(label, statusCls, statusText, detail) {
      const c = el('div', 'tb-kpi');
      const top = el('div', 'tb-row');
      top.append(el('span', 'tb-kpi-k', label), el('span', 'sp'), badge(statusCls, statusText));
      const v = el('div', 'tb-kpi-v', detail);
      v.style.fontSize = '13px';
      v.style.wordBreak = 'break-word';
      c.append(top, v);
      return c;
    }

    async function runPreflight() {
      const hasJspi = typeof WebAssembly === 'object' && typeof WebAssembly.Suspending === 'function';
      const glInfo = probeWebGL2();
      const hasOpfs = typeof navigator.storage?.getDirectory === 'function';
      let freeText = zh ? '未知' : 'Unknown';
      let quotaCls = hasOpfs ? 'ok' : 'err';
      try {
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          if (est.quota != null && est.usage != null) {
            const avail = Math.max(0, est.quota - est.usage);
            freeText = `${formatBytes(avail)} ${zh ? '可用' : 'free'}`;
            if (avail < 512 * 1024 * 1024) quotaCls = 'warn';
          }
        }
      } catch {}
      if (!alive) return;

      const cores = Number(navigator.hardwareConcurrency || 0);
      const mem = Number(navigator.deviceMemory || 0);
      let isBrave = false;
      try { isBrave = !!(await navigator.brave?.isBrave?.()); } catch {}
      if (!alive) return;

      let platCls = 'ok';
      let platTxt = zh ? '兼容' : 'Supported';
      let platDetail = browser.isChrome ? 'Chrome' : browser.isEdge ? 'Edge' : browser.isFirefox ? 'Firefox' : browser.isOpera ? 'Opera' : 'Chromium/Other';
      if (isBrave) {
        platCls = 'warn';
        platTxt = 'Brave';
        platDetail = zh ? 'Brave（需为站点关闭 Shields）' : 'Brave (disable Shields on site)';
      } else if (browser.isIOS) {
        platCls = 'err';
        platTxt = zh ? '不支持' : 'Unsupported';
        platDetail = zh ? '暂不支持 iPhone / iPad' : 'iOS / iPadOS not supported';
      } else if (browser.isSafari) {
        platCls = 'err';
        platTxt = 'Safari';
        platDetail = zh ? '缺少 JSPI，请换用 Chrome/Edge/Firefox' : 'Use Chrome/Edge/Firefox';
      } else if (browser.isAndroid) {
        platDetail = 'Android Chrome';
      }

      const cpuCls = cores >= 4 ? 'ok' : cores > 0 ? 'warn' : 'warn';
      const cpuText = (cores ? `${cores} CPUs` : '? CPUs') + (mem ? ` · ≥${mem} GB RAM` : '');

      preGrid.replaceChildren(
        makeDiagCard('WebAssembly JSPI', hasJspi ? 'ok' : 'err', hasJspi ? (zh ? '支持' : 'Ready') : (zh ? '缺失' : 'Missing'), hasJspi ? 'WebAssembly.Suspending()' : (zh ? '需要新版 Chrome/Edge/Firefox' : 'Requires Chrome/Edge/Firefox with JSPI')),
        makeDiagCard('WebGL2 GPU', glInfo.ok ? 'ok' : 'err', glInfo.ok ? (zh ? '可用' : 'Ready') : (zh ? '不可用' : 'Unavailable'), glInfo.ok ? (glInfo.renderer || 'WebGL2 enabled') : (zh ? '无法创建 WebGL2 上下文' : 'Failed to create WebGL2 context')),
        makeDiagCard('OPFS & ' + (zh ? '存储配额' : 'Storage'), quotaCls, hasOpfs ? (quotaCls === 'warn' ? (zh ? '空间偏紧' : 'Low') : (zh ? '就绪' : 'Ready')) : (zh ? '不支持' : 'Missing'), hasOpfs ? `${freeText} (${zh ? '首次需 ~400MB–1.5GB' : 'needs ~400MB–1.5GB'})` : (zh ? 'OPFS 不可用' : 'OPFS unavailable')),
        makeDiagCard(zh ? 'CPU 与内存参考' : 'CPU & Memory', cpuCls, cores >= 4 ? (zh ? '推荐' : 'Good') : (zh ? '偏低' : 'Low'), `${cpuText} · ${zh ? '标签页约需 2.6–3 GB' : '~2.6–3 GB RAM/tab'}`),
        makeDiagCard(zh ? '浏览器 / 平台' : 'Browser / OS', platCls, platTxt, platDetail),
        makeDiagCard(zh ? '指令集架构' : 'Guest ABI', 'ok', 'arm64-v8a', zh ? '仅支持 64 位 ARM64 应用' : 'ARM64 (arm64-v8a) apps only')
      );

      const blocked = browser.isIOS || browser.isSafari || !hasJspi || !glInfo.ok || !hasOpfs;
      if (blocked) {
        preVerdict.className = 'tb-badge err';
        preVerdict.textContent = zh ? '当前浏览器不满足全部运行条件' : 'Missing required browser capabilities';
        preNote.textContent = zh
          ? '请使用桌面端 Chrome / Edge / Firefox / Opera 或 Android Chrome 打开，并确保开启 WebGL2 与硬件加速。'
          : 'Please open with desktop Chrome, Edge, Firefox, Opera, or Android Chrome with WebGL2 enabled.';
      } else if (isBrave || quotaCls === 'warn' || (cores > 0 && cores < 4)) {
        preVerdict.className = 'tb-badge warn';
        preVerdict.textContent = zh ? '可运行（有注意事项）' : 'Runnable with notes';
        preNote.textContent = isBrave
          ? (zh ? 'Brave 用户请在 wasmdroid.dev 页面关闭 Shields 后再启动。' : 'Brave users: disable Shields for wasmdroid.dev before starting.')
          : (zh ? '硬件/空间偏紧凑，建议选择 1080p + 4 CPUs 档位并关闭多余高内存标签页。' : 'Tighter resources detected: 1080p + 4 CPUs preset is recommended.');
      } else {
        preVerdict.className = 'tb-badge ok';
        preVerdict.textContent = zh ? '完全满足运行条件' : 'Ready to run wasmdroid';
        preNote.textContent = zh
          ? '首次启动将下载约 400 MB（按版本最高约 750–850 MB，流式缓存至本地 OPFS），二次打开秒级启动。'
          : 'First boot downloads ~400 MB (up to ~750–850 MB streamed) into browser OPFS; subsequent launches resume in ~2.6s.';
      }
    }
    recheckBtn.onclick = runPreflight;
    runPreflight();

    // ---------- 3. Local APK / APKS / XAPK / APKM Inspector ----------
    const apkCard = el('div', 'tb-card');
    const apkTitle = el('div', 'tb-head-title', zh ? 'APK / XAPK / APKS / APKM 安装包 arm64 架构本地预检' : 'Local APK / XAPK / APKS / APKM arm64 Inspector');
    const apkSub = el('div', 'tb-lbl', zh
      ? '仅通过 File.slice() 读取 ZIP 末尾索引，大文件也不会吃光内存、绝不上传；用于提前检查应用是否包含 arm64-v8a 原生库。'
      : 'Reads only the ZIP Central Directory via File.slice() locally in-browser (zero upload, low RAM) to verify arm64-v8a support before sideloading.');
    apkSub.style.whiteSpace = 'normal';

    const drop = el('div', 'tb-drop', zh ? '拖拽 .apk / .apks / .xapk / .apkm 到此处，或点击选择文件' : 'Drop .apk / .apks / .xapk / .apkm here, or click to pick');
    const fInp = el('input');
    fInp.type = 'file';
    fInp.accept = '.apk,.apks,.xapk,.apkm,.zip';
    fInp.hidden = true;
    const apkOut = el('div', 'tb-col');
    apkOut.hidden = true;

    async function handleFile(file) {
      if (!file) return;
      apkOut.hidden = false;
      apkOut.replaceChildren(el('div', 'tb-lbl', zh ? `正在解析 ${file.name} (${formatBytes(file.size)}) …` : `Inspecting ${file.name} (${formatBytes(file.size)}) …`));
      try {
        const parsed = await readZipEntries(file);
        if (!alive) return;
        const info = analyzePackage(file.name, file.size, parsed);
        let verdictCls = 'warn';
        let verdictTxt = zh ? '架构未明确（请实际安装验证）' : 'Architecture unclear';
        if (info.compat === 'compatible') {
          verdictCls = 'ok';
          verdictTxt = zh ? '✓ 包含 arm64-v8a，兼容 wasmdroid' : '✓ Includes arm64-v8a — compatible with wasmdroid';
        } else if (info.compat === 'pure-dex') {
          verdictCls = 'ok';
          verdictTxt = zh ? '✓ 纯 DEX 应用（无原生 .so 库），通常兼容 arm64' : '✓ Pure DEX APK (no native .so libs) — usually compatible';
        } else if (info.compat === 'incompatible') {
          verdictCls = 'err';
          verdictTxt = zh ? `✕ 仅包含 [${info.abiList.join(', ')}]，缺少 arm64-v8a（无法运行）` : `✕ Only [${info.abiList.join(', ')}] found — missing arm64-v8a`;
        }

        const topRow = el('div', 'tb-row');
        topRow.append(
          el('strong', '', `${info.fileName} (${formatBytes(info.fileSize)})`),
          badge('', `${info.entryCount} entries`),
          badge(verdictCls, verdictTxt)
        );

        const lines = [
          `${zh ? '包类型' : 'Package Type'}: .${info.ext}${info.isBundle ? (zh ? '（多包 Bundle，wasmdroid 支持直接拖入安装）' : ' (split bundle, supported by wasmdroid)') : ''}`,
          `${zh ? '检测到 ABI 架构' : 'Detected ABIs'}: ${info.abiList.length ? info.abiList.join(', ') : (zh ? '无原生库（纯 Java/Kotlin DEX）' : 'None (pure DEX)')}`,
          `AndroidManifest.xml: ${info.hasManifest ? 'Yes' : (info.isBundle ? (zh ? '位于子 APK 内' : 'Inside split APKs') : 'No')} · classes*.dex: ${info.dexCount}`,
        ];
        if (info.apks.length) lines.push(`${zh ? '子 APK' : 'Split APKs'} (${info.apks.length}): ${info.apks.slice(0, 12).join(', ')}${info.apks.length > 12 ? ' …' : ''}`);
        if (info.obbs.length) lines.push(`${zh ? 'OBB 数据包' : 'OBB Data'} (${info.obbs.length}): ${info.obbs.join(', ')}`);

        apkOut.replaceChildren(topRow, el('pre', 'tb-pre', lines.join('\n')));
      } catch (e) {
        if (!alive) return;
        apkOut.replaceChildren(badge('err', `${zh ? '解析失败' : 'Inspect failed'}: ${e.message}`));
      }
    }

    drop.onclick = () => fInp.click();
    fInp.onchange = () => { if (fInp.files?.[0]) handleFile(fInp.files[0]); fInp.value = ''; };
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('drag'); };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = (e) => {
      e.preventDefault();
      drop.classList.remove('drag');
      if (e.dataTransfer?.files?.[0]) handleFile(e.dataTransfer.files[0]);
    };
    apkCard.append(apkTitle, apkSub, drop, fInp, apkOut);

    // ---------- 4. Advanced Modes Card (Private Relay & Local Self-Host) ----------
    const advGrid = el('div', 'tb-grid2');

    const relayCard = el('div', 'tb-card');
    let relayOs = /win/i.test(navigator.userAgent || navigator.platform || '') ? 'win' : 'unix';
    const relayHead = el('div', 'tb-row');
    relayHead.append(el('div', 'tb-head-title', zh ? '私有网络中继 (不限速 + UDP)' : 'Private Wisp Relay (Uncapped + UDP)'), el('span', 'sp'));
    const unixBtn = el('button', 'tb-tab', 'macOS / Linux');
    const winBtn = el('button', 'tb-tab', 'Windows');
    unixBtn.type = winBtn.type = 'button';
    relayHead.append(unixBtn, winBtn);
    const relayPre = el('pre', 'tb-pre', '');
    const relayCp = el('button', 'tb-btn sec sm', zh ? '复制中继命令' : 'Copy Relay Command');
    relayCp.type = 'button';
    const relayNote = el('div', 'tb-lbl', zh
      ? '官方中继限速 ~3 MB/s 且仅 TCP；本机运行会在 127.0.0.1:6001 启动 Wisp 中继，之后在 wasmdroid Settings → Internet 中选择 Use my relay。'
      : 'Hosted relay is capped at ~3 MB/s TCP-only. Running this starts a Wisp relay on 127.0.0.1:6001; pick Settings → Internet → Use my relay in wasmdroid.');
    relayNote.style.whiteSpace = 'normal';
    const syncRelayOs = () => {
      unixBtn.className = 'tb-tab' + (relayOs === 'unix' ? ' on' : '');
      winBtn.className = 'tb-tab' + (relayOs === 'win' ? ' on' : '');
      relayPre.textContent = relayOs === 'win'
        ? 'irm https://wasmdroid.dev/relay.ps1 | iex'
        : 'curl -fsSL https://wasmdroid.dev/relay.sh | sh';
    };
    unixBtn.onclick = () => { relayOs = 'unix'; syncRelayOs(); };
    winBtn.onclick = () => { relayOs = 'win'; syncRelayOs(); };
    relayCp.onclick = () => copyText(relayPre.textContent);
    syncRelayOs();
    relayCard.append(relayHead, relayPre, relayCp, relayNote);

    const localHostCard = el('div', 'tb-card');
    const localCmd = 'git clone https://github.com/Aditya1404Sal/wasmdroid && cd wasmdroid && node local/run.mjs';
    const lhHead = el('div', 'tb-row');
    lhHead.append(el('div', 'tb-head-title', zh ? '本地自托管运行 (Node.js ≥ 22)' : 'Local Self-Host (Node.js ≥ 22)'), el('span', 'sp'));
    const lhPre = el('pre', 'tb-pre', localCmd);
    const lhCp = el('button', 'tb-btn sec sm', zh ? '复制自托管命令' : 'Copy Local Command');
    lhCp.type = 'button';
    lhCp.onclick = () => copyText(localCmd);
    const lhNote = el('div', 'tb-lbl', zh
      ? '启动后监听 http://127.0.0.1:8497（仅限 Android 17，首次下载约 1.3–1.4 GB 到 local-data/，免人机验证且自带不限速本地 Wisp 中继；加 --all 可预下全档位）。'
      : 'Serves http://127.0.0.1:8497 (Android 17, ~1.4 GB first-run download to local-data/, zero captcha, uncapped local Wisp relay; pass --all to pre-download every phone preset).');
    lhNote.style.whiteSpace = 'normal';
    localHostCard.append(lhHead, lhPre, lhCp, lhNote);

    advGrid.append(relayCard, localHostCard);

    // ---------- 5. Capabilities & Attribution Card ----------
    const infoCard = el('div', 'tb-card');
    infoCard.append(el('div', 'tb-head-title', zh ? '核心能力与开源致谢' : 'Features & Open-Source Attribution'));
    const featTxt = el('div', 'tb-lbl', zh
      ? '• 支持 Android 15 / 16 / 17（LineageOS 22.2–24）、4 或 8 CPU、1080p / 1440p\n• 内置 Aurora Store 与 microG，可拖拽安装 .apk / .apks / .xapk / .apkm\n• Add files / Get files 与设备传输文件，内置 root 终端、OPFS 持久化保存、导出单文件或 WebRTC P2P 分享'
      : '• Android 15 / 16 / 17 (LineageOS 22.2–24), 4 or 8 CPUs, 1080p / 1440p\n• Includes Aurora Store & microG; drag-and-drop .apk / .apks / .xapk / .apkm\n• Add/Get files, root terminal, OPFS save/export & WebRTC P2P phone sharing');
    featTxt.style.whiteSpace = 'pre-line';
    featTxt.style.lineHeight = '1.6';

    const refLinks = el('div', 'tb-row');
    refLinks.append(
      linkBtn(WASMDROID_URL, 'tb-btn sec sm', 'wasmdroid.dev'),
      linkBtn('https://github.com/Aditya1404Sal/wasmdroid', 'tb-btn sec sm', 'GitHub · Aditya1404Sal/wasmdroid (MIT)'),
      linkBtn('https://github.com/pithings/unkernel', 'tb-btn sec sm', 'unkernel · pithings/unkernel'),
      linkBtn('https://www.appmiao.com/article/15356', 'tb-btn sec sm', zh ? 'APP喵介绍' : 'AppMiao Article')
    );
    const legalNote = el('div', 'tb-lbl', zh
      ? 'wasmdroid 为独立开源项目（MIT License），与 Google LLC、LineageOS 或 microG 无隶属或赞助关系。'
      : 'wasmdroid is an independent open-source project (MIT License), not affiliated with Google LLC, LineageOS, or microG.');
    legalNote.style.whiteSpace = 'normal';
    legalNote.style.color = 'var(--faint)';

    infoCard.append(featTxt, refLinks, legalNote);

    root.append(launchCard, preCard, apkCard, advGrid, infoCard);
  };
})();
