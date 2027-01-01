#!/usr/bin/env node
// WebIDE stateless static host + allowlisted public CORS pass-through proxy.
// ZERO user code, directories, or state files are persisted on the server;
// all user workspaces, files, and snapshots live strictly in browser storage.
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
// App CSP: all executable code is same-origin (app.js, self-hosted vendor/)
// or blob: workers, plus the analytics beacon — no other CDN script sources, no 'unsafe-inline', no 'unsafe-eval'.
// style-src keeps 'unsafe-inline' (the UI sets many inline style properties); frame-src 'self'
// covers the srcdoc Markdown preview, local simulator sandboxes, and isolated HeyPuter/everything web apps.
// connect-src additionally allows loopback only (127.0.0.1 / localhost, any port) so the page
// can talk to the OPTIONAL user-run local companion (companion/companion.mjs): real shell/git/fs
// stay on the user's own machine; this server still executes nothing.
const APP_CSP = `default-src 'none'; script-src 'self' blob: ${CF_BEACON}; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; media-src 'self' blob:; connect-src 'self' https: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:* wss://127.0.0.1:* wss://localhost:*; worker-src 'self' blob:; frame-src 'self' blob: data: https://*.puter.com; object-src 'self' blob:; frame-ancestors 'none'`;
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

// Per-tool SEO titles/keywords (keyword map, 2026-12-30): one primary keyword
// group per tool page so the 50 subdomain pages do not compete with each other.
const TOOL_SEO = {
  "json": {
    "enKw": "json formatter online, json validator",
    "zhKw": "JSON格式化在线, JSON校验",
    "enTitle": "JSON Formatter & Validator Online – Free, Private | WebIDE",
    "zhTitle": "JSON格式化与校验在线工具 – 免费免注册 | WebIDE"
  },
  "encoder": {
    "enKw": "base64 encode decode online, url encoder",
    "zhKw": "Base64编码解码在线, URL编码",
    "enTitle": "Base64, URL & Unicode Encoder/Decoder Online | WebIDE",
    "zhTitle": "Base64 / URL / Unicode 编码解码在线工具 | WebIDE"
  },
  "jwt": {
    "enKw": "jwt decoder online, jwt debugger",
    "zhKw": "JWT解码在线, JWT解析",
    "enTitle": "JWT Decoder & Debugger Online – Verify HS256 | WebIDE",
    "zhTitle": "JWT解码与校验在线工具 – 解析Header/Payload | WebIDE"
  },
  "timestamp": {
    "enKw": "unix timestamp converter",
    "zhKw": "时间戳转换在线, Unix时间戳",
    "enTitle": "Unix Timestamp Converter – Seconds, ms & ISO8601 | WebIDE",
    "zhTitle": "Unix时间戳转换在线工具 – 秒/毫秒/ISO8601 | WebIDE"
  },
  "generator": {
    "enKw": "uuid generator online, strong password generator",
    "zhKw": "UUID生成器在线, 随机密码生成",
    "enTitle": "UUID & Strong Password Generator Online | WebIDE",
    "zhTitle": "UUID与强密码生成器在线工具 – 批量生成 | WebIDE"
  },
  "hash": {
    "enKw": "md5 hash generator online, sha256 generator",
    "zhKw": "MD5加密在线, SHA256生成",
    "enTitle": "MD5, SHA-256 & HMAC Hash Generator Online | WebIDE",
    "zhTitle": "MD5 / SHA-256 / HMAC 哈希生成在线工具 | WebIDE"
  },
  "regex": {
    "enKw": "regex tester online",
    "zhKw": "正则表达式测试在线",
    "enTitle": "Regex Tester Online – Live Match & Replace Preview | WebIDE",
    "zhTitle": "正则表达式在线测试 – 实时匹配高亮 | WebIDE"
  },
  "diff": {
    "enKw": "text diff online, compare two texts",
    "zhKw": "文本对比在线, 代码对比",
    "enTitle": "Text Diff Online – Compare Two Texts Line by Line | WebIDE",
    "zhTitle": "文本对比在线工具 – 逐行差异高亮 | WebIDE"
  },
  "cron": {
    "enKw": "cron expression generator, crontab guru alternative",
    "zhKw": "Cron表达式解析, 定时任务表达式",
    "enTitle": "Cron Expression Parser – Explain & Next Runs | WebIDE",
    "zhTitle": "Cron表达式解析在线工具 – 查看下次执行时间 | WebIDE"
  },
  "qrcode": {
    "enKw": "qr code generator online free",
    "zhKw": "二维码生成器在线, 二维码解码",
    "enTitle": "QR Code Generator & Decoder Online – PNG/SVG | WebIDE",
    "zhTitle": "二维码生成与解码在线工具 – 免费导出PNG/SVG | WebIDE"
  },
  "sql": {
    "enKw": "sql formatter online",
    "zhKw": "SQL格式化在线",
    "enTitle": "SQL Formatter Online – Beautify & Minify SQL | WebIDE",
    "zhTitle": "SQL格式化在线工具 – 美化与压缩 | WebIDE"
  },
  "imageopt": {
    "enKw": "compress image online, convert png to webp",
    "zhKw": "图片压缩在线, 图片格式转换",
    "enTitle": "Image Compressor & Converter Online – PNG/JPEG/WebP | WebIDE",
    "zhTitle": "图片压缩与格式转换在线工具 – 批量处理不上传 | WebIDE"
  },
  "pdftools": {
    "enKw": "merge pdf online, images to pdf",
    "zhKw": "PDF合并在线, 图片转PDF",
    "enTitle": "PDF Tools Online – Merge, Split & Images to PDF | WebIDE",
    "zhTitle": "PDF工具在线 – 合并拆分与图片转PDF | WebIDE"
  },
  "apiclient": {
    "enKw": "online api client, curl to fetch converter",
    "zhKw": "在线API调试工具, 接口测试在线",
    "enTitle": "Online API Client – Import cURL, Test APIs in Browser | WebIDE",
    "zhTitle": "在线API调试工具 – 导入cURL浏览器内测试接口 | WebIDE"
  },
  "miniprogram": {
    "enKw": "wechat mini program simulator online",
    "zhKw": "微信小程序模拟器在线, 小程序在线调试",
    "enTitle": "WeChat Mini Program Simulator in Browser – WXML/WXSS/JS | WebIDE",
    "zhTitle": "微信小程序在线模拟器 – 浏览器调试WXML/WXSS | WebIDE"
  },
  "telegram": {
    "enKw": "telegram mini app simulator, telegram webapp tester",
    "zhKw": "Telegram Mini App模拟器",
    "enTitle": "Telegram Mini App Simulator – Test WebApp SDK Online | WebIDE",
    "zhTitle": "Telegram Mini App 在线模拟器 – WebApp调试 | WebIDE"
  },
  "douyin": {
    "enKw": "douyin mini game simulator",
    "zhKw": "抖音小游戏模拟器, 抖音小站调试",
    "enTitle": "Douyin Xiaozhan Mini-Game Simulator Online | WebIDE",
    "zhTitle": "抖音小站小游戏在线模拟器 – 帧率与合规检测 | WebIDE"
  },
  "android": {
    "enKw": "android emulator in browser",
    "zhKw": "浏览器安卓模拟器, 在线安卓模拟器",
    "enTitle": "Android Emulator in Your Browser – No Install | WebIDE",
    "zhTitle": "浏览器安卓模拟器 – 免安装在线运行 | WebIDE"
  },
  "ssh": {
    "enKw": "ssh client in browser, online ssh terminal",
    "zhKw": "在线SSH终端, 浏览器SSH客户端",
    "enTitle": "SSH Terminal in Browser – Multi-Tab, Zero Cloud | WebIDE",
    "zhTitle": "在线SSH终端 – 多标签浏览器直连服务器 | WebIDE"
  },
  "wordview": {
    "enKw": "docx viewer online no upload",
    "zhKw": "Word在线预览, docx查看器",
    "enTitle": "DOCX Viewer Online – Private, Files Stay Local | WebIDE",
    "zhTitle": "Word文档在线预览 – 本地打开不上传 | WebIDE"
  },
  "excelview": {
    "enKw": "xlsx viewer online, csv viewer online",
    "zhKw": "Excel在线预览, xlsx查看器",
    "enTitle": "XLSX & CSV Viewer Online – Private Browser Preview | WebIDE",
    "zhTitle": "Excel在线预览 – xlsx/csv本地打开不上传 | WebIDE"
  },
  "pptview": {
    "enKw": "pptx viewer online",
    "zhKw": "PPT在线预览, pptx查看器",
    "enTitle": "PPTX Viewer Online – Slides in Browser, No Upload | WebIDE",
    "zhTitle": "PPT在线预览 – pptx浏览器打开不上传 | WebIDE"
  },
  "pdfview": {
    "enKw": "pdf viewer online no upload",
    "zhKw": "PDF在线预览",
    "enTitle": "PDF Viewer Online – Fast, Private, No Upload | WebIDE",
    "zhTitle": "PDF在线预览 – 本地打开搜索打印 | WebIDE"
  },
  "remote": {
    "enKw": "remote desktop in browser, webrtc remote desktop",
    "zhKw": "浏览器远程桌面, 网页远程控制",
    "enTitle": "Remote Desktop in Browser – P2P WebRTC, QR Join | WebIDE",
    "zhTitle": "浏览器远程桌面 – 扫码加入P2P直连 | WebIDE"
  },
  "recorder": {
    "enKw": "screen recorder online free",
    "zhKw": "在线录屏工具, 浏览器录屏",
    "enTitle": "Screen Recorder Online – Tab, Window or Screen | WebIDE",
    "zhTitle": "在线录屏工具 – 录制标签页/窗口/屏幕 | WebIDE"
  },
  "screenshot": {
    "enKw": "screenshot online tool, capture screen in browser",
    "zhKw": "在线截图工具, 网页截图",
    "enTitle": "Screen Capture Online – Crop, Blur & Annotate | WebIDE",
    "zhTitle": "在线截图工具 – 裁剪打码标注一键复制 | WebIDE"
  },
  "batchrename": {
    "enKw": "batch rename files online",
    "zhKw": "批量重命名文件在线",
    "enTitle": "Batch Rename Files Online – Regex & Counter Rules | WebIDE",
    "zhTitle": "文件批量重命名在线工具 – 正则与序号规则 | WebIDE"
  },
  "lanshare": {
    "enKw": "lan file sharing qr code",
    "zhKw": "局域网文件传输, 扫码传文件",
    "enTitle": "LAN File Share – QR + PIN Transfer on Local Network | WebIDE",
    "zhTitle": "局域网文件传输 – 扫码+PIN码互传 | WebIDE"
  },
  "numbase": {
    "enKw": "number base converter, hex to decimal",
    "zhKw": "进制转换在线, 十六进制转十进制",
    "enTitle": "Number Base Converter – Binary, Hex, Decimal, Base36 | WebIDE",
    "zhTitle": "进制转换在线工具 – 二/八/十/十六进制 | WebIDE"
  },
  "formatconv": {
    "enKw": "json to yaml converter, yaml to json",
    "zhKw": "JSON转YAML在线, YAML转JSON",
    "enTitle": "JSON, YAML & Properties Converter Online | WebIDE",
    "zhTitle": "JSON / YAML / Properties 格式互转在线工具 | WebIDE"
  },
  "colorlab": {
    "enKw": "wcag contrast checker, color palette generator",
    "zhKw": "WCAG对比度检测, 配色工具在线",
    "enTitle": "Color Lab – WCAG Contrast Checker & Tailwind Shades | WebIDE",
    "zhTitle": "颜色工具 – WCAG对比度检测与色阶生成 | WebIDE"
  },
  "textstat": {
    "enKw": "word counter online, case converter",
    "zhKw": "字数统计在线, 大小写转换",
    "enTitle": "Text Tools – Word Count, Dedupe & Case Converter | WebIDE",
    "zhTitle": "文本工具 – 字数统计去重与命名格式转换 | WebIDE"
  },
  "cidr": {
    "enKw": "cidr subnet calculator",
    "zhKw": "CIDR子网计算器, IP子网划分",
    "enTitle": "CIDR Subnet Calculator – IPv4 Network & Host Range | WebIDE",
    "zhTitle": "CIDR子网计算器 – 网络地址与主机范围 | WebIDE"
  },
  "chmod": {
    "enKw": "chmod calculator, chmod 755 meaning",
    "zhKw": "chmod权限计算器, 755权限含义",
    "enTitle": "Chmod Calculator – Octal 755 & rwxr-xr-x Explained | WebIDE",
    "zhTitle": "Chmod权限计算器 – 755与rwxr-xr-x对照 | WebIDE"
  },
  "mockdata": {
    "enKw": "fake data generator, mock json generator",
    "zhKw": "模拟数据生成, 测试数据生成器",
    "enTitle": "Mock Data Generator – Names, Emails & Test IDs to JSON/CSV | WebIDE",
    "zhTitle": "模拟数据生成器 – 姓名邮箱测试数据导出 | WebIDE"
  },
  "jsonpath": {
    "enKw": "jsonpath tester online",
    "zhKw": "JSONPath在线测试",
    "enTitle": "JSONPath Tester Online – Query & Filter JSON | WebIDE",
    "zhTitle": "JSONPath在线查询工具 – 提取与过滤JSON | WebIDE"
  },
  "cert": {
    "enKw": "x509 certificate decoder, pem decoder online",
    "zhKw": "SSL证书解析在线, PEM证书查看",
    "enTitle": "X.509 Certificate Inspector – Decode PEM Online | WebIDE",
    "zhTitle": "X.509证书解析在线工具 – 查看SAN与到期时间 | WebIDE"
  },
  "snippets": {
    "enKw": "code snippets manager, git docker cheat sheet",
    "zhKw": "代码片段管理, Git命令速查",
    "enTitle": "Code Snippets – Git, Docker & Shell Templates | WebIDE",
    "zhTitle": "代码片段库 – Git/Docker/Shell模板速查 | WebIDE"
  },
  "scratchpad": {
    "enKw": "online scratchpad, markdown notes online",
    "zhKw": "在线草稿纸, Markdown笔记在线",
    "enTitle": "Online Scratchpad – Markdown Notes, Todos & Math | WebIDE",
    "zhTitle": "在线草稿纸 – Markdown笔记与待办 | WebIDE"
  },
  "focus": {
    "enKw": "pomodoro timer online",
    "zhKw": "番茄钟在线, 专注计时器",
    "enTitle": "Pomodoro Focus Timer Online – Deep Work & Stopwatch | WebIDE",
    "zhTitle": "番茄钟在线工具 – 专注计时与秒表 | WebIDE"
  },
  "calendar": {
    "enKw": "lunar calendar online, chinese calendar",
    "zhKw": "万年历农历查询, 农历日历在线",
    "enTitle": "Mini Calendar – Chinese Lunar Calendar & Meetings | WebIDE",
    "zhTitle": "迷你日历 – 农历万年历与会议安排 | WebIDE"
  },
  "ai": {
    "enKw": "local llm chat ui, ollama web ui",
    "zhKw": "本地大模型聊天界面, Ollama网页版",
    "enTitle": "AI Workbench – Chat with Local Ollama / LM Studio | WebIDE",
    "zhTitle": "AI工作台 – 连接本地Ollama/LM Studio对话 | WebIDE"
  },
  "keepawake": {
    "enKw": "keep screen awake online, prevent sleep browser",
    "zhKw": "屏幕常亮在线, 防止电脑休眠网页",
    "enTitle": "Keep Screen Awake Online – Wake Lock Timer | WebIDE",
    "zhTitle": "屏幕常亮在线工具 – 定时防休眠 | WebIDE"
  },
  "sysmon": {
    "enKw": "system monitor dashboard",
    "zhKw": "系统监控面板",
    "enTitle": "System Monitor – CPU, Memory, Disks & Processes | WebIDE",
    "zhTitle": "系统监控 – CPU内存磁盘与进程一览 | WebIDE"
  },
  "ports": {
    "enKw": "check listening ports, kill process on port",
    "zhKw": "查看端口占用, 杀掉占用端口进程",
    "enTitle": "Port Manager – Scan Listening Ports & Kill Processes | WebIDE",
    "zhTitle": "端口管理 – 扫描监听端口与结束进程 | WebIDE"
  },
  "services": {
    "enKw": "homebrew services gui, docker container manager",
    "zhKw": "Homebrew服务管理, Docker容器管理面板",
    "enTitle": "Local Services – Manage Homebrew & Docker Containers | WebIDE",
    "zhTitle": "本地服务管理 – Homebrew与Docker容器启停 | WebIDE"
  },
  "disklens": {
    "enKw": "disk space analyzer, folder size viewer",
    "zhKw": "磁盘空间分析, 文件夹大小查看",
    "enTitle": "Disk Lens – Directory Size Breakdown Analyzer | WebIDE",
    "zhTitle": "磁盘透镜 – 目录占用空间分析 | WebIDE"
  },
  "cacheclean": {
    "enKw": "clean dev cache, clear npm cache",
    "zhKw": "清理开发缓存, 清除npm缓存",
    "enTitle": "Cache Cleaner – Scan & Clean Developer Caches | WebIDE",
    "zhTitle": "开发缓存清理 – 扫描清理常见缓存目录 | WebIDE"
  },
  "hosts": {
    "enKw": "hosts file manager, edit etc hosts gui",
    "zhKw": "hosts文件管理, 修改hosts工具",
    "enTitle": "Hosts Manager – Edit /etc/hosts with Profiles | WebIDE",
    "zhTitle": "Hosts管理工具 – 环境配置一键切换 | WebIDE"
  },
  "updater": {
    "enKw": "update homebrew packages, npm outdated checker",
    "zhKw": "Homebrew更新检查, npm包更新",
    "enTitle": "Package Updater – Check Brew & Global npm Updates | WebIDE",
    "zhTitle": "软件包更新检查 – Brew与全局npm过期提醒 | WebIDE"
  },
  "apic": {
    "enKw": "online api client, postman alternative browser, insomnia alternative",
    "zhKw": "在线API调试客户端, Postman网页替代",
    "enTitle": "Online API Client – Free Postman & Insomnia Alternative | WebIDE",
    "zhTitle": "在线API调试客户端 – 免费Postman替代工具 | WebIDE"
  },
  "tasks": {
    "enKw": "online todo list, task manager browser, todoist alternative",
    "zhKw": "在线待办清单, 任务管理网页版",
    "enTitle": "Free Online To-Do List & Task Manager in Browser | WebIDE",
    "zhTitle": "在线待办清单与任务管理 – 免费Todoist替代 | WebIDE"
  },
  "projects": {
    "enKw": "online kanban board, project management trello alternative",
    "zhKw": "在线看板, 项目管理Trello替代",
    "enTitle": "Free Online Kanban & Project Management Board | WebIDE",
    "zhTitle": "在线项目看板与协作管理 – 免费Trello替代 | WebIDE"
  },
  "wiki": {
    "enKw": "online team wiki, notion alternative free, confluence alternative",
    "zhKw": "在线团队知识库, Notion免费替代",
    "enTitle": "Free Online Team Wiki, Docs & Databases | WebIDE",
    "zhTitle": "在线团队知识库与文档 – 免费Notion替代 | WebIDE"
  },
  "timetracking": {
    "enKw": "online time tracker, timesheet app, toggl alternative",
    "zhKw": "在线工时追踪, 计时报表工具",
    "enTitle": "Free Online Time Tracker & Timesheet App | WebIDE",
    "zhTitle": "在线工时追踪与计时报表 – 免费Toggl替代 | WebIDE"
  },
  "surveys": {
    "enKw": "online survey builder, free form creator, google forms alternative",
    "zhKw": "在线问卷调查, 表单制作工具",
    "enTitle": "Free Online Survey & Form Builder in Browser | WebIDE",
    "zhTitle": "在线问卷调查与表单制作 – 免费表单工具 | WebIDE"
  },
  "spreadsheet": {
    "enKw": "online spreadsheet, edit xlsx online, excel alternative browser",
    "zhKw": "在线Excel表格, 电子表格编辑器",
    "enTitle": "Free Online Spreadsheet – Excel & .xlsx Editor in Browser | WebIDE",
    "zhTitle": "在线Excel电子表格编辑 – 免费表格工具 | WebIDE"
  },
  "documents": {
    "enKw": "online word processor, edit docx online, google docs alternative",
    "zhKw": "在线Word编辑, docx文档编辑器",
    "enTitle": "Free Online Word Processor – Edit .docx Documents | WebIDE",
    "zhTitle": "在线Word文档编辑器 – 免费编辑docx文件 | WebIDE"
  },
  "presentation": {
    "enKw": "online presentation maker, powerpoint editor browser, slides alternative",
    "zhKw": "在线PPT制作, 幻灯片编辑器",
    "enTitle": "Free Online Presentation Maker – PowerPoint Slides Editor | WebIDE",
    "zhTitle": "在线PPT幻灯片制作与编辑 – 免费演示工具 | WebIDE"
  },
  "whiteboard": {
    "enKw": "online whiteboard free, infinite canvas, miro figjam alternative",
    "zhKw": "在线协作白板, 无限画布白板",
    "enTitle": "Free Online Whiteboard – Infinite Canvas, No Sign-Up | WebIDE",
    "zhTitle": "在线协作白板 – 免注册无限画布 | WebIDE"
  },
  "pdfeditor": {
    "enKw": "online pdf editor free, sign pdf online, acrobat alternative",
    "zhKw": "在线PDF编辑器, PDF签名整理",
    "enTitle": "Free Online PDF Editor – Edit, Sign & Organize PDFs | WebIDE",
    "zhTitle": "在线PDF编辑器 – 免费编辑签名整理PDF | WebIDE"
  },
  "notes": {
    "enKw": "online notebook free, note taking app, onenote evernote alternative",
    "zhKw": "在线笔记本, 云笔记网页版",
    "enTitle": "Free Online Notebook & Note-Taking App in Browser | WebIDE",
    "zhTitle": "在线笔记本与云笔记 – 免费OneNote替代 | WebIDE"
  },
  "records": {
    "enKw": "online relational database, airtable alternative free, nocode table",
    "zhKw": "在线多维表格, Airtable免费替代",
    "enTitle": "Free Online Relational Database & Airtable Alternative | WebIDE",
    "zhTitle": "在线多维表格与轻量数据库 – 免费Airtable替代 | WebIDE"
  },
  "sitebuilder": {
    "enKw": "ai website builder free, ai app builder, lovable v0 alternative",
    "zhKw": "AI在线建站, AI网页生成器",
    "enTitle": "Free AI Website & App Builder Online in Browser | WebIDE",
    "zhTitle": "AI在线建站与应用生成器 – 免费网页生成 | WebIDE"
  },
  "meetings": {
    "enKw": "free video meetings browser, zoom alternative no download",
    "zhKw": "在线视频会议, 免安装网页会议",
    "enTitle": "Free Online Video Meetings in Your Browser | WebIDE",
    "zhTitle": "在线视频会议 – 浏览器免安装开会 | WebIDE"
  },
  "teamchat": {
    "enKw": "free team chat app, slack alternative open source",
    "zhKw": "在线团队聊天, Slack免费替代",
    "enTitle": "Free Online Team Chat with Channels & Calls | WebIDE",
    "zhTitle": "在线团队频道聊天 – 免费Slack替代 | WebIDE"
  },
  "email": {
    "enKw": "free browser email client, webmail gmail outlook alternative",
    "zhKw": "在线邮箱客户端, 网页邮件",
    "enTitle": "Free Online Email Client in Your Browser | WebIDE",
    "zhTitle": "在线浏览器邮箱客户端 – 免费Web邮件 | WebIDE"
  },
  "contacts": {
    "enKw": "online contacts manager, cloud address book browser",
    "zhKw": "在线通讯录, 云端地址簿",
    "enTitle": "Free Online Contacts & Address Book Manager | WebIDE",
    "zhTitle": "在线通讯录与联系人管理 – 免费地址簿 | WebIDE"
  },
  "webcal": {
    "enKw": "online calendar free, web schedule planner, google calendar alternative",
    "zhKw": "在线日程日历, 云日历网页版",
    "enTitle": "Free Online Calendar & Schedule Planner in Browser | WebIDE",
    "zhTitle": "在线日程日历与计划表 – 免费云日历 | WebIDE"
  },
  "signatures": {
    "enKw": "free esignature online, sign contract pdf, docusign alternative",
    "zhKw": "在线电子签名, 合同PDF签署",
    "enTitle": "Free Online eSignature Tool – Sign PDFs & Contracts | WebIDE",
    "zhTitle": "在线电子签名工具 – 免费签署PDF合同 | WebIDE"
  },
  "photostudio": {
    "enKw": "online photo editor free, photoshop alternative browser",
    "zhKw": "在线PS修图, 浏览器Photoshop替代",
    "enTitle": "Free Online Photo Editor – Photoshop Alternative in Browser | WebIDE",
    "zhTitle": "在线PS修图工具 – 免费浏览器Photoshop替代 | WebIDE"
  },
  "videostudio": {
    "enKw": "online video editor browser, capcut premiere alternative free",
    "zhKw": "在线视频剪辑, 浏览器免费剪辑",
    "enTitle": "Free Online Video Editor in Browser – CapCut Alternative | WebIDE",
    "zhTitle": "在线视频剪辑工具 – 浏览器免费剪辑导出 | WebIDE"
  },
  "vectorstudio": {
    "enKw": "online vector graphics editor, svg editor illustrator alternative",
    "zhKw": "在线矢量绘图, SVG编辑器",
    "enTitle": "Free Online Vector Graphics & SVG Editor | WebIDE",
    "zhTitle": "在线矢量图形与SVG编辑器 – 免费Illustrator替代 | WebIDE"
  },
  "audiostudio": {
    "enKw": "online audio editor free, waveform editor audition alternative",
    "zhKw": "在线音频编辑, 波形编辑器",
    "enTitle": "Free Online Audio & Waveform Editor in Browser | WebIDE",
    "zhTitle": "在线音频波形编辑器 – 免费Audition替代 | WebIDE"
  },
  "musicstudio": {
    "enKw": "online daw free, beat maker browser, fl studio alternative",
    "zhKw": "在线DAW编曲, 网页音乐制作",
    "enTitle": "Free Online DAW & Beat Maker – Music Studio in Browser | WebIDE",
    "zhTitle": "在线DAW音乐制作与编曲 – 免费FL Studio替代 | WebIDE"
  },
  "studio3d": {
    "enKw": "online 3d modeling software, animation studio browser, sketchup alternative",
    "zhKw": "在线3D建模, 三维动画设计网页",
    "enTitle": "Free Online 3D Modeling & Animation Studio in Browser | WebIDE",
    "zhTitle": "在线3D建模与动画工具 – 浏览器三维设计 | WebIDE"
  },
  "cad": {
    "enKw": "online 2d cad editor, dwg viewer editor, autocad alternative free",
    "zhKw": "在线CAD制图, DWG编辑网页版",
    "enTitle": "Free Online 2D CAD & DWG Editor in Browser | WebIDE",
    "zhTitle": "在线2D CAD与DWG制图 – 免费AutoCAD替代 | WebIDE"
  },
  "parametric": {
    "enKw": "online parametric 3d cad, solidworks fusion alternative browser",
    "zhKw": "在线参数化3D CAD, SolidWorks替代",
    "enTitle": "Free Online Parametric 3D CAD in Browser | WebIDE",
    "zhTitle": "在线参数化3D CAD建模 – 免费SolidWorks替代 | WebIDE"
  },
  "circuits": {
    "enKw": "online circuit designer, pcb schematic eda, altium eagle alternative",
    "zhKw": "在线电路设计, PCB原理图工具",
    "enTitle": "Free Online Circuit & PCB Schematic Designer | WebIDE",
    "zhTitle": "在线电路原理图与PCB设计 – 免费EDA工具 | WebIDE"
  },
  "buildingdesign": {
    "enKw": "online bim architecture software, revit archicad alternative",
    "zhKw": "在线建筑设计, BIM设计网页版",
    "enTitle": "Free Online Architecture & BIM Building Design Tool | WebIDE",
    "zhTitle": "在线建筑与BIM设计工具 – 免费Revit替代 | WebIDE"
  },
  "accounting": {
    "enKw": "free online accounting software, quickbooks xero alternative",
    "zhKw": "在线财务记账, 企业总账软件",
    "enTitle": "Free Online Accounting & Bookkeeping Software | WebIDE",
    "zhTitle": "在线财务记账与总账管理 – 免费QuickBooks替代 | WebIDE"
  },
  "invoicing": {
    "enKw": "free online invoice generator, estimates billing freshbooks alternative",
    "zhKw": "在线发票生成, 报价单管理",
    "enTitle": "Free Online Invoice & Estimate Generator | WebIDE",
    "zhTitle": "在线发票与报价单生成 – 免费开票工具 | WebIDE"
  },
  "captable": {
    "enKw": "free cap table software, startup equity carta alternative",
    "zhKw": "在线股权表, 初创公司股权管理",
    "enTitle": "Free Online Cap Table Software for Startups | WebIDE",
    "zhTitle": "在线股权结构表管理 – 免费Carta替代 | WebIDE"
  },
  "crm": {
    "enKw": "free online sales crm, salesforce hubspot alternative",
    "zhKw": "在线销售CRM, 客户关系管理",
    "enTitle": "Free Online Sales CRM & Pipeline Manager | WebIDE",
    "zhTitle": "在线销售CRM与客户管理 – 免费Salesforce替代 | WebIDE"
  },
  "helpdesk": {
    "enKw": "free help desk software, ticketing system zendesk alternative",
    "zhKw": "在线客服工单, 支持系统Zendesk替代",
    "enTitle": "Free Online Help Desk & Support Ticketing System | WebIDE",
    "zhTitle": "在线客服工单与支持系统 – 免费Zendesk替代 | WebIDE"
  },
  "contracts": {
    "enKw": "online contract manager, clm software contractsafe alternative",
    "zhKw": "在线合同管理, 合同生命周期CLM",
    "enTitle": "Free Online Contract Manager & CLM Software | WebIDE",
    "zhTitle": "在线合同管理与归档系统 – 免费CLM工具 | WebIDE"
  },
  "pos": {
    "enKw": "free online pos system, point of sale square alternative",
    "zhKw": "在线POS收银系统, 门店零售收银",
    "enTitle": "Free Online Point of Sale (POS) Checkout System | WebIDE",
    "zhTitle": "在线门店收银POS系统 – 免费零售收银台 | WebIDE"
  },
  "inventory": {
    "enKw": "free inventory management software, stock tracker zoho alternative",
    "zhKw": "在线库存管理, 进销存仓库系统",
    "enTitle": "Free Online Inventory & Stock Management Software | WebIDE",
    "zhTitle": "在线库存与进销存管理 – 免费仓库SKU工具 | WebIDE"
  },
  "hiring": {
    "enKw": "free applicant tracking system, ats hiring greenhouse alternative",
    "zhKw": "在线招聘系统ATS, 候选人追踪",
    "enTitle": "Free Online Hiring & Applicant Tracking System (ATS) | WebIDE",
    "zhTitle": "在线招聘与候选人管理ATS – 免费招聘系统 | WebIDE"
  },
  "shifts": {
    "enKw": "free employee shift scheduling, team roster deputy alternative",
    "zhKw": "在线排班管理, 团队考勤排班",
    "enTitle": "Free Online Employee Shift Scheduling & Roster Tool | WebIDE",
    "zhTitle": "在线团队排班与考勤管理 – 免费排班工具 | WebIDE"
  },
  "childcare": {
    "enKw": "childcare management software, daycare app brightwheel alternative",
    "zhKw": "托育园务管理, 幼教日常管理",
    "enTitle": "Free Online Childcare & Daycare Management App | WebIDE",
    "zhTitle": "在线托育与幼教园务管理 – 免费园所工具 | WebIDE"
  },
  "legal": {
    "enKw": "legal practice management software, case manager clio alternative",
    "zhKw": "律所案件管理, 法务管理Clio替代",
    "enTitle": "Free Online Legal Practice & Case Management Tool | WebIDE",
    "zhTitle": "在线律所案件与法务管理 – 免费Clio替代 | WebIDE"
  },
  "fleet": {
    "enKw": "fleet maintenance software, vehicle tracker fleetio alternative",
    "zhKw": "车队维保管理, 车辆调度系统",
    "enTitle": "Free Online Fleet Maintenance & Vehicle Tracker | WebIDE",
    "zhTitle": "在线车队维保与车辆调度管理 – 免费车队工具 | WebIDE"
  },
  "chess": {
    "enKw": "play chess online free, chess vs computer, online chess clock",
    "zhKw": "在线国际象棋, 免费人机象棋对战",
    "enTitle": "Play Chess Online Free – vs Computer or Friend | WebIDE",
    "zhTitle": "在线国际象棋 – 免费人机与好友联机对弈 | WebIDE"
  },
  "backgammon": {
    "enKw": "play backgammon online free, backgammon vs computer",
    "zhKw": "在线西洋双陆棋, 双陆棋网页版",
    "enTitle": "Play Backgammon Online Free – vs Computer or Friend | WebIDE",
    "zhTitle": "在线西洋双陆棋 – 免费人机与联机对战 | WebIDE"
  },
  "checkers": {
    "enKw": "play checkers online free, american checkers browser",
    "zhKw": "在线美式跳棋, 西洋跳棋游戏",
    "enTitle": "Play Checkers Online Free – American Checkers in Browser | WebIDE",
    "zhTitle": "在线美式西洋跳棋 – 免费人机与好友对战 | WebIDE"
  },
  "solitaire": {
    "enKw": "play solitaire online free, klondike spider solitaire",
    "zhKw": "在线纸牌接龙, 蜘蛛纸牌网页版",
    "enTitle": "Play Solitaire Online Free – Klondike & Spider Cards | WebIDE",
    "zhTitle": "在线纸牌接龙 – 免费Klondike与蜘蛛纸牌 | WebIDE"
  },
  "sudoku": {
    "enKw": "play sudoku online free, daily sudoku hints",
    "zhKw": "在线数独游戏, 每日数独谜题",
    "enTitle": "Play Sudoku Online Free – Daily Puzzles & Logic Hints | WebIDE",
    "zhTitle": "在线数独游戏 – 四档难度与每日谜题 | WebIDE"
  }
};
// Legacy/alias subdomains that 301 to the canonical tool subdomain.
const TOOL_ALIASES = { androidtools: 'android' };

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
        seo: TOOL_SEO[id] || null,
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
  { id: 'office', en: 'Office & Collaboration', zh: '在线办公与协作' },
  { id: 'creative', en: 'Creative & Engineering', zh: '创意设计与工程' },
  { id: 'business', en: 'Finance & Business', zh: '财务与商业' },
  { id: 'games', en: 'Browser Games', zh: '在线游戏' },
];

function toolSchemaCategory(cat) {
  if (cat === 'games') return 'GameApplication';
  if (cat === 'creative') return 'DesignApplication';
  if (cat === 'office' || cat === 'business') return 'BusinessApplication';
  if (cat === 'extra' || cat === 'media') return 'UtilitiesApplication';
  return 'DeveloperApplication';
}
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
          : t.tier === 'E'
            ? 'Open-Source Web App (HeyPuter/everything via *.puter.com in isolated credentialless iframe; zero access to WebIDE workspace/tokens)'
            : '100% Browser-Local';
        const io = t.textIO ? ' | Editor I/O: Read / Write' : '';
        sections.push(`- **${t.en} (${t.zh})** — ${href}\n  - Summary: ${t.descEn}. ${t.descZh}.\n  - Runtime: ${runtime}${io}`);
      }
    }
    sections.push('');
  }
  if (!full) return sections.join('\n').trim();

  const localCount = TOOL_LIST.filter(t => t.tier === 'A').length;
  const webAppCount = TOOL_LIST.filter(t => t.tier === 'E').length;
  const sysCount = TOOL_LIST.filter(t => t.tier === 'B').length;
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
    '- Storage & privacy model: All workspaces, directory handles, and snapshots live strictly in browser storage (`IndexedDB` + `OPFS` + `File System Access API`). The stateless Node.js server (`bridge.mjs`) stores zero user files and spawns zero server-side shells.',
    `- Built-in Developer Toolbox: ${TOOL_LIST.length} tools total (${localCount} pure browser-local tools + ${webAppCount} HeyPuter/everything open-source online web apps + ${sysCount} optional local Companion-backed system/SSH tools).`,
    '- Self-hosted core dependencies: Monaco Editor 0.52.2, xterm.js 5.5.0, Prettier 3.3.3, markdown-it 14.1.0.',
    '- Git & repository support: Local folders (File System Access API or drag-and-drop), public GitHub ZIP clone, private GitHub via browser-direct PAT (`sessionStorage` only), self-hosted GitLab via browser-direct `/api/v4` (`read_api` token in `sessionStorage` only).',
    '- Extensions: VS Code Marketplace / Open VSX extensions are temporarily disabled for privacy hardening (zero third-party extension code execution).',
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
    `- **How do per-tool subdomains work?** Visit \`<id>.${toolBase || 'localhost'}\` (e.g. \`json.${toolBase || 'localhost'}\`, \`spreadsheet.${toolBase || 'localhost'}\`, or \`ssh.${toolBase || 'localhost'}\`) to launch that specific tool directly.`,
    `- **How are the ${webAppCount} HeyPuter/everything online apps isolated?** They run inside sandboxed, \`credentialless\` cross-origin iframes (\`*.puter.com\`) with \`referrerpolicy="no-referrer"\` and no \`allow-top-navigation\`, so they cannot read WebIDE's local workspace, cookies, or tokens. Each also includes a one-click standalone launch button.`,
    '- **Do Word, Excel, PowerPoint, and PDF viewers upload documents?** No. `wordview`, `excelview`, `pptview`, and `pdfview` parse and render files locally in the browser.',
    '- **How do Web SSH and System Operations work?** They connect directly from your browser over loopback (`127.0.0.1`) to the optional local Companion you run on your own machine with `--enable-ssh` or `--enable-sys-tools`.',
    '',
    `## Complete Developer Toolbox (${TOOL_LIST.length} Subdomain Tools)`,
    '',
    sections.join('\n').trim(),
    '',
    '## Links',
    `- GitHub Repository: https://github.com/joinnymike-gif/webCoder`,
    `- Upstream Online Apps: https://github.com/HeyPuter/everything`,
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
        applicationCategory: toolSchemaCategory(t.cat),
        operatingSystem: 'Any (modern web browser)',
        isAccessibleForFree: true,
      },
    })),
  });
}

function buildToolSubdomainJsonLd(tool, origin, mainOrigin) {
  const catMeta = TOOL_CATS.find(c => c.id === tool.cat) || TOOL_CATS[0];
  const isSys = tool.tier === 'B';
  const isWebApp = tool.tier === 'E';
  const privacyAnswer = isSys
    ? `${tool.en} (${tool.zh}) connects from your browser only to your own loopback Companion process (--enable-sys-tools${tool.id === 'ssh' ? ' or --enable-ssh' : ''}); the WebIDE server stores and executes nothing.`
    : isWebApp
      ? `${tool.en} (${tool.zh}) embeds the open-source HeyPuter/everything browser app (*.puter.com) inside an isolated credentialless cross-origin iframe with referrerpolicy="no-referrer". It cannot access WebIDE's local workspace, cookies, or tokens, and supports one-click standalone launch.`
      : `${tool.en} (${tool.zh}) runs 100% locally in your browser with zero file uploads or server storage.`;
  const sameAs = isWebApp
    ? ['https://github.com/joinnymike-gif/webCoder', 'https://github.com/HeyPuter/everything']
    : ['https://github.com/joinnymike-gif/webCoder'];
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
        applicationCategory: toolSchemaCategory(tool.cat),
        applicationSubCategory: catMeta.en,
        operatingSystem: 'Any (modern web browser)',
        inLanguage: ['en', 'zh-Hans'],
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        isPartOf: { '@type': 'WebApplication', '@id': `${mainOrigin}/#app`, name: 'WebIDE', url: `${mainOrigin}/` },
        sameAs,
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
  const isWebApp = tool.tier === 'E';
  const privacy = tool.tier === 'B'
    ? `Requires optional local Companion running on your machine (${tool.id === 'ssh' ? '--enable-ssh or --enable-sys-tools' : '--enable-sys-tools'}); zero cloud relays or server execution.`
    : isWebApp
      ? 'Embeds the open-source HeyPuter/everything web app (*.puter.com) in an isolated credentialless iframe with referrerpolicy="no-referrer" and zero access to WebIDE workspaces or tokens.'
      : 'Runs 100% locally in your browser with zero file uploads or server storage.';
  const upstreamLink = isWebApp ? ' · <a href="https://github.com/HeyPuter/everything" rel="noopener">HeyPuter/everything</a>' : '';
  return `<noscript><main><h1>${escHtml(tool.en)} · ${escHtml(tool.zh)} — WebIDE</h1><p>${escHtml(tool.descEn)}. ${escHtml(tool.descZh)}.</p><p>Category: ${escHtml(catMeta.en)} (${escHtml(catMeta.zh)}). ${escHtml(privacy)} JavaScript is required to run the interactive tool.</p><p><a href="${escHtml(mainOrigin)}/">Open WebIDE</a> · <a href="${escHtml(mainOrigin)}/en">All ${TOOL_LIST.length} Tools (EN)</a> · <a href="${escHtml(mainOrigin)}/zh">全部 ${TOOL_LIST.length} 款工具（中文）</a> · <a href="${escHtml(mainOrigin)}/llms.txt">llms.txt</a> · <a href="${escHtml(mainOrigin)}/llms-full.txt">llms-full.txt</a>${upstreamLink}</p>${sibLinks ? `<p>Related tools: ${sibLinks}</p>` : ''}</main></noscript>`;
}


const SEO_SECTION_STYLE = `<style>
html,body{overflow:auto!important;height:auto!important}
#app{height:100dvh}
.seo-static{max-width:880px;margin:0 auto;padding:48px 20px 64px;color:#c9c9d6;font:15px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.seo-static h1{font-size:28px;line-height:1.25;color:#fff;margin:0 0 12px}
.seo-static h2{font-size:20px;color:#fff;margin:32px 0 10px}
.seo-static h3{font-size:16px;color:#fff;margin:24px 0 8px}
.seo-static p{margin:0 0 12px}
.seo-static ul{margin:0 0 12px;padding-left:20px}
.seo-static a{color:#38bdf8}
.seo-static .seo-tools{columns:2;column-gap:32px;padding-left:18px}
@media(max-width:640px){.seo-static .seo-tools{columns:1}}
</style>`;

function toolSeoTitle(tool) {
  return tool.seo?.enTitle || `${tool.en} · ${tool.zh} — WebIDE`;
}
function toolSeoDesc(tool) {
  const privacyEn = tool.tier === 'B'
    ? 'Works with the optional local Companion on your own machine; nothing is stored on the server.'
    : tool.tier === 'E'
      ? 'Embeds the open-source HeyPuter/everything web app (*.puter.com) in an isolated credentialless iframe with zero access to WebIDE workspaces or tokens.'
      : 'Free, no sign-up, runs locally in your browser — files never leave your device.';
  const privacyZh = tool.tier === 'B'
    ? '需配合本机 Companion 使用，服务端不存储任何数据。'
    : tool.tier === 'E'
      ? '通过独立 credentialless 跨源 iframe 隔离嵌入 HeyPuter/everything 开源在线应用，无法访问 WebIDE 本地工作区或令牌。'
      : '免费免注册，浏览器本地运行，数据不上传。';
  return `${tool.descEn}. ${privacyEn} ${tool.zh}：${tool.descZh}。${privacyZh}`;
}

function buildToolSeoSectionHtml(tool, origin, mainOrigin, toolBase) {
  const catMeta = TOOL_CATS.find(c => c.id === tool.cat) || TOOL_CATS[0];
  const siblings = TOOL_LIST.filter(t => t.cat === tool.cat && t.id !== tool.id).slice(0, 6);
  const sibLinks = siblings.map(s => `<li><a href="${escHtml(buildToolHref(s, origin, toolBase))}">${escHtml(s.seo?.enTitle?.replace(/ \| WebIDE$/, '') || s.en)} · ${escHtml(s.zh)}</a></li>`).join('');
  const companion = tool.tier === 'B';
  const webApp = tool.tier === 'E';
  const howEn = companion
    ? `Run the optional local Companion on your own computer (${tool.id === 'ssh' ? '--enable-ssh or --enable-sys-tools' : '--enable-sys-tools'}), then open this page — the browser talks only to your loopback Companion, never to a cloud relay.`
    : webApp
      ? 'Open this page to launch the embedded HeyPuter/everything app (*.puter.com) inside an isolated credentialless iframe (referrerpolicy="no-referrer", no allow-top-navigation), or click Open Standalone to run it in its own tab.'
      : 'Open this page and start using the tool above — no installation, no account, and no upload. Your input is processed entirely in this browser tab.';
  const howZh = companion
    ? `先在本机运行可选的 Companion 组件（${tool.id === 'ssh' ? '--enable-ssh 或 --enable-sys-tools' : '--enable-sys-tools'}），再打开本页使用；浏览器只与本机 Companion 通信，不经过任何云端中转。`
    : webApp
      ? '打开本页即可在隔离的 credentialless 跨源 iframe 中使用 HeyPuter/everything 开源在线应用（禁用顶层跳转且不发送来源信息），也可点击「独立窗口」在新标签页打开。'
      : '打开本页即可直接使用上方工具，无需安装、无需注册、无需上传文件，全部处理都在当前浏览器标签页内完成。';
  const summaryEn = companion
    ? 'It connects only to the optional local Companion on your own machine; the WebIDE server stores and executes nothing.'
    : webApp
      ? 'It embeds the open-source HeyPuter/everything web app (*.puter.com) in an isolated credentialless cross-origin iframe with zero access to WebIDE workspaces, cookies, or tokens.'
      : 'It is free, requires no sign-up, and runs 100% locally in your browser, so your files and input never leave your device.';
  const summaryZh = companion
    ? '通过本机 Companion 在本地运行，服务端零存储、零执行。'
    : webApp
      ? '通过独立 credentialless 跨源 iframe 隔离嵌入开源 HeyPuter/everything 在线应用，无法读取 WebIDE 工作区、Cookie 或令牌。'
      : '免费免注册，纯浏览器本地运行，数据不上传、不保存。';
  const privacyFaqEn = companion
    ? 'No cloud server is involved: this tool talks only to the local Companion process you run on your own machine.'
    : webApp
      ? 'WebIDE itself stores zero files and isolates the embedded *.puter.com iframe with credentialless, referrerpolicy="no-referrer", and no allow-top-navigation so it cannot access your IDE workspace or tokens.'
      : 'No. Everything runs locally in your browser; the WebIDE server stores zero user files.';
  const upstreamLink = webApp ? ' · <a href="https://github.com/HeyPuter/everything" rel="noopener">HeyPuter/everything</a>' : '';
  return `${SEO_SECTION_STYLE}<section class="seo-static" aria-label="About ${escHtml(tool.en)}">
<h1>${escHtml(toolSeoTitle(tool).replace(/ \| WebIDE$/, ''))}</h1>
<p><strong>${escHtml(tool.en)}</strong> (${escHtml(tool.zh)}) — ${escHtml(tool.descEn)}. ${escHtml(tool.descZh)}。${summaryEn}</p>
<p lang="zh-Hans">${escHtml(tool.zh)}：${escHtml(tool.descZh)}。${summaryZh}关键词：${escHtml(tool.seo?.zhKw || tool.zh)}。</p>
<h2>How to use ${escHtml(tool.en)} · 如何使用</h2>
<p>${escHtml(howEn)}</p>
<p lang="zh-Hans">${escHtml(howZh)}</p>
<h2>Frequently asked questions · 常见问题</h2>
<h3>Is ${escHtml(tool.en)} free?</h3>
<p>Yes. ${escHtml(tool.en)} is part of WebIDE, a free and open-source browser IDE with ${TOOL_LIST.length} browser tools. There is no account, sign-up or paid tier. 完全免费，无需注册。</p>
<h3>Is my data uploaded to a server?</h3>
<p>${privacyFaqEn} 数据不上传 WebIDE 服务端。</p>
<h3>What else can WebIDE do?</h3>
<p>WebIDE is a VS Code-style online code editor: open local folders, browse GitHub/GitLab repositories, and use ${TOOL_LIST.length} built-in tools across dev, office, creative/CAD, business, and games, each on its own subdomain. <a href="${escHtml(mainOrigin)}/en">All ${TOOL_LIST.length} tools (English)</a> · <a href="${escHtml(mainOrigin)}/zh" lang="zh-Hans">全部 ${TOOL_LIST.length} 款工具（中文）</a> · <a href="${escHtml(mainOrigin)}/">Open WebIDE</a></p>
<h2>Related tools · 相关工具</h2>
<ul>${sibLinks}</ul>
<p>Category: ${escHtml(catMeta.en)} (${escHtml(catMeta.zh)}) · <a href="${escHtml(mainOrigin)}/llms.txt">llms.txt</a> · <a href="https://github.com/joinnymike-gif/webCoder" rel="noopener">GitHub</a>${upstreamLink}</p>
</section>`;
}

function buildRootSeoSectionHtml(origin, toolBase) {
  const groups = TOOL_CATS.map(cat => {
    const items = TOOL_LIST.filter(t => t.cat === cat.id);
    if (!items.length) return '';
    const links = items.map(t => `<li><a href="${escHtml(buildToolHref(t, origin, toolBase))}">${escHtml(t.seo?.enTitle?.replace(/ \| WebIDE$/, '') || t.en)} · ${escHtml(t.zh)}</a></li>`).join('');
    return `<h3>${escHtml(cat.en)} · ${escHtml(cat.zh)} (${items.length})</h3><ul class="seo-tools">${links}</ul>`;
  }).join('');
  return `${SEO_SECTION_STYLE}<section class="seo-static" aria-label="About WebIDE">
<h2>Free Online Code Editor &amp; ${TOOL_LIST.length} Browser Tools</h2>
<p><strong>WebIDE</strong> is a free, private, VS Code-style online code editor that runs entirely in your browser — no install and no sign-up. Open a local folder, browse any public GitHub or self-hosted GitLab repository with the Monaco editor, and use ${TOOL_LIST.length} built-in tools across developer utilities, office &amp; collaboration (Excel, Word, PowerPoint, Whiteboard), creative &amp; CAD (Photoshop, Video Studio, 3D, CAD), business apps (CRM, Accounting, Inventory), browser games (Chess, Sudoku, Solitaire), and Web SSH — each on its own subdomain. All IDE files stay in your browser; the server stores nothing.</p>
<p lang="zh-Hans"><strong>WebIDE</strong> 是免费、隐私优先的在线代码编辑器：浏览器里打开本地文件夹与 GitHub/GitLab 仓库，VS Code 风格界面与 Monaco 编辑器，内置 ${TOOL_LIST.length} 款独立子域名工具（开发、效率与 AI、文件与媒体、系统运维与模拟器、在线办公与协作、创意设计与工程、财务与商业、在线游戏），免安装、免注册、IDE 文件不上传。</p>
<p><a href="${escHtml(origin)}/en">English guide &amp; all ${TOOL_LIST.length} tools</a> · <a href="${escHtml(origin)}/zh" lang="zh-Hans">中文介绍与全部工具</a> · <a href="https://github.com/joinnymike-gif/webCoder" rel="noopener">GitHub</a> · <a href="https://github.com/HeyPuter/everything" rel="noopener">HeyPuter/everything</a></p>
<h2>Developer &amp; Productivity Toolbox · 工具箱目录</h2>
${groups}
</section>`;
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
        const toolTitle = toolSeoTitle(t);
        const toolDesc = toolSeoDesc(t);
        const toolKw = [t.seo?.enKw, t.seo?.zhKw, t.en, t.zh, ...(t.kw || '').split(/\s+/).filter(Boolean), 'WebIDE', 'online tool', 'browser tool'].filter(Boolean).join(', ');
        const safeTitle = escHtml(toolTitle);
        const safeDesc = escHtml(toolDesc);
        const safeKw = escHtml(toolKw);
        const safeMain = escHtml(mainOrigin);
        text = text
          .replace(/<title>[\s\S]*?<\/title>/, `<title>${safeTitle}</title>`)
          .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${safeDesc}">`)
          .replace(/<meta name="keywords" content="[^"]*">/, `<meta name="keywords" content="${safeKw}">`)
          .replace(/<link rel="alternate" hreflang="en" href="[^"]*">/, `<link rel="alternate" hreflang="en" href="${escHtml(origin)}/">`)
          .replace(/<link rel="alternate" hreflang="zh-Hans" href="[^"]*">/, `<link rel="alternate" hreflang="zh-Hans" href="${escHtml(origin)}/">`)
          .replace(/<link rel="alternate" hreflang="x-default" href="[^"]*">/, `<link rel="alternate" hreflang="x-default" href="${escHtml(origin)}/">`)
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
    if (isIdx) {
      const seoSection = toolHit
        ? buildToolSeoSectionHtml(toolHit.tool, origin, mainOrigin, toolBase)
        : buildRootSeoSectionHtml(origin, toolBase);
      text = text.replace('</body>', `${seoSection}\n</body>`);
    }
    for (const [a, v] of assets) text = text.replaceAll(`"/${a}"`, `"/${a}?v=${v}"`);
    const raw = Buffer.from(text);
    c = { stamp, raw, gz: zlib.gzipSync(raw, { level: 6 }) };
    if (pageCache.size > 512) pageCache.clear(); // ponytail: bounded by allowlisted hosts + 98 tools; LRU if `*` hosts get busy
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
    if (pageCache.size > 512) pageCache.clear();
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
function sitemapLastmod() {
  try {
    const files = ['web/index.html', 'site/en.html', 'site/zh.html', 'web/tools/manifest.js', 'bridge.mjs'];
    const newest = Math.max(...files.map(f => fs.statSync(path.join(ROOT, f)).mtimeMs));
    return new Date(newest).toISOString().slice(0, 10);
  } catch { return new Date().toISOString().slice(0, 10); }
}
function sitemapXml(origin, toolHit = null, toolBase = '') {
  const lastmod = `<lastmod>${sitemapLastmod()}</lastmod>`;
  if (toolHit) {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + `<url><loc>${origin}/</loc>${lastmod}</url>\n</urlset>\n`;
  }
  const alt = ['<xhtml:link rel="alternate" hreflang="en" href="' + origin + '/en"/>',
    '<xhtml:link rel="alternate" hreflang="zh-Hans" href="' + origin + '/zh"/>',
    '<xhtml:link rel="alternate" hreflang="x-default" href="' + origin + '/en"/>'].join('');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
    + [
      ...SITEMAP_PATHS.map(p => `<url><loc>${origin}${p}</loc>${lastmod}${p === '/' ? '' : alt}</url>`),
      ...(toolBase ? TOOL_LIST.map(t => `<url><loc>${buildToolHref(t, origin, toolBase)}</loc>${lastmod}</url>`) : []),
    ].join('\n')
    + '\n</urlset>\n';
}

// ---------- static app assets (split frontend + self-hosted vendor tree) ----------
// web/index.html is now a thin shell; the app ships as /app.css + /app.js, and every
// third-party dependency is vendored under /vendor/ (pinned, see web/vendor/VERSIONS.txt)
// instead of CDN-loaded. The extension host (/ext-host.*) is temporarily disabled.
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
  return p === '/app.js' || p === '/app.css'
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
  const canonicalSub = TOOL_ALIASES[sub] || sub;
  const tool = TOOL_BY_SUB.get(canonicalSub);
  if (!tool) return null;
  if (TOOL_DOMAINS.has(base) || PUBLIC_HOSTS.has('*')) {
    return { tool, baseDomain: base, aliasFrom: canonicalSub !== sub ? sub : '' };
  }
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

    // Legacy alias subdomains (e.g. androidtools.*) 301 to the canonical tool subdomain.
    if (toolHit?.aliasFrom && (req.method === 'GET' || req.method === 'HEAD')) {
      const u0 = new URL(origin0);
      const port = u0.port ? ':' + u0.port : '';
      return reply(res, 301, '', 'text/plain; charset=utf-8', {
        ...indexHdr,
        location: `${u0.protocol}//${toolHit.tool.sub}.${toolHit.baseDomain}${port}${p}${u.search}`,
        'cache-control': 'public, max-age=3600',
      });
    }
    // Canonical landing URLs have no trailing slash: /en/ and /zh/ 301 to /en and /zh
    // (previously fell through to the auth check and returned 401 unauthorized).
    if ((p === '/en/' || p === '/zh/') && (req.method === 'GET' || req.method === 'HEAD')) {
      return reply(res, 301, '', 'text/plain; charset=utf-8', {
        ...indexHdr,
        location: origin0 + p.slice(0, -1) + u.search,
        'cache-control': 'public, max-age=3600',
      });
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

    if (p === '/ext-host.html' || p === '/ext-host.js') return reply(res, 404, 'not found');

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
        ...(isSandbox && { 'cross-origin-embedder-policy': 'credentialless' }),
        ...(isSandboxHtml && { 'x-frame-options': 'SAMEORIGIN' }),
        'content-security-policy': isSandboxHtml ? sandboxCsp : appCsp,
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
