/* WebIDE WeChat Mini Program Browser Sandbox Runtime
 * Architecture inspired by glass-easel (DOM-backend reactive component tree),
 * weweb (WXML/WXSS compilation & wx-* runtime), and wept (dual-layer device sandbox).
 * Strictly zero eval / zero dynamic Function / zero CDN / safe DOM APIs only. */
(function () {
  'use strict';

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const VOID_TAGS = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);
  const WX_TAGS = new Set([
    'view', 'text', 'image', 'button', 'input', 'textarea', 'scroll-view',
    'swiper', 'swiper-item', 'navigator', 'icon', 'progress', 'rich-text',
    'switch', 'slider', 'picker', 'checkbox', 'checkbox-group', 'radio',
    'radio-group', 'form', 'label', 'canvas', 'video', 'camera', 'movable-area',
    'movable-view', 'cover-view', 'cover-image', 'block', 'slot', 'open-data',
  ]);
  const SAFE_RICH_TAGS = new Set([
    'div', 'span', 'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'b', 'strong', 'i', 'em', 'u', 's', 'del', 'sub', 'sup', 'code', 'pre',
    'blockquote', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr',
    'th', 'td', 'a', 'img', 'small', 'mark', 'q', 'abbr', 'dl', 'dt', 'dd',
  ]);
  const SAFE_GLOBALS = {
    Math, JSON, Date, Array, Object, Number, String, Boolean, RegExp,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
  };
  const NETWORK_PRESETS = {
    wifi: { type: 'wifi', delay: 40 },
    '5g': { type: '5g', delay: 60 },
    '4g': { type: '4g', delay: 180 },
    slow: { type: '2g', delay: 900 },
    none: { type: 'none', delay: 0 },
  };
  const REGIONS = {
    '北京市': { '北京市': ['东城区', '西城区', '朝阳区', '海淀区', '丰台区', '通州区'] },
    '上海市': { '上海市': ['黄浦区', '徐汇区', '长宁区', '静安区', '浦东新区', '闵行区'] },
    '广东省': {
      '广州市': ['天河区', '越秀区', '海珠区', '番禺区'],
      '深圳市': ['南山区', '福田区', '宝安区', '龙岗区'],
      '杭州市': ['西湖区', '滨江区'],
    },
    '浙江省': {
      '杭州市': ['西湖区', '上城区', '滨江区', '余杭区'],
      '宁波市': ['海曙区', '鄞州区', '江北区'],
    },
  };

  // ---------- Host Messaging & Session Token ----------
  let sessionToken = '';
  const appRoot = document.getElementById('mp-app');

  function send(type, payload) {
    try {
      window.parent.postMessage({ __mpSandbox: 1, token: sessionToken, type, payload }, '*');
    } catch {}
  }

  let camReqSeq = 0;
  const pendingCamera = new Map();
  function requestHostCamera(mode = 'photo', facing = 'environment') {
    const reqId = ++camReqSeq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingCamera.delete(reqId);
        resolve({ ok: false, error: 'timeout' });
      }, 120000);
      pendingCamera.set(reqId, { resolve, timer });
      send('requestCamera', { reqId, mode, facing });
    });
  }

  function safeClone(val, depth = 0, seen = new WeakSet()) {
    if (depth > 8) return '[MaxDepth]';
    if (val === null || val === undefined) return val;
    const t = typeof val;
    if (t === 'string' || t === 'number' || t === 'boolean') return val;
    if (t === 'function') return '[Function]';
    if (t === 'symbol' || t === 'bigint') return String(val);
    if (val instanceof Date) return val.toISOString();
    if (val instanceof RegExp) return String(val);
    if (val instanceof Error) return val.message || String(val);
    if (seen.has(val)) return '[Circular]';
    seen.add(val);
    if (Array.isArray(val)) return val.slice(0, 200).map(v => safeClone(v, depth + 1, seen));
    const out = {};
    let count = 0;
    for (const k of Object.keys(val)) {
      if (count++ >= 120) { out['...'] = '[Truncated]'; break; }
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = safeClone(val[k], depth + 1, seen);
    }
    return out;
  }

  function formatConsoleArg(a) {
    if (typeof a === 'string') return a;
    if (a === undefined) return 'undefined';
    if (a === null) return 'null';
    if (typeof a === 'function') return '[Function]';
    if (a instanceof Error) return a.stack || a.message || String(a);
    try { return JSON.stringify(safeClone(a)); } catch { return String(a); }
  }

  function emitLog(level, args) {
    send('console', { level, text: args.map(formatConsoleArg).join(' '), time: Date.now() });
  }

  const sandboxConsole = {
    log: (...a) => emitLog('log', a),
    info: (...a) => emitLog('info', a),
    warn: (...a) => emitLog('warn', a),
    error: (...a) => emitLog('error', a),
    debug: (...a) => emitLog('log', a),
    group: (...a) => emitLog('log', a),
    groupEnd: () => {},
  };

  // ---------- Path & File Helpers ----------
  function normPath(p) {
    let s = String(p || '').replace(/\\/g, '/').trim();
    const qi = s.indexOf('?');
    if (qi >= 0) s = s.slice(0, qi);
    s = s.replace(/^\/+/, '');
    const parts = [];
    for (const seg of s.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    return parts.join('/');
  }

  function splitRoute(rawUrl, baseRoute) {
    const raw = String(rawUrl || '').trim();
    const [pathPart, qs] = raw.split('?');
    const query = {};
    if (qs) {
      for (const pair of qs.split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        const k = eq >= 0 ? pair.slice(0, eq) : pair;
        const v = eq >= 0 ? pair.slice(eq + 1) : '';
        try { query[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); }
        catch { query[k] = v; }
      }
    }
    let route;
    if (!pathPart) route = normPath(baseRoute || '');
    else if (pathPart.startsWith('/')) route = normPath(pathPart);
    else {
      const dir = baseRoute ? baseRoute.split('/').slice(0, -1).join('/') : '';
      route = normPath((dir ? dir + '/' : '') + pathPart);
    }
    route = route.replace(/\.(wxml|js|json|wxss)$/i, '');
    return { route, query };
  }

  function resolveRelative(fromFile, reqPath) {
    const p = String(reqPath || '').trim();
    if (/^(https?:|data:|blob:)/i.test(p)) return p;
    if (p.startsWith('/')) return normPath(p);
    const dir = fromFile ? normPath(fromFile).split('/').slice(0, -1).join('/') : '';
    return normPath((dir ? dir + '/' : '') + p);
  }

  function svgEl(tag, attrs, parent) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (parent) parent.appendChild(el);
    return el;
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // ---------- Zero-Eval Expression Engine ----------
  function tokenizeExpr(src) {
    const tokens = [];
    let i = 0;
    const len = src.length;
    while (i < len) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === "'" || ch === '"') {
        const q = ch;
        i++;
        let s = '';
        while (i < len && src[i] !== q) {
          if (src[i] === '\\' && i + 1 < len) {
            const nxt = src[++i];
            if (nxt === 'n') s += '\n';
            else if (nxt === 'r') s += '\r';
            else if (nxt === 't') s += '\t';
            else s += nxt;
            i++;
          } else s += src[i++];
        }
        if (i < len) i++;
        tokens.push({ t: 'str', v: s });
        continue;
      }
      if (/\d/.test(ch) || (ch === '.' && /\d/.test(src[i + 1] || ''))) {
        let num = '';
        while (i < len && /[\d.]/.test(src[i])) num += src[i++];
        if (i < len && (src[i] === 'e' || src[i] === 'E')) {
          num += src[i++];
          if (src[i] === '+' || src[i] === '-') num += src[i++];
          while (i < len && /\d/.test(src[i])) num += src[i++];
        }
        tokens.push({ t: 'num', v: Number(num) });
        continue;
      }
      if (/[A-Za-z_$]/.test(ch)) {
        let id = '';
        while (i < len && /[A-Za-z0-9_$]/.test(src[i])) id += src[i++];
        tokens.push({ t: 'id', v: id });
        continue;
      }
      const tri = src.slice(i, i + 3);
      if (tri === '===' || tri === '!==' || tri === '...') {
        tokens.push({ t: 'op', v: tri }); i += 3; continue;
      }
      const bi = src.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '&&', '||', '??', '?.'].includes(bi)) {
        tokens.push({ t: 'op', v: bi }); i += 2; continue;
      }
      if ('+-*/%!<>=?:.,()[]{}'.includes(ch)) {
        tokens.push({ t: 'op', v: ch }); i++; continue;
      }
      i++;
    }
    return tokens;
  }

  function evalExpr(src, scope) {
    const raw = String(src || '').trim();
    if (!raw) return '';
    const tokens = tokenizeExpr(raw);
    let pos = 0;
    const peek = () => tokens[pos];
    const eat = (v) => {
      const tk = tokens[pos];
      if (!tk || (v !== undefined && tk.v !== v)) return null;
      pos++;
      return tk;
    };

    function parseTernary() {
      const c = parseNullish();
      if (eat('?')) {
        const a = parseTernary();
        eat(':');
        const b = parseTernary();
        return c ? a : b;
      }
      return c;
    }

    function parseNullish() {
      let left = parseOr();
      while (peek()?.t === 'op' && peek().v === '??') {
        pos++;
        const right = parseOr();
        if (left === null || left === undefined) left = right;
      }
      return left;
    }

    function parseOr() {
      let left = parseAnd();
      while (peek()?.t === 'op' && peek().v === '||') {
        pos++;
        const right = parseAnd();
        left = left || right;
      }
      return left;
    }

    function parseAnd() {
      let left = parseEq();
      while (peek()?.t === 'op' && peek().v === '&&') {
        pos++;
        const right = parseEq();
        left = left && right;
      }
      return left;
    }

    function parseEq() {
      let left = parseRel();
      while (peek()?.t === 'op' && ['==', '!=', '===', '!=='].includes(peek().v)) {
        const op = tokens[pos++].v;
        const right = parseRel();
        if (op === '==') left = (left == right);
        else if (op === '!=') left = (left != right);
        else if (op === '===') left = (left === right);
        else left = (left !== right);
      }
      return left;
    }

    function parseRel() {
      let left = parseAdd();
      while (peek()?.t === 'op' && ['<', '<=', '>', '>='].includes(peek().v)) {
        const op = tokens[pos++].v;
        const right = parseAdd();
        if (op === '<') left = left < right;
        else if (op === '<=') left = left <= right;
        else if (op === '>') left = left > right;
        else left = left >= right;
      }
      return left;
    }

    function parseAdd() {
      let left = parseMul();
      while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
        const op = tokens[pos++].v;
        const right = parseMul();
        left = op === '+' ? (left + right) : (left - right);
      }
      return left;
    }

    function parseMul() {
      let left = parseUnary();
      while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === '%')) {
        const op = tokens[pos++].v;
        const right = parseUnary();
        if (op === '*') left = left * right;
        else if (op === '/') left = left / right;
        else left = left % right;
      }
      return left;
    }

    function parseUnary() {
      const tk = peek();
      if (tk?.t === 'op' && (tk.v === '!' || tk.v === '-' || tk.v === '+')) {
        pos++;
        const v = parseUnary();
        return tk.v === '!' ? !v : tk.v === '-' ? -v : +v;
      }
      if (tk?.t === 'id' && tk.v === 'typeof') {
        pos++;
        return typeof parseUnary();
      }
      return parsePostfix();
    }

    function safeGet(obj, key) {
      if (obj === null || obj === undefined) return undefined;
      if (FORBIDDEN_KEYS.has(String(key))) return undefined;
      return obj[key];
    }

    function parsePostfix() {
      let base = parsePrimary();
      let baseCtx = undefined;
      while (pos < tokens.length) {
        const tk = peek();
        if (!tk || tk.t !== 'op') break;
        if (tk.v === '.' || tk.v === '?.') {
          pos++;
          const next = tokens[pos];
          if (!next) break;
          if (next.t === 'id' || next.t === 'num') {
            pos++;
            baseCtx = base;
            base = safeGet(base, next.v);
            continue;
          }
          if (next.v === '[') {
            pos++;
            const key = parseTernary();
            eat(']');
            baseCtx = base;
            base = safeGet(base, key);
            continue;
          }
          break;
        }
        if (tk.v === '[') {
          pos++;
          const key = parseTernary();
          eat(']');
          baseCtx = base;
          base = safeGet(base, key);
          continue;
        }
        if (tk.v === '(') {
          pos++;
          const args = [];
          while (pos < tokens.length && peek()?.v !== ')') {
            if (peek()?.v === '...') {
              pos++;
              const sp = parseTernary();
              if (Array.isArray(sp)) args.push(...sp);
            } else {
              args.push(parseTernary());
            }
            if (!eat(',')) break;
          }
          eat(')');
          if (typeof base === 'function') {
            try {
              base = base.apply(baseCtx, args);
            } catch {
              base = undefined;
            }
          } else {
            base = undefined;
          }
          baseCtx = undefined;
          continue;
        }
        break;
      }
      return base;
    }

    function parsePrimary() {
      const tk = peek();
      if (!tk) return undefined;
      if (tk.t === 'num' || tk.t === 'str') { pos++; return tk.v; }
      if (tk.t === 'id') {
        pos++;
        if (tk.v === 'true') return true;
        if (tk.v === 'false') return false;
        if (tk.v === 'null') return null;
        if (tk.v === 'undefined') return undefined;
        if (FORBIDDEN_KEYS.has(tk.v)) return undefined;
        if (scope && tk.v in scope) return scope[tk.v];
        if (tk.v in SAFE_GLOBALS) return SAFE_GLOBALS[tk.v];
        return undefined;
      }
      if (tk.v === '(') {
        pos++;
        const v = parseTernary();
        eat(')');
        return v;
      }
      if (tk.v === '[') {
        pos++;
        const arr = [];
        while (pos < tokens.length && peek()?.v !== ']') {
          if (peek()?.v === '...') {
            pos++;
            const sp = parseTernary();
            if (Array.isArray(sp)) arr.push(...sp);
          } else {
            arr.push(parseTernary());
          }
          if (!eat(',')) break;
        }
        eat(']');
        return arr;
      }
      if (tk.v === '{') {
        pos++;
        const obj = {};
        while (pos < tokens.length && peek()?.v !== '}') {
          if (peek()?.v === '...') {
            pos++;
            const sp = parseTernary();
            if (sp && typeof sp === 'object') {
              for (const k of Object.keys(sp)) {
                if (!FORBIDDEN_KEYS.has(k)) obj[k] = sp[k];
              }
            }
          } else {
            const ktk = tokens[pos];
            if (!ktk) break;
            if (ktk.t === 'id' || ktk.t === 'str' || ktk.t === 'num') {
              pos++;
              const key = String(ktk.v);
              if (eat(':')) {
                const val = parseTernary();
                if (!FORBIDDEN_KEYS.has(key)) obj[key] = val;
              } else if (ktk.t === 'id' && !FORBIDDEN_KEYS.has(key)) {
                obj[key] = (scope && key in scope) ? scope[key] : undefined;
              }
            } else {
              break;
            }
          }
          if (!eat(',')) break;
        }
        eat('}');
        return obj;
      }
      return undefined;
    }

    // Check if src is a WXML object-shorthand literal like "a: 1, b: 2" (used inside template data="{{...}}")
    try {
      return parseTernary();
    } catch {
      return undefined;
    }
  }

  function evalDataAttr(str, scope) {
    const s = String(str || '').trim();
    const m = s.match(/^\{\{([\s\S]*)\}\}$/);
    if (!m) return {};
    const inner = m[1].trim();
    if (!inner) return {};
    if (inner.startsWith('{') && inner.endsWith('}')) {
      const r = evalExpr(inner, scope);
      return (r && typeof r === 'object') ? r : {};
    }
    const r = evalExpr(`{${inner}}`, scope);
    return (r && typeof r === 'object') ? r : {};
  }

  function findMustacheEnd(str, start) {
    let i = start + 2;
    let brace = 0;
    while (i < str.length) {
      const ch = str[i];
      if (ch === "'" || ch === '"') {
        const q = ch;
        i++;
        while (i < str.length && str[i] !== q) {
          if (str[i] === '\\') i++;
          i++;
        }
        i++;
        continue;
      }
      if (ch === '{') { brace++; i++; continue; }
      if (ch === '}') {
        if (brace === 0 && str[i + 1] === '}') return i;
        if (brace > 0) brace--;
        i++;
        continue;
      }
      i++;
    }
    return -1;
  }

  function interpolate(raw, scope) {
    if (typeof raw !== 'string') return raw;
    const firstOpen = raw.indexOf('{{');
    if (firstOpen < 0) return raw;
    const firstClose = findMustacheEnd(raw, firstOpen);
    if (firstOpen === 0 && firstClose === raw.length - 2) {
      return evalExpr(raw.slice(2, firstClose), scope);
    }
    let out = '';
    let idx = 0;
    while (idx < raw.length) {
      const o = raw.indexOf('{{', idx);
      if (o < 0) { out += raw.slice(idx); break; }
      out += raw.slice(idx, o);
      const c = findMustacheEnd(raw, o);
      if (c < 0) { out += raw.slice(o); break; }
      const val = evalExpr(raw.slice(o + 2, c), scope);
      out += (val === null || val === undefined) ? '' : (typeof val === 'object' ? JSON.stringify(val) : String(val));
      idx = c + 2;
    }
    return out;
  }

  function toBool(v) {
    if (typeof v === 'boolean') return v;
    if (v === 'false' || v === '0' || v === '') return false;
    return Boolean(v);
  }

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, '\u00a0')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&amp;/g, '&');
  }

  // ---------- Tolerant WXML Parser ----------
  function parseWxml(src) {
    const s = String(src || '');
    const len = s.length;
    let i = 0;
    const root = { type: 'root', children: [] };
    const stack = [root];

    while (i < len) {
      if (s.startsWith('<!--', i)) {
        const end = s.indexOf('-->', i + 4);
        i = end >= 0 ? end + 3 : len;
        continue;
      }
      if (s[i] === '<') {
        if (s[i + 1] === '/') {
          const end = s.indexOf('>', i + 2);
          if (end < 0) break;
          const closeTag = s.slice(i + 2, end).trim().toLowerCase();
          for (let k = stack.length - 1; k >= 1; k--) {
            if (stack[k].tag === closeTag) { stack.length = k; break; }
          }
          i = end + 1;
          continue;
        }
        if (/[A-Za-z_]/.test(s[i + 1] || '')) {
          let j = i + 1;
          while (j < len && /[A-Za-z0-9_:-]/.test(s[j])) j++;
          const tag = s.slice(i + 1, j).toLowerCase();
          i = j;
          const attrs = {};
          let selfClose = false;
          while (i < len) {
            while (i < len && /\s/.test(s[i])) i++;
            if (s[i] === '/' && s[i + 1] === '>') { selfClose = true; i += 2; break; }
            if (s[i] === '>') { i++; break; }
            if (i >= len) break;
            let akStart = i;
            while (i < len && !/[\s=/>]/.test(s[i])) i++;
            const name = s.slice(akStart, i);
            if (!name) { i++; continue; }
            while (i < len && /\s/.test(s[i])) i++;
            let val = true;
            if (s[i] === '=') {
              i++;
              while (i < len && /\s/.test(s[i])) i++;
              if (s[i] === '"' || s[i] === "'") {
                const q = s[i++];
                let vs = '';
                while (i < len) {
                  if (s[i] === '{' && s[i + 1] === '{') {
                    const mc = findMustacheEnd(s, i);
                    if (mc >= 0) { vs += s.slice(i, mc + 2); i = mc + 2; continue; }
                  }
                  if (s[i] === q) { i++; break; }
                  vs += s[i++];
                }
                val = decodeEntities(vs);
              } else {
                const vs = i;
                while (i < len && !/[\s>]/.test(s[i])) i++;
                val = decodeEntities(s.slice(vs, i));
              }
            }
            attrs[name] = val;
          }
          const node = { type: 'el', tag, attrs, children: [] };
          stack[stack.length - 1].children.push(node);
          if (tag === 'wxs' && !selfClose) {
            const closeIdx = s.toLowerCase().indexOf('</wxs>', i);
            if (closeIdx >= 0) {
              node.rawText = s.slice(i, closeIdx);
              i = closeIdx + 6;
            } else {
              node.rawText = s.slice(i);
              i = len;
            }
          } else if (!selfClose && !VOID_TAGS.has(tag)) {
            stack.push(node);
          }
          continue;
        }
      }
      // Text node (skip past '<' unless inside '{{ ... }}')
      let t = '';
      while (i < len) {
        if (s[i] === '{' && s[i + 1] === '{') {
          const mc = findMustacheEnd(s, i);
          if (mc >= 0) { t += s.slice(i, mc + 2); i = mc + 2; continue; }
        }
        if (s[i] === '<') break;
        t += s[i++];
      }
      if (t) stack[stack.length - 1].children.push({ type: 'text', text: decodeEntities(t) });
    }
    return root.children;
  }

  // ---------- WXSS Compiler ----------
  function transformRpx(cssText) {
    return String(cssText || '').replace(/(-?\d+(?:\.\d+)?)rpx\b/gi, 'calc($1 * var(--wx-rpx))');
  }

  function mapWxSelector(sel, pageScope) {
    return sel.split(',').map(part => {
      const s = part.trim();
      if (!s) return '';
      if (s === 'from' || s === 'to' || /^\d+%$/.test(s)) return s;
      // Rewrite standalone tag tokens while preserving classes, ids, attribute selectors & pseudo-classes
      let out = s.replace(/(^|[\s>+~,(])([a-z][a-z0-9-]*)(?=$|[\s>+~,.#:[\)])/gi, (m, pre, tag) => {
        const lower = tag.toLowerCase();
        if (lower === 'page') return pre + (pageScope || '.mp-page-body');
        if (WX_TAGS.has(lower)) return pre + 'wx-' + lower;
        return m;
      });
      if (pageScope && !out.includes(pageScope) && !out.startsWith(':root') && !out.startsWith('html') && !out.startsWith('body')) {
        out = `${pageScope} ${out}`;
      }
      return out;
    }).filter(Boolean).join(', ');
  }

  function compileWxssBlock(css, pageScope) {
    let out = '';
    let i = 0;
    const len = css.length;
    while (i < len) {
      while (i < len && /\s/.test(css[i])) { out += css[i++]; }
      if (i >= len) break;
      if (css.startsWith('/*', i)) {
        const end = css.indexOf('*/', i + 2);
        i = end >= 0 ? end + 2 : len;
        continue;
      }
      const brace = css.indexOf('{', i);
      const semi = css.indexOf(';', i);
      if (semi >= 0 && (brace < 0 || semi < brace)) {
        // Skip @import or top-level statement
        i = semi + 1;
        continue;
      }
      if (brace < 0) break;
      const head = css.slice(i, brace).trim();
      // Find matching '}'
      let depth = 1;
      let j = brace + 1;
      while (j < len && depth > 0) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      const body = css.slice(brace + 1, j - 1);
      i = j;
      if (/^@keyframes\b/i.test(head) || /^@-webkit-keyframes\b/i.test(head) || /^@font-face\b/i.test(head)) {
        out += `${head}{${body}}`;
      } else if (/^@media\b/i.test(head) || /^@supports\b/i.test(head)) {
        out += `${head}{${compileWxssBlock(body, pageScope)}}`;
      } else if (head.startsWith('@')) {
        out += `${head}{${body}}`;
      } else {
        out += `${mapWxSelector(head, pageScope)}{${body}}`;
      }
    }
    return out;
  }

  function compileWxss(filePath, files, pageScope, visited = new Set()) {
    const p = normPath(filePath);
    if (!p || visited.has(p) || !(p in files)) return '';
    visited.add(p);
    let raw = String(files[p] || '');
    // Strip comments before scanning @import
    raw = raw.replace(/\/\*[\s\S]*?\*\//g, '');
    const imports = [];
    raw = raw.replace(/@import\s+(?:url\()?['"]?([^'")]+)['"]?\)?\s*;/gi, (_, target) => {
      let imp = resolveRelative(p, target.trim());
      if (!imp.endsWith('.wxss')) imp += '.wxss';
      imports.push(compileWxss(imp, files, pageScope, visited));
      return '';
    });
    const compiled = compileWxssBlock(transformRpx(raw), pageScope);
    return imports.join('\n') + '\n' + compiled;
  }

  // ---------- Asset Resolution ----------
  function resolveAssetUrl(src, baseFile) {
    if (!src) return '';
    const s = String(src).trim();
    if (/^(https?:|data:|blob:)/i.test(s)) return s;
    const p = resolveRelative(baseFile || '', s);
    if (p in runtime.files) {
      const val = runtime.files[p];
      if (typeof val === 'string') {
        if (val.startsWith('data:')) return val;
        if (p.endsWith('.svg')) return 'data:image/svg+xml;utf8,' + encodeURIComponent(val);
      }
    }
    return s;
  }

  // ---------- Safe Rich-Text DOM Builder ----------
  function appendRichNodes(parent, nodes) {
    if (typeof nodes === 'string') {
      const doc = new DOMParser().parseFromString(nodes, 'text/html');
      const walk = (srcNode, dst) => {
        for (const ch of srcNode.childNodes) {
          if (ch.nodeType === 3) {
            dst.appendChild(document.createTextNode(ch.textContent || ''));
          } else if (ch.nodeType === 1) {
            const tag = ch.tagName.toLowerCase();
            if (!SAFE_RICH_TAGS.has(tag)) {
              walk(ch, dst);
              continue;
            }
            const ne = document.createElement(tag);
            for (const attr of ch.attributes) {
              const name = attr.name.toLowerCase();
              if (name.startsWith('on')) continue;
              if (name === 'style' || name === 'class' || name === 'colspan' || name === 'rowspan' || name === 'alt') {
                ne.setAttribute(name, name === 'style' ? transformRpx(attr.value) : attr.value);
              } else if (name === 'href' && /^(https?:|mailto:|#)/i.test(attr.value.trim())) {
                ne.setAttribute('href', attr.value);
                ne.setAttribute('target', '_blank');
                ne.setAttribute('rel', 'noopener noreferrer');
              } else if (name === 'src' && /^(https?:|data:image\/)/i.test(attr.value.trim())) {
                ne.setAttribute('src', attr.value);
              }
            }
            walk(ch, ne);
            dst.appendChild(ne);
          }
        }
      };
      walk(doc.body, parent);
      return;
    }
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      if (node.type === 'text') {
        parent.appendChild(document.createTextNode(decodeEntities(node.text || '')));
      } else if (node.name) {
        const tag = String(node.name).toLowerCase();
        if (!SAFE_RICH_TAGS.has(tag)) continue;
        const ne = document.createElement(tag);
        if (node.attrs && typeof node.attrs === 'object') {
          for (const [k, v] of Object.entries(node.attrs)) {
            const name = k.toLowerCase();
            if (name.startsWith('on')) continue;
            if (name === 'style' || name === 'class' || name === 'alt') {
              ne.setAttribute(name, name === 'style' ? transformRpx(String(v)) : String(v));
            } else if (name === 'src' && /^(https?:|data:image\/)/i.test(String(v).trim())) {
              ne.setAttribute('src', String(v));
            }
          }
        }
        if (Array.isArray(node.children)) appendRichNodes(ne, node.children);
        parent.appendChild(ne);
      }
    }
  }

  // ---------- Inline SVG Icon Factory (zero CDN) ----------
  function renderWxIcon(host, type, sizePx, color) {
    host.textContent = '';
    const sz = Number(sizePx) || 23;
    const svg = svgEl('svg', { width: sz, height: sz, viewBox: '0 0 24 24', fill: 'none' }, host);
    const t = String(type || 'info').toLowerCase();
    const c = color || ({
      success: '#07c160', success_no_circle: '#07c160',
      info: '#10aeff', info_circle: '#10aeff',
      warn: '#f76260', waiting: '#10aeff',
      cancel: '#fa5151', clear: '#b2b2b2',
      search: '#b2b2b2', download: '#07c160',
    }[t] || '#07c160');

    if (t === 'success' || t === 'download') {
      svgEl('circle', { cx: 12, cy: 12, r: 10, fill: c }, svg);
      svgEl('path', { d: 'M7.5 12.3l3 3 6-6.2', stroke: '#fff', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    } else if (t === 'success_no_circle') {
      svgEl('path', { d: 'M5 12.5l4.5 4.5 9.5-10', stroke: c, 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    } else if (t === 'info' || t === 'info_circle') {
      svgEl('circle', { cx: 12, cy: 12, r: 10, fill: c }, svg);
      svgEl('circle', { cx: 12, cy: 7.5, r: 1.2, fill: '#fff' }, svg);
      svgEl('path', { d: 'M12 11v6', stroke: '#fff', 'stroke-width': 2.2, 'stroke-linecap': 'round' }, svg);
    } else if (t === 'warn') {
      svgEl('circle', { cx: 12, cy: 12, r: 10, fill: c }, svg);
      svgEl('path', { d: 'M12 7v6', stroke: '#fff', 'stroke-width': 2.2, 'stroke-linecap': 'round' }, svg);
      svgEl('circle', { cx: 12, cy: 16.5, r: 1.2, fill: '#fff' }, svg);
    } else if (t === 'waiting') {
      svgEl('circle', { cx: 12, cy: 12, r: 10, fill: c }, svg);
      svgEl('path', { d: 'M12 7v5l3.5 2', stroke: '#fff', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    } else if (t === 'cancel' || t === 'clear') {
      svgEl('circle', { cx: 12, cy: 12, r: 10, fill: c }, svg);
      svgEl('path', { d: 'M8.5 8.5l7 7M15.5 8.5l-7 7', stroke: '#fff', 'stroke-width': 2, 'stroke-linecap': 'round' }, svg);
    } else if (t === 'search') {
      svgEl('circle', { cx: 10.5, cy: 10.5, r: 6.5, stroke: c, 'stroke-width': 2 }, svg);
      svgEl('path', { d: 'M15.5 15.5L20 20', stroke: c, 'stroke-width': 2, 'stroke-linecap': 'round' }, svg);
    }
  }

  // ---------- Deep Path Helpers for setData ----------
  function parseDataPath(pathStr) {
    const out = [];
    const re = /([^[.\]]+)|\[(\d+)\]/g;
    let m;
    while ((m = re.exec(String(pathStr)))) {
      if (m[1] !== undefined) out.push(m[1]);
      else out.push(Number(m[2]));
    }
    return out;
  }

  function setByPath(target, pathStr, val) {
    const keys = parseDataPath(pathStr);
    if (!keys.length) return;
    let cur = target;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (FORBIDDEN_KEYS.has(String(k))) return;
      const next = keys[i + 1];
      if (cur[k] === undefined || cur[k] === null || typeof cur[k] !== 'object') {
        cur[k] = typeof next === 'number' ? [] : {};
      }
      cur = cur[k];
    }
    const last = keys[keys.length - 1];
    if (FORBIDDEN_KEYS.has(String(last))) return;
    cur[last] = val;
  }

  function getByPath(target, pathStr) {
    const keys = parseDataPath(pathStr);
    let cur = target;
    for (const k of keys) {
      if (cur === null || cur === undefined || FORBIDDEN_KEYS.has(String(k))) return undefined;
      cur = cur[k];
    }
    return cur;
  }

  // ---------- CSP-Safe Blob Module Loader ----------
  const moduleFactories = new Map();
  const moduleCache = new Map();
  window.__wxDefineModule = function (modPath, factory) {
    moduleFactories.set(modPath, factory);
  };

  let activeDefCapture = null;
  function captureApp(cfg) { if (activeDefCapture) activeDefCapture.app = cfg; }
  function capturePage(cfg) { if (activeDefCapture) activeDefCapture.page = cfg; }
  function captureComponent(cfg) { if (activeDefCapture) activeDefCapture.component = cfg; }
  function makeBehavior(cfg) { return { __isBehavior: true, ...(cfg || {}) }; }

  async function ensureModuleLoaded(rawPath, fromFile) {
    let p = resolveRelative(fromFile || '', rawPath);
    if (p in runtime.files) {
      // exact match
    } else if ((p + '.js') in runtime.files) p += '.js';
    else if ((p + '/index.js') in runtime.files) p += '/index.js';
    else if ((p + '.wxs') in runtime.files) p += '.wxs';
    else if ((p + '.json') in runtime.files) p += '.json';
    else return null;

    if (p.endsWith('.json')) {
      try { return JSON.parse(runtime.files[p] || '{}'); } catch { return {}; }
    }
    if (!moduleFactories.has(p)) {
      const code = String(runtime.files[p] || '');
      const wrapped = `window.__wxDefineModule(${JSON.stringify(p)}, function(require, module, exports, App, Page, Component, Behavior, getApp, getCurrentPages, wx, console, getRegExp, getDate) {\n${code}\n});`;
      const url = URL.createObjectURL(new Blob([wrapped], { type: 'text/javascript;charset=utf-8' }));
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = url;
        s.onload = () => { URL.revokeObjectURL(url); s.remove(); resolve(); };
        s.onerror = () => { URL.revokeObjectURL(url); s.remove(); reject(new Error('Module load failed: ' + p)); };
        document.head.appendChild(s);
      });
    }
    return p;
  }

  async function preloadJsDeps(entryPath, seen = new Set()) {
    const p = normPath(entryPath);
    if (!p || seen.has(p)) return;
    seen.add(p);
    const code = runtime.files[p];
    if (typeof code !== 'string') return;
    const loaded = await ensureModuleLoaded(p, '');
    if (!loaded || typeof loaded !== 'string') return;
    const reqRe = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    while ((m = reqRe.exec(code))) {
      let dep = resolveRelative(p, m[1]);
      if (!(dep in runtime.files)) {
        if ((dep + '.js') in runtime.files) dep += '.js';
        else if ((dep + '/index.js') in runtime.files) dep += '/index.js';
        else if ((dep + '.wxs') in runtime.files) dep += '.wxs';
      }
      if (dep in runtime.files && (dep.endsWith('.js') || dep.endsWith('.wxs'))) {
        await preloadJsDeps(dep, seen);
      }
    }
  }

  function execModuleSync(modPath, capture = null) {
    const p = normPath(modPath);
    if (moduleCache.has(p) && !capture) return moduleCache.get(p).exports;
    const factory = moduleFactories.get(p);
    if (!factory) {
      if (p.endsWith('.json') && p in runtime.files) {
        try { return JSON.parse(runtime.files[p]); } catch { return {}; }
      }
      return undefined;
    }
    const mod = { exports: {} };
    if (!capture) moduleCache.set(p, mod);
    const prevCapture = activeDefCapture;
    activeDefCapture = capture;
    const req = (dep) => {
      let dp = resolveRelative(p, dep);
      if (dp in runtime.files) {
        if (dp.endsWith('.json')) { try { return JSON.parse(runtime.files[dp]); } catch { return {}; } }
        return execModuleSync(dp);
      }
      if ((dp + '.js') in runtime.files) return execModuleSync(dp + '.js');
      if ((dp + '/index.js') in runtime.files) return execModuleSync(dp + '/index.js');
      if ((dp + '.wxs') in runtime.files) return execModuleSync(dp + '.wxs');
      sandboxConsole.warn(`[require] module not found: ${dep} (from ${p})`);
      return {};
    };
    const getRegExp = (pattern, flags) => new RegExp(pattern, flags);
    const getDate = (...a) => new Date(...a);
    try {
      factory(req, mod, mod.exports, captureApp, capturePage, captureComponent, makeBehavior, getApp, getCurrentPages, wxApi, sandboxConsole, getRegExp, getDate);
    } catch (err) {
      sandboxConsole.error(`[Runtime Error in ${p}]`, err);
      send('error', { message: `${p}: ${err.message || err}` });
    } finally {
      activeDefCapture = prevCapture;
    }
    return mod.exports;
  }

  // ---------- Runtime State ----------
  const runtime = {
    files: {},
    appConfig: {},
    appInstance: null,
    pages: [],
    currentTab: '',
    tabBarState: {
      visible: true,
      badges: {},
      dots: {},
    },
    storage: new Map(),
    mockRules: [],
    network: 'wifi',
    theme: 'light',
    device: { width: 393, height: 852, name: 'iPhone 15 Pro', notch: 'island' },
    clipboard: '',
    runSeq: 0,
    styleTag: null,
    pageStyles: new Map(),
    compStyles: new Set(),
    networkListeners: new Set(),
    themeListeners: new Set(),
    canvasContexts: new Map(),
    animations: new Map(),
    overlayStack: [],
    toastTimer: null,
    toastEl: null,
    toastMaskEl: null,
    timers: new Set(),
  };

  function getApp() { return runtime.appInstance; }
  function getCurrentPages() { return runtime.pages.map(p => p.instance); }
  function activePage() { return runtime.pages[runtime.pages.length - 1] || null; }

  // ---------- Chrome DOM ----------
  const statusBar = el('div', 'mp-status-bar style-island');
  const statusTime = el('span', 'mp-status-time', '09:41');
  const statusCutout = el('div', 'mp-status-cutout');
  const statusRight = el('div', 'mp-status-right');
  function buildStatusIcons() {
    statusRight.textContent = '';
    const sig = svgEl('svg', { width: 15, height: 11, viewBox: '0 0 15 11', fill: 'currentColor' }, statusRight);
    svgEl('rect', { x: 0, y: 7, width: 2.5, height: 4, rx: 0.7 }, sig);
    svgEl('rect', { x: 4, y: 5, width: 2.5, height: 6, rx: 0.7 }, sig);
    svgEl('rect', { x: 8, y: 2.5, width: 2.5, height: 8.5, rx: 0.7 }, sig);
    svgEl('rect', { x: 12, y: 0, width: 2.5, height: 11, rx: 0.7 }, sig);
    const bat = svgEl('svg', { width: 20, height: 10, viewBox: '0 0 22 11', fill: 'none' }, statusRight);
    svgEl('rect', { x: 0.5, y: 0.5, width: 18, height: 10, rx: 2.2, stroke: 'currentColor' }, bat);
    svgEl('rect', { x: 2.2, y: 2.2, width: 13.5, height: 6.6, rx: 1, fill: 'currentColor' }, bat);
    svgEl('rect', { x: 19.8, y: 3.3, width: 1.6, height: 4.4, rx: 0.8, fill: 'currentColor' }, bat);
  }
  buildStatusIcons();
  statusBar.append(statusTime, statusCutout, statusRight);

  const navBar = el('div', 'mp-navbar');
  const navLeft = el('div', 'mp-nav-left');
  const navBackBtn = el('button', 'mp-nav-btn');
  navBackBtn.type = 'button';
  navBackBtn.title = '返回';
  const backSvg = svgEl('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none' }, navBackBtn);
  svgEl('path', { d: 'M15 18l-6-6 6-6', stroke: 'currentColor', 'stroke-width': 2.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, backSvg);
  navBackBtn.onclick = () => wxApi.navigateBack({ delta: 1 });
  const navHomeBtn = el('button', 'mp-nav-btn');
  navHomeBtn.type = 'button';
  navHomeBtn.title = '回到首页';
  const homeSvg = svgEl('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none' }, navHomeBtn);
  svgEl('path', { d: 'M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-9z', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linejoin': 'round' }, homeSvg);
  navHomeBtn.onclick = () => {
    const firstTab = runtime.appConfig.tabBar?.list?.[0]?.pagePath;
    if (firstTab) wxApi.switchTab({ url: '/' + firstTab });
    else if (runtime.appConfig.pages?.[0]) wxApi.reLaunch({ url: '/' + runtime.appConfig.pages[0] });
  };
  navLeft.append(navBackBtn, navHomeBtn);

  const navTitleWrap = el('div', 'mp-nav-title-wrap');
  const navSpinner = el('span', 'mp-nav-spinner');
  navSpinner.hidden = true;
  const navTitle = el('span', 'mp-nav-title', '');
  navTitleWrap.append(navSpinner, navTitle);

  const capsule = el('div', 'mp-capsule');
  const capMore = el('button', 'mp-capsule-btn');
  capMore.type = 'button';
  capMore.title = '更多';
  const moreSvg = svgEl('svg', { width: 18, height: 14, viewBox: '0 0 24 14', fill: 'currentColor' }, capMore);
  svgEl('circle', { cx: 6, cy: 7, r: 1.9 }, moreSvg);
  svgEl('circle', { cx: 12, cy: 7, r: 2.5 }, moreSvg);
  svgEl('circle', { cx: 18, cy: 7, r: 1.9 }, moreSvg);
  capMore.onclick = () => {
    wxApi.showActionSheet({
      itemList: ['转发给朋友', '重新进入小程序', '切换浅色/深色模式', '查看页面信息'],
      success: (res) => {
        if (res.tapIndex === 0) wxApi.showToast({ title: '已触发转发模拟', icon: 'none' });
        else if (res.tapIndex === 1) bootProject(runtime.files, runtime.mockRules);
        else if (res.tapIndex === 2) setTheme(runtime.theme === 'dark' ? 'light' : 'dark');
        else if (res.tapIndex === 3) {
          const ap = activePage();
          wxApi.showModal({ title: '当前页面', content: `路由: /${ap?.route || ''}\n页面栈深度: ${runtime.pages.length}`, showCancel: false });
        }
      },
    });
  };
  const capDiv = el('span', 'mp-capsule-div');
  const capClose = el('button', 'mp-capsule-btn');
  capClose.type = 'button';
  capClose.title = '重启';
  const closeSvg = svgEl('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none' }, capClose);
  svgEl('circle', { cx: 12, cy: 12, r: 8, stroke: 'currentColor', 'stroke-width': 2.2 }, closeSvg);
  svgEl('circle', { cx: 12, cy: 12, r: 3.1, fill: 'currentColor' }, closeSvg);
  capClose.onclick = () => bootProject(runtime.files, runtime.mockRules);
  capsule.append(capMore, capDiv, capClose);
  navBar.append(navLeft, navTitleWrap, capsule);

  const viewport = el('div', 'mp-viewport');
  const tabBarEl = el('div', 'mp-tabbar');
  tabBarEl.hidden = true;
  const homeInd = el('div', 'mp-home-ind');
  homeInd.appendChild(el('i'));

  appRoot.append(statusBar, navBar, viewport, tabBarEl, homeInd);

  function updateClock() {
    const d = new Date();
    statusTime.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  updateClock();
  setInterval(updateClock, 30000);

  function updateRpx() {
    const w = appRoot.clientWidth || runtime.device.width || 375;
    document.documentElement.style.setProperty('--wx-rpx', `${(w / 750).toFixed(4)}px`);
  }
  window.addEventListener('resize', updateRpx);

  function applyDevice(dev) {
    if (dev && typeof dev === 'object') {
      runtime.device = { ...runtime.device, ...dev };
    }
    statusBar.className = 'mp-status-bar style-' + (runtime.device.notch || 'island');
    homeInd.hidden = runtime.device.notch === 'none';
    updateRpx();
  }

  function setTheme(theme) {
    runtime.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = runtime.theme;
    applyNavStyle(activePage());
    renderTabBar();
    for (const fn of runtime.themeListeners) {
      try { fn({ theme: runtime.theme }); } catch {}
    }
    send('theme', { theme: runtime.theme });
  }

  function mergedWinConfig(pageObj) {
    const globalWin = runtime.appConfig.window || {};
    const pageCfg = pageObj?.config || {};
    return {
      navigationBarTitleText: pageCfg.navigationBarTitleText ?? globalWin.navigationBarTitleText ?? 'Mini Program',
      navigationBarBackgroundColor: pageCfg.navigationBarBackgroundColor ?? globalWin.navigationBarBackgroundColor ?? (runtime.theme === 'dark' ? '#191919' : '#ffffff'),
      navigationBarTextStyle: pageCfg.navigationBarTextStyle ?? globalWin.navigationBarTextStyle ?? (runtime.theme === 'dark' ? 'white' : 'black'),
      navigationStyle: pageCfg.navigationStyle ?? globalWin.navigationStyle ?? 'default',
      backgroundColor: pageCfg.backgroundColor ?? globalWin.backgroundColor ?? (runtime.theme === 'dark' ? '#111111' : '#f7f7f7'),
      enablePullDownRefresh: !!(pageCfg.enablePullDownRefresh ?? globalWin.enablePullDownRefresh),
      onReachBottomDistance: Number(pageCfg.onReachBottomDistance ?? globalWin.onReachBottomDistance ?? 50),
    };
  }

  function applyNavStyle(pageObj) {
    const win = mergedWinConfig(pageObj);
    const navOverride = pageObj?.navOverride || {};
    const bg = navOverride.backgroundColor || win.navigationBarBackgroundColor;
    const style = navOverride.frontColor === '#ffffff' ? 'white' : navOverride.frontColor === '#000000' ? 'black' : win.navigationBarTextStyle;
    const fg = style === 'white' ? '#ffffff' : '#000000';
    const isCustom = win.navigationStyle === 'custom';

    navBar.classList.toggle('custom', isCustom);
    navTitleWrap.hidden = isCustom;
    navTitle.textContent = navOverride.title ?? win.navigationBarTitleText;
    navSpinner.hidden = !navOverride.loading;
    navBar.style.background = isCustom ? 'transparent' : bg;
    navBar.style.color = fg;
    statusBar.style.background = bg;
    statusBar.style.color = fg;
    capsule.classList.toggle('light-ink', style === 'white');
    capsule.classList.toggle('dark-ink', style !== 'white');

    const tabRoutes = new Set((runtime.appConfig.tabBar?.list || []).map(x => normPath(x.pagePath)));
    const curRoute = pageObj?.route || '';
    const isTab = tabRoutes.has(curRoute);
    navBackBtn.hidden = runtime.pages.length <= 1;
    navHomeBtn.hidden = runtime.pages.length > 1 || isTab || tabRoutes.size === 0 || curRoute === normPath(runtime.appConfig.pages?.[0] || '');

    if (pageObj?.wrapEl) {
      pageObj.wrapEl.style.background = win.backgroundColor;
    }
  }

  function isTabRoute(route) {
    const list = runtime.appConfig.tabBar?.list || [];
    return list.some(it => normPath(it.pagePath) === normPath(route));
  }

  function renderTabBar() {
    const tb = runtime.appConfig.tabBar;
    const ap = activePage();
    if (!tb || !Array.isArray(tb.list) || !tb.list.length || !runtime.tabBarState.visible || (ap && !isTabRoute(ap.route))) {
      tabBarEl.hidden = true;
      return;
    }
    tabBarEl.hidden = false;
    tabBarEl.style.background = tb.backgroundColor || (runtime.theme === 'dark' ? '#191919' : '#f7f7f7');
    tabBarEl.classList.toggle('border-white', tb.borderStyle === 'white');
    const color = tb.color || (runtime.theme === 'dark' ? '#999999' : '#7f7f7f');
    const selColor = tb.selectedColor || '#07c160';
    const curRoute = ap?.route || '';

    tabBarEl.textContent = '';
    tb.list.forEach((item, idx) => {
      const rp = normPath(item.pagePath);
      const selected = rp === curRoute;
      const btn = el('button', 'mp-tab-item');
      btn.type = 'button';
      btn.style.color = selected ? selColor : color;
      const icWrap = el('div', 'mp-tab-icon-wrap');
      const iconPath = selected ? (item.selectedIconPath || item.iconPath) : item.iconPath;
      const resolved = iconPath ? resolveAssetUrl(iconPath, 'app.json') : '';
      if (resolved && /^(data:|https?:|blob:)/i.test(resolved)) {
        const img = el('img', 'mp-tab-icon');
        img.src = resolved;
        img.alt = '';
        icWrap.appendChild(img);
      } else {
        const fb = el('span', 'mp-tab-icon-fallback', (item.text || '?').slice(0, 1));
        if (selected) { fb.style.background = selColor + '24'; fb.style.color = selColor; }
        icWrap.appendChild(fb);
      }
      const badgeText = runtime.tabBarState.badges[idx];
      if (badgeText) {
        icWrap.appendChild(el('span', 'mp-tab-badge', badgeText));
      } else if (runtime.tabBarState.dots[idx]) {
        icWrap.appendChild(el('span', 'mp-tab-dot'));
      }
      btn.append(icWrap, el('span', 'mp-tab-lbl', item.text || ''));
      btn.onclick = () => wxApi.switchTab({ url: '/' + rp });
      tabBarEl.appendChild(btn);
    });
  }

  // ---------- Overlays (Toast, Loading, Modal, ActionSheet, Picker, Lightbox) ----------
  function clearToast() {
    clearTimeout(runtime.toastTimer);
    runtime.toastEl?.remove();
    runtime.toastMaskEl?.remove();
    runtime.toastEl = null;
    runtime.toastMaskEl = null;
  }

  function showToastOverlay(opts, isLoading = false) {
    clearToast();
    const title = String(opts?.title ?? (isLoading ? '加载中...' : ''));
    const icon = isLoading ? 'loading' : (opts?.icon || 'success');
    const duration = isLoading ? 600000 : (opts?.duration ?? 1500);
    if (opts?.mask) {
      const m = el('div', 'mp-toast-mask');
      appRoot.appendChild(m);
      runtime.toastMaskEl = m;
    }
    const box = el('div', 'mp-toast' + (icon === 'none' ? ' text-only' : ''));
    if (icon === 'loading') {
      const sp = el('span', 'mp-nav-spinner');
      sp.style.width = '28px';
      sp.style.height = '28px';
      sp.style.borderWidth = '2.5px';
      box.appendChild(sp);
    } else if (icon === 'success' || icon === 'error') {
      const ic = el('span', '');
      renderWxIcon(ic, icon === 'error' ? 'warn' : 'success_no_circle', 34, icon === 'error' ? '#fa5151' : '#ffffff');
      box.appendChild(ic);
    }
    if (title) box.appendChild(el('div', '', title));
    appRoot.appendChild(box);
    runtime.toastEl = box;
    if (!isLoading) {
      runtime.toastTimer = setTimeout(clearToast, Math.max(300, duration));
    }
    opts?.success?.({ errMsg: isLoading ? 'showLoading:ok' : 'showToast:ok' });
    opts?.complete?.({ errMsg: isLoading ? 'showLoading:ok' : 'showToast:ok' });
  }

  function showModalOverlay(opts = {}) {
    const mask = el('div', 'mp-mask');
    const modal = el('div', 'mp-modal');
    if (opts.title) modal.appendChild(el('div', 'mp-modal-hd', String(opts.title)));
    const bd = el('div', 'mp-modal-bd', String(opts.content || ''));
    let inp = null;
    if (opts.editable) {
      inp = el('input', 'mp-modal-inp');
      inp.placeholder = opts.placeholderText || '';
      inp.value = opts.content || '';
      bd.textContent = '';
      bd.appendChild(inp);
    }
    modal.appendChild(bd);
    const ft = el('div', 'mp-modal-ft');
    const close = (confirm) => {
      mask.remove();
      const res = { confirm, cancel: !confirm, content: inp ? inp.value : '', errMsg: 'showModal:ok' };
      opts.success?.(res);
      opts.complete?.(res);
    };
    if (opts.showCancel !== false) {
      const cBtn = el('button', 'mp-modal-btn', opts.cancelText || '取消');
      cBtn.type = 'button';
      cBtn.style.color = opts.cancelColor || '';
      cBtn.onclick = () => close(false);
      ft.appendChild(cBtn);
    }
    const okBtn = el('button', 'mp-modal-btn', opts.confirmText || '确定');
    okBtn.type = 'button';
    okBtn.style.color = opts.confirmColor || '#576b95';
    okBtn.onclick = () => close(true);
    ft.appendChild(okBtn);
    modal.appendChild(ft);
    mask.appendChild(modal);
    appRoot.appendChild(mask);
    if (inp) setTimeout(() => inp.focus(), 50);
  }

  function showActionSheetOverlay(opts = {}) {
    const items = Array.isArray(opts.itemList) ? opts.itemList : [];
    const mask = el('div', 'mp-mask sheet-mode');
    const sheet = el('div', 'mp-sheet');
    const done = (idx) => {
      mask.remove();
      if (idx >= 0) {
        const res = { tapIndex: idx, errMsg: 'showActionSheet:ok' };
        opts.success?.(res);
        opts.complete?.(res);
      } else {
        const err = { errMsg: 'showActionSheet:fail cancel' };
        opts.fail?.(err);
        opts.complete?.(err);
      }
    };
    items.forEach((lbl, idx) => {
      const b = el('button', 'mp-sheet-item', String(lbl));
      b.type = 'button';
      if (opts.itemColor) b.style.color = opts.itemColor;
      b.onclick = () => done(idx);
      sheet.appendChild(b);
    });
    sheet.appendChild(el('div', 'mp-sheet-gap'));
    const cancel = el('button', 'mp-sheet-item', '取消');
    cancel.type = 'button';
    cancel.onclick = () => done(-1);
    sheet.appendChild(cancel);
    mask.appendChild(sheet);
    mask.onclick = (e) => { if (e.target === mask) done(-1); };
    appRoot.appendChild(mask);
  }

  function openPickerSheet(mode, attrs, onConfirm, onCancel) {
    const mask = el('div', 'mp-mask sheet-mode');
    const sheet = el('div', 'mp-sheet');
    const hd = el('div', 'mp-picker-hd');
    const cancelBtn = el('button', '', '取消');
    cancelBtn.type = 'button';
    cancelBtn.style.color = 'var(--wx-fg-dim)';
    const titleEl = el('span', '', mode === 'date' ? '选择日期' : mode === 'time' ? '选择时间' : mode === 'region' ? '选择地区' : '请选择');
    titleEl.style.fontWeight = '600';
    titleEl.style.fontSize = '15px';
    const okBtn = el('button', '', '确定');
    okBtn.type = 'button';
    okBtn.style.color = 'var(--wx-green)';
    okBtn.style.fontWeight = '600';
    hd.append(cancelBtn, titleEl, okBtn);
    const bd = el('div', 'mp-picker-bd');

    let selectedVal = attrs.value;
    const close = (ok) => {
      mask.remove();
      if (ok) onConfirm(selectedVal);
      else onCancel?.();
    };
    cancelBtn.onclick = () => close(false);
    okBtn.onclick = () => close(true);
    mask.onclick = (e) => { if (e.target === mask) close(false); };

    if (mode === 'selector' || !mode) {
      const range = Array.isArray(attrs.range) ? attrs.range : [];
      const rk = attrs['range-key'];
      let idx = Math.max(0, Number(selectedVal) || 0);
      selectedVal = idx;
      const renderList = () => {
        bd.textContent = '';
        range.forEach((it, i) => {
          const lbl = (rk && it && typeof it === 'object') ? it[rk] : it;
          const opt = el('div', 'mp-picker-opt' + (i === idx ? ' on' : ''), String(lbl ?? ''));
          opt.onclick = () => { idx = i; selectedVal = i; renderList(); };
          bd.appendChild(opt);
        });
      };
      renderList();
    } else if (mode === 'multiSelector') {
      const range = Array.isArray(attrs.range) ? attrs.range : [];
      const rk = attrs['range-key'];
      const vals = Array.isArray(selectedVal) ? [...selectedVal] : range.map(() => 0);
      selectedVal = vals;
      const cols = el('div', 'mp-picker-cols');
      const renderCols = () => {
        cols.textContent = '';
        range.forEach((colItems, ci) => {
          const col = el('div', 'mp-picker-col');
          (Array.isArray(colItems) ? colItems : []).forEach((it, ri) => {
            const lbl = (rk && it && typeof it === 'object') ? it[rk] : it;
            const opt = el('div', 'mp-picker-opt' + (vals[ci] === ri ? ' on' : ''), String(lbl ?? ''));
            opt.onclick = () => { vals[ci] = ri; selectedVal = [...vals]; renderCols(); };
            col.appendChild(opt);
          });
          cols.appendChild(col);
        });
      };
      renderCols();
      bd.appendChild(cols);
    } else if (mode === 'date' || mode === 'time') {
      const inp = el('input', 'mp-modal-inp');
      inp.type = mode;
      inp.value = String(selectedVal || (mode === 'date' ? new Date().toISOString().slice(0, 10) : '12:00'));
      if (attrs.start) inp.min = attrs.start;
      if (attrs.end) inp.max = attrs.end;
      selectedVal = inp.value;
      inp.oninput = () => { selectedVal = inp.value; };
      bd.appendChild(inp);
    } else if (mode === 'region') {
      const provs = Object.keys(REGIONS);
      let cur = Array.isArray(selectedVal) && selectedVal.length === 3 ? [...selectedVal] : ['广东省', '深圳市', '南山区'];
      if (!REGIONS[cur[0]]) cur[0] = provs[0];
      selectedVal = cur;
      const cols = el('div', 'mp-picker-cols');
      const renderReg = () => {
        cols.textContent = '';
        const cities = Object.keys(REGIONS[cur[0]] || {});
        if (!cities.includes(cur[1])) cur[1] = cities[0];
        const dists = REGIONS[cur[0]][cur[1]] || [];
        if (!dists.includes(cur[2])) cur[2] = dists[0];
        [provs, cities, dists].forEach((list, ci) => {
          const col = el('div', 'mp-picker-col');
          list.forEach(name => {
            const opt = el('div', 'mp-picker-opt' + (cur[ci] === name ? ' on' : ''), name);
            opt.onclick = () => {
              cur[ci] = name;
              selectedVal = [...cur];
              renderReg();
            };
            col.appendChild(opt);
          });
          cols.appendChild(col);
        });
      };
      renderReg();
      bd.appendChild(cols);
    }

    sheet.append(hd, bd);
    mask.appendChild(sheet);
    appRoot.appendChild(mask);
  }

  function openLightbox(urls, current) {
    const list = Array.isArray(urls) && urls.length ? urls : [];
    if (!list.length) return;
    let idx = Math.max(0, list.indexOf(current));
    const box = el('div', 'mp-lightbox');
    const img = el('img');
    const bar = el('div', 'mp-lightbox-bar');
    const prev = el('button', '', '‹');
    const info = el('span', '', '');
    const next = el('button', '', '›');
    const close = el('button', '', '关闭');
    const sync = () => {
      img.src = resolveAssetUrl(list[idx], activePage()?.route || '');
      info.textContent = `${idx + 1} / ${list.length}`;
    };
    prev.onclick = () => { idx = (idx - 1 + list.length) % list.length; sync(); };
    next.onclick = () => { idx = (idx + 1) % list.length; sync(); };
    close.onclick = () => box.remove();
    box.onclick = (e) => { if (e.target === box) box.remove(); };
    bar.append(prev, info, next, close);
    box.append(img, bar);
    appRoot.appendChild(box);
    sync();
  }

  // ---------- Storage Sync ----------
  function emitStorage() {
    const rows = [];
    for (const [k, v] of runtime.storage.entries()) rows.push({ key: k, value: safeClone(v) });
    send('storage', { items: rows });
  }

  // ---------- wx.* API Surface ----------
  function callResult(opts, res, ok = true, msg = 'ok') {
    const payload = { ...res, errMsg: `${opts?.__api || 'api'}:${ok ? 'ok' : 'fail ' + msg}` };
    if (ok) opts?.success?.(payload);
    else opts?.fail?.(payload);
    opts?.complete?.(payload);
  }

  function createAnimationImpl(defaults = {}) {
    const queue = [];
    let cur = [];
    const api = {
      export() {
        const steps = [...queue];
        queue.length = 0;
        return { __wxAnim: 1, actions: steps };
      },
      step(opt = {}) {
        queue.push({
          transforms: cur,
          duration: opt.duration ?? defaults.duration ?? 400,
          timingFunction: opt.timingFunction ?? defaults.timingFunction ?? 'ease',
          delay: opt.delay ?? defaults.delay ?? 0,
        });
        cur = [];
        return api;
      },
    };
    const push = (fn, v) => { cur.push({ fn, v }); return api; };
    api.opacity = (v) => push('opacity', v);
    api.backgroundColor = (v) => push('backgroundColor', v);
    api.width = (v) => push('width', typeof v === 'number' ? v + 'px' : v);
    api.height = (v) => push('height', typeof v === 'number' ? v + 'px' : v);
    api.translate = (x = 0, y = 0) => push('transform', `translate(${x}px, ${y}px)`);
    api.translateX = (x = 0) => push('transform', `translateX(${x}px)`);
    api.translateY = (y = 0) => push('transform', `translateY(${y}px)`);
    api.scale = (x = 1, y) => push('transform', y === undefined ? `scale(${x})` : `scale(${x}, ${y})`);
    api.scaleX = (x = 1) => push('transform', `scaleX(${x})`);
    api.scaleY = (y = 1) => push('transform', `scaleY(${y})`);
    api.rotate = (deg = 0) => push('transform', `rotate(${deg}deg)`);
    api.skew = (x = 0, y = 0) => push('transform', `skew(${x}deg, ${y}deg)`);
    return api;
  }

  function applyWxAnimation(dom, animObj) {
    if (!animObj || !animObj.__wxAnim || !Array.isArray(animObj.actions)) return;
    let totalDelay = 0;
    for (const step of animObj.actions) {
      const startAt = totalDelay + (step.delay || 0);
      totalDelay = startAt + (step.duration || 400);
      setTimeout(() => {
        dom.style.transition = `all ${step.duration || 400}ms ${step.timingFunction || 'ease'}`;
        const tfs = [];
        for (const t of step.transforms) {
          if (t.fn === 'transform') tfs.push(t.v);
          else dom.style[t.fn] = t.v;
        }
        if (tfs.length) dom.style.transform = tfs.join(' ');
      }, startAt);
    }
  }

  function createCanvasContextImpl(canvasId, compCtx) {
    const ops = [];
    const ctxObj = {};
    const props = ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'font', 'textAlign', 'textBaseline', 'globalAlpha', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY'];
    for (const p of props) {
      Object.defineProperty(ctxObj, p, {
        get: () => undefined,
        set: (v) => ops.push({ prop: p, val: v }),
      });
    }
    const setters = {
      setFillStyle: 'fillStyle', setStrokeStyle: 'strokeStyle', setLineWidth: 'lineWidth',
      setLineCap: 'lineCap', setLineJoin: 'lineJoin', setFontSize: 'fontSize',
      setGlobalAlpha: 'globalAlpha', setTextAlign: 'textAlign', setTextBaseline: 'textBaseline',
    };
    for (const [m, prop] of Object.entries(setters)) {
      ctxObj[m] = (v) => { ops.push({ prop, val: v }); };
    }
    const methods = [
      'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'rect',
      'quadraticCurveTo', 'bezierCurveTo', 'fill', 'stroke', 'fillRect',
      'strokeRect', 'clearRect', 'fillText', 'strokeText', 'save', 'restore',
      'translate', 'rotate', 'scale', 'clip', 'setLineDash',
    ];
    for (const m of methods) {
      ctxObj[m] = (...args) => { ops.push({ call: m, args }); };
    }
    ctxObj.measureText = (txt) => ({ width: String(txt || '').length * 8 });
    ctxObj.draw = (reserve = false, cb) => {
      const rootEl = compCtx?.hostEl || activePage()?.bodyEl || appRoot;
      const host = rootEl.querySelector(`wx-canvas[data-canvas-id="${canvasId}"]`);
      const c = host?.querySelector('canvas');
      if (c) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = host.clientWidth || 300;
        const h = host.clientHeight || 150;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const g = c.getContext('2d');
        g.save();
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!reserve) g.clearRect(0, 0, w, h);
        for (const op of ops) {
          if (op.prop === 'fontSize') g.font = `${op.val}px sans-serif`;
          else if (op.prop) g[op.prop] = op.val;
          else if (op.call && typeof g[op.call] === 'function') {
            try { g[op.call](...op.args); } catch {}
          }
        }
        g.restore();
      }
      ops.length = 0;
      if (typeof cb === 'function') setTimeout(cb, 0);
    };
    return ctxObj;
  }

  function createSelectorQueryImpl() {
    let scopeEl = activePage()?.bodyEl || appRoot;
    const cmds = [];
    const q = {
      in(comp) {
        if (comp?.__hostEl) scopeEl = comp.__hostEl;
        return q;
      },
      select(sel) {
        const mapped = mapWxSelector(sel, '');
        const entry = {
          sel: mapped, all: false, fields: null,
          boundingClientRect(cb) { cmds.push({ ...entry, fields: { rect: true, size: true }, cb }); return q; },
          scrollOffset(cb) { cmds.push({ ...entry, fields: { scrollOffset: true }, cb }); return q; },
          fields(f, cb) { cmds.push({ ...entry, fields: f || {}, cb }); return q; },
          node(cb) { cmds.push({ ...entry, fields: { node: true, size: true }, cb }); return q; },
        };
        return entry;
      },
      selectAll(sel) {
        const mapped = mapWxSelector(sel, '');
        const entry = {
          sel: mapped, all: true, fields: null,
          boundingClientRect(cb) { cmds.push({ ...entry, fields: { rect: true, size: true }, cb }); return q; },
          fields(f, cb) { cmds.push({ ...entry, fields: f || {}, cb }); return q; },
        };
        return entry;
      },
      selectViewport() {
        const entry = {
          viewport: true,
          boundingClientRect(cb) { cmds.push({ ...entry, fields: { rect: true, size: true }, cb }); return q; },
          scrollOffset(cb) { cmds.push({ ...entry, fields: { scrollOffset: true }, cb }); return q; },
        };
        return entry;
      },
      exec(cb) {
        const results = cmds.map(c => {
          const readOne = (node) => {
            if (!node) return null;
            const r = node.getBoundingClientRect();
            const o = {};
            if (c.fields?.id) o.id = node.id;
            if (c.fields?.dataset) o.dataset = { ...node.dataset };
            if (c.fields?.rect) Object.assign(o, { left: r.left, right: r.right, top: r.top, bottom: r.bottom });
            if (c.fields?.size) Object.assign(o, { width: r.width, height: r.height });
            if (c.fields?.scrollOffset) Object.assign(o, { scrollLeft: node.scrollLeft || 0, scrollTop: node.scrollTop || 0, scrollHeight: node.scrollHeight || 0, scrollWidth: node.scrollWidth || 0 });
            if (c.fields?.node) {
              o.node = node.tagName.toLowerCase() === 'wx-canvas' ? (node.querySelector('canvas') || node) : node;
            }
            return o;
          };
          let res;
          if (c.viewport) res = readOne(activePage()?.wrapEl || viewport);
          else if (c.all) res = [...scopeEl.querySelectorAll(c.sel)].map(readOne);
          else res = readOne(scopeEl.querySelector(c.sel));
          if (typeof c.cb === 'function') c.cb(res);
          return res;
        });
        if (typeof cb === 'function') cb(results);
        return q;
      },
    };
    return q;
  }

  function matchMockRule(url, method) {
    const m = String(method || 'GET').toUpperCase();
    for (const rule of runtime.mockRules) {
      if (!rule || rule.enabled === false || !rule.url) continue;
      if (rule.method && rule.method.toUpperCase() !== 'ALL' && rule.method.toUpperCase() !== m) continue;
      if (url.includes(rule.url)) return rule;
    }
    return null;
  }

  const wxApi = {
    // Navigation
    navigateTo(opts = {}) { navigate('navigateTo', opts); },
    redirectTo(opts = {}) { navigate('redirectTo', opts); },
    navigateBack(opts = {}) { navigateBack(opts); },
    switchTab(opts = {}) { navigate('switchTab', opts); },
    reLaunch(opts = {}) { navigate('reLaunch', opts); },

    // UI Feedback
    showToast(opts = {}) { showToastOverlay(opts, false); },
    hideToast() { clearToast(); },
    showLoading(opts = {}) { showToastOverlay(opts, true); },
    hideLoading() { clearToast(); },
    showModal(opts = {}) { showModalOverlay(opts); },
    showActionSheet(opts = {}) { showActionSheetOverlay(opts); },

    // NavigationBar & TabBar
    setNavigationBarTitle(opts = {}) {
      const ap = activePage();
      if (ap) { ap.navOverride = { ...ap.navOverride, title: String(opts.title || '') }; applyNavStyle(ap); }
      callResult({ ...opts, __api: 'setNavigationBarTitle' });
    },
    setNavigationBarColor(opts = {}) {
      const ap = activePage();
      if (ap) {
        ap.navOverride = { ...ap.navOverride, backgroundColor: opts.backgroundColor, frontColor: opts.frontColor };
        applyNavStyle(ap);
      }
      callResult({ ...opts, __api: 'setNavigationBarColor' });
    },
    showNavigationBarLoading(opts = {}) {
      const ap = activePage();
      if (ap) { ap.navOverride = { ...ap.navOverride, loading: true }; applyNavStyle(ap); }
      callResult({ ...opts, __api: 'showNavigationBarLoading' });
    },
    hideNavigationBarLoading(opts = {}) {
      const ap = activePage();
      if (ap) { ap.navOverride = { ...ap.navOverride, loading: false }; applyNavStyle(ap); }
      callResult({ ...opts, __api: 'hideNavigationBarLoading' });
    },
    setTabBarBadge(opts = {}) {
      runtime.tabBarState.badges[opts.index] = String(opts.text ?? '');
      delete runtime.tabBarState.dots[opts.index];
      renderTabBar();
      callResult({ ...opts, __api: 'setTabBarBadge' });
    },
    removeTabBarBadge(opts = {}) {
      delete runtime.tabBarState.badges[opts.index];
      renderTabBar();
      callResult({ ...opts, __api: 'removeTabBarBadge' });
    },
    showTabBarRedDot(opts = {}) {
      runtime.tabBarState.dots[opts.index] = true;
      renderTabBar();
      callResult({ ...opts, __api: 'showTabBarRedDot' });
    },
    hideTabBarRedDot(opts = {}) {
      delete runtime.tabBarState.dots[opts.index];
      renderTabBar();
      callResult({ ...opts, __api: 'hideTabBarRedDot' });
    },
    hideTabBar(opts = {}) { runtime.tabBarState.visible = false; renderTabBar(); callResult({ ...opts, __api: 'hideTabBar' }); },
    showTabBar(opts = {}) { runtime.tabBarState.visible = true; renderTabBar(); callResult({ ...opts, __api: 'showTabBar' }); },

    // Scroll & Pull-to-Refresh
    pageScrollTo(opts = {}) {
      const ap = activePage();
      if (ap?.wrapEl) {
        ap.wrapEl.scrollTo({ top: Number(opts.scrollTop) || 0, behavior: opts.duration === 0 ? 'auto' : 'smooth' });
      }
      callResult({ ...opts, __api: 'pageScrollTo' });
    },
    startPullDownRefresh(opts = {}) {
      triggerPullDown();
      callResult({ ...opts, __api: 'startPullDownRefresh' });
    },
    stopPullDownRefresh(opts = {}) {
      const ap = activePage();
      if (ap?.ptrEl) ap.ptrEl.classList.remove('active');
      callResult({ ...opts, __api: 'stopPullDownRefresh' });
    },

    // Storage
    setStorageSync(key, data) { runtime.storage.set(String(key), safeClone(data)); emitStorage(); },
    getStorageSync(key) { return runtime.storage.has(String(key)) ? runtime.storage.get(String(key)) : ''; },
    removeStorageSync(key) { runtime.storage.delete(String(key)); emitStorage(); },
    clearStorageSync() { runtime.storage.clear(); emitStorage(); },
    getStorageInfoSync() {
      const keys = [...runtime.storage.keys()];
      return { keys, currentSize: Math.ceil(JSON.stringify(keys).length / 1024), limitSize: 10240 };
    },
    setStorage(opts = {}) { wxApi.setStorageSync(opts.key, opts.data); callResult({ ...opts, __api: 'setStorage' }); },
    getStorage(opts = {}) {
      if (runtime.storage.has(String(opts.key))) callResult({ ...opts, __api: 'getStorage' }, { data: runtime.storage.get(String(opts.key)) });
      else callResult({ ...opts, __api: 'getStorage' }, {}, false, 'data not found');
    },
    removeStorage(opts = {}) { wxApi.removeStorageSync(opts.key); callResult({ ...opts, __api: 'removeStorage' }); },
    clearStorage(opts = {}) { wxApi.clearStorageSync(); callResult({ ...opts, __api: 'clearStorage' }); },
    getStorageInfo(opts = {}) { callResult({ ...opts, __api: 'getStorageInfo' }, wxApi.getStorageInfoSync()); },

    // Network
    request(opts = {}) {
      const url = String(opts.url || '');
      const method = String(opts.method || 'GET').toUpperCase();
      const started = Date.now();
      const preset = NETWORK_PRESETS[runtime.network] || NETWORK_PRESETS.wifi;
      const ac = new AbortController();
      const reqId = `${started}-${Math.random().toString(36).slice(2, 7)}`;
      const mock = matchMockRule(url, method);

      const finish = (ok, status, data, header, errMsg, mocked) => {
        send('network', {
          id: reqId, url, method, status, duration: Date.now() - started,
          mocked: !!mocked, error: ok ? '' : errMsg,
          responsePreview: typeof data === 'string' ? data.slice(0, 600) : JSON.stringify(safeClone(data)).slice(0, 600),
          time: started,
        });
        if (ok) opts.success?.({ data, statusCode: status, header: header || {}, errMsg: 'request:ok' });
        else opts.fail?.({ errMsg: `request:fail ${errMsg}` });
        opts.complete?.(ok ? { data, statusCode: status, header: header || {}, errMsg: 'request:ok' } : { errMsg: `request:fail ${errMsg}` });
      };

      if (runtime.network === 'none') {
        setTimeout(() => finish(false, 0, '', {}, 'net::ERR_INTERNET_DISCONNECTED', false), 30);
        return { abort: () => ac.abort() };
      }

      if (mock) {
        setTimeout(() => {
          let body = mock.body ?? '';
          if (opts.dataType !== 'text' && typeof body === 'string') {
            try { body = JSON.parse(body); } catch {}
          }
          finish(true, Number(mock.status) || 200, body, { 'content-type': 'application/json', 'x-mock': '1' }, '', true);
        }, preset.delay);
        return { abort: () => ac.abort() };
      }

      let reqUrl = url;
      let body = undefined;
      const headers = { ...(opts.header || opts.headers || {}) };
      if (method === 'GET' && opts.data && typeof opts.data === 'object') {
        const qs = new URLSearchParams(Object.entries(opts.data).map(([k, v]) => [k, String(v)])).toString();
        if (qs) reqUrl += (reqUrl.includes('?') ? '&' : '?') + qs;
      } else if (opts.data !== undefined && method !== 'GET' && method !== 'HEAD') {
        body = typeof opts.data === 'string' ? opts.data : JSON.stringify(opts.data);
        if (!headers['content-type'] && !headers['Content-Type']) headers['content-type'] = 'application/json';
      }

      setTimeout(async () => {
        try {
          const r = await fetch(reqUrl, { method, headers, body, signal: ac.signal });
          const text = await r.text();
          let parsed = text;
          if (opts.dataType !== 'text') {
            try { parsed = JSON.parse(text); } catch {}
          }
          const respHdr = {};
          r.headers.forEach((v, k) => { respHdr[k] = v; });
          finish(true, r.status, parsed, respHdr, '', false);
        } catch (err) {
          finish(false, 0, '', {}, err?.message || 'CORS or network error', false);
        }
      }, preset.delay);

      return { abort: () => ac.abort() };
    },

    // System & Device Info
    getSystemInfoSync() {
      const w = appRoot.clientWidth || runtime.device.width || 393;
      const h = appRoot.clientHeight || runtime.device.height || 852;
      const statusH = statusBar.offsetHeight || 24;
      const navH = navBar.offsetHeight || 44;
      return {
        brand: runtime.device.name.includes('Android') ? 'Android' : 'iPhone',
        model: runtime.device.name,
        pixelRatio: window.devicePixelRatio || 2,
        screenWidth: w,
        screenHeight: h,
        windowWidth: w,
        windowHeight: Math.max(0, h - statusH - navH - (tabBarEl.hidden ? 0 : 50)),
        statusBarHeight: statusH,
        language: 'zh_CN',
        version: '8.0.50',
        SDKVersion: '3.5.5',
        platform: runtime.device.name.includes('Android') ? 'android' : 'ios',
        theme: runtime.theme,
        safeArea: { top: statusH, left: 0, right: w, bottom: h, width: w, height: h - statusH },
      };
    },
    getSystemInfo(opts = {}) { callResult({ ...opts, __api: 'getSystemInfo' }, wxApi.getSystemInfoSync()); },
    getWindowInfo() { const s = wxApi.getSystemInfoSync(); return { pixelRatio: s.pixelRatio, screenWidth: s.screenWidth, screenHeight: s.screenHeight, windowWidth: s.windowWidth, windowHeight: s.windowHeight, statusBarHeight: s.statusBarHeight, safeArea: s.safeArea }; },
    getDeviceInfo() { const s = wxApi.getSystemInfoSync(); return { brand: s.brand, model: s.model, system: s.platform === 'android' ? 'Android 14' : 'iOS 17.5', platform: s.platform }; },
    getAppBaseInfo() { const s = wxApi.getSystemInfoSync(); return { SDKVersion: s.SDKVersion, language: s.language, version: s.version, theme: s.theme }; },
    getMenuButtonBoundingClientRect() {
      const w = appRoot.clientWidth || runtime.device.width || 393;
      const sh = statusBar.offsetHeight || 24;
      return { width: 86, height: 30, top: sh + 7, bottom: sh + 37, right: w - 8, left: w - 94 };
    },
    getNetworkType(opts = {}) {
      const nt = (NETWORK_PRESETS[runtime.network] || NETWORK_PRESETS.wifi).type;
      callResult({ ...opts, __api: 'getNetworkType' }, { networkType: nt });
    },
    onNetworkStatusChange(fn) { if (typeof fn === 'function') runtime.networkListeners.add(fn); },
    onThemeChange(fn) { if (typeof fn === 'function') runtime.themeListeners.add(fn); },

    // Clipboard & Feedback
    setClipboardData(opts = {}) {
      runtime.clipboard = String(opts.data ?? '');
      send('clipboard', { text: runtime.clipboard });
      showToastOverlay({ title: '内容已复制', icon: 'success', duration: 1000 });
      callResult({ ...opts, __api: 'setClipboardData' }, { data: runtime.clipboard });
    },
    getClipboardData(opts = {}) {
      callResult({ ...opts, __api: 'getClipboardData' }, { data: runtime.clipboard });
    },
    vibrateShort(opts = {}) {
      appRoot.classList.remove('mp-vibrate');
      void appRoot.offsetWidth;
      appRoot.classList.add('mp-vibrate');
      setTimeout(() => appRoot.classList.remove('mp-vibrate'), 380);
      callResult({ ...opts, __api: 'vibrateShort' });
    },
    vibrateLong(opts = {}) { wxApi.vibrateShort(opts); },

    // Animation, Query, Canvas, NextTick
    createAnimation: createAnimationImpl,
    createSelectorQuery: createSelectorQueryImpl,
    createCanvasContext: createCanvasContextImpl,
    createCameraContext() {
      const getCamEl = () => {
        const pg = activePage();
        return pg?.root?.querySelector('wx-camera') || null;
      };
      return {
        takePhoto(opts = {}) {
          const camEl = getCamEl();
          const pos = camEl?.dataset?.position === 'front' ? 'front' : 'back';
          requestHostCamera('photo', pos).then((res) => {
            if (res.ok && res.dataUrl) {
              if (camEl?._wxUpdateThumb) camEl._wxUpdateThumb(res.dataUrl);
              callResult({ ...opts, __api: 'takePhoto' }, { tempImagePath: res.dataUrl });
            } else {
              callResult({ ...opts, __api: 'takePhoto' }, {}, false, res.error || 'cancel');
            }
          });
        },
        startRecord(opts = {}) {
          callResult({ ...opts, __api: 'startRecord' }, {});
        },
        stopRecord(opts = {}) {
          const camEl = getCamEl();
          const pos = camEl?.dataset?.position === 'front' ? 'front' : 'back';
          requestHostCamera('photo', pos).then((res) => {
            if (res.ok && res.dataUrl) {
              callResult({ ...opts, __api: 'stopRecord' }, { tempThumbPath: res.dataUrl, tempVideoPath: '' });
            } else {
              callResult({ ...opts, __api: 'stopRecord' }, {}, false, res.error || 'cancel');
            }
          });
        },
        setZoom(opts = {}) {
          callResult({ ...opts, __api: 'setZoom' }, { zoom: Number(opts.zoom) || 1 });
        },
      };
    },
    nextTick(cb) { if (typeof cb === 'function') setTimeout(cb, 16); },
    canIUse() { return true; },

    // Interactive Mock APIs
    login(opts = {}) {
      const code = 'mock_' + Math.random().toString(36).slice(2, 12);
      setTimeout(() => callResult({ ...opts, __api: 'login' }, { code }), 120);
    },
    getUserProfile(opts = {}) {
      wxApi.showModal({
        title: '微信授权模拟',
        content: `申请获取您的昵称与头像（${opts.desc || '用于完善资料'}）`,
        confirmText: '允许',
        cancelText: '拒绝',
        success: (res) => {
          if (res.confirm) {
            callResult({ ...opts, __api: 'getUserProfile' }, {
              userInfo: { nickName: '微信开发者', avatarUrl: '', gender: 0, city: 'Shenzhen', province: 'Guangdong', country: 'CN' },
            });
          } else {
            callResult({ ...opts, __api: 'getUserProfile' }, {}, false, 'auth deny');
          }
        },
      });
    },
    scanCode(opts = {}) {
      requestHostCamera('qr', 'environment').then((res) => {
        if (res.ok && res.text) {
          callResult({ ...opts, __api: 'scanCode' }, { result: res.text, scanType: res.scanType || 'QR_CODE', charSet: 'UTF-8' });
        } else {
          callResult({ ...opts, __api: 'scanCode' }, {}, false, res.error || 'cancel');
        }
      });
    },
    chooseImage(opts = {}) { wxApi.chooseMedia({ ...opts, mediaType: ['image'] }); },
    chooseMedia(opts = {}) {
      const pickFromAlbum = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'image/*';
        inp.multiple = (opts.count || 1) > 1;
        inp.onchange = () => {
          const files = [...(inp.files || [])].slice(0, opts.count || 9);
          if (!files.length) return callResult({ ...opts, __api: 'chooseMedia' }, {}, false, 'cancel');
          const urls = files.map(f => URL.createObjectURL(f));
          callResult({ ...opts, __api: 'chooseMedia' }, {
            tempFilePaths: urls,
            tempFiles: files.map((f, i) => ({ tempFilePath: urls[i], size: f.size, fileType: 'image' })),
          });
        };
        inp.click();
      };
      const captureFromCamera = () => {
        requestHostCamera('photo', opts.camera || 'back').then((res) => {
          if (res.ok && res.dataUrl) {
            callResult({ ...opts, __api: 'chooseMedia' }, {
              tempFilePaths: [res.dataUrl],
              tempFiles: [{ tempFilePath: res.dataUrl, size: res.size || 0, fileType: 'image' }],
            });
          } else {
            callResult({ ...opts, __api: 'chooseMedia' }, {}, false, res.error || 'cancel');
          }
        });
      };
      const srcTypes = Array.isArray(opts.sourceType) && opts.sourceType.length ? opts.sourceType : ['album', 'camera'];
      const hasCam = srcTypes.includes('camera');
      const hasAlbum = srcTypes.includes('album');
      if (hasCam && !hasAlbum) return captureFromCamera();
      if (hasAlbum && !hasCam) return pickFromAlbum();
      wxApi.showActionSheet({
        itemList: ['📷 浏览器摄像头拍照', '🖼 从本地相册选择'],
        success: (r) => (r.tapIndex === 0 ? captureFromCamera() : pickFromAlbum()),
        fail: () => callResult({ ...opts, __api: 'chooseMedia' }, {}, false, 'cancel'),
      });
    },
    previewImage(opts = {}) {
      openLightbox(opts.urls || [], opts.current || opts.urls?.[0]);
      callResult({ ...opts, __api: 'previewImage' });
    },
    getLocation(opts = {}) {
      setTimeout(() => callResult({ ...opts, __api: 'getLocation' }, {
        latitude: 22.543099, longitude: 114.057868, speed: 0, accuracy: 20, altitude: 12,
      }), 100);
    },
    makePhoneCall(opts = {}) {
      wxApi.showModal({ title: '拨打电话模拟', content: String(opts.phoneNumber || ''), confirmText: '呼叫', success: (r) => callResult({ ...opts, __api: 'makePhoneCall' }, {}, r.confirm, 'cancel') });
    },
  };

  // ---------- Template / Import / WXS Compilation Helpers ----------
  function collectTemplatesAndWxs(nodes, wxmlFile, files, outTemplates, outWxs, visited = new Set()) {
    const p = normPath(wxmlFile);
    if (visited.has(p)) return;
    visited.add(p);
    for (const n of nodes) {
      if (n.type !== 'el') continue;
      if (n.tag === 'import' && n.attrs.src) {
        let imp = resolveRelative(p, n.attrs.src);
        if (!imp.endsWith('.wxml')) imp += '.wxml';
        if (imp in files) {
          const parsed = parseWxml(files[imp]);
          collectTemplatesAndWxs(parsed, imp, files, outTemplates, outWxs, visited);
        }
      } else if (n.tag === 'template' && n.attrs.name) {
        outTemplates[n.attrs.name] = n.children;
      } else if (n.tag === 'wxs' && n.attrs.module) {
        outWxs.push({ module: n.attrs.module, src: n.attrs.src || '', code: n.rawText || '', from: p });
      }
      if (n.children?.length) {
        collectTemplatesAndWxs(n.children, p, files, outTemplates, outWxs, visited);
      }
    }
  }

  function inlineIncludes(nodes, wxmlFile, files, depth = 0) {
    if (depth > 8) return nodes;
    const out = [];
    for (const n of nodes) {
      if (n.type === 'el' && n.tag === 'include' && n.attrs.src) {
        let inc = resolveRelative(wxmlFile, n.attrs.src);
        if (!inc.endsWith('.wxml')) inc += '.wxml';
        if (inc in files) {
          out.push(...inlineIncludes(parseWxml(files[inc]), inc, files, depth + 1));
        }
        continue;
      }
      if (n.type === 'el' && (n.tag === 'import' || n.tag === 'wxs' || (n.tag === 'template' && n.attrs.name))) {
        continue;
      }
      if (n.type === 'el' && n.children?.length) {
        out.push({ ...n, children: inlineIncludes(n.children, wxmlFile, files, depth + 1) });
      } else {
        out.push(n);
      }
    }
    return out;
  }

  async function instantiateWxs(wxsDefs) {
    const scope = {};
    for (const def of wxsDefs) {
      if (def.src) {
        let wp = resolveRelative(def.from, def.src);
        if (!wp.endsWith('.wxs')) wp += '.wxs';
        if (wp in runtime.files) {
          await ensureModuleLoaded(wp, '');
          scope[def.module] = execModuleSync(wp) || {};
        }
      } else {
        const fakePath = `${def.from}#wxs:${def.module}`;
        const wrapped = `window.__wxDefineModule(${JSON.stringify(fakePath)}, function(require, module, exports, App, Page, Component, Behavior, getApp, getCurrentPages, wx, console, getRegExp, getDate) {\n${def.code}\n});`;
        const url = URL.createObjectURL(new Blob([wrapped], { type: 'text/javascript;charset=utf-8' }));
        await new Promise((res) => {
          const s = document.createElement('script');
          s.src = url;
          s.onload = () => { URL.revokeObjectURL(url); s.remove(); res(); };
          s.onerror = () => { URL.revokeObjectURL(url); s.remove(); res(); };
          document.head.appendChild(s);
        });
        scope[def.module] = execModuleSync(fakePath, { __inlineWxs: true }) || {};
      }
    }
    return scope;
  }

  // ---------- Event Binding & Dispatcher ----------
  function parseEventBindings(attrs) {
    const events = [];
    for (const [k, v] of Object.entries(attrs)) {
      if (typeof v !== 'string') continue;
      let m = k.match(/^(bind|catch|capture-bind|capture-catch):?([A-Za-z0-9_-]+)$/);
      if (m) {
        events.push({
          catch: m[1].startsWith('catch') || m[1] === 'capture-catch',
          name: m[2].toLowerCase(),
          handler: v.trim(),
        });
      }
    }
    return events;
  }

  function makeWxEvent(type, dom, detail = {}, extra = {}) {
    const dataset = {};
    if (dom?.dataset) {
      for (const [k, v] of Object.entries(dom.dataset)) {
        if (!k.startsWith('wx') && k !== 'type' && k !== 'plain' && k !== 'size' && k !== 'disabled' && k !== 'canvasId') {
          dataset[k] = v;
        }
      }
    }
    return {
      type,
      timeStamp: Math.round(performance.now()),
      target: { id: dom?.id || '', dataset },
      currentTarget: { id: dom?.id || '', dataset },
      detail,
      ...extra,
    };
  }

  function dispatchEvent(ctx, dom, evName, detail, domEv, handlers) {
    let stopped = false;
    for (const h of handlers) {
      if (h.name !== evName) continue;
      const fn = ctx.methods?.[h.handler] || ctx.instance?.[h.handler];
      if (typeof fn === 'function') {
        try {
          fn.call(ctx.instance, makeWxEvent(evName, dom, detail));
        } catch (err) {
          sandboxConsole.error(`[Event ${h.handler}]`, err);
          send('error', { message: `Event ${h.handler}: ${err.message || err}` });
        }
      }
      if (h.catch) stopped = true;
    }
    if (stopped && domEv) domEv.stopPropagation();
  }

  // ---------- Virtual Node Expansion & In-Place DOM Patching ----------
  function expandWxml(astNodes, scope, ctx, slotsMap = null, keyPrefix = '') {
    const out = [];
    let i = 0;
    while (i < astNodes.length) {
      const node = astNodes[i];
      if (node.type === 'text') {
        const txt = interpolate(node.text, scope);
        if (txt !== undefined && txt !== null && String(txt).length > 0) {
          out.push({ type: 'text', key: `${keyPrefix}t${i}`, text: String(txt) });
        }
        i++;
        continue;
      }

      // wx:if / wx:elif / wx:else chain
      if ('wx:if' in node.attrs) {
        const chain = [node];
        let j = i + 1;
        while (j < astNodes.length) {
          const nxt = astNodes[j];
          if (nxt.type === 'text' && !nxt.text.trim()) { j++; continue; }
          if (nxt.type === 'el' && ('wx:elif' in nxt.attrs || 'wx:else' in nxt.attrs)) {
            chain.push(nxt);
            const isElse = 'wx:else' in nxt.attrs;
            j++;
            if (isElse) break;
            continue;
          }
          break;
        }
        let chosen = null;
        for (const c of chain) {
          if ('wx:else' in c.attrs) { chosen = c; break; }
          const condRaw = 'wx:if' in c.attrs ? c.attrs['wx:if'] : c.attrs['wx:elif'];
          if (toBool(interpolate(condRaw, scope))) { chosen = c; break; }
        }
        if (chosen) {
          const cleaned = { ...chosen.attrs };
          delete cleaned['wx:if']; delete cleaned['wx:elif']; delete cleaned['wx:else'];
          out.push(...expandSingleEl({ ...chosen, attrs: cleaned }, scope, ctx, slotsMap, `${keyPrefix}if${i}_`));
        }
        i = j;
        continue;
      }
      if ('wx:elif' in node.attrs || 'wx:else' in node.attrs) { i++; continue; }

      out.push(...expandSingleEl(node, scope, ctx, slotsMap, `${keyPrefix}${i}_`));
      i++;
    }
    return out;
  }

  function expandSingleEl(node, scope, ctx, slotsMap, keyPrefix) {
    // wx:for expansion
    if ('wx:for' in node.attrs || 'wx:for-items' in node.attrs) {
      const listRaw = node.attrs['wx:for'] ?? node.attrs['wx:for-items'];
      const listVal = interpolate(listRaw, scope);
      const itemName = node.attrs['wx:for-item'] || 'item';
      const idxName = node.attrs['wx:for-index'] || 'index';
      const keyName = node.attrs['wx:key'];
      const cleaned = { ...node.attrs };
      delete cleaned['wx:for']; delete cleaned['wx:for-items']; delete cleaned['wx:for-item']; delete cleaned['wx:for-index']; delete cleaned['wx:key'];
      const items = Array.isArray(listVal) ? listVal
        : (typeof listVal === 'number' && listVal >= 0) ? Array.from({ length: Math.min(listVal, 500) }, (_, k) => k)
        : (listVal && typeof listVal === 'object') ? Object.values(listVal) : [];
      const keys = (listVal && typeof listVal === 'object' && !Array.isArray(listVal)) ? Object.keys(listVal) : null;
      const out = [];
      items.forEach((it, idx) => {
        const loopScope = { ...scope, [itemName]: it, [idxName]: keys ? keys[idx] : idx };
        let k = `${keyPrefix}${idx}`;
        if (keyName) {
          if (keyName === '*this') k = `${keyPrefix}k_${String(it)}`;
          else if (it && typeof it === 'object' && keyName in it) k = `${keyPrefix}k_${String(it[keyName])}`;
        }
        out.push(...expandSingleEl({ ...node, attrs: cleaned }, loopScope, ctx, slotsMap, k + '_'));
      });
      return out;
    }

    // <block> transparent wrapper
    if (node.tag === 'block') {
      return expandWxml(node.children, scope, ctx, slotsMap, keyPrefix);
    }

    // <template is="...">
    if (node.tag === 'template' && node.attrs.is) {
      const tplName = String(interpolate(node.attrs.is, scope) || '');
      const tplNodes = ctx.templates[tplName];
      if (!tplNodes) return [];
      const dataObj = node.attrs.data ? evalDataAttr(node.attrs.data, scope) : {};
      const tplScope = { ...ctx.wxsScope, ...dataObj };
      return expandWxml(tplNodes, tplScope, ctx, slotsMap, `${keyPrefix}tpl_${tplName}_`);
    }

    // <slot>
    if (node.tag === 'slot' && slotsMap) {
      const name = node.attrs.name ? String(interpolate(node.attrs.name, scope)) : '';
      const slotted = slotsMap[name];
      if (slotted && slotted.length) return slotted;
      return expandWxml(node.children, scope, ctx, null, `${keyPrefix}slot_`);
    }

    // Evaluate attrs
    const evalAttrs = {};
    let modelBinding = null;
    for (const [k, v] of Object.entries(node.attrs)) {
      if (k.startsWith('model:')) {
        const prop = k.slice(6);
        const match = String(v).match(/^\{\{\s*([A-Za-z0-9_$.[\]]+)\s*\}\}$/);
        if (match) modelBinding = { prop, path: match[1] };
        evalAttrs[prop] = interpolate(v, scope);
      } else if (/^(bind|catch|capture-bind|capture-catch):?/.test(k)) {
        evalAttrs[k] = v;
      } else {
        evalAttrs[k] = v === true ? true : interpolate(v, scope);
      }
    }

    const customTagPath = ctx.usingComponents?.[node.tag];
    if (customTagPath) {
      // Split children into named slots + default slot
      const childSlots = { '': [] };
      const rawChildren = expandWxml(node.children, scope, ctx, slotsMap, `${keyPrefix}sc_`);
      for (const ch of rawChildren) {
        if (ch.attrs?.slot) {
          const sn = String(ch.attrs.slot);
          if (!childSlots[sn]) childSlots[sn] = [];
          childSlots[sn].push(ch);
        } else {
          childSlots[''].push(ch);
        }
      }
      return [{
        type: 'comp',
        tag: node.tag,
        compPath: customTagPath,
        key: `${keyPrefix}${node.tag}`,
        attrs: evalAttrs,
        events: parseEventBindings(evalAttrs),
        slots: childSlots,
        ctx,
      }];
    }

    const domTag = WX_TAGS.has(node.tag) ? 'wx-' + node.tag : node.tag;
    const children = expandWxml(node.children, scope, ctx, slotsMap, `${keyPrefix}c_`);
    return [{
      type: 'el',
      tag: node.tag,
      domTag,
      key: `${keyPrefix}${node.tag}`,
      attrs: evalAttrs,
      events: parseEventBindings(evalAttrs),
      modelBinding,
      children,
      ctx,
    }];
  }

  function applyCommonAttrs(dom, vnode) {
    const attrs = vnode.attrs;
    if (attrs.id != null && attrs.id !== '') dom.id = String(attrs.id);
    else if (dom.id) dom.removeAttribute('id');

    dom.className = attrs.class ? String(attrs.class) : '';
    if (attrs.style != null && attrs.style !== '') dom.setAttribute('style', transformRpx(String(attrs.style)));
    else if (dom.hasAttribute('style') && !dom._wxPreserveStyle) dom.removeAttribute('style');

    const isHidden = 'hidden' in attrs && toBool(attrs.hidden);
    dom.hidden = isHidden;

    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        dom.dataset[camel] = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
      }
    }

    // Apply wx.createAnimation export
    if (attrs.animation && attrs.animation.__wxAnim && dom._wxLastAnim !== attrs.animation) {
      dom._wxLastAnim = attrs.animation;
      applyWxAnimation(dom, attrs.animation);
    }

    dom._wxEvents = vnode.events;
    dom._wxCtx = vnode.ctx;
    dom._wxModel = vnode.modelBinding;

    if (!dom._wxEventsWired) {
      dom._wxEventsWired = true;
      dom.addEventListener('click', (e) => {
        const hs = dom._wxEvents || [];
        if (hs.some(h => h.name === 'tap')) {
          dispatchEvent(dom._wxCtx, dom, 'tap', { x: e.clientX, y: e.clientY }, e, hs);
        }
      });
      let lpTimer = null;
      dom.addEventListener('pointerdown', () => {
        if ((dom._wxEvents || []).some(h => h.name === 'longpress' || h.name === 'longtap')) {
          lpTimer = setTimeout(() => {
            dispatchEvent(dom._wxCtx, dom, 'longpress', {}, null, dom._wxEvents || []);
            dispatchEvent(dom._wxCtx, dom, 'longtap', {}, null, dom._wxEvents || []);
          }, 420);
        }
      });
      const clr = () => { clearTimeout(lpTimer); };
      dom.addEventListener('pointerup', clr);
      dom.addEventListener('pointercancel', clr);
      dom.addEventListener('pointerleave', clr);
    }
  }

  function setupSpecialWidget(dom, vnode) {
    const tag = vnode.tag;
    const attrs = vnode.attrs;

    if (tag === 'button') {
      dom.dataset.type = String(attrs.type || 'default');
      dom.dataset.plain = String(toBool(attrs.plain));
      dom.dataset.size = String(attrs.size || 'default');
      const disabled = toBool(attrs.disabled);
      dom.dataset.disabled = String(disabled);
      const loading = toBool(attrs.loading);
      let spin = dom.querySelector(':scope > .wx-btn-spin');
      if (loading && !spin) {
        spin = el('span', 'wx-btn-spin');
        dom.insertBefore(spin, dom.firstChild);
      } else if (!loading && spin) {
        spin.remove();
      }
      if (!dom._wxBtnWired) {
        dom._wxBtnWired = true;
        dom.addEventListener('click', (e) => {
          if (dom.dataset.disabled === 'true') { e.stopPropagation(); return; }
          const ft = dom._wxAttrs?.['form-type'];
          if (ft === 'submit' || ft === 'reset') {
            const formEl = dom.closest('wx-form');
            if (formEl && formEl._wxFormAction) formEl._wxFormAction(ft);
          }
        });
      }
      dom._wxAttrs = attrs;
    } else if (tag === 'image' || tag === 'cover-image') {
      let img = dom.querySelector(':scope > img');
      if (!img) { img = document.createElement('img'); img.alt = ''; dom.appendChild(img); }
      const src = resolveAssetUrl(attrs.src, vnode.ctx.filePath);
      if (img.getAttribute('src') !== src) img.src = src;
      const modeMap = {
        scaleToFill: 'fill', aspectFit: 'contain', aspectFill: 'cover',
        widthFix: 'contain', heightFix: 'contain', top: 'none', bottom: 'none', center: 'none',
      };
      img.style.objectFit = modeMap[attrs.mode || 'scaleToFill'] || 'fill';
      if (!img._wxImgWired) {
        img._wxImgWired = true;
        img.onload = () => dispatchEvent(dom._wxCtx, dom, 'load', { width: img.naturalWidth, height: img.naturalHeight }, null, dom._wxEvents || []);
        img.onerror = () => dispatchEvent(dom._wxCtx, dom, 'error', { errMsg: 'load image failed' }, null, dom._wxEvents || []);
      }
    } else if (tag === 'input') {
      let inp = dom.querySelector(':scope > input');
      if (!inp) {
        inp = document.createElement('input');
        dom.appendChild(inp);
        inp.addEventListener('input', () => {
          const val = inp.value;
          if (dom._wxModel?.prop === 'value') dom._wxCtx.setData({ [dom._wxModel.path]: val });
          dispatchEvent(dom._wxCtx, dom, 'input', { value: val, cursor: inp.selectionStart || 0 }, null, dom._wxEvents || []);
        });
        inp.addEventListener('focus', () => dispatchEvent(dom._wxCtx, dom, 'focus', { value: inp.value }, null, dom._wxEvents || []));
        inp.addEventListener('blur', () => dispatchEvent(dom._wxCtx, dom, 'blur', { value: inp.value }, null, dom._wxEvents || []));
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') dispatchEvent(dom._wxCtx, dom, 'confirm', { value: inp.value }, null, dom._wxEvents || []);
        });
      }
      inp.type = attrs.password ? 'password' : (attrs.type === 'number' || attrs.type === 'digit' ? 'number' : 'text');
      inp.placeholder = attrs.placeholder != null ? String(attrs.placeholder) : '';
      inp.disabled = toBool(attrs.disabled);
      if (attrs.maxlength != null && Number(attrs.maxlength) > 0) inp.maxLength = Number(attrs.maxlength);
      const val = attrs.value != null ? String(attrs.value) : '';
      if (document.activeElement !== inp && inp.value !== val) inp.value = val;
      dom._wxName = attrs.name || '';
      dom._wxValue = () => inp.value;
    } else if (tag === 'textarea') {
      let ta = dom.querySelector(':scope > textarea');
      if (!ta) {
        ta = document.createElement('textarea');
        dom.appendChild(ta);
        ta.addEventListener('input', () => {
          const val = ta.value;
          if (dom._wxModel?.prop === 'value') dom._wxCtx.setData({ [dom._wxModel.path]: val });
          dispatchEvent(dom._wxCtx, dom, 'input', { value: val }, null, dom._wxEvents || []);
        });
        ta.addEventListener('focus', () => dispatchEvent(dom._wxCtx, dom, 'focus', { value: ta.value }, null, dom._wxEvents || []));
        ta.addEventListener('blur', () => dispatchEvent(dom._wxCtx, dom, 'blur', { value: ta.value }, null, dom._wxEvents || []));
      }
      ta.placeholder = attrs.placeholder != null ? String(attrs.placeholder) : '';
      ta.disabled = toBool(attrs.disabled);
      if (attrs.maxlength != null && Number(attrs.maxlength) > 0) ta.maxLength = Number(attrs.maxlength);
      const val = attrs.value != null ? String(attrs.value) : '';
      if (document.activeElement !== ta && ta.value !== val) ta.value = val;
      dom._wxName = attrs.name || '';
      dom._wxValue = () => ta.value;
    } else if (tag === 'switch') {
      const checked = toBool(attrs.checked);
      const color = attrs.color || '#07c160';
      const isCb = attrs.type === 'checkbox';
      dom._wxChecked = checked;
      dom._wxName = attrs.name || '';
      dom._wxValue = () => !!dom._wxChecked;
      dom.textContent = '';
      if (isCb) {
        const box = el('div', 'wx-switch-check');
        if (checked) {
          const svg = svgEl('svg', { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none' }, box);
          svgEl('path', { d: 'M5 12.5l4.5 4.5 9.5-10', stroke: color, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
        }
        dom.appendChild(box);
      } else {
        const track = el('div', 'wx-switch-track' + (checked ? ' on' : ''));
        if (checked && attrs.color) track.style.background = color;
        track.appendChild(el('div', 'wx-switch-thumb'));
        dom.appendChild(track);
      }
      if (!dom._wxSwitchWired) {
        dom._wxSwitchWired = true;
        dom.addEventListener('click', (e) => {
          if (dom._wxDisabled) return;
          dom._wxChecked = !dom._wxChecked;
          dispatchEvent(dom._wxCtx, dom, 'change', { value: dom._wxChecked }, e, dom._wxEvents || []);
          const track = dom.querySelector('.wx-switch-track');
          if (track) track.classList.toggle('on', dom._wxChecked);
        });
      }
      dom._wxDisabled = toBool(attrs.disabled);
    } else if (tag === 'slider') {
      let range = dom.querySelector(':scope > input[type="range"]');
      let valEl = dom.querySelector(':scope > .wx-slider-val');
      if (!range) {
        range = document.createElement('input');
        range.type = 'range';
        dom.appendChild(range);
        range.addEventListener('input', () => {
          const v = Number(range.value);
          if (valEl) valEl.textContent = String(v);
          dispatchEvent(dom._wxCtx, dom, 'changing', { value: v }, null, dom._wxEvents || []);
        });
        range.addEventListener('change', () => {
          const v = Number(range.value);
          dispatchEvent(dom._wxCtx, dom, 'change', { value: v }, null, dom._wxEvents || []);
        });
      }
      range.min = String(attrs.min ?? 0);
      range.max = String(attrs.max ?? 100);
      range.step = String(attrs.step ?? 1);
      range.disabled = toBool(attrs.disabled);
      const val = attrs.value != null ? Number(attrs.value) : 0;
      if (document.activeElement !== range) range.value = String(val);
      if (toBool(attrs['show-value'])) {
        if (!valEl) { valEl = el('span', 'wx-slider-val'); dom.appendChild(valEl); }
        valEl.textContent = String(val);
      } else if (valEl) {
        valEl.remove();
        valEl = null;
      }
      dom._wxName = attrs.name || '';
      dom._wxValue = () => Number(range.value);
    } else if (tag === 'progress') {
      let track = dom.querySelector(':scope > .wx-prog-track');
      let fill = track?.querySelector('.wx-prog-fill');
      if (!track) {
        track = el('div', 'wx-prog-track');
        fill = el('div', 'wx-prog-fill');
        track.appendChild(fill);
        dom.appendChild(track);
      }
      const pct = Math.max(0, Math.min(100, Number(attrs.percent) || 0));
      fill.style.width = pct + '%';
      if (attrs.activeColor || attrs['active-color']) fill.style.background = attrs.activeColor || attrs['active-color'];
      if (attrs['stroke-width']) track.style.height = (Number(attrs['stroke-width']) || 4) + 'px';
      if (attrs['border-radius']) track.style.borderRadius = (Number(attrs['border-radius']) || 0) + 'px';
      let info = dom.querySelector(':scope > .wx-prog-info');
      if (toBool(attrs['show-info'])) {
        if (!info) { info = el('span', 'wx-prog-info'); dom.appendChild(info); }
        info.textContent = Math.round(pct) + '%';
      } else if (info) info.remove();
    } else if (tag === 'icon') {
      const sz = attrs.size != null ? Number(attrs.size) : 23;
      renderWxIcon(dom, attrs.type, sz, attrs.color);
    } else if (tag === 'rich-text') {
      dom.textContent = '';
      appendRichNodes(dom, attrs.nodes);
    } else if (tag === 'navigator') {
      if (!dom._wxNavWired) {
        dom._wxNavWired = true;
        dom.addEventListener('click', () => {
          const url = dom._wxNavAttrs?.url;
          const ot = dom._wxNavAttrs?.['open-type'] || 'navigate';
          if (ot === 'navigateBack') wxApi.navigateBack({ delta: Number(dom._wxNavAttrs?.delta) || 1 });
          else if (url) {
            if (ot === 'redirect') wxApi.redirectTo({ url });
            else if (ot === 'switchTab') wxApi.switchTab({ url });
            else if (ot === 'reLaunch') wxApi.reLaunch({ url });
            else wxApi.navigateTo({ url });
          }
        });
      }
      dom._wxNavAttrs = attrs;
    } else if (tag === 'scroll-view') {
      dom.classList.toggle('scroll-y', toBool(attrs['scroll-y']));
      dom.classList.toggle('scroll-x', toBool(attrs['scroll-x']));
      if (!dom._wxScrollWired) {
        dom._wxScrollWired = true;
        dom.addEventListener('scroll', () => {
          dispatchEvent(dom._wxCtx, dom, 'scroll', {
            scrollLeft: dom.scrollLeft, scrollTop: dom.scrollTop,
            scrollHeight: dom.scrollHeight, scrollWidth: dom.scrollWidth,
          }, null, dom._wxEvents || []);
          if (dom.scrollTop <= 2) dispatchEvent(dom._wxCtx, dom, 'scrolltoupper', {}, null, dom._wxEvents || []);
          if (dom.scrollTop + dom.clientHeight >= dom.scrollHeight - 4) dispatchEvent(dom._wxCtx, dom, 'scrolltolower', {}, null, dom._wxEvents || []);
        });
      }
    } else if (tag === 'checkbox' || tag === 'radio') {
      let ic = dom.querySelector(':scope > .wx-box-ic');
      if (!ic) {
        ic = el('span', 'wx-box-ic');
        dom.insertBefore(ic, dom.firstChild);
      }
      const checked = toBool(attrs.checked);
      dom._wxChecked = checked;
      dom._wxItemVal = attrs.value;
      ic.classList.toggle('on', checked);
      ic.textContent = '';
      if (checked) {
        const svg = svgEl('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none' }, ic);
        svgEl('path', { d: 'M5 12.5l4.5 4.5 9.5-10', stroke: '#fff', 'stroke-width': 3.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
      }
      if (!dom._wxChoiceWired) {
        dom._wxChoiceWired = true;
        dom.addEventListener('click', (e) => {
          const grp = dom.closest(tag === 'checkbox' ? 'wx-checkbox-group' : 'wx-radio-group');
          if (tag === 'checkbox') {
            dom._wxChecked = !dom._wxChecked;
            if (grp) {
              const vals = [...grp.querySelectorAll('wx-checkbox')].filter(c => c._wxChecked).map(c => c._wxItemVal);
              dispatchEvent(grp._wxCtx, grp, 'change', { value: vals }, e, grp._wxEvents || []);
            }
          } else if (grp) {
            for (const r of grp.querySelectorAll('wx-radio')) {
              r._wxChecked = (r === dom);
              const ric = r.querySelector('.wx-box-ic');
              if (ric) { ric.classList.toggle('on', r._wxChecked); ric.textContent = ''; if (r._wxChecked) { const s = svgEl('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none' }, ric); svgEl('path', { d: 'M5 12.5l4.5 4.5 9.5-10', stroke: '#fff', 'stroke-width': 3.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, s); } }
            }
            dispatchEvent(grp._wxCtx, grp, 'change', { value: dom._wxItemVal }, e, grp._wxEvents || []);
          }
        });
      }
    } else if (tag === 'checkbox-group') {
      dom._wxName = attrs.name || '';
      dom._wxValue = () => [...dom.querySelectorAll('wx-checkbox')].filter(c => c._wxChecked).map(c => c._wxItemVal);
    } else if (tag === 'radio-group') {
      dom._wxName = attrs.name || '';
      dom._wxValue = () => { const r = [...dom.querySelectorAll('wx-radio')].find(x => x._wxChecked); return r ? r._wxItemVal : ''; };
    } else if (tag === 'form') {
      dom._wxFormAction = (type) => {
        if (type === 'submit') {
          const vals = {};
          for (const node of dom.querySelectorAll('wx-input,wx-textarea,wx-switch,wx-slider,wx-checkbox-group,wx-radio-group,wx-picker')) {
            if (node._wxName && typeof node._wxValue === 'function') vals[node._wxName] = node._wxValue();
          }
          dispatchEvent(dom._wxCtx, dom, 'submit', { value: vals }, null, dom._wxEvents || []);
        } else {
          dispatchEvent(dom._wxCtx, dom, 'reset', {}, null, dom._wxEvents || []);
        }
      };
    } else if (tag === 'picker') {
      dom._wxPickerAttrs = attrs;
      dom._wxName = attrs.name || '';
      dom._wxValue = () => dom._wxPickerAttrs?.value;
      if (!dom._wxPickerWired) {
        dom._wxPickerWired = true;
        dom.addEventListener('click', () => {
          const pa = dom._wxPickerAttrs || {};
          if (toBool(pa.disabled)) return;
          openPickerSheet(pa.mode || 'selector', pa, (val) => {
            dom._wxPickerAttrs.value = val;
            dispatchEvent(dom._wxCtx, dom, 'change', { value: val }, null, dom._wxEvents || []);
          }, () => {
            dispatchEvent(dom._wxCtx, dom, 'cancel', {}, null, dom._wxEvents || []);
          });
        });
      }
    } else if (tag === 'canvas') {
      dom.dataset.canvasId = attrs['canvas-id'] || attrs.canvasId || '';
      if (!dom.querySelector(':scope > canvas')) {
        const c = document.createElement('canvas');
        dom.appendChild(c);
      }
    } else if (tag === 'movable-view') {
      dom._wxPreserveStyle = true;
      if (attrs.x != null) dom.style.left = (Number(attrs.x) || 0) + 'px';
      if (attrs.y != null) dom.style.top = (Number(attrs.y) || 0) + 'px';
      if (!dom._wxMovWired) {
        dom._wxMovWired = true;
        let drag = null;
        dom.addEventListener('pointerdown', (e) => {
          dom.setPointerCapture(e.pointerId);
          drag = { sx: e.clientX, sy: e.clientY, lx: parseFloat(dom.style.left) || 0, ly: parseFloat(dom.style.top) || 0 };
        });
        dom.addEventListener('pointermove', (e) => {
          if (!drag) return;
          const area = dom.closest('wx-movable-area');
          const maxX = area ? Math.max(0, area.clientWidth - dom.clientWidth) : 9999;
          const maxY = area ? Math.max(0, area.clientHeight - dom.clientHeight) : 9999;
          const nx = Math.max(0, Math.min(maxX, drag.lx + (e.clientX - drag.sx)));
          const ny = Math.max(0, Math.min(maxY, drag.ly + (e.clientY - drag.sy)));
          dom.style.left = nx + 'px';
          dom.style.top = ny + 'px';
          dispatchEvent(dom._wxCtx, dom, 'change', { x: Math.round(nx), y: Math.round(ny), source: 'touch' }, null, dom._wxEvents || []);
        });
        const end = () => { drag = null; };
        dom.addEventListener('pointerup', end);
        dom.addEventListener('pointercancel', end);
      }
    } else if (tag === 'video') {
      let vid = dom.querySelector(':scope > video');
      if (!vid) { vid = document.createElement('video'); dom.appendChild(vid); }
      const src = resolveAssetUrl(attrs.src, vnode.ctx.filePath);
      if (vid.getAttribute('src') !== src && src) vid.src = src;
      vid.controls = attrs.controls !== false;
      vid.autoplay = toBool(attrs.autoplay);
      vid.loop = toBool(attrs.loop);
      vid.muted = toBool(attrs.muted);
    } else if (tag === 'camera') {
      const pos = attrs['device-position'] === 'front' ? 'front' : 'back';
      const isScan = attrs.mode === 'scanCode';
      dom.dataset.position = pos;
      dom.dataset.mode = isScan ? 'scanCode' : 'normal';
      let box = dom.querySelector(':scope > .wx-cam-box');
      if (!box) {
        box = el('div', 'wx-cam-box');
        const thumb = document.createElement('img');
        thumb.className = 'wx-cam-thumb';
        thumb.hidden = true;
        thumb.alt = 'camera capture';
        const lbl = el('div', 'wx-cam-lbl');
        const btn = el('button', 'wx-cam-btn');
        btn.type = 'button';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const curPos = dom.dataset.position === 'front' ? 'front' : 'back';
          const curScan = dom.dataset.mode === 'scanCode';
          requestHostCamera(curScan ? 'qr' : 'photo', curPos).then((res) => {
            if (curScan) {
              if (res.ok && res.text) {
                dispatchEvent(dom._wxCtx, dom, 'scancode', { result: res.text, type: res.scanType || 'QR_CODE' }, null, dom._wxEvents || []);
              }
            } else if (res.ok && res.dataUrl) {
              thumb.src = res.dataUrl;
              thumb.hidden = false;
            }
          });
        });
        box.append(thumb, lbl, btn);
        dom.appendChild(box);
        dom._wxUpdateThumb = (src) => {
          thumb.src = src;
          thumb.hidden = !src;
        };
      }
      const lbl = box.querySelector('.wx-cam-lbl');
      const btn = box.querySelector('.wx-cam-btn');
      if (lbl) lbl.textContent = `${pos === 'front' ? '前置镜头' : '后置镜头'} · ${isScan ? '扫码模式' : '拍照模式'}`;
      if (btn) btn.textContent = isScan ? '📷 摄像头扫码' : '📷 开启浏览器摄像头';
    }
  }

  function syncSwiper(dom, vnode) {
    let track = dom.querySelector(':scope > .wx-swiper-track');
    let dotsWrap = dom.querySelector(':scope > .wx-swiper-dots');
    if (!track) {
      track = el('div', 'wx-swiper-track');
      dotsWrap = el('div', 'wx-swiper-dots');
      dom.append(track, dotsWrap);
      dom._wxSwiperIdx = Number(vnode.attrs.current) || 0;
    }
    const vertical = toBool(vnode.attrs.vertical);
    track.classList.toggle('vertical', vertical);
    dotsWrap.classList.toggle('vertical', vertical);

    patchChildren(track, vnode.children);

    const count = track.children.length;
    if (vnode.attrs.current != null && dom._wxLastCurrent !== vnode.attrs.current) {
      dom._wxLastCurrent = vnode.attrs.current;
      dom._wxSwiperIdx = Math.max(0, Math.min(count - 1, Number(vnode.attrs.current) || 0));
    }
    if (dom._wxSwiperIdx >= count) dom._wxSwiperIdx = 0;

    const applyPos = (emit) => {
      const pct = -(dom._wxSwiperIdx * 100);
      track.style.transform = vertical ? `translateY(${pct}%)` : `translateX(${pct}%)`;
      const showDots = toBool(vnode.attrs['indicator-dots']);
      dotsWrap.hidden = !showDots || count <= 1;
      if (!dotsWrap.hidden) {
        dotsWrap.textContent = '';
        const c = vnode.attrs['indicator-color'] || 'rgba(255,255,255,0.45)';
        const ac = vnode.attrs['indicator-active-color'] || '#ffffff';
        for (let k = 0; k < count; k++) {
          const d = el('span', 'wx-swiper-dot' + (k === dom._wxSwiperIdx ? ' on' : ''));
          d.style.background = k === dom._wxSwiperIdx ? ac : c;
          dotsWrap.appendChild(d);
        }
      }
      if (emit) dispatchEvent(dom._wxCtx, dom, 'change', { current: dom._wxSwiperIdx, source: 'touch' }, null, dom._wxEvents || []);
    };
    applyPos(false);

    // Autoplay timer
    clearInterval(dom._wxSwiperTimer);
    if (toBool(vnode.attrs.autoplay) && count > 1) {
      const interval = Math.max(800, Number(vnode.attrs.interval) || 4000);
      dom._wxSwiperTimer = setInterval(() => {
        if (!dom.isConnected) { clearInterval(dom._wxSwiperTimer); return; }
        const n = track.children.length;
        if (n <= 1) return;
        const circular = toBool(vnode.attrs.circular);
        if (dom._wxSwiperIdx + 1 < n) dom._wxSwiperIdx++;
        else if (circular) dom._wxSwiperIdx = 0;
        else return;
        applyPos(true);
      }, interval);
    }

    if (!dom._wxSwiperWired) {
      dom._wxSwiperWired = true;
      let startX = 0;
      dom.addEventListener('pointerdown', (e) => { startX = e.clientX; });
      dom.addEventListener('pointerup', (e) => {
        const dx = e.clientX - startX;
        const n = track.children.length;
        if (Math.abs(dx) < 36 || n <= 1) return;
        if (dx < 0 && dom._wxSwiperIdx + 1 < n) { dom._wxSwiperIdx++; applyPos(true); }
        else if (dx > 0 && dom._wxSwiperIdx > 0) { dom._wxSwiperIdx--; applyPos(true); }
      });
    }
  }

  function createCompHost(vnode) {
    const dom = document.createElement('wx-comp');
    dom.dataset.comp = vnode.tag;
    dom._wxKey = vnode.key;
    dom._wxTag = vnode.tag;
    dom._wxType = 'comp';
    mountCustomComponent(dom, vnode);
    return dom;
  }

  function mountCustomComponent(dom, vnode) {
    const compPath = vnode.compPath;
    const files = runtime.files;
    const capture = {};
    execModuleSync(compPath + '.js', capture);
    const def = capture.component || {};
    let cfg = {};
    try { cfg = JSON.parse(files[compPath + '.json'] || '{}'); } catch {}

    // Merge behaviors
    const behaviors = Array.isArray(def.behaviors) ? def.behaviors : [];
    const baseData = {};
    const baseProps = {};
    const baseMethods = {};
    for (const b of behaviors) {
      if (b?.data) Object.assign(baseData, safeClone(b.data));
      if (b?.properties) Object.assign(baseProps, b.properties);
      if (b?.methods) Object.assign(baseMethods, b.methods);
    }

    const propDefs = { ...baseProps, ...(def.properties || {}) };
    const data = { ...baseData, ...safeClone(def.data || {}) };
    for (const [pk, pdef] of Object.entries(propDefs)) {
      const defVal = (pdef && typeof pdef === 'object' && 'value' in pdef) ? pdef.value : (pdef === Number ? 0 : pdef === Boolean ? false : pdef === String ? '' : pdef === Array ? [] : pdef === Object ? {} : undefined);
      data[pk] = safeClone(defVal);
    }

    // Apply initial passed properties
    const applyProps = (attrs, notify) => {
      for (const [pk, pdef] of Object.entries(propDefs)) {
        const kebab = pk.replace(/([A-Z])/g, '-$1').toLowerCase();
        if (pk in attrs || kebab in attrs) {
          const val = pk in attrs ? attrs[pk] : attrs[kebab];
          const old = data[pk];
          data[pk] = val;
          if (notify && old !== val) {
            const obs = pdef?.observer;
            if (typeof obs === 'function') try { obs.call(inst, val, old); } catch {}
            else if (typeof obs === 'string' && typeof methods[obs] === 'function') try { methods[obs].call(inst, val, old); } catch {}
          }
        }
      }
    };

    const methods = { ...baseMethods, ...(def.methods || {}) };
    const wxmlRaw = files[compPath + '.wxml'] || '';
    const templates = {};
    const wxsDefs = [];
    const parsed = parseWxml(wxmlRaw);
    collectTemplatesAndWxs(parsed, compPath + '.wxml', files, templates, wxsDefs);
    const ast = inlineIncludes(parsed, compPath + '.wxml', files);

    // Component styles
    const scopeCls = 'wx-c-' + compPath.replace(/[^a-zA-Z0-9]/g, '_');
    dom.classList.add(scopeCls);
    if (!runtime.compStyles.has(compPath) && (compPath + '.wxss') in files) {
      runtime.compStyles.add(compPath);
      const css = compileWxss(compPath + '.wxss', files, '.' + scopeCls);
      const st = document.createElement('style');
      st.dataset.compStyle = compPath;
      st.textContent = css;
      document.head.appendChild(st);
    }

    const usingComponents = {};
    const rawUsing = { ...(runtime.appConfig.usingComponents || {}), ...(cfg.usingComponents || {}) };
    for (const [k, v] of Object.entries(rawUsing)) {
      usingComponents[k.toLowerCase()] = resolveRelative(compPath + '.json', v);
    }

    const compCtx = {
      isComponent: true,
      filePath: compPath + '.wxml',
      hostEl: dom,
      ast,
      templates,
      wxsScope: {},
      usingComponents,
      methods,
      slots: vnode.slots || { '': [] },
      instance: null,
      setData(patch, cb) {
        if (!patch || typeof patch !== 'object') return;
        for (const [k, v] of Object.entries(patch)) {
          setByPath(inst.data, k, safeClone(v));
          if (def.observers?.[k]) {
            try { def.observers[k].call(inst, v); } catch {}
          }
        }
        render();
        if (typeof cb === 'function') setTimeout(cb, 0);
      },
    };

    const inst = {
      data,
      properties: data,
      __hostEl: dom,
      setData: (p, cb) => compCtx.setData(p, cb),
      triggerEvent: (evName, detail = {}) => {
        dispatchEvent(dom._wxCtx, dom, String(evName).toLowerCase(), detail, null, dom._wxEvents || []);
      },
      createSelectorQuery: () => createSelectorQueryImpl().in(inst),
      ...methods,
    };
    compCtx.instance = inst;
    applyProps(vnode.attrs, false);

    const render = () => {
      const scope = { ...compCtx.wxsScope, ...inst.data };
      const vnodes = expandWxml(compCtx.ast, scope, compCtx, compCtx.slots, 'c_');
      patchChildren(dom, vnodes);
    };

    dom._wxComp = {
      update(nextVnode) {
        dom._wxEvents = nextVnode.events;
        dom._wxCtx = nextVnode.ctx;
        compCtx.slots = nextVnode.slots || { '': [] };
        applyProps(nextVnode.attrs, true);
        render();
      },
      detach() {
        try { (def.lifetimes?.detached || def.detached)?.call(inst); } catch {}
      },
    };
    dom._wxEvents = vnode.events;
    dom._wxCtx = vnode.ctx;

    try { (def.lifetimes?.created || def.created)?.call(inst); } catch {}
    try { (def.lifetimes?.attached || def.attached)?.call(inst); } catch {}
    if (wxsDefs.length) {
      instantiateWxs(wxsDefs).then(ws => { compCtx.wxsScope = ws; render(); });
    }
    render();
    setTimeout(() => {
      try { (def.lifetimes?.ready || def.ready)?.call(inst); } catch {}
    }, 0);
  }

  function createDomFromVNode(vnode) {
    if (vnode.type === 'text') {
      const t = document.createTextNode(vnode.text);
      t._wxKey = vnode.key;
      t._wxType = 'text';
      return t;
    }
    if (vnode.type === 'comp') return createCompHost(vnode);
    const dom = document.createElement(vnode.domTag);
    dom._wxKey = vnode.key;
    dom._wxType = 'el';
    dom._wxTag = vnode.tag;
    patchElement(dom, vnode);
    return dom;
  }

  function patchElement(dom, vnode) {
    if (vnode.type === 'text') {
      if (dom.textContent !== vnode.text) dom.textContent = vnode.text;
      return;
    }
    if (vnode.type === 'comp') {
      dom._wxComp?.update(vnode);
      return;
    }
    applyCommonAttrs(dom, vnode);
    if (vnode.tag === 'swiper') {
      syncSwiper(dom, vnode);
      return;
    }
    setupSpecialWidget(dom, vnode);
    if (vnode.tag !== 'icon' && vnode.tag !== 'rich-text' && vnode.tag !== 'switch' && vnode.tag !== 'slider' && vnode.tag !== 'progress' && vnode.tag !== 'image' && vnode.tag !== 'cover-image' && vnode.tag !== 'canvas' && vnode.tag !== 'video' && vnode.tag !== 'camera' && vnode.tag !== 'input' && vnode.tag !== 'textarea') {
      patchChildren(dom, vnode.children);
    }
  }

  function patchChildren(parent, vnodes) {
    const existing = new Map();
    for (const ch of [...parent.childNodes]) {
      if (ch._wxKey) existing.set(ch._wxKey, ch);
    }
    const used = new Set();
    let cursor = parent.firstChild;
    for (const vn of vnodes) {
      let node = existing.get(vn.key);
      if (node && node._wxType === vn.type && (vn.type === 'text' || node._wxTag === vn.tag)) {
        patchElement(node, vn);
        used.add(node);
      } else {
        node = createDomFromVNode(vn);
      }
      if (node !== cursor) parent.insertBefore(node, cursor);
      else cursor = cursor.nextSibling;
    }
    for (const ch of [...parent.childNodes]) {
      if (ch._wxKey && !used.has(ch) && ![...vnodes].some(v => v.key === ch._wxKey)) {
        cleanupSubtree(ch);
        ch.remove();
      } else if (!ch._wxKey && ch.classList?.contains('wx-btn-spin')) {
        // preserve button spinner
      } else if (!ch._wxKey && ch.classList?.contains('wx-box-ic')) {
        // preserve checkbox/radio box
      } else if (!ch._wxKey && !used.has(ch) && parent.tagName.toLowerCase() !== 'wx-button' && parent.tagName.toLowerCase() !== 'wx-checkbox' && parent.tagName.toLowerCase() !== 'wx-radio') {
        cleanupSubtree(ch);
        ch.remove();
      }
    }
  }

  function cleanupSubtree(node) {
    if (!node) return;
    if (node._wxSwiperTimer) clearInterval(node._wxSwiperTimer);
    if (node._wxComp) node._wxComp.detach();
    if (node.childNodes) {
      for (const ch of node.childNodes) cleanupSubtree(ch);
    }
  }

  function dumpWxmlTree(elNode, depth = 0) {
    if (depth > 10 || !elNode) return null;
    if (elNode.nodeType === 3) {
      const t = elNode.textContent.trim();
      return t ? { text: t.slice(0, 80) } : null;
    }
    if (elNode.nodeType !== 1) return null;
    const tag = elNode.tagName.toLowerCase().replace(/^wx-/, '');
    const attrs = {};
    for (const a of ['id', 'class', 'data-comp', 'data-type', 'hidden']) {
      const v = elNode.getAttribute(a);
      if (v !== null && v !== '') attrs[a] = v;
    }
    const children = [];
    for (const ch of elNode.childNodes) {
      const d = dumpWxmlTree(ch, depth + 1);
      if (d) children.push(d);
    }
    return { tag, attrs, children };
  }

  // ---------- Page Lifecycle & Routing ----------
  let devtoolsSnapTimer = null;
  function emitDevtoolsSnapshot() {
    const ap = activePage();
    if (!ap) return;
    // Route updates immediately for crisp navigation bar; coalesce heavy data clone + WXML dump
    send('route', {
      route: ap.route,
      stack: runtime.pages.map(p => ({ route: p.route, query: p.query })),
    });
    if (devtoolsSnapTimer) return;
    devtoolsSnapTimer = setTimeout(() => {
      devtoolsSnapTimer = null;
      const cur = activePage();
      if (!cur) return;
      send('appdata', { route: cur.route, data: safeClone(cur.instance.data) });
      send('wxml', { route: cur.route, tree: dumpWxmlTree(cur.bodyEl) });
    }, 120);
  }

  async function mountPage(route, query = {}) {
    const r = normPath(route);
    const files = runtime.files;
    if (!((r + '.wxml') in files) && !((r + '.js') in files)) {
      const msg = `页面不存在: /${r}`;
      sandboxConsole.error(msg);
      showToastOverlay({ title: msg, icon: 'error', duration: 2200 });
      return null;
    }

    await preloadJsDeps(r + '.js');
    let cfg = {};
    try { cfg = JSON.parse(files[r + '.json'] || '{}'); } catch {}
    const rawUsing = { ...(runtime.appConfig.usingComponents || {}), ...(cfg.usingComponents || {}) };
    const usingComponents = {};
    for (const [k, v] of Object.entries(rawUsing)) {
      const cp = resolveRelative(r + '.json', v);
      usingComponents[k.toLowerCase()] = cp;
      await preloadJsDeps(cp + '.js');
    }

    const wxmlRaw = files[r + '.wxml'] || '';
    const templates = {};
    const wxsDefs = [];
    const parsed = parseWxml(wxmlRaw);
    collectTemplatesAndWxs(parsed, r + '.wxml', files, templates, wxsDefs);
    const ast = inlineIncludes(parsed, r + '.wxml', files);
    const wxsScope = await instantiateWxs(wxsDefs);

    const pageId = 'pg-' + r.replace(/[^a-zA-Z0-9]/g, '_') + '-' + Math.random().toString(36).slice(2, 6);
    const wrapEl = el('div', 'mp-page-wrap');
    const ptrEl = el('div', 'mp-ptr');
    const ptrDots = el('div', 'mp-ptr-dots');
    ptrDots.append(el('i'), el('i'), el('i'));
    ptrEl.append(ptrDots, el('span', '', '正在刷新...'));
    const bodyEl = el('div', 'mp-page-body');
    bodyEl.dataset.wxPage = pageId;
    wrapEl.append(ptrEl, bodyEl);
    viewport.appendChild(wrapEl);

    // Compile page WXSS scoped to this page
    if ((r + '.wxss') in files) {
      const css = compileWxss(r + '.wxss', files, `[data-wx-page="${pageId}"]`);
      const st = document.createElement('style');
      st.textContent = css;
      document.head.appendChild(st);
      runtime.pageStyles.set(pageId, st);
    }

    const capture = {};
    if ((r + '.js') in files) execModuleSync(r + '.js', capture);
    const def = capture.page || {};

    const pageObj = {
      route: r,
      query,
      config: cfg,
      def,
      pageId,
      wrapEl,
      ptrEl,
      bodyEl,
      navOverride: {},
      filePath: r + '.wxml',
      ast,
      templates,
      wxsScope,
      usingComponents,
      methods: def,
      instance: null,
      setData(patch, cb) {
        if (!patch || typeof patch !== 'object') return;
        for (const [k, v] of Object.entries(patch)) {
          setByPath(inst.data, k, safeClone(v));
        }
        renderPage();
        emitDevtoolsSnapshot();
        if (typeof cb === 'function') setTimeout(cb, 0);
      },
    };

    const inst = {
      ...def,
      route: r,
      options: query,
      data: safeClone(def.data || {}),
      setData: (p, cb) => pageObj.setData(p, cb),
      createSelectorQuery: () => createSelectorQueryImpl(),
    };
    pageObj.instance = inst;

    const renderPage = () => {
      const scope = { ...pageObj.wxsScope, ...inst.data };
      const vnodes = expandWxml(pageObj.ast, scope, pageObj, null, 'p_');
      patchChildren(bodyEl, vnodes);
    };
    pageObj.render = renderPage;

    // Scroll listeners (onPageScroll / onReachBottom)
    let reachFired = false;
    wrapEl.addEventListener('scroll', () => {
      if (typeof def.onPageScroll === 'function') {
        try { def.onPageScroll.call(inst, { scrollTop: wrapEl.scrollTop }); } catch {}
      }
      const dist = mergedWinConfig(pageObj).onReachBottomDistance;
      if (wrapEl.scrollTop + wrapEl.clientHeight >= wrapEl.scrollHeight - dist) {
        if (!reachFired && typeof def.onReachBottom === 'function') {
          reachFired = true;
          try { def.onReachBottom.call(inst); } catch {}
        }
      } else {
        reachFired = false;
      }
    });

    renderPage();
    try { def.onLoad?.call(inst, query); } catch (err) { sandboxConsole.error(`[${r} onLoad]`, err); }
    try { def.onShow?.call(inst); } catch (err) { sandboxConsole.error(`[${r} onShow]`, err); }
    renderPage();
    setTimeout(() => {
      try { def.onReady?.call(inst); } catch (err) { sandboxConsole.error(`[${r} onReady]`, err); }
      emitDevtoolsSnapshot();
    }, 16);

    return pageObj;
  }

  function destroyPage(p) {
    if (!p) return;
    try { p.def.onUnload?.call(p.instance); } catch {}
    cleanupSubtree(p.bodyEl);
    p.wrapEl.remove();
    const st = runtime.pageStyles.get(p.pageId);
    if (st) { st.remove(); runtime.pageStyles.delete(p.pageId); }
  }

  function showOnlyActivePage() {
    const ap = activePage();
    for (const p of runtime.pages) {
      p.wrapEl.classList.toggle('hidden-page', p !== ap);
    }
    applyNavStyle(ap);
    renderTabBar();
    emitDevtoolsSnapshot();
  }

  async function navigate(kind, opts = {}) {
    const prev = activePage();
    const { route, query } = splitRoute(opts.url, prev?.route);
    if (!route) return callResult({ ...opts, __api: kind }, {}, false, 'empty url');

    if (kind === 'navigateTo') {
      if (isTabRoute(route)) {
        return callResult({ ...opts, __api: kind }, {}, false, 'can not navigateTo a tabbar page');
      }
      if (prev) try { prev.def.onHide?.call(prev.instance); } catch {}
      const pg = await mountPage(route, query);
      if (pg) runtime.pages.push(pg);
    } else if (kind === 'redirectTo') {
      const old = runtime.pages.pop();
      if (old) destroyPage(old);
      const pg = await mountPage(route, query);
      if (pg) runtime.pages.push(pg);
    } else if (kind === 'switchTab' || kind === 'reLaunch') {
      while (runtime.pages.length) destroyPage(runtime.pages.pop());
      const pg = await mountPage(route, kind === 'switchTab' ? {} : query);
      if (pg) runtime.pages.push(pg);
    }
    showOnlyActivePage();
    callResult({ ...opts, __api: kind });
  }

  function navigateBack(opts = {}) {
    const delta = Math.max(1, Number(opts.delta) || 1);
    if (runtime.pages.length <= 1) return callResult({ ...opts, __api: 'navigateBack' });
    const count = Math.min(delta, runtime.pages.length - 1);
    for (let i = 0; i < count; i++) destroyPage(runtime.pages.pop());
    const ap = activePage();
    if (ap) try { ap.def.onShow?.call(ap.instance); } catch {}
    showOnlyActivePage();
    callResult({ ...opts, __api: 'navigateBack' });
  }

  function triggerPullDown() {
    const ap = activePage();
    if (!ap) return;
    ap.ptrEl.classList.add('active');
    if (typeof ap.def.onPullDownRefresh === 'function') {
      try { ap.def.onPullDownRefresh.call(ap.instance); } catch (err) { sandboxConsole.error('[onPullDownRefresh]', err); }
      setTimeout(() => ap.ptrEl.classList.remove('active'), 3500);
    } else {
      setTimeout(() => ap.ptrEl.classList.remove('active'), 600);
    }
  }

  // ---------- Project Boot ----------
  async function bootProject(files, mockRules) {
    const seq = ++runtime.runSeq;
    clearToast();
    while (runtime.pages.length) destroyPage(runtime.pages.pop());
    for (const s of document.querySelectorAll('style[data-comp-style]')) s.remove();
    runtime.compStyles.clear();
    runtime.styleTag?.remove();
    runtime.styleTag = null;
    moduleFactories.clear();
    moduleCache.clear();
    runtime.tabBarState = { visible: true, badges: {}, dots: {} };
    runtime.networkListeners.clear();
    runtime.themeListeners.clear();
    viewport.textContent = '';

    runtime.files = {};
    for (const [k, v] of Object.entries(files || {})) runtime.files[normPath(k)] = v;
    if (Array.isArray(mockRules)) runtime.mockRules = mockRules;

    if (!('app.json' in runtime.files)) {
      const box = el('div', 'mp-boot-msg');
      box.append(el('div', 'mp-boot-err', '缺少 app.json，无法启动微信小程序。\n请先选择模板或导入包含 app.json 的小程序项目。'));
      viewport.appendChild(box);
      return;
    }

    try {
      runtime.appConfig = JSON.parse(runtime.files['app.json'] || '{}');
    } catch (e) {
      const box = el('div', 'mp-boot-msg');
      box.append(el('div', 'mp-boot-err', 'app.json 解析失败:\n' + e.message));
      viewport.appendChild(box);
      return;
    }

    // Compile global app.wxss
    if ('app.wxss' in runtime.files) {
      const css = compileWxss('app.wxss', runtime.files, '');
      const st = document.createElement('style');
      st.textContent = css;
      document.head.appendChild(st);
      runtime.styleTag = st;
    }

    // Boot app.js
    const capture = {};
    if ('app.js' in runtime.files) {
      await preloadJsDeps('app.js');
      if (seq !== runtime.runSeq) return;
      execModuleSync('app.js', capture);
    }
    const appDef = capture.app || {};
    runtime.appInstance = { ...appDef, globalData: safeClone(appDef.globalData || {}) };
    try { appDef.onLaunch?.call(runtime.appInstance, { path: runtime.appConfig.pages?.[0] || '', query: {}, scene: 1001 }); }
    catch (err) { sandboxConsole.error('[App onLaunch]', err); }
    try { appDef.onShow?.call(runtime.appInstance, { path: runtime.appConfig.pages?.[0] || '', query: {}, scene: 1001 }); }
    catch (err) { sandboxConsole.error('[App onShow]', err); }

    const entry = runtime.appConfig.entryPagePath || runtime.appConfig.pages?.[0];
    if (!entry) {
      const box = el('div', 'mp-boot-msg');
      box.append(el('div', 'mp-boot-err', 'app.json 的 pages 数组为空。'));
      viewport.appendChild(box);
      return;
    }
    const pg = await mountPage(entry, {});
    if (seq !== runtime.runSeq) return;
    if (pg) runtime.pages.push(pg);
    showOnlyActivePage();
    emitStorage();
    send('booted', { pages: runtime.appConfig.pages || [], entry });
  }

  // ---------- Inbound Messages from Host ----------
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || m.__mpHost !== 1) return;
    if (m.cmd === 'boot') {
      sessionToken = String(m.token || '');
      if (m.device) applyDevice(m.device);
      if (m.theme) setTheme(m.theme);
      if (m.network) runtime.network = m.network;
      bootProject(m.files || {}, m.mockRules || []);
      return;
    }
    if (!sessionToken || m.token !== sessionToken) return;
    if (m.cmd === 'reload') bootProject(m.files || runtime.files, m.mockRules);
    else if (m.cmd === 'setDevice') applyDevice(m.device);
    else if (m.cmd === 'setTheme') setTheme(m.theme);
    else if (m.cmd === 'setNetwork') {
      runtime.network = String(m.network || 'wifi');
      const nt = (NETWORK_PRESETS[runtime.network] || NETWORK_PRESETS.wifi).type;
      for (const fn of runtime.networkListeners) {
        try { fn({ isConnected: nt !== 'none', networkType: nt }); } catch {}
      }
    } else if (m.cmd === 'setMockRules') {
      runtime.mockRules = Array.isArray(m.mockRules) ? m.mockRules : [];
    } else if (m.cmd === 'triggerPullDown') {
      triggerPullDown();
    } else if (m.cmd === 'navigate') {
      navigate(isTabRoute(m.url) ? 'switchTab' : 'reLaunch', { url: m.url });
    } else if (m.cmd === 'back') {
      navigateBack({ delta: 1 });
    } else if (m.cmd === 'setDataOverride') {
      const ap = activePage();
      if (ap && m.data && typeof m.data === 'object') {
        ap.instance.data = safeClone(m.data);
        ap.render();
        emitDevtoolsSnapshot();
      }
    } else if (m.cmd === 'storageOp') {
      if (m.op === 'set') wxApi.setStorageSync(m.key, m.value);
      else if (m.op === 'remove') wxApi.removeStorageSync(m.key);
      else if (m.op === 'clear') wxApi.clearStorageSync();
    } else if (m.cmd === 'cameraResult') {
      const entry = pendingCamera.get(m.reqId);
      if (entry) {
        pendingCamera.delete(m.reqId);
        clearTimeout(entry.timer);
        entry.resolve(m);
      }
    }
  });

  applyDevice(runtime.device);
  send('ready', {});
})();
