/* 受限声明式自定义卡片（HB-045）：用户用 JSON 描述一张卡片，这里只认白名单里的元素、属性、表达式和格式。
 * 不用 eval / Function，不加载任何代码或网上的东西，所有文字最后都用 textContent 放进页面（见 app.js 的 widgetDom）。
 *
 * 卡片格式（v1）：
 *   { "v": 1, "data": { 自己的数据（纯 JSON） }, "view": 元素 }
 * 元素是只有一个「种类」键的对象，其余是这个种类允许的属性：
 *   { "text": "模板" }  { "big": "模板" }  { "icon": "模板" }        文字、大号数字、图标（emoji）
 *   { "row": [元素…] }  { "col": [元素…] }                          横排、竖排
 *   { "bar": "表达式" }                                              进度条（0–1，或者给 max）
 *   { "link": "https://…", "label": "模板" }                        链接（只能 http / https）
 *   { "list": "表达式", "item": 元素 }                               把数组的每一项画一遍（项里用 it、i）
 *   { "hr": true }  { "space": 数字 }                               分隔线、空白
 *   每个元素都可以有 "when": "表达式"：算出来是假就不画。
 * 模板是文字里夹 {{ 表达式 | 格式:参数 }}。表达式只有：数字、'文字'、名字路径（now.hour、data.goal、it.title、data.items.0）、
 *   + - * / %、比较、&& || !、a ? b : c、括号。名字只有 now、data、src（数据卡用，HB-046）、it 和 i（只在 list 里）。
 *   只读自己的属性，不能碰 __proto__ / constructor / prototype；每次画有计算量上限。
 * 格式（过滤器）见 FILTERS。
 *
 *   HBWidget.compile(text)            → { ok, spec, errors, usesNow }  解析 + 检查（有缓存）
 *   HBWidget.check(spec)              → errors：[{ path, code, arg }]
 *   HBWidget.render(spec, scope, opt) → { ok, tree, errors, truncated }  scope：{ now: 毫秒, src }；opt：{ lang }
 *   HBWidget.evalTemplate(text, scope, opt) → 文字（测试用）
 * 页面里是 HBWidget；Node 里 require。 */
(function (g) {
  'use strict';
  const V = 1;
  const MAX_SPEC = 8000, MAX_DEPTH = 8, MAX_NODES = 120, MAX_OUT = 400, MAX_TPL = 300, MAX_EXPR = 200, MAX_PARTS = 12,
    MAX_LIST = 50, MAX_DATA_DEPTH = 6, MAX_STEPS = 20000, MAX_TEXT = 500, MAX_ERRORS = 20;
  const ROOTS = ['now', 'data', 'src'], ITEM_ROOTS = ['it', 'i'];
  const BAD_NAMES = new Set(['__proto__', 'constructor', 'prototype', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);
  const SIZES = ['xs', 's', 'm', 'l', 'xl', 'xxl'], TONES = ['default', 'muted', 'accent', 'good', 'warn', 'bad'], WEIGHTS = ['normal', 'bold'];
  const ALIGN_T = ['start', 'center', 'end'], ALIGN_B = ['start', 'center', 'end', 'stretch', 'baseline'], JUSTIFY = ['start', 'center', 'end', 'between', 'around'];
  const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const plain = (o) => { const p = Object.getPrototypeOf(o); return p === Object.prototype || p === null; };

  /* ---------- 属性白名单 ---------- */
  const TEXTP = { size: SIZES, tone: TONES, weight: WEIGHTS, align: ALIGN_T, lines: [1, 6] };
  const BOXP = { gap: [0, 32], align: ALIGN_B, justify: JUSTIFY, wrap: 'bool' };
  const KINDS = {
    text: { v: 'tpl', p: TEXTP },
    big: { v: 'tpl', p: TEXTP },
    icon: { v: 'tpl', p: { size: SIZES } },
    row: { v: 'kids', p: BOXP },
    col: { v: 'kids', p: BOXP },
    bar: { v: 'expr', p: { max: 'expr', tone: TONES, label: 'tpl' } },
    link: { v: 'url', p: { label: 'tpl', size: SIZES, tone: TONES, weight: WEIGHTS } },
    list: { v: 'expr', p: { item: 'node', empty: 'tpl', max: [1, MAX_LIST], dir: ['col', 'row'], gap: [0, 32], wrap: 'bool' } },
    hr: { v: 'true', p: {} },
    space: { v: [0, 48], p: {} },
  };

  /* ---------- 表达式：词法 ---------- */
  /* 语法错误只带代码和参数，文字由页面按语言给（app.js 的 WG_MSG） */
  const syn = (code, arg) => { const e = new SyntaxError(code); e.code = code; if (arg !== undefined) e.arg = arg; return e; };
  function lex(src) {
    const out = []; let i = 0;
    const err = (c, a) => { throw syn(c, a); };
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      const prev = out[out.length - 1], afterDot = prev && prev.t === 'op' && prev.v === '.';
      if (afterDot && /[0-9]/.test(c)) { const m = /^\d+/.exec(src.slice(i)); out.push({ t: 'num', v: +m[0] }); i += m[0].length; continue; } // a.1.2：序号
      const before = out[out.length - 2], afterName = prev && (prev.t === 'id' || (prev.t === 'num' && before && before.t === 'op' && before.v === '.')); // 名字或序号后面的「.」是取属性
      if (/[0-9]/.test(c) || (c === '.' && !afterName && /[0-9]/.test(src[i + 1] || ''))) {
        const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i)); out.push({ t: 'num', v: +m[0] }); i += m[0].length; continue;
      }
      if (c === '"' || c === "'") {
        let j = i + 1, s = '';
        while (j < src.length && src[j] !== c) { if (src[j] === '\\' && j + 1 < src.length) { s += src[j + 1]; j += 2; } else s += src[j++]; }
        if (j >= src.length) err('quote');
        out.push({ t: 'str', v: s }); i = j + 1; continue;
      }
      if (/[A-Za-z_$一-鿿]/.test(c)) {
        const m = /^[A-Za-z_$一-鿿][\w$一-鿿]*/.exec(src.slice(i)); out.push({ t: 'id', v: m[0] }); i += m[0].length; continue;
      }
      const two = src.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two }); i += 2; if (src[i] === '=' && (two === '==' || two === '!=')) i++; continue; }
      if ('+-*/%<>!?:()|,.'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
      err('char', c);
    }
    out.push({ t: 'end' });
    return out;
  }

  /* ---------- 表达式：语法（递归下降，结果是一棵小树） ---------- */
  function parseExpr(src) {
    if (typeof src !== 'string') throw syn('not-text');
    if (src.length > MAX_EXPR) throw syn('expr-long', MAX_EXPR);
    const tk = lex(src); let p = 0;
    const peek = () => tk[p], next = () => tk[p++];
    const isOp = (v) => tk[p].t === 'op' && tk[p].v === v;
    const want = (v) => { if (!isOp(v)) throw syn('expect', v); p++; };
    function primary() {
      const t = next();
      if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
      if (t.t === 'op' && t.v === '(') { const e = piped(); want(')'); return e; } // 括号里也可以用格式：(data.a | len) - 1
      if (t.t === 'id') {
        if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' };
        if (t.v === 'null') return { k: 'lit', v: null };
        const path = [t.v];
        while (isOp('.')) {
          p++; const s = next();
          if (s.t === 'id') path.push(s.v);
          else if (s.t === 'num' && Number.isInteger(s.v) && s.v >= 0) path.push(s.v);
          else throw syn('dot');
        }
        for (const s of path) if (typeof s === 'string' && BAD_NAMES.has(s)) throw syn('bad-name', s);
        return { k: 'path', path };
      }
      throw t.t === 'end' ? syn('incomplete') : syn('unexpected', t.v);
    }
    function unary() {
      if (isOp('!')) { p++; return { k: 'not', a: unary() }; }
      if (isOp('-')) { p++; return { k: 'neg', a: unary() }; }
      if (isOp('+')) { p++; return { k: 'pos', a: unary() }; }
      return primary();
    }
    const bin = (ops, sub) => () => { let a = sub(); while (tk[p].t === 'op' && ops.includes(tk[p].v)) { const op = next().v; a = { k: 'bin', op, a, b: sub() }; } return a; };
    const mul = bin(['*', '/', '%'], unary), add = bin(['+', '-'], mul), cmp = bin(['<', '<=', '>', '>='], add), eq = bin(['==', '!='], cmp);
    const and = bin(['&&'], eq), or = bin(['||'], and);
    function ternary() {
      const c = or();
      if (isOp('?')) { p++; const a = ternary(); want(':'); const b = ternary(); return { k: 'if', c, a, b }; }
      return c;
    }
    function piped() {
      let e = ternary();
      while (isOp('|')) {
        p++; const n = next();
        if (n.t !== 'id' || !own(FILTERS, n.v)) throw n.t === 'id' ? syn('filter', n.v) : syn('filter-name');
        const args = [];
        if (isOp(':')) { p++; args.push(or()); while (isOp(',')) { p++; args.push(or()); } }
        const f = FILTERS[n.v];
        if (args.length < f.min || args.length > f.max) throw syn('filter-args', n.v);
        e = { k: 'f', name: n.v, a: e, args };
      }
      return e;
    }
    const e = piped();
    if (peek().t !== 'end') throw syn('unexpected', peek().v);
    return e;
  }

  /* 模板：'剩 {{ data.trip | until }} 天' → [文字, 表达式, 文字…] */
  function parseTpl(s) {
    if (typeof s !== 'string') throw syn('not-text');
    if (s.length > MAX_TPL) throw syn('tpl-long', MAX_TPL);
    const parts = []; let i = 0, n = 0;
    while (i < s.length) {
      const a = s.indexOf('{{', i);
      if (a < 0) { parts.push(s.slice(i)); break; }
      if (a > i) parts.push(s.slice(i, a));
      const b = s.indexOf('}}', a + 2);
      if (b < 0) throw syn('braces');
      if (++n > MAX_PARTS) throw syn('too-many-expr', MAX_PARTS);
      parts.push(parseExpr(s.slice(a + 2, b)));
      i = b + 2;
    }
    return parts;
  }

  /* 树里用到的名字（检查用）和有没有用到今天的日期 */
  function names(e, out) {
    if (!e || typeof e !== 'object') return out;
    if (e.k === 'path') out.add(e.path[0]);
    if (e.k === 'f' && (e.name === 'until' || e.name === 'since' || e.name === 'rel')) out.add('now');
    for (const x of [e.a, e.b, e.c]) names(x, out);
    for (const x of e.args || []) names(x, out);
    return out;
  }

  /* ---------- 求值 ---------- */
  function Ctx(scope, opt) {
    this.scope = scope; this.steps = 0; this.lang = (opt && opt.lang) || 'zh-CN';
    this.nowMs = typeof scope.now === 'number' ? scope.now : Date.now();
  }
  Ctx.prototype.tick = function () { if (++this.steps > MAX_STEPS) throw new RangeError('steps'); };
  function lookup(cx, path) {
    let v;
    const r = path[0];
    if (r === 'now') v = nowObj(cx.nowMs);
    else if (own(cx.scope, r)) v = cx.scope[r];
    else return null;
    for (let k = 1; k < path.length; k++) {
      cx.tick();
      const s = path[k];
      if (Array.isArray(v)) { if (typeof s !== 'number' || s >= v.length) return null; v = v[s]; }
      else if (isObj(v) && plain(v)) { const key = String(s); if (BAD_NAMES.has(key) || !own(v, key)) return null; v = v[key]; }
      else return null;
    }
    return v === undefined ? null : v;
  }
  function nowObj(ms) {
    const d = new Date(ms);
    return { t: ms, year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: d.getDay(), hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds() };
  }
  const truthy = (v) => !(v === null || v === false || v === 0 || v === '' || (typeof v === 'number' && isNaN(v)) || (Array.isArray(v) && !v.length));
  const fin = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : null);
  const toNum = (v) => typeof v === 'number' ? v : typeof v === 'boolean' ? +v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : null;
  function ev(e, cx) {
    cx.tick();
    switch (e.k) {
      case 'lit': return e.v;
      case 'path': return lookup(cx, e.path);
      case 'not': return !truthy(ev(e.a, cx));
      case 'neg': { const n = toNum(ev(e.a, cx)); return n === null ? null : -n; }
      case 'pos': return toNum(ev(e.a, cx));
      case 'if': return truthy(ev(e.c, cx)) ? ev(e.a, cx) : ev(e.b, cx);
      case 'f': return FILTERS[e.name].run(ev(e.a, cx), e.args.map(x => ev(x, cx)), cx);
      case 'bin': {
        if (e.op === '&&') { const a = ev(e.a, cx); return truthy(a) ? ev(e.b, cx) : a; }
        if (e.op === '||') { const a = ev(e.a, cx); return truthy(a) ? a : ev(e.b, cx); }
        const a = ev(e.a, cx), b = ev(e.b, cx);
        if (e.op === '==' || e.op === '!=') { const same = a === b || (toNum(a) !== null && toNum(a) === toNum(b) && typeof a !== 'boolean' && typeof b !== 'boolean'); return e.op === '==' ? same : !same; }
        if (e.op === '+' && (typeof a === 'string' || typeof b === 'string')) return (str(a) + str(b)).slice(0, MAX_TEXT);
        if (['<', '<=', '>', '>='].includes(e.op) && typeof a === 'string' && typeof b === 'string') return e.op === '<' ? a < b : e.op === '<=' ? a <= b : e.op === '>' ? a > b : a >= b;
        const x = toNum(a), y = toNum(b);
        if (x === null || y === null) return ['<', '<=', '>', '>='].includes(e.op) ? false : null;
        switch (e.op) {
          case '+': return fin(x + y); case '-': return fin(x - y); case '*': return fin(x * y);
          case '/': return fin(x / y); case '%': return fin(x % y);
          case '<': return x < y; case '<=': return x <= y; case '>': return x > y; case '>=': return x >= y;
        }
      }
    }
    return null;
  }
  function str(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(+v.toPrecision(12)) : '';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'string') return v;
    return '';
  }

  /* ---------- 日期 ---------- */
  function toDate(v, cx) {
    if (isObj(v) && typeof v.t === 'number') v = v.t;
    if (typeof v === 'number' && Number.isFinite(v)) return new Date(v);
    if (typeof v !== 'string') return null;
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v.trim());
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    const md = /^(\d{1,2})-(\d{1,2})$/.exec(v.trim()); // 每年的这一天：今年过了就是明年
    if (md && cx) {
      const now = new Date(cx.nowMs), y = now.getFullYear(), t0 = new Date(y, now.getMonth(), now.getDate());
      let d = new Date(y, +md[1] - 1, +md[2]); if (d < t0) d = new Date(y + 1, +md[1] - 1, +md[2]);
      return d;
    }
    if (!/^\d{4}-\d{2}-\d{2}T/.test(v.trim())) return null;
    const d = new Date(v.trim());
    return isNaN(d) ? null : d;
  }
  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayDiff = (a, b) => Math.round((dayStart(a) - dayStart(b)) / 86400000);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  function fmtDate(d, f, lang) {
    const name = (o) => { try { return new Intl.DateTimeFormat(lang, o).format(d); } catch (_) { return ''; } };
    return f.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A/g, (t) => {
      switch (t) {
        case 'YYYY': return String(d.getFullYear()); case 'YY': return pad(d.getFullYear() % 100);
        case 'MMMM': return name({ month: 'long' }); case 'MMM': return name({ month: 'short' });
        case 'MM': return pad(d.getMonth() + 1); case 'M': return String(d.getMonth() + 1);
        case 'DD': return pad(d.getDate()); case 'D': return String(d.getDate());
        case 'dddd': return name({ weekday: 'long' }); case 'ddd': return name({ weekday: 'short' });
        case 'HH': return pad(d.getHours()); case 'H': return String(d.getHours());
        case 'hh': return pad(d.getHours() % 12 || 12); case 'h': return String(d.getHours() % 12 || 12);
        case 'mm': return pad(d.getMinutes()); case 'ss': return pad(d.getSeconds());
        case 'A': return d.getHours() < 12 ? 'AM' : 'PM';
      }
      return t;
    });
  }
  const nf = (lang, o) => { try { return new Intl.NumberFormat(lang, o); } catch (_) { return new Intl.NumberFormat('en', o); } };
  const digits = (x, d) => { const n = toNum(x); return n === null ? d : Math.max(0, Math.min(6, Math.round(n))); };

  /* ---------- 格式（过滤器）：名字 → { min, max 参数个数, run(值, 参数, cx) } ---------- */
  const FILTERS = {
    date: { min: 0, max: 1, run: (v, [f], cx) => { const d = toDate(v, cx); return d ? fmtDate(d, typeof f === 'string' ? f.slice(0, 40) : 'YYYY-MM-DD', cx.lang) : ''; } },
    time: { min: 0, max: 0, run: (v, a, cx) => { const d = toDate(v, cx); return d ? fmtDate(d, 'HH:mm', cx.lang) : ''; } },
    until: { min: 0, max: 0, run: (v, a, cx) => { const d = toDate(v, cx); return d ? dayDiff(d, new Date(cx.nowMs)) : null; } },
    since: { min: 0, max: 0, run: (v, a, cx) => { const d = toDate(v, cx); return d ? dayDiff(new Date(cx.nowMs), d) : null; } },
    rel: { min: 0, max: 0, run: (v, a, cx) => {
      const d = toDate(v, cx); if (!d) return '';
      const n = dayDiff(d, new Date(cx.nowMs));
      try { return new Intl.RelativeTimeFormat(cx.lang, { numeric: 'auto' }).format(n, 'day'); } catch (_) { return String(n); }
    } },
    num: { min: 0, max: 1, run: (v, [d], cx) => { const n = toNum(v); return n === null ? '' : nf(cx.lang, { maximumFractionDigits: digits(d, 2) }).format(n); } },
    pct: { min: 0, max: 1, run: (v, [d], cx) => { const n = toNum(v); return n === null ? '' : nf(cx.lang, { style: 'percent', maximumFractionDigits: digits(d, 0) }).format(n); } },
    fixed: { min: 0, max: 1, run: (v, [d]) => { const n = toNum(v); return n === null ? '' : n.toFixed(digits(d, 0)); } },
    round: { min: 0, max: 0, run: (v) => { const n = toNum(v); return n === null ? null : Math.round(n); } },
    floor: { min: 0, max: 0, run: (v) => { const n = toNum(v); return n === null ? null : Math.floor(n); } },
    ceil: { min: 0, max: 0, run: (v) => { const n = toNum(v); return n === null ? null : Math.ceil(n); } },
    abs: { min: 0, max: 0, run: (v) => { const n = toNum(v); return n === null ? null : Math.abs(n); } },
    clamp: { min: 2, max: 2, run: (v, [a, b]) => { const n = toNum(v), lo = toNum(a), hi = toNum(b); return n === null || lo === null || hi === null ? null : Math.min(Math.max(n, lo), hi); } },
    upper: { min: 0, max: 0, run: (v) => str(v).toUpperCase() },
    lower: { min: 0, max: 0, run: (v) => str(v).toLowerCase() },
    trim: { min: 0, max: 0, run: (v) => str(v).trim() },
    default: { min: 1, max: 1, run: (v, [d]) => (v === null || v === '' || (typeof v === 'number' && isNaN(v)) ? d : v) },
    len: { min: 0, max: 0, run: (v) => Array.isArray(v) ? v.length : typeof v === 'string' ? [...v].length : isObj(v) ? Object.keys(v).length : 0 },
    first: { min: 0, max: 0, run: (v) => Array.isArray(v) ? (v.length ? v[0] : null) : typeof v === 'string' ? [...v][0] || '' : null },
    last: { min: 0, max: 0, run: (v) => Array.isArray(v) ? (v.length ? v[v.length - 1] : null) : typeof v === 'string' ? [...v].pop() || '' : null },
    join: { min: 0, max: 1, run: (v, [s]) => Array.isArray(v) ? v.slice(0, MAX_LIST).map(str).join(typeof s === 'string' ? s : ', ').slice(0, MAX_TEXT) : str(v) },
    slice: { min: 1, max: 2, run: (v, [a, b]) => {
      const x = toNum(a), y = b === undefined ? undefined : toNum(b);
      if (x === null || y === null) return v;
      return Array.isArray(v) ? v.slice(x, y) : typeof v === 'string' ? [...v].slice(x, y).join('') : v;
    } },
    pad: { min: 1, max: 2, run: (v, [w, c]) => { const n = Math.max(0, Math.min(20, toNum(w) || 0)); return str(v).padStart(n, typeof c === 'string' && c ? c : '0'); } },
    yesno: { min: 2, max: 2, run: (v, [a, b]) => (truthy(v) ? a : b) },
    sum: { min: 0, max: 1, run: (v, [k]) => Array.isArray(v) ? fin(v.slice(0, 1000).reduce((s, x) => s + (toNum(typeof k === 'string' && isObj(x) && plain(x) && own(x, k) && !BAD_NAMES.has(k) ? x[k] : x) || 0), 0)) : null },
    count: { min: 0, max: 1, run: (v, [k]) => Array.isArray(v) ? v.slice(0, 1000).filter(x => typeof k === 'string' ? isObj(x) && plain(x) && !BAD_NAMES.has(k) && own(x, k) && truthy(x[k]) : truthy(x)).length : 0 },
  };

  /* ---------- 检查 ---------- */
  function dataOk(x, depth) {
    if (depth > MAX_DATA_DEPTH) return 'deep';
    if (x === null || typeof x === 'string' || typeof x === 'boolean') return '';
    if (typeof x === 'number') return Number.isFinite(x) ? '' : 'value';
    if (Array.isArray(x)) { for (const v of x) { const r = dataOk(v, depth + 1); if (r) return r; } return ''; }
    if (isObj(x)) { for (const k of Object.keys(x)) { if (BAD_NAMES.has(k)) return 'name'; const r = dataOk(x[k], depth + 1); if (r) return r; } return ''; }
    return 'value';
  }
  const kindOf = (n) => Object.keys(n).filter(k => own(KINDS, k));

  function check(spec) {
    const errors = [], usesNow = { v: false };
    const add = (path, code, arg) => { if (errors.length < MAX_ERRORS) errors.push(arg === undefined || arg === '' ? { path, code } : { path, code, arg: String(arg).slice(0, 80) }); };
    if (!isObj(spec)) { add('', 'not-object'); return errors; }
    for (const k of Object.keys(spec)) if (!['v', 'data', 'view'].includes(k)) add(k, 'unknown-key', k);
    if (spec.v !== undefined && spec.v !== V) add('v', spec.v > V ? 'too-new' : 'bad-value', V);
    if (spec.data !== undefined) {
      if (!isObj(spec.data)) add('data', 'bad-data', 'object');
      else { const r = dataOk(spec.data, 0); if (r) add('data', r === 'deep' ? 'too-deep' : r === 'name' ? 'bad-name' : 'bad-data', r === 'deep' ? MAX_DATA_DEPTH : ''); }
    }
    if (!own(spec, 'view')) { add('view', 'no-view'); return errors; }
    let count = 0;
    const tpl = (path, s, inItem) => {
      try { const p = parseTpl(s); for (const e of p) if (typeof e !== 'string') nameCheck(path, e, inItem); }
      catch (e) { add(path, 'syn-' + (e.code || 'x'), e.arg); }
    };
    const expr = (path, s, inItem) => {
      if (typeof s === 'number' || typeof s === 'boolean') return;
      try { nameCheck(path, parseExpr(s), inItem); } catch (e) { add(path, 'syn-' + (e.code || 'x'), e.arg); }
    };
    const nameCheck = (path, e, inItem) => {
      for (const n of names(e, new Set())) {
        if (n === 'now') usesNow.v = true;
        if (ROOTS.includes(n)) continue;
        if (ITEM_ROOTS.includes(n)) { if (!inItem) add(path, 'item-only', n); continue; }
        add(path, 'unknown-name', n);
      }
    };
    const enumOk = (path, rule, v) => {
      if (rule === 'bool') { if (typeof v !== 'boolean') add(path, 'bad-value', 'true / false'); return; }
      if (Array.isArray(rule) && typeof rule[0] === 'number') {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < rule[0] || v > rule[1]) add(path, 'bad-value', rule[0] + '–' + rule[1]);
        return;
      }
      if (!rule.includes(v)) add(path, 'bad-value', rule.join(' / '));
    };
    const walk = (n, path, depth, inItem) => {
      if (++count > MAX_NODES) { if (count === MAX_NODES + 1) add(path, 'too-many', MAX_NODES); return; }
      if (depth > MAX_DEPTH) { add(path, 'too-deep', MAX_DEPTH); return; }
      if (!isObj(n)) { add(path, 'not-object'); return; }
      const ks = kindOf(n);
      if (ks.length !== 1) { add(path, ks.length ? 'two-kinds' : 'no-kind', ks.join(', ')); return; }
      const kind = ks[0], K = KINDS[kind], v = n[kind], at = path ? path + '.' + kind : kind;
      if (K.v === 'tpl') { if (typeof v !== 'string' && typeof v !== 'number') add(at, 'bad-value', 'text'); else tpl(at, String(v), inItem); }
      else if (K.v === 'expr') { if (typeof v !== 'string' && typeof v !== 'number') add(at, 'bad-value', 'expr'); else expr(at, v, inItem); }
      else if (K.v === 'url') {
        if (typeof v !== 'string') add(at, 'bad-value', 'https://…');
        else if (!v.includes('{{') && !/^https?:\/\/[^\s]+$/i.test(v.trim())) add(at, 'bad-url');
        else if (v.includes('{{')) tpl(at, v, inItem);
      }
      else if (K.v === 'true') { if (v !== true) add(at, 'bad-value', 'true'); }
      else if (K.v === 'kids') {
        if (!Array.isArray(v)) add(at, 'bad-value', '[…]');
        else v.forEach((c, i) => walk(c, at + '[' + i + ']', depth + 1, inItem));
      }
      else enumOk(at, K.v, v);
      for (const k of Object.keys(n)) {
        if (k === kind) continue;
        const pp = (path ? path + '.' : '') + k;
        if (k === 'when') { if (typeof n.when === 'string' || typeof n.when === 'boolean') expr(pp, n.when, inItem); else add(pp, 'bad-value', 'expr'); continue; }
        const rule = K.p[k];
        if (rule === undefined) { add(pp, 'unknown-key', k); continue; }
        if (rule === 'tpl') { if (typeof n[k] === 'string' || typeof n[k] === 'number') tpl(pp, String(n[k]), inItem); else add(pp, 'bad-value', 'text'); }
        else if (rule === 'expr') { if (typeof n[k] === 'string' || typeof n[k] === 'number') expr(pp, n[k], inItem); else add(pp, 'bad-value', 'expr'); }
        else if (rule === 'node') walk(n[k], pp, depth + 1, true);
        else enumOk(pp, rule, n[k]);
      }
      if (kind === 'list' && !own(n, 'item')) add(at, 'no-item');
    };
    walk(spec.view, 'view', 1, false);
    errors.usesNow = usesNow.v;
    return errors;
  }

  /* ---------- 解析 + 检查（有缓存：每秒更新时不用重新解析） ---------- */
  const cache = new Map();
  function compile(text) {
    if (typeof text !== 'string') text = text == null ? '' : JSON.stringify(text);
    if (cache.has(text)) return cache.get(text);
    let r;
    if (text.length > MAX_SPEC) r = { ok: false, spec: null, errors: [{ path: '', code: 'too-big', arg: String(MAX_SPEC) }], usesNow: false };
    else if (!text.trim()) r = { ok: false, spec: null, errors: [{ path: '', code: 'empty' }], usesNow: false };
    else {
      let spec = null, errors;
      try { spec = JSON.parse(text); } catch (e) { errors = [{ path: '', code: 'json', arg: jsonWhere(text, e) }]; }
      if (!errors) errors = check(spec);
      r = { ok: !errors.length, spec: errors.length ? null : spec, errors: [...errors], usesNow: !!errors.usesNow };
    }
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    cache.set(text, r);
    return r;
  }
  /* JSON 出错的位置：第几行第几个字（各浏览器的报错写法不一样，能找到 position 就换算） */
  function jsonWhere(text, e) {
    const msg = (e && e.message) || '';
    const lc = /line (\d+) column (\d+)/.exec(msg);
    if (lc) return lc[1] + ':' + lc[2];
    const m = /position (\d+)/.exec(msg);
    if (m) { const before = text.slice(0, +m[1]).split('\n'); return before.length + ':' + (before[before.length - 1].length + 1); }
    return '';
  }

  /* ---------- 画：spec → 只含白名单元素的小树（app.js 再变成 DOM） ---------- */
  const tplCache = new Map(), exprCache = new Map();
  const memo = (m, k, f) => { if (m.has(k)) return m.get(k); const v = f(k); if (m.size > 500) m.clear(); m.set(k, v); return v; };
  function render(spec, scope = {}, opt = {}) {
    const sc = { data: spec && isObj(spec.data) ? spec.data : {}, src: scope.src === undefined ? null : scope.src, now: scope.now };
    const cx = new Ctx(sc, opt);
    let out = 0, truncated = false;
    const T = (s, local) => {
      const parts = memo(tplCache, String(s), parseTpl);
      if (local) cx.scope = Object.assign(Object.create(null), sc, local);
      let r = '';
      for (const p of parts) r += typeof p === 'string' ? p : str(ev(p, cx));
      cx.scope = sc;
      return r.slice(0, MAX_TEXT);
    };
    const E = (s, local) => {
      if (typeof s === 'number' || typeof s === 'boolean') return s;
      const e = memo(exprCache, s, parseExpr);
      if (local) cx.scope = Object.assign(Object.create(null), sc, local);
      try { return ev(e, cx); } finally { cx.scope = sc; }
    };
    const pick = (n, keys) => { const o = {}; for (const k of keys) if (own(n, k)) o[k] = n[k]; return o; };
    const go = (n, local) => {
      if (++out > MAX_OUT) { truncated = true; return null; }
      if (own(n, 'when') && !truthy(E(n.when, local))) return null;
      const kind = kindOf(n)[0], v = n[kind];
      switch (kind) {
        case 'text': case 'big': return { k: kind, text: T(v, local), ...pick(n, ['size', 'tone', 'weight', 'align', 'lines']) };
        case 'icon': return { k: 'icon', text: [...T(v, local)].slice(0, 8).join(''), ...pick(n, ['size']) };
        case 'row': case 'col': return { k: kind, kids: v.map(c => go(c, local)).filter(Boolean), ...pick(n, ['gap', 'align', 'justify', 'wrap']) };
        case 'bar': {
          const x = toNum(E(v, local)), m = own(n, 'max') ? toNum(E(n.max, local)) : 1;
          const r = x === null || m === null || m <= 0 ? 0 : Math.max(0, Math.min(1, x / m));
          return { k: 'bar', value: r, ...pick(n, ['tone']), ...(own(n, 'label') ? { label: T(n.label, local) } : {}) };
        }
        case 'link': {
          const u = v.includes('{{') ? T(v, local).trim() : v.trim();
          const ok = /^https?:\/\/[^\s]+$/i.test(u) && (() => { try { return /^https?:$/.test(new URL(u).protocol); } catch (_) { return false; } })();
          const label = own(n, 'label') ? T(n.label, local) : u;
          return ok ? { k: 'link', href: u, text: label || u, ...pick(n, ['size', 'tone', 'weight']) } : { k: 'text', text: label, ...pick(n, ['size', 'tone', 'weight']) };
        }
        case 'list': {
          const arr = E(v, local), max = own(n, 'max') ? n.max : MAX_LIST;
          const kids = [];
          if (Array.isArray(arr)) for (let i = 0; i < Math.min(arr.length, max); i++) {
            const c = go(n.item, { ...(local || {}), it: arr[i] === undefined ? null : arr[i], i });
            if (c) kids.push(c);
            if (truncated) break;
          }
          if (!kids.length && own(n, 'empty')) kids.push({ k: 'text', text: T(n.empty, local), tone: 'muted' });
          return { k: n.dir === 'row' ? 'row' : 'col', kids, gap: own(n, 'gap') ? n.gap : 6, ...pick(n, ['wrap']) };
        }
        case 'hr': return { k: 'hr' };
        case 'space': return { k: 'space', size: v };
      }
      return null;
    };
    try {
      const tree = go(spec.view, null);
      return { ok: true, tree, errors: [], truncated };
    } catch (e) {
      return { ok: false, tree: null, errors: [{ path: '', code: e instanceof RangeError ? 'too-slow' : 'runtime', arg: e.message }], truncated };
    }
  }
  function evalTemplate(text, scope = {}, opt = {}) {
    const cx = new Ctx({ data: scope.data || {}, src: scope.src ?? null, it: scope.it ?? null, i: scope.i ?? null, now: scope.now }, opt);
    return parseTpl(text).map(p => typeof p === 'string' ? p : str(ev(p, cx))).join('');
  }
  function evalExpr(text, scope = {}, opt = {}) {
    const cx = new Ctx({ data: scope.data || {}, src: scope.src ?? null, it: scope.it ?? null, i: scope.i ?? null, now: scope.now }, opt);
    return ev(parseExpr(text), cx);
  }

  const HBWidget = { V, MAX_SPEC, MAX_DEPTH, MAX_NODES, MAX_OUT, MAX_TPL, MAX_EXPR, MAX_LIST, MAX_STEPS, KINDS, FILTERS, SIZES, TONES,
    parseExpr, parseTpl, check, compile, render, evalTemplate, evalExpr };
  g.HBWidget = HBWidget;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBWidget;
})(typeof globalThis !== 'undefined' ? globalThis : this);
