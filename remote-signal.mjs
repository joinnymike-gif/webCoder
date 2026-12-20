// Ephemeral in-memory WebRTC signaling relay for WebIDE Remote Desktop.
// Relays SDP/ICE JSON only — ZERO media traffic, ZERO disk persistence, ZERO external dependencies.
import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 64 * 1024;
const ROOM_RE = /^[A-Z0-9]{4,16}$/;
const MAX_VIEWERS_PER_ROOM = 2;
const MAX_PIN_FAILS = 8;
const LOCK_MS = 60_000;

function sha256Buf(s) {
  return crypto.createHash('sha256').update(String(s || ''), 'utf8').digest();
}

function safeEqualPin(pinHash, rawPin) {
  const got = sha256Buf(rawPin);
  return pinHash.length === got.length && crypto.timingSafeEqual(pinHash, got);
}

function wsFrame(opcode, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const n = buf.length;
  const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
  head[0] = 0x80 | opcode;
  if (n < 126) head[1] = n;
  else if (n < 65536) { head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, buf]);
}

function acceptTextWs(req, socket, head, onText, onClose) {
  const key = req.headers['sec-websocket-key'];
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' || typeof key !== 'string') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return null;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);

  let buf = head?.length ? Buffer.from(head) : Buffer.alloc(0);
  let parts = [], partsLen = 0, partsOp = 0, closed = false, closeNotified = false;
  const fireClose = () => {
    if (closeNotified) return;
    closeNotified = true;
    const fn = onClose;
    onClose = null;
    fn?.();
  };
  const ws = {
    sendJson(obj) {
      if (closed || socket.destroyed) return;
      try { socket.write(wsFrame(0x01, JSON.stringify(obj))); } catch {}
    },
    close(code = 1000) {
      if (!closed) {
        closed = true;
        const body = Buffer.alloc(2);
        body.writeUInt16BE(code);
        try { socket.end(wsFrame(0x08, body)); } catch { socket.destroy(); }
      }
      fireClose();
    },
  };
  const cleanup = () => {
    if (!closed) {
      closed = true;
      try { socket.end(); } catch {}
    }
    fireClose();
  };
  socket.on('end', cleanup);
  socket.on('close', cleanup);
  socket.on('error', () => { socket.destroy(); cleanup(); });

  const parse = () => {
    while (!closed && buf.length >= 2) {
      const fin = (buf[0] & 0x80) !== 0;
      const op = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_FRAME_BYTES)) return ws.close(1009);
        len = Number(big);
        at = 10;
      }
      if (!masked) return ws.close(1002);
      if (len > MAX_FRAME_BYTES) return ws.close(1009);
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const payload = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      buf = buf.subarray(at + 4 + len);
      if (op === 0x08) { ws.close(1000); cleanup(); return; }
      if (op === 0x09) { if (!closed && !socket.destroyed) socket.write(wsFrame(0x0a, payload)); continue; }
      if (op === 0x0a) continue;
      if (op !== 0x00) { parts = []; partsLen = 0; partsOp = op; }
      parts.push(payload);
      partsLen += payload.length;
      if (partsLen > MAX_FRAME_BYTES) return ws.close(1009);
      if (!fin) continue;
      const msg = parts.length === 1 ? parts[0] : Buffer.concat(parts, partsLen);
      parts = [];
      partsLen = 0;
      if (partsOp === 0x01) onText(msg.toString('utf8'));
    }
  };
  socket.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d; parse(); });
  parse();
  return ws;
}

export function createRemoteSignaler({ maxRooms = 256, idleTtlMs = 600_000 } = {}) {
  const rooms = new Map(); // roomId -> { pinHash, hostWs, viewers: Map<peerId, ws>, meta, fails, lockedUntil, lastActive }

  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [id, room] of rooms) {
      if (now - room.lastActive > idleTtlMs) {
        room.hostWs?.close(1001);
        for (const v of room.viewers.values()) v.close(1001);
        rooms.delete(id);
      }
    }
  }, 60_000);
  sweepTimer.unref?.();

  function handleUpgrade(req, socket, head) {
    let role = null; // 'host' | 'viewer'
    let roomId = null;
    let peerId = null;
    let ws = null;

    const detach = () => {
      if (!roomId) return;
      const room = rooms.get(roomId);
      if (!room) return;
      if (role === 'host' && room.hostWs === ws) {
        for (const v of room.viewers.values()) {
          v.sendJson({ t: 'host-left', room: roomId });
        }
        rooms.delete(roomId);
      } else if (role === 'viewer' && peerId && room.viewers.get(peerId) === ws) {
        room.viewers.delete(peerId);
        room.lastActive = Date.now();
        room.hostWs?.sendJson({ t: 'peer-left', peerId });
      }
      roomId = null;
      peerId = null;
      role = null;
    };

    ws = acceptTextWs(req, socket, head, raw => {
      let msg;
      try { msg = JSON.parse(raw); } catch {
        return ws.sendJson({ t: 'error', message: 'Invalid JSON' });
      }
      if (!msg || typeof msg !== 'object') return;
      const t = String(msg.t || '');

      if (t === 'ping') {
        if (roomId && rooms.has(roomId)) rooms.get(roomId).lastActive = Date.now();
        return ws.sendJson({ t: 'pong', ts: msg.ts });
      }

      if (t === 'create') {
        const rid = String(msg.room || '').trim().toUpperCase();
        const pin = String(msg.pin || '').trim();
        if (!ROOM_RE.test(rid)) return ws.sendJson({ t: 'error', code: 'bad-room', message: 'Invalid room ID (4-16 alphanumeric)' });
        if (pin.length < 4 || pin.length > 32) return ws.sendJson({ t: 'error', code: 'bad-pin', message: 'PIN must be 4-32 characters' });
        if (rooms.has(rid)) return ws.sendJson({ t: 'error', code: 'room-exists', message: 'Room ID already active' });
        if (rooms.size >= maxRooms) return ws.sendJson({ t: 'error', code: 'capacity', message: 'Signaling server busy' });

        detach();
        const meta = (msg.meta && typeof msg.meta === 'object') ? {
          label: String(msg.meta.label || '').slice(0, 80),
          osInput: Boolean(msg.meta.osInput),
        } : { label: '', osInput: false };
        rooms.set(rid, {
          pinHash: sha256Buf(pin),
          hostWs: ws,
          viewers: new Map(),
          meta,
          fails: 0,
          lockedUntil: 0,
          lastActive: Date.now(),
        });
        role = 'host';
        roomId = rid;
        return ws.sendJson({ t: 'created', room: rid });
      }

      if (t === 'join') {
        const rid = String(msg.room || '').trim().toUpperCase();
        const pin = String(msg.pin || '').trim();
        const room = rooms.get(rid);
        if (!room) return ws.sendJson({ t: 'error', code: 'not-found', message: 'Room not found or host offline' });
        if (Date.now() < room.lockedUntil) {
          return ws.sendJson({ t: 'error', code: 'locked', message: 'Too many invalid PIN attempts. Try again in 60s.' });
        }
        if (!safeEqualPin(room.pinHash, pin)) {
          room.fails++;
          if (room.fails >= MAX_PIN_FAILS) {
            room.lockedUntil = Date.now() + LOCK_MS;
            room.fails = 0;
          }
          return ws.sendJson({ t: 'error', code: 'bad-pin', message: 'Invalid PIN' });
        }
        if (room.viewers.size >= MAX_VIEWERS_PER_ROOM) {
          return ws.sendJson({ t: 'error', code: 'room-full', message: 'Room viewer limit reached' });
        }
        detach();
        room.fails = 0;
        room.lastActive = Date.now();
        const pid = crypto.randomBytes(6).toString('hex');
        const name = String(msg.name || 'Viewer').slice(0, 48);
        room.viewers.set(pid, ws);
        role = 'viewer';
        roomId = rid;
        peerId = pid;
        ws.sendJson({ t: 'joined', room: rid, peerId: pid, meta: room.meta });
        room.hostWs?.sendJson({ t: 'peer-join', peerId: pid, name });
        return;
      }

      if (t === 'meta' && role === 'host' && roomId) {
        const room = rooms.get(roomId);
        if (!room) return;
        room.lastActive = Date.now();
        if (msg.meta && typeof msg.meta === 'object') {
          room.meta = {
            label: String(msg.meta.label || room.meta.label || '').slice(0, 80),
            osInput: Boolean(msg.meta.osInput),
          };
        }
        return;
      }

      if (t === 'offer' || t === 'answer' || t === 'ice' || t === 'bye') {
        if (!roomId) return ws.sendJson({ t: 'error', message: 'Not in a room' });
        const room = rooms.get(roomId);
        if (!room) return;
        room.lastActive = Date.now();
        if (role === 'host') {
          const target = room.viewers.get(String(msg.to || ''));
          if (!target) return;
          target.sendJson({ t, from: 'host', ...(msg.sdp && { sdp: msg.sdp }), ...(msg.candidate !== undefined && { candidate: msg.candidate }) });
        } else if (role === 'viewer' && peerId) {
          room.hostWs?.sendJson({ t, from: peerId, ...(msg.sdp && { sdp: msg.sdp }), ...(msg.candidate !== undefined && { candidate: msg.candidate }) });
        }
      }
    }, detach);

    return ws;
  }

  function close() {
    clearInterval(sweepTimer);
    for (const room of rooms.values()) {
      room.hostWs?.close(1001);
      for (const v of room.viewers.values()) v.close(1001);
    }
    rooms.clear();
  }

  return { handleUpgrade, close, getRoomCount: () => rooms.size };
}
