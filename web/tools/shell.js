/* WebIDE Developer Toolbox — Modal Dialog Shell & Shared Toolkit */
(function () {
  'use strict';

  const TB = window.WebIDEToolbox;
  const host = window.webideHost;
  const loadedModules = new Map();
  let currentToolId = null;
  let currentUnmount = null;
  let renderSeq = 0;
  let sidebarFilter = '';
  let built = false;

  const MODULE_PATHS = {
    dev: '/tools/dev.js',
    extra: '/tools/extra.js',
    media: '/tools/media.js',
    sys: '/tools/sys.js',
  };
  const TOOL_MODULE_PATHS = {
    ssh: '/tools/ssh.js',
  };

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

  function renderCompanionGate(container, { toolNameZh, toolNameEn } = {}) {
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
      if (currentToolId) renderActiveTool(currentToolId);
    };
    row.append(copyBtn, connBtn);
    card.append(title, desc, pre, row);
    container.replaceChildren(card);
    return false;
  }

  function loadCategoryModule(cat, toolId) {
    window.WebIDEToolModules = window.WebIDEToolModules || {};
    const src = TOOL_MODULE_PATHS[toolId] || MODULE_PATHS[cat];
    if (!src) return Promise.reject(new Error('Unknown tool module: ' + cat));
    if (loadedModules.has(src)) return loadedModules.get(src);
    const p = (host?.loadJs ? host.loadJs(src) : new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    }));
    loadedModules.set(src, p);
    return p;
  }

  function buildDialog() {
    if (built) return;
    built = true;
    const dlg = document.getElementById('tbdlg');
    if (!dlg) return;

    // Modern Web Guidance light-dismiss fallback for browsers without closedby="any" (e.g. Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      if (host?.lightDismiss) {
        host.lightDismiss(dlg, () => closeDialog());
      } else {
        dlg.addEventListener('click', (e) => {
          if (e.target !== dlg) return;
          const r = dlg.getBoundingClientRect();
          if (e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right) return;
          closeDialog();
        });
      }
    }
    dlg.addEventListener('close', () => cleanupActive());

    const wrap = el('div', 'tb-wrap');

    // Left sidebar
    const side = el('aside', 'tb-side');
    const sideHead = el('div', 'tb-side-head');
    const brand = el('div', 'tb-side-brand');
    brand.id = 'tbdlg-brand';
    const sbox = el('div', 'tb-side-search');
    const sinp = el('input');
    sinp.id = 'tb-side-q';
    sinp.type = 'search';
    sinp.addEventListener('input', () => { sidebarFilter = sinp.value; renderSidebar(); });
    sbox.append(el('span', '', '🔍'), sinp);
    sideHead.append(brand, sbox);

    const nav = el('nav', 'tb-nav');
    nav.id = 'tb-nav';
    side.append(sideHead, nav);

    // Main pane
    const main = el('div', 'tb-main');
    const head = el('div', 'tb-head');
    const headIc = el('div', 'tb-head-ic');
    headIc.id = 'tbdlg-ic';
    const titleBox = el('div');
    const hTitle = el('h2', 'tb-head-title');
    hTitle.id = 'tbdlg-title';
    const hSub = el('div', 'tb-head-sub');
    hSub.id = 'tbdlg-sub';
    titleBox.append(hTitle, hSub);

    const mobSel = el('select', 'tb-sel tb-mob-sel');
    mobSel.id = 'tb-mob-sel';
    mobSel.addEventListener('change', () => open(mobSel.value));

    const sp = el('span', 'sp');
    const edActions = el('div', 'tb-row');
    edActions.id = 'tb-ed-acts';

    const closeBtn = el('button', 'tb-btn sec sm', '✕');
    closeBtn.type = 'button';
    closeBtn.id = 'tbdlg-close';
    closeBtn.addEventListener('click', closeDialog);

    head.append(headIc, titleBox, mobSel, sp, edActions, closeBtn);

    const body = el('div', 'tb-body');
    body.id = 'tb-body';

    main.append(head, body);
    wrap.append(side, main);
    dlg.replaceChildren(wrap);
  }

  function closeDialog() {
    cleanupActive();
    const dlg = document.getElementById('tbdlg');
    if (dlg?.open) dlg.close();
  }

  function cleanupActive() {
    if (typeof currentUnmount === 'function') {
      try { currentUnmount(); } catch {}
    }
    currentUnmount = null;
  }

  function renderSidebar() {
    const zh = isZh();
    const brand = document.getElementById('tbdlg-brand');
    const sinp = document.getElementById('tb-side-q');
    const nav = document.getElementById('tb-nav');
    const mobSel = document.getElementById('tb-mob-sel');
    if (!nav) return;

    if (brand) brand.textContent = zh ? `🛠 开发者工具箱 (${TB.TOOLS.length})` : `🛠 Developer Toolbox (${TB.TOOLS.length})`;
    if (sinp) sinp.placeholder = zh ? '筛选工具…' : 'Filter tools…';

    const q = sidebarFilter.trim().toLowerCase();
    const nodes = [];

    if (!q) {
      nodes.push(el('div', 'tb-nav-sec', zh ? '常用 Top 5' : 'Top 5 Used'));
      for (const t of TB.getTopTools(5)) nodes.push(makeNavItem(t, zh));
    }

    for (const cat of TB.CATEGORIES.slice(1)) {
      const list = TB.TOOLS.filter(t => t.cat === cat.id && (!q || `${t.id} ${t.zh} ${t.en} ${t.kw}`.toLowerCase().includes(q)));
      if (!list.length) continue;
      nodes.push(el('div', 'tb-nav-sec', `${zh ? cat.zh : cat.en} (${list.length})`));
      for (const t of list) nodes.push(makeNavItem(t, zh));
    }
    nav.replaceChildren(...nodes);

    if (mobSel) {
      mobSel.replaceChildren(...TB.TOOLS.map(t => {
        const o = el('option', '', zh ? t.zh : t.en);
        o.value = t.id;
        o.selected = t.id === currentToolId;
        return o;
      }));
    }
  }

  function makeNavItem(t, zh) {
    const b = el('button', 'tb-nav-item' + (t.id === currentToolId ? ' on' : ''));
    b.type = 'button';
    b.dataset.toolId = t.id;
    b.append(el('span', 'tb-nav-ic', t.icon), el('span', 'tb-nav-lbl', zh ? t.zh : t.en));
    if (t.tier === 'B') b.append(el('span', 'tb-nav-tag', zh ? '本机' : 'Sys'));
    b.addEventListener('click', () => open(t.id));
    return b;
  }

  async function renderActiveTool(id) {
    const seq = ++renderSeq;
    const tool = TB.TOOL_MAP.get(id) || TB.TOOLS[0];
    currentToolId = tool.id;
    cleanupActive();

    const zh = isZh();
    const ic = document.getElementById('tbdlg-ic');
    const title = document.getElementById('tbdlg-title');
    const sub = document.getElementById('tbdlg-sub');
    const edActs = document.getElementById('tb-ed-acts');
    const body = document.getElementById('tb-body');
    const closeBtn = document.getElementById('tbdlg-close');

    if (ic) {
      ic.textContent = tool.icon;
      ic.style.setProperty('--tb-c', tool.color);
    }
    if (title) title.textContent = zh ? tool.zh : tool.en;
    if (sub) sub.textContent = zh ? tool.descZh : tool.descEn;
    if (closeBtn) closeBtn.textContent = zh ? '关闭' : 'Close';

    renderSidebar();

    if (edActs) {
      const btns = [];
      const dlg = document.getElementById('tbdlg');
      if (tool.id === 'ssh' && dlg) {
        const wideBtn = el('button', 'tb-btn sec sm', dlg.classList.contains('wide') ? (zh ? '标准尺寸' : 'Normal') : (zh ? '⛶ 宽屏' : '⛶ Wide'));
        wideBtn.type = 'button';
        wideBtn.onclick = () => {
          const on = dlg.classList.toggle('wide');
          wideBtn.textContent = on ? (zh ? '标准尺寸' : 'Normal') : (zh ? '⛶ 宽屏' : '⛶ Wide');
          window.dispatchEvent(new Event('resize'));
        };
        btns.push(wideBtn);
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
          await host?.compConnect?.();
          if (currentToolId) renderActiveTool(currentToolId);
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
      edActs.replaceChildren(...btns);
    }

    if (!body) return;
    body.replaceChildren(el('div', 'tb-card', zh ? '正在加载工具模块…' : 'Loading tool module…'));

    try {
      await loadCategoryModule(tool.cat, tool.id);
      if (seq !== renderSeq || currentToolId !== tool.id) return;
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
        renderCompanionGate,
        openTool: open,
        onUnmount: (fn) => { if (seq === renderSeq) currentUnmount = fn; },
      };
      const ret = await mount(body, ctx);
      if (typeof ret === 'function' && seq === renderSeq && currentToolId === tool.id) currentUnmount = ret;
    } catch (e) {
      if (currentToolId === tool.id) {
        body.replaceChildren(el('div', 'tb-card', `Error: ${e.message}`));
      }
    }
  }

  async function open(id) {
    buildDialog();
    const dlg = document.getElementById('tbdlg');
    if (!dlg) return;
    const targetId = id && TB.TOOL_MAP.has(id) ? id : TB.getTopTools(1)[0].id;
    if (dlg.open && id && TB.TOOL_MAP.has(id) && currentToolId !== targetId) {
      TB.recordUsage(targetId);
    }
    if (!dlg.open) dlg.showModal();
    await renderActiveTool(targetId);
  }

  window.addEventListener('webide:lang', () => {
    const dlg = document.getElementById('tbdlg');
    if (dlg?.open && currentToolId) renderActiveTool(currentToolId);
  });
  window.addEventListener('webide:comp', () => {
    const dlg = document.getElementById('tbdlg');
    if (dlg?.open && currentToolId) renderActiveTool(currentToolId);
  });

  window.WebIDEToolkit = {
    el,
    copyText,
    downloadBlob,
    formatBytes,
    isZh,
    renderCompanionGate,
  };
  window.WebIDEToolboxShell = { open, close: closeDialog };
})();
