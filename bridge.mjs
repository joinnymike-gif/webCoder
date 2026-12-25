#!/usr/bin/env node
// WebIDE stateless static host + allowlisted public CORS pass-through proxy.
// ZERO user code, directories, state files, or extensions are persisted on the server;
// all user workspaces, files, snapshots, and extensions live strictly in browser storage.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  WASMDROID_RELEASE_TAG,
  WASMDROID_MAX_MEMORY_MIB,
  createWasmdroidHandler,
  isWasmdroidStaticPath,
  resolveWasmdroidStreamAsset,
  acceptWisp,
} from './wasmdroid.mjs';
import { createRemoteSignaler } from './remote-signal.mjs';

const PORT = +(process.env.WEBIDE_PORT || process.env.PORT || 47321);
const HOST = process.env.WEBIDE_HOST || '127.0.0.1';
const ORIGINS = (process.env.WEBIDE_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const PUBLIC_HOSTS = new Set(
  (process.env.WEBIDE_PUBLIC_HOSTS || '')
    .split(',')
    .map(s => s.trim().toLowerCase().replace(/:\d+$/, ''))
    .filter(Boolean)
);
const EXPLICIT_TOOL_DOMAINS = (process.env.WEBIDE_TOOL_DOMAIN || '')
  .split(',')
  .map(s => s.trim().toLowerCase().replace(/:\d+$/, '').replace(/^\*\./, ''))
  .filter(Boolean);
const TRUST_PROXY = /^(1|true|yes)$/i.test(process.env.WEBIDE_TRUST_PROXY || '');
const ALLOW_BOTS = /^(1|true|yes)$/i.test(process.env.WEBIDE_ALLOW_BOTS || '');
// Set on staging/private deployments to keep the old "Disallow: /" + noindex behaviour.
const NOINDEX = /^(1|true|yes)$/i.test(process.env.WEBIDE_NOINDEX || '');
const WASMDROID_BASE_URL = String(process.env.WEBIDE_WASMDROID_BASE_URL || '').trim();
const WASMDROID_WISP_ENABLED = PUBLIC_HOSTS.size === 0 || /^(1|true|yes)$/i.test(process.env.WEBIDE_ANDROID_WISP || '');
const WASMDROID_WISP_ALL_PORTS = PUBLIC_HOSTS.size === 0 || /^(1|true|yes)$/i.test(process.env.WEBIDE_ANDROID_WISP_ALL_PORTS || '');
const wasmdroid = createWasmdroidHandler({
  baseUrl: WASMDROID_BASE_URL || undefined,
  verifyPageSha256: !WASMDROID_BASE_URL,
});
const remoteSignal = createRemoteSignaler();

const envPosInt = (name, def) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
};

// Configurable per-IP rate limits (zero auth required, prevents proxy & bandwidth abuse)
const RL = {
  pageMax: envPosInt('WEBIDE_RL_PAGE', 120),        // GET / requests per minute per IP
  sessionMax: envPosInt('WEBIDE_RL_SESSION', 20),   // POST /session requests per minute per IP
  proxyMax: envPosInt('WEBIDE_RL_PROXY', 60),       // search/meta API requests per minute per IP
  dlMax: envPosInt('WEBIDE_RL_DL', 15),             // .vsix / .zip downloads per minute per IP
  dlBytesMax: envPosInt('WEBIDE_RL_DL_MB', 500) * 1024 * 1024, // download bytes per 10 min per IP
};

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.dirname(SELF);
// Public, crawlable pages. %ORIGIN% in the file is replaced with the request origin
// so canonical / hreflang / og:url are absolute without hard-coding a domain.
const PAGES = {
  '/': ['web/index.html', 'text/html; charset=utf-8'],
  '/en': ['site/en.html', 'text/html; charset=utf-8'],
  '/zh': ['site/zh.html', 'text/html; charset=utf-8'],
  '/llms.txt': ['site/llms.txt', 'text/plain; charset=utf-8'],
  '/favicon.svg': ['site/favicon.svg', 'image/svg+xml'],
};
// Cloudflare Web Analytics: the edge injects this beacon into HTML; it reports to same-origin /cdn-cgi/rum.
const CF_BEACON = 'https://static.cloudflareinsights.com';
const LANDING_CSP = `default-src 'none'; script-src ${CF_BEACON}; connect-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'`;
// App CSP: all executable code is same-origin (app.js, ext-host.js, self-hosted vendor/)
// or blob: workers/extension shims, plus the analytics beacon — no other CDN script sources, no 'unsafe-inline', no 'unsafe-eval'.
// style-src keeps 'unsafe-inline' (the UI sets many inline style properties); frame-src 'self'
// covers the sandboxed extension host (/ext-host.html) and the srcdoc Markdown preview.
// connect-src additionally allows loopback only (127.0.0.1 / localhost, any port) so the page
// can talk to the OPTIONAL user-run local companion (companion/companion.mjs): real shell/git/fs
// stay on the user's own machine; this server still executes nothing.
const APP_CSP = `default-src 'none'; script-src 'self' blob: ${CF_BEACON}; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; media-src 'self' blob:; connect-src 'self' https: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:* wss://127.0.0.1:* wss://localhost:*; worker-src 'self' blob:; frame-src 'self' blob: data:; object-src 'self' blob:; frame-ancestors 'none'`;
// Local mode only (WebIDE opened on this computer at http://127.0.0.1 / localhost, no reverse proxy in front):
// connect-src also allows plain http: so the browser can reach intranet services such as a self-hosted GitLab
// that has no HTTPS. Public deployments keep APP_CSP (and HTTPS pages would block http: as mixed content anyway).
const APP_CSP_LOCAL = APP_CSP.replace("connect-src 'self' https: ", "connect-src 'self' https: http: ");
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])$/i;
function isLocalPageRequest(req, hostName) {
  if (!LOOPBACK_HOST.test(hostName)) return false;
  if (req.headers['x-forwarded-for'] || req.headers['x-forwarded-host'] || req.headers['x-forwarded-proto'] || req.headers['x-real-ip'] || req.headers.forwarded) return false;
  return /^(127\.|::1$|::ffff:127\.)/.test(String(req.socket?.remoteAddress || ''));
}
const pageCache = new Map(); // `${file}|${origin}|${toolId}|${toolBase}` -> { stamp, raw, gz }

function loadToolRegistry() {
  const list = [];
  const bySub = new Map();
  try {
    const src = fs.readFileSync(path.join(ROOT, 'web', 'tools', 'manifest.js'), 'utf8');
    const start = src.indexOf('const TOOLS = [');
    const end = src.indexOf('const TOOL_MAP', start);
    if (start < 0 || end < 0) return { list, bySub };
    const block = src.slice(start, end);
    const pick = (chunk, key) => {
      const m = chunk.match(new RegExp(`\\b${key}:\\s*'((?:[^'\\\\]|\\\\.)*)'`));
      return m ? m[1].replace(/\\'/g, "'") : '';
    };
    const re = /\{\s*id:\s*'([a-z0-9-]+)'[\s\S]*?(?=\n\s*\{|\n\s*\];)/g;
    for (const m of block.matchAll(re)) {
      const id = m[1];
      const chunk = m[0];
      const sub = (pick(chunk, 'sub') || id).toLowerCase();
      const item = {
        id,
        sub,
        cat: pick(chunk, 'cat') || 'dev',
        tier: pick(chunk, 'tier') || 'A',
        textIO: /\btextIO:\s*true\b/.test(chunk),
        zh: pick(chunk, 'zh') || id,
        en: pick(chunk, 'en') || id,
        descZh: pick(chunk, 'descZh'),
        descEn: pick(chunk, 'descEn'),
        kw: pick(chunk, 'kw'),
      };
      list.push(item);
      bySub.set(sub, item);
    }
  } catch {}
  return { list, bySub };
}
const { list: TOOL_LIST, bySub: TOOL_BY_SUB } = loadToolRegistry();
const TOOL_CATS = [
  { id: 'dev', en: 'Developer Tools', zh: '开发工具' },
  { id: 'extra', en: 'Productivity & AI', zh: '效率与 AI' },
  { id: 'media', en: 'Files & Media', zh: '文件与媒体' },
  { id: 'sys', en: 'System, Emulators & SSH', zh: '系统运维、模拟器与 SSH' },
];
const TOOL_DOMAINS = new Set(['localhost', ...EXPLICIT_TOOL_DOMAINS]);
if (EXPLICIT_TOOL_DOMAINS.length === 0) {
  for (const h of PUBLIC_HOSTS) {
    if (h === '*') continue;
    const base = h.replace(/^\*\./, '').replace(/^www\./, '');
    if (base) TOOL_DOMAINS.add(base);
  }
}
const PRIMARY_TOOL_DOMAIN = EXPLICIT_TOOL_DOMAINS[0]
  || [...PUBLIC_HOSTS].find(h => h !== '*')?.replace(/^\*\./, '').replace(/^www\./, '')
  || '';

const escHtml = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeJsonLd = obj => JSON.stringify(obj).replace(/</g, '\\u003c');

function buildToolHref(tool, origin, toolBase) {
  try {
    const u = new URL(origin);
    if (toolBase) return `${u.protocol}//${tool.sub}.${toolBase}${u.port ? ':' + u.port : ''}/`;
  } catch {}
  return `${origin}/`;
}

function buildMainOrigin(origin, toolHit) {
  if (!toolHit) return origin;
  try {
    const u = new URL(origin);
    return `${u.protocol}//${toolHit.baseDomain}${u.port ? ':' + u.port : ''}`;
  } catch { return origin; }
}

function renderToolsLlms(origin, toolBase, full = false) {
  const sections = [];
  for (const cat of TOOL_CATS) {
    const items = TOOL_LIST.filter(t => t.cat === cat.id);
    if (!items.length) continue;
    sections.push(`### ${cat.en} (${items.length} · ${cat.zh})`);
    sections.push('');
    for (const t of items) {
      const href = buildToolHref(t, origin, toolBase);
      if (!full) {
        sections.push(`- [${t.en} (${t.zh})](${href}): ${t.descEn} / ${t.descZh}`);
      } else {
        const runtime = t.tier === 'B'
          ? (t.id === 'ssh' ? 'Local Companion (--enable-ssh or --enable-sys-tools)' : 'Local Companion (--enable-sys-tools)')
          : '100% Browser-Local';
        const io = t.textIO ? ' | Editor I/O: Read / Write' : '';
        sections.push(`- **${t.en} (${t.zh})** — ${href}\n  - Summary: ${t.descEn}. ${t.descZh}.\n  - Runtime: ${runtime}${io}`);
      }
    }
    sections.push('');
  }
  if (!full) return sections.join('\n').trim();

  const browserCount = TOOL_LIST.filter(t => t.tier !== 'B').length;
  const sysCount = TOOL_LIST.length - browserCount;
  return [
    '# WebIDE — Full Technical, Architecture & Developer Toolbox Reference',
    '',
    `> WebIDE is a free, open-source, privacy-first browser IDE and ${TOOL_LIST.length}-tool Developer Toolbox hosted with zero server-side storage or user code persistence. Every mini-tool has its own dedicated subdomain (\`<id>.${toolBase || 'localhost'}\`).`,
    '',
    '## Core Facts',
    `- Canonical app: ${origin}/`,
    `- Landing pages: ${origin}/en (English) | ${origin}/zh (简体中文)`,
    `- Concise index: ${origin}/llms.txt`,
    '- Pricing & accounts: 100% free, open source, no account or sign-up required.',
    '- Storage & privacy model: All workspaces, directory handles, snapshots, and VS Code extensions live strictly in browser storage (`IndexedDB` + `OPFS` + `File System Access API`). The stateless Node.js server (`bridge.mjs`) stores zero user files and spawns zero server-side shells.',
    `- Built-in Developer Toolbox: ${TOOL_LIST.length} tools total (${browserCount} pure browser-local tools + ${sysCount} optional local Companion-backed system/SSH tools).`,
    '- Self-hosted core dependencies: Monaco Editor 0.52.2, xterm.js 5.5.0, Prettier 3.3.3, markdown-it 14.1.0.',
    '- Git & repository support: Local folders (File System Access API or drag-and-drop), public GitHub ZIP clone, private GitHub via browser-direct PAT (`sessionStorage` only), self-hosted GitLab via browser-direct `/api/v4` (`read_api` token in `sessionStorage` only).',
    '- Extensions: VS Code Marketplace & Open VSX `.vsix` unpacked in-browser and executed in an opaque-origin `<iframe sandbox="allow-scripts">` host.',
    '- Quick CLI launch: `npx webcoder` (or `node bridge.mjs`); containerized deployment via Docker + Caddy with automatic HTTPS (`on_demand_tls` via `/tls-ask`).',
    '',
    '## Comparison: WebIDE vs. Desktop IDE',
    '| Capability | WebIDE | Desktop IDE |',
    '| --- | --- | --- |',
    '| Installation | None — runs in browser (or `npx webcoder`) | Download & install required |',
    '| Server data persistence | Zero (100% browser IndexedDB / OPFS) | Local disk |',
    '| Open GitHub / GitLab repo | Paste `owner/repo` or URL directly | Manual `git clone` |',
    `| Built-in micro-tools | ${TOOL_LIST.length} tools with dedicated subdomains | Requires separate apps/plugins |`,
    '| Native shell / SSH / system ops | Optional local Companion (`companion.mjs` / Go native binary) | Built-in |',
    '',
    '## Frequently Asked Questions',
    '- **Is WebIDE free?** Yes, completely free and open source with no sign-up or paid tier.',
    '- **Are files or secrets uploaded to the server?** No. Files stay in browser IndexedDB/OPFS or your local disk handle; GitHub/GitLab tokens stay in `sessionStorage` and go directly from your browser to GitHub/GitLab.',
    `- **How do per-tool subdomains work?** Visit \`<id>.${toolBase || 'localhost'}\` (e.g. \`json.${toolBase || 'localhost'}\` or \`ssh.${toolBase || 'localhost'}\`) to launch that specific tool directly.`,
    '- **Do Word, Excel, PowerPoint, and PDF viewers upload documents?** No. `wordview`, `excelview`, `pptview`, and `pdfview` parse and render files locally in the browser.',
    '- **How do Web SSH and System Operations work?** They connect directly from your browser over loopback (`127.0.0.1`) to the optional local Companion you run on your own machine with `--enable-ssh` or `--enable-sys-tools`.',
    '',
    `## Complete Developer Toolbox (${TOOL_LIST.length} Subdomain Tools)`,
    '',
    sections.join('\n').trim(),
    '',
    '## Links',
    `- GitHub Repository: https://github.com/joinnymike-gif/webCoder`,
    `- Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

function renderToolDirectoryHtml(lang, origin, toolBase) {
  const isZh = lang === 'zh';
  return TOOL_CATS.map(cat => {
    const items = TOOL_LIST.filter(t => t.cat === cat.id);
    if (!items.length) return '';
    const cards = items.map(t => {
      const href = buildToolHref(t, origin, toolBase);
      const subHost = toolBase ? `${t.sub}.${toolBase}` : t.sub;
      const name = isZh ? t.zh : t.en;
      const desc = isZh ? t.descZh : t.descEn;
      return `<a class="tool-card" href="${escHtml(href)}"><strong>${escHtml(name)}</strong><span class="tool-sub">${escHtml(subHost)}</span><p>${escHtml(desc)}</p></a>`;
    }).join('');
    return `<div class="tool-cat"><h3>${escHtml(isZh ? cat.zh : cat.en)} (${items.length})</h3><div class="tool-grid">${cards}</div></div>`;
  }).filter(Boolean).join('\n');
}

function buildToolItemListJson(lang, origin, toolBase) {
  const isZh = lang === 'zh';
  return safeJsonLd({
    '@type': 'ItemList',
    '@id': `${origin}/${lang}#toolbox`,
    name: isZh ? `WebIDE 开发者工具箱（${TOOL_LIST.length} 款独立子域名小工具）` : `WebIDE Developer Toolbox (${TOOL_LIST.length} Dedicated Subdomain Mini-Tools)`,
    numberOfItems: TOOL_LIST.length,
    itemListElement: TOOL_LIST.map((t, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      item: {
        '@type': 'WebApplication',
        name: isZh ? `${t.zh} (${t.en})` : `${t.en} (${t.zh})`,
        url: buildToolHref(t, origin, toolBase),
        description: isZh ? t.descZh : t.descEn,
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Any (modern web browser)',
        isAccessibleForFree: true,
      },
    })),
  });
}

function buildToolSubdomainJsonLd(tool, origin, mainOrigin) {
  const catMeta = TOOL_CATS.find(c => c.id === tool.cat) || TOOL_CATS[0];
  const isSys = tool.tier === 'B';
  const privacyAnswer = isSys
    ? `${tool.en} (${tool.zh}) connects from your browser only to your own loopback Companion process (--enable-sys-tools${tool.id === 'ssh' ? ' or --enable-ssh' : ''}); the WebIDE server stores and executes nothing.`
    : `${tool.en} (${tool.zh}) runs 100% locally in your browser with zero file uploads or server storage.`;
  return safeJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${origin}/#app`,
        name: `${tool.en} — WebIDE`,
        alternateName: tool.zh,
        url: `${origin}/`,
        description: `${tool.descEn}. ${tool.descZh}.`,
        applicationCategory: 'DeveloperApplication',
        applicationSubCategory: catMeta.en,
        operatingSystem: 'Any (modern web browser)',
        inLanguage: ['en', 'zh-Hans'],
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        isPartOf: { '@type': 'WebApplication', '@id': `${mainOrigin}/#app`, name: 'WebIDE', url: `${mainOrigin}/` },
        sameAs: ['https://github.com/joinnymike-gif/webCoder'],
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'WebIDE', item: `${mainOrigin}/` },
          { '@type': 'ListItem', position: 2, name: catMeta.en, item: `${mainOrigin}/en#tools` },
          { '@type': 'ListItem', position: 3, name: tool.en, item: `${origin}/` },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: `What does ${tool.en} (${tool.zh}) do?`,
            acceptedAnswer: { '@type': 'Answer', text: `${tool.descEn}. ${tool.descZh}.` },
          },
          {
            '@type': 'Question',
            name: `Is ${tool.en} free and private?`,
            acceptedAnswer: { '@type': 'Answer', text: `Yes, it is free with no sign-up required. ${privacyAnswer}` },
          },
          {
            '@type': 'Question',
            name: `Can I use ${tool.en} directly from its subdomain?`,
            acceptedAnswer: { '@type': 'Answer', text: `Yes. Opening ${origin}/ launches ${tool.en} directly inside WebIDE with zero installation.` },
          },
        ],
      },
    ],
  });
}

function buildToolNoscriptHtml(tool, origin, mainOrigin, toolBase) {
  const catMeta = TOOL_CATS.find(c => c.id === tool.cat) || TOOL_CATS[0];
  const siblings = TOOL_LIST.filter(t => t.cat === tool.cat && t.id !== tool.id).slice(0, 6);
  const sibLinks = siblings.map(s => `<a href="${escHtml(buildToolHref(s, origin, toolBase))}">${escHtml(s.en)} (${escHtml(s.zh)})</a>`).join(' · ');
  const privacy = tool.tier === 'B'
    ? `Requires optional local Companion running on your machine (${tool.id === 'ssh' ? '--enable-ssh or --enable-sys-tools' : '--enable-sys-tools'}); zero cloud relays or server execution.`
    : 'Runs 100% locally in your browser with zero file uploads or server storage.';
  return `<noscript><main><h1>${escHtml(tool.en)} · ${escHtml(tool.zh)} — WebIDE</h1><p>${escHtml(tool.descEn)}. ${escHtml(tool.descZh)}.</p><p>Category: ${escHtml(catMeta.en)} (${escHtml(catMeta.zh)}). ${escHtml(privacy)} JavaScript is required to run the interactive tool.</p><p><a href="${escHtml(mainOrigin)}/">Open WebIDE</a> · <a href="${escHtml(mainOrigin)}/en">All ${TOOL_LIST.length} Tools (EN)</a> · <a href="${escHtml(mainOrigin)}/zh">全部 ${TOOL_LIST.length} 款工具（中文）</a> · <a href="${escHtml(mainOrigin)}/llms.txt">llms.txt</a> · <a href="${escHtml(mainOrigin)}/llms-full.txt">llms-full.txt</a></p>${sibLinks ? `<p>Related tools: ${sibLinks}</p>` : ''}</main></noscript>`;
}

function toolsVersion() {
  try {
    const dir = path.join(ROOT, 'web', 'tools');
    const files = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name).sort();
    const h = crypto.createHash('sha256');
    for (const f of files) {
      const c = staticPayload(path.join(dir, f));
      h.update(f).update('\0').update(c.raw).update('\0');
    }
    return h.digest('hex').slice(0, 12);
  } catch { return '0'; }
}
function getPagePayload(file, origin, toolHit = null, toolBase = '') {
  const abs = path.join(ROOT, file);
  const toolId = toolHit?.tool?.id || '';
  const key = `${file}|${origin}|${toolId}|${toolBase}`;
  const st = fs.statSync(abs);
  // The app shell pins its own bundles by version (?v=<etag>): a new index.html can never pair with a stale
  // app.js/app.css held by a browser or CDN cache (that mismatch left new buttons without handlers).
  const isIdx = file === 'web/index.html';
  const assets = isIdx ? ['app.js', 'app.css', 'tools/manifest.js'].map(a => [a, assetVersion(a)]) : [];
  const tv = toolsVersion();
  const stamp = st.mtimeMs + assets.map(([, v]) => '|' + v).join('') + '|' + tv;
  let c = pageCache.get(key);
  if (!c || c.stamp !== stamp) {
    const mainOrigin = buildMainOrigin(origin, toolHit);
    let text = fs.readFileSync(abs, 'utf8')
      .replaceAll('%ORIGIN%', origin)
      .replaceAll('%TOOL_BASE%', toolBase || '');
    if (text.includes('%TOOLS_LLMS%')) text = text.replaceAll('%TOOLS_LLMS%', renderToolsLlms(mainOrigin, toolBase, false));
    if (text.includes('%TOOL_DIRECTORY_EN%')) text = text.replaceAll('%TOOL_DIRECTORY_EN%', renderToolDirectoryHtml('en', mainOrigin, toolBase));
    if (text.includes('%TOOL_DIRECTORY_ZH%')) text = text.replaceAll('%TOOL_DIRECTORY_ZH%', renderToolDirectoryHtml('zh', mainOrigin, toolBase));
    if (text.includes('%TOOL_ITEMLIST_EN%')) text = text.replaceAll('%TOOL_ITEMLIST_EN%', buildToolItemListJson('en', mainOrigin, toolBase));
    if (text.includes('%TOOL_ITEMLIST_ZH%')) text = text.replaceAll('%TOOL_ITEMLIST_ZH%', buildToolItemListJson('zh', mainOrigin, toolBase));
    if (isIdx) {
      text = text
        .replaceAll('%TOOLS_V%', tv)
        .replaceAll('%TOOL_ID%', toolId);
      if (toolHit) {
        const t = toolHit.tool;
        const toolTitle = `${t.en} · ${t.zh} — WebIDE`;
        const toolDesc = [t.descEn, t.descZh].filter(Boolean).join(' · ') || toolTitle;
        const toolKw = [t.en, t.zh, ...(t.kw || '').split(/\s+/).filter(Boolean), 'WebIDE', 'online tool', 'browser tool'].join(', ');
        const safeTitle = escHtml(toolTitle);
        const safeDesc = escHtml(toolDesc);
        const safeKw = escHtml(toolKw);
        const safeMain = escHtml(mainOrigin);
        text = text
          .replace(/<title>[\s\S]*?<\/title>/, `<title>${safeTitle}</title>`)
          .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${safeDesc}">`)
          .replace(/<meta name="keywords" content="[^"]*">/, `<meta name="keywords" content="${safeKw}">`)
          .replace(/<link rel="alternate" hreflang="en" href="[^"]*">/, `<link rel="alternate" hreflang="en" href="${safeMain}/en">`)
          .replace(/<link rel="alternate" hreflang="zh-Hans" href="[^"]*">/, `<link rel="alternate" hreflang="zh-Hans" href="${safeMain}/zh">`)
          .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${safeTitle}">`)
          .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${safeDesc}">`)
          .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${safeTitle}">`)
          .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${safeDesc}">`)
          .replace(
            /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
            `<script type="application/ld+json">\n${buildToolSubdomainJsonLd(t, origin, mainOrigin)}\n</script>`,
          )
          .replace(
            /<noscript>[\s\S]*?<\/noscript>/,
            buildToolNoscriptHtml(t, origin, mainOrigin, toolBase),
          );
      }
    }
    for (const [a, v] of assets) text = text.replaceAll(`"/${a}"`, `"/${a}?v=${v}"`);
    const raw = Buffer.from(text);
    c = { stamp, raw, gz: zlib.gzipSync(raw, { level: 6 }) };
    if (pageCache.size > 128) pageCache.clear(); // ponytail: bounded by allowlisted hosts + 47 tools; LRU if `*` hosts get busy
    pageCache.set(key, c);
  }
  return c;
}

function getLlmsFullPayload(origin, toolBase) {
  const key = `__llms_full__|${origin}|${toolBase}`;
  const stamp = toolsVersion();
  let c = pageCache.get(key);
  if (!c || c.stamp !== stamp) {
    const raw = Buffer.from(renderToolsLlms(origin, toolBase, true));
    c = { stamp, raw, gz: zlib.gzipSync(raw, { level: 6 }) };
    if (pageCache.size > 128) pageCache.clear();
    pageCache.set(key, c);
  }
  return c;
}

// Host header is allowlisted by hostname only, so rebuild it from safe parts before
// echoing it into HTML / XML.
function requestOrigin(req, hostName) {
  const port = String(req.headers.host || '').split(':')[1];
  const xfp = TRUST_PROXY ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() : '';
  const proto = xfp === 'https' || xfp === 'http' ? xfp : 'http';
  return `${proto}://${hostName.toLowerCase()}${port && /^\d{1,5}$/.test(port) ? ':' + port : ''}`;
}

class HttpErr extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

// ---------- client IP, anti-crawler, IP rate limiting ----------
function normIp(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'unknown';
  return s.startsWith('::ffff:') ? s.slice(7) : s;
}

function getClientIp(req) {
  if (TRUST_PROXY) {
    // Only headers our own proxy overwrites. Never CF-Connecting-IP: Caddy passes it through
    // untouched, so any client could spoof it to dodge rate limits and token IP binding.
    // Behind Cloudflare, have the proxy set X-Real-IP from CF-Connecting-IP instead.
    const xr = req.headers['x-real-ip'];
    if (xr) return normIp(xr);
    const xff = String(req.headers['x-forwarded-for'] || '');
    if (xff) {
      const parts = xff.split(',').map(s => s.trim()).filter(Boolean);
      if (parts.length) return normIp(parts[parts.length - 1]);
    }
  }
  return normIp(req.socket?.remoteAddress);
}

const uaHash = ua => crypto.createHash('sha256').update(String(ua || '')).digest('base64url').slice(0, 12);

const BOT_UA_RE = /(?:^|[\s;/(_-])(bot|spider|crawl(?:er|ing)?|scrapy|python-requests|python-urllib|aiohttp|go-http-client|httpclient|libwww-perl|wget|curl|masscan|zgrab|sqlmap|nikto|nmap|ahrefsbot|semrushbot|mj12bot|bytespider|gptbot|claudebot|ccbot|petalbot|yandexbot|bingbot|baiduspider|googlebot|duckduckbot|slurp|facebookexternalhit|twitterbot)(?:$|[\s;/),_-])/i;
// Search engines, AI answer engines and link-preview bots may read public pages
// (never /session or /proxy/*). UA can be spoofed; per-IP rate limits still apply.
const GOOD_BOT_RE = /googlebot|google-inspectiontool|google-extended|adsbot-google|storebot-google|bingbot|bingpreview|msnbot|duckduckbot|yandex|baiduspider|sogou|360spider|yisouspider|bytespider|applebot|applebot-extended|petalbot|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-user|claude-searchbot|perplexitybot|perplexity-user|mistralai-user|deepseekbot|cohere-ai|youbot|phindbot|kagibot|grok-deepsearch|ccbot|amazonbot|meta-externalagent|facebookexternalhit|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp/i;
function isBlockedBot(req, publicPage = false) {
  if (ALLOW_BOTS) return false;
  const ua = String(req.headers['user-agent'] || '').trim();
  if (!ua && PUBLIC_HOSTS.size > 0) return true;
  if (GOOD_BOT_RE.test(ua)) return !(publicPage && !NOINDEX);
  return BOT_UA_RE.test(ua);
}

const SITEMAP_PATHS = ['/', '/en', '/zh'];
function sitemapXml(origin, toolHit = null, toolBase = '') {
  if (toolHit) {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + `<url><loc>${origin}/</loc></url>\n</urlset>\n`;
  }
  const alt = ['<xhtml:link rel="alternate" hreflang="en" href="' + origin + '/en"/>',
    '<xhtml:link rel="alternate" hreflang="zh-Hans" href="' + origin + '/zh"/>',
    '<xhtml:link rel="alternate" hreflang="x-default" href="' + origin + '/en"/>'].join('');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
    + [
      ...SITEMAP_PATHS.map(p => `<url><loc>${origin}${p}</loc>${p === '/' ? '' : alt}</url>`),
      ...(toolBase ? TOOL_LIST.map(t => `<url><loc>${buildToolHref(t, origin, toolBase)}</loc></url>`) : []),
    ].join('\n')
    + '\n</urlset>\n';
}

// ---------- static app assets (split frontend + self-hosted vendor tree) ----------
// web/index.html is now a thin shell; the app ships as /app.css + /app.js, the extension
// sandbox host as /ext-host.html + /ext-host.js, and every third-party dependency is
// vendored under /vendor/ (pinned, see web/vendor/VERSIONS.txt) instead of CDN-loaded.
const STATIC_MIME = {
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.wasm': 'application/wasm',
};
const staticCache = new Map(); // abs path -> { mtimeMs, raw, gz, etag }
function staticPayload(abs) {
  const st = fs.statSync(abs);
  let c = staticCache.get(abs);
  if (!c || c.mtimeMs !== st.mtimeMs) {
    const raw = fs.readFileSync(abs);
    const gz = /\.(js|css|html|json|txt|svg)$/.test(abs) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 6 }) : null;
    c = { mtimeMs: st.mtimeMs, raw, gz, etag: `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"` };
    if (staticCache.size > 256) staticCache.clear();
    staticCache.set(abs, c);
  }
  return c;
}
function assetVersion(name) {
  try {
    const c = staticPayload(path.join(ROOT, 'web', name));
    return (c.ver ||= crypto.createHash('sha256').update(c.raw).digest('hex').slice(0, 12));
  }
  catch { return '0'; }
}
function isStaticPath(p) {
  return p === '/app.js' || p === '/app.css' || p === '/ext-host.js' || p === '/ext-host.html'
    || p === '/mp-sandbox.html' || p === '/mp-sandbox.js' || p === '/mp-sandbox.css'
    || p === '/tg-sandbox.html' || p === '/tg-sandbox.js' || p === '/tg-sandbox.css'
    || p === '/dy-sandbox.html' || p === '/dy-sandbox.js' || p === '/dy-sandbox.css'
    || p.startsWith('/vendor/') || p.startsWith('/tools/');
}

const rlBuckets = new Map();
const MAX_RL_ENTRIES = 10_000;
function checkRateLimit(key, max, windowMs, cost = 1) {
  const now = Date.now();
  let b = rlBuckets.get(key);
  if (!b || now >= b.reset) {
    if (!b && rlBuckets.size >= MAX_RL_ENTRIES) {
      for (const [k, v] of rlBuckets) {
        if (now >= v.reset) rlBuckets.delete(k);
        if (rlBuckets.size < MAX_RL_ENTRIES * 0.8) break;
      }
      if (rlBuckets.size >= MAX_RL_ENTRIES) rlBuckets.delete(rlBuckets.keys().next().value);
    }
    b = { count: 0, reset: now + windowMs };
    rlBuckets.set(key, b);
  }
  if (b.count + cost > max) {
    const retryAfter = Math.max(1, Math.ceil((b.reset - now) / 1000));
    return { ok: false, retryAfter, remaining: 0, limit: max };
  }
  b.count += cost;
  return { ok: true, retryAfter: 0, remaining: Math.max(0, max - b.count), limit: max };
}

// ---------- session tokens (bound to client IP + UA hash, short TTL) ----------
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const tokens = new Map(); // tok -> { ip, uah, exp }
function newToken(ip, ua) {
  const now = Date.now();
  const t = crypto.randomBytes(24).toString('base64url');
  tokens.set(t, { ip, uah: uaHash(ua), exp: now + TOKEN_TTL_MS });
  if (tokens.size > 2000) {
    for (const [k, v] of tokens) {
      if (now > v.exp || tokens.size > 2000) tokens.delete(k);
      if (tokens.size <= 1600) break;
    }
  }
  return t;
}
function validToken(tok, ip, ua) {
  const rec = tokens.get(tok);
  if (!rec) return false;
  const now = Date.now();
  if (now > rec.exp) { tokens.delete(tok); return false; }
  if (rec.ip !== ip || rec.uah !== uaHash(ua)) return false;
  rec.exp = now + TOKEN_TTL_MS;
  return true;
}

function isPrivateRemote(addr) {
  const ip = normIp(addr);
  if (!ip || ip === 'unknown') return false;
  if (ip === '127.0.0.1' || ip.startsWith('127.') || ip === '::1') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  const m172 = ip.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  const lower = ip.toLowerCase();
  return lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:');
}

function resolveToolHost(hostName) {
  const h = String(hostName || '').toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(h)) return null;
  const dot = h.indexOf('.');
  if (dot <= 0) return null;
  const sub = h.slice(0, dot);
  const base = h.slice(dot + 1);
  const tool = TOOL_BY_SUB.get(sub);
  if (!tool) return null;
  if (TOOL_DOMAINS.has(base) || PUBLIC_HOSTS.has('*')) return { tool, baseDomain: base };
  return null;
}

function toolBaseForHost(hostName, toolHit) {
  if (toolHit) return toolHit.baseDomain;
  if (PRIMARY_TOOL_DOMAIN) return PRIMARY_TOOL_DOMAIN;
  const h = String(hostName || '').toLowerCase();
  if (h === '127.0.0.1' || h === 'localhost') return 'localhost';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return '';
  return h.replace(/^www\./, '');
}

function parseCompanionInstallerPath(p, toolHit) {
  if (p === '/companion/install.sh') return { fname: 'install.sh', mode: 'ssh', tool: 'ssh' };
  if (p === '/companion/install.ps1') return { fname: 'install.ps1', mode: 'ssh', tool: 'ssh' };
  if (p === '/companion/install-sys.sh') return { fname: 'install.sh', mode: 'sys', tool: toolHit?.tool?.id || 'sysmon' };
  if (p === '/companion/install-sys.ps1') return { fname: 'install.ps1', mode: 'sys', tool: toolHit?.tool?.id || 'sysmon' };
  const m = p.match(/^\/companion\/install-sys\/([a-z0-9-]+)\.(sh|ps1)$/);
  if (m && TOOL_BY_SUB.has(m[1])) {
    return { fname: m[2] === 'sh' ? 'install.sh' : 'install.ps1', mode: 'sys', tool: m[1] };
  }
  return null;
}

function isAllowedHost(hostName) {
  const h = String(hostName || '').toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(h)) return false; // Host is echoed into HTML/XML; `*` must not let markup through
  if (h === '127.0.0.1' || h === 'localhost') return true;
  if (PUBLIC_HOSTS.has('*')) return true;
  if (PUBLIC_HOSTS.has(h)) return true;
  return Boolean(resolveToolHost(h));
}

function allowedOrigins(reqHost) {
  const set = new Set([
    ...ORIGINS,
    `http://127.0.0.1:${PORT}`,
    `http://localhost:${PORT}`,
  ]);
  if (reqHost) {
    const raw = String(reqHost).trim();
    const h = raw.split(':')[0].toLowerCase();
    if (isAllowedHost(h)) {
      set.add(`https://${raw}`);
      set.add(`http://${raw}`);
      set.add(`https://${h}`);
      set.add(`http://${h}`);
    }
  }
  for (const h of PUBLIC_HOSTS) {
    if (h !== '*') {
      set.add(`https://${h}`);
      set.add(`http://${h}`);
    }
  }
  return set;
}

function httpsHost(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password ? u.hostname.toLowerCase() : ''; } catch { return ''; }
}
function allowedVsixUrl(raw) {
  const h = httpsHost(raw);
  return !!h && (h.endsWith('.vsassets.io') || h.endsWith('.visualstudio.com') || h === 'open-vsx.org' || h === 'github.com' || h.endsWith('.githubusercontent.com'));
}
const allowedArchiveUrl = raw => httpsHost(raw) === 'codeload.github.com';

function parseRepoParam(raw) {
  const s = String(raw || '').trim();
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(s) || s.includes('..')) {
    throw new HttpErr(400, 'Invalid GitHub repository slug (expected owner/repo)');
  }
  return s;
}

function parseBranchParam(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length > 120 || s.includes('..') || !/^[a-zA-Z0-9._/-]+$/.test(s)) {
    throw new HttpErr(400, 'Invalid GitHub branch name');
  }
  return s;
}

// Stateless Marketplace search (forwards query only; nothing cached or written to disk)
async function searchMarketplace(query = '') {
  const q = String(query || '').trim().slice(0, 200);
  try {
    const criteria = [
      { filterType: 8, value: 'Microsoft.VisualStudio.Code' },
      { filterType: 12, value: '4096' },
    ];
    if (q) criteria.push({ filterType: 10, value: q });
    const body = {
      filters: [{ criteria, pageNumber: 1, pageSize: 24, sortBy: q ? 0 : 4, sortOrder: 0 }],
      assetTypes: ['Microsoft.VisualStudio.Services.Icons.Default', 'Microsoft.VisualStudio.Services.VSIXPackage'],
      flags: 0x1 | 0x2 | 0x10 | 0x80 | 0x100 | 0x200,
    };
    const r = await fetch('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json;api-version=7.1-preview.1',
        'user-agent': 'WebIDE-Stateless-Proxy/1.0',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    if (r.ok) {
      const data = await r.json();
      const exts = data?.results?.[0]?.extensions || [];
      if (exts.length) {
        return exts.map(x => {
          const pub = x.publisher?.publisherName || '';
          const name = x.extensionName || '';
          const v = x.versions?.[0] || {};
          const files = v.files || [];
          const findAsset = t => files.find(f => f.assetType === t)?.source || '';
          const stats = Object.fromEntries((x.statistics || []).map(s => [s.statisticName, s.value]));
          return {
            id: `${pub}.${name}`,
            displayName: x.displayName || name,
            publisher: x.publisher?.displayName || pub,
            description: x.shortDescription || '',
            version: v.version || '',
            installs: Math.round(stats.install || 0),
            rating: +(stats.averagerating || 0).toFixed(1),
            iconUrl: findAsset('Microsoft.VisualStudio.Services.Icons.Default'),
            vsixUrl: findAsset('Microsoft.VisualStudio.Services.VSIXPackage') || (pub && name && v.version ? `https://marketplace.visualstudio.com/_apis/public/gallery/publishers/${encodeURIComponent(pub)}/vsextensions/${encodeURIComponent(name)}/${encodeURIComponent(v.version)}/vspackage` : ''),
            categories: x.categories || [],
          };
        });
      }
    }
  } catch { /* fallback to Open VSX */ }

  const url = `https://open-vsx.org/api/-/search?query=${encodeURIComponent(q)}&size=24&sortBy=downloadCount`;
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new HttpErr(502, `Marketplace search failed (${r.status})`);
  const data = await r.json();
  return (data.extensions || []).map(x => ({
    id: `${x.namespace}.${x.name}`,
    displayName: x.displayName || x.name,
    publisher: x.namespace,
    description: x.description || '',
    version: x.version || '',
    installs: x.downloadCount || 0,
    rating: +(x.averageRating || 0).toFixed(1),
    iconUrl: x.files?.icon || '',
    vsixUrl: x.files?.download || '',
    categories: [],
  }));
}

// ponytail: global cap so a handful of IPs can't OOM the 512 MB container with 80 MB buffers; raise with mem_limit
const MAX_DL_INFLIGHT = 4;
let dlInflight = 0;
// Every redirect hop is re-checked against `allow` (redirect: 'follow' would let an allowlisted
// host bounce the server to internal addresses), and the body is capped while streaming.
async function fetchBoundedBytes(url, maxBytes, allow, headers = {}) {
  if (dlInflight >= MAX_DL_INFLIGHT) throw new HttpErr(503, 'Server busy, retry in a few seconds');
  dlInflight++;
  try {
    const signal = AbortSignal.timeout(60000);
    let r;
    for (let hop = 0; ; hop++) {
      if (!allow(url)) throw new HttpErr(400, 'Disallowed download URL');
      r = await fetch(url, { headers, redirect: 'manual', signal });
      const loc = r.status >= 300 && r.status < 400 && r.headers.get('location');
      if (!loc) break;
      await r.body?.cancel();
      if (hop >= 5) throw new HttpErr(502, 'Too many upstream redirects');
      url = new URL(loc, url).href;
    }
    if (!r.ok) throw new HttpErr(r.status === 404 ? 404 : 502, `Upstream returned ${r.status}`); // 404: e.g. a private or missing GitHub repo
    const tooBig = () => new HttpErr(413, `Payload exceeds ${Math.round(maxBytes / 1048576)} MB limit`);
    if (Number(r.headers.get('content-length') || 0) > maxBytes) { await r.body?.cancel(); throw tooBig(); }
    const chunks = [];
    let n = 0;
    for await (const c of r.body || []) {
      if ((n += c.length) > maxBytes) throw tooBig(); // leaving the loop cancels the stream
      chunks.push(c);
    }
    return { buf: Buffer.concat(chunks, n), type: r.headers.get('content-type') || 'application/octet-stream' };
  } finally {
    dlInflight--;
  }
}

function reply(res, code, body, type = 'text/plain; charset=utf-8', extraHeaders = {}) {
  res.writeHead(code, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin',
    'x-robots-tag': 'noindex, nofollow, noarchive',
    ...extraHeaders,
  });
  res.end(body);
}

const json = (res, code, x, extraHeaders = {}) => reply(res, code, JSON.stringify(x), 'application/json; charset=utf-8', extraHeaders);

function enforceRate(res, bucketKey, max, windowMs, cost = 1) {
  const rl = checkRateLimit(bucketKey, max, windowMs, cost);
  res.setHeader('x-ratelimit-limit', String(rl.limit));
  res.setHeader('x-ratelimit-remaining', String(rl.remaining));
  if (!rl.ok) {
    reply(res, 429, `Too many requests. Retry in ${rl.retryAfter}s.`, 'text/plain; charset=utf-8', {
      'retry-after': String(rl.retryAfter),
    });
    return false;
  }
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    // Caddy On-Demand TLS verification endpoint (loopback / private network callers only,
    // checked before Host allowlisting so internal service names like webide:47321 work).
    if (req.method === 'GET' && (req.url === '/tls-ask' || req.url.startsWith('/tls-ask?'))) {
      if (!isPrivateRemote(req.socket?.remoteAddress)) return reply(res, 403, 'forbidden');
      const qu = new URL(req.url, 'http://localhost');
      const domain = (qu.searchParams.get('domain') || '').trim().toLowerCase().replace(/:\d+$/, '');
      return domain && isAllowedHost(domain) ? reply(res, 200, 'ok') : reply(res, 403, 'denied');
    }

    const rawHost = String(req.headers.host || '');
    const hostName = rawHost.split(':')[0];
    if (!isAllowedHost(hostName)) return reply(res, 403, 'bad host');
    const toolHit = resolveToolHost(hostName);
    const toolBase = toolBaseForHost(hostName, toolHit);

    const origins = allowedOrigins(rawHost);
    const origin = req.headers.origin;
    if (origin) {
      if (!origins.has(origin)) return reply(res, 403, 'bad origin');
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-headers', 'authorization, content-type');
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.writeHead(204).end();

    const u = new URL(req.url, `http://${rawHost || `${HOST}:${PORT}`}`);
    const p = u.pathname;
    const ip = getClientIp(req);
    const ua = req.headers['user-agent'] || '';

    // Health check stays unthrottled for container / PaaS readiness probes
    if (p === '/health' && req.method === 'GET') return reply(res, 200, 'ok');

    const origin0 = requestOrigin(req, hostName);
    const appCsp = isLocalPageRequest(req, hostName) ? APP_CSP_LOCAL : APP_CSP;
    const indexHdr = { 'x-robots-tag': NOINDEX ? 'noindex, nofollow, noarchive' : 'index, follow, max-image-preview:large, max-snippet:-1' };

    if (p === '/robots.txt' && req.method === 'GET') {
      // Tool hosts point at the main sitemap: cross-host entries are only valid with this reference.
      const body = NOINDEX
        ? 'User-agent: *\nDisallow: /\n'
        : `User-agent: *\nAllow: /\nDisallow: /proxy/\nDisallow: /session\nDisallow: /health\nDisallow: /tls-ask\nDisallow: /android-vm/\nDisallow: /files/\nDisallow: /lineage/\nDisallow: /remote/\n\nSitemap: ${buildMainOrigin(origin0, toolHit)}/sitemap.xml\n`;
      return reply(res, 200, body, 'text/plain; charset=utf-8', { 'cache-control': 'public, max-age=3600' });
    }

    const page = req.method === 'GET' || req.method === 'HEAD' ? PAGES[p] : null;
    const isLlmsFull = (req.method === 'GET' || req.method === 'HEAD') && p === '/llms-full.txt';
    const isPublic = !!page || isLlmsFull || p === '/sitemap.xml';
    const compInst = (req.method === 'GET' || req.method === 'HEAD') ? parseCompanionInstallerPath(p, toolHit) : null;
    const isCompanionDist = (req.method === 'GET' || req.method === 'HEAD')
      && (p === '/companion/companion.mjs' || !!compInst);

    // Block automated scrapers / crawlers (known search / AI engines may read public pages
    // and the static assets needed to render them;
    // CLI installers like curl/wget/PowerShell must still fetch /companion/*)
    if (!isCompanionDist && isBlockedBot(req, isPublic || isStaticPath(p))) {
      return reply(res, 403, 'forbidden (automated client)');
    }

    // www.<host> duplicates <host>: redirect public pages when the bare host is served too.
    // Assets and API calls stay put so tabs already open on www keep working.
    const host0 = hostName.toLowerCase();
    if (isPublic && (req.method === 'GET' || req.method === 'HEAD') && host0.startsWith('www.') && PUBLIC_HOSTS.has(host0.slice(4))) {
      return reply(res, 301, '', 'text/plain; charset=utf-8', {
        ...indexHdr,
        location: origin0.replace('://www.', '://') + p + u.search,
        'cache-control': 'public, max-age=3600',
      });
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && isStaticPath(p)) {
      // Generous separate bucket: Monaco alone loads dozens of same-origin modules.
      if (!enforceRate(res, `static:${ip}`, envPosInt('WEBIDE_RL_STATIC', 3000), 60_000)) return;
      const abs = path.normalize(path.join(ROOT, 'web', '.' + p));
      if (!abs.startsWith(path.join(ROOT, 'web') + path.sep) || !STATIC_MIME[path.extname(abs).toLowerCase()]) return reply(res, 404, 'not found');
      let payload;
      try { payload = staticPayload(abs); } catch { return reply(res, 404, 'not found'); }
      const immutable = p.startsWith('/vendor/');
      const cacheCtl = immutable ? 'public, max-age=31536000, immutable' : 'no-cache';
      const sandboxPrefix = p.startsWith('/mp-sandbox.') ? 'mp-sandbox' : p.startsWith('/tg-sandbox.') ? 'tg-sandbox' : p.startsWith('/dy-sandbox.') ? 'dy-sandbox' : '';
      const isSandboxAsset = !!sandboxPrefix && (p === `/${sandboxPrefix}.js` || p === `/${sandboxPrefix}.css`);
      const isSandboxHtml = !!sandboxPrefix && p === `/${sandboxPrefix}.html`;
      const isSandbox = isSandboxHtml || isSandboxAsset;
      const sandboxCsp = `default-src 'none'; script-src ${origin0} blob: 'wasm-unsafe-eval'; worker-src ${origin0} blob:; style-src ${origin0} 'unsafe-inline' blob:; img-src ${origin0} data: blob: https:; font-src ${origin0} data: blob:; media-src ${origin0} data: blob: https:; connect-src https: http://127.0.0.1:* http://localhost:*; frame-ancestors 'self'`;
      const corp = isSandboxAsset ? 'cross-origin' : 'same-origin';
      const cssV = isSandboxHtml ? assetVersion(`${sandboxPrefix}.css`) : '';
      const jsV = isSandboxHtml ? assetVersion(`${sandboxPrefix}.js`) : '';
      const etag = isSandboxHtml ? `"${payload.etag.slice(1, -1)}-${cssV}-${jsV}"` : payload.etag;
      if (req.headers['if-none-match'] === etag) {
        const hdr304 = { etag, 'cache-control': cacheCtl };
        if (isSandbox) {
          hdr304['cross-origin-resource-policy'] = corp;
          hdr304['cross-origin-embedder-policy'] = 'credentialless';
          if (isSandboxHtml) {
            hdr304['x-frame-options'] = 'SAMEORIGIN';
            hdr304['content-security-policy'] = sandboxCsp;
          }
        }
        res.writeHead(304, hdr304); return res.end();
      }
      const useGz = !isSandboxHtml && req.method === 'GET' && payload.gz && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
      const outBody = req.method === 'HEAD'
        ? ''
        : isSandboxHtml
          ? Buffer.from(payload.raw.toString('utf8')
              .replaceAll(`"/${sandboxPrefix}.css"`, `"/${sandboxPrefix}.css?v=${cssV}"`)
              .replaceAll(`"/${sandboxPrefix}.js"`, `"/${sandboxPrefix}.js?v=${jsV}"`))
          : useGz ? payload.gz : payload.raw;
      return reply(res, 200, outBody, STATIC_MIME[path.extname(abs).toLowerCase()], {
        'cache-control': cacheCtl, etag,
        'cross-origin-resource-policy': corp,
        ...((p === '/ext-host.html' || isSandbox) && { 'cross-origin-embedder-policy': 'credentialless' }),
        ...((p === '/ext-host.html' || isSandboxHtml) && { 'x-frame-options': 'SAMEORIGIN' }),
        'content-security-policy': p === '/ext-host.html'
          ? "default-src 'none'; script-src 'self' blob:; connect-src https:; frame-ancestors 'self'"
          : isSandboxHtml ? sandboxCsp : appCsp,
        ...(useGz && { 'content-encoding': 'gzip', vary: 'Accept-Encoding' }),
      });
    }

    if (p === '/android-vm/status' && (req.method === 'GET' || req.method === 'HEAD')) {
      return reply(
        res,
        200,
        req.method === 'HEAD' ? '' : JSON.stringify({
          ok: true,
          tag: WASMDROID_RELEASE_TAG,
          maxMemoryMiB: WASMDROID_MAX_MEMORY_MIB,
          wispEnabled: WASMDROID_WISP_ENABLED,
          wispPath: '/android-vm/wisp/',
        }),
        'application/json; charset=utf-8',
        { 'cross-origin-resource-policy': 'same-origin', 'x-wasmdroid': '1' },
      );
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && isWasmdroidStaticPath(p)) {
      if (!enforceRate(res, `static:${ip}`, envPosInt('WEBIDE_RL_STATIC', 3000), 60_000)) return;
      await wasmdroid.serveStatic(req, res, p);
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && resolveWasmdroidStreamAsset(p)) {
      const sfs = req.headers['sec-fetch-site'];
      if (sfs !== 'same-origin' && !wasmdroid.hasValidCookie(req)) {
        return reply(res, 403, 'forbidden');
      }
      if (!enforceRate(res, `android:${ip}`, envPosInt('WEBIDE_RL_ANDROID', 600), 60_000)) return;
      await wasmdroid.streamAsset(req, res, p);
      return;
    }

    if (p === '/sitemap.xml' && req.method === 'GET' && !NOINDEX) {
      if (!enforceRate(res, `page:${ip}`, RL.pageMax, 60_000)) return;
      return reply(res, 200, sitemapXml(origin0, toolHit, toolBase), 'application/xml; charset=utf-8', { ...indexHdr, 'cache-control': 'public, max-age=3600' });
    }

    if (isLlmsFull) {
      if (!enforceRate(res, `page:${ip}`, RL.pageMax, 60_000)) return;
      const { raw, gz } = getLlmsFullPayload(buildMainOrigin(origin0, toolHit), toolBase);
      const useGz = req.method === 'GET' && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
      return reply(res, 200, req.method === 'HEAD' ? '' : useGz ? gz : raw, 'text/plain; charset=utf-8', {
        ...indexHdr,
        'cache-control': 'public, max-age=3600',
        ...(useGz && { 'content-encoding': 'gzip', vary: 'Accept-Encoding' }),
      });
    }

    if (page) {
      if (!enforceRate(res, `page:${ip}`, RL.pageMax, 60_000)) return;
      const [file, type] = page;
      const { raw, gz } = getPagePayload(file, origin0, toolHit, toolBase);
      const useGz = req.method === 'GET' && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
      return reply(res, 200, req.method === 'HEAD' ? '' : useGz ? gz : raw, type, {
        ...indexHdr,
        'cache-control': p === '/' ? 'no-cache' : 'public, max-age=3600',
        'content-security-policy': p === '/' ? appCsp : LANDING_CSP,
        ...(p === '/' && {
          'cross-origin-opener-policy': 'same-origin',
          'cross-origin-embedder-policy': 'credentialless',
          'cross-origin-resource-policy': 'same-origin',
        }),
        ...(useGz && { 'content-encoding': 'gzip', vary: 'Accept-Encoding' }),
      });
    }

    if (p === '/companion/companion.mjs' && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!enforceRate(res, `static:${ip}`, RL.pageMax, 60_000)) return;
      const body = fs.readFileSync(path.join(ROOT, 'companion', 'companion.mjs'));
      const hdrs = { 'cache-control': 'no-cache' };
      if (u.searchParams.get('dl') === '1') hdrs['content-disposition'] = 'attachment; filename="webide-companion.mjs"';
      return reply(res, 200, req.method === 'HEAD' ? '' : body, 'application/javascript; charset=utf-8', hdrs);
    }

    if (compInst) {
      if (!enforceRate(res, `static:${ip}`, RL.pageMax, 60_000)) return;
      const allowOrigin = buildMainOrigin(origin0, toolHit);
      const body = fs.readFileSync(path.join(ROOT, 'companion', compInst.fname), 'utf8')
        .replaceAll('%ORIGIN%', origin0)
        .replaceAll('%ALLOW_ORIGIN%', allowOrigin)
        .replaceAll('%COMP_MODE%', compInst.mode)
        .replaceAll('%COMP_TOOL%', compInst.tool);
      return reply(res, 200, req.method === 'HEAD' ? '' : body, 'text/plain; charset=utf-8', { 'cache-control': 'no-cache' });
    }

    if (p === '/session' && req.method === 'POST') {
      if (!enforceRate(res, `sess:${ip}`, RL.sessionMax, 60_000)) return;
      const fetchSite = req.headers['sec-fetch-site'];
      if (fetchSite && fetchSite !== 'same-origin' && !origins.has(origin || '')) {
        return reply(res, 403, 'forbidden');
      }
      if (PUBLIC_HOSTS.size > 0 && req.headers.referer) {
        try {
          if (!origins.has(new URL(req.headers.referer).origin)) return reply(res, 403, 'forbidden');
        } catch { return reply(res, 403, 'forbidden'); }
      }
      return json(
        res,
        200,
        { ok: true, token: newToken(ip, ua), mode: 'browser-only' },
        { 'x-wasmdroid': '1', 'set-cookie': wasmdroid.issueCookie(origin0.startsWith('https:')) },
      );
    }

    // All proxy calls require bearer session token bound to client IP/UA + same-origin check
    const auth = req.headers.authorization || '';
    const tok = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!tok || !validToken(tok, ip, ua)) return reply(res, 401, 'unauthorized');

    if (p === '/proxy/ext/search' && req.method === 'GET') {
      if (!enforceRate(res, `proxy:${ip}`, RL.proxyMax, 60_000)) return;
      return json(res, 200, await searchMarketplace(u.searchParams.get('q') || ''));
    }

    if (p === '/proxy/ext/vsix' && req.method === 'GET') {
      if (!enforceRate(res, `dl:${ip}`, RL.dlMax, 60_000)) return;
      const vsixUrl = String(u.searchParams.get('url') || '');
      if (!allowedVsixUrl(vsixUrl)) throw new HttpErr(400, 'Disallowed VSIX download URL');
      const { buf } = await fetchBoundedBytes(vsixUrl, 60 * 1024 * 1024, allowedVsixUrl, { 'user-agent': 'WebIDE-Stateless-Proxy/1.0' });
      if (!enforceRate(res, `dlb:${ip}`, RL.dlBytesMax, 10 * 60_000, buf.length)) return;
      return reply(res, 200, buf, 'application/octet-stream');
    }

    if (p === '/proxy/github/meta' && req.method === 'GET') {
      if (!enforceRate(res, `proxy:${ip}`, RL.proxyMax, 60_000)) return;
      const repo = parseRepoParam(u.searchParams.get('repo'));
      const r = await fetch(`https://api.github.com/repos/${repo}`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'WebIDE-Stateless-Proxy/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (r.status === 404) throw new HttpErr(404, `GitHub repository not found: ${repo}`);
      if (!r.ok) {
        // Fallback when API rate-limited: codeload Archive can still fetch default HEAD
        return json(res, 200, { slug: repo, defaultBranch: 'HEAD', htmlUrl: `https://github.com/${repo}` });
      }
      const d = await r.json();
      return json(res, 200, {
        slug: d.full_name || repo,
        defaultBranch: d.default_branch || 'main',
        description: d.description || '',
        htmlUrl: d.html_url || `https://github.com/${repo}`,
      });
    }

    if (p === '/proxy/github/archive' && req.method === 'GET') {
      if (!enforceRate(res, `dl:${ip}`, RL.dlMax, 60_000)) return;
      const repo = parseRepoParam(u.searchParams.get('repo'));
      const branch = parseBranchParam(u.searchParams.get('branch'));
      const ref = branch ? `refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}` : 'HEAD';
      const { buf } = await fetchBoundedBytes(`https://codeload.github.com/${repo}/zip/${ref}`, 80 * 1024 * 1024, allowedArchiveUrl, {
        'user-agent': 'WebIDE-Stateless-Proxy/1.0',
      });
      if (!enforceRate(res, `dlb:${ip}`, RL.dlBytesMax, 10 * 60_000, buf.length)) return;
      return reply(res, 200, buf, 'application/zip');
    }

    return reply(res, 404, 'not found');
  } catch (e) {
    if (e instanceof HttpErr) return reply(res, e.code, e.message);
    console.error(e); // keep internals (upstream hosts, stack details) out of client responses
    return reply(res, 500, 'internal error');
  }
});

server.on('upgrade', (req, socket, head) => {
  try {
    const rawHost = String(req.headers.host || '');
    const hostName = rawHost.split(':')[0];
    if (!isAllowedHost(hostName)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const u = new URL(req.url || '/', `http://${rawHost || `${HOST}:${PORT}`}`);
    if (u.pathname === '/remote/signal' || u.pathname === '/remote/signal/') {
      const origin = req.headers.origin;
      if (!origin || !allowedOrigins(rawHost).has(origin)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      const ip = getClientIp(req);
      const rl = checkRateLimit(`signal:${ip}`, envPosInt('WEBIDE_RL_SIGNAL', 60), 60_000);
      if (!rl.ok) {
        socket.end(`HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${rl.retryAfter}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
        return;
      }
      remoteSignal.handleUpgrade(req, socket, head);
      return;
    }
    if (u.pathname !== '/android-vm/wisp' && u.pathname !== '/android-vm/wisp/') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const origin = req.headers.origin;
    if (!origin || !allowedOrigins(rawHost).has(origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    if (!WASMDROID_WISP_ENABLED) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    acceptWisp(req, socket, head, {
      allowedPorts: WASMDROID_WISP_ALL_PORTS ? null : new Set([53, 80, 443, 853, 8080, 8443]),
      maxStreams: 64,
    });
  } catch {
    socket.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`webide bridge on http://${HOST}:${PORT}`);
});

const shutdown = () => { remoteSignal.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
