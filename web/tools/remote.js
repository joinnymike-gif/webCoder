/* WebIDE Developer Toolbox — Browser-Native P2P WebRTC Remote Desktop (Clean-Room Original) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const TK = window.WebIDEToolkit;
  const ICE_STORAGE_KEY = 'webide.toolbox.remote.ice.v1';
  const FILE_CHUNK_BYTES = 64 * 1024;
  const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  const QUALITY_PRESETS = [
    { id: 'smooth', zh: '流畅 60fps · 12 Mbps', en: 'Smooth 60fps · 12 Mbps', fps: 60, bitrate: 12_000_000, scale: 1, hint: 'motion' },
    { id: 'sharp', zh: '清晰文字 30fps · 8 Mbps', en: 'Crisp Text 30fps · 8 Mbps', fps: 30, bitrate: 8_000_000, scale: 1, hint: 'detail' },
    { id: 'eco', zh: '省流 720p · 3 Mbps', en: 'Eco 720p · 3 Mbps', fps: 30, bitrate: 3_000_000, scale: 1.5, hint: 'motion' },
  ];

  function genRoomId(len = 6) {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, b => ROOM_CHARS[b % ROOM_CHARS.length]).join('');
  }

  function genPin() {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }

  function parseJoinHash() {
    const h = String(location.hash || '');
    const m = /^#join=([A-Za-z0-9]{4,16})(?:&pin=([^&]+))?/.exec(h);
    if (!m) return null;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch {}
    return { room: m[1].toUpperCase(), pin: decodeURIComponent(m[2] || '') };
  }

  function signalUrl() {
    return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/remote/signal`;
  }

  function buildIceServers(customRaw) {
    const s = String(customRaw || '').trim();
    if (!s) return [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
    if (s === 'none') return [];
    const list = [];
    for (const part of s.split(',')) {
      const u = part.trim();
      if (/^(stuns?|turns?):/i.test(u)) list.push({ urls: u });
    }
    return list;
  }

  function computeVideoContentRect(video) {
    const vr = video.getBoundingClientRect();
    const vw = video.videoWidth || 0;
    const vh = video.videoHeight || 0;
    if (!vw || !vh || !vr.width || !vr.height) return null;
    const style = getComputedStyle(video);
    const fit = style.objectFit;
    const videoRatio = vw / vh;
    const boxRatio = vr.width / vr.height;
    let w = vr.width, h = vr.height, x = vr.left, y = vr.top;
    if (fit === 'contain' || !fit || fit === 'scale-down') {
      if (videoRatio > boxRatio) {
        h = vr.width / videoRatio;
        y = vr.top + (vr.height - h) / 2;
      } else {
        w = vr.height * videoRatio;
        x = vr.left + (vr.width - w) / 2;
      }
    }
    return { x, y, w, h, vr };
  }

  function normCoords(video, clientX, clientY) {
    const rect = computeVideoContentRect(video);
    if (!rect) return null;
    const nx = (clientX - rect.x) / rect.w;
    const ny = (clientY - rect.y) / rect.h;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
    return { x: nx, y: ny };
  }

  function waitIceComplete(pc, timeoutMs = 4000) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', onCh); resolve(); };
      const onCh = () => { if (pc.iceGatheringState === 'complete') done(); };
      const t = setTimeout(done, timeoutMs);
      pc.addEventListener('icegatheringstatechange', onCh);
    });
  }

  async function ensureQRRenderer() {
    if (window.WebIDEToolkit?.renderQRCanvas) return window.WebIDEToolkit.renderQRCanvas;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/tools/dev.js';
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return window.WebIDEToolkit?.renderQRCanvas || null;
  }

  M.remote = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText, downloadBlob, formatBytes } = ctx;
    const joinInit = parseJoinHash();

    let mode = 'viewer'; // 'viewer' | 'host'
    let alive = true;
    let ws = null;
    let activeStream = null;
    let hostRoom = '', hostPin = '';
    let hostPeers = new Map(); // peerId -> { pc, dc }
    let viewerPc = null, viewerDc = null, viewerPeerId = null;
    let statsTimer = null, prevBytes = 0, prevStatsTs = 0;
    let osCaps = null;
    let osInputEnabled = false;
    let lastMoveSent = 0;
    let isDragging = false;
    let incomingFile = null; // { name, size, type, chunks, received }
    const heldMods = { ctrl: false, alt: false, shift: false, meta: false };

    const cleanupSession = () => {
      clearInterval(statsTimer); statsTimer = null;
      if (ws) { try { ws.close(); } catch {} ws = null; }
      for (const peer of hostPeers.values()) {
        try { peer.dc?.close(); } catch {}
        try { peer.pc?.close(); } catch {}
      }
      hostPeers.clear();
      if (viewerDc) { try { viewerDc.close(); } catch {} viewerDc = null; }
      if (viewerPc) { try { viewerPc.close(); } catch {} viewerPc = null; }
      viewerPeerId = null;
      if (activeStream) {
        for (const tr of activeStream.getTracks()) { try { tr.stop(); } catch {} }
        activeStream = null;
      }
      osInputEnabled = false;
      hostRoom = '';
      hostPin = '';
      incomingFile = null;
      prevBytes = 0;
      prevStatsTs = 0;
    };

    ctx.onUnmount(() => {
      alive = false;
      cleanupSession();
    });

    const wrap = el('div', 'rm-root');
    const badge = (cls, txt) => el('span', 'tb-badge ' + cls, txt);

    // Top mode switcher bar
    const topBar = el('div', 'tb-row');
    topBar.style.flex = 'none';
    const tabViewer = el('button', 'tb-tab on', zh ? '📺 远程控制端 (Viewer)' : '📺 Viewer');
    const tabHost = el('button', 'tb-tab', zh ? '🖥 被控共享端 (Host)' : '🖥 Host');
    tabViewer.type = tabHost.type = 'button';
    const statusBadge = badge('', zh ? '未连接' : 'Disconnected');
    const iceInp = el('input', 'tb-inp tb-mono');
    iceInp.style.width = '220px';
    iceInp.placeholder = zh ? 'STUN/TURN (留空用默认)' : 'STUN/TURN (optional)';
    try { iceInp.value = localStorage.getItem(ICE_STORAGE_KEY) || ''; } catch {}
    iceInp.oninput = () => {
      try {
        const v = iceInp.value.trim();
        if (v) localStorage.setItem(ICE_STORAGE_KEY, v);
        else localStorage.removeItem(ICE_STORAGE_KEY);
      } catch {}
    };
    topBar.append(tabViewer, tabHost, statusBadge, el('span', 'sp'), iceInp);

    const viewPane = el('div', 'rm-root');
    const hostPane = el('div', 'rm-root');
    hostPane.hidden = true;
    wrap.append(topBar, viewPane, hostPane);
    root.replaceChildren(wrap);

    function setStatus(cls, txt) {
      statusBadge.className = 'tb-badge ' + cls;
      statusBadge.textContent = txt;
    }

    function openSignal() {
      return new Promise((resolve, reject) => {
        if (ws && ws.readyState === WebSocket.OPEN) return resolve(ws);
        const s = new WebSocket(signalUrl());
        const t = setTimeout(() => { try { s.close(); } catch {} reject(new Error(zh ? '信令连接超时' : 'Signaling timeout')); }, 8000);
        s.onopen = () => { clearTimeout(t); ws = s; resolve(s); };
        s.onerror = () => { clearTimeout(t); reject(new Error(zh ? '信令服务连接失败' : 'Signaling connection failed')); };
        s.onclose = () => { if (ws === s) ws = null; };
      });
    }

    function sendSig(obj) {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
    }

    async function sendFileOverDc(dc, file, progressCb) {
      if (!dc || dc.readyState !== 'open') return;
      dc.send(JSON.stringify({ t: 'file-start', name: file.name, size: file.size, mime: file.type || 'application/octet-stream' }));
      let offset = 0;
      while (offset < file.size) {
        if (dc.readyState !== 'open') break;
        while (dc.bufferedAmount > 4 * 1024 * 1024) {
          await new Promise(r => setTimeout(r, 20));
          if (dc.readyState !== 'open') break;
        }
        const chunk = await file.slice(offset, offset + FILE_CHUNK_BYTES).arrayBuffer();
        dc.send(chunk);
        offset += chunk.byteLength;
        progressCb?.(offset, file.size);
      }
      if (dc.readyState === 'open') dc.send(JSON.stringify({ t: 'file-end' }));
    }

    function handleIncomingDcMessage(data, onJson, onFileDone, onProgress) {
      if (typeof data === 'string') {
        let msg;
        try { msg = JSON.parse(data); } catch { return; }
        if (msg.t === 'file-start') {
          incomingFile = { name: String(msg.name || 'file.bin'), size: Number(msg.size || 0), type: String(msg.mime || 'application/octet-stream'), chunks: [], received: 0 };
          onProgress?.(0, incomingFile.size, incomingFile.name);
        } else if (msg.t === 'file-end' && incomingFile) {
          const blob = new Blob(incomingFile.chunks, { type: incomingFile.type });
          onFileDone?.(blob, incomingFile.name);
          incomingFile = null;
        } else {
          onJson?.(msg);
        }
      } else if (incomingFile) {
        const buf = data instanceof ArrayBuffer ? data : data;
        incomingFile.chunks.push(buf);
        incomingFile.received += buf.byteLength || buf.size || 0;
        onProgress?.(incomingFile.received, incomingFile.size, incomingFile.name);
      }
    }

    // ==================== VIEWER MODE ====================
    const vConnectCard = el('div', 'tb-card');
    const vRow = el('div', 'tb-row');
    const vRoomInp = el('input', 'tb-inp tb-mono');
    vRoomInp.style.width = '140px';
    vRoomInp.placeholder = zh ? '房间号 (如 AB12CD)' : 'Room ID';
    const vPinInp = el('input', 'tb-inp tb-mono');
    vPinInp.style.width = '130px';
    vPinInp.placeholder = zh ? 'PIN 码' : 'PIN';
    if (joinInit) { vRoomInp.value = joinInit.room; vPinInp.value = joinInit.pin; }
    const vConnBtn = el('button', 'tb-btn sm', zh ? '连接远程桌面' : 'Connect');
    const vDiscBtn = el('button', 'tb-btn danger sm', zh ? '断开' : 'Disconnect');
    vDiscBtn.hidden = true;
    const vSdpTog = el('button', 'tb-btn sec sm', zh ? '手动 SDP 离线直连' : 'Manual SDP');
    vConnBtn.type = vDiscBtn.type = vSdpTog.type = 'button';
    vRow.append(vRoomInp, vPinInp, vConnBtn, vDiscBtn, vSdpTog);

    const vSdpBox = el('div', 'tb-col');
    vSdpBox.hidden = true;
    const vOfferTa = el('textarea', 'tb-ta'); vOfferTa.style.minHeight = '70px'; vOfferTa.placeholder = zh ? '粘贴 Host 生成的 Offer SDP…' : 'Paste Host Offer SDP…';
    const vGenAnsBtn = el('button', 'tb-btn sec sm', zh ? '生成 Answer SDP' : 'Create Answer SDP');
    const vAnsOut = el('textarea', 'tb-ta'); vAnsOut.style.minHeight = '70px'; vAnsOut.readOnly = true; vAnsOut.placeholder = zh ? '复制给 Host 的 Answer SDP' : 'Answer SDP for Host';
    vGenAnsBtn.type = 'button';
    vSdpBox.append(vOfferTa, vGenAnsBtn, vAnsOut);
    vConnectCard.append(vRow, vSdpBox);

    const vToolbar = el('div', 'tb-row');
    vToolbar.hidden = true;
    vToolbar.style.flex = 'none';
    const vScaleSel = el('select', 'tb-sel');
    vScaleSel.style.width = 'auto'; vScaleSel.style.height = '24px'; vScaleSel.style.fontSize = '11px';
    for (const [val, lbl] of [['fit', zh ? '自适应 Fit' : 'Fit'], ['actual', '1:1'], ['fill', zh ? '铺满 Fill' : 'Fill']]) {
      const o = el('option', '', lbl); o.value = val; vScaleSel.append(o);
    }
    const vZoom = el('input'); vZoom.type = 'range'; vZoom.min = '100'; vZoom.max = '250'; vZoom.value = '100'; vZoom.style.width = '90px';
    const vMuteBtn = el('button', 'tb-btn sec sm', '🔇');
    const vHudBtn = el('button', 'tb-btn sec sm', 'HUD');
    const vKbBtn = el('button', 'tb-btn sec sm', zh ? '⌨ 快捷键' : '⌨ Keys');
    const vClipSend = el('button', 'tb-btn sec sm', zh ? '↗ 发剪贴板' : '↗ Push Clip');
    const vClipPull = el('button', 'tb-btn sec sm', zh ? '↙ 拉剪贴板' : '↙ Pull Clip');
    const vFileBtn = el('button', 'tb-btn sec sm', zh ? '📤 传文件' : '📤 Send File');
    const vFileInp = el('input'); vFileInp.type = 'file'; vFileInp.hidden = true;
    const vFsBtn = el('button', 'tb-btn sec sm', '⛶');
    const vProg = el('span', 'tb-lbl', '');
    vMuteBtn.type = vHudBtn.type = vKbBtn.type = vClipSend.type = vClipPull.type = vFileBtn.type = vFsBtn.type = 'button';
    vToolbar.append(vScaleSel, vZoom, vMuteBtn, vHudBtn, vKbBtn, vClipSend, vClipPull, vFileBtn, vFileInp, vFsBtn, vProg);

    const vKbBar = el('div', 'rm-kbbar');
    vKbBar.hidden = true;
    const modBtns = {};
    for (const [m, lbl] of [['ctrl', 'Ctrl'], ['alt', 'Alt'], ['meta', '⌘/Win'], ['shift', 'Shift']]) {
      const b = el('button', 'tb-btn sec sm rm-mod', lbl);
      b.type = 'button';
      b.onclick = () => {
        heldMods[m] = !heldMods[m];
        b.classList.toggle('on', heldMods[m]);
      };
      modBtns[m] = b;
      vKbBar.append(b);
    }
    const sendKeyCombo = (code, mods = heldMods) => {
      if (!viewerDc || viewerDc.readyState !== 'open') return;
      viewerDc.send(JSON.stringify({ t: 'input', kind: 'key', code, action: 'down', mods: { ...mods } }));
      viewerDc.send(JSON.stringify({ t: 'input', kind: 'key', code, action: 'up', mods: { ...mods } }));
    };
    for (const [lbl, code, extra] of [
      ['Esc', 'Escape'], ['Tab', 'Tab'], ['Enter', 'Enter'], ['⌫', 'Backspace'],
      ['Copy', 'KeyC', { ctrl: true }], ['Paste', 'KeyV', { ctrl: true }], ['Alt+Tab', 'Tab', { alt: true }],
    ]) {
      const b = el('button', 'tb-btn sec sm', lbl);
      b.type = 'button';
      b.onclick = () => sendKeyCombo(code, extra || heldMods);
      vKbBar.append(b);
    }
    const vTextInp = el('input', 'tb-inp');
    vTextInp.style.width = '180px'; vTextInp.style.height = '24px';
    vTextInp.placeholder = zh ? '输入文字发送…' : 'Type text to send…';
    const vTextSend = el('button', 'tb-btn sm', zh ? '发送' : 'Send');
    vTextSend.type = 'button';
    vTextSend.onclick = () => {
      if (!vTextInp.value || !viewerDc || viewerDc.readyState !== 'open') return;
      viewerDc.send(JSON.stringify({ t: 'input', kind: 'text', text: vTextInp.value }));
      vTextInp.value = '';
    };
    vKbBar.append(vTextInp, vTextSend);

    const vStage = el('div', 'rm-stage');
    vStage.tabIndex = 0;
    const vVideo = document.createElement('video');
    vVideo.className = 'rm-video fit';
    vVideo.autoplay = true;
    vVideo.playsInline = true;
    vVideo.muted = true;
    const vHud = el('div', 'rm-hud', '');
    vHud.hidden = true;
    const vHint = el('div', 'tb-lbl', zh ? '输入房间号与 PIN 连接远端设备，或切换到「被控共享端」分享本机屏幕' : 'Enter Room ID & PIN to connect, or switch to Host mode to share this screen.');
    vHint.style.whiteSpace = 'normal';
    vStage.append(vHint, vVideo, vHud);
    vVideo.hidden = true;

    viewPane.append(vConnectCard, vToolbar, vKbBar, vStage);

    function startViewerStats(pc) {
      clearInterval(statsTimer);
      prevBytes = 0; prevStatsTs = 0;
      statsTimer = setInterval(async () => {
        if (!pc || pc.connectionState === 'closed') return;
        try {
          const stats = await pc.getStats();
          let fps = 0, w = 0, h = 0, rtt = 0, bytes = 0, lost = 0, recv = 0, codec = '';
          const codecs = new Map();
          stats.forEach(s => {
            if (s.type === 'codec' && s.mimeType) codecs.set(s.id, s.mimeType.split('/')[1] || s.mimeType);
            if (s.type === 'inbound-rtp' && s.kind === 'video') {
              fps = Math.round(s.framesPerSecond || 0);
              w = s.frameWidth || w;
              h = s.frameHeight || h;
              bytes = s.bytesReceived || 0;
              lost = s.packetsLost || 0;
              recv = s.packetsReceived || 0;
              codec = codecs.get(s.codecId) || codec;
            }
            if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.currentRoundTripTime != null) {
              rtt = Math.round(s.currentRoundTripTime * 1000);
            }
          });
          const now = performance.now();
          let mbps = 0;
          if (prevStatsTs > 0 && now > prevStatsTs) {
            mbps = ((bytes - prevBytes) * 8) / ((now - prevStatsTs) / 1000) / 1_000_000;
          }
          prevBytes = bytes; prevStatsTs = now;
          const lossPct = (recv + lost) > 0 ? ((lost / (recv + lost)) * 100).toFixed(1) : '0.0';
          vHud.textContent = `${codec || 'video'}  ${w}x${h} @ ${fps} fps\nRTT: ${rtt} ms  ·  ${mbps.toFixed(2)} Mbps\nLoss: ${lossPct}%`;
        } catch {}
      }, 1000);
    }

    function attachViewerDc(dc) {
      viewerDc = dc;
      dc.binaryType = 'arraybuffer';
      dc.onopen = () => {
        vToolbar.hidden = false;
        vDiscBtn.hidden = false;
        vConnBtn.hidden = true;
        setStatus('ok', zh ? '● P2P 已连接' : '● P2P Connected');
      };
      dc.onclose = () => {
        if (viewerDc === dc) viewerDc = null;
        setStatus('warn', zh ? '连接已断开' : 'Disconnected');
      };
      dc.onmessage = (e) => handleIncomingDcMessage(
        e.data,
        (msg) => {
          if (msg.t === 'clip-data') {
            const text = String(msg.text || '');
            navigator.clipboard?.writeText(text).catch(() => {});
            ctx.host?.toast?.(zh ? `已收到远端剪贴板 (${text.length} 字符)` : `Received remote clipboard (${text.length} chars)`);
          }
        },
        (blob, name) => {
          downloadBlob(blob, name);
          vProg.textContent = '';
          ctx.host?.toast?.(zh ? `已接收文件: ${name}` : `Received file: ${name}`);
        },
        (got, total, name) => {
          vProg.textContent = total ? `${name}: ${Math.round((got / total) * 100)}%` : '';
        }
      );
    }

    function createViewerPc() {
      if (viewerPc) { try { viewerPc.close(); } catch {} }
      const pc = new RTCPeerConnection({ iceServers: buildIceServers(iceInp.value) });
      viewerPc = pc;
      pc.ontrack = (e) => {
        if (e.streams?.[0]) vVideo.srcObject = e.streams[0];
        vHint.hidden = true;
        vVideo.hidden = false;
        vVideo.play().catch(() => {});
        startViewerStats(pc);
      };
      pc.ondatachannel = (e) => attachViewerDc(e.channel);
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
          if (viewerPc === pc) setStatus('warn', pc.connectionState);
        }
      };
      return pc;
    }

    async function viewerJoin() {
      const room = vRoomInp.value.trim().toUpperCase();
      const pin = vPinInp.value.trim();
      if (!room || !pin) {
        ctx.host?.toast?.(zh ? '请输入房间号与 PIN' : 'Enter Room ID and PIN', 'warn');
        return;
      }
      setStatus('', zh ? '正在连接信令…' : 'Connecting…');
      try {
        const s = await openSignal();
        s.onmessage = async (ev) => {
          let msg; try { msg = JSON.parse(ev.data); } catch { return; }
          if (msg.t === 'error') {
            setStatus('err', msg.message || 'Error');
            ctx.host?.toast?.(msg.message || 'Signaling error', 'warn');
          } else if (msg.t === 'joined') {
            viewerPeerId = msg.peerId;
            setStatus('', zh ? '等待 Host 画面…' : 'Waiting for Host…');
          } else if (msg.t === 'offer' && msg.sdp) {
            const pc = createViewerPc();
            pc.onicecandidate = (ce) => {
              if (ce.candidate) sendSig({ t: 'ice', candidate: ce.candidate });
            };
            await pc.setRemoteDescription(msg.sdp);
            const ans = await pc.createAnswer();
            await pc.setLocalDescription(ans);
            sendSig({ t: 'answer', sdp: pc.localDescription });
          } else if (msg.t === 'ice' && msg.candidate && viewerPc) {
            await viewerPc.addIceCandidate(msg.candidate).catch(() => {});
          } else if (msg.t === 'host-left') {
            ctx.host?.toast?.(zh ? 'Host 已结束共享' : 'Host ended sharing', 'warn');
            cleanupViewerUi();
          }
        };
        sendSig({ t: 'join', room, pin, name: 'WebIDE Viewer' });
      } catch (e) {
        setStatus('err', e.message);
      }
    }

    function cleanupViewerUi() {
      cleanupSession();
      vVideo.srcObject = null;
      vVideo.hidden = true;
      vHint.hidden = false;
      vToolbar.hidden = true;
      vKbBar.hidden = true;
      vDiscBtn.hidden = true;
      vConnBtn.hidden = false;
      vHud.hidden = true;
      vProg.textContent = '';
      setStatus('', zh ? '未连接' : 'Disconnected');
    }

    vConnBtn.onclick = viewerJoin;
    vDiscBtn.onclick = cleanupViewerUi;
    vSdpTog.onclick = () => { vSdpBox.hidden = !vSdpBox.hidden; };
    vGenAnsBtn.onclick = async () => {
      try {
        const offer = JSON.parse(vOfferTa.value.trim());
        const pc = createViewerPc();
        await pc.setRemoteDescription(offer);
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await waitIceComplete(pc);
        vAnsOut.value = JSON.stringify(pc.localDescription);
        vToolbar.hidden = false;
        vDiscBtn.hidden = false;
        vConnBtn.hidden = true;
      } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
    };

    vScaleSel.onchange = () => { vVideo.className = 'rm-video ' + vScaleSel.value; };
    vZoom.oninput = () => {
      const z = Number(vZoom.value) / 100;
      vVideo.style.transform = z === 1 ? '' : `scale(${z})`;
      vVideo.style.transformOrigin = 'top left';
    };
    vMuteBtn.onclick = () => {
      vVideo.muted = !vVideo.muted;
      vMuteBtn.textContent = vVideo.muted ? '🔇' : '🔊';
    };
    vHudBtn.onclick = () => { vHud.hidden = !vHud.hidden; };
    vKbBtn.onclick = () => { vKbBar.hidden = !vKbBar.hidden; };
    vFsBtn.onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else vStage.requestFullscreen?.().catch(() => {});
    };
    vClipSend.onclick = async () => {
      if (!viewerDc || viewerDc.readyState !== 'open') return;
      try {
        const text = await navigator.clipboard.readText();
        viewerDc.send(JSON.stringify({ t: 'clip-set', text }));
        ctx.host?.toast?.(zh ? '已推送剪贴板到远端' : 'Clipboard pushed to remote');
      } catch { ctx.host?.toast?.(zh ? '无法读取剪贴板权限' : 'Clipboard permission denied', 'warn'); }
    };
    vClipPull.onclick = () => {
      if (!viewerDc || viewerDc.readyState !== 'open') return;
      viewerDc.send(JSON.stringify({ t: 'clip-get' }));
    };
    vFileBtn.onclick = () => vFileInp.click();
    vFileInp.onchange = () => {
      const f = vFileInp.files?.[0];
      if (f && viewerDc) sendFileOverDc(viewerDc, f, (g, t) => { vProg.textContent = `${f.name}: ${Math.round((g / t) * 100)}%`; }).then(() => { vProg.textContent = ''; });
      vFileInp.value = '';
    };

    // Viewer pointer / wheel / keyboard / touch capture
    const sendInput = (ev) => {
      if (viewerDc && viewerDc.readyState === 'open') viewerDc.send(JSON.stringify({ t: 'input', ...ev }));
    };
    vVideo.addEventListener('pointermove', (e) => {
      const now = performance.now();
      if (now - lastMoveSent < 16) return;
      const pos = normCoords(vVideo, e.clientX, e.clientY);
      if (!pos) return;
      lastMoveSent = now;
      sendInput({ kind: 'move', x: pos.x, y: pos.y, dragging: isDragging, button: e.buttons === 2 ? 2 : 0 });
    });
    vVideo.addEventListener('pointerdown', (e) => {
      vStage.focus();
      const pos = normCoords(vVideo, e.clientX, e.clientY);
      if (!pos) return;
      isDragging = true;
      sendInput({ kind: 'down', x: pos.x, y: pos.y, button: e.button === 2 ? 2 : 0, clicks: e.detail || 1 });
    });
    vVideo.addEventListener('pointerup', (e) => {
      isDragging = false;
      const pos = normCoords(vVideo, e.clientX, e.clientY);
      if (!pos) return;
      sendInput({ kind: 'up', x: pos.x, y: pos.y, button: e.button === 2 ? 2 : 0 });
    });
    vVideo.addEventListener('contextmenu', (e) => { if (!vVideo.hidden) e.preventDefault(); });
    vVideo.addEventListener('wheel', (e) => {
      if (vVideo.hidden) return;
      e.preventDefault();
      sendInput({ kind: 'wheel', dx: e.deltaX, dy: e.deltaY });
    }, { passive: false });

    // Touch two-finger tap = right click, two-finger vertical drag = scroll
    let twoTouchY = null;
    vVideo.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        twoTouchY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      }
    }, { passive: true });
    vVideo.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && twoTouchY !== null) {
        const ny = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const dy = twoTouchY - ny;
        if (Math.abs(dy) > 4) { sendInput({ kind: 'wheel', dx: 0, dy: dy * 3 }); twoTouchY = ny; }
      }
    }, { passive: true });
    vVideo.addEventListener('touchend', () => { twoTouchY = null; }, { passive: true });

    vStage.addEventListener('keydown', (e) => {
      if (!viewerDc || viewerDc.readyState !== 'open' || e.target === vTextInp) return;
      e.preventDefault();
      sendInput({
        kind: 'key',
        code: e.code,
        action: 'down',
        mods: { ctrl: e.ctrlKey || heldMods.ctrl, alt: e.altKey || heldMods.alt, shift: e.shiftKey || heldMods.shift, meta: e.metaKey || heldMods.meta },
      });
    });
    vStage.addEventListener('keyup', (e) => {
      if (!viewerDc || viewerDc.readyState !== 'open' || e.target === vTextInp) return;
      e.preventDefault();
      sendInput({
        kind: 'key',
        code: e.code,
        action: 'up',
        mods: { ctrl: e.ctrlKey || heldMods.ctrl, alt: e.altKey || heldMods.alt, shift: e.shiftKey || heldMods.shift, meta: e.metaKey || heldMods.meta },
      });
    });
    vStage.addEventListener('dragover', (e) => { e.preventDefault(); });
    vStage.addEventListener('drop', (e) => {
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (f && viewerDc) sendFileOverDc(viewerDc, f, (g, t) => { vProg.textContent = `${f.name}: ${Math.round((g / t) * 100)}%`; }).then(() => { vProg.textContent = ''; });
    });

    // ==================== HOST MODE ====================
    const hCtrlCard = el('div', 'tb-card');
    const hRow = el('div', 'tb-row');
    const hStartBtn = el('button', 'tb-btn sm', zh ? '🖥 开始共享屏幕' : '🖥 Start Sharing');
    const hSwitchBtn = el('button', 'tb-btn sec sm', zh ? '⇄ 切换屏幕/窗口' : '⇄ Switch Screen');
    const hStopBtn = el('button', 'tb-btn danger sm', zh ? '⏹ 停止共享' : '⏹ Stop Sharing');
    hSwitchBtn.hidden = hStopBtn.hidden = true;
    const hQualSel = el('select', 'tb-sel');
    hQualSel.style.width = 'auto'; hQualSel.style.height = '24px'; hQualSel.style.fontSize = '11px';
    for (const q of QUALITY_PRESETS) {
      const o = el('option', '', zh ? q.zh : q.en); o.value = q.id; hQualSel.append(o);
    }
    const hOsChk = el('input'); hOsChk.type = 'checkbox';
    const hOsLbl = el('label', 'tb-row'); hOsLbl.style.fontSize = '12px';
    hOsLbl.append(hOsChk, el('span', '', zh ? '允许远端控制本机键鼠 (Companion)' : 'Allow OS Input (Companion)'));
    const hKillBtn = el('button', 'tb-btn danger sm', zh ? '🛑 停止远程控制' : '🛑 Kill Remote Control');
    hKillBtn.hidden = true;
    const hSdpTog = el('button', 'tb-btn sec sm', zh ? '手动 SDP 离线配对' : 'Manual SDP');
    hStartBtn.type = hSwitchBtn.type = hStopBtn.type = hKillBtn.type = hSdpTog.type = 'button';
    hRow.append(hStartBtn, hSwitchBtn, hStopBtn, hQualSel, hOsLbl, hKillBtn, hSdpTog);

    const hOsHint = el('div', 'tb-lbl', '');
    hOsHint.style.whiteSpace = 'normal';
    hOsHint.hidden = true;

    const hShareInfo = el('div', 'tb-grid2');
    hShareInfo.hidden = true;
    const hInfoLeft = el('div', 'tb-card');
    const hRoomBadge = el('div', 'tb-kpi-v', '');
    const hPinBadge = el('div', 'tb-kpi-v', '');
    const hCopyLink = el('button', 'tb-btn sec sm', zh ? '📋 复制一键直连链接' : '📋 Copy Join Link');
    hCopyLink.type = 'button';
    const hPeersLbl = el('div', 'tb-lbl', zh ? '已连接控制端: 0' : 'Connected Viewers: 0');
    hInfoLeft.append(el('div', 'tb-lbl', zh ? '房间号 (Room ID)' : 'Room ID'), hRoomBadge, el('div', 'tb-lbl', 'PIN'), hPinBadge, hCopyLink, hPeersLbl);

    const hInfoRight = el('div', 'tb-card');
    hInfoRight.style.alignItems = 'center';
    const hQrBox = el('div', 'rm-qr');
    const hQrCanvas = document.createElement('canvas');
    hQrBox.append(hQrCanvas);
    hInfoRight.append(hQrBox, el('div', 'tb-lbl', zh ? '手机/iPad 扫码直连' : 'Scan to join'));
    hShareInfo.append(hInfoLeft, hInfoRight);

    const hSdpBox = el('div', 'tb-col');
    hSdpBox.hidden = true;
    const hGenOffBtn = el('button', 'tb-btn sec sm', zh ? '生成 Offer SDP' : 'Create Offer SDP');
    const hOffOut = el('textarea', 'tb-ta'); hOffOut.style.minHeight = '70px'; hOffOut.readOnly = true;
    const hAnsInp = el('textarea', 'tb-ta'); hAnsInp.style.minHeight = '70px'; hAnsInp.placeholder = zh ? '粘贴 Viewer 返回的 Answer SDP…' : 'Paste Viewer Answer SDP…';
    const hApplyAnsBtn = el('button', 'tb-btn sm', zh ? '应用 Answer' : 'Apply Answer');
    hGenOffBtn.type = hApplyAnsBtn.type = 'button';
    hSdpBox.append(hGenOffBtn, hOffOut, hAnsInp, hApplyAnsBtn);

    hCtrlCard.append(hRow, hOsHint, hShareInfo, hSdpBox);

    // Host preview stage (shows laser pointer & click ripples even without Companion)
    const hStage = el('div', 'rm-stage');
    const hVideo = document.createElement('video');
    hVideo.className = 'rm-video fit';
    hVideo.autoplay = true;
    hVideo.playsInline = true;
    hVideo.muted = true;
    const hLaser = el('div', 'rm-laser');
    hLaser.hidden = true;
    hStage.append(hVideo, hLaser);
    hostPane.append(hCtrlCard, hStage);

    function showRipple(nx, ny) {
      const rect = computeVideoContentRect(hVideo);
      if (!rect) return;
      const sr = hStage.getBoundingClientRect();
      const rip = el('div', 'rm-ripple');
      rip.style.left = (rect.x - sr.left + nx * rect.w) + 'px';
      rip.style.top = (rect.y - sr.top + ny * rect.h) + 'px';
      hStage.append(rip);
      setTimeout(() => rip.remove(), 500);
    }

    function showLaser(nx, ny) {
      const rect = computeVideoContentRect(hVideo);
      if (!rect) return;
      const sr = hStage.getBoundingClientRect();
      hLaser.hidden = false;
      hLaser.style.left = (rect.x - sr.left + nx * rect.w) + 'px';
      hLaser.style.top = (rect.y - sr.top + ny * rect.h) + 'px';
    }

    async function applyQualityToPeer(pc) {
      const preset = QUALITY_PRESETS.find(q => q.id === hQualSel.value) || QUALITY_PRESETS[0];
      const vTrack = activeStream?.getVideoTracks?.()[0];
      if (vTrack && 'contentHint' in vTrack) { try { vTrack.contentHint = preset.hint; } catch {} }
      const sender = pc.getSenders().find(s => s.track?.kind === 'video');
      if (!sender) return;
      try {
        const params = sender.getParameters();
        if (!params.encodings?.length) params.encodings = [{}];
        params.encodings[0].maxBitrate = preset.bitrate;
        params.encodings[0].maxFramerate = preset.fps;
        params.encodings[0].scaleResolutionDownBy = preset.scale;
        await sender.setParameters(params);
      } catch {}
    }

    function updatePeersCount() {
      hPeersLbl.textContent = zh ? `已连接控制端: ${hostPeers.size}` : `Connected Viewers: ${hostPeers.size}`;
    }

    function makeHostPeer(peerId, isManual = false) {
      const pc = new RTCPeerConnection({ iceServers: buildIceServers(iceInp.value) });
      for (const tr of activeStream.getTracks()) pc.addTrack(tr, activeStream);
      const dc = pc.createDataChannel('webide-remote', { ordered: true });
      dc.binaryType = 'arraybuffer';
      dc.onmessage = async (e) => handleIncomingDcMessage(
        e.data,
        async (msg) => {
          if (msg.t === 'input') {
            if (msg.kind === 'move') showLaser(msg.x, msg.y);
            if (msg.kind === 'down') showRipple(msg.x, msg.y);
            if (osInputEnabled && ctx.host?.getComp?.()?.sysTools) {
              ctx.host.compApi('/sys/remote/input', {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(msg),
              }).catch(() => {});
            }
          } else if (msg.t === 'clip-set') {
            const text = String(msg.text || '');
            if (ctx.host?.getComp?.()?.sysTools) {
              ctx.host.compApi('/sys/remote/clipboard', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => {});
            }
            navigator.clipboard?.writeText(text).catch(() => {});
          } else if (msg.t === 'clip-get') {
            let text = '';
            if (ctx.host?.getComp?.()?.sysTools) {
              try { const r = await ctx.host.compApi('/sys/remote/clipboard'); text = r?.text || ''; } catch {}
            } else {
              try { text = await navigator.clipboard.readText(); } catch {}
            }
            if (dc.readyState === 'open') dc.send(JSON.stringify({ t: 'clip-data', text }));
          }
        },
        (blob, name) => {
          downloadBlob(blob, name);
          ctx.host?.toast?.(zh ? `收到远端文件: ${name}` : `Received file: ${name}`);
        }
      );
      if (!isManual) {
        pc.onicecandidate = (ce) => { if (ce.candidate) sendSig({ t: 'ice', to: peerId, candidate: ce.candidate }); };
      }
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
          hostPeers.delete(peerId);
          updatePeersCount();
        }
      };
      hostPeers.set(peerId, { pc, dc });
      updatePeersCount();
      return { pc, dc };
    }

    async function checkCompanionCaps() {
      const comp = ctx.host?.getComp?.();
      if (!comp?.sysTools) {
        osCaps = null;
        hOsHint.hidden = false;
        hOsHint.textContent = zh
          ? '未连接本机 Companion (--enable-sys-tools)：仍可正常共享画面、激光指针标记、同步剪贴板与 P2P 传文件；如需允许远端真实控制本机鼠标键盘，请先连接本机 Companion。'
          : 'Companion (--enable-sys-tools) not connected: screen sharing, laser pointer, clipboard & P2P files work; connect local Companion to allow real OS mouse/keyboard input.';
        return false;
      }
      try {
        osCaps = await ctx.host.compApi('/sys/remote/caps');
        if (!osCaps.supported || !osCaps.trusted) {
          hOsHint.hidden = false;
          hOsHint.textContent = osCaps.hint || (zh ? '系统未授予辅助功能/键鼠控制权限' : 'OS accessibility/input permission required');
          return false;
        }
        hOsHint.hidden = true;
        return true;
      } catch (e) {
        hOsHint.hidden = false;
        hOsHint.textContent = e.message;
        return false;
      }
    }

    hOsChk.onchange = async () => {
      if (hOsChk.checked) {
        const ok = await checkCompanionCaps();
        if (!ok) { hOsChk.checked = false; osInputEnabled = false; hKillBtn.hidden = true; return; }
        osInputEnabled = true;
        hKillBtn.hidden = false;
        sendSig({ t: 'meta', meta: { label: 'WebIDE Host', osInput: true } });
      } else {
        osInputEnabled = false;
        hKillBtn.hidden = true;
        sendSig({ t: 'meta', meta: { label: 'WebIDE Host', osInput: false } });
      }
    };
    hKillBtn.onclick = () => {
      osInputEnabled = false;
      hOsChk.checked = false;
      hKillBtn.hidden = true;
      sendSig({ t: 'meta', meta: { label: 'WebIDE Host', osInput: false } });
      ctx.host?.toast?.(zh ? '已立即切断远端键鼠控制' : 'Remote OS control killed');
    };

    async function hostStart() {
      try {
        activeStream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 60 } },
          audio: true,
        });
      } catch (e) {
        ctx.host?.toast?.((zh ? '屏幕共享已取消: ' : 'Screen share cancelled: ') + e.message, 'warn');
        return;
      }
      hVideo.srcObject = activeStream;
      activeStream.getVideoTracks()[0]?.addEventListener('ended', hostStop);
      hStartBtn.hidden = true;
      hSwitchBtn.hidden = hStopBtn.hidden = false;
      await checkCompanionCaps();

      hostRoom = genRoomId(6);
      hostPin = genPin();
      hRoomBadge.textContent = hostRoom;
      hPinBadge.textContent = hostPin;
      hShareInfo.hidden = false;
      const joinUrl = `${ctx.tool && window.WebIDEToolbox?.getToolUrl?.(ctx.tool) || (location.origin + '/') }#join=${hostRoom}&pin=${hostPin}`;
      hCopyLink.onclick = () => copyText(joinUrl, zh ? '已复制一键直连链接' : 'Join link copied');
      ensureQRRenderer().then(fn => { if (fn && alive) fn(hQrCanvas, joinUrl, 160); }).catch(() => {});

      try {
        const s = await openSignal();
        s.onmessage = async (ev) => {
          let msg; try { msg = JSON.parse(ev.data); } catch { return; }
          if (msg.t === 'created') {
            setStatus('ok', zh ? `● 共享中 (${hostRoom})` : `● Hosting (${hostRoom})`);
          } else if (msg.t === 'peer-join') {
            const { pc } = makeHostPeer(msg.peerId, false);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await applyQualityToPeer(pc);
            sendSig({ t: 'offer', to: msg.peerId, sdp: pc.localDescription });
          } else if (msg.t === 'answer' && msg.from && hostPeers.has(msg.from)) {
            await hostPeers.get(msg.from).pc.setRemoteDescription(msg.sdp).catch(() => {});
          } else if (msg.t === 'ice' && msg.from && hostPeers.has(msg.from)) {
            await hostPeers.get(msg.from).pc.addIceCandidate(msg.candidate).catch(() => {});
          } else if (msg.t === 'peer-left') {
            const p = hostPeers.get(msg.peerId);
            if (p) { try { p.dc?.close(); p.pc?.close(); } catch {} hostPeers.delete(msg.peerId); updatePeersCount(); }
          }
        };
        sendSig({ t: 'create', room: hostRoom, pin: hostPin, meta: { label: 'WebIDE Host', osInput: osInputEnabled } });
      } catch (e) {
        setStatus('warn', (zh ? '离线 SDP 模式: ' : 'Offline SDP mode: ') + e.message);
      }
    }

    function hostStop() {
      cleanupSession();
      hVideo.srcObject = null;
      hLaser.hidden = true;
      hStartBtn.hidden = false;
      hSwitchBtn.hidden = hStopBtn.hidden = true;
      hShareInfo.hidden = true;
      hKillBtn.hidden = true;
      hOsChk.checked = false;
      updatePeersCount();
      setStatus('', zh ? '未共享' : 'Idle');
    }

    hStartBtn.onclick = hostStart;
    hStopBtn.onclick = hostStop;
    hSwitchBtn.onclick = async () => {
      if (!activeStream) return;
      try {
        const next = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60 } }, audio: false });
        const newTrack = next.getVideoTracks()[0];
        if (!newTrack) return;
        const oldTrack = activeStream.getVideoTracks()[0];
        if (oldTrack) { activeStream.removeTrack(oldTrack); oldTrack.stop(); }
        activeStream.addTrack(newTrack);
        newTrack.addEventListener('ended', hostStop);
        hVideo.srcObject = activeStream;
        for (const p of hostPeers.values()) {
          const sender = p.pc.getSenders().find(s => s.track?.kind === 'video');
          if (sender) await sender.replaceTrack(newTrack);
          await applyQualityToPeer(p.pc);
        }
      } catch {}
    };
    hQualSel.onchange = async () => {
      for (const p of hostPeers.values()) await applyQualityToPeer(p.pc);
    };
    hSdpTog.onclick = () => { hSdpBox.hidden = !hSdpBox.hidden; };
    hGenOffBtn.onclick = async () => {
      if (!activeStream) { await hostStart(); if (!activeStream) return; }
      const { pc } = makeHostPeer('manual', true);
      const off = await pc.createOffer();
      await pc.setLocalDescription(off);
      await applyQualityToPeer(pc);
      await waitIceComplete(pc);
      hOffOut.value = JSON.stringify(pc.localDescription);
    };
    hApplyAnsBtn.onclick = async () => {
      const p = hostPeers.get('manual');
      if (!p) return;
      try {
        await p.pc.setRemoteDescription(JSON.parse(hAnsInp.value.trim()));
        ctx.host?.toast?.(zh ? '已应用 Answer SDP' : 'Answer SDP applied');
      } catch (e) { ctx.host?.toast?.(e.message, 'warn'); }
    };

    // Mode tabs
    const switchMode = (m) => {
      mode = m;
      tabViewer.classList.toggle('on', mode === 'viewer');
      tabHost.classList.toggle('on', mode === 'host');
      viewPane.hidden = mode !== 'viewer';
      hostPane.hidden = mode !== 'host';
    };
    tabViewer.onclick = () => switchMode('viewer');
    tabHost.onclick = () => switchMode('host');

    if (joinInit && joinInit.pin) {
      setTimeout(() => { if (alive) viewerJoin(); }, 50);
    }
  };
})();
