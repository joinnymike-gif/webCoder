/* WebIDE Developer Toolbox — Native Browser-Local Productivity Suite (4 Tier A tools)
 * tasks, projects, wiki, timetracking
 * 100% localStorage-persisted, zero cloud, zero external dependencies.
 */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const load = (k, d) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const uid = (p = 'p') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------- 1. Tasks (Inbox / Today / Upcoming / Completed + Priorities + Tags) ----------
  const TASKS_KEY = 'webide.toolbox.tasks.v1';

  M.tasks = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let items = load(TASKS_KEY, [
      { id: uid('t'), title: zh ? '体验本地电子表格公式引擎' : 'Try local spreadsheet formula engine', done: false, pri: 'P1', due: today(), tag: 'office' },
      { id: uid('t'), title: zh ? '用 16 步音序器做一段节拍' : 'Make a beat in Music Studio', done: false, pri: 'P2', due: '', tag: 'creative' },
    ]);
    let view = 'all', q = '';

    const bar = el('div', 'tb-row');
    const views = [['all', zh ? '全部' : 'All'], ['today', zh ? '今天' : 'Today'], ['upcoming', zh ? '待办' : 'Upcoming'], ['done', zh ? '已完成' : 'Completed']];
    const vWrap = el('div', 'tb-row');
    const qInp = el('input', 'tb-inp'); qInp.style.width = '160px'; qInp.placeholder = zh ? '搜索任务…' : 'Search…';
    const expBtn = el('button', 'tb-btn sec sm', 'Markdown');
    bar.append(vWrap, el('span', 'sp'), qInp, expBtn);

    const form = el('div', 'tb-row');
    const titleInp = el('input', 'tb-inp'); titleInp.style.flex = '1'; titleInp.placeholder = zh ? '输入新任务，回车添加…' : 'New task title…';
    const priSel = el('select', 'tb-sel'); priSel.style.width = '76px';
    ['P1', 'P2', 'P3', 'P4'].forEach(p => priSel.append(el('option', '', p)));
    const dueInp = el('input', 'tb-inp'); dueInp.type = 'date'; dueInp.style.width = '140px';
    const tagInp = el('input', 'tb-inp'); tagInp.placeholder = zh ? '标签' : 'Tag'; tagInp.style.width = '90px';
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 添加' : '+ Add');
    form.append(titleInp, priSel, dueInp, tagInp, addBtn);

    const list = el('div', 'tb-col');
    root.append(bar, form, list);

    function render() {
      vWrap.replaceChildren(...views.map(([id, l]) => {
        const b = el('button', 'tb-tab' + (view === id ? ' on' : ''), l);
        b.onclick = () => { view = id; render(); };
        return b;
      }));
      const td = today(), needle = q.trim().toLowerCase();
      const filtered = items.filter(t => {
        if (view === 'today' && t.due !== td) return false;
        if (view === 'upcoming' && t.done) return false;
        if (view === 'done' && !t.done) return false;
        if (needle && !`${t.title} ${t.tag || ''}`.toLowerCase().includes(needle)) return false;
        return true;
      });
      list.replaceChildren(...(filtered.length ? filtered.map(t => {
        const row = el('div', 'tb-card'); row.style.padding = '8px 10px';
        const r = el('div', 'tb-row');
        const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!t.done;
        cb.onchange = () => { t.done = cb.checked; save(TASKS_KEY, items); render(); };
        const txt = el('span', '', t.title); txt.style.flex = '1';
        if (t.done) { txt.style.textDecoration = 'line-through'; txt.style.opacity = '0.55'; }
        const badge = el('span', 'tb-badge ' + (t.pri === 'P1' ? 'err' : t.pri === 'P2' ? 'warn' : ''), t.pri);
        r.append(cb, txt, badge);
        if (t.due) r.append(el('span', 'tb-badge tb-mono', t.due));
        if (t.tag) r.append(el('span', 'tb-badge', '#' + t.tag));
        const del = el('button', 'tb-btn danger sm', '×');
        del.onclick = () => { items = items.filter(x => x.id !== t.id); save(TASKS_KEY, items); render(); };
        r.append(del);
        row.append(r); return row;
      }) : [el('div', 'tb-lbl', zh ? '暂无匹配任务' : 'No matching tasks')]));
    }
    const add = () => {
      if (!titleInp.value.trim()) return;
      items.unshift({ id: uid('t'), title: titleInp.value.trim(), done: false, pri: priSel.value, due: dueInp.value, tag: tagInp.value.trim() });
      titleInp.value = ''; tagInp.value = '';
      save(TASKS_KEY, items); render();
    };
    addBtn.onclick = add;
    titleInp.onkeydown = e => { if (e.key === 'Enter') add(); };
    qInp.oninput = () => { q = qInp.value; render(); };
    expBtn.onclick = () => {
      const md = items.map(t => `- [${t.done ? 'x' : ' '}] **${t.pri}** ${t.title}${t.due ? ` (${t.due})` : ''}${t.tag ? ` #${t.tag}` : ''}`).join('\n');
      downloadBlob(new Blob([md + '\n'], { type: 'text/markdown' }), 'tasks.md');
    };
    render();
  };

  // ---------- 2. Projects (Kanban Board with Move Arrows + Drag-and-Drop) ----------
  const KB_KEY = 'webide.toolbox.projects.v1';

  M.projects = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let state = load(KB_KEY, {
      cols: [
        { id: 'todo', name: zh ? '待处理' : 'To Do' },
        { id: 'doing', name: zh ? '进行中' : 'In Progress' },
        { id: 'review', name: zh ? '待评审' : 'Review' },
        { id: 'done', name: zh ? '已完成' : 'Done' },
      ],
      cards: [
        { id: uid('k'), col: 'todo', title: zh ? '规划本地工具箱路线图' : 'Plan local toolbox roadmap', pri: 'High' },
        { id: uid('k'), col: 'doing', title: zh ? '验证全部 27 款原生工具' : 'Verify all 27 native tools', pri: 'High' },
        { id: uid('k'), col: 'done', title: zh ? '移除第三方 iframe 嵌入' : 'Remove third-party iframe embeds', pri: 'Normal' },
      ],
    });
    const persist = () => save(KB_KEY, state);

    const shell = el('div', 'ss-shell');
    const bar = el('div', 'tb-row');
    const cInp = el('input', 'tb-inp'); cInp.style.width = '240px'; cInp.placeholder = zh ? '新卡片标题…' : 'New card title…';
    const priSel = el('select', 'tb-sel'); priSel.style.width = '96px';
    ['High', 'Normal', 'Low'].forEach(p => priSel.append(el('option', '', p)));
    const addCardBtn = el('button', 'tb-btn sm', zh ? '+ 添加卡片' : '+ Add Card');
    const addColBtn = el('button', 'tb-btn sec sm', zh ? '+ 列' : '+ Column');
    const expBtn = el('button', 'tb-btn sec sm', 'JSON');
    bar.append(cInp, priSel, addCardBtn, addColBtn, el('span', 'sp'), expBtn);

    const board = el('div', 'kb-board');
    shell.append(bar, board);
    root.replaceChildren(shell);

    function render() {
      board.replaceChildren(...state.cols.map((col, ci) => {
        const colEl = el('div', 'kb-col');
        colEl.ondragover = e => { e.preventDefault(); colEl.classList.add('drag'); };
        colEl.ondragleave = () => colEl.classList.remove('drag');
        colEl.ondrop = e => {
          e.preventDefault(); colEl.classList.remove('drag');
          const cid = e.dataTransfer.getData('text/plain');
          const card = state.cards.find(x => x.id === cid);
          if (card) { card.col = col.id; persist(); render(); }
        };
        const cards = state.cards.filter(c => c.col === col.id);
        colEl.append(el('div', 'tb-lbl', `${col.name} (${cards.length})`));
        for (const card of cards) {
          const k = el('div', 'kb-card');
          k.draggable = true;
          k.ondragstart = e => e.dataTransfer.setData('text/plain', card.id);
          k.append(el('strong', '', card.title));
          const foot = el('div', 'tb-row');
          foot.append(el('span', 'tb-badge ' + (card.pri === 'High' ? 'err' : ''), card.pri), el('span', 'sp'));
          if (ci > 0) {
            const left = el('button', 'tb-btn sec sm', '←');
            left.onclick = () => { card.col = state.cols[ci - 1].id; persist(); render(); };
            foot.append(left);
          }
          if (ci < state.cols.length - 1) {
            const right = el('button', 'tb-btn sec sm', '→');
            right.onclick = () => { card.col = state.cols[ci + 1].id; persist(); render(); };
            foot.append(right);
          }
          const del = el('button', 'tb-btn danger sm', '×');
          del.onclick = () => { state.cards = state.cards.filter(x => x.id !== card.id); persist(); render(); };
          foot.append(del);
          k.append(foot);
          colEl.append(k);
        }
        return colEl;
      }));
    }
    addCardBtn.onclick = () => {
      if (!cInp.value.trim()) return;
      state.cards.unshift({ id: uid('k'), col: state.cols[0].id, title: cInp.value.trim(), pri: priSel.value });
      cInp.value = ''; persist(); render();
    };
    cInp.onkeydown = e => { if (e.key === 'Enter') addCardBtn.click(); };
    addColBtn.onclick = () => {
      const n = window.prompt(zh ? '列名：' : 'Column name:');
      if (!n?.trim()) return;
      state.cols.push({ id: uid('col'), name: n.trim() }); persist(); render();
    };
    expBtn.onclick = () => downloadBlob(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), 'kanban.json');
    render();
  };

  // ---------- 3. Wiki (Hierarchical Markdown Pages + [[Links]] + Backlinks) ----------
  const WIKI_KEY = 'webide.toolbox.wiki.v1';

  M.wiki = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let store = load(WIKI_KEY, {
      activeId: 'home',
      pages: [
        { id: 'home', title: zh ? '首页' : 'Home', body: zh ? '# 本地知识库\n\n支持 `[[页面标题]]` 双链，查看 [[架构笔记]]。' : '# Local Wiki\n\nUse `[[Page Title]]` to link pages. See [[Architecture]].' },
        { id: 'arch', title: zh ? '架构笔记' : 'Architecture', body: zh ? '# 架构\n\n所有数据仅存于浏览器本地，返回 [[首页]]。' : '# Architecture\n\nZero-cloud browser-local storage. Back to [[Home]].' },
      ],
    });
    const persist = () => save(WIKI_KEY, store);
    const curPage = () => store.pages.find(p => p.id === store.activeId) || store.pages[0];

    const shell = el('div', 'wk-shell');
    const side = el('aside', 'wdoc-side');
    const newBtn = el('button', 'tb-btn sm', zh ? '+ 新建页面' : '+ New Page');
    const qInp = el('input', 'tb-inp'); qInp.placeholder = zh ? '搜索页面…' : 'Search…';
    const pageList = el('div', 'wdoc-list');
    side.append(newBtn, qInp, pageList);

    const main = el('div', 'wdoc-main');
    const bar = el('div', 'tb-row');
    const tInp = el('input', 'tb-inp'); tInp.style.flex = '1';
    const expBtn = el('button', 'tb-btn sec sm', 'JSON');
    const delBtn = el('button', 'tb-btn danger sm', zh ? '删除' : 'Delete');
    bar.append(tInp, expBtn, delBtn);

    const split = el('div', 'wk-split');
    const ta = el('textarea', 'tb-ta tall');
    const prevPane = el('div', 'tb-card wk-preview');
    const backlinks = el('div', 'tb-lbl');
    split.append(ta, prevPane);
    main.append(bar, split, backlinks);
    shell.append(side, main);
    root.replaceChildren(shell);

    function renderPreview() {
      const p = curPage();
      const escaped = String(p.body || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const frag = document.createDocumentFragment();
      escaped.split('\n').forEach(line => {
        const node = line.startsWith('# ') ? el('h2', '', line.slice(2)) : line.startsWith('## ') ? el('h3', '', line.slice(3)) : el('p', '', '');
        if (node.tagName === 'P') {
          const parts = line.split(/(\[\[[^\]]+\]\])/g);
          parts.forEach(part => {
            const m = /^\[\[([^\]]+)\]\]$/.exec(part);
            if (m) {
              const targetTitle = m[1].trim();
              const link = el('a', 'wk-link', targetTitle);
              link.href = '#';
              link.onclick = (e) => {
                e.preventDefault();
                let hit = store.pages.find(x => x.title.toLowerCase() === targetTitle.toLowerCase());
                if (!hit) { hit = { id: uid('pg'), title: targetTitle, body: `# ${targetTitle}\n` }; store.pages.push(hit); persist(); }
                store.activeId = hit.id; persist(); render();
              };
              node.append(link);
            } else node.append(document.createTextNode(part.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')));
          });
        }
        frag.append(node);
      });
      prevPane.replaceChildren(frag);
      const bl = store.pages.filter(x => x.id !== p.id && x.body.includes(`[[${p.title}]]`));
      backlinks.textContent = bl.length
        ? `${zh ? '反向链接' : 'Backlinks'}: ${bl.map(x => x.title).join(', ')}`
        : (zh ? '反向链接：无' : 'Backlinks: none');
    }
    function render() {
      const q = qInp.value.trim().toLowerCase();
      const hits = store.pages.filter(p => !q || `${p.title} ${p.body}`.toLowerCase().includes(q));
      pageList.replaceChildren(...hits.map(p => {
        const b = el('button', 'wdoc-item-btn' + (p.id === store.activeId ? ' on' : ''), p.title);
        b.onclick = () => { store.activeId = p.id; persist(); render(); };
        return b;
      }));
      const p = curPage();
      tInp.value = p.title;
      ta.value = p.body;
      renderPreview();
    }
    tInp.oninput = () => { curPage().title = tInp.value; persist(); render(); };
    ta.oninput = () => { curPage().body = ta.value; persist(); renderPreview(); };
    qInp.oninput = render;
    newBtn.onclick = () => {
      const n = window.prompt(zh ? '页面标题：' : 'Page title:');
      if (!n?.trim()) return;
      const p = { id: uid('pg'), title: n.trim(), body: `# ${n.trim()}\n` };
      store.pages.push(p); store.activeId = p.id; persist(); render();
    };
    delBtn.onclick = () => {
      if (store.pages.length <= 1) return;
      store.pages = store.pages.filter(x => x.id !== store.activeId);
      store.activeId = store.pages[0].id; persist(); render();
    };
    expBtn.onclick = () => downloadBlob(new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' }), 'wiki.json');
    render();
  };

  // ---------- 4. Time Tracking (Live Timer + Billable KPIs + Project Chart) ----------
  const TT_KEY = 'webide.toolbox.timetracking.v1';

  M.timetracking = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let entries = load(TT_KEY, [
      { id: uid('tt'), task: 'Frontend Refactor', project: 'WebIDE', sec: 5400, rate: 80, billable: true, date: today() },
      { id: uid('tt'), task: 'Design Review', project: 'Studio', sec: 2700, rate: 60, billable: true, date: today() },
    ]);
    let running = false, elapsed = 0, timerId = null;

    const kpi = el('div', 'tb-grid3');
    const bar = el('div', 'tb-row');
    const taskInp = el('input', 'tb-inp'); taskInp.style.flex = '1'; taskInp.placeholder = zh ? '正在做什么？' : 'What are you working on?';
    const projInp = el('input', 'tb-inp'); projInp.style.width = '110px'; projInp.value = 'WebIDE';
    const rateInp = el('input', 'tb-inp'); rateInp.type = 'number'; rateInp.style.width = '80px'; rateInp.value = '80';
    const clock = el('span', 'tb-badge tb-mono', '00:00:00');
    const togBtn = el('button', 'tb-btn sm', zh ? '▶ 开始计时' : '▶ Start');
    const csvBtn = el('button', 'tb-btn sec sm', 'CSV');
    bar.append(taskInp, projInp, rateInp, clock, togBtn, csvBtn);

    const chart = el('div', 'tb-card');
    const tbl = el('table', 'tb-table');
    root.append(kpi, bar, chart, tbl);

    const fmt = s => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    function render() {
      const totalSec = entries.reduce((a, e) => a + e.sec, 0);
      const totalAmt = entries.reduce((a, e) => a + (e.billable ? (e.sec / 3600) * e.rate : 0), 0);
      const mkK = (k, v) => { const d = el('div', 'tb-kpi'); d.append(el('span', 'tb-kpi-v', v), el('span', 'tb-kpi-k', k)); return d; };
      kpi.replaceChildren(
        mkK(zh ? '总记录条数' : 'Entries', String(entries.length)),
        mkK(zh ? '总时长' : 'Total Time', `${(totalSec / 3600).toFixed(2)} h`),
        mkK(zh ? '预计收入' : 'Billable', `$${totalAmt.toFixed(2)}`),
      );
      const byProj = new Map();
      entries.forEach(e => byProj.set(e.project, (byProj.get(e.project) || 0) + e.sec));
      const maxP = Math.max(1, ...byProj.values());
      chart.replaceChildren(el('div', 'tb-lbl', zh ? '项目时长分布' : 'Project Breakdown'), ...[...byProj.entries()].map(([p, s]) => {
        const row = el('div', 'tb-col');
        row.append(el('div', 'tb-lbl', `${p} · ${(s / 3600).toFixed(2)}h`));
        const trk = el('div', 'tb-bar-track'); const fill = el('div', 'tb-bar-fill'); fill.style.width = `${Math.round((s / maxP) * 100)}%`; trk.append(fill);
        row.append(trk); return row;
      }));
      const tbody = el('tbody');
      entries.forEach(e => {
        const tr = el('tr');
        const del = el('button', 'tb-btn danger sm', '×');
        del.onclick = () => { entries = entries.filter(x => x.id !== e.id); save(TT_KEY, entries); render(); };
        const dt = el('td'); dt.append(del);
        tr.append(el('td', '', e.task), el('td', '', e.project), el('td', 'tb-mono', fmt(e.sec)), el('td', 'tb-mono', `$${((e.sec / 3600) * e.rate).toFixed(2)}`), dt);
        tbody.append(tr);
      });
      const thead = el('thead'); const htr = el('tr');
      [zh ? '任务' : 'Task', zh ? '项目' : 'Project', zh ? '时长' : 'Duration', zh ? '金额' : 'Amount', ''].forEach(h => htr.append(el('th', '', h)));
      thead.append(htr);
      tbl.replaceChildren(thead, tbody);
    }
    togBtn.onclick = () => {
      if (!running) {
        running = true; elapsed = 0; clock.textContent = fmt(0);
        togBtn.textContent = zh ? '⏹ 停止并保存' : '⏹ Stop & Save';
        timerId = setInterval(() => { elapsed++; clock.textContent = fmt(elapsed); }, 1000);
      } else {
        running = false; clearInterval(timerId); timerId = null;
        togBtn.textContent = zh ? '▶ 开始计时' : '▶ Start';
        entries.unshift({
          id: uid('tt'), task: taskInp.value.trim() || (zh ? '未命名任务' : 'Untitled task'),
          project: projInp.value.trim() || 'General', sec: Math.max(1, elapsed),
          rate: Number(rateInp.value) || 0, billable: true, date: today(),
        });
        taskInp.value = ''; save(TT_KEY, entries); render();
      }
    };
    csvBtn.onclick = () => {
      const lines = ['Date,Task,Project,Seconds,Rate,Amount', ...entries.map(e => `${e.date},"${e.task}","${e.project}",${e.sec},${e.rate},${((e.sec / 3600) * e.rate).toFixed(2)}`)];
      downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), 'timetracking.csv');
    };
    ctx.onUnmount(() => clearInterval(timerId));
    render();
  };
})();
