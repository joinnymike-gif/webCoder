// In-memory stateless host & streaming range proxy for the embedded wasmdroid browser Android emulator.
// Zero files written to disk; zero memory buffering for large disk/snapshot assets.
import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';

export const WASMDROID_RELEASE_TAG = 'v0.0.1';
export const WASMDROID_MAX_MEMORY_MIB = 4096;
export const WASMDROID_DEFAULT_BASE = 'https://github.com/Aditya1404Sal/wasmdroid/releases/download/v0.0.1/';
const WASMDROID_PAGE_ZIP = 'wasmdroid-page.zip';
const WASMDROID_PAGE_SHA256 = '6daa8e78ab22555c44db313e0c12d55e1583e4ff0b9abcc0e6a0c3dc9d743460';
const MAX_PAGE_ZIP_BYTES = 32 * 1024 * 1024;
const RESOLVED_URL_TTL_MS = 180_000;

export const ANDROID_VM_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' blob: ws: wss: http://127.0.0.1:* http://localhost:*",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "frame-ancestors 'self'",
].join('; ');

export const WASMDROID_ISOLATION_HEADERS = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
  'cross-origin-resource-policy': 'same-origin',
  'x-wasmdroid': '1',
};

const ASSET_PREFIX_REV = '/android-vm/r4/assets/';
const ASSET_PREFIX_PREVS = ['/android-vm/r3/assets/', '/android-vm/r2/assets/'];
const REWRITE_ASSET_PREFIX_FILES = new Set([
  'index.html',
  'assets/android-DA4Iv_QD.js',
  'assets/_virtual_unkernel-kernel-W84GjTRc.js',
  'assets/web-worker-entry-CBnDyned.js',
  'assets/android-BLpEzfOT.css',
]);

const WASMDROID_EXEC_BRIDGE_JS = ';(' + (() => {
  if (globalThis.__webideWdBridge) return;
  globalThis.__webideWdBridge = 1;
  window.addEventListener('message', async (ev) => {
    if (ev.origin !== location.origin || ev.source !== window.parent) return;
    const m = ev.data;
    if (!m || m.__wdHost !== 1) return;
    const id = m.id;
    const reply = (p) => { try { ev.source.postMessage({ __wdBridge: 1, id, ...p }, location.origin); } catch {} };
    const vm = globalThis.__webideAndroidVm || null;
    if (m.cmd === 'status') return reply({ ok: true, ready: Boolean(vm && typeof vm.exec === 'function') });
    if (!vm || typeof vm.exec !== 'function') return reply({ ok: false, error: 'vm_not_ready' });
    try {
      const ms = Math.max(3000, Math.min(60000, Number(m.timeoutMs) || 25000));
      if (m.cmd === 'exec') {
        const r = await vm.exec('sh', ['-c', String(m.script || '')], { signal: AbortSignal.timeout(ms) });
        return reply({ ok: true, exitCode: r.exitCode, stdout: String(r.stdout || ''), stderr: String(r.stderr || '') });
      }
      if (m.cmd === 'writeResetprop') {
        const b64 = String(m.base64 || '').replace(/\s+/g, '');
        if (!b64 || b64.length > 11184816 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
          return reply({ ok: false, error: 'invalid_resetprop_payload' });
        }
        const tmp = '/data/local/tmp/.rp.b64';
        const dst = '/data/local/tmp/resetprop';
        const sz = 7000;
        const init = await vm.exec('sh', ['-c', 'mkdir -p /data/local/tmp && : > ' + tmp], { signal: AbortSignal.timeout(ms) });
        if (init.exitCode !== 0) return reply({ ok: false, error: String(init.stderr || init.stdout || 'init_failed') });
        for (let i = 0; i < b64.length; i += sz) {
          const ch = b64.slice(i, i + sz);
          const w = await vm.exec('sh', ['-c', "printf '%s' '" + ch + "' >> " + tmp], { signal: AbortSignal.timeout(ms) });
          if (w.exitCode !== 0) return reply({ ok: false, error: String(w.stderr || w.stdout || 'chunk_failed') });
        }
        const fin = await vm.exec('sh', ['-c', 'base64 -d ' + tmp + ' > ' + dst + '.new && mv -f ' + dst + '.new ' + dst + ' && chmod 755 ' + dst + ' && rm -f ' + tmp + ' && ls -l ' + dst], { signal: AbortSignal.timeout(ms) });
        return reply({ ok: fin.exitCode === 0, exitCode: fin.exitCode, stdout: String(fin.stdout || ''), stderr: String(fin.stderr || '') });
      }
      if (m.cmd === 'writeMedia') {
        const b64 = String(m.base64 || '').replace(/\s+/g, '');
        if (!b64 || b64.length > 11184816 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
          return reply({ ok: false, error: 'invalid_media_payload' });
        }
        const name = String(m.filename || ('IMG_' + Date.now() + '.jpg')).trim();
        if (!/^[A-Za-z0-9._-]{1,64}\.(jpg|jpeg|png|webp)$/i.test(name)) {
          return reply({ ok: false, error: 'invalid_media_filename' });
        }
        const tmp = '/data/local/tmp/.cam.b64';
        const dst = '/sdcard/DCIM/Camera/' + name;
        const sz = 7000;
        const init = await vm.exec('sh', ['-c', 'mkdir -p /data/local/tmp /sdcard/DCIM/Camera && : > ' + tmp], { signal: AbortSignal.timeout(ms) });
        if (init.exitCode !== 0) return reply({ ok: false, error: String(init.stderr || init.stdout || 'init_failed') });
        for (let i = 0; i < b64.length; i += sz) {
          const ch = b64.slice(i, i + sz);
          const w = await vm.exec('sh', ['-c', "printf '%s' '" + ch + "' >> " + tmp], { signal: AbortSignal.timeout(ms) });
          if (w.exitCode !== 0) return reply({ ok: false, error: String(w.stderr || w.stdout || 'chunk_failed') });
        }
        const fin = await vm.exec('sh', ['-c', 'mkdir -p /sdcard/DCIM/Camera && base64 -d ' + tmp + ' > ' + dst + ' && rm -f ' + tmp + ' && (am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://' + dst + ' >/dev/null 2>&1 || true) && ls -l ' + dst], { signal: AbortSignal.timeout(ms) });
        return reply({ ok: fin.exitCode === 0, path: dst, exitCode: fin.exitCode, stdout: String(fin.stdout || ''), stderr: String(fin.stderr || '') });
      }
      return reply({ ok: false, error: 'unknown_cmd' });
    } catch (err) {
      return reply({ ok: false, error: String(err?.message || err) });
    }
  });
}).toString() + ')();';

function patchWasmdroidMemory(zipName, text) {
  if (zipName === 'assets/android-DA4Iv_QD.js') {
    let out = text
      .replace('lo=4*1024**3,uo=2048,fo=16*1024**3', 'lo=4*1024**3,uo=4096,fo=16*1024**3')
      .replace('n.memoryMiB>2048&&t(', 'n.memoryMiB>4096&&t(')
      .replace('function os(e,t=uo){return e.memoryMiB===t?null:', 'function os(e,t=uo){return e.memoryMiB<=t?null:')
      .replace('ix=uo,', 'ix=(()=>{let m=Number(zb.get(`mem`));return Number.isInteger(m)&&m>=512&&m<=4096?m:uo})(),');
    out = out.replace(
      'function v_(e,t=320){let n=t===320?__:__.replace(`androidboot.lcd_density=320`,`androidboot.lcd_density=${t}`);return e?`${n} androidboot.kw_look=${e.mode===`yes`?`dark`:`light`}`:n}',
      'function v_(e,t=320){let n=t===320?__:__.replace(`androidboot.lcd_density=320`,`androidboot.lcd_density=${t}`);if(zb.get(`realdev`)===`1`){n=n.replace(`androidboot.verifiedbootstate=orange`,`androidboot.verifiedbootstate=green androidboot.vbmeta.device_state=locked androidboot.flash.locked=1`);let sn=String(zb.get(`sn`)||``).trim();if(/^[A-Za-z0-9]{6,20}$/.test(sn))n+=` androidboot.serialno=${sn} androidboot.boot.serialno=${sn}`}return e?`${n} androidboot.kw_look=${e.mode===`yes`?`dark`:`light`}`:n}',
    );
    out = out.replace(
      'function pS(e){tS=e;',
      'function pS(e){tS=e;globalThis.__webideAndroidVm=e;try{window.parent?.postMessage({__wdBridge:1,type:`vmReady`},location.origin)}catch{}',
    );
    if (out.includes('export{Eu as n,B as t};')) {
      out = out.replace('export{Eu as n,B as t};', WASMDROID_EXEC_BRIDGE_JS + 'export{Eu as n,B as t};');
    }
    return out;
  }
  if (zipName === 'assets/_virtual_unkernel-kernel-W84GjTRc.js') {
    return text
      .replace('var Ev=Object.freeze([1024,512,384,256,192,128,96,64]);', 'var Ev=Object.freeze([3840,3584,3072,2048,1024,512,384,256,192,128,96,64]);')
      .replace('t<=4||n?512:2048', 't<=4||n?512:4096')
      .replace('{mib:2048,why:`auto`}', '{mib:4096,why:`auto`}');
  }
  return text;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Strict allowlist of large release assets streamed directly from GitHub Releases (supports Range).
const STREAM_ASSETS = new Map([
  ['/files/distros/android-25b3694716302df8.erofs', { file: 'android-25b3694716302df8.erofs', size: 983195648 }],
  ['/lineage/v6/1080/light/home.kwsnap.gz', { file: 'set-1080-4cpus-home.kwsnap.gz', size: 289305143 }],
  ['/lineage/v6/1080/light/data.kwsparse.gz', { file: 'set-1080-4cpus-data.kwsparse.gz', size: 6567882 }],
  ['/lineage/v6/1080/light-8/home.kwsnap.gz', { file: 'set-1080-8cpus-home.kwsnap.gz', size: 292442655 }],
  ['/lineage/v6/1080/light-8/data.kwsparse.gz', { file: 'set-1080-8cpus-data.kwsparse.gz', size: 6520172 }],
  ['/lineage/v6/1440/light/home.kwsnap.gz', { file: 'set-1440-4cpus-home.kwsnap.gz', size: 263815941 }],
  ['/lineage/v6/1440/light/data.kwsparse.gz', { file: 'set-1440-4cpus-data.kwsparse.gz', size: 6854511 }],
  ['/lineage/v6/1440/light-8/home.kwsnap.gz', { file: 'set-1440-8cpus-home.kwsnap.gz', size: 270828237 }],
  ['/lineage/v6/1440/light-8/data.kwsparse.gz', { file: 'set-1440-8cpus-data.kwsparse.gz', size: 6812938 }],
]);

export function resolveWasmdroidStreamAsset(pathname) {
  return STREAM_ASSETS.get(pathname) || null;
}

export function isWasmdroidStaticPath(pathname) {
  if (pathname === '/android-vm' || pathname === '/android-vm/' || pathname === '/android-vm/index.html') return true;
  if (pathname === '/licenses.md') return true;
  if (pathname.startsWith(ASSET_PREFIX_REV) && !pathname.includes('..')) return true;
  if (ASSET_PREFIX_PREVS.some(pre => pathname.startsWith(pre)) && !pathname.includes('..')) return true;
  if (pathname.startsWith('/assets/') && !pathname.includes('..')) return true;
  if (pathname.startsWith('/_android/') && !pathname.includes('..')) return true;
  if (/^\/lineage\/v6\/(?:[a-z0-9_-]+\/){0,2}[a-z0-9_-]+\.json$/.test(pathname)) return true;
  return false;
}

function zipNameForPath(pathname) {
  if (pathname === '/android-vm' || pathname === '/android-vm/' || pathname === '/android-vm/index.html') return 'index.html';
  if (pathname.startsWith(ASSET_PREFIX_REV)) return 'assets/' + pathname.slice(ASSET_PREFIX_REV.length);
  for (const pre of ASSET_PREFIX_PREVS) {
    if (pathname.startsWith(pre)) return 'assets/' + pathname.slice(pre.length);
  }
  return pathname.startsWith('/') ? pathname.slice(1) : pathname;
}

function extname(name) {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

function findEocd(buf) {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) return i;
  }
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function parseZipInMemory(buf) {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('Invalid wasmdroid-page.zip: EOCD missing');
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize > buf.length) throw new Error('Invalid wasmdroid-page.zip: CD out of range');

  const entries = new Map();
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  while (pos + 46 <= cdEnd) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const fnLen = buf.readUInt16LE(pos + 28);
    const exLen = buf.readUInt16LE(pos + 30);
    const cmLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + fnLen).toString('utf8');
    pos += 46 + fnLen + exLen + cmLen;

    if (!name || name.endsWith('/') || lfhOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(lfhOffset) !== 0x04034b50) continue;
    const lfnLen = buf.readUInt16LE(lfhOffset + 26);
    const lexLen = buf.readUInt16LE(lfhOffset + 28);
    const dataOffset = lfhOffset + 30 + lfnLen + lexLen;
    if (dataOffset + compSize > buf.length) continue;
    entries.set(name, { method, compSize, uncompSize, dataOffset });
  }
  return entries;
}

function allowedUpstreamUrl(raw, baseOrigin) {
  try {
    const u = new URL(raw);
    if (u.username || u.password) return false;
    if (baseOrigin && u.origin === baseOrigin) return true;
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === 'github.com' || h.endsWith('.githubusercontent.com');
  } catch {
    return false;
  }
}

async function fetchWithRedirects(startUrl, baseOrigin, { method = 'GET', headers = {}, timeoutMs = 60000, signal } = {}) {
  let url = startUrl;
  const sig = signal || AbortSignal.timeout(timeoutMs);
  for (let hop = 0; ; hop++) {
    if (!allowedUpstreamUrl(url, baseOrigin)) throw new Error('Disallowed wasmdroid upstream URL');
    const r = await fetch(url, { method, headers, redirect: 'manual', signal: sig });
    const loc = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (!loc) return { res: r, finalUrl: url, redirected: hop > 0 };
    await r.body?.cancel();
    if (hop >= 5) throw new Error('Too many wasmdroid upstream redirects');
    url = new URL(loc, url).href;
  }
}

const b64u = buf => Buffer.from(buf).toString('base64url');
const unb64u = str => {
  try { return Buffer.from(String(str || ''), 'base64url'); } catch { return null; }
};

export function createWasmdroidHandler({ baseUrl = WASMDROID_DEFAULT_BASE, verifyPageSha256 = true } = {}) {
  const base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const baseOrigin = new URL(base).origin;
  const cookieSecret = crypto.randomBytes(32);
  const resolvedCache = new Map(); // pathname -> { url, exp }
  let pageState = null; // { rawBuf, entries, decoded: Map<name, { raw, gz, etag }> }
  let pagePromise = null;

  async function ensurePageLoaded() {
    if (pageState) return pageState;
    if (pagePromise) return pagePromise;
    pagePromise = (async () => {
      try {
        const { res } = await fetchWithRedirects(base + WASMDROID_PAGE_ZIP, baseOrigin, { timeoutMs: 120_000 });
        if (!res.ok) throw new Error(`Failed to fetch ${WASMDROID_PAGE_ZIP}: HTTP ${res.status}`);
        const cl = Number(res.headers.get('content-length') || 0);
        if (cl > MAX_PAGE_ZIP_BYTES) {
          await res.body?.cancel();
          throw new Error(`${WASMDROID_PAGE_ZIP} too large (${cl} bytes)`);
        }
        const chunks = [];
        let got = 0;
        for await (const c of res.body || []) {
          got += c.length;
          if (got > MAX_PAGE_ZIP_BYTES) throw new Error(`${WASMDROID_PAGE_ZIP} exceeded ${MAX_PAGE_ZIP_BYTES} bytes`);
          chunks.push(c);
        }
        const rawBuf = Buffer.concat(chunks, got);
        if (verifyPageSha256) {
          const sha = crypto.createHash('sha256').update(rawBuf).digest('hex');
          if (sha !== WASMDROID_PAGE_SHA256) {
            throw new Error(`wasmdroid-page.zip SHA-256 mismatch: expected ${WASMDROID_PAGE_SHA256}, got ${sha}`);
          }
        }
        const entries = parseZipInMemory(rawBuf);
        pageState = { rawBuf, entries, decoded: new Map() };
        return pageState;
      } catch (e) {
        pagePromise = null;
        throw e;
      }
    })();
    return pagePromise;
  }

  function getDecodedEntry(st, zipName) {
    let item = st.decoded.get(zipName);
    if (item) return item;
    const meta = st.entries.get(zipName);
    if (!meta) return null;
    const slice = st.rawBuf.subarray(meta.dataOffset, meta.dataOffset + meta.compSize);
    let raw = meta.method === 8 ? zlib.inflateRawSync(slice) : meta.method === 0 ? Buffer.from(slice) : null;
    if (!raw) throw new Error(`Unsupported ZIP method ${meta.method} for ${zipName}`);
    if (REWRITE_ASSET_PREFIX_FILES.has(zipName)) {
      const text = raw.toString('utf8').replace(/(?<=["'`(])\/assets\//g, ASSET_PREFIX_REV);
      raw = Buffer.from(patchWasmdroidMemory(zipName, text), 'utf8');
    }
    const etag = '"' + crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 16) + '"';
    const ext = extname(zipName);
    const gzippable = ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css' || ext === '.json' || ext === '.svg' || ext === '.wasm' || ext === '.md';
    item = { raw, gz: gzippable && raw.length > 512 ? zlib.gzipSync(raw, { level: 6 }) : null, etag };
    st.decoded.set(zipName, item);
    return item;
  }

  function issueCookie(isHttps) {
    const payload = b64u(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 43200 }));
    const sig = b64u(crypto.createHmac('sha256', cookieSecret).update(payload).digest());
    return `wd=${payload}.${sig}; Path=/; Max-Age=43200; HttpOnly; SameSite=Strict${isHttps ? '; Secure' : ''}`;
  }

  function hasValidCookie(req) {
    const header = String(req.headers.cookie || '');
    const part = header.split(';').map(s => s.trim()).find(s => s.startsWith('wd='));
    if (!part) return false;
    const [payload, sig, ...rest] = part.slice(3).split('.');
    if (!payload || !sig || rest.length) return false;
    const expected = crypto.createHmac('sha256', cookieSecret).update(payload).digest();
    const given = unb64u(sig);
    if (!given || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return false;
    try {
      const parsed = JSON.parse(unb64u(payload).toString('utf8'));
      return typeof parsed?.exp === 'number' && parsed.exp > Date.now() / 1000;
    } catch {
      return false;
    }
  }

  async function serveStatic(req, res, pathname) {
    const st = await ensurePageLoaded();
    const zipName = zipNameForPath(pathname);
    const entry = getDecodedEntry(st, zipName);
    if (!entry) {
      res.writeHead(404, { ...WASMDROID_ISOLATION_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('not found');
      return;
    }
    const isHtml = zipName === 'index.html';
    const isImmutable = zipName.startsWith('assets/') || zipName.startsWith('_android/');
    const cacheCtl = isHtml ? 'no-cache' : isImmutable ? 'public, max-age=86400' : 'public, max-age=3600';
    if (req.headers['if-none-match'] === entry.etag) {
      res.writeHead(304, { ...WASMDROID_ISOLATION_HEADERS, etag: entry.etag, 'cache-control': cacheCtl });
      res.end();
      return;
    }
    const mime = MIME[extname(zipName)] || 'application/octet-stream';
    const useGz = req.method === 'GET' && entry.gz && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    const body = req.method === 'HEAD' ? '' : (useGz ? entry.gz : entry.raw);
    const headers = {
      ...WASMDROID_ISOLATION_HEADERS,
      'content-type': mime,
      'cache-control': cacheCtl,
      etag: entry.etag,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      ...(useGz && { 'content-encoding': 'gzip', vary: 'Accept-Encoding' }),
    };
    if (isHtml) {
      headers['x-frame-options'] = 'SAMEORIGIN';
      headers['content-security-policy'] = ANDROID_VM_CSP;
    }
    res.writeHead(200, headers);
    res.end(body);
  }

  async function streamAsset(req, res, pathname) {
    const asset = resolveWasmdroidStreamAsset(pathname);
    if (!asset) {
      res.writeHead(404, { ...WASMDROID_ISOLATION_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const reqHdrs = {};
    if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/i.test(req.headers.range.trim())) {
      reqHdrs.range = req.headers.range.trim();
    }
    const ac = new AbortController();
    const onClose = () => ac.abort();
    req.on('close', onClose);
    res.on('close', onClose);

    try {
      const cached = resolvedCache.get(pathname);
      let upRes = null;
      if (cached && cached.exp > Date.now()) {
        const r = await fetch(cached.url, { method: req.method, headers: reqHdrs, redirect: 'manual', signal: ac.signal });
        if (r.status === 200 || r.status === 206) {
          upRes = r;
        } else {
          await r.body?.cancel();
          resolvedCache.delete(pathname);
        }
      }
      if (!upRes) {
        const out = await fetchWithRedirects(base + encodeURIComponent(asset.file), baseOrigin, {
          method: req.method,
          headers: reqHdrs,
          timeoutMs: 120_000,
          signal: ac.signal,
        });
        upRes = out.res;
        if (out.redirected && (upRes.status === 200 || upRes.status === 206)) {
          resolvedCache.set(pathname, { url: out.finalUrl, exp: Date.now() + RESOLVED_URL_TTL_MS });
        }
      }
      if (upRes.status !== 200 && upRes.status !== 206) {
        await upRes.body?.cancel();
        res.writeHead(upRes.status === 416 ? 416 : 502, {
          ...WASMDROID_ISOLATION_HEADERS,
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(`Upstream status ${upRes.status}`);
        return;
      }

      const headers = {
        ...WASMDROID_ISOLATION_HEADERS,
        'content-type': 'application/octet-stream',
        'accept-ranges': 'bytes',
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
        'x-robots-tag': 'noindex, nofollow, noarchive',
      };
      const cl = upRes.headers.get('content-length');
      const cr = upRes.headers.get('content-range');
      if (cl) headers['content-length'] = cl;
      if (cr && upRes.status === 206) headers['content-range'] = cr;

      res.writeHead(upRes.status, headers);
      if (req.method === 'HEAD' || !upRes.body) {
        await upRes.body?.cancel();
        res.end();
        return;
      }
      const stream = Readable.fromWeb(upRes.body);
      stream.on('error', () => { if (!res.destroyed) res.destroy(); });
      stream.pipe(res);
    } catch (e) {
      if (ac.signal.aborted && (req.destroyed || res.destroyed)) return;
      if (!res.headersSent) {
        res.writeHead(502, { ...WASMDROID_ISOLATION_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      }
      if (!res.destroyed) res.end(`Wasmdroid upstream error: ${e.message}`);
    } finally {
      req.off('close', onClose);
      res.off('close', onClose);
    }
  }

  return {
    issueCookie,
    hasValidCookie,
    serveStatic,
    streamAsset,
  };
}

// ---------- SSRF-hardened zero-dependency Wisp v1 WebSocket relay ----------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_MSG = 1 << 20;
const WISP_CREDIT = 128;
const WISP_CLOSE = { VOLUNTARY: 0x02, NETWORK_ERROR: 0x03, INVALID: 0x41, UNREACHABLE: 0x42, TIMEOUT: 0x43, REFUSED: 0x44, BLOCKED: 0x48 };

function ipv4Bytes(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const out = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    out.push(n);
  }
  return out;
}

function isPublicIpv4(b) {
  const [a, c] = b;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && c >= 64 && c <= 127) return false; // CGNAT
  if (a === 169 && c === 254) return false; // link-local
  if (a === 172 && c >= 16 && c <= 31) return false; // private
  if (a === 192 && c === 168) return false; // private
  if (a === 192 && c === 0 && (b[2] === 0 || b[2] === 2)) return false;
  if (a === 198 && (c === 18 || c === 19 || (c === 51 && b[2] === 100))) return false;
  if (a === 203 && c === 0 && b[2] === 113) return false;
  return true;
}

export function isPublicAddress(ip) {
  const raw = String(ip || '').trim().toLowerCase().split('%')[0];
  const v4 = ipv4Bytes(raw);
  if (v4) return isPublicIpv4(v4);
  if (!net.isIPv6(raw)) return false;

  // Handle IPv4-mapped or NAT64 trailing dotted quad
  const lastColon = raw.lastIndexOf(':');
  if (lastColon >= 0 && raw.includes('.')) {
    const embedded = ipv4Bytes(raw.slice(lastColon + 1));
    if (!embedded || !isPublicIpv4(embedded)) return false;
  }

  // Expand IPv6 into 8 16-bit groups
  let text = raw;
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    text = text.slice(0, dotted.index) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16);
  }
  const halves = text.split('::');
  if (halves.length > 2) return false;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if (fill < 0 || (halves.length === 1 && fill !== 0)) return false;
  const g = [...head, ...Array(fill).fill('0'), ...tail].map(x => parseInt(x || '0', 16));
  if (g.length !== 8 || g.some(n => Number.isNaN(n) || n < 0 || n > 0xffff)) return false;

  const isZero = g.slice(0, 7).every(n => n === 0);
  if (isZero && (g[7] === 0 || g[7] === 1)) return false; // :: or ::1
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && (g[5] === 0xffff || g[5] === 0)) {
    return isPublicIpv4([(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff]);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return false; // ULA fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
  if ((g[0] & 0xff00) === 0xff00) return false; // multicast ff00::/8
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentation
  if (g[0] === 0x0064 && g[1] === 0xff9b) return false; // NAT64
  return true;
}

function publicLookup(hostname, opts, cb) {
  dns.lookup(hostname, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    const pub = (list || []).filter(entry => isPublicAddress(entry.address));
    if (!pub.length) {
      const e = new Error(`Blocked non-public address for ${hostname}`);
      e.code = 'EBLOCKED';
      return cb(e);
    }
    if (opts?.all) return cb(null, pub);
    return cb(null, pub[0].address, pub[0].family);
  });
}

function wsFrame(opcode, payload) {
  const n = payload.length;
  const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
  head[0] = 0x80 | opcode;
  if (n < 126) head[1] = n;
  else if (n < 65536) { head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
}

function acceptBinaryWs(req, socket, head, onMessage, onClose) {
  const key = req.headers['sec-websocket-key'];
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' || typeof key !== 'string') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return null;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);

  let buf = head?.length ? Buffer.from(head) : Buffer.alloc(0);
  let parts = [], partsLen = 0, partsOp = 0, closed = false;
  const ws = {
    send(payload) { if (!closed) socket.write(wsFrame(0x02, payload)); },
    close(code = 1000) {
      if (closed) return;
      closed = true;
      const body = Buffer.alloc(2);
      body.writeUInt16BE(code);
      socket.end(wsFrame(0x08, body));
    },
  };
  socket.on('close', () => { closed = true; onClose?.(); onClose = null; });
  socket.on('error', () => socket.destroy());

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
        if (big > BigInt(MAX_WS_MSG)) return ws.close(1009);
        len = Number(big);
        at = 10;
      }
      if (!masked) return ws.close(1002);
      if (len > MAX_WS_MSG) return ws.close(1009);
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const payload = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      buf = buf.subarray(at + 4 + len);
      if (op === 0x08) return ws.close(1000);
      if (op === 0x09) { if (!closed) socket.write(wsFrame(0x0a, payload)); continue; }
      if (op === 0x0a) continue;
      if (op !== 0x00) { parts = []; partsLen = 0; partsOp = op; }
      parts.push(payload);
      partsLen += payload.length;
      if (partsLen > MAX_WS_MSG) return ws.close(1009);
      if (!fin) continue;
      const msg = parts.length === 1 ? parts[0] : Buffer.concat(parts, partsLen);
      parts = [];
      partsLen = 0;
      if (partsOp === 0x02) onMessage(msg);
    }
  };
  socket.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d; parse(); });
  parse();
  return ws;
}

const wispPacket = (type, id, payload) => {
  const b = Buffer.alloc(5 + payload.length);
  b[0] = type;
  b.writeUInt32LE(id, 1);
  b.set(payload, 5);
  return b;
};

function wispCloseCode(code) {
  if (code === 'EBLOCKED') return WISP_CLOSE.BLOCKED;
  if (code === 'ECONNREFUSED') return WISP_CLOSE.REFUSED;
  if (code === 'ETIMEDOUT') return WISP_CLOSE.TIMEOUT;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return WISP_CLOSE.UNREACHABLE;
  return WISP_CLOSE.NETWORK_ERROR;
}

export function acceptWisp(req, socket, head, { allowedPorts = null, maxStreams = 64 } = {}) {
  const streams = new Map();
  let ws = null;

  const closeStream = (id, reason) => {
    if (!streams.delete(id)) return;
    ws.send(wispPacket(0x04, id, [reason]));
  };

  const handleConnect = (id, m) => {
    const type = m[5];
    const port = m.readUInt16LE(6);
    const host = m.subarray(8).toString('utf8');
    if (type !== 0x01 || port === 0 || !host || host.length > 255 || streams.has(id) || id === 0 || streams.size >= maxStreams) {
      return ws.send(wispPacket(0x04, id, [WISP_CLOSE.INVALID]));
    }
    if (allowedPorts && !allowedPorts.has(port)) {
      return ws.send(wispPacket(0x04, id, [WISP_CLOSE.BLOCKED]));
    }
    if (net.isIP(host) && !isPublicAddress(host)) {
      return ws.send(wispPacket(0x04, id, [WISP_CLOSE.BLOCKED]));
    }
    const s = net.connect({ host, port, lookup: publicLookup, autoSelectFamily: true });
    const st = { s, open: false, queue: [], used: 0 };
    streams.set(id, st);
    s.setNoDelay(true);
    s.setTimeout(15_000, () => {
      if (!st.open) s.destroy(Object.assign(new Error('Connect timeout'), { code: 'ETIMEDOUT' }));
    });
    s.on('connect', () => {
      st.open = true;
      s.setTimeout(0);
      for (const d of st.queue.splice(0)) s.write(d);
    });
    s.on('data', d => {
      ws.send(wispPacket(0x02, id, d));
      if (socket.writableNeedDrain) {
        s.pause();
        socket.once('drain', () => s.resume());
      }
    });
    s.on('error', e => closeStream(id, wispCloseCode(e.code)));
    s.on('close', () => closeStream(id, WISP_CLOSE.VOLUNTARY));
  };

  ws = acceptBinaryWs(req, socket, head, m => {
    if (m.length < 5) return;
    const id = m.readUInt32LE(1);
    if (m[0] === 0x01) {
      if (m.length < 9) return ws.send(wispPacket(0x04, id, [WISP_CLOSE.INVALID]));
      return handleConnect(id, m);
    }
    const st = streams.get(id);
    if (!st) return;
    if (m[0] === 0x02) {
      const d = m.subarray(5);
      if (st.open) st.s.write(d);
      else st.queue.push(d);
      if (++st.used >= WISP_CREDIT / 2) {
        const give = () => {
          st.used = 0;
          if (streams.get(id) === st) ws.send(wispPacket(0x03, id, [WISP_CREDIT & 255, WISP_CREDIT >> 8, 0, 0]));
        };
        if (st.s.writableNeedDrain) st.s.once('drain', give);
        else give();
      }
    } else if (m[0] === 0x04) {
      streams.delete(id);
      st.s.destroy();
    }
  }, () => {
    for (const st of streams.values()) st.s.destroy();
    streams.clear();
  });

  if (!ws) return null;
  ws.send(wispPacket(0x03, 0, [WISP_CREDIT & 255, WISP_CREDIT >> 8, 0, 0]));
  return ws;
}
