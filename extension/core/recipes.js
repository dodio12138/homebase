/* 官方主页配方（HB-037）：研究、开发、工作、极简。
 * 每个配方 = 一个内置主题（core/theme.js 的 BUILTIN id）+ 「主体」容器里的一组模块。数据都在这个文件里，扩展包自带，离线就能套用。
 * 示例内容不含个人数据：网站都是公开的常用网站，待办、便签是通用的占位文字，倒计时按套用那天往后算。
 * 文字是中文原文，页面里用 i18n() 换成界面语言（英文在 i18n-en.js）。
 *
 *   HBRecipes.LIST                       配方列表（只读）
 *   HBRecipes.build(id, { tr, now })     → { theme, kids: [[type, 属性], …] }：文字翻译好、待办加上 id、倒计时换成具体日期
 *   HBRecipes.carry(kids, cur, fields, defs)  把现在「主体」里的个人内容搬进配方的同类模块（「保留我的内容」）
 *                                        kids：建好的模块节点；cur：现在的主体容器；fields：{ 类型: [内容字段] }（HBBackup.SHARE_CATS 合起来）；
 *                                        defs：{ 类型: 默认值 }，内容字段都和默认值一样（比如没改过的默认网站）的模块不算有内容
 *                                        → { kids, carried, left }：搬了几个模块的内容；还有几个模块的内容没有地方放（套用后会不在）
 * 页面里是 HBRecipes；Node 里 require。 */
(function (g) {
  'use strict';
  const L = (title, url) => ({ title, url });
  const LIST = [
    {
      id: 'research', name: '研究', desc: '纸张主题：文献网站、阅读清单、研究笔记、稍后读和截稿倒计时', theme: 'paper',
      main: [
        ['text', { text: '今天读什么？', size: 28, weight: 600, align: 'left', width: 8 }],
        ['clock', { width: 4, align: 'right', size: 32, greeting: false }],
        ['search', { maxWidth: 1000 }],
        ['shortcuts', { width: 8, boxed: true, align: 'left', title: '文献和资料', iconSize: 40, tileW: 84, links: [
          L('Google Scholar', 'https://scholar.google.com/'), L('arXiv', 'https://arxiv.org/'), L('PubMed', 'https://pubmed.ncbi.nlm.nih.gov/'),
          L('Semantic Scholar', 'https://www.semanticscholar.org/'), L('Wikipedia', 'https://www.wikipedia.org/'), L('Zotero', 'https://www.zotero.org/')] }],
        ['countdown', { width: 4, boxed: true, title: '投稿截止', days: 30, size: 40 }],
        ['todo', { width: 4, boxed: true, title: '阅读清单', items: ['读完第 3 章', '整理参考文献', '给导师发进度'] }],
        ['note', { width: 8, boxed: true, title: '研究笔记', rows: 8, text: '问题：\n假设：\n证据：\n下一步：' }],
        ['shelf', { width: 4, boxed: true, title: '稍后读', show: 'later' }],
      ],
    },
    {
      id: 'dev', name: '开发', desc: '终端主题：开发文档、今天的任务、命令草稿和几个时区', theme: 'terminal',
      main: [
        ['clock', { width: 6, align: 'left', size: 52, greeting: false }],
        ['worldclock', { width: 6, align: 'right', zones: 'UTC = UTC\n旧金山 = America/Los_Angeles\n柏林 = Europe/Berlin' }],
        ['search', { maxWidth: 1000 }],
        ['shortcuts', { width: 8, boxed: true, align: 'left', title: '开发', iconSize: 40, tileW: 84, links: [
          L('GitHub', 'https://github.com/'), L('MDN', 'https://developer.mozilla.org/'), L('Stack Overflow', 'https://stackoverflow.com/'),
          L('DevDocs', 'https://devdocs.io/'), L('Can I use', 'https://caniuse.com/'), L('regex101', 'https://regex101.com/')] }],
        ['todo', { width: 4, boxed: true, title: '今天', items: ['修好登录页的报错', '给拉取请求写说明', '更新依赖'] }],
        ['note', { width: 12, boxed: true, title: '草稿', rows: 6, text: 'git log --oneline -10\nnpm test\n' }],
      ],
    },
    {
      id: 'work', name: '工作', desc: '经典主题：今日专注、待办、日历、常用办公网站和会议记录', theme: 'classic',
      main: [
        ['clock', { size: 56, mt: 10 }],
        ['search', { maxWidth: 680 }],
        ['focus', { size: 20 }],
        ['shortcuts', { width: 8, boxed: true, align: 'left', title: '办公', iconSize: 40, tileW: 84, links: [
          L('Gmail', 'https://mail.google.com/'), L('Calendar', 'https://calendar.google.com/'), L('Drive', 'https://drive.google.com/'),
          L('Docs', 'https://docs.google.com/'), L('Meet', 'https://meet.google.com/'), L('LinkedIn', 'https://www.linkedin.com/')] }],
        ['calendar', { width: 4, boxed: true, upcoming: 2 }],
        ['todo', { width: 6, boxed: true, title: '待办', items: ['回复邮件', '准备周会', '更新项目进度'] }],
        ['note', { width: 6, boxed: true, title: '会议记录', rows: 6, text: '日期：\n参加：\n决定：\n待办：' }],
      ],
    },
    {
      id: 'minimal', name: '极简', desc: '瑞士网格主题：只有时间、搜索和一句话', theme: 'swiss',
      main: [
        ['clock', { size: 96, mt: 60 }],
        ['search', { maxWidth: 560 }],
        ['quote', { size: 16, mt: 16 }],
      ],
    },
  ];
  // 会翻译的文字字段（其他字段原样用）
  const TEXT_KEYS = ['text', 'title', 'zones'];
  const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const clone = (x) => JSON.parse(JSON.stringify(x));

  function build(id, { tr = (s) => s, now = Date.now() } = {}) {
    const r = LIST.find(x => x.id === id);
    if (!r) return null;
    const kids = r.main.map(([type, props], i) => {
      const p = clone(props);
      for (const k of TEXT_KEYS) if (typeof p[k] === 'string') p[k] = tr(p[k]);
      if (Array.isArray(p.items)) p.items = p.items.map((t, j) => ({ id: `rc-${r.id}-${i}-${j}`, text: tr(t), done: false }));
      if (type === 'countdown' && Number.isFinite(p.days)) { p.date = ymd(now + p.days * 864e5); delete p.days; }
      return [type, p];
    });
    return { id: r.id, theme: r.theme, name: r.name, desc: r.desc, kids };
  }

  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const filled = (v) => !(v == null || v === '' || (Array.isArray(v) && !v.length));
  function* nodes(n) { const st = isObj(n) ? [n] : []; while (st.length) { const x = st.shift(); if (!isObj(x)) continue; yield x; if (Array.isArray(x.kids)) st.unshift(...x.kids); } }

  function carry(kids, cur, fields, defs = {}) {
    const out = clone(kids || []);
    // 现在主体里有个人内容的模块，按类型排队（从上到下）
    const queue = {};
    for (const n of nodes(cur)) {
      const ks = fields[n.type];
      const d = defs[n.type] || {};
      if (ks && ks.some(k => filled(n[k]) && JSON.stringify(n[k]) !== JSON.stringify(d[k] ?? null))) (queue[n.type] = queue[n.type] || []).push(n);
    }
    let carried = 0;
    for (const top of out) for (const n of nodes(top)) {
      const q = queue[n.type];
      if (!q || !q.length) continue;
      const src = q.shift();
      for (const k of fields[n.type]) if (filled(src[k])) n[k] = clone(src[k]);
      carried++;
    }
    const left = Object.values(queue).reduce((a, q) => a + q.length, 0);
    return { kids: out, carried, left };
  }

  const api = { LIST, build, carry };
  g.HBRecipes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
