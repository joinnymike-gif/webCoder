/* WebIDE Developer Toolbox — 6 Files & Media Tools (Tier A) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  // ---------- 1. API Request Client (Browser Fetch + Optional Companion CORS-free Proxy + cURL Import/Export) ----------
  M.apiclient = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const top = el('div', 'tb-row');
    const methodSel = el('select', 'tb-sel'); methodSel.style.width = '95px';
    for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) methodSel.append(el('option', '', m));
    const urlInp = el('input', 'tb-inp tb-mono'); urlInp.style.flex = '1'; urlInp.value = 'https://api.github.com/repos/joinnymike-gif/webCoder';
    const comp = ctx.host?.getComp?.();
    const proxyChk = el('input'); proxyChk.type = 'checkbox'; proxyChk.checked = !!(comp && comp.sysTools);
    const proxyLbl = el('label', 'tb-row'); proxyLbl.style.fontSize = '12px';
    proxyLbl.append(proxyChk, el('span', '', zh ? 'Companion 代理(免CORS)' : 'Companion Proxy'));
    const sendBtn = el('button', 'tb-btn sm', zh ? '发送请求' : 'Send');
    const curlInBtn = el('button', 'tb-btn sec sm', zh ? '导入 cURL' : 'Import cURL');
    const codeBtn = el('button', 'tb-btn sec sm', zh ? '生成代码' : 'Code');
    top.append(methodSel, urlInp, proxyLbl, sendBtn, curlInBtn, codeBtn);

    const grid = el('div', 'tb-grid2');
    const hdrTa = el('textarea', 'tb-ta'); hdrTa.style.minHeight = '110px'; hdrTa.value = '{\n  "Accept": "application/json"\n}';
    const bodyTa = el('textarea', 'tb-ta'); bodyTa.style.minHeight = '110px'; bodyTa.placeholder = '{\n  "key": "value"\n}';
    grid.append(
      (() => { const d = el('div', 'tb-col'); d.append(el('div', 'tb-lbl', 'Headers (JSON)'), hdrTa); return d; })(),
      (() => { const d = el('div', 'tb-col'); d.append(el('div', 'tb-lbl', 'Body'), bodyTa); return d; })()
    );

    const statusBadge = el('span', 'tb-badge');
    const cpRespBtn = el('button', 'tb-btn sec sm', zh ? '复制响应' : 'Copy Body');
    const respPre = el('pre', 'tb-pre'); respPre.dataset.io = 'out';
    root.append(top, grid, (() => { const r = el('div', 'tb-row'); r.append(el('span', 'tb-lbl', zh ? '响应结果' : 'Response'), statusBadge, cpRespBtn); return r; })(), respPre);

    async function send() {
      const method = methodSel.value, url = urlInp.value.trim();
      let headers = {};
      try { headers = hdrTa.value.trim() ? JSON.parse(hdrTa.value) : {}; }
      catch (e) { return ctx.host?.toast?.('Headers JSON invalid: ' + e.message, 'warn'); }
      const body = method === 'GET' || method === 'HEAD' ? undefined : bodyTa.value;

      statusBadge.className = 'tb-badge'; statusBadge.textContent = zh ? '请求中…' : 'Sending…';
      try {
        if (proxyChk.checked) {
          const c = ctx.host?.getComp?.();
          if (!c?.sysTools) throw new Error(zh ? 'Companion 未开启 --enable-sys-tools' : 'Companion --enable-sys-tools not connected');
          const res = await ctx.host.compApi('/sys/http-proxy', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ method, url, headers, body }),
          });
          statusBadge.className = 'tb-badge ' + (res.status < 400 ? 'ok' : 'err');
          statusBadge.textContent = `${res.status} ${res.statusText} · ${res.ms}ms · ${ctx.formatBytes(res.size)}`;
          try { respPre.textContent = JSON.stringify(JSON.parse(res.body), null, 2); } catch { respPre.textContent = res.body; }
        } else {
          const t0 = performance.now();
          const r = await fetch(url, { method, headers, body });
          const txt = await r.text();
          const ms = Math.round(performance.now() - t0);
          statusBadge.className = 'tb-badge ' + (r.ok ? 'ok' : 'err');
          statusBadge.textContent = `${r.status} ${r.statusText} · ${ms}ms`;
          try { respPre.textContent = JSON.stringify(JSON.parse(txt), null, 2); } catch { respPre.textContent = txt; }
        }
      } catch (e) {
        statusBadge.className = 'tb-badge err';
        statusBadge.textContent = 'Error';
        respPre.textContent = `${e.message}\n\n${zh ? '提示：若遭遇目标站 CORS 跨域拦截，可勾选 Companion 代理。' : 'Tip: Enable Companion Proxy to bypass browser CORS.'}`;
      }
    }

    curlInBtn.onclick = () => {
      const raw = window.prompt(zh ? '粘贴 cURL 命令：' : 'Paste cURL command:');
      if (!raw) return;
      const urlM = raw.match(/https?:\/\/[^\s'"]+/);
      if (urlM) urlInp.value = urlM[0];
      const methM = raw.match(/(?:-X|--request)\s+([A-Z]+)/i);
      if (methM) methodSel.value = methM[1].toUpperCase();
      const hdrs = {};
      for (const m of raw.matchAll(/(?:-H|--header)\s+['"]([^'"]+)['"]/g)) {
        const idx = m[1].indexOf(':');
        if (idx > 0) hdrs[m[1].slice(0, idx).trim()] = m[1].slice(idx + 1).trim();
      }
      hdrTa.value = JSON.stringify(hdrs, null, 2);
      const dataM = raw.match(/(?:-d|--data|--data-raw)\s+['"]([\s\S]*?)['"]/);
      if (dataM) { bodyTa.value = dataM[1]; if (!methM) methodSel.value = 'POST'; }
    };

    codeBtn.onclick = () => {
      let hdrs = {}; try { hdrs = JSON.parse(hdrTa.value || '{}'); } catch {}
      const hFlags = Object.entries(hdrs).map(([k, v]) => `  -H ${JSON.stringify(`${k}: ${v}`)}`).join(' \\\n');
      const dFlag = bodyTa.value && methodSel.value !== 'GET' ? ` \\\n  -d ${JSON.stringify(bodyTa.value)}` : '';
      const curl = `curl -X ${methodSel.value} ${JSON.stringify(urlInp.value)}${hFlags ? ' \\\n' + hFlags : ''}${dFlag}`;
      const jsFetch = `const res = await fetch(${JSON.stringify(urlInp.value)}, {\n  method: ${JSON.stringify(methodSel.value)},\n  headers: ${JSON.stringify(hdrs, null, 2)},\n${bodyTa.value && methodSel.value !== 'GET' ? `  body: ${JSON.stringify(bodyTa.value)},\n` : ''}});\nconsole.log(await res.text());`;
      respPre.textContent = `// --- cURL ---\n${curl}\n\n// --- JavaScript fetch ---\n${jsFetch}`;
    };

    sendBtn.onclick = send;
    cpRespBtn.onclick = () => copyText(respPre.textContent);
  };

  // ---------- Pure-JS Uncompressed Store ZIP Builder ----------
  function buildZipBlob(entries) {
    const te = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    const crcTab = (() => {
      const t = new Uint32Array(256);
      for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[i] = c >>> 0; }
      return t;
    })();
    const crc32 = u8 => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = crcTab[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

    for (const { name, bytes } of entries) {
      const fn = te.encode(name), crc = crc32(bytes), sz = bytes.length;
      const lh = new Uint8Array(30 + fn.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(8, 0, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, sz, true); dv.setUint32(22, sz, true); dv.setUint16(26, fn.length, true);
      lh.set(fn, 30);
      parts.push(lh, bytes);

      const ch = new Uint8Array(46 + fn.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true);
      cdv.setUint32(16, crc, true); cdv.setUint32(20, sz, true); cdv.setUint32(24, sz, true);
      cdv.setUint16(28, fn.length, true); cdv.setUint32(42, offset, true);
      ch.set(fn, 46);
      central.push(ch);
      offset += lh.length + sz;
    }
    const cSize = central.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true); edv.setUint16(8, entries.length, true); edv.setUint16(10, entries.length, true);
    edv.setUint32(12, cSize, true); edv.setUint32(16, offset, true);
    return new Blob([...parts, ...central, eocd], { type: 'application/zip' });
  }

  // ---------- 2. Image Optimizer & Converter ----------
  M.imageopt = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob, formatBytes } = ctx;
    let items = [];

    const bar = el('div', 'tb-row');
    const fmtSel = el('select', 'tb-sel'); fmtSel.style.width = '120px';
    for (const [v, l] of [['image/webp', 'WebP'], ['image/jpeg', 'JPEG'], ['image/png', 'PNG']]) {
      const o = el('option', '', l); o.value = v; fmtSel.append(o);
    }
    const qualInp = el('input'); qualInp.type = 'range'; qualInp.min = '10'; qualInp.max = '100'; qualInp.value = '82';
    const qualLbl = el('span', 'tb-badge', '82%');
    const maxWInp = el('input', 'tb-inp'); maxWInp.type = 'number'; maxWInp.placeholder = zh ? '最大宽度 px (可选)' : 'Max W px'; maxWInp.style.width = '130px';
    const runBtn = el('button', 'tb-btn sm', zh ? '批量转换' : 'Convert All');
    const zipBtn = el('button', 'tb-btn sec sm', zh ? '打包下载 ZIP' : 'Download ZIP'); zipBtn.disabled = true;
    bar.append(fmtSel, qualInp, qualLbl, maxWInp, runBtn, zipBtn);

    const drop = el('div', 'tb-drop', zh ? '点击或拖入多张图片 (PNG / JPEG / WebP / SVG)' : 'Click or drop multiple images');
    const fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.multiple = true; fi.hidden = true;
    const tbl = el('table', 'tb-table'); const tbody = el('tbody'); tbl.append(tbody);
    root.append(bar, drop, fi, tbl);

    qualInp.oninput = () => { qualLbl.textContent = qualInp.value + '%'; };

    async function convertOne(file) {
      const bmp = await createImageBitmap(file);
      const maxW = Number(maxWInp.value) || 0;
      let w = bmp.width, h = bmp.height;
      if (maxW > 0 && w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
      const mime = fmtSel.value, q = Number(qualInp.value) / 100;
      const blob = await new Promise(res => canvas.toBlob(res, mime, q));
      const ext = mime.split('/')[1];
      const outName = file.name.replace(/\.[^.]+$/, '') + '.' + ext;
      return { name: outName, origSize: file.size, newSize: blob.size, w, h, blob };
    }

    async function processFiles(files) {
      const list = [...files];
      if (!list.length) return;
      items = [];
      for (const f of list) items.push(await convertOne(f));
      zipBtn.disabled = !items.length;
      tbody.replaceChildren(...items.map(it => {
        const pct = it.origSize ? Math.round((1 - it.newSize / it.origSize) * 100) : 0;
        const tr = el('tr');
        const dl = el('button', 'tb-btn sec sm', zh ? '下载' : 'Save');
        dl.onclick = () => downloadBlob(it.blob, it.name);
        tr.append(
          el('td', '', it.name),
          el('td', 'tb-mono', `${it.w}×${it.h}`),
          el('td', 'tb-mono', `${formatBytes(it.origSize)} → ${formatBytes(it.newSize)} (${pct >= 0 ? '-' + pct : '+' + (-pct)}%)`),
          (() => { const td = el('td'); td.append(dl); return td; })()
        );
        return tr;
      }));
    }

    let rawFiles = [];
    const pick = files => { rawFiles = [...files]; processFiles(rawFiles); };
    drop.onclick = () => fi.click();
    fi.onchange = () => pick(fi.files);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('drag'); };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('drag'); pick(e.dataTransfer.files); };
    runBtn.onclick = () => processFiles(rawFiles);
    zipBtn.onclick = async () => {
      if (!items.length) return;
      const entries = await Promise.all(items.map(async it => ({ name: it.name, bytes: new Uint8Array(await it.blob.arrayBuffer()) })));
      downloadBlob(buildZipBlob(entries), 'images-optimized.zip');
    };
  };

  // ---------- 3. Pure-JS PDF Toolkit (Images->PDF, Merge, Split, Inspect/Extract JPEG) ----------
  function buildPdfFromJpegs(pages) {
    // pages: [{ jpegBytes: Uint8Array, w, h }]
    const te = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let len = 0;
    const push = s => { const b = typeof s === 'string' ? te.encode(s) : s; chunks.push(b); len += b.length; };
    push('%PDF-1.4\n');
    const objStart = () => { offsets.push(len); };
    // Obj 1: Catalog, Obj 2: Pages
    objStart(); push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    const pageObjIds = pages.map((_, i) => 3 + i * 3);
    objStart(); push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
    pages.forEach((pg, i) => {
      const pId = 3 + i * 3, cId = pId + 1, imId = pId + 2;
      objStart();
      push(`${pId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pg.w} ${pg.h}] /Resources << /XObject << /Im0 ${imId} 0 R >> >> /Contents ${cId} 0 R >>\nendobj\n`);
      const streamCmd = `q ${pg.w} 0 0 ${pg.h} 0 0 cm /Im0 Do Q\n`;
      objStart();
      push(`${cId} 0 obj\n<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}endstream\nendobj\n`);
      objStart();
      push(`${imId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.pxW} /Height ${pg.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpegBytes.length} >>\nstream\n`);
      push(pg.jpegBytes);
      push('\nendstream\nendobj\n');
    });
    const xrefPos = len;
    push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
    for (const o of offsets) push(`${String(o).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  function extractPdfJpegs(u8) {
    // Scan for JPEG SOI (FF D8 FF) ... EOI (FF D9) inside /DCTDecode PDF streams
    const hits = [];
    for (let i = 0; i < u8.length - 4; i++) {
      if (u8[i] === 0xff && u8[i + 1] === 0xd8 && u8[i + 2] === 0xff) {
        let j = i + 3;
        while (j < u8.length - 1) {
          if (u8[j] === 0xff && u8[j + 1] === 0xd9) {
            const slice = u8.subarray(i, j + 2);
            if (slice.length > 512) hits.push(slice);
            i = j + 2;
            break;
          }
          j++;
        }
      }
    }
    return hits;
  }

  function parsePdfPagesSimple(u8) {
    const latin = new TextDecoder('latin1').decode(u8);
    const objMap = new Map();
    const re = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)endobj/g;
    let m;
    while ((m = re.exec(latin))) {
      objMap.set(Number(m[1]), { body: m[3], rawStart: m.index + m[0].indexOf(m[3]), rawEnd: m.index + m[0].indexOf('endobj') });
    }
    const pages = [];
    for (const [id, o] of objMap) {
      if (/\/Type\s*\/Page\b(?!s)/.test(o.body)) pages.push(id);
    }
    return { latin, objMap, pages };
  }

  function rebuildPdfSubset(u8, selectedPageIndices) {
    // Rewrites selected uncompressed/stream PDF page objects & referenced objects cleanly into a new PDF
    const { latin, objMap, pages } = parsePdfPagesSimple(u8);
    if (!pages.length) throw new Error('Could not parse uncompressed Page objects (PDF may use compressed ObjStm).');
    const picked = selectedPageIndices.map(idx => pages[idx]).filter(Boolean);
    if (!picked.length) throw new Error('No pages selected.');

    const needed = new Set();
    const queue = [...picked];
    while (queue.length) {
      const id = queue.shift();
      if (needed.has(id)) continue;
      needed.add(id);
      const o = objMap.get(id);
      if (!o) continue;
      const bodyClean = o.body.replace(/\/Parent\s+\d+\s+\d+\s+R/g, '');
      for (const rm of bodyClean.matchAll(/(\d+)\s+0\s+R/g)) {
        const ref = Number(rm[1]);
        if (objMap.has(ref) && !needed.has(ref)) queue.push(ref);
      }
    }

    const idRemap = new Map();
    let nextId = 3;
    for (const oldId of needed) idRemap.set(oldId, nextId++);

    const te = new TextEncoder();
    const chunks = [], offsets = [];
    let len = 0;
    const push = b => { const arr = typeof b === 'string' ? te.encode(b) : b; chunks.push(arr); len += arr.length; };
    push('%PDF-1.4\n');
    offsets.push(len); push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offsets.push(len); push(`2 0 obj\n<< /Type /Pages /Kids [${picked.map(p => `${idRemap.get(p)} 0 R`).join(' ')}] /Count ${picked.length} >>\nendobj\n`);

    for (const oldId of needed) {
      const newId = idRemap.get(oldId);
      const o = objMap.get(oldId);
      const stIdx = o.body.indexOf('stream');
      offsets.push(len);
      if (stIdx >= 0) {
        const dictPart = o.body.slice(0, stIdx).replace(/\/Parent\s+\d+\s+\d+\s+R/g, '/Parent 2 0 R').replace(/(\d+)\s+0\s+R/g, (_, r) => `${idRemap.get(Number(r)) || 1} 0 R`);
        const rawStreamStart = latin.indexOf('stream', o.rawStart) + 6 + (latin[latin.indexOf('stream', o.rawStart) + 6] === '\r' ? 2 : 1);
        const rawStreamEnd = latin.lastIndexOf('endstream', o.rawEnd);
        push(`${newId} 0 obj\n${dictPart}stream\n`);
        push(u8.subarray(rawStreamStart, rawStreamEnd));
        push('endstream\nendobj\n');
      } else {
        const rewritten = o.body.replace(/\/Parent\s+\d+\s+\d+\s+R/g, '/Parent 2 0 R').replace(/(\d+)\s+0\s+R/g, (_, r) => `${idRemap.get(Number(r)) || 1} 0 R`);
        push(`${newId} 0 obj\n${rewritten}\nendobj\n`);
      }
    }
    const xref = len;
    push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
    for (const o of offsets) push(`${String(o).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  M.pdftools = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob, formatBytes } = ctx;
    let tab = 'img2pdf';

    const tabs = el('div', 'tb-tabs');
    const pane = el('div', 'tb-col');
    root.append(tabs, pane);

    const defs = [
      ['img2pdf', zh ? '图片转 PDF' : 'Images → PDF'],
      ['split', zh ? '拆分 / 提取页' : 'Split PDF'],
      ['merge', zh ? '合并多个 PDF' : 'Merge PDFs'],
      ['inspect', zh ? '检测与提取图片' : 'Inspect & Extract'],
    ];

    function renderTab() {
      tabs.replaceChildren(...defs.map(([id, label]) => {
        const b = el('button', 'tb-tab' + (tab === id ? ' on' : ''), label);
        b.onclick = () => { tab = id; renderTab(); };
        return b;
      }));
      pane.replaceChildren();

      if (tab === 'img2pdf') {
        const fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.multiple = true; fi.hidden = true;
        const drop = el('div', 'tb-drop', zh ? '选择或拖入图片合成 PDF（支持 PNG / JPEG / WebP）' : 'Drop or select images to create a PDF');
        const sizeSel = el('select', 'tb-sel'); sizeSel.style.width = '150px';
        sizeSel.append(el('option', '', 'Fit Image'), el('option', '', 'A4 (595×842)'));
        const makeBtn = el('button', 'tb-btn sm', zh ? '生成 PDF' : 'Create PDF');
        const listLbl = el('div', 'tb-lbl', '');
        let files = [];
        drop.onclick = () => fi.click();
        fi.onchange = () => { files = [...fi.files]; listLbl.textContent = files.map(f => f.name).join(', '); };
        makeBtn.onclick = async () => {
          if (!files.length) return;
          const pages = [];
          for (const f of files) {
            const bmp = await createImageBitmap(f);
            const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
            const c2 = c.getContext('2d'); c2.fillStyle = '#fff'; c2.fillRect(0, 0, c.width, c.height); c2.drawImage(bmp, 0, 0);
            const jb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
            const u8 = new Uint8Array(await jb.arrayBuffer());
            const a4 = sizeSel.value.startsWith('A4');
            pages.push({ jpegBytes: u8, pxW: bmp.width, pxH: bmp.height, w: a4 ? 595 : bmp.width, h: a4 ? Math.round(595 * bmp.height / bmp.width) : bmp.height });
          }
          downloadBlob(buildPdfFromJpegs(pages), 'images-merged.pdf');
        };
        pane.append(drop, fi, (() => { const r = el('div', 'tb-row'); r.append(sizeSel, makeBtn, listLbl); return r; })());
      } else if (tab === 'split') {
        const fi = el('input'); fi.type = 'file'; fi.accept = 'application/pdf'; fi.hidden = true;
        const drop = el('div', 'tb-drop', zh ? '选择一个 PDF 文件进行按页拆分提取' : 'Select a PDF to split/extract pages');
        const rangeInp = el('input', 'tb-inp tb-mono'); rangeInp.value = '1-2'; rangeInp.placeholder = '1-3, 5';
        const btn = el('button', 'tb-btn sm', zh ? '提取并下载' : 'Extract PDF');
        const info = el('div', 'tb-lbl', '');
        let curU8 = null;
        drop.onclick = () => fi.click();
        fi.onchange = async () => {
          const f = fi.files?.[0]; if (!f) return;
          curU8 = new Uint8Array(await f.arrayBuffer());
          const p = parsePdfPagesSimple(curU8);
          info.textContent = `${f.name} · ${p.pages.length} pages detected`;
        };
        btn.onclick = () => {
          if (!curU8) return;
          try {
            const idxs = [];
            for (const part of rangeInp.value.split(',')) {
              const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
              if (!m) continue;
              const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
              for (let k = a; k <= b; k++) idxs.push(k - 1);
            }
            downloadBlob(rebuildPdfSubset(curU8, idxs), 'extracted.pdf');
          } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
        };
        pane.append(drop, fi, info, (() => { const r = el('div', 'tb-row'); rangeInp.style.width = '180px'; r.append(el('span', 'tb-lbl', zh ? '页码范围' : 'Pages'), rangeInp, btn); return r; })());
      } else if (tab === 'merge') {
        const fi = el('input'); fi.type = 'file'; fi.accept = 'application/pdf'; fi.multiple = true; fi.hidden = true;
        const drop = el('div', 'tb-drop', zh ? '选择多个 PDF 文件（将提取各 PDF 内页并重新拼合）' : 'Select multiple PDFs to merge');
        const btn = el('button', 'tb-btn sm', zh ? '合并下载' : 'Merge & Download');
        const info = el('div', 'tb-lbl', '');
        let files = [];
        drop.onclick = () => fi.click();
        fi.onchange = () => { files = [...fi.files]; info.textContent = files.map(f => f.name).join(' + '); };
        btn.onclick = async () => {
          if (files.length < 2) return ctx.host?.toast?.(zh ? '请至少选择 2 个 PDF' : 'Select at least 2 PDFs', 'warn');
          try {
            const allPages = [];
            for (const f of files) {
              const u8 = new Uint8Array(await f.arrayBuffer());
              const { objMap, pages, latin } = parsePdfPagesSimple(u8);
              if (!pages.length) throw new Error(`${f.name}: compressed ObjStm not supported in zero-dep mode`);
              allPages.push({ u8, objMap, pages, latin });
            }
            // Merge via sequential renumbering
            const te = new TextEncoder();
            const chunks = [], offsets = [], rootKids = [];
            let len = 0, nextId = 3;
            const push = b => { const arr = typeof b === 'string' ? te.encode(b) : b; chunks.push(arr); len += arr.length; };
            push('%PDF-1.4\n');
            offsets.push(len); push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
            const bodyChunks = [], bodyOffsets = [];
            let bodyOffset = 0;
            for (const doc of allPages) {
              const map = new Map();
              for (const id of doc.objMap.keys()) if (!/\/Type\s*\/(Catalog|Pages)\b/.test(doc.objMap.get(id).body)) map.set(id, nextId++);
              for (const pid of doc.pages) if (map.has(pid)) rootKids.push(`${map.get(pid)} 0 R`);
              for (const [oldId, newId] of map) {
                const o = doc.objMap.get(oldId);
                bodyOffsets.push(bodyOffset);
                const stIdx = o.body.indexOf('stream');
                const pushB = b => { const arr = typeof b === 'string' ? te.encode(b) : b; bodyChunks.push(arr); bodyOffset += arr.length; };
                if (stIdx >= 0) {
                  const dict = o.body.slice(0, stIdx).replace(/\/Parent\s+\d+\s+\d+\s+R/g, '/Parent 2 0 R').replace(/(\d+)\s+0\s+R/g, (_, r) => `${map.get(Number(r)) || 1} 0 R`);
                  const rs = doc.latin.indexOf('stream', o.rawStart) + 6 + (doc.latin[doc.latin.indexOf('stream', o.rawStart) + 6] === '\r' ? 2 : 1);
                  const re = doc.latin.lastIndexOf('endstream', o.rawEnd);
                  pushB(`${newId} 0 obj\n${dict}stream\n`); pushB(doc.u8.subarray(rs, re)); pushB('endstream\nendobj\n');
                } else {
                  const rw = o.body.replace(/\/Parent\s+\d+\s+\d+\s+R/g, '/Parent 2 0 R').replace(/(\d+)\s+0\s+R/g, (_, r) => `${map.get(Number(r)) || 1} 0 R`);
                  pushB(`${newId} 0 obj\n${rw}\nendobj\n`);
                }
              }
            }
            offsets.push(len); push(`2 0 obj\n<< /Type /Pages /Kids [${rootKids.join(' ')}] /Count ${rootKids.length} >>\nendobj\n`);
            const baseOff = len;
            for (const bo of bodyOffsets) offsets.push(baseOff + bo);
            for (const bc of bodyChunks) push(bc);
            const xref = len;
            push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
            for (const o of offsets) push(`${String(o).padStart(10, '0')} 00000 n \n`);
            push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
            downloadBlob(new Blob(chunks, { type: 'application/pdf' }), 'merged.pdf');
          } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
        };
        pane.append(drop, fi, info, btn);
      } else {
        const fi = el('input'); fi.type = 'file'; fi.accept = 'application/pdf'; fi.hidden = true;
        const drop = el('div', 'tb-drop', zh ? '选择 PDF 查看元数据并提取内嵌 JPEG 图片' : 'Inspect PDF & extract embedded JPEGs');
        const info = el('pre', 'tb-pre');
        const imgList = el('div', 'tb-row');
        drop.onclick = () => fi.click();
        fi.onchange = async () => {
          const f = fi.files?.[0]; if (!f) return;
          const u8 = new Uint8Array(await f.arrayBuffer());
          const head = new TextDecoder('latin1').decode(u8.subarray(0, 16));
          const parsed = parsePdfPagesSimple(u8);
          const jpegs = extractPdfJpegs(u8);
          info.textContent = `File: ${f.name} (${formatBytes(u8.length)})\nHeader: ${head.trim()}\nDetected /Page objects: ${parsed.pages.length}\nExtracted JPEG streams: ${jpegs.length}`;
          imgList.replaceChildren(...jpegs.map((jb, i) => {
            const b = el('button', 'tb-btn sec sm', `JPEG #${i + 1} (${formatBytes(jb.length)})`);
            b.onclick = () => downloadBlob(new Blob([jb], { type: 'image/jpeg' }), `pdf-img-${i + 1}.jpg`);
            return b;
          }));
        };
        pane.append(drop, fi, info, imgList);
      }
    }
    renderTab();
  };

  // ---------- 4. Batch Rename (Workspace or Local Directory) ----------
  M.batchrename = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    let mode = ctx.host?.getWorkspaceInfo?.().hasProject ? 'ws' : 'local';
    let dirHandle = null, fileEntries = [], lastUndo = [];

    const bar = el('div', 'tb-row');
    const wsBtn = el('button', 'tb-tab' + (mode === 'ws' ? ' on' : ''), zh ? '当前工程文件' : 'Open Workspace');
    const locBtn = el('button', 'tb-tab' + (mode === 'local' ? ' on' : ''), zh ? '本地文件夹…' : 'Local Folder…');
    const loadBtn = el('button', 'tb-btn sec sm', zh ? '刷新列表' : 'Reload');
    const applyBtn = el('button', 'tb-btn sm', zh ? '执行重命名' : 'Apply Rename');
    const undoBtn = el('button', 'tb-btn sec sm', zh ? '撤销上次' : 'Undo Last'); undoBtn.disabled = true;
    bar.append(wsBtn, locBtn, loadBtn, applyBtn, undoBtn);

    const rules = el('div', 'tb-grid3');
    const findInp = el('input', 'tb-inp'); findInp.placeholder = zh ? '查找（支持正则）' : 'Find (Regex)';
    const repInp = el('input', 'tb-inp'); repInp.placeholder = zh ? '替换为（$1, {n}）' : 'Replace ($1, {n})';
    const prefixInp = el('input', 'tb-inp'); prefixInp.placeholder = zh ? '前缀 Prefix' : 'Prefix';
    const suffixInp = el('input', 'tb-inp'); suffixInp.placeholder = zh ? '后缀 Suffix (扩展名前)' : 'Suffix (before ext)';
    const startInp = el('input', 'tb-inp'); startInp.type = 'number'; startInp.value = '1'; startInp.placeholder = 'Start #';
    const padInp = el('input', 'tb-inp'); padInp.type = 'number'; padInp.value = '2'; padInp.placeholder = 'Pad digits';
    rules.append(findInp, repInp, prefixInp, suffixInp, startInp, padInp);

    const tbl = el('table', 'tb-table'); const tbody = el('tbody'); tbl.append(tbody);
    root.append(bar, rules, tbl);

    async function loadList() {
      if (mode === 'ws') {
        if (!ctx.host?.getWorkspaceInfo?.().hasProject) {
          fileEntries = [];
          renderPreview();
          return;
        }
        const files = await ctx.host.listWorkspaceFiles();
        fileEntries = files.slice(0, 300).map(rel => ({ rel, dir: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '', name: rel.split('/').pop() }));
      } else if (dirHandle) {
        const list = [];
        for await (const [name, h] of dirHandle.entries()) {
          if (h.kind === 'file') list.push({ rel: name, dir: '', name, handle: h });
        }
        list.sort((a, b) => a.name.localeCompare(b.name));
        fileEntries = list;
      }
      renderPreview();
    }

    function computeTargets() {
      const f = findInp.value, r = repInp.value, pre = prefixInp.value, suf = suffixInp.value;
      const start = Number(startInp.value) || 1, pad = Math.max(1, Number(padInp.value) || 2);
      let re = null;
      if (f) { try { re = new RegExp(f, 'g'); } catch {} }
      const plans = fileEntries.map((e, i) => {
        const dot = e.name.lastIndexOf('.');
        const stem = dot > 0 ? e.name.slice(0, dot) : e.name;
        const ext = dot > 0 ? e.name.slice(dot) : '';
        const num = String(start + i).padStart(pad, '0');
        let nextStem = stem;
        if (re) nextStem = nextStem.replace(re, r.replace(/\{n\}/g, num));
        const nextName = `${pre}${nextStem}${suf.replace(/\{n\}/g, num)}${ext}`;
        const nextRel = e.dir ? `${e.dir}/${nextName}` : nextName;
        return { ...e, nextName, nextRel, changed: nextRel !== e.rel };
      });
      const counts = new Map();
      for (const p of plans) counts.set(p.nextRel, (counts.get(p.nextRel) || 0) + 1);
      for (const p of plans) p.conflict = counts.get(p.nextRel) > 1;
      return plans;
    }

    function renderPreview() {
      const plans = computeTargets();
      if (!plans.length) {
        tbody.replaceChildren((() => { const tr = el('tr'); tr.append(el('td', '', mode === 'ws' ? (zh ? '请先打开一个工程，或切换到“本地文件夹…”' : 'Open a workspace or pick a local folder') : (zh ? '点击“本地文件夹…”选择目录' : 'Click Local Folder… to pick a folder'))); return tr; })());
        return;
      }
      tbody.replaceChildren(...plans.map(p => {
        const tr = el('tr');
        const badge = p.conflict ? el('span', 'tb-badge err', zh ? '重名冲突' : 'Conflict') : p.changed ? el('span', 'tb-badge ok', '→') : el('span', 'tb-badge', '—');
        tr.append(el('td', 'tb-mono', p.rel), el('td', '', ''), el('td', 'tb-mono', p.nextRel));
        tr.children[1].append(badge);
        return tr;
      }));
    }

    wsBtn.onclick = () => { mode = 'ws'; wsBtn.classList.add('on'); locBtn.classList.remove('on'); loadList(); };
    locBtn.onclick = async () => {
      if (!window.showDirectoryPicker) return ctx.host?.toast?.('showDirectoryPicker unsupported in this browser', 'warn');
      try { dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' }); mode = 'local'; locBtn.classList.add('on'); wsBtn.classList.remove('on'); loadList(); } catch {}
    };
    loadBtn.onclick = loadList;
    for (const inp of [findInp, repInp, prefixInp, suffixInp, startInp, padInp]) inp.oninput = renderPreview;

    applyBtn.onclick = async () => {
      const plans = computeTargets().filter(p => p.changed);
      if (!plans.length) return;
      if (plans.some(p => p.conflict)) return ctx.host?.toast?.(zh ? '存在重名冲突，请先调整规则' : 'Resolve filename conflicts first', 'warn');
      lastUndo = [];
      for (const p of plans) {
        if (mode === 'ws') {
          await ctx.host.renameWorkspaceFile(p.rel, p.nextRel);
        } else if (dirHandle) {
          const fh = await dirHandle.getFileHandle(p.name);
          if (typeof fh.move === 'function') await fh.move(p.nextName);
          else {
            const f = await fh.getFile();
            const nf = await dirHandle.getFileHandle(p.nextName, { create: true });
            const w = await nf.createWritable(); await w.write(await f.arrayBuffer()); await w.close();
            await dirHandle.removeEntry(p.name);
          }
        }
        lastUndo.push({ from: p.nextRel, to: p.rel, nextName: p.nextName, oldName: p.name });
      }
      if (mode === 'ws') await ctx.host.refreshWorkspaceTree();
      undoBtn.disabled = !lastUndo.length;
      ctx.host?.toast?.(zh ? `已重命名 ${plans.length} 个文件` : `Renamed ${plans.length} files`);
      await loadList();
    };

    undoBtn.onclick = async () => {
      if (!lastUndo.length) return;
      for (const u of [...lastUndo].reverse()) {
        if (mode === 'ws') await ctx.host.renameWorkspaceFile(u.from, u.to);
        else if (dirHandle) {
          const fh = await dirHandle.getFileHandle(u.nextName);
          if (typeof fh.move === 'function') await fh.move(u.oldName);
        }
      }
      if (mode === 'ws') await ctx.host.refreshWorkspaceTree();
      lastUndo = []; undoBtn.disabled = true;
      await loadList();
    };

    loadList();
  };

  // ---------- 5. Screen / Tab Recorder (getDisplayMedia + MediaRecorder) ----------
  M.recorder = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob, formatBytes } = ctx;
    let mediaRec = null, stream = null, chunks = [], timerId = null, secs = 0, lastBlob = null;

    const bar = el('div', 'tb-row');
    const micChk = el('input'); micChk.type = 'checkbox';
    const micLbl = el('label', 'tb-row'); micLbl.style.fontSize = '12px'; micLbl.append(micChk, el('span', '', zh ? '录制麦克风' : 'Include Mic'));
    const startBtn = el('button', 'tb-btn sm', zh ? '⏺ 开始录屏' : '⏺ Start Capture');
    const stopBtn = el('button', 'tb-btn danger sm', zh ? '⏹ 停止' : '⏹ Stop'); stopBtn.disabled = true;
    const dlBtn = el('button', 'tb-btn sec sm', zh ? '⬇ 下载视频' : '⬇ Download'); dlBtn.disabled = true;
    const status = el('span', 'tb-badge', zh ? '就绪' : 'Ready');
    bar.append(micLbl, startBtn, stopBtn, dlBtn, status);

    const video = el('video');
    video.controls = true;
    video.style.cssText = 'width:100%;max-height:380px;border-radius:10px;border:1px solid var(--border);background:#000';
    root.append(bar, video);

    function cleanup() {
      clearInterval(timerId);
      if (mediaRec && mediaRec.state !== 'inactive') try { mediaRec.stop(); } catch {}
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
    }

    startBtn.onclick = async () => {
      if (!navigator.mediaDevices?.getDisplayMedia) return ctx.host?.toast?.('getDisplayMedia not supported', 'warn');
      try {
        const disp = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        const tracks = [...disp.getTracks()];
        if (micChk.checked) {
          try { const mic = await navigator.mediaDevices.getUserMedia({ audio: true }); tracks.push(...mic.getAudioTracks()); } catch {}
        }
        stream = new MediaStream(tracks);
        const mime = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m)) || '';
        mediaRec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        chunks = []; secs = 0; lastBlob = null; dlBtn.disabled = true;
        mediaRec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        mediaRec.onstop = () => {
          clearInterval(timerId);
          lastBlob = new Blob(chunks, { type: mediaRec.mimeType || 'video/webm' });
          video.srcObject = null;
          video.src = URL.createObjectURL(lastBlob);
          dlBtn.disabled = false;
          startBtn.disabled = false; stopBtn.disabled = true;
          status.className = 'tb-badge ok';
          status.textContent = `${formatBytes(lastBlob.size)} (${secs}s)`;
          stream?.getTracks().forEach(t => t.stop());
        };
        disp.getVideoTracks()[0]?.addEventListener('ended', () => { if (mediaRec?.state === 'recording') mediaRec.stop(); });
        video.srcObject = disp; video.muted = true; video.play().catch(() => {});
        mediaRec.start(250);
        startBtn.disabled = true; stopBtn.disabled = false;
        status.className = 'tb-badge err';
        timerId = setInterval(() => { secs++; status.textContent = `REC ${secs}s`; }, 1000);
      } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
    };

    stopBtn.onclick = () => { if (mediaRec && mediaRec.state !== 'inactive') mediaRec.stop(); };
    dlBtn.onclick = () => {
      if (!lastBlob) return;
      const ext = lastBlob.type.includes('mp4') ? 'mp4' : 'webm';
      downloadBlob(lastBlob, `webide-recording-${Date.now()}.${ext}`);
    };
    ctx.onUnmount(cleanup);
  };

  // ---------- 6. Screen Capture & Annotation Studio (getDisplayMedia + Paste + Crop + Mosaic + Draw) ----------
  M.screenshot = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;

    const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#ffffff'];
    let mode = 'rect';
    let color = COLORS[0];
    let lineWidth = 4;
    let origCanvas = null;
    let baseCanvas = null;
    let undoStack = [];
    let cropSel = null;
    let dragState = null; // { startX, startY, curX, curY, pts: [...] }
    let activeStream = null;
    let countdownId = null;

    // --- Capture Bar ---
    const capBar = el('div', 'tb-row');
    const delaySel = el('select', 'tb-sel');
    delaySel.style.width = 'auto';
    for (const [sec, lbl] of [
      ['0', zh ? '立即捕获' : 'Instant'],
      ['3', zh ? '延迟 3 秒' : '3s Delay'],
      ['5', zh ? '延迟 5 秒' : '5s Delay'],
    ]) {
      const o = el('option', '', lbl);
      o.value = sec;
      delaySel.append(o);
    }
    const captureBtn = el('button', 'tb-btn sm', zh ? '📸 捕获屏幕 / 窗口' : '📸 Capture Screen / Window');
    const pasteBtn = el('button', 'tb-btn sec sm', zh ? '📋 粘贴图片' : '📋 Paste Image');
    const fileBtn = el('button', 'tb-btn sec sm', zh ? '📂 导入图片' : '📂 Open Image');
    const fileInp = el('input');
    fileInp.type = 'file';
    fileInp.accept = 'image/*';
    fileInp.hidden = true;
    const sizeBadge = el('span', 'tb-badge', zh ? '等待截图或粘贴图片' : 'Ready');
    capBar.append(delaySel, captureBtn, pasteBtn, fileBtn, fileInp, el('span', 'sp'), sizeBadge);

    // --- Edit & Export Toolbar ---
    const editBar = el('div', 'tb-row');
    const modeBtns = new Map();
    const MODES = [
      ['crop', zh ? '✂ 裁剪' : '✂ Crop'],
      ['rect', zh ? '□ 矩形' : '□ Rect'],
      ['arrow', zh ? '↗ 箭头' : '↗ Arrow'],
      ['pen', zh ? '✏ 画笔' : '✏ Pen'],
      ['mosaic', zh ? '▦ 马赛克' : '▦ Mosaic'],
      ['text', zh ? 'T 文字' : 'T Text'],
    ];
    for (const [id, lbl] of MODES) {
      const b = el('button', 'tb-tab' + (id === mode ? ' on' : ''), lbl);
      b.type = 'button';
      b.disabled = true;
      b.onclick = () => setMode(id);
      modeBtns.set(id, b);
      editBar.append(b);
    }

    const applyCropBtn = el('button', 'tb-btn sm', zh ? '✓ 应用裁剪' : '✓ Apply Crop');
    const cancelCropBtn = el('button', 'tb-btn sec sm', zh ? '✕ 取消' : '✕ Cancel');
    applyCropBtn.type = cancelCropBtn.type = 'button';
    applyCropBtn.hidden = cancelCropBtn.hidden = true;

    const swWrap = el('div', 'tb-row');
    swWrap.style.gap = '5px';
    const swatchBtns = COLORS.map(c => {
      const b = el('button', 'shot-swatch' + (c === color ? ' on' : ''));
      b.type = 'button';
      b.style.background = c;
      b.title = c;
      b.disabled = true;
      b.onclick = () => {
        color = c;
        swatchBtns.forEach((x, idx) => x.classList.toggle('on', COLORS[idx] === color));
      };
      return b;
    });
    swWrap.append(...swatchBtns);

    const widthSel = el('select', 'tb-sel');
    widthSel.style.width = 'auto';
    widthSel.disabled = true;
    for (const w of [2, 4, 6, 10]) {
      const o = el('option', '', `${w}px`);
      o.value = String(w);
      if (w === lineWidth) o.selected = true;
      widthSel.append(o);
    }
    widthSel.onchange = () => { lineWidth = Number(widthSel.value) || 4; };

    const undoBtn = el('button', 'tb-btn sec sm', zh ? '↩ 撤销' : '↩ Undo');
    const resetBtn = el('button', 'tb-btn sec sm', zh ? '↺ 重置' : '↺ Reset');
    const fmtSel = el('select', 'tb-sel');
    fmtSel.style.width = 'auto';
    for (const [mime, lbl] of [['image/png', 'PNG'], ['image/jpeg', 'JPEG'], ['image/webp', 'WebP']]) {
      const o = el('option', '', lbl);
      o.value = mime;
      fmtSel.append(o);
    }
    const copyImgBtn = el('button', 'tb-btn sm', zh ? '📋 复制图片' : '📋 Copy Image');
    const dlBtn = el('button', 'tb-btn sec sm', zh ? '⬇ 下载' : '⬇ Download');
    for (const b of [undoBtn, resetBtn, fmtSel, copyImgBtn, dlBtn]) b.disabled = true;

    editBar.append(
      applyCropBtn, cancelCropBtn,
      swWrap, widthSel,
      undoBtn, resetBtn,
      el('span', 'sp'),
      fmtSel, copyImgBtn, dlBtn
    );

    // --- Canvas Stage ---
    const stage = el('div', 'shot-stage');
    const viewCanvas = el('canvas', 'shot-canvas');
    viewCanvas.hidden = true;
    const emptyBox = el('div', 'shot-empty');
    emptyBox.append(
      el('div', 'tb-head-title', zh ? '截图 / 粘贴 / 拖入图片即可编辑标注' : 'Capture, Paste, or Drop an Image to Annotate'),
      el('div', 'tb-lbl', zh
        ? '支持捕获整个屏幕、应用窗口或浏览器标签页；也可直接按 Ctrl+V / Cmd+V 粘贴系统截图（Win+Shift+S / Cmd+Shift+4），所有处理 100% 本地完成。'
        : 'Capture screen, window or tab, or press Ctrl+V / Cmd+V to paste system screenshots. 100% browser-local.')
    );
    emptyBox.querySelectorAll('.tb-lbl').forEach(n => { n.style.whiteSpace = 'normal'; n.style.justifyContent = 'center'; n.style.lineHeight = '1.5'; });
    stage.append(emptyBox, viewCanvas);

    root.append(capBar, editBar, stage);

    function cloneCanvas(src) {
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      c.getContext('2d').drawImage(src, 0, 0);
      return c;
    }

    function updateCropButtons() {
      const hasCrop = !!(baseCanvas && mode === 'crop' && cropSel && cropSel.w >= 4 && cropSel.h >= 4);
      applyCropBtn.hidden = !hasCrop;
      cancelCropBtn.hidden = !hasCrop;
    }

    function syncControls() {
      const has = !!baseCanvas;
      for (const b of modeBtns.values()) b.disabled = !has;
      for (const b of swatchBtns) b.disabled = !has;
      widthSel.disabled = !has;
      undoBtn.disabled = !has || !undoStack.length;
      resetBtn.disabled = !has || !undoStack.length;
      fmtSel.disabled = !has;
      copyImgBtn.disabled = !has;
      dlBtn.disabled = !has;
      viewCanvas.hidden = !has;
      emptyBox.hidden = has;
      if (has) {
        sizeBadge.className = 'tb-badge ok';
        sizeBadge.textContent = `${baseCanvas.width} × ${baseCanvas.height} px`;
      } else {
        sizeBadge.className = 'tb-badge';
        sizeBadge.textContent = zh ? '等待截图或粘贴图片' : 'Ready';
      }
      updateCropButtons();
    }

    function setMode(next) {
      mode = next;
      if (mode !== 'crop') cropSel = null;
      for (const [id, b] of modeBtns) b.classList.toggle('on', id === mode);
      updateCropButtons();
      renderView();
    }

    function pushUndo() {
      if (!baseCanvas) return;
      undoStack.push(cloneCanvas(baseCanvas));
      if (undoStack.length > 20) undoStack.shift();
      syncControls();
    }

    function loadCanvas(srcCanvas) {
      origCanvas = cloneCanvas(srcCanvas);
      baseCanvas = cloneCanvas(srcCanvas);
      undoStack = [];
      cropSel = null;
      dragState = null;
      syncControls();
      renderView();
    }

    function loadImageSource(srcEl, width, height) {
      if (!width || !height) return;
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      c.getContext('2d').drawImage(srcEl, 0, 0, width, height);
      loadCanvas(c);
    }

    async function loadBlob(blob) {
      if (!blob || !blob.type?.startsWith('image/')) return;
      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await createImageBitmap(blob);
          try { loadImageSource(bmp, bmp.width, bmp.height); } finally { bmp.close?.(); }
          return;
        } catch {}
      }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => loadImageSource(img, img.naturalWidth, img.naturalHeight);
        img.onerror = () => ctx.host?.toast?.(zh ? '图片解码失败' : 'Failed to decode image', 'warn');
        img.src = String(reader.result || '');
      };
      reader.onerror = () => ctx.host?.toast?.(zh ? '图片读取失败' : 'Failed to read image', 'warn');
      reader.readAsDataURL(blob);
    }

    function normRect(x1, y1, x2, y2) {
      const rx = Math.max(0, Math.min(baseCanvas.width, Math.min(x1, x2)));
      const ry = Math.max(0, Math.min(baseCanvas.height, Math.min(y1, y2)));
      const rx2 = Math.max(0, Math.min(baseCanvas.width, Math.max(x1, x2)));
      const ry2 = Math.max(0, Math.min(baseCanvas.height, Math.max(y1, y2)));
      return { x: Math.round(rx), y: Math.round(ry), w: Math.round(rx2 - rx), h: Math.round(ry2 - ry) };
    }

    function drawArrow(c2d, x1, y1, x2, y2, lw, strokeColor) {
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 2) return;
      const ang = Math.atan2(dy, dx);
      const head = Math.max(12, lw * 3.8);
      c2d.save();
      c2d.strokeStyle = strokeColor;
      c2d.fillStyle = strokeColor;
      c2d.lineWidth = lw;
      c2d.lineCap = 'round';
      c2d.beginPath();
      c2d.moveTo(x1, y1);
      c2d.lineTo(x2 - Math.cos(ang) * head * 0.6, y2 - Math.sin(ang) * head * 0.6);
      c2d.stroke();
      c2d.beginPath();
      c2d.moveTo(x2, y2);
      c2d.lineTo(x2 - head * Math.cos(ang - Math.PI / 7), y2 - head * Math.sin(ang - Math.PI / 7));
      c2d.lineTo(x2 - head * Math.cos(ang + Math.PI / 7), y2 - head * Math.sin(ang + Math.PI / 7));
      c2d.closePath();
      c2d.fill();
      c2d.restore();
    }

    function applyMosaic(c2d, rx, ry, rw, rh) {
      if (rw < 2 || rh < 2) return;
      const x0 = Math.max(0, Math.floor(rx));
      const y0 = Math.max(0, Math.floor(ry));
      const x1 = Math.min(baseCanvas.width, Math.ceil(rx + rw));
      const y1 = Math.min(baseCanvas.height, Math.ceil(ry + rh));
      const w = x1 - x0, h = y1 - y0;
      if (w <= 0 || h <= 0) return;
      const blk = Math.max(10, Math.round(Math.min(baseCanvas.width, baseCanvas.height) / 75));
      const imgData = c2d.getImageData(x0, y0, w, h);
      const data = imgData.data;
      for (let by = 0; by < h; by += blk) {
        const bh = Math.min(blk, h - by);
        for (let bx = 0; bx < w; bx += blk) {
          const bw = Math.min(blk, w - bx);
          let r = 0, g = 0, b = 0, cnt = 0;
          for (let py = by; py < by + bh; py++) {
            const rowOff = py * w * 4;
            for (let px = bx; px < bx + bw; px++) {
              const idx = rowOff + px * 4;
              r += data[idx];
              g += data[idx + 1];
              b += data[idx + 2];
              cnt++;
            }
          }
          if (!cnt) continue;
          c2d.fillStyle = `rgb(${Math.round(r / cnt)},${Math.round(g / cnt)},${Math.round(b / cnt)})`;
          c2d.fillRect(x0 + bx, y0 + by, bw, bh);
        }
      }
    }

    function renderView() {
      if (!baseCanvas) return;
      if (viewCanvas.width !== baseCanvas.width || viewCanvas.height !== baseCanvas.height) {
        viewCanvas.width = baseCanvas.width;
        viewCanvas.height = baseCanvas.height;
      }
      const c2d = viewCanvas.getContext('2d');
      c2d.clearRect(0, 0, viewCanvas.width, viewCanvas.height);
      c2d.drawImage(baseCanvas, 0, 0);

      const scaleLw = Math.max(2, Math.round(lineWidth * Math.max(1, Math.min(viewCanvas.width, viewCanvas.height) / 720)));

      if (mode === 'crop' && cropSel && cropSel.w >= 2 && cropSel.h >= 2) {
        c2d.save();
        c2d.fillStyle = 'rgba(0, 0, 0, 0.55)';
        c2d.fillRect(0, 0, viewCanvas.width, viewCanvas.height);
        c2d.drawImage(baseCanvas, cropSel.x, cropSel.y, cropSel.w, cropSel.h, cropSel.x, cropSel.y, cropSel.w, cropSel.h);
        c2d.strokeStyle = '#38bdf8';
        c2d.lineWidth = Math.max(2, Math.round(scaleLw * 0.7));
        c2d.setLineDash([8, 5]);
        c2d.strokeRect(cropSel.x, cropSel.y, cropSel.w, cropSel.h);
        c2d.restore();
      }

      if (!dragState) return;
      const { startX, startY, curX, curY, pts } = dragState;
      const r = normRect(startX, startY, curX, curY);
      if (mode === 'rect') {
        c2d.save();
        c2d.strokeStyle = color;
        c2d.lineWidth = scaleLw;
        c2d.strokeRect(r.x, r.y, r.w, r.h);
        c2d.restore();
      } else if (mode === 'arrow') {
        drawArrow(c2d, startX, startY, curX, curY, scaleLw, color);
      } else if (mode === 'pen' && pts?.length > 1) {
        c2d.save();
        c2d.strokeStyle = color;
        c2d.lineWidth = scaleLw;
        c2d.lineCap = 'round';
        c2d.lineJoin = 'round';
        c2d.beginPath();
        c2d.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) c2d.lineTo(pts[i][0], pts[i][1]);
        c2d.stroke();
        c2d.restore();
      } else if (mode === 'mosaic') {
        c2d.save();
        c2d.strokeStyle = '#38bdf8';
        c2d.fillStyle = 'rgba(56, 189, 248, 0.14)';
        c2d.lineWidth = 2;
        c2d.setLineDash([6, 4]);
        c2d.fillRect(r.x, r.y, r.w, r.h);
        c2d.strokeRect(r.x, r.y, r.w, r.h);
        c2d.restore();
      }
    }

    function pointerPos(e) {
      const rect = viewCanvas.getBoundingClientRect();
      const sx = rect.width ? (viewCanvas.width / rect.width) : 1;
      const sy = rect.height ? (viewCanvas.height / rect.height) : 1;
      return [
        Math.max(0, Math.min(viewCanvas.width, (e.clientX - rect.left) * sx)),
        Math.max(0, Math.min(viewCanvas.height, (e.clientY - rect.top) * sy)),
      ];
    }

    viewCanvas.addEventListener('pointerdown', e => {
      if (!baseCanvas || e.button !== 0) return;
      const [x, y] = pointerPos(e);
      if (mode === 'text') {
        const txt = window.prompt(zh ? '输入标注文字：' : 'Enter annotation text:');
        if (!txt) return;
        pushUndo();
        const b2d = baseCanvas.getContext('2d');
        const fontSize = Math.max(18, Math.round(Math.min(baseCanvas.width, baseCanvas.height) / 28) + lineWidth * 2);
        b2d.save();
        b2d.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
        b2d.textBaseline = 'top';
        b2d.lineWidth = Math.max(3, Math.round(fontSize / 7));
        b2d.strokeStyle = 'rgba(0,0,0,0.75)';
        b2d.strokeText(txt, x, y);
        b2d.fillStyle = color;
        b2d.fillText(txt, x, y);
        b2d.restore();
        renderView();
        syncControls();
        return;
      }
      viewCanvas.setPointerCapture?.(e.pointerId);
      dragState = { startX: x, startY: y, curX: x, curY: y, pts: [[x, y]] };
      if (mode === 'crop') {
        cropSel = { x: Math.round(x), y: Math.round(y), w: 0, h: 0 };
        updateCropButtons();
      }
      renderView();
    });

    viewCanvas.addEventListener('pointermove', e => {
      if (!dragState || !baseCanvas) return;
      const [x, y] = pointerPos(e);
      dragState.curX = x;
      dragState.curY = y;
      if (mode === 'pen') dragState.pts.push([x, y]);
      if (mode === 'crop') {
        cropSel = normRect(dragState.startX, dragState.startY, x, y);
        updateCropButtons();
      }
      renderView();
    });

    function commitDrag(e) {
      if (!dragState || !baseCanvas) return;
      try { viewCanvas.releasePointerCapture?.(e.pointerId); } catch {}
      const { startX, startY, curX, curY, pts } = dragState;
      dragState = null;

      if (mode === 'crop') {
        cropSel = normRect(startX, startY, curX, curY);
        if (cropSel.w < 4 || cropSel.h < 4) cropSel = null;
        updateCropButtons();
        renderView();
        return;
      }

      const r = normRect(startX, startY, curX, curY);
      const b2d = baseCanvas.getContext('2d');
      const scaleLw = Math.max(2, Math.round(lineWidth * Math.max(1, Math.min(baseCanvas.width, baseCanvas.height) / 720)));
      if (mode === 'rect' && r.w >= 3 && r.h >= 3) {
        pushUndo();
        b2d.save();
        b2d.strokeStyle = color;
        b2d.lineWidth = scaleLw;
        b2d.strokeRect(r.x, r.y, r.w, r.h);
        b2d.restore();
      } else if (mode === 'arrow' && Math.hypot(curX - startX, curY - startY) >= 4) {
        pushUndo();
        drawArrow(b2d, startX, startY, curX, curY, scaleLw, color);
      } else if (mode === 'pen' && pts.length > 1) {
        pushUndo();
        b2d.save();
        b2d.strokeStyle = color;
        b2d.lineWidth = scaleLw;
        b2d.lineCap = 'round';
        b2d.lineJoin = 'round';
        b2d.beginPath();
        b2d.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) b2d.lineTo(pts[i][0], pts[i][1]);
        b2d.stroke();
        b2d.restore();
      } else if (mode === 'mosaic' && r.w >= 4 && r.h >= 4) {
        pushUndo();
        applyMosaic(b2d, r.x, r.y, r.w, r.h);
      }
      renderView();
      syncControls();
    }
    viewCanvas.addEventListener('pointerup', commitDrag);
    viewCanvas.addEventListener('pointercancel', commitDrag);

    function applyCrop() {
      if (!baseCanvas || !cropSel || cropSel.w < 4 || cropSel.h < 4) return;
      pushUndo();
      const c = document.createElement('canvas');
      c.width = cropSel.w;
      c.height = cropSel.h;
      c.getContext('2d').drawImage(baseCanvas, cropSel.x, cropSel.y, cropSel.w, cropSel.h, 0, 0, cropSel.w, cropSel.h);
      baseCanvas = c;
      cropSel = null;
      syncControls();
      renderView();
    }
    applyCropBtn.onclick = applyCrop;
    cancelCropBtn.onclick = () => { cropSel = null; updateCropButtons(); renderView(); };

    function undo() {
      if (!undoStack.length) return;
      baseCanvas = undoStack.pop();
      cropSel = null;
      syncControls();
      renderView();
    }
    undoBtn.onclick = undo;
    resetBtn.onclick = () => {
      if (!origCanvas) return;
      loadCanvas(origCanvas);
    };

    function stopStream() {
      clearInterval(countdownId);
      countdownId = null;
      activeStream?.getTracks().forEach(t => t.stop());
      activeStream = null;
    }

    async function grabScreenNow() {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        return ctx.host?.toast?.(zh ? '当前浏览器不支持 getDisplayMedia 截屏' : 'getDisplayMedia not supported', 'warn');
      }
      try {
        stopStream();
        captureBtn.disabled = true;
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: 'always' }, audio: false });
        activeStream = stream;
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.srcObject = stream;
        await new Promise((resolve, reject) => {
          v.onloadeddata = resolve;
          v.onerror = () => reject(new Error('Video capture failed'));
        });
        await v.play().catch(() => {});
        // Wait 1 animation frame so compositor presents full-resolution track dimensions
        await new Promise(r => requestAnimationFrame(r));
        loadImageSource(v, v.videoWidth, v.videoHeight);
        v.srcObject = null;
        stopStream();
        ctx.host?.toast?.(zh ? '已捕获截图，可直接打码或标注' : 'Screenshot captured');
      } catch (e) {
        stopStream();
        if (e?.name !== 'AbortError' && e?.name !== 'NotAllowedError') {
          ctx.host?.toast?.(e?.message || 'Capture failed', 'warn');
        }
      } finally {
        captureBtn.disabled = false;
        captureBtn.textContent = zh ? '📸 捕获屏幕 / 窗口' : '📸 Capture Screen / Window';
      }
    }

    captureBtn.onclick = () => {
      if (countdownId) {
        clearInterval(countdownId);
        countdownId = null;
        captureBtn.textContent = zh ? '📸 捕获屏幕 / 窗口' : '📸 Capture Screen / Window';
        return;
      }
      let rem = Number(delaySel.value) || 0;
      if (rem <= 0) { grabScreenNow(); return; }
      captureBtn.textContent = zh ? `⏱ ${rem}s 后捕获 (点击取消)` : `⏱ Capturing in ${rem}s`;
      countdownId = setInterval(() => {
        rem--;
        if (rem <= 0) {
          clearInterval(countdownId);
          countdownId = null;
          captureBtn.textContent = zh ? '📸 捕获屏幕 / 窗口' : '📸 Capture Screen / Window';
          grabScreenNow();
        } else {
          captureBtn.textContent = zh ? `⏱ ${rem}s 后捕获 (点击取消)` : `⏱ Capturing in ${rem}s`;
        }
      }, 1000);
    };

    pasteBtn.onclick = async () => {
      if (!navigator.clipboard?.read) {
        return ctx.host?.toast?.(zh ? '请直接按 Ctrl+V / Cmd+V 粘贴图片' : 'Press Ctrl+V / Cmd+V to paste image', 'warn');
      }
      try {
        const items = await navigator.clipboard.read();
        for (const it of items) {
          const imgType = it.types.find(t => t.startsWith('image/'));
          if (imgType) {
            loadBlob(await it.getType(imgType));
            return;
          }
        }
        ctx.host?.toast?.(zh ? '剪贴板中没有图片' : 'No image found in clipboard', 'warn');
      } catch {
        ctx.host?.toast?.(zh ? '请允许剪贴板读取权限，或按 Ctrl+V / Cmd+V 粘贴' : 'Allow clipboard permission or press Ctrl+V / Cmd+V', 'warn');
      }
    };

    fileBtn.onclick = () => fileInp.click();
    fileInp.onchange = () => {
      if (fileInp.files?.[0]) loadBlob(fileInp.files[0]);
      fileInp.value = '';
    };
    stage.ondragover = e => { e.preventDefault(); stage.classList.add('drag'); };
    stage.ondragleave = () => stage.classList.remove('drag');
    stage.ondrop = e => {
      e.preventDefault();
      stage.classList.remove('drag');
      if (e.dataTransfer?.files?.[0]) loadBlob(e.dataTransfer.files[0]);
    };

    copyImgBtn.onclick = async () => {
      if (!baseCanvas) return;
      try {
        const blob = await new Promise(r => baseCanvas.toBlob(r, 'image/png'));
        if (!blob || !window.ClipboardItem || !navigator.clipboard?.write) {
          throw new Error(zh ? '当前环境不支持复制图片到剪贴板，请使用下载' : 'Clipboard image write unsupported');
        }
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
        ctx.host?.toast?.(zh ? '已复制截图到剪贴板' : 'Screenshot copied to clipboard');
      } catch (e) {
        ctx.host?.toast?.(e?.message || (zh ? '复制失败，请使用下载' : 'Copy failed'), 'warn');
      }
    };

    dlBtn.onclick = async () => {
      if (!baseCanvas) return;
      const mime = fmtSel.value || 'image/png';
      const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
      const blob = await new Promise(r => baseCanvas.toBlob(r, mime, 0.92));
      if (blob) downloadBlob(blob, `webide-screenshot-${Date.now()}.${ext}`);
    };

    const isPaneActive = () => root.isConnected && !root.closest('[hidden]');
    const onDocPaste = e => {
      if (!isPaneActive()) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const it of items) {
        if (it.type?.startsWith('image/')) {
          e.preventDefault();
          loadBlob(it.getAsFile());
          return;
        }
      }
    };
    const onDocKeydown = e => {
      if (!isPaneActive()) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key || '').toLowerCase() === 'z' && undoStack.length) {
        e.preventDefault();
        undo();
      } else if (e.key === 'Enter' && mode === 'crop' && cropSel && cropSel.w >= 4 && cropSel.h >= 4) {
        e.preventDefault();
        applyCrop();
      } else if (e.key === 'Escape' && mode === 'crop' && cropSel) {
        e.preventDefault();
        cropSel = null;
        updateCropButtons();
        renderView();
      }
    };
    document.addEventListener('paste', onDocPaste);
    document.addEventListener('keydown', onDocKeydown);

    ctx.onUnmount(() => {
      stopStream();
      document.removeEventListener('paste', onDocPaste);
      document.removeEventListener('keydown', onDocKeydown);
    });
    syncControls();
  };
})();
