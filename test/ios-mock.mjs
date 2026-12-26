#!/usr/bin/env node
// Stand-in for a Mac, so the iOS bridge and its UI can be tested on Linux.
//  - run as a program: a fake `xcrun` (point WEBIDE_IOS_XCRUN at this file); state lives in $IOS_MOCK_DIR/state.json
//  - imported: startHelper() is a fake serve-sim, makeIpa() builds a tiny .app archive
// The real thing is covered by test/ios-e2e.mjs on a macOS runner.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

export const UDID = '11111111-2222-4333-8444-555555555555', BUNDLE = 'com.mywebide.fixture';
const FRAME = Buffer.from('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jVuWRsgA+2B09qqf8Ive/wDPW3/76b/CutorrjjKsVa5zSwlJu9jkv8AhF73/nrb/wDfTf4Uf8Ive/8APW3/AO+m/wAK62in9erE/U6RyX/CL3v/AD1t/wDvpv8ACj/hF73/AJ62/wD303+FdbRR9erB9TpHJf8ACL3v/PW3/wC+m/wo/wCEXvf+etv/AN9N/hXW0UfXqwfU6RyX/CL3v/PW3/76b/Cj/hF73/nrb/8AfTf4V1tFH16sH1Okcl/wi97/AM9bf/vpv8KP+EXvf+etv/303+FdbRR9erB9TpHJf8Ive/8APW3/AO+m/wAKP+EXvf8Anrb/APfTf4V1tFH16sH1Okcl/wAIve/89bf/AL6b/Cj/AIRe9/562/8A303+FdbRR9erB9TpHJf8Ive/89bf/vpv8KP+EXvf+etv/wB9N/hXW0UfXqwfU6RyX/CL3v8Az1t/++m/wo/4Re9/562//fTf4V1tFH16sH1OkZ2kaVHpsOTh52Hzv/Qe3860aKK5ZzlOXNLc6YxUFaIUUUVJQUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFAH/9k=', 'base64');
const stateFile = dir => path.join(dir, 'state.json');
export const readState = dir => JSON.parse(fs.readFileSync(stateFile(dir), 'utf8'));
const writeState = (dir, s) => fs.writeFileSync(stateFile(dir), JSON.stringify(s));
export const initState = dir => writeState(dir, { device: 'Shutdown', installed: false, running: false, calls: [] });

function xmlPlist(text) { // enough for the flat fixture Info.plist
  const tok = [...text.matchAll(/<(dict|array|\/dict|\/array|true\/|false\/|dict\/|key|string|integer)>([^<]*)/g)];
  let i = 0;
  const val = () => {
    const [, t, body] = tok[i++];
    if (t === 'dict/') return {};
    if (t === 'true/' || t === 'false/') return t === 'true/';
    if (t === 'array') { const a = []; while (tok[i][1] !== '/array') a.push(val()); i++; return a; }
    if (t === 'dict') { const o = {}; while (tok[i][1] !== '/dict') { const k = tok[i++][2]; o[k] = val(); } i++; return o; }
    return t === 'integer' ? Number(body) : body;
  };
  return val();
}

function fakeXcrun([tool, ...a]) {
  const dir = process.env.IOS_MOCK_DIR, s = readState(dir), out = t => process.stdout.write(t);
  const save = () => writeState(dir, s);
  if (tool === 'xcodebuild') return out('Xcode 99.0\nBuild version MOCK\n');
  if (tool === '--sdk') return out('99.0\n');
  if (tool === 'lipo') return out('arm64\n');
  if (tool === 'plutil') { const f = a.at(-1), src = fs.readFileSync(f === '-' ? 0 : f, 'utf8'); return out(src.startsWith('{') ? src : JSON.stringify(xmlPlist(src.slice(src.indexOf('<plist'))))); }
  const [cmd, ...r] = a;
  s.calls.push([cmd, ...r].join(' ')); save();
  if (cmd === 'list') return out(JSON.stringify({ runtimes: [{ identifier: 'rt', name: 'iOS 99.0', version: '99.0', platform: 'iOS', isAvailable: true, supportedDeviceTypes: [{ identifier: 'dt' }] }], devicetypes: [{ identifier: 'dt', name: 'iPhone Mock' }], devices: { rt: [{ udid: UDID, name: 'iPhone Mock', state: s.device, isAvailable: true, deviceTypeIdentifier: 'dt' }] } }));
  if (cmd === 'boot') { s.device = 'Booted'; return save(); }
  if (cmd === 'shutdown') { s.device = 'Shutdown'; return save(); }
  if (cmd === 'install') { s.installed = true; return save(); }
  if (cmd === 'uninstall') { s.installed = false; return save(); }
  if (cmd === 'listapps') return out(JSON.stringify(s.installed ? { [BUNDLE]: { CFBundleName: 'WebIDEFixture', CFBundleExecutable: 'WebIDEFixture', ApplicationType: 'User' } } : {}));
  if (cmd === 'launch') { s.running = true; save(); return out(`${BUNDLE}: 4242\n`); }
  if (cmd === 'terminate') { s.running = false; return save(); }
  if (cmd === 'spawn' && r[1] === 'launchctl') return out(s.running ? `4242\t0\tUIKitApplication:${BUNDLE}[ab12][rb-legacy]\n` : '-\t0\tother\n');
  if (cmd === 'spawn' && r[1] === 'log') { out(JSON.stringify({ eventMessage: 'mock log line', messageType: 'Error', timestamp: '2026-01-01 10:00:00.123' }) + '\n'); setInterval(() => {}, 1e6); return; }
  if (cmd === 'io' && r[1] === 'screenshot') return fs.writeFileSync(r.at(-1), FRAME);
  if (cmd === 'pbpaste') return out('pasted');
  if (cmd === 'get_app_container') { const c = path.join(dir, 'container'); fs.mkdirSync(path.join(c, 'Documents'), { recursive: true }); fs.writeFileSync(path.join(c, 'Documents', 'state.txt'), 'taps=2'); return out(c + '\n'); }
}

// Fake serve-sim showing the fixture app: label, text field, two buttons.
export async function startHelper(dir) {
  const app = { status: 'Ready', field: '', taps: 0, focus: false, orientation: 'portrait' }, frames = [], socks = new Set();
  const box = (ref, role, label, y, h, value) => ({ ref, role, type: role, label, value, enabled: true, frame: { x: 32, y, w: 326, h }, center: { x: 195, y: y + h / 2 } });
  const nodes = () => [box('@1', 'text', app.status, 120, 24), box('@2', 'text field', 'Name', 178, 44, app.field), box('@3', 'button', 'Tap me', 258, 50), box('@4', 'button', 'Crash now', 338, 50)];
  const hit = (n, byLabel) => { if (!n) return; if (n.ref === '@3') app.status = `Tapped ${++app.taps}`; if (n.ref === '@2') app.focus = true; if (n.ref === '@4' && byLabel) { const s = readState(dir); s.running = false; writeState(dir, s); } };
  const frame = (tag, body) => {
    frames.push({ tag, ...body });
    if (tag === 3 && body.type === 'end') hit(nodes().find(n => body.y * 844 >= n.frame.y && body.y * 844 <= n.frame.y + n.frame.h));
    if (tag === 7) app.orientation = body.orientation;
    if (tag === 6 && body.type === 'down' && app.focus) { if (body.usage === 40) { app.status = 'Hello ' + app.field; app.focus = false; } else if (body.usage >= 4 && body.usage < 30) app.field += String.fromCharCode(93 + body.usage); else if (body.usage >= 30 && body.usage <= 39) app.field += (body.usage - 29) % 10; }
  };
  const srv = http.createServer((req, res) => {
    const op = req.url.replace(`/helper/${UDID}/`, ''), json = o => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    if (op === 'config') return json({ width: 390, height: 844, orientation: app.orientation });
    if (op.startsWith('ax/snapshot')) return json({ screen: { width: 390, height: 844 }, nodes: nodes() });
    if (op.startsWith('ax/')) { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => { hit(nodes().find(n => n.ref === JSON.parse(b).ref), true); json({ ok: true }); }); return; }
    if (op === 'stream.mjpeg') {
      res.writeHead(200, { 'content-type': 'multipart/x-mixed-replace; boundary=frame' });
      const tick = () => { res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${FRAME.length}\r\n\r\n`); res.write(FRAME); res.write('\r\n'); };
      tick(); const t = setInterval(tick, 200); res.on('close', () => clearInterval(t)); return;
    }
    res.statusCode = 404; res.end('{}');
  });
  srv.on('upgrade', (req, sock) => {
    socks.add(sock); sock.on('error', () => {}); sock.on('close', () => socks.delete(sock));
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) {
        let len = buf[1] & 127, p = 2;
        if (len === 126) { len = buf.readUInt16BE(2); p = 4; }
        if (buf.length < p + 4 + len) break;
        const mask = buf.subarray(p, p + 4), body = Buffer.from(buf.subarray(p + 4, p + 4 + len)).map((x, i) => x ^ mask[i & 3]);
        buf = buf.subarray(p + 4 + len);
        frame(body[0], body.length > 1 ? JSON.parse(Buffer.from(body.subarray(1)).toString()) : {});
      }
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, app, frames, close: () => { socks.forEach(s => s.destroy()); srv.closeAllConnections(); srv.close(); } };
}

export function zip(entries) {
  const parts = [], cd = []; let off = 0;
  for (const [name, data] of Object.entries(entries)) {
    const n = Buffer.from(name), raw = Buffer.from(data), z = zlib.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(zlib.crc32 ? zlib.crc32(raw) : 0, 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 10, 8, 30); c.writeUInt32LE(off, 42);
    parts.push(h, n, z); cd.push(c, n); off += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(cd), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cd.length / 2, 8); e.writeUInt16LE(cd.length / 2, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, dir, e]);
}
export function machO({ platform = 7, encrypted = false, dylibs = ['/System/Library/Frameworks/CoreLocation.framework/CoreLocation'], entitlements = null } = {}) {
  const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
  const cmds = [u32(0x32, 24, platform, 17 << 16, (18 << 16) | (5 << 8), 0), ...dylibs.map(d => { const s = Buffer.alloc(Math.ceil((d.length + 1) / 8) * 8); s.write(d); return Buffer.concat([u32(0xc, 24 + s.length, 24, 0, 0, 0), s]); })];
  if (encrypted) cmds.push(u32(0x2c, 24, 0, 0, 1, 0));
  let sig = Buffer.alloc(0);
  if (entitlements) {
    const x = Buffer.from(entitlements), be = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32BE(v, i * 4)); return b; };
    sig = Buffer.concat([be(0xfade0cc0, 28 + x.length, 1, 5, 20, 0xfade7171, 8 + x.length), x]);
    cmds.push(u32(0x1d, 16, 32 + cmds.reduce((n, c) => n + c.length, 0) + 16, sig.length));
  }
  const body = Buffer.concat(cmds);
  return Buffer.concat([u32(0xfeedfacf, 0x0100000c, 0, 2, cmds.length, body.length, 0, 0), body, sig]);
}
export function makeIpa(root, { device = false, ...exe } = {}) {
  let plist = fs.readFileSync(path.join(root, 'test/ios-fixture/Info.plist'), 'utf8');
  if (device) plist = plist.replace('iPhoneSimulator', 'iPhoneOS');
  const at = device ? 'Payload/WebIDEFixture.app/' : 'WebIDEFixture.app/';
  return zip({ [at + 'Info.plist']: plist, [at + 'WebIDEFixture']: machO({ platform: device ? 2 : 7, ...exe }) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) fakeXcrun(process.argv.slice(2));
