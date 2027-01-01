/* WebIDE Developer Toolbox — Manifest & Home Landing Row (98 tools: 41 Tier A + 48 Tier E + 9 Tier B) */
(function () {
  'use strict';

  const USAGE_KEY = 'webide.toolbox.usage.v1';
  const DEFAULT_TOP5 = ['json', 'encoder', 'regex', 'timestamp', 'jwt'];

  const CATEGORIES = [
    { id: 'all', zh: '全部', en: 'All' },
    { id: 'dev', zh: '开发', en: 'Dev' },
    { id: 'extra', zh: '效率与 AI', en: 'Productivity & AI' },
    { id: 'media', zh: '文件与媒体', en: 'Files & Media' },
    { id: 'sys', zh: '系统运维与模拟器', en: 'System & Emulators' },
    { id: 'office', zh: '在线办公与协作', en: 'Office & Collaboration' },
    { id: 'creative', zh: '创意设计与工程', en: 'Creative & Engineering' },
    { id: 'business', zh: '财务与商业', en: 'Finance & Business' },
    { id: 'games', zh: '在线游戏', en: 'Browser Games' },
  ];

  const TOOLS = [
    // --- Tier A: 21 Dev Micro-Tools ---
    { id: 'json', cat: 'dev', tier: 'A', icon: '{}', color: '#00c7be', textIO: true,
      zh: 'JSON 工具 & 模型', en: 'JSON & Models',
      descZh: '格式化、校验、排序与多语言模型生成', descEn: 'Format, validate, sort & generate models',
      kw: 'json format validate pretty minify swift typescript go python rust java' },
    { id: 'encoder', cat: 'dev', tier: 'A', icon: '⇄', color: '#38bdf8', textIO: true,
      zh: '编码转换', en: 'Text Encoder',
      descZh: 'Base64 / URL / Unicode / HTML / Hex', descEn: 'Base64, URL, Unicode, HTML & Hex',
      kw: 'base64 url unicode html hex decode encode' },
    { id: 'jwt', cat: 'dev', tier: 'A', icon: '🔑', color: '#a855f7', textIO: true,
      zh: 'JWT 解码验签', en: 'JWT Inspector',
      descZh: '解析 Header/Payload、过期时间与 HMAC 验签', descEn: 'Decode header/payload, expiry & HS256 verify',
      kw: 'jwt token header payload exp verify hs256' },
    { id: 'timestamp', cat: 'dev', tier: 'A', icon: '⏱', color: '#34d399', textIO: true,
      zh: '时间戳转换', en: 'Timestamp',
      descZh: '实时 Unix 秒/毫秒、ISO8601 与多时区对照', descEn: 'Live Unix s/ms, ISO8601 & timezones',
      kw: 'unix timestamp epoch date timezone utc iso' },
    { id: 'generator', cat: 'dev', tier: 'A', icon: '✦', color: '#f59e0b',
      zh: 'UUID & 强密码', en: 'UUID & Passwords',
      descZh: '批量 UUID v4、NanoID 与高熵密码生成', descEn: 'Batch UUID v4, NanoID & strong passwords',
      kw: 'uuid guid nanoid password random secret' },
    { id: 'hash', cat: 'dev', tier: 'A', icon: '#', color: '#6366f1', textIO: true,
      zh: 'Hash / 文件校验', en: 'Hash & Checksum',
      descZh: 'MD5 / CRC32 / SHA-1/256/512 与文件摘要比对', descEn: 'MD5, CRC32, SHA-256/512, HMAC & file hash',
      kw: 'md5 sha1 sha256 sha512 crc32 hmac checksum' },
    { id: 'regex', cat: 'dev', tier: 'A', icon: '.*', color: '#ec4899', textIO: true,
      zh: '正则测试器', en: 'Regex Tester',
      descZh: '实时高亮匹配、捕获组详情与替换预览', descEn: 'Live match highlight, groups & replace preview',
      kw: 'regex regexp pattern match group replace' },
    { id: 'diff', cat: 'dev', tier: 'A', icon: '±', color: '#3b82f6', textIO: true,
      zh: '文本对比 Diff', en: 'Text Diff',
      descZh: '逐行差异对比（支持切换 Monaco Diff 视图）', descEn: 'Line-by-line diff & Monaco Diff view',
      kw: 'diff compare merge patch' },
    { id: 'cron', cat: 'dev', tier: 'A', icon: '⏲', color: '#10b981',
      zh: 'Cron 表达式', en: 'Cron Parser',
      descZh: '语义解读与未来 10 次触发时间推演', descEn: 'Human-readable explain & next 10 runs',
      kw: 'cron schedule crontab trigger' },
    { id: 'numbase', cat: 'dev', tier: 'A', icon: '0x', color: '#06b6d4',
      zh: '进制转换 & 位运算', en: 'Number Base',
      descZh: '二/八/十/十六/36 进制 BigInt 与位运算', descEn: 'Bin/Oct/Dec/Hex/Base36 BigInt & bitwise',
      kw: 'binary octal decimal hex base36 bitwise xor' },
    { id: 'formatconv', cat: 'dev', tier: 'A', icon: '⇄', color: '#8b5cf6', textIO: true,
      zh: 'JSON↔YAML↔Props', en: 'Config Converter',
      descZh: 'JSON / YAML / Properties 双向格式互转', descEn: 'Convert JSON, YAML & Java Properties',
      kw: 'yaml yml json properties config convert' },
    { id: 'qrcode', cat: 'dev', tier: 'A', icon: '▦', color: '#22d3ee', textIO: true,
      zh: '二维码生成与解码', en: 'QR Code Lab',
      descZh: '离线生成 PNG/SVG 二维码与图像识别解码', descEn: 'Generate PNG/SVG QR codes & decode images',
      kw: 'qr qrcode barcode svg png decode' },
    { id: 'colorlab', cat: 'dev', tier: 'A', icon: '🎨', color: '#c084fc',
      zh: '取色 & 色阶对比度', en: 'Color & WCAG Lab',
      descZh: '屏幕吸管、Tailwind 色阶与 WCAG 对比度', descEn: 'EyeDropper, Tailwind shades & WCAG contrast',
      kw: 'color picker hex rgb hsl tailwind wcag contrast' },
    { id: 'textstat', cat: 'dev', tier: 'A', icon: 'Aa', color: '#fbbf24', textIO: true,
      zh: '文本统计 & 命名转换', en: 'Text & Case Lab',
      descZh: '字数字节统计、去重排序与驼峰/蛇形转换', descEn: 'Stats, dedupe/sort & camelCase/snake_case',
      kw: 'text count camelcase snakecase kebab sort dedupe' },
    { id: 'cidr', cat: 'dev', tier: 'A', icon: '🌐', color: '#60a5fa',
      zh: 'CIDR 子网计算', en: 'CIDR Subnet',
      descZh: 'IPv4 网段、掩码、广播与可用主机范围', descEn: 'IPv4 network, mask, broadcast & host range',
      kw: 'cidr subnet ip ipv4 netmask gateway' },
    { id: 'chmod', cat: 'dev', tier: 'A', icon: '🛡', color: '#34d399',
      zh: 'Unix 权限计算', en: 'Chmod Calc',
      descZh: '755 / rwxr-xr-x / setuid 交互式双向换算', descEn: 'Interactive octal 755 & symbolic rwxr-xr-x',
      kw: 'chmod unix permissions octal rwx' },
    { id: 'sql', cat: 'dev', tier: 'A', icon: 'DB', color: '#38bdf8', textIO: true,
      zh: 'SQL 格式化', en: 'SQL Formatter',
      descZh: '关键词大小写规范、缩进美化与语句压缩', descEn: 'Format, indent, uppercase & minify SQL',
      kw: 'sql format beautify minify select query' },
    { id: 'mockdata', cat: 'dev', tier: 'A', icon: '⚗', color: '#f472b6',
      zh: '测试假数据生成', en: 'Mock Data',
      descZh: '姓名/邮箱/手机号/合规身份证与 Luhn 卡号', descEn: 'Names, emails, valid CN ID & Luhn cards JSON/CSV',
      kw: 'mock fake data json csv luhn id' },
    { id: 'jsonpath', cat: 'dev', tier: 'A', icon: '$.', color: '#2dd4bf', textIO: true,
      zh: 'JSONPath 查询', en: 'JSONPath Query',
      descZh: '交互式 $.store..price 路径提取与过滤', descEn: 'Interactive JSONPath extraction & filtering',
      kw: 'jsonpath query filter extract' },
    { id: 'cert', cat: 'dev', tier: 'A', icon: '📜', color: '#fb923c', textIO: true,
      zh: 'SSL / PEM 证书解析', en: 'X.509 Cert Inspector',
      descZh: '本地解析 PEM 公钥、SAN 域名、有效期与指纹', descEn: 'Inspect PEM subject, SAN, expiry & SHA-256',
      kw: 'ssl tls x509 pem certificate san expiry' },

    // --- Tier A: 6 Productivity & AI Tools ---
    { id: 'snippets', cat: 'extra', tier: 'A', icon: '✂', color: '#facc15',
      zh: '常用代码片段', en: 'Snippets',
      descZh: 'Git / Docker / Shell 速查模板与自定义片段', descEn: 'Git, Docker, Shell templates & custom snippets',
      kw: 'snippets git docker shell curl template' },
    { id: 'scratchpad', cat: 'extra', tier: 'A', icon: '📝', color: '#f59e0b', textIO: true,
      zh: '灵感便签', en: 'Scratchpad',
      descZh: '7 色标签页、Markdown 预览、待办与行内算式', descEn: '7-tab notes, Markdown, todos & inline math',
      kw: 'notes scratchpad markdown todo math' },
    { id: 'focus', cat: 'extra', tier: 'A', icon: '🍅', color: '#f43f5e',
      zh: '番茄专注 & 计时', en: 'Focus Timer',
      descZh: '番茄钟 / 深度工作 / 正计时计圈与状态栏倒计时', descEn: 'Pomodoro, deep work, stopwatch & status timer',
      kw: 'pomodoro focus timer stopwatch' },
    { id: 'calendar', cat: 'extra', tier: 'A', icon: '📅', color: '#fb7185',
      zh: '极简农历日历', en: 'Mini Calendar',
      descZh: '6×7 周数月历、农历节日与本地日程会议直连', descEn: '6x7 weeks, Chinese lunar calendar & meetings',
      kw: 'calendar lunar schedule meeting zoom' },
    { id: 'ai', cat: 'extra', tier: 'A', icon: '✨', color: '#a855f7', textIO: true,
      zh: 'AI 智能助手', en: 'AI Workbench',
      descZh: '本机 Ollama / LM Studio 或 BYOK SSE 流式对话', descEn: 'Local Ollama / LM Studio or BYOK SSE chat',
      kw: 'ai llm ollama deepseek openai chat code' },
    { id: 'keepawake', cat: 'extra', tier: 'A', icon: '☕', color: '#fb923c',
      zh: '防休眠开关', en: 'Keep Awake',
      descZh: '基于 Screen Wake Lock 防止当前屏幕休眠', descEn: 'Screen Wake Lock with countdown timer',
      kw: 'wake lock keep awake sleep screen' },

    // --- Tier A: 10 Files & Media Tools ---
    { id: 'apiclient', cat: 'media', tier: 'A', icon: '🚀', color: '#3b82f6',
      zh: 'API 请求调试器', en: 'API Client',
      descZh: 'cURL 导入/生成、浏览直连或 Companion 无 CORS 代理', descEn: 'cURL import/export, fetch or Companion proxy',
      kw: 'api http rest curl fetch postman debug' },
    { id: 'imageopt', cat: 'media', tier: 'A', icon: '🖼', color: '#32ade6',
      zh: '图片压缩与转换', en: 'Image Optimizer',
      descZh: '批量缩放压图、PNG/JPEG/WebP 互转与打包下载', descEn: 'Batch resize, compress & PNG/JPEG/WebP convert',
      kw: 'image compress resize webp jpeg png zip' },
    { id: 'pdftools', cat: 'media', tier: 'A', icon: '📕', color: '#ef4444',
      zh: 'PDF 工具箱', en: 'PDF Tools',
      descZh: '纯前端图片转 PDF、合并、按页拆分与提取 JPEG', descEn: 'Images to PDF, merge, split & extract JPEG',
      kw: 'pdf merge split extract images' },
    { id: 'batchrename', cat: 'media', tier: 'A', icon: '🏷', color: '#8b5cf6',
      zh: '文件批量重命名', en: 'Batch Rename',
      descZh: '本地目录或当前工程正则/编号重命名与防冲突撤销', descEn: 'Regex/counter rename for workspace or local folder',
      kw: 'rename batch regex files workspace' },
    { id: 'recorder', cat: 'media', tier: 'A', icon: '⏺', color: '#ef4444',
      zh: '屏幕 / 标签页录屏', en: 'Screen Recorder',
      descZh: '倒计时录屏（可选麦克风）、预览与一键下载', descEn: 'Capture tab/window/screen with mic & download',
      kw: 'record screen video media capture' },
    { id: 'screenshot', cat: 'media', tier: 'A', icon: '📸', color: '#38bdf8',
      zh: '屏幕截图与标注', en: 'Screen Capture',
      descZh: '抓取屏幕/窗口/标签页、框选裁剪、马赛克打码、标注与一键复制', descEn: 'Capture screen/window/tab, crop, mosaic blur, annotate & copy',
      kw: 'screenshot capture snip screen crop blur mosaic annotate image' },
    { id: 'wordview', cat: 'media', tier: 'A', icon: '📘', color: '#2563eb',
      zh: 'Word 在线查看', en: 'Word Viewer',
      descZh: '纯浏览器本地预览 .docx 文档（大纲、表格、图片与纸张模式）', descEn: 'Read-only browser-local .docx preview with outline, tables & images',
      kw: 'word docx doc document preview viewer office' },
    { id: 'excelview', cat: 'media', tier: 'A', icon: '📗', color: '#10b981',
      zh: 'Excel 在线查看', en: 'Excel Viewer',
      descZh: '纯浏览器本地预览 .xlsx / .csv 多工作表、合并单元格与筛选', descEn: 'Read-only browser-local .xlsx / .csv viewer with sheets, merges & filter',
      kw: 'excel xlsx xls csv spreadsheet table preview viewer office' },
    { id: 'pptview', cat: 'media', tier: 'A', icon: '📙', color: '#f97316',
      zh: 'PPT 在线查看', en: 'PPT Viewer',
      descZh: '纯浏览器本地预览 .pptx 幻灯片、缩略图、备注与全屏放映', descEn: 'Read-only browser-local .pptx slide viewer with thumbnails, notes & fullscreen',
      kw: 'ppt pptx powerpoint slide presentation preview viewer office' },
    { id: 'pdfview', cat: 'media', tier: 'A', icon: '📕', color: '#ef4444',
      zh: 'PDF 在线查看', en: 'PDF Viewer',
      descZh: '纯浏览器本地高清预览 PDF 文档、目录检索与页码跳转', descEn: 'Read-only browser-local native PDF viewer with zoom, search & print',
      kw: 'pdf preview viewer reader document office' },

    // --- Tier A+B: 14 System, Emulators, SSH & Remote Tools (5 Browser-Native + 9 Companion-Backed) ---
    { id: 'android', cat: 'sys', tier: 'A', icon: '🤖', color: '#3ddc84',
      zh: 'Web 安卓模拟器', en: 'Android Emulator',
      descZh: '当前页运行 Android 17（wasmdroid Wasm 内核 + OPFS + 内置 Wisp 联网 + 真机指纹伪装与风控检测套件）',
      descEn: 'In-tab Android 17 emulator (wasmdroid Wasm + OPFS + Wisp + real-device spoofing & risk-control audit)',
      kw: 'android emulator wasmdroid lineageos apk apks xapk apkm arm64 wasm unkernel mobile realdev resetprop fingerprint' },
    { id: 'miniprogram', cat: 'sys', tier: 'A', icon: '📱', color: '#07c160',
      zh: '微信小程序模拟器', en: 'WeChat Mini Program Simulator',
      descZh: '纯前端沙箱运行 WXML/WXSS/JS/WXS、rpx 适配、自定义组件、wx.* API 与 DevTools 调试器',
      descEn: 'Browser-native WXML/WXSS/JS/WXS sandbox with rpx, custom components, wx.* APIs & DevTools',
      kw: 'wechat miniprogram wxapp wxml wxss wxs simulator preview weixin 小程序 微信 模拟器' },
    { id: 'telegram', cat: 'sys', tier: 'A', icon: '✈️', color: '#2aabee',
      zh: 'Telegram 小程序模拟器', en: 'Telegram Mini App Simulator',
      descZh: '手机版 Telegram Mini App 沙箱（WebApp 9.0 SDK、主题变量、安全区、Main/SecondaryButton、HMAC 验签与 DevTools）',
      descEn: 'Mobile Telegram Mini App sandbox (WebApp 9.0 SDK, themeParams, safe areas, Main/SecondaryButton, HMAC initData & DevTools)',
      kw: 'telegram mini app twa tma bot webapp mobile simulator initdata hmac theme mainbutton 飞机 电报 小程序 模拟器' },
    { id: 'douyin', cat: 'sys', tier: 'A', icon: '🎵', color: '#fe2c55',
      zh: '抖音小站模拟器', en: 'Douyin Xiaozhan Simulator',
      descZh: '在线预览与量化评估抖音小站 AI 小游戏（PC 键鼠 + 手机多点触控、Feed 安全区遮罩、FPS/合规评分与 Agent 自动化 API）',
      descEn: 'Douyin Xiaozhan AI mini-game simulator with PC + multi-touch controls, Feed safe-area overlay, quantified FPS/compliance QA & Agent API',
      kw: 'douyin xiaozhan tiktok game ai mini game simulator multitouch agent fps 抖音 抖音小站 小游戏 模拟器 多点触控' },
    { id: 'remote', cat: 'sys', tier: 'A', icon: '🖥️', color: '#38bdf8',
      zh: '远程桌面控制', en: 'Remote Desktop',
      descZh: '浏览器原生 P2P WebRTC 远程桌面（60fps 硬件流、扫码直连、剪贴板/文件互传与可选本机键鼠控制）',
      descEn: 'Browser-native P2P WebRTC remote desktop (60fps HW stream, QR join, clipboard/files & optional OS input)',
      kw: 'remote desktop tailremote webrtc screen share control rdp vnc p2p lan tailscale' },
    { id: 'ssh', cat: 'sys', tier: 'B', icon: '>_', color: '#22d3ee',
      zh: 'SSH 终端', en: 'SSH Terminal',
      descZh: '仿 Tabby 多标签远程 VPS 终端（本地直连不上云）', descEn: 'Tabby-style multi-tab local SSH client (zero cloud)',
      kw: 'ssh vps terminal tabby host remote shell' },
    { id: 'sysmon', cat: 'sys', tier: 'B', icon: '📊', color: '#0a84ff',
      zh: '系统全维监控', en: 'System Monitor',
      descZh: 'CPU / 内存 / 负载 / 磁盘分区与 Top 进程', descEn: 'CPU, memory, disks & top processes',
      kw: 'system monitor cpu memory disk process' },
    { id: 'ports', cat: 'sys', tier: 'B', icon: '🔌', color: '#64d2ff',
      zh: '端口进程管理', en: 'Port Manager',
      descZh: 'TCP 监听端口扫描、快捷打开与一键终止进程', descEn: 'Scan TCP listening ports & kill processes',
      kw: 'port lsof tcp listen kill pid' },
    { id: 'services', cat: 'sys', tier: 'B', icon: '⚙', color: '#10b981',
      zh: '本地服务管理', en: 'Local Services',
      descZh: 'Homebrew Services 与 Docker 容器一键启停', descEn: 'Start/stop Homebrew services & Docker containers',
      kw: 'brew docker service container start stop' },
    { id: 'disklens', cat: 'sys', tier: 'B', icon: '◔', color: '#f59e0b',
      zh: '磁盘空间透视', en: 'Disk Lens',
      descZh: '目录体积柱状排行下钻分析，定位占用元凶', descEn: 'Drill-down directory size bar breakdown',
      kw: 'disk space size folder storage' },
    { id: 'lanshare', cat: 'sys', tier: 'B', icon: '📲', color: '#22d3ee',
      zh: '局域网扫码快传', en: 'LAN Quick Share',
      descZh: '二维码 + PIN 局域网网页双向互传文字与文件', descEn: 'QR + PIN LAN file & text exchange server',
      kw: 'lan share qr transfer mobile upload' },
    { id: 'cacheclean', cat: 'sys', tier: 'B', icon: '🧹', color: '#30d158',
      zh: '开发缓存清理', en: 'Cache Cleaner',
      descZh: '安全扫描并清理 npm/pnpm/brew/Xcode 等缓存', descEn: 'Scan & clean allowlisted dev caches',
      kw: 'clean cache npm brew xcode pip gradle' },
    { id: 'hosts', cat: 'sys', tier: 'B', icon: '📄', color: '#bf5af2',
      zh: 'Hosts 分组切换', en: 'Hosts Manager',
      descZh: '读取系统 hosts、本地环境分组管理与合成应用', descEn: 'Read /etc/hosts & manage environment profiles',
      kw: 'hosts etc dns profile switch' },
    { id: 'updater', cat: 'sys', tier: 'B', icon: '⬇', color: '#10b981',
      zh: 'Brew / npm 更新检查', en: 'Package Updater',
      descZh: '扫描 Homebrew 与全局 npm 过时包并一键升级', descEn: 'Check & upgrade outdated Brew & global npm',
      kw: 'brew npm update upgrade outdated' },

    // --- Tier E: 48 Open-Source Browser Apps from HeyPuter/everything (isolated credentialless iframe) ---
    { id: 'apic', cat: 'dev', tier: 'E', icon: '🔌', color: '#f97316',
      zh: '在线 API 客户端', en: 'Puter API Client',
      descZh: 'HeyPuter 开源 REST/HTTP 接口调试客户端（替代 Postman / Insomnia / Hoppscotch）',
      descEn: 'Open-source online API testing client (alt to Postman, Insomnia, Hoppscotch)',
      kw: 'api client postman insomnia hoppscotch rest http debug puter everything' },
    { id: 'tasks', cat: 'extra', tier: 'E', icon: '☑', color: '#3b82f6',
      zh: '待办任务清单', en: 'Tasks',
      descZh: 'HeyPuter 开源待办清单与任务管理（替代 Todoist / Microsoft To Do / TickTick）',
      descEn: 'Open-source to-do lists and task manager (alt to Todoist, Microsoft To Do, TickTick)',
      kw: 'tasks todo todoist ticktick microsoft to do checklist puter everything' },
    { id: 'projects', cat: 'extra', tier: 'E', icon: '📋', color: '#6366f1',
      zh: '项目管理看板', en: 'Projects',
      descZh: 'HeyPuter 开源看板与项目协作（替代 Trello / Asana / monday.com）',
      descEn: 'Open-source kanban and project management (alt to Trello, Asana, monday.com)',
      kw: 'projects kanban trello asana monday board puter everything' },
    { id: 'wiki', cat: 'extra', tier: 'E', icon: '📚', color: '#a855f7',
      zh: '团队知识库 Wiki', en: 'Wiki',
      descZh: 'HeyPuter 开源文档与知识库数据库（替代 Notion / Confluence / Coda）',
      descEn: 'Open-source team wiki, docs and databases (alt to Notion, Confluence, Coda)',
      kw: 'wiki notion confluence coda docs knowledge base database puter everything' },
    { id: 'timetracking', cat: 'extra', tier: 'E', icon: '⏳', color: '#14b8a6',
      zh: '工时追踪', en: 'Time Tracking',
      descZh: 'HeyPuter 开源工时记录与报表（替代 Toggl Track / Harvest / Clockify）',
      descEn: 'Open-source hourly time tracking (alt to Toggl Track, Harvest, Clockify)',
      kw: 'time tracking toggl harvest clockify hours timesheet puter everything' },
    { id: 'surveys', cat: 'extra', tier: 'E', icon: '📝', color: '#ec4899',
      zh: '在线问卷调查', en: 'Surveys',
      descZh: 'HeyPuter 开源表单与问卷工具（替代 SurveyMonkey / Google Forms / Typeform）',
      descEn: 'Open-source forms and survey builder (alt to SurveyMonkey, Google Forms, Typeform)',
      kw: 'surveys forms surveymonkey google forms typeform poll puter everything' },

    // Office & Collaboration (14)
    { id: 'spreadsheet', cat: 'office', tier: 'E', icon: '📊', color: '#10b981',
      zh: '在线电子表格', en: 'Spreadsheet',
      descZh: 'HeyPuter 开源在线表格，支持公式与 .xlsx（替代 Excel / Google Sheets / Numbers）',
      descEn: 'Open-source online spreadsheet with formulas & .xlsx (alt to Excel, Google Sheets, Numbers)',
      kw: 'excel spreadsheet xlsx sheets numbers table formula office puter everything 在线excel 电子表格' },
    { id: 'documents', cat: 'office', tier: 'E', icon: '📄', color: '#2563eb',
      zh: '在线文档编辑', en: 'Documents',
      descZh: 'HeyPuter 开源在线文字处理器，支持 .docx（替代 Word / Google Docs / Pages）',
      descEn: 'Open-source online word processor for .docx files (alt to Word, Google Docs, Pages)',
      kw: 'word docx documents docs pages writer editor office puter everything 在线word 文档' },
    { id: 'presentation', cat: 'office', tier: 'E', icon: '📽', color: '#f97316',
      zh: '在线幻灯片 PPT', en: 'Presentation',
      descZh: 'HeyPuter 开源在线演示文稿编辑器（替代 PowerPoint / Google Slides / Keynote）',
      descEn: 'Open-source online presentation maker (alt to PowerPoint, Google Slides, Keynote)',
      kw: 'powerpoint ppt pptx slides presentation keynote office puter everything 在线ppt 幻灯片' },
    { id: 'whiteboard', cat: 'office', tier: 'E', icon: '🧩', color: '#8b5cf6',
      zh: '在线协作白板', en: 'Whiteboard',
      descZh: 'HeyPuter 开源免登录无限画布白板（替代 Miro / Microsoft Whiteboard / FigJam）',
      descEn: 'Open-source online collaborative whiteboard (alt to Miro, Microsoft Whiteboard, FigJam)',
      kw: 'whiteboard miro figjam canvas diagram draw brainstorm puter everything 白板' },
    { id: 'pdfeditor', cat: 'office', tier: 'E', icon: '📑', color: '#ef4444',
      zh: '在线 PDF 编辑器', en: 'PDF Editor',
      descZh: 'HeyPuter 开源 PDF 编辑、签名与页面整理（替代 Adobe Acrobat / PDF Expert）',
      descEn: 'Open-source online PDF editor, signer & organizer (alt to Adobe Acrobat, PDF Expert)',
      kw: 'pdf editor acrobat sign annotate organize puter everything 在线pdf' },
    { id: 'notes', cat: 'office', tier: 'E', icon: '📒', color: '#f59e0b',
      zh: '在线笔记本', en: 'Notes',
      descZh: 'HeyPuter 开源云端笔记本与随手记（替代 OneNote / Evernote / Apple Notes）',
      descEn: 'Open-source online notebook and note-taking app (alt to OneNote, Evernote, Apple Notes)',
      kw: 'notes onenote evernote apple notes notebook puter everything 笔记' },
    { id: 'records', cat: 'office', tier: 'E', icon: '🗂', color: '#06b6d4',
      zh: '多维数据表 Records', en: 'Records',
      descZh: 'HeyPuter 开源多维表格与轻量数据库（替代 Airtable / Access / Baserow）',
      descEn: 'Open-source relational records & database app (alt to Airtable, Microsoft Access, Baserow)',
      kw: 'records airtable access baserow database nocode table puter everything 多维表格' },
    { id: 'sitebuilder', cat: 'office', tier: 'E', icon: '🪄', color: '#c084fc',
      zh: 'AI 建站生成器', en: 'AI Site Builder',
      descZh: 'HeyPuter 开源 AI 网页与应用生成工具（替代 Lovable / Replit / v0）',
      descEn: 'Open-source AI app and website builder (alt to Lovable, Replit, v0)',
      kw: 'ai site builder lovable replit v0 web generator puter everything 建站' },
    { id: 'meetings', cat: 'office', tier: 'E', icon: '📹', color: '#38bdf8',
      zh: '在线视频会议', en: 'Meetings',
      descZh: 'HeyPuter 开源浏览器视频会议（替代 Zoom / Google Meet / Microsoft Teams）',
      descEn: 'Open-source browser video meetings (alt to Zoom, Google Meet, Microsoft Teams)',
      kw: 'meetings video call zoom google meet teams conference puter everything 视频会议' },
    { id: 'teamchat', cat: 'office', tier: 'E', icon: '💬', color: '#a855f7',
      zh: '团队即时聊天', en: 'Teamchat',
      descZh: 'HeyPuter 开源频道聊天与通话协作（替代 Slack / Teams / Google Chat）',
      descEn: 'Open-source team chat with channels and calls (alt to Slack, Microsoft Teams, Google Chat)',
      kw: 'teamchat chat slack teams google chat channels messaging puter everything 聊天' },
    { id: 'email', cat: 'office', tier: 'E', icon: '✉', color: '#3b82f6',
      zh: '在线邮箱', en: 'Email',
      descZh: 'HeyPuter 开源浏览器邮件客户端（替代 Gmail / Outlook / Apple Mail）',
      descEn: 'Open-source browser email client (alt to Gmail, Microsoft Outlook, Apple Mail)',
      kw: 'email mail gmail outlook apple mail inbox puter everything 邮箱' },
    { id: 'contacts', cat: 'office', tier: 'E', icon: '👥', color: '#0ea5e9',
      zh: '云端通讯录', en: 'Contacts',
      descZh: 'HeyPuter 开源联系人地址簿（替代 Google Contacts / Apple Contacts）',
      descEn: 'Open-source cloud address book and contacts (alt to Google Contacts, Apple Contacts)',
      kw: 'contacts address book google contacts apple contacts puter everything 通讯录' },
    { id: 'webcal', cat: 'office', tier: 'E', icon: '🗓', color: '#fb7185',
      zh: '在线云日历', en: 'Web Calendar',
      descZh: 'HeyPuter 开源隐私在线日程日历（替代 Google Calendar / Apple / Outlook Calendar）',
      descEn: 'Open-source fast private web calendar (alt to Google, Apple & Outlook Calendar)',
      kw: 'calendar schedule google calendar outlook apple calendar puter everything 日历' },
    { id: 'signatures', cat: 'office', tier: 'E', icon: '✍', color: '#34d399',
      zh: '电子签名', en: 'Signatures',
      descZh: 'HeyPuter 开源文档电子签署工具（替代 DocuSign / Adobe Sign / Dropbox Sign）',
      descEn: 'Open-source electronic document signatures (alt to DocuSign, Adobe Acrobat Sign, Dropbox Sign)',
      kw: 'signatures esign docusign adobe sign dropbox sign contract puter everything 电子签名' },

    // Creative & Engineering (10)
    { id: 'photostudio', cat: 'creative', tier: 'E', icon: '🖼', color: '#38bdf8',
      zh: 'Photo Studio 修图', en: 'Photo Studio',
      descZh: 'HeyPuter 开源在线图像编辑与修图（替代 Adobe Photoshop / Pixelmator）',
      descEn: 'Open-source online photo editor (alt to Adobe Photoshop, Pixelmator)',
      kw: 'photoshop photo editor image studio psd pixelmator puter everything 在线ps 修图' },
    { id: 'videostudio', cat: 'creative', tier: 'E', icon: '🎬', color: '#f43f5e',
      zh: 'Video Studio 视频剪辑', en: 'Video Studio',
      descZh: 'HeyPuter 开源在线多轨视频剪辑（替代 CapCut / Premiere / Final Cut / DaVinci）',
      descEn: 'Open-source online video editor (alt to CapCut, Premiere Pro, Final Cut, DaVinci Resolve)',
      kw: 'video editor capcut premiere final cut davinci timeline puter everything 视频剪辑' },
    { id: 'vectorstudio', cat: 'creative', tier: 'E', icon: '✒', color: '#f59e0b',
      zh: 'Vector Studio 矢量设计', en: 'Vector Studio',
      descZh: 'HeyPuter 开源在线矢量图形编辑器（替代 Illustrator / CorelDRAW / Affinity Designer）',
      descEn: 'Open-source online vector graphics editor (alt to Illustrator, CorelDRAW, Affinity Designer)',
      kw: 'vector illustrator svg coreldraw affinity designer draw puter everything 矢量绘图' },
    { id: 'audiostudio', cat: 'creative', tier: 'E', icon: '🎙', color: '#10b981',
      zh: 'Audio Studio 音频编辑', en: 'Audio Studio',
      descZh: 'HeyPuter 开源在线音频波形编辑（替代 Adobe Audition / Sound Forge）',
      descEn: 'Open-source online audio editor (alt to Adobe Audition, Sound Forge)',
      kw: 'audio editor audition sound forge waveform podcast puter everything 音频编辑' },
    { id: 'musicstudio', cat: 'creative', tier: 'E', icon: '🎹', color: '#a855f7',
      zh: 'Music Studio 音乐制作', en: 'Music Studio',
      descZh: 'HeyPuter 开源在线 DAW 编曲与节拍制作（替代 FL Studio / Ableton / Logic Pro）',
      descEn: 'Open-source online DAW and beat maker (alt to FL Studio, Ableton Live, Logic Pro)',
      kw: 'music daw fl studio ableton logic pro beat maker synth puter everything 编曲' },
    { id: 'studio3d', cat: 'creative', tier: 'E', icon: '🧊', color: '#6366f1',
      zh: '3D Studio 三维建模', en: '3D Studio',
      descZh: 'HeyPuter 开源在线 3D 建模与动画（替代 Autodesk Maya / SketchUp）',
      descEn: 'Open-source online 3D modeling and animation (alt to Autodesk Maya, SketchUp)',
      kw: '3d modeling animation maya sketchup blender webgl puter everything 三维建模' },
    { id: 'cad', cat: 'creative', tier: 'E', icon: '📐', color: '#0ea5e9',
      zh: 'CAD 二维制图', en: 'CAD',
      descZh: 'HeyPuter 开源在线 2D CAD 与 DWG 编辑（替代 AutoCAD / DraftSight / BricsCAD）',
      descEn: 'Open-source online 2D CAD and DWG editor (alt to AutoCAD, DraftSight, BricsCAD)',
      kw: 'cad autocad dwg draftsight bricscad drafting engineering puter everything 在线cad' },
    { id: 'parametric', cat: 'creative', tier: 'E', icon: '🔩', color: '#06b6d4',
      zh: 'Parametric 参数化 3D', en: 'Parametric',
      descZh: 'HeyPuter 开源参数化三维 CAD 建模（替代 SolidWorks / Fusion / Inventor）',
      descEn: 'Open-source online parametric 3D CAD (alt to SolidWorks, Autodesk Fusion, Inventor)',
      kw: 'parametric 3d cad solidworks fusion inventor mechanical puter everything 参数化建模' },
    { id: 'circuits', cat: 'creative', tier: 'E', icon: '🔌', color: '#22c55e',
      zh: 'Circuits 电路设计', en: 'Circuits',
      descZh: 'HeyPuter 开源在线原理图与 PCB 电路设计（替代 Altium / Eagle / OrCAD）',
      descEn: 'Open-source online schematic and PCB circuit design (alt to Altium, Eagle, OrCAD)',
      kw: 'circuits pcb schematic altium eagle orcad kicad electronics puter everything 电路设计' },
    { id: 'buildingdesign', cat: 'creative', tier: 'E', icon: '🏛', color: '#fb923c',
      zh: 'Building Design 建筑', en: 'Building Design',
      descZh: 'HeyPuter 开源在线建筑与 BIM 设计（替代 Revit / ArchiCAD / Vectorworks）',
      descEn: 'Open-source online architecture and BIM design (alt to Revit, ArchiCAD, Vectorworks)',
      kw: 'building design bim revit archicad vectorworks architecture puter everything 建筑设计' },

    // Finance & Business (13)
    { id: 'accounting', cat: 'business', tier: 'E', icon: '📒', color: '#10b981',
      zh: '在线财务记账', en: 'Accounting',
      descZh: 'HeyPuter 开源企业财务与总账工具（替代 QuickBooks / Xero / Wave）',
      descEn: 'Open-source accounting software (alt to QuickBooks Online, Xero, Wave Accounting)',
      kw: 'accounting quickbooks xero wave finance ledger bookkeeping puter everything 财务记账' },
    { id: 'invoicing', cat: 'business', tier: 'E', icon: '🧾', color: '#3b82f6',
      zh: '发票与报价单', en: 'Invoicing',
      descZh: 'HeyPuter 开源在线发票与报价单管理（替代 FreshBooks / Zoho Invoice / Wave）',
      descEn: 'Open-source invoicing and estimates (alt to FreshBooks, Zoho Invoice, Wave Invoicing)',
      kw: 'invoicing invoice freshbooks zoho billing estimate puter everything 发票' },
    { id: 'captable', cat: 'business', tier: 'E', icon: '📈', color: '#6366f1',
      zh: '股权表 Cap Table', en: 'Cap Table',
      descZh: 'HeyPuter 开源初创公司股权结构管理（替代 Carta / Pulley）',
      descEn: 'Open-source cap table software for startups (alt to Carta, Pulley)',
      kw: 'cap table carta pulley equity startup shares puter everything 股权表' },
    { id: 'crm', cat: 'business', tier: 'E', icon: '🤝', color: '#f97316',
      zh: '销售 CRM', en: 'CRM',
      descZh: 'HeyPuter 开源客户关系与销售管线（替代 Salesforce / HubSpot / Pipedrive）',
      descEn: 'Open-source sales CRM (alt to Salesforce, HubSpot CRM, Pipedrive)',
      kw: 'crm salesforce hubspot pipedrive sales leads pipeline puter everything 客户管理' },
    { id: 'helpdesk', cat: 'business', tier: 'E', icon: '🎧', color: '#0ea5e9',
      zh: '客服工单 Help Desk', en: 'Help Desk',
      descZh: 'HeyPuter 开源客服工单与支持系统（替代 Zendesk / Freshdesk / Intercom）',
      descEn: 'Open-source help desk & ticketing (alt to Zendesk, Freshdesk, Intercom, Help Scout)',
      kw: 'help desk zendesk freshdesk intercom help scout support ticket puter everything 工单' },
    { id: 'contracts', cat: 'business', tier: 'E', icon: '📜', color: '#8b5cf6',
      zh: '合同管理', en: 'Contracts',
      descZh: 'HeyPuter 开源合同全周期管理（替代 ContractSafe / Juro）',
      descEn: 'Open-source contract manager (alt to ContractSafe, Juro)',
      kw: 'contracts clm contractsafe juro legal agreement puter everything 合同管理' },
    { id: 'pos', cat: 'business', tier: 'E', icon: '💳', color: '#22c55e',
      zh: '门店收银 POS', en: 'Point of Sale',
      descZh: 'HeyPuter 开源零售与门店 POS 收银（替代 Square / Shopify POS / Lightspeed）',
      descEn: 'Open-source point of sale system (alt to Square POS, Shopify POS, Lightspeed)',
      kw: 'pos point of sale square shopify lightspeed retail checkout puter everything 收银' },
    { id: 'inventory', cat: 'business', tier: 'E', icon: '📦', color: '#f59e0b',
      zh: '库存管理', en: 'Inventory',
      descZh: 'HeyPuter 开源库存与进销存管理（替代 Zoho Inventory / Sortly / inFlow）',
      descEn: 'Open-source stock & inventory management (alt to Zoho Inventory, Sortly, inFlow)',
      kw: 'inventory stock zoho sortly inflow warehouse sku puter everything 库存管理' },
    { id: 'hiring', cat: 'business', tier: 'E', icon: '🧑‍💼', color: '#ec4899',
      zh: '招聘管理 ATS', en: 'Hiring',
      descZh: 'HeyPuter 开源候选人追踪与招聘系统（替代 Greenhouse / Lever / Workable）',
      descEn: 'Open-source applicant tracking & hiring (alt to Greenhouse, Lever, Workable)',
      kw: 'hiring ats greenhouse lever workable recruiting puter everything 招聘' },
    { id: 'shifts', cat: 'business', tier: 'E', icon: '🕒', color: '#14b8a6',
      zh: '排班管理', en: 'Shifts',
      descZh: 'HeyPuter 开源团队排班与考勤（替代 Deputy / When I Work / Homebase）',
      descEn: 'Open-source team scheduling & shifts (alt to Deputy, When I Work, Homebase)',
      kw: 'shifts scheduling deputy when i work homebase roster puter everything 排班' },
    { id: 'childcare', cat: 'business', tier: 'E', icon: '🧸', color: '#fb7185',
      zh: '托育园务管理', en: 'Childcare',
      descZh: 'HeyPuter 开源托育与幼教日常管理（替代 brightwheel / Procare / HiMama）',
      descEn: 'Open-source childcare management (alt to brightwheel, Procare, HiMama)',
      kw: 'childcare daycare brightwheel procare himama school puter everything 托育' },
    { id: 'legal', cat: 'business', tier: 'E', icon: '⚖', color: '#94a3b8',
      zh: '律所案件管理', en: 'Legal',
      descZh: 'HeyPuter 开源法务与案件管理（替代 Clio / MyCase / PracticePanther）',
      descEn: 'Open-source legal practice & case management (alt to Clio, MyCase, PracticePanther)',
      kw: 'legal law firm clio mycase practicepanther cases puter everything 法务' },
    { id: 'fleet', cat: 'business', tier: 'E', icon: '🚚', color: '#fb923c',
      zh: '车队维保管理', en: 'Fleet',
      descZh: 'HeyPuter 开源车队与维护管理系统（替代 Fleetio / Samsara / Whip Around）',
      descEn: 'Open-source fleet maintenance (alt to Fleetio, Samsara, Whip Around)',
      kw: 'fleet maintenance vehicles fleetio samsara whip around puter everything 车队' },

    // Browser Games (5)
    { id: 'chess', cat: 'games', tier: 'E', icon: '♟', color: '#e2e8f0',
      zh: '国际象棋', en: 'Chess',
      descZh: 'HeyPuter 开源在线国际象棋，支持人机对弈、棋钟与联机对战',
      descEn: 'Play chess online vs computer or friend with clocks and online play',
      kw: 'chess game board online clock multiplayer puter everything 国际象棋' },
    { id: 'backgammon', cat: 'games', tier: 'E', icon: '🎲', color: '#f59e0b',
      zh: '西洋双陆棋', en: 'Backgammon',
      descZh: 'HeyPuter 开源在线双陆棋，支持人机、本地与联机对战',
      descEn: 'Play backgammon online vs computer or friend, locally or online',
      kw: 'backgammon board game dice online puter everything 双陆棋' },
    { id: 'checkers', cat: 'games', tier: 'E', icon: '⚫', color: '#ef4444',
      zh: '美式跳棋', en: 'Checkers',
      descZh: 'HeyPuter 开源美式西洋跳棋，支持人机或好友对战',
      descEn: 'American checkers online vs computer or friend',
      kw: 'checkers draughts board game online puter everything 跳棋' },
    { id: 'solitaire', cat: 'games', tier: 'E', icon: '🃏', color: '#22c55e',
      zh: '纸牌接龙', en: 'Solitaire',
      descZh: 'HeyPuter 开源 Klondike 与蜘蛛纸牌接龙，支持撤销与可选云存档',
      descEn: 'Klondike and Spider solitaire online with undo and optional cloud saves',
      kw: 'solitaire klondike spider cards game puter everything 纸牌 接龙' },
    { id: 'sudoku', cat: 'games', tier: 'E', icon: '🔢', color: '#38bdf8',
      zh: '在线数独', en: 'Sudoku',
      descZh: 'HeyPuter 开源数独，含四档难度、每日谜题与解题思路提示',
      descEn: 'Sudoku online with four difficulty levels, daily puzzles & logic hints',
      kw: 'sudoku puzzle daily logic game puter everything 数独' },
  ];

  const TOOL_MAP = new Map(TOOLS.map(t => [t.id, t]));
  const DEFAULT_ORDER = new Map(DEFAULT_TOP5.map((id, i) => [id, i]));

  function toolSubdomain(tool) {
    const t = typeof tool === 'string' ? TOOL_MAP.get(tool) : tool;
    return String(t?.sub || t?.id || '').toLowerCase();
  }

  function getBaseDomain() {
    const meta = document.querySelector('meta[name="webide-tool-base"]')?.content?.trim() || '';
    if (meta && meta !== '%TOOL_BASE%') return meta.toLowerCase();
    const h = (location.hostname || '').toLowerCase();
    if (!h || h === '127.0.0.1' || h === 'localhost' || h.endsWith('.localhost')) return 'localhost';
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return '';
    const dot = h.indexOf('.');
    if (dot > 0) {
      const sub = h.slice(0, dot);
      if (TOOLS.some(t => toolSubdomain(t) === sub)) return h.slice(dot + 1);
    }
    return h.replace(/^www\./, '');
  }

  function getToolHost(tool) {
    const t = typeof tool === 'string' ? TOOL_MAP.get(tool) : tool;
    const sub = toolSubdomain(t);
    const base = getBaseDomain();
    return sub && base ? `${sub}.${base}` : '';
  }

  function getToolUrl(tool) {
    const host = getToolHost(tool);
    if (!host) return '';
    const port = location.port ? ':' + location.port : '';
    return `${location.protocol}//${host}${port}/`;
  }

  function detectInitialTool() {
    const meta = document.querySelector('meta[name="webide-tool"]')?.content?.trim() || '';
    if (meta && meta !== '%TOOL_ID%' && TOOL_MAP.has(meta)) return meta;
    const h = (location.hostname || '').toLowerCase();
    const dot = h.indexOf('.');
    if (dot > 0) {
      const sub = h.slice(0, dot);
      const rest = h.slice(dot + 1);
      const hit = TOOLS.find(t => toolSubdomain(t) === sub);
      if (hit && (rest === 'localhost' || rest === getBaseDomain())) return hit.id;
    }
    return '';
  }

  let expanded = false;
  let activeCat = 'all';
  let query = '';
  let shellPromise = null;
  let cssLoaded = false;

  const getLang = () => window.webideHost?.getLang?.() || (document.documentElement.lang?.startsWith('zh') ? 'zh' : 'en');

  function readUsage() {
    try {
      const raw = localStorage.getItem(USAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
  }

  function writeUsage(u) {
    try { localStorage.setItem(USAGE_KEY, JSON.stringify(u)); } catch {}
  }

  function recordUsage(id) {
    if (!TOOL_MAP.has(id)) return;
    const u = readUsage();
    const cur = u[id] || { count: 0, last: 0 };
    u[id] = { count: (cur.count || 0) + 1, last: Date.now() };
    writeUsage(u);
    renderHomeToolbox();
  }

  function getTopTools(n = 5) {
    const u = readUsage();
    return [...TOOLS].sort((a, b) => {
      const ua = u[a.id] || { count: 0, last: 0 };
      const ub = u[b.id] || { count: 0, last: 0 };
      if (ub.count !== ua.count) return ub.count - ua.count;
      if (ub.last !== ua.last) return ub.last - ua.last;
      const da = DEFAULT_ORDER.has(a.id) ? DEFAULT_ORDER.get(a.id) : 999;
      const db = DEFAULT_ORDER.has(b.id) ? DEFAULT_ORDER.get(b.id) : 999;
      if (da !== db) return da - db;
      return TOOLS.indexOf(a) - TOOLS.indexOf(b);
    }).slice(0, n);
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function makeCard(tool, zh) {
    const btn = el('div', 'home-tb-card');
    btn.setAttribute('role', 'button');
    btn.tabIndex = 0;
    btn.dataset.toolId = tool.id;
    const subHost = getToolHost(tool);
    const subUrl = getToolUrl(tool);
    btn.title = (zh ? `${tool.zh} — ${tool.descZh}` : `${tool.en} — ${tool.descEn}`) + (subHost ? `\n${subHost}` : '');

    const top = el('div', 'home-tb-card-top');
    const ic = el('span', 'home-tb-ic', tool.icon);
    ic.style.setProperty('--tb-c', tool.color);
    const name = el('span', 'home-tb-name', zh ? tool.zh : tool.en);
    top.append(ic, name);
    const desc = el('div', 'home-tb-desc', zh ? tool.descZh : tool.descEn);
    btn.append(top, desc);
    if (subUrl) {
      const link = el('a', 'home-tb-sublink', subHost);
      link.href = subUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      link.title = zh ? `直接打开独立子域名 ${subUrl}` : `Open dedicated subdomain ${subUrl}`;
      link.addEventListener('click', (e) => e.stopPropagation());
      link.addEventListener('keydown', (e) => e.stopPropagation());
      btn.append(link);
    }
    btn.addEventListener('click', () => openTool(tool.id));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openTool(tool.id);
      }
    });
    return btn;
  }

  function renderHomeToolbox() {
    const host = document.getElementById('home-toolbox');
    if (!host) return;
    const zh = getLang() === 'zh';

    // Preserve search input focus if currently typing
    const activeEl = document.activeElement;
    const keepFocus = activeEl && activeEl.id === 'home-tb-q';
    const selStart = keepFocus ? activeEl.selectionStart : null;

    const head = el('div', 'home-tb-head');
    const titleBtn = el('button', 'home-tb-title-btn');
    titleBtn.type = 'button';
    titleBtn.setAttribute('aria-expanded', String(expanded));
    const wrench = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    wrench.setAttribute('width', '15');
    wrench.setAttribute('height', '15');
    wrench.setAttribute('viewBox', '0 0 24 24');
    wrench.setAttribute('fill', 'none');
    wrench.setAttribute('stroke', 'currentColor');
    wrench.setAttribute('stroke-width', '2');
    wrench.setAttribute('stroke-linecap', 'round');
    wrench.setAttribute('stroke-linejoin', 'round');
    wrench.style.color = '#a78bfa';
    const wp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    wp.setAttribute('d', 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z');
    wrench.appendChild(wp);
    titleBtn.append(wrench, el('span', '', zh ? '《开发者工具箱》' : 'Developer Toolbox'), el('span', 'home-tb-count', String(TOOLS.length)));
    titleBtn.addEventListener('click', () => setExpanded(!expanded));

    const toggleBtn = el('button', 'home-tb-pill', expanded ? (zh ? '收起 ▴' : 'Collapse ▴') : (zh ? '全部 ▾' : 'All ▾'));
    toggleBtn.type = 'button';
    toggleBtn.id = 'home-tb-toggle';
    toggleBtn.addEventListener('click', () => setExpanded(!expanded));

    const sp = el('span', 'sp');
    head.append(titleBtn, sp, toggleBtn);

    const nodes = [head];

    if (expanded) {
      const bar = el('div', 'home-tb-bar');
      const sbox = el('div', 'home-tb-search');
      const inp = el('input');
      inp.id = 'home-tb-q';
      inp.type = 'search';
      inp.value = query;
      inp.placeholder = zh ? '搜索工具…' : 'Search tools…';
      inp.setAttribute('aria-label', inp.placeholder);
      inp.addEventListener('input', () => { query = inp.value; renderHomeToolbox(); });
      sbox.append(el('span', '', '🔍'), inp);

      const cats = el('div', 'home-tb-cats');
      for (const c of CATEGORIES) {
        const cb = el('button', 'home-tb-cat' + (activeCat === c.id ? ' on' : ''), zh ? c.zh : c.en);
        cb.type = 'button';
        cb.addEventListener('click', () => { activeCat = c.id; renderHomeToolbox(); });
        cats.append(cb);
      }
      bar.append(sbox, cats);
      nodes.push(bar);

      const q = query.trim().toLowerCase();
      const filtered = TOOLS.filter(t => {
        if (activeCat !== 'all' && t.cat !== activeCat) return false;
        if (!q) return true;
        return `${t.id} ${t.zh} ${t.en} ${t.descZh} ${t.descEn} ${t.kw}`.toLowerCase().includes(q);
      });
      const grid = el('div', 'home-tb-grid');
      if (filtered.length) {
        for (const t of filtered) grid.append(makeCard(t, zh));
      } else {
        const empty = el('div', 'home-tb-sub', zh ? '没有匹配的工具' : 'No matching tools');
        empty.style.padding = '12px 4px';
        grid.append(empty);
      }
      nodes.push(grid);
    } else {
      const grid = el('div', 'home-tb-grid top5');
      for (const t of getTopTools(5)) grid.append(makeCard(t, zh));
      nodes.push(grid);
    }

    host.replaceChildren(...nodes);
    if (keepFocus) {
      const ni = document.getElementById('home-tb-q');
      if (ni) {
        ni.focus();
        if (selStart != null) try { ni.setSelectionRange(selStart, selStart); } catch {}
      }
    }
  }

  function setExpanded(v) {
    expanded = !!v;
    renderHomeToolbox();
  }

  const toolsVer = () => {
    const v = document.querySelector('meta[name="webide-tools-v"]')?.content || '';
    return v && v !== '%TOOLS_V%' ? v : '';
  };
  const verUrl = u => { const v = toolsVer(); return v ? `${u}?v=${encodeURIComponent(v)}` : u; };

  function loadCssOnce() {
    if (cssLoaded) return Promise.resolve();
    cssLoaded = true;
    return new Promise((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = verUrl('/tools/tools.css');
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
  }

  function ensureShell() {
    if (window.WebIDEToolboxShell) return Promise.resolve(window.WebIDEToolboxShell);
    if (shellPromise) return shellPromise;
    const shellSrc = verUrl('/tools/shell.js');
    shellPromise = Promise.all([
      loadCssOnce(),
      window.webideHost?.loadJs ? window.webideHost.loadJs(shellSrc) : loadScriptFallback(shellSrc),
    ]).then(() => window.WebIDEToolboxShell);
    return shellPromise;
  }

  function loadScriptFallback(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    });
  }

  async function ensureSidebar() {
    try {
      const shell = await ensureShell();
      shell.renderSidebar();
    } catch (e) {
      window.webideHost?.toast?.(`Toolbox load failed: ${e.message}`, 'error');
    }
  }

  async function openTool(id, opts = {}) {
    if (!id) {
      window.webideHost?.openToolsSidebar?.();
      return ensureSidebar();
    }
    const targetId = TOOL_MAP.has(id) ? id : getTopTools(1)[0].id;
    recordUsage(targetId);
    try {
      const shell = await ensureShell();
      await shell.open(targetId, opts);
    } catch (e) {
      window.webideHost?.toast?.(`Toolbox load failed: ${e.message}`, 'error');
    }
  }

  // Probe restored sessionStorage companion once for sysTools capability
  (async function syncRestoredComp() {
    const comp = window.webideHost?.getComp?.();
    if (comp && comp.base && comp.sysTools === undefined) {
      try {
        let h = null;
        try { h = await window.webideHost?.compApi?.('/info'); } catch {}
        if (!h?.ok) h = await (await fetch(comp.base + '/health')).json();
        if (h?.ok) {
          comp.sysTools = !!h.sysTools;
          comp.ssh = !!(h.ssh || h.sysTools);
          comp.native = !!h.native;
          if (h.platform) comp.platform = h.platform;
          if (h.root) comp.root = h.root;
          renderHomeToolbox();
        }
      } catch {}
    }
  })();

  window.addEventListener('webide:lang', renderHomeToolbox);
  window.addEventListener('webide:comp', renderHomeToolbox);

  window.WebIDEToolbox = {
    TOOLS,
    CATEGORIES,
    TOOL_MAP,
    getTopTools,
    recordUsage,
    renderHomeToolbox,
    setExpanded,
    isExpanded: () => expanded,
    ensureSidebar,
    open: openTool,
    getToolSubdomain: toolSubdomain,
    getToolHost,
    getToolUrl,
    getBaseDomain,
    detectInitialTool,
  };

  function bootHomeAndSidebar() {
    renderHomeToolbox();
    const initId = detectInitialTool();
    if (initId && TOOL_MAP.has(initId)) {
      openTool(initId);
      return;
    }
    const vt = document.getElementById('view-tools');
    if (vt && !vt.hidden) ensureSidebar();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootHomeAndSidebar, { once: true });
  } else {
    bootHomeAndSidebar();
  }
})();
