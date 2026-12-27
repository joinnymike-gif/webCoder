/* WebIDE Developer Toolbox — Tabby-Style Local Web SSH Client (Zero Cloud) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const VAULT_KEY = 'webide.toolbox.ssh.hosts.v1';
  const PW_VAULT_KEY = 'webide.toolbox.ssh.passwords.v1';
  const PW_AUTO_ENTER_KEY = 'webide.toolbox.ssh.pw.autoenter.v1';
  const SNIP_KEY = 'webide.toolbox.snippets.v1';
  const RELEASE_BASE = 'https://github.com/joinnymike-gif/webCoder/releases/latest/download';

  const TERM_THEME = {
    background: '#09090f', foreground: '#d4d4e0', cursor: '#22d3ee', selectionBackground: '#6366f144',
    black: '#000000', red: '#f87171', green: '#34d399', yellow: '#fbbf24', blue: '#60a5fa',
    magenta: '#c084fc', cyan: '#22d3ee', white: '#e5e5e5',
    brightBlack: '#66667a', brightRed: '#fca5a5', brightGreen: '#6ee7b7', brightYellow: '#fde68a',
    brightBlue: '#93c5fd', brightMagenta: '#d8b4fe', brightCyan: '#67e8f9', brightWhite: '#ffffff',
  };

  let xtermPromise = null;
  function ensureXterm(host) {
    if (window.Terminal && window.FitAddon) return Promise.resolve();
    if (xtermPromise) return xtermPromise;
    xtermPromise = Promise.all([
      host?.loadCss?.('/vendor/xterm/xterm.css'),
      host?.loadJs?.('/vendor/xterm/xterm.js').then(() => host?.loadJs?.('/vendor/xterm/addon-fit.js')),
    ]);
    return xtermPromise;
  }

  // ---------- Optional Local Master Password Vault (PBKDF2 + AES-GCM-256) ----------
  let vaultPass = null; // kept in memory only for this session

  function readVaultRaw(key = VAULT_KEY) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  }
  function writeVaultRaw(v, key = VAULT_KEY) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
  }

  async function copySilent(text) {
    const val = String(text ?? '');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(val);
        return true;
      }
    } catch {}
    const prev = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:-9999px;opacity:0;';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    try { prev?.focus?.({ preventScroll: true }); } catch {}
    return ok;
  }

  function parseImportedPasswords(rawText, prefix = 'Password', startIdx = 1) {
    const src = String(rawText || '').trim();
    if (!src) return [];
    const out = [];
    const ts = Date.now();
    const pushItem = (name, password) => {
      const pw = String(password ?? '');
      if (!pw) return;
      const n = String(name || '').trim() || `${prefix} ${startIdx + out.length}`;
      out.push({ id: `pw_${ts}_${out.length}_${Math.random().toString(16).slice(2, 6)}`, name: n, password: pw });
    };
    if (src.startsWith('[') || src.startsWith('{')) {
      try {
        const parsed = JSON.parse(src);
        if (Array.isArray(parsed)) {
          for (const it of parsed) {
            if (typeof it === 'string') pushItem('', it);
            else if (Array.isArray(it) && it.length >= 2) pushItem(it[0], it[1]);
            else if (it && typeof it === 'object') {
              pushItem(it.name ?? it.label ?? it.title ?? it.host, it.password ?? it.pass ?? it.pwd ?? it.value);
            }
          }
          return out;
        }
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' || typeof v === 'number') pushItem(k, String(v));
          }
          return out;
        }
      } catch {}
    }
    for (const rawLine of src.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      let label = '', pwd = '';
      const tabIdx = line.indexOf('\t');
      if (tabIdx > 0 && tabIdx < line.length - 1) {
        label = line.slice(0, tabIdx);
        pwd = line.slice(tabIdx + 1);
      } else {
        let matched = false;
        for (const sep of [':', '=']) {
          const idx = line.indexOf(sep);
          if (idx > 0 && idx < line.length - 1) {
            label = line.slice(0, idx);
            pwd = line.slice(idx + 1);
            matched = true;
            break;
          }
        }
        if (!matched) {
          const parts = line.split(',');
          if (parts.length === 2 && parts[0].trim() && parts[1]) {
            label = parts[0];
            pwd = parts[1];
          } else {
            pwd = line;
          }
        }
      }
      pushItem(label, pwd);
    }
    return out;
  }

  const b64E = u8 => btoa(String.fromCharCode(...u8));
  const b64D = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function deriveAesKey(pass, salt) {
    const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' },
      km,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptHosts(hosts, pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(pass, salt);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(hosts))));
    return { enc: true, v: 1, salt: b64E(salt), iv: b64E(iv), ct: b64E(ct) };
  }

  async function decryptHosts(vault, pass) {
    const key = await deriveAesKey(pass, b64D(vault.salt));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64D(vault.iv) }, key, b64D(vault.ct));
    const arr = JSON.parse(new TextDecoder().decode(pt));
    return Array.isArray(arr) ? arr : [];
  }

  function detectOS() {
    const p = (navigator.platform || '') + ' ' + (navigator.userAgent || '');
    if (/Win/i.test(p)) return 'win';
    if (/Mac/i.test(p)) return 'mac';
    return 'linux';
  }

  M.ssh = async function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    const comp = ctx.host?.getComp?.();
    const sshReady = !!(comp && (comp.ssh || comp.sysTools));

    if (!sshReady) {
      await renderOnboarding(root, ctx, zh, el, copyText);
      return;
    }

    // Check if vault is encrypted and locked
    const rawVault = readVaultRaw(VAULT_KEY);
    const rawPwVault = readVaultRaw(PW_VAULT_KEY);
    let hosts = [];
    let passwords = [];
    let isEncrypted = !!((rawVault && rawVault.enc) || (rawPwVault && rawPwVault.enc));
    if (isEncrypted) {
      if (vaultPass) {
        try {
          hosts = rawVault?.enc ? await decryptHosts(rawVault, vaultPass) : (Array.isArray(rawVault) ? rawVault : []);
          passwords = rawPwVault?.enc ? await decryptHosts(rawPwVault, vaultPass) : (Array.isArray(rawPwVault) ? rawPwVault : []);
        } catch {
          vaultPass = null;
        }
      }
      if (!vaultPass) {
        renderUnlockGate(root, ctx, rawVault?.enc ? rawVault : rawPwVault, zh, el);
        return;
      }
    } else {
      if (Array.isArray(rawVault)) hosts = rawVault;
      if (Array.isArray(rawPwVault)) passwords = rawPwVault;
    }

    let localKeys = [];
    try {
      const kr = await ctx.host.compApi('/sys/ssh/keys');
      localKeys = kr.keys || [];
    } catch {}

    const saveHosts = async () => {
      if (isEncrypted && vaultPass) {
        writeVaultRaw(await encryptHosts(hosts, vaultPass), VAULT_KEY);
      } else {
        writeVaultRaw(hosts, VAULT_KEY);
      }
    };
    const savePasswords = async () => {
      if (isEncrypted && vaultPass) {
        writeVaultRaw(await encryptHosts(passwords, vaultPass), PW_VAULT_KEY);
      } else {
        writeVaultRaw(passwords, PW_VAULT_KEY);
      }
    };

    const sessions = []; // { id, title, status: 'wait'|'ok'|'err', ws, term, fit, pane, ro }
    let activeSid = null;
    let searchQ = '';
    let editingId = null;
    let termFontSize = 13;

    const shell = el('div', 'ssh-shell');

    // --- Left: Host Manager ---
    const left = el('div', 'ssh-left');
    const quickForm = el('form', 'tb-row');
    const quickInp = el('input', 'tb-inp tb-mono');
    quickInp.style.flex = '1';
    quickInp.placeholder = 'user@host:22';
    const quickGo = el('button', 'tb-btn sm', 'Go');
    quickGo.type = 'submit';
    quickForm.append(quickInp, quickGo);

    const searchInp = el('input', 'tb-inp');
    searchInp.type = 'search';
    searchInp.placeholder = zh ? '筛选主机 / 分组…' : 'Filter hosts…';

    const toolRow = el('div', 'tb-row');
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 主机' : '+ Host');
    const impBtn = el('button', 'tb-btn sec sm', zh ? '导入 ~/.ssh' : 'Import ~/.ssh');
    const vaultBtn = el('button', 'tb-btn sec sm', isEncrypted ? (zh ? '🔒 已加密' : '🔒 Encrypted') : (zh ? '🔓 设主密码' : '🔓 Lock Vault'));
    toolRow.append(addBtn, impBtn, vaultBtn);

    const hostList = el('div', 'ssh-list');

    // --- Quick Password Paste Sidebar Module ---
    const pwBox = el('div', 'ssh-pw-box');
    const pwHead = el('div', 'ssh-pw-head');
    const pwTitle = el('span', 'ssh-pw-title');
    const pwHeadActs = el('div', 'ssh-pw-head-acts');
    const addPwBtn = el('button', 'tb-btn sec sm', zh ? '+ 添加' : '+ Add');
    addPwBtn.type = 'button';
    const impPwBtn = el('button', 'tb-btn sec sm', zh ? '导入' : 'Import');
    impPwBtn.type = 'button';
    pwHeadActs.append(addPwBtn, impPwBtn);
    pwHead.append(pwTitle, pwHeadActs);

    const autoEnterRow = el('label', 'ssh-pw-opt');
    const autoEnterCb = document.createElement('input');
    autoEnterCb.type = 'checkbox';
    try { autoEnterCb.checked = localStorage.getItem(PW_AUTO_ENTER_KEY) !== '0'; }
    catch { autoEnterCb.checked = true; }
    autoEnterRow.append(autoEnterCb, document.createTextNode(zh ? '点击复制并输入 + 自动回车' : 'Click: copy, type & Enter'));

    const pwForm = el('div', 'ssh-pw-form');
    pwForm.hidden = true;
    const pwList = el('div', 'ssh-pw-list');
    pwBox.append(pwHead, autoEnterRow, pwForm, pwList);

    left.append(quickForm, searchInp, toolRow, hostList, pwBox);

    // --- Right: Tabby Multi-Tab Workspace ---
    const right = el('div', 'ssh-right');
    const tabBar = el('div', 'ssh-tabs');
    const formCard = el('div', 'tb-card');
    formCard.hidden = true;
    formCard.style.margin = '10px';
    const termHost = el('div', 'ssh-term-host');
    const foot = el('div', 'ssh-foot');

    const fontMinus = el('button', 'tb-btn sec sm', 'A-');
    const fontPlus = el('button', 'tb-btn sec sm', 'A+');
    const reconnBtn = el('button', 'tb-btn sec sm', zh ? '↻ 重连' : '↻ Reconnect');
    let autoReconnect = true;
    const autoReconnBtn = el('button', 'tb-btn sec sm on', zh ? '自动重连' : 'Auto-Reconnect');
    autoReconnBtn.title = zh ? '异常断连时自动重连并恢复会话' : 'Automatically reconnect dropped sessions';
    autoReconnBtn.onclick = () => {
      autoReconnect = !autoReconnect;
      autoReconnBtn.classList.toggle('on', autoReconnect);
    };
    const pasteBtn = el('button', 'tb-btn sec sm', zh ? '📋 粘贴' : '📋 Paste');
    const snipSel = el('select', 'tb-sel'); snipSel.style.maxWidth = '210px';
    const sendSnipBtn = el('button', 'tb-btn sec sm', zh ? '发送命令' : 'Send');
    const connBadge = el('span', 'tb-badge ok', comp.native ? 'Native Bridge' : 'Node Companion');
    foot.append(fontMinus, fontPlus, reconnBtn, autoReconnBtn, pasteBtn, snipSel, sendSnipBtn, el('span', 'sp'), connBadge);

    right.append(tabBar, formCard, termHost, foot);
    shell.append(left, right);
    root.replaceChildren(shell);

    function loadSnippetOptions() {
      const defaults = [
        ['uname -a && uptime', 'System Info'],
        ['df -h', 'Disk Free'],
        ['free -m || vm_stat', 'Memory'],
        ['docker ps', 'Docker PS'],
        ['ss -tlnp || lsof -i -P -n', 'Ports'],
      ];
      let custom = [];
      try { custom = JSON.parse(localStorage.getItem(SNIP_KEY) || '[]'); } catch {}
      const opts = [
        ...defaults.map(([cmd, lbl]) => ({ cmd, lbl })),
        ...(Array.isArray(custom) ? custom.map(c => ({ cmd: c.code, lbl: c.title })) : []),
      ];
      snipSel.replaceChildren(...opts.map(o => {
        const opt = el('option', '', o.lbl);
        opt.value = o.cmd;
        return opt;
      }));
    }
    loadSnippetOptions();

    function updatePwTitle() {
      const base = zh ? '🔑 密码快速粘贴' : '🔑 Quick Passwords';
      pwTitle.textContent = passwords.length ? `${base} (${passwords.length})` : base;
    }

    async function quickPastePassword(item, row) {
      const copied = await copySilent(item.password);
      const s = sessions.find(x => x.id === activeSid);
      if (s?.ws && s.ws.readyState === 1) {
        s.ws.send(JSON.stringify({ t: 'i', d: item.password }));
        if (autoEnterCb.checked) {
          const targetWs = s.ws;
          setTimeout(() => {
            if (s.ws === targetWs && targetWs.readyState === 1) {
              targetWs.send(JSON.stringify({ t: 'i', d: '\r' }));
            }
          }, 30);
        }
        try { s.term?.focus(); } catch {}
        row.setAttribute('data-sent', '');
        clearTimeout(row._sentTimer);
        row._sentTimer = setTimeout(() => row.removeAttribute('data-sent'), 900);
        ctx.host?.toast?.(zh
          ? `已${copied ? '复制并' : ''}输入「${item.name}」${autoEnterCb.checked ? '并自动回车' : ''}`
          : `${copied ? 'Copied & sent' : 'Sent'} "${item.name}"${autoEnterCb.checked ? ' + Enter' : ''}`);
      } else {
        ctx.host?.toast?.(copied
          ? (zh ? `已复制「${item.name}」到剪贴板（请先连接 SSH 终端）` : `Copied "${item.name}" to clipboard (connect an SSH session first)`)
          : (zh ? '无法读取或写入剪贴板' : 'Clipboard write failed'), 'warn');
      }
    }

    function openPwAddForm(existing = null) {
      pwForm.hidden = false;
      const lblInp = el('input', 'tb-inp');
      lblInp.placeholder = zh ? '名称 / 主机备注 (如 prod-root)' : 'Label (e.g. prod-root)';
      lblInp.autocomplete = 'off';
      lblInp.value = existing?.name || '';

      const pwRow = el('div', 'tb-row');
      pwRow.style.gap = '4px';
      const secInp = el('input', 'tb-inp tb-mono');
      secInp.type = 'password';
      secInp.autocomplete = 'new-password';
      secInp.placeholder = zh ? '输入 SSH / sudo 密码…' : 'SSH / sudo password…';
      secInp.style.flex = '1';
      secInp.value = existing?.password || '';
      const eyeBtn = el('button', 'tb-btn sec sm', '👁');
      eyeBtn.type = 'button';
      eyeBtn.setAttribute('aria-label', zh ? '显示或隐藏密码' : 'Show or hide password');
      eyeBtn.onclick = () => {
        const show = secInp.type === 'password';
        secInp.type = show ? 'text' : 'password';
        eyeBtn.textContent = show ? '🙈' : '👁';
      };
      pwRow.append(secInp, eyeBtn);

      const actRow = el('div', 'tb-row');
      const saveB = el('button', 'tb-btn sm', zh ? '保存' : 'Save');
      saveB.type = 'button';
      const cancelB = el('button', 'tb-btn sec sm', zh ? '取消' : 'Cancel');
      cancelB.type = 'button';
      actRow.append(saveB, cancelB);

      const submit = async () => {
        const pw = secInp.value;
        if (!pw) return ctx.host?.toast?.(zh ? '请输入密码' : 'Password required', 'warn');
        const name = lblInp.value.trim() || (zh ? `密码 ${passwords.length + 1}` : `Password ${passwords.length + 1}`);
        if (existing) {
          const i = passwords.findIndex(x => x.id === existing.id);
          if (i >= 0) passwords[i] = { ...existing, name, password: pw };
        } else {
          passwords.push({ id: `pw_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`, name, password: pw });
        }
        await savePasswords();
        pwForm.hidden = true;
        renderPasswordList();
      };
      saveB.onclick = submit;
      cancelB.onclick = () => { pwForm.hidden = true; };
      secInp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };

      pwForm.replaceChildren(
        el('div', 'tb-lbl', existing ? (zh ? '编辑快捷密码' : 'Edit Password') : (zh ? '新增快捷密码（仅存本机）' : 'Add Password (Local Only)')),
        lblInp, pwRow, actRow
      );
      lblInp.focus();
    }

    function openPwImportForm() {
      pwForm.hidden = false;
      const ta = el('textarea', 'tb-ta tb-mono');
      ta.rows = 4;
      ta.style.minHeight = '76px';
      ta.style.fontSize = '11px';
      ta.placeholder = zh
        ? '每行一条，支持：\n名称:密码\n名称,密码\n或纯密码（也可导入 TXT/CSV/JSON 文件）'
        : 'One per line: label:password, label,password, raw password, or JSON';

      const fileInp = document.createElement('input');
      fileInp.type = 'file';
      fileInp.accept = '.txt,.csv,.json,text/plain';
      fileInp.hidden = true;

      const fileBtn = el('button', 'tb-btn sec sm', zh ? '📂 文件' : '📂 File');
      fileBtn.type = 'button';
      fileBtn.onclick = () => fileInp.click();
      fileInp.onchange = async () => {
        const f = fileInp.files?.[0];
        if (!f) return;
        ta.value = await f.text();
        fileInp.value = '';
      };

      const doImpBtn = el('button', 'tb-btn sm', zh ? '确认导入' : 'Import');
      doImpBtn.type = 'button';
      const cancelB = el('button', 'tb-btn sec sm', zh ? '取消' : 'Cancel');
      cancelB.type = 'button';
      cancelB.onclick = () => { pwForm.hidden = true; };
      doImpBtn.onclick = async () => {
        const imported = parseImportedPasswords(ta.value, zh ? '密码' : 'Password', passwords.length + 1);
        if (!imported.length) return ctx.host?.toast?.(zh ? '未识别到有效密码条目' : 'No valid passwords found', 'warn');
        passwords.push(...imported);
        await savePasswords();
        pwForm.hidden = true;
        renderPasswordList();
        ctx.host?.toast?.(zh ? `已导入 ${imported.length} 条密码（仅存本机）` : `Imported ${imported.length} passwords locally`);
      };

      const actRow = el('div', 'tb-row');
      actRow.append(fileBtn, fileInp, doImpBtn, cancelB);
      pwForm.replaceChildren(el('div', 'tb-lbl', zh ? '批量导入密码（仅存当前浏览器）' : 'Batch Import Passwords (Local)'), ta, actRow);
      ta.focus();
    }

    function renderPasswordList() {
      updatePwTitle();
      if (!passwords.length) {
        const hint = el('div', 'tb-lbl', zh
          ? '点击「+ 添加」或「导入」保存常用密码；点击条目即可复制、写入命令行并自动回车。'
          : 'Add or import passwords locally. Click an item to copy, type into SSH & press Enter.');
        hint.style.whiteSpace = 'normal';
        pwList.replaceChildren(hint);
        return;
      }
      const enterMark = autoEnterCb.checked ? ' ↵' : '';
      const nodes = passwords.map(item => {
        const row = el('div', 'ssh-pw-item');
        const mainBtn = el('button', 'ssh-pw-main');
        mainBtn.type = 'button';
        mainBtn.title = zh
          ? (autoEnterCb.checked ? `点击复制并输入「${item.name}」+ 自动回车` : `点击复制并输入「${item.name}」`)
          : `Copy & send "${item.name}"`;
        mainBtn.append(
          el('div', 'ssh-pw-name', item.name),
          el('div', 'ssh-pw-mask', '••••••••' + enterMark)
        );
        mainBtn.onclick = () => quickPastePassword(item, row);

        const acts = el('div', 'ssh-pw-acts');
        const cpBtn = el('button', 'tb-btn sec sm', '📋');
        cpBtn.type = 'button';
        cpBtn.title = zh ? '仅复制' : 'Copy only';
        cpBtn.setAttribute('aria-label', zh ? `仅复制 ${item.name}` : `Copy ${item.name}`);
        cpBtn.onclick = async e => {
          e.stopPropagation();
          const ok = await copySilent(item.password);
          if (ok) {
            cpBtn.textContent = '✓';
            clearTimeout(cpBtn._t);
            cpBtn._t = setTimeout(() => { cpBtn.textContent = '📋'; }, 1200);
            ctx.host?.toast?.(zh ? `已复制「${item.name}」` : `Copied "${item.name}"`);
          } else {
            ctx.host?.toast?.(zh ? '复制失败' : 'Copy failed', 'warn');
          }
        };
        const edBtn = el('button', 'tb-btn sec sm', '✎');
        edBtn.type = 'button';
        edBtn.title = zh ? '编辑' : 'Edit';
        edBtn.setAttribute('aria-label', zh ? `编辑 ${item.name}` : `Edit ${item.name}`);
        edBtn.onclick = e => { e.stopPropagation(); openPwAddForm(item); };
        const delBtn = el('button', 'tb-btn danger sm', '✕');
        delBtn.type = 'button';
        delBtn.title = zh ? '删除' : 'Delete';
        delBtn.setAttribute('aria-label', zh ? `删除 ${item.name}` : `Delete ${item.name}`);
        delBtn.onclick = async e => {
          e.stopPropagation();
          passwords = passwords.filter(x => x.id !== item.id);
          await savePasswords();
          renderPasswordList();
        };
        acts.append(cpBtn, edBtn, delBtn);
        row.append(mainBtn, acts);
        return row;
      });
      pwList.replaceChildren(...nodes);
    }

    autoEnterCb.onchange = () => {
      try { localStorage.setItem(PW_AUTO_ENTER_KEY, autoEnterCb.checked ? '1' : '0'); } catch {}
      renderPasswordList();
    };
    addPwBtn.onclick = () => openPwAddForm(null);
    impPwBtn.onclick = () => openPwImportForm();

    function renderHostList() {
      const needle = searchQ.trim().toLowerCase();
      const filtered = hosts.filter(h => !needle || `${h.name} ${h.group} ${h.host} ${h.user}`.toLowerCase().includes(needle));
      if (!filtered.length) {
        hostList.replaceChildren(el('div', 'tb-lbl', hosts.length
          ? (zh ? '无匹配主机' : 'No matching hosts')
          : (zh ? '点击「+ 主机」或「导入 ~/.ssh」，也可在上方直接输入 user@host' : 'Add a host, import ~/.ssh/config, or use quick connect above.')));
        return;
      }
      const groups = new Map();
      for (const h of filtered) {
        const g = h.group || (zh ? '默认分组' : 'Default');
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(h);
      }
      const nodes = [];
      for (const [grp, items] of groups) {
        nodes.push(el('div', 'ssh-grp', grp));
        for (const h of items) {
          const row = el('div', 'ssh-host');
          const meta = el('div', 'ssh-host-meta');
          meta.append(
            el('div', 'ssh-host-name', h.name || h.host),
            el('div', 'ssh-host-addr', `${h.user ? h.user + '@' : ''}${h.host}:${h.port || 22}`)
          );
          const acts = el('div', 'ssh-host-acts');
          const edBtn = el('button', 'tb-btn sec sm', '✎');
          edBtn.type = 'button';
          edBtn.title = zh ? '编辑' : 'Edit';
          edBtn.onclick = e => { e.stopPropagation(); openHostForm(h); };
          const delBtn = el('button', 'tb-btn danger sm', '✕');
          delBtn.type = 'button';
          delBtn.title = zh ? '删除' : 'Delete';
          delBtn.onclick = async e => {
            e.stopPropagation();
            hosts = hosts.filter(x => x.id !== h.id);
            await saveHosts();
            renderHostList();
          };
          acts.append(edBtn, delBtn);
          row.append(meta, acts);
          row.onclick = () => openSession(h);
          nodes.push(row);
        }
      }
      hostList.replaceChildren(...nodes);
    }

    function openHostForm(existing = null) {
      editingId = existing?.id || null;
      formCard.hidden = false;
      const nameInp = el('input', 'tb-inp'); nameInp.placeholder = zh ? '显示名称 (如 Prod HK)' : 'Display Name'; nameInp.value = existing?.name || '';
      const grpInp = el('input', 'tb-inp'); grpInp.placeholder = zh ? '分组 (如 Production)' : 'Group'; grpInp.value = existing?.group || '';
      const hostInp = el('input', 'tb-inp tb-mono'); hostInp.placeholder = zh ? '主机 IP 或域名' : 'Host / IP'; hostInp.value = existing?.host || '';
      const portInp = el('input', 'tb-inp tb-mono'); portInp.type = 'number'; portInp.value = String(existing?.port || 22);
      const userInp = el('input', 'tb-inp tb-mono'); userInp.placeholder = zh ? '用户名 (如 root)' : 'Username'; userInp.value = existing?.user || 'root';
      const authSel = el('select', 'tb-sel');
      for (const [v, l] of [
        ['local', zh ? '本机私钥 / ssh-agent (私钥不进浏览器)' : 'Local ~/.ssh Key / ssh-agent'],
        ['password', zh ? '交互式密码 (连接时终端内输入)' : 'Interactive Password'],
        ['pem', zh ? '浏览器本地加密私钥 (PEM)' : 'Browser-Stored PEM Key'],
      ]) {
        const o = el('option', '', l); o.value = v; authSel.append(o);
      }
      authSel.value = existing?.authType || 'local';

      const idSel = el('select', 'tb-sel');
      const autoOpt = el('option', '', zh ? '自动 / ssh-agent (~/.ssh/config)' : 'Auto / ssh-agent');
      autoOpt.value = '';
      idSel.append(autoOpt);
      for (const k of localKeys) {
        const o = el('option', '', k); o.value = k; idSel.append(o);
      }
      const idPathInp = el('input', 'tb-inp tb-mono'); idPathInp.placeholder = '~/.ssh/id_ed25519'; idPathInp.value = existing?.identityPath || '';
      idSel.value = localKeys.includes(idPathInp.value) ? idPathInp.value : '';
      idSel.onchange = () => { idPathInp.value = idSel.value; };

      const pemTa = el('textarea', 'tb-ta'); pemTa.style.minHeight = '90px';
      pemTa.placeholder = '-----BEGIN OPENSSH PRIVATE KEY-----\n...';
      pemTa.value = existing?.pemKey || '';

      const syncAuthFields = () => {
        const mode = authSel.value;
        idSel.hidden = idPathInp.hidden = mode !== 'local';
        pemTa.hidden = mode !== 'pem';
      };
      authSel.onchange = syncAuthFields;
      syncAuthFields();

      const g1 = el('div', 'tb-grid2');
      g1.append(nameInp, grpInp, hostInp, userInp, portInp, authSel);

      const saveB = el('button', 'tb-btn sm', zh ? '保存主机' : 'Save Host');
      const saveConnB = el('button', 'tb-btn sec sm', zh ? '保存并连接' : 'Save & Connect');
      const cancelB = el('button', 'tb-btn sec sm', zh ? '取消' : 'Cancel');

      const buildObj = () => ({
        id: editingId || ('ssh_' + Date.now()),
        name: nameInp.value.trim() || hostInp.value.trim(),
        group: grpInp.value.trim(),
        host: hostInp.value.trim(),
        port: Number(portInp.value) || 22,
        user: userInp.value.trim(),
        authType: authSel.value,
        identityPath: authSel.value === 'local' ? idPathInp.value.trim() : '',
        pemKey: authSel.value === 'pem' ? pemTa.value.trim() : '',
      });

      saveB.onclick = async () => {
        const obj = buildObj();
        if (!obj.host) return ctx.host?.toast?.(zh ? '请填写主机地址' : 'Host required', 'warn');
        const idx = hosts.findIndex(x => x.id === obj.id);
        if (idx >= 0) hosts[idx] = obj; else hosts.unshift(obj);
        await saveHosts();
        formCard.hidden = true;
        renderHostList();
      };
      saveConnB.onclick = async () => {
        await saveB.onclick();
        if (hostInp.value.trim()) openSession(buildObj());
      };
      cancelB.onclick = () => { formCard.hidden = true; };

      formCard.replaceChildren(
        el('div', 'tb-lbl', editingId ? (zh ? '编辑 SSH 主机' : 'Edit SSH Host') : (zh ? '新建 SSH 主机（仅存本地）' : 'New SSH Host (Local Only)')),
        g1, idSel, idPathInp, pemTa,
        (() => { const r = el('div', 'tb-row'); r.append(saveB, saveConnB, cancelB); return r; })()
      );
    }

    function renderTabs() {
      const nodes = sessions.map(s => {
        const tab = el('div', 'ssh-tab' + (s.id === activeSid ? ' on' : ''));
        tab.setAttribute('role', 'tab');
        const dot = el('span', 'ssh-dot ' + s.status);
        const lbl = el('span', '', s.title);
        const x = el('button', 'tb-btn sec sm', '×');
        x.type = 'button'; x.style.height = '18px'; x.style.padding = '0 5px'; x.style.border = '0';
        x.onclick = e => { e.stopPropagation(); closeSession(s.id); };
        tab.append(dot, lbl, x);
        tab.onclick = () => focusSession(s.id);
        return tab;
      });
      tabBar.replaceChildren(...nodes);
      for (const s of sessions) s.pane.hidden = s.id !== activeSid;

      if (!sessions.length) {
        const empty = el('div', 'ssh-term-empty');
        empty.append(el('div', '', zh
          ? '选择左侧主机或在左上角输入 user@host:port 立即打开 SSH 终端。\n所有配置与密钥均仅保存在本机。'
          : 'Pick a host on the left or enter user@host:port to start an SSH session.\nAll host configs & keys stay strictly local.'));
        termHost.replaceChildren(empty);
      }
    }

    function safeFitAndResize(sess, force = false) {
      if (!sess?.pane || sess.pane.hidden || sess.pane.offsetWidth < 40 || sess.pane.offsetHeight < 40) return;
      try {
        sess.fit.fit();
        const cols = sess.term.cols || 80;
        const rows = sess.term.rows || 24;
        if (cols >= 20 && rows >= 10 && (force || cols !== sess.lastCols || rows !== sess.lastRows)) {
          sess.lastCols = cols;
          sess.lastRows = rows;
          if (sess.ws && sess.ws.readyState === 1) sess.ws.send(JSON.stringify({ t: 'r', c: cols, r: rows }));
        }
      } catch {}
    }

    function focusSession(sid) {
      activeSid = sid;
      renderTabs();
      const s = sessions.find(x => x.id === sid);
      if (s) {
        requestAnimationFrame(() => {
          safeFitAndResize(s);
          try { s.term?.focus(); } catch {}
        });
      }
    }

    function closeSession(sid) {
      const idx = sessions.findIndex(x => x.id === sid);
      if (idx < 0) return;
      const [s] = sessions.splice(idx, 1);
      s.manualClose = true;
      if (s.pingTimer) { clearInterval(s.pingTimer); s.pingTimer = null; }
      if (s.reconnTimer) { clearTimeout(s.reconnTimer); s.reconnTimer = null; }
      if (s.resizeTimer) { clearTimeout(s.resizeTimer); s.resizeTimer = null; }
      if (s.stableTimer) { clearTimeout(s.stableTimer); s.stableTimer = null; }
      try { s.ro?.disconnect(); } catch {}
      try { s.ws?.close(); } catch {}
      try { s.term?.dispose(); } catch {}
      s.pane?.remove();
      if (activeSid === sid) activeSid = sessions[sessions.length - 1]?.id || null;
      renderTabs();
    }

    const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    async function pasteToTerm(term) {
      if (!term) return;
      try {
        const txt = await navigator.clipboard?.readText?.();
        if (txt) term.paste(txt);
      } catch {
        ctx.host?.toast?.(zh
          ? '请允许剪贴板读取权限，或直接在终端内按 Ctrl+V / Cmd+V 粘贴'
          : 'Allow clipboard read permission or press Ctrl+V / Cmd+V in terminal', 'warn');
      }
      try { term.focus(); } catch {}
    }

    async function openSession(cfg) {
      formCard.hidden = true;
      await ensureXterm(ctx.host);
      if (!window.Terminal || !window.FitAddon) {
        return ctx.host?.toast?.('xterm.js unavailable', 'warn');
      }

      if (!sessions.length) termHost.replaceChildren();
      const pane = el('div', 'ssh-term-pane');
      termHost.append(pane);

      const term = new window.Terminal({
        cursorBlink: true,
        fontSize: termFontSize,
        fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
        theme: TERM_THEME,
      });
      const fit = new window.FitAddon.FitAddon();
      term.loadAddon(fit);
      term.open(pane);

      // Enable clipboard paste/copy in xterm (without blocking browser native paste events for Ctrl+V/Cmd+V)
      term.attachCustomKeyEventHandler(e => {
        if (e.type !== 'keydown') return true;
        const k = (e.key || '').toLowerCase();
        if (((!isMac && e.ctrlKey && !e.altKey && !e.metaKey && k === 'c')
          || (isMac && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && k === 'c'))
          && term.hasSelection()) {
          e.preventDefault();
          copyText(term.getSelection());
          term.clearSelection();
          return false;
        }
        if (!isMac) {
          if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && k === 'v') return false;
          if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Insert') return false;
          if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && k === 'v') {
            e.preventDefault();
            pasteToTerm(term);
            return false;
          }
        } else if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && k === 'v') {
          return false;
        }
        return true;
      });
      pane.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (term.hasSelection()) {
          copyText(term.getSelection());
          term.clearSelection();
          try { term.focus(); } catch {}
        } else {
          pasteToTerm(term);
        }
      });

      const sid = 'sess_' + Date.now() + '_' + Math.random().toString(16).slice(2, 6);
      const sess = {
        id: sid,
        title: cfg.name || cfg.host,
        cfg,
        status: 'wait',
        ws: null,
        term,
        fit,
        pane,
        ro: null,
        pingTimer: null,
        reconnTimer: null,
        resizeTimer: null,
        stableTimer: null,
        reconnAttempts: 0,
        manualClose: false,
        cleanExit: false,
        gotExitFrame: false,
        exitCode: null,
        connectedOk: false,
        openedAt: 0,
        lastRx: 0,
        pingSentAt: 0,
        pongSupported: false,
        lastCols: 0,
        lastRows: 0,
      };
      sessions.push(sess);
      activeSid = sid;
      renderTabs();
      requestAnimationFrame(() => { safeFitAndResize(sess); try { term.focus(); } catch {} });

      connectSocket(sess);

      term.onData(d => {
        if (sess.ws && sess.ws.readyState === 1) {
          sess.ws.send(JSON.stringify({ t: 'i', d }));
        } else if (sess.status === 'err' && (d === '\r' || d === '\n')) {
          if (sess.reconnTimer) { clearTimeout(sess.reconnTimer); sess.reconnTimer = null; }
          sess.reconnAttempts = 0;
          connectSocket(sess);
        }
      });
      const ro = new ResizeObserver(() => {
        if (activeSid !== sess.id) return;
        if (sess.resizeTimer) clearTimeout(sess.resizeTimer);
        sess.resizeTimer = setTimeout(() => {
          sess.resizeTimer = null;
          safeFitAndResize(sess);
        }, 80);
      });
      ro.observe(pane);
      sess.ro = ro;
    }

    function connectSocket(sess, { isAuto = false } = {}) {
      if (sess.pingTimer) { clearInterval(sess.pingTimer); sess.pingTimer = null; }
      if (sess.reconnTimer) { clearTimeout(sess.reconnTimer); sess.reconnTimer = null; }
      if (sess.stableTimer) { clearTimeout(sess.stableTimer); sess.stableTimer = null; }
      const oldWs = sess.ws;
      sess.ws = null;
      try { oldWs?.close(); } catch {}

      sess.manualClose = false;
      sess.cleanExit = false;
      sess.gotExitFrame = false;
      sess.exitCode = null;
      sess.connectedOk = false;
      sess.pongSupported = false;
      sess.pingSentAt = 0;
      sess.lastRx = Date.now();
      sess.lastCols = 0;
      sess.lastRows = 0;
      sess.status = 'wait';
      renderTabs();

      const c = ctx.host.getComp();
      if (!c?.base || !c?.token) {
        sess.status = 'err';
        renderTabs();
        sess.term.writeln('\r\n\x1b[31m[Companion not connected]\x1b[0m');
        return;
      }
      const wsBase = c.base.replace(/^http/, 'ws');
      const ws = new WebSocket(`${wsBase}/sys/ssh?token=${encodeURIComponent(c.token)}`);
      sess.ws = ws;
      const { cfg, term, fit } = sess;
      term.writeln(`\x1b[38;5;245m${isAuto ? 'Reconnecting to' : 'Connecting to'} ${cfg.user ? cfg.user + '@' : ''}${cfg.host}:${cfg.port || 22} via local bridge...\x1b[0m`);

      ws.onopen = () => {
        if (sess.ws !== ws) return;
        sess.connectedOk = true;
        sess.openedAt = Date.now();
        sess.lastRx = sess.openedAt;
        try { if (!sess.pane.hidden && sess.pane.offsetWidth >= 40) fit.fit(); term.focus(); } catch {}
        const initCols = Math.max(20, term.cols || 80);
        const initRows = Math.max(10, term.rows || 24);
        sess.lastCols = initCols;
        sess.lastRows = initRows;
        sess.status = 'ok';
        renderTabs();
        ws.send(JSON.stringify({
          t: 'connect',
          host: cfg.host,
          port: cfg.port || 22,
          user: cfg.user || '',
          identityPath: cfg.authType === 'local' ? (cfg.identityPath || '') : '',
          privateKey: cfg.authType === 'pem' ? (cfg.pemKey || '') : '',
          cols: initCols,
          rows: initRows,
        }));
        // A session that stays up 10s counts as recovered: reset the
        // auto-reconnect backoff (a timer, not the throttled ping tick).
        sess.stableTimer = setTimeout(() => {
          sess.stableTimer = null;
          if (sess.ws === ws && ws.readyState === 1) sess.reconnAttempts = 0;
        }, 10000);
        sess.pingTimer = setInterval(() => {
          if (sess.ws !== ws || ws.readyState !== 1) return;
          const now = Date.now();
          // Dead-peer detection must not fire just because this timer was
          // throttled: hidden tabs get timers clamped to ~1/min (intensive
          // throttling), so "no rx for 65s" routinely happens on a healthy
          // socket and used to kill idle/background SSH sessions. Only
          // declare the peer dead when a ping we actually sent went
          // unanswered for 45s while the page is visible; any rx clears it.
          if (sess.pongSupported && sess.pingSentAt && now - sess.pingSentAt > 45000) {
            if (document.hidden) { sess.pingSentAt = 0; return; }
            try { ws.close(4000, 'heartbeat timeout'); } catch {}
            return;
          }
          if (!sess.pingSentAt) sess.pingSentAt = now;
          try { ws.send(JSON.stringify({ t: 'ping', ts: now })); } catch {}
        }, 15000);
      };
      ws.onmessage = ev => {
        if (sess.ws !== ws) return;
        sess.lastRx = Date.now();
        sess.pingSentAt = 0;
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'pong') { sess.pongSupported = true; return; }
        if (m.t === 'o' && m.d) term.write(m.d);
        else if (m.t === 'x') {
          sess.gotExitFrame = true;
          sess.exitCode = m.code;
          sess.status = 'err';
          renderTabs();
          term.writeln(`\r\n\x1b[38;5;245m[SSH exited with code ${m.code}]\x1b[0m`);
        }
      };
      ws.onclose = ev => {
        if (sess.ws !== ws) return;
        if (sess.pingTimer) { clearInterval(sess.pingTimer); sess.pingTimer = null; }
        if (sess.stableTimer) { clearTimeout(sess.stableTimer); sess.stableTimer = null; }
        if (sess.manualClose) return;
        if (sess.status !== 'err') {
          sess.status = 'err';
          renderTabs();
        }
        if (!sess.gotExitFrame) {
          const reason = ev?.reason ? ` (${ev.reason})` : '';
          term.writeln(`\r\n\x1b[33m[WebSocket closed: code ${ev?.code ?? 1006}${reason}]\x1b[0m`);
        }
        const cleanUserExit = sess.gotExitFrame && sess.exitCode === 0;
        sess.cleanExit = cleanUserExit;
        if (!cleanUserExit) {
          term.writeln(zh
            ? '\x1b[38;5;245m[连接已断开 — 按 Enter 或点击 ↻ 重连]\x1b[0m'
            : '\x1b[38;5;245m[Disconnected — press Enter or click ↻ Reconnect]\x1b[0m');
        }
        // No attempt cap: with backoff capped at 30s, retrying until the
        // companion/network is back beats stranding the user on a manual
        // reconnect after 3 tries (the old cap was routinely exhausted by
        // background-tab heartbeat kills). Backoff resets after 10s stable.
        const allowAuto = autoReconnect && !cleanUserExit
          && (!sess.gotExitFrame || (sess.connectedOk && (Date.now() - sess.openedAt >= 8000)));
        if (allowAuto) {
          const waitMs = Math.min(30000, 2000 * Math.pow(2, sess.reconnAttempts));
          sess.reconnAttempts++;
          term.writeln(zh
            ? `\x1b[33m[将于 ${waitMs / 1000}s 后自动重连 (第 ${sess.reconnAttempts} 次)…]\x1b[0m`
            : `\x1b[33m[Auto-reconnecting in ${waitMs / 1000}s (attempt ${sess.reconnAttempts})...]\x1b[0m`);
          sess.reconnTimer = setTimeout(async () => {
            sess.reconnTimer = null;
            if (sess.manualClose || sess.status !== 'err') return;
            try { await fetch(c.base + '/health'); } catch {}
            if (!sess.manualClose && sess.status === 'err') connectSocket(sess, { isAuto: true });
          }, waitMs);
        }
      };
      ws.onerror = () => {
        if (sess.ws !== ws || sess.manualClose) return;
        sess.status = 'err';
        renderTabs();
        term.writeln('\r\n\x1b[31m[WebSocket error — check local Companion]\x1b[0m');
      };
    }

    quickForm.onsubmit = e => {
      e.preventDefault();
      const raw = quickInp.value.trim();
      if (!raw) return;
      const m = raw.match(/^(?:([^@]+)@)?([^:]+)(?::(\d+))?$/);
      if (!m) return ctx.host?.toast?.('Format: user@host:22', 'warn');
      openSession({
        name: raw,
        user: m[1] || '',
        host: m[2],
        port: m[3] ? Number(m[3]) : 22,
        authType: 'local',
      });
    };

    searchInp.oninput = () => { searchQ = searchInp.value; renderHostList(); };
    addBtn.onclick = () => openHostForm(null);

    impBtn.onclick = async () => {
      try {
        const res = await ctx.host.compApi('/sys/ssh/config');
        const list = res.hosts || [];
        if (!list.length) return ctx.host?.toast?.(zh ? '未在 ~/.ssh/config 中发现主机' : 'No hosts found in ~/.ssh/config', 'warn');
        let added = 0;
        for (const it of list) {
          if (hosts.some(h => h.host === it.hostName && (h.user || '') === (it.user || '') && Number(h.port || 22) === Number(it.port || 22))) continue;
          hosts.push({
            id: 'cfg_' + Date.now() + '_' + added,
            name: it.alias,
            group: '~/.ssh/config',
            host: it.hostName,
            port: it.port || 22,
            user: it.user || '',
            authType: 'local',
            identityPath: it.identityFile || '',
          });
          added++;
        }
        await saveHosts();
        renderHostList();
        ctx.host?.toast?.(zh ? `已导入 ${added} 台主机` : `Imported ${added} hosts`);
      } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
    };

    vaultBtn.onclick = async () => {
      if (isEncrypted) {
        if (!window.confirm(zh ? '立即锁定主机保险库？锁定后需重新输入主密码才能查看或连接。' : 'Lock host vault now?')) return;
        vaultPass = null;
        ctx.openTool('ssh', { reload: true });
        return;
      }
      const p1 = window.prompt(zh ? '设置本地保险库主密码（仅用于当前浏览器 AES-GCM 加密主机与密钥，绝不上传）：' : 'Set local master password (AES-GCM in this browser only):');
      if (!p1) return;
      const p2 = window.prompt(zh ? '再次确认主密码：' : 'Confirm master password:');
      if (p1 !== p2) return ctx.host?.toast?.(zh ? '两次密码不一致' : 'Passwords do not match', 'warn');
      vaultPass = p1;
      isEncrypted = true;
      await saveHosts();
      await savePasswords();
      vaultBtn.textContent = zh ? '🔒 已加密' : '🔒 Encrypted';
      ctx.host?.toast?.(zh ? '已使用 AES-GCM 加密本地主机与密码保险库' : 'Host & password vault encrypted locally');
    };

    fontMinus.onclick = () => {
      termFontSize = Math.max(10, termFontSize - 1);
      for (const s of sessions) { s.term.options.fontSize = termFontSize; safeFitAndResize(s); }
    };
    fontPlus.onclick = () => {
      termFontSize = Math.min(22, termFontSize + 1);
      for (const s of sessions) { s.term.options.fontSize = termFontSize; safeFitAndResize(s); }
    };
    reconnBtn.onclick = () => {
      const s = sessions.find(x => x.id === activeSid);
      if (s) {
        if (s.reconnTimer) { clearTimeout(s.reconnTimer); s.reconnTimer = null; }
        s.reconnAttempts = 0;
        connectSocket(s);
      }
    };
    pasteBtn.onclick = () => {
      const s = sessions.find(x => x.id === activeSid);
      if (s) pasteToTerm(s.term);
    };
    sendSnipBtn.onclick = () => {
      const s = sessions.find(x => x.id === activeSid);
      if (s?.ws && s.ws.readyState === 1 && snipSel.value) {
        s.ws.send(JSON.stringify({ t: 'i', d: snipSel.value + '\n' }));
        s.term.focus();
      }
    };

    const pingOpenSessions = () => {
      const cur = sessions.find(x => x.id === activeSid);
      if (cur) requestAnimationFrame(() => safeFitAndResize(cur));
      const now = Date.now();
      for (const s of sessions) {
        if (s.ws && s.ws.readyState === 1) {
          // Restart the heartbeat deadline from the moment the page is
          // visible again, so time spent hidden/throttled never counts.
          s.pingSentAt = now;
          try { s.ws.send(JSON.stringify({ t: 'ping', ts: now })); } catch {}
        } else if (autoReconnect && !s.manualClose && !s.cleanExit && s.status === 'err' && !s.reconnTimer) {
          // Back in the foreground / back online with a dropped session:
          // reconnect now instead of waiting out the backoff timer (which
          // was throttled while hidden anyway).
          s.reconnAttempts = 0;
          connectSocket(s, { isAuto: true });
        }
      }
    };
    const onToolActive = e => { if (e?.detail?.toolId === 'ssh') pingOpenSessions(); };
    const onVisChange = () => { if (!document.hidden) pingOpenSessions(); };
    const onOnline = () => pingOpenSessions();
    window.addEventListener('webide:tool-active', onToolActive);
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('online', onOnline);

    ctx.onUnmount(() => {
      window.removeEventListener('webide:tool-active', onToolActive);
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('online', onOnline);
      for (const s of [...sessions]) {
        s.manualClose = true;
        if (s.pingTimer) clearInterval(s.pingTimer);
        if (s.reconnTimer) clearTimeout(s.reconnTimer);
        if (s.resizeTimer) clearTimeout(s.resizeTimer);
        if (s.stableTimer) clearTimeout(s.stableTimer);
        try { s.ro?.disconnect(); } catch {}
        try { s.ws?.close(); } catch {}
        try { s.term?.dispose(); } catch {}
      }
    });

    renderHostList();
    renderPasswordList();
    renderTabs();
  };

  function renderUnlockGate(root, ctx, rawVault, zh, el) {
    const card = el('div', 'tb-card');
    card.style.maxWidth = '440px';
    const inp = el('input', 'tb-inp');
    inp.type = 'password';
    inp.placeholder = zh ? '输入本地保险库主密码…' : 'Enter vault master password…';
    const btn = el('button', 'tb-btn sm', zh ? '解锁主机簿' : 'Unlock Vault');
    const resetBtn = el('button', 'tb-btn danger sm', zh ? '清空重置' : 'Reset');
    const err = el('div', 'tb-lbl', '');
    err.style.color = 'var(--err)';

    const unlock = async () => {
      try {
        await decryptHosts(rawVault, inp.value);
        vaultPass = inp.value;
        ctx.openTool('ssh', { reload: true });
      } catch {
        err.textContent = zh ? '主密码错误' : 'Incorrect master password';
      }
    };
    btn.onclick = unlock;
    inp.onkeydown = e => { if (e.key === 'Enter') unlock(); };
    resetBtn.onclick = () => {
      if (!window.confirm(zh ? '确定清空本地保存的加密 SSH 主机与快捷密码？不可恢复。' : 'Clear encrypted local SSH hosts & passwords?')) return;
      localStorage.removeItem(VAULT_KEY);
      localStorage.removeItem(PW_VAULT_KEY);
      vaultPass = null;
      ctx.openTool('ssh', { reload: true });
    };
    card.append(
      el('div', 'tb-head-title', zh ? '🔒 SSH 主机保险库已锁定' : '🔒 SSH Host Vault Locked'),
      el('div', 'tb-lbl', zh ? '主机信息与私钥均经 AES-GCM 加密保存在当前浏览器本地' : 'Hosts & keys are encrypted locally in this browser'),
      inp, err,
      (() => { const r = el('div', 'tb-row'); r.append(btn, resetBtn); return r; })()
    );
    root.replaceChildren(card);
  }

  async function renderOnboarding(root, ctx, zh, el, copyText) {
    const os = detectOS();
    const origin = location.origin;
    const wrap = el('div', 'ssh-onboard');

    if (!window.isSecureContext) {
      const pnaCard = el('div', 'tb-card');
      pnaCard.style.borderColor = 'var(--warn, #e5a93c)';
      const pnaTitle = el('div', 'tb-head-title', zh ? '⚠ 当前网页不是 HTTPS 安全上下文' : '⚠ Non-HTTPS Origin Detected');
      const pnaMsg = el('div', 'tb-lbl', zh
        ? '现代 Chrome / Edge 在非 HTTPS 页面（例如直接用 http://<VPS-IP> 打开）向本机 http://127.0.0.1:47399 发起请求时，会因 Private Network Access 策略直接拦截并报错 "Failed to fetch"。请为 WebIDE 配置 HTTPS 域名，或通过 localhost / SSH 端口转发访问后再配对。'
        : 'Modern Chrome/Edge blocks requests from non-HTTPS origins to 127.0.0.1 (Private Network Access → "Failed to fetch"). Serve WebIDE over HTTPS or open it via localhost.');
      pnaMsg.style.whiteSpace = 'normal';
      pnaMsg.style.lineHeight = '1.5';
      pnaCard.append(pnaTitle, pnaMsg);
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

    // Auto-probe localhost:47399 so if user already ran the script, pairing is 1-click
    let detectedBase = 'http://127.0.0.1:47399';
    const probeCard = el('div', 'tb-card');
    probeCard.hidden = true;
    const probeTitle = el('div', 'tb-head-title', zh ? '● 检测到本机 SSH 桥接服务已运行' : '● Local SSH Bridge Detected');
    const probeTok = el('input', 'tb-inp tb-mono');
    probeTok.placeholder = zh ? '粘贴终端显示的 Pairing token…' : 'Paste Pairing token from terminal…';
    const probeBtn = el('button', 'tb-btn sm', zh ? '立即配对' : 'Pair Now');
    const probeRow = el('div', 'tb-row');
    probeTok.style.flex = '1';
    probeRow.append(probeTok, probeBtn);
    probeCard.append(probeTitle, probeRow);

    async function probeLocal() {
      for (const cand of ['http://127.0.0.1:47399', 'http://localhost:47399']) {
        try {
          const h = await (await fetch(cand + '/health')).json();
          if (h?.ok && (h.ssh || h.sysTools)) {
            detectedBase = cand;
            probeCard.hidden = false;
            probeTitle.textContent = zh
              ? `● 检测到本机桥接 (${h.native ? 'Native' : 'Node'} · ${cand.replace(/^https?:\/\//, '')})`
              : `● Local Bridge Ready (${h.native ? 'Native' : 'Node'} · ${cand.replace(/^https?:\/\//, '')})`;
            return;
          }
        } catch {}
      }
    }
    const pairDetected = () => ctx.host?.compConnectWith?.(detectedBase, probeTok.value);
    probeBtn.onclick = pairDetected;
    probeTok.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pairDetected(); } };

    const cmd = os === 'win'
      ? `irm ${origin}/companion/install.ps1 | iex`
      : `curl -fsSL ${origin}/companion/install.sh | sh`;

    const startCard = el('div', 'tb-card');
    const desc = el('div', 'tb-lbl', zh
      ? '浏览器无法直接发起 TCP 22 连接。此命令会自动检测本机环境：有 Node.js 仅下载 ~28 KB 脚本，无 Node 则自动下载轻量原生程序，随后自动回跳配对；所有主机名、密钥与流量仅在本地直连 VPS，绝不上云。'
      : 'Browsers cannot open raw TCP 22 sockets. This command auto-detects Node.js (downloads only ~28 KB companion.mjs if present, else a tiny standalone binary) and auto-pairs locally. Zero cloud relay.');
    desc.style.whiteSpace = 'normal';
    desc.style.lineHeight = '1.5';
    const cmdPre = el('pre', 'tb-pre', cmd);
    const actRow = el('div', 'tb-row');
    const cpCmd = el('button', 'tb-btn sm', zh ? '复制智能启动命令' : 'Copy Smart Launch Command');
    cpCmd.onclick = () => copyText(cmd);
    const reProbe = el('button', 'tb-btn sec sm', zh ? '↻ 重新探测本机' : '↻ Re-detect');
    reProbe.onclick = probeLocal;
    actRow.append(cpCmd, reProbe);
    startCard.append(
      el('div', 'tb-head-title', zh ? '一步启用本地 Web SSH（自动探测 Node / 免 Node 兜底）' : 'One-Step Local Web SSH (Auto-Detect Node)'),
      desc, cmdPre, actRow
    );

    // Manual download links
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
    dlCard.append(el('div', 'tb-lbl', zh ? '手动下载（适合离线或自定义端口）' : 'Manual Downloads'), dlRow);

    // Manual pair form
    const pairCard = el('div', 'tb-card');
    const pRow = el('div', 'tb-row');
    const urlInp = el('input', 'tb-inp tb-mono'); urlInp.value = 'http://127.0.0.1:47399'; urlInp.style.width = '200px';
    const tokInp = el('input', 'tb-inp tb-mono'); tokInp.placeholder = 'Pairing token'; tokInp.style.flex = '1';
    const connBtn = el('button', 'tb-btn sm', zh ? '连接' : 'Connect');
    const pairManual = () => ctx.host?.compConnectWith?.(urlInp.value, tokInp.value);
    connBtn.onclick = pairManual;
    tokInp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pairManual(); } };
    pRow.append(urlInp, tokInp, connBtn);
    pairCard.append(el('div', 'tb-lbl', zh ? '手动配对连接' : 'Manual Pair'), pRow);

    wrap.append(probeCard, startCard, dlCard, pairCard);
    root.replaceChildren(wrap);
    probeLocal();
  }
})();
