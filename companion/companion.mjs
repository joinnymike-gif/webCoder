#!/usr/bin/env node
// WebIDE local companion — OPTIONAL, user-run execution layer (step 3).
//
// The WebIDE server (bridge.mjs) stays 100% stateless and never executes anything.
// This companion is a separate program the user runs on their OWN machine; it is
// the only component that can touch a real shell, real git and a real folder.
// It is never started by the IDE or the server: the user launches it explicitly,
// it binds to loopback only, serves exactly one root folder chosen at launch,
// and every request requires the pairing token printed at startup.
//
//   node companion/companion.mjs --root ~/my-project [--port 47399] [--agent-cmd "pi --acp"]
//
// Zero dependencies (Node >= 18, built-ins only). Terminal sessions use a real
// PTY when the optional `node-pty` package is importable, and fall back to
// plain pipes otherwise (no job control / no interactive full-screen apps in
// pipe mode, but shells, git and build tools work).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const ROOT = fs.realpathSync(path.resolve(opt('root', process.cwd())));
const EXPLICIT_PORT = args.includes('--port');
const PORT = Number(opt('port', '47399'));
// A token from the environment is never printed: CI logs of public repositories are public.
const ENV_TOKEN = String(process.env.WEBIDE_COMPANION_TOKEN || '').trim();
const TOKEN = opt('token', ENV_TOKEN || crypto.randomBytes(24).toString('hex'));
const TOKEN_HIDDEN = !!ENV_TOKEN && TOKEN === ENV_TOKEN;
const SHELL = opt('shell', process.platform === 'win32' ? 'cmd.exe' : (process.env.SHELL || '/bin/sh'));
const AGENT_CMD = opt('agent-cmd', '');
const EXTRA_ORIGINS = (opt('origins', '') || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
const ENABLE_SYS_TOOLS = args.includes('--enable-sys-tools') && !args.includes('--ios-only');
const IOS_ONLY = args.includes('--ios-only'); // serves nothing but /health and /sys/ios/* (for cloud Macs behind a tunnel)
const ENABLE_IOS = ENABLE_SYS_TOOLS || IOS_ONLY;
const ENABLE_SSH = !IOS_ONLY && (ENABLE_SYS_TOOLS || args.includes('--enable-ssh'));
const WEBIDE_URL = opt('webide', '');
const AUTO_OPEN = args.includes('--open');
const PAIR_TOOL = /^[a-z0-9-]+$/i.test(opt('tool', '')) ? opt('tool', '').toLowerCase() : 'ssh';
const TLS_CERT = opt('tls-cert', '');
const TLS_KEY = opt('tls-key', '');
const USE_TLS = !!(TLS_CERT && TLS_KEY);
const COMP_SCHEME = USE_TLS ? 'https' : 'http';
const PID_FILE = path.join(os.homedir(), '.webcoder', 'companion.pid');
const MAX_READ = 10 * 1024 * 1024, MAX_WRITE = 20 * 1024 * 1024, MAX_OUT = 4 * 1024 * 1024;

if (!fs.statSync(ROOT).isDirectory()) { console.error(`--root is not a directory: ${ROOT}`); process.exit(1); }

const tokenOk = given => {
  if (!given) return false;
  const a = Buffer.from(String(given)), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const originOk = origin => {
  if (!origin) return true; // non-browser client (curl/tests): token still required
  const clean = origin.replace(/\/+$/, '');
  if (EXTRA_ORIGINS.includes(clean)) return true;
  try {
    const u = new URL(clean);
    const h = u.hostname.toLowerCase();
    for (const ex of EXTRA_ORIGINS) {
      try {
        const exU = new URL(ex.replace(/^([a-z]+:\/\/)\*\./i, '$1'));
        const exHost = exU.hostname.toLowerCase();
        if (u.protocol === exU.protocol && u.port === exU.port && (h === exHost || h.endsWith('.' + exHost))) return true;
      } catch {}
    }
    if ((h === '127.0.0.1' || h === 'localhost' || h.endsWith('.localhost') || h === '[::1]') && (u.protocol === 'http:' || u.protocol === 'https:')) return true;
    // Allow HTTPS WebIDE origins by default when --origins is not passed (e.g. direct/manual start);
    // all protected endpoints still require the 192-bit pairing token, while untrusted http:// origins stay blocked.
    if (EXTRA_ORIGINS.length === 0 && u.protocol === 'https:') return true;
    return false;
  } catch { return false; }
};
// Resolve a client-supplied relative path inside ROOT; rejects escapes and
// symlink breakouts (for paths that already exist).
function safePath(rel = '') {
  const clean = String(rel).replace(/\\/g, '/').replace(/^\/+/, '');
  const abs = path.resolve(ROOT, clean);
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) throw Object.assign(new Error('Path escapes the companion root.'), { status: 403 });
  if (fs.existsSync(abs)) {
    const real = fs.realpathSync(abs);
    if (real !== ROOT && !real.startsWith(ROOT + path.sep)) throw Object.assign(new Error('Path escapes the companion root via symlink.'), { status: 403 });
  }
  return abs;
}
const relOf = abs => path.relative(ROOT, abs).split(path.sep).join('/');

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length });
  res.end(body);
}
async function readBody(req, cap = MAX_WRITE + 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > cap) throw Object.assign(new Error('Request body too large.'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
const readJson = async req => { const b = await readBody(req); return b.length ? JSON.parse(b.toString('utf8')) : {}; };

function run(cmd, argv, { cwd = ROOT, timeoutMs = 30000, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { cwd, env: { ...process.env, ...env }, shell: false });
    let out = Buffer.alloc(0), err = Buffer.alloc(0), done = false;
    const timer = setTimeout(() => { if (!done) { done = true; child.kill('SIGKILL'); resolve({ code: -1, stdout: out.toString('utf8'), stderr: err.toString('utf8') + '\n[killed: timeout]' }); } }, Math.min(timeoutMs, 120000));
    child.stdout.on('data', d => { if (out.length < MAX_OUT) out = Buffer.concat([out, d]).subarray(0, MAX_OUT); });
    child.stderr.on('data', d => { if (err.length < MAX_OUT) err = Buffer.concat([err, d]).subarray(0, MAX_OUT); });
    child.on('error', e => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    child.on('close', code => { if (!done) { done = true; clearTimeout(timer); resolve({ code: code ?? -1, stdout: out.toString('utf8'), stderr: err.toString('utf8') }); } });
  });
}

// ---------- minimal WebSocket server (RFC 6455, text/binary + ping/pong/close) ----------
function wsAccept(key) { return crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64'); }
function wsEncode(data, opcode = 1) {
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.from([0x80 | opcode, len]); }
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, payload]);
}
function wsHandle(socket, handlers, head = null) {
  const onMessage = text => handlers.onMessage?.(text);
  const onClose = () => handlers.onClose?.();
  let buf = Buffer.alloc(0), frags = [], fragOp = 1, closed = false, pingTimer = null;
  function fireClose() {
    if (closed) return;
    closed = true;
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    onClose();
  }
  const send = (data, opcode) => {
    if (closed || socket.destroyed || !socket.writable) return false;
    try { socket.write(wsEncode(data, opcode)); return true; }
    catch { fireClose(); return false; }
  };
  pingTimer = setInterval(() => {
    if (closed) { clearInterval(pingTimer); pingTimer = null; return; }
    if (socket.writable) send('', 9);
  }, 20000);
  pingTimer.unref?.();

  function onData(chunk) {
    if (closed || !chunk || !chunk.length) return;
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = !!(buf[0] & 0x80), op = buf[0] & 0x0f, masked = !!(buf[1] & 0x80);
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const maskAt = off; if (masked) off += 4;
      if (buf.length < off + len) return;
      let payload = buf.subarray(off, off + len);
      if (masked) {
        const m = buf.subarray(maskAt, maskAt + 4);
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ m[i % 4];
        payload = out;
      }
      buf = buf.subarray(off + len);
      if (op === 8) { send('', 8); socket.end(); fireClose(); return; }
      if (op === 9) { send(payload, 10); continue; }
      if (op === 10) continue;
      if (!fin) { if (!frags.length) fragOp = op; frags.push(payload); continue; }
      if (frags.length) { frags.push(payload); payload = Buffer.concat(frags); frags = []; op === 0 && (op = fragOp); }
      onMessage(payload.toString('utf8'));
    }
  }
  socket.on('data', onData);
  socket.on('end', fireClose);
  socket.on('error', fireClose);
  socket.on('close', fireClose);
  if (head && head.length) {
    const initChunk = Buffer.from(head);
    queueMicrotask(() => onData(initChunk));
  }
  return {
    send: (text) => send(text, 1),
    close: () => {
      if (!closed) { send('', 8); try { socket.end(); } catch {} fireClose(); }
      else { try { socket.end(); } catch {} }
    },
  };
}

let ptyMod = null, ptyTried = false;
async function getPty() {
  if (!ptyTried) { ptyTried = true; try { ptyMod = await import('node-pty'); } catch { ptyMod = null; } }
  return ptyMod;
}

async function handleTerm(socket, req, head = null) {
  const handlers = { onMessage: null, onClose: () => cleanup() };
  const ws = wsHandle(socket, handlers, head);
  let cleaned = false, write = () => {}, kill = () => {}, resize = () => {};
  function cleanup() { if (!cleaned) { cleaned = true; kill(); } }
  const pty = await getPty();
  if (pty) {
    const proc = pty.spawn(SHELL, [], { name: 'xterm-color', cols: 80, rows: 24, cwd: ROOT, env: process.env });
    proc.onData(d => ws.send(JSON.stringify({ t: 'o', d })));
    proc.onExit(({ exitCode }) => { ws.send(JSON.stringify({ t: 'x', code: exitCode })); ws.close(); });
    write = d => proc.write(d);
    kill = () => { try { proc.kill(); } catch {} };
    resize = (c, r) => { try { proc.resize(c, r); } catch {} };
  } else {
    const child = spawn(SHELL, [], { cwd: ROOT, env: process.env, shell: false });
    child.stdout.on('data', d => ws.send(JSON.stringify({ t: 'o', d: d.toString('utf8') })));
    child.stderr.on('data', d => ws.send(JSON.stringify({ t: 'o', d: d.toString('utf8') })));
    child.on('close', code => { ws.send(JSON.stringify({ t: 'x', code: code ?? -1 })); ws.close(); });
    write = d => { try { child.stdin.write(d); } catch {} };
    kill = () => { try { child.kill('SIGKILL'); } catch {} };
    ws.send(JSON.stringify({ t: 'o', d: '\r\n[companion: node-pty not installed — pipe mode (no interactive full-screen apps)]\r\n' }));
  }
  handlers.onMessage = text => {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'i') write(m.d || '');
    else if (m.t === 'r') resize(m.c || 80, m.r || 24);
  };
}

function handleAcp(socket, head = null) {
  if (!AGENT_CMD) { socket.destroy(); return; }
  const parts = AGENT_CMD.split(' ').filter(Boolean);
  const child = spawn(parts[0], parts.slice(1), { cwd: ROOT, env: process.env, shell: false });
  const ws = wsHandle(socket, { onMessage: text => { try { child.stdin.write(text.endsWith('\n') ? text : text + '\n'); } catch {} }, onClose: () => { try { child.kill('SIGKILL'); } catch {} } }, head);
  let buf = '';
  child.stdout.on('data', d => {
    buf += d.toString('utf8');
    let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) ws.send(line); }
  });
  child.stderr.on('data', () => {});
  child.on('close', () => ws.close());
}

// ---------- optional --enable-sys-tools (Tier B OmniKit local tools) ----------
const activeTunnels = new Map(); // id -> { id, kind, target, cmd, proc, status, logs, startedAt }
const activeSshProcs = new Set();
let tunnelSeq = 0;
let lanShare = null; // { server, port, pin, url, sessions: Set, fails: number, lockedUntil: number, texts: [], files: Map, tmpDir }
let remoteInputWorker = null; // persistent stdin-driven OS input injector process

function cleanupSysProcs() {
  if (remoteInputWorker) { try { remoteInputWorker.kill('SIGTERM'); } catch {} remoteInputWorker = null; }
  for (const t of activeTunnels.values()) { try { t.proc?.kill('SIGTERM'); } catch {} }
  activeTunnels.clear();
  for (const p of activeSshProcs) { try { p.kill('SIGKILL'); } catch {} }
  activeSshProcs.clear();
  if (lanShare) {
    try { lanShare.server?.close(); } catch {}
    try { fs.rmSync(lanShare.tmpDir, { recursive: true, force: true }); } catch {}
    lanShare = null;
  }
}

// ---------- Local SSH (Tabby-style Web SSH via local OpenSSH + PTY) ----------
function parseSshConfigFile() {
  const cfgPath = path.join(os.homedir(), '.ssh', 'config');
  if (!fs.existsSync(cfgPath)) return [];
  let text = '';
  try { text = fs.readFileSync(cfgPath, 'utf8'); } catch { return []; }
  const hosts = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    for (const alias of cur.aliases) {
      if (!alias || /[*?!]/.test(alias)) continue;
      hosts.push({
        alias,
        hostName: cur.hostName || alias,
        user: cur.user || '',
        port: cur.port || 22,
        identityFile: cur.identityFile || '',
      });
    }
    cur = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = line.match(/^(\S+)\s+(.+)$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'host') {
      flush();
      cur = { aliases: v.split(/\s+/).filter(Boolean), hostName: '', user: '', port: 22, identityFile: '' };
    } else if (cur) {
      if (k === 'hostname') cur.hostName = v;
      else if (k === 'user') cur.user = v;
      else if (k === 'port') { const p = Number(v); if (p >= 1 && p <= 65535) cur.port = p; }
      else if (k === 'identityfile' && !cur.identityFile) cur.identityFile = v.replace(/^["']|["']$/g, '');
    }
  }
  flush();
  return hosts;
}

function listLocalSshKeyPaths() {
  const sshDir = path.join(os.homedir(), '.ssh');
  if (!fs.existsSync(sshDir)) return [];
  const skip = new Set(['config', 'known_hosts', 'known_hosts.old', 'authorized_keys', 'authorized_keys2', 'environment']);
  const out = [];
  try {
    const names = fs.readdirSync(sshDir);
    const set = new Set(names);
    for (const name of names) {
      if (skip.has(name) || name.startsWith('.') || name.endsWith('.pub')) continue;
      const full = path.join(sshDir, name);
      try { if (!fs.statSync(full).isFile()) continue; } catch { continue; }
      if (set.has(name + '.pub') || /^id_[a-z0-9_]+$/i.test(name) || /\.(pem|key)$/i.test(name)) {
        out.push('~/.ssh/' + name);
      }
    }
  } catch {}
  return out.sort();
}

const PY_PTY_BRIDGE = [
  'import sys,os,pty,fcntl,termios,struct,select,subprocess,json,errno,signal',
  'try: signal.signal(signal.SIGHUP, signal.SIG_IGN)',
  'except Exception: pass',
  'cols,rows=int(sys.argv[1]),int(sys.argv[2]); cmd=sys.argv[3:]',
  'master,slave=pty.openpty()',
  'fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack("HHHH",rows,cols,0,0))',
  'p=subprocess.Popen(cmd,stdin=slave,stdout=slave,stderr=slave,start_new_session=True)',
  'os.close(slave)',
  'def write_all(fd,data):',
  '  v=memoryview(data); off=0',
  '  while off<len(v):',
  '    try: n=os.write(fd,v[off:]); off+=n',
  '    except OSError as e:',
  '      if e.errno in (errno.EINTR, errno.EAGAIN): continue',
  '      raise',
  'rawbuf=b""',
  'while True:',
  '  try: r,_,_=select.select([master,0],[],[],0.1)',
  '  except InterruptedError: continue',
  '  except OSError as e:',
  '    if e.errno==errno.EINTR: continue',
  '    break',
  '  if master in r:',
  '    try:',
  '      d=os.read(master,8192)',
  '      if not d: break',
  '      sys.stdout.buffer.write(d); sys.stdout.buffer.flush()',
  '    except OSError as e:',
  '      if e.errno in (errno.EINTR, errno.EAGAIN): continue',
  '      break',
  '  if 0 in r:',
  '    try: c=os.read(0,4096)',
  '    except OSError as e:',
  '      if e.errno in (errno.EINTR, errno.EAGAIN): continue',
  '      break',
  '    if not c: break',
  '    rawbuf+=c',
  '    while b"\\n" in rawbuf:',
  '      line,rawbuf=rawbuf.split(b"\\n",1)',
  '      if not line: continue',
  '      try:',
  '        m=json.loads(line.decode("utf-8","replace"))',
  '        if m.get("t")=="i": write_all(master,m.get("d","").encode("utf-8"))',
  '        elif m.get("t")=="r": fcntl.ioctl(master,termios.TIOCSWINSZ,struct.pack("HHHH",int(m.get("r",24)),int(m.get("c",80)),0,0))',
  '      except Exception: pass',
  '  if p.poll() is not None and master not in r: break',
  'try: os.close(master)',
  'except Exception: pass',
  'sys.exit(p.wait())',
].join('\n');

let python3Ok = null;
function hasPython3Pty() {
  if (python3Ok !== null) return Promise.resolve(python3Ok);
  if (process.platform === 'win32') return Promise.resolve(python3Ok = false);
  return run('python3', ['-c', 'import pty,termios,fcntl,select'], { timeoutMs: 3000 })
    .then(r => (python3Ok = r.code === 0))
    .catch(() => (python3Ok = false));
}

function expandHomePath(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  if (s === '~') return os.homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(os.homedir(), s.slice(2));
  return s;
}

async function handleSshWs(socket, head = null) {
  let cleaned = false, writeFn = () => {}, resizeFn = () => {}, killFn = () => {}, tmpKeyPath = null, tmpKeyTimer = null;
  function rmTmpKey() {
    if (tmpKeyTimer) { clearTimeout(tmpKeyTimer); tmpKeyTimer = null; }
    if (tmpKeyPath) { try { fs.unlinkSync(tmpKeyPath); } catch {} tmpKeyPath = null; }
  }
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    killFn();
    rmTmpKey();
  }
  const handlers = { onMessage: null, onClose: cleanup };
  const ws = wsHandle(socket, handlers, head);
  let started = false, lastCols = 0, lastRows = 0;

  handlers.onMessage = async text => {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'ping') {
      ws.send(JSON.stringify({ t: 'pong', ts: m.ts || Date.now() }));
      return;
    }
    if (!started) {
      if (m.t !== 'connect') return;
      if (!ENABLE_SSH) { ws.send(JSON.stringify({ t: 'o', d: '\r\n[SSH disabled on companion]\r\n' })); ws.close(); return; }
      const host = String(m.host || '').trim();
      const user = String(m.user || '').trim();
      const port = m.port ? Number(m.port) : 22;
      const cols = Math.min(400, Math.max(20, Number(m.cols) || 80));
      const rows = Math.min(200, Math.max(10, Number(m.rows) || 24));
      lastCols = cols;
      lastRows = rows;
      if (!host || host.startsWith('-') || !/^[a-zA-Z0-9._:\-]+$/.test(host)) {
        ws.send(JSON.stringify({ t: 'o', d: '\r\n\x1b[31mInvalid SSH host.\x1b[0m\r\n' }));
        ws.send(JSON.stringify({ t: 'x', code: 1 }));
        ws.close();
        return;
      }
      if (user && (user.startsWith('-') || !/^[a-zA-Z0-9._\-]+$/.test(user))) {
        ws.send(JSON.stringify({ t: 'o', d: '\r\n\x1b[31mInvalid SSH username.\x1b[0m\r\n' }));
        ws.send(JSON.stringify({ t: 'x', code: 1 }));
        ws.close();
        return;
      }
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        ws.send(JSON.stringify({ t: 'o', d: '\r\n\x1b[31mInvalid SSH port.\x1b[0m\r\n' }));
        ws.send(JSON.stringify({ t: 'x', code: 1 }));
        ws.close();
        return;
      }

      const sshArgs = [
        '-tt',
        '-o', 'ServerAliveInterval=15',
        '-o', 'ServerAliveCountMax=6',
        '-o', 'TCPKeepAlive=yes',
        '-o', 'ConnectTimeout=15',
        '-p', String(port),
      ];
      if (m.privateKey && typeof m.privateKey === 'string' && m.privateKey.trim()) {
        tmpKeyPath = path.join(os.tmpdir(), 'webide-ssh-' + crypto.randomBytes(12).toString('hex') + '.key');
        const keyText = m.privateKey.endsWith('\n') ? m.privateKey : m.privateKey + '\n';
        fs.writeFileSync(tmpKeyPath, keyText, { mode: 0o600 });
        sshArgs.push('-i', tmpKeyPath, '-o', 'IdentitiesOnly=yes');
        tmpKeyTimer = setTimeout(rmTmpKey, 60000);
        tmpKeyTimer.unref?.();
      } else if (m.identityPath && typeof m.identityPath === 'string') {
        const exp = expandHomePath(m.identityPath);
        if (!exp || exp.startsWith('-') || /[\0\r\n]/.test(exp)) {
          ws.send(JSON.stringify({ t: 'o', d: '\r\n\x1b[31mInvalid identity path.\x1b[0m\r\n' }));
          ws.send(JSON.stringify({ t: 'x', code: 1 }));
          ws.close();
          return;
        }
        sshArgs.push('-i', exp, '-o', 'IdentitiesOnly=yes');
      }
      sshArgs.push(user ? `${user}@${host}` : host);
      started = true;

      const pty = await getPty();
      if (pty) {
        const proc = pty.spawn('ssh', sshArgs, { name: 'xterm-256color', cols, rows, cwd: os.homedir(), env: { ...process.env, TERM: 'xterm-256color' } });
        proc.onData(d => ws.send(JSON.stringify({ t: 'o', d })));
        proc.onExit(({ exitCode }) => { rmTmpKey(); ws.send(JSON.stringify({ t: 'x', code: exitCode })); ws.close(); });
        writeFn = d => proc.write(d);
        resizeFn = (c, r) => { try { proc.resize(c, r); } catch {} };
        killFn = () => { try { proc.kill(); } catch {} };
      } else if (await hasPython3Pty()) {
        const child = spawn('python3', ['-u', '-c', PY_PTY_BRIDGE, String(cols), String(rows), 'ssh', ...sshArgs], {
          cwd: os.homedir(),
          env: { ...process.env, TERM: 'xterm-256color' },
          shell: false,
        });
        activeSshProcs.add(child);
        const decOut = new StringDecoder('utf8');
        const decErr = new StringDecoder('utf8');
        child.stdout.on('data', d => { const s = decOut.write(d); if (s) ws.send(JSON.stringify({ t: 'o', d: s })); });
        child.stderr.on('data', d => { const s = decErr.write(d); if (s) ws.send(JSON.stringify({ t: 'o', d: s })); });
        child.on('close', code => {
          activeSshProcs.delete(child);
          const fOut = decOut.end() + decErr.end();
          if (fOut) ws.send(JSON.stringify({ t: 'o', d: fOut }));
          rmTmpKey();
          ws.send(JSON.stringify({ t: 'x', code: code ?? -1 }));
          ws.close();
        });
        writeFn = d => { try { child.stdin.write(JSON.stringify({ t: 'i', d }) + '\n'); } catch {} };
        resizeFn = (c, r) => { try { child.stdin.write(JSON.stringify({ t: 'r', c, r }) + '\n'); } catch {} };
        killFn = () => { activeSshProcs.delete(child); try { child.kill('SIGKILL'); } catch {} };
      } else {
        const child = spawn('ssh', sshArgs, { cwd: os.homedir(), env: process.env, shell: false });
        activeSshProcs.add(child);
        const decOut = new StringDecoder('utf8');
        const decErr = new StringDecoder('utf8');
        ws.send(JSON.stringify({ t: 'o', d: '\r\n\x1b[33m[pipe mode: interactive full-screen apps limited]\x1b[0m\r\n' }));
        child.stdout.on('data', d => { const s = decOut.write(d); if (s) ws.send(JSON.stringify({ t: 'o', d: s })); });
        child.stderr.on('data', d => { const s = decErr.write(d); if (s) ws.send(JSON.stringify({ t: 'o', d: s })); });
        child.on('close', code => {
          activeSshProcs.delete(child);
          const fOut = decOut.end() + decErr.end();
          if (fOut) ws.send(JSON.stringify({ t: 'o', d: fOut }));
          rmTmpKey();
          ws.send(JSON.stringify({ t: 'x', code: code ?? -1 }));
          ws.close();
        });
        writeFn = d => { try { child.stdin.write(d); } catch {} };
        killFn = () => { activeSshProcs.delete(child); try { child.kill('SIGKILL'); } catch {} };
      }
      return;
    }
    if (m.t === 'i') writeFn(m.d || '');
    else if (m.t === 'r') {
      const nc = Math.min(400, Math.max(20, Number(m.c) || 80));
      const nr = Math.min(200, Math.max(10, Number(m.r) || 24));
      if (nc !== lastCols || nr !== lastRows) {
        lastCols = nc; lastRows = nr;
        resizeFn(nc, nr);
      }
    }
  };
}

function sysCacheTargets() {
  const home = os.homedir();
  const list = [
    { id: 'npm', name: 'npm Cache', path: path.join(home, '.npm', '_cacache') },
    { id: 'pnpm', name: 'pnpm Store', path: process.platform === 'darwin' ? path.join(home, 'Library', 'pnpm', 'store') : path.join(home, '.local', 'share', 'pnpm', 'store') },
    { id: 'yarn', name: 'Yarn Cache', path: process.platform === 'darwin' ? path.join(home, 'Library', 'Caches', 'Yarn') : path.join(home, '.cache', 'yarn') },
    { id: 'pip', name: 'pip Cache', path: process.platform === 'darwin' ? path.join(home, 'Library', 'Caches', 'pip') : path.join(home, '.cache', 'pip') },
    { id: 'homebrew', name: 'Homebrew Cache', path: path.join(home, 'Library', 'Caches', 'Homebrew') },
    { id: 'gradle', name: 'Gradle Caches', path: path.join(home, '.gradle', 'caches') },
    { id: 'xcode', name: 'Xcode DerivedData', path: path.join(home, 'Library', 'Developer', 'Xcode', 'DerivedData') },
    { id: 'swiftpm', name: 'SwiftPM Cache', path: path.join(home, 'Library', 'Caches', 'org.swift.swiftpm') },
  ];
  return list;
}

function dirStatsBounded(dir, maxEntries = 20000, deadline = Date.now() + 3000) {
  let bytes = 0, files = 0, truncated = false;
  const stack = [dir];
  while (stack.length) {
    if (files >= maxEntries || Date.now() > deadline) { truncated = true; break; }
    const cur = stack.pop();
    let entries;
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (files >= maxEntries || Date.now() > deadline) { truncated = true; break; }
      const full = path.join(cur, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) {
        files++;
        try { bytes += fs.statSync(full).size; } catch {}
      }
    }
  }
  return { bytes, files, truncated };
}

function parsePortsOutput(text) {
  const rows = [], seen = new Set();
  for (const line of text.split('\n').slice(1)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(\S+)\s+(\d+)\s+(\S+)\s+\S+\s+(IPv[46])\s+\S+\s+\S+\s+(\S+)\s+(.+?)(?:\s+\(LISTEN\))?$/);
    if (m) {
      const [, procName, pidStr, user, ipVer, proto, hostPort] = m;
      const idx = hostPort.lastIndexOf(':');
      const port = idx >= 0 ? Number(hostPort.slice(idx + 1)) : 0;
      const addr = idx >= 0 ? hostPort.slice(0, idx) : hostPort;
      const key = `${pidStr}:${port}:${addr}`;
      if (port > 0 && !seen.has(key)) {
        seen.add(key);
        rows.push({ pid: Number(pidStr), process: procName, user, ipVersion: ipVer, proto, address: addr, port });
      }
    }
  }
  return rows.sort((a, b) => a.port - b.port);
}

function lanSharePageHtml({ lang = 'zh', authed = false, error = '', texts = [], files = [] }) {
  const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const zh = lang === 'zh';
  if (!authed) {
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WebIDE LAN Share</title>
<style>body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#0a0a0f;color:#e5e7eb;display:grid;place-items:center;min-height:100vh;padding:20px}form{width:min(360px,100%);background:#13131d;border:1px solid #ffffff1a;border-radius:14px;padding:22px;display:grid;gap:12px}h1{margin:0;font-size:18px}input,button{height:40px;border-radius:8px;border:1px solid #ffffff24;padding:0 12px;font:inherit}input{background:#09090d;color:#fff;letter-spacing:.2em;text-align:center;font-size:18px}button{background:linear-gradient(135deg,#8b5cf6,#3b82f6);border:0;color:#fff;font-weight:600;cursor:pointer}.err{color:#f87171;font-size:13px}</style></head>
<body><form method="POST" action="/auth"><h1>${zh ? 'WebIDE 局域网快传' : 'WebIDE LAN Share'}</h1>
<p style="margin:0;color:#9ca3af;font-size:13px">${zh ? '请输入电脑端显示的 6 位 PIN 码' : 'Enter the 6-digit PIN shown on desktop'}</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}
<input name="pin" inputmode="numeric" maxlength="6" placeholder="000000" required autofocus>
<button type="submit">${zh ? '验证进入' : 'Unlock'}</button></form></body></html>`;
  }
  const textHtml = texts.map(t => `<div class="item"><div class="meta">${esc(t.from)} · ${esc(t.at)}</div><pre>${esc(t.text)}</pre></div>`).join('');
  const fileHtml = files.map(f => `<div class="item row"><span>${esc(f.name)} (${Math.max(1, Math.round(f.size / 1024))} KB)</span><a class="dl" href="/download/${encodeURIComponent(f.id)}">${zh ? '下载' : 'Download'}</a></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WebIDE LAN Share</title>
<style>body{margin:0;font:14px/1.5 system-ui,sans-serif;background:#0a0a0f;color:#e5e7eb;padding:18px;max-width:680px;margin-inline:auto}h1{font-size:18px;margin:0 0 12px}.card{background:#13131d;border:1px solid #ffffff1a;border-radius:12px;padding:14px;margin-bottom:14px;display:grid;gap:10px}textarea,input[type=file]{width:100%;box-sizing:border-box;background:#09090d;color:#fff;border:1px solid #ffffff20;border-radius:8px;padding:8px;font:inherit}button,.dl{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border-radius:8px;border:0;background:linear-gradient(135deg,#8b5cf6,#3b82f6);color:#fff;font-weight:600;text-decoration:none;cursor:pointer}.item{background:#0c0c12;border:1px solid #ffffff12;border-radius:8px;padding:10px}.row{display:flex;justify-content:space-between;align-items:center;gap:10px}.meta{font-size:11px;color:#9ca3af;margin-bottom:4px}pre{margin:0;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,monospace}</style></head>
<body><h1>${zh ? 'WebIDE 局域网双向快传' : 'WebIDE LAN Quick Share'}</h1>
<form class="card" method="POST" action="/text"><label>${zh ? '发送文字到电脑' : 'Send Text to Desktop'}</label><textarea name="text" rows="3" required></textarea><button type="submit">${zh ? '发送文字' : 'Send Text'}</button></form>
<form class="card" method="POST" action="/upload" enctype="multipart/form-data"><label>${zh ? '上传文件到电脑 (≤50 MB)' : 'Upload File to Desktop (≤50 MB)'}</label><input type="file" name="file" required><button type="submit">${zh ? '上传文件' : 'Upload File'}</button></form>
<div class="card"><strong>${zh ? '共享文件' : 'Shared Files'} (${files.length})</strong>${fileHtml || `<span style="color:#6b7280">${zh ? '暂无文件' : 'No files yet'}</span>`}</div>
<div class="card"><strong>${zh ? '共享文字' : 'Shared Text'} (${texts.length})</strong>${textHtml || `<span style="color:#6b7280">${zh ? '暂无文字' : 'No messages yet'}</span>`}</div>
</body></html>`;
}

function parseMultipartSingle(buf, contentType) {
  const m = String(contentType || '').match(/boundary=([^\s;]+)/i);
  if (!m) return null;
  const boundary = m[1].replace(/^"|"$/g, '');
  const sep = Buffer.from('--' + boundary);
  const idx = buf.indexOf(sep);
  if (idx < 0) return null;
  const headerStart = idx + sep.length + 2;
  const headerEnd = buf.indexOf(Buffer.from('\r\n\r\n'), headerStart);
  if (headerEnd < 0) return null;
  const headers = buf.subarray(headerStart, headerEnd).toString('utf8');
  const fnMatch = headers.match(/filename="([^"]+)"/i);
  const filename = path.basename(fnMatch ? fnMatch[1] : 'upload.bin').replace(/[^\w.\-() ]+/g, '_') || 'upload.bin';
  const bodyStart = headerEnd + 4;
  const nextBoundary = buf.indexOf(Buffer.from('\r\n--' + boundary), bodyStart);
  if (nextBoundary < 0) return null;
  return { filename, data: buf.subarray(bodyStart, nextBoundary) };
}

function getLanIPv4() {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) return i.address;
    }
  }
  return '127.0.0.1';
}

async function handleSysRoute(u, req, res) {
  if (!ENABLE_SYS_TOOLS) {
    return sendJson(res, 403, { error: 'System tools disabled. Restart companion with --enable-sys-tools.' });
  }
  const p = u.pathname;
  if (p === '/sys/metrics' && req.method === 'GET') {
    const cpus = os.cpus();
    const totalMem = os.totalmem(), freeMem = os.freemem();
    let disks = [], processes = [];
    if (process.platform !== 'win32') {
      const dfRes = await run('df', ['-k']).catch(() => ({ code: -1, stdout: '' }));
      if (dfRes.code === 0) {
        for (const l of dfRes.stdout.split('\n').slice(1)) {
          const cols = l.trim().split(/\s+/);
          if (cols.length >= 6 && cols[0].startsWith('/dev/')) {
            disks.push({ fs: cols[0], sizeKB: Number(cols[1]), usedKB: Number(cols[2]), availKB: Number(cols[3]), cap: cols[4], mount: cols.slice(5).join(' ') });
          }
        }
      }
      const psCmd = process.platform === 'darwin'
        ? await run('ps', ['-axo', 'pid,ppid,%cpu,%mem,comm', '-r']).catch(() => ({ code: -1, stdout: '' }))
        : await run('ps', ['-axo', 'pid,ppid,%cpu,%mem,comm', '--sort=-%cpu']).catch(() => ({ code: -1, stdout: '' }));
      if (psCmd.code === 0) {
        for (const l of psCmd.stdout.split('\n').slice(1, 26)) {
          const m = l.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.+)$/);
          if (m) processes.push({ pid: Number(m[1]), ppid: Number(m[2]), cpu: Number(m[3]), mem: Number(m[4]), cmd: m[5] });
        }
      }
    }
    return sendJson(res, 200, {
      hostname: os.hostname(),
      platform: process.platform,
      arch: os.arch(),
      uptimeSec: Math.round(os.uptime()),
      cpuModel: cpus[0]?.model || 'CPU',
      cpuCores: cpus.length,
      loadavg: os.loadavg(),
      memTotal: totalMem,
      memUsed: totalMem - freeMem,
      memFree: freeMem,
      disks: disks.slice(0, 8),
      processes,
    });
  }
  if (p === '/sys/ports' && req.method === 'GET') {
    let ports = [];
    if (process.platform !== 'win32') {
      const r = await run('lsof', ['-iTCP', '-sTCP:LISTEN', '-n', '-P']).catch(() => ({ code: -1, stdout: '' }));
      if (r.code === 0 || r.stdout) ports = parsePortsOutput(r.stdout);
      else {
        const ssr = await run('ss', ['-tlnp']).catch(() => ({ code: -1, stdout: '' }));
        for (const l of ssr.stdout.split('\n').slice(1)) {
          const m = l.match(/LISTEN\s+\d+\s+\d+\s+(\S+):(\d+)\s+.*users:\(\("([^"]+)",pid=(\d+)/);
          if (m) ports.push({ pid: Number(m[4]), process: m[3], user: '', ipVersion: 'IPv4', proto: 'TCP', address: m[1], port: Number(m[2]) });
        }
      }
    }
    return sendJson(res, 200, { ports });
  }
  if (p === '/sys/kill' && req.method === 'POST') {
    const { pid, signal = 'SIGTERM' } = await readJson(req);
    const num = Number(pid);
    if (!Number.isInteger(num) || num <= 1 || num === process.pid) return sendJson(res, 400, { error: 'Invalid PID.' });
    if (signal !== 'SIGTERM' && signal !== 'SIGKILL') return sendJson(res, 400, { error: 'Signal must be SIGTERM or SIGKILL.' });
    process.kill(num, signal);
    return sendJson(res, 200, { ok: true, pid: num, signal });
  }
  if (p === '/sys/services' && req.method === 'GET') {
    const brew = { available: false, items: [] }, docker = { available: false, items: [] };
    const br = await run('brew', ['services', 'list']).catch(() => null);
    if (br && br.code === 0) {
      brew.available = true;
      for (const l of br.stdout.split('\n').slice(1)) {
        const cols = l.trim().split(/\s+/);
        if (cols[0]) brew.items.push({ name: cols[0], status: cols[1] || 'unknown', user: cols[2] || '' });
      }
    }
    const dr = await run('docker', ['ps', '-a', '--format', '{{json .}}']).catch(() => null);
    if (dr && dr.code === 0) {
      docker.available = true;
      for (const l of dr.stdout.split('\n').filter(Boolean)) {
        try {
          const c = JSON.parse(l);
          docker.items.push({ id: c.ID, name: c.Names, image: c.Image, state: c.State, status: c.Status, ports: c.Ports });
        } catch {}
      }
    }
    return sendJson(res, 200, { brew, docker });
  }
  if (p === '/sys/services/action' && req.method === 'POST') {
    const { kind, name, action } = await readJson(req);
    if (!name || !/^[\w@.:-]+$/.test(String(name))) return sendJson(res, 400, { error: 'Invalid service name.' });
    if (!['start', 'stop', 'restart'].includes(action)) return sendJson(res, 400, { error: 'Invalid action.' });
    if (kind === 'brew') {
      const r = await run('brew', ['services', action, String(name)], { timeoutMs: 45000 });
      return sendJson(res, 200, r);
    }
    if (kind === 'docker') {
      const r = await run('docker', [action, String(name)], { timeoutMs: 45000 });
      return sendJson(res, 200, r);
    }
    return sendJson(res, 400, { error: 'Unknown service kind.' });
  }
  if (p === '/sys/disk-lens' && req.method === 'GET') {
    const reqPath = u.searchParams.get('path') || '';
    const home = fs.realpathSync(os.homedir());
    const target = reqPath ? path.resolve(ROOT, reqPath) : ROOT;
    if (!fs.existsSync(target)) return sendJson(res, 404, { error: 'Path not found.' });
    const real = fs.realpathSync(target);
    const inRoot = real === ROOT || real.startsWith(ROOT + path.sep);
    const inHome = real === home || real.startsWith(home + path.sep);
    if (!inRoot && !inHome) return sendJson(res, 403, { error: 'Disk Lens path must stay inside --root or user home.' });
    const list = fs.readdirSync(real, { withFileTypes: true });
    const items = [];
    for (const e of list) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(real, e.name);
      if (e.isDirectory()) {
        const st = dirStatsBounded(full, 15000, Date.now() + 1500);
        items.push({ name: e.name, path: full, dir: true, bytes: st.bytes, files: st.files, truncated: st.truncated });
      } else if (e.isFile()) {
        let bytes = 0;
        try { bytes = fs.statSync(full).size; } catch {}
        items.push({ name: e.name, path: full, dir: false, bytes, files: 1, truncated: false });
      }
    }
    items.sort((a, b) => b.bytes - a.bytes);
    const totalBytes = items.reduce((s, x) => s + x.bytes, 0);
    return sendJson(res, 200, { path: real, parent: real === ROOT || real === home ? null : path.dirname(real), totalBytes, items: items.slice(0, 80) });
  }
  if (p === '/sys/http-proxy' && req.method === 'POST') {
    const { method = 'GET', url, headers = {}, body = undefined, timeoutMs = 20000 } = await readJson(req);
    let target;
    try { target = new URL(String(url || '')); } catch { return sendJson(res, 400, { error: 'Invalid URL.' }); }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return sendJson(res, 400, { error: 'Only http/https allowed.' });
    const m = String(method || 'GET').toUpperCase();
    const hdrs = {};
    for (const [k, v] of Object.entries(headers || {})) {
      if (k && typeof v === 'string' && k.toLowerCase() !== 'host') hdrs[k] = v;
    }
    const t0 = Date.now();
    const r = await fetch(target.href, {
      method: m,
      headers: hdrs,
      body: m === 'GET' || m === 'HEAD' ? undefined : body,
      signal: AbortSignal.timeout(Math.min(Number(timeoutMs) || 20000, 60000)),
    });
    const ab = await r.arrayBuffer();
    const truncated = ab.byteLength > MAX_OUT;
    const sliced = truncated ? ab.slice(0, MAX_OUT) : ab;
    const text = Buffer.from(sliced).toString('utf8');
    const respHeaders = {};
    r.headers.forEach((v, k) => { respHeaders[k] = v; });
    return sendJson(res, 200, {
      status: r.status,
      statusText: r.statusText,
      headers: respHeaders,
      body: text,
      size: ab.byteLength,
      truncated,
      ms: Date.now() - t0,
    });
  }
  if (p === '/sys/tunnels' && req.method === 'GET') {
    const list = [...activeTunnels.values()].map(({ proc, ...rest }) => rest);
    return sendJson(res, 200, { tunnels: list });
  }
  if (p === '/sys/tunnels/start' && req.method === 'POST') {
    const { kind, mode = '-L', spec = '', host = '', localUrl = '' } = await readJson(req);
    const id = 'tun_' + (++tunnelSeq);
    let cmd, argv, label;
    if (kind === 'ssh') {
      if (!['-L', '-R', '-D'].includes(mode)) return sendJson(res, 400, { error: 'SSH mode must be -L, -R, or -D.' });
      if (!/^[\w.:-]+$/.test(String(spec)) || !/^[\w.@:-]+$/.test(String(host))) {
        return sendJson(res, 400, { error: 'Invalid SSH spec or host.' });
      }
      cmd = 'ssh';
      argv = ['-N', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30', mode, String(spec), String(host)];
      label = `ssh ${mode} ${spec} ${host}`;
    } else if (kind === 'cloudflared') {
      let u0;
      try { u0 = new URL(String(localUrl)); } catch { return sendJson(res, 400, { error: 'Invalid local URL.' }); }
      if (u0.protocol !== 'http:' && u0.protocol !== 'https:') return sendJson(res, 400, { error: 'Only http/https local URL.' });
      cmd = 'cloudflared';
      argv = ['tunnel', '--no-autoupdate', '--url', u0.href];
      label = `cloudflared → ${u0.href}`;
    } else {
      return sendJson(res, 400, { error: 'kind must be ssh or cloudflared.' });
    }
    const child = spawn(cmd, argv, { cwd: ROOT, shell: false });
    const entry = { id, kind, label, status: 'running', logs: [], publicUrl: null, startedAt: Date.now(), proc: child };
    const pushLog = chunk => {
      for (const l of chunk.toString('utf8').split('\n').filter(Boolean)) {
        entry.logs.push(l);
        if (entry.logs.length > 100) entry.logs.shift();
        const m = l.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (m) entry.publicUrl = m[0];
      }
    };
    child.stdout.on('data', pushLog);
    child.stderr.on('data', pushLog);
    child.on('error', e => { entry.status = 'error'; entry.logs.push(e.message); });
    child.on('close', code => { entry.status = `stopped (${code ?? 0})`; });
    activeTunnels.set(id, entry);
    return sendJson(res, 200, { id, kind, label, status: entry.status });
  }
  if (p === '/sys/tunnels/stop' && req.method === 'POST') {
    const { id } = await readJson(req);
    const entry = activeTunnels.get(String(id));
    if (!entry) return sendJson(res, 404, { error: 'Tunnel not found.' });
    try { entry.proc?.kill('SIGTERM'); } catch {}
    entry.status = 'stopped';
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/sys/lan-share' && req.method === 'GET') {
    if (!lanShare) return sendJson(res, 200, { running: false });
    return sendJson(res, 200, {
      running: true,
      url: lanShare.url,
      pin: lanShare.pin,
      texts: lanShare.texts,
      files: [...lanShare.files.values()].map(({ path: _p, ...rest }) => rest),
    });
  }
  if (p === '/sys/lan-share/start' && req.method === 'POST') {
    const { lang = 'zh' } = await readJson(req).catch(() => ({}));
    if (lanShare) return sendJson(res, 200, { running: true, url: lanShare.url, pin: lanShare.pin, texts: lanShare.texts, files: [] });
    const pin = String(crypto.randomInt(100000, 999999));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webide-lan-'));
    const state = {
      server: null, port: 0, pin, url: '', lang: lang === 'zh' ? 'zh' : 'en',
      sessions: new Set(), fails: 0, lockedUntil: 0, texts: [], files: new Map(), tmpDir,
    };
    const lanSrv = http.createServer(async (lreq, lres) => {
      const lu = new URL(lreq.url, 'http://127.0.0.1');
      const cookieHeader = lreq.headers.cookie || '';
      const sid = (cookieHeader.match(/webide_lan=([a-f0-9]+)/) || [])[1];
      const authed = !!(sid && state.sessions.has(sid));
      if (lu.pathname === '/auth' && lreq.method === 'POST') {
        if (Date.now() < state.lockedUntil) {
          lres.writeHead(429, { 'content-type': 'text/html; charset=utf-8' });
          return lres.end(lanSharePageHtml({ lang: state.lang, authed: false, error: 'Too many failed PIN attempts. Wait 60s.' }));
        }
        const raw = (await readBody(lreq, 4096)).toString('utf8');
        const params = new URLSearchParams(raw);
        if (params.get('pin') === state.pin) {
          state.fails = 0;
          const newSid = crypto.randomBytes(16).toString('hex');
          state.sessions.add(newSid);
          lres.writeHead(303, { location: '/', 'set-cookie': `webide_lan=${newSid}; HttpOnly; SameSite=Lax; Path=/` });
          return lres.end();
        }
        if (++state.fails >= 8) state.lockedUntil = Date.now() + 60_000;
        lres.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
        return lres.end(lanSharePageHtml({ lang: state.lang, authed: false, error: 'Invalid PIN.' }));
      }
      if (!authed) {
        lres.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return lres.end(lanSharePageHtml({ lang: state.lang, authed: false }));
      }
      if (lu.pathname === '/text' && lreq.method === 'POST') {
        const raw = (await readBody(lreq, 256 * 1024)).toString('utf8');
        const txt = new URLSearchParams(raw).get('text') || '';
        if (txt.trim()) state.texts.unshift({ from: lreq.socket.remoteAddress || 'LAN', text: txt.slice(0, 50000), at: new Date().toLocaleTimeString() });
        if (state.texts.length > 50) state.texts.pop();
        lres.writeHead(303, { location: '/' });
        return lres.end();
      }
      if (lu.pathname === '/upload' && lreq.method === 'POST') {
        const raw = await readBody(lreq, 52 * 1024 * 1024);
        const parsed = parseMultipartSingle(raw, lreq.headers['content-type']);
        if (parsed && parsed.data.length) {
          const fid = crypto.randomUUID();
          const fp = path.join(state.tmpDir, fid);
          fs.writeFileSync(fp, parsed.data);
          state.files.set(fid, { id: fid, name: parsed.filename, size: parsed.data.length, path: fp, at: new Date().toLocaleTimeString() });
        }
        lres.writeHead(303, { location: '/' });
        return lres.end();
      }
      if (lu.pathname.startsWith('/download/') && lreq.method === 'GET') {
        const fid = decodeURIComponent(lu.pathname.slice('/download/'.length));
        const item = state.files.get(fid);
        if (!item || !fs.existsSync(item.path)) { lres.writeHead(404); return lres.end('Not found'); }
        lres.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${item.name.replace(/"/g, '_')}"`,
          'content-length': item.size,
        });
        return fs.createReadStream(item.path).pipe(lres);
      }
      lres.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return lres.end(lanSharePageHtml({ lang: state.lang, authed: true, texts: state.texts, files: [...state.files.values()] }));
    });
    await new Promise((resolve, reject) => {
      lanSrv.on('error', reject);
      lanSrv.listen(0, '0.0.0.0', () => resolve());
    });
    const addr = lanSrv.address();
    state.server = lanSrv;
    state.port = addr.port;
    state.url = `http://${getLanIPv4()}:${addr.port}/`;
    lanShare = state;
    return sendJson(res, 200, { running: true, url: state.url, pin: state.pin, texts: [], files: [] });
  }
  if (p === '/sys/lan-share/stop' && req.method === 'POST') {
    cleanupSysLanShareOnly();
    return sendJson(res, 200, { running: false });
  }
  if (p === '/sys/lan-share/text' && req.method === 'POST') {
    if (!lanShare) return sendJson(res, 400, { error: 'LAN Share is not running.' });
    const { text } = await readJson(req);
    if (String(text || '').trim()) {
      lanShare.texts.unshift({ from: 'Desktop', text: String(text).slice(0, 50000), at: new Date().toLocaleTimeString() });
      if (lanShare.texts.length > 50) lanShare.texts.pop();
    }
    return sendJson(res, 200, { ok: true, texts: lanShare.texts });
  }
  if (p === '/sys/lan-share/file' && req.method === 'POST') {
    if (!lanShare) return sendJson(res, 400, { error: 'LAN Share is not running.' });
    const { name, content } = await readJson(req);
    const data = Buffer.from(String(content || ''), 'base64');
    if (data.length > 50 * 1024 * 1024) return sendJson(res, 413, { error: 'File exceeds 50 MB limit.' });
    const fid = crypto.randomUUID();
    const safeName = path.basename(String(name || 'file.bin')).replace(/[^\w.\-() ]+/g, '_') || 'file.bin';
    const fp = path.join(lanShare.tmpDir, fid);
    fs.writeFileSync(fp, data);
    lanShare.files.set(fid, { id: fid, name: safeName, size: data.length, path: fp, at: new Date().toLocaleTimeString() });
    return sendJson(res, 200, { ok: true, id: fid });
  }
  if (p.startsWith('/sys/lan-share/download/') && req.method === 'GET') {
    if (!lanShare) return sendJson(res, 404, { error: 'Not running.' });
    const fid = decodeURIComponent(p.slice('/sys/lan-share/download/'.length));
    const item = lanShare.files.get(fid);
    if (!item || !fs.existsSync(item.path)) return sendJson(res, 404, { error: 'File not found.' });
    const data = fs.readFileSync(item.path);
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length });
    return res.end(data);
  }
  if (p === '/sys/caches' && req.method === 'GET') {
    const caches = sysCacheTargets().map(t => {
      const exists = fs.existsSync(t.path);
      const st = exists ? dirStatsBounded(t.path, 20000, Date.now() + 1200) : { bytes: 0, files: 0, truncated: false };
      return { ...t, exists, ...st };
    });
    return sendJson(res, 200, { caches });
  }
  if (p === '/sys/caches/clean' && req.method === 'POST') {
    const { ids = [] } = await readJson(req);
    const map = new Map(sysCacheTargets().map(t => [t.id, t]));
    const cleaned = [];
    for (const id of Array.isArray(ids) ? ids : []) {
      const t = map.get(String(id));
      if (!t || !fs.existsSync(t.path)) continue;
      for (const entry of fs.readdirSync(t.path)) {
        fs.rmSync(path.join(t.path, entry), { recursive: true, force: true });
      }
      cleaned.push(t.id);
    }
    return sendJson(res, 200, { ok: true, cleaned });
  }
  if (p === '/sys/hosts' && req.method === 'GET') {
    const hp = process.platform === 'win32' ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts';
    let content = '', writable = false;
    try { content = fs.readFileSync(hp, 'utf8'); } catch {}
    try { fs.accessSync(hp, fs.constants.W_OK); writable = true; } catch {}
    return sendJson(res, 200, { path: hp, content, writable });
  }
  if (p === '/sys/hosts/apply' && req.method === 'POST') {
    const hp = process.platform === 'win32' ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts';
    const { content } = await readJson(req);
    try {
      fs.accessSync(hp, fs.constants.W_OK);
      fs.writeFileSync(hp, String(content || ''), 'utf8');
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 403, { error: 'Hosts file is not writable without elevated privileges.', writable: false, hint: `sudo tee ${hp}` });
    }
  }
  if (p === '/sys/updates' && req.method === 'GET') {
    const brew = { available: false, formulae: [], casks: [] }, npm = { available: false, packages: [] };
    const br = await run('brew', ['outdated', '--json=v2'], { timeoutMs: 45000 }).catch(() => null);
    if (br && br.code === 0) {
      brew.available = true;
      try {
        const d = JSON.parse(br.stdout);
        brew.formulae = (d.formulae || []).map(x => ({ name: x.name, current: (x.installed_versions || []).join(', '), latest: x.current_version }));
        brew.casks = (d.casks || []).map(x => ({ name: x.name, current: x.installed_versions, latest: x.current_version }));
      } catch {}
    }
    const nr = await run('npm', ['outdated', '-g', '--json'], { timeoutMs: 30000 }).catch(() => null);
    if (nr && nr.stdout) {
      npm.available = true;
      try {
        const d = JSON.parse(nr.stdout);
        for (const [name, info] of Object.entries(d || {})) {
          npm.packages.push({ name, current: info.current || '?', latest: info.latest || '?' });
        }
      } catch {}
    }
    return sendJson(res, 200, { brew, npm });
  }
  if (p === '/sys/updates/upgrade' && req.method === 'POST') {
    const { kind, name } = await readJson(req);
    if (!name || !/^[@\w./-]+$/.test(String(name))) return sendJson(res, 400, { error: 'Invalid package name.' });
    if (kind === 'brew') return sendJson(res, 200, await run('brew', ['upgrade', String(name)], { timeoutMs: 120000 }));
    if (kind === 'npm') return sendJson(res, 200, await run('npm', ['install', '-g', `${name}@latest`], { timeoutMs: 120000 }));
    return sendJson(res, 400, { error: 'Unknown package kind.' });
  }
  if (p === '/sys/remote/caps' && req.method === 'GET') {
    return sendJson(res, 200, await getRemoteInputCaps());
  }
  if (p === '/sys/remote/input' && req.method === 'POST') {
    const ev = await readJson(req);
    const out = await injectRemoteInput(ev);
    return sendJson(res, out.ok ? 200 : 400, out);
  }
  if (p === '/sys/remote/clipboard' && req.method === 'GET') {
    return sendJson(res, 200, await readOsClipboard());
  }
  if (p === '/sys/remote/clipboard' && req.method === 'POST') {
    const { text = '' } = await readJson(req);
    const out = await writeOsClipboard(String(text || '').slice(0, 262144));
    return sendJson(res, out.ok ? 200 : 500, out);
  }
  return sendJson(res, 404, { error: 'Unknown /sys endpoint.' });
}

// ---------- Remote Desktop OS Input & Clipboard (optional, loopback + pairing token + --enable-sys-tools) ----------
const DARWIN_KEYCODES = {
  KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyH: 4, KeyG: 5, KeyZ: 6, KeyX: 7, KeyC: 8, KeyV: 9,
  KeyB: 11, KeyQ: 12, KeyW: 13, KeyE: 14, KeyR: 15, KeyY: 16, KeyT: 17,
  Digit1: 18, Digit2: 19, Digit3: 20, Digit4: 21, Digit6: 22, Digit5: 23, Equal: 24, Digit9: 25,
  Digit7: 26, Minus: 27, Digit8: 28, Digit0: 29, BracketRight: 30, KeyO: 31, KeyU: 32,
  BracketLeft: 33, KeyI: 34, KeyP: 35, Enter: 36, KeyL: 37, KeyJ: 38, Quote: 39, KeyK: 40,
  Semicolon: 41, Backslash: 42, Comma: 43, Slash: 44, KeyN: 45, KeyM: 46, Period: 47,
  Tab: 48, Space: 49, Backquote: 50, Backspace: 51, Escape: 53,
  MetaLeft: 55, ShiftLeft: 56, CapsLock: 57, AltLeft: 58, ControlLeft: 59,
  ShiftRight: 60, AltRight: 61, ControlRight: 62, MetaRight: 54,
  ArrowLeft: 123, ArrowRight: 124, ArrowDown: 125, ArrowUp: 126,
  Home: 115, End: 119, PageUp: 116, PageDown: 121, Delete: 117,
  F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111,
};

const WIN_VKS = {
  Backspace: 0x08, Tab: 0x09, Enter: 0x0D, ShiftLeft: 0xA0, ShiftRight: 0xA1,
  ControlLeft: 0xA2, ControlRight: 0xA3, AltLeft: 0xA4, AltRight: 0xA5, CapsLock: 0x14,
  Escape: 0x1B, Space: 0x20, PageUp: 0x21, PageDown: 0x22, End: 0x23, Home: 0x24,
  ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28, Delete: 0x2E,
  MetaLeft: 0x5B, MetaRight: 0x5C,
  F1: 0x70, F2: 0x71, F3: 0x72, F4: 0x73, F5: 0x74, F6: 0x75, F7: 0x76, F8: 0x77, F9: 0x78, F10: 0x79, F11: 0x7A, F12: 0x7B,
  Semicolon: 0xBA, Equal: 0xBB, Comma: 0xBC, Minus: 0xBD, Period: 0xBE, Slash: 0xBF, Backquote: 0xC0,
  BracketLeft: 0xDB, Backslash: 0xDC, BracketRight: 0xDD, Quote: 0xDE,
};
for (let i = 0; i <= 9; i++) WIN_VKS['Digit' + i] = 0x30 + i;
for (let i = 0; i < 26; i++) WIN_VKS['Key' + String.fromCharCode(65 + i)] = 0x41 + i;

const DARWIN_WORKER_JXA = `
ObjC.import("CoreGraphics");
ObjC.import("Foundation");
ObjC.import("ApplicationServices");
const stdin = $.NSFileHandle.fileHandleWithStandardInput;
const kcMap = ${JSON.stringify(DARWIN_KEYCODES)};
let buf = "";
function bounds() { const b = $.CGDisplayBounds($.CGMainDisplayID()); return { w: b.size.width, h: b.size.height }; }
function flagsFor(mods) {
  let f = 0;
  if (!mods) return f;
  if (mods.ctrl) f |= $.kCGEventFlagMaskControl;
  if (mods.alt) f |= $.kCGEventFlagMaskAlternate;
  if (mods.shift) f |= $.kCGEventFlagMaskShift;
  if (mods.meta) f |= $.kCGEventFlagMaskCommand;
  return f;
}
function handle(ev) {
  const b = bounds();
  const x = Math.max(0, Math.min(1, Number(ev.x || 0))) * b.w;
  const y = Math.max(0, Math.min(1, Number(ev.y || 0))) * b.h;
  const btn = ev.button === 2 ? "right" : "left";
  if (ev.kind === "move") {
    const type = ev.dragging ? (btn === "right" ? $.kCGEventRightMouseDragged : $.kCGEventLeftMouseDragged) : $.kCGEventMouseMoved;
    const e = $.CGEventCreateMouseEvent(null, type, $.CGPointMake(x, y), btn === "right" ? $.kCGMouseButtonRight : $.kCGMouseButtonLeft);
    $.CGEventPost($.kCGHIDEventTap, e);
  } else if (ev.kind === "down" || ev.kind === "up") {
    const isDown = ev.kind === "down";
    const type = btn === "right" ? (isDown ? $.kCGEventRightMouseDown : $.kCGEventRightMouseUp) : (isDown ? $.kCGEventLeftMouseDown : $.kCGEventLeftMouseUp);
    const e = $.CGEventCreateMouseEvent(null, type, $.CGPointMake(x, y), btn === "right" ? $.kCGMouseButtonRight : $.kCGMouseButtonLeft);
    if (ev.clicks) $.CGEventSetIntegerValueField(e, $.kCGMouseEventClickState, ev.clicks);
    $.CGEventPost($.kCGHIDEventTap, e);
  } else if (ev.kind === "wheel") {
    const dy = Math.max(-120, Math.min(120, Math.round(-Number(ev.dy || 0) / 8)));
    const dx = Math.max(-120, Math.min(120, Math.round(-Number(ev.dx || 0) / 8)));
    const e = $.CGEventCreateScrollWheelEvent(null, $.kCGScrollEventUnitLine, 2, dy, dx);
    $.CGEventPost($.kCGHIDEventTap, e);
  } else if (ev.kind === "key") {
    const kc = kcMap[ev.code];
    if (kc !== undefined) {
      const isDown = ev.action !== "up";
      const e = $.CGEventCreateKeyboardEvent(null, kc, isDown);
      const fl = flagsFor(ev.mods);
      if (fl) $.CGEventSetFlags(e, fl);
      $.CGEventPost($.kCGHIDEventTap, e);
    }
  } else if (ev.kind === "text" && ev.text) {
    const s = String(ev.text).slice(0, 200);
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      const eDown = $.CGEventCreateKeyboardEvent(null, 0, true);
      $.CGEventKeyboardSetUnicodeString(eDown, 1, [ch]);
      $.CGEventPost($.kCGHIDEventTap, eDown);
      const eUp = $.CGEventCreateKeyboardEvent(null, 0, false);
      $.CGEventKeyboardSetUnicodeString(eUp, 1, [ch]);
      $.CGEventPost($.kCGHIDEventTap, eUp);
    }
  }
}
while (true) {
  const data = stdin.availableData;
  if (!data || data.length === 0) break;
  const nsStr = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  buf += ObjC.unwrap(nsStr);
  let idx;
  while ((idx = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    try { handle(JSON.parse(line)); } catch {}
  }
}
`;

const WIN_WORKER_PS = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WebIDERemoteInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
}
"@
$w = [WebIDERemoteInput]::GetSystemMetrics(0)
$h = [WebIDERemoteInput]::GetSystemMetrics(1)
while (($line = [Console]::In.ReadLine()) -ne $null) {
  if (-not $line) { continue }
  try {
    $ev = $line | ConvertFrom-Json
    $x = [int]([Math]::Max(0, [Math]::Min(1, [double]$ev.x)) * $w)
    $y = [int]([Math]::Max(0, [Math]::Min(1, [double]$ev.y)) * $h)
    if ($ev.kind -eq "move") {
      [WebIDERemoteInput]::SetCursorPos($x, $y) | Out-Null
    } elseif ($ev.kind -eq "down") {
      [WebIDERemoteInput]::SetCursorPos($x, $y) | Out-Null
      $f = if ($ev.button -eq 2) { 0x0008 } else { 0x0002 }
      [WebIDERemoteInput]::mouse_event($f, 0, 0, 0, [UIntPtr]::Zero)
    } elseif ($ev.kind -eq "up") {
      [WebIDERemoteInput]::SetCursorPos($x, $y) | Out-Null
      $f = if ($ev.button -eq 2) { 0x0010 } else { 0x0004 }
      [WebIDERemoteInput]::mouse_event($f, 0, 0, 0, [UIntPtr]::Zero)
    } elseif ($ev.kind -eq "wheel") {
      $dy = [int]([Math]::Max(-1200, [Math]::Min(1200, -[double]$ev.dy)))
      [WebIDERemoteInput]::mouse_event(0x0800, 0, 0, $dy, [UIntPtr]::Zero)
    } elseif ($ev.kind -eq "key" -and $ev.vk) {
      $fl = if ($ev.action -eq "up") { 0x0002 } else { 0 }
      [WebIDERemoteInput]::keybd_event([byte]$ev.vk, 0, $fl, [UIntPtr]::Zero)
    }
  } catch {}
}
`;

async function getRemoteInputCaps() {
  if (process.platform === 'darwin') {
    const r = await run('osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("CoreGraphics"); ObjC.import("ApplicationServices"); const b=$.CGDisplayBounds($.CGMainDisplayID()); JSON.stringify({trusted:Boolean($.AXIsProcessTrusted()),w:b.size.width,h:b.size.height});'], { timeoutMs: 5000 }).catch(() => null);
    let parsed = { trusted: false, w: 0, h: 0 };
    if (r?.stdout) { try { parsed = JSON.parse(r.stdout.trim()); } catch {} }
    return {
      ok: true,
      platform: 'darwin',
      supported: true,
      trusted: Boolean(parsed.trusted),
      screen: { w: parsed.w || 0, h: parsed.h || 0 },
      hint: parsed.trusted ? '' : 'Grant Accessibility permission to your Terminal / Companion binary in System Settings → Privacy & Security → Accessibility.',
    };
  }
  if (process.platform === 'win32') {
    return { ok: true, platform: 'win32', supported: true, trusted: true, screen: { w: 0, h: 0 }, hint: '' };
  }
  const hasXdo = (await run('which', ['xdotool'], { timeoutMs: 2000 }).catch(() => null))?.code === 0;
  const hasYdo = !hasXdo && (await run('which', ['ydotool'], { timeoutMs: 2000 }).catch(() => null))?.code === 0;
  const tool = hasXdo ? 'xdotool' : hasYdo ? 'ydotool' : '';
  return {
    ok: true,
    platform: process.platform,
    supported: Boolean(tool),
    trusted: Boolean(tool),
    tool,
    hint: tool ? '' : 'Install xdotool (X11) or ydotool (Wayland) on Linux to enable OS input injection.',
  };
}

function ensureInputWorker() {
  if (remoteInputWorker && !remoteInputWorker.killed && remoteInputWorker.exitCode === null) return remoteInputWorker;
  if (process.platform === 'darwin') {
    const p = spawn('osascript', ['-l', 'JavaScript', '-e', DARWIN_WORKER_JXA], { stdio: ['pipe', 'ignore', 'ignore'] });
    p.on('exit', () => { if (remoteInputWorker === p) remoteInputWorker = null; });
    p.on('error', () => { if (remoteInputWorker === p) remoteInputWorker = null; });
    remoteInputWorker = p;
    return p;
  }
  if (process.platform === 'win32') {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', WIN_WORKER_PS], { stdio: ['pipe', 'ignore', 'ignore'] });
    p.on('exit', () => { if (remoteInputWorker === p) remoteInputWorker = null; });
    p.on('error', () => { if (remoteInputWorker === p) remoteInputWorker = null; });
    remoteInputWorker = p;
    return p;
  }
  return null;
}

async function injectRemoteInput(ev) {
  if (!ev || typeof ev !== 'object') return { ok: false, error: 'Invalid input event' };
  const kind = String(ev.kind || '');
  if (!['move', 'down', 'up', 'wheel', 'key', 'text'].includes(kind)) return { ok: false, error: 'Unknown input kind' };
  const clean = {
    kind,
    x: Math.max(0, Math.min(1, Number(ev.x || 0))),
    y: Math.max(0, Math.min(1, Number(ev.y || 0))),
    button: ev.button === 2 ? 2 : 0,
    dragging: Boolean(ev.dragging),
    clicks: Math.max(0, Math.min(3, Math.floor(Number(ev.clicks || 0)))),
    dx: Math.max(-2000, Math.min(2000, Number(ev.dx || 0))),
    dy: Math.max(-2000, Math.min(2000, Number(ev.dy || 0))),
    code: String(ev.code || '').slice(0, 32),
    action: ev.action === 'up' ? 'up' : 'down',
    mods: (ev.mods && typeof ev.mods === 'object') ? {
      ctrl: Boolean(ev.mods.ctrl), alt: Boolean(ev.mods.alt), shift: Boolean(ev.mods.shift), meta: Boolean(ev.mods.meta),
    } : undefined,
    text: ev.text ? String(ev.text).slice(0, 200) : '',
    vk: WIN_VKS[String(ev.code || '')] || 0,
  };
  if (process.platform === 'darwin' || process.platform === 'win32') {
    const w = ensureInputWorker();
    if (!w || !w.stdin?.writable) return { ok: false, error: 'Input worker unavailable' };
    try { w.stdin.write(JSON.stringify(clean) + '\n'); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  }
  const hasXdo = (await run('which', ['xdotool'], { timeoutMs: 2000 }).catch(() => null))?.code === 0;
  if (!hasXdo) return { ok: false, error: 'xdotool not installed' };
  if (kind === 'down' || kind === 'up') {
    const btn = clean.button === 2 ? '3' : '1';
    await run('xdotool', [kind === 'down' ? 'mousedown' : 'mouseup', btn], { timeoutMs: 2000 }).catch(() => {});
  } else if (kind === 'wheel') {
    const btn = clean.dy > 0 ? '5' : '4';
    await run('xdotool', ['click', btn], { timeoutMs: 2000 }).catch(() => {});
  } else if (kind === 'text' && clean.text) {
    await run('xdotool', ['type', '--', clean.text], { timeoutMs: 3000 }).catch(() => {});
  }
  return { ok: true };
}

async function readOsClipboard() {
  if (process.platform === 'darwin') {
    const r = await run('pbpaste', [], { timeoutMs: 3000 }).catch(() => null);
    return { ok: !!r && r.code === 0, text: (r?.stdout || '').slice(0, 262144) };
  }
  if (process.platform === 'win32') {
    const r = await run('powershell', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], { timeoutMs: 4000 }).catch(() => null);
    return { ok: !!r && r.code === 0, text: (r?.stdout || '').slice(0, 262144) };
  }
  const r = await run('xclip', ['-o', '-selection', 'clipboard'], { timeoutMs: 3000 }).catch(() => null);
  return { ok: !!r && r.code === 0, text: (r?.stdout || '').slice(0, 262144) };
}

async function writeOsClipboard(text) {
  const cmd = process.platform === 'darwin' ? ['pbcopy', []]
    : process.platform === 'win32' ? ['powershell', ['-NoProfile', '-Command', '$input | Set-Clipboard']]
    : ['xclip', ['-selection', 'clipboard']];
  return new Promise(resolve => {
    try {
      const p = spawn(cmd[0], cmd[1], { stdio: ['pipe', 'ignore', 'ignore'] });
      p.on('error', e => resolve({ ok: false, error: e.message }));
      p.on('close', code => resolve({ ok: code === 0 }));
      p.stdin.end(String(text || ''), 'utf8');
    } catch (e) { resolve({ ok: false, error: e.message }); }
  });
}

// ---------- iOS Simulator bridge (macOS + Xcode; --enable-sys-tools or --ios-only) ----------
// Real iOS comes from Apple's own Simulator on the user's Mac (or a cloud Mac such as a GitHub
// macOS runner). Lifecycle and environment go through `xcrun simctl`; live screen, touch and the
// accessibility tree come from a version-pinned open-source helper, serve-sim (Apache-2.0,
// https://github.com/EvanBacon/serve-sim), which stays bound to loopback behind this companion.
const SERVE_SIM_SPEC = 'serve-sim@0.1.50';
const IOS_XCRUN = process.env.WEBIDE_IOS_XCRUN || 'xcrun'; // override for a wrapper or tests
const IOS_HELPER_URL = String(process.env.WEBIDE_IOS_HELPER_URL || '').replace(/\/+$/, ''); // attach to a serve-sim you already run
const IOS_SUPPORTED = process.platform === 'darwin' || !!process.env.WEBIDE_IOS_XCRUN;
const IOS_TMP = path.join(os.tmpdir(), `webide-ios-${process.pid}`);
const IOS_MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
const IOS_JOB_LOG_MAX = 512 * 1024;
const iosHelpers = new Map(); // udid -> { proc, base, log, ready, input }
const iosJobs = new Map(); // id -> { id, kind, status, log, dropped, result, error, startedAt, endedAt, proc }
const iosUploads = new Map(); // id -> { file, name, size, at }
const iosRecordings = new Map(); // udid -> { proc, file, startedAt }
const iosStreams = new Set(); // running `log stream` children
const iosErr = (status, message) => Object.assign(new Error(message), { status });
const iosUdid = v => { const s = String(v || ''); if (!/^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/.test(s)) throw iosErr(400, 'Invalid simulator UDID.'); return s; };
const iosBundle = v => { const s = String(v || ''); if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(s)) throw iosErr(400, 'Invalid bundle identifier.'); return s; };
// simctl parses its own flags, so a free-form operand must never start with "-".
const iosOperand = (v, what) => { const s = String(v ?? ''); if (!s || s.startsWith('-') || /[\0\r\n]/.test(s) || s.length > 8192) throw iosErr(400, `Invalid ${what}.`); return s; };
const iosPick = (v, allowed, what) => { if (!allowed.includes(v)) throw iosErr(400, `Invalid ${what}. Allowed: ${allowed.join(', ')}`); return v; };
const iosTmp = name => { fs.mkdirSync(IOS_TMP, { recursive: true, mode: 0o700 }); return path.join(IOS_TMP, name); };
const iosId = () => crypto.randomBytes(9).toString('hex');

function iosRun(cmd, argv, { timeoutMs = 90000, input = null, env = {}, cwd = ROOT, maxOut = 32 * 1024 * 1024, onData = null, onSpawn = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { cwd, env: { ...process.env, ...env }, shell: false });
    onSpawn?.(child);
    const out = [], err = [];
    let outLen = 0, errLen = 0, settled = false;
    const done = r => { if (settled) return; settled = true; clearTimeout(timer); resolve(r); };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      done({ code: -1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') + '\n[killed: timeout]' });
    }, timeoutMs);
    child.stdout.on('data', d => { onData?.(d); if (outLen < maxOut) { out.push(d); outLen += d.length; } });
    child.stderr.on('data', d => { onData?.(d); if (errLen < maxOut) { err.push(d); errLen += d.length; } });
    child.on('error', e => { if (settled) return; settled = true; clearTimeout(timer); reject(e.code === 'ENOENT' ? iosErr(501, `${cmd} not found. Install Xcode and run: sudo xcode-select -s /Applications/Xcode.app`) : e); });
    child.on('close', code => done({ code: code ?? -1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? undefined);
  });
}
async function simctl(argv, opts = {}) {
  const r = await iosRun(IOS_XCRUN, ['simctl', ...argv], opts);
  if (r.code !== 0 && !opts.allowFail) throw iosErr(502, (r.stderr || r.stdout || `simctl ${argv[0]} failed (${r.code})`).trim().slice(0, 4000));
  return r;
}
async function plistToJson(input, file) {
  const r = await iosRun(IOS_XCRUN === 'xcrun' ? 'plutil' : IOS_XCRUN, [...(IOS_XCRUN === 'xcrun' ? [] : ['plutil']), '-convert', 'json', '-o', '-', file || '-'], { input: file ? null : input, timeoutMs: 15000 });
  if (r.code !== 0) throw iosErr(422, 'Could not parse property list: ' + (r.stderr || r.stdout).trim().slice(0, 400));
  return JSON.parse(r.stdout);
}

// Long operations run as jobs: a proxy or tunnel in front may cut requests after ~100 s.
function iosJob(kind, fn) {
  for (const [id, j] of iosJobs) if (j.endedAt && Date.now() - j.endedAt > 30 * 60 * 1000) iosJobs.delete(id);
  const job = { id: iosId(), kind, status: 'running', log: '', dropped: 0, result: null, error: '', startedAt: Date.now(), endedAt: 0, proc: null, cancelled: false };
  iosJobs.set(job.id, job);
  const say = d => {
    job.log += typeof d === 'string' ? d : d.toString('utf8');
    if (job.log.length > IOS_JOB_LOG_MAX) { const cut = job.log.length - IOS_JOB_LOG_MAX; job.log = job.log.slice(cut); job.dropped += cut; }
  };
  Promise.resolve().then(() => fn(say, job)).then(
    r => { job.result = r ?? {}; job.status = 'done'; },
    e => { job.error = job.cancelled ? 'Cancelled.' : (e.message || String(e)); job.status = 'failed'; },
  ).finally(() => { job.endedAt = Date.now(); job.proc = null; });
  return { job: job.id };
}

// The first simctl call after an Xcode install starts CoreSimulator and can take minutes. Callers share one
// run, and a request that would outlive a tunnel's limit gets null ("still starting") and asks again.
let iosListing = null;
async function iosList() {
  iosListing ||= simctl(['list', '-j'], { timeoutMs: 15 * 60 * 1000 }).then(r => JSON.parse(r.stdout)).finally(() => { iosListing = null; });
  let timer;
  try { return await Promise.race([iosListing, new Promise(r => { timer = setTimeout(r, 45000, null); })]); } finally { clearTimeout(timer); }
}
async function iosDeviceState(udid) {
  const j = JSON.parse((await simctl(['list', 'devices', '-j'], { timeoutMs: 180000 })).stdout);
  for (const list of Object.values(j.devices || {})) for (const d of list) if (d.udid === udid) return d;
  throw iosErr(404, 'Simulator not found.');
}

function iosFindApps(dir, depth = 5) {
  const hits = [];
  const walk = (d, left) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name === '__MACOSX') continue;
      const abs = path.join(d, e.name);
      if (e.name.endsWith('.app')) { if (fs.existsSync(path.join(abs, 'Info.plist'))) hits.push(abs); } else if (left > 0) walk(abs, left - 1);
    }
  };
  walk(dir, depth);
  return hits;
}
async function iosAppInfo(app) {
  const p = await plistToJson(null, path.join(app, 'Info.plist')).catch(() => null);
  if (!p) throw iosErr(422, `Cannot read Info.plist in ${path.basename(app)}.`);
  const exe = path.join(app, p.CFBundleExecutable || path.basename(app, '.app'));
  let archs = [];
  if (fs.existsSync(exe)) {
    const r = await iosRun(IOS_XCRUN, ['lipo', '-archs', exe], { timeoutMs: 15000 }).catch(() => null);
    if (r?.code === 0) archs = r.stdout.trim().split(/\s+/).filter(Boolean);
  }
  return {
    bundleId: p.CFBundleIdentifier || '', name: p.CFBundleDisplayName || p.CFBundleName || path.basename(app, '.app'),
    version: p.CFBundleShortVersionString || '', build: p.CFBundleVersion || '', minOS: p.MinimumOSVersion || '',
    executable: p.CFBundleExecutable || '', platforms: p.CFBundleSupportedPlatforms || [], archs,
    schemes: (p.CFBundleURLTypes || []).flatMap(t => t.CFBundleURLSchemes || []),
  };
}
async function iosInstallApp(udid, app, say) {
  const info = await iosAppInfo(app);
  if (info.platforms.length && !info.platforms.includes('iPhoneSimulator')) {
    throw iosErr(422, `${info.name} is a device build (${info.platforms.join(', ')}; ${info.archs.join('/') || 'arm64'}). Apple's Simulator only runs builds made for the iphonesimulator SDK. Rebuild with: xcodebuild -sdk iphonesimulator -configuration Debug build`);
  }
  say(`Installing ${info.bundleId} ${info.version} (${info.build}) [${info.archs.join(' ')}]\n`);
  await simctl(['install', udid, app], { timeoutMs: 10 * 60 * 1000 });
  say('Installed.\n');
  return info;
}
const iosTakeUpload = id => {
  const up = iosUploads.get(String(id || ''));
  if (!up) throw iosErr(404, 'Upload not found or expired. Upload the file again.');
  iosUploads.delete(up.id);
  return up;
};

function iosHelperRequest(helper, method, pathname, { body = null, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(helper.base + pathname);
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const rq = http.request(u, { method, headers: { ...(data && { 'content-type': 'application/json', 'content-length': data.length }) }, timeout: timeoutMs }, rs => {
      const chunks = [];
      rs.on('data', c => chunks.push(c));
      rs.on('end', () => resolve({ status: rs.statusCode, type: rs.headers['content-type'] || '', body: Buffer.concat(chunks) }));
      rs.on('error', reject);
    });
    rq.on('timeout', () => rq.destroy(iosErr(504, 'Simulator helper timed out.')));
    rq.on('error', reject);
    rq.end(data);
  });
}
function iosFreePort() {
  return new Promise((resolve, reject) => {
    const s = http.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}
async function iosHelper(udid) {
  const cur = iosHelpers.get(udid);
  if (cur) return cur.ready;
  const h = { udid, proc: null, base: IOS_HELPER_URL, log: '', ready: null, sock: null, sockOpening: null, queue: Promise.resolve(), dead: false };
  iosHelpers.set(udid, h);
  h.ready = (async () => {
    if ((await iosDeviceState(udid)).state !== 'Booted') throw iosErr(409, 'Boot the simulator first.');
    if (!h.base) {
      if (Number(process.versions.node.split('.')[0]) < 20) throw iosErr(501, `Live screen needs Node.js 20 or newer (found ${process.version}).`);
      const port = await iosFreePort();
      const env = { ...process.env };
      delete env.SERVE_SIM_AUTH_TOKEN; delete env.WEBIDE_COMPANION_TOKEN;
      // Own process group, so npx and the helper it starts are stopped together.
      h.proc = spawn('npx', ['-y', SERVE_SIM_SPEC, udid, '--port', String(port), '--codec', 'mjpeg'], { cwd: os.tmpdir(), env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const note = d => { h.log = (h.log + d.toString('utf8')).slice(-8000); };
      h.proc.stdout.on('data', note); h.proc.stderr.on('data', note);
      h.proc.on('error', e => { h.dead = true; h.log += '\n' + e.message; });
      h.proc.on('exit', () => { h.dead = true; h.sock?.destroy(); if (iosHelpers.get(udid) === h) iosHelpers.delete(udid); });
      h.base = `http://127.0.0.1:${port}`;
    }
    for (const until = Date.now() + 180000; Date.now() < until;) {
      if (h.dead) break;
      const r = await iosHelperRequest(h, 'GET', `/helper/${udid}/config`, { timeoutMs: 5000 }).catch(() => null);
      if (r?.status === 200) { try { if (JSON.parse(r.body).width > 0) return h; } catch {} }
      await new Promise(r2 => setTimeout(r2, 500));
    }
    throw iosErr(502, `Could not start the live screen helper (${SERVE_SIM_SPEC}).\n${h.log.slice(-1500)}`);
  })();
  h.ready.catch(() => iosStopHelper(udid, h));
  return h.ready;
}
function iosStopHelper(udid, only = null) {
  const h = iosHelpers.get(udid) || only;
  if (!h || (only && h !== only)) return;
  if (iosHelpers.get(udid) === h) iosHelpers.delete(udid);
  h.dead = true;
  h.sock?.destroy();
  if (h.proc?.pid) { try { process.kill(-h.proc.pid, 'SIGTERM'); } catch { try { h.proc.kill('SIGTERM'); } catch {} } }
}

// Input channel: one client WebSocket per helper; frames are [tag][JSON] (serve-sim HID protocol).
function iosInputSocket(h) {
  if (h.sock && !h.sock.destroyed) return Promise.resolve(h.sock);
  return (h.sockOpening ||= new Promise((resolve, reject) => {
    const rq = http.request(new URL(`${h.base}/helper/${h.udid}/ws`), {
      headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': crypto.randomBytes(16).toString('base64') }, timeout: 10000,
    });
    rq.on('upgrade', (_rs, sock) => {
      sock.setNoDelay(true); sock.setTimeout(0);
      sock.on('data', () => {}); // config pushes and pings are not needed; every frame we send is short
      const drop = () => { if (h.sock === sock) h.sock = null; sock.destroy(); };
      sock.on('error', drop); sock.on('close', drop); sock.on('end', drop);
      h.sock = sock;
      resolve(sock);
    });
    rq.on('response', rs => { rs.resume(); reject(iosErr(502, `Simulator input channel refused (HTTP ${rs.statusCode}).`)); });
    rq.on('timeout', () => rq.destroy(iosErr(504, 'Simulator input channel timed out.')));
    rq.on('error', reject);
    rq.end();
  }).finally(() => { h.sockOpening = null; }));
}
function iosWsFrame(tag, obj) {
  const payload = Buffer.concat([Buffer.from([tag]), Buffer.from(obj ? JSON.stringify(obj) : '')]);
  const mask = crypto.randomBytes(4), len = payload.length;
  const head = len < 126 ? Buffer.from([0x82, 0x80 | len]) : Buffer.from([0x82, 0x80 | 126, len >> 8, len & 255]);
  for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
  return Buffer.concat([head, mask, payload]);
}
const iosUnit = v => { const n = Number(v); if (!Number.isFinite(n)) throw iosErr(400, 'Touch coordinates must be numbers.'); return Math.min(1, Math.max(0, n)); };
const IOS_PHASES = ['begin', 'move', 'end'];
const IOS_BUTTONS = { home: {}, app_switcher: {}, lock: {}, siri: {}, 'volume-up': { page: 12, usage: 233 }, 'volume-down': { page: 12, usage: 234 }, action: { page: 11, usage: 45 } };
const IOS_ORIENTATIONS = ['portrait', 'portrait_upside_down', 'landscape_left', 'landscape_right'];
const IOS_SHIFTED = { '!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', _: '-', '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '~': '`', '<': ',', '>': '.', '?': '/' };
const IOS_KEYS = (() => {
  const m = { '\n': 40, '\t': 43, ' ': 44, '-': 45, '=': 46, '[': 47, ']': 48, '\\': 49, ';': 51, "'": 52, '`': 53, ',': 54, '.': 55, '/': 56, 0: 39 };
  for (let i = 0; i < 26; i++) m[String.fromCharCode(97 + i)] = 4 + i;
  for (let i = 1; i <= 9; i++) m[i] = 29 + i;
  return m;
})();
function iosInputFrames(e) {
  const F = (tag, obj) => ({ frame: iosWsFrame(tag, obj) });
  switch (e?.k) {
    case 'touch': return [F(0x03, { type: iosPick(e.type, IOS_PHASES, 'touch phase'), x: iosUnit(e.x), y: iosUnit(e.y), ...(e.edge ? { edge: iosPick(Number(e.edge), [1, 2, 3, 4], 'edge') } : {}) })];
    case 'pinch': return [F(0x05, { type: iosPick(e.type, IOS_PHASES, 'touch phase'), x1: iosUnit(e.x1), y1: iosUnit(e.y1), x2: iosUnit(e.x2), y2: iosUnit(e.y2) })];
    case 'button': return [F(0x04, { button: iosPick(e.button, Object.keys(IOS_BUTTONS), 'button'), ...IOS_BUTTONS[e.button] })];
    case 'key': {
      const usage = Number(e.usage);
      if (!Number.isInteger(usage) || usage < 1 || usage > 0xe7) throw iosErr(400, 'Invalid key usage.');
      return [F(0x06, { type: iosPick(e.type, ['down', 'up'], 'key phase'), usage })];
    }
    case 'rotate': return [F(0x07, { orientation: iosPick(e.orientation, IOS_ORIENTATIONS, 'orientation') })];
    case 'memoryWarning': return [F(0x09)];
    case 'keyboard': return [F(0x0c)];
    case 'wait': return [{ wait: Math.min(3000, Math.max(0, Number(e.ms) || 0)) }];
    case 'text': {
      const out = [];
      for (const ch of String(e.text ?? '').slice(0, 2000)) {
        const base = IOS_SHIFTED[ch] ?? (/[A-Z]/.test(ch) ? ch.toLowerCase() : ch), usage = IOS_KEYS[base];
        if (!usage) throw iosErr(400, 'Text has characters outside the US keyboard; use paste.');
        const shift = base !== ch;
        if (shift) out.push(F(0x06, { type: 'down', usage: 0xe1 }));
        out.push(F(0x06, { type: 'down', usage }), F(0x06, { type: 'up', usage }));
        if (shift) out.push(F(0x06, { type: 'up', usage: 0xe1 }));
        out.push({ wait: 25 });
      }
      return out;
    }
    default: throw iosErr(400, 'Unknown input event.');
  }
}
async function iosSendInput(udid, events) {
  if (!Array.isArray(events) || events.length > 500) throw iosErr(400, 'events must be an array (max 500).');
  const steps = events.flatMap(iosInputFrames); // validate everything before sending anything
  if (steps.reduce((n, s) => n + (s.wait || 0), 0) > 60000) throw iosErr(400, 'Input sequence is too long.');
  const h = await iosHelper(udid);
  const work = h.queue.then(async () => {
    for (const s of steps) {
      if (s.wait != null) { await new Promise(r => setTimeout(r, s.wait)); continue; }
      (await iosInputSocket(h)).write(s.frame);
    }
  });
  h.queue = work.catch(() => {});
  await work;
  return { ok: true, sent: steps.length };
}

function iosParseCrash(file, withText) {
  const raw = fs.readFileSync(file, 'utf8');
  const nl = raw.indexOf('\n');
  let head = {}, body = {};
  try { head = JSON.parse(raw.slice(0, nl)); } catch {}
  try { body = JSON.parse(raw.slice(nl + 1)); } catch {}
  const thr = body.threads?.[body.faultingThread];
  const images = body.usedImages || [];
  return {
    file: path.basename(file), time: fs.statSync(file).mtimeMs, app: head.app_name || body.procName || '', bundleId: head.bundleID || body.bundleInfo?.CFBundleIdentifier || '',
    version: head.app_version || '', simulator: /CoreSimulator/.test(body.procPath || '') || /CoreSimulator/.test(raw.slice(0, 20000)),
    exception: [body.exception?.type, body.exception?.signal].filter(Boolean).join(' / '), reason: body.termination?.indicator || (body.asi ? Object.values(body.asi).flat().join(' ') : ''),
    frames: (thr?.frames || []).slice(0, 25).map((f, i) => `${i} ${images[f.imageIndex]?.name || '?'} ${f.symbol ? `${f.symbol} + ${f.symbolLocation ?? 0}` : `+ ${f.imageOffset ?? 0}`}${f.sourceFile ? ` (${f.sourceFile}:${f.sourceLine})` : ''}`),
    ...(withText && { text: raw.slice(0, 1024 * 1024) }),
  };
}

const IOS_PRIVACY = ['all', 'calendar', 'contacts-limited', 'contacts', 'location', 'location-always', 'photos-add', 'photos', 'media-library', 'microphone', 'motion', 'reminders', 'siri'];
const IOS_TEXT_SIZES = ['extra-small', 'small', 'medium', 'large', 'extra-large', 'extra-extra-large', 'extra-extra-extra-large', 'accessibility-medium', 'accessibility-large', 'accessibility-extra-large', 'accessibility-extra-extra-large', 'accessibility-extra-extra-extra-large'];
const iosCoord = p => {
  const lat = Number(p?.lat), lon = Number(p?.lon);
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw iosErr(400, 'Invalid latitude or longitude.');
  return `${lat},${lon}`;
};

async function handleIosRoute(u, req, res) {
  if (!ENABLE_IOS) return sendJson(res, 403, { error: 'iOS Simulator tools disabled. Restart companion with --enable-sys-tools.' });
  const op = u.pathname.slice('/sys/ios/'.length), q = u.searchParams;
  const GET = req.method === 'GET', POST = req.method === 'POST';
  if (op === 'status' && GET) {
    const st = { supported: IOS_SUPPORTED, platform: process.platform, arch: process.arch, node: process.version, helper: SERVE_SIM_SPEC, helpers: [...iosHelpers.keys()], recording: [...iosRecordings.keys()], xcode: '', sdk: '', reason: '' };
    if (!IOS_SUPPORTED) st.reason = 'iOS Simulator needs macOS with Xcode.';
    else {
      const r = await iosRun(IOS_XCRUN === 'xcrun' ? 'xcodebuild' : IOS_XCRUN, [...(IOS_XCRUN === 'xcrun' ? [] : ['xcodebuild']), '-version'], { timeoutMs: 30000 }).catch(e => ({ code: 1, stdout: '', stderr: e.message }));
      if (r.code === 0) {
        st.xcode = r.stdout.trim().replace(/\n/g, ' · ');
        const sdk = await iosRun(IOS_XCRUN, ['--sdk', 'iphonesimulator', '--show-sdk-version'], { timeoutMs: 30000 }).catch(() => null);
        st.sdk = sdk?.code === 0 ? sdk.stdout.trim() : '';
      }
      else { st.supported = false; st.reason = (r.stderr || 'Xcode is not installed.').trim().slice(0, 600); }
    }
    return sendJson(res, 200, st);
  }
  if (!IOS_SUPPORTED) return sendJson(res, 501, { error: 'iOS Simulator needs macOS with Xcode.' });

  if (op === 'job' && GET) {
    const j = iosJobs.get(q.get('id') || '');
    if (!j) throw iosErr(404, 'Job not found.');
    j.polledAt = Date.now();
    const from = Math.max(0, (Number(q.get('since')) || 0) - j.dropped);
    return sendJson(res, 200, { id: j.id, kind: j.kind, status: j.status, log: j.log.slice(from), next: j.dropped + j.log.length, result: j.result, error: j.error, ms: (j.endedAt || Date.now()) - j.startedAt });
  }
  if (op === 'job/cancel' && POST) {
    const j = iosJobs.get(String((await readJson(req)).id || ''));
    if (!j) throw iosErr(404, 'Job not found.');
    j.cancelled = true;
    try { j.proc?.kill('SIGINT'); } catch {}
    return sendJson(res, 200, { ok: true });
  }
  if (op === 'devices' && GET) {
    const j = await iosList();
    if (!j) return sendJson(res, 200, { pending: true, devices: [], runtimes: [], types: [] });
    const isIos = r => (r.platform ? r.platform === 'iOS' : /\.iOS-/.test(r.identifier));
    const runtimes = (j.runtimes || []).filter(r => r.isAvailable && isIos(r)).map(r => ({ id: r.identifier, name: r.name, version: r.version, types: (r.supportedDeviceTypes || []).map(t => t.identifier) }));
    const names = new Map(runtimes.map(r => [r.id, r]));
    const devices = Object.entries(j.devices || {}).filter(([rt]) => names.has(rt)).flatMap(([rt, list]) => list.filter(d => d.isAvailable !== false)
      .map(d => ({ udid: d.udid, name: d.name, state: d.state, runtime: names.get(rt).name, version: names.get(rt).version, type: d.deviceTypeIdentifier || '' })));
    const types = (j.devicetypes || []).filter(t => /iPhone|iPad/.test(t.name)).map(t => ({ id: t.identifier, name: t.name }));
    return sendJson(res, 200, { devices, runtimes, types });
  }
  if (op === 'create' && POST) {
    const b = await readJson(req);
    const r = await simctl(['create', iosOperand(b.name, 'name').slice(0, 80), iosOperand(b.type, 'device type'), iosOperand(b.runtime, 'runtime')]);
    return sendJson(res, 200, { udid: r.stdout.trim() });
  }
  if (op === 'upload' && POST) {
    // Chunked: tunnels cap request size. `id` is empty for the first chunk.
    for (const [k, v] of iosUploads) if (Date.now() - v.at > 60 * 60 * 1000) { iosUploads.delete(k); fs.rmSync(v.file, { force: true }); }
    let up = iosUploads.get(q.get('id') || '');
    if (!up) {
      if (q.get('id')) throw iosErr(404, 'Upload not found or expired.');
      const ext = (/\.(tar\.gz|[A-Za-z0-9]{1,8})$/.exec(q.get('name') || '') || [''])[0].toLowerCase(), id = iosId();
      up = { id, file: iosTmp(`up-${id}${ext}`), name: q.get('name') || '', ext, size: 0, at: 0 };
      fs.writeFileSync(up.file, '', { mode: 0o600 });
      iosUploads.set(id, up);
    }
    if (Number(q.get('offset') || 0) !== up.size) throw iosErr(409, `Expected offset ${up.size}.`);
    const chunk = await readBody(req);
    if (up.size + chunk.length > IOS_MAX_UPLOAD) throw iosErr(413, 'File too large (2 GB).');
    fs.appendFileSync(up.file, chunk);
    up.size += chunk.length; up.at = Date.now();
    return sendJson(res, 200, { id: up.id, size: up.size });
  }
  if (op === 'crashes' && GET) {
    const dir = path.join(os.homedir(), 'Library', 'Logs', 'DiagnosticReports'), since = Number(q.get('since')) || 0;
    const want = q.get('bundle') || '', one = q.get('file') || '';
    if (one) {
      if (!/^[^/\\]+\.ips$/.test(one)) throw iosErr(400, 'Invalid report name.');
      return sendJson(res, 200, iosParseCrash(path.join(dir, one), true));
    }
    let names = [];
    try { names = fs.readdirSync(dir).filter(n => n.endsWith('.ips')); } catch {}
    const list = names.map(n => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).filter(x => x.t >= since).sort((a, b) => b.t - a.t).slice(0, 60)
      .map(x => { try { return iosParseCrash(path.join(dir, x.n), false); } catch { return null; } })
      .filter(c => c && c.simulator && (!want || c.bundleId === want));
    return sendJson(res, 200, { crashes: list });
  }
  if (op === 'xcode' && POST) {
    const b = await readJson(req);
    const action = iosPick(b.action, ['build', 'test', 'list'], 'action');
    const proj = safePath(iosOperand(b.path, 'project path')), ext = path.extname(proj);
    if (!fs.existsSync(proj)) throw iosErr(404, 'Project not found under the companion root.');
    const src = { '.xcworkspace': ['-workspace', proj], '.xcodeproj': ['-project', proj], '.xctestrun': ['-xctestrun', proj] }[ext];
    if (!src) throw iosErr(400, 'Path must end with .xcworkspace, .xcodeproj or .xctestrun.');
    const xc = (argv, o) => iosRun(IOS_XCRUN, ['xcodebuild', ...argv], { cwd: path.dirname(proj), ...o });
    if (action === 'list') {
      const r = await xc([...src, '-list', '-json'], { timeoutMs: 90000 });
      if (r.code !== 0) throw iosErr(502, r.stderr.trim().slice(0, 2000));
      const j = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
      return sendJson(res, 200, { schemes: (j.workspace || j.project || {}).schemes || [] });
    }
    const udid = iosUdid(b.udid);
    if (ext !== '.xctestrun') src.push('-scheme', iosOperand(b.scheme, 'scheme'));
    if (ext === '.xctestrun' && action === 'build') throw iosErr(400, 'A .xctestrun file can only be tested.');
    const only = (Array.isArray(b.only) ? b.only : []).filter(Boolean).map(t => '-only-testing:' + iosOperand(t, 'test id'));
    return sendJson(res, 200, iosJob('xcode-' + action, async (say, job) => {
      const work = iosTmp('xc-' + job.id), dd = path.join(work, 'dd'), bundle = path.join(work, 'r.xcresult');
      fs.mkdirSync(work, { recursive: true });
      try {
        const verb = action === 'build' ? ['build'] : ext === '.xctestrun' ? ['test-without-building'] : ['test'];
        const argv = [...verb, ...src, '-destination', `id=${udid}`, '-derivedDataPath', dd, ...(action === 'test' ? ['-resultBundlePath', bundle, ...only] : []), 'CODE_SIGNING_ALLOWED=NO'];
        const r = await xc(argv, { timeoutMs: 60 * 60 * 1000, onData: say, maxOut: 64 * 1024, onSpawn: c => { job.proc = c; } });
        if (action === 'build') {
          if (r.code !== 0) throw iosErr(502, `xcodebuild failed (${r.code}).`);
          const prod = path.join(dd, 'Build', 'Products');
          const app = iosFindApps(prod, 2).find(a => /-iphonesimulator$/.test(path.basename(path.dirname(a))) && !/-Runner\.app$/.test(a));
          if (!app) throw iosErr(502, 'Build succeeded but produced no .app for the simulator.');
          return { app: await iosInstallApp(udid, app, say) };
        }
        let summary = null;
        const s = await iosRun(IOS_XCRUN, ['xcresulttool', 'get', 'test-results', 'summary', '--path', bundle], { timeoutMs: 60000 }).catch(() => null);
        if (s?.code === 0) { try { summary = JSON.parse(s.stdout); } catch {} }
        if (r.code !== 0 && !summary) throw iosErr(502, `xcodebuild test failed (${r.code}).`);
        return { passed: r.code === 0, summary };
      } finally { fs.rmSync(work, { recursive: true, force: true }); }
    }));
  }

  // ---- everything below targets one simulator ----
  const b = POST ? await readJson(req) : {};
  const udid = iosUdid(POST ? b.udid : q.get('udid'));
  if (GET) {
    if (op === 'apps') {
      const j = await plistToJson((await simctl(['listapps', udid])).stdout);
      const apps = Object.entries(j).map(([id, a]) => ({ bundleId: id, name: a.CFBundleDisplayName || a.CFBundleName || id, version: a.CFBundleShortVersionString || a.CFBundleVersion || '', executable: a.CFBundleExecutable || '', user: a.ApplicationType === 'User' }));
      return sendJson(res, 200, { apps: apps.sort((x, y) => (y.user - x.user) || x.name.localeCompare(y.name)) });
    }
    if (op === 'running') {
      const bundle = iosBundle(q.get('bundle'));
      const r = await simctl(['spawn', udid, 'launchctl', 'list'], { timeoutMs: 60000 });
      const row = r.stdout.split('\n').map(l => l.trim().split(/\s+/)).find(c => c[2]?.startsWith(`UIKitApplication:${bundle}[`) && /^\d+$/.test(c[0]));
      return sendJson(res, 200, { running: !!row, pid: row ? Number(row[0]) : 0 });
    }
    if (op === 'screenshot') {
      const file = iosTmp(`shot-${iosId()}.png`);
      try {
        await simctl(['io', udid, 'screenshot', '--type=png', file], { timeoutMs: 40000 });
        const png = fs.readFileSync(file);
        res.writeHead(200, { 'content-type': 'image/png', 'content-length': png.length, 'cache-control': 'no-store' });
        return res.end(png);
      } finally { fs.rmSync(file, { force: true }); }
    }
    if (op === 'config' || op === 'ax') {
      const h = await iosHelper(udid);
      const target = `/helper/${udid}/` + (op === 'ax' ? `ax/snapshot${q.get('all') === '1' ? '?all=1' : ''}` : 'config');
      let r = await iosHelperRequest(h, 'GET', target);
      // iOS accessibility answers 503 for up to a minute after the first connection, and briefly while an app starts.
      for (const until = Date.now() + (h.axReady ? 5000 : 60000); op === 'ax' && r.status === 503 && Date.now() < until && !res.destroyed;) {
        await new Promise(r2 => setTimeout(r2, 700));
        r = await iosHelperRequest(h, 'GET', target);
      }
      if (op === 'ax' && r.status === 200) h.axReady = true;
      res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(r.body);
    }
    if (op === 'stream') {
      const h = await iosHelper(udid);
      const up = http.get(new URL(`${h.base}/helper/${udid}/stream.mjpeg`), rs => {
        if (rs.statusCode !== 200) { rs.resume(); return sendJson(res, 502, { error: `Live screen unavailable (HTTP ${rs.statusCode}).` }); }
        res.writeHead(200, { 'content-type': rs.headers['content-type'] || 'multipart/x-mixed-replace; boundary=frame', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
        rs.pipe(res);
        rs.on('error', () => res.destroy());
      });
      up.on('error', e => { if (!res.headersSent) sendJson(res, 502, { error: e.message }); else res.destroy(); });
      res.on('close', () => up.destroy());
      return;
    }
    if (op === 'pasteboard') return sendJson(res, 200, { text: (await simctl(['pbpaste', udid])).stdout });
    if (op === 'files') {
      const root = fs.realpathSync((await simctl(['get_app_container', udid, iosBundle(q.get('bundle')), 'data'])).stdout.trim());
      const abs = path.resolve(root, '.' + path.sep + (q.get('path') || ''));
      const real = fs.existsSync(abs) ? fs.realpathSync(abs) : '';
      if (!real) throw iosErr(404, 'Not found.');
      if (real !== root && !real.startsWith(root + path.sep)) throw iosErr(403, 'Path escapes the app container.');
      const st = fs.statSync(real);
      if (st.isDirectory()) {
        const entries = fs.readdirSync(real, { withFileTypes: true }).map(e => { let size = 0; try { size = fs.statSync(path.join(real, e.name)).size; } catch {} return { name: e.name, dir: e.isDirectory(), size }; });
        return sendJson(res, 200, { entries: entries.sort((x, y) => (y.dir - x.dir) || x.name.localeCompare(y.name)) });
      }
      if (st.size > 50 * 1024 * 1024) throw iosErr(413, 'File too large (50 MB).');
      const data = fs.readFileSync(real);
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length, 'cache-control': 'no-store' });
      return res.end(data);
    }
  }
  if (POST) {
    const ok = extra => sendJson(res, 200, { ok: true, ...extra });
    switch (op) {
      case 'boot': return sendJson(res, 200, iosJob('boot', async (say, job) => {
        const t = Date.now();
        const r = await simctl(['boot', udid], { allowFail: true, timeoutMs: 120000 });
        if (r.code !== 0 && !/current state: Booted/i.test(r.stderr)) throw iosErr(502, r.stderr.trim());
        await simctl(['bootstatus', udid, '-b'], { timeoutMs: 10 * 60 * 1000, onData: say, onSpawn: c => { job.proc = c; } });
        return { ms: Date.now() - t };
      }));
      case 'shutdown': iosStopHelper(udid); { const r = await simctl(['shutdown', udid], { allowFail: true }); if (r.code !== 0 && !/current state: Shutdown/i.test(r.stderr)) throw iosErr(502, r.stderr.trim()); } return ok();
      case 'erase': iosStopHelper(udid); await simctl(['shutdown', udid], { allowFail: true }); await simctl(['erase', udid], { timeoutMs: 120000 }); return ok();
      case 'delete': iosStopHelper(udid); await simctl(['shutdown', udid], { allowFail: true }); await simctl(['delete', udid], { timeoutMs: 120000 }); return ok();
      case 'screen': return sendJson(res, 200, iosJob('screen', async say => { say(`Starting ${SERVE_SIM_SPEC}…\n`); await iosHelper(udid); return {}; }));
      case 'install': {
        const up = iosTakeUpload(b.upload);
        return sendJson(res, 200, iosJob('install', async say => {
          const dir = iosTmp('x-' + up.id);
          try {
            fs.mkdirSync(dir, { recursive: true });
            const r = /gz$/.test(up.ext) ? await iosRun('tar', ['-xzf', up.file, '-C', dir], { timeoutMs: 300000 })
              : await iosRun(process.platform === 'darwin' ? 'ditto' : 'unzip', process.platform === 'darwin' ? ['-x', '-k', up.file, dir] : ['-q', up.file, '-d', dir], { timeoutMs: 300000 });
            if (r.code !== 0) throw iosErr(422, 'Could not unpack the archive: ' + r.stderr.trim().slice(0, 500));
            const app = iosFindApps(dir)[0];
            if (!app) throw iosErr(422, 'No .app bundle found. Upload an .ipa, or a .zip / .tar.gz of the .app folder.');
            return await iosInstallApp(udid, app, say);
          } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(up.file, { force: true }); }
        }));
      }
      case 'uninstall': await simctl(['uninstall', udid, iosBundle(b.bundle)]); return ok();
      case 'launch': {
        const argv = (Array.isArray(b.args) ? b.args : []).map(String).slice(0, 50);
        const env = {};
        for (const [k, v] of Object.entries(b.env || {})) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) env['SIMCTL_CHILD_' + k] = String(v);
        const cmd = ['launch', ...(b.keep ? [] : ['--terminate-running-process']), udid, iosBundle(b.bundle), ...argv];
        return sendJson(res, 200, iosJob('launch', async () => { // the first launch after a fresh boot can take minutes
          const t = Date.now(), r = await simctl(cmd, { env, timeoutMs: 5 * 60 * 1000 });
          return { pid: Number((/:\s*(\d+)\s*$/.exec(r.stdout) || [])[1]) || 0, ms: Date.now() - t };
        }));
      }
      case 'terminate': await simctl(['terminate', udid, iosBundle(b.bundle)], { allowFail: true }); return ok();
      case 'logs': {
        // Polled as a job: tunnels hold back slow-trickling streams. Stops when nobody has asked for a minute.
        const level = iosPick(b.level || 'info', ['default', 'info', 'debug'], 'log level'), proc = String(b.process || '');
        if (/["\\\r\n]/.test(proc)) throw iosErr(400, 'Invalid process name.');
        return sendJson(res, 200, iosJob('logs', (say, job) => new Promise((resolve, reject) => {
          const child = job.proc = spawn(IOS_XCRUN, ['simctl', 'spawn', udid, 'log', 'stream', '--style', 'ndjson', '--level', level, ...(proc ? ['--predicate', `process == "${proc}"`] : [])], { stdio: ['ignore', 'pipe', 'ignore'] });
          iosStreams.add(child);
          const idle = setInterval(() => { if (Date.now() - (job.polledAt || job.startedAt) > 60000) child.kill('SIGTERM'); }, 5000);
          child.stdout.setEncoding('utf8').on('data', say);
          child.on('error', reject);
          child.on('close', () => { clearInterval(idle); iosStreams.delete(child); resolve(); });
        })));
      }
      case 'openurl': {
        const url = iosOperand(b.url, 'URL').trim();
        if (!/^[a-z][a-z0-9+.-]*:/i.test(url) || /^(file|javascript|data):/i.test(url)) throw iosErr(400, 'URL needs a scheme such as https:// or myapp://');
        await simctl(['openurl', udid, url], { timeoutMs: 60000 }); return ok();
      }
      case 'push': {
        const payload = b.payload && typeof b.payload === 'object' ? b.payload : null;
        if (!payload?.aps) throw iosErr(400, 'Push payload must be JSON with an "aps" key.');
        await simctl(['push', udid, iosBundle(b.bundle), '-'], { input: JSON.stringify(payload) }); return ok();
      }
      case 'location': {
        if (b.clear) await simctl(['location', udid, 'clear']);
        else if (Array.isArray(b.route)) {
          if (b.route.length < 2 || b.route.length > 500) throw iosErr(400, 'A route needs 2 to 500 points.');
          const speed = Math.min(500, Math.max(0.1, Number(b.speed) || 15));
          await simctl(['location', udid, 'start', `--speed=${speed}`, ...b.route.map(iosCoord)]);
        } else await simctl(['location', udid, 'set', iosCoord(b)]);
        return ok();
      }
      case 'privacy': await simctl(['privacy', udid, iosPick(b.action, ['grant', 'revoke', 'reset'], 'action'), iosPick(b.service, IOS_PRIVACY, 'service'), ...(b.bundle ? [iosBundle(b.bundle)] : [])]); return ok();
      case 'ui': {
        if (b.appearance) await simctl(['ui', udid, 'appearance', iosPick(b.appearance, ['light', 'dark'], 'appearance')]);
        if (b.textSize) await simctl(['ui', udid, 'content_size', iosPick(b.textSize, IOS_TEXT_SIZES, 'text size')]);
        if (b.contrast) await simctl(['ui', udid, 'increase_contrast', iosPick(b.contrast, ['enabled', 'disabled'], 'contrast')]);
        return ok();
      }
      case 'statusbar': {
        if (b.clear) await simctl(['status_bar', udid, 'clear']);
        else {
          const level = Math.min(100, Math.max(0, Math.round(Number(b.battery ?? 100))));
          const bars = Math.min(3, Math.max(0, Math.round(Number(b.wifi ?? 3))));
          await simctl(['status_bar', udid, 'override', '--time', iosOperand(b.time || '9:41', 'time').slice(0, 40), '--batteryState', iosPick(b.batteryState || 'charged', ['charging', 'charged', 'discharging'], 'battery state'), '--batteryLevel', String(level),
            '--dataNetwork', iosPick(b.network || 'wifi', ['wifi', '3g', '4g', 'lte', 'lte-a', 'lte+', '5g', '5g+', '5g-uwb', '5g-uc', 'hide'], 'network'), '--wifiMode', 'active', '--wifiBars', String(bars), '--cellularMode', 'active', '--cellularBars', '4']);
        }
        return ok();
      }
      case 'pasteboard': await simctl(['pbcopy', udid], { input: String(b.text ?? '').slice(0, 262144) }); return ok();
      case 'addmedia': {
        const up = iosTakeUpload(b.upload);
        try { await simctl(['addmedia', udid, up.file], { timeoutMs: 120000 }); } finally { fs.rmSync(up.file, { force: true }); }
        return ok();
      }
      case 'keychain-reset': await simctl(['keychain', udid, 'reset']); return ok();
      case 'notify': {
        const post = (name, set) => simctl(['spawn', udid, 'notifyutil', ...(set == null ? [] : ['-s', name, String(set)]), '-p', name]);
        const what = iosPick(b.event, ['shake', 'biometric-enroll', 'biometric-unenroll', 'biometric-match', 'biometric-fail'], 'event');
        if (what === 'shake') await post('com.apple.UIKit.SimulatorShake');
        else if (what === 'biometric-enroll') await post('com.apple.BiometricKit.enrollmentChanged', 1);
        else if (what === 'biometric-unenroll') await post('com.apple.BiometricKit.enrollmentChanged', 0);
        else for (const kind of ['pearl', 'fingerTouch']) await post(`com.apple.BiometricKit_Sim.${kind}.${what === 'biometric-match' ? 'match' : 'nomatch'}`);
        return ok();
      }
      case 'input': return sendJson(res, 200, await iosSendInput(udid, b.events));
      case 'ax/act': {
        const h = await iosHelper(udid);
        const r = await iosHelperRequest(h, 'POST', `/helper/${udid}/ax/act`, { body: { ref: String(b.ref || ''), action: b.action === 'longpress' ? 'longpress' : 'tap' } });
        res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8' });
        return res.end(r.body);
      }
      case 'record/start': {
        if (iosRecordings.has(udid)) throw iosErr(409, 'Already recording.');
        const file = iosTmp(`rec-${iosId()}.mp4`);
        const proc = spawn(IOS_XCRUN, ['simctl', 'io', udid, 'recordVideo', '--codec=h264', '--force', file], { stdio: 'ignore' });
        const rec = { proc, file, startedAt: Date.now(), closed: new Promise(r => { proc.on('close', r); proc.on('error', r); }) };
        iosRecordings.set(udid, rec);
        return ok();
      }
      case 'record/stop': {
        const rec = iosRecordings.get(udid);
        if (!rec) throw iosErr(409, 'Not recording.');
        iosRecordings.delete(udid);
        try {
          rec.proc.kill('SIGINT'); // simctl finalizes the MP4 on SIGINT
          await Promise.race([rec.closed, new Promise(r => setTimeout(r, 30000))]);
          if (!fs.existsSync(rec.file)) throw iosErr(502, 'Recording produced no file.');
          const mp4 = fs.readFileSync(rec.file);
          res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': mp4.length, 'cache-control': 'no-store' });
          return res.end(mp4);
        } finally { try { rec.proc.kill('SIGKILL'); } catch {} fs.rmSync(rec.file, { force: true }); }
      }
    }
  }
  return sendJson(res, 404, { error: 'Unknown iOS endpoint.' });
}
function cleanupIos() {
  for (const udid of [...iosHelpers.keys()]) iosStopHelper(udid);
  for (const r of iosRecordings.values()) { try { r.proc.kill('SIGINT'); } catch {} }
  for (const c of iosStreams) { try { c.kill('SIGTERM'); } catch {} }
  for (const j of iosJobs.values()) { try { j.proc?.kill('SIGINT'); } catch {} }
  try { fs.rmSync(IOS_TMP, { recursive: true, force: true }); } catch {}
}

function cleanupSysLanShareOnly() {
  if (!lanShare) return;
  try { lanShare.server?.close(); } catch {}
  try { fs.rmSync(lanShare.tmpDir, { recursive: true, force: true }); } catch {}
  lanShare = null;
}

const reqHandler = async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const origin = req.headers.origin || '';
  if (!originOk(origin)) return sendJson(res, 403, { error: 'Origin not allowed.' });
  if (origin) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-headers', 'authorization, content-type');
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    res.setHeader('access-control-allow-private-network', 'true');
    res.setHeader('vary', 'Origin');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    if (u.pathname === '/health') return sendJson(res, 200, { ok: true, name: 'webide-companion', version: 1, pty: !!(await getPty().catch(() => null)) || undefined, agent: !!AGENT_CMD, ssh: ENABLE_SSH, sysTools: ENABLE_SYS_TOOLS, ios: ENABLE_IOS, platform: process.platform, root: ROOT });
    if (!tokenOk((req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) return sendJson(res, 401, { error: 'Pairing token required.' });
    if (u.pathname.startsWith('/sys/ios/')) return await handleIosRoute(u, req, res);
    if (IOS_ONLY) return sendJson(res, 403, { error: 'This companion runs with --ios-only.' });
    if (u.pathname === '/sys/ssh/config' && req.method === 'GET') {
      if (!ENABLE_SSH) return sendJson(res, 403, { error: 'SSH disabled. Restart companion with --enable-ssh or --enable-sys-tools.' });
      return sendJson(res, 200, { hosts: parseSshConfigFile() });
    }
    if (u.pathname === '/sys/ssh/keys' && req.method === 'GET') {
      if (!ENABLE_SSH) return sendJson(res, 403, { error: 'SSH disabled. Restart companion with --enable-ssh or --enable-sys-tools.' });
      return sendJson(res, 200, { keys: listLocalSshKeyPaths() });
    }
    if (u.pathname.startsWith('/sys/')) return await handleSysRoute(u, req, res);
    if (u.pathname === '/fs/list' && req.method === 'GET') {
      const abs = safePath(u.searchParams.get('path') || '');
      const entries = fs.readdirSync(abs, { withFileTypes: true })
        .filter(e => e.name !== '.git')
        .map(e => ({ name: e.name, dir: e.isDirectory() })).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
      return sendJson(res, 200, { path: relOf(abs), entries });
    }
    if (u.pathname === '/fs/read' && req.method === 'GET') {
      const abs = safePath(u.searchParams.get('path') || '');
      const st = fs.statSync(abs);
      if (!st.isFile()) return sendJson(res, 400, { error: 'Not a file.' });
      if (st.size > MAX_READ) return sendJson(res, 413, { error: 'File too large for companion read (10 MB).' });
      const data = fs.readFileSync(abs);
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length });
      return res.end(data);
    }
    if (u.pathname === '/fs/write' && req.method === 'POST') {
      const { path: rel, content } = await readJson(req);
      const data = Buffer.from(content || '', 'base64');
      if (data.length > MAX_WRITE) return sendJson(res, 413, { error: 'Write too large (20 MB).' });
      const abs = safePath(rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, data);
      return sendJson(res, 200, { ok: true, size: data.length });
    }
    if (u.pathname === '/fs/mkdir' && req.method === 'POST') {
      const { path: rel } = await readJson(req);
      fs.mkdirSync(safePath(rel), { recursive: true });
      return sendJson(res, 200, { ok: true });
    }
    if (u.pathname === '/fs/delete' && req.method === 'POST') {
      const { path: rel } = await readJson(req);
      const abs = safePath(rel);
      if (abs === ROOT) return sendJson(res, 400, { error: 'Refusing to delete the companion root.' });
      fs.rmSync(abs, { recursive: true, force: true });
      return sendJson(res, 200, { ok: true });
    }
    if (u.pathname === '/exec' && req.method === 'POST') {
      const { cmd, args: argv = [], cwd = '', timeoutMs = 30000, shell = false } = await readJson(req);
      if (!cmd || typeof cmd !== 'string') return sendJson(res, 400, { error: 'cmd required.' });
      if (shell) {
        const r = await run(process.platform === 'win32' ? 'cmd.exe' : '/bin/sh', [process.platform === 'win32' ? '/c' : '-c', cmd], { cwd: safePath(cwd), timeoutMs });
        return sendJson(res, 200, r);
      }
      const r = await run(cmd, Array.isArray(argv) ? argv.map(String) : [], { cwd: safePath(cwd), timeoutMs });
      return sendJson(res, 200, r);
    }
    if (u.pathname === '/git' && req.method === 'POST') {
      const { args: argv = [], cwd = '' } = await readJson(req);
      const r = await run('git', (Array.isArray(argv) ? argv : []).map(String), { cwd: safePath(cwd), timeoutMs: 60000 });
      return sendJson(res, 200, r);
    }
    return sendJson(res, 404, { error: 'Unknown endpoint.' });
  } catch (e) {
    if (res.headersSent) return res.destroy();
    return sendJson(res, e.status || 500, { error: e.message || 'Companion error.' });
  }
};

const server = USE_TLS
  ? https.createServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, reqHandler)
  : http.createServer(reqHandler);

server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (IOS_ONLY || !originOk(req.headers.origin || '') || !tokenOk(u.searchParams.get('token') || '')) { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  socket.setTimeout(0);
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 15000);
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n');
  if (u.pathname === '/term') handleTerm(socket, req, head).catch(() => socket.destroy());
  else if (u.pathname === '/sys/ssh') handleSshWs(socket, head).catch(() => socket.destroy());
  else if (u.pathname === '/acp') handleAcp(socket, head);
  else socket.destroy();
});

function openBrowserUrl(url) {
  try {
    const [bin, argv] = process.platform === 'darwin' ? ['open', [url]]
      : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
    spawn(bin, argv, { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

function writePidFile() {
  try {
    fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
    fs.writeFileSync(PID_FILE, String(process.pid));
  } catch {}
}
function removePidFile() {
  try {
    if (fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) fs.unlinkSync(PID_FILE);
  } catch {}
}

let activePort = PORT;
function startListening(p) {
  activePort = p;
  server.listen(p, '127.0.0.1', () => {
    writePidFile();
    const baseUrl = `${COMP_SCHEME}://127.0.0.1:${activePort}`;
    console.log('WebIDE companion listening on ' + baseUrl);
    console.log('Root folder : ' + ROOT);
    console.log('Pairing token: ' + (TOKEN_HIDDEN ? '(from WEBIDE_COMPANION_TOKEN)' : TOKEN));
    if (ENABLE_IOS && process.platform === 'darwin') console.log('iOS Simulator: ENABLED' + (IOS_ONLY ? ' (--ios-only: shell, files and git are off)' : ''));
    if (ENABLE_SSH) console.log('Web SSH      : ENABLED' + (ENABLE_SYS_TOOLS ? ' (+ --enable-sys-tools)' : ' (--enable-ssh)'));
    if (WEBIDE_URL && !TOKEN_HIDDEN) {
      const pairUrl = `${WEBIDE_URL.replace(/\/$/, '')}/#comp=${encodeURIComponent(baseUrl)}~${TOKEN}~${PAIR_TOOL}`;
      console.log('Auto-pair URL: ' + pairUrl);
      if (AUTO_OPEN) openBrowserUrl(pairUrl);
    }
    console.log('In WebIDE: Command Palette → "Companion: Connect…" → paste the URL and token.');
    console.log('Stop with Ctrl+C. Nothing here is reachable from the network (loopback only).');
  });
}
server.on('error', err => {
  if (err?.code === 'EADDRINUSE' && !EXPLICIT_PORT && activePort < PORT + 20) {
    startListening(activePort + 1);
    return;
  }
  console.error(err);
  process.exit(1);
});
startListening(PORT);

const shutdownComp = () => {
  removePidFile();
  cleanupSysProcs();
  cleanupIos();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGTERM', shutdownComp);
process.on('SIGINT', shutdownComp);
