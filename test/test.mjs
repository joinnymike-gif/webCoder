// Self-check: node test/test.mjs
// Verifies stateless server security, zero server-side storage, CORS/CSRF guards,
// public host allowlisting, anti-crawler rules, token UA/IP binding, IP rate limits,
// and removal of cross-client server filesystem/extension/shell endpoints.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(dir, '..');
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'webide-stateless-')));

// Syntax check the split frontend bundles (web/app.js + web/ext-host.js) as part of self-check.
// web/index.html is a thin shell: it must reference the external bundles, contain no inline
// executable script, and load no code from CDN hosts (all dependencies are self-hosted).
const html = fs.readFileSync(path.join(rootDir, 'web', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(rootDir, 'web', 'app.js'), 'utf8');
const extHostJs = fs.readFileSync(path.join(rootDir, 'web', 'ext-host.js'), 'utf8');
new Function(appJs);
new Function(extHostJs);
const toolJsFiles = ['manifest.js', 'shell.js', 'devices.js', 'dev.js', 'extra.js', 'media.js', 'docs.js', 'android.js', 'miniprogram.js', 'telegram.js', 'douyin.js', 'remote.js', 'sys.js', 'ssh.js', 'everything.js'];
for (const tf of toolJsFiles) {
  const src = fs.readFileSync(path.join(rootDir, 'web', 'tools', tf), 'utf8');
  new Function(src);
  assert.ok(!/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/.test(src), `no CDN hosts in web/tools/${tf}`);
  assert.ok(!/\beval\s*\(|new\s+Function\s*\(/.test(src), `no eval/new Function in web/tools/${tf}`);
}
const mpSandboxJs = fs.readFileSync(path.join(rootDir, 'web', 'mp-sandbox.js'), 'utf8');
new Function(mpSandboxJs);
assert.ok(!/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/.test(mpSandboxJs), 'no CDN hosts in web/mp-sandbox.js');
assert.ok(!/\beval\s*\(|new\s+Function\s*\(/.test(mpSandboxJs), 'no eval/new Function in web/mp-sandbox.js');
const mpToolSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'miniprogram.js'), 'utf8');
assert.ok(mpToolSrc.includes("'sandbox', 'allow-scripts allow-forms'") && !mpToolSrc.includes('allow-same-origin'), 'miniprogram iframe is sandboxed without allow-same-origin');
assert.ok(mpToolSrc.includes("frame.allow = 'camera; microphone'") && mpToolSrc.includes('getUserMedia'), 'miniprogram supports browser camera permission and getUserMedia');
assert.ok(mpSandboxJs.includes('createCameraContext') && mpSandboxJs.includes('requestCamera') && mpSandboxJs.includes('cameraResult'), 'mp-sandbox wires createCameraContext and camera RPC');
const tgSandboxJs = fs.readFileSync(path.join(rootDir, 'web', 'tg-sandbox.js'), 'utf8');
new Function(tgSandboxJs);
assert.ok(!/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/.test(tgSandboxJs), 'no CDN hosts in web/tg-sandbox.js');
assert.ok(!/\beval\s*\(|new\s+Function\s*\(/.test(tgSandboxJs), 'no eval/new Function in web/tg-sandbox.js');
const tgToolSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'telegram.js'), 'utf8');
assert.ok(tgToolSrc.includes("'sandbox', 'allow-scripts allow-forms'") && !tgToolSrc.includes('allow-same-origin'), 'telegram iframe is sandboxed without allow-same-origin');
assert.ok(tgToolSrc.includes("frame.allow = 'camera; microphone'") && tgToolSrc.includes('getUserMedia'), 'telegram supports browser camera permission and getUserMedia');
assert.ok(tgSandboxJs.includes('requestCamera') && tgSandboxJs.includes('cameraResult'), 'tg-sandbox wires camera RPC');
const dySandboxJs = fs.readFileSync(path.join(rootDir, 'web', 'dy-sandbox.js'), 'utf8');
new Function(dySandboxJs);
assert.ok(!/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/.test(dySandboxJs), 'no CDN hosts in web/dy-sandbox.js');
assert.ok(!/\beval\s*\(|new\s+Function\s*\(/.test(dySandboxJs), 'no eval/new Function in web/dy-sandbox.js');
assert.ok(dySandboxJs.includes('DouyinXiaozhan') && dySandboxJs.includes('multiTouch') && dySandboxJs.includes('captureFrame'), 'dy-sandbox provides DouyinXiaozhan SDK, multiTouch & captureFrame');
assert.ok(dySandboxJs.includes('preserveDrawingBuffer: true') && dySandboxJs.includes('reportHitBoxes') && dySandboxJs.includes('canvas-ui'), 'dy-sandbox preserves WebGL buffer for sampling & runs 3-source safe-area audit');
assert.ok(
  dySandboxJs.includes('attachShadow') && dySandboxJs.includes('synthesizeClickIfTap') && dySandboxJs.includes('DOMContentLoaded')
  && dySandboxJs.includes('importmap') && dySandboxJs.includes('__dyRegisterCjs') && dySandboxJs.includes('XMLHttpRequest.prototype.send')
  && dySandboxJs.includes('HTMLMediaElement.prototype.play') && dySandboxJs.includes('window.Worker')
  && dySandboxJs.includes('makeStorageProxy') && dySandboxJs.includes('getMenuButtonBoundingClientRect')
  && dySandboxJs.includes('createInnerAudioContext') && dySandboxJs.includes('createRewardedVideoAd')
  && dySandboxJs.includes('getGameRecorderManager') && dySandboxJs.includes('requirePrivacyAuthorize')
  && dySandboxJs.includes('checkFeedGestureConflict') && dySandboxJs.includes('autoplayGuard')
  && dySandboxJs.includes('perfProfile') && dySandboxJs.includes('paintDomToContext'),
  'dy-sandbox covers Shadow-DOM chrome isolation, click synthesis, ESM/CJS/XHR/Audio/Worker/localStorage shims, full local tt.* SDK, gesture/autoplay/perf fidelity & composite capture'
);
assert.ok(
  dySandboxJs.includes('window.dy = dy') && dySandboxJs.includes('deferFeedReady')
  && dySandboxJs.includes('enterDetail') && dySandboxJs.includes('exitDetail')
  && dySandboxJs.includes('getScene') && dySandboxJs.includes('isInFeed')
  && dySandboxJs.includes('setBtnVisibility') && dySandboxJs.includes('onLifecycleChange')
  && dySandboxJs.includes('watchSafeArea') && dySandboxJs.includes('saveArchive')
  && dySandboxJs.includes('loadArchive') && dySandboxJs.includes('loadFont')
  && dySandboxJs.includes('setPreferredFramesPerSecond') && dySandboxJs.includes('512000')
  && dySandboxJs.includes('openplay.json') && dySandboxJs.includes("state.env.sdkMode === 'xiaozhan3' ? undefined : tt")
  && dySandboxJs.includes('package.landscape-btn-visibility-forbidden')
  && dySandboxJs.includes('h5.runtime-network') && dySandboxJs.includes('h5.socket')
  && dySandboxJs.includes('compat.rafStoppedAfterResume'),
  'dy-sandbox implements official Douyin Xiaozhan SDK 3.0 (window.dy), openplay.json dual-scene, 500KB archive, tt isolation & CLI rule guards'
);
const dyToolSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'douyin.js'), 'utf8');
assert.ok(dyToolSrc.includes("'sandbox', 'allow-scripts allow-forms'") && !dyToolSrc.includes('allow-same-origin'), 'douyin iframe is sandboxed without allow-same-origin');
assert.ok(dyToolSrc.includes("frame.allow = 'camera; microphone'") && dyToolSrc.includes('__DOUYIN_SIM__') && dyToolSrc.includes('window.WebIDEToolModules') && dyToolSrc.includes('pendingRpc.get(p.reqId)'), 'douyin registers on WebIDEToolModules, unwraps rpcReply payload, supports camera permission and __DOUYIN_SIM__ Agent API');
assert.ok(dyToolSrc.includes('getDevices') && dyToolSrc.includes('sweepResolutions') && dyToolSrc.includes('scheduleComplianceAudit') && dyToolSrc.includes('reportHitBoxes'), 'douyin exposes getDevices, sweepResolutions, auto compliance audit & reportHitBoxes docs');
assert.ok(
  dyToolSrc.includes('setEnv') && dyToolSrc.includes('triggerLifecycle') && dyToolSrc.includes('setSensor')
  && dyToolSrc.includes('getNetworkLogs') && dyToolSrc.includes('webide_dy_sim_v1')
  && dyToolSrc.includes("id: 'gesture'") && dyToolSrc.includes("id: 'extlinks'") && dyToolSrc.includes("id: 'aigc'") && dyToolSrc.includes("id: 'runtime'")
  && !/\/proxy\/|\/session/.test(dyToolSrc),
  'douyin exposes env/lifecycle/sensor/network APIs, 12-point compliance audit, browser-local persistence, and zero server upload/proxy calls'
);
assert.ok(
  dyToolSrc.includes('xiaozhanSdk3') && dyToolSrc.includes('runCliCheck')
  && dyToolSrc.includes('enterDetail') && dyToolSrc.includes('exitDetail')
  && dyToolSrc.includes('setSdkMode') && dyToolSrc.includes('getArchive')
  && dyToolSrc.includes('h5.legacy-sdk') && dyToolSrc.includes('h5.lifecycle-dispose')
  && dyToolSrc.includes('50 * 1024 * 1024'),
  'douyin includes SDK 3.0 dual-scene template, CLI check rules, scene/archive Agent APIs & 50 MiB official ZIP check'
);
assert.equal((dyToolSrc.match(/\bbuildZipBlob\s*\(/g) || []).length, 2, 'douyin calls buildZipBlob only on explicit export (definition + expBtn.onclick)');
assert.ok(
  dyToolSrc.includes('estimateZipBytes') && dyToolSrc.includes('getStaticAudit')
  && dyToolSrc.includes('filesVersion') && dyToolSrc.includes('patchQaLiveDom')
  && dyToolSrc.includes('scheduleDevRender') && dyToolSrc.includes('flushPersist'),
  'douyin caches static audit, estimates ZIP bytes in O(n), patches QA DOM in place, coalesces DevTools renders & debounces persistence'
);
assert.ok(
  dySandboxJs.includes('assetUrlCache') && dySandboxJs.includes('assetBytesCache') && dySandboxJs.includes('lastPixelSampleTs'),
  'dy-sandbox caches decoded assets & throttles pixel readback sampling'
);
assert.ok(
  dySandboxJs.includes('encodeStorageEntry') && dySandboxJs.includes('decodeStorageEntry'),
  'dy-sandbox preserves original value types for tt storage entries'
);
{
  const encStart = dySandboxJs.indexOf('function encodeStorageEntry(v)');
  const decEnd = dySandboxJs.indexOf('function storageTotalBytes()');
  assert.ok(encStart > -1 && decEnd > encStart, 'locate storage codec helpers in dy-sandbox.js');
  const { encodeStorageEntry, decodeStorageEntry } = new Function(
    `${dySandboxJs.slice(encStart, decEnd)}\nreturn { encodeStorageEntry, decodeStorageEntry };`
  )();
  for (const s of ['{"level":3,"hp":100}', '123', 'true', 'null', '[]', '']) {
    const out = decodeStorageEntry(encodeStorageEntry(s));
    assert.strictEqual(typeof out, 'string', `JSON-looking string ${JSON.stringify(s)} must stay string`);
    assert.strictEqual(out, s, `string roundtrip mismatch for ${JSON.stringify(s)}`);
  }
  const obj = { level: 3, items: [1, 2] };
  const objOut = decodeStorageEntry(encodeStorageEntry(obj));
  assert.deepStrictEqual(objOut, obj);
  assert.notStrictEqual(objOut, obj, 'object storage entry must decode as fresh clone');
  assert.deepStrictEqual(decodeStorageEntry(encodeStorageEntry([1, 2])), [1, 2]);
  assert.strictEqual(decodeStorageEntry(encodeStorageEntry(2048)), 2048);
  assert.strictEqual(decodeStorageEntry(encodeStorageEntry(true)), true);
  assert.strictEqual(decodeStorageEntry(encodeStorageEntry(null)), null);
  assert.strictEqual(decodeStorageEntry(encodeStorageEntry(undefined)), '');
  assert.strictEqual(decodeStorageEntry('{"level":3}'), '{"level":3}');
  assert.strictEqual(decodeStorageEntry(undefined), '');
}
{
  const toolsCss = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'tools.css'), 'utf8');
  assert.ok(/\.mp-bezel\s*\{[^}]*box-sizing:\s*content-box/.test(toolsCss), '.mp-bezel must use box-sizing: content-box so border does not steal viewport px');
  const rectStart = dySandboxJs.indexOf('function getMenuButtonRect()');
  const metricsEnd = dySandboxJs.indexOf('function applyDprOverride()');
  assert.ok(rectStart > -1 && metricsEnd > rectStart, 'locate safe-area helpers in dy-sandbox.js');
  const makeCalc = new Function(
    'window', 'state',
    `${dySandboxJs.slice(rectStart, metricsEnd)}\nreturn getSafeAreaMetrics;`
  );
  const ip15 = { id: 'iphone15', name: 'iPhone 15 / 15 Pro', width: 393, height: 852, dpr: 3, notch: 'island', platform: 'ios' };
  const landDetail = makeCalc({ innerWidth: 852, innerHeight: 393 }, { device: ip15, orientation: 'landscape', scene: 'detail', feedChrome: true, keyboardHeight: 0 })();
  assert.strictEqual(landDetail.top, 0);
  assert.strictEqual(landDetail.bottom, 21);
  assert.strictEqual(landDetail.left, 44);
  assert.strictEqual(landDetail.right, 16);
  assert.strictEqual(landDetail.safeArea.height, 372);
  assert.strictEqual(landDetail.safeArea.width, 792);
  const landFeed = makeCalc({ innerWidth: 852, innerHeight: 393 }, { device: ip15, orientation: 'landscape', scene: 'feed', feedChrome: true, keyboardHeight: 0 })();
  assert.strictEqual(landFeed.top, 0);
  assert.strictEqual(landFeed.bottom, 48);
  assert.strictEqual(landFeed.left, 44);
  assert.strictEqual(landFeed.right, 62);
  assert.strictEqual(landFeed.safeArea.height, 345);
  assert.strictEqual(landFeed.safeArea.width, 746);
  const portFeed = makeCalc({ innerWidth: 393, innerHeight: 852 }, { device: ip15, orientation: 'portrait', scene: 'feed', feedChrome: true, keyboardHeight: 0 })();
  assert.strictEqual(portFeed.top, 99);
  assert.strictEqual(portFeed.bottom, 148);
  assert.strictEqual(portFeed.safeArea.height, 605);
  assert.strictEqual(portFeed.symLeft, 68);
  assert.strictEqual(portFeed.symRight, 325);
  assert.strictEqual(portFeed.symWidth, 257);
  const portDetail = makeCalc({ innerWidth: 393, innerHeight: 852 }, { device: ip15, orientation: 'portrait', scene: 'detail', feedChrome: true, keyboardHeight: 0 })();
  assert.strictEqual(portDetail.top, 99);
  assert.strictEqual(portDetail.bottom, 34);
  assert.strictEqual(portDetail.right, 0);
  assert.strictEqual(portDetail.safeArea.height, 719);
}
assert.ok(
  dySandboxJs.includes('nonBlackRatio') && dySandboxJs.includes('captureFirstScreenPng')
  && dySandboxJs.includes('captureFirstScreen') && dySandboxJs.includes('coldStartDetail')
  && dySandboxJs.includes('h5.android-canvas-compat') && dySandboxJs.includes('symWidth')
  && dySandboxJs.includes('EVENT_DISCONNECTED') && dySandboxJs.includes('subPackages'),
  'dy-sandbox supports official creator.douyin.com non-black ratio, 1x first-screen PNG, cold-start detail, Android Canvas 2D compat guard, symmetric safe area, disconnected lifecycle & subPackages'
);
assert.ok(
  dyToolSrc.includes('package.openplay-schema') && dyToolSrc.includes('h5.first-screen-non-black')
  && dyToolSrc.includes('h5.ios-virtual-pay') && dyToolSrc.includes('h5.android-canvas-compat')
  && dyToolSrc.includes('h5.audio-size') && dyToolSrc.includes('exportFirstScreenPng')
  && dyToolSrc.includes('coldStartDetail') && dyToolSrc.includes('runRoundtripSelftest')
  && dyToolSrc.includes('dpr-1-feed-first-screen.png'),
  'douyin includes official CLI/creator rules (openplay schema, non-black, iOS virtual pay, Android canvas compat, audio size) & self-test Agent APIs'
);
assert.ok(
  mpToolSrc.includes('scheduleDevRender') && mpSandboxJs.includes('devtoolsSnapTimer') && tgToolSrc.includes('scheduleDevRender'),
  'miniprogram and telegram simulators coalesce DevTools renders and snapshot dumps'
);
const devicesSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'devices.js'), 'utf8');
for (const brand of ['Apple', 'Google', 'Samsung', 'Xiaomi', 'OPPO', 'vivo', 'OnePlus']) {
  assert.ok(devicesSrc.includes(`brand: '${brand}'`), `devices.js covers ${brand}`);
}
assert.ok(devicesSrc.includes('WebIDEDeviceCatalog') && devicesSrc.includes('populateDeviceSelect') && (devicesSrc.match(/id:\s*'/g) || []).length >= 55, 'devices.js exports WebIDEDeviceCatalog with >= 55 devices');
const androidPresetsSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'android.js'), 'utf8');
assert.ok(androidPresetsSrc.includes("brand: 'OPPO'") && androidPresetsSrc.includes("brand: 'vivo'") && androidPresetsSrc.includes("brand: 'OnePlus'"), 'android.js DEVICE_PRESETS covers OPPO, vivo & OnePlus');
const manifestSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'manifest.js'), 'utf8');
assert.equal((manifestSrc.match(/\{\s*id:\s*'[a-z0-9]+',\s*cat:\s*'/g) || []).length, 98, 'toolbox manifest registers all 98 Tier A + E + B tools');
assert.equal((manifestSrc.match(/tier:\s*'A'/g) || []).length, 41, 'toolbox manifest registers 41 Tier A local tools');
assert.equal((manifestSrc.match(/tier:\s*'E'/g) || []).length, 48, 'toolbox manifest registers 48 Tier E HeyPuter/everything tools');
assert.equal((manifestSrc.match(/tier:\s*'B'/g) || []).length, 9, 'toolbox manifest registers 9 Tier B Companion tools');
const everythingSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'everything.js'), 'utf8');
const sandboxMatch = everythingSrc.match(/frame\.setAttribute\(\s*'sandbox',\s*'([^']+)'\s*\)/);
assert.ok(everythingSrc.includes("credentialless") && everythingSrc.includes("referrerPolicy = 'no-referrer'") && sandboxMatch && !sandboxMatch[1].includes('allow-top-navigation'), 'everything.js embeds upstream apps in isolated credentialless iframe without allow-top-navigation');
const tierEIds = [...manifestSrc.matchAll(/\{\s*id:\s*'([a-z0-9]+)',\s*cat:\s*'[^']+',\s*tier:\s*'E'/g)].map(m => m[1]);
assert.equal(tierEIds.length, 48, '48 Tier E tool IDs parsed from manifest');
for (const eid of tierEIds) {
  assert.ok(new RegExp(`\\b${eid}:\\s*\\{\\s*url:\\s*'https://[a-z0-9-]+\\.puter\\.com/'`).test(everythingSrc), `everything.js maps ${eid} to an HTTPS *.puter.com URL`);
}
for (const um of everythingSrc.matchAll(/url:\s*'([^']+)'/g)) {
  assert.match(um[1], /^https:\/\/[a-z0-9-]+\.puter\.com\/(?:\?lang=zh-Hans)?$/, `strict puter.com URL: ${um[1]}`);
}
assert.ok(!/id:\s*'translator'/.test(manifestSrc), 'toolbox manifest removes translator tool');
assert.ok(!fs.readFileSync(path.join(rootDir, 'web', 'tools', 'extra.js'), 'utf8').includes('mymemory.translated.net'), 'extra.js removes MyMemory translator endpoint');
assert.ok(/id:\s*'android',\s*cat:\s*'sys'/.test(manifestSrc), 'toolbox manifest registers android tool under sys');
assert.ok(/id:\s*'miniprogram',\s*cat:\s*'sys'/.test(manifestSrc), 'toolbox manifest registers miniprogram tool under sys');
assert.ok(/id:\s*'telegram',\s*cat:\s*'sys'/.test(manifestSrc), 'toolbox manifest registers telegram tool under sys');
assert.ok(/id:\s*'douyin',\s*cat:\s*'sys'/.test(manifestSrc), 'toolbox manifest registers douyin tool under sys');
assert.ok(/id:\s*'remote',\s*cat:\s*'sys'/.test(manifestSrc), 'toolbox manifest registers remote tool under sys');
assert.ok(/id:\s*'screenshot'/.test(manifestSrc), 'toolbox manifest registers screenshot tool');
for (const docId of ['wordview', 'excelview', 'pptview', 'pdfview']) {
  assert.ok(new RegExp(`id:\\s*'${docId}',\\s*cat:\\s*'media'`).test(manifestSrc), `toolbox manifest registers ${docId} under media`);
}
assert.ok(!/id:\s*'tunnels'/.test(manifestSrc), 'toolbox manifest removes tunnels tool');
assert.ok(html.includes('<script src="/app.js"></script>'), 'index.html loads /app.js');
assert.ok(html.includes('<link rel="stylesheet" href="/app.css">'), 'index.html loads /app.css');
assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')), 'index.html has no inline executable script');
assert.ok(!/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/.test(html + appJs), 'no CDN script/style hosts remain in the app');
// GitHub token: sessionStorage only, legacy localStorage copy deleted, never persisted.
assert.ok(appJs.includes('sessionStorage.webideGhToken'), 'gh token stored in sessionStorage');
assert.ok(appJs.includes("localStorage.removeItem('webideGhToken')"), 'legacy localStorage gh token is deleted');
assert.ok(!/localStorage\.webideGhToken\s*=/.test(appJs) && !appJs.includes('localStorage.webideGhToken ||'), 'gh token is never written to/read from localStorage');
// Extension feature is temporarily disabled; sandbox code stays isolated if re-enabled.
assert.ok(appJs.includes('const EXTENSIONS_ENABLED = false;'), 'extensions feature flag is disabled');
assert.ok(appJs.includes("setAttribute('sandbox', 'allow-scripts')"), 'extension host iframe is sandboxed without allow-same-origin');
assert.ok(!appJs.includes('__webideExtDefine'), 'page no longer defines the in-page extension factory hook');
assert.ok(extHostJs.includes('__webideExtDefine'), 'extension factory hook lives in the sandbox host');
// Step 3 (companion): the execution layer is a separate user-run program, never part of
// the server. It must parse, bind loopback in the page's CSP only, and the pairing token
// is sessionStorage-only in the page.
const caddySrc = fs.readFileSync(path.join(rootDir, 'Caddyfile'), 'utf8');
assert.ok(/^\s*ask\s+http:\/\/webide:47321\/tls-ask\s*$/m.test(caddySrc), 'Caddyfile enables on_demand_tls ask endpoint by default');
assert.ok(/^https:\/\/\s*\{/m.test(caddySrc) && /^\s*on_demand\s*$/m.test(caddySrc), 'Caddyfile enables https:// on_demand catch-all for tool subdomains');

const bridgeSrc = fs.readFileSync(path.join(rootDir, 'bridge.mjs'), 'utf8');
const toolSeoStart = bridgeSrc.indexOf('const TOOL_SEO = {');
const toolSeoEnd = bridgeSrc.indexOf('\n// Legacy/alias subdomains', toolSeoStart);
assert.ok(toolSeoStart > -1 && toolSeoEnd > toolSeoStart, 'bridge.mjs defines TOOL_SEO');
const toolSeoKeys = new Set([...bridgeSrc.slice(toolSeoStart, toolSeoEnd).matchAll(/^  "([a-z0-9]+)": \{/gm)].map(m => m[1]));
const allManifestIds = [...manifestSrc.matchAll(/\{\s*id:\s*'([a-z0-9]+)',\s*cat:\s*'/g)].map(m => m[1]);
assert.equal(allManifestIds.length, 98, '98 manifest IDs parsed for TOOL_SEO check');
const missingSeo = allManifestIds.filter(id => !toolSeoKeys.has(id));
assert.deepEqual(missingSeo, [], `every manifest tool has a TOOL_SEO entry (missing: ${missingSeo.join(', ')})`);
const wasmdroidFile = path.join(rootDir, 'wasmdroid.mjs');
const remoteSignalFile = path.join(rootDir, 'remote-signal.mjs');
const companionFile = path.join(rootDir, 'companion', 'companion.mjs');
assert.equal(spawnSync(process.execPath, ['--check', wasmdroidFile]).status, 0, 'wasmdroid parses');
assert.equal(spawnSync(process.execPath, ['--check', remoteSignalFile]).status, 0, 'remote-signal parses');
assert.equal(spawnSync(process.execPath, ['--check', companionFile]).status, 0, 'companion parses');
assert.ok(bridgeSrc.includes('ws://127.0.0.1:*') && bridgeSrc.includes('wss://127.0.0.1:*') && bridgeSrc.includes('wss://localhost:*') && bridgeSrc.includes('http://localhost:*'), 'app CSP connect-src allows loopback companion (ws/wss) only');
assert.ok(bridgeSrc.includes("object-src 'self' blob:"), 'app CSP allows blob object-src for local PDF preview');
assert.ok(!/connect-src[^;]*https:\/\/\*/.test(bridgeSrc), 'connect-src has no wildcard hosts');
assert.ok(appJs.includes('webideCompToken') && appJs.includes("sessionStorage.getItem('webideCompToken')"), 'companion token kept in sessionStorage');
assert.ok(!appJs.includes('localStorage.webideComp'), 'companion token never touches localStorage');
assert.ok(appJs.includes("'/term?token='"), 'companion terminal connects over authenticated WebSocket');
// Step 4 (incremental snapshots): content-addressed blobs (SHA-256), manifest snapshot
// records (no inline content in new writers), OPFS backend with IndexedDB fallback.
assert.ok(appJs.includes("createObjectStore('blobs'") && appJs.includes('IDB_VER = 2'), 'blobs object store exists (IDB v2)');
assert.ok(appJs.includes("crypto.subtle.digest('SHA-256'"), 'blob ids are SHA-256 content hashes');
assert.ok(appJs.includes("getDirectoryHandle('webide-blobs'") && appJs.includes('navigator.storage?.getDirectory'), 'OPFS blob backend is feature-detected');
assert.ok(appJs.includes('async function snapshotPut') && appJs.includes('async function snapshotBytes'), 'snapshot manifest helpers exist');
assert.ok(!/dbPut\('snapshots', \{[^}]*\bcontent:/.test(appJs) && !appJs.includes('snapRecs'), 'no snapshot writer inlines file content anymore');
// Option (a) distribution: npm package + one-command CLI launcher.
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const cliFile = path.join(rootDir, 'bin', 'webcoder.mjs');
assert.equal(pkg.name, 'webcoder', 'npm package name is webcoder');
assert.equal(pkg.bin?.webcoder, 'bin/webcoder.mjs', 'package exposes the webcoder bin');
assert.ok(pkg.files?.includes('bridge.mjs') && pkg.files?.includes('web/'), 'published files cover server + frontend');
assert.equal(spawnSync(process.execPath, ['--check', cliFile]).status, 0, 'CLI parses');
const cliSrc = fs.readFileSync(cliFile, 'utf8');
assert.ok(cliSrc.includes("'.webcoder'") && cliSrc.includes('run.json'), 'CLI keeps run state under ~/.webcoder');
assert.ok(cliSrc.includes('47321'), 'CLI has a base port to scan from');

const sleep = ms => new Promise(r => setTimeout(r, ms));
function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}
async function waitReady(baseUrl) {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(baseUrl + '/health'); if (r.ok) return; } catch {}
    await sleep(100);
  }
  throw new Error('Bridge did not become ready: ' + baseUrl);
}

function rawHttp(port, reqPath, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers }, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const PORT = await getFreePort(), B = `http://127.0.0.1:${PORT}`;
const bridge = spawn(process.execPath, [path.join(rootDir, 'bridge.mjs')], {
  env: { ...process.env, HOME: home, WEBIDE_PORT: PORT },
  stdio: 'inherit',
});

let prodBridge = null, companionProc = null;
try {
  await waitReady(B);
  const f = (p, o = {}) => fetch(B + p, o);

  // Page, CSP & security/robots headers
  const page = await f('/');
  assert.equal(page.status, 200, 'serves index.html');
  const pageHtml = await page.text();
  assert.match(pageHtml, /<script src="\/app\.js\?v=[0-9a-f]{12}"><\/script>/, 'index.html pins app.js by content version (no stale-bundle mismatch)');
  assert.match(pageHtml, /href="\/app\.css\?v=[0-9a-f]{12}"/, 'index.html pins app.css by content version');
  assert.equal((await f(pageHtml.match(/src="(\/app\.js\?v=[0-9a-f]+)"/)[1])).status, 200, 'versioned /app.js URL is served');
  const csp = page.headers.get('content-security-policy') || '';
  assert.ok(csp.includes('script-src') && csp.includes('blob:') && !csp.includes("'unsafe-eval'"), 'CSP allows blob scripts without unsafe-eval');
  const scriptSrc = (csp.match(/script-src[^;]*/) || [''])[0];
  assert.ok(scriptSrc.includes("'self'") && !scriptSrc.includes("'unsafe-inline'") && (scriptSrc.match(/https?:[^\s;]+/g) || []).join() === 'https://static.cloudflareinsights.com', 'CSP script-src is same-origin plus the Cloudflare analytics beacon only, no unsafe-inline, no other CDN');
  const frameSrc = (csp.match(/frame-src[^;]*/) || [''])[0];
  assert.ok(frameSrc.includes("'self'") && frameSrc.includes('https://*.puter.com') && !frameSrc.includes('https://* '), 'CSP frame-src allows same-origin and *.puter.com only');
  // Plain http: (e.g. an intranet GitLab without HTTPS) only for a page opened locally, never behind a proxy
  const connectSrc = hdr => (hdr.match(/connect-src[^;]*/) || [''])[0].split(/\s+/);
  if (/\/\/(127\.0\.0\.1|localhost)[:/]/.test(B)) assert.ok(connectSrc(csp).includes('http:'), 'local page CSP allows plain http: (intranet GitLab)');
  const proxied = await f('/', { headers: { 'x-forwarded-for': '203.0.113.7', 'x-forwarded-proto': 'https' } });
  assert.ok(!connectSrc(proxied.headers.get('content-security-policy') || '').includes('http:'), 'proxied / public page CSP keeps http: blocked');

  // Split static assets: app bundles, sandbox host page, self-hosted vendor tree
  const appJsRes = await f('/app.js');
  assert.equal(appJsRes.status, 200, 'serves /app.js');
  assert.ok((appJsRes.headers.get('content-type') || '').includes('javascript'), '/app.js is javascript');
  const appEtag = appJsRes.headers.get('etag');
  assert.ok(appEtag, '/app.js has an etag');
  assert.equal((await f('/app.js', { headers: { 'if-none-match': appEtag } })).status, 304, '/app.js honours If-None-Match');
  assert.equal((await f('/app.css')).status, 200, 'serves /app.css');
  const extHostRes = await f('/ext-host.html');
  assert.equal(extHostRes.status, 404, '/ext-host.html is disabled');
  assert.equal((await f('/ext-host.js')).status, 404, '/ext-host.js is disabled');
  const loaderRes = await f('/vendor/monaco/min/vs/loader.js');
  assert.equal(loaderRes.status, 200, 'serves self-hosted Monaco loader');
  assert.ok((loaderRes.headers.get('cache-control') || '').includes('immutable'), 'vendor assets are immutable-cached');
  assert.equal((await f('/vendor/xterm/xterm.js')).status, 200, 'serves self-hosted xterm');
  for (const tf of toolJsFiles) {
    const tr = await f(`/tools/${tf}`);
    assert.equal(tr.status, 200, `serves /tools/${tf}`);
    assert.ok((tr.headers.get('content-type') || '').includes('javascript'), `/tools/${tf} is javascript`);
  }
  assert.equal((await f('/tools/tools.css')).status, 200, 'serves /tools/tools.css');
  assert.notEqual((await f('/tools/../bridge.mjs')).status, 200, 'tools traversal outside web/ is never served');
  // Companion self-host & smart bootstrap installers (also verify Dockerfile & CLI User-Agents work)
  const dockerfile = fs.readFileSync(path.join(rootDir, 'Dockerfile'), 'utf8');
  assert.ok(
    dockerfile.includes('companion/companion.mjs') && dockerfile.includes('companion/install.sh') && dockerfile.includes('companion/install.ps1'),
    'Dockerfile copies companion bootstrap scripts and companion.mjs'
  );
  const compDl = await f('/companion/companion.mjs?dl=1');
  assert.equal(compDl.status, 200, 'serves /companion/companion.mjs');
  assert.ok((compDl.headers.get('content-disposition') || '').includes('webide-companion.mjs'), 'dl=1 sets attachment disposition');
  const instShRes = await f('/companion/install.sh', { headers: { 'user-agent': 'curl/8.7.1' } });
  assert.equal(instShRes.status, 200, 'curl user-agent can fetch /companion/install.sh');
  const instSh = await instShRes.text();
  assert.ok(instSh.includes(`ORIGIN="${B}"`) && instSh.includes('have_node18'), 'install.sh fills origin and checks Node >= 18');
  const instPsRes = await f('/companion/install.ps1', { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT; Windows NT 10.0; en-US) WindowsPowerShell/5.1.19041.4412' } });
  assert.equal(instPsRes.status, 200, 'PowerShell user-agent can fetch /companion/install.ps1');
  const instPs = await instPsRes.text();
  assert.ok(instPs.includes(`$Origin = '${B}'`) && instPs.includes('Get-Command node'), 'install.ps1 fills origin and checks Node');
  assert.ok(instSh.includes('MODE="ssh"') && !instSh.includes('%COMP_MODE%') && !instSh.includes('%COMP_TOOL%'), 'install.sh replaces mode and tool placeholders');

  // Sys-tools smart auto-detect bootstrapper routes (/companion/install-sys.sh, /companion/install-sys/<tool>.sh/.ps1)
  const sysShRes = await f('/companion/install-sys.sh', { headers: { 'user-agent': 'curl/8.7.1' } });
  assert.equal(sysShRes.status, 200, 'curl user-agent can fetch /companion/install-sys.sh');
  const sysSh = await sysShRes.text();
  assert.ok(sysSh.includes('MODE="sys"') && sysSh.includes('--enable-sys-tools') && !sysSh.includes('%COMP_MODE%'), 'install-sys.sh enables sys-tools for Node and Node-free native fallback');
  const sysMonShRes = await f('/companion/install-sys/sysmon.sh', { headers: { 'user-agent': 'curl/8.7.1' } });
  assert.equal(sysMonShRes.status, 200, 'serves /companion/install-sys/sysmon.sh');
  const sysMonSh = await sysMonShRes.text();
  assert.ok(sysMonSh.includes('TOOL="sysmon"') && sysMonSh.includes('--enable-sys-tools'), 'install-sys/sysmon.sh sets TOOL=sysmon');
  const portsPsRes = await f('/companion/install-sys/ports.ps1', { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT; Windows NT 10.0; en-US) WindowsPowerShell/5.1.19041.4412' } });
  assert.equal(portsPsRes.status, 200, 'PowerShell user-agent can fetch /companion/install-sys/ports.ps1');
  const portsPs = await portsPsRes.text();
  assert.ok(portsPs.includes("$Mode = 'sys'") && portsPs.includes("$Tool = 'ports'") && portsPs.includes('--enable-sys-tools'), 'install-sys/ports.ps1 enables sys-tools with Tool=ports');
  assert.equal((await f('/companion/install-sys/unknown.sh', { headers: { 'user-agent': 'curl/8.7.1' } })).status, 403, 'unknown tool installer blocked for curl UA');

  // Toolbox shell.js includes Node-free auto-probe and 5-platform manual download onboarding for sys tools
  const shellSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'shell.js'), 'utf8');
  assert.ok(shellSrc.includes('/companion/install-sys/') && shellSrc.includes('webide-ssh-bridge-darwin-arm64') && shellSrc.includes('webide-ssh-bridge-linux-arm64') && shellSrc.includes('127.0.0.1:47399') && shellSrc.includes('/health'), 'shell.js provides smart auto-detect + manual downloads for all sys tools');
  const compCliRes = await f('/companion/companion.mjs', { headers: { 'user-agent': 'curl/8.7.1' } });
  assert.equal(compCliRes.status, 200, 'curl user-agent can fetch /companion/companion.mjs');
  assert.notEqual((await f('/companion/../bridge.mjs')).status, 200, 'companion traversal outside companion/ is never served');
  assert.notEqual((await f('/vendor/../bridge.mjs')).status, 200, 'static traversal outside web/ is never served');
  assert.notEqual((await f('/vendor/%2e%2e/bridge.mjs')).status, 200, 'encoded static traversal is never served');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.ok((page.headers.get('x-robots-tag') || '').startsWith('index'), 'app page is indexable');
  assert.ok(pageHtml.includes(`<link rel="canonical" href="${B}/">`) && !pageHtml.includes('%ORIGIN%') && !pageHtml.includes('%TOOLS_V%') && !pageHtml.includes('%TOOL_ID%') && !pageHtml.includes('%TOOL_BASE%'), 'absolute canonical, tools version, and tool subdomain placeholders filled');
  assert.ok(pageHtml.includes('<meta name="webide-tool" content="">') && pageHtml.includes('<meta name="webide-tool-base" content="localhost">'), 'root page clears webide-tool and sets localhost base');

  // Tool subdomain direct-open routing on *.localhost (no config required)
  const BROWSER_UA = 'Mozilla/5.0 TestBrowser/1.0';
  const jsonSubRes = await rawHttp(PORT, '/', 'GET', { host: `json.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(jsonSubRes.status, 200, 'serves json.localhost tool subdomain');
  assert.ok(jsonSubRes.body.includes('<meta name="webide-tool" content="json">'), 'injects webide-tool=json');
  assert.ok(jsonSubRes.body.includes('<meta name="webide-tool-base" content="localhost">'), 'injects webide-tool-base=localhost');
  assert.ok(jsonSubRes.body.includes('<title>JSON Formatter &amp; Validator Online'), 'sets long-tail SEO title on subdomain');
  assert.ok(jsonSubRes.body.includes('<meta name="twitter:title" content="JSON Formatter &amp; Validator Online'), 'sets tool-specific twitter:title on subdomain');
  assert.ok(jsonSubRes.body.includes('<meta name="keywords" content="json formatter online'), 'sets tool-specific keywords on subdomain');
  assert.ok(jsonSubRes.body.includes('<noscript><main><h1>JSON &amp; Models'), 'injects tool-specific noscript summary');
  const jsonLdSub = jsonSubRes.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(jsonLdSub, 'tool subdomain includes JSON-LD');
  const jsonGraphSub = JSON.parse(jsonLdSub[1])['@graph'];
  assert.ok(jsonGraphSub.some(n => n['@type'] === 'WebApplication' && n.url === `http://json.localhost:${PORT}/`), 'tool subdomain JSON-LD includes WebApplication');
  assert.ok(jsonGraphSub.some(n => n['@type'] === 'BreadcrumbList'), 'tool subdomain JSON-LD includes BreadcrumbList');
  assert.ok(jsonGraphSub.some(n => n['@type'] === 'FAQPage'), 'tool subdomain JSON-LD includes FAQPage');
  const jsonSitemap = await rawHttp(PORT, '/sitemap.xml', 'GET', { host: `json.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(jsonSitemap.status, 200);
  assert.ok(jsonSitemap.body.includes(`<loc>http://json.localhost:${PORT}/</loc>`), 'tool subdomain sitemap lists its own root');
  const mainSitemap = await rawHttp(PORT, '/sitemap.xml', 'GET', { host: `localhost:${PORT}`, 'user-agent': BROWSER_UA });
  const mainLocs = [...mainSitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.equal(mainLocs.length, 101, 'main sitemap lists 3 pages + 98 tools');
  assert.equal(new Set(mainLocs).size, 101, 'main sitemap has no duplicate URLs');
  assert.ok(mainLocs.includes(`http://json.localhost:${PORT}/`), 'main sitemap lists tool subdomains');
  assert.ok(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(mainSitemap.body), 'main sitemap includes lastmod');
  assert.ok(jsonSubRes.body.includes('class="seo-static"') && jsonSubRes.body.includes('<h1>JSON Formatter'), 'tool subdomain serves visible SEO section with H1');
  assert.ok(pageHtml.includes('class="seo-static"') && pageHtml.includes('json formatter online') === false && pageHtml.includes('JSON Formatter'), 'root serves visible SEO section with tool directory links');
  const enSlash = await rawHttp(PORT, '/en/?x=1', 'GET', { host: `localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(enSlash.status, 301, '/en/ redirects instead of 401');
  assert.equal(enSlash.headers.location, `http://localhost:${PORT}/en?x=1`, '/en/ redirect keeps query');
  const zhSlash = await rawHttp(PORT, '/zh/', 'GET', { host: `localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(zhSlash.status, 301, '/zh/ redirects instead of 401');
  const aliasRes = await rawHttp(PORT, '/?a=1', 'GET', { host: `androidtools.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(aliasRes.status, 301, 'androidtools alias subdomain redirects');
  assert.equal(aliasRes.headers.location, `http://android.localhost:${PORT}/?a=1`, 'alias redirect targets canonical android subdomain');
  for (const esub of ['spreadsheet', 'photostudio', 'cad', 'studio3d', 'crm', 'chess', 'apic']) {
    assert.ok(mainLocs.includes(`http://${esub}.localhost:${PORT}/`), `main sitemap lists ${esub} subdomain`);
  }
  for (const [esub, expTitle, expCat] of [
    ['spreadsheet', 'Free Online Spreadsheet', 'BusinessApplication'],
    ['photostudio', 'Free Online Photo Editor', 'DesignApplication'],
    ['studio3d', 'Free Online 3D Modeling', 'DesignApplication'],
    ['chess', 'Play Chess Online Free', 'GameApplication'],
    ['apic', 'Online API Client', 'DeveloperApplication'],
  ]) {
    const er = await rawHttp(PORT, '/', 'GET', { host: `${esub}.localhost:${PORT}`, 'user-agent': BROWSER_UA });
    assert.equal(er.status, 200, `serves ${esub}.localhost subdomain`);
    assert.ok(er.body.includes(`<meta name="webide-tool" content="${esub}">`), `injects webide-tool=${esub}`);
    assert.ok(er.body.includes(`<title>${expTitle}`), `sets long-tail SEO title for ${esub}`);
    assert.ok(er.body.includes('class="seo-static"') && er.body.includes(`<h1>${expTitle}`), `${esub} serves visible SEO section with H1`);
    assert.ok(er.body.includes('https://github.com/HeyPuter/everything'), `attributes HeyPuter/everything on ${esub}`);
    const eld = er.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    const egraph = JSON.parse(eld[1])['@graph'];
    const eapp = egraph.find(n => n['@type'] === 'WebApplication');
    assert.equal(eapp?.applicationCategory, expCat, `${esub} JSON-LD applicationCategory is ${expCat}`);
  }
  assert.equal((await rawHttp(PORT, '/', 'GET', { host: `translator.localhost:${PORT}`, 'user-agent': BROWSER_UA })).status, 403, 'rejects removed translator subdomain');
  const jsonRobots = await rawHttp(PORT, '/robots.txt', 'GET', { host: `json.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.ok(jsonRobots.body.includes(`Sitemap: http://localhost:${PORT}/sitemap.xml`), 'tool robots.txt references the main sitemap');
  const jsonSess = await rawHttp(PORT, '/session', 'POST', { host: `json.localhost:${PORT}`, origin: `http://json.localhost:${PORT}`, 'sec-fetch-site': 'same-origin', 'user-agent': BROWSER_UA });
  assert.equal(jsonSess.status, 200, 'issues session on tool subdomain origin');
  const androidJsRes = await f('/tools/android.js');
  assert.equal(androidJsRes.status, 200, 'serves /tools/android.js');
  const remoteJsRes = await f('/tools/remote.js');
  assert.equal(remoteJsRes.status, 200, 'serves /tools/remote.js');
  const remoteSubRes = await rawHttp(PORT, '/', 'GET', { host: `remote.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(remoteSubRes.status, 200, 'serves remote.localhost tool subdomain');
  assert.ok(remoteSubRes.body.includes('<meta name="webide-tool" content="remote">'), 'injects webide-tool=remote');
  assert.ok(remoteSubRes.body.includes('<title>Remote Desktop in Browser'), 'sets tool-specific title on remote subdomain');
  const androidSubRes = await rawHttp(PORT, '/', 'GET', { host: `android.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(androidSubRes.status, 200, 'serves android.localhost tool subdomain');
  assert.ok(androidSubRes.body.includes('<meta name="webide-tool" content="android">'), 'injects webide-tool=android');
  assert.ok(androidSubRes.body.includes('<title>Android Emulator in Your Browser'), 'sets tool-specific title on android subdomain');
  const mpHtmlRes = await f('/mp-sandbox.html');
  assert.equal(mpHtmlRes.status, 200, 'serves /mp-sandbox.html');
  assert.equal(mpHtmlRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'mp-sandbox.html sets COEP credentialless');
  assert.equal(mpHtmlRes.headers.get('x-frame-options'), 'SAMEORIGIN', 'mp-sandbox.html sets X-Frame-Options SAMEORIGIN');
  const mpCsp = mpHtmlRes.headers.get('content-security-policy') || '';
  assert.ok(mpCsp.includes(`script-src ${B} blob:`) && mpCsp.includes(`style-src ${B}`) && mpCsp.includes("frame-ancestors 'self'") && !mpCsp.includes("'unsafe-eval'"), 'mp-sandbox.html CSP allows host-origin opaque-iframe assets and same-origin framing without unsafe-eval');
  const mpHtmlBody = await mpHtmlRes.text();
  const mpCssMatch = mpHtmlBody.match(/href="(\/mp-sandbox\.css\?v=[0-9a-f]{12})"/);
  const mpJsMatch = mpHtmlBody.match(/src="(\/mp-sandbox\.js\?v=[0-9a-f]{12})"/);
  assert.ok(mpCssMatch && mpJsMatch, 'mp-sandbox.html pins mp-sandbox.css and mp-sandbox.js by content version');
  const mpCssVerRes = await f(mpCssMatch[1]);
  assert.equal(mpCssVerRes.status, 200, 'serves versioned /mp-sandbox.css');
  assert.equal(mpCssVerRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'versioned mp-sandbox.css sets CORP cross-origin');
  const mpJsRes = await f('/mp-sandbox.js');
  assert.equal(mpJsRes.status, 200, 'serves /mp-sandbox.js');
  assert.equal(mpJsRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'mp-sandbox.js sets COEP credentialless');
  assert.equal(mpJsRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'mp-sandbox.js sets CORP cross-origin for opaque iframe');
  const mpCssRes = await f('/mp-sandbox.css');
  assert.equal(mpCssRes.status, 200, 'serves /mp-sandbox.css');
  assert.equal(mpCssRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'mp-sandbox.css sets COEP credentialless');
  assert.equal(mpCssRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'mp-sandbox.css sets CORP cross-origin for opaque iframe');
  const mpSubRes = await rawHttp(PORT, '/', 'GET', { host: `miniprogram.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(mpSubRes.status, 200, 'serves miniprogram.localhost tool subdomain');
  assert.ok(mpSubRes.body.includes('<meta name="webide-tool" content="miniprogram">'), 'injects webide-tool=miniprogram');
  assert.ok(mpSubRes.body.includes('<title>WeChat Mini Program Simulator in Browser'), 'sets tool-specific title on miniprogram subdomain');
  const tgHtmlRes = await f('/tg-sandbox.html');
  assert.equal(tgHtmlRes.status, 200, 'serves /tg-sandbox.html');
  assert.equal(tgHtmlRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'tg-sandbox.html sets COEP credentialless');
  assert.equal(tgHtmlRes.headers.get('x-frame-options'), 'SAMEORIGIN', 'tg-sandbox.html sets X-Frame-Options SAMEORIGIN');
  const tgCsp = tgHtmlRes.headers.get('content-security-policy') || '';
  assert.ok(tgCsp.includes(`script-src ${B} blob:`) && tgCsp.includes(`style-src ${B}`) && tgCsp.includes("frame-ancestors 'self'") && !tgCsp.includes("'unsafe-eval'"), 'tg-sandbox.html CSP allows host-origin opaque-iframe assets and same-origin framing without unsafe-eval');
  const tgHtmlBody = await tgHtmlRes.text();
  const tgCssMatch = tgHtmlBody.match(/href="(\/tg-sandbox\.css\?v=[0-9a-f]{12})"/);
  const tgJsMatch = tgHtmlBody.match(/src="(\/tg-sandbox\.js\?v=[0-9a-f]{12})"/);
  assert.ok(tgCssMatch && tgJsMatch, 'tg-sandbox.html pins tg-sandbox.css and tg-sandbox.js by content version');
  const tgCssVerRes = await f(tgCssMatch[1]);
  assert.equal(tgCssVerRes.status, 200, 'serves versioned /tg-sandbox.css');
  assert.equal(tgCssVerRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'versioned tg-sandbox.css sets CORP cross-origin');
  assert.equal(tgCssVerRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'versioned tg-sandbox.css sets COEP credentialless');
  const tgJsVerRes = await f(tgJsMatch[1]);
  assert.equal(tgJsVerRes.status, 200, 'serves versioned /tg-sandbox.js');
  assert.equal(tgJsVerRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'versioned tg-sandbox.js sets CORP cross-origin');
  assert.equal(tgJsVerRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'versioned tg-sandbox.js sets COEP credentialless');
  const tgSubRes = await rawHttp(PORT, '/', 'GET', { host: `telegram.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(tgSubRes.status, 200, 'serves telegram.localhost tool subdomain');
  assert.ok(tgSubRes.body.includes('<meta name="webide-tool" content="telegram">'), 'injects webide-tool=telegram');
  assert.ok(tgSubRes.body.includes('<title>Telegram Mini App Simulator –'), 'sets tool-specific title on telegram subdomain');
  const dyHtmlRes = await f('/dy-sandbox.html');
  assert.equal(dyHtmlRes.status, 200, 'serves /dy-sandbox.html');
  assert.equal(dyHtmlRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'dy-sandbox.html sets COEP credentialless');
  assert.equal(dyHtmlRes.headers.get('x-frame-options'), 'SAMEORIGIN', 'dy-sandbox.html sets X-Frame-Options SAMEORIGIN');
  const dyCsp = dyHtmlRes.headers.get('content-security-policy') || '';
  assert.ok(
    dyCsp.includes(`script-src ${B} blob: 'wasm-unsafe-eval'`) && dyCsp.includes(`worker-src ${B} blob:`)
    && dyCsp.includes(`font-src ${B} data: blob:`) && dyCsp.includes(`style-src ${B}`)
    && dyCsp.includes("frame-ancestors 'self'") && !dyCsp.includes("'unsafe-eval'"),
    'dy-sandbox.html CSP allows local WASM/Worker/blob fonts and same-origin framing without unsafe-eval'
  );
  const dyHtmlBody = await dyHtmlRes.text();
  const dyCssMatch = dyHtmlBody.match(/href="(\/dy-sandbox\.css\?v=[0-9a-f]{12})"/);
  const dyJsMatch = dyHtmlBody.match(/src="(\/dy-sandbox\.js\?v=[0-9a-f]{12})"/);
  assert.ok(dyCssMatch && dyJsMatch, 'dy-sandbox.html pins dy-sandbox.css and dy-sandbox.js by content version');
  const dyCssVerRes = await f(dyCssMatch[1]);
  assert.equal(dyCssVerRes.status, 200, 'serves versioned /dy-sandbox.css');
  assert.equal(dyCssVerRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'versioned dy-sandbox.css sets CORP cross-origin');
  assert.equal(dyCssVerRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'versioned dy-sandbox.css sets COEP credentialless');
  const dyJsVerRes = await f(dyJsMatch[1]);
  assert.equal(dyJsVerRes.status, 200, 'serves versioned /dy-sandbox.js');
  assert.equal(dyJsVerRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'versioned dy-sandbox.js sets CORP cross-origin');
  assert.equal(dyJsVerRes.headers.get('cross-origin-embedder-policy'), 'credentialless', 'versioned dy-sandbox.js sets COEP credentialless');
  const dySubRes = await rawHttp(PORT, '/', 'GET', { host: `douyin.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(dySubRes.status, 200, 'serves douyin.localhost tool subdomain');
  assert.ok(dySubRes.body.includes('<meta name="webide-tool" content="douyin">'), 'injects webide-tool=douyin');
  assert.ok(dySubRes.body.includes('<title>Douyin Xiaozhan Mini-Game Simulator Online'), 'sets tool-specific title on douyin subdomain');
  const evilSubRes = await rawHttp(PORT, '/', 'GET', { host: `evil.localhost:${PORT}`, 'user-agent': BROWSER_UA });
  assert.equal(evilSubRes.status, 403, 'rejects unknown tool subdomain on localhost');

  const robots = await f('/robots.txt');
  assert.equal(robots.status, 200, 'serves robots.txt');
  const robotsTxt = await robots.text();
  assert.ok(robotsTxt.includes('Allow: /') && robotsTxt.includes('Disallow: /proxy/') && robotsTxt.includes(`Sitemap: ${B}/sitemap.xml`), 'robots allows pages, hides API, links sitemap');

  // SEO / AEO / GEO entry points
  for (const [pth, needle] of [
    ['/en', `href="${B}/en"`],
    ['/zh', 'lang="zh-Hans"'],
    ['/llms.txt', `${B}/en`],
    ['/llms-full.txt', 'Complete Developer Toolbox (98 Subdomain Tools)'],
    ['/sitemap.xml', `<loc>${B}/zh</loc>`],
    ['/favicon.svg', '<svg'],
  ]) {
    const r = await f(pth);
    const body = await r.text();
    assert.equal(r.status, 200, `serves ${pth}`);
    assert.ok(body.includes(needle) && !body.includes('%ORIGIN%') && !body.includes('%TOOLS_LLMS%') && !body.includes('%TOOL_DIRECTORY_EN%') && !body.includes('%TOOL_DIRECTORY_ZH%') && !body.includes('%TOOL_ITEMLIST_EN%') && !body.includes('%TOOL_ITEMLIST_ZH%'), `${pth} content and placeholders filled`);
  }
  const llmsTxtBody = await (await f('/llms.txt')).text();
  assert.ok(llmsTxtBody.includes(`http://json.localhost:${PORT}/`) && llmsTxtBody.includes(`${B}/llms-full.txt`), '/llms.txt lists tool subdomains and /llms-full.txt');
  const llmsFullBody = await (await f('/llms-full.txt')).text();
  for (const sub of ['json', 'android', 'miniprogram', 'telegram', 'douyin', 'remote', 'wordview', 'ssh', 'updater', 'spreadsheet', 'photostudio', 'cad', 'crm', 'chess']) {
    assert.ok(llmsFullBody.includes(`http://${sub}.localhost:${PORT}/`), `/llms-full.txt lists ${sub} subdomain`);
  }
  for (const pth of ['/en', '/zh']) {
    const landingCsp = (await f(pth)).headers.get('content-security-policy') || '';
    assert.ok(landingCsp.includes("script-src https://static.cloudflareinsights.com;") && landingCsp.includes("connect-src 'self';"), `${pth} CSP allows only the Cloudflare analytics beacon to run and report`);
    const htmlPage = await (await f(pth)).text();
    assert.ok(htmlPage.includes(`http://json.localhost:${PORT}/`) && htmlPage.includes(`http://ssh.localhost:${PORT}/`), `${pth} renders clickable tool directory links`);
    const ld = htmlPage.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    const graph = JSON.parse(ld[1])['@graph'];
    assert.ok(graph.some(n => n['@type'] === 'WebApplication'), `${pth} has valid WebApplication JSON-LD`);
    assert.ok(graph.some(n => n['@type'] === 'HowTo'), `${pth} has valid HowTo JSON-LD`);
    assert.ok(graph.some(n => n['@type'] === 'FAQPage' && n.mainEntity?.length === 11), `${pth} has valid 11-question FAQPage JSON-LD`);
    const itemList = graph.find(n => n['@type'] === 'ItemList');
    assert.equal(itemList?.numberOfItems, 98, `${pth} has 98-tool ItemList JSON-LD`);
  }

  // Search / AI answer / generative engines may read public pages (including /llms-full.txt), never session or proxy
  for (const goodUa of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; GPTBot/1.0)', 'Sogou web spider/4.0', 'Mozilla/5.0 (compatible; PerplexityBot/1.0)', 'DeepSeekBot/1.0']) {
    assert.equal((await f('/', { headers: { 'user-agent': goodUa } })).status, 200, `allows search/AI bot on /: ${goodUa}`);
    assert.equal((await f('/en', { headers: { 'user-agent': goodUa } })).status, 200, `allows search/AI bot on /en: ${goodUa}`);
    assert.equal((await f('/llms-full.txt', { headers: { 'user-agent': goodUa } })).status, 200, `allows search/AI bot on /llms-full.txt: ${goodUa}`);
    const rs = await f('/session', { method: 'POST', headers: { origin: B, 'sec-fetch-site': 'same-origin', 'user-agent': goodUa } });
    assert.equal(rs.status, 403, `blocks search/AI bot on /session: ${goodUa}`);
    for (const asset of ['/app.js', '/app.css', '/tools/manifest.js']) {
      assert.equal((await f(asset, { headers: { 'user-agent': goodUa } })).status, 200, `allows search/AI bot to render with ${asset}: ${goodUa}`);
    }
    for (const priv of ['/proxy/openvsx', '/android-vm/status', '/bridge.mjs']) {
      assert.equal((await f(priv, { headers: { 'user-agent': goodUa } })).status, 403, `blocks search/AI bot on ${priv}: ${goodUa}`);
    }
  }

  // Anti-crawler blocking
  for (const botUa of ['python-requests/2.31.0', 'Scrapy/2.11', 'Mozilla/5.0 (compatible; SemrushBot/7)', 'curl/8.7.1']) {
    const r = await f('/', { headers: { 'user-agent': botUa } });
    assert.equal(r.status, 403, `blocks bot UA on /: ${botUa}`);
    assert.equal((await f('/llms-full.txt', { headers: { 'user-agent': botUa } })).status, 403, `blocks bot UA on /llms-full.txt: ${botUa}`);
    const rs = await f('/session', { method: 'POST', headers: { origin: B, 'sec-fetch-site': 'same-origin', 'user-agent': botUa } });
    assert.equal(rs.status, 403, `blocks bot UA on /session: ${botUa}`);
    assert.equal((await f('/app.js', { headers: { 'user-agent': botUa } })).status, 403, `blocks bot UA on /app.js: ${botUa}`);
  }
  assert.equal((await f('/health', { headers: { 'user-agent': 'curl/8.7.1' } })).status, 200, '/health stays reachable for monitors');

  // Session, token UA binding, & CORS/CSRF guards + COOP/COEP + wasmdroid session cookie
  const rootRes = await f('/');
  assert.equal(rootRes.headers.get('cross-origin-opener-policy'), 'same-origin', '/ sends COOP same-origin');
  assert.equal(rootRes.headers.get('cross-origin-embedder-policy'), 'credentialless', '/ sends COEP credentialless');
  assert.equal((await f('/ext-host.html')).status, 404, '/ext-host.html stays disabled');
  assert.equal((await f('/proxy/github/meta?repo=octocat/Hello-World')).status, 401, 'proxy requires bearer token');
  assert.equal((await f('/session', { method: 'POST', headers: { origin: 'http://evil.test', 'sec-fetch-site': 'cross-site' } })).status, 403, 'rejects cross-origin session');
  assert.equal((await f('/proxy/github/meta?repo=octocat/Hello-World', { headers: { origin: 'http://evil.test' } })).status, 403, 'rejects bad origin');
  const sRes = await f('/session', { method: 'POST', headers: { origin: B, 'sec-fetch-site': 'same-origin', 'user-agent': BROWSER_UA } });
  assert.equal(sRes.status, 200, 'issues same-origin session');
  assert.equal(sRes.headers.get('x-wasmdroid'), '1', '/session returns x-wasmdroid header');
  const setCookie = sRes.headers.get('set-cookie') || '';
  assert.ok(setCookie.startsWith('wd='), '/session sets wd session cookie');
  const { ok: sessOk, token, mode } = await sRes.json();
  assert.equal(sessOk, true);
  assert.equal(mode, 'browser-only');
  const H = { authorization: 'Bearer ' + token, 'user-agent': BROWSER_UA };

  // Replaying token with mismatched UA is rejected
  assert.equal((await f('/proxy/github/meta?repo=octocat/Hello-World', { headers: { authorization: 'Bearer ' + token, 'user-agent': 'Mozilla/5.0 DifferentBrowser/2.0' } })).status, 401, 'rejects token with mismatched UA');

  // Ensure server-side storage / FS / shell / agent / git / ext endpoints are completely gone
  for (const gone of ['/root', '/projects', '/fs/browse', '/fs/tree', '/fs/file?path=x', '/fs/search?q=a', '/git/status', '/ext/installed', '/agents', '/companion/install-sys/unknown.sh', '/proxy/ext/search?q=dracula', '/proxy/ext/vsix?url=' + encodeURIComponent('https://open-vsx.org/x.vsix')]) {
    assert.equal((await f(gone, { headers: H })).status, 404, `removed server endpoint ${gone}`);
  }
  for (const gonePost of ['/term', '/agent/start', '/ext/install', '/git/clone', '/root']) {
    assert.equal((await f(gonePost, { method: 'POST', headers: H, body: '{}' })).status, 404, `removed POST endpoint ${gonePost}`);
  }

  // Proxy input validation (SSRF / traversal / scheme checks)
  assert.equal((await f('/proxy/github/meta?repo=' + encodeURIComponent('../../etc/passwd'), { headers: H })).status, 400, 'rejects invalid repo slug');
  assert.equal((await f('/proxy/github/archive?repo=octocat/Hello-World&branch=..', { headers: H })).status, 400, 'rejects traversal branch');
  const errRes = await f('/proxy/github/meta?repo=a/b', { headers: H }); // no network in CI => 500 must stay generic
  if (errRes.status === 500) assert.equal(await errRes.text(), 'internal error', 'hides internal error details');

  // Verify public host allowlist, reverse-proxy client IP resolution, & 429 rate limiting
  const PROD_PORT = await getFreePort();
  prodBridge = spawn(process.execPath, [path.join(rootDir, 'bridge.mjs')], {
    env: {
      ...process.env,
      HOME: home,
      WEBIDE_PORT: PROD_PORT,
      WEBIDE_PUBLIC_HOSTS: 'ide.example.com,www.ide.example.com,www.only.example.com',
      WEBIDE_TRUST_PROXY: '1',
      WEBIDE_RL_PAGE: '2',
      WEBIDE_RL_SESSION: '2',
      WEBIDE_NOINDEX: '1',
    },
    stdio: 'pipe',
  });
  await waitReady(`http://127.0.0.1:${PROD_PORT}`);

  const badHost = await rawHttp(PROD_PORT, '/', 'GET', { host: 'evil.example.com', 'user-agent': BROWSER_UA });
  assert.equal(badHost.status, 403, 'rejects non-allowlisted public Host');

  const okHost1 = await rawHttp(PROD_PORT, '/', 'GET', { host: 'ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.10' });
  const okHost2 = await rawHttp(PROD_PORT, '/', 'GET', { host: 'ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.10' });
  const rlHit = await rawHttp(PROD_PORT, '/', 'GET', { host: 'ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.10' });
  const otherIp = await rawHttp(PROD_PORT, '/', 'GET', { host: 'ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.11' });
  assert.equal(okHost1.status, 200);
  assert.equal(okHost2.status, 200);
  assert.equal(rlHit.status, 429, 'enforces per-IP rate limit');
  assert.ok(Number(rlHit.headers['retry-after']) >= 1, 'includes Retry-After header on 429');
  assert.equal(otherIp.status, 200, 'isolates rate limit bucket by client IP');
  const cfSpoof = await rawHttp(PROD_PORT, '/', 'GET', { host: 'ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.10', 'cf-connecting-ip': '198.51.100.99' });
  assert.equal(cfSpoof.status, 429, 'spoofed CF-Connecting-IP does not reset the rate limit');

  // www duplicates redirect to the bare host, but only for public pages and only if the bare host is served
  const www = (pth, method = 'GET', host = 'www.ide.example.com') => rawHttp(PROD_PORT, pth, method, { host, 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.40', 'x-forwarded-proto': 'https' });
  const wwwEn = await www('/en?a=1&b=2');
  assert.equal(wwwEn.status, 301, 'www redirects permanently');
  assert.equal(wwwEn.headers.location, 'https://ide.example.com/en?a=1&b=2', 'www redirect keeps path and query');
  assert.equal((await www('/', 'HEAD')).headers.location, 'https://ide.example.com/', 'www HEAD redirects');
  assert.equal((await www('/app.js')).status, 200, 'www assets are not redirected');
  assert.equal((await www('/health')).status, 200, 'www health is not redirected');
  assert.equal((await www('/en', 'GET', 'www.only.example.com')).status, 200, 'www-only host is not redirected');

  // Behind a TLS proxy the origin is https; WEBIDE_NOINDEX restores Disallow-all + noindex
  const prodEn = await rawHttp(PROD_PORT, '/en', 'GET', { host: 'ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.12', 'x-forwarded-proto': 'https' });
  assert.ok(prodEn.body.includes('href="https://ide.example.com/en"'), 'uses forwarded https origin');
  assert.ok(prodEn.headers['x-robots-tag'].includes('noindex'), 'NOINDEX sets noindex header');
  const prodRobots = await rawHttp(PROD_PORT, '/robots.txt', 'GET', { host: 'ide.example.com', 'user-agent': BROWSER_UA });
  assert.ok(prodRobots.body.includes('Disallow: /\n') && !prodRobots.body.includes('Sitemap'), 'NOINDEX robots disallows all');
  const prodBot = await rawHttp(PROD_PORT, '/en', 'GET', { host: 'ide.example.com', 'user-agent': 'Googlebot/2.1', 'x-real-ip': '203.0.113.13' });
  assert.equal(prodBot.status, 403, 'NOINDEX blocks search bots');
  const prodBotJs = await rawHttp(PROD_PORT, '/app.js', 'GET', { host: 'ide.example.com', 'user-agent': 'Googlebot/2.1', 'x-real-ip': '203.0.113.13' });
  assert.equal(prodBotJs.status, 403, 'NOINDEX blocks search bots on assets');
  const evilPort = await rawHttp(PROD_PORT, '/en', 'GET', { host: 'ide.example.com:"><x', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.14' });
  assert.ok(!evilPort.body.includes('"><x'), 'Host port is not echoed into HTML');

  // Public tool subdomains derived from WEBIDE_PUBLIC_HOSTS + Caddy /tls-ask check
  const prodSshSub = await rawHttp(PROD_PORT, '/', 'GET', { host: 'ssh.ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.15', 'x-forwarded-proto': 'https' });
  assert.equal(prodSshSub.status, 200, 'serves ssh.ide.example.com tool subdomain');
  assert.ok(prodSshSub.body.includes('<meta name="webide-tool" content="ssh">'), 'injects webide-tool=ssh');
  assert.ok(prodSshSub.body.includes('<meta name="webide-tool-base" content="ide.example.com">'), 'injects derived tool base');
  assert.ok(prodSshSub.body.includes('"url":"https://ssh.ide.example.com/"'), 'tool subdomain JSON-LD uses forwarded https origin');
  const prodDocSub = await rawHttp(PROD_PORT, '/', 'GET', { host: 'wordview.ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.16', 'x-forwarded-proto': 'https' });
  assert.equal(prodDocSub.status, 200, 'serves wordview.ide.example.com tool subdomain');
  assert.ok(prodDocSub.body.includes('<meta name="webide-tool" content="wordview">'), 'injects webide-tool=wordview');
  const prodBadSub = await rawHttp(PROD_PORT, '/', 'GET', { host: 'evil.ide.example.com', 'user-agent': BROWSER_UA, 'x-real-ip': '203.0.113.17' });
  assert.equal(prodBadSub.status, 403, 'rejects unknown public tool subdomain');
  const tlsOk = await rawHttp(PROD_PORT, '/tls-ask?domain=ssh.ide.example.com', 'GET', { host: 'webide:47321', 'user-agent': 'Caddy/2' });
  assert.equal(tlsOk.status, 200, '/tls-ask allows valid tool subdomain from private/loopback caller');
  const tlsDeny = await rawHttp(PROD_PORT, '/tls-ask?domain=evil.ide.example.com', 'GET', { host: 'webide:47321', 'user-agent': 'Caddy/2' });
  assert.equal(tlsDeny.status, 403, '/tls-ask denies unknown subdomain');
  const subInst = await rawHttp(PROD_PORT, '/companion/install-sys/sysmon.sh', 'GET', { host: 'sysmon.ide.example.com', 'user-agent': 'curl/8.7.1', 'x-forwarded-proto': 'https' });
  assert.equal(subInst.status, 200, 'serves tool-subdomain installer');
  assert.ok(subInst.body.includes('ALLOW_ORIGIN="https://ide.example.com"') && subInst.body.includes('ORIGIN="https://sysmon.ide.example.com"'), 'installer sets ALLOW_ORIGIN to root domain and ORIGIN to current subdomain');

  // Explicit WEBIDE_TOOL_DOMAIN override
  const TOOL_DOM_PORT = await getFreePort();
  const toolDomBridge = spawn(process.execPath, [path.join(rootDir, 'bridge.mjs')], {
    env: {
      ...process.env,
      HOME: home,
      WEBIDE_PORT: TOOL_DOM_PORT,
      WEBIDE_PUBLIC_HOSTS: 'ide.example.com',
      WEBIDE_TOOL_DOMAIN: 'tools.example.com',
    },
    stdio: 'pipe',
  });
  try {
    await waitReady(`http://127.0.0.1:${TOOL_DOM_PORT}`);
    const tdOk = await rawHttp(TOOL_DOM_PORT, '/', 'GET', { host: 'json.tools.example.com', 'user-agent': BROWSER_UA });
    assert.equal(tdOk.status, 200, 'explicit WEBIDE_TOOL_DOMAIN serves json.tools.example.com');
    assert.ok(tdOk.body.includes('<meta name="webide-tool-base" content="tools.example.com">'), 'injects explicit tool base domain');
    assert.equal((await rawHttp(TOOL_DOM_PORT, '/', 'GET', { host: 'evil.tools.example.com', 'user-agent': BROWSER_UA })).status, 403, 'rejects unknown subdomain on explicit WEBIDE_TOOL_DOMAIN');
    assert.equal((await rawHttp(TOOL_DOM_PORT, '/', 'GET', { host: 'json.ide.example.com', 'user-agent': BROWSER_UA })).status, 403, 'explicit WEBIDE_TOOL_DOMAIN overrides derived PUBLIC_HOSTS tool domain');
  } finally {
    toolDomBridge.kill();
  }

  // Step 3 integration: the companion is a separate user-run process (the bridge above
  // still executes nothing). Verify pairing-token auth, root-confined fs, exec, git and
  // the WebSocket terminal end to end.
  const compRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'webide-comp-')));
  const COMP_PORT = await getFreePort(), CB = `http://127.0.0.1:${COMP_PORT}`, CT = 'test-pairing-token';
  companionProc = spawn(process.execPath, [companionFile, '--root', compRoot, '--port', String(COMP_PORT), '--token', CT], { stdio: 'inherit' });
  try {
    await waitReady(CB);
    const ch = { authorization: 'Bearer ' + CT, 'content-type': 'application/json' };
    assert.equal((await fetch(CB + '/fs/list?path=')).status, 401, 'companion rejects missing pairing token');
    const wr = await fetch(CB + '/fs/write', { method: 'POST', headers: ch, body: JSON.stringify({ path: 'a/b.txt', content: Buffer.from('hello blob').toString('base64') }) });
    assert.equal(wr.status, 200, 'companion fs/write inside root');
    assert.equal(await (await fetch(CB + '/fs/read?path=a/b.txt', { headers: ch })).text(), 'hello blob', 'companion fs/read round-trips');
    const lst = await (await fetch(CB + '/fs/list?path=a', { headers: ch })).json();
    assert.ok(lst.entries.some(e => e.name === 'b.txt'), 'companion fs/list sees the file');
    assert.equal((await fetch(CB + '/fs/read?path=' + encodeURIComponent('../outside.txt'), { headers: ch })).status, 403, 'companion blocks path escape from its root');
    const ex = await (await fetch(CB + '/exec', { method: 'POST', headers: ch, body: JSON.stringify({ cmd: 'echo', args: ['comp-exec-ok'] }) })).json();
    assert.equal(ex.code, 0); assert.ok(ex.stdout.includes('comp-exec-ok'), 'companion exec runs a real command');
    const gi = await (await fetch(CB + '/git', { method: 'POST', headers: ch, body: JSON.stringify({ args: ['init'] }) })).json();
    assert.equal(gi.code, 0, 'companion git init works');
    const gs = await (await fetch(CB + '/git', { method: 'POST', headers: ch, body: JSON.stringify({ args: ['status', '--porcelain'] }) })).json();
    assert.ok(gs.stdout.includes('a/'), 'companion git status sees untracked files');
    // WebSocket terminal: minimal RFC 6455 client (masked text frames out, plain frames in).
    const wsOut = await new Promise((resolve, reject) => {
      const key = Buffer.from('0123456789abcdef').toString('base64');
      const rq = http.request({ host: '127.0.0.1', port: COMP_PORT, path: '/term?token=' + CT, headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': key, 'sec-websocket-version': '13' } });
      const timer = setTimeout(() => reject(new Error('companion terminal timed out')), 8000);
      rq.on('upgrade', (res, socket) => {
        let buf = Buffer.alloc(0), text = '';
        const mask = Buffer.from([1, 2, 3, 4]);
        const payload = Buffer.from(JSON.stringify({ t: 'i', d: 'echo comp-ws-ok\n' }));
        const head = Buffer.from([0x81, 0x80 | payload.length]);
        socket.write(Buffer.concat([head, mask, Buffer.from(payload.map((b, i) => b ^ mask[i % 4]))]));
        socket.on('data', chunk => {
          buf = Buffer.concat([buf, chunk]);
          for (;;) {
            if (buf.length < 2) return;
            let len = buf[1] & 0x7f, off = 2;
            if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
            else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
            if (buf.length < off + len) return;
            const frame = buf.subarray(off, off + len); buf = buf.subarray(off + len);
            try { const m = JSON.parse(frame.toString('utf8')); if (m.t === 'o') text += m.d; } catch {}
            if (text.includes('comp-ws-ok')) { clearTimeout(timer); socket.destroy(); resolve(text); return; }
          }
        });
        socket.on('error', reject);
      });
      rq.on('error', reject);
      rq.end();
    });
    assert.ok(wsOut.includes('comp-ws-ok'), 'companion WebSocket terminal echoes a real shell');
    // Default companion without --enable-sys-tools rejects /sys/* endpoints and minimizes /health
    const defHealth = await (await fetch(CB + '/health')).json();
    assert.equal(defHealth.sysTools, false, 'companion disables sysTools by default');
    for (const k of ['root', 'platform', 'pty', 'agent']) assert.equal(k in defHealth, false, `/health must not expose ${k}`);
    assert.equal((await fetch(CB + '/info')).status, 401, 'companion /info requires pairing token');
    const defInfo = await (await fetch(CB + '/info', { headers: ch })).json();
    assert.equal(defInfo.root, compRoot, 'companion /info returns root when authenticated');
    assert.equal(defInfo.platform, process.platform, 'companion /info returns platform when authenticated');
    assert.equal((await fetch(CB + '/sys/metrics', { headers: ch })).status, 403, 'companion rejects /sys/* when --enable-sys-tools is omitted');
  } finally {
    companionProc.kill(); companionProc = null;
  }

  // Companion with --enable-sys-tools enabled (Tier B tools)
  const COMP_SYS_PORT = await getFreePort(), CSB = `http://127.0.0.1:${COMP_SYS_PORT}`;
  const sysCompProc = spawn(process.execPath, [companionFile, '--root', compRoot, '--port', String(COMP_SYS_PORT), '--token', CT, '--enable-sys-tools'], { stdio: 'inherit' });
  try {
    await waitReady(CSB);
    const ch = { authorization: 'Bearer ' + CT, 'content-type': 'application/json' };
    const sysH = await (await fetch(CSB + '/health')).json();
    assert.equal(sysH.sysTools, true, 'companion reports sysTools: true when --enable-sys-tools passed');
    for (const k of ['root', 'platform', 'pty', 'agent']) assert.equal(k in sysH, false, `sysTools /health must not expose ${k}`);
    const sysInfo = await (await fetch(CSB + '/info', { headers: ch })).json();
    assert.equal(sysInfo.sysTools, true, 'companion /info reports sysTools: true');
    assert.equal(sysInfo.root, compRoot, 'companion /info returns root');
    assert.equal(sysInfo.platform, process.platform, 'companion /info returns platform');
    const met = await (await fetch(CSB + '/sys/metrics', { headers: ch })).json();
    assert.ok(met.cpuCores > 0 && met.memTotal > 0 && met.hostname, '/sys/metrics returns host telemetry');
    const pts = await (await fetch(CSB + '/sys/ports', { headers: ch })).json();
    assert.ok(Array.isArray(pts.ports), '/sys/ports returns array');
    const dl = await (await fetch(CSB + '/sys/disk-lens', { headers: ch })).json();
    assert.ok(Array.isArray(dl.items), '/sys/disk-lens returns entries');
    const hst = await (await fetch(CSB + '/sys/hosts', { headers: ch })).json();
    assert.equal(typeof hst.content, 'string', '/sys/hosts returns hosts content');
    const cch = await (await fetch(CSB + '/sys/caches', { headers: ch })).json();
    assert.ok(Array.isArray(cch.caches) && cch.caches.length > 0, '/sys/caches returns allowlisted caches');
    const prx = await (await fetch(CSB + '/sys/http-proxy', { method: 'POST', headers: ch, body: JSON.stringify({ method: 'GET', url: B + '/health' }) })).json();
    assert.equal(prx.status, 200);
    assert.equal(prx.body, 'ok', '/sys/http-proxy proxies HTTP requests');
    assert.equal(sysH.ssh, true, 'companion reports ssh: true when --enable-sys-tools passed');
    const sshCfg = await (await fetch(CSB + '/sys/ssh/config', { headers: ch })).json();
    assert.ok(Array.isArray(sshCfg.hosts), '/sys/ssh/config returns hosts array');
    const sshKeys = await (await fetch(CSB + '/sys/ssh/keys', { headers: ch })).json();
    assert.ok(Array.isArray(sshKeys.keys), '/sys/ssh/keys returns keys array');
    // Verify WS /sys/ssh rejects flag-injection hostnames
    const sshFlagErr = await new Promise((resolve, reject) => {
      const key = Buffer.from('0123456789abcdef').toString('base64');
      const rq = http.request({ host: '127.0.0.1', port: COMP_SYS_PORT, path: '/sys/ssh?token=' + CT, headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': key, 'sec-websocket-version': '13' } });
      const timer = setTimeout(() => reject(new Error('ssh ws test timed out')), 5000);
      rq.on('upgrade', (_res, socket) => {
        let buf = Buffer.alloc(0), text = '';
        const mask = Buffer.from([5, 6, 7, 8]);
        const payload = Buffer.from(JSON.stringify({ t: 'connect', host: '-oProxyCommand=id', port: 22, user: 'root' }));
        const head = Buffer.from([0x81, 0x80 | payload.length]);
        socket.write(Buffer.concat([head, mask, Buffer.from(payload.map((b, i) => b ^ mask[i % 4]))]));
        socket.on('data', chunk => {
          buf = Buffer.concat([buf, chunk]);
          for (;;) {
            if (buf.length < 2) return;
            const len = buf[1] & 0x7f;
            if (buf.length < 2 + len) return;
            const frame = buf.subarray(2, 2 + len); buf = buf.subarray(2 + len);
            try { const m = JSON.parse(frame.toString('utf8')); if (m.t === 'o') text += m.d; } catch {}
            if (text.includes('Invalid SSH host')) { clearTimeout(timer); socket.destroy(); resolve(text); return; }
          }
        });
        socket.on('error', reject);
      });
      rq.on('error', reject);
      rq.end();
    });
    assert.ok(sshFlagErr.includes('Invalid SSH host'), 'WS /sys/ssh blocks flag-injection hosts');
  } finally {
    sysCompProc.kill();
  }

  // Companion with --enable-ssh ONLY (without --enable-sys-tools)
  const COMP_SSH_PORT = await getFreePort(), CSHB = `http://127.0.0.1:${COMP_SSH_PORT}`;
  const sshOnlyProc = spawn(process.execPath, [companionFile, '--root', compRoot, '--port', String(COMP_SSH_PORT), '--token', CT, '--enable-ssh'], { stdio: 'inherit' });
  try {
    await waitReady(CSHB);
    const ch = { authorization: 'Bearer ' + CT };
    const pnaPre = await fetch(CSHB + '/health', {
      method: 'OPTIONS',
      headers: { origin: 'https://webcoder.example', 'access-control-request-private-network': 'true' },
    });
    assert.equal(pnaPre.status, 204, 'companion OPTIONS PNA preflight returns 204');
    assert.equal(pnaPre.headers.get('access-control-allow-private-network'), 'true', 'companion sets Access-Control-Allow-Private-Network: true');
    assert.equal(pnaPre.headers.get('access-control-allow-origin'), 'https://webcoder.example', 'companion allows https origin when --origins unset');
    const badOrig = await fetch(CSHB + '/health', { headers: { origin: 'http://evil.example.com' } });
    assert.equal(badOrig.status, 403, 'companion rejects non-loopback plain http origin');
    const subOrig = await fetch(CSHB + '/health', { headers: { origin: 'http://ssh.localhost:47321' } });
    assert.equal(subOrig.status, 200, 'companion allows *.localhost loopback tool subdomain origin');
    assert.equal(subOrig.headers.get('access-control-allow-origin'), 'http://ssh.localhost:47321', 'companion echoes allowed *.localhost origin');
    const h = await (await fetch(CSHB + '/health')).json();
    assert.equal(h.ssh, true, 'companion --enable-ssh reports ssh: true');
    assert.equal(h.sysTools, false, 'companion --enable-ssh keeps sysTools: false');
    assert.equal((await fetch(CSHB + '/sys/ssh/keys', { headers: ch })).status, 200, '--enable-ssh allows /sys/ssh/keys');
    assert.equal((await fetch(CSHB + '/sys/metrics', { headers: ch })).status, 403, '--enable-ssh keeps /sys/metrics disabled');
    assert.equal((await fetch(CSHB + '/sys/remote/caps', { headers: ch })).status, 403, '--enable-ssh keeps /sys/remote/caps disabled');
    const compSrc = fs.readFileSync(companionFile, 'utf8');
    assert.ok(compSrc.includes("'ServerAliveInterval=15'") && compSrc.includes("'ServerAliveCountMax=20'") && compSrc.includes("'TCPKeepAlive=yes'"), 'companion.mjs sets hardened SSH keepalive options (15s x 20 = 5min stall tolerance)');
    const nativeMainSrc = fs.readFileSync(path.join(rootDir, 'companion', 'native', 'main.go'), 'utf8');
    assert.ok(nativeMainSrc.includes('"ServerAliveCountMax=20"'), 'native companion matches SSH keepalive tolerance');
    assert.ok(nativeMainSrc.includes('SetWriteDeadline(time.Now().Add(60 * time.Second))'), 'native WS write deadline tolerates slow/backgrounded browsers');
    // SSH frontend heartbeat must not kill healthy sessions when browser
    // timers are throttled in hidden tabs, and auto-reconnect must not give
    // up after 3 attempts.
    const sshToolSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'ssh.js'), 'utf8');
    assert.ok(!sshToolSrc.includes('now - sess.lastRx > 65000'), 'ssh heartbeat does not kill on throttled-timer rx gap');
    assert.ok(sshToolSrc.includes('sess.pingSentAt') && sshToolSrc.includes('document.hidden'), 'ssh heartbeat only declares dead peer on unanswered ping while visible');
    assert.ok(!sshToolSrc.includes('reconnAttempts < 3'), 'ssh auto-reconnect has no 3-attempt cap');
    assert.ok(sshToolSrc.includes('Math.min(30000,'), 'ssh auto-reconnect backoff capped at 30s');
    // Verify WS /sys/ssh responds to JSON ping even when piggybacked in Upgrade head buffer
    const pongRes = await new Promise((resolve, reject) => {
      const sock = net.connect(COMP_SSH_PORT, '127.0.0.1');
      const timer = setTimeout(() => { sock.destroy(); reject(new Error('ws ping test timed out')); }, 5000);
      const payload = Buffer.from(JSON.stringify({ t: 'ping', ts: 123 }));
      const mask = Buffer.from([1, 2, 3, 4]);
      const wsFrame = Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, Buffer.from(payload.map((b, i) => b ^ mask[i % 4]))]);
      const reqHead = `GET /sys/ssh?token=${CT} HTTP/1.1\r\nHost: 127.0.0.1:${COMP_SSH_PORT}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: ${Buffer.from('fedcba9876543210').toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`;
      sock.on('connect', () => sock.write(Buffer.concat([Buffer.from(reqHead), wsFrame])));
      let raw = Buffer.alloc(0), pastHttp = false;
      sock.on('data', chunk => {
        raw = Buffer.concat([raw, chunk]);
        if (!pastHttp) {
          const i = raw.indexOf('\r\n\r\n');
          if (i < 0) return;
          raw = raw.subarray(i + 4);
          pastHttp = true;
        }
        if (raw.length >= 2) {
          const len = raw[1] & 0x7f;
          if (raw.length >= 2 + len) {
            clearTimeout(timer);
            const body = raw.subarray(2, 2 + len).toString('utf8');
            sock.destroy();
            resolve(body);
          }
        }
      });
      sock.on('error', reject);
    });
    assert.ok(pongRes.includes('"t":"pong"') && pongRes.includes('"ts":123'), 'WS /sys/ssh handles piggybacked ping frame and replies pong');
  } finally {
    sshOnlyProc.kill();
  }

  // Companion with --origins https://mywebide.com must allow all *.mywebide.com tool subdomains and reject lookalikes
  const COMP_SUB_PORT = await getFreePort(), CSUB = `http://127.0.0.1:${COMP_SUB_PORT}`;
  const subCompProc = spawn(process.execPath, [companionFile, '--root', compRoot, '--port', String(COMP_SUB_PORT), '--token', CT, '--enable-sys-tools', '--origins', 'https://mywebide.com'], { stdio: 'inherit' });
  try {
    await waitReady(CSUB);
    const subOk = await fetch(CSUB + '/health', { headers: { origin: 'https://sysmon.mywebide.com' } });
    assert.equal(subOk.status, 200, 'companion allows subdomain origin when apex origin is in --origins');
    assert.equal(subOk.headers.get('access-control-allow-origin'), 'https://sysmon.mywebide.com', 'companion echoes allowed subdomain ACAO header');
    const lookalike = await fetch(CSUB + '/health', { headers: { origin: 'https://evilmywebide.com' } });
    assert.equal(lookalike.status, 403, 'companion rejects lookalike domain');
    const schemeBad = await fetch(CSUB + '/health', { headers: { origin: 'http://sysmon.mywebide.com' } });
    assert.equal(schemeBad.status, 403, 'companion rejects http:// scheme when https:// is allowlisted');
    const remCaps = await fetch(CSUB + '/sys/remote/caps', { headers: { authorization: 'Bearer ' + CT } });
    assert.equal(remCaps.status, 200, '--enable-sys-tools enables /sys/remote/caps');
    const remCapsJson = await remCaps.json();
    assert.equal(remCapsJson.ok, true);
    assert.equal(remCapsJson.platform, process.platform, '/sys/remote/caps reports platform');
  } finally {
    subCompProc.kill();
    fs.rmSync(compRoot, { recursive: true, force: true });
  }

  // Option (a) integration: the CLI starts the IDE on a free port, reports status,
  // and stops it — with its state kept in an isolated HOME.
  const cliHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'webide-cli-')));
  const runCli = args => spawnSync(process.execPath, [cliFile, ...args], { env: { ...process.env, HOME: cliHome }, encoding: 'utf8', timeout: 30000 });
  try {
    const started = runCli(['start', '--no-open']);
    assert.equal(started.status, 0, 'CLI start exits 0: ' + started.stderr);
    assert.ok(/running: http:\/\/127\.0\.0\.1:\d+\//.test(started.stdout), 'CLI start prints the URL');
    const st = JSON.parse(fs.readFileSync(path.join(cliHome, '.webcoder', 'run.json'), 'utf8'));
    assert.ok(st.port >= 47321 && st.pid > 0, 'CLI state records pid + auto-picked port');
    assert.ok((await fetch(`http://127.0.0.1:${st.port}/health`)).ok, 'CLI-started IDE answers /health');
    const again = runCli(['start', '--no-open']);
    assert.ok(again.stdout.includes('already running'), 'CLI start is idempotent while running');
    assert.ok(runCli(['status']).stdout.includes('running'), 'CLI status reports running');
    assert.ok(runCli(['stop']).stdout.includes('stopped'), 'CLI stop stops the instance');
    assert.ok(runCli(['status']).stdout.includes('not running'), 'CLI status reports stopped');
    assert.ok(!(await fetch(`http://127.0.0.1:${st.port}/health`).catch(() => null))?.ok, 'IDE is down after CLI stop');
  } finally {
    runCli(['stop']);
    fs.rmSync(cliHome, { recursive: true, force: true });
  }

  // Embedded wasmdroid static unpack, streaming Range proxy, hotlink guard & Wisp SSRF filter
  const { isPublicAddress } = await import('../wasmdroid.mjs');
  for (const priv of ['127.0.0.1', '10.0.0.1', '172.16.0.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(priv), false, `blocks non-public IP ${priv}`);
  }
  for (const pub of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']) {
    assert.equal(isPublicAddress(pub), true, `allows public IP ${pub}`);
  }

  function makeStoreZip(files) {
    const locals = [], centrals = [];
    let offset = 0;
    for (const [name, content] of Object.entries(files)) {
      const nb = Buffer.from(name, 'utf8');
      const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0);
      lh.writeUInt16LE(20, 4);
      lh.writeUInt32LE(data.length, 18);
      lh.writeUInt32LE(data.length, 22);
      lh.writeUInt16LE(nb.length, 26);
      locals.push(lh, nb, data);

      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0);
      ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
      ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
      ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(offset, 42);
      centrals.push(ch, nb);
      offset += 30 + nb.length + data.length;
    }
    const cdBuf = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(Object.keys(files).length, 8);
    eocd.writeUInt16LE(Object.keys(files).length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cdBuf, eocd]);
  }

  const mockZip = makeStoreZip({
    'index.html': '<!doctype html><title>mock wasmdroid</title><script type="module" src="/assets/app.js"></script>',
    'assets/app.js': 'console.log("wasmdroid");',
    'assets/android-DA4Iv_QD.js': 'var lo=4*1024**3,uo=2048,fo=16*1024**3;if(n.memoryMiB>2048&&t("x")){}function os(e,t=uo){return e.memoryMiB===t?null:1}var ix=uo,ax=1;function v_(e,t=320){let n=t===320?__:__.replace(`androidboot.lcd_density=320`,`androidboot.lcd_density=${t}`);return e?`${n} androidboot.kw_look=${e.mode===`yes`?`dark`:`light`}`:n}function pS(e){tS=e;}export{Eu as n,B as t};',
    'assets/_virtual_unkernel-kernel-W84GjTRc.js': 'var Ev=Object.freeze([1024,512,384,256,192,128,96,64]);function Ov(t,n){return t<=4||n?512:2048}var a={mib:2048,why:`auto`};',
    '_android/unkernel.wasm': Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
    'lineage/v6/1080/set.json': '{"format":"unkernel-android-snapshot-set 2"}',
  });
  const mockErofs = Buffer.from('0123456789ABCDEFGHIGKLMNOPQRSTUVWXYZ');
  const mockReleaseSrv = http.createServer((req, res) => {
    const p = req.url?.split('?')[0];
    if (p === '/wasmdroid-page.zip') {
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': String(mockZip.length) });
      res.end(req.method === 'HEAD' ? undefined : mockZip);
      return;
    }
    if (p === '/android-25b3694716302df8.erofs') {
      const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''));
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Math.min(Number(m[2]), mockErofs.length - 1) : mockErofs.length - 1;
        const slice = mockErofs.subarray(start, end + 1);
        res.writeHead(206, {
          'content-type': 'application/octet-stream',
          'accept-ranges': 'bytes',
          'content-range': `bytes ${start}-${end}/${mockErofs.length}`,
          'content-length': String(slice.length),
        });
        res.end(req.method === 'HEAD' ? undefined : slice);
        return;
      }
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': String(mockErofs.length) });
      res.end(req.method === 'HEAD' ? undefined : mockErofs);
      return;
    }
    res.writeHead(404).end('missing');
  });
  await new Promise(resolve => mockReleaseSrv.listen(0, '127.0.0.1', resolve));
  const MOCK_REL_PORT = mockReleaseSrv.address().port;
  const WD_PORT = await getFreePort();
  const wdBridge = spawn(process.execPath, [path.join(rootDir, 'bridge.mjs')], {
    env: { ...process.env, HOME: home, WEBIDE_PORT: WD_PORT, WEBIDE_WASMDROID_BASE_URL: `http://127.0.0.1:${MOCK_REL_PORT}/` },
    stdio: 'pipe',
  });
  try {
    await waitReady(`http://127.0.0.1:${WD_PORT}`);
    const wdf = (pth, o = {}) => fetch(`http://127.0.0.1:${WD_PORT}${pth}`, { ...o, headers: { 'user-agent': BROWSER_UA, ...(o.headers || {}) } });
    const stRes = await wdf('/android-vm/status');
    assert.equal(stRes.status, 200, '/android-vm/status returns 200');
    const stJson = await stRes.json();
    assert.equal(stJson.ok, true);
    assert.equal(stJson.maxMemoryMiB, 4096, '/android-vm/status reports 4096 MiB max memory');
    assert.equal(stJson.wispEnabled, true, 'local bridge enables Wisp relay by default');

    const vmIdx = await wdf('/android-vm/');
    assert.equal(vmIdx.status, 200, 'serves unpacked /android-vm/ index.html');
    assert.equal(vmIdx.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(vmIdx.headers.get('cross-origin-embedder-policy'), 'require-corp');
    assert.equal(vmIdx.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(vmIdx.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok((vmIdx.headers.get('content-security-policy') || '').includes("'wasm-unsafe-eval'"), '/android-vm/ allows wasm-unsafe-eval');
    assert.ok((await vmIdx.text()).includes('/android-vm/r4/assets/app.js'), '/android-vm/ rewrites /assets/ to /android-vm/r4/assets/');

    const vmWasm = await wdf('/_android/unkernel.wasm');
    assert.equal(vmWasm.status, 200, 'serves unpacked /_android/unkernel.wasm');
    assert.equal(vmWasm.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(vmWasm.headers.get('cross-origin-embedder-policy'), 'require-corp');
    assert.equal(vmWasm.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(vmWasm.headers.get('x-wasmdroid'), '1');

    const vmRevJs = await wdf('/android-vm/r4/assets/app.js');
    assert.equal(vmRevJs.status, 200, 'serves cache-busted /android-vm/r4/assets/app.js');
    assert.equal((await wdf('/android-vm/r3/assets/app.js')).status, 200, 'keeps backward-compatible /android-vm/r3/assets/app.js');
    assert.equal(vmRevJs.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(vmRevJs.headers.get('cross-origin-embedder-policy'), 'require-corp');
    assert.equal(vmRevJs.headers.get('cross-origin-resource-policy'), 'same-origin');

    const vmMainPatched = await (await wdf('/android-vm/r4/assets/android-DA4Iv_QD.js')).text();
    assert.ok(vmMainPatched.includes('uo=4096') && vmMainPatched.includes('n.memoryMiB>4096') && vmMainPatched.includes('e.memoryMiB<=t') && vmMainPatched.includes('zb.get(`mem`)'), 'patches android-DA4Iv_QD.js to 4096 MiB ceiling + ?mem= selector');
    assert.ok(vmMainPatched.includes('zb.get(`realdev`)===`1`') && vmMainPatched.includes('androidboot.verifiedbootstate=green androidboot.vbmeta.device_state=locked androidboot.flash.locked=1') && vmMainPatched.includes('androidboot.serialno='), 'patches ?realdev=1 boot cmdline flags');
    assert.ok(vmMainPatched.includes('globalThis.__webideAndroidVm=e') && vmMainPatched.includes('vmReady') && vmMainPatched.includes('ev.origin !== location.origin || ev.source !== window.parent'), 'patches live VM capture + strict same-origin parent-only exec bridge');
    assert.ok(vmMainPatched.includes('writeMedia') && vmMainPatched.includes('/sdcard/DCIM/Camera/'), 'patches writeMedia bridge for Android camera gallery');

    const vmKernelPatched = await (await wdf('/android-vm/r4/assets/_virtual_unkernel-kernel-W84GjTRc.js')).text();
    assert.ok(vmKernelPatched.includes('[3840,3584,3072,2048,1024') && vmKernelPatched.includes('t<=4||n?512:4096') && vmKernelPatched.includes('mib:4096'), 'patches kernel fallback ladder to 4096 MiB');

    const vmJs = await wdf('/assets/app.js');
    assert.equal(vmJs.status, 200, 'serves unpacked /assets/app.js');
    assert.equal(vmJs.headers.get('cross-origin-embedder-policy'), 'require-corp');
    const vmJson = await wdf('/lineage/v6/1080/set.json');
    assert.equal(vmJson.status, 200, 'serves unpacked /lineage/v6/1080/set.json');

    const hotlink = await wdf('/files/distros/android-25b3694716302df8.erofs', { headers: { 'sec-fetch-site': 'cross-site' } });
    assert.equal(hotlink.status, 403, 'blocks cross-site image hotlink without wd cookie');

    const wdSess = await wdf('/session', { method: 'POST', headers: { origin: `http://127.0.0.1:${WD_PORT}`, 'sec-fetch-site': 'same-origin' } });
    const wdCookie = (wdSess.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(wdCookie.startsWith('wd='), 'session issues wd cookie');

    const headImg = await wdf('/files/distros/android-25b3694716302df8.erofs', { method: 'HEAD', headers: { cookie: wdCookie } });
    assert.equal(headImg.status, 200, 'HEAD image with wd cookie returns 200');
    assert.equal(headImg.headers.get('accept-ranges'), 'bytes');
    assert.equal(headImg.headers.get('content-length'), String(mockErofs.length));

    const rangeImg = await wdf('/files/distros/android-25b3694716302df8.erofs', { headers: { 'sec-fetch-site': 'same-origin', range: 'bytes=0-15' } });
    assert.equal(rangeImg.status, 206, 'Range request streams 206 Partial Content');
    assert.equal(rangeImg.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(rangeImg.headers.get('cross-origin-embedder-policy'), 'require-corp');
    assert.equal(rangeImg.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(rangeImg.headers.get('content-range'), `bytes 0-15/${mockErofs.length}`);
    assert.equal(await rangeImg.text(), '0123456789ABCDEF');

    const androidToolSrc = fs.readFileSync(path.join(rootDir, 'web', 'tools', 'android.js'), 'utf8');
    assert.ok(!androidToolSrc.includes("serverStatus.wispEnabled ? builtInWisp : '0'"), 'android.js must not disable virtual NIC with ?wisp=0 by default');
    assert.ok(androidToolSrc.includes('camera; microphone') && androidToolSrc.includes('getUserMedia') && androidToolSrc.includes('writeMedia'), 'android.js delegates camera permission and bridges captures via writeMedia');
  } finally {
    wdBridge.kill();
    mockReleaseSrv.close();
  }

  // End-to-end WebSocket test for /remote/signal signaling relay (create -> bad PIN -> join -> relay -> host-left + cross-origin 403)
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('/remote/signal test timed out')), 8000);
    const badSock = net.connect(PORT, '127.0.0.1');
    badSock.on('connect', () => {
      badSock.write(`GET /remote/signal HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nOrigin: https://evil.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: ${Buffer.from('0123456789abcdef').toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    let badResp = '';
    badSock.on('data', d => { badResp += d.toString('utf8'); });
    badSock.on('end', () => {
      try {
        assert.ok(badResp.includes('403 Forbidden'), 'rejects cross-origin /remote/signal upgrade');
        function openSignalWs(origin) {
          return new Promise((res2, rej2) => {
            const s = net.connect(PORT, '127.0.0.1');
            let raw = Buffer.alloc(0), pastHttp = false;
            const queue = [], waiters = [];
            const push = (obj) => { if (waiters.length) waiters.shift()(obj); else queue.push(obj); };
            const send = (obj) => {
              const payload = Buffer.from(JSON.stringify(obj), 'utf8');
              const mask = Buffer.from([7, 3, 9, 1]);
              let hdr;
              if (payload.length < 126) hdr = Buffer.from([0x81, 0x80 | payload.length]);
              else { hdr = Buffer.alloc(4); hdr[0] = 0x81; hdr[1] = 0x80 | 126; hdr.writeUInt16BE(payload.length, 2); }
              s.write(Buffer.concat([hdr, mask, Buffer.from(payload.map((b, i) => b ^ mask[i % 4]))]));
            };
            const recv = () => queue.length ? Promise.resolve(queue.shift()) : new Promise(r => waiters.push(r));
            s.on('connect', () => s.write(`GET /remote/signal HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nOrigin: ${origin}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: ${Buffer.from('abcdef0123456789').toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
            s.on('data', chunk => {
              raw = Buffer.concat([raw, chunk]);
              if (!pastHttp) {
                const i = raw.indexOf('\r\n\r\n');
                if (i < 0) return;
                const head = raw.subarray(0, i).toString('utf8');
                if (!head.includes('101 Switching Protocols')) return rej2(new Error('WS upgrade failed: ' + head));
                raw = raw.subarray(i + 4);
                pastHttp = true;
                res2({ send, recv, close: () => s.destroy() });
              }
              while (raw.length >= 2) {
                const op = raw[0] & 0x0f;
                let len = raw[1] & 0x7f, at = 2;
                if (len === 126) { if (raw.length < 4) return; len = raw.readUInt16BE(2); at = 4; }
                if (raw.length < at + len) return;
                const body = raw.subarray(at, at + len);
                raw = raw.subarray(at + len);
                if (op === 0x01) push(JSON.parse(body.toString('utf8')));
              }
            });
            s.on('error', rej2);
          });
        }
        (async () => {
          const host = await openSignalWs(B);
          const viewer = await openSignalWs(B);
          try {
            host.send({ t: 'create', room: 'RM2026', pin: '654321', meta: { label: 'Mac', osInput: true } });
            const created = await host.recv();
            assert.equal(created.t, 'created');
            assert.equal(created.room, 'RM2026');

            viewer.send({ t: 'join', room: 'RM2026', pin: '000000' });
            const badPin = await viewer.recv();
            assert.equal(badPin.t, 'error');
            assert.equal(badPin.code, 'bad-pin');

            viewer.send({ t: 'join', room: 'RM2026', pin: '654321', name: 'TestViewer' });
            const joined = await viewer.recv();
            assert.equal(joined.t, 'joined');
            const peerJoin = await host.recv();
            assert.equal(peerJoin.t, 'peer-join');
            assert.equal(peerJoin.peerId, joined.peerId);

            host.send({ t: 'offer', to: joined.peerId, sdp: { type: 'offer', sdp: 'v=0' } });
            const offer = await viewer.recv();
            assert.equal(offer.t, 'offer');
            assert.equal(offer.from, 'host');
            assert.equal(offer.sdp.sdp, 'v=0');

            viewer.send({ t: 'answer', sdp: { type: 'answer', sdp: 'v=0-ans' } });
            const ans = await host.recv();
            assert.equal(ans.t, 'answer');
            assert.equal(ans.from, joined.peerId);

            host.close();
            const left = await viewer.recv();
            assert.equal(left.t, 'host-left');
            clearTimeout(timer);
            resolve();
          } finally {
            host.close();
            viewer.close();
          }
        })().catch(e => { clearTimeout(timer); reject(e); });
      } catch (e) { clearTimeout(timer); reject(e); }
    });
    badSock.on('error', e => { clearTimeout(timer); reject(e); });
  });

  // Verify ZERO files/folders were created on the server (stateless host)
  assert.deepEqual(fs.readdirSync(home), [], 'server never writes user files or state to disk');

  console.log('OK: stateless browser-local bridge self-check passed');
} finally {
  bridge.kill();
  prodBridge?.kill();
  companionProc?.kill();
  fs.rmSync(home, { recursive: true, force: true });
}
