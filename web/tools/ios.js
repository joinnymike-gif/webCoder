/* WebIDE Developer Toolbox — iOS Simulator Workbench
 * Two layers:
 *  1. IPA / .app inspector — 100% in this browser (ZIP, binary plist, Mach-O, code signature, provisioning profile).
 *  2. Real iOS — Apple's Simulator on the user's Mac or a cloud Mac, driven through companion.mjs (/sys/ios/*):
 *     simctl for lifecycle/environment, open-source serve-sim (Apache-2.0) for live screen, touch and accessibility.
 * No browser can execute modern arm64 iOS apps by itself; the UI says so instead of faking it. */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const td = new TextDecoder();

  // ---------- ZIP (random access through Blob.slice, so multi-GB IPAs are never loaded whole) ----------
  async function openZip(blob) {
    const tailLen = Math.min(blob.size, 65557);
    const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
    let e = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Not a ZIP / IPA archive.');
    const count = tail.getUint16(e + 10, true), cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
    if (count === 0xffff || cdOff === 0xffffffff) throw new Error('ZIP64 archives are not supported by the inspector.');
    const cd = await blob.slice(cdOff, cdOff + cdSize).arrayBuffer(), v = new DataView(cd);
    const files = [];
    for (let p = 0; p + 46 <= cd.byteLength && v.getUint32(p, true) === 0x02014b50;) {
      const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      files.push({
        name: td.decode(new Uint8Array(cd, p + 46, nl)), method: v.getUint16(p + 10, true),
        csize: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), off: v.getUint32(p + 42, true),
      });
      p += 46 + nl + xl + cl;
    }
    const read = async f => {
      const lh = new DataView(await blob.slice(f.off, f.off + 30).arrayBuffer());
      if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw new Error('Corrupt ZIP entry: ' + f.name);
      const start = f.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true), part = blob.slice(start, start + f.csize);
      if (f.method === 0) return new Uint8Array(await part.arrayBuffer());
      if (f.method !== 8) throw new Error(`Unsupported ZIP method ${f.method}: ${f.name}`);
      return new Uint8Array(await new Response(part.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    };
    return { files, read, byName: new Map(files.map(f => [f.name, f])) };
  }

  // ---------- Property lists (binary + XML) ----------
  function parseBinaryPlist(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), t = u8.length - 32;
    if (t < 8) throw new Error('Truncated binary plist.');
    const offSize = u8[t + 6], refSize = u8[t + 7];
    const num = (p, n) => { let r = 0; for (let i = 0; i < n; i++) r = r * 256 + v.getUint8(p + i); return r; };
    const count = num(t + 8, 8), top = num(t + 16, 8), table = num(t + 24, 8);
    const obj = (i, depth) => {
      if (i >= count || depth > 64) throw new Error('Malformed binary plist.');
      let p = num(table + i * offSize, offSize);
      const m = v.getUint8(p++), hi = m >> 4;
      let n = m & 15;
      if (hi === 0) return m === 9 ? true : m === 8 ? false : null;
      if (hi === 1) return n > 3 ? num(p + 8, 8) : num(p, 1 << n);
      if (hi === 2) return n === 2 ? v.getFloat32(p) : v.getFloat64(p);
      if (hi === 3) return new Date(978307200000 + v.getFloat64(p) * 1000);
      if (hi === 8) return num(p, n + 1);
      if (n === 15) { const s = 1 << (v.getUint8(p) & 15); n = num(p + 1, s); p += 1 + s; }
      if (hi === 4) return u8.slice(p, p + n);
      if (hi === 5) return td.decode(u8.subarray(p, p + n));
      if (hi === 6) return new TextDecoder('utf-16be').decode(u8.subarray(p, p + n * 2));
      if (hi === 10 || hi === 12) return Array.from({ length: n }, (_, k) => obj(num(p + k * refSize, refSize), depth + 1));
      if (hi === 13) {
        const o = Object.create(null);
        for (let k = 0; k < n; k++) o[obj(num(p + k * refSize, refSize), depth + 1)] = obj(num(p + (n + k) * refSize, refSize), depth + 1);
        return o;
      }
      throw new Error('Unknown binary plist object.');
    };
    return obj(top, 0);
  }
  function parseXmlPlist(text) {
    const unesc = s => s.replace(/&(lt|gt|amp|quot|apos|#x?[0-9a-fA-F]+);/g, (_, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e] || String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))));
    const re = /<!--[\s\S]*?-->|<(\/?)([a-z]+)\s*(\/?)>([^<]*)/g;
    const start = text.search(/<plist\b/);
    if (start < 0) throw new Error('Not a property list.');
    re.lastIndex = text.indexOf('>', start) + 1;
    const next = () => { for (let m; (m = re.exec(text));) if (m[2]) return m; return null; };
    const value = m => {
      if (!m) throw new Error('Truncated property list.');
      const [, , tag, self, body] = m;
      if (tag === 'true') return true;
      if (tag === 'false') return false;
      if (tag === 'dict' || tag === 'array') {
        const out = tag === 'dict' ? Object.create(null) : [];
        if (self) return out;
        for (let k; (k = next());) {
          if (k[1] && k[2] === tag) return out;
          if (k[1]) continue;
          if (tag === 'array') out.push(value(k));
          else { const key = unesc(k[4]); let n = next(); while (n && n[1]) n = next(); out[key] = value(n); }
        }
        throw new Error('Truncated property list.');
      }
      if (self) return '';
      if (tag === 'integer' || tag === 'real') return Number(body.trim());
      if (tag === 'date') return new Date(body.trim());
      if (tag === 'data') { const bin = atob(body.replace(/\s+/g, '')); return Uint8Array.from(bin, c => c.charCodeAt(0)); }
      return unesc(body);
    };
    let first = next();
    while (first && first[1]) first = next();
    return value(first);
  }
  const parsePlist = u8 => (td.decode(u8.subarray(0, 6)) === 'bplist' ? parseBinaryPlist(u8) : parseXmlPlist(td.decode(u8)));

  // ---------- Mach-O ----------
  const PLATFORMS = { 1: 'macOS', 2: 'iOS', 3: 'tvOS', 4: 'watchOS', 6: 'Mac Catalyst', 7: 'iOS Simulator', 11: 'visionOS', 12: 'visionOS Simulator' };
  const cpuName = (type, sub) => (type === 0x0100000c ? ((sub & 0xffffff) === 2 ? 'arm64e' : 'arm64') : type === 0x01000007 ? 'x86_64' : type === 12 ? ({ 6: 'armv6', 9: 'armv7', 11: 'armv7s' }[sub] || 'arm') : type === 7 ? 'i386' : `cpu${type}`);
  const ver = n => `${n >>> 16}.${(n >>> 8) & 255}${n & 255 ? '.' + (n & 255) : ''}`;
  function parseMachO(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 28) throw new Error('Not a Mach-O executable.');
    const magic = v.getUint32(0);
    if (magic === 0xcafebabe || magic === 0xcafebabf) {
      const wide = magic === 0xcafebabf, out = [];
      for (let i = 0, p = 8; i < Math.min(16, v.getUint32(4)); i++, p += wide ? 32 : 20) {
        const off = wide ? Number(v.getBigUint64(p + 8)) : v.getUint32(p + 8), size = wide ? Number(v.getBigUint64(p + 16)) : v.getUint32(p + 12);
        out.push(...parseMachO(u8.subarray(off, off + size)));
      }
      return out;
    }
    const le = v.getUint32(0, true), is64 = le === 0xfeedfacf;
    if (!is64 && le !== 0xfeedface) throw new Error('Not a Mach-O executable.');
    const s = { arch: cpuName(v.getUint32(4, true), v.getUint32(8, true)), platform: '', minOS: '', sdk: '', encrypted: false, dylibs: [], uuid: '', entitlements: null, signed: false, size: u8.length };
    const str = (p, end) => { let e = p; while (e < end && u8[e]) e++; return td.decode(u8.subarray(p, e)); };
    for (let i = 0, p = is64 ? 32 : 28, n = v.getUint32(16, true); i < n && p + 8 <= u8.length; i++) {
      const cmd = v.getUint32(p, true), size = v.getUint32(p + 4, true);
      if (size < 8 || p + size > u8.length) break;
      const base = cmd & 0x7fffffff;
      if (cmd === 0x32) { s.platform = PLATFORMS[v.getUint32(p + 8, true)] || 'unknown'; s.minOS = ver(v.getUint32(p + 12, true)); s.sdk = ver(v.getUint32(p + 16, true)); }
      else if (cmd === 0x25) { s.platform ||= /^(x86_64|i386)$/.test(s.arch) ? 'iOS Simulator' : 'iOS'; s.minOS ||= ver(v.getUint32(p + 8, true)); s.sdk ||= ver(v.getUint32(p + 12, true)); }
      else if (cmd === 0x21 || cmd === 0x2c) s.encrypted = v.getUint32(p + 16, true) !== 0;
      else if (cmd === 0x1b) s.uuid = [...u8.subarray(p + 8, p + 24)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase().replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
      else if (base === 0x0c || base === 0x18 || base === 0x1f) s.dylibs.push({ path: str(p + v.getUint32(p + 8, true), p + size), weak: base === 0x18 });
      else if (cmd === 0x1d) {
        const off = v.getUint32(p + 8, true);
        if (off + 12 <= u8.length && v.getUint32(off) === 0xfade0cc0) {
          s.signed = true;
          for (let k = 0, q = off + 12; k < Math.min(32, v.getUint32(off + 8)) && q + 8 <= u8.length; k++, q += 8) {
            const at = off + v.getUint32(q + 4);
            if (at + 8 <= u8.length && v.getUint32(at) === 0xfade7171) { try { s.entitlements = parsePlist(u8.subarray(at + 8, at + v.getUint32(at + 4))); } catch {} }
          }
        }
      } else if (cmd === 0x19 && !s.entitlements) { // Simulator builds embed entitlements in __TEXT,__entitlements
        for (let k = 0, q = p + 72; k < v.getUint32(p + 64, true) && q + 80 <= p + size; k++, q += 80) {
          if (str(q, q + 16) === '__entitlements') { const o = v.getUint32(q + 48, true), l = Number(v.getBigUint64(q + 40, true)); try { s.entitlements = parsePlist(u8.subarray(o, o + l)); } catch {} }
        }
      }
      p += size;
    }
    return [s];
  }

  // ---------- IPA / .app inspection ----------
  // Linking a framework does not prove the API is called, so a missing usage string is a warning, not a failure.
  const USAGE = [
    ['CoreLocation', ['NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription']], ['Contacts', ['NSContactsUsageDescription']],
    ['EventKit', ['NSCalendarsFullAccessUsageDescription', 'NSCalendarsWriteOnlyAccessUsageDescription', 'NSCalendarsUsageDescription', 'NSRemindersFullAccessUsageDescription', 'NSRemindersUsageDescription']],
    ['Photos', ['NSPhotoLibraryUsageDescription', 'NSPhotoLibraryAddUsageDescription']], ['CoreBluetooth', ['NSBluetoothAlwaysUsageDescription']], ['Speech', ['NSSpeechRecognitionUsageDescription']],
    ['LocalAuthentication', ['NSFaceIDUsageDescription']], ['HealthKit', ['NSHealthShareUsageDescription', 'NSHealthUpdateUsageDescription']], ['CoreMotion', ['NSMotionUsageDescription']],
    ['AppTrackingTransparency', ['NSUserTrackingUsageDescription']],
  ];
  async function inspect(blob, fileName = '') {
    const zip = await openZip(blob);
    const plistEntry = zip.files.filter(f => /(^|\/)[^/]+\.app\/Info\.plist$/.test(f.name) && !f.name.startsWith('__MACOSX')).sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0];
    if (!plistEntry) throw new Error('No .app bundle found in this archive.');
    const root = plistEntry.name.slice(0, -'Info.plist'.length);
    const info = parsePlist(await zip.read(plistEntry));
    const own = zip.files.filter(f => f.name.startsWith(root) && !f.name.endsWith('/'));
    const exe = zip.byName.get(root + (info.CFBundleExecutable || ''));
    let slices = [], exeError = '';
    if (!exe) exeError = 'Executable missing from bundle.';
    else if (exe.size > 700 * 1024 * 1024) exeError = 'Executable is larger than 700 MB; skipped.';
    else { try { slices = parseMachO(await zip.read(exe)); } catch (e) { exeError = e.message; } }
    let profile = null;
    const pf = zip.byName.get(root + 'embedded.mobileprovision');
    if (pf) {
      try {
        const txt = new TextDecoder('latin1').decode(await zip.read(pf)), a = txt.indexOf('<?xml'), b = txt.indexOf('</plist>');
        const p = parseXmlPlist(txt.slice(a, b + 8));
        profile = { name: p.Name || '', team: p.TeamName || '', expires: p.ExpirationDate instanceof Date ? p.ExpirationDate.toISOString() : '', devices: (p.ProvisionedDevices || []).length, allDevices: !!p.ProvisionsAllDevices, entitlements: p.Entitlements || {} };
        profile.kind = profile.entitlements['get-task-allow'] ? 'Development' : profile.devices ? 'Ad Hoc' : profile.allDevices ? 'Enterprise' : 'App Store';
      } catch {}
    }
    let privacy = null;
    const pm = zip.byName.get(root + 'PrivacyInfo.xcprivacy');
    if (pm) { try { privacy = parsePlist(await zip.read(pm)); } catch {} }
    const dirs = re => [...new Set(own.map(f => (re.exec(f.name.slice(root.length)) || [])[1]).filter(Boolean))];
    const r = {
      fileName, fileSize: blob.size, appSize: own.reduce((n, f) => n + f.size, 0), fileCount: own.length, root, info, slices, exeError, profile, privacy,
      name: info.CFBundleDisplayName || info.CFBundleName || root.split('/').at(-2).replace(/\.app$/, ''), bundleId: info.CFBundleIdentifier || '', version: info.CFBundleShortVersionString || '', build: String(info.CFBundleVersion || ''),
      minOS: info.MinimumOSVersion || slices[0]?.minOS || '', sdk: slices[0]?.sdk || info.DTPlatformVersion || '',
      frameworks: dirs(/^Frameworks\/([^/]+\.(?:framework|dylib))/), extensions: dirs(/^PlugIns\/([^/]+\.appex)/),
      schemes: (info.CFBundleURLTypes || []).flatMap(t => t.CFBundleURLSchemes || []), largest: [...own].sort((a, b) => b.size - a.size).slice(0, 8).map(f => ({ name: f.name.slice(root.length), size: f.size })),
      entitlements: slices.find(s => s.entitlements)?.entitlements || null,
    };
    r.simulator = slices.length ? slices.some(s => s.platform === 'iOS Simulator') : (info.CFBundleSupportedPlatforms || []).includes('iPhoneSimulator');
    r.checks = runChecks(r, own.map(f => f.name.slice(root.length)));
    return r;
  }
  function runChecks(r, names) {
    const out = [], add = (level, zh, en) => out.push({ level, zh, en });
    const { info, slices } = r, archs = slices.map(s => s.arch).join(' / ');
    if (r.simulator) add('pass', `模拟器构建（${archs}），可直接安装到 iOS 模拟器`, `Simulator build (${archs}); installs in the iOS Simulator`);
    else add('fail', `真机构建（${archs || '未知架构'}），iOS 模拟器无法安装。请用 iphonesimulator SDK 重新构建`, `Device build (${archs || 'unknown arch'}); the iOS Simulator cannot install it. Rebuild with the iphonesimulator SDK`);
    if (r.exeError) add('fail', `主程序解析失败：${r.exeError}`, `Executable problem: ${r.exeError}`);
    if (slices.some(s => s.encrypted)) add('fail', '主程序带 FairPlay 加密（App Store 下载包），无法调试或重签', 'Executable is FairPlay-encrypted (App Store download); it cannot be debugged or re-signed');
    if (slices.length && slices.every(s => /^(armv|i386|arm$)/.test(s.arch))) add('fail', '仅含 32 位架构，iOS 11 及以上无法运行', '32-bit only; does not run on iOS 11 or later');
    if (!/^[A-Za-z0-9.-]+$/.test(r.bundleId)) add('fail', 'CFBundleIdentifier 缺失或含非法字符', 'CFBundleIdentifier is missing or has invalid characters');
    if (!r.version || !r.build) add('fail', '缺少 CFBundleShortVersionString 或 CFBundleVersion', 'CFBundleShortVersionString or CFBundleVersion is missing');
    const linked = new Set(slices.flatMap(s => s.dylibs.map(d => (/\/([^/]+)\.framework\//.exec(d.path) || [])[1])).filter(Boolean));
    let missing = 0;
    for (const [fw, keys] of USAGE) if (linked.has(fw) && !keys.some(k => info[k])) { missing++; add('warn', `链接了 ${fw}，但没有 ${keys[0]}；调用相关 API 时系统会直接终止 App`, `Links ${fw} without ${keys[0]}; iOS terminates the app when it calls that API`); }
    if (slices.length && !missing) add('pass', '隐私用途说明与已链接的系统框架匹配', 'Privacy usage strings match the linked system frameworks');
    for (const [k, val] of Object.entries(info)) if (/UsageDescription$/.test(k) && !String(val).trim()) add('fail', `${k} 为空，审核会被拒`, `${k} is empty; App Review rejects this`);
    const ats = info.NSAppTransportSecurity || {};
    if (ats.NSAllowsArbitraryLoads) add('warn', 'ATS 全局放行 HTTP（NSAllowsArbitraryLoads），提审时需要说明理由', 'ATS allows arbitrary HTTP loads; App Review asks for a justification');
    else add('pass', 'ATS 未全局放行明文 HTTP', 'ATS does not allow arbitrary HTTP loads');
    if (names.includes('PrivacyInfo.xcprivacy')) add('pass', '包含隐私清单 PrivacyInfo.xcprivacy', 'Has a PrivacyInfo.xcprivacy manifest');
    else add('warn', '缺少隐私清单 PrivacyInfo.xcprivacy；使用 Required Reason API 时提审会被拒', 'No PrivacyInfo.xcprivacy; required if the app uses Required Reason APIs');
    if (!info.UILaunchScreen && !info.UILaunchStoryboardName && !info.UILaunchScreens) add('fail', '没有启动屏配置，App 会以黑边兼容模式显示', 'No launch screen; the app runs letterboxed');
    if (!names.some(n => n === 'Assets.car' || /^AppIcon/.test(n))) add('warn', '未发现 App 图标资源', 'No app icon assets found');
    if (r.profile?.expires) { if (new Date(r.profile.expires) < new Date()) add('fail', `描述文件已于 ${r.profile.expires.slice(0, 10)} 过期`, `Provisioning profile expired on ${r.profile.expires.slice(0, 10)}`); else add('pass', `描述文件有效期至 ${r.profile.expires.slice(0, 10)}（${r.profile.kind}）`, `Provisioning profile valid until ${r.profile.expires.slice(0, 10)} (${r.profile.kind})`); }
    if (!r.simulator && r.entitlements?.['get-task-allow']) add('warn', '开发签名（get-task-allow=true），不能提交 App Store', 'Development-signed (get-task-allow=true); not valid for the App Store');
    if (!r.simulator && slices.some(s => /^(x86_64|i386)$/.test(s.arch))) add('fail', '真机包内含模拟器架构，上传 App Store 会被拒', 'Device build contains simulator slices; App Store upload fails');
    if (info.ITSAppUsesNonExemptEncryption === undefined) add('info', '未声明 ITSAppUsesNonExemptEncryption，每次上传都要手动回答出口合规问题', 'ITSAppUsesNonExemptEncryption is not set; each upload asks the export compliance question');
    if (info.UIBackgroundModes?.length) add('info', `后台模式：${info.UIBackgroundModes.join('、')}`, `Background modes: ${info.UIBackgroundModes.join(', ')}`);
    const rank = { fail: 0, warn: 1, info: 2, pass: 3 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  // ---------- Test script language: one command per line ----------
  const COMMANDS = {
    launch: [0, 9], activate: [0, 0], terminate: [0, 0], tap: [1, 2], longpress: [1, 1], type: [1, 1], key: [1, 1], swipe: [1, 1], home: [0, 0], lock: [0, 0], rotate: [1, 1], wait: [1, 1], waitFor: [1, 2],
    assert: [1, 1], assertNot: [1, 1], assertRunning: [0, 0], assertNoCrash: [0, 0], screenshot: [0, 1], dark: [1, 1], textSize: [1, 1], open: [1, 1], push: [1, 1], location: [2, 2], permission: [2, 2],
    memoryWarning: [0, 0], shake: [0, 0], faceid: [1, 1], monkey: [1, 2],
  };
  const KEY_USAGE = { enter: 40, esc: 41, delete: 42, tab: 43, space: 44, right: 79, left: 80, down: 81, up: 82 };
  const CHOICES = { swipe: ['up', 'down', 'left', 'right'], rotate: ['portrait', 'left', 'right'], dark: ['on', 'off'], faceid: ['match', 'fail', 'enroll'], key: Object.keys(KEY_USAGE) };
  function parseScript(text) {
    const steps = [], errors = [];
    String(text).split(/\r?\n/).forEach((src, i) => {
      const line = src.trim();
      if (!line || line.startsWith('#')) return;
      const args = [];
      const rest = line.replace(/"((?:[^"\\]|\\.)*)"|(\S+)/g, (_, q, w) => { args.push(q != null ? q.replace(/\\(.)/g, (_m, c) => (c === 'n' ? '\n' : c)) : w); return ''; });
      const cmd = args.shift(), spec = Object.hasOwn(COMMANDS, cmd) ? COMMANDS[cmd] : null, bad = m => errors.push({ line: i + 1, message: m });
      if (rest.trim()) return bad('syntax');
      if (!spec) return bad(`unknown command "${cmd}"`);
      if (args.length < spec[0] || args.length > spec[1]) return bad(`"${cmd}" takes ${spec[0] === spec[1] ? spec[0] : `${spec[0]}–${spec[1]}`} argument(s)`);
      if (CHOICES[cmd] && !CHOICES[cmd].includes(args[0])) return bad(`"${cmd}" accepts: ${CHOICES[cmd].join(', ')}`);
      const numeric = { wait: [0], location: [0, 1], monkey: [0, 1], waitFor: [1] }[cmd] || (cmd === 'tap' && args.length === 2 ? [0, 1] : []);
      if (numeric.some(k => args[k] != null && !(args[k] !== '' && Number.isFinite(Number(args[k]))))) return bad(`"${cmd}" needs a number`);
      if (cmd === 'tap' && args.length === 2 && args.some(a => Number(a) < 0 || Number(a) > 1)) return bad('tap coordinates are fractions from 0 to 1');
      steps.push({ line: i + 1, src: line, cmd, args });
    });
    return { steps, errors };
  }
  const quote = s => `"${String(s).replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`;
  function seeded(seed) { let a = (Number(seed) || 1) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function fullPlan(schemes, zh) {
    const c = (z, e) => '# ' + (zh ? z : e), s = (z, e) => `screenshot ${quote(zh ? z : e)}`;
    return [
      c('1. 冷启动', '1. Cold launch'), 'launch', 'wait 3', 'assertRunning', s('冷启动', 'Cold launch'),
      c('2. 前后台切换', '2. Background and return'), 'home', 'wait 2', 'activate', 'wait 2', 'assertRunning', s('返回前台', 'Back in foreground'),
      c('3. 横竖屏', '3. Rotation'), 'rotate left', 'wait 2', s('横屏', 'Landscape'), 'rotate portrait', 'wait 1',
      c('4. 深色模式与超大字体', '4. Dark mode and large text'), 'dark on', 'wait 1', s('深色模式', 'Dark mode'), 'textSize accessibility-large', 'wait 1', s('超大字体', 'Large text'), 'dark off', 'textSize large',
      c('5. 推送、定位、内存警告', '5. Push, location, memory warning'), `push ${quote(zh ? '测试推送' : 'Test push')}`, 'wait 2', s('推送', 'Push'), 'location 31.2304 121.4737', 'memoryWarning', 'wait 1', 'assertRunning',
      ...(schemes?.length ? [c('6. 深链', '6. Deep link'), `open ${quote(schemes[0] + '://')}`, 'wait 2', 'assertRunning', s('深链', 'Deep link')] : []),
      c('7. 随机压力测试（种子固定，可复现）', '7. Monkey test (fixed seed, repeatable)'), 'activate', 'monkey 60 42', 'wait 2', s('压力测试后', 'After monkey test'), 'assertNoCrash',
      c('8. 重启', '8. Relaunch'), 'terminate', 'launch', 'wait 3', 'assertRunning', s('重启后', 'After relaunch'), 'assertNoCrash',
    ].join('\n') + '\n';
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function junit(run) {
    const bad = run.steps.filter(s => s.status === 'fail').length, skip = run.steps.filter(s => s.status === 'skip').length;
    const clean = s => esc(String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
    return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${clean(run.bundle)}" tests="${run.steps.length}" failures="${bad}" skipped="${skip}" time="${(run.ms / 1000).toFixed(3)}" timestamp="${new Date(run.startedAt).toISOString()}" hostname="${clean(run.device)}">\n${run.steps.map(s => `  <testcase classname="${clean(run.bundle)}" name="L${s.line} ${clean(s.src)}" time="${(s.ms / 1000).toFixed(3)}">${s.status === 'fail' ? `<failure message="${clean(s.detail)}"/>` : s.status === 'skip' ? '<skipped/>' : ''}</testcase>`).join('\n')}\n</testsuite>\n`;
  }
  function reportHtml(run, zh) {
    const T = (a, b) => (zh ? a : b), n = k => run.steps.filter(s => s.status === k).length;
    return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(run.bundle)} · iOS ${T('测试报告', 'test report')}</title><style>body{font:14px/1.6 system-ui;max-width:980px;margin:32px auto;padding:0 16px;color:#1c1c1e}h1{font-size:22px;margin:0}table{width:100%;border-collapse:collapse;margin:16px 0}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid #e5e5ea;vertical-align:top}code{font:12px ui-monospace,monospace}.pass{color:#1a7f37}.fail{color:#c5221f}.skip{color:#6e6e73}.shots{display:flex;flex-wrap:wrap;gap:16px}figure{margin:0;width:200px}img{width:100%;border:1px solid #e5e5ea;border-radius:12px}pre{white-space:pre-wrap;background:#f5f5f7;padding:12px;border-radius:8px;font-size:12px}</style><h1 class="${n('fail') ? 'fail' : 'pass'}">${n('fail') ? T('未通过', 'Failed') : T('通过', 'Passed')} · ${esc(run.bundle)}</h1><p>${esc(run.device)} · ${esc(new Date(run.startedAt).toLocaleString())} · ${(run.ms / 1000).toFixed(1)} s · ${T('通过', 'passed')} ${n('pass')} / ${T('失败', 'failed')} ${n('fail')} / ${T('跳过', 'skipped')} ${n('skip')}</p><table><tr><th>${T('行', 'Line')}<th>${T('步骤', 'Step')}<th>${T('结果', 'Result')}<th>ms<th>${T('详情', 'Detail')}</tr>${run.steps.map(s => `<tr><td>${s.line}<td><code>${esc(s.src)}</code><td class="${s.status}">${{ pass: T('通过', 'pass'), fail: T('失败', 'fail'), skip: T('跳过', 'skip') }[s.status]}<td>${s.ms}<td>${esc(s.detail)}</tr>`).join('')}</table>${run.crashes.map(c => `<h2 class="fail">${T('崩溃', 'Crash')}: ${esc(c.exception)}</h2><pre>${esc([c.reason, ...c.frames].join('\n'))}</pre>`).join('')}<div class="shots">${run.steps.filter(s => s.shot).map(s => `<figure><img src="${s.shot}" alt=""><figcaption>${esc(s.args?.[0] || s.src)}</figcaption></figure>`).join('')}</div></html>`;
  }

  // ---------- Touch geometry: the framebuffer stays portrait while the UI rotates ----------
  const ROTATION = { landscape_left: 90, landscape_right: -90, portrait_upside_down: 180 };
  const toRaw = (o, x, y) => (o === 'landscape_left' ? { x: y, y: 1 - x } : o === 'landscape_right' ? { x: 1 - y, y: x } : o === 'portrait_upside_down' ? { x: 1 - x, y: 1 - y } : { x, y });
  const HOME_EDGE = { landscape_left: 4, landscape_right: 1, portrait_upside_down: 2 };

  // ---------- Companion client ----------
  function makeApi(conn) {
    const raw = (p, o = {}) => fetch(`${conn.base}/sys/ios/${p}`, { ...o, headers: { authorization: 'Bearer ' + conn.token, ...(o.headers || {}) } });
    const json = async r => {
      let j = null;
      try { j = await r.json(); } catch {}
      if (!r.ok) throw new Error(j?.error && j?.message ? j.message : j?.error || `HTTP ${r.status}`);
      return j;
    };
    const api = {
      raw, get: async p => json(await raw(p)),
      post: async (p, body = {}) => json(await raw(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })),
      async job(started, onLog, alive = () => true) {
        for (let since = 0; alive();) {
          const j = await api.get(`job?id=${started.job}&since=${since}`);
          since = j.next;
          if (j.log) onLog?.(j.log);
          if (j.status === 'done') return j.result;
          if (j.status === 'failed') throw new Error(j.error);
          await sleep(400);
        }
        throw new Error('Cancelled.');
      },
      async upload(file, onProgress) {
        const CHUNK = 4 * 1024 * 1024;
        let id = '';
        for (let off = 0; off < file.size || !id;) {
          const j = await json(await raw(`upload?id=${id}&offset=${off}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file.slice(off, off + CHUNK) }));
          id = j.id; off = j.size;
          onProgress?.(file.size ? off / file.size : 1);
        }
        return id;
      },
    };
    return api;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const blobUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
  function normalizeBase(input) {
    let u;
    try { u = new URL(String(input).trim()); } catch { return ''; }
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(u.hostname))) return '';
    return u.origin;
  }
  function cloudWorkflow(origin, baseDomain) {
    const allow = baseDomain && baseDomain !== 'localhost' ? `https://${baseDomain}` : origin;
    return `name: WebIDE iOS Simulator
# ${origin} — a real iOS Simulator on a GitHub macOS runner, controlled from your browser.
# 1. Add a repository secret IOS_SIM_TOKEN (32+ random characters). It is the only key to this session.
# 2. Actions → WebIDE iOS Simulator → Run workflow, then open the job's "Simulator address" step.
on:
  workflow_dispatch:
    inputs:
      minutes:
        description: Minutes to keep the simulator online
        default: '30'
permissions:
  contents: read
jobs:
  simulator:
    runs-on: macos-15
    timeout-minutes: 120
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: brew install cloudflared
      - name: Start simulator bridge
        env:
          WEBIDE_COMPANION_TOKEN: \${{ secrets.IOS_SIM_TOKEN }}
        run: |
          if [ "\${#WEBIDE_COMPANION_TOKEN}" -lt 32 ]; then echo "::error::Set the IOS_SIM_TOKEN secret (32+ characters)."; exit 1; fi
          curl -fsSL ${origin}/companion/companion.mjs -o "$RUNNER_TEMP/companion.mjs"
          nohup node "$RUNNER_TEMP/companion.mjs" --ios-only --root "$GITHUB_WORKSPACE" --port 47399 --origins ${allow} > "$RUNNER_TEMP/companion.log" 2>&1 &
          unset WEBIDE_COMPANION_TOKEN
          nohup cloudflared tunnel --no-autoupdate --url http://127.0.0.1:47399 > "$RUNNER_TEMP/tunnel.log" 2>&1 &
      - name: Simulator address (open this step)
        run: |
          for i in $(seq 60); do URL=$(grep -oE 'https://[a-z0-9]+(-[a-z0-9]+)+\\.trycloudflare\\.com' "$RUNNER_TEMP/tunnel.log" | head -1 || true); [ -n "$URL" ] && grep -q "Registered tunnel connection" "$RUNNER_TEMP/tunnel.log" && break; sleep 1; done
          sleep 8
          [ -n "$URL" ] || { cat "$RUNNER_TEMP/tunnel.log"; exit 1; }
          curl -fsS --retry 5 http://127.0.0.1:47399/health > /dev/null
          echo "$URL"
      - name: Keep online
        env:
          MINUTES: \${{ inputs.minutes }}
        run: sleep $(( MINUTES * 60 ))
`;
  }

  window.WebIDEIosKit = { openZip, parsePlist, parseBinaryPlist, parseXmlPlist, parseMachO, inspect, parseScript, fullPlan, junit, reportHtml, toRaw, normalizeBase, cloudWorkflow, seeded };

  // Survives re-mounts (language switch, companion pairing) within this page.
  const S = { tab: '', ipa: null, ipaFile: null, udid: '', bundle: '', script: '', run: null, schemes: {}, executables: {}, remote: null };
  try { S.remote = JSON.parse(sessionStorage.getItem('webideIosRemote') || 'null'); } catch {}

  const CODE_USAGE = (() => {
    const m = { Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Space: 44, Minus: 45, Equal: 46, BracketLeft: 47, BracketRight: 48, Backslash: 49, Semicolon: 51, Quote: 52, Backquote: 53, Comma: 54, Period: 55, Slash: 56, CapsLock: 57, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82, ControlLeft: 224, ShiftLeft: 225, AltLeft: 226, MetaLeft: 227, ControlRight: 228, ShiftRight: 229, AltRight: 230, MetaRight: 231, Digit0: 39 };
    for (let i = 0; i < 26; i++) m['Key' + String.fromCharCode(65 + i)] = 4 + i;
    for (let i = 1; i <= 9; i++) m['Digit' + i] = 29 + i;
    return m;
  })();

  M.ios = function mount(body, ctx) {
    const { host, copyText, downloadBlob, formatBytes } = ctx, zh = ctx.isZh(), T = (a, b) => (zh ? a : b);
    let alive = true, api = null, conn = null, devices = { devices: [], runtimes: [], types: [] }, apps = [];
    const cleanups = [];
    const toast = (m, k) => host?.toast?.(m, k);
    const h = (tag, props = {}, ...kids) => {
      const n = document.createElement(tag);
      for (const [k, v] of Object.entries(props)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n[k.toLowerCase()] = v; else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v); }
      n.append(...kids.flat().filter(x => x != null && x !== false));
      return n;
    };
    // Buttons that run async work: disabled while busy, errors go to a toast.
    const btn = (label, fn, cls = 'sec', title = '') => {
      const b = h('button', { type: 'button', class: `tb-btn sm ${cls}`, title }, label);
      b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await fn(b); } catch (e) { if (alive) toast(e.message, 'error'); } finally { b.disabled = false; } };
      return b;
    };
    const card = (title, ...kids) => h('div', { class: 'tb-card' }, title && h('div', { class: 'tb-head-title' }, title), ...kids);
    const row = (...kids) => h('div', { class: 'tb-row' }, ...kids);
    const note = text => h('div', { class: 'ios-note' }, text);
    const input = (props = {}) => h('input', { class: 'tb-inp', ...props });
    const select = (opts, props = {}) => h('select', { class: 'tb-sel', ...props }, opts.map(([v, l]) => h('option', { value: v }, l)));
    const need = () => { if (!api) throw new Error(T('请先连接一台 Mac', 'Connect a Mac first')); if (!S.udid) throw new Error(T('请先选择模拟器', 'Choose a simulator first')); return S.udid; };
    const needApp = () => { need(); if (!S.bundle) throw new Error(T('请先安装并选择 App', 'Install and choose an app first')); return S.bundle; };
    const dev = () => devices.devices.find(d => d.udid === S.udid);
    const booted = () => dev()?.state === 'Booted';
    const act = (p, extra = {}) => api.post(p, { udid: need(), ...extra });

    const launch = async extra => api.job(await act('launch', extra), null, () => alive);

    // ===== top bar =====
    const connDot = h('span', { class: 'ios-dot' }), connText = h('span', { class: 'ios-conn-text' });
    const devSel = select([], { 'aria-label': T('模拟器', 'Simulator') }), appSel = select([], { 'aria-label': 'App' });
    const bootBtn = btn('', async () => { if (booted()) { stopScreen(); await act('shutdown'); toast(T('已关机', 'Shut down')); await loadDevices(); } else await boot(); }, '');
    devSel.onchange = () => { S.udid = devSel.value; stopScreen(); syncDevice(); };
    appSel.onchange = () => { S.bundle = appSel.value; };
    const top = h('div', { class: 'ios-top' }, h('span', { class: 'ios-conn' }, connDot, connText), devSel, bootBtn, appSel);

    // ===== stage =====
    const canvas = h('canvas', { class: 'ios-screen', tabIndex: 0, width: 390, height: 844, 'aria-label': T('模拟器屏幕，点击后可用键盘输入', 'Simulator screen; click to type with your keyboard') });
    const veil = h('div', { class: 'ios-veil' });
    const phone = h('div', { class: 'ios-phone' }, canvas, veil);
    const input1 = e => act('input', { events: [e] });
    let orientation = 'portrait', recordingVideo = false, recorder = null;
    const recBtn = btn(T('● 录屏', '● Record'), async () => {
      if (!recordingVideo) { await act('record/start'); recordingVideo = true; recBtn.textContent = T('■ 停止并保存', '■ Stop & save'); return; }
      recordingVideo = false; recBtn.textContent = T('● 录屏', '● Record');
      const r = await api.raw('record/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ udid: need() }) });
      if (!r.ok) throw new Error((await r.json()).error);
      downloadBlob(await r.blob(), `ios-${Date.now()}.mp4`);
    });
    const shot = async () => { const r = await api.raw('screenshot?udid=' + need()); if (!r.ok) throw new Error((await r.json()).error); return r.blob(); };
    const TURN = ['portrait', 'landscape_left', 'portrait_upside_down', 'landscape_right'];
    const keys = h('div', { class: 'ios-keys' },
      btn(T('主屏幕', 'Home'), () => input1({ k: 'button', button: 'home' })), btn(T('多任务', 'Switcher'), () => input1({ k: 'button', button: 'app_switcher' })), btn(T('锁屏', 'Lock'), () => input1({ k: 'button', button: 'lock' })),
      btn(T('旋转', 'Rotate'), async () => { await input1({ k: 'rotate', orientation: TURN[(TURN.indexOf(orientation) + 1) % 4] }); setTimeout(pollConfig, 700); }), btn(T('软键盘', 'Keyboard'), () => input1({ k: 'keyboard' })),
      btn(T('截图', 'Screenshot'), async () => downloadBlob(await shot(), `ios-${Date.now()}.png`)), recBtn);
    const stage = h('div', { class: 'ios-stage' }, phone, keys);

    function setVeil(text, action) { veil.hidden = !text; veil.replaceChildren(...(text ? [h('div', {}, text), action].filter(Boolean) : [])); }
    let streamAbort = null, streamOn = false, configTimer = 0;
    function stopScreen() { streamOn = false; streamAbort?.abort(); streamAbort = null; clearInterval(configTimer); }
    async function pollConfig() {
      if (!streamOn || !api) return;
      try { const c = await api.get('config?udid=' + S.udid); if (c.orientation) orientation = c.orientation; } catch {}
    }
    async function startScreen() {
      if (!api || !booted() || streamOn) return;
      const udid = S.udid, live = () => alive && streamOn && S.udid === udid;
      streamOn = true;
      setVeil(T('正在启动实时画面…首次使用需下载 serve-sim，约 1 分钟', 'Starting live screen… the first run downloads serve-sim (about a minute)'));
      try { await api.job(await api.post('screen', { udid }), null, live); } catch (e) {
        if (live()) { streamOn = false; setVeil(e.message, btn(T('重试', 'Retry'), startScreen)); }
        return;
      }
      clearInterval(configTimer); configTimer = setInterval(pollConfig, 3000); pollConfig();
      for (let wait = 500; live();) {
        try { await readFrames(udid, live, () => { wait = 500; }); } catch (e) { if (live()) setVeil(T('画面中断，正在重连…', 'Stream interrupted, reconnecting…')); }
        if (live()) await sleep(wait = Math.min(8000, wait * 2));
      }
    }
    async function readFrames(udid, live, onFrame) {
      const ac = (streamAbort = new AbortController()), r = await api.raw('stream?udid=' + udid, { signal: ac.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const rd = r.body.getReader();
      let buf = new Uint8Array(0), latest = null, drawing = false;
      const draw = async () => {
        drawing = true;
        while (latest && live()) {
          const jpg = latest; latest = null;
          try { const bmp = await createImageBitmap(new Blob([jpg], { type: 'image/jpeg' })); paint(bmp); bmp.close(); if (!veil.hidden) setVeil(''); onFrame(); } catch {}
        }
        drawing = false;
      };
      for (;;) {
        const { value, done } = await rd.read();
        if (done || !live()) { ac.abort(); return; }
        const n = new Uint8Array(buf.length + value.length); n.set(buf); n.set(value, buf.length); buf = n;
        for (;;) {
          let e = -1;
          for (let i = 0, m = Math.min(buf.length - 3, 512); i < m; i++) if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) { e = i + 4; break; }
          if (e < 0) { if (buf.length > 1024) throw new Error('Bad stream.'); break; }
          const len = Number((/content-length:\s*(\d+)/i.exec(td.decode(buf.subarray(0, e))) || [])[1]);
          if (!len || len > 40e6) throw new Error('Bad stream.');
          if (buf.length < e + len) break;
          latest = buf.slice(e, e + len); // newest frame wins; older undecoded frames are dropped
          buf = buf.slice(e + len);
          if (!drawing) draw();
        }
      }
    }
    let sideways = false;
    const fit = () => { const k = Math.min((phone.clientWidth - 12) / canvas.width, (phone.clientHeight - 12) / canvas.height); if (k > 0) { canvas.style.width = canvas.width * k + 12 + 'px'; canvas.style.height = canvas.height * k + 12 + 'px'; } };
    const sizer = new ResizeObserver(fit); sizer.observe(phone); cleanups.push(() => sizer.disconnect());
    function paint(bmp) {
      const rot = ROTATION[orientation] || 0, turn = rot === 180 || (rot && bmp.width < bmp.height) ? rot : 0;
      sideways = !!turn;
      const w = Math.abs(turn) === 90 ? bmp.height : bmp.width, hh = Math.abs(turn) === 90 ? bmp.width : bmp.height;
      if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; fit(); }
      const g = canvas.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (turn === 90) g.setTransform(0, 1, -1, 0, w, 0); else if (turn === -90) g.setTransform(0, -1, 1, 0, 0, hh); else if (turn === 180) g.setTransform(-1, 0, 0, -1, w, hh);
      g.drawImage(bmp, 0, 0);
    }

    // Input queue: one request in flight, moves coalesced, original timing kept inside a batch.
    let queue = [], sending = false;
    async function pump() {
      if (sending) return;
      sending = true;
      while (queue.length && alive) {
        const batch = queue; queue = [];
        const events = []; let last = batch[0].t;
        for (let i = 0; i < batch.length; i++) {
          const e = batch[i].e, nx = batch[i + 1]?.e;
          if (e.type === 'move' && nx?.type === 'move' && nx.k === e.k && batch.length > 40) continue;
          const dt = batch[i].t - last; last = batch[i].t;
          if (dt > 4) events.push({ k: 'wait', ms: Math.min(400, dt) });
          events.push(e);
        }
        try { await api.post('input', { udid: S.udid, events: events.slice(0, 500) }); } catch (e) { queue = []; toast(e.message, 'warn'); }
      }
      sending = false;
    }
    const send = e => { if (api && booted()) { queue.push({ t: performance.now(), e }); pump(); } };
    let drag = null;
    const at = ev => { const r = canvas.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (ev.clientX - r.left - canvas.clientLeft) / canvas.clientWidth)), y: Math.min(1, Math.max(0, (ev.clientY - r.top - canvas.clientTop) / canvas.clientHeight)) }; };
    const raw = p => (sideways ? toRaw(orientation, p.x, p.y) : p);
    const touch = (type, p) => {
      if (drag.pinch) { const a = raw(p), b = raw({ x: 1 - p.x, y: 1 - p.y }); send({ k: 'pinch', type, x1: a.x, y1: a.y, x2: b.x, y2: b.y }); } else send({ k: 'touch', type, ...raw(p), ...(drag.edge && { edge: drag.edge }) });
    };
    canvas.onpointerdown = ev => { if (ev.button || drag) return; ev.preventDefault(); canvas.focus(); canvas.setPointerCapture(ev.pointerId); const p = at(ev); drag = { id: ev.pointerId, start: p, last: p, t: Date.now(), pinch: ev.altKey, edge: p.y >= 0.93 ? (sideways ? HOME_EDGE[orientation] : 3) : 0 }; touch('begin', p); };
    canvas.onpointermove = ev => { if (drag?.id !== ev.pointerId) return; drag.last = at(ev); touch('move', drag.last); };
    canvas.onpointerup = canvas.onpointercancel = ev => { if (drag?.id !== ev.pointerId) return; const d = drag, p = at(ev); touch('end', p); drag = null; recorder?.pointer(d, p); };
    canvas.oncontextmenu = ev => ev.preventDefault();
    const pasteText = async text => { await act('pasteboard', { text }); await act('input', { events: [{ k: 'key', type: 'down', usage: 227 }, { k: 'key', type: 'down', usage: 25 }, { k: 'key', type: 'up', usage: 25 }, { k: 'key', type: 'up', usage: 227 }] }); };
    const typeText = async text => (/^[\x20-\x7e\n\t]*$/.test(text) ? act('input', { events: [{ k: 'text', text }] }) : pasteText(text));
    const onKey = type => ev => {
      const usage = CODE_USAGE[ev.code];
      if (!usage || ev.isComposing) return;
      if (type === 'down' && (ev.metaKey || ev.ctrlKey) && ev.code === 'KeyV') return; // handled by the paste event
      ev.preventDefault(); ev.stopPropagation();
      send({ k: 'key', type, usage });
      if (type === 'down') recorder?.key(ev);
    };
    canvas.onkeydown = onKey('down'); canvas.onkeyup = onKey('up');
    const onPaste = ev => { if (document.activeElement !== canvas) return; ev.preventDefault(); const text = ev.clipboardData?.getData('text/plain'); if (text) typeText(text).then(() => recorder?.text(text), e => toast(e.message, 'error')); };
    document.addEventListener('paste', onPaste); cleanups.push(() => document.removeEventListener('paste', onPaste));

    // ===== tabs =====
    const TABS = [['connect', T('连接', 'Connect')], ['app', 'App'], ['env', T('环境', 'Environment')], ['auto', T('自动化', 'Automation')], ['logs', T('日志', 'Logs')], ['ipa', T('IPA 体检', 'IPA Check')]];
    const tabBar = h('div', { class: 'tb-tabs', role: 'tablist' }), panels = {}, tabBtns = {};
    for (const [id, label] of TABS) { panels[id] = h('div', { class: 'ios-panel', role: 'tabpanel', hidden: true }); tabBtns[id] = h('button', { type: 'button', role: 'tab', class: 'tb-tab', onclick: () => show(id) }, label); tabBar.append(tabBtns[id]); }
    function show(id) { S.tab = id; for (const [k] of TABS) { panels[k].hidden = k !== id; tabBtns[k].classList.toggle('on', k === id); tabBtns[k].setAttribute('aria-selected', String(k === id)); } }

    // ----- connect -----
    function renderConnect(problem) {
      const p = panels.connect; p.replaceChildren();
      if (api) {
        p.append(card(T('已连接', 'Connected'), note(`${conn.label} · ${conn.status.xcode}`), row(conn.remote && btn(T('断开云 Mac', 'Disconnect cloud Mac'), () => { S.remote = null; try { sessionStorage.removeItem('webideIosRemote'); } catch {} disconnect(); }), btn(T('刷新', 'Refresh'), loadDevices))), createCard());
        return;
      }
      if (problem) p.append(h('div', { class: 'tb-card ios-warn' }, problem));
      p.append(card(T('运行真实 iOS 需要一台 Mac', 'Running real iOS needs a Mac'), note(T('浏览器自身无法执行 arm64 iOS 程序。这里连接的是 Apple 官方模拟器：画面、触控、日志都在本页操作，App 在 Mac 上运行。没有 Mac 也可以先用「IPA 体检」，它完全在浏览器内完成。', 'A browser cannot execute arm64 iOS code by itself. This page drives Apple\'s own Simulator: you see, touch and debug here while the app runs on a Mac. Without a Mac you can still use IPA Check, which runs entirely in the browser.'))));
      const gate = h('div'), mine = h('details', { class: 'tb-card', open: /Mac/.test(navigator.platform || navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent) }, h('summary', {}, T('方式一：用我自己的 Mac', 'Option 1: my own Mac')), note(T('需要已安装 Xcode、Node.js 20+。', 'Needs Xcode and Node.js 20+.')), gate);
      ctx.renderCompanionGate(gate, { toolNameZh: 'iOS 模拟器', toolNameEn: 'iOS Simulator' });
      if (!gate.childNodes.length) gate.append(note(T('Companion 已配对，但这台电脑不能运行 iOS 模拟器。', 'Companion is paired, but this computer cannot run the iOS Simulator.')));
      const url = input({ placeholder: 'https://xxxx.trycloudflare.com', value: S.remote?.base || '', 'aria-label': T('地址', 'Address') }), tok = input({ type: 'password', placeholder: 'IOS_SIM_TOKEN', value: S.remote?.token || '', autocomplete: 'off', 'aria-label': 'Token' });
      const yml = cloudWorkflow(location.origin, window.WebIDEToolbox?.getBaseDomain?.() || '');
      const cloud = h('details', { class: 'tb-card', open: !mine.open }, h('summary', {}, T('方式二：没有 Mac，用云 Mac（GitHub Actions）', 'Option 2: no Mac — use a cloud Mac (GitHub Actions)')),
        h('ol', { class: 'ios-steps' },
          h('li', {}, T('把下面的工作流保存到你的 App 仓库：', 'Save this workflow in your app\'s repository: '), h('code', {}, '.github/workflows/webide-ios.yml')),
          h('li', {}, T('在仓库 Settings → Secrets and variables → Actions 新增 IOS_SIM_TOKEN，填 32 位以上随机字符：', 'In Settings → Secrets and variables → Actions add IOS_SIM_TOKEN with 32+ random characters: '), btn(T('生成并复制', 'Generate & copy'), () => { const t = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join(''); tok.value = t; copyText(t, T('已复制 Token，并填入下方', 'Token copied and filled in below')); })),
          h('li', {}, T('在 Actions 页运行该工作流，打开任务日志里的「Simulator address」步骤，把地址填到这里。', 'Run the workflow, open the job log\'s “Simulator address” step, and paste the address here.'))),
        row(btn(T('复制工作流', 'Copy workflow'), () => copyText(yml), ''), btn(T('下载', 'Download'), () => downloadBlob(new Blob([yml], { type: 'text/yaml' }), 'webide-ios.yml'))),
        h('pre', { class: 'tb-pre ios-yml' }, yml), url, tok,
        row(btn(T('连接', 'Connect'), async () => {
          const base = normalizeBase(url.value);
          if (!base) throw new Error(T('地址必须以 https:// 开头', 'The address must start with https://'));
          await connect({ base, token: tok.value.trim(), remote: true });
          S.remote = { base, token: tok.value.trim() };
          try { sessionStorage.setItem('webideIosRemote', JSON.stringify(S.remote)); } catch {}
        }, '')), note(T('隧道地址是公网可达的，Token 是唯一的门锁，请勿外传。会话只开放模拟器接口，不开放终端与文件。私有仓库会消耗 macOS 分钟数（按 10 倍计费）。', 'The tunnel address is reachable from the internet; the token is its only lock, so keep it private. The session exposes simulator controls only, not a shell or files. Private repositories pay for macOS minutes at 10x.')));
      p.append(mine, cloud, card(T('能力边界', 'Limits'), note(T('App Store / TestFlight 下载包和真机包不能装进模拟器，需要用 iphonesimulator SDK 构建。模拟器没有真实的蜂窝网络、蓝牙、NFC 与 Metal 真机性能，发布前仍要做真机回归。', 'App Store, TestFlight and device builds do not install in the Simulator; build with the iphonesimulator SDK. The Simulator has no real cellular, Bluetooth, NFC or device GPU performance, so still regress on hardware before release.')),
        h('div', { class: 'ios-note' }, T('iOS 10 之前的 32 位老游戏可以试试开源的 ', 'For 32-bit games from before iOS 11, try the open-source '), h('a', { href: 'https://github.com/Producdevity/retrove', target: '_blank', rel: 'noopener noreferrer' }, 'Retrove'), T('（第三方项目，实验性）。', ' (third-party, experimental).'))));
    }
    function createCard() {
      const rt = select(devices.runtimes.map(r => [r.id, r.name])), ty = select([]);
      const fill = () => { const r = devices.runtimes.find(x => x.id === rt.value), ok = devices.types.filter(t => !r?.types.length || r.types.includes(t.id)); ty.replaceChildren(...ok.map(t => h('option', { value: t.id }, t.name))); };
      rt.onchange = fill; fill();
      return card(T('模拟器管理', 'Manage simulators'), row(rt, ty, btn(T('新建', 'Create'), async () => { const r = await api.post('create', { name: ty.selectedOptions[0]?.textContent, type: ty.value, runtime: rt.value }); S.udid = r.udid; await loadDevices(); }, '')),
        row(btn(T('抹掉所有内容', 'Erase content'), async () => { need(); if (!confirm(T(`抹掉「${dev()?.name}」里的所有 App 和数据？`, `Erase all apps and data on "${dev()?.name}"?`))) return; stopScreen(); await act('erase'); await loadDevices(); }, 'danger'), btn(T('删除模拟器', 'Delete simulator'), async () => { need(); if (!confirm(T(`删除模拟器「${dev()?.name}」？`, `Delete the simulator "${dev()?.name}"?`))) return; stopScreen(); await act('delete'); S.udid = ''; await loadDevices(); }, 'danger')));
    }
    async function connect(c) {
      const a = makeApi(c), st = await a.get('status').catch(e => { throw new Error(/HTTP 404|Unknown/.test(e.message) ? T('这个 Companion 不支持 iOS（原生版或旧版）。请安装 Node.js 20+ 后重新运行启动命令。', 'This companion has no iOS support (native or older build). Install Node.js 20+ and run the launch command again.') : e.message); });
      if (!alive) return;
      if (!st.supported) throw new Error(st.platform === 'darwin' ? T('未检测到可用的 Xcode：', 'Xcode is not usable: ') + st.reason : T('已连接的电脑不是 macOS，无法运行 iOS 模拟器。', 'The connected computer is not a Mac, so it cannot run the iOS Simulator.'));
      api = a; conn = { ...c, status: st, label: c.remote ? new URL(c.base).host : T('本机 Mac', 'This Mac') };
      await loadDevices();
      if (S.tab === 'connect') show(S.bundle ? 'auto' : 'app');
    }
    function disconnect() { stopScreen(); api = null; conn = null; devices = { devices: [], runtimes: [], types: [] }; apps = []; fillDevices(); syncDevice(); renderConnect(); show('connect'); }
    async function loadDevices() {
      const a = api;
      for (;;) {
        const d = await a.get('devices');
        if (!alive || api !== a) return;
        if (!d.pending) { devices = d; break; }
        setVeil(T('Mac 正在首次启动模拟器服务，请稍候…', 'The Mac is starting its simulator service for the first time…'));
      }
      if (!devices.devices.some(d => d.udid === S.udid)) S.udid = (devices.devices.find(d => d.state === 'Booted') || bestPhone() || devices.devices[0])?.udid || '';
      fillDevices(); renderConnect(); syncDevice();
    }
    // Prefer the iOS version this Xcode was made for; other runtimes boot noticeably slower.
    const bestPhone = () => { const all = devices.devices.filter(d => /^iPhone/.test(d.name)); return all.filter(d => d.version.startsWith(conn.status.sdk || '?')).pop() || all.pop(); };
    function fillDevices() { devSel.replaceChildren(...devices.devices.map(d => h('option', { value: d.udid }, `${d.state === 'Booted' ? '● ' : ''}${d.name} · ${d.runtime}`))); devSel.value = S.udid; }
    function syncDevice() {
      connDot.classList.toggle('on', !!api); connText.textContent = api ? conn.label : T('未连接', 'Not connected');
      devSel.hidden = appSel.hidden = bootBtn.hidden = !api; keys.classList.toggle('off', !booted());
      bootBtn.textContent = booted() ? T('关机', 'Shut down') : T('开机', 'Boot');
      if (!api) setVeil(T('连接 Mac 后，这里显示模拟器实时画面', 'Connect a Mac to see the live simulator here'));
      else if (!S.udid) setVeil(T('没有可用的模拟器，请在「连接」页新建', 'No simulator yet. Create one in Connect'));
      else if (!booted()) { setVeil(T('模拟器未开机', 'Simulator is off'), btn(T('开机', 'Boot'), boot, '')); fillApps([]); } else { loadApps(); startScreen(); }
    }
    async function boot() {
      const udid = need();
      setVeil(T('正在开机，首次可能需要几分钟…', 'Booting; the first time can take a few minutes…'));
      try { await api.job(await api.post('boot', { udid }), null, () => alive && S.udid === udid); } catch (e) { syncDevice(); throw e; }
      await loadDevices();
    }
    function fillApps(list) { apps = list; if (!apps.some(a => a.bundleId === S.bundle)) S.bundle = apps.find(a => a.user)?.bundleId || ''; for (const a of apps) S.executables[a.bundleId] = a.executable; appSel.replaceChildren(h('option', { value: '' }, T('选择 App…', 'Choose app…')), ...apps.map(a => h('option', { value: a.bundleId }, `${a.user ? '' : T('[系统] ', '[System] ')}${a.name}`))); appSel.value = S.bundle; }
    async function loadApps() { const udid = S.udid; try { const j = await api.get('apps?udid=' + udid); if (alive && S.udid === udid) fillApps(j.apps); } catch (e) { toast(e.message, 'warn'); } }

    // ----- app -----
    const appLog = h('pre', { class: 'tb-pre ios-log', hidden: true });
    const logTo = (el, t) => { el.hidden = false; el.textContent = (el.textContent + t).slice(-60000); el.scrollTop = el.scrollHeight; };
    async function install(file) {
      const udid = need();
      if (!booted()) throw new Error(T('请先开机', 'Boot the simulator first'));
      appLog.textContent = '';
      let shown = -1;
      const id = await api.upload(file, p => { const pc = Math.floor(p * 10) * 10; if (pc !== shown) { shown = pc; logTo(appLog, `${T('上传', 'Upload')} ${pc}%\n`); } });
      const r = await api.job(await api.post('install', { udid, upload: id }), t => logTo(appLog, t), () => alive);
      S.bundle = r.bundleId; S.schemes[r.bundleId] = r.schemes; await loadApps(); toast(T(`已安装 ${r.name}`, `Installed ${r.name}`));
    }
    const launchArgs = input({ placeholder: T('启动参数，如 -AppleLanguages (zh-Hans)', 'Launch arguments, e.g. -AppleLanguages (en)') }), langSel = select([['', T('App 语言：默认', 'App language: default')], ['zh-Hans|zh_CN', '简体中文'], ['zh-Hant|zh_TW', '繁體中文'], ['en|en_US', 'English'], ['ja|ja_JP', '日本語'], ['ko|ko_KR', '한국어'], ['de|de_DE', 'Deutsch'], ['fr|fr_FR', 'Français'], ['ar|ar_SA', 'العربية (RTL)']]);
    const argv = () => [...(langSel.value ? ['-AppleLanguages', `(${langSel.value.split('|')[0]})`, '-AppleLocale', langSel.value.split('|')[1]] : []), ...launchArgs.value.trim().split(/\s+/).filter(Boolean)];
    const pick = (accept, fn) => { const f = h('input', { type: 'file', accept, hidden: true }); f.onchange = async () => { const x = f.files[0]; f.value = ''; if (x) try { await fn(x); } catch (e) { logTo(appLog, e.message + '\n'); toast(e.message, 'error'); } }; panels.app.append(f); return () => f.click(); };
    const pickApp = pick('.ipa,.zip,.gz', f => install(f)), pickMedia = pick('image/*,video/*', async f => { await act('addmedia', { upload: await api.upload(f) }); toast(T('已加入相册', 'Added to Photos')); });
    const projPath = input({ placeholder: T('工程相对路径，如 ios/App.xcworkspace', 'Project path, e.g. ios/App.xcworkspace'), value: S.proj || '' }), scheme = h('input', { class: 'tb-inp', placeholder: 'Scheme', value: S.scheme || '' }), schemes = h('datalist', { id: 'ios-schemes' }), only = input({ placeholder: T('仅运行这些用例（可选）：Target/Class/test，逗号分隔', 'Only these tests (optional): Target/Class/test, comma-separated') });
    scheme.setAttribute('list', 'ios-schemes');
    let xcJob = '';
    const xcode = async action => {
      S.proj = projPath.value.trim(); S.scheme = scheme.value.trim(); need(); appLog.textContent = '';
      const st = await api.post('xcode', { udid: S.udid, action, path: S.proj, scheme: S.scheme, only: only.value.split(',').map(s => s.trim()).filter(Boolean) });
      xcJob = st.job;
      try {
        const r = await api.job(st, t => logTo(appLog, t), () => alive);
        if (r.app) { S.bundle = r.app.bundleId; S.schemes[S.bundle] = r.app.schemes; await loadApps(); toast(T('构建并安装完成', 'Built and installed')); } else logTo(appLog, `\n${r.passed ? T('测试通过', 'Tests passed') : T('测试未通过', 'Tests failed')} ${r.summary ? `· ${T('共', 'total')} ${r.summary.totalTestCount} · ${T('失败', 'failed')} ${r.summary.failedTests}\n${(r.summary.testFailures || []).map(f => `✗ ${f.testIdentifierString || f.testName}: ${f.failureText}`).join('\n')}` : ''}\n`);
      } catch (e) { logTo(appLog, `\n${e.message}\n`); throw e; } finally { xcJob = ''; }
    };
    const fileBox = h('div', { class: 'ios-files' });
    async function browse(path = '') {
      const q = `files?udid=${need()}&bundle=${encodeURIComponent(needApp())}&path=`, j = await api.get(q + encodeURIComponent(path));
      const line = (label, fn, size) => h('button', { type: 'button', class: 'ios-file', onclick: () => fn().catch(e => toast(e.message, 'error')) }, h('span', {}, label), h('span', {}, size || ''));
      fileBox.replaceChildren(h('div', { class: 'tb-lbl' }, '/' + path), path ? line('..', () => browse(path.split('/').slice(0, -1).join('/'))) : '', ...j.entries.map(e => { const p = path ? `${path}/${e.name}` : e.name; return e.dir ? line(e.name + '/', () => browse(p)) : line(e.name, async () => { const r = await api.raw(q + encodeURIComponent(p)); if (!r.ok) throw new Error((await r.json()).error); downloadBlob(await r.blob(), e.name); }, formatBytes(e.size)); }));
    }
    panels.app.append(
      card(T('安装与运行', 'Install & run'), note(T('拖入 .ipa、.app.zip 或 .tar.gz（模拟器构建）到本页任意位置即可安装。', 'Drop an .ipa, .app.zip or .tar.gz (simulator build) anywhere on this page to install.')), row(btn(T('选择安装包…', 'Choose app file…'), () => { need(); pickApp(); }, ''), btn(T('启动', 'Launch'), async () => { const r = await launch({ bundle: needApp(), args: argv() }); toast(T(`已启动，${r.ms} ms`, `Launched in ${r.ms} ms`)); }), btn(T('结束', 'Terminate'), () => act('terminate', { bundle: needApp() })), btn(T('卸载', 'Uninstall'), async () => { const b = needApp(); if (!confirm(T(`卸载 ${b} 并删除其数据？`, `Uninstall ${b} and delete its data?`))) return; await act('uninstall', { bundle: b }); S.bundle = ''; await loadApps(); }, 'danger')), langSel, launchArgs),
      card(T('从 Xcode 工程构建 / 跑 XCUITest', 'Build from Xcode project / run XCUITest'), note(T('路径相对于 Companion 启动时的 --root 目录。', 'Paths are relative to the folder the companion was started with (--root).')), projPath, scheme, schemes, only, row(btn(T('读取 Scheme', 'List schemes'), async () => { const r = await api.post('xcode', { action: 'list', path: projPath.value.trim() }); schemes.replaceChildren(...r.schemes.map(s => h('option', { value: s }))); if (r.schemes.length) scheme.value = r.schemes[0]; }), btn(T('构建并安装', 'Build & install'), () => xcode('build'), ''), btn(T('运行测试', 'Run tests'), () => xcode('test'), ''), h('button', { type: 'button', class: 'tb-btn sm sec', onclick: () => xcJob && api.post('job/cancel', { id: xcJob }).catch(() => {}) }, T('停止', 'Stop')))),
      appLog,
      card(T('App 沙盒文件', 'App container files'), row(btn(T('浏览', 'Browse'), () => browse()), btn(T('导入照片/视频', 'Add photo/video'), () => { need(); pickMedia(); }), btn(T('清空钥匙串', 'Reset keychain'), async () => { need(); if (confirm(T('清空模拟器钥匙串？', 'Reset the simulator keychain?'))) await act('keychain-reset'); })), fileBox));

    // ----- environment -----
    const sizes = [['extra-small', 'XS'], ['small', 'S'], ['medium', 'M'], ['large', T('L（默认）', 'L (default)')], ['extra-large', 'XL'], ['extra-extra-large', 'XXL'], ['extra-extra-extra-large', 'XXXL'], ['accessibility-medium', 'AX1'], ['accessibility-large', 'AX2'], ['accessibility-extra-large', 'AX3'], ['accessibility-extra-extra-large', 'AX4'], ['accessibility-extra-extra-extra-large', 'AX5']];
    const sizeSel = select(sizes); sizeSel.value = 'large'; sizeSel.onchange = () => act('ui', { textSize: sizeSel.value }).catch(e => toast(e.message, 'error'));
    const urlInp = input({ placeholder: 'myapp://path  /  https://…' }), lat = input({ placeholder: T('纬度', 'Latitude'), value: '31.2304' }), lon = input({ placeholder: T('经度', 'Longitude'), value: '121.4737' }), route = h('textarea', { class: 'tb-ta', rows: 3, placeholder: T('路线：每行一个 纬度,经度', 'Route: one lat,lon per line') }), speed = input({ type: 'number', value: '15', min: '0.1', 'aria-label': T('速度（米/秒）', 'Speed (m/s)') });
    const pushTa = h('textarea', { class: 'tb-ta', rows: 6, spellcheck: false }, JSON.stringify({ aps: { alert: { title: T('标题', 'Title'), body: T('推送内容', 'Message') }, badge: 1, sound: 'default' } }, null, 2)), permSel = select(['location', 'location-always', 'photos', 'photos-add', 'contacts', 'calendar', 'reminders', 'microphone', 'media-library', 'motion', 'siri', 'all'].map(s => [s, s]));
    const ui = extra => act('ui', extra), ev = event => act('notify', { event }), perm = action => async () => { await act('privacy', { action, service: permSel.value, bundle: needApp() }); toast(T('已生效', 'Done')); };
    panels.env.append(
      card(T('外观与无障碍', 'Appearance & accessibility'), row(btn(T('浅色', 'Light'), () => ui({ appearance: 'light' })), btn(T('深色', 'Dark'), () => ui({ appearance: 'dark' })), btn(T('增强对比度', 'High contrast'), () => ui({ contrast: 'enabled' })), btn(T('标准对比度', 'Normal contrast'), () => ui({ contrast: 'disabled' }))), h('label', { class: 'tb-lbl' }, T('动态字体', 'Dynamic Type'), sizeSel), row(btn(T('状态栏设为 9:41 满电', 'Status bar 9:41, full battery'), () => act('statusbar', {})), btn(T('低电量 + 5G', 'Low battery + 5G'), () => act('statusbar', { battery: 12, batteryState: 'discharging', network: '5g' })), btn(T('还原状态栏', 'Reset status bar'), () => act('statusbar', { clear: true })))),
      card(T('深链 / 通用链接', 'Deep links'), urlInp, row(btn(T('打开', 'Open'), () => act('openurl', { url: urlInp.value.trim() }), ''))),
      card(T('推送通知', 'Push notification'), pushTa, row(btn(T('发送到当前 App', 'Send to current app'), async () => { let payload; try { payload = JSON.parse(pushTa.value); } catch { throw new Error(T('推送内容不是合法 JSON', 'The payload is not valid JSON')); } await act('push', { bundle: needApp(), payload }); }, ''))),
      card(T('定位', 'Location'), row(lat, lon, btn(T('设置', 'Set'), () => act('location', { lat: lat.value, lon: lon.value }), ''), btn(T('清除', 'Clear'), () => act('location', { clear: true }))), route, row(h('label', { class: 'tb-lbl' }, T('速度 m/s', 'Speed m/s'), speed), btn(T('沿路线移动', 'Follow route'), () => act('location', { speed: speed.value, route: route.value.trim().split('\n').map(l => { const [a, b] = l.split(','); return { lat: a, lon: b }; }) })))),
      card(T('系统权限', 'Permissions'), row(permSel, btn(T('允许', 'Grant'), perm('grant'), ''), btn(T('拒绝', 'Revoke'), perm('revoke')), btn(T('重置为未询问', 'Reset to not asked'), perm('reset')))),
      card(T('传感器与系统事件', 'Sensors & system events'), row(btn(T('录入面容/指纹', 'Enroll biometrics'), () => ev('biometric-enroll')), btn(T('识别成功', 'Match'), () => ev('biometric-match')), btn(T('识别失败', 'No match'), () => ev('biometric-fail')), btn(T('摇一摇', 'Shake'), () => ev('shake')), btn(T('内存警告', 'Memory warning'), () => input1({ k: 'memoryWarning' })))));

    // ----- automation -----
    const scriptTa = h('textarea', { class: 'tb-ta ios-script', rows: 14, spellcheck: false, 'aria-label': T('测试脚本', 'Test script'), oninput: () => { S.script = scriptTa.value; } });
    scriptTa.value = S.script;
    const runBox = h('div', { class: 'ios-run' }), stopBtn = h('button', { type: 'button', class: 'tb-btn sm danger', hidden: true }, T('停止', 'Stop'));
    const axNodes = async () => { const j = await api.get('ax?udid=' + S.udid); return j; };
    const match = (nodes, text) => { const l = n => [n.label, n.value, n.id].filter(Boolean); return nodes.find(n => l(n).some(s => s === text)) || nodes.find(n => l(n).some(s => s.includes(text))); };
    async function waitNode(text, ms, stop) { let err; for (const end = Date.now() + ms; ;) { try { const n = match((await axNodes()).nodes, text); if (n) return n; err = null; } catch (e) { err = e; } if (stop() || Date.now() > end) throw new Error(err ? err.message : T(`屏幕上没有找到「${text}」`, `"${text}" was not found on screen`)); await sleep(400); } }
    const crashesSince = async t => (await api.get(`crashes?since=${t}&bundle=${encodeURIComponent(S.bundle)}`)).crashes;
    // iOS writes the report 5–20 s after the crash, so keep looking while the app is unexpectedly gone.
    async function newCrashes(run) {
      for (const end = Date.now() + 30000; ;) {
        const list = await crashesSince(run.hostSince);
        if (list.length || run.closed || !alive || Date.now() > end || await running()) return list;
        await sleep(1500);
      }
    }
    const running = async () => (await api.get(`running?udid=${S.udid}&bundle=${encodeURIComponent(S.bundle)}`)).running;
    async function execStep(s, run, stop) {
      const [a, b] = s.args, ev1 = events => act('input', { events }), tapAt = (x, y, ms = 60) => { const p = sideways ? toRaw(orientation, x, y) : { x, y }; return [{ k: 'touch', type: 'begin', ...p }, { k: 'wait', ms }, { k: 'touch', type: 'end', ...p }]; };
      const swipe = (x1, y1, x2, y2) => { const N = 12, f = (i) => (sideways ? toRaw(orientation, x1 + (x2 - x1) * i / N, y1 + (y2 - y1) * i / N) : { x: x1 + (x2 - x1) * i / N, y: y1 + (y2 - y1) * i / N }); return [{ k: 'touch', type: 'begin', ...f(0) }, ...Array.from({ length: N }, (_, i) => [{ k: 'wait', ms: 16 }, { k: 'touch', type: 'move', ...f(i + 1) }]).flat(), { k: 'touch', type: 'end', ...f(N) }]; };
      switch (s.cmd) {
        case 'launch': { run.closed = false; const r = await launch({ bundle: S.bundle, args: s.args }); return `${r.ms} ms`; }
        case 'activate': run.closed = false; await launch({ bundle: S.bundle, keep: true }); return '';
        case 'terminate': run.closed = true; await act('terminate', { bundle: S.bundle }); return '';
        case 'tap': if (b != null) { await ev1(tapAt(Number(a), Number(b))); return ''; } await act('ax/act', { ref: (await waitNode(a, 10000, stop)).ref }); return '';
        case 'longpress': await act('ax/act', { ref: (await waitNode(a, 10000, stop)).ref, action: 'longpress' }); return '';
        case 'type': await typeText(a); return '';
        case 'key': await ev1([{ k: 'key', type: 'down', usage: KEY_USAGE[a] }, { k: 'key', type: 'up', usage: KEY_USAGE[a] }]); return '';
        case 'swipe': await ev1(swipe(...{ up: [0.5, 0.75, 0.5, 0.25], down: [0.5, 0.3, 0.5, 0.8], left: [0.85, 0.5, 0.15, 0.5], right: [0.15, 0.5, 0.85, 0.5] }[a])); return '';
        case 'home': case 'lock': await ev1([{ k: 'button', button: s.cmd }]); return '';
        case 'rotate': await ev1([{ k: 'rotate', orientation: { portrait: 'portrait', left: 'landscape_left', right: 'landscape_right' }[a] }]); await sleep(900); await pollConfig(); return '';
        case 'wait': for (const end = Date.now() + Math.min(600, Number(a)) * 1000; Date.now() < end && !stop();) await sleep(Math.min(200, Math.max(1, end - Date.now()))); return '';
        case 'waitFor': await waitNode(a, (b != null ? Number(b) : 15) * 1000, stop); return '';
        case 'assert': await waitNode(a, 5000, stop); return '';
        case 'assertNot': if (match((await axNodes()).nodes, a)) throw new Error(T(`屏幕上出现了「${a}」`, `"${a}" is on screen`)); return '';
        case 'assertRunning': if (!(await running())) throw new Error(T('App 没有在运行', 'The app is not running')); return '';
        case 'assertNoCrash': { await sleep(1500); run.crashes = await newCrashes(run); if (run.crashes.length) throw new Error(T(`发现 ${run.crashes.length} 份崩溃报告：`, `${run.crashes.length} crash report(s): `) + run.crashes[0].exception); return ''; }
        case 'screenshot': s.shot = await blobUrl(await shot()); return '';
        case 'dark': await act('ui', { appearance: a === 'on' ? 'dark' : 'light' }); return '';
        case 'textSize': await act('ui', { textSize: a }); return '';
        case 'open': await act('openurl', { url: a }); await sleep(1200); { const ok = (await axNodes().catch(() => ({ nodes: [] }))).nodes.find(n => /^(Open|打开|開啟)$/.test(n.label || '')); if (ok) await act('ax/act', { ref: ok.ref }); } return '';
        case 'push': { let p = null; try { p = JSON.parse(a); } catch {} await act('push', { bundle: S.bundle, payload: p?.aps ? p : { aps: { alert: a } } }); return ''; }
        case 'location': await act('location', { lat: a, lon: b }); return '';
        case 'permission': await act('privacy', { action: a, service: b, bundle: S.bundle }); return '';
        case 'memoryWarning': await ev1([{ k: 'memoryWarning' }]); return '';
        case 'shake': await ev('shake'); return '';
        case 'faceid': await ev(`biometric-${a}`); return '';
        case 'monkey': {
          const rnd = seeded(b ?? 1), n = Math.min(5000, Number(a));
          for (let i = 0; i < n && !stop(); i++) {
            const x = 0.06 + rnd() * 0.88, y = 0.1 + rnd() * 0.8;
            await ev1(rnd() < 0.8 ? tapAt(x, y) : swipe(x, y, 0.06 + rnd() * 0.88, 0.1 + rnd() * 0.8));
            if (i % 10 === 9 && !(await running())) throw new Error(T(`第 ${i + 1} 次操作后 App 退出（种子 ${b ?? 1}）`, `The app exited after ${i + 1} events (seed ${b ?? 1})`));
          }
          return T(`${n} 次操作`, `${n} events`);
        }
      }
      throw new Error('Unknown command: ' + s.cmd);
    }
    let runningScript = false;
    async function runScript(text) {
      needApp();
      if (runningScript) return;
      if (!booted()) throw new Error(T('请先开机', 'Boot the simulator first'));
      const { steps, errors } = parseScript(text);
      if (errors.length) throw new Error(T(`第 ${errors[0].line} 行：`, `Line ${errors[0].line}: `) + errors[0].message);
      if (!steps.length) throw new Error(T('脚本为空', 'The script is empty'));
      runningScript = true;
      let stopped = false; const stop = () => stopped || !alive;
      stopBtn.hidden = false; stopBtn.onclick = () => { stopped = true; };
      const known = await api.get(`crashes?bundle=${encodeURIComponent(S.bundle)}`).catch(() => ({ crashes: [] }));
      // Report times come from the Mac's clock, so "new" means newer than the newest report before this run.
      const run = (S.run = { bundle: S.bundle, device: `${dev().name} · ${dev().runtime}`, startedAt: Date.now(), hostSince: (known.crashes[0]?.time || 0) + 1, ms: 0, crashes: [], steps: steps.map(s => ({ ...s, status: 'wait', ms: 0, detail: '' })) });
      renderRun();
      let failed = false;
      for (const s of run.steps) {
        if (stop() || failed) { s.status = 'skip'; continue; }
        s.status = 'run'; renderRun();
        const t = Date.now();
        try { s.detail = await execStep(s, run, stop); s.status = stop() ? 'skip' : 'pass'; } catch (e) {
          s.status = 'fail'; s.detail = e.message; failed = true;
          try { s.shot ||= await blobUrl(await shot()); } catch {}
        }
        s.ms = Date.now() - t; renderRun();
      }
      if (failed && !run.crashes.length) run.crashes = await newCrashes(run).catch(() => []);
      run.ms = Date.now() - run.startedAt; runningScript = false; stopBtn.hidden = true; renderRun();
      if (alive) toast(failed ? T('测试未通过', 'Test failed') : stopped ? T('已停止', 'Stopped') : T('测试通过', 'Test passed'), failed ? 'error' : undefined);
    }
    function renderRun() {
      if (!alive) return;
      const r = S.run; if (!r) { runBox.replaceChildren(); return; }
      const c = k => r.steps.filter(s => s.status === k).length, name = `ios-${r.bundle}-${new Date(r.startedAt).toISOString().slice(0, 19).replace(/[:T]/g, '')}`;
      const shots = r.steps.filter(s => s.shot);
      runBox.replaceChildren(h('div', { class: 'ios-sum' }, `${T('通过', 'Passed')} ${c('pass')} · ${T('失败', 'Failed')} ${c('fail')} · ${T('跳过', 'Skipped')} ${c('skip')} / ${r.steps.length}`),
        h('ol', { class: 'ios-steps-run' }, r.steps.map(s => h('li', { class: 'st-' + s.status }, h('span', { class: 'ios-st' }, { pass: '✓', fail: '✗', skip: '–', run: '▶', wait: '·' }[s.status]), h('code', {}, s.src), s.detail && h('span', { class: 'ios-det' }, s.detail), h('span', { class: 'ios-ms' }, s.ms ? `${s.ms} ms` : '')))),
        ...r.crashes.map(crashView), shots.length ? h('div', { class: 'ios-shots' }, shots.map(s => h('figure', {}, h('img', { src: s.shot, alt: s.args[0] || s.src, loading: 'lazy' }), h('figcaption', {}, s.args[0] || s.src)))) : '',
        r.ms ? row(btn(T('下载 HTML 报告', 'Download HTML report'), () => downloadBlob(new Blob([reportHtml(r, zh)], { type: 'text/html' }), name + '.html'), ''), btn(T('下载 JUnit XML', 'Download JUnit XML'), () => downloadBlob(new Blob([junit(r)], { type: 'application/xml' }), name + '.xml'))) : '');
      runBox.querySelector('.st-run')?.scrollIntoView({ block: 'nearest' });
    }
    // Recorder: resolves taps to labels using the tree captured before the tap.
    const append = line => { scriptTa.value = scriptTa.value.replace(/\n*$/, '\n') + line + '\n'; if (scriptTa.value.startsWith('\n')) scriptTa.value = scriptTa.value.slice(1); S.script = scriptTa.value; scriptTa.scrollTop = scriptTa.scrollHeight; };
    function makeRecorder() {
      let tree = null, typed = '', live = true;
      const refresh = () => { tree = null; setTimeout(async () => { if (live) try { tree = await axNodes(); } catch {} }, 700); };
      const flush = () => { if (typed) { append('type ' + quote(typed)); typed = ''; } };
      refresh();
      return {
        pointer(d, end) {
          flush();
          const dx = end.x - d.start.x, dy = end.y - d.start.y;
          if (d.edge && dy < -0.1) append('home');
          else if (Math.hypot(dx, dy) > 0.05) append('swipe ' + (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'));
          else {
            const px = end.x * (tree?.screen.width || 0), py = end.y * (tree?.screen.height || 0);
            const hit = (tree?.nodes || []).filter(n => n.label && px >= n.frame.x && px <= n.frame.x + n.frame.w && py >= n.frame.y && py <= n.frame.y + n.frame.h).sort((a, b) => a.frame.w * a.frame.h - b.frame.w * b.frame.h)[0];
            const unique = hit && tree.nodes.filter(n => n.label === hit.label).length === 1 && hit.frame.w * hit.frame.h < tree.screen.width * tree.screen.height * 0.5;
            append(unique ? `${Date.now() - d.t > 500 ? 'longpress' : 'tap'} ${quote(hit.label)}` : `tap ${end.x.toFixed(3)} ${end.y.toFixed(3)}`);
          }
          refresh();
        },
        key(e) { if (e.metaKey || e.ctrlKey) return; if (e.key.length === 1) { typed += e.key; return; } const k = { Enter: 'enter', Escape: 'esc', Backspace: 'delete', Tab: 'tab', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key]; if (k === 'delete' && typed) typed = typed.slice(0, -1); else if (k) { flush(); append('key ' + k); refresh(); } },
        text(t) { flush(); append('type ' + quote(t)); },
        stop() { flush(); live = false; },
      };
    }
    const recScript = btn(T('录制操作', 'Record actions'), () => { needApp(); if (recorder) { recorder.stop(); recorder = null; recScript.textContent = T('录制操作', 'Record actions'); recScript.classList.remove('danger'); } else { recorder = makeRecorder(); recScript.textContent = T('结束录制', 'Finish recording'); recScript.classList.add('danger'); toast(T('现在操作左侧屏幕，步骤会写入脚本', 'Use the screen; your steps are written to the script')); } });
    const axBox = h('div', { class: 'ios-ax' });
    panels.auto.append(
      card(T('一键全流程测试', 'One-click full test'), note(T('依次验证：冷启动、前后台、旋转、深色模式、超大字体、推送、定位、内存警告、深链、随机压力、重启与崩溃，并生成带截图的报告。', 'Checks cold launch, backgrounding, rotation, dark mode, large text, push, location, memory warning, deep link, monkey test, relaunch and crashes, then builds a report with screenshots.')), row(btn(T('开始全流程测试', 'Run full test'), async () => { needApp(); await runScript(fullPlan(S.schemes[S.bundle], zh)); }, ''), stopBtn)),
      card(T('测试脚本', 'Test script'), scriptTa, row(btn(T('运行脚本', 'Run script'), () => runScript(scriptTa.value), ''), recScript, btn(T('填入全流程模板', 'Insert full test'), () => { if (scriptTa.value.trim() && !confirm(T('替换当前脚本？', 'Replace the current script?'))) return; scriptTa.value = S.script = fullPlan(S.schemes[S.bundle], zh); })),
        h('details', {}, h('summary', {}, T('命令参考', 'Command reference')), h('pre', { class: 'tb-pre' }, ['launch [args…]   activate   terminate', 'tap "Label" | tap 0.5 0.3   longpress "Label"', 'type "text"   key enter|esc|delete|tab|space|up|down|left|right', 'swipe up|down|left|right   home   lock   rotate portrait|left|right', 'wait 2   waitFor "Label" 15', 'assert "Label"   assertNot "Label"   assertRunning   assertNoCrash', 'screenshot "name"   dark on|off   textSize accessibility-large', 'open "myapp://x"   push "message"   location 31.23 121.47', 'permission grant|revoke|reset photos', 'memoryWarning   shake   faceid enroll|match|fail   monkey 100 42'].join('\n')))),
      runBox,
      card(T('界面元素', 'Screen elements'), row(btn(T('读取当前界面', 'Read current screen'), async () => { need(); const j = await axNodes(); axBox.replaceChildren(...j.nodes.map(n => h('button', { type: 'button', class: 'ios-file', title: T('点击：在模拟器上点按该元素', 'Click to tap this element in the simulator'), onclick: () => act('ax/act', { ref: n.ref }).catch(e => toast(e.message, 'error')) }, h('span', {}, n.label || n.value || T('（无标签）', '(no label)')), h('span', {}, `${n.role || n.type}${n.enabled === false ? T(' · 禁用', ' · disabled') : ''}`)))); const bad = j.nodes.filter(n => /button|link|field|switch|slider/i.test(n.role || n.type) && !n.label).length; if (bad) axBox.prepend(h('div', { class: 'ios-note ios-bad' }, T(`${bad} 个可交互元素没有无障碍标签`, `${bad} interactive element(s) have no accessibility label`))); })), axBox));

    // ----- logs -----
    const logBox = h('div', { class: 'ios-logbox', role: 'log' }), logQ = input({ placeholder: T('过滤…', 'Filter…') }), logLevel = select([['default', 'Default'], ['info', 'Info'], ['debug', 'Debug']]), crashBox = h('div', { class: 'ios-run' });
    let logAbort = null, lines = [];
    const showLine = l => { const q = logQ.value.trim().toLowerCase(); return !q || l.text.toLowerCase().includes(q); };
    const lineEl = l => h('div', { class: 'lv-' + l.level }, l.text);
    logQ.oninput = () => { logBox.replaceChildren(...lines.filter(showLine).slice(-800).map(lineEl)); logBox.scrollTop = logBox.scrollHeight; };
    const logBtn = btn(T('开始采集', 'Start'), () => {
      if (logAbort) { logAbort.abort(); return; }
      const b = needApp(), ac = (logAbort = new AbortController());
      logBtn.textContent = T('停止采集', 'Stop');
      (async () => {
        const r = await api.raw(`logs?udid=${S.udid}&level=${logLevel.value}&process=${encodeURIComponent(S.executables[b] || '')}`, { signal: ac.signal });
        if (!r.ok) throw new Error((await r.json()).error);
        const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
        for (;;) {
          const { value, done } = await rd.read(); if (done) break;
          buf += value; const parts = buf.split('\n'); buf = parts.pop();
          const fresh = [];
          for (const p of parts) { if (!p.startsWith('{')) continue; try { const j = JSON.parse(p); if (j.eventMessage) fresh.push({ level: String(j.messageType || 'Default').toLowerCase(), text: `${String(j.timestamp || '').slice(11, 23)} ${j.subsystem ? `[${j.subsystem}${j.category ? ':' + j.category : ''}] ` : ''}${j.eventMessage}` }); } catch {} }
          if (!fresh.length) continue;
          lines = lines.concat(fresh).slice(-8000);
          const stick = logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight < 40;
          logBox.append(...fresh.filter(showLine).map(lineEl));
          while (logBox.childElementCount > 1200) logBox.firstChild.remove();
          if (stick) logBox.scrollTop = logBox.scrollHeight;
        }
      })().catch(e => { if (e.name !== 'AbortError' && alive) toast(e.message, 'error'); }).finally(() => { if (logAbort === ac) logAbort = null; logBtn.textContent = T('开始采集', 'Start'); });
    }, '');
    const crashView = c => h('details', { class: 'tb-card ios-crash' }, h('summary', {}, `${c.app} · ${c.exception || T('崩溃', 'Crash')} · ${new Date(c.time).toLocaleString()}`), h('pre', { class: 'tb-pre' }, [c.reason, ...c.frames].filter(Boolean).join('\n')), row(btn(T('下载完整报告', 'Download full report'), async () => { const j = await api.get('crashes?file=' + encodeURIComponent(c.file)); downloadBlob(new Blob([j.text]), c.file); })));
    panels.logs.append(card(T('App 日志', 'App log'), row(logBtn, logLevel, logQ, btn(T('清空', 'Clear'), () => { lines = []; logBox.replaceChildren(); }), btn(T('下载', 'Download'), () => downloadBlob(new Blob([lines.map(l => l.text).join('\n')]), `ios-log-${Date.now()}.txt`))), logBox),
      card(T('崩溃报告', 'Crash reports'), row(btn(T('读取崩溃报告', 'Load crash reports'), async () => { const j = await api.get('crashes?bundle=' + encodeURIComponent(needApp())); crashBox.replaceChildren(...(j.crashes.length ? j.crashes.map(crashView) : [note(T('这个 App 没有崩溃报告', 'No crash reports for this app'))])); })), crashBox));

    // ----- ipa -----
    const ipaOut = h('div', { class: 'ios-run' }), ipaFile = h('input', { type: 'file', accept: '.ipa,.zip', hidden: true });
    ipaFile.onchange = () => { const f = ipaFile.files[0]; ipaFile.value = ''; if (f) check(f); };
    async function check(file) {
      show('ipa'); ipaOut.replaceChildren(note(T('正在本地解析…', 'Reading locally…')));
      try { S.ipa = await inspect(file, file.name); S.ipaFile = file; } catch (e) { S.ipa = null; S.ipaFile = null; if (alive) ipaOut.replaceChildren(h('div', { class: 'tb-card ios-warn' }, e.message)); return; }
      renderIpa();
    }
    function renderIpa() {
      const r = S.ipa; if (!r || !alive) return;
      const kv = pairs => h('dl', { class: 'ios-kv' }, pairs.filter(p => p[1]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
      const list = (title, items) => items.length ? h('details', { class: 'tb-card' }, h('summary', {}, `${title} (${items.length})`), h('pre', { class: 'tb-pre' }, items.join('\n'))) : '';
      const n = k => r.checks.filter(c => c.level === k).length;
      ipaOut.replaceChildren(
        card(`${r.name} ${r.version} (${r.build})`, kv([['Bundle ID', r.bundleId], [T('类型', 'Type'), r.simulator ? T('模拟器构建', 'Simulator build') : T('真机构建', 'Device build')], [T('架构', 'Architectures'), r.slices.map(s => s.arch).join(', ')], [T('最低系统', 'Minimum iOS'), r.minOS], ['SDK', r.sdk], [T('安装包 / 展开后', 'File / unpacked'), `${formatBytes(r.fileSize)} / ${formatBytes(r.appSize)}`], [T('描述文件', 'Profile'), r.profile ? `${r.profile.name} · ${r.profile.kind} · ${r.profile.team}` : ''], ['URL Scheme', r.schemes.join(', ')], ['UUID', r.slices[0]?.uuid]]),
          row(r.simulator && btn(T('安装到模拟器', 'Install in simulator'), async () => { if (!api) { show('connect'); throw new Error(T('请先连接一台 Mac', 'Connect a Mac first')); } show('app'); await install(S.ipaFile); }, ''), btn(T('下载体检 JSON', 'Download JSON'), () => downloadBlob(new Blob([JSON.stringify(r, (k, v) => (v instanceof Uint8Array ? `<${v.length} bytes>` : v), 2)], { type: 'application/json' }), `${r.bundleId || 'app'}-check.json`)))),
        card(`${T('检查结果', 'Findings')} · ${T('失败', 'fail')} ${n('fail')} · ${T('警告', 'warn')} ${n('warn')} · ${T('通过', 'pass')} ${n('pass')}`, h('ul', { class: 'ios-checks' }, r.checks.map(c => h('li', { class: 'ck-' + c.level }, h('b', {}, { fail: T('失败', 'Fail'), warn: T('警告', 'Warn'), info: T('提示', 'Info'), pass: T('通过', 'Pass') }[c.level]), h('span', {}, zh ? c.zh : c.en))))),
        !r.simulator ? card(T('生成模拟器构建', 'Make a simulator build'), h('pre', { class: 'tb-pre' }, 'xcodebuild -scheme <Scheme> -sdk iphonesimulator -configuration Debug -derivedDataPath build\ncd build/Build/Products/Debug-iphonesimulator && ditto -c -k --keepParent *.app App.app.zip')) : '',
        list(T('权限说明', 'Usage descriptions'), Object.entries(r.info).filter(([k]) => /UsageDescription$/.test(k)).map(([k, v]) => `${k}: ${v}`)), list('Entitlements', Object.entries(r.entitlements || {}).map(([k, v]) => `${k}: ${JSON.stringify(v)}`)), list(T('内嵌框架', 'Embedded frameworks'), r.frameworks), list(T('扩展', 'Extensions'), r.extensions),
        list(T('动态库依赖', 'Linked libraries'), [...new Set(r.slices.flatMap(s => s.dylibs.map(d => d.path + (d.weak ? ' (weak)' : ''))))]), list(T('体积最大的文件', 'Largest files'), r.largest.map(f => `${formatBytes(f.size).padStart(10)}  ${f.name}`)),
        h('details', { class: 'tb-card' }, h('summary', {}, 'Info.plist'), h('pre', { class: 'tb-pre' }, JSON.stringify(r.info, (k, v) => (v instanceof Uint8Array ? `<${v.length} bytes>` : v), 2))));
    }
    panels.ipa.append(card(T('IPA / App 体检', 'IPA / app check'), note(T('解析签名、架构、权限、隐私清单与提审风险。文件只在浏览器内读取，不会上传。', 'Reads signing, architectures, permissions, privacy manifest and App Review risks. The file stays in this browser.')), row(btn(T('选择 .ipa 或 .app.zip…', 'Choose .ipa or .app.zip…'), () => ipaFile.click(), ''), ipaFile)), ipaOut);

    // ===== assemble =====
    const root = h('div', { class: 'ios-root' }, top, h('div', { class: 'ios-main' }, stage, h('div', { class: 'ios-side' }, tabBar, ...Object.values(panels))));
    root.ondragover = ev2 => { if (ev2.dataTransfer?.types.includes('Files')) { ev2.preventDefault(); root.classList.add('drop'); } };
    root.ondragleave = ev2 => { if (!root.contains(ev2.relatedTarget)) root.classList.remove('drop'); };
    root.ondrop = async ev2 => {
      const f = ev2.dataTransfer?.files?.[0]; if (!f) return;
      ev2.preventDefault(); ev2.stopPropagation(); root.classList.remove('drop');
      try {
        if (/^(image|video)\//.test(f.type)) { await act('addmedia', { upload: await api.upload(f) }); toast(T('已加入相册', 'Added to Photos')); return; }
        if (!/\.gz$/i.test(f.name)) { await check(f); if (!S.ipa?.simulator) return; }
        if (api && booted()) { show('app'); await install(f); }
      } catch (e) { toast(e.message, 'error'); }
    };
    body.append(root);
    renderConnect(); renderIpa(); renderRun(); syncDevice(); show(S.tab || 'connect');
    (async () => {
      const comp = host?.getComp?.();
      const cand = S.remote ? { ...S.remote, remote: true } : comp?.sysTools ? { base: comp.base, token: comp.token } : null;
      if (cand) try { await connect(cand); } catch (e) { if (alive) renderConnect(e.message); }
    })();
    return () => { alive = false; stopScreen(); recorder?.stop(); logAbort?.abort(); cleanups.forEach(f => f()); };
  };
})();
