// TEMPORARY diagnosis: which action restores simulator accessibility after XCUITest?
import { spawn, spawnSync } from 'node:child_process';
const sh = (c, t = 600000) => { const r = spawnSync('bash', ['-c', c], { encoding: 'utf8', timeout: t, maxBuffer: 1e8 }); return (r.stdout + r.stderr).trim(); };
const sleep = ms => new Promise(r => setTimeout(r, ms)), T = 'p'.repeat(32), H = { authorization: 'Bearer ' + T }, B = 'http://127.0.0.1:47411/sys/ios/', BUNDLE = 'com.mywebide.fixture';
const j = JSON.parse(sh('xcrun simctl list devices -j')); const rt = Object.keys(j.devices).find(k => /iOS-18-5/.test(k)), U = j.devices[rt].find(d => /^iPhone 16$/.test(d.name)).udid;
console.log('sim', U, sh(`xcrun simctl boot ${U}; xcrun simctl bootstatus ${U} -b | tail -1`));
sh('xcodegen generate --quiet --spec test/ios-fixture/project.yml');
const comp = spawn('node', ['companion/companion.mjs', '--ios-only', '--root', '.', '--port', '47411'], { stdio: 'ignore', env: { ...process.env, WEBIDE_COMPANION_TOKEN: T } });
await sleep(2000);
const post = async (p, b) => (await fetch(B + p, { method: 'POST', headers: H, body: JSON.stringify({ udid: U, ...b }) })).json();
const job = async s => { for (;;) { const x = await (await fetch(`${B}job?id=${s.job}`, { headers: H })).json(); if (x.status !== 'running') return x; await sleep(500); } };
const prefs = l => console.log(`-- prefs ${l}:`, sh(`xcrun simctl spawn ${U} defaults read com.apple.Accessibility`).replace(/\s+/g, ' ').slice(0, 1500));
const relaunch = () => sh(`xcrun simctl launch --terminate-running-process ${U} ${BUNDLE}`);
const ax = async l => { const t = Date.now(); for (let i = 0; i < 2; i++) { const r = await fetch(`${B}ax?udid=${U}`, { headers: H }), x = await r.text(); if (r.status === 200 && x.includes('Tap me')) { console.log(`== ${l}: AX OK (${Date.now() - t} ms)`); return true; } if (i) console.log(`== ${l}: AX BROKEN ${r.status} ${x.slice(0, 120)}`); } return false; };
const xc = action => post('xcode', { action, path: 'test/ios-fixture/WebIDEFixture.xcodeproj', scheme: 'WebIDEFixture', only: action === 'test' ? ['FixtureUITests/FixtureUITests/testTap'] : [] }).then(job);
prefs('fresh'); console.log('build', (await xc('build')).status); relaunch(); await job(await post('screen')); await ax('before'); await ax('before2'); prefs('working');
const breakIt = async () => { console.log('test', (await xc('test')).result?.passed); relaunch(); await sleep(2000); const b = !(await ax('after XCUITest + relaunch')); if (b) prefs('broken'); return b; };
const D = k => `xcrun simctl spawn ${U} defaults write com.apple.Accessibility ${k} -bool true`;
const fixes = [
  ['defaults (App+Accessibility) + relaunch', async () => { sh(D('ApplicationAccessibilityEnabled') + ';' + D('AccessibilityEnabled')); relaunch(); }],
  ['same + notify app.ax/ax + relaunch', async () => { for (const n of ['com.apple.accessibility.cache.app.ax', 'com.apple.accessibility.cache.ax', 'com.apple.accessibility.cache.automation']) sh(`xcrun simctl spawn ${U} notifyutil -p ${n}`); relaunch(); }],
  ['helper restart + relaunch', async () => { sh('pkill -f serve-sim'); await sleep(2000); await job(await post('screen')); relaunch(); }],
  ['SpringBoard restart + relaunch', async () => { sh(`xcrun simctl spawn ${U} launchctl kickstart -k system/com.apple.SpringBoard`); await sleep(15000); relaunch(); }],
  ['reboot', async () => { await post('shutdown'); await job(await post('boot')); await job(await post('screen')); relaunch(); }],
];
if (await breakIt()) for (const [n, f] of fixes) { await f(); await sleep(2500); if (await ax(n)) { prefs('fixed'); break; } }
console.log('second round'); if (await breakIt()) { const [n, f] = fixes[2]; await f(); await sleep(2500); await ax('only ' + n); }
comp.kill(); process.exit(0);
