/* WebIDE Developer Toolbox — Multi-Tab Pane Manager & Sidebar Shell */
(function () {
  'use strict';

  const TB = window.WebIDEToolbox;
  const host = window.webideHost;
  const loadedModules = new Map();
  const paneStates = new Map(); // toolId -> { tool, pane, head, body, seq, unmount }
  let sidebarFilter = '';
  let sidebarBuilt = false;

  const MODULE_PATHS = {
    dev: '/tools/dev.js',
    extra: '/tools/extra.js',
    media: '/tools/media.js',
    sys: '/tools/sys.js',
    office: '/tools/office.js',
    creative: '/tools/creative.js',
    business: '/tools/business.js',
    games: '/tools/games.js',
  };
  const TOOL_MODULE_PATHS = {
    android: '/tools/android.js',
    miniprogram: '/tools/miniprogram.js',
    telegram: '/tools/telegram.js',
    douyin: '/tools/douyin.js',
    remote: '/tools/remote.js',
    ssh: '/tools/ssh.js',
    wordview: '/tools/docs.js',
    excelview: '/tools/docs.js',
    pptview: '/tools/docs.js',
    pdfview: '/tools/docs.js',
    tasks: '/tools/productivity.js',
    projects: '/tools/productivity.js',
    wiki: '/tools/productivity.js',
    timetracking: '/tools/productivity.js',
  };
  const FULL_HEIGHT_TOOLS = new Set([
    'android', 'miniprogram', 'telegram', 'douyin', 'remote', 'ssh',
    'wordview', 'excelview', 'pptview', 'pdfview',
    'spreadsheet', 'documents', 'presentation', 'whiteboard', 'records',
    'photostudio', 'vectorstudio', 'audiostudio', 'musicstudio', 'cad', 'circuits', 'studio3d',
    'projects', 'wiki',
  ]);
  const isFullHeight = (tool) => FULL_HEIGHT_TOOLS.has(tool.id);
  const DEVICE_CATALOG_TOOLS = new Set(['douyin', 'miniprogram', 'telegram', 'android']);

  function isZh() {
    return (host?.getLang?.() || 'en') === 'zh';
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(String(text ?? ''));
      host?.toast?.(label || (isZh() ? '已复制到剪贴板' : 'Copied to clipboard'));
    } catch {
      const ta = el('textarea');
      ta.value = String(text ?? '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); host?.toast?.(label || (isZh() ? '已复制' : 'Copied')); }
      catch { host?.toast?.(isZh() ? '复制失败' : 'Copy failed', 'warn'); }
      ta.remove();
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1048576).toFixed(2) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }

  function renderCompanionGate(container, { toolNameZh, toolNameEn, toolId } = {}) {
    const zh = isZh();
    const comp = host?.getComp?.();
    if (comp && comp.sysTools) return true;

    const tid = toolId || host?.getActiveToolId?.() || 'sysmon';
    const origin = location.origin;
    const RELEASE_BASE = 'https://github.com/joinnymike-gif/webCoder/releases/latest/download';
    let osMode = /win/i.test(navigator.userAgent || navigator.platform || '') ? 'win' : 'unix';

    const wrap = el('div', 'ssh-onboard');

    if (!window.isSecureContext) {
      const pnaCard = el('div', 'tb-card');
      pnaCard.style.borderColor = 'var(--warn, #e5a93c)';
      const pnaMsg = el('div', 'tb-lbl', zh
        ? '现代 Chrome / Edge 在非 HTTPS 页面（例如直接用 http://<VPS-IP> 打开）向本机 http://127.0.0.1:47399 发起请求时，会因 Private Network Access 策略直接拦截并报错 "Failed to fetch"。请为 WebIDE 配置 HTTPS 域名，或通过 localhost 访问后再配对。'
        : 'Modern Chrome/Edge blocks requests from non-HTTPS origins to 127.0.0.1 (Private Network Access → "Failed to fetch"). Serve WebIDE over HTTPS or open it via localhost.');
      pnaMsg.style.whiteSpace = 'normal';
      pnaMsg.style.lineHeight = '1.5';
      pnaCard.append(el('div', 'tb-head-title', zh ? '⚠ 当前网页不是 HTTPS 安全上下文' : '⚠ Non-HTTPS Origin Detected'), pnaMsg);
      wrap.append(pnaCard);
    }

    const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent || '');
    if (isSafari && location.protocol === 'https:') {
      const safCard = el('div', 'tb-card');
      safCard.style.borderColor = 'var(--warn, #e5a93c)';
      const safMsg = el('div', 'tb-lbl', zh
        ? 'macOS Safari 会将 HTTPS 网页访问本机 http://127.0.0.1 / http://localhost 视作混合内容拦截（报错 "Load failed"）。推荐：① 改用 Chrome / Edge / Firefox 打开本页面；② 在本机终端执行 npx webcoder 后访问 http://127.0.0.1:47321/；③ 或为 Companion 配置本地受信任证书（--tls-cert / --tls-key）。'
        : 'macOS Safari blocks HTTPS pages from fetching local http://127.0.0.1 / http://localhost ("Load failed" Mixed Content). Use Chrome/Edge/Firefox, run `npx webcoder` locally at http://127.0.0.1:47321/, or pass --tls-cert / --tls-key to Companion.');
      safMsg.style.whiteSpace = 'normal';
      safMsg.style.lineHeight = '1.5';
      safCard.append(el('div', 'tb-head-title', zh ? '⚠ Safari 下连接本机 http://127.0.0.1 受限' : '⚠ Safari Mixed-Content Limit on HTTPS'), safMsg);
      wrap.append(safCard);
    }

    // Auto-probe localhost:47399 so if user already launched the companion/binary, pairing is 1-click
    let detectedBase = 'http://127.0.0.1:47399';
    const probeCard = el('div', 'tb-card');
    probeCard.hidden = true;
    const probeTitle = el('div', 'tb-head-title', zh ? '● 检测到本机系统运维桥接已运行' : '● Local System Companion Detected');
    const probeNote = el('div', 'tb-lbl', '');
    probeNote.hidden = true;
    probeNote.style.whiteSpace = 'normal';
    const probeTok = el('input', 'tb-inp tb-mono');
    probeTok.placeholder = zh ? '粘贴终端显示的 Pairing token…' : 'Paste Pairing token from terminal…';
    probeTok.style.flex = '1';
    const probeBtn = el('button', 'tb-btn sm', zh ? '立即配对' : 'Pair Now');
    probeBtn.type = 'button';
    const probeRow = el('div', 'tb-row');
    probeRow.append(probeTok, probeBtn);
    probeCard.append(probeTitle, probeNote, probeRow);

    const connectWithReload = async (baseUrl, tok) => {
      const res = await host?.compConnectWith?.(baseUrl, tok);
      if (res?.ok) open(tid, { reload: true });
    };
    const pairDetected = () => connectWithReload(detectedBase, probeTok.value);
    probeBtn.onclick = pairDetected;
    probeTok.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pairDetected(); } };

    async function probeLocal() {
      for (const cand of ['http://127.0.0.1:47399', 'http://localhost:47399']) {
        try {
          const h = await (await fetch(cand + '/health')).json();
          if (h?.ok && h.sysTools) {
            detectedBase = cand;
            probeCard.hidden = false;
            probeCard.style.borderColor = '#34d39955';
            probeTitle.textContent = zh
              ? `● 检测到本机系统运维桥接 (${h.native ? 'Native' : 'Node'} · ${cand.replace(/^https?:\/\//, '')})`
              : `● Local System Companion Ready (${h.native ? 'Native' : 'Node'} · ${cand.replace(/^https?:\/\//, '')})`;
            probeNote.hidden = true;
            probeRow.hidden = false;
            return;
          } else if (h?.ok && !h.sysTools) {
            detectedBase = cand;
            probeCard.hidden = false;
            probeCard.style.borderColor = 'var(--warn, #e5a93c)';
            probeTitle.textContent = zh
              ? `⚠ 检测到 ${cand.replace(/^https?:\/\//, '')} 仅开启了 SSH 模式 (${h.native ? 'Native' : 'Node'})`
              : `⚠ Companion on ${cand.replace(/^https?:\/\//, '')} is running in SSH-only mode`;
            probeNote.hidden = false;
            probeNote.textContent = zh
              ? '当前进程未开启 --enable-sys-tools。请直接运行下方命令（会自动替换旧进程并开启系统工具）。'
              : 'Current instance lacks --enable-sys-tools. Run the smart launch command below (auto-replaces the old instance).';
            probeRow.hidden = true;
            return;
          }
        } catch {}
      }
    }

    const smartCmdFor = (mode) => (mode === 'win'
      ? `irm ${origin}/companion/install-sys/${tid}.ps1 | iex`
      : `curl -fsSL ${origin}/companion/install-sys/${tid}.sh | sh`);
    const nativeCmdFor = (mode) => (mode === 'win'
      ? `.\\webide-ssh-bridge-windows-amd64.exe --enable-sys-tools --tool ${tid} --webide ${origin} --open`
      : `chmod +x webide-ssh-bridge-* && ./webide-ssh-bridge-* --enable-sys-tools --tool ${tid} --webide ${origin} --open`);
    const nodeCmd = `node webide-companion.mjs --root . --enable-sys-tools --tool ${tid} --webide ${origin} --open`;
    const manCmdText = (mode) => `# ${zh ? '免 Node 原生程序启动' : 'Native binary (no Node)'}:\n${nativeCmdFor(mode)}\n\n# ${zh ? '或 Node.js ≥ 18 启动' : 'Or with Node.js >= 18'}:\n${nodeCmd}`;

    const startCard = el('div', 'tb-card');
    const tLabel = zh ? (toolNameZh || '系统运维工具') : (toolNameEn || 'System Tool');
    const desc = el('div', 'tb-lbl', zh
      ? '为保障浏览器沙箱安全，WebIDE 服务端永不执行本机命令。此命令会自动检测本机环境：有 Node.js ≥ 18 仅下载 ~28 KB 脚本，无 Node 则自动下载轻量原生程序并开启 --enable-sys-tools，随后自动回跳配对；所有操作仅在本机回环运行。'
      : 'WebIDE server stays stateless and executes nothing. This command auto-detects Node.js >= 18 (downloads only ~28 KB companion.mjs if present, else a standalone native binary with --enable-sys-tools) and auto-pairs locally.');
    desc.style.whiteSpace = 'normal';
    desc.style.lineHeight = '1.5';
    const cmdPre = el('pre', 'tb-pre', smartCmdFor(osMode));
    const manPre = el('pre', 'tb-pre', manCmdText(osMode));
    const actRow = el('div', 'tb-row');
    const cpCmd = el('button', 'tb-btn sm', zh ? '复制智能启动命令' : 'Copy Smart Launch Command');
    cpCmd.type = 'button';
    cpCmd.onclick = () => copyText(smartCmdFor(osMode));
    const reProbe = el('button', 'tb-btn sec sm', zh ? '↻ 重新探测本机' : '↻ Re-detect');
    reProbe.type = 'button';
    reProbe.onclick = probeLocal;
    const osBtn = el('button', 'tb-btn sec sm', osMode === 'win'
      ? (zh ? '切换 macOS / Linux' : 'Switch to macOS / Linux')
      : (zh ? '切换 Windows 命令' : 'Switch to Windows'));
    osBtn.type = 'button';
    osBtn.onclick = () => {
      osMode = osMode === 'win' ? 'unix' : 'win';
      cmdPre.textContent = smartCmdFor(osMode);
      manPre.textContent = manCmdText(osMode);
      osBtn.textContent = osMode === 'win'
        ? (zh ? '切换 macOS / Linux' : 'Switch to macOS / Linux')
        : (zh ? '切换 Windows 命令' : 'Switch to Windows');
    };
    actRow.append(cpCmd, reProbe, osBtn);
    startCard.append(
      el('div', 'tb-head-title', zh
        ? `一步启用「${tLabel}」（自动探测 Node / 免 Node 原生兜底）`
        : `One-Step ${tLabel} Setup (Auto-Detect Node / Node-Free Fallback)`),
      desc, cmdPre, actRow
    );

    // Manual download links + manual launch commands
    const dlCard = el('div', 'tb-card');
    const dlRow = el('div', 'tb-row');
    const dlMjs = el('a', 'tb-btn sec sm', zh ? '下载 companion.mjs (~28 KB, 需 Node)' : 'Download companion.mjs (~28 KB)');
    dlMjs.href = '/companion/companion.mjs?dl=1';
    dlMjs.download = 'webide-companion.mjs';
    dlMjs.style.textDecoration = 'none';
    dlRow.append(dlMjs);
    for (const [lbl, fname] of [
      ['macOS (Apple Silicon)', 'webide-ssh-bridge-darwin-arm64'],
      ['macOS (Intel)', 'webide-ssh-bridge-darwin-amd64'],
      ['Linux x64', 'webide-ssh-bridge-linux-amd64'],
      ['Linux ARM64', 'webide-ssh-bridge-linux-arm64'],
      ['Windows x64 (.exe)', 'webide-ssh-bridge-windows-amd64.exe'],
    ]) {
      const a = el('a', 'tb-btn sec sm', lbl);
      a.href = `${RELEASE_BASE}/${fname}`;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.textDecoration = 'none';
      dlRow.append(a);
    }
    const manRow = el('div', 'tb-row');
    const cpNative = el('button', 'tb-btn sec sm', zh ? '复制原生启动命令' : 'Copy Native Command');
    cpNative.type = 'button';
    cpNative.onclick = () => copyText(nativeCmdFor(osMode));
    const cpNode = el('button', 'tb-btn sec sm', zh ? '复制 Node 启动命令' : 'Copy Node Command');
    cpNode.type = 'button';
    cpNode.onclick = () => copyText(nodeCmd);
    manRow.append(cpNative, cpNode);
    dlCard.append(el('div', 'tb-lbl', zh ? '手动下载方案（适合离线、免 Node 或自定义参数）' : 'Manual Downloads (Offline / Node-Free / Custom)'), dlRow, manPre, manRow);

    // Manual pair form
    const pairCard = el('div', 'tb-card');
    const pRow = el('div', 'tb-row');
    const urlInp = el('input', 'tb-inp tb-mono'); urlInp.value = 'http://127.0.0.1:47399'; urlInp.style.width = '200px';
    const tokInp = el('input', 'tb-inp tb-mono'); tokInp.placeholder = 'Pairing token'; tokInp.style.flex = '1';
    const connBtn = el('button', 'tb-btn sm', zh ? '连接' : 'Connect');
    connBtn.type = 'button';
    const pairManual = () => connectWithReload(urlInp.value, tokInp.value);
    connBtn.onclick = pairManual;
    tokInp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pairManual(); } };
    const dlgBtn = el('button', 'tb-btn sec sm', zh ? '弹窗配对…' : 'Connect Dialog…');
    dlgBtn.type = 'button';
    dlgBtn.onclick = async () => {
      await host?.compConnect?.();
      open(tid, { reload: true });
    };
    pRow.append(urlInp, tokInp, connBtn, dlgBtn);
    pairCard.append(el('div', 'tb-lbl', zh ? '手动配对连接' : 'Manual Pair'), pRow);

    wrap.append(probeCard, startCard, dlCard, pairCard);
    container.replaceChildren(wrap);
    probeLocal();
    return false;
  }

  async function loadCategoryModule(cat, toolId) {
    window.WebIDEToolModules = window.WebIDEToolModules || {};
    const baseSrc = TOOL_MODULE_PATHS[toolId] || MODULE_PATHS[cat];
    if (!baseSrc) return Promise.reject(new Error('Unknown tool module: ' + cat));
    const tv = document.querySelector('meta[name="webide-tools-v"]')?.content || '';
    const loadOne = (url) => {
      if (loadedModules.has(url)) return loadedModules.get(url);
      const p = (host?.loadJs ? host.loadJs(url) : new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = url; s.onload = res; s.onerror = () => rej(new Error('Failed to load ' + url));
        document.head.appendChild(s);
      }));
      loadedModules.set(url, p);
      return p;
    };
    if (DEVICE_CATALOG_TOOLS.has(toolId)) {
      const catUrl = (tv && tv !== '%TOOLS_V%') ? `/tools/devices.js?v=${encodeURIComponent(tv)}` : '/tools/devices.js';
      await loadOne(catUrl);
    }
    const src = (tv && tv !== '%TOOLS_V%') ? `${baseSrc}?v=${encodeURIComponent(tv)}` : baseSrc;
    return loadOne(src);
  }

  function ensureSidebarDom() {
    const wrap = document.getElementById('tb-side-wrap');
    if (!wrap) return false;
    if (sidebarBuilt && document.getElementById('tb-nav')) return true;
    sidebarBuilt = true;

    const sideHead = el('div', 'tb-side-head');
    const sbox = el('div', 'tb-side-search');
    const sinp = el('input');
    sinp.id = 'tb-side-q';
    sinp.type = 'search';
    sinp.value = sidebarFilter;
    sinp.addEventListener('input', () => { sidebarFilter = sinp.value; renderSidebar(); });
    sbox.append(el('span', '', '🔍'), sinp);
    sideHead.append(sbox);

    const nav = el('nav', 'tb-nav');
    nav.id = 'tb-nav';
    wrap.replaceChildren(sideHead, nav);
    return true;
  }

  function makeNavItem(t, zh, activeId, openSet) {
    const b = el('button', 'tb-nav-item' + (t.id === activeId ? ' on' : ''));
    b.type = 'button';
    b.dataset.toolId = t.id;
    const subHost = TB.getToolHost?.(t) || '';
    b.title = (zh ? `${t.zh} — ${t.descZh}` : `${t.en} — ${t.descEn}`) + (subHost ? ` (${subHost})` : '');
    b.append(el('span', 'tb-nav-ic', t.icon), el('span', 'tb-nav-lbl', zh ? t.zh : t.en));
    if (openSet.has(t.id)) b.append(el('span', 'tb-nav-dot'));
    if (t.tier === 'B') b.append(el('span', 'tb-nav-tag', zh ? '本机' : 'Sys'));
    b.addEventListener('click', () => open(t.id));
    return b;
  }

  function renderSidebar() {
    if (!ensureSidebarDom()) return;
    const zh = isZh();
    const titleEl = document.getElementById('tb-side-title');
    const sinp = document.getElementById('tb-side-q');
    const nav = document.getElementById('tb-nav');
    if (!nav) return;

    if (titleEl) titleEl.textContent = zh ? `开发者工具箱 (${TB.TOOLS.length})` : `Developer Toolbox (${TB.TOOLS.length})`;
    if (sinp) sinp.placeholder = zh ? '筛选工具…' : 'Filter tools…';

    const activeId = host?.getActiveToolId?.() || null;
    const openSet = new Set(host?.getOpenToolIds?.() || []);
    const q = sidebarFilter.trim().toLowerCase();
    const nodes = [];

    if (!q) {
      nodes.push(el('div', 'tb-nav-sec', zh ? '常用 Top 5' : 'Top 5 Used'));
      for (const t of TB.getTopTools(5)) nodes.push(makeNavItem(t, zh, activeId, openSet));
    }

    for (const cat of TB.CATEGORIES.slice(1)) {
      const list = TB.TOOLS.filter(t => t.cat === cat.id && (!q || `${t.id} ${t.zh} ${t.en} ${t.kw}`.toLowerCase().includes(q)));
      if (!list.length) continue;
      nodes.push(el('div', 'tb-nav-sec', `${zh ? cat.zh : cat.en} (${list.length})`));
      for (const t of list) nodes.push(makeNavItem(t, zh, activeId, openSet));
    }
    nav.replaceChildren(...nodes);
  }

  function compSigFor(toolId) {
    const comp = host?.getComp?.();
    if (!comp) return '';
    const ready = toolId === 'ssh' ? !!(comp.ssh || comp.sysTools) : !!comp.sysTools;
    return `${comp.base || ''}|${comp.token || ''}|${ready ? '1' : '0'}`;
  }

  function renderPaneHeader(state) {
    const { tool, head, body } = state;
    const zh = isZh();

    const headIc = el('div', 'tb-head-ic', tool.icon);
    headIc.style.setProperty('--tb-c', tool.color);

    const titleBox = el('div');
    const hTitle = el('h2', 'tb-head-title', zh ? tool.zh : tool.en);
    const hSub = el('div', 'tb-head-sub', zh ? tool.descZh : tool.descEn);
    titleBox.append(hTitle, hSub);

    const edActions = el('div', 'tb-row');
    const btns = [];
    const subHost = TB.getToolHost?.(tool) || '';
    const subUrl = TB.getToolUrl?.(tool) || '';
    if (subUrl) {
      const subLink = el('a', 'tb-btn sec sm tb-sub-link', `🌐 ${subHost}`);
      subLink.href = subUrl;
      subLink.target = '_blank';
      subLink.rel = 'noopener';
      subLink.title = zh ? `在新标签页打开独立子域名 ${subUrl}` : `Open dedicated subdomain ${subUrl}`;
      const copySubBtn = el('button', 'tb-btn sec sm', '📋');
      copySubBtn.type = 'button';
      copySubBtn.title = zh ? '复制子域名链接' : 'Copy subdomain URL';
      copySubBtn.setAttribute('aria-label', copySubBtn.title);
      copySubBtn.onclick = () => copyText(subUrl, zh ? '已复制子域名链接' : 'Subdomain URL copied');
      btns.push(subLink, copySubBtn);
    }
    if (tool.tier === 'B') {
      const comp = host?.getComp?.();
      const ready = tool.id === 'ssh' ? !!(comp && (comp.ssh || comp.sysTools)) : !!(comp && comp.sysTools);
      const compBtn = el('button', 'tb-btn sec sm', ready
        ? (zh ? '● Companion 已连接' : '● Companion Ready')
        : (zh ? '○ 连接 Companion' : '○ Connect Companion'));
      compBtn.type = 'button';
      if (ready) {
        compBtn.style.borderColor = '#34d39955';
        compBtn.style.color = '#6ee7b7';
      }
      compBtn.onclick = async () => {
        const before = compSigFor(tool.id);
        const res = await host?.compConnect?.();
        if (!res?.ok) return;
        if (tool.id !== 'ssh' || compSigFor(tool.id) !== before) {
          open(tool.id, { reload: true });
        } else {
          renderPaneHeader(state);
        }
      };
      btns.push(compBtn);
    }
    if (tool.textIO && host?.hasEditor?.()) {
      const pullBtn = el('button', 'tb-btn sec sm', zh ? '↙ 从编辑器读取' : '↙ From Editor');
      pullBtn.type = 'button';
      pullBtn.onclick = () => {
        const txt = host.getEditorText();
        const ta = body?.querySelector('textarea[data-io="in"]') || body?.querySelector('textarea');
        if (!ta) return;
        ta.value = txt;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        host.toast?.(zh ? '已导入编辑器内容' : 'Loaded from editor');
      };
      const pushBtn = el('button', 'tb-btn sec sm', zh ? '↗ 写入编辑器' : '↗ To Editor');
      pushBtn.type = 'button';
      pushBtn.onclick = () => {
        const outEl = body?.querySelector('[data-io="out"]');
        const txt = outEl ? ('value' in outEl ? outEl.value : outEl.textContent) : '';
        if (!txt) return host.toast?.(zh ? '当前无输出内容' : 'No output to send', 'warn');
        if (host.sendToEditor(txt)) host.toast?.(zh ? '已写入当前编辑器' : 'Sent to editor');
      };
      btns.push(pullBtn, pushBtn);
    }
    edActions.replaceChildren(...btns);

    head.replaceChildren(headIc, titleBox, el('span', 'sp'), edActions);
  }

  async function mountToolInPane(state) {
    const { tool, body } = state;
    const seq = ++state.seq;
    const zh = isZh();
    state.compSig = compSigFor(tool.id);

    if (typeof state.unmount === 'function') {
      try { state.unmount(); } catch {}
    }
    state.unmount = null;

    host?.setToolTabUnmount?.(tool.id, () => {
      const s = paneStates.get(tool.id);
      if (!s) return;
      s.seq++;
      if (typeof s.unmount === 'function') {
        try { s.unmount(); } catch {}
      }
      s.unmount = null;
      paneStates.delete(tool.id);
      setTimeout(renderSidebar, 0);
    });

    body.className = isFullHeight(tool) ? 'tb-body tb-body-full' : 'tb-body';
    body.replaceChildren(el('div', 'tb-card', zh ? '正在加载工具模块…' : 'Loading tool module…'));

    try {
      await loadCategoryModule(tool.cat, tool.id);
      if (seq !== state.seq || !paneStates.has(tool.id)) return;
      const registry = window.WebIDEToolModules || {};
      const mount = registry[tool.id];
      if (typeof mount !== 'function') {
        body.replaceChildren(el('div', 'tb-card', `Tool handler "${tool.id}" not registered.`));
        return;
      }
      body.replaceChildren();
      const ctx = {
        id: tool.id,
        tool,
        isZh,
        host,
        el,
        copyText,
        downloadBlob,
        formatBytes,
        renderCompanionGate: (c, o) => renderCompanionGate(c, { toolId: tool.id, ...o }),
        openTool: (targetId, opts) => open(targetId, opts),
        reload: () => open(tool.id, { reload: true }),
        onUnmount: (fn) => { if (seq === state.seq && paneStates.has(tool.id)) state.unmount = fn; },
      };
      const ret = await mount(body, ctx);
      if (typeof ret === 'function' && seq === state.seq && paneStates.has(tool.id)) state.unmount = ret;
    } catch (e) {
      if (seq === state.seq && paneStates.has(tool.id)) {
        body.replaceChildren(el('div', 'tb-card', `Error: ${e.message}`));
      }
    }
  }

  async function open(id, { reload = false } = {}) {
    if (!id) {
      host?.openToolsSidebar?.();
      renderSidebar();
      return;
    }
    const tool = TB.TOOL_MAP.get(id) || TB.getTopTools(1)[0];
    const res = await host?.openToolTab?.(tool, { reload });
    if (!res?.pane) return;

    let state = paneStates.get(tool.id);
    let needMount = false;
    if (!state || state.pane !== res.pane) {
      const head = el('div', 'tb-head');
      const body = el('div', isFullHeight(tool) ? 'tb-body tb-body-full' : 'tb-body');
      res.pane.replaceChildren(head, body);
      state = { tool, pane: res.pane, head, body, seq: 0, unmount: null, compSig: compSigFor(tool.id) };
      paneStates.set(tool.id, state);
      needMount = true;
    } else {
      state.tool = tool;
    }

    renderPaneHeader(state);
    renderSidebar();
    if (res.created || reload || needMount) {
      await mountToolInPane(state);
    }
  }

  window.addEventListener('webide:tool-active', (e) => {
    renderSidebar();
    const tid = e?.detail?.toolId;
    if (tid && paneStates.has(tid)) renderPaneHeader(paneStates.get(tid));
  });

  window.addEventListener('webide:lang', () => {
    renderSidebar();
    host?.refreshTabs?.();
    for (const state of paneStates.values()) {
      renderPaneHeader(state);
      if (state.tool.id !== 'ssh') mountToolInPane(state);
    }
  });

  window.addEventListener('webide:comp', () => {
    renderSidebar();
    for (const state of paneStates.values()) {
      if (state.tool.tier === 'B') {
        renderPaneHeader(state);
        const nextSig = compSigFor(state.tool.id);
        if (state.tool.id === 'ssh' && nextSig === state.compSig) continue;
        mountToolInPane(state);
      }
    }
  });

  window.WebIDEToolkit = {
    el,
    copyText,
    downloadBlob,
    formatBytes,
    isZh,
    renderCompanionGate,
  };
  window.WebIDEToolboxShell = {
    open,
    renderSidebar,
    close: (id) => (id ? host?.closeToolTab?.(id) : undefined),
  };
})();
