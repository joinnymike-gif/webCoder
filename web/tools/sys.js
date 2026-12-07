/* WebIDE Developer Toolbox — 9 Local Companion System Tools (Tier B) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const TK = window.WebIDEToolkit;

  // ---------- 1. System Monitor ----------
  M.sysmon = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: '系统全维监控', toolNameEn: 'System Monitor' })) return;
    const zh = ctx.isZh();
    const { el, formatBytes } = ctx;

    const bar = el('div', 'tb-row');
    const hostBadge = el('span', 'tb-badge ok');
    const refBtn = el('button', 'tb-btn sec sm', zh ? '立即刷新' : 'Refresh');
    const autoChk = el('input'); autoChk.type = 'checkbox'; autoChk.checked = true;
    const autoLbl = el('label', 'tb-row'); autoLbl.style.fontSize = '12px';
    autoLbl.append(autoChk, el('span', '', zh ? '每 3 秒自动刷新' : 'Auto 3s'));
    bar.append(hostBadge, autoLbl, el('span', 'sp'), refBtn);

    const kpis = el('div', 'tb-grid3');
    const disksTbl = el('table', 'tb-table'); const disksBody = el('tbody'); disksTbl.append(disksBody);
    const procTbl = el('table', 'tb-table'); const procBody = el('tbody'); procTbl.append(procBody);

    root.append(bar, kpis, el('div', 'tb-lbl', zh ? '磁盘分区' : 'Disk Partitions'), disksTbl, el('div', 'tb-lbl', zh ? 'Top 进程 (按 CPU)' : 'Top Processes'), procTbl);

    let timer = null;
    async function refresh() {
      try {
        const d = await ctx.host.compApi('/sys/metrics');
        const upH = Math.floor(d.uptimeSec / 3600), upM = Math.floor((d.uptimeSec % 3600) / 60);
        hostBadge.textContent = `${d.hostname} · ${d.platform}/${d.arch} · up ${upH}h${upM}m`;

        const memPct = d.memTotal ? Math.round((d.memUsed / d.memTotal) * 100) : 0;
        const kpiCard = (v, k) => { const c = el('div', 'tb-kpi'); c.append(el('div', 'tb-kpi-v', v), el('div', 'tb-kpi-k', k)); return c; };
        kpis.replaceChildren(
          kpiCard(`${d.cpuCores} Cores`, d.cpuModel),
          kpiCard(d.loadavg.map(x => x.toFixed(2)).join(' / '), zh ? '平均负载 (1/5/15m)' : 'Load Avg (1/5/15m)'),
          kpiCard(`${memPct}%`, `${formatBytes(d.memUsed)} / ${formatBytes(d.memTotal)}`)
        );

        disksBody.replaceChildren(...(d.disks || []).map(dk => {
          const tr = el('tr');
          tr.append(el('td', 'tb-mono', dk.mount), el('td', 'tb-mono', dk.cap), el('td', 'tb-mono', `${formatBytes(dk.usedKB * 1024)} / ${formatBytes(dk.sizeKB * 1024)}`));
          return tr;
        }));
        procBody.replaceChildren(...(d.processes || []).map(p => {
          const tr = el('tr');
          tr.append(el('td', 'tb-mono', String(p.pid)), el('td', 'tb-mono', `${p.cpu}%`), el('td', 'tb-mono', `${p.mem}%`), el('td', 'tb-mono', p.cmd));
          return tr;
        }));
      } catch (e) { hostBadge.className = 'tb-badge err'; hostBadge.textContent = e.message; }
    }

    const startPoll = () => { clearInterval(timer); if (autoChk.checked) timer = setInterval(refresh, 3000); };
    autoChk.onchange = startPoll;
    refBtn.onclick = refresh;
    ctx.onUnmount(() => clearInterval(timer));
    refresh();
    startPoll();
  };

  // ---------- 2. Port & Process Manager ----------
  M.ports = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: '端口进程管理', toolNameEn: 'Port Manager' })) return;
    const zh = ctx.isZh();
    const { el } = ctx;
    let rows = [], q = '';

    const bar = el('div', 'tb-row');
    const qInp = el('input', 'tb-inp'); qInp.style.flex = '1'; qInp.placeholder = zh ? '筛选端口 / PID / 进程名…' : 'Filter port, PID, or process…';
    const refBtn = el('button', 'tb-btn sm', zh ? '扫描端口' : 'Scan Ports');
    bar.append(qInp, refBtn);

    const tbl = el('table', 'tb-table');
    const thead = el('thead');
    const htr = el('tr');
    for (const h of [zh ? '端口' : 'Port', 'PID', zh ? '进程' : 'Process', zh ? '地址' : 'Address', zh ? '操作' : 'Actions']) htr.append(el('th', '', h));
    thead.append(htr);
    const tbody = el('tbody');
    tbl.append(thead, tbody);
    root.append(bar, tbl);

    function renderRows() {
      const needle = q.trim().toLowerCase();
      const hits = rows.filter(r => !needle || `${r.port} ${r.pid} ${r.process} ${r.address}`.toLowerCase().includes(needle));
      tbody.replaceChildren(...hits.map(r => {
        const tr = el('tr');
        const openA = el('a', 'tb-btn sec sm', `:${r.port}`);
        openA.href = `http://localhost:${r.port}`; openA.target = '_blank'; openA.rel = 'noopener noreferrer'; openA.style.textDecoration = 'none';
        const killBtn = el('button', 'tb-btn danger sm', zh ? '终止' : 'Kill');
        killBtn.onclick = async () => {
          if (!window.confirm(zh ? `确定向 PID ${r.pid} (${r.process}) 发送 SIGTERM？` : `Send SIGTERM to PID ${r.pid} (${r.process})?`)) return;
          try {
            await ctx.host.compApi('/sys/kill', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pid: r.pid, signal: 'SIGTERM' }) });
            ctx.host.toast(`Sent SIGTERM to ${r.pid}`);
            setTimeout(scan, 400);
          } catch (e) { ctx.host.toast(e.message, 'warn'); }
        };
        const actTd = el('td');
        const actRow = el('div', 'tb-row'); actRow.append(openA, killBtn);
        actTd.append(actRow);
        tr.append(el('td', 'tb-mono', String(r.port)), el('td', 'tb-mono', String(r.pid)), el('td', '', r.process), el('td', 'tb-mono', `${r.address} (${r.ipVersion})`), actTd);
        return tr;
      }));
    }

    async function scan() {
      try { const d = await ctx.host.compApi('/sys/ports'); rows = d.ports || []; renderRows(); }
      catch (e) { ctx.host.toast(e.message, 'warn'); }
    }
    qInp.oninput = () => { q = qInp.value; renderRows(); };
    refBtn.onclick = scan;
    scan();
  };

  // ---------- 3. Local Services (Brew & Docker) ----------
  M.services = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: '本地服务管理', toolNameEn: 'Local Services' })) return;
    const zh = ctx.isZh();
    const { el } = ctx;

    const bar = el('div', 'tb-row');
    const refBtn = el('button', 'tb-btn sm', zh ? '刷新服务列表' : 'Refresh Services');
    bar.append(refBtn);
    const box = el('div', 'tb-col');
    root.append(bar, box);

    async function act(kind, name, action) {
      try {
        const r = await ctx.host.compApi('/sys/services/action', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind, name, action }),
        });
        ctx.host.toast(r.code === 0 ? `${kind} ${name}: ${action} OK` : (r.stderr || 'Failed'), r.code === 0 ? 'info' : 'warn');
        refresh();
      } catch (e) { ctx.host.toast(e.message, 'warn'); }
    }

    async function refresh() {
      box.replaceChildren(el('div', 'tb-lbl', zh ? '扫描中…' : 'Scanning…'));
      try {
        const d = await ctx.host.compApi('/sys/services');
        const cards = [];

        const makeSec = (title, available, items, kind) => {
          const c = el('div', 'tb-card');
          c.append(el('div', 'tb-lbl', `${title} (${available ? items.length : (zh ? '未安装/未运行' : 'Unavailable')})`));
          if (!available) return c;
          const tbl = el('table', 'tb-table'); const tb = el('tbody'); tbl.append(tb);
          for (const it of items) {
            const tr = el('tr');
            const st = kind === 'brew' ? it.status : `${it.state} (${it.status})`;
            const acts = el('div', 'tb-row');
            for (const a of ['start', 'stop', 'restart']) {
              const b = el('button', 'tb-btn sec sm', a);
              b.onclick = () => act(kind, it.name, a);
              acts.append(b);
            }
            const td = el('td'); td.append(acts);
            tr.append(el('td', 'tb-mono', it.name), el('td', '', st), td);
            tb.append(tr);
          }
          c.append(tbl);
          return c;
        };

        cards.push(makeSec('Homebrew Services', d.brew?.available, d.brew?.items || [], 'brew'));
        cards.push(makeSec('Docker Containers', d.docker?.available, d.docker?.items || [], 'docker'));
        box.replaceChildren(...cards);
      } catch (e) { box.replaceChildren(el('div', 'tb-card', e.message)); }
    }
    refBtn.onclick = refresh;
    refresh();
  };

  // ---------- 4. Disk Lens ----------
  M.disklens = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: '磁盘空间透视', toolNameEn: 'Disk Lens' })) return;
    const zh = ctx.isZh();
    const { el, formatBytes } = ctx;

    const bar = el('div', 'tb-row');
    const pathInp = el('input', 'tb-inp tb-mono'); pathInp.style.flex = '1'; pathInp.value = ctx.host?.getComp?.()?.root || '';
    const upBtn = el('button', 'tb-btn sec sm', zh ? '↑ 上级' : '↑ Up');
    const scanBtn = el('button', 'tb-btn sm', zh ? '分析占用' : 'Analyze');
    const totBadge = el('span', 'tb-badge');
    bar.append(pathInp, upBtn, scanBtn, totBadge);

    const list = el('div', 'tb-col');
    root.append(bar, list);

    let parentPath = null;
    async function scan(p) {
      list.replaceChildren(el('div', 'tb-lbl', zh ? '正在扫描目录体积…' : 'Scanning directory…'));
      try {
        const d = await ctx.host.compApi('/sys/disk-lens?path=' + encodeURIComponent(p || ''));
        pathInp.value = d.path;
        parentPath = d.parent;
        upBtn.disabled = !parentPath;
        totBadge.textContent = formatBytes(d.totalBytes);
        const maxB = Math.max(1, d.items[0]?.bytes || 1);
        list.replaceChildren(...d.items.map(it => {
          const row = el('div', 'tb-card'); row.style.padding = '8px 12px';
          const top = el('div', 'tb-row');
          const nameBtn = el('button', 'tb-btn sec sm', `${it.dir ? '📁 ' : '📄 '}${it.name}`);
          nameBtn.disabled = !it.dir;
          if (it.dir) nameBtn.onclick = () => scan(it.path);
          const pct = d.totalBytes ? ((it.bytes / d.totalBytes) * 100).toFixed(1) : '0.0';
          top.append(nameBtn, el('span', 'sp'), el('span', 'tb-mono', `${formatBytes(it.bytes)} (${pct}%)${it.truncated ? '+' : ''}`));
          const track = el('div', 'tb-bar-track');
          const fill = el('div', 'tb-bar-fill');
          fill.style.width = `${Math.max(2, Math.round((it.bytes / maxB) * 100))}%`;
          track.append(fill);
          row.append(top, track);
          return row;
        }));
      } catch (e) { list.replaceChildren(el('div', 'tb-card', e.message)); }
    }
    upBtn.onclick = () => { if (parentPath) scan(parentPath); };
    scanBtn.onclick = () => scan(pathInp.value.trim());
    scan(pathInp.value);
  };

  // ---------- 5. SSH & Cloudflare Tunnel Manager ----------
  M.tunnels = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: 'SSH / CF 内网穿透', toolNameEn: 'Tunnel Manager' })) return;
    const zh = ctx.isZh();
    const { el } = ctx;

    const form = el('div', 'tb-card');
    const row = el('div', 'tb-row');
    const kindSel = el('select', 'tb-sel'); kindSel.style.width = '140px';
    kindSel.append(el('option', '', 'cloudflared'), el('option', '', 'ssh'));
    const modeSel = el('select', 'tb-sel'); modeSel.style.width = '80px'; modeSel.hidden = true;
    for (const m of ['-L', '-R', '-D']) modeSel.append(el('option', '', m));
    const specInp = el('input', 'tb-inp tb-mono'); specInp.style.flex = '1'; specInp.value = 'http://127.0.0.1:47321';
    const hostInp = el('input', 'tb-inp tb-mono'); hostInp.style.width = '170px'; hostInp.placeholder = 'user@host'; hostInp.hidden = true;
    const startBtn = el('button', 'tb-btn sm', zh ? '启动隧道' : 'Start Tunnel');
    const refBtn = el('button', 'tb-btn sec sm', zh ? '刷新' : 'Refresh');
    row.append(kindSel, modeSel, specInp, hostInp, startBtn, refBtn);
    form.append(el('div', 'tb-lbl', zh ? '新建隧道（Cloudflare Quick Tunnel 或 SSH 端口转发）' : 'New Tunnel (Cloudflare Quick Tunnel or SSH)'), row);

    const list = el('div', 'tb-col');
    root.append(form, list);

    kindSel.onchange = () => {
      const ssh = kindSel.value === 'ssh';
      modeSel.hidden = !ssh; hostInp.hidden = !ssh;
      specInp.value = ssh ? '8080:127.0.0.1:3000' : 'http://127.0.0.1:47321';
    };

    async function refresh() {
      try {
        const d = await ctx.host.compApi('/sys/tunnels');
        list.replaceChildren(...(d.tunnels || []).map(t => {
          const c = el('div', 'tb-card');
          const top = el('div', 'tb-row');
          top.append(el('span', 'tb-badge ' + (t.status === 'running' ? 'ok' : ''), t.status), el('strong', 'tb-mono', t.label), el('span', 'sp'));
          if (t.publicUrl) {
            const a = el('a', 'tb-btn sec sm', t.publicUrl); a.href = t.publicUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.textDecoration = 'none';
            top.append(a);
          }
          const stopB = el('button', 'tb-btn danger sm', zh ? '停止' : 'Stop');
          stopB.onclick = async () => { await ctx.host.compApi('/sys/tunnels/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: t.id }) }); refresh(); };
          top.append(stopB);
          c.append(top);
          if (t.logs?.length) c.append(el('pre', 'tb-pre', t.logs.slice(-10).join('\n')));
          return c;
        }));
      } catch (e) { list.replaceChildren(el('div', 'tb-card', e.message)); }
    }

    startBtn.onclick = async () => {
      try {
        const body = kindSel.value === 'ssh'
          ? { kind: 'ssh', mode: modeSel.value, spec: specInp.value.trim(), host: hostInp.value.trim() }
          : { kind: 'cloudflared', localUrl: specInp.value.trim() };
        await ctx.host.compApi('/sys/tunnels/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        setTimeout(refresh, 700);
      } catch (e) { ctx.host.toast(e.message, 'warn'); }
    };
    refBtn.onclick = refresh;
    refresh();
  };

  // ---------- 6. LAN Quick Share (with QR + PIN) ----------
  M.lanshare = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: '局域网扫码快传', toolNameEn: 'LAN Quick Share' })) return;
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const bar = el('div', 'tb-row');
    const togBtn = el('button', 'tb-btn sm', '');
    const refBtn = el('button', 'tb-btn sec sm', zh ? '刷新消息/文件' : 'Refresh');
    const urlBadge = el('span', 'tb-badge');
    const pinBadge = el('span', 'tb-badge ok');
    bar.append(togBtn, refBtn, urlBadge, pinBadge);

    const grid = el('div', 'tb-grid2');
    const qrCanvas = el('canvas'); qrCanvas.style.borderRadius = '10px'; qrCanvas.style.background = '#fff'; qrCanvas.style.justifySelf = 'center';
    const sendCard = el('div', 'tb-card');
    const txtTa = el('textarea', 'tb-ta'); txtTa.style.minHeight = '90px'; txtTa.placeholder = zh ? '发送文字到手机端…' : 'Send text to mobile…';
    const sendTxtBtn = el('button', 'tb-btn sm', zh ? '发送文字' : 'Send Text');
    const upInp = el('input'); upInp.type = 'file';
    sendCard.append(txtTa, (() => { const r = el('div', 'tb-row'); r.append(sendTxtBtn, upInp); return r; })());
    grid.append(qrCanvas, sendCard);

    const listBox = el('div', 'tb-col');
    root.append(bar, grid, listBox);

    let running = false;
    async function ensureQR(url) {
      if (!TK.renderQRCanvas && ctx.host?.loadJs) {
        try { await ctx.host.loadJs('/tools/dev.js'); } catch {}
      }
      if (TK.renderQRCanvas) TK.renderQRCanvas(qrCanvas, url, 190);
    }

    async function refresh() {
      try {
        const d = await ctx.host.compApi('/sys/lan-share');
        running = !!d.running;
        togBtn.textContent = running ? (zh ? '停止快传服务' : 'Stop LAN Share') : (zh ? '启动局域网快传' : 'Start LAN Share');
        togBtn.className = running ? 'tb-btn danger sm' : 'tb-btn sm';
        grid.hidden = !running;
        urlBadge.textContent = running ? d.url : (zh ? '未启动' : 'Stopped');
        urlBadge.style.cursor = running ? 'pointer' : 'default';
        urlBadge.onclick = () => running && copyText(d.url);
        pinBadge.hidden = !running;
        pinBadge.textContent = running ? `PIN: ${d.pin}` : '';
        if (running) ensureQR(d.url);

        const nodes = [];
        for (const f of d.files || []) {
          const r = el('div', 'tb-card');
          const row = el('div', 'tb-row');
          const dl = el('button', 'tb-btn sec sm', zh ? '下载文件' : 'Download');
          dl.onclick = async () => {
            const resp = await ctx.host.compFetch('/sys/lan-share/download/' + encodeURIComponent(f.id));
            ctx.downloadBlob(await resp.blob(), f.name);
          };
          row.append(el('span', 'tb-mono', `${f.name} (${ctx.formatBytes(f.size)})`), el('span', 'sp'), dl);
          r.append(row);
          nodes.push(r);
        }
        for (const t of d.texts || []) {
          const r = el('div', 'tb-card');
          const row = el('div', 'tb-row');
          const cp = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy');
          cp.onclick = () => copyText(t.text);
          row.append(el('span', 'tb-badge', `${t.from} · ${t.at}`), el('span', 'sp'), cp);
          r.append(row, el('pre', 'tb-pre', t.text));
          nodes.push(r);
        }
        listBox.replaceChildren(...nodes);
      } catch (e) { ctx.host.toast(e.message, 'warn'); }
    }

    togBtn.onclick = async () => {
      await ctx.host.compApi(running ? '/sys/lan-share/stop' : '/sys/lan-share/start', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: zh ? 'zh' : 'en' }),
      });
      refresh();
    };
    sendTxtBtn.onclick = async () => {
      if (!txtTa.value.trim()) return;
      await ctx.host.compApi('/sys/lan-share/text', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: txtTa.value }) });
      txtTa.value = ''; refresh();
    };
    upInp.onchange = async () => {
      const f = upInp.files?.[0]; if (!f) return;
      const u8 = new Uint8Array(await f.arrayBuffer());
      let bin = '';
      for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
      await ctx.host.compApi('/sys/lan-share/file', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: f.name, content: btoa(bin) }) });
      upInp.value = ''; refresh();
    };
    refBtn.onclick = refresh;
    refresh();
  };

  // ---------- 7. Allowlisted Dev Cache Cleaner ----------
  M.cacheclean = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: '开发缓存清理', toolNameEn: 'Cache Cleaner' })) return;
    const zh = ctx.isZh();
    const { el, formatBytes } = ctx;

    const bar = el('div', 'tb-row');
    const scanBtn = el('button', 'tb-btn sec sm', zh ? '重新扫描' : 'Rescan');
    const cleanBtn = el('button', 'tb-btn danger sm', zh ? '清理所选缓存' : 'Clean Selected');
    const totBadge = el('span', 'tb-badge');
    bar.append(scanBtn, cleanBtn, totBadge);

    const tbl = el('table', 'tb-table'); const tbody = el('tbody'); tbl.append(tbody);
    root.append(bar, tbl);

    let items = [];
    const checked = new Set();

    async function scan() {
      const d = await ctx.host.compApi('/sys/caches');
      items = d.caches || [];
      let total = 0;
      tbody.replaceChildren(...items.map(c => {
        if (c.exists) total += c.bytes;
        const tr = el('tr');
        const cb = el('input'); cb.type = 'checkbox'; cb.disabled = !c.exists || c.bytes === 0;
        cb.checked = checked.has(c.id);
        cb.onchange = () => { if (cb.checked) checked.add(c.id); else checked.delete(c.id); };
        tr.append(
          (() => { const td = el('td'); td.append(cb); return td; })(),
          el('td', '', c.name),
          el('td', 'tb-mono', c.path),
          el('td', 'tb-mono', c.exists ? formatBytes(c.bytes) : (zh ? '不存在' : 'Missing'))
        );
        return tr;
      }));
      totBadge.textContent = (zh ? '总计: ' : 'Total: ') + formatBytes(total);
    }

    cleanBtn.onclick = async () => {
      if (!checked.size) return;
      if (!window.confirm(zh ? `确认删除已选 ${checked.size} 项白名单缓存目录内的文件？` : `Clean ${checked.size} selected dev cache directories?`)) return;
      const r = await ctx.host.compApi('/sys/caches/clean', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: [...checked] }) });
      ctx.host.toast(`Cleaned: ${(r.cleaned || []).join(', ')}`);
      checked.clear();
      scan();
    };
    scanBtn.onclick = scan;
    scan();
  };

  // ---------- 8. Hosts Profile Manager ----------
  const HOSTS_KEY = 'webide.toolbox.hosts.v1';

  M.hosts = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: 'Hosts 分组切换', toolNameEn: 'Hosts Manager' })) return;
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    let profiles = [];
    try { profiles = JSON.parse(localStorage.getItem(HOSTS_KEY) || '[]'); } catch {}
    if (!Array.isArray(profiles) || !profiles.length) {
      profiles = [{ id: 'dev', name: 'Local Dev', enabled: false, content: '127.0.0.1 api.local.test\n127.0.0.1 web.local.test' }];
    }
    const saveProfiles = () => { try { localStorage.setItem(HOSTS_KEY, JSON.stringify(profiles)); } catch {} };

    const bar = el('div', 'tb-row');
    const pathBadge = el('span', 'tb-badge');
    const addBtn = el('button', 'tb-btn sec sm', zh ? '+ 新增分组' : '+ Profile');
    const applyBtn = el('button', 'tb-btn sm', zh ? '应用到系统 hosts' : 'Apply to /etc/hosts');
    const sudoBtn = el('button', 'tb-btn sec sm', zh ? '复制 sudo 写入命令' : 'Copy sudo tee');
    bar.append(pathBadge, addBtn, applyBtn, sudoBtn);

    const grid = el('div', 'tb-grid2');
    const profBox = el('div', 'tb-col');
    const sysTa = el('textarea', 'tb-ta tall'); sysTa.readOnly = true;
    grid.append(profBox, (() => { const d = el('div', 'tb-col'); d.append(el('div', 'tb-lbl', zh ? '当前系统 hosts 内容' : 'Current System Hosts'), sysTa); return d; })());
    root.append(bar, grid);

    const START_MARK = '# >>> WebIDE Profiles';
    const END_MARK = '# <<< WebIDE Profiles';

    function synthesize() {
      const base = sysTa.value.replace(new RegExp(`${START_MARK}[\\s\\S]*?${END_MARK}\\n?`, 'g'), '').trimEnd();
      const blocks = profiles.filter(p => p.enabled).map(p => `# [${p.name}]\n${p.content}`).join('\n');
      return blocks ? `${base}\n\n${START_MARK}\n${blocks}\n${END_MARK}\n` : `${base}\n`;
    }

    function renderProfiles() {
      profBox.replaceChildren(...profiles.map(p => {
        const c = el('div', 'tb-card');
        const head = el('div', 'tb-row');
        const cb = el('input'); cb.type = 'checkbox'; cb.checked = p.enabled;
        cb.onchange = () => { p.enabled = cb.checked; saveProfiles(); };
        const del = el('button', 'tb-btn danger sm', zh ? '删' : 'Del');
        del.onclick = () => { profiles = profiles.filter(x => x.id !== p.id); saveProfiles(); renderProfiles(); };
        head.append(cb, el('strong', '', p.name), el('span', 'sp'), del);
        const ta = el('textarea', 'tb-ta'); ta.style.minHeight = '80px'; ta.value = p.content;
        ta.oninput = () => { p.content = ta.value; saveProfiles(); };
        c.append(head, ta);
        return c;
      }));
    }

    let hostsPath = '/etc/hosts';
    async function loadSys() {
      const d = await ctx.host.compApi('/sys/hosts');
      hostsPath = d.path;
      sysTa.value = d.content || '';
      pathBadge.textContent = `${d.path} (${d.writable ? (zh ? '可写' : 'writable') : (zh ? '只读需 sudo' : 'read-only')})`;
    }

    addBtn.onclick = () => {
      const name = window.prompt(zh ? '分组名称：' : 'Profile name:', 'Staging');
      if (!name) return;
      profiles.push({ id: 'p_' + Date.now(), name, enabled: true, content: '127.0.0.1 staging.local' });
      saveProfiles(); renderProfiles();
    };
    applyBtn.onclick = async () => {
      const next = synthesize();
      try {
        await ctx.host.compApi('/sys/hosts/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: next }) });
        ctx.host.toast(zh ? 'Hosts 已更新' : 'Hosts applied');
        loadSys();
      } catch (e) { ctx.host.toast(e.message, 'warn'); }
    };
    sudoBtn.onclick = () => {
      const next = synthesize();
      copyText(`cat << 'EOF' | sudo tee ${hostsPath} > /dev/null\n${next}EOF`, zh ? '已复制 sudo tee 命令' : 'Copied sudo tee command');
    };

    renderProfiles();
    loadSys();
  };

  // ---------- 9. Brew & Global npm Updater ----------
  M.updater = function (root, ctx) {
    if (!ctx.renderCompanionGate(root, { toolNameZh: 'Brew / npm 更新检查', toolNameEn: 'Package Updater' })) return;
    const zh = ctx.isZh();
    const { el } = ctx;

    const bar = el('div', 'tb-row');
    const scanBtn = el('button', 'tb-btn sm', zh ? '检查可用更新' : 'Check Outdated');
    bar.append(scanBtn);
    const outBox = el('div', 'tb-col');
    const logPre = el('pre', 'tb-pre'); logPre.hidden = true;
    root.append(bar, outBox, logPre);

    async function upgrade(kind, name) {
      logPre.hidden = false;
      logPre.textContent = `Upgrading ${name} (${kind})…`;
      const r = await ctx.host.compApi('/sys/updates/upgrade', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, name }) });
      logPre.textContent = (r.stdout || '') + '\n' + (r.stderr || '');
      scan();
    }

    async function scan() {
      outBox.replaceChildren(el('div', 'tb-lbl', zh ? '正在检查 Homebrew 与全局 npm…' : 'Checking Homebrew & global npm…'));
      try {
        const d = await ctx.host.compApi('/sys/updates');
        const cards = [];
        const makeCard = (title, kind, items) => {
          const c = el('div', 'tb-card');
          c.append(el('div', 'tb-lbl', `${title} (${items.length})`));
          if (!items.length) { c.append(el('div', 'tb-lbl', zh ? '全部已是最新版本 ✓' : 'All up to date ✓')); return c; }
          const tbl = el('table', 'tb-table'); const tb = el('tbody'); tbl.append(tb);
          for (const it of items) {
            const tr = el('tr');
            const b = el('button', 'tb-btn sm', zh ? '升级' : 'Upgrade');
            b.onclick = () => upgrade(kind, it.name);
            const td = el('td'); td.append(b);
            tr.append(el('td', 'tb-mono', it.name), el('td', 'tb-mono', `${it.current} → ${it.latest}`), td);
            tb.append(tr);
          }
          c.append(tbl);
          return c;
        };
        if (d.brew?.available) {
          cards.push(makeCard('Homebrew Formulae', 'brew', d.brew.formulae || []));
          cards.push(makeCard('Homebrew Casks', 'brew', d.brew.casks || []));
        } else {
          cards.push(el('div', 'tb-card', 'Homebrew: unavailable'));
        }
        cards.push(d.npm?.available ? makeCard('npm Global Packages', 'npm', d.npm.packages || []) : el('div', 'tb-card', 'npm global: unavailable'));
        outBox.replaceChildren(...cards);
      } catch (e) { outBox.replaceChildren(el('div', 'tb-card', e.message)); }
    }
    scanBtn.onclick = scan;
    scan();
  };
})();
