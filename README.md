# WebIDE

**Open. Private. Light. · 开放 · 隐私 · 轻量**

🌐 **在线体验 / Live App**: **[https://mywebide.com](https://mywebide.com/)** · [English Guide](https://mywebide.com/en) · [中文介绍](https://mywebide.com/zh) · [`llms.txt`](https://mywebide.com/llms.txt) · [`llms-full.txt`](https://mywebide.com/llms-full.txt)

[中文文档](#中文文档) | [English Documentation](#english-documentation)

---

<a id="中文文档"></a>

## 中文文档

一个轻量的隐私优先本地浏览器 IDE 与 98 款浏览器工具合集：**所有用户数据、工作区文件、目录句柄与 Git 快照均仅存储在当前浏览器本地（IndexedDB + File System Access API）**，绝不上传至服务端或在不同 Web 客户端之间共享。服务端（[bridge.mjs](bridge.mjs)）仅作为无状态静态页面托管与公共只读 CORS 转发代理，前端单页应用（[web/index.html](web/index.html) 薄壳 + [web/app.js](web/app.js) / [web/app.css](web/app.css)，第三方依赖全部自托管于 [web/vendor/](web/vendor/)、版本锁定）基于 Monaco Editor 与 xterm.js 构建，应用 CSP 的 `script-src` 仅允许同源与 `blob:`（以及 Cloudflare 无 Cookie 页面统计脚本），`frame-src` 额外仅放行 `https://*.puter.com` 用于隔离嵌入 HeyPuter/everything 开源在线应用，不再放行任何其他 CDN 域或 `'unsafe-inline'`。

> **核心特性一览**：免费开源、零注册、服务端零存储；支持本地目录直连（Chrome/Edge）、公开/私有 GitHub 与自建 GitLab；内置 98 款支持独立二级子域名直达的工具（41 款纯前端本地运行 + 48 款 [HeyPuter/everything](https://github.com/HeyPuter/everything) 开源在线应用 + 9 款可选本机 Companion 驱动的 Web SSH 与系统运维工具）；VS Code 插件功能与翻译小工具已暂时下线以收紧隐私边界；支持 `npx webcoder` 一键启动与 Docker + Caddy 自动 HTTPS。

### 目录结构

| 文件 | 说明 |
| --- | --- |
| [bridge.mjs](bridge.mjs) | 无状态本地 HTTP 服务与公共 CORS 透传代理（默认监听 `127.0.0.1:47321`），仅负责托管前端页面及转发对 GitHub 公开只读资源的请求；**不读写服务器本地目录、不保存状态、不生成服务端 Shell/进程**（VS Code 插件代理 `/proxy/ext/*` 已暂时下线） |
| [web/index.html](web/index.html) + [web/app.js](web/app.js) / [web/app.css](web/app.css) | WebIDE 前端单页应用（已从单文件拆分：HTML 只作薄壳，逻辑与样式为独立文件，由 bridge 以 ETag/静态缓存方式托管），内置 IndexedDB 虚拟文件系统（`webide-browser-v1`）、File System Access API 本地目录接入、纯前端 ZIP 解包/导出、极简首页、资源管理器、全文搜索、浏览器侧 Source Control、多工程任务栏、Monaco 编辑器、Diff 视图与浏览器沙箱终端（VS Code 插件市场 UI 已暂时隐藏禁用） |
| [web/ext-host.html](web/ext-host.html) / [web/ext-host.js](web/ext-host.js) | 原 VS Code 插件沙盒宿主（**当前已暂时下线**，服务端返回 `404`，客户端不再加载或执行任何第三方扩展代码） |
| [web/vendor/](web/vendor/) | 自托管的第三方依赖（Monaco 0.52.2、xterm 5.5.0、markdown-it 14.1.0、Prettier 3.3.3，版本见 `vendor/VERSIONS.txt`），bridge 以一年不可变缓存托管，IDE 可完全离线加载，不再运行时请求 cdnjs/jsDelivr |
| [web/tools/](web/tools/) | 内置开发者工具箱（98 款工具）：工具清单与首页常用 Top 5 入口（`manifest.js`）、多标签面板与侧栏壳层（`shell.js` / `tools.css`）及按需懒加载的功能模块（`dev.js`、`extra.js`、`media.js`、`docs.js`、`android.js`、`miniprogram.js`、`telegram.js`、`douyin.js`、`remote.js`、`ssh.js`、`sys.js`、`everything.js`） |
| [site/launch.html](site/launch.html) | 独立入口页，点击 **Open WebIDE** 直接跳转到本地 IDE 服务地址 `http://127.0.0.1:47321/` |
| [Dockerfile](Dockerfile) / [docker-compose.yml](docker-compose.yml) / [Caddyfile](Caddyfile) | 容器化单机部署配置（Node 22 Alpine + Caddy 自动 HTTPS 反向代理，内存限制 512MB） |
| [.env.example](.env.example) | 公网部署与反爬虫/IP 限流环境变量模板 |
| [test/test.mjs](test/test.mjs) | 端到端自检脚本，验证无状态服务端安全策略、零磁盘持久化、`blob:` CSP、公网 Host 校验、反爬虫与 IP 限流及旧版写接口移除 |
| [test/mock-acp.mjs](test/mock-acp.mjs) | 保留的测试用 Mock ACP 脚本（当前浏览器隐私模式下默认不启用服务端 Agent 执行） |
| [companion/companion.mjs](companion/companion.mjs) | **可选**的本地执行层（用户在自己机器上手动运行，零依赖）：仅监听回环地址、启动时选定一个根目录、配对令牌鉴权，为 IDE 提供真实 Shell 终端（WebSocket）、真实 git 与该目录内的文件读写；bridge 服务端本身仍不执行任何代码 |
| [package.json](package.json) / [bin/webcoder.mjs](bin/webcoder.mjs) | npm 包定义与一键启动 CLI：`npx webcoder` 后台启动（自动找空闲端口、打开浏览器），另有 `status` / `stop` / `update` 子命令 |

### 快速启动

运行要求：Node.js（支持 ES Module 与内置 `fetch`）与现代桌面浏览器（支持 `IndexedDB` 与 `DecompressionStream('deflate-raw')`；Chrome / Edge 额外支持 `showDirectoryPicker` 直接读写本机目录）。

**一键启动（npm CLI）**：发布到 npm 后一条命令即可（包名 `webcoder`）：

```sh
npx webcoder            # 后台启动、自动找空闲端口（47321 起）、自动打开浏览器
webcoder status         # 查看运行状态与地址
webcoder stop           # 停止后台实例
webcoder update         # 更新（git 检出走 git pull，全局安装走 npm install -g webcoder@latest）
```

CLI 的运行状态记在 `~/.webcoder/run.json`、日志在 `~/.webcoder/bridge.log`；`webcoder start --port N` 可指定端口，`--no-open` 可不打开浏览器。从源码运行时把 `webcoder` 换成 `node bin/webcoder.mjs` 即可，行为一致。

手动启动：

1. 启动无状态 WebIDE 托管服务：
   ```sh
   node bridge.mjs
   ```
2. 浏览器访问：
   ```
   http://127.0.0.1:47321/
   ```
   如需独立静态启动页，也可运行 `python3 -m http.server 8000 -d site` 后访问 `http://localhost:8000/launch.html`。

#### 公网容器部署（方案二：Docker + Caddy 自动 HTTPS）

```sh
cp .env.example .env
# 修改 .env 中的 WEBIDE_DOMAIN 与 WEBIDE_PUBLIC_HOSTS 为你的域名（如 ide.example.com）
docker compose up -d --build
```

内置零鉴权防护（无需密码即可直接打开，同时防止代理带宽被刷）：
- **SEO / AEO / GEO 与反爬虫**：公开页面 `/`、`/en`、`/zh`（中英文落地页，含 `WebApplication`、`ItemList`（全部 98 款工具，按类别映射 `DeveloperApplication` / `BusinessApplication` / `DesignApplication` / `UtilitiesApplication` / `GameApplication`）、`HowTo` 与 11 问 `FAQPage` 结构化数据）、`/llms.txt`、`/llms-full.txt` 与 `/sitemap.xml` 允许主流搜索引擎与 AI 答案/生成式检索爬虫（Googlebot、Google-Extended、Bingbot、Baiduspider、Sogou、GPTBot、OAI-SearchBot、ClaudeBot、PerplexityBot、DeepSeekBot、Applebot-Extended 等）抓取，并可读取渲染页面所需的静态脚本与样式；每个工具子域名（`<id>.mywebide.com`）自动注入独立的标题、关键词、`WebApplication + BreadcrumbList + FAQPage` JSON-LD、语义化 `<noscript>` 摘要与专属 `/sitemap.xml`；主站 `/sitemap.xml` 同时列出全部 98 个工具子域名；`www.<域名>` 的公开页面在裸域名也受服务时 301 跳转到裸域名；`/robots.txt` 屏蔽 `/proxy/`、`/session` 与 `/tls-ask`，canonical / hreflang 按请求域名自动生成绝对地址。其他爬虫/脚本 UA（`Scrapy`、`python-requests`、`curl`、SEO 抓取器等）及所有爬虫访问 `/session`、`/proxy/*` 时一律拦截；`/session` Token 绑定客户端 IP 与 UA 哈希（2 小时滑动失效）。预发布/私有部署可设 `WEBIDE_NOINDEX=1` 恢复全站 `Disallow: /` + `noindex`。
- **单 IP 频率与流量限制**：触发上限返回 `429` 与 `Retry-After`（页面 `WEBIDE_RL_PAGE=120`/分钟、会话 `WEBIDE_RL_SESSION=20`/分钟、搜索/元信息 `WEBIDE_RL_PROXY=60`/分钟、ZIP/VSIX 下载 `WEBIDE_RL_DL=15`/分钟且单 IP 每 10 分钟下载总量上限 `WEBIDE_RL_DL_MB=500` MB）。

#### 环境变量与浏览器存储分布
- `WEBIDE_PORT` / `PORT`：HTTP 服务监听端口，默认 `47321`。
- `WEBIDE_HOST`：服务绑定地址，默认 `127.0.0.1`（容器部署设为 `0.0.0.0`）。
- `WEBIDE_PUBLIC_HOSTS`：允许公网访问的域名白名单（逗号分隔，如 `ide.example.com,www.ide.example.com`）。
- `WEBIDE_TOOL_DOMAIN`：可选的工具独立二级子域名基础域名（逗号分隔，如 `example.com` 或 `tools.example.com`）；不填时自动从 `WEBIDE_PUBLIC_HOSTS` 推导（`docker-compose.yml` 中 Caddy 默认回退到 `WEBIDE_DOMAIN`），本机始终内置支持 `*.localhost`。`Caddyfile` 已默认启用泛域名 `on_demand_tls`（`ask http://webide:47321/tls-ask`），配置泛域名 DNS（`*.example.com`）后即可自动为全部工具子域名签发 HTTPS 证书。
- `WEBIDE_TRUST_PROXY`：置于 Caddy/Nginx 后方时设为 `1`，从反向代理覆盖写入的 `X-Real-IP`（或 `X-Forwarded-For` 最后一跳）解析真实客户端 IP。不信任 `CF-Connecting-IP`（客户端可伪造）；前面再套 Cloudflare 时，请让反向代理只接受 Cloudflare IP 并用 `CF-Connecting-IP` 设置 `X-Real-IP`。
- `WEBIDE_ORIGINS`：允许访问的额外来源列表（逗号分隔）。
- `WEBIDE_RL_PAGE` / `WEBIDE_RL_SESSION` / `WEBIDE_RL_PROXY` / `WEBIDE_RL_DL` / `WEBIDE_RL_DL_MB` / `WEBIDE_ALLOW_BOTS`：按单 IP 调节限流阈值及爬虫放行开关（测试用）。
- **浏览器端 IndexedDB（`webide-browser-v1`，v2）**：按浏览器 Profile 与 Origin 严格隔离，包含 `projects`（工程元数据与本地 `FileSystemDirectoryHandle`）、`files`（GitHub 克隆及浏览器导入文件内容）、`snapshots`（浏览器侧基线快照的**清单**：每路径仅存 SHA-256 哈希/大小/etag，不再内嵌文件内容）、`blobs`（内容寻址 Blob 索引）、`extensions`（已下载并解包的 VS Code 插件与主题/语法/片段/Web Bundle）和 `meta`（多工程顺序与活跃状态）。Blob 字节优先存入 **OPFS**（`webide-blobs/`，浏览器支持时），否则存 IndexedDB `blobs`；相同内容只存一份，提交快照只写变化的 Blob（增量 + 去重），无引用的 Blob 会被回收。旧版内嵌内容的快照记录继续可读。
- **浏览器端 `localStorage`**：仅保存布局偏好（`webidePrefs`）、当前配色主题键（`webideTheme`）、扩展配置键值，以及开发者工具箱本地状态（工具使用频次、自定义片段、便签、日程、AI 配置、Hosts 分组与可选主密码 PBKDF2 + AES-GCM-256 加密的 SSH 主机/密码保险库）。

### 核心架构与隐私隔离设计

#### 1. 全量浏览器本地存储与跨端绝对隔离（零服务端存储）
- **杜绝跨 Web 端越权读取**：服务端不再维护任何全局 `root`、工作区列表或 `$HOME` 文件浏览接口（已彻底移除 `/root`、`/projects`、`/fs/*`、`/git/*`、`/term/*`、`/agent/*`、`/ext/install` 等服务端状态/磁盘接口）。不同浏览器标签页、无痕窗口或不同 Origin（如 `127.0.0.1` 与 `localhost`）之间完全隔离，无法窥探彼此或宿主机的任何代码目录与已装插件。
- **双模本地仓库打开（兼容 Safari / Chrome / Edge）**：
  - 支持 Chromium 原生 **File System Access API**（`window.showDirectoryPicker({ mode: 'readwrite' })`），目录句柄直接保存在浏览器 IndexedDB 中；
  - 在 Apple Safari 等不支持 `showDirectoryPicker` 的浏览器中，通过兼容优化的 `<input type="file" webkitdirectory>` 或直接从 macOS Finder **拖拽文件夹到首页 / 资源管理器**（`webkitGetAsEntry()`）将本地工程分批导入浏览器 IndexedDB，全程不上传任何文件内容到服务器。
- **GitHub 仓库纯前端拉取**：通过无状态只读代理 `/proxy/github/meta` 与 `/proxy/github/archive` 拉取公开仓库 `.zip` 压缩流，由前端纯 JS `unzipBytes()`（基于浏览器原生 `DecompressionStream('deflate-raw')`）在内存中解压并直接写入浏览器 IndexedDB（`files` 与 `snapshots`）。
- **GitHub 私有仓库浏览（访问令牌，浏览器直连）**：在「从 GitHub 打开」对话框展开 **Private repository access**，粘贴只读的 GitHub 访问令牌（推荐 [Fine-grained token](https://github.com/settings/personal-access-tokens/new)，仅授予目标仓库 **Contents: Read + Metadata: Read**；经典令牌需 `repo` 权限）。令牌只保存在当前浏览器标签页的 `sessionStorage`（关闭标签页即清除，**从不写入 `localStorage`**；旧版本留在 `localStorage` 的副本会在启动时自动删除），且**只发送给 `api.github.com`，不经过 WebIDE 服务端**，沙盒中的插件代码也无法读取它。配置令牌后，克隆与拉取由浏览器直接调用 GitHub API：仓库信息 → 分支 → 递归文件树，然后用 GraphQL 每批约 80 个文件下载文本内容，二进制文件走 REST raw blob（单文件上限 5MB、总量 80MB、最多 20000 个文件）。可随时在对话框或命令面板 `GitHub: Forget Access Token` 中删除令牌。
  - 为什么不用 SSH 密钥 / 本地 git：浏览器无法建立 SSH 连接，若由服务端代持私钥则违背「服务端零状态、零凭据」的隐私设计；而网页无法调用用户电脑上的 git。已在本机用 SSH 克隆的私有仓库，可直接通过 **打开本地仓库** 浏览（桌面 Chrome/Edge）。
- **自建 GitLab（服务器地址 + 访问令牌，浏览器直连）**：点击首页 **从 GitLab 打开**、任务栏 **GitLab** 按钮或命令 `Git: Clone from GitLab (Self-Hosted)…`，在对话框中选择 **GitLab（自建）**，填写服务器地址（如 `https://gitlab.example.com`，支持端口与子路径部署 `https://git.corp.com/gitlab`）和项目（`group/subgroup/project`，或直接粘贴 HTTPS / `git@host:group/project.git` 克隆地址），私有项目再填写具有 **`read_api`** 权限的个人访问令牌（对话框中的链接可直接打开你的 GitLab 令牌创建页）。浏览器直接调用该服务器的 `/api/v4`：项目信息 → `repository/archive.zip` 一次性下载整个分支（上限 80MB）→ 在浏览器内解压写入 IndexedDB；拉取、分支列表、提交历史、提交详情与分支切换与 GitHub 工程一致。令牌按服务器地址分别保存在当前浏览器会话中（`sessionStorage` 的 `webideGlTokens`，关闭标签页即清除，与 GitHub 令牌一致），只通过 `PRIVATE-TOKEN` 请求头发送给该 GitLab，**不经过 WebIDE 服务端**；已有工程可在源代码管理中点击远程地址旁的 ✎ 改为连接 GitLab 远程。
  - 网络要求：GitLab 的 `/api/v4` 默认允许跨域（无 Cookie）访问，因此内网 GitLab 只要**当前设备能访问到**（公司内网 / VPN）即可，无需对公网开放。通过公网 / HTTPS 访问 WebIDE 时，GitLab 必须使用 HTTPS 且证书受浏览器信任（浏览器会拦截 HTTPS 页面对 `http://` 的请求，公网部署的 CSP 也不放行明文 HTTP）。**只有 HTTP 的内网 GitLab 可在本机运行 WebIDE 后直连**：`npx webcoder`（或 `node bridge.mjs`）后用 `http://127.0.0.1:端口` 打开，服务端识别到是本机直接访问（Host 为 127.0.0.1 / localhost、来源为回环地址且没有反向代理头）时，才会下发允许 `http:` 的 CSP。项目部署令牌（Deploy Token）不能调用 API，请使用个人 / 项目 / 群组访问令牌（`read_api`）。

#### 2. 品牌 Logo、极简首页与深空曜黑视觉风格
- **左上角 Logo 导航**：活动栏顶部内置品牌 Logo 按钮（`#act-home`），任意工作区下点击即可切换回首页，再次点击或点击侧栏图标即可回到工作区。
- **极简初始页**：首页 `#home` 隐藏左右侧栏，仅保留 **Open. Private. Light.（开放 · 隐私 · 轻量）** Slogan、**打开本地仓库**（`#home-open-local`）、**从 GitHub 打开**（`#home-open-github`）、**从 GitLab 打开**（`#home-open-gitlab`）与快捷键指引。
- **中英文界面一键切换**：界面右上角的 `中 | EN` 小按钮可即时切换语言（也可在命令面板运行 `View: Switch Language`），选择保存在浏览器本地；首次访问按浏览器语言自动选择。翻译只作用于界面文字（按钮、菜单、命令面板、提示、对话框），不会改动文件名、代码、搜索结果等用户内容；中文模式下命令面板支持中英文关键字过滤。
- **移动端自适应阅读模式（竖屏 `< 768px`，或横屏手机高度 `<= 500px`）**：手机端自动切换为底部导航栏 + 左侧滑出抽屉（资源管理器 / 全文搜索 / Source Control / 快速文件跳转）与单列全屏代码视图。代码以阅读优先：默认自动换行、隐藏 Minimap / 折叠栏 / 概览标尺 / Sticky Scroll，默认只读（不弹出软键盘），点击「编辑」进入编辑、「完成」退出；Markdown 默认全屏渲染预览，可一键在「预览 / 源码」间切换，预览针对小屏优化（正文 15px、表格横向滚动且不再逐字断行、代码块通栏）；Diff 自动改为内联视图；横屏手机自动压缩顶部/底部栏高度。扩展市场与 Agent 面板在手机端隐藏。
- **统一视觉体系**：深空曜黑（`#060608` / `#0d0d12` / `#111118`）、微网格环境光晕、毛玻璃弹窗与紫蓝青渐变高亮（`#8b5cf6` → `#3b82f6` → `#06b6d4`）。

#### 3. 多工程任务栏与资源休眠机制
- **任务栏多工程切换**：底部状态栏上方集成工程任务栏（`#ws-bar`），支持同时打开多个本地或 GitHub 工程并在任务栏中切换（显示活跃/休眠状态标识、未保存提示点、新增与关闭按钮），顺序持久化于 IndexedDB `meta`。
- **非活跃工程资源休眠（`hibernateCurrent()`）**：
  - 释放非活跃工程的 Monaco `ITextModel` 与内存文件缓存 `_fileMap`，仅在内存暂存未保存草稿文本与光标/滚动视图状态；
  - 清空资源管理器、搜索结果与 Source Control DOM 节点；
  - 销毁非活跃工程的 `xterm.js` 实例（保留虚拟终端会话历史与当前路径），唤醒时按需懒加载恢复；关闭工程时同步清理对应 IndexedDB 工程文件与快照。

#### 4. VS Code 插件市场（当前暂时下线）
为进一步收紧隐私与安全边界（防止第三方插件同时拥有工作区文件读取与 HTTPS 出网能力），**VS Code 插件市场与扩展宿主当前已暂时下线**：
- 服务端 [bridge.mjs](bridge.mjs) 已下线 `/proxy/ext/search`、`/proxy/ext/vsix` 与 `/ext-host.html` / `/ext-host.js`（均返回 `404`）；
- 客户端 [web/app.js](web/app.js) 通过 `EXTENSIONS_ENABLED = false` 隐藏入口、快捷键与命令面板条目，并跳过加载与激活任何本地已缓存的扩展代码；
- 待后续完成沙盒出网隔离策略评审后再按需恢复。

#### 5. 浏览器侧 Source Control、大纲/诊断、Markdown 预览与交互加固
- **Problems 诊断、Outline 大纲与跨文件跳转**：底部面板新增 **Problems** 选项卡实时汇总工作区诊断，资源管理器下方新增 **Outline** 折叠大纲快速跳转符号；内置 TypeScript/JS 工作区类型索引、`registerEditorOpener` 跨文件 **Go to Definition** 与 **Prettier** 代码格式化。
- **Markdown 侧边实时预览**：打开 `.md` 文件时支持通过面包屑栏开关或右键菜单开启右侧实时渲染预览（含双向滚动同步）。
- **Auto Save 与 Local File History**：支持切换 **Auto Save** 自动保存，以及在浏览器内保存与回溯单文件编辑历史快照并查看 Diff。
- **浏览器侧 Diff 与本地快照提交**：通过比对当前工作区文件与 IndexedDB `snapshots` 基线自动识别新增/修改/删除文件，点击即可在 Monaco DiffEditor 查看对比，支持暂存、取消暂存、丢弃更改、本地提交记录、从 GitHub 拉取更新，以及点击 **Export ZIP** 纯前端打包导出整个工程。
- **GitHub / GitLab 分支与提交历史**：关联 GitHub 或自建 GitLab 远程的工程，在源代码管理中会显示 **分支** 列表（标注默认 / 当前 / 受保护分支）和所选分支的 **提交** 历史（每页 30 条，可加载更多）。点击分支只查看它的历史，点击 ⇄ 才会切换工作区到该分支（有未提交更改时先确认；本地文件夹工程不提供切换，以免覆盖磁盘文件）。点击提交会在编辑区打开详情：完整提交信息、作者与时间、SHA（可复制）、父提交（可跳转）、增删统计和每个文件的彩色 Diff（手机端自动换行）。数据由浏览器直接请求 GitHub / GitLab API：GitHub 公开仓库无需令牌（每小时 60 次），私有仓库使用已保存的访问令牌。
- **浏览器内置沙箱终端**：基于 `xterm.js` 提供纯前端命令环境（`help`、`pwd`、`ls`、`cd`、`cat`、`head`、`touch`、`mkdir`、`rm`、`find`、`git status|log`、`clear`），仅操作当前浏览器工作区。
- **输入法与弹窗交互安全**：全输入框支持 `composing(e)` 防 IME 误触；`quickOpen()` 打开前自动清除触发按钮焦点并延迟关闭执行，避免 `Enter` 关闭弹窗时误二次触发开启按钮。

#### 6. 可选本地 Companion 执行层（真实 Shell / Git，服务端仍零执行）
浏览器沙箱终端只能操作浏览器内工作区；需要真实 Shell、真实 `git` 与真实文件夹时，可在**自己机器上**手动运行零依赖的 companion（它不是服务端的一部分，bridge 永远不启动它、也不执行任何代码）：
```sh
node companion/companion.mjs --root ~/my-project   # 可选 --port 47399 / --agent-cmd "pi --acp"
```
- **安全模型**：仅绑定 `127.0.0.1`、只服务启动时 `--root` 选定的一个目录（路径逃逸与符号链接逃逸均拒绝）、所有请求都要带启动时打印的配对令牌（页面端只存 `sessionStorage`）、仅接受回环来源的浏览器跨域请求；未鉴权的 `GET /health` 仅返回最小存活与能力标记（不暴露本机 `root` 路径、`platform` / `arch` 等敏感信息），完整元信息仅通过鉴权后的 `GET /info` 返回；应用 CSP 的 `connect-src` 也只额外放行回环地址。`--agent-cmd` 可选，用于把本地 ACP Agent 的 stdio 以 WebSocket 透传给页面。
- **页面接入**：命令面板 `Companion: Connect…` 输入地址与令牌完成配对；`Terminal: New Companion Terminal` 打开真实 Shell 终端（装有可选依赖 `node-pty` 时为真 PTY，否则管道模式）；另有 `/exec`、`/git`、`/fs/*` HTTP 接口供页面调用真实命令与文件操作。启动时附加 `--enable-ssh` 可启用内置 **Web SSH 终端**，附加 `--enable-sys-tools` 可同时启用 SSH 与全部 8 款本机系统运维工具；`companion/native/` 下的独立 Go 原生二进制同样完整支持 `--enable-sys-tools`，无 Node.js 环境下可通过 `/companion/install-sys.sh`（或 `.ps1` / `/companion/install-sys/<toolId>.sh`）自动检测并免 Node 一键启动或手动下载对应平台二进制。
- **自检覆盖**：`test/test.mjs` 会真实启动 companion 并验证令牌鉴权、根目录 confinement、exec/git 与 WebSocket 终端回显。

### 内置开发者工具箱（98 款工具）

- **快捷入口**：首页底部 **《开发者工具箱》** 默认展示最常使用的 Top 5 工具（初始为 `json`、`encoder`、`regex`、`timestamp`、`jwt`，按本地使用频次自动排序，点击 **全部** 可展开搜索与 8 大分类筛选）；也可通过左侧活动栏工具图标或命令面板 `Developer Toolbox: Open` / `Developer Toolbox: Show All Tools on Home` 打开。
- **独立二级子域名直达**：全部 98 款工具均分配了独立的二级子域名（线上 `https://<id>.mywebide.com/`，本机 `http://<id>.localhost:47321/` 零配置即开即用）。点击下表任意子域名链接、首页工具卡片底部链接或工具标签页顶部链接即可直达对应工具；自托管时只需配置泛域名 DNS（`*.example.com`），[Caddyfile](Caddyfile) 已默认启用 `on_demand_tls`（通过 `/tls-ask` 自动鉴权放行已知工具子域名、拒绝未知子域名）为全部子域名提供 HTTPS。
- **架构与编辑器联动**：每个工具都在编辑器区以独立标签页打开，按分类懒加载脚本模块（`dev.js`、`extra.js`、`media.js`、`docs.js`、`android.js`、`miniprogram.js`、`telegram.js`、`douyin.js`、`remote.js`、`ssh.js`、`sys.js`、`everything.js`）；支持编辑器双向读写的 15 款文本工具顶部均提供 **`↙ 从编辑器读取`** 与 **`↗ 写入编辑器`** 一键互通按钮。
- **隐私分层**：包含 **41 款纯前端本地工具**（含浏览器原生 P2P WebRTC 远程桌面控制，所有编解码、文档/PDF/图片/录屏截图/APK 架构检查等处理均完全在浏览器本地完成，不上传任何数据）、**48 款 [HeyPuter/everything](https://github.com/HeyPuter/everything) 开源在线应用**（`*.puter.com`，通过开启 `credentialless`、`referrerpolicy="no-referrer"` 且禁止 `allow-top-navigation` 的独立跨源 iframe 沙箱嵌入，无法读取 WebIDE 本地工作区、Cookie 或令牌，并支持一键独立窗口打开）以及 **9 款本机 Companion 驱动工具**（WebIDE 服务端自身仍零执行；其中 SSH 终端需 `--enable-ssh` 或 `--enable-sys-tools`，其余 8 款系统运维工具与远程桌面可选键鼠注入需 `--enable-sys-tools`）。

> 注：上游 [HeyPuter/everything](https://github.com/HeyPuter/everything) 列出的 `Expenses`、`Assets`、`Field Service` 与 `Property Management` 4 个应用当前尚未提供可用在线地址（返回 `404`），待上游上线后再按需接入。

#### 开发工具（21 款 · 20 款纯前端本地 + 1 款 HeyPuter 在线应用）

| 名称 | ID | 二级子域名（点击直达） | 说明 | 编辑器互通 |
| --- | --- | --- | --- | --- |
| JSON 工具 & 模型 | `json` | [json.mywebide.com](https://json.mywebide.com/) | 格式化、校验、排序与多语言模型生成（Swift / TypeScript / Go / Python / Rust / Java） | 双向读写 |
| 编码转换 | `encoder` | [encoder.mywebide.com](https://encoder.mywebide.com/) | Base64 / URL / Unicode / HTML / Hex 编解码 | 双向读写 |
| JWT 解码验签 | `jwt` | [jwt.mywebide.com](https://jwt.mywebide.com/) | 解析 Header/Payload、过期时间与 HMAC（HS256）验签 | 双向读写 |
| 时间戳转换 | `timestamp` | [timestamp.mywebide.com](https://timestamp.mywebide.com/) | 实时 Unix 秒/毫秒、ISO8601 与多时区对照 | 双向读写 |
| UUID & 强密码 | `generator` | [generator.mywebide.com](https://generator.mywebide.com/) | 批量 UUID v4、NanoID 与高熵密码生成 | — |
| Hash / 文件校验 | `hash` | [hash.mywebide.com](https://hash.mywebide.com/) | MD5 / CRC32 / SHA-1/256/512、HMAC 与文件摘要比对 | 双向读写 |
| 正则测试器 | `regex` | [regex.mywebide.com](https://regex.mywebide.com/) | 实时高亮匹配、捕获组详情与替换预览 | 双向读写 |
| 文本对比 Diff | `diff` | [diff.mywebide.com](https://diff.mywebide.com/) | 逐行差异对比（支持切换 Monaco Diff 视图） | 双向读写 |
| Cron 表达式 | `cron` | [cron.mywebide.com](https://cron.mywebide.com/) | 语义解读与未来 10 次触发时间推演 | — |
| 进制转换 & 位运算 | `numbase` | [numbase.mywebide.com](https://numbase.mywebide.com/) | 二/八/十/十六/36 进制 BigInt 与位运算 | — |
| JSON↔YAML↔Props | `formatconv` | [formatconv.mywebide.com](https://formatconv.mywebide.com/) | JSON / YAML / Java Properties 双向格式互转 | 双向读写 |
| 二维码生成与解码 | `qrcode` | [qrcode.mywebide.com](https://qrcode.mywebide.com/) | 离线生成 PNG/SVG 二维码与图像识别解码 | 双向读写 |
| 取色 & 色阶对比度 | `colorlab` | [colorlab.mywebide.com](https://colorlab.mywebide.com/) | 屏幕吸管、Tailwind 色阶与 WCAG 对比度 | — |
| 文本统计 & 命名转换 | `textstat` | [textstat.mywebide.com](https://textstat.mywebide.com/) | 字数字节统计、去重排序与驼峰/蛇形转换 | 双向读写 |
| CIDR 子网计算 | `cidr` | [cidr.mywebide.com](https://cidr.mywebide.com/) | IPv4 网段、掩码、广播与可用主机范围 | — |
| Unix 权限计算 | `chmod` | [chmod.mywebide.com](https://chmod.mywebide.com/) | `755` / `rwxr-xr-x` / setuid 交互式双向换算 | — |
| SQL 格式化 | `sql` | [sql.mywebide.com](https://sql.mywebide.com/) | 关键词大小写规范、缩进美化与语句压缩 | 双向读写 |
| 测试假数据生成 | `mockdata` | [mockdata.mywebide.com](https://mockdata.mywebide.com/) | 姓名/邮箱/手机号/合规身份证与 Luhn 卡号（JSON/CSV） | — |
| JSONPath 查询 | `jsonpath` | [jsonpath.mywebide.com](https://jsonpath.mywebide.com/) | 交互式 `$.store..price` 路径提取与过滤 | 双向读写 |
| SSL / PEM 证书解析 | `cert` | [cert.mywebide.com](https://cert.mywebide.com/) | 本地解析 PEM 公钥、SAN 域名、有效期与 SHA-256 指纹 | 双向读写 |
| 在线 API 客户端 | `apic` | [apic.mywebide.com](https://apic.mywebide.com/) | HeyPuter/everything 开源 API 客户端（`apic.puter.com`，替代 Postman / Insomnia / Hoppscotch） | 隔离在线 |

#### 效率与 AI（11 款 · 6 款纯前端本地 + 5 款 HeyPuter 在线应用）

| 名称 | ID | 二级子域名（点击直达） | 说明 | 编辑器互通 |
| --- | --- | --- | --- | --- |
| 常用代码片段 | `snippets` | [snippets.mywebide.com](https://snippets.mywebide.com/) | Git / Docker / Shell 速查模板与自定义片段 | — |
| 灵感便签 | `scratchpad` | [scratchpad.mywebide.com](https://scratchpad.mywebide.com/) | 7 色标签页、Markdown 预览、待办与行内算式 | 双向读写 |
| 番茄专注 & 计时 | `focus` | [focus.mywebide.com](https://focus.mywebide.com/) | 番茄钟 / 深度工作 / 正计时计圈与状态栏倒计时 | — |
| 极简农历日历 | `calendar` | [calendar.mywebide.com](https://calendar.mywebide.com/) | 6×7 周数月历、农历节日与本地日程会议直连 | — |
| AI 智能助手 | `ai` | [ai.mywebide.com](https://ai.mywebide.com/) | 本机 Ollama / LM Studio 或 BYOK SSE 流式对话 | 双向读写 |
| 防休眠开关 | `keepawake` | [keepawake.mywebide.com](https://keepawake.mywebide.com/) | 基于 Screen Wake Lock 防止当前屏幕休眠（支持倒计时） | — |
| 待办任务清单 | `tasks` | [tasks.mywebide.com](https://tasks.mywebide.com/) | HeyPuter 开源待办清单（`tasks.puter.com`，替代 Todoist / Microsoft To Do / TickTick） | 隔离在线 |
| 项目管理看板 | `projects` | [projects.mywebide.com](https://projects.mywebide.com/) | HeyPuter 开源看板协作（`projects.puter.com`，替代 Trello / Asana / monday.com） | 隔离在线 |
| 团队知识库 Wiki | `wiki` | [wiki.mywebide.com](https://wiki.mywebide.com/) | HeyPuter 开源文档与知识库（`wiki.puter.com`，替代 Notion / Confluence / Coda） | 隔离在线 |
| 工时追踪 | `timetracking` | [timetracking.mywebide.com](https://timetracking.mywebide.com/) | HeyPuter 开源工时记录（`tt.puter.com`，替代 Toggl Track / Harvest / Clockify） | 隔离在线 |
| 在线问卷调查 | `surveys` | [surveys.mywebide.com](https://surveys.mywebide.com/) | HeyPuter 开源表单与问卷（`survey.puter.com`，替代 SurveyMonkey / Google Forms / Typeform） | 隔离在线 |

#### 文件与媒体（10 款 · 纯前端本地运行）

| 名称 | ID | 二级子域名（点击直达） | 说明 |
| --- | --- | --- | --- |
| API 请求调试器 | `apiclient` | [apiclient.mywebide.com](https://apiclient.mywebide.com/) | cURL 导入/生成、浏览器直连或 Companion 无 CORS 代理 |
| 图片压缩与转换 | `imageopt` | [imageopt.mywebide.com](https://imageopt.mywebide.com/) | 批量缩放压图、PNG/JPEG/WebP 互转与打包下载 |
| PDF 工具箱 | `pdftools` | [pdftools.mywebide.com](https://pdftools.mywebide.com/) | 纯前端图片转 PDF、合并、按页拆分与提取 JPEG |
| 文件批量重命名 | `batchrename` | [batchrename.mywebide.com](https://batchrename.mywebide.com/) | 本地目录或当前工程正则/编号重命名与防冲突撤销 |
| 屏幕 / 标签页录屏 | `recorder` | [recorder.mywebide.com](https://recorder.mywebide.com/) | 倒计时录屏（可选麦克风）、预览与一键下载 |
| 屏幕截图与标注 | `screenshot` | [screenshot.mywebide.com](https://screenshot.mywebide.com/) | 抓取屏幕/窗口/标签页、框选裁剪、马赛克打码、标注与一键复制 |
| Word 在线查看 | `wordview` | [wordview.mywebide.com](https://wordview.mywebide.com/) | 纯浏览器本地只读预览 `.docx` 文档（大纲、表格、图片与纸张模式） |
| Excel 在线查看 | `excelview` | [excelview.mywebide.com](https://excelview.mywebide.com/) | 纯浏览器本地只读预览 `.xlsx` / `.csv` 多工作表、合并单元格与筛选 |
| PPT 在线查看 | `pptview` | [pptview.mywebide.com](https://pptview.mywebide.com/) | 纯浏览器本地只读预览 `.pptx` 幻灯片、缩略图、备注与全屏放映 |
| PDF 在线查看 | `pdfview` | [pdfview.mywebide.com](https://pdfview.mywebide.com/) | 纯浏览器本地高清只读预览 PDF 文档、目录检索、缩放打印与页码跳转 |

#### 系统运维、模拟器与 SSH（14 款 · 5 款浏览器原生 + 9 款需本机 Companion）

| 名称 | ID | 二级子域名（点击直达） | 说明 | Companion 参数 |
| --- | --- | --- | --- | --- |
| Web 安卓模拟器 | `android` | [android.mywebide.com](https://android.mywebide.com/) | 当前页运行 Android 17（wasmdroid Wasm 内核 + OPFS + 内置 Wisp 联网 + 本地 `.apk`/`.apks`/`.xapk`/`.apkm` arm64 预检 + 真机指纹伪装与风控检测套件） | 无需（纯浏览器本地） |
| 微信小程序模拟器 | `miniprogram` | [miniprogram.mywebide.com](https://miniprogram.mywebide.com/) | 纯前端沙箱运行 WXML/WXSS/JS/WXS、rpx 适配、自定义组件、`wx.*` API、5 Tab DevTools 与 ZIP 导入导出 | 无需（纯浏览器本地） |
| Telegram 小程序模拟器 | `telegram` | [telegram.mywebide.com](https://telegram.mywebide.com/) | 手机版 Telegram Mini App 沙箱（WebApp 9.0 SDK、主题变量、安全区标尺、Main/SecondaryButton、HMAC-SHA256 验签与 DevTools） | 无需（纯浏览器本地） |
| 抖音小站模拟器 | `douyin` | [douyin.mywebide.com](https://douyin.mywebide.com/) | 在线预览与量化评估抖音小站 AI 小游戏（PC 键鼠 + 手机多点触控、Feed 安全区遮罩、FPS/合规评分与 Agent 自动化 API） | 无需（纯浏览器本地） |
| 远程桌面控制 | `remote` | [remote.mywebide.com](https://remote.mywebide.com/) | 浏览器原生 P2P WebRTC 远程桌面（60fps 硬件流、二维码直连、手动 SDP、剪贴板与文件互传；内置内存信令 `/remote/signal` 零媒体中转） | 可选 `--enable-sys-tools`（启用真实键鼠注入） |
| SSH 终端 | `ssh` | [ssh.mywebide.com](https://ssh.mywebide.com/) | 仿 Tabby 多标签远程 VPS 终端（本地直连不上云，支持 `~/.ssh/config`、密钥读取、快捷密码粘贴与可选主密码加密保险库） | `--enable-ssh` 或 `--enable-sys-tools` |
| 系统全维监控 | `sysmon` | [sysmon.mywebide.com](https://sysmon.mywebide.com/) | CPU / 内存 / 负载 / 磁盘分区与 Top 进程 | `--enable-sys-tools` |
| 端口进程管理 | `ports` | [ports.mywebide.com](https://ports.mywebide.com/) | TCP 监听端口扫描、快捷打开与一键终止进程 | `--enable-sys-tools` |
| 本地服务管理 | `services` | [services.mywebide.com](https://services.mywebide.com/) | Homebrew Services 与 Docker 容器一键启停 | `--enable-sys-tools` |
| 磁盘空间透视 | `disklens` | [disklens.mywebide.com](https://disklens.mywebide.com/) | 目录体积柱状排行下钻分析，定位占用元凶 | `--enable-sys-tools` |
| 局域网扫码快传 | `lanshare` | [lanshare.mywebide.com](https://lanshare.mywebide.com/) | 二维码 + PIN 局域网网页双向互传文字与文件 | `--enable-sys-tools` |
| 开发缓存清理 | `cacheclean` | [cacheclean.mywebide.com](https://cacheclean.mywebide.com/) | 安全扫描并清理 npm / pnpm / brew / Xcode 等白名单缓存 | `--enable-sys-tools` |
| Hosts 分组切换 | `hosts` | [hosts.mywebide.com](https://hosts.mywebide.com/) | 读取系统 `/etc/hosts`、本地环境分组管理与合成应用 | `--enable-sys-tools` |
| Brew / npm 更新检查 | `updater` | [updater.mywebide.com](https://updater.mywebide.com/) | 扫描 Homebrew 与全局 npm 过时包并一键升级 | `--enable-sys-tools` |

#### 在线办公与协作（14 款 · HeyPuter/everything 开源在线应用）

| 名称 | ID | 二级子域名（点击直达） | 上游应用 | 替代产品 |
| --- | --- | --- | --- | --- |
| 在线电子表格 | `spreadsheet` | [spreadsheet.mywebide.com](https://spreadsheet.mywebide.com/) | [spreadsheet.puter.com](https://spreadsheet.puter.com/?lang=zh-Hans) | Microsoft Excel, Google Sheets, Apple Numbers |
| 在线文档编辑 | `documents` | [documents.mywebide.com](https://documents.mywebide.com/) | [documents.puter.com](https://documents.puter.com/) | Microsoft Word, Google Docs, Apple Pages |
| 在线幻灯片 PPT | `presentation` | [presentation.mywebide.com](https://presentation.mywebide.com/) | [presentation.puter.com](https://presentation.puter.com/) | Microsoft PowerPoint, Google Slides, Apple Keynote |
| 在线协作白板 | `whiteboard` | [whiteboard.mywebide.com](https://whiteboard.mywebide.com/) | [whiteboard.puter.com](https://whiteboard.puter.com/) | Miro, Microsoft Whiteboard, FigJam |
| 在线 PDF 编辑器 | `pdfeditor` | [pdfeditor.mywebide.com](https://pdfeditor.mywebide.com/) | [pdf.puter.com](https://pdf.puter.com/) | Adobe Acrobat, PDF Expert |
| 在线笔记本 | `notes` | [notes.mywebide.com](https://notes.mywebide.com/) | [notes.puter.com](https://notes.puter.com/) | Microsoft OneNote, Evernote, Apple Notes |
| 多维数据表 Records | `records` | [records.mywebide.com](https://records.mywebide.com/) | [records.puter.com](https://records.puter.com/) | Airtable, Microsoft Access, Baserow |
| AI 建站生成器 | `sitebuilder` | [sitebuilder.mywebide.com](https://sitebuilder.mywebide.com/) | [builder.puter.com](https://builder.puter.com/) | Lovable, Replit, v0 |
| 在线视频会议 | `meetings` | [meetings.mywebide.com](https://meetings.mywebide.com/) | [meetings.puter.com](https://meetings.puter.com/) | Zoom, Google Meet, Microsoft Teams |
| 团队即时聊天 | `teamchat` | [teamchat.mywebide.com](https://teamchat.mywebide.com/) | [teamchat.puter.com](https://teamchat.puter.com/) | Slack, Microsoft Teams, Google Chat |
| 在线邮箱 | `email` | [email.mywebide.com](https://email.mywebide.com/) | [email.puter.com](https://email.puter.com/) | Gmail, Microsoft Outlook, Apple Mail |
| 云端通讯录 | `contacts` | [contacts.mywebide.com](https://contacts.mywebide.com/) | [contacts.puter.com](https://contacts.puter.com/) | Google Contacts, Apple Contacts |
| 在线云日历 | `webcal` | [webcal.mywebide.com](https://webcal.mywebide.com/) | [calendar.puter.com](https://calendar.puter.com/) | Google Calendar, Apple Calendar, Outlook Calendar |
| 电子签名 | `signatures` | [signatures.mywebide.com](https://signatures.mywebide.com/) | [sign.puter.com](https://sign.puter.com/) | DocuSign, Adobe Acrobat Sign, Dropbox Sign |

#### 创意设计与工程（10 款 · HeyPuter/everything 开源在线应用）

| 名称 | ID | 二级子域名（点击直达） | 上游应用 | 替代产品 |
| --- | --- | --- | --- | --- |
| Photo Studio 修图 | `photostudio` | [photostudio.mywebide.com](https://photostudio.mywebide.com/) | [ps.puter.com](https://ps.puter.com/) | Adobe Photoshop, Pixelmator |
| Video Studio 视频剪辑 | `videostudio` | [videostudio.mywebide.com](https://videostudio.mywebide.com/) | [vs.puter.com](https://vs.puter.com/) | CapCut, Adobe Premiere Pro, Final Cut Pro, DaVinci Resolve |
| Vector Studio 矢量设计 | `vectorstudio` | [vectorstudio.mywebide.com](https://vectorstudio.mywebide.com/) | [ves.puter.com](https://ves.puter.com/) | Adobe Illustrator, CorelDRAW, Affinity Designer |
| Audio Studio 音频编辑 | `audiostudio` | [audiostudio.mywebide.com](https://audiostudio.mywebide.com/) | [as.puter.com](https://as.puter.com/) | Adobe Audition, Sound Forge |
| Music Studio 音乐制作 | `musicstudio` | [musicstudio.mywebide.com](https://musicstudio.mywebide.com/) | [ms.puter.com](https://ms.puter.com/) | FL Studio, Ableton Live, Logic Pro |
| 3D Studio 三维建模 | `studio3d` | [studio3d.mywebide.com](https://studio3d.mywebide.com/) | [3d.puter.com](https://3d.puter.com/) | Autodesk Maya, SketchUp |
| CAD 二维制图 | `cad` | [cad.mywebide.com](https://cad.mywebide.com/) | [cad.puter.com](https://cad.puter.com/) | AutoCAD, DraftSight, BricsCAD |
| Parametric 参数化 3D | `parametric` | [parametric.mywebide.com](https://parametric.mywebide.com/) | [parametric.puter.com](https://parametric.puter.com/) | SolidWorks, Autodesk Fusion, Autodesk Inventor |
| Circuits 电路设计 | `circuits` | [circuits.mywebide.com](https://circuits.mywebide.com/) | [circuits.puter.com](https://circuits.puter.com/) | Altium Designer, Autodesk Eagle, OrCAD |
| Building Design 建筑 | `buildingdesign` | [buildingdesign.mywebide.com](https://buildingdesign.mywebide.com/) | [bd.puter.com](https://bd.puter.com/) | Autodesk Revit, ArchiCAD, Vectorworks |

#### 财务与商业（13 款 · HeyPuter/everything 开源在线应用）

| 名称 | ID | 二级子域名（点击直达） | 上游应用 | 替代产品 |
| --- | --- | --- | --- | --- |
| 在线财务记账 | `accounting` | [accounting.mywebide.com](https://accounting.mywebide.com/) | [accounting.puter.com](https://accounting.puter.com/) | QuickBooks Online, Xero, Wave Accounting |
| 发票与报价单 | `invoicing` | [invoicing.mywebide.com](https://invoicing.mywebide.com/) | [invoicing.puter.com](https://invoicing.puter.com/) | FreshBooks, Zoho Invoice, Wave Invoicing |
| 股权表 Cap Table | `captable` | [captable.mywebide.com](https://captable.mywebide.com/) | [captable.puter.com](https://captable.puter.com/) | Carta, Pulley |
| 销售 CRM | `crm` | [crm.mywebide.com](https://crm.mywebide.com/) | [crm.puter.com](https://crm.puter.com/) | Salesforce, HubSpot CRM, Pipedrive |
| 客服工单 Help Desk | `helpdesk` | [helpdesk.mywebide.com](https://helpdesk.mywebide.com/) | [help.puter.com](https://help.puter.com/) | Zendesk, Freshdesk, Intercom, Help Scout |
| 合同管理 | `contracts` | [contracts.mywebide.com](https://contracts.mywebide.com/) | [contracts.puter.com](https://contracts.puter.com/) | ContractSafe, Juro |
| 门店收银 POS | `pos` | [pos.mywebide.com](https://pos.mywebide.com/) | [pos.puter.com](https://pos.puter.com/) | Square POS, Shopify POS, Lightspeed |
| 库存管理 | `inventory` | [inventory.mywebide.com](https://inventory.mywebide.com/) | [inventory.puter.com](https://inventory.puter.com/) | Zoho Inventory, Sortly, inFlow Inventory |
| 招聘管理 ATS | `hiring` | [hiring.mywebide.com](https://hiring.mywebide.com/) | [hiring.puter.com](https://hiring.puter.com/) | Greenhouse, Lever, Workable |
| 排班管理 | `shifts` | [shifts.mywebide.com](https://shifts.mywebide.com/) | [shifts.puter.com](https://shifts.puter.com/) | Deputy, When I Work, Homebase |
| 托育园务管理 | `childcare` | [childcare.mywebide.com](https://childcare.mywebide.com/) | [childcare.puter.com](https://childcare.puter.com/) | brightwheel, Procare, HiMama |
| 律所案件管理 | `legal` | [legal.mywebide.com](https://legal.mywebide.com/) | [legal.puter.com](https://legal.puter.com/) | Clio, MyCase, PracticePanther |
| 车队维保管理 | `fleet` | [fleet.mywebide.com](https://fleet.mywebide.com/) | [fleet.puter.com](https://fleet.puter.com/) | Fleetio, Samsara Fleet Maintenance, Whip Around |

#### 在线游戏（5 款 · HeyPuter/everything 开源在线应用）

| 名称 | ID | 二级子域名（点击直达） | 上游应用 | 说明 |
| --- | --- | --- | --- | --- |
| 国际象棋 | `chess` | [chess.mywebide.com](https://chess.mywebide.com/) | [chess.puter.com](https://chess.puter.com/) | 与电脑或好友对弈，支持棋钟和在线对战 |
| 西洋双陆棋 | `backgammon` | [backgammon.mywebide.com](https://backgammon.mywebide.com/) | [backgammon.puter.com](https://backgammon.puter.com/) | 与电脑或好友对战，支持本地和在线游戏 |
| 美式跳棋 | `checkers` | [checkers.mywebide.com](https://checkers.mywebide.com/) | [checkers.puter.com](https://checkers.puter.com/) | 美式西洋跳棋，可与电脑或好友对战 |
| 纸牌接龙 | `solitaire` | [solitaire.mywebide.com](https://solitaire.mywebide.com/) | [solitaire.puter.com](https://solitaire.puter.com/) | Klondike 与蜘蛛纸牌，支持撤销与可选云存档 |
| 在线数独 | `sudoku` | [sudoku.mywebide.com](https://sudoku.mywebide.com/) | [sudoku.puter.com](https://sudoku.puter.com/) | 四种难度、每日谜题与解题思路提示 |

### 常用快捷键

| 功能 | macOS | Windows / Linux |
| --- | --- | --- |
| 快速打开文件 / Go to File | `⌘P` | `Ctrl+P` |
| 命令面板 / Command Palette | `⇧⌘P` / `F1` | `Ctrl+Shift+P` / `F1` |
| 打开本地文件夹 | `⌘O` | `Ctrl+O` |
| 保存 / 全部保存 | `⌘S` / `⌥⌘S` | `Ctrl+S` / `Ctrl+Alt+S` |
| 切换侧边栏 | `⌘B` | `Ctrl+B` |
| 资源管理器 / 全文搜索 | `⇧⌘E` / `⇧⌘F` | `Ctrl+Shift+E` / `Ctrl+Shift+F` |
| Source Control (浏览器快照) | `⌃⇧G` | `Ctrl+Shift+G` |
| 跳转到行列 / 自动换行 | `⌃G` / `⌥Z` | `Ctrl+G` / `Alt+Z` |
| 终端开关 / 新建终端 | `` ⌃` `` / `` ⌃⇧` `` | `` Ctrl+` `` / `` Ctrl+Shift+` `` |
| 关闭当前标签页 | `⌃W` | `Alt+W` |

### 自检测试

```sh
node test/test.mjs
```

自检脚本校验前端内联脚本语法、CSP `blob:` 与禁止 `unsafe-eval` 策略、`/robots.txt` 与爬虫 UA 拦截、Token UA/IP 绑定、公网 `WEBIDE_PUBLIC_HOSTS` 隔离、`429` 单 IP 限流与 `Retry-After`、`/proxy/*` 输入与 SSRF 校验、旧版服务端写/文件/终端及已下线插件接口返回 `404`、Companion `/health` 最小暴露与 `/info` 鉴权，以及测试全程服务端 `HOME` 目录下零文件写入。

---

<a id="english-documentation"></a>

## English Documentation

A lightweight, privacy-first browser IDE and 98-tool Toolbox where **all IDE user data—workspaces, local directory handles, cloned repositories, and snapshot history—stays strictly in local browser storage (`IndexedDB` + `File System Access API`) and is never uploaded to or stored on the server**. The backend ([bridge.mjs](bridge.mjs)) serves purely as a stateless static host and allowlisted public read-only CORS pass-through proxy, while the frontend ([web/index.html](web/index.html) shell + [web/app.js](web/app.js) / [web/app.css](web/app.css), with all third-party dependencies self-hosted and pinned under [web/vendor/](web/vendor/)) builds on Monaco Editor and xterm.js. The app CSP allows scripts only from the same origin plus `blob:` (and Cloudflare's cookieless analytics beacon), and extends `frame-src` solely with `https://*.puter.com` for isolated HeyPuter/everything web apps — no other CDN hosts, no `'unsafe-inline'`.

> **Key Facts**: Free & open source, zero sign-up, zero server storage; supports local folders (Chrome/Edge), public & private GitHub, and self-hosted GitLab; includes 98 built-in tools on dedicated subdomains (41 pure browser-local + 48 open-source [HeyPuter/everything](https://github.com/HeyPuter/everything) web apps + 9 optional local Companion tools for Web SSH and system ops); VS Code extensions and the translator tool are temporarily disabled for privacy hardening; one-command `npx webcoder` launch and Docker + Caddy automatic HTTPS. Live at **[https://mywebide.com](https://mywebide.com/)** ([EN](https://mywebide.com/en) · [ZH](https://mywebide.com/zh) · [`llms.txt`](https://mywebide.com/llms.txt) · [`llms-full.txt`](https://mywebide.com/llms-full.txt)).

### Repository Layout

| File | Description |
| --- | --- |
| [bridge.mjs](bridge.mjs) | Stateless local HTTP host and allowlisted public CORS pass-through proxy (default `127.0.0.1:47321`). Serves `web/index.html` and forwards read-only requests to public GitHub archives without storing state or files, and without spawning OS shells (extension proxy routes `/proxy/ext/*` are temporarily disabled) |
| [web/index.html](web/index.html) + [web/app.js](web/app.js) / [web/app.css](web/app.css) | Single-page WebIDE (split from the former single file: the HTML is a thin shell, logic and styles ship as separate assets served with ETag/static caching) featuring IndexedDB persistence (`webide-browser-v1`), File System Access API integration, pure-JS ZIP unpack/export, minimalist home screen, Explorer, Search, browser-local Source Control, multi-project taskbar, Monaco Editor & Diff view, and an isolated browser shell (VS Code Extensions UI is temporarily hidden/disabled) |
| [web/ext-host.html](web/ext-host.html) / [web/ext-host.js](web/ext-host.js) | Former sandboxed host for VS Code extension code (**temporarily disabled**: returns `404` on the server and is never loaded by the client) |
| [web/vendor/](web/vendor/) | Self-hosted third-party dependencies (Monaco 0.52.2, xterm 5.5.0, markdown-it 14.1.0, Prettier 3.3.3; see `vendor/VERSIONS.txt`), served with one-year immutable caching — the IDE loads fully offline and no longer fetches cdnjs/jsDelivr at runtime |
| [web/tools/](web/tools/) | Built-in Developer Toolbox (98 tools): tool manifest and Home Top-5 launcher (`manifest.js`), multi-tab pane & sidebar shell (`shell.js` / `tools.css`), and lazy-loaded modules (`dev.js`, `extra.js`, `media.js`, `docs.js`, `android.js`, `miniprogram.js`, `telegram.js`, `douyin.js`, `remote.js`, `ssh.js`, `sys.js`, `everything.js`) |
| [site/launch.html](site/launch.html) | Standalone launch landing page that opens `http://127.0.0.1:47321/` via **Open WebIDE** |
| [Dockerfile](Dockerfile) / [docker-compose.yml](docker-compose.yml) / [Caddyfile](Caddyfile) | Single-host container deployment stack (Node 22 Alpine + Caddy automatic HTTPS reverse proxy, 512MB limit) |
| [.env.example](.env.example) | Environment variable template for public domains and anti-crawler / rate-limit tuning |
| [test/test.mjs](test/test.mjs) | Automated self-check verifying stateless server behavior, zero disk writes, CSP policy, public host allowlisting, bot blocking, IP rate limits, and removal of legacy endpoints |
| [test/mock-acp.mjs](test/mock-acp.mjs) | Retained mock ACP script (server-side agent spawning is disabled in browser-local privacy mode) |
| [companion/companion.mjs](companion/companion.mjs) | **Optional** local execution layer the user runs on their own machine (zero dependencies): loopback-only, one root folder chosen at launch, pairing-token auth; gives the IDE a real shell terminal (WebSocket), real git and fs access inside that folder. The bridge server itself still executes nothing |
| [package.json](package.json) / [bin/webcoder.mjs](bin/webcoder.mjs) | npm package definition and the one-command CLI: `npx webcoder` starts in the background (auto free port, opens the browser), plus `status` / `stop` / `update` subcommands |

### Quick Start

Prerequisites: Node.js (with ES Modules and built-in `fetch`) and a modern desktop browser supporting `IndexedDB` and `DecompressionStream('deflate-raw')` (Chromium browsers additionally support `showDirectoryPicker` for direct local folder read/write).

**One-command start (npm CLI)**, once published to npm (package name `webcoder`):

```sh
npx webcoder            # background start, auto-picks a free port (from 47321), opens the browser
webcoder status         # running state and URL
webcoder stop           # stop the background instance
webcoder update         # git pull in a checkout, npm install -g webcoder@latest when installed globally
```

Run state lives in `~/.webcoder/run.json`, logs in `~/.webcoder/bridge.log`; `webcoder start --port N` pins a port and `--no-open` skips opening the browser. From a source checkout, replace `webcoder` with `node bin/webcoder.mjs` — same behavior.

Manual start:

1. Start the stateless WebIDE server:
   ```sh
   node bridge.mjs
   ```
2. Open in your browser:
   ```
   http://127.0.0.1:47321/
   ```
   Optionally serve the standalone landing page with `python3 -m http.server 8000 -d site` and visit `http://localhost:8000/launch.html`.

#### Public Container Deployment (Docker + Caddy Automatic HTTPS)

```sh
cp .env.example .env
# Set WEBIDE_DOMAIN and WEBIDE_PUBLIC_HOSTS in .env to your domain (e.g. ide.example.com)
docker compose up -d --build
```

Built-in zero-password abuse protection:
- **SEO / AEO / GEO & Anti-Crawler**: Public pages `/`, `/en`, `/zh` (bilingual landing pages with `WebApplication`, 98-tool `ItemList` mapped to `DeveloperApplication` / `BusinessApplication` / `DesignApplication` / `UtilitiesApplication` / `GameApplication`, `HowTo`, and 11-question `FAQPage` JSON-LD), `/llms.txt`, `/llms-full.txt`, and `/sitemap.xml` are open to search, answer, and generative AI engines (Googlebot, Google-Extended, Bingbot, Baiduspider, Sogou, GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, DeepSeekBot, Applebot-Extended, …), which may also fetch the static scripts and styles needed to render them; each tool subdomain (`<id>.mywebide.com`) serves tailored `<title>`, keywords, `WebApplication + BreadcrumbList + FAQPage` JSON-LD, rich `<noscript>` content, and its own `/sitemap.xml`; the main `/sitemap.xml` also lists all 98 tool subdomains; public pages on `www.<host>` 301-redirect to the bare host when it is served too; `/robots.txt` disallows `/proxy/`, `/session`, and `/tls-ask`, and canonical / hreflang URLs are built from the request host. Other scraper UAs (`Scrapy`, `python-requests`, `curl`, SEO crawlers, …) and every crawler on `/session` / `/proxy/*` are blocked; `/session` tokens are bound to client IP + UA hash (2h sliding TTL). Set `WEBIDE_NOINDEX=1` on staging/private deployments to restore site-wide `Disallow: /` + `noindex`.
- **Per-IP Rate & Bandwidth Limits**: Returns `429 Too Many Requests` with `Retry-After` (defaults: `WEBIDE_RL_PAGE=120`/min, `WEBIDE_RL_SESSION=20`/min, `WEBIDE_RL_PROXY=60`/min, `WEBIDE_RL_DL=15`/min, and `WEBIDE_RL_DL_MB=500` MB / 10 min per IP).

#### Environment Variables & Browser Storage Layout
- `WEBIDE_PORT` / `PORT`: Listening port, default `47321`.
- `WEBIDE_HOST`: Bind address, default `127.0.0.1` (set `0.0.0.0` in Docker/VPS).
- `WEBIDE_PUBLIC_HOSTS`: Comma-separated allowed public domain hostnames (e.g. `ide.example.com`).
- `WEBIDE_TOOL_DOMAIN`: Optional comma-separated base domain(s) for per-tool subdomains (`<toolId>.<domain>`, e.g. `example.com` or `tools.example.com`). When omitted, base domains are derived from `WEBIDE_PUBLIC_HOSTS` (and Caddy in `docker-compose.yml` defaults to `WEBIDE_DOMAIN`), with `*.localhost` always enabled locally. [Caddyfile](Caddyfile) enables wildcard `on_demand_tls` (`ask http://webide:47321/tls-ask`) by default—just point wildcard DNS (`*.example.com`) at your server for automatic HTTPS on every tool subdomain.
- `WEBIDE_TRUST_PROXY`: Set `1` behind Caddy/Nginx to read the client IP from `X-Real-IP` (or the last `X-Forwarded-For` hop) written by your reverse proxy. `CF-Connecting-IP` is never trusted (clients can spoof it); behind Cloudflare, have the proxy accept only Cloudflare IPs and set `X-Real-IP` from `CF-Connecting-IP`.
- `WEBIDE_ORIGINS`: Comma-separated list of additional allowed CORS origins.
- `WEBIDE_RL_PAGE` / `WEBIDE_RL_SESSION` / `WEBIDE_RL_PROXY` / `WEBIDE_RL_DL` / `WEBIDE_RL_DL_MB` / `WEBIDE_ALLOW_BOTS`: Per-IP rate-limit/bandwidth thresholds and optional bot bypass flag.
- `WEBIDE_NOINDEX`: Set `1` to keep the deployment out of search engines (staging / private hosts).
- **Browser IndexedDB (`webide-browser-v1`, v2)**: Strictly isolated per browser profile and origin across 6 stores: `projects` (project metadata & `FileSystemDirectoryHandle`), `files` (GitHub clones & imported local files), `snapshots` (baseline snapshot **manifests**: per-path SHA-256 hash/size/etag, no inline content), `blobs` (content-addressed blob index), `extensions` (unpacked VS Code extensions, themes, grammars, snippets, and browser bundles), and `meta` (project taskbar ordering and active selection). Blob bytes live in **OPFS** (`webide-blobs/`) when available, else in the `blobs` store; identical contents are stored once and snapshot commits write only changed blobs (incremental + deduplicated), with unreferenced blobs garbage-collected. Legacy inline-content snapshot records remain readable.
- **Browser `localStorage`**: Stores layout preferences (`webidePrefs`), active color theme key (`webideTheme`), extension setting values, and Developer Toolbox local state (usage frequencies, custom snippets, scratchpad notes, calendar events, AI settings, hosts profiles, and an optional master-password PBKDF2 + AES-GCM-256 encrypted SSH host/password vault).

### Core Architecture & Privacy Isolation

#### 1. 100% Browser-Local Storage & Cross-Client Isolation (Zero Server Data)
- **Zero Cross-Client Leakage**: The server holds no shared `root`, project list, `$HOME` directory browser, host shell, or extension directory (legacy `/root`, `/projects`, `/fs/*`, `/git/*`, `/term/*`, `/agent/*`, and `/ext/install` server-disk endpoints are completely removed). Separate browser tabs, incognito sessions, or origins (`127.0.0.1` vs `localhost`) never see each other's workspaces or extensions.
- **Dual Local Folder Access (Safari, Chrome & Edge)**:
  - Uses the browser's **File System Access API** (`window.showDirectoryPicker({ mode: 'readwrite' })`) where available, storing directory handles directly in IndexedDB;
  - On Apple Safari and browsers without `showDirectoryPicker`, falls back to a Safari-compatible `<input type="file" webkitdirectory>` flow or direct **Finder folder drag & drop** onto Home / Explorer (`webkitGetAsEntry()`), chunk-importing files into browser IndexedDB without uploading file contents to any server.
- **Pure-Client GitHub Repository Cloning**: Fetches public repository ZIP archives through stateless `/proxy/github/meta` and `/proxy/github/archive`, unpacks entries in browser memory via `unzipBytes()` (`DecompressionStream('deflate-raw')`), and stores files and initial snapshot baselines strictly in IndexedDB.
- **Private GitHub Repositories (access token, browser → GitHub directly)**: In the **Open from GitHub** dialog, expand **Private repository access** and paste a read-only GitHub token (recommended: a [fine-grained token](https://github.com/settings/personal-access-tokens/new) limited to the target repos with **Contents: Read + Metadata: Read**; classic tokens need `repo`). The token is kept only in this tab's `sessionStorage` (cleared when the tab closes, **never written to `localStorage`**; a legacy localStorage copy from older versions is deleted on startup) and is **sent only to `api.github.com`, never to the WebIDE server**; sandboxed extension code cannot read it either. With a token, clone and pull call the GitHub API straight from the browser: repo → branch → recursive tree, then file contents in GraphQL batches (~80 files per request), with binaries via the REST raw-blob endpoint (5 MB per file, 80 MB / 20,000 files per repo). Remove it any time from the dialog or with `GitHub: Forget Access Token`.
  - Why not SSH keys or local git: browsers cannot open SSH connections, and holding private keys server-side would break the zero-state, zero-credential server design; a web page also cannot run the git on your computer. Private repos you already cloned locally over SSH can be browsed with **Open Local Repository** (desktop Chrome/Edge).
- **Self-hosted GitLab (server address + access token, browser → your GitLab directly)**: Use **Open from GitLab** on the home screen, the **GitLab** taskbar button, or `Git: Clone from GitLab (Self-Hosted)…`, pick **GitLab (self-hosted)** in the dialog, and enter the server address (e.g. `https://gitlab.example.com`; custom ports and sub-path installs like `https://git.corp.com/gitlab` work) and the project (`group/subgroup/project`, or paste its HTTPS / `git@host:group/project.git` clone URL). Private projects also need a personal access token with the **`read_api`** scope (the dialog links to the token page of your server). The browser calls that server's `/api/v4` directly: project info → `repository/archive.zip` for the whole branch in one request (80 MB cap) → unzipped in the browser into IndexedDB. Pull, branches, commit history, commit details and branch switching work as for GitHub projects. Tokens are stored per server for this browser session only (`webideGlTokens` in `sessionStorage`, cleared when the tab closes, same as the GitHub token), sent only to that GitLab in the `PRIVATE-TOKEN` header, **never to the WebIDE server**. Existing projects can switch to a GitLab remote with the ✎ button next to the remote in Source Control.
  - Network requirements: GitLab's `/api/v4` allows cross-origin requests (without cookies) out of the box, so an intranet GitLab works as long as **this device can reach it** (office network / VPN); it does not need to be public. When WebIDE is opened over HTTPS / a public deployment, GitLab must be HTTPS with a certificate the browser trusts (browsers block `http://` requests from HTTPS pages, and the public CSP doesn't allow plain HTTP). **HTTP-only intranet GitLab works when WebIDE runs on your own computer**: start it with `npx webcoder` (or `node bridge.mjs`) and open `http://127.0.0.1:<port>`; only for such direct local requests (Host 127.0.0.1 / localhost, loopback peer, no reverse-proxy headers) does the server send a CSP that allows `http:`. Deploy tokens can't call the API; use a personal / project / group access token with `read_api`.

#### 2. Brand Logo, Minimalist Home & Obsidian Theme
- **Top-Left Logo Navigation**: Clicking `#act-home` in the Activity Bar switches back to the minimalist Home view from any open workspace.
- **Focused Entry Screen**: `#home` collapses sidebars and presents the **Open. Private. Light.** slogan, **Open Local Repository** (`#home-open-local`), **Open from GitHub** (`#home-open-github`), **Open from GitLab** (`#home-open-gitlab`), and essential shortcuts.
- **One-Click Chinese / English UI**: The small `中 | EN` switch in the top-right corner changes the interface language instantly (also `View: Switch Language` in the Command Palette); the choice is remembered in the browser and the first visit follows the browser language. Only UI text (buttons, menus, palette, toasts, dialogs) is translated, never file names, code, or search results; in Chinese mode the Command Palette matches both Chinese and English keywords.
- **Responsive Mobile Reading Mode (portrait `< 768px`, or landscape phones `<= 500px` tall)**: Phones get a bottom navigation dock with a slide-over drawer (Explorer, Search, Source Control, Quick Open) and a full-width editor tuned for reading: word wrap on by default; minimap, folding, overview ruler and sticky scroll hidden; read-only by default so the on-screen keyboard stays away until you tap "编辑" (Edit). Markdown opens as a full-screen rendered preview with a one-tap Preview / Source switch, and the preview is restyled for small screens (15px body text, horizontally scrollable tables without per-character wrapping, full-bleed code blocks). Diffs switch to inline view, and landscape phones get slimmer bars. Extensions and the Agent panel are hidden on phones.
- **Unified Visual Design**: Obsidian dark surfaces (`#060608` / `#0d0d12` / `#111118`), subtle ambient grid glow, frosted-glass dialogs, and purple-blue-cyan gradient highlights shared across the IDE and [site/launch.html](site/launch.html).

#### 3. Multi-Project Taskbar & Resource Hibernation
- **Stacked Project Taskbar (`#ws-bar`)**: Open multiple local or GitHub projects side-by-side and switch directly from the bottom taskbar (with active/hibernated badges, dirty dots, quick-add buttons, and close buttons).
- **Automatic Resource Hibernation (`hibernateCurrent()`)**:
  - Disposes Monaco `ITextModel` instances and clears `_fileMap` memory caches on switched-out projects, keeping only unsaved drafts and view state;
  - Clears Explorer, Search, and Source Control DOM trees;
  - Disposes inactive `xterm.js` instances while retaining virtual terminal history and cwd, lazily restoring active editors upon wake and purging IndexedDB stores on project close.

#### 4. VS Code Extension Marketplace (Temporarily Disabled)
To tighten the privacy and security boundary (avoiding third-party extension code having both workspace file read access and HTTPS egress), **the VS Code Extension Marketplace and extension host are temporarily disabled**:
- [bridge.mjs](bridge.mjs) disables `/proxy/ext/search`, `/proxy/ext/vsix`, `/ext-host.html`, and `/ext-host.js` (returning `404`);
- [web/app.js](web/app.js) sets `EXTENSIONS_ENABLED = false`, hiding the activity bar icon, shortcut, and command palette entries while skipping activation of any previously cached extensions in IndexedDB.

#### 5. Browser-Local Source Control, Outline, Problems, Markdown Preview & Sandbox Shell
- **Problems Panel, Document Outline & Navigation**: Includes a bottom **Problems** tab listing workspace diagnostics, an expandable **Outline** symbol view under Explorer, TypeScript/JS workspace indexing, cross-file **Go to Definition** (`registerEditorOpener`), and **Prettier** code formatting.
- **Live Side-by-Side Markdown Preview**: Renders `.md` files in a toggleable live preview pane (`#mdpv`) with synchronized editor scrolling.
- **Auto Save & Local File History**: Supports toggleable **Auto Save** plus browser-local revision snapshots with one-click diff inspection.
- **In-Browser Diff & Snapshot History**: Computes added/modified/deleted files against IndexedDB `snapshots`, displays diffs in Monaco DiffEditor, supports staging, unstaging, discarding changes, local commits, pulling GitHub updates, and downloading the workspace directly as a `.zip` archive via **Export ZIP**.
- **GitHub / GitLab Branches & Commit History**: Projects with a GitHub or self-hosted GitLab remote show a **Branches** list (default / current / protected marked) and the **Commits** of the selected branch (30 per page, load more) in Source Control. Tapping a branch only browses its history; the ⇄ button switches the workspace to it (with a confirmation when there are uncommitted changes; not offered for local-folder projects so disk files are never overwritten). Tapping a commit opens a full-screen detail view: full message, author and time, copyable SHA, clickable parents, +/− stats and a colored per-file diff that wraps on phones. Data comes straight from the GitHub / GitLab API in the browser: public GitHub repos need no token (60 requests/hour), private repos use the saved access token.
- **In-Browser Sandbox Terminal**: Powers `xterm.js` with client-side workspace commands (`help`, `pwd`, `ls`, `cd`, `cat`, `head`, `touch`, `mkdir`, `rm`, `find`, `git status|log`, `clear`) without any server shell access.
- **IME & Modal Reliability**: All inputs use `composing(e)` to prevent CJK IME confirmation misfires, and `quickOpen()` blurs trigger buttons prior to `showModal()` so `Enter` dismissal never re-activates the opener button.

#### 6. Optional Local Companion (real shell / git — the server still executes nothing)
The browser sandbox terminal only sees the browser workspace. For a real shell, real `git` and a real folder, run the zero-dependency companion **on your own machine** (it is not part of the server; the bridge never starts it and never executes code):
```sh
node companion/companion.mjs --root ~/my-project   # optional --port 47399 / --agent-cmd "pi --acp"
```
- **Security model**: binds `127.0.0.1` only, serves only the `--root` folder chosen at launch (path and symlink escapes rejected), every request needs the pairing token printed at startup (the page keeps it in `sessionStorage` only), browser origins must be loopback, unauthenticated `GET /health` exposes only minimal liveness and capability flags (never local `root` path, `platform`, or `arch`; full metadata requires authenticated `GET /info`), and the app CSP's `connect-src` extra allowance is loopback-only. `--agent-cmd` optionally relays a local ACP agent's stdio to the page over WebSocket.
- **In the IDE**: `Companion: Connect…` pairs the page, `Terminal: New Companion Terminal` opens a real shell (a true PTY when the optional `node-pty` package is installed, pipe mode otherwise), and `/exec`, `/git`, `/fs/*` endpoints expose real commands and files. Passing `--enable-ssh` enables the built-in **Web SSH Terminal**, and `--enable-sys-tools` enables SSH plus all 8 local system tools. The standalone Go native binary in `companion/native/` also supports `--enable-sys-tools` for all 9 System Operations tools without Node.js, via the auto-detect `/companion/install-sys.sh` / `.ps1` (or `/companion/install-sys/<toolId>.sh`) bootstrapper or manual platform binary downloads.
- **Coverage**: `test/test.mjs` boots a real companion and verifies token auth, root confinement, exec/git, and WebSocket terminal echo.

### Built-in Developer Toolbox (98 Tools)

- **Entry Points**: The **Developer Toolbox** row on the Home screen surfaces your Top 5 most-used tools by default (initially `json`, `encoder`, `regex`, `timestamp`, `jwt`, re-sorted by local usage; click **All** to expand search and 8 category filters). You can also open it from the Activity Bar icon or via `Developer Toolbox: Open` / `Developer Toolbox: Show All Tools on Home` in the Command Palette.
- **Dedicated Subdomain per Tool**: Every one of the 98 tools has its own subdomain (`https://<id>.mywebide.com/` in production, and `http://<id>.localhost:47321/` locally with zero configuration). Click any subdomain link in the tables below, on a Home card footer, or in a tool tab header to launch that tool directly. Self-hosters only need wildcard DNS (`*.example.com`); [Caddyfile](Caddyfile) enables `on_demand_tls` (`ask http://webide:47321/tls-ask`) by default for automatic HTTPS across all tool subdomains.
- **Architecture & Editor Integration**: Tools open as regular tabs in the editor area and lazy-load per-category bundles (`dev.js`, `extra.js`, `media.js`, `docs.js`, `android.js`, `miniprogram.js`, `telegram.js`, `douyin.js`, `remote.js`, `ssh.js`, `sys.js`, `everything.js`). The 15 text-I/O tools include one-click **`↙ From Editor`** and **`↗ To Editor`** header actions to exchange content directly with the active Monaco editor.
- **Privacy Tiers**: **41 pure browser-local tools** (including the browser-native P2P WebRTC Remote Desktop; all encoding, formatting, Office/PDF viewing, image optimization, screen capture/recording, and APK inspection run strictly inside the browser with zero uploads), **48 open-source [HeyPuter/everything](https://github.com/HeyPuter/everything) online web apps** (`*.puter.com`, embedded inside sandboxed `credentialless` cross-origin iframes with `referrerpolicy="no-referrer"` and no `allow-top-navigation`, with zero access to WebIDE workspaces, cookies, or tokens, plus one-click standalone launch), and **9 Companion-backed tools** (the WebIDE server still executes nothing; SSH requires `--enable-ssh` or `--enable-sys-tools`, and the other 8 system tools plus optional Remote Desktop OS input injection require `--enable-sys-tools`).

> Note: 4 upstream [HeyPuter/everything](https://github.com/HeyPuter/everything) apps (`Expenses`, `Assets`, `Field Service`, `Property Management`) currently have no live URL (`404`) and are excluded until published.

#### Dev Tools (21 · 20 Browser-Local + 1 HeyPuter Web App)

| Name | ID | Subdomain (Click to Open) | Description | Editor I/O |
| --- | --- | --- | --- | --- |
| JSON & Models | `json` | [json.mywebide.com](https://json.mywebide.com/) | Format, validate, sort & generate models (Swift, TypeScript, Go, Python, Rust, Java) | Read / Write |
| Text Encoder | `encoder` | [encoder.mywebide.com](https://encoder.mywebide.com/) | Base64, URL, Unicode, HTML & Hex encoding/decoding | Read / Write |
| JWT Inspector | `jwt` | [jwt.mywebide.com](https://jwt.mywebide.com/) | Decode header/payload, expiry & HS256 HMAC verification | Read / Write |
| Timestamp | `timestamp` | [timestamp.mywebide.com](https://timestamp.mywebide.com/) | Live Unix s/ms, ISO8601 & multi-timezone converter | Read / Write |
| UUID & Passwords | `generator` | [generator.mywebide.com](https://generator.mywebide.com/) | Batch UUID v4, NanoID & strong high-entropy passwords | — |
| Hash & Checksum | `hash` | [hash.mywebide.com](https://hash.mywebide.com/) | MD5, CRC32, SHA-1/256/512, HMAC & file checksum comparison | Read / Write |
| Regex Tester | `regex` | [regex.mywebide.com](https://regex.mywebide.com/) | Live match highlight, capture group details & replace preview | Read / Write |
| Text Diff | `diff` | [diff.mywebide.com](https://diff.mywebide.com/) | Line-by-line diff with optional Monaco Diff view | Read / Write |
| Cron Parser | `cron` | [cron.mywebide.com](https://cron.mywebide.com/) | Human-readable explanation & next 10 scheduled runs | — |
| Number Base | `numbase` | [numbase.mywebide.com](https://numbase.mywebide.com/) | Bin/Oct/Dec/Hex/Base36 BigInt & bitwise operations | — |
| Config Converter | `formatconv` | [formatconv.mywebide.com](https://formatconv.mywebide.com/) | Bidirectional JSON, YAML & Java Properties converter | Read / Write |
| QR Code Lab | `qrcode` | [qrcode.mywebide.com](https://qrcode.mywebide.com/) | Offline PNG/SVG QR code generator & image decoder | Read / Write |
| Color & WCAG Lab | `colorlab` | [colorlab.mywebide.com](https://colorlab.mywebide.com/) | EyeDropper picker, Tailwind shades & WCAG contrast checker | — |
| Text & Case Lab | `textstat` | [textstat.mywebide.com](https://textstat.mywebide.com/) | Character/byte stats, dedupe/sort & camelCase/snake_case | Read / Write |
| CIDR Subnet | `cidr` | [cidr.mywebide.com](https://cidr.mywebide.com/) | IPv4 network, netmask, broadcast & usable host range | — |
| Chmod Calc | `chmod` | [chmod.mywebide.com](https://chmod.mywebide.com/) | Interactive octal `755`, symbolic `rwxr-xr-x` & setuid calculator | — |
| SQL Formatter | `sql` | [sql.mywebide.com](https://sql.mywebide.com/) | Format, indent, keyword uppercase & minify SQL | Read / Write |
| Mock Data | `mockdata` | [mockdata.mywebide.com](https://mockdata.mywebide.com/) | Names, emails, phones, valid CN IDs & Luhn cards (JSON/CSV) | — |
| JSONPath Query | `jsonpath` | [jsonpath.mywebide.com](https://jsonpath.mywebide.com/) | Interactive `$.store..price` path extraction & filtering | Read / Write |
| X.509 Cert Inspector | `cert` | [cert.mywebide.com](https://cert.mywebide.com/) | Local PEM inspection for subject, SAN, expiry & SHA-256 fingerprint | Read / Write |
| Puter API Client | `apic` | [apic.mywebide.com](https://apic.mywebide.com/) | HeyPuter/everything open-source API client (`apic.puter.com`, alt to Postman, Insomnia, Hoppscotch) | Isolated Web |

#### Productivity & AI (11 · 6 Browser-Local + 5 HeyPuter Web Apps)

| Name | ID | Subdomain (Click to Open) | Description | Editor I/O |
| --- | --- | --- | --- | --- |
| Snippets | `snippets` | [snippets.mywebide.com](https://snippets.mywebide.com/) | Git, Docker, Shell templates & custom snippets | — |
| Scratchpad | `scratchpad` | [scratchpad.mywebide.com](https://scratchpad.mywebide.com/) | 7-tab notes, Markdown preview, todos & inline math | Read / Write |
| Focus Timer | `focus` | [focus.mywebide.com](https://focus.mywebide.com/) | Pomodoro, deep work, stopwatch & status bar timer | — |
| Mini Calendar | `calendar` | [calendar.mywebide.com](https://calendar.mywebide.com/) | 6×7 week-number calendar, Chinese lunar dates & meeting links | — |
| AI Workbench | `ai` | [ai.mywebide.com](https://ai.mywebide.com/) | Local Ollama / LM Studio or BYOK SSE streaming chat | Read / Write |
| Keep Awake | `keepawake` | [keepawake.mywebide.com](https://keepawake.mywebide.com/) | Screen Wake Lock toggle with optional countdown timer | — |
| Tasks | `tasks` | [tasks.mywebide.com](https://tasks.mywebide.com/) | HeyPuter open-source to-do lists (`tasks.puter.com`, alt to Todoist, Microsoft To Do, TickTick) | Isolated Web |
| Projects | `projects` | [projects.mywebide.com](https://projects.mywebide.com/) | HeyPuter open-source kanban & project manager (`projects.puter.com`, alt to Trello, Asana, monday.com) | Isolated Web |
| Wiki | `wiki` | [wiki.mywebide.com](https://wiki.mywebide.com/) | HeyPuter open-source wiki, docs & databases (`wiki.puter.com`, alt to Notion, Confluence, Coda) | Isolated Web |
| Time Tracking | `timetracking` | [timetracking.mywebide.com](https://timetracking.mywebide.com/) | HeyPuter open-source hourly time tracker (`tt.puter.com`, alt to Toggl Track, Harvest, Clockify) | Isolated Web |
| Surveys | `surveys` | [surveys.mywebide.com](https://surveys.mywebide.com/) | HeyPuter open-source forms & surveys (`survey.puter.com`, alt to SurveyMonkey, Google Forms, Typeform) | Isolated Web |

#### Files & Media (10 · Browser-Local)

| Name | ID | Subdomain (Click to Open) | Description |
| --- | --- | --- | --- |
| API Client | `apiclient` | [apiclient.mywebide.com](https://apiclient.mywebide.com/) | cURL import/export, browser fetch or Companion CORS-free proxy |
| Image Optimizer | `imageopt` | [imageopt.mywebide.com](https://imageopt.mywebide.com/) | Batch resize, compress, PNG/JPEG/WebP conversion & ZIP download |
| PDF Tools | `pdftools` | [pdftools.mywebide.com](https://pdftools.mywebide.com/) | Client-side images-to-PDF, merge, split by page & extract JPEG |
| Batch Rename | `batchrename` | [batchrename.mywebide.com](https://batchrename.mywebide.com/) | Regex/counter rename for workspace or local folder with undo |
| Screen Recorder | `recorder` | [recorder.mywebide.com](https://recorder.mywebide.com/) | Countdown tab/window/screen recording (optional mic) & download |
| Screen Capture | `screenshot` | [screenshot.mywebide.com](https://screenshot.mywebide.com/) | Capture screen/window/tab, crop, mosaic blur, annotate & copy |
| Word Viewer | `wordview` | [wordview.mywebide.com](https://wordview.mywebide.com/) | Read-only browser-local `.docx` preview with outline, tables, images & page mode |
| Excel Viewer | `excelview` | [excelview.mywebide.com](https://excelview.mywebide.com/) | Read-only browser-local `.xlsx` / `.csv` viewer with sheets, merges & filter |
| PPT Viewer | `pptview` | [pptview.mywebide.com](https://pptview.mywebide.com/) | Read-only browser-local `.pptx` slide viewer with thumbnails, notes & fullscreen |
| PDF Viewer | `pdfview` | [pdfview.mywebide.com](https://pdfview.mywebide.com/) | Read-only browser-local native PDF viewer with outline search, zoom, print & page jump |

#### System, Emulators & SSH (14 · 5 Browser-Native + 9 Companion-Backed)

| Name | ID | Subdomain (Click to Open) | Description | Companion Flag |
| --- | --- | --- | --- | --- |
| Android Emulator | `android` | [android.mywebide.com](https://android.mywebide.com/) | Run Android 17 directly in-tab via wasmdroid Wasm + OPFS + Wisp relay, local `.apk`/`.apks`/`.xapk`/`.apkm` arm64 inspector, real-device spoofing & risk-control audit | None (browser-local) |
| WeChat Mini Program Simulator | `miniprogram` | [miniprogram.mywebide.com](https://miniprogram.mywebide.com/) | Browser-native WXML/WXSS/JS/WXS sandbox with rpx scaling, custom components, `wx.*` APIs, 5-tab DevTools & ZIP import/export | None (browser-local) |
| Telegram Mini App Simulator | `telegram` | [telegram.mywebide.com](https://telegram.mywebide.com/) | Mobile Telegram Mini App sandbox (WebApp 9.0 SDK, themeParams, safe-area ruler, Main/SecondaryButton, HMAC-SHA256 `initData` signer & DevTools) | None (browser-local) |
| Douyin Xiaozhan Simulator | `douyin` | [douyin.mywebide.com](https://douyin.mywebide.com/) | Douyin Xiaozhan AI mini-game simulator with PC + multi-touch controls, Feed safe-area overlay, quantified FPS/compliance QA & Agent API | None (browser-local) |
| Remote Desktop | `remote` | [remote.mywebide.com](https://remote.mywebide.com/) | Browser-native P2P WebRTC remote desktop (60fps HW stream, QR join, manual SDP, clipboard & P2P files; ephemeral `/remote/signal` relay with zero media traffic) | Optional `--enable-sys-tools` (OS mouse/key input) |
| SSH Terminal | `ssh` | [ssh.mywebide.com](https://ssh.mywebide.com/) | Tabby-style multi-tab local SSH client (zero cloud; supports `~/.ssh/config`, key picker, quick password paste & optional encrypted vault) | `--enable-ssh` or `--enable-sys-tools` |
| System Monitor | `sysmon` | [sysmon.mywebide.com](https://sysmon.mywebide.com/) | CPU, memory, load, disk partitions & top processes | `--enable-sys-tools` |
| Port Manager | `ports` | [ports.mywebide.com](https://ports.mywebide.com/) | Scan TCP listening ports, quick-open & kill processes | `--enable-sys-tools` |
| Local Services | `services` | [services.mywebide.com](https://services.mywebide.com/) | Start/stop Homebrew services & Docker containers | `--enable-sys-tools` |
| Disk Lens | `disklens` | [disklens.mywebide.com](https://disklens.mywebide.com/) | Drill-down directory size bar breakdown | `--enable-sys-tools` |
| LAN Quick Share | `lanshare` | [lanshare.mywebide.com](https://lanshare.mywebide.com/) | QR + PIN LAN file & text exchange server | `--enable-sys-tools` |
| Cache Cleaner | `cacheclean` | [cacheclean.mywebide.com](https://cacheclean.mywebide.com/) | Scan & clean allowlisted dev caches (npm, pnpm, brew, Xcode, etc.) | `--enable-sys-tools` |
| Hosts Manager | `hosts` | [hosts.mywebide.com](https://hosts.mywebide.com/) | Read `/etc/hosts` & manage/apply local environment profiles | `--enable-sys-tools` |
| Package Updater | `updater` | [updater.mywebide.com](https://updater.mywebide.com/) | Check & upgrade outdated Homebrew & global npm packages | `--enable-sys-tools` |

#### Office & Collaboration (14 · HeyPuter/everything Web Apps)

| Name | ID | Subdomain (Click to Open) | Upstream App | Alternative to |
| --- | --- | --- | --- | --- |
| Spreadsheet | `spreadsheet` | [spreadsheet.mywebide.com](https://spreadsheet.mywebide.com/) | [spreadsheet.puter.com](https://spreadsheet.puter.com/) | Microsoft Excel, Google Sheets, Apple Numbers |
| Documents | `documents` | [documents.mywebide.com](https://documents.mywebide.com/) | [documents.puter.com](https://documents.puter.com/) | Microsoft Word, Google Docs, Apple Pages |
| Presentation | `presentation` | [presentation.mywebide.com](https://presentation.mywebide.com/) | [presentation.puter.com](https://presentation.puter.com/) | Microsoft PowerPoint, Google Slides, Apple Keynote |
| Whiteboard | `whiteboard` | [whiteboard.mywebide.com](https://whiteboard.mywebide.com/) | [whiteboard.puter.com](https://whiteboard.puter.com/) | Miro, Microsoft Whiteboard, FigJam |
| PDF Editor | `pdfeditor` | [pdfeditor.mywebide.com](https://pdfeditor.mywebide.com/) | [pdf.puter.com](https://pdf.puter.com/) | Adobe Acrobat, PDF Expert |
| Notes | `notes` | [notes.mywebide.com](https://notes.mywebide.com/) | [notes.puter.com](https://notes.puter.com/) | Microsoft OneNote, Evernote, Apple Notes |
| Records | `records` | [records.mywebide.com](https://records.mywebide.com/) | [records.puter.com](https://records.puter.com/) | Airtable, Microsoft Access, Baserow |
| AI Site Builder | `sitebuilder` | [sitebuilder.mywebide.com](https://sitebuilder.mywebide.com/) | [builder.puter.com](https://builder.puter.com/) | Lovable, Replit, v0 |
| Meetings | `meetings` | [meetings.mywebide.com](https://meetings.mywebide.com/) | [meetings.puter.com](https://meetings.puter.com/) | Zoom, Google Meet, Microsoft Teams |
| Teamchat | `teamchat` | [teamchat.mywebide.com](https://teamchat.mywebide.com/) | [teamchat.puter.com](https://teamchat.puter.com/) | Slack, Microsoft Teams, Google Chat |
| Email | `email` | [email.mywebide.com](https://email.mywebide.com/) | [email.puter.com](https://email.puter.com/) | Gmail, Microsoft Outlook, Apple Mail |
| Contacts | `contacts` | [contacts.mywebide.com](https://contacts.mywebide.com/) | [contacts.puter.com](https://contacts.puter.com/) | Google Contacts, Apple Contacts |
| Web Calendar | `webcal` | [webcal.mywebide.com](https://webcal.mywebide.com/) | [calendar.puter.com](https://calendar.puter.com/) | Google Calendar, Apple Calendar, Outlook Calendar |
| Signatures | `signatures` | [signatures.mywebide.com](https://signatures.mywebide.com/) | [sign.puter.com](https://sign.puter.com/) | DocuSign, Adobe Acrobat Sign, Dropbox Sign |

#### Creative & Engineering (10 · HeyPuter/everything Web Apps)

| Name | ID | Subdomain (Click to Open) | Upstream App | Alternative to |
| --- | --- | --- | --- | --- |
| Photo Studio | `photostudio` | [photostudio.mywebide.com](https://photostudio.mywebide.com/) | [ps.puter.com](https://ps.puter.com/) | Adobe Photoshop, Pixelmator |
| Video Studio | `videostudio` | [videostudio.mywebide.com](https://videostudio.mywebide.com/) | [vs.puter.com](https://vs.puter.com/) | CapCut, Adobe Premiere Pro, Final Cut Pro, DaVinci Resolve |
| Vector Studio | `vectorstudio` | [vectorstudio.mywebide.com](https://vectorstudio.mywebide.com/) | [ves.puter.com](https://ves.puter.com/) | Adobe Illustrator, CorelDRAW, Affinity Designer |
| Audio Studio | `audiostudio` | [audiostudio.mywebide.com](https://audiostudio.mywebide.com/) | [as.puter.com](https://as.puter.com/) | Adobe Audition, Sound Forge |
| Music Studio | `musicstudio` | [musicstudio.mywebide.com](https://musicstudio.mywebide.com/) | [ms.puter.com](https://ms.puter.com/) | FL Studio, Ableton Live, Logic Pro |
| 3D Studio | `studio3d` | [studio3d.mywebide.com](https://studio3d.mywebide.com/) | [3d.puter.com](https://3d.puter.com/) | Autodesk Maya, SketchUp |
| CAD | `cad` | [cad.mywebide.com](https://cad.mywebide.com/) | [cad.puter.com](https://cad.puter.com/) | AutoCAD, DraftSight, BricsCAD |
| Parametric | `parametric` | [parametric.mywebide.com](https://parametric.mywebide.com/) | [parametric.puter.com](https://parametric.puter.com/) | SolidWorks, Autodesk Fusion, Autodesk Inventor |
| Circuits | `circuits` | [circuits.mywebide.com](https://circuits.mywebide.com/) | [circuits.puter.com](https://circuits.puter.com/) | Altium Designer, Autodesk Eagle, OrCAD |
| Building Design | `buildingdesign` | [buildingdesign.mywebide.com](https://buildingdesign.mywebide.com/) | [bd.puter.com](https://bd.puter.com/) | Autodesk Revit, ArchiCAD, Vectorworks |

#### Finance & Business (13 · HeyPuter/everything Web Apps)

| Name | ID | Subdomain (Click to Open) | Upstream App | Alternative to |
| --- | --- | --- | --- | --- |
| Accounting | `accounting` | [accounting.mywebide.com](https://accounting.mywebide.com/) | [accounting.puter.com](https://accounting.puter.com/) | QuickBooks Online, Xero, Wave Accounting |
| Invoicing | `invoicing` | [invoicing.mywebide.com](https://invoicing.mywebide.com/) | [invoicing.puter.com](https://invoicing.puter.com/) | FreshBooks, Zoho Invoice, Wave Invoicing |
| Cap Table | `captable` | [captable.mywebide.com](https://captable.mywebide.com/) | [captable.puter.com](https://captable.puter.com/) | Carta, Pulley |
| CRM | `crm` | [crm.mywebide.com](https://crm.mywebide.com/) | [crm.puter.com](https://crm.puter.com/) | Salesforce, HubSpot CRM, Pipedrive |
| Help Desk | `helpdesk` | [helpdesk.mywebide.com](https://helpdesk.mywebide.com/) | [help.puter.com](https://help.puter.com/) | Zendesk, Freshdesk, Intercom, Help Scout |
| Contracts | `contracts` | [contracts.mywebide.com](https://contracts.mywebide.com/) | [contracts.puter.com](https://contracts.puter.com/) | ContractSafe, Juro |
| Point of Sale | `pos` | [pos.mywebide.com](https://pos.mywebide.com/) | [pos.puter.com](https://pos.puter.com/) | Square POS, Shopify POS, Lightspeed |
| Inventory | `inventory` | [inventory.mywebide.com](https://inventory.mywebide.com/) | [inventory.puter.com](https://inventory.puter.com/) | Zoho Inventory, Sortly, inFlow Inventory |
| Hiring | `hiring` | [hiring.mywebide.com](https://hiring.mywebide.com/) | [hiring.puter.com](https://hiring.puter.com/) | Greenhouse, Lever, Workable |
| Shifts | `shifts` | [shifts.mywebide.com](https://shifts.mywebide.com/) | [shifts.puter.com](https://shifts.puter.com/) | Deputy, When I Work, Homebase |
| Childcare | `childcare` | [childcare.mywebide.com](https://childcare.mywebide.com/) | [childcare.puter.com](https://childcare.puter.com/) | brightwheel, Procare, HiMama |
| Legal | `legal` | [legal.mywebide.com](https://legal.mywebide.com/) | [legal.puter.com](https://legal.puter.com/) | Clio, MyCase, PracticePanther |
| Fleet | `fleet` | [fleet.mywebide.com](https://fleet.mywebide.com/) | [fleet.puter.com](https://fleet.puter.com/) | Fleetio, Samsara Fleet Maintenance, Whip Around |

#### Browser Games (5 · HeyPuter/everything Web Apps)

| Name | ID | Subdomain (Click to Open) | Upstream App | Description |
| --- | --- | --- | --- | --- |
| Chess | `chess` | [chess.mywebide.com](https://chess.mywebide.com/) | [chess.puter.com](https://chess.puter.com/) | Play against the computer or a friend, with clocks and online play |
| Backgammon | `backgammon` | [backgammon.mywebide.com](https://backgammon.mywebide.com/) | [backgammon.puter.com](https://backgammon.puter.com/) | Play against the computer or a friend, locally or online |
| Checkers | `checkers` | [checkers.mywebide.com](https://checkers.mywebide.com/) | [checkers.puter.com](https://checkers.puter.com/) | American checkers against the computer or a friend |
| Solitaire | `solitaire` | [solitaire.mywebide.com](https://solitaire.mywebide.com/) | [solitaire.puter.com](https://solitaire.puter.com/) | Klondike and Spider solitaire with undo and optional cloud saves |
| Sudoku | `sudoku` | [sudoku.mywebide.com](https://sudoku.mywebide.com/) | [sudoku.puter.com](https://sudoku.puter.com/) | Four difficulty levels, daily puzzles & logic hints |

### Keyboard Shortcuts

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Quick Open / Go to File | `⌘P` | `Ctrl+P` |
| Command Palette | `⇧⌘P` / `F1` | `Ctrl+Shift+P` / `F1` |
| Open Local Folder | `⌘O` | `Ctrl+O` |
| Save / Save All | `⌘S` / `⌥⌘S` | `Ctrl+S` / `Ctrl+Alt+S` |
| Toggle Primary Sidebar | `⌘B` | `Ctrl+B` |
| Explorer / Search | `⇧⌘E` / `⇧⌘F` | `Ctrl+Shift+E` / `Ctrl+Shift+F` |
| Source Control (Browser Snapshots) | `⌃⇧G` | `Ctrl+Shift+G` |
| Go to Line / Toggle Word Wrap | `⌃G` / `⌥Z` | `Ctrl+G` / `Alt+Z` |
| Toggle Terminal / New Terminal | `` ⌃` `` / `` ⌃⇧` `` | `` Ctrl+` `` / `` Ctrl+Shift+` `` |
| Close Active Editor Tab | `⌃W` | `Alt+W` |

### Automated Verification

```sh
node test/test.mjs
```

Validates frontend script syntax, `blob:` CSP without `unsafe-eval`, `/robots.txt` and bot User-Agent blocking, session token IP/UA binding, public `WEBIDE_PUBLIC_HOSTS` allowlisting, `429` per-IP rate limiting with `Retry-After`, SSRF and traversal guards on `/proxy/*`, `404` removal of all server-side workspace/shell/extension endpoints, Companion `/health` minimization and `/info` auth, and zero writes inside server `HOME`.
