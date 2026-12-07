/* WebIDE Developer Toolbox — 7 Productivity, Calendar & AI Tools (Tier A) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  // ---------- 1. Code Snippets Library ----------
  const SNIP_KEY = 'webide.toolbox.snippets.v1';
  const BUILTIN_SNIPS = [
    { id: 'b1', cat: 'Git', title: 'Undo last commit (keep changes)', code: 'git reset --soft HEAD~1' },
    { id: 'b2', cat: 'Git', title: 'Interactive rebase last N commits', code: 'git rebase -i HEAD~5' },
    { id: 'b3', cat: 'Git', title: 'Clean untracked files & dirs (dry run)', code: 'git clean -fdn' },
    { id: 'b4', cat: 'Docker', title: 'Follow container logs (tail 200)', code: 'docker logs -f --tail 200 <container>' },
    { id: 'b5', cat: 'Docker', title: 'Prune dangling images & build cache', code: 'docker system prune -f' },
    { id: 'b6', cat: 'Shell', title: 'Find process listening on port', code: 'lsof -iTCP:3000 -sTCP:LISTEN -n -P' },
    { id: 'b7', cat: 'Shell', title: 'Top 15 largest items in current dir', code: 'du -sh * | sort -rh | head -n 15' },
    { id: 'b8', cat: 'HTTP', title: 'cURL POST JSON with bearer token', code: 'curl -sS -X POST https://api.example.com/v1/items \\\n  -H "Authorization: Bearer $TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"name":"demo"}\'' },
    { id: 'b9', cat: 'SQL', title: 'PostgreSQL active queries & locks', code: 'SELECT pid, state, now() - query_start AS duration, left(query, 120) FROM pg_stat_activity WHERE state <> \'idle\' ORDER BY duration DESC;' },
  ];

  M.snippets = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    let custom = [];
    try { custom = JSON.parse(localStorage.getItem(SNIP_KEY) || '[]'); } catch {}
    if (!Array.isArray(custom)) custom = [];
    let q = '', cat = 'All';

    const saveCustom = () => { try { localStorage.setItem(SNIP_KEY, JSON.stringify(custom)); } catch {} };

    const top = el('div', 'tb-row');
    const qInp = el('input', 'tb-inp'); qInp.style.flex = '1'; qInp.placeholder = zh ? '搜索片段…' : 'Search snippets…';
    const catSel = el('select', 'tb-sel'); catSel.style.width = '120px';
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 新建片段' : '+ New');
    top.append(qInp, catSel, addBtn);

    const addCard = el('div', 'tb-card'); addCard.hidden = true;
    const tInp = el('input', 'tb-inp'); tInp.placeholder = zh ? '标题（如 Docker 清理）' : 'Title';
    const cInp = el('input', 'tb-inp'); cInp.placeholder = zh ? '分类（如 Git / Shell / Custom）' : 'Category'; cInp.value = 'Custom';
    const codeTa = el('textarea', 'tb-ta'); codeTa.style.minHeight = '90px'; codeTa.placeholder = zh ? '命令或代码内容…' : 'Command or snippet…';
    const saveBtn = el('button', 'tb-btn sm', zh ? '保存' : 'Save');
    const cancelBtn = el('button', 'tb-btn sec sm', zh ? '取消' : 'Cancel');
    addCard.append(tInp, cInp, codeTa, (() => { const r = el('div', 'tb-row'); r.append(saveBtn, cancelBtn); return r; })());

    const listBox = el('div', 'tb-col');
    root.append(top, addCard, listBox);

    function refreshCats() {
      const cats = ['All', ...new Set([...BUILTIN_SNIPS, ...custom].map(s => s.cat || 'Custom'))];
      catSel.replaceChildren(...cats.map(c => { const o = el('option', '', c); o.value = c; o.selected = c === cat; return o; }));
    }

    function render() {
      refreshCats();
      const all = [...custom.map(x => ({ ...x, user: true })), ...BUILTIN_SNIPS];
      const needle = q.trim().toLowerCase();
      const hits = all.filter(s => (cat === 'All' || s.cat === cat) && (!needle || `${s.title} ${s.cat} ${s.code}`.toLowerCase().includes(needle)));
      listBox.replaceChildren(...hits.map(s => {
        const card = el('div', 'tb-card');
        const head = el('div', 'tb-row');
        head.append(el('span', 'tb-badge', s.cat), el('strong', '', s.title), el('span', 'sp'));
        const cp = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy');
        cp.onclick = () => copyText(s.code);
        head.append(cp);
        if (ctx.host?.hasEditor?.()) {
          const ins = el('button', 'tb-btn sm', zh ? '插入编辑器' : 'Insert');
          ins.onclick = () => { if (ctx.host.sendToEditor(s.code)) ctx.host.toast?.(zh ? '已插入' : 'Inserted'); };
          head.append(ins);
        }
        if (s.user) {
          const del = el('button', 'tb-btn danger sm', zh ? '删除' : 'Del');
          del.onclick = () => { custom = custom.filter(x => x.id !== s.id); saveCustom(); render(); };
          head.append(del);
        }
        const pre = el('pre', 'tb-pre', s.code);
        card.append(head, pre);
        return card;
      }));
    }

    addBtn.onclick = () => { addCard.hidden = !addCard.hidden; };
    cancelBtn.onclick = () => { addCard.hidden = true; };
    saveBtn.onclick = () => {
      if (!tInp.value.trim() || !codeTa.value.trim()) return;
      custom.unshift({ id: 'u_' + Date.now(), cat: cInp.value.trim() || 'Custom', title: tInp.value.trim(), code: codeTa.value });
      saveCustom();
      tInp.value = ''; codeTa.value = ''; addCard.hidden = true;
      render();
    };
    qInp.oninput = () => { q = qInp.value; render(); };
    catSel.onchange = () => { cat = catSel.value; render(); };
    render();
  };

  // ---------- 2. Scratchpad (7-Tab Notes + Safe Math + Markdown + Interactive Todos) ----------
  const NOTE_KEY = 'webide.toolbox.notes.v1';
  const NOTE_COLORS = ['#f59e0b', '#38bdf8', '#34d399', '#a855f7', '#f43f5e', '#fb923c', '#94a3b8'];

  // Safe recursive-descent arithmetic evaluator (zero eval/new Function)
  function evalMathExpr(expr) {
    let i = 0;
    const s = String(expr || '').replace(/,/g, '');
    const peek = () => { while (i < s.length && /\s/.test(s[i])) i++; return s[i]; };
    function parseNum() {
      peek();
      const start = i;
      if (s[i] === '+' || s[i] === '-') i++;
      while (i < s.length && /[\d.]/.test(s[i])) i++;
      const sub = s.slice(start, i);
      const n = Number(sub);
      if (!sub || isNaN(n)) throw new Error('Invalid number');
      return n;
    }
    function parseFactor() {
      const ch = peek();
      if (ch === '(') { i++; const v = parseAdd(); if (peek() !== ')') throw new Error(')'); i++; return v; }
      if (ch === '+' || ch === '-') { i++; return ch === '-' ? -parseFactor() : parseFactor(); }
      return parseNum();
    }
    function parsePow() {
      let v = parseFactor();
      while (peek() === '^') { i++; v = Math.pow(v, parseFactor()); }
      return v;
    }
    function parseMul() {
      let v = parsePow();
      for (;;) {
        const ch = peek();
        if (ch === '*' || ch === '/' || ch === '%') {
          i++; const r = parsePow();
          v = ch === '*' ? v * r : ch === '/' ? v / r : v % r;
        } else break;
      }
      return v;
    }
    function parseAdd() {
      let v = parseMul();
      for (;;) {
        const ch = peek();
        if (ch === '+' || ch === '-') { i++; const r = parseMul(); v = ch === '+' ? v + r : v - r; }
        else break;
      }
      return v;
    }
    const res = parseAdd();
    if (peek() !== undefined) throw new Error('Unexpected character');
    return Number.isInteger(res) ? String(res) : String(Number(res.toFixed(8)));
  }

  M.scratchpad = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    let notes = Array.from({ length: 7 }, (_, i) => ({ title: `Tab ${i + 1}`, text: i === 0 ? '# Scratchpad\n- [ ] Try inline math: 1024 * 8 =\n- [x] Zero-server privacy' : '' }));
    try {
      const saved = JSON.parse(localStorage.getItem(NOTE_KEY) || 'null');
      if (Array.isArray(saved) && saved.length === 7) notes = saved;
    } catch {}
    let activeIdx = 0, preview = false;
    const save = () => { try { localStorage.setItem(NOTE_KEY, JSON.stringify(notes)); } catch {} };

    const tabRow = el('div', 'tb-tabs');
    const actRow = el('div', 'tb-row');
    const mathBtn = el('button', 'tb-btn sm', zh ? '算式求值 (⌘E)' : 'Eval Math (⌘E)');
    const pvBtn = el('button', 'tb-btn sec sm', zh ? 'Markdown / 待办视图' : 'Preview & Todos');
    const cpBtn = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy');
    actRow.append(mathBtn, pvBtn, cpBtn);

    const ta = el('textarea', 'tb-ta tall'); ta.dataset.io = 'in'; ta.dataset.ioOut = '1';
    const pvBox = el('div', 'tb-card'); pvBox.hidden = true;
    const todoBox = el('div', 'tb-col');
    const mdFrame = el('iframe');
    mdFrame.setAttribute('sandbox', '');
    mdFrame.style.cssText = 'width:100%;height:260px;border:1px solid var(--border);border-radius:8px;background:#07070c';
    pvBox.append(todoBox, mdFrame);

    root.append(tabRow, actRow, ta, pvBox);

    function renderTabs() {
      tabRow.replaceChildren(...notes.map((_, i) => {
        const b = el('button', 'tb-tab' + (i === activeIdx ? ' on' : ''), `● ${i + 1}`);
        b.style.color = i === activeIdx ? '#fff' : NOTE_COLORS[i];
        b.onclick = () => { activeIdx = i; ta.value = notes[i].text; renderTabs(); if (preview) renderPreview(); };
        return b;
      }));
    }

    function evalLineMath() {
      const pos = ta.selectionStart || 0;
      const lines = ta.value.split('\n');
      let acc = 0, lineIdx = 0;
      for (let i = 0; i < lines.length; i++) {
        acc += lines[i].length + 1;
        if (pos <= acc) { lineIdx = i; break; }
      }
      const line = lines[lineIdx];
      const expr = line.replace(/=\s*$/, '').replace(/^.*:\s*/, '').trim();
      try {
        const val = evalMathExpr(expr);
        lines[lineIdx] = line.trimEnd().endsWith('=') ? `${line.trimEnd()} ${val}` : `${line} = ${val}`;
        ta.value = lines.join('\n');
        notes[activeIdx].text = ta.value;
        save();
      } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
    }

    async function renderPreview() {
      const lines = ta.value.split('\n');
      const todos = [];
      lines.forEach((l, idx) => {
        const m = l.match(/^(\s*[-*]\s+)\[([ xX])\]\s+(.*)$/);
        if (!m) return;
        const row = el('label', 'tb-row');
        const cb = el('input'); cb.type = 'checkbox'; cb.checked = m[2].toLowerCase() === 'x';
        cb.onchange = () => {
          lines[idx] = `${m[1]}[${cb.checked ? 'x' : ' '}] ${m[3]}`;
          ta.value = notes[activeIdx].text = lines.join('\n');
          save();
        };
        row.append(cb, el('span', '', m[3]));
        todos.push(row);
      });
      todoBox.replaceChildren(...(todos.length ? [el('div', 'tb-lbl', zh ? '交互式待办' : 'Interactive Todos'), ...todos] : []));

      if (!window.markdownit && ctx.host?.loadJs) {
        try { await ctx.host.loadJs('/vendor/markdown-it/markdown-it.min.js'); } catch {}
      }
      const html = window.markdownit
        ? window.markdownit({ html: false, linkify: true, breaks: true }).render(ta.value)
        : `<pre>${ta.value.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre>`;
      mdFrame.srcdoc = `<!doctype html><html><body style="margin:12px;background:#07070c;color:#d4d4e0;font:13px/1.6 system-ui,sans-serif">${html}</body></html>`;
    }

    ta.value = notes[0].text;
    ta.oninput = () => { notes[activeIdx].text = ta.value; save(); };
    ta.onkeydown = e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') { e.preventDefault(); evalLineMath(); } };
    mathBtn.onclick = evalLineMath;
    pvBtn.onclick = () => { preview = !preview; ta.hidden = preview; pvBox.hidden = !preview; if (preview) renderPreview(); };
    cpBtn.onclick = () => copyText(ta.value);
    renderTabs();
  };

  // ---------- 3. Focus Timer & Stopwatch ----------
  let focusState = { mode: 'pomo', running: false, secLeft: 1500, elapsed: 0, laps: [], timerId: null };

  M.focus = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;

    const presets = el('div', 'tb-row');
    const disp = el('div', 'tb-kpi-v'); disp.style.fontSize = '42px'; disp.style.textAlign = 'center';
    const actRow = el('div', 'tb-row'); actRow.style.justifyContent = 'center';
    const startBtn = el('button', 'tb-btn', '');
    const resetBtn = el('button', 'tb-btn sec', zh ? '重置' : 'Reset');
    const lapBtn = el('button', 'tb-btn sec', zh ? '计圈' : 'Lap');
    const lapBox = el('pre', 'tb-pre');

    for (const [label, mode, secs] of [
      [zh ? '番茄 25m' : 'Pomodoro 25m', 'pomo', 1500],
      [zh ? '短休 5m' : 'Short Break 5m', 'break', 300],
      [zh ? '深度 50m' : 'Deep Work 50m', 'deep', 3000],
      [zh ? '正计时' : 'Stopwatch', 'sw', 0],
    ]) {
      const b = el('button', 'tb-tab' + (focusState.mode === mode ? ' on' : ''), label);
      b.onclick = () => {
        stopTick();
        focusState.mode = mode;
        focusState.secLeft = secs;
        focusState.elapsed = 0;
        focusState.laps = [];
        syncUI();
      };
      presets.append(b);
    }

    actRow.append(startBtn, resetBtn, lapBtn);
    root.append(presets, el('div', 'tb-card', ''), actRow, lapBox);
    root.children[1].append(disp);

    const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

    function chime() {
      try {
        const ac = new AudioContext();
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.value = 660;
        g.gain.setValueAtTime(0.15, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.8);
        o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.8);
      } catch {}
    }

    function stopTick() {
      focusState.running = false;
      if (focusState.timerId) { clearInterval(focusState.timerId); focusState.timerId = null; }
      ctx.host?.setStatusTimer?.('');
    }

    function syncUI() {
      const sec = focusState.mode === 'sw' ? focusState.elapsed : focusState.secLeft;
      disp.textContent = fmt(sec);
      startBtn.textContent = focusState.running ? (zh ? '暂停' : 'Pause') : (zh ? '开始' : 'Start');
      lapBtn.hidden = focusState.mode !== 'sw';
      lapBox.hidden = !focusState.laps.length;
      lapBox.textContent = focusState.laps.map((l, i) => `#${i + 1}  ${fmt(l)}`).join('\n');
      if (focusState.running) ctx.host?.setStatusTimer?.(`🍅 ${fmt(sec)}`, () => ctx.openTool('focus'));
    }

    startBtn.onclick = () => {
      if (focusState.running) { stopTick(); syncUI(); return; }
      focusState.running = true;
      focusState.timerId = setInterval(() => {
        if (focusState.mode === 'sw') {
          focusState.elapsed++;
        } else if (focusState.secLeft > 0) {
          focusState.secLeft--;
          if (focusState.secLeft === 0) {
            stopTick();
            chime();
            ctx.host?.toast?.(zh ? '专注计时结束！' : 'Focus timer finished!');
          }
        }
        syncUI();
      }, 1000);
      syncUI();
    };
    resetBtn.onclick = () => {
      stopTick();
      focusState.secLeft = focusState.mode === 'break' ? 300 : focusState.mode === 'deep' ? 3000 : 1500;
      focusState.elapsed = 0; focusState.laps = [];
      syncUI();
    };
    lapBtn.onclick = () => { focusState.laps.unshift(focusState.elapsed); syncUI(); };
    syncUI();
  };

  // ---------- 4. Mini Calendar with Chinese Lunar & Meeting Links ----------
  const CAL_KEY = 'webide.toolbox.events.v1';
  const LUNAR_INFO = [
    0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,
    0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,
    0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,
    0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,
    0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,
    0x06ca0,0x0b550,0x15355,0x04da0,0x0a5b0,0x14573,0x052b0,0x0a9a8,0x0e950,0x06aa0,
    0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,
    0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b6a0,0x195a6,
    0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,
    0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x055c0,0x0ab60,0x096d5,0x092e0,
    0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,
    0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,
    0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,
    0x05aa0,0x076a3,0x096d0,0x04bd7,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,
    0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,
    0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0,
    0x0a2e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,
    0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,
    0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160,
    0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252,0x0d520,
  ];
  const LUNAR_DAYS = ['初一','初二','初三','初四','初五','初六','初七','初八','初九','初十','十一','十二','十三','十四','十五','十六','十七','十八','十九','二十','廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十'];
  const LUNAR_MONS = ['正','二','三','四','五','六','七','八','九','十','冬','腊'];
  const LUNAR_FEST = { '1-1': '春节', '1-15': '元宵', '5-5': '端午', '7-7': '七夕', '8-15': '中秋', '9-9': '重阳', '12-8': '腊八' };

  function solarToLunar(date) {
    const leapMonth = y => LUNAR_INFO[y - 1900] & 0xf;
    const leapDays = y => leapMonth(y) ? ((LUNAR_INFO[y - 1900] & 0x10000) ? 30 : 29) : 0;
    const monthDays = (y, m) => (LUNAR_INFO[y - 1900] & (0x10000 >> m)) ? 30 : 29;
    const yearDays = y => { let s = 348; for (let i = 0x8000; i > 0x8; i >>= 1) s += (LUNAR_INFO[y - 1900] & i) ? 1 : 0; return s + leapDays(y); };
    let offset = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(1900, 0, 31)) / 86400000);
    if (offset < 0 || date.getFullYear() > 2099) return '';
    let y = 1900;
    for (; y < 2100 && offset > 0; y++) { const d = yearDays(y); if (offset < d) break; offset -= d; }
    const leap = leapMonth(y);
    let m = 1, isLeap = false;
    for (; m < 13 && offset > 0; m++) {
      let d = (leap > 0 && m === leap + 1 && !isLeap) ? (--m, isLeap = true, leapDays(y)) : monthDays(y, m);
      if (isLeap && m === leap + 1) isLeap = false;
      if (offset < d) break;
      offset -= d;
    }
    const day = offset + 1;
    if (!isLeap && LUNAR_FEST[`${m}-${day}`]) return LUNAR_FEST[`${m}-${day}`];
    return day === 1 ? `${isLeap ? '闰' : ''}${LUNAR_MONS[m - 1]}月` : LUNAR_DAYS[day - 1];
  }

  M.calendar = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    const now = new Date();
    let curY = now.getFullYear(), curM = now.getMonth(), selKey = now.toISOString().slice(0, 10);
    let events = [];
    try { events = JSON.parse(localStorage.getItem(CAL_KEY) || '[]'); } catch {}
    if (!Array.isArray(events)) events = [];
    const saveEv = () => { try { localStorage.setItem(CAL_KEY, JSON.stringify(events)); } catch {} };

    const bar = el('div', 'tb-row');
    const prevBtn = el('button', 'tb-btn sec sm', '◀');
    const titleLbl = el('strong', '', '');
    const nextBtn = el('button', 'tb-btn sec sm', '▶');
    const todayBtn = el('button', 'tb-btn sec sm', zh ? '今天' : 'Today');
    bar.append(prevBtn, titleLbl, nextBtn, todayBtn);

    const grid = el('div', 'tb-cal-grid');
    const evCard = el('div', 'tb-card');
    const evTitleInp = el('input', 'tb-inp'); evTitleInp.placeholder = zh ? '日程标题（如 周会）' : 'Event title';
    const evUrlInp = el('input', 'tb-inp'); evUrlInp.placeholder = zh ? '可选会议链接（Zoom / 腾讯 / 飞书 / Meet）' : 'Optional meeting URL';
    const evAddBtn = el('button', 'tb-btn sm', zh ? '添加日程' : 'Add');
    const evList = el('div', 'tb-col');
    evCard.append(el('div', 'tb-lbl', zh ? '选中日期日程 & 一键入会' : 'Selected Day Events'), (() => { const r = el('div', 'tb-row'); evTitleInp.style.flex = '1'; evUrlInp.style.flex = '1'; r.append(evTitleInp, evUrlInp, evAddBtn); return r; })(), evList);

    root.append(bar, grid, evCard);

    function isoWeek(d) {
      const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
      t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
      return Math.ceil((((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7);
    }

    function render() {
      titleLbl.textContent = `${curY}-${String(curM + 1).padStart(2, '0')}`;
      const heads = ['Wk', ...(zh ? ['一', '二', '三', '四', '五', '六', '日'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])];
      const nodes = heads.map(h => el('div', 'tb-cal-hd', h));

      const first = new Date(curY, curM, 1);
      const offset = (first.getDay() + 6) % 7;
      const start = new Date(curY, curM, 1 - offset);
      const todayKey = new Date().toISOString().slice(0, 10);

      for (let row = 0; row < 6; row++) {
        const wkDate = new Date(start.getFullYear(), start.getMonth(), start.getDate() + row * 7);
        nodes.push(el('div', 'tb-cal-wk', String(isoWeek(wkDate))));
        for (let col = 0; col < 7; col++) {
          const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + row * 7 + col);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          const hasEv = events.some(e => e.date === key);
          const cell = el('button', 'tb-cal-day' + (d.getMonth() !== curM ? ' dim' : '') + (key === todayKey ? ' today' : '') + (key === selKey ? ' sel' : ''));
          cell.type = 'button';
          cell.append(el('span', 'tb-cal-g', String(d.getDate()) + (hasEv ? ' •' : '')), el('span', 'tb-cal-l', solarToLunar(d)));
          cell.onclick = () => { selKey = key; render(); };
          nodes.push(cell);
        }
      }
      grid.replaceChildren(...nodes);

      const dayEvs = events.filter(e => e.date === selKey);
      evList.replaceChildren(...(dayEvs.length ? dayEvs.map(ev => {
        const r = el('div', 'tb-row');
        r.append(el('span', 'tb-badge', ev.date), el('strong', '', ev.title), el('span', 'sp'));
        if (ev.url && /^https?:\/\//i.test(ev.url)) {
          const a = el('a', 'tb-btn sm', zh ? '一键入会' : 'Join');
          a.href = ev.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.textDecoration = 'none';
          r.append(a);
        }
        const del = el('button', 'tb-btn danger sm', zh ? '删除' : 'Del');
        del.onclick = () => { events = events.filter(x => x.id !== ev.id); saveEv(); render(); };
        r.append(del);
        return r;
      }) : [el('div', 'tb-lbl', zh ? `${selKey} 暂无日程` : `No events on ${selKey}`)]));
    }

    prevBtn.onclick = () => { if (--curM < 0) { curM = 11; curY--; } render(); };
    nextBtn.onclick = () => { if (++curM > 11) { curM = 0; curY++; } render(); };
    todayBtn.onclick = () => { const n = new Date(); curY = n.getFullYear(); curM = n.getMonth(); selKey = n.toISOString().slice(0, 10); render(); };
    evAddBtn.onclick = () => {
      if (!evTitleInp.value.trim()) return;
      events.push({ id: 'ev_' + Date.now(), date: selKey, title: evTitleInp.value.trim(), url: evUrlInp.value.trim() });
      evTitleInp.value = ''; evUrlInp.value = ''; saveEv(); render();
    };
    render();
  };

  // ---------- 5. AI Workbench (Ollama / LM Studio / BYOK SSE Streaming; key in sessionStorage only) ----------
  const AI_CFG_KEY = 'webide.toolbox.ai.cfg.v1';
  const AI_KEY_SESS = 'webideAiApiKey';

  function getAIConfig() {
    let cfg = { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:7b' };
    try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(AI_CFG_KEY) || '{}') }; } catch {}
    let apiKey = '';
    try { apiKey = sessionStorage.getItem(AI_KEY_SESS) || ''; } catch {}
    return { ...cfg, apiKey };
  }

  async function streamAIChat(cfg, messages, onDelta, signal) {
    const headers = { 'content-type': 'application/json' };
    if (cfg.apiKey) headers.authorization = 'Bearer ' + cfg.apiKey;
    const base = cfg.baseUrl.replace(/\/$/, '');
    const res = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({ model: cfg.model, messages, stream: true }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text().catch(() => res.statusText)}`);
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '', full = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return full;
        try {
          const j = JSON.parse(payload);
          const delta = j.choices?.[0]?.delta;
          const chunk = delta?.content || delta?.reasoning_content || '';
          if (chunk) { full += chunk; onDelta(full); }
        } catch {}
      }
    }
    return full;
  }

  M.ai = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    const cfg = getAIConfig();
    const msgs = [];
    let abortCtrl = null;

    const cfgRow = el('div', 'tb-row');
    const urlInp = el('input', 'tb-inp'); urlInp.style.flex = '1'; urlInp.value = cfg.baseUrl; urlInp.placeholder = 'http://127.0.0.1:11434/v1';
    const modelInp = el('input', 'tb-inp'); modelInp.style.width = '170px'; modelInp.value = cfg.model; modelInp.placeholder = 'Model';
    const keyInp = el('input', 'tb-inp'); keyInp.type = 'password'; keyInp.style.width = '160px'; keyInp.value = cfg.apiKey; keyInp.placeholder = zh ? 'API Key (仅存会话)' : 'API Key (session)';
    const probeBtn = el('button', 'tb-btn sec sm', zh ? '探测 Ollama' : 'Detect Ollama');
    cfgRow.append(urlInp, modelInp, keyInp, probeBtn);

    const log = el('div', 'tb-ai-log');
    const promptPresets = el('div', 'tb-row');
    for (const [l, p] of [
      [zh ? '解释代码' : 'Explain Code', 'Explain what this code does concisely:\n'],
      [zh ? '排查报错' : 'Fix Error', 'Diagnose this error and give the minimal fix:\n'],
      [zh ? '代码审查' : 'Code Review', 'Review this code for bugs and security issues:\n'],
    ]) {
      const b = el('button', 'tb-btn sec sm', l);
      b.onclick = () => {
        const edTxt = ctx.host?.getEditorText?.() || '';
        ta.value = p + (edTxt ? '```\n' + edTxt.slice(0, 6000) + '\n```' : '');
        ta.focus();
      };
      promptPresets.append(b);
    }

    const ta = el('textarea', 'tb-ta'); ta.dataset.io = 'in'; ta.style.minHeight = '80px';
    ta.placeholder = zh ? '输入问题（⌘Enter 发送）…' : 'Ask anything (⌘Enter to send)…';
    const actRow = el('div', 'tb-row');
    const sendBtn = el('button', 'tb-btn sm', zh ? '发送' : 'Send');
    const stopBtn = el('button', 'tb-btn danger sm', zh ? '停止' : 'Stop'); stopBtn.hidden = true;
    const clrBtn = el('button', 'tb-btn sec sm', zh ? '清空对话' : 'Clear');
    actRow.append(sendBtn, stopBtn, clrBtn);

    root.append(cfgRow, log, promptPresets, ta, actRow);

    const saveCfg = () => {
      try { localStorage.setItem(AI_CFG_KEY, JSON.stringify({ baseUrl: urlInp.value.trim(), model: modelInp.value.trim() })); } catch {}
      try {
        if (keyInp.value.trim()) sessionStorage.setItem(AI_KEY_SESS, keyInp.value.trim());
        else sessionStorage.removeItem(AI_KEY_SESS);
      } catch {}
    };
    urlInp.oninput = saveCfg; modelInp.oninput = saveCfg; keyInp.oninput = saveCfg;

    probeBtn.onclick = async () => {
      try {
        const r = await fetch('http://127.0.0.1:11434/api/tags');
        const d = await r.json();
        const first = d.models?.[0]?.name;
        if (first) { urlInp.value = 'http://127.0.0.1:11434/v1'; modelInp.value = first; saveCfg(); }
        ctx.host?.toast?.(first ? `Ollama ready: ${first}` : 'Ollama running (no models pulled)');
      } catch { ctx.host?.toast?.(zh ? '未检测到本地 Ollama (11434)' : 'Local Ollama not detected on 11434', 'warn'); }
    };

    function renderMsgs() {
      if (!msgs.length) {
        log.replaceChildren(el('div', 'tb-lbl', zh ? '支持本机 Ollama / LM Studio 或 DeepSeek / OpenAI 兼容接口（密钥仅保留在浏览器当前会话）。' : 'Works with local Ollama / LM Studio or OpenAI-compatible BYOK endpoints (key stays in sessionStorage).'));
        return;
      }
      log.replaceChildren(...msgs.map(m => {
        const box = el('div', 'tb-ai-msg' + (m.role === 'user' ? ' user' : ''));
        const head = el('div', 'tb-ai-role');
        head.append(el('span', '', m.role === 'user' ? 'You' : 'AI'));
        if (m.role === 'assistant') {
          const cp = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy');
          cp.onclick = () => copyText(m.content);
          head.append(cp);
        }
        const body = el('pre', 'tb-pre', m.content);
        body.style.border = '0'; body.style.background = 'transparent'; body.style.padding = '0';
        if (m.role === 'assistant') body.dataset.io = 'out';
        box.append(head, body);
        return box;
      }));
      log.scrollTop = log.scrollHeight;
    }

    async function send() {
      const text = ta.value.trim();
      if (!text || abortCtrl) return;
      saveCfg();
      msgs.push({ role: 'user', content: text });
      const reply = { role: 'assistant', content: '…' };
      msgs.push(reply);
      ta.value = '';
      renderMsgs();

      abortCtrl = new AbortController();
      sendBtn.hidden = true; stopBtn.hidden = false;
      try {
        await streamAIChat({ baseUrl: urlInp.value.trim(), model: modelInp.value.trim(), apiKey: keyInp.value.trim() },
          msgs.slice(0, -1),
          (full) => { reply.content = full; renderMsgs(); },
          abortCtrl.signal);
      } catch (e) {
        if (e.name !== 'AbortError') reply.content = `Error: ${e.message}`;
        renderMsgs();
      } finally {
        abortCtrl = null; sendBtn.hidden = false; stopBtn.hidden = true;
      }
    }

    sendBtn.onclick = send;
    stopBtn.onclick = () => abortCtrl?.abort();
    clrBtn.onclick = () => { msgs.length = 0; renderMsgs(); };
    ta.onkeydown = e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send(); } };
    ctx.onUnmount(() => abortCtrl?.abort());
    renderMsgs();
  };

  // ---------- 6. Multi-Language Translator ----------
  M.translator = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    const LANGS = [['auto', zh ? '自动检测' : 'Auto'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['ru', 'Русский'], ['pt', 'Português'], ['ar', 'العربية']];

    const bar = el('div', 'tb-row');
    const srcSel = el('select', 'tb-sel'); srcSel.style.width = '130px';
    const dstSel = el('select', 'tb-sel'); dstSel.style.width = '130px';
    for (const [v, l] of LANGS) {
      const o1 = el('option', '', l); o1.value = v; srcSel.append(o1);
      if (v !== 'auto') { const o2 = el('option', '', l); o2.value = v; dstSel.append(o2); }
    }
    dstSel.value = zh ? 'en' : 'zh-CN';
    const trBtn = el('button', 'tb-btn sm', zh ? '翻译' : 'Translate');
    const cpBtn = el('button', 'tb-btn sec sm', zh ? '复制结果' : 'Copy');
    const engBadge = el('span', 'tb-badge');
    bar.append(srcSel, el('span', '', '→'), dstSel, trBtn, cpBtn, engBadge);

    const grid = el('div', 'tb-grid2');
    const taIn = el('textarea', 'tb-ta tall'); taIn.dataset.io = 'in'; taIn.value = 'Open. Private. Light.';
    const taOut = el('textarea', 'tb-ta tall'); taOut.dataset.io = 'out'; taOut.readOnly = true;
    grid.append(taIn, taOut);
    root.append(bar, grid);

    async function translate() {
      const text = taIn.value.trim();
      if (!text) return;
      taOut.value = zh ? '正在翻译…' : 'Translating…';
      const src = srcSel.value === 'auto' ? (/[\u4e00-\u9fff]/.test(text) ? 'zh-CN' : 'en') : srcSel.value;
      const dst = dstSel.value;
      const ai = getAIConfig();
      if (ai.apiKey || /^https?:\/\/(127\.0\.0\.1|localhost)/.test(ai.baseUrl)) {
        try {
          engBadge.textContent = 'AI';
          const out = await streamAIChat(ai, [{ role: 'user', content: `Translate the following text to ${dst}. Output only the translation:\n\n${text}` }], f => { taOut.value = f; });
          if (out) return;
        } catch {}
      }
      try {
        engBadge.textContent = 'MyMemory';
        const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 500))}&langpair=${encodeURIComponent(src + '|' + dst)}`);
        const d = await r.json();
        taOut.value = d?.responseData?.translatedText || 'Translation unavailable';
      } catch (e) { taOut.value = 'Error: ' + e.message; }
    }

    trBtn.onclick = translate;
    cpBtn.onclick = () => copyText(taOut.value);
  };

  // ---------- 7. Keep Awake (Screen Wake Lock API) ----------
  let wakeSentinel = null, wakeTimer = null;

  M.keepawake = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;

    const card = el('div', 'tb-card');
    const status = el('span', 'tb-badge');
    const minSel = el('select', 'tb-sel'); minSel.style.width = '150px';
    for (const [m, l] of [['0', zh ? '不限时' : 'Indefinite'], ['15', '15 min'], ['30', '30 min'], ['60', '1 hour'], ['120', '2 hours']]) {
      const o = el('option', '', l); o.value = m; minSel.append(o);
    }
    const togBtn = el('button', 'tb-btn', '');
    card.append(
      el('div', 'tb-lbl', zh ? '基于浏览器 Screen Wake Lock API，防止当前屏幕自动熄屏' : 'Uses Browser Screen Wake Lock API to keep your screen awake'),
      (() => { const r = el('div', 'tb-row'); r.append(status, minSel, togBtn); return r; })()
    );
    root.append(card);

    function sync() {
      const on = !!wakeSentinel && !wakeSentinel.released;
      status.className = 'tb-badge ' + (on ? 'ok' : '');
      status.textContent = on ? (zh ? '☕ 防休眠开启中' : '☕ Wake Lock Active') : (zh ? '未开启' : 'Inactive');
      togBtn.textContent = on ? (zh ? '关闭防休眠' : 'Release') : (zh ? '开启防休眠' : 'Keep Awake');
      ctx.host?.setStatusAwake?.(on, () => ctx.openTool('keepawake'));
    }

    async function toggle() {
      if (wakeSentinel && !wakeSentinel.released) {
        clearTimeout(wakeTimer);
        await wakeSentinel.release().catch(() => {});
        wakeSentinel = null;
        sync();
        return;
      }
      if (!('wakeLock' in navigator)) {
        return ctx.host?.toast?.(zh ? '当前浏览器不支持 Screen Wake Lock API' : 'Wake Lock API unavailable', 'warn');
      }
      try {
        wakeSentinel = await navigator.wakeLock.request('screen');
        wakeSentinel.addEventListener('release', sync);
        const mins = Number(minSel.value);
        clearTimeout(wakeTimer);
        if (mins > 0) wakeTimer = setTimeout(() => { wakeSentinel?.release(); }, mins * 60000);
        sync();
      } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
    }

    togBtn.onclick = toggle;
    sync();
  };
})();
