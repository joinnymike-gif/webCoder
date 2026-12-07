/* WebIDE Developer Toolbox — 20 Pure-Browser Developer Micro-Tools (Tier A) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const TK = window.WebIDEToolkit;

  const sampleJson = '{\n  "id": 1001,\n  "name": "WebIDE",\n  "active": true,\n  "tags": ["fast", "private"],\n  "meta": { "version": "1.0.0", "port": 47321 }\n}';

  // ---------- Pure-JS Crypto / Encoding Helpers ----------
  function md5(input) {
    const bytes = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
    const len = bytes.length;
    const bitLen = len * 8;
    const padLen = ((56 - (len + 1) % 64) + 64) % 64;
    const buf = new Uint8Array(len + 1 + padLen + 8);
    buf.set(bytes);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(buf.length - 8, bitLen >>> 0, true);
    dv.setUint32(buf.length - 4, Math.floor(bitLen / 4294967296), true);

    const s = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K = new Uint32Array(64);
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;

    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const M32 = new Uint32Array(16);
    for (let off = 0; off < buf.length; off += 64) {
      for (let j = 0; j < 16; j++) M32[j] = dv.getUint32(off + j * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | ((~B) & D); g = i; }
        else if (i < 32) { F = (D & B) | ((~D) & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | (~D)); g = (7 * i) % 16; }
        const tmp = D;
        D = C;
        C = B;
        const x = (A + F + K[i] + M32[g]) >>> 0;
        B = (B + ((x << s[i]) | (x >>> (32 - s[i])))) >>> 0;
        A = tmp;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16), odv = new DataView(out.buffer);
    odv.setUint32(0, a0, true); odv.setUint32(4, b0, true); odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
    return [...out].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  const CRC_TAB = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TAB[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
  }

  const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

  // ---------- 1. JSON Formatter & Model Code Generator ----------
  function sortJsonDeep(v) {
    if (Array.isArray(v)) return v.map(sortJsonDeep);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort()) out[k] = sortJsonDeep(v[k]);
      return out;
    }
    return v;
  }

  function genModels(val, rootName, target) {
    const pascal = s => String(s || 'Item').replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase()).replace(/^[a-z]/, c => c.toUpperCase()) || 'Item';
    const camel = s => { const p = pascal(s); return p[0].toLowerCase() + p.slice(1); };
    const snake = s => String(s || 'item').replace(/([A-Z])/g, '_$1').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'field';
    const defs = [], seen = new Set();

    function typeOf(v, hint) {
      if (v === null) return target === 'ts' ? 'unknown | null' : target === 'swift' ? 'String?' : target === 'go' ? 'any' : target === 'python' ? 'Optional[Any]' : target === 'java' ? 'Object' : 'Option<serde_json::Value>';
      if (Array.isArray(v)) {
        const inner = v.length ? typeOf(v[0], hint + 'Item') : (target === 'ts' ? 'unknown' : target === 'swift' ? 'String' : target === 'go' ? 'any' : target === 'python' ? 'Any' : target === 'java' ? 'Object' : 'serde_json::Value');
        if (target === 'ts') return `${inner}[]`;
        if (target === 'swift') return `[${inner}]`;
        if (target === 'go') return `[]${inner}`;
        if (target === 'python') return `List[${inner}]`;
        if (target === 'java') return `List<${inner === 'int' ? 'Integer' : inner === 'double' ? 'Double' : inner === 'boolean' ? 'Boolean' : inner}>`;
        return `Vec<${inner}>`;
      }
      if (typeof v === 'object') {
        const cls = pascal(hint);
        emitStruct(v, cls);
        return cls;
      }
      if (typeof v === 'boolean') return target === 'ts' ? 'boolean' : target === 'swift' ? 'Bool' : target === 'go' ? 'bool' : target === 'python' ? 'bool' : target === 'java' ? 'boolean' : 'bool';
      if (typeof v === 'number') {
        const isInt = Number.isInteger(v);
        if (target === 'ts') return 'number';
        if (target === 'swift') return isInt ? 'Int' : 'Double';
        if (target === 'go') return isInt ? 'int64' : 'float64';
        if (target === 'python') return isInt ? 'int' : 'float';
        if (target === 'java') return isInt ? 'long' : 'double';
        return isInt ? 'i64' : 'f64';
      }
      return target === 'ts' ? 'string' : target === 'swift' ? 'String' : target === 'go' ? 'string' : target === 'python' ? 'str' : target === 'java' ? 'String' : 'String';
    }

    function emitStruct(obj, name) {
      if (seen.has(name)) return;
      seen.add(name);
      const entries = Object.entries(obj || {});
      const lines = [];
      if (target === 'ts') {
        lines.push(`export interface ${name} {`);
        for (const [k, v] of entries) lines.push(`  ${/^\w+$/.test(k) ? k : JSON.stringify(k)}: ${typeOf(v, k)};`);
        lines.push('}');
      } else if (target === 'swift') {
        lines.push(`struct ${name}: Codable {`);
        for (const [k, v] of entries) lines.push(`    let ${camel(k)}: ${typeOf(v, k)}`);
        lines.push('}');
      } else if (target === 'go') {
        lines.push(`type ${name} struct {`);
        for (const [k, v] of entries) lines.push(`\t${pascal(k)} ${typeOf(v, k)} \`json:"${k}"\``);
        lines.push('}');
      } else if (target === 'python') {
        lines.push(`@dataclass\nclass ${name}:`);
        if (!entries.length) lines.push('    pass');
        for (const [k, v] of entries) lines.push(`    ${snake(k)}: ${typeOf(v, k)}`);
      } else if (target === 'java') {
        lines.push(`public record ${name}(`);
        lines.push(entries.map(([k, v]) => `    ${typeOf(v, k)} ${camel(k)}`).join(',\n'));
        lines.push(') {}');
      } else {
        lines.push(`#[derive(Debug, Serialize, Deserialize)]\npub struct ${name} {`);
        for (const [k, v] of entries) {
          const sk = snake(k);
          if (sk !== k) lines.push(`    #[serde(rename = "${k}")]`);
          lines.push(`    pub ${sk}: ${typeOf(v, k)},`);
        }
        lines.push('}');
      }
      defs.push(lines.join('\n'));
    }

    const root = Array.isArray(val) ? (val[0] && typeof val[0] === 'object' ? val[0] : { value: val }) : val;
    if (root && typeof root === 'object') emitStruct(root, pascal(rootName || 'RootModel'));
    else return `// Root value is primitive: ${typeof val}`;
    const prefix = target === 'python' ? 'from dataclasses import dataclass\nfrom typing import Any, List, Optional\n\n'
      : target === 'rust' ? 'use serde::{Deserialize, Serialize};\n\n'
      : target === 'java' ? 'import java.util.List;\n\n' : '';
    return prefix + defs.reverse().join('\n\n');
  }

  M.json = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    let indent = 2, sortKeys = false, mode = 'format', modelLang = 'ts';

    const bar = el('div', 'tb-row');
    const modeFmt = el('button', 'tb-tab on', zh ? '格式化 / 校验' : 'Format / Validate');
    const modeModel = el('button', 'tb-tab', zh ? '生成模型代码' : 'Generate Models');
    const indentSel = el('select', 'tb-sel');
    indentSel.style.width = '110px';
    for (const [v, l] of [['2', zh ? '2 空格' : '2 Spaces'], ['4', zh ? '4 空格' : '4 Spaces'], ['tab', 'Tab'], ['0', zh ? '压缩 Minify' : 'Minify']]) {
      const o = el('option', '', l); o.value = v; indentSel.append(o);
    }
    const sortBtn = el('button', 'tb-btn sec sm', zh ? 'Key 排序: 关' : 'Sort Keys: Off');
    const modelSel = el('select', 'tb-sel');
    modelSel.style.width = '140px';
    modelSel.hidden = true;
    for (const [v, l] of [['ts', 'TypeScript'], ['swift', 'Swift Codable'], ['go', 'Go Struct'], ['python', 'Python Dataclass'], ['java', 'Java Record'], ['rust', 'Rust Serde']]) {
      const o = el('option', '', l); o.value = v; modelSel.append(o);
    }
    const rootInp = el('input', 'tb-inp');
    rootInp.value = 'RootModel';
    rootInp.style.width = '130px';
    rootInp.hidden = true;
    const statusBadge = el('span', 'tb-badge');
    const copyBtn = el('button', 'tb-btn sm', zh ? '复制结果' : 'Copy Output');

    bar.append(modeFmt, modeModel, indentSel, sortBtn, modelSel, rootInp, statusBadge, copyBtn);

    const grid = el('div', 'tb-grid2');
    const c1 = el('div', 'tb-col');
    const c2 = el('div', 'tb-col');
    const taIn = el('textarea', 'tb-ta tall');
    taIn.dataset.io = 'in';
    taIn.value = sampleJson;
    const taOut = el('textarea', 'tb-ta tall');
    taOut.dataset.io = 'out';
    taOut.readOnly = true;
    c1.append(el('div', 'tb-lbl', zh ? '输入 JSON' : 'Input JSON'), taIn);
    c2.append(el('div', 'tb-lbl', zh ? '输出结果' : 'Output'), taOut);
    grid.append(c1, c2);
    root.append(bar, grid);

    function run() {
      const raw = taIn.value.trim();
      if (!raw) { taOut.value = ''; statusBadge.className = 'tb-badge'; statusBadge.textContent = zh ? '等待输入' : 'Empty'; return; }
      try {
        let parsed = JSON.parse(raw);
        if (sortKeys) parsed = sortJsonDeep(parsed);
        statusBadge.className = 'tb-badge ok';
        statusBadge.textContent = zh ? 'JSON 有效' : 'Valid JSON';
        if (mode === 'format') {
          const sp = indent === '0' ? 0 : indent === 'tab' ? '\t' : Number(indent);
          taOut.value = JSON.stringify(parsed, null, sp);
        } else {
          taOut.value = genModels(parsed, rootInp.value.trim() || 'RootModel', modelLang);
        }
      } catch (e) {
        statusBadge.className = 'tb-badge err';
        statusBadge.textContent = zh ? '语法错误' : 'Invalid JSON';
        taOut.value = e.message;
      }
    }

    modeFmt.onclick = () => { mode = 'format'; modeFmt.classList.add('on'); modeModel.classList.remove('on'); indentSel.hidden = sortBtn.hidden = false; modelSel.hidden = rootInp.hidden = true; run(); };
    modeModel.onclick = () => { mode = 'model'; modeModel.classList.add('on'); modeFmt.classList.remove('on'); indentSel.hidden = sortBtn.hidden = true; modelSel.hidden = rootInp.hidden = false; run(); };
    indentSel.onchange = () => { indent = indentSel.value; run(); };
    sortBtn.onclick = () => { sortKeys = !sortKeys; sortBtn.textContent = (zh ? 'Key 排序: ' : 'Sort Keys: ') + (sortKeys ? (zh ? '开' : 'On') : (zh ? '关' : 'Off')); run(); };
    modelSel.onchange = () => { modelLang = modelSel.value; run(); };
    rootInp.oninput = run;
    taIn.oninput = run;
    copyBtn.onclick = () => copyText(taOut.value);
    run();
  };

  // ---------- 2. Text Encoder / Decoder ----------
  M.encoder = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    let codec = 'base64';

    const bar = el('div', 'tb-row');
    const sel = el('select', 'tb-sel');
    sel.style.width = '180px';
    for (const [v, l] of [
      ['base64', 'Base64 (UTF-8)'],
      ['base64url', 'Base64URL'],
      ['url', 'URL (encodeURIComponent)'],
      ['unicode', 'Unicode (\\uXXXX)'],
      ['html', 'HTML Entities'],
      ['hex', 'Hex (UTF-8 Bytes)'],
    ]) { const o = el('option', '', l); o.value = v; sel.append(o); }
    const encBtn = el('button', 'tb-btn sm', zh ? '编码 Encode' : 'Encode');
    const decBtn = el('button', 'tb-btn sec sm', zh ? '解码 Decode' : 'Decode');
    const swapBtn = el('button', 'tb-btn sec sm', zh ? '⇄ 交换' : '⇄ Swap');
    const copyBtn = el('button', 'tb-btn sec sm', zh ? '复制结果' : 'Copy');
    bar.append(sel, encBtn, decBtn, swapBtn, copyBtn);

    const grid = el('div', 'tb-grid2');
    const taIn = el('textarea', 'tb-ta tall'); taIn.dataset.io = 'in'; taIn.value = 'Hello WebIDE · 你好工具箱';
    const taOut = el('textarea', 'tb-ta tall'); taOut.dataset.io = 'out';
    grid.append(
      (() => { const d = el('div', 'tb-col'); d.append(el('div', 'tb-lbl', zh ? '输入' : 'Input'), taIn); return d; })(),
      (() => { const d = el('div', 'tb-col'); d.append(el('div', 'tb-lbl', zh ? '输出' : 'Output'), taOut); return d; })()
    );
    root.append(bar, grid);

    const te = new TextEncoder(), td = new TextDecoder();
    const b64e = s => btoa(String.fromCharCode(...te.encode(s)));
    const b64d = s => td.decode(Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0)));

    function encode() {
      const s = taIn.value;
      try {
        if (codec === 'base64') taOut.value = b64e(s);
        else if (codec === 'base64url') taOut.value = b64e(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        else if (codec === 'url') taOut.value = encodeURIComponent(s);
        else if (codec === 'unicode') taOut.value = [...s].map(c => c.codePointAt(0) > 127 ? [...c].map(u => '\\u' + u.charCodeAt(0).toString(16).padStart(4, '0')).join('') : c).join('');
        else if (codec === 'html') taOut.value = s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        else if (codec === 'hex') taOut.value = [...te.encode(s)].map(b => b.toString(16).padStart(2, '0')).join(' ');
      } catch (e) { taOut.value = 'Error: ' + e.message; }
    }
    function decode() {
      const s = taIn.value;
      try {
        if (codec === 'base64') taOut.value = b64d(s);
        else if (codec === 'base64url') {
          let b = s.trim().replace(/-/g, '+').replace(/_/g, '/');
          while (b.length % 4) b += '=';
          taOut.value = b64d(b);
        } else if (codec === 'url') taOut.value = decodeURIComponent(s);
        else if (codec === 'unicode') taOut.value = s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
        else if (codec === 'html') {
          const doc = new DOMParser().parseFromString(s, 'text/html');
          taOut.value = doc.documentElement.textContent || '';
        } else if (codec === 'hex') {
          const clean = s.replace(/[^0-9a-fA-F]/g, '');
          const arr = new Uint8Array(clean.length / 2);
          for (let i = 0; i < arr.length; i++) arr[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
          taOut.value = td.decode(arr);
        }
      } catch (e) { taOut.value = 'Error: ' + e.message; }
    }

    sel.onchange = () => { codec = sel.value; encode(); };
    encBtn.onclick = encode;
    decBtn.onclick = decode;
    swapBtn.onclick = () => { const tmp = taIn.value; taIn.value = taOut.value; taOut.value = tmp; };
    copyBtn.onclick = () => copyText(taOut.value);
    encode();
  };

  // ---------- 3. JWT Inspector & HS256/384/512 Verifier ----------
  M.jwt = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    const sample = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IldlYklERSIsImlhdCI6MTUxNjIzOTAyMn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

    const ta = el('textarea', 'tb-ta');
    ta.dataset.io = 'in';
    ta.style.minHeight = '90px';
    ta.value = sample;

    const statusRow = el('div', 'tb-row');
    const expBadge = el('span', 'tb-badge');
    const sigBadge = el('span', 'tb-badge');
    const secInp = el('input', 'tb-inp');
    secInp.placeholder = zh ? '可选：HMAC 验签 Secret（支持 HS256/384/512）' : 'Optional HMAC secret (HS256/384/512)';
    secInp.style.flex = '1';
    statusRow.append(expBadge, sigBadge, secInp);

    const grid = el('div', 'tb-grid2');
    const hdrPre = el('pre', 'tb-pre');
    const payPre = el('pre', 'tb-pre');
    payPre.dataset.io = 'out';
    const c1 = el('div', 'tb-col');
    const c2 = el('div', 'tb-col');
    const cpH = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy'); cpH.onclick = () => copyText(hdrPre.textContent);
    const cpP = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy'); cpP.onclick = () => copyText(payPre.textContent);
    c1.append((() => { const l = el('div', 'tb-lbl'); l.append(el('span', '', 'Header'), cpH); return l; })(), hdrPre);
    c2.append((() => { const l = el('div', 'tb-lbl'); l.append(el('span', '', 'Payload & Claims'), cpP); return l; })(), payPre);
    grid.append(c1, c2);

    root.append(el('div', 'tb-lbl', 'JWT Token'), ta, statusRow, grid);

    const b64uToU8 = s => {
      let b = s.replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      return Uint8Array.from(atob(b), c => c.charCodeAt(0));
    };

    async function inspect() {
      const parts = ta.value.trim().split('.');
      if (parts.length !== 3) {
        hdrPre.textContent = zh ? '无效 JWT 格式（应包含 3 段）' : 'Invalid JWT (expected 3 segments)';
        payPre.textContent = '';
        expBadge.className = 'tb-badge err'; expBadge.textContent = zh ? '格式无效' : 'Invalid';
        sigBadge.className = 'tb-badge'; sigBadge.textContent = '';
        return;
      }
      try {
        const td = new TextDecoder();
        const hdr = JSON.parse(td.decode(b64uToU8(parts[0])));
        const pay = JSON.parse(td.decode(b64uToU8(parts[1])));
        hdrPre.textContent = JSON.stringify(hdr, null, 2);
        const notes = [];
        for (const k of ['iat', 'nbf', 'exp']) {
          if (typeof pay[k] === 'number') notes.push(`${k}: ${new Date(pay[k] * 1000).toLocaleString()}`);
        }
        payPre.textContent = JSON.stringify(pay, null, 2) + (notes.length ? '\n\n// ' + notes.join(' | ') : '');

        if (typeof pay.exp === 'number') {
          const expired = pay.exp * 1000 < Date.now();
          expBadge.className = 'tb-badge ' + (expired ? 'err' : 'ok');
          expBadge.textContent = expired ? (zh ? '已过期 (exp)' : 'Expired') : (zh ? '未过期' : 'Not Expired');
        } else {
          expBadge.className = 'tb-badge'; expBadge.textContent = zh ? '无 exp 字段' : 'No exp claim';
        }

        const secret = secInp.value;
        const hashAlg = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' }[hdr.alg];
        if (!secret) {
          sigBadge.className = 'tb-badge'; sigBadge.textContent = `alg: ${hdr.alg || '?'}`;
        } else if (!hashAlg) {
          sigBadge.className = 'tb-badge warn'; sigBadge.textContent = zh ? `暂仅支持 HMAC 验签 (${hdr.alg})` : `HMAC verify only (${hdr.alg})`;
        } else {
          const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: hashAlg }, false, ['verify']);
          const ok = await crypto.subtle.verify('HMAC', key, b64uToU8(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
          sigBadge.className = 'tb-badge ' + (ok ? 'ok' : 'err');
          sigBadge.textContent = ok ? (zh ? '签名有效 ✓' : 'Signature Valid ✓') : (zh ? '签名不匹配 ✕' : 'Invalid Signature ✕');
        }
      } catch (e) {
        hdrPre.textContent = 'Decode error: ' + e.message;
        expBadge.className = 'tb-badge err'; expBadge.textContent = zh ? '解析失败' : 'Decode Error';
      }
    }
    ta.oninput = inspect;
    secInp.oninput = inspect;
    inspect();
  };

  // ---------- 4. Timestamp Converter ----------
  M.timestamp = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    let paused = false;

    const liveCard = el('div', 'tb-card');
    const liveRow = el('div', 'tb-row');
    const secKpi = el('div', 'tb-kpi'); secKpi.style.flex = '1';
    const secVal = el('div', 'tb-kpi-v');
    secKpi.append(secVal, el('div', 'tb-kpi-k', zh ? '当前 Unix 秒 (点击复制)' : 'Current Unix Seconds'));
    secKpi.style.cursor = 'pointer'; secKpi.onclick = () => copyText(secVal.textContent);

    const msKpi = el('div', 'tb-kpi'); msKpi.style.flex = '1';
    const msVal = el('div', 'tb-kpi-v');
    msKpi.append(msVal, el('div', 'tb-kpi-k', zh ? '当前 Unix 毫秒 (点击复制)' : 'Current Unix Milliseconds'));
    msKpi.style.cursor = 'pointer'; msKpi.onclick = () => copyText(msVal.textContent);

    const pauseBtn = el('button', 'tb-btn sec', zh ? '暂停' : 'Pause');
    pauseBtn.onclick = () => { paused = !paused; pauseBtn.textContent = paused ? (zh ? '继续' : 'Resume') : (zh ? '暂停' : 'Pause'); };
    liveRow.append(secKpi, msKpi, pauseBtn);
    liveCard.append(liveRow);

    const convCard = el('div', 'tb-card');
    const inpRow = el('div', 'tb-row');
    const tsInp = el('input', 'tb-inp'); tsInp.style.flex = '1'; tsInp.value = String(Math.floor(Date.now() / 1000));
    const dtInp = el('input', 'tb-inp'); dtInp.style.flex = '1';
    const nowBtn = el('button', 'tb-btn sec sm', zh ? '设为当前' : 'Now');
    inpRow.append(tsInp, dtInp, nowBtn);

    const tbl = el('table', 'tb-table');
    const tbody = el('tbody');
    tbl.append(tbody);
    convCard.append(el('div', 'tb-lbl', zh ? '时间戳 ↔ 日期与多时区对照' : 'Timestamp ↔ Date & Timezones'), inpRow, tbl);
    root.append(liveCard, convCard);

    const ZONES = [
      ['Local', undefined],
      ['UTC', 'UTC'],
      ['Asia/Shanghai (CST)', 'Asia/Shanghai'],
      ['Asia/Tokyo (JST)', 'Asia/Tokyo'],
      ['America/New_York', 'America/New_York'],
      ['Europe/London', 'Europe/London'],
    ];

    function renderDate(d) {
      if (isNaN(d.getTime())) {
        tbody.replaceChildren((() => { const tr = el('tr'); tr.append(el('td', '', zh ? '无效日期或时间戳' : 'Invalid date or timestamp')); return tr; })());
        return;
      }
      dtInp.value = d.toISOString();
      const rows = ZONES.map(([label, tz]) => {
        const tr = el('tr');
        const fmt = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', {
          timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
        }).format(d);
        tr.append(el('td', '', label), el('td', 'tb-mono', fmt));
        return tr;
      });
      const isoTr = el('tr');
      isoTr.append(el('td', '', 'ISO 8601'), el('td', 'tb-mono', d.toISOString()));
      rows.push(isoTr);
      tbody.replaceChildren(...rows);
    }

    function parseTs(v) {
      const s = v.trim();
      if (!/^-?\d+(\.\d+)?$/.test(s)) return new Date(s);
      const n = Number(s);
      return new Date(Math.abs(n) < 1e11 ? n * 1000 : n);
    }

    tsInp.oninput = () => renderDate(parseTs(tsInp.value));
    dtInp.oninput = () => {
      const d = new Date(dtInp.value.trim());
      if (!isNaN(d.getTime())) { tsInp.value = String(Math.floor(d.getTime() / 1000)); renderDate(d); }
    };
    nowBtn.onclick = () => { tsInp.value = String(Math.floor(Date.now() / 1000)); renderDate(new Date()); };

    const tick = () => {
      if (paused) return;
      const now = Date.now();
      secVal.textContent = String(Math.floor(now / 1000));
      msVal.textContent = String(now);
    };
    tick();
    renderDate(new Date());
    const timer = setInterval(tick, 500);
    ctx.onUnmount(() => clearInterval(timer));
  };

  // ---------- 5. UUID / NanoID / Strong Password Generator ----------
  M.generator = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const bar = el('div', 'tb-row');
    const kindSel = el('select', 'tb-sel'); kindSel.style.width = '160px';
    for (const [v, l] of [['uuid', 'UUID v4'], ['nanoid', 'NanoID'], ['pass', zh ? '强密码' : 'Strong Password']]) {
      const o = el('option', '', l); o.value = v; kindSel.append(o);
    }
    const countInp = el('input', 'tb-inp'); countInp.type = 'number'; countInp.min = '1'; countInp.max = '100'; countInp.value = '10'; countInp.style.width = '80px';
    const lenInp = el('input', 'tb-inp'); lenInp.type = 'number'; lenInp.min = '6'; lenInp.max = '128'; lenInp.value = '21'; lenInp.style.width = '80px';
    const symChk = el('input'); symChk.type = 'checkbox'; symChk.checked = true;
    const symLbl = el('label', 'tb-row', ''); symLbl.style.fontSize = '12px'; symLbl.append(symChk, el('span', '', zh ? '包含符号' : 'Symbols'));
    const genBtn = el('button', 'tb-btn sm', zh ? '重新生成' : 'Generate');
    const cpBtn = el('button', 'tb-btn sec sm', zh ? '全部复制' : 'Copy All');
    bar.append(kindSel, el('span', 'tb-lbl', zh ? '数量' : 'Count'), countInp, el('span', 'tb-lbl', zh ? '长度' : 'Length'), lenInp, symLbl, genBtn, cpBtn);

    const out = el('textarea', 'tb-ta tall'); out.readOnly = true;
    root.append(bar, out);

    function randStr(alphabet, len) {
      const arr = new Uint32Array(len);
      crypto.getRandomValues(arr);
      let s = '';
      for (let i = 0; i < len; i++) s += alphabet[arr[i] % alphabet.length];
      return s;
    }

    function generate() {
      const kind = kindSel.value;
      const cnt = Math.min(100, Math.max(1, Number(countInp.value) || 10));
      const len = Math.min(128, Math.max(6, Number(lenInp.value) || 21));
      lenInp.disabled = kind === 'uuid';
      symLbl.hidden = kind !== 'pass';

      const rows = [];
      for (let i = 0; i < cnt; i++) {
        if (kind === 'uuid') rows.push(crypto.randomUUID());
        else if (kind === 'nanoid') rows.push(randStr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-', len));
        else {
          const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789' + (symChk.checked ? '!@#$%^&*-_=+?' : '');
          rows.push(randStr(alpha, len));
        }
      }
      out.value = rows.join('\n');
    }

    kindSel.onchange = generate;
    countInp.oninput = generate;
    lenInp.oninput = generate;
    symChk.onchange = generate;
    genBtn.onclick = generate;
    cpBtn.onclick = () => copyText(out.value);
    generate();
  };

  // ---------- 6. Hash & File Checksum ----------
  M.hash = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    let fileBytes = null, fileName = '';

    const ta = el('textarea', 'tb-ta'); ta.dataset.io = 'in'; ta.style.minHeight = '100px'; ta.value = 'WebIDE';
    const drop = el('div', 'tb-drop', zh ? '点击或拖入任意本地文件计算 Hash（纯浏览器本地读取，不上传）' : 'Click or drop a local file to compute checksums');
    const fi = el('input'); fi.type = 'file'; fi.hidden = true;
    const clearFileBtn = el('button', 'tb-btn sec sm', zh ? '切回文本' : 'Use Text'); clearFileBtn.hidden = true;

    const hmacInp = el('input', 'tb-inp'); hmacInp.placeholder = zh ? '可选：HMAC 密钥（计算 HMAC-SHA256）' : 'Optional HMAC key (computes HMAC-SHA256)';
    const cmpInp = el('input', 'tb-inp'); cmpInp.placeholder = zh ? '可选：粘贴期望摘要以比对是否一致' : 'Optional: paste expected hash to compare';
    const cmpBadge = el('span', 'tb-badge');
    const row = el('div', 'tb-row'); hmacInp.style.flex = '1'; cmpInp.style.flex = '1';
    row.append(hmacInp, cmpInp, cmpBadge, clearFileBtn);

    const tbl = el('table', 'tb-table');
    const tbody = el('tbody');
    tbl.append(tbody);
    root.append(el('div', 'tb-lbl', zh ? '输入文本' : 'Input Text'), ta, drop, fi, row, tbl);

    let lastHashes = [];
    async function compute() {
      const bytes = fileBytes || new TextEncoder().encode(ta.value);
      const list = [
        ['MD5', md5(bytes)],
        ['CRC32', crc32(bytes)],
        ['SHA-1', toHex(await crypto.subtle.digest('SHA-1', bytes))],
        ['SHA-256', toHex(await crypto.subtle.digest('SHA-256', bytes))],
        ['SHA-384', toHex(await crypto.subtle.digest('SHA-384', bytes))],
        ['SHA-512', toHex(await crypto.subtle.digest('SHA-512', bytes))],
      ];
      if (hmacInp.value) {
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(hmacInp.value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        list.push(['HMAC-SHA256', toHex(await crypto.subtle.sign('HMAC', key, bytes))]);
      }
      lastHashes = list;
      tbody.replaceChildren(...list.map(([alg, hex]) => {
        const tr = el('tr');
        const btn = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy');
        btn.onclick = () => copyText(hex);
        tr.append(el('td', '', alg), el('td', 'tb-mono', hex), (() => { const td = el('td'); td.append(btn); return td; })());
        return tr;
      }));
      compare();
    }

    function compare() {
      const target = cmpInp.value.trim().toLowerCase();
      if (!target) { cmpBadge.className = 'tb-badge'; cmpBadge.textContent = fileName ? `${fileName}` : ''; return; }
      const hit = lastHashes.find(([, h]) => h.toLowerCase() === target);
      cmpBadge.className = 'tb-badge ' + (hit ? 'ok' : 'err');
      cmpBadge.textContent = hit ? (zh ? `匹配 ${hit[0]} ✓` : `Matches ${hit[0]} ✓`) : (zh ? '不匹配 ✕' : 'Mismatch ✕');
    }

    const loadFile = async f => {
      if (!f) return;
      fileBytes = new Uint8Array(await f.arrayBuffer());
      fileName = f.name;
      drop.textContent = `${f.name} (${ctx.formatBytes(fileBytes.length)})`;
      clearFileBtn.hidden = false;
      compute();
    };
    drop.onclick = () => fi.click();
    fi.onchange = () => loadFile(fi.files?.[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('drag'); };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('drag'); loadFile(e.dataTransfer?.files?.[0]); };
    clearFileBtn.onclick = () => { fileBytes = null; fileName = ''; clearFileBtn.hidden = true; drop.textContent = zh ? '点击或拖入任意本地文件计算 Hash' : 'Click or drop a local file'; compute(); };
    ta.oninput = compute;
    hmacInp.oninput = compute;
    cmpInp.oninput = compare;
    compute();
  };

  // ---------- 7. Regex Tester ----------
  M.regex = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;

    const topRow = el('div', 'tb-row');
    const patInp = el('input', 'tb-inp tb-mono'); patInp.style.flex = '1'; patInp.value = '(\\w+)@([\\w.]+)';
    const flagInp = el('input', 'tb-inp tb-mono'); flagInp.style.width = '75px'; flagInp.value = 'g';
    const presetSel = el('select', 'tb-sel'); presetSel.style.width = '150px';
    for (const [l, p] of [
      [zh ? '常用预设…' : 'Presets…', ''],
      ['Email', '([\\w.+-]+)@([\\w-]+\\.[\\w.-]+)'],
      ['URL', 'https?:\\/\\/[\\w.-]+(?:\\/[\\w./?%&=-]*)?'],
      ['IPv4', '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b'],
      ['SemVer', 'v?(\\d+)\\.(\\d+)\\.(\\d+)(?:-([\\w.-]+))?'],
      ['CN Mobile', '1[3-9]\\d{9}'],
    ]) { const o = el('option', '', l); o.value = p; presetSel.append(o); }
    const cntBadge = el('span', 'tb-badge');
    topRow.append(patInp, flagInp, presetSel, cntBadge);

    const ta = el('textarea', 'tb-ta'); ta.dataset.io = 'in'; ta.style.minHeight = '100px';
    ta.value = 'Contact: alice@example.com, bob@webcoder.dev';

    const repInp = el('input', 'tb-inp tb-mono'); repInp.placeholder = zh ? '替换模板（如 [$1] at $2）' : 'Replace pattern (e.g. [$1] at $2)';
    const hlBox = el('div', 'tb-hl');
    const repPre = el('pre', 'tb-pre'); repPre.dataset.io = 'out';
    const tbl = el('table', 'tb-table'); const tbody = el('tbody'); tbl.append(tbody);

    root.append(topRow, el('div', 'tb-lbl', zh ? '测试文本' : 'Test Text'), ta, el('div', 'tb-lbl', zh ? '匹配高亮' : 'Match Highlights'), hlBox, el('div', 'tb-lbl', zh ? '替换预览' : 'Replace Preview'), repInp, repPre, tbl);

    function run() {
      const txt = ta.value;
      const flags = flagInp.value.replace(/[^gimsuyd]/g, '');
      let re;
      try { re = new RegExp(patInp.value, flags); }
      catch (e) { cntBadge.className = 'tb-badge err'; cntBadge.textContent = e.message; hlBox.textContent = txt; return; }

      const matches = [];
      if (flags.includes('g')) {
        for (const m of txt.matchAll(re)) {
          matches.push(m);
          if (matches.length >= 200) break;
          if (m[0] === '') re.lastIndex++;
        }
      } else {
        const m = re.exec(txt);
        if (m) matches.push(m);
      }

      cntBadge.className = 'tb-badge ' + (matches.length ? 'ok' : '');
      cntBadge.textContent = zh ? `${matches.length} 处匹配` : `${matches.length} matches`;

      const frag = document.createDocumentFragment();
      let cursor = 0;
      for (const m of matches) {
        const start = m.index ?? 0, end = start + m[0].length;
        if (start > cursor) frag.append(txt.slice(cursor, start));
        frag.append(el('mark', '', m[0] || '∅'));
        cursor = Math.max(cursor, end);
      }
      if (cursor < txt.length) frag.append(txt.slice(cursor));
      hlBox.replaceChildren(frag);

      repPre.textContent = repInp.value ? txt.replace(re, repInp.value) : '';
      tbody.replaceChildren(...matches.slice(0, 50).map((m, i) => {
        const tr = el('tr');
        tr.append(
          el('td', 'tb-mono', `#${i + 1}`),
          el('td', 'tb-mono', m[0]),
          el('td', 'tb-mono', `@${m.index}`),
          el('td', 'tb-mono', m.slice(1).map((g, gi) => `$${gi + 1}=${g ?? ''}`).join('  '))
        );
        return tr;
      }));
    }

    presetSel.onchange = () => { if (presetSel.value) { patInp.value = presetSel.value; presetSel.value = ''; run(); } };
    patInp.oninput = run; flagInp.oninput = run; ta.oninput = run; repInp.oninput = run;
    run();
  };

  // ---------- 8. Text Diff ----------
  M.diff = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;

    const bar = el('div', 'tb-row');
    const stat = el('span', 'tb-badge');
    const monacoBtn = el('button', 'tb-btn sec sm', zh ? '切换 Monaco Diff' : 'Monaco Diff');
    bar.append(stat, monacoBtn);

    const grid = el('div', 'tb-grid2');
    const left = el('textarea', 'tb-ta'); left.value = 'const port = 3000;\nconst host = "127.0.0.1";\nconsole.log("ready");';
    const right = el('textarea', 'tb-ta'); right.dataset.io = 'in'; right.value = 'const port = 47321;\nconst host = "127.0.0.1";\nconst tls = false;\nconsole.log("ready");';
    grid.append(
      (() => { const d = el('div', 'tb-col'); d.append(el('div', 'tb-lbl', zh ? '原始文本 (Left)' : 'Original (Left)'), left); return d; })(),
      (() => { const d = el('div', 'tb-col'); d.append(el('div', 'tb-lbl', zh ? '对比文本 (Right)' : 'Modified (Right)'), right); return d; })()
    );
    const out = el('div', 'tb-pre'); out.style.maxHeight = '280px';
    const mHost = el('div'); mHost.style.height = '280px'; mHost.style.border = '1px solid var(--border)'; mHost.style.borderRadius = '8px'; mHost.hidden = true;
    root.append(bar, grid, out, mHost);

    let mEditor = null, monacoMode = false;

    function lcsDiff(a, b) {
      const m = a.length, n = b.length;
      if (m * n > 250000) return [...a.map(l => ({ t: '-', l })), ...b.map(l => ({ t: '+', l }))];
      const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
      for (let i = m - 1; i >= 0; i--) {
        for (let j = n - 1; j >= 0; j--) {
          dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      const res = [];
      let i = 0, j = 0;
      while (i < m && j < n) {
        if (a[i] === b[j]) { res.push({ t: ' ', l: a[i] }); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { res.push({ t: '-', l: a[i] }); i++; }
        else { res.push({ t: '+', l: b[j] }); j++; }
      }
      while (i < m) res.push({ t: '-', l: a[i++] });
      while (j < n) res.push({ t: '+', l: b[j++] });
      return res;
    }

    function run() {
      const ops = lcsDiff(left.value.split('\n'), right.value.split('\n'));
      let add = 0, del = 0;
      const nodes = ops.map(o => {
        if (o.t === '+') add++; else if (o.t === '-') del++;
        const d = el('div', o.t === '+' ? 'tb-diff-a' : o.t === '-' ? 'tb-diff-d' : '', `${o.t} ${o.l}`);
        return d;
      });
      stat.textContent = `+${add}  -${del}`;
      out.replaceChildren(...nodes);
      if (mEditor) {
        const models = mEditor.getModel();
        models?.original?.setValue(left.value);
        models?.modified?.setValue(right.value);
      }
    }

    monacoBtn.onclick = () => {
      const monaco = ctx.host?.getMonaco?.();
      if (!monaco) return ctx.host?.toast?.(zh ? 'Monaco 尚未加载完成' : 'Monaco not loaded yet', 'warn');
      monacoMode = !monacoMode;
      out.hidden = monacoMode;
      mHost.hidden = !monacoMode;
      if (monacoMode && !mEditor) {
        mEditor = monaco.editor.createDiffEditor(mHost, { theme: 'dark-modern', automaticLayout: true, readOnly: false, originalEditable: true });
        mEditor.setModel({ original: monaco.editor.createModel(left.value, 'plaintext'), modified: monaco.editor.createModel(right.value, 'plaintext') });
      }
    };

    left.oninput = run; right.oninput = run;
    ctx.onUnmount(() => { if (mEditor) { const md = mEditor.getModel(); mEditor.dispose(); md?.original?.dispose(); md?.modified?.dispose(); } });
    run();
  };

  // ---------- 9. Cron Parser & Next 10 Runs ----------
  M.cron = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;

    const bar = el('div', 'tb-row');
    const inp = el('input', 'tb-inp tb-mono'); inp.style.flex = '1'; inp.value = '*/15 9-18 * * 1-5';
    const preset = el('select', 'tb-sel'); preset.style.width = '180px';
    for (const [l, e] of [
      [zh ? '常用预设…' : 'Presets…', ''],
      [zh ? '每 5 分钟' : 'Every 5 min', '*/5 * * * *'],
      [zh ? '工作日每 15 分钟' : 'Workdays q15m', '*/15 9-18 * * 1-5'],
      [zh ? '每天凌晨 2 点' : 'Daily 02:00', '0 2 * * *'],
      [zh ? '每周一上午 9 点' : 'Mondays 09:00', '0 9 * * 1'],
      [zh ? '每月 1 号零点' : 'Monthly 1st', '0 0 1 * *'],
    ]) { const o = el('option', '', l); o.value = e; preset.append(o); }
    bar.append(inp, preset);

    const desc = el('div', 'tb-card');
    const list = el('pre', 'tb-pre');
    root.append(el('div', 'tb-lbl', zh ? '5 段式 Cron 表达式 (分 时 日 月 周)' : '5-Field Cron (min hour dom mon dow)'), bar, desc, el('div', 'tb-lbl', zh ? '未来 10 次执行时间' : 'Next 10 Executions'), list);

    function parseField(tok, min, max) {
      const set = new Set();
      for (const part of tok.split(',')) {
        const [range, stepStr] = part.split('/');
        const step = stepStr ? parseInt(stepStr, 10) : 1;
        if (!step || step < 1) throw new Error(`Invalid step: ${part}`);
        let a = min, b = max;
        if (range !== '*') {
          if (range.includes('-')) {
            const [s, e] = range.split('-').map(n => parseInt(n, 10));
            a = s; b = e;
          } else {
            a = b = parseInt(range, 10);
          }
        }
        if (isNaN(a) || isNaN(b) || a < min || b > max || a > b) throw new Error(`Out of range: ${part}`);
        for (let v = a; v <= b; v += step) set.add(v);
      }
      return set;
    }

    function run() {
      const parts = inp.value.trim().split(/\s+/);
      if (parts.length !== 5) {
        desc.textContent = zh ? '请输入标准 5 段式 Cron（例如 */15 9-18 * * 1-5）' : 'Enter a 5-field cron expression';
        list.textContent = '';
        return;
      }
      try {
        const mins = parseField(parts[0], 0, 59);
        const hrs = parseField(parts[1], 0, 23);
        const doms = parseField(parts[2], 1, 31);
        const mons = parseField(parts[3], 1, 12);
        const dows = parseField(parts[4].replace(/\b7\b/g, '0'), 0, 6);

        desc.textContent = zh
          ? `分 [${parts[0]}] · 时 [${parts[1]}] · 日 [${parts[2]}] · 月 [${parts[3]}] · 周 [${parts[4]}]`
          : `Min [${parts[0]}] · Hour [${parts[1]}] · Day [${parts[2]}] · Month [${parts[3]}] · Weekday [${parts[4]}]`;

        const hits = [];
        const d = new Date();
        d.setSeconds(0, 0);
        d.setMinutes(d.getMinutes() + 1);
        for (let guard = 0; guard < 525600 && hits.length < 10; guard++) {
          if (mins.has(d.getMinutes()) && hrs.has(d.getHours()) && doms.has(d.getDate()) && mons.has(d.getMonth() + 1) && dows.has(d.getDay())) {
            hits.push(d.toLocaleString());
          }
          d.setMinutes(d.getMinutes() + 1);
        }
        list.textContent = hits.length ? hits.map((h, i) => `${String(i + 1).padStart(2, '0')}. ${h}`).join('\n') : (zh ? '1 年内无匹配时间' : 'No run within 1 year');
      } catch (e) {
        desc.textContent = 'Error: ' + e.message;
        list.textContent = '';
      }
    }
    preset.onchange = () => { if (preset.value) { inp.value = preset.value; preset.value = ''; run(); } };
    inp.oninput = run;
    run();
  };

  // ---------- 10. Number Base & Bitwise Converter (BigInt) ----------
  M.numbase = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;
    const bases = [['dec', 'DEC (10)', 10], ['hex', 'HEX (16)', 16], ['bin', 'BIN (2)', 2], ['oct', 'OCT (8)', 8], ['b36', 'Base36', 36]];
    const inputs = {};

    const card = el('div', 'tb-card');
    for (const [id, label, radix] of bases) {
      const row = el('div', 'tb-row');
      const lbl = el('span', 'tb-lbl', label); lbl.style.width = '90px';
      const inp = el('input', 'tb-inp tb-mono'); inp.style.flex = '1';
      if (id === 'dec') inp.value = '47321';
      const cp = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy'); cp.onclick = () => copyText(inp.value);
      inp.oninput = () => syncFrom(id, radix);
      inputs[id] = inp;
      row.append(lbl, inp, cp);
      card.append(row);
    }

    const bitCard = el('div', 'tb-card');
    const bitRow = el('div', 'tb-row');
    const aInp = el('input', 'tb-inp tb-mono'); aInp.value = '0xff'; aInp.style.width = '110px';
    const opSel = el('select', 'tb-sel'); opSel.style.width = '80px';
    for (const op of ['&', '|', '^', '<<', '>>']) opSel.append(el('option', '', op));
    const bInp = el('input', 'tb-inp tb-mono'); bInp.value = '0x0f'; bInp.style.width = '110px';
    const bitOut = el('span', 'tb-mono tb-badge ok');
    bitRow.append(aInp, opSel, bInp, el('span', '', '='), bitOut);
    bitCard.append(el('div', 'tb-lbl', zh ? 'BigInt 位运算' : 'BigInt Bitwise Calculator'), bitRow);
    root.append(card, bitCard);

    function parseBig(raw, radix) {
      const s = raw.trim().toLowerCase().replace(/_/g, '');
      if (!s) return null;
      if (radix === 10) return BigInt(s);
      if (radix === 16) return BigInt(s.startsWith('0x') ? s : '0x' + s);
      if (radix === 2) return BigInt(s.startsWith('0b') ? s : '0b' + s);
      if (radix === 8) return BigInt(s.startsWith('0o') ? s : '0o' + s);
      let n = 0n, neg = s.startsWith('-');
      for (const ch of (neg ? s.slice(1) : s)) {
        const d = parseInt(ch, 36);
        if (isNaN(d) || d >= 36) throw new Error('Invalid digit');
        n = n * 36n + BigInt(d);
      }
      return neg ? -n : n;
    }

    function syncFrom(srcId, radix) {
      try {
        const val = parseBig(inputs[srcId].value, radix);
        if (val === null) return;
        for (const [id, , r] of bases) {
          if (id === srcId) continue;
          inputs[id].value = val.toString(r).toUpperCase();
        }
      } catch {}
    }

    function calcBit() {
      try {
        const a = BigInt(aInp.value.trim()), b = BigInt(bInp.value.trim()), op = opSel.value;
        const r = op === '&' ? (a & b) : op === '|' ? (a | b) : op === '^' ? (a ^ b) : op === '<<' ? (a << b) : (a >> b);
        bitOut.textContent = `${r} (0x${r.toString(16).toUpperCase()})`;
      } catch (e) { bitOut.textContent = e.message; }
    }
    aInp.oninput = calcBit; bInp.oninput = calcBit; opSel.onchange = calcBit;
    syncFrom('dec', 10);
    calcBit();
  };

  // ---------- 11. JSON <-> YAML <-> Properties ----------
  M.formatconv = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const bar = el('div', 'tb-row');
    const fromSel = el('select', 'tb-sel'); fromSel.style.width = '130px';
    const toSel = el('select', 'tb-sel'); toSel.style.width = '130px';
    for (const [v, l] of [['json', 'JSON'], ['yaml', 'YAML'], ['props', 'Properties']]) {
      const o1 = el('option', '', l); o1.value = v; fromSel.append(o1);
      const o2 = el('option', '', l); o2.value = v; toSel.append(o2);
    }
    toSel.value = 'yaml';
    const cpBtn = el('button', 'tb-btn sm', zh ? '复制结果' : 'Copy');
    bar.append(el('span', 'tb-lbl', zh ? '从' : 'From'), fromSel, el('span', 'tb-lbl', zh ? '到' : 'To'), toSel, cpBtn);

    const grid = el('div', 'tb-grid2');
    const taIn = el('textarea', 'tb-ta tall'); taIn.dataset.io = 'in'; taIn.value = sampleJson;
    const taOut = el('textarea', 'tb-ta tall'); taOut.dataset.io = 'out'; taOut.readOnly = true;
    grid.append(taIn, taOut);
    root.append(bar, grid);

    function parseScalar(s) {
      const t = s.trim();
      if (t === 'true') return true;
      if (t === 'false') return false;
      if (t === 'null' || t === '~' || t === '') return null;
      if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
      if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
      if (t.startsWith('[') && t.endsWith(']')) { try { return JSON.parse(t); } catch {} }
      return t;
    }

    function parseSimpleYaml(text) {
      const lines = text.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
      const rootObj = {};
      const stack = [{ indent: -1, container: rootObj }];
      for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        const indent = line.search(/\S/);
        const trimmed = line.trim();
        while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
        const cur = stack[stack.length - 1].container;
        if (trimmed.startsWith('- ')) {
          if (!Array.isArray(cur)) continue;
          cur.push(parseScalar(trimmed.slice(2)));
          continue;
        }
        const colon = trimmed.indexOf(':');
        if (colon < 0) continue;
        const key = trimmed.slice(0, colon).trim().replace(/^['"]|['"]$/g, '');
        const rest = trimmed.slice(colon + 1).trim();
        if (!rest) {
          const next = lines[idx + 1]?.trim() || '';
          const child = next.startsWith('- ') ? [] : {};
          cur[key] = child;
          stack.push({ indent, container: child });
        } else {
          cur[key] = parseScalar(rest);
        }
      }
      return rootObj;
    }

    function toYaml(v, depth = 0) {
      const pad = '  '.repeat(depth);
      if (v === null || v === undefined) return 'null';
      if (typeof v !== 'object') return typeof v === 'string' && (/[:#\n"']|^$/.test(v) || /^(true|false|null|\d+)$/i.test(v)) ? JSON.stringify(v) : String(v);
      if (Array.isArray(v)) {
        if (!v.length) return '[]';
        return v.map(x => typeof x === 'object' && x !== null ? `${pad}- ${toYaml(x, depth + 1).trimStart()}` : `${pad}- ${toYaml(x, 0)}`).join('\n');
      }
      const entries = Object.entries(v);
      if (!entries.length) return '{}';
      return entries.map(([k, val]) => {
        if (val && typeof val === 'object' && (!Array.isArray(val) ? Object.keys(val).length : val.length)) {
          return `${pad}${k}:\n${toYaml(val, depth + 1)}`;
        }
        return `${pad}${k}: ${toYaml(val, 0)}`;
      }).join('\n');
    }

    function toProps(obj, prefix = '', out = []) {
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj)) toProps(v, prefix ? `${prefix}.${k}` : k, out);
      } else if (Array.isArray(obj)) {
        obj.forEach((v, i) => toProps(v, `${prefix}[${i}]`, out));
      } else {
        out.push(`${prefix}=${obj ?? ''}`);
      }
      return out.join('\n');
    }

    function parseProps(text) {
      const out = {};
      for (const line of text.split('\n')) {
        const t = line.trim();
        if (!t || t.startsWith('#') || t.startsWith('!')) continue;
        const eq = t.search(/[=:]/);
        if (eq < 0) continue;
        const k = t.slice(0, eq).trim(), v = parseScalar(t.slice(eq + 1).trim());
        const segs = k.split('.');
        let cur = out;
        for (let i = 0; i < segs.length - 1; i++) cur = (cur[segs[i]] ??= {});
        cur[segs[segs.length - 1]] = v;
      }
      return out;
    }

    function convert() {
      try {
        const src = fromSel.value, dst = toSel.value, raw = taIn.value;
        const obj = src === 'json' ? JSON.parse(raw) : src === 'yaml' ? parseSimpleYaml(raw) : parseProps(raw);
        taOut.value = dst === 'json' ? JSON.stringify(obj, null, 2) : dst === 'yaml' ? toYaml(obj) : toProps(obj);
      } catch (e) { taOut.value = 'Error: ' + e.message; }
    }
    fromSel.onchange = convert; toSel.onchange = convert; taIn.oninput = convert;
    cpBtn.onclick = () => copyText(taOut.value);
    convert();
  };

  // ---------- 12. Pure-JS QR Code Encoder & Decoder ----------
  function encodeQRMatrix(text) {
    const bytes = new TextEncoder().encode(String(text || 'https://github.com/joinnymike-gif/webCoder'));
    // Versions 1..10 EC-M byte-mode capacities & RS specs: [ver, totalCodewords, ecPerBlock, blocks]
    const SPECS = [
      [1, 16, 10, 1], [2, 28, 16, 1], [3, 44, 26, 1], [4, 64, 18, 2], [5, 86, 24, 2],
      [6, 108, 16, 4], [7, 124, 18, 4], [8, 154, 22, 4], [9, 182, 22, 5], [10, 216, 26, 5],
    ];
    // Total data capacity (bytes) for EC-M in versions 1..10:
    const CAP_M = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
    let specIdx = CAP_M.findIndex(c => bytes.length <= c);
    if (specIdx < 0) specIdx = CAP_M.length - 1;
    const [ver, totalDataCw, ecCw, blocks] = SPECS[specIdx];
    const maxBytes = CAP_M[specIdx];
    const data = bytes.slice(0, maxBytes);

    // GF(256) with 0x11d
    const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
    const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

    function rsGen(deg) {
      let p = [1];
      for (let i = 0; i < deg; i++) {
        const q = [1, EXP[i]];
        const r = new Array(p.length + 1).fill(0);
        for (let j = 0; j < p.length; j++) for (let k = 0; k < 2; k++) r[j + k] ^= gfMul(p[j], q[k]);
        p = r;
      }
      return p;
    }

    function rsRemainder(msg, deg) {
      const gen = rsGen(deg);
      const res = new Uint8Array(msg.length + deg);
      res.set(msg);
      for (let i = 0; i < msg.length; i++) {
        const coef = res[i];
        if (coef !== 0) for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], coef);
      }
      return res.slice(msg.length);
    }

    // Build bit stream: mode 0100 + count (8 bits for v1-9, 16 bits for v10)
    const bits = [];
    const pushBits = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    pushBits(0b0100, 4);
    pushBits(data.length, ver >= 10 ? 16 : 8);
    for (const b of data) pushBits(b, 8);
    for (let i = 0; i < 4 && bits.length < totalDataCw * 8; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const padCws = [0xec, 0x11];
    for (let pi = 0; bits.length < totalDataCw * 8; pi++) pushBits(padCws[pi & 1], 8);

    const dataCws = new Uint8Array(totalDataCw);
    for (let i = 0; i < totalDataCw; i++) {
      let v = 0;
      for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
      dataCws[i] = v;
    }

    // Split into blocks & interleave
    const shortBlocks = blocks - (totalDataCw % blocks);
    const shortLen = Math.floor(totalDataCw / blocks);
    const dBlocks = [], eBlocks = [];
    let pos = 0;
    for (let i = 0; i < blocks; i++) {
      const len = shortLen + (i >= shortBlocks ? 1 : 0);
      const blk = dataCws.slice(pos, pos + len);
      pos += len;
      dBlocks.push(blk);
      eBlocks.push(rsRemainder(blk, ecCw));
    }
    const stream = [];
    for (let i = 0; i < shortLen + 1; i++) for (const b of dBlocks) if (i < b.length) stream.push(b[i]);
    for (let i = 0; i < ecCw; i++) for (const b of eBlocks) stream.push(b[i]);

    const allBits = [];
    for (const cw of stream) for (let b = 7; b >= 0; b--) allBits.push((cw >> b) & 1);

    const size = ver * 4 + 17;
    const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const func = Array.from({ length: size }, () => new Uint8Array(size));

    const setF = (r, c, v) => { if (r >= 0 && c >= 0 && r < size && c < size) { grid[r][c] = v ? 1 : 0; func[r][c] = 1; } };
    const drawFinder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const on = inside && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setF(r0 + r, c0 + c, on);
      }
    };
    drawFinder(0, 0); drawFinder(0, size - 7); drawFinder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
    setF(size - 8, 8, 1);

    const ALIGN = { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
    if (ALIGN[ver]) {
      for (const r of ALIGN[ver]) for (const c of ALIGN[ver]) {
        if (func[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setF(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
    // Reserve format & version areas
    for (let i = 0; i < 9; i++) { if (i !== 6) { func[8][i] = 1; func[i][8] = 1; } }
    for (let i = size - 8; i < size; i++) { func[8][i] = 1; func[i][8] = 1; }
    if (ver >= 7) {
      const vbits = [0, 0, 0, 0, 0, 0, 0, 0x07c94, 0x085bc, 0x09a99, 0x0a4d3][ver];
      for (let i = 0; i < 18; i++) {
        const bit = (vbits >> i) & 1;
        setF(Math.floor(i / 3), size - 11 + (i % 3), bit);
        setF(size - 11 + (i % 3), Math.floor(i / 3), bit);
      }
    }

    // Place data bits (mask 0: (r+c)%2 === 0, format EC-M = 00 -> precomputed 15-bit format for EC-M mask 0..7)
    const FMT_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
    const coords = [];
    let up = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let k = 0; k < size; k++) {
        const r = up ? size - 1 - k : k;
        for (const c of [col, col - 1]) if (!func[r][c]) coords.push([r, c]);
      }
      up = !up;
    }

    let bestMask = 0, bestPen = 1e9, bestGrid = null;
    const maskFn = (m, r, c) => [
      (r + c) % 2 === 0, r % 2 === 0, c % 3 === 0, (r + c) % 3 === 0,
      (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, ((r * c) % 2) + ((r * c) % 3) === 0,
      (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
    ][m];

    for (let m = 0; m < 8; m++) {
      const g = grid.map(r => new Int8Array(r));
      for (let i = 0; i < coords.length; i++) {
        const [r, c] = coords[i];
        const bit = i < allBits.length ? allBits[i] : 0;
        g[r][c] = bit ^ (maskFn(m, r, c) ? 1 : 0);
      }
      const f = FMT_M[m];
      for (let i = 0; i <= 5; i++) g[8][i] = (f >> (14 - i)) & 1;
      g[8][7] = (f >> 8) & 1; g[8][8] = (f >> 7) & 1; g[7][8] = (f >> 6) & 1;
      for (let i = 9; i < 15; i++) g[14 - i][8] = (f >> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) g[8][size - 1 - i] = (f >> i) & 1;
      for (let i = 0; i < 7; i++) g[size - 7 + i][8] = (f >> (14 - i)) & 1;

      let pen = 0;
      for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
          if (g[r][c] === g[r][c - 1]) run++;
          else { if (run >= 5) pen += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) pen += 3 + (run - 5);
      }
      for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
          if (g[r][c] === g[r - 1][c]) run++;
          else { if (run >= 5) pen += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) pen += 3 + (run - 5);
      }
      if (pen < bestPen) { bestPen = pen; bestMask = m; bestGrid = g; }
    }
    return bestGrid;
  }

  function renderQRCanvas(canvas, text, px = 220) {
    const mat = encodeQRMatrix(text);
    const n = mat.length, quiet = 2, scale = Math.max(2, Math.floor(px / (n + quiet * 2)));
    const dim = (n + quiet * 2) * scale;
    canvas.width = canvas.height = dim;
    const ctx2d = canvas.getContext('2d');
    ctx2d.fillStyle = '#ffffff';
    ctx2d.fillRect(0, 0, dim, dim);
    ctx2d.fillStyle = '#09090f';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (mat[r][c]) ctx2d.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
    }
    return mat;
  }
  TK.renderQRCanvas = renderQRCanvas;

  M.qrcode = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, downloadBlob, copyText } = ctx;

    const inp = el('textarea', 'tb-ta'); inp.dataset.io = 'in'; inp.style.minHeight = '88px';
    inp.value = 'https://github.com/joinnymike-gif/webCoder';

    const row = el('div', 'tb-row');
    const dlPng = el('button', 'tb-btn sm', zh ? '下载 PNG' : 'Download PNG');
    const dlSvg = el('button', 'tb-btn sec sm', zh ? '下载 SVG' : 'Download SVG');
    const decBtn = el('button', 'tb-btn sec sm', zh ? '解码图片二维码…' : 'Decode QR Image…');
    const fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.hidden = true;
    row.append(dlPng, dlSvg, decBtn, fi);

    const grid = el('div', 'tb-grid2');
    const canvas = el('canvas'); canvas.style.borderRadius = '10px'; canvas.style.background = '#fff'; canvas.style.justifySelf = 'center';
    const decOut = el('pre', 'tb-pre'); decOut.dataset.io = 'out';
    decOut.textContent = zh ? '提示：解码使用浏览器原生 BarcodeDetector API（Chrome/Edge 支持）。' : 'Tip: QR decoding uses native BarcodeDetector API (Chrome/Edge).';
    grid.append(canvas, decOut);
    root.append(el('div', 'tb-lbl', zh ? '二维码内容 (支持 UTF-8 ≤ 213 字节)' : 'QR Content (UTF-8 ≤ 213 bytes)'), inp, row, grid);

    let lastMat = null;
    function draw() { lastMat = renderQRCanvas(canvas, inp.value || ' '); }
    inp.oninput = draw;

    dlPng.onclick = () => canvas.toBlob(b => b && downloadBlob(b, 'qrcode.png'), 'image/png');
    dlSvg.onclick = () => {
      if (!lastMat) return;
      const n = lastMat.length, q = 2, s = 8, dim = (n + q * 2) * s;
      let rects = '';
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (lastMat[r][c]) rects += `<rect x="${(c + q) * s}" y="${(r + q) * s}" width="${s}" height="${s}"/>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
      downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), 'qrcode.svg');
    };
    decBtn.onclick = () => fi.click();
    fi.onchange = async () => {
      const f = fi.files?.[0]; if (!f) return;
      if (!('BarcodeDetector' in window)) {
        decOut.textContent = zh ? '当前浏览器不支持 BarcodeDetector API（建议使用 Chrome/Edge）。' : 'BarcodeDetector API is not supported in this browser.';
        return;
      }
      try {
        const bd = new BarcodeDetector({ formats: ['qr_code'] });
        const bmp = await createImageBitmap(f);
        const res = await bd.detect(bmp);
        decOut.textContent = res.length ? res.map(r => r.rawValue).join('\n') : (zh ? '未识别到二维码' : 'No QR code detected');
        if (res[0]?.rawValue) copyText(res[0].rawValue, zh ? '已解码并复制' : 'Decoded & copied');
      } catch (e) { decOut.textContent = 'Decode error: ' + e.message; }
    };
    draw();
  };

  // ---------- 13. Color Lab & WCAG Contrast ----------
  M.colorlab = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const bar = el('div', 'tb-row');
    const picker = el('input'); picker.type = 'color'; picker.value = '#6366f1'; picker.style.width = '42px'; picker.style.height = '30px'; picker.style.border = '0'; picker.style.background = 'none';
    const hexInp = el('input', 'tb-inp tb-mono'); hexInp.value = '#6366f1'; hexInp.style.width = '110px';
    const eyeBtn = el('button', 'tb-btn sm', zh ? '屏幕取色 (吸管)' : 'EyeDropper');
    eyeBtn.hidden = !('EyeDropper' in window);
    const bgPicker = el('input'); bgPicker.type = 'color'; bgPicker.value = '#060608'; bgPicker.style.width = '36px'; bgPicker.style.height = '30px'; bgPicker.style.border = '0'; bgPicker.style.background = 'none';
    const wcagBadge = el('span', 'tb-badge');
    bar.append(picker, hexInp, eyeBtn, el('span', 'tb-lbl', zh ? '对比背景' : 'BG'), bgPicker, wcagBadge);

    const fmtRow = el('div', 'tb-row');
    const swatches = el('div', 'tb-swatches');
    root.append(bar, fmtRow, el('div', 'tb-lbl', 'Tailwind 50–950'), swatches);

    const hexToRgb = h => {
      const c = h.replace('#', '');
      const n = parseInt(c.length === 3 ? c.replace(/(.)/g, '$1$1') : c, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const rgbToHsl = (r, g, b) => {
      r /= 255; g /= 255; b /= 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
      let h = 0, s = 0, l = (max + min) / 2;
      if (d) {
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? ((b - r) / d + 2) : ((r - g) / d + 4);
        h /= 6;
      }
      return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
    };
    const lum = ([r, g, b]) => {
      const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const mix = (c1, c2, t) => c1.map((v, i) => Math.round(v + (c2[i] - v) * t));
    const toHexStr = ([r, g, b]) => '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');

    function update(hex) {
      if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
      picker.value = hex; hexInp.value = hex;
      const rgb = hexToRgb(hex), hsl = rgbToHsl(...rgb);
      const fmts = [
        hex.toUpperCase(),
        `rgb(${rgb.join(', ')})`,
        `hsl(${hsl[0]}, ${hsl[1]}%, ${hsl[2]}%)`,
        `Color(red: ${(rgb[0] / 255).toFixed(3)}, green: ${(rgb[1] / 255).toFixed(3)}, blue: ${(rgb[2] / 255).toFixed(3)})`,
      ];
      fmtRow.replaceChildren(...fmts.map(f => {
        const b = el('button', 'tb-btn sec sm tb-mono', f);
        b.onclick = () => copyText(f);
        return b;
      }));

      const l1 = lum(rgb), l2 = lum(hexToRgb(bgPicker.value));
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      wcagBadge.className = 'tb-badge ' + (ratio >= 4.5 ? 'ok' : ratio >= 3 ? 'warn' : 'err');
      wcagBadge.textContent = `WCAG ${ratio.toFixed(2)}:1 ${ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Large' : 'Fail'}`;

      const stops = [[50, 0.92, [255, 255, 255]], [100, 0.82, [255, 255, 255]], [200, 0.64, [255, 255, 255]], [300, 0.44, [255, 255, 255]], [400, 0.22, [255, 255, 255]],
        [500, 0, rgb], [600, 0.18, [0, 0, 0]], [700, 0.36, [0, 0, 0]], [800, 0.54, [0, 0, 0]], [900, 0.72, [0, 0, 0]], [950, 0.84, [0, 0, 0]]];
      swatches.replaceChildren(...stops.map(([st, t, dst]) => {
        const c = st === 500 ? rgb : mix(rgb, dst, t);
        const h = toHexStr(c);
        const box = el('button', 'tb-swatch');
        box.style.background = h;
        box.style.color = lum(c) > 0.35 ? '#09090f' : '#ffffff';
        box.append(el('span', '', String(st)), el('span', '', h));
        box.onclick = () => copyText(h);
        return box;
      }));
    }
    picker.oninput = () => update(picker.value);
    hexInp.oninput = () => update(hexInp.value);
    bgPicker.oninput = () => update(picker.value);
    eyeBtn.onclick = async () => {
      try { const res = await new EyeDropper().open(); update(res.sRGBHex); } catch {}
    };
    update('#6366f1');
  };

  // ---------- 14. Text Inspector & Case Converter ----------
  M.textstat = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const ta = el('textarea', 'tb-ta'); ta.dataset.io = 'in'; ta.dataset.ioOut = '1';
    ta.value = 'web_ide_developer_toolbox\nWebIDE Toolbox\nweb_ide_developer_toolbox';

    const stats = el('div', 'tb-row');
    const ops = el('div', 'tb-row');
    const cases = el('div', 'tb-row');
    root.append(ta, stats, ops, cases);

    const wordsOf = s => s.trim().replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^a-zA-Z0-9]+/).filter(Boolean);
    const transforms = [
      [zh ? '去重行' : 'Dedupe Lines', s => [...new Set(s.split('\n'))].join('\n')],
      [zh ? '排序 A-Z' : 'Sort A-Z', s => s.split('\n').sort((a, b) => a.localeCompare(b)).join('\n')],
      [zh ? '去空行' : 'Remove Blank', s => s.split('\n').filter(l => l.trim()).join('\n')],
      [zh ? 'Trim 每行' : 'Trim Lines', s => s.split('\n').map(l => l.trim()).join('\n')],
      [zh ? '反转行序' : 'Reverse', s => s.split('\n').reverse().join('\n')],
    ];
    for (const [label, fn] of transforms) {
      const b = el('button', 'tb-btn sec sm', label);
      b.onclick = () => { ta.value = fn(ta.value); refresh(); };
      ops.append(b);
    }

    const caseFns = [
      ['camelCase', w => w.map((x, i) => i ? x[0].toUpperCase() + x.slice(1).toLowerCase() : x.toLowerCase()).join('')],
      ['PascalCase', w => w.map(x => x[0].toUpperCase() + x.slice(1).toLowerCase()).join('')],
      ['snake_case', w => w.map(x => x.toLowerCase()).join('_')],
      ['kebab-case', w => w.map(x => x.toLowerCase()).join('-')],
      ['CONSTANT_CASE', w => w.map(x => x.toUpperCase()).join('_')],
    ];
    for (const [label, fn] of caseFns) {
      const b = el('button', 'tb-btn sm', label);
      b.onclick = () => {
        ta.value = ta.value.split('\n').map(l => { const w = wordsOf(l); return w.length ? fn(w) : ''; }).join('\n');
        refresh();
        copyText(ta.value);
      };
      cases.append(b);
    }

    function refresh() {
      const s = ta.value;
      const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
      const bytes = new TextEncoder().encode(s).length;
      const lines = s ? s.split('\n').length : 0;
      const items = [
        [zh ? '字符' : 'Chars', s.length],
        [zh ? '非空字符' : 'No-Space', s.replace(/\s/g, '').length],
        [zh ? '中文' : 'CJK', cjk],
        [zh ? '行数' : 'Lines', lines],
        ['UTF-8', `${bytes} B`],
      ];
      stats.replaceChildren(...items.map(([k, v]) => el('span', 'tb-badge', `${k}: ${v}`)));
    }
    ta.oninput = refresh;
    refresh();
  };

  // ---------- 15. CIDR Subnet Calculator ----------
  M.cidr = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    const inp = el('input', 'tb-inp tb-mono'); inp.value = '192.168.1.10/24';
    const tbl = el('table', 'tb-table'); const tbody = el('tbody'); tbl.append(tbody);
    root.append(el('div', 'tb-lbl', zh ? 'IPv4 CIDR 地址 (如 10.0.0.0/16)' : 'IPv4 CIDR (e.g. 10.0.0.0/16)'), inp, tbl);

    const toIp = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
    const toBin = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].map(x => x.toString(2).padStart(8, '0')).join('.');

    function calc() {
      const m = inp.value.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
      if (!m) { tbody.replaceChildren((() => { const r = el('tr'); r.append(el('td', '', zh ? '格式无效' : 'Invalid CIDR')); return r; })()); return; }
      const oct = m.slice(1, 5).map(Number), prefix = Number(m[5]);
      if (oct.some(x => x > 255) || prefix > 32) return;
      const ip = ((oct[0] << 24) | (oct[1] << 16) | (oct[2] << 8) | oct[3]) >>> 0;
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      const wildcard = (~mask) >>> 0;
      const net = (ip & mask) >>> 0;
      const bcast = (net | wildcard) >>> 0;
      const total = Math.pow(2, 32 - prefix);
      const usable = prefix >= 31 ? total : Math.max(0, total - 2);
      const first = prefix >= 31 ? net : (net + 1) >>> 0;
      const last = prefix >= 31 ? bcast : (bcast - 1) >>> 0;
      const isPriv = oct[0] === 10 || (oct[0] === 172 && oct[1] >= 16 && oct[1] <= 31) || (oct[0] === 192 && oct[1] === 168);

      const rows = [
        [zh ? '网络地址' : 'Network', toIp(net)],
        [zh ? '广播地址' : 'Broadcast', toIp(bcast)],
        [zh ? '子网掩码' : 'Subnet Mask', toIp(mask)],
        [zh ? '通配符掩码' : 'Wildcard Mask', toIp(wildcard)],
        [zh ? '可用范围' : 'Usable Range', `${toIp(first)} — ${toIp(last)}`],
        [zh ? '总地址 / 可用主机' : 'Total / Usable', `${total.toLocaleString()} / ${usable.toLocaleString()}`],
        [zh ? '地址类型' : 'Scope', isPriv ? (zh ? '私有内网 (RFC 1918)' : 'Private (RFC 1918)') : (zh ? '公网 / 保留' : 'Public / Reserved')],
        [zh ? '二进制掩码' : 'Binary Mask', toBin(mask)],
      ];
      tbody.replaceChildren(...rows.map(([k, v]) => { const tr = el('tr'); tr.append(el('td', '', k), el('td', 'tb-mono', v)); return tr; }));
    }
    inp.oninput = calc;
    calc();
  };

  // ---------- 16. Unix Chmod Permissions Calculator ----------
  M.chmod = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const top = el('div', 'tb-row');
    const octInp = el('input', 'tb-inp tb-mono'); octInp.style.width = '110px'; octInp.value = '0755';
    const symOut = el('span', 'tb-badge ok tb-mono');
    const cmdBtn = el('button', 'tb-btn sec sm tb-mono', 'chmod 755 file');
    cmdBtn.onclick = () => copyText(cmdBtn.textContent);
    top.append(el('span', 'tb-lbl', zh ? '八进制' : 'Octal'), octInp, symOut, cmdBtn);

    const grid = el('div', 'tb-grid3');
    const checks = {};
    const groups = [
      ['u', zh ? '所有者 (Owner)' : 'Owner', 6],
      ['g', zh ? '用户组 (Group)' : 'Group', 3],
      ['o', zh ? '其他人 (Other)' : 'Other', 0],
    ];
    for (const [gk, label] of groups) {
      const card = el('div', 'tb-card');
      card.append(el('div', 'tb-lbl', label));
      for (const [pk, pname] of [['r', 'Read (4)'], ['w', 'Write (2)'], ['x', 'Execute (1)']]) {
        const lbl = el('label', 'tb-row');
        const cb = el('input'); cb.type = 'checkbox';
        cb.onchange = syncFromChecks;
        checks[`${gk}${pk}`] = cb;
        lbl.append(cb, el('span', '', pname));
        card.append(lbl);
      }
      grid.append(card);
    }

    const spRow = el('div', 'tb-row');
    for (const [sk, sl] of [['suid', 'SetUID (4000)'], ['sgid', 'SetGID (2000)'], ['sticky', 'Sticky (1000)']]) {
      const lbl = el('label', 'tb-row');
      const cb = el('input'); cb.type = 'checkbox'; cb.onchange = syncFromChecks;
      checks[sk] = cb;
      lbl.append(cb, el('span', '', sl));
      spRow.append(lbl);
    }
    root.append(top, grid, spRow);

    function render(mode) {
      const sp = (mode >> 9) & 7;
      const u = (mode >> 6) & 7, g = (mode >> 3) & 7, o = mode & 7;
      checks.suid.checked = !!(sp & 4); checks.sgid.checked = !!(sp & 2); checks.sticky.checked = !!(sp & 1);
      for (const [gk, bits] of [['u', u], ['g', g], ['o', o]]) {
        checks[`${gk}r`].checked = !!(bits & 4);
        checks[`${gk}w`].checked = !!(bits & 2);
        checks[`${gk}x`].checked = !!(bits & 1);
      }
      const trip = (b, sBit, sCh) => (b & 4 ? 'r' : '-') + (b & 2 ? 'w' : '-') + (sBit ? (b & 1 ? sCh : sCh.toUpperCase()) : (b & 1 ? 'x' : '-'));
      const sym = '-' + trip(u, sp & 4, 's') + trip(g, sp & 2, 's') + trip(o, sp & 1, 't');
      symOut.textContent = sym;
      const octStr = sp ? `${sp}${u}${g}${o}` : `${u}${g}${o}`;
      cmdBtn.textContent = `chmod ${octStr} <file>`;
    }

    function syncFromChecks() {
      let m = 0;
      if (checks.suid.checked) m |= 0o4000;
      if (checks.sgid.checked) m |= 0o2000;
      if (checks.sticky.checked) m |= 0o1000;
      for (const [gk, shift] of [['u', 6], ['g', 3], ['o', 0]]) {
        let v = (checks[`${gk}r`].checked ? 4 : 0) | (checks[`${gk}w`].checked ? 2 : 0) | (checks[`${gk}x`].checked ? 1 : 0);
        m |= (v << shift);
      }
      octInp.value = '0' + m.toString(8).padStart(3, '0');
      render(m);
    }

    octInp.oninput = () => {
      const clean = octInp.value.trim();
      if (/^[0-7]{3,4}$/.test(clean)) render(parseInt(clean, 8));
    };
    render(0o755);
  };

  // ---------- 17. SQL Formatter & Minifier ----------
  M.sql = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const bar = el('div', 'tb-row');
    const fmtBtn = el('button', 'tb-btn sm', zh ? '格式化' : 'Format');
    const minBtn = el('button', 'tb-btn sec sm', zh ? '压缩' : 'Minify');
    const cpBtn = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy');
    bar.append(fmtBtn, minBtn, cpBtn);

    const taIn = el('textarea', 'tb-ta'); taIn.dataset.io = 'in';
    taIn.value = "select u.id, u.name, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.active = 1 group by u.id, u.name order by orders desc limit 20;";
    const taOut = el('textarea', 'tb-ta'); taOut.dataset.io = 'out'; taOut.readOnly = true;
    root.append(bar, taIn, taOut);

    const KW = new Set(['SELECT', 'FROM', 'WHERE', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'JOIN', 'ON', 'AND', 'OR', 'GROUP', 'BY', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'AS', 'DISTINCT', 'UNION', 'ALL', 'IN', 'IS', 'NOT', 'NULL', 'ASC', 'DESC']);
    const BREAKS = /^(SELECT|FROM|WHERE|LEFT\s+JOIN|RIGHT\s+JOIN|INNER\s+JOIN|JOIN|ON|GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT|UNION\s+ALL|UNION|VALUES|SET)$/i;

    function formatSql(sql) {
      const tokens = sql.replace(/\s+/g, ' ').trim().match(/'[^']*'|"[^"]*"|\b[\w.]+\b|[(),;=<>!+-/*]/g) || [];
      const out = [];
      let indent = 0;
      for (let i = 0; i < tokens.length; i++) {
        let tk = tokens[i];
        const up = tk.toUpperCase();
        const two = i + 1 < tokens.length ? `${up} ${tokens[i + 1].toUpperCase()}` : '';
        if (BREAKS.test(two)) {
          out.push('\n' + '  '.repeat(indent) + two);
          i++;
          continue;
        }
        if (BREAKS.test(up)) {
          out.push((out.length ? '\n' : '') + '  '.repeat(indent) + up);
          continue;
        }
        if (up === 'AND' || up === 'OR') {
          out.push('\n' + '  '.repeat(indent + 1) + up);
          continue;
        }
        if (tk === ',') { out[out.length - 1] += ','; out.push('\n' + '  '.repeat(indent + 1)); continue; }
        if (tk === '(') { indent++; out.push('('); continue; }
        if (tk === ')') { indent = Math.max(0, indent - 1); out.push(')'); continue; }
        out.push(KW.has(up) ? up : tk);
      }
      return out.join(' ').replace(/ \n/g, '\n').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+;/g, ';').trim();
    }

    fmtBtn.onclick = () => { taOut.value = formatSql(taIn.value); };
    minBtn.onclick = () => { taOut.value = taIn.value.replace(/\s+/g, ' ').trim(); };
    cpBtn.onclick = () => copyText(taOut.value);
    taIn.oninput = () => { taOut.value = formatSql(taIn.value); };
    taOut.value = formatSql(taIn.value);
  };

  // ---------- 18. QA Mock Data Generator (GB 11643-1999 & Luhn Valid) ----------
  M.mockdata = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const bar = el('div', 'tb-row');
    const cntInp = el('input', 'tb-inp'); cntInp.type = 'number'; cntInp.min = '1'; cntInp.max = '100'; cntInp.value = '8'; cntInp.style.width = '75px';
    const fmtSel = el('select', 'tb-sel'); fmtSel.style.width = '100px';
    fmtSel.append(el('option', '', 'JSON'), el('option', '', 'CSV'));
    const genBtn = el('button', 'tb-btn sm', zh ? '生成数据' : 'Generate');
    const cpBtn = el('button', 'tb-btn sec sm', zh ? '复制' : 'Copy');
    bar.append(el('span', 'tb-lbl', zh ? '条数' : 'Rows'), cntInp, fmtSel, genBtn, cpBtn);

    const out = el('textarea', 'tb-ta tall'); out.readOnly = true;
    root.append(bar, out);

    const SUR = ['张', '王', '李', '赵', '陈', '杨', '周', '黄', '吴', '林'];
    const GIV = ['明', '宇', '涵', '婷', '杰', '思远', '雨桐', '子轩', '若曦', '浩然'];
    const AREAS = ['110101', '310101', '440103', '440304', '330106', '510104'];

    function genCnId() {
      const area = AREAS[Math.floor(Math.random() * AREAS.length)];
      const yr = 1985 + Math.floor(Math.random() * 20);
      const mo = String(1 + Math.floor(Math.random() * 12)).padStart(2, '0');
      const dy = String(1 + Math.floor(Math.random() * 28)).padStart(2, '0');
      const seq = String(100 + Math.floor(Math.random() * 899));
      const base17 = `${area}${yr}${mo}${dy}${seq}`;
      const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
      const map = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
      let sum = 0;
      for (let i = 0; i < 17; i++) sum += Number(base17[i]) * w[i];
      return base17 + map[sum % 11];
    }

    function genLuhnCard() {
      const digits = [4, ...Array.from({ length: 14 }, () => Math.floor(Math.random() * 10))];
      let sum = 0;
      for (let i = digits.length - 1, alt = true; i >= 0; i--, alt = !alt) {
        let d = digits[i];
        if (alt) { d *= 2; if (d > 9) d -= 9; }
        sum += d;
      }
      digits.push((10 - (sum % 10)) % 10);
      return digits.join('');
    }

    function run() {
      const n = Math.min(100, Math.max(1, Number(cntInp.value) || 8));
      const rows = [];
      for (let i = 0; i < n; i++) {
        const name = SUR[Math.floor(Math.random() * SUR.length)] + GIV[Math.floor(Math.random() * GIV.length)];
        rows.push({
          id: crypto.randomUUID(),
          name,
          mobile: '1' + (3 + Math.floor(Math.random() * 6)) + String(Math.floor(1e8 + Math.random() * 9e8)),
          email: `user${1000 + i}@example.com`,
          cn_id: genCnId(),
          luhn_card: genLuhnCard(),
          ipv4: `${10 + (i % 200)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${1 + Math.floor(Math.random() * 254)}`,
        });
      }
      if (fmtSel.value === 'CSV') {
        const keys = Object.keys(rows[0]);
        out.value = [keys.join(','), ...rows.map(r => keys.map(k => JSON.stringify(r[k])).join(','))].join('\n');
      } else {
        out.value = JSON.stringify(rows, null, 2);
      }
    }
    genBtn.onclick = run; fmtSel.onchange = run; cntInp.oninput = run;
    cpBtn.onclick = () => copyText(out.value);
    run();
  };

  // ---------- 19. JSONPath Evaluator ----------
  M.jsonpath = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const bar = el('div', 'tb-row');
    const exprInp = el('input', 'tb-inp tb-mono'); exprInp.style.flex = '1'; exprInp.value = '$.store.book[?(@.price < 15)].title';
    const cnt = el('span', 'tb-badge');
    const cpBtn = el('button', 'tb-btn sec sm', zh ? '复制结果' : 'Copy');
    bar.append(exprInp, cnt, cpBtn);

    const grid = el('div', 'tb-grid2');
    const taIn = el('textarea', 'tb-ta tall'); taIn.dataset.io = 'in';
    taIn.value = JSON.stringify({
      store: {
        book: [
          { title: 'Clean Code', author: 'Robert C. Martin', price: 12.5 },
          { title: 'Designing Data-Intensive Applications', author: 'Martin Kleppmann', price: 29.0 },
          { title: 'The Pragmatic Programmer', author: 'Andy Hunt', price: 14.0 },
        ],
      },
    }, null, 2);
    const out = el('textarea', 'tb-ta tall'); out.dataset.io = 'out'; out.readOnly = true;
    grid.append(taIn, out);
    root.append(el('div', 'tb-lbl', 'JSONPath Expression'), bar, grid);

    function evalPath(data, path) {
      let p = path.trim();
      if (!p.startsWith('$')) throw new Error('Must start with $');
      p = p.slice(1);
      const tokens = [];
      while (p.length) {
        if (p.startsWith('..')) {
          p = p.slice(2);
          const m = p.match(/^([a-zA-Z0-9_$*]+)/);
          if (!m) throw new Error('Invalid recursive descent');
          tokens.push({ t: '..', k: m[1] });
          p = p.slice(m[1].length);
        } else if (p.startsWith('.')) {
          p = p.slice(1);
          const m = p.match(/^([a-zA-Z0-9_$*]+)/);
          if (!m) throw new Error('Invalid property');
          tokens.push({ t: '.', k: m[1] });
          p = p.slice(m[1].length);
        } else if (p.startsWith('[')) {
          const end = p.indexOf(']');
          if (end < 0) throw new Error('Unclosed [');
          tokens.push({ t: '[]', expr: p.slice(1, end).trim() });
          p = p.slice(end + 1);
        } else throw new Error('Unexpected token at: ' + p);
      }

      let cur = [data];
      const descend = (node, key, acc) => {
        if (node && typeof node === 'object') {
          if (!Array.isArray(node) && (key === '*' || key in node)) {
            if (key === '*') acc.push(...Object.values(node));
            else acc.push(node[key]);
          }
          for (const v of Array.isArray(node) ? node : Object.values(node)) descend(v, key, acc);
        }
      };

      for (const tk of tokens) {
        const next = [];
        if (tk.t === '..') {
          for (const n of cur) descend(n, tk.k, next);
        } else if (tk.t === '.') {
          for (const n of cur) {
            if (n && typeof n === 'object') {
              if (tk.k === '*') next.push(...(Array.isArray(n) ? n : Object.values(n)));
              else if (!Array.isArray(n) && tk.k in n) next.push(n[tk.k]);
            }
          }
        } else {
          const e = tk.expr;
          for (const n of cur) {
            if (!n || typeof n !== 'object') continue;
            if (e === '*') next.push(...(Array.isArray(n) ? n : Object.values(n)));
            else if (/^-?\d+$/.test(e) && Array.isArray(n)) {
              const i = Number(e); const idx = i < 0 ? n.length + i : i;
              if (idx >= 0 && idx < n.length) next.push(n[idx]);
            } else if (/^['"].*['"]$/.test(e) && !Array.isArray(n)) {
              const k = e.slice(1, -1); if (k in n) next.push(n[k]);
            } else if (e.startsWith('?(') && e.endsWith(')') && Array.isArray(n)) {
              const fm = e.slice(2, -1).trim().match(/^@\.([\w.]+)\s*(==|!=|<=|>=|<|>)\s*(.+)$/);
              if (!fm) throw new Error('Unsupported filter: ' + e);
              const [, field, op, rawVal] = fm;
              const target = /^['"].*['"]$/.test(rawVal) ? rawVal.slice(1, -1) : rawVal === 'true' ? true : rawVal === 'false' ? false : Number(rawVal);
              for (const item of n) {
                const v = field.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), item);
                const pass = op === '==' ? v == target : op === '!=' ? v != target : op === '<' ? v < target : op === '<=' ? v <= target : op === '>' ? v > target : v >= target;
                if (pass) next.push(item);
              }
            }
          }
        }
        cur = next;
      }
      return cur;
    }

    function run() {
      try {
        const data = JSON.parse(taIn.value);
        const res = evalPath(data, exprInp.value);
        cnt.className = 'tb-badge ok';
        cnt.textContent = `${res.length} matches`;
        out.value = JSON.stringify(res, null, 2);
      } catch (e) {
        cnt.className = 'tb-badge err';
        cnt.textContent = 'Error';
        out.value = e.message;
      }
    }
    exprInp.oninput = run; taIn.oninput = run;
    cpBtn.onclick = () => copyText(out.value);
    run();
  };

  // ---------- 20. X.509 / SSL PEM Certificate Inspector ----------
  M.cert = function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText } = ctx;

    const ta = el('textarea', 'tb-ta'); ta.dataset.io = 'in'; ta.style.minHeight = '140px';
    ta.placeholder = zh ? '粘贴 -----BEGIN CERTIFICATE----- PEM 证书内容…' : 'Paste -----BEGIN CERTIFICATE----- PEM…';
    const pre = el('pre', 'tb-pre'); pre.dataset.io = 'out';
    const cpBtn = el('button', 'tb-btn sec sm', zh ? '复制摘要' : 'Copy Summary');
    cpBtn.onclick = () => copyText(pre.textContent);

    root.append(el('div', 'tb-lbl', 'PEM Certificate'), ta, (() => { const r = el('div', 'tb-row'); r.append(el('span', 'tb-lbl', zh ? '解析结果' : 'Certificate Info'), cpBtn); return r; })(), pre);

    function readLen(buf, p) {
      let b = buf[p++];
      if (b < 0x80) return [b, p];
      const n = b & 0x7f;
      let len = 0;
      for (let i = 0; i < n; i++) len = (len << 8) | buf[p++];
      return [len, p];
    }

    function parseDer(buf, pos = 0, end = buf.length) {
      const tag = buf[pos++];
      const [len, start] = readLen(buf, pos);
      const stop = Math.min(end, start + len);
      const constructed = (tag & 0x20) !== 0;
      const node = { tag, start, stop, bytes: buf.subarray(start, stop), children: null };
      if (constructed) {
        node.children = [];
        let p = start;
        while (p < stop) {
          const child = parseDer(buf, p, stop);
          node.children.push(child);
          p = child.stop;
        }
      }
      return node;
    }

    const OID_MAP = {
      '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU',
      '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption', '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
      '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256', '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
      '1.2.840.113549.1.1.1': 'RSA', '1.2.840.10045.2.1': 'EC', '2.5.29.17': 'subjectAltName',
    };

    function decodeOid(b) {
      const out = [Math.floor(b[0] / 40), b[0] % 40];
      let v = 0;
      for (let i = 1; i < b.length; i++) {
        v = (v << 7) | (b[i] & 0x7f);
        if (!(b[i] & 0x80)) { out.push(v); v = 0; }
      }
      return out.join('.');
    }

    function decodeTime(node) {
      const s = new TextDecoder().decode(node.bytes);
      if (node.tag === 0x17) {
        const y = Number(s.slice(0, 2));
        return new Date(Date.UTC(y >= 50 ? 1900 + y : 2000 + y, Number(s.slice(2, 4)) - 1, Number(s.slice(4, 6)), Number(s.slice(6, 8)), Number(s.slice(8, 10)), Number(s.slice(10, 12))));
      }
      return new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)), Number(s.slice(8, 10)), Number(s.slice(10, 12)), Number(s.slice(12, 14))));
    }

    function decodeName(seq) {
      const td = new TextDecoder();
      const parts = [];
      for (const rdn of seq.children || []) {
        for (const atv of rdn.children || []) {
          const oid = decodeOid(atv.children[0].bytes);
          const val = td.decode(atv.children[1].bytes);
          parts.push(`${OID_MAP[oid] || oid}=${val}`);
        }
      }
      return parts.join(', ');
    }

    async function inspect() {
      const m = ta.value.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/);
      if (!m) { pre.textContent = zh ? '请输入有效的 PEM 证书（含 BEGIN/END CERTIFICATE 头尾）' : 'Paste a valid PEM certificate'; return; }
      try {
        const bin = Uint8Array.from(atob(m[1].replace(/\s+/g, '')), c => c.charCodeAt(0));
        const fp = toHex(await crypto.subtle.digest('SHA-256', bin)).toUpperCase().match(/../g).join(':');
        const cert = parseDer(bin);
        const tbs = cert.children[0];
        let idx = 0;
        let version = 1;
        if (tbs.children[0].tag === 0xa0) { version = tbs.children[0].children[0].bytes[0] + 1; idx = 1; }
        const serial = [...tbs.children[idx++].bytes].map(b => b.toString(16).padStart(2, '0')).join(':');
        const sigOid = decodeOid(tbs.children[idx++].children[0].bytes);
        const issuer = decodeName(tbs.children[idx++]);
        const validity = tbs.children[idx++];
        const notBefore = decodeTime(validity.children[0]);
        const notAfter = decodeTime(validity.children[1]);
        const subject = decodeName(tbs.children[idx++]);
        const spki = tbs.children[idx++];
        const pkOid = decodeOid(spki.children[0].children[0].bytes);

        const sans = [];
        for (let i = idx; i < tbs.children.length; i++) {
          if (tbs.children[i].tag === 0xa3) {
            for (const ext of tbs.children[i].children[0].children || []) {
              const eOid = decodeOid(ext.children[0].bytes);
              if (eOid === '2.5.29.17') {
                const octNode = ext.children[ext.children.length - 1];
                const seq = parseDer(octNode.bytes);
                for (const gn of seq.children || []) {
                  if (gn.tag === 0x82) sans.push('DNS:' + new TextDecoder().decode(gn.bytes));
                  else if (gn.tag === 0x87 && gn.bytes.length === 4) sans.push('IP:' + [...gn.bytes].join('.'));
                }
              }
            }
          }
        }
        const daysLeft = Math.round((notAfter.getTime() - Date.now()) / 86400000);
        pre.textContent = [
          `Version   : v${version}`,
          `Serial    : ${serial}`,
          `Signature : ${OID_MAP[sigOid] || sigOid}`,
          `PublicKey : ${OID_MAP[pkOid] || pkOid}`,
          `Subject   : ${subject}`,
          `Issuer    : ${issuer}`,
          `NotBefore : ${notBefore.toISOString()}`,
          `NotAfter  : ${notAfter.toISOString()} (${daysLeft >= 0 ? `${daysLeft}d left` : `EXPIRED ${-daysLeft}d ago`})`,
          sans.length ? `SAN       : ${sans.join(', ')}` : null,
          `SHA-256   : ${fp}`,
        ].filter(Boolean).join('\n');
      } catch (e) { pre.textContent = 'Parse error: ' + e.message; }
    }
    ta.oninput = inspect;
    inspect();
  };
})();
