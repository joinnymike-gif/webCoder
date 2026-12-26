// End-to-end check of the iOS Simulator bridge against a REAL Simulator (macOS + Xcode only).
//   node test/ios-e2e.mjs            # run by .github/workflows/ios-e2e.yml
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') { console.log('SKIP: needs macOS with Xcode'); process.exit(0); }
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-e2e-'));
const out = process.env.IOS_E2E_OUT || work;
fs.mkdirSync(out, { recursive: true });
const PORT = 47411, B = `http://127.0.0.1:${PORT}`, TOKEN = 'e2e-' + Math.random().toString(36).slice(2).padEnd(24, 'x');
const BUNDLE = 'com.mywebide.fixture';
const H = { authorization: 'Bearer ' + TOKEN };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0, sdk = '';
const step = async (name, fn) => {
  const t = Date.now();
  try { const r = await fn(); console.log(`ok   ${name} (${Date.now() - t} ms)`); return r; }
  catch (e) { failures++; console.log(`FAIL ${name} (${Date.now() - t} ms)\n     ${String(e.stack || e).split('\n').slice(0, 6).join('\n     ')}`); return null; }
};
const raw = (p, o = {}) => fetch(`${B}/sys/ios/${p}`, { ...o, headers: { ...H, ...(o.headers || {}) } });
const get = async p => { const r = await raw(p); const j = await r.json(); if (!r.ok) throw new Error(`${p}: ${r.status} ${j.error || JSON.stringify(j)}`); return j; };
const post = async (p, body = {}) => { const r = await raw(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(`${p}: ${r.status} ${j.error || JSON.stringify(j)}`); return j; };
const job = async started => { for (;;) { const j = await get('job?id=' + started.job); if (j.status === 'done') return j.result; if (j.status === 'failed') throw new Error(j.error); await sleep(500); } };
async function upload(file) {
  const data = fs.readFileSync(file); let id = '', off = 0;
  while (off < data.length) {
    const r = await raw(`upload?id=${id}&offset=${off}&name=${encodeURIComponent(path.basename(file))}`, { method: 'POST', body: data.subarray(off, off + 65536) });
    const j = await r.json(); assert.ok(r.ok, j.error); id = j.id; off = j.size;
  }
  return id;
}

const app = path.join(work, 'WebIDEFixture.app');
fs.mkdirSync(app);
fs.copyFileSync(path.join(root, 'test/ios-fixture/Info.plist'), path.join(app, 'Info.plist'));
execFileSync('xcrun', ['-sdk', 'iphonesimulator', 'swiftc', '-parse-as-library', '-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-ios17.0-simulator`, path.join(root, 'test/ios-fixture/main.swift'), '-o', path.join(app, 'WebIDEFixture')], { stdio: 'inherit' });
execFileSync('codesign', ['-s', '-', '--force', app], { stdio: 'inherit' });
const zip = path.join(out, 'WebIDEFixture.app.zip');
execFileSync('ditto', ['-c', '-k', '--keepParent', app, zip]);

const comp = spawn(process.execPath, [path.join(root, 'companion/companion.mjs'), '--ios-only', '--root', root, '--port', String(PORT)], { stdio: 'inherit', env: { ...process.env, WEBIDE_COMPANION_TOKEN: TOKEN } });
let udid = '', tunnel = null, tunnelUrl = null;
async function openTunnel() {
  let log = '', url = '', last = '';
  tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', B], { stdio: ['ignore', 'ignore', 'pipe'] });
  tunnel.stderr.on('data', d => { log += d; }); tunnel.on('error', e => { log += e.message; });
  // Resolving the name before the tunnel is registered makes the system cache "no such host".
  for (let i = 0; i < 90 && !(url && /Registered tunnel connection/.test(log)); i++) { await sleep(1000); url = (/https:\/\/[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com/.exec(log) || [''])[0]; }
  await sleep(8000);
  for (let i = 0; i < 90; i++) { try { const r = await fetch(url + '/health'); if (r.ok) { console.log(`     tunnel reachable after ${i} retries`); return url; } last = 'HTTP ' + r.status; } catch (e) { last = String(e.cause || e); } await sleep(1000); }
  console.log(`     tunnel unreachable: ${last}\n${log.replace(/^/gm, '     | ')}`);
  return '';
}
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(B + '/health')).ok) break; } catch {} await sleep(250); }
  await step('--ios-only refuses shell and file access', async () => {
    assert.equal((await fetch(B + '/exec', { method: 'POST', headers: H, body: '{"cmd":"id"}' })).status, 403);
    assert.equal((await fetch(B + '/fs/list', { headers: H })).status, 403);
    assert.equal((await fetch(B + '/sys/ios/devices')).status, 401);
  });
  if (process.env.IOS_E2E_UI) tunnelUrl = openTunnel();
  await step('status', async () => { const s = await get('status'); sdk = s.sdk; console.log(`     ${s.xcode} · SDK ${s.sdk}`); assert.ok(s.supported, s.reason); });
  const dev = await step('devices', async () => {
    let d; do d = await get('devices'); while (d.pending);
    const ph = d.devices.filter(x => /^iPhone \d+( Pro)?$/.test(x.name) && x.version.startsWith(sdk)).pop() || d.devices.find(x => /iPhone/.test(x.name));
    console.log(`     ${d.devices.length} devices, ${d.runtimes.map(r => r.name).join(', ')}; using ${ph?.name} ${ph?.runtime}`);
    assert.ok(ph); return ph;
  });
  assert.ok(dev, 'cannot continue without a device');
  udid = dev.udid;
  assert.ok(await step('boot', async () => job(await post('boot', { udid }))), 'cannot continue without a booted simulator');
  assert.ok(await step('chunked upload + install', async () => { const r = await job(await post('install', { udid, upload: await upload(zip) })); assert.equal(r.bundleId, BUNDLE); assert.deepEqual(r.schemes, ['webidefixture']); return r; }), 'cannot continue without the app');
  await step('apps lists the installed app', async () => { const a = (await get('apps?udid=' + udid)).apps.find(x => x.bundleId === BUNDLE); assert.ok(a?.user); });
  await step('launch + running', async () => { const l = await job(await post('launch', { udid, bundle: BUNDLE })); assert.ok(l.pid > 0); await sleep(1500); assert.ok((await get(`running?udid=${udid}&bundle=${BUNDLE}`)).running); });
  await step('screenshot', async () => { const r = await raw('screenshot?udid=' + udid); assert.equal(r.status, 200); const b = Buffer.from(await r.arrayBuffer()); assert.equal(b.toString('latin1', 1, 4), 'PNG'); fs.writeFileSync(path.join(out, 'launch.png'), b); });
  await step('live screen helper', async () => job(await post('screen', { udid })));
  await step('config + MJPEG stream', async () => {
    const c = await get('config?udid=' + udid); console.log('     ' + JSON.stringify(c)); assert.ok(c.width > 0);
    const ac = new AbortController(), r = await raw('stream?udid=' + udid, { signal: ac.signal });
    assert.equal(r.status, 200);
    const rd = r.body.getReader(); let buf = Buffer.alloc(0);
    const t = setTimeout(() => ac.abort(), 20000);
    while (buf.length < 4096) { const { value, done } = await rd.read(); if (done) break; buf = Buffer.concat([buf, value]); }
    clearTimeout(t); ac.abort();
    assert.match(buf.toString('latin1', 0, 200), /Content-Type: image\/jpeg\r\nContent-Length: \d+/);
  });
  const ax = async () => (await get('ax?udid=' + udid)).nodes;
  const seen = async (text, ms = 15000) => { let last = []; for (const until = Date.now() + ms; Date.now() < until; await sleep(500)) { last = await ax().catch(e => [{ label: String(e) }]); const n = last.find(x => `${x.label || ''} ${x.value || ''}`.includes(text)); if (n) return n; } throw new Error(`"${text}" not on screen; saw ${JSON.stringify(last.map(n => n.label || n.value)).slice(0, 600)}`); };
  await step('accessibility tree', async () => { await seen('Ready'); console.log('     ' + JSON.stringify((await get('ax?udid=' + udid))).slice(0, 700)); });
  await step('tap by accessibility ref', async () => { await post('ax/act', { udid, ref: (await seen('Tap me')).ref }); await seen('Tapped 1'); });
  await step('tap by coordinates', async () => {
    const s = await get('ax?udid=' + udid), n = s.nodes.find(x => x.label === 'Tap me');
    const x = n.center.x / s.screen.width, y = n.center.y / s.screen.height;
    await post('input', { udid, events: [{ k: 'touch', type: 'begin', x, y }, { k: 'wait', ms: 60 }, { k: 'touch', type: 'end', x, y }] });
    await seen('Tapped 2');
  });
  await step('keyboard input', async () => { await post('ax/act', { udid, ref: (await seen('Name')).ref }); await sleep(1500); await post('input', { udid, events: [{ k: 'text', text: 'Bob7' }] }); await sleep(500); await post('input', { udid, events: [{ k: 'text', text: '\n' }] }); await seen('Hello Bob7'); });
  await step('sandbox files', async () => { const r = await raw(`files?udid=${udid}&bundle=${BUNDLE}&path=${encodeURIComponent('Documents/state.txt')}`); assert.equal(await r.text(), 'taps=2'); assert.equal((await raw(`files?udid=${udid}&bundle=${BUNDLE}&path=${encodeURIComponent('../../..')}`)).status, 403); });
  await step('push, location, privacy, status bar, pasteboard, biometrics, shake', async () => {
    await post('push', { udid, bundle: BUNDLE, payload: { aps: { alert: 'hi' } } });
    await post('location', { udid, lat: 31.2304, lon: 121.4737 });
    await post('location', { udid, route: [{ lat: 31.23, lon: 121.47 }, { lat: 31.24, lon: 121.48 }], speed: 20 });
    await post('location', { udid, clear: true });
    await post('statusbar', { udid, time: '9:41', battery: 80 }); await post('statusbar', { udid, clear: true });
    await post('pasteboard', { udid, text: '你好 iOS' }); assert.equal((await get('pasteboard?udid=' + udid)).text, '你好 iOS');
    for (const event of ['biometric-enroll', 'biometric-match', 'shake']) await post('notify', { udid, event });
    await post('privacy', { udid, action: 'grant', service: 'photos', bundle: BUNDLE });
  });
  await step('dark mode, text size, contrast', async () => { await post('ui', { udid, appearance: 'dark', textSize: 'accessibility-large', contrast: 'enabled' }); await post('ui', { udid, appearance: 'light', textSize: 'large', contrast: 'disabled' }); });
  await step('rotate', async () => {
    await job(await post('launch', { udid, bundle: BUNDLE })); await seen('Ready');
    await post('input', { udid, events: [{ k: 'rotate', orientation: 'landscape_left' }] }); await sleep(2500);
    const c = await get('config?udid=' + udid); console.log('     ' + JSON.stringify(c)); assert.equal(c.orientation, 'landscape_left');
    await post('input', { udid, events: [{ k: 'rotate', orientation: 'portrait' }] }); await sleep(1500);
  });
  await step('deep link', async () => { await post('openurl', { udid, url: 'webidefixture://hello' }); await sleep(1500); const open = (await ax()).find(n => /^(Open|打开)$/.test(n.label || '')); if (open) await post('ax/act', { udid, ref: open.ref }); await seen('Opened hello'); });
  await step('home button + memory warning + reactivate', async () => { await post('input', { udid, events: [{ k: 'button', button: 'home' }, { k: 'wait', ms: 1500 }, { k: 'memoryWarning' }] }); await job(await post('launch', { udid, bundle: BUNDLE, keep: true })); await seen('Opened hello'); });
  await step('app log', async () => {
    const { job: id } = await post('logs', { udid, process: 'WebIDEFixture', level: 'debug' });
    await sleep(2500);
    await post('ax/act', { udid, ref: (await seen('Tap me')).ref });
    let text = ''; for (let i = 0, since = 0; i < 40 && !text.includes('fixture-tap'); i++) { await sleep(500); const j = await get(`job?id=${id}&since=${since}`); since = j.next; text += j.log; }
    const line = text.split('\n').find(l => l.includes('fixture-tap')); assert.ok(line, 'log line not seen: ' + text.slice(0, 300)); assert.ok(JSON.parse(line).eventMessage);
    await post('job/cancel', { id });
  });
  await step('video recording', async () => { await post('record/start', { udid }); await sleep(4000); const r = await raw('record/stop', { method: 'POST', body: JSON.stringify({ udid }) }); const b = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 200, b.toString().slice(0, 200)); assert.equal(b.toString('latin1', 4, 8), 'ftyp'); fs.writeFileSync(path.join(out, 'record.mp4'), b); });
  await step('crash report capture', async () => {
    const since = Date.now() - 1000;
    await post('ax/act', { udid, ref: (await seen('Crash now')).ref }).catch(() => {});
    let c; for (let i = 0; i < 40 && !c; i++) { await sleep(1000); c = (await get(`crashes?since=${since}&bundle=${BUNDLE}`)).crashes[0]; }
    assert.ok(c, 'no crash report'); console.log('     ' + c.exception + ' | ' + c.frames.slice(0, 3).join(' | '));
    assert.equal((await get(`running?udid=${udid}&bundle=${BUNDLE}`)).running, false);
  });
  if (process.env.IOS_E2E_UI) await step('Xcode project: list, build + install, XCUITest', async () => {
    execFileSync('xcodegen', ['generate', '--quiet', '--spec', path.join(root, 'test/ios-fixture/project.yml')], { stdio: 'inherit' });
    const x = { udid, path: 'test/ios-fixture/WebIDEFixture.xcodeproj', scheme: 'WebIDEFixture' };
    try {
      assert.deepEqual((await post('xcode', { ...x, action: 'list' })).schemes, ['WebIDEFixture']);
      const t = Date.now(), b = await job(await post('xcode', { ...x, action: 'build' })); assert.equal(b.app.bundleId, BUNDLE); console.log(`     build ${Date.now() - t} ms`);
      const good = await job(await post('xcode', { ...x, action: 'test', only: ['FixtureUITests/FixtureUITests/testTap'] }));
      console.log('     ' + JSON.stringify(good).slice(0, 500)); assert.equal(good.passed, true); assert.equal(good.summary.totalTestCount, 1);
      const bad = await job(await post('xcode', { ...x, action: 'test', only: ['FixtureUITests/FixtureUITests/testFails'] }));
      assert.equal(bad.passed, false); assert.equal(bad.summary.failedTests, 1); assert.match(JSON.stringify(bad.summary.testFailures), /expected failure/);
    } finally { fs.rmSync(path.join(root, x.path), { recursive: true, force: true }); }
  });
  await step('device builds are refused with a clear message', async () => {
    const d = path.join(work, 'Payload', 'Dev.app'); fs.cpSync(app, d, { recursive: true });
    fs.writeFileSync(path.join(d, 'Info.plist'), fs.readFileSync(path.join(d, 'Info.plist'), 'utf8').replace('<string>iPhoneSimulator</string>', '<string>iPhoneOS</string>'));
    execFileSync('ditto', ['-c', '-k', '--keepParent', path.join(work, 'Payload'), path.join(work, 'dev.ipa')]);
    await assert.rejects(async () => job(await post('install', { udid, upload: await upload(path.join(work, 'dev.ipa')) })), /device build/);
  });
  if (process.env.IOS_E2E_UI) {
    const { default: ui } = await import('./ios-ui-e2e.mjs');
    // Same path a cloud Mac uses: browser -> Cloudflare quick tunnel -> companion -> Simulator.
    let base = B;
    await step('cloud Mac tunnel streams the live screen', async () => {
      const url = await tunnelUrl;
      assert.ok(url, 'tunnel never became reachable');
      base = url;
      await job(await post('screen', { udid }));
      const ac = new AbortController(), t = Date.now(), r = await fetch(`${url}/sys/ios/stream?udid=${udid}`, { headers: H, signal: ac.signal });
      const timer = setTimeout(() => ac.abort(), 15000); let bytes = 0, first = 0;
      try { for await (const c of r.body) { first ||= Date.now() - t; bytes += c.length; } } catch {}
      clearTimeout(timer);
      console.log(`     first byte ${first} ms, ${Math.round(bytes / 1024)} KB in 15 s`);
      assert.ok(first && first < 8000, 'the tunnel holds the stream back');
    });
    try { await ui({ real: true, step, root, base, token: TOKEN, udid, zip, out }); } catch (e) { console.log('     ' + e.message); }
  }
  await step('terminate + uninstall', async () => { await post('terminate', { udid, bundle: BUNDLE }); await post('uninstall', { udid, bundle: BUNDLE }); assert.ok(!(await get('apps?udid=' + udid)).apps.some(x => x.bundleId === BUNDLE)); });
  await step('shutdown', async () => post('shutdown', { udid }));
} finally {
  tunnel?.kill();
  comp.kill('SIGTERM');
  await new Promise(r => { comp.on('close', r); setTimeout(r, 4000); });
  if (out !== work) fs.rmSync(work, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} step(s) FAILED` : '\nOK: iOS Simulator bridge end-to-end passed');
process.exit(failures ? 1 : 0);
