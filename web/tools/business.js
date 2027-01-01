/* WebIDE Developer Toolbox — Native Browser-Local Finance & Business Suite (6 Tier A tools)
 * accounting, invoicing, captable, crm, inventory, contacts
 * 100% localStorage-persisted, zero cloud, zero external dependencies.
 */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const load = (k, d) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const uid = (p = 'b') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const money = (n, cur = '$') => `${cur}${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // ---------- 1. Accounting (Double-Entry Ledger + Trial Balance + P&L + Balance Sheet) ----------
  const ACC_KEY = 'webide.toolbox.accounting.v1';

  M.accounting = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    const ACCOUNTS = [
      { id: 'cash', name: 'Cash', type: 'Asset' },
      { id: 'ar', name: 'Accounts Receivable', type: 'Asset' },
      { id: 'equity', name: 'Owner Equity', type: 'Equity' },
      { id: 'rev', name: 'Service Revenue', type: 'Revenue' },
      { id: 'exp', name: 'Hosting Expense', type: 'Expense' },
    ];
    let entries = load(ACC_KEY, [
      { id: uid('je'), date: '2027-01-01', memo: 'Initial Capital', debit: 'cash', credit: 'equity', amount: 10000 },
      { id: uid('je'), date: '2027-01-02', memo: 'Client Retainer', debit: 'cash', credit: 'rev', amount: 3500 },
      { id: uid('je'), date: '2027-01-03', memo: 'VPS Server Bill', debit: 'exp', credit: 'cash', amount: 240 },
    ]);
    let tab = 'journal';

    const tabs = el('div', 'tb-tabs');
    const form = el('div', 'tb-row');
    const memoInp = el('input', 'tb-inp'); memoInp.style.flex = '1'; memoInp.placeholder = zh ? '摘要（如 收到客户款）' : 'Memo';
    const dSel = el('select', 'tb-sel'); dSel.style.width = '140px';
    const cSel = el('select', 'tb-sel'); cSel.style.width = '140px';
    ACCOUNTS.forEach(a => {
      const o1 = el('option', '', `Dr: ${a.name}`); o1.value = a.id; dSel.append(o1);
      const o2 = el('option', '', `Cr: ${a.name}`); o2.value = a.id; cSel.append(o2);
    });
    cSel.value = 'rev';
    const amtInp = el('input', 'tb-inp'); amtInp.type = 'number'; amtInp.placeholder = 'Amount'; amtInp.style.width = '110px';
    const postBtn = el('button', 'tb-btn sm', zh ? '过账' : 'Post');
    const csvBtn = el('button', 'tb-btn sec sm', 'CSV');
    form.append(memoInp, dSel, cSel, amtInp, postBtn, csvBtn);

    const view = el('div', 'tb-col');
    root.append(tabs, form, view);

    function balances() {
      const bal = {}; ACCOUNTS.forEach(a => { bal[a.id] = 0; });
      entries.forEach(e => { bal[e.debit] = (bal[e.debit] || 0) + e.amount; bal[e.credit] = (bal[e.credit] || 0) - e.amount; });
      return bal;
    }
    function render() {
      tabs.replaceChildren(...[['journal', zh ? '日记账' : 'Journal'], ['tb', zh ? '试算平衡' : 'Trial Balance'], ['pnl', zh ? '损益表 P&L' : 'Income Statement']].map(([id, l]) => {
        const b = el('button', 'tb-tab' + (tab === id ? ' on' : ''), l); b.onclick = () => { tab = id; render(); }; return b;
      }));
      const bal = balances();
      if (tab === 'journal') {
        const tbl = el('table', 'tb-table');
        const tbody = el('tbody');
        entries.forEach(e => {
          const tr = el('tr');
          const del = el('button', 'tb-btn danger sm', '×');
          del.onclick = () => { entries = entries.filter(x => x.id !== e.id); save(ACC_KEY, entries); render(); };
          const tdD = el('td'); tdD.append(del);
          tr.append(el('td', 'tb-mono', e.date), el('td', '', e.memo), el('td', '', e.debit), el('td', '', e.credit), el('td', 'tb-mono', money(e.amount)), tdD);
          tbody.append(tr);
        });
        tbl.append(tbody); view.replaceChildren(tbl);
      } else if (tab === 'tb') {
        const tbl = el('table', 'tb-table');
        const tbody = el('tbody');
        let totDr = 0, totCr = 0;
        ACCOUNTS.forEach(a => {
          const v = bal[a.id] || 0;
          const dr = v > 0 ? v : 0, cr = v < 0 ? -v : 0;
          totDr += dr; totCr += cr;
          const tr = el('tr');
          tr.append(el('td', '', a.name), el('td', '', a.type), el('td', 'tb-mono', money(dr)), el('td', 'tb-mono', money(cr)));
          tbody.append(tr);
        });
        const sumTr = el('tr');
        sumTr.append(el('th', '', 'Total'), el('th', '', Math.abs(totDr - totCr) < 0.01 ? 'Balanced ✓' : 'Mismatch'), el('th', 'tb-mono', money(totDr)), el('th', 'tb-mono', money(totCr)));
        tbody.append(sumTr);
        tbl.append(tbody); view.replaceChildren(tbl);
      } else {
        const rev = -Math.min(0, bal.rev || 0);
        const exp = Math.max(0, bal.exp || 0);
        const net = rev - exp;
        const grid = el('div', 'tb-grid3');
        const mk = (k, v) => { const d = el('div', 'tb-kpi'); d.append(el('span', 'tb-kpi-v', v), el('span', 'tb-kpi-k', k)); return d; };
        grid.append(mk(zh ? '收入' : 'Revenue', money(rev)), mk(zh ? '支出' : 'Expense', money(exp)), mk(zh ? '净利润' : 'Net Income', money(net)));
        view.replaceChildren(grid);
      }
    }
    postBtn.onclick = () => {
      const amt = Number(amtInp.value);
      if (!amt || amt <= 0 || dSel.value === cSel.value) return;
      entries.unshift({ id: uid('je'), date: new Date().toISOString().slice(0, 10), memo: memoInp.value.trim() || 'Entry', debit: dSel.value, credit: cSel.value, amount: amt });
      memoInp.value = ''; amtInp.value = ''; save(ACC_KEY, entries); render();
    };
    csvBtn.onclick = () => {
      const lines = ['Date,Memo,Debit,Credit,Amount', ...entries.map(e => `${e.date},"${e.memo}",${e.debit},${e.credit},${e.amount}`)];
      downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), 'ledger.csv');
    };
    render();
  };

  // ---------- 2. Invoicing (Line Items + Tax + Discount + Print View) ----------
  const INV_KEY = 'webide.toolbox.invoicing.v1';

  M.invoicing = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let inv = load(INV_KEY, {
      number: 'INV-2027-001', client: 'Acme Studio', currency: '$', taxPct: 10, discount: 0,
      items: [{ desc: 'Web App Development', qty: 10, rate: 120 }, { desc: 'UI Polish & QA', qty: 4, rate: 100 }],
    });
    const head = el('div', 'tb-row');
    const numInp = el('input', 'tb-inp'); numInp.value = inv.number; numInp.style.width = '140px';
    const cliInp = el('input', 'tb-inp'); cliInp.value = inv.client; cliInp.style.flex = '1';
    const curSel = el('select', 'tb-sel'); curSel.style.width = '76px';
    ['$', '¥', '€', '£'].forEach(c => { const o = el('option', '', c); o.value = c; if (c === inv.currency) o.selected = true; curSel.append(o); });
    const taxInp = el('input', 'tb-inp'); taxInp.type = 'number'; taxInp.value = String(inv.taxPct); taxInp.style.width = '74px';
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 明细' : '+ Item');
    const prtBtn = el('button', 'tb-btn sec sm', zh ? '打印' : 'Print');
    const csvBtn = el('button', 'tb-btn sec sm', 'CSV');
    head.append(numInp, cliInp, curSel, el('span', 'tb-lbl', 'Tax%'), taxInp, addBtn, prtBtn, csvBtn);

    const tbl = el('table', 'tb-table');
    const totals = el('div', 'tb-grid3');
    root.append(head, tbl, totals);

    function render() {
      const tbody = el('tbody');
      inv.items.forEach((it, idx) => {
        const tr = el('tr');
        const dI = el('input', 'tb-inp'); dI.value = it.desc; dI.oninput = () => { it.desc = dI.value; save(INV_KEY, inv); };
        const qI = el('input', 'tb-inp'); qI.type = 'number'; qI.value = String(it.qty); qI.style.width = '80px'; qI.oninput = () => { it.qty = Number(qI.value) || 0; save(INV_KEY, inv); renderTotals(); };
        const rI = el('input', 'tb-inp'); rI.type = 'number'; rI.value = String(it.rate); rI.style.width = '100px'; rI.oninput = () => { it.rate = Number(rI.value) || 0; save(INV_KEY, inv); renderTotals(); };
        const del = el('button', 'tb-btn danger sm', '×'); del.onclick = () => { inv.items.splice(idx, 1); save(INV_KEY, inv); render(); };
        const c1 = el('td'), c2 = el('td'), c3 = el('td'), c4 = el('td');
        c1.append(dI); c2.append(qI); c3.append(rI); c4.append(del);
        tr.append(c1, c2, c3, el('td', 'tb-mono', money(it.qty * it.rate, inv.currency)), c4);
        tbody.append(tr);
      });
      const thead = el('thead'), htr = el('tr');
      [zh ? '项目' : 'Description', zh ? '数量' : 'Qty', zh ? '单价' : 'Rate', zh ? '小计' : 'Amount', ''].forEach(h => htr.append(el('th', '', h)));
      thead.append(htr);
      tbl.replaceChildren(thead, tbody);
      renderTotals();
    }
    function renderTotals() {
      const sub = inv.items.reduce((s, it) => s + it.qty * it.rate, 0);
      const tax = sub * (inv.taxPct / 100);
      const mk = (k, v) => { const d = el('div', 'tb-kpi'); d.append(el('span', 'tb-kpi-v', v), el('span', 'tb-kpi-k', k)); return d; };
      totals.replaceChildren(mk(zh ? '小计' : 'Subtotal', money(sub, inv.currency)), mk(zh ? '税额' : 'Tax', money(tax, inv.currency)), mk(zh ? '总计' : 'Total', money(sub + tax, inv.currency)));
    }
    numInp.oninput = () => { inv.number = numInp.value; save(INV_KEY, inv); };
    cliInp.oninput = () => { inv.client = cliInp.value; save(INV_KEY, inv); };
    curSel.onchange = () => { inv.currency = curSel.value; save(INV_KEY, inv); render(); };
    taxInp.oninput = () => { inv.taxPct = Number(taxInp.value) || 0; save(INV_KEY, inv); renderTotals(); };
    addBtn.onclick = () => { inv.items.push({ desc: 'New Item', qty: 1, rate: 100 }); save(INV_KEY, inv); render(); };
    prtBtn.onclick = () => window.print();
    csvBtn.onclick = () => {
      const lines = ['Description,Qty,Rate,Amount', ...inv.items.map(i => `"${i.desc}",${i.qty},${i.rate},${i.qty * i.rate}`)];
      downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), `${inv.number}.csv`);
    };
    render();
  };

  // ---------- 3. Cap Table (Equity Pie Chart + Dilution Simulator) ----------
  const CAP_KEY = 'webide.toolbox.captable.v1';

  M.captable = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    let holders = load(CAP_KEY, [
      { id: uid('h'), name: 'Founder A', shares: 4500000, color: '#3b82f6' },
      { id: uid('h'), name: 'Founder B', shares: 3500000, color: '#8b5cf6' },
      { id: uid('h'), name: 'Option Pool', shares: 1000000, color: '#10b981' },
      { id: uid('h'), name: 'Seed Investor', shares: 1000000, color: '#f59e0b' },
    ]);
    let preMoney = 12000000, raiseAmt = 3000000;

    const sim = el('div', 'tb-row');
    const preI = el('input', 'tb-inp'); preI.type = 'number'; preI.value = String(preMoney); preI.style.width = '140px';
    const raiseI = el('input', 'tb-inp'); raiseI.type = 'number'; raiseI.value = String(raiseAmt); raiseI.style.width = '140px';
    const nameI = el('input', 'tb-inp'); nameI.placeholder = zh ? '股东名称' : 'Stakeholder'; nameI.style.width = '130px';
    const shI = el('input', 'tb-inp'); shI.type = 'number'; shI.placeholder = zh ? '股数' : 'Shares'; shI.style.width = '120px';
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 添加' : '+ Add');
    sim.append(el('span', 'tb-lbl', zh ? '投前估值' : 'Pre-Money'), preI, el('span', 'tb-lbl', zh ? '融资金额' : 'Raise'), raiseI, nameI, shI, addBtn);

    const kpi = el('div', 'tb-grid3');
    const tbl = el('table', 'tb-table');
    root.append(sim, kpi, tbl);

    function render() {
      const total = Math.max(1, holders.reduce((s, h) => s + h.shares, 0));
      const post = preMoney + raiseAmt;
      const pps = preMoney / total;
      const newShares = Math.round(raiseAmt / Math.max(0.0001, pps));
      const postTotal = total + newShares;
      const mk = (k, v) => { const d = el('div', 'tb-kpi'); d.append(el('span', 'tb-kpi-v', v), el('span', 'tb-kpi-k', k)); return d; };
      kpi.replaceChildren(
        mk(zh ? '投后估值' : 'Post-Money', money(post)),
        mk(zh ? '每股价格' : 'Share Price', `$${pps.toFixed(4)}`),
        mk(zh ? '本轮稀释' : 'New Dilution', `${((newShares / postTotal) * 100).toFixed(2)}%`),
      );
      const tbody = el('tbody');
      holders.forEach(h => {
        const tr = el('tr');
        const del = el('button', 'tb-btn danger sm', '×');
        del.onclick = () => { holders = holders.filter(x => x.id !== h.id); save(CAP_KEY, holders); render(); };
        const tdD = el('td'); tdD.append(del);
        tr.append(
          el('td', '', h.name),
          el('td', 'tb-mono', h.shares.toLocaleString()),
          el('td', 'tb-mono', `${((h.shares / total) * 100).toFixed(2)}%`),
          el('td', 'tb-mono', `${((h.shares / postTotal) * 100).toFixed(2)}%`),
          tdD
        );
        tbody.append(tr);
      });
      const thead = el('thead'), htr = el('tr');
      [zh ? '股东' : 'Stakeholder', zh ? '股数' : 'Shares', zh ? '当前占比' : 'Current %', zh ? '融后占比' : 'Post-Round %', ''].forEach(t => htr.append(el('th', '', t)));
      thead.append(htr);
      tbl.replaceChildren(thead, tbody);
    }
    preI.oninput = () => { preMoney = Math.max(1, Number(preI.value) || 0); render(); };
    raiseI.oninput = () => { raiseAmt = Math.max(0, Number(raiseI.value) || 0); render(); };
    addBtn.onclick = () => {
      if (!nameI.value.trim() || !Number(shI.value)) return;
      holders.push({ id: uid('h'), name: nameI.value.trim(), shares: Number(shI.value), color: '#38bdf8' });
      nameI.value = ''; shI.value = ''; save(CAP_KEY, holders); render();
    };
    render();
  };

  // ---------- 4. CRM (Sales Deal Pipeline + Weighted Forecast) ----------
  const CRM_KEY = 'webide.toolbox.crm.v1';
  const STAGES = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'];
  const PROB = { Lead: 0.1, Qualified: 0.3, Proposal: 0.55, Negotiation: 0.8, Won: 1, Lost: 0 };

  M.crm = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let deals = load(CRM_KEY, [
      { id: uid('dl'), name: 'Acme Annual Plan', company: 'Acme Corp', value: 24000, stage: 'Proposal' },
      { id: uid('dl'), name: 'Nova Enterprise', company: 'Nova Labs', value: 48000, stage: 'Negotiation' },
      { id: uid('dl'), name: 'Pixel Starter', company: 'Pixel Co', value: 6000, stage: 'Won' },
    ]);
    const kpi = el('div', 'tb-grid3');
    const form = el('div', 'tb-row');
    const nI = el('input', 'tb-inp'); nI.placeholder = zh ? '商机名称' : 'Deal name'; nI.style.flex = '1';
    const cI = el('input', 'tb-inp'); cI.placeholder = zh ? '公司' : 'Company'; cI.style.width = '140px';
    const vI = el('input', 'tb-inp'); vI.type = 'number'; vI.placeholder = zh ? '金额' : 'Value'; vI.style.width = '110px';
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 添加商机' : '+ Add Deal');
    const csvBtn = el('button', 'tb-btn sec sm', 'CSV');
    form.append(nI, cI, vI, addBtn, csvBtn);
    const tbl = el('table', 'tb-table');
    root.append(kpi, form, tbl);

    function render() {
      const open = deals.filter(d => d.stage !== 'Lost');
      const total = open.reduce((s, d) => s + d.value, 0);
      const weighted = open.reduce((s, d) => s + d.value * (PROB[d.stage] || 0), 0);
      const won = deals.filter(d => d.stage === 'Won').reduce((s, d) => s + d.value, 0);
      const mk = (k, v) => { const d = el('div', 'tb-kpi'); d.append(el('span', 'tb-kpi-v', v), el('span', 'tb-kpi-k', k)); return d; };
      kpi.replaceChildren(mk(zh ? '管线总额' : 'Pipeline Total', money(total)), mk(zh ? '加权预测' : 'Weighted Forecast', money(weighted)), mk(zh ? '已赢单' : 'Closed Won', money(won)));
      const tbody = el('tbody');
      deals.forEach(d => {
        const tr = el('tr');
        const sel = el('select', 'tb-sel'); sel.style.width = '126px';
        STAGES.forEach(s => { const o = el('option', '', s); o.value = s; if (s === d.stage) o.selected = true; sel.append(o); });
        sel.onchange = () => { d.stage = sel.value; save(CRM_KEY, deals); render(); };
        const tdS = el('td'); tdS.append(sel);
        const del = el('button', 'tb-btn danger sm', '×'); del.onclick = () => { deals = deals.filter(x => x.id !== d.id); save(CRM_KEY, deals); render(); };
        const tdD = el('td'); tdD.append(del);
        tr.append(el('td', '', d.name), el('td', '', d.company), el('td', 'tb-mono', money(d.value)), tdS, tdD);
        tbody.append(tr);
      });
      tbl.replaceChildren(tbody);
    }
    addBtn.onclick = () => {
      if (!nI.value.trim()) return;
      deals.unshift({ id: uid('dl'), name: nI.value.trim(), company: cI.value.trim() || '-', value: Number(vI.value) || 0, stage: 'Lead' });
      nI.value = ''; cI.value = ''; vI.value = ''; save(CRM_KEY, deals); render();
    };
    csvBtn.onclick = () => downloadBlob(new Blob([['Deal,Company,Value,Stage', ...deals.map(d => `"${d.name}","${d.company}",${d.value},${d.stage}`)].join('\n')], { type: 'text/csv' }), 'crm-deals.csv');
    render();
  };

  // ---------- 5. Inventory (SKU Stock Tracker + Low-Stock Alerts) ----------
  const INVT_KEY = 'webide.toolbox.inventory.v1';

  M.inventory = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let skus = load(INVT_KEY, [
      { id: uid('s'), code: 'SKU-001', name: 'USB-C Hub', qty: 18, min: 10, cost: 22 },
      { id: uid('s'), code: 'SKU-002', name: 'Mech Keycap Set', qty: 4, min: 8, cost: 35 },
    ]);
    const kpi = el('div', 'tb-grid3');
    const form = el('div', 'tb-row');
    const codeI = el('input', 'tb-inp'); codeI.placeholder = 'SKU'; codeI.style.width = '100px';
    const nameI = el('input', 'tb-inp'); nameI.placeholder = zh ? '商品名称' : 'Item name'; nameI.style.flex = '1';
    const qtyI = el('input', 'tb-inp'); qtyI.type = 'number'; qtyI.placeholder = 'Qty'; qtyI.style.width = '76px';
    const costI = el('input', 'tb-inp'); costI.type = 'number'; costI.placeholder = 'Cost'; costI.style.width = '84px';
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 入库' : '+ Add SKU');
    const csvBtn = el('button', 'tb-btn sec sm', 'CSV');
    form.append(codeI, nameI, qtyI, costI, addBtn, csvBtn);
    const tbl = el('table', 'tb-table');
    root.append(kpi, form, tbl);

    function render() {
      const units = skus.reduce((s, x) => s + x.qty, 0);
      const val = skus.reduce((s, x) => s + x.qty * x.cost, 0);
      const low = skus.filter(x => x.qty <= x.min).length;
      const mk = (k, v) => { const d = el('div', 'tb-kpi'); d.append(el('span', 'tb-kpi-v', v), el('span', 'tb-kpi-k', k)); return d; };
      kpi.replaceChildren(mk(zh ? '总库存件数' : 'Total Units', String(units)), mk(zh ? '库存估值' : 'Inventory Value', money(val)), mk(zh ? '低库存预警' : 'Low Stock', String(low)));
      const tbody = el('tbody');
      skus.forEach(s => {
        const tr = el('tr');
        const tdAdj = el('td');
        const mBtn = el('button', 'tb-btn sec sm', '-1'); mBtn.onclick = () => { s.qty = Math.max(0, s.qty - 1); save(INVT_KEY, skus); render(); };
        const pBtn = el('button', 'tb-btn sec sm', '+1'); pBtn.onclick = () => { s.qty += 1; save(INVT_KEY, skus); render(); };
        const del = el('button', 'tb-btn danger sm', '×'); del.onclick = () => { skus = skus.filter(x => x.id !== s.id); save(INVT_KEY, skus); render(); };
        tdAdj.append(mBtn, ' ', pBtn, ' ', del);
        tr.append(el('td', 'tb-mono', s.code), el('td', '', s.name), el('td', 'tb-mono', `${s.qty}${s.qty <= s.min ? ' ⚠' : ''}`), el('td', 'tb-mono', money(s.cost)), tdAdj);
        tbody.append(tr);
      });
      tbl.replaceChildren(tbody);
    }
    addBtn.onclick = () => {
      if (!nameI.value.trim()) return;
      skus.unshift({ id: uid('s'), code: codeI.value.trim() || `SKU-${skus.length + 1}`, name: nameI.value.trim(), qty: Number(qtyI.value) || 0, min: 5, cost: Number(costI.value) || 0 });
      codeI.value = ''; nameI.value = ''; qtyI.value = ''; costI.value = ''; save(INVT_KEY, skus); render();
    };
    csvBtn.onclick = () => downloadBlob(new Blob([['SKU,Name,Qty,Cost', ...skus.map(s => `${s.code},"${s.name}",${s.qty},${s.cost}`)].join('\n')], { type: 'text/csv' }), 'inventory.csv');
    render();
  };

  // ---------- 6. Contacts (Local Address Book + vCard 3.0 .vcf Export) ----------
  const CON_KEY = 'webide.toolbox.contacts.v1';

  M.contacts = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let list = load(CON_KEY, [
      { id: uid('c'), name: 'Alex Chen', phone: '+1 415 555 0101', email: 'alex@example.com', group: 'Work' },
      { id: uid('c'), name: 'Mei Lin', phone: '+86 138 0000 0000', email: 'mei@example.com', group: 'Personal' },
    ]);
    const bar = el('div', 'tb-row');
    const qI = el('input', 'tb-inp'); qI.style.width = '180px'; qI.placeholder = zh ? '搜索联系人…' : 'Search…';
    const vcfBtn = el('button', 'tb-btn sec sm', zh ? '导出 vCard (.vcf)' : 'Export .vcf');
    bar.append(qI, el('span', 'sp'), vcfBtn);

    const form = el('div', 'tb-row');
    const nI = el('input', 'tb-inp'); nI.placeholder = zh ? '姓名' : 'Name'; nI.style.width = '130px';
    const pI = el('input', 'tb-inp'); pI.placeholder = zh ? '电话' : 'Phone'; pI.style.width = '140px';
    const eI = el('input', 'tb-inp'); eI.placeholder = zh ? '邮箱' : 'Email'; eI.style.flex = '1';
    const gSel = el('select', 'tb-sel'); gSel.style.width = '100px';
    ['Work', 'Personal', 'Family'].forEach(g => gSel.append(el('option', '', g)));
    const addBtn = el('button', 'tb-btn sm', zh ? '+ 添加' : '+ Add');
    form.append(nI, pI, eI, gSel, addBtn);

    const tbl = el('table', 'tb-table');
    root.append(bar, form, tbl);

    function render() {
      const needle = qI.value.trim().toLowerCase();
      const hits = list.filter(c => !needle || `${c.name} ${c.phone} ${c.email} ${c.group}`.toLowerCase().includes(needle));
      const tbody = el('tbody');
      hits.forEach(c => {
        const tr = el('tr');
        const del = el('button', 'tb-btn danger sm', '×');
        del.onclick = () => { list = list.filter(x => x.id !== c.id); save(CON_KEY, list); render(); };
        const tdD = el('td'); tdD.append(del);
        tr.append(el('td', '', c.name), el('td', 'tb-mono', c.phone), el('td', 'tb-mono', c.email), el('td', '', c.group), tdD);
        tbody.append(tr);
      });
      tbl.replaceChildren(tbody);
    }
    qI.oninput = render;
    addBtn.onclick = () => {
      if (!nI.value.trim()) return;
      list.unshift({ id: uid('c'), name: nI.value.trim(), phone: pI.value.trim(), email: eI.value.trim(), group: gSel.value });
      nI.value = ''; pI.value = ''; eI.value = ''; save(CON_KEY, list); render();
    };
    vcfBtn.onclick = () => {
      const vcf = list.map(c => `BEGIN:VCARD\nVERSION:3.0\nFN:${c.name}\nTEL:${c.phone}\nEMAIL:${c.email}\nCATEGORIES:${c.group}\nEND:VCARD`).join('\n');
      downloadBlob(new Blob([vcf + '\n'], { type: 'text/vcard' }), 'contacts.vcf');
    };
    render();
  };
})();
