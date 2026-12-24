/* WebIDE Developer Toolbox — WeChat Mini Program Simulator Workbench
 * Embeds an opaque-origin sandbox (/mp-sandbox.html) implementing WXML/WXSS/JS/WXS,
 * rpx scaling, custom components, wx.* APIs, and 5-tab DevTools. */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  const FALLBACK_DEVICES = [
    { id: 'iphone15', name: 'iPhone 15 / 15 Pro', width: 393, height: 852, dpr: 3, notch: 'island' },
    { id: 'iphonese', name: 'iPhone SE (3rd Gen)', width: 375, height: 667, dpr: 2, notch: 'none' },
    { id: 'pixel9pro', name: 'Pixel 9 / 9 Pro', width: 412, height: 915, dpr: 3, notch: 'punch' },
    { id: 'ipad', name: 'iPad Mini', width: 768, height: 1024, dpr: 2, notch: 'none' },
  ];
  const CATALOG = window.WebIDEDeviceCatalog;
  const DEVICES = CATALOG ? CATALOG.getDevices({ includeTablet: true }) : FALLBACK_DEVICES;

  const NETWORKS = [
    ['wifi', 'Wi-Fi'],
    ['5g', '5G'],
    ['4g', '4G'],
    ['slow', 'Slow 2G'],
    ['none', 'Offline'],
  ];

  const TEXT_EXT_RE = /\.(wxml|wxss|js|ts|wxs|json|txt|md|svg|css|html)$/i;
  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
  };

  function makeToken() {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  }

  // ---------- Pure-JS ZIP Reader (Store + Deflate via DecompressionStream) ----------
  const CRC_TAB = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TAB[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function bytesToBase64(u8) {
    let bin = '';
    for (let i = 0; i < u8.length; i += 8192) {
      bin += String.fromCharCode(...u8.subarray(i, i + 8192));
    }
    return btoa(bin);
  }

  function bytesToDataUrl(u8, path) {
    const ext = (String(path).split('.').pop() || '').toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
    return `data:${mime};base64,${bytesToBase64(u8)}`;
  }

  async function inflateRaw(u8) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Browser lacks DecompressionStream(deflate-raw)');
    }
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(u8);
    w.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function readZipFiles(arrayBuf) {
    const u8 = new Uint8Array(arrayBuf);
    const dv = new DataView(arrayBuf);
    const td = new TextDecoder('utf-8');
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Invalid ZIP file (EOCD not found)');
    const cdSize = dv.getUint32(eocd + 12, true);
    const cdOff = dv.getUint32(eocd + 16, true);
    const files = {};
    let pos = cdOff;
    while (pos + 46 <= cdOff + cdSize && pos + 46 <= u8.length) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const fnLen = dv.getUint16(pos + 28, true);
      const exLen = dv.getUint16(pos + 30, true);
      const cmLen = dv.getUint16(pos + 32, true);
      const lfhOff = dv.getUint32(pos + 42, true);
      const name = td.decode(u8.subarray(pos + 46, pos + 46 + fnLen)).replace(/\\/g, '/').replace(/^\/+/, '');
      pos += 46 + fnLen + exLen + cmLen;
      if (!name || name.endsWith('/') || name.includes('__MACOSX/')) continue;
      if (lfhOff + 30 > u8.length) continue;
      const lFnLen = dv.getUint16(lfhOff + 26, true);
      const lExLen = dv.getUint16(lfhOff + 28, true);
      const dataStart = lfhOff + 30 + lFnLen + lExLen;
      const slice = u8.subarray(dataStart, dataStart + compSize);
      let raw;
      if (method === 0) raw = slice;
      else if (method === 8) raw = await inflateRaw(slice);
      else continue;
      if (TEXT_EXT_RE.test(name)) files[name] = td.decode(raw);
      else if (MIME_BY_EXT[(name.split('.').pop() || '').toLowerCase()]) files[name] = bytesToDataUrl(raw, name);
    }
    return stripMiniprogramRoot(files);
  }

  function stripMiniprogramRoot(rawFiles) {
    const keys = Object.keys(rawFiles);
    if ('app.json' in rawFiles) return rawFiles;
    if ('project.config.json' in rawFiles) {
      try {
        const cfg = JSON.parse(rawFiles['project.config.json']);
        const root = String(cfg.miniprogramRoot || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (root && ((root + '/app.json') in rawFiles)) {
          const out = {};
          for (const k of keys) {
            if (k.startsWith(root + '/')) out[k.slice(root.length + 1)] = rawFiles[k];
          }
          return out;
        }
      } catch {}
    }
    const appJsonKey = keys.filter(k => k.endsWith('/app.json')).sort((a, b) => a.length - b.length)[0];
    if (appJsonKey) {
      const prefix = appJsonKey.slice(0, -'app.json'.length);
      const out = {};
      for (const k of keys) {
        if (k.startsWith(prefix)) out[k.slice(prefix.length)] = rawFiles[k];
      }
      return out;
    }
    return rawFiles;
  }

  // ---------- Pure-JS STORE ZIP Writer ----------
  function buildZipBlob(filesMap) {
    const te = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;

    for (const [rawName, val] of Object.entries(filesMap)) {
      const name = String(rawName).replace(/^\/+/, '');
      const nameBytes = te.encode(name);
      let dataBytes;
      if (typeof val === 'string' && val.startsWith('data:') && val.includes(';base64,')) {
        const b64 = val.slice(val.indexOf(';base64,') + 8);
        const bin = atob(b64);
        dataBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) dataBytes[i] = bin.charCodeAt(i);
      } else {
        dataBytes = te.encode(String(val ?? ''));
      }
      const crc = crc32(dataBytes);
      const lfh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lfh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(8, 0, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, dataBytes.length, true);
      ldv.setUint32(22, dataBytes.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      lfh.set(nameBytes, 30);
      parts.push(lfh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, dataBytes.length, true);
      cdv.setUint32(24, dataBytes.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      central.push(ch);

      offset += lfh.length + dataBytes.length;
    }

    const cdSize = central.reduce((s, x) => s + x.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, central.length, true);
    edv.setUint16(10, central.length, true);
    edv.setUint32(12, cdSize, true);
    edv.setUint32(16, offset, true);

    return new Blob([...parts, ...central, eocd], { type: 'application/zip' });
  }

  // ---------- 4 Built-in Runnable Templates ----------
  const DEFAULT_MOCK_RULES = [
    {
      enabled: true,
      method: 'GET',
      url: 'https://api.example.local/feed',
      status: 200,
      body: JSON.stringify({
        code: 0,
        message: 'ok (Mock)',
        items: [
          { id: 1, title: 'WXML / WXSS 双线程沙箱就绪', tag: '核心' },
          { id: 2, title: '支持自定义 Component 与 Behavior', tag: '组件' },
          { id: 3, title: 'Mock API 可在 Network 面板随时编辑', tag: '调试' },
        ],
      }, null, 2),
    },
  ];

  function createTemplates() {
    return {
      showcase: {
        nameZh: '完整效果展示 (4 Tab)',
        nameEn: 'Full Showcase (4 Tabs)',
        files: {
          'project.config.json': JSON.stringify({ miniprogramRoot: '', projectname: 'webide-showcase', compileType: 'miniprogram' }, null, 2),
          'app.json': JSON.stringify({
            pages: ['pages/index/index', 'pages/components/components', 'pages/api/api', 'pages/profile/profile', 'pages/detail/detail'],
            window: {
              navigationBarTitleText: '小程序模拟器',
              navigationBarBackgroundColor: '#07c160',
              navigationBarTextStyle: 'white',
              backgroundColor: '#f5f6f8',
            },
            tabBar: {
              color: '#7a7e83',
              selectedColor: '#07c160',
              backgroundColor: '#ffffff',
              list: [
                { pagePath: 'pages/index/index', text: '首页' },
                { pagePath: 'pages/components/components', text: '组件' },
                { pagePath: 'pages/api/api', text: '接口' },
                { pagePath: 'pages/profile/profile', text: '我的' },
              ],
            },
          }, null, 2),
          'app.js': `App({\n  globalData: { visits: 1, nickname: 'WebIDE 开发者' },\n  onLaunch() {\n    console.log('App onLaunch — 沙箱初始化完成');\n  },\n  onShow() {\n    console.log('App onShow');\n  },\n});\n`,
          'app.wxss': `page { font-size: 28rpx; color: #1f2329; background: #f5f6f8; }\n.container { padding: 24rpx; }\n.card { background: #ffffff; border-radius: 20rpx; padding: 24rpx; margin-bottom: 20rpx; box-shadow: 0 4rpx 16rpx rgba(0,0,0,0.04); }\n.card-title { font-size: 30rpx; font-weight: 600; margin-bottom: 14rpx; color: #111827; }\n.muted { color: #6b7280; font-size: 24rpx; }\n.row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }\n.chip { display: inline-block; padding: 6rpx 16rpx; border-radius: 999rpx; background: #e8f8ef; color: #07c160; font-size: 22rpx; font-weight: 600; }\n.btn-row { display: flex; flex-wrap: wrap; gap: 16rpx; }\n`,
          'utils/fmt.wxs': `function upper(s) { return (s || '').toUpperCase(); }\nfunction money(v) { return '¥' + (Number(v) || 0).toFixed(2); }\nmodule.exports = { upper: upper, money: money };\n`,
          'components/mp-card/mp-card.json': JSON.stringify({ component: true }, null, 2),
          'components/mp-card/mp-card.wxml': `<view class="mp-card" bindtap="onCardTap">\n  <view class="mp-card-hd">\n    <text class="mp-card-t">{{title}}</text>\n    <text class="mp-card-b">{{badge}}</text>\n  </view>\n  <view class="mp-card-bd"><slot></slot></view>\n</view>\n`,
          'components/mp-card/mp-card.wxss': `.mp-card { background: #fff; border-radius: 18rpx; padding: 22rpx; margin-bottom: 18rpx; border-left: 8rpx solid #07c160; }\n.mp-card-hd { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10rpx; }\n.mp-card-t { font-weight: 600; font-size: 29rpx; }\n.mp-card-b { font-size: 22rpx; color: #07c160; background: #e8f8ef; padding: 4rpx 14rpx; border-radius: 999rpx; }\n.mp-card-bd { font-size: 25rpx; color: #555; }\n`,
          'components/mp-card/mp-card.js': `Component({\n  properties: {\n    title: { type: String, value: '自定义组件' },\n    badge: { type: String, value: 'Component' },\n  },\n  methods: {\n    onCardTap() {\n      this.triggerEvent('cardtap', { title: this.data.title });\n    },\n  },\n});\n`,
          'pages/index/index.json': JSON.stringify({
            navigationBarTitleText: '微信小程序效果展示',
            enablePullDownRefresh: true,
            usingComponents: { 'mp-card': '/components/mp-card/mp-card' },
          }, null, 2),
          'pages/index/index.wxml': `<wxs module="fmt" src="../../utils/fmt.wxs" />\n<view class="container">\n  <swiper class="banner" indicator-dots="true" autoplay="true" circular="true" interval="3200">\n    <swiper-item wx:for="{{banners}}" wx:key="id">\n      <view class="slide" style="background: {{item.bg}}">\n        <view class="slide-t">{{item.title}}</view>\n        <view class="slide-s">{{item.sub}}</view>\n      </view>\n    </swiper-item>\n  </swiper>\n\n  <mp-card title="自定义组件 + WXS + 事件" badge="{{fmt.upper('live')}}" bind:cardtap="onCardTap">\n    <text>点击卡片将触发 triggerEvent 回调；金额格式化示例：{{fmt.money(price)}}</text>\n  </mp-card>\n\n  <view class="card">\n    <view class="card-title">计数器与页面传参</view>\n    <view class="row">\n      <text class="muted">当前计数：{{count}}</text>\n      <view class="btn-row">\n        <button size="mini" bindtap="dec">-</button>\n        <button size="mini" type="primary" bindtap="inc">+1</button>\n      </view>\n    </view>\n    <view style="margin-top: 20rpx">\n      <button type="primary" bindtap="goDetail">带参数跳转详情页 →</button>\n    </view>\n  </view>\n\n  <view class="card">\n    <view class="card-title">动画演示 (wx.createAnimation)</view>\n    <view class="anim-box" animation="{{animData}}">WebIDE</view>\n    <view class="btn-row" style="margin-top: 16rpx">\n      <button size="mini" bindtap="runAnim">旋转缩放</button>\n      <button size="mini" type="warn" plain="true" bindtap="resetAnim">复位</button>\n    </view>\n  </view>\n</view>\n`,
          'pages/index/index.wxss': `.banner { height: 240rpx; border-radius: 20rpx; overflow: hidden; margin-bottom: 22rpx; }\n.slide { height: 100%; padding: 36rpx; color: #fff; display: flex; flex-direction: column; justify-content: center; }\n.slide-t { font-size: 36rpx; font-weight: 700; margin-bottom: 8rpx; }\n.slide-s { font-size: 24rpx; opacity: 0.9; }\n.anim-box { width: 160rpx; height: 90rpx; border-radius: 16rpx; background: linear-gradient(135deg, #07c160, #10aeff); color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 700; }\n`,
          'pages/index/index.js': `Page({\n  data: {\n    count: 1,\n    price: 99.5,\n    animData: {},\n    banners: [\n      { id: 1, title: 'Web 原生小程序沙箱', sub: 'WXML / WXSS / JS / WXS 零上传运行', bg: 'linear-gradient(135deg,#07c160,#059669)' },\n      { id: 2, title: 'rpx 自适应缩放', sub: '支持 iPhone / Android / iPad 预览', bg: 'linear-gradient(135deg,#2563eb,#06b6d4)' },\n      { id: 3, title: '内置 DevTools 面板', sub: 'Console / AppData / WXML / Storage / Network', bg: 'linear-gradient(135deg,#7c3aed,#ec4899)' },\n    ],\n  },\n  onLoad() {\n    wx.setTabBarBadge({ index: 1, text: 'NEW' });\n  },\n  onPullDownRefresh() {\n    setTimeout(() => {\n      wx.stopPullDownRefresh();\n      wx.showToast({ title: '已刷新', icon: 'success' });\n    }, 700);\n  },\n  inc() { this.setData({ count: this.data.count + 1 }); },\n  dec() { this.setData({ count: Math.max(0, this.data.count - 1) }); },\n  onCardTap(e) {\n    wx.showToast({ title: '收到事件: ' + e.detail.title, icon: 'none' });\n  },\n  goDetail() {\n    wx.navigateTo({ url: '/pages/detail/detail?id=' + this.data.count + '&from=home' });\n  },\n  runAnim() {\n    const a = wx.createAnimation({ duration: 450, timingFunction: 'ease' });\n    a.scale(1.15).rotate(12).translateX(60).step();\n    this.setData({ animData: a.export() });\n  },\n  resetAnim() {\n    const a = wx.createAnimation({ duration: 300, timingFunction: 'ease' });\n    a.scale(1).rotate(0).translateX(0).step();\n    this.setData({ animData: a.export() });\n  },\n});\n`,
          'pages/components/components.json': JSON.stringify({ navigationBarTitleText: '表单与组件' }, null, 2),
          'pages/components/components.wxml': `<view class="container">\n  <form bindsubmit="onSubmit">\n    <view class="card">\n      <view class="card-title">表单控件</view>\n      <view class="field"><text class="muted">昵称</text><input name="name" class="inp" value="{{name}}" placeholder="请输入昵称" /></view>\n      <view class="field row"><text class="muted">开启通知</text><switch name="notify" checked="{{notify}}" bindchange="onSwitch" /></view>\n      <view class="field"><text class="muted">进度滑块 ({{sliderVal}}%)</text><slider name="level" min="0" max="100" value="{{sliderVal}}" show-value="true" bindchange="onSlide" /><progress percent="{{sliderVal}}" show-info="true" stroke-width="6" border-radius="4" /></view>\n      <view class="field">\n        <picker name="city" mode="region" value="{{region}}" bindchange="onRegion">\n          <view class="row"><text class="muted">所在地区</text><text class="chip">{{region[0]}} {{region[1]}} {{region[2]}}</text></view>\n        </picker>\n      </view>\n      <view class="field">\n        <radio-group name="theme" bindchange="onRadio" class="btn-row">\n          <label><radio value="light" checked="true" /> 浅色</label>\n          <label><radio value="dark" /> 深色</label>\n          <label><radio value="auto" /> 跟随系统</label>\n        </radio-group>\n      </view>\n      <button type="primary" form-type="submit">提交表单</button>\n    </view>\n  </form>\n  <view class="card">\n    <view class="card-title">Canvas 2D 绘图</view>\n    <canvas canvas-id="demoCanvas" style="width:100%;height:180rpx;border-radius:12rpx;background:#f8fafc"></canvas>\n    <button size="mini" style="margin-top:12rpx" bindtap="drawChart">重绘图表</button>\n  </view>\n  <view class="card" wx:if="{{result}}"><view class="card-title">提交结果</view><text class="muted">{{result}}</text></view>\n</view>\n`,
          'pages/components/components.wxss': `.field { margin-bottom: 22rpx; }\n.inp { margin-top: 8rpx; padding: 14rpx 18rpx; background: #f3f4f6; border-radius: 12rpx; }\n`,
          'pages/components/components.js': `Page({\n  data: { name: 'WebIDE', notify: true, sliderVal: 62, region: ['广东省', '深圳市', '南山区'], result: '' },\n  onReady() { this.drawChart(); },\n  onSwitch(e) { this.setData({ notify: e.detail.value }); },\n  onSlide(e) { this.setData({ sliderVal: e.detail.value }); },\n  onRegion(e) { this.setData({ region: e.detail.value }); },\n  onRadio(e) { console.log('radio:', e.detail.value); },\n  onSubmit(e) {\n    this.setData({ result: JSON.stringify(e.detail.value, null, 2) });\n    wx.showToast({ title: '表单已提交', icon: 'success' });\n  },\n  drawChart() {\n    const ctx = wx.createCanvasContext('demoCanvas', this);\n    const vals = [35, 68, 52, 88, 74, 96];\n    ctx.setFillStyle('#07c160');\n    vals.forEach((v, i) => {\n      const h = v * 0.72;\n      ctx.fillRect(16 + i * 50, 82 - h, 28, h);\n    });\n    ctx.setFillStyle('#64748b');\n    ctx.setFontSize(11);\n    ctx.fillText('wx.createCanvasContext()', 16, 14);\n    ctx.draw();\n  },\n});\n`,
          'pages/api/api.json': JSON.stringify({ navigationBarTitleText: 'wx.* 接口调试' }, null, 2),
          'pages/api/api.wxml': `<view class="container">\n  <view class="card">\n    <view class="card-title">交互反馈与摄像头</view>\n    <view class="btn-row">\n      <button size="mini" type="primary" bindtap="toast">Toast</button>\n      <button size="mini" bindtap="modal">Modal</button>\n      <button size="mini" bindtap="sheet">ActionSheet</button>\n      <button size="mini" bindtap="scan">📷 摄像头扫码</button>\n      <button size="mini" type="primary" bindtap="takePhoto">📷 摄像头拍照</button>\n      <button size="mini" bindtap="vibrate">震动反馈</button>\n    </view>\n    <image wx:if="{{photo}}" src="{{photo}}" mode="aspectFit" style="width:100%;height:300rpx;margin-top:16rpx;border-radius:12rpx;background:#111" bindtap="previewPhoto" />\n  </view>\n  <view class="card">\n    <view class="card-title">网络请求 (含内置 Mock 规则)</view>\n    <button type="primary" bindtap="fetchMock">请求 /feed (Mock)</button>\n    <view wx:for="{{feed}}" wx:key="id" class="row" style="margin-top:16rpx;padding:12rpx 0;border-bottom:1rpx solid #eee">\n      <text>{{item.title}}</text>\n      <text class="chip">{{item.tag}}</text>\n    </view>\n  </view>\n  <view class="card">\n    <view class="card-title">系统信息与存储</view>\n    <view class="btn-row">\n      <button size="mini" bindtap="sysInfo">读取设备信息</button>\n      <button size="mini" bindtap="saveStorage">写入 Storage</button>\n    </view>\n    <text wx:if="{{log}}" class="muted" style="display:block;margin-top:14rpx">{{log}}</text>\n  </view>\n</view>\n`,
          'pages/api/api.js': `Page({\n  data: { feed: [], log: '', photo: '' },\n  toast() { wx.showToast({ title: '操作成功', icon: 'success' }); },\n  modal() {\n    wx.showModal({\n      title: '确认操作',\n      content: '这是模拟器内置的 wx.showModal 弹窗。',\n      success: (r) => wx.showToast({ title: r.confirm ? '点击了确定' : '已取消', icon: 'none' }),\n    });\n  },\n  sheet() {\n    wx.showActionSheet({\n      itemList: ['拍照上传', '从相册选择', '生成分享海报'],\n      success: (r) => wx.showToast({ title: '选择了 #' + (r.tapIndex + 1), icon: 'none' }),\n    });\n  },\n  scan() {\n    wx.scanCode({\n      success: (r) => this.setData({ log: '扫码结果: ' + r.result }),\n      fail: (e) => this.setData({ log: '扫码取消/失败: ' + (e.errMsg || '') }),\n    });\n  },\n  takePhoto() {\n    wx.chooseMedia({\n      count: 1,\n      mediaType: ['image'],\n      sourceType: ['camera'],\n      success: (r) => this.setData({ photo: r.tempFilePaths[0], log: '已通过浏览器摄像头拍照' }),\n      fail: (e) => this.setData({ log: '拍照取消/失败: ' + (e.errMsg || '') }),\n    });\n  },\n  previewPhoto() {\n    if (this.data.photo) wx.previewImage({ urls: [this.data.photo] });\n  },\n  vibrate() { wx.vibrateShort({}); },\n  fetchMock() {\n    wx.showLoading({ title: '请求中...' });\n    wx.request({\n      url: 'https://api.example.local/feed',\n      success: (res) => {\n        wx.hideLoading();\n        this.setData({ feed: res.data.items || [], log: 'HTTP ' + res.statusCode + ' ' + res.data.message });\n      },\n      fail: (err) => {\n        wx.hideLoading();\n        this.setData({ log: '请求失败: ' + err.errMsg });\n      },\n    });\n  },\n  sysInfo() {\n    const s = wx.getSystemInfoSync();\n    this.setData({ log: s.model + ' · ' + s.windowWidth + '×' + s.windowHeight + ' · SDK ' + s.SDKVersion });\n  },\n  saveStorage() {\n    wx.setStorageSync('demo_ts', new Date().toLocaleTimeString());\n    wx.showToast({ title: '已写入 Storage', icon: 'success' });\n  },\n});\n`,
          'pages/profile/profile.json': JSON.stringify({ navigationBarTitleText: '我的' }, null, 2),
          'pages/profile/profile.wxml': `<view class="container">\n  <view class="card row">\n    <view>\n      <view class="card-title" style="margin-bottom:6rpx">{{user.nickName}}</view>\n      <text class="muted">浏览器本地沙箱运行 · 零服务端存储</text>\n    </view>\n    <button size="mini" type="primary" bindtap="auth">模拟授权</button>\n  </view>\n  <view class="card">\n    <rich-text nodes="{{html}}"></rich-text>\n  </view>\n</view>\n`,
          'pages/profile/profile.js': `Page({\n  data: {\n    user: { nickName: '未登录访客' },\n    html: '<div><b>能力概览</b><p style="color:#666">支持 WXML / WXSS / rpx / WXS / Component / Storage / Mock Request 与 ZIP 导出到微信开发者工具。</p></div>',\n  },\n  auth() {\n    wx.getUserProfile({\n      desc: '展示昵称',\n      success: (r) => this.setData({ user: r.userInfo }),\n    });\n  },\n});\n`,
          'pages/detail/detail.json': JSON.stringify({ navigationBarTitleText: '详情页' }, null, 2),
          'pages/detail/detail.wxml': `<view class="container">\n  <view class="card">\n    <view class="card-title">页面路由参数</view>\n    <text class="muted">id = {{id}}, from = {{from}}</text>\n    <view style="margin-top:24rpx">\n      <button bindtap="goBack">← 返回上一页</button>\n    </view>\n  </view>\n</view>\n`,
          'pages/detail/detail.js': `Page({\n  data: { id: '', from: '' },\n  onLoad(opts) { this.setData({ id: opts.id || '-', from: opts.from || '-' }); },\n  goBack() { wx.navigateBack(); },\n});\n`,
        },
      },

      todo: {
        nameZh: '待办清单 (Storage + 组件)',
        nameEn: 'Todo List (Storage + Component)',
        files: {
          'app.json': JSON.stringify({
            pages: ['pages/index/index'],
            window: { navigationBarTitleText: '待办清单', navigationBarBackgroundColor: '#ffffff', navigationBarTextStyle: 'black' },
          }, null, 2),
          'app.js': `App({ onLaunch() { console.log('Todo app launched'); } });\n`,
          'app.wxss': `page { background: #f3f4f6; font-size: 28rpx; }\n.wrap { padding: 24rpx; }\n`,
          'components/todo-item/todo-item.json': JSON.stringify({ component: true }, null, 2),
          'components/todo-item/todo-item.wxml': `<view class="item {{item.done ? 'done' : ''}}">\n  <view class="left" bindtap="toggle"><icon type="{{item.done ? 'success' : 'info_circle'}}" size="20" color="{{item.done ? '#07c160' : '#cbd5e1'}}" /><text class="txt">{{item.text}}</text></view>\n  <button size="mini" type="warn" plain="true" bindtap="remove">删</button>\n</view>\n`,
          'components/todo-item/todo-item.wxss': `.item { display:flex; align-items:center; justify-content:space-between; background:#fff; padding:22rpx; border-radius:16rpx; margin-bottom:14rpx; }\n.left { display:flex; align-items:center; gap:16rpx; flex:1; }\n.done .txt { text-decoration: line-through; color: #94a3b8; }\n`,
          'components/todo-item/todo-item.js': `Component({\n  properties: { item: { type: Object, value: {} } },\n  methods: {\n    toggle() { this.triggerEvent('toggle', { id: this.data.item.id }); },\n    remove() { this.triggerEvent('remove', { id: this.data.item.id }); },\n  },\n});\n`,
          'pages/index/index.json': JSON.stringify({ usingComponents: { 'todo-item': '/components/todo-item/todo-item' } }, null, 2),
          'pages/index/index.wxml': `<view class="wrap">\n  <view class="add-row">\n    <input class="inp" value="{{draft}}" placeholder="输入新待办..." bindinput="onInput" bindconfirm="add" />\n    <button size="mini" type="primary" bindtap="add">添加</button>\n  </view>\n  <view class="stats">已完成 {{doneCount}} / {{list.length}}</view>\n  <todo-item wx:for="{{list}}" wx:key="id" item="{{item}}" bind:toggle="onToggle" bind:remove="onRemove" />\n</view>\n`,
          'pages/index/index.wxss': `.add-row { display:flex; gap:12rpx; margin-bottom:18rpx; }\n.inp { flex:1; background:#fff; border-radius:14rpx; padding:16rpx 20rpx; }\n.stats { font-size:24rpx; color:#64748b; margin-bottom:16rpx; }\n`,
          'pages/index/index.js': `Page({\n  data: { draft: '', list: [], doneCount: 0 },\n  onLoad() {\n    const saved = wx.getStorageSync('todos') || [\n      { id: 1, text: '体验小程序模拟器组件', done: true },\n      { id: 2, text: '编辑右侧代码并按 Cmd+S 热重载', done: false },\n    ];\n    this.sync(saved);\n  },\n  sync(list) {\n    wx.setStorageSync('todos', list);\n    this.setData({ list, doneCount: list.filter(x => x.done).length });\n  },\n  onInput(e) { this.setData({ draft: e.detail.value }); },\n  add() {\n    const t = this.data.draft.trim();\n    if (!t) return;\n    this.setData({ draft: '' });\n    this.sync([{ id: Date.now(), text: t, done: false }, ...this.data.list]);\n  },\n  onToggle(e) {\n    this.sync(this.data.list.map(x => x.id === e.detail.id ? { ...x, done: !x.done } : x));\n  },\n  onRemove(e) {\n    this.sync(this.data.list.filter(x => x.id !== e.detail.id));\n  },\n});\n`,
        },
      },

      shop: {
        nameZh: '电商示例 (TabBar 角标 + WXS)',
        nameEn: 'Mini Shop (TabBar Badge + WXS)',
        files: {
          'app.json': JSON.stringify({
            pages: ['pages/index/index', 'pages/cart/cart'],
            window: { navigationBarTitleText: '极简商城', navigationBarBackgroundColor: '#111827', navigationBarTextStyle: 'white' },
            tabBar: {
              selectedColor: '#07c160',
              list: [
                { pagePath: 'pages/index/index', text: '商品' },
                { pagePath: 'pages/cart/cart', text: '购物车' },
              ],
            },
          }, null, 2),
          'app.js': `App({ globalData: { cart: [] } });\n`,
          'app.wxss': `page { background:#f5f5f5; font-size:28rpx; } .p { padding:20rpx; }\n`,
          'utils/price.wxs': `module.exports = { fmt: function(p) { return '¥' + (Number(p) || 0).toFixed(2); } };\n`,
          'pages/index/index.wxml': `<wxs module="price" src="../../utils/price.wxs" />\n<view class="p grid">\n  <view class="goods" wx:for="{{goods}}" wx:key="id">\n    <view class="thumb" style="background:{{item.bg}}">{{item.name}}</view>\n    <view class="meta">\n      <text class="pri">{{price.fmt(item.price)}}</text>\n      <button size="mini" type="primary" data-id="{{item.id}}" bindtap="addCart">加购</button>\n    </view>\n  </view>\n</view>\n`,
          'pages/index/index.wxss': `.grid { display:flex; flex-wrap:wrap; gap:18rpx; }\n.goods { width:calc(50% - 9rpx); background:#fff; border-radius:18rpx; overflow:hidden; }\n.thumb { height:180rpx; display:flex; align-items:center; justify-content:center; color:#fff; font-weight:700; font-size:32rpx; }\n.meta { padding:16rpx; display:flex; align-items:center; justify-content:space-between; }\n.pri { color:#ef4444; font-weight:700; }\n`,
          'pages/index/index.js': `Page({\n  data: {\n    goods: [\n      { id: 1, name: '机械键盘', price: 399, bg: 'linear-gradient(135deg,#2563eb,#38bdf8)' },\n      { id: 2, name: '降噪耳机', price: 899, bg: 'linear-gradient(135deg,#7c3aed,#ec4899)' },\n      { id: 3, name: '便携显示', price: 1299, bg: 'linear-gradient(135deg,#059669,#34d399)' },\n      { id: 4, name: '扩展坞', price: 199, bg: 'linear-gradient(135deg,#ea580c,#fbbf24)' },\n    ],\n  },\n  addCart(e) {\n    const id = Number(e.currentTarget.dataset.id);\n    const g = this.data.goods.find(x => x.id === id);\n    if (!g) return;\n    const cart = getApp().globalData.cart;\n    cart.push(g);\n    wx.setTabBarBadge({ index: 1, text: String(cart.length) });\n    wx.showToast({ title: '已加入购物车', icon: 'success', duration: 900 });\n  },\n});\n`,
          'pages/cart/cart.wxml': `<wxs module="price" src="../../utils/price.wxs" />\n<view class="p">\n  <view wx:if="{{!cart.length}}" class="empty">购物车为空，去逛逛吧～</view>\n  <view wx:else>\n    <view class="row" wx:for="{{cart}}" wx:key="index"><text>{{item.name}}</text><text>{{price.fmt(item.price)}}</text></view>\n    <view class="total">合计：{{price.fmt(total)}}</view>\n    <button type="primary" bindtap="checkout">模拟结算</button>\n  </view>\n</view>\n`,
          'pages/cart/cart.wxss': `.empty { text-align:center; padding:120rpx 0; color:#888; }\n.row { background:#fff; padding:22rpx; border-radius:14rpx; margin-bottom:14rpx; display:flex; justify-content:space-between; }\n.total { text-align:right; font-weight:700; font-size:32rpx; margin:24rpx 0; color:#ef4444; }\n`,
          'pages/cart/cart.js': `Page({\n  data: { cart: [], total: 0 },\n  onShow() {\n    const cart = getApp().globalData.cart;\n    const total = cart.reduce((s, x) => s + x.price, 0);\n    this.setData({ cart: [...cart], total });\n  },\n  checkout() {\n    wx.showModal({\n      title: '订单确认',\n      content: '共 ' + this.data.cart.length + ' 件商品，合计 ¥' + this.data.total.toFixed(2),\n      success: (r) => {\n        if (r.confirm) {\n          getApp().globalData.cart = [];\n          wx.removeTabBarBadge({ index: 1 });\n          this.setData({ cart: [], total: 0 });\n          wx.showToast({ title: '结算成功', icon: 'success' });\n        }\n      },\n    });\n  },\n});\n`,
        },
      },

      blank: {
        nameZh: '空白起步模板',
        nameEn: 'Blank Starter',
        files: {
          'app.json': JSON.stringify({
            pages: ['pages/index/index'],
            window: { navigationBarTitleText: 'Hello Mini Program' },
          }, null, 2),
          'app.js': `App({ onLaunch() {} });\n`,
          'app.wxss': `page { background: #fff; padding: 32rpx; font-size: 30rpx; }\n`,
          'pages/index/index.wxml': `<view>\n  <text>{{msg}}</text>\n</view>\n`,
          'pages/index/index.js': `Page({ data: { msg: 'Hello WeChat Mini Program!' } });\n`,
        },
      },
    };
  }

  // ---------- Main Tool Module ----------
  M.miniprogram = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText, downloadBlob } = ctx;
    const templates = createTemplates();
    let files = { ...templates.showcase.files };
    let activeFile = 'pages/index/index.wxml';
    let mockRules = JSON.parse(JSON.stringify(DEFAULT_MOCK_RULES));
    let device = DEVICES[0];
    let zoom = 0.85;
    let theme = 'light';
    let network = 'wifi';
    let devTab = 'console';
    let sessionToken = makeToken();
    let frameReady = false;
    let consoleLogs = [];
    let appDataState = { route: '', data: {} };
    let wxmlTree = null;
    let storageItems = [];
    let networkLogs = [];
    let routeStack = [];
    let devRenderTimer = null;
    let devRenderNeedTabs = false;
    let devRenderNeedBody = false;

    const scheduleDevRender = ({ tabs = false, body = false } = {}) => {
      if (tabs) devRenderNeedTabs = true;
      if (body) devRenderNeedBody = true;
      if (devRenderTimer) return;
      devRenderTimer = setTimeout(() => {
        devRenderTimer = null;
        const doTabs = devRenderNeedTabs;
        const doBody = devRenderNeedBody;
        devRenderNeedTabs = false;
        devRenderNeedBody = false;
        if (doTabs) renderDevTabs();
        if (doBody) renderDevBody();
      }, 100);
    };

    const sendToSandbox = (cmd, extra = {}) => {
      if (!frame.contentWindow || !frameReady) return;
      frame.contentWindow.postMessage({ __mpHost: 1, token: sessionToken, cmd, ...extra }, '*');
    };

    const bootSandbox = () => {
      sessionToken = makeToken();
      frameReady = false;
      frame.src = '/mp-sandbox.html';
    };

    const reloadSandbox = () => {
      if (!frameReady) return bootSandbox();
      sendToSandbox('reload', { files, mockRules });
    };

    // ---------- Top Toolbar ----------
    const bar = el('div', 'tb-row mp-toolbar');
    const tplSel = el('select', 'tb-sel mp-sel');
    for (const [k, v] of Object.entries(templates)) {
      const o = el('option', '', zh ? v.nameZh : v.nameEn);
      o.value = k;
      tplSel.append(o);
    }
    const devSel = el('select', 'tb-sel mp-sel');
    devSel.style.maxWidth = '240px';
    if (CATALOG) {
      CATALOG.populateDeviceSelect(devSel, { includeTablet: true, selectedId: device.id, zh });
    } else {
      for (const d of DEVICES) {
        const o = el('option', '', `${d.name} (${d.width}×${d.height})`);
        o.value = d.id;
        devSel.append(o);
      }
    }
    const zoomSel = el('select', 'tb-sel mp-sel-sm');
    for (const z of [0.75, 0.85, 1]) {
      const o = el('option', '', `${Math.round(z * 100)}%`);
      o.value = String(z);
      if (z === zoom) o.selected = true;
      zoomSel.append(o);
    }
    const netSel = el('select', 'tb-sel mp-sel-sm');
    for (const [id, lbl] of NETWORKS) {
      const o = el('option', '', lbl);
      o.value = id;
      netSel.append(o);
    }
    const themeBtn = el('button', 'tb-btn sec sm', zh ? '☀ 浅色' : '☀ Light');
    const camBtn = el('button', 'tb-btn sec sm', zh ? '📷 摄像头' : '📷 Camera');
    const runBtn = el('button', 'tb-btn sm', zh ? '▶ 运行' : '▶ Run');
    const ptrBtn = el('button', 'tb-btn sec sm', zh ? '↻ 下拉刷新' : '↻ Refresh');
    const wsBtn = el('button', 'tb-btn sec sm', zh ? '📂 导入工作区' : '📂 Workspace');
    const zipBtn = el('button', 'tb-btn sec sm', zh ? '📦 导入目录/ZIP' : '📦 Folder/ZIP');
    const expBtn = el('button', 'tb-btn sec sm', zh ? '💾 导出 ZIP' : '💾 Export ZIP');
    [themeBtn, camBtn, runBtn, ptrBtn, wsBtn, zipBtn, expBtn].forEach(b => { b.type = 'button'; });

    const dirInp = el('input'); dirInp.type = 'file'; dirInp.webkitdirectory = true; dirInp.multiple = true; dirInp.hidden = true;
    const zipInp = el('input'); zipInp.type = 'file'; zipInp.accept = '.zip'; zipInp.hidden = true;

    bar.append(tplSel, devSel, zoomSel, netSel, themeBtn, camBtn, el('span', 'sp'), runBtn, ptrBtn, wsBtn, zipBtn, expBtn, dirInp, zipInp);

    // ---------- Main Split Layout ----------
    const shell = el('div', 'mp-shell');

    // Left: Phone Stage
    const stageWrap = el('div', 'mp-stage-wrap');
    const routeBar = el('div', 'mp-route-bar');
    const backBtn = el('button', 'tb-btn sec sm', '‹');
    backBtn.type = 'button';
    backBtn.title = zh ? '返回上一页' : 'Back';
    backBtn.onclick = () => sendToSandbox('back');
    const routeTxt = el('span', 'mp-route-txt tb-mono', '/pages/index/index');
    routeBar.append(backBtn, routeTxt);

    const phoneFrameWrap = el('div', 'mp-phone-scroll');
    const phoneBezel = el('div', 'mp-bezel');
    const frame = document.createElement('iframe');
    frame.className = 'mp-iframe';
    frame.title = zh ? '微信小程序模拟器沙箱' : 'WeChat Mini Program Sandbox';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms'); // opaque origin (no parent-origin access)
    frame.allow = 'camera; microphone';
    phoneBezel.append(frame);
    phoneFrameWrap.append(phoneBezel);
    stageWrap.append(routeBar, phoneFrameWrap);

    const applyPhoneSize = () => {
      phoneBezel.style.width = `${device.width}px`;
      phoneBezel.style.height = `${device.height}px`;
      phoneBezel.style.transform = `scale(${zoom})`;
      phoneBezel.style.marginBottom = `${Math.round(device.height * (zoom - 1))}px`;
      phoneBezel.style.marginRight = `${Math.round(device.width * (zoom - 1))}px`;
    };
    applyPhoneSize();

    // Right: Code Editor + DevTools
    const rightCol = el('div', 'mp-right');
    const edCard = el('div', 'mp-editor-card');
    const edHead = el('div', 'mp-pane-head');
    const edTitle = el('span', 'mp-pane-title tb-mono', activeFile);
    const newFileBtn = el('button', 'tb-btn sec sm', zh ? '+ 新建' : '+ File');
    const delFileBtn = el('button', 'tb-btn sec sm', zh ? '删除' : 'Del');
    const saveRunBtn = el('button', 'tb-btn sm', zh ? '应用 (Ctrl+S)' : 'Apply (Ctrl+S)');
    [newFileBtn, delFileBtn, saveRunBtn].forEach(b => { b.type = 'button'; });
    edHead.append(el('span', '', zh ? '项目文件' : 'Files'), edTitle, el('span', 'sp'), newFileBtn, delFileBtn, saveRunBtn);

    const edSplit = el('div', 'mp-editor-split');
    const fileTree = el('div', 'mp-file-tree');
    const codeTa = el('textarea', 'mp-code-ta');
    codeTa.spellcheck = false;
    edSplit.append(fileTree, codeTa);
    edCard.append(edHead, edSplit);

    const renderFileTree = () => {
      fileTree.textContent = '';
      const sorted = Object.keys(files).sort();
      for (const p of sorted) {
        const b = el('button', 'mp-file-item' + (p === activeFile ? ' on' : ''), p);
        b.type = 'button';
        b.title = p;
        b.onclick = () => {
          activeFile = p;
          edTitle.textContent = p;
          for (const ch of fileTree.children) ch.classList.toggle('on', ch.title === p);
          const v = files[p];
          codeTa.disabled = typeof v === 'string' && v.startsWith('data:image/');
          codeTa.value = codeTa.disabled ? (zh ? '[二进制图片资源 — 已以 data: URL 内嵌]' : '[Binary image asset]') : String(v ?? '');
        };
        fileTree.append(b);
      }
      if (activeFile in files) {
        const v = files[activeFile];
        codeTa.disabled = typeof v === 'string' && v.startsWith('data:image/');
        codeTa.value = codeTa.disabled ? (zh ? '[二进制图片资源 — 已以 data: URL 内嵌]' : '[Binary image asset]') : String(v ?? '');
      }
    };

    const commitEditor = (andReload = false) => {
      if (activeFile && !codeTa.disabled) files[activeFile] = codeTa.value;
      if (andReload) reloadSandbox();
    };
    codeTa.addEventListener('input', () => {
      if (activeFile && !codeTa.disabled) files[activeFile] = codeTa.value;
    });
    codeTa.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        commitEditor(true);
        ctx.host?.toast?.(zh ? '已应用并热重载' : 'Applied & reloaded');
      }
    });
    saveRunBtn.onclick = () => commitEditor(true);
    newFileBtn.onclick = () => {
      const name = prompt(zh ? '输入新建文件路径（如 pages/about/about.wxml）：' : 'New file path (e.g. pages/about/about.wxml):', 'pages/new/new.wxml');
      if (!name) return;
      const clean = name.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!clean) return;
      if (!(clean in files)) files[clean] = clean.endsWith('.json') ? '{}' : '';
      activeFile = clean;
      edTitle.textContent = clean;
      renderFileTree();
    };
    delFileBtn.onclick = () => {
      if (!activeFile || !(activeFile in files)) return;
      if (Object.keys(files).length <= 1) return;
      delete files[activeFile];
      activeFile = Object.keys(files).sort()[0] || '';
      edTitle.textContent = activeFile;
      renderFileTree();
    };

    // DevTools Panel (5 Tabs)
    const dtCard = el('div', 'mp-dt-card');
    const dtTabs = el('div', 'mp-dt-tabs');
    const dtBody = el('div', 'mp-dt-body');
    const DT_DEFS = [
      ['console', 'Console'],
      ['appdata', 'AppData'],
      ['wxml', 'WXML'],
      ['storage', 'Storage'],
      ['network', 'Network'],
    ];

    const renderDevTabs = () => {
      dtTabs.textContent = '';
      for (const [id, lbl] of DT_DEFS) {
        const badge = id === 'console' && consoleLogs.length ? ` (${consoleLogs.length})`
          : id === 'network' && networkLogs.length ? ` (${networkLogs.length})`
          : id === 'storage' && storageItems.length ? ` (${storageItems.length})` : '';
        const b = el('button', 'tb-tab' + (devTab === id ? ' on' : ''), lbl + badge);
        b.type = 'button';
        b.onclick = () => { devTab = id; renderDevTabs(); renderDevBody(); };
        dtTabs.append(b);
      }
      if (devTab === 'console' || devTab === 'network') {
        const clr = el('button', 'tb-btn sec sm', zh ? '清空' : 'Clear');
        clr.type = 'button';
        clr.style.marginLeft = 'auto';
        clr.onclick = () => {
          if (devTab === 'console') consoleLogs = [];
          else networkLogs = [];
          renderDevTabs();
          renderDevBody();
        };
        dtTabs.append(clr);
      }
    };

    const renderWxmlNode = (node, depth = 0) => {
      if (!node) return null;
      if (node.text !== undefined) {
        const row = el('div', 'mp-wxml-row mp-wxml-txt', `"${node.text}"`);
        row.style.paddingLeft = `${depth * 14 + 6}px`;
        return row;
      }
      const wrap = el('div', '');
      const attrStr = Object.entries(node.attrs || {}).map(([k, v]) => ` ${k}="${v}"`).join('');
      const row = el('div', 'mp-wxml-row', `<${node.tag}${attrStr}>`);
      row.style.paddingLeft = `${depth * 14 + 6}px`;
      wrap.append(row);
      for (const ch of node.children || []) {
        const n = renderWxmlNode(ch, depth + 1);
        if (n) wrap.append(n);
      }
      return wrap;
    };

    const renderDevBody = () => {
      dtBody.textContent = '';
      if (devTab === 'console') {
        if (!consoleLogs.length) return dtBody.append(el('div', 'tb-lbl', zh ? '暂无日志输出' : 'No console logs yet'));
        for (const entry of consoleLogs.slice(-120)) {
          const row = el('div', `mp-log-row lvl-${entry.level}`, `[${entry.level.toUpperCase()}] ${entry.text}`);
          dtBody.append(row);
        }
        dtBody.scrollTop = dtBody.scrollHeight;
      } else if (devTab === 'appdata') {
        const ta = el('textarea', 'tb-ta tb-mono mp-appdata-ta');
        ta.value = JSON.stringify(appDataState.data || {}, null, 2);
        const r = el('div', 'tb-row');
        r.append(el('span', 'tb-lbl', `${zh ? '当前页' : 'Route'}: /${appDataState.route || ''}`));
        const applyBtn = el('button', 'tb-btn sm', zh ? '应用 setData' : 'Apply setData');
        applyBtn.type = 'button';
        applyBtn.onclick = () => {
          try {
            const parsed = JSON.parse(ta.value);
            sendToSandbox('setDataOverride', { data: parsed });
            ctx.host?.toast?.(zh ? '已更新当前页 Data' : 'Updated page data');
          } catch (e) {
            ctx.host?.toast?.('JSON Error: ' + e.message, 'error');
          }
        };
        r.append(el('span', 'sp'), applyBtn);
        dtBody.append(r, ta);
      } else if (devTab === 'wxml') {
        if (!wxmlTree) return dtBody.append(el('div', 'tb-lbl', zh ? '等待页面渲染…' : 'Waiting for page render…'));
        const treeWrap = el('div', 'mp-wxml-tree tb-mono');
        treeWrap.append(renderWxmlNode(wxmlTree, 0));
        dtBody.append(treeWrap);
      } else if (devTab === 'storage') {
        const addRow = el('div', 'tb-row');
        const kInp = el('input', 'tb-inp tb-mono'); kInp.placeholder = 'key'; kInp.style.width = '120px';
        const vInp = el('input', 'tb-inp tb-mono'); vInp.placeholder = 'value (JSON or text)'; vInp.style.flex = '1';
        const setBtn = el('button', 'tb-btn sm', zh ? '写入' : 'Set');
        const clrBtn = el('button', 'tb-btn danger sm', zh ? '清空' : 'Clear');
        setBtn.type = clrBtn.type = 'button';
        setBtn.onclick = () => {
          if (!kInp.value.trim()) return;
          let val = vInp.value;
          try { val = JSON.parse(val); } catch {}
          sendToSandbox('storageOp', { op: 'set', key: kInp.value.trim(), value: val });
          kInp.value = ''; vInp.value = '';
        };
        clrBtn.onclick = () => sendToSandbox('storageOp', { op: 'clear' });
        addRow.append(kInp, vInp, setBtn, clrBtn);
        const tbl = el('table', 'tb-table');
        const thead = el('thead');
        const hr = el('tr');
        hr.append(el('th', '', 'Key'), el('th', '', 'Value'), el('th', '', ''));
        thead.append(hr);
        const tbody = el('tbody');
        for (const it of storageItems) {
          const tr = el('tr');
          const dBtn = el('button', 'tb-btn sec sm', '×');
          dBtn.type = 'button';
          dBtn.onclick = () => sendToSandbox('storageOp', { op: 'remove', key: it.key });
          const tdAct = el('td'); tdAct.append(dBtn);
          tr.append(el('td', 'tb-mono', it.key), el('td', 'tb-mono', typeof it.value === 'string' ? it.value : JSON.stringify(it.value)), tdAct);
          tbody.append(tr);
        }
        tbl.append(thead, tbody);
        dtBody.append(addRow, tbl);
      } else if (devTab === 'network') {
        const mockBox = el('details', 'mp-mock-box');
        mockBox.append(el('summary', 'tb-lbl', zh ? `Mock API 规则 (${mockRules.length})` : `Mock API Rules (${mockRules.length})`));
        const mockTa = el('textarea', 'tb-ta tb-mono');
        mockTa.style.minHeight = '90px';
        mockTa.value = JSON.stringify(mockRules, null, 2);
        const mSave = el('button', 'tb-btn sm', zh ? '保存 Mock 规则' : 'Save Mock Rules');
        mSave.type = 'button';
        mSave.onclick = () => {
          try {
            const next = JSON.parse(mockTa.value);
            if (!Array.isArray(next)) throw new Error('Expected JSON array');
            mockRules = next;
            sendToSandbox('setMockRules', { mockRules });
            ctx.host?.toast?.(zh ? 'Mock 规则已更新' : 'Mock rules updated');
          } catch (e) {
            ctx.host?.toast?.('JSON Error: ' + e.message, 'error');
          }
        };
        mockBox.append(mockTa, mSave);
        dtBody.append(mockBox);
        if (!networkLogs.length) {
          dtBody.append(el('div', 'tb-lbl', zh ? '暂无网络请求记录' : 'No network requests yet'));
        } else {
          const tbl = el('table', 'tb-table');
          const tbody = el('tbody');
          for (const req of networkLogs.slice(-60).reverse()) {
            const tr = el('tr');
            const badge = el('span', 'tb-badge ' + (req.error ? 'err' : 'ok'), req.error ? 'ERR' : String(req.status));
            const tdSt = el('td'); tdSt.append(badge);
            tr.append(
              tdSt,
              el('td', 'tb-mono', `${req.method}${req.mocked ? ' [MOCK]' : ''}`),
              el('td', 'tb-mono', req.url),
              el('td', 'tb-mono', `${req.duration}ms`)
            );
            tbody.append(tr);
          }
          tbl.append(tbody);
          dtBody.append(tbl);
        }
      }
    };

    dtCard.append(dtTabs, dtBody);
    rightCol.append(edCard, dtCard);
    shell.append(stageWrap, rightCol);
    root.append(bar, shell);

    // ---------- Toolbar Actions ----------
    tplSel.onchange = () => {
      const tpl = templates[tplSel.value];
      if (!tpl) return;
      files = { ...tpl.files };
      activeFile = Object.keys(files).find(k => k.endsWith('pages/index/index.wxml')) || Object.keys(files).sort()[0];
      edTitle.textContent = activeFile;
      consoleLogs = [];
      networkLogs = [];
      renderFileTree();
      renderDevTabs();
      renderDevBody();
      reloadSandbox();
    };
    devSel.onchange = () => {
      device = (CATALOG ? CATALOG.findDevice(devSel.value, DEVICES) : DEVICES.find(d => d.id === devSel.value)) || DEVICES[0];
      applyPhoneSize();
      sendToSandbox('setDevice', { device });
    };
    zoomSel.onchange = () => { zoom = Number(zoomSel.value) || 0.85; applyPhoneSize(); };
    netSel.onchange = () => { network = netSel.value; sendToSandbox('setNetwork', { network }); };
    themeBtn.onclick = () => {
      theme = theme === 'dark' ? 'light' : 'dark';
      themeBtn.textContent = theme === 'dark' ? (zh ? '🌙 深色' : '🌙 Dark') : (zh ? '☀ 浅色' : '☀ Light');
      sendToSandbox('setTheme', { theme });
    };
    runBtn.onclick = () => commitEditor(true);
    ptrBtn.onclick = () => sendToSandbox('triggerPullDown');

    wsBtn.onclick = async () => {
      if (!ctx.host?.listWorkspaceFiles || !ctx.host?.readWorkspaceFile) {
        return ctx.host?.toast?.(zh ? '当前宿主不支持读取工作区文件' : 'Workspace read API unavailable', 'warn');
      }
      try {
        const list = await ctx.host.listWorkspaceFiles();
        if (!list?.length) return ctx.host?.toast?.(zh ? '请先打开一个包含小程序的工作区' : 'Open a Mini Program workspace first', 'warn');
        const next = {};
        for (const rel of list) {
          if (TEXT_EXT_RE.test(rel)) {
            const d = await ctx.host.readWorkspaceFile(rel);
            next[rel] = d?.text ?? '';
          } else if (MIME_BY_EXT[(rel.split('.').pop() || '').toLowerCase()] && ctx.host.readWorkspaceBytes) {
            const u8 = await ctx.host.readWorkspaceBytes(rel);
            if (u8 && u8.length <= 2 * 1024 * 1024) next[rel] = bytesToDataUrl(u8, rel);
          }
        }
        const stripped = stripMiniprogramRoot(next);
        if (!('app.json' in stripped)) {
          return ctx.host?.toast?.(zh ? '工作区中未找到 app.json' : 'No app.json found in workspace', 'warn');
        }
        files = stripped;
        activeFile = Object.keys(files).sort()[0];
        edTitle.textContent = activeFile;
        renderFileTree();
        reloadSandbox();
        ctx.host?.toast?.(zh ? `已导入 ${Object.keys(files).length} 个文件` : `Imported ${Object.keys(files).length} files`);
      } catch (e) {
        ctx.host?.toast?.(e.message, 'error');
      }
    };

    zipBtn.onclick = () => {
      const choice = confirm(zh ? '点击「确定」导入 .zip 包；点击「取消」导入本地文件夹' : 'OK for .zip archive; Cancel for local folder');
      if (choice) zipInp.click();
      else dirInp.click();
    };
    zipInp.onchange = async () => {
      const f = zipInp.files?.[0];
      zipInp.value = '';
      if (!f) return;
      try {
        const next = await readZipFiles(await f.arrayBuffer());
        if (!('app.json' in next)) throw new Error(zh ? 'ZIP 中未找到 app.json' : 'No app.json in ZIP');
        files = next;
        activeFile = Object.keys(files).sort()[0];
        edTitle.textContent = activeFile;
        renderFileTree();
        reloadSandbox();
        ctx.host?.toast?.(zh ? `已导入 ${Object.keys(files).length} 个文件` : `Imported ${Object.keys(files).length} files`);
      } catch (e) {
        ctx.host?.toast?.(e.message, 'error');
      }
    };
    dirInp.onchange = async () => {
      const list = [...(dirInp.files || [])];
      dirInp.value = '';
      if (!list.length) return;
      const next = {};
      for (const f of list) {
        const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/').replace(/^[^/]+\//, '');
        if (!rel) continue;
        if (TEXT_EXT_RE.test(rel)) next[rel] = await f.text();
        else if (MIME_BY_EXT[(rel.split('.').pop() || '').toLowerCase()] && f.size <= 2 * 1024 * 1024) {
          next[rel] = bytesToDataUrl(new Uint8Array(await f.arrayBuffer()), rel);
        }
      }
      const stripped = stripMiniprogramRoot(next);
      if (!('app.json' in stripped)) {
        return ctx.host?.toast?.(zh ? '文件夹中未找到 app.json' : 'No app.json in folder', 'warn');
      }
      files = stripped;
      activeFile = Object.keys(files).sort()[0];
      edTitle.textContent = activeFile;
      renderFileTree();
      reloadSandbox();
      ctx.host?.toast?.(zh ? `已导入 ${Object.keys(files).length} 个文件` : `Imported ${Object.keys(files).length} files`);
    };

    expBtn.onclick = () => {
      commitEditor(false);
      const blob = buildZipBlob(files);
      downloadBlob(blob, 'miniprogram-project.zip');
      ctx.host?.toast?.(zh ? '已导出 ZIP，可直接用微信开发者工具打开' : 'Exported ZIP for WeChat DevTools');
    };

    // Drag-and-drop .zip onto stage
    stageWrap.addEventListener('dragover', (e) => { e.preventDefault(); });
    stageWrap.addEventListener('drop', async (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (!f || !f.name.toLowerCase().endsWith('.zip')) return;
      e.preventDefault();
      try {
        const next = await readZipFiles(await f.arrayBuffer());
        if (!('app.json' in next)) throw new Error('No app.json in ZIP');
        files = next;
        activeFile = Object.keys(files).sort()[0];
        edTitle.textContent = activeFile;
        renderFileTree();
        reloadSandbox();
      } catch (err) {
        ctx.host?.toast?.(err.message, 'error');
      }
    });

    // ---------- Parent-side Native <dialog> Browser Camera & QR Scanner ----------
    let activeCamDlg = null;
    function openCameraDialog({ mode = 'photo', facing = 'environment', title } = {}) {
      if (activeCamDlg) {
        try { activeCamDlg.close(); } catch {}
        activeCamDlg = null;
      }
      return new Promise((resolve) => {
        let settled = false;
        let stream = null;
        let scanTimer = null;
        let curFacing = facing === 'user' ? 'user' : 'environment';
        let curDeviceId = '';
        let mirror = curFacing === 'user';

        const finish = (res) => {
          if (settled) return;
          settled = true;
          resolve(res);
        };

        const dlg = document.createElement('dialog');
        dlg.className = 'cam-dlg';
        dlg.setAttribute('closedby', 'any');
        dlg.setAttribute('aria-labelledby', 'mp-cam-title');
        if (!('closedBy' in HTMLDialogElement.prototype)) {
          const outside = (e) => {
            const r = dlg.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
          };
          let pressedOut = false;
          dlg.addEventListener('pointerdown', (e) => { pressedOut = outside(e); });
          dlg.addEventListener('pointerup', (e) => { if (pressedOut && outside(e)) dlg.close(); });
        }

        const hd = el('div', 'tb-row');
        const h1 = el('h1', 'cam-title', title || (mode === 'qr' ? (zh ? '浏览器摄像头扫码' : 'Browser QR Scanner') : (zh ? '浏览器摄像头拍照' : 'Browser Camera Capture')));
        h1.id = 'mp-cam-title';
        const statusEl = el('span', 'tb-badge warn', zh ? '请求权限中…' : 'Requesting…');
        hd.append(h1, el('span', 'sp'), statusEl);

        const stage = el('div', 'cam-stage');
        const video = document.createElement('video');
        video.className = 'cam-video' + (mirror ? ' mirror' : '');
        video.autoplay = true;
        video.playsInline = true;
        video.muted = true;
        stage.append(video);
        if (mode === 'qr') stage.append(el('div', 'cam-qr-frame'));
        const emptyEl = el('div', 'cam-empty', '');
        emptyEl.hidden = true;
        stage.append(emptyEl);

        const devRow = el('div', 'tb-row');
        const devSel = el('select', 'tb-sel');
        devSel.style.flex = '1';
        devSel.style.height = '26px';
        devSel.style.fontSize = '11px';
        devSel.hidden = true;
        const flipBtn = el('button', 'tb-btn sec sm', zh ? '🔄 切换镜头' : '🔄 Flip');
        const retryBtn = el('button', 'tb-btn sec sm', zh ? '重新请求权限' : 'Retry');
        const mirLbl = el('label', 'and-chk');
        const mirChk = document.createElement('input');
        mirChk.type = 'checkbox';
        mirChk.checked = mirror;
        mirLbl.append(mirChk, el('span', '', zh ? '镜像' : 'Mirror'));
        [flipBtn, retryBtn].forEach(b => { b.type = 'button'; });
        devRow.append(devSel, flipBtn, mirLbl, retryBtn);

        const stopStream = () => {
          if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
          if (stream) {
            try { stream.getTracks().forEach(t => t.stop()); } catch {}
            stream = null;
          }
          video.srcObject = null;
        };

        const startStream = async () => {
          stopStream();
          emptyEl.hidden = true;
          if (!navigator.mediaDevices?.getUserMedia) {
            statusEl.className = 'tb-badge err';
            statusEl.textContent = zh ? '不支持摄像头' : 'Unavailable';
            emptyEl.textContent = zh ? '当前上下文不支持 getUserMedia（需要 HTTPS 或 localhost）' : 'getUserMedia unavailable (requires HTTPS or localhost)';
            emptyEl.hidden = false;
            return;
          }
          statusEl.className = 'tb-badge warn';
          statusEl.textContent = zh ? '请求权限中…' : 'Requesting…';
          try {
            const constraint = curDeviceId
              ? { deviceId: { exact: curDeviceId } }
              : { facingMode: { ideal: curFacing } };
            const s = await navigator.mediaDevices.getUserMedia({ video: constraint, audio: false });
            if (!dlg.open) { s.getTracks().forEach(t => t.stop()); return; }
            stream = s;
            video.srcObject = s;
            const tr = s.getVideoTracks()[0];
            const st = tr?.getSettings?.() || {};
            if (st.deviceId) curDeviceId = st.deviceId;
            statusEl.className = 'tb-badge ok';
            statusEl.textContent = zh ? '● 摄像头就绪' : '● Camera live';
            try {
              const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
              if (devs.length) {
                devSel.replaceChildren();
                devs.forEach((d, idx) => {
                  const o = el('option', '', d.label || `${zh ? '摄像头' : 'Camera'} ${idx + 1}`);
                  o.value = d.deviceId;
                  o.selected = d.deviceId === curDeviceId;
                  devSel.append(o);
                });
                devSel.hidden = false;
              }
            } catch {}
            if (mode === 'qr' && typeof window.BarcodeDetector === 'function') {
              let detector = null;
              try {
                detector = new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39'] });
              } catch {
                try { detector = new window.BarcodeDetector(); } catch {}
              }
              if (detector) {
                scanTimer = setInterval(async () => {
                  if (!dlg.open || !stream || video.readyState < 2) return;
                  try {
                    const hits = await detector.detect(video);
                    const hit = hits?.find(h => h?.rawValue);
                    if (hit) {
                      finish({ ok: true, text: String(hit.rawValue), scanType: String(hit.format || 'QR_CODE').toUpperCase() });
                      dlg.close();
                    }
                  } catch {}
                }, 250);
              }
            }
          } catch (err) {
            statusEl.className = 'tb-badge err';
            statusEl.textContent = zh ? '权限拒绝/不可用' : 'Denied/Unavailable';
            emptyEl.textContent = `${err?.message || err?.name || (zh ? '无法打开摄像头' : 'Failed to open camera')}`;
            emptyEl.hidden = false;
          }
        };

        mirChk.onchange = () => {
          mirror = mirChk.checked;
          video.classList.toggle('mirror', mirror);
        };
        devSel.onchange = () => {
          curDeviceId = devSel.value;
          startStream();
        };
        flipBtn.onclick = () => {
          curDeviceId = '';
          curFacing = curFacing === 'user' ? 'environment' : 'user';
          mirror = curFacing === 'user';
          mirChk.checked = mirror;
          video.classList.toggle('mirror', mirror);
          startStream();
        };
        retryBtn.onclick = () => startStream();

        const foot = el('div', 'tb-row');
        if (mode === 'qr') {
          const hasBd = typeof window.BarcodeDetector === 'function';
          const hint = el('div', 'tb-lbl', hasBd
            ? (zh ? '对准二维码自动识别；无摄像头或需调试也可直接输入内容：' : 'Point camera at QR code to auto-scan, or enter text below:')
            : (zh ? '当前浏览器不支持原生 BarcodeDetector，请在下方输入二维码内容：' : 'BarcodeDetector unsupported here — enter QR text below:'));
          hint.style.whiteSpace = 'normal';
          const qrRow = el('div', 'tb-row');
          const qrInp = el('input', 'tb-inp tb-mono');
          qrInp.style.flex = '1';
          qrInp.placeholder = 'https://developers.weixin.qq.com/miniprogram/dev/framework/';
          qrInp.value = 'https://developers.weixin.qq.com/miniprogram/dev/framework/';
          const okBtn = el('button', 'tb-btn sm', zh ? '确认文本' : 'Use Text');
          okBtn.type = 'button';
          okBtn.onclick = () => {
            finish({ ok: true, text: qrInp.value, scanType: 'QR_CODE' });
            dlg.close();
          };
          qrRow.append(qrInp, okBtn);
          const closeBtn = el('button', 'tb-btn sec sm', zh ? '关闭' : 'Close');
          closeBtn.type = 'button';
          closeBtn.onclick = () => dlg.close();
          foot.append(el('span', 'sp'), closeBtn);
          dlg.append(hd, stage, devRow, hint, qrRow, foot);
        } else {
          const snapBtn = el('button', 'tb-btn sm', zh ? '📸 拍照确认' : '📸 Capture Photo');
          snapBtn.type = 'button';
          snapBtn.autofocus = true;
          snapBtn.onclick = () => {
            if (!stream || !video.videoWidth) {
              ctx.host?.toast?.(zh ? '请等待摄像头画面就绪' : 'Wait for camera video frame', 'warn');
              return;
            }
            const cv = document.createElement('canvas');
            cv.width = video.videoWidth;
            cv.height = video.videoHeight;
            const cx = cv.getContext('2d');
            if (mirror) {
              cx.translate(cv.width, 0);
              cx.scale(-1, 1);
            }
            cx.drawImage(video, 0, 0, cv.width, cv.height);
            const dataUrl = cv.toDataURL('image/jpeg', 0.9);
            finish({ ok: true, dataUrl, size: Math.round(dataUrl.length * 0.75) });
            dlg.close();
          };
          const closeBtn = el('button', 'tb-btn sec sm', zh ? '关闭' : 'Close');
          closeBtn.type = 'button';
          closeBtn.onclick = () => dlg.close();
          foot.append(el('span', 'sp'), closeBtn, snapBtn);
          dlg.append(hd, stage, devRow, foot);
        }

        dlg.addEventListener('close', () => {
          stopStream();
          dlg.remove();
          if (activeCamDlg === dlg) activeCamDlg = null;
          finish({ ok: false, error: 'cancel' });
        });

        document.body.append(dlg);
        activeCamDlg = dlg;
        dlg.showModal();
        startStream();
      });
    }

    camBtn.onclick = async () => {
      const res = await openCameraDialog({
        mode: 'photo',
        facing: 'user',
        title: zh ? '浏览器摄像头测试' : 'Browser Camera Test',
      });
      if (res?.ok && res.dataUrl) {
        ctx.host?.toast?.(zh ? `已捕获照片 (~${Math.round((res.size || 0) / 1024)} KB)` : `Captured (~${Math.round((res.size || 0) / 1024)} KB)`);
      }
    };

    // ---------- Message Listener from Sandbox ----------
    const onMsg = (e) => {
      if (e.source !== frame.contentWindow) return;
      const m = e.data;
      if (!m || m.__mpSandbox !== 1) return;
      if (m.type === 'ready') {
        frameReady = true;
        sendToSandbox('boot', { files, mockRules, device, theme, network });
        return;
      }
      if (m.token !== sessionToken) return;
      if (m.type === 'console') {
        consoleLogs.push(m.payload);
        if (consoleLogs.length > 300) consoleLogs.shift();
        scheduleDevRender({ tabs: true, body: devTab === 'console' });
      } else if (m.type === 'appdata') {
        appDataState = m.payload || { route: '', data: {} };
        if (devTab === 'appdata') scheduleDevRender({ body: true });
      } else if (m.type === 'wxml') {
        wxmlTree = m.payload?.tree || null;
        if (devTab === 'wxml') scheduleDevRender({ body: true });
      } else if (m.type === 'storage') {
        storageItems = m.payload?.items || [];
        scheduleDevRender({ tabs: true, body: devTab === 'storage' });
      } else if (m.type === 'network') {
        networkLogs.push(m.payload);
        if (networkLogs.length > 120) networkLogs.shift();
        scheduleDevRender({ tabs: true, body: devTab === 'network' });
      } else if (m.type === 'route') {
        routeStack = m.payload?.stack || [];
        routeTxt.textContent = routeStack.map(s => '/' + s.route).join(' → ') || '/';
        backBtn.disabled = routeStack.length <= 1;
      } else if (m.type === 'clipboard') {
        copyText(m.payload?.text || '');
      } else if (m.type === 'error') {
        consoleLogs.push({ level: 'error', text: m.payload?.message || 'Unknown error', time: Date.now() });
        scheduleDevRender({ tabs: true, body: devTab === 'console' });
      } else if (m.type === 'theme') {
        theme = m.payload?.theme === 'dark' ? 'dark' : 'light';
        themeBtn.textContent = theme === 'dark' ? (zh ? '🌙 深色' : '🌙 Dark') : (zh ? '☀ 浅色' : '☀ Light');
      } else if (m.type === 'requestCamera') {
        const reqId = m.payload?.reqId;
        const mode = m.payload?.mode === 'qr' ? 'qr' : 'photo';
        const facing = m.payload?.facing === 'front' || m.payload?.facing === 'user' ? 'user' : 'environment';
        openCameraDialog({ mode, facing }).then((res) => {
          sendToSandbox('cameraResult', { reqId, ...res });
        });
      }
    };

    window.addEventListener('message', onMsg);
    ctx.onUnmount(() => {
      clearTimeout(devRenderTimer);
      try { activeCamDlg?.close(); } catch {}
      window.removeEventListener('message', onMsg);
      frame.src = 'about:blank';
    });

    renderFileTree();
    renderDevTabs();
    renderDevBody();
    bootSandbox();
  };
})();
