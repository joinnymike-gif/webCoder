// Drives the iOS Simulator page in Chromium: same steps against the mock (Linux) and a real Simulator (macOS CI).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

export default async function ui({ step, root, base, token, zip, out, real }) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const bridge = spawn(process.execPath, [path.join(root, 'bridge.mjs')], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT: String(port) } });
  const browser = await chromium.launch();
  const slow = real ? 180000 : 15000;
  try {
    const url = `http://ios.localhost:${port}/`;
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
    const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('webideLang', 'en'); } catch {} });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // The setup guide probes the default companion port; nothing listens there in this test.
    page.on('console', m => { if (m.type() === 'error' && !/:47399\//.test(m.location().url)) errors.push(m.text()); });
    page.on('dialog', d => d.accept());
    const shot = n => page.screenshot({ path: path.join(out, `ui-${n}.png`) });
    const tab = n => page.getByRole('tab', { name: n, exact: true }).click();
    const button = n => page.locator('.ios-root').getByRole('button', { name: n, exact: true });
    // A run is over when a fresh report button appears (the previous run's button is marked first).
    const finished = async (start, timeout) => {
      await page.evaluate(() => document.querySelectorAll('.ios-run button').forEach(b => { b.dataset.old = '1'; }));
      await start();
      await page.waitForFunction(() => [...document.querySelectorAll('.ios-run button:not([data-old])')].some(b => b.textContent === 'Download HTML report'), null, { timeout });
    };
    const must = async (name, fn) => { let ok = false; await step(name, async () => { await fn(); ok = true; }); if (!ok) { await shot('failed'); throw new Error('Stopped after: ' + name); } };
    const script = async (text, want) => {
      await tab('Automation');
      await page.locator('.ios-root').getByLabel('Test script').fill(text);
      await finished(() => button('Run script').click(), 300000);
      const rows = await page.$$eval('.ios-steps-run li', l => l.map(x => x.className.slice(3) + ' ' + x.innerText.replace(/\s+/g, ' ')));
      assert.ok(rows.every(r => r.startsWith('pass')) === want, rows.join('\n'));
      return rows;
    };

    await must('ui: page opens with setup guidance', async () => { await page.goto(url); await page.getByText('Running real iOS needs a Mac').waitFor(); await shot('1-start'); });
    await step('ui: IPA check runs without a Mac', async () => {
      await tab('IPA Check'); await page.locator('.ios-root input[accept=".ipa,.zip"]').setInputFiles(zip);
      await page.getByText('com.mywebide.fixture').first().waitFor(); assert.ok(await page.getByText('Simulator build', { exact: true }).isVisible()); await shot('2-ipa');
    });
    await must('ui: connect by address + token', async () => {
      await tab('Connect');
      const cloud = page.locator('details', { hasText: 'Option 2' }); if (!(await cloud.evaluate(d => d.open))) await cloud.locator('summary').click();
      await page.locator('.ios-root').getByLabel('Address').fill(base); await page.locator('.ios-root').getByLabel('Token').fill(token); await cloud.getByRole('button', { name: 'Connect', exact: true }).click();
      await page.locator('.ios-dot.on').waitFor({ timeout: slow });
    });
    await must('ui: live screen', async () => { await page.waitForFunction(() => document.querySelector('.ios-veil')?.hidden, null, { timeout: slow }); });
    await must('ui: install app file', async () => {
      await tab('App'); await page.locator('.ios-root input[accept=".ipa,.zip,.gz"]').setInputFiles(zip);
      await page.waitForFunction(() => [...document.querySelectorAll('.ios-top select')].at(-1)?.value === 'com.mywebide.fixture', null, { timeout: slow });
    });
    await step('ui: script with labels, typing and assertions', async () => { await script('launch\nwaitFor "Ready" 30\ntap "Tap me"\nassert "Tapped 1"\ntap "Name"\nwait 1.5\ntype "bob7"\nkey enter\nassert "Hello bob7"\nassertRunning\nscreenshot "done"', true); await shot('3-script'); });
    await step('ui: touch on the live screen', async () => {
      // Aim at the button through its accessibility frame, exactly as a person would aim with the mouse.
      const ax = await (await fetch(`${base}/sys/ios/ax?udid=${await page.locator('.ios-top select').first().inputValue()}`, { headers: { authorization: 'Bearer ' + token } })).json();
      const n = ax.nodes.find(x => x.label === 'Tap me'), r = await page.locator('.ios-screen').boundingBox(), b = 6; // canvas border
      const before = await page.evaluate(() => (window.__px = () => { const c = document.querySelector('.ios-screen'), d = c.getContext('2d').getImageData(0, Math.floor(c.height * 0.135), c.width, Math.floor(c.height * 0.035)).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] < 128; return Math.round(n / 40); })());
      await page.mouse.click(r.x + b + (r.width - 2 * b) * n.center.x / ax.screen.width, r.y + b + (r.height - 2 * b) * n.center.y / ax.screen.height, { delay: 80 });
      if (real) { // the picture must follow too: the status label's pixels change from "Hello bob7"
        const t = Date.now(); await page.waitForFunction(b => window.__px() !== b, before, { timeout: 8000 });
        console.log(`     picture updated ${Date.now() - t} ms after the click`);
      }
      await script('assert "Tapped 2"', true);
    });
    await step('ui: record actions into a script', async () => {
      await page.locator('.ios-root').getByLabel('Test script').fill(''); await button('Record actions').click(); await page.waitForTimeout(real ? 4000 : 1200);
      const ax = await (await fetch(`${base}/sys/ios/ax?udid=${await page.locator('.ios-top select').first().inputValue()}`, { headers: { authorization: 'Bearer ' + token } })).json();
      const n = ax.nodes.find(x => x.label === 'Tap me'), r = await page.locator('.ios-screen').boundingBox();
      await page.mouse.click(r.x + r.width * n.center.x / ax.screen.width, r.y + r.height * n.center.y / ax.screen.height, { delay: 80 });
      await button('Finish recording').click();
      assert.equal((await page.locator('.ios-root').getByLabel('Test script').inputValue()).trim(), 'tap "Tap me"');
    });
    if (real) await step('ui: touch lands correctly in landscape', async () => {
      await script('launch\nwaitFor "Ready" 30\nrotate left\nwait 2', true);
      const ax = await (await fetch(`${base}/sys/ios/ax?udid=${await page.locator('.ios-top select').first().inputValue()}`, { headers: { authorization: 'Bearer ' + token } })).json();
      const n = ax.nodes.find(x => x.label === 'Tap me'), c = page.locator('.ios-screen'), r = await c.boundingBox(), b = 6;
      console.log('     ' + JSON.stringify({ screen: ax.screen, frame: n.frame, canvas: r }));
      assert.ok(r.width > r.height, 'the picture turns to landscape');
      const w = Math.max(ax.screen.width, ax.screen.height), h = Math.min(ax.screen.width, ax.screen.height);
      await page.mouse.click(r.x + b + (r.width - 2 * b) * n.center.x / w, r.y + b + (r.height - 2 * b) * n.center.y / h, { delay: 80 });
      await script('assert "Tapped 1"\nrotate portrait\nwait 1', true);
    });
    if (real) {
      await step('ui: failing script reports the crash', async () => { const rows = await script('launch\nwaitFor "Ready" 30\ntap "Crash now"\nwait 3\nassertRunning', false); assert.ok(rows.at(-1).startsWith('fail'), rows.join('\n')); await page.locator('.ios-crash').first().waitFor({ timeout: 5000 }); await shot('4-crash'); });
    } else await step('ui: failing step stops the run', async () => { const rows = await script('launch\nassert "Nope"\nhome', false); assert.deepEqual(rows.map(r => r.split(' ')[0]), ['pass', 'fail', 'skip']); });
    await step('ui: one-click full test + report', async () => {
      await tab('Automation'); await finished(() => button('Run full test').click(), 420000);
      const rows = await page.$$eval('.ios-steps-run li', l => l.map(x => x.className.slice(3) + ' ' + x.innerText.replace(/\s+/g, ' ')));
      await shot('5-full');
      const [dl] = await Promise.all([page.waitForEvent('download'), button('Download HTML report').click()]);
      const html = fs.readFileSync(await dl.path(), 'utf8'); fs.writeFileSync(path.join(out, 'report.html'), html);
      console.log('     ' + rows.join('\n     '));
      if (real) {
        // The monkey may legitimately press "Crash now"; then the tool must say so. Anything else must pass.
        const bad = rows.filter(r => r.startsWith('fail'));
        assert.ok(!bad.length || /monkey|assertNoCrash|assertRunning/.test(bad[0]), rows.join('\n'));
        if (bad.length) assert.ok(html.includes('EXC_'), 'the crash is in the report');
      } else assert.ok(rows.every(r => r.startsWith('pass')), rows.join('\n'));
      assert.ok(html.includes('data:image/png;base64,'));
    });
    await step('ui: logs', async () => { await tab('Logs'); await button('Start').click(); await button('Stop').waitFor(); if (real) { await script('launch\nwaitFor "Ready" 30\ntap "Tap me"\nassert "Tapped 1"', true); await tab('Logs'); await page.locator('.ios-logbox', { hasText: 'fixture-tap' }).waitFor({ timeout: 20000 }); } else await page.locator('.ios-logbox', { hasText: 'mock log line' }).waitFor(); await shot('6-logs'); });
    await step('ui: no page errors', async () => { await tab('Environment'); await shot('7-env'); assert.deepEqual(errors, []); });
    if (!real) await step('ui: phone-sized window has no sideways scroll', async () => { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300); await shot('8-mobile'); assert.equal(await page.evaluate(() => { const b = document.querySelector('.ios-root'); return b.scrollWidth > b.clientWidth + 1; }), false); });
  } finally { await browser.close(); bridge.kill(); }
}
