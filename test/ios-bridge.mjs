// iOS Simulator tool checks that need no Mac: IPA inspector, script parser, companion routes. Run by test/test.mjs.
//   node test/ios-bridge.mjs --ui     also drives the UI in Chromium (needs Playwright)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { UDID, BUNDLE, initState, makeIpa, readState, startHelper } from './ios-mock.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function kitChecks() {
  const window = {};
  new Function('window', 'document', 'sessionStorage', fs.readFileSync(path.join(root, 'web/tools/ios.js'), 'utf8'))(window, {}, { getItem: () => null });
  const kit = window.WebIDEIosKit;
  const ent = '<?xml version="1.0"?><plist version="1.0"><dict><key>get-task-allow</key><true/><key>a</key><array><string>x&amp;y</string></array></dict></plist>';
  const sim = await kit.inspect(new Blob([makeIpa(root, { entitlements: ent })]), 'a.app.zip');
  assert.equal(sim.bundleId, BUNDLE); assert.equal(sim.simulator, true); assert.equal(sim.minOS, '17.0'); assert.equal(sim.sdk, '18.5');
  assert.deepEqual(sim.schemes, ['webidefixture']); assert.equal(sim.slices[0].arch, 'arm64'); assert.deepEqual({ ...sim.entitlements }, { 'get-task-allow': true, a: ['x&y'] });
  assert.ok(!sim.checks.some(c => c.level === 'fail'), 'fixture has no failing checks: ' + JSON.stringify(sim.checks.filter(c => c.level === 'fail')));
  assert.ok(!sim.checks.some(c => /CoreLocation/.test(c.en)), 'usage string present for linked framework');
  const dev = await kit.inspect(new Blob([makeIpa(root, { device: true, encrypted: true, dylibs: ['/System/Library/Frameworks/Contacts.framework/Contacts'] })]));
  assert.equal(dev.simulator, false);
  for (const re of [/Device build/, /FairPlay/, /Links Contacts without/]) assert.ok(dev.checks.some(c => re.test(c.en)), String(re));
  await assert.rejects(kit.inspect(new Blob(['nope'])), /Not a ZIP/);

  // Binary plist: {"k": ["é", 300, true]}
  const b = Buffer.from('62706c6973743030' + 'd10102' + '516b' + 'a3030405' + '6100e9' + '11012c' + '09' + '080b0d111417' + '000000000000' + '0101' + '0000000000000006' + '0000000000000000' + '0000000000000018', 'hex');
  assert.deepEqual({ ...kit.parsePlist(new Uint8Array(b)) }, { k: ['é', 300, true] });

  const ok = kit.parseScript('# c\nlaunch -a b\ntap "Say \\"hi\\""\ntap 0.5 0.25\nwait 1.5\n\nmonkey 10 7');
  assert.deepEqual(ok.errors, []); assert.deepEqual(ok.steps.map(s => [s.line, s.cmd, s.args]), [[2, 'launch', ['-a', 'b']], [3, 'tap', ['Say "hi"']], [4, 'tap', ['0.5', '0.25']], [5, 'wait', ['1.5']], [7, 'monkey', ['10', '7']]]);
  assert.equal(kit.parseScript('nope\ntap\ntap 3 9\nwait x\nswipe diagonal\nconstructor x').errors.length, 6);
  for (const zh of [true, false]) assert.deepEqual(kit.parseScript(kit.fullPlan(['x'], zh)).errors, [], 'full test plan parses');
  const run = { bundle: 'a.b', device: 'd', startedAt: 0, ms: 5, crashes: [], steps: [{ line: 1, src: 'assert "<b>"', args: ['<b>'], status: 'fail', ms: 1, detail: '"<script>"' }] };
  assert.ok(kit.junit(run).includes('failures="1"') && !kit.junit(run).includes('<script>') && !kit.reportHtml(run, true).includes('<script>'), 'reports escape app-controlled text');
  assert.equal(kit.normalizeBase('http://evil.example'), ''); assert.equal(kit.normalizeBase('https://x.trycloudflare.com/a?b'), 'https://x.trycloudflare.com');
  assert.deepEqual(kit.toRaw('landscape_left', 0.25, 0.1), { x: 0.1, y: 0.75 });
  const yml = kit.cloudWorkflow('https://ios.mywebide.com', 'mywebide.com');
  assert.ok(yml.includes('--ios-only') && yml.includes('--origins https://mywebide.com') && yml.includes('${{ secrets.IOS_SIM_TOKEN }}') && yml.includes('contents: read'), 'cloud Mac workflow');
}

export async function run({ freePort, ui = false }) {
  await kitChecks();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-mock-')), port = await freePort(), B = `http://127.0.0.1:${port}`, T = 'mock-token-mock-token-mock-token';
  initState(dir); fs.chmodSync(path.join(root, 'test/ios-mock.mjs'), 0o755);
  const helper = await startHelper(dir);
  const comp = spawn(process.execPath, [path.join(root, 'companion/companion.mjs'), '--ios-only', '--root', root, '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, WEBIDE_COMPANION_TOKEN: T, WEBIDE_IOS_XCRUN: path.join(root, 'test/ios-mock.mjs'), WEBIDE_IOS_HELPER_URL: helper.url, IOS_MOCK_DIR: dir },
  });
  let banner = ''; comp.stdout.on('data', d => { banner += d; });
  const H = { authorization: 'Bearer ' + T };
  const call = async (p, body) => { const r = await fetch(`${B}/sys/ios/${p}`, body ? { method: 'POST', headers: H, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) } : { headers: H }); return { status: r.status, j: await r.json() }; };
  const job = async s => { assert.equal(s.status, 200, JSON.stringify(s.j)); for (;;) { const { j } = await call('job?id=' + s.j.job); if (j.status !== 'running') return j; await sleep(50); } };
  const install = async data => job(await call('install', { udid: UDID, upload: (await call('upload?id=&offset=0&name=a.app.zip', data)).j.id }));
  try {
    for (let i = 0; ; i++) { try { if ((await fetch(B + '/health')).ok) break; } catch {} assert.ok(i < 50, 'companion starts'); await sleep(100); }
    assert.ok(!banner.includes(T), 'token from the environment is never printed');
    for (const p of ['/fs/list?path=', '/sys/monitor', '/exec']) assert.equal((await fetch(B + p, { headers: H })).status, 403, '--ios-only blocks ' + p);
    assert.equal((await fetch(B + '/sys/ios/devices')).status, 401);
    assert.equal((await call('status')).j.supported, true);
    assert.equal((await call('devices')).j.devices[0].udid, UDID);
    assert.equal((await call('launch', { udid: '--help', bundle: BUNDLE })).status, 400, 'udid is validated');
    assert.equal((await job(await call('boot', { udid: UDID }))).status, 'done');
    const bad = await install(makeIpa(root, { device: true }));
    assert.equal(bad.status, 'failed'); assert.match(bad.error, /device build/);
    if (!ui) {
      assert.equal((await install(makeIpa(root))).result.bundleId, BUNDLE);
      assert.equal((await call(`apps?udid=${UDID}`)).j.apps[0].bundleId, BUNDLE);
      assert.equal((await job(await call('launch', { udid: UDID, bundle: BUNDLE }))).result.pid, 4242);
      assert.equal((await call(`running?udid=${UDID}&bundle=${BUNDLE}`)).j.running, true);
      assert.equal((await call('input', { udid: UDID, events: [{ k: 'touch', type: 'begin', x: 0.5, y: 0.335 }, { k: 'touch', type: 'end', x: 0.5, y: 0.335 }, { k: 'rotate', orientation: 'landscape_left' }] })).status, 200);
      for (let i = 0; i < 40 && helper.frames.length < 3; i++) await sleep(50);
      assert.deepEqual(helper.frames.map(f => f.tag), [3, 3, 7]); assert.equal(helper.app.status, 'Tapped 1');
      assert.equal((await call('input', { udid: UDID, events: [{ k: 'button', button: 'x' }] })).status, 400);
      assert.equal((await call('openurl', { udid: UDID, url: 'file:///etc/passwd' })).status, 400);
      assert.equal((await call('location', { udid: UDID, lat: 99, lon: 0 })).status, 400);
      assert.equal((await fetch(`${B}/sys/ios/files?udid=${UDID}&bundle=${BUNDLE}&path=..%2Fstate.json`, { headers: H })).status, 403, 'container browsing is confined');
      assert.equal((await fetch(`${B}/sys/ios/files?udid=${UDID}&bundle=${BUNDLE}&path=Documents%2Fstate.txt`, { headers: H }).then(r => r.text())), 'taps=2');
      assert.ok(readState(dir).calls.some(c => c.startsWith('boot ' + UDID)));
    } else {
      const { default: drive } = await import('./ios-ui-e2e.mjs'), out = process.env.IOS_E2E_OUT || dir, zipFile = path.join(dir, 'WebIDEFixture.app.zip');
      fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(zipFile, makeIpa(root));
      let failed = 0;
      await drive({ root, base: B, token: T, zip: zipFile, out, real: false, step: async (n, fn) => { try { await fn(); console.log('ok   ' + n); } catch (e) { failed++; console.log(`FAIL ${n}\n${e.stack}`); } } });
      assert.equal(failed, 0, 'UI steps');
    }
  } finally {
    comp.kill(); helper.close(); await sleep(100); fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { createServer } = await import('node:net');
  await run({ ui: process.argv.includes('--ui'), freePort: () => new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); }) });
  console.log('OK: iOS bridge checks passed');
}
