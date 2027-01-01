/* WebIDE Developer Toolbox — HeyPuter/everything Open-Source Browser Apps (48 Tier E tools) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const REPO_URL = 'https://github.com/HeyPuter/everything';
  const SAFE_URL_RE = /^https:\/\/[a-z0-9-]+\.puter\.com\/(?:\?lang=zh-Hans)?$/;

  const APPS = Object.freeze({
    // Developer Tools (1)
    apic: { url: 'https://apic.puter.com/', src: 'src/api-client/', alt: 'Postman, Insomnia, Hoppscotch' },

    // Productivity (5)
    tasks: { url: 'https://tasks.puter.com/', src: 'src/tasks/', alt: 'Todoist, Microsoft To Do, TickTick' },
    projects: { url: 'https://projects.puter.com/', src: 'src/projects/', alt: 'Trello, Asana, monday.com' },
    wiki: { url: 'https://wiki.puter.com/', src: 'src/wiki/', alt: 'Notion, Confluence, Coda' },
    timetracking: { url: 'https://tt.puter.com/', src: 'src/time-tracking/', alt: 'Toggl Track, Harvest, Clockify' },
    surveys: { url: 'https://survey.puter.com/', src: 'src/survey/', alt: 'SurveyMonkey, Google Forms, Typeform' },

    // Office & Collaboration (14)
    spreadsheet: { url: 'https://spreadsheet.puter.com/', zhUrl: 'https://spreadsheet.puter.com/?lang=zh-Hans', src: 'src/spreadsheet/', alt: 'Microsoft Excel, Google Sheets, Apple Numbers' },
    documents: { url: 'https://documents.puter.com/', src: 'src/documents/', alt: 'Microsoft Word, Google Docs, Apple Pages' },
    presentation: { url: 'https://presentation.puter.com/', src: 'src/presentation/', alt: 'Microsoft PowerPoint, Google Slides, Apple Keynote' },
    whiteboard: { url: 'https://whiteboard.puter.com/', src: 'src/whiteboard/', alt: 'Miro, Microsoft Whiteboard, FigJam' },
    pdfeditor: { url: 'https://pdf.puter.com/', src: 'src/pdf/', alt: 'Adobe Acrobat, PDF Expert' },
    notes: { url: 'https://notes.puter.com/', src: 'src/notes/', alt: 'Microsoft OneNote, Evernote, Apple Notes' },
    records: { url: 'https://records.puter.com/', src: 'src/records/', alt: 'Airtable, Microsoft Access, Baserow' },
    sitebuilder: { url: 'https://builder.puter.com/', src: '', alt: 'Lovable, Replit, v0' },
    meetings: { url: 'https://meetings.puter.com/', src: 'src/meetings/', alt: 'Zoom, Google Meet, Microsoft Teams' },
    teamchat: { url: 'https://teamchat.puter.com/', src: 'src/teamchat/', alt: 'Slack, Microsoft Teams, Google Chat' },
    email: { url: 'https://email.puter.com/', src: 'src/email/', alt: 'Gmail, Microsoft Outlook, Apple Mail' },
    contacts: { url: 'https://contacts.puter.com/', src: 'src/contacts/', alt: 'Google Contacts, Apple Contacts' },
    webcal: { url: 'https://calendar.puter.com/', src: 'src/calendar/', alt: 'Google Calendar, Apple Calendar, Outlook Calendar' },
    signatures: { url: 'https://sign.puter.com/', src: 'src/signatures/', alt: 'DocuSign, Adobe Acrobat Sign, Dropbox Sign' },

    // Creative & Engineering (10)
    photostudio: { url: 'https://ps.puter.com/', src: 'src/photo-studio/', alt: 'Adobe Photoshop, Pixelmator' },
    videostudio: { url: 'https://vs.puter.com/', src: 'src/video-studio/', alt: 'CapCut, Adobe Premiere Pro, Final Cut Pro, DaVinci Resolve' },
    vectorstudio: { url: 'https://ves.puter.com/', src: 'src/vector-studio/', alt: 'Adobe Illustrator, CorelDRAW, Affinity Designer' },
    audiostudio: { url: 'https://as.puter.com/', src: 'src/audio-studio/', alt: 'Adobe Audition, Sound Forge' },
    musicstudio: { url: 'https://ms.puter.com/', src: 'src/music-studio/', alt: 'FL Studio, Ableton Live, Logic Pro' },
    studio3d: { url: 'https://3d.puter.com/', src: 'src/3d/', alt: 'Autodesk Maya, SketchUp' },
    cad: { url: 'https://cad.puter.com/', src: 'src/cad/', alt: 'AutoCAD, DraftSight, BricsCAD' },
    parametric: { url: 'https://parametric.puter.com/', src: 'src/parametric/', alt: 'SolidWorks, Autodesk Fusion, Autodesk Inventor' },
    circuits: { url: 'https://circuits.puter.com/', src: 'src/circuits/', alt: 'Altium Designer, Autodesk Eagle, OrCAD' },
    buildingdesign: { url: 'https://bd.puter.com/', src: 'src/building-design/', alt: 'Autodesk Revit, ArchiCAD, Vectorworks' },

    // Finance & Business (13)
    accounting: { url: 'https://accounting.puter.com/', src: 'src/accounting/', alt: 'QuickBooks Online, Xero, Wave Accounting' },
    invoicing: { url: 'https://invoicing.puter.com/', src: 'src/invoicing/', alt: 'FreshBooks, Zoho Invoice, Wave Invoicing' },
    captable: { url: 'https://captable.puter.com/', src: 'src/cap-table/', alt: 'Carta, Pulley' },
    crm: { url: 'https://crm.puter.com/', src: 'src/crm/', alt: 'Salesforce, HubSpot CRM, Pipedrive' },
    helpdesk: { url: 'https://help.puter.com/', src: 'src/help-desk/', alt: 'Zendesk, Freshdesk, Intercom, Help Scout' },
    contracts: { url: 'https://contracts.puter.com/', src: 'src/contracts/', alt: 'ContractSafe, Juro' },
    pos: { url: 'https://pos.puter.com/', src: 'src/pos/', alt: 'Square POS, Shopify POS, Lightspeed' },
    inventory: { url: 'https://inventory.puter.com/', src: 'src/inventory/', alt: 'Zoho Inventory, Sortly, inFlow Inventory' },
    hiring: { url: 'https://hiring.puter.com/', src: 'src/hiring/', alt: 'Greenhouse, Lever, Workable' },
    shifts: { url: 'https://shifts.puter.com/', src: 'src/shifts/', alt: 'Deputy, When I Work, Homebase' },
    childcare: { url: 'https://childcare.puter.com/', src: 'src/childcare/', alt: 'brightwheel, Procare, HiMama' },
    legal: { url: 'https://legal.puter.com/', src: 'src/legal/', alt: 'Clio, MyCase, PracticePanther' },
    fleet: { url: 'https://fleet.puter.com/', src: 'src/fleet/', alt: 'Fleetio, Samsara Fleet Maintenance, Whip Around' },

    // Browser Games (5)
    chess: { url: 'https://chess.puter.com/', src: 'src/chess/', alt: 'Chess.com, Lichess' },
    backgammon: { url: 'https://backgammon.puter.com/', src: 'src/backgammon/', alt: 'Backgammon' },
    checkers: { url: 'https://checkers.puter.com/', src: 'src/checkers/', alt: 'Checkers' },
    solitaire: { url: 'https://solitaire.puter.com/', src: 'src/solitaire/', alt: 'Klondike & Spider Solitaire' },
    sudoku: { url: 'https://sudoku.puter.com/', src: 'src/sudoku/', alt: 'Sudoku' },
  });

  function resolveAppUrl(meta, zh) {
    const candidate = zh && meta.zhUrl ? meta.zhUrl : meta.url;
    return SAFE_URL_RE.test(candidate) ? candidate : '';
  }

  function mountEverythingApp(toolId, meta, root, ctx) {
    const { el, tool } = ctx;
    const zh = ctx.isZh();
    const targetUrl = resolveAppUrl(meta, zh);
    if (!targetUrl) {
      root.replaceChildren(el('div', 'tb-card', 'Invalid upstream URL.'));
      return;
    }

    const srcUrl = meta.src ? `${REPO_URL}/tree/main/${meta.src}` : REPO_URL;
    const shell = el('div', 'ev-shell');

    // Compact control bar
    const bar = el('div', 'ev-bar');
    const status = el('span', 'tb-badge warn', zh ? '加载中…' : 'Loading…');
    bar.append(status);

    if (meta.alt) {
      const alt = el('span', 'ev-alt', zh ? `替代：${meta.alt}` : `Alt: ${meta.alt}`);
      alt.title = alt.textContent;
      bar.append(alt);
    }

    const isoBadge = el('span', 'tb-badge', zh ? '隔离沙箱' : 'Isolated Frame');
    isoBadge.title = zh
      ? '通过 credentialless 跨源 iframe 隔离运行，无法读取 WebIDE 本地工作区、Cookie 或令牌'
      : 'Isolated in a credentialless cross-origin iframe; no access to WebIDE workspace, cookies, or tokens';

    const reloadBtn = el('button', 'tb-btn sec sm', zh ? '↻ 刷新' : '↻ Reload');
    reloadBtn.type = 'button';

    const fsBtn = el('button', 'tb-btn sec sm', zh ? '⛶ 全屏' : '⛶ Fullscreen');
    fsBtn.type = 'button';

    const openLink = el('a', 'tb-btn sec sm tb-sub-link', zh ? '↗ 独立窗口' : '↗ Open Standalone');
    openLink.href = targetUrl;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';

    const ghLink = el('a', 'tb-btn sec sm tb-sub-link', 'GitHub');
    ghLink.href = srcUrl;
    ghLink.target = '_blank';
    ghLink.rel = 'noopener noreferrer';
    ghLink.title = zh ? '查看 HeyPuter/everything 源码' : 'View HeyPuter/everything source';

    bar.append(el('span', 'sp'), isoBadge, reloadBtn, fsBtn, openLink, ghLink);

    // Stage + iframe + loading overlay
    const stage = el('div', 'ev-stage');
    const overlay = el('div', 'ev-loading');
    const loadCard = el('div', 'ev-loading-card');
    const loadTitle = el('strong', '', zh ? `正在加载 ${tool.zh}…` : `Loading ${tool.en}…`);
    const loadHint = el(
      'div',
      'tb-lbl',
      zh
        ? '开源应用由 HeyPuter/everything (*.puter.com) 提供，在独立隔离 iframe 中运行。'
        : 'Powered by HeyPuter/everything (*.puter.com) inside an isolated credentialless iframe.'
    );
    loadHint.style.whiteSpace = 'normal';
    loadHint.style.justifyContent = 'center';
    const fallbackLink = el('a', 'tb-btn sm tb-sub-link', zh ? '↗ 在新标签页打开' : '↗ Open in New Tab');
    fallbackLink.href = targetUrl;
    fallbackLink.target = '_blank';
    fallbackLink.rel = 'noopener noreferrer';
    fallbackLink.hidden = true;
    loadCard.append(loadTitle, loadHint, fallbackLink);
    overlay.append(loadCard);

    const frame = document.createElement('iframe');
    frame.className = 'ev-frame';
    frame.title = zh ? tool.zh : tool.en;
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('credentialless', '');
    if ('credentialless' in frame) {
      try { frame.credentialless = true; } catch {}
    }
    // Intentionally omit allow-top-navigation so upstream pages cannot redirect the WebIDE shell
    frame.setAttribute(
      'sandbox',
      'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-pointer-lock'
    );
    frame.allow = 'clipboard-read; clipboard-write; fullscreen; microphone; camera; display-capture; autoplay; pointer-lock';
    frame.allowFullscreen = true;

    let slowTimer = null;
    function startLoadTimer() {
      clearTimeout(slowTimer);
      fallbackLink.hidden = true;
      overlay.hidden = false;
      status.className = 'tb-badge warn';
      status.textContent = zh ? '加载中…' : 'Loading…';
      slowTimer = setTimeout(() => {
        loadTitle.textContent = zh
          ? '加载较慢或被浏览器网络策略拦截'
          : 'Taking longer than expected to load';
        fallbackLink.hidden = false;
      }, 8000);
    }

    frame.addEventListener('load', () => {
      if (!frame.getAttribute('src') || frame.getAttribute('src') === 'about:blank') return;
      clearTimeout(slowTimer);
      overlay.hidden = true;
      status.className = 'tb-badge ok';
      status.textContent = zh ? '● 已就绪' : '● Ready';
    });

    frame.addEventListener('error', () => {
      clearTimeout(slowTimer);
      overlay.hidden = false;
      loadTitle.textContent = zh ? '嵌入加载失败' : 'Failed to load embedded app';
      fallbackLink.hidden = false;
      status.className = 'tb-badge err';
      status.textContent = zh ? '加载失败' : 'Load error';
    });

    reloadBtn.onclick = () => {
      loadTitle.textContent = zh ? `正在加载 ${tool.zh}…` : `Loading ${tool.en}…`;
      startLoadTimer();
      frame.src = targetUrl;
    };

    fsBtn.onclick = async () => {
      try {
        if (document.fullscreenElement === stage) await document.exitFullscreen();
        else if (stage.requestFullscreen) await stage.requestFullscreen();
      } catch {
        ctx.host?.toast?.(zh ? '当前环境不支持全屏' : 'Fullscreen unavailable', 'warn');
      }
    };

    stage.append(frame, overlay);
    shell.append(bar, stage);
    root.replaceChildren(shell);

    startLoadTimer();
    frame.src = targetUrl;

    ctx.onUnmount(() => {
      clearTimeout(slowTimer);
      try { frame.src = 'about:blank'; } catch {}
    });
  }

  for (const [id, meta] of Object.entries(APPS)) {
    M[id] = (root, ctx) => mountEverythingApp(id, meta, root, ctx);
  }
})();
