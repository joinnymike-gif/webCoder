/* WebIDE Developer Toolbox — Read-Only Local Document Viewers (Word / Excel / PPT / PDF) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  // ---------- Shared Binary, ZIP (Central Directory), XML & Safe Rendering Helpers ----------
  const td = new TextDecoder('utf-8');

  function isOleBinary(u8) {
    if (!u8 || u8.length < 8) return false;
    return u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0
      && u8[4] === 0xa1 && u8[5] === 0xb1 && u8[6] === 0x1a && u8[7] === 0xe1;
  }

  function normZipPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  }

  function resolveZipPath(baseDir, target) {
    const clean = String(target || '').replace(/\\/g, '/');
    if (clean.startsWith('/')) return normZipPath(clean);
    const parts = (baseDir ? baseDir.split('/').filter(Boolean) : []).concat(clean.split('/'));
    const out = [];
    for (const seg of parts) {
      if (!seg || seg === '.') continue;
      if (seg === '..') out.pop();
      else out.push(seg);
    }
    return out.join('/').toLowerCase();
  }

  async function inflateRaw(comp) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Browser lacks DecompressionStream(deflate-raw) required for OOXML.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const ab = await new Response(new Blob([comp]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(ab);
  }

  async function unzipOOXML(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);

    // Scan backward from end for EOCD signature 0x06054b50
    let eocd = -1;
    const minPos = Math.max(0, u8.length - 65557);
    for (let i = u8.length - 22; i >= minPos; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) {
        const cmtLen = dv.getUint16(i + 20, true);
        if (i + 22 + cmtLen === u8.length) { eocd = i; break; }
      }
    }
    if (eocd < 0) throw new Error('Invalid Office Open XML (.zip) archive.');

    const entryCount = dv.getUint16(eocd + 10, true);
    let cdPos = dv.getUint32(eocd + 16, true);
    const map = new Map();

    for (let i = 0; i < entryCount && cdPos + 46 <= u8.length; i++) {
      if (dv.getUint32(cdPos, true) !== 0x02014b50) break;
      const method = dv.getUint16(cdPos + 10, true);
      const compSize = dv.getUint32(cdPos + 20, true);
      const fnLen = dv.getUint16(cdPos + 28, true);
      const exLen = dv.getUint16(cdPos + 30, true);
      const cmLen = dv.getUint16(cdPos + 32, true);
      const lhOff = dv.getUint32(cdPos + 42, true);
      const rawName = td.decode(u8.subarray(cdPos + 46, cdPos + 46 + fnLen));
      const key = normZipPath(rawName);
      cdPos += 46 + fnLen + exLen + cmLen;

      if (!key || key.endsWith('/')) continue;
      if (lhOff + 30 > u8.length || dv.getUint32(lhOff, true) !== 0x04034b50) continue;
      const lFn = dv.getUint16(lhOff + 26, true);
      const lEx = dv.getUint16(lhOff + 28, true);
      const dataStart = lhOff + 30 + lFn + lEx;
      if (dataStart + compSize > u8.length) continue;
      const comp = u8.subarray(dataStart, dataStart + compSize);

      if (method === 0) map.set(key, comp.slice());
      else if (method === 8) map.set(key, await inflateRaw(comp));
    }
    return map;
  }

  function parseXml(u8) {
    if (!u8) return null;
    const xml = new DOMParser().parseFromString(td.decode(u8), 'application/xml');
    if (xml.querySelector('parsererror')) return null;
    return xml;
  }

  function childrenByLocal(node, localName) {
    const res = [];
    if (!node) return res;
    for (let c = node.firstElementChild; c; c = c.nextElementSibling) {
      if (c.localName === localName) res.push(c);
    }
    return res;
  }

  function firstByLocal(node, localName) {
    if (!node) return null;
    for (let c = node.firstElementChild; c; c = c.nextElementSibling) {
      if (c.localName === localName) return c;
    }
    return null;
  }

  function allByLocal(node, localName) {
    if (!node) return [];
    const out = [];
    const stack = [node];
    while (stack.length) {
      const cur = stack.pop();
      for (let i = cur.children.length - 1; i >= 0; i--) stack.push(cur.children[i]);
      if (cur !== node && cur.localName === localName) out.push(cur);
    }
    return out;
  }

  function getAttr(elNode, localName) {
    if (!elNode?.attributes) return '';
    for (let i = 0; i < elNode.attributes.length; i++) {
      const a = elNode.attributes[i];
      if (a.localName === localName || a.name === localName) return a.value;
    }
    return '';
  }

  function getRelId(elNode, local = 'id') {
    if (!elNode?.attributes) return '';
    for (let i = 0; i < elNode.attributes.length; i++) {
      const a = elNode.attributes[i];
      if (a.name === `r:${local}` || (a.namespaceURI && a.namespaceURI.includes('relationships') && a.localName === local)) {
        return a.value;
      }
    }
    return getAttr(elNode, local);
  }

  function parseRels(zip, relPath, baseDir) {
    const out = new Map();
    const doc = parseXml(zip.get(normZipPath(relPath)));
    if (!doc) return out;
    for (const rel of allByLocal(doc.documentElement, 'Relationship')) {
      const id = getAttr(rel, 'Id');
      const target = getAttr(rel, 'Target');
      const external = getAttr(rel, 'TargetMode').toLowerCase() === 'external';
      if (!id) continue;
      out.set(id, {
        target: external ? target : resolveZipPath(baseDir, target),
        external,
      });
    }
    return out;
  }

  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon',
  };

  function bytesToDataUrl(u8, pathStr) {
    if (!u8 || !u8.length) return '';
    const ext = String(pathStr || '').split('.').pop().toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) return '';
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < u8.length; i += CHUNK) {
      bin += String.fromCharCode(...u8.subarray(i, i + CHUNK));
    }
    return `data:${mime};base64,${btoa(bin)}`;
  }

  function safeColor(raw) {
    const m = String(raw || '').trim().match(/^#?([0-9a-f]{6})$/i);
    return m ? '#' + m[1].toLowerCase() : '';
  }

  function safeUrl(raw) {
    try {
      const u = new URL(String(raw || ''));
      if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') return u.href;
    } catch {}
    return '';
  }

  function createViewerFrame(root, ctx, { accept, emptyTitle, emptyHint, onFile }) {
    const zh = ctx.isZh();
    const { el, formatBytes } = ctx;
    const shell = el('div', 'doc-shell');

    const bar = el('div', 'doc-bar');
    const openBtn = el('button', 'tb-btn sm', zh ? '📂 打开文件' : '📂 Open File');
    openBtn.type = 'button';
    const fi = el('input');
    fi.type = 'file';
    fi.accept = accept;
    fi.hidden = true;
    const fileBadge = el('span', 'tb-badge', zh ? '未选择文件' : 'No file');
    const roBadge = el('span', 'tb-badge', zh ? '只读预览' : 'Read-Only');
    const ctrlSlot = el('div', 'tb-row');
    ctrlSlot.style.flex = '1';
    bar.append(openBtn, fi, fileBadge, roBadge, ctrlSlot);

    const stage = el('div', 'doc-stage');
    const empty = el('div', 'doc-empty');
    const dropBtn = el('button', 'tb-btn', zh ? '选择本地文件' : 'Choose Local File');
    dropBtn.type = 'button';
    const emptyDesc = el('div', 'tb-lbl', emptyHint);
    emptyDesc.style.whiteSpace = 'normal';
    emptyDesc.style.justifyContent = 'center';
    emptyDesc.style.lineHeight = '1.5';
    empty.append(el('div', 'tb-head-title', emptyTitle), emptyDesc, dropBtn);

    const content = el('div', 'doc-content');
    content.hidden = true;
    stage.append(empty, content);

    shell.append(bar, stage);
    root.replaceChildren(shell);

    async function handleFile(file) {
      if (!file) return;
      fileBadge.className = 'tb-badge ok';
      fileBadge.textContent = `${file.name} · ${formatBytes(file.size)}`;
      try {
        await onFile(file, { content, empty, ctrlSlot, fileBadge });
        empty.hidden = true;
        content.hidden = false;
      } catch (e) {
        fileBadge.className = 'tb-badge err';
        empty.hidden = true;
        content.hidden = false;
        const errCard = el('div', 'tb-card', e?.message || 'Failed to open file.');
        errCard.style.margin = '16px';
        errCard.style.color = '#fca5a5';
        content.replaceChildren(errCard);
      }
    }

    openBtn.onclick = () => fi.click();
    dropBtn.onclick = () => fi.click();
    fi.onchange = () => {
      const f = fi.files?.[0];
      fi.value = '';
      if (f) handleFile(f);
    };
    shell.ondragover = e => { e.preventDefault(); stage.classList.add('drag'); };
    shell.ondragleave = e => { if (!shell.contains(e.relatedTarget)) stage.classList.remove('drag'); };
    shell.ondrop = e => {
      e.preventDefault();
      stage.classList.remove('drag');
      if (e.dataTransfer?.files?.[0]) handleFile(e.dataTransfer.files[0]);
    };

    return { shell, bar, ctrlSlot, stage, content, empty, fileBadge };
  }

  // ---------- 1. Word Online Viewer (Read-Only .docx / .txt / .md) ----------
  const HIGHLIGHT_MAP = {
    yellow: '#fef08a', green: '#bbf7d0', cyan: '#a5f3fc', magenta: '#f5d0fe',
    blue: '#bfdbfe', red: '#fecaca', darkBlue: '#93c5fd', darkCyan: '#67e8f9',
    darkGreen: '#86efac', darkMagenta: '#e9d5ff', darkRed: '#fca5a5', darkYellow: '#fde047',
    lightGray: '#e5e7eb', darkGray: '#9ca3af', black: '#374151',
  };

  function resolveHeadingLevel(styleId, pPr, styleMap) {
    let cur = styleId;
    for (let depth = 0; cur && depth < 6; depth++) {
      const st = styleMap.get(cur);
      const probe = `${cur} ${st?.name || ''}`.toLowerCase();
      if (probe === 'title' || st?.name === 'Title') return 1;
      if (probe === 'subtitle' || st?.name === 'Subtitle') return 2;
      const hm = probe.match(/(?:heading|标题|h)\s*([1-6])/);
      if (hm) return Number(hm[1]);
      if (st?.outlineLvl != null) return Math.min(6, Math.max(1, st.outlineLvl + 1));
      cur = st?.basedOn || '';
    }
    const pOl = firstByLocal(pPr, 'outlineLvl');
    if (pOl) {
      const n = Number(getAttr(pOl, 'val'));
      if (Number.isInteger(n) && n >= 0 && n <= 5) return n + 1;
    }
    return 0;
  }

  function parseWordStyles(zip) {
    const map = new Map();
    const doc = parseXml(zip.get('word/styles.xml'));
    if (!doc) return map;
    for (const st of allByLocal(doc.documentElement, 'style')) {
      const id = getAttr(st, 'styleId');
      if (!id) continue;
      const nameEl = firstByLocal(st, 'name');
      const basedEl = firstByLocal(st, 'basedOn');
      const pPr = firstByLocal(st, 'pPr');
      const olEl = firstByLocal(pPr, 'outlineLvl');
      const jcEl = firstByLocal(pPr, 'jc');
      const ol = olEl ? Number(getAttr(olEl, 'val')) : null;
      map.set(id, {
        name: nameEl ? getAttr(nameEl, 'val') : '',
        basedOn: basedEl ? getAttr(basedEl, 'val') : '',
        outlineLvl: Number.isInteger(ol) ? ol : null,
        jc: jcEl ? getAttr(jcEl, 'val') : '',
      });
    }
    return map;
  }

  function parseWordNumbering(zip) {
    const absMap = new Map();
    const numMap = new Map();
    const doc = parseXml(zip.get('word/numbering.xml'));
    if (!doc) return numMap;
    for (const ab of allByLocal(doc.documentElement, 'abstractNum')) {
      const aid = getAttr(ab, 'abstractNumId');
      const lvls = new Map();
      for (const lv of childrenByLocal(ab, 'lvl')) {
        const ilvl = getAttr(lv, 'ilvl') || '0';
        const fmt = getAttr(firstByLocal(lv, 'numFmt'), 'val') || 'bullet';
        lvls.set(ilvl, fmt);
      }
      absMap.set(aid, lvls);
    }
    for (const nm of allByLocal(doc.documentElement, 'num')) {
      const nid = getAttr(nm, 'numId');
      const aid = getAttr(firstByLocal(nm, 'abstractNumId'), 'val');
      if (nid && absMap.has(aid)) numMap.set(nid, absMap.get(aid));
    }
    return numMap;
  }

  function highlightNodesText(rootNode, query) {
    const q = query.trim();
    if (!q) return 0;
    const ql = q.toLowerCase();
    let hits = 0;
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeValue && n.nodeValue.toLowerCase().includes(ql)) textNodes.push(n);
    }
    for (const tn of textNodes) {
      const val = tn.nodeValue;
      const low = val.toLowerCase();
      const frag = document.createDocumentFragment();
      let idx = 0;
      while (idx < val.length) {
        const at = low.indexOf(ql, idx);
        if (at < 0) {
          frag.append(document.createTextNode(val.slice(idx)));
          break;
        }
        if (at > idx) frag.append(document.createTextNode(val.slice(idx, at)));
        const mk = document.createElement('mark');
        mk.textContent = val.slice(at, at + q.length);
        frag.append(mk);
        hits++;
        idx = at + q.length;
      }
      tn.parentNode?.replaceChild(frag, tn);
    }
    return hits;
  }

  M.wordview = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    let darkPaper = false;
    let showOutline = true;
    let zoomPct = 100;
    let searchQ = '';
    let docRenderFn = null;

    const frame = createViewerFrame(root, ctx, {
      accept: '.docx,.doc,.txt,.md',
      emptyTitle: zh ? 'Word 文档本地只读预览（.docx）' : 'Word Document Preview (.docx)',
      emptyHint: zh
        ? '点击选择或拖入 .docx 文档（支持大纲导航、字体颜色、合并表格与内嵌图片；全程 100% 本地解析，不上传任何文件）。'
        : 'Open or drop a .docx file to preview headings, tables, images & formatting 100% locally.',
      onFile: openWordFile,
    });

    const outlineBtn = el('button', 'tb-btn sec sm on', zh ? '📑 大纲' : '📑 Outline');
    const searchInp = el('input', 'tb-inp');
    searchInp.type = 'search';
    searchInp.placeholder = zh ? '查找文档内容…' : 'Search text…';
    searchInp.style.width = '170px';
    const matchBadge = el('span', 'tb-badge');
    matchBadge.hidden = true;
    const themeBtn = el('button', 'tb-btn sec sm', zh ? '☀ 纸张底色' : '☀ Paper');
    const zoomSel = el('select', 'tb-sel');
    zoomSel.style.width = 'auto';
    for (const z of [75, 100, 125, 150]) {
      const o = el('option', '', `${z}%`);
      o.value = String(z);
      if (z === zoomPct) o.selected = true;
      zoomSel.append(o);
    }
    const statsBadge = el('span', 'tb-badge');
    statsBadge.hidden = true;
    for (const c of [outlineBtn, searchInp, zoomSel, themeBtn]) c.disabled = true;

    frame.ctrlSlot.append(outlineBtn, searchInp, matchBadge, themeBtn, zoomSel, el('span', 'sp'), statsBadge);

    async function openWordFile(file, { content }) {
      const buf = await file.arrayBuffer();
      const u8 = new Uint8Array(buf);
      const ext = file.name.split('.').pop().toLowerCase();

      if (isOleBinary(u8)) {
        throw new Error(zh
          ? '检测到旧版 Word 二进制格式 (.doc)。纯浏览器端仅支持标准的 .docx 格式，请用 Word / WPS / LibreOffice 另存为 .docx 后再预览。'
          : 'Legacy binary .doc detected. Please convert to .docx before previewing.');
      }

      if (ext === 'txt' || ext === 'md') {
        const text = td.decode(u8);
        docRenderFn = () => {
          const paper = el('div', 'doc-paper' + (darkPaper ? ' dark' : ''));
          paper.style.fontSize = `${Math.round(14 * zoomPct / 100)}px`;
          const pre = el('pre', 'tb-pre', text);
          pre.style.maxHeight = 'none';
          pre.style.background = 'transparent';
          pre.style.border = '0';
          pre.style.color = 'inherit';
          paper.append(pre);
          const hits = highlightNodesText(paper, searchQ);
          matchBadge.hidden = !searchQ.trim();
          matchBadge.textContent = `${hits} ${zh ? '处匹配' : 'hits'}`;
          const wrap = el('div', 'doc-word-scroll');
          wrap.append(paper);
          content.replaceChildren(wrap);
        };
        statsBadge.hidden = false;
        statsBadge.textContent = `${text.length} ${zh ? '字符' : 'chars'}`;
        for (const c of [searchInp, themeBtn, zoomSel]) c.disabled = false;
        outlineBtn.disabled = true;
        docRenderFn();
        return;
      }

      const zip = await unzipOOXML(u8);
      const docXml = parseXml(zip.get('word/document.xml'));
      if (!docXml) throw new Error(zh ? '未找到 word/document.xml，请确认是有效的 .docx 文件。' : 'Invalid .docx: missing word/document.xml');

      const rels = parseRels(zip, 'word/_rels/document.xml.rels', 'word');
      const styleMap = parseWordStyles(zip);
      const numMap = parseWordNumbering(zip);
      const mediaCache = new Map();
      const bodyEl = firstByLocal(docXml.documentElement, 'body') || docXml.documentElement;

      function getRelDataUrl(rid) {
        if (!rid) return '';
        if (mediaCache.has(rid)) return mediaCache.get(rid);
        const rel = rels.get(rid);
        if (!rel || rel.external) { mediaCache.set(rid, ''); return ''; }
        const url = bytesToDataUrl(zip.get(rel.target), rel.target);
        mediaCache.set(rid, url);
        return url;
      }

      function renderRun(rEl, container) {
        const rPr = firstByLocal(rEl, 'rPr');
        const span = document.createElement('span');
        let hasStyle = false;
        if (rPr) {
          const b = firstByLocal(rPr, 'b');
          if (b && !/^(0|false)$/i.test(getAttr(b, 'val'))) { span.style.fontWeight = '700'; hasStyle = true; }
          const it = firstByLocal(rPr, 'i');
          if (it && !/^(0|false)$/i.test(getAttr(it, 'val'))) { span.style.fontStyle = 'italic'; hasStyle = true; }
          const u = firstByLocal(rPr, 'u');
          const del = firstByLocal(rPr, 'strike') || firstByLocal(rPr, 'dstrike');
          const decos = [];
          if (u && getAttr(u, 'val') !== 'none') decos.push('underline');
          if (del && !/^(0|false)$/i.test(getAttr(del, 'val'))) decos.push('line-through');
          if (decos.length) { span.style.textDecoration = decos.join(' '); hasStyle = true; }
          const col = safeColor(getAttr(firstByLocal(rPr, 'color'), 'val'));
          if (col && col !== '#000000') { span.style.color = col; hasStyle = true; }
          const hl = getAttr(firstByLocal(rPr, 'highlight'), 'val');
          if (HIGHLIGHT_MAP[hl]) { span.style.background = HIGHLIGHT_MAP[hl]; span.style.color = '#111827'; hasStyle = true; }
          const sz = Number(getAttr(firstByLocal(rPr, 'sz'), 'val'));
          if (sz > 0) { span.style.fontSize = `${(sz / 2).toFixed(1)}pt`; hasStyle = true; }
          const va = getAttr(firstByLocal(rPr, 'vertAlign'), 'val');
          if (va === 'superscript' || va === 'subscript') {
            span.style.verticalAlign = va === 'superscript' ? 'super' : 'sub';
            span.style.fontSize = '0.78em';
            hasStyle = true;
          }
        }

        const target = hasStyle ? span : container;
        for (let ch = rEl.firstElementChild; ch; ch = ch.nextElementSibling) {
          const ln = ch.localName;
          if (ln === 't' || ln === 'delText') {
            target.append(document.createTextNode(ch.textContent || ''));
          } else if (ln === 'tab') {
            target.append(document.createTextNode('    '));
          } else if (ln === 'br') {
            if (getAttr(ch, 'type') === 'page') {
              const hr = document.createElement('hr');
              hr.className = 'doc-page-break';
              target.append(hr);
            } else {
              target.append(document.createElement('br'));
            }
          } else if (ln === 'drawing' || ln === 'pict') {
            const blip = allByLocal(ch, 'blip')[0];
            const imgData = allByLocal(ch, 'imagedata')[0];
            const rid = blip ? getRelId(blip, 'embed') : (imgData ? getRelId(imgData, 'id') : '');
            const src = getRelDataUrl(rid);
            if (src) {
              const img = document.createElement('img');
              img.className = 'doc-word-img';
              img.src = src;
              img.alt = '';
              target.append(img);
            }
          }
        }
        if (hasStyle && span.childNodes.length) container.append(span);
      }

      let charCount = 0, paraCount = 0;
      const headings = [];
      const numCounters = new Map();

      function renderParagraph(pEl, container) {
        paraCount++;
        const pPr = firstByLocal(pEl, 'pPr');
        const styleId = getAttr(firstByLocal(pPr, 'pStyle'), 'val');
        const hLevel = resolveHeadingLevel(styleId, pPr, styleMap);
        const node = document.createElement(hLevel ? `h${hLevel}` : 'p');
        if (hLevel) node.id = `doc-h-${headings.length}`;

        const jcVal = getAttr(firstByLocal(pPr, 'jc'), 'val') || styleMap.get(styleId)?.jc || '';
        if (jcVal === 'center' || jcVal === 'right') node.style.textAlign = jcVal;
        else if (jcVal === 'both' || jcVal === 'distribute') node.style.textAlign = 'justify';

        const indEl = firstByLocal(pPr, 'ind');
        if (indEl) {
          const leftTw = Number(getAttr(indEl, 'left') || getAttr(indEl, 'start'));
          if (leftTw > 0) node.style.marginLeft = `${Math.round(leftTw / 20)}pt`;
          const firstTw = Number(getAttr(indEl, 'firstLine'));
          if (firstTw > 0) node.style.textIndent = `${Math.round(firstTw / 20)}pt`;
        }
        const shd = safeColor(getAttr(firstByLocal(pPr, 'shd'), 'fill'));
        if (shd) { node.style.background = shd; node.style.padding = '4px 8px'; node.style.borderRadius = '4px'; }

        const numPr = firstByLocal(pPr, 'numPr');
        if (numPr && !hLevel) {
          const ilvl = getAttr(firstByLocal(numPr, 'ilvl'), 'val') || '0';
          const numId = getAttr(firstByLocal(numPr, 'numId'), 'val') || '0';
          const fmt = numMap.get(numId)?.get(ilvl) || 'bullet';
          node.style.marginLeft = `${(Number(ilvl) + 1) * 18}px`;
          const mark = document.createElement('span');
          mark.className = 'doc-list-mark';
          if (fmt === 'decimal' || fmt === 'lowerLetter' || fmt === 'upperLetter') {
            const cKey = `${numId}:${ilvl}`;
            const next = (numCounters.get(cKey) || 0) + 1;
            numCounters.set(cKey, next);
            mark.textContent = `${next}. `;
          } else {
            mark.textContent = '• ';
          }
          node.append(mark);
        }

        for (let ch = pEl.firstElementChild; ch; ch = ch.nextElementSibling) {
          if (ch.localName === 'r') {
            renderRun(ch, node);
          } else if (ch.localName === 'hyperlink') {
            const rid = getRelId(ch, 'id');
            const href = safeUrl(rels.get(rid)?.target || '');
            const a = href ? document.createElement('a') : document.createElement('span');
            if (href) {
              a.href = href;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
            }
            for (const rr of childrenByLocal(ch, 'r')) renderRun(rr, a);
            node.append(a);
          }
        }

        const txt = (node.textContent || '').trim();
        charCount += txt.length;
        if (hLevel && txt) headings.push({ level: hLevel, text: txt, id: node.id });
        if (!node.childNodes.length) node.append(document.createElement('br'));
        container.append(node);
      }

      function renderTable(tblEl, container) {
        const table = document.createElement('table');
        table.className = 'doc-word-tbl';
        const rows = childrenByLocal(tblEl, 'tr');
        const trNodes = [];
        const vMergeHeads = new Map(); // gridCol -> { td, count }

        for (const trEl of rows) {
          const tr = document.createElement('tr');
          let gCol = 0;
          for (const tcEl of childrenByLocal(trEl, 'tc')) {
            const tcPr = firstByLocal(tcEl, 'tcPr');
            const span = Math.max(1, Number(getAttr(firstByLocal(tcPr, 'gridSpan'), 'val')) || 1);
            const vmEl = firstByLocal(tcPr, 'vMerge');
            const vmVal = vmEl ? (getAttr(vmEl, 'val') || 'continue') : '';

            if (vmEl && vmVal !== 'restart' && vMergeHeads.has(gCol)) {
              const head = vMergeHeads.get(gCol);
              head.count++;
              head.td.rowSpan = head.count;
              gCol += span;
              continue;
            }

            const tdEl = document.createElement('td');
            if (span > 1) tdEl.colSpan = span;
            const shd = safeColor(getAttr(firstByLocal(tcPr, 'shd'), 'fill'));
            if (shd) { tdEl.style.background = shd; tdEl.style.color = '#111827'; }

            for (let ch = tcEl.firstElementChild; ch; ch = ch.nextElementSibling) {
              if (ch.localName === 'p') renderParagraph(ch, tdEl);
              else if (ch.localName === 'tbl') renderTable(ch, tdEl);
            }
            tr.append(tdEl);
            if (vmEl && vmVal === 'restart') vMergeHeads.set(gCol, { td: tdEl, count: 1 });
            else vMergeHeads.delete(gCol);
            gCol += span;
          }
          trNodes.push(tr);
        }
        table.append(...trNodes);
        container.append(table);
      }

      const paperFrag = document.createDocumentFragment();
      for (let ch = bodyEl.firstElementChild; ch; ch = ch.nextElementSibling) {
        if (ch.localName === 'p') renderParagraph(ch, paperFrag);
        else if (ch.localName === 'tbl') renderTable(ch, paperFrag);
      }

      statsBadge.hidden = false;
      statsBadge.textContent = `${paraCount} ${zh ? '段' : 'paras'} · ${charCount} ${zh ? '字' : 'chars'}`;
      for (const c of [outlineBtn, searchInp, themeBtn, zoomSel]) c.disabled = false;

      docRenderFn = () => {
        const layout = el('div', 'doc-word-layout');
        const outline = el('aside', 'doc-outline');
        outline.hidden = !showOutline;
        const outHead = el('div', 'doc-outline-hd', zh ? `文档大纲 (${headings.length})` : `Outline (${headings.length})`);
        outline.append(outHead);

        const paperWrap = el('div', 'doc-word-scroll');
        const paper = el('div', 'doc-paper' + (darkPaper ? ' dark' : ''));
        paper.style.fontSize = `${Math.round(14 * zoomPct / 100)}px`;
        paper.style.width = `${Math.round(790 * zoomPct / 100)}px`;
        paper.append(paperFrag.cloneNode(true));

        if (!headings.length) {
          outline.append(el('div', 'tb-lbl', zh ? '未检测到标题样式' : 'No headings found'));
        } else {
          for (const h of headings) {
            const btn = el('button', 'doc-outline-item', h.text);
            btn.type = 'button';
            btn.style.paddingLeft = `${8 + (h.level - 1) * 12}px`;
            btn.onclick = () => paper.querySelector('#' + CSS.escape(h.id))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            outline.append(btn);
          }
        }

        const hits = highlightNodesText(paper, searchQ);
        matchBadge.hidden = !searchQ.trim();
        matchBadge.textContent = `${hits} ${zh ? '处匹配' : 'hits'}`;

        paperWrap.append(paper);
        layout.append(outline, paperWrap);
        content.replaceChildren(layout);
      };
      docRenderFn();
    }

    outlineBtn.onclick = () => {
      showOutline = !showOutline;
      outlineBtn.classList.toggle('on', showOutline);
      docRenderFn?.();
    };
    themeBtn.onclick = () => {
      darkPaper = !darkPaper;
      themeBtn.textContent = darkPaper ? (zh ? '🌙 暗黑底色' : '🌙 Dark') : (zh ? '☀ 纸张底色' : '☀ Paper');
      docRenderFn?.();
    };
    zoomSel.onchange = () => { zoomPct = Number(zoomSel.value) || 100; docRenderFn?.(); };
    searchInp.oninput = () => { searchQ = searchInp.value; docRenderFn?.(); };
  };

  // ---------- 2. Excel Online Viewer (Read-Only .xlsx / .csv / .tsv) ----------
  function colIndexFromRef(ref) {
    const m = String(ref || '').match(/^([A-Z]+)/i);
    if (!m) return -1;
    let n = 0;
    for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function colNameFromIndex(idx) {
    let n = idx + 1, s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function parseCellRef(ref) {
    const m = String(ref || '').match(/^([A-Z]+)(\d+)$/i);
    if (!m) return null;
    return { col: colIndexFromRef(m[1]), row: Number(m[2]) - 1 };
  }

  function formatExcelSerialDate(serial, fmt) {
    if (!Number.isFinite(serial)) return String(serial);
    const ms = Date.UTC(1899, 11, 30) + Math.round(serial * 86400000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return String(serial);
    const pad = n => String(n).padStart(2, '0');
    const dateStr = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const hasTime = (serial % 1) !== 0 || /[hs]/i.test(fmt || '');
    return hasTime ? `${dateStr} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : dateStr;
  }

  function parseCSV(text, delim = ',') {
    const rows = [];
    let cur = '', row = [], inQ = false;
    const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    for (let i = 0; i < clean.length; i++) {
      const c = clean[i];
      if (inQ) {
        if (c === '"' && clean[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') inQ = false;
        else cur += c;
      } else {
        if (c === '"') inQ = true;
        else if (c === delim) { row.push({ v: cur, f: '', num: false }); cur = ''; }
        else if (c === '\r' || c === '\n') {
          if (c === '\r' && clean[i + 1] === '\n') i++;
          row.push({ v: cur, f: '', num: false });
          rows.push(row);
          row = [];
          cur = '';
        } else cur += c;
      }
    }
    if (cur.length || row.length) {
      row.push({ v: cur, f: '', num: false });
      rows.push(row);
    }
    return rows;
  }

  M.excelview = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    const PAGE_SIZE = 500;
    let sheets = []; // { name, rows, maxCols, merges }
    let activeIdx = 0;
    let freezeHeader = true;
    let filterQ = '';
    let pageIdx = 0;
    let selectedCell = null; // { ref, v, f }

    const frame = createViewerFrame(root, ctx, {
      accept: '.xlsx,.xls,.csv,.tsv',
      emptyTitle: zh ? 'Excel 表格本地只读预览（.xlsx / .csv）' : 'Excel Spreadsheet Preview (.xlsx / .csv)',
      emptyHint: zh
        ? '点击选择或拖入 .xlsx / .csv 文件（支持多工作表、合并单元格、公式预览与行筛选；纯本地解析不上云）。'
        : 'Open or drop a .xlsx / .csv workbook to view multiple sheets, merged cells & formulas locally.',
      onFile: openExcelFile,
    });

    const filterInp = el('input', 'tb-inp');
    filterInp.type = 'search';
    filterInp.placeholder = zh ? '筛选行关键词…' : 'Filter rows…';
    filterInp.style.width = '180px';
    const freezeBtn = el('button', 'tb-btn sec sm on', zh ? '❄ 冻结首行' : '❄ Freeze Row 1');
    const prevPageBtn = el('button', 'tb-btn sec sm', '◀');
    const pageLbl = el('span', 'tb-badge');
    const nextPageBtn = el('button', 'tb-btn sec sm', '▶');
    prevPageBtn.hidden = pageLbl.hidden = nextPageBtn.hidden = true;
    const dimBadge = el('span', 'tb-badge');
    dimBadge.hidden = true;
    for (const c of [filterInp, freezeBtn]) c.disabled = true;

    frame.ctrlSlot.append(filterInp, freezeBtn, prevPageBtn, pageLbl, nextPageBtn, el('span', 'sp'), dimBadge);

    function renderGrid() {
      const sheet = sheets[activeIdx];
      if (!sheet) return;
      const shell = el('div', 'doc-xls-shell');

      const fBar = el('div', 'doc-xls-formula');
      const fRef = el('span', 'doc-xls-ref tb-mono', selectedCell ? selectedCell.ref : 'A1');
      const fVal = el('span', 'doc-xls-fval tb-mono', selectedCell
        ? (selectedCell.f ? `=${selectedCell.f}   →   ${selectedCell.v}` : selectedCell.v)
        : (zh ? '点击任意单元格查看完整内容或公式（只读）' : 'Click any cell to inspect value or formula (read-only)'));
      fBar.append(fRef, fVal);

      const q = filterQ.trim().toLowerCase();
      const matchedRowIdxs = [];
      for (let r = 0; r < sheet.rows.length; r++) {
        if (!q || sheet.rows[r].some(c => c && String(c.v).toLowerCase().includes(q))) matchedRowIdxs.push(r);
      }

      const totalPages = Math.max(1, Math.ceil(matchedRowIdxs.length / PAGE_SIZE));
      if (pageIdx >= totalPages) pageIdx = totalPages - 1;
      const start = pageIdx * PAGE_SIZE;
      const slice = matchedRowIdxs.slice(start, start + PAGE_SIZE);

      prevPageBtn.hidden = pageLbl.hidden = nextPageBtn.hidden = totalPages <= 1;
      prevPageBtn.disabled = pageIdx <= 0;
      nextPageBtn.disabled = pageIdx >= totalPages - 1;
      pageLbl.textContent = `${pageIdx + 1} / ${totalPages}`;

      const colCount = Math.max(1, sheet.maxCols);
      const tblWrap = el('div', 'doc-xls-wrap');
      const table = document.createElement('table');
      table.className = 'doc-xls-tbl';

      const thead = document.createElement('thead');
      const hRow = document.createElement('tr');
      const corner = document.createElement('th');
      corner.className = 'doc-xls-rn';
      hRow.append(corner);
      for (let c = 0; c < colCount; c++) {
        const th = document.createElement('th');
        th.textContent = colNameFromIndex(c);
        hRow.append(th);
      }
      thead.append(hRow);
      table.append(thead);

      const tbody = document.createElement('tbody');
      const mergesDisabled = !!q || totalPages > 1;

      for (let i = 0; i < slice.length; i++) {
        const r = slice[i];
        const rowData = sheet.rows[r] || [];
        const tr = document.createElement('tr');
        if (freezeHeader && r === 0 && !q) tr.className = 'doc-xls-freeze';

        const rn = document.createElement('th');
        rn.className = 'doc-xls-rn';
        rn.textContent = String(r + 1);
        tr.append(rn);

        for (let c = 0; c < colCount; c++) {
          const mk = `${r},${c}`;
          if (!mergesDisabled && sheet.mergeCovered.has(mk)) continue;
          const cell = rowData[c];
          const tdEl = document.createElement('td');
          if (!mergesDisabled && sheet.mergeTopLeft.has(mk)) {
            const m = sheet.mergeTopLeft.get(mk);
            if (m.colspan > 1) tdEl.colSpan = m.colspan;
            if (m.rowspan > 1) tdEl.rowSpan = m.rowspan;
          }
          if (cell) {
            tdEl.textContent = cell.v;
            if (cell.num) tdEl.classList.add('num');
          }
          tdEl.onclick = () => {
            selectedCell = { ref: `${colNameFromIndex(c)}${r + 1}`, v: cell?.v || '', f: cell?.f || '' };
            fRef.textContent = selectedCell.ref;
            fVal.textContent = selectedCell.f ? `=${selectedCell.f}   →   ${selectedCell.v}` : selectedCell.v;
            tbody.querySelector('td.sel')?.classList.remove('sel');
            tdEl.classList.add('sel');
          };
          tr.append(tdEl);
        }
        tbody.append(tr);
      }
      table.append(tbody);
      tblWrap.append(table);

      const sheetBar = el('div', 'doc-xls-sheets');
      for (let i = 0; i < sheets.length; i++) {
        const b = el('button', 'tb-tab' + (i === activeIdx ? ' on' : ''), sheets[i].name);
        b.type = 'button';
        b.onclick = () => {
          activeIdx = i;
          pageIdx = 0;
          selectedCell = null;
          renderGrid();
        };
        sheetBar.append(b);
      }

      dimBadge.hidden = false;
      dimBadge.textContent = `${matchedRowIdxs.length} ${zh ? '行' : 'rows'} × ${colCount} ${zh ? '列' : 'cols'}`;
      shell.append(fBar, tblWrap, sheetBar);
      frame.content.replaceChildren(shell);
    }

    async function openExcelFile(file) {
      const buf = await file.arrayBuffer();
      const u8 = new Uint8Array(buf);
      const ext = file.name.split('.').pop().toLowerCase();

      if (isOleBinary(u8)) {
        throw new Error(zh
          ? '检测到旧版 Excel 二进制格式 (.xls)。纯浏览器端仅支持标准的 .xlsx 与 .csv/.tsv 格式，请先另存为 .xlsx 后再预览。'
          : 'Legacy binary .xls detected. Please convert to .xlsx or .csv before previewing.');
      }

      if (ext === 'csv' || ext === 'tsv') {
        const rows = parseCSV(td.decode(u8), ext === 'tsv' ? '\t' : ',');
        const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 1);
        sheets = [{ name: file.name, rows, maxCols, mergeTopLeft: new Map(), mergeCovered: new Set() }];
      } else {
        const zip = await unzipOOXML(u8);
        const wbXml = parseXml(zip.get('xl/workbook.xml'));
        if (!wbXml) throw new Error(zh ? '未找到 xl/workbook.xml，请确认是有效的 .xlsx 文件。' : 'Invalid .xlsx: missing xl/workbook.xml');

        const rels = parseRels(zip, 'xl/_rels/workbook.xml.rels', 'xl');
        const sharedStrings = [];
        const sstXml = parseXml(zip.get('xl/sharedstrings.xml'));
        if (sstXml) {
          for (const si of childrenByLocal(sstXml.documentElement, 'si')) {
            const ts = allByLocal(si, 't');
            sharedStrings.push(ts.map(x => x.textContent || '').join(''));
          }
        }

        // Styles for built-in & custom date formats
        const xfs = [];
        const stylesXml = parseXml(zip.get('xl/styles.xml'));
        if (stylesXml) {
          const customFmts = new Map();
          const numFmtsEl = firstByLocal(stylesXml.documentElement, 'numFmts');
          if (numFmtsEl) {
            for (const nf of childrenByLocal(numFmtsEl, 'numFmt')) {
              customFmts.set(Number(getAttr(nf, 'numFmtId')), getAttr(nf, 'formatCode'));
            }
          }
          const cellXfsEl = firstByLocal(stylesXml.documentElement, 'cellXfs');
          if (cellXfsEl) {
            for (const xf of childrenByLocal(cellXfsEl, 'xf')) {
              const id = Number(getAttr(xf, 'numFmtId')) || 0;
              const code = customFmts.get(id) || '';
              const cleanedCode = code.replace(/"[^"]*"|\[[^\]]*\]/g, '');
              const isDate = (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[ymd]{2,}/i.test(cleanedCode);
              xfs.push({ id, code, isDate });
            }
          }
        }

        const parsedSheets = [];
        const sheetEls = allByLocal(firstByLocal(wbXml.documentElement, 'sheets') || wbXml.documentElement, 'sheet');
        for (let idx = 0; idx < sheetEls.length; idx++) {
          const se = sheetEls[idx];
          const name = getAttr(se, 'name') || `Sheet${idx + 1}`;
          const rid = getRelId(se, 'id');
          const target = rels.get(rid)?.target || `xl/worksheets/sheet${idx + 1}.xml`;
          const sXml = parseXml(zip.get(target));
          if (!sXml) continue;

          const rows = [];
          let maxCols = 1;
          const sheetData = firstByLocal(sXml.documentElement, 'sheetData');
          for (const rowEl of childrenByLocal(sheetData, 'row')) {
            const rIdxAttr = Number(getAttr(rowEl, 'r'));
            const rIdx = rIdxAttr > 0 ? rIdxAttr - 1 : rows.length;
            while (rows.length <= rIdx) rows.push([]);
            const rowArr = rows[rIdx];
            for (const cEl of childrenByLocal(rowEl, 'c')) {
              const ref = getAttr(cEl, 'r');
              const cIdx = ref ? colIndexFromRef(ref) : rowArr.length;
              const type = getAttr(cEl, 't');
              const sIdx = Number(getAttr(cEl, 's'));
              const fEl = firstByLocal(cEl, 'f');
              const vEl = firstByLocal(cEl, 'v');
              const isEl = firstByLocal(cEl, 'is');
              const rawV = vEl ? (vEl.textContent || '') : '';
              let disp = '', isNum = false;

              if (type === 's') {
                disp = sharedStrings[Number(rawV)] ?? '';
              } else if (type === 'inlineStr') {
                disp = allByLocal(isEl, 't').map(x => x.textContent || '').join('');
              } else if (type === 'str' || type === 'e') {
                disp = rawV;
              } else if (type === 'b') {
                disp = rawV === '1' ? 'TRUE' : 'FALSE';
              } else if (rawV !== '') {
                const n = Number(rawV);
                const xf = Number.isInteger(sIdx) ? xfs[sIdx] : null;
                if (xf?.isDate && Number.isFinite(n)) {
                  disp = formatExcelSerialDate(n, xf.code);
                } else {
                  disp = rawV;
                  isNum = Number.isFinite(n);
                }
              }

              rowArr[cIdx] = { v: disp, f: fEl ? (fEl.textContent || '') : '', num: isNum };
              if (cIdx + 1 > maxCols) maxCols = cIdx + 1;
            }
          }

          const mergeTopLeft = new Map();
          const mergeCovered = new Set();
          const mergeEls = firstByLocal(sXml.documentElement, 'mergeCells');
          for (const mc of childrenByLocal(mergeEls, 'mergeCell')) {
            const ref = getAttr(mc, 'ref');
            const [aRef, bRef] = ref.split(':');
            const a = parseCellRef(aRef), b = parseCellRef(bRef || aRef);
            if (!a || !b) continue;
            const r1 = Math.min(a.row, b.row), r2 = Math.max(a.row, b.row);
            const c1 = Math.min(a.col, b.col), c2 = Math.max(a.col, b.col);
            mergeTopLeft.set(`${r1},${c1}`, { rowspan: r2 - r1 + 1, colspan: c2 - c1 + 1 });
            for (let r = r1; r <= r2; r++) {
              for (let c = c1; c <= c2; c++) {
                if (r !== r1 || c !== c1) mergeCovered.add(`${r},${c}`);
              }
            }
            if (c2 + 1 > maxCols) maxCols = c2 + 1;
          }

          parsedSheets.push({ name, rows, maxCols, mergeTopLeft, mergeCovered });
        }
        if (!parsedSheets.length) throw new Error(zh ? '工作簿中没有可展示的工作表。' : 'No worksheets found in workbook.');
        sheets = parsedSheets;
      }

      activeIdx = 0;
      pageIdx = 0;
      selectedCell = null;
      filterInp.disabled = freezeBtn.disabled = false;
      renderGrid();
    }

    filterInp.oninput = () => { filterQ = filterInp.value; pageIdx = 0; renderGrid(); };
    freezeBtn.onclick = () => { freezeHeader = !freezeHeader; freezeBtn.classList.toggle('on', freezeHeader); renderGrid(); };
    prevPageBtn.onclick = () => { if (pageIdx > 0) { pageIdx--; renderGrid(); } };
    nextPageBtn.onclick = () => { pageIdx++; renderGrid(); };
  };

  // ---------- 3. PowerPoint Online Viewer (Read-Only .pptx) ----------
  const DEFAULT_PPT_THEME = {
    dk1: '#111827', lt1: '#ffffff', dk2: '#1f2937', lt2: '#f3f4f6',
    tx1: '#111827', bg1: '#ffffff', tx2: '#374151', bg2: '#f3f4f6',
    accent1: '#3b82f6', accent2: '#ef4444', accent3: '#10b981',
    accent4: '#8b5cf6', accent5: '#06b6d4', accent6: '#f97316',
    hlink: '#2563eb', folHlink: '#7c3aed',
  };

  function parsePptTheme(zip) {
    const colors = { ...DEFAULT_PPT_THEME };
    const themeDoc = parseXml(zip.get('ppt/theme/theme1.xml'));
    if (!themeDoc) return colors;
    const clrScheme = allByLocal(themeDoc.documentElement, 'clrScheme')[0];
    if (!clrScheme) return colors;
    for (let ch = clrScheme.firstElementChild; ch; ch = ch.nextElementSibling) {
      const srgb = firstByLocal(ch, 'srgbClr');
      const sysClr = firstByLocal(ch, 'sysClr');
      const hex = safeColor(getAttr(srgb, 'val') || getAttr(sysClr, 'lastClr'));
      if (hex) colors[ch.localName] = hex;
    }
    colors.tx1 = colors.dk1;
    colors.bg1 = colors.lt1;
    colors.tx2 = colors.dk2;
    colors.bg2 = colors.lt2;
    return colors;
  }

  function resolvePptFillColor(node, themeColors) {
    if (!node) return '';
    const solid = firstByLocal(node, 'solidFill');
    if (!solid) return '';
    const srgb = firstByLocal(solid, 'srgbClr');
    if (srgb) return safeColor(getAttr(srgb, 'val'));
    const scheme = firstByLocal(solid, 'schemeClr');
    if (scheme) return themeColors[getAttr(scheme, 'val')] || '';
    return '';
  }

  function renderPptTextBody(txBody, container, scaleFactor, themeColors) {
    for (const pEl of childrenByLocal(txBody, 'p')) {
      const pPr = firstByLocal(pEl, 'pPr');
      const pNode = document.createElement('div');
      pNode.className = 'doc-ppt-p';
      const algn = getAttr(pPr, 'algn');
      if (algn === 'ctr') pNode.style.textAlign = 'center';
      else if (algn === 'r') pNode.style.textAlign = 'right';
      const lvl = Number(getAttr(pPr, 'lvl')) || 0;
      if (lvl > 0) pNode.style.paddingLeft = `${lvl * 14 * scaleFactor}px`;

      const buNone = firstByLocal(pPr, 'buNone');
      const buChar = firstByLocal(pPr, 'buChar');
      const buAuto = firstByLocal(pPr, 'buAutoNum');
      if (!buNone && (buChar || buAuto)) {
        const bullet = document.createElement('span');
        bullet.textContent = (buChar ? getAttr(buChar, 'char') : '•') + ' ';
        bullet.style.opacity = '0.8';
        pNode.append(bullet);
      }

      let hasText = false;
      for (const ch of [...pEl.children]) {
        if (ch.localName === 'br') {
          pNode.append(document.createElement('br'));
        } else if (ch.localName === 'r' || ch.localName === 'fld') {
          const tEl = firstByLocal(ch, 't');
          const txt = tEl ? (tEl.textContent || '') : '';
          if (!txt) continue;
          hasText = true;
          const rPr = firstByLocal(ch, 'rPr');
          const span = document.createElement('span');
          span.textContent = txt;
          const sz = Number(getAttr(rPr, 'sz'));
          const pt = sz > 0 ? sz / 100 : 18;
          span.style.fontSize = `${Math.max(8, pt * 1.333 * scaleFactor)}px`;
          if (getAttr(rPr, 'b') === '1') span.style.fontWeight = '700';
          if (getAttr(rPr, 'i') === '1') span.style.fontStyle = 'italic';
          const col = resolvePptFillColor(rPr, themeColors);
          if (col) span.style.color = col;
          pNode.append(span);
        }
      }
      if (!hasText) {
        const endSz = Number(getAttr(firstByLocal(pEl, 'endParaRPr'), 'sz'));
        pNode.style.minHeight = `${Math.max(8, (endSz > 0 ? endSz / 100 : 14) * 1.333 * scaleFactor)}px`;
      }
      container.append(pNode);
    }
  }

  M.pptview = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    let slides = []; // { idx, xml, rels, notesText }
    let sldW = 12192000, sldH = 6858000;
    let themeColors = { ...DEFAULT_PPT_THEME };
    let mediaCache = new Map();
    let zipRef = null;
    let activeIdx = 0;
    let showNotes = true;
    let ro = null;

    const frame = createViewerFrame(root, ctx, {
      accept: '.pptx,.ppt',
      emptyTitle: zh ? 'PowerPoint 本地只读放映预览（.pptx）' : 'PowerPoint Presentation Preview (.pptx)',
      emptyHint: zh
        ? '点击选择或拖入 .pptx 文件（支持左侧缩略图目录、图文表格精准排版、演讲者备注与全屏放映；纯本地解析不上云）。'
        : 'Open or drop a .pptx deck to preview slides, thumbnails, notes & fullscreen locally.',
      onFile: openPptFile,
    });

    const prevBtn = el('button', 'tb-btn sec sm', zh ? '◀ 上一页' : '◀ Prev');
    const countLbl = el('span', 'tb-badge', '0 / 0');
    const nextBtn = el('button', 'tb-btn sec sm', zh ? '下一页 ▶' : 'Next ▶');
    const notesBtn = el('button', 'tb-btn sec sm on', zh ? '📝 备注' : '📝 Notes');
    const fsBtn = el('button', 'tb-btn sm', zh ? '⛶ 全屏放映' : '⛶ Fullscreen');
    for (const c of [prevBtn, nextBtn, notesBtn, fsBtn]) c.disabled = true;

    frame.ctrlSlot.append(prevBtn, countLbl, nextBtn, notesBtn, el('span', 'sp'), fsBtn);

    function getSlideImg(rels, rid) {
      if (!rid || !zipRef) return '';
      const cacheKey = `${rid}:${rels.get(rid)?.target || ''}`;
      if (mediaCache.has(cacheKey)) return mediaCache.get(cacheKey);
      const rel = rels.get(rid);
      if (!rel || rel.external) return '';
      const url = bytesToDataUrl(zipRef.get(rel.target), rel.target);
      mediaCache.set(cacheKey, url);
      return url;
    }

    function buildSlideCanvas(slide, pixelWidth) {
      const box = el('div', 'doc-ppt-slide');
      const aspect = sldW / sldH;
      const pixelHeight = pixelWidth / aspect;
      box.style.width = `${Math.round(pixelWidth)}px`;
      box.style.height = `${Math.round(pixelHeight)}px`;

      // Base reference PPT pixel width (~960px for 10in @ 96dpi, 1280px for 13.33in)
      const slidePxW = sldW / 9525;
      const scaleFactor = pixelWidth / Math.max(320, slidePxW);

      const cSld = firstByLocal(slide.xml.documentElement, 'cSld');
      const bgEl = firstByLocal(cSld, 'bg');
      const bgPr = firstByLocal(bgEl, 'bgPr');
      const bgColor = resolvePptFillColor(bgPr, themeColors);
      if (bgColor) box.style.background = bgColor;

      const spTree = firstByLocal(cSld, 'spTree');

      function renderTreeNodes(parent, offX = 0, offY = 0, grpScaleX = 1, grpScaleY = 1) {
        for (let ch = parent.firstElementChild; ch; ch = ch.nextElementSibling) {
          const ln = ch.localName;
          if (ln === 'grpSp') {
            const gPr = firstByLocal(ch, 'grpSpPr');
            const xf = firstByLocal(gPr, 'xfrm');
            const off = firstByLocal(xf, 'off'), ext = firstByLocal(xf, 'ext');
            const chOff = firstByLocal(xf, 'chOff'), chExt = firstByLocal(xf, 'chExt');
            const gx = Number(getAttr(off, 'x')) || 0, gy = Number(getAttr(off, 'y')) || 0;
            const gcx = Number(getAttr(ext, 'cx')) || 1, gcy = Number(getAttr(ext, 'cy')) || 1;
            const cx0 = Number(getAttr(chOff, 'x')) || 0, cy0 = Number(getAttr(chOff, 'y')) || 0;
            const ccx = Number(getAttr(chExt, 'cx')) || gcx, ccy = Number(getAttr(chExt, 'cy')) || gcy;
            renderTreeNodes(ch, offX + (gx - cx0) * grpScaleX, offY + (gy - cy0) * grpScaleY, grpScaleX * (gcx / ccx), grpScaleY * (gcy / ccy));
            continue;
          }

          if (ln !== 'sp' && ln !== 'pic' && ln !== 'graphicFrame') continue;
          const xfrm = ln === 'graphicFrame'
            ? firstByLocal(ch, 'xfrm')
            : firstByLocal(firstByLocal(ch, 'spPr'), 'xfrm');
          const off = firstByLocal(xfrm, 'off'), ext = firstByLocal(xfrm, 'ext');
          if (!off || !ext) continue;
          const x = offX + (Number(getAttr(off, 'x')) || 0) * grpScaleX;
          const y = offY + (Number(getAttr(off, 'y')) || 0) * grpScaleY;
          const cx = (Number(getAttr(ext, 'cx')) || 0) * grpScaleX;
          const cy = (Number(getAttr(ext, 'cy')) || 0) * grpScaleY;
          if (cx <= 0 || cy <= 0) continue;

          const item = document.createElement('div');
          item.className = 'doc-ppt-item';
          item.style.left = `${(x / sldW) * 100}%`;
          item.style.top = `${(y / sldH) * 100}%`;
          item.style.width = `${(cx / sldW) * 100}%`;
          item.style.height = `${(cy / sldH) * 100}%`;
          const rot = Number(getAttr(xfrm, 'rot'));
          if (rot) item.style.transform = `rotate(${(rot / 60000).toFixed(2)}deg)`;

          if (ln === 'sp') {
            const spPr = firstByLocal(ch, 'spPr');
            const fill = resolvePptFillColor(spPr, themeColors);
            if (fill) item.style.background = fill;
            const lnEl = firstByLocal(spPr, 'ln');
            const lnCol = resolvePptFillColor(lnEl, themeColors);
            if (lnCol) item.style.border = `${Math.max(1, Math.round(1.5 * scaleFactor))}px solid ${lnCol}`;
            if (getAttr(firstByLocal(spPr, 'prstGeom'), 'prst') === 'roundRect') {
              item.style.borderRadius = `${Math.round(8 * scaleFactor)}px`;
            }
            const txBody = firstByLocal(ch, 'txBody');
            if (txBody) {
              const anchor = getAttr(firstByLocal(txBody, 'bodyPr'), 'anchor');
              if (anchor === 'ctr') item.style.justifyContent = 'center';
              else if (anchor === 'b') item.style.justifyContent = 'flex-end';
              renderPptTextBody(txBody, item, scaleFactor, themeColors);
            }
          } else if (ln === 'pic') {
            const blip = allByLocal(ch, 'blip')[0];
            const src = getSlideImg(slide.rels, blip ? getRelId(blip, 'embed') : '');
            if (src) {
              const img = document.createElement('img');
              img.className = 'doc-ppt-img';
              img.src = src;
              img.alt = '';
              item.append(img);
            }
          } else if (ln === 'graphicFrame') {
            const aTbl = allByLocal(ch, 'tbl')[0];
            if (aTbl) {
              const table = document.createElement('table');
              table.className = 'doc-ppt-tbl';
              for (const trEl of childrenByLocal(aTbl, 'tr')) {
                const tr = document.createElement('tr');
                for (const tcEl of childrenByLocal(trEl, 'tc')) {
                  if (getAttr(tcEl, 'hMerge') === '1' || getAttr(tcEl, 'vMerge') === '1') continue;
                  const tdEl = document.createElement('td');
                  const gs = Number(getAttr(tcEl, 'gridSpan'));
                  const rs = Number(getAttr(tcEl, 'rowSpan'));
                  if (gs > 1) tdEl.colSpan = gs;
                  if (rs > 1) tdEl.rowSpan = rs;
                  const tcFill = resolvePptFillColor(firstByLocal(tcEl, 'tcPr'), themeColors);
                  if (tcFill) tdEl.style.background = tcFill;
                  const tx = firstByLocal(tcEl, 'txBody');
                  if (tx) renderPptTextBody(tx, tdEl, scaleFactor, themeColors);
                  tr.append(tdEl);
                }
                table.append(tr);
              }
              item.append(table);
            }
          }
          box.append(item);
        }
      }

      if (spTree) renderTreeNodes(spTree);
      return box;
    }

    function renderDeck() {
      if (!slides.length) return;
      ro?.disconnect();
      const layout = el('div', 'doc-ppt-layout');

      const rail = el('div', 'doc-ppt-rail');
      for (let i = 0; i < slides.length; i++) {
        const card = el('button', 'doc-ppt-thumb' + (i === activeIdx ? ' on' : ''));
        card.type = 'button';
        const num = el('span', 'doc-ppt-tnum', String(i + 1));
        const mini = buildSlideCanvas(slides[i], 148);
        mini.style.pointerEvents = 'none';
        card.append(num, mini);
        card.onclick = () => { activeIdx = i; renderDeck(); };
        rail.append(card);
      }

      const mainCol = el('div', 'doc-ppt-main');
      const stage = el('div', 'doc-ppt-stage');
      const notesBox = el('div', 'doc-ppt-notes');
      const curSlide = slides[activeIdx];
      notesBox.hidden = !showNotes || !curSlide.notesText;
      if (curSlide.notesText) {
        notesBox.append(el('div', 'tb-lbl', zh ? '演讲者备注' : 'Speaker Notes'), el('div', '', curSlide.notesText));
      }

      mainCol.append(stage, notesBox);
      layout.append(rail, mainCol);
      frame.content.replaceChildren(layout);

      const paintStage = () => {
        const rect = stage.getBoundingClientRect();
        const availW = Math.max(300, rect.width - 28);
        const availH = Math.max(180, rect.height - 28);
        const aspect = sldW / sldH;
        const w = Math.min(availW, availH * aspect);
        stage.replaceChildren(buildSlideCanvas(curSlide, w));
      };
      requestAnimationFrame(paintStage);
      ro = new ResizeObserver(paintStage);
      ro.observe(stage);

      countLbl.textContent = `${activeIdx + 1} / ${slides.length}`;
      prevBtn.disabled = activeIdx <= 0;
      nextBtn.disabled = activeIdx >= slides.length - 1;
      rail.querySelector('.doc-ppt-thumb.on')?.scrollIntoView({ block: 'nearest' });
    }

    async function openPptFile(file) {
      const buf = await file.arrayBuffer();
      const u8 = new Uint8Array(buf);
      if (isOleBinary(u8)) {
        throw new Error(zh
          ? '检测到旧版 PowerPoint 二进制格式 (.ppt)。纯浏览器端仅支持标准的 .pptx 格式，请先另存为 .pptx 后再预览。'
          : 'Legacy binary .ppt detected. Please convert to .pptx before previewing.');
      }

      zipRef = await unzipOOXML(u8);
      mediaCache = new Map();
      const presXml = parseXml(zipRef.get('ppt/presentation.xml'));
      if (!presXml) throw new Error(zh ? '未找到 ppt/presentation.xml，请确认是有效的 .pptx 文件。' : 'Invalid .pptx: missing ppt/presentation.xml');

      const szEl = firstByLocal(presXml.documentElement, 'sldSz');
      sldW = Number(getAttr(szEl, 'cx')) || 12192000;
      sldH = Number(getAttr(szEl, 'cy')) || 6858000;
      themeColors = parsePptTheme(zipRef);

      const presRels = parseRels(zipRef, 'ppt/_rels/presentation.xml.rels', 'ppt');
      const sldIds = allByLocal(firstByLocal(presXml.documentElement, 'sldIdLst') || presXml.documentElement, 'sldId');
      const ordered = [];
      for (const sid of sldIds) {
        const rid = getRelId(sid, 'id');
        const target = presRels.get(rid)?.target;
        if (!target) continue;
        const xml = parseXml(zipRef.get(target));
        if (!xml) continue;
        const parts = target.split('/');
        const fname = parts.pop();
        const dir = parts.join('/');
        const sRels = parseRels(zipRef, `${dir}/_rels/${fname}.rels`, dir);
        let notesText = '';
        for (const r of sRels.values()) {
          if (!r.external && r.target.includes('notesslide')) {
            const nXml = parseXml(zipRef.get(r.target));
            if (nXml) {
              notesText = allByLocal(nXml.documentElement, 't').map(t => t.textContent || '').join(' ').trim();
            }
          }
        }
        ordered.push({ idx: ordered.length, xml, rels: sRels, notesText });
      }
      if (!ordered.length) throw new Error(zh ? '演示文稿中没有可展示的幻灯片。' : 'No slides found in .pptx');

      slides = ordered;
      activeIdx = 0;
      notesBtn.disabled = fsBtn.disabled = false;
      renderDeck();
    }

    prevBtn.onclick = () => { if (activeIdx > 0) { activeIdx--; renderDeck(); } };
    nextBtn.onclick = () => { if (activeIdx < slides.length - 1) { activeIdx++; renderDeck(); } };
    notesBtn.onclick = () => { showNotes = !showNotes; notesBtn.classList.toggle('on', showNotes); renderDeck(); };
    fsBtn.onclick = () => {
      const target = frame.content.querySelector('.doc-ppt-stage') || frame.shell;
      target?.requestFullscreen?.().catch(() => {});
    };

    const onKey = e => {
      if (!root.isConnected || root.closest('[hidden]') || !slides.length) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      if ((e.key === 'ArrowLeft' || e.key === 'PageUp') && activeIdx > 0) {
        e.preventDefault(); activeIdx--; renderDeck();
      } else if ((e.key === 'ArrowRight' || e.key === 'PageDown') && activeIdx < slides.length - 1) {
        e.preventDefault(); activeIdx++; renderDeck();
      }
    };
    document.addEventListener('keydown', onKey);
    ctx.onUnmount(() => { ro?.disconnect(); document.removeEventListener('keydown', onKey); });
  };

  // ---------- 4. PDF Online Viewer (Read-Only Native Blob Iframe) ----------
  M.pdfview = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    let curUrl = '';

    const frame = createViewerFrame(root, ctx, {
      accept: '.pdf,application/pdf',
      emptyTitle: zh ? 'PDF 文档本地高清预览' : 'PDF Document Preview',
      emptyHint: zh
        ? '点击选择或拖入本地 .pdf 文件，直接调用浏览器原生 PDF 引擎进行只读阅读、文本检索、缩放与打印（不上传服务器）。'
        : 'Open or drop a local .pdf file for crisp browser-native read-only viewing, search & print.',
      onFile: openPdfFile,
    });

    const pageCountBadge = el('span', 'tb-badge');
    pageCountBadge.hidden = true;
    const pageInp = el('input', 'tb-inp tb-mono');
    pageInp.type = 'number';
    pageInp.min = '1';
    pageInp.value = '1';
    pageInp.style.width = '76px';
    const goBtn = el('button', 'tb-btn sec sm', zh ? '跳转页码' : 'Go Page');
    const popBtn = el('button', 'tb-btn sec sm', zh ? '↗ 新标签页打开' : '↗ Open Tab');
    for (const c of [pageInp, goBtn, popBtn]) c.disabled = true;

    frame.ctrlSlot.append(pageCountBadge, pageInp, goBtn, el('span', 'sp'), popBtn);

    function revokeCur() {
      if (curUrl) { try { URL.revokeObjectURL(curUrl); } catch {} curUrl = ''; }
    }

    function mountIframe(pageNum = 1) {
      if (!curUrl) return;
      const ifr = document.createElement('iframe');
      ifr.className = 'doc-pdf-frame';
      ifr.title = 'PDF Preview';
      ifr.src = `${curUrl}#page=${Math.max(1, Number(pageNum) || 1)}`;
      frame.content.replaceChildren(ifr);
    }

    async function openPdfFile(file) {
      const buf = await file.arrayBuffer();
      const u8 = new Uint8Array(buf);
      const head = new TextDecoder('latin1').decode(u8.subarray(0, 1024));
      if (!head.includes('%PDF-')) {
        throw new Error(zh ? '不是有效的 PDF 文件（缺少 %PDF- 文件头）。' : 'Invalid PDF file (missing %PDF- header).');
      }

      const fullLatin = new TextDecoder('latin1').decode(u8);
      const cntMatches = [...fullLatin.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g)];
      const maxCount = cntMatches.reduce((m, x) => Math.max(m, Number(x[1]) || 0), 0)
        || (fullLatin.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;

      revokeCur();
      curUrl = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' }));
      pageCountBadge.hidden = false;
      pageCountBadge.textContent = maxCount > 0 ? `${maxCount} ${zh ? '页' : 'pages'}` : 'PDF';
      pageInp.value = '1';
      if (maxCount > 0) pageInp.max = String(maxCount);
      for (const c of [pageInp, goBtn, popBtn]) c.disabled = false;
      mountIframe(1);
    }

    goBtn.onclick = () => mountIframe(pageInp.value);
    pageInp.onkeydown = e => { if (e.key === 'Enter') mountIframe(pageInp.value); };
    popBtn.onclick = () => { if (curUrl) window.open(curUrl, '_blank', 'noopener'); };
    ctx.onUnmount(revokeCur);
  };
})();
