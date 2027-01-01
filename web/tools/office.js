/* WebIDE Developer Toolbox — Native Browser-Local Office Suite (5 Tier A tools)
 * spreadsheet, documents, presentation, whiteboard, records
 * 100% localStorage-persisted, zero cloud, zero external dependencies.
 */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch { return fallback; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }
  function uid(p = 'id') {
    return `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }
  function colLabel(i) {
    let s = '', n = i;
    while (n >= 0) { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; }
    return s;
  }
  function colIndex(str) {
    let n = 0;
    for (const ch of String(str || '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  function parseRef(ref) {
    const m = /^([A-Za-z]+)(\d+)$/.exec(String(ref || '').trim());
    if (!m) return null;
    return { c: colIndex(m[1]), r: Number(m[2]) - 1 };
  }
  function csvEscape(v) {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function parseCSV(text) {
    const rows = [];
    let row = [], cur = '', inQ = false;
    const s = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQ) {
        if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && s[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += ch;
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  function pickFile(accept, onText) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      onText(await f.text(), f.name, f);
    };
    inp.click();
  }

  // ---------- 1. Spreadsheet (Multi-Sheet + Safe Recursive-Descent Formula Engine) ----------
  const SS_KEY = 'webide.toolbox.spreadsheet.v1';

  function defaultWorkbook() {
    return {
      active: 0,
      sheets: [
        {
          name: 'Budget',
          rows: 30,
          cols: 14,
          cells: {
            A1: { v: 'Item', b: true }, B1: { v: 'Q1', b: true, a: 'right' }, C1: { v: 'Q2', b: true, a: 'right' }, D1: { v: 'Q3', b: true, a: 'right' }, E1: { v: 'Total', b: true, a: 'right' },
            A2: { v: 'Hosting' }, B2: { v: '120', f: 'cur' }, C2: { v: '120', f: 'cur' }, D2: { v: '150', f: 'cur' }, E2: { v: '=SUM(B2:D2)', f: 'cur', b: true },
            A3: { v: 'Domains' }, B3: { v: '35', f: 'cur' }, C3: { v: '0', f: 'cur' }, D3: { v: '45', f: 'cur' }, E3: { v: '=SUM(B3:D3)', f: 'cur', b: true },
            A4: { v: 'Tools' }, B4: { v: '60', f: 'cur' }, C4: { v: '60', f: 'cur' }, D4: { v: '80', f: 'cur' }, E4: { v: '=SUM(B4:D4)', f: 'cur', b: true },
            A5: { v: 'Total', b: true }, B5: { v: '=SUM(B2:B4)', f: 'cur', b: true }, C5: { v: '=SUM(C2:C4)', f: 'cur', b: true }, D5: { v: '=SUM(D2:D4)', f: 'cur', b: true }, E5: { v: '=SUM(E2:E4)', f: 'cur', b: true },
            A6: { v: 'Average' }, B6: { v: '=AVERAGE(B2:B4)', f: 'cur' }, C6: { v: '=AVERAGE(C2:C4)', f: 'cur' }, D6: { v: '=AVERAGE(D2:D4)', f: 'cur' }, E6: { v: '=IF(E5>500,"Over","OK")', b: true },
          },
        },
        { name: 'Sheet 2', rows: 25, cols: 10, cells: {} },
      ],
    };
  }

  function tokenizeFormula(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '"') {
        let s = ''; i++;
        while (i < src.length) {
          if (src[i] === '"' && src[i + 1] === '"') { s += '"'; i += 2; }
          else if (src[i] === '"') { i++; break; }
          else s += src[i++];
        }
        tokens.push({ t: 'str', v: s }); continue;
      }
      if (/[0-9.]/.test(ch)) {
        let n = '';
        while (i < src.length && /[0-9.]/.test(src[i])) n += src[i++];
        tokens.push({ t: 'num', v: Number(n) }); continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let id = '';
        while (i < src.length && /[A-Za-z0-9_$]/.test(src[i])) id += src[i++];
        tokens.push({ t: 'id', v: id.toUpperCase() }); continue;
      }
      const two = src.slice(i, i + 2);
      if (two === '<=' || two === '>=' || two === '<>') {
        tokens.push({ t: 'op', v: two }); i += 2; continue;
      }
      if ('+-*/^(),:<>='.includes(ch)) {
        tokens.push({ t: ch === '(' || ch === ')' || ch === ',' || ch === ':' ? ch : 'op', v: ch });
        i++; continue;
      }
      throw new Error('Bad token: ' + ch);
    }
    return tokens;
  }

  function evalSheetCell(sheet, key, stack = new Set()) {
    const raw = sheet.cells[key]?.v ?? '';
    if (typeof raw !== 'string' || !raw.startsWith('=')) {
      if (raw !== '' && !Number.isNaN(Number(raw))) return Number(raw);
      return raw;
    }
    if (stack.has(key)) return '#CYCLE!';
    stack.add(key);
    try {
      const toks = tokenizeFormula(raw.slice(1));
      let pos = 0;
      const peek = () => toks[pos];
      const eat = () => toks[pos++];

      const toNum = v => {
        if (typeof v === 'number') return v;
        if (typeof v === 'boolean') return v ? 1 : 0;
        if (v === '' || v == null) return 0;
        const n = Number(v);
        return Number.isNaN(n) ? 0 : n;
      };
      const expandRange = (a, b) => {
        const p1 = parseRef(a), p2 = parseRef(b);
        if (!p1 || !p2) return [];
        const out = [];
        for (let r = Math.min(p1.r, p2.r); r <= Math.max(p1.r, p2.r); r++) {
          for (let c = Math.min(p1.c, p2.c); c <= Math.max(p1.c, p2.c); c++) {
            out.push(evalSheetCell(sheet, colLabel(c) + (r + 1), new Set(stack)));
          }
        }
        return out;
      };
      const parseArgList = () => {
        const args = [];
        if (peek()?.t === ')') return args;
        for (;;) {
          if (peek()?.t === 'id' && toks[pos + 1]?.t === ':' && toks[pos + 2]?.t === 'id') {
            const a = eat().v; eat(); const b = eat().v;
            args.push({ range: expandRange(a, b) });
          } else {
            args.push({ val: parseCmp() });
          }
          if (peek()?.t === ',') eat();
          else break;
        }
        return args;
      };
      const flattenNums = args => {
        const nums = [];
        for (const a of args) {
          const items = a.range ? a.range : [a.val];
          for (const v of items) {
            if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
            else if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) nums.push(Number(v));
          }
        }
        return nums;
      };
      const parsePrimary = () => {
        const tk = peek();
        if (!tk) return 0;
        if (tk.t === 'num' || tk.t === 'str') { eat(); return tk.v; }
        if (tk.t === '(') {
          eat(); const v = parseCmp(); if (peek()?.t === ')') eat(); return v;
        }
        if (tk.t === 'id') {
          eat();
          if (tk.v === 'TRUE') return true;
          if (tk.v === 'FALSE') return false;
          if (peek()?.t === '(') {
            eat();
            const args = parseArgList();
            if (peek()?.t === ')') eat();
            const fn = tk.v;
            if (fn === 'SUM') return flattenNums(args).reduce((s, n) => s + n, 0);
            if (fn === 'AVG' || fn === 'AVERAGE') {
              const ns = flattenNums(args);
              return ns.length ? ns.reduce((s, n) => s + n, 0) / ns.length : 0;
            }
            if (fn === 'MIN') { const ns = flattenNums(args); return ns.length ? Math.min(...ns) : 0; }
            if (fn === 'MAX') { const ns = flattenNums(args); return ns.length ? Math.max(...ns) : 0; }
            if (fn === 'COUNT') return flattenNums(args).length;
            if (fn === 'ROUND') return Number(toNum(args[0]?.val).toFixed(Math.max(0, Math.min(10, Math.round(toNum(args[1]?.val))))));
            if (fn === 'ABS') return Math.abs(toNum(args[0]?.val));
            if (fn === 'SQRT') return Math.sqrt(Math.max(0, toNum(args[0]?.val)));
            if (fn === 'IF') return args[0]?.val ? (args[1]?.val ?? '') : (args[2]?.val ?? '');
            if (fn === 'CONCAT') return args.map(a => a.range ? a.range.join('') : String(a.val ?? '')).join('');
            return '#NAME?';
          }
          if (parseRef(tk.v)) return evalSheetCell(sheet, tk.v, new Set(stack));
          return '#REF!';
        }
        throw new Error('Unexpected');
      };
      const parseUnary = () => {
        if (peek()?.t === 'op' && peek().v === '-') { eat(); return -toNum(parseUnary()); }
        if (peek()?.t === 'op' && peek().v === '+') { eat(); return toNum(parseUnary()); }
        return parsePrimary();
      };
      const parsePow = () => {
        let v = parseUnary();
        while (peek()?.t === 'op' && peek().v === '^') { eat(); v = Math.pow(toNum(v), toNum(parseUnary())); }
        return v;
      };
      const parseMul = () => {
        let v = parsePow();
        while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/')) {
          const op = eat().v;
          const r = toNum(parsePow());
          if (op === '/' && r === 0) return '#DIV/0!';
          v = op === '*' ? toNum(v) * r : toNum(v) / r;
        }
        return v;
      };
      const parseAdd = () => {
        let v = parseMul();
        while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
          const op = eat().v;
          const r = parseMul();
          if (typeof v === 'string' && v.startsWith('#')) return v;
          if (typeof r === 'string' && r.startsWith('#')) return r;
          v = op === '+' ? toNum(v) + toNum(r) : toNum(v) - toNum(r);
        }
        return v;
      };
      const parseCmp = () => {
        let v = parseAdd();
        while (peek()?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) {
          const op = eat().v;
          const r = parseAdd();
          if (op === '=') v = v == r;
          else if (op === '<>') v = v != r;
          else if (op === '<') v = toNum(v) < toNum(r);
          else if (op === '>') v = toNum(v) > toNum(r);
          else if (op === '<=') v = toNum(v) <= toNum(r);
          else if (op === '>=') v = toNum(v) >= toNum(r);
        }
        return v;
      };
      const res = parseCmp();
      return typeof res === 'number' && !Number.isInteger(res) ? Number(res.toFixed(6)) : res;
    } catch { return '#ERR!'; }
    finally { stack.delete(key); }
  }

  function formatCellDisplay(sheet, key) {
    const cell = sheet.cells[key];
    if (!cell || cell.v === '' || cell.v == null) return '';
    const val = evalSheetCell(sheet, key);
    if (typeof val === 'number') {
      if (cell.f === 'cur') return '$' + val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (cell.f === 'pct') return (val * 100).toFixed(1) + '%';
    }
    return String(val ?? '');
  }

  M.spreadsheet = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let wb = loadJson(SS_KEY, null);
    if (!wb || !Array.isArray(wb.sheets) || !wb.sheets.length) wb = defaultWorkbook();
    let selKey = 'A1';
    const save = () => saveJson(SS_KEY, wb);
    const curSheet = () => wb.sheets[Math.min(wb.active, wb.sheets.length - 1)];

    const shell = el('div', 'ss-shell');
    const toolbar = el('div', 'tb-row');
    const addrBox = el('span', 'tb-badge tb-mono ss-addr', selKey);
    const fInput = el('input', 'tb-inp tb-mono');
    fInput.style.flex = '1';
    fInput.placeholder = zh ? '输入数值、文本或公式（如 =SUM(B2:D2)）' : 'Value or formula (e.g. =SUM(B2:D2))';
    const boldBtn = el('button', 'tb-btn sec sm', 'B'); boldBtn.style.fontWeight = '700';
    const curBtn = el('button', 'tb-btn sec sm', '$');
    const pctBtn = el('button', 'tb-btn sec sm', '%');
    const alignBtn = el('button', 'tb-btn sec sm', '⇄');
    const addRowBtn = el('button', 'tb-btn sec sm', zh ? '+行' : '+Row');
    const addColBtn = el('button', 'tb-btn sec sm', zh ? '+列' : '+Col');
    const impCsvBtn = el('button', 'tb-btn sec sm', zh ? '导入CSV' : 'Import CSV');
    const expCsvBtn = el('button', 'tb-btn sec sm', zh ? '导出CSV' : 'Export CSV');
    const expJsonBtn = el('button', 'tb-btn sec sm', 'JSON');
    const clearBtn = el('button', 'tb-btn danger sm', zh ? '清空表' : 'Clear');
    toolbar.append(boldBtn, curBtn, pctBtn, alignBtn, addRowBtn, addColBtn, impCsvBtn, expCsvBtn, expJsonBtn, clearBtn);

    const fbar = el('div', 'ss-fbar');
    fbar.append(addrBox, el('span', 'tb-mono', 'fx'), fInput);

    const wrap = el('div', 'ss-wrap');
    const sheetBar = el('div', 'ss-tabs');
    shell.append(toolbar, fbar, wrap, sheetBar);
    root.replaceChildren(shell);

    function setCell(k, patch) {
      const sh = curSheet();
      const next = { ...(sh.cells[k] || {}), ...patch };
      if (!next.v && !next.b && !next.f && !next.a) delete sh.cells[k];
      else sh.cells[k] = next;
      save();
      renderGrid();
    }

    function selectCell(k) {
      selKey = k;
      addrBox.textContent = k;
      fInput.value = curSheet().cells[k]?.v ?? '';
      wrap.querySelectorAll('td.ss-sel').forEach(n => n.classList.remove('ss-sel'));
      const td = wrap.querySelector(`td[data-ref="${k}"]`);
      if (td) td.classList.add('ss-sel');
    }

    function renderGrid() {
      const sh = curSheet();
      const tbl = el('table', 'ss-tbl');
      const thead = el('thead');
      const htr = el('tr');
      htr.append(el('th', 'ss-rn', ''));
      for (let c = 0; c < sh.cols; c++) htr.append(el('th', '', colLabel(c)));
      thead.append(htr);
      const tbody = el('tbody');
      for (let r = 0; r < sh.rows; r++) {
        const tr = el('tr');
        tr.append(el('th', 'ss-rn', String(r + 1)));
        for (let c = 0; c < sh.cols; c++) {
          const ref = colLabel(c) + (r + 1);
          const cell = sh.cells[ref];
          const td = el('td', ref === selKey ? 'ss-sel' : '');
          td.dataset.ref = ref;
          td.textContent = formatCellDisplay(sh, ref);
          if (cell?.b) td.style.fontWeight = '700';
          if (cell?.a) td.style.textAlign = cell.a;
          else if (cell?.v && !Number.isNaN(Number(evalSheetCell(sh, ref))) && formatCellDisplay(sh, ref) !== '') td.style.textAlign = 'right';
          td.onclick = () => selectCell(ref);
          td.ondblclick = () => { selectCell(ref); fInput.focus(); fInput.select(); };
          tr.append(td);
        }
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      wrap.replaceChildren(tbl);
      addrBox.textContent = selKey;
      fInput.value = sh.cells[selKey]?.v ?? '';
      renderTabs();
    }

    function renderTabs() {
      const nodes = wb.sheets.map((sh, i) => {
        const b = el('button', 'tb-tab' + (i === wb.active ? ' on' : ''), sh.name);
        b.onclick = () => { wb.active = i; selKey = 'A1'; save(); renderGrid(); };
        b.ondblclick = () => {
          const name = window.prompt(zh ? '重命名工作表' : 'Rename sheet', sh.name);
          if (name?.trim()) { sh.name = name.trim(); save(); renderTabs(); }
        };
        return b;
      });
      const add = el('button', 'tb-btn sec sm', '+');
      add.title = zh ? '新建工作表' : 'Add sheet';
      add.onclick = () => {
        wb.sheets.push({ name: `Sheet ${wb.sheets.length + 1}`, rows: 25, cols: 12, cells: {} });
        wb.active = wb.sheets.length - 1;
        selKey = 'A1'; save(); renderGrid();
      };
      nodes.push(add);
      if (wb.sheets.length > 1) {
        const del = el('button', 'tb-btn danger sm', zh ? '删表' : 'Del Sheet');
        del.onclick = () => {
          wb.sheets.splice(wb.active, 1);
          wb.active = Math.max(0, wb.active - 1);
          selKey = 'A1'; save(); renderGrid();
        };
        nodes.push(del);
      }
      sheetBar.replaceChildren(...nodes);
    }

    fInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        setCell(selKey, { v: fInput.value });
        const p = parseRef(selKey);
        if (p && p.r + 1 < curSheet().rows) selectCell(colLabel(p.c) + (p.r + 2));
      } else if (e.key === 'Tab') {
        e.preventDefault();
        setCell(selKey, { v: fInput.value });
        const p = parseRef(selKey);
        if (p && p.c + 1 < curSheet().cols) selectCell(colLabel(p.c + 1) + (p.r + 1));
      }
    });
    fInput.addEventListener('change', () => setCell(selKey, { v: fInput.value }));
    boldBtn.onclick = () => setCell(selKey, { b: !curSheet().cells[selKey]?.b });
    curBtn.onclick = () => setCell(selKey, { f: curSheet().cells[selKey]?.f === 'cur' ? '' : 'cur' });
    pctBtn.onclick = () => setCell(selKey, { f: curSheet().cells[selKey]?.f === 'pct' ? '' : 'pct' });
    alignBtn.onclick = () => {
      const order = ['left', 'center', 'right'];
      const cur = curSheet().cells[selKey]?.a || 'left';
      setCell(selKey, { a: order[(order.indexOf(cur) + 1) % 3] });
    };
    addRowBtn.onclick = () => { curSheet().rows += 10; save(); renderGrid(); };
    addColBtn.onclick = () => { curSheet().cols += 4; save(); renderGrid(); };
    clearBtn.onclick = () => {
      if (window.confirm(zh ? '清空当前工作表？' : 'Clear current sheet?')) {
        curSheet().cells = {}; save(); renderGrid();
      }
    };
    impCsvBtn.onclick = () => pickFile('.csv,text/csv', (txt) => {
      const rows = parseCSV(txt);
      const sh = curSheet();
      sh.cells = {};
      sh.rows = Math.max(25, rows.length + 5);
      sh.cols = Math.max(12, ...rows.map(r => r.length));
      rows.forEach((r, ri) => r.forEach((val, ci) => {
        if (val !== '') sh.cells[colLabel(ci) + (ri + 1)] = { v: val };
      }));
      save(); renderGrid();
    });
    expCsvBtn.onclick = () => {
      const sh = curSheet();
      const lines = [];
      for (let r = 0; r < sh.rows; r++) {
        const vals = [];
        for (let c = 0; c < sh.cols; c++) vals.push(csvEscape(formatCellDisplay(sh, colLabel(c) + (r + 1))));
        while (vals.length && vals[vals.length - 1] === '') vals.pop();
        if (vals.length) lines.push(vals.join(','));
      }
      downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `${sh.name}.csv`);
    };
    expJsonBtn.onclick = () => downloadBlob(new Blob([JSON.stringify(wb, null, 2)], { type: 'application/json' }), 'workbook.json');

    renderGrid();
  };

  // ---------- 2. Documents (Multi-Doc Rich Text Editor) ----------
  const DOCS_KEY = 'webide.toolbox.documents.v1';

  M.documents = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let store = loadJson(DOCS_KEY, null);
    if (!store || !Array.isArray(store.docs) || !store.docs.length) {
      store = {
        activeId: 'd1',
        docs: [{
          id: 'd1',
          title: zh ? '欢迎使用本地文档' : 'Welcome Document',
          html: `<h1>${zh ? '本地文档编辑器' : 'Local Document Editor'}</h1><p>${zh ? '所有文档内容均 100% 保存在当前浏览器的 localStorage 中，不上云、无需注册。' : 'All documents stay 100% in your browser localStorage — zero cloud uploads, no account required.'}</p><ul><li>${zh ? '支持标题、加粗、斜体、列表、引用、表格与代码块' : 'Headings, bold, italic, lists, quotes, tables & code blocks'}</li><li>${zh ? '支持导出 HTML、Markdown 或打印为 PDF' : 'Export HTML, Markdown, or print to PDF'}</li></ul>`,
          updatedAt: Date.now(),
        }],
      };
    }
    let darkPaper = false;
    const save = () => saveJson(DOCS_KEY, store);
    const curDoc = () => store.docs.find(d => d.id === store.activeId) || store.docs[0];

    const shell = el('div', 'wdoc-shell');
    const side = el('aside', 'wdoc-side');
    const newBtn = el('button', 'tb-btn sm', zh ? '+ 新建文档' : '+ New Doc');
    const docList = el('div', 'wdoc-list');
    side.append(newBtn, docList);

    const main = el('div', 'wdoc-main');
    const bar = el('div', 'tb-row');
    const titleInp = el('input', 'tb-inp');
    titleInp.style.width = '180px';
    const cmd = (lbl, c, val) => {
      const b = el('button', 'tb-btn sec sm', lbl);
      b.type = 'button';
      b.onclick = () => { paper.focus(); document.execCommand(c, false, val); syncFromPaper(); };
      return b;
    };
    const tblBtn = el('button', 'tb-btn sec sm', zh ? '表格' : 'Table');
    tblBtn.onclick = () => {
      paper.focus();
      document.execCommand('insertHTML', false, '<table border="1" style="border-collapse:collapse;width:100%;margin:8px 0"><tr><td>Col A</td><td>Col B</td></tr><tr><td>1</td><td>2</td></tr></table><p></p>');
      syncFromPaper();
    };
    const paperToggle = el('button', 'tb-btn sec sm', zh ? '纸张色' : 'Paper');
    const impBtn = el('button', 'tb-btn sec sm', zh ? '导入' : 'Import');
    const expMdBtn = el('button', 'tb-btn sec sm', 'MD');
    const expHtmlBtn = el('button', 'tb-btn sec sm', 'HTML');
    const printBtn = el('button', 'tb-btn sec sm', zh ? '打印/PDF' : 'Print');
    bar.append(
      titleInp,
      cmd('H1', 'formatBlock', 'H1'),
      cmd('H2', 'formatBlock', 'H2'),
      cmd('P', 'formatBlock', 'P'),
      cmd('B', 'bold'),
      cmd('I', 'italic'),
      cmd('U', 'underline'),
      cmd('• List', 'insertUnorderedList'),
      cmd('1. List', 'insertOrderedList'),
      cmd('“”', 'formatBlock', 'BLOCKQUOTE'),
      cmd('HR', 'insertHorizontalRule'),
      tblBtn,
      paperToggle,
      impBtn,
      expMdBtn,
      expHtmlBtn,
      printBtn
    );

    const scroll = el('div', 'wdoc-scroll');
    const paper = el('div', 'wdoc-paper');
    paper.contentEditable = 'true';
    paper.spellcheck = false;
    scroll.append(paper);

    const foot = el('div', 'tb-lbl');
    main.append(bar, scroll, foot);
    shell.append(side, main);
    root.replaceChildren(shell);

    function updateStats() {
      const txt = (paper.innerText || '').trim();
      const words = txt ? txt.split(/\s+/).length : 0;
      const paras = Math.max(0, paper.querySelectorAll('p,h1,h2,h3,li,blockquote').length || (txt ? 1 : 0));
      foot.textContent = zh
        ? `字符：${txt.length} · 词数：${words} · 段落：${paras} · 全部本地保存`
        : `Chars: ${txt.length} · Words: ${words} · Paragraphs: ${paras} · Saved locally`;
    }
    function syncFromPaper() {
      const d = curDoc();
      d.html = paper.innerHTML;
      d.updatedAt = Date.now();
      save();
      updateStats();
    }
    function renderList() {
      docList.replaceChildren(...store.docs.map(d => {
        const row = el('div', 'wdoc-item' + (d.id === store.activeId ? ' on' : ''));
        const open = el('button', 'wdoc-item-btn', d.title || 'Untitled');
        open.onclick = () => { store.activeId = d.id; save(); loadActive(); };
        row.append(open);
        if (store.docs.length > 1) {
          const del = el('button', 'tb-btn danger sm', '×');
          del.onclick = (e) => {
            e.stopPropagation();
            store.docs = store.docs.filter(x => x.id !== d.id);
            if (store.activeId === d.id) store.activeId = store.docs[0].id;
            save(); loadActive();
          };
          row.append(del);
        }
        return row;
      }));
    }
    function loadActive() {
      const d = curDoc();
      titleInp.value = d.title;
      paper.innerHTML = d.html;
      paper.classList.toggle('dark', darkPaper);
      renderList();
      updateStats();
    }
    function htmlToMd(node) {
      let out = '';
      node.childNodes.forEach(n => {
        if (n.nodeType === 3) out += n.nodeValue;
        else if (n.nodeType === 1) {
          const tag = n.tagName.toLowerCase();
          const inner = htmlToMd(n);
          if (tag === 'h1') out += `# ${inner}\n\n`;
          else if (tag === 'h2') out += `## ${inner}\n\n`;
          else if (tag === 'h3') out += `### ${inner}\n\n`;
          else if (tag === 'strong' || tag === 'b') out += `**${inner}**`;
          else if (tag === 'em' || tag === 'i') out += `*${inner}*`;
          else if (tag === 'li') out += `- ${inner}\n`;
          else if (tag === 'blockquote') out += `> ${inner}\n\n`;
          else if (tag === 'hr') out += `---\n\n`;
          else if (tag === 'br') out += '\n';
          else if (tag === 'p' || tag === 'div') out += `${inner}\n\n`;
          else out += inner;
        }
      });
      return out;
    }

    titleInp.oninput = () => { curDoc().title = titleInp.value; save(); renderList(); };
    paper.addEventListener('input', syncFromPaper);
    paperToggle.onclick = () => { darkPaper = !darkPaper; paper.classList.toggle('dark', darkPaper); };
    newBtn.onclick = () => {
      const d = { id: uid('doc'), title: zh ? `文档 ${store.docs.length + 1}` : `Doc ${store.docs.length + 1}`, html: '<p></p>', updatedAt: Date.now() };
      store.docs.unshift(d); store.activeId = d.id; save(); loadActive();
    };
    impBtn.onclick = () => pickFile('.txt,.md,.html', (txt, name) => {
      const safe = txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const d = { id: uid('doc'), title: name.replace(/\.[^.]+$/, ''), html: name.endsWith('.html') ? txt.replace(/<script[\s\S]*?<\/script>/gi, '') : `<p>${safe.replace(/\n+/g, '</p><p>')}</p>`, updatedAt: Date.now() };
      store.docs.unshift(d); store.activeId = d.id; save(); loadActive();
    });
    expMdBtn.onclick = () => downloadBlob(new Blob([htmlToMd(paper).trim() + '\n'], { type: 'text/markdown;charset=utf-8' }), `${curDoc().title || 'doc'}.md`);
    expHtmlBtn.onclick = () => {
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${curDoc().title.replace(/</g, '&lt;')}</title><style>body{max-width:780px;margin:40px auto;padding:0 20px;font:15px/1.7 system-ui,sans-serif}</style></head><body>${paper.innerHTML}</body></html>`;
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${curDoc().title || 'doc'}.html`);
    };
    printBtn.onclick = () => window.print();

    loadActive();
  };

  // ---------- 3. Presentation (16:9 Slide Deck Editor + Present Mode) ----------
  const PRES_KEY = 'webide.toolbox.presentation.v1';
  const PRES_THEMES = [
    { id: 'midnight', name: 'Midnight', bg: '#0f172a', fg: '#f8fafc', accent: '#38bdf8' },
    { id: 'obsidian', name: 'Obsidian', bg: '#111118', fg: '#f4f4f5', accent: '#a78bfa' },
    { id: 'forest', name: 'Forest', bg: '#0d2219', fg: '#ecfdf5', accent: '#34d399' },
    { id: 'light', name: 'Paper', bg: '#ffffff', fg: '#0f172a', accent: '#2563eb' },
    { id: 'sunset', name: 'Sunset', bg: '#261020', fg: '#fff1f2', accent: '#fb7185' },
  ];

  M.presentation = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let deck = loadJson(PRES_KEY, null);
    if (!deck || !Array.isArray(deck.slides) || !deck.slides.length) {
      deck = {
        theme: 'midnight',
        active: 0,
        slides: [
          {
            id: uid('s'),
            notes: zh ? '开场介绍' : 'Opening slide',
            items: [
              { id: uid('el'), type: 'text', x: 80, y: 150, w: 640, h: 90, text: zh ? '本地演示文稿' : 'Local Slide Deck', fs: 42, color: '#ffffff', bg: 'transparent' },
              { id: uid('el'), type: 'text', x: 80, y: 260, w: 640, h: 54, text: zh ? '100% 浏览器本地编辑 · 全屏放映 · 零上传' : '100% Browser-Local · Fullscreen Present · Zero Upload', fs: 20, color: '#94a3b8', bg: 'transparent' },
              { id: uid('el'), type: 'rect', x: 80, y: 120, w: 90, h: 8, bg: '#38bdf8', color: '#38bdf8', text: '' },
            ],
          },
        ],
      };
    }
    let selItemId = null;
    const save = () => saveJson(PRES_KEY, deck);
    const theme = () => PRES_THEMES.find(t => t.id === deck.theme) || PRES_THEMES[0];
    const curSlide = () => deck.slides[Math.min(deck.active, deck.slides.length - 1)];

    const shell = el('div', 'pres-shell');
    const bar = el('div', 'tb-row');
    const addSlideBtn = el('button', 'tb-btn sm', zh ? '+ 幻灯片' : '+ Slide');
    const dupSlideBtn = el('button', 'tb-btn sec sm', zh ? '复制页' : 'Duplicate');
    const delSlideBtn = el('button', 'tb-btn danger sm', zh ? '删页' : 'Delete');
    const addTxtBtn = el('button', 'tb-btn sec sm', zh ? '+ 文本' : '+ Text');
    const addRectBtn = el('button', 'tb-btn sec sm', zh ? '+ 矩形' : '+ Rect');
    const addCircBtn = el('button', 'tb-btn sec sm', zh ? '+ 圆形' : '+ Circle');
    const themeSel = el('select', 'tb-sel'); themeSel.style.width = '110px';
    PRES_THEMES.forEach(t => { const o = el('option', '', t.name); o.value = t.id; if (t.id === deck.theme) o.selected = true; themeSel.append(o); });
    const presentBtn = el('button', 'tb-btn sm', zh ? '▶ 放映' : '▶ Present');
    const expHtmlBtn = el('button', 'tb-btn sec sm', zh ? '导出HTML' : 'HTML');
    const expJsonBtn = el('button', 'tb-btn sec sm', 'JSON');
    bar.append(addSlideBtn, dupSlideBtn, delSlideBtn, addTxtBtn, addRectBtn, addCircBtn, themeSel, el('span', 'sp'), presentBtn, expHtmlBtn, expJsonBtn);

    const body = el('div', 'pres-body');
    const rail = el('div', 'pres-rail');
    const center = el('div', 'pres-center');
    const stageWrap = el('div', 'pres-stage-wrap');
    const stage = el('div', 'pres-stage');
    stageWrap.append(stage);
    const notesTa = el('textarea', 'tb-ta');
    notesTa.style.minHeight = '56px';
    notesTa.placeholder = zh ? '演讲者备注…' : 'Speaker notes…';
    center.append(stageWrap, notesTa);

    const insp = el('div', 'pres-insp');
    body.append(rail, center, insp);
    shell.append(bar, body);
    root.replaceChildren(shell);

    function renderRail() {
      const th = theme();
      rail.replaceChildren(...deck.slides.map((s, idx) => {
        const card = el('button', 'pres-thumb' + (idx === deck.active ? ' on' : ''));
        card.style.background = th.bg;
        card.style.color = th.fg;
        card.append(el('span', 'tb-mono', String(idx + 1)));
        const firstTxt = s.items.find(it => it.type === 'text')?.text || '';
        card.append(el('span', 'pres-thumb-t', firstTxt.slice(0, 24) || (zh ? '空白页' : 'Blank')));
        card.onclick = () => { deck.active = idx; selItemId = null; save(); render(); };
        return card;
      }));
    }

    function renderStage() {
      const s = curSlide();
      const th = theme();
      stage.style.background = th.bg;
      stage.style.color = th.fg;
      const nodes = s.items.map(it => {
        const node = el('div', 'pres-item' + (it.id === selItemId ? ' on' : ''));
        node.style.left = `${it.x}px`;
        node.style.top = `${it.y}px`;
        node.style.width = `${it.w}px`;
        node.style.height = `${it.h}px`;
        if (it.type === 'rect' || it.type === 'circle') {
          node.style.background = it.bg || th.accent;
          node.style.borderRadius = it.type === 'circle' ? '50%' : '8px';
        } else if (it.type === 'text') {
          node.textContent = it.text || '';
          node.style.fontSize = `${it.fs || 24}px`;
          node.style.color = it.color || th.fg;
          node.style.background = it.bg || 'transparent';
        }
        node.onpointerdown = (ev) => {
          ev.stopPropagation();
          selItemId = it.id;
          const sx = ev.clientX, sy = ev.clientY, ox = it.x, oy = it.y;
          const rect = stage.getBoundingClientRect();
          const scale = rect.width / 800 || 1;
          node.setPointerCapture?.(ev.pointerId);
          const onMove = mv => {
            it.x = Math.round(ox + (mv.clientX - sx) / scale);
            it.y = Math.round(oy + (mv.clientY - sy) / scale);
            node.style.left = `${it.x}px`;
            node.style.top = `${it.y}px`;
          };
          const onUp = () => {
            node.removeEventListener('pointermove', onMove);
            node.removeEventListener('pointerup', onUp);
            save();
            renderInsp();
          };
          node.addEventListener('pointermove', onMove);
          node.addEventListener('pointerup', onUp);
          renderStage();
          renderInsp();
        };
        return node;
      });
      stage.replaceChildren(...nodes);
      notesTa.value = s.notes || '';
    }

    function renderInsp() {
      const s = curSlide();
      const it = s.items.find(x => x.id === selItemId);
      if (!it) {
        insp.replaceChildren(el('div', 'tb-lbl', zh ? '点击画布上的元素进行编辑' : 'Select an element on the slide to edit'));
        return;
      }
      const col = el('div', 'tb-col');
      col.append(el('div', 'tb-lbl', it.type.toUpperCase()));
      if (it.type === 'text') {
        const ta = el('textarea', 'tb-ta'); ta.style.minHeight = '70px'; ta.value = it.text || '';
        ta.oninput = () => { it.text = ta.value; save(); renderStage(); renderRail(); };
        const fsInp = el('input', 'tb-inp'); fsInp.type = 'number'; fsInp.value = String(it.fs || 24);
        fsInp.oninput = () => { it.fs = Number(fsInp.value) || 24; save(); renderStage(); };
        const cInp = el('input'); cInp.type = 'color'; cInp.value = it.color?.startsWith('#') ? it.color : '#ffffff';
        cInp.oninput = () => { it.color = cInp.value; save(); renderStage(); };
        col.append(ta, el('div', 'tb-lbl', zh ? '字号' : 'Font size'), fsInp, el('div', 'tb-lbl', zh ? '颜色' : 'Color'), cInp);
      } else {
        const bgInp = el('input'); bgInp.type = 'color'; bgInp.value = it.bg?.startsWith('#') ? it.bg : '#38bdf8';
        bgInp.oninput = () => { it.bg = bgInp.value; save(); renderStage(); };
        col.append(el('div', 'tb-lbl', zh ? '填充色' : 'Fill'), bgInp);
      }
      const wh = el('div', 'tb-grid2');
      const wInp = el('input', 'tb-inp'); wInp.type = 'number'; wInp.value = String(it.w);
      const hInp = el('input', 'tb-inp'); hInp.type = 'number'; hInp.value = String(it.h);
      wInp.oninput = () => { it.w = Math.max(12, Number(wInp.value) || 100); save(); renderStage(); };
      hInp.oninput = () => { it.h = Math.max(8, Number(hInp.value) || 40); save(); renderStage(); };
      wh.append(wInp, hInp);
      const del = el('button', 'tb-btn danger sm', zh ? '删除元素' : 'Delete Element');
      del.onclick = () => { s.items = s.items.filter(x => x.id !== it.id); selItemId = null; save(); render(); };
      col.append(el('div', 'tb-lbl', 'W / H'), wh, del);
      insp.replaceChildren(col);
    }

    function render() { renderRail(); renderStage(); renderInsp(); }

    stage.onclick = () => { selItemId = null; renderStage(); renderInsp(); };
    notesTa.oninput = () => { curSlide().notes = notesTa.value; save(); };
    themeSel.onchange = () => { deck.theme = themeSel.value; save(); render(); };
    addSlideBtn.onclick = () => {
      deck.slides.push({ id: uid('s'), notes: '', items: [{ id: uid('el'), type: 'text', x: 70, y: 120, w: 660, h: 70, text: zh ? '新幻灯片标题' : 'New Slide Title', fs: 34, color: theme().fg, bg: 'transparent' }] });
      deck.active = deck.slides.length - 1; selItemId = null; save(); render();
    };
    dupSlideBtn.onclick = () => {
      const cp = JSON.parse(JSON.stringify(curSlide()));
      cp.id = uid('s'); cp.items.forEach(x => { x.id = uid('el'); });
      deck.slides.splice(deck.active + 1, 0, cp);
      deck.active++; save(); render();
    };
    delSlideBtn.onclick = () => {
      if (deck.slides.length <= 1) return;
      deck.slides.splice(deck.active, 1);
      deck.active = Math.max(0, deck.active - 1);
      selItemId = null; save(); render();
    };
    addTxtBtn.onclick = () => {
      const it = { id: uid('el'), type: 'text', x: 100, y: 160, w: 320, h: 56, text: zh ? '双击或右侧编辑文本' : 'Edit text in inspector', fs: 22, color: theme().fg, bg: 'transparent' };
      curSlide().items.push(it); selItemId = it.id; save(); render();
    };
    addRectBtn.onclick = () => {
      const it = { id: uid('el'), type: 'rect', x: 180, y: 180, w: 180, h: 110, bg: theme().accent, color: theme().accent, text: '' };
      curSlide().items.push(it); selItemId = it.id; save(); render();
    };
    addCircBtn.onclick = () => {
      const it = { id: uid('el'), type: 'circle', x: 240, y: 180, w: 120, h: 120, bg: theme().accent, color: theme().accent, text: '' };
      curSlide().items.push(it); selItemId = it.id; save(); render();
    };
    presentBtn.onclick = () => {
      stageWrap.requestFullscreen?.().catch(() => {});
      const onKey = (e) => {
        if (e.key === 'ArrowRight' || e.key === ' ') { if (deck.active < deck.slides.length - 1) { deck.active++; render(); } }
        else if (e.key === 'ArrowLeft') { if (deck.active > 0) { deck.active--; render(); } }
        else if (e.key === 'Escape') document.removeEventListener('keydown', onKey);
      };
      document.addEventListener('keydown', onKey);
      ctx.onUnmount(() => document.removeEventListener('keydown', onKey));
    };
    expJsonBtn.onclick = () => downloadBlob(new Blob([JSON.stringify(deck, null, 2)], { type: 'application/json' }), 'presentation.json');
    expHtmlBtn.onclick = () => {
      const th = theme();
      const slidesHtml = deck.slides.map(s => `<section style="width:800px;height:450px;position:relative;background:${th.bg};color:${th.fg};margin:24px auto;border-radius:10px;overflow:hidden">` +
        s.items.map(it => it.type === 'text'
          ? `<div style="position:absolute;left:${it.x}px;top:${it.y}px;width:${it.w}px;height:${it.h}px;font-size:${it.fs || 22}px;color:${it.color || th.fg}">${String(it.text || '').replace(/</g, '&lt;')}</div>`
          : `<div style="position:absolute;left:${it.x}px;top:${it.y}px;width:${it.w}px;height:${it.h}px;background:${it.bg || th.accent};border-radius:${it.type === 'circle' ? '50%' : '8px'}"></div>`
        ).join('') + '</section>').join('');
      downloadBlob(new Blob([`<!doctype html><html><body style="background:#050509;font-family:system-ui,sans-serif">${slidesHtml}</body></html>`], { type: 'text/html' }), 'presentation.html');
    };

    render();
  };

  // ---------- 4. Whiteboard (Pan/Zoom Canvas + Shapes + Sticky Notes + PNG/SVG Export) ----------
  const WB_KEY = 'webide.toolbox.whiteboard.v1';

  M.whiteboard = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let items = loadJson(WB_KEY, []);
    if (!Array.isArray(items)) items = [];
    let undoStack = [];
    let tool = 'pen', color = '#38bdf8', width = 3, fill = false, zoom = 1, panX = 0, panY = 0;
    let drawStart = null, draft = null;
    const save = () => saveJson(WB_KEY, items);
    const snapshot = () => { undoStack.push(JSON.stringify(items)); if (undoStack.length > 40) undoStack.shift(); };

    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const toolBtns = new Map();
    for (const [id, lbl] of [
      ['pen', zh ? '画笔' : 'Pen'], ['line', zh ? '直线' : 'Line'], ['arrow', zh ? '箭头' : 'Arrow'],
      ['rect', zh ? '矩形' : 'Rect'], ['ellipse', zh ? '椭圆' : 'Ellipse'], ['sticky', zh ? '便签' : 'Sticky'],
      ['text', zh ? '文字' : 'Text'], ['pan', zh ? '平移' : 'Pan'],
    ]) {
      const b = el('button', 'tb-tab' + (id === tool ? ' on' : ''), lbl);
      b.onclick = () => { tool = id; toolBtns.forEach((n, k) => n.classList.toggle('on', k === id)); };
      toolBtns.set(id, b); bar.append(b);
    }
    const cInp = el('input'); cInp.type = 'color'; cInp.value = color; cInp.oninput = () => { color = cInp.value; };
    const wInp = el('select', 'tb-sel'); wInp.style.width = '68px';
    [2, 3, 5, 8, 12].forEach(w => { const o = el('option', '', w + 'px'); o.value = String(w); if (w === width) o.selected = true; wInp.append(o); });
    wInp.onchange = () => { width = Number(wInp.value) || 3; };
    const fillLbl = el('label', 'tb-row'); fillLbl.style.fontSize = '12px';
    const fillChk = el('input'); fillChk.type = 'checkbox'; fillChk.onchange = () => { fill = fillChk.checked; };
    fillLbl.append(fillChk, el('span', '', zh ? '填充' : 'Fill'));
    const undoBtn = el('button', 'tb-btn sec sm', zh ? '撤销' : 'Undo');
    const clearBtn = el('button', 'tb-btn danger sm', zh ? '清空' : 'Clear');
    const pngBtn = el('button', 'tb-btn sec sm', 'PNG');
    const svgBtn = el('button', 'tb-btn sec sm', 'SVG');
    bar.append(cInp, wInp, fillLbl, el('span', 'sp'), undoBtn, clearBtn, pngBtn, svgBtn);

    const stage = el('div', 'cv-stage');
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    canvas.className = 'cv-canvas';
    stage.append(canvas);
    shell.append(bar, stage);
    root.replaceChildren(shell);

    const g = canvas.getContext('2d');
    const toWorld = (ev) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - r.left) * (canvas.width / r.width) - panX) / zoom,
        y: ((ev.clientY - r.top) * (canvas.height / r.height) - panY) / zoom,
      };
    };

    function drawItem(ctx2, it) {
      ctx2.save();
      ctx2.strokeStyle = it.color || '#38bdf8';
      ctx2.fillStyle = it.color || '#38bdf8';
      ctx2.lineWidth = it.width || 3;
      ctx2.lineCap = 'round';
      ctx2.lineJoin = 'round';
      if (it.type === 'pen' && it.pts?.length > 1) {
        ctx2.beginPath();
        ctx2.moveTo(it.pts[0].x, it.pts[0].y);
        for (let i = 1; i < it.pts.length; i++) ctx2.lineTo(it.pts[i].x, it.pts[i].y);
        ctx2.stroke();
      } else if (it.type === 'line' || it.type === 'arrow') {
        ctx2.beginPath(); ctx2.moveTo(it.x1, it.y1); ctx2.lineTo(it.x2, it.y2); ctx2.stroke();
        if (it.type === 'arrow') {
          const ang = Math.atan2(it.y2 - it.y1, it.x2 - it.x1), L = 14;
          ctx2.beginPath();
          ctx2.moveTo(it.x2, it.y2);
          ctx2.lineTo(it.x2 - L * Math.cos(ang - 0.45), it.y2 - L * Math.sin(ang - 0.45));
          ctx2.moveTo(it.x2, it.y2);
          ctx2.lineTo(it.x2 - L * Math.cos(ang + 0.45), it.y2 - L * Math.sin(ang + 0.45));
          ctx2.stroke();
        }
      } else if (it.type === 'rect') {
        if (it.fill) ctx2.fillRect(it.x, it.y, it.w, it.h);
        else ctx2.strokeRect(it.x, it.y, it.w, it.h);
      } else if (it.type === 'ellipse') {
        ctx2.beginPath();
        ctx2.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w / 2), Math.abs(it.h / 2), 0, 0, Math.PI * 2);
        if (it.fill) ctx2.fill(); else ctx2.stroke();
      } else if (it.type === 'sticky') {
        ctx2.fillStyle = '#fef08a';
        ctx2.fillRect(it.x, it.y, 170, 120);
        ctx2.strokeStyle = '#eab308'; ctx2.strokeRect(it.x, it.y, 170, 120);
        ctx2.fillStyle = '#18181b'; ctx2.font = '14px system-ui, sans-serif';
        ctx2.fillText(String(it.text || '').slice(0, 24), it.x + 10, it.y + 28);
      } else if (it.type === 'text') {
        ctx2.font = `${Math.max(14, (it.width || 3) * 5)}px system-ui, sans-serif`;
        ctx2.fillText(it.text || '', it.x, it.y);
      }
      ctx2.restore();
    }

    function render() {
      g.save();
      g.fillStyle = '#09090f';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.translate(panX, panY);
      g.scale(zoom, zoom);
      // Grid dots
      g.fillStyle = '#ffffff18';
      for (let x = -200; x <= 1480; x += 32) {
        for (let y = -200; y <= 920; y += 32) g.fillRect(x, y, 2, 2);
      }
      for (const it of items) drawItem(g, it);
      if (draft) drawItem(g, draft);
      g.restore();
    }

    canvas.onpointerdown = (ev) => {
      const p = toWorld(ev);
      if (tool === 'pan') {
        drawStart = { px: ev.clientX, py: ev.clientY, opX: panX, opY: panY };
        return;
      }
      if (tool === 'sticky' || tool === 'text') {
        const txt = window.prompt(tool === 'sticky' ? (zh ? '便签内容：' : 'Sticky text:') : (zh ? '文字内容：' : 'Text:'));
        if (!txt) return;
        snapshot();
        items.push({ type: tool, x: p.x, y: p.y, text: txt, color, width });
        save(); render(); return;
      }
      drawStart = p;
      snapshot();
      if (tool === 'pen') draft = { type: 'pen', pts: [p], color, width };
      else if (tool === 'line' || tool === 'arrow') draft = { type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color, width };
      else draft = { type: tool, x: p.x, y: p.y, w: 0, h: 0, color, width, fill };
      canvas.setPointerCapture?.(ev.pointerId);
    };
    canvas.onpointermove = (ev) => {
      if (!drawStart) return;
      if (tool === 'pan') {
        panX = drawStart.opX + (ev.clientX - drawStart.px);
        panY = drawStart.opY + (ev.clientY - drawStart.py);
        render(); return;
      }
      const p = toWorld(ev);
      if (draft.type === 'pen') draft.pts.push(p);
      else if (draft.type === 'line' || draft.type === 'arrow') { draft.x2 = p.x; draft.y2 = p.y; }
      else { draft.w = p.x - drawStart.x; draft.h = p.y - drawStart.y; }
      render();
    };
    canvas.onpointerup = () => {
      if (draft) { items.push(draft); draft = null; save(); }
      drawStart = null;
      render();
    };
    canvas.onwheel = (ev) => {
      ev.preventDefault();
      zoom = Math.max(0.4, Math.min(3, zoom * (ev.deltaY < 0 ? 1.1 : 0.9)));
      render();
    };

    undoBtn.onclick = () => {
      if (!undoStack.length) return;
      items = JSON.parse(undoStack.pop());
      save(); render();
    };
    clearBtn.onclick = () => { snapshot(); items = []; save(); render(); };
    pngBtn.onclick = () => canvas.toBlob(b => b && downloadBlob(b, 'whiteboard.png'), 'image/png');
    svgBtn.onclick = () => {
      const body = items.map(it => {
        if (it.type === 'pen' && it.pts?.length > 1) return `<polyline fill="none" stroke="${it.color}" stroke-width="${it.width}" points="${it.pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"/>`;
        if (it.type === 'line' || it.type === 'arrow') return `<line x1="${it.x1}" y1="${it.y1}" x2="${it.x2}" y2="${it.y2}" stroke="${it.color}" stroke-width="${it.width}"/>`;
        if (it.type === 'rect') return `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="${it.fill ? it.color : 'none'}" stroke="${it.color}" stroke-width="${it.width}"/>`;
        if (it.type === 'ellipse') return `<ellipse cx="${it.x + it.w / 2}" cy="${it.y + it.h / 2}" rx="${Math.abs(it.w / 2)}" ry="${Math.abs(it.h / 2)}" fill="${it.fill ? it.color : 'none'}" stroke="${it.color}" stroke-width="${it.width}"/>`;
        if (it.type === 'text') return `<text x="${it.x}" y="${it.y}" fill="${it.color}" font-size="16">${String(it.text || '').replace(/</g, '&lt;')}</text>`;
        return '';
      }).join('\n');
      downloadBlob(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" style="background:#09090f">${body}</svg>`], { type: 'image/svg+xml' }), 'whiteboard.svg');
    };

    render();
  };

  // ---------- 5. Records (Local Airtable-Style Multi-Table & Kanban View) ----------
  const REC_KEY = 'webide.toolbox.records.v1';

  M.records = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let db = loadJson(REC_KEY, null);
    if (!db || !Array.isArray(db.tables) || !db.tables.length) {
      db = {
        active: 0,
        tables: [{
          name: zh ? '产品需求' : 'Roadmap',
          fields: [
            { id: 'title', name: zh ? '标题' : 'Title', type: 'text' },
            { id: 'status', name: zh ? '状态' : 'Status', type: 'select', options: ['Todo', 'Doing', 'Done'] },
            { id: 'score', name: zh ? '评分' : 'Score', type: 'number' },
            { id: 'done', name: zh ? '完成' : 'Shipped', type: 'checkbox' },
          ],
          rows: [
            { id: uid('r'), title: 'Local Spreadsheet', status: 'Done', score: 9, done: true },
            { id: uid('r'), title: 'Offline CAD Export', status: 'Doing', score: 8, done: false },
            { id: uid('r'), title: 'Keyboard Shortcuts', status: 'Todo', score: 7, done: false },
          ],
        }],
      };
    }
    let view = 'table', q = '';
    const save = () => saveJson(REC_KEY, db);
    const curTable = () => db.tables[Math.min(db.active, db.tables.length - 1)];

    const shell = el('div', 'ss-shell');
    const bar = el('div', 'tb-row');
    const tSel = el('select', 'tb-sel'); tSel.style.width = '140px';
    const addTblBtn = el('button', 'tb-btn sec sm', zh ? '+ 表' : '+ Table');
    const addFieldBtn = el('button', 'tb-btn sec sm', zh ? '+ 字段' : '+ Field');
    const addRowBtn = el('button', 'tb-btn sm', zh ? '+ 记录' : '+ Row');
    const qInp = el('input', 'tb-inp'); qInp.style.width = '160px'; qInp.placeholder = zh ? '搜索记录…' : 'Filter…';
    const vTblBtn = el('button', 'tb-tab on', zh ? '表格' : 'Table');
    const vKbBtn = el('button', 'tb-tab', zh ? '看板' : 'Kanban');
    const csvBtn = el('button', 'tb-btn sec sm', 'CSV');
    bar.append(tSel, addTblBtn, addFieldBtn, addRowBtn, qInp, el('span', 'sp'), vTblBtn, vKbBtn, csvBtn);

    const body = el('div', 'ss-wrap');
    shell.append(bar, body);
    root.replaceChildren(shell);

    function render() {
      tSel.replaceChildren(...db.tables.map((t, i) => {
        const o = el('option', '', t.name); o.value = String(i); o.selected = i === db.active; return o;
      }));
      vTblBtn.classList.toggle('on', view === 'table');
      vKbBtn.classList.toggle('on', view === 'kanban');

      const t = curTable();
      const needle = q.trim().toLowerCase();
      const rows = t.rows.filter(r => !needle || Object.values(r).some(v => String(v).toLowerCase().includes(needle)));

      if (view === 'kanban') {
        const selField = t.fields.find(f => f.type === 'select');
        const cols = selField ? (selField.options || ['Todo', 'Doing', 'Done']) : ['All'];
        const board = el('div', 'kb-board');
        for (const colVal of cols) {
          const col = el('div', 'kb-col');
          const list = selField ? rows.filter(r => (r[selField.id] || cols[0]) === colVal) : rows;
          col.append(el('div', 'tb-lbl', `${colVal} (${list.length})`));
          for (const r of list) {
            const card = el('div', 'kb-card');
            card.append(el('strong', '', r[t.fields[0]?.id] || '(untitled)'));
            if (selField) {
              const sel = el('select', 'tb-sel');
              cols.forEach(op => { const o = el('option', '', op); o.value = op; o.selected = r[selField.id] === op; sel.append(o); });
              sel.onchange = () => { r[selField.id] = sel.value; save(); render(); };
              card.append(sel);
            }
            col.append(card);
          }
          board.append(col);
        }
        body.replaceChildren(board);
        return;
      }

      const tbl = el('table', 'tb-table');
      const thead = el('thead'), htr = el('tr');
      t.fields.forEach(f => htr.append(el('th', '', `${f.name} (${f.type})`)));
      htr.append(el('th', '', ''));
      thead.append(htr);
      const tbody = el('tbody');
      for (const r of rows) {
        const tr = el('tr');
        for (const f of t.fields) {
          const td = el('td');
          if (f.type === 'checkbox') {
            const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!r[f.id];
            cb.onchange = () => { r[f.id] = cb.checked; save(); };
            td.append(cb);
          } else if (f.type === 'select') {
            const sel = el('select', 'tb-sel');
            (f.options || ['Todo', 'Doing', 'Done']).forEach(op => {
              const o = el('option', '', op); o.value = op; o.selected = r[f.id] === op; sel.append(o);
            });
            sel.onchange = () => { r[f.id] = sel.value; save(); };
            td.append(sel);
          } else {
            const inp = el('input', 'tb-inp');
            inp.type = f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text';
            inp.value = r[f.id] ?? '';
            inp.onchange = () => { r[f.id] = f.type === 'number' ? Number(inp.value) : inp.value; save(); };
            td.append(inp);
          }
          tr.append(td);
        }
        const del = el('button', 'tb-btn danger sm', '×');
        del.onclick = () => { t.rows = t.rows.filter(x => x.id !== r.id); save(); render(); };
        const actTd = el('td'); actTd.append(del); tr.append(actTd);
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      body.replaceChildren(tbl);
    }

    tSel.onchange = () => { db.active = Number(tSel.value) || 0; save(); render(); };
    addTblBtn.onclick = () => {
      const name = window.prompt(zh ? '表名：' : 'Table name:');
      if (!name?.trim()) return;
      db.tables.push({ name: name.trim(), fields: [{ id: 'title', name: 'Name', type: 'text' }, { id: 'status', name: 'Status', type: 'select', options: ['Todo', 'Doing', 'Done'] }], rows: [] });
      db.active = db.tables.length - 1; save(); render();
    };
    addFieldBtn.onclick = () => {
      const name = window.prompt(zh ? '字段名：' : 'Field name:');
      if (!name?.trim()) return;
      const type = (window.prompt(zh ? '类型 (text/number/select/checkbox/date)：' : 'Type (text/number/select/checkbox/date):', 'text') || 'text').trim();
      curTable().fields.push({ id: uid('f'), name: name.trim(), type: ['text', 'number', 'select', 'checkbox', 'date'].includes(type) ? type : 'text', options: type === 'select' ? ['Todo', 'Doing', 'Done'] : undefined });
      save(); render();
    };
    addRowBtn.onclick = () => {
      const row = { id: uid('r') };
      curTable().fields.forEach(f => { row[f.id] = f.type === 'checkbox' ? false : f.type === 'number' ? 0 : f.type === 'select' ? (f.options?.[0] || '') : ''; });
      curTable().rows.push(row); save(); render();
    };
    qInp.oninput = () => { q = qInp.value; render(); };
    vTblBtn.onclick = () => { view = 'table'; render(); };
    vKbBtn.onclick = () => { view = 'kanban'; render(); };
    csvBtn.onclick = () => {
      const t = curTable();
      const head = t.fields.map(f => csvEscape(f.name)).join(',');
      const bodyRows = t.rows.map(r => t.fields.map(f => csvEscape(r[f.id])).join(','));
      downloadBlob(new Blob([[head, ...bodyRows].join('\n')], { type: 'text/csv;charset=utf-8' }), `${t.name}.csv`);
    };

    render();
  };
})();
