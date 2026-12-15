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
  };
  const TOOL_MODULE_PATHS = {
    ssh: '/tools/ssh.js',
    wordview: '/tools/docs.js',
    excelview: '/tools/docs.js',
    pptview: '/tools/docs.js',
    pdfview: '/tools/docs.js',
  };
  const FULL_HEIGHT_TOOLS = new Set(['ssh', 'wordview', 'excelview', 'pptview', 'pdfview']);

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

    const card = el('div', 'tb-card');
    const title = el('div', 'tb-head-title', zh
      ? `${toolNameZh || '该工具'}需要本机 Companion (--enable-sys-tools)`
      : `${toolNameEn || 'This tool'} requires local Companion (--enable-sys-tools)`);
    const desc = el('p', '', zh
      ? '为保障浏览器沙箱安全，WebIDE 服务端永不执行本机命令。请在本地终端手动启动 Companion 并开启系统工具开关，然后点击连接：'
      : 'WebIDE server stays stateless and executes nothing. Run the local Companion manually on your machine with --enable-sys-tools, then connect:');
    desc.style.margin = '0';
    desc.style.color = 'var(--dim)';
    desc.style.fontSize = '12.5px';

    const cmd = 'node companion/companion.mjs --root . --enable-sys-tools';
    const pre = el('pre', 'tb-pre', cmd);
    const row = el('div', 'tb-row');
    const copyBtn = el('button', 'tb-btn sec', zh ? '复制启动命令' : 'Copy Command');
    copyBtn.type = 'button';
    copyBtn.onclick = () => copyText(cmd);

    const connBtn = el('button', 'tb-btn', comp && !comp.sysTools
      ? (zh ? '已连接但未开启 --enable-sys-tools，重新连接…' : 'Reconnect with --enable-sys-tools…')
      : (zh ? '连接 Companion…' : 'Connect Companion…'));
    connBtn.type = 'button';
    connBtn.onclick = async () => {
      await host?.compConnect?.();
      const targetId = toolId || host?.getActiveToolId?.();
      if (targetId) open(targetId, { reload: true });
    };
    row.append(copyBtn, connBtn);
    card.append(title, desc, pre, row);
    container.replaceChildren(card);
    return false;
  }

  function loadCategoryModule(cat, toolId) {
    window.WebIDEToolModules = window.WebIDEToolModules || {};
    const baseSrc = TOOL_MODULE_PATHS[toolId] || MODULE_PATHS[cat];
    if (!baseSrc) return Promise.reject(new Error('Unknown tool module: ' + cat));
    const tv = document.querySelector('meta[name="webide-tools-v"]')?.content || '';
    const src = (tv && tv !== '%TOOLS_V%') ? `${baseSrc}?v=${encodeURIComponent(tv)}` : baseSrc;
    if (loadedModules.has(src)) return loadedModules.get(src);
    const p = (host?.loadJs ? host.loadJs(src) : new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    }));
    loadedModules.set(src, p);
    return p;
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

    body.className = FULL_HEIGHT_TOOLS.has(tool.id) ? 'tb-body tb-body-full' : 'tb-body';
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
      const body = el('div', FULL_HEIGHT_TOOLS.has(tool.id) ? 'tb-body tb-body-full' : 'tb-body');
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
