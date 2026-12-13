/* 用 AI 写布局（HB-051）：扩展自己不连任何 AI。这里只做三件事，都是纯函数：
 *   1. prompt(want, cat)  生成一段提示词，用户复制到自己用的 AI 聊天里（不带任何个人内容：只有用户写的要求和模块说明）；
 *   2. extract(text)      从 AI 的回答里找出那段 JSON（AI 常常包在 ```json 里，前后还有话）；
 *   3. fromPlan(plan, cat, cur) 按白名单把「布局计划」变成正常的布局：只认 cat 里有的模块类型和字段，
 *      值按字段的种类检查（选项、开关、数字范围、颜色、日期、文字长度），不认识的去掉并记下来。
 *      结果还要经过页面的导入预览（看改了什么、确认后才换、可以撤销），由调用方去做。
 *
 * 布局计划（让 AI 写的格式，故意比真正的布局简单很多）：
 *   { "homebase": "plan", "v": 1, "name": "…",
 *     "look":    { "mode": "light", "accent": "#3a6df0", "font": "system", "radius": 14, "glass": false },
 *     "modules": [ { "type": "clock", "span": 12, "face": "analog" }, { "type": "todo", "span": 6, "title": "今天" } ] }
 *
 * cat（由页面按模块注册表和设置项生成，也给提示词用）：
 *   { modules: [{ type, name, desc, span, fields: [{ k, label, t: 'seg'|'select'|'toggle'|'range'|'num'|'color'|'text'|'textarea'|'date', opts?, min?, max?, step? }] }],
 *     look:    [同样的字段] }
 * cur：现在的 { page, root }。新的布局保留现在的页面设置和顶栏，只换主体（role 'main' 的容器；没有就换根容器的内容）。 */
(function (g) {
  'use strict';
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const MAX_MODULES = 40, MAX_TEXT = 200, MAX_AREA = 2000, MAX_WANT = 1000, MAX_INPUT = 200000;
  const KINDS = ['seg', 'select', 'toggle', 'range', 'num', 'color', 'text', 'textarea', 'date'];
  const HEX = /^#[0-9a-f]{6}$/i, DATE = /^\d{4}-\d{2}-\d{2}$/;

  /* 一个字段的值合不合格：{ ok, v, fix }；fix 为真表示改过（比如数字超出范围、文字太长） */
  function value(f, v) {
    switch (f.t) {
      case 'seg': case 'select': {
        const vals = (f.opts || []).map(o => Array.isArray(o) ? o[0] : o);
        return vals.some(x => x === v) ? { ok: true, v } : { ok: false };
      }
      case 'toggle': return typeof v === 'boolean' ? { ok: true, v } : { ok: false };
      case 'range': case 'num': {
        if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false };
        let x = v;
        if (Number.isFinite(f.min)) x = Math.max(f.min, x);
        if (Number.isFinite(f.max)) x = Math.min(f.max, x);
        if (f.t === 'range') { const st = f.step || 1; x = Math.round(x / st) * st; x = +x.toFixed(6); }
        return { ok: true, v: x, fix: x !== v };
      }
      case 'color': return typeof v === 'string' && HEX.test(v.trim()) ? { ok: true, v: v.trim().toLowerCase() } : { ok: false };
      case 'date': {
        if (typeof v !== 'string' || !DATE.test(v)) return { ok: false };
        const [y, m, d] = v.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
        return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? { ok: true, v } : { ok: false };
      }
      case 'text': case 'textarea': {
        if (typeof v !== 'string') return { ok: false };
        const max = f.t === 'text' ? MAX_TEXT : MAX_AREA, s = v.replace(/\r\n?/g, '\n').slice(0, max);
        return { ok: true, v: f.t === 'text' ? s.replace(/\n/g, ' ') : s, fix: s.length !== v.length };
      }
      default: return { ok: false };
    }
  }
  /* 给提示词用的字段说明 */
  function fieldDoc(f) {
    const vals = (f.opts || []).map(o => Array.isArray(o) ? o[0] : o);
    const what = f.t === 'seg' || f.t === 'select' ? vals.map(x => JSON.stringify(x)).join(' | ')
      : f.t === 'toggle' ? 'true | false'
      : f.t === 'range' || f.t === 'num' ? `number${Number.isFinite(f.min) ? ' ' + f.min : ''}${Number.isFinite(f.max) ? '–' + f.max : ''}`
      : f.t === 'color' ? '"#rrggbb"' : f.t === 'date' ? '"YYYY-MM-DD"' : f.t === 'text' ? `string ≤${MAX_TEXT}` : `string ≤${MAX_AREA}, may contain \\n`;
    return `${f.k}: ${what}${f.label ? '  // ' + f.label : ''}`;
  }
  /* 只留能检查的字段（不认识种类的、要权限的、选文件夹这类不放进去） */
  const usable = (fields) => (Array.isArray(fields) ? fields : []).filter(f => isObj(f) && typeof f.k === 'string' && KINDS.includes(f.t));

  function prompt(want, cat, { lang = 'zh' } = {}) {
    const ask = String(want || '').trim().slice(0, MAX_WANT);
    const en = lang === 'en';
    const mods = (cat && cat.modules || []).map(m => [`- ${m.type}  (${m.name}${m.desc ? ' — ' + m.desc : ''}; default span ${m.span || 12})`,
      ...usable(m.fields).map(f => '    ' + fieldDoc(f))].join('\n')).join('\n');
    const look = usable(cat && cat.look).map(f => '  ' + fieldDoc(f)).join('\n');
    return [
      en ? 'You are helping me lay out my browser new tab page in the Homebase extension.' : '你在帮我设计浏览器新标签页扩展 Homebase 的布局。',
      en ? 'What I want:' : '我想要的：',
      ask || (en ? '(a clean, simple start page)' : '（一个简洁好用的首页）'),
      '',
      en ? 'Reply with ONE JSON object only, no explanation, in exactly this format:' : '只回复一个 JSON 对象，不要解释，格式必须是：',
      '{ "homebase": "plan", "v": 1, "name": "…", "look": { … }, "modules": [ { "type": "…", "span": 1-12, …settings } ] }',
      '',
      en ? 'Rules:' : '规则：',
      en ? `- "modules" is the page body from top to bottom, at most ${MAX_MODULES}. Modules sit in a 12-column grid: "span" 12 is a full row, 6 is half, 4 is a third.` : `- "modules" 是从上到下的页面主体，最多 ${MAX_MODULES} 个。模块排在 12 列的网格里：span 12 占一整行，6 占一半，4 占三分之一。`,
      en ? '- Use only the module types and settings listed below, with the allowed values. Leave out a setting to keep its default. Anything else is dropped.' : '- 只用下面列出的模块类型和设置，值只能是允许的那些；不写的设置用默认值。其他的都会被去掉。',
      en ? '- No code, no HTML, no CSS, no scripts. Do not invent web addresses.' : '- 不要代码、HTML、CSS 或脚本；不要编造网址。',
      '',
      en ? '"look" (optional):' : 'look（可选）：',
      look,
      '',
      en ? 'Module types:' : '模块类型：',
      mods,
    ].join('\n');
  }

  /* 从 AI 的回答里取出 JSON：先试整段，再试 ```json 代码块，最后找第一个 { 到配对的 } */
  function extract(text) {
    const s = String(text || '').slice(0, MAX_INPUT).trim();
    if (!s) return { ok: false, error: 'empty' };
    const tries = [s];
    for (const m of s.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) tries.push(m[1].trim());
    const i = s.indexOf('{');
    if (i >= 0) {
      let depth = 0, inStr = false, esc = false;
      for (let j = i; j < s.length; j++) {
        const c = s[j];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { tries.push(s.slice(i, j + 1)); break; }
      }
    }
    for (const t of tries) { try { const d = JSON.parse(t); if (isObj(d)) return { ok: true, data: d }; } catch (_) {} }
    return { ok: false, error: 'not-json' };
  }

  /* 布局计划 → 布局。不修改输入。返回 { ok, layout: { page, root }, count, notes: [{ what, type?, k? }] } 或 { ok: false, error } */
  function fromPlan(plan, cat, cur) {
    if (!isObj(plan)) return { ok: false, error: 'not-object' };
    if (plan.homebase !== undefined && plan.homebase !== 'plan') return { ok: false, error: 'not-plan' };
    if (!Array.isArray(plan.modules)) return { ok: false, error: 'no-modules' };
    if (!cur || !isObj(cur.page) || !isObj(cur.root)) return { ok: false, error: 'no-layout' };
    const byType = new Map((cat && cat.modules || []).map(m => [m.type, m]));
    const notes = [], nodes = [];
    const note = (what, extra) => notes.push({ what, ...extra });
    for (const raw of plan.modules) {
      if (nodes.length >= MAX_MODULES) { note('too-many'); break; }
      if (!isObj(raw)) { note('bad-module'); continue; }
      const m = byType.get(raw.type);
      if (!m) { note('unknown-type', { type: String(raw.type).slice(0, 40) }); continue; }
      const fields = new Map(usable(m.fields).map(f => [f.k, f]));
      const n = { type: m.type };
      for (const [k, v] of Object.entries(raw)) {
        if (k === 'type' || k === 'span') continue;
        const f = fields.get(k);
        if (!f) { note('unknown-field', { type: m.type, k: k.slice(0, 40) }); continue; }
        const r = value(f, v);
        if (!r.ok) { note('bad-value', { type: m.type, k }); continue; }
        if (r.fix) note('fixed-value', { type: m.type, k });
        n[k] = r.v;
      }
      let span = m.span || 12;
      if (raw.span !== undefined) {
        if (Number.isInteger(raw.span) && raw.span >= 1 && raw.span <= 12) span = raw.span;
        else note('bad-value', { type: m.type, k: 'span' });
      }
      n.lay = { span };
      nodes.push(n);
    }
    if (!nodes.length) return { ok: false, error: 'empty', notes };
    const page = clone(cur.page);
    if (plan.look !== undefined) {
      if (!isObj(plan.look)) note('bad-look');
      else {
        const lf = new Map(usable(cat && cat.look).map(f => [f.k, f]));
        for (const [k, v] of Object.entries(plan.look)) {
          const f = lf.get(k);
          if (!f) { note('unknown-field', { type: 'look', k: k.slice(0, 40) }); continue; }
          const r = value(f, v);
          if (!r.ok) { note('bad-value', { type: 'look', k }); continue; }
          if (r.fix) note('fixed-value', { type: 'look', k });
          page[k] = r.v;
        }
      }
    }
    const root = clone(cur.root);
    let main = null;
    (function find(n) { if (main || !isObj(n)) return; if (n.role === 'main') { main = n; return; } (n.kids || []).forEach(find); })(root);
    (main || root).kids = nodes;
    const name = typeof plan.name === 'string' ? plan.name.trim().slice(0, 60) : '';
    return { ok: true, layout: { page, root }, name, count: nodes.length, notes };
  }

  const HBAiPlan = { MAX_MODULES, MAX_WANT, KINDS, value, prompt, extract, fromPlan };
  g.HBAiPlan = HBAiPlan;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBAiPlan;
})(typeof globalThis !== 'undefined' ? globalThis : this);
