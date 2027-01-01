/* WebIDE Developer Toolbox — Native Browser-Local Creative & Engineering Suite (7 Tier A tools)
 * photostudio, vectorstudio, audiostudio, musicstudio, cad, circuits, studio3d
 * 100% browser-local (Canvas2D, SVG, Web Audio API). Zero cloud, zero external dependencies.
 */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  function uid(p = 'c') {
    return `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }
  function encodeWav(audioBuf) {
    const ch = audioBuf.numberOfChannels, sr = audioBuf.sampleRate, len = audioBuf.length;
    const dataLen = len * ch * 2;
    const ab = new ArrayBuffer(44 + dataLen);
    const dv = new DataView(ab);
    const ws = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); dv.setUint32(4, 36 + dataLen, true); ws(8, 'WAVE');
    ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, ch, true); dv.setUint32(24, sr, true);
    dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    ws(36, 'data'); dv.setUint32(40, dataLen, true);
    const chans = Array.from({ length: ch }, (_, i) => audioBuf.getChannelData(i));
    let off = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < ch; c++) {
        const s = Math.max(-1, Math.min(1, chans[c][i]));
        dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  // ---------- 1. Photo Studio (Multi-Layer Canvas Editor + Real-Time Filters) ----------
  M.photostudio = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    const W = 800, H = 520;

    function makeLayer(name, fill) {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      if (fill) { g.fillStyle = fill; g.fillRect(0, 0, W, H); }
      return { id: uid('ly'), name, visible: true, opacity: 1, canvas: c };
    }
    let layers = [makeLayer(zh ? '背景层' : 'Background', '#181825'), makeLayer(zh ? '图层 1' : 'Layer 1')];
    let activeIdx = 1, tool = 'brush', color = '#38bdf8', size = 6;
    let filters = { bright: 100, contrast: 100, sat: 100, gray: 0, sepia: 0, blur: 0 };
    let drawing = false, startPt = null;
    const undoSnap = [];

    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const tBtns = new Map();
    for (const [id, l] of [['brush', zh ? '画笔' : 'Brush'], ['eraser', zh ? '橡皮' : 'Eraser'], ['rect', zh ? '矩形' : 'Rect'], ['circle', zh ? '圆形' : 'Circle'], ['text', zh ? '文字' : 'Text']]) {
      const b = el('button', 'tb-tab' + (id === tool ? ' on' : ''), l);
      b.onclick = () => { tool = id; tBtns.forEach((n, k) => n.classList.toggle('on', k === id)); };
      tBtns.set(id, b); bar.append(b);
    }
    const cInp = el('input'); cInp.type = 'color'; cInp.value = color; cInp.oninput = () => { color = cInp.value; };
    const sInp = el('input'); sInp.type = 'range'; sInp.min = '1'; sInp.max = '48'; sInp.value = String(size); sInp.style.width = '80px';
    sInp.oninput = () => { size = Number(sInp.value); };
    const openBtn = el('button', 'tb-btn sec sm', zh ? '打开图片' : 'Open');
    const fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.hidden = true;
    const rotBtn = el('button', 'tb-btn sec sm', '↻ 90°');
    const undoBtn = el('button', 'tb-btn sec sm', zh ? '撤销' : 'Undo');
    const expPng = el('button', 'tb-btn sm', 'PNG');
    const expWebp = el('button', 'tb-btn sec sm', 'WebP');
    bar.append(cInp, sInp, openBtn, fi, rotBtn, undoBtn, el('span', 'sp'), expPng, expWebp);

    const layout = el('div', 'cv-split');
    const stage = el('div', 'cv-stage');
    const view = document.createElement('canvas'); view.width = W; view.height = H; view.className = 'cv-canvas';
    const vg = view.getContext('2d');
    stage.append(view);

    const side = el('div', 'cv-side');
    const addLyBtn = el('button', 'tb-btn sec sm', zh ? '+ 图层' : '+ Layer');
    const lyList = el('div', 'tb-col');
    const fltBox = el('div', 'tb-col');
    const mkSlider = (label, key, min, max) => {
      const r = el('div', 'tb-col');
      const l = el('div', 'tb-lbl', `${label}: ${filters[key]}`);
      const inp = el('input'); inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.value = String(filters[key]);
      inp.oninput = () => { filters[key] = Number(inp.value); l.textContent = `${label}: ${filters[key]}`; render(); };
      r.append(l, inp); return r;
    };
    fltBox.append(
      el('div', 'tb-lbl', zh ? '实时滤镜' : 'Filters'),
      mkSlider(zh ? '亮度' : 'Brightness', 'bright', 20, 200),
      mkSlider(zh ? '对比度' : 'Contrast', 'contrast', 20, 200),
      mkSlider(zh ? '饱和度' : 'Saturation', 'sat', 0, 200),
      mkSlider(zh ? '灰度' : 'Grayscale', 'gray', 0, 100),
      mkSlider(zh ? '复古' : 'Sepia', 'sepia', 0, 100),
      mkSlider(zh ? '模糊' : 'Blur', 'blur', 0, 12),
    );
    side.append(addLyBtn, lyList, fltBox);
    layout.append(stage, side);
    shell.append(bar, layout);
    root.replaceChildren(shell);

    function filterCss() {
      return `brightness(${filters.bright}%) contrast(${filters.contrast}%) saturate(${filters.sat}%) grayscale(${filters.gray}%) sepia(${filters.sepia}%) blur(${filters.blur}px)`;
    }
    function render() {
      vg.save();
      vg.clearRect(0, 0, W, H);
      vg.filter = filterCss();
      for (const ly of layers) {
        if (!ly.visible) continue;
        vg.globalAlpha = ly.opacity;
        vg.drawImage(ly.canvas, 0, 0);
      }
      vg.restore();
      lyList.replaceChildren(...layers.map((ly, i) => {
        const card = el('div', 'tb-card');
        card.style.padding = '6px 8px';
        if (i === activeIdx) card.style.borderColor = 'var(--accent)';
        const r = el('div', 'tb-row');
        const vis = el('input'); vis.type = 'checkbox'; vis.checked = ly.visible;
        vis.onchange = () => { ly.visible = vis.checked; render(); };
        const name = el('span', '', ly.name); name.style.cursor = 'pointer'; name.style.flex = '1'; name.style.fontSize = '12px';
        name.onclick = () => { activeIdx = i; render(); };
        r.append(vis, name);
        if (layers.length > 1) {
          const del = el('button', 'tb-btn danger sm', '×');
          del.onclick = () => { layers.splice(i, 1); activeIdx = Math.max(0, activeIdx - 1); render(); };
          r.append(del);
        }
        card.append(r);
        return card;
      }));
    }
    function pushUndo() {
      const ly = layers[activeIdx];
      undoSnap.push({ id: ly.id, data: ly.canvas.toDataURL() });
      if (undoSnap.length > 20) undoSnap.shift();
    }
    const pt = ev => {
      const r = view.getBoundingClientRect();
      return { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
    };

    view.onpointerdown = ev => {
      const p = pt(ev);
      const ly = layers[activeIdx];
      const g = ly.canvas.getContext('2d');
      if (tool === 'text') {
        const txt = window.prompt(zh ? '输入文字：' : 'Text:');
        if (!txt) return;
        pushUndo(); g.fillStyle = color; g.font = `${Math.max(16, size * 4)}px system-ui,sans-serif`; g.fillText(txt, p.x, p.y); render(); return;
      }
      pushUndo(); drawing = true; startPt = p;
      view.setPointerCapture?.(ev.pointerId);
      if (tool === 'brush' || tool === 'eraser') {
        g.save();
        g.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
        g.fillStyle = color; g.beginPath(); g.arc(p.x, p.y, size / 2, 0, Math.PI * 2); g.fill();
        g.restore(); render();
      }
    };
    view.onpointermove = ev => {
      if (!drawing || (tool !== 'brush' && tool !== 'eraser')) return;
      const p = pt(ev), g = layers[activeIdx].canvas.getContext('2d');
      g.save();
      g.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
      g.strokeStyle = color; g.lineWidth = size; g.lineCap = 'round';
      g.beginPath(); g.moveTo(startPt.x, startPt.y); g.lineTo(p.x, p.y); g.stroke();
      g.restore(); startPt = p; render();
    };
    view.onpointerup = ev => {
      if (!drawing) return;
      const p = pt(ev), g = layers[activeIdx].canvas.getContext('2d');
      if (tool === 'rect') {
        g.strokeStyle = color; g.lineWidth = Math.max(2, size / 2);
        g.strokeRect(startPt.x, startPt.y, p.x - startPt.x, p.y - startPt.y);
      } else if (tool === 'circle') {
        g.strokeStyle = color; g.lineWidth = Math.max(2, size / 2);
        g.beginPath(); g.ellipse((startPt.x + p.x) / 2, (startPt.y + p.y) / 2, Math.abs(p.x - startPt.x) / 2, Math.abs(p.y - startPt.y) / 2, 0, 0, Math.PI * 2); g.stroke();
      }
      drawing = false; startPt = null; render();
    };
    addLyBtn.onclick = () => { layers.push(makeLayer(`${zh ? '图层' : 'Layer'} ${layers.length}`)); activeIdx = layers.length - 1; render(); };
    openBtn.onclick = () => fi.click();
    fi.onchange = async () => {
      const f = fi.files?.[0]; if (!f) return;
      const bmp = await createImageBitmap(f);
      const ly = makeLayer(f.name.slice(0, 14));
      const g = ly.canvas.getContext('2d');
      const sc = Math.min(W / bmp.width, H / bmp.height);
      g.drawImage(bmp, (W - bmp.width * sc) / 2, (H - bmp.height * sc) / 2, bmp.width * sc, bmp.height * sc);
      layers.push(ly); activeIdx = layers.length - 1; render();
    };
    rotBtn.onclick = () => {
      const ly = layers[activeIdx]; pushUndo();
      const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
      tmp.getContext('2d').drawImage(ly.canvas, 0, 0);
      const g = ly.canvas.getContext('2d'); g.clearRect(0, 0, W, H);
      g.save(); g.translate(W / 2, H / 2); g.rotate(Math.PI / 2); g.drawImage(tmp, -H / 2, -W / 2, H, W); g.restore();
      render();
    };
    undoBtn.onclick = () => {
      const last = undoSnap.pop(); if (!last) return;
      const ly = layers.find(x => x.id === last.id); if (!ly) return;
      const img = new Image(); img.onload = () => { const g = ly.canvas.getContext('2d'); g.clearRect(0, 0, W, H); g.drawImage(img, 0, 0); render(); };
      img.src = last.data;
    };
    expPng.onclick = () => view.toBlob(b => b && downloadBlob(b, 'photo-studio.png'), 'image/png');
    expWebp.onclick = () => view.toBlob(b => b && downloadBlob(b, 'photo-studio.webp'), 'image/webp', 0.9);
    render();
  };

  // ---------- 2. Vector Studio (Interactive SVG Editor) ----------
  M.vectorstudio = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let shapes = [
      { id: uid('v'), type: 'rect', x: 180, y: 120, w: 220, h: 150, fill: '#3b82f6', stroke: '#93c5fd', sw: 3 },
      { id: uid('v'), type: 'circle', x: 460, y: 260, r: 90, fill: '#a855f7', stroke: '#e9d5ff', sw: 3 },
    ];
    let selId = shapes[0].id;
    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const addR = el('button', 'tb-btn sec sm', zh ? '+ 矩形' : '+ Rect');
    const addC = el('button', 'tb-btn sec sm', zh ? '+ 圆形' : '+ Circle');
    const addS = el('button', 'tb-btn sec sm', zh ? '+ 星形' : '+ Star');
    const addT = el('button', 'tb-btn sec sm', zh ? '+ 文字' : '+ Text');
    const expSvg = el('button', 'tb-btn sm', zh ? '导出 SVG' : 'Export SVG');
    const expPng = el('button', 'tb-btn sec sm', 'PNG');
    bar.append(addR, addC, addS, addT, el('span', 'sp'), expSvg, expPng);

    const layout = el('div', 'cv-split');
    const stage = el('div', 'cv-stage');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 960 600');
    svg.classList.add('cv-canvas');
    stage.append(svg);
    const insp = el('div', 'cv-side');
    layout.append(stage, insp);
    shell.append(bar, layout);
    root.replaceChildren(shell);

    function starPoints(cx, cy, r) {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r : r * 0.45;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        pts.push(`${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`);
      }
      return pts.join(' ');
    }
    function svgMarkup() {
      return shapes.map(s => {
        if (s.type === 'rect') return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="8" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${s.sw}"/>`;
        if (s.type === 'circle') return `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${s.sw}"/>`;
        if (s.type === 'star') return `<polygon points="${starPoints(s.x, s.y, s.r)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${s.sw}"/>`;
        return `<text x="${s.x}" y="${s.y}" fill="${s.fill}" font-size="${s.fs || 32}" font-family="system-ui,sans-serif">${String(s.text || '').replace(/</g, '&lt;')}</text>`;
      }).join('');
    }
    function render() {
      svg.replaceChildren();
      const ns = 'http://www.w3.org/2000/svg';
      const bg = document.createElementNS(ns, 'rect');
      bg.setAttribute('width', '960'); bg.setAttribute('height', '600'); bg.setAttribute('fill', '#0b0b12');
      svg.append(bg);
      for (const s of shapes) {
        let node;
        if (s.type === 'rect') {
          node = document.createElementNS(ns, 'rect');
          node.setAttribute('x', s.x); node.setAttribute('y', s.y); node.setAttribute('width', s.w); node.setAttribute('height', s.h); node.setAttribute('rx', '8');
        } else if (s.type === 'circle') {
          node = document.createElementNS(ns, 'circle');
          node.setAttribute('cx', s.x); node.setAttribute('cy', s.y); node.setAttribute('r', s.r);
        } else if (s.type === 'star') {
          node = document.createElementNS(ns, 'polygon');
          node.setAttribute('points', starPoints(s.x, s.y, s.r));
        } else {
          node = document.createElementNS(ns, 'text');
          node.setAttribute('x', s.x); node.setAttribute('y', s.y); node.setAttribute('font-size', s.fs || 32);
          node.textContent = s.text || 'Vector';
        }
        node.setAttribute('fill', s.fill);
        if (s.type !== 'text') { node.setAttribute('stroke', s.id === selId ? '#fbbf24' : s.stroke); node.setAttribute('stroke-width', s.id === selId ? Math.max(4, s.sw) : s.sw); }
        node.style.cursor = 'move';
        node.onpointerdown = (ev) => {
          ev.stopPropagation(); selId = s.id;
          const r = svg.getBoundingClientRect(), sx = ev.clientX, sy = ev.clientY, ox = s.x, oy = s.y;
          node.setPointerCapture?.(ev.pointerId);
          const mv = e => { s.x = Math.round(ox + (e.clientX - sx) * (960 / r.width)); s.y = Math.round(oy + (e.clientY - sy) * (600 / r.height)); render(); };
          const up = () => { node.removeEventListener('pointermove', mv); node.removeEventListener('pointerup', up); };
          node.addEventListener('pointermove', mv); node.addEventListener('pointerup', up);
          render();
        };
        svg.append(node);
      }
      renderInsp();
    }
    function renderInsp() {
      const s = shapes.find(x => x.id === selId);
      if (!s) { insp.replaceChildren(el('div', 'tb-lbl', zh ? '请选择图形' : 'Select a shape')); return; }
      const col = el('div', 'tb-col');
      const fillI = el('input'); fillI.type = 'color'; fillI.value = s.fill; fillI.oninput = () => { s.fill = fillI.value; render(); };
      const strI = el('input'); strI.type = 'color'; strI.value = s.stroke || '#ffffff'; strI.oninput = () => { s.stroke = strI.value; render(); };
      col.append(el('div', 'tb-lbl', s.type.toUpperCase()), el('div', 'tb-lbl', zh ? '填充' : 'Fill'), fillI, el('div', 'tb-lbl', zh ? '描边' : 'Stroke'), strI);
      if (s.type === 'text') {
        const ti = el('input', 'tb-inp'); ti.value = s.text || ''; ti.oninput = () => { s.text = ti.value; render(); };
        col.append(el('div', 'tb-lbl', zh ? '文字' : 'Text'), ti);
      }
      const del = el('button', 'tb-btn danger sm', zh ? '删除' : 'Delete');
      del.onclick = () => { shapes = shapes.filter(x => x.id !== s.id); selId = shapes[0]?.id || null; render(); };
      col.append(del);
      insp.replaceChildren(col);
    }
    addR.onclick = () => { const s = { id: uid('v'), type: 'rect', x: 120 + shapes.length * 16, y: 120, w: 140, h: 100, fill: '#10b981', stroke: '#6ee7b7', sw: 2 }; shapes.push(s); selId = s.id; render(); };
    addC.onclick = () => { const s = { id: uid('v'), type: 'circle', x: 320, y: 300, r: 64, fill: '#f59e0b', stroke: '#fde68a', sw: 2 }; shapes.push(s); selId = s.id; render(); };
    addS.onclick = () => { const s = { id: uid('v'), type: 'star', x: 640, y: 200, r: 72, fill: '#ec4899', stroke: '#fbcfe8', sw: 2 }; shapes.push(s); selId = s.id; render(); };
    addT.onclick = () => { const s = { id: uid('v'), type: 'text', x: 180, y: 420, text: 'WebIDE Vector', fill: '#f8fafc', fs: 36 }; shapes.push(s); selId = s.id; render(); };
    expSvg.onclick = () => downloadBlob(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600">${svgMarkup()}</svg>`], { type: 'image/svg+xml' }), 'vector.svg');
    expPng.onclick = () => {
      const img = new Image();
      const blob = new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600"><rect width="960" height="600" fill="#0b0b12"/>${svgMarkup()}</svg>`], { type: 'image/svg+xml' });
      const u = URL.createObjectURL(blob);
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = 960; c.height = 600;
        c.getContext('2d').drawImage(img, 0, 0);
        URL.revokeObjectURL(u);
        c.toBlob(b => b && downloadBlob(b, 'vector.png'), 'image/png');
      };
      img.src = u;
    };
    render();
  };

  // ---------- 3. Audio Studio (Web Audio Waveform Editor + Test Tone + WAV Export) ----------
  M.audiostudio = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let ac = null, buf = null, srcNode = null, status = '';
    const ensureAc = () => (ac = ac || new (window.AudioContext || window.webkitAudioContext)());

    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const genBtn = el('button', 'tb-btn sm', zh ? '生成测试音 (440Hz)' : 'Generate Chord');
    const openBtn = el('button', 'tb-btn sec sm', zh ? '打开音频' : 'Open Audio');
    const fi = el('input'); fi.type = 'file'; fi.accept = 'audio/*'; fi.hidden = true;
    const playBtn = el('button', 'tb-btn sec sm', zh ? '▶ 播放' : '▶ Play');
    const stopBtn = el('button', 'tb-btn sec sm', zh ? '⏹ 停止' : '⏹ Stop');
    const fadeBtn = el('button', 'tb-btn sec sm', zh ? '淡入淡出' : 'Fade In/Out');
    const normBtn = el('button', 'tb-btn sec sm', zh ? '归一化' : 'Normalize');
    const revBtn = el('button', 'tb-btn sec sm', zh ? '倒放' : 'Reverse');
    const wavBtn = el('button', 'tb-btn sm', zh ? '导出 WAV' : 'Export WAV');
    bar.append(genBtn, openBtn, fi, playBtn, stopBtn, fadeBtn, normBtn, revBtn, el('span', 'sp'), wavBtn);

    const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 240; canvas.className = 'cv-canvas';
    const info = el('div', 'tb-lbl', zh ? '点击「生成测试音」或导入本地音频文件开始编辑' : 'Click "Generate Chord" or open a local audio file');
    shell.append(bar, el('div', 'cv-stage', '').appendChild(canvas).parentNode, info);
    root.replaceChildren(shell);

    const draw = () => {
      const g = canvas.getContext('2d');
      g.fillStyle = '#09090f'; g.fillRect(0, 0, canvas.width, canvas.height);
      g.strokeStyle = '#ffffff20'; g.beginPath(); g.moveTo(0, 120); g.lineTo(960, 120); g.stroke();
      if (!buf) return;
      const d = buf.getChannelData(0), step = Math.max(1, Math.floor(d.length / 960));
      g.strokeStyle = '#10b981'; g.lineWidth = 1.5; g.beginPath();
      for (let x = 0; x < 960; x++) {
        let min = 1, max = -1;
        for (let i = 0; i < step; i++) {
          const v = d[x * step + i] || 0;
          if (v < min) min = v; if (v > max) max = v;
        }
        g.moveTo(x, 120 + min * 105); g.lineTo(x, 120 + max * 105);
      }
      g.stroke();
      info.textContent = `${buf.sampleRate} Hz · ${buf.numberOfChannels} ch · ${buf.duration.toFixed(2)}s${status ? ' · ' + status : ''}`;
    };
    genBtn.onclick = () => {
      const a = ensureAc(), sr = a.sampleRate, len = sr * 2;
      buf = a.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      const freqs = [261.63, 329.63, 392.0, 440.0];
      for (let i = 0; i < len; i++) {
        const t = i / sr, env = Math.min(1, t * 8) * Math.min(1, (2 - t) * 4);
        d[i] = freqs.reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) * 0.2 * env;
      }
      status = zh ? '已生成测试和弦' : 'Generated chord'; draw();
    };
    openBtn.onclick = () => fi.click();
    fi.onchange = async () => {
      const f = fi.files?.[0]; if (!f) return;
      buf = await ensureAc().decodeAudioData(await f.arrayBuffer());
      status = f.name; draw();
    };
    playBtn.onclick = () => {
      if (!buf) return;
      if (srcNode) try { srcNode.stop(); } catch {}
      const a = ensureAc();
      srcNode = a.createBufferSource(); srcNode.buffer = buf; srcNode.connect(a.destination); srcNode.start();
    };
    stopBtn.onclick = () => { if (srcNode) try { srcNode.stop(); } catch {} };
    fadeBtn.onclick = () => {
      if (!buf) return;
      const n = Math.min(buf.length / 2, Math.floor(buf.sampleRate * 0.4));
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < n; i++) { d[i] *= i / n; d[buf.length - 1 - i] *= i / n; }
      }
      status = zh ? '已应用淡入淡出' : 'Fade applied'; draw();
    };
    normBtn.onclick = () => {
      if (!buf) return;
      let peak = 0;
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i])); }
      if (peak > 0) for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= 0.92 / peak; }
      status = zh ? '已归一化' : 'Normalized'; draw();
    };
    revBtn.onclick = () => {
      if (!buf) return;
      for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).reverse();
      status = zh ? '已倒放' : 'Reversed'; draw();
    };
    wavBtn.onclick = () => { if (buf) downloadBlob(encodeWav(buf), 'audio-edit.wav'); };
    ctx.onUnmount(() => { if (srcNode) try { srcNode.stop(); } catch {} });
    draw();
  };

  // ---------- 4. Music Studio (16-Step Synthesized Sequencer + Offline WAV Export) ----------
  M.musicstudio = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    const TRACKS = ['Kick', 'Snare', 'Hat', 'Clap', 'Bass', 'Lead'];
    const PRESETS = {
      House: [
        [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],
        [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0],
        [0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],
        [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0],
        [1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0],
        [0,0,1,0,0,1,0,0,0,0,1,0,0,1,0,0],
      ],
      Trap: [
        [1,0,0,0,0,0,1,0,0,0,1,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
        [1,1,1,1,1,1,0,1,1,1,1,1,1,1,1,0],
        [0,0,0,0,0,0,0,0,1,0,0,0,0,0,1,0],
        [1,0,0,0,0,0,1,0,0,0,1,0,0,1,0,0],
        [0,0,0,1,0,0,0,0,0,0,0,1,0,0,0,0],
      ],
    };
    let grid = PRESETS.House.map(r => r.slice());
    let bpm = 122, playing = false, step = 0, timer = null, ac = null;

    function hit(audioCtx, dest, t, track) {
      const g = audioCtx.createGain();
      g.connect(dest);
      if (track === 0) {
        const o = audioCtx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        o.connect(g); o.start(t); o.stop(t + 0.19);
      } else if (track === 1 || track === 3) {
        const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.12, audioCtx.sampleRate);
        const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const n = audioCtx.createBufferSource(); n.buffer = buf;
        g.gain.setValueAtTime(track === 1 ? 0.35 : 0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        n.connect(g); n.start(t);
      } else if (track === 2) {
        const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.04, audioCtx.sampleRate);
        const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
        const n = audioCtx.createBufferSource(); n.buffer = buf;
        g.gain.setValueAtTime(0.18, t); n.connect(g); n.start(t);
      } else if (track === 4) {
        const o = audioCtx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(82.4, t);
        g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        o.connect(g); o.start(t); o.stop(t + 0.22);
      } else {
        const o = audioCtx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(440, t);
        g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        o.connect(g); o.start(t); o.stop(t + 0.2);
      }
    }

    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const playBtn = el('button', 'tb-btn sm', zh ? '▶ 播放' : '▶ Play');
    const bpmInp = el('input'); bpmInp.type = 'range'; bpmInp.min = '70'; bpmInp.max = '170'; bpmInp.value = String(bpm); bpmInp.style.width = '100px';
    const bpmLbl = el('span', 'tb-badge tb-mono', `${bpm} BPM`);
    const pSel = el('select', 'tb-sel'); pSel.style.width = '100px';
    Object.keys(PRESETS).forEach(k => { const o = el('option', '', k); o.value = k; pSel.append(o); });
    const clrBtn = el('button', 'tb-btn danger sm', zh ? '清空' : 'Clear');
    const wavBtn = el('button', 'tb-btn sec sm', zh ? '导出 WAV' : 'Export WAV');
    bar.append(playBtn, bpmInp, bpmLbl, pSel, clrBtn, el('span', 'sp'), wavBtn);

    const seqBox = el('div', 'seq-grid');
    shell.append(bar, seqBox);
    root.replaceChildren(shell);

    function renderGrid() {
      const nodes = [];
      TRACKS.forEach((name, ti) => {
        nodes.push(el('div', 'seq-lbl', name));
        for (let si = 0; si < 16; si++) {
          const b = el('button', 'seq-cell' + (grid[ti][si] ? ' on' : '') + (playing && si === step ? ' head' : ''));
          b.type = 'button';
          b.setAttribute('aria-label', `${name} ${si + 1}`);
          b.onclick = () => { grid[ti][si] = grid[ti][si] ? 0 : 1; renderGrid(); };
          nodes.push(b);
        }
      });
      seqBox.replaceChildren(...nodes);
    }
    function stop() { playing = false; clearInterval(timer); timer = null; playBtn.textContent = zh ? '▶ 播放' : '▶ Play'; renderGrid(); }
    playBtn.onclick = () => {
      if (playing) return stop();
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      playing = true; step = 0; playBtn.textContent = zh ? '⏹ 停止' : '⏹ Stop';
      const stepMs = () => (60000 / bpm) / 4;
      const tick = () => {
        for (let ti = 0; ti < TRACKS.length; ti++) if (grid[ti][step]) hit(ac, ac.destination, ac.currentTime, ti);
        renderGrid();
        step = (step + 1) % 16;
      };
      tick();
      timer = setInterval(tick, stepMs());
    };
    bpmInp.oninput = () => { bpm = Number(bpmInp.value); bpmLbl.textContent = `${bpm} BPM`; if (playing) { stop(); playBtn.click(); } };
    pSel.onchange = () => { grid = PRESETS[pSel.value].map(r => r.slice()); renderGrid(); };
    clrBtn.onclick = () => { grid = TRACKS.map(() => Array(16).fill(0)); renderGrid(); };
    wavBtn.onclick = async () => {
      const secPerStep = 60 / bpm / 4;
      const off = new OfflineAudioContext(1, Math.ceil(44100 * secPerStep * 16 + 44100 * 0.4), 44100);
      for (let si = 0; si < 16; si++) for (let ti = 0; ti < TRACKS.length; ti++) if (grid[ti][si]) hit(off, off.destination, si * secPerStep, ti);
      const rendered = await off.startRendering();
      downloadBlob(encodeWav(rendered), 'beat.wav');
    };
    ctx.onUnmount(stop);
    renderGrid();
  };

  // ---------- 5. CAD (2D Drafting + Grid Snap + DXF/SVG Export) ----------
  M.cad = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let ents = [
      { type: 'rect', x1: 120, y1: 120, x2: 460, y2: 320, color: '#38bdf8' },
      { type: 'circle', x1: 200, y1: 220, x2: 240, y2: 220, color: '#34d399' },
      { type: 'circle', x1: 380, y1: 220, x2: 420, y2: 220, color: '#34d399' },
      { type: 'line', x1: 120, y1: 360, x2: 460, y2: 360, color: '#fbbf24' },
    ];
    let tool = 'line', snap = true, draft = null;
    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const tBtns = new Map();
    for (const [id, l] of [['line', zh ? '直线' : 'Line'], ['rect', zh ? '矩形' : 'Rect'], ['circle', zh ? '圆' : 'Circle'], ['dim', zh ? '标注' : 'Dimension']]) {
      const b = el('button', 'tb-tab' + (id === tool ? ' on' : ''), l);
      b.onclick = () => { tool = id; tBtns.forEach((n, k) => n.classList.toggle('on', k === id)); };
      tBtns.set(id, b); bar.append(b);
    }
    const snapBtn = el('button', 'tb-tab on', zh ? '网格吸附' : 'Snap');
    snapBtn.onclick = () => { snap = !snap; snapBtn.classList.toggle('on', snap); };
    const coord = el('span', 'tb-badge tb-mono', 'X:0 Y:0');
    const undoBtn = el('button', 'tb-btn sec sm', zh ? '撤销' : 'Undo');
    const dxfBtn = el('button', 'tb-btn sm', zh ? '导出 DXF' : 'Export DXF');
    const svgBtn = el('button', 'tb-btn sec sm', 'SVG');
    bar.append(snapBtn, coord, el('span', 'sp'), undoBtn, dxfBtn, svgBtn);

    const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 560; canvas.className = 'cv-canvas';
    const stage = el('div', 'cv-stage'); stage.append(canvas);
    shell.append(bar, stage);
    root.replaceChildren(shell);

    const g = canvas.getContext('2d');
    const pt = ev => {
      const r = canvas.getBoundingClientRect();
      let x = (ev.clientX - r.left) * (960 / r.width), y = (ev.clientY - r.top) * (560 / r.height);
      if (snap) { x = Math.round(x / 20) * 20; y = Math.round(y / 20) * 20; }
      return { x, y };
    };
    function drawEnt(e) {
      g.strokeStyle = e.color || '#38bdf8'; g.lineWidth = 2;
      if (e.type === 'line' || e.type === 'dim') {
        g.beginPath(); g.moveTo(e.x1, e.y1); g.lineTo(e.x2, e.y2); g.stroke();
        if (e.type === 'dim') {
          const d = Math.hypot(e.x2 - e.x1, e.y2 - e.y1).toFixed(1);
          g.fillStyle = '#fde047'; g.font = '12px monospace';
          g.fillText(`${d} mm`, (e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2 - 6);
        }
      } else if (e.type === 'rect') g.strokeRect(e.x1, e.y1, e.x2 - e.x1, e.y2 - e.y1);
      else if (e.type === 'circle') {
        g.beginPath(); g.arc(e.x1, e.y1, Math.hypot(e.x2 - e.x1, e.y2 - e.y1), 0, Math.PI * 2); g.stroke();
      }
    }
    function render() {
      g.fillStyle = '#070a10'; g.fillRect(0, 0, 960, 560);
      g.strokeStyle = '#ffffff0d'; g.lineWidth = 1;
      for (let x = 0; x <= 960; x += 20) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 560); g.stroke(); }
      for (let y = 0; y <= 560; y += 20) { g.beginPath(); g.moveTo(0, y); g.lineTo(960, y); g.stroke(); }
      ents.forEach(drawEnt);
      if (draft) drawEnt(draft);
    }
    canvas.onpointerdown = ev => {
      const p = pt(ev);
      draft = { type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: tool === 'dim' ? '#fbbf24' : '#38bdf8' };
    };
    canvas.onpointermove = ev => {
      const p = pt(ev); coord.textContent = `X:${p.x} Y:${p.y}`;
      if (draft) { draft.x2 = p.x; draft.y2 = p.y; render(); }
    };
    canvas.onpointerup = () => { if (draft) { ents.push(draft); draft = null; render(); } };
    undoBtn.onclick = () => { ents.pop(); render(); };
    dxfBtn.onclick = () => {
      const lines = ['0', 'SECTION', '2', 'ENTITIES'];
      for (const e of ents) {
        if (e.type === 'line' || e.type === 'dim') lines.push('0', 'LINE', '8', '0', '10', e.x1, '20', 560 - e.y1, '11', e.x2, '21', 560 - e.y2);
        else if (e.type === 'circle') lines.push('0', 'CIRCLE', '8', '0', '10', e.x1, '20', 560 - e.y1, '40', Math.hypot(e.x2 - e.x1, e.y2 - e.y1).toFixed(2));
        else if (e.type === 'rect') {
          const pts = [[e.x1, e.y1], [e.x2, e.y1], [e.x2, e.y2], [e.x1, e.y2]];
          for (let i = 0; i < 4; i++) {
            const a = pts[i], b = pts[(i + 1) % 4];
            lines.push('0', 'LINE', '8', '0', '10', a[0], '20', 560 - a[1], '11', b[0], '21', 560 - b[1]);
          }
        }
      }
      lines.push('0', 'ENDSEC', '0', 'EOF');
      downloadBlob(new Blob([lines.join('\n')], { type: 'application/dxf' }), 'drawing.dxf');
    };
    svgBtn.onclick = () => {
      const body = ents.map(e => e.type === 'rect' ? `<rect x="${Math.min(e.x1, e.x2)}" y="${Math.min(e.y1, e.y2)}" width="${Math.abs(e.x2 - e.x1)}" height="${Math.abs(e.y2 - e.y1)}" fill="none" stroke="${e.color}" stroke-width="2"/>`
        : e.type === 'circle' ? `<circle cx="${e.x1}" cy="${e.y1}" r="${Math.hypot(e.x2 - e.x1, e.y2 - e.y1)}" fill="none" stroke="${e.color}" stroke-width="2"/>`
        : `<line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" stroke="${e.color}" stroke-width="2"/>`).join('\n');
      downloadBlob(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 560" style="background:#070a10">${body}</svg>`], { type: 'image/svg+xml' }), 'drawing.svg');
    };
    render();
  };

  // ---------- 6. Circuits (Schematic Builder + Live DC Ohm Analyzer) ----------
  M.circuits = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    let voltage = 5, r1 = 220, r2 = 330, swClosed = true, ledVf = 2.0, topology = 'series';
    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const topoSel = el('select', 'tb-sel'); topoSel.style.width = '140px';
    [['series', zh ? '串联 LED 电路' : 'Series LED'], ['parallel', zh ? '并联负载' : 'Parallel Load']].forEach(([v, l]) => {
      const o = el('option', '', l); o.value = v; topoSel.append(o);
    });
    const swBtn = el('button', 'tb-btn sm', '');
    const vInp = el('input', 'tb-inp'); vInp.type = 'number'; vInp.value = String(voltage); vInp.style.width = '76px';
    const r1Inp = el('input', 'tb-inp'); r1Inp.type = 'number'; r1Inp.value = String(r1); r1Inp.style.width = '84px';
    const r2Inp = el('input', 'tb-inp'); r2Inp.type = 'number'; r2Inp.value = String(r2); r2Inp.style.width = '84px';
    const svgBtn = el('button', 'tb-btn sec sm', 'SVG');
    bar.append(topoSel, el('span', 'tb-lbl', 'V:'), vInp, el('span', 'tb-lbl', 'R1(Ω):'), r1Inp, el('span', 'tb-lbl', 'R2(Ω):'), r2Inp, swBtn, el('span', 'sp'), svgBtn);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 800 320');
    svg.classList.add('cv-canvas');
    const kpi = el('div', 'tb-grid4');
    shell.append(bar, el('div', 'cv-stage', '').appendChild(svg).parentNode, kpi);
    root.replaceChildren(shell);

    function render() {
      swBtn.textContent = swClosed ? (zh ? '开关：闭合' : 'Switch: ON') : (zh ? '开关：断开' : 'Switch: OFF');
      const vEff = Math.max(0, voltage);
      let rEq = 0, currMa = 0, powerMw = 0, ledOn = false;
      if (topology === 'series') {
        rEq = Math.max(1, r1 + r2);
        const drop = Math.max(0, vEff - ledVf);
        currMa = swClosed ? (drop / rEq) * 1000 : 0;
        powerMw = swClosed ? drop * (currMa / 1000) * 1000 : 0;
        ledOn = swClosed && currMa > 1;
      } else {
        rEq = 1 / (1 / Math.max(1, r1) + 1 / Math.max(1, r2));
        currMa = swClosed ? (vEff / rEq) * 1000 : 0;
        powerMw = swClosed ? vEff * (currMa / 1000) * 1000 : 0;
        ledOn = swClosed && vEff >= ledVf;
      }
      const mkK = (k, v) => { const d = el('div', 'tb-kpi'); d.append(el('span', 'tb-kpi-v', v), el('span', 'tb-kpi-k', k)); return d; };
      kpi.replaceChildren(
        mkK(zh ? '等效电阻 Req' : 'Req', `${rEq.toFixed(1)} Ω`),
        mkK(zh ? '总电流 I' : 'Current I', `${currMa.toFixed(2)} mA`),
        mkK(zh ? '总功耗 P' : 'Power P', `${powerMw.toFixed(1)} mW`),
        mkK('LED', ledOn ? (zh ? '点亮' : 'ON') : (zh ? '熄灭' : 'OFF')),
      );
      const wire = swClosed ? '#34d399' : '#64748b';
      const glow = ledOn ? '#fde047' : '#334155';
      const markup = `<rect width="800" height="320" fill="#070a10"/>
        <path d="M120 240 V80 H300 M360 80 H680 V240 H120" fill="none" stroke="${wire}" stroke-width="3"/>
        <circle cx="120" cy="160" r="28" fill="#0f172a" stroke="#38bdf8" stroke-width="3"/>
        <text x="120" y="165" text-anchor="middle" fill="#f8fafc" font-size="14" font-family="monospace">${vEff}V</text>
        <line x1="300" y1="80" x2="${swClosed ? 360 : 350}" y2="${swClosed ? 80 : 50}" stroke="#f59e0b" stroke-width="4"/>
        <circle cx="300" cy="80" r="5" fill="#f59e0b"/><circle cx="360" cy="80" r="5" fill="#f59e0b"/>
        <rect x="440" y="64" width="80" height="32" rx="4" fill="#1e293b" stroke="#93c5fd" stroke-width="2"/>
        <text x="480" y="85" text-anchor="middle" fill="#f8fafc" font-size="13" font-family="monospace">R1 ${r1}Ω</text>
        <rect x="440" y="224" width="80" height="32" rx="4" fill="#1e293b" stroke="#93c5fd" stroke-width="2"/>
        <text x="480" y="245" text-anchor="middle" fill="#f8fafc" font-size="13" font-family="monospace">R2 ${r2}Ω</text>
        <circle cx="680" cy="160" r="20" fill="${glow}" stroke="#e2e8f0" stroke-width="2"/>
        <text x="680" y="165" text-anchor="middle" fill="${ledOn ? '#111827' : '#cbd5e1'}" font-size="11" font-family="monospace">LED</text>
        <text x="400" y="295" text-anchor="middle" fill="#94a3b8" font-size="13" font-family="monospace">${topology.toUpperCase()} · I = ${currMa.toFixed(2)} mA · P = ${powerMw.toFixed(1)} mW</text>`;
      svg.innerHTML = markup;
    }
    topoSel.onchange = () => { topology = topoSel.value; render(); };
    swBtn.onclick = () => { swClosed = !swClosed; render(); };
    vInp.oninput = () => { voltage = Number(vInp.value) || 0; render(); };
    r1Inp.oninput = () => { r1 = Number(r1Inp.value) || 1; render(); };
    r2Inp.oninput = () => { r2 = Number(r2Inp.value) || 1; render(); };
    svgBtn.onclick = () => downloadBlob(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 320">${svg.innerHTML}</svg>`], { type: 'image/svg+xml' }), 'circuit.svg');
    render();
  };

  // ---------- 7. 3D Studio (Perspective Wireframe/Shaded Viewport + OBJ/STL Export) ----------
  M.studio3d = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob } = ctx;
    function cubeGeo(sz = 1.2) {
      const h = sz / 2;
      const v = [[-h,-h,-h],[h,-h,-h],[h,h,-h],[-h,h,-h],[-h,-h,h],[h,-h,h],[h,h,h],[-h,h,h]];
      const f = [[0,1,2,3],[4,5,6,7],[0,1,5,4],[2,3,7,6],[0,3,7,4],[1,2,6,5]];
      return { v, f };
    }
    function pyramidGeo(sz = 1.3) {
      const h = sz / 2;
      const v = [[-h,-h,-h],[h,-h,-h],[h,-h,h],[-h,-h,h],[0,h,0]];
      const f = [[0,1,2,3],[0,1,4],[1,2,4],[2,3,4],[3,0,4]];
      return { v, f };
    }
    let objects = [{ id: uid('o'), name: 'Cube 1', kind: 'cube', x: 0, y: 0, z: 0, scale: 1, color: '#38bdf8' }];
    let yaw = 0.7, pitch = 0.45, dist = 5.5, mode = 'shaded', drag = null;

    const shell = el('div', 'cv-shell');
    const bar = el('div', 'tb-row');
    const addCube = el('button', 'tb-btn sec sm', zh ? '+ 立方体' : '+ Cube');
    const addPyr = el('button', 'tb-btn sec sm', zh ? '+ 金字塔' : '+ Pyramid');
    const modeBtn = el('button', 'tb-btn sec sm', zh ? '着色/线框' : 'Shaded/Wire');
    const objBtn = el('button', 'tb-btn sm', zh ? '导出 OBJ' : 'Export OBJ');
    const clrBtn = el('button', 'tb-btn danger sm', zh ? '重置' : 'Reset');
    bar.append(addCube, addPyr, modeBtn, clrBtn, el('span', 'sp'), objBtn);

    const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540; canvas.className = 'cv-canvas';
    const stage = el('div', 'cv-stage'); stage.append(canvas);
    shell.append(bar, stage);
    root.replaceChildren(shell);
    const g = canvas.getContext('2d');

    const proj = ([x, y, z]) => {
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp + dist;
      const f = 460 / Math.max(0.5, z2);
      return [480 + x1 * f, 270 - y2 * f, z2];
    };

    function render() {
      g.fillStyle = '#07070c'; g.fillRect(0, 0, 960, 540);
      // Floor grid
      g.strokeStyle = '#ffffff14'; g.lineWidth = 1;
      for (let i = -3; i <= 3; i++) {
        const a = proj([i, -1, -3]), b = proj([i, -1, 3]);
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
        const c = proj([-3, -1, i]), d = proj([3, -1, i]);
        g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.stroke();
      }
      const faces = [];
      for (const o of objects) {
        const geo = o.kind === 'pyramid' ? pyramidGeo() : cubeGeo();
        const pv = geo.v.map(([x, y, z]) => proj([x * o.scale + o.x, y * o.scale + o.y, z * o.scale + o.z]));
        for (const f of geo.f) {
          const pts = f.map(idx => pv[idx]);
          const depth = pts.reduce((s, p) => s + p[2], 0) / pts.length;
          faces.push({ pts, depth, color: o.color });
        }
      }
      faces.sort((a, b) => b.depth - a.depth);
      for (const f of faces) {
        g.beginPath();
        g.moveTo(f.pts[0][0], f.pts[0][1]);
        for (let i = 1; i < f.pts.length; i++) g.lineTo(f.pts[i][0], f.pts[i][1]);
        g.closePath();
        if (mode === 'shaded') {
          g.fillStyle = f.color + 'bb'; g.fill();
        }
        g.strokeStyle = mode === 'shaded' ? '#ffffff88' : f.color;
        g.lineWidth = 1.5; g.stroke();
      }
    }
    canvas.onpointerdown = ev => { drag = { x: ev.clientX, y: ev.clientY, yaw, pitch }; canvas.setPointerCapture?.(ev.pointerId); };
    canvas.onpointermove = ev => {
      if (!drag) return;
      yaw = drag.yaw + (ev.clientX - drag.x) * 0.01;
      pitch = Math.max(-1.3, Math.min(1.3, drag.pitch + (ev.clientY - drag.y) * 0.01));
      render();
    };
    canvas.onpointerup = () => { drag = null; };
    canvas.onwheel = ev => { ev.preventDefault(); dist = Math.max(2.5, Math.min(12, dist + (ev.deltaY > 0 ? 0.4 : -0.4))); render(); };
    addCube.onclick = () => { objects.push({ id: uid('o'), name: `Cube ${objects.length + 1}`, kind: 'cube', x: (objects.length - 1) * 1.4, y: 0, z: 0, scale: 0.9, color: '#38bdf8' }); render(); };
    addPyr.onclick = () => { objects.push({ id: uid('o'), name: `Pyramid ${objects.length + 1}`, kind: 'pyramid', x: (objects.length - 1) * 1.4, y: 0, z: 0, scale: 1, color: '#a855f7' }); render(); };
    modeBtn.onclick = () => { mode = mode === 'shaded' ? 'wire' : 'shaded'; render(); };
    clrBtn.onclick = () => { objects = [{ id: uid('o'), name: 'Cube 1', kind: 'cube', x: 0, y: 0, z: 0, scale: 1, color: '#38bdf8' }]; yaw = 0.7; pitch = 0.45; dist = 5.5; render(); };
    objBtn.onclick = () => {
      const lines = ['# WebIDE 3D Studio OBJ Export'];
      let vOff = 1;
      for (const o of objects) {
        const geo = o.kind === 'pyramid' ? pyramidGeo() : cubeGeo();
        lines.push(`o ${o.name.replace(/\s+/g, '_')}`);
        for (const [x, y, z] of geo.v) lines.push(`v ${(x * o.scale + o.x).toFixed(3)} ${(y * o.scale + o.y).toFixed(3)} ${(z * o.scale + o.z).toFixed(3)}`);
        for (const f of geo.f) lines.push(`f ${f.map(i => i + vOff).join(' ')}`);
        vOff += geo.v.length;
      }
      downloadBlob(new Blob([lines.join('\n')], { type: 'text/plain' }), 'scene.obj');
    };
    render();
  };
})();
